// The post-quantum key acts against a REAL authenticator. A person must approve the OS prompts (a phone, a security key or the OS's own provider).
// Usage: node tests/keo-pqkeys-real.js <repo root> <package folder> <work dir>
// The package folder is a build of the working tree (node extension/build.js <folder>) with the switches OFF as they ship. This script makes a COPY of it
// in the work dir and turns three lines over in the copy's keo-identity.js (it checks each is there exactly once): the post-quantum switch (OFF at load, with
// a setter the script calls, so that ONE passkey can make an identity without keys and then publish them), the mail-key publishing switch, and the
// mail key out of the inception (so the identity made here has neither key and "both keys in one act" can be run). The shipped package is not touched.
// What this checks that the virtual authenticator cannot: that a real passkey's PRF output opens the account secret every key is made from, that each
// signature the shell asks for is accepted, and that the number of prompts is what the design says. Prompts, in order (each is announced BEFORE it starts):
//   1 + 2  create the identity (no keys: the switch is off): make the passkey, then sign the inception with it
//   3      sign in again, with the switch on: an identity with no keys signs in with one prompt
//   4-7    publish BOTH keys in one act (publishKeys): 4 unlock the account secret, 5 sign the mail key's event, 6 sign the post-quantum keys' event,
//          7 sign the session's new certificate (so the identity can be verified at once, with no new sign-in)
//   (none) a card is made and checked by a verifier that knows nothing of this page: it must be accepted
//   8 + 9  sign out and sign in: an identity with keys asks two prompts (one unlocks the account secret, one signs the certificate that carries the new half)
//   10-12  replace the keys by the next version (rotatePq): unlock, sign the event, sign the new certificate
//   (none) a card again, checked the same way
//   13 + 14 sign out and sign in once more (version 2 keys)
// 14 prompts in all if nothing fails. KEO_COUNT=1 adds a page-side wrapper that counts the CALLS to navigator.credentials.get and .create (off by default:
// a wrapper changes the thing under test); without it the number of prompts is the person's account, not measured here. While a prompt is pending the
// script prints the page's focus and visibility whenever they change and gives up after 150 s on any step, closing its window.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator in a headless browser: a DRY RUN of THIS SCRIPT only. It proves nothing about a real
// authenticator and its output must never be reported as the real run.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real pq keys test" for the extension id in the OS passkey settings if it
// is not wanted. The work dir holds the browser profile and the package copy; delete it afterwards.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const kdN = require(path.join(REPO, 'shell', 'keo-did.js'));
const pqN = require(path.join(REPO, 'shell', 'keo-pq.js'));
const helloN = require(path.join(REPO, 'shell', 'keo-hello.js'));
const ID = idOfPackage(EXT);
const virtual = process.env.KEO_VIRTUAL === '1';
const count = process.env.KEO_COUNT === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }

// the lines turned over in the COPY, each of which must be there exactly once
const FLIPS = [
  ['var PQ_PRODUCE_ENABLED = false;', 'var PQ_PRODUCE_ENABLED = false; window.__pqSwitch = function (on) { PQ_PRODUCE_ENABLED = !!on; };'],
  ['var MAIL_KEY_PUBLISH_ENABLED = false;', 'var MAIL_KEY_PUBLISH_ENABLED = true;'],
  ['var MAIL_KEY_IN_INCEPTION = true;', 'var MAIL_KEY_IN_INCEPTION = false;']
];
function makeCopy(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  const f = path.join(dst, 'keo-identity.js'); let s = fs.readFileSync(f, 'utf8');
  for (const [from, to] of FLIPS) {
    if (s.split(from).length !== 2) throw new Error('the line "' + from + '" is not in ' + f + ' exactly once');
    s = s.replace(from, () => to);
  }
  fs.writeFileSync(f, s);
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
// one step: announce, run in the page, time it, report the prompts counted if counting
async function step(page, label, announce, fn, arg) {
  say('>>> ' + announce);
  const c0 = await calls(page), t0 = Date.now();
  const r = await watch(page, label, inPage(page, fn, arg), LIMIT_MS);
  const c1 = await calls(page);
  say(label + ' finished after ' + Math.round((Date.now() - t0) / 1000) + ' s' + (count ? ' (credential calls counted: ' + (c1 - c0) + ')' : ' (prompts NOT counted: the person\'s account is the evidence)'));
  if (r && r.timedOut) return { ok: false, e: 'gave up after ' + (LIMIT_MS / 1000) + ' s', timedOut: true, calls: count ? c1 - c0 : null };
  r.calls = count ? c1 - c0 : null;
  return r;
}
const logOf = (page, did) => inPage(page, async (d) => {
  const q = indexedDB.open('keo-identities');
  const rec = await new Promise((res, rej) => { q.onsuccess = () => { const r = q.result.transaction('identities').objectStore('identities').get(d); r.onsuccess = () => { q.result.close(); res(r.result); }; r.onerror = () => rej(r.error); }; q.onerror = () => rej(q.error); });
  return rec ? { inception: rec.inception, sigs: rec.sigs, events: rec.events || [], pqHead: rec.pqHead } : null;
}, did);
async function logChecks(page, did, label, expectEvents, expectVersion) {
  const l = await logOf(page, did);
  if (!l.ok || !l.r) { check(label + ': the kept log can be read', false, l); return null; }
  const log = l.r;
  const v = await kdN.verifyLog(log, did), cur = await kdN.verifyCurrent(log), head = v.ok && v.state.pq ? await pqN.verifyHead(log, did, v.state.pq) : 'no keys';
  check(label + ': the kept log verifies, the attestation covers its end, and it names ' + expectEvents.join(' then '), v.ok && cur.ok && head === null && JSON.stringify(log.events.map((e) => e.event.type)) === JSON.stringify(expectEvents) && v.state.pq && v.state.pq.version === expectVersion, [v.error, cur.error, head, log.events.map((e) => e.event.type), v.state && v.state.pq && v.state.pq.version]);
  return log;
}
async function cardCheck(page, label) {
  const card = await inPage(page, async () => window.keoCards.exportText());
  const cv = card.ok ? await helloN.verifyCard(helloN.cardFromText(card.r), { audience: 'chrome-extension://' + ID, pin: async () => ({ status: 'new' }) }) : null;
  check(label, card.ok && cv && cv.ok === true, [card.e, cv && cv.error]);
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const pkg = path.join(WORK, 'pkg-real');
  makeCopy(EXT, pkg);
  say('package copy with the three switches turned over: ' + pkg + (virtual ? '   [KEO_VIRTUAL=1: a DRY RUN with a virtual authenticator, NOT the real run]' : ''));
  const profile = path.join(WORK, 'profile-real');
  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless: virtual, viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${pkg}`, `--load-extension=${pkg}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, virtual ? { channel: 'chromium' } : {}));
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
    const env = await page.evaluate(async () => ({ ua: navigator.userAgent, uvpaa: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), caps: PublicKeyCredential.getClientCapabilities ? await PublicKeyCredential.getClientCapabilities() : null }));
    say('browser: ' + env.ua); say('platform authenticator available: ' + env.uvpaa);
    say('client capabilities (relevant): ' + JSON.stringify(env.caps && { prf: env.caps['extension:prf'], hybrid: env.caps.hybridTransport, uvpaa: env.caps.userVerifyingPlatformAuthenticator }));
    results.environment = { ok: true, detail: env };

    // ---- create, with the switch off
    const made = await step(page, 'create', 'PROMPT 1 and 2 coming: creating the passkey, then signing the new identity with it. Approve both.', () => window.keoIdentity.create({ label: 'Real pq keys test' }));
    check('create: succeeded on the real authenticator', made.ok && made.r && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed; nothing further can be tried. If this is NotAllowedError, check the environment (browser and OS passkey provider) before suspecting the code.');
    const DID = made.r.did;
    say('DID: ' + DID);
    let log = await logOf(page, DID); log = log.r;
    check('create: the new identity carries NO mail key and NO post-quantum member (the copy has the switches as the test needs them)', log && log.events.length === 0 && !log.inception.state.pq && !log.inception.state.encryption && !log.pqHead, log && { events: log.events.length, pq: !!log.inception.state.pq, enc: !!log.inception.state.encryption });

    // ---- sign in with the switch on (no keys yet: one prompt)
    await inPage(page, () => window.keoIdentity.signOut());
    await page.evaluate(() => window.__pqSwitch(true));
    const si = await step(page, 'sign-in 1', 'PROMPT 3 coming: signing in. An identity with no keys asks ONE prompt. Approve it.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in: works, no post-quantum member (nothing published yet)', si.ok && si.r && si.r.pq === undefined, si);

    // ---- both keys in one act
    const both = await step(page, 'publish both', 'PROMPTS 4 to 7 coming: publishing the mail key AND the post-quantum keys in one act: unlock the secret, sign the mail key event, sign the keys event, sign the new certificate. Approve each, one after another.', (d) => window.keoIdentity.publishKeys({ did: d }), DID);
    check('publishKeys: succeeded, both published, the certificate renewed so nobody has to sign in again', both.ok && both.r && both.r.published === true && both.r.mailKey && both.r.mailKey.seq === 1 && both.r.pq && both.r.pq.seq === 2 && both.r.certRenewed === true && both.r.signInAgain === false, both);
    if (count) check('publishKeys: FOUR credential requests were made', both.calls === 4, both.calls);
    log = await logChecks(page, DID, 'after publishKeys', ['set-encryption-key', 'set-pq'], 1);
    await cardCheck(page, 'a card made right after publishing is accepted by a verifier that knows nothing of this page');

    // ---- sign in with keys: two prompts
    await inPage(page, () => window.keoIdentity.signOut());
    const si2 = await step(page, 'sign-in 2', 'PROMPTS 8 and 9 coming: signing in with keys: unlock the account secret, then sign the certificate that carries the post-quantum half. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in with keys: works and reports the keys usable', si2.ok && si2.r && si2.r.pq && si2.r.pq.ok === true, si2);
    if (count) check('sign-in with keys: TWO credential requests were made', si2.calls === 2, si2.calls);
    await cardCheck(page, 'the card made after that sign-in is accepted');

    // ---- rotation
    const rot = await step(page, 'rotate', 'PROMPTS 10 to 12 coming: replacing the post-quantum keys by the next version: unlock the secret, sign the event, sign the new certificate. Approve each.', (d) => window.keoIdentity.rotatePq({ did: d }), DID);
    check('rotatePq: succeeded as a rotation to version 2 with the certificate renewed', rot.ok && rot.r && rot.r.published === true && rot.r.rotated === true && rot.r.version === 2 && rot.r.certRenewed === true && rot.r.signInAgain === false, rot);
    if (count) check('rotatePq: THREE credential requests were made', rot.calls === 3, rot.calls);
    log = await logChecks(page, DID, 'after the rotation', ['set-encryption-key', 'set-pq', 'set-pq'], 2);
    const last = log && log.events[log.events.length - 1];
    check('the rotation event carries both proofs and the attestation is the version 2 key\'s', last && !!last.sigs.pq && !!last.sigs.prevPq && log.pqHead.version === 2, last && Object.keys(last.sigs));
    await cardCheck(page, 'a card made right after the rotation is accepted');

    // ---- sign in again with the new keys
    await inPage(page, () => window.keoIdentity.signOut());
    const si3 = await step(page, 'sign-in 3', 'PROMPTS 13 and 14 coming: signing in again with the version 2 keys. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in after the rotation: works and reports the keys usable', si3.ok && si3.r && si3.r.pq && si3.r.pq.ok === true, si3);
    await cardCheck(page, 'the card made after that sign-in is accepted');
    check('no page errors', errors.length === 0, errors);
  } catch (e) {
    check('the script ran to its end', false, String(e && e.message || e));
  } finally { await ctx.close(); }
  fs.writeFileSync(path.join(WORK, 'keo-pqkeys-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say((virtual ? '[DRY RUN, virtual authenticator] ' : '') + (failed.length ? 'FAILED: ' + failed.length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')'));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
