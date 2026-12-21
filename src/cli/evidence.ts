import { type Command, InvalidArgumentError, Option } from 'commander'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import {
    build,
    type BuildOptions,
    BusyError,
    check,
    initCases,
    type Io,
    prBody,
    publish,
    type PublishOptions,
    recordTest,
    status,
    type Target,
    TEST_KINDS,
    type TestRecord,
} from '../evidence/commands.js'
import { positiveInteger } from './arguments.js'
import type { CliServices } from './runtime.js'
import { packageRoot } from './tools.js'

function exitCode(raw: string): number {
    if (!/^\d+$/.test(raw) || Number(raw) > 255) {
        throw new InvalidArgumentError('0〜255 の整数を指定してください')
    }
    return Number(raw)
}

/** The bundled `flow issue dir`, run in the project with its output captured. */
async function issueDir(project: string, issue: number): Promise<string> {
    const r = spawnSync('/bin/bash', [path.join(packageRoot(), 'tools', 'issue', 'dir')], {
        cwd: project,
        encoding: 'utf8',
        env: { ...process.env, usage_number: String(issue), usage_create: '' },
    })
    if (r.error) {
        throw r.error
    }
    if (r.status !== 0) {
        throw new Error(
            `Issue #${issue} のディレクトリを取得できません（--dir で指定できます）: ${(r.stderr || '').trim()}`
        )
    }
    return r.stdout.trim().split(/\r?\n/).pop()!
}

/** `flow evidence …`: works without WORKFLOW.md in the checkout, so it does not open the workflow. */
export function registerEvidence(
    program: Command,
    make: (parent: Command, name: string) => Command,
    services: CliServices,
    setExit: (code: number) => void
): Command {
    const parent = make(program, 'evidence').helpCommand('help [command]', 'コマンドの使い方を表示')
    const io: Io = { output: services.output, warn: services.error, issueDir }
    const add = <T extends object>(
        name: string,
        description: string,
        example: string,
        run: (options: T & Target, io: Io) => Promise<number | void>
    ) =>
        make(parent, name)
            .description(description)
            .addHelpText('after', `\n例: flow evidence ${name} 3170${example}`)
            .argument('<number>', 'GitHub の Issue 番号', positiveInteger)
            .option('--dir <path>', 'Issue ディレクトリ（既定は flow issue dir で取得）')
            .action(async (number: number, options: T) => {
                try {
                    const project = path.dirname(services.paths.root)
                    const code = await run({ ...options, number, project }, io)
                    if (code) {
                        setExit(code)
                    }
                } catch (error) {
                    // Callers retry on 75 (EX_TEMPFAIL); every other failure goes to main.ts.
                    if (!(error instanceof BusyError)) {
                        throw error
                    }
                    services.error(error.message)
                    setExit(75)
                }
            })
    const withPr = (command: Command) =>
        command
            .option('--pr <number>', 'PR 番号', positiveInteger)
            .option('--repo <owner/repo>', '対象リポジトリ')
            .option('--offline', 'GitHub への問い合わせを省略（publish では --dry-run と併用）')

    add('init-cases', 'checks.tsv から cases.json に未登録の確認項目を追加', '', initCases)
    add<TestRecord>(
        'record-test',
        'テストや型チェックの結果を記録',
        ' --name 単体テスト --kind unit --command "pnpm test" --exit 0',
        recordTest
    )
        .requiredOption('--name <name>', 'テスト名')
        .addOption(new Option('--kind <kind>', '種別').choices(TEST_KINDS).default('other'))
        .requiredOption('--command <command>', '実行したコマンド')
        .option('--log <file>', '実行ログ')
        .option('--exit <code>', '終了コード', exitCode)
    withPr(add<BuildOptions>('build', 'manifest.json と検証レポートを作成', ' --pr 3180', build)).option(
        '--head <sha>',
        'PR 先頭のコミット SHA'
    )
    add('check', '検証記録とレポートの整合性、機密情報を確認', '', check)
    withPr(add<PublishOptions>('publish', 'GitHub PR Artifacts にレポートを掲載', ' --dry-run', publish)).option(
        '--dry-run',
        '掲載せず計画を表示'
    )
    add<{ bodyFile: string; out?: string }>(
        'pr-body',
        'PR 本文のエビデンス管理範囲を更新',
        ' --body-file pr-body.md',
        prBody
    )
        .requiredOption('--body-file <file>', 'PR 本文')
        .option('--out <file>', '出力先（省略時は本文を上書き）')
    add('status', '設定、検証の判定、掲載状況を表示', '', status)

    const names = parent.commands.map((child) => child.name()).join('|')
    parent.action(() => parent.error(`引数が足りません: <${names}>`, { code: 'commander.missingArgument' }))
    return parent
}
