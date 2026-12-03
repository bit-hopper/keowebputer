// Opening a person's pending group keys at sign-in against a REAL authenticator. A person must approve the OS prompts.
// Usage: node tests/keo-cxopen-real.js <repo root> <package folder> <work dir> <keo-server folder>
// The package folder is a build (node extension/build.js <folder>) of the working tree; the work dir is outside the repository and must be FRESH.
// A REAL keo-server host (the sibling repository's own code) is started on a loopback port by this script, so nothing leaves this machine. The private
// groups are made in Node by other people from real identity logs and put on the host over HTTP, with the identity this script makes in some of them
// (exactly as tests/keo-cxopen-wire-test.js does, which uses a VIRTUAL authenticator and is the place for the detail).
// What this checks that the virtual test cannot: that a real passkey's sign-in unlocks the account secret and the world key the page then opens the
// copies and seals the keys with, that those keys equal the ones Node made, and that a LATER real sign-in (a different PRF evaluation) reads them back.
// Prompts, in order (each is announced BEFORE it starts, with the time):
//   1 + 2  create the identity: make the passkey, then sign the inception with it (the second follows the first at once)
//   3      sign in again: the opening of the groups' keys runs in the background of THIS sign-in and must ask for nothing more
//   (none) a reload: the session is resumed with no prompt and the keys stay readable; nothing is opened (there is no secret)
//   4      sign out and sign in again: the keys opened at prompt 3 are read back with the world key this sign-in makes; nothing is fetched
// What is NOT counted by default: the number of prompts. The person's own account of what appeared is the evidence for that. KEO_COUNT=1 adds a
// page-side wrapper around navigator.credentials.get and .create that counts the CALLS the shell makes (off by default: a wrapper changes the thing
// under test, see keo-hostclient-real.js). While a prompt is pending the script prints the page's focus and visibility whenever they change and gives
// up after 150 s, closing its window.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator in a headless browser: a dry run of THIS SCRIPT only. It proves nothing about a real
// authenticator, and its output must never be reported as the real run.
// The passkey stays in the authenticator (a web page cannot delete one): remove "Real group keys test" for the extension id in the OS passkey
// settings if it is not wanted. The work dir holds the browser profile; delete it afterwards.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxopen-real.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js');
const F = require('./cxlog-fixtures.js');
const ID = idOfPackage(EXT);
const virtual = process.env.KEO_VIRTUAL === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hex = (b) => Buffer.from(b).toString('hex');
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
// a call inside the shell page that never throws into the script: { ok, r } or { ok: false, e, name }
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), name: e && e.name }; }
}, [fn.toString(), arg]);
const count = process.env.KEO_COUNT === '1';
const installCounter = (page) => !count ? Promise.resolve() : page.evaluate(() => {
  if (window.__credCalls) return;
  window.__credCalls = { get: 0, create: 0 };
  ['get', 'create'].forEach((k) => { const orig = navigator.credentials[k].bind(navigator.credentials); navigator.credentials[k] = function () { window.__credCalls[k]++; return orig.apply(null, arguments); }; });
});
const credCalls = (page) => !count ? Promise.resolve(null) : page.evaluate(() => Object.assign({}, window.__credCalls));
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
const needCount = (name) => say('NOT MEASURED (KEO_COUNT=1 turns the call count on): ' + name);
// the keys the page holds for a group, as { epoch: hex }
const keysOf = async (page, space) => {
  const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
  return o.ok ? o.r : { error: o.e };
};

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const host = await start({ dataDir: path.join(WORK, 'cxr-host-' + process.pid), dev: true, port: 0 });
  const origin = 'http://' + host.host;
  say('host: ' + host.host + ' (a real keo-server on a loopback port, started by this script)');
  const outside = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxr-profile-' + process.pid), Object.assign({
    headless: virtual, viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, virtual ? { channel: 'chromium' } : {}));
  try {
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
    const made = await watch(page, 'create', inPage(page, () => window.keoIdentity.create({ label: 'Real group keys test' }).then((x) => ({ did: x.did, attachment: x.authenticatorAttachment, transports: x.transports }))), LIMIT_MS);
    say('create ' + (made.timedOut ? 'did NOT finish in ' + LIMIT_MS / 1000 + ' s' : 'finished after ' + Math.round((Date.now() - t0) / 1000) + ' s'));
    if (made.timedOut) throw new Error('create did not finish: a prompt was not answered or never appeared (see the page focus lines above). The window is closed by this script.');
    check('create: an identity is made on the real authenticator and signed in', made.ok && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed: ' + made.name + ': ' + made.e + ' (NotAllowedError means a prompt was dismissed or timed out; check the environment before suspecting the code)');
    const DID = made.r.did;
    say('DID: ' + DID);
    say('what the browser reported of the authenticator: attachment ' + made.r.attachment + ', transports ' + JSON.stringify(made.r.transports));
    const afterCreate = await credCalls(page);
    check('(setup) nothing was started by creating the identity (only a sign-in has the secret)', (await page.evaluate(() => window.keoIdentity.groupKeys())) === null);

    // ---- the groups, made in Node by other people, the page's identity in some of them
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the identity\'s own log carries a mail key (read by Node, which seals to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);
    const people = {};
    for (const n of ['O', 'E', 'Z']) people[n] = await F.makePerson('inception');
    const { O, E, Z } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const post = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const all = Object.assign({ Q: Q }, people);
    const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(all).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    // 'vault': the page's identity stays. 1 create (O, Q, E); Z comes in, 2 add Z; E is taken out, 3 remove (O, Q, Z)
    await post('vault', O, 'genesis', { name: 'vault', host: host.host, policy: { join: 'invite', sealed: true } });
    await post('vault', O, 'member-add', { did: Q.did }); await post('vault', O, 'member-add', { did: E.did });
    const m1 = await ep.makeEpoch({ space: cxOf.vault, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const e1 = await post('vault', O, 'epoch', m1.body, m1.copies);
    await post('vault', O, 'member-add', { did: Z.did });
    const m2 = await ep.makeEpoch({ space: cxOf.vault, epoch: 2, prev: e1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([Z.did]) });
    const e2 = await post('vault', O, 'epoch', m2.body, m2.copies);
    await post('vault', O, 'member-remove', { did: E.did });
    const m3 = await ep.makeEpoch({ space: cxOf.vault, epoch: 3, prev: e2, reason: 'remove', history: false, recipients: sealTo([O.did, Q.did, Z.did]) });
    await post('vault', O, 'epoch', m3.body, m3.copies);
    // 'shut': the page's identity is taken out at the second key change
    await post('shut', O, 'genesis', { name: 'shut', host: host.host, policy: { join: 'invite', sealed: true } });
    await post('shut', O, 'member-add', { did: Q.did }); await post('shut', O, 'member-add', { did: E.did });
    const s1 = await ep.makeEpoch({ space: cxOf.shut, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const se1 = await post('shut', O, 'epoch', s1.body, s1.copies);
    await post('shut', O, 'member-remove', { did: Q.did });
    const s2 = await ep.makeEpoch({ space: cxOf.shut, epoch: 2, prev: se1, reason: 'remove', history: false, recipients: sealTo([O.did, E.did]) });
    await post('shut', O, 'epoch', s2.body, s2.copies);
    const want = { vault: { 1: hex(m1.key), 2: hex(m2.key), 3: hex(m3.key) }, shut: { 1: hex(s1.key) } };
    const listed = await inPage(page, async (h) => { const out = []; for (const n of ['vault', 'shut']) out.push(await window.keoCxList.add({ host: h, name: n })); return out; }, host.host);
    check('(setup) two groups made on the host by other people and put on the identity\'s list', listed.ok && eq(listed.r, [true, true]), listed);

    // ---- prompt 3: sign in, and the keys are opened in its background
    await page.evaluate(() => window.keoIdentity.signOut());
    await page.bringToFront();
    say('>>> PROMPT 3 of 4 next: signing in. The opening of the groups\' keys runs in the background of this sign-in and must not ask for anything more. Approve it.');
    outside.length = 0; t0 = Date.now();
    const si = await watch(page, 'sign-in', inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session, groupKeys: o.groupKeys, text: JSON.stringify(o) })), DID), LIMIT_MS);
    if (si.timedOut) throw new Error('the sign-in did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared (see the page focus lines above)');
    const answeredMs = Date.now() - t0;
    const rep = await inPage(page, () => window.keoIdentity.whenGroupKeys());
    const totalMs = Date.now() - t0;
    say('the sign-in answered after ' + (answeredMs / 1000).toFixed(1) + ' s (this includes the person approving the prompt); the opening was over after ' + (totalMs / 1000).toFixed(1) + ' s');
    check('the real sign-in works and its answer says only that opening started, naming no group', si.ok && si.r.session === true && eq(si.r.groupKeys, { started: true }) && !/vault|shut/.test(si.r.text), si);
    const r1 = rep.ok && rep.r;
    const g = (n) => r1 && r1.report && r1.report.groups.find((x) => x.name === n);
    const states = (n) => g(n) && g(n).epochs.map((e) => e.state);
    check('the opening finished with a report and no error', !!r1 && r1.state === 'done' && r1.error === null && r1.report.stopped === false && r1.report.groups.length === 2, rep);
    check('"vault": opened from this person\'s copy, the step followed, the removal opened from its copy', eq(states('vault'), ['opened', 'reached', 'opened']), g('vault'));
    check('"shut": the first opened, the removal says it was not made for this person', eq(states('shut'), ['opened', 'not-in']), g('shut'));
    const kv = await keysOf(page, cxOf.vault), ks = await keysOf(page, cxOf.shut);
    check('the page holds the keys of "vault" 1, 2 and 3 and each is the key Node made', eq(kv, want.vault), kv);
    check('...and of "shut" only the first', eq(ks, want.shut), ks);
    const mine = outside.filter((x) => x.indexOf(origin) >= 0), foreign = outside.filter((x) => x.indexOf(origin) < 0);
    check('the page sent the host nothing but plain GETs, and nothing anywhere else', mine.length > 0 && mine.every((x) => /^GET /.test(x)) && foreign.length === 0, outside);
    const afterSignIn = await credCalls(page);
    if (count) check('the whole of it, the sign-in and the opening, called the credential API once (get), and not create', afterSignIn.get - afterCreate.get === 1 && afterSignIn.create === afterCreate.create, { afterCreate, afterSignIn });
    else needCount('the sign-in and the opening called the credential API exactly once (the person saw one prompt for it: say if more appeared)');

    // ---- a reload: resumed with no prompt, the keys readable, nothing opened
    await page.reload();
    await waitForGate(page);
    await installCounter(page);
    outside.length = 0;
    const back = await inPage(page, async (sp) => ({ session: !!(await window.keoIdentity.current()), run: window.keoIdentity.groupKeys(), epochs: await window.keoEpochKeys.epochs(sp) }), cxOf.vault);
    check('after a reload (no prompt expected: tell me if one appeared) the session is resumed, no opening ran, and the keys are readable', back.ok && back.r.session === true && back.r.run === null && eq(back.r.epochs, [1, 2, 3]), back);
    check('...and the page asked the host for nothing', outside.filter((x) => x.indexOf(origin) >= 0).length === 0, outside);

    // ---- prompt 4: sign out, sign in again: the keys are read back, nothing is fetched
    await page.evaluate(() => window.keoIdentity.signOut());
    const closed = await inPage(page, (sp) => window.keoEpochKeys.get(sp, 1).then(() => 'answered', (e) => e.message), cxOf.vault);
    check('signed out, the keys are refused ("Sign in") and nothing is deleted', closed.ok && /Sign in/.test(closed.r), closed);
    await page.bringToFront();
    say('>>> PROMPT 4 of 4 next: signing in again. The keys opened at prompt 3 must open again with this sign-in\'s world key, and nothing must be fetched. Approve it.');
    outside.length = 0;
    const si2 = await watch(page, 'sign-in 2', inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => !!o.session), DID), LIMIT_MS);
    if (si2.timedOut) throw new Error('the second sign-in did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared (see the page focus lines above)');
    const rep2 = await inPage(page, () => window.keoIdentity.whenGroupKeys());
    const r2 = rep2.ok && rep2.r, g2 = (n) => r2 && r2.report && r2.report.groups.find((x) => x.name === n);
    check('the second real sign-in works', si2.ok && si2.r === true, si2);
    check('...it finds everything already held (the keys sealed by the first sign-in\'s world key opened by this one\'s) and the removal still not for this person',
      !!r2 && eq(g2('vault').epochs.map((e) => e.state), ['held', 'held', 'held']) && eq(g2('shut').epochs.map((e) => e.state), ['held', 'not-in']), r2 && r2.report);
    check('...so the host was asked for no copy', outside.filter((x) => /\/copy\//.test(x)).length === 0, outside);
    check('the keys read back are still the ones Node made', eq(await keysOf(page, cxOf.vault), want.vault) && eq(await keysOf(page, cxOf.shut), want.shut));
    const other = errors.filter((e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    say('console errors of the world frame that are not this feature\'s, left out of the check below: ' + other.length + ' (' + Array.from(new Set(other.map((e) => e.slice(0, 90)))).join(' | ') + ')');
    check('no other page errors', errors.filter((e) => other.indexOf(e) < 0).length === 0, errors.filter((e) => other.indexOf(e) < 0));
  } finally { await ctx.close(); await host.close(); }
  fs.writeFileSync(path.join(WORK, 'keo-cxopen-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say(failed.length ? 'FAILED: ' + failed.length + ' of ' + Object.keys(results).length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
