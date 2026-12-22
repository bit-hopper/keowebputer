// The VERIFYING half of the post-quantum layer IN THE SHELL PAGE (shell/keo-pqsig.js and shell/keo-pq.js loaded by start.html and shipped by extension/build.js, found by keo-did.js at call
// time as `keoPq`). The checks themselves are tested without a browser (npm run test:pqverify); this shows what only a real extension page can: the two files are in the package and equal
// the repository's, the page's script policy lets them load in order, and the page's OWN copies of keo-did.js, keo-hello.js, keo-cxlog.js and keo-wikilog.js give exactly the answers Node's
// give, for logs, a proof, a statement and a wiki edit that were MADE IN NODE (tests/pq-fixtures.js, an imitated passkey): accepted ones and refused ones, the refusal sentences compared
// whole. It also shows that the page fails CLOSED when the layer is missing (a post-quantum log is refused in words, a classical one still verifies), and that no bridge op names the layer.
// Nothing here produces post-quantum material in the page: the shell cannot, in this slice.
// Usage: [KEO_HEADLESS=1] node tests/keo-pqverify-wire-test.js <repo root> <package folder, built as it is> <work dir>   (headed unless KEO_HEADLESS=1)
// NOT shown: a real authenticator (none is asked), another browser, the desktop app, a log made by the page itself, anything a person can see (nothing is drawn).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const F = require('./pq-fixtures.js');
const { writer, pageOf } = require('./wiki-fixtures.js');
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), hello = sh('keo-hello.js'), cl = sh('keo-cxlog.js'), W = sh('keo-wikilog.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);
const J = (x) => JSON.parse(JSON.stringify(x));
const FPS = ['fp-one', 'fp-two'], ORIGIN = 'https://host.example', enc = new TextEncoder();

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT);

  // ---- the package and the page
  for (const f of ['keo-pqsig.js', 'keo-pq.js']) {
    const inPkg = path.join(EXT, f);
    check('the package holds ' + f + ', byte for byte the repository\'s shell/' + f, fs.existsSync(inPkg) && fs.readFileSync(inPkg).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8');
  const at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-pqsig.js and keo-pq.js after keo-did.js and before the files that check a log', at('keo-did.js') > 0 && at('keo-pqsig.js') > at('keo-did.js') && at('keo-pq.js') > at('keo-pqsig.js') && at('keo-hello.js') > at('keo-pq.js') && at('keo-cxlog.js') > at('keo-pq.js') && at('keo-wikilog.js') > at('keo-pq.js'));
  const shellJs = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
  const ops = (shellJs.match(/'([a-z]+\.[A-Za-z.]+)'\s*:/g) || []).map((s) => s.replace(/['\s:]/g, ''));
  // Before 2026-12-21 no op named the layer. Now exactly three do, for the Quantum-safe keys section of the Settings window (pq.state reads, pq.publish and pq.rotate ask a
  // question first and then the passkey); nothing else may, and none takes a key, an event or a DID as an argument (see tests/keo-pqsection-ui-test.js).
  check('exactly three bridge ops of the shell name the post-quantum layer: pq.state, pq.publish and pq.rotate (' + ops.length + ' op names read from shell.js)', ops.length > 50 && ops.filter((o) => /pq|quantum/i.test(o)).sort().join() === 'pq.publish,pq.rotate,pq.state', ops.filter((o) => /pq|quantum/i.test(o)));

  // ---- what Node makes (the SAME objects go to the page)
  const now = Date.now();
  const A = await F.makePerson({ pq: true }); const dA = A.devices[0]; const dA2 = await A.addDevice(); await A.attest();
  const B = await F.makePerson(); const dB = B.devices[0]; await B.addDevice(); await B.setPq(); await B.attest();
  const C = await F.makePerson(); const dC = C.devices[0]; await C.addDevice();
  const proof = async (P, d, o) => { o = o || {}; const cert = await P.cert(d, o.certOpts), pr = { did: P.did, inception: P.inception, sigs: P.sigs, events: P.events, cert }; if (P.pqHead && !o.noHead) pr.pqHead = P.pqHead; return J(await P.sign(d, hello.proofBuild('offer', FPS, pr, {}), o.signOpts)); };
  const statement = async (P, d, o) => {
    o = o || {};
    const cert = await P.cert(d, Object.assign({ aud: ORIGIN }, o.certOpts)), bundle = { did: P.did, inception: P.inception, inceptionSigs: P.sigs, events: P.events, cert };
    if (P.pqHead && !o.noHead) bundle.pqHead = P.pqHead;
    const h = { v: 1, purpose: 'keo-test-statement', aud: ORIGIN, nonce: kd.b64u(F.rnd(16)), time: new Date().toISOString(), did: P.did, bundle: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundle)))) };
    return { msg: J(await P.sign(d, h, o.signOpts)), bundle: J(bundle) };
  };
  const wikiEdit = async (P, d, o) => { const w = await writer(P, d, undefined, pageOf(P)); const env = await w.publish((doc) => doc.getText('body').insert(0, 'hello'), []); return J(await P.signWiki(d, env, o)); };
  // a forged extension: valid passkey signatures from the identity's own passkey key, a new device with a commitment, and NO new attestation
  const forgedLog = async () => {
    const d = await F.p256(); d.id = await F.deviceIdOf(d.jwk);
    const log = J(B.log()), last = log.events[log.events.length - 1].event;
    const e = await kd.addDeviceEvent(last, { id: d.id, jwk: d.jwk, addedAt: new Date(now).toISOString(), pq: kd.b64u(F.rnd(32)) }, new Date(now).toISOString());
    log.events.push({ event: e, sigs: { authority: [Object.assign({ keyId: B.keyId }, await F.assertion(B.auth.pair.privateKey, await kd.eventHash(e)))] } });
    return log;
  };
  const forged = await forgedLog();
  const tampered = J(A.log()); tampered.sigs.pq.sig = tampered.sigs.pq.sig.slice(0, 10) + (tampered.sigs.pq.sig[10] === 'A' ? 'B' : 'A') + tampered.sigs.pq.sig.slice(11);
  const noHeadA = J(A.log(false)), noSetPq = J(B.log()); noSetPq.events.pop();

  const scenarios = [
    { name: 'classical log', kind: 'log', log: J(C.log(false)), did: C.did, expect: true },
    { name: 'log made with post-quantum keys', kind: 'log', log: J(A.log()), did: A.did, expect: true },
    { name: 'log with a set-pq event', kind: 'log', log: J(B.log()), did: B.did, expect: true },
    { name: 'log with a tampered possession signature', kind: 'log', log: tampered, did: A.did, expect: false },
    { name: 'current: classical log', kind: 'current', log: J(C.log(false)), did: C.did, expect: true },
    { name: 'current: attested post-quantum log', kind: 'current', log: J(A.log()), did: A.did, expect: true },
    { name: 'current: attested set-pq log', kind: 'current', log: J(B.log()), did: B.did, expect: true },
    { name: 'current: post-quantum log with no attestation', kind: 'current', log: noHeadA, did: A.did, expect: false },
    { name: 'current: FORGED extension (valid passkey signatures, old attestation)', kind: 'current', log: forged, did: B.did, expect: false },
    { name: 'proof: made with keys', kind: 'proof', msg: await proof(A, dA), expect: true },
    { name: 'proof: second device', kind: 'proof', msg: await proof(A, dA2), expect: true },
    { name: 'proof: upgraded by set-pq', kind: 'proof', msg: await proof(B, dB), expect: true },
    { name: 'proof: classical', kind: 'proof', msg: await proof(C, dC), expect: true },
    { name: 'proof: no attestation', kind: 'proof', msg: await proof(A, dA, { noHead: true }), expect: false },
    { name: 'proof: delegation without a post-quantum signature', kind: 'proof', msg: await proof(A, dA, { certOpts: { pq: false } }), expect: false },
    { name: 'proof: statement without a post-quantum signature', kind: 'proof', msg: await proof(A, dA, { signOpts: { pq: false } }), expect: false },
    { name: 'proof: second device signing with the first device\'s key', kind: 'proof', msg: await proof(A, dA2, { signOpts: { pqFor: dA } }), expect: false },
    { name: 'statement: made with keys', kind: 'statement', s: await statement(A, dA), expect: true },
    { name: 'statement: upgraded by set-pq', kind: 'statement', s: await statement(B, dB), expect: true },
    { name: 'statement: classical', kind: 'statement', s: await statement(C, dC), expect: true },
    { name: 'statement: no attestation', kind: 'statement', s: await statement(A, dA, { noHead: true }), expect: false },
    { name: 'statement: statement without a post-quantum signature', kind: 'statement', s: await statement(A, dA, { signOpts: { pq: false } }), expect: false },
    { name: 'wiki edit: made with keys', kind: 'wiki', env: await wikiEdit(A, dA), log: J(A.log()), did: A.did, expect: true },
    { name: 'wiki edit: no post-quantum signature', kind: 'wiki', env: await wikiEdit(A, dA, { pq: false }), log: J(A.log()), did: A.did, expect: false },
    { name: 'wiki edit: classical', kind: 'wiki', env: await wikiEdit(C, dC), log: J(C.log(false)), did: C.did, expect: true }
  ];
  // Node's own answers, by the same entry points the page is asked to use
  const run = (modules, s) => {
    const { kd, hello, cl, W } = modules;
    if (s.kind === 'log') return kd.verifyLog(s.log, s.did);
    if (s.kind === 'current') return kd.verifyCurrent(s.log, s.did);
    if (s.kind === 'proof') return hello.verifyProof(s.msg, { role: 'offer', fps: FPS, audience: F.AUD });
    if (s.kind === 'statement') return cl.verifyStatement(s.s.msg, s.s.bundle, { audience: ORIGIN, purposes: ['keo-test-statement'] });
    return W.verifyVersion(s.env, { log: async () => s.log, versions: () => false, writers: async () => [s.did] });
  };
  const brief = (r) => ({ ok: !!(r && r.ok), error: r && r.error ? r.error : null });
  const nodeAnswers = [];
  for (const s of scenarios) nodeAnswers.push(brief(await run({ kd, hello, cl, W }, s)));
  scenarios.forEach((s, i) => check('Node: "' + s.name + '" is ' + (s.expect ? 'accepted' : 'refused'), nodeAnswers[i].ok === s.expect, nodeAnswers[i]));

  // ---- the page
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-pqv'), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    await page.goto(`chrome-extension://${ID}/start.html#guest`);
    await sleep(3000);

    const loaded = await call(page, () => ({ pq: typeof window.keoPq, sig: typeof window.keoPqsig, lookup: window.keoDid && window.keoDid.pqLib && window.keoDid.pqLib() === window.keoPq, cur: typeof window.keoDid.verifyCurrent, alg: window.keoPq && window.keoPq.ALG, purposes: window.keoDid && window.keoDid.PURPOSES && window.keoDid.PURPOSES.join() }));
    check('the two files load in the shell page under its own script policy; keo-did.js finds the layer through its lookup and knows verifyCurrent and the eight purposes', loaded.ok && loaded.r.pq === 'object' && loaded.r.lookup === true && loaded.r.cur === 'function' && /set-pq/.test(loaded.r.purposes) && loaded.r.purposes.split(',').length === 8, loaded);
    check('the page raised no error loading them', errors.length === 0, errors);

    const pageAnswers = await call(page, async (a) => {
      const modules = { kd: window.keoDid, hello: window.keoHello, cl: window.keoCxLog, W: window.keoWikiLog };
      const out = [];
      for (const s of a.scenarios) {
        let r;
        try {
          const { kd, hello, cl, W } = modules;
          if (s.kind === 'log') r = await kd.verifyLog(s.log, s.did);
          else if (s.kind === 'current') r = await kd.verifyCurrent(s.log, s.did);
          else if (s.kind === 'proof') r = await hello.verifyProof(s.msg, { role: 'offer', fps: a.FPS, audience: a.AUD });
          else if (s.kind === 'statement') r = await cl.verifyStatement(s.s.msg, s.s.bundle, { audience: a.ORIGIN, purposes: ['keo-test-statement'] });
          else r = await W.verifyVersion(s.env, { log: async () => s.log, versions: () => false, writers: async () => [s.did] });
        } catch (e) { r = { ok: false, error: 'THREW ' + e.message }; }
        out.push({ ok: !!(r && r.ok), error: r && r.error ? r.error : null });
      }
      return out;
    }, { scenarios, FPS, AUD: F.AUD, ORIGIN });
    check('the page answered for every scenario', pageAnswers.ok && pageAnswers.r.length === scenarios.length, pageAnswers);
    if (pageAnswers.ok) scenarios.forEach((s, i) => check('page: "' + s.name + '" gives Node\'s answer, the refusal sentence whole', JSON.stringify(pageAnswers.r[i]) === JSON.stringify(nodeAnswers[i]), { page: pageAnswers.r[i], node: nodeAnswers[i] }));

    // the page's `verifyCurrent` of a forged extension is the one thing a plain `verifyLog` + `compareLogs` would have let in
    const fx = await call(page, async (a) => {
      const kd = window.keoDid, v = await kd.verifyLog(a.noHead, a.did), cmp = kd.compareLogs(a.base, a.noHead);
      return { logOk: v.ok, status: cmp.status };
    }, { noHead: (() => { const x = J(forged); delete x.pqHead; return x; })(), did: B.did, base: J(B.log()) });
    check('in the page too: a forged extension passes verifyLog and compareLogs calls it "extended", which is why every caller that takes a log as it stands uses verifyCurrent', fx.ok && fx.r.logOk === true && fx.r.status === 'extended', fx);

    // fail closed: with the layer missing the page refuses a post-quantum log in words and still verifies a classical one
    const closed = await call(page, async (a) => {
      const saved = window.keoPq; window.keoPq = null;
      try {
        const kd = window.keoDid;
        const pqLog = await kd.verifyLog(a.pqLog, a.pqDid), pqSet = await kd.verifyLog(a.setLog, a.setDid), classical = await kd.verifyLog(a.cLog, a.cDid), cur = await kd.verifyCurrent(a.pqLog, a.pqDid);
        return { pqLog, pqSet, classical: classical.ok, cur };
      } finally { window.keoPq = saved; }
    }, { pqLog: J(A.log()), pqDid: A.did, setLog: J(B.log()), setDid: B.did, cLog: J(C.log(false)), cDid: C.did });
    check('with the layer missing the page REFUSES an identity made with post-quantum keys, in words (never reads it as classical)', closed.ok && closed.r.pqLog.ok === false && /cannot check post-quantum/.test(closed.r.pqLog.error), closed);
    check('...and an identity with a set-pq event, and verifyCurrent too', closed.ok && closed.r.pqSet.ok === false && closed.r.cur.ok === false);
    check('...while a classical identity still verifies', closed.ok && closed.r.classical === true);
    const restored = await call(page, () => typeof window.keoPq === 'object' && window.keoDid.pqLib() === window.keoPq);
    check('(the layer was put back after that check)', restored.ok && restored.r === true);
    check('the page raised no error while checking', errors.length === 0, errors);
  } finally { await ctx.close(); }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('test crashed', e); process.exit(2); });
