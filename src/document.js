(function (root, factory) {
  const document = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = document;
  else (root.ResumeStudio = root.ResumeStudio || {}).Document = document;
})(globalThis, function (root) {
  'use strict';

  function block(id, type, values = {}) {
    return { id, type, heading: '', text: '', date: '', breakBefore: false, keepWithNext: false, image: null, ...values };
  }

  // Date inputs store YYYY-MM-DD; show it the way Japanese documents write dates.
  // Free-form text is kept as entered.
  function displayDate(value) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return parts ? `${parts[1]}年${Number(parts[2])}月${Number(parts[3])}日` : value;
  }

  function build(role, kind) {
    if (!['resume', 'career'].includes(kind)) throw new TypeError('書類の種類が不正です。');
    const source = role[kind], hidden = new Set(source.hiddenFields), result = [];
    const prefix = `${role.id}-${kind}`;
    if (kind === 'career' && !hidden.has('title') && source.title) result.push(block(`${prefix}-title`, kind === 'career' ? 'career-title' : 'title', { text: source.title, keepWithNext: true }));
    if (kind === 'career' && !hidden.has('date') && source.date) result.push(block(`${prefix}-date`, kind === 'career' ? 'career-date' : 'resume-date', { text: displayDate(source.date), keepWithNext: true }));
    const fields = kind === 'resume'
      ? [['kana', 'ふりがな'], ['name', '氏名'], ['birthday', '生年月日'], ['addressKana', 'ふりがな'], ['address', '現住所'], ['phone', '電話番号'], ['email', 'メールアドレス']]
      : [['name', '氏名']];
    const rows = [];
    for (const [key, label] of fields) {
      if (!hidden.has(key) && role.profile[key]) (kind === 'resume' ? rows : result).push(block(`${prefix}-profile-${key}`, kind === 'career' ? 'career-name' : 'profile', { heading: kind === 'career' ? '' : label, text: key === 'birthday' ? displayDate(role.profile[key]) : role.profile[key], keepWithNext: kind === 'career', ...(kind === 'resume' ? { field: key } : {}) }));
    }
    if (kind === 'resume') {
      const image = !hidden.has('photo') && role.profile.photo ? { ...role.profile.photo } : null;
      const text = !hidden.has('title') ? source.title : '';
      const date = !hidden.has('date') ? displayDate(source.date) : '';
      if (text || date || rows.length || image) result.push(block(`${prefix}-profile`, 'resume-profile', { text, date, rows, image }));
    }
    for (const sourceBlock of source.blocks) {
      if (!sourceBlock.visible) continue;
      const entries = [];
      if (sourceBlock.kind === 'text' && sourceBlock.body) {
        const skillList = kind === 'career' && /^(?:活かせる)?(?:スキル・経験|経験・スキル)$/.test(sourceBlock.heading.trim());
        if (skillList) {
          // Each blank-line-separated item uses its first line as its name.
          // A standalone paragraph remains ordinary text, not a guessed heading.
          sourceBlock.body.split(/\r?\n[\t ]*\r?\n/).forEach((item, index) => {
            const lines = item.split(/\r?\n/);
            const name = lines.shift();
            if (name.trim() && lines.some(line => line.trim())) {
              entries.push(block(`${sourceBlock.id}-skill-${index}`, 'skill-name', { text: name, keepWithNext: true }));
              entries.push(block(`${sourceBlock.id}-skill-body-${index}`, 'skill-description', { text: lines.join('\n') }));
            } else if (item) entries.push(block(`${sourceBlock.id}-body-${index}`, 'paragraph', { text: item }));
          });
        } else entries.push(block(`${sourceBlock.id}-body`, kind === 'resume' ? 'resume-text' : 'paragraph', { text: sourceBlock.body }));
      }
      if (sourceBlock.kind === 'rows') {
        for (const row of sourceBlock.rows) {
          if (!row.date && !row.body) continue;
          if (kind === 'career') entries.push(block(row.id, 'row', { date: row.date, text: row.body }));
          else {
            const date = /^(\d{4})年\s*(\d{1,2})月$/.exec(row.date);
            const alignment = !row.date && /^(学歴|職歴)$/.test(row.body.trim()) ? 'center'
              : !row.date && row.body.trim() === '以上' ? 'right' : '';
            entries.push(block(row.id, 'resume-row', { date: date ? '' : row.date, customDate: !!row.date && !date, year: date ? date[1] : '', month: date ? date[2] : '', text: row.body, alignment }));
          }
        }
      }
      if (sourceBlock.kind === 'company') {
        for (const [key, label] of [['company', '会社名'], ['period', '在籍期間'], ['position', '部署・役職']]) {
          if (sourceBlock[key]) entries.push(block(`${sourceBlock.id}-${key}`, `company-${key}`, { text: sourceBlock[key], keepWithNext: true }));
        }
        if (sourceBlock.companyOverviewVisible !== false && sourceBlock.companyOverview) {
          entries.push(block(`${sourceBlock.id}-overview`, 'paragraph', { text: sourceBlock.companyOverview }));
        }
        for (const field of sourceBlock.fields) {
          if (!field.visible || !field.body) continue;
          if (field.label) entries.push(block(field.id, 'subheading', { text: field.label, keepWithNext: true }));
          entries.push(block(`${field.id}-body`, 'paragraph', { text: field.body }));
        }
      }
      if (!entries.length) continue;
      if (sourceBlock.heading) entries.unshift(block(sourceBlock.id, kind === 'resume' ? (sourceBlock.kind === 'rows' ? 'resume-table-heading' : 'resume-text-heading') : 'heading', { heading: sourceBlock.heading, keepWithNext: true }));
      entries[0].breakBefore = sourceBlock.breakBefore;
      result.push(...entries);
    }
    return kind === 'resume' ? result.map(entry => ({ ...entry, layout: 'resume' })) : result;
  }

  function element(block, document = root.document) {
    const tag = ['title', 'career-title'].includes(block.type) ? 'h1'
      : ['heading', 'resume-table-heading', 'resume-text-heading'].includes(block.type) ? 'h2'
      : ['company-company', 'subheading', 'skill-name'].includes(block.type) ? 'h3' : 'div';
    const node = document.createElement(tag);
    node.className = `document-block document-${block.type}`;
    node.dataset.blockId = block.id;
    function part(key, className = '') {
      const cell = document.createElement('div');
      cell.className = `document-text ${className}`.trim(); cell.dataset.part = key;
      cell.textContent = block[key] || ''; node.append(cell);
    }
    if (block.type === 'resume-profile') {
      if (block.text || block.date) {
        const header = document.createElement('div'); header.className = 'document-resume-header';
        if (block.text) header.append(element({ id: `${block.id}-title`, type: 'title', text: block.text }, document));
        if (block.date) header.append(element({ id: `${block.id}-date`, type: 'resume-date', text: block.date }, document));
        node.append(header);
      }
      const identityRows = block.rows.filter(row => ['kana', 'name', 'birthday'].includes(row.field));
      if (identityRows.length || block.image) {
        const top = document.createElement('div'); top.className = 'document-profile-top';
        if (identityRows.length) {
          const identity = document.createElement('div'); identity.className = 'document-profile-identity';
          const nameParts = identityRows.filter(row => ['kana', 'name'].includes(row.field))
            .map(row => [row.field, /^([^\s　]+)([ 　]+)([^\s　]+)$/.exec(row.text)]);
          const paired = nameParts.length === 2 && nameParts.every(([, parts]) => parts);
          if (paired) identity.classList.add('has-paired-names');
          for (const row of identityRows) {
            const rendered = element(row, document);
            const parts = paired && nameParts.find(([field]) => field === row.field)?.[1];
            if (parts) {
              const value = rendered.querySelector('[data-part="text"]');
              const surname = document.createElement('span'), givenName = document.createElement('span');
              surname.textContent = parts[1] + parts[2]; givenName.textContent = parts[3];
              value.replaceChildren(surname, givenName);
            }
            identity.append(rendered);
          }
          top.append(identity);
        }
        if (block.image) {
          top.classList.add('has-photo');
          top.append(element({ id: `${block.id}-photo`, type: 'photo', image: block.image }, document));
        }
        node.append(top);
      }
      const contact = document.createElement('div'); contact.className = 'document-profile-contact';
      for (const [name, fields] of [['address', ['addressKana', 'address']], ['channels', ['phone', 'email']]]) {
        const rows = block.rows.filter(row => fields.includes(row.field));
        if (!rows.length) continue;
        const column = document.createElement('div'); column.className = `document-contact-${name}`;
        for (const row of rows) column.append(element(row, document));
        contact.append(column);
      }
      if (contact.childElementCount) node.append(contact);
    } else if (block.type === 'photo') {
      if (!block.image || !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(block.image.dataUrl)) throw new TypeError('写真の形式が不正です。');
      const image = document.createElement('img'); image.alt = '証明写真'; image.src = block.image.dataUrl;
      node.append(image);
    } else if (block.type === 'resume-table-heading') {
      for (const label of ['年', '月']) {
        const cell = document.createElement('div'); cell.className = 'document-table-unit'; cell.textContent = label; node.append(cell);
      }
      part('heading');
    } else if (block.type === 'resume-row') {
      if (block.customDate) { node.classList.add('has-custom-date'); part('date', 'document-date-cell'); }
      else { part('year', 'document-year-cell'); part('month', 'document-month-cell'); }
      part('text', 'document-body-cell');
      if (block.alignment) node.dataset.alignment = block.alignment;
    } else if (block.type === 'row') { part('date', 'document-date-cell'); part('text', 'document-body-cell'); }
    else if (block.type === 'profile') { part('heading', 'document-label-cell'); part('text', 'document-body-cell'); }
    else part(['heading', 'resume-text-heading'].includes(block.type) ? 'heading' : 'text');
    return node;
  }

  return { build, element };
});
