// Claiming a name on a keo-server host with an identity that has POST-QUANTUM KEYS, against a REAL authenticator. A person must approve the OS prompts.
// Usage: node tests/keo-pqhost-real.js <repo root> <package folder> <work dir> <keo-server folder>
// The package folder is a build of the working tree (node extension/build.js <folder>) with the switches OFF as they ship. This script makes a COPY of it in
// the work dir and turns three lines over in the copy's keo-identity.js (it checks each is there exactly once), exactly as tests/keo-pqkeys-real.js does:
// the post-quantum switch (off at load, with a setter), the mail-key publishing switch, and the mail key out of the inception. The shipped package is not touched.
// A REAL keo-server (the sibling repository's own code) is started on a loopback port by this script, so nothing leaves this machine.
// What this checks that the virtual authenticator cannot: that the HOST-CERTIFICATE ceremony of an identity with keys (keo-identity.js hostCertificate: one prompt
// unlocks the account secret, a second signs the certificate with `cert.pq` inside it) is answered by a real passkey, that a real host accepts the claim that
// rests on it, and that the number of prompts is what the design says. tests/keo-pqkeys-real.js covers publishing, rotating and signing in; it makes no claim.
// Prompts, in order (each is announced BEFORE it starts):
//   1 + 2  create the identity (no keys: the switch is off): make the passkey, then sign the inception with it
//   3      sign in again with the switch on (an identity with no keys asks one prompt)
//   4-7    publish BOTH keys in one act (publishKeys): unlock, mail key event, keys event, the renewed session certificate
//   8 + 9  the CLAIM: unlock the account secret, then sign the certificate that names the host's origin and carries the post-quantum half
//   (none) a second name for the same identity: the host refuses it and the certificate kept for the session is reused
//   10+11  sign out, reload, sign in (an identity with keys asks two prompts), then read the kept record back
// 11 prompts in all if nothing fails. KEO_COUNT=1 adds a page-side wrapper that counts the CALLS to navigator.credentials.get and .create (off by default: a
// wrapper changes the thing under test); without it the number of prompts is the person's account, not measured here. While a prompt is pending the script
// prints the page's focus and visibility whenever they change and gives up after 150 s on any step, closing its window.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator in a headless browser: a DRY RUN of THIS SCRIPT only. It proves nothing about a real
// authenticator and its output must never be reported as the real run.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real pq host test" for the extension id in the OS passkey settings if it is not
// wanted. The work dir holds the browser profile, the package copy and the host's data; delete it afterwards.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-pqhost-real.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const handles = require(path.join(SERVER, 'lib', 'handles.js'));
const ID = idOfPackage(EXT);
const virtual = process.env.KEO_VIRTUAL === '1';
const count = process.env.KEO_COUNT === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const needCount = (name) => say('NOT MEASURED (KEO_COUNT=1 turns the call count on): ' + name);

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
  catch (e) { return { ok: false, e: (e && e.message) || String(e), name: e && e.name, status: e && e.status }; }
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

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const pkg = path.join(WORK, 'pkg-real');
  makeCopy(EXT, pkg);
  say('package copy with the three switches turned over: ' + pkg + (virtual ? '   [KEO_VIRTUAL=1: a DRY RUN with a virtual authenticator, NOT the real run]' : ''));
  const host = await start({ dataDir: path.join(WORK, 'pqh-host'), dev: true, port: 0 });
  say('host: ' + host.host + ' (a real keo-server on a loopback port, started by this script)');
  const profile = path.join(WORK, 'profile-real');
  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, Object.assign({ headless: virtual, viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${pkg}`, `--load-extension=${pkg}`] }, virtual ? { channel: 'chromium' } : {}));
  const errors = [], outside = [];
  try {
    // the owner's dev server is never to be reached: the port is refused
    await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
    ctx.on('request', (r) => {
      const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
      let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
      if (own) outside.push(r.method() + ' ' + u);
    });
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
    const made = await step(page, 'create', 'PROMPT 1 and 2 coming: creating the passkey, then signing the new identity with it. Approve both.', () => window.keoIdentity.create({ label: 'Real pq host test' }));
    check('create: succeeded on the real authenticator', made.ok && made.r && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed; nothing further can be tried. If this is NotAllowedError, check the environment (browser and OS passkey provider) before suspecting the code.');
    const DID = made.r.did;
    say('DID: ' + DID);

    // ---- sign in with the switch on (no keys yet), then publish both keys
    await inPage(page, () => window.keoIdentity.signOut());
    await page.evaluate(() => window.__pqSwitch(true));
    const si = await step(page, 'sign-in 1', 'PROMPT 3 coming: signing in. An identity with no keys asks ONE prompt. Approve it.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in: works, no post-quantum member yet', si.ok && si.r && si.r.pq === undefined, si);
    const both = await step(page, 'publish both', 'PROMPTS 4 to 7 coming: publishing the mail key AND the post-quantum keys in one act: unlock the secret, sign the mail key event, sign the keys event, sign the new certificate. Approve each, one after another.', (d) => window.keoIdentity.publishKeys({ did: d }), DID);
    check('publishKeys: succeeded, both published, the certificate renewed', both.ok && both.r && both.r.published === true && both.r.certRenewed === true, both);
    if (count) check('publishKeys: FOUR credential requests were made', both.calls === 4, both.calls);
    if (!both.ok) throw new Error('publishKeys failed; the claim cannot be tried for an identity with keys.');

    // ---- the claim: the host-certificate ceremony of an identity with keys
    await page.bringToFront();
    const cl = await step(page, 'claim', 'PROMPTS 8 and 9 coming: the claim. First your passkey unlocks the account secret, then it signs the certificate that names the host ' + host.host + ' and carries the post-quantum half. Approve both.', (a) => window.keoHostClient.claim(a), { name: 'realpq', host: host.host });
    check('the claim succeeded: a record for realpq@' + host.host + ', active, for this DID', cl.ok && cl.r.address === 'realpq@' + host.host && cl.r.did === DID && cl.r.status === 'active' && cl.r.seq === 1, cl);
    if (count) check('the claim made TWO credential requests, both get', cl.calls === 2, cl.calls);
    else needCount('the claim called the credential API exactly twice');
    const stored = host.store.handle('realpq');
    check('the host holds the name for the DID', !!stored && stored.did === DID && stored.status === 'active', stored);
    const pub = await (await fetch(host.url + '/.well-known/keo/id/realpq')).json();
    const hv = pub.ok ? await handles.verifyRecord(pub.record, { host: host.host, name: 'realpq', hostKeyZ32: host.hostKey.publicZ32, now: Date.now() }) : { ok: false, error: 'no record published' };
    check('the host\'s own verifier accepts the record, signed by the host key, for this DID', hv.ok && hv.did === DID && hv.status === 'active', hv);
    const cert = pub.ok && pub.record.claim.bundle.cert, msg = pub.ok && pub.record.claim.msg;
    check('the certificate the host got names the host\'s origin, carries the real passkey assertion AND a post-quantum signature, and is not the shell\'s own',
      !!cert && cert.aud === host.origin && !!cert.assertion && !!cert.pq && cert.pq.alg === 'ml-dsa-44' && typeof cert.pq.sig === 'string' && cert.via === undefined && cert.aud !== 'chrome-extension://' + ID,
      cert && { aud: cert.aud, assertion: !!cert.assertion, pq: cert.pq && Object.keys(cert.pq), via: cert.via });
    check('the claim\'s statement carries the DEVICE\'s post-quantum signature, and the bundle carries the log\'s attestation',
      !!msg && !!msg.pq && !!pub.record.claim.bundle.pqHead, { msgPq: !!(msg && msg.pq), pqHead: !!(pub.record.claim.bundle && pub.record.claim.bundle.pqHead) });
    check('the shell page asked only the host it was told to', outside.length > 0 && outside.every((x) => new RegExp('^(GET|POST|OPTIONS) http://localhost:' + host.port + '/').test(x)), outside);

    // ---- a second name: refused by the host, the certificate kept for the session is reused
    const s1 = await calls(page);
    const c2 = await inPage(page, (a) => window.keoHostClient.claim(a), { name: 'realother', host: host.host });
    const s2 = await calls(page);
    check('a second name for the same identity is refused by the host, in its words, with its status', !c2.ok && c2.status === 409 && /one name to each identity/.test(c2.e), c2);
    if (count) check('...and the certificate kept for the session was reused: no new call to the credential API', s2 === s1, { s1, s2 });
    else needCount('the second claim made no new call to the credential API (tell me if a prompt appeared for it)');

    // ---- sign out, reload, sign in with keys, read the kept record back
    await inPage(page, () => window.keoIdentity.signOut());
    await page.reload();
    await sleep(3500);
    await installCounter(page);
    await page.bringToFront();
    const si2 = await step(page, 'sign-in 2', 'PROMPTS 10 and 11 coming: signing in after a reload with keys: unlock the account secret, then sign the certificate that carries the post-quantum half. Approve both.', (d) => window.keoIdentity.signIn({ did: d }), DID);
    check('sign-in with keys after a reload: works and reports the keys usable', si2.ok && si2.r && si2.r.pq && si2.r.pq.ok === true, si2);
    if (count) check('sign-in with keys: TWO credential requests were made (counted from the reload)', si2.calls === 2, si2.calls);
    const rec = await inPage(page, () => window.keoHostClient.records());
    check('the kept record opens after the sign-in (the world key the real PRF output makes is the one that sealed it): realpq@' + host.host,
      rec.ok && rec.r.length === 1 && rec.r[0].address === 'realpq@' + host.host && rec.r[0].did === DID && rec.r[0].status === 'active', rec);
    check('no page errors', errors.length === 0, errors);
  } catch (e) {
    check('the script ran to its end', false, String(e && e.message || e));
  } finally { await ctx.close(); await host.close(); }
  fs.writeFileSync(path.join(WORK, 'keo-pqhost-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say((virtual ? '[DRY RUN, virtual authenticator] ' : '') + (failed.length ? 'FAILED: ' + failed.length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')'));
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
