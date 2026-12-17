// The ops the Backup tab of the Settings window calls (backup.overview, backup.allow, backup.download, backup.file in shell/shell.js over shell/keo-backupdest.js), IN THE SHELL
// PAGE through the real bridge, in a real built package with a virtual authenticator: what the world is told (kinds, a folder NAME, times, counts, the names of this identity's own
// copy files and their sizes; no handle, no path, no DID), the list read from a REAL directory (the browser's private file system, written by the shell's own copy code), the
// shell's question before an allow, a download and a fresh file (answered by REAL clicks), a download that really arrives and is exactly the file in the folder (and is a backup the
// strict reader accepts), every other file refused before the question, the browser asking for its OK again (imitated by replacing queryPermission and requestPermission), and a
// folder that is gone (the directory is removed from under the handle: what the browser then does is MEASURED here, not assumed).
// The folder chooser is a STAND-IN (it hands out a directory of the browser's private file system); the browser's OK-again is imitated; nothing was run against a real disk.
// Usage: [KEO_HEADLESS=1] node tests/keo-backuptab-wire-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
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
  const same = (f) => fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('the package holds keo-backupdest.js, keo-backup.js, keo-identity.js, keo-confirm.js and shell.js byte for byte as the repository\'s', ['keo-backupdest.js', 'keo-backup.js', 'keo-identity.js', 'keo-confirm.js', 'shell.js'].every(same));

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-bt'), Object.assign({ headless, viewport: { width: 1100, height: 760 }, acceptDownloads: true,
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
    await page.addInitScript(() => {
      window.__chooser = { calls: 0 };
      window.showDirectoryPicker = async () => { window.__chooser.calls++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); };
    });
    const open = async () => {
      await sleep(1500);
      await page.goto('about:blank');
      await page.goto(`chrome-extension://${ID}/start.html#guest`);
      let frame = null;
      for (let i = 0; i < 100 && !frame; i++) { await sleep(300); frame = page.frames().find((f) => /world\.html$/.test(f.url())); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
      for (let i = 0; i < 100 && !(await page.evaluate(() => !!(window.keoBackupDest && window.keoIdentity && window.keoBackup)).catch(() => false)); i++) await sleep(200);
      return frame;
    };
    let frame = await open();
    const call = (op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const question = () => page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent, yes: r.querySelector('.yes').textContent, no: r.querySelector('.no').textContent } : null; });
    async function ask(op, args, answer) {
      const p = call(op, args);
      let q = null; for (let i = 0; i < 60 && !(q = await question()); i++) await sleep(100);
      if (q) await page.locator('#keo-confirm button.' + (answer === 'yes' ? 'yes' : 'no')).click();
      return { q, a: await p };
    }
    const folderFiles = () => page.evaluate(async () => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle('keo-backup'); } catch (e) { return null; } const out = []; for await (const [name, h] of d.entries()) out.push({ name, text: await (await h.getFile()).text() }); return out.sort((a, b) => a.name < b.name ? -1 : 1); });
    const putFile = (name, text) => page.evaluate(async ([n, t]) => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }, [name, text]);
    const downloadOf = async (fn) => { let dl = null; page.once('download', (d) => { dl = d; }); const out = await fn(); for (let i = 0; i < 40 && !dl; i++) await sleep(250); return { out, dl, text: dl ? fs.readFileSync(await dl.path(), 'utf8') : null }; };

    // ---- signed out ----
    let r = await call('backup.overview');
    check('signed out: backup.overview is refused in words', !r.ok && r.e === 'Sign in first.', r);
    for (const op of ['backup.download', 'backup.file']) { r = await call(op, { name: 'x.json' }); check('signed out: ' + op + ' is refused in words, with no question', !r.ok && /Sign in first|Choose one of the copies/.test(r.e) && (await question()) === null, r); }

    // ---- no folder chosen: the identity exists, overview says `none` ----
    r = await call('identity.create', { label: 'Ada', backup: 'skip' });
    const DID = r.r && r.r.did;
    check('(setup) an identity is made with no backup', r.ok && !!DID, r);
    r = await call('backup.overview');
    check('with no folder chosen: kind `none`, no folder, no copies, nothing to say, never downloaded', r.ok && r.r.kind === 'none' && r.r.folder === null && r.r.count === 0 && r.r.copies.length === 0 && r.r.text === null && r.r.downloadedAt === null, r);
    r = await call('backup.allow');
    check('backup.allow with no folder chosen is refused in words, with no question', !r.ok && /No backup folder is chosen/.test(r.e) && (await question()) === null, r);

    // ---- a fresh file with no folder at all ----
    let got = await downloadOf(() => ask('backup.file', {}, 'yes'));
    check('backup.file: the shell\'s question says what it is for, naming nothing the world sent', got.out.q && got.out.q.title === 'Download a backup file?' && got.out.q.yes === 'Download' && /keo cannot see afterwards where it went/.test(got.out.q.text), got.out.q);
    const fresh = got.text ? await bkNode.parse(got.text).then((x) => x, (e) => ({ err: e.message })) : { err: 'no download' };
    check('backup.file: a file really arrives in the browser\'s downloads and the strict reader accepts it, for this identity', got.out.a.ok && !!got.dl && fresh.backup && fresh.backup.did === DID && /^keo-identity-[a-z0-9]{8}-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(got.dl.suggestedFilename()), { a: got.out.a, name: got.dl && got.dl.suggestedFilename(), err: fresh.err });
    check('backup.file: the answer is the name and nothing else', got.out.a.ok && JSON.stringify(Object.keys(got.out.a.r)) === '["name"]', got.out.a);
    r = await call('backup.overview');
    check('the time of that download is now told by overview (still no folder)', r.ok && r.r.kind === 'none' && typeof r.r.downloadedAt === 'string' && Math.abs(Date.now() - Date.parse(r.r.downloadedAt)) < 120000, r);
    await sleep(500);
    let a = await ask('backup.file', {}, 'no');
    check('backup.file: a No downloads nothing and says so', !a.a.ok && a.a.e === 'Not downloaded: it was not confirmed.', a.a);
    await sleep(10500);

    // ---- the folder ----
    a = await ask('backup.pick', {}, 'yes');
    check('(setup) the folder is chosen', a.a.ok && a.a.r.folder === 'keo-backup', a.a);
    r = await call('backup.overview');
    check('a folder chosen and no copy made yet: kind `owed` in the notice\'s words (this identity has no copy in it), count 0', r.ok && r.r.kind === 'owed' && /no backup copy in keo-backup yet/.test(r.r.text) && r.r.count === 0 && r.r.folder === 'keo-backup', r);
    a = await ask('backup.now', {}, 'yes');
    check('(setup) Back up now writes a copy', a.a.ok && a.a.r.folder === 'keo-backup', a.a);
    await sleep(1100);
    a = await ask('backup.now', {}, 'yes');
    check('(setup) and a second one', a.a.ok, a.a);
    const files = (await folderFiles()) || [];
    r = await call('backup.overview');
    check('all well: kind `ok`, the folder\'s name, two copies listed newest first, each with its name, time, size', r.ok && r.r.kind === 'ok' && r.r.folder === 'keo-backup' && r.r.count === 2 && r.r.copies.length === 2 && r.r.copies[0].at >= r.r.copies[1].at && r.r.copies.every((c) => files.some((f) => f.name === c.name && f.text.length === c.bytes)) && r.r.text === null, { r, files: files.map((f) => f.name) });
    check('the last copy is the newest file\'s time (the one in its name, to the second)', r.ok && r.r.lastCopy === r.r.copies[0].at && /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(r.r.lastCopy), r);
    check('overview holds exactly these members and no handle, path or DID anywhere', r.ok && Object.keys(r.r).sort().join() === 'copies,count,downloadedAt,folder,kind,lastCopy,more,text' && JSON.stringify(r.r).indexOf(DID) < 0 && !/handle|FileSystem/i.test(JSON.stringify(r.r)), r.ok && Object.keys(r.r));
    await putFile('notes.txt', 'private'); await putFile('keo-identity-zzzzzzzz-2026-12-16-214803.json', 'another identity');
    r = await call('backup.overview');
    check('another identity\'s file and a note in the same folder are not listed or counted', r.ok && r.r.count === 2, r);

    // ---- downloading a copy that is in the folder ----
    const target = files[0];
    got = await downloadOf(() => ask('backup.download', { name: target.name }, 'yes'));
    check('backup.download: the question names the file and the folder and says where it goes', got.out.q && got.out.q.title === 'Download this backup copy?' && got.out.q.text.indexOf(target.name) >= 0 && got.out.q.text.indexOf('keo-backup') >= 0 && got.out.q.yes === 'Download', got.out.q);
    check('backup.download: the browser gets EXACTLY the bytes of the file in the folder, under its own name', got.out.a.ok && !!got.dl && got.dl.suggestedFilename() === target.name && got.text === target.text, { a: got.out.a, same: got.text === target.text });
    check('backup.download: the file that arrives is a backup the strict reader accepts', !!got.text && (await bkNode.parse(got.text).then((x) => !!x.backup, () => false)));
    check('backup.download: the answer is { name, folder }', got.out.a.ok && JSON.stringify(got.out.a.r) === JSON.stringify({ name: target.name, folder: 'keo-backup' }), got.out.a);
    const dlsBefore = []; page.on('download', (d) => dlsBefore.push(d));
    for (const [label, name] of [['another identity\'s copy', 'keo-identity-zzzzzzzz-2026-12-16-214803.json'], ['a note', 'notes.txt'], ['a path', '../' + target.name], ['a path inside', 'x/' + target.name], ['an empty name', ''], ['a name over 255 characters', 'k'.repeat(300)]]) {
      r = await call('backup.download', { name });
      check('backup.download: ' + label + ' is refused in words before any question, and nothing is downloaded', !r.ok && /not one of this identity's backup copies|Choose one of the copies/.test(r.e) && (await question()) === null && dlsBefore.length === 0, r);
    }
    r = await call('backup.download', {});
    check('backup.download with no name is refused with no question', !r.ok && /Choose one of the copies/.test(r.e) && (await question()) === null, r);
    a = await ask('backup.download', { name: target.name.replace(/\d{6}\.json$/, '000001.json') }, 'yes');
    check('backup.download: a name of this identity\'s kind that is not in the folder is said so, after the question (the world cannot know), nothing downloaded', !a.a.ok && /is not in keo-backup any more/.test(a.a.e) && dlsBefore.length === 0, { a: a.a, n: dlsBefore.length });
    a = await ask('backup.download', { name: target.name }, 'no');
    check('backup.download: a No downloads nothing', !a.a.ok && a.a.e === 'Not downloaded: it was not confirmed.' && dlsBefore.length === 0, { a: a.a, n: dlsBefore.length });
    await sleep(10500);

    // ---- the browser wants the OK again ----
    await page.evaluate(() => { const P = FileSystemHandle.prototype; window.__q = P.queryPermission; window.__r = P.requestPermission; window.__perm = 'prompt'; window.__asked = 0; P.queryPermission = async () => window.__perm; P.requestPermission = async () => { window.__asked++; window.__perm = 'granted'; return 'granted'; }; });
    r = await call('backup.overview');
    check('the browser wants its OK again: kind `needsOk`, the folder named, the last copy still shown, no copies read', r.ok && r.r.kind === 'needsOk' && r.r.folder === 'keo-backup' && typeof r.r.lastCopy === 'string' && r.r.copies.length === 0 && r.r.count === 0, r);
    a = await ask('backup.download', { name: target.name }, 'yes');
    check('while the browser wants its OK a download gets past the question and is then refused in words, nothing downloaded', !a.a.ok && /needs your OK to use keo-backup again/.test(a.a.e) && dlsBefore.length === 0, { a: a.a, n: dlsBefore.length });
    a = await ask('backup.allow', {}, 'no');
    check('backup.allow: the shell\'s question names the folder; a No asks the browser nothing', a.q && /Let keo use keo-backup again\?/.test(a.q.title) && a.q.yes === 'Allow' && !a.a.ok && a.a.e === 'Not allowed: it was not confirmed.' && (await page.evaluate(() => window.__asked)) === 0, { q: a.q, a: a.a });
    await sleep(10500);
    a = await ask('backup.allow', {}, 'yes');
    check('backup.allow: a Yes asks the browser ONCE, and the answer is the folder\'s state, usable again', a.a.ok && a.a.r.folder === 'keo-backup' && a.a.r.lost === null && (await page.evaluate(() => window.__asked)) === 1, a.a);
    r = await call('backup.overview');
    check('after the OK the tab reads `ok` again, with the copies', r.ok && r.r.kind === 'ok' && r.r.count === 2, r);
    const s0 = await signCount();
    await call('backup.overview'); await call('backup.overview');
    check('reading the overview asks no passkey', (await signCount()) === s0);

    // ---- a copy that is owed ----
    await page.evaluate(() => window.keoIdentity.current().then((c) => window.keoBackupDest.afterChange(c.did, 'A device was linked after your last backup copy.', async () => { const e = new Error('Sign in as this identity first.'); e.silent = true; throw e; })));
    r = await call('backup.overview');
    check('a copy owed: kind `owed` with the reason, and the copies are still listed', r.ok && r.r.kind === 'owed' && r.r.text === 'A device was linked after your last backup copy.' && r.r.count === 2, r);
    a = await ask('backup.now', {}, 'yes');
    r = await call('backup.overview');
    check('Back up now clears it: kind `ok`, three copies', a.a.ok && r.ok && r.r.kind === 'ok' && r.r.count === 3, { a: a.a, r });

    // ---- the folder is gone ----
    await page.evaluate(() => { const P = FileSystemHandle.prototype; P.queryPermission = window.__q; P.requestPermission = window.__r; });
    const gone = await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); await root.removeEntry('keo-backup', { recursive: true }); const h = (await new Promise((res, rej) => { const q = indexedDB.open('keo-backupdest', 1); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('folder'); g.onsuccess = () => res(g.result); g.onerror = () => rej(g.error); }; })).handle; let state = null, err = null; try { for await (const e of h.entries()) { state = 'listed'; } state = state || 'empty'; } catch (e) { err = e.name + ': ' + e.message; } let perm = null; try { perm = await h.queryPermission({ mode: 'readwrite' }); } catch (e) { perm = 'threw ' + e.name; } return { state, err, perm }; });
    console.log('MEASURED, a directory removed from under a held handle (this browser, one run): listing -> ' + JSON.stringify(gone));
    r = await call('backup.overview');
    check('the folder removed from under the handle: kind `unreachable` (measured above), in words, the owed reason kept', r.ok && r.r.kind === 'unreachable' && /could not reach keo-backup/.test(r.r.text) && r.r.count === 0, { r, gone });
    a = await ask('backup.download', { name: target.name }, 'yes');
    check('a copy asked for in a folder that is gone is refused in words, nothing downloaded', !a.a.ok && /keo-backup/.test(a.a.e) && dlsBefore.length === 0, { a: a.a, n: dlsBefore.length });
    check('no request left the package and no page error', outside.length === 0 && errors.length === 0, { outside, errors });
  } finally { await ctx.close(); }
  console.log((failed ? 'FAILED ' : 'ALL PASSED ') + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
