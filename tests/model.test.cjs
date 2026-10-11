const test = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../src/model.js');
const { NOW, populatedRole, allIds } = require('./fixtures.js');

test('初期モデルは空の実データと指定の書式・ブロックを持つ', () => {
  const role = Model.createRole(' 広告運用 ', NOW);
  assert.equal(role.name, '広告運用');
  assert.equal(role.updatedAt, NOW);
  assert.deepEqual(role.profile, { name: '', kana: '', birthday: '', address: '', addressKana: '', phone: '', email: '', photo: null });
  assert.equal(role.resume.title, '履歴書');
  assert.equal(role.career.title, '職務経歴書');
  assert.deepEqual(role.resume.style, { fontSize: 10.5, lineHeight: 1.5, margin: 15 });
  assert.deepEqual(role.career.style, role.resume.style);
  assert.notEqual(role.career.style, role.resume.style);
  assert.deepEqual(role.resume.blocks.map(b => [b.kind, b.heading]), [
    ['rows', '学歴・職歴'], ['rows', '資格・免許'], ['text', '志望動機・自己PR'], ['text', '本人希望']
  ]);
  assert.deepEqual(role.career.blocks.map(b => [b.kind, b.heading]), [
    ['text', '職務要約'], ['company', '職務経歴'], ['text', '経験・スキル'], ['text', '資格'], ['text', '自己PR']
  ]);
  for (const doc of [role.resume, role.career]) {
    assert.deepEqual(doc.hiddenFields, []);
    for (const block of doc.blocks) {
      assert.equal(block.visible, true);
      assert.equal(block.breakBefore, false);
      if (block.kind === 'text') assert.equal(block.body, '');
      if (block.kind === 'rows') assert.deepEqual(block.rows.map(({ date, body }) => ({ date, body })), [{ date: '', body: '' }]);
      if (block.kind === 'company') {
        assert.equal(block.company + block.period + block.position, '');
        assert.deepEqual(block.fields.map(({ label, body, visible }) => ({ label, body, visible })), [
          { label: '業務内容', body: '', visible: true }, { label: '実績', body: '', visible: true }
        ]);
      }
    }
  }
  assert.equal(new Set(allIds(role)).size, allIds(role).length);
});

test('書類日付は指定時刻のローカル年月日で初期化する', () => {
  const now = '2026-10-10T23:30:00-07:00';
  const date = new Date(now);
  const expected = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const role = Model.createRole('CRM', now);
  assert.equal(role.resume.date, expected);
  assert.equal(role.career.date, expected);
});

test('職種名の空白・重複を検出し、自分の名前は変更時に除外する', () => {
  const roles = [Model.createRole('広告運用', NOW)];
  for (const value of ['', '　 ', null, 9]) assert.throws(() => Model.assertUniqueName(roles, value));
  assert.throws(() => Model.assertUniqueName(roles, ' 広告運用 '), /同じ職種名/);
  assert.equal(Model.assertUniqueName(roles, ' 広告運用 ', roles[0].id), '広告運用');
  assert.equal(Model.assertUniqueName(roles, ' CRM '), 'CRM');
  assert.throws(() => Model.createRole(' '));
});

test('全階層の複製が独立し、職種・ブロック・行・フィールドのIDを再発行する', () => {
  const original = populatedRole();
  const before = JSON.stringify(original);
  const copy = Model.cloneRole(original, ' CRM ', NOW);
  assert.equal(copy.name, 'CRM');
  assert.equal(copy.updatedAt, NOW);
  const originalIds = new Set(allIds(original));
  assert.ok(allIds(copy).every(id => !originalIds.has(id)));
  assert.equal(new Set(allIds(copy)).size, allIds(copy).length);
  copy.profile.name = '架空 花子';
  copy.profile.photo.width = 2;
  copy.resume.style.fontSize = 12;
  copy.resume.hiddenFields.push('email');
  copy.resume.blocks[0].rows[0].body = '変更';
  copy.career.blocks[1].fields[0].body = '変更';
  assert.equal(JSON.stringify(original), before);
  assert.throws(() => Model.cloneRole(original, ' '));
});

test('作成ごとに独立した書式・職種と一意なIDを返す', () => {
  const first = Model.createRole('A', NOW);
  const second = Model.createRole('B', NOW);
  const style = Model.defaultStyle();
  style.margin = 25;
  first.resume.style.margin = 20;
  assert.equal(first.career.style.margin, 15);
  assert.equal(second.resume.style.margin, 15);
  assert.equal(Model.defaultStyle().margin, 15);
  const ids = [...allIds(first), ...allIds(second)];
  assert.equal(new Set(ids).size, ids.length);
});
