// The NOTICE THAT A BACKUP COPY IS OWED (kernel MenuBarEntry showBackupToast, LocalIdentity backupNotice and backupNow over the shell's backup.notice and backup.now,
// shell/keo-backupdest.js) by REAL clicks, in a real built package with a virtual authenticator. One browser, no host: the identity and its first copy are made through the world's
// own ops (backup.pick with the shell's question answered by a click, identity.create with the folder), then a copy is made owed the way the shell does it when a log grows
// (keoBackupDest.afterChange, called in the page with an exporter that fails; the real growth of a log by linking a device is tests/keo-backupchange-wire-test.js).
// What it shows: nothing is drawn while no copy is owed; when one is owed a box appears above the presence panel saying the backup is out of date, with the SHELL's sentence, a green
// "Back up now" and a grey "Later", no word overflowing its place; showing it asks nothing (no question, no passkey); a real click on "Later" takes it away and a later reading does not
// bring it back, but a different sentence does; a real click on "Back up now" raises the SHELL's own question (the folder; and that the browser will ask for the OK when it wants
// it again); a No is said in the box in the shell's words, the box stays and nothing is written; a Yes writes one more copy to the folder, the box goes and nothing is owed; the
// same through a folder that needs the OK again (the sentence says so, the question says so, the click on Yes is the OK); a folder that is chosen earlier but with no copy of this
// identity is owed too.
// NOT shown: a real authenticator, a headed run, the box next to the call, keys or left boxes, a narrow window, the box going when the person signs out, the page's own 30-second timer
// (the test asks for the reading, as the timer would), the real chooser.
// Usage: [KEO_HEADLESS=1] node tests/keo-backupnotice-ui-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir; needs the kernel
// change (MenuBarEntry.js, LocalIdentity.js) in the package)
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const errors = [];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
async function rectOf(frame, pick) {
  const r = await frame.evaluate((src) => { const m = (new Function('return (' + src + ')'))()(); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, pick);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
// the notice as the page draws it: its words, where it is, where the presence panel is, and the box the characters of each line take
const readToast = (frame) => frame.evaluate(() => {
  const t = $world.submorphs.filter((m) => m.name === 'BackupToast')[0] || null;
  const P = lively.identity.AmbientPresencePanel, p = P && P._panel && P._panel.world() ? P._panel : null;
  const box = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const out = { toast: box(t), panel: box(p), vw: window.innerWidth, vh: window.innerHeight };
  if (!t) return out;
  const kids = t.submorphs, say = (n) => (kids.find((k) => k.name === n) || {}).textString;
  const ink = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }); let b = null, t2; while ((t2 = tw.nextNode())) { const r = document.createRange(); r.selectNodeContents(t2); const q = r.getBoundingClientRect(); if (!q.width) continue; b = b ? { x: Math.min(b.x, q.x), y: Math.min(b.y, q.y), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.x, y: q.y, r: q.right, b: q.bottom }; } return b; };
  const fill = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; return n ? getComputedStyle(n).backgroundColor : null; };
  const now = kids.find((k) => k.name === 'backupToastNow'), later = kids.find((k) => k.name === 'backupToastLater');
  return Object.assign(out, { title: say('backupToastTitle'), text: say('backupToastText'), now: box(now), later: box(later), nowFill: fill(now), laterFill: fill(later), nowText: now && now.label ? now.label.textString : null,
    laterText: later && later.label ? later.label.textString : null, inkTitle: ink(kids.find((k) => k.name === 'backupToastTitle')), inkText: ink(kids.find((k) => k.name === 'backupToastText')), nowInk: ink(now && now.label), laterInk: ink(later && later.label) });
});
const toastBtn = (frame, name) => rectOf(frame, '() => { const t = $world.submorphs.filter((m) => m.name === "BackupToast")[0]; return t && t.submorphs.find((k) => k.name === "' + name + '"); }');

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the notice and the shell ops it asks', /showBackupToast/.test(K('MenuBarEntry.js')) && /backupNotice/.test(K('LocalIdentity.js')) && /backupNow/.test(K('LocalIdentity.js')));
  for (const f of ['keo-backupdest.js', 'keo-identity.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'bn-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) outside.push(r.method() + ' ' + u); });
  await ctx.addInitScript(() => {
    window.__chooser = { calls: 0 };
    window.showDirectoryPicker = async () => { window.__chooser.calls++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); };
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page);
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const questionText = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return e && !e.hidden ? { title: e.querySelector('.title').textContent, text: e.querySelector('.text').textContent, yes: e.querySelector('.yes').textContent, no: e.querySelector('.no').textContent } : null; });
    const answer = async (yes) => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); await page.click('#keo-confirm button.' + (yes ? 'yes' : 'no')); };
    const files = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle('keo-backup'); } catch (e) { return null; } const out = []; for await (const [name] of d.entries()) out.push(name); return out.sort(); });
    const owe = (why, silent) => inPage(page, ([w, s]) => window.keoIdentity.current().then((c) => window.keoBackupDest.afterChange(c.did, w, async () => { const e = new Error('Sign in as this identity first.'); if (s) e.silent = true; throw e; })), [why, silent !== false]);
    const refresh = async () => { await frame.evaluate(() => lively.identity.MenuBarEntry.refreshBackup()); await sleep(1200); };
    const needOk = (on) => page.evaluate((on) => {
      const P = FileSystemHandle.prototype;
      if (!window.__realQ) { window.__realQ = P.queryPermission; window.__realR = P.requestPermission; window.__asked = 0; }
      if (!on) { P.queryPermission = window.__realQ; P.requestPermission = window.__realR; return; }
      window.__perm = 'prompt'; P.queryPermission = async () => window.__perm; P.requestPermission = async () => { window.__asked++; window.__perm = 'granted'; return 'granted'; };
    }, on);

    // ---- setup: the folder and an identity with its first copy, through the world's own ops ------------------------------------------------------------
    phase = 'B';
    let p1 = keoCall(frame, 'backup.pick', {}); await answer(true); let r = await p1;
    check('(setup) the folder is chosen (the shell\'s question, a real click)', r.ok && r.r.folder === 'keo-backup', r);
    r = await keoCall(frame, 'identity.create', { label: 'Reader', backup: 'folder' });
    check('(setup) an identity is made and its first copy saved', r.ok && r.r.backup && r.r.backup.saved === true, r);
    await page.reload(); await sleep(2500);
    frame = await waitForWorld(page);
    check('(setup) after a reload the person is signed in, in a world that has the menu bar and the notice code', await frame.evaluate(() => !!(window.$world && window.$world.get('IdentityMenuBarEntry') && typeof lively.identity.MenuBarEntry.refreshBackup === 'function' && typeof lively.identity.localIdentity.backupNow === 'function')).catch(() => false));
    errors.length = 0; outside.length = 0;

    // ---- nothing owed ----
    phase = 'C';
    await refresh();
    let t = await readToast(frame);
    check('nothing owed: no box is drawn', t.toast === null, t);

    await frame.evaluate(() => lively.identity.MenuBarEntry.setBackup({ show: false, text: 'A sentence that must not be drawn.', needsOk: false, folder: 'keo-backup' }));
    t = await readToast(frame);
    check('a reading that says nothing is owed draws no box even if it carries words', t.toast === null, t);

    // ---- owed: the box ----
    phase = 'D';
    const s0 = await signCount();
    const first = 'A device was linked after your last backup copy.';
    r = await owe(first);
    check('(setup) a copy is made owed the way the shell does it when a log grows', r.ok && r.r.tracked === true && r.r.saved === false, r);
    await refresh();
    t = await readToast(frame);
    check('owed: the box appears', !!t.toast, t);
    check('the box says the backup is out of date and gives the SHELL\'s sentence unchanged', t.title === 'Your backup is out of date' && t.text === first, { title: t.title, text: t.text });
    check('the box is above the presence panel, its right edge level with the panel\'s, and inside the screen', t.panel && t.toast && t.toast.b <= t.panel.y + 0.5 && Math.abs(t.toast.r - t.panel.r) <= 1.5 && t.toast.x >= 0 && t.toast.y >= 0 && t.toast.r <= t.vw && t.toast.b <= t.vh, { toast: t.toast, panel: t.panel, vw: t.vw, vh: t.vh });
    check('"Back up now" is green and "Later" is grey, both with white words', t.nowText === 'Back up now' && t.laterText === 'Later' && t.nowFill === 'rgb(47, 158, 91)' && t.laterFill === 'rgb(107, 112, 128)', [t.nowFill, t.laterFill]);
    const inside = (ink, b) => ink && b && ink.x >= b.x - 0.5 && ink.r <= b.r + 0.5 && ink.y >= b.y - 0.5 && ink.b <= b.b + 0.5;
    check('no word overflows its place: the title and the sentence are inside the box, and each button\'s words inside the button', inside(t.inkTitle, t.toast) && inside(t.inkText, t.toast) && t.inkText.r <= t.now.x + 1 && inside(t.nowInk, t.now) && inside(t.laterInk, t.later), { t: t.inkText, now: t.now, nowInk: t.nowInk, later: t.later, laterInk: t.laterInk });
    if (process.env.KEO_SHOTS) await page.screenshot({ path: path.join(process.env.KEO_SHOTS, 'bn-owed.png') });
    check('showing it asked nothing: no question on screen, no passkey used', !(await questionUp()) && (await signCount()) === s0);
    check('and the world was given no folder handle, path or identity in the notice (read the shell\'s answer)', await keoCall(frame, 'backup.notice').then((x) => x.ok && Object.keys(x.r).sort().join() === 'folder,needsOk,show,text' && !/did:keo|handle/i.test(JSON.stringify(x.r))));

    // a reading that finds the same sentence leaves the box as it is (the same morph, not a new one)
    await frame.evaluate(() => { window.__toast1 = $world.submorphs.filter((m) => m.name === 'BackupToast')[0]; });
    await refresh();
    check('a reading of the same sentence keeps the very same box', await frame.evaluate(() => $world.submorphs.filter((m) => m.name === 'BackupToast')[0] === window.__toast1 && !!window.__toast1));

    // ---- Later ----
    phase = 'E';
    await click(page, await toastBtn(frame, 'backupToastLater'), 'Later');
    await sleep(600);
    t = await readToast(frame);
    check('a real click on "Later" takes the box away', t.toast === null, t);
    await refresh();
    t = await readToast(frame);
    check('a later reading does not bring it back (same sentence)', t.toast === null, t);
    await owe('Your identity published a mail key after your last backup copy.');
    await refresh();
    t = await readToast(frame);
    check('a different sentence shows it again', !!t.toast && t.text === 'Your identity published a mail key after your last backup copy.', t);

    // ---- Back up now: a No, then a Yes ----
    phase = 'F';
    let filesBefore = await files();
    check('(setup) the folder holds one copy', filesBefore && filesBefore.length === 1, filesBefore);
    await click(page, await toastBtn(frame, 'backupToastNow'), 'Back up now');
    let q = null; for (let i = 0; i < 60 && !(q = await questionText()); i++) await sleep(100);
    check('a real click on "Back up now" raises the SHELL\'s own question, naming the folder, with no word about the OK', q && q.title === 'Save a backup copy now?' && /folder keo-backup/.test(q.text) && !/ask for your OK/.test(q.text) && q.yes === 'Save a copy' && q.no === 'Cancel', q);
    await frame.evaluate(() => { window.__toast2 = $world.submorphs.filter((m) => m.name === 'BackupToast')[0]; });
    await refresh();
    t = await readToast(frame);
    check('a reading while the question is open leaves the box saying it is waiting (same box)', !!t.toast && t.text === 'Waiting for your answer.' && await frame.evaluate(() => $world.submorphs.filter((m) => m.name === 'BackupToast')[0] === window.__toast2), t.text);
    await page.click('#keo-confirm button.no'); await sleep(1000);
    t = await readToast(frame);
    check('a No is said in the box in the shell\'s words and the box stays', !!t.toast && t.text === 'No copy was made: it was not confirmed.', t.text);
    check('and nothing was written', JSON.stringify(await files()) === JSON.stringify(filesBefore), await files());
    await refresh();
    t = await readToast(frame);
    check('a reading after the No keeps the box (a copy is still owed)', !!t.toast, t);
    await sleep(10500);
    await click(page, await toastBtn(frame, 'backupToastNow'), 'Back up now');
    await answer(true);
    for (let i = 0; i < 60 && (await files() || []).length < 2; i++) await sleep(250);
    const filesAfter = await files();
    check('a Yes writes one more copy beside the first (nothing overwritten)', filesAfter && filesAfter.length === 2 && filesBefore.every((n) => filesAfter.indexOf(n) >= 0), filesAfter);
    await sleep(500);
    t = await readToast(frame);
    check('the box goes straight away after the copy (within half a second, before the next reading at one second)', t.toast === null, t);
    await sleep(1500);
    check('and nothing is owed any more', (await keoCall(frame, 'backup.notice')).r.show === false && (await readToast(frame)).toast === null);

    // ---- the OK again ----
    phase = 'G';
    await needOk(true);
    r = await owe(first);
    await refresh();
    t = await readToast(frame);
    check('a folder that needs the OK again: the box says what happened and that the OK is needed', !!t.toast && t.text === first + ' keo needs your OK to write to keo-backup again.', t.text);
    check('...and the sentence still fits its place', inside(t.inkText, t.toast) && t.inkText.r <= t.now.x + 1, { ink: t.inkText, now: t.now, toast: t.toast });
    if (process.env.KEO_SHOTS) await page.screenshot({ path: path.join(process.env.KEO_SHOTS, 'bn-needsok.png') });
    check('...the browser was not asked for the OK by showing it', (await page.evaluate(() => window.__asked)) === 0);
    await sleep(10500);
    await click(page, await toastBtn(frame, 'backupToastNow'), 'Back up now');
    q = null; for (let i = 0; i < 60 && !(q = await questionText()); i++) await sleep(100);
    check('the shell\'s question says the browser will first ask for the OK', q && /ask for your OK to write there again/.test(q.text), q);
    await page.click('#keo-confirm button.yes');
    for (let i = 0; i < 60 && (await files() || []).length < 3; i++) await sleep(250);
    check('a Yes is the OK: the browser is asked once and a third copy is written', (await page.evaluate(() => window.__asked)) === 1 && (await files()).length === 3, { asked: await page.evaluate(() => window.__asked), files: await files() });
    await sleep(1800);
    t = await readToast(frame);
    check('and the box goes', t.toast === null, t);
    await needOk(false);

    // ---- an identity with no copy in the folder ----
    phase = 'H';
    await inPage(page, () => new Promise((res) => { const q2 = indexedDB.open('keo-backupdest', 1); q2.onsuccess = () => { const db = q2.result, tx = db.transaction('kv', 'readwrite'), os = tx.objectStore('kv'); os.openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { if (String(c.key).indexOf('copy:') === 0) c.delete(); c.continue(); } }; tx.oncomplete = () => { db.close(); res(true); }; }; }));
    await refresh();
    t = await readToast(frame);
    check('an identity with no copy of it in the chosen folder is owed one, in words', !!t.toast && t.text === 'Your identity has no backup copy in keo-backup yet.', t.text);

    // what signing out calls: stopBackup takes the box away and forgets "Later"; startBackup brings it back
    await frame.evaluate(() => lively.identity.MenuBarEntry.stopBackup());
    t = await readToast(frame);
    check('stopBackup (what a sign-out calls) takes the box away and stops the timer', t.toast === null && await frame.evaluate(() => lively.identity.MenuBarEntry._backupTimer === null));
    await frame.evaluate(() => lively.identity.MenuBarEntry.startBackup()); await sleep(1500);
    t = await readToast(frame);
    check('startBackup (what a sign-in calls) reads at once and shows the box again', !!t.toast && await frame.evaluate(() => lively.identity.MenuBarEntry._backupTimer !== null));
    await frame.evaluate(() => lively.identity.MenuBarEntry.stopBackup());

    phase = 'Z';
    check('no request outside the package', outside.length === 0, outside.slice(0, 5));
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } finally { await ctx.close(); }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (headless ? ' (HEADLESS)' : ' (headed)'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH ' + (e && e.stack || e)); process.exit(2); });
