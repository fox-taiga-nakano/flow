// 設定は .flow/WORKFLOW.md の front matter の evidence: に書く。無ければ legacy（従来どおり）。
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'

export const MODES = ['legacy', 'both', 'artifacts']
export const ARTIFACT_NAMES = ['verification-report', 'visual-diff', 'operation-evidence']

export const DEFAULTS = {
    mode: 'legacy',
    // artifacts を使えないとき（拡張・認証・プレビュー未有効）は、PR 本文に従来の形で載せる
    fallback: 'legacy',
    artifacts: [...ARTIFACT_NAMES],
    // 公式資料に HTML の容量上限の記載は見つかっていない（未確認）。ここでは埋め込む画像の予算として扱う
    html_budget_bytes: 6 * 1024 * 1024,
    // 公式 README：画像 10 MB・動画 100 MB（プランにより動画はさらに小さい場合がある）・1 回の添付 50 ファイルまで
    max_image_bytes: 10 * 1024 * 1024,
    max_video_bytes: 100 * 1024 * 1024,
    max_attachments: 50,
    diff_threshold: 16,
    publish_retries: 3,
    // 画面や出力に出してはいけない値の元（「パスワード: xxx」のような行）。値そのものは設定に書かない
    secret_files: [] as string[],
    secret_pattern: '(?:パスワード|password|token|secret)\\s*[:：=]\\s*(\\S+)',
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** front matter の直下の項目。値を書いていないキーは、省略と同じ扱いにする。 */
function section(front: unknown, name: string): Record<string, unknown> {
    const value = isObject(front) ? front[name] : undefined
    if (value === undefined || value === null) {
        return {}
    }
    if (!isObject(value)) {
        throw new Error(`WORKFLOW の ${name}: は「キー: 値」で書いてください`)
    }
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null))
}

export async function loadConfig(project: string, env = process.env) {
    let block: Partial<Config> = {}
    let vars: { owner?: string; repo?: string } = {}
    const file = path.join(project, '.flow', 'WORKFLOW.md')
    try {
        const source = await fs.readFile(file, 'utf8')
        const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)
        if (m) {
            const front: unknown = parse(m[1]!)
            block = section(front, 'evidence')
            vars = section(front, 'vars')
        }
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw e
        }
    }
    const config = { ...DEFAULTS, ...block, vars }
    if (env.FLOW_EVIDENCE_MODE) {
        config.mode = env.FLOW_EVIDENCE_MODE
    }
    if (!MODES.includes(config.mode)) {
        throw new Error(`evidence.mode は ${MODES.join(' / ')} のどれかです（指定: ${config.mode}）`)
    }
    if (!MODES.includes(config.fallback) || config.fallback === 'artifacts') {
        throw new Error('evidence.fallback は legacy か both です')
    }
    for (const k of ['artifacts', 'secret_files'] as const) {
        const list: unknown = config[k]
        if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) {
            throw new Error(`evidence.${k} は文字列の配列です`)
        }
    }
    for (const n of config.artifacts) {
        if (!ARTIFACT_NAMES.includes(n)) {
            throw new Error(`evidence.artifacts に未知の名前があります: ${n}`)
        }
    }
    for (const k of [
        'html_budget_bytes',
        'max_image_bytes',
        'max_video_bytes',
        'max_attachments',
        'diff_threshold',
        'publish_retries',
    ] as const) {
        if (!Number.isInteger(config[k]) || config[k] <= 0) {
            throw new Error(`evidence.${k} は正の整数です`)
        }
    }
    return config
}

/** 設定の mode で、PR Artifacts に載せるか／従来の本文に載せるか。 */
export const usesArtifacts = (config: { mode: string }) => config.mode === 'both' || config.mode === 'artifacts'
export const usesLegacy = (config: { mode: string }) => config.mode === 'legacy' || config.mode === 'both'

export type Config = typeof DEFAULTS
