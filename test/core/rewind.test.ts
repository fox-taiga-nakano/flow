import { promises as fs } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { harness, starts } from '../helpers.js'

const dirs: string[] = []
afterEach(async () => {
    for (const dir of dirs.splice(0)) {
        await fs.rm(dir, { recursive: true, force: true })
    }
})
async function setup(options: Parameters<typeof harness>[0] = {}) {
    const h = await harness(options)
    dirs.push(h.dir)
    return h
}
/** Runs refine to completion and approves issue_push, so repro and refine are both completed. */
async function afterRefine() {
    const h = await setup({ stage: '再現済' })
    await h.o.tick()
    vi.mocked(h.a.runner.status).mockResolvedValue('idle')
    await h.result(1)
    await h.file(1, 'issue.md')
    await h.o.tick()
    expect((await h.o.states.read(1))?.gate?.name).toBe('issue_push')
    await h.o.control(1, 'approve')
    return h
}

describe('flow rewind', () => {
    it('returns a finished Issue to repro and runs repro and refine again', async () => {
        const h = await afterRefine()
        expect((await h.o.states.read(1))?.completed).toEqual(expect.arrayContaining(['refine']))
        vi.mocked(h.a.runner.start).mockClear()
        expect(await h.o.rewind(1, 'repro', '対象の画面が増えた')).toBe('未着手')
        expect(h.stages.get(1)).toBe('未着手')
        const s = await h.o.states.read(1)
        expect(s).toMatchObject({ step: 'repro', status: 'idle', attempt: 0, gate: null, approvals: [] })
        expect(s?.completed).not.toContain('repro')
        expect(s?.completed).not.toContain('refine')
        expect(s?.history.at(-1)).toMatchObject({ step: 'repro', result: 'rewind', reason: '対象の画面が増えた' })
        await h.o.tick()
        expect(starts(h.a).map(([spec]) => spec.name)).toEqual(['flow-repro-1'])
    })
    it('brings a rejected Issue back to the step', async () => {
        const h = await afterRefine()
        await h.o.control(1, 'reject', { reason: '手で進める' })
        expect(h.stages.get(1)).toBe('対象外')
        await h.o.rewind(1, 'repro')
        expect(h.stages.get(1)).toBe('未着手')
        expect((await h.o.states.read(1))?.rejectedFromStage).toBeUndefined()
        await h.o.tick()
        expect((await h.o.states.read(1))?.status).toBe('running')
    })
    it('refuses while a step runs, and unknown or PR-triggered steps', async () => {
        const h = await setup()
        await h.o.tick()
        expect((await h.o.states.read(1))?.status).toBe('running')
        await expect(h.o.rewind(1, 'repro')).rejects.toThrow('step の実行中は戻せません')
        await expect(h.o.rewind(1, 'nope')).rejects.toThrow('step がありません')
        await expect(h.o.rewind(1, 'complete')).rejects.toThrow('段階で始まる step ではない')
    })
})
