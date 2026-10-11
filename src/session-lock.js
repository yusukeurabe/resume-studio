(function (root, factory) {
  const locks = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = locks;
  else (root.ResumeStudio = root.ResumeStudio || {}).SessionLock = locks;
})(globalThis, function (root) {
  'use strict';

  function acquire(name) {
    if (!root.navigator || !root.navigator.locks || typeof root.navigator.locks.request !== 'function') {
      return Promise.resolve({ writable: true, supported: false, release() {} });
    }
    return new Promise((resolve, reject) => {
      root.navigator.locks.request(name, { mode: 'exclusive', ifAvailable: true }, async lock => {
        if (!lock) {
          resolve({ writable: false, supported: true, release() {} });
          return;
        }
        let release;
        const held = new Promise(done => { release = done; });
        resolve({ writable: true, supported: true, release });
        await held;
      }).catch(reject);
    });
  }

  return { acquire };
});
