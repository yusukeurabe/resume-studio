# 書類データ（JSON）の形式

アプリの「バックアップ」で書き出し、「読み込み」で追加するファイルの形式です。
完全な見本は [`examples/sample.json`](../examples/sample.json) にあります。見本を写して値を書き換えるのが確実です。

1件でも形式の誤りがあると、ファイル全体の読み込みが中止されます。以下の項目は、「省略可」と書いたもの以外すべて必須です。値がないときは空文字 `""` を入れます。

## 全体

| 項目 | 値 |
|---|---|
| `format` | `"resume-studio"` 固定 |
| `version` | 数値の `1` 固定 |
| `roles` | 職種の配列。1職種に履歴書と職務経歴書が1つずつ入る |

## 職種（`roles[]`）

| 項目 | 値 |
|---|---|
| `id` | 空でない文字列 |
| `name` | 職種名。空欄不可。PDFのファイル名にも使われる |
| `updatedAt` | 日時の文字列。例 `2026-01-01T00:00:00.000Z` |
| `profile` | `name` `kana` `birthday` `address` `addressKana` `phone` `email`（すべて文字列）と `photo` |
| `resume` / `career` | 履歴書 / 職務経歴書 |

- `id` は、職種・ブロック・行・小見出しのすべてを通して、ファイル内で重複させない。
- `birthday` は `YYYY-MM-DD`。書類には「1995年4月1日」の形で表示される。
- `photo` は `null` にする。写真はアプリの画面から追加する。
- `kana` と `name` は、姓と名の間に空白を1つ入れると位置がそろう。

## 書類（`resume` / `career`）

| 項目 | 値 |
|---|---|
| `title` | 書類の題名 |
| `date` | 作成日 `YYYY-MM-DD`。書類には「2026年1月1日」の形で表示される |
| `style` | `fontSize` 9〜14、`lineHeight` 1.2〜2、`margin` 10〜25（すべて数値）。標準は 10.5 / 1.5 / 15 |
| `hiddenFields` | 隠す項目名の配列。`title` `date` `name` `kana` `birthday` `address` `addressKana` `phone` `email` `photo`。なければ `[]` |
| `blocks` | ブロックの配列。並び順がそのまま書類の順序になる |

## ブロック（`blocks[]`）

共通項目: `id`、`kind`、`heading`（見出し）、`visible`（表示するか）、`breakBefore`（直前で改ページするか）。

| `kind` | 追加の項目 | 用途 |
|---|---|---|
| `text` | `body` | 文章 |
| `rows` | `rows[]`: `id` `date` `body` | 学歴・職歴、資格 |
| `company` | `company` `period` `position`、`fields[]`: `id` `label` `body` `visible`、省略可: `companyOverview` `companyOverviewVisible` | 会社ごとの職務経歴 |

- 本文はプレーンテキスト。改行は `\n`。MarkdownやHTMLは記号のまま表示される。
- 履歴書の `rows` の `date` は `2018年4月` の形にすると、年と月の欄に分かれる。
- 履歴書の `rows` で `date` を空にし、`body` を `学歴` か `職歴` だけにすると中央寄せ、`以上` だけにすると右寄せになる。
- 会社が複数あるときは `company` ブロックを会社の数だけ並べる。見出しは最初の1社だけに入れ、残りは `""` にすると重複しない。
- 職務経歴書の見出しが `経験・スキル` の `text` は、空行で項目を区切ると、各項目の1行目が項目名として表示される。

## 検査

Node.jsがある環境では、アプリと同じ規則で検査できます（写真の画像としての検査を除く）。

```bash
node tools/check-json.cjs <JSONファイル>
```
