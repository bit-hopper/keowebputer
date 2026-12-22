// The mail key in the SHELL (shell/keo-identity.js mailKeyState / publishMailKey / the check at sign-in; shell/keo-mlkem.js and
// shell/keo-mailkey.js loaded by start.html). The library and the log event are tested without a browser (npm run test:mailkey); this is
// what only a real extension page can show.
// Usage: [KEO_HEADLESS=1] node keo-mailkey-wire-test.js <repo root> <package folder, built as it is: the switch OFF> <work dir>
//        (headed unless KEO_HEADLESS=1)
// A new identity carries its first mail key in its inception (MAIL_KEY_IN_INCEPTION, on in the package). The first-publication path (B, C)
// is for identities made the way an older build made them, so P's copy has that constant turned off by the test (the edit is checked);
// the second copy (Q) keeps it on and is used for a new-style identity at the end.
// Three parts, each in a browser with the package loaded, `localhost` unresolvable and a virtual authenticator with PRF:
//   A  the package as built: the two files load under the page's own script policy (no error), the known answers of the library run INSIDE
//      the page, publishing is refused with no passkey asked, the bridge has no op for it, sign-in reports nothing published.
//   B  a copy of the package with the switch turned ON (the test edits one line of the copy and checks the edit was made): the clock, a
//      wrong identity, a log that moved while the passkey was asked, a first publication (two prompts, the log verifies, the key is the one
//      the account secret makes, mail sealed to it opens), a second publication refused, sign-in's check, and a FOREIGN key in a valid log
//      (the check says no).
//   C  a second browser on another origin (a second copy, another key): the identity is linked to it AFTER the key was published; it makes
//      the same key from the secret it was given, its check says yes, and it opens mail that was sealed before it existed.
// NOT shown: a real authenticator (a virtual one never shows focus or prompt-timing problems), a real second computer, an older build
// refusing the log (that is keo-did.js's own rule, tested there), anything a person can see (nothing is drawn: there is no menu entry yet).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { execFileSync } = require('child_process');
const kdNow = require(path.join(REPO, 'shell', 'keo-did.js'));      // the code under test, run in Node for the checks that need no page
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, buildSecond } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60 * 1000;
let passed = 0, failed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

// The one line the test turns over in a COPY. It must be there exactly once, or the copy is not what the test says it is.
const OFF = 'var MAIL_KEY_PUBLISH_ENABLED = false;', ON = 'var MAIL_KEY_PUBLISH_ENABLED = true;';
const IN_ON = 'var MAIL_KEY_IN_INCEPTION = true;', IN_OFF = 'var MAIL_KEY_IN_INCEPTION = false;';
function inceptionOff(dir) {
  const f = path.join(dir, 'keo-identity.js'), s = fs.readFileSync(f, 'utf8');
  if (s.split(IN_ON).length !== 2) throw new Error('the inception line is not in ' + f + ' exactly once');
  fs.writeFileSync(f, s.replace(IN_ON, IN_OFF));
  if (fs.readFileSync(f, 'utf8').split(IN_OFF).length !== 2) throw new Error('the inception line was not turned off in ' + f);
}
function switchOn(dir) {
  const f = path.join(dir, 'keo-identity.js'), s = fs.readFileSync(f, 'utf8');
  if (s.split(OFF).length !== 2) throw new Error('the switch line is not in ' + f + ' exactly once');
  fs.writeFileSync(f, s.replace(OFF, ON));
  if (fs.readFileSync(f, 'utf8').split(ON).length !== 2) throw new Error('the switch was not turned on in ' + f);
}

async function launch(dir, profile) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  // The page's clock moves by window.__skew (see keo-enroll-clock-test.js)
  await ctx.addInitScript(() => {
    const Real = Date; window.__skew = 0;
    class Skewed extends Real { constructor(...a) { if (a.length === 0) super(Real.now() + window.__skew); else super(...a); } static now() { return Real.now() + window.__skew; } }
    window.Date = Skewed;
  });
  await sleep(2500);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
  const credCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length;
  return { ctx, page, signCount, credCount, errors };
}

// Helpers the tests below call from inside the shell page. They only read and write the page's own IndexedDB and ask the passkey, the way the
// product's code does; none of it is product code, and the product is never called through them except where a check says so.
function installHelpers() {
  const kd = window.keoDid;
  const idb = (mode, fn) => new Promise((res, rej) => { const q = indexedDB.open('keo-identities'); q.onsuccess = () => { const db = q.result, tx = db.transaction('identities', mode); let out; try { out = fn(tx.objectStore('identities')); } catch (e) { db.close(); return rej(e); } tx.oncomplete = () => { db.close(); res(out && 'result' in out ? out.result : undefined); }; tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); }; }; q.onerror = () => rej(q.error); });
  window.__t = {
    idbGet: (did) => idb('readonly', (s) => s.get(did)),
    idbPut: (rec) => idb('readwrite', (s) => s.put(rec)),
    // the account secret, got the way a test may and the world may not: the PRF output of this device's passkey unwraps the stored secret
    secretOf: async (did) => {
      const rec = await window.__t.idbGet(did);
      const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }],
        userVerification: 'required', extensions: { prf: { eval: { first: new TextEncoder().encode('keo-unlock-v1') } } } } });
      const kek = await crypto.subtle.importKey('raw', new Uint8Array(a.getClientExtensionResults().prf.results.first), 'AES-KW', false, ['wrapKey', 'unwrapKey']);
      return crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), kek, 'AES-KW', { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    },
    logOf: async (did) => { const rec = await window.__t.idbGet(did); return { inception: rec.inception, sigs: rec.sigs, events: rec.events || [] }; }
  };
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const V = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'vectors', 'xwing.json'), 'utf8'));
  const ID_OFF = idOfPackage(EXT);

  // ================================================================== A: the package as built
  {
    const A = await launch(EXT, 'profile-mkw-off');
    try {
      await A.page.goto(`chrome-extension://${ID_OFF}/start.html#guest`);
      await sleep(3000);
      await A.page.evaluate(installHelpers);
      const loaded = await call(A.page, () => ({ mlkem: typeof window.keoMlkem, xwing: typeof window.keoMlkem.xwing.keygen, members: Object.keys(window.keoMlkem).join(), mailkey: typeof window.keoMailKey.seal, suite: window.keoMailKey.SUITE,
        mailseed: typeof window.keoDid.mailSeed, state: typeof window.keoIdentity.mailKeyState, publish: typeof window.keoIdentity.publishMailKey }));
      check('A: both files load in the shell page under its own script policy', loaded.ok && loaded.r.mlkem === 'object' && loaded.r.xwing === 'function' && loaded.r.members === 'xwing' && loaded.r.mailkey === 'function' && loaded.r.suite === 'keo-mail-xwing-1', loaded);
      check('A: the page raised no error loading them (a script the policy refused would show here)', A.errors.length === 0, A.errors);

      // the known answers, run in the real page
      const kat = await call(A.page, async (V) => {
        const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''), unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
        const sha = async (b) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b)));
        const xw = window.keoMlkem.xwing, rows = [];
        for (const [label, list] of [['draft', V.draft.vectors], ['crate', V.rustCrate.vectors]]) {
          for (let i = 0; i < list.length; i++) {
            const v = list[i], kp = xw.keygen(unhex(v.seed)), e = xw.encapsulate(kp.publicKey, unhex(v.eseed));
            rows.push({ label: label + ' ' + i, pk: (await sha(kp.publicKey)) === v.pkSha256, ct: (await sha(e.cipherText)) === v.ctSha256 && hex(e.sharedSecret) === v.ss, dec: hex(xw.decapsulate(e.cipherText, kp.secretKey)) === v.ss });
          }
        }
        return rows;
      }, V);
      const n = V.draft.vectors.length + V.rustCrate.vectors.length;
      check('A: the known answers run in the page: ' + n + ' vectors, every public key has the known digest', kat.ok && kat.r.length === n && kat.r.every((r) => r.pk), kat);
      check('A: ...encapsulating with the known randomness gives the known ciphertext and secret, for every vector', kat.ok && kat.r.every((r) => r.ct), kat.ok && kat.r.filter((r) => !r.ct));
      check('A: ...decapsulating gives the same secret, for every vector', kat.ok && kat.r.every((r) => r.dec), kat.ok && kat.r.filter((r) => !r.dec));

      // the switch is off in the package as built
      const made = await call(A.page, () => window.keoIdentity.create({ label: 'Mail wire A' }));
      check('A: an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did) && made.r.session, made);
      const DID = made.r.did;
      const st = await call(A.page, () => window.keoIdentity.mailKeyState());
      check('A: the state says one key is there from the start (version 1), the publish switch is off and publishing is not possible', st.ok && st.r.versions === 1 && st.r.version === 1 && st.r.switchedOn === false && st.r.canPublish === false, st);
      // the key is IN the inception, equals the one the account secret makes, and the identity is a valid one with no event
      const inc = await call(A.page, async (d) => {
        const kd = window.keoDid, log = await window.__t.logOf(d), secret = await window.__t.secretOf(d), e = log.inception.state.encryption;
        const mine = await window.keoMailKey.entryFor(secret, 1), vi = await kd.verifyInception({ inception: log.inception, sigs: log.sigs }), vl = await kd.verifyLog(log, d);
        return { has: !!e, alg: e && e.alg, version: e && e.version, bytes: e && kd.unb64u(e.key).length, same: !!e && e.key === mine.key, inceptionOk: vi.ok && vi.did === d, logOk: vl.ok,
          logKey: vl.ok && vl.state.encryption.key === e.key, hist: vl.ok && vl.state.encryptionHistory.length, events: log.events.length, stateChars: JSON.stringify(log.inception.state).length };
      }, DID);
      check('A: the identity\'s inception carries an x-wing key, version 1, 1216 bytes', inc.ok && inc.r.has && inc.r.alg === 'x-wing' && inc.r.version === 1 && inc.r.bytes === 1216, inc);
      check('A: ...which is the key this device makes from the account secret', inc.ok && inc.r.same === true, inc);
      check('A: ...the inception verifies and gives the DID it was made under, and the whole log verifies with that key and no event', inc.ok && inc.r.inceptionOk && inc.r.logOk && inc.r.logKey && inc.r.hist === 1 && inc.r.events === 0, inc);
      console.log('INFO the inception\'s state is ' + (inc.ok ? inc.r.stateChars : '?') + ' characters of JSON with the key (one run)');
      // an older build (keo-did.js of the commit before the mail key was added) reads such a log: it must not refuse it
      const oldDir = path.join(WORK, 'old-did'); fs.rmSync(oldDir, { recursive: true, force: true }); fs.mkdirSync(oldDir, { recursive: true });
      fs.writeFileSync(path.join(oldDir, 'keo-did.js'), execFileSync('git', ['-C', REPO, 'show', '1fb3b66:shell/keo-did.js'], { maxBuffer: 1 << 24 }));
      const oldKd = require(path.join(oldDir, 'keo-did.js'));
      check('A: the older keo-did.js has no mail key code at all, so the comparison is a real one', typeof oldKd.setEncryptionKeyEvent === 'undefined' && typeof oldKd.encryptionEntryError === 'undefined');
      const logA = await call(A.page, (d) => window.__t.logOf(d), DID);
      const oldV = logA.ok ? await oldKd.verifyLog(logA.r, DID) : null, oldI = logA.ok ? await oldKd.verifyInception({ inception: logA.r.inception, sigs: logA.r.sigs }) : null;
      check('A: that older code verifies the new identity\'s inception and log and reads the same DID (it does not know the key and ignores it)', !!oldV && oldV.ok === true && !!oldI && oldI.ok === true && oldI.did === DID, { oldV: oldV && oldV.error, oldI: oldI && oldI.error });
      // the key is covered by the signatures: another key in its place no longer verifies
      const tampered = logA.ok ? JSON.parse(JSON.stringify(logA.r)) : null;
      if (tampered) { const k = tampered.inception.state.encryption.key; tampered.inception.state.encryption.key = (k[0] === 'A' ? 'B' : 'A') + k.slice(1); }
      const tv = tampered ? await kdNow.verifyInception({ inception: tampered.inception, sigs: tampered.sigs }) : null;
      check('A: changing the first character of the key in the inception makes it fail to verify (the signatures cover it)', !!tv && tv.ok === false, tv);
      const c0 = await A.signCount();
      const pub = await call(A.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DID);
      check('A: publishing is refused in plain words', !pub.ok && /not switched on in this build/.test(pub.err), pub);
      check('A: ...and no passkey was asked for it (the authenticator\'s counter did not move)', (await A.signCount()) === c0, { before: c0, after: await A.signCount() });
      const log = await call(A.page, (d) => window.__t.logOf(d), DID);
      check('A: ...and the identity\'s log has no event', log.ok && log.r.events.length === 0, log);
      // an identity is never made without its key: with the code missing, creating is refused BEFORE any passkey is made
      const c1 = await A.signCount(), creds1 = await A.credCount();
      const noLib = await call(A.page, async () => { const k = window.keoMailKey; window.keoMailKey = undefined; try { return await window.keoIdentity.create({ label: 'Mail wire no code' }).then(() => 'made', (e) => e.message); } finally { window.keoMailKey = k; } });
      const idsAfter = await call(A.page, () => window.keoIdentity.list ? window.keoIdentity.list().then((l) => l.length) : -1);
      check('A: with the mail key code missing, making an identity is refused in plain words', noLib.ok && /mail key code is not loaded/.test(noLib.r), noLib);
      check('A: ...with no passkey made or asked and no second identity kept', (await A.signCount()) === c1 && (await A.credCount()) === creds1 && creds1 === 1 && idsAfter.ok && idsAfter.r === 1, { signBefore: c1, signAfter: await A.signCount(), credsBefore: creds1, credsAfter: await A.credCount(), idsAfter });
      const shellJs = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
      check('A: the bridge (shell.js) has no op that reaches the action or the state', !/publishMailKey|mailKeyState|keoMailKey/.test(shellJs.replace('window.keoIdentity.pqState(), window.keoIdentity.mailKeyState()', '')));
      // (the one read left out is `pqRead`, behind the pq.state op: it keeps only a version and a yes or no, since 2026-12-21)
      await A.page.evaluate(() => window.keoIdentity.signOut());
      const si = await call(A.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
      check('A: signing in reports the mail key check with one version and a pass', si.ok && si.r.mailKey && si.r.mailKey.versions === 1 && si.r.mailKey.ok === true, si);
      check('A: the sign-in answer still carries no key material (no "d", "k", "seed", "secret" member)', si.ok && !/"(d|k|privateKey|seed|secret|mailSeed)"/.test(JSON.stringify(si.r)), si);
      check('A: no error from the page during the whole part', A.errors.length === 0, A.errors);
    } finally { await A.ctx.close(); }
  }

  // ================================================================== B and C: the switch turned on, in copies
  const ON_DIR = path.join(WORK, 'pkg-on');
  fs.rmSync(ON_DIR, { recursive: true, force: true });
  fs.cpSync(EXT, ON_DIR, { recursive: true });
  switchOn(ON_DIR);
  const second = buildSecond(REPO, WORK);
  // buildSecond builds from the repository's files; the second device must run the code of the package under test, so the four files
  // this test is about are taken from it (a stale package, or a deliberately broken one, is then broken on both sides)
  for (const f of ['keo-identity.js', 'keo-did.js', 'keo-mailkey.js', 'keo-mlkem.js']) fs.copyFileSync(path.join(EXT, f), path.join(second.dir, f));
  switchOn(second.dir);
  inceptionOff(ON_DIR);          // P makes identities the way an older build did; Q (second.dir) keeps the new way
  const ID_ON = idOfPackage(ON_DIR), ID_B = second.id;
  check('the copy with the switch on is the same extension id as the package, the second copy another', ID_ON === ID_OFF && ID_B !== ID_ON, { ID_ON, ID_OFF, ID_B });
  const P = await launch(ON_DIR, 'profile-mkw-on'), Q = await launch(second.dir, 'profile-mkw-b');
  try {
    await P.page.goto(`chrome-extension://${ID_ON}/start.html#guest`);
    await Q.page.goto(`chrome-extension://${ID_B}/start.html#guest`);
    await sleep(3000);
    await P.page.evaluate(installHelpers);
    await Q.page.evaluate(installHelpers);
    const skew = (side, ms) => side.page.evaluate((m) => { window.__skew = m; }, ms);
    const made = await call(P.page, () => window.keoIdentity.create({ label: 'Mail wire B' }));
    check('B: an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did) && made.r.session, made);
    const DID = made.r.did;
    const st0 = await call(P.page, () => window.keoIdentity.mailKeyState());
    check('B: the state says nothing is published, the switch is on and publishing is possible', st0.ok && st0.r.versions === 0 && st0.r.switchedOn === true && st0.r.canPublish === true, st0);

    // ---- refusals that ask for no passkey
    let c = await P.signCount();
    await skew(P, -30 * MIN);
    const behind = await call(P.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DID);
    await skew(P, 0);
    check('B: a clock 30 minutes behind the log is refused in plain words, naming the clock and the minutes', !behind.ok && /clock is about 3[01] minutes behind the latest change/.test(behind.err) && /Check the date and time/.test(behind.err), behind);
    check('B: ...and no passkey was asked for it', (await P.signCount()) === c, { before: c, after: await P.signCount() });
    const wrong = await call(P.page, () => window.keoIdentity.publishMailKey({ did: 'did:keo:somebody-else' }));
    check('B: another identity than the signed-in one is refused', !wrong.ok && /Sign in as this identity first/.test(wrong.err), wrong);
    check('B: ...and no passkey was asked for it', (await P.signCount()) === c, { before: c, after: await P.signCount() });

    // ---- the log moves while the passkey is being asked: nothing is written, and the person is told
    const stub = await P.page.evaluate((did) => {
      const real = navigator.credentials.get.bind(navigator.credentials); let n = 0;
      navigator.credentials.get = async (o) => {
        const r = await real(o); n++;
        if (n === 2) { const rec = await window.__t.idbGet(did); rec.events = (rec.events || []).concat([{ event: { type: 'dummy' }, sigs: {} }]); await window.__t.idbPut(rec); }
        return r;
      };
      return true;
    }, DID);
    const moved = await call(P.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DID);
    await P.page.evaluate((did) => { delete navigator.credentials.get; return window.__t.idbGet(did).then((rec) => { rec.events = (rec.events || []).slice(0, -1); return window.__t.idbPut(rec); }); }, DID);
    check('B: another write to the log between the two prompts: the publication is refused, saying the identity changed', stub && !moved.ok && /changed on this device while the passkey was being asked/.test(moved.err), moved);
    const afterMoved = await call(P.page, (d) => window.__t.logOf(d), DID);
    check('B: ...and nothing of it was kept (after the test removed its own dummy event, the log has no event)', afterMoved.ok && afterMoved.r.events.length === 0, afterMoved);

    // ---- things that change between the two prompts, and an account secret that does not check out (each is a refusal AFTER the first prompt)
    // `hook` runs inside the page right after the n-th passkey answer, then publishing is tried and the hook removed
    const hooked = (n, kind) => call(P.page, async (a) => {
      const real = navigator.credentials.get.bind(navigator.credentials); let k = 0;
      navigator.credentials.get = async (o) => { const r = await real(o); if (++k === a.n) { if (a.kind === 'skew') window.__skew = -30 * 60000; else await window.keoIdentity.signOut(); } return r; };
      try { return await window.keoIdentity.publishMailKey({ did: a.did }).then((r) => ({ done: true, r }), (e) => ({ err: e.message })); }
      finally { delete navigator.credentials.get; window.__skew = 0; }
    }, { n, kind, did: DID });
    c = await P.signCount();
    const late = await hooked(1, 'skew');
    check('B: the clock found 30 minutes behind AFTER the first prompt is still refused in plain words, and the second prompt is not asked', late.ok && late.r.err && /clock is about 3[01] minutes behind/.test(late.r.err) && (await P.signCount()) - c === 1, { late, asked: (await P.signCount()) - c });
    c = await P.signCount();
    const out2 = await hooked(2, 'signout');
    check('B: signing out between the two prompts: refused, saying the signed-in identity changed', out2.ok && out2.r.err && /signed-in identity changed/.test(out2.r.err), out2);
    const log2 = await call(P.page, (d) => window.__t.logOf(d), DID);
    check('B: ...and nothing was written to the log', log2.ok && log2.r.events.length === 0, log2);
    const back2 = await call(P.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('B: signing in again for the rest of the test', back2.ok && back2.r.session && back2.r.session.did === DID, back2);
    c = await P.signCount();
    const tamper = await call(P.page, async (d) => { const rec = await window.__t.idbGet(d); const orig = rec.check; rec.check = (orig[0] === 'A' ? 'B' : 'A') + orig.slice(1); await window.__t.idbPut(rec); return orig; }, DID);
    const badSecret = await call(P.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DID);
    await call(P.page, async (a) => { const rec = await window.__t.idbGet(a.did); rec.check = a.orig; await window.__t.idbPut(rec); }, { did: DID, orig: tamper.ok && tamper.r });
    check('B: an account secret that does not match its stored check value is refused, after one prompt', tamper.ok && !badSecret.ok && /account secret did not unlock/.test(badSecret.err) && (await P.signCount()) - c === 1, { tamper, badSecret, asked: (await P.signCount()) - c });

    // ---- the first publication
    c = await P.signCount();
    const t0 = Date.now();
    const pub = await call(P.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DID);
    const took = Date.now() - t0;
    check('B: publishing succeeds: one event, sequence 1, key version 1', pub.ok && pub.r.published === true && pub.r.version === 1 && pub.r.seq === 1 && pub.r.event.type === 'set-encryption-key', pub);
    check('B: it asked the passkey exactly twice (unlock the secret, sign the event)', (await P.signCount()) - c === 2, { before: c, after: await P.signCount() });
    console.log('INFO publishing took ' + took + ' ms on a virtual authenticator, headless=' + headless + ' (one run; a real authenticator is not measured)');
    check('B: the diagnostics name both steps', pub.ok && pub.r.diag.map((d) => d.step).join() === 'unlocking the account secret,signing the mail key', pub.ok && pub.r.diag);
    const kept = await call(P.page, async (d) => {
      const kd = window.keoDid, log = await window.__t.logOf(d), v = await kd.verifyLog(log, d);
      const enc = v.ok ? v.state.encryption : null;
      return { ok: v.ok, err: v.error, events: log.events.length, alg: enc && enc.alg, version: enc && enc.version, keyBytes: enc && kd.unb64u(enc.key).length, hist: v.ok && v.state.encryptionHistory.length,
        time: log.events[0] && log.events[0].event.time, sigs: log.events[0] && log.events[0].sigs.authority.length, sameAsAnswer: null };
    }, DID);
    check('B: the kept log verifies from the stored bytes alone, with one event and one mail key of 1216 bytes, x-wing, version 1', kept.ok && kept.r.ok === true && kept.r.events === 1 && kept.r.alg === 'x-wing' && kept.r.version === 1 && kept.r.keyBytes === 1216 && kept.r.hist === 1, kept);
    check('B: ...signed by one authority key, dated within a minute of now', kept.ok && kept.r.sigs === 1 && Math.abs(Date.parse(kept.r.time) - Date.now()) < MIN, kept);
    check('B: ...and the answer carries the same event that was kept', pub.ok && kept.ok && pub.r.event.time === kept.r.time, { answer: pub.ok && pub.r.event.time, kept: kept.ok && kept.r.time });

    // the published key is the one the account secret makes, and mail sealed to it opens (the test unwraps the secret itself)
    const own = await call(P.page, async (d) => {
      const kd = window.keoDid, mk = window.keoMailKey, secret = await window.__t.secretOf(d), log = await window.__t.logOf(d), v = await kd.verifyLog(log, d);
      const mine = await mk.entryFor(secret, 1), msg = new TextEncoder().encode('hello from before there was a second device');
      const env = await mk.seal({ did: d, encryption: v.state.encryption }, msg);
      const back = await mk.open(env, { accountSecretKey: secret, did: d, state: v.state });
      const m = await mk.matchesLog(secret, v.state);
      const t = performance.now(); for (let i = 0; i < 5; i++) await mk.entryFor(secret, 1); const ms = (performance.now() - t) / 5;
      return { same: mine.key === v.state.encryption.key, text: new TextDecoder().decode(back), matches: m, env: env, ms: ms };
    }, DID);
    check('B: the key in the log equals the one this device makes from the account secret', own.ok && own.r.same === true && own.r.matches.ok === true && own.r.matches.versions === 1, own);
    check('B: mail sealed to the published key opens with the account secret', own.ok && own.r.text === 'hello from before there was a second device', own);
    console.log('INFO making the key pair from the secret took ' + (own.ok ? own.r.ms.toFixed(1) : '?') + ' ms (mean of 5, this machine, headless=' + headless + '): what signing in adds for each published version');
    const sealedBefore = own.ok ? own.r.env : null;

    // ---- a second publication, the state afterwards
    const st1 = await call(P.page, () => window.keoIdentity.mailKeyState());
    check('B: the state now says one version is published and publishing is no longer possible', st1.ok && st1.r.versions === 1 && st1.r.version === 1 && st1.r.canPublish === false, st1);
    c = await P.signCount();
    const again = await call(P.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DID);
    check('B: publishing again is refused, saying one is already published', !again.ok && /already publishes a mail key/.test(again.err), again);
    check('B: ...and no passkey was asked for it', (await P.signCount()) === c, { before: c, after: await P.signCount() });

    // ---- sign-in checks the log against the secret
    await P.page.evaluate(() => window.keoIdentity.signOut());
    const si = await call(P.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('B: signing in again: the check passes, one version', si.ok && si.r.mailKey && si.r.mailKey.ok === true && si.r.mailKey.versions === 1, si);

    // ---- a key somebody else made, published in a log that is valid: the check says no, and signing in still works
    const mk2 = await call(P.page, () => window.keoIdentity.create({ label: 'Mail wire foreign' }));
    check('B: a second identity is made', mk2.ok && /^did:keo:/.test(mk2.r.did), mk2);
    const DID2 = mk2.ok ? mk2.r.did : '';
    const forged = await call(P.page, async (did) => {
      const kd = window.keoDid, rec = await window.__t.idbGet(did);
      const other = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
      const entry = await window.keoMailKey.entryFor(other, 1);
      const ev = await kd.setEncryptionKeyEvent(rec.inception, entry, new Date().toISOString()), H = await kd.eventHash(ev);
      const a = await navigator.credentials.get({ publicKey: { challenge: H, allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }], userVerification: 'required' } });
      const r = a.response, sig = { keyId: rec.credentialId, authenticatorData: kd.b64u(r.authenticatorData), clientDataJSON: kd.b64u(r.clientDataJSON), signature: kd.b64u(r.signature) };
      rec.events = [{ event: ev, sigs: { authority: [sig] } }];
      await window.__t.idbPut(rec);
      const v = await kd.verifyLog({ inception: rec.inception, sigs: rec.sigs, events: rec.events }, did);
      return { verifyOk: v.ok, err: v.error, isForeign: v.ok && v.state.encryption.key === entry.key };
    }, DID2);
    check('B: the log with a foreign key verifies (it is signed by the identity\'s own passkey: only the key is not this device\'s)', forged.ok && forged.r.verifyOk === true && forged.r.isForeign === true, forged);
    await P.page.evaluate(() => window.keoIdentity.signOut());
    const si2 = await call(P.page, (d) => window.keoIdentity.signIn({ did: d }), DID2);
    check('B: signing in to it still works (a warning does not lock the person out)', si2.ok && si2.r.session && si2.r.session.did === DID2, si2);
    check('B: ...and the check says no: version 1, the mail key is not the one this device makes', si2.ok && si2.r.mailKey && si2.r.mailKey.ok === false && si2.r.mailKey.version === 1 && /not the one this device makes from the account secret/.test(si2.r.mailKey.error), si2.ok && si2.r.mailKey);
    check('B: no error from the page during the whole part', P.errors.length === 0, P.errors);

    // ================================================================ C: the identity is linked to another origin after the key was published
    await P.page.evaluate(() => window.keoIdentity.signOut());
    const back = await call(P.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('C: signed in again on the first browser', back.ok && back.r.session && back.r.session.did === DID, back);
    const req = await call(Q.page, () => window.keoIdentity.enrollRequest({ label: 'Mail wire second device' }));
    check('C: the second browser makes a request to join', req.ok && req.r.request && req.r.words.length === 8, req);
    const grant = await call(P.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: req.ok && req.r.request, confirm: req.ok && req.r.words.join(' ') });
    check('C: the first browser approves it, and the grant carries the log WITH the mail key event', grant.ok && grant.r.events.length === 1 && grant.r.events[0].event.type === 'set-encryption-key', grant);
    const words = await call(Q.page, (d) => window.keoFingerprint.words(d), DID);
    const done = await call(Q.page, (a) => window.keoIdentity.enrollComplete(a), { grant: grant.ok && grant.r, confirm: words.ok && words.r.join(' ') });
    check('C: the second browser takes the identity (its own log check accepts a log with the event)', done.ok && done.r.did === DID && done.r.session, done);
    check('C: ...and its check, made from the secret it was given, says the published key is its own (one version)', done.ok && done.r.mailKey && done.r.mailKey.ok === true && done.r.mailKey.versions === 1, done.ok && done.r.mailKey);
    const sealedFor = sealedBefore;
    const opened = await call(Q.page, async (a) => {
      const kd = window.keoDid, mk = window.keoMailKey, secret = await window.__t.secretOf(a.did), log = await window.__t.logOf(a.did), v = await kd.verifyLog(log, a.did);
      const text = new TextDecoder().decode(await mk.open(a.env, { accountSecretKey: secret, did: a.did, state: v.state }));
      const mine = await mk.entryFor(secret, 1);
      return { text: text, same: mine.key === v.state.encryption.key, types: log.events.map((e) => e.event.type).join() };
    }, { did: DID, env: sealedFor });
    // its log is the mail key event (before it existed) and then the event that added it
    check('C: it makes the SAME key (the log\'s key equals what the second device derives), from a log of the mail key event and then its own addition', opened.ok && opened.r.same === true && opened.r.types === 'set-encryption-key,add-authority', opened);
    check('C: ...and opens mail that was sealed to the key before this device existed', opened.ok && opened.r.text === 'hello from before there was a second device', opened);
    check('C: no error from the page during the whole part', Q.errors.length === 0, Q.errors);

    // ================================================================ D: an identity made the NEW way (key in the inception) on the second copy, where the publish switch is on too
    const mq = await call(Q.page, () => window.keoIdentity.create({ label: 'Mail wire D' }));
    check('D: an identity is made on the second copy', mq.ok && /^did:keo:/.test(mq.r.did), mq);
    const DIDD = mq.ok ? mq.r.did : '';
    const stq = await call(Q.page, () => window.keoIdentity.mailKeyState());
    check('D: the second copy\'s own state: the switch is on, and still nothing to publish (the key is already there)', stq.ok && stq.r.switchedOn === true && stq.r.versions === 1 && stq.r.canPublish === false, stq);
    await Q.page.evaluate(() => window.keoIdentity.signOut());
    const qin = await call(Q.page, (d) => window.keoIdentity.signIn({ did: d }), DIDD);
    check('D: signed in as it', qin.ok && qin.r.session && qin.r.session.did === DIDD && qin.r.mailKey && qin.r.mailKey.ok === true && qin.r.mailKey.versions === 1, qin);
    c = await Q.signCount();
    const qpub = await call(Q.page, (d) => window.keoIdentity.publishMailKey({ did: d }), DIDD);
    check('D: publishing is refused, saying one is already published, with the switch on', !qpub.ok && /already publishes a mail key/.test(qpub.err), qpub);
    check('D: ...and no passkey was asked for it', (await Q.signCount()) === c, { before: c, after: await Q.signCount() });
    const qlog = await call(Q.page, (d) => window.__t.logOf(d), DIDD);
    check('D: ...and the log still has no event, the key being the inception\'s', qlog.ok && qlog.r.events.length === 0 && !!qlog.r.inception.state.encryption, qlog);
    // linked to the first copy (another origin) afterwards: the key is in the inception it receives, the device made from the secret agrees
    await P.page.evaluate(() => window.keoIdentity.signOut());
    const preq = await call(P.page, () => window.keoIdentity.enrollRequest({ label: 'Mail wire D second device' }));
    const pgrant = await call(Q.page, (a) => window.keoIdentity.enrollGrant(a), { did: DIDD, request: preq.ok && preq.r.request, confirm: preq.ok && preq.r.words.join(' ') });
    check('D: the first copy asks to join and the second approves it', preq.ok && pgrant.ok && pgrant.r.events.length === 0 && !!pgrant.r.inception.state.encryption, { preq: preq.ok || preq, pgrant });
    const pwords = await call(P.page, (d) => window.keoFingerprint.words(d), DIDD);
    const pdone = await call(P.page, (a) => window.keoIdentity.enrollComplete(a), { grant: pgrant.ok && pgrant.r, confirm: pwords.ok && pwords.r.join(' ') });
    check('D: the first copy takes the identity and its own check, from the secret it was given, says the key in the inception is its own', pdone.ok && pdone.r.did === DIDD && pdone.r.mailKey && pdone.r.mailKey.ok === true && pdone.r.mailKey.versions === 1, pdone);
    check('D: no error from the page during the whole part', Q.errors.length === 0 && P.errors.length === 0, { q: Q.errors, p: P.errors });
  } finally { await P.ctx.close(); await Q.ctx.close(); }
  console.log(passed + ' passed, ' + failed + ' failed' + (headless ? ' (HEADLESS)' : ' (headed)'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH ' + (e && e.stack || e)); process.exit(2); });
