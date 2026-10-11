(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, require('./document.js'));
  else (root.ResumeStudio = root.ResumeStudio || {}).Pagination = factory(root, root.ResumeStudio.Document);
})(globalThis, function (root, Document) {
  'use strict';

  const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
  function splitText(text, fits) {
    if (!text) return ['', ''];
    const parts = [...segmenter.segment(text)].map(item => item.segment);
    let lo = 0, hi = parts.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(parts.slice(0, mid).join(''))) lo = mid;
      else hi = mid - 1;
    }
    if (!lo) throw new RangeError('1文字も収まりません。書式を調整してください。');
    return [parts.slice(0, lo).join(''), parts.slice(lo).join('')];
  }

  function check(signal) {
    if (signal?.aborted) throw new DOMException('描画を中止しました。', 'AbortError');
  }
  function wait(promise, signal) {
    check(signal);
    return new Promise((resolve, reject) => {
      const abort = () => { cleanup(); reject(new DOMException('描画を中止しました。', 'AbortError')); };
      const cleanup = () => signal?.removeEventListener('abort', abort);
      signal?.addEventListener('abort', abort, { once: true });
      Promise.resolve(promise).then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    });
  }
  const frame = () => new Promise(resolve => root.requestAnimationFrame(resolve));
  const keys = block => block.type === 'resume-row' ? (block.customDate ? ['date', 'text'] : ['year', 'month', 'text']) : ['resume-table-heading', 'resume-text-heading'].includes(block.type) ? ['heading'] : block.type === 'row' ? ['date', 'text'] : block.type === 'profile' ? ['heading', 'text'] : block.type === 'heading' ? ['heading'] : ['text'];
  function minimum(block) {
    if (block.type === 'resume-profile') return block;
    const copy = { ...block };
    for (const key of keys(block)) copy[key] = segmenter.segment(block[key])[Symbol.iterator]().next().value?.segment || '';
    return copy;
  }

  async function render({ blocks, style, container, signal }) {
    check(signal);
    const document = container.ownerDocument;
    if (!Number.isFinite(style.fontSize) || style.fontSize < 9 || style.fontSize > 14 || !Number.isFinite(style.lineHeight) || style.lineHeight < 1.2 || style.lineHeight > 2 || !Number.isFinite(style.margin) || style.margin < 10 || style.margin > 25) {
      throw new RangeError('書式の値が調整範囲外です。');
    }
    await wait(document.fonts?.ready, signal);
    if (!blocks.length) { check(signal); container.replaceChildren(); return { pageCount: 0, textContent: '' }; }
    const stage = document.createElement('div'); stage.className = 'document-measure';
    stage.setAttribute('aria-hidden', 'true'); stage.inert = true;
    container.append(stage);
    const pages = [];
    const resume = blocks.some(block => block.layout === 'resume' || block.type === 'resume-profile');
    let body, iterations = 0, placedIndex = -1;
    function newPage() {
      const page = document.createElement('article'); page.className = 'document-page';
      if (resume) page.className += ' document-resume';
      page.style.setProperty('--page-margin', `${style.margin}mm`);
      page.style.setProperty('--font-size', `${style.fontSize}pt`);
      page.style.setProperty('--line-height', style.lineHeight);
      body = document.createElement('div'); body.className = 'document-body';
      page.append(body); stage.append(page); pages.push(page);
      placedIndex = -1;
    }
    function fits(node, next = [], freshPage = false) {
      body.append(node, ...next);
      const bounds = body.getBoundingClientRect();
      const rect = (next.at(-1) || node).getBoundingClientRect();
      const bottom = freshPage ? node.getBoundingClientRect().top + bounds.height : bounds.bottom;
      const fits = bounds.height > 0 && bounds.width > 0 && rect.bottom <= bottom + 0.25 && rect.right <= bounds.right + 0.25;
      for (const following of next) following.remove();
      node.remove(); return fits;
    }
    function make(block) { return Document.element(block, document); }
    function lineEnd(block, key, prefix) {
      const text = block[key];
      if (!prefix || prefix.length === text.length) return prefix;
      const parts = [...segmenter.segment(text)];
      const cut = parts.findIndex(part => part.index === prefix.length);
      if (cut < 1) return prefix;
      const node = make(block); body.append(node);
      try {
        const textNode = node.querySelector(`[data-part="${key}"]`).firstChild;
        const range = document.createRange();
        function top(index) {
          range.setStart(textNode, parts[index].index);
          range.setEnd(textNode, parts[index].index + parts[index].segment.length);
          return range.getClientRects()[0]?.top;
        }
        const currentTop = top(cut - 1), nextTop = top(cut);
        if (currentTop === undefined || nextTop === undefined || nextTop > currentTop + 0.25) return prefix;
        // Japanese line-breaking can reflow the last few glyphs when a prefix is
        // removed. Return to the previous complete line in the unsplit text.
        let lo = 0, hi = cut - 1;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if (top(mid) < currentTop - 0.25) lo = mid + 1;
          else hi = mid;
        }
        return text.slice(0, parts[lo].index);
      } finally { node.remove(); }
    }
    async function readyImage(node) {
      const image = node.querySelector('img');
      if (image) {
        try { await wait(image.decode(), signal); }
        catch (error) { check(signal); throw new Error('写真を描画できません。写真を選び直してください。'); }
      }
    }
    try {
      // The measuring page is laid out even when the narrow-screen preview is offscreen.
      await wait(frame(), signal); newPage();
      // Measure groups on an empty page before heading lookahead. Oversized
      // profiles fall back once to the existing lossless row splitter.
      const prepared = [];
      for (const block of blocks) {
        if (block.type !== 'resume-profile') { prepared.push(block); continue; }
        const node = make(block); await readyImage(node); check(signal);
        if (fits(node)) { prepared.push(block); continue; }
        const expanded = [];
        if (block.text) expanded.push({ ...block, id: `${block.id}-title`, type: 'title', date: '', rows: undefined, image: null, keepWithNext: true });
        if (block.date) expanded.push({ ...block, id: `${block.id}-date`, type: 'resume-date', text: block.date, date: '', rows: undefined, image: null, keepWithNext: true });
        expanded.push(...block.rows.map(row => ({ ...row })));
        if (block.image) expanded.push({ ...block, id: `${block.id}-photo`, type: 'photo', text: '', date: '', rows: undefined });
        if (expanded.length) expanded[0].breakBefore = block.breakBefore;
        prepared.push(...expanded);
      }
      blocks = prepared;
      for (let index = 0; index < blocks.length; index++) {
        let remaining = { ...blocks[index] };
        if (remaining.breakBefore && body.childElementCount) newPage();
        while (remaining) {
          check(signal);
          if (++iterations % 8 === 0) await wait(frame(), signal);
          const node = make(remaining); await readyImage(node); check(signal);
          let next = [];
          if (remaining.keepWithNext) {
            for (let cursor = index + 1; cursor < blocks.length && !blocks[cursor].breakBefore; cursor++) {
              const following = blocks[cursor];
              // Reserve an ordinary row in full when it can share a fresh page
              // with this heading chain, so its heading moves with the row.
              const reserveRow = ['row', 'resume-row'].includes(following.type) && fits(make(minimum(remaining)), [...next, make(following)], true);
              next.push(make(following.keepWithNext || reserveRow ? following : minimum(following)));
              if (!following.keepWithNext) break;
            }
          }
          // Keep consecutive headings together through the first body line. If
          // even one line plus the chain exceeds a whole page, keep only the
          // immediate next line so oversized chains still consume input.
          if (next.length && !fits(make(minimum(remaining)), next, true)) next = [make(minimum(blocks[index + 1]))];
          const needsNext = next.length > 0 && !fits(node, next);
          const incoming = body.childElementCount && placedIndex === index - 1 && blocks[placedIndex]?.keepWithNext && !remaining.breakBefore;
          if (fits(node)) {
            if (needsNext && body.childElementCount && !incoming) { newPage(); continue; }
            if (!needsNext) { body.append(node); placedIndex = index; remaining = null; continue; }
          }
          if (remaining.type === 'photo' || remaining.type === 'resume-profile') {
            if (body.childElementCount) { newPage(); continue; }
            throw new RangeError('写真が用紙内に収まりません。書式を調整してください。');
          }
          if (['row', 'resume-row'].includes(remaining.type) && body.childElementCount && !incoming && fits(node, [], true)) {
            newPage(); continue;
          }
          const head = { ...remaining }, tail = { ...remaining, breakBefore: false };
          for (const key of keys(remaining)) head[key] = '';
          let consumed = false;
          function takePrefix(reserve, leaveTail = false) {
            for (const key of keys(remaining)) {
              if (!remaining[key]) continue;
              // Resume profile labels sit above their values, so finish a
              // split label before consuming the following value.
              if (remaining.type === 'profile' && key === 'text' && tail.heading) continue;
              try {
                // Padding, borders and the other cell participate in every probe.
                const [prefix] = splitText(remaining[key], text => (!leaveTail || text.length < remaining[key].length) && fits(make({ ...head, [key]: text }), reserve));
                const end = lineEnd({ ...head, [key]: remaining[key] }, key, prefix);
                head[key] = end; tail[key] = remaining[key].slice(end.length);
                if (end) consumed = true;
              } catch (error) { if (!(error instanceof RangeError)) throw error; }
            }
          }
          takePrefix(needsNext && (!body.childElementCount || incoming) ? next : []);
          // An incoming heading already reserved our first line. Keep that line
          // with it instead of moving this whole block; the remaining tail will
          // reserve its outgoing heading/body line on the following page.
          if (!consumed && incoming) takePrefix([], true);
          if (!consumed) {
            if (body.childElementCount) { newPage(); continue; }
            throw new RangeError('1文字も収まりません。書式を調整してください。');
          }
          const fragment = make(head);
          if (!fits(fragment)) throw new RangeError('分割した文字が用紙内に収まりません。');
          body.append(fragment); placedIndex = index;
          remaining = keys(tail).some(key => tail[key]) ? tail : null;
          if (remaining) newPage();
        }
      }
      check(signal);
      const textContent = pages.map(page => page.querySelector('.document-body').textContent).join('');
      for (const [index, page] of pages.entries()) {
        const number = document.createElement('footer'); number.className = 'document-page-number';
        number.textContent = `${index + 1} / ${pages.length}`; page.append(number);
        page.setAttribute('aria-label', `${index + 1}ページ / 全${pages.length}ページ`);
      }
      container.replaceChildren(...pages);
      return { pageCount: pages.length, textContent };
    } finally { stage.remove(); }
  }

  return { splitText, render };
});
