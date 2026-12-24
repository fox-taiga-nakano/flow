// 修正前後の checks.tsv・run.json・cases.json から manifest.json を作る。判定はここだけで決める。
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { exists, jstStamp, readJson, short, STATUS, UNKNOWN } from './common.js'
import type { Config } from './config.js'
import { diffImages, pngSize } from './png.js'
import type { Rect } from './png.js'
import { attachKind } from './security.js'
import type { scan } from './security.js'
import { parseChecks } from './tsv.js'

type Run = {
    sha?: string
    startedAt?: string
    exitCode?: number
    branch?: string
    viewport?: string
    browser?: string
    locale?: string
    timezone?: string
    deviceScaleFactor?: number
    scriptSha256?: string
    site?: string
}
export type PullRequest = {
    number: number
    url?: string | null
    branch?: string | null
    base?: string | null
    headSha?: string | null
    note?: string
}
export type CaseInput = {
    id: string
    title?: string
    role?: string
    category?: string
    preconditions?: string[]
    steps?: string[]
    expected?: string
    expectedBasis?: string
    screen?: string
    change?: string
    lookAt?: string
    expectedChange?: boolean | null
    dependsOn?: string[]
    masks?: Rect[]
}
export type Metadata = {
    cases?: CaseInput[]
    issue?: { number: number; title?: string }
    pr?: PullRequest
    unverified?: { item: string; reason: string }[]
    testData?: string[]
    notes?: string
    sample?: boolean
}
export type Tests = {
    tests: {
        name: string
        kind: string
        command: string
        exitCode?: number | null
        status: string
        summary: string
        recordedAt?: string
    }[]
}
type Size = { width: number; height: number }
type Visual = {
    case: string
    before: string | null
    after: string | null
    note: string
    sizes?: { before: Size; after: Size }
    diff: null | {
        file: string
        changedPixels: number
        comparedPixels: number
        maskedPixels: number
        ratio: number
        bbox: Rect | null
    }
}
type Context = {
    issue: { number: number; title?: string }
    pr: PullRequest | null
    repository: string
    config: Config
    now?: string
}
export type Manifest = Awaited<ReturnType<typeof buildManifest>> & {
    fileSizes?: Record<string, number>
    reports?: { name: string; file: string; bytes: number }[]
    security?: { checkedAt: string; hits: { file: string; hits: ReturnType<typeof scan> }[] }
    buildNotes?: string[]
}

/** 検証したコミットと違うときの PR の先頭。同じとき・分からないときは null。 */
export function movedHead(m: { pr: PullRequest | null; after: { sha: string | null } }) {
    const head = m.pr?.headSha
    return head && m.after.sha && head !== m.after.sha ? head : null
}

export const SCHEMA = 1

const PREREQ = /（前提[^）]*）|\(前提[^)]*\)/

/** checks.tsv の 1 行を、その時点の結果（修正前または修正後）に変える。 */
function phaseResult(row: ReturnType<typeof parseChecks>['rows'][number] | undefined | null): {
    status: string
    reason: string
    actual: string
    actualKnown: boolean
    shot?: string
    step?: string
} {
    if (!row) {
        return { status: 'skipped', reason: '実行記録なし', actual: UNKNOWN, actualKnown: false }
    }
    const base = { actual: row.actual, actualKnown: row.actualKnown, shot: row.shot, step: row.step }
    switch (row.result) {
        case 'ok':
            return { ...base, status: 'passed', reason: '' }
        case 'ng':
            return { ...base, status: 'failed', reason: '' }
        case 'skip':
            return { ...base, status: 'skipped', reason: row.reason || '理由の記録なし' }
        case 'blocked':
            return { ...base, status: 'blocked', reason: row.reason || '理由の記録なし' }
        default:
            return { ...base, status: 'inconclusive', reason: row.reason || '理由の記録なし' }
    }
}

async function listFiles(dir: string, kind: string) {
    try {
        return (await fs.readdir(dir)).filter((f) => attachKind(f) === kind).sort()
    } catch {
        return []
    }
}

async function loadPhase(dir: string, name: string) {
    const checks = parseChecks(await fs.readFile(path.join(dir, 'checks.tsv'), 'utf8').catch(() => ''))
    const run = await readJson<Run | null>(path.join(dir, 'run.json'), null)
    return {
        name,
        dir,
        rows: checks.rows,
        problems: checks.problems,
        run,
        images: await listFiles(dir, 'image'),
        videos: await listFiles(dir, 'video'),
    }
}

/**
 * @param {string} evidenceDir  <Issue ディレクトリ>/evidence
 * @param {object} ctx  { issue:{number,title}, pr:{number,url,branch,base,headSha}, repository, config, now }
 */
export async function buildManifest(evidenceDir: string, ctx: Context) {
    const meta = await readJson<Metadata>(path.join(evidenceDir, 'cases.json'), {})
    const tests = await readJson<Tests>(path.join(evidenceDir, 'tests.json'), { tests: [] })
    const before = await loadPhase(path.join(evidenceDir, 'before'), 'before')
    const after = await loadPhase(path.join(evidenceDir, 'after'), 'after')
    const consistency: { level: string; code: string; message: string }[] = []
    const warn = (level: string, code: string, message: string) => consistency.push({ level, code, message })

    for (const p of [before, after]) {
        for (const msg of p.problems) {
            warn('error', 'tsv', `${p.name}: ${msg}`)
        }
        if (!p.rows.length) {
            warn(p.name === 'after' ? 'error' : 'warn', 'no-checks', `${p.name}/checks.tsv に確認結果がありません`)
        }
        if (!p.run) {
            warn('warn', 'no-run', `${p.name}/run.json がありません（コミット SHA・環境を記録できていません）`)
        }
        const ids = new Set<string>()
        for (const r of p.rows) {
            if (ids.has(r.id)) {
                warn('error', 'dup-id', `${p.name}: 検証ケース ID が重複しています（${r.id}）`)
            }
            ids.add(r.id)
        }
    }

    const metaById = new Map((meta.cases ?? []).map((c) => [c.id, c]))
    const beforeById = new Map(before.rows.map((r) => [r.id, r]))
    const afterById = new Map(after.rows.map((r) => [r.id, r]))
    const ids = [...new Set([...before.rows.map((r) => r.id), ...after.rows.map((r) => r.id), ...metaById.keys()])]
    ids.sort((a, b) => {
        const oa = (afterById.get(a) ?? beforeById.get(a))?.order ?? 9999
        const ob = (afterById.get(b) ?? beforeById.get(b))?.order ?? 9999
        return oa - ob || a.localeCompare(b)
    })

    const threshold = ctx.config.diff_threshold
    const cases: (Required<Omit<CaseInput, 'dependsOn'>> & {
        dependsOn: string[] | null
        label: string
        before: ReturnType<typeof phaseResult>
        after: ReturnType<typeof phaseResult>
        reproduction: 'reproduced' | 'not-reproduced' | 'not-run' | 'unknown'
        verdict: { status: string; reason: string }
    })[] = []
    const diffDir = path.join(evidenceDir, 'diff')
    await fs.rm(diffDir, { recursive: true, force: true })
    for (const id of ids) {
        const b = beforeById.get(id)
        const a = afterById.get(id)
        const m = metaById.get(id) ?? { id }
        const label = a?.label || b?.label || m.title || id
        if (b && a && (b.label !== a.label || b.expected !== a.expected)) {
            warn(
                'error',
                'label-mismatch',
                `${id}: 修正前後で確認項目または期待値が違います（修正前「${b.label}」／修正後「${a.label}」）。期待値を修正後の結果に合わせて変えていないか確かめてください`
            )
        }
        if ((b?.idGenerated || a?.idGenerated) && (!b || !a)) {
            warn('warn', 'order-match', `${id}: ID が無い行を行順で対応付けました。修正前後で行数が違います`)
        }
        if (!b) {
            warn('warn', 'no-before', `${id}: 修正前の記録がありません`)
        }
        if (!a) {
            warn('warn', 'no-after', `${id}: 修正後の記録がありません（未実施として扱います）`)
        }
        const pb = b ? phaseResult(b) : { ...phaseResult(null), reason: '修正前の記録なし' }
        const pa = phaseResult(a)
        const isPrereq = m.role ? m.role === 'prereq' : PREREQ.test(label)
        cases.push({
            id,
            title: m.title || label,
            label,
            category: m.category || 'general',
            role: isPrereq ? 'prereq' : 'check',
            preconditions: m.preconditions ?? [],
            steps: m.steps ?? (a?.step || b?.step ? [a?.step || b!.step!] : []),
            expected: a?.expected || b?.expected || m.expected || UNKNOWN,
            expectedBasis: m.expectedBasis || '',
            screen: m.screen || '',
            change: m.change || '',
            lookAt: m.lookAt || '',
            expectedChange: m.expectedChange ?? null,
            dependsOn: m.dependsOn ?? null,
            masks: m.masks ?? [],
            before: pb,
            after: pa,
            reproduction: !b
                ? 'unknown'
                : b.result === 'ng'
                  ? 'reproduced'
                  : b.result === 'ok'
                    ? 'not-reproduced'
                    : 'not-run',
            verdict: { status: pa.status, reason: pa.reason },
        })
    }

    // 前提が成立していないとき、後ろの確認は「実施不可」にする（成功・失敗の判断材料にならないため）
    let brokenPrereq = null
    for (const c of cases) {
        if (c.role === 'prereq' && ['failed', 'blocked'].includes(c.after.status)) {
            brokenPrereq ??= c
        }
        const deps = c.dependsOn
        if (c.role === 'check' && c.after.status !== 'blocked') {
            const broken = deps
                ? cases.find((x) => deps.includes(x.id) && ['failed', 'blocked'].includes(x.after.status))
                : brokenPrereq
            if (broken && ['failed', 'skipped'].includes(c.after.status)) {
                c.verdict = {
                    status: 'blocked',
                    reason: `前提 ${broken.id}「${broken.title}」が成立していないため実施できません（元の結果: ${c.after.status === 'failed' ? '失敗' : '未実施'}）`,
                }
            }
        }
        if (c.verdict.status === 'skipped' && !c.verdict.reason) {
            c.verdict.reason = '修正後に実施されていません'
        }
    }

    // 画面比較。差分は見た目の確認用で、判定には使わない
    const visuals: Visual[] = []
    for (const c of cases) {
        const shot = { before: c.before.shot || null, after: c.after.shot || null }
        const sname = (s: string | null) => (s ? `${s}.png` : null)
        const fb = sname(shot.before)
        const fa = sname(shot.after)
        const hasB = fb && (await exists(path.join(before.dir, fb)))
        const hasA = fa && (await exists(path.join(after.dir, fa)))
        if (shot.before && !hasB) {
            warn('warn', 'missing-shot', `${c.id}: 修正前の画像がありません（${fb}）`)
        }
        if (shot.after && !hasA) {
            warn('warn', 'missing-shot', `${c.id}: 修正後の画像がありません（${fa}）`)
        }
        const v: Visual = {
            case: c.id,
            before: hasB ? `before/${fb}` : null,
            after: hasA ? `after/${fa}` : null,
            diff: null,
            note: '',
        }
        if (hasB && hasA) {
            try {
                const bb = await fs.readFile(path.join(before.dir, fb))
                const ab = await fs.readFile(path.join(after.dir, fa))
                const r = diffImages(bb, ab, { masks: c.masks, threshold })
                v.sizes = { before: pngSize(bb), after: pngSize(ab) }
                if (r.comparable) {
                    const rel = `diff/${c.id}.png`
                    await fs.mkdir(diffDir, { recursive: true })
                    await fs.writeFile(path.join(evidenceDir, rel), r.image)
                    v.diff = {
                        file: rel,
                        changedPixels: r.changedPixels,
                        comparedPixels: r.comparedPixels,
                        maskedPixels: r.maskedPixels,
                        ratio: r.ratio,
                        bbox: r.bbox,
                    }
                } else {
                    v.note = r.reason
                }
            } catch (e) {
                v.note = `画像を比較できません: ${e instanceof Error ? e.message : String(e)}`
            }
        } else if (hasA || hasB) {
            v.note = `${hasA ? '修正前' : '修正後'}の画像がないため、比較しません`
        }
        if (hasA || hasB) {
            visuals.push(v)
        }
    }

    // 確認項目に紐づかない画面（従来の 3 列の checks.tsv には画像の列が無い）。
    // 修正前後に同じ名前の画像があれば、画面（S01 …）として並べる。どの確認項目の画像かは推測しない
    const used = new Set(
        cases
            .flatMap((c) => [c.before.shot, c.after.shot])
            .filter(Boolean)
            .map((s) => `${s}.png`)
    )
    const screens: { id: string; title: string; file: string }[] = []
    const imagesB = await listFiles(before.dir, 'image')
    const imagesA = new Set(await listFiles(after.dir, 'image'))
    for (const f of imagesB.filter((x) => !used.has(x) && imagesA.has(x))) {
        const id = `S${String(screens.length + 1).padStart(2, '0')}`
        const v: Visual = { case: id, before: `before/${f}`, after: `after/${f}`, diff: null, note: '' }
        try {
            const bb = await fs.readFile(path.join(before.dir, f))
            const ab = await fs.readFile(path.join(after.dir, f))
            const r = diffImages(bb, ab, { masks: [], threshold })
            v.sizes = { before: pngSize(bb), after: pngSize(ab) }
            if (r.comparable) {
                await fs.mkdir(diffDir, { recursive: true })
                await fs.writeFile(path.join(evidenceDir, `diff/${id}.png`), r.image)
                v.diff = {
                    file: `diff/${id}.png`,
                    changedPixels: r.changedPixels,
                    comparedPixels: r.comparedPixels,
                    maskedPixels: r.maskedPixels,
                    ratio: r.ratio,
                    bbox: r.bbox,
                }
            } else {
                v.note = r.reason
            }
        } catch (e) {
            v.note = `画像を比較できません: ${e instanceof Error ? e.message : String(e)}`
        }
        screens.push({ id, title: f.replace(/\.png$/, ''), file: f })
        visuals.push(v)
    }

    // 環境と SHA
    const rb = before.run
    const ra = after.run
    const env = {
        viewport: ra?.viewport || rb?.viewport || UNKNOWN,
        deviceScaleFactor: ra?.deviceScaleFactor ?? rb?.deviceScaleFactor ?? UNKNOWN,
        browser: ra?.browser || rb?.browser || UNKNOWN,
        locale: ra?.locale || rb?.locale || UNKNOWN,
        timezone: ra?.timezone || rb?.timezone || UNKNOWN,
        scriptSha256: { before: rb?.scriptSha256 ?? null, after: ra?.scriptSha256 ?? null },
        site: ra?.site || rb?.site || '',
    }
    for (const k of ['viewport', 'deviceScaleFactor', 'browser', 'locale', 'timezone'] as const) {
        if (rb && ra && rb[k] !== undefined && ra[k] !== undefined && String(rb[k]) !== String(ra[k])) {
            warn(
                'error',
                'env-mismatch',
                `修正前後で ${k} が違います（修正前 ${rb[k]}／修正後 ${ra[k]}）。比較できません`
            )
        }
    }
    if (rb?.scriptSha256 && ra?.scriptSha256 && rb.scriptSha256 !== ra.scriptSha256) {
        warn(
            'warn',
            'script-changed',
            '修正前後で repro.sh の内容が違います。直した理由が repro.md に書かれているか確かめてください'
        )
    }
    if (rb?.sha && ra?.sha && rb.sha === ra.sha) {
        warn('error', 'same-sha', `修正前後のコミットが同じです（${short(ra.sha)}）。修正前後の比較になっていません`)
    }
    if (ctx.pr?.headSha && ra?.sha && ctx.pr.headSha !== ra.sha) {
        warn(
            'warn',
            'head-moved',
            `修正後の検証コミット ${short(ra.sha)} が PR の先頭 ${short(ctx.pr.headSha)} と違います`
        )
    }
    if (ra?.exitCode !== undefined && ra.exitCode !== 0) {
        warn(
            'warn',
            'after-exit',
            `修正後の repro.sh が終了コード ${ra.exitCode} で終わっています（途中で止まった可能性）`
        )
    }

    const summary = Object.fromEntries(STATUS.map((s) => [s, cases.filter((c) => c.verdict.status === s).length]))
    summary.total = cases.length
    summary.reproduced = cases.filter((c) => c.reproduction === 'reproduced').length
    summary.checkedCases = cases.filter((c) => c.role === 'check').length

    const hasError = consistency.some((x) => x.level === 'error')
    const testFailed = (tests.tests ?? []).some((t) => t.status === 'failed')
    let recommendedStage
    if (!cases.length || !after.rows.length) {
        recommendedStage = '要確認'
    } else if (summary.failed! > 0 || testFailed) {
        recommendedStage = '検証NG'
    } else if (summary.blocked! > 0 || summary.inconclusive! > 0 || hasError) {
        recommendedStage = '要確認'
    } else {
        recommendedStage = '検証済'
    }

    const unverified = [
        ...(meta.unverified ?? []),
        ...cases
            .filter((c) => ['skipped', 'blocked', 'inconclusive'].includes(c.verdict.status))
            .map((c) => ({ item: `${c.id} ${c.title}`, reason: c.verdict.reason, status: c.verdict.status })),
    ]

    return {
        schema: SCHEMA,
        generatedAt: jstStamp(ctx.now ? new Date(ctx.now) : new Date()),
        issue: { number: ctx.issue.number, title: ctx.issue.title ?? meta.issue?.title ?? '' },
        pr: ctx.pr ?? null,
        repository: ctx.repository,
        before: {
            sha: rb?.sha ?? null,
            runAt: rb?.startedAt ?? null,
            exitCode: rb?.exitCode ?? null,
            branch: rb?.branch ?? null,
        },
        after: {
            sha: ra?.sha ?? null,
            runAt: ra?.startedAt ?? null,
            exitCode: ra?.exitCode ?? null,
            branch: ra?.branch ?? null,
        },
        environment: env,
        cases,
        visuals,
        screens,
        summary,
        tests: tests.tests ?? [],
        unverified,
        videos: [
            ...before.videos.map((f) => ({ phase: 'before', file: `before/${f}` })),
            ...after.videos.map((f) => ({ phase: 'after', file: `after/${f}` })),
        ],
        consistency,
        recommendedStage,
        testData: meta.testData ?? [],
        notes: meta.notes ?? '',
        sample: !!meta.sample,
    }
}

export const verdictLine = (m: Manifest) =>
    `成功 ${m.summary.passed}・失敗 ${m.summary.failed}・未実施 ${m.summary.skipped}・実施不可 ${m.summary.blocked}・判定不能 ${m.summary.inconclusive}`
