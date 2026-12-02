// The hybrid link grant (shell/keo-identity.js enrollRequest / enrollGrant / enrollComplete, version 2): the account secret that moves to a
// second origin is sealed under ECDH P-256 AND an X-Wing key, so a recorded request and grant do not open once P-256 breaks.
// Usage: [KEO_HEADLESS=1] node keo-enroll-hybrid-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1)
// Browsers with a virtual authenticator with PRF, `localhost` unresolvable. The second origin (B) is built here under a throwaway key and the
// files this test is about are taken from the package under test. Parts:
//   1  both sides new: the request carries the key and the words cover it, refusals, the grant, a grant that could be a downgrade, the
//      secret's wiping, and the same account secret on both sides afterwards
//   2  the format by a SECOND hand-written implementation (Node's own crypto, HKDF and AES-GCM written out from the format above) and what an
//      attacker who breaks one of the two exchanges gets (the old ECDH-only key, ECDH with the post-quantum half missing, and the reverse)
//   3  an OLDER build (keo-identity.js of commit 57ffde5, before this change) as the new side: answered the old way, completes; as the old
//      side: refuses the new request in the words it has; this build as the old side with classical answers switched off
// NOT shown: a real authenticator, a real second computer, a build older than 57ffde5, the dialog's drawing of the notice (see the dialog test).
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
const { execFileSync } = require('child_process');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, buildSecond } = require('./two-origins.js');
const kd = require(path.join(REPO, 'shell', 'keo-did.js'));
const pq = require(path.join(REPO, 'shell', 'keo-mlkem.js'));
const code = require(path.join(REPO, 'shell', 'keo-enroll-code.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OLD_COMMIT = '57ffde5';
let passed = 0, failed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

async function launch(dir, profile) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const credCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length;
  // The browser's virtual authenticator keeps at most 3 discoverable credentials (dev.md section 11, "the fourth passkey"); a test that
  // needs more frees the slots.
  const clear = () => cdp.send('WebAuthn.clearCredentials', { authenticatorId });
  return { ctx, page, errors, credCount, clear };
}
async function open(dir, id, profile) {
  const s = await launch(dir, profile);
  await s.page.goto(`chrome-extension://${id}/start.html#guest`);
  await sleep(3000);
  return s;
}
const hexOf = (b) => Buffer.from(b).toString('hex');
// canonical JSON written out again here (sorted keys, no spaces), not taken from the code under test
const canon = (o) => o === null || typeof o !== 'object' ? JSON.stringify(o) : Array.isArray(o) ? '[' + o.map(canon).join(',') + ']' : '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}';
const sha = (s) => nodeCrypto.createHash('sha256').update(s).digest();
const unb = (s) => Buffer.from(s, 'base64url');
// the key the format says, written out: HKDF-SHA-256(ikm, salt = H(event), info = 'keo/enroll/v2/' + SHA-256(canonical{request: canonical request, ecdh: grant key, ct})), 32 bytes
function derive(ikm, H, request, grantEcdh, ct) {
  const transcript = sha(canon({ request: canon(request), ecdh: { kty: grantEcdh.kty, crv: grantEcdh.crv, x: grantEcdh.x, y: grantEcdh.y }, ct }));
  return Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, Buffer.from(H), Buffer.concat([Buffer.from('keo/enroll/v2/'), transcript]), 32));
}
function gcmOpen(key, iv, aad, sealed) {
  const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv); d.setAAD(Buffer.from(aad));
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  return Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const second = buildSecond(REPO, WORK);
  const FILES = ['keo-identity.js', 'keo-enroll.js', 'keo-did.js', 'keo-mailkey.js', 'keo-mlkem.js', 'keo-enroll-code.js', 'keo-fingerprint.js'];
  for (const f of FILES) fs.copyFileSync(path.join(EXT, f), path.join(second.dir, f));
  const ID_A = idOfPackage(EXT), ID_B = second.id;
  check('the two packages are two different origins', ID_A !== ID_B, { ID_A, ID_B });
  const oldIdentity = execFileSync('git', ['-C', REPO, 'show', OLD_COMMIT + ':shell/keo-identity.js'], { maxBuffer: 1 << 25 });
  check('the older build\'s keo-identity.js (' + OLD_COMMIT + ') is the version 1 one: it has no hybrid code at all', !/sealingKeyHybrid|ENROLL_HYBRID|enroll-grant.*v: 2/.test(oldIdentity.toString('utf8')) && /req\.v !== 1/.test(oldIdentity.toString('utf8')));

  const A = await open(EXT, ID_A, 'profile-eh-a');
  let B = await open(second.dir, ID_B, 'profile-eh-b1');
  try {
    // ================================================================ 1: both sides new
    const made = await call(A.page, () => window.keoIdentity.create({ label: 'Hybrid A' }));
    check('A: an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did) && made.r.session, made);
    const DID = made.r.did;
    // spies in B's page (a test's own wrappers: they record what the product makes, they change nothing it does)
    await B.page.evaluate(() => {
      window.__spy = { ecdh: null, xwRef: null, xwSecret: null };
      const real = crypto.subtle.generateKey.bind(crypto.subtle);
      crypto.subtle.generateKey = async (alg, ext, use) => { if (alg && alg.name === 'ECDH') { const k = await real(alg, true, use); window.__spy.ecdh = await crypto.subtle.exportKey('jwk', k.privateKey); return k; } return real(alg, ext, use); };
      const xw = window.keoMlkem.xwing;      // frozen: the whole object is replaced by one that records the key it makes and passes everything else through
      window.keoMlkem = { xwing: { keygen: (s) => { const kp = xw.keygen(s); window.__spy.xwRef = kp.secretKey; window.__spy.xwSecret = Array.from(kp.secretKey); return kp; },
        encapsulate: xw.encapsulate, decapsulate: xw.decapsulate } };
    });
    const req = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'Hybrid B' }));
    const R = req.r || {};
    check('B: a request is made: version 2, with an X-Wing key of 1216 bytes', req.ok && R.request.v === 2 && R.request.pq && R.request.pq.alg === 'x-wing' && unb(R.request.pq.key).length === 1216, req.ok ? R.request : req);
    check('B: ...it holds public data only, and the secret half of the X-Wing key is not in it', req.ok && !/"d":/.test(JSON.stringify(R.request)), null);
    const spy = (await call(B.page, () => window.__spy)).r;
    check('B: the key in the request is the public half of the key the test saw made (and not the secret half)', !!spy.xwSecret && Buffer.from(pq.xwing.keygen(Uint8Array.from(spy.xwSecret)).publicKey).toString('base64url') === R.request.pq.key, null);
    const reqCode = code.encode('request', R.request);
    check('B: the request as a code is under the size limit (' + reqCode.length + ' characters, limit ' + code.MAX_CHARS + ')', reqCode.length < code.MAX_CHARS / 8, reqCode.length);
    const said = R.words.join(' ');

    // the words cover the X-Wing key, and a request cannot be quietly turned into an older one
    const otherPq = await call(A.page, () => { const kp = window.keoMlkem.xwing.keygen(crypto.getRandomValues(new Uint8Array(32))); return window.keoDid.b64u(kp.publicKey); });
    const swapped = JSON.parse(JSON.stringify(R.request)); swapped.pq.key = otherPq.r;
    const sw = await call(A.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: swapped, confirm: said });
    check('A: a request whose X-Wing key was swapped on the way no longer matches the words', !sw.ok && /words do not match/.test(sw.err), sw);
    const stripped = JSON.parse(JSON.stringify(R.request)); stripped.v = 1; delete stripped.pq;
    const st = await call(A.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: stripped, confirm: said });
    check('A: a request turned into a version 1 request on the way (so it would be answered the old way) no longer matches the words', !st.ok && /words do not match/.test(st.err), st);
    for (const [name, mut] of [['no pq member', (r) => { delete r.pq; }], ['a key of 1215 bytes', (r) => { r.pq.key = Buffer.alloc(1215, 7).toString('base64url'); }],
      ['another scheme', (r) => { r.pq.alg = 'ml-kem-768'; }], ['an extra member in pq', (r) => { r.pq.x = 1; }], ['a key that is not base64url', (r) => { r.pq.key = '!!'; }], ['version 3', (r) => { r.v = 3; }]]) {
      const bad = JSON.parse(JSON.stringify(R.request)); mut(bad);
      const res = await call(A.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: bad, confirm: said });
      check('A: a request with ' + name + ' is refused as not valid', !res.ok && /not a valid request/.test(res.err), res);
    }

    const gr = await call(A.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: R.request, confirm: said });
    const G = gr.r || {};
    check('A: with the right words a grant is made: version 2, an X-Wing ciphertext of 1120 bytes', gr.ok && G.v === 2 && G.pq && G.pq.alg === 'x-wing' && unb(G.pq.ct).length === 1120 && G.event.type === 'add-authority', gr.ok ? Object.keys(G) : gr);
    check('A: nothing in the grant is a raw secret or a private key', !/"(d|k)":/.test(JSON.stringify(G)), null);
    const grantCode = code.encode('grant', G);
    check('A: the grant as a code is under the size limit (' + grantCode.length + ' characters, limit ' + code.MAX_CHARS + ')', grantCode.length < code.MAX_CHARS, grantCode.length);
    console.log('INFO request code ' + reqCode.length + ' characters, grant code ' + grantCode.length + ' characters (one run, one identity of one passkey)');

    // B refuses what could be a downgrade or a damaged reply, and goes on waiting
    const pre = await call(B.page, (g) => window.keoIdentity.enrollPreview(g), G), words = pre.ok ? pre.r.words.join(' ') : '';
    const refused = async (label, g, re) => { const r = await call(B.page, (a) => window.keoIdentity.enrollComplete(a), { grant: g, confirm: words }); check('B: ' + label, !r.ok && re.test(r.err), r); };
    const asClassic = JSON.parse(JSON.stringify(G)); asClassic.v = 1; delete asClassic.pq;
    await refused('a version 1 reply to this request is refused, saying the other side is older (it is not quietly accepted)', asClassic, /older version of keo/);
    const noPq = JSON.parse(JSON.stringify(G)); delete noPq.pq;
    await refused('a version 2 reply with no X-Wing part is refused as not valid', noPq, /not a valid grant/);
    const shortCt = JSON.parse(JSON.stringify(G)); shortCt.pq.ct = shortCt.pq.ct.slice(0, -4);
    await refused('a reply whose X-Wing ciphertext is cut short is refused as not valid', shortCt, /not a valid grant/);
    const otherCt = JSON.parse(JSON.stringify(G)); otherCt.pq.ct = await call(A.page, (a) => window.keoDid.b64u(window.keoMlkem.xwing.encapsulate(window.keoDid.unb64u(a)).cipherText), otherPq.r).then((x) => x.r);
    await refused('a reply with the X-Wing ciphertext of a message to ANOTHER key cannot be opened', otherCt, /could not be opened/);
    const otherEcdh = JSON.parse(JSON.stringify(G)); otherEcdh.ecdh = (await call(A.page, async () => { const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']); const j = await crypto.subtle.exportKey('jwk', k.publicKey); return { kty: j.kty, crv: j.crv, x: j.x, y: j.y }; })).r;
    await refused('a reply with another ECDH key cannot be opened', otherEcdh, /could not be opened/);
    const flipped = JSON.parse(JSON.stringify(G)); flipped.sealed = (flipped.sealed[0] === 'A' ? 'B' : 'A') + flipped.sealed.slice(1);
    await refused('a reply with the sealed secret altered cannot be opened', flipped, /could not be opened/);
    const spyBefore = (await call(B.page, () => Array.from(window.__spy.xwRef))).r;
    check('B: after those refusals the secret half of the X-Wing key is still there (the request is still waiting)', spyBefore.some((x) => x !== 0), null);

    // part 2 needs the exchange as it was; take it now, before B completes
    const priv = (await call(B.page, () => window.__spy.ecdh)).r;

    const done = await call(B.page, (a) => window.keoIdentity.enrollComplete(a), { grant: G, confirm: words });
    check('B: the right reply completes: B has the identity with two passkeys', done.ok && done.r.did === DID && done.r.authorityKeys === 2 && done.r.session, done);
    const wiped = await call(B.page, () => Array.from(window.__spy.xwRef).every((x) => x === 0));
    check('B: once the identity is kept, the secret half of the X-Wing key has been overwritten with zeros', wiped.ok && wiped.r === true, wiped);
    const sealed = await call(A.page, async () => { const wk = window.keoIdentity.sessionWorldKey(), iv = crypto.getRandomValues(new Uint8Array(12));
      return { iv: Array.from(iv), ct: Array.from(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wk.key, new TextEncoder().encode('sealed on A')))) }; });
    const opened = await call(B.page, async (s) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(s.iv) }, window.keoIdentity.sessionWorldKey().key, new Uint8Array(s.ct))), sealed.r);
    check('data sealed under the identity on A opens on B: it is the same account secret', opened.ok && opened.r === 'sealed on A', opened);
    const again = await call(B.page, (a) => window.keoIdentity.enrollComplete(a), { grant: G, confirm: words });
    check('B: the same reply cannot be used a second time', !again.ok && /No request is waiting/.test(again.err), again);

    // a request that is dropped overwrites the secret half too
    const req2 = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'Hybrid B again' }));
    const live = (await call(B.page, () => Array.from(window.__spy.xwRef))).r;
    await call(B.page, () => window.keoIdentity.enrollCancel());
    const dropped = await call(B.page, () => Array.from(window.__spy.xwRef).every((x) => x === 0));
    check('B: cancelling a waiting request overwrites the secret half of its X-Wing key', req2.ok && live.some((x) => x !== 0) && dropped.ok && dropped.r === true, { req2: req2.ok, dropped });
    await B.clear();      // B has used its three slots (its request, a second one, the one cancelled); its own passkey is not needed again in this run
    const req3 = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'first of two' }));
    const first = (await call(B.page, () => window.__spy.xwRef)).ok;
    await call(B.page, () => { window.__first = window.__spy.xwRef; return true; });
    const req4 = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'second of two' }));
    const firstWiped = await call(B.page, () => Array.from(window.__first).every((x) => x === 0));
    check('B: asking again replaces the waiting request and overwrites the first one\'s secret half', req3.ok && req4.ok && first && firstWiped.ok && firstWiped.r === true, { r3: req3.ok || req3, r4: req4.ok || req4, first, firstWiped });
    await call(B.page, () => window.keoIdentity.enrollCancel());

    // ================================================================ 2: the format by a second implementation, and what a partial break gives
    const Rq = R.request, E = G.event, H = Buffer.from(await kd.eventHash(E));
    const privKey = nodeCrypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, d: priv.d }, format: 'jwk' });
    const pubKey = nodeCrypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: G.ecdh.x, y: G.ecdh.y }, format: 'jwk' });
    const ecdhBits = nodeCrypto.diffieHellman({ privateKey: privKey, publicKey: pubKey });
    const ss = Buffer.from(pq.xwing.decapsulate(unb(G.pq.ct), Uint8Array.from(spy.xwSecret)));
    check('the two shared secrets are 32 bytes each', ecdhBits.length === 32 && ss.length === 32, { e: ecdhBits.length, s: ss.length });
    const sealedBytes = unb(G.sealed), iv = unb(G.iv);
    let opened1 = null, why = '';
    try { opened1 = gcmOpen(derive(Buffer.concat([ecdhBits, ss]), H, Rq, G.ecdh, G.pq.ct), iv, H, sealedBytes); } catch (e) { why = e.message; }
    const checkVal = opened1 ? nodeCrypto.createHmac('sha256', opened1).update('keo/check').digest('base64url') : null;
    check('the format as written out by hand (HKDF of ECDH then X-Wing, salt the event hash, info the exchange\'s hash) opens the sealed secret, which is the identity\'s (its check value matches)', !!opened1 && opened1.length === 32 && checkVal === G.check, why || checkVal);
    const tryOpen = (ikm, info) => { try { gcmOpen(derive(ikm, H, Rq, G.ecdh, G.pq.ct), iv, H, sealedBytes); return true; } catch (e) { return false; } };
    check('an attacker who has broken ECDH (has its secret) but not the X-Wing key gets nothing: the same derivation with zeros for the X-Wing secret fails', tryOpen(Buffer.concat([ecdhBits, Buffer.alloc(32)])) === false);
    check('...and one who has broken X-Wing but not ECDH gets nothing either', tryOpen(Buffer.concat([Buffer.alloc(32), ss])) === false);
    check('...and one who has only the X-Wing secret, taking it as the whole key material, gets nothing', tryOpen(ss) === false);
    let classic = false;
    try { const base = nodeCrypto.hkdfSync('sha256', ecdhBits, H, Buffer.from('keo/enroll/v1'), 32); gcmOpen(Buffer.from(base), iv, H, sealedBytes); classic = true; } catch (e) { classic = false; }
    check('the old way (ECDH alone, the version 1 label) no longer opens a version 2 grant: a recorded exchange is not opened by breaking P-256 alone', classic === false);
    let wrongH = false;
    try { gcmOpen(derive(Buffer.concat([ecdhBits, ss]), H, Rq, G.ecdh, G.pq.ct), iv, Buffer.alloc(32, 1), sealedBytes); wrongH = true; } catch (e) { wrongH = false; }
    check('the sealed secret is tied to the event: other additional data fails', wrongH === false);
    const Rother = JSON.parse(JSON.stringify(Rq)); Rother.device.addedAt = '2000-01-01T00:00:00.000Z';
    let wrongReq = true;
    try { gcmOpen(derive(Buffer.concat([ecdhBits, ss]), H, Rother, G.ecdh, G.pq.ct), iv, H, sealedBytes); } catch (e) { wrongReq = false; }
    check('...and to the request: the same key material under another request does not open it', wrongReq === false);

    check('no error from the page in A or B during part 1 and 2', A.errors.length === 0 && B.errors.length === 0, { a: A.errors, b: B.errors });

    // ================================================================ 3: an older build
    await B.ctx.close();
    fs.writeFileSync(path.join(second.dir, 'keo-identity.js'), oldIdentity);          // B is now the build of OLD_COMMIT (same origin id, fresh profile)
    B = await open(second.dir, ID_B, 'profile-eh-b2');
    const oldReq = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'Old B' }));
    check('older build as the new side: its request is version 1, with no X-Wing key', oldReq.ok && oldReq.r.request.v === 1 && !oldReq.r.request.pq, oldReq.ok ? oldReq.r.request : oldReq);
    const oldSaid = oldReq.ok ? oldReq.r.words.join(' ') : '';
    await call(A.page, () => window.keoIdentity.signOut());
    const siA = await call(A.page, (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('A signs in again', siA.ok && siA.r.session, siA);
    const g1 = await call(A.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: oldReq.r.request, confirm: oldSaid });
    check('this build as the old side answers it the old way: a version 1 grant with no X-Wing part', g1.ok && g1.r.v === 1 && !g1.r.pq && g1.r.event.type === 'add-authority', g1.ok ? Object.keys(g1.r) : g1);
    // the same answer through A's dialog, by real clicks: after Approve the dialog says the new webputer is older (the only place a person is told)
    const IN = '#keo-enroll textarea:not([readonly])', TYPED = '#keo-enroll input.typed', YES = '#keo-enroll button.yes';
    const dText = () => A.page.evaluate(() => { const r = document.getElementById('keo-enroll'); return r && !r.hidden ? r.querySelector('.text').textContent : null; });
    const dlgOpen = await call(A.page, () => window.keoEnroll.start({ mode: 'old' }));
    await A.page.fill(IN, code.encode('request', oldReq.r.request));
    await A.page.waitForSelector('#keo-enroll input.typed:not([hidden])', { timeout: 10000 });
    const beforeText = await dText();
    await A.page.fill(TYPED, oldSaid);
    await A.page.waitForSelector(YES + ':not([disabled])', { timeout: 10000 });
    await A.page.click(YES);
    await A.page.waitForFunction(() => { const r = document.getElementById('keo-enroll'); return r && /Reply to give|Give the reply/.test(r.textContent); }, null, { timeout: 15000 });
    const afterText = await dText();
    check('A\'s dialog, asked by an older new webputer: after Approve it tells the person that webputer is older and the link is not safe from future computers', dlgOpen.ok && !/older version of keo/.test(beforeText || '') && /older version of keo/.test(afterText || '') && /not from future ones/.test(afterText || ''), { dlgOpen, beforeText, afterText });
    await A.page.click('#keo-enroll button.no');
    const pre1 = await call(B.page, (g) => window.keoIdentity.enrollPreview(g), g1.r);
    const dn1 = await call(B.page, (a) => window.keoIdentity.enrollComplete(a), { grant: g1.r, confirm: pre1.ok ? pre1.r.words.join(' ') : '' });
    check('the older build completes with it: it holds the identity with two passkeys (what an older build could always do still works)', dn1.ok && dn1.r.did === DID && dn1.r.authorityKeys === 2, dn1);

    // the older build as the OLD side, asked by this build's new side
    const mkOld = await call(B.page, () => window.keoIdentity.create({ label: 'Old identity' }));
    check('older build: an identity is made on it', mkOld.ok && /^did:keo:/.test(mkOld.r.did), mkOld);
    await call(B.page, () => window.keoIdentity.signOut());
    const siOld = await call(B.page, (d) => window.keoIdentity.signIn({ did: d }), mkOld.ok && mkOld.r.did);
    check('older build: signed in as it', siOld.ok && siOld.r.session && siOld.r.session.did === mkOld.r.did, siOld);
    const credsBefore = await A.credCount();
    const newReq = await call(A.page, () => window.keoIdentity.enrollRequest({ label: 'New A asks an old B' }));
    check('this build as the new side asks for version 2', newReq.ok && newReq.r.request.v === 2, newReq);
    const oldGrant = await call(B.page, (a) => window.keoIdentity.enrollGrant(a), { did: mkOld.r.did, request: newReq.r.request, confirm: newReq.r.words.join(' ') });
    check('the older build cannot answer a version 2 request: it refuses it as not a valid request (what the person will see on the old device until it is updated)', !oldGrant.ok && /not a valid request/.test(oldGrant.err), oldGrant);
    await call(A.page, () => window.keoIdentity.enrollCancel());
    check('(that request made one passkey on A\'s authenticator, as any request does: ' + credsBefore + ' before, ' + await A.credCount() + ' after)', (await A.credCount()) >= credsBefore);
    check('no error from the page in A or B during part 3', A.errors.length === 0 && B.errors.length === 0, { a: A.errors, b: B.errors });
    await B.ctx.close(); B = null;

    // this build as the old side with classical answers switched off (a copy of the package, the edit checked)
    const OFFDIR = path.join(WORK, 'pkg-noclassic');
    fs.rmSync(OFFDIR, { recursive: true, force: true }); fs.cpSync(EXT, OFFDIR, { recursive: true });
    const f = path.join(OFFDIR, 'keo-identity.js'), s = fs.readFileSync(f, 'utf8'), ON = 'var ENROLL_CLASSICAL_REQUESTS = true;';
    if (s.split(ON).length !== 2) throw new Error('the classical-requests line is not in the package exactly once');
    fs.writeFileSync(f, s.replace(ON, 'var ENROLL_CLASSICAL_REQUESTS = false;'));
    if (!fs.readFileSync(f, 'utf8').includes('var ENROLL_CLASSICAL_REQUESTS = false;')) throw new Error('the edit was not made');
    const C = await open(OFFDIR, ID_A, 'profile-eh-c');
    // an older new side to ask it: B again, fresh profile, still the older build's file
    B = await open(second.dir, ID_B, 'profile-eh-b3');
    const mkC = await call(C.page, () => window.keoIdentity.create({ label: 'No classic' }));
    const oldReq2 = await call(B.page, () => window.keoIdentity.enrollRequest({ label: 'Old B again' }));
    const noClassic = await call(C.page, (a) => window.keoIdentity.enrollGrant(a), { did: mkC.r.did, request: oldReq2.r.request, confirm: oldReq2.ok ? oldReq2.r.words.join(' ') : '' });
    check('with classical answers switched off, a version 1 request is refused in plain words, after the words and before any passkey', mkC.ok && oldReq2.ok && !noClassic.ok && /older version of keo that cannot be linked/.test(noClassic.err), noClassic);
    const wrongWordsOff = await call(C.page, (a) => window.keoIdentity.enrollGrant(a), { did: mkC.r.did, request: oldReq2.r.request, confirm: 'abandon '.repeat(8) });
    check('...and wrong words are still refused first, as not approved', !wrongWordsOff.ok && /words do not match/.test(wrongWordsOff.err), wrongWordsOff);
    check('no error from the page in the last two browsers', C.errors.length === 0 && B.errors.length === 0, { c: C.errors, b: B.errors });
    await C.ctx.close(); await B.ctx.close(); B = null;
  } catch (e) {
    failed++; console.log('FAIL the test crashed: ' + (e && e.stack || e));
  } finally {
    await A.ctx.close().catch(() => {}); if (B) await B.ctx.close().catch(() => {});
  }
  console.log(passed + ' passed, ' + failed + ' failed' + (headless ? ' (HEADLESS)' : ' (headed)'));
  process.exit(failed ? 1 : 0);
})();
