const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Backup = require('../src/backup.js');
const Model = require('../src/model.js');

test('公開用の見本JSONを読み込め、既定の書類と同じ項目を持つ', () => {
  const text = fs.readFileSync(path.join(__dirname, '../examples/sample.json'), 'utf8');
  const [role] = Backup.merge([], Backup.decode(text));
  const fresh = Model.createRole('比較用');
  const shape = document => document.blocks.map(block => [block.kind, block.heading]);
  assert.deepEqual(Object.keys(role.profile).sort(), Object.keys(fresh.profile).sort());
  for (const kind of ['resume', 'career']) assert.deepEqual(shape(role[kind]), shape(fresh[kind]));
});
