(function (root, factory) {
  const storage = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = storage;
  else (root.ResumeStudio = root.ResumeStudio || {}).Storage = storage;
})(globalThis, function (root) {
  'use strict';

  function repository(db) {
    db.onversionchange = () => db.close();

    function transact(mode, roles) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('app', mode);
        let result;
        tx.oncomplete = () => resolve(mode === 'readonly' ? (result === undefined ? [] : result) : undefined);
        tx.onabort = () => reject(tx.error || new Error('保存領域の処理を完了できませんでした。'));
        tx.onerror = () => reject(tx.error || new Error('保存領域の処理に失敗しました。'));
        const store = tx.objectStore('app');
        if (mode === 'readonly') {
          const request = store.get('roles');
          request.onsuccess = () => { result = request.result; };
        } else store.put(roles, 'roles');
      });
    }

    return {
      load: () => transact('readonly'),
      save: roles => transact('readwrite', roles),
      close: () => db.close()
    };
  }

  function open(databaseName = 'resume-studio-v1') {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) {
        reject(new Error('このブラウザでは保存領域を利用できません。'));
        return;
      }
      let settled = false;
      const request = root.indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('app')) db.createObjectStore('app');
      };
      request.onsuccess = () => {
        if (settled) { request.result.close(); return; }
        settled = true;
        resolve(repository(request.result));
      };
      request.onerror = () => {
        settled = true;
        reject(request.error || new Error('保存領域を開けませんでした。'));
      };
      request.onblocked = () => {
        settled = true;
        reject(new Error('別のタブが保存領域を使用しています。ほかのタブを閉じて再試行してください。'));
      };
    });
  }

  return { open };
});
