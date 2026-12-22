// LINK, RESTORE and BACKUP of an identity WITH post-quantum keys, IN THE SHELL PAGE (shell/keo-identity.js enrollGrant, enrollPreview, enrollComplete, enrollAccept,
// exportBackup, backupPreview, importBackup; shell/keo-backup.js version 2; shell/keo-enroll.js), through the real functions, in real built packages with virtual
// authenticators that have PRF. Before this work all three REFUSED such an identity (`refusePq`); the format and the verifiers are tested elsewhere (test:pq,
// test:pqverify, test:backup, keo-pqverify-wire-test.js, keo-pqproduce-wire-test.js). This is what only a real page and a passkey ceremony can show.
// Usage: [KEO_HEADLESS=1] node tests/keo-pqlink-wire-test.js <repo root> <package folder, built as it is: the switch ON since 2026-12-22> <work dir>
//        (headed unless KEO_HEADLESS=1; use a FRESH work dir each run; keep the path short)
// Two origins: A is a COPY of the package with the producing switch turned on by a setter the test calls (an identity can only be MADE with keys that way) and two
// fault hooks (`window.__fault`, off unless the test sets them: a device that lists the wrong commitment, an identity whose log names a key its secret does not make);
// B is a second package built here under a throwaway key (another origin, another passkey address) with the switch ON, as shipped: link, backup and restore do not
// need the switch, because they use only keys an identity already has, and B shows that.
//   1. link A -> B: before the real grant, the old side refuses in words (a request that asked for no protection against a future computer, a record that lost its
//      attestation, a secret that is not the one the identity's key was made from); the grant costs TWO prompts, lists the new device with its commitment and carries the
//      attestation of the log's new end; the new side refuses a damaged grant before its passkey is asked (no attestation, one of an earlier point, a bad signature, no
//      commitment); the real completion keeps a record that three readers accept (the page's, Node's and a hand-written one), derives the same keys from the same secret,
//      signs with the new device's key; the old side refuses a finished-code with no or a wrong attestation and keeps its log, then takes the right one.
//   2. backup and restore on B (switch on, as shipped): the file is version 2 with the attestation; the reader refuses the file without it, with an old one or with a damaged
//      one, before a prompt; a restore costs two prompts, lists the new device with its commitment and attests the new end; the restored identity signs in and signs;
//      with the passkey gone it is refused in words naming the step.
//   3. backup and restore on A of an identity made with keys, and of one that published them later (`set-pq`).
//   4. faulty makers: an identity whose log names a key its secret does not make is refused by both a link grant and a restore after the first prompt and before the
//      second; a device that lists a commitment its secret does not make is refused by the new side after its passkey and nothing is kept.
// NOT shown: a real authenticator (prompt counts are the virtual one's sign counter), a headed run unless run headed, a second device on the same machine over the
// real connection, rotation to a second key version, a clock that moves between the two prompts, a log that moved while the passkey was asked, a version 1 grant
// answering a version 1 request for such an identity (this build never makes a version 1 request), older builds as either side of a link.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const pqN = require(path.join(REPO, 'shell', 'keo-pq.js'));
const bkN = require(path.join(REPO, 'shell', 'keo-backup.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const H2 = require('./pq-byhand.js');
const crypto = require('crypto');
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, buildSecond } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 800) : '')); }
const note = (s) => console.log('NOTE ' + s);
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);
const clone = (x) => JSON.parse(JSON.stringify(x));
const bytesOf = (b64) => Buffer.from(kdN.unb64u(b64));

// the lines the test turns over in COPIES; each must be there exactly once
const FLAGS = {
  pqHook: ['var PQ_PRODUCE_ENABLED = true;', 'var PQ_PRODUCE_ENABLED = false; window.__pqSwitch = function (on) { PQ_PRODUCE_ENABLED = !!on; };'],
  // an identity whose log names a post-quantum key that its secret does not make (a fault that nothing but this key's own signatures could show)
  createKey: ['pqAuth = await window.keoPq.authorityKeyPair(secret, 1);',
    'pqAuth = await window.keoPq.authorityKeyPair(window.__fault && window.__fault.createKey ? await crypto.subtle.generateKey({ name: \'HMAC\', hash: \'SHA-256\', length: 256 }, true, [\'sign\']) : secret, 1);'],
  // a granting device that lists a well-formed commitment that is not the one the secret makes for the new device
  grantCommit: ['try { commit = await P.commitment(dp.publicKey); } finally { P.wipe(dp.secretKey, dp.seed); }',
    'try { commit = await P.commitment(window.__fault && window.__fault.grantCommit ? new Uint8Array(32) : dp.publicKey); } finally { P.wipe(dp.secretKey, dp.seed); }']
};
function flip(dir, names) {
  const f = path.join(dir, 'keo-identity.js'); let s = fs.readFileSync(f, 'utf8');
  for (const n of names) {
    const [from, to] = FLAGS[n];
    if (s.split(from).length !== 2) throw new Error('the line "' + from + '" is not in ' + f + ' exactly once');
    s = s.replace(from, to);
    if (s.split(to).length !== 2) throw new Error('the line was not turned over: ' + to);
  }
  fs.writeFileSync(f, s);
}

const errors = [];
async function launch(dir, profile, local) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('[' + phase + '/' + profile + '] PAGEERROR ' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|beforeunload/.test(m.text())) errors.push('[' + phase + '/' + profile + '] console: ' + m.text().slice(0, 200)); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
  return { ctx, page, signCount, cdp, authenticatorId };
}

// Helpers the tests call from inside the shell page. None of it is product code.
function installHelpers() {
  const kd = window.keoDid, enc = new TextEncoder();
  const idb = (mode, fn) => new Promise((res, rej) => { const q = indexedDB.open('keo-identities'); q.onsuccess = () => { const db = q.result; let tx, out; try { tx = db.transaction('identities', mode); out = fn(tx.objectStore('identities')); } catch (e) { db.close(); return rej(e); } tx.oncomplete = () => { db.close(); res(out && 'result' in out ? out.result : undefined); }; tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); }; }; q.onerror = () => rej(q.error); });
  const prfKekOf = async (did) => {
    const rec = await window.__t.idbGet(did);
    const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }],
      userVerification: 'required', extensions: { prf: { eval: { first: enc.encode('keo-unlock-v1') } } } } });
    return { rec, kek: await crypto.subtle.importKey('raw', new Uint8Array(a.getClientExtensionResults().prf.results.first), 'AES-KW', false, ['wrapKey', 'unwrapKey']) };
  };
  window.__t = {
    idbGet: (did) => idb('readonly', (s) => s.get(did)),
    idbPut: (rec) => idb('readwrite', (s) => s.put(rec)),
    // through the product's own list (opening the database here before the shell has made its store would leave it without one)
    idbCount: async () => (await window.keoIdentity.list()).length,
    // The record changed IN THE PAGE (a record read out to the test would lose its non-extractable keys): the original is kept and put back by `unmutate`.
    mutate: async (a) => {
      const rec = await window.__t.idbGet(a.did), copy = Object.assign({}, rec);
      window.__orig = window.__orig || {}; if (!window.__orig[a.did]) window.__orig[a.did] = rec;
      if (a.how === 'dropHead') delete copy.pqHead;
      else if (a.how === 'badHead') { const h = JSON.parse(JSON.stringify(rec.pqHead)), s = kd.unb64u(h.sig); s[10] ^= 1; h.sig = kd.b64u(s); copy.pqHead = h; }
      else if (a.how === 'patch') Object.assign(copy, a.patch);
      await window.__t.idbPut(copy);
    },
    unmutate: async (did) => { await window.__t.idbPut(window.__orig[did]); delete window.__orig[did]; },
    secretRaw: async (did) => { const { rec, kek } = await prfKekOf(did); return Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', await crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), kek, 'AES-KW', { name: 'HMAC', hash: 'SHA-256' }, true, ['sign'])))); },
    // a fresh account secret wrapped under THIS identity's passkey, with its check value: what the record would hold if its secret were another one
    wrapFresh: async (did) => {
      const { kek } = await prfKekOf(did), fresh = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
      return { wrappedAccountSecret: kd.b64u(new Uint8Array(await crypto.subtle.wrapKey('raw', fresh, kek, 'AES-KW'))), check: kd.b64u(new Uint8Array(await crypto.subtle.sign('HMAC', fresh, enc.encode('keo/check')))) };
    },
    words: async (did) => (await window.keoFingerprint.words(did)).join(' ')
  };
}
const logOfRec = (rec) => { const l = { inception: rec.inception, sigs: rec.sigs, events: rec.events || [] }; if (rec.pqHead !== undefined) l.pqHead = rec.pqHead; return l; };
// every device a log lists, with its commitment, folded by hand: the inception's list, each add event's device, a `set-pq` event's list (which replaces them)
function listedPq(log) {
  const m = {};
  (log.inception.state.devices || []).forEach((d) => { m[d.id] = d.pq; });
  (log.events || []).forEach((e) => {
    if (e.event.add && e.event.add.device) m[e.event.add.device.id] = e.event.add.device.pq;
    if (e.event.type === 'set-pq') e.event.set.devices.forEach((d) => { m[d.id] = d.pq; });
  });
  return m;
}
// a second reader of what the page kept: tests/pq-byhand.js (its own base64url, hashing and key derivation), given the account secret read from the page
function byhand(log, did, raw) {
  const secret = Buffer.from(raw), out = {};
  const setEv = (log.events || []).filter((e) => e.event.type === 'set-pq').slice(-1)[0];
  const pq = setEv ? { key: setEv.event.set.key, version: setEv.event.set.version } : log.inception.state.pq;
  const apk = H2.keypair(H2.authoritySeed(secret, pq.version)).pk;
  out.keyEqualsDerived = H2.b64(apk) === pq.key;
  const cm = listedPq(log), ids = Object.keys(cm);
  out.devices = ids.length;
  out.commitmentsEqualDerived = ids.length > 0 && ids.every((id) => cm[id] === H2.commitment(H2.keypair(H2.deviceSeed(secret, pq.version, id)).pk));
  const last = log.events && log.events.length ? log.events[log.events.length - 1].event : log.inception, seq = log.events && log.events.length ? last.seq : 0;
  const h = log.pqHead;
  out.headVerifies = !!h && h.seq === seq && h.head === H2.b64(H2.eventHash(last)) && H2.verify('log-head', H2.headBody(did, seq, H2.eventHash(last)), bytesOf(h.sig), apk);
  return out;
}
const flipBit = (head) => { const h = clone(head), s = kdN.unb64u(h.sig); s[10] ^= 1; h.sig = kdN.b64u(s); return h; };

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT));
  const ID_A = idOfPackage(EXT);
  const HOOK = path.join(WORK, 'pkg-hook');
  fs.cpSync(EXT, HOOK, { recursive: true }); flip(HOOK, ['pqHook', 'createKey', 'grantCommit']);
  const second = buildSecond(REPO, WORK), EXT_B = second.dir, ID_B = second.id;
  const same = (dir, f) => fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('(setup) the package holds keo-identity.js, keo-backup.js and keo-enroll.js byte for byte as the repository\'s (so what is tested is the working tree), and the second package too', ['keo-identity.js', 'keo-backup.js', 'keo-enroll.js'].every((f) => same(EXT, f) && same(EXT_B, f)));
  check('(setup) the two packages are two different origins', ID_A !== ID_B);
  const srcB = fs.readFileSync(path.join(EXT_B, 'keo-identity.js'), 'utf8');
  check('the dialog that takes the finished code hands its attestation to the identity (a source-text check: the dialog is not driven here, the identity\'s own accept is)', /enrollAccept\(\{[^}]*pqHead: done\.pqHead/.test(fs.readFileSync(path.join(EXT_B, 'keo-enroll.js'), 'utf8')));
  check('the switch ships ON in the package built as it is, and `refusePq` is gone from it', /var PQ_PRODUCE_ENABLED = true;/.test(srcB) && !/refusePq/.test(srcB));
  note('copy with the setter and the two fault hooks: ' + HOOK + '; second origin (switch on, as built): ' + EXT_B);

  const A = await launch(HOOK, 'profile-a'), B = await launch(EXT_B, 'profile-b');
  let DID = null, RAWA = null, GRANT = null, REQ = null, BACKUP_B = null;
  try {
    await A.page.goto(`chrome-extension://${ID_A}/start.html#guest`);
    await B.page.goto(`chrome-extension://${ID_B}/start.html#guest`);
    await sleep(3500);
    await A.page.evaluate(installHelpers); await B.page.evaluate(installHelpers);
    check('(setup) the setter is in the copy and not in the package as built', await A.page.evaluate(() => typeof window.__pqSwitch === 'function') && !(await B.page.evaluate(() => typeof window.__pqSwitch === 'function')));
    await A.page.evaluate(() => window.__pqSwitch(true));

    // ================================================================== 1. LINK
    phase = 'link';
    const made = await call(A.page, () => window.keoIdentity.create({ label: 'Linker' }));
    check('(setup) A makes an identity with post-quantum keys', made.ok && /^did:keo:/.test(made.r.did), made);
    DID = made.r.did;
    const rec0 = (await call(A.page, (d) => window.__t.idbGet(d), DID)).r;
    check('(setup) its record has post-quantum keys, one device and an attestation of seq 0', !!rec0.inception.state.pq && rec0.inception.state.devices.length === 1 && rec0.pqHead && rec0.pqHead.seq === 0 && (rec0.events || []).length === 0);
    RAWA = (await call(A.page, (d) => window.__t.secretRaw(d), DID)).r;

    const rq = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'Second' }));
    check('(setup) B makes a request to be added', rq.ok && rq.r.request && rq.r.request.v === 2 && rq.r.words.length === 8, rq);
    REQ = rq.r;
    const grantArgs = (request, words) => ({ did: DID, request: request, confirm: (words || REQ.words).join(' ') });
    const askGrant = (args) => call(A.page, (a) => window.keoIdentity.enrollGrant(a), args);
    const recNow = async () => (await call(A.page, (d) => window.__t.idbGet(d), DID)).r;

    // -- the old side refuses, in words, before it spends what it should not
    {
      const v1 = clone(REQ.request); v1.v = 1; delete v1.pq;
      const v1words = (await call(A.page, (r) => window.keoFingerprint.requestWords(window.keoDid.canonicalJson(r)), v1)).r;
      const s0 = await A.signCount();
      const g = await askGrant(grantArgs(v1, v1words));
      check('grant: a version 1 request (no protection against a future computer) for an identity with post-quantum keys is refused in words, with NO passkey asked', !g.ok && /not protected against future computers/.test(g.err) && (await A.signCount()) === s0, [g, (await A.signCount()) - s0]);
    }
    {
      await call(A.page, (a) => window.__t.mutate(a), { did: DID, how: 'dropHead' });
      const s0 = await A.signCount();
      const g = await askGrant(grantArgs(REQ.request));
      await call(A.page, (d) => window.__t.unmutate(d), DID);
      check('grant: a record that lost the attestation of its log is refused in words, with no passkey asked', !g.ok && /attest/.test(g.err) && (await A.signCount()) === s0, [g, (await A.signCount()) - s0]);
      await call(A.page, (a) => window.__t.mutate(a), { did: DID, how: 'badHead' });
      const g2 = await askGrant(grantArgs(REQ.request));
      await call(A.page, (d) => window.__t.unmutate(d), DID);
      check('grant: a record whose attestation does not verify is refused in words, with no passkey asked', !g2.ok && /does not verify/.test(g2.err) && (await A.signCount()) === s0, [g2, (await A.signCount()) - s0]);
    }
    {
      const s0 = await A.signCount();
      const swap = await call(A.page, (d) => window.__t.wrapFresh(d), DID);
      await call(A.page, (a) => window.__t.mutate(a), { did: DID, how: 'patch', patch: swap.r });
      const g = await askGrant(grantArgs(REQ.request));
      const used = (await A.signCount()) - s0;
      await call(A.page, (d) => window.__t.unmutate(d), DID);
      check('grant: a secret that is not the one the identity\'s post-quantum key was made from is refused in words after the FIRST prompt and before the second (1 prompt for the helper that made the wrong secret, 1 for the grant)', !g.ok && /not the one its account secret makes/.test(g.err) && used === 2, [g, used]);
    }
    check('grant: after those refusals the old side\'s record is exactly as it was (no event, the same attestation)', JSON.stringify(await recNow()) === JSON.stringify(rec0));

    // -- the real grant
    const sG = await A.signCount();
    const gr = await askGrant(grantArgs(REQ.request));
    const grantPrompts = (await A.signCount()) - sG;
    note('MEASURED (virtual authenticator, one run): approving a new device for an identity WITH post-quantum keys moved the sign counter by ' + grantPrompts);
    check('grant: approving the new device works and asks TWO passkey prompts (one to unlock the secret, one to sign the finished event)', gr.ok && grantPrompts === 2, [gr.ok ? 'ok' : gr.err, grantPrompts]);
    GRANT = gr.ok ? gr.r : null;
    const gdev = GRANT && GRANT.event.add.device;
    const expectCommit = H2.commitment(H2.keypair(H2.deviceSeed(Buffer.from(RAWA), 1, REQ.request.device.id)).pk);
    check('grant: the event lists the new device with the commitment to the key the SECRET makes for it (hand-written derivation), beside the request\'s own device', !!gdev && gdev.pq === expectCommit && gdev.id === REQ.request.device.id && kdN.canonicalJson(Object.assign({}, gdev, { pq: undefined })) === kdN.canonicalJson(Object.assign({}, REQ.request.device, { pq: undefined })), gdev);
    check('grant: it carries the attestation of the log\'s NEW end (seq 1) that the hand-written reader verifies under the key the secret makes, beside the hybrid link members', !!GRANT && GRANT.v === 2 && !!GRANT.pq && GRANT.pqHead && GRANT.pqHead.seq === 1 && H2.verify('log-head', H2.headBody(DID, 1, H2.eventHash(GRANT.event)), bytesOf(GRANT.pqHead.sig), H2.keypair(H2.authoritySeed(Buffer.from(RAWA), 1)).pk) && GRANT.pqHead.head === H2.b64(H2.eventHash(GRANT.event)), GRANT && Object.keys(GRANT));
    check('grant: the old side keeps nothing (its record is as it was until the finished code comes back)', JSON.stringify(await recNow()) === JSON.stringify(rec0));
    check('grant: the reply is small enough for a link code (under 65,536 characters as a code)', !!GRANT && Buffer.from(JSON.stringify(GRANT)).toString('base64').length < 65536, GRANT && JSON.stringify(GRANT).length);

    // -- the new side: preview and refusals before its passkey is asked
    const wordsDid = (await call(B.page, (d) => window.__t.words(d), DID)).r;
    const pv = await call(B.page, (g) => window.keoIdentity.enrollPreview(g), GRANT);
    check('preview: a grant for such an identity is read and names the identity', pv.ok && pv.r.did === DID && pv.r.words.length === 8, pv);
    {
      const g = clone(GRANT); delete g.pqHead;
      const p = await call(B.page, (x) => window.keoIdentity.enrollPreview(x), g);
      check('preview: a grant with no attestation is refused in words', !p.ok && /does not carry the attestation/.test(p.err), p);
    }
    const sB0 = await B.signCount();
    const refuseComplete = async (name, edit, re) => {
      const g = clone(GRANT); edit(g);
      const r = await call(B.page, (a) => window.keoIdentity.enrollComplete(a), { grant: g, confirm: wordsDid });
      const n = await call(B.page, () => window.__t.idbCount());
      check('complete: ' + name + ' is refused in words, before the passkey is asked, and nothing is kept', !r.ok && re.test(r.err) && (await B.signCount()) === sB0 && n.ok && n.r === 0, [r, (await B.signCount()) - sB0, n]);
    };
    await refuseComplete('a grant with no attestation', (g) => { delete g.pqHead; }, /does not carry the attestation/);
    await refuseComplete('a grant with an attestation of the log BEFORE the new device (an earlier point)', (g) => { g.pqHead = clone(rec0.pqHead); }, /another point/);
    await refuseComplete('a grant whose attestation signature was changed by one bit', (g) => { g.pqHead = flipBit(g.pqHead); }, /does not verify/);
    await refuseComplete('a grant whose attestation is a list', (g) => { g.pqHead = []; }, /does not carry the attestation/);
    await refuseComplete('a grant that lists the new device with no post-quantum commitment', (g) => { delete g.event.add.device.pq; }, /no usable post-quantum key/);
    await refuseComplete('a grant that lists the new device with a commitment that is not one', (g) => { g.event.add.device.pq = 'AAAA'; }, /no usable post-quantum key/);

    // -- the real completion, on the package as built (switch on)
    const sB1 = await B.signCount();
    const done = await call(B.page, (a) => window.keoIdentity.enrollComplete(a), { grant: GRANT, confirm: wordsDid });
    const completePrompts = (await B.signCount()) - sB1;
    note('MEASURED (virtual authenticator, one run): completing the link on the new device moved its sign counter by ' + completePrompts);
    check('complete: the new device, whose switch is on as shipped, takes the identity with ONE passkey prompt and says what it did', done.ok && completePrompts === 1 && done.r.did === DID && done.r.session && done.r.done && done.r.done.did === DID, [done.ok ? 'ok' : done.err, completePrompts]);
    check('complete: the finished code carries the attestation back (the same one the grant held)', done.ok && JSON.stringify(done.r.done.pqHead) === JSON.stringify(GRANT.pqHead) && done.r.done.events.length === 1, done.ok && Object.keys(done.r.done));
    const recB = (await call(B.page, (d) => window.__t.idbGet(d), DID)).r, logB = recB ? logOfRec(recB) : null;
    check('complete: the new record keeps the attestation beside the log (one event) and a record of the new device\'s own', !!recB && JSON.stringify(recB.pqHead) === JSON.stringify(GRANT.pqHead) && recB.events.length === 1 && recB.deviceKey && recB.credentialId === REQ.request.key.id);
    const inPage = await call(B.page, async (d) => { const rec = await window.__t.idbGet(d), log = { inception: rec.inception, sigs: rec.sigs, events: rec.events, pqHead: rec.pqHead }; const v = await window.keoDid.verifyCurrent(log, d); return { ok: v.ok, err: v.error, pq: !!(v.state && v.state.pq), devices: v.ok ? v.state.devices.length : 0 }; }, DID);
    const nodeV = await kdN.verifyCurrent(logB, DID);
    check('complete: the page\'s own reader (verifyCurrent) and Node\'s run of the same code accept the new record: two devices, post-quantum state', inPage.ok && inPage.r.ok && inPage.r.pq && inPage.r.devices === 2 && nodeV.ok && nodeV.state.devices.length === 2, [inPage, nodeV.error]);
    const RAWB = (await call(B.page, (d) => window.__t.secretRaw(d), DID)).r;
    check('complete: the new device holds the SAME account secret as the old one', JSON.stringify(RAWA) === JSON.stringify(RAWB));
    const bh = byhand(logB, DID, RAWB);
    check('complete: the hand-written reader finds the authority key and BOTH devices\' commitments equal to what the secret derives, and the attestation of the new end verifying', bh.keyEqualsDerived && bh.commitmentsEqualDerived && bh.devices === 2 && bh.headVerifies, bh);
    const ps = await call(B.page, () => window.keoIdentity.pqState());
    check('complete: the new device can sign with its post-quantum key at once (the session holds it), with the switch on as shipped', ps.ok && ps.r.hasKeys === true && ps.r.switchedOn === true && ps.r.thisDeviceCanSign === true, ps);
    const dsig = await call(B.page, async (d) => window.keoIdentity.devicePq(new Uint8Array([4, 5, 6]), d, 'statement'), DID);
    const devKey = H2.keypair(H2.deviceSeed(Buffer.from(RAWB), 1, REQ.request.device.id)).pk;
    check('complete: its signature is by the key the log commits to for THIS device (hand-written reader)', dsig.ok && dsig.r.key === H2.b64(devKey) && H2.verify('statement', Buffer.from([4, 5, 6]), bytesOf(dsig.r.sig), devKey), dsig);

    // -- the old side takes the finished code: refusals first (its log must stay as it was), then the right one
    {
      const events = done.r.done.events, head = done.r.done.pqHead;
      const refuseAccept = async (name, args, re) => {
        const r = await call(A.page, (a) => window.keoIdentity.enrollAccept(a), Object.assign({ did: DID, events: clone(events) }, args));
        check('accept: ' + name + ' is refused in words and the kept log and attestation stay as they were', !r.ok && re.test(r.err) && JSON.stringify(await recNow()) === JSON.stringify(rec0), [r, ]);
      };
      await refuseAccept('a finished code with no attestation', {}, /valid attestation of its end/);
      await refuseAccept('a finished code with the attestation of the OLD end', { pqHead: clone(rec0.pqHead) }, /another point/);
      await refuseAccept('a finished code whose attestation signature was changed by one bit', { pqHead: flipBit(head) }, /does not verify/);
      await refuseAccept('a finished code whose attestation is a number', { pqHead: 5 }, /valid attestation of its end/);
      const ok1 = await call(A.page, (a) => window.keoIdentity.enrollAccept(a), { did: DID, events: clone(events), pqHead: clone(head) });
      const recA1 = await recNow();
      check('accept: the right finished code is taken: two keys listed, the log one event longer and the attestation of the new end kept beside it', ok1.ok && ok1.r.authorityKeys === 2 && recA1.events.length === 1 && JSON.stringify(recA1.pqHead) === JSON.stringify(head), ok1);
      const nA = await kdN.verifyCurrent(logOfRec(recA1), DID);
      check('accept: the old side\'s kept log verifies as the identity\'s present state (Node) and by the hand-written reader', nA.ok && byhand(logOfRec(recA1), DID, RAWA).headVerifies && byhand(logOfRec(recA1), DID, RAWA).commitmentsEqualDerived);
      const again = await call(A.page, (a) => window.keoIdentity.enrollAccept(a), { did: DID, events: clone(events) });
      check('accept: the same code a second time changes nothing and needs no attestation (nothing new)', again.ok && JSON.stringify(await recNow()) === JSON.stringify(recA1), again);
    }
    // -- after the link: both devices sign in (two prompts) and a verifier takes what they send
    {
      const stillA = await call(A.page, async (d) => window.keoIdentity.devicePq(new Uint8Array([1]), d, 'statement'), DID);
      check('after the link the old device still signs with its own key (its session was not touched)', stillA.ok && !!stillA.r && stillA.r.version === 1, stillA);
      await call(B.page, () => window.keoIdentity.signOut());
      const sI = await B.signCount();
      const si = await call(B.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
      check('the linked device signs in with TWO prompts, and its post-quantum key is usable', si.ok && (await B.signCount()) - sI === 2 && si.r.pq && si.r.pq.ok === true, [si.ok ? 'ok' : si.err, (await B.signCount()) - sI, si.ok && si.r.pq]);
      const card = await call(B.page, () => window.keoCards.exportText());
      const cm = card.ok ? helloN.cardFromText(card.r) : null;
      const cv = card.ok ? await helloN.verifyCard(cm, { audience: 'chrome-extension://' + ID_B, pin: async () => ({ status: 'new' }) }) : null;
      check('a card made by the LINKED device carries its post-quantum signature and Node\'s reader accepts it (the log lists the device with the commitment the old device made)', card.ok && !!cm.pq && cv.ok === true, [cm && Object.keys(cm), cv]);
      if (cm) { const noPq = clone(cm); delete noPq.pq; const r1 = await helloN.verifyCard(noPq, { audience: 'chrome-extension://' + ID_B, pin: async () => ({ status: 'new' }) }); check('(control) the same card without the post-quantum signature is refused', !r1.ok && /post-quantum/i.test(r1.error), r1); }
    }

    // ================================================================== 2. BACKUP and RESTORE on B (switch on)
    phase = 'restore-b';
    const ex = await call(B.page, (d) => window.keoIdentity.exportBackup({ did: d }), DID);
    check('backup: the file of the linked identity is made with no passkey asked and the reader in the page accepts it', ex.ok && ex.r.events === 1 && /^keo-identity-/.test(ex.r.name), ex);
    BACKUP_B = ex.ok ? ex.r.text : null;
    const fileObj = BACKUP_B ? JSON.parse(BACKUP_B) : {};
    check('backup: it is version 2 with exactly the fourteen members, in the format\'s order, and the attestation is the record\'s', fileObj.v === 2 && JSON.stringify(Object.keys(fileObj)) === JSON.stringify(bkN.MEMBERS_PQ) && JSON.stringify(fileObj.pqHead) === JSON.stringify((await call(B.page, (d) => window.__t.idbGet(d), DID)).r.pqHead));
    const nodeParsed = BACKUP_B ? await bkN.parse(BACKUP_B).then((r) => r, (e) => ({ err: e.message })) : null;
    check('backup: Node\'s run of the reader accepts it too, with the post-quantum state', !!nodeParsed && !nodeParsed.err && !!nodeParsed.state.pq, nodeParsed && nodeParsed.err);
    check('backup: the file holds no secret (no device key, no seed, nothing but public and wrapped members)', !/"d"|seed|secretKey|deviceKey|discoveryKey/i.test(BACKUP_B || 'x'));
    const alreadyHere = await call(B.page, (t) => window.keoIdentity.backupPreview({ text: t }), BACKUP_B);
    check('backup: a preview of the file says the identity is already on this device', alreadyHere.ok && alreadyHere.r.alreadyHere === true && /already on this device/.test(alreadyHere.r.problem), alreadyHere);

    await call(B.page, () => window.keoIdentity.signOut());
    await call(B.page, (d) => window.keoIdentity.remove({ did: d }), DID);
    check('(setup) the record is removed from B (the passkey stays in the authenticator)', (await call(B.page, () => window.__t.idbCount())).r === 0);
    const sR0 = await B.signCount();
    const refuseRestore = async (name, text, re) => {
      const r = await call(B.page, (t) => window.keoIdentity.importBackup({ text: t }), text);
      check('restore: ' + name + ' is refused in words, with no passkey asked, and nothing is kept', !r.ok && re.test(r.err) && (await B.signCount()) === sR0 && (await call(B.page, () => window.__t.idbCount())).r === 0, [r, (await B.signCount()) - sR0]);
    };
    { const o = clone(fileObj); delete o.pqHead; await refuseRestore('a file with no attestation', JSON.stringify(o), /incomplete/); }
    { const o = clone(fileObj); delete o.pqHead; o.v = 1; await refuseRestore('a version 1 file of an identity with post-quantum keys', JSON.stringify(o), /does not carry the attestation/); }
    { const o = clone(fileObj); o.pqHead = clone(rec0.pqHead); await refuseRestore('a file whose attestation covers an earlier end of the log', JSON.stringify(o), /another point/); }
    { const o = clone(fileObj); o.pqHead = flipBit(o.pqHead); await refuseRestore('a file whose attestation signature was changed by one bit', JSON.stringify(o), /does not verify/); }
    { const o = clone(fileObj); o.events = []; await refuseRestore('a file whose log was cut short under the attestation of its later end', JSON.stringify(o), /another point/); }
    const sR1 = await B.signCount();
    const rs = await call(B.page, (t) => window.keoIdentity.importBackup({ text: t }), BACKUP_B);
    const restorePrompts = (await B.signCount()) - sR1;
    note('MEASURED (virtual authenticator, one run): restoring an identity WITH post-quantum keys moved the sign counter by ' + restorePrompts);
    check('restore: the file of a post-quantum identity is restored on the package as built (switch on) with TWO passkey prompts', rs.ok && rs.r.restored === true && restorePrompts === 2 && rs.r.events === 2, [rs.ok ? 'ok' : rs.err, restorePrompts]);
    const recR = (await call(B.page, (d) => window.__t.idbGet(d), DID)).r, logR = recR ? logOfRec(recR) : null;
    const nodeR = logR ? await kdN.verifyCurrent(logR, DID) : null;
    check('restore: the restored record verifies as the present state (Node), has three devices (the old ones stay listed, a NEW one is added) and an attestation of seq 2', !!nodeR && nodeR.ok && nodeR.state.devices.length === 3 && recR.pqHead.seq === 2 && recR.events.length === 2 && recR.events[1].event.type === 'add-device', nodeR && nodeR.error);
    const bhR = byhand(logR, DID, RAWA);
    check('restore: every device\'s commitment, the NEW one included, equals what the same secret derives (hand-written reader), and the new attestation verifies under the key the secret makes', bhR.keyEqualsDerived && bhR.commitmentsEqualDerived && bhR.devices === 3 && bhR.headVerifies, bhR);
    check('restore: the new device is a NEW device key (not the one the identity had here before) and the old attestation was replaced', rs.ok && rs.r.deviceId !== REQ.request.device.id && JSON.stringify(recR.pqHead) !== JSON.stringify(recB.pqHead));
    const sRi = await B.signCount();
    const si2 = await call(B.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('restore: the restored identity signs in (two prompts) with a usable post-quantum key', si2.ok && (await B.signCount()) - sRi === 2 && si2.r.pq && si2.r.pq.ok === true, [si2.ok ? 'ok' : si2.err, si2.ok && si2.r.pq]);
    const d3 = await call(B.page, async (d) => window.keoIdentity.devicePq(new Uint8Array([7, 7]), d, 'statement'), DID);
    const restoredKey = H2.keypair(H2.deviceSeed(Buffer.from(RAWA), 1, rs.r.deviceId)).pk;
    check('restore: it signs with the key the log commits to for the NEW device (hand-written reader)', d3.ok && d3.r.key === H2.b64(restoredKey) && H2.verify('statement', Buffer.from([7, 7]), bytesOf(d3.r.sig), restoredKey), d3);
    const card2 = await call(B.page, () => window.keoCards.exportText());
    const cm2 = card2.ok ? helloN.cardFromText(card2.r) : null;
    const cv2 = card2.ok ? await helloN.verifyCard(cm2, { audience: 'chrome-extension://' + ID_B, pin: async () => ({ status: 'new' }) }) : null;
    check('restore: a card from the restored device is accepted by Node\'s reader with its post-quantum signature', card2.ok && !!cm2.pq && cv2.ok === true, [cm2 && Object.keys(cm2), cv2]);
    // an identity already here is refused before any prompt, and with the passkey gone the restore names its step
    const sRh = await B.signCount();
    const here = await call(B.page, (t) => window.keoIdentity.importBackup({ text: t }), BACKUP_B);
    check('restore: an identity that is already on this device is refused before a prompt', !here.ok && /already on this device/.test(here.err) && (await B.signCount()) === sRh, here);
    await call(B.page, () => window.keoIdentity.signOut());
    await call(B.page, (d) => window.keoIdentity.remove({ did: d }), DID);
    {
      // a backup whose wrapped secret is not the one this passkey wrapped (the right length, so the reader accepts the file): refused after the FIRST prompt, in the
      // words of the unlock step and with 'Nothing was changed', and nothing is kept
      const o = JSON.parse(BACKUP_B); o.wrappedAccountSecret = kdN.b64u(crypto.randomBytes(bkN.WRAPPED_BYTES));
      const s0 = await B.signCount();
      const sw = await call(B.page, (t) => window.keoIdentity.importBackup({ text: t }), JSON.stringify(o, null, 1));
      check('restore: a file whose wrapped secret is not the one this passkey wrapped is refused after the first prompt in words that say nothing was changed, and nothing is kept', !sw.ok && /could not open the account secret/.test(sw.err) && /Nothing was changed/.test(sw.err) && (await B.signCount()) - s0 === 1 && (await call(B.page, () => window.__t.idbCount())).r === 0, [sw, (await B.signCount()) - s0]);
    }
    await B.cdp.send('WebAuthn.clearCredentials', { authenticatorId: B.authenticatorId });
    const lost = await call(B.page, (t) => window.keoIdentity.importBackup({ text: t }), BACKUP_B);
    check('restore: with the passkey gone from the authenticator the restore is refused in words naming the step, and nothing is kept', !lost.ok && /unlocking the account secret/.test(lost.err) && (await call(B.page, () => window.__t.idbCount())).r === 0, lost);

    // ================================================================== 3. BACKUP and RESTORE on A (an identity made with keys, and one that published them later)
    phase = 'restore-a';
    await call(A.page, () => window.keoIdentity.signOut());
    const sA0 = await A.signCount();
    await call(A.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    const exA = await call(A.page, (d) => window.keoIdentity.exportBackup({ did: d }), DID);
    const objA = exA.ok ? JSON.parse(exA.r.text) : {};
    check('backup (A): the identity that was made with keys and linked once is version 2 with the attestation of seq 1', exA.ok && objA.v === 2 && objA.pqHead.seq === 1 && objA.events.length === 1, exA.ok ? [objA.v, objA.pqHead && objA.pqHead.seq] : exA);
    await call(A.page, () => window.keoIdentity.signOut());
    await call(A.page, (d) => window.keoIdentity.remove({ did: d }), DID);
    const sA1 = await A.signCount();
    const rA = await call(A.page, (t) => window.keoIdentity.importBackup({ text: t }), exA.r && exA.r.text);
    const recRA = (await call(A.page, (d) => window.__t.idbGet(d), DID)).r;
    const vRA = recRA ? await kdN.verifyCurrent(logOfRec(recRA), DID) : null;
    check('restore (A): restored with two prompts, two events, an attestation of seq 2 that verifies, and every commitment equal to what the secret derives', rA.ok && (await A.signCount()) - sA1 === 2 && vRA && vRA.ok && recRA.pqHead.seq === 2 && byhand(logOfRec(recRA), DID, RAWA).commitmentsEqualDerived, [rA.ok ? 'ok' : rA.err, vRA && vRA.error]);

    // an identity made WITHOUT keys that publishes `set-pq` later
    await A.page.evaluate(() => window.__pqSwitch(false));
    const upg = await call(A.page, () => window.keoIdentity.create({ label: 'Upgrader' }));
    const UID = upg.ok ? upg.r.did : null;
    await call(A.page, () => window.keoIdentity.signOut());
    await call(A.page, (d) => window.keoIdentity.signIn({ did: d }), UID);
    await A.page.evaluate(() => window.__pqSwitch(true));
    const pub = await call(A.page, (d) => window.keoIdentity.publishPq({ did: d }), UID);
    check('(setup) an identity made without keys publishes them (set-pq)', upg.ok && pub.ok && pub.r.published === true, [upg.ok, pub]);
    const RAWU = (await call(A.page, (d) => window.__t.secretRaw(d), UID)).r;
    const exU = await call(A.page, (d) => window.keoIdentity.exportBackup({ did: d }), UID);
    const objU = exU.ok ? JSON.parse(exU.r.text) : {};
    check('backup (A): an identity that published `set-pq` later is written as version 2 with its attestation', exU.ok && objU.v === 2 && !objU.inception.state.pq && objU.events.some((e) => e.event.type === 'set-pq') && !!objU.pqHead, exU.ok ? [objU.v, Object.keys(objU)] : exU);
    await call(A.page, () => window.keoIdentity.signOut());
    await call(A.page, (d) => window.keoIdentity.remove({ did: d }), UID);
    const sU1 = await A.signCount();
    const rU = await call(A.page, (t) => window.keoIdentity.importBackup({ text: t }), exU.r && exU.r.text);
    const recU = (await call(A.page, (d) => window.__t.idbGet(d), UID)).r;
    const vU = recU ? await kdN.verifyCurrent(logOfRec(recU), UID) : null;
    check('restore (A): that identity is restored too (two prompts, the new device carries a commitment, the new end is attested)', rU.ok && (await A.signCount()) - sU1 === 2 && vU && vU.ok && !!vU.state.pq && byhand(logOfRec(recU), UID, RAWU).commitmentsEqualDerived && byhand(logOfRec(recU), UID, RAWU).headVerifies, [rU.ok ? 'ok' : rU.err, vU && vU.error]);
    await A.page.evaluate(() => window.__pqSwitch(false));
    check('(setup) the page raised no error through the link, backup and restore parts', errors.length === 0, errors.slice(0, 5));
  } finally { await A.ctx.close(); await B.ctx.close(); }

  // ================================================================== 4. FAULTY MAKERS (a third browser on origin A's package, and B again)
  phase = 'faults';
  const F = await launch(HOOK, 'profile-f'), B2 = await launch(EXT_B, 'profile-b2');
  try {
    await F.page.goto(`chrome-extension://${ID_A}/start.html#guest`);
    await B2.page.goto(`chrome-extension://${ID_B}/start.html#guest`);
    await sleep(3500);
    await F.page.evaluate(installHelpers); await B2.page.evaluate(installHelpers);
    await F.page.evaluate(() => { window.__pqSwitch(true); window.__fault = { createKey: true }; });
    const bad = await call(F.page, () => window.keoIdentity.create({ label: 'Faulty' }));
    const BADID = bad.ok ? bad.r.did : null;
    await F.page.evaluate(() => { window.__fault = {}; });
    const badRec = (await call(F.page, (d) => window.__t.idbGet(d), BADID)).r;
    const badV = badRec ? await kdN.verifyCurrent(logOfRec(badRec), BADID) : null;
    check('(setup) an identity whose log names a post-quantum key that its secret does NOT make is made, and every reader accepts its log (nothing in the log can show it)', bad.ok && badV && badV.ok === true, [bad.ok ? 'ok' : bad.err, badV && badV.error]);
    const badRaw = (await call(F.page, (d) => window.__t.secretRaw(d), BADID)).r;
    check('(setup) and the hand-written reader confirms the key is not the one the secret makes', byhand(logOfRec(badRec), BADID, badRaw).keyEqualsDerived === false);
    const exBad = await call(F.page, (d) => window.keoIdentity.exportBackup({ did: d }), BADID);
    check('(setup) its backup file is written and read (the reader cannot know)', exBad.ok && JSON.parse(exBad.r.text).v === 2, exBad);

    // link from the faulty identity: refused after the first prompt, before the second
    const rqF = await call(F.page, () => window.keoIdentity.enrollRequest({ label: 'Own request' }));
    const sF0 = await F.signCount();
    const gF = await call(F.page, (a) => window.keoIdentity.enrollGrant(a), { did: BADID, request: rqF.r.request, confirm: rqF.r.words.join(' ') });
    check('grant: an identity whose secret does not make its post-quantum key is refused in words after the FIRST prompt and before the second (exactly one prompt)', !gF.ok && /not the one its account secret makes/.test(gF.err) && (await F.signCount()) - sF0 === 1, [gF, (await F.signCount()) - sF0]);
    await call(F.page, () => window.keoIdentity.enrollCancel());

    // restore of the faulty identity: same, and nothing is written
    await call(F.page, () => window.keoIdentity.signOut());
    await call(F.page, (d) => window.keoIdentity.remove({ did: d }), BADID);
    const sF1 = await F.signCount();
    const rF = await call(F.page, (t) => window.keoIdentity.importBackup({ text: t }), exBad.r && exBad.r.text);
    check('restore: a backup of such an identity is refused in words after the FIRST prompt and before the second (exactly one prompt), and nothing is kept', !rF.ok && /does not make the post-quantum key/.test(rF.err) && (await F.signCount()) - sF1 === 1 && (await call(F.page, () => window.__t.idbCount())).r === 0, [rF, (await F.signCount()) - sF1]);

    // a granting device that lists a commitment its secret does not make: the NEW side refuses after its own passkey and keeps nothing
    const good = await call(F.page, () => window.keoIdentity.create({ label: 'Good' }));
    const GID = good.ok ? good.r.did : null;
    check('(setup) an honest identity with keys is made on the faulty-maker package', good.ok && !!(await call(F.page, (d) => window.__t.idbGet(d), GID)).r.inception.state.pq, good);
    await call(F.page, () => window.keoIdentity.signOut());
    await call(F.page, (d) => window.keoIdentity.signIn({ did: d }), GID);
    const rqG = await call(B2.page, () => window.keoIdentity.enrollRequest({ label: 'Third' }));
    await F.page.evaluate(() => { window.__fault = { grantCommit: true }; });
    const grG = await call(F.page, (a) => window.keoIdentity.enrollGrant(a), { did: GID, request: rqG.r.request, confirm: rqG.r.words.join(' ') });
    await F.page.evaluate(() => { window.__fault = {}; });
    check('(setup) that device makes a grant that lists a well-formed commitment the secret does not make (the old side cannot tell)', grG.ok && grG.r.event.add.device.pq === kdN.b64u(await kdN.sha256(new Uint8Array(32))), grG.ok ? grG.r.event.add.device : grG);
    const wordsG = (await call(B2.page, (d) => window.__t.words(d), GID)).r;
    const sB20 = await B2.signCount();
    const cG = grG.ok ? await call(B2.page, (a) => window.keoIdentity.enrollComplete(a), { grant: grG.r, confirm: wordsG }) : null;
    check('complete: a grant that lists this device with a commitment this device\'s secret does not make is refused in words AFTER the passkey (the secret only comes then) and nothing is kept', !!cG && !cG.ok && /does not make|that this device\'s secret does not make/.test(cG.err) && (await B2.signCount()) - sB20 === 1 && (await call(B2.page, () => window.__t.idbCount())).r === 0, [cG, (await B2.signCount()) - sB20]);
    await call(B2.page, () => window.keoIdentity.enrollCancel());
    check('(setup) the page raised no error in the faults part', errors.length === 0, errors.slice(0, 5));
  } finally { await F.ctx.close(); await B2.ctx.close(); }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
