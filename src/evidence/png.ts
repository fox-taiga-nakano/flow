// PNG の読み書きと画素の差分。外部パッケージを使わず zlib だけで行う。
import { deflateSync, inflateSync } from 'node:zlib'

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const CRC = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        }
        t[n] = c >>> 0
    }
    return t
})()
function crc32(buf: Buffer) {
    let c = 0xffffffff
    for (const b of buf) {
        c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8)
    }
    return (c ^ 0xffffffff) >>> 0
}

export function pngSize(buf: Buffer) {
    if (buf.length < 24 || !buf.subarray(0, 8).equals(SIG)) {
        throw new Error('PNG ではありません')
    }
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

export function decodePng(buf: Buffer) {
    if (buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) {
        throw new Error('PNG ではありません')
    }
    let pos = 8
    let ihdr
    let plte
    let trns
    const idat = []
    while (pos + 8 <= buf.length) {
        const len = buf.readUInt32BE(pos)
        const type = buf.toString('latin1', pos + 4, pos + 8)
        const data = buf.subarray(pos + 8, pos + 8 + len)
        if (type === 'IHDR') {
            ihdr = data
        } else if (type === 'PLTE') {
            plte = data
        } else if (type === 'tRNS') {
            trns = data
        } else if (type === 'IDAT') {
            idat.push(data)
        } else if (type === 'IEND') {
            break
        }
        pos += 12 + len
    }
    if (!ihdr) {
        throw new Error('IHDR がありません')
    }
    const width = ihdr.readUInt32BE(0)
    const height = ihdr.readUInt32BE(4)
    const depth = ihdr[8]!
    const type = ihdr[9]!
    if (ihdr[12]! !== 0) {
        throw new Error('インターレースの PNG は比較できません')
    }
    if (![8, 16].includes(depth) && type !== 3) {
        throw new Error(`ビット深度 ${depth} の PNG は比較できません`)
    }
    const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type]
    if (!channels) {
        throw new Error(`カラータイプ ${type} の PNG は比較できません`)
    }
    if (type === 3 && depth !== 8) {
        throw new Error('8 ビット以外のパレット PNG は比較できません')
    }
    const bpp = Math.max(1, (channels * depth) / 8)
    const stride = width * bpp
    const raw = inflateSync(Buffer.concat(idat))
    if (raw.length < (stride + 1) * height) {
        throw new Error('画素データが足りません')
    }
    const px = Buffer.alloc(stride * height)
    for (let y = 0; y < height; y++) {
        const f = raw[y * (stride + 1)]
        const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
        const row = y * stride
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? px[row + x - bpp]! : 0
            const b = y > 0 ? px[row - stride + x]! : 0
            const c = x >= bpp && y > 0 ? px[row - stride + x - bpp]! : 0
            let v = src[x]!
            if (f === 1) {
                v += a
            } else if (f === 2) {
                v += b
            } else if (f === 3) {
                v += (a + b) >> 1
            } else if (f === 4) {
                const p = a + b - c
                const pa = Math.abs(p - a)
                const pb = Math.abs(p - b)
                const pc = Math.abs(p - c)
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
            } else if (f !== 0) {
                throw new Error(`未知のフィルター ${f}`)
            }
            px[row + x] = v & 0xff
        }
    }
    const rgba = Buffer.alloc(width * height * 4)
    const step = depth === 16 ? 2 : 1
    for (let i = 0; i < width * height; i++) {
        const o = i * channels * step
        let r,
            g,
            b,
            a = 255
        if (type === 0) {
            r = g = b = px[o]!
        } else if (type === 2) {
            ;[r, g, b] = [px[o]!, px[o + step]!, px[o + 2 * step]!]
        } else if (type === 3) {
            const k = px[o]!
            ;[r, g, b] = [plte?.[k * 3] ?? 0, plte?.[k * 3 + 1] ?? 0, plte?.[k * 3 + 2] ?? 0]
            a = trns?.[k] ?? 255
        } else if (type === 4) {
            r = g = b = px[o]!
            a = px[o + step]!
        } else {
            ;[r, g, b, a] = [px[o]!, px[o + step]!, px[o + 2 * step]!, px[o + 3 * step]!]
        }
        rgba.set([r, g, b, a], i * 4)
    }
    return { width, height, rgba }
}

function chunk(type: string, data: Buffer) {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
}

export function encodePng({ width, height, rgba }: { width: number; height: number; rgba: Buffer }) {
    const ihdr = Buffer.alloc(13)
    ihdr.writeUInt32BE(width, 0)
    ihdr.writeUInt32BE(height, 4)
    ihdr.set([8, 6, 0, 0, 0], 8)
    const raw = Buffer.alloc((width * 4 + 1) * height)
    for (let y = 0; y < height; y++) {
        raw[y * (width * 4 + 1)] = 0
        rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
    }
    return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/**
 * 修正前後の画素を比べる。サイズが違うときは拡大縮小せず、比較しない理由を返す。
 * masks は {x, y, w, h} の配列（検証対象外の領域。差分に数えない）。
 * 差分は判定に使わない（見た目の確認用）。
 */
export function diffImages(
    beforeBuf: Buffer,
    afterBuf: Buffer,
    { masks = [], threshold = 16 }: { masks?: Rect[]; threshold?: number } = {}
) {
    const a = decodePng(beforeBuf)
    const b = decodePng(afterBuf)
    if (a.width !== b.width || a.height !== b.height) {
        return {
            comparable: false as const,
            before: { width: a.width, height: a.height },
            after: { width: b.width, height: b.height },
            reason: `画像サイズが異なる（修正前 ${a.width}x${a.height}、修正後 ${b.width}x${b.height}）。拡大縮小せず、並べて表示する`,
        }
    }
    const { width, height } = a
    const masked = new Uint8Array(width * height)
    for (const m of masks) {
        const x1 = Math.min(width, Math.max(0, m.x + m.w))
        const y1 = Math.min(height, Math.max(0, m.y + m.h))
        for (let y = Math.max(0, m.y); y < y1; y++) {
            for (let x = Math.max(0, m.x); x < x1; x++) {
                masked[y * width + x] = 1
            }
        }
    }
    const out = Buffer.alloc(width * height * 4)
    let changed = 0
    let maskedCount = 0
    let minX = width,
        minY = height,
        maxX = -1,
        maxY = -1
    for (let i = 0; i < width * height; i++) {
        const o = i * 4
        const gray = Math.round((b.rgba[o]! * 0.3 + b.rgba[o + 1]! * 0.59 + b.rgba[o + 2]! * 0.11) * 0.35 + 255 * 0.65)
        if (masked[i]) {
            maskedCount += 1
            out.set([150, 160, 190, 255], o)
            continue
        }
        const d = Math.max(
            Math.abs(a.rgba[o]! - b.rgba[o]!),
            Math.abs(a.rgba[o + 1]! - b.rgba[o + 1]!),
            Math.abs(a.rgba[o + 2]! - b.rgba[o + 2]!),
            Math.abs(a.rgba[o + 3]! - b.rgba[o + 3]!)
        )
        if (d > threshold) {
            changed += 1
            const x = i % width
            const y = (i / width) | 0
            minX = Math.min(minX, x)
            maxX = Math.max(maxX, x)
            minY = Math.min(minY, y)
            maxY = Math.max(maxY, y)
            out.set([220, 38, 38, 255], o)
        } else {
            out.set([gray, gray, gray, 255], o)
        }
    }
    const total = width * height - maskedCount
    return {
        comparable: true as const,
        width,
        height,
        changedPixels: changed,
        comparedPixels: total,
        maskedPixels: maskedCount,
        ratio: total ? changed / total : 0,
        bbox: changed ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null,
        image: encodePng({ width, height, rgba: out }),
    }
}

export type Rect = { x: number; y: number; w: number; h: number }
