// Run with an existing jsdom available through NODE_PATH; no browser or server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

function fixture(t, readOnly = false) {
  const dom = new JSDOM('<div id="editor"></div>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.structuredClone = structuredClone;
  for (const name of ['model', 'photo', 'editor']) window.eval(fs.readFileSync(require.resolve(`../src/${name}.js`), 'utf8'));
  let role = window.ResumeStudio.Model.createRole('架空の職種');
  const original = JSON.stringify(role);
  const id = role.career.blocks.find(block => block.kind === 'company').id;
  const f = { window, root: window.document.getElementById('editor'), changes: 0, confirms: 0, approve: true };
  window.confirm = () => { f.confirms++; return f.approve; };
  f.editor = window.ResumeStudio.Editor.mount(f.root, { role, kind: 'career', readOnly, onChange: next => { role = next; f.changes++; } });
  f.role = () => role;
  f.company = () => role.career.blocks.find(block => block.id === id);
  f.card = () => [...f.root.querySelectorAll('.block-card')].find(node => node.dataset.id === id);
  f.rows = () => [...f.card().querySelectorAll('.entry-row')];
  f.button = (container, text) => [...container.querySelectorAll('button')].find(node => node.textContent === text);
  f.add = () => f.card().querySelector('.add-field');
  f.input = (control, value) => { control.value = value; control.dispatchEvent(new window.Event('input', { bubbles: true })); };
  f.original = original;
  return f;
}

test('会社概要は役職直後の複数行欄で、編集・表示切替・未通知入力の確定に対応する', async t => {
  const f = fixture(t);
  const overview = f.card().querySelector('[data-field^="company-overview-"]');
  assert.equal(overview.tagName, 'TEXTAREA');
  assert.equal(overview.closest('div').previousElementSibling.querySelector('input').dataset.field, '部署・役職');
  f.input(overview, '事業内容：架空\n従業員数：10名');
  const toggle = overview.closest('div').querySelector('[type="checkbox"]');
  toggle.checked = false; toggle.dispatchEvent(new f.window.Event('change'));
  assert.equal(f.company().companyOverviewVisible, false);
  overview.value += '\n資本金：1円';
  await f.editor.commitPending();
  assert.equal(f.company().companyOverview, overview.value);
  assert.equal(f.company().fields.length, 2);
  f.button(f.root, '＋ 会社を追加').click();
  const added = f.role().career.blocks.at(-1);
  assert.equal(added.companyOverview, '');
  assert.equal(added.companyOverviewVisible, true);
});

test('小見出しは制限なく追加して一意なIDと空欄を作り、追加・移動後に見出しへフォーカスする', async t => {
  const f = fixture(t);
  for (let i = 0; i < 8; i++) f.add().click();
  assert.equal(f.company().fields.length, 10);
  assert.equal(new Set(f.company().fields.map(field => field.id)).size, 10);
  const added = f.company().fields.at(-1);
  assert.equal(added.label + added.body, ''); assert.equal(added.visible, true);
  const last = f.rows().at(-1);
  const label = last.querySelector('input:not([type="checkbox"])');
  assert.equal(f.window.document.activeElement, label);
  f.input(label, '追加した見出し'); f.input(last.querySelector('textarea'), '追加した本文');
  f.button(last, '上へ').click();
  assert.equal(f.company().fields.at(-2).id, added.id);
  assert.equal(f.window.document.activeElement.value, '追加した見出し');
  await f.editor.commitPending();
  assert.equal(f.company().fields.at(-2).body, '追加した本文');
});

test('削除キャンセルはデータを保持し、確定後は隣の見出し・最後の削除後は追加へフォーカスする', async t => {
  const f = fixture(t);
  const before = JSON.stringify(f.role());
  f.approve = false; f.button(f.rows()[0], '削除').click();
  assert.equal(JSON.stringify(f.role()), before); assert.equal(f.changes, 0);
  f.approve = true;
  const removedControl = f.rows()[0].querySelector('textarea');
  f.input(removedControl, '削除する本文');
  f.button(f.rows()[0], '削除').click();
  assert.equal(f.company().fields.length, 1);
  assert.equal(f.window.document.activeElement.value, '実績');
  removedControl.value = '外れた入力';
  await f.editor.commitPending();
  assert.equal(f.company().fields[0].body, '');
  f.button(f.rows()[0], '削除').click();
  assert.equal(f.company().fields.length, 0);
  assert.equal(f.window.document.activeElement, f.add());
  await f.editor.commitPending();
  f.add().click();
  assert.equal(f.company().fields.length, 1);
  assert.equal(f.window.document.activeElement.dataset.field, '小見出し');
});

test('閲覧専用・固定中は追加削除並び替えを行わず確認ダイアログも出さない', async t => {
  for (const readOnly of [true, false]) {
    const f = fixture(t, readOnly);
    if (!readOnly) f.editor.setFrozen(true);
    for (const button of [f.add(), f.button(f.rows()[0], '削除'), f.button(f.rows()[0], '下へ')]) {
      button.dispatchEvent(new f.window.Event('click'));
    }
    assert.equal(JSON.stringify(f.role()), f.original);
    assert.equal(f.confirms, 0); assert.equal(f.changes, 0);
    assert.equal(f.root.querySelector('fieldset').disabled, true);
    if (!readOnly) { f.editor.setFrozen(false); f.add().click(); assert.equal(f.company().fields.length, 3); }
  }
});

test('IME変換中は小見出しの構造を保ち、確定後の出力待ちと編集を続けられる', async t => {
  const f = fixture(t);
  const input = f.rows()[0].querySelector('textarea');
  input.dispatchEvent(new f.window.CompositionEvent('compositionstart'));
  f.input(input, '変換中の本文');
  let committed = false;
  const pending = f.editor.commitPending().then(() => { committed = true; });
  f.add().click(); f.button(f.rows()[0], '削除').click(); f.button(f.rows()[0], '下へ').click();
  await Promise.resolve();
  assert.equal(committed, false); assert.equal(f.confirms, 0);
  assert.equal(f.rows()[0].querySelector('textarea'), input);
  assert.equal(f.company().fields.length, 2); assert.equal(f.changes, 0);
  input.dispatchEvent(new f.window.CompositionEvent('compositionend'));
  await pending;
  assert.equal(f.company().fields[0].body, '変換中の本文');
  f.add().click(); assert.equal(f.company().fields.length, 3);
});
