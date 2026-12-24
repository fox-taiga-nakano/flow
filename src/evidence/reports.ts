// manifest から 3 種類のレポート（verification-report.html・visual-diff.html・operation-evidence.md）を作る。
// 同じ manifest からは同じ出力になる（AI が HTML を書き直さない）。外部由来の文字列は必ず、機密を隠してから esc() を通す（esc() の後では、変換された機密の値を見つけにくい）。
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { page, VERIFY_JS, VISUAL_JS } from './assets.js'
import { esc, formatBytes, mdCell, short, STATUS, STATUS_LABEL, UNKNOWN } from './common.js'
import type { DisplayValue } from './common.js'
import type { Config } from './config.js'
import { movedHead } from './manifest.js'
import type { Manifest } from './manifest.js'
import { pngSize } from './png.js'
import { attachKind, redact } from './security.js'

type RenderOptions = { config: Config; secrets: string[]; evidenceDir: string }
export type Attachment = { file: string; as: string; kind: string; alt: string; bytes: number }
type Case = Manifest['cases'][number]
type Operation = Pick<Manifest, 'issue' | 'pr' | 'summary' | 'videos' | 'fileSizes'> & {
    sample?: boolean
    notes?: string
    before: { sha: string | null }
    after: { sha: string | null }
    environment: Partial<Manifest['environment']>
    cases: (Pick<Case, 'id' | 'title' | 'label' | 'steps' | 'expected' | 'verdict'> & {
        lookAt?: string
        before: { status: string; actual: string }
        after: { status: string; actual: string }
    })[]
    visuals: Pick<Manifest['visuals'][number], 'case' | 'before' | 'after'>[]
    screens?: { id: string; title: string }[]
}

const stBadge = (s: string) => `<span class="st st-${esc(s)}">${esc(STATUS_LABEL[s] ?? s)}</span>`
const mime: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
}

/** 画像を data URI で埋め込む。予算（html_budget_bytes）を超えるものは埋め込まず、理由を返す。 */
export class ImageBudget {
    dir: string
    limit: number
    used: number
    skipped: { file: string; bytes: number; group: string }[]
    constructor(evidenceDir: string, limit: number) {
        this.dir = evidenceDir
        this.limit = limit
        this.used = 0
        this.skipped = []
    }
    async uri(rel: string, group: string) {
        const file = path.join(this.dir, rel)
        const buf = await fs.readFile(file).catch(() => null)
        if (!buf) {
            return null
        }
        const uri = `data:${mime[path.extname(rel).toLowerCase()] ?? 'application/octet-stream'};base64,${buf.toString('base64')}`
        if (this.used + uri.length > this.limit) {
            this.skipped.push({ file: rel, bytes: buf.length, group })
            return null
        }
        this.used += uri.length
        return uri
    }
    /** 複数枚をひとまとめに（全部入るか、全部入れない）。 */
    async group(rels: (string | null)[], group: string) {
        const files = await Promise.all(
            rels.map(async (r) => (r ? fs.stat(path.join(this.dir, r)).catch(() => null) : null))
        )
        const need = files.reduce((n, s) => n + (s ? Math.ceil((s.size * 4) / 3) + 40 : 0), 0)
        if (this.used + need > this.limit) {
            for (const [i, r] of rels.entries()) {
                if (r) {
                    this.skipped.push({ file: r, bytes: files[i]?.size ?? 0, group })
                }
            }
            return rels.map(() => null)
        }
        return Promise.all(rels.map(async (r) => (r ? this.uri(r, group) : null)))
    }
}

const prio = (c: Pick<Case, 'verdict'>) =>
    ({ failed: 0, blocked: 1, inconclusive: 2, skipped: 4, passed: 3 } as Record<string, number>)[c.verdict.status] ?? 5

type Escape = (value: DisplayValue) => string

function header(m: Manifest, E: Escape, title: string, extra = '') {
    const prNo = m.pr?.number
    return `<header>
<div class="toolbar" style="justify-content:space-between"><h1>${esc(title)}</h1><button type="button" class="tbtn" id="theme" hidden>表示テーマを切り替え</button></div>
${m.sample ? '<p class="sample">これはサンプルです。画像・数値はすべてダミーデータで、実際の検証結果ではありません。</p>' : ''}
<p><strong>Issue #${esc(m.issue.number)}</strong> ${E(m.issue.title)}${prNo ? ` ／ <strong>PR #${esc(prNo)}</strong>` : ''}</p>
${extra}
</header>`
}

function metaList(m: Manifest, E: Escape) {
    const e = m.environment
    const head = movedHead(m)
    const rows = [
        ['リポジトリ', m.repository],
        ['対象ブランチ', m.pr?.branch ? `${m.pr.branch}（マージ先 ${m.pr.base ?? UNKNOWN}）` : UNKNOWN],
        ['修正前のコミット', m.before.sha ? `${short(m.before.sha)}（${m.before.sha}）` : UNKNOWN],
        ['修正後のコミット', m.after.sha ? `${short(m.after.sha)}（${m.after.sha}）` : UNKNOWN],
        ...(head ? [['PR の先頭のコミット', `${short(head)}（${head}）。画面は修正後のコミットで検証`]] : []),
        ['検証日時', `修正前 ${m.before.runAt ?? UNKNOWN}／修正後 ${m.after.runAt ?? UNKNOWN}`],
        [
            '検証環境',
            `viewport ${e.viewport}・deviceScaleFactor ${e.deviceScaleFactor}・${e.browser}・locale ${e.locale}・timezone ${e.timezone}`,
        ],
        ['レポート作成', m.generatedAt],
    ]
    return `<dl class="meta">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${E(v)}</dd>`).join('')}</dl>`
}

const summaryChips = (m: Manifest) =>
    `<ul class="chips" aria-label="判定の集計">${STATUS.map(
        (s) =>
            `<li><button type="button" class="chip${m.summary[s] ? '' : ' zero'}" data-filter="${s}" aria-pressed="false">${esc(STATUS_LABEL[s])} ${m.summary[s]}</button></li>`
    ).join(
        ''
    )}<li><button type="button" class="chip" data-filter="all" aria-pressed="true">すべて ${m.summary.total}</button></li></ul>`

const STAGE: Record<string, { tone: string; why: string }> = {
    検証済: { tone: 'ok', why: 'すべての確認項目が期待どおり' },
    検証NG: { tone: 'ng', why: '失敗した確認項目があります' },
    要確認: { tone: 'wn', why: '実施不可・判定不能・記録の不整合があり、検証済にしません' },
}

/** 判定・件数・要約を先頭にまとめる。SHA の全体や環境は、折りたたんだ詳細に入れる。 */
function verdictPanel(m: Manifest, E: Escape) {
    const stage = STAGE[m.recommendedStage] ?? { tone: 'wn', why: '' }
    const tone = stage.tone
    // 検証NG は、確認項目がすべて成功でも、テストの失敗だけでなることがある
    const why = m.recommendedStage === '検証NG' && !m.summary.failed ? '失敗したテストがあります' : stage.why
    const tests = m.tests.map((t) => `${t.name} ${STATUS_LABEL[t.status] ?? t.status}`)
    const head = movedHead(m)
    const summary = [
        `修正前 <code>${esc(short(m.before.sha))}</code> → 修正後 <code>${esc(short(m.after.sha))}</code>`,
        ...(head ? [`PR の先頭 <code>${esc(short(head))}</code>`] : []),
        `検証 ${E(m.after.runAt ?? UNKNOWN)}`,
        ...tests.map(E),
    ]
    return `<section class="verdict v-${tone}" aria-label="判定">
<p class="big">${esc(m.recommendedStage)}</p><p class="why">${esc(why)}</p>
${summaryChips(m)}
<p class="sum">${summary.join('・')}</p>
<details><summary>コミット・検証環境の詳細</summary>${metaList(m, E)}</details>
</section>`
}

export async function renderVerification(m: Manifest, { evidenceDir, config, secrets }: RenderOptions) {
    const budget = new ImageBudget(evidenceDir, config.html_budget_bytes)
    const red = (s: DisplayValue) => redact(s, secrets).text
    const E = (s: DisplayValue) => esc(red(s))
    // 画像は、失敗・実施不可・判定不能の確認項目を先に、残りは予算の範囲で
    const shotCases = [...m.cases].sort((a, b) => prio(a) - prio(b))
    const shots: { c: Case; b?: string | null; a?: string | null }[] = []
    for (const c of shotCases) {
        const v = m.visuals.find((x) => x.case === c.id)
        if (!v) {
            continue
        }
        const [b, a] = await budget.group([v.before, v.after], c.id)
        shots.push({ c, b, a })
    }
    const rowsHtml = m.cases
        .map((c) => {
            const chg = c.before.actual !== c.after.actual && c.after.actualKnown
            const steps = c.steps.length
                ? `<details><summary>操作手順（${c.steps.length}）</summary><ol>${c.steps.map((s) => `<li>${E(s)}</li>`).join('')}</ol>${
                      c.preconditions.length ? `<p class="mut">前提：${E(c.preconditions.join(' ／ '))}</p>` : ''
                  }${c.expectedBasis ? `<p class="mut">期待値の根拠：${E(c.expectedBasis)}</p>` : ''}</details>`
                : c.expectedBasis
                  ? `<details><summary>期待値の根拠</summary><p>${E(c.expectedBasis)}</p></details>`
                  : ''
            const repro = {
                reproduced: '再現した',
                'not-reproduced': '再現しなかった（修正前から成立）',
                'not-run': '修正前は未実施',
                unknown: '修正前の記録なし',
            }[c.reproduction]
            const sh = shots.find((s) => s.c.id === c.id)
            const links = sh
                ? [
                      sh.b && `<a href="#shot-${esc(c.id)}-before">修正前の画像</a>`,
                      sh.a && `<a href="#shot-${esc(c.id)}-after">修正後の画像</a>`,
                  ]
                      .filter(Boolean)
                      .join(' ／ ')
                : ''
            return `<tr id="case-${esc(c.id)}" data-status="${esc(c.verdict.status)}">
<td class="id"><a href="#case-${esc(c.id)}">${esc(c.id)}</a>${c.role === 'prereq' ? '<br><span class="mut"> 前提</span>' : ''}</td>
<td class="vd">${stBadge(c.verdict.status)}</td>
<td><strong>${E(c.title)}</strong>${c.verdict.reason ? `<div class="why">${E(c.verdict.reason)}</div>` : ''}${links ? `<div>${links}</div>` : ''}${steps}</td>
<td data-label="期待値"><code>${E(c.expected)}</code></td>
<td data-label="修正前（実測値）"><span class="rs">${esc(repro)}（${esc(STATUS_LABEL[c.before.status] ?? c.before.status)}）</span><code class="val">${E(c.before.actual)}</code></td>
<td data-label="修正後（実測値）"><span class="rs rs-${esc(c.after.status)}">${esc(STATUS_LABEL[c.after.status] ?? c.after.status)}</span>${chg ? '<span class="rs">・修正前から変化</span>' : ''}<code class="val${chg ? ' chg' : ''}">${E(c.after.actual)}</code></td>
</tr>`
        })
        .join('\n')

    const figs = shots
        .flatMap(({ c, b, a }) => [
            b &&
                `<figure id="shot-${esc(c.id)}-before"><a href="#shot-${esc(c.id)}-before"><img alt="${esc(c.id)} 修正前" src="${b}"></a><figcaption><span class="lbl lbl-before">修正前</span> ${esc(c.id)} ${E(c.title)} <a class="back" href="#case-${esc(c.id)}">戻る</a></figcaption></figure>`,
            a &&
                `<figure id="shot-${esc(c.id)}-after"><a href="#shot-${esc(c.id)}-after"><img alt="${esc(c.id)} 修正後" src="${a}"></a><figcaption><span class="lbl lbl-after">修正後</span> ${esc(c.id)} ${E(c.title)} <a class="back" href="#case-${esc(c.id)}">戻る</a></figcaption></figure>`,
        ])
        .filter(Boolean)
        .join('\n')
    const omitted = shots.filter((s) => !s.b && !s.a).map((s) => s.c.id)

    const testsHtml = m.tests.length
        ? `<div class="tw"><table><thead><tr><th>種類</th><th>コマンド</th><th>結果</th><th>内容</th></tr></thead><tbody>${m.tests
              .map(
                  (t) =>
                      `<tr><td>${E(t.name)}</td><td><code>${E(t.command ?? UNKNOWN)}</code></td><td>${stBadge(t.status === 'passed' ? 'passed' : t.status === 'failed' ? 'failed' : 'inconclusive')}</td><td>${E(t.summary ?? UNKNOWN)}</td></tr>`
              )
              .join('')}</tbody></table></div>`
        : '<p class="mut">単体テスト・型チェックの記録はありません（未実施、または記録していません）。</p>'

    const consist = m.consistency.length
        ? `<div class="box ${m.consistency.some((x) => x.level === 'error') ? 'err' : 'warn'}"><strong>記録の確認結果</strong><ul>${m.consistency.map((x) => `<li>[${x.level === 'error' ? 'エラー' : '注意'}] ${E(x.message)}</li>`).join('')}</ul></div>`
        : ''
    const unver = m.unverified.length
        ? `<ul>${m.unverified.map((u) => `<li>${E(u.item)}：${E(u.reason)}</li>`).join('')}</ul>`
        : '<p class="mut">未確認の項目はありません。</p>'
    const data = m.testData.length
        ? `<ul>${m.testData.map((t) => `<li>${E(t)}</li>`).join('')}</ul>`
        : '<p class="mut">前提データの記録はありません。</p>'

    const body = `${header(m, E, '検証レポート')}
${verdictPanel(m, E)}
${consist}
<h2 id="cases">確認項目</h2>
<div class="toolbar" hidden><input type="search" id="q" placeholder="確認項目・値・理由を検索" aria-label="確認項目を検索"><button type="button" class="tbtn" id="expand">操作手順をすべて開く</button><span id="shown" class="mut" role="status"></span></div>
<div class="tw all"><table class="cases"><thead><tr><th>ID</th><th>判定</th><th class="c-item">確認項目・理由</th><th class="c-val">期待値</th><th class="c-val">修正前（実測値）</th><th class="c-val">修正後（実測値）</th></tr></thead><tbody>
${rowsHtml || '<tr><td colspan="6">確認項目がありません</td></tr>'}
</tbody></table></div>
<p class="mut">修正前の「失敗」は不具合の再現を、修正後の「失敗」は修正されていないことを表します。画面の差分の有無だけでは成功にしません。実測値が「${UNKNOWN}」のものは、記録できなかったため推測で補っていません。</p>
<h2>前提データ</h2>${data}
<h2>未確認事項</h2>${unver}
<h2>テスト・型チェック</h2>${testsHtml}
${figs ? `<h2>スクリーンショット</h2><p class="mut">画像をクリックすると拡大して表示します（Esc で閉じる）。${omitted.length ? `容量の都合で掲載していない画像：${omitted.map(esc).join('、')}（元ファイルは operation-evidence を参照）。` : ''}</p><div class="shots">${figs}</div>` : ''}
<footer>修正前 ${esc(short(m.before.sha))} → 修正後 ${esc(short(m.after.sha))}。このレポートは検証結果から自動で作成しています。${m.sample ? '' : '機密情報は掲載前にマスクしています。'}</footer>`
    const html = page({ title: `検証レポート #${m.issue.number}`, body, code: VERIFY_JS, id: 'fe-verify' })
    return { html, embedded: budget.used, omitted: budget.skipped }
}

/** HTML に埋め込んだ画像の大きさ。PNG 以外は読まない。 */
function embeddedSize(src: string | null | undefined) {
    const prefix = 'data:image/png;base64,'
    if (!src?.startsWith(prefix)) {
        return undefined
    }
    try {
        return pngSize(Buffer.from(src.slice(prefix.length, prefix.length + 64), 'base64'))
    } catch {
        return undefined
    }
}

export async function renderVisual(m: Manifest, { evidenceDir, config, secrets }: RenderOptions) {
    const budget = new ImageBudget(evidenceDir, config.html_budget_bytes)
    const red = (s: DisplayValue) => redact(s, secrets).text
    const E = (s: DisplayValue) => esc(red(s))
    const screenCases = (m.screens ?? []).map((s) => ({
        id: s.id,
        title: s.title,
        label: '確認項目に紐づかない画面（checks.tsv に画像の列が無いため、同じ名前の画像を並べています）',
        steps: [],
        verdict: { status: 'skipped', reason: '' },
        noVerdict: true,
    }))
    const targets: (Pick<Case, 'id' | 'title' | 'label' | 'steps' | 'verdict'> &
        Partial<Case> & { noVerdict?: boolean })[] = [
        ...m.cases
            .filter((c) => m.visuals.some((v) => v.case === c.id))
            .sort((a, b) => prio(a) - prio(b) || a.id.localeCompare(b.id)),
        ...screenCases,
    ]
    const sections = []
    const skipped: string[] = []
    for (const c of targets) {
        const v = m.visuals.find((x) => x.case === c.id)
        if (!v) {
            continue
        }
        const [b, a, d] = await budget.group([v.before, v.after, v.diff?.file ?? null], c.id)
        if (!b && !a && !d) {
            skipped.push(c.id)
            continue
        }
        const cmp = !!(b && a && v.diff)
        const expectedChange =
            c.expectedChange === true
                ? '期待する変更'
                : c.expectedChange === false
                  ? '変更が無いことを期待（差分があれば想定外）'
                  : '未指定'
        // 変わった範囲を囲む枠。画面のほぼ全体が変わったときは、場所の手がかりにならないので付けない
        const box = v.diff?.bbox
        const area = v.sizes?.after
        const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(2)}%`
        const mark =
            box && area && (box.w * box.h) / (area.width * area.height) < 0.8
                ? `<span class="hl" style="left:${pct(box.x, area.width)};top:${pct(box.y, area.height)};width:${pct(box.w, area.width)};height:${pct(box.h, area.height)}"></span>`
                : ''
        const size = { b: v.sizes?.before ?? embeddedSize(b), a: v.sizes?.after ?? embeddedSize(a) }
        // 大きさの違う画像は、比べられるように同じ縮尺で縮めて幅に収める
        const widest = Math.max(size.b?.width ?? 0, size.a?.width ?? 0)
        const fig = (
            kind: 'before' | 'after' | 'diff',
            label: string,
            src: string | null | undefined,
            size?: { width: number; height: number }
        ) =>
            src
                ? `<figure class="f-${kind}${kind === 'before' ? ' on' : ''}"><figcaption><span class="lbl lbl-${kind}">${esc(label)}</span>${size ? ` ${size.width}x${size.height}` : ''}</figcaption><div class="im"${size && !cmp ? ` style="--w:${size.width}px;--f:${pct(size.width, widest)}"` : ''}><img alt="${esc(c.id)} ${esc(label)}" src="${src}"${size ? ` width="${size.width}" height="${size.height}"` : ''}>${kind === 'diff' ? '' : mark}</div></figure>`
                : ''
        const diffInfo = v.diff
            ? `${v.diff.changedPixels.toLocaleString('ja-JP')} / ${v.diff.comparedPixels.toLocaleString('ja-JP')} 画素が変化（${(v.diff.ratio * 100).toFixed(2)}%）${v.diff.maskedPixels ? `、マスク ${v.diff.maskedPixels.toLocaleString('ja-JP')} 画素を除外` : ''}。差分は見た目の確認用で、判定には使いません`
            : v.note || '比較しません'
        // 先に見る 2 つだけを画像の上に出し、記録がないものと残りは詳細に入れる
        const look = [
            ['変更内容', c.change],
            ['確認してほしい箇所', c.lookAt],
        ]
        const top = look.filter(([, value]) => value)
        const rest = [
            ['確認項目', c.label],
            ['撮影した画面', c.screen],
            ['操作内容', c.steps.join(' → ')],
            ...look.filter(([, value]) => !value),
            ['期待する変更か', expectedChange],
            ['画像の差', diffInfo],
        ]
        const dl = (items: (string | undefined)[][]) =>
            items.map(([k, value]) => `<dt>${esc(k)}</dt><dd>${E(value || UNKNOWN)}</dd>`).join('')
        sections.push(`<section class="vcase" id="case-${esc(c.id)}">
<h3>${esc(c.id)} ${E(c.title)} ${c.noVerdict ? '' : stBadge(c.verdict.status)}</h3>
${top.length ? `<dl class="look">${dl(top)}</dl>` : ''}
<details><summary>確認項目・操作内容などの詳細</summary><dl>${dl(rest)}</dl></details>
<div class="bar" role="group" aria-label="比較の表示方法"></div>
<div class="stage" data-mode="stack" data-comparable="${cmp ? 1 : 0}"${cmp ? '' : ' data-fit="natural"'}>
<div class="vp">${fig('before', '修正前', b, size.b)}${fig('after', '修正後', a, size.a)}${cmp ? fig('diff', '差分', d, size.a) : ''}</div>
</div>
</section>`)
    }
    // 件数が多いときは ID だけにして、一覧が画像を押し下げないようにする
    const shown = targets.filter((c) => !skipped.includes(c.id))
    const compact = shown.length > 12
    const pick =
        shown.length > 1
            ? `<nav class="cnav${compact ? ' compact' : ''}" aria-label="確認項目"><ul>${shown
                  .map((c) => {
                      const status = c.noVerdict ? '' : c.verdict.status
                      const label = status ? `${STATUS_LABEL[status] ?? status}：` : ''
                      return `<li><a href="#case-${esc(c.id)}" title="${esc(label)}${esc(c.id)} ${E(c.title)}"><span class="dot dot-${esc(status || 'none')}" aria-hidden="true"></span><b>${esc(c.id)}</b><span class="nm">${E(c.title)}</span></a></li>`
                  })
                  .join('')}</ul></nav>`
            : ''
    const body = `${header(m, E, '画面の変更（修正前後の比較）', `<p class="mut">修正前 <code>${esc(short(m.before.sha))}</code> → 修正後 <code>${esc(short(m.after.sha))}</code>／viewport ${E(m.environment.viewport)}・${E(m.environment.browser)}</p>`)}
${pick}
${sections.join('\n') || '<p>画面の比較対象がありません。</p>'}
${skipped.length || budget.skipped.length ? `<div class="box warn">容量の都合で掲載していない画像があります：${esc([...new Set([...skipped, ...budget.skipped.map((s) => s.group)])].join('、'))}（元ファイルは operation-evidence を参照）。</div>` : ''}
<footer>JavaScript が使えない環境では、修正前・修正後・差分を縦に並べて表示します。画像サイズが異なる場合は、同じ縮尺で縦に並べます。</footer>`
    const html = page({ title: `画面比較 #${m.issue.number}`, body, code: VISUAL_JS, id: 'fe-visual' })
    return { html, embedded: budget.used, omitted: budget.skipped, cases: sections.length }
}

/** 操作の記録（Markdown）。画像・動画は --attach で添付する前提で、同じ名前の相対パスで参照する。 */
export function renderOperation(
    m: Operation,
    {
        config,
        secrets,
    }: { config: Pick<Config, 'max_attachments' | 'max_image_bytes' | 'max_video_bytes'>; secrets: string[] }
) {
    const red = (s: DisplayValue) => redact(s, secrets).text
    const M = (s: DisplayValue) => mdCell(red(s))
    const attachments: Attachment[] = []
    const rejected: { file: string; reason: string }[] = []
    const addAttach = (rel: string, bytes: number, alt: string) => {
        // 同じファイルは 1 回だけ添付する（gh pr-artifact は同じファイルの重複を拒否する）。参照は同じ名前を使う
        const dup = attachments.find((x) => x.file === rel)
        if (dup) {
            return dup.as
        }
        const kind = attachKind(rel)
        if (!kind) {
            return (rejected.push({ file: rel, reason: '添付できない種類' }), null)
        }
        const limit = kind === 'image' ? config.max_image_bytes : config.max_video_bytes
        if (bytes > limit) {
            return (
                rejected.push({ file: rel, reason: `${formatBytes(bytes)} が上限 ${formatBytes(limit)} を超える` }),
                null
            )
        }
        if (attachments.length >= config.max_attachments) {
            return (rejected.push({ file: rel, reason: `1 回の添付が ${config.max_attachments} ファイルまで` }), null)
        }
        const name = `attachments/${rel.replace(/\//g, '-')}`
        attachments.push({ file: rel, as: name, kind, alt, bytes })
        return name
    }
    const out = []
    const head = movedHead(m)
    out.push(`# 操作の記録 #${m.issue.number}`, '')
    if (m.sample) {
        out.push('> これはサンプルです。画像・数値はすべてダミーデータで、実際の検証結果ではありません。', '')
    }
    out.push(
        `${M(m.issue.title)}${m.pr?.number ? `（PR #${m.pr.number}）` : ''}`,
        '',
        `- 修正前のコミット：\`${short(m.before.sha)}\`／修正後のコミット：\`${short(m.after.sha)}\``,
        ...(head ? [`- PR の先頭のコミット：\`${short(head)}\`（画面は修正後のコミットで検証）`] : []),
        `- 環境：viewport ${M(m.environment.viewport)}・${M(m.environment.browser)}・locale ${M(m.environment.locale)}・timezone ${M(m.environment.timezone)}`,
        `- 判定：成功 ${m.summary.passed}・失敗 ${m.summary.failed}・未実施 ${m.summary.skipped}・実施不可 ${m.summary.blocked}・判定不能 ${m.summary.inconclusive}`,
        ''
    )
    const sizeOf = (rel: string) => (m.fileSizes ?? {})[rel] ?? 0
    const videos = m.videos
    out.push('## 操作動画', '')
    if (!videos.length) {
        out.push(
            '動画はありません。動画を取得できなかった理由：' +
                M(m.notes || '記録なし（録画が撮れていない、または対象の操作に動画を撮っていない）') +
                '。操作の流れは下の連続したスクリーンショットで確認できます。',
            ''
        )
    } else {
        for (const v of videos) {
            const a = addAttach(v.file, sizeOf(v.file), v.file)
            out.push(
                `- ${v.phase === 'before' ? '修正前' : '修正後'}：${a ? `[${path.basename(v.file)}](./${a})` : `${path.basename(v.file)}（添付しません。理由は下の「添付しなかったファイル」）`}`
            )
        }
        out.push('')
    }
    const pushImages = (id: string) => {
        const v = m.visuals.find((x) => x.case === id)
        for (const [phase, rel] of [
            ['修正前', v?.before],
            ['修正後', v?.after],
        ]) {
            if (!rel) {
                continue
            }
            const a = addAttach(rel, sizeOf(rel), `${id} ${phase}`)
            if (a) {
                out.push(`![${mdCell(`${id} ${phase}`)}](./${a})`)
            }
        }
        out.push('')
    }
    out.push('## 操作と結果', '')
    const order = [...m.cases].sort((a, b) => prio(a) - prio(b) || a.id.localeCompare(b.id))
    for (const c of order) {
        out.push(`### ${M(c.id)} ${M(c.title)}（${STATUS_LABEL[c.verdict.status]}）`, '')
        if (c.steps.length) {
            out.push('**操作手順**', '', ...c.steps.map((s, i) => `${i + 1}. ${M(s)}`), '')
        }
        out.push(
            '| 項目 | 内容 |',
            '| --- | --- |',
            `| 確認箇所 | ${M(c.lookAt || c.label)} |`,
            `| 期待結果 | ${M(c.expected)} |`
        )
        out.push(
            `| 修正前の実際の結果 | ${STATUS_LABEL[c.before.status]}：${M(c.before.actual)} |`,
            `| 修正後の実際の結果 | ${STATUS_LABEL[c.after.status]}：${M(c.after.actual)} |`
        )
        if (c.verdict.reason) {
            out.push(`| 判定理由 | ${M(c.verdict.reason)} |`)
        }
        out.push('')
        pushImages(c.id)
    }
    if (m.screens?.length) {
        out.push(
            '## 確認項目に紐づかない画面',
            '',
            'checks.tsv に画像の列が無いため、修正前後で同じ名前の画像を並べています。',
            ''
        )
        for (const s of m.screens) {
            out.push(`### ${M(s.id)} ${M(s.title)}`, '')
            pushImages(s.id)
        }
    }
    if (rejected.length) {
        out.push(
            '## 添付しなかったファイル',
            '',
            '| ファイル | 理由 |',
            '| --- | --- |',
            ...rejected.map((r) => `| ${mdCell(r.file)} | ${mdCell(r.reason)} |`),
            ''
        )
    }
    return { markdown: red(out.join('\n')), attachments, rejected }
}

export const SECTION_START = '<!-- flow-evidence:start -->'
export const SECTION_END = '<!-- flow-evidence:end -->'
