(function (root, factory) {
  const saves = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = saves;
  else (root.ResumeStudio = root.ResumeStudio || {}).SaveController = saves;
})(globalThis, function (root) {
  'use strict';

  function create({ write, onState = () => {}, delay = 500 }) {
    let revision = 0;
    let savedRevision = 0;
    let pending = null;
    let running = null;
    let timer = null;
    let failed = false;

    function clearTimer() {
      if (timer !== null) root.clearTimeout(timer);
      timer = null;
    }

    function isDirty() {
      return savedRevision < revision;
    }

    function flush() {
      clearTimer();
      if (running) return running;
      if (!isDirty()) return Promise.resolve();
      failed = false;
      // Begin in a microtask so reentrant flush calls share the same promise.
      running = Promise.resolve().then(async () => {
        onState('saving');
        while (isDirty()) {
          const snapshot = pending;
          await write(snapshot.roles);
          savedRevision = snapshot.revision;
        }
        pending = null;
      }).catch(error => {
        failed = true;
        clearTimer();
        onState('error');
        throw error;
      }).finally(() => {
        running = null;
        if (!failed) {
          if (isDirty()) return flush();
          onState('saved');
        }
      });
      return running;
    }

    function schedule(roles) {
      const snapshot = root.structuredClone(roles);
      pending = { revision: ++revision, roles: snapshot };
      clearTimer();
      if (failed || running) return;
      onState('pending');
      timer = root.setTimeout(() => {
        timer = null;
        flush().catch(() => {});
      }, delay);
    }

    return { schedule, flush, retry: flush, isDirty };
  }

  return { create };
});
