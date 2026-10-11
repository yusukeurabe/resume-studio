const test = require('node:test');
const assert = require('node:assert/strict');
const Saves = require('../src/save-controller.js');
const Storage = require('../src/storage.js');
const SessionLock = require('../src/session-lock.js');

function gate() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('保存失敗を保持し再試行できる', async () => {
  const states = [];
  const persisted = [];
  let fail = true;
  const saver = Saves.create({ delay: 500, onState: state => states.push(state),
    write: async roles => {
      if (fail) throw new Error('QuotaExceededError');
      persisted.push(roles);
    }
  });
  saver.schedule([{ name: '最新入力' }]);
  await assert.rejects(saver.flush(), /QuotaExceededError/);
  assert.equal(saver.isDirty(), true);
  assert.equal(states.at(-1), 'error');
  fail = false;
  await saver.retry();
  assert.equal(persisted.at(-1)[0].name, '最新入力');
  assert.equal(saver.isDirty(), false);
  assert.equal(states.at(-1), 'saved');
});

test('保存Aの処理中に入力したBをflushし同時実行せず最後に保存する', async () => {
  const persisted = [];
  const first = gate();
  const second = gate();
  const started = gate();
  const secondStarted = gate();
  const states = [];
  let active = 0;
  let peak = 0;
  const saver = Saves.create({ delay: 500, onState: state => states.push(state), write: async roles => {
    active += 1;
    peak = Math.max(peak, active);
    if (roles[0].name === 'A') { started.resolve(); await first.promise; }
    if (roles[0].name === 'B') { secondStarted.resolve(); await second.promise; }
    persisted.push(roles[0].name);
    active -= 1;
  }});
  saver.schedule([{ name: 'A' }]);
  const flushing = saver.flush();
  await started.promise;
  saver.schedule([{ name: 'B' }]);
  let complete = false;
  const flushingLatest = saver.flush().then(() => { complete = true; });
  first.resolve();
  await secondStarted.promise;
  assert.equal(complete, false);
  assert.equal(saver.isDirty(), true);
  assert.notEqual(states.at(-1), 'saved');
  second.resolve();
  await Promise.all([flushing, flushingLatest]);
  assert.deepEqual(persisted, ['A', 'B']);
  assert.equal(peak, 1);
  assert.equal(saver.isDirty(), false);
});

test('構造化コピーを保持し未開始の入力を最新版へ集約する', async () => {
  const persisted = [];
  const saver = Saves.create({ write: async roles => { persisted.push(roles); } });
  const roles = [{ name: 'A', profile: { name: '本人' } }];
  saver.schedule(roles);
  roles[0].name = 'B';
  saver.schedule(roles);
  roles[0].profile.name = '後から変更';
  await saver.flush();
  assert.deepEqual(persisted, [[{ name: 'B', profile: { name: '本人' } }]]);
  await saver.flush();
  assert.equal(persisted.length, 1);
});

test('保存完了直後のmicrotaskで加わった入力もflush完了までに保存する', async () => {
  const persisted = [];
  const saver = Saves.create({ write: async roles => {
    persisted.push(roles[0].name);
    if (roles[0].name === 'A') {
      queueMicrotask(() => queueMicrotask(() => saver.schedule([{ name: 'B' }])));
    }
  }});
  saver.schedule([{ name: 'A' }]);
  await saver.flush();
  assert.deepEqual(persisted, ['A', 'B']);
  assert.equal(saver.isDirty(), false);
});

test('進行中の失敗後も最新入力を保持し自動リトライしない', async () => {
  const started = gate();
  const blocked = gate();
  const persisted = [];
  const states = [];
  let attempts = 0;
  const saver = Saves.create({ delay: 1, onState: state => states.push(state), write: async roles => {
    attempts += 1;
    if (attempts === 1) { started.resolve(); await blocked.promise; throw new Error('保存失敗'); }
    persisted.push(roles[0].name);
  }});
  saver.schedule([{ name: 'A' }]);
  const flushing = saver.flush();
  await started.promise;
  saver.schedule([{ name: 'B' }]);
  blocked.resolve();
  await assert.rejects(flushing, /保存失敗/);
  saver.schedule([{ name: 'C' }]);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(attempts, 1);
  assert.equal(states.at(-1), 'error');
  assert.equal(saver.isDirty(), true);
  await saver.retry();
  assert.deepEqual(persisted, ['C']);
});

test('タイマーからの同期例外を捕捉し再試行できる', async () => {
  const failed = gate();
  const persisted = [];
  let fail = true;
  const saver = Saves.create({ delay: 1, onState: state => { if (state === 'error') failed.resolve(); }, write: roles => {
    if (fail) throw new Error('同期エラー');
    persisted.push(roles);
  }});
  saver.schedule([{ name: '保持' }]);
  await failed.promise;
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(saver.isDirty(), true);
  fail = false;
  await saver.retry();
  assert.equal(persisted[0][0].name, '保持');
});

test('Repositoryはrequest成功でなくtransaction完了を待ちabortを拒否する', async t => {
  const request = {};
  const transactions = [];
  let closed = false;
  const db = {
    close() { closed = true; },
    transaction(storeName, mode) {
      assert.equal(storeName, 'app');
      const read = {};
      const tx = { mode, read, objectStore(name) {
        assert.equal(name, 'app');
        return {
          get(key) { assert.equal(key, 'roles'); return read; },
          put(roles, key) { assert.equal(key, 'roles'); tx.roles = roles; return {}; }
        };
      }};
      transactions.push(tx);
      return tx;
    }
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open(name, version) {
      assert.equal(name, 'resume-studio-test-v1');
      assert.equal(version, 1);
      return request;
    }
  }});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'indexedDB', original);
    else delete globalThis.indexedDB;
  });
  const opening = Storage.open('resume-studio-test-v1');
  request.result = db;
  request.onsuccess();
  const repo = await opening;
  let completed = false;
  const saving = repo.save([{ name: 'A' }]).then(() => { completed = true; });
  await Promise.resolve();
  assert.equal(completed, false);
  assert.equal(transactions[0].mode, 'readwrite');
  transactions[0].oncomplete();
  await saving;
  const loading = repo.load();
  transactions[1].read.result = [{ name: 'A' }];
  transactions[1].read.onsuccess();
  transactions[1].oncomplete();
  assert.deepEqual(await loading, [{ name: 'A' }]);
  const rejected = repo.save([{ name: 'B' }]);
  transactions[2].error = new Error('QuotaExceededError');
  transactions[2].onabort();
  await assert.rejects(rejected, /QuotaExceededError/);
  repo.close();
  assert.equal(closed, true);
});

test('保存領域を利用できない場合はopenをrejectする', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'indexedDB', original);
    else delete globalThis.indexedDB;
  });
  await assert.rejects(Storage.open(), /保存領域/);
});

test('Web Lockを解放まで保持し競合とAPI未対応を区別する', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let held = false;
  let requestCompleted = false;
  const released = gate();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
    async request(name, options, callback) {
      assert.equal(name, 'test-lock');
      assert.deepEqual(options, { mode: 'exclusive', ifAvailable: true });
      if (held) return callback(null);
      held = true;
      await callback({ name });
      held = false;
      requestCompleted = true;
      released.resolve();
    }
  }}});
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const first = await SessionLock.acquire('test-lock');
  assert.equal(first.writable, true);
  assert.equal(first.supported, true);
  assert.equal(requestCompleted, false);
  const second = await SessionLock.acquire('test-lock');
  assert.equal(second.writable, false);
  assert.equal(second.supported, true);
  first.release();
  first.release();
  await released.promise;
  assert.equal(requestCompleted, true);
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  const fallback = await SessionLock.acquire('test-lock');
  assert.equal(fallback.supported, false);
  assert.equal(fallback.writable, true);
});
