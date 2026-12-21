// flow evidence の共通部品。
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export const STATUS = ['passed', 'failed', 'skipped', 'blocked', 'inconclusive']
export const STATUS_LABEL: Record<string, string> = {
    passed: '成功',
    failed: '失敗',
    skipped: '未実施',
    blocked: '実施不可',
    inconclusive: '判定不能',
}
export const UNKNOWN = '未取得'

export type DisplayValue = string | number | boolean | null | undefined

/** HTML の本文・属性に入れる文字列を無害にする。外部由来の文字列は必ずこれを通す。 */
export function esc(value: DisplayValue) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

/** Markdown の表のセルに入れる文字列（改行・縦線・HTML を無害にする）。 */
export function mdCell(value: DisplayValue) {
    return esc(String(value ?? '').replace(/\r?\n/g, ' ')).replace(/\|/g, '&#124;')
}

export const exists = (file: string) =>
    fs.access(file).then(
        () => true,
        () => false
    )

export async function readJson<T>(file: string, fallback: T): Promise<T> {
    try {
        return JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (e) {
        if (e && (e as NodeJS.ErrnoException).code === 'ENOENT' && fallback !== undefined) {
            return fallback
        }
        if (fallback !== undefined && e instanceof SyntaxError) {
            throw new Error(`JSON を読めません: ${file}（${e.message}）`)
        }
        throw e
    }
}

export async function writeJson(file: string, value: unknown) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`)
    await fs.rename(tmp, file)
}

export async function writeText(file: string, text: string) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await fs.writeFile(tmp, text)
    await fs.rename(tmp, file)
}

export const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')

export function formatBytes(n: number) {
    if (n < 1024) {
        return `${n} B`
    }
    if (n < 1024 * 1024) {
        return `${(n / 1024).toFixed(1)} KiB`
    }
    return `${(n / 1024 / 1024).toFixed(2)} MiB`
}

export function jstStamp(date = new Date(), timeZone = 'Asia/Tokyo') {
    const f = new Intl.DateTimeFormat('sv-SE', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    })
    return f.format(date).replace(' ', 'T')
}

export const short = (sha: string | null) => (sha ? String(sha).slice(0, 7) : UNKNOWN)

/** 'a/b.png' のような相対パスが dir の外へ出ないことを確かめる。 */
export function inside(dir: string, rel: string) {
    const full = path.resolve(dir, rel)
    return full === dir || full.startsWith(`${path.resolve(dir)}${path.sep}`) ? full : null
}
