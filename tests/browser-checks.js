(function () {
  'use strict';

  const { Model, Backup, Storage, SaveController, SessionLock } = globalThis.ResumeStudio;
  const databaseName = 'resume-studio-test-v1';
  const lockName = 'resume-studio-test-v1-manual-lock';
  const results = document.getElementById('results');
  const run = document.getElementById('run');
  const read = document.getElementById('reload-data');
  const hold = document.getElementById('hold-lock');
  const release = document.getElementById('release-lock');
  const lockState = document.getElementById('lock-state');
  let manualLock = null;

  document.getElementById('environment').textContent = `実行環境: ${location.protocol} / ${navigator.userAgent}`;

  function log(text) {
    results.textContent += `${text}\n`;
  }

  async function check(label, work) {
    try { await work(); log(`PASS: ${label}`); }
    catch (error) { log(`FAIL: ${label} — ${error.message}`); }
  }

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  run.addEventListener('click', async () => {
    run.disabled = true;
    read.disabled = true;
    results.textContent = '';
    try {
      await check('専用DBの保存・閉じる・開き直し', async () => {
        const role = Model.createRole('保存チェック用（架空）');
        role.profile.name = 'テスト 太郎';
        role.career.blocks[0].body = `確認日時: ${new Date().toISOString()}\n日本語・絵文字🙂・改行`;
        const expected = [role];
        let repo;
        try {
          repo = await Storage.open(databaseName);
          await repo.save(expected);
          repo.close();
          repo = await Storage.open(databaseName);
          const loaded = await repo.load();
          assert(Backup.encode(loaded) === Backup.encode(expected), '再接続後の内容が一致しません。');
          log(role.career.blocks[0].body);
        } finally { if (repo) repo.close(); }
      });

      await check('保存失敗時の内容保持と再試行（疑似write）', async () => {
        let fail = true;
        let latest;
        let state;
        const saver = SaveController.create({ onState: value => { state = value; }, write: async roles => {
          if (fail) throw new Error('確認用の保存失敗');
          latest = roles;
        }});
        saver.schedule([{ name: '保持した入力' }]);
        let rejected = false;
        try { await saver.flush(); } catch (_) { rejected = true; }
        assert(rejected && saver.isDirty() && state === 'error', '失敗状態または入力を保持できません。');
        fail = false;
        await saver.retry();
        assert(latest[0].name === '保持した入力' && !saver.isDirty(), '再試行できません。');
      });

      const first = await SessionLock.acquire('resume-studio-test-v1-automatic-lock');
      try {
        if (!first.supported) log('SKIP: Web Locks API未対応。同時編集を検出できません。');
        else await check('同一ページ内のWeb Locks競合', async () => {
          assert(first.writable, '確認用ロックが他のページで使用中です。');
          const second = await SessionLock.acquire('resume-studio-test-v1-automatic-lock');
          try { assert(!second.writable && second.supported, '2つ目の所有権を拒否できません。'); }
          finally { second.release(); }
        });
      } finally { first.release(); }
    } catch (error) { log(`FAIL: チェックを続行できません — ${error.message}`); }
    finally {
      log('ブラウザ終了後の永続性・2タブ間の競合・実際の保存領域不足は別途手動確認が必要です。');
      run.disabled = false;
      read.disabled = false;
    }
  });

  read.addEventListener('click', async () => {
    read.disabled = true;
    run.disabled = true;
    results.textContent = '';
    let repo;
    try {
      repo = await Storage.open(databaseName);
      const roles = await repo.load();
      const role = roles[0];
      if (!role) log('確認用データがありません。まだ保存していないか、保存内容が保持されていません。');
      else {
        Backup.encode(roles);
        log(`READ: ${role.name}\n${role.career.blocks[0].body}`);
        log('表示日時を前回の結果と照合してください。');
      }
    } catch (error) { log(`FAIL: 読み込み — ${error.message}`); }
    finally { if (repo) repo.close(); read.disabled = false; run.disabled = false; }
  });

  hold.addEventListener('click', async () => {
    hold.disabled = true;
    try {
      manualLock = await SessionLock.acquire(lockName);
      if (!manualLock.supported) lockState.textContent = '未対応: 同時編集を検出できません。';
      else if (manualLock.writable) lockState.textContent = '取得: このタブが確認用ロックを保持しています。';
      else lockState.textContent = '競合: 別タブが確認用ロックを保持しています。';
      release.disabled = !manualLock.supported || !manualLock.writable;
      hold.disabled = !release.disabled;
    } catch (error) { lockState.textContent = `取得失敗: ${error.message}`; hold.disabled = false; }
  });

  release.addEventListener('click', () => {
    if (manualLock) manualLock.release();
    manualLock = null;
    release.disabled = true;
    hold.disabled = false;
    lockState.textContent = '解放を要求しました。別タブで取得を確認してください。';
  });

  addEventListener('pagehide', () => { if (manualLock) manualLock.release(); });
})();

// Task 4: actual layout checks, explicitly started by the user in a browser.
(function () {
  'use strict';
  const panel = document.createElement('section');
  const heading = document.createElement('h2'); heading.textContent = 'A4描画・改ページのチェック';
  const description = document.createElement('p'); description.textContent = '架空の長文を実寸で計測します。氏名・住所・見出し・年月・本文の欠落と重複、用紙からのはみ出し、改ページ、書式の上下限を確認します。PDFと実IMEの確認は別途必要です。';
  const button = document.createElement('button'); button.type = 'button'; button.textContent = 'A4描画チェックを実行';
  const output = document.createElement('pre'); output.setAttribute('role', 'status'); output.textContent = '未実行';
  const preview = document.createElement('div'); preview.style.position = 'relative'; preview.style.overflow = 'auto';
  panel.append(heading, description, button, output, preview); document.body.append(panel);
  function load(tag, url) {
    return new Promise((resolve, reject) => {
      const node = document.createElement(tag);
      if (tag === 'script') node.src = url;
      else { node.rel = 'stylesheet'; node.href = url; }
      node.onload = resolve; node.onerror = () => reject(new Error(`${url}を読み込めません`)); document.head.append(node);
    });
  }
  let stylesReady;
  button.addEventListener('click', async () => {
    button.disabled = true; output.textContent = '';
    const log = text => { output.textContent += `${text}\n`; };
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    try {
      if (!stylesReady) stylesReady = load('link', '../styles/document.css');
      await stylesReady;
      if (!ResumeStudio.Document) await load('script', '../src/document.js');
      if (!ResumeStudio.Pagination) await load('script', '../src/pagination.js');
      const { Model, Document, Pagination } = ResumeStudio;
      const role = Model.createRole('A4架空データ');
      const canvas = document.createElement('canvas'); canvas.width = 3; canvas.height = 4;
      canvas.getContext('2d').fillRect(0, 0, 3, 4);
      role.profile.photo = { dataUrl: canvas.toDataURL('image/png'), width: 3, height: 4 };
      role.profile.name = '氏名👩‍💻か\u3099'.repeat(250);
      role.profile.address = '改行のある長い住所\n'.repeat(200);
      role.resume.title = '長いタイトル👩🏽‍💻'.repeat(160);
      role.resume.date = '自由な作成日'.repeat(300);
      role.resume.blocks[0].heading = '長い見出し'.repeat(450);
      role.resume.blocks[0].breakBefore = true;
      role.resume.blocks[0].rows[0].date = '年月👩‍💻'.repeat(350);
      role.resume.blocks[0].rows[0].body = '漢字👩‍💻か\u3099\n\nhttps://example.invalid/abcdefghijklmnopqrstuvwxyz'.repeat(200);
      role.resume.blocks[2].body = '<script>window.UNSAFE = true</script>\n本文\n'.repeat(180);
      role.resume.blocks[2].breakBefore = true;
      const original = JSON.stringify(role);
      const blocks = Document.build(role, 'resume');
      for (const style of [{ fontSize: 9, lineHeight: 1.2, margin: 10 }, Model.defaultStyle(), { fontSize: 14, lineHeight: 2, margin: 25 }]) {
        const result = await Pagination.render({ blocks, style, container: preview });
        const pages = [...preview.querySelectorAll('.document-page')];
        assert(result.pageCount === pages.length && pages.length > 1, '長文のページ数が不正です');
        assert(result.textContent === pages.map(page => page.querySelector('.document-body').textContent).join(''), '戻り値と描画文字列が一致しません');
        const checks = blocks.flatMap(block => block.type === 'resume-profile'
          ? [...block.rows, ...(block.image ? [{ ...block, id: `${block.id}-photo`, type: 'photo' }] : [])] : [block]);
        for (const block of checks) {
          const fragments = [...preview.querySelectorAll('.document-block')].filter(node => node.dataset.blockId === block.id);
          for (const key of ['heading', 'date', 'text']) {
            const actual = fragments.map(node => node.querySelector(`[data-part="${key}"]`)?.textContent || '').join('');
            assert(actual === block[key], `${block.id}/${key}に欠落または重複があります`);
          }
          if (block.breakBefore) assert(fragments[0] === fragments[0].parentNode.firstElementChild, '手動改ページが無視されています');
          const next = checks[checks.indexOf(block) + 1];
          if (block.keepWithNext && next && !next.breakBefore) {
            const nextNode = [...preview.querySelectorAll('.document-block')].find(node => node.dataset.blockId === next.id);
            assert(fragments.at(-1).closest('.document-page') === nextNode.closest('.document-page'), '見出しの末尾が次の本文から孤立しています');
          }
        }
        for (const page of pages) {
          const body = page.querySelector('.document-body'), bounds = body.getBoundingClientRect();
          assert(body.childElementCount > 0, '空ページができました');
          for (const node of body.querySelectorAll('.document-block, .document-text')) {
            const rect = node.getBoundingClientRect();
            assert(rect.bottom <= bounds.bottom + 0.5 && rect.right <= bounds.right + 0.5 && rect.left >= bounds.left - 0.5, '本文が用紙からはみ出しています');
            assert(node.scrollWidth <= node.clientWidth + 1, '長いURL等がセルからはみ出しています');
          }
          assert(page.querySelector('.document-page-number').getBoundingClientRect().top >= bounds.bottom, 'ページ番号が本文と重なります');
        }
        assert(!preview.querySelector('script') && !window.UNSAFE, '入力がHTMLとして実行されました');
        assert(JSON.stringify(role) === original, '保存元モデルに分割情報が追加されました');
        log(`PASS: ${style.fontSize}pt / 行間${style.lineHeight} / 余白${style.margin}mm — ${result.pageCount}ページ、文字保持・セル境界・空ページ・手動改ページ`);
      }
      const companyRole = Model.createRole('連続見出し確認');
      companyRole.career.hiddenFields = ['title', 'date'];
      companyRole.career.blocks[1].fields[0].body = '本文の先頭行';
      const chain = Document.build(companyRole, 'career');
      assert(chain.length === 3, '親見出し・小見出し・本文の確認データが不正です');
      await Pagination.render({ blocks: chain, style: Model.defaultStyle(), container: preview });
      const chainNodes = [...preview.querySelectorAll('.document-block')];
      const bodyHeight = preview.querySelector('.document-body').getBoundingClientRect().height;
      const heights = chainNodes.map(node => node.getBoundingClientRect().height);
      const boundaryStyle = document.createElement('style');
      // Both headings fit at the bottom; only the following body line does not.
      boundaryStyle.textContent = `[data-block-id="chain-filler"] { height: ${bodyHeight - heights[0] - heights[1] - heights[2] / 2}px; }`;
      document.head.append(boundaryStyle);
      try {
        const filler = { ...chain[2], id: 'chain-filler', text: '境界前の本文' };
        const result = await Pagination.render({ blocks: [filler, ...chain], style: Model.defaultStyle(), container: preview });
        const nodes = [...preview.querySelectorAll('.document-block')].filter(node => node.dataset.blockId !== filler.id);
        assert(result.pageCount === 2 && nodes.length === 3, '境界の連続見出しでページ数や文字断片が不正です');
        assert(nodes.every(node => node.parentNode === nodes[0].parentNode), '親見出しが小見出し・本文から孤立しました');
        assert(nodes[0].parentNode.parentNode === preview.lastElementChild, '連続見出し全体が次ページへ移動しませんでした');
      } finally { boundaryStyle.remove(); }
      const tooTall = [...Array.from({ length: 40 }, (_, index) => ({ ...chain[0], id: `chain-${index}`, heading: `連続見出し${index}` })), chain[2]];
      const tallResult = await Pagination.render({ blocks: tooTall, style: Model.defaultStyle(), container: preview });
      assert(tallResult.pageCount > 1 && tallResult.pageCount <= tooTall.length, '長すぎる見出し列が停止しません');
      assert(tallResult.textContent === tooTall.map(block => block.heading || block.text).join(''), '長すぎる見出し列に文字の欠落・重複があります');
      assert([...preview.querySelectorAll('.document-body')].every(body => body.childElementCount > 0), '長すぎる見出し列に空ページがあります');
      const splitStyle = document.createElement('style');
      splitStyle.textContent = '[data-heading-regression] .document-body { height: 100px; } [data-heading-regression] .document-block { padding: 0; border: 0; font: 10px/10px monospace; } [data-block-id="reg-parent"] { height: 20px; } [data-heading-regression] [data-block-id="reg-child"] { padding-top: 15px; } [data-block-id="reg-child"] .document-text { width: 1ch; font: 5px/5px monospace; }';
      document.head.append(splitStyle); preview.setAttribute('data-heading-regression', '');
      try {
        const oversized = [{ ...chain[0], id: 'reg-parent', heading: '親' }, { ...chain[1], id: 'reg-child', heading: 'ABCDEFGHIJKL' }, { ...chain[2], id: 'reg-body', text: '本' }];
        const probe = document.createElement('div'); probe.className = 'document-body';
        const nodes = oversized.map(block => Document.element(block)); probe.append(...nodes); preview.replaceChildren(probe);
        for (const [index, expected] of [20, 75, 10].entries()) assert(Math.abs(nodes[index].getBoundingClientRect().height - expected) < 0.25, '20/75/10pxの回帰条件を作れません');
        const minimumChild = Document.element({ ...oversized[1], heading: 'A' }); probe.append(minimumChild);
        assert(Math.abs(minimumChild.getBoundingClientRect().height - 20) < 0.25, '子見出しの先頭行が20pxではありません');
        const result = await Pagination.render({ blocks: oversized, style: Model.defaultStyle(), container: preview });
        const fragments = [...preview.querySelectorAll('.document-block')];
        const childParts = fragments.filter(node => node.dataset.blockId === 'reg-child');
        assert(result.pageCount === 2 && childParts.length === 2, '子見出しを2ページへ分割できませんでした');
        assert(fragments.find(node => node.dataset.blockId === 'reg-parent').parentNode === childParts[0].parentNode, '親見出しが子見出しの先頭から孤立しました');
        assert(fragments.find(node => node.dataset.blockId === 'reg-body').parentNode === childParts.at(-1).parentNode, '子見出しの末尾が本文から孤立しました');
        assert(result.textContent === '親ABCDEFGHIJKL本', '子見出し分割で文字が欠落・重複しました');
        for (const body of preview.querySelectorAll('.document-body')) {
          assert(body.childElementCount > 0, '子見出し分割で空ページができました');
          assert(body.lastElementChild.getBoundingClientRect().bottom <= body.getBoundingClientRect().bottom + 0.25, '子見出し分割で用紙からはみ出しました');
        }
      } finally { splitStyle.remove(); preview.removeAttribute('data-heading-regression'); }
      log('PASS: 100pxの本文領域で親20px・子75px・本文10pxを分割し、親と子の先頭／子の末尾と本文を同伴');
      log('PASS: ページ末尾の親見出し・小見出し・本文を同伴、1ページを超える連続見出しでも停止・文字保持');
      const row = { id: 'first', type: 'paragraph', heading: '', text: '先頭で手動改ページ', date: '', image: null, breakBefore: true, keepWithNext: false };
      let result = await Pagination.render({ blocks: [row], style: Model.defaultStyle(), container: preview });
      assert(result.pageCount === 1, '先頭の手動改ページで空ページができました');
      const controller = new AbortController();
      const old = Pagination.render({ blocks, style: Model.defaultStyle(), container: preview, signal: controller.signal }).then(() => false, error => error.name === 'AbortError');
      controller.abort();
      await Pagination.render({ blocks: [row], style: Model.defaultStyle(), container: preview });
      assert(await old, '古い描画が中止されませんでした');
      assert(preview.querySelector('.document-body').textContent === row.text, '古い描画で最新プレビューが上書きされました');
      result = await Pagination.render({ blocks: [], style: Model.defaultStyle(), container: preview });
      assert(result.pageCount === 0 && preview.childElementCount === 0, '空書類に空ページができました');
      log('PASS: 先頭の改ページ・古い描画の中止・空書類');
      log('未確認: ユーザー写真の向き・実際のブラウザ印刷/PDF・狭幅入力画面でのプレビュー退避と支援技術。');
    } catch (error) { log(`FAIL: ${error.message}`); }
    finally { button.disabled = false; }
  });
})();

// Task 3: opt-in editor checks. Synthetic events are not evidence of real IME behavior.
(function () {
  'use strict';
  const panel = document.createElement('section');
  const heading = document.createElement('h2'); heading.textContent = '入力フォームのチェック';
  const description = document.createElement('p'); description.textContent = '架空の2職種をメモリ上だけで編集します。実DBにアクセスしません。実際のIME・ファイル選択・狭い画面の描画は下の手順で確認してください。';
  const run = document.createElement('button'); run.type = 'button'; run.textContent = '入力フォームの確認を実行';
  const output = document.createElement('pre'); output.setAttribute('role', 'status'); output.textContent = '未実行';
  const fixture = document.createElement('div');
  const manual = document.createElement('ol');
  for (const text of [
    'アプリ本体で確認用の職種を2つ作成し、異なる氏名・本文を入力。入力直後に職種や書類を切り替え、再読み込み後も内容が混ざらないことを確認する。',
    '日本語IMEで見出し・本文を変換し、候補選択・確定・キャレット位置が失われないことを確認する。変換中と確定直後に切り替える操作も確認する（合成イベントでは代替不可）。',
    '写真を確定した後、別の写真を選択して切り抜きをキャンセルする。元の写真が保持されること、ファイル選択自体のキャンセル・不正画像の読み込みでも置換されないことを確認する。',
    '行・会社・任意セクション・会社内の小見出しを上下移動し、対応する入力値とフォーカスが移動した項目に残ることを確認する。',
    '本文サイズ9/14pt、行間1.2/2.0、余白10/25mmの両端を数値入力とスライダーで確認し、初期値へ戻す。',
    'ウィンドウを1000px以下にして「入力」「プレビュー」を切り替え、片方だけが表示され、入力値が保持されることを確認する。',
    '保存失敗時は再試行でき、職種・書類の切り替えを停止することを確認する。PDFとバックアップから入力内容を取り出せるかは下の出力チェックで確認する。'
  ]) { const item = document.createElement('li'); item.textContent = text; manual.append(item); }
  panel.append(heading, description, run, output, manual, fixture); document.body.append(panel);
  function loadScript(name) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = `../src/${name}.js`; script.onload = resolve; script.onerror = () => reject(new Error(`${name}.jsを読み込めません`)); document.head.append(script);
    });
  }
  run.addEventListener('click', async () => {
    run.disabled = true; output.textContent = '';
    const log = text => { output.textContent += `${text}\n`; };
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    let mounted;
    try {
      if (!ResumeStudio.Photo) await loadScript('photo');
      if (!ResumeStudio.Editor) await loadScript('editor');
      const { Model, Editor, Backup } = ResumeStudio;
      const roles = [Model.createRole('確認職種A'), Model.createRole('確認職種B')];
      let notifications = 0;
      function mount(index, kind = 'resume', readOnly = false) {
        mounted?.destroy();
        mounted = Editor.mount(fixture, { role: roles[index], kind, readOnly, onChange: role => { roles[index] = role; notifications++; } });
      }
      function input(control, value) { control.value = value; control.dispatchEvent(new Event('input', { bubbles: true })); }
      mount(0);
      const name = fixture.querySelector('[data-field="name"]');
      input(name, '確認用A');
      assert(fixture.querySelector('[data-field="name"]') === name, '入力でフォームが再生成されました');
      await mounted.commitPending(); mount(1); input(fixture.querySelector('[data-field="name"]'), '確認用B'); await mounted.commitPending(); mount(0);
      assert(fixture.querySelector('[data-field="name"]').value === '確認用A' && roles[1].profile.name === '確認用B', '職種間の内容が混ざりました');
      log('PASS: 2職種のメモリ上の独立入力・フォームの同一性');
      const headingInput = fixture.querySelector('[data-field^="heading-"]'); input(headingInput, '任意の見出し');
      assert(roles[0].resume.blocks[0].heading === '任意の見出し' && !headingInput.hasAttribute('maxlength'), '見出しに記号や制限があります');
      log('PASS: 見出しは入力した文字列をそのまま保持');
      const composingInput = fixture.querySelector('[data-field="name"]'); const before = notifications;
      composingInput.dispatchEvent(new CompositionEvent('compositionstart')); input(composingInput, '変換中');
      assert(notifications === before, 'composition中に通知しました');
      let committed = false; const waiting = mounted.commitPending().then(() => { committed = true; }); await Promise.resolve();
      assert(!committed, 'compositionの確定前にcommitしました');
      composingInput.dispatchEvent(new CompositionEvent('compositionend')); await waiting;
      assert(roles[0].profile.name === '変換中' && notifications > before, 'compositionendで値が反映されません');
      log('PASS: 合成compositionイベントの通知保留（実IMEは未確認）');
      const beforeFreeze = notifications;
      mounted.setFrozen(true);
      assert(fixture.querySelector('fieldset').disabled, '固定中もフォームが有効です');
      composingInput.dispatchEvent(new CompositionEvent('compositionstart'));
      composingInput.dispatchEvent(new Event('input', { bubbles: true }));
      composingInput.dispatchEvent(new CompositionEvent('compositionend'));
      assert(notifications === beforeFreeze, '固定中に入力または新しいcompositionを受け付けました');
      mounted.setFrozen(false);
      assert(!fixture.querySelector('fieldset').disabled, '固定の解除後もフォームが無効です');
      log('PASS: Editorの一時固定と解除（実IME開始可否は手動確認）');
      const firstBlock = fixture.querySelector('.block-card');
      firstBlock.querySelector('.add-row').click();
      const original = roles[0].resume.blocks[0].rows.map(row => row.id);
      const lastRow = firstBlock.querySelectorAll('.entry-row')[1];
      [...lastRow.querySelectorAll('button')].find(button => button.textContent === '上へ').click();
      assert(roles[0].resume.blocks[0].rows[0].id === original[1], '行の順序を変更できません');
      assert(document.activeElement.closest('.entry-row')?.dataset.id === original[1], '移動行にフォーカスがありません');
      log('PASS: 行の上下移動とフォーカス');
      const originalContains = fixture.contains;
      let membershipChecks = 0;
      fixture.contains = function (node) { membershipChecks++; return originalContains.call(this, node); };
      try {
        await mounted.commitPending();
        const initialChecks = membershipChecks;
        for (let index = 0; index < 12; index++) {
          const last = firstBlock.querySelectorAll('.entry-row')[1];
          [...last.querySelectorAll('button')].find(button => button.textContent === '上へ').click();
        }
        membershipChecks = 0; await mounted.commitPending();
        assert(membershipChecks === initialChecks, 'リスト再描画後に古いコントロール登録が残っています');
      } finally { fixture.contains = originalContains; }
      log('PASS: 行の繰り返し再描画でコントロール登録数が増えない');
      for (const [key, min, max] of [['fontSize', 9, 14], ['lineHeight', 1.2, 2], ['margin', 10, 25]]) {
        const control = fixture.querySelector(`[data-style="${key}"]`);
        for (const value of [min, max]) { input(control, String(value)); assert(roles[0].resume.style[key] === value, `${key}の境界値が反映されません`); }
        input(control, String(max + 10)); control.dispatchEvent(new Event('change', { bubbles: true }));
        assert(roles[0].resume.style[key] === max, `${key}が範囲を超えています`);
      }
      assert(Backup.decode(Backup.encode(roles)).length === 2, 'フォーム出力がモデル形式に適合しません');
      log('PASS: 書式の上下端・範囲制限とモデル検証');
      mount(0, 'career');
      [...fixture.querySelectorAll('button')].find(button => button.textContent === '＋ セクションを追加').click();
      assert(roles[0].career.blocks.at(-1).kind === 'text', '任意セクションを追加できません');
      log('PASS: 職務経歴書への任意セクション追加');
      const companyId = roles[0].career.blocks.find(block => block.kind === 'company').id;
      const companyCard = [...fixture.querySelectorAll('.block-card')].find(card => card.dataset.id === companyId);
      const fieldIds = roles[0].career.blocks.find(block => block.id === companyId).fields.map(field => field.id);
      [...companyCard.querySelectorAll('.entry-row')[1].querySelectorAll('button')].find(button => button.textContent === '上へ').click();
      assert(roles[0].career.blocks.find(block => block.id === companyId).fields[0].id === fieldIds[1], '会社内の小見出しを移動できません');
      [...companyCard.querySelector('.block-toolbar').querySelectorAll('button')].find(button => button.textContent === '上へ').click();
      assert(roles[0].career.blocks[0].id === companyId, '会社ブロックを移動できません');
      log('PASS: 会社と会社内の小見出しの上下移動');
      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jJFcAAAAASUVORK5CYII=';
      roles[0].profile.photo = { dataUrl: tinyPng, width: 1, height: 1 };
      mount(0);
      const previousPhoto = JSON.stringify(roles[0].profile.photo);
      const originalRead = ResumeStudio.Photo.read;
      const originalCrop = ResumeStudio.Photo.crop;
      try {
        ResumeStudio.Photo.read = async () => ({ dataUrl: tinyPng, width: 10, height: 10 });
        ResumeStudio.Photo.crop = async () => ({ dataUrl: tinyPng, width: 600, height: 800 });
        const file = fixture.querySelector('[data-field="photo"]');
        Object.defineProperty(file, 'files', { configurable: true, value: [new File(['fake'], 'test.png', { type: 'image/png' })] });
        file.dispatchEvent(new Event('change'));
        await new Promise(resolve => setTimeout(resolve, 0));
        assert(!fixture.querySelector('.crop-panel').hidden, '切り抜き調整が開きません');
        [...fixture.querySelector('.crop-panel').querySelectorAll('button')].find(button => button.textContent === 'キャンセル').click();
        assert(JSON.stringify(roles[0].profile.photo) === previousPhoto, 'キャンセルで既存の写真が変更されました');
        log('PASS: 写真切り抜きのキャンセルで既存写真を保持（Photo APIはスタブ）');
      } finally { ResumeStudio.Photo.read = originalRead; ResumeStudio.Photo.crop = originalCrop; }
      mount(0, 'resume', true); assert(fixture.querySelector('fieldset').disabled, '閲覧時にフォームが編集可能です');
      log('PASS: 閲覧モードのfieldset無効化');
      log('未確認: 実IME・写真デコードとキャンセル・狭い画面・実DB再読み込み・保存失敗時のApp切替停止・プレビュー/PDF。');
    } catch (error) { log(`FAIL: ${error.message}`); }
    finally { mounted?.destroy(); run.disabled = false; }
  });
})();

// Task 5: real decode checks plus explicit end-to-end manual checks.
(function () {
  'use strict';
  const panel = document.createElement('section');
  const heading = document.createElement('h2'); heading.textContent = 'PDF・バックアップの確認';
  const description = document.createElement('p'); description.textContent = '自動チェックは、このページ内で生成したPNGと不正画像だけを扱い、アプリの保存内容は変更しません。印刷・ダウンロードとアプリ全体の操作は以下の手動手順で確認します。';
  const button = document.createElement('button'); button.type = 'button'; button.textContent = 'バックアップ写真の実デコードを確認';
  const output = document.createElement('pre'); output.setAttribute('role', 'status'); output.textContent = '未実行';
  const manual = document.createElement('ol');
  for (const text of [
    'アプリ本体で架空の職種を2つ作る。各職種の履歴書・職務経歴書に異なる目印を入れる。本文の入力直後（日本語IMEの確定直後も）に「バックアップ」を押し、ダウンロードしたJSONに最新の目印と両職種が入っていることを確認する。',
    '同じJSONを「読み込み」で追加し、同名に番号が付き既存職種が変わらないことを確認する。写真の多いバックアップを読む間に既存職種を編集し、その最新入力が読み込み後も残ることを確認する。読み込み後の「保存済み」と再読み込み後の内容も確認する。',
    '架空バックアップのコピーで1件のphotoを {"dataUrl":"data:image/png;base64,iVBORw0KGgo=","width":1,"height":1} に変更し、読み込む。構造上はPNGでもデコード不能なので全体が中止され、正常な職種も追加されないことを確認する。ファイル選択のキャンセルも変更を起こさないことを確認する。',
    '保存失敗を再現する場合は実データを退避した専用プロファイルを使う。保存失敗が表示された状態で新しい目印を入力し、JSON書き出しとPDFに最新入力が含まれることを確認する。実データのDB削除や破損による再現は行わない。',
    '選択中の職種の「履歴書」で入力直後にPDFを開き、対象の履歴書だけが出ることを確認する。「職務経歴書」も同様に確認する。A4・100%・余白なし・ヘッダーとフッターOFFで保存し、PDFを再度開いて写真、長文、改ページ、欠落・重複を確認する。',
    '印刷画面をキャンセルし、タブ名が元に戻り、入力・職種切り替え・再印刷が使えることを確認する。画面が「PDF保存完了」と誤表示しないことも確認する。2つ目の閲覧専用タブでは「読み込み」が無効で、PDFとJSONは書き出せることを確認する。'
  ]) { const item = document.createElement('li'); item.textContent = text; manual.append(item); }
  panel.append(heading, description, button, output, manual); document.body.append(panel);
  button.addEventListener('click', async () => {
    button.disabled = true; output.textContent = '';
    const log = message => { output.textContent += `${message}\n`; };
    try {
      if (!ResumeStudio.Photo) await new Promise((resolve, reject) => {
        const script = document.createElement('script'); script.src = '../src/photo.js'; script.onload = resolve; script.onerror = () => reject(new Error('photo.jsを読み込めません')); document.head.append(script);
      });
      const canvas = document.createElement('canvas'); canvas.width = 3; canvas.height = 4;
      canvas.getContext('2d').fillRect(0, 0, 3, 4);
      await ResumeStudio.Photo.validateDataUrl(canvas.toDataURL('image/png'));
      log('PASS: ブラウザ生成PNGの実デコード');
      for (const [label, url] of [
        ['途中で切れたPNG', 'data:image/png;base64,iVBORw0KGgo='],
        ['PNGに偽装したSVG', 'data:image/png;base64,PHN2Zz48L3N2Zz4='],
        ['外部URL', 'https://example.invalid/photo.png']
      ]) {
        let rejected = false;
        try { await ResumeStudio.Photo.validateDataUrl(url); } catch (_) { rejected = true; }
        if (!rejected) throw new Error(`${label}を拒否しませんでした`);
        log(`PASS: ${label}の拒否`);
      }
      log('PDF・実ダウンロード・App全体の操作は上記の手動手順で別途確認してください。');
    } catch (error) { log(`FAIL: ${error.message}`); }
    finally { button.disabled = false; }
  });
})();
