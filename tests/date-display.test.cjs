const test = require('node:test');
const assert = require('node:assert/strict');
const Document = require('../src/document.js');
const Model = require('../src/model.js');

function shown(birthday, date) {
  const role = Model.createRole('日付確認');
  role.profile.birthday = birthday; role.resume.date = date; role.career.date = date;
  const before = JSON.stringify(role);
  const profile = Document.build(role, 'resume').find(block => block.type === 'resume-profile');
  const career = Document.build(role, 'career').find(block => block.type === 'career-date');
  assert.equal(JSON.stringify(role), before);
  return [profile.rows.find(row => row.field === 'birthday')?.text, profile.date, career?.text];
}

test('生年月日と作成日を年月日で表示し、保存データは変えない', () => {
  assert.deepEqual(shown('1995-04-01', '2026-12-26'), ['1995年4月1日', '2026年12月26日', '2026年12月26日']);
});

test('自由形式の日付はそのまま、空欄は表示しない', () => {
  assert.deepEqual(shown('平成7年4月1日', '2026年1月'), ['平成7年4月1日', '2026年1月', '2026年1月']);
  assert.deepEqual(shown('', ''), [undefined, '', undefined]);
});
