const Model = require('../src/model.js');

const NOW = '2026-10-10T00:00:00.000Z';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=';

function populatedRole(name = '広告運用') {
  const role = Model.createRole(name, NOW);
  role.profile.name = '架空 太郎';
  role.profile.photo = { dataUrl: PNG, width: 1, height: 1 };
  role.resume.hiddenFields = ['phone'];
  role.resume.blocks[0].rows[0].body = '架空大学\n卒業';
  role.resume.blocks[2].body = '<script>alert("fiction")</script>\n👩🏽‍💻が';
  role.resume.blocks[2].visible = false;
  role.career.blocks[1].company = '架空株式会社';
  role.career.blocks[1].fields[0].body = '架空業務';
  role.career.blocks[1].fields[1].visible = false;
  role.career.blocks[2].breakBefore = true;
  return role;
}

function allIds(role) {
  const ids = [role.id];
  for (const document of [role.resume, role.career]) {
    for (const block of document.blocks) {
      ids.push(block.id);
      for (const entry of block.rows || block.fields || []) ids.push(entry.id);
    }
  }
  return ids;
}

function longRole() {
  const role = populatedRole('長文確認');
  role.resume.title = '長いタイトル👩‍💻か\u3099'.repeat(60);
  role.resume.date = '自由形式の日付'.repeat(90);
  role.profile.address = '住所の長文\n'.repeat(160);
  role.resume.blocks[0].heading = '長い見出し'.repeat(220);
  role.resume.blocks[0].rows[0] = { ...role.resume.blocks[0].rows[0], date: '年月👩‍💻'.repeat(280), body: '漢字👩‍💻か\u3099\nhttps://example.invalid/'.repeat(280) };
  return role;
}

module.exports = { NOW, PNG, populatedRole, allIds, longRole };
