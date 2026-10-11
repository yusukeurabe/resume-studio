const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Model = require('../src/model.js');
const Backup = require('../src/backup.js');
const { NOW, populatedRole, allIds } = require('./fixtures.js');

function raw() { return JSON.parse(Backup.encode([populatedRole()])); }

test('全情報をバージョン付きJSONで往復し、参照を共有しない', () => {
  const roles = [populatedRole()];
  const encoded = Backup.encode(roles);
  assert.deepEqual(JSON.parse(encoded), { format: 'resume-studio', version: 1, roles });
  const decoded = Backup.decode(encoded);
  assert.deepEqual(decoded, roles);
  decoded[0].profile.photo.width = 4;
  assert.equal(roles[0].profile.photo.width, 1);
  assert.deepEqual(Backup.decode(Backup.encode([])), []);
});

test('読み込み追加で既存データを変更せず名前と全IDの重複を解消する', () => {
  const existing = [populatedRole(), Model.createRole('広告運用 (2)', NOW)];
  const imported = [populatedRole(), populatedRole(), Model.createRole('CRM', NOW)];
  const before = JSON.stringify({ existing, imported });
  const merged = Backup.merge(existing, imported, NOW);
  assert.deepEqual(merged.map(role => role.name), ['広告運用', '広告運用 (2)', '広告運用 (3)', '広告運用 (4)', 'CRM']);
  assert.deepEqual(merged.slice(0, 2), existing);
  assert.equal(JSON.stringify({ existing, imported }), before);
  const ids = merged.flatMap(allIds);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(merged.slice(2).every(role => role.updatedAt === NOW));
  merged[2].profile.photo.width = 2;
  assert.equal(imported[0].profile.photo.width, 1);
});

test('不正JSON・ルート・バージョンを拒否する', () => {
  for (const value of ['{', 'null', '[]', '{}', '"string"']) assert.throws(() => Backup.decode(value));
  for (const mutate of [r => r.format = 'other', r => r.version = 2, r => r.version = '1', r => r.roles = {}, r => delete r.roles]) {
    const value = raw(); mutate(value); assert.throws(() => Backup.decode(JSON.stringify(value)));
  }
  assert.throws(() => Backup.decode(null));
});

test('必須構造・型・数値範囲を厳密に検証する', () => {
  const mutations = [
    r => delete r.name, r => r.name = ' ', r => r.id = '', r => r.updatedAt = 1,
    r => delete r.profile.email, r => r.profile = [], r => r.profile.name = 1,
    r => r.resume = null, r => r.resume.title = null, r => r.career.date = {},
    r => r.resume.hiddenFields = [false], r => r.resume.blocks = {},
    r => r.resume.style.fontSize = 8.9, r => r.resume.style.fontSize = 14.1,
    r => r.resume.style.lineHeight = 1.1, r => r.resume.style.lineHeight = 2.1,
    r => r.resume.style.margin = 9, r => r.resume.style.margin = 26,
    r => r.resume.style.fontSize = '10.5', r => delete r.career.style.margin,
    r => r.resume.blocks[0].kind = 'unknown', r => r.resume.blocks[0].visible = 'false',
    r => r.resume.blocks[0].breakBefore = 0, r => delete r.resume.blocks[0].heading,
    r => r.resume.blocks[0].rows[0].body = {}, r => r.resume.blocks[0].rows[0].date = 1,
    r => r.resume.blocks[2].body = [], r => r.career.blocks[1].company = 1,
    r => delete r.career.blocks[1].period, r => r.career.blocks[1].position = null,
    r => r.career.blocks[1].fields[0].label = false,
    r => r.career.blocks[1].fields[0].body = 0, r => r.career.blocks[1].fields[0].visible = null
  ];
  for (const mutate of mutations) {
    const value = raw(); mutate(value.roles[0]);
    assert.throws(() => Backup.decode(JSON.stringify(value)), mutate.toString());
  }
});

test('ID重複を職種・ブロック・行・会社フィールドの全体で拒否する', () => {
  for (const mutate of [
    r => r.roles.push(r.roles[0]),
    r => r.roles[0].resume.blocks[0].id = r.roles[0].id,
    r => r.roles[0].resume.blocks[0].rows[0].id = r.roles[0].career.blocks[0].id,
    r => r.roles[0].career.blocks[1].fields[0].id = r.roles[0].resume.blocks[0].rows[0].id
  ]) {
    const value = raw(); mutate(value); assert.throws(() => Backup.decode(JSON.stringify(value)), /ID/);
  }
});

test('同名職種を含むバックアップも追加時に連番で扱う', () => {
  const imported = Backup.decode(Backup.encode([populatedRole(), populatedRole()]));
  assert.deepEqual(Backup.merge([], imported, NOW).map(r => r.name), ['広告運用', '広告運用 (2)']);
});

test('不正な追加データは全件拒否し既存職種も読み込み元も変更しない', () => {
  const existing = [populatedRole()];
  const incoming = [populatedRole('CRM'), populatedRole('制作')];
  incoming[1].resume.blocks[2].body = false;
  const before = JSON.stringify({ existing, incoming });
  assert.throws(() => Backup.merge(existing, incoming, NOW));
  assert.equal(JSON.stringify({ existing, incoming }), before);
});

test('書き出し時も非有限数や不正な型をJSON変換前に拒否する', () => {
  for (const value of [NaN, Infinity, -Infinity, undefined, null]) {
    const role = populatedRole();
    role.resume.style.fontSize = value;
    assert.throws(() => Backup.encode([role]));
  }
});

test('HTTP参照・不正base64・不正な画像型と寸法を拒否する', () => {
  const roles = [populatedRole()];
  const before = JSON.stringify(roles);
  for (const dataUrl of ['https://invalid.example/photo.png', 'data:image/svg+xml;base64,PHN2Zy8+', 'data:image/png;base64,', 'data:image/png;base64,%%%%', 'data:image/png;base64,AAA', 'data:image/png;base64,AA=A', 'data:image/png;base64,AB==', 'data:image/jpg;base64,AAAA', 'data:image/png;base64,AAAA\n']) {
    const value = raw(); value.roles[0].profile.photo.dataUrl = dataUrl;
    assert.throws(() => Backup.decode(JSON.stringify(value)), dataUrl);
  }
  for (const dimensions of [{ width: 0, height: 1 }, { width: 1, height: -1 }, { width: 1.5, height: 1 }, { width: '1', height: 1 }, { width: 1 }]) {
    const value = raw(); value.roles[0].profile.photo = { dataUrl: roles[0].profile.photo.dataUrl, ...dimensions };
    assert.throws(() => Backup.decode(JSON.stringify(value)));
  }
  assert.equal(JSON.stringify(roles), before);
});

test('未知キーを採用せず、長いテキスト・HTML表記・非表示値を保持する', () => {
  const value = raw();
  value.roles[0].resume.blocks[2].body = '<img src="https://invalid.example/x">\n' + '長文👩🏽‍💻'.repeat(10000);
  value.roles[0].profile.__proto__ = { polluted: true };
  Object.defineProperty(value.roles[0], '__proto__', { value: { polluted: true }, enumerable: true });
  value.roles[0].profile.constructor = { prototype: { polluted: true } };
  const decoded = Backup.decode(JSON.stringify(value));
  assert.equal(Object.hasOwn(decoded[0], '__proto__'), false);
  assert.equal(Object.hasOwn(decoded[0].profile, 'constructor'), false);
  assert.equal({}.polluted, undefined);
  assert.equal(decoded[0].resume.blocks[2].body, value.roles[0].resume.blocks[2].body);
  assert.equal(decoded[0].resume.blocks[2].visible, false);
});

test('書式範囲の端点を受け入れる', () => {
  for (const style of [{ fontSize: 9, lineHeight: 1.2, margin: 10 }, { fontSize: 14, lineHeight: 2, margin: 25 }]) {
    const value = raw(); value.roles[0].resume.style = style;
    assert.deepEqual(Backup.decode(JSON.stringify(value))[0].resume.style, style);
  }
});

test('通常のscript読み込みでResumeStudio.ModelとBackupを公開する', () => {
  const context = vm.createContext({});
  for (const file of ['model', 'backup']) vm.runInContext(fs.readFileSync(require.resolve(`../src/${file}.js`), 'utf8'), context);
  assert.equal(typeof context.ResumeStudio.Model.createRole, 'function');
  assert.equal(typeof context.ResumeStudio.Backup.decode, 'function');
  assert.equal(context.ResumeStudio.Backup.decode(context.ResumeStudio.Backup.encode([context.ResumeStudio.Model.createRole('CRM')]))[0].name, 'CRM');
});
