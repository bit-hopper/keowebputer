// The backup steps of making an identity as a person sees and uses them (kernel BackupStep, drawn inside the create window RegisterDialog; LocalIdentity backupState,
// backupPick and the create call's `backup` choice over the shell's ops), by REAL clicks and typing against a real built package and a virtual authenticator:
//   - "Create a passkey" on the start page opens "Back up your identity": the words, Continue grey and dead until a folder is chosen, the green Choose button;
//   - Choose folder: the SHELL's question (a real click on its button), then the folder's name in the field with a tick and the green Continue; a Cancel gives the
//     shell's sentence in red and changes nothing; a folder chosen earlier that needs the OK again says so and is chosen again;
//   - Skip …: "Skip the backup?" with its warning, "Choose a folder" and Back returning to the step with what was chosen kept, "Download a backup file instead";
//   - the form, Back from it to the folder step, a name typed with the keyboard, Create, the passkey notice, then the window that says what was made and what became of
//     the backup (saved in the folder / downloaded / no backup made / not saved with the reason) and Continue, which opens the new identity's page;
//   - every text inside its box (nothing clipped), nothing overlapping, the window inside the screen, the primary button green with white words, a long folder name cut.
// The folder chooser is a STAND-IN (a native chooser cannot be driven): `showDirectoryPicker` is replaced in the shell page by a function that hands out a real directory
// handle of the browser's private file system. The world's own copy of the page never opens a chooser (counted).
// Usage: [KEO_HEADLESS=1] node keo-backupstep-ui-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
// The package must hold the kernel change (BackupStep.js, RegisterDialog.js, LocalIdentity.js) and the shell's keo-backupdest.js.
// NOT shown: a real chooser, a real disk, a real authenticator, a narrow window, a person reading the words, the pictures looked at by a person (screenshots are saved
// and were looked at by the author only).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const bkNode = require(path.join(REPO, 'shell', 'keo-backup.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1100) : '')); }

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT);
  for (const f of ['BackupStep.js', 'RegisterDialog.js', 'LocalIdentity.js']) check('the package holds the kernel file ' + f + ' (it needs the change)', fs.existsSync(path.join(EXT, 'core', 'lively', 'identity', f)) && /bkChoose|backupPick|BackupStep/.test(fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8')));
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-bs'), Object.assign({ headless, viewport: { width: 1280, height: 800 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [], outside = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    // the start page's Musicpod asks for its player script (tests/keo-landing-test.js documents it); nothing else may leave the package
    page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about):/.test(u) && u !== 'https://www.youtube.com/iframe_api') outside.push(u.slice(0, 120)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.addInitScript(() => {
      window.__chooser = { calls: 0, next: 'ok', folderName: 'keo-backup' };
      window.showDirectoryPicker = async () => {
        window.__chooser.calls++;
        if (window.__chooser.next === 'abort') { const e = new Error('The user aborted a request.'); e.name = 'AbortError'; throw e; }
        const root = await navigator.storage.getDirectory();
        return root.getDirectoryHandle(window.__chooser.folderName, { create: true });
      };
    });
    const worldFrame = () => page.frames().find((f) => /world\.html$/.test(f.url()));

    // A fresh start page with the landing page's "Create a passkey" pressed: the window under test is open. The virtual authenticator holds at most three passkeys, so its
    // credentials are cleared first (a known limit of the stand-in; see dev.md section 11).
    async function fresh(opts) {
      opts = opts || {};
      await sleep(1200);
      await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
      await page.goto('about:blank');
      await page.goto(`chrome-extension://${ID}/start.html`);
      // an identity made before is still signed in (the session outlives a reload): end it, which reloads the page and shows the start page
      for (let i = 0; i < 40; i++) { await sleep(400); const f0 = worldFrame(); if (!f0) continue; const st = await f0.evaluate(() => (window.keo && keo.call) ? keo.call('session.current', {}, 10000).then((r) => (r ? 'in' : 'out'), () => 'err') : 'wait').catch(() => 'wait'); if (st === 'in') { await f0.evaluate(() => keo.call('session.signOut', {}, 10000).catch(() => {})).catch(() => {}); await sleep(2500); break; } if (st === 'out') break; }
      let frame = null;
      for (let i = 0; i < 120 && !frame; i++) { await sleep(400); frame = worldFrame(); if (frame) { try { if (!(await frame.locator('.kl-create').count())) frame = null; } catch (e) { frame = null; } } }
      await sleep(2000);
      if (opts.before) await opts.before();
      await frame.locator('.kl-create').click();
      await waitFor(frame, () => !!window.mf('bkChoose') || !!window.mf('labelInput'), 'the create window');
      return frame;
    }
    // helpers that run in the world frame
    const lib = `
      window.mf = (n) => { let h = null; (function w(m) { if (m.name === n && !h) h = m; (m.submorphs || []).forEach(w); })($world); return h; };
      window.dlg = () => window.mf('IdentityRegisterDialog');
    `;
    async function ensureLib(frame) { await frame.evaluate((l) => { if (!window.mf) (0, eval)(l); }, lib); }
    async function waitFor(frame, fn, what, ms) {
      const t0 = Date.now();
      while (Date.now() - t0 < (ms || 30000)) {
        try { await ensureLib(frame); if (await frame.evaluate(fn)) return true; } catch (e) { /* the frame is being replaced */ }
        await sleep(250);
      }
      throw new Error('timed out waiting for ' + what);
    }
    // what the window shows: every named piece with its box on the page, its words, whether its content is clipped
    const shown = (frame) => frame.evaluate(() => {
      const out = { title: null, pieces: {}, win: null };
      const d = window.dlg(); if (!d) return out;
      out.title = d.getTitle ? d.getTitle() : null;
      const wb = d.renderContext().shapeNode.getBoundingClientRect();
      out.win = { x: wb.left, y: wb.top, w: wb.width, h: wb.height, innerW: window.innerWidth, innerH: window.innerHeight, border: getComputedStyle(d.renderContext().shapeNode).backgroundColor };
      (function w(m) {
        if (m.name && /^(bk|registerBtn|registerCancelBtn|labelInput)/.test(m.name)) {
          const n = m.renderContext().shapeNode, b = n.getBoundingClientRect(), isBtn = !!m.getLabel && !m.textString && m.textString !== '';
          let ink = null, bg = getComputedStyle(n).backgroundColor, dis = null;
          if (m.getLabel) { const ln = m.label && m.label.renderContext && m.label.renderContext().shapeNode; if (ln) ink = getComputedStyle(ln.querySelector('*') || ln).color; dis = m.isActive === false || (m.getActive && !m.getActive()); }
          const inner = n.querySelector('div'), clipH = (inner ? inner.scrollHeight : n.scrollHeight) - n.clientHeight;
          out.pieces[m.name] = { x: b.left, y: b.top, w: b.width, h: b.height, text: m.getLabel && m.getLabel() ? m.getLabel() : (m.textString !== undefined ? m.textString : null), ink, bg, active: m.isActive, clip: clipH, button: !!(m.getLabel && m.getLabel()) };
        }
        (m.submorphs || []).forEach(w);
      })($world);
      return out;
    });
    const center = (p) => [p.x + p.w / 2, p.y + p.h / 2];
    async function click(frame, name) {            // a real mouse click on the middle of the named piece
      let s, p;
      for (let i = 0; i < 25 && !p; i++) { s = await shown(frame); p = s.pieces[name]; if (!p) await sleep(200); }
      if (!p) throw new Error('no piece ' + name);
      const off = await page.locator('#world').boundingBox(), [x, y] = center(p);
      await page.mouse.click(off.x + x, off.y + y);
    }
    const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent } : null; });
    async function answerQuestion(yes) {
      let q = null; for (let i = 0; i < 60 && !(q = await question()); i++) await sleep(100);
      if (q) await page.locator('#keo-confirm button.' + (yes ? 'yes' : 'no')).click();
      return q;
    }
    const folderFiles = () => page.evaluate(async (n) => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle(n); } catch (e) { return []; } const out = []; for await (const [name, h] of d.entries()) out.push({ name, text: await (await h.getFile()).text() }); return out; }, 'keo-backup');
    const emptyFolder = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const names = []; for await (const [n] of d.entries()) names.push(n); for (const n of names) await d.removeEntry(n); });
    const nonOverlap = (s, names) => { const ps = names.map((n) => s.pieces[n]).filter(Boolean); for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { const a = ps[i], b = ps[j]; if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) return false; } return true; };
    const insideScreen = (s) => s.win.x >= 0 && s.win.y >= 0 && s.win.x + s.win.w <= s.win.innerW && s.win.y + s.win.h <= s.win.innerH;
    // the world frame is replaced after Continue: wait for the home page of the identity with this label
    async function landedAs(label) {
      for (let i = 0; i < 80; i++) { await sleep(500); const f = worldFrame(); try { if (f && await f.evaluate(() => !!(window.keo && keo.init && keo.init.startup && keo.init.startup.kind === 'homestar')) && (await f.evaluate(() => keo.call('session.current', {}, 10000))).label === label) return true; } catch (e) { /* being replaced */ } }
      return false;
    }
    const GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)';

    // ================================================================ 1. the first step
    let frame = await fresh();
    let s = await shown(frame);
    check('"Create a passkey" opens the window on "Back up your identity", not on the webName form', s.title === 'Back up your identity' && !s.pieces.labelInput && !!s.pieces.bkChoose, { title: s.title, names: Object.keys(s.pieces) });
    check('the words: the lead and the second line', /^First, choose a folder on this computer where keo keeps a backup of your identity\.$/.test(s.pieces.bkLead.text) && /^If this browser ever loses its stored data, you can bring your identity back from that folder\.$/.test(s.pieces.bkBody.text), [s.pieces.bkLead.text, s.pieces.bkBody.text]);
    check('nothing chosen: the field says "No folder chosen" and the button "Choose folder …" in green with white words', s.pieces.bkFieldText.text === 'No folder chosen' && s.pieces.bkChoose.text === 'Choose folder …' && s.pieces.bkChoose.bg === GREEN && s.pieces.bkChoose.ink === WHITE, { f: s.pieces.bkFieldText.text, b: s.pieces.bkChoose });
    check('the lost-passkey sentence and the sentence about a private place are on the step', /Lost your passkey\? A backup cannot help then: the file can only be opened with the passkey that made it\./.test(s.pieces.bkSmall3.text) && /Choose a private place\..*syncs to the cloud or is shared/.test(s.pieces.bkSmall2.text));
    check('Continue is there, grey, and Skip is there', s.pieces.bkContinue && s.pieces.bkContinue.text === 'Continue' && s.pieces.bkContinue.bg !== GREEN && s.pieces.bkSkip.text === 'Skip …', s.pieces.bkContinue);
    const texts1 = ['bkLead', 'bkBody', 'bkField', 'bkSmall1', 'bkSmall2', 'bkSmall3'];      // texts only: a button's own box is not a text box
    check('no text is clipped inside its box', texts1.every((n) => s.pieces[n].clip <= 1), texts1.map((n) => [n, s.pieces[n].clip]));
    check('nothing on the step overlaps anything else, and the window is inside the screen', nonOverlap(s, ['bkLead', 'bkBody', 'bkField', 'bkChoose', 'bkSmall1', 'bkSmall2', 'bkSmall3', 'bkSkip', 'bkContinue']) && insideScreen(s), s.win);
    check('the window\'s frame is the keo pink', /rgb\(255, 16, 144\)/.test(s.win.border), s.win.border);
    await page.screenshot({ path: path.join(WORK, 'bs-1-first.png') });
    await click(frame, 'bkContinue'); await sleep(800);
    s = await shown(frame);
    check('a real click on the grey Continue does nothing: still the same step, no question asked', s.title === 'Back up your identity' && (await question()) === null);

    // ================================================================ 2. choosing: Cancel, then a real choice
    await click(frame, 'bkChoose');
    let q = await answerQuestion(false); await sleep(1500);
    s = await shown(frame);
    check('Choose folder puts the SHELL\'s question (it names the chooser) and a click on Cancel is answered in red in the window: "No folder was chosen: it was not confirmed."', q && q.title === 'Choose a folder for your backup?' && s.pieces.bkNoteText && s.pieces.bkNoteText.text === 'No folder was chosen: it was not confirmed.' && s.pieces.bkFieldText.text === 'No folder chosen', { q, note: s.pieces.bkNoteText });
    check('the refusal shows in the red box, with Continue still grey', s.pieces.bkNote && s.pieces.bkContinue.bg !== GREEN && (await page.evaluate(() => window.__chooser.calls)) === 0);
    await page.screenshot({ path: path.join(WORK, 'bs-2-cancelled.png') });
    await sleep(10500);                      // the shell does not take the same question again for ten seconds after a "no"
    await click(frame, 'bkChoose'); await sleep(500);
    check('while the shell\'s question is up the window says it is waiting', (await shown(frame)).pieces.bkNoteText.text === 'Waiting for you to choose a folder …');
    await answerQuestion(true);
    await waitFor(frame, () => { const f = window.mf('bkFieldText'); return f && f.textString === 'keo-backup'; }, 'the folder name in the field');
    await sleep(800);
    s = await shown(frame);
    check('a click on "Choose folder …" in the shell\'s question: the field shows the folder\'s NAME (keo-backup) and the button becomes "Change …"', s.pieces.bkFieldText.text === 'keo-backup' && s.pieces.bkChoose.text === 'Change …' && s.pieces.bkChoose.bg !== GREEN, { f: s.pieces.bkFieldText.text, b: s.pieces.bkChoose.text });
    check('the good note says the first copy will be saved as soon as the identity is made, and Continue is green with white words', s.pieces.bkNoteText.text === 'keo will save the first copy there as soon as your identity is made.' && s.pieces.bkContinue.bg === GREEN && s.pieces.bkContinue.ink === WHITE, { n: s.pieces.bkNoteText.text, c: s.pieces.bkContinue });
    check('on the chosen state nothing is clipped, nothing overlaps, the window is inside the screen', ['bkNoteText', 'bkFieldText', 'bkSmall2', 'bkSmall3'].every((n) => s.pieces[n].clip <= 1) && nonOverlap(s, ['bkLead', 'bkBody', 'bkField', 'bkChoose', 'bkNote', 'bkSmall1', 'bkSmall2', 'bkSmall3', 'bkSkip', 'bkContinue']) && insideScreen(s), s.win);
    await page.screenshot({ path: path.join(WORK, 'bs-3-chosen.png') });

    // ================================================================ 3. skip, and back
    await click(frame, 'bkSkip'); await sleep(900);
    s = await shown(frame);
    check('Skip … opens "Skip the backup?" with the warning, the two ways round and the way out', s.title === 'Skip the backup?' && /^Without a backup, this identity can be lost for good\. If this browser clears its stored data/.test(s.pieces.bkWarnText.text) && /and neither can anyone else\.$/.test(s.pieces.bkWarnText.text) && s.pieces.bkWarnChoose.text === 'Choose a folder' && s.pieces.bkDownload.text === 'Download a backup file instead' && s.pieces.bkSkipAnyway.text === 'Skip without a backup' && s.pieces.bkSkipBack.text === 'Back', Object.keys(s.pieces));
    check('on it: "Choose a folder" is green with white words, "Skip without a backup" is red, nothing clipped, nothing overlapping, inside the screen', s.pieces.bkWarnChoose.bg === GREEN && s.pieces.bkWarnChoose.ink === WHITE && /rgb\(155, 44, 32\)/.test(s.pieces.bkSkipAnyway.ink || '') && ['bkWarnText', 'bkDlNote'].every((n) => s.pieces[n].clip <= 1) && nonOverlap(s, ['bkWarn', 'bkWarnChoose', 'bkDownload', 'bkDlNote', 'bkSkipBack', 'bkSkipAnyway']) && insideScreen(s), { c: s.pieces.bkWarnChoose, r: s.pieces.bkSkipAnyway });
    await page.screenshot({ path: path.join(WORK, 'bs-4-skip.png') });
    await click(frame, 'bkSkipBack'); await sleep(900);
    s = await shown(frame);
    check('Back returns to the first step with the folder still chosen (nothing was asked again)', s.title === 'Back up your identity' && s.pieces.bkFieldText.text === 'keo-backup' && s.pieces.bkContinue.bg === GREEN && (await page.evaluate(() => window.__chooser.calls)) === 1, { t: s.title, f: s.pieces.bkFieldText && s.pieces.bkFieldText.text });
    await click(frame, 'bkSkip'); await sleep(700);
    await click(frame, 'bkWarnChoose'); await sleep(900);
    check('"Choose a folder" on the warning also returns to the first step', (await shown(frame)).title === 'Back up your identity');

    // ================================================================ 4. the folder, the form, back, a name typed, Create, the last window
    await click(frame, 'bkContinue'); await sleep(1200);
    s = await shown(frame);
    check('Continue opens the window\'s own form ("Create identity", a webName box, Back, Create)', s.title === 'Create identity' && !!s.pieces.labelInput && s.pieces.registerCancelBtn && s.pieces.registerBtn && insideScreen(s), { t: s.title, names: Object.keys(s.pieces) });
    await page.screenshot({ path: path.join(WORK, 'bs-5-form.png') });
    await click(frame, 'registerCancelBtn'); await sleep(900);
    s = await shown(frame);
    check('Back from the form returns to the folder step, folder still chosen', s.title === 'Back up your identity' && s.pieces.bkFieldText.text === 'keo-backup');
    await click(frame, 'bkContinue'); await sleep(1200);
    await click(frame, 'labelInput'); await sleep(300);
    await page.keyboard.type('Ada', { delay: 60 }); await sleep(300);
    check('a name typed with the real keyboard lands in the webName box', (await frame.evaluate(() => window.mf('labelInput').textString)) === 'Ada');
    await click(frame, 'registerBtn'); await sleep(1500);
    const pressPriming = async () => frame.evaluate(() => { let h = null; (function w(m) { if (m.getLabel && m.getLabel() === 'Continue' && !/^bk/.test(m.name || '') && !h) h = m; (m.submorphs || []).forEach(w); })($world); if (!h) return null; const b = h.renderContext().shapeNode.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    let pc = await pressPriming();
    if (pc) { const off = await page.locator('#world').boundingBox(); await page.mouse.click(off.x + pc[0], off.y + pc[1]); }
    await waitFor(frame, () => !!window.mf('bkDoneContinue'), 'the last window', 60000);
    await sleep(800);
    s = await shown(frame);
    let files = await folderFiles();
    check('after Create the window says "Created Ada (keo:…) on this device." and the backup was saved in the folder, with the file\'s name', s.title === 'Identity created' && /^Created Ada \(keo:[A-Za-z0-9_-]{4}…[A-Za-z0-9_-]{4}\) on this device\.$/.test(s.pieces.bkDoneLead.text) && files.length === 1 && s.pieces.bkResultText.text === 'Backup saved in keo-backup: ' + files[0].name, { lead: s.pieces.bkDoneLead.text, res: s.pieces.bkResultText && s.pieces.bkResultText.text, names: files.map((f) => f.name) });
    const parsed = files[0] ? await bkNode.parse(files[0].text).then((x) => x, (e) => ({ err: e.message })) : {};
    check('the file in the folder is a backup the strict reader accepts, for the identity just made', parsed.backup && parsed.backup.label === 'Ada' && /^did:keo:/.test(parsed.backup.did), parsed.err);
    check('the last window: the result is in a green box, Continue is green with white words, nothing clipped, nothing overlapping, inside the screen', s.pieces.bkResult && /rgb\(237, 247, 241\)/.test(s.pieces.bkResult.bg) && s.pieces.bkDoneContinue.bg === GREEN && s.pieces.bkDoneContinue.ink === WHITE && ['bkDoneLead', 'bkResultText'].every((n) => s.pieces[n].clip <= 1) && nonOverlap(s, ['bkDoneLead', 'bkDoneNote', 'bkResult', 'bkDoneContinue']) && insideScreen(s), { r: s.pieces.bkResult, c: s.pieces.bkDoneContinue });
    await page.screenshot({ path: path.join(WORK, 'bs-6-done-folder.png') });
    await click(frame, 'bkDoneContinue');
    let landed = await landedAs('Ada');
    check('a real click on Continue opens the new identity\'s page (signed in as Ada)', landed);

    // ================================================================ 5. skip without a backup; download
    await emptyFolder();
    frame = await fresh({ before: async () => {} });
    s = await shown(frame);
    check('a new window: the folder chosen before is still chosen (it is kept by the shell)', s.pieces.bkFieldText && s.pieces.bkFieldText.text === 'keo-backup' && s.pieces.bkContinue.bg === GREEN, s.pieces.bkFieldText);
    await click(frame, 'bkSkip'); await sleep(700);
    await click(frame, 'bkSkipAnyway'); await sleep(1200);
    await click(frame, 'labelInput'); await sleep(300); await page.keyboard.type('Bob', { delay: 60 });
    await click(frame, 'registerBtn'); await sleep(1500);
    pc = await pressPriming(); if (pc) { const off = await page.locator('#world').boundingBox(); await page.mouse.click(off.x + pc[0], off.y + pc[1]); }
    await waitFor(frame, () => !!window.mf('bkDoneContinue'), 'the last window (skip)', 60000); await sleep(800);
    s = await shown(frame);
    check('"Skip without a backup": the last window says no backup was made, and why that matters, in an amber box; nothing was written to the folder', s.pieces.bkResultText.text === 'No backup was made. If this browser clears its stored data, this identity is lost for good.' && /rgb\(255, 247, 230\)/.test(s.pieces.bkResult.bg) && (await folderFiles()).length === 0, { t: s.pieces.bkResultText.text, bg: s.pieces.bkResult.bg });
    await page.screenshot({ path: path.join(WORK, 'bs-7-done-skip.png') });

    frame = await fresh();
    await click(frame, 'bkSkip'); await sleep(700);
    let dl = null; page.once('download', (d) => { dl = d; });
    await click(frame, 'bkDownload'); await sleep(1200);
    await click(frame, 'labelInput'); await sleep(300); await page.keyboard.type('Cy', { delay: 60 });
    await click(frame, 'registerBtn'); await sleep(1500);
    pc = await pressPriming(); if (pc) { const off = await page.locator('#world').boundingBox(); await page.mouse.click(off.x + pc[0], off.y + pc[1]); }
    await waitFor(frame, () => !!window.mf('bkDoneContinue'), 'the last window (download)', 60000);
    for (let i = 0; i < 30 && !dl; i++) await sleep(250);
    s = await shown(frame);
    const dlParsed = dl ? await bkNode.parse(require('fs').readFileSync(await dl.path(), 'utf8')).then((x) => x, (e) => ({ err: e.message })) : {};
    check('"Download a backup file instead": a file is downloaded, and the last window names it: "Backup downloaded: <name>. Keep it somewhere safe."', dl && s.pieces.bkResultText.text === 'Backup downloaded: ' + dl.suggestedFilename() + '. Keep it somewhere safe.' && dlParsed.backup && dlParsed.backup.label === 'Cy' && (await folderFiles()).length === 0, { t: s.pieces.bkResultText && s.pieces.bkResultText.text, n: dl && dl.suggestedFilename(), e: dlParsed.err });

    // ================================================================ 6. a folder that needs the OK again; a copy that cannot be saved
    frame = await fresh({ before: async () => { await page.evaluate(() => { FileSystemHandle.prototype.queryPermission = async () => 'prompt'; }); } });
    s = await shown(frame);
    check('a folder chosen earlier that needs the OK again: the field says so, the note is amber, the button reads "Change …", Continue is grey', s.pieces.bkFieldText.text === 'keo-backup (needs your OK)' && s.pieces.bkNoteText.text === 'keo-backup needs your OK again. Choose it again to continue.' && /rgb\(255, 247, 230\)/.test(s.pieces.bkNote.bg) && s.pieces.bkChoose.text === 'Change …' && s.pieces.bkContinue.bg !== GREEN, { f: s.pieces.bkFieldText.text, n: s.pieces.bkNoteText && s.pieces.bkNoteText.text });
    await page.screenshot({ path: path.join(WORK, 'bs-8-lost.png') });
    await page.evaluate(() => { FileSystemHandle.prototype.queryPermission = async () => 'granted'; });
    await click(frame, 'bkChoose'); await answerQuestion(true);
    await waitFor(frame, () => { const f = window.mf('bkFieldText'); return f && f.textString === 'keo-backup'; }, 'the folder chosen again');
    check('choosing it again makes it usable: the tick, the green Continue', (await shown(frame)).pieces.bkContinue.bg === GREEN);
    // now the copy fails when the identity is made: the browser withdraws the permission between the step and Create
    await click(frame, 'bkContinue'); await sleep(1200);
    await click(frame, 'labelInput'); await sleep(300); await page.keyboard.type('Di', { delay: 60 });
    await page.evaluate(() => { FileSystemHandle.prototype.queryPermission = async () => 'prompt'; });
    await click(frame, 'registerBtn'); await sleep(1500);
    pc = await pressPriming(); if (pc) { const off = await page.locator('#world').boundingBox(); await page.mouse.click(off.x + pc[0], off.y + pc[1]); }
    await waitFor(frame, () => !!window.mf('bkDoneContinue'), 'the last window (failed copy)', 60000); await sleep(800);
    s = await shown(frame);
    check('a copy that cannot be saved: the window says the identity was made and says "No backup was saved." with the reason, in a red box', /^Created Di /.test(s.pieces.bkDoneLead.text) && s.pieces.bkResultText.text === 'No backup was saved. keo needs your OK to write to keo-backup again.' && /rgb\(253, 238, 236\)/.test(s.pieces.bkResult.bg) && s.pieces.bkResultText.clip <= 1, { t: s.pieces.bkResultText.text, bg: s.pieces.bkResult.bg });
    await page.screenshot({ path: path.join(WORK, 'bs-9-done-failed.png') });
    await click(frame, 'bkDoneContinue');
    landed = await landedAs('Di');
    check('Continue still opens the page of the identity whose copy failed', landed);

    // ================================================================ 7. a very long folder name
    frame = await fresh({ before: async () => { await page.evaluate(() => { window.__chooser.folderName = 'a-very-long-folder-name-' + 'x'.repeat(170); }); await page.evaluate(async () => { const db = await new Promise((res, rej) => { const q = indexedDB.open('keo-backupdest'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); await new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = res; }); db.close(); }); } });
    await click(frame, 'bkChoose'); await answerQuestion(true);
    await waitFor(frame, () => { const f = window.mf('bkFieldText'); return f && /^a-very-long-folder-name/.test(f.textString); }, 'the long name');
    s = await shown(frame);
    const fp = s.pieces.bkFieldText, ff = s.pieces.bkField;
    check('a folder name of 195 characters is cut with an ellipsis, on one line, inside the field', /…$/.test(fp.text) && fp.text.length <= 30 && fp.clip <= 1 && fp.x + fp.w <= ff.x + ff.w + 1, { t: fp.text, fp, ff });
    check('and the note and the buttons are still in place (nothing overlapping)', nonOverlap(s, ['bkField', 'bkChoose', 'bkNote', 'bkSmall1', 'bkSkip', 'bkContinue']) && insideScreen(s));
    await page.screenshot({ path: path.join(WORK, 'bs-10-longname.png') });

    // ================================================================ 8. the world's own page never opened a chooser
    const worldCalls = await worldFrame().evaluate(() => window.__chooser.calls);
    check('the world frame itself never opened the folder chooser (only the shell page did)', worldCalls === 0, worldCalls);
    check('no request outside the package', outside.length === 0, outside.slice(0, 5));
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } finally { await ctx.close(); }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
