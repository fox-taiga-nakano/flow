#!/usr/bin/env node
// ダミーデータのサンプルレポートを作る（実際の検証結果ではない）。使い方: node --import ./scripts/docs/source-loader.mjs scripts/evidence-samples.ts <出力ディレクトリ>
import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { build } from '../src/evidence/commands.js'
import { writeJson, writeText } from '../src/evidence/common.js'
import type { CaseInput, Metadata, Tests } from '../src/evidence/manifest.js'
import { encodePng } from '../src/evidence/png.js'

// 5x7 のビットマップで数字・記号だけ描く（フォント不要）
const GLYPH: Record<string, string> = {
    0: '01110 10001 10011 10101 11001 10001 01110',
    1: '00100 01100 00100 00100 00100 00100 01110',
    2: '01110 10001 00001 00010 00100 01000 11111',
    3: '11110 00001 00001 01110 00001 00001 11110',
    4: '00010 00110 01010 10010 11111 00010 00010',
    5: '11111 10000 11110 00001 00001 10001 01110',
    6: '00110 01000 10000 11110 10001 10001 01110',
    7: '11111 00001 00010 00100 01000 01000 01000',
    8: '01110 10001 10001 01110 10001 10001 01110',
    9: '01110 10001 10001 01111 00001 00010 01100',
    ':': '00000 00100 00100 00000 00100 00100 00000',
    '/': '00001 00010 00010 00100 01000 01000 10000',
    '-': '00000 00000 00000 11111 00000 00000 00000',
    ' ': '00000 00000 00000 00000 00000 00000 00000',
}
const hex = (h: string): [number, number, number] => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
]

class Canvas {
    w: number
    h: number
    px: Buffer
    constructor(w: number, h: number, bg = '#ffffff') {
        this.w = w
        this.h = h
        this.px = Buffer.alloc(w * h * 4)
        this.rect(0, 0, w, h, bg)
    }
    rect(x: number, y: number, w: number, h: number, c: string) {
        const [r, g, b] = hex(c)
        for (let j = Math.max(0, y); j < Math.min(this.h, y + h); j++) {
            for (let i = Math.max(0, x); i < Math.min(this.w, x + w); i++) {
                this.px.set([r, g, b, 255], (j * this.w + i) * 4)
            }
        }
    }
    text(s: string, x: number, y: number, scale: number, c = '#1f2328') {
        for (const [n, ch] of String(s).split('').entries()) {
            const rows = (GLYPH[ch] ?? GLYPH[' ']!).split(' ')
            rows.forEach((row, ry) =>
                row
                    .split('')
                    .forEach(
                        (v, rx) => v === '1' && this.rect(x + (n * 6 + rx) * scale, y + ry * scale, scale, scale, c)
                    )
            )
        }
    }
    png() {
        return encodePng({ width: this.w, height: this.h, rgba: this.px })
    }
}

/** 注文一覧のダミー画面：行ごとに「名前のバー・数値 3 列」 */
function screenOrders(rows: [string, string, string][], { w = 1280, h = 720 } = {}) {
    const c = new Canvas(w, h, '#f6f8fa')
    c.rect(0, 0, w, 56, '#24292f')
    c.rect(24, 20, 160, 16, '#8c959f')
    c.rect(24, 80, w - 48, 40, '#d0d7de')
    rows.forEach((r, i) => {
        const y = 140 + i * 56
        c.rect(24, y, w - 48, 48, i % 2 ? '#ffffff' : '#f0f3f6')
        c.rect(40, y + 16, 120 + (i % 3) * 20, 16, '#8c959f')
        c.text(r[0], 420, y + 8, 4)
        c.text(r[1], 640, y + 8, 4)
        c.text(r[2], 880, y + 8, 4)
    })
    return c.png()
}
/** 編集画面のダミー：設定の枠の有無 */
function screenSettings({ withBox, w = 1280, h = 720 }: { withBox: boolean; w?: number; h?: number }) {
    const c = new Canvas(w, h, '#f6f8fa')
    c.rect(0, 0, w, 56, '#24292f')
    c.rect(24, 20, 140, 16, '#8c959f')
    c.rect(24, 80, 600, 150, '#ffffff')
    c.rect(40, 96, 200, 14, '#8c959f')
    c.rect(40, 130, 480, 28, '#d0d7de')
    c.rect(40, 176, 480, 28, '#d0d7de')
    if (withBox) {
        c.rect(24, 250, 600, 150, '#ddf4ff')
        c.rect(40, 266, 160, 14, '#0969da')
        c.rect(40, 300, 18, 18, '#0969da')
        c.rect(72, 304, 120, 10, '#8c959f')
        c.rect(40, 340, 18, 18, '#0969da')
        c.rect(72, 344, 120, 10, '#8c959f')
    }
    c.rect(24, withBox ? 420 : 250, 600, 150, '#ffffff')
    c.rect(40, withBox ? 436 : 266, 200, 14, '#8c959f')
    return c.png()
}
function screenButtons(buttons: { on: number }[], { w = 1280, h = 720 } = {}) {
    const c = new Canvas(w, h, '#f6f8fa')
    c.rect(0, 0, w, 56, '#24292f')
    c.rect(24, 80, 560, 220, '#ffffff')
    c.rect(40, 96, 220, 14, '#8c959f')
    buttons.forEach((b, i) => {
        c.rect(40 + i * 104, 200, 92, 40, b.on ? '#2da44e' : '#d0d7de')
        c.rect(52 + i * 104, 216, 68, 8, '#ffffff')
    })
    return c.png()
}

async function webm(file: string, ms = 1000) {
    const r = spawnSync(
        'ffmpeg',
        [
            '-y',
            '-loglevel',
            'error',
            '-f',
            'lavfi',
            '-i',
            `testsrc=size=320x180:rate=10:duration=${ms / 1000}`,
            '-c:v',
            'libvpx',
            '-b:v',
            '200k',
            file,
        ],
        { encoding: 'utf8' }
    )
    return r.status === 0
}

const row = (r: string, label: string, expected: string, o: Record<string, string> = {}) =>
    [r, label, expected, o.id ?? '', o.actual ?? '', o.shot ?? '', o.step ?? '', o.reason ?? ''].join('\t')
const tsv = (rows: string[]) => `${rows.join('\n')}\n`
const run = (sha: string, at: string, o: { phase?: string; exit?: number } = {}) => ({
    phase: o.phase,
    sha,
    branch: 'fix/sample',
    startedAt: at,
    finishedAt: at,
    exitCode: o.exit ?? 0,
    viewport: '1280x720',
    deviceScaleFactor: 1,
    browser: 'chromium',
    locale: 'ja-JP',
    timezone: 'Asia/Tokyo',
    scriptSha256: 'sample-script-0001',
    site: 'ダミー',
})
const SHA_B = '1111111111111111111111111111111111111111'
const SHA_A = '2222222222222222222222222222222222222222'

async function setup(
    dir: string,
    {
        cases,
        before,
        after,
        beforeImgs = {},
        afterImgs = {},
        videos = {},
        tests = [],
        exitAfter = 0,
        meta,
    }: {
        cases: CaseInput[]
        before: string[]
        after: string[]
        beforeImgs?: Record<string, Buffer>
        afterImgs?: Record<string, Buffer>
        videos?: Record<string, string[]>
        tests?: Tests['tests']
        exitAfter?: number
        meta: Metadata & { title: string }
    }
) {
    const ev = path.join(dir, 'evidence')
    await fs.mkdir(path.join(ev, 'before'), { recursive: true })
    await fs.mkdir(path.join(ev, 'after'), { recursive: true })
    await writeText(path.join(ev, 'before', 'checks.tsv'), tsv(before))
    await writeText(path.join(ev, 'after', 'checks.tsv'), tsv(after))
    await writeJson(path.join(ev, 'before', 'run.json'), run(SHA_B, '2026-12-16T10:00:00', { phase: 'before' }))
    await writeJson(
        path.join(ev, 'after', 'run.json'),
        run(SHA_A, '2026-12-17T15:30:00', { phase: 'after', exit: exitAfter })
    )
    for (const [n, buf] of Object.entries(beforeImgs)) {
        await fs.writeFile(path.join(ev, 'before', `${n}.png`), buf)
    }
    for (const [n, buf] of Object.entries(afterImgs)) {
        await fs.writeFile(path.join(ev, 'after', `${n}.png`), buf)
    }
    let videoNote = ''
    for (const [phase, names] of Object.entries(videos)) {
        for (const n of names) {
            if (!(await webm(path.join(ev, phase, `${n}.webm`)))) {
                videoNote = 'ffmpeg が無いため、サンプルの動画は作成していません'
            }
        }
    }
    await writeJson(path.join(ev, 'cases.json'), {
        sample: true,
        issue: { number: 1, title: meta.title },
        cases,
        tests: undefined,
        testData: meta.testData ?? [],
        unverified: meta.unverified ?? [],
        notes: videoNote || meta.notes || '',
        pr: { number: 1 },
    })
    if (tests.length) {
        await writeJson(path.join(ev, 'tests.json'), { tests })
    }
}

const SAMPLES: Record<string, (dir: string) => Promise<void>> = {
    // 1 集計値が変更されるケース
    'order-totals': async (dir) => {
        await setup(dir, {
            meta: {
                title: '【サンプル】小計が 5000 円以上の注文を送料無料にする',
                testData: [
                    '送料：一律 500 円（ダミー）',
                    '注文の小計：6200 円、5000 円、3800 円（送料無料の条件は 5000 円以上）',
                ],
                unverified: [
                    { item: '複数の配送先に分けた注文の送料', reason: 'ダミーデータを用意していないため未確認' },
                ],
            },
            before: [
                row('OK', '集計する注文がある（前提）', 'SQL = 3', { id: 'C01', actual: 'SQL = 3' }),
                row('NG', '小計 6200 円の注文が送料無料になる', '0 / 6200', {
                    id: 'C02',
                    actual: '500 / 6700',
                    shot: '01-totals',
                    step: '④ 注文一覧を開く',
                }),
                row('NG', '小計 5000 円ちょうどの注文が送料無料になる', '0 / 5000', {
                    id: 'C03',
                    actual: '500 / 5500',
                    shot: '01-totals',
                }),
                row('OK', '小計 3800 円の注文には送料がかかる', '500 / 4300', {
                    id: 'C04',
                    actual: '500 / 4300',
                    shot: '01-totals',
                }),
                row('OK', 'CSV 出力の列が変わらない', '列数 12', { id: 'C05', actual: '列数 12', shot: '02-csv' }),
            ],
            after: [
                row('OK', '集計する注文がある（前提）', 'SQL = 3', { id: 'C01', actual: 'SQL = 3' }),
                row('OK', '小計 6200 円の注文が送料無料になる', '0 / 6200', {
                    id: 'C02',
                    actual: '0 / 6200',
                    shot: '01-totals',
                    step: '④ 注文一覧を開く',
                }),
                row('OK', '小計 5000 円ちょうどの注文が送料無料になる', '0 / 5000', {
                    id: 'C03',
                    actual: '0 / 5000',
                    shot: '01-totals',
                }),
                row('OK', '小計 3800 円の注文には送料がかかる', '500 / 4300', {
                    id: 'C04',
                    actual: '500 / 4300',
                    shot: '01-totals',
                }),
                row('OK', 'CSV 出力の列が変わらない', '列数 12', { id: 'C05', actual: '列数 12', shot: '02-csv' }),
            ],
            cases: [
                {
                    id: 'C02',
                    title: '条件を超える注文が送料無料になる',
                    category: 'aggregate',
                    steps: ['管理画面にログイン', '注文一覧を開く', '対象月を選ぶ'],
                    expectedBasis: 'Issue 本文の受け入れ条件 1（ダミー）',
                    screen: '注文一覧（月次）',
                    change: '1 行目の送料が 500 → 0、合計が 6700 → 6200',
                    lookAt: '1 行目の送料・合計の列',
                    expectedChange: true,
                },
                {
                    id: 'C03',
                    title: '条件ちょうどの注文も送料無料になる',
                    category: 'aggregate',
                    steps: ['同じ画面の 2 行目を見る'],
                    change: '2 行目の送料が 500 → 0、合計が 5500 → 5000',
                    lookAt: '2 行目の送料・合計',
                    expectedChange: true,
                },
                {
                    id: 'C04',
                    title: '条件に満たない注文は変わらない',
                    category: 'aggregate',
                    change: '3 行目は変わらない',
                    lookAt: '3 行目の送料・合計',
                    expectedChange: false,
                },
                {
                    id: 'C05',
                    title: 'CSV 出力の列が変わらない',
                    category: 'csv',
                    screen: 'CSV 出力の確認画面',
                    lookAt: '列の並び',
                    expectedChange: false,
                },
            ],
            beforeImgs: {
                '01-totals': screenOrders([
                    ['6200', '500', '6700'],
                    ['5000', '500', '5500'],
                    ['3800', '500', '4300'],
                ]),
                '02-csv': screenSettings({ withBox: false }),
            },
            afterImgs: {
                '01-totals': screenOrders([
                    ['6200', '0', '6200'],
                    ['5000', '0', '5000'],
                    ['3800', '500', '4300'],
                ]),
                '02-csv': screenSettings({ withBox: false }),
            },
            tests: [
                {
                    name: '単体テスト',
                    kind: 'unit',
                    command: 'pnpm test shipping-fee',
                    status: 'passed',
                    summary: '29件成功（2ファイル）',
                },
                {
                    name: '型チェック',
                    kind: 'typecheck',
                    command: 'pnpm typecheck',
                    status: 'passed',
                    summary: '成功',
                },
            ],
        })
    },
    // 2 編集画面に設定項目が追加されるケース
    'product-field-added': async (dir) => {
        await setup(dir, {
            meta: {
                title: '【サンプル】商品の編集画面に在庫設定の枠を追加する',
                testData: ['商品：サンプルのマグカップ（ダミー）'],
            },
            before: [
                row('NG', '商品の編集画面に「在庫設定」の枠がある', '在庫設定', {
                    id: 'C01',
                    actual: '枠なし',
                    shot: '01-product',
                }),
                row('NG', '「入荷通知」の項目がある', '入荷通知', {
                    id: 'C02',
                    actual: '項目なし',
                    shot: '01-product',
                }),
            ],
            after: [
                row('OK', '商品の編集画面に「在庫設定」の枠がある', '在庫設定', {
                    id: 'C01',
                    actual: '枠あり（基本情報の下）',
                    shot: '01-product',
                }),
                row('OK', '「入荷通知」の項目がある', '入荷通知', {
                    id: 'C02',
                    actual: '項目あり（初期値: 送らない）',
                    shot: '01-product',
                }),
            ],
            cases: [
                {
                    id: 'C01',
                    title: '在庫設定の枠が基本情報の下にある',
                    category: 'master',
                    screen: '商品（編集）',
                    steps: ['商品一覧を開く', 'サンプルのマグカップを開く'],
                    change: '基本情報の下に枠が増える',
                    lookAt: '基本情報と配送設定の間',
                    expectedChange: true,
                },
                {
                    id: 'C02',
                    title: '入荷通知の選択肢がある',
                    category: 'master',
                    lookAt: '枠の中のラジオ',
                    expectedChange: true,
                },
            ],
            beforeImgs: { '01-product': screenSettings({ withBox: false }) },
            afterImgs: { '01-product': screenSettings({ withBox: true }) },
            videos: { before: ['repro-01-product'], after: ['repro-01-product'] },
            tests: [
                {
                    name: '単体テスト',
                    kind: 'unit',
                    command: 'pnpm test product-form',
                    status: 'passed',
                    summary: '12件成功',
                },
            ],
        })
    },
    // 3 ボタンの表示条件が変更されるケース（未実施・画像サイズ違いを含む）
    'button-visibility': async (dir) => {
        await setup(dir, {
            meta: {
                title: '【サンプル】店舗受取ボタンの表示を商品の設定で切り替える',
                unverified: [
                    {
                        item: '店舗受取の設定が異なる商品をまとめて買う場合',
                        reason: '画面で確かめていない（コンポーネントのテストのみ）',
                    },
                ],
            },
            before: [
                row('NG', '通常の商品に「店舗受取」ボタンが出ない（初期値は利用しない）', '(無いこと) 店舗受取', {
                    id: 'C01',
                    actual: '「店舗受取」あり',
                    shot: '01-product',
                }),
                row('OK', '予約商品に「店舗受取」ボタンがある', '店舗受取', {
                    id: 'C02',
                    actual: '「店舗受取」あり',
                    shot: '02-preorder',
                }),
                row('SKIP', '設定が異なる商品をまとめて買う', '商品ごとに判定', {
                    id: 'C03',
                    reason: 'ダミーデータを用意していない',
                }),
            ],
            after: [
                row('OK', '通常の商品に「店舗受取」ボタンが出ない（初期値は利用しない）', '(無いこと) 店舗受取', {
                    id: 'C01',
                    actual: '「店舗受取」なし',
                    shot: '01-product',
                }),
                row('OK', '予約商品に「店舗受取」ボタンがある', '店舗受取', {
                    id: 'C02',
                    actual: '「店舗受取」あり',
                    shot: '02-preorder',
                }),
                row('SKIP', '設定が異なる商品をまとめて買う', '商品ごとに判定', {
                    id: 'C03',
                    reason: 'ダミーデータを用意していない',
                }),
            ],
            cases: [
                {
                    id: 'C01',
                    title: '通常の商品の「店舗受取」ボタンは設定が「利用しない」なら出ない',
                    category: 'visibility',
                    screen: '商品ページ',
                    change: '店舗受取ボタンが消える',
                    lookAt: '商品名の下のボタン',
                    expectedChange: true,
                },
                {
                    id: 'C02',
                    title: '予約商品の「店舗受取」は設定に関係なく出る',
                    category: 'visibility',
                    screen: '商品ページ（予約商品）',
                    lookAt: '商品名の下のボタン',
                    expectedChange: false,
                },
            ],
            beforeImgs: {
                '01-product': screenButtons([{ on: 1 }, { on: 1 }, { on: 1 }, { on: 1 }]),
                '02-preorder': screenButtons([{ on: 1 }, { on: 1 }, { on: 1 }]),
            },
            // 修正後の画像サイズを変えて、拡大縮小せずに並べる表示を確かめる
            afterImgs: {
                '01-product': screenButtons([{ on: 1 }, { on: 1 }, { on: 1 }], { w: 1100, h: 620 }),
                '02-preorder': screenButtons([{ on: 1 }, { on: 1 }, { on: 1 }]),
            },
            tests: [
                {
                    name: '単体テスト',
                    kind: 'unit',
                    command: 'pnpm test product-buttons',
                    status: 'passed',
                    summary: '8件成功',
                },
            ],
        })
    },
    // 4 検証に失敗したケース
    'failed-verification': async (dir) => {
        await setup(dir, {
            meta: {
                title: '【サンプル】検証に失敗した例（失敗・実施不可・判定不能を含む）',
                testData: ['購入者：サンプル 太郎（ダミー）'],
            },
            exitAfter: 1,
            before: [
                row('OK', 'クーポンを使った注文がある（前提）', 'SQL = 1', { id: 'C01', actual: 'SQL = 1' }),
                row('NG', '割引額が 500 と計算される', '500', { id: 'C02', actual: '300', shot: '01-totals' }),
                row('NG', '獲得ポイントが 45 と計算される', '45', { id: 'C03', actual: '40', shot: '01-totals' }),
                row('NG', '変更履歴に変更内容が出る', 'ポイント: 45', {
                    id: 'C04',
                    actual: '',
                    step: '⑥ 変更履歴を開く',
                }),
            ],
            after: [
                row('NG', 'クーポンを使った注文がある（前提）', 'SQL = 1', { id: 'C01', actual: 'SQL = 0' }),
                row('NG', '割引額が 500 と計算される', '500', { id: 'C02', actual: '300', shot: '01-totals' }),
                row('OK', '獲得ポイントが 45 と計算される', '45', { id: 'C03', actual: '45', shot: '01-totals' }),
                row('INCONCLUSIVE', '変更履歴に変更内容が出る', 'ポイント: 45', {
                    id: 'C04',
                    reason: '変更履歴の画面が読み込み中のまま取得できなかった',
                }),
            ],
            cases: [
                {
                    id: 'C02',
                    title: '割引額が期待どおりに計算される',
                    category: 'aggregate',
                    screen: '注文の詳細',
                    lookAt: '割引額の列',
                    expectedChange: true,
                },
                {
                    id: 'C03',
                    title: '獲得ポイントが期待どおりに計算される',
                    category: 'aggregate',
                    dependsOn: [],
                    lookAt: '獲得ポイントの列',
                    expectedChange: true,
                },
                { id: 'C04', title: '変更履歴に変更内容が出る', category: 'history', dependsOn: [] },
            ],
            beforeImgs: { '01-totals': screenOrders([['4500', '300', '40']]) },
            afterImgs: { '01-totals': screenOrders([['4500', '300', '45']]) },
            tests: [
                {
                    name: '単体テスト',
                    kind: 'unit',
                    command: 'pnpm test discount',
                    status: 'failed',
                    summary: '1件失敗、27件成功',
                },
                { name: '型チェック', kind: 'typecheck', command: 'pnpm typecheck', status: 'passed', summary: '成功' },
            ],
        })
    },
}

export async function generate(outDir: string, only?: string) {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-sample-'))
    await fs.mkdir(path.join(project, '.flow'), { recursive: true })
    await writeText(
        path.join(project, '.flow', 'WORKFLOW.md'),
        '---\nversion: 1\nevidence:\n  mode: both\nvars:\n  main: /tmp/sample\n  owner: example-org\n  repo: example-app\n---\n'
    )
    const done = []
    for (const [name, make] of Object.entries(SAMPLES)) {
        if (only && only !== name) {
            continue
        }
        const issue = String(Object.keys(SAMPLES).indexOf(name) + 1)
        const dir = path.join(project, '1-検証済_' + issue)
        await make(dir)
        await build(
            { number: Number(issue), project, dir, pr: 1, repo: 'example-org/example-app', offline: true },
            { output: () => {}, warn: () => {}, issueDir: async () => dir }
        )
        const dest = path.join(outDir, name)
        await fs.rm(dest, { recursive: true, force: true })
        await fs.mkdir(dest, { recursive: true })
        await fs.cp(path.join(dir, 'evidence', 'reports'), path.join(dest, 'reports'), {
            recursive: true,
            filter: (s) => !s.includes(`${path.sep}attachments${path.sep}`) && !s.endsWith(`${path.sep}attachments`),
        })
        await fs.copyFile(path.join(dir, 'evidence', 'manifest.json'), path.join(dest, 'manifest.json'))
        done.push(name)
    }
    return done
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
    const out = process.argv[2]
    if (!out) {
        process.stderr.write(
            '使い方: node --import ./scripts/docs/source-loader.mjs scripts/evidence-samples.ts <出力ディレクトリ>\n'
        )
        process.exitCode = 64
    } else {
        void generate(path.resolve(out)).then((d) =>
            process.stdout.write(`サンプルを作成しました: ${d.join(', ')} → ${out}\n`)
        )
    }
}
