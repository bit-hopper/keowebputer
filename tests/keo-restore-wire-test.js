// Bringing an identity back from a backup, IN THE SHELL PAGE through the real bridge (ops restore.pick, restore.preview, restore.run, restore.forget in shell/shell.js over
// shell/keo-restore.js and keo-identity.js importBackup), in a real built package with a virtual authenticator that has PRF: the shell's question before the chooser and before
// the restore (answered by REAL clicks), a REAL directory read with the REAL strict reader (files written by the shell's own copy code from real identities), what the world is
// told (names, times, counts, opaque ids, the eight check words; no text, no DID, no key), a file the reader refuses named, an identity that is already here refused before the
// passkey, a restore that asks the passkey ONCE (counted by the authenticator's sign counter) and brings the identity back under the same DID, the folder kept for new backup
// copies only when none was held (and the notice then saying a copy is owed once signed in), and a single file restored (and a file that is not a backup named in a sentence).
// The folder and file choosers are STAND-INS (they hand out the browser's private file system); nothing was run against a real disk or a real authenticator.
// Usage: [KEO_HEADLESS=1] node tests/keo-restore-wire-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT);
  const same = (f) => fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('the package holds keo-restore.js, keo-backupdest.js, keo-backup.js, keo-identity.js and shell.js byte for byte as the repository\'s', ['keo-restore.js', 'keo-backupdest.js', 'keo-backup.js', 'keo-identity.js', 'shell.js'].every(same));
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-restore.js, after keo-backupdest.js', at('keo-restore.js') > at('keo-backupdest.js') && at('keo-backupdest.js') > 0);

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-rs'), Object.assign({ headless, viewport: { width: 1100, height: 760 }, acceptDownloads: true,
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
      window.__chooser = { dir: 0, file: 0, filePick: null };
      window.showDirectoryPicker = async () => { window.__chooser.dir++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); };
      window.showOpenFilePicker = async () => { window.__chooser.file++; const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); return [await d.getFileHandle(window.__chooser.filePick)]; };
    });
    const open = async () => {
      await sleep(1500);
      await page.goto('about:blank');
      await page.goto(`chrome-extension://${ID}/start.html#guest`);
      let frame = null;
      for (let i = 0; i < 100 && !frame; i++) { await sleep(300); frame = page.frames().find((f) => /world\.html$/.test(f.url())); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
      for (let i = 0; i < 100 && !(await page.evaluate(() => !!(window.keoRestore && window.keoIdentity && window.keoBackup)).catch(() => false)); i++) await sleep(200);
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
    const putFile = (name, text) => page.evaluate(async ([n, t]) => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup', { create: true }); const w = await (await d.getFileHandle(n, { create: true })).createWritable(); await w.write(t); await w.close(); }, [name, text]);
    const chosen = () => page.evaluate(() => window.__chooser);
    const wireOf = (x) => JSON.stringify(x);

    // ---- refusals that need nothing ----
    let r = await call('restore.pick', { source: 'desk' });
    check('restore.pick with a source that is neither folder nor file is refused in words, with no question', !r.ok && /Choose a folder or a file/.test(r.e) && (await question()) === null, r);
    for (const id of ['c1', '__proto__', '', undefined]) { r = await call('restore.preview', { id }); check('restore.preview of an id that is not held (' + JSON.stringify(String(id)) + ') is refused in words', !r.ok && /no longer in front of keo/.test(r.e), r); }
    r = await call('restore.run', { id: 'c1' });
    check('restore.run of an id that is not held is refused in words BEFORE any question', !r.ok && /no longer in front of keo/.test(r.e) && (await question()) === null, r);
    check('restore.forget answers true', (await call('restore.forget')).r === true);

    // ---- two identities, each with a copy in the folder ----
    let a = await ask('backup.pick', {}, 'yes');
    check('(setup) the backup folder is chosen', a.a.ok && a.a.r.folder === 'keo-backup', a.a);
    r = await call('identity.create', { label: 'Work', backup: 'folder' });
    const WORK_DID = r.r && r.r.did;
    check('(setup) the identity Work is made with its first copy in the folder', r.ok && r.r.backup && r.r.backup.saved === true, r);
    await call('session.signOut'); frame = await open();
    r = await call('identity.create', { label: 'Ada', backup: 'folder' });
    const ADA = r.r && r.r.did;
    check('(setup) the identity Ada is made with its first copy', r.ok && r.r.backup && r.r.backup.saved === true, r);
    // an identity with post-quantum keys is restored and signed in with two passkey prompts, a classical one with one
    const adaState = await call('pq.state');
    const PROMPTS = adaState.ok && adaState.r.hasKeys === true ? 2 : 1;
    console.log('NOTE Ada has post-quantum keys: ' + (PROMPTS === 2) + ' (a restore and a sign-in then ask the passkey ' + PROMPTS + ' times)');
    await sleep(1100);
    a = await ask('backup.now', {}, 'yes');
    check('(setup) Ada gets a second copy (Back up now)', a.a.ok, a.a);
    const adaOv = await call('backup.overview');           // Ada's own copy names, read while she is signed in (the file names carry random prefixes, so the sort order says nothing about whose they are)
    const adaNames = adaOv.ok ? adaOv.r.copies.map((c) => c.name) : [];
    check('(setup) the shell names Ada\'s two copies', adaNames.length === 2, adaOv);
    await putFile('keo-identity-ab12cd34-2026-12-01-100000.json', 'this is not a backup');
    await putFile('notes.txt', 'private notes');

    // ---- remove Ada from the device, as if the browser had lost its data ----
    a = await ask('identity.remove', { did: ADA }, 'yes');
    check('(setup) Ada is removed from this device (the shell\'s own question, a click)', a.a.ok && a.q && /Remove this identity/.test(a.q.title), a);
    frame = await open();
    r = await call('identity.list');
    check('Ada is gone from the list and Work is still there', r.ok && !r.r.some((x) => x.did === ADA) && r.r.some((x) => x.did === WORK_DID), r.r);

    // ---- find the backup ----
    let s0 = await signCount();
    a = await ask('restore.pick', { source: 'folder' }, 'no');
    check('restore.pick: the shell\'s question says it looks in a folder, reads files and changes nothing; a No shows no chooser and reads nothing', a.q && a.q.title === 'Look in a folder for a backup?' && a.q.yes === 'Choose folder …' && /Nothing is changed and no passkey is asked yet/.test(a.q.text) && !a.a.ok && a.a.e === 'Nothing was chosen: it was not confirmed.' && (await chosen()).dir === 0, { q: a.q, a: a.a });
    await sleep(10500);
    a = await ask('restore.pick', { source: 'folder' }, 'yes');
    const found = a.a.r;
    check('restore.pick: the chooser runs once and the answer names the folder, two identities (Ada and Work), Ada\'s with two copies newest first, Work\'s with one', a.a.ok && found.source === 'folder' && found.folder === 'keo-backup' && (await chosen()).dir === 1 && found.groups.length === 2 && found.groups.some((g) => g.label === 'Ada' && g.copies.length === 2) && found.groups.some((g) => g.label === 'Work' && g.copies.length === 1), a.a);
    const ada = found && found.groups.find((g) => g.label === 'Ada'), wk = found && found.groups.find((g) => g.label === 'Work');
    check('restore.pick: Ada\'s copies are newest first, each with its time, number of changes, size and name', ada && ada.copies[0].madeAt > ada.copies[1].madeAt && ada.copies.every((c) => /^c\d+$/.test(c.id) && c.events === 0 && c.bytes > 1000 && /^keo-identity-/.test(c.name)), ada);
    check('restore.pick: the garbage file named like ours is NAMED with the reader\'s sentence; the note is not mentioned', found.refused.length === 1 && found.refused[0].name === 'keo-identity-ab12cd34-2026-12-01-100000.json' && /not a keo identity backup|not readable/.test(found.refused[0].error), found.refused);
    const wire = wireOf(a.a.r);
    check('restore.pick: no DID, no file text and no key in anything the world is told', wire.indexOf(ADA) < 0 && wire.indexOf(WORK_DID) < 0 && !/wrappedAccountSecret|inception|credentialId|private notes/.test(wire));
    check('restore.pick: it asked no passkey and wrote no file', (await signCount()) === s0);

    // ---- preview ----
    r = await call('restore.preview', { id: ada.copies[0].id });
    check('restore.preview: the name, dates, number of changes, eight check words and the folder; nothing about a DID or an address', r.ok && r.r.label === 'Ada' && r.r.events === 0 && r.r.alreadyHere === false && r.r.problem === null && Array.isArray(r.r.words) && r.r.words.length === 8 && r.r.folder === 'keo-backup' && !('did' in r.r) && !('rpId' in r.r) && wireOf(r.r).indexOf(ADA) < 0, r);
    const words = r.ok && r.r.words;
    r = await call('restore.preview', { id: wk.copies[0].id });
    check('restore.preview: an identity that is already on this device says so', r.ok && r.r.alreadyHere === true && r.r.problem === 'This identity is already on this device.', r);
    s0 = await signCount();
    a = await ask('restore.run', { id: wk.copies[0].id }, 'yes');
    check('restore.run: an identity already here is refused in the shell\'s words and the passkey is NOT asked', !a.a.ok && /already on this device/.test(a.a.e) && (await signCount()) === s0, { a: a.a, d: (await signCount()) - s0 });

    // ---- restore Ada ----
    a = await ask('restore.run', { id: ada.copies[0].id }, 'no');
    check('restore.run: the question names the identity, the time of the backup and says how often the passkey is asked (twice with post-quantum keys); a No restores nothing and asks no passkey', a.q && /^Restore Ada on this webputer\?$/.test(a.q.title) && a.q.yes === 'Restore' && (PROMPTS === 2 ? /Your passkey is asked twice: once to unlock the identity and once to approve the new key for this webputer\./ : /Your passkey is asked once\./).test(a.q.text) && !a.a.ok && a.a.e === 'Not restored: it was not confirmed.' && (await signCount()) === s0 && !(await call('identity.list')).r.some((x) => x.did === ADA), { q: a.q, a: a.a });
    await sleep(10500);
    s0 = await signCount();
    a = await ask('restore.run', { id: ada.copies[0].id }, 'yes');
    const dPrompts = (await signCount()) - s0;
    check('restore.run: a Yes restores, and the answer is { label, events, folder, adopted } with no DID', a.a.ok && a.a.r.label === 'Ada' && a.a.r.events === 1 && a.a.r.folder === 'keo-backup' && wireOf(a.a.r).indexOf(ADA) < 0 && Object.keys(a.a.r).sort().join() === 'adopted,events,folder,label', a.a);
    check('restore.run: the passkey was used exactly ONCE, TWICE for an identity with post-quantum keys (the authenticator\'s sign counter went up by ' + dPrompts + ')', dPrompts === PROMPTS, [dPrompts, PROMPTS]);
    r = await call('identity.list');
    check('the identity is back under the SAME DID, with its name', r.ok && r.r.some((x) => x.did === ADA && x.label === 'Ada'), r.r);
    r = await call('session.current');
    check('restoring did not sign in', r.ok && r.r === null, r);
    check('a folder was already held, so it was not replaced: adopted is null', a.a.ok && a.a.r.adopted === null, a.a.r);
    r = await call('restore.preview', { id: ada.copies[0].id });
    check('what was read is let go after a restore', !r.ok && /no longer in front of keo/.test(r.e), r);
    s0 = await signCount();
    r = await call('identity.signIn', { did: ADA });
    check('the restored identity signs in (ONE more passkey prompt, TWO with post-quantum keys)', r.ok && (await signCount()) - s0 === PROMPTS, { r, d: (await signCount()) - s0 });
    r = await call('backup.notice');
    check('after sign-in the notice says a copy is owed (the log now holds this webputer\'s new key; the folder\'s copies do not)', r.ok && r.r.show === true && /no backup copy in keo-backup yet|changed after your last backup copy/.test(r.r.text), r);

    // ---- the folder is NOT held (the browser lost its storage): a restore from it keeps it ----
    a = await ask('identity.remove', { did: ADA }, 'yes');
    frame = await open();
    await page.evaluate(() => new Promise((res) => { const q = indexedDB.deleteDatabase('keo-backupdest'); q.onsuccess = q.onerror = q.onblocked = () => res(); }));
    r = await call('backup.state');
    check('(setup) the browser has forgotten the backup folder', r.ok && r.r.folder === null && r.r.lost === null, r);
    await sleep(10500);
    a = await ask('restore.pick', { source: 'folder' }, 'yes');
    const f2 = a.a.r, ada2 = f2 && f2.groups.find((g) => g.label === 'Ada');
    a = await ask('restore.run', { id: ada2.copies[0].id }, 'yes');
    check('restore from a folder when no backup folder is held: it is kept, and the answer names it', a.a.ok && a.a.r.adopted === 'keo-backup', a.a);
    r = await call('backup.state');
    check('backup.state now names the folder', r.ok && r.r.folder === 'keo-backup', r);
    r = await call('identity.signIn', { did: ADA });
    r = await call('backup.notice');
    check('after signing in, the notice says a copy is owed, in the shell\'s words (the log is longer than the newest copy it knew of)', r.ok && r.r.show === true && r.r.text === 'Your identity changed after your last backup copy.', r);
    r = await call('backup.overview');
    check('and the Backup tab reads `owed`, with the two copies that are in the folder', r.ok && r.r.kind === 'owed' && r.r.count === 2, r);

    // ---- one file ----
    a = await ask('identity.remove', { did: ADA }, 'yes');
    frame = await open();
    await sleep(10500);
    const names = await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); const d = await root.getDirectoryHandle('keo-backup'); const out = []; for await (const [n] of d.entries()) out.push(n); return out.sort(); });
    const adaFile = adaNames.slice().sort().pop();
    await page.evaluate((n) => { window.__chooser.filePick = n; }, 'notes.txt');
    a = await ask('restore.pick', { source: 'file' }, 'yes');
    check('a single file that is not a backup is refused in a sentence that names the file; the chooser ran once', !a.a.ok && /^notes\.txt: That file is not a keo identity backup/.test(a.a.e) && (await chosen()).file === 1 && a.q && a.q.title === 'Open a backup file?', { a: a.a, q: a.q });
    await page.evaluate((n) => { window.__chooser.filePick = n; }, adaFile);
    a = await ask('restore.pick', { source: 'file' }, 'yes');
    check('a single backup file: one group, one copy, the file\'s name, no folder', a.a.ok && a.a.r.source === 'file' && a.a.r.folder === null && a.a.r.file === adaFile && a.a.r.groups.length === 1 && a.a.r.groups[0].label === 'Ada' && a.a.r.groups[0].copies.length === 1, a.a);
    const fid = a.a.r && a.a.r.groups[0].copies[0].id;
    s0 = await signCount();
    a = await ask('restore.run', { id: fid }, 'yes');
    check('restoring from one file brings the identity back (one passkey prompt), and keeps no folder (adopted null, folder null)', a.a.ok && a.a.r.label === 'Ada' && a.a.r.folder === null && a.a.r.adopted === null && (await signCount()) - s0 === PROMPTS, { a: a.a, d: (await signCount()) - s0 });
    r = await call('identity.list');
    check('and it is in the list again under the same DID', r.ok && r.r.some((x) => x.did === ADA), r.r);
    check('no request left the package and no page error', outside.length === 0 && errors.length === 0, { outside, errors });
  } finally { await ctx.close(); }
  console.log((failed ? 'FAILED ' : 'ALL PASSED ') + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
