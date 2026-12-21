// Artifact・PR 本文に出してはいけない値を、書き出す前に隠す／見つける。
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { esc, mdCell } from './common.js'
import type { DisplayValue } from './common.js'
import type { Config } from './config.js'

export const MASK = '［マスク済み］'

// 値の形で見つけられるもの（名前だけの言及は対象にしない）
const PATTERNS = [
    { id: 'jwt', re: /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}\b/g, note: 'JWT（アクセストークン・セッション）' },
    { id: 'bearer', re: /\bBearer\s+[\w.~+/=-]{12,}/gi, note: '認証ヘッダーの値' },
    { id: 'auth-header', re: /\b(?:Authorization|Proxy-Authorization)\s*:\s*\S.*/gi, note: '認証ヘッダー' },
    { id: 'cookie', re: /\b(?:Set-)?Cookie\s*:\s*\S.*/gi, note: 'Cookie' },
    {
        id: 'gh-token',
        re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
        note: 'GitHub のトークン',
    },
    { id: 'api-key', re: /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)?[-_]?[A-Za-z0-9]{24,}\b/g, note: 'API キー' },
    { id: 'aws', re: /\bAKIA[0-9A-Z]{16}\b/g, note: 'AWS のアクセスキー' },
    { id: 'conn-string', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@[^\s/]+/gi, note: '資格情報つきの接続文字列' },
    {
        id: 'env-secret',
        re: /\b[A-Z][A-Z0-9_]*(?:SECRET|PASSWORD|TOKEN|SERVICE_ROLE_KEY|ANON_KEY|API_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*=\s*\S+/g,
        note: '環境変数の機密値',
    },
    {
        id: 'storage-state',
        re: /\bstorageState\b|"cookies"\s*:\s*\[|"origins"\s*:\s*\[/g,
        note: 'Playwright の storageState',
    },
    { id: 'supabase-auth', re: /\bsb-[\w-]+-auth-token\b/g, note: 'Supabase のセッション Cookie 名' },
]
// 内部の接続先。値は消さず、読めない形に置き換える
const INTERNAL = [
    { id: 'localhost', re: /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?/g, to: '［開発サーバー］' },
    {
        id: 'private-ip',
        re: /\bhttps?:\/\/(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+(?:\.\d+)?(?::\d+)?/g,
        to: '［内部ホスト］',
    },
]

/** 設定の secret_files から、出してはいけない値（パスワードなど）を読み出す。値はログに出さない。 */
export async function loadSecretValues(project: string, config: Config) {
    const values = new Set<string>()
    const re = new RegExp(config.secret_pattern, 'gi')
    for (const rel of config.secret_files) {
        let text = ''
        try {
            text = await fs.readFile(path.resolve(project, rel), 'utf8')
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
                continue
            }
            throw e
        }
        for (const m of text.matchAll(re)) {
            const v = (m[1] ?? '').replace(/（[^（]*）$/, '').trim()
            if (v.length >= 4) {
                values.add(v)
            }
        }
    }
    return [...values]
}

/** 機密の値そのものと、HTML・Markdown 用に変換した後の形。変換した後の文字列からも見つけられるようにする。 */
const secretForms = (secret: string) => new Set([secret, esc(secret), mdCell(secret)])

/** text から機密を隠す。{ text, redactions: [{id, count}] } を返す。 */
export function redact(text: DisplayValue, secrets: string[] = []) {
    let out = String(text ?? '')
    const found = new Map<string, number>()
    const hit = (id: string, n: number) => n && found.set(id, (found.get(id) ?? 0) + n)
    for (const p of PATTERNS) {
        out = out.replace(p.re, () => (hit(p.id, 1), MASK))
    }
    for (const p of INTERNAL) {
        out = out.replace(p.re, () => (hit(p.id, 1), p.to))
    }
    for (const s of secrets) {
        for (const form of secretForms(s)) {
            const parts = out.split(form)
            if (parts.length > 1) {
                hit('secret-value', parts.length - 1)
                out = parts.join(MASK)
            }
        }
    }
    return { text: out, redactions: [...found].map(([id, count]) => ({ id, count })) }
}

/** redact した後にまだ残っているか（検査用）。残っていれば機密の疑い。 */
export function scan(text: DisplayValue, secrets: string[] = []) {
    const hits = []
    for (const p of PATTERNS) {
        const n = (String(text).match(p.re) ?? []).length
        if (n) {
            hits.push({ id: p.id, count: n, note: p.note })
        }
    }
    for (const s of secrets) {
        if ([...secretForms(s)].some((form) => String(text).includes(form))) {
            hits.push({ id: 'secret-value', count: 1, note: '設定した機密値' })
        }
    }
    return hits
}

// Artifact に載せてよい添付の拡張子。ここに無いもの（state.json・HAR・trace など）は載せない
export const ATTACHABLE = {
    image: ['.png', '.jpg', '.jpeg', '.gif', '.webp'],
    video: ['.mp4', '.mov', '.webm'],
}
export function attachKind(file: string) {
    const ext = path.extname(file).toLowerCase()
    if (ATTACHABLE.image.includes(ext)) {
        return 'image'
    }
    if (ATTACHABLE.video.includes(ext)) {
        return 'video'
    }
    return null
}
