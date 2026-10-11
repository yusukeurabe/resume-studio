const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const Model = require('../src/model.js');
const Backup = require('../src/backup.js');
const SaveController = require('../src/save-controller.js');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// Minimal App shell only. Editor and browser DOM behavior are tested separately.
function fixture() {
  class Element {
    constructor() { this.dataset = {}; this.children = []; this.elements = {}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute() {}
    addEventListener() {}
    querySelector() { return null; }
    querySelectorAll() { return this.children; }
    focus() {}
  }
  const ids = new Map();
  const document = {
    getElementById(id) { if (!ids.has(id)) ids.set(id, new Element()); return ids.get(id); },
    createElement: () => new Element(),
    querySelectorAll: () => [],
    dispatchEvent() {}, activeElement: null
  };
  for (const kind of ['resume', 'career']) { const tab = document.getElementById(`${kind}-tab`); tab.dataset.kind = kind; document.getElementById('document-tabs').append(tab); }
  const sandbox = { module: { exports: {} }, structuredClone, CustomEvent: class {}, addEventListener() {} };
  vm.createContext(sandbox); vm.runInContext(readFileSync(require.resolve('../src/app.js'), 'utf8'), sandbox);
  const roles = [Model.createRole('確認A'), Model.createRole('確認B')];
  const writes = [];
  let currentEditor;
  let saveGate = null;
  let started;
  const repository = { load: async () => structuredClone(roles), close() {}, async save(snapshot) {
    writes.push(structuredClone(snapshot)); started?.resolve();
    if (saveGate) await saveGate.promise;
  } };
  const Editor = { mount(root, options) {
    let current = structuredClone(options.role);
    let frozen = false;
    let composition = null;
    const instance = {
      destroyed: false,
      get frozen() { return frozen; },
      setFrozen(value) { frozen = value; },
      beginComposition() { if (frozen) return false; composition = deferred(); return true; },
      finishComposition(name) { current.profile.name = name; options.onChange(structuredClone(current)); composition.resolve(); composition = null; },
      type(name) { if (frozen) return false; current.profile.name = name; options.onChange(structuredClone(current)); return true; },
      async commitPending() { if (composition) await composition.promise; },
      destroy() { instance.destroyed = true; }
    };
    currentEditor = instance; return instance;
  } };
  const app = sandbox.module.exports.create(document, {
    Model, Backup, Editor,
    Storage: { open: async () => repository },
    SessionLock: { acquire: async () => ({ writable: true, supported: true, release() {} }) },
    SaveController: { create: options => SaveController.create({ ...options, delay: 60000 }) }
  });
  return {
    app, roles, writes, get editor() { return currentEditor; },
    holdSave() { saveGate = deferred(); started = deferred(); return { started: started.promise, resolve: () => { saveGate.resolve(); saveGate = null; }, reject: () => { saveGate.reject(new Error('保存失敗')); saveGate = null; } }; }
  };
}

test('職種切替は既存IME確定を待ち、保存中は新しい入力を固定する', async () => {
  const f = fixture(); await f.app.start();
  const oldEditor = f.editor;
  oldEditor.beginComposition();
  const save = f.holdSave();
  const switching = f.app.selectRole(f.roles[1].id);
  await Promise.resolve();
  assert.equal(oldEditor.frozen, false);
  assert.equal(f.writes.length, 0);
  oldEditor.finishComposition('確定した最新入力');
  await save.started;
  assert.equal(oldEditor.frozen, true);
  assert.equal(oldEditor.beginComposition(), false);
  assert.equal(oldEditor.type('保存中の新規入力'), false);
  assert.equal(oldEditor.destroyed, false);
  save.resolve(); await switching;
  assert.equal(f.app.getState().selectedId, f.roles[1].id);
  assert.equal(f.app.getState().roles[0].profile.name, '確定した最新入力');
  assert.equal(f.writes[0][0].profile.name, '確定した最新入力');
  assert.equal(f.editor.frozen, false);
});

test('保存失敗時は同じEditorと最新入力を維持し、固定を解除する', async () => {
  const f = fixture(); await f.app.start(); f.editor.type('失敗前の入力');
  const editor = f.editor; const save = f.holdSave();
  const switching = f.app.selectKind('career'); await save.started; save.reject(); await switching;
  assert.equal(f.app.getState().kind, 'resume');
  assert.equal(f.editor, editor); assert.equal(editor.destroyed, false); assert.equal(editor.frozen, false);
  assert.equal(editor.type('再試行する最新入力'), true);
  await f.app.retry();
  assert.equal(f.writes.at(-1)[0].profile.name, '再試行する最新入力');
});

test('replaceRolesは固定した最新snapshotを同期updaterへ渡し、途中のIME確定も保持する', async () => {
  const f = fixture(); await f.app.start();
  const imported = [Model.createRole('読み込み職種')];
  const editor = f.editor; editor.beginComposition();
  const save = f.holdSave(); let calls = 0;
  const replacing = f.app.replaceRoles(latest => {
    calls++; assert.equal(editor.frozen, true);
    assert.equal(latest[0].profile.name, '読み込み待機中の確定入力');
    return Backup.merge(latest, imported);
  });
  editor.finishComposition('読み込み待機中の確定入力'); await save.started;
  assert.equal(calls, 0); assert.equal(editor.type('保存中'), false);
  save.resolve(); assert.equal(await replacing, true); assert.equal(calls, 1);
  assert.equal(f.app.getState().roles.length, 3);
  assert.equal(f.app.getState().roles[0].profile.name, '読み込み待機中の確定入力');
  await f.app.flush();
});

test('replaceRolesは固定snapshotと非同期updaterを拒否し、失敗時に元データを維持する', async () => {
  const f = fixture(); await f.app.start();
  const before = Backup.encode(f.app.getRolesSnapshot());
  await assert.rejects(f.app.replaceRoles(f.app.getRolesSnapshot()), /関数/);
  assert.equal(await f.app.replaceRoles(async latest => latest), false);
  assert.equal(await f.app.replaceRoles(async () => { throw new Error('非同期の失敗'); }), false);
  assert.equal(Backup.encode(f.app.getRolesSnapshot()), before);
  assert.equal(f.editor.frozen, false);
  assert.equal(await f.app.replaceRoles(latest => { latest[0].name = ''; return latest; }), false);
  assert.equal(Backup.encode(f.app.getRolesSnapshot()), before);
});
