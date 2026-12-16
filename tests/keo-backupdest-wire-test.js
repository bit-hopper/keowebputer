// Where the identity backup goes, IN THE SHELL PAGE through the real bridge (shell/keo-backupdest.js; ops backup.state, backup.pick and the `backup` choice of
// identity.create in shell.js), in a real built package with a virtual authenticator that has PRF: the folder chosen after the shell's own question (answered by REAL
// clicks), what the world is told (a name, nothing else), the folder kept across a reload, a folder that needs the person's OK again, and what making an identity does
// about its first copy for each choice (a folder, a download, none): the file the folder then holds is read back by the Node reader, the passkey is asked no more often
// for a copy than for none, and a copy that cannot be saved never undoes the identity.
// The folder chooser itself is a STAND-IN: a native chooser cannot be driven by the test, so `showDirectoryPicker` is replaced in the page by a function that hands out
// a real directory handle of the browser's private file system (the same kind of object, with real files written and read through it). That is the one thing here
// that is not the real thing.
// Usage: [KEO_HEADLESS=1] node keo-backupdest-wire-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
// NOT shown: the real chooser (what it shows, that it can be started from this page after a click on the shell's question, that it refuses a system folder), a folder
// on a real disk, whether a handle stays writable after a browser restart (a reload is tested, a restart is not), a real authenticator, other browsers, the desktop app.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const bkNode = require(path.join(REPO, 'shell', 'keo-backup.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT);
  // ---- the package ----
  const same = (f) => fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('the package holds keo-backupdest.js, keo-backup.js, keo-identity.js, keo-confirm.js and shell.js byte for byte as the repository\'s (so what is tested is the working tree)', ['keo-backupdest.js', 'keo-backup.js', 'keo-identity.js', 'keo-confirm.js', 'shell.js'].every(same));
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-backupdest.js, after keo-backup.js', at('keo-backupdest.js') > at('keo-backup.js') && at('keo-backup.js') > 0);

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-bd'), Object.assign({ headless, viewport: { width: 1100, height: 760 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [], outside = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob):/.test(u)) outside.push(u.slice(0, 120)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.reduce((a, c) => a + c.signCount, 0);
    // The stand-in chooser. __pick says what the next press of it does; every call is counted. The folder is made once and handed out again.
    await page.addInitScript(() => {
      window.__chooser = { calls: 0, next: 'ok', folderName: 'keo-backup' };
      window.showDirectoryPicker = async () => {
        window.__chooser.calls++;
        const n = window.__chooser.next;
        if (n === 'abort') { const e = new Error('The user aborted a request.'); e.name = 'AbortError'; throw e; }
        if (n === 'security') { const e = new Error('Must be handling a user gesture to show a file picker.'); e.name = 'SecurityError'; throw e; }
        const root = await navigator.storage.getDirectory();
        return root.getDirectoryHandle(window.__chooser.folderName, { create: true });
      };
    });
    // The browser's virtual authenticator keeps at most three discoverable passkeys and refuses the fourth creation (a known limit of the stand-in, measured earlier, see
    // dev.md section 11): the credentials are cleared at every reopening. Nothing here signs in again to an identity made before.
    const open = async () => {
      await sleep(1500);                    // a sign-out reloads the page on its own: let that finish before the next navigation
      await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
      await page.goto('about:blank');
      await page.goto(`chrome-extension://${ID}/start.html#guest`);
      let frame = null;
      for (let i = 0; i < 100 && !frame; i++) { await sleep(300); frame = page.frames().find((f) => /world\.html$/.test(f.url())); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
      for (let i = 0; i < 100 && !(await page.evaluate(() => !!(window.keoBackupDest && window.keoIdentity && window.keoBackup)).catch(() => false)); i++) await sleep(200);
      return frame;
    };
    let frame = await open();
    check('the shell page has keoBackupDest, and the world a bridge', !!frame && await page.evaluate(() => !!window.keoBackupDest));
    const call = (op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent, yes: r.querySelector('.yes').textContent, no: r.querySelector('.no').textContent, yesSafe: r.querySelector('.yes').classList.contains('safe') } : null; });
    async function ask(op, args, answer) {            // the op is called from the world; the shell's question is answered by a REAL click
      const p = call(op, args);
      let q = null; for (let i = 0; i < 60 && !(q = await question()); i++) await sleep(100);
      if (q) await page.locator('#keo-confirm button.' + (answer === 'yes' ? 'yes' : 'no')).click();
      return { q, a: await p };
    }
    const folderFiles = () => page.evaluate(async (n) => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle(n); } catch (e) { return null; } const out = []; for await (const [name, h] of d.entries()) out.push({ name, text: await (await h.getFile()).text() }); return out; }, 'keo-backup');
    const chooserCalls = () => page.evaluate(() => window.__chooser.calls);

    // ---- state with nothing chosen ----
    let r = await call('backup.state');
    check('backup.state with nothing chosen: exactly { folder: null, lost: null }', r.ok && JSON.stringify(r.r) === '{"folder":null,"lost":null}', r);
    r = await call('identity.create', { label: 'NoFolder', backup: 'folder' });
    check('creating with the "folder" choice and no folder chosen: the identity is made, and `backup` says in words that no folder is chosen', r.ok && r.r.label === 'NoFolder' && r.r.backup && r.r.backup.saved === false && r.r.backup.mode === 'folder' && r.r.backup.error === 'No backup folder is chosen.', r);
    check('the world was given no handle or path in the answer (no member that is a handle or a path)', !/handle|path|FileSystem/i.test(JSON.stringify(r.r.backup)));
    await call('session.signOut'); frame = await open();

    // ---- choosing ----
    let a = await ask('backup.pick', {}, 'no');
    check('backup.pick: the shell puts its own question first (a green confirming button, the chooser is named)', a.q && a.q.title === 'Choose a folder for your backup?' && a.q.yes === 'Choose folder …' && a.q.no === 'Cancel' && a.q.yesSafe === true && /folder chooser/.test(a.q.text), a.q);
    check('a "Cancel" gives a sentence, shows the chooser to nobody and keeps nothing', !a.a.ok && a.a.e === 'No folder was chosen: it was not confirmed.' && (await chooserCalls()) === 0 && JSON.stringify((await call('backup.state')).r) === '{"folder":null,"lost":null}', { a: a.a, calls: await chooserCalls() });
    r = await call('backup.pick');
    check('asked again straight after a "Cancel": refused in words, with no question and no chooser', !r.ok && /declined a moment ago/.test(r.e) && (await question()) === null && (await chooserCalls()) === 0, r);
    await sleep(10500);
    // two requests at once: the second is refused while the first question is open
    const first = call('backup.pick');
    let qq = null; for (let i = 0; i < 60 && !(qq = await question()); i++) await sleep(100);
    const second = await call('backup.pick');
    check('a second request while the question is open is refused in words', !second.ok && /Another question is waiting/.test(second.e), second);
    await page.locator('#keo-confirm button.no').click(); await first;
    await sleep(10500);
    await page.evaluate(() => { window.__chooser.next = 'abort'; });
    a = await ask('backup.pick', {}, 'yes');
    check('a chooser the person closes: the sentence "No folder was chosen.", nothing kept', !a.a.ok && a.a.e === 'No folder was chosen.' && (await chooserCalls()) === 1 && JSON.stringify((await call('backup.state')).r) === '{"folder":null,"lost":null}', a.a);
    await page.evaluate(() => { window.__chooser.next = 'security'; });
    a = await ask('backup.pick', {}, 'yes');
    check('a chooser that wants a click first is said in words', !a.a.ok && /asked for a click first/.test(a.a.e), a.a);
    await page.evaluate(() => { window.__chooser.next = 'ok'; });
    a = await ask('backup.pick', {}, 'yes');
    check('a "Choose folder" click: the chooser runs once more and the answer is exactly { folder: "keo-backup" } (a name, no handle, no path)', a.a.ok && JSON.stringify(a.a.r) === '{"folder":"keo-backup"}' && (await chooserCalls()) === 3, a.a);
    r = await call('backup.state');
    check('backup.state: the folder is named, and the answer has those two members only', r.ok && JSON.stringify(r.r) === '{"folder":"keo-backup","lost":null}', r);

    // ---- kept across a reload; a folder that needs the OK again ----
    frame = await open();
    r = await call('backup.state');
    check('after a reload of the page the folder is still chosen (the handle is kept in IndexedDB)', r.ok && r.r.folder === 'keo-backup', r);
    await page.evaluate(() => { window.__q = FileSystemHandle.prototype.queryPermission; FileSystemHandle.prototype.queryPermission = async () => 'prompt'; });
    r = await call('backup.state');
    check('a folder the browser says needs the OK again is reported as `lost`, with its name, and the OK is not asked for', r.ok && JSON.stringify(r.r) === '{"folder":null,"lost":"keo-backup"}', r);
    r = await call('identity.create', { label: 'NeedsOk', backup: 'folder' });
    check('creating then: the identity is made and the copy is NOT saved, in the words "keo needs your OK to write to keo-backup again."', r.ok && r.r.label === 'NeedsOk' && r.r.backup.saved === false && r.r.backup.error === 'keo needs your OK to write to keo-backup again.' && ((await folderFiles()) || []).length === 0, r);
    check('and that identity is in the list (the failed copy did not undo it)', (await call('identity.list')).r.some((x) => x.label === 'NeedsOk'));
    await page.evaluate(() => { FileSystemHandle.prototype.queryPermission = window.__q; });
    await call('session.signOut'); frame = await open();
    check('with the permission back, the folder is `folder` again', (await call('backup.state')).r.folder === 'keo-backup');

    // ---- the first copy for each choice ----
    const s0 = await signCount();
    r = await call('identity.create', { label: 'Skipper', backup: 'skip' });
    const dSkip = (await signCount()) - s0;
    check('creating with the "skip" choice makes the identity and says so: { mode: skip, saved: false }, and writes nothing', r.ok && r.r.label === 'Skipper' && r.r.backup.mode === 'skip' && r.r.backup.saved === false && !r.r.backup.error && ((await folderFiles()) || []).length === 0, r);
    await call('session.signOut'); frame = await open();
    const s1 = await signCount();
    r = await call('identity.create', { label: 'Ada', backup: 'folder' });
    const dFolder = (await signCount()) - s1;
    const files = (await folderFiles()) || [];
    check('creating with the "folder" choice saves ONE file in the folder and says where: { mode: folder, saved: true, folder, name }', r.ok && r.r.backup && r.r.backup.saved === true && r.r.backup.mode === 'folder' && r.r.backup.folder === 'keo-backup' && files.length === 1 && files[0].name === r.r.backup.name, { r, names: files.map((f) => f.name) });
    check('the name is keo-identity-<8>-<day>-<hhmmss>.json, in UTC, and carries no label', /^keo-identity-[a-z0-9]{8}-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(files[0].name) && files[0].name.indexOf('Ada') < 0, files[0].name);
    const parsed = await bkNode.parse(files[0].text).then((x) => x, (e) => ({ err: e.message }));
    check('the file is a backup the strict reader accepts, for this identity, with its label (it is the real file)', parsed.backup && parsed.backup.did === r.r.did && parsed.backup.label === 'Ada' && parsed.backup.events.length === 0, parsed.err || parsed.backup && parsed.backup.did);
    check('the file holds no private key (no "d" member of a key, no device key)', !/"d":|deviceKey|discoveryKey/.test(files[0].text));
    check('making the copy asked the passkey NO more often than making the same identity with no copy (measured by the authenticator\'s sign counter: ' + dSkip + ' and ' + dFolder + ')', dFolder === dSkip, { dSkip, dFolder });
    const stamp = files[0].name.match(/(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})\.json$/);
    check('the time in the name is the identity\'s own made-at time (UTC), to the second', stamp && parsed.backup.madeAt.slice(0, 10) === stamp[1] && parsed.backup.madeAt.slice(11, 19) === stamp[2] + ':' + stamp[3] + ':' + stamp[4], { stamp: stamp && stamp[0], madeAt: parsed.backup.madeAt });
    await call('session.signOut'); frame = await open();

    // a download
    let dl = null; page.once('download', (d) => { dl = d; });
    r = await call('identity.create', { label: 'Downloader', backup: 'download' });
    for (let i = 0; i < 40 && !dl; i++) await sleep(250);
    const dlText = dl ? fs.readFileSync(await dl.path(), 'utf8') : '';
    const dlParsed = await bkNode.parse(dlText).then((x) => x, (e) => ({ err: e.message }));
    check('creating with the "download" choice hands the browser a file named as `backup.name` says, and writes no folder file', r.ok && r.r.backup.mode === 'download' && r.r.backup.saved === true && dl && dl.suggestedFilename() === r.r.backup.name && ((await folderFiles()) || []).length === 1, { b: r.r && r.r.backup, name: dl && dl.suggestedFilename() });
    check('the downloaded file is a backup the strict reader accepts, for that identity', dlParsed.backup && dlParsed.backup.did === r.r.did && dlParsed.backup.label === 'Downloader', dlParsed.err);
    await call('session.signOut'); frame = await open();

    // anything else asks for nothing; a hostile world cannot ask for more than the three words
    for (const m of [undefined, null, 'both', 5, { x: 1 }, 'FOLDER', '../x']) {
      r = await call('identity.create', { label: 'Odd' + (typeof m) + Math.random().toString(36).slice(2, 5), backup: m });
      check('a backup choice of ' + JSON.stringify(m) + ' is read as "skip": the identity is made, nothing is saved', r.ok && r.r.backup.mode === 'skip' && r.r.backup.saved === false && ((await folderFiles()) || []).length === 1, r);
      await call('session.signOut'); frame = await open();
    }
    // a second identity made while another is signed in: the copy cannot be made (the file is only made for the signed-in identity), and it says so in words
    r = await call('identity.create', { label: 'First', backup: 'folder' });
    const n1 = ((await folderFiles()) || []).length;
    r = await call('identity.create', { label: 'Second', backup: 'folder' });
    check('a second identity made while another is signed in is made, but its copy is not: it says to sign in as it', r.ok && r.r.label === 'Second' && r.r.backup.saved === false && /Sign in as this identity first/.test(r.r.backup.error) && ((await folderFiles()) || []).length === n1, r);
    await call('session.signOut'); frame = await open();

    // another copy is never written over the first: two identities made in the same second would not overwrite either (the writer's own rule; the names differ here by key)
    const names = ((await folderFiles()) || []).map((f) => f.name);
    check('every copy in the folder has its own name (nothing was overwritten)', new Set(names).size === names.length && names.length >= 2, names);

    // ---- what the page asked of the network and what went wrong ----
    check('no request outside the package', outside.length === 0, outside.slice(0, 5));
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } finally { await ctx.close(); }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
