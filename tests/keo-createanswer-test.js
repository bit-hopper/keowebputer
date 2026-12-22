// How creating an identity with quantum-safe keys ends when the THIRD passkey request (the one that signs the session certificate; shell/keo-identity.js doCreate) is not
// answered properly, IN THE SHELL PAGE, with a virtual authenticator and no host: the answer the shell gives and the session it leaves.
// A virtual authenticator never turns a prompt down and never answers wrongly, so a page-side wrapper changes the third request on its way (it counts the page's
// `credentials.get` calls and, when armed, changes the SECOND one of a create; it does nothing else):
//   control      the prompt answered: certSigned true, the certificate carries no `via`, has cert.pq and the passkey's assertion, a card made at once verifies;
//   declined     the request is rejected (the person cancelled): certSigned false, signInAgain true, the reason says turned down; the authenticator was asked twice;
//   signature    the real answer with one bit of the signature flipped: the shell must verify it against the identity's own key and NOT keep it: certSigned false, the reason
//                says the answer did not verify, the session stays on the inception certificate; the authenticator WAS asked three times;
//   challenge    a genuine signature over a different challenge (what a confused or hostile provider could return): the same;
//   in each failure the identity is made and kept (its log verifies), the session is the inception's (no cert.pq), and a card made by it is refused in the words that name the
//   missing passkey signature, which is what the create window's amber box tells the person (tests/keo-createnotice-ui-test.js); signing in afterwards gives the signed one.
// Usage: [KEO_HEADLESS=1] node tests/keo-createanswer-test.js <repo root> <package folder, built as it ships> <work dir>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
// NOT shown: a real authenticator answering wrongly or being cancelled (tests/keo-pqdecline-real.js is the real run of the cancelled case), a second device.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  const ID = idOfPackage(EXT);
  check('the package ships with the post-quantum switch ON (a new identity carries keys)', /var PQ_PRODUCE_ENABLED = true;/.test(fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8')));
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'profile-answer'), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  const errors = [];
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html#guest`);
    for (let i = 0; i < 40; i++) { if (await page.evaluate(() => !!(window.keoIdentity && window.keoIdentity.create && window.keoCards && window.keoHello && window.keoPq))) break; await sleep(400); }
    // the wrapper: counts and, when armed, changes the SECOND get after the count was reset
    await page.evaluate(() => {
      const prev = navigator.credentials.get.bind(navigator.credentials);
      window.__gets = 0; window.__mode = null; window.__changed = 0;
      navigator.credentials.get = async function (o) {
        const n = ++window.__gets;
        if (window.__mode && n === 2) {
          const how = window.__mode; window.__mode = null; window.__changed++;
          if (how === 'decline') throw new DOMException('turned down by the test', 'NotAllowedError');
          if (how === 'challenge') { const ch = new Uint8Array(o.publicKey.challenge).slice(); ch[0] ^= 1; return prev({ publicKey: Object.assign({}, o.publicKey, { challenge: ch }) }); }
          const c = await prev(o), r = c.response, sig = new Uint8Array(r.signature).slice(); sig[sig.length - 1] ^= 1;
          return { id: c.id, rawId: c.rawId, type: c.type, authenticatorAttachment: c.authenticatorAttachment, getClientExtensionResults: () => c.getClientExtensionResults(),
            response: { authenticatorData: r.authenticatorData, clientDataJSON: r.clientDataJSON, signature: sig.buffer, userHandle: r.userHandle } };
        }
        return prev(o);
      };
    });
    const certAndCard = (did) => call(page, async () => {
      const proof = await window.keoIdentity.deviceProof(), c = proof.cert;
      const h = window.keoHello.cardBuild(proof, { helpers: [], seq: 1 }), b = window.keoHello.signedBytes(h);
      const sig = await window.keoIdentity.signWithDevice(b, proof.did);
      const pq = await window.keoIdentity.devicePq(b, proof.did, 'statement');
      const v = await window.keoHello.verifyCard(pq ? { hello: h, sig, pq } : { hello: h, sig }, { did: proof.did, audience: location.origin });
      return { via: c.via === undefined ? null : c.via, hasPq: !!c.pq, hasAssertion: !!c.assertion, cardOk: !!v && v.ok === true, cardWhy: v && v.error };
    });
    const recLog = (did) => call(page, async (d) => {
      const q = indexedDB.open('keo-identities');
      const rec = await new Promise((res, rej) => { q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(d); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; q.onerror = () => rej(q.error); });
      const l = { inception: rec.inception, sigs: rec.sigs, events: rec.events || [] }; if (rec.pqHead !== undefined) l.pqHead = rec.pqHead; return l;
    }, did);
    async function make(label, mode) {
      await call(page, () => window.keoIdentity.signOut());
      await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
      await page.evaluate((m) => { window.__gets = 0; window.__mode = m; window.__changed = 0; }, mode);
      const s0 = await signCount();
      const r = await call(page, (l) => window.keoIdentity.create({ label: l }), label);
      return { r, signs: (await signCount()) - s0, changed: await page.evaluate(() => window.__changed), gets: await page.evaluate(() => window.__gets) };
    }

    // ---------------------------------------------------------------- control
    let m = await make('Answer control', null);
    check('(control) three passkey requests were made, none changed (the passkey made, the inception signed, the session signed)', m.r.ok && m.gets === 2 && m.changed === 0 && m.signs === 3, [m.gets, m.changed, m.signs]);
    check('(control) the answer says certSigned true, with no signInAgain and no reason', m.r.ok && m.r.r.certSigned === true && m.r.r.signInAgain === undefined && m.r.r.certWhy === undefined, m.r.ok && [m.r.r.certSigned, m.r.r.signInAgain, m.r.r.certWhy]);
    let f = m.r.ok ? (await certAndCard(m.r.r.did)).r : null;
    check('(control) the certificate has no `via`, carries cert.pq and the passkey\'s assertion, and a card made at once verifies', !!f && f.via === null && f.hasPq && f.hasAssertion && f.cardOk === true, f);

    // ---------------------------------------------------------------- the three ways the third request goes wrong
    const cases = [
      { mode: 'decline', name: 'declined', signs: 2, why: /turned down/ },
      { mode: 'signature', name: 'signature flipped', signs: 3, why: /did not verify/ },
      { mode: 'challenge', name: 'wrong challenge', signs: 3, why: /did not verify/ }
    ];
    for (const c of cases) {
      m = await make('Answer ' + c.mode, c.mode);
      check('(' + c.name + ') the wrapper changed exactly one request, the third of this create (the second get), and the authenticator moved by ' + c.signs, m.changed === 1 && m.gets === 2 && m.signs === c.signs, [m.changed, m.gets, m.signs]);
      check('(' + c.name + ') the identity is made and signed in; the answer says certSigned false, signInAgain true, and gives the reason', m.r.ok && /^did:keo:/.test(m.r.r.did) && !!m.r.r.session && m.r.r.certSigned === false && m.r.r.signInAgain === true && c.why.test(m.r.r.certWhy || ''), m.r.ok ? [m.r.r.certSigned, m.r.r.signInAgain, m.r.r.certWhy] : m.r);
      f = m.r.ok ? (await certAndCard(m.r.r.did)).r : null;
      check('(' + c.name + ') the session is the inception certificate (via "inception", no cert.pq), NOT one that holds the bad answer', m.r.ok && m.r.r.session.cert.via === 'inception' && !m.r.r.session.cert.pq && !!f && f.via === 'inception' && !f.hasPq, [m.r.ok && Object.keys(m.r.r.session.cert), f]);
      check('(' + c.name + ') a card made by that session is refused, in the words that name the missing passkey signature', !!f && f.cardOk === false && /no passkey signed/.test(f.cardWhy || ''), f);
      const log = m.r.ok ? (await recLog(m.r.r.did)).r : null;
      const vc = log ? await kdN.verifyCurrent(log, m.r.r.did) : { ok: false, error: 'no record' };
      check('(' + c.name + ') the identity is kept and its log verifies as the present state (Node\'s reader, with the attestation)', vc.ok === true, vc.error);
      if (m.r.ok) {
        const s1 = await signCount();
        await call(page, () => window.keoIdentity.signOut());
        const si = await call(page, (d) => window.keoIdentity.signIn({ did: d }), m.r.r.did);
        const g = si.ok ? (await certAndCard(m.r.r.did)).r : null;
        check('(' + c.name + ') signing in afterwards (two prompts) gives the passkey-signed certificate and a card that verifies', si.ok && (await signCount()) - s1 === 2 && !!g && g.via === null && g.hasPq && g.hasAssertion && g.cardOk === true, si.ok ? [(await signCount()) - s1, g] : si);
      }
    }
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } finally { await ctx.close(); }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
