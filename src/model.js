(function (root, factory) {
  const model = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = model;
  else (root.ResumeStudio = root.ResumeStudio || {}).Model = model;
})(globalThis, function (root) {
  'use strict';

  let sequence = 0;

  function newId(prefix) {
    const value = root.crypto && typeof root.crypto.randomUUID === 'function'
      ? root.crypto.randomUUID()
      : `${Date.now().toString(36)}-${(++sequence).toString(36)}-${Math.random().toString(36).slice(2)}`;
    return `${prefix}-${value}`;
  }

  function defaultStyle() {
    return { fontSize: 10.5, lineHeight: 1.5, margin: 15 };
  }

  function assertUniqueName(roles, name, exceptId = null) {
    if (typeof name !== 'string' || !name.trim()) throw new Error('職種名を入力してください。');
    const clean = name.trim();
    if (roles.some(role => role.id !== exceptId && role.name === clean)) {
      throw new Error('同じ職種名があります。別の名前を入力してください。');
    }
    return clean;
  }

  function block(kind, heading) {
    const base = { id: newId(kind), kind, heading, visible: true, breakBefore: false };
    if (kind === 'text') return { ...base, body: '' };
    if (kind === 'rows') return { ...base, rows: [{ id: newId('row'), date: '', body: '' }] };
    return {
      ...base, company: '', period: '', position: '', companyOverview: '', companyOverviewVisible: true,
      fields: ['業務内容', '実績'].map(label => ({ id: newId('field'), label, body: '', visible: true }))
    };
  }

  function createRole(name, now = new Date().toISOString()) {
    const clean = assertUniqueName([], name);
    const date = new Date(now);
    if (typeof now !== 'string' || Number.isNaN(date.getTime())) throw new Error('更新日時が不正です。');
    const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const document = (title, blocks) => ({ title, date: localDate, style: defaultStyle(), hiddenFields: [], blocks });
    return {
      id: newId('role'), name: clean, updatedAt: now,
      profile: { name: '', kana: '', birthday: '', address: '', addressKana: '', phone: '', email: '', photo: null },
      resume: document('履歴書', [block('rows', '学歴・職歴'), block('rows', '資格・免許'), block('text', '志望動機・自己PR'), block('text', '本人希望')]),
      career: document('職務経歴書', [block('text', '職務要約'), block('company', '職務経歴'), block('text', '経験・スキル'), block('text', '資格'), block('text', '自己PR')])
    };
  }

  function cloneRole(role, name, now = new Date().toISOString()) {
    const clean = assertUniqueName([], name);
    const copy = JSON.parse(JSON.stringify(role));
    copy.id = newId('role');
    copy.name = clean;
    copy.updatedAt = now;
    for (const document of [copy.resume, copy.career]) {
      for (const entry of document.blocks) {
        entry.id = newId(entry.kind);
        if (entry.kind === 'rows') for (const row of entry.rows) row.id = newId('row');
        if (entry.kind === 'company') for (const field of entry.fields) field.id = newId('field');
      }
    }
    return copy;
  }

  return { createRole, cloneRole, assertUniqueName, defaultStyle };
});
