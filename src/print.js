(function (root, factory) {
  const print = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = print;
  else (root.ResumeStudio = root.ResumeStudio || {}).Print = print;
})(globalThis, function (global) {
  'use strict';

  async function run({ previewReady, root, filename }) {
    const result = await previewReady;
    if (result?.pageCount === 0 || !root.querySelector('.document-page')) throw new Error('印刷できる内容がありません。表示する項目を確認してください。');
    const document = root.ownerDocument;
    const window = document.defaultView;
    if (document.fonts) await document.fonts.ready;
    await Promise.all([...root.querySelectorAll('img')].map(image => image.decode()));
    const originalTitle = document.title;
    const restore = () => {
      document.title = originalTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore, { once: true });
    document.title = filename;
    try { window.print(); }
    catch (error) { restore(); throw error; }
    finally {
      // Chrome returns after the dialog closes, including cancellation.
      // Keep afterprint registered when a browser returns while still printing.
      if (!window.matchMedia?.('print').matches) restore();
    }
  }

  return { run };
});
