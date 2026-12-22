// A new backup copy when the identity's log grows, and Back up now, IN THE SHELL PAGE through the real bridge (shell/keo-backupdest.js afterChange / copyNow / status,
// keo-identity.js onLogGrew and eventCount, shell.js: the hook, the ops backup.notice and backup.now), in a real built package with virtual authenticators that have PRF.
// TWO browsers on two origins (the second package is built here under a throwaway key): A holds the identity and the chosen folder; B is the device that is linked to it, by
// the real functions of the link (enrollRequest, enrollGrant, enrollPreview, enrollComplete, enrollAccept) called in the pages. What is shown:
//   - a link that finishes on A writes a new copy at once, beside the first, with one more event and no passkey asked for it, and the notice says nothing;
//   - a link that finishes while the browser wants the OK again for the folder writes nothing, owes a copy, and the notice says so in words and says the OK is needed;
//     Back up now then puts its own question first (named, with the OK), writes the copy, and the notice goes;
//   - a link that finishes after the session ended (the function is called signed out) owes a copy with no stale error, and the notice, after signing in again, says so;
//   - a rename writes nothing and owes nothing; Back up now with nothing owed writes a copy anyway; a "no" writes nothing;
//   - what the world is given: sentences, a folder name, no DID, no handle, no path; the ops refuse when nobody is signed in or no folder is chosen;
//   - no copy is ever deleted or overwritten, and every file in the folder is a backup the strict reader accepts, in order of length.
// The folder chooser is a STAND-IN (an OPFS directory handle given by the page) and the browser's "needs the OK again" is made by replacing queryPermission and
// requestPermission on the handle's class. NOT shown: a real chooser, a real disk, a restart of the browser, a real authenticator, the notice drawn (the kernel's test).
// Usage: [KEO_HEADLESS=1] node keo-backupchange-wire-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
const fs = require('fs');
const path = require('path');
const { REPO, EXT: EXT_AS_BUILT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, buildSecond, classicalCopy } = require('./two-origins.js');
// Side A is a copy with the post-quantum switch OFF: this test is about the copies a CLASSICAL identity writes when it is linked (the post-quantum link is keo-pqlink-wire-test.js).
// Side B is built as shipped (switch on); it only takes the link.
const CLASSIC = classicalCopy(EXT_AS_BUILT, WORK), EXT = CLASSIC.dir;
const bkNode = require(path.join(REPO, 'shell', 'keo-backup.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const callIn = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

async function launch(dir, profile, chooser) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  if (chooser) await ctx.addInitScript(() => {
    window.__chooser = { calls: 0 };
    window.showDirectoryPicker = async () => { window.__chooser.calls++; const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('keo-backup', { create: true }); };
  });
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
  return { ctx, page, signCount, errors, outside };
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const second = buildSecond(REPO, WORK), EXT_B = second.dir, ID_A = idOfPackage(EXT), ID_B = second.id;
  const same = (f) => fs.existsSync(path.join(EXT, f)) && (f === 'keo-identity.js' ? fs.readFileSync(path.join(EXT, f), 'utf8') === CLASSIC.asBuilt(fs.readFileSync(path.join(REPO, 'shell', f), 'utf8')) : fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  check('the package holds keo-backupdest.js, keo-identity.js and shell.js byte for byte as the repository\'s (so what is tested is the working tree)', ['keo-backupdest.js', 'keo-identity.js', 'shell.js'].every(same));
  check('the two packages are two different origins', ID_A !== ID_B);
  const A = await launch(EXT, 'profile-bc-a', true), B = await launch(EXT_B, 'profile-bc-b', false);
  try {
    await A.page.goto(`chrome-extension://${ID_A}/start.html#guest`);
    await B.page.goto(`chrome-extension://${ID_B}/start.html#guest`);
    let frame = null;
    for (let i = 0; i < 100 && !frame; i++) { await sleep(300); frame = A.page.frames().find((f) => /world\.html$/.test(f.url())); if (frame) { try { if (!(await frame.evaluate(() => !!(window.keo && window.keo.call)))) frame = null; } catch (e) { frame = null; } } }
    for (let i = 0; i < 100 && !(await A.page.evaluate(() => !!(window.keoBackupDest && window.keoIdentity)).catch(() => false)); i++) await sleep(200);
    await sleep(2000);
    check('A has the shell page and a world with a bridge', !!frame);
    const call = (op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const question = () => A.page.evaluate(() => { const r = document.getElementById('keo-confirm'); return r && !r.hidden ? { title: r.querySelector('.title').textContent, text: r.querySelector('.text').textContent, yes: r.querySelector('.yes').textContent, no: r.querySelector('.no').textContent } : null; });
    async function ask(op, args, answer) {            // the op is called from the world; the shell's question is answered by a REAL click
      const p = call(op, args);
      let q = null; for (let i = 0; i < 60 && !(q = await question()); i++) await sleep(100);
      if (q) await A.page.locator('#keo-confirm button.' + (answer === 'yes' ? 'yes' : 'no')).click();
      return { q, a: await p };
    }
    const files = () => A.page.evaluate(async () => { const root = await navigator.storage.getDirectory(); let d; try { d = await root.getDirectoryHandle('keo-backup'); } catch (e) { return null; } const out = []; for await (const [name, h] of d.entries()) out.push({ name, text: await (await h.getFile()).text() }); return out.sort((a, b) => a.name < b.name ? -1 : 1); });
    const waitFiles = async (n) => { let f = null; for (let i = 0; i < 60; i++) { f = await files(); if (f && f.length >= n) return f; await sleep(250); } return f; };
    const findFrame = async () => { let fr = null; for (let i = 0; i < 100 && !fr; i++) { await sleep(300); fr = A.page.frames().find((x) => /world\.html$/.test(x.url())); if (fr) { try { if (!(await fr.evaluate(() => !!(window.keo && window.keo.call)))) fr = null; } catch (e) { fr = null; } } } return fr; };
    // a sign-out makes the shell reload its page on its own: wait for that, then find the world again
    const reloaded = async () => { await sleep(3500); for (let i = 0; i < 100 && !(await A.page.evaluate(() => !!(window.keoBackupDest && window.keoIdentity)).catch(() => false)); i++) await sleep(200); frame = await findFrame(); await sleep(1500); };
    const notice = () => call('backup.notice');
    // the browser's "needs the OK again": the handle's permission reads as `prompt` until the page is asked for it, and then reads as granted
    const needOk = (on) => A.page.evaluate((on) => {
      const P = FileSystemHandle.prototype;
      if (!window.__realQ) { window.__realQ = P.queryPermission; window.__realR = P.requestPermission; window.__asked = 0; }
      if (!on) { P.queryPermission = window.__realQ; P.requestPermission = window.__realR; return; }
      window.__perm = 'prompt';
      P.queryPermission = async () => window.__perm;
      P.requestPermission = async () => { window.__asked++; window.__perm = 'granted'; return 'granted'; };
    }, on);
    const askedForOk = () => A.page.evaluate(() => window.__asked || 0);

    // ---- nobody signed in; no folder ----
    let r = await call('backup.notice');
    check('backup.notice with nobody signed in: { show: false } and nothing else of interest', r.ok && r.r.show === false && r.r.text === null && r.r.folder === null, r);
    r = await call('backup.now');
    check('backup.now with nobody signed in is refused in words, with no question', !r.ok && r.e === 'Sign in first.' && (await question()) === null, r);

    // ---- the identity, with the folder ----
    let a = await ask('backup.pick', {}, 'yes');
    check('the folder is chosen (the shell\'s question, a real click)', a.a.ok && a.a.r.folder === 'keo-backup', a.a);
    const made = await call('identity.create', { label: 'Linker', backup: 'folder' });
    const DID = made.ok ? made.r.did : null;
    check('the identity is made and its first copy saved', made.ok && made.r.backup && made.r.backup.saved === true, made);
    let f = await files();
    check('the folder holds one copy, with no events after the inception', f && f.length === 1, f && f.map((x) => x.name));
    const first = f && f[0];
    r = await notice();
    check('backup.notice after the first copy: nothing is owed', r.ok && r.r.show === false && r.r.text === null && r.r.needsOk === false && r.r.folder === 'keo-backup', r);
    check('the notice answer has exactly { show, text, needsOk, folder } and no DID or handle', r.ok && Object.keys(r.r).sort().join() === 'folder,needsOk,show,text' && !/did:keo|handle/i.test(JSON.stringify(r.r)), r);

    // ---- a rename owes nothing and writes nothing ----
    r = await call('identity.rename', { did: DID, label: 'Linker renamed' });
    await sleep(800);
    f = await files(); const rn = await notice();
    check('a rename writes no copy and owes none (the owner\'s choice: the log did not grow)', r.ok && f.length === 1 && rn.ok && rn.r.show === false, { n: f.length, rn });

    // ---- link 1: the folder is writable: a copy at once ----
    const linkOnce = async (label, between) => {
      const R = await callIn(B.page, (l) => window.keoIdentity.enrollRequest({ label: l }), label);
      if (!R.ok) return { stage: 'request', R };
      const G = await callIn(A.page, (x) => window.keoIdentity.enrollGrant(x), { did: DID, request: R.r.request, confirm: R.r.words.join(' ') });
      if (!G.ok) return { stage: 'grant', G };
      const P = await callIn(B.page, (g) => window.keoIdentity.enrollPreview(g), G.r);
      const D = await callIn(B.page, (x) => window.keoIdentity.enrollComplete(x), { grant: G.r, confirm: P.r.words.join(' ') });
      if (!D.ok) return { stage: 'complete', D };
      if (between) await between();
      const before = await A.signCount();
      const acc = await callIn(A.page, (x) => window.keoIdentity.enrollAccept(x), { did: DID, events: D.r.done.events });
      return { stage: 'accept', acc, events: D.r.done.events, signsDuringAccept: (await A.signCount()) - before };
    };
    const removeOnB = () => callIn(B.page, (d) => window.keoIdentity.remove({ did: d }), DID);
    const keepB = async () => { await callIn(B.page, () => window.keoIdentity.signOut()); await removeOnB(); };

    let L = await linkOnce('first link');
    check('link 1: the new device is linked and A takes the finished log', L.stage === 'accept' && L.acc.ok && L.acc.r.authorityKeys === 2, L);
    f = await waitFiles(2);
    check('link 1: a second copy is written at once, beside the first (two files)', f && f.length === 2, f && f.map((x) => x.name));
    const p2 = f && f.length === 2 ? await bkNode.parse(f.filter((x) => x.name !== (first && first.name))[0].text).then((x) => x, (e) => ({ err: e.message })) : {};
    check('link 1: the new copy is a backup the strict reader accepts, for this identity, with ONE event after the inception (the linked device)', p2.backup && p2.backup.did === DID && p2.backup.events.length === 1, p2.err || p2.backup && p2.backup.events.length);
    check('link 1: the first copy is as it was (nothing overwritten, nothing deleted)', f && first && f.some((x) => x.name === first.name && x.text === first.text));
    check('link 1: writing the copy asked the authenticator nothing (the passkey was not used for it)', L.signsDuringAccept === 0, L.signsDuringAccept);
    r = await notice();
    check('link 1: the notice has nothing to say', r.ok && r.r.show === false, r);

    // the same finished log taken again (a code kept from before): nothing new, so no copy
    const again = await callIn(A.page, (x) => window.keoIdentity.enrollAccept(x), { did: DID, events: L.events });
    await sleep(1200);
    f = await files();
    check('taking the same log again changes nothing and writes no copy (still two files)', again.ok && f.length === 2, { again, n: f && f.length });
    const ra = await notice();
    check('...and the notice stays quiet', ra.ok && ra.r.show === false, ra);

    // ---- link 2: the browser wants the OK again for the folder ----
    await keepB();
    await needOk(true);
    L = await linkOnce('second link');
    check('link 2: the log grew on A', L.stage === 'accept' && L.acc.ok && L.acc.r.authorityKeys === 3, L);
    await sleep(1200);
    f = await files();
    check('link 2: with the folder needing the OK again NO copy was written (still two files)', f && f.length === 2, f && f.map((x) => x.name));
    check('link 2: the browser was not asked for the OK in the background (it needs a click)', (await askedForOk()) === 0);
    r = await notice();
    check('link 2: the notice is shown, says what happened and that the OK is needed, and names the folder', r.ok && r.r.show === true && r.r.needsOk === true && r.r.folder === 'keo-backup' && r.r.text === 'A device was linked after your last backup copy. keo needs your OK to write to keo-backup again.', r);
    const st = await call('backup.state');
    check('link 2: backup.state still says only { folder, lost }', st.ok && JSON.stringify(st.r) === '{"folder":null,"lost":"keo-backup"}', st);
    a = await ask('backup.now', {}, 'no');
    check('Back up now: the shell\'s own question comes first, names the folder and says the browser will ask for the OK', a.q && a.q.title === 'Save a backup copy now?' && /folder keo-backup/.test(a.q.text) && /ask for your OK to write there again/.test(a.q.text) && /Old copies are never deleted/.test(a.q.text), a.q);
    f = await files();
    check('Back up now: a "no" is a sentence, writes nothing, and asks the browser for nothing', !a.a.ok && a.a.e === 'No copy was made: it was not confirmed.' && f.length === 2 && (await askedForOk()) === 0, a.a);
    r = await notice();
    check('Back up now: after a "no" the notice is still there', r.ok && r.r.show === true, r);
    await sleep(10500);
    a = await ask('backup.now', {}, 'yes');
    f = await files();
    check('Back up now: a "yes" asks the browser for the OK once, writes a third copy and says where (folder, name, how many events)', a.a.ok && a.a.r.folder === 'keo-backup' && typeof a.a.r.name === 'string' && a.a.r.events === 2 && f.length === 3 && (await askedForOk()) === 1, { a: a.a, n: f && f.length, asked: await askedForOk() });
    const p3 = f.length === 3 ? await bkNode.parse(f.filter((x) => x.name === a.a.r.name)[0].text).then((x) => x, (e) => ({ err: e.message })) : {};
    check('Back up now: the copy holds both linked devices (two events) and is accepted by the strict reader', p3.backup && p3.backup.did === DID && p3.backup.events.length === 2, p3.err || p3.backup && p3.backup.events.length);
    r = await notice();
    check('Back up now: the notice is gone', r.ok && r.r.show === false && r.r.needsOk === false, r);
    await needOk(false);

    // ---- Back up now with nothing owed writes a copy anyway; the shell's own refusals ----
    await sleep(10500);
    a = await ask('backup.now', {}, 'yes');
    f = await files();
    check('Back up now with nothing owed still writes a copy (the person asked) and the question does not mention the OK', a.a.ok && f.length === 4 && !/ask for your OK/.test(a.q.text), { a: a.a, n: f && f.length, q: a.q });
    const names = f.map((x) => x.name);
    check('every copy in the folder has its own name (nothing overwritten) and none was deleted', new Set(names).size === names.length && f.some((x) => x.name === first.name && x.text === first.text), names);

    // ---- link 3: the session has ended when the log grows ----
    await keepB();
    const L3 = await linkOnce('third link', async () => { await A.page.evaluate(() => window.keoIdentity.signOut()); await reloaded(); });
    check('link 3: the log grew on A while nobody was signed in (the function does not need the session)', L3.stage === 'accept' && L3.acc.ok && L3.acc.r.authorityKeys === 4, L3);
    await sleep(1500);
    f = await files();
    check('link 3: no copy could be written (still four files)', f && f.length === 4, f && f.map((x) => x.name));
    r = await call('backup.notice');
    check('link 3: nobody is signed in so the world is told nothing', r.ok && r.r.show === false, r);
    // sign in on A again, with the passkey
    const si = await callIn(A.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('link 3: A signs in again', si.ok, si);
    r = await notice();
    check('link 3: after signing in the notice says a copy is owed, in the reason alone (no stale "Sign in" sentence), and needs no OK', r.ok && r.r.show === true && r.r.needsOk === false && r.r.text === 'A device was linked after your last backup copy.', r);
    await sleep(10500);
    a = await ask('backup.now', {}, 'yes');
    f = await files();
    const p5 = f && f.length === 5 ? await bkNode.parse(f.filter((x) => x.name === a.a.r.name)[0].text).then((x) => x, (e) => ({ err: e.message })) : {};
    check('link 3: Back up now writes the owed copy, which holds three linked devices', a.a.ok && f.length === 5 && p5.backup && p5.backup.events.length === 3, { a: a.a, err: p5.err });
    r = await notice();
    check('link 3: and the notice is gone', r.ok && r.r.show === false, r);

    // ---- no folder: nothing is owed, Back up now is refused ----
    await A.page.evaluate(() => new Promise((res) => { const q = indexedDB.deleteDatabase('keo-backupdest'); q.onsuccess = q.onerror = q.onblocked = () => res(); }));
    await A.page.reload(); await sleep(3000);
    frame = await findFrame();
    const cur = await call('session.current');
    if (!cur.ok || !cur.r) await callIn(A.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    r = await notice();
    check('with no folder chosen nothing is owed: the notice is not shown', r.ok && r.r.show === false && r.r.folder === null, r);
    r = await call('backup.now');
    check('with no folder chosen Back up now is refused in words, with no question', !r.ok && r.e === 'No backup folder is chosen.' && (await question()) === null, r);

    // ---- what the pages did ----
    check('no request outside the package (A)', A.outside.length === 0, A.outside.slice(0, 5));
    check('no request outside the package (B)', B.outside.length === 0, B.outside.slice(0, 5));
    check('no page error (A, B)', A.errors.length === 0 && B.errors.length === 0, A.errors.concat(B.errors).slice(0, 5));
  } finally { await A.ctx.close(); await B.ctx.close(); }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (headless ? ' (HEADLESS)' : ' (headed)'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH ' + (e && e.stack || e)); process.exit(2); });
