import type { DisplayValue } from './common.js'
// checks.tsv の読み書き。既存の 3 列（結果・ラベル・期待値）と互換のまま、後ろに任意の列を足す。
//   1 結果   OK | NG | SKIP | BLOCKED | INCONCLUSIVE
//   2 ラベル
//   3 期待値
//   4 検証ケース ID（無ければ行順で C01, C02, ...）
//   5 実測値（取得できなければ空 → 「未取得」）
//   6 スクリーンショット名（拡張子なし）
//   7 手順（step の文字列）
//   8 理由（SKIP・BLOCKED・INCONCLUSIVE のとき）
import { UNKNOWN } from './common.js'

const RESULT: Record<string, string> = {
    OK: 'ok',
    NG: 'ng',
    SKIP: 'skip',
    BLOCKED: 'blocked',
    INCONCLUSIVE: 'inconclusive',
}

/** @returns {{rows: object[], problems: string[]}} */
export function parseChecks(text: string) {
    const rows = []
    const problems = []
    let n = 0
    for (const [i, line] of String(text ?? '')
        .split(/\r?\n/)
        .entries()) {
        if (!line.trim() || line.startsWith('#')) {
            continue
        }
        const c = line.split('\t')
        const result = RESULT[c[0]!.trim()]
        if (!result) {
            problems.push(`checks.tsv ${i + 1} 行目: 結果の列が OK/NG/SKIP/BLOCKED/INCONCLUSIVE ではありません`)
            continue
        }
        n += 1
        const clean = (v?: string) => (v ?? '').trim()
        rows.push({
            line: i + 1,
            order: n,
            result,
            label: clean(c[1]),
            expected: clean(c[2]),
            id: clean(c[3]) || `C${String(n).padStart(2, '0')}`,
            idGenerated: !clean(c[3]),
            actual: clean(c[4]) || UNKNOWN,
            actualKnown: !!clean(c[4]),
            shot: clean(c[5]),
            step: clean(c[6]),
            reason: clean(c[7]),
        })
    }
    return { rows, problems }
}

export const tsvField = (v: DisplayValue) =>
    String(v ?? '')
        .replace(/[\t\r\n]+/g, ' ')
        .trim()
