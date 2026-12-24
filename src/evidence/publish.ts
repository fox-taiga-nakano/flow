// GitHub PR Artifacts への掲載。公式の gh 拡張（github/gh-pr-artifact）を使う。検証の成否とは別に、掲載の成否を publish-result.json に残す。
import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { jstStamp, short } from './common.js'
import type { Manifest } from './manifest.js'
import type { Attachment } from './reports.js'
import { redact } from './security.js'

type Target = { repository: string; pr: Manifest['pr']; after: { sha: string | null } }
export type GhPr = {
    number: number
    state: string
    headRefName: string
    baseRefName: string
    headRefOid: string
    url: string
}
type Artifact = { name: string; number: number; url?: string; commitOid: string }
export type Check = { id: string; ok: boolean; detail: string }

const TRANSIENT = /timeout|timed out|ECONN|EOF|\b5\d\d\b|rate limit|temporar|try again/i
const NAMES: Record<string, string> = {
    'verification-report': 'verification-report.html',
    'visual-diff': 'visual-diff.html',
    'operation-evidence': 'operation-evidence.md',
}

export function gh(
    args: string[],
    { cwd, env = process.env, input }: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string } = {}
) {
    const bin = env.FLOW_EVIDENCE_GH || 'gh'
    const r = spawnSync(bin, args, { cwd, env, input, encoding: 'utf8', timeout: 5 * 60 * 1000 })
    return {
        code: r.status ?? (r.error ? 127 : 1),
        out: r.stdout ?? '',
        err: (r.stderr ?? '') + (r.error ? String(r.error.message) : ''),
    }
}

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
/** GitHub の比較 API が返すファイルの上限。届いたら全部を確かめられない */
const COMPARE_MAX_FILES = 300

/** 検証したコミットから PR の先頭までの変更が、テストのファイルだけか。確かめられないときは false。 */
function onlyTestsChanged(repo: string, from: string, to: string, env: NodeJS.ProcessEnv) {
    const r = gh(['api', `repos/${repo}/compare/${from}...${to}`], { env })
    try {
        const { status, files } = JSON.parse(r.out) as {
            status: string
            files: { filename: string; previous_filename?: string }[]
        }
        return (
            r.code === 0 &&
            status === 'ahead' &&
            files.length < COMPARE_MAX_FILES &&
            files.every((f) => TEST_FILE.test(f.filename) && TEST_FILE.test(f.previous_filename ?? f.filename))
        )
    } catch {
        return false
    }
}

const first = (s: string) => String(s).trim().split(/\r?\n/)[0]?.slice(0, 300) ?? ''

/** 読み取りだけの事前確認。どれか 1 つでも失敗したら、掲載しない（status と理由を返す）。 */
export function preflight(manifest: Target, { env = process.env } = {}) {
    const checks: Check[] = []
    const stop = (status: string, reason: string) => ({ ok: false as const, status, reason, checks })
    const add = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail })
    const repo = manifest.repository
    const pr = manifest.pr?.number
    if (!repo || !pr) {
        return stop('pr_mismatch', 'manifest にリポジトリまたは PR 番号がありません')
    }

    const v = gh(['--version'], { env })
    if (v.code !== 0) {
        return (add('gh', false, 'gh を実行できません'), stop('gh_missing', 'gh コマンドがありません'))
    }
    add('gh', true, first(v.out))

    const ext = gh(['extension', 'list'], { env })
    const hasExt = /pr-artifact/.test(ext.out)
    add('extension', hasExt, hasExt ? 'gh pr-artifact あり' : 'gh pr-artifact なし')
    if (!hasExt) {
        return stop(
            'extension_missing',
            'gh の拡張がありません。gh extension install github/gh-pr-artifact を実行してください'
        )
    }

    // gh auth status は、無効なトークンの別アカウントが 1 つあるだけで失敗する。今使うアカウントで API が通るかで確かめる
    const auth = gh(['api', 'user', '-q', '.login'], { env })
    add('auth', auth.code === 0, auth.code === 0 ? '認証済み' : first(redact(auth.err || auth.out).text))
    if (auth.code !== 0) {
        return stop(
            'auth_error',
            'GitHub の認証が通りません。gh auth status で、今使っているアカウントのトークンを確認してください'
        )
    }

    const perm = gh(['api', `repos/${repo}`, '--jq', '.permissions.push'], { env })
    const canPush = perm.code === 0 && first(perm.out) === 'true'
    add(
        'permission',
        canPush,
        canPush ? '書き込み権限あり' : `書き込み権限を確認できません（${first(redact(perm.err || perm.out).text)}）`
    )
    if (!canPush) {
        return stop('no_permission', 'このリポジトリへの書き込み権限が確認できません（添付に必要です）')
    }

    const view = gh(
        ['pr', 'view', String(pr), '-R', repo, '--json', 'number,state,headRefOid,headRefName,baseRefName,url'],
        { env }
    )
    let info: GhPr | null = null
    try {
        info = JSON.parse(view.out)
    } catch {
        /* 下で扱う */
    }
    if (view.code !== 0 || !info) {
        add('pr', false, first(redact(view.err || view.out).text))
        return stop('pr_mismatch', `PR #${pr} を取得できません`)
    }
    add(
        'pr',
        info.number === pr && info.state === 'OPEN',
        `#${info.number} ${info.state} ${info.headRefName}→${info.baseRefName}`
    )
    if (info.number !== pr || info.state !== 'OPEN') {
        return stop('pr_mismatch', `PR #${pr} が open ではありません（${info.state}）`)
    }
    if (manifest.pr!.branch && manifest.pr!.branch !== info.headRefName) {
        add('branch', false, `manifest ${manifest.pr!.branch} ≠ PR ${info.headRefName}`)
        return stop(
            'pr_mismatch',
            'manifest のブランチと PR のブランチが違います。別の Issue の検証結果の可能性があります'
        )
    }
    if (!manifest.after.sha) {
        return stop('no_sha', '修正後のコミット SHA が記録されていません（run.json なし）。掲載しません')
    }
    const same = info.headRefOid === manifest.after.sha
    const testsOnly = !same && onlyTestsChanged(repo, manifest.after.sha, info.headRefOid, env)
    add(
        'head',
        same || testsOnly,
        same
            ? `先頭 ${short(info.headRefOid)} と一致`
            : `検証 ${short(manifest.after.sha)} ≠ PR の先頭 ${short(info.headRefOid)}${testsOnly ? '（違いはテストのファイルだけ）' : ''}`
    )
    if (testsOnly && manifest.pr!.headSha !== info.headRefOid) {
        return stop(
            'head_moved',
            `レポートに PR の先頭 ${short(info.headRefOid)} が書かれていません。build を実行し直してください`
        )
    }
    if (!same && !testsOnly) {
        return stop(
            'head_moved',
            `検証後に PR へ追加の push があります（検証 ${manifest.after.sha.slice(0, 7)}、先頭 ${info.headRefOid.slice(0, 7)}）。古い結果を最新の結果として掲載しないため、再検証してください`
        )
    }

    const list = gh(
        [
            'pr-artifact',
            'list',
            String(pr),
            '-R',
            repo,
            '--commit',
            'all',
            '--json',
            'number,name,type,creator,commitOid',
        ],
        { env }
    )
    let existing: Artifact[] = []
    try {
        existing = JSON.parse(list.out || '[]')
    } catch {
        /* 下で扱う */
    }
    add(
        'preview',
        list.code === 0,
        list.code === 0 ? `既存の Artifact ${existing.length} 件` : first(redact(list.err || list.out).text)
    )
    if (list.code !== 0) {
        return stop(
            'preview_unavailable',
            'PR Artifacts を読めません。Feature preview の有効化、または拡張のバージョンを確認してください'
        )
    }
    const me = gh(['api', 'user', '--jq', '.login'], { env })
    return {
        ok: true as const,
        checks,
        existing,
        me: me.code === 0 ? first(me.out) : null,
        head: info.headRefOid,
        pr: info,
    }
}

/** 掲載の計画（実行するコマンド）。dry-run ではこれを表示するだけ。commit は、レポートを結び付けるコミット。 */
export function plan(
    manifest: Target,
    commit: string | null,
    reportsDir: string,
    files: { name: string; file: string }[],
    attachments: Attachment[]
) {
    return files.map((f) => {
        const args = [
            'pr-artifact',
            'publish',
            String(manifest.pr!.number),
            '-R',
            manifest.repository,
            '--commit',
            commit ?? '',
        ]
        if (f.name === 'operation-evidence') {
            const seen = new Set<string>()
            for (const a of attachments) {
                if (seen.has(a.as)) {
                    continue
                }
                seen.add(a.as)
                args.push('--attach', a.kind === 'image' && a.alt ? `${a.as}#${a.alt.replace(/#/g, '')}` : a.as)
            }
        }
        args.push(`${f.file}#${f.name}`)
        return { name: f.name, file: f.file, cwd: reportsDir, args }
    })
}

export function parsePublishOutput(out: string) {
    const rows = []
    for (const line of String(out).split(/\r?\n/)) {
        const c = line.split('\t')
        if (c.length >= 3 && ['created', 'updated', 'restored', 'skipped', 'failed'].includes(c[0]!)) {
            rows.push({
                status: c[0]!,
                number: Number(c[1]) || null,
                name: c[2],
                source: c[3] ?? '',
                reason: c[4] ?? '',
            })
        }
    }
    return rows
}

export async function publish(
    _manifest: Target,
    step: ReturnType<typeof plan>[number],
    { env = process.env, retries = 3, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)) } = {}
) {
    let last
    for (let i = 1; i <= retries; i++) {
        last = gh(step.args, { cwd: step.cwd, env })
        const rows = parsePublishOutput(last.out)
        const ok = rows.find((r) => ['created', 'updated', 'restored'].includes(r.status))
        if (last.code === 0 && ok) {
            return { ok: true as const, attempts: i, row: ok }
        }
        // 保存はできたが添付に失敗した場合は、終了コードが 0 でなくても成功状態の行が出る（再試行しても同じ失敗になる）
        if (ok) {
            return {
                ok: false as const,
                partial: true,
                attempts: i,
                row: ok,
                error: first(redact(ok.reason || last.err).text),
            }
        }
        const msg = redact(last.err || last.out).text
        if (i < retries && TRANSIENT.test(msg)) {
            await sleep(2000 * i)
            continue
        }
        return { ok: false as const, attempts: i, error: first(msg), code: last.code }
    }
    return { ok: false as const, attempts: retries, error: first(redact(last?.err ?? '').text) }
}

export async function listAfter(manifest: Target, { env = process.env } = {}) {
    const r = gh(
        [
            'pr-artifact',
            'list',
            String(manifest.pr!.number),
            '-R',
            manifest.repository,
            '--json',
            'number,name,type,commitOid,url,creator',
        ],
        { env }
    )
    try {
        return JSON.parse(r.out || '[]') as Artifact[]
    } catch {
        return []
    }
}

export const reportFiles = (names: string[]) => names.map((n) => ({ name: n, file: NAMES[n]! }))
export const stamp = () => jstStamp()
export async function linkOrCopy(src: string, dst: string) {
    await fs.mkdir(path.dirname(dst), { recursive: true })
    await fs.rm(dst, { force: true })
    try {
        await fs.link(src, dst)
    } catch {
        await fs.copyFile(src, dst)
    }
}
