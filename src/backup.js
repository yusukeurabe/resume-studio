(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./model.js'));
  else (root.ResumeStudio = root.ResumeStudio || {}).Backup = factory(root.ResumeStudio.Model);
})(globalThis, function (Model) {
  'use strict';

  function invalid(path) {
    throw new Error(`バックアップの形式が不正です: ${path}`);
  }

  function object(value, path) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path);
    return value;
  }

  function string(value, path) {
    if (typeof value !== 'string') invalid(path);
    return value;
  }

  function boolean(value, path) {
    if (typeof value !== 'boolean') invalid(path);
    return value;
  }

  function array(value, path, read) {
    if (!Array.isArray(value)) invalid(path);
    return value.map((entry, index) => read(entry, `${path}[${index}]`));
  }

  function number(value, min, max, path) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid(path);
    return value;
  }

  function photo(value, path) {
    if (value === null) return null;
    object(value, path);
    const dataUrl = string(value.dataUrl, `${path}.dataUrl`);
    const match = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if (!match || match[0].length !== dataUrl.length) invalid(`${path}.dataUrl`);
    const payload = match[1];
    if (payload.length % 4 !== 0) invalid(`${path}.dataUrl`);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    if (payload.endsWith('==') && alphabet.indexOf(payload[payload.length - 3]) % 16 !== 0) invalid(`${path}.dataUrl`);
    if (!payload.endsWith('==') && payload.endsWith('=') && alphabet.indexOf(payload[payload.length - 2]) % 4 !== 0) invalid(`${path}.dataUrl`);
    const width = number(value.width, 1, Number.MAX_SAFE_INTEGER, `${path}.width`);
    const height = number(value.height, 1, Number.MAX_SAFE_INTEGER, `${path}.height`);
    if (!Number.isInteger(width) || !Number.isInteger(height)) invalid(`${path}.dimensions`);
    return { dataUrl, width, height };
  }

  function readRoles(roles) {
    const ids = new Set();
    function id(value, path) {
      string(value, path);
      if (!value.trim() || ids.has(value)) invalid(`${path}: IDが空欄または重複しています。`);
      ids.add(value);
      return value;
    }

    function block(value, path) {
      object(value, path);
      const result = {
        id: id(value.id, `${path}.id`), kind: string(value.kind, `${path}.kind`),
        heading: string(value.heading, `${path}.heading`), visible: boolean(value.visible, `${path}.visible`),
        breakBefore: boolean(value.breakBefore, `${path}.breakBefore`)
      };
      if (result.kind === 'text') result.body = string(value.body, `${path}.body`);
      else if (result.kind === 'rows') {
        result.rows = array(value.rows, `${path}.rows`, (row, rowPath) => {
          object(row, rowPath);
          return { id: id(row.id, `${rowPath}.id`), date: string(row.date, `${rowPath}.date`), body: string(row.body, `${rowPath}.body`) };
        });
      } else if (result.kind === 'company') {
        for (const key of ['company', 'period', 'position']) result[key] = string(value[key], `${path}.${key}`);
        const hasOverview = Object.prototype.hasOwnProperty.call(value, 'companyOverview');
        result.companyOverview = hasOverview ? string(value.companyOverview, `${path}.companyOverview`) : '';
        result.companyOverviewVisible = Object.prototype.hasOwnProperty.call(value, 'companyOverviewVisible')
          ? boolean(value.companyOverviewVisible, `${path}.companyOverviewVisible`) : true;
        result.fields = array(value.fields, `${path}.fields`, (field, fieldPath) => {
          object(field, fieldPath);
          return {
            id: id(field.id, `${fieldPath}.id`), label: string(field.label, `${fieldPath}.label`),
            body: string(field.body, `${fieldPath}.body`), visible: boolean(field.visible, `${fieldPath}.visible`)
          };
        });
        const first = result.fields[0];
        if (!hasOverview && first?.label === '' && /^事業内容[:：]/.test(first.body)) {
          result.companyOverview = first.body;
          result.companyOverviewVisible = first.visible;
          result.fields.shift();
        }
      } else invalid(`${path}.kind`);
      return result;
    }

    function document(value, path) {
      object(value, path);
      const style = object(value.style, `${path}.style`);
      return {
        title: string(value.title, `${path}.title`), date: string(value.date, `${path}.date`),
        style: {
          fontSize: number(style.fontSize, 9, 14, `${path}.style.fontSize`),
          lineHeight: number(style.lineHeight, 1.2, 2, `${path}.style.lineHeight`),
          margin: number(style.margin, 10, 25, `${path}.style.margin`)
        },
        hiddenFields: array(value.hiddenFields, `${path}.hiddenFields`, string),
        blocks: array(value.blocks, `${path}.blocks`, block)
      };
    }

    return array(roles, 'roles', (role, path) => {
      object(role, path);
      object(role.profile, `${path}.profile`);
      const profile = {};
      for (const key of ['name', 'kana', 'birthday', 'address', 'addressKana', 'phone', 'email']) profile[key] = string(role.profile[key], `${path}.profile.${key}`);
      profile.photo = photo(role.profile.photo, `${path}.profile.photo`);
      const name = string(role.name, `${path}.name`);
      if (!name.trim()) invalid(`${path}.name`);
      return {
        id: id(role.id, `${path}.id`), name, updatedAt: string(role.updatedAt, `${path}.updatedAt`), profile,
        resume: document(role.resume, `${path}.resume`), career: document(role.career, `${path}.career`)
      };
    });
  }

  function encode(roles) {
    return JSON.stringify({ format: 'resume-studio', version: 1, roles: readRoles(roles) }, null, 2);
  }

  function decode(text) {
    string(text, 'JSON');
    let value;
    try { value = JSON.parse(text); } catch (_) { invalid('JSON'); }
    object(value, 'root');
    if (value.format !== 'resume-studio') invalid('format');
    if (value.version !== 1) invalid('version');
    return readRoles(value.roles);
  }

  function merge(existing, imported, now = new Date().toISOString()) {
    const merged = readRoles(existing);
    const incoming = readRoles(imported);
    const names = new Set(merged.map(role => role.name.trim()));
    for (const role of incoming) {
      const base = role.name.trim();
      let name = base;
      let suffix = 2;
      while (names.has(name)) name = `${base} (${suffix++})`;
      names.add(name);
      merged.push(Model.cloneRole(role, name, now));
    }
    return readRoles(merged);
  }

  return { encode, decode, merge };
});
