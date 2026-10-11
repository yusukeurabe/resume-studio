const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const Model = require('../src/model.js');
const Backup = require('../src/backup.js');

function load(name, globals) {
  const context = { module: { exports: {} }, ...globals };
  vm.createContext(context);
  vm.runInContext(readFileSync(require.resolve(`../src/${name}.js`), 'utf8'), context);
  return context.module.exports;
}
function deferred() { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; }

function fixture({ writable = true, Date: Clock = Date } = {}) {
  class Element {
    constructor() { this.dataset = {}; this.children = []; this.elements = {}; this.events = {}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute() {} focus() {} remove() {}
    addEventListener(name, handler) { this.events[name] = handler; }
    querySelector() { return null; }
    querySelectorAll() { return this.children; }
    click() { this.clicked = true; }
  }
  const ids = new Map();
  const document = {
    body: new Element(), getElementById(id) { if (!ids.has(id)) ids.set(id, new Element()); return ids.get(id); },
    createElement: () => new Element(), querySelectorAll: () => [], dispatchEvent() {}
  };
  for (const kind of ['resume', 'career']) { const tab = document.getElementById(`${kind}-tab`); tab.dataset.kind = kind; document.getElementById('document-tabs').append(tab); }
  const f = { document, roles: [Model.createRole('同名')], flushes: 0, prints: [], decodes: [], revoked: [] };
  const App = load('app', {
    Date: Clock, structuredClone, AbortController, DOMException, CustomEvent: class {}, addEventListener() {}, Blob,
    URL: { createObjectURL(blob) { f.blob = blob; return 'blob:test'; }, revokeObjectURL(url) { f.revoked.push(url); } },
    setTimeout: callback => callback()
  });
  f.app = App.create(document, {
    Model, Backup,
    Storage: { open: async () => ({ load: async () => f.roles, close() {} }) },
    SessionLock: { acquire: async () => ({ writable, supported: true }) },
    SaveController: { create: options => ({
      schedule() { options.onState('pending'); }, isDirty: () => false,
      async flush() { f.flushes++; if (f.failSave) { options.onState('error'); throw new Error('保存失敗'); } }
    }) },
    Editor: { mount(root, options) {
      let role = structuredClone(options.role);
      return f.editor = {
        frozen: false, setFrozen(value) { this.frozen = value; }, destroy() {},
        type(name) { role.profile.name = name; options.onChange(structuredClone(role)); },
        async commitPending() { if (f.commitGate) await f.commitGate.promise; if (f.pending) { role.profile.name = f.pending; f.pending = null; options.onChange(structuredClone(role)); } }
      };
    } },
    Document: { build: (role, kind) => ({ role: structuredClone(role), kind }) },
    Pagination: { render: async ({ blocks }) => { if (f.renderError) throw new Error('描画失敗'); f.preview = blocks; return { pageCount: 1 }; } },
    Photo: { async validateDataUrl(url) { f.decodes.push(url); if (f.photoGate) await f.photoGate.promise; if (f.badPhoto === url) throw new Error('画像不正'); } },
    Print: { async run(options) { await options.previewReady; f.prints.push({ ...f.preview, frozen: f.editor.frozen, filename: options.filename }); } }
  });
  return f;
}

test('保存失敗中も未通知の最新入力をJSONと選択書類の印刷へ渡す（保存flush不要）', async () => {
  const f = fixture(); await f.app.start(); f.failSave = true;
  await assert.rejects(f.app.flush(), /保存失敗/);
  f.pending = '書き出し直前'; assert.equal(await f.app.exportBackup(), true);
  assert.equal(Backup.decode(await f.blob.text())[0].profile.name, '書き出し直前');
  assert.deepEqual(f.revoked, ['blob:test']);
  f.pending = '印刷直前'; assert.equal(await f.app.printDocument(), true);
  assert.equal(f.prints[0].role.profile.name, '印刷直前'); assert.equal(f.prints[0].kind, 'resume');
  assert.equal(f.prints[0].frozen, true); assert.equal(f.editor.frozen, false); assert.equal(f.flushes, 1);
  assert.doesNotMatch(f.document.getElementById('output-status').textContent, /保存完了/);
});

test('PDF推奨名は職種名・書類種別・端末のローカル日付を含む', async () => {
  class LocalDate extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-01-01T15:30:00Z'])); }
    getFullYear() { return 2026; }
    getMonth() { return 0; }
    getDate() { return 2; }
  }
  const f = fixture({ Date: LocalDate });
  f.roles[0].name = '企画/営業';
  await f.app.start();
  assert.equal(await f.app.printDocument(), true);
  assert.equal(f.prints[0].filename, '企画_営業_履歴書_2026-01-02');
  await f.app.selectKind('career');
  assert.equal(await f.app.printDocument(), true);
  assert.equal(f.prints[1].filename, '企画_営業_職務経歴書_2026-01-02');
  assert.equal(new LocalDate().toISOString().slice(0, 10), '2026-01-01');
});

test('出力はIME確定を待ち、プレビュー失敗では印刷せず操作を解放する', async () => {
  const f = fixture(); await f.app.start(); f.commitGate = deferred(); f.pending = 'IME確定';
  const exporting = f.app.exportBackup(); await Promise.resolve(); assert.equal(f.blob, undefined);
  f.commitGate.resolve(); await exporting; assert.equal(Backup.decode(await f.blob.text())[0].profile.name, 'IME確定');
  f.renderError = true; assert.equal(await f.app.printDocument(), false); assert.equal(f.prints.length, 0);
  assert.match(f.document.getElementById('app-error').textContent, /描画失敗/); assert.equal(f.editor.frozen, false);
});

test('全写真の確認後に同名職種を追加し、検査中の入力を最新一覧から保持する', async () => {
  const f = fixture(); await f.app.start();
  const incoming = Model.createRole('同名'); incoming.profile.photo = { dataUrl: 'data:image/png;base64,YQ==', width: 1, height: 1 };
  f.photoGate = deferred(); const importing = f.app.importBackup({ text: async () => Backup.encode([incoming]) });
  await Promise.resolve(); await Promise.resolve(); f.editor.type('写真の確認中に編集');
  f.photoGate.resolve(); assert.equal(await importing, true);
  assert.equal(f.app.getState().roles[0].profile.name, '写真の確認中に編集');
  assert.equal(f.app.getState().roles[1].name, '同名 (2)'); assert.equal(f.decodes.length, 1);
});

test('不正な写真の読み込みは全体中止、キャンセルと閲覧専用も変更なし', async () => {
  const f = fixture(); await f.app.start(); const before = Backup.encode(f.app.getRolesSnapshot());
  const roles = [Model.createRole('正常'), Model.createRole('不正')];
  roles[1].profile.photo = { dataUrl: 'data:image/png;base64,YQ==', width: 1, height: 1 }; f.badPhoto = roles[1].profile.photo.dataUrl;
  assert.equal(await f.app.importBackup({ text: async () => Backup.encode(roles) }), false);
  assert.equal(await f.app.importBackup(null), false); assert.equal(Backup.encode(f.app.getRolesSnapshot()), before);
  assert.equal(f.flushes, 0);
  const readOnly = fixture({ writable: false }); await readOnly.app.start();
  assert.equal(readOnly.document.getElementById('import-backup').disabled, true);
  assert.equal(await readOnly.app.importBackup({ text: async () => Backup.encode(roles) }), false);
});

test('Printはpreview→fonts→画像を待機し、afterprint・キャンセル・例外でtitleを戻す', async () => {
  for (const mode of ['afterprint', 'cancel', 'throw']) {
    const preview = deferred(), fonts = deferred(), image = deferred(); const events = new Map(); const order = [];
    const document = { title: '元のタイトル', fonts: { ready: fonts.promise } };
    const window = document.defaultView = {
      addEventListener: (name, handler) => events.set(name, handler), removeEventListener: name => events.delete(name), matchMedia: () => ({ matches: false }),
      print() { assert.equal(document.title, '書類'); order.push('print'); if (mode === 'afterprint') events.get('afterprint')(); if (mode === 'throw') throw new Error('print失敗'); }
    };
    const root = { ownerDocument: document, querySelector: () => ({}), querySelectorAll: () => [{ decode() { order.push('image'); return image.promise; } }] };
    const Print = load('print', {}); const printing = Print.run({ previewReady: preview.promise, root, filename: '書類' });
    preview.resolve({ pageCount: 1 }); await Promise.resolve(); assert.deepEqual(order, []);
    fonts.resolve(); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(order, ['image']); assert.equal(document.title, '元のタイトル');
    image.resolve(); if (mode === 'throw') await assert.rejects(printing, /print失敗/); else await printing;
    assert.deepEqual(order, ['image', 'print']); assert.equal(document.title, '元のタイトル'); assert.equal(events.size, 0);
  }
});

test('Printは空の書類・画像デコード失敗を印刷しない', async () => {
  const Print = load('print', {}); let printed = false;
  const document = { title: '元', defaultView: { print() { printed = true; } } };
  const root = { ownerDocument: document, querySelector: () => ({}), querySelectorAll: () => [{ decode: async () => { throw new Error('画像失敗'); } }] };
  await assert.rejects(Print.run({ previewReady: Promise.resolve({ pageCount: 0 }), root }), /印刷できる内容/);
  await assert.rejects(Print.run({ previewReady: Promise.resolve({ pageCount: 1 }), root }), /画像失敗/);
  assert.equal(printed, false); assert.equal(document.title, '元');
});

test('Photoの検証は外部URL・MIME偽装を読み込まず、本物の画像もdecode失敗を拒否', async () => {
  const sources = []; let fail = false;
  const Photo = load('photo', { atob, Image: class {
    set src(value) { sources.push(value); this.naturalWidth = this.naturalHeight = 1; if (fail) this.onerror(); else this.onload(); }
  } });
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  await Photo.validateDataUrl(png); assert.equal(sources.length, 1);
  await assert.rejects(Photo.validateDataUrl('https://example.com/photo.png'), /形式/);
  await assert.rejects(Photo.validateDataUrl('data:image/png;base64,PHN2Zz48L3N2Zz4='), /一致/); assert.equal(sources.length, 1);
  fail = true; await assert.rejects(Photo.validateDataUrl(png), /読み込めません/);
});
