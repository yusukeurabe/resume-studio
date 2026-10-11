(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else {
    const app = factory(root);
    (root.ResumeStudio = root.ResumeStudio || {}).App = app;
    app.instance = app.create(root.document);
    app.instance.start();
  }
})(globalThis, function (global) {
  'use strict';

  function create(document, dependencies = global.ResumeStudio) {
    const { Model, Backup, Storage, SaveController, SessionLock, Editor, Document, Pagination, Photo, Print } = dependencies;
    const state = { roles: [], selectedId: null, kind: 'resume', storageState: 'loading', readOnly: true };
    const $ = id => document.getElementById(id);
    const listeners = new Set();
    const savedTimes = new Map();
    let repository = null;
    let lock = null;
    let editor = null;
    let loaded = false;
    let busy = false;
    let outputBusy = false;
    let dialogMode = 'add';
    let view = 'input';
    let previewController = null;
    let previewPromise = Promise.resolve({ pageCount: 0, textContent: '' });
    function schedulePreview() {
      if (!Document || !Pagination) return previewPromise;
      previewController?.abort();
      const controller = new global.AbortController(); previewController = controller;
      const role = selected();
      $('preview-status').textContent = role ? 'ページを整えています…' : '職種を追加するとプレビューを表示します。';
      const promise = (async () => {
        if (!role) { $('preview').replaceChildren(); return { pageCount: 0, textContent: '' }; }
        const result = await Pagination.render({ blocks: Document.build(role, state.kind), style: { ...role[state.kind].style }, container: $('preview'), signal: controller.signal });
        if (controller.signal.aborted) throw new global.DOMException('描画を中止しました。', 'AbortError');
        $('preview-status').textContent = `${result.pageCount}ページ・A4 縦`;
        return result;
      })();
      previewPromise = promise;
      // Automatic previews report errors in the UI; explicit refresh callers still reject.
      promise.catch(error => {
        if (!controller.signal.aborted) {
          $('preview').replaceChildren();
          $('preview-status').textContent = `プレビューを作れません。${error.message}`;
        }
      });
      return promise;
    }
    async function refreshPreview() {
      await commitPending();
      if (!Document || !Pagination) throw new Error('プレビュー機能を読み込めません。');
      schedulePreview();
      for (;;) {
        const latest = previewPromise;
        try {
          const result = await latest;
          if (latest === previewPromise) return result;
        } catch (error) { if (latest === previewPromise) throw error; }
      }
    }
    const selected = () => state.roles.find(role => role.id === state.selectedId) || null;
    function notify() {
      schedulePreview();
      for (const listener of listeners) listener(getState());
      document.dispatchEvent(new global.CustomEvent('resume-studio:change', { detail: getState() }));
    }
    function getState() { return structuredClone(state); }
    function setError(message = '') { $('app-error').textContent = message; $('app-error').hidden = !message; }
    function outputStatus(message = '') { $('output-status').textContent = message; $('output-status').hidden = !message; }
    function renderStatus() {
      const messages = { loading: '保存内容を読み込んでいます…', ready: '保存内容を読み込みました', pending: '変更を保存します…', saving: '保存中…', saved: '保存済み', error: loaded ? '保存できません。入力内容は画面に保持しています。' : '保存内容を読み込めません。既存の書類を保護するため編集を停止しています。' };
      $('save-status').textContent = messages[state.storageState];
      $('save-status').dataset.state = state.storageState;
      $('retry-save').hidden = state.storageState !== 'error';
      $('retry-save').disabled = busy;
      $('retry-save').textContent = loaded ? '保存を再試行' : '読み込みを再試行';
    }
    const saver = SaveController.create({
      write: async roles => {
        if (!loaded || state.readOnly) throw new Error('書類を読み込み、編集可能になってから保存してください。');
        if (!repository) repository = await Storage.open();
        await repository.save(roles);
        savedTimes.clear(); roles.forEach(role => savedTimes.set(role.id, role.updatedAt));
      },
      onState: value => { state.storageState = value; renderStatus(); renderRoles(); }
    });
    function persist() { saver.schedule(state.roles); notify(); }
    function renderRoles() {
      const list = $('role-list');
      const focusedId = document.activeElement?.dataset.roleId;
      list.replaceChildren(); $('role-count').textContent = state.roles.length;
      for (const role of state.roles) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'role-item';
        button.dataset.roleId = role.id; button.setAttribute('aria-current', String(role.id === state.selectedId));
        button.disabled = busy || !loaded;
        const name = document.createElement('strong'); name.textContent = role.name;
        const date = document.createElement('small');
        const saved = savedTimes.get(role.id);
        const time = saved ? new Date(saved) : null;
        date.textContent = time && !Number.isNaN(time.getTime()) ? `最終保存 ${time.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : 'まだ保存していません';
        if (saved !== role.updatedAt && saved) date.textContent += '・変更あり';
        button.append(name, date); button.addEventListener('click', () => selectRole(role.id)); list.append(button);
      }
      if (focusedId) [...list.children].find(node => node.dataset.roleId === focusedId)?.focus();
      if (!state.roles.length) { const empty = document.createElement('p'); empty.className = 'help'; empty.textContent = '職種はまだありません。'; list.append(empty); }
    }
    function renderActions() {
      $('print-document').disabled = busy || outputBusy || !loaded || !selected() || !Print;
      $('export-backup').disabled = busy || outputBusy || !loaded;
      $('import-backup').disabled = busy || outputBusy || !loaded || state.readOnly || !Photo;
      $('add-role').disabled = busy || state.readOnly || !loaded;
      const emptyAdd = $('editor').querySelector('[data-action="add-role"]');
      if (emptyAdd) emptyAdd.disabled = busy || state.readOnly || !loaded;
      for (const id of ['rename-role', 'duplicate-role', 'delete-role']) $(id).disabled = busy || state.readOnly || !selected();
      for (const tab of $('document-tabs').querySelectorAll('button')) {
        tab.disabled = busy || !loaded || !selected();
        tab.setAttribute('aria-selected', String(tab.dataset.kind === state.kind));
        tab.tabIndex = tab.dataset.kind === state.kind ? 0 : -1;
      }
      $('role-actions').hidden = !selected();
    }
    function renderEditor() {
      if (editor) editor.destroy(); editor = null;
      const role = selected();
      $('selected-role-name').textContent = role ? role.name : 'はじめの一歩';
      $('editor').setAttribute('aria-labelledby', `${state.kind}-tab`);
      if (role) {
        editor = Editor.mount($('editor'), { role, kind: state.kind, readOnly: state.readOnly, onChange: next => {
          if (state.readOnly) return;
          const index = state.roles.findIndex(item => item.id === next.id);
          if (index < 0) return;
          next.updatedAt = new Date().toISOString(); state.roles[index] = next; persist();
        } });
      } else {
        const empty = document.createElement('div'); empty.className = 'empty-state';
        const eyebrow = document.createElement('span'); eyebrow.className = 'eyebrow'; eyebrow.textContent = 'START WITH A ROLE';
        const heading = document.createElement('h3'); heading.textContent = loaded ? 'まずは、職種をひとつ。' : '保存内容を確認しています';
        const description = document.createElement('p'); description.textContent = loaded ? '職種を追加すると、履歴書と職務経歴書を\nそれぞれの応募に合わせて作成できます。' : '読み込みが完了すると書類を編集できます。';
        const add = document.createElement('button'); add.type = 'button'; add.className = 'primary'; add.dataset.action = 'add-role'; add.textContent = '＋ 職種を追加'; add.disabled = state.readOnly || busy || !loaded; add.addEventListener('click', () => openRoleDialog('add'));
        empty.append(eyebrow, heading, description, add); $('editor').replaceChildren(empty);
      }
      renderActions();
    }
    async function commitPending() { if (editor) await editor.commitPending(); }
    async function flush() { await commitPending(); await saver.flush(); }
    async function output(action, progress) {
      if (busy || outputBusy || !loaded) return false;
      busy = true; outputBusy = true; renderActions(); renderRoles(); renderStatus();
      outputStatus(progress); setError();
      try {
        await commitPending(); editor?.setFrozen(true);
        // Export the latest in-memory input even when browser persistence fails.
        await action(); return true;
      } catch (error) { outputStatus(); setError(error.message); return false; }
      finally { editor?.setFrozen(false); busy = false; outputBusy = false; renderActions(); renderRoles(); renderStatus(); }
    }
    async function printDocument() {
      if (!selected() || !Print) return false;
      return output(async () => {
        const now = new Date();
        const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const filename = `${selected().name}_${state.kind === 'resume' ? '履歴書' : '職務経歴書'}_${date}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
        await Print.run({ previewReady: refreshPreview(), root: $('preview'), filename });
        outputStatus('印刷画面で「PDFに保存」を選んでください。保存・キャンセルの結果は、この画面では確認できません。');
      }, '最新の入力・写真・フォントを確認し、印刷を準備しています…');
    }
    async function exportBackup() {
      return output(async () => {
        const blob = new global.Blob([Backup.encode(state.roles)], { type: 'application/json' });
        const url = global.URL.createObjectURL(blob);
        const link = document.createElement('a');
        try {
          link.href = url; link.download = `resume-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
          document.body.append(link); link.click();
          outputStatus('バックアップのダウンロードを開始しました。ダウンロード先のJSONファイルを確認してください。');
        } finally { link.remove(); global.setTimeout(() => global.URL.revokeObjectURL(url), 1000); }
      }, '最新の入力からバックアップを作成しています…');
    }
    async function importBackup(file) {
      if (!file) return false;
      if (busy || outputBusy || !loaded || state.readOnly || !Photo) return false;
      outputBusy = true; renderActions(); setError(); outputStatus('バックアップの内容を確認しています…');
      try {
        const imports = Backup.decode(await file.text());
        for (let index = 0; index < imports.length; index++) {
          outputStatus(`写真を確認しています… ${index + 1} / ${imports.length}`);
          if (imports[index].profile.photo) await Photo.validateDataUrl(imports[index].profile.photo.dataUrl);
        }
        if (!imports.length) { outputStatus('バックアップに職種はありません。変更はありません。'); return true; }
        // Merge only inside the action lock, after any edits made during decoding.
        const applied = await replaceRoles(latest => Backup.merge(latest, imports, new Date().toISOString()));
        if (!applied) { outputStatus(); return false; }
        outputStatus(`${imports.length}件の職種を追加しました。同じ名前には番号を付けています。ブラウザへの保存状態は上部で確認できます。`);
        return true;
      } catch (error) { outputStatus(); setError(`読み込みを中止しました。${error.message} 既存の書類は変更していません。`); return false; }
      finally { outputBusy = false; renderActions(); }
    }
    $('print-document').addEventListener('click', printDocument);
    $('export-backup').addEventListener('click', exportBackup);
    $('import-backup').addEventListener('click', () => {
      if (busy || outputBusy || !loaded || state.readOnly) return;
      $('backup-file').value = ''; $('backup-file').click();
    });
    $('backup-file').addEventListener('change', async event => {
      const file = event.target.files?.[0]; event.target.value = ''; await importBackup(file);
    });
    async function transition(action) {
      if (busy || !loaded) return false;
      busy = true; renderActions(); renderRoles(); renderStatus();
      try {
        await commitPending();
        editor?.setFrozen(true);
        await saver.flush();
        await action(); setError(); return true;
      }
      catch (error) { setError(`${error.message} 変更は行っていません。入力内容は「バックアップ」で書き出せます。`); return false; }
      finally { editor?.setFrozen(false); busy = false; renderActions(); renderRoles(); renderStatus(); }
    }
    async function selectRole(id) {
      if (!state.roles.some(role => role.id === id) || id === state.selectedId) return;
      await transition(() => { state.selectedId = id; renderEditor(); notify(); });
    }
    async function selectKind(kind) {
      if (!['resume', 'career'].includes(kind) || state.kind === kind) return;
      await transition(() => { state.kind = kind; renderEditor(); notify(); });
    }
    async function openRoleDialog(mode) {
      if (state.readOnly || !loaded || busy) return;
      await transition(() => {
        dialogMode = mode;
        const role = selected();
        $('role-dialog-title').textContent = { add: '職種を追加', rename: '職種名を変更', duplicate: '職種を複製' }[mode];
        $('role-form').elements['role-name'].value = mode === 'rename' ? role.name : mode === 'duplicate' ? `${role.name} のコピー` : '';
        $('role-dialog-error').textContent = ''; $('role-dialog').showModal(); $('role-form').elements['role-name'].focus();
      });
    }
    $('role-form').addEventListener('submit', async event => {
      event.preventDefault();
      if (busy || state.readOnly) return;
      try {
        const name = Model.assertUniqueName(state.roles, $('role-form').elements['role-name'].value, dialogMode === 'rename' ? state.selectedId : null);
        if (dialogMode === 'rename') { const role = selected(); role.name = name; role.updatedAt = new Date().toISOString(); }
        else { const role = dialogMode === 'duplicate' ? Model.cloneRole(selected(), name) : Model.createRole(name); state.roles.push(role); state.selectedId = role.id; }
        persist(); $('role-dialog').close(); renderRoles(); renderEditor();
      } catch (error) { $('role-dialog-error').textContent = error.message; }
    });
    $('cancel-role').addEventListener('click', () => $('role-dialog').close());
    $('add-role').addEventListener('click', () => openRoleDialog('add'));
    $('rename-role').addEventListener('click', () => openRoleDialog('rename'));
    $('duplicate-role').addEventListener('click', () => openRoleDialog('duplicate'));
    $('delete-role').addEventListener('click', () => {
      if (state.readOnly || busy || !selected()) return;
      const role = selected();
      if (!global.confirm(`「${role.name}」の履歴書と職務経歴書を削除します。この操作は取り消せません。削除しますか？`)) return;
      transition(() => {
        state.roles = state.roles.filter(item => item.id !== role.id); state.selectedId = state.roles[0]?.id || null;
        persist(); renderRoles(); renderEditor();
      });
    });
    for (const tab of $('document-tabs').querySelectorAll('button')) {
      tab.addEventListener('click', () => selectKind(tab.dataset.kind));
      tab.addEventListener('keydown', async event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'resume' : event.key === 'End' ? 'career' : state.kind === 'resume' ? 'career' : 'resume';
        await selectKind(next); $(`${state.kind}-tab`).focus();
      });
    }
    for (const button of document.querySelectorAll('.mobile-view button')) button.addEventListener('click', async () => {
      if (busy) return;
      await commitPending(); view = button.dataset.view; document.querySelector('.workspace').dataset.view = view;
      for (const item of document.querySelectorAll('.mobile-view button')) item.setAttribute('aria-pressed', String(item.dataset.view === view));
      notify();
    });
    async function load() {
      if (!lock) lock = await SessionLock.acquire('resume-studio-v1-editor');
      if (repository) repository.close(); repository = await Storage.open();
      const roles = await repository.load();
      // Validate before allowing any new edits to replace the stored snapshot.
      const validated = Backup.decode(Backup.encode(roles));
      state.roles = validated; state.selectedId = validated[0]?.id || null;
      savedTimes.clear(); validated.forEach(role => savedTimes.set(role.id, role.updatedAt));
      loaded = true; state.readOnly = !lock.writable; state.storageState = 'ready';
      const notice = !lock.writable ? '別のタブで編集中です。このタブは閲覧のみです。編集するには、ほかのタブを閉じてからこのページを開き直してください。' : !lock.supported ? 'このブラウザでは複数タブの同時編集を検出できません。このアプリは1つのタブだけで開いてください。' : '';
      $('session-notice').textContent = notice; $('session-notice').hidden = !notice;
      renderRoles(); renderEditor(); renderStatus(); notify();
    }
    async function start() {
      if (loaded || busy) return;
      busy = true; renderActions(); renderStatus();
      try { await load(); setError(); }
      catch (error) { state.storageState = 'error'; state.readOnly = true; setError(error.message); renderEditor(); }
      finally { busy = false; renderActions(); renderRoles(); renderStatus(); }
    }
    async function retry() {
      if (busy) return;
      if (!loaded) return start();
      busy = true; renderStatus(); renderActions();
      try {
        await commitPending();
        if (repository) repository.close(); repository = null;
        await saver.retry(); setError();
      } catch (error) { setError(`${error.message} 入力内容は保持しています。「バックアップ」で書き出してから再試行できます。`); }
      finally { busy = false; renderStatus(); renderActions(); renderRoles(); }
    }
    $('retry-save').addEventListener('click', retry);
    global.addEventListener('beforeunload', event => { if (saver.isDirty()) { event.preventDefault(); event.returnValue = ''; } });
    global.addEventListener('pagehide', () => { previewController?.abort(); repository?.close(); lock?.release(); });
    global.addEventListener('pageshow', event => { if (event.persisted) global.location.reload(); });
    async function replaceRoles(updater) {
        if (typeof updater !== 'function') throw new TypeError('最新の職種一覧を更新する関数を指定してください。');
        if (!loaded || state.readOnly || busy) throw new Error('現在は書類を追加できません。');
        return transition(() => {
          const roles = updater(structuredClone(state.roles));
          if (roles && typeof roles.then === 'function') {
            Promise.resolve(roles).catch(() => {});
            throw new TypeError('職種一覧の更新関数は同期で結果を返してください。');
          }
          const validated = Backup.decode(Backup.encode(roles));
          state.roles = validated; if (!selected()) state.selectedId = validated[0]?.id || null; persist(); renderEditor();
        });
    }
    return {
      start, getState, commitPending, flush, refreshPreview, retry, selectRole, selectKind,
      printDocument, exportBackup, importBackup, replaceRoles,
      isDirty: saver.isDirty,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      getRolesSnapshot: () => structuredClone(state.roles)
    };
  }
  return { create };
});
