# エビデンスの掲載（GitHub PR Artifacts）

verify の結果から、検証レポートを作り、GitHub の **PR Artifacts** に載せる仕組みです。GitHub Actions の Artifacts（`actions/upload-artifact`）とは別の機能です。

| 項目             | 内容                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 何をするか       | `checks.tsv`・`run.json`・画像・動画から、`manifest.json` と 3 種類のレポートを作り、PR Artifacts に載せ、PR 本文に概要とリンクを書く |
| 変えないこと     | playwright-cli の利用、`repro.sh` を修正前後で使い回すこと、段階の遷移、承認（`pr_body` など）。対象アプリのコードは変えない          |
| 担当するコマンド | `flow evidence`                                                                                                                       |
| 担当するスキル   | `flow-evidence`（新規）、`flow-repro`・`flow-verify`・`flow-finish`（追記）                                                           |
| 設定             | `.flow/WORKFLOW.md` の `evidence:`。省略すると `legacy`（従来どおり）                                                                 |

## 掲載方式

| mode        | PR 本文                              | PR Artifacts                             | 向いている場面                           |
| ----------- | ------------------------------------ | ---------------------------------------- | ---------------------------------------- |
| `legacy`    | 従来の「動作確認結果」と画像・動画   | 載せない                                 | 既存の運用を変えないプロジェクト（既定） |
| `both`      | 従来の内容 ＋ 管理範囲の概要とリンク | 載せる                                   | 移行の期間。金星はここから始める         |
| `artifacts` | 管理範囲の概要とリンクだけ           | 載せる。載せられないときは従来の形に戻す | 移行が済んだプロジェクト                 |

```yaml
evidence:
  mode: both # legacy | both | artifacts
  fallback: legacy # 掲載できないとき、PR 本文に載せる形（legacy | both）
  secret_files: [.dev/auth.local.md] # 値をレポートの機密検査に使うファイル
  # 以下は省略できる
  artifacts: [verification-report, visual-diff, operation-evidence]
  html_budget_bytes: 6291456 # HTML 1 枚の大きさの上限（埋め込む画像の予算）。GitHub が公表した上限ではなく、flow の安全側の値（未確認）
  max_image_bytes: 10485760 # 画像 1 枚（公式の上限）
  max_video_bytes: 104857600 # 動画 1 本（公式の上限。プランによりこれより小さいことがある）
  max_attachments: 50 # 1 回の掲載で添付できる数（公式の上限）
  diff_threshold: 16 # 差分と見なす色の差（0〜255。判定には使わない）
  publish_retries: 3 # 一時的な失敗の再試行の回数
```

- `FLOW_EVIDENCE_MODE=legacy` を環境変数に付けると、設定を変えずに一時的に切り替えられる
- 古い flow（`dist`）は `evidence:` を読み飛ばすので、設定を先に足しても動く

## 3 つの成果物

| 名前                  | 形式     | 内容                                                                                                                                                                                                                 |
| --------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verification-report` | HTML     | 検証の全体。Issue・PR・SHA・環境・前提データ・確認項目の表（修正前後の実測値・期待値・判定・理由）・未確認事項・テスト・型チェック・画像。絞り込み・検索・変更値の強調・手順の開閉・画像の拡大・確認項目へのジャンプ |
| `visual-diff`         | HTML     | 修正前後の画面の比較。並列・スライダー・切り替え・ピクセル差分・変更箇所の枠・拡大・全画面・確認項目の切り替え。画像ごとに画面・操作・変更内容・見てほしい箇所・期待する変更か                                       |
| `operation-evidence`  | Markdown | ドラッグ&ドロップ・編集・公開・ダイアログ・非同期処理など、操作の記録。動画か連続した画像を添付する。動画が無いときは理由を書く                                                                                      |

- 画面に変化が無い PR（CSV・集計だけなど）は `visual-diff` と `operation-evidence` を作らない
- HTML は外部の CDN・API を使わず、CSS・JS・画像を 1 ファイルに埋め込む。JS が動かなくても、表・画像・値は読める（比較は縦に並ぶ）
- すべての外部の文字列（Issue のタイトル・実測値・手順など）は HTML をエスケープする

## 判定

5 つの状態：`passed`（成功）・`failed`（失敗）・`skipped`（未実施）・`blocked`（実施不可）・`inconclusive`（判定不能）。

| ルール                                                                 | 理由                                       |
| ---------------------------------------------------------------------- | ------------------------------------------ |
| 判定は修正後の結果で決める。修正前の `NG` は「再現した」               | 修正前の失敗は不具合の証拠で、失敗ではない |
| 画像に差分があることだけで成功にしない                                 | 差分は見た目の確認用。期待値との一致が判定 |
| 実測値が取れていなければ「未取得」と書く                               | 推測で補わない                             |
| 修正前後でラベル・期待値が違えばエラー（`label-mismatch`）             | 期待値を結果に合わせて変えることを防ぐ     |
| 前提の確認項目（ラベルに「（前提）」）が失敗すると、後続は実施不可     | 前提が崩れた状態の結果を成功・失敗にしない |
| 実施不可・判定不能・未実施は理由が必須                                 | 理由が無いと判断できない                   |
| 失敗したエビデンスを消さない（再実行の前の結果は `evidence/archive/`） | 失敗の経緯を残す                           |
| スクリーンショットだけで保存結果を確認済みにしない                     | DB（`check_sql`）・CSV・操作履歴で確かめる |

`build` が `stage=` で推奨の段階を示す（検証済／検証NG／要確認）。段階を変えるのは、これまでどおり flow-verify。

## ディレクトリ

```
<Issue ディレクトリ>/evidence/
├── before/ after/        checks.tsv・run.json・NN-<画面>.png・repro*.webm
├── archive/<phase>-<日時>-<SHA7>/   再実行の前の結果
├── cases.json            確認項目の判断材料（根拠・手順・確認してほしい箇所）
├── tests.json            テスト・型チェックの結果
├── diff/                 ピクセル差分の画像
├── manifest.json         検証結果（判定はここだけで決まる）
├── reports/              verification-report.html・visual-diff.html・operation-evidence.md・attachments.json・attachments/
├── publish-result.json   掲載の結果（検証の成否とは別）
└── publish-plan.json     --dry-run の計画
```

Issue ごとのディレクトリ（`flow issue dir`）の中だけに書きます。複数の worktree で別の Issue を同時に検証しても混ざりません。同じ Issue を同時に処理すると、後から始めた方が終了コード 75 で止まります。

### `checks.tsv` の列

従来の 3 列（`OK|NG`・ラベル・期待値）のまま読めます（ID は順番の `C01` …）。新しい形は 8 列です。

| 列  | 内容                                                 |
| --- | ---------------------------------------------------- |
| 1   | `OK` `NG` `SKIP` `BLOCKED` `INCONCLUSIVE`            |
| 2   | ラベル（確認項目の名前。修正前後で同じにする）       |
| 3   | 期待値                                               |
| 4   | 確認項目の ID（`C01` …。`case_id C07` で固定できる） |
| 5   | 実測値（読めた値だけ。無ければ空）                   |
| 6   | 画面のスクリーンショットのファイル名（拡張子なし）   |
| 7   | 手順の名前                                           |
| 8   | 理由（`SKIP` `BLOCKED` `INCONCLUSIVE` は必須）       |

### `run.json`（`mise pw:repro` が書く）

phase・Issue・session・SHA・ブランチ・開始と終了の時刻・終了コード・スクリプトの SHA-256・viewport・deviceScaleFactor・ブラウザ・locale・timezone。修正前後で環境が違うと、画像を比べず `env-mismatch` のエラーにします。

## コマンド

対象を指定するときは `flow --project <path> evidence build 123` のように書きます。worktree に `.flow/WORKFLOW.md` がない場合は、メインのチェックアウトを探します。

| コマンド                                                                                                                | 内容                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `flow evidence init-cases <Issue>`                                                                                      | `cases.json` の雛形を作る（既にある項目は触らない）                                               |
| `flow evidence record-test <Issue> --name … --kind unit\|typecheck\|other --command … --log <ファイル> --exit <コード>` | テスト・型チェックの結果を記録する。件数はログから読む（読めなければ「未取得」）                  |
| `flow evidence build <Issue> [--pr N] [--repo owner/repo]`                                                              | `manifest.json`・差分・レポートを作る。機密を検出すると終了コード 3                               |
| `flow evidence check <Issue>`                                                                                           | 整合性・機密・外部参照・添付の上限の検査                                                          |
| `flow evidence publish <Issue> [--dry-run]`                                                                             | PR Artifacts に載せる。`--dry-run` は読み取りだけの事前確認と、実行予定のコマンドの表示           |
| `flow evidence pr-body <Issue> --body-file <ファイル>`                                                                  | PR 本文の管理範囲だけを作り直す。リンクは、SHA・リポジトリ・PR が今の検証結果と同じ掲載だけを使う |
| `flow evidence status <Issue>`                                                                                          | mode・判定・掲載の状態                                                                            |

`--offline` は GitHub に問い合わせない（`build` で PR の SHA を読まない）。Issue のディレクトリは `--dir` か `FLOW_ISSUE_DIR`、無ければ `flow issue dir` で引きます。

## 掲載（`publish`）

事前に読み取りだけで次を確かめ、通らなければ**載せずに**理由を `publish-result.json` に書きます。

| 状態 `status`         | 意味                                                      | 直し方                                                                     |
| --------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------- |
| `published`           | 載せた                                                    | -                                                                          |
| `dry-run`             | 予行。何も載せていない                                    | -                                                                          |
| `skipped`             | mode が `legacy`                                          | -                                                                          |
| `extension_missing`   | `gh pr-artifact` が無い                                   | `gh extension install github/gh-pr-artifact`（人が入れる）                 |
| `auth_error`          | `gh` の認証が通らない                                     | `gh auth login`                                                            |
| `no_permission`       | リポジトリへの書き込み権限が無い                          | 権限を確かめる                                                             |
| `pr_mismatch`         | PR が閉じている・ブランチが検証した PR と違う             | PR 番号・ブランチを確かめる                                                |
| `head_moved`          | 検証した SHA が PR の先頭と違う（検証後に push があった） | 再検証する。古い結果は載せない。違いがテストのファイルだけなら載せる（下） |
| `preview_unavailable` | Feature preview が無効、または拡張が古い                  | `gh extension upgrade github/gh-pr-artifact`、Feature preview を有効にする |
| `security_blocked`    | レポートに機密の疑い                                      | 原因を除いて撮り直す                                                       |
| `no_reports`          | 載せるレポートが無い                                      | `build` を実行する                                                         |
| `too_large`           | HTML が上限を超える                                       | `html_budget_bytes` と画像を見直す                                         |
| `partial` `failed`    | 一部または全部が載らなかった                              | `publish` だけをもう一度実行する（同名は更新される。検証はやり直さない）   |

- 同じ名前で載せ直すと**新しい版として更新**される（重複しない）。他のユーザーの同名の Artifact は触らない
- 載せるときは `--commit <PR の先頭の SHA（完全な 40 文字）>` を付ける
- 検証後の変更がテストのファイル（`*.test.ts`・`*.spec.ts` など。拡張子は js / ts / jsx / tsx とその cjs / mjs / cts / mts）だけのときは、再検証しなくても載せる。1 つでもほかのファイルが変わっていれば `head_moved` で止める。レポートと PR 本文には、検証したコミットと PR の先頭の両方を書く（push の後に `build` を実行し直す）
- 一時的な失敗（タイムアウト・レート制限・5xx）だけ再試行する。恒久的な失敗は 1 回で止める
- 保存はできたが添付に失敗したとき（`gh` の終了コードは非 0）は `saved_attach_failed`。成功にはしない
- **検証の成否と掲載の成否は別**。掲載に失敗しても `manifest.json` の判定は変わらない
- `mode` が `both` / `artifacts` で掲載に失敗したら、`evidence.fallback` に従って従来の形で本文に載せる（その旨を管理範囲に書く）

### PR Artifacts を見る人

- 公開プレビュー（2026-12-15 発表。github.com のみ）。**見る人それぞれ**が GitHub の右上のアイコン → Feature preview → 「Pull Request Artifacts」を有効にする
- URL は `https://github.com/<owner>/<repo>/pull/<PR>/artifacts/<番号>`。HTML はソースを開き、目のアイコンでプレビューに切り替える
- プレビューは GitHub の sandbox で動く（外部通信は遮断）。flow のレポートは、外部通信・localStorage を使わない

## PR 本文の管理範囲

```
<!-- flow-evidence:start -->
## 動作確認結果（PR Artifacts の概要）
…集計・検証コミット・確認内容・Artifacts のリンク・未確認事項…
<!-- flow-evidence:end -->
```

- この範囲だけを作り直す。元の説明・`Fixes #…`・`<!-- START COPILOT CODING AGENT SUFFIX -->` 以降・手で足した内容は残る
- 管理範囲が無いときは Copilot の suffix の直前に、suffix も無ければ末尾に足す。何度実行しても重複しない
- マーカーが片方だけ・重複しているときは、本文を変えずにエラーにする
- アイコン（✅ など）は使わない

## 機密情報

| 対象               | 扱い                                                                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| レポート・Markdown | JWT・Authorization・Cookie・GitHub トークン・API キー・接続文字列・環境変数の機密値・storageState・開発サーバーの URL・`secret_files` の値を自動でマスクし、残りを検査する。残っていたら掲載しない |
| 画像               | 自動では検査できない。ログイン画面・認証情報・実在の個人情報が写っていないか、撮った画像を開いて確かめる。テストデータだけを使う                                                                   |
| 添付               | 画像（png・jpg・gif・webp）と動画（mp4・mov・webm）だけ。`state.json`・HAR・trace・storageState は載らない                                                                                         |

## 再検証・失敗からの復旧・移行

| 場面                                    | やること                                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 修正が追加された（PR に push があった） | flow-verify をやり直す（`flow rewind <番号> verify --reason "<理由>"`）。`publish` は新しい SHA の版として同名の Artifact を更新する |
| 掲載だけ失敗した                        | `flow evidence publish <Issue>` だけをもう一度。`publish-result.json` に原因がある                                                   |
| 検証に失敗した                          | レポートは作られる（失敗が赤で出る）。失敗したエビデンスは消えない                                                                   |
| 既存プロジェクトを移す                  | 1. `evidence.mode: both` を足す 2. 数件の PR で並べて確かめる 3. 問題なければ `artifacts` にする。戻すときは `legacy`                |
| 既存の `checks.tsv`（3 列）             | そのまま読める。ID は順番になるので、確認の順番を変えたら修正前後を撮り直す                                                          |

## サンプル

`docs/evidence-samples/` にダミーデータ（実際の検証結果ではない）のサンプルがあります。ブラウザで `reports/*.html` を開いてください。

| サンプル              | 内容                                                                 |
| --------------------- | -------------------------------------------------------------------- |
| `order-totals`        | 注文の集計値が変わった（送料・合計）。修正前後の差分の画像           |
| `product-field-added` | 商品の編集画面に項目が増えた                                         |
| `button-visibility`   | ボタンの表示条件が変わった。未実施の確認項目と、画像のサイズが違う例 |
| `failed-verification` | 失敗・実施不可・判定不能・テストの失敗を含む例                       |

作り直すには `node --import ./scripts/docs/source-loader.mjs scripts/evidence-samples.ts docs/evidence-samples` の後に `pnpm exec vp fmt docs/evidence-samples` を実行します。

## 確認できていないこと

- GitHub の PR Artifacts の本物の sandbox での表示・動作。ローカルでは sandbox を模した環境（innerHTML で挿入）で確かめた
- 実際の `gh pr-artifact publish` の実行。テストは `gh` を差し替えて行った
- 添付ファイルの相対パス（`./attachments/…`）が、本物のアップロードで対応づくか
- HTML の大きさの上限（公式の数値は見つかっていない。`html_budget_bytes` は仮の値）
- 細かい権限のトークン（fine-grained PAT）・OAuth トークンでの動作
