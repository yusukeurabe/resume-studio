(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, require('./model.js'), require('./photo.js'));
  else (root.ResumeStudio = root.ResumeStudio || {}).Editor = factory(root, root.ResumeStudio.Model, root.ResumeStudio.Photo);
})(globalThis, function (global, Model, Photo) {
  'use strict';
  let serial = 0;
  const uid = prefix => `${prefix}-${global.crypto?.randomUUID?.() || `${Date.now()}-${++serial}`}`;

  function mount(root, { role, kind, readOnly = false, onChange }) {
    let current = structuredClone(role);
    let destroyed = false;
    let frozen = false;
    let composing = 0;
    let changedDuringComposition = false;
    const waiters = [];
    const disposers = [];
    const doc = root.ownerDocument;
    const controls = [];
    function el(tag, className, text) {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function update(assign) {
      if (readOnly || frozen || destroyed) return;
      const next = structuredClone(current);
      assign(next);
      current = next;
      if (composing) changedDuringComposition = true;
      else onChange(structuredClone(current));
    }
    function textField(label, value, assign, options = {}) {
      const wrap = el('label', 'field');
      wrap.append(el('span', '', label));
      const control = el(options.multiline ? 'textarea' : 'input');
      if (!options.multiline) control.type = options.type || 'text';
      control.value = value;
      // Preserve imported free-form dates that a native date input cannot display.
      if (options.type === 'date' && control.value !== value) { control.type = 'text'; control.value = value; }
      control.dataset.field = options.key || label;
      if (options.placeholder) control.placeholder = options.placeholder;
      let activeComposition = false;
      control.addEventListener('input', () => update(next => assign(next, control.value)));
      control.addEventListener('compositionstart', () => {
        if (readOnly || frozen || destroyed) return;
        if (!activeComposition) { activeComposition = true; composing++; }
      });
      control.addEventListener('compositionend', () => {
        if (!activeComposition) return;
        update(next => assign(next, control.value));
        activeComposition = false;
        composing--;
        if (!composing) {
          if (changedDuringComposition && !destroyed) onChange(structuredClone(current));
          changedDuringComposition = false;
          waiters.splice(0).forEach(resolve => resolve());
        }
      });
      controls.push({ control, assign });
      wrap.append(control);
      return wrap;
    }
    function toggle(label, checked, assign) {
      const wrap = el('label', 'toggle');
      const control = el('input');
      control.type = 'checkbox';
      control.checked = checked;
      control.addEventListener('change', () => update(next => assign(next, control.checked)));
      wrap.append(control, doc.createTextNode(label));
      return wrap;
    }
    function button(label, action, className = '') {
      const node = el('button', className, label);
      node.type = 'button';
      node.addEventListener('click', action);
      return node;
    }
    function visibility(key) {
      return toggle('表示する', !current[kind].hiddenFields.includes(key), (next, shown) => {
        next[kind].hiddenFields = next[kind].hiddenFields.filter(value => value !== key);
        if (!shown) next[kind].hiddenFields.push(key);
      });
    }
    function visibleField(label, key, value, assign, options) {
      const group = el('div');
      const top = el('div', 'field-top');
      top.append(visibility(key));
      group.append(top, textField(label, value, assign, { ...options, key }));
      return group;
    }
    function section(title) {
      const group = el('section', 'form-section');
      group.append(el('h3', 'section-title', title));
      return group;
    }
    const form = el('fieldset', 'editor-form');
    form.disabled = readOnly;
    form.append(el('legend', 'help', readOnly ? '閲覧モード' : '入力は自動保存されます'));
    root.replaceChildren(form);
    const basic = section('書類の基本設定');
    basic.append(visibleField('書類タイトル', 'title', current[kind].title, (next, value) => { next[kind].title = value; }));
    basic.append(visibleField('作成日', 'date', current[kind].date, (next, value) => { next[kind].date = value; }, { type: 'date' }));
    form.append(basic);

    const profile = section('基本情報');
    profile.append(el('p', 'help', 'この職種の2つの書類で共通です。表示の設定は書類ごとに保持します。'));
    const profileFields = kind === 'resume' ? [
      ['name', '氏名'], ['kana', 'ふりがな'], ['birthday', '生年月日', 'date'],
      ['address', '住所'], ['addressKana', '住所のふりがな'], ['phone', '電話番号', 'tel'], ['email', 'メールアドレス', 'email']
    ] : [['name', '氏名']];
    for (const [key, label, type] of profileFields) {
      profile.append(visibleField(label, key, current.profile[key], (next, value) => { next.profile[key] = value; }, { type }));
    }
    form.append(profile);

    if (kind === 'resume') {
      const photos = section('証明写真');
      photos.append(visibility('photo'));
      const layout = el('div', 'photo-layout');
      const frame = el('div', 'photo-frame');
      const tools = el('div', 'photo-tools');
      const fileLabel = el('label', 'field', '写真を選ぶ（JPEG / PNG）');
      const file = el('input');
      file.type = 'file'; file.accept = 'image/jpeg,image/png'; file.dataset.field = 'photo';
      fileLabel.append(file);
      const error = el('p', 'error-text'); error.setAttribute('role', 'status');
      const cropPanel = el('div', 'crop-panel'); cropPanel.hidden = true;
      const cropFrame = el('div', 'photo-frame');
      const cropImage = el('img'); cropImage.alt = '切り抜き後の写真'; cropFrame.append(cropImage);
      const cropSettings = { x: .5, y: .5, zoom: 1 };
      let draft = null;
      let processed = null;
      let operation = 0;
      let selection = 0;
      const apply = button('この切り抜きを使う', () => {
        if (!processed) return;
        update(next => { next.profile.photo = processed; });
        cancelDraft(); renderPhoto();
      }, 'primary');
      const cancel = button('キャンセル', cancelDraft);
      function cancelDraft() {
        operation++; selection++; draft = null; processed = null; cropPanel.hidden = true; file.value = '';
      }
      function renderPhoto() {
        frame.replaceChildren();
        if (current.profile.photo) {
          const image = el('img'); image.alt = '保存する証明写真'; image.src = current.profile.photo.dataUrl; frame.append(image);
        } else frame.textContent = '写真なし';
        remove.disabled = readOnly || !current.profile.photo;
      }
      const remove = button('写真を削除', () => { cancelDraft(); update(next => { next.profile.photo = null; }); renderPhoto(); });
      async function renderCrop() {
        const token = ++operation;
        processed = null; apply.disabled = true;
        try {
          const result = await Photo.crop(draft, cropSettings);
          if (destroyed || token !== operation) return;
          processed = result; cropImage.src = result.dataUrl; apply.disabled = false;
        } catch (cause) { if (!destroyed && token === operation) error.textContent = cause.message; }
      }
      const sliders = [];
      for (const [key, label, min, max, step] of [['x', '左右の位置', 0, 1, .01], ['y', '上下の位置', 0, 1, .01], ['zoom', '拡大率', 1, 3, .05]]) {
        const wrap = el('label', 'field', label);
        const input = el('input'); input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = cropSettings[key];
        input.addEventListener('input', () => { cropSettings[key] = Number(input.value); renderCrop(); });
        sliders.push({ input, key }); wrap.append(input); cropPanel.append(wrap);
      }
      cropPanel.prepend(el('p', 'help', '3:4 の範囲を調整して確定してください。確定前は保存済みの写真を変更しません。'), cropFrame);
      const actions = el('div', 'section-add'); actions.append(cancel, apply); cropPanel.append(actions);
      file.addEventListener('change', async () => {
        const selected = file.files[0];
        if (!selected) return;
        const token = ++selection;
        operation++; cropPanel.hidden = true; processed = null; apply.disabled = true; error.textContent = '写真を読み込んでいます…';
        try {
          const image = await Photo.read(selected);
          if (destroyed || token !== selection) return;
          draft = image; cropSettings.x = .5; cropSettings.y = .5; cropSettings.zoom = 1;
          sliders.forEach(({ input, key }) => { input.value = cropSettings[key]; });
          cropPanel.hidden = false; error.textContent = ''; await renderCrop();
        } catch (cause) { if (!destroyed && token === selection) error.textContent = cause.message; }
        finally { if (token === selection) file.value = ''; }
      });
      tools.append(fileLabel, remove, el('p', 'help', '切り抜き後の写真だけを保存します。'), error);
      layout.append(frame, tools); photos.append(layout, cropPanel); form.append(photos); renderPhoto();
      disposers.push(cancelDraft);
    }

    const content = section('書類の内容');
    const blockList = el('div'); content.append(blockList);
    const blockById = (next, id) => next[kind].blocks.find(block => block.id === id);
    function move(array, id, delta) {
      const from = array.findIndex(item => item.id === id);
      const to = from + delta;
      if (from >= 0 && to >= 0 && to < array.length) array.splice(to, 0, array.splice(from, 1)[0]);
    }
    function focusItem(container, id) {
      const row = [...container.children].find(item => item.dataset.id === id);
      (row?.querySelector('input:not([type="checkbox"]), textarea') || row?.querySelector('button'))?.focus();
    }
    function clearList(container) {
      for (let index = controls.length - 1; index >= 0; index--) {
        if (container.contains(controls[index].control)) controls.splice(index, 1);
      }
      container.replaceChildren();
    }
    function orderButtons(items, id, change, redraw, canDelete = true) {
      const group = el('div', 'row-actions');
      const index = items.findIndex(item => item.id === id);
      for (const [label, delta] of [['上へ', -1], ['下へ', 1]]) {
        const control = button(label, () => {
          if (readOnly || frozen || destroyed || composing) return;
          update(next => change(next, array => move(array, id, delta))); redraw(id);
        });
        control.disabled = readOnly || index + delta < 0 || index + delta >= items.length;
        group.append(control);
      }
      if (canDelete) group.append(button('削除', () => {
        if (readOnly || frozen || destroyed || composing) return;
        if (!global.confirm('この項目と入力内容を削除しますか？')) return;
        const target = items[index + 1]?.id || items[index - 1]?.id;
        update(next => change(next, array => array.splice(array.findIndex(item => item.id === id), 1)));
        redraw(target);
      }, 'danger'));
      return group;
    }
    function renderRows(container, id, focusId) {
      const block = blockById(current, id);
      clearList(container);
      for (const row of block.rows) {
        const item = el('div', 'entry-row'); item.dataset.id = row.id;
        item.append(orderButtons(block.rows, row.id, (next, fn) => fn(blockById(next, id).rows), target => renderRows(container, id, target)));
        item.append(textField('年月', row.date, (next, value) => { blockById(next, id).rows.find(r => r.id === row.id).date = value; }, { key: `row-date-${row.id}`, placeholder: '例：2026年4月' }));
        item.append(textField('内容', row.body, (next, value) => { blockById(next, id).rows.find(r => r.id === row.id).body = value; }, { key: `row-body-${row.id}`, multiline: true }));
        container.append(item);
      }
      if (focusId) focusItem(container, focusId);
      else if (!block.rows.length) container.parentElement?.querySelector('.add-row')?.focus();
    }
    function renderFields(container, id, focusId) {
      const block = blockById(current, id);
      clearList(container);
      for (const field of block.fields) {
        const item = el('div', 'entry-row'); item.dataset.id = field.id;
        item.append(orderButtons(block.fields, field.id, (next, fn) => fn(blockById(next, id).fields), target => renderFields(container, id, target)));
        item.append(toggle('表示する', field.visible, (next, value) => { blockById(next, id).fields.find(f => f.id === field.id).visible = value; }));
        item.append(textField('小見出し', field.label, (next, value) => { blockById(next, id).fields.find(f => f.id === field.id).label = value; }));
        item.append(textField('本文', field.body, (next, value) => { blockById(next, id).fields.find(f => f.id === field.id).body = value; }, { multiline: true }));
        container.append(item);
      }
      if (focusId) focusItem(container, focusId);
      else if (!block.fields.length) container.parentElement?.querySelector('.add-field')?.focus();
    }
    function renderBlocks(focusId) {
      clearList(blockList);
      for (const block of current[kind].blocks) {
        const id = block.id;
        const item = el('section', 'block-card'); item.dataset.id = id; item.dataset.visible = block.visible;
        const toolbar = el('div', 'block-toolbar');
        toolbar.append(toggle('このセクションを表示', block.visible, (next, value) => { blockById(next, id).visible = value; item.dataset.visible = value; }));
        if (kind === 'career') toolbar.append(orderButtons(current[kind].blocks, id, (next, fn) => fn(next[kind].blocks), renderBlocks));
        item.append(toolbar, textField('見出し', block.heading, (next, value) => { blockById(next, id).heading = value; }, { key: `heading-${id}` }));
        if (block.kind === 'text') item.append(textField('本文', block.body, (next, value) => { blockById(next, id).body = value; }, { multiline: true, key: `body-${id}` }));
        if (block.kind === 'rows') {
          const rows = el('div'); item.append(rows);
          item.append(button('＋ 行を追加', () => {
            const newRow = { id: uid('row'), date: '', body: '' };
            update(next => { blockById(next, id).rows.push(newRow); }); renderRows(rows, id, newRow.id);
          }, 'add-row'));
          renderRows(rows, id);
        }
        if (block.kind === 'company') {
          for (const [key, label] of [['company', '会社名'], ['period', '在籍期間'], ['position', '部署・役職']]) item.append(textField(label, block[key], (next, value) => { blockById(next, id)[key] = value; }));
          const overview = el('div');
          const top = el('div', 'field-top');
          top.append(toggle('会社概要を表示する', block.companyOverviewVisible !== false, (next, value) => { blockById(next, id).companyOverviewVisible = value; }));
          overview.append(top, textField('会社概要（事業内容・資本金・従業員数など）', block.companyOverview || '', (next, value) => { blockById(next, id).companyOverview = value; }, { multiline: true, key: `company-overview-${id}` }));
          item.append(overview);
          const fields = el('div'); item.append(fields);
          item.append(button('＋ 小見出しを追加', () => {
            if (readOnly || frozen || destroyed || composing) return;
            const field = { id: uid('field'), label: '', body: '', visible: true };
            update(next => { blockById(next, id).fields.push(field); }); renderFields(fields, id, field.id);
          }, 'add-field'));
          renderFields(fields, id);
        }
        item.append(toggle('ここから改ページ', block.breakBefore, (next, value) => { blockById(next, id).breakBefore = value; }));
        blockList.append(item);
      }
      if (focusId) focusItem(blockList, focusId);
      else if (!current[kind].blocks.length) content.querySelector('.section-add button')?.focus();
    }
    if (kind === 'career') {
      const add = el('div', 'section-add');
      for (const [type, label] of [['company', '＋ 会社を追加'], ['text', '＋ セクションを追加']]) add.append(button(label, () => {
        const block = { id: uid(type), kind: type, heading: type === 'company' ? '職務経歴' : '新しいセクション', visible: true, breakBefore: false };
        if (type === 'text') block.body = '';
        else Object.assign(block, { company: '', period: '', position: '', companyOverview: '', companyOverviewVisible: true, fields: ['業務内容', '実績'].map(label => ({ id: uid('field'), label, body: '', visible: true })) });
        update(next => { next[kind].blocks.push(block); }); renderBlocks(block.id);
      }));
      content.append(add);
    }
    form.append(content); renderBlocks();

    const style = section('書式を調整');
    const pairs = [];
    style.append(el('p', 'help', 'A4・縦。書類ごとに設定できます。'));
    for (const [key, label, min, max, step, unit] of [['fontSize', '本文の文字サイズ', 9, 14, .5, 'pt'], ['lineHeight', '行間', 1.2, 2, .1, '倍'], ['margin', 'ページ余白', 10, 25, 1, 'mm']]) {
      const row = el('div', 'style-row');
      const labelRange = el('label', '', `${label}（${unit}）`);
      const range = el('input'); range.type = 'range';
      const number = el('input'); number.type = 'number'; number.setAttribute('aria-label', `${label}（${unit}）`); number.dataset.style = key;
      for (const input of [range, number]) { input.min = min; input.max = max; input.step = step; input.value = current[kind].style[key]; }
      range.addEventListener('input', () => { number.value = range.value; update(next => { next[kind].style[key] = Number(range.value); }); });
      function setNumber(final) {
        const value = number.valueAsNumber;
        if (!Number.isFinite(value)) { if (final) number.value = current[kind].style[key]; return; }
        if (!final && (value < min || value > max)) return;
        const valid = Math.max(min, Math.min(max, value));
        number.value = valid; range.value = valid; update(next => { next[kind].style[key] = valid; });
      }
      number.addEventListener('input', () => setNumber(false)); number.addEventListener('change', () => setNumber(true));
      labelRange.append(range); row.append(labelRange, number); style.append(row); pairs.push({ key, range, number, setNumber });
    }
    style.append(button('書式を初期値に戻す', () => {
      update(next => { next[kind].style = Model.defaultStyle(); });
      pairs.forEach(({ key, range, number }) => { range.value = number.value = current[kind].style[key]; });
    }));
    form.append(style);
    return {
      setFrozen(value) { frozen = Boolean(value); form.disabled = readOnly || frozen; },
      async commitPending() {
        if (composing) await new Promise(resolve => waiters.push(resolve));
        if (destroyed || readOnly) return;
        // Read live, still-mounted controls only; removed rows must never write stale values.
        const next = structuredClone(current);
        const before = JSON.stringify(next);
        for (const { control, assign } of controls) {
          if (!root.contains(control)) continue;
          assign(next, control.value);
        }
        if (JSON.stringify(next) !== before) { current = next; onChange(structuredClone(current)); }
        for (const { number, key, setNumber } of pairs) if (Number(number.value) !== current[kind].style[key]) setNumber(true);
      },
      destroy() { destroyed = true; disposers.forEach(dispose => dispose()); controls.length = 0; waiters.splice(0).forEach(resolve => resolve()); root.replaceChildren(); }
    };
  }
  return { mount };
});
