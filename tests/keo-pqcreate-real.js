// CREATING an identity WITH post-quantum keys against a REAL authenticator: the third prompt, which signs the first session's certificate (shell/keo-identity.js
// doCreate). A person must approve the OS prompts and keep their hands off the mouse and keyboard for the whole run (a minute or two). One browser, one origin,
// the package AS IT SHIPS (the switch is ON since 2026-12-22, so no copy and no setter). No virtual authenticator is attached, so whatever the OS offers answers.
// Usage: [KEO_COUNT=1] [KEO_VIRTUAL=1] node tests/keo-pqcreate-real.js <repo root> <package folder, built as it ships> <work dir>
// Prompts, in order (each is announced BEFORE it starts):
//   1 + 2 + 3  create the identity: make the passkey, sign the inception, sign the session certificate (the third prompt, asked straight after the second)
//   4 + 5      sign out, then sign in: unlock the account secret, then sign the certificate that carries the post-quantum half
// 5 prompts in all if nothing fails. KEO_COUNT=1 adds a page-side pass-through counting the CALLS to navigator.credentials.get and .create (off by default: a
// wrapper changes the thing under test); without it the prompt count is the person's account, not measured here.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator with PRF in a headless browser: a DRY RUN of THIS SCRIPT only. It proves nothing about a real
// authenticator and its output must never be reported as the real run.
// What this checks that the virtual authenticator cannot: that a real authenticator answers the third request made straight after the second (the page's own diag
// says whether the page had focus at each step), that the passkey signs a certificate with the post-quantum half inside, and that the session create made is the
// passkey-signed one: with NO sign-in in between, the kept log, the certificate and a card made at once are accepted by Node's readers. A second device cannot be
// connected here, so "a peer accepts it" is shown by Node's reader, not by a peer.
// NOT shown: a second device, link or restore, a host, another operating system, a phone or security key as the authenticator, a third prompt turned down on a real
// authenticator.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real pq create" for the extension id in the OS passkey settings if it is not
// wanted. The work dir holds the browser profile; delete it afterwards. A step gives up after 150 s.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const pqN = require(path.join(REPO, 'shell', 'keo-pq.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const ID = idOfPackage(EXT), ORIGIN = 'chrome-extension://' + ID;
const virtual = process.env.KEO_VIRTUAL === '1';
const count = process.env.KEO_COUNT === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }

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
const recOf = (page, did) => inPage(page, async (d) => {
  const q = indexedDB.open('keo-identities');
  const rec = await new Promise((res, rej) => { q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(d); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; q.onerror = () => rej(q.error); });
  return rec ? { inception: rec.inception, sigs: rec.sigs, events: rec.events || [], pqHead: rec.pqHead, credentialId: rec.credentialId } : null;
}, did);

// what Node's readers say about the certificate of the session that is signed in now, against the log kept for it
async function certChecks(label, page, did, cert) {
  const rec = (await recOf(page, did)).r;
  const log = { inception: rec.inception, sigs: rec.sigs, events: rec.events, pqHead: rec.pqHead };
  const cur = await kdN.verifyCurrent(log, did);
  check(label + ': the kept log verifies as the identity\'s present state (Node\'s reader, with the post-quantum attestation)', cur.ok === true, cur.error);
  const v = await kdN.verifyLog(log, did);
  const pqErr = v.ok && cert ? await pqN.certPqError(cert, v.state.pq) : 'no log or no certificate';
  check(label + ': the certificate carries cert.pq and the post-quantum key in the log verifies it', !!cert && !!cert.pq && pqErr === null, pqErr);
  const key = v.ok ? v.state.authority.keys.filter((k) => k.id === rec.credentialId)[0] : null;
  const ass = key && cert && cert.assertion ? await kdN.verifyAssertion(Object.assign({ keyId: rec.credentialId }, cert.assertion), key.jwk, await kdN.eventHash(Object.assign({}, cert, { assertion: undefined }))) : false;
  check(label + ': the real passkey\'s assertion covers the certificate with cert.pq inside, and it is not an inception certificate', ass === true && cert.via === undefined, { ass, via: cert && cert.via });
  const card = await inPage(page, async () => window.keoCards.exportText());
  const cm = card.ok ? helloN.cardFromText(card.r) : null;
  const cv = card.ok ? await helloN.verifyCard(cm, { audience: ORIGIN, pin: async () => ({ status: 'new' }) }) : null;
  check(label + ': a card made now, with no sign-in in between, carries the device\'s post-quantum signature and is accepted by Node\'s reader', card.ok && !!cm.pq && cv.ok === true, [card.e, cv && cv.error]);
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const same = (f) => fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f)));
  check('(setup) the package holds keo-identity.js and keo-cards.js as the repository\'s (so the working tree is what runs)', same('keo-identity.js') && same('keo-cards.js'));
  check('(setup) the shipped file has the post-quantum switch ON and no setter', /var PQ_PRODUCE_ENABLED = true;/.test(fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8')) && !/__pqSwitch/.test(fs.readFileSync(path.join(EXT, 'keo-identity.js'), 'utf8')));
  say('origin: ' + ORIGIN + (virtual ? '   [KEO_VIRTUAL=1: a DRY RUN with a virtual authenticator, NOT the real run]' : ''));
  if (Object.values(results).some((r) => !r.ok)) { say('Stopping: the setup is wrong.'); process.exit(1); }
  if (!virtual) say('Have the OS passkey prompt ready. Five approvals are coming; each is announced first. Do not touch the browser window.');
  const profile = path.join(WORK, 'profile-create');
  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless: virtual, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, virtual ? { channel: 'chromium' } : {}));
  const errors = [];
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|beforeunload/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    if (virtual) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable', { enableUI: false });
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    }
    await page.goto(`chrome-extension://${ID}/start.html#guest`);
    await sleep(3500);
    await page.bringToFront();
    await installCounter(page);
    const ready = await page.evaluate(() => !!(window.keoIdentity && window.keoIdentity.create && window.keoCards && window.keoPq));
    check('the shell page has the identity, cards and post-quantum modules', ready);
    const env = await page.evaluate(async () => ({ ua: navigator.userAgent, uvpaa: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() }));
    say('browser: ' + env.ua); say('platform authenticator available: ' + env.uvpaa);

    // ---- prompts 1 + 2 + 3: the identity
    const made = await step(page, 'create', 'PROMPTS 1, 2 and 3 coming: making the passkey, signing the new identity, then signing the session, which carries post-quantum keys. Approve all three.', () => window.keoIdentity.create({ label: 'Real pq create' }));
    check('create: an identity is made on the real authenticator', made.ok && made.r && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed. If this is NotAllowedError, check the environment (browser and OS passkey provider) before suspecting the code.');
    const DID = made.r.did;
    say('DID: ' + DID);
    say('what the page saw at each step of create: ' + JSON.stringify(made.r.diag));
    if (count) check('create: THREE credential requests were made', made.calls === 3, made.calls);
    check('create: the answer says the session certificate was signed by the passkey (certSigned true, no signInAgain, no reason)', made.r.certSigned === true && made.r.signInAgain === undefined && made.r.certWhy === undefined, [made.r.certSigned, made.r.signInAgain, made.r.certWhy]);
    check('create: the diagnostic names the third step, "signing in to the new identity"', (made.r.diag || []).some((d) => d.step === 'signing in to the new identity'), made.r.diag);
    await certChecks('after create', page, DID, made.r.session && made.r.session.cert);
    const ps = await inPage(page, () => window.keoIdentity.pqState());
    check('pqState: keys present (version 1) and this device can sign', ps.ok && ps.r.hasKeys === true && ps.r.version === 1 && ps.r.thisDeviceCanSign === true, ps);

    // ---- prompts 4 + 5: sign out, sign in
    await inPage(page, () => window.keoIdentity.signOut());
    const si = await step(page, 'sign-in', 'PROMPTS 4 and 5 coming: signing in: unlock the account secret, then sign the certificate that carries the post-quantum half. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in: succeeded with the post-quantum key usable', si.ok && si.r && si.r.pq && si.r.pq.ok === true, si);
    if (count) check('sign-in: TWO credential requests were made', si.calls === 2, si.calls);
    if (si.ok) await certChecks('after sign-in', page, DID, si.r.session && si.r.session.cert);

    check('no page errors', errors.length === 0, errors.slice(0, 5));
  } catch (e) {
    check('the run was not stopped by an exception', false, String(e && e.stack || e).slice(0, 700));
  } finally { await ctx.close(); }
  const bad = Object.entries(results).filter(([, r]) => !r.ok);
  say((virtual ? '[DRY RUN, virtual authenticator] ' : '[REAL authenticator] ') + (bad.length ? bad.length + ' FAILED of ' + Object.keys(results).length : 'ALL PASSED (' + Object.keys(results).length + ')'));
  if (!virtual) say('Remove the passkey "Real pq create" for this extension id in the OS passkey settings if it is not wanted.');
  process.exit(bad.length ? 1 : 0);
})();
