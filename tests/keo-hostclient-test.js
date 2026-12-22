// Claiming a name on a keo-server host from the shell (shell/keo-hostclient.js, keo-identity.js hostCertificate, the bridge ops host.claim and
// host.records, the purge when an identity is removed), against REAL keo-server hosts started on loopback ports by this test (the host's own
// code, lib/server.js, from the sibling repository) and a virtual authenticator.
// Usage: [KEO_HEADLESS=1] node tests/keo-hostclient-test.js <repo root> <package folder> <work dir> <keo-server folder>
//        (headed unless KEO_HEADLESS=1; the package is as built, with the extension's own manifest: no host permission is added for the hosts)
// Parts:
//   A  the package loads the module; its rules for names and hosts agree with the host's (a table run on both); nothing is sent for what a host
//      would refuse; nobody signed in is refused, through the bridge too
//   B  a claim as the shell makes it: one passkey prompt, the certificate names that host only, the host's record (signed by the host's key, the
//      DID the identity's, checked here with the host's own verifier), kept sealed, read back after a reload and a new sign-in; the second name of
//      an identity refused by the host with no new prompt; the same identity on a second host (a second certificate)
//   C  a certificate for another host (and the shell's own certificate) is refused by the host; the same statement with the right certificate passes
//   D  a second identity claiming a taken name is refused and changes nothing; the no-prompt certificate of an identity just made
//   E  the pinned host key: a host that comes back with another key under the same address is refused before anything is sent
//   F  what a host answers wrongly (a record signed by another key, for another identity, released, for another claim, dated in the future, in the old format that carried an expiry, for another name;
//      a host with no host record, a host record for another host, no host at all) is refused and kept nowhere, with a good fake as the control
//   M  moving a name to another host (a claim on the new host, then a pointer on the old one): refusals that send nothing, the order that keeps the old name
//      safe when the new host refuses, at most two passkey prompts, the old host's record (signed pointer, 410 on its own address), coming back, what a host
//      answers wrongly to a move, the question of the bridge op with both addresses
//   G  the bridge op: the question the shell asks (Cancel sends nothing, Claim sends), the kind of certificate is not the world's to choose, the
//      answer has no keys in it, and removing the identity removes what was kept
// NOT shown: a real authenticator (a virtual one never shows prompt-timing or focus problems), a real network or TLS (http on 127.0.0.1 only),
// a host under another name than localhost:<port>, a real second computer, a screen (there is none).
const fs = require('fs');
const path = require('path');
const http = require('http');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostclient-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const kdNode = require(path.join(REPO, 'shell', 'keo-did.js'));
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const hostkey = require(path.join(SERVER, 'lib', 'hostkey.js'));
const handles = require(path.join(SERVER, 'lib', 'handles.js'));
const stmt = require(path.join(SERVER, 'lib', 'statement.js'));
const names = require(path.join(SERVER, 'lib', 'names.js'));
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 800) : '')); }
const note = (s) => console.log('NOTE ' + s);
const errors = [];

// ---- hosts: real ones (the host's own code) and a fake one that answers wrongly on purpose
let hostN = 0;
async function realHost(dir, port) { return start({ dataDir: path.join(WORK, 'hc-host-' + process.pid + '-' + (dir || hostN++)), dev: true, port: port || 0 }); }
async function fakeHost() {
  const key = await hostkey.generateHostKey(), other = await hostkey.generateHostKey();
  const F = { mode: 'good', posts: 0, key, hostRecordMode: 'good', relMode: 'good', releases: 0, moveMode: 'good', moves: 0 };
  F.server = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    const send = (code, o) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method === 'GET' && req.url === '/.well-known/keo/host.json') {
      if (F.hostRecordMode === 'none') return send(404, { ok: false });
      return hostkey.hostRecord(F.hostRecordMode === 'otherhost' ? 'someone.else:1' : F.host, key, new Date().toISOString(), true).then((r) => send(200, r));
    }
    if (req.method === 'POST' && req.url === '/handles') {
      F.posts++;
      const chunks = []; req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        const o = JSON.parse(Buffer.concat(chunks).toString('utf8')), h = o.msg.hello, now = Date.now(), m = F.mode;
        const att = { v: m === 'oldFormat' ? 1 : 2, type: 'handle', host: F.host, name: m === 'wrongName' ? 'someotherna' : h.name, did: m === 'otherDid' ? 'did:keo:z:' + 'A'.repeat(43) : h.did,
          claim: m === 'otherClaim' ? 'A'.repeat(43) : await stmt.helloHash(h), seq: 1, status: m === 'released' ? 'released' : 'active',
          time: new Date(m === 'future' ? now + 86400000 : now).toISOString() };
        if (m === 'oldFormat') att.exp = new Date(now + 7 * 86400000).toISOString();
        const sig = await hostkey.signHost((m === 'wrongKey' ? other : key).privateKey, 'handle', att);
        send(200, { ok: true, record: { attestation: att, sig }, address: att.name + '@' + F.host });
      });
      return;
    }
    // a release: F.relMode 'good' says released with the next sequence number; the others each do one thing wrong
    if (req.method === 'POST' && req.url === '/handles/release') {
      F.releases++;
      const chunks = []; req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        const o = JSON.parse(Buffer.concat(chunks).toString('utf8')), h = o.msg.hello, now = Date.now(), m = F.relMode;
        const att = { v: 2, type: 'handle', host: F.host, name: h.name, did: h.did, claim: await stmt.helloHash(h), seq: m === 'old' ? 1 : 2,
          status: m === 'notReleased' ? 'active' : 'released', time: new Date(now).toISOString() };
        const sig = await hostkey.signHost((m === 'wrongKey' ? other : key).privateKey, 'handle', att);
        send(200, { ok: true, record: { attestation: att, sig }, address: att.name + '@' + F.host });
      });
      return;
    }
    // a move: F.moveMode 'good' says moved, to the address that was asked for, with the next sequence number; 'refuse' is a host that fails; the others each do one thing wrong
    if (req.method === 'POST' && req.url === '/handles/move') {
      F.moves++;
      const chunks = []; req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        const o = JSON.parse(Buffer.concat(chunks).toString('utf8')), h = o.msg.hello, now = Date.now(), m = F.moveMode;
        if (m === 'refuse') return send(500, { ok: false, error: 'The host is busy.' });
        const att = { v: 2, type: 'handle', host: F.host, name: h.name, did: h.did, claim: await stmt.helloHash(h), seq: m === 'old' ? 1 : 2,
          status: m === 'notMoved' ? 'active' : 'moved', time: new Date(now).toISOString() };
        if (att.status === 'moved' && m !== 'noTo') att.to = m === 'otherTo' ? 'movefake@elsewhere.example' : h.to;
        const sig = await hostkey.signHost((m === 'wrongKey' ? other : key).privateKey, 'handle', att);
        send(200, { ok: true, record: { attestation: att, sig }, address: att.name + '@' + F.host });
      });
      return;
    }
    send(404, { ok: false, error: 'Not found.' });
  });
  await new Promise((r) => F.server.listen(0, '127.0.0.1', r));
  F.port = F.server.address().port; F.host = 'localhost:' + F.port; F.origin = 'http://' + F.host;
  F.close = () => new Promise((r) => { F.server.closeAllConnections && F.server.closeAllConnections(); F.server.close(() => r()); });
  return F;
}
const countPosts = (H) => { const c = { n: 0 }; H.server.on('request', (req) => { if (req.method === 'POST') c.n++; }); return c; };

// ---- the page
const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForGate(page) {
  for (let i = 0; i < 200; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(1500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
const keoCall = (frame, op, args, ms) => frame.evaluate(([o, a, t]) => window.keo.call(o, a, t).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}, ms || 60000]);
// a call inside the shell page that never throws into the test: { ok, r } or { ok: false, e, status, keyChanged, network }
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), status: e && e.status, keyChanged: !!(e && e.keyChanged), network: !!(e && e.network), half: !!(e && e.half), name: e && e.name }; }
}, [fn.toString(), arg]);
const claimIn = (page, a) => inPage(page, (a) => window.keoHostClient.claim(a), a);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  const H = await realHost('a'), H2 = await realHost('b'), H3 = await realHost('c'), H4 = await realHost('d'), H5 = await realHost('e'), H6 = await realHost('f');
  const postsH = countPosts(H), postsH2 = countPosts(H2), postsH3 = countPosts(H3), postsH4 = countPosts(H4), postsH5 = countPosts(H5), postsH6 = countPosts(H6);
  const allowedPorts = new Set([H.port, H2.port, H3.port, H4.port, H5.port, H6.port, 1]);       // 1: the claim made to a port nobody listens on (part F)
  const F = await fakeHost(); allowedPorts.add(F.port);
  note('hosts: ' + H.host + ', ' + H2.host + ', ' + H3.host + ' (real keo-server, ' + path.basename(SERVER) + ' as found), fake ' + F.host);
  const toClose = [H, H2, H3, H4, H5, H6, F];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'hc-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  // The dev server of the owner is never to be reached: refuse the port and fail the run if anything asked for it. Every other request that
  // leaves the extension must be to one of the hosts this test started.
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const worldSide = [];
  ctx.on('request', (r) => {
    const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    (own ? outside : worldSide).push(r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    const credCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length;
    const rawRecord = (did) => page.evaluate(async (d) => {
      const db = await new Promise((res, rej) => { const q = indexedDB.open('keo-hostclient'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      try { return await new Promise((res, rej) => { const t = db.transaction('records'), r = t.objectStore('records').get(d); t.oncomplete = () => res(r.result ? { keys: Object.keys(r.result), iv: Array.from(r.result.iv), ct: Array.from(r.result.ct) } : null); t.onerror = () => rej(t.error); }); }
      finally { db.close(); }
    }, did);
    const holds = (bytes, word) => Buffer.from(bytes).includes(Buffer.from(word));
    const click = async (yes) => { const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 8000 }); await b.click(); };

    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForGate(page);

    // ============================================================ A
    phase = 'A';
    const manifest = await page.evaluate(async () => (await (await fetch('manifest.json')).json()));
    check('the package declares no host permission for a keo host (only the one it always had)', JSON.stringify(manifest.host_permissions) === '["https://itunes.apple.com/*"]', manifest.host_permissions);
    check('the module and the certificate function are in the shell page', await page.evaluate(() => typeof window.keoHostClient === 'object' && typeof window.keoHostClient.claim === 'function' && typeof window.keoIdentity.hostCertificate === 'function'));
    {
      const nameTable = ['alice', 'Al', 'ab', 'abc', 'a-b', '-abc', 'abc-', 'a--b', 'UPPER', 'x'.repeat(32), 'x'.repeat(33), 'admin', 'www', 'test', 'a_b', 'héllo', 'abc ', '', 'a1b', '123', null, 5];
      const hostTable = ['192.168.1.5:80', '10.0.0.1', '127.0.0.2:5', '127.300.0.1', 'example.org', 'localhost', 'localhost:8080', 'a.localhost:1', '127.0.0.1:99', '127.0.0.1', '300.1.1.1', 'example', 'example.org:8443', 'Example.org', 'a b', '1.2.3.4.5', 'x.123', 'a..b',
        '-a.com', 'a.b.c.d.example.org', 'localhost:0', 'localhost:65536', 'localhost:080', '', 'foo.bar.localhost:5', 'ex-ample.org', 'x'.repeat(64) + '.org', null];
      const mine = await inPage(page, (t) => ({ names: t.n.map((x) => window.keoHostClient.nameError(x)),
        hosts: t.h.map((x) => window.keoHostClient.hostError(x)),
        origins: t.h.map((x) => { try { return window.keoHostClient.originOf(x); } catch (e) { return 'THROWS'; } }) }), { n: nameTable, h: hostTable });
      // What the host says, with the ONE deliberate difference (see keo-hostclient.js): plain http is for a loopback name only, so a real domain on
      // an odd port and an address that is not loopback are refused here though a --dev host would take them.
      const loopback = (x) => typeof x === 'string' && /^(localhost|[a-z0-9.-]*\.localhost|127(\.\d{1,3}){3})(:\d+)?$/.test(x);
      const wanted = (x) => { const real = names.hostError(x, { dev: false }); return real === null ? null : (loopback(x) && names.hostError(x, { dev: true }) === null ? null : real); };
      const theirs = { names: nameTable.map((x) => names.nameError(x)), hosts: hostTable.map(wanted),
        origins: hostTable.map((x) => { try { return wanted(x) === null ? names.originOf(x) : 'THROWS'; } catch (e) { return 'THROWS'; } }) };
      check('the module\'s rules for a NAME give the host\'s answer, word for word, on ' + nameTable.length + ' inputs', mine.ok && JSON.stringify(mine.r.names) === JSON.stringify(theirs.names), mine.ok && nameTable.map((x, i) => [x, mine.r.names[i], theirs.names[i]]).filter((r) => r[1] !== r[2]));
      check('...its rules for a HOST on ' + hostTable.length + ' inputs', mine.ok && JSON.stringify(mine.r.hosts) === JSON.stringify(theirs.hosts), mine.ok && hostTable.map((x, i) => [x, mine.r.hosts[i], theirs.hosts[i]]).filter((r) => JSON.stringify(r[1]) !== JSON.stringify(r[2])));
      check('...and the origin a certificate must name (https for a real host, http for a loopback one, none for what is no host or is plain http beyond this machine)', mine.ok && JSON.stringify(mine.r.origins) === JSON.stringify(theirs.origins), mine.ok && hostTable.map((x, i) => [x, mine.r.origins[i], theirs.origins[i]]).filter((r) => r[1] !== r[2]));
    }
    let r = await claimIn(page, { name: 'alice', host: H.host });
    check('nobody signed in: refused in words, nothing sent', !r.ok && /Sign in/.test(r.e) && postsH.n === 0, r);
    r = await keoCall(frame, 'host.claim', { name: 'alice', host: H.host });
    check('...and through the bridge, with no question put to the person', !r.ok && /Sign in/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    r = await keoCall(frame, 'host.records', {});
    check('the bridge has an op for the kept names and it too wants someone signed in', !r.ok && /Sign in/.test(r.e), r);

    phase = 'B';
    const made1 = await inPage(page, () => window.keoIdentity.create({ label: 'Hosta' }).then((x) => ({ did: x.did })));
    const DID1 = made1.ok && made1.r.did;
    check('identity one is made and signed in', /^did:keo:/.test(DID1), made1);
    outside.length = 0;
    let s0 = await signCount(), req0 = outside.length;
    r = await claimIn(page, { name: 'Admin', host: H.host });
    check('a name the host keeps for itself is refused before anything is sent: no prompt, no request', !r.ok && /kept for the host/.test(r.e) && await signCount() === s0 && outside.length === req0 && postsH.n === 0, [r, outside]);
    r = await claimIn(page, { name: 'alice', host: 'nohost' });
    check('a host that is no host is refused the same way', !r.ok && /needs a domain/.test(r.e) && await signCount() === s0 && outside.length === req0, [r, outside]);
    r = await claimIn(page, { name: 'alice', host: 'example.org:8443' });
    check('a real domain on a non-standard port is refused (it would otherwise be reached over plain http), nothing sent', !r.ok && /standard port/.test(r.e) && outside.length === req0, [r, outside]);
    r = await claimIn(page, { name: 'alice', host: '192.168.1.5:80' });
    check('an address that is not loopback is refused (plain http only ever goes to this machine), nothing sent', !r.ok && /testing only/.test(r.e) && outside.length === req0, [r, outside]);
    r = await claimIn(page, { name: 'alice', host: H.host, via: 'log' });
    check('a certificate kind that is not known is refused before anything is sent', !r.ok && /not known/.test(r.e) && await signCount() === s0 && outside.length === req0, r);

    // an identity with post-quantum keys spends two passkey prompts on a certificate for a host (the first unlocks the secret) and on a sign-in; a classical one spends one
    const certPrompts = async () => (((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1);
    // the claim
    s0 = await signCount(); const t0 = Date.now();
    r = await claimIn(page, { name: 'Alice ', host: H.host.toUpperCase() });
    const prompts1 = (await signCount()) - s0;
    check('a claim is made (a name typed with capitals and a space is read as alice, the host in lower case)', r.ok && r.r.address === 'alice@' + H.host && r.r.did === DID1 && r.r.status === 'active' && r.r.seq === 1, r);
    check('exactly ONE passkey prompt was spent on it (two for an identity with post-quantum keys)', prompts1 === await certPrompts(), prompts1);
    note('claim with a passkey prompt (virtual authenticator, headless, loopback): ' + (Date.now() - t0) + ' ms, one run');
    check('the shell page asked only the host it was told to (loopback port of that host)', outside.length > 0 && outside.every((x) => new RegExp('^(GET|POST|OPTIONS) http://localhost:' + H.port + '/').test(x)), outside);
    const stored = H.store.handle('alice');
    check('the host holds the name for the DID', stored && stored.did === DID1 && stored.status === 'active' && stored.seq === 1, stored);
    const pub = await (await fetch(H.url + '/.well-known/keo/id/alice')).json();
    check('the host publishes the record and it is the one the shell kept', pub.ok && pub.record.attestation.did === DID1 && r.ok && pub.record.attestation.time === r.r.time && pub.record.attestation.seq === r.r.seq, pub.record && pub.record.attestation);
    const hv = await handles.verifyRecord(pub.record, { host: H.host, name: 'alice', hostKeyZ32: H.hostKey.publicZ32, now: Date.now() });
    check('the record is signed by the host\'s key and the claim under it holds (the host\'s own verifier, which a stranger would use), for this DID', hv.ok && hv.did === DID1 && hv.status === 'active', hv);
    check('...and a different host key does NOT verify it (the control for the line above)', !(await handles.verifyRecord(pub.record, { host: H.host, name: 'alice', hostKeyZ32: H2.hostKey.publicZ32, now: Date.now() })).ok);
    const bundleCert = pub.record.claim.bundle.cert;
    check('the certificate the host got names that host\'s origin, as ONE string, has a passkey signature and is not the shell\'s own certificate',
      bundleCert.aud === H.origin && typeof bundleCert.aud === 'string' && !!bundleCert.assertion && bundleCert.via === undefined && bundleCert.aud !== 'chrome-extension://' + ID && pub.record.claim.msg.hello.aud === H.origin, bundleCert);
    check('the certificate lasts at most 13 hours and allows signing', Date.parse(bundleCert.exp) - Date.parse(bundleCert.issuedAt) <= 13 * 3600 * 1000 && bundleCert.scope.indexOf('sign') >= 0, bundleCert);
    check('the claim\'s device key is the one the identity\'s log lists', pub.record.claim.bundle.inception.state.devices.some((d) => kdNode.canonicalJson({ crv: d.jwk.crv, kty: d.jwk.kty, x: d.jwk.x, y: d.jwk.y }) === kdNode.canonicalJson({ crv: bundleCert.devicePubKeyJwk.crv, kty: bundleCert.devicePubKeyJwk.kty, x: bundleCert.devicePubKeyJwk.x, y: bundleCert.devicePubKeyJwk.y })));

    // kept sealed
    let rawRec = await rawRecord(DID1);
    check('the answer is kept at rest as a sealed record (an iv and a ciphertext, nothing else)', rawRec && JSON.stringify(rawRec.keys.slice().sort()) === '["ct","iv"]' && rawRec.iv.length === 12 && rawRec.ct.length > 1000, rawRec && [rawRec.keys, rawRec.ct.length]);
    const words = ['alice', H.host, DID1, H.hostKey.publicZ32, 'attestation', 'keo-host-claim'];
    check('...and none of the name, the host, the DID, the host key or a field name can be read from it', words.every((w) => !holds(rawRec.ct, w) && !holds(rawRec.iv, w)), words.filter((w) => holds(rawRec.ct, w)));
    check('...the scan finds them in the same data when it is NOT sealed (the control)', words.slice(0, 3).every((w) => holds(Buffer.from(JSON.stringify({ a: 'alice@' + H.host, d: DID1 })), w)));
    r = await inPage(page, () => window.keoHostClient.records());
    check('the kept names are listed, public data only', r.ok && r.r.length === 1 && r.r[0].address === 'alice@' + H.host && JSON.stringify(Object.keys(r.r[0]).sort()) === '["address","did","host","keptAt","name","seq","status","time"]', r);

    // a second name of the same identity: the host refuses; the certificate is kept for the session so no new prompt
    s0 = await signCount();
    r = await claimIn(page, { name: 'alicia', host: H.host });
    check('a second name for the same identity is refused by the host, in its words, with its status', !r.ok && r.status === 409 && /one name to each identity/.test(r.e), r);
    check('...with NO new passkey prompt (the certificate for that host is kept for the session)', (await signCount()) === s0);
    check('...and nothing was kept for it', (await inPage(page, () => window.keoHostClient.records())).r.length === 1);

    // a second host: a second certificate, for that host only
    s0 = await signCount();
    r = await claimIn(page, { name: 'alice', host: H2.host });
    check('the same identity claims the same name on a second host', r.ok && r.r.address === 'alice@' + H2.host && r.r.did === DID1, r);
    check('...which costs one more claim\'s prompts (a certificate is made for each host)', (await signCount()) - s0 === await certPrompts());
    const pub2 = await (await fetch(H2.url + '/.well-known/keo/id/alice')).json();
    check('...and that certificate names the second host and not the first', pub2.record.claim.bundle.cert.aud === H2.origin && pub2.record.claim.bundle.cert.aud !== H.origin, pub2.record.claim.bundle.cert.aud);
    check('...the second host\'s record verifies under the second host\'s key', (await handles.verifyRecord(pub2.record, { host: H2.host, name: 'alice', hostKeyZ32: H2.hostKey.publicZ32, now: Date.now() })).ok);
    check('...and the first host\'s certificate is not the second host\'s (the two certificates differ)', JSON.stringify(pub.record.claim.bundle.cert.assertion) !== JSON.stringify(pub2.record.claim.bundle.cert.assertion));

    // ============================================================ C
    phase = 'C';
    // These statements are built here from the shell's own pieces (deviceProof, signWithDevice, hostCertificate), because the module never
    // sends a certificate for another host: what is tested is the HOST's refusal of what a careless or hostile caller could send.
    const build = (a) => inPage(page, async (a) => {
      const kd = window.keoDid, enc = new TextEncoder(), proof = await window.keoIdentity.deviceProof(), did = proof.did;
      let cert = a.cert === 'session' ? proof.cert : await window.keoIdentity.hostCertificate({ did: did, origin: a.certFor });
      const bundle = { did: did, inception: proof.inception, inceptionSigs: proof.sigs, events: proof.events || [], cert: cert };
      if (proof.pqHead !== undefined) bundle.pqHead = proof.pqHead;
      const hello = { v: 1, purpose: 'keo-host-claim', aud: a.aud, nonce: kd.b64u(crypto.getRandomValues(new Uint8Array(16))), time: new Date().toISOString(), did: did,
        bundle: kd.b64u(await kd.sha256(enc.encode(kd.canonicalJson(bundle)))), name: a.name };
      const signed = enc.encode(kd.canonicalJson(hello));
      const sig = await window.keoIdentity.signWithDevice(signed, did);
      const pq = await window.keoIdentity.devicePq(signed, did, 'statement');   // null for an identity without keys
      const msg = { hello: hello, sig: sig }; if (pq) msg.pq = pq;
      const res = await fetch(a.url + '/handles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msg: msg, bundle: bundle }) });
      return { status: res.status, body: await res.json(), certAud: cert.aud };
    }, a);
    s0 = await signCount();
    r = await build({ aud: H.origin, certFor: H2.origin, url: H.url, name: 'alice' });
    check('a statement for host one under a certificate made for host two is refused by host one', r.ok && r.r.status === 422 && /delegation is for another host/.test(r.r.body.error), r);
    check('...the certificate really named host two (the refusal is for the reason given)', r.ok && r.r.certAud === H2.origin);
    r = await build({ aud: H.origin, cert: 'session', url: H.url, name: 'alice' });
    check('a statement under the shell\'s OWN certificate (for the extension\'s origin) is refused by a host', r.ok && r.r.status === 422 && /delegation is for another host/.test(r.r.body.error) && r.r.certAud === 'chrome-extension://' + ID, r);
    r = await build({ aud: H2.origin, certFor: H.origin, url: H2.url, name: 'alice' });
    check('the same in the other direction (host two refuses a certificate made for host one)', r.ok && r.r.status === 422 && /delegation is for another host/.test(r.r.body.error), r);
    r = await build({ aud: H.origin, certFor: H2.origin, url: H2.url, name: 'alice' });
    check('a statement that says it is for host one, sent to host two, is refused (the statement names its host too)', r.ok && r.r.status === 422 && /another host/.test(r.r.body.error), r);
    r = await build({ aud: H2.origin, certFor: H2.origin, url: H2.url, name: 'alice' });
    check('CONTROL: the same statement built the same way with the right certificate for host two is taken (the holder renewing its own name)', r.ok && r.r.status === 200 && r.r.body.record.attestation.seq === 2, r);
    check('the refused statements changed nothing on host one', H.store.handle('alice').seq === 1);

    // ============================================================ B again: the record survives a reload, a sign-out and a new sign-in
    phase = 'B2';
    await page.reload(); frame = await waitForGate(page);
    r = await inPage(page, () => window.keoIdentity.current().then((s) => (s ? s.did : null)));
    check('a reload picks the session up again', r.ok && r.r === DID1, r);
    r = await inPage(page, () => window.keoHostClient.records());
    check('...and the kept names are read back after the reload (decrypted under the identity\'s own key)', r.ok && r.r.map((x) => x.address).sort().join() === ['alice@' + H.host, 'alice@' + H2.host].sort().join(), r);
    // a claim now, so that the page holds a certificate for host one when the session ends (the reload above emptied what it held)
    s0 = await signCount();
    r = await claimIn(page, { name: 'alice', host: H.host });
    check('(setup) a claim after the reload asks the passkey once and the page now holds a certificate for host one', r.ok && r.r.seq === 2 && (await signCount()) - s0 === await certPrompts(), r);
    s0 = await signCount();
    r = await claimIn(page, { name: 'alice', host: H.host });
    check('(setup) a second claim in the same session spends no prompt (the control for the check after sign-in)', r.ok && r.r.seq === 3 && (await signCount()) === s0, r);
    await inPage(page, () => window.keoIdentity.signOut());
    r = await inPage(page, () => window.keoHostClient.records());
    check('signed out, the names cannot be read', !r.ok && /Sign in/.test(r.e), r);
    s0 = await signCount();
    r = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((x) => x.session.did), DID1);
    check('signing in again (one prompt, two for an identity with post-quantum keys)', r.ok && r.r === DID1 && (await signCount()) - s0 === await certPrompts(), r);
    r = await inPage(page, () => window.keoHostClient.records());
    check('...brings the names back', r.ok && r.r.length === 2, r);
    s0 = await signCount();
    r = await claimIn(page, { name: 'alice', host: H.host });
    check('the certificate for a host is NOT kept across a sign-in: the next claim asks the passkey again', r.ok && r.r.seq === 4 && (await signCount()) - s0 === await certPrompts(), r);

    // ============================================================ D
    phase = 'D';
    await inPage(page, () => window.keoIdentity.signOut());
    const made2 = await inPage(page, () => window.keoIdentity.create({ label: 'Hostb' }).then((x) => ({ did: x.did })));
    const DID2 = made2.ok && made2.r.did;
    check('identity two is made and signed in', /^did:keo:/.test(DID2) && DID2 !== DID1, made2);
    s0 = await signCount();
    const before = JSON.stringify(H.store.handle('alice'));
    r = await claimIn(page, { name: 'alice', host: H.host });
    check('a second identity claiming the same name is refused by the host: "That name is taken."', !r.ok && r.status === 409 && /name is taken/i.test(r.e), r);
    check('...the host\'s record of the name is untouched, still identity one\'s', JSON.stringify(H.store.handle('alice')) === before && H.store.handle('alice').did === DID1);
    check('...it cost the prompt(s) for its certificate and nothing was kept', (await signCount()) - s0 === await certPrompts() && (await inPage(page, () => window.keoHostClient.records())).r.length === 0);
    await inPage(page, () => window.keoHostClient.reset());
    s0 = await signCount();
    const hasKeys2 = ((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys === true;
    if (hasKeys2) {
      // an identity with post-quantum keys cannot ask for the no-prompt `via: 'inception'` certificate for a host (it has no post-quantum half, made with no passkey): refused in words with no prompt,
      // then the claim by the passkey. (Since create ends with a passkey-signed SESSION certificate this is about the certificate FOR A HOST, which is a separate one made for each host: still two prompts.)
      r = await claimIn(page, { name: 'bobby', host: H.host, via: 'inception' });
      check('an identity with post-quantum keys is refused the certificate of its first session, in words, with NO passkey prompt', !r.ok && /post-quantum keys, so a host needs its passkey/.test(r.e) && (await signCount()) === s0, r);
      r = await claimIn(page, { name: 'bobby', host: H.host });
      check('...and claims the name by its passkey (two prompts) instead', r.ok && r.r.address === 'bobby@' + H.host && r.r.did === DID2 && (await signCount()) - s0 === 2, r);
    } else {
      r = await claimIn(page, { name: 'bobby', host: H.host, via: 'inception' });
      check('an identity made a moment ago claims a name with NO passkey prompt (the certificate of its first session)', r.ok && r.r.address === 'bobby@' + H.host && r.r.did === DID2 && (await signCount()) === s0, r);
    }
    const pubB = await (await fetch(H.url + '/.well-known/keo/id/bobby')).json();
    const cb = pubB.record.claim.bundle.cert;
    if (hasKeys2) check('...its certificate names the host, carries the passkey signature and a post-quantum half, and ends within the first 12.5 hours', cb.aud === H.origin && cb.assertion !== undefined && !!cb.pq && Date.parse(cb.exp) - Date.parse(pubB.record.claim.bundle.inception.time) <= 12.5 * 3600 * 1000, cb);
    else check('...its certificate names the host, says it is of the inception, carries no passkey signature and ends within the first 12.5 hours', cb.via === 'inception' && cb.aud === H.origin && cb.assertion === undefined && Date.parse(cb.exp) - Date.parse(pubB.record.claim.bundle.inception.time) <= 12.5 * 3600 * 1000, cb);
    check('...and the host\'s record of it verifies under the host key', (await handles.verifyRecord(pubB.record, { host: H.host, name: 'bobby', hostKeyZ32: H.hostKey.publicZ32, now: Date.now() })).ok);
    check('the host now holds two names for two identities', H.store.handle('alice').did === DID1 && H.store.handle('bobby').did === DID2);

    // a sealed record moved to another identity's place is refused, never read. Two ways, so a failure says which part of the sealing did it:
    // the bytes of identity one put where identity two's are (different key AND different additional data), then a record made with identity
    // two's OWN key but bound to identity one (the key is right, only the binding is wrong)
    const putRaw = (did, rec) => page.evaluate(async ([d, v]) => {
      const db = await new Promise((res, rej) => { const q = indexedDB.open('keo-hostclient'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      try { await new Promise((res, rej) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').put({ iv: new Uint8Array(v.iv), ct: new Uint8Array(v.ct) }, d); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
      finally { db.close(); }
    }, [did, rec]);
    const own2 = await rawRecord(DID2), one = await rawRecord(DID1);
    await putRaw(DID2, one);
    r = await inPage(page, () => window.keoHostClient.records());
    check('the sealed bytes of identity one, put in identity two\'s place, are refused in words and nothing of identity one is shown', !r.ok && /could not be decrypted/.test(r.e) && !/alice/.test(r.e), r);
    const posts0 = postsH.n, signs0 = await signCount();
    r = await claimIn(page, { name: 'bobby', host: H.host });
    check('...a claim does not quietly replace what is kept there either: it is refused the same way, no claim is POSTed and no passkey prompt is spent (the host\'s public key is read first, as always)', !r.ok && /could not be decrypted/.test(r.e) && postsH.n === posts0 && await signCount() === signs0, [r, postsH.n - posts0]);
    const sealWith = (didForAad) => page.evaluate(async (d) => {
      const s = window.keoIdentity.sessionWorldKey(), enc = new TextEncoder(), iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('keo-hostclient\n' + d) }, s.key, enc.encode(JSON.stringify({ v: 1, hosts: {}, names: {} }))));
      return { iv: Array.from(iv), ct: Array.from(ct) };
    }, didForAad);
    await putRaw(DID2, await sealWith(DID1));
    r = await inPage(page, () => window.keoHostClient.records());
    check('a record sealed with identity two\'s own key but bound to identity one is refused (the binding alone does it)', !r.ok && /could not be decrypted/.test(r.e), r);
    await putRaw(DID2, await sealWith(DID2));
    r = await inPage(page, () => window.keoHostClient.records());
    check('CONTROL: the same record bound to identity two is read (so the refusals above were the binding, not a broken store)', r.ok && Array.isArray(r.r) && r.r.length === 0, r);
    await putRaw(DID2, own2);
    r = await inPage(page, () => window.keoHostClient.records());
    check('identity two\'s own record, put back, is read again: bobby@' + H.host, r.ok && r.r.length === 1 && r.r[0].address === 'bobby@' + H.host, r);

    // ============================================================ E
    phase = 'E';
    r = await claimIn(page, { name: 'zedd', host: H2.host });
    check('(setup) identity two takes a name on host two, which pins that host\'s key', r.ok, r);
    const keyBefore = H2.hostKey.publicZ32, port2 = H2.port;
    await H2.close(); toClose.splice(toClose.indexOf(H2), 1);
    const H2b = await realHost('b2', port2); toClose.push(H2b);
    const postsH2b = countPosts(H2b);
    check('(setup) a different host now answers on host two\'s address with another key', H2b.host === 'localhost:' + port2 && H2b.hostKey.publicZ32 !== keyBefore);
    r = await claimIn(page, { name: 'zedd2', host: H2b.host });
    check('claiming there is refused: the key is not the one pinned', !r.ok && r.keyChanged === true && /not the one pinned/.test(r.e), r);
    check('...and NOTHING was sent to it (no claim reached the new host, which holds no name)', postsH2b.n === 0 && !H2b.store.handle('zedd2'));
    r = await inPage(page, () => window.keoHostClient.records());
    check('...the name kept from before is still listed', r.ok && r.r.map((x) => x.address).indexOf('zedd@' + H2.host) >= 0, r);
    r = await inPage(page, (x) => window.keoHostClient.release(x), { address: 'zedd@' + H2.host });
    check('giving that name back is refused the same way, and nothing was sent to the host with the other key', !r.ok && r.keyChanged === true && /not the one pinned/.test(r.e) && postsH2b.n === 0, r);
    r = await inPage(page, () => window.keoHostClient.records());
    check('...and the kept record is still there', r.ok && r.r.some((x) => x.address === 'zedd@' + H2.host), r);

    // ============================================================ F
    phase = 'F';
    const modes = [['good', true, null], ['wrongKey', false, /not signed by the key pinned/], ['otherDid', false, /another identity/], ['released', false, /not an active/],
      ['otherClaim', false, /claim other than the one sent/], ['future', false, /future/], ['oldFormat', false, /not a handle record/], ['wrongName', false, /another address/]];
    let n = 0, kept = (await inPage(page, () => window.keoHostClient.records())).r.length;
    for (const [mode, good, re] of modes) {
      F.mode = mode; const name = 'fake' + (n++) + 'name';
      r = await claimIn(page, { name: name, host: F.host });
      const now = (await inPage(page, () => window.keoHostClient.records())).r.length;
      if (good) { check('CONTROL: a well-behaved fake host is believed and its record kept (so the refusals below are for what each does wrong)', r.ok && r.r.address === name + '@' + F.host && now === kept + 1, r); kept = now; }
      else check('a host answering "' + mode + '" is refused in words and nothing is kept', !r.ok && re.test(r.e) && now === kept, [r, now, kept]);
    }
    F.mode = 'good';
    F.hostRecordMode = 'otherhost';
    const postsBefore = F.posts;
    r = await claimIn(page, { name: 'fakeother', host: F.host });
    check('a host whose record is for another host is refused, and nothing is sent', !r.ok && /another host/.test(r.e) && F.posts === postsBefore, r);
    F.hostRecordMode = 'none';
    r = await claimIn(page, { name: 'fakenone', host: F.host });
    check('a host that gives no host record is "not a keo host", and nothing is sent', !r.ok && /not a keo host/.test(r.e) && F.posts === postsBefore, r);
    F.hostRecordMode = 'good';
    r = await claimIn(page, { name: 'fakeunreach', host: 'localhost:1' });
    check('nobody listening: a sentence that says so, flagged as a network failure', !r.ok && r.network === true && /Could not reach/.test(r.e), r);
    check('(the pin of the fake host is the key it published, and listed under the one host only)', (await inPage(page, () => window.keoHostClient.records())).r.filter((x) => x.host === F.host).length === 1);

    // a host that answers a LEAVE (the wire word is still release) wrongly: the kept record is left alone and the sentence says the host may have marked the name as left all the same
    const fakeAddr = 'fake0name@' + F.host, releaseIn = (a) => inPage(page, (x) => window.keoHostClient.release(x), { address: a });
    const keptFake = async () => (await inPage(page, () => window.keoHostClient.records())).r.filter((x) => x.address === fakeAddr).length;
    check('(setup) the fake host\'s well-behaved record of fake0name is kept', await keptFake() === 1);
    for (const [mode, re] of [['notReleased', /does not say the name was left/], ['old', /not newer than the one kept/], ['wrongKey', /not signed by the key pinned/]]) {
      F.relMode = mode;
      r = await releaseIn(fakeAddr);
      check('a host answering a release with "' + mode + '" is refused in words, says it may have marked the name as left, and the kept record stays', !r.ok && re.test(r.e) && /may have marked the name as left/.test(r.e) && await keptFake() === 1, r);
    }
    F.relMode = 'good';
    r = await releaseIn('fake0name@' + F.host.toUpperCase());
    check('CONTROL: a well-behaved answer is believed: the name is left (an address typed in capitals is read as the host will read it) and the kept record is removed', r.ok && r.r.address === fakeAddr && r.r.status === 'released' && r.r.seq === 2 && await keptFake() === 0, r);
    r = await releaseIn(fakeAddr);
    const relBefore = F.releases;
    check('a name no record is kept of is refused in words before anything is sent', !r.ok && /holds no record/.test(r.e) && F.releases === relBefore, r);
    for (const bad of ['nobody', 'x@' + F.host, 'admin@' + F.host, 'fake0name@nohost', '@' + F.host, 5, null]) {
      r = await releaseIn(bad);
      check('"' + bad + '" is not a name on a host: refused in words, nothing sent', !r.ok && /not a webID|holds no record/.test(r.e) && F.releases === relBefore, r);
    }

    // ============================================================ G: the bridge op
    phase = 'G';
    frame = worldFrame(page) || frame;
    s0 = await signCount();
    r = await keoCall(frame, 'host.claim', { name: 'admin', host: H3.host });
    check('through the bridge: a name the host keeps is refused with no question put to the person', !r.ok && /kept for the host/.test(r.e) && await page.locator('#keo-confirm').isHidden() && postsH3.n === 0, r);
    const pending = keoCall(frame, 'host.claim', { name: 'Carl', host: H3.host, via: 'inception' });
    await page.locator('#keo-confirm:not([hidden])').waitFor({ timeout: 8000 });
    const dlg = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, who: document.querySelector('#keo-confirm .who-name').textContent,
      yes: document.querySelector('#keo-confirm button[data-ans=yes]').textContent, no: document.querySelector('#keo-confirm button[data-ans=no]').textContent,
      yesBg: getComputedStyle(document.querySelector('#keo-confirm button[data-ans=yes]')).backgroundColor }));
    check('the shell asks the person, in its own words, naming the name, the host and the identity (the name typed with a capital is shown as the host will read it)',
      dlg.title === 'Claim the webID carl@' + H3.host + '?' && dlg.who === 'Hostb' && dlg.yes === 'Claim' && dlg.no === 'Cancel' && /asked for this/.test(dlg.text) && dlg.text.indexOf(H3.host) >= 0, dlg);
    check('...it says what to do when the person did not ask (press Cancel), calls it a webID, says the passkey is asked once or twice with quantum-safe keys, and the Claim button is green, not red', /If you did not just press Claim, press Cancel/.test(dlg.text) && /your passkey is asked once \(twice if your identity has quantum-safe keys\) to vouch for this device to that host/.test(dlg.text) && dlg.text.indexOf('webID carl@' + H3.host) >= 0 && dlg.yesBg === 'rgb(47, 158, 91)', dlg);
    check('...and nothing has been sent or signed while the question is up', postsH3.n === 0 && (await signCount()) === s0);
    await click(false);
    r = await pending;
    check('Cancel: the op fails in words and nothing was sent, signed or asked of the passkey', !r.ok && /not confirmed/.test(r.e) && postsH3.n === 0 && (await signCount()) === s0 && !H3.store.handle('carl'), r);
    await sleep(10500);     // the shell does not put the same question again for a few seconds after a no
    const pending2 = keoCall(frame, 'host.claim', { name: 'carl', host: H3.host, via: 'inception' });
    await click(true);
    r = await pending2;
    check('Claim: the name is claimed on that host', r.ok && r.r.address === 'carl@' + H3.host && r.r.did === DID2 && H3.store.handle('carl') && H3.store.handle('carl').did === DID2, r);
    check('the world asked for the no-prompt certificate and did NOT get it: a passkey prompt was spent (two with post-quantum keys) and the certificate carries its signature', (await signCount()) - s0 === (((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1)
      && !!(await (await fetch(H3.url + '/.well-known/keo/id/carl')).json()).record.claim.bundle.cert.assertion);
    check('the answer the world gets is the public summary only (no key, no certificate, no log)', r.ok && JSON.stringify(Object.keys(r.r).sort()) === '["address","did","host","keptAt","name","seq","status","time"]', r.ok && Object.keys(r.r));
    r = await keoCall(frame, 'host.records', {});
    check('host.records lists what is kept, with the same public fields', r.ok && r.r.some((x) => x.address === 'carl@' + H3.host) && r.r.every((x) => JSON.stringify(Object.keys(x).sort()) === '["address","did","host","keptAt","name","seq","status","time"]'), r);
    // giving a name back through the bridge: the same gate as a claim
    const postsBeforeRel = postsH3.n;
    r = await keoCall(frame, 'host.release', { address: 'admin@' + H3.host });
    check('release through the bridge: an address that is no name on a host is refused with no question put to the person', !r.ok && /not a webID/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    r = await keoCall(frame, 'host.release', { address: 'nobodyhere@' + H3.host });
    check('...so is a name this device holds no record of, with no question', !r.ok && /holds no record/.test(r.e) && await page.locator('#keo-confirm').isHidden() && postsH3.n === postsBeforeRel, r);
    s0 = await signCount(); const relPosts = [];
    H3.server.on('request', (rq) => { if (rq.method === 'POST' && /release/.test(rq.url)) relPosts.push(rq.url); });
    const pendingRel = keoCall(frame, 'host.release', { address: 'Carl@' + H3.host.toUpperCase() });
    await page.locator('#keo-confirm:not([hidden])').waitFor({ timeout: 8000 });
    const dlgR = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, who: document.querySelector('#keo-confirm .who-name').textContent,
      yes: document.querySelector('#keo-confirm button[data-ans=yes]').textContent, no: document.querySelector('#keo-confirm button[data-ans=no]').textContent,
      yesBg: getComputedStyle(document.querySelector('#keo-confirm button[data-ans=yes]')).backgroundColor }));
    check('the question names the address as the host will read it, the identity, and what leaving a name means (gone for good, nobody else is ever given it, only the same identity may take it again)', dlgR.title === 'Leave the webID carl@' + H3.host + '?' && dlgR.who === 'Hostb' && dlgR.yes === 'Leave' && dlgR.no === 'Cancel'
      && /asked for this/.test(dlgR.text) && /gone for good/.test(dlgR.text) && /nobody else is ever given it/.test(dlgR.text) && /only you may take it again/.test(dlgR.text) && !/give.{0,6}back/i.test(dlgR.title + dlgR.text), dlgR);
    check('...it says what to do when the person did not ask, and the passkey count in words (once, twice with quantum-safe keys), and Leave stays red (the name is not given to anyone else)', /If you did not just press Leave, press Cancel/.test(dlgR.text) && /your passkey is asked once \(twice if your identity has quantum-safe keys\) to vouch for this device to that host/.test(dlgR.text) && dlgR.yesBg === 'rgb(192, 57, 43)', dlgR);
    await click(false);
    r = await pendingRel;
    check('Cancel: the op fails in words, nothing was sent, and the name is still held by the host and kept here', !r.ok && /not confirmed/.test(r.e) && relPosts.length === 0 && H3.store.handle('carl').status === 'active' && (await signCount()) === s0
      && (await inPage(page, () => window.keoHostClient.records())).r.some((x) => x.address === 'carl@' + H3.host), r);
    await sleep(10500);
    const seqHeld = H3.store.handle('carl').seq;
    const pendingRel2 = keoCall(frame, 'host.release', { address: 'carl@' + H3.host });
    await click(true);
    r = await pendingRel2;
    check('Leave: the host marks the name released with the next sequence number', r.ok && r.r.status === 'released' && r.r.address === 'carl@' + H3.host && r.r.seq === seqHeld + 1 && H3.store.handle('carl').status === 'released' && relPosts.length === 1, [r, seqHeld]);
    check('...the certificate kept for the session was reused: no new passkey prompt', (await signCount()) === s0);
    const pubR = await (await fetch(H3.url + '/.well-known/keo/id/carl')).json();
    const hvR = await handles.verifyRecord(pubR.record, { host: H3.host, name: 'carl', hostKeyZ32: H3.hostKey.publicZ32, now: Date.now() });
    check('the host\'s published record says released, and the host\'s own verifier (a stranger\'s) reads it so', pubR.ok && hvR.ok && hvR.status === 'released' && hvR.did === DID2, [pubR.record && pubR.record.attestation, hvR]);
    r = await keoCall(frame, 'host.records', {});
    check('what this device kept for carl is gone from the list', r.ok && !r.r.some((x) => x.address === 'carl@' + H3.host), r);
    r = await claimIn(page, { name: 'carl', host: H3.host });
    check('the name can be taken again, by the identity that left it (the host\'s sequence number goes on)', r.ok && r.r.seq === seqHeld + 2 && H3.store.handle('carl').status === 'active', r);
    for (const op of ['host.certificate', 'host.sign', 'host.post']) {
      const u = await keoCall(frame, op, {});
      check('there is no bridge op "' + op + '"', !u.ok && /unknown op/.test(u.e), u);
    }

    // ============================================================ M: moving a name to another host
    phase = 'M';
    const moveIn = (a) => inPage(page, (x) => window.keoHostClient.move(x), a);
    const webGet = (h, hostHeader) => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port: h.port, path: '/', headers: { host: hostHeader } }, (x) => { let t = ''; x.on('data', (c) => (t += c)); x.on('end', () => res({ status: x.statusCode, text: t })); }); q.on('error', rej); q.end(); });
    const movePosts = [];
    for (const h of [H, H3, H4, H5, H6]) h.server.on('request', (rq) => { if (rq.method === 'POST' && /\/handles\/move/.test(rq.url)) movePosts.push(h.port); });
    const keptAddrs = async () => (await inPage(page, () => window.keoHostClient.records())).r.map((x) => x.address);
    const allPosts = () => postsH.n + postsH2.n + postsH3.n + postsH4.n + postsH5.n + postsH6.n + F.posts + F.moves;

    // things that are refused before anything is sent: no request of the page, no prompt, no post anywhere
    s0 = await signCount(); req0 = outside.length; let p0 = allPosts();
    for (const [what, a, re] of [['to the host it is already on', { address: 'bobby@' + H.host, host: H.host }, /same host/], ['a name this device holds no record of', { address: 'nobodyhere@' + H.host, host: H4.host }, /holds no record/],
      ['to a name the host keeps for itself', { address: 'bobby@' + H.host, host: H4.host, name: 'admin' }, /kept for the host/], ['to something that is no host', { address: 'bobby@' + H.host, host: 'nohost' }, /needs a domain/],
      ['an address that is no webID', { address: 'admin@' + H.host, host: H4.host }, /not a webID/], ['no address at all', { address: 5, host: H4.host }, /not a webID/], ['no host at all', { address: 'bobby@' + H.host }, /./]]) {
      r = await moveIn(a);
      check('a move of ' + what + ' is refused in words, with nothing sent, signed or asked of the passkey', !r.ok && re.test(r.e) && await signCount() === s0 && outside.length === req0 && allPosts() === p0, r);
    }
    // the keys of both hosts are read BEFORE anything changes
    outside.length = 0;
    r = await moveIn({ address: 'zedd@' + H2.host, host: H4.host });
    check('moving from a host whose key is no longer the pinned one is refused before the new host is touched', !r.ok && r.keyChanged === true && /not the one pinned/.test(r.e) && !outside.some((x) => x.indexOf(':' + H4.port + '/') >= 0) && postsH4.n === 0, [r, outside]);
    r = await moveIn({ address: 'bobby@' + H.host, host: 'localhost:1' });
    check('a new host that cannot be reached is found out first: a network sentence, and the old host is not told anything', !r.ok && r.network === true && H.store.handle('bobby').status === 'active' && movePosts.length === 0, [r, movePosts]);

    // a move that works. A reload empties the certificates the page holds, so both hosts need one: two prompts, the most a move costs
    await page.reload(); frame = await waitForGate(page);
    const seqOld = H3.store.handle('carl').seq;
    s0 = await signCount();
    r = await moveIn({ address: 'carl@' + H3.host, host: H4.host });
    const prompts = (await signCount()) - s0;
    check('carl@' + H3.host + ' moves to the same name on the second host', r.ok && r.r.status === 'moved' && r.r.address === 'carl@' + H3.host && r.r.to === 'carl@' + H4.host && r.r.seq === seqOld + 1 && r.r.moved.address === 'carl@' + H4.host, r);
    check('...it cost exactly two passkey prompts, four with post-quantum keys (one certificate for each host)', prompts === 2 * (((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1), prompts);
    check('...the new host holds the name for this identity, the old host marks it moved and says where', H4.store.handle('carl').did === DID2 && H4.store.handle('carl').status === 'active' && H3.store.handle('carl').status === 'moved' && H3.store.handle('carl').record.attestation.to === 'carl@' + H4.host);
    check('...one request went to each host: a claim to the new one, a move to the old one', postsH4.n === 1 && movePosts.filter((x) => x === H3.port).length === 1);
    { const pub = await (await fetch(H3.url + '/.well-known/keo/id/carl')).json();
      const hv = await handles.verifyRecord(pub.record, { host: H3.host, name: 'carl', hostKeyZ32: H3.hostKey.publicZ32, now: Date.now(), dev: true });
      check('the old host\'s published record is a moved record that the host\'s own verifier reads, with the pointer and the same identity', hv.ok && hv.status === 'moved' && hv.to === 'carl@' + H4.host && hv.did === DID2 && pub.log === undefined, [hv, pub.record.attestation]);
      const pub4 = await (await fetch(H4.url + '/.well-known/keo/id/carl')).json();
      const hv4 = await handles.verifyRecord(pub4.record, { host: H4.host, name: 'carl', hostKeyZ32: H4.hostKey.publicZ32, now: Date.now() });
      check('...and the new host, asked live, says the same identity holds the name there (what a reader must find before it believes a pointer)', hv4.ok && hv4.status === 'active' && hv4.did === hv.did, hv4); }
    { const w = await webGet(H3, 'carl.' + H3.host);
      check('the old name\'s own address answers 410 and names where it went', w.status === 410 && w.text.indexOf('moved to carl@' + H4.host) >= 0 && w.text.indexOf(DID2) < 0, w); }
    check('what this device kept is the new name and no longer the old one', (await keptAddrs()).indexOf('carl@' + H4.host) >= 0 && (await keptAddrs()).indexOf('carl@' + H3.host) < 0);
    r = await claimIn(page, { name: 'carl', host: H3.host });
    check('the old name can be taken back by the same identity: active again, the next sequence number, no pointer in the record', r.ok && r.r.status === 'active' && r.r.seq === seqOld + 2 && H3.store.handle('carl').record.attestation.to === undefined, r);

    // the new host refuses (this host gives one name to each identity, and this identity already holds carl there): the old name is untouched
    movePosts.length = 0; p0 = postsH.n;
    r = await moveIn({ address: 'bobby@' + H.host, host: H4.host, name: 'bobby' });
    check('a new host that refuses the name is told to the person in the host\'s words', !r.ok && /one name to each identity/.test(r.e) && r.status === 409 && !r.half, r);
    check('...and the old host was not told anything: the old name is still active there and still kept here', movePosts.length === 0 && H.store.handle('bobby').status === 'active' && (await keptAddrs()).indexOf('bobby@' + H.host) >= 0);

    // a host that fails or answers wrongly AFTER the new name was taken: the person is told they hold both
    r = await claimIn(page, { name: 'movefake', host: F.host });
    check('(setup) a name on the fake host', r.ok && r.r.address === 'movefake@' + F.host, r);
    const fk = 'movefake@' + F.host;
    const keptOld = async () => (await keptAddrs()).filter((x) => x === fk).length;
    for (const [mode, re, marked] of [['refuse', /did not take the move: The host is busy/, false], ['notMoved', /does not say the name moved/, true], ['otherTo', /moved somewhere else than movefake@/, true], ['noTo', /moved somewhere else than movefake@/, true],
      ['old', /not newer than the one kept/, true], ['wrongKey', /not signed by the key pinned/, true]]) {
      F.moveMode = mode;
      r = await moveIn({ address: fk, host: H5.host });
      check('a host answering a move with "' + mode + '" is refused in words, and the person is told they hold both names', !r.ok && r.half === true && re.test(r.e) && r.e.indexOf('You now hold movefake@' + H5.host + ', and ' + fk + ' is still yours too') === 0 && (!marked || /may have marked the name as moved/.test(r.e)), r);
      check('...the new name is held on the new host and kept here, and the old record is left as it was', H5.store.handle('movefake').did === DID2 && (await keptAddrs()).indexOf('movefake@' + H5.host) >= 0 && await keptOld() === 1, mode);
    }
    F.moveMode = 'good';
    r = await moveIn({ address: fk.toUpperCase(), host: H5.host.toUpperCase() });
    check('CONTROL: a well-behaved answer is believed (an address typed in capitals is read as the host will read it): the old record is removed, the new one stays', r.ok && r.r.status === 'moved' && r.r.to === 'movefake@' + H5.host && r.r.seq === 2 && await keptOld() === 0 && (await keptAddrs()).indexOf('movefake@' + H5.host) >= 0, r);
    r = await moveIn({ address: fk, host: H5.host });
    check('the old address is no longer kept, so it cannot be moved again (refused in words)', !r.ok && /holds no record/.test(r.e), r);

    // through the bridge: ONE question that names both addresses
    r = await keoCall(frame, 'host.move', { address: 'bobby@' + H.host, host: H.host });
    check('through the bridge: a move to the same host is refused with no question put to the person', !r.ok && /same host/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    r = await keoCall(frame, 'host.move', { address: 'nobodyhere@' + H.host, host: H6.host });
    check('...so is a name this device holds no record of', !r.ok && /holds no record/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    r = await keoCall(frame, 'host.move', { address: 'bobby@' + H.host, host: H6.host, name: 'admin' });
    check('...and a name the new host keeps for itself', !r.ok && /kept for the host/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    s0 = await signCount(); p0 = allPosts(); movePosts.length = 0;
    const pendingMv = keoCall(frame, 'host.move', { address: 'Bobby@' + H.host.toUpperCase(), host: H6.host.toUpperCase() });
    await page.locator('#keo-confirm:not([hidden])').waitFor({ timeout: 8000 });
    const dlgM = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, who: document.querySelector('#keo-confirm .who-name').textContent,
      yes: document.querySelector('#keo-confirm button[data-ans=yes]').textContent, no: document.querySelector('#keo-confirm button[data-ans=no]').textContent,
      yesBg: getComputedStyle(document.querySelector('#keo-confirm button[data-ans=yes]')).backgroundColor }));
    check('the question names both addresses as the hosts will read them and the identity', dlgM.title === 'Move the webID bobby@' + H.host + ' to bobby@' + H6.host + '?' && dlgM.who === 'Hostb' && dlgM.yes === 'Move' && dlgM.no === 'Cancel', dlgM);
    check('...it says up to two prompts, that the old address stops working and points to the new one, that only you may take it again, what to do when the person did not ask, and that you may hold both if the second host refuses',
      /asked for this/.test(dlgM.text) && /If you did not just press Move, press Cancel/.test(dlgM.text) && /up to twice, once for each host \(up to four times if your identity has quantum-safe keys\)/.test(dlgM.text) && /stops working and points to bobby@/.test(dlgM.text) && /only you may take it again/.test(dlgM.text) && /you hold both webIDs/.test(dlgM.text)
      && dlgM.text.indexOf(H.host) >= 0 && dlgM.text.indexOf(H6.host) >= 0, dlgM);
    check('...the Move button is red (the old name goes), and nothing has been sent or signed while the question is up', dlgM.yesBg === 'rgb(192, 57, 43)' && allPosts() === p0 && (await signCount()) === s0, dlgM);
    await click(false);
    r = await pendingMv;
    check('Cancel: the op fails in words, nothing was sent, signed or asked, and both hosts are as they were', !r.ok && /not confirmed/.test(r.e) && allPosts() === p0 && (await signCount()) === s0 && H.store.handle('bobby').status === 'active' && !H6.store.handle('bobby'), r);
    await sleep(10500);
    const pendingMv2 = keoCall(frame, 'host.move', { address: 'bobby@' + H.host, host: H6.host });
    await click(true);
    r = await pendingMv2;
    check('Move: the new host holds the name, the old one marks it moved, and the answer is public fields only', r.ok && r.r.status === 'moved' && r.r.to === 'bobby@' + H6.host && H6.store.handle('bobby').did === DID2 && H.store.handle('bobby').status === 'moved'
      && JSON.stringify(Object.keys(r.r.moved).sort()) === '["address","did","host","keptAt","name","seq","status","time"]', r);
    r = await keoCall(frame, 'host.records', {});
    check('host.records lists the new name and not the old one', r.ok && r.r.some((x) => x.address === 'bobby@' + H6.host) && !r.r.some((x) => x.address === 'bobby@' + H.host), r);
    await sleep(10500);

    phase = 'G2';
    const rawBefore = await rawRecord(DID2);
    check('identity two has a kept record', !!rawBefore);
    const rem = keoCall(frame, 'identity.remove', { did: DID2 });
    await click(true);
    await rem.catch(() => {}); await sleep(1500);
    await page.waitForLoadState('load').catch(() => {}); await sleep(2500);
    check('removing the identity removed what the shell kept for it (the sealed record is gone)', (await rawRecord(DID2)) === null);
    check('...and identity one\'s record is still there', !!(await rawRecord(DID1)));

    phase = 'end';
    const bad = outside.filter((x) => { const m = /^(\w+) http:\/\/(localhost|127\.0\.0\.1):(\d+)\//.exec(x); return !m || !allowedPorts.has(+m[3]); });
    check('nothing the SHELL PAGE sent went to any address but the hosts this test started (or the closed port 1), and nothing to port 9001', bad.length === 0, bad.slice(0, 5));
    note('requests from the shell page that left the extension: ' + outside.length + '; from other frames (the world, not this feature): ' + worldSide.length + ' (' + Array.from(new Set(worldSide)).join(', ') + ')');
    const other = errors.filter((e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    note('console errors of the world frame that are not this feature\'s, left out of the check below: ' + other.length + ' (' + Array.from(new Set(other.map((e) => e.slice(0, 90)))).join(' | ') + ')');
    check('the page raised no other error', errors.filter((e) => other.indexOf(e) < 0).length === 0, errors.filter((e) => other.indexOf(e) < 0));
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH [' + phase + ']', e); process.exit(2); });
