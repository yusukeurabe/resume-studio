const test = require('node:test');
const assert = require('node:assert/strict');
const Pages = require('../src/pagination.js');
const Document = require('../src/document.js');
const { populatedRole, longRole } = require('./fixtures.js');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const units = text => [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(text)].length;

test('絵文字・結合文字・改行・長いURLを壊さず全入力を保持して停止する', () => {
  const input = '漢字👩‍💻か\u3099\n' + 'https://example.invalid/'.repeat(50);
  let remaining = input;
  const chunks = [];
  while (remaining) {
    const [head, tail] = Pages.splitText(remaining, text => units(text) <= 17);
    assert.ok(head.length > 0);
    assert.ok(tail.length < remaining.length);
    assert.equal(units(head), Math.min(17, units(remaining)));
    chunks.push(head); remaining = tail;
  }
  assert.equal(chunks.join(''), input);
});

test('空文字・全体収容・単一書記素・収容不能の境界', () => {
  assert.deepEqual(Pages.splitText('', () => false), ['', '']);
  assert.deepEqual(Pages.splitText('👩🏽‍💻か\u3099\r\n', () => true), ['👩🏽‍💻か\u3099\r\n', '']);
  assert.deepEqual(Pages.splitText('👩🏽‍💻か\u3099', text => units(text) <= 1), ['👩🏽‍💻', 'か\u3099']);
  assert.throws(() => Pages.splitText('一', () => false), RangeError);
});

test('可変容量で長い本文を分割しても欠落・重複しない', () => {
  for (const capacity of [1, 2, 7, 31, 4096]) {
    const input = '🇯🇵👨‍👩‍👧‍👦か\u3099\n\nhttps://example.invalid/ '.repeat(40);
    let rest = input, joined = '', count = 0;
    while (rest) {
      const [head, tail] = Pages.splitText(rest, text => units(text) <= capacity);
      joined += head; rest = tail;
      assert.ok(++count <= units(input));
    }
    assert.equal(joined, input);
  }
});

test('Documentは表示設定に従い空任意ブロックを除外し、モデルを変更しない', () => {
  const role = populatedRole();
  role.profile.phone = '非表示の電話'; role.profile.address = '住所'.repeat(300);
  role.resume.blocks[0].rows[0].date = '2026年10月';
  role.resume.blocks[0].breakBefore = true;
  const before = JSON.stringify(role);
  const blocks = Document.build(role, 'resume');
  assert.equal(JSON.stringify(role), before);
  assert.equal(blocks.some(block => block.text === '非表示の電話'), false);
  assert.equal(blocks.some(block => block.text.includes('<script>')), false);
  assert.equal(blocks.some(block => block.heading === '本人希望'), false);
  assert.equal(blocks.find(block => block.type === 'resume-profile').rows.find(block => block.id.endsWith('address')).text, role.profile.address);
  assert.equal(blocks.find(block => block.id === role.resume.blocks[0].id).breakBefore, true);
  assert.equal(blocks.find(block => block.type === 'resume-row').year, '2026');
  assert.equal(blocks.find(block => block.type === 'resume-row').month, '10');
  for (const block of blocks) assert.deepEqual(Object.keys(block).sort(), ['id', 'type', 'heading', 'text', 'date', 'breakBefore', 'keepWithNext', 'image', 'layout', ...(block.type === 'resume-profile' ? ['rows'] : block.type === 'resume-row' ? ['year', 'month', 'customDate', 'alignment'] : [])].sort());
});

test('長い見出し・日付・セルをそのまま渡し、会社の非表示小見出しを省く', () => {
  const role = longRole();
  const before = JSON.stringify(role);
  const blocks = Document.build(role, 'resume');
  assert.equal(blocks.find(block => block.type === 'resume-profile').text, role.resume.title);
  assert.equal(blocks.find(block => block.type === 'resume-profile').date, role.resume.date);
  assert.equal(blocks.find(block => block.type === 'resume-row').text, role.resume.blocks[0].rows[0].body);
  const career = Document.build(role, 'career');
  assert.equal(career.some(block => block.heading === '実績'), false);
  assert.equal(career.some(block => block.text === role.career.blocks[1].company), true);
  assert.equal(JSON.stringify(role), before);
  role.resume.hiddenFields.push('title', 'date', 'name', 'photo');
  assert.equal(Document.build(role, 'resume').some(block => block.type === 'title' || block.type === 'photo' || block.id.endsWith('profile-name') || block.id.endsWith('resume-date')), false);
});

// Fixed-height DOM stub checks grouping/progress only, not browser typography.
async function renderBlocks(blocks, height, options = {}) {
  class Node {
    constructor() { this.children = []; this.style = { setProperty() {} }; this.value = ''; }
    append(...nodes) { for (const node of nodes) { node.remove(); node.parentNode = this; this.children.push(node); } }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this); this.parentNode = null; }
    replaceChildren(...nodes) { for (const child of [...this.children]) child.remove(); this.append(...nodes); }
    setAttribute() {}
    get childElementCount() { return this.children.length; }
    get textContent() { return this.value + this.children.map(node => node.textContent).join(''); }
    set textContent(value) { this.value = value; }
    querySelector(selector) { return selector === 'img' ? this.image || null : selector.startsWith('[data-part=') ? { firstChild: {} } : this.children.find(node => selector === `.${node.className}`) || null; }
    getBoundingClientRect() {
      const top = this.parentNode ? this.parentNode.children.slice(0, this.parentNode.children.indexOf(this)).reduce((sum, node) => sum + (node.height || 0), 0) : 0;
      const height = this.className === 'document-body' ? 100 : this.height || 0;
      return { top, bottom: top + height, right: 100, width: 100, height };
    }
  }
  const document = { createElement: () => new Node(), createRange: () => ({ setStart(node, offset) { this.offset = offset; }, setEnd() {}, getClientRects() { return [{ top: this.offset * 5 }]; } }) };
  const container = new Node(); container.ownerDocument = document;
  const DocumentStub = { element(block) {
    const node = new Node();
    node.height = height(block);
    node.textContent = block.type === 'resume-profile' ? block.text + block.date + block.rows.map(row => row.heading + row.text).join('') : block.type === 'resume-row' ? (block.customDate ? block.date : block.year + block.month) + block.text : block.type === 'profile' ? block.heading + block.text : block.heading || block.date + block.text;
    if (block.image) node.image = { decode: options.decode || (() => Promise.resolve()) };
    node.id = block.id; node.block = block; return node;
  } };
  const sandbox = { module: { exports: {} }, require: () => DocumentStub, Intl, DOMException, requestAnimationFrame: resolve => resolve() };
  vm.createContext(sandbox); vm.runInContext(readFileSync(require.resolve('../src/pagination.js'), 'utf8'), sandbox);
  const result = await sandbox.module.exports.render({ blocks, style: options.style || { fontSize: 10.5, lineHeight: 1.5, margin: 15 }, container, signal: options.signal });
  const fragments = container.children.map(page => page.querySelector('.document-body').children.map(node => ({ id: node.id, text: node.textContent })));
  return { projected: container.children.flatMap(page => page.querySelector('.document-body').children.map(node => node.block)), result, blocks, pages: fragments.map(page => page.map(node => node.id)), fragments };
}

async function renderHeadingChain(count, breakBefore = false, splitChild = false) {
  const block = (id, type, keepWithNext) => ({ id, type, text: type === 'paragraph' ? id : '', heading: type === 'heading' ? id : '', date: '', image: null, breakBefore: false, keepWithNext });
  const blocks = splitChild
    ? [block('parent', 'heading', true), { ...block('child', 'heading', true), heading: 'ABCDEFGHIJKL' }, block('body', 'paragraph', false)]
    : [block('filler', 'paragraph', false), ...Array.from({ length: count }, (_, index) => block(`heading${index}`, 'heading', true)), block('body', 'paragraph', false)];
  blocks[2].breakBefore = breakBefore;
  return renderBlocks(blocks, block => block.id === 'filler' ? 50 : splitChild && block.id === 'child' ? 15 + block.heading.length * 5 : splitChild && block.id === 'body' ? 10 : 20);
}

const rowBlock = (id, type, text, keepWithNext = false) => ({ id, type, text: type === 'heading' ? '' : text, heading: type === 'heading' ? text : '', date: '', image: null, breakBefore: false, keepWithNext });

test('新しいページに収まる通常行は残りの余白で分割せず全体を送る', async () => {
  const blocks = [rowBlock('filler', 'paragraph', '前文'), rowBlock('row', 'row', 'ABC')];
  const { fragments, result } = await renderBlocks(blocks, block => block.id === 'filler' ? 80 : block.text.length * 10);
  assert.deepEqual(fragments, [[{ id: 'filler', text: '前文' }], [{ id: 'row', text: 'ABC' }]]);
  assert.equal(result.textContent, '前文ABC');
});

test('通常行と前置見出し列が新しいページに収まる場合は全体を送る', async () => {
  for (const count of [1, 2]) {
    const blocks = [rowBlock('filler', 'paragraph', '前文'), ...Array.from({ length: count }, (_, index) => rowBlock(`heading${index}`, 'heading', `見出し${index}`, true)), rowBlock('row', 'row', 'ABC')];
    const { pages, fragments, result } = await renderBlocks(blocks, block => block.id === 'filler' ? 80 - count * 10 : block.type === 'heading' ? 10 : block.text.length * 10);
    assert.deepEqual(pages, [['filler'], [...blocks.slice(1).map(block => block.id)]]);
    assert.deepEqual(fragments.flat().filter(node => node.id === 'row'), [{ id: 'row', text: 'ABC' }]);
    assert.equal(result.textContent, blocks.map(block => block.heading || block.text).join(''));
  }
});

test('1ページを超える行は見出しの次行を保ち、文字と日付を重複なく分割する', async () => {
  const blocks = [rowBlock('filler', 'paragraph', '前文'), rowBlock('heading', 'heading', '見出し', true), { ...rowBlock('row', 'row', 'ABCDEFGHIJKLM'), date: '日付' }];
  const { pages, fragments, result } = await renderBlocks(blocks, block => block.id === 'filler' ? 60 : block.type === 'heading' ? 10 : Math.max(block.text.length, block.date.length) * 10);
  assert.deepEqual(pages, [['filler', 'heading', 'row'], ['row']]);
  assert.equal(fragments.flat().filter(node => node.id === 'row').map(node => node.text).join(''), '日付ABCDEFGHIJKLM');
  assert.equal(result.textContent, '前文見出し日付ABCDEFGHIJKLM');
});

test('見出しと行の合計が1ページを超える場合は孤立を避けて行を分割する', async () => {
  const blocks = [rowBlock('heading', 'heading', '見出し', true), rowBlock('row', 'row', 'ABCDEFGHIJ')];
  const { pages, fragments, result } = await renderBlocks(blocks, block => block.type === 'heading' ? 20 : block.text.length * 10);
  assert.deepEqual(pages, [['heading', 'row'], ['row']]);
  assert.deepEqual(fragments.map(page => page.filter(node => node.id === 'row').map(node => node.text).join('')), ['ABCDEFGH', 'IJ']);
  assert.equal(result.textContent, '見出しABCDEFGHIJ');
});

test('連続見出しと最初の本文行をまとめて次ページへ送る', async () => {
  const { pages, result } = await renderHeadingChain(2);
  assert.deepEqual(pages, [['filler'], ['heading0', 'heading1', 'body']]);
  assert.equal(result.textContent, 'fillerheading0heading1body');
});

test('1ページを超える見出し列も入力を消費して停止し、手動改ページを維持する', async () => {
  const { pages, blocks, result } = await renderHeadingChain(9);
  assert.ok(pages.length > 1 && pages.length <= blocks.length);
  assert.ok(pages.every(page => page.length > 0 && page.length <= 5));
  assert.equal(result.textContent, blocks.map(block => block.heading || block.text).join(''));
  const manual = await renderHeadingChain(2, true);
  assert.deepEqual(manual.pages, [['filler', 'heading0'], ['heading1', 'body']]);
});

test('親20・子75（先頭20）・本文10の見出し列は子を分割して両端の孤立を防ぐ', async () => {
  const { pages, fragments, result } = await renderHeadingChain(2, false, true);
  assert.deepEqual(pages, [['parent', 'child'], ['child', 'body']]);
  assert.ok(fragments[0][1].text.length > 0 && fragments[1][0].text.length > 0);
  assert.equal(fragments.flat().filter(node => node.id === 'child').map(node => node.text).join(''), 'ABCDEFGHIJKL');
  assert.equal(result.textContent, 'parentABCDEFGHIJKLbody');
});

const profileGroup = () => ({ ...rowBlock('profile', 'resume-profile', ''), rows: [{ ...rowBlock('name', 'profile', '太郎'), heading: '氏名' }], image: { dataUrl: 'data:image/png;base64,YQ==' } });

test('写真付きプロフィールはタイトル・日付と一緒に次ページへ送り、分割しない', async () => {
  const group = profileGroup();
  const blocks = [rowBlock('filler', 'paragraph', '前'), rowBlock('title', 'title', '履歴書', true), rowBlock('date', 'resume-date', '日付', true), group];
  const before = JSON.stringify(blocks);
  for (const style of [{ fontSize: 9, lineHeight: 1.2, margin: 10 }, { fontSize: 14, lineHeight: 2, margin: 25 }]) {
    let decoded = 0;
    const result = await renderBlocks(blocks, block => block.id === 'filler' ? 50 : block.type === 'resume-profile' ? 60 : 10, { style, decode: async () => { decoded++; } });
    assert.deepEqual(result.pages, [['filler'], ['title', 'date', 'profile']]);
    assert.equal(result.result.textContent, '前履歴書日付氏名太郎');
    assert.ok(decoded >= 2);
  }
  assert.equal(JSON.stringify(blocks), before);
});

test('単独なら1ページに収まるプロフィールは空白ページを作らず原子単位で送る', async () => {
  const blocks = [rowBlock('title', 'title', '題', true), rowBlock('date', 'resume-date', '日', true), profileGroup()];
  const result = await renderBlocks(blocks, block => block.type === 'resume-profile' ? 90 : 10);
  assert.equal(result.pages.flat().filter(id => id === 'profile').length, 1);
  assert.ok(result.pages.every(page => page.length));
  assert.equal(result.result.textContent, '題日氏名太郎');
});

test('1ページを超えるプロフィールは行と写真に展開し、全文と写真を一度だけ保持する', async () => {
  const group = profileGroup(); group.rows[0].text = 'A👩‍💻か\u3099\n'.repeat(12);
  const blocks = [rowBlock('title', 'title', '題', true), rowBlock('date', 'resume-date', '日', true), group];
  const before = JSON.stringify(blocks);
  const result = await renderBlocks(blocks, block => block.type === 'resume-profile' ? 300 : block.type === 'photo' ? 40 : block.type === 'profile' ? Math.max(units(block.text), units(block.heading)) * 5 : 10);
  assert.equal(result.result.textContent, '題日氏名' + group.rows[0].text);
  assert.equal(result.pages.flat().filter(id => id === 'profile-photo').length, 1);
  assert.ok(!result.pages.flat().includes('profile'));
  assert.ok(result.pages.every(page => page.length));
  assert.equal(JSON.stringify(blocks), before);
});

test('プロフィールの写真デコード失敗と中断を描画前に返す', async () => {
  await assert.rejects(renderBlocks([profileGroup()], () => 40, { decode: async () => { throw new Error('broken'); } }), /写真を描画できません/);
  const controller = new AbortController();
  await assert.rejects(renderBlocks([profileGroup()], () => 40, { signal: controller.signal, decode: () => { controller.abort(); return Promise.resolve(); } }), { name: 'AbortError' });
});


test('内包したタイトル・日付・全表示項目は巨大プロフィールの展開後も一度ずつ残る', async () => {
  const role = populatedRole(); role.resume.date = '2026年10月10日'; role.profile.kana = 'かな'; role.profile.address = '住所'.repeat(50); role.profile.email = 'a@example.invalid';
  const group = Document.build(role, 'resume').find(block => block.type === 'resume-profile');
  const before = JSON.stringify(group);
  const { result, pages } = await renderBlocks([group], block => block.type === 'resume-profile' ? 500 : block.type === 'photo' ? 40 : Math.max(units(block.text), units(block.heading)) * 4);
  assert.equal(result.textContent, group.text + group.date + group.rows.map(row => row.heading + row.text).join(''));
  assert.equal(pages.flat().filter(id => id === `${group.id}-photo`).length, 1);
  assert.equal(JSON.stringify(group), before);
});

test('3列履歴の年・月・本文と自由日付を各セルで欠落・重複なく分割する', async () => {
  for (const date of ['2011年4月', '自由形式👩‍💻'.repeat(20)]) {
    const role = populatedRole(); role.resume.blocks[0].rows[0].date = date; role.resume.blocks[0].rows[0].body = '本文👩‍💻'.repeat(40);
    const row = Document.build(role, 'resume').find(block => block.type === 'resume-row');
    const { projected, pages } = await renderBlocks([row], block => Math.max(units(block.year), units(block.month), units(block.date), units(block.text)) * 5);
    for (const key of ['year', 'month', 'date', 'text']) assert.equal(projected.map(block => block[key]).join(''), row[key]);
    assert.ok(pages.length > 1); assert.ok(pages.every(page => page.length));
  }
});

test('新しい表見出しは通常行と一緒に送り、文章欄も全文を保持して分割する', async () => {
  const header = { ...rowBlock('table', 'heading', '学歴・職歴', true), type: 'resume-table-heading' };
  const row = { ...rowBlock('history', 'resume-row', 'ABC'), year: '2011', month: '4', customDate: false };
  const table = await renderBlocks([rowBlock('filler', 'paragraph', '前'), header, row], block => block.id === 'filler' ? 80 : block.type === 'resume-table-heading' ? 10 : units(block.text) * 10);
  assert.deepEqual(table.pages, [['filler'], ['table', 'history']]);
  const textHeader = { ...rowBlock('label', 'heading', '本人希望', true), type: 'resume-text-heading', breakBefore: true };
  const text = rowBlock('body', 'resume-text', '日本語👩‍💻か\u3099\n'.repeat(30));
  const body = await renderBlocks([rowBlock('filler', 'paragraph', '前'), textHeader, text], block => block.type === 'resume-text' ? units(block.text) * 5 : 10);
  assert.deepEqual(body.pages[0], ['filler']); assert.equal(body.pages[1][0], 'label'); assert.equal(body.pages[1][1], 'body');
  assert.equal(body.projected.filter(block => block.id === 'body').map(block => block.text).join(''), text.text);
});
