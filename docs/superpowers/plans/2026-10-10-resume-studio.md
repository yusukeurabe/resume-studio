# Resume Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 今のMacで、職種別に履歴書・職務経歴書の最新版を編集・保存し、自由な見出しと書式でPDF出力できる個人用ツールを作る。

**Architecture:** バックエンドのない静的アプリ。フォームから更新する文書データ、IndexedDBへの保存、印刷用の文書構造、画面寸法に基づくページ分割を分離する。入力を正本とし、ページの配置結果は保存データに含めず、試用後にページ分割の方針を変更できるようにする。

**Tech Stack:** HTML、CSS、JavaScript、IndexedDB、MacのChrome、Node.js標準の`node:test`。ランタイム依存パッケージなし。ブラウザでは通常の`defer`スクリプトを順番に読み込み、`file:`で制限されるES Modulesや`fetch()`によるローカルファイル取得を使わない。

**Spec:** [承認済み仕様書](../specs/2026-10-10-resume-studio-design.md)

## Global Constraints

- 今のMacで、履歴書・職務経歴書を作成し、PDFとして保存する。
- 職種ごとに最新版を保存し、変更履歴や過去版の復元機能は作らない。
- 本文や見出しに、テンプレート都合の厳しい文字数制限を設けない。
- 見出しの先頭に装飾記号を挿入しない。ユーザーが入力した記号はそのまま表示する。
- 本文はプレーンテキストと改行を扱う。HTMLやMarkdownとして解釈しない。
- 初期値はA4縦・余白15mm・本文10.5pt・行間1.5。書式を初期値に戻せる。
- 調整範囲は文字サイズ9〜14pt、行間1.2〜2.0、余白10〜25mm。
- 初期版はブラウザの印刷画面から「PDFに保存」を選択する方式。
- 本文・写真・設定はMacの利用ブラウザ内に保存する。外部APIや解析サービスへ送らない。
- 最初の対応対象はMacのChrome。ローカルのHTMLファイルを開く運用を第一候補にする。
- 開発サーバーの無断起動、重いローカルビルドの繰り返し、並列サブエージェント起動は行わない。
- Gitへのコミット・push・PR作成は明示的な依頼がある場合のみ行う。
- 長文の自動ページ追加は試用用の初期動作であり、試用後に見直す。代替動作の追加は今回行わない。
- 作業開始時点では新規フォルダに仕様書だけがあり、Gitリポジトリではない。Git初期化・コミットをタスクの暗黙の完了条件にしない。

## Review Focus

1. 日本語IME変換中の自動保存・再描画で、変換候補や選択範囲を失わないこと。Task 3の実ブラウザチェックに含める。
2. 入力直後の職種切り替え・印刷・バックアップでも最新の入力を使い、保存の完了順序が逆転しても古い内容に戻らないこと。Task 2の遅延保存テストとTask 5のチェックに含める。
3. 1ページを超える単一セル、絵文字や結合文字を含む日本語、改行のないURLで文字が欠落・重複せず、ページ分割が停止すること。Task 4の純粋処理テストと描画チェックに含める。
4. バックアップの型違い・重複ID・画像データ偽装・同名職種を扱い、既存書類の変更や外部画像読み込みを起こさないこと。Task 1とTask 5の検証に含める。
5. `file:`の保存制限・保存領域不足・2タブ目・印刷キャンセルを、保存成功やPDF保存完了と誤表示しないこと。Task 2とTask 6の実機検証に含める。

## ファイル構成

すべての相対パスの基点は`/Users/yusukeurabe/Projects/dev-apps/resume-studio/`。

| ファイル | 責務 |
|---|---|
| `index.html` | エントリ、一覧・入力・プレビュー・ダイアログの枠、ローカルスクリプトの読み込み |
| `styles/app.css` | 画面レイアウト、フォーム、キーボードフォーカス、狭い画面の切り替え |
| `styles/document.css` | A4用紙、書類共通の寸法、履歴書の罫線、印刷専用ルール |
| `src/model.js` | 初期データ、職種の複製・名称検査、書類ブロックの編集、表示用の値 |
| `src/backup.js` | JSONの構造検証、インポート時のID再発行、同名回避、書き出し |
| `src/storage.js` | IndexedDBの読み書き、トランザクションの完了確認 |
| `src/save-controller.js` | 保存の直列化、デバウンス、保存状態、再試行 |
| `src/session-lock.js` | Web Locksで1タブ目のみ書き込み可能にする機構と利用不可時の表示 |
| `src/photo.js` | JPEG/PNG検査、画像縮小、切り抜き画像の生成 |
| `src/editor.js` | フォーム構築、リスト編集、表示切り替え、写真の操作 |
| `src/document.js` | 保存データから印刷用の意味ブロックへ変換、文字の安全なDOM化 |
| `src/pagination.js` | DOM計測を使うページ分割、長いブロックの分割、ページ組み立て |
| `src/print.js` | 最新プレビュー待ち、画像・フォント待ち、印刷呼び出し |
| `src/app.js` | 一覧操作、選択中の職種、各モジュールの接続とエラー通知 |
| `tests/model.test.cjs` | 複製・名称・書類データの独立性 |
| `tests/backup.test.cjs` | バックアップ検証と安全な追加入力 |
| `tests/save-controller.test.cjs` | 保存順序・失敗・再試行 |
| `tests/pagination.test.cjs` | 入力を失わない分割・停止条件 |
| `tests/browser-checks.html` / `tests/browser-checks.js` | 実ブラウザでの保存・描画・タブ競合チェック。専用のテストDBを使う |
| `tests/fixtures.js` | 架空の短文・長文・特殊文字・写真のテスト素材 |
| `README.md` | 開き方、保存場所、バックアップ、PDF設定、制約 |
| `docs/verification.md` | 実施日時・環境・チェック結果・未確認範囲 |

スクリプトはIIFEでスコープを閉じる。ブラウザ公開先は`globalThis.ResumeStudio`、純粋処理のテスト向け公開先はCommonJSとする。

```js
(function (root) {
  'use strict';
  const api = Object.freeze({ defaultStyle: () => ({ fontSize: 10.5, lineHeight: 1.5, margin: 15 }) });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.ResumeStudio ??= {}).Model = api;
})(globalThis);
```

実装時には各ファイルの公開関数をこの`api`へ列挙する。ブラウザの公開名はModel、Backup、Storage、SaveController、SessionLock、Photo、Editor、Document、Pagination、Printに統一する。CommonJS側のモジュール間参照はrequire、ブラウザ側はResumeStudio配下の公開名を使う。テスト目的でアプリ本体のUIを改変するデバッグ機能は追加しない。

## Task 1: 職種・書類データとバックアップの往復

**Files:** Create `src/model.js`, `src/backup.js`, `tests/model.test.cjs`, `tests/backup.test.cjs`, `tests/fixtures.js`.

**Interfaces:**
- `Model.createRole(name, now = new Date().toISOString()) -> Role`
- `Model.cloneRole(role, name, now) -> Role`：全階層を複製し、職種・行・ブロックIDを再発行。
- `Model.assertUniqueName(roles, name, exceptId = null) -> string`：trim済みの名前を返し、空白のみ・同名ならError。
- `Model.defaultStyle() -> {fontSize, lineHeight, margin}`
- `Backup.encode(roles) -> string`、`Backup.decode(text) -> Role[]`、`Backup.merge(existing, imported, now) -> Role[]`。
- `Role = {id, name, updatedAt, profile, resume, career}`。
- `profile = {name, kana, birthday, address, addressKana, phone, email, photo}`。文字列が基本、`photo`は`null | {dataUrl, width, height}`。
- 両書類は`{title, date, style, hiddenFields, blocks}`。`hiddenFields`はフィールドキー配列。書類タイトル・日付は独立、氏名は同一職種のprofileを参照。
- `blocks`は以下の構造。表示OFFではデータを削除しない。

```js
// すべてのブロックに id, kind, heading, visible, breakBefore を持たせる。
const textBlock = {
  id: 'text-1', kind: 'text', heading: '自己PR', visible: true,
  breakBefore: false, body: ''
};
const rowsBlock = {
  id: 'rows-1', kind: 'rows', heading: '学歴・職歴', visible: true,
  breakBefore: false, rows: [{ id: 'row-1', date: '', body: '' }]
};
const companyBlock = {
  id: 'company-1', kind: 'company', heading: '職務経歴', visible: true,
  breakBefore: false, company: '', period: '', position: '',
  fields: [
    { id: 'field-1', label: '業務内容', body: '', visible: true },
    { id: 'field-2', label: '実績', body: '', visible: true }
  ]
};
```

- [x] **Step 1: 独立性・名称・往復の失敗テストを書く。**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../src/model.js');
const Backup = require('../src/backup.js');
test('別職種の編集が元データへ伝播しない', () => {
  const original = Model.createRole('広告運用');
  original.profile.name = '架空 太郎';
  const copy = Model.cloneRole(original, 'CRM', '2026-10-10T00:00:00Z');
  copy.profile.name = '架空 花子';
  copy.resume.style.fontSize = 12;
  assert.equal(original.profile.name, '架空 太郎');
  assert.equal(original.resume.style.fontSize, 10.5);
  assert.notEqual(copy.id, original.id);
});
test('バックアップは往復でき、読み込み追加でIDが重複しない', () => {
  const roles = [Model.createRole('広告運用')];
  assert.deepEqual(Backup.decode(Backup.encode(roles)), roles);
  const merged = Backup.merge(roles, roles, '2026-10-10T00:00:00Z');
  assert.equal(merged.length, 2);
  assert.equal(merged[1].name, '広告運用 (2)');
  assert.notEqual(merged[1].id, roles[0].id);
});
```

- [x] **Step 2: `node --test tests/model.test.cjs tests/backup.test.cjs`で未実装による失敗を確認する。**
- [x] **Step 3: モデルと検証処理を実装する。** 初期の履歴書は学歴・職歴、資格・免許、志望動機・自己PR、本人希望の4ブロック。職務経歴書は職務要約、会社1件、経験・スキル、資格、自己PR。生成時の実データはすべて空。日付はローカル年月日で初期化する。

```js
function assertUniqueName(roles, name, exceptId = null) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('職種名を入力してください。');
  const clean = name.trim();
  if (roles.some(role => role.id !== exceptId && role.name === clean)) {
    throw new Error('同じ職種名があります。別の名前を入力してください。');
  }
  return clean;
}
```

`Backup.encode`のルートは`{format:'resume-studio', version:1, roles}`。decodeはJSON.parse後、各フィールドを型検査して新しいオブジェクトにコピーする。未知バージョン、不正kind、必須値の欠落、重複ID、数値範囲違反、文字列以外の本文、HTTP画像URLは拒否する。`photo.dataUrl`はJPEG/PNGのbase64だけを許可し、Task 5で実際の画像デコードも成功した後に取り込む。`__proto__`などの入力キーを一括マージしない。

- [x] **Step 4: 不正JSON・未知バージョン・同名・重複ID・外部画像URLのテストを追加し、同じ対象テストを通す。**

```js
test('不正画像参照で入力データを採用しない', () => {
  const roles = [Model.createRole('CRM')];
  const raw = JSON.parse(Backup.encode(roles));
  raw.roles[0].profile.photo = { dataUrl: 'https://invalid.example/photo.png', width: 3, height: 4 };
  assert.throws(() => Backup.decode(JSON.stringify(raw)));
  assert.equal(roles[0].profile.photo, null);
});
```

**完了条件:** 個人情報のない初期モデル、独立した複製、非破壊の読み込み追加、入力検証が対象テストで成立する。

## Task 2: 永続保存と保存失敗の回復

**Files:** Create `src/storage.js`, `src/save-controller.js`, `src/session-lock.js`, `tests/save-controller.test.cjs`, `tests/browser-checks.html`, `tests/browser-checks.js`.

**Interfaces:**
- `Storage.open(databaseName = 'resume-studio-v1') -> Promise<Repository>`。
- `Repository.load() -> Promise<Role[]>`、`Repository.save(roles) -> Promise<void>`、`Repository.close()`。
- `SaveController.create({write, onState, delay = 500}) -> {schedule(roles), flush(), retry(), isDirty()}`。scheduleは構造化コピーでスナップショットを受け取り、flush/retryはPromise。
- `SessionLock.acquire(name) -> Promise<{writable, supported, release()}>`。

- [x] **Step 1: 保存を保留するテスト用writeを使い、保存順序とエラー状態を検証するテストを書く。**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const Saves = require('../src/save-controller.js');
test('保存失敗を保持し再試行できる', async () => {
  const states = [];
  const persisted = [];
  let fail = true;
  const saver = Saves.create({ delay: 500, onState: state => states.push(state),
    write: async roles => {
      if (fail) throw new Error('QuotaExceededError');
      persisted.push(roles);
    }
  });
  saver.schedule([{ name: '最新入力' }]);
  await assert.rejects(saver.flush());
  assert.equal(saver.isDirty(), true);
  assert.equal(states.at(-1), 'error');
  fail = false;
  await saver.retry();
  assert.equal(persisted.at(-1)[0].name, '最新入力');
  assert.equal(saver.isDirty(), false);
});
```

- [x] **Step 2: `node --test tests/save-controller.test.cjs`で失敗を確認する。**
- [x] **Step 3: 保存コントローラとRepositoryを実装する。** Repositoryは`app`ストアの`roles`キーへ全職種のスナップショットを1つのreadwriteトランザクションで保存する。request成功ではなくtransaction完了でresolveする。失敗時はrejectし、既存DBを削除しない。

```js
function writeSnapshot(db, roles) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('app', 'readwrite');
    tx.objectStore('app').put(roles, 'roles');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('保存できませんでした。'));
    tx.onerror = () => reject(tx.error || new Error('保存できませんでした。'));
  });
}
```

SaveControllerは`revision`と`savedRevision`を別に持つ。writeは同時に1件のみ実行し、処理中の入力を最新pendingに集約する。成功したrevisionだけをsavedに進め、pendingがあれば続けて書く。失敗時はpendingを維持し、自動リトライの無限ループを避ける。schedule内のタイマー起点の例外も捕捉し、未処理Promiseを残さない。

- [x] **Step 4: Web Locksの`ifAvailable:true`で書き込み所有権を確保する。** 所有権がないタブは入力・追加・削除・インポートを無効化する。API利用不可なら`supported:false`を返し、UIで同時編集の検出ができない旨を知らせる。読み取り・PDF・バックアップは可能。ロック解放までcallbackを解決しない。

```js
function acquire(name) {
  if (!navigator.locks) return Promise.resolve({
    writable: true, supported: false, release() {}
  });
  return new Promise((resolve, reject) => {
    navigator.locks.request(name, { mode: 'exclusive', ifAvailable: true }, async lock => {
      if (!lock) {
        resolve({ writable: false, supported: true, release() {} });
        return;
      }
      let release;
      const held = new Promise(done => { release = done; });
      resolve({ writable: true, supported: true, release });
      await held;
    }).catch(reject);
  });
}
```

- [x] **Step 5: writeの同時実行数が1を超えず、入力Aの保存待ち中にBを入力してflushすると最後にBが残るテストを追加する。** 純粋テストを通した後、ブラウザチェック用ページに専用DB`resume-studio-test-v1`の保存・閉じる・開き直しを実装する。実DBを消すテストは書かない。

```js
test('保存Aの処理中に入力したBを最後に保存する', async () => {
  const persisted = [];
  let releaseFirst;
  let signalStarted;
  const started = new Promise(resolve => { signalStarted = resolve; });
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  let active = 0;
  let peak = 0;
  const saver = Saves.create({ delay: 500, onState() {}, write: async roles => {
    active += 1;
    peak = Math.max(peak, active);
    if (roles[0].name === 'A') { signalStarted(); await firstGate; }
    persisted.push(roles[0].name);
    active -= 1;
  }});
  saver.schedule([{ name: 'A' }]);
  const flushing = saver.flush();
  await started;
  saver.schedule([{ name: 'B' }]);
  releaseFirst();
  await flushing;
  await saver.flush();
  assert.equal(persisted.at(-1), 'B');
  assert.equal(peak, 1);
});
```

**完了条件:** 保存状態が実際の完了に対応し、失敗後も入力が残る。ブラウザの永続性・`file:`・タブ競合はTask 6まで未検証として区別する。

## Task 3: 職種一覧・入力フォーム・写真・書式調整

**Files:** Create `index.html`, `styles/app.css`, `src/editor.js`, `src/photo.js`, `src/app.js`; extend `tests/browser-checks.js`.

**Interfaces:**
- Consumes Task 1のModel/Backup、Task 2のStorage/SaveController/SessionLock。
- `Editor.mount(root, {role, kind, readOnly, onChange}) -> {destroy(), commitPending()}`。
- `onChange(nextRole)`はフォーム上の最新値を含む。`kind`は`'resume' | 'career'`。
- `Photo.read(file) -> Promise<{dataUrl,width,height}>`：JPEG/PNGのみ、長辺1600pxまで縮小。
- `Photo.crop(image, {x,y,zoom}) -> Promise<{dataUrl,width,height}>`：3:4、出力600×800px。x/yは0〜1、zoomは1〜3。
- Appは`{roles, selectedId, kind, storageState, readOnly}`を保持する。UI選択は本文モデルへ混ぜない。

- [x] **Step 1: HTMLの画面枠とアクセシブルなフォームの要素を作る。** ブラウザはModel→Backup→Storage→SaveController→SessionLock→Photo→Editor→Document→Pagination→Print→Appの順にdefer読込する。未作成モジュールのscriptはそのタスクで追加する。

```html
<main class="workspace">
  <aside aria-label="職種別の書類"><button type="button" id="add-role">職種を追加</button><nav id="role-list"></nav></aside>
  <section aria-label="書類の編集"><div id="document-tabs"></div><div id="editor"></div></section>
  <section aria-label="印刷プレビュー"><div id="preview-status" role="status"></div><div id="preview"></div></section>
</main>
<p id="save-status" role="status" aria-live="polite"></p>
<dialog id="role-dialog"><form method="dialog"><label>職種名<input name="role-name" required></label><button value="cancel">キャンセル</button><button value="save">保存</button></form></dialog>
```

空状態、名前重複エラー、削除確認、保存失敗時の再試行を含める。背景は淡いグレー、入力パネルは白、アクセントは濃い青緑。ローカルシステムフォントを使い、操作と紙のプレビューを視覚的に分ける。

- [x] **Step 2: データからフォームを構築し、入力値だけを更新する。** 見出しinput・本文textareaにmaxlengthを付けない。入力ごとに編集領域全体を作り直さない。行の追加・削除・上下移動のときだけ該当リストを再描画し、追加・移動した行にフォーカスを戻す。composition中はプレビュー更新を延期し、compositionendで反映する。

```js
function bindText(control, readRole, changeRole, assign) {
  control.addEventListener('input', () => {
    const next = structuredClone(readRole());
    assign(next, control.value);
    changeRole(next);
  });
}
// assignは固定のモデルパスを更新する関数。インポート文字列をプロパティパスとして実行しない。
```

職種変更前はcommitPending→flushを実施する。flush失敗時は切り替えを止め、再試行／バックアップを案内する。入力本文は保持する。履歴書の各行、会社、任意セクション、会社内の見出し、profileの表示切り替えを実装する。会社内の既定サブ項目はlabel変更と表示切り替え、会社・任意セクションは追加・削除・上下移動を可能にする。

- [x] **Step 3: 書式操作と写真処理を接続する。** 文字サイズ・行間・余白は数値inputとrangeを同期し、Modelの範囲を守る。写真はブラウザ画像デコード成功を確認後にcanvasへ描画してJPEG/PNGへ再エンコードする。元画像は保存せず、切り抜き前の縮小画像は編集中だけ保持する。x/y/zoomのラベル付き操作と削除を用意する。デコード失敗では既存写真を置換しない。

```css
.workspace { display: grid; grid-template-columns: 210px minmax(320px, 1fr) minmax(340px, 1.2fr); gap: 20px; }
textarea { min-height: 8rem; resize: vertical; }
:focus-visible { outline: 3px solid #087e80; outline-offset: 3px; }
@media (max-width: 1000px) { .workspace { grid-template-columns: 180px minmax(0, 1fr); } }
```

狭い画面ではアクティブな「入力」「プレビュー」の片方のみを表示する。上記CSSだけで同時表示したままにしない。

- [x] **Step 4: ブラウザチェックに2職種の独立入力、記号なし見出し、行の上下移動、IME、写真キャンセル、範囲上下端、狭い画面切り替えを追加する。** プレビュー未実装段階では入力と保存のテストだけを対象とし、未確認項目を通過扱いにしない。

**完了条件:** すべての合意項目へフォームから到達でき、職種を切り替えても内容が混ざらない。実ブラウザのIME検証はTask 6で実施する。

## Task 4: 書類描画と交換可能なページ分割

**Files:** Create `src/document.js`, `src/pagination.js`, `styles/document.css`, `tests/pagination.test.cjs`; extend `tests/fixtures.js`, `tests/browser-checks.js`, `src/app.js`, `index.html`.

**Interfaces:**
- `Document.build(role, kind) -> RenderBlock[]`。
- `RenderBlock = {id, type, heading, text, date, breakBefore, keepWithNext, image}`。typeは`title | profile | heading | paragraph | row | photo`、非該当の値は空文字またはnullに正規化する。
- `Document.element(block) -> HTMLElement`：textContentとDOM APIのみで構築する。
- `Pagination.splitText(text, fits) -> [head, tail]`：fits(prefix)が真になる最大の書記素境界で分割。空文字以外が1文字も収まらなければRangeError。
- `Pagination.render({blocks, style, container, signal}) -> Promise<{pageCount, textContent}>`。
- Appは新しい描画時に前のAbortControllerを中止し、最新のrender完了Promiseを保持する。

- [x] **Step 1: 分割の保存性と停止条件をテストする。**

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const Pages = require('../src/pagination.js');
test('絵文字や結合文字を壊さず、全入力を保持する', () => {
  const input = '漢字👩‍💻か\u3099\n' + 'https://example.invalid/'.repeat(50);
  const units = s => [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(s)].length;
  let remaining = input;
  const chunks = [];
  while (remaining) {
    const [head, tail] = Pages.splitText(remaining, s => units(s) <= 17);
    assert.ok(head.length > 0);
    chunks.push(head);
    remaining = tail;
  }
  assert.equal(chunks.join(''), input);
  assert.throws(() => Pages.splitText('一', () => false), RangeError);
});
```

- [x] **Step 2: `node --test tests/pagination.test.cjs`で失敗を確認する。**
- [x] **Step 3: Documentの意味ブロック変換とCSSを実装する。** 非表示・空任意ブロックを除外するが、入力元を変更しない。氏名、住所なども長文になりうるため、profileを1つの不可分ブロックにしない。履歴書はラベル・年月・本文を罫線付きで配置し、長いセルにもparagraphと同じ分割処理を使う。続きの行には年月を重複挿入しない。

```css
.document-page { box-sizing: border-box; width: 210mm; height: 297mm; padding: var(--page-margin); background: white; }
.document-body { height: 100%; font-size: var(--font-size); line-height: var(--line-height); }
.document-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.document-row { display: grid; grid-template-columns: 25mm minmax(0, 1fr); border: 1px solid #444; }
@page { size: A4 portrait; margin: 0; }
@media print {
  body { margin: 0; }
  .app-chrome, #editor, #role-list { display: none !important; }
  .document-page { break-after: page; box-shadow: none; margin: 0; }
  .document-page:last-child { break-after: auto; }
}
```

印刷時はpreviewの祖先に残るgrid・高さ・スクロール・transformをすべて解除するルールを追加する。文字を隠すoverflow:hiddenを欠落対策に使わない。ページ番号は印刷本文領域の外で表示する。

- [x] **Step 4: 実測に基づく配置と長文分割を実装する。** container内の計測用ページへ要素を追加し、本文領域のgetBoundingClientRectで収容可否を判定する。タイトルや見出しも長ければ分割対象にする。見出し＋次要素の最低1行が収まらない場合は改ページする。空のページの先頭ではbreakBeforeによる空ページを作らない。

```js
function splitText(text, fits) {
  if (!text) return ['', ''];
  const parts = [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text)]
    .map(item => item.segment);
  let lo = 0;
  let hi = parts.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(parts.slice(0, mid).join(''))) lo = mid;
    else hi = mid - 1;
  }
  if (!lo) throw new RangeError('1文字も収まりません。書式を調整してください。');
  return [parts.slice(0, lo).join(''), parts.slice(lo).join('')];
}
```

段落の分割位置は実測した行末に戻す。上記splitTextは書記素境界の安全性を担い、fits実装で罫線・padding・見出しの高さも含めて測る。続きにはheadingを自動追加しない。配置ループは各反復で入力を消費するか新しいページを作り、空ページでも1文字も入らなければエラーで停止する。長文では一定ブロックごとにrequestAnimationFrameへ処理を譲り、abort済み結果で新しいプレビューを上書きしない。

- [x] **Step 5: 分割テストを通し、ブラウザチェックに長文の欠落・重複・オーバーフロー・空ページ・手動改ページ・書式上下限を追加する。** 保存データ内にページ数や分割断片を追加していないことも確認する。

**完了条件:** データは元の文章のままで、計測結果からA4ページを組み立てられる。実際の描画とPDFはTask 6で判定する。試用後の変更はDocument/Pagination/書式UIに閉じ、保存済み文章を引き継げる。

## Task 5: PDF・バックアップ・操作全体の接続

**Files:** Create `src/print.js`, `README.md`; modify `src/app.js`, `index.html`, `tests/browser-checks.js`.

**Interfaces:**
- `Print.run({previewReady, root, filename}) -> Promise<void>`：呼出前にAppが最新入力を確定して最新previewReadyを渡す。
- 写真検証はPhoto.readの画像デコード処理を共通化して`Photo.validateDataUrl(dataUrl) -> Promise<void>`として公開する。
- `Backup.decode/merge`に成功してから、すべての写真を検証し、最後に1回だけAppのrolesを差し替えて保存する。

- [x] **Step 1: PDFの準備処理を実装する。** ブラウザ印刷のキャンセルやファイル保存結果は検出できないため、「PDF保存完了」と表示しない。印刷中のdocument.titleはafterprintで元に戻す。

```js
async function run({ previewReady, root, filename }) {
  await previewReady;
  await document.fonts.ready;
  await Promise.all([...root.querySelectorAll('img')].map(image => image.decode()));
  const originalTitle = document.title;
  document.title = filename;
  window.addEventListener('afterprint', () => { document.title = originalTitle; }, { once: true });
  window.print();
}
```

AppはcommitPending後に最新モデルでrenderを実行し、そのPromiseを渡す。失敗したプレビューを印刷しない。保存失敗があってもメモリ上の最新内容でPDFとバックアップを作れるよう、永続化成功を出力の前提にしない。

- [x] **Step 2: バックアップの入出力を接続する。** 書き出しは画面の最新rolesをBackup.encodeへ渡し、Blobとdownloadリンクでファイル化する。インポートは全件検査の後に別職種として追加する。ファイル選択キャンセルでは何も変更しない。書き込みロックがない場合はインポートを無効化する。

```js
function downloadBackup(roles, date) {
  const blob = new Blob([ResumeStudio.Backup.encode(roles)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `resume-studio-backup-${date}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
```

- [x] **Step 3: 操作フローをブラウザチェックへ追加する。** 入力直後の出力、同名インポート、不正画像による全体キャンセル、保存失敗中のJSON書き出し、選択書類だけの印刷を対象にする。
- [x] **Step 4: READMEに開き方と印刷設定を書く。** `index.html`をChromeで開く、同じファイル配置とブラウザプロファイルを使う、PDFはA4/100%/ヘッダー・フッターOFF/追加余白なし。ブラウザデータ削除前のバックアップ、読み込みは追加方式、複数タブ編集は避ける、実機未確認事項は未確認と明記する。

**完了条件:** 一覧→入力→プレビュー→PDF、バックアップ→復元がつながり、保存失敗時にも入力を外へ取り出せる。

## Task 6: 全体レビューと実ブラウザ検証

**Files:** Create `docs/verification.md`; fix the owning source/test files only when findings require it.

**Interfaces:** 上記モジュールの公開契約を変更する場合は、呼出側とテストを同じ修正で更新する。

- [ ] **Step 1: 全体を新しい観点でレビューする。** スキルの実行方式に従い、直列で独立レビューを依頼する。とくに保存失敗時の書類消失、インポートの原子性、プレビューの古い結果、印刷に残る画面CSSを確認する。並列エージェント起動はしない。
- [ ] **Step 2: 対象テストを1回まとめて実行する。**

```sh
node --test tests/model.test.cjs tests/backup.test.cjs tests/save-controller.test.cjs tests/pagination.test.cjs
```

失敗・変更がある場合のみ対象を絞って再実行する。ビルドや開発サーバーは必要ない。

- [ ] **Step 3: 既存のChromeを使い、1つの検証ページで順次確認する。** `file:`のアクセスがツールで許可されるか確認する。新たなヘッドレスブラウザを多重起動しない。通常のUI操作・ページリロード・タブ開閉で保存の永続性を確かめる。タブ競合確認の間だけ2タブを使い、検証後は検証用タブを閉じる。
- [ ] **Step 4: 架空データで受け入れ条件1〜9を実行する。** 短文の履歴書、6000文字以上の単一段落を含む職務経歴書、長い年月セル、長い住所、記号だけの見出し、空書類を確認する。日本語IME操作をツールで再現できなければ、その項目を未確認としてユーザー試用へ引き継ぐ。
- [ ] **Step 5: ブラウザから2種類のPDFを保存し目視確認する。** 実際の印刷ダイアログを使う。PDF保存を自動操作できない場合、スクリーンショットだけをPDF確認済みとせず、ユーザーに実際の保存操作を依頼する。写真・罫線・文章末尾・改ページ・余白・空白ページの有無を確認する。
- [ ] **Step 6: `file:`保存を評価する。** 開き直して同じデータを確認する。専用テストDBでブラウザ再起動後の復元を確認できなければ、再起動後の永続性は未確認と記録する。アプリの別配置コピーを使って保存領域の扱いを調べ、元の保存データは削除しない。実機の保存が不安定なら勝手にサーバーを起動せず、固定localhost方式への変更を提案する。
- [ ] **Step 7: 結果を記録し、試用用アプリを開く。**

`docs/verification.md`に次の列を記録する。

| 項目 | 環境・入力 | 結果 | 証拠／制約 |
|---|---|---|---|
| 対象テスト | Nodeのバージョンとコマンド | 実行後に結果を記載 | 実測値だけを書く |
| 職種別保存 | Chrome・起動方式・再読み込み操作 | 実行後に結果を記載 | 確認した範囲を書く |
| 長文とPDF | 文字数・ページ数・書式 | 実行後に結果を記載 | PDFの保存先と目視結果 |
| ページ分割の使い勝手 | ユーザー試用 | 試用待ち | 自動追加は変更候補 |

最終報告にはアプリの絶対パス、開き方、検証済み範囲、未確認範囲を載せる。ユーザーにはまず自動ページ追加の使い勝手を試してもらい、実データを無断で読み込まない。

## 仕様対応とセルフレビュー

| 仕様 | 対応タスク |
|---|---|
| 職種一覧・最新版・独立した複製 | 1・3 |
| 履歴書・職務経歴書の全入力項目、表示切り替え | 1・3・4 |
| 自由な見出し、記号の自動追加なし | 3・4 |
| 書式変更、手動改ページ、長文 | 3・4・6 |
| 保存順序、失敗表示、再試行、複数タブ | 2・3・6 |
| 写真、バックアップの検証と復元 | 1・3・5・6 |
| PDF、最新内容の反映、印刷設定 | 4・5・6 |
| ローカル起動、個人情報を送らない設計、軽い検証 | 全タスク |

セルフレビュー: 仕様の各節を上表へ割り当て、公開関数とデータ構造を統一した。Review Focusの5項目は各担当タスクにチェックを割り当てた。未実施のブラウザ検証を成功扱いにする計画ではない。

## 実行方法

推奨は**タスクごとに実装とレビューを直列で行う方式**。保存・入力・ページ分割の接続点を段階ごとに確認でき、開発フローの指定にも沿う。複数エージェントを同時に起動しない。

ユーザーが**このチャットの担当がまとめて実装し、最後に独立レビューする方式**を選ぶ場合は、その選択を優先して`superpowers:executing-plans`を使用する。

2026-10-10: ユーザーが工程ごとの実装・レビュー方式を選択。実装とレビュー・50件の軽量テスト完了。実ブラウザ確認はユーザーがサーバー起動を希望しなかったためユーザー試用へ引き継ぎ。実際の進捗・修正判断は `.superpowers/resume-studio/progress.md` に記録する。

## 完了記録

Task 6 Step 1（全体レビュー）・Step 2（最終軽量テスト）・Step 7（記録と手渡し）完了。Step 3〜6の実ブラウザ操作・PDF保存・file:永続性は、ユーザーの「起動しない：自分で試す」により未実施。試用方法はREADMEとdocs/verification.mdに記載。
