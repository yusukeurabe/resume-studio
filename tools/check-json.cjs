// Validates a data file with the same checks the app runs on import (photo decoding excepted).
// Usage: node tools/check-json.cjs <file.json>
const fs = require('node:fs');
const Backup = require('../src/backup.js');

const file = process.argv[2];
if (!file) {
  console.error('使い方: node tools/check-json.cjs <JSONファイル>');
  process.exit(2);
}
try {
  const roles = Backup.decode(fs.readFileSync(file, 'utf8'));
  if (!roles.length) throw new Error('職種が1件もありません。');
  console.log(`OK: ${roles.length}件の職種を読み込めます（${roles.map(role => role.name).join('、')}）`);
} catch (error) {
  console.error(`NG: ${error.message}`);
  process.exit(1);
}
