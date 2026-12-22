// The identity backup file IN THE SHELL PAGE (shell/keo-backup.js, keo-identity.js exportBackup / backupPreview / importBackup), in a real built package,
// with a real IndexedDB and a virtual authenticator that has PRF: an identity is made, its file is written, the record is removed, and the file puts it back.
// The pure reader has its own no-browser test (keo-backup-test.js); this one is about what only a browser shows: that the file is in the package and loaded
// in the right order, that the device key really is non-extractable (the reason the file does not hold it), that a restore asks the passkey ONCE (counted by the
// authenticator's own sign counter), that the restored identity is the SAME one (same DID, a log that verifies with one more event, a new device key, and the
// account secret is the same: something sealed under the old session's key opens under the new), that signing in works afterwards, and that every refusal
// leaves nothing written.
// Usage: [KEO_HEADLESS=1] node keo-backup-wire-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1)
// NOT shown: a real authenticator (a passkey on a phone, its prompt wording, a second prompt appearing), another browser, the desktop app, a file chosen through
// a dialog (nothing in the shell asks for one yet: the file is passed as text), a browser that dropped its storage, a restore onto an origin other than the
// one the identity was made on (refused here, not restored), anything a person can see (nothing is drawn yet).
const fs = require('fs');
const path = require('path');
const { REPO, EXT: EXT_AS_BUILT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, classicalCopy } = require('./two-origins.js');
// This test is about the file of a CLASSICAL identity (version 1, thirteen members, one passkey prompt per restore): the package is a copy with the post-quantum switch off.
// The post-quantum file (version 2) and its restore are tested by keo-pqlink-wire-test.js; the shipped build has the switch on.
const CLASSIC = classicalCopy(EXT_AS_BUILT, WORK), EXT = CLASSIC.dir;
const fx = require('./backup-fixtures.js');
const kdNode = require(path.join(REPO, 'shell', 'keo-did.js'));
const bkNode = require(path.join(REPO, 'shell', 'keo-backup.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT), ORIGIN = 'chrome-extension://' + ID;

  // ---- the package ------------------------------------------------------------------------------------------------------------------
  const inPkg = path.join(EXT, 'keo-backup.js');
  check('the package holds keo-backup.js, byte for byte the repository\'s shell/keo-backup.js', fs.existsSync(inPkg) && fs.readFileSync(inPkg).equals(fs.readFileSync(path.join(REPO, 'shell', 'keo-backup.js'))));
  check('the package\'s keo-identity.js is the repository\'s (so what is tested is the working tree)', fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8') === CLASSIC.asBuilt(fs.readFileSync(path.join(REPO, 'shell', 'keo-identity.js'), 'utf8')));
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads it after keo-did.js and before keo-identity.js', at('keo-backup.js') > at('keo-did.js') && at('keo-did.js') > 0 && at('keo-backup.js') < at('keo-identity.js'));
  const shellJs = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
  // The shell calls exportBackup itself in one helper, for the copies it writes to the chosen folder (when an identity is made, when its log grows, on Back up now: see keo-backupdest-wire-test.js and keo-backupchange-wire-test.js). That is the only mention.
  // What must still be true is that the world cannot ask for the FILE or put one back: no op is named for it, and nothing reads or restores one.
  const opNames = Array.from(shellJs.matchAll(/^    '([a-zA-Z.]+)': function/gm)).map((m) => m[1]);
  // UPDATE 2026-12-17: the Backup tab and the restore window brought ops of their own (listed below). None of them takes a file's text from the world or gives it one: what each
  // returns is tested in keo-backuptab-wire-test.js and keo-restore-wire-test.js (no text, no DID, no key). This check is only about which ops exist, by their names.
  const ALLOWED = ['backup.state', 'backup.pick', 'backup.notice', 'backup.now', 'backup.overview', 'backup.allow', 'backup.download', 'backup.file', 'restore.pick', 'restore.preview', 'restore.run', 'restore.forget'];
  check('the only bridge ops about backups and restoring are the twelve named here (the folder, the notice, Back up now, the Backup tab\'s four, the restore window\'s four), and the shell does not call the identity module\'s restore functions by name from an op',
    opNames.length > 20 && opNames.filter((n) => /backup|restore/i.test(n)).sort().join() === ALLOWED.slice().sort().join() && !/importBackup|backupPreview|keoBackup\b/.test(shellJs), opNames.filter((n) => /backup|restore/i.test(n)));
  check('the shell calls exportBackup in exactly one place, a helper (exportCopy) used for the copies keoBackupDest writes: when an identity is made, when its log grows, on Back up now', (shellJs.match(/exportBackup/g) || []).length === 1 && /function exportCopy\(x\) \{ return window\.keoIdentity\.exportBackup\(x\); \}/.test(shellJs) && /afterCreate\(out\.did, mode, exportCopy\)/.test(shellJs) && /copyNow\(s\.did, exportCopy, true\)/.test(shellJs) && /afterChange\(did, why, exporter\)/.test(shellJs));

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-bkw'), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [], outside = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    page.on('request', (r) => { const u = r.url(); if (!/^(chrome-extension|data|blob):/.test(u)) outside.push(u.slice(0, 120)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.reduce((a, c) => a + c.signCount, 0);
    const credCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length;
    await page.goto(`chrome-extension://${ID}/start.html#guest`);
    for (let i = 0; i < 100; i++) { if (await page.evaluate(() => !!(window.keoIdentity && window.keoBackup && window.keoDid && window.keoFingerprint)).catch(() => false)) break; await sleep(200); }
    check('the shell page has keoIdentity, keoBackup, keoDid and keoFingerprint', await page.evaluate(() => !!(window.keoIdentity && window.keoBackup && window.keoDid && window.keoFingerprint)));
    check('the extension id is the pinned one', ID === 'keoapnoighmdpncpbfffhcdgdjgjmpdn', ID);

    // helpers that run in the shell page; they read the store with the test's own handle and return plain facts, never a key
    await page.evaluate(() => {
      const kd = window.keoDid;
      const open = () => new Promise((res, rej) => { const q = indexedDB.open('keo-identities'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      window.__t = {
        facts: async (did) => {
          const db = await open();
          const rec = await new Promise((res, rej) => { const r = db.transaction('identities').objectStore('identities').get(did); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
          db.close();
          if (!rec) return null;
          const log = { inception: rec.inception, sigs: rec.sigs, events: rec.events || [] }, v = await kd.verifyLog(log, did);
          return { deviceJwk: rec.deviceKey.publicJwk, devPrivExtractable: rec.deviceKey.privateKey.extractable, devPrivType: rec.deviceKey.privateKey.type,
            devPubMatches: JSON.stringify({ x: rec.deviceKey.publicJwk.x, y: rec.deviceKey.publicJwk.y }) === JSON.stringify(await crypto.subtle.exportKey('jwk', rec.deviceKey.publicKey).then((j) => ({ x: j.x, y: j.y }))),
            discType: rec.discoveryKey ? rec.discoveryKey.type : null, discAlg: rec.discoveryKey ? rec.discoveryKey.algorithm.name : null, discExtractable: rec.discoveryKey ? rec.discoveryKey.extractable : null,
            events: log.events.length, eventTypes: log.events.map((e) => e.event.type), verifies: v.ok, verifyError: v.error, devices: v.ok ? v.state.devices.map((d) => d.jwk) : null,
            label: rec.label, createdAt: rec.createdAt, rpId: rec.rpId, credentialId: rec.credentialId, wrapped: rec.wrappedAccountSecret, check: rec.check, keys: Object.keys(rec).sort() };
        },
        // the PRF output for the identity's passkey, asked by the TEST page itself (the same origin, the same salt), to wrap a different secret under it
        otherSecret: async (credentialId) => {
          const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: kd.unb64u(credentialId) }],
            userVerification: 'required', extensions: { prf: { eval: { first: new TextEncoder().encode('keo-unlock-v1') } } } } });
          const prf = new Uint8Array(a.getClientExtensionResults().prf.results.first);
          const secret = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
          const kek = await crypto.subtle.importKey('raw', prf, 'AES-KW', false, ['wrapKey']);
          return { wrapped: kd.b64u(new Uint8Array(await crypto.subtle.wrapKey('raw', secret, kek, 'AES-KW'))),
            check: kd.b64u(new Uint8Array(await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode('keo/check')))) };
        }
      };
    });
    const call = (name, args) => Promise.race([
      page.evaluate(async ([n, a]) => { try { return { ok: true, r: await window.keoIdentity[n](a) }; } catch (e) { return { ok: false, e: String(e && e.message), name: e && e.name }; } }, [name, args]),
      sleep(45000).then(() => ({ ok: false, e: 'TIMEOUT after 45 s' }))]);
    const facts = (did) => page.evaluate((d) => window.__t.facts(d), did);
    const listLen = async () => (await call('list')).r.length;

    // ---- an identity, made the way a person makes one --------------------------------------------------------------------------------
    const made = await call('create', { label: 'Alice laptop' });
    check('create: an identity is made and signed in (virtual passkey)', made.ok && made.r.did && made.r.session && made.r.session.did === made.r.did, made);
    const DID = made.r && made.r.did, A0 = DID ? await facts(DID) : null;
    check('the device key is created NON-extractable, which is why the file cannot hold it', A0 && A0.devPrivExtractable === false && A0.devPrivType === 'private', A0);
    check('the discovery key is kept non-extractable too (the file does not hold it either; it is made again from the secret)', A0 && A0.discExtractable === false && A0.discAlg === 'Ed25519');
    check('a new identity\'s log has no events', A0 && A0.events === 0 && A0.devices.length === 1);
    // something sealed under this session's world key: after the restore it must open under the NEW session's key, which shows the same account secret came back
    const sealed = await page.evaluate(async () => {
      const k = window.keoIdentity.sessionWorldKey(); const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, new TextEncoder().encode('sealed before the backup'));
      window.__sealed = { iv, ct: new Uint8Array(ct) }; return { did: k.did, len: ct.byteLength };
    });
    check('a test value is sealed under the signed-in session\'s key', sealed.did === DID && sealed.len > 0);

    // ---- the file ---------------------------------------------------------------------------------------------------------------------
    const signedOut = await call('exportBackup', { did: 'did:keo:nobody' });
    check('export: refused for an identity that is not the one signed in', !signedOut.ok && /Sign in as this identity first/.test(signedOut.e), signedOut);
    // a file this version would not take back is never handed out: the writer is made to produce one (another version number) and export must refuse it
    await page.evaluate(() => { window.__realToText = window.keoBackup.toText; window.keoBackup.toText = (o) => window.__realToText(Object.assign({}, o, { v: 3 })); });
    const exBad = await call('exportBackup', { did: DID });
    await page.evaluate(() => { window.keoBackup.toText = window.__realToText; });
    check('export: a file the reader itself would refuse is not handed out', !exBad.ok && /another version/.test(exBad.e), exBad);
    const sc0 = await signCount();
    const ex = await call('exportBackup', { did: DID });
    check('export: gives a file', ex.ok && typeof ex.r.text === 'string' && ex.r.did === DID && ex.r.label === 'Alice laptop' && ex.r.events === 0, ex);
    check('export: asks no passkey (the sign counter did not move)', (await signCount()) === sc0);
    const text = ex.r && ex.r.text;
    const fileObj = text ? JSON.parse(text) : {};
    check('the file has exactly the thirteen members, in order', JSON.stringify(Object.keys(fileObj)) === JSON.stringify(bkNode.MEMBERS), Object.keys(fileObj));
    check('the file name is keo-identity-<8>-<day>-<hhmmss>.json and has no label', /^keo-identity-[a-z0-9]{8}-\d{4}-\d{2}-\d{2}-\d{6}\.json$/.test(ex.r.name) && ex.r.name.indexOf('Alice') < 0, ex.r.name);
    check('the file holds no private member of a key, no device key and no discovery key', !/"d":|deviceKey|discoveryKey|privateKey/.test(text), text.slice(0, 120));
    check('the wrapped secret is 40 bytes and the check value 32', kdNode.unb64u(fileObj.wrappedAccountSecret).length === 40 && kdNode.unb64u(fileObj.check).length === 32);
    check('the file names this origin as the passkey\'s address', fileObj.rpId === ORIGIN, fileObj.rpId);
    const nodeRead = await bkNode.parse(text).then((r) => r, (e) => ({ error: e.message }));
    check('the same file, read by the same code run in Node (a second run of the reader, not an independent one), is accepted and names the same DID', nodeRead.did === DID, nodeRead);
    const fromRecord = await page.evaluate(async () => { try { return await window.keoBackup.parse(JSON.stringify({})); } catch (e) { return e.message; } });
    check('the reader in the page refuses an empty object in words', /not a keo identity backup/.test(fromRecord), fromRecord);

    // ---- the record is lost -----------------------------------------------------------------------------------------------------------
    await call('signOut');
    const removed = await call('remove', { did: DID });
    check('the record is removed from this device', removed.ok && (await listLen()) === 0 && (await facts(DID)) === null);
    check('the passkey itself stays in the authenticator (a page cannot delete one)', (await credCount()) === 1);
    const prev = await call('backupPreview', { text });
    check('preview: says what the file is, with no prompt', prev.ok && prev.r.did === DID && prev.r.label === 'Alice laptop' && prev.r.events === 0 && prev.r.alreadyHere === false && prev.r.problem === null && prev.r.hereRpId === ORIGIN, prev);
    check('preview: gives the eight words of the identity (to compare with another device)', prev.ok && prev.r.words && (Array.isArray(prev.r.words) ? prev.r.words.length === 8 : String(prev.r.words).trim().split(/\s+/).length === 8), prev.ok && prev.r.words);
    const otherFile = bkNode.toText(bkNode.fromRecord(await fx.makeIdentity({ rpId: 'chrome-extension://elsewhere' }), '2026-12-16T09:30:00.000Z'));
    const prevOther = await call('backupPreview', { text: otherFile });
    check('preview: a backup made at another address says so in its `problem`, and gives that address', prevOther.ok && /another address/.test(prevOther.r.problem || '') && prevOther.r.rpId === 'chrome-extension://elsewhere' && prevOther.r.hereRpId === ORIGIN, prevOther);
    check('preview asked no passkey', (await signCount()) === sc0);

    // ---- the restore: two at once, one passkey prompt ----------------------------------------------------------------------------------
    const both = await page.evaluate(async (t) => {
      const one = window.keoIdentity.importBackup({ text: t }), two = window.keoIdentity.importBackup({ text: t });
      const settle = (p) => p.then((r) => ({ ok: true, r: { did: r.did, restored: r.restored, events: r.events, deviceId: r.deviceId } }), (e) => ({ ok: false, e: e.message }));
      return Promise.all([settle(one), settle(two)]);
    }, text);
    check('restore: of two requests at the same moment exactly one runs and the other is refused in words', both[0].ok && !both[1].ok && /already being restored/.test(both[1].e), both);
    const R = both[0].ok ? both[0].r : {};
    check('restore: the answer says restored, the same DID, and a log of one event (the new device\'s)', R.restored === true && R.did === DID && R.events === 1, R);
    check('restore: ONE passkey prompt in all (the sign counter moved by exactly one)', (await signCount()) === sc0 + 1, [sc0, await signCount()]);
    const A1 = await facts(DID);
    check('restore: the record is back and the log verifies against the DID, with one more event, an add-device', A1 && A1.verifies && A1.events === 1 && A1.eventTypes[0] === 'add-device', A1);
    check('restore: a NEW device key, non-extractable, whose public half is the one the log lists', A1 && A1.devPrivExtractable === false && A1.devPubMatches && A1.deviceJwk.x !== A0.deviceJwk.x && A1.devices.some((j) => j.x === A1.deviceJwk.x && j.y === A1.deviceJwk.y), A1);
    check('restore: the old device key is still listed in the log (not removed), so two devices', A1 && A1.devices.length === 2 && A1.devices.some((j) => j.x === A0.deviceJwk.x));
    check('restore: the discovery key is back, non-extractable', A1 && A1.discType === 'private' && A1.discAlg === 'Ed25519' && A1.discExtractable === false);
    check('restore: label, creation date, rpId, credential id, wrapped secret and check value are the file\'s', A1 && A1.label === 'Alice laptop' && A1.createdAt === A0.createdAt && A1.rpId === A0.rpId && A1.credentialId === A0.credentialId && A1.wrapped === A0.wrapped && A1.check === A0.check);
    // a created record has no `events` member until an event is appended (linking a device and publishing a mail key append one the same way), so the restored one has exactly that and nothing else
    check('restore: the record has the members a created one has, plus the events list a log with an event needs, and nothing else', A1 && JSON.stringify(A1.keys) === JSON.stringify(A0.keys.concat(['events']).sort()), [A0 && A0.keys, A1 && A1.keys]);
    check('restore: no session was started (a sign-in is its own prompt)', (await call('current')).r === null);

    // ---- signing in as the restored identity -------------------------------------------------------------------------------------------
    const sc1 = await signCount();
    const si = await call('signIn', { did: DID });
    check('sign in: works with the same passkey, one prompt', si.ok && si.r.session && si.r.session.did === DID && (await signCount()) === sc1 + 1, si);
    check('sign in: the session\'s certificate names the NEW device key', si.ok && si.r.session.cert.devicePubKeyJwk.x === A1.deviceJwk.x && si.r.session.cert.devicePubKeyJwk.y === A1.deviceJwk.y);
    const opened = await page.evaluate(async () => {
      const k = window.keoIdentity.sessionWorldKey();
      try { const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: window.__sealed.iv }, k.key, window.__sealed.ct); return new TextDecoder().decode(pt); } catch (e) { return 'FAILED ' + e.name; }
    });
    check('the account secret is the SAME: what was sealed before opens under the restored identity\'s session key', opened === 'sealed before the backup', opened);
    const signed = await page.evaluate(async ([did, jwk]) => {
      const msg = crypto.getRandomValues(new Uint8Array(24)), sig = window.keoDid.unb64u(await window.keoIdentity.signWithDevice(msg, did));
      const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, msg);
    }, [DID, { kty: 'EC', crv: 'P-256', x: A1.deviceJwk.x, y: A1.deviceJwk.y }]);
    check('the new device key signs, and the signature verifies against the key the log lists', signed === true);

    // ---- refused: the identity is already here -------------------------------------------------------------------------------------------
    const sc2 = await signCount();
    const dup = await call('importBackup', { text });
    check('import over an identity that is here: refused in words, no prompt, nothing changed', !dup.ok && /already on this device/.test(dup.e) && (await signCount()) === sc2 && (await facts(DID)).events === 1, dup);
    const prev2 = await call('backupPreview', { text });
    check('preview says it is already here, with the reason', prev2.ok && prev2.r.alreadyHere === true && /already on this device/.test(prev2.r.problem || ''), prev2);
    // the backup taken NOW holds the longer log, and a second restore of THAT one works (a backup of a restored identity)
    const ex2 = await call('exportBackup', { did: DID });
    check('a new export of the restored identity holds the longer log (one event)', ex2.ok && ex2.r.events === 1 && ex2.r.text !== text, ex2.ok && ex2.r.events);
    const text2 = ex2.r && ex2.r.text;

    // ---- refused before any prompt, then after one: nothing is ever written -------------------------------------------------------------
    await call('signOut'); await call('remove', { did: DID });
    check('the record is gone again', (await listLen()) === 0);
    const refuse = async (name, t, words, expectPrompts) => {
      const before = await signCount(), r = await call('importBackup', { text: t });
      const after = await signCount();
      check(name + ': refused in words', !r.ok && (!words || words.test(r.e)), r);
      check(name + ': ' + (expectPrompts ? expectPrompts + ' passkey prompt(s)' : 'no passkey prompt'), after - before === (expectPrompts || 0), [before, after]);
      check(name + ': nothing written (no identity on the device)', (await listLen()) === 0 && (await facts(DID)) === null);
      return r;
    };
    await refuse('a file that is not a backup', 'hello', /not a keo identity backup|not readable/);
    await refuse('a file with an extra member', JSON.stringify(Object.assign(JSON.parse(text), { deviceKey: 'x' })), /does not know/);
    const other = await fx.makeIdentity({ rpId: 'chrome-extension://elsewhere' });
    await refuse('a backup made at another address', bkNode.toText(bkNode.fromRecord(other, '2026-12-16T09:30:00.000Z')), /another address/);
    // a clock set years back: the new event would be dated before the log's own
    await page.evaluate(() => { window.__realNow = Date.now; Date.now = () => Date.parse('2020-01-01T00:00:00.000Z'); });
    await refuse('a clock far behind the log', text2, /clock/);
    await page.evaluate(() => { Date.now = window.__realNow; });
    const here = await fx.makeIdentity({ rpId: ORIGIN });
    await refuse('a backup whose passkey this authenticator does not hold', bkNode.toText(bkNode.fromRecord(here, '2026-12-16T09:30:00.000Z')), /./, 0);
    const damaged = JSON.parse(text); damaged.wrappedAccountSecret = kdNode.b64u(crypto.getRandomValues(new Uint8Array(40)));
    await refuse('a wrapped secret that the passkey cannot open', JSON.stringify(damaged), /could not open/, 1);
    const damaged2 = JSON.parse(text); damaged2.check = kdNode.b64u(crypto.getRandomValues(new Uint8Array(32)));
    await refuse('a check value that is not the secret\'s', JSON.stringify(damaged2), /did not unlock/, 1);
    const sc3 = await signCount(), foreign = await page.evaluate((c) => window.__t.otherSecret(c), A0.credentialId), prompts = (await signCount()) - sc3;
    check('(setup) the test page asked the passkey once to wrap a different secret under its output', prompts === 1 && foreign.wrapped && foreign.check, prompts);
    const swapped = JSON.parse(text); swapped.wrappedAccountSecret = foreign.wrapped; swapped.check = foreign.check;
    await refuse('a secret that opens and checks, but is not this identity\'s', JSON.stringify(swapped), /does not belong to the identity/, 1);

    // the passkey answers, but with a key the log does not list under that credential id (a file whose log names a real credential id with another key)
    const imposter = await fx.makeIdentity({ rpId: ORIGIN, firstKeyId: A0.credentialId });
    await refuse('a log that lists another key under this passkey\'s id', bkNode.toText(bkNode.fromRecord(imposter, '2026-12-16T09:30:00.000Z')), /not with the one this identity lists/, 1);
    // faults of the restore's own event, made on purpose: the passkey signs whatever event it is given, so the finished log is what must be checked
    const stubEvent = (mode) => page.evaluate((m) => {
      if (!window.__realAdd) window.__realAdd = window.keoDid.addDeviceEvent;
      const real = window.__realAdd, kd = window.keoDid;
      window.keoDid.addDeviceEvent = async (prev, device, time) => {
        if (m === 'off') return real(prev, device, time);
        if (m === 'prev') { const ev = await real(prev, device, time); ev.prev = kd.b64u(crypto.getRandomValues(new Uint8Array(32))); return ev; }
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        const j = await crypto.subtle.exportKey('jwk', pair.publicKey), jwk = { kty: j.kty, crv: j.crv, x: j.x, y: j.y };
        return real(prev, { id: kd.b64u(await kd.sha256(new TextEncoder().encode(kd.canonicalJson(jwk)))), jwk, addedAt: device.addedAt }, time);      // a valid event, for ANOTHER device
      };
    }, mode);
    await stubEvent('prev');
    await refuse('an event that does not follow the log (the passkey signs it all the same)', text, /finished log does not verify/, 1);
    await stubEvent('other');
    await refuse('an event that is valid but adds another device than the new one', text, /did not take the new device/, 1);
    await stubEvent('off');
    // an identity that appears on the device while the passkey is being asked for: it is not overwritten
    await page.evaluate((did) => {
      window.__realGet = navigator.credentials.get;
      const real = window.__realGet.bind(navigator.credentials);
      navigator.credentials.get = async function (o) {
        await new Promise((res, rej) => { const q = indexedDB.open('keo-identities'); q.onsuccess = () => { const t = q.result.transaction('identities', 'readwrite'); t.objectStore('identities').put({ did, label: 'appeared meanwhile' }); t.oncomplete = () => { q.result.close(); res(); }; t.onerror = () => rej(t.error); }; q.onerror = () => rej(q.error); });
        return real(o);
      };
    }, DID);
    const sc5 = await signCount(), raced = await call('importBackup', { text });
    await page.evaluate(() => { navigator.credentials.get = window.__realGet; });
    const dummy = await page.evaluate(async (did) => new Promise((res, rej) => { const q = indexedDB.open('keo-identities'); q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(did); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; }), DID);
    check('an identity that appears while the passkey is being asked for is refused in words and NOT overwritten', !raced.ok && /appeared on this device/.test(raced.e) && dummy && dummy.label === 'appeared meanwhile' && !dummy.deviceKey && (await signCount()) === sc5 + 1, [raced, dummy]);
    await call('remove', { did: DID });
    check('(setup) the stand-in record is removed again', (await listLen()) === 0);

    // ---- the restore still works after all those refusals (nothing was left in a bad state), from the newer file -----------------------------
    const sc4 = await signCount();
    const again = await call('importBackup', { text: text2 });
    check('restore after the refusals, from the NEWER file: works, one prompt, a log of two events', again.ok && again.r.restored === true && again.r.events === 2 && (await signCount()) === sc4 + 1, again);
    const A2 = await facts(DID);
    check('...the log verifies with two add-device events and three devices (the first restore\'s key, the original, and this one)', A2 && A2.verifies && A2.events === 2 && A2.devices.length === 3 && A2.eventTypes.every((t) => t === 'add-device'), A2);
    const si2 = await call('signIn', { did: DID });
    check('...and it signs in', si2.ok && si2.r.session.did === DID, si2);
    const opened2 = await page.evaluate(async () => { const k = window.keoIdentity.sessionWorldKey(); try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: window.__sealed.iv }, k.key, window.__sealed.ct)); } catch (e) { return 'FAILED ' + e.name; } });
    check('...and the sealed value still opens', opened2 === 'sealed before the backup', opened2);

    // ---- the passkey is gone from the authenticator: a restore cannot happen --------------------------------------------------------------
    await call('signOut'); await call('remove', { did: DID });
    const cr = (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials[0];
    await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: cr.credentialId });
    check('(setup) the passkey is removed from the authenticator', (await credCount()) === 0);
    const lost = await call('importBackup', { text });
    check('restore with the passkey gone: refused in words naming the step, nothing written', !lost.ok && /restoring the identity with its passkey/.test(lost.e) && (await listLen()) === 0 && (await facts(DID)) === null, lost);

    check('no page error', errors.length === 0, errors);
    check('no request left the package (nothing but the extension\'s own pages, data and blob)', outside.length === 0, outside);
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
