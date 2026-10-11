const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const Document = require('../src/document.js');
const Model = require('../src/model.js');
const { populatedRole, PNG } = require('./fixtures.js');

const fields = ['kana', 'name', 'birthday', 'addressKana', 'address', 'phone', 'email'];
const groupOf = role => Document.build(role, 'resume').find(block => block.type === 'resume-profile');
const render = block => Document.element(block, new JSDOM('').window.document);

test('7項目と写真を一つの表示グループに投影し、入力モデルを変更しない', () => {
  const role = populatedRole(); role.resume.hiddenFields = [];
  for (const key of fields) role.profile[key] = `値 ${key}\n次行`;
  const before = JSON.stringify(role), group = groupOf(role), node = render(group);
  assert.equal(group.rows.length, 7);
  assert.deepEqual(group.rows.map(row => row.text), fields.map(key => role.profile[key]));
  assert.equal(group.image.dataUrl, PNG);
  assert.notEqual(group.image, role.profile.photo);
  assert.equal(node.children.length, 3);
  assert.equal(node.firstElementChild.className, 'document-resume-header');
  assert.equal(node.lastElementChild.className, 'document-profile-contact');
  assert.ok(node.querySelector('.document-profile-top').classList.contains('has-photo'));
  assert.deepEqual([...node.querySelector('.document-profile-identity').children].map(row => row.dataset.blockId.split('-').at(-1)), ['kana', 'name', 'birthday']);
  assert.equal(node.querySelector('.document-contact-address').children.length, 2);
  assert.equal(node.querySelector('.document-contact-channels').children.length, 2);
  assert.equal(node.querySelectorAll('img').length, 1);
  assert.equal(node.textContent, group.text + group.date + group.rows.map(row => row.heading + row.text).join(''));
  assert.equal(JSON.stringify(role), before);
});

test('写真なし・写真非表示では列の予約を外し、空欄・非表示項目を出力しない', () => {
  for (const hide of [false, true]) {
    const role = populatedRole(); role.profile.address = '隠す住所'; role.resume.hiddenFields.push('address');
    if (hide) role.resume.hiddenFields.push('photo'); else role.profile.photo = null;
    const group = groupOf(role), node = render(group);
    assert.equal(group.image, null);
    assert.equal(group.rows.length, 1);
    assert.ok(!node.querySelector('.document-profile-top').classList.contains('has-photo'));
    assert.equal(node.children.length, 2);
    assert.equal(node.querySelector('img'), null);
    assert.ok(!node.textContent.includes('隠す住所'));
  }
});

test('写真だけの表示を許可し、全非表示では空のグループを作らない', () => {
  const role = populatedRole(); role.resume.hiddenFields = [...fields, 'title', 'date'];
  const group = groupOf(role), node = render(group);
  assert.deepEqual(group.rows, []);
  assert.equal(node.querySelector('.document-profile-identity'), null);
  assert.equal(node.querySelectorAll('img').length, 1);
  role.resume.hiddenFields.push('photo');
  assert.equal(groupOf(role), undefined);
});

test('プロフィールのHTML風文字列をそのまま安全に表示し、不正画像を拒否する', () => {
  const role = populatedRole(); role.profile.name = '<img src=x onerror="alert(1)"> & 👩‍💻';
  role.profile.address = '<script>window.UNSAFE = true</script>\n住所';
  const group = groupOf(role), node = render(group);
  assert.equal(node.querySelector('script'), null);
  assert.equal(node.querySelectorAll('img').length, 1);
  assert.equal(node.querySelector('[data-block-id$="-profile-name"] [data-part="text"]').textContent, role.profile.name);
  assert.ok(node.textContent.includes(role.profile.address));
  assert.throws(() => render({ ...group, image: { dataUrl: 'https://example.invalid/photo.png' } }), /写真の形式/);
});

test('職務経歴書の既存投影・表示クラスには変更を加えない', () => {
  const role = Model.createRole('架空職種'); role.profile.name = '架空 太郎';
  role.profile.photo = { dataUrl: PNG, width: 1, height: 1 };
  role.career.title = '職務経歴書'; role.career.date = '2026年10月10日'; role.career.blocks = [];
  const blocks = Document.build(role, 'career');
  assert.deepEqual(blocks, [
    { id: `${role.id}-career-title`, type: 'career-title', heading: '', text: '職務経歴書', date: '', breakBefore: false, keepWithNext: true, image: null },
    { id: `${role.id}-career-date`, type: 'career-date', heading: '', text: '2026年10月10日', date: '', breakBefore: false, keepWithNext: true, image: null },
    { id: `${role.id}-career-profile-name`, type: 'career-name', heading: '', text: '架空 太郎', date: '', breakBefore: false, keepWithNext: true, image: null }
  ]);
  for (const block of blocks) assert.equal(render(block).className, `document-block document-${block.type}`);
});


test('見出しと日付だけの場合も一度ずつ表示し、非表示項目は出力しない', () => {
  const role = populatedRole(); role.resume.hiddenFields = [...fields, 'photo'];
  role.resume.date = '2026年10月10日現在';
  const group = groupOf(role), node = render(group);
  assert.equal(node.textContent, role.resume.title + role.resume.date);
  assert.equal(node.querySelector('.document-profile-top'), null);
  assert.equal(node.querySelector('.document-profile-contact'), null);
  for (const key of ['title', 'date']) {
    const copy = structuredClone(role); copy.resume.hiddenFields.push(key);
    assert.ok(!render(groupOf(copy)).textContent.includes(role.resume[key]));
  }
});

test('履歴の年月を表示用3列に投影し、自由日付・区切り・以上・手動改ページを保持', () => {
  const role = populatedRole(), section = role.resume.blocks[0];
  section.breakBefore = true;
  section.rows = [
    { id: 'category', date: '', body: '学歴' },
    { id: 'normal', date: '2011年4月', body: '大学入学' },
    { id: 'custom', date: '令和元年春から現在', body: '在籍中' },
    { id: 'end', date: '', body: '以上' },
    { id: 'empty', date: '', body: '' }
  ];
  const before = JSON.stringify(role), blocks = Document.build(role, 'resume');
  const header = blocks.find(block => block.id === section.id);
  assert.equal(header.type, 'resume-table-heading'); assert.equal(header.breakBefore, true); assert.equal(header.keepWithNext, true);
  assert.equal(render(header).textContent, '年月' + section.heading);
  const row = blocks.find(block => block.id === 'normal'), node = render(row);
  assert.equal(row.year, '2011'); assert.equal(row.month, '4'); assert.equal(row.date, '');
  assert.deepEqual([...node.children].map(cell => cell.textContent), ['2011', '4', '大学入学']);
  const custom = render(blocks.find(block => block.id === 'custom'));
  assert.equal(custom.children.length, 2); assert.equal(custom.firstChild.textContent, '令和元年春から現在');
  assert.equal(render(blocks.find(block => block.id === 'category')).dataset.alignment, 'center');
  assert.equal(render(blocks.find(block => block.id === 'end')).dataset.alignment, 'right');
  assert.equal(blocks.some(block => block.id === 'empty'), false);
  assert.equal(JSON.stringify(role), before);
});

test('文章欄のラベルと本文を別の連続ブロックにし、分割対象は実際のテキストノード', () => {
  const role = populatedRole(), section = role.resume.blocks[2];
  section.visible = true; section.breakBefore = true;
  const blocks = Document.build(role, 'resume'), header = blocks.find(block => block.id === section.id), body = blocks.find(block => block.id === `${section.id}-body`);
  assert.equal(header.type, 'resume-text-heading'); assert.equal(header.keepWithNext, true); assert.equal(header.breakBefore, true);
  assert.equal(body.type, 'resume-text'); assert.equal(body.text, section.body);
  for (const block of [header, body]) {
    const part = render(block).querySelector('[data-part]');
    assert.equal(part.firstChild.nodeType, 3); assert.equal(part.childNodes.length, 1);
  }
});

test('姓・名が2語の氏名とふりがなだけを対応させ、区切り空白とモデルを完全保持する', () => {
  for (const [name, kana] of [['山田 一郎', 'やまだ いちろう'], ['山田　一郎', 'やまだ 　いちろう'], ['姓'.repeat(80) + ' 名'.repeat(1), 'せい'.repeat(80) + ' な']]) {
    const role = populatedRole(); role.profile.name = name; role.profile.kana = kana; role.profile.birthday = '2000年1月1日';
    const before = JSON.stringify(role), group = groupOf(role), node = render(group);
    assert.ok(node.querySelector('.document-profile-identity').classList.contains('has-paired-names'));
    for (const field of ['kana', 'name']) {
      const cell = node.querySelector(`[data-block-id$="-profile-${field}"] [data-part="text"]`);
      assert.equal(cell.children.length, 2); assert.equal(cell.textContent, role.profile[field]);
      assert.equal(cell.children[0].textContent + cell.children[1].textContent, role.profile[field]);
      const fallback = render(group.rows.find(row => row.field === field)).querySelector('[data-part="text"]');
      assert.equal(fallback.childNodes.length, 1); assert.equal(fallback.firstChild.nodeType, 3); assert.equal(fallback.textContent, role.profile[field]);
    }
    assert.equal(node.textContent, group.text + group.date + group.rows.map(row => row.heading + row.text).join(''));
    assert.equal(node.querySelector('[data-block-id$="-profile-birthday"] [data-part="text"]').firstChild.nodeType, 3);
    assert.equal(JSON.stringify(role), before);
  }
});

test('未区切り・複数語・改行・片方非表示の名前は推測で分割しない', () => {
  for (const [name, kana, hidden] of [
    ['山田一郎', 'やまだ いちろう'], ['山田 一郎', 'やまだいちろう'],
    ['A B C', 'えー びー しー'], ['山田\n一郎', 'やまだ いちろう'],
    [' 山田 一郎', 'やまだ いちろう'], ['山田 一郎', 'やまだ いちろう', 'kana'],
    ['山田 一郎', 'やまだ いちろう', 'name']
  ]) {
    const role = populatedRole(); role.profile.name = name; role.profile.kana = kana;
    if (hidden) role.resume.hiddenFields.push(hidden);
    const group = groupOf(role), node = render(group);
    assert.equal(node.querySelector('.has-paired-names'), null);
    for (const field of ['kana', 'name']) {
      const cell = node.querySelector(`[data-block-id$="-profile-${field}"] [data-part="text"]`);
      if (field === hidden) assert.equal(cell, null);
      else { assert.equal(cell.textContent, role.profile[field]); assert.equal(cell.firstChild.nodeType, 3); }
    }
  }
});

test('通常氏名とかなのラベル列を揃え、対応する姓・名の列はsubgridで共有する', () => {
  const { readFileSync } = require('node:fs');
  const dom = new JSDOM('<style>' + readFileSync(require.resolve('../styles/document.css'), 'utf8') + '</style><article class="document-resume"></article>');
  const role = populatedRole(); role.profile.name = '山田 一郎'; role.profile.kana = 'やまだ いちろう';
  const group = groupOf(role), node = Document.element(group, dom.window.document); dom.window.document.querySelector('article').append(node);
  const style = node => dom.window.getComputedStyle(node);
  assert.equal(style(node.querySelector('.has-paired-names')).display, 'grid');
  for (const field of ['name', 'kana']) {
    const row = node.querySelector(`[data-block-id$="-profile-${field}"]`);
    assert.equal(style(row).gridTemplateColumns, 'subgrid');
    assert.equal(style(row.lastChild).gridTemplateColumns, 'subgrid');
    assert.equal(style(row.lastChild.firstChild).whiteSpace, 'break-spaces');
  }
  role.profile.kana = 'やまだいちろう';
  node.replaceWith(Document.element(groupOf(role), dom.window.document));
  for (const field of ['name', 'kana']) assert.equal(style(dom.window.document.querySelector(`[data-block-id$="-profile-${field}"]`)).gridTemplateColumns, '15mm minmax(0, 1fr)');
});
