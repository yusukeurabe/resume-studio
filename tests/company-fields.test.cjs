const test = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../src/model.js');
const Backup = require('../src/backup.js');
const Document = require('../src/document.js');

const company = role => role.career.blocks.find(block => block.kind === 'company');
const roundTrip = role => Backup.decode(Backup.encode([role]))[0];
function legacy() {
  const role = Model.createRole('架空の職種');
  delete company(role).companyOverview;
  delete company(role).companyOverviewVisible;
  return role;
}

test('会社概要は空欄・表示ありで作成し、旧データの欠落プロパティも補完する', () => {
  for (const role of [Model.createRole('新規'), roundTrip(legacy())]) {
    assert.equal(company(role).companyOverview, '');
    assert.equal(company(role).companyOverviewVisible, true);
    assert.equal(company(role).fields.length, 2);
  }
});

test('旧先頭の無題概要を全文・表示状態のまま移し、二度の正規化で変えない', () => {
  for (const colon of [':', '：']) for (const visible of [true, false]) {
    const role = legacy();
    const body = `事業内容${colon}架空の事業\r\n資本金：1,000万円\n従業員数：10名\nその他：全文を保持👩🏽‍💻  `;
    Object.assign(company(role).fields[0], { label: '', body, visible });
    const before = structuredClone(role);
    const normalized = roundTrip(role);
    assert.equal(company(normalized).companyOverview, body);
    assert.equal(company(normalized).companyOverviewVisible, visible);
    assert.deepEqual(company(normalized).fields, [company(role).fields[1]]);
    assert.deepEqual(roundTrip(normalized), normalized);
    assert.deepEqual(role, before);
    const raw = JSON.stringify({ format: 'resume-studio', version: 1, roles: [role] });
    assert.deepEqual(Backup.decode(raw)[0], normalized);
  }
});

test('条件が曖昧な旧項目や既存概要は動かさず、空文字の既存概要も上書きしない', () => {
  const cases = [
    role => Object.assign(company(role).fields[0], { label: '会社概要', body: '事業内容：残す' }),
    role => Object.assign(company(role).fields[0], { label: '', body: '資本金：残す' }),
    role => Object.assign(company(role).fields[0], { label: ' ', body: '事業内容：残す' }),
    role => Object.assign(company(role).fields[0], { label: '', body: ' 事業内容：残す' }),
    role => Object.assign(company(role).fields[1], { label: '', body: '事業内容：2番目は残す' }),
    ...['', 'すでに入力済み'].map(overview => role => {
      company(role).companyOverview = overview;
      Object.assign(company(role).fields[0], { label: '', body: '事業内容：残す' });
    })
  ];
  for (const arrange of cases) {
    const role = legacy(); arrange(role);
    const normalized = roundTrip(role);
    assert.deepEqual(company(normalized).fields, company(role).fields);
    assert.equal(company(normalized).companyOverview, company(role).companyOverview || '');
  }
});

test('会社概要と小見出し0件は往復・複製・マージで保持し不正型を拒否する', () => {
  const role = Model.createRole('概要');
  Object.assign(company(role), { companyOverview: '会社概要\n全文', companyOverviewVisible: false, fields: [] });
  assert.deepEqual(roundTrip(role), role);
  const copy = Model.cloneRole(role, '複製');
  const merged = Backup.merge([role], [role]);
  for (const other of [copy, merged[1]]) {
    assert.equal(company(other).companyOverview, '会社概要\n全文');
    assert.equal(company(other).companyOverviewVisible, false);
    assert.deepEqual(company(other).fields, []);
    assert.notEqual(company(other).id, company(role).id);
  }
  company(copy).companyOverview = '変更';
  assert.equal(company(role).companyOverview, '会社概要\n全文');
  for (const [key, value] of [['companyOverview', null], ['companyOverview', 1], ['companyOverview', undefined], ['companyOverviewVisible', 'false'], ['companyOverviewVisible', null]]) {
    const invalid = structuredClone(role); company(invalid)[key] = value;
    assert.throws(() => Backup.encode([invalid]), new RegExp(key));
  }
});

test('出力概要は役職直後・小見出し前の通常本文で、非表示・空欄では除外する', () => {
  const role = Model.createRole('出力');
  const block = company(role);
  Object.assign(block, { company: '架空株式会社', period: '2026年', position: '架空部', companyOverview: '事業内容：架空\n資本金：1円' });
  block.fields[0].body = '架空業務';
  const before = structuredClone(role);
  const output = Document.build(role, 'career');
  const position = output.findIndex(entry => entry.id === `${block.id}-position`);
  assert.equal(output[position + 1].id, `${block.id}-overview`);
  assert.equal(output[position + 1].type, 'paragraph');
  assert.equal(output[position + 1].heading, '');
  assert.equal(output[position + 1].text, block.companyOverview);
  assert.equal(output[position + 2].id, block.fields[0].id);
  assert.deepEqual(role, before);
  block.companyOverviewVisible = false;
  assert.ok(!Document.build(role, 'career').some(entry => entry.id === `${block.id}-overview`));
  block.companyOverviewVisible = true; block.companyOverview = '';
  assert.ok(!Document.build(role, 'career').some(entry => entry.id === `${block.id}-overview`));
});
