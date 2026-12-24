import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vite-plus/test'

import { generate } from '../../scripts/evidence-samples.js'
import { createProgram } from '../../src/cli/commands.js'
import { FlowPaths } from '../../src/core/paths.js'
import { esc, mdCell } from '../../src/evidence/common.js'
import { DEFAULTS, loadConfig } from '../../src/evidence/config.js'
import { decodePng, diffImages, encodePng } from '../../src/evidence/png.js'
import { applyBlock } from '../../src/evidence/prbody.js'
import { plan } from '../../src/evidence/publish.js'
import { renderOperation } from '../../src/evidence/reports.js'
import { attachKind, loadSecretValues, redact, scan } from '../../src/evidence/security.js'
import { parseChecks } from '../../src/evidence/tsv.js'
import { temp } from '../helpers.js'
const SHA_B = 'b'.repeat(40)
const SHA_A = 'a'.repeat(40)

/** 単色の PNG（サイズ違い・差分の検査用） */
async function png(w: number, h: number, paint?: (set: (x: number, y: number) => void) => void) {
    const rgba = Buffer.alloc(w * h * 4, 255)
    paint?.((x, y) => rgba.set([200, 0, 0, 255], (y * w + x) * 4))
    return encodePng({ width: w, height: h, rgba }) as Buffer
}

type Row = [string, string, string, string?, string?, string?, string?, string?]
const tsv = (rows: Row[]) => `${rows.map((r) => r.map((c) => c ?? '').join('\t')).join('\n')}\n`

type Fixture = {
    before?: Row[]
    after?: Row[]
    cases?: object[]
    beforeImgs?: Record<string, Buffer>
    afterImgs?: Record<string, Buffer>
    videos?: string[]
    runBefore?: object | null
    runAfter?: object | null
    title?: string
}
const run = (sha: string, extra: object = {}) => ({
    sha,
    branch: 'fix/x',
    startedAt: '2026-12-17T10:00:00',
    exitCode: 0,
    viewport: '1280x720',
    deviceScaleFactor: 1,
    browser: 'chromium/chromium',
    locale: 'ja-JP',
    timezone: 'Asia/Tokyo',
    scriptSha256: 's1',
    ...extra,
})

/** プロジェクト（.flow/WORKFLOW.md）と Issue ディレクトリを作る。 */
async function fixture(number: number, f: Fixture = {}, mode = 'both', root?: string) {
    const project = root ?? (await temp())
    await fs.mkdir(path.join(project, '.flow'), { recursive: true })
    await fs.writeFile(
        path.join(project, '.flow', 'WORKFLOW.md'),
        `---\nversion: 1\nevidence:\n  mode: ${mode}\nvars:\n  main: ${project}\n  owner: o\n  repo: r\n---\n`
    )
    const dir = path.join(project, '.dev', 'issues', `2-検証済_${number}`)
    const ev = path.join(dir, 'evidence')
    for (const p of ['before', 'after']) {
        await fs.mkdir(path.join(ev, p), { recursive: true })
    }
    const before = f.before ?? [['NG', 'ボタンが出ない', '(無いこと) 店舗受取', 'C01', '「店舗受取」あり', '01-home']]
    const after = f.after ?? [['OK', 'ボタンが出ない', '(無いこと) 店舗受取', 'C01', '「店舗受取」なし', '01-home']]
    await fs.writeFile(path.join(ev, 'before', 'checks.tsv'), tsv(before))
    await fs.writeFile(path.join(ev, 'after', 'checks.tsv'), tsv(after))
    if (f.runBefore !== null) {
        await fs.writeFile(path.join(ev, 'before', 'run.json'), JSON.stringify(f.runBefore ?? run(SHA_B)))
    }
    if (f.runAfter !== null) {
        await fs.writeFile(path.join(ev, 'after', 'run.json'), JSON.stringify(f.runAfter ?? run(SHA_A)))
    }
    for (const [n, b] of Object.entries(f.beforeImgs ?? { '01-home': await png(40, 30) })) {
        await fs.writeFile(path.join(ev, 'before', `${n}.png`), b)
    }
    for (const [n, b] of Object.entries(f.afterImgs ?? { '01-home': await png(40, 30, (s) => s(3, 3)) })) {
        await fs.writeFile(path.join(ev, 'after', `${n}.png`), b)
    }
    for (const v of f.videos ?? []) {
        await fs.writeFile(path.join(ev, 'before', v), 'x')
        await fs.writeFile(path.join(ev, 'after', v), 'x')
    }
    await fs.writeFile(
        path.join(ev, 'cases.json'),
        JSON.stringify({
            issue: { number, title: f.title ?? `Issue ${number} のタイトル` },
            cases: f.cases ?? [],
            pr: { number: 9 },
        })
    )
    await fs.writeFile(path.join(dir, 'issue.md'), `# ${f.title ?? `Issue ${number} のタイトル`}\n`)
    return { project, dir, ev }
}

async function cli(args: string[], env: Record<string, string> = {}) {
    const r = spawnSync(process.execPath, [path.resolve('dist/main.mjs'), ...args], {
        encoding: 'utf8',
        env: { ...process.env, ...env },
    })
    if (r.error) {
        throw r.error
    }
    return { code: r.status ?? 1, out: r.stdout, err: r.stderr }
}
const build = (n: number, fx: { project: string; dir: string }, extra: string[] = []) =>
    cli([
        '--project',
        fx.project,
        'evidence',
        'build',
        String(n),
        '--dir',
        fx.dir,
        '--pr',
        '9',
        '--repo',
        'o/r',
        '--offline',
        ...extra,
    ])
const manifest = async (fx: { ev: string }) => JSON.parse(await fs.readFile(path.join(fx.ev, 'manifest.json'), 'utf8'))

describe('checks.tsv', () => {
    it('reads the legacy 3-column format and numbers rows by order', async () => {
        const { rows, problems } = parseChecks('OK\tラベル1\t期待1\nNG\tラベル2\t(無いこと) x\n')
        expect(problems).toEqual([])
        expect(rows.map((r: { id: string }) => r.id)).toEqual(['C01', 'C02'])
        expect(rows[0]!.actual).toBe('未取得')
        expect(rows[0]!.actualKnown).toBe(false)
    })
    it('reads extended columns and reports unknown results', async () => {
        const { rows, problems } = parseChecks('SKIP\tL\tE\tC07\t\t\t\t理由\nOOPS\tx\ty\n')
        expect(rows[0]).toMatchObject({ result: 'skip', id: 'C07', reason: '理由' })
        expect(problems).toHaveLength(1)
    })
})

describe('png', () => {
    it('round-trips and compares pixels, never scaling different sizes', async () => {
        const a = await png(20, 10)
        const b = await png(20, 10, (s) => {
            s(1, 1)
            s(2, 1)
        })
        expect(decodePng(a)).toMatchObject({ width: 20, height: 10 })
        const same = diffImages(a, a)
        expect(same).toMatchObject({ comparable: true, changedPixels: 0 })
        const d = diffImages(a, b)
        expect(d).toMatchObject({ comparable: true, changedPixels: 2, bbox: { x: 1, y: 1, w: 2, h: 1 } })
        const masked = diffImages(a, b, { masks: [{ x: 0, y: 0, w: 5, h: 5 }] })
        expect(masked).toMatchObject({ changedPixels: 0, maskedPixels: 25 })
        const other = diffImages(a, await png(30, 10))
        expect(other.comparable).toBe(false)
        expect(other.reason).toContain('20x10')
        expect(other.reason).toContain('30x10')
        expect(other.image).toBeUndefined()
    })
})

describe('verdicts', () => {
    it('all passed: 検証済, and before NG means the bug reproduced', async () => {
        const fx = await fixture(1)
        expect((await build(1, fx)).code).toBe(0)
        const m = await manifest(fx)
        expect(m.summary).toMatchObject({ passed: 1, failed: 0, total: 1, reproduced: 1 })
        expect(m.recommendedStage).toBe('検証済')
        expect(m.cases[0]).toMatchObject({ reproduction: 'reproduced', verdict: { status: 'passed' } })
        expect(m.before.sha).toBe(SHA_B)
        expect(m.after.sha).toBe(SHA_A)
    })
    it('partial failure: 検証NG, and a changed screen alone is never a pass', async () => {
        const fx = await fixture(2, {
            before: [
                ['NG', 'A', 'a', 'C01', '1', '01-home'],
                ['NG', 'B', 'b', 'C02', '2', '01-home'],
            ],
            after: [
                ['OK', 'A', 'a', 'C01', 'a', '01-home'],
                ['NG', 'B', 'b', 'C02', '2', '01-home'],
            ],
        })
        await build(2, fx)
        const m = await manifest(fx)
        expect(m.summary).toMatchObject({ passed: 1, failed: 1 })
        expect(m.recommendedStage).toBe('検証NG')
        expect(m.visuals.every((v: { diff: { changedPixels: number } }) => v.diff.changedPixels > 0)).toBe(true)
    })
    it('skipped needs a reason and is listed as 未確認; it is not a pass', async () => {
        const fx = await fixture(3, {
            before: [
                ['OK', 'A', 'a', 'C01', 'x'],
                ['SKIP', 'B', 'b', 'C02', '', '', '', '未準備'],
            ],
            after: [
                ['OK', 'A', 'a', 'C01', 'x'],
                ['SKIP', 'B', 'b', 'C02', '', '', '', '未準備'],
            ],
        })
        await build(3, fx)
        const m = await manifest(fx)
        expect(m.summary).toMatchObject({ passed: 1, skipped: 1 })
        expect(m.unverified.some((u: { reason: string }) => u.reason === '未準備')).toBe(true)
    })
    it('a missing after row is 未実施, not a success', async () => {
        const fx = await fixture(4, {
            before: [
                ['NG', 'A', 'a', 'C01'],
                ['NG', 'B', 'b', 'C02'],
            ],
            after: [['OK', 'A', 'a', 'C01']],
        })
        await build(4, fx)
        const m = await manifest(fx)
        expect(m.cases.find((c: { id: string }) => c.id === 'C02').verdict.status).toBe('skipped')
        expect(m.consistency.some((x: { code: string }) => x.code === 'no-after')).toBe(true)
    })
    it('inconclusive is not 検証済 and keeps its reason', async () => {
        const fx = await fixture(5, {
            before: [['NG', 'A', 'a', 'C01']],
            after: [['INCONCLUSIVE', 'A', 'a', 'C01', '', '', '', '読み込み中のまま']],
        })
        await build(5, fx)
        const m = await manifest(fx)
        expect(m.summary.inconclusive).toBe(1)
        expect(m.recommendedStage).toBe('要確認')
        expect(m.cases[0].verdict.reason).toBe('読み込み中のまま')
    })
    it('a failed prerequisite blocks the checks that follow it', async () => {
        const fx = await fixture(6, {
            before: [
                ['OK', '対象の注文がある（前提）', 'SQL = 1', 'C01'],
                ['NG', 'X', 'x', 'C02'],
            ],
            after: [
                ['NG', '対象の注文がある（前提）', 'SQL = 1', 'C01', 'SQL = 0'],
                ['NG', 'X', 'x', 'C02', 'y'],
            ],
        })
        await build(6, fx)
        const m = await manifest(fx)
        expect(m.cases[1].verdict.status).toBe('blocked')
        expect(m.cases[1].verdict.reason).toContain('C01')
    })
    it('never fills an unknown actual value', async () => {
        const fx = await fixture(7, { before: [['NG', 'A', 'a']], after: [['OK', 'A', 'a']] })
        await build(7, fx)
        const m = await manifest(fx)
        expect(m.cases[0].after.actual).toBe('未取得')
        expect(m.cases[0].after.actualKnown).toBe(false)
    })
    it('flags a label that changed between before and after (expected value edited to fit the result)', async () => {
        const fx = await fixture(8, { before: [['NG', 'A', '期待 1', 'C01']], after: [['OK', 'A', '期待 2', 'C01']] })
        await build(8, fx)
        const m = await manifest(fx)
        expect(
            m.consistency.some(
                (x: { code: string; level: string }) => x.code === 'label-mismatch' && x.level === 'error'
            )
        ).toBe(true)
        expect(m.recommendedStage).toBe('要確認')
    })
    it('flags identical before/after commits and a different viewport', async () => {
        const fx = await fixture(9, { runBefore: run(SHA_A), runAfter: run(SHA_A, { viewport: '800x600' }) })
        await build(9, fx)
        const codes = (await manifest(fx)).consistency.map((x: { code: string }) => x.code)
        expect(codes).toContain('same-sha')
        expect(codes).toContain('env-mismatch')
    })
    it('reports missing run.json without inventing a SHA', async () => {
        const fx = await fixture(10, { runBefore: null, runAfter: null })
        await build(10, fx)
        const m = await manifest(fx)
        expect(m.before.sha).toBeNull()
        expect(m.consistency.filter((x: { code: string }) => x.code === 'no-run')).toHaveLength(2)
    })
})

describe('images and reports', () => {
    it('missing before image: no comparison, no crash, still reports', async () => {
        const fx = await fixture(11, { beforeImgs: {} })
        await build(11, fx)
        const m = await manifest(fx)
        expect(m.consistency.some((x: { code: string }) => x.code === 'missing-shot')).toBe(true)
        expect(m.visuals[0].note).toContain('修正前の画像がない')
        expect(m.visuals[0].diff).toBeNull()
    })
    it('missing after image', async () => {
        const fx = await fixture(12, { afterImgs: {} })
        await build(12, fx)
        expect((await manifest(fx)).visuals[0].note).toContain('修正後の画像がない')
    })
    it('different sizes are recorded, not scaled', async () => {
        const fx = await fixture(13, { afterImgs: { '01-home': await png(50, 30) } })
        await build(13, fx)
        const v = (await manifest(fx)).visuals[0]
        expect(v.note).toContain('サイズが異なる')
        expect(v.diff).toBeNull()
        const html = await fs.readFile(path.join(fx.ev, 'reports', 'visual-diff.html'), 'utf8')
        expect(html).toContain('width="40" height="30"')
        expect(html).toContain('width="50" height="30"')
        expect(html).toContain('data-comparable="0"')
    })
    it('no screen change (no screenshots): no visual-diff and no empty report', async () => {
        const fx = await fixture(14, {
            before: [['NG', 'CSV', 'a', 'C01']],
            after: [['OK', 'CSV', 'a', 'C01']],
            beforeImgs: {},
            afterImgs: {},
        })
        const r = await build(14, fx)
        expect(r.out).toContain('visual-diff: 比較できる画面がないため作成しません')
        await expect(fs.access(path.join(fx.ev, 'reports', 'visual-diff.html'))).rejects.toThrow()
        await expect(fs.access(path.join(fx.ev, 'reports', 'operation-evidence.md'))).rejects.toThrow()
        await expect(fs.access(path.join(fx.ev, 'reports', 'verification-report.html'))).resolves.toBeUndefined()
    })
    it('no video: operation-evidence says why and falls back to the screenshots', async () => {
        const fx = await fixture(15)
        await build(15, fx)
        const md = await fs.readFile(path.join(fx.ev, 'reports', 'operation-evidence.md'), 'utf8')
        expect(md).toContain('動画はありません')
        expect(md).toContain('連続したスクリーンショット')
    })
    it('videos are attached from reports/attachments and listed in attachments.json', async () => {
        const fx = await fixture(16, { videos: ['repro.webm'] })
        await build(16, fx)
        const md = await fs.readFile(path.join(fx.ev, 'reports', 'operation-evidence.md'), 'utf8')
        expect(md).toContain('./attachments/before-repro.webm')
        const att = JSON.parse(await fs.readFile(path.join(fx.ev, 'reports', 'attachments.json'), 'utf8'))
        expect(att.map((a: { kind: string }) => a.kind)).toContain('video')
        await expect(
            fs.access(path.join(fx.ev, 'reports', 'attachments', 'before-repro.webm'))
        ).resolves.toBeUndefined()
    })
    it('attaches the same file once even when it is referenced twice (gh pr-artifact rejects duplicates)', async () => {
        const fx = await fixture(80)
        await build(80, fx)
        const att = JSON.parse(await fs.readFile(path.join(fx.ev, 'reports', 'attachments.json'), 'utf8'))
        const names = att.map((x: { as: string }) => x.as)
        expect(new Set(names).size).toBe(names.length)
        const dup = [...att, ...att]
        const steps = plan(
            { pr: { number: 9 }, repository: 'o/r', after: { sha: SHA_A } },
            SHA_A,
            path.join(fx.ev, 'reports'),
            [{ name: 'operation-evidence', file: 'operation-evidence.md' }],
            dup
        )
        const attached = steps.flatMap((s: { args: string[] }) =>
            s.args.filter((x, i, all) => all[i - 1] === '--attach')
        )
        expect(attached.length).toBeGreaterThan(0)
        expect(new Set(attached).size).toBe(attached.length)
    })
    it('escapes Japanese and special characters so nothing from the data runs as HTML', async () => {
        const evil = '<img src=x onerror=alert(1)>"&\'</script><script>alert(2)</script>日本語'
        const fx = await fixture(17, {
            title: evil,
            before: [['NG', evil, evil, 'C01', evil, '01-home']],
            after: [['OK', evil, evil, 'C01', evil, '01-home']],
            cases: [
                {
                    id: 'C01',
                    title: evil,
                    steps: [evil],
                    lookAt: evil,
                    change: evil,
                    screen: evil,
                    expectedBasis: evil,
                    expectedChange: true,
                },
            ],
        })
        await build(17, fx)
        for (const f of ['verification-report.html', 'visual-diff.html']) {
            const html = await fs.readFile(path.join(fx.ev, 'reports', f), 'utf8')
            expect(html).not.toContain('<img src=x')
            expect(html).not.toContain('<script>alert')
            expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
            expect(html).toContain('日本語')
            // 外部への参照・通信が無い
            expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|fetch\(|XMLHttpRequest/)
        }
        const md = await fs.readFile(path.join(fx.ev, 'reports', 'operation-evidence.md'), 'utf8')
        expect(md).not.toContain('<img src=x')
    })
    it('is deterministic: the same input gives the same report', async () => {
        const fx = await fixture(18)
        await build(18, fx)
        const a = await fs.readFile(path.join(fx.ev, 'reports', 'verification-report.html'), 'utf8')
        await build(18, fx)
        const b = await fs.readFile(path.join(fx.ev, 'reports', 'verification-report.html'), 'utf8')
        expect(a.replace(/レポート作成<\/dt><dd>[^<]+/, '')).toBe(b.replace(/レポート作成<\/dt><dd>[^<]+/, ''))
    })
    it('over the html budget: images are left out with a reason instead of failing', async () => {
        const fx = await fixture(19)
        await fs.writeFile(
            path.join(fx.project, '.flow', 'WORKFLOW.md'),
            `---\nversion: 1\nevidence:\n  mode: both\n  html_budget_bytes: 100\nvars:\n  main: ${fx.project}\n  owner: o\n  repo: r\n---\n`
        )
        const r = await build(19, fx)
        expect(r.out).toContain('容量の都合で画像')
        const html = await fs.readFile(path.join(fx.ev, 'reports', 'verification-report.html'), 'utf8')
        expect(html).not.toContain('data:image/png')
    })
    it('attachments over the limits are rejected with a reason (50 files, image 10 MB)', async () => {
        const config = { max_attachments: 2, max_image_bytes: 10, max_video_bytes: 100 }
        const m = {
            issue: { number: 1, title: 't' },
            pr: { number: 1 },
            before: { sha: SHA_B },
            after: { sha: SHA_A },
            environment: {},
            summary: { passed: 0, failed: 0, skipped: 0, blocked: 0, inconclusive: 0 },
            videos: [{ phase: 'after', file: 'after/a.webm' }],
            fileSizes: { 'after/a.webm': 5, 'after/b.png': 11, 'after/c.png': 5, 'after/d.png': 5 },
            cases: ['b', 'c', 'd'].map((n) => ({
                id: n,
                title: n,
                label: n,
                steps: [],
                expected: 'e',
                before: { status: 'passed', actual: '' },
                after: { status: 'passed', actual: '' },
                verdict: { status: 'passed', reason: '' },
            })),
            visuals: ['b', 'c', 'd'].map((n) => ({ case: n, before: null, after: `after/${n}.png` })),
        }
        const r = renderOperation(m, { config, secrets: [] })
        expect(r.attachments).toHaveLength(2)
        expect(r.rejected.map((x: { reason: string }) => x.reason).join()).toContain('10')
        expect(r.markdown).toContain('添付しなかったファイル')
    })
})

describe('security', () => {
    it('masks tokens, cookies, auth headers, connection strings and configured secret values', async () => {
        const input = [
            'Authorization: Bearer abcdefghijklmnop12345',
            'Cookie: sb-x-auth-token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefghij',
            'postgresql://user:pass@db.example.test:5432/app',
            'SUPABASE_SERVICE_ROLE_KEY=abc.def',
            'http://localhost:3100/admin',
            'パスワードは hunter2222',
            'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
        ].join('\n')
        const { text, redactions } = redact(input, ['hunter2222'])
        for (const leak of [
            'abcdefghijklmnop12345',
            'eyJhbGci',
            'user:pass',
            'service_role',
            'localhost:3100',
            'hunter2222',
            'ghp_abc',
        ]) {
            expect(text.toLowerCase()).not.toContain(leak.toLowerCase())
        }
        expect(redactions.length).toBeGreaterThan(4)
        expect(scan(text, ['hunter2222'])).toEqual([])
        expect(scan('Bearer abcdefghijklmnopqrstu')).toHaveLength(1)
        const dir = await temp()
        await fs.mkdir(path.join(dir, '.dev'), { recursive: true })
        await fs.writeFile(path.join(dir, '.dev', 'auth.local.md'), 'パスワード: Secret-1234（共通）\n')
        expect(await loadSecretValues(dir, { ...DEFAULTS, secret_files: ['.dev/auth.local.md'] })).toEqual([
            'Secret-1234',
        ])
    })
    it('a secret in the data never reaches a report', async () => {
        const fx = await fixture(20, {
            before: [
                [
                    'NG',
                    'ログイン',
                    'x',
                    'C01',
                    'Authorization: Bearer abcdefghijklmnop12345 http://localhost:3100',
                    '01-home',
                ],
            ],
            after: [['OK', 'ログイン', 'x', 'C01', 'Cookie: sb-a-auth-token=zzzz', '01-home']],
        })
        await build(20, fx)
        for (const f of ['verification-report.html', 'operation-evidence.md']) {
            const text = await fs.readFile(path.join(fx.ev, 'reports', f), 'utf8')
            expect(text).not.toContain('abcdefghijklmnop12345')
            expect(text).not.toContain('sb-a-auth-token')
            expect(text).not.toContain('localhost:3100')
        }
    })
    it('masks a secret with HTML characters in the header and environment, and scan sees its escaped form', async () => {
        const secret = `p&a<ss"w|rd`
        const fx = await fixture(24, {
            title: `ログイン ${secret} の修正`,
            runAfter: run(SHA_A, { locale: secret, viewport: secret }),
        })
        await fs.writeFile(path.join(fx.project, 'auth.md'), `password: ${secret}\n`)
        const workflow = path.join(fx.project, '.flow', 'WORKFLOW.md')
        await fs.writeFile(
            workflow,
            (await fs.readFile(workflow, 'utf8')).replace('  mode: both\n', '  mode: both\n  secret_files: [auth.md]\n')
        )
        expect((await build(24, fx)).code).toBe(0)
        for (const f of ['verification-report.html', 'visual-diff.html', 'operation-evidence.md']) {
            const text = await fs.readFile(path.join(fx.ev, 'reports', f), 'utf8')
            expect(text).toContain('ログイン ［マスク済み］ の修正')
            for (const form of [secret, esc(secret), mdCell(secret)]) {
                expect(text).not.toContain(form)
            }
        }
        for (const form of [secret, esc(secret), mdCell(secret)]) {
            expect(scan(`x ${form} y`, [secret])).toHaveLength(1)
            expect(redact(`x ${form} y`, [secret]).text).toBe('x ［マスク済み］ y')
        }
    })
    it('only images and videos can be attached', async () => {
        expect(attachKind('a.png')).toBe('image')
        expect(attachKind('a.webm')).toBe('video')
        for (const f of ['state.json', 'storageState.json', 'trace.zip', 'net.har', 'a.txt']) {
            expect(attachKind(f)).toBeNull()
        }
    })
})

describe('config and modes', () => {
    it('defaults to legacy when the workflow has no evidence block (existing projects keep working)', async () => {
        const dir = await temp()
        await fs.mkdir(path.join(dir, '.flow'))
        await fs.writeFile(path.join(dir, '.flow', 'WORKFLOW.md'), '---\nversion: 1\n---\n')
        expect((await loadConfig(dir)).mode).toBe('legacy')
        expect((await loadConfig(path.join(dir, 'nowhere'))).mode).toBe('legacy')
    })
    it('rejects an unknown mode and lets the environment override the mode', async () => {
        const dir = await temp()
        await fs.mkdir(path.join(dir, '.flow'))
        await fs.writeFile(
            path.join(dir, '.flow', 'WORKFLOW.md'),
            '---\nversion: 1\nevidence:\n  mode: sometimes\n---\n'
        )
        await expect(loadConfig(dir)).rejects.toThrow('evidence.mode')
        const load = async (front: string) => {
            await fs.writeFile(path.join(dir, '.flow', 'WORKFLOW.md'), `---\nversion: 1\n${front}\n---\n`)
            return loadConfig(dir)
        }
        await expect(load('evidence: both')).rejects.toThrow('evidence:')
        await expect(load('evidence:\n  secret_files: a.md')).rejects.toThrow('evidence.secret_files')
        expect(await load('evidence:\n  # mode: both')).toMatchObject({ mode: 'legacy' })
        expect(
            await load(
                'evidence:\n  mode: both # comment\n  artifacts:\n    - visual-diff\n  secret_files: [.dev/a.md, "b c.md"]\nvars:\n  owner: o\n  nested: { x: 1 }'
            )
        ).toMatchObject({
            mode: 'both',
            fallback: 'legacy',
            artifacts: ['visual-diff'],
            secret_files: ['.dev/a.md', 'b c.md'],
            vars: { owner: 'o' },
        })
        await fs.writeFile(path.join(dir, '.flow', 'WORKFLOW.md'), '---\nevidence:\n  mode: sometimes\n---\n')
        await expect(loadConfig(dir, { FLOW_EVIDENCE_MODE: 'artifacts' })).resolves.toMatchObject({ mode: 'artifacts' })
    })
    it('does not collide with the real WORKFLOW parser (unknown top-level key is accepted by parseWorkflow)', async () => {
        const { parseWorkflow } = await import('../../src/core/workflow.js')
        const source = await fs.readFile(path.resolve(import.meta.dirname, '../../templates/WORKFLOW.md'), 'utf8')
        const withEvidence = source.replace('version: 1\n', 'version: 1\nevidence:\n  mode: both\n')
        const parsed = parseWorkflow(withEvidence) as unknown as { evidence?: { mode: string } }
        expect(parsed.evidence?.mode).toBe('both')
    })
})

describe('PR body', () => {
    const suffix = '<!-- START COPILOT CODING AGENT SUFFIX -->\n\n- Fixes #1\n'
    const original = `概要の説明\n\n## 動作確認結果\n\n手で書いた表\n\n${suffix}`
    it('keeps the existing text, the Copilot area and hand-written sections, and is idempotent', async () => {
        const block = '<!-- flow-evidence:start -->\nA\n<!-- flow-evidence:end -->'
        const once = applyBlock(original, block)
        expect(once).toContain('手で書いた表')
        expect(once.indexOf('flow-evidence:start')).toBeLessThan(once.indexOf('START COPILOT'))
        expect(once.endsWith('- Fixes #1\n')).toBe(true)
        expect(applyBlock(once, block)).toBe(once)
        const updated = applyBlock(once, block.replace('A', 'B'))
        expect(updated.match(/flow-evidence:start/g)).toHaveLength(1)
        expect(updated).toContain('\nB\n')
        expect(updated).not.toContain('\nA\n')
    })
    it('appends when there is no Copilot suffix and refuses broken markers', async () => {
        const block = '<!-- flow-evidence:start -->\nA\n<!-- flow-evidence:end -->'
        expect(applyBlock('本文', block)).toBe(`本文\n\n${block}\n`)
        expect(() => applyBlock('x <!-- flow-evidence:start --> y', block)).toThrow('マーカー')
    })
    async function body(mode: string, publishResult?: object) {
        const fx = await fixture(30, {}, mode)
        await build(30, fx)
        if (publishResult) {
            await fs.writeFile(path.join(fx.ev, 'publish-result.json'), JSON.stringify(publishResult))
        }
        const file = path.join(fx.dir, 'pr-body.md')
        await fs.writeFile(file, original)
        const r = await cli([
            '--project',
            fx.project,
            'evidence',
            'pr-body',
            '30',
            '--dir',
            fx.dir,
            '--body-file',
            file,
        ])
        return { r, text: await fs.readFile(file, 'utf8'), fx }
    }
    it('legacy leaves the body alone', async () => {
        const { r, text } = await body('legacy')
        expect(r.out).toContain('legacy')
        expect(text).toBe(original)
    })
    it('both/artifacts write the counts, the commit, the unconfirmed items and the links without icons', async () => {
        const pub = {
            status: 'published',
            sha: SHA_A,
            repository: 'o/r',
            pr: 9,
            artifacts: [{ name: 'verification-report', url: 'https://github.com/o/r/pull/9/artifacts/3', number: 3 }],
        }
        for (const mode of ['both', 'artifacts']) {
            const { text } = await body(mode, pub)
            expect(text).toContain('- 成功：1件')
            expect(text).toContain('- 失敗：0件')
            expect(text).toContain('検証コミット：aaaaaaa')
            expect(text).toContain('[verification-report](https://github.com/o/r/pull/9/artifacts/3)')
            expect(text).toContain('https://github.com/o/r/pull/9/artifacts)')
            expect(text).toContain('未確認事項')
            expect(text).not.toMatch(/\u2705|\u274c|\u26a0/u)
            expect(text).toContain('手で書いた表')
        }
    })
    it.each([
        ['another commit', { sha: 'c'.repeat(40) }],
        ['another PR', { pr: 10 }],
        ['another repository', { repository: 'o/other' }],
    ])('does not reuse a publication of %s', async (_name, other) => {
        const fx = await fixture(34)
        await build(34, fx)
        const file = path.join(fx.dir, 'pr-body.md')
        const url = 'https://github.com/o/r/pull/9/artifacts/1'
        const body = async (extra: object) => {
            await fs.writeFile(
                path.join(fx.ev, 'publish-result.json'),
                JSON.stringify({
                    status: 'published',
                    sha: SHA_A,
                    repository: 'o/r',
                    pr: 9,
                    artifacts: [{ name: 'verification-report', url }],
                    ...extra,
                })
            )
            await fs.writeFile(file, '本文\n')
            const r = await cli([
                '--project',
                fx.project,
                'evidence',
                'pr-body',
                '34',
                '--dir',
                fx.dir,
                '--body-file',
                file,
            ])
            expect(r.code).toBe(0)
            return fs.readFile(file, 'utf8')
        }
        expect(await body({})).toContain(url)
        const stale = await body(other)
        expect(stale).not.toContain(url)
        expect(stale).toContain('（未掲載）')
        // A failure of the other publication is not this result's failure either.
        expect(await body({ ...other, status: 'failed', reason: '古い失敗' })).not.toContain('古い失敗')
    })
    it('falls back to the legacy wording when publishing failed', async () => {
        const { text, r } = await body('artifacts', {
            status: 'auth_error',
            reason: '認証が通りません',
            sha: SHA_A,
            repository: 'o/r',
            pr: 9,
        })
        expect(text).toContain('従来の形で本文に載せています')
        expect(r.out).toContain('fallback legacy')
    })
})

/** gh の代わり。FLOW_EVIDENCE_GH にこのファイルを指定し、STUB の環境変数で場面を切り替える。呼び出しは $STUB_LOG に残す。 */
async function stubGh(dir: string) {
    const file = path.join(dir, 'gh-stub')
    await fs.writeFile(
        file,
        `#!/usr/bin/env bash
echo "$*" >> "$STUB_LOG"
case "$1 $2" in
  "--version "*) echo "gh version 9.9.9";;
  "extension list") [ "\${STUB_EXT:-1}" = 1 ] && printf 'gh pr-artifact\\tgithub/gh-pr-artifact\\tv0.5.1\\n';;
  "auth status") echo "X Failed to log in to another account (not the active one)" >&2; exit 1;;
  "api repos/o/r") echo "\${STUB_PUSH:-true}";;
  "api repos/o/r/compare/"*) echo "\${STUB_COMPARE:-}";;
  "api user") [ "\${STUB_AUTH:-1}" = 1 ] || { echo "HTTP 401: Bad credentials" >&2; exit 1; }; echo "me";;
  "pr view") echo "{\\"number\\":9,\\"state\\":\\"OPEN\\",\\"headRefOid\\":\\"\${STUB_HEAD:-${SHA_A}}\\",\\"headRefName\\":\\"fix/x\\",\\"baseRefName\\":\\"main\\",\\"url\\":\\"u\\"}";;
  "pr-artifact list") [ "\${STUB_PREVIEW:-1}" = 1 ] || { echo "feature not enabled" >&2; exit 1; }
     echo "\${STUB_LIST:-[]}";;
  "pr-artifact publish")
     n=\${STUB_PUBLISH_COUNT_FILE:?}; c=$(cat "$n" 2>/dev/null || echo 0); echo $((c+1)) > "$n"
     name="\${@: -1}"; name="\${name##*#}"
     case "\${STUB_PUBLISH:-ok}" in
       ok) printf 'created\\t1\\t%s\\tf\\t\\n' "$name";;
       updated) printf 'updated\\t1\\t%s\\tf\\t\\n' "$name";;
       fail) echo "boom" >&2; exit 1;;
       transient) if [ "$c" -lt 1 ]; then echo "timeout while connecting" >&2; exit 1; fi; printf 'created\\t1\\t%s\\tf\\t\\n' "$name";;
       attach) printf 'created\\t1\\t%s\\tf\\tattachment failed\\n' "$name"; exit 1;;
     esac;;
esac
exit 0
`,
        { mode: 0o755 }
    )
    return file
}

describe('publish', () => {
    async function setup(mode = 'both') {
        const fx = await fixture(40, { videos: ['repro.webm'] }, mode)
        await build(40, fx)
        const stub = await stubGh(fx.project)
        const log = path.join(fx.project, 'stub.log')
        const env = (extra: Record<string, string> = {}) => ({
            FLOW_EVIDENCE_GH: stub,
            STUB_LOG: log,
            STUB_PUBLISH_COUNT_FILE: path.join(fx.project, 'count'),
            ...extra,
        })
        const pub = (args: string[] = [], e: Record<string, string> = {}) =>
            cli(
                [
                    '--project',
                    fx.project,
                    'evidence',
                    'publish',
                    '40',
                    '--dir',
                    fx.dir,
                    '--pr',
                    '9',
                    '--repo',
                    'o/r',
                    ...args,
                ],
                env(e)
            )
        const result = async () => JSON.parse(await fs.readFile(path.join(fx.ev, 'publish-result.json'), 'utf8'))
        const plan = async () => JSON.parse(await fs.readFile(path.join(fx.ev, 'publish-plan.json'), 'utf8'))
        const calls = async () => (await fs.readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean)
        return { fx, pub, result, plan, calls }
    }
    it('dry-run runs read-only checks, prints the plan and never publishes', async () => {
        const { pub, plan, calls, fx } = await setup()
        const r = await pub(['--dry-run'])
        expect(r.code).toBe(0)
        expect(r.out).toContain('plan gh pr-artifact publish 9 -R o/r --commit ' + SHA_A)
        expect((await plan()).status).toBe('dry-run')
        // 予行は実際の掲載の結果（publish-result.json）を作らない
        await expect(fs.access(path.join(fx.ev, 'publish-result.json'))).rejects.toThrow()
        expect((await calls()).some((c) => c.startsWith('pr-artifact publish'))).toBe(false)
    })
    it('publishes every report with the full SHA, attaches the files, and stores the URLs', async () => {
        const { pub, result, calls } = await setup()
        const r = await pub([], {
            STUB_LIST: JSON.stringify([
                {
                    number: 1,
                    name: 'verification-report',
                    url: 'https://github.com/o/r/pull/9/artifacts/1',
                    commitOid: SHA_A,
                },
            ]),
        })
        expect(r.code).toBe(0)
        const publishes = (await calls()).filter((c) => c.startsWith('pr-artifact publish'))
        expect(publishes.length).toBeGreaterThanOrEqual(2)
        expect(publishes.every((c) => c.includes(`--commit ${SHA_A}`))).toBe(true)
        expect(publishes.some((c) => c.includes('--attach') && c.includes('attachments/'))).toBe(true)
        const res = await result()
        expect(res.status).toBe('published')
        expect(res.artifacts[0]).toMatchObject({
            name: 'verification-report',
            url: 'https://github.com/o/r/pull/9/artifacts/1',
            verified: true,
        })
    })
    it('re-publishing updates the same names', async () => {
        const { pub, result } = await setup()
        await pub([], { STUB_PUBLISH: 'updated' })
        expect((await result()).artifacts.every((a: { status: string }) => a.status === 'updated')).toBe(true)
    })
    it('refuses to publish an old result when the PR head moved (and says so)', async () => {
        const { pub, result, calls } = await setup()
        const r = await pub([], { STUB_HEAD: 'c'.repeat(40) })
        expect(r.code).toBe(2)
        const res = await result()
        expect(res.status).toBe('head_moved')
        expect(res.reason).toContain('再検証')
        expect((await calls()).some((c) => c.startsWith('pr-artifact publish'))).toBe(false)
    })
    const HEAD = 'c'.repeat(40)
    const compare = (files: { filename: string; previous_filename?: string }[], status = 'ahead') =>
        JSON.stringify({ status, files })
    async function setHead(fx: { ev: string }, headSha: string) {
        const file = path.join(fx.ev, 'manifest.json')
        const m = JSON.parse(await fs.readFile(file, 'utf8'))
        await fs.writeFile(file, JSON.stringify({ ...m, pr: { ...m.pr, number: 9, headSha } }))
    }
    it('publishes on the PR head when only test files changed after the verification, and names both commits', async () => {
        const { fx, pub, result, calls } = await setup()
        await setHead(fx, HEAD)
        const r = await pub([], {
            STUB_HEAD: HEAD,
            STUB_COMPARE: compare([{ filename: 'src/a.test.ts' }, { filename: 'src/b.spec.tsx' }]),
            STUB_LIST: JSON.stringify([{ number: 1, name: 'verification-report', url: 'u', commitOid: HEAD }]),
        })
        expect(r.code).toBe(0)
        const publishes = (await calls()).filter((c) => c.startsWith('pr-artifact publish'))
        expect(publishes.length).toBeGreaterThanOrEqual(2)
        expect(publishes.every((c) => c.includes(`--commit ${HEAD}`))).toBe(true)
        const res = await result()
        expect(res).toMatchObject({ status: 'published', sha: SHA_A })
        expect(res.artifacts[0].verified).toBe(true)
        const file = path.join(fx.dir, 'pr-body.md')
        await fs.writeFile(file, '本文\n')
        await cli(['--project', fx.project, 'evidence', 'pr-body', '40', '--dir', fx.dir, '--body-file', file])
        const text = await fs.readFile(file, 'utf8')
        expect(text).toContain(`検証コミット：${SHA_A.slice(0, 7)}`)
        expect(text).toContain(`PR の先頭：${HEAD.slice(0, 7)}`)
    })
    it('asks for a rebuild when the reports do not name the PR head yet', async () => {
        const { pub, result, calls } = await setup()
        const r = await pub([], { STUB_HEAD: HEAD, STUB_COMPARE: compare([{ filename: 'src/a.test.ts' }]) })
        expect(r.code).toBe(2)
        expect(await result()).toMatchObject({ status: 'head_moved', reason: expect.stringContaining('build') })
        expect((await calls()).some((c) => c.startsWith('pr-artifact publish'))).toBe(false)
    })
    it.each([
        ['a source file changed too', compare([{ filename: 'src/a.test.ts' }, { filename: 'src/a.ts' }])],
        ['a source file became a test', compare([{ filename: 'src/a.test.ts', previous_filename: 'src/a.ts' }])],
        ['a test helper changed', compare([{ filename: 'src/__tests__/setup.ts' }])],
        ['the history was rewritten', compare([{ filename: 'src/a.test.ts' }], 'diverged')],
        [
            'the file list may be cut off',
            compare(Array.from({ length: 300 }, (_, i) => ({ filename: `${i}.test.ts` }))),
        ],
        ['the comparison failed', 'not json'],
    ])('still refuses when %s', async (_n, STUB_COMPARE) => {
        const { fx, pub, result, calls } = await setup()
        await setHead(fx, HEAD)
        const r = await pub([], { STUB_HEAD: HEAD, STUB_COMPARE })
        expect(r.code).toBe(2)
        expect(await result()).toMatchObject({ status: 'head_moved', reason: expect.stringContaining('再検証') })
        expect((await calls()).some((c) => c.startsWith('pr-artifact publish'))).toBe(false)
    })
    it.each([
        ['extension missing', { STUB_EXT: '0' }, 'extension_missing'],
        ['auth error', { STUB_AUTH: '0' }, 'auth_error'],
        ['no write permission', { STUB_PUSH: 'false' }, 'no_permission'],
        ['feature preview not enabled', { STUB_PREVIEW: '0' }, 'preview_unavailable'],
    ])('%s: stops before publishing and records the status', async (_n, env, status) => {
        const { pub, result, calls } = await setup()
        const r = await pub([], env)
        expect(r.code).toBe(2)
        const res = await result()
        expect(res.status).toBe(status)
        expect(res.fallback).toBe('legacy')
        expect((await calls()).some((c) => c.startsWith('pr-artifact publish'))).toBe(false)
    })
    it('a dry-run failure does not leak into the PR body summary (only real results do)', async () => {
        const { pub, fx } = await setup()
        await pub(['--dry-run'], { STUB_AUTH: '0' })
        const file = path.join(fx.dir, 'pr-body.md')
        await fs.writeFile(file, '本文\n')
        await cli(['--project', fx.project, 'evidence', 'pr-body', '40', '--dir', fx.dir, '--body-file', file])
        const text = await fs.readFile(file, 'utf8')
        expect(text).not.toContain('従来の形で本文に載せています')
        expect(text).not.toContain('認証')
    })
    it('a failed publish is recorded as failed, separate from the verification verdict, and can be re-run alone', async () => {
        const { pub, result, fx } = await setup()
        const before = await fs.readFile(path.join(fx.ev, 'manifest.json'), 'utf8')
        const r = await pub([], { STUB_PUBLISH: 'fail' })
        expect(r.code).toBe(2)
        expect((await result()).status).toBe('failed')
        expect(await fs.readFile(path.join(fx.ev, 'manifest.json'), 'utf8')).toBe(before)
        const again = await pub([], { STUB_PUBLISH: 'ok' })
        expect(again.code).toBe(0)
        expect((await result()).status).toBe('published')
    })
    it('retries a transient failure but not a permanent one', async () => {
        const { pub, result, calls } = await setup()
        await pub([], { STUB_PUBLISH: 'transient' })
        expect((await result()).artifacts[0].attempts).toBe(2)
        const { pub: pub2, calls: calls2 } = await setup()
        await pub2([], { STUB_PUBLISH: 'fail' })
        // 一時的でない失敗は再試行しない（レポート 3 本に 1 回ずつ）
        expect((await calls2()).filter((c) => c.startsWith('pr-artifact publish')).length).toBe(3)
        expect((await calls()).filter((c) => c.startsWith('pr-artifact publish')).length).toBe(4)
    })
    it('a saved artifact whose attachment failed is reported as partial, not as published', async () => {
        const { pub, result } = await setup()
        await pub([], { STUB_PUBLISH: 'attach' })
        const res = await result()
        expect(res.status).toBe('failed')
        expect(res.artifacts[0].status).toBe('saved_attach_failed')
    })
    it('legacy mode never talks to GitHub', async () => {
        const { pub, result, calls } = await setup('legacy')
        const r = await pub([])
        expect(r.code).toBe(0)
        expect((await result()).status).toBe('skipped')
        expect(await calls()).toEqual([])
    })
    it('refuses a PR that belongs to another branch (another Issue mixed in)', async () => {
        const { fx, pub, result } = await setup()
        const file = path.join(fx.ev, 'manifest.json')
        const m = JSON.parse(await fs.readFile(file, 'utf8'))
        m.pr.branch = 'other/branch'
        await fs.writeFile(file, JSON.stringify(m))
        await pub([])
        expect((await result()).status).toBe('pr_mismatch')
    })
    it('refuses to publish when the reports contain a secret', async () => {
        const { fx, pub, result } = await setup()
        const file = path.join(fx.ev, 'manifest.json')
        const m = JSON.parse(await fs.readFile(file, 'utf8'))
        m.security = { hits: [{ file: 'x', hits: [{ id: 'jwt' }] }] }
        await fs.writeFile(file, JSON.stringify(m))
        await pub([])
        expect((await result()).status).toBe('security_blocked')
    })
})

describe('worktrees and issues stay separate', () => {
    it('builds two Issues at the same time without mixing their evidence', async () => {
        const project = await temp()
        const a = await fixture(
            51,
            { title: 'AAA の件', before: [['NG', 'A のみ', 'a', 'C01']], after: [['OK', 'A のみ', 'a', 'C01']] },
            'both',
            project
        )
        const b = await fixture(
            52,
            { title: 'BBB の件', before: [['NG', 'B のみ', 'b', 'C01']], after: [['NG', 'B のみ', 'b', 'C01']] },
            'both',
            project
        )
        const [ra, rb] = await Promise.all([build(51, a), build(52, b)])
        expect([ra.code, rb.code]).toEqual([0, 0])
        const ma = await manifest(a)
        const mb = await manifest(b)
        expect(ma.issue).toMatchObject({ number: 51, title: 'AAA の件' })
        expect(mb.issue).toMatchObject({ number: 52, title: 'BBB の件' })
        expect(ma.recommendedStage).toBe('検証済')
        expect(mb.recommendedStage).toBe('検証NG')
        expect(JSON.stringify(ma)).not.toContain('B のみ')
        expect(await fs.readFile(path.join(a.ev, 'reports', 'verification-report.html'), 'utf8')).not.toContain('BBB')
    })
    it('refuses an Issue directory that belongs to another Issue number', async () => {
        const fx = await fixture(53)
        const r = await cli(['--project', fx.project, 'evidence', 'build', '99', '--dir', fx.dir, '--offline'])
        expect(r.code).not.toBe(0)
        expect(r.err).toContain('別の Issue')
    })
    it('refuses to run twice on the same Issue at the same time', async () => {
        const fx = await fixture(54)
        await fs.writeFile(path.join(fx.ev, '.lock'), String(process.pid))
        const r = await build(54, fx)
        expect(r.code).toBe(75)
    })
})

describe('report layout', () => {
    it('leads with the verdict, shows every case without an inner scroll, and marks the changed area', async () => {
        const fx = await fixture(71, {
            before: [['NG', 'A', 'a', 'C01', 'b', '01']],
            after: [['OK', 'A', 'a', 'C01', 'a', '01']],
            beforeImgs: { '01': await png(40, 30) },
            afterImgs: { '01': await png(40, 30, (s) => s(10, 15)) },
        })
        expect((await build(71, fx)).code).toBe(0)
        const read = (f: string) => fs.readFile(path.join(fx.ev, 'reports', f), 'utf8')
        const report = await read('verification-report.html')
        expect(report.indexOf('class="verdict')).toBeGreaterThan(0)
        expect(report.indexOf('class="verdict')).toBeLessThan(report.indexOf('class="cases"'))
        expect(report).not.toMatch(/\.tw[^{]*\{[^}]*max-height/)
        // The full SHA stays in the report, inside the folded details.
        expect(report).toContain(SHA_A)
        const visual = await read('visual-diff.html')
        expect(visual).toContain('style="left:25.00%;top:50.00%;width:2.50%;height:3.33%"')
        expect(visual.indexOf('class="bar"')).toBeLessThan(visual.indexOf('class="stage"'))
    })
    it('lists the compared cases once, and leaves out a case whose images were not embedded', async () => {
        const rows = (s: string): Row[] => [
            [s, 'A', 'a', 'C01', 'a', '01'],
            [s, 'B', 'b', 'C02', 'b', '02'],
        ]
        const imgs = async () => ({ '01': await png(40, 30), '02': await png(40, 30) })
        const fx = await fixture(72, {
            before: rows('NG'),
            after: rows('OK'),
            beforeImgs: await imgs(),
            afterImgs: await imgs(),
        })
        expect((await build(72, fx)).code).toBe(0)
        const visual = () => fs.readFile(path.join(fx.ev, 'reports', 'visual-diff.html'), 'utf8')
        const links = (html: string) => [...html.matchAll(/<li><a href="#(case-[^"]+)"/g)].map((m) => m[1])
        expect(links(await visual())).toEqual(['case-C01', 'case-C02'])
        expect(await visual()).not.toContain('<select')
        const workflow = path.join(fx.project, '.flow', 'WORKFLOW.md')
        await fs.writeFile(
            workflow,
            (await fs.readFile(workflow, 'utf8')).replace('  mode: both\n', '  mode: both\n  html_budget_bytes: 1\n')
        )
        await build(72, fx)
        const html = await visual()
        for (const id of links(html)) {
            expect(html).toContain(`<section class="vcase" id="${id}"`)
        }
    })
    it('fits a single image and images of different sizes to the width at one scale', async () => {
        const rows = (s: string): Row[] => [
            [s, 'A', 'a', 'C01', 'a', '01'],
            [s, 'B', 'b', 'C02', 'b', '02'],
        ]
        const fx = await fixture(73, {
            before: rows('NG'),
            after: rows('OK'),
            beforeImgs: { '02': await png(40, 30) },
            afterImgs: { '01': await png(1920, 10), '02': await png(80, 30) },
        })
        expect((await build(73, fx)).code).toBe(0)
        const html = await fs.readFile(path.join(fx.ev, 'reports', 'visual-diff.html'), 'utf8')
        const widths = [...html.matchAll(/<div class="im" style="([^"]+)"/g)].map((m) => m[1])
        expect(widths).toEqual(['--w:1920px;--f:100.00%', '--w:40px;--f:50.00%', '--w:80px;--f:100.00%'])
    })
})

describe('real-data compatibility', () => {
    it('legacy checks.tsv (no image column): same-named images are shown as screens S01…, not tied to a case', async () => {
        const fx = await fixture(70, {
            before: [['NG', 'A', 'a']],
            after: [['OK', 'A', 'a']],
            beforeImgs: { '01-list': await png(40, 30), '02-only-before': await png(40, 30) },
            afterImgs: { '01-list': await png(40, 30, (s) => s(1, 1)), '03-only-after': await png(40, 30) },
        })
        await build(70, fx)
        const m = await manifest(fx)
        expect(m.screens).toEqual([{ id: 'S01', title: '01-list', file: '01-list.png' }])
        expect(m.visuals[0]).toMatchObject({ case: 'S01', diff: { changedPixels: 1 } })
        const html = await fs.readFile(path.join(fx.ev, 'reports', 'visual-diff.html'), 'utf8')
        expect(html).toContain('id="case-S01"')
        expect(html).toContain('確認項目に紐づかない画面')
        expect(m.summary.total).toBe(1)
        const operation = await fs.readFile(path.join(fx.ev, 'reports', 'operation-evidence.md'), 'utf8')
        expect(operation).toContain('### S01 01-list')
        const attachments = JSON.parse(await fs.readFile(path.join(fx.ev, 'reports', 'attachments.json'), 'utf8'))
        expect(attachments.map((a: { as: string }) => a.as)).toEqual([
            'attachments/before-01-list.png',
            'attachments/after-01-list.png',
        ])
        for (const { as } of attachments) {
            expect(operation).toContain(`](./${as})`)
            await expect(fs.access(path.join(fx.ev, 'reports', as))).resolves.toBeUndefined()
        }
    })
    it('looks for WORKFLOW.md in the main checkout when run from a worktree without one', async () => {
        const main = await temp()
        await fs.mkdir(path.join(main, '.flow'), { recursive: true })
        await fs.writeFile(path.join(main, '.flow', 'WORKFLOW.md'), '---\nversion: 1\nevidence:\n  mode: both\n---\n')
        const git = (cwd: string, ...a: string[]) => spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8' })
        git(main, 'init', '-q', '-b', 'main')
        git(main, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', 'i')
        const wt = path.join(await temp(), 'wt')
        git(main, 'worktree', 'add', '-q', '-b', 'x', wt)
        const r = await cli([
            '--project',
            wt,
            'evidence',
            'status',
            '71',
            '--dir',
            path.join(wt, '.dev', 'issues', '1-再現済_71'),
        ])
        expect(r.err).not.toContain('legacy になります')
        expect(r.out + r.err).toContain('both')
    })
})

describe('record-test', () => {
    it('reads the vitest summary and writes 未取得 when it cannot', async () => {
        const fx = await fixture(60)
        const log = path.join(fx.dir, 'unit.log')
        await fs.writeFile(log, ' Test Files  2 passed (2)\n      Tests  29 passed (29)\n')
        await cli([
            '--project',
            fx.project,
            'evidence',
            'record-test',
            '60',
            '--dir',
            fx.dir,
            '--name',
            '単体テスト',
            '--kind',
            'unit',
            '--command',
            'pnpm test',
            '--log',
            log,
            '--exit',
            '0',
        ])
        await fs.writeFile(path.join(fx.dir, 'x.log'), 'no summary here')
        await cli([
            '--project',
            fx.project,
            'evidence',
            'record-test',
            '60',
            '--dir',
            fx.dir,
            '--name',
            'その他',
            '--kind',
            'other',
            '--command',
            'mise x',
            '--log',
            path.join(fx.dir, 'x.log'),
            '--exit',
            '0',
        ])
        const { tests } = JSON.parse(await fs.readFile(path.join(fx.ev, 'tests.json'), 'utf8'))
        expect(tests[0]).toMatchObject({ status: 'passed', summary: '29件成功（2ファイル）' })
        expect(tests[1].summary).toContain('未取得')
        await build(60, fx)
        expect((await manifest(fx)).tests).toHaveLength(2)
    })
    it('a failing test makes the stage 検証NG even when every case passed', async () => {
        const fx = await fixture(61)
        const log = path.join(fx.dir, 'u.log')
        await fs.writeFile(log, ' Tests  1 failed | 28 passed (29)\n')
        await cli([
            '--project',
            fx.project,
            'evidence',
            'record-test',
            '61',
            '--dir',
            fx.dir,
            '--name',
            '単体テスト',
            '--kind',
            'unit',
            '--command',
            'pnpm test',
            '--log',
            log,
            '--exit',
            '1',
        ])
        await build(61, fx)
        expect((await manifest(fx)).recommendedStage).toBe('検証NG')
    })
})

describe('samples', () => {
    it('generates the four dummy sample reports', async () => {
        const out = await temp()
        const done = await generate(out)
        expect(done).toEqual(['order-totals', 'product-field-added', 'button-visibility', 'failed-verification'])
        const failed = JSON.parse(await fs.readFile(path.join(out, 'failed-verification', 'manifest.json'), 'utf8'))
        expect(failed.summary).toMatchObject({ failed: 1, blocked: 1, inconclusive: 1, passed: 1 })
        expect(failed.sample).toBe(true)
        const html = await fs.readFile(path.join(out, 'order-totals', 'reports', 'visual-diff.html'), 'utf8')
        expect(html).toContain('サンプルです')
    })
})

describe('flow evidence', () => {
    it('registers each command with an example and rejects unknown input', async () => {
        for (const name of ['init-cases', 'record-test', 'build', 'check', 'publish', 'pr-body', 'status']) {
            const help = await cli(['evidence', name, '--help'])
            expect(help.code).toBe(0)
            expect(help.out).toContain('例: flow evidence ' + name)
        }
        for (const [args, message] of [
            [[], '引数が足りません: <init-cases|record-test|build|check|publish|pr-body|status>'],
            [['unknown', '12'], 'unknown'],
            [['build', '12', '--unknown'], '使えないオプションです: --unknown'],
            [['build', '0'], '<number> の値が不正です: 0'],
            [['build', '12', '--pr', 'x'], '--pr の値が不正です: x'],
            [['record-test', '12', '--name', 'a', '--command', 'b', '--kind', 'e2e'], '--kind の値が不正です: e2e'],
            [['record-test', '12', '--name', 'a', '--command', 'b', '--exit', 'x'], '--exit の値が不正です: x'],
            [['pr-body', '12'], '必須のオプションがありません: --body-file'],
        ] as [string[], string][]) {
            const r = await cli(['evidence', ...args])
            expect(r.code).toBe(1)
            expect(r.out).toBe('')
            expect(r.err).toContain('引数または実行のエラー: ')
            expect(r.err).toContain(message)
        }
    })
    it('writes through the CLI services and leaves the workflow unopened', async () => {
        const fx = await fixture(84)
        const output = vi.fn()
        const open = vi.fn()
        const program = createProgram({
            paths: new FlowPaths(path.join(fx.project, '.flow')),
            open,
            output,
            error: vi.fn(),
            sleep: vi.fn(async () => {}),
            now: () => 0,
        })
        await program.parseAsync(['evidence', 'status', '84', '--dir', fx.dir], { from: 'user' })
        expect(output.mock.calls.map(([line]) => line)).toEqual([
            'mode=both fallback=legacy',
            'verification なし（build 未実行）',
            'publish なし',
        ])
        expect(open).not.toHaveBeenCalled()
    })
    it('resolves the project issue directory without creating missing issues', async () => {
        const fx = await fixture(83)
        expect(spawnSync('git', ['init', '-q', fx.project]).status).toBe(0)
        const args = ['--project', fx.project, 'evidence', 'status']
        const env = { ISSUE_DIR: '.dev/issues', FLOW_ISSUE_DIR: '' }
        expect((await cli([...args, '83'], env)).out).toContain('mode=both')
        const missing = await cli([...args, '84'], env)
        expect(missing.code).toBe(1)
        expect(missing.err).toContain('Issue #84')
        expect(await fs.readdir(path.dirname(fx.dir))).toEqual([path.basename(fx.dir)])
    })
    it('passes global project, environment and local options and releases the lock on failure', async () => {
        const fx = await fixture(81)
        const args = ['--project', fx.project, 'evidence']
        const env = { FLOW_ISSUE_DIR: fx.dir }
        expect((await cli([...args, 'status', '81'], env)).out).toContain('mode=both')
        expect((await cli([...args, 'publish', '81', '--dry-run', '--offline'], env)).code).toBe(1)
        await expect(fs.access(path.join(fx.ev, '.lock'))).rejects.toThrow()
        expect((await cli([...args, 'init-cases', '81'], env)).code).toBe(0)
        expect(
            (await cli([...args, 'build', '81', '--offline', '--pr', '7', '--head', SHA_A, '--repo', 'demo/app'], env))
                .code
        ).toBe(0)
        expect(await manifest(fx)).toMatchObject({ repository: 'demo/app', pr: { number: 7, headSha: SHA_A } })
        expect((await cli([...args, 'check', '81'], env)).out).toContain('check OK')
        const file = path.join(fx.dir, 'body.md')
        const out = path.join(fx.dir, 'out.md')
        await fs.writeFile(file, 'original')
        expect((await cli([...args, 'pr-body', '81', '--body-file', file, '--out', out], env)).code).toBe(0)
        expect(await fs.readFile(file, 'utf8')).toBe('original')
        expect(await fs.readFile(out, 'utf8')).toContain('<!-- flow-evidence:start -->')
    })
    it('returns 3 for a security hit and 2 for a blocked dry run', async () => {
        // IDs are written as they are, so the scan is what stops this one.
        const id = 'ghp_abcdefghijklmnopqrstuvwxyz'
        const rows: Row[] = [['OK', 'A', 'a', id, 'a', '01-home']]
        const fx = await fixture(82, { before: rows, after: rows })
        const args = ['--project', fx.project, 'evidence']
        const env = { FLOW_ISSUE_DIR: fx.dir }
        expect((await cli([...args, 'build', '82', '--offline', '--pr', '7', '--repo', 'demo/app'], env)).code).toBe(3)
        expect((await cli([...args, 'publish', '82', '--offline', '--dry-run'], env)).code).toBe(2)
    })
})
