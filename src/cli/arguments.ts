import { InvalidArgumentError } from 'commander'

export function positiveInteger(raw: string): number {
    const value = Number(raw)
    if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(value)) {
        throw new InvalidArgumentError('正の整数を指定してください')
    }
    return value
}
