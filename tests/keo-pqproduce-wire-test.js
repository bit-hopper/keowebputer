// The PRODUCING half of the post-quantum signature layer IN THE SHELL PAGE (shell/keo-identity.js: PQ_PRODUCE_ENABLED, create, signIn, hostCertificate,
// publishPq, publishMailKey, devicePq, the session's sealed key; the five places that send a signed message; shell/keo-wiki.js and keo-cxwrite.js copying the
// own log with its attestation). The format and the verifiers are tested elsewhere (test:pq, test:pqverify, keo-pqverify-wire-test.js); this is what only a
// real extension page, a passkey ceremony and a real host can show.
// Usage: [KEO_HEADLESS=1] node tests/keo-pqproduce-wire-test.js <repo root> <package folder, built as it is: the switch OFF> <work dir> <keo-server folder>
//        (headed unless KEO_HEADLESS=1; use a FRESH work dir each run)
// Parts, each a browser with the package loaded and a virtual authenticator with PRF (a virtual one proves nothing about prompts or focus):
//   A  the package as built (switch OFF): nothing is produced. An identity has no post-quantum member of any kind, publishing is refused with no passkey asked,
//      a card has no `pq`, sign-in asks ONE prompt. The identity is kept for part C.
//   B  a copy with the switch ON (the test edits one line and checks the edit was made): a NEW identity carries its keys in its inception and its attestation,
//      checked by the shell's own readers, by Node's run of the same code AND by tests/pq-byhand.js (a second hand-written implementation of the written
//      format that shares only the signature primitive); the keys equal the ones the secret makes by that implementation; no secret half is on the disk
//      (with a control); signing in asks TWO prompts and the certificate verifies; the key survives a reload (sealed seed) without a prompt; a card,
//      a wiki edit and a host's claim each carry the device's post-quantum signature (a control takes it away); a link grant is made with two prompts and carries the attestation of the new end of the log (the whole of link, restore and backup is in keo-pqlink-wire-test.js).
//   C  the same copy on the profile of part A: an identity made WITHOUT keys publishes `set-pq` (two prompts, the log and its attestation verify by every
//      reader, the commitments equal the keys the secret makes), a second publication is refused, the old session's certificate is classical and is refused by
//      a verifier until a new sign-in.
//   E  a copy with the switch on AND the mail key out of the inception: publishing the mail key moves the log's end, and the attestation moves with it.
// NOT shown: a real authenticator (prompt counts are the virtual one's sign counter), a headed run unless run headed, the peer connection and the local-network
// dial carrying `pq` (no browser here connects two devices; they are covered only by what the page's own message-building code is, and by a source check),
// `via` certificates, a log that moved while the passkey was asked, a clock moved on purpose in publishPq, rotation to a second key version.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-pqproduce-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const pqN = require(path.join(REPO, 'shell', 'keo-pq.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const H2 = require('./pq-byhand.js');
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const note = (s) => console.log('NOTE ' + s);
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

// the lines the test turns over in COPIES; each must be there exactly once
const FLAGS = {
  // `pq`: on from the start. `pqHook`: off, with a setter the test calls (window.__pqSwitch) so that one browser, one virtual authenticator and one
  // profile can make an identity WITHOUT keys and then turn the switch on (a virtual authenticator forgets its passkeys when the browser closes).
  pq: ['var PQ_PRODUCE_ENABLED = false;', 'var PQ_PRODUCE_ENABLED = true;'],
  pqHook: ['var PQ_PRODUCE_ENABLED = false;', 'var PQ_PRODUCE_ENABLED = false; window.__pqSwitch = function (on) { PQ_PRODUCE_ENABLED = !!on; };'],
  mailPublish: ['var MAIL_KEY_PUBLISH_ENABLED = false;', 'var MAIL_KEY_PUBLISH_ENABLED = true;'],
  mailInception: ['var MAIL_KEY_IN_INCEPTION = true;', 'var MAIL_KEY_IN_INCEPTION = false;']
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
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`].concat(local ? [] : ['--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND']) }, headless ? { channel: 'chromium' } : {}));
  // the page's clock can be moved (window.__skew), as in the other identity tests
  await ctx.addInitScript(() => {
    const Real = Date; window.__skew = 0;
    class Skewed extends Real { constructor(...a) { if (a.length === 0) super(Real.now() + window.__skew); else super(...a); } static now() { return Real.now() + window.__skew; } }
    window.Date = Skewed;
  });
  await sleep(2500);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('[' + phase + '] PAGEERROR ' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|beforeunload/.test(m.text())) errors.push('[' + phase + '] console: ' + m.text().slice(0, 200)); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
  return { ctx, page, signCount, cdp, authenticatorId };
}

// Helpers the tests call from inside the shell page: they read the page's own databases and unlock the secret the way a person's passkey does. None of it is product code.
function installHelpers() {
  const kd = window.keoDid;
  const idb = (mode, fn) => new Promise((res, rej) => { const q = indexedDB.open('keo-identities'); q.onsuccess = () => { const db = q.result, tx = db.transaction('identities', mode); let out; try { out = fn(tx.objectStore('identities')); } catch (e) { db.close(); return rej(e); } tx.oncomplete = () => { db.close(); res(out && 'result' in out ? out.result : undefined); }; tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); }; }; q.onerror = () => rej(q.error); });
  const secretWith = async (did, extractable) => {
    const rec = await window.__t.idbGet(did);
    const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: kd.unb64u(rec.credentialId) }],
      userVerification: 'required', extensions: { prf: { eval: { first: new TextEncoder().encode('keo-unlock-v1') } } } } });
    const kek = await crypto.subtle.importKey('raw', new Uint8Array(a.getClientExtensionResults().prf.results.first), 'AES-KW', false, ['wrapKey', 'unwrapKey']);
    return crypto.subtle.unwrapKey('raw', kd.unb64u(rec.wrappedAccountSecret), kek, 'AES-KW', { name: 'HMAC', hash: 'SHA-256' }, extractable, ['sign']);
  };
  // every byte the page's databases hold, as one string in two spellings (base64url and hex), for a scan: keys that cannot be read (non-extractable) are skipped
  const dumpAll = async () => {
    const b64 = (u) => kd.b64u(u), hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
    let out = '';
    const walk = (v, depth) => {
      if (depth > 12 || v === null || v === undefined) return;
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (ArrayBuffer.isView(v)) { const u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); out += '\n' + b64(u) + '\n' + hex(u); return; }
      if (typeof v === 'string') { out += '\n' + v; return; }
      if (typeof v === 'object' && !(v instanceof CryptoKey)) for (const k of Object.keys(v)) walk(v[k], depth + 1);
    };
    for (const info of await indexedDB.databases()) {
      const db = await new Promise((res, rej) => { const q = indexedDB.open(info.name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      try { for (const name of Array.from(db.objectStoreNames)) { const all = await new Promise((res, rej) => { const t = db.transaction(name), r = t.objectStore(name).getAll(); t.oncomplete = () => res(r.result); t.onerror = () => rej(t.error); }); walk(all, 0); } } finally { db.close(); }
    }
    return out;
  };
  window.__t = {
    idbGet: (did) => idb('readonly', (s) => s.get(did)),
    secretOf: (did) => secretWith(did, false),
    secretRaw: async (did) => Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', await secretWith(did, true)))),
    dumpAll, plain: (j) => ({ kty: j.kty, crv: j.crv, x: j.x, y: j.y })
  };
}
const logOfRec = (rec) => { const l = { inception: rec.inception, sigs: rec.sigs, events: rec.events || [] }; if (rec.pqHead !== undefined) l.pqHead = rec.pqHead; return l; };
const bytesOf = (b64) => Buffer.from(kdN.unb64u(b64));
// A second reader of what the page produced: tests/pq-byhand.js, with its own base64url, canonical JSON, hashing and key derivation.
function byhandChecks(log, did, rawSecret, label) {
  const out = {};
  const st = log.inception.state, secret = Buffer.from(rawSecret);
  const apk = H2.keypair(H2.authoritySeed(secret, 1)).pk;
  const hasPq = !!(st.pq || (log.events || []).some((e) => e.event.type === 'set-pq'));
  const setEv = (log.events || []).filter((e) => e.event.type === 'set-pq')[0];
  const pq = setEv ? { key: setEv.event.set.key, version: setEv.event.set.version } : st.pq;
  out.hasPq = hasPq;
  out.keyEqualsDerived = hasPq && H2.b64(apk) === pq.key;
  // the commitments for every device the log lists, equal to SHA-256 of the key the secret makes for that id
  const cm = setEv ? Object.fromEntries(setEv.event.set.devices.map((d) => [d.id, d.pq])) : Object.fromEntries(st.devices.map((d) => [d.id, d.pq]));
  out.commitmentsEqualDerived = hasPq && Object.keys(cm).length > 0 && Object.keys(cm).every((id) => cm[id] === H2.commitment(H2.keypair(H2.deviceSeed(secret, 1, id)).pk));
  const last = log.events && log.events.length ? log.events[log.events.length - 1].event : log.inception;
  if (log.pqHead) {
    const h = log.pqHead, hb = H2.headBody(did, log.events.length ? last.seq : 0, H2.eventHash(last));
    out.headVerifies = h.seq === (log.events.length ? last.seq : 0) && h.head === H2.b64(H2.eventHash(last)) && H2.verify('log-head', hb, bytesOf(h.sig), apk);
  } else out.headVerifies = false;
  if (setEv) out.setProof = H2.verify('set-pq', H2.eventHash(setEv.event), bytesOf(setEv.sigs.pq.sig), bytesOf(setEv.event.set.key));
  else if (log.sigs.pq) out.inceptionProof = H2.verify('inception', H2.eventHash(log.inception), bytesOf(log.sigs.pq.sig), bytesOf(st.pq.key));
  return out;
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT));
  const ID = idOfPackage(EXT);
  const ON = path.join(WORK, 'pkg-hook'), ON2 = path.join(WORK, 'pkg-on-nomail');
  fs.cpSync(EXT, ON, { recursive: true }); flip(ON, ['pqHook']);
  fs.cpSync(EXT, ON2, { recursive: true }); flip(ON2, ['pq', 'mailPublish', 'mailInception']);
  note('copies: ' + ON + ' (switch off at load, turned on by the test through a setter it adds), ' + ON2 + ' (switch on, mail key out of the inception and publishing on)');
  const host = await start({ dataDir: path.join(WORK, 'pqp-host'), dev: true, port: 0 });
  let createPromptsA = null;

  try {
    // ================================================================== A: the package as built
    phase = 'A';
    {
      const A = await launch(EXT, 'profile-a');
      try {
        await A.page.goto(`chrome-extension://${ID}/start.html#guest`);
        await sleep(3000);
        await A.page.evaluate(installHelpers);
        const fns = await call(A.page, () => ({ pub: typeof window.keoIdentity.publishPq, dev: typeof window.keoIdentity.devicePq, st: typeof window.keoIdentity.pqState, pq: typeof window.keoPq, sig: typeof window.keoPqsig }));
        check('the three functions are in the page, with the library loaded', fns.ok && fns.r.pub === 'function' && fns.r.dev === 'function' && fns.r.st === 'function' && fns.r.pq === 'object' && fns.r.sig === 'object', fns);
        const s0 = await A.signCount();
        const made = await call(A.page, () => window.keoIdentity.create({ label: 'Pq A' }));
        const s1 = await A.signCount();
        check('an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did) && made.r.session, made);
        const CIDA = made.r.did;
        createPromptsA = s1 - s0;
        note('MEASURED (virtual authenticator, one run): creating an identity with the switch OFF moved the authenticator\'s sign counter by ' + createPromptsA);
        const rec = await call(A.page, (d) => window.__t.idbGet(d), CIDA);
        const log = rec.ok ? logOfRec(rec.r) : null;
        check('the new identity has NO post-quantum member of any kind: no state.pq, no commitment on its device, no sigs.pq, no pqHead', rec.ok && log.inception.state.pq === undefined && log.inception.state.devices.every((d) => d.pq === undefined) && log.sigs.pq === undefined && log.pqHead === undefined, rec.ok && Object.keys(log));
        const ps = await call(A.page, () => window.keoIdentity.pqState());
        check('pqState says: not switched on, no keys, nothing to publish, this device cannot sign post-quantum', ps.ok && ps.r.switchedOn === false && ps.r.hasKeys === false && ps.r.canPublish === false && ps.r.thisDeviceCanSign === false, ps);
        const before = await A.signCount();
        const pub = await call(A.page, (d) => window.keoIdentity.publishPq({ did: d }), CIDA);
        check('publishing is refused in words with no passkey asked', !pub.ok && /not switched on/.test(pub.err) && (await A.signCount()) === before, pub);
        const dp = await call(A.page, async (d) => window.keoIdentity.devicePq(new Uint8Array([1, 2, 3]), d, 'statement'), CIDA);
        check('devicePq gives nothing for an identity with no keys', dp.ok && dp.r === null, dp);
        const card = await call(A.page, async () => window.keoCards.exportText());
        const cm = card.ok ? helloN.cardFromText(card.r) : null;
        const cv = card.ok ? await helloN.verifyCard(cm, { audience: 'chrome-extension://' + ID, pin: async () => ({ status: 'new' }) }) : null;
        check('a card carries no `pq` and is accepted by Node\'s reader as it always was', card.ok && cm.pq === undefined && cv.ok === true, [card, cv]);
        await call(A.page, () => window.keoIdentity.signOut());
        const sA = await A.signCount();
        const si = await call(A.page, (d) => window.keoIdentity.signIn({ did: d }), CIDA);
        check('signing in asks ONE passkey prompt, exactly as before', si.ok && (await A.signCount()) - sA === 1 && si.r.pq === undefined, si.ok ? [(await A.signCount()) - sA, si.r.pq] : si);
      } finally { await A.ctx.close(); }
    }

    // ================================================================== B: the switch on, a new identity
    phase = 'B';
    let DIDB = null, RAWB = null, HOSTB = null;
    {
      const B = await launch(ON, 'profile-b', true);
      try {
        await B.page.goto(`chrome-extension://${ID}/start.html#guest`);
        await sleep(3000);
        await B.page.evaluate(installHelpers);
        check('(setup) the copy\'s setter is there', await B.page.evaluate(() => typeof window.__pqSwitch === 'function'));
        await B.page.evaluate(() => window.__pqSwitch(true));
        const s0 = await B.signCount();
        const made = await call(B.page, () => window.keoIdentity.create({ label: 'Pq B' }));
        const createPrompts = (await B.signCount()) - s0;
        check('a new identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did) && made.r.session, made);
        DIDB = made.r.did;
        check('creating moves the authenticator\'s sign counter exactly as much as with the switch off (no extra prompt)', createPrompts === createPromptsA, [createPrompts, createPromptsA]);
        const rec = (await call(B.page, (d) => window.__t.idbGet(d), DIDB)).r;
        const log = logOfRec(rec);
        const st = log.inception.state;
        check('its inception names the authority key (version 1, ml-dsa-44, 1312 bytes) and commits to the device key (43 characters)', st.pq && st.pq.v === 1 && st.pq.alg === 'ml-dsa-44' && st.pq.version === 1 && bytesOf(st.pq.key).length === 1312 && st.devices.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(st.devices[0].pq), st.pq);
        check('...with the possession proof sigs.pq and the attestation pqHead of the log\'s end (seq 0)', !!log.sigs.pq && !!log.pqHead && log.pqHead.seq === 0, [!!log.sigs.pq, log.pqHead]);
        // three readers: the page's own, Node's run of the same code, and the hand-written second implementation
        const inPage = await call(B.page, async (d) => {
          const kd = window.keoDid, rec = await window.__t.idbGet(d), log = { inception: rec.inception, sigs: rec.sigs, events: rec.events || [], pqHead: rec.pqHead };
          const v = await kd.verifyLog(log, d), cur = await kd.verifyCurrent(log), head = await window.keoPq.verifyHead(log, d, v.state && v.state.pq);
          return { ok: v.ok, current: cur.ok, head: head, did: v.did };
        }, DIDB);
        check('the page\'s own readers accept it: verifyLog, verifyCurrent and the head attestation', inPage.ok && inPage.r.ok && inPage.r.current && inPage.r.head === null && inPage.r.did === DIDB, inPage);
        const nv = await kdN.verifyLog(log, DIDB), nc = await kdN.verifyCurrent(log), nh = await pqN.verifyHead(log, DIDB, nv.state && nv.state.pq);
        check('...Node\'s run of the same code agrees', nv.ok && nc.ok && nh === null, [nv.error, nc.error, nh]);
        RAWB = (await call(B.page, (d) => window.__t.secretRaw(d), DIDB)).r;
        const bh = byhandChecks(log, DIDB, RAWB);
        check('...and the hand-written second implementation verifies the possession proof and the attestation under the keys it derives from the SAME secret', bh.hasPq && bh.keyEqualsDerived && bh.commitmentsEqualDerived && bh.headVerifies && bh.inceptionProof === true, bh);

        // the session holds this device's key; its signature verifies by both readers
        const ps = await call(B.page, () => window.keoIdentity.pqState());
        check('pqState says: switched on, keys present (version 1), this device can sign, nothing to publish', ps.ok && ps.r.switchedOn === true && ps.r.hasKeys === true && ps.r.version === 1 && ps.r.canPublish === false && ps.r.thisDeviceCanSign === true, ps);
        const bytes = [9, 8, 7, 6, 5];
        const dsig = await call(B.page, async (a) => window.keoIdentity.devicePq(new Uint8Array(a.bytes), a.did, 'statement'), { bytes, did: DIDB });
        const devKey = H2.keypair(H2.deviceSeed(Buffer.from(RAWB), 1, st.devices[0].id)).pk;
        check('the device\'s signature is by the key the secret makes for this device (hand-written reader), under the purpose it was asked for', dsig.ok && dsig.r.key === H2.b64(devKey) && H2.verify('statement', Buffer.from(bytes), bytesOf(dsig.r.sig), devKey) && !H2.verify('wiki', Buffer.from(bytes), bytesOf(dsig.r.sig), devKey), dsig);
        const wrong = await call(B.page, async (a) => window.keoIdentity.devicePq(new Uint8Array(a.bytes), a.did, 'not-a-purpose'), { bytes, did: DIDB });
        check('a purpose that is not one is refused', !wrong.ok && /purpose/.test(wrong.err), wrong);
        const other = await call(B.page, async (a) => window.keoIdentity.devicePq(new Uint8Array(a.bytes), 'did:keo:somebody-else', 'statement'), { bytes });
        check('asking for another identity than the signed-in one is refused', !other.ok && /changed/.test(other.err), other);

        // no secret half on the disk (with a control: the scan DOES find a seed that is written there)
        const seeds = [H2.deviceSeed(Buffer.from(RAWB), 1, st.devices[0].id), H2.authoritySeed(Buffer.from(RAWB), 1)];
        const sks = [H2.keypair(seeds[0]).sk, H2.keypair(seeds[1]).sk];
        // a secret key of this scheme begins with the public key's first 32 bytes (rho), so the needle for it is its bytes 32 to 64 (K, secret); a seed is wholly secret
        const needles = [].concat(seeds.map((b) => Buffer.from(b)), sks.map((b) => Buffer.from(b).subarray(32, 64))).map((b) => [H2.b64(b), b.toString('hex')]).flat();
        const dump = await call(B.page, () => window.__t.dumpAll());
        check('the databases hold neither the device seed, the authority seed nor either secret key (scanned in both spellings)', dump.ok && dump.r.length > 1000 && needles.every((n) => !dump.r.includes(n)), dump.ok ? needles.filter((n) => dump.r.includes(n)) : dump);
        const ctl = await call(B.page, async (hex) => {
          const q = indexedDB.open('keo-pq-control', 1); await new Promise((res) => { q.onupgradeneeded = () => q.result.createObjectStore('x'); q.onsuccess = res; });
          const db = q.result; await new Promise((res) => { const t = db.transaction('x', 'readwrite'); t.objectStore('x').put({ seed: Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16)) }, 1); t.oncomplete = res; }); db.close();
          return window.__t.dumpAll();
        }, Buffer.from(seeds[0]).toString('hex'));
        check('(control) the scan finds a seed that is written to a database', ctl.ok && ctl.r.includes(needles[0]) && ctl.r.includes(needles[1]), ctl.ok && ctl.r.length);
        await call(B.page, () => new Promise((res) => { const q = indexedDB.deleteDatabase('keo-pq-control'); q.onsuccess = q.onerror = q.onblocked = () => res(); }));

        // a reload: the session comes back, the key from its sealed seed, no prompt
        const sR = await B.signCount();
        // start.html#guest never resumes (keo-gate.js), so go to the page without the hash: the tab's session id is in this tab's sessionStorage
        await B.page.goto(`chrome-extension://${ID}/start.html`); await sleep(3500);
        await B.page.evaluate(installHelpers);
        const back = await call(B.page, async (d) => { const s = await window.keoIdentity.current(); const p = await window.keoIdentity.pqState(); const x = await window.keoIdentity.devicePq(new Uint8Array([1]), d, 'statement'); return { did: s && s.did, can: p.thisDeviceCanSign, keyOk: !!x && x.version === 1 }; }, DIDB);
        check('after a reload the session is back and still signs with the key (the sealed seed), with no passkey asked', back.ok && back.r.did === DIDB && back.r.can && back.r.keyOk && (await B.signCount()) === sR, back);
        const rs = await call(B.page, async () => { const db = await new Promise((res, rej) => { const q = indexedDB.open('keo-session'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
          try { return await new Promise((res, rej) => { const t = db.transaction('s'), r = t.objectStore('s').getAll(); t.oncomplete = () => res(r.result.map((x) => ({ keys: Object.keys(x), pq: x.pq && Object.keys(x.pq), sealed: x.pq && x.pq.sealed && Object.keys(x.pq.sealed) }))); t.onerror = () => rej(t.error); }); } finally { db.close(); } });
        check('the saved session record holds only a sealed seed (iv, ct) for the key, and the words', rs.ok && rs.r.length === 1 && rs.r[0].pq.slice().sort().join() === 'deviceId,problem,sealed,version' && rs.r[0].sealed.slice().sort().join() === 'ct,iv', rs);

        // sign out and in: TWO prompts, a certificate that carries the post-quantum signature
        await call(B.page, () => window.keoIdentity.signOut());
        const after = await call(B.page, async (d) => window.keoIdentity.devicePq(new Uint8Array([1]), d, 'statement'), DIDB);
        check('after sign-out nothing can sign', !after.ok && /changed/.test(after.err), after);
        const sI = await B.signCount();
        const si = await call(B.page, (d) => window.keoIdentity.signIn({ did: d }), DIDB);
        const signInPrompts = (await B.signCount()) - sI;
        note('MEASURED (virtual authenticator, one run): signing in to an identity WITH post-quantum keys made ' + signInPrompts + ' signing prompts');
        check('signing in asks TWO passkey prompts', si.ok && signInPrompts === 2, [si.ok, signInPrompts, si.err]);
        check('...and reports the key (version 1, usable)', si.ok && si.r.pq && si.r.pq.version === 1 && si.r.pq.ok === true && si.r.secretNonExtractable === true, si.ok && si.r.pq);
        const cert = si.ok ? si.r.session.cert : null;
        const folded = await kdN.verifyLog(log, DIDB);
        check('the certificate carries cert.pq and the verifier\'s own check of it passes', !!cert && !!cert.pq && (await pqN.certPqError(cert, folded.state.pq)) === null, cert && Object.keys(cert));
        const stripped = cert ? Object.assign({}, cert) : null; if (stripped) delete stripped.pq;
        check('(control) the same certificate without cert.pq is refused by that check, so the check is not vacuous', !!stripped && /no post-quantum signature/.test(await pqN.certPqError(stripped, folded.state.pq)), stripped && await pqN.certPqError(stripped, folded.state.pq));
        const ass = cert ? await kdN.verifyAssertion(Object.assign({ keyId: rec.credentialId }, cert.assertion), folded.state.authority.keys[0].jwk, await kdN.eventHash(Object.assign({}, cert, { assertion: undefined }))) : false;
        check('the passkey\'s assertion covers the certificate WITH cert.pq inside (the way a build from before this layer still checks it)', ass === true, ass);

        // a card (the same message-building code the connection uses for the card it sends)
        const card = await call(B.page, async () => window.keoCards.exportText());
        const cm = card.ok ? helloN.cardFromText(card.r) : null;
        const opts = { audience: 'chrome-extension://' + ID, pin: async () => ({ status: 'new' }) };
        const cv = card.ok ? await helloN.verifyCard(cm, opts) : null;
        check('a card carries the device\'s post-quantum signature, and Node\'s reader accepts it', card.ok && !!cm.pq && cv.ok === true, [cm && Object.keys(cm), cv]);
        if (cm) {
          const noPq = JSON.parse(JSON.stringify(cm)); delete noPq.pq;
          const r1 = await helloN.verifyCard(noPq, opts);
          check('(control) the same card without it is refused in words about post-quantum signatures', !r1.ok && /post-quantum/i.test(r1.error), r1);
        }

        // a wiki edit through the real page operations: the store judges it, and an identity with keys needs the device's pq signature on it
        const wiki = await call(B.page, async () => {
          const pages = window.keoWiki.pages(), o = await pages.open({ name: 'pqnotes' }), Y = window.keoYjs;
          const doc = new Y.Doc(); doc.clientID = o.clientId; const sv = Y.encodeStateVector(doc), x = new Y.XmlText(), p = new Y.XmlElement('paragraph');
          x.insert(0, 'a word'); p.insert(0, [x]); doc.getXmlFragment('prosemirror').insert(0, [p]);
          const a = await pages.edit({ session: o.session, n: 0, update: Y.encodeStateAsUpdate(doc, sv) });
          return { status: a.status, saved: a.saved, error: a.error };
        });
        check('a wiki edit made by an identity with keys is accepted by the store (which refuses one with no post-quantum signature)', wiki.ok && wiki.r.status === 'accepted' && wiki.r.saved === true, wiki);
        const wikiCtl = await call(B.page, async () => {
          const real = window.keoIdentity.devicePq; window.keoIdentity.devicePq = async () => null;
          try {
            const pages = window.keoWiki.pages(), o = await pages.open({ name: 'pqctl' }), Y = window.keoYjs;
            const doc = new Y.Doc(); doc.clientID = o.clientId; const sv = Y.encodeStateVector(doc), x = new Y.XmlText(), p = new Y.XmlElement('paragraph');
            x.insert(0, 'a word'); p.insert(0, [x]); doc.getXmlFragment('prosemirror').insert(0, [p]);
            const a = await pages.edit({ session: o.session, n: 0, update: Y.encodeStateAsUpdate(doc, sv) });
            return { status: a.status, saved: a.saved, error: a.error };
          } finally { window.keoIdentity.devicePq = real; }
        });
        check('(control) with the post-quantum signature taken away the same kind of edit is NOT accepted', wikiCtl.ok && wikiCtl.r.saved !== true && wikiCtl.r.status !== 'accepted', wikiCtl);

        // a host: the claim is a statement with a certificate for that host, and a real host's own verifier judges both
        HOSTB = host.host;
        const sH = await B.signCount();
        const hctl = await call(B.page, async (h) => {
          const real = window.keoIdentity.devicePq; window.keoIdentity.devicePq = async () => null;
          try { await window.keoHostClient.claim({ name: 'ctrl', host: h }); return { claimed: true }; } catch (e) { return { claimed: false, err: e.message }; } finally { window.keoIdentity.devicePq = real; }
        }, HOSTB);
        const ctlPrompts = (await B.signCount()) - sH;
        check('(control) a claim whose statement has no post-quantum signature is refused by the real host, in words about post-quantum signatures', hctl.ok && hctl.r.claimed === false && /post-quantum/i.test(hctl.r.err || ''), hctl);
        const sC = await B.signCount();
        const cl = await call(B.page, async (h) => { const r = await window.keoHostClient.claim({ name: 'alice', host: h }); return { address: r.address || (r.record && r.record.address) || null, keys: Object.keys(r) }; }, HOSTB);
        const hostPrompts = (await B.signCount()) - sC;
        note('MEASURED (virtual authenticator, one run): the first statement to a host (the refused control) moved the sign counter by ' + ctlPrompts + '; the accepted claim after it by ' + hostPrompts);
        check('a claim with a post-quantum statement and certificate is accepted by the real host', cl.ok && /alice@/.test(String(cl.r.address)), cl);
        check('the host certificate cost two passkey prompts (one to unlock the secret, one to sign), made by the first statement to this host; the claim after it asked none', ctlPrompts === 2 && hostPrompts === 0, [ctlPrompts, hostPrompts]);
        const sH2 = await B.signCount();
        const cl2 = await call(B.page, async (h) => { try { await window.keoHostClient.claim({ name: 'bob', host: h }); return { claimed: true }; } catch (e) { return { claimed: false, err: e.message }; } }, HOSTB);
        check('a second statement to the same host (a second name, which the host refuses) is judged by the host and asks no passkey: the certificate is held', cl2.ok && cl2.r.claimed === false && !/post-quantum/i.test(cl2.r.err || '') && (await B.signCount()) === sH2, [cl2, (await B.signCount()) - sH2]);

        // linking works for such an identity (the whole of it is tested by keo-pqlink-wire-test.js): here only that it is no longer refused
        const rq = await call(B.page, async () => { const r = await window.keoIdentity.enrollRequest({ label: 'Second' }); return { request: r.request, words: r.words }; });
        if (!rq.ok) check('(setup) a link request was made', false, rq);
        else {
          const sG = await B.signCount();
          const g = await call(B.page, async (a) => window.keoIdentity.enrollGrant({ did: a.did, request: a.request, confirm: [].concat(a.words).join(' ') }), { did: DIDB, request: rq.r.request, words: rq.r.words });
          const gPrompts = (await B.signCount()) - sG;
          check('approving a new device for an identity with keys is no longer refused: it asks two passkey prompts and the grant carries the attestation of the new end of the log', g.ok && gPrompts === 2 && !!g.r.pqHead && g.r.pqHead.seq === 1 && g.r.v === 2, [g.ok ? 'ok' : g.err, gPrompts]);
        }
        await call(B.page, () => window.keoIdentity.enrollCancel());
        check('the page raised no error in part B', errors.filter((e) => /\[B\]/.test(e)).length === 0, errors.filter((e) => /\[B\]/.test(e)));
      } finally { await B.ctx.close(); }
    }

    // ================================================================== C: an identity made WITHOUT keys publishes them
    phase = 'C';
    {
      const Cc = await launch(ON, 'profile-c');
      try {
        await Cc.page.goto(`chrome-extension://${ID}/start.html#guest`);
        await sleep(3000);
        await Cc.page.evaluate(installHelpers);
        // an identity made with the switch OFF (the copy loads off), its secret read for the later comparison, then the switch turned on
        const madeC = await call(Cc.page, () => window.keoIdentity.create({ label: 'Pq C' }));
        check('an identity is made with the switch off', madeC.ok && /^did:keo:/.test(madeC.r.did), madeC);
        const CID = madeC.r.did;
        const C1 = { raw: (await call(Cc.page, (d) => window.__t.secretRaw(d), CID)).r };
        check('(setup) the account secret was read by the test, for the later comparison', C1.raw && C1.raw.length === 32, C1.raw);
        await call(Cc.page, () => window.keoIdentity.signOut());
        await Cc.page.evaluate(() => window.__pqSwitch(true));
        const si = await call(Cc.page, (d) => window.keoIdentity.signIn({ did: d }), CID);
        check('that identity signs in with the switch on with ONE prompt (it has no keys, so it keeps the old way)', si.ok && si.r.pq === undefined, si);
        const ps = await call(Cc.page, () => window.keoIdentity.pqState());
        check('pqState says: switched on, no keys yet, can publish, this device cannot sign post-quantum', ps.ok && ps.r.switchedOn && !ps.r.hasKeys && ps.r.canPublish && !ps.r.thisDeviceCanSign, ps);
        const pre = (await call(Cc.page, (d) => window.__t.idbGet(d), CID)).r, preLen = (pre.events || []).length;
        const s0 = await Cc.signCount();
        const other = await call(Cc.page, () => window.keoIdentity.publishPq({ did: 'did:keo:not-me' }));
        check('publishing for an identity that is not the signed-in one is refused with no passkey asked', !other.ok && /Sign in as this identity/.test(other.err) && (await Cc.signCount()) === s0, other);
        await Cc.page.evaluate(() => { window.__skew = -3 * 86400e3; });
        const early = await call(Cc.page, (d) => window.keoIdentity.publishPq({ did: d }), CID);
        check('a clock far behind the log is refused before the passkey is asked', !early.ok && (await Cc.signCount()) === s0, early);
        await Cc.page.evaluate(() => { window.__skew = 0; });
        await Cc.page.evaluate(() => { window.__grew = []; window.keoIdentity.onLogGrew((d, k) => { window.__grew.push([d, k]); }); });
        const pub = await call(Cc.page, (d) => window.keoIdentity.publishPq({ did: d }), CID);
        const prompts = (await Cc.signCount()) - s0;
        check('publishing succeeds with TWO passkey prompts (the mail key needs two for the same reason)', pub.ok && pub.r.published === true && pub.r.version === 1 && pub.r.devices === 1 && prompts === 2, [pub, prompts]);
        const grew = await Cc.page.evaluate(() => window.__grew);
        check('the shell is told the log grew (the listener that owes a backup copy hears it once, with the kind pq)', JSON.stringify(grew) === JSON.stringify([[CID, 'pq']]), grew);
        const rec = (await call(Cc.page, (d) => window.__t.idbGet(d), CID)).r, log = logOfRec(rec);
        check('the kept log is one event longer, the last is `set-pq`, and the record has the attestation of the new end', (log.events.length === preLen + 1) && log.events[log.events.length - 1].event.type === 'set-pq' && !!log.pqHead && log.pqHead.seq === log.events[log.events.length - 1].event.seq, [log.events.length, preLen, log.pqHead]);
        const nv = await kdN.verifyLog(log, CID), nc = await kdN.verifyCurrent(log), nh = await pqN.verifyHead(log, CID, nv.state && nv.state.pq);
        check('Node\'s run of the readers accepts the log: verifyLog, verifyCurrent and the attestation', nv.ok && nc.ok && nh === null && nv.state.pq && nv.state.pq.version === 1, [nv.error, nc.error, nh]);
        const inPage = await call(Cc.page, async (d) => { const kd = window.keoDid, r = await window.__t.idbGet(d), l = { inception: r.inception, sigs: r.sigs, events: r.events || [], pqHead: r.pqHead }; const v = await kd.verifyLog(l, d); return { ok: v.ok, head: await window.keoPq.verifyHead(l, d, v.state.pq), cur: (await kd.verifyCurrent(l)).ok }; }, CID);
        check('...and so do the page\'s own', inPage.ok && inPage.r.ok && inPage.r.head === null && inPage.r.cur, inPage);
        const bh = byhandChecks(log, CID, C1.raw);
        check('the hand-written second implementation verifies the proof and the attestation, and the key and every device commitment equal what the SAME secret makes', bh.hasPq && bh.keyEqualsDerived && bh.commitmentsEqualDerived && bh.headVerifies && bh.setProof === true, bh);
        check('the event lists exactly the devices the log lists, each once', JSON.stringify(log.events[log.events.length - 1].event.set.devices.map((d) => d.id).sort()) === JSON.stringify(nv.state.devices.map((d) => d.id).sort()), log.events[log.events.length - 1].event.set.devices);
        const again = await call(Cc.page, (d) => window.keoIdentity.publishPq({ did: d }), CID);
        check('a second publication is refused in words', !again.ok && /already has post-quantum keys/.test(again.err), again);
        const ps2 = await call(Cc.page, () => window.keoIdentity.pqState());
        check('afterwards pqState says keys present and this device can sign', ps2.ok && ps2.r.hasKeys && ps2.r.version === 1 && ps2.r.thisDeviceCanSign && !ps2.r.canPublish, ps2);
        // the session's own certificate is the classical one: a verifier refuses it until the person signs in again (publishing cannot sign it: a third prompt)
        const card = await call(Cc.page, async () => window.keoCards.exportText());
        const opts = { audience: 'chrome-extension://' + ID, pin: async () => ({ status: 'new' }) };
        const cv = card.ok ? await helloN.verifyCard(helloN.cardFromText(card.r), opts) : null;
        check('the card made right after publishing is refused by a verifier for its classical certificate, in words about post-quantum signatures (the person signs in again)', card.ok && !cv.ok && /post-quantum/i.test(cv.error), [card, cv]);
        await call(Cc.page, () => window.keoIdentity.signOut());
        const s2 = await Cc.signCount();
        const si2 = await call(Cc.page, (d) => window.keoIdentity.signIn({ did: d }), CID);
        check('signing in again asks two prompts and reports the keys', si2.ok && (await Cc.signCount()) - s2 === 2 && si2.r.pq && si2.r.pq.ok, si2);
        const card2 = await call(Cc.page, async () => window.keoCards.exportText());
        const cv2 = card2.ok ? await helloN.verifyCard(helloN.cardFromText(card2.r), opts) : null;
        check('...and the card made then is accepted', card2.ok && cv2.ok === true, [card2, cv2]);
        check('the page raised no error in part C', errors.filter((e) => /\[C\]/.test(e)).length === 0, errors.filter((e) => /\[C\]/.test(e)));
      } finally { await Cc.ctx.close(); }
    }

    // ================================================================== E: the mail key moves the log's end
    phase = 'E';
    {
      const E = await launch(ON2, 'profile-e');
      try {
        await E.page.goto(`chrome-extension://${ID}/start.html#guest`);
        await sleep(3000);
        await E.page.evaluate(installHelpers);
        const made = await call(E.page, () => window.keoIdentity.create({ label: 'Pq E' }));
        check('an identity with keys and NO mail key is made', made.ok, made);
        const D = made.r.did;
        const ms = await call(E.page, () => window.keoIdentity.mailKeyState());
        check('(setup) it publishes no mail key and may publish one', ms.ok && ms.r.versions === 0 && ms.r.canPublish === true, ms);
        const s0 = await E.signCount();
        const pub = await call(E.page, (d) => window.keoIdentity.publishMailKey({ did: d }), D);
        check('publishing the mail key asks two prompts and succeeds', pub.ok && pub.r.published && (await E.signCount()) - s0 === 2, [pub, (await E.signCount()) - s0]);
        const rec = (await call(E.page, (d) => window.__t.idbGet(d), D)).r, log = logOfRec(rec);
        const nv = await kdN.verifyLog(log, D), nh = await pqN.verifyHead(log, D, nv.state && nv.state.pq);
        check('the log has one event, the attestation covers THAT end, and Node\'s readers accept it', log.events.length === 1 && log.pqHead.seq === 1 && nv.ok && nh === null && nv.state.encryption, [log.events.length, log.pqHead && log.pqHead.seq, nv.error, nh]);
        const raw = (await call(E.page, (d) => window.__t.secretRaw(d), D)).r;
        const bh = byhandChecks(log, D, raw);
        check('the hand-written second implementation verifies the moved attestation', bh.hasPq && bh.keyEqualsDerived && bh.headVerifies, bh);
        check('the page raised no error in part E', errors.filter((e) => /\[E\]/.test(e)).length === 0, errors.filter((e) => /\[E\]/.test(e)));
      } finally { await E.ctx.close(); }
    }
  } finally {
    try { await host.close(); } catch (e) { /* closed */ }
  }
  if (errors.length) note('page errors seen: ' + errors.slice(0, 5).join(' | '));
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL ' + (e && e.stack || e)); process.exit(2); });
