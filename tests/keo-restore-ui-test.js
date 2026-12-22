// Bringing an identity back from a backup as a person does it (kernel RestoreDialog and the sign-in window's "Restore from a backup ..." button, LoginDialog; LocalIdentity
// restorePick, restorePreview, restoreRun and restoreForget over the shell's ops), by REAL clicks against a real built package and a virtual authenticator (with PRF):
//   - the sign-in window of a webputer with no identity: the green "Restore from a backup ..." beside the link button; with an identity listed it is plain, not green;
//   - the restore window's first step (folder, single file, Back to the sign-in window), the shell's question before the chooser (a No is information, not a fault), the
//     copies found grouped by identity and newest first with the newest selected, a click on another copy moving the selection, a file that looks like ours but is not a
//     backup named with the reader's sentence;
//   - "Restore <name>?": what the file is, the eight check words, Back keeping the selection; a copy of an identity that is already here shows the refusal in red with no
//     Restore button; a single file goes straight to this step and Back returns to the first;
//   - the shell's question before the passkey (a No restores nothing), then a Yes: the passkey ONCE (the authenticator's sign counter), "Restored", and Sign in returning to the
//     sign-in window where the identity is listed; a restore that fails (the passkey is no longer on the authenticator) says why in red, nothing is written and the button reads "Try again";
//   - every text inside its box, nothing overlapping, the window inside the screen, the primary button green with white words, no DID in any word of the window, no request
//     outside the package, no page error.
// The folder and file choosers are STAND-INS (a native chooser cannot be driven): they hand out directory and file handles of the browser's private file system.
// Usage: [KEO_HEADLESS=1] node tests/keo-restore-ui-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
// The package must hold the kernel change (RestoreDialog.js, LoginDialog.js, LocalIdentity.js) and the shell's keo-restore.js.
// NOT shown: a real chooser, a real disk, a real authenticator, a headed run, a narrow window, a folder with hundreds of copies drawn, the pictures looked at by a person
// (screenshots are saved in the work dir and were looked at by the author only).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1100) : '')); }

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT);
  const kf = (f) => path.join(EXT, 'core', 'lively', 'identity', f);
  check('the package holds the kernel files RestoreDialog.js, LoginDialog.js and LocalIdentity.js with the change', fs.existsSync(kf('RestoreDialog.js')) && /restoreBackupBtn/.test(fs.readFileSync(kf('LoginDialog.js'), 'utf8')) && /restorePick/.test(fs.readFileSync(kf('LocalIdentity.js'), 'utf8')));
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-rsui'), Object.assign({ headless, viewport: { width: 1280, height: 800 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [], outside = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about):/.test(u) && u !== 'https://www.youtube.com/iframe_api') outside.push(u.slice(0, 120)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.reduce((a, c) => a + c.signCount, 0);
    await page.addInitScript(() => {
      window.__chooser = { dir: 0, file: 0, filePick: null };
      window.showDirectoryPicker = async () => { window.__chooser.dir++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); };
      window.showOpenFilePicker = async () => { window.__chooser.file++; const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); return [await d.getFileHandle(window.__chooser.filePick)]; };
    });
    const worldFrame = () => page.frames().find((f) => /world\.html$/.test(f.url()));
    async function open(hash) {
      await sleep(1500);
      await page.goto('about:blank');
      await page.goto(`chrome-extension://${ID}/start.html${hash === undefined ? '#guest' : hash}`);
      let frame = null;
      for (let i = 0; i < 120 && !frame; i++) { await sleep(300); frame = worldFrame(); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
      for (let i = 0; i < 100 && !(await page.evaluate(() => !!(window.keoRestore && window.keoIdentity && window.keoBackup)).catch(() => false)); i++) await sleep(200);
      return frame;
    }
    let frame = await open();
    const call = (op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent, yes: r.querySelector('.yes').textContent } : null; });
    async function answerQuestion(yes) {
      let q = null; for (let i = 0; i < 80 && !(q = await question()); i++) await sleep(100);
      if (q) await page.locator('#keo-confirm button.' + (yes ? 'yes' : 'no')).click();
      return q;
    }
    async function ask(op, args, yes) { const p = call(op, args); const q = await answerQuestion(yes); return { q, a: await p }; }
    const putFile = (name, text) => page.evaluate(async ([n, t]) => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }, [name, text]);
    const folderNames = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const o = []; for await (const [n] of d.entries()) o.push(n); return o; });
    const setPick = (n) => page.evaluate((x) => { window.__chooser.filePick = x; }, n);
    const chosen = () => page.evaluate(() => window.__chooser);

    // ---- setup: two identities with copies in a folder, a file that looks like ours but is not, then both identities removed (as if the browser had lost its data) ----
    let a = await ask('backup.pick', {}, true);
    check('(setup) the backup folder is chosen', a.a.ok && a.a.r.folder === 'keo-backup', a.a);
    let r = await call('identity.create', { label: 'Work', backup: 'folder' });
    const WORK_DID = r.r && r.r.did;
    check('(setup) Work is made with its first copy', r.ok && r.r.backup && r.r.backup.saved === true, r);
    await call('session.signOut'); frame = await open();
    r = await call('identity.create', { label: 'Ada', backup: 'folder' });
    const ADA = r.r && r.r.did;
    // an identity with post-quantum keys is restored with two passkey prompts and the shell's question says so; a classical one with one
    const adaState = await call('pq.state');
    const PROMPTS = adaState.ok && adaState.r.hasKeys === true ? 2 : 1;
    console.log('NOTE Ada has post-quantum keys: ' + (PROMPTS === 2));
    check('(setup) Ada is made with its first copy', r.ok && r.r.backup && r.r.backup.saved === true, r);
    await sleep(1100);
    a = await ask('backup.now', {}, true);
    check('(setup) Ada gets a second copy', a.a.ok, a.a);
    const ov = await call('backup.overview');
    const adaNames = ov.ok ? ov.r.copies.map((c) => c.name) : [];
    check('(setup) the shell names Ada\'s two own copies', adaNames.length === 2, ov);
    await putFile('keo-identity-ab12cd34-2026-12-01-100000.json', 'this is not a backup');
    await putFile('notes.txt', 'this is not a backup either');
    const names = await folderNames();
    const adaFile = names.filter((n) => /^keo-identity-/.test(n) && !/ab12cd34/.test(n));
    check('(setup) the folder holds three real copies and the two other files', adaFile.length === 3 && names.length === 5, names);
    a = await ask('identity.remove', { did: ADA }, true);      // Ada is the signed-in one: removing her reloads the page
    frame = await open();
    a = await ask('identity.remove', { did: WORK_DID }, true);
    frame = await open('');
    r = await call('identity.list');
    check('(setup) no identity is left on this webputer', r.ok && r.r.length === 0, r);

    // ---- the window helpers ----
    const lib = `
      window.mf = (n) => { let h = null; (function w(m) { if (m.name === n && !h) h = m; (m.submorphs || []).forEach(w); })($world); return h; };
      window.dlg = () => window.mf('IdentityRestoreDialog') || window.mf('IdentityLoginDialog');
    `;
    async function ensureLib(f) { await f.evaluate((l) => { if (!window.mf) (0, eval)(l); }, lib); }
    async function waitFor(fn, what, ms) {
      const t0 = Date.now();
      while (Date.now() - t0 < (ms || 30000)) {
        try { const f = worldFrame(); await ensureLib(f); if (await f.evaluate(fn)) return true; } catch (e) { /* being replaced */ }
        await sleep(250);
      }
      throw new Error('timed out waiting for ' + what);
    }
    const shown = () => worldFrame().evaluate(() => {
      const out = { which: null, title: null, pieces: {}, win: null, words: [] };
      const d = window.dlg(); if (!d) return out;
      out.which = d.name; out.title = d.getTitle ? d.getTitle() : null;
      const wb = d.renderContext().shapeNode.getBoundingClientRect();
      out.win = { x: wb.left, y: wb.top, w: wb.width, h: wb.height, innerW: window.innerWidth, innerH: window.innerHeight };
      (function w(m) {
        if (m.name && /^(rs|restoreBackupBtn|linkWebputerBtn|identityBtn|statusText|newIdentityBtn|closeBtn)/.test(m.name) && !out.pieces[m.name]) {
          const n = m.renderContext().shapeNode, b = n.getBoundingClientRect();
          let ink = null, bg = getComputedStyle(n).backgroundColor;
          const isBtn = !!(m.getLabel && m.label);
          if (isBtn) { const ln = m.label.renderContext && m.label.renderContext().shapeNode; if (ln) ink = getComputedStyle(ln.querySelector('*') || ln).color; }
          const inner = n.querySelector('div'), clipH = (inner ? inner.scrollHeight : n.scrollHeight) - n.clientHeight;
          out.pieces[m.name] = { x: b.left, y: b.top, w: b.width, h: b.height, text: isBtn ? m.getLabel() : (m.textString !== undefined ? m.textString : null), ink, bg, button: isBtn, active: m.isActive, clip: clipH };
        }
        if (m.textString) out.words.push(m.textString);
        if (m.getLabel && m.label && m.getLabel()) out.words.push(m.getLabel());
        (m.submorphs || []).forEach(w);
      })(d);
      return out;
    });
    async function until(pred, what, ms) { const t0 = Date.now(); let s; while (Date.now() - t0 < (ms || 20000)) { s = await shown(); if (pred(s)) return s; await sleep(250); } throw new Error('timed out waiting for ' + what + ' (title ' + (s && s.title) + ', pieces ' + Object.keys((s && s.pieces) || {}).join(',') + ')'); }
    const center = (p) => [p.x + p.w / 2, p.y + p.h / 2];
    async function click(name) {
      let p; for (let i = 0; i < 25 && !p; i++) { p = (await shown()).pieces[name]; if (!p) await sleep(200); }
      if (!p) throw new Error('no piece ' + name);
      const off = await page.locator('#world').boundingBox(), [x, y] = center(p);
      await page.mouse.click(off.x + x, off.y + y);
    }
    const nonOverlap = (s, ns) => { ns = ns.filter((n) => !s.pieces[n + 'Text']); const ps = ns.map((n) => s.pieces[n]).filter(Boolean); for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { const A = ps[i], B = ps[j]; if (A.x < B.x + B.w - 1 && B.x < A.x + A.w - 1 && A.y < B.y + B.h - 1 && B.y < A.y + A.h - 1) return false; } return true; };
    const insideScreen = (s) => s.win.x >= 0 && s.win.y >= 0 && s.win.x + s.win.w <= s.win.innerW && s.win.y + s.win.h <= s.win.innerH;
    const textsOf = (s) => Object.keys(s.pieces).filter((n) => !s.pieces[n].button);
    const noneClipped = (s) => textsOf(s).every((n) => s.pieces[n].clip <= 1);
    const shot = async (name) => { try { await page.screenshot({ path: path.join(WORK, 'rs-' + name + '.png') }); } catch (e) { /* a picture is a help, not a check */ } };
    const GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)';
    const noDid = (s) => !s.words.some((w) => String(w).indexOf(ADA) >= 0 || String(w).indexOf(WORK_DID) >= 0 || /keo:[A-Za-z0-9_-]{20,}/.test(String(w)));

    // ================================================================ 1. the sign-in window with no identity
    try { await waitFor(() => !!document.querySelector('.kl-go') || !!document.querySelector('[data-kl="login"]'), 'the start page'); } catch (e) { await shot('00-no-start-page'); console.log('frames: ' + page.frames().map((f) => f.url().slice(-40)).join(' | ') + ' / ' + (await worldFrame().evaluate(() => document.body.innerHTML.slice(0, 300)).catch((x) => String(x)))); throw e; }
    await sleep(1500);
    await worldFrame().locator('.kl-go').click();
    let s = await until((x) => x.which === 'IdentityLoginDialog' && !!x.pieces.restoreBackupBtn, 'the sign-in window with the restore button');
    check('the sign-in window with no identity says so and shows the link button and the restore button', /There is no identity on this webputer yet/.test(s.words.join('|')) && !!s.pieces.linkWebputerBtn && !!s.pieces.restoreBackupBtn, s.words);
    check('the restore button reads "Restore from a backup ..." and is green with white words', s.pieces.restoreBackupBtn.text === 'Restore from a backup ...' && s.pieces.restoreBackupBtn.bg === GREEN && s.pieces.restoreBackupBtn.ink === WHITE, s.pieces.restoreBackupBtn);
    check('the link button stays plain and comes first', s.pieces.linkWebputerBtn.bg !== GREEN && s.pieces.linkWebputerBtn.y < s.pieces.restoreBackupBtn.y, [s.pieces.linkWebputerBtn, s.pieces.restoreBackupBtn]);
    check('nothing overlaps in the sign-in window, it is on the screen and its texts are not clipped', nonOverlap(s, ['linkWebputerBtn', 'restoreBackupBtn', 'statusText', 'newIdentityBtn', 'closeBtn']) && insideScreen(s) && noneClipped(s), s.win);
    await shot('01-signin-empty');

    // ================================================================ 2. the first step
    await click('restoreBackupBtn');
    s = await until((x) => x.which === 'IdentityRestoreDialog' && !!x.pieces.rsFolder, 'the restore window');
    check('the restore button replaces the sign-in window with the restore window, titled "Restore from a backup"', s.title === 'Restore from a backup' && !(await worldFrame().evaluate(() => !!window.mf('IdentityLoginDialog'))), s.title);
    check('the first step: "Where is your backup?", the green folder button and the plain file button', s.pieces.rsLead.text === 'Where is your backup?' && s.pieces.rsFolder.text === 'Choose the backup folder …' && s.pieces.rsFolder.bg === GREEN && s.pieces.rsFolder.ink === WHITE && s.pieces.rsFile.text === 'Choose a single file …' && s.pieces.rsFile.bg !== GREEN, [s.pieces.rsFolder, s.pieces.rsFile]);
    check('the first step says keo must ask again for the folder, that the passkey is asked once, and that a lost passkey cannot be helped by a file', /keo has to ask again where the folder is/.test(s.pieces.rsSmall1.text) && /A restore asks for your passkey once \(twice for an identity with quantum-safe keys\)\./.test(s.pieces.rsSmall2.text) && /If you have lost the passkey, a backup cannot help: the file can only be opened with the passkey that made it\./.test(s.pieces.rsLost.text), [s.pieces.rsSmall1.text, s.pieces.rsSmall2.text, s.pieces.rsLost.text]);
    check('the first step: nothing overlaps, it is on the screen, texts not clipped, no chooser has run', nonOverlap(s, ['rsLead', 'rsFolder', 'rsFile', 'rsSmall1', 'rsSmall2', 'rsLost', 'rsBack']) && insideScreen(s) && noneClipped(s) && (await chosen()).dir === 0 && (await chosen()).file === 0, s.win);
    await shot('02-where');
    await click('rsBack');
    s = await until((x) => x.which === 'IdentityLoginDialog' && !!x.pieces.restoreBackupBtn, 'Back to the sign-in window');
    check('Back on the first step returns to the sign-in window', s.title === 'Sign in', s.title);
    await click('restoreBackupBtn');
    await until((x) => x.which === 'IdentityRestoreDialog' && !!x.pieces.rsFolder, 'the restore window again');

    // ---- a No to the shell's question is information, not a fault ----
    await click('rsFolder');
    let q = await answerQuestion(false);
    check('the shell asks its question before any chooser (it names a folder look-up and says nothing is changed)', q && q.title === 'Look in a folder for a backup?' && /Nothing is changed and no passkey is asked yet/.test(q.text), q);
    s = await until((x) => !!x.pieces.rsNote && !!x.pieces.rsFolder && x.pieces.rsFolder.active !== false, 'the note after a No');
    check('a No leaves the first step with the shell\'s sentence in an amber (information) box and no chooser run', s.pieces.rsNoteText.text === 'Nothing was chosen: it was not confirmed.' && (await chosen()).dir === 0, s.pieces.rsNoteText);
    const noteBox = await worldFrame().evaluate(() => { const m = window.mf('rsNote'); return m ? getComputedStyle(m.renderContext().shapeNode).backgroundColor : null; });
    check('that box is amber, not red', noteBox === 'rgb(255, 247, 230)', noteBox);
    await sleep(10500);

    // ================================================================ 3. the copies found
    const s0 = await signCount();
    await click('rsFolder');
    q = await answerQuestion(true);
    s = await until((x) => x.title === 'Restore from a backup' && !!x.pieces.rsFound, 'the list');
    check('a Yes runs the chooser once and the list says where the copies were found', (await chosen()).dir === 1 && /^Found in keo-backup:$/.test(s.pieces.rsFound.text), [await chosen(), s.pieces.rsFound.text]);
    check('the list has one block for each identity, the newest copy first: Ada (two copies, the newest selected) and Work (one)', s.pieces.rsGroup0.text === 'Ada' && s.pieces.rsGroup1.text === 'Work' && !!s.pieces.rsCopy0_1 && !s.pieces.rsCopy0_2 && !!s.pieces.rsCopy1_0 && !s.pieces.rsCopy1_1, Object.keys(s.pieces));
    check('the rows say when, how many changes and how big; the first is marked selected with a dot', /^●  \d+ [A-Z][a-z]{2} \d{4}, \d\d:\d\d   ·   [01] changes?   ·   \d+ KB$/.test(s.pieces.rsCopy0_0.text) && /^○  /.test(s.pieces.rsCopy0_1.text) && /^○  /.test(s.pieces.rsCopy1_0.text), [s.pieces.rsCopy0_0.text, s.pieces.rsCopy0_1.text, s.pieces.rsCopy1_0.text]);
    check('the two files that look like keo backups but are not: the one with our name is named with the reader\'s sentence, the plain note is left out', /keo-identity-ab12cd34-2026-12-01-100000\.json: /.test(s.pieces.rsRefused0.text) && !s.words.some((w) => /notes\.txt/.test(w)) && s.pieces.rsRefusedHead.text === 'Not usable:', [s.pieces.rsRefused0 && s.pieces.rsRefused0.text]);
    check('Next is green and Back is plain; the hint about the newest copy is there', s.pieces.rsNext.bg === GREEN && s.pieces.rsNext.ink === WHITE && s.pieces.rsBack.bg !== GREEN && /Choose the newest copy unless you have a reason not to/.test(s.pieces.rsHint.text), [s.pieces.rsNext, s.pieces.rsHint.text]);
    check('the list: nothing overlaps, it is on the screen, texts not clipped, no DID in any word', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s) && noDid(s), { win: s.win });
    check('choosing the folder asked no passkey', (await signCount()) === s0);
    await shot('03-list');
    await click('rsCopy1_0');
    s = await until((x) => x.pieces.rsCopy1_0 && /^●  /.test(x.pieces.rsCopy1_0.text), 'the selection moves');
    check('a click on another copy moves the dot to it and takes it from the first', /^○  /.test(s.pieces.rsCopy0_0.text) && /^●  /.test(s.pieces.rsCopy1_0.text), [s.pieces.rsCopy0_0.text, s.pieces.rsCopy1_0.text]);
    await click('rsCopy0_0');
    await until((x) => x.pieces.rsCopy0_0 && /^●  /.test(x.pieces.rsCopy0_0.text), 'the selection back');

    // ================================================================ 4. what the file is
    await click('rsNext');
    s = await until((x) => x.title === 'Restore Ada?' && !!x.pieces.rsRestore, 'the preview');
    check('the preview is titled "Restore Ada?" and shows name, when it was made, the copy and the changes', s.pieces.rsName.text === 'Ada' && /^\d+ [A-Z][a-z]{2} \d{4}$/.test(s.pieces.rsMade.text) && /^\d+ [A-Z][a-z]{2} \d{4}, \d\d:\d\d$/.test(s.pieces.rsCopyFrom.text) && /^[01] recorded$/.test(s.pieces.rsChanges.text), [s.pieces.rsName.text, s.pieces.rsMade.text, s.pieces.rsCopyFrom.text, s.pieces.rsChanges.text]);
    check('the eight check words are shown, eight words apart', s.pieces.rsWords && s.pieces.rsWords.text.split('  ·  ').length === 8 && s.pieces.rsWords.text.split('  ·  ').every((w) => /^[a-z]+$/.test(w)), s.pieces.rsWords && s.pieces.rsWords.text);
    check('the passkey sentence says once, a new key for this webputer, the old keys stay listed', /Your passkey will be asked once \(twice for an identity with quantum-safe keys\)\..*new key for this webputer.*Your old keys stay listed there\./.test(s.pieces.rsPasskey.text), s.pieces.rsPasskey.text);
    check('Restore is green with white words; no problem box', s.pieces.rsRestore.text === 'Restore' && s.pieces.rsRestore.bg === GREEN && s.pieces.rsRestore.ink === WHITE && !s.pieces.rsProblem, s.pieces.rsRestore);
    check('the preview: nothing overlaps, it is on the screen, texts not clipped, no DID in any word', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s) && noDid(s), s.win);
    await shot('04-preview');
    await click('rsBack');
    s = await until((x) => x.pieces.rsCopy0_0 && /^●  /.test(x.pieces.rsCopy0_0.text), 'Back to the list');
    check('Back from the preview returns to the list with the same copy selected', s.title === 'Restore from a backup', s.title);
    await click('rsNext');
    await until((x) => x.title === 'Restore Ada?' && !!x.pieces.rsRestore, 'the preview again');

    // ================================================================ 5. the restore
    await click('rsRestore');
    q = await answerQuestion(false);
    check('the shell asks its question naming the identity and the passkey; a No restores nothing and says so in amber', q && q.title === 'Restore Ada on this webputer?' && (PROMPTS === 2 ? /Your passkey is asked twice: once to unlock the identity and once to approve the new key for this webputer\./ : /Your passkey is asked once\./).test(q.text), q);
    s = await until((x) => !!x.pieces.rsNote && x.pieces.rsRestore && x.pieces.rsRestore.active !== false, 'the note after a No to the restore');
    check('after that No the note is the shell\'s sentence, the button still reads "Restore" (not a failure) and nothing was restored', s.pieces.rsNoteText.text === 'Not restored: it was not confirmed.' && s.pieces.rsRestore.text === 'Restore' && !(await call('identity.list')).r.length, s.pieces.rsNoteText);
    await sleep(10500);
    const before = await signCount();
    await click('rsRestore');
    q = await answerQuestion(true);
    s = await until((x) => x.title === 'Restored', 'the done window', 40000);
    const prompts = (await signCount()) - before;
    check('a Yes restores and the passkey was used exactly ONCE, TWICE for an identity with post-quantum keys (the sign counter went up by ' + prompts + ')', prompts === PROMPTS, [prompts, PROMPTS]);
    check('"Restored": the identity is back on this webputer and the person is told to sign in with the passkey', s.pieces.rsDoneLead.text === 'Ada is back on this webputer. Sign in with your passkey to use it.', s.pieces.rsDoneLead.text);
    check('it does not claim a new copy was written, and says how to keep backups in a folder', !s.words.some((w) => /has also written|wrote a new copy|saved a new copy/i.test(w)) && (!!s.pieces.rsDoneNoFolder || !!s.pieces.rsDoneFolder), s.words);
    check('Sign in is green with white words; the window is on the screen, nothing overlaps or is clipped, no DID', s.pieces.rsSignIn.bg === GREEN && s.pieces.rsSignIn.ink === WHITE && nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s) && noDid(s), s.win);
    await shot('05-done');
    r = await call('identity.list');
    check('the identity is back under the SAME DID and was not signed in', r.ok && r.r.some((x) => x.did === ADA && x.label === 'Ada') && (await call('session.current')).r === null, r);
    await click('rsSignIn');
    s = await until((x) => x.which === 'IdentityLoginDialog' && !!x.pieces.identityBtn, 'the sign-in window with Ada');
    check('Sign in returns to the sign-in window, where Ada is now listed', s.pieces.identityBtn.text === 'Ada', s.pieces.identityBtn);
    check('with an identity listed the restore button is plain, not green', s.pieces.restoreBackupBtn.bg !== GREEN && s.pieces.restoreBackupBtn.text === 'Restore from a backup ...', s.pieces.restoreBackupBtn);
    check('the sign-in window with an identity: nothing overlaps, on the screen, not clipped', nonOverlap(s, ['identityBtn', 'linkWebputerBtn', 'restoreBackupBtn', 'statusText', 'newIdentityBtn', 'closeBtn']) && insideScreen(s) && noneClipped(s), s.win);
    await shot('06-signin-with-ada');

    // ================================================================ 6. a single file
    await click('restoreBackupBtn');
    await until((x) => x.which === 'IdentityRestoreDialog' && !!x.pieces.rsFile, 'the restore window (file)');
    await setPick('notes.txt');
    await sleep(10500);
    await click('rsFile');
    await answerQuestion(true);
    s = await until((x) => !!x.pieces.rsNoteText && !/^Waiting/.test(x.pieces.rsNoteText.text) && x.title === 'Restore from a backup' && !x.pieces.rsFound, 'the note after a file that is not a backup');
    const bad = await worldFrame().evaluate(() => { const m = window.mf('rsNote'); return m ? getComputedStyle(m.renderContext().shapeNode).backgroundColor : null; });
    check('a file that is not a backup is refused in red, by name, in the reader\'s sentence, and the person stays on the first step', /^notes\.txt: .*not a keo identity backup/.test(s.pieces.rsNoteText.text) && bad === 'rgb(253, 238, 236)' && !!s.pieces.rsFolder, [s.pieces.rsNoteText.text, bad]);
    await shot('07-file-refused');
    await setPick(adaNames[0]);
    await sleep(10500);
    await click('rsFile');
    await answerQuestion(true);
    s = await until((x) => x.title === 'Restore Ada?' && !!x.pieces.rsProblem, 'a copy of an identity that is already here');
    check('a single file goes straight to the preview; a copy of an identity already here shows the shell\'s sentence in red', s.pieces.rsProblemText.text === 'This identity is already on this device.', s.pieces.rsProblemText.text);
    check('that preview has no Restore button, no check words and no passkey sentence', !s.pieces.rsRestore && !s.pieces.rsWords && !s.pieces.rsPasskey && !s.pieces.rsLink, Object.keys(s.pieces));
    check('that preview: nothing overlaps, on the screen, not clipped', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s), s.win);
    await shot('08-already-here');
    await click('rsBack');
    s = await until((x) => x.title === 'Restore from a backup' && !!x.pieces.rsFolder && !x.pieces.rsFound, 'Back to the first step from a single file');
    check('Back from a single file returns to the first step, not to a list', !!s.pieces.rsFile, Object.keys(s.pieces));

    // ================================================================ 7. a restore that fails
    await sleep(10500);
    await click('rsFolder');
    await answerQuestion(true);
    s = await until((x) => !!x.pieces.rsFound && x.pieces.rsGroup0, 'the list for Work');
    check('Ada is still listed in the folder after her restore (nothing in the folder was changed)', s.pieces.rsGroup0.text === 'Ada' || s.pieces.rsGroup1.text === 'Ada', [s.pieces.rsGroup0.text, s.pieces.rsGroup1 && s.pieces.rsGroup1.text]);
    const workRow = s.pieces.rsGroup0.text === 'Work' ? 'rsCopy0_0' : 'rsCopy1_0';
    await click(workRow);
    await until((x) => x.pieces[workRow] && /^●  /.test(x.pieces[workRow].text), 'Work selected');
    await click('rsNext');
    await until((x) => x.title === 'Restore Work?' && !!x.pieces.rsRestore, 'the preview of Work');
    await cdp.send('WebAuthn.clearCredentials', { authenticatorId });           // the passkey is no longer on the authenticator
    await sleep(10500);
    const listBefore = (await call('identity.list')).r.length;
    await click('rsRestore');
    await answerQuestion(true);
    s = await until((x) => !!x.pieces.rsNote && x.pieces.rsRestore && x.pieces.rsRestore.text === 'Try again', 'the failed restore', 40000);
    const badBox = await worldFrame().evaluate(() => { const m = window.mf('rsNote'); return m ? getComputedStyle(m.renderContext().shapeNode).backgroundColor : null; });
    check('a restore that fails (the passkey is gone) says why in red, offers "Try again" and stays on the preview', s.title === 'Restore Work?' && badBox === 'rgb(253, 238, 236)' && s.pieces.rsNoteText.text.length > 10, [s.title, badBox, s.pieces.rsNoteText.text]);
    check('and nothing was written: the list of identities is unchanged', (await call('identity.list')).r.length === listBefore && (await call('identity.list')).r.every((x) => x.did !== WORK_DID), await call('identity.list'));
    check('the failed preview: nothing overlaps, on the screen, not clipped', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s), s.win);
    await shot('09-failed');

    // ================================================================ 8. closing lets the shell forget
    // (the id is the one the window itself holds for the copy in front of it: an id that was never held would be refused whatever the window did)
    const heldId = await worldFrame().evaluate(() => window.dlg()._rs.id);
    r = await call('restore.preview', { id: heldId });
    check('(control) before the window is closed the shell still holds the copy in front of it: a preview of its id works', /^c\d+$/.test(heldId) && r.ok && r.r.label === 'Work', { heldId, r });
    await worldFrame().evaluate(() => { window.dlg().remove(); });
    await sleep(600);
    r = await call('restore.preview', { id: heldId });
    check('closing the restore window lets the shell forget what it read (a preview of that same id is refused)', !r.ok && /no longer in front of keo/.test(r.e), r);
    check('no page error, no request outside the package', errors.length === 0 && outside.length === 0, { errors, outside });
  } catch (e) {
    failed++; console.log('FAIL the run stopped: ' + (e && e.stack || e).toString().slice(0, 900));
  } finally {
    await ctx.close();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
