// PR 本文の「エビデンス用の管理範囲」だけを作り直す。既存の説明・Issue との関連付け・Copilot の領域・手で足した内容は残す。
import { esc, short, UNKNOWN } from './common.js'
import { movedHead } from './manifest.js'
import type { Manifest } from './manifest.js'
import { SECTION_END, SECTION_START } from './reports.js'

export type Publication = {
    status: string
    reason?: string
    at: string
    sha: string | null
    repository: string
    pr: number | null
    artifacts?: { name: string; url?: string }[]
}

const COPILOT_SUFFIX = '<!-- START COPILOT CODING AGENT SUFFIX -->'
const ARTIFACT_ROWS: Record<string, string> = {
    'verification-report': '操作手順・期待値・実測値',
    'visual-diff': '修正前後の画面比較',
    'operation-evidence': '操作動画・元画像',
}

/** 本文のうち管理範囲（マーカーの間）を block で置き換える。無ければ Copilot の末尾の前（無ければ末尾）に足す。 */
export function applyBlock(body: string, block: string) {
    const text = String(body ?? '')
    const s = text.indexOf(SECTION_START)
    const e = text.indexOf(SECTION_END)
    if (s < 0 !== e < 0 || (s >= 0 && e < s)) {
        throw new Error(
            'PR 本文のエビデンス用マーカーが片方しかない、または順序が逆です。手で直してから実行してください'
        )
    }
    if (text.indexOf(SECTION_START, s + 1) >= 0 && s >= 0) {
        throw new Error('PR 本文にエビデンス用マーカーが複数あります。手で 1 つにしてください')
    }
    if (s >= 0) {
        return `${text.slice(0, s)}${block}${text.slice(e + SECTION_END.length)}`
    }
    const at = text.indexOf(COPILOT_SUFFIX)
    if (at >= 0) {
        return `${text.slice(0, at).replace(/\s*$/, '')}\n\n${block}\n\n${text.slice(at)}`
    }
    return `${text.replace(/\s*$/, '')}\n\n${block}\n`
}

const testLine = (m: Manifest, kind: string, label: string) => {
    const t = m.tests.filter((x) => x.kind === kind)
    if (!t.length) {
        return `- ${label}：${UNKNOWN}（記録なし）`
    }
    return `- ${label}：${t.map((x) => `${x.status === 'passed' ? '成功' : x.status === 'failed' ? '失敗' : '判定不能'}${x.summary ? `（${x.summary}）` : ''}`).join('、')}`
}

/**
 * @param m manifest
 * @param opts { mode, publish (publish-result.json | null), artifacts: string[], fallbackReason }
 */
export function buildBlock(
    m: Manifest,
    {
        mode,
        publish,
        artifacts,
        fallbackReason,
    }: { mode: string; publish: Publication | null; artifacts: string[]; fallbackReason: string | null }
) {
    const s = m.summary
    const heading = mode === 'both' ? '## 動作確認結果（PR Artifacts の概要）' : '## 動作確認結果'
    const lines = [SECTION_START, heading, '']
    lines.push(`- 成功：${s.passed}件`, `- 失敗：${s.failed}件`, `- 未実施：${s.skipped}件`)
    if (s.blocked) {
        lines.push(`- 実施不可：${s.blocked}件`)
    }
    if (s.inconclusive) {
        lines.push(`- 判定不能：${s.inconclusive}件`)
    }
    lines.push(testLine(m, 'unit', '単体テスト'), testLine(m, 'typecheck', '型チェック'))
    lines.push(`- 検証コミット：${short(m.after.sha)}${m.before.sha ? `（修正前 ${short(m.before.sha)}）` : ''}`)
    const head = movedHead(m)
    if (head) {
        lines.push(`- PR の先頭：${short(head)}（画面は検証コミットで確認）`)
    }
    lines.push('')
    const items = m.cases.filter((c) => c.role === 'check').slice(0, 8)
    if (items.length) {
        lines.push('### 確認内容', '', ...items.map((c) => `- ${c.title.replace(/\s+/g, ' ')}`), '')
    }
    lines.push('### エビデンス', '')
    const published = publish?.artifacts?.filter((a) => a.url) ?? []
    if (published.length && publish?.status !== 'failed') {
        const tab = `https://github.com/${m.repository}/pull/${m.pr?.number}/artifacts`
        lines.push(`[Artifactsを開く](${tab})`, '', '| レポート | 内容 |', '| --- | --- |')
        for (const name of artifacts) {
            const a = published.find((x) => x.name === name)
            lines.push(`| ${a ? `[${name}](${a.url})` : name} | ${ARTIFACT_ROWS[name]}${a ? '' : '（未掲載）'} |`)
        }
        lines.push(
            '',
            '閲覧するには、各自が GitHub の Feature preview で「Pull Request Artifacts」を有効にしてください。HTML は最初にソースで開くので、プレビュー（目のアイコン）に切り替えて見ます。',
            ''
        )
    } else if (fallbackReason) {
        lines.push(`PR Artifacts に掲載できなかったため（${esc(fallbackReason)}）、従来の形で本文に載せています。`, '')
    } else {
        lines.push(
            'PR Artifacts への掲載後に、このリンクを更新します。',
            '',
            '| レポート | 内容 |',
            '| --- | --- |',
            ...artifacts.map((n) => `| ${n} | ${ARTIFACT_ROWS[n]}（未掲載） |`),
            ''
        )
    }
    lines.push('### 未確認事項', '')
    if (m.unverified.length) {
        lines.push(...m.unverified.map((u) => `- ${u.item}：${u.reason}`))
    } else {
        lines.push('- なし')
    }
    if (m.consistency.some((x) => x.level === 'error')) {
        lines.push('', '記録に不整合があります。詳細は verification-report を確認してください。')
    }
    lines.push(SECTION_END)
    return lines.join('\n')
}
