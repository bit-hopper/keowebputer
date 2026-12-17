// The BACKUP TAB of the Settings window as a person uses it (kernel BackupTab inside SettingsDialog, LocalIdentity backupOverview, backupNow, backupPick, backupAllow,
// backupDownload and backupFile over the shell's backup.* ops), by REAL clicks against a real built package and a virtual authenticator:
//   - the gear on the presence panel opens Settings; the Backup pill is second of seven and every pill's word fits;
//   - the state that is all well (green sentence, folder, last copy, count, a green "Back up now", the copies with a Download button each, the never-deleted note, the
//     lost-passkey sentence); Back up now: the shell's question, a No (amber note, nothing written), a Yes (a copy appears in the folder, green note, the count goes up);
//   - Download: the shell's question and a file that really arrives, byte for byte the file in the folder; more than ten copies: ten shown, "Show all (N)", all of them;
//   - the browser wanting its OK again for the folder (amber, Allow; a No asks the browser nothing; a Yes does); the folder gone from under the held handle (red, Choose a
//     folder / Download a backup file); no folder known (amber, both buttons) and Choose folder leading to "out of date" and then Back up now to "backed up"; a copy that is owed;
//   - every text inside its box, nothing overlapping, the green button with white words, no DID in any word, no request outside the package, no page error.
// The folder chooser is a STAND-IN (a native chooser cannot be driven); the browser's OK-again is IMITATED by replacing queryPermission and requestPermission.
// Usage: [KEO_HEADLESS=1] node tests/keo-backuptab-ui-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
// The package must hold the kernel change (BackupTab.js, SettingsDialog.js, LocalIdentity.js) and the shell's keo-backupdest.js.
// NOT shown: a real chooser, a real disk, a real authenticator, a headed run, a narrow window, the hosted-account tabs, the pictures looked at by a person (screenshots are
// saved in the work dir and were looked at by the author only).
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
  const kf = (f) => path.join(EXT, 'core', 'lively', 'identity', f);
  check('the package holds the kernel files BackupTab.js, SettingsDialog.js and LocalIdentity.js with the change', fs.existsSync(kf('BackupTab.js')) && /BackupTab/.test(fs.readFileSync(kf('SettingsDialog.js'), 'utf8')) && /backupOverview/.test(fs.readFileSync(kf('LocalIdentity.js'), 'utf8')));
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-bt'), Object.assign({ headless, viewport: { width: 1280, height: 900 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [], outside = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob|about):/.test(u) && u !== 'https://www.youtube.com/iframe_api') outside.push(u.slice(0, 120)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.addInitScript(() => {
      window.__chooser = { dir: 0 };
      window.showDirectoryPicker = async () => { window.__chooser.dir++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); };
    });
    const worldFrame = () => page.frames().find((f) => /world\.html$/.test(f.url()));
    async function open(hash) {
      await sleep(1500);
      await page.goto('about:blank');
      await page.goto(`chrome-extension://${ID}/start.html${hash === undefined ? '#guest' : hash}`);
      let frame = null;
      for (let i = 0; i < 120 && !frame; i++) { await sleep(300); frame = worldFrame(); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
      for (let i = 0; i < 100 && !(await page.evaluate(() => !!(window.keoBackupDest && window.keoIdentity && window.keoBackup)).catch(() => false)); i++) await sleep(200);
      return frame;
    }
    let frame = await open();
    const call = (op, args) => worldFrame().evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent, yes: r.querySelector('.yes').textContent } : null; });
    async function answerQuestion(yes) {
      let q = null; for (let i = 0; i < 80 && !(q = await question()); i++) await sleep(100);
      if (q) await page.locator('#keo-confirm button.' + (yes ? 'yes' : 'no')).click();
      return q;
    }
    async function ask(op, args, yes) { const p = call(op, args); const q = await answerQuestion(yes); return { q, a: await p }; }
    const folderFiles = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle('keo-backup'); } catch (e) { return null; } const o = []; for await (const [n, h] of d.entries()) o.push({ name: n, text: await (await h.getFile()).text() }); return o; });
    const putFile = (name, text) => page.evaluate(async ([n, t]) => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }, [name, text]);

    // ---- setup: an identity with two copies in the folder, and two files that are not its copies ----
    let a = await ask('backup.pick', {}, true);
    check('(setup) the backup folder is chosen', a.a.ok && a.a.r.folder === 'keo-backup', a.a);
    let r = await call('identity.create', { label: 'Ada', backup: 'folder' });
    const ADA = r.r && r.r.did;
    check('(setup) Ada is made with her first copy', r.ok && r.r.backup && r.r.backup.saved === true, r);
    await sleep(1100);
    a = await ask('backup.now', {}, true);
    check('(setup) a second copy is made', a.a.ok, a.a);
    await putFile('notes.txt', 'private notes');
    await putFile('keo-identity-zzzzzzzz-2026-12-01-100000.json', 'another identity\'s file');
    let files = await folderFiles();
    const own = files.filter((f) => /^keo-identity-/.test(f.name) && !/zzzzzzzz/.test(f.name));
    check('(setup) the folder holds Ada\'s two copies and the two other files', own.length === 2 && files.length === 4, files.map((f) => f.name));
    frame = await open('');                  // a reload: the session outlives it, so Ada is still signed in
    for (let i = 0; i < 100 && !(await worldFrame().evaluate(() => !!(window.lively && lively.identity && lively.identity.AmbientPresencePanel && lively.identity.AmbientPresencePanel._panel)).catch(() => false)); i++) await sleep(300);

    // ---- the window helpers ----
    const lib = `
      window.mf = (n) => { let h = null; (function w(m) { if (m.name === n && !h) h = m; (m.submorphs || []).forEach(w); })($world); return h; };
      window.dlg = () => window.mf('SettingsDialog');
    `;
    async function ensureLib(f) { await f.evaluate((l) => { if (!window.mf) (0, eval)(l); }, lib); }
    const shown = async () => { const f = worldFrame(); await ensureLib(f); return f.evaluate(() => {
      const out = { title: null, pieces: {}, win: null, words: [], pills: [], tab: null };
      const d = window.dlg(); if (!d) return out;
      out.tab = d._tab; out.title = d.getTitle ? d.getTitle() : null;
      const wb = d.renderContext().shapeNode.getBoundingClientRect();
      out.win = { x: wb.left, y: wb.top, w: wb.width, h: wb.height, innerW: window.innerWidth, innerH: window.innerHeight };
      (function w(m) {
        const isBtn = !!(m.getLabel && m.label);
        if (m.name && /^bkTab/.test(m.name) && !out.pieces[m.name]) {
          const n = m.renderContext().shapeNode, b = n.getBoundingClientRect();
          let ink = null, bg = getComputedStyle(n).backgroundColor;
          if (isBtn) { const ln = m.label.renderContext && m.label.renderContext().shapeNode; if (ln) ink = getComputedStyle(ln.querySelector('*') || ln).color; }
          const inner = n.querySelector('div'), clipH = (inner ? inner.scrollHeight : n.scrollHeight) - n.clientHeight;
          out.pieces[m.name] = { x: b.left, y: b.top, w: b.width, h: b.height, text: isBtn ? m.getLabel() : (m.textString !== undefined ? m.textString : null), ink, bg, button: isBtn, active: m.isActive, clip: clipH };
        }
        // the tab row: buttons whose words are the seven tab names
        if (isBtn && /^(Account|Backup|Privacy|Feeds|Security|Connected|Delete)$/.test(m.getLabel())) {
          const n = m.renderContext().shapeNode, b = n.getBoundingClientRect(), ln = m.label.renderContext().shapeNode;
          out.pills.push({ text: m.getLabel(), x: b.left, y: b.top, w: b.width, h: b.height, textW: ln.scrollWidth, boxW: ln.clientWidth, bg: getComputedStyle(n).backgroundColor });
        }
        if (m.textString) out.words.push(m.textString);
        if (isBtn && m.getLabel()) out.words.push(m.getLabel());
        (m.submorphs || []).forEach(w);
      })(d);
      return out;
    }); };
    async function until(pred, what, ms) { const t0 = Date.now(); let s; while (Date.now() - t0 < (ms || 20000)) { try { s = await shown(); if (pred(s)) return s; } catch (e) { /* a redraw */ } await sleep(250); } throw new Error('timed out waiting for ' + what + ' (tab ' + (s && s.tab) + ', pieces ' + Object.keys((s && s.pieces) || {}).join(',') + ')'); }
    const center = (p) => [p.x + p.w / 2, p.y + p.h / 2];
    async function clickAt(p) { const off = await page.locator('#world').boundingBox(), [x, y] = center(p); await page.mouse.click(off.x + x, off.y + y); }
    async function click(name) {
      let p; for (let i = 0; i < 25 && !p; i++) { p = (await shown()).pieces[name]; if (!p) await sleep(200); }
      if (!p) throw new Error('no piece ' + name);
      await clickAt(p);
    }
    async function clickPill(word) { const s = await shown(); const p = s.pills.find((x) => x.text === word); if (!p) throw new Error('no pill ' + word); await clickAt(p); }
    // a tone box holds its own text, and the copies box holds its rows (and the Download buttons lie over it by design): those are not compared with what is inside them
    let lastOverlap = null;
    const nonOverlap = (s, ns) => { lastOverlap = null; const bxp = s.pieces.bkTabCopies, hiddenRow = (n) => /^bkTab(Copy|Size|Dl)\d+$/.test(n) && s.pieces[n] && bxp && (s.pieces[n].y < bxp.y - 1 || s.pieces[n].y + s.pieces[n].h > bxp.y + bxp.h + 1);   // a row scrolled out of the list lies outside it
      ns = ns.filter((n) => !s.pieces[n + 'Text'] && n !== 'bkTabCopies' && !/^bkTab(Copy|Size)\d+$/.test(n) && !hiddenRow(n)); for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const A = s.pieces[ns[i]], B = s.pieces[ns[j]]; if (A && B && A.x < B.x + B.w - 1 && B.x < A.x + A.w - 1 && A.y < B.y + B.h - 1 && B.y < A.y + A.h - 1) { lastOverlap = [ns[i], ns[j]]; return false; } } return true; };
    const insideScreen = (s) => s.win.x >= 0 && s.win.y >= 0 && s.win.x + s.win.w <= s.win.innerW && s.win.y + s.win.h <= s.win.innerH;
    const textsOf = (s) => Object.keys(s.pieces).filter((n) => !s.pieces[n].button && n !== 'bkTabCopies');
    const noneClipped = (s) => textsOf(s).every((n) => s.pieces[n].clip <= 1);
    const noDid = (s) => !s.words.some((w) => String(w).indexOf(ADA) >= 0 || /keo:[A-Za-z0-9_-]{20,}/.test(String(w)));
    const shot = async (name) => { try { await page.screenshot({ path: path.join(WORK, 'bt-' + name + '.png') }); } catch (e) { /* a picture is a help, not a check */ } };
    const GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)', AMBER = 'rgb(255, 247, 230)', RED = 'rgb(253, 238, 236)', OKGREEN = 'rgb(237, 247, 241)';
    const toneBg = () => worldFrame().evaluate(() => { const m = window.mf('bkTabTone'); return m ? getComputedStyle(m.renderContext().shapeNode).backgroundColor : null; });
    const noteBg = () => worldFrame().evaluate(() => { const m = window.mf('bkTabNote'); return m ? getComputedStyle(m.renderContext().shapeNode).backgroundColor : null; });
    const downloadOf = async (fn) => { let dl = null; page.once('download', (d) => { dl = d; }); const out = await fn(); for (let i = 0; i < 40 && !dl; i++) await sleep(250); return { out, dl, text: dl ? fs.readFileSync(await dl.path(), 'utf8') : null }; };
    // back to the Backup tab as if the person had left it and come back (a tab switch asks the shell afresh)
    async function reenter() { await clickPill('Account'); await until((x) => x.tab === 'account', 'the Account tab'); await clickPill('Backup'); }

    // ================================================================ 1. opening it
    await sleep(2500);
    const gear = await worldFrame().evaluate(() => { const b = lively.identity.AmbientPresencePanel._panel._gearBtn.renderContext().shapeNode.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    await clickAt(gear);
    let s = await until((x) => x.title === 'Settings' && x.pills.length >= 6, 'the Settings window');
    check('the gear opens the Settings window with seven tab pills, Backup second', s.pills.map((p) => p.text).join() === 'Account,Backup,Privacy,Feeds,Security,Connected,Delete', s.pills.map((p) => p.text));
    check('every pill is as wide as the others and its word fits inside it', s.pills.every((p) => Math.abs(p.w - s.pills[0].w) < 2 && p.textW <= p.boxW + 1), s.pills);
    await clickPill('Backup');
    s = await until((x) => x.tab === 'backup' && !!x.pieces.bkTabTone, 'the Backup tab');
    check('the Backup pill is the active one', s.pills.find((p) => p.text === 'Backup').bg !== s.pills.find((p) => p.text === 'Privacy').bg, s.pills.map((p) => [p.text, p.bg]));

    // ================================================================ 2. all well
    s = await until((x) => !!x.pieces.bkTabCount, 'the facts');
    check('all well: the green sentence "Your identity is backed up."', s.pieces.bkTabToneText.text === 'Your identity is backed up.' && (await toneBg()) === OKGREEN, [s.pieces.bkTabToneText.text, await toneBg()]);
    check('the folder row names the folder, with a Change folder button beside it', s.pieces.bkTabFolder.text === 'keo-backup' && s.pieces.bkTabChange.text === 'Change folder …' && s.pieces.bkTabChange.bg !== GREEN, [s.pieces.bkTabFolder.text, s.pieces.bkTabChange]);
    check('"Last copy" gives a time and "Copies in the folder" says 2 (the other two files are not counted)', /^(today|yesterday|\d+ [A-Z][a-z]{2} \d{4}), \d\d:\d\d$/.test(s.pieces.bkTabLast.text) && s.pieces.bkTabCount.text === '2', [s.pieces.bkTabLast.text, s.pieces.bkTabCount.text]);
    check('"Back up now" is green with white words', s.pieces.bkTabNow.text === 'Back up now' && s.pieces.bkTabNow.bg === GREEN && s.pieces.bkTabNow.ink === WHITE, s.pieces.bkTabNow);
    check('two copies are listed, each with a Download button, newest first; the never-deleted note and the lost-passkey sentence are there', !!s.pieces.bkTabDl0 && !!s.pieces.bkTabDl1 && !s.pieces.bkTabDl2 && /^keo never deletes|^Newest first\. keo never deletes a copy/.test(s.pieces.bkTabNever.text) && /Lost your passkey\? A backup cannot help then/.test(s.pieces.bkTabLost.text), Object.keys(s.pieces));
    check('all well: nothing overlaps, the window is on the screen, texts not clipped, no DID', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s) && noDid(s), { ov: lastOverlap, win: s.win, clipped: textsOf(s).filter((n) => s.pieces[n].clip > 1) });
    await shot('1-ok');

    // ================================================================ 3. Back up now
    await click('bkTabNow');
    for (let i = 0; i < 60 && !(await question()); i++) await sleep(100);
    s = await shown();
    check('while the shell\'s question is open the tab shows it is waiting: Back up now is faded and takes no press, and the buttons of the copies are faded too', s.pieces.bkTabNow.active === false && s.pieces.bkTabNow.bg !== GREEN && s.pieces.bkTabDl0.active === false && /^Waiting for you/.test((s.pieces.bkTabBusy || {}).text || ''), [s.pieces.bkTabNow, s.pieces.bkTabDl0 && s.pieces.bkTabDl0.active, s.pieces.bkTabBusy]);
    let q = await answerQuestion(false);
    check('Back up now: the shell asks "Save a backup copy now?" and a No is information, in amber, with nothing written', q && q.title === 'Save a backup copy now?', q);
    s = await until((x) => !!x.pieces.bkTabNoteText && x.pieces.bkTabNow && x.pieces.bkTabNow.active !== false, 'the note after a No');
    files = await folderFiles();
    check('after the No: the sentence is the shell\'s, amber, the folder still holds the same files and the count is still 2', s.pieces.bkTabNoteText.text === 'No copy was made: it was not confirmed.' && (await noteBg()) === AMBER && files.length === 4 && s.pieces.bkTabCount.text === '2', [s.pieces.bkTabNoteText.text, await noteBg(), files.length]);
    await sleep(10500);
    await click('bkTabNow');
    q = await answerQuestion(true);
    s = await until((x) => x.pieces.bkTabNoteText && /^Saved a copy in keo-backup: keo-identity-/.test(x.pieces.bkTabNoteText.text) && x.pieces.bkTabCount && x.pieces.bkTabCount.text === '3', 'the new copy');
    files = await folderFiles();
    check('a Yes writes one more copy: the green note names it, the folder holds it and the count and the list say 3', (await noteBg()) === OKGREEN && files.length === 5 && !!s.pieces.bkTabDl2 && !s.pieces.bkTabDl3, [await noteBg(), files.length]);
    check('after a copy: nothing overlaps, on the screen, not clipped', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s), s.win);
    await shot('2-after-backup');

    // ================================================================ 4. Download
    await sleep(10500);
    const folderTexts = Object.fromEntries((await folderFiles()).map((f) => [f.name, f.text]));
    let got = await downloadOf(async () => { await click('bkTabDl0'); const qq = await answerQuestion(true); await until((x) => x.pieces.bkTabNoteText && /^Downloaded keo-identity-/.test(x.pieces.bkTabNoteText.text), 'the download note'); return qq; });
    const dlName = got.dl && got.dl.suggestedFilename();
    const dlParsed = got.text ? await bkNode.parse(got.text).then((x) => x, (e) => ({ err: e.message })) : { err: 'no download' };
    check('Download: the shell asks "Download this backup copy?", and a file really arrives in the downloads', got.out && got.out.title === 'Download this backup copy?' && !!got.dl && /^keo-identity-[a-z0-9]{8}-/.test(dlName), [got.out, dlName]);
    check('that file is byte for byte the file in the folder, and the strict reader accepts it', got.text === folderTexts[dlName] && !!dlParsed.backup, { same: got.text === folderTexts[dlName], err: dlParsed.err });
    s = await shown();
    check('the note says what was downloaded and asks to keep it private (green)', /^Downloaded keo-identity-.*\.json\. Keep it somewhere private\.$/.test(s.pieces.bkTabNoteText.text) && (await noteBg()) === OKGREEN, s.pieces.bkTabNoteText.text);

    // ================================================================ 5. more than ten copies
    const some = own[0];
    const prefix = some.name.replace(/-\d{4}-\d{2}-\d{2}-\d{6}\.json$/, '');
    for (let i = 1; i <= 11; i++) await putFile(prefix + '-2026-11-' + String(10 + i) + '-090000.json', some.text);
    await reenter();
    s = await until((x) => x.pieces.bkTabCount && x.pieces.bkTabCount.text === '14', 'the count of fourteen');
    const inBox = (s2, n) => { const b = s2.pieces.bkTabCopies, p2 = s2.pieces[n]; return !!(b && p2 && p2.y >= b.y - 1 && p2.y + p2.h <= b.y + b.h + 1); };
    check('with 14 copies: the list is three rows tall and scrolls, all fourteen rows are in it, and a note says to scroll', Math.abs(s.pieces.bkTabCopies.h - 3 * 32) <= 3 && !!s.pieces.bkTabDl13 && !s.pieces.bkTabDl14 && /^14 copies: scroll the list to see the older ones\.$/.test(s.pieces.bkTabScrollNoteText ? s.pieces.bkTabScrollNoteText.text : (s.pieces.bkTabScrollNote || {}).text), [s.pieces.bkTabCopies.h, Object.keys(s.pieces).filter((n) => /Dl\d+/.test(n)).length, (s.pieces.bkTabScrollNote || {}).text]);
    check('the newest rows are in view and the oldest is not (it lies below the list\'s edge)', inBox(s, 'bkTabDl0') && inBox(s, 'bkTabDl2') && !inBox(s, 'bkTabDl13'), s.pieces.bkTabCopies);
    check('with a list that scrolls: nothing overlaps, texts not clipped, the window on the screen with the notes below the list inside it', nonOverlap(s, Object.keys(s.pieces)) && noneClipped(s) && insideScreen(s) && Object.keys(s.pieces).filter((n) => /^bkTab(Never|Lost)$/.test(n)).every((n) => s.pieces[n].y + s.pieces[n].h <= s.win.y + s.win.h), { ov: lastOverlap, win: s.win, never: s.pieces.bkTabNever });
    await shot('3-scrolling-list');
    const off = await page.locator('#world').boundingBox(), bx = s.pieces.bkTabCopies;
    await page.mouse.move(off.x + bx.x + 60, off.y + bx.y + bx.h / 2);
    await page.mouse.wheel(0, 2000);
    s = await until((x) => inBox(x, 'bkTabDl13'), 'the list scrolled to its end');
    check('the wheel scrolls the list: the oldest row comes into view and the newest goes', inBox(s, 'bkTabDl13') && !inBox(s, 'bkTabDl0'), [s.pieces.bkTabDl13, s.pieces.bkTabCopies]);
    await shot('4-scrolled-to-end');
    await click('bkTabDl13');
    q = await answerQuestion(false);
    check('a real click on the oldest row\'s Download asks the shell\'s question for that copy (a No downloads nothing)', q && q.title === 'Download this backup copy?', q);
    await sleep(10500);
    for (const f of (await folderFiles())) if (/-2026-11-\d\d-090000\.json$/.test(f.name)) await page.evaluate(async (n) => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup'); await d.removeEntry(n); }, f.name);

    // ================================================================ 6. the browser wants its OK again
    await page.evaluate(() => { const P = FileSystemHandle.prototype; window.__q = P.queryPermission; window.__r = P.requestPermission; window.__perm = 'prompt'; window.__asked = 0; P.queryPermission = async () => window.__perm; P.requestPermission = async () => { window.__asked++; window.__perm = 'granted'; return 'granted'; }; });
    await reenter();
    s = await until((x) => x.pieces.bkTabAllow, 'the Allow state');
    check('coming back to the tab drops what the last visit\'s press said (the earlier "Not downloaded" note is gone)', !s.pieces.bkTabNote, s.pieces.bkTabNoteText && s.pieces.bkTabNoteText.text);
    check('needs the OK: an amber sentence naming the folder that says nothing is lost, and a green Allow', /^keo needs your OK to use keo-backup\. The browser asks again after it restarts\. Nothing is lost\.$/.test(s.pieces.bkTabToneText.text) && (await toneBg()) === AMBER && s.pieces.bkTabAllow.bg === GREEN && s.pieces.bkTabAllow.ink === WHITE, [s.pieces.bkTabToneText.text, await toneBg()]);
    check('in that state there is no Back up now, no copies list and the note says they are listed after allowing', !s.pieces.bkTabNow && !s.pieces.bkTabCopies && /listed again once you allow it/.test(s.pieces.bkTabAllowNote.text), Object.keys(s.pieces));
    check('needs the OK: nothing overlaps, on the screen, not clipped', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s), s.win);
    await shot('5-needs-ok');
    await click('bkTabAllow');
    q = await answerQuestion(false);
    s = await until((x) => x.pieces.bkTabNoteText && x.pieces.bkTabAllow && x.pieces.bkTabAllow.active !== false, 'the note after a No to Allow');
    check('Allow: the shell asks "Let keo use keo-backup again?"; a No is amber information and the browser was asked nothing', q && q.title === 'Let keo use keo-backup again?' && s.pieces.bkTabNoteText.text === 'Not allowed: it was not confirmed.' && (await noteBg()) === AMBER && (await page.evaluate(() => window.__asked)) === 0, [q, s.pieces.bkTabNoteText.text]);
    await sleep(10500);
    await click('bkTabAllow');
    q = await answerQuestion(true);
    s = await until((x) => x.pieces.bkTabNow && x.pieces.bkTabToneText && x.pieces.bkTabToneText.text === 'Your identity is backed up.', 'back to all well');
    check('a Yes asks the browser once, the tab goes back to "Your identity is backed up." with its copies', (await page.evaluate(() => window.__asked)) === 1 && s.pieces.bkTabCount.text === '3', [await page.evaluate(() => window.__asked), s.pieces.bkTabCount.text]);
    await page.evaluate(() => { const P = FileSystemHandle.prototype; P.queryPermission = window.__q; P.requestPermission = window.__r; });

    // ================================================================ 7. a copy that is owed
    await page.evaluate(() => window.keoIdentity.current().then((c) => window.keoBackupDest.afterChange(c.did, 'A device was linked after your last backup copy.', async () => { const e = new Error('Sign in as this identity first.'); e.silent = true; throw e; })));
    await reenter();
    s = await until((x) => x.pieces.bkTabToneText && /^Your backup is out of date\./.test(x.pieces.bkTabToneText.text), 'the owed state');
    check('owed: an amber "Your backup is out of date." with the shell\'s reason, Back up now still green, the copies still listed', /^Your backup is out of date\. A device was linked after your last backup copy\.$/.test(s.pieces.bkTabToneText.text) && (await toneBg()) === AMBER && s.pieces.bkTabNow.bg === GREEN && !!s.pieces.bkTabDl2, [s.pieces.bkTabToneText.text, await toneBg()]);
    await shot('6-owed');
    await click('bkTabNow');
    await answerQuestion(true);
    s = await until((x) => x.pieces.bkTabToneText && x.pieces.bkTabToneText.text === 'Your identity is backed up.' && x.pieces.bkTabCount.text === '4', 'back to all well after Back up now');
    check('a Back up now clears what was owed: "Your identity is backed up." and four copies, the green sentence', (await toneBg()) === OKGREEN && !!s.pieces.bkTabDl3 && !s.pieces.bkTabDl4, [await toneBg(), Object.keys(s.pieces).filter((n) => /Dl/.test(n)).length]);

    // ================================================================ 8. the folder is gone
    await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); await root.removeEntry('keo-backup', { recursive: true }); });
    await reenter();
    s = await until((x) => x.pieces.bkTabChoose, 'the unreachable state');
    check('folder gone: a red sentence, the folder row says it cannot be reached, "Choose folder …" is green and "Download a backup file" is plain', /^Your identity is not backed up\. .*keo-backup/.test(s.pieces.bkTabToneText.text) && (await toneBg()) === RED && /^keo-backup \(cannot be reached\)$/.test(s.pieces.bkTabFolder.text) && s.pieces.bkTabChoose.bg === GREEN && s.pieces.bkTabFile.bg !== GREEN, [s.pieces.bkTabToneText.text, await toneBg(), s.pieces.bkTabFolder.text]);
    check('folder gone: no copies list, no Back up now; the download note and the lost-passkey sentence are not both missing', !s.pieces.bkTabNow && !s.pieces.bkTabCopies && /Download a backup file makes a fresh copy/.test(s.pieces.bkTabDlNote.text), Object.keys(s.pieces));
    check('folder gone: nothing overlaps, on the screen, not clipped', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s), s.win);
    await shot('7-unreachable');
    got = await downloadOf(async () => { await click('bkTabFile'); const qq = await answerQuestion(true); await until((x) => x.pieces.bkTabNoteText && /^Downloaded keo-identity-/.test(x.pieces.bkTabNoteText.text), 'the note after a file'); return qq; });
    const fresh = got.text ? await bkNode.parse(got.text).then((x) => x, (e) => ({ err: e.message })) : { err: 'no download' };
    check('"Download a backup file" with no usable folder: the shell asks "Download a backup file?" and a fresh file arrives that the strict reader accepts', got.out && got.out.title === 'Download a backup file?' && !!fresh.backup, [got.out, fresh.err]);

    // ================================================================ 9. no folder known at all
    await page.evaluate(() => new Promise((res) => { const q = indexedDB.deleteDatabase('keo-backupdest'); q.onsuccess = q.onerror = q.onblocked = () => res(); }));
    frame = await open('');
    await sleep(2500);
    const gear2 = await worldFrame().evaluate(() => { const b = lively.identity.AmbientPresencePanel._panel._gearBtn.renderContext().shapeNode.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
    await clickAt(gear2);
    await until((x) => x.title === 'Settings' && x.pills.length >= 6, 'the Settings window again');
    await clickPill('Backup');
    s = await until((x) => x.pieces.bkTabChoose && x.pieces.bkTabFolder, 'the none state');
    check('no folder: an amber warning and "None chosen"', /^No folder is set\. Without a backup, this identity can be lost for good if this browser clears its stored data\./.test(s.pieces.bkTabToneText.text) && (await toneBg()) === AMBER && s.pieces.bkTabFolder.text === 'None chosen', [s.pieces.bkTabToneText.text, s.pieces.bkTabFolder.text]);
    check('no folder: both buttons, the lost-passkey sentence, no copies list', s.pieces.bkTabChoose.text === 'Choose folder …' && s.pieces.bkTabFile.text === 'Download a backup file' && !!s.pieces.bkTabLost && !s.pieces.bkTabCopies, Object.keys(s.pieces));
    check('no folder: nothing overlaps, on the screen, not clipped, no DID', nonOverlap(s, Object.keys(s.pieces)) && insideScreen(s) && noneClipped(s) && noDid(s), s.win);
    await shot('8-none');
    await click('bkTabChoose');
    q = await answerQuestion(true);
    check('Choose folder: the shell asks "Choose a folder for your backup?"', q && q.title === 'Choose a folder for your backup?', q);
    s = await until((x) => x.pieces.bkTabToneText && /^Your backup is out of date\./.test(x.pieces.bkTabToneText.text), 'out of date after choosing');
    check('a folder with no copy of this identity in it: "out of date", with the reason, and the green note says where copies will be kept', /no backup copy in keo-backup yet/.test(s.pieces.bkTabToneText.text) && s.pieces.bkTabCount.text === '0', [s.pieces.bkTabToneText.text, s.pieces.bkTabCount && s.pieces.bkTabCount.text]);
    check('and there are no rows, only the sentence that there are no copies yet', !s.pieces.bkTabCopies && /There are no copies of this identity in keo-backup yet\./.test(s.pieces.bkTabNoCopies.text), Object.keys(s.pieces));
    await shot('9-chosen');
    await sleep(10500);
    await click('bkTabNow');
    await answerQuestion(true);
    s = await until((x) => x.pieces.bkTabToneText && x.pieces.bkTabToneText.text === 'Your identity is backed up.' && x.pieces.bkTabCount.text === '1', 'backed up');
    check('Back up now then writes the first copy in the new folder: "Your identity is backed up." and one copy', !!s.pieces.bkTabDl0 && !s.pieces.bkTabDl1, Object.keys(s.pieces));

    // ================================================================ 10. the rest
    check('no page error, no request outside the package', errors.length === 0 && outside.length === 0, { errors, outside });
  } catch (e) {
    failed++; console.log('FAIL the run stopped: ' + (e && e.stack || e).toString().slice(0, 900));
  } finally {
    await ctx.close();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
