---
name: flow-evidence
description: flowのverify・finish stepで、検証結果（evidence/before・afterのchecks.tsv・run.json・画像・動画）から manifest.json と3種類のレポート（verification-report・visual-diff・operation-evidence）を作り、GitHub PR Artifactsへの掲載とPR本文の概要の更新を行う。「エビデンスを作って」「検証レポートを作って」「PR Artifactsに載せて」「Artifactsを更新して」「掲載に失敗した」と頼まれたとき、flow-verify・flow-finishから呼ばれたときに使う。再現（flow-repro）や、動作確認そのもの（flow-verify）には使わない。
---

# 検証結果のレポート作成と PR Artifacts への掲載

検証結果から、同じ入力なら同じ出力になるコマンド（`flow evidence`）でレポートを作り、GitHub の PR Artifacts に載せる。**HTML を AI が書かない**。この step で AI が行うのは、判断材料（`cases.json`）を書くこと、スクリプトの出力を読んで確かめること、異常時の対応を決めることだけ。

PR Artifacts（Pull Request Artifacts）は GitHub Actions の Artifacts（`actions/upload-artifact`）とは別の機能。PR に Markdown・HTML の文書を載せる。公開プレビュー中で、`gh` の拡張 `github/gh-pr-artifact` で操作する。

flow から届いた step の指示（`.flow/WORKFLOW.md` のプロンプト）を、このスキルより優先する。

## 掲載方式（`evidence.mode`）

`.flow/WORKFLOW.md` の `evidence:` で決まる。無ければ `legacy`（従来どおり。このスキルのコマンドは `build` と `check` 以外、何もしない）。

| mode        | PR 本文                                               | PR Artifacts                             |
| ----------- | ----------------------------------------------------- | ---------------------------------------- |
| `legacy`    | 従来の「動作確認結果」と画像・動画（flow-finish）     | 載せない                                 |
| `both`      | 従来の内容 ＋ 管理範囲の概要とリンク                  | 載せる                                   |
| `artifacts` | 管理範囲の概要とリンクだけ（詳細は Artifacts に集約） | 載せる。載せられないときは従来の形に戻す |

`flow evidence status <Issue番号>` で、今の mode・判定・掲載の状態を確かめる。

## コマンド

`flow evidence <コマンド> <Issue番号>`。Issue ディレクトリは `flow issue dir` で引く（`--dir` でも指定できる）。

| コマンド      | 内容                                                                              | 外部への変更         |
| ------------- | --------------------------------------------------------------------------------- | -------------------- |
| `init-cases`  | `checks.tsv` から `evidence/cases.json` の雛形を作る（既にある項目は触らない）    | なし                 |
| `record-test` | 単体テスト・型チェックの結果を `evidence/tests.json` に記録する                   | なし                 |
| `build`       | `manifest.json`・差分画像・レポートを作る。`--pr <番号>` で PR の SHA を読む      | なし                 |
| `check`       | 整合性・機密・外部参照・添付の上限を確かめる                                      | なし                 |
| `publish`     | PR Artifacts に載せる。`--dry-run` で、事前確認と実行予定のコマンドだけ表示する   | **公開**             |
| `pr-body`     | PR 本文の管理範囲（`<!-- flow-evidence:start -->` から `end` まで）だけを作り直す | なし（ファイルのみ） |

## 手順

1. **判断材料を書く**：`init-cases` で `evidence/cases.json` の雛形を作り、確認項目ごとに次を埋める。分からない項目は空のままにする（レポートに「未取得」と出る。推測で書かない）。
   - `title`・`category`（`aggregate`・`master`・`visibility`・`csv`・`history`・`db` など）・`preconditions`・`steps`・`expectedBasis`（期待値の根拠。Issue・要件定義書のシート名とセル）
   - 画面の比較をするもの：`screen`（撮った画面）・`change`（変更内容）・`lookAt`（確認してほしい箇所）・`expectedChange`（`true`＝期待する変更、`false`＝変更が無いことを期待）
   - `masks`：現在時刻など検証対象外の領域（`{x,y,w,h,reason}`）。**検証対象の差分はマスクしない**
   - `dependsOn`：前提にする確認項目の ID。前提が成り立たないと実施できない確認項目に付ける。無関係なら `[]`
   - `testData`（前提データ）・`unverified`（未確認事項とその理由）
2. **テストを記録する**：verify で実行したコマンドのログから `record-test --name 単体テスト --kind unit --command "…" --log <ファイル> --exit <終了コード>`。型チェックは `--kind typecheck`。ログから件数を読めなければ「未取得」と記録される（件数を自分で書かない）。
3. **作る**：`build --pr <PR番号>`。出力の `error`・`warn`・`note`・`stage=` を読む。
4. **確かめる**：`check`。`problem` が出たら原因を直して `build` からやり直す（下の「異常時」）。
5. **掲載の予行**（verify）：`publish --dry-run`。事前確認（拡張・認証・権限・PR・SHA・プレビュー）がすべて通り、実行予定のコマンドが正しいことを確かめる。**verify では実際に載せない**。
6. **掲載**（finish の B。`pr_body` の承認の後だけ）：`publish` → `pr-body` → `gh pr edit`。

## 判定のルール

| 状態           | 意味                                         | checks.tsv の結果の列 |
| -------------- | -------------------------------------------- | --------------------- |
| `passed`       | 期待値と一致した                             | `OK`                  |
| `failed`       | 期待値と一致しなかった                       | `NG`                  |
| `skipped`      | 実施していない（理由が必須）                 | `SKIP`                |
| `blocked`      | 前提を満たせず実施できなかった（理由が必須） | `BLOCKED`             |
| `inconclusive` | 実行したが判定できなかった（理由が必須）     | `INCONCLUSIVE`        |

- 判定は**修正後（after）の結果**で決まる。修正前（before）の `NG` は「不具合を再現した」ことを表し、失敗ではない
- 修正前に `OK`（再現しなかった）の確認項目は、レポートに「再現しなかった」と出る。再現が目的の確認項目なら、flow-repro の結果が `ng`（再現せず）のはず。食い違っていないか確かめる
- ラベルに「（前提）」を含む確認項目が失敗・実施不可のとき、それより後ろの確認項目（`dependsOn` がある場合はその項目）は `blocked` になる
- 画像の差分は見た目の確認用。**判定に使わない**。差分があることだけで成功にしない
- 実測値が取れていない（`checks.tsv` の実測値の列が空）ときは「未取得」。推測で補わない
- エラーが出たことだけを理由に「再現成功」にしない。期待値と照らして決める
- 期待値（ラベル・期待値の列）を修正後の結果に合わせて変えない。修正前後でラベルが違うと `label-mismatch` のエラーになる
- スクリーンショットだけで、保存結果を確認済みにしない。DB の値（`check_sql`）・CSV・操作履歴など、保存先で確かめる
- 失敗したエビデンスを消さない。再実行の前の結果は `evidence/archive/` に残る

### flow の段階との対応

`build` の最後の `stage=` は**推奨**。段階を変えるのは flow-verify。

| `stage=` | 条件                                                                 | flow-verify の操作                                   |
| -------- | -------------------------------------------------------------------- | ---------------------------------------------------- |
| 検証済   | 失敗・実施不可・判定不能が 0 件、テストの失敗なし、記録の不整合なし  | `flow issue mark <番号> 検証済`、`result: ok`        |
| 検証NG   | 失敗が 1 件以上、またはテストが失敗                                  | `flow issue mark <番号> 検証NG`、`result: ng`        |
| 要確認   | 実施不可・判定不能・記録のエラー（SHA の欠落、前後で環境が違うなど） | 段階を変えず `result: blocked`、`needs` に理由を書く |

未実施（`skipped`）は理由つきで「未確認事項」に載る。未実施が残っていても、理由が書かれていて Issue の受け入れ条件に関わらなければ検証済にできる（PR #4161 の「未確認」と同じ扱い）。受け入れ条件に関わる項目が未実施なら、検証済にせず `blocked` で人に聞く。

## 成果物（Issue ディレクトリの `evidence/`）

```
evidence/
├── before/ after/        checks.tsv・run.json・NN-<画面>.png・repro*.webm
├── archive/<phase>-<日時>-<SHA7>/   再実行の前の結果（消さない）
├── cases.json            確認項目の判断材料（AI が書く）
├── tests.json            テスト・型チェックの結果（record-test が書く）
├── diff/                 ピクセル差分の画像
├── manifest.json         検証結果（build が作る。判定はここだけで決まる）
├── reports/              verification-report.html・visual-diff.html・operation-evidence.md・attachments/
├── publish-result.json   掲載の結果（検証の成否とは別）
└── publish-plan.json     dry-run の計画
```

Issue ごとのディレクトリ（`flow issue dir`）の中だけに書くので、複数の worktree で別の Issue を同時に検証しても混ざらない。同じ Issue を同時に処理するときは、後から始めた方が終了コード 75 で止まる。

## 異常時の対応

| 出力・状態                                | 意味と対応                                                                                                                                    |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `error` `label-mismatch`                  | 修正前後で確認項目・期待値が違う。`repro.sh` を直した理由を確かめ、`repro.md` に書く。期待値を結果に合わせて変えない                          |
| `error` `same-sha`                        | 修正前後が同じコミット。修正前の結果が修正後のコードで撮られている。flow-repro からやり直す                                                   |
| `error` `env-mismatch`                    | viewport・ブラウザ・locale・timezone が前後で違う。画像を比べられない。同じ設定で撮り直す                                                     |
| `warn` `no-run`                           | `run.json` が無い（古い `pw:repro` で撮った）。SHA・環境が不明。再実行するか、「未確認」として理由を書く                                      |
| `warn` `head-moved`                       | 検証した SHA が PR の先頭と違う。再検証する                                                                                                   |
| `security-blocked` / `check` の機密       | 機密の疑い。画像・ログを確かめ、原因を除いて撮り直す。**掲載しない**                                                                          |
| `publish` が `head_moved`                 | 検証後に PR へ push があった。古い結果は掲載されない。flow-verify からやり直す                                                                |
| `publish` が `extension_missing`          | `gh extension install github/gh-pr-artifact`（人がインストールする）                                                                          |
| `publish` が `auth_error` `no_permission` | `gh auth status`・トークンの権限を人が確かめる                                                                                                |
| `publish` が `preview_unavailable`        | 実行する人の GitHub で Feature preview の「Pull Request Artifacts」が無効、または拡張が古い。`gh extension upgrade github/gh-pr-artifact`     |
| `publish` が `failed` `partial`           | 一部が載らなかった。`publish-result.json` の `artifacts` を読み、**`publish` だけをもう一度**実行する（同名は更新される）。検証はやり直さない |
| いずれの掲載の失敗でも                    | PR 本文は従来の形に戻る（`evidence.fallback`）。`pr-body` を実行すると、その旨が管理範囲に書かれる。検証の結果は変わらない                    |

掲載に失敗しても、検証の判定（`manifest.json`）は変えない。人に伝えるのは「検証は〇〇、掲載は△△」の 2 つ。

## 機密情報

- 掲載する前に、テキスト（レポート・Markdown）の機密を自動でマスクし、残りを検査する（JWT・認証ヘッダー・Cookie・トークン・接続文字列・環境変数の機密値・storageState・開発サーバーの URL・`secret_files` の値）
- **画像は検査できない**。ログイン画面・認証情報の画面・実在の従業員の個人情報が写っていないかを、撮った画像を開いて確かめる。テストデータだけを使う
- 添付できるのは画像（png・jpg・gif・webp）と動画（mp4・mov・webm）だけ。`state.json`・HAR・trace・storageState は載らない

## PR Artifacts を見るには

- 公開プレビュー。**見る人もそれぞれ** GitHub の右上のアイコン → Feature preview → 「Pull Request Artifacts」を有効にする（ログアウト中は見えない）
- HTML は最初にソースで開く。目のアイコンでプレビューに切り替える
- URL は `https://github.com/<owner>/<repo>/pull/<PR>/artifacts/<番号>`（番号は `publish-result.json` の `artifacts[].url`）

## flow に任せること（この step ではしない）

- 段階の変更（flow-verify が `flow issue mark` で行う）、PR 本文の更新・Artifacts の掲載（承認の後の flow-finish だけ）、コミット・push、`flow/state.json` の変更
- 他のユーザーが作った Artifact の変更・削除（`publish` は同名でも他人のものを触らない）
