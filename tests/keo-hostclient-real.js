// Claiming a name on a keo-server host against a REAL authenticator. A person must approve the OS prompts.
// Usage: node tests/keo-hostclient-real.js <repo root> <package folder> <work dir> <keo-server folder>
// The package folder is a build (node extension/build.js <folder>) of the working tree; the work dir is outside the repository.
// A REAL keo-server host (the sibling repository's own code) is started on a loopback port by this script, so nothing leaves this machine.
// It checks what the virtual-authenticator test (tests/keo-hostclient-test.js) cannot: that a real passkey answers the ONE prompt the claim
// spends, how long that takes, and that the record kept sealed under the world key a real PRF output made opens again after a sign-in.
// Prompts, in order (each is announced BEFORE it starts, with the time, so the person knows one is coming):
//   1 + 2  create the identity: make the passkey, then sign the inception with it (the second follows the first at once)
//   3      the claim: the passkey vouches for this device to THAT host (the certificate that names the host's origin)
//   (none) a second claim for another name of the same identity: the host refuses it, and the certificate kept for the session is reused
//   4      sign in again after a reload; the kept record is then read back, which needs the same world key the first sign-in made
// What is NOT counted by default: the number of prompts. The person's own account of what appeared is the evidence for that. KEO_COUNT=1 adds a
// page-side wrapper around navigator.credentials.get and .create that counts the CALLS the shell makes (a call is a prompt the OS was asked to
// show, not proof the person saw one); it is off by default because a wrapper changes the thing under test (see installCounter).
// While a prompt is pending the script prints the page's focus and visibility whenever they change, and gives up after 150 s, closing its
// window. After the create it prints what the browser reported of the authenticator (attachment, transports) and the shell's own per-ceremony
// focus diagnostics. The shell's diag of the claim's ceremony (hostCertificate) stays inside that call and is not read.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real host claim test" for the extension id in the OS passkey
// settings if it is not wanted. The work dir holds the browser profile; delete it afterwards.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostclient-real.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const handles = require(path.join(SERVER, 'lib', 'handles.js'));
const ID = idOfPackage(EXT);
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator in a headless browser: a dry run of THIS SCRIPT only. It proves nothing about
// a real authenticator, and its output must never be reported as the real run.
const virtual = process.env.KEO_VIRTUAL === '1';
// how long a prompt may stay unanswered before the script gives up and closes its window
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForGate(page) {
  for (let i = 0; i < 200; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(1500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
// a call inside the shell page that never throws into the script: { ok, r } or { ok: false, e, name, status }
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), name: e && e.name, status: e && e.status }; }
}, [fn.toString(), arg]);
// OPT-IN (KEO_COUNT=1): counts the calls the shell makes to the credential API by wrapping navigator.credentials.get and .create in the page
// (see the header: calls, not prompts seen). Off by default because a wrapper is a change to the very thing under test: on 2026-12-02 a headed
// run with the wrapper stalled at the second prompt, and it was not established whether the wrapper had anything to do with that.
const count = process.env.KEO_COUNT === '1';
const installCounter = (page) => !count ? Promise.resolve() : page.evaluate(() => {
  if (window.__credCalls) return;
  window.__credCalls = { get: 0, create: 0 };
  ['get', 'create'].forEach((k) => { const orig = navigator.credentials[k].bind(navigator.credentials); navigator.credentials[k] = function () { window.__credCalls[k]++; return orig.apply(null, arguments); }; });
});
const credCalls = (page) => !count ? Promise.resolve(null) : page.evaluate(() => Object.assign({}, window.__credCalls));
// Waits for `promise` (a call that ends when the person has answered a prompt), printing the page's focus and visibility each time they change
// (read from outside, nothing in the page is touched), and gives up after limitMs with { timedOut: true }. A prompt that does not appear is
// then seen as a pending call and a page without focus, instead of a silent hang.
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
// the checks that need the count say so when it is off
const needCount = (name) => say('NOT MEASURED (KEO_COUNT=1 turns the call count on): ' + name);

(async () => {
  const host = await start({ dataDir: path.join(WORK, 'hcr-host-' + process.pid), dev: true, port: 0 });
  say('host: ' + host.host + ' (a real keo-server on a loopback port, started by this script)');
  const outside = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'hcr-profile-' + process.pid), Object.assign({
    headless: virtual, viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, virtual ? { channel: 'chromium' } : {}));
  try {
    // the owner's dev server is never to be reached: the port is refused and anything that asked for it is reported
    await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
    ctx.on('request', (r) => {
      const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
      let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
      if (own) outside.push(r.method() + ' ' + u);
    });
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    if (virtual) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable', { enableUI: false });
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
        hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
      say('KEO_VIRTUAL=1: a VIRTUAL authenticator answers, headless. This is a dry run of the script, not the real-authenticator run.');
    }
    await page.goto(`chrome-extension://${ID}/start.html`);
    await waitForGate(page);
    const env = await page.evaluate(async () => ({ ua: navigator.userAgent, uvpaa: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() }));
    say('browser: ' + env.ua); say('platform authenticator available: ' + env.uvpaa);
    await installCounter(page);
    await page.bringToFront();

    // ---- prompts 1 and 2: create
    say('>>> PROMPT 1 of 4 next: creating the passkey. Approve it (built-in authenticator / security key / phone).');
    say('>>> PROMPT 2 of 4 follows right after: signing the new identity with that passkey. Approve it too.');
    let t0 = Date.now();
    const made = await watch(page, 'create', inPage(page, () => window.keoIdentity.create({ label: 'Real host claim test' }).then((x) => ({ did: x.did, attachment: x.authenticatorAttachment, transports: x.transports, diag: x.diag }))), LIMIT_MS);
    say('create ' + (made.timedOut ? 'did NOT finish in ' + LIMIT_MS / 1000 + ' s' : 'finished after ' + Math.round((Date.now() - t0) / 1000) + ' s'));
    if (made.timedOut) throw new Error('create did not finish: a prompt was not answered or never appeared (see the page focus lines above). The window is closed by this script.');
    check('create: an identity is made on the real authenticator and signed in', made.ok && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed: ' + made.name + ': ' + made.e + ' (NotAllowedError means a prompt was dismissed or timed out; check the environment before suspecting the code)');
    const DID = made.r.did;
    say('DID: ' + DID);
    say('what the browser reported of the authenticator: attachment ' + made.r.attachment + ', transports ' + JSON.stringify(made.r.transports));
    say('the shell\'s own per-ceremony focus diagnostics: ' + JSON.stringify(made.r.diag));
    const afterCreate = await credCalls(page);
    if (count) say('credential calls so far: ' + JSON.stringify(afterCreate));

    // ---- prompt 3: the claim
    await page.bringToFront();
    say('>>> PROMPT 3 of 4 next: the claim. Your passkey vouches for this device to the host ' + host.host + '. Approve it.');
    outside.length = 0; t0 = Date.now();
    const c1 = await watch(page, 'claim', inPage(page, (a) => window.keoHostClient.claim(a), { name: 'realclaim', host: host.host }), LIMIT_MS);
    const claimMs = Date.now() - t0;
    if (c1.timedOut) throw new Error('the claim did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared (see the page focus lines above)');
    say('the claim finished after ' + (claimMs / 1000).toFixed(1) + ' s, which includes the person approving the prompt');
    const afterClaim = await credCalls(page);
    check('the claim succeeded: a record for realclaim@' + host.host + ', active, for this DID', c1.ok && c1.r.address === 'realclaim@' + host.host && c1.r.did === DID && c1.r.status === 'active' && c1.r.seq === 1, c1);
    if (count) check('the shell called the credential API once for the claim (get), and not create', afterClaim.get - afterCreate.get === 1 && afterClaim.create === afterCreate.create, { afterCreate, afterClaim });
    else needCount('the claim called the credential API exactly once');
    check('the shell page asked only the host it was told to', outside.length > 0 && outside.every((x) => new RegExp('^(GET|POST|OPTIONS) http://localhost:' + host.port + '/').test(x)), outside);
    const stored = host.store.handle('realclaim');
    check('the host holds the name for the DID', !!stored && stored.did === DID && stored.status === 'active', stored);
    const pub = await (await fetch(host.url + '/.well-known/keo/id/realclaim')).json();
    const hv = pub.ok ? await handles.verifyRecord(pub.record, { host: host.host, name: 'realclaim', hostKeyZ32: host.hostKey.publicZ32, now: Date.now() }) : { ok: false, error: 'no record published' };
    check('the host\'s own verifier accepts the record, signed by the host key, for this DID (the real passkey\'s assertion is inside the claim it rests on)', hv.ok && hv.did === DID && hv.status === 'active', hv);
    const cert = pub.ok && pub.record.claim.bundle.cert;
    check('the certificate the host got names the host\'s origin, carries the real passkey assertion, and is not the shell\'s own', !!cert && cert.aud === host.origin && !!cert.assertion && cert.via === undefined && cert.aud !== 'chrome-extension://' + ID, cert && { aud: cert.aud, via: cert.via, hasAssertion: !!cert.assertion });

    // ---- a second claim: no new call to the credential API
    const s1 = await credCalls(page);
    const c2 = await inPage(page, (a) => window.keoHostClient.claim(a), { name: 'realother', host: host.host });
    const s2 = await credCalls(page);
    say('the host answered the second name: ' + JSON.stringify({ ok: c2.ok, e: c2.e, status: c2.status }));
    check('a second name for the same identity is refused by the host, in its words, with its status', !c2.ok && c2.status === 409 && /one name to each identity/.test(c2.e), c2);
    if (count) check('...and the certificate kept for the session was reused: no new call to the credential API', s2.get === s1.get && s2.create === s1.create, { s1, s2 });
    else needCount('the second claim made no new call to the credential API (the person saw no prompt for it: tell me if one appeared)');

    // ---- prompt 4: sign in after a reload, then read the kept record back
    await page.evaluate(() => window.keoIdentity.signOut());
    await page.reload();
    await waitForGate(page);
    await installCounter(page);
    await page.bringToFront();
    say('>>> PROMPT 4 of 4 next: signing in again after a reload. Approve it.');
    const si = await watch(page, 'sign-in', inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((x) => x.session.did), DID), LIMIT_MS);
    if (si.timedOut) throw new Error('the sign-in did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared (see the page focus lines above)');
    check('sign in after a reload works', si.ok && si.r === DID, si);
    const rec = await inPage(page, () => window.keoHostClient.records());
    check('the kept record opens after the sign in (the world key the real PRF output makes is the same one that sealed it): realclaim@' + host.host,
      rec.ok && rec.r.length === 1 && rec.r[0].address === 'realclaim@' + host.host && rec.r[0].did === DID && rec.r[0].status === 'active', rec);
    const raw = await page.evaluate(async (d) => {
      const db = await new Promise((res, rej) => { const q = indexedDB.open('keo-hostclient'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      try { return await new Promise((res, rej) => { const t = db.transaction('records'), r = t.objectStore('records').get(d); t.oncomplete = () => res(r.result ? Array.from(r.result.ct) : null); t.onerror = () => rej(t.error); }); }
      finally { db.close(); }
    }, DID);
    const holds = (bytes, word) => Buffer.from(bytes).includes(Buffer.from(word));
    check('at rest the record is sealed: the name, the host and the DID cannot be read from it', !!raw && ['realclaim', host.host, DID].every((w) => !holds(raw, w)), raw && raw.length);
    // two console errors of the world frame that other tests leave out too (the home world's video player is blocked by the page's policy; a
    // geolocation request is refused by the permissions policy): counted and shown, not hidden
    const other = errors.filter((e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    say('console errors of the world frame that are not this feature\'s, left out of the check below: ' + other.length + ' (' + Array.from(new Set(other.map((e) => e.slice(0, 90)))).join(' | ') + ')');
    check('no other page errors', errors.filter((e) => other.indexOf(e) < 0).length === 0, errors.filter((e) => other.indexOf(e) < 0));
  } finally { await ctx.close(); await host.close(); }
  fs.writeFileSync(path.join(WORK, 'keo-hostclient-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say(failed.length ? 'FAILED: ' + failed.length + ' of ' + Object.keys(results).length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
