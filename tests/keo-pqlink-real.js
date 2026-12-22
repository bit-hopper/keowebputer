// LINKING a second webputer to an identity WITH post-quantum keys, against a REAL authenticator. A person must approve the OS prompts and keep their hands off
// the mouse and keyboard for the whole run (a few minutes). Two browsers are opened, each with its own extension id (so its own origin and passkey address); no
// virtual authenticator is attached, so whatever the OS offers answers. The messages that cross between the two (the request, the grant, the finished code) are
// plain JSON that this script carries by hand, as the dialog's copy and paste would; the dialog itself is not driven (see keo-enroll-hybrid-test.js).
// Usage: [KEO_COUNT=1] [KEO_VIRTUAL=1] node tests/keo-pqlink-real.js <repo root> <package folder, built as it ships: the switch OFF> <work dir>
// Side A is a COPY of the package in the work dir with ONE line turned over in its keo-identity.js (checked to be there exactly once): the post-quantum switch,
// off at load with a setter the script calls, so that A can make an identity WITH keys (they cannot be made with the shipped switch). Side B is a second package
// built here from the working tree under a throwaway key (another origin) and left AS SHIPPED, switch off: a link needs no switch on the side that joins, and
// this shows it. The shipped package is not touched. B's three identity files are compared byte for byte with the repository's, so what is run is the working tree.
// Prompts, in order (each is announced BEFORE it starts; the counts are the virtual authenticator's sign counter in tests/keo-pqlink-wire-test.js):
//   1 + 2 + 3  A  create the identity (with post-quantum keys): make the passkey, sign the inception, then sign the session certificate (the third prompt)
//   4       B  make B's own passkey for the request
//   5 + 6   A  approve the new webputer: unlock the account secret, then sign the event that adds it
//   7       B  add this webputer: B's passkey co-signs the same event
//   (none)  A  takes the finished code back, with the attestation of the log's new end
//   8 + 9   B  sign out and sign in: an identity with keys asks two prompts
//   10 + 11 A  sign out and sign in again, now that its log grew
// 11 prompts in all if nothing fails. KEO_COUNT=1 adds a page-side pass-through counting the CALLS to navigator.credentials.get and .create on each page (off by
// default: a wrapper changes the thing under test); without it the prompt count is the person's account, not measured here.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator with PRF in a headless browser: a DRY RUN of THIS SCRIPT only. It proves nothing about a real
// authenticator and its output must never be reported as the real run.
// What this checks that the virtual authenticator cannot: that a real passkey's PRF output opens the account secret on both origins, that the passkey signs the
// event that lists the new device with its post-quantum commitment, and that sign-in on both sides asks what the design says. After the prompts, with no more:
// both kept logs verify as the identity's present state (Node's reader, which knows nothing of the page), list two devices each with a commitment and carry an
// attestation of the same end, a card from each device is accepted by Node's reader with its post-quantum signature, each device signs with a key whose commitment
// the log lists, data sealed on one side opens on the other (the same account secret), and each side accepts the other's proof.
// NOT shown: restoring (keo-pqrestore-real.js), a second device after a rotation, the dialog by clicks, another operating system, a phone or security key as the
// authenticator, a link over the real connection, an older build as either side.
// The passkeys stay in the authenticator (a web page cannot delete one): remove "Real pq link A" and "Real pq link B" for the two extension ids in the OS passkey
// settings if they are not wanted. The work dir holds the browser profiles and the package copy; delete it afterwards. A step gives up after 150 s.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, buildSecond } = require('./two-origins.js');
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const H2 = require('./pq-byhand.js');
const virtual = process.env.KEO_VIRTUAL === '1';
const count = process.env.KEO_COUNT === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const bytesOf = (b64) => Buffer.from(kdN.unb64u(b64));

const FLIP = ['var PQ_PRODUCE_ENABLED = true;', 'var PQ_PRODUCE_ENABLED = false; window.__pqSwitch = function (on) { PQ_PRODUCE_ENABLED = !!on; };'];
function makeCopy(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  const f = path.join(dst, 'keo-identity.js'); let s = fs.readFileSync(f, 'utf8');
  if (s.split(FLIP[0]).length !== 2) throw new Error('the line "' + FLIP[0] + '" is not in ' + f + ' exactly once');
  fs.writeFileSync(f, s.replace(FLIP[0], () => FLIP[1]));
}

const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);
const installCounter = (page) => !count ? Promise.resolve() : page.evaluate(() => {
  if (window.__credCalls) return;
  window.__credCalls = { get: 0, create: 0 };
  ['get', 'create'].forEach((k) => { const orig = navigator.credentials[k].bind(navigator.credentials); navigator.credentials[k] = function () { window.__credCalls[k]++; return orig.apply(null, arguments); }; });
});
const calls = (page) => !count ? Promise.resolve(null) : page.evaluate(() => window.__credCalls.get + window.__credCalls.create);
async function watch(page, label, promise, limitMs) {
  let last = '', stop = false, timer;
  const poll = (async () => {
    while (!stop) {
      try { const s = await page.evaluate(() => 'focus=' + document.hasFocus() + ' visibility=' + document.visibilityState); if (s !== last) { last = s; say('(' + label + ') page: ' + s); } } catch (e) { /* page busy */ }
      await sleep(2000);
    }
  })();
  const limit = new Promise((res) => { timer = setTimeout(() => res({ timedOut: true }), limitMs); });
  try { return await Promise.race([promise, limit]); } finally { stop = true; clearTimeout(timer); await poll; }
}
// one step: bring the page forward, announce, run in the page, time it, report the calls counted if counting
async function step(page, label, announce, fn, arg) {
  await page.bringToFront();
  say('>>> ' + announce);
  const c0 = await calls(page), t0 = Date.now();
  const r = await watch(page, label, inPage(page, fn, arg), LIMIT_MS);
  const c1 = await calls(page);
  say(label + ' finished after ' + Math.round((Date.now() - t0) / 1000) + ' s' + (count ? ' (credential calls counted: ' + (c1 - c0) + ')' : ' (prompts NOT counted: the person\'s account is the evidence)'));
  if (r && r.timedOut) return { ok: false, e: 'gave up after ' + (LIMIT_MS / 1000) + ' s', timedOut: true, calls: count ? c1 - c0 : null };
  r.calls = count ? c1 - c0 : null;
  return r;
}
async function launch(dir, profile, label) {
  const p = path.join(WORK, profile);
  fs.rmSync(p, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(p, Object.assign({ headless: virtual, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, virtual ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|beforeunload/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
  if (virtual) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  }
  return { ctx, page, errors, label };
}
const recOf = (page, did) => inPage(page, async (d) => {
  const q = indexedDB.open('keo-identities');
  const rec = await new Promise((res, rej) => { q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(d); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; q.onerror = () => rej(q.error); });
  return rec ? { inception: rec.inception, sigs: rec.sigs, events: rec.events || [], pqHead: rec.pqHead, credentialId: rec.credentialId } : null;
}, did);
// every device a log lists, with its commitment, folded by hand: the inception's list, then each add event's device
function listedPq(log) {
  const m = {};
  (log.inception.state.devices || []).forEach((d) => { m[d.id] = d.pq; });
  (log.events || []).forEach((e) => { if (e.event.add && e.event.add.device) m[e.event.add.device.id] = e.event.add.device.pq; });
  return m;
}
async function cardCheck(side, label, origin) {
  const card = await inPage(side.page, async () => window.keoCards.exportText());
  const cm = card.ok ? helloN.cardFromText(card.r) : null;
  const cv = cm ? await helloN.verifyCard(cm, { audience: origin, pin: async () => ({ status: 'new' }) }) : null;
  check(label, card.ok && cv && cv.ok === true && !!cm.pq, [card.e, cv && cv.error, cm && Object.keys(cm)]);
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const ID_A = idOfPackage(EXT), ORIGIN_A = 'chrome-extension://' + ID_A;
  const HOOK = path.join(WORK, 'pkg-a-hook');
  makeCopy(EXT, HOOK);
  const second = buildSecond(REPO, WORK), EXT_B = second.dir, ID_B = second.id, ORIGIN_B = 'chrome-extension://' + ID_B;
  const same = (dir, f) => fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('(setup) both packages hold keo-identity.js, keo-backup.js and keo-enroll.js as the repository\'s (so the working tree is what runs); A\'s copy differs in the switch line only', ['keo-backup.js', 'keo-enroll.js'].every((f) => same(EXT, f) && same(EXT_B, f)) && same(EXT, 'keo-identity.js') && same(EXT_B, 'keo-identity.js'));
  check('(setup) the two sides are two different origins', ORIGIN_A !== ORIGIN_B, { ORIGIN_A, ORIGIN_B });
  check('(setup) side B is the package as it ships: the post-quantum switch is ON and no setter exists', /var PQ_PRODUCE_ENABLED = true;/.test(fs.readFileSync(path.join(EXT_B, 'keo-identity.js'), 'utf8')) && !/__pqSwitch/.test(fs.readFileSync(path.join(EXT_B, 'keo-identity.js'), 'utf8')));
  say('side A: ' + ORIGIN_A + ' (copy with the setter)   side B: ' + ORIGIN_B + ' (as shipped)' + (virtual ? '   [KEO_VIRTUAL=1: a DRY RUN with virtual authenticators, NOT the real run]' : ''));
  if (!virtual) say('Have the OS passkey prompt ready. About eleven approvals are coming; each is announced first. Do not touch the browser windows.');
  if (Object.values(results).some((r) => !r.ok)) { say('Stopping: the setup is wrong.'); process.exit(1); }

  const A = await launch(HOOK, 'profile-link-a', 'A'), B = await launch(EXT_B, 'profile-link-b', 'B');
  try {
    await A.page.goto(`chrome-extension://${ID_A}/start.html#guest`);
    await B.page.goto(`chrome-extension://${ID_B}/start.html#guest`);
    await sleep(3500);
    await installCounter(A.page); await installCounter(B.page);
    for (const s of [A, B]) {
      const ready = await s.page.evaluate(() => !!(window.keoIdentity && window.keoIdentity.enrollRequest && window.keoFingerprint && window.keoHello && window.keoCards));
      check(s.label + ': the shell page has the identity, fingerprint, hello and cards modules', ready);
    }
    check('(setup) the setter is in A and not in B', await A.page.evaluate(() => typeof window.__pqSwitch === 'function') && !(await B.page.evaluate(() => typeof window.__pqSwitch === 'function')));
    await A.page.evaluate(() => window.__pqSwitch(true));
    const env = await A.page.evaluate(async () => ({ ua: navigator.userAgent, uvpaa: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), caps: PublicKeyCredential.getClientCapabilities ? await PublicKeyCredential.getClientCapabilities() : null }));
    say('browser: ' + env.ua); say('platform authenticator available: ' + env.uvpaa);
    say('client capabilities (relevant): ' + JSON.stringify(env.caps && { prf: env.caps['extension:prf'], hybrid: env.caps.hybridTransport, uvpaa: env.caps.userVerifyingPlatformAuthenticator }));
    results.environment = { ok: true, detail: env };

    // ---- prompts 1 + 2 + 3: the identity, with keys, on A
    const made = await step(A.page, 'create (A)', 'PROMPTS 1, 2 and 3 coming (side A): making the passkey, signing the new identity, then signing the session, which carries post-quantum keys. Approve all three.', () => window.keoIdentity.create({ label: 'Real pq link A' }));
    check('A: an identity is made on the real authenticator, signed in', made.ok && made.r && /^did:keo:/.test(made.r.did) && made.r.session, made);
    if (!made.ok) throw new Error('create failed; nothing can be linked. If this is NotAllowedError, check the environment (browser and OS passkey provider) before suspecting the code.');
    const DID = made.r.did;
    say('DID: ' + DID);
    if (count) check('A create: THREE credential requests were made', made.calls === 3, made.calls);
    const rec0 = (await recOf(A.page, DID)).r;
    check('A: the new identity has post-quantum keys, one device and an attestation of seq 0', rec0 && !!rec0.inception.state.pq && rec0.inception.state.devices.length === 1 && rec0.pqHead && rec0.pqHead.seq === 0 && rec0.events.length === 0, rec0 && { pq: !!rec0.inception.state.pq, devices: rec0.inception.state.devices.length, head: rec0.pqHead && rec0.pqHead.seq });

    // ---- prompt 4: B's request
    const req = await step(B.page, 'request (B)', 'PROMPT 4 coming (side B): making B\'s own passkey for the request. Approve it.', () => window.keoIdentity.enrollRequest({ label: 'Real pq link B' }));
    const R = req.r || {};
    check('B: a request is made with a passkey of its own on B\'s origin; it is version 2 (it asks for protection against a future computer) and holds public data only', req.ok && R.request && R.request.v === 2 && R.rpId === ORIGIN_B && R.words && R.words.length === 8 && !/"d":/.test(JSON.stringify(R.request)), req);
    if (!req.ok) throw new Error('request failed');
    if (count) check('B request: ONE credential request was made', req.calls === 1, req.calls);
    const said = R.words.join(' ');
    say('the eight words B shows: ' + said);

    // ---- prompts 5 + 6: A grants (the typed words are the guard; the script plays the person who typed them)
    const gr = await step(A.page, 'grant (A)', 'PROMPTS 5 and 6 coming (side A): approving the new webputer: unlocking the account secret, then signing the event that adds it. Approve both.', (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: R.request, confirm: said });
    const G = gr.r || {};
    check('A: with the right words a grant is made; it lists the new device WITH a post-quantum commitment and carries the attestation of the log\'s new end (seq 1)', gr.ok && G.kind === 'enroll-grant' && G.event && G.event.type === 'add-authority' && G.event.add && G.event.add.device && typeof G.event.add.device.pq === 'string' && G.pqHead && G.pqHead.seq === 1, gr.ok ? { kind: G.kind, hasPq: !!(G.event && G.event.add && G.event.add.device && G.event.add.device.pq), head: G.pqHead && G.pqHead.seq } : gr);
    if (!gr.ok) throw new Error('grant failed');
    if (count) check('A grant: TWO credential requests were made', gr.calls === 2, gr.calls);
    check('A: nothing in the grant is a raw secret or a private key', !/"(d|k)":/.test(JSON.stringify(G)));
    const recA1 = (await recOf(A.page, DID)).r;
    check('A: until the finished code comes back it keeps its log as it was', JSON.stringify(recA1.events) === JSON.stringify(rec0.events) && JSON.stringify(recA1.pqHead) === JSON.stringify(rec0.pqHead));

    // ---- prompt 7: B completes
    const pre = await inPage(B.page, (g) => window.keoIdentity.enrollPreview(g), G);
    check('B: the preview names the identity and gives its eight words', pre.ok && pre.r.did === DID && pre.r.words.length === 8, pre);
    if (!pre.ok) throw new Error('preview failed');
    const done = await step(B.page, 'complete (B)', 'PROMPT 7 coming (side B): adding this webputer to the identity (B\'s passkey co-signs the event). Approve it.', (a) => window.keoIdentity.enrollComplete(a), { grant: G, confirm: pre.r.words.join(' ') });
    const D = done.r || {};
    check('B: the identity is taken on B (two passkeys, a session, one event in the log) and the finished code carries the attestation back', done.ok && D.did === DID && D.authorityKeys === 2 && D.session && D.done && D.done.events && D.done.events.length === 1 && JSON.stringify(D.done.pqHead) === JSON.stringify(G.pqHead), done.ok ? { authorityKeys: D.authorityKeys, events: D.done && D.done.events && D.done.events.length } : done);
    if (!done.ok) throw new Error('complete failed');
    if (count) check('B complete: ONE credential request was made', done.calls === 1, done.calls);

    // ---- A takes the finished code (no prompt)
    const accC0 = await calls(A.page);
    const acc = await inPage(A.page, (a) => window.keoIdentity.enrollAccept(a), { did: DID, events: D.done.events, pqHead: D.done.pqHead });
    check('A: takes the finished code; two passkeys are listed', acc.ok && acc.r.authorityKeys === 2, acc);
    if (count) check('A accept: NO credential request was made', (await calls(A.page)) === accC0, (await calls(A.page)) - accC0);

    // ---- prompts 8 + 9: B signs in with keys
    await inPage(B.page, () => window.keoIdentity.signOut());
    const siB = await step(B.page, 'sign-in (B)', 'PROMPTS 8 and 9 coming (side B): signing in with B\'s own passkey: unlock the account secret, then sign the certificate that carries the post-quantum half. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('B: signs in with its own passkey (the assertion names B\'s origin) and the post-quantum key is usable', siB.ok && siB.r.assertionOrigin === ORIGIN_B && siB.r.secretNonExtractable === true && siB.r.pq && siB.r.pq.ok === true, siB);
    if (count) check('B sign-in: TWO credential requests were made', siB.calls === 2, siB.calls);

    // ---- prompts 10 + 11: A signs in after its log grew
    await inPage(A.page, () => window.keoIdentity.signOut());
    const siA = await step(A.page, 'sign-in (A)', 'PROMPTS 10 and 11 coming (side A): signing in again now that the identity has two passkeys. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('A: signs in again with its own passkey (the assertion names A\'s origin), two passkeys, the post-quantum key usable', siA.ok && siA.r.assertionOrigin === ORIGIN_A && siA.r.authorityKeys === 2 && siA.r.secretNonExtractable === true && siA.r.pq && siA.r.pq.ok === true, siA);
    if (count) check('A sign-in: TWO credential requests were made', siA.calls === 2, siA.calls);

    // ---- no more prompts: what each side kept, read by Node
    const logA = (await recOf(A.page, DID)).r, logB = (await recOf(B.page, DID)).r;
    const curA = logA && await kdN.verifyCurrent(logA, DID), curB = logB && await kdN.verifyCurrent(logB, DID);
    check('both kept logs verify as the identity\'s PRESENT state (Node\'s reader, attestation included) and are the same log', !!curA && curA.ok && !!curB && curB.ok && JSON.stringify(logA.events) === JSON.stringify(logB.events) && JSON.stringify(logA.pqHead) === JSON.stringify(logB.pqHead) && logA.events.length === 1 && logA.pqHead.seq === 1, [curA && curA.error, curB && curB.error, logA && logA.events.length, logB && logB.events.length]);
    const listed = logA ? listedPq(logA) : {};
    check('the log lists TWO devices, each with a post-quantum commitment', Object.keys(listed).length === 2 && Object.values(listed).every((c) => typeof c === 'string' && c.length > 20), listed);
    const bytes = new Uint8Array([7, 7]);
    const sigA = await inPage(A.page, async (a) => window.keoIdentity.devicePq(new Uint8Array(a.b), a.d, 'statement'), { b: Array.from(bytes), d: DID });
    const sigB = await inPage(B.page, async (a) => window.keoIdentity.devicePq(new Uint8Array(a.b), a.d, 'statement'), { b: Array.from(bytes), d: DID });
    const verifies = (s) => s.ok && s.r && H2.verify('statement', Buffer.from(bytes), bytesOf(s.r.sig), bytesOf(s.r.key)) && Object.values(listed).includes(H2.commitment(bytesOf(s.r.key)));
    check('each device signs with a key whose commitment the log lists, and the hand-written reader accepts the signature', verifies(sigA) && verifies(sigB), [sigA, sigB]);
    check('the two devices use two different post-quantum keys', sigA.ok && sigB.ok && sigA.r.key !== sigB.r.key);
    await cardCheck(A, 'a card from A is accepted by Node\'s reader with its post-quantum signature', ORIGIN_A);
    await cardCheck(B, 'a card from B is accepted by Node\'s reader with its post-quantum signature', ORIGIN_B);

    // the same account secret on both sides, and each side's proof accepted by the other
    const seal = (page, text) => inPage(page, async (t) => {
      const wk = window.keoIdentity.sessionWorldKey(), iv = crypto.getRandomValues(new Uint8Array(12));
      return { iv: Array.from(iv), ct: Array.from(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wk.key, new TextEncoder().encode(t)))) };
    }, text);
    const open = (page, s) => inPage(page, async (x) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(x.iv) }, window.keoIdentity.sessionWorldKey().key, new Uint8Array(x.ct))), s);
    const sA = await seal(A.page, 'sealed on A'), sB = await seal(B.page, 'sealed on B');
    const oB = sA.ok ? await open(B.page, sA.r) : sA, oA = sB.ok ? await open(A.page, sB.r) : sB;
    check('data sealed on A opens on B, and the other way round (the same account secret)', oB.ok && oB.r === 'sealed on A' && oA.ok && oA.r === 'sealed on B', { oB, oA });
    const proofOf = (page) => inPage(page, async () => {
      const h = window.keoHello, ident = window.keoIdentity, proof = await ident.deviceProof();
      const hello = h.proofBuild('offer', ['AA:AA', 'BB:BB'], proof, { name: 'x' });
      const signed = h.signedBytes(hello), msg = { hello, sig: await ident.signWithDevice(signed, proof.did) }, pq = await ident.devicePq(signed, proof.did, 'statement');
      if (pq) msg.pq = pq;   // as the connection code sends it: the post-quantum half rides beside the classical signature
      return JSON.parse(JSON.stringify(msg));
    });
    const pA = await proofOf(A.page), pB = await proofOf(B.page);
    const vAB = pB.ok ? await inPage(A.page, (a) => window.keoHello.verifyProof(a.msg, { role: 'offer', fps: ['AA:AA', 'BB:BB'], audience: a.aud }), { msg: pB.r, aud: ORIGIN_B }) : pB;
    const vBA = pA.ok ? await inPage(B.page, (a) => window.keoHello.verifyProof(a.msg, { role: 'offer', fps: ['AA:AA', 'BB:BB'], audience: a.aud }), { msg: pA.r, aud: ORIGIN_A }) : pA;
    check('each side accepts the other\'s proof: the same DID, a passkey from another origin, and the post-quantum half', vAB.ok && vAB.r.ok === true && vAB.r.did === DID && vBA.ok && vBA.r.ok === true && vBA.r.did === DID, { vAB, vBA });
    check('no page errors on either side', A.errors.length === 0 && B.errors.length === 0, { A: A.errors, B: B.errors });
  } catch (e) {
    check('the script ran to its end', false, String(e && e.message || e));
  } finally {
    // each context is closed by its own handle: nothing is stopped by name
    await A.ctx.close().catch(() => {}); await B.ctx.close().catch(() => {});
  }
  fs.writeFileSync(path.join(WORK, 'keo-pqlink-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say((virtual ? '[DRY RUN, virtual authenticators] ' : '') + (failed.length ? 'FAILED: ' + failed.length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')'));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
