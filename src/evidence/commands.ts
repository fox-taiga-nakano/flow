import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { formatBytes, jstStamp, readJson, STATUS_LABEL, UNKNOWN, writeJson, writeText } from './common.js'
import { loadConfig, usesArtifacts, usesLegacy } from './config.js'
import { buildManifest } from './manifest.js'
import type { CaseInput, Manifest, Metadata, PullRequest, Tests } from './manifest.js'
import { applyBlock, buildBlock } from './prbody.js'
import type { Publication } from './prbody.js'
import { gh, linkOrCopy, listAfter, plan, preflight, publish as publishArtifact, reportFiles } from './publish.js'
import type { Check, GhPr } from './publish.js'
import { renderOperation, renderVerification, renderVisual } from './reports.js'
import type { Attachment } from './reports.js'
import { loadSecretValues, redact, scan } from './security.js'
import { parseChecks } from './tsv.js'

/** What the CLI provides. A command returns the exit code when the outcome is not a success. */
export type Io = {
    output: (text: string) => void
    warn: (text: string) => void
    /** Finds the Issue directory when neither --dir nor FLOW_ISSUE_DIR names it. */
    issueDir: (project: string, issue: number) => Promise<string>
}
export type Target = { number: number; project: string; dir?: string }
export type BuildOptions = { pr?: number; repo?: string; offline?: boolean; head?: string }
export type PublishOptions = { pr?: number; repo?: string; offline?: boolean; dryRun?: boolean }
export const TEST_KINDS = ['unit', 'typecheck', 'other']
export type TestRecord = { name: string; kind: string; command: string; log?: string; exit?: number }

/** Another process holds this Issue's evidence lock; the same command can succeed later. */
export class BusyError extends Error {}

async function issueDir(o: Target, project: string, io: Io) {
    if (o.dir) {
        return path.resolve(o.dir)
    }
    if (process.env.FLOW_ISSUE_DIR) {
        return path.resolve(process.env.FLOW_ISSUE_DIR)
    }
    return io.issueDir(project, o.number)
}

/** 同じ Issue の build・publish が同時に走らないようにする。別の Issue とは干渉しない。 */
async function withLock<T>(evidenceDir: string, fn: () => Promise<T>) {
    await fs.mkdir(evidenceDir, { recursive: true })
    const lock = path.join(evidenceDir, '.lock')
    for (let i = 0; i < 2; i++) {
        try {
            const h = await fs.open(lock, 'wx')
            await h.writeFile(String(process.pid))
            await h.close()
            break
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'EEXIST') {
                throw e
            }
            const pid = Number(await fs.readFile(lock, 'utf8').catch(() => 0))
            let alive = false
            try {
                if (pid) {
                    process.kill(pid, 0)
                    alive = true
                }
            } catch {
                /* 死んでいる */
            }
            if (alive) {
                throw new BusyError(`別のプロセス（pid ${pid}）がこの Issue のエビデンスを処理中です`)
            }
            await fs.rm(lock, { force: true })
        }
    }
    try {
        return await fn()
    } finally {
        await fs.rm(lock, { force: true })
    }
}

/** worktree には .flow/WORKFLOW.md が無いことがある。無ければ、同じリポジトリのメインのチェックアウトで探す（見つからないまま legacy になって、掲載を黙って飛ばさないため）。 */
async function resolveProject(project: string, io: Io) {
    const has = (p: string) =>
        fs.access(path.join(p, '.flow', 'WORKFLOW.md')).then(
            () => true,
            () => false
        )
    if (await has(project)) {
        return project
    }
    const r = spawnSync('git', ['-C', project, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' })
    const main = r.status === 0 ? /^worktree (.+)$/m.exec(r.stdout)?.[1] : null
    if (main && (await has(main))) {
        return main
    }
    io.warn(
        `warn ${project} に .flow/WORKFLOW.md がありません。evidence の設定を読めないため mode は legacy になります`
    )
    return project
}

async function context(o: Target & { repo?: string }, io: Io) {
    const issue = o.number
    const project = await resolveProject(path.resolve(o.project), io)
    const config = await loadConfig(project)
    const dir = await issueDir(o, project, io)
    const dirNo = /_(\d+)$/.exec(path.basename(dir))?.[1]
    if (dirNo && Number(dirNo) !== issue) {
        throw new Error(
            `Issue ディレクトリ（${path.basename(dir)}）が Issue #${issue} と違います。別の Issue の成果物を混ぜません`
        )
    }
    const repository =
        o.repo ?? (config.vars.owner && config.vars.repo ? `${config.vars.owner}/${config.vars.repo}` : null)
    return { issue, project, config, dir, evidenceDir: path.join(dir, 'evidence'), repository }
}

async function issueTitle(dir: string) {
    const text = await fs.readFile(path.join(dir, 'issue.md'), 'utf8').catch(() => '')
    const t = /^#\s+(.+)$/m.exec(text)?.[1]
    if (t) {
        return t.replace(/^#\d+\s*/, '').trim()
    }
    const repro = await fs.readFile(path.join(dir, 'repro.md'), 'utf8').catch(() => '')
    return /^#\s+#?\d*\s*(.+?)(?:（再現手順）)?$/m.exec(repro)?.[1]?.trim() ?? ''
}

async function prInfo(c: Awaited<ReturnType<typeof context>>, o: BuildOptions) {
    const number = o.pr ?? (await readJson<Metadata>(path.join(c.evidenceDir, 'cases.json'), {})).pr?.number
    if (!number) {
        return null
    }
    const info: PullRequest = { number }
    if (!o.offline && c.repository) {
        const r = gh([
            'pr',
            'view',
            String(number),
            '-R',
            c.repository,
            '--json',
            'headRefOid,headRefName,baseRefName,url',
        ])
        try {
            const j: GhPr = JSON.parse(r.out)
            Object.assign(info, { headSha: j.headRefOid, branch: j.headRefName, base: j.baseRefName, url: j.url })
        } catch {
            info.note = 'PR の情報を取得できませんでした'
        }
    }
    if (o.head) {
        info.headSha = o.head
    }
    return info
}

const sizeOf = (f: string) =>
    fs.stat(f).then(
        (s) => s.size,
        () => 0
    )

export async function build(o: Target & BuildOptions, io: Io): Promise<number> {
    const c = await context(o, io)
    return withLock(c.evidenceDir, async () => {
        const pr = await prInfo(c, o)
        const secrets = await loadSecretValues(c.project, c.config)
        const meta = await readJson<Metadata>(path.join(c.evidenceDir, 'cases.json'), {})
        const m: Manifest = await buildManifest(c.evidenceDir, {
            issue: { number: c.issue, title: meta.issue?.title || (await issueTitle(c.dir)) },
            pr: pr
                ? {
                      number: pr.number,
                      url: pr.url ?? null,
                      branch: pr.branch ?? null,
                      base: pr.base ?? null,
                      headSha: pr.headSha ?? null,
                  }
                : null,
            repository: c.repository ?? UNKNOWN,
            config: c.config,
        })
        m.fileSizes = {}
        for (const f of [
            ...m.videos.map((v) => v.file),
            ...m.visuals.flatMap((v) => [v.before, v.after]).filter((f) => f !== null),
        ]) {
            m.fileSizes[f] = await sizeOf(path.join(c.evidenceDir, f))
        }
        const reports = path.join(c.evidenceDir, 'reports')
        await fs.rm(path.join(reports, 'attachments'), { recursive: true, force: true })
        const want = new Set(c.config.artifacts)
        const out: { name: string; file: string; bytes: number; secretHits: ReturnType<typeof scan> }[] = []
        const note = []
        const write = async (name: string, file: string, text: string) => {
            const sc = scan(text, secrets)
            await writeText(path.join(reports, file), text)
            out.push({ name, file, bytes: Buffer.byteLength(text), secretHits: sc })
        }
        if (want.has('verification-report')) {
            const r = await renderVerification(m, { evidenceDir: c.evidenceDir, config: c.config, secrets })
            await write('verification-report', 'verification-report.html', r.html)
            if (r.omitted.length) {
                note.push(`verification-report: 容量の都合で画像 ${r.omitted.length} 枚を掲載していません`)
            }
        }
        const hasImages = m.visuals.some((v) => v.before || v.after)
        if (want.has('visual-diff') && hasImages) {
            const r = await renderVisual(m, { evidenceDir: c.evidenceDir, config: c.config, secrets })
            await write('visual-diff', 'visual-diff.html', r.html)
            if (r.omitted.length) {
                note.push(`visual-diff: 容量の都合で画像 ${r.omitted.length} 枚を掲載していません`)
            }
        } else {
            await fs.rm(path.join(reports, 'visual-diff.html'), { force: true })
            note.push(hasImages ? 'visual-diff: 設定で無効' : 'visual-diff: 比較できる画面がないため作成しません')
        }
        let attachments: Attachment[] = []
        if (want.has('operation-evidence') && (m.videos.length || hasImages)) {
            const r = renderOperation(m, { config: c.config, secrets })
            await write('operation-evidence', 'operation-evidence.md', r.markdown)
            for (const a of r.attachments) {
                await linkOrCopy(path.join(c.evidenceDir, a.file), path.join(reports, a.as))
            }
            attachments = r.attachments
            if (r.rejected.length) {
                note.push(`operation-evidence: ${r.rejected.length} ファイルは添付しません（上限・種類）`)
            }
        } else {
            await fs.rm(path.join(reports, 'operation-evidence.md'), { force: true })
            note.push('operation-evidence: 動画も画像もないため作成しません')
        }
        await writeJson(path.join(reports, 'attachments.json'), attachments)
        m.reports = out.map(({ name, file, bytes }) => ({ name, file: `reports/${file}`, bytes }))
        m.security = {
            checkedAt: jstStamp(),
            hits: out.filter((x) => x.secretHits.length).map((x) => ({ file: x.file, hits: x.secretHits })),
        }
        m.buildNotes = note
        delete m.fileSizes
        await writeJson(path.join(c.evidenceDir, 'manifest.json'), m)
        io.output(out.map((x) => `report ${x.file} ${formatBytes(x.bytes)}`).join('\n'))
        for (const n of note) {
            io.output(`note ${n}`)
        }
        for (const x of m.consistency) {
            io.output(`${x.level === 'error' ? 'error' : 'warn'} ${x.message}`)
        }
        io.output(
            `summary 成功 ${m.summary.passed} / 失敗 ${m.summary.failed} / 未実施 ${m.summary.skipped} / 実施不可 ${m.summary.blocked} / 判定不能 ${m.summary.inconclusive}\nstage=${m.recommendedStage}`
        )
        if (m.security.hits.length) {
            io.output(
                `security-blocked ${m.security.hits.map((h) => h.file).join(',')}（機密の疑い。check で確認してください）`
            )
            return 3
        }
        return 0
    })
}

export async function check(o: Target, io: Io): Promise<number> {
    const c = await context(o, io)
    const m = await readJson<Manifest | null>(path.join(c.evidenceDir, 'manifest.json'), null)
    if (!m) {
        throw new Error('manifest.json がありません。先に build を実行してください')
    }
    const problems = []
    if (m.issue.number !== c.issue) {
        problems.push(`manifest の Issue #${m.issue.number} が #${c.issue} と違います`)
    }
    for (const x of m.consistency.filter((x) => x.level === 'error')) {
        problems.push(x.message)
    }
    const secrets = await loadSecretValues(c.project, c.config)
    for (const r of m.reports ?? []) {
        const text = await fs.readFile(path.join(c.evidenceDir, r.file), 'utf8').catch(() => null)
        if (text === null) {
            problems.push(`${r.file} がありません`)
        } else {
            for (const h of scan(text, secrets)) {
                problems.push(`${r.file}: 機密の疑い（${h.note}）${h.count} 件`)
            }
            if (
                r.file.endsWith('.html') &&
                /<script[^>]+src=|<link[^>]+href=["']https?:|<img[^>]+src=["']https?:|@import|\bfetch\(|XMLHttpRequest/.test(
                    text.replace(/<script id="fe-[^"]+" type="text\/plain">[\s\S]*?<\/script>/, '')
                )
            ) {
                problems.push(`${r.file}: 外部への参照または通信があります`)
            }
        }
    }
    for (const a of await readJson<Attachment[]>(path.join(c.evidenceDir, 'reports', 'attachments.json'), [])) {
        const limit = a.kind === 'image' ? c.config.max_image_bytes : c.config.max_video_bytes
        if (a.bytes > limit) {
            problems.push(`${a.file}: 添付の上限を超えています`)
        }
    }
    for (const p of problems) {
        io.output(`problem ${p}`)
    }
    io.output(problems.length ? `check NG ${problems.length} 件` : 'check OK')
    return problems.length ? 1 : 0
}

export async function publish(o: Target & PublishOptions, io: Io): Promise<number> {
    const c = await context(o, io)
    return withLock(c.evidenceDir, async () => {
        const m = await readJson<Manifest | null>(path.join(c.evidenceDir, 'manifest.json'), null)
        if (!m) {
            throw new Error('manifest.json がありません。先に build を実行してください')
        }
        if (o.pr) {
            m.pr = { ...m.pr, number: o.pr }
        }
        if (o.repo) {
            m.repository = o.repo
        }
        const resultFile = path.join(c.evidenceDir, 'publish-result.json')
        const base = {
            schema: 1,
            at: jstStamp(),
            mode: c.config.mode,
            issue: c.issue,
            repository: m.repository,
            pr: m.pr?.number ?? null,
            sha: m.after.sha,
            dryRun: !!o.dryRun,
            artifacts: [],
            preflight: [] as Check[],
            fallback: null as string | null,
        }
        const done = async (status: string, reason: string, extra: Record<string, unknown> = {}) => {
            const r = { ...base, status, reason, ...extra }
            if (!['published', 'dry-run', 'skipped'].includes(status) && usesArtifacts(c.config)) {
                r.fallback = c.config.fallback
            }
            // 予行（--dry-run）は計画だけに書く。publish-result.json は実際の掲載の結果で、PR 本文の概要もこれを読む
            await writeJson(o.dryRun ? path.join(c.evidenceDir, 'publish-plan.json') : resultFile, r)
            io.output(`publish ${status}${reason ? `: ${reason}` : ''}`)
            return ['published', 'dry-run', 'skipped'].includes(status) ? 0 : 2
        }
        if (!usesArtifacts(c.config)) {
            return done('skipped', `evidence.mode が ${c.config.mode} のため、PR Artifacts には掲載しません`)
        }
        if (m.security?.hits?.length) {
            return done('security_blocked', '機密の疑いがあるため掲載しません（check で確認）')
        }
        const reports = path.join(c.evidenceDir, 'reports')
        const names = (m.reports ?? []).map((r) => r.name)
        if (!names.length) {
            return done('no_reports', '掲載するレポートがありません。build を実行してください')
        }
        for (const r of m.reports ?? []) {
            if (r.bytes > c.config.html_budget_bytes * 1.5 && r.file.endsWith('.html')) {
                return done('too_large', `${r.file} が大きすぎます（${formatBytes(r.bytes)}）`)
            }
        }
        const attachments = await readJson<Attachment[]>(path.join(reports, 'attachments.json'), [])
        const planFor = (commit: string | null) => plan(m, commit, reports, reportFiles(names), attachments)
        if (o.offline) {
            if (!o.dryRun) {
                throw new Error('--offline は --dry-run と一緒に指定してください')
            }
            const steps = planFor(m.after.sha)
            for (const s of steps) {
                io.output(`plan gh ${s.args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`)
            }
            return done('dry-run', 'オフライン（事前確認を省略。掲載しません）', {
                plan: steps.map((s) => ({ name: s.name, args: s.args })),
            })
        }
        const pre = preflight(m)
        base.preflight = pre.checks
        for (const k of pre.checks) {
            io.output(`preflight ${k.ok ? 'ok ' : 'NG '} ${k.id}: ${k.detail}`)
        }
        if (!pre.ok) {
            return done(pre.status, pre.reason)
        }
        // 検証後の変更がテストだけのときも載せる。PR の一覧には先頭のコミットの版が出るので、先頭に結び付ける
        const steps = planFor(pre.head)
        for (const s of steps) {
            io.output(`plan gh ${s.args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`)
        }
        if (o.dryRun) {
            return done('dry-run', '掲載しません（事前確認はすべて通りました）', {
                plan: steps.map((s) => ({ name: s.name, args: s.args })),
            })
        }
        const artifacts = []
        for (const s of steps) {
            const r = await publishArtifact(m, s, { retries: c.config.publish_retries })
            artifacts.push({
                name: s.name,
                file: s.file,
                status: r.ok ? r.row.status : r.partial ? 'saved_attach_failed' : 'failed',
                number: r.row?.number ?? null,
                attempts: r.attempts,
                reason: r.error ?? '',
            })
        }
        const listed = await listAfter(m)
        for (const a of artifacts) {
            const hit = listed.find((x) => x.name === a.name || x.number === a.number)
            if (hit) {
                Object.assign(a, {
                    number: hit.number,
                    url: hit.url || `https://github.com/${m.repository}/pull/${m.pr!.number}/artifacts/${hit.number}`,
                    commit: hit.commitOid,
                    verified: hit.commitOid === pre.head,
                })
            }
        }
        const bad = artifacts.filter((a) => !['created', 'updated', 'restored'].includes(a.status))
        const status = !bad.length ? 'published' : bad.length === artifacts.length ? 'failed' : 'partial'
        return done(
            status,
            bad.length
                ? `${bad.map((a) => a.name).join('、')} の掲載に失敗しました。publish をもう一度実行してください（同名は更新されます）`
                : '',
            { artifacts, preflight: pre.checks, me: pre.me }
        )
    })
}

export async function prBody(o: Target & { bodyFile: string; out?: string }, io: Io): Promise<void> {
    const c = await context(o, io)
    const m = await readJson<Manifest | null>(path.join(c.evidenceDir, 'manifest.json'), null)
    if (!m) {
        throw new Error('manifest.json がありません。先に build を実行してください')
    }
    if (!usesArtifacts(c.config)) {
        io.output(`pr-body legacy: evidence.mode が ${c.config.mode} のため、管理範囲は作りません`)
        return
    }
    const last = await readJson<Publication | null>(path.join(c.evidenceDir, 'publish-result.json'), null)
    // A result for another commit, repository or PR says nothing about this evidence: neither its links nor its failure.
    const pub =
        last && last.sha === m.after.sha && last.repository === m.repository && last.pr === (m.pr?.number ?? null)
            ? last
            : null
    const names = (m.reports ?? []).map((r) => r.name)
    const fallbackReason =
        pub && !['published', 'dry-run', 'skipped'].includes(pub.status) ? pub.reason || pub.status : null
    const block = buildBlock(
        { ...m, repository: m.repository },
        { mode: c.config.mode, publish: pub?.status === 'dry-run' ? null : pub, artifacts: names, fallbackReason }
    )
    const secrets = await loadSecretValues(c.project, c.config)
    const safe = redact(block, secrets)
    const body = await fs.readFile(o.bodyFile, 'utf8')
    const next = applyBlock(body, safe.text)
    await writeText(o.out ?? o.bodyFile, next)
    io.output(
        `pr-body ${next === body ? '変更なし' : '更新'}${fallbackReason ? `（掲載できていないため従来の形に切り替え: ${fallbackReason}）` : ''}`
    )
    if (fallbackReason && usesLegacy({ mode: c.config.fallback })) {
        io.output('fallback legacy')
    }
}

export async function initCases(o: Target, io: Io): Promise<void> {
    const c = await context(o, io)
    const file = path.join(c.evidenceDir, 'cases.json')
    const cur = await readJson<Metadata & { cases: CaseInput[] }>(file, { issue: { number: c.issue }, cases: [] })
    const have = new Set(cur.cases.map((x) => x.id))
    let added = 0
    for (const phase of ['before', 'after']) {
        const { rows } = parseChecks(
            await fs.readFile(path.join(c.evidenceDir, phase, 'checks.tsv'), 'utf8').catch(() => '')
        )
        for (const r of rows) {
            if (have.has(r.id)) {
                continue
            }
            have.add(r.id)
            added++
            cur.cases.push({
                id: r.id,
                title: r.label,
                category: 'general',
                preconditions: [],
                steps: r.step ? [r.step] : [],
                expectedBasis: '',
                screen: '',
                change: '',
                lookAt: '',
                expectedChange: null,
            })
        }
    }
    await writeJson(file, cur)
    io.output(`cases ${file}（${added} 件追加）`)
}

function parseVitest(text: string) {
    const t = /Tests\s+(?:(\d+) failed\s*\|\s*)?(\d+) passed(?:\s*\|\s*(\d+) (?:skipped|todo))?\s*\((\d+)\)/.exec(text)
    const f = /Test Files\s+(?:(\d+) failed\s*\|\s*)?(\d+) passed/.exec(text)
    if (!t) {
        return null
    }
    return {
        failed: Number(t[1] ?? 0),
        passed: Number(t[2]),
        total: Number(t[4]),
        files: f ? Number(f[2]) + Number(f[1] ?? 0) : null,
    }
}

export async function recordTest(o: Target & TestRecord, io: Io): Promise<void> {
    const c = await context(o, io)
    const code = o.exit ?? null
    const log = o.log ? await fs.readFile(o.log, 'utf8').catch(() => null) : null
    let summary = UNKNOWN
    let status = code === null ? 'inconclusive' : code === 0 ? 'passed' : 'failed'
    const v = log ? parseVitest(log) : null
    if (v) {
        summary = `${v.passed}件成功${v.failed ? `、${v.failed}件失敗` : ''}${v.files ? `（${v.files}ファイル）` : ''}`
        if (v.failed) {
            status = 'failed'
        }
    } else if (o.kind === 'typecheck' && code !== null) {
        summary = code === 0 ? '成功' : '失敗'
    } else if (code !== null) {
        summary = `${UNKNOWN}（終了コード ${code}）`
    }
    const file = path.join(c.evidenceDir, 'tests.json')
    const cur = await readJson<Tests>(file, { tests: [] })
    const secrets = await loadSecretValues(c.project, c.config)
    cur.tests = cur.tests.filter((t) => !(t.name === o.name && t.command === o.command))
    cur.tests.push({
        name: o.name,
        kind: o.kind,
        command: redact(o.command, secrets).text,
        exitCode: code,
        status,
        summary,
        recordedAt: jstStamp(),
    })
    await writeJson(file, cur)
    io.output(`test ${o.name}: ${STATUS_LABEL[status] ?? status}（${summary}）`)
}

export async function status(o: Target, io: Io): Promise<void> {
    const c = await context(o, io)
    const m = await readJson<Manifest | null>(path.join(c.evidenceDir, 'manifest.json'), null)
    const p = await readJson<Publication | null>(path.join(c.evidenceDir, 'publish-result.json'), null)
    io.output(`mode=${c.config.mode} fallback=${c.config.fallback}`)
    io.output(
        m
            ? `verification stage=${m.recommendedStage} 成功 ${m.summary.passed}/失敗 ${m.summary.failed}/未実施 ${m.summary.skipped}/実施不可 ${m.summary.blocked}/判定不能 ${m.summary.inconclusive}`
            : 'verification なし（build 未実行）'
    )
    io.output(p ? `publish status=${p.status} at=${p.at}${p.reason ? ` reason=${p.reason}` : ''}` : 'publish なし')
    const q = await readJson<Publication | null>(path.join(c.evidenceDir, 'publish-plan.json'), null)
    if (q) {
        io.output(`dry-run status=${q.status} at=${q.at}${q.reason ? ` reason=${q.reason}` : ''}`)
    }
}
