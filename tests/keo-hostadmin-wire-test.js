// Running a host, and how a host takes in new names, IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call): the bridge ops host.registration, host.known and
// host.admin.* (me, claim, policy, requests, decide, names, admins, add, remove, constellations, unlist, relist, copies, status), the claim path's new handling of a host that decides by approval (a 202 that is a request
// waiting, not a record) or is closed, and `move` stopping when the new host only waits. Against REAL keo-server hosts started on loopback ports by this test (the host's own code,
// from the sibling repository: lib/admin.js, POST /admin, GET /registration, the claim gate) and a scripted stand-in host that answers wrongly.
//
// What it shows (counted by the checks below): the shell files are in the package; with nobody signed in every new op is refused with no request and no question; what is not a
// request (a host that is no host, a code of the wrong shape, a policy that is none, both a name and an identity, a page of names out of range, ...) is refused in words with no
// question, no request and no passkey; a read of /registration is ONE plain GET (no cookie, no authorization, no question, no passkey); the first admin READ for a host puts the
// shell's question (it is the one that asks the passkey) and later reads in the session put none and ask no passkey; the statement the page sent says purpose keo-host-admin, the
// host's origin, the op, and carries a certificate for THAT host; the first owner (the one-time code, typed in another form), the owner's `me`, a second claim refused; a policy
// changed (a "no" sends nothing); under approval the person's own claim comes back as a request waiting, in the agreed words, nothing is kept on the device, the admin sees the
// request, says yes, the person claims again and holds the name; a turned-down request is refused on the next claim; a closed host is told in words BEFORE any question or passkey
// while a name already held is refreshed; the list of names and its pages; admins added by name and by identity and taken off again, the owner who cannot be; a person who is no admin
// on another host is refused by that host in its words (a read and a write); the stand-in's wrong answers (each op's shape, the numbers, orders and identities it may get wrong, a 202
// of the wrong shape, a registration of the wrong shape, a host key that changed) are each refused in words; no answer to the world holds a key, certificate, signature or statement and
// an identity appears only as a `target`; the page makes no request but to the hosts this test started; after signing out the ops are refused again. The views of the host: the constellations on the
// host (real ones made in Node, one private; pages; what the owner listed), taking one off the list and allowing it back (the question, a "no", the host's own list and its refusal of the
// owner), the copies the host keeps (written into the host's store by this test, one of them stopped), the counts, a person who runs nothing refused for each, and the stand-in's wrong
// answers to each.
// NOT shown: a real authenticator, TLS or a real host name, a second device, anything DRAWN (there is no screen for this yet), an admin who is not the owner using the page (the host's own
// tests cover who may do what), the shell's refusal for a host that is down for a long time.
// Usage: [KEO_HEADLESS=1] node tests/keo-hostadmin-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. A declined question is not asked again for ten seconds, so the run takes a few minutes.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostadmin-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const hostkey = require(path.join(SERVER, 'lib', 'hostkey.js'));
const stmt = require(path.join(SERVER, 'lib', 'statement.js'));
const adminLib = require(path.join(SERVER, 'lib', 'admin.js'));
const F = require('./cxlog-fixtures.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForGate(page) {
  for (let i = 0; i < 200; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(1500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
// { ok, r } or { ok: false, e (the message), n (the error's name as the bridge carries it) }
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message, n: e.name })), [op, args || {}]);

// ---- the stand-in host: a host record that is signed (so the shell pins it), a registration and an admin route that answer as told, and a claim route that answers a record or a
//      waiting request or something wrong
async function fakeHost() {
  const key = await hostkey.generateHostKey(), other = await hostkey.generateHostKey();
  const S = { key, other, useOther: false, reg: () => ({ status: 200, body: { ok: true, host: S.host, registration: 'open' } }), admin: () => ({ status: 200, body: { ok: true } }), claim: 'record', seen: [] };
  S.server = http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
    const sendRaw = (code, raw, more) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json' }, cors, more || {})); res.end(raw); };
    const send = (code, o) => sendRaw(code, JSON.stringify(o));
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    S.seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization });
    if (req.method === 'GET' && req.url === '/.well-known/keo/host.json') return hostkey.hostRecord(S.host, S.useOther ? other : key, new Date().toISOString(), true).then((r) => send(200, r));
    if (req.method === 'GET' && req.url === '/registration') { const a = S.reg(); return a.raw !== undefined ? sendRaw(a.status, a.raw, a.headers) : send(a.status, a.body); }
    const chunks = []; req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      if (req.method !== 'POST') return send(404, { ok: false, error: 'Not found.' });
      const o = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), h = o.msg && o.msg.hello;
      if (req.url === '/admin') { const a = S.admin(h); return a.raw !== undefined ? sendRaw(a.status, a.raw) : send(a.status, a.body); }
      if (req.url === '/handles') {
        const m = S.claim, pend = { ok: true, pending: true, name: h.name, address: h.name + '@' + S.host };
        if (m === 'pending') return send(202, pend);
        if (m === 'pending-other-name') return send(202, Object.assign({}, pend, { name: 'someoneelse', address: 'someoneelse@' + S.host }));
        if (m === 'pending-name-only') return send(202, Object.assign({}, pend, { name: 'someoneelse' }));
        if (m === 'pending-other-address') return send(202, Object.assign({}, pend, { address: h.name + '@elsewhere.example' }));
        if (m === 'pending-false') return send(202, Object.assign({}, pend, { pending: false }));
        if (m === 'pending-with-record') return send(202, Object.assign({}, pend, { record: { attestation: {}, sig: 'x' } }));
        if (m === 'ok-no-record') return send(200, { ok: true });
        const att = { v: 2, type: 'handle', host: S.host, name: h.name, did: h.did, claim: await stmt.helloHash(h), seq: 1, status: 'active', time: new Date().toISOString() };
        return send(200, { ok: true, record: { attestation: att, sig: await hostkey.signHost(key.privateKey, 'handle', att) }, address: att.name + '@' + S.host });
      }
      send(404, { ok: false, error: 'Not found.' });
    });
  });
  await new Promise((r) => S.server.listen(0, '127.0.0.1', r));
  S.port = S.server.address().port; S.host = 'localhost:' + S.port; S.origin = 'http://' + S.host;
  S.close = () => new Promise((r) => { S.server.closeAllConnections && S.server.closeAllConnections(); S.server.close(() => r()); });
  return S;
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-hostclient.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const toClose = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ha-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const pagePosts = [];    // every POST the shell page made: url and body
  const pageOutside = [];  // every request of the shell page that is not to a host this test started
  const allowed = new Set();
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com|Geolocation|CORS|redirect|net::/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    const frame = await waitForGate(page);
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const ask = async (yes) => {
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent, safe: document.querySelector('#keo-confirm button[data-ans="yes"]').classList.contains('safe') }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    // a call that is answered after the person says yes (or no); the question is read and returned with the answer
    const asked = async (op, args, yes) => { const p = keoCall(frame, op, args); const q = await ask(yes !== false); const r = await p; return Object.assign({ q }, r); };
    // a call that must be answered with NO question put (the answer, and whether a question showed up while it ran)
    const silent = async (op, args) => { const r = await keoCall(frame, op, args); return Object.assign({ asked: await questionUp() }, r); };
    const noWait = 10500;

    // ---- the hosts ------------------------------------------------------------------------------------------------------------------
    phase = 'B';
    let hostN = 0;
    const realHost = async () => { const h = await start({ dataDir: path.join(WORK, 'ha-host-' + process.pid + '-' + (hostN++)), dev: true, port: 0 }); toClose.push(h); allowed.add(h.port); h.seen = []; h.server.on('request', (req) => { h.seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization }); }); return h; };
    const H = await realHost(), H2 = await realHost();
    const S = await fakeHost(); toClose.push(S); allowed.add(S.port);
    const origin = 'http://' + H.host, origin2 = 'http://' + H2.host;
    check('the real host made a one-time code for its first owner, and the second host made one too', typeof H.adminCode === 'string' && /^[0-9A-Z-]{20,30}$/.test(H.adminCode) && typeof H2.adminCode === 'string' && H.adminCode !== H2.adminCode, [H.adminCode, H2.adminCode]);
    ctx.on('request', (r) => {
      const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
      let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
      if (!own) return;
      if (r.method() === 'POST') pagePosts.push({ url: u, body: r.postData() });
      let port = null; try { port = +new URL(u).port; } catch (e) { /* none */ }
      if (!allowed.has(port)) pageOutside.push(r.method() + ' ' + u);
    });
    const hostGet = async (h, p) => (await fetch('http://' + h.host + p)).json();
    // other people, made in Node: the first is made an admin later, the others ask for names
    const people = {};
    for (const n of ['carol', 'dave', 'bob', 'owner2']) people[n] = await F.makePerson('inception');
    const personStatement = async (P, aud, fields) => F.statement(P, await F.cert(P, { aud, now: Date.now() - 5 * 60000 }), Object.assign({ aud }, fields), { time: Date.now() });
    const postJson = async (o, p, st) => { const res = await fetch(o + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) }); return { status: res.status, body: await res.json().catch(() => null) }; };
    const nodeClaim = async (h, P, name) => postJson('http://' + h.host, '/handles', await personStatement(P, 'http://' + h.host, { purpose: 'keo-host-claim', name }));
    const nodeAdmin = async (h, P, fields) => postJson('http://' + h.host, '/admin', await personStatement(P, 'http://' + h.host, Object.assign({ purpose: 'keo-host-admin' }, fields)));
    {
      const r2 = await nodeAdmin(H2, people.owner2, { op: 'claim', code: H2.adminCode });
      check('(setup) the second host is claimed by a person made in Node with its one-time code: it has an owner who is not the page\'s identity', r2.status === 200 && r2.body.role === 'owner', r2);
    }

    // ---- nobody is signed in --------------------------------------------------------------------------------------------------------------
    phase = 'C';
    const SOMEONE = people.carol.did, CODE = 'ABCDE-12345-FGHJK-MNPQR';
    const valid = [['host.registration', { host: H.host }], ['host.known', {}], ['host.admin.me', { host: H.host }], ['host.admin.claim', { host: H.host, code: CODE }], ['host.admin.policy', { host: H.host, policy: 'closed' }],
      ['host.admin.requests', { host: H.host }], ['host.admin.decide', { host: H.host, target: SOMEONE, name: 'carol', accept: true }], ['host.admin.names', { host: H.host }], ['host.admin.admins', { host: H.host }],
      ['host.admin.add', { host: H.host, target: SOMEONE }], ['host.admin.remove', { host: H.host, target: SOMEONE }],
      ['host.admin.constellations', { host: H.host }], ['host.admin.unlist', { host: H.host, name: 'alpha-club' }], ['host.admin.relist', { host: H.host, name: 'alpha-club' }], ['host.admin.copies', { host: H.host }], ['host.admin.status', { host: H.host }]];
    {
      const n0 = H.seen.length, out = {};
      for (const [op, a] of valid) out[op] = await keoCall(frame, op, a);
      check('with nobody signed in each of the ' + valid.length + ' new ops is refused with "Sign in", no question is put and the host was asked nothing', Object.values(out).every((o) => o.ok === false && /Sign in/.test(o.e)) && !(await questionUp()) && H.seen.length === n0, out);
      const claim = await keoCall(frame, 'host.claim', { name: 'alice', host: H.host });
      check('...and the claim op, which now reads the host first, is refused the same way, with no request to the host', !claim.ok && /Sign in/.test(claim.e) && H.seen.length === n0 && !(await questionUp()), [claim, H.seen.length - n0]);
    }
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Hosta' }).then((x) => ({ did: x.did })));
    const DID1 = made.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID1), made);

    // ---- what is not a request -------------------------------------------------------------------------------------------------------------
    phase = 'D';
    {
      // count every question the shell is asked to put (a refusal that is slow because a question timed out must not pass for one that came first)
      await page.evaluate(() => { window.__asks = 0; const a = window.keoConfirm.ask; window.keoConfirm.ask = function () { window.__asks++; return a.apply(this, arguments); }; });
      const n0 = H.seen.length, f0 = S.seen.length, s0 = await signCount(), p0 = pagePosts.length;
      const bad = [['registration: no host', 'host.registration', {}], ['registration: a host that is no host', 'host.registration', { host: 'nohost' }], ['registration: a number', 'host.registration', { host: 12 }],
        ['me: a real domain on an odd port', 'host.admin.me', { host: 'example.org:8443' }],
        ['claim: a word', 'host.admin.claim', { host: H.host, code: 'hello' }], ['claim: a number', 'host.admin.claim', { host: H.host, code: 12 }], ['claim: nineteen symbols', 'host.admin.claim', { host: H.host, code: 'ABCDE-12345-FGHJK-MNPQ' }],
        ['claim: a symbol the alphabet has not (U)', 'host.admin.claim', { host: H.host, code: 'UBCDE-12345-FGHJK-MNPQR' }], ['claim: no code', 'host.admin.claim', { host: H.host }],
        ['policy: a word', 'host.admin.policy', { host: H.host, policy: 'maybe' }], ['policy: none', 'host.admin.policy', { host: H.host }],
        ['decide: not an identity', 'host.admin.decide', { host: H.host, target: 'x', name: 'carol', accept: true }], ['decide: accept as text', 'host.admin.decide', { host: H.host, target: SOMEONE, name: 'carol', accept: 'yes' }],
        ['decide: a name the host keeps for itself', 'host.admin.decide', { host: H.host, target: SOMEONE, name: 'Admin', accept: true }],
        ['names: a place with capitals and a mark', 'host.admin.names', { host: H.host, after: 'UP!' }], ['names: a page of 0', 'host.admin.names', { host: H.host, limit: 0 }], ['names: a page of 101', 'host.admin.names', { host: H.host, limit: 101 }], ['names: a page of 1.5', 'host.admin.names', { host: H.host, limit: 1.5 }],
        ['add: a name and an identity', 'host.admin.add', { host: H.host, target: SOMEONE, name: 'carol' }], ['add: neither', 'host.admin.add', { host: H.host }], ['add: not an identity', 'host.admin.add', { host: H.host, target: 'carol' }], ['add: not a name', 'host.admin.add', { host: H.host, name: '--' }],
        ['remove: a name and an identity', 'host.admin.remove', { host: H.host, target: SOMEONE, name: 'carol' }], ['remove: not an identity', 'host.admin.remove', { host: H.host, target: 'did:nope' }],
        ['constellations: a place with capitals and a mark', 'host.admin.constellations', { host: H.host, after: 'UP!' }], ['constellations: a page of 0', 'host.admin.constellations', { host: H.host, limit: 0 }], ['constellations: a page of 101', 'host.admin.constellations', { host: H.host, limit: 101 }],
        ['copies: a place that is only a host', 'host.admin.copies', { host: H.host, after: 'other.example' }], ['copies: a place with capitals', 'host.admin.copies', { host: H.host, after: 'Other.example/club' }], ['copies: a place of 301 characters', 'host.admin.copies', { host: H.host, after: 'a'.repeat(298) + '/b' }],
        ['copies: a page of 1.5', 'host.admin.copies', { host: H.host, limit: 1.5 }], ['copies: a place that is a number', 'host.admin.copies', { host: H.host, after: 7 }],
        ['unlist: no name', 'host.admin.unlist', { host: H.host }], ['unlist: a name that is a number', 'host.admin.unlist', { host: H.host, name: 7 }], ['unlist: a name the host keeps for itself', 'host.admin.unlist', { host: H.host, name: 'admin' }], ['unlist: two words', 'host.admin.unlist', { host: H.host, name: 'a b' }],
        ['relist: no name', 'host.admin.relist', { host: H.host }], ['relist: a name too short', 'host.admin.relist', { host: H.host, name: 'ab' }]];
      const out = {};
      for (const [k, op, a] of bad) out[k] = await keoCall(frame, op, a);
      check('each of ' + bad.length + ' requests that is not one is refused with a sentence', Object.values(out).every((o) => o.ok === false && typeof o.e === 'string' && o.e.length > 10), Object.entries(out).filter(([k, o]) => o.ok !== false || !(typeof o.e === 'string' && o.e.length > 10)));
      check('...no question was put to the person (counted at the shell), the hosts were asked nothing, the authenticator was asked for nothing and nothing was posted', H.seen.length === n0 && S.seen.length === f0 && !(await questionUp()) && (await page.evaluate(() => window.__asks)) === 0 && (await signCount()) === s0 && pagePosts.length === p0, [H.seen.slice(n0), pagePosts.slice(p0), await page.evaluate(() => window.__asks)]);
      const un = await keoCall(frame, 'host.admin.do', { host: H.host });
      check('an op the table does not have is not answered (no way to send the host anything else)', !un.ok && /unknown op/.test(un.e), un);
      // the shell's reading of a code and the host's are the same rule: a table of inputs, both read
      const table = ['abcde-12345-fghjk-mnpqr', 'ABCDE 12345 FGHJK MNPQR', 'ABCDE12345FGHJKMNPQR', 'ABCDE-12345-FGHJK-MNPQ0', 'OOOOO-IIIII-LLLLL-00000', 'ABCDE-12345-FGHJK-MNPQU', '', 'x'.repeat(70), null, 7, ' ABCDE-12345-FGHJK-MNPQR '];
      const mine = await page.evaluate((t) => t.map((x) => { const r = window.keoHostClient.adminInput('claim', { code: x }); return r.fields ? r.fields.code : null; }), table);
      check('the shell reads a one-time code as the host does (' + table.length + ' inputs, lower case, spaces, O and I and L, the wrong length, a symbol the alphabet lacks)', eq(mine, table.map((x) => adminLib.normalizeCode(x))), table.map((x, i) => [x, mine[i], adminLib.normalizeCode(x)]).filter((r) => r[1] !== r[2]));
    }

    // ---- how a host takes in names: a plain read ---------------------------------------------------------------------------------------------
    phase = 'E';
    {
      const n1 = H.seen.length, s0 = await signCount();
      const r = await silent('host.registration', { host: H.host });
      const mine = H.seen.slice(n1);
      check('a read of how the host takes in names says open, exactly { host, registration }', r.ok && eq(r.r, { host: H.host, registration: 'open' }), r);
      check('...it is ONE plain GET of /registration: no cookie, no authorization, no question, no passkey', mine.length === 1 && mine[0].method === 'GET' && mine[0].url === '/registration' && !mine[0].cookie && !mine[0].auth && !r.asked && (await signCount()) === s0, mine);
      const up = await silent('host.registration', { host: ' ' + H.host.toUpperCase() + ' ' });
      check('capitals and spaces around the host are ignored', up.ok && up.r.host === H.host, up);
    }

    // ---- the first read for a host asks the person (it is what asks the passkey); the later ones do not ----------------------------------------
    phase = 'F';
    {
      let p0 = pagePosts.length; const s0 = await signCount();
      let r = await asked('host.admin.me', { host: H.host }, false);
      check('the first admin read for a host puts the shell\'s question: it names the host and what is asked, and says the passkey is asked once and that nothing is changed', r.q.title === 'Look at how ' + H.host + ' is run?' && r.q.yes === 'Look' && r.q.safe && /signed request that asks, in your name, whether you run it/.test(r.q.text) && /passkey is asked once \(twice if your identity has quantum-safe keys\) to vouch for this device to that host/.test(r.q.text) && /Nothing is changed/.test(r.q.text), r.q);
      check('a "no" refuses the call in words, sends nothing and asks the authenticator for nothing', !r.ok && /not confirmed/.test(r.e) && pagePosts.length === p0 && (await signCount()) === s0, [r, pagePosts.slice(p0)]);
      await sleep(noWait);
      r = await asked('host.admin.me', { host: H.host }, true);
      const prompts = (await signCount()) - s0;
      note('passkey assertions asked for the first admin read on a host (the certificate for it): ' + prompts);
      check('a "yes": the host says this identity runs nothing and the host can still be claimed (exactly { host, role: null, claimable: true })', r.ok && eq(r.r, { host: H.host, role: null, claimable: true }), r);
      check('...the authenticator was asked exactly once (twice for an identity with post-quantum keys)', prompts === (((await keoCall(frame, 'pq.state')).r || {}).hasKeys ? 2 : 1), prompts);
      const mine = pagePosts.slice(p0);
      let sent = null; try { sent = JSON.parse(mine[0].body); } catch (e) { /* checked below */ }
      check('...ONE POST by the page, to /admin; the statement says purpose keo-host-admin, the host\'s origin, the op, and no identity but its own signer; the certificate names THIS host', mine.length === 1 && mine[0].url === origin + '/admin' && sent && sent.msg.hello.purpose === 'keo-host-admin' && sent.msg.hello.aud === origin && sent.msg.hello.op === 'me' && sent.msg.hello.did === DID1 && sent.bundle.cert.aud === origin && !sent.bundle.cert.via, mine.map((x) => x.url));
      const p1 = pagePosts.length, s1 = await signCount();
      r = await silent('host.admin.me', { host: H.host });
      check('a second read in the session puts no question and asks no passkey, and is one more POST', r.ok && !r.asked && (await signCount()) === s1 && pagePosts.length === p1 + 1 && eq(r.r, { host: H.host, role: null, claimable: true }), [r, pagePosts.length - p1]);
      r = await keoCall(frame, 'host.admin.requests', { host: H.host });
      check('a read of the requests by somebody who runs nothing is refused by the host in its words, and said so', !r.ok && /Only the people who run this host/.test(r.e), r);
    }

    // ---- the first owner --------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    let claimBody = null;
    {
      let p0 = pagePosts.length; const s0 = await signCount();
      let r = await asked('host.admin.claim', { host: H.host, code: 'ABCDE-12345-FGHJK-MNPQR' }, true);
      check('the owner claim asks first: it names the host and says the one-time code makes this identity the owner', r.q.title === 'Become the owner of ' + H.host + '?' && r.q.yes === 'Become the owner' && r.q.safe && /one-time code you typed/.test(r.q.text), r.q);
      check('a code of the right shape that is not the host\'s is refused by the host in its words', !r.ok && /That code is not right/.test(r.e), r);
      await sleep(5);
      const typed = H.adminCode.toLowerCase().replace(/-/g, ' ');
      p0 = pagePosts.length;
      r = await asked('host.admin.claim', { host: H.host, code: typed }, true);
      claimBody = pagePosts.slice(p0)[0];
      check('the host\'s own code, typed in lower case with spaces, makes this identity the owner (exactly { host, role: "owner" })', r.ok && eq(r.r, { host: H.host, role: 'owner' }), r);
      check('...the two claims asked the authenticator for nothing (the certificate for this host was held; the statements are signed by the device key) and the second was one POST', (await signCount()) === s0 && pagePosts.slice(p0).length === 1, [await signCount() - s0, pagePosts.slice(p0).length]);
      check('...the code is not sent in any form but the host\'s own (normalised in the statement, in the one POST)', claimBody && JSON.parse(claimBody.body).msg.hello.code === adminLib.normalizeCode(H.adminCode), claimBody && JSON.parse(claimBody.body).msg.hello.code);
      const replay = await fetch(origin + '/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: claimBody.body });
      const rj = await replay.json().catch(() => null);
      check('the same signed request sent again by Node is refused by the host (used once), in its words', replay.status >= 400 && rj && rj.ok === false && /already used|later statement|already has an owner/.test(rj.error), [replay.status, rj]);
      r = await silent('host.admin.me', { host: H.host });
      check('the owner is told so: role owner, not claimable, and how the host takes in names (exactly { host, role, claimable, registration })', r.ok && eq(r.r, { host: H.host, role: 'owner', claimable: false, registration: 'open' }) && !r.asked, r);
      await sleep(5);
      r = await asked('host.admin.claim', { host: H.host, code: 'ABCDE-12345-FGHJK-MNPQR' }, true);
      check('a second claim, with a code of the right shape, is refused by the host: it already has an owner', !r.ok && /already has an owner/.test(r.e), r);
    }

    // ---- the policy -------------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    {
      let p0 = pagePosts.length;
      await sleep(5);
      let r = await asked('host.admin.policy', { host: H.host, policy: 'approval' }, false);
      check('changing how the host takes in names asks first: it says what approval means and that names already given are not touched', r.q.title === 'Change how ' + H.host + ' takes in new names?' && /"approval"/.test(r.q.text) && /wait until the hosts who run it say yes/.test(r.q.text) && /Names already given are not touched/.test(r.q.text), r.q);
      check('a "no" sends nothing and the host still takes names openly', !r.ok && /not confirmed/.test(r.e) && pagePosts.length === p0 && (await hostGet(H, '/registration')).registration === 'open', r);
      await sleep(noWait);
      r = await asked('host.admin.policy', { host: H.host, policy: 'approval' }, true);
      check('a "yes" sets it (exactly { host, registration: "approval" }) and the host\'s own page says so', r.ok && eq(r.r, { host: H.host, registration: 'approval' }) && (await hostGet(H, '/registration')).registration === 'approval', r);
      r = await silent('host.registration', { host: H.host });
      check('the shell\'s read of /registration says approval now', r.ok && r.r.registration === 'approval', r);
    }

    // ---- a claim under approval: waiting, then yes, then the name ---------------------------------------------------------------------------
    phase = 'I';
    const ADDR = 'maya@' + H.host;
    const pendingWords = 'Your request for ' + ADDR + ' is waiting. The hosts who run ' + H.host + ' need to say yes first. We cannot tell you when they have, so please come back later and ask for it again.';
    {
      const s0 = await signCount(), p0 = pagePosts.length;
      await sleep(5);
      let r = await asked('host.claim', { name: 'maya', host: H.host }, true);
      check('the claim question on a host that decides by approval says that the request waits for the hosts who run it', /asks the hosts who run it before it gives out a name, so your request waits for their answer/.test(r.q.text) && r.q.title === 'Claim the webID ' + ADDR + '?', r.q);
      check('the answer is NOT a webID the person holds: it is refused in the agreed words, as a request waiting (error name HostPending)', !r.ok && r.e === pendingWords && r.n === 'HostPending', [r.e, r.n]);
      check('...the claim was one POST to /handles and asked the authenticator for nothing (the certificate was held)', pagePosts.slice(p0).length === 1 && pagePosts[p0].url === origin + '/handles' && (await signCount()) === s0, [pagePosts.slice(p0).map((x) => x.url), await signCount() - s0]);
      const rec = await silent('host.records', {});
      check('nothing was kept on this device: the person holds no webID', rec.ok && rec.r.length === 0, rec);
      const rq = await silent('host.admin.requests', { host: H.host });
      check('the owner reads the requests: one, from this identity, for maya, waiting (no question, no passkey)', rq.ok && !rq.asked && rq.r.total === 1 && rq.r.registration === 'approval' && rq.r.requests.length === 1 && rq.r.requests[0].target === DID1 && rq.r.requests[0].name === 'maya' && rq.r.requests[0].status === 'pending' && Object.keys(rq.r.requests[0]).sort().join() === 'name,status,target,time', rq);
      await sleep(5);
      r = await asked('host.claim', { name: 'maya', host: H.host }, true);
      check('asking again before the answer is the same waiting, and the host still holds ONE request', !r.ok && r.e === pendingWords && (await silent('host.admin.requests', { host: H.host })).r.total === 1, r);
      await sleep(5);
      r = await asked('host.admin.decide', { host: H.host, target: DID1, name: 'maya', accept: true }, true);
      check('saying yes asks first: it names the name and the host and says what follows', r.q.title === 'Say yes to the request for the webID maya@' + H.host + '?' && r.q.yes === 'Say yes' && r.q.safe && /able to claim it, by asking again/.test(r.q.text), r.q);
      check('...and the answer is exactly { host, target, name, status: "approved" }', r.ok && eq(r.r, { host: H.host, target: DID1, name: 'maya', status: 'approved' }), r);
      check('...the requests list shows it approved', (await silent('host.admin.requests', { host: H.host })).r.requests[0].status === 'approved');
      await sleep(5);
      r = await asked('host.claim', { name: 'maya', host: H.host }, true);
      check('asking again after the yes gives the name: the answer is the webID\'s summary', r.ok && r.r.address === ADDR && r.r.status === 'active' && r.r.seq === 1, r);
      check('...it is kept on this device and the request is gone from the host', (await silent('host.records', {})).r.some((x) => x.address === ADDR) && (await silent('host.admin.requests', { host: H.host })).r.total === 0);
      // a second person asks and is turned down
      const b1 = await nodeClaim(H, people.bob, 'bobby');
      check('another person asking for a name gets the 202 waiting answer from the real host (exactly { ok, pending, name, address })', b1.status === 202 && b1.body.pending === true && b1.body.name === 'bobby' && b1.body.address === 'bobby@' + H.host, b1);
      const rq2 = await silent('host.admin.requests', { host: H.host });
      check('...the owner sees them: their identity and bobby, waiting', rq2.ok && eq(rq2.r.requests.map((x) => [x.target, x.name, x.status]), [[people.bob.did, 'bobby', 'pending']]), rq2);
      await sleep(5);
      r = await asked('host.admin.decide', { host: H.host, target: people.bob.did, name: 'bobby', accept: false }, true);
      check('turning a request down asks first (the button is red: it is not a safe thing to do by mistake) and says what follows', r.q.title === 'Turn down the request for the webID bobby@' + H.host + '?' && r.q.yes === 'Turn it down' && r.q.safe === false, r.q);
      check('...the answer says declined, and when they ask again the host says so in its words', r.ok && r.r.status === 'declined' && (await nodeClaim(H, people.bob, 'bobby')).status === 403, r);
      r = await asked('host.admin.decide', { host: H.host, target: people.bob.did, name: 'nothere', accept: true }, true);
      check('a decision about a request the host does not hold is refused in its words', !r.ok && /no such request/.test(r.e), r);
    }

    // ---- closed: said before any question; a name already held is refreshed -----------------------------------------------------------------
    phase = 'J';
    {
      await sleep(5);
      let r = await asked('host.admin.policy', { host: H.host, policy: 'closed' }, true);
      check('the owner closes the host', r.ok && r.r.registration === 'closed' && /Nobody new is given a name/.test(r.q.text), r);
      const s0 = await signCount(), p0 = pagePosts.length;
      r = await silent('host.claim', { name: 'otherone', host: H.host });
      check('a claim on a closed host is refused in words BEFORE any question, passkey or request to claim', !r.ok && r.e === H.host + ' is not taking new names at the moment. Please try again another time.' && !r.asked && (await signCount()) === s0 && pagePosts.length === p0, r);
      await sleep(5);
      r = await asked('host.claim', { name: 'maya', host: H.host }, true);
      check('a name this device already holds is NOT refused for a closed host (the host never holds a refresh up): the question has no waiting note', !/waits for their answer/.test(r.q.text) && r.ok && r.r.address === ADDR && r.r.seq === 2, r);
      const c = await nodeClaim(H, people.carol, 'carol');
      check('somebody new asking the closed host is refused by the host itself, in its words', c.status === 403 && /not taking new names/.test(c.body.error), c);
    }

    // ---- the names and the admins -------------------------------------------------------------------------------------------------------------
    phase = 'K';
    {
      await sleep(5);
      let r = await asked('host.admin.policy', { host: H.host, policy: 'open' }, true);
      check('the owner opens the host again', r.ok && r.r.registration === 'open');
      const c = await nodeClaim(H, people.carol, 'carol'), d = await nodeClaim(H, people.dave, 'dave');
      check('(setup) two other people take names on the open host', c.status === 200 && d.status === 200, [c, d]);
      r = await silent('host.admin.names', { host: H.host });
      check('the list of names: carol, dave, maya in order, each with its identity, its state and its date; no next page', r.ok && !r.asked && eq(r.r.entries.map((e) => [e.name, e.target, e.status]), [['carol', people.carol.did, 'active'], ['dave', people.dave.did, 'active'], ['maya', DID1, 'active']]) && r.r.next === null && r.r.entries.every((e) => Object.keys(e).sort().join() === 'name,status,target,time'), r);
      r = await silent('host.admin.names', { host: H.host, limit: 2 });
      check('a page of two says where the next page starts', r.ok && r.r.entries.length === 2 && r.r.next === 'dave', r);
      r = await silent('host.admin.names', { host: H.host, limit: 2, after: r.r.next });
      check('...and the next page holds maya and is the last', r.ok && eq(r.r.entries.map((e) => e.name), ['maya']) && r.r.next === null, r);
      r = await silent('host.admin.admins', { host: H.host });
      check('the people who run the host: this identity, the owner, and nobody else', r.ok && eq(r.r.admins.map((a) => [a.target, a.role]), [[DID1, 'owner']]), r);
      await sleep(5);
      r = await asked('host.admin.add', { host: H.host, name: 'carol' }, true);
      check('adding an admin by the name they hold asks first and names them and says only the owner can take them off', r.q.title === 'Let carol help run ' + H.host + '?' && /holding the name carol there/.test(r.q.text) && /Only you, as the owner/.test(r.q.text), r.q);
      check('...the answer says who was added (the identity the host resolved) and their role', r.ok && eq(r.r, { host: H.host, target: people.carol.did, role: 'admin' }), r);
      await sleep(5);
      r = await asked('host.admin.add', { host: H.host, target: people.carol.did }, true);
      check('adding the same one again, by identity, is taken (nothing to refuse) and says admin', r.ok && r.r.role === 'admin', r);
      r = await silent('host.admin.admins', { host: H.host });
      check('the list now holds the owner and carol, the owner first or last but exactly those two', r.ok && eq(r.r.admins.map((a) => a.target + a.role).sort(), [DID1 + 'owner', people.carol.did + 'admin'].sort()), r);
      await sleep(5);
      r = await asked('host.admin.add', { host: H.host, name: 'nobody-here' }, true);
      check('adding a name nobody holds is refused in the host\'s words', !r.ok && /Nobody holds that name/.test(r.e), r);
      await sleep(5);
      r = await asked('host.admin.remove', { host: H.host, target: people.carol.did }, true);
      check('taking an admin off asks first (red button) and says their names and constellations stay', r.q.title === 'Stop ' + people.carol.did.slice(0, 16) + '...' + people.carol.did.slice(-6) + ' helping run ' + H.host + '?' && r.q.safe === false && /stay as they are/.test(r.q.text), r.q);
      check('...the answer says they run nothing now and the list is the owner alone', r.ok && eq(r.r, { host: H.host, target: people.carol.did, role: null }) && (await silent('host.admin.admins', { host: H.host })).r.admins.length === 1, r);
      await sleep(5);
      r = await asked('host.admin.remove', { host: H.host, target: people.carol.did }, true);
      check('taking off one who is not an admin is refused in the host\'s words', !r.ok && /not an admin here/.test(r.e), r);
      await sleep(5);
      r = await asked('host.admin.remove', { host: H.host, target: DID1 }, true);
      check('the owner cannot be taken off', !r.ok && /owner cannot be removed/.test(r.e), r);
    }

    // ---- the constellations, the copies and the counts -------------------------------------------------------------------------------------
    phase = 'K2';
    {
      const cl = require(path.join(SERVER, 'lib', 'clog.js')), mirrorLib = require(path.join(SERVER, 'lib', 'mirror.js'));
      const mk = async (P, name, policy) => postJson(origin, '/c/' + name + '/events', await personStatement(P, origin, { purpose: cl.EVENT_PURPOSE, cx: null, type: 'genesis', body: { name, host: H.host, policy } }));
      const nodeList = async (P, name, listed) => { await sleep(5); return postJson(origin, '/c/' + name + '/listing', await personStatement(P, origin, { purpose: 'keo-cx-listing', name, listed })); };
      const m1 = await mk(people.carol, 'alpha-club', { join: 'open' }), m2 = await mk(people.carol, 'alphabet', { join: 'invite' }), m3 = await mk(people.dave, 'vault-gamma', { join: 'invite', sealed: true, history: true });
      check('(setup) three constellations are made on the host by people made in Node, one of them private', m1.status === 200 && m2.status === 200 && m3.status === 200, [m1, m2, m3]);
      const l1 = await nodeList(people.carol, 'alpha-club', true);
      check('(setup) the owner of one lists it', l1.status === 200 && l1.body.listed === true, l1);
      const row = (name, o) => Object.assign({ name, members: 1, join: 'open', sealed: false, history: false, listed: false, delisted: false }, o);
      let r = await silent('host.admin.constellations', { host: H.host });
      check('the constellations on the host: all three in name order, each exactly name, people, how it is joined, private or not, the past shared or not, listed or not, taken off or not; no question (the certificate is held)', r.ok && !r.asked && eq(r.r, { host: H.host, entries: [row('alpha-club', { listed: true }), row('alphabet', { join: 'invite' }), row('vault-gamma', { join: 'invite', sealed: true, history: true })], next: null, total: 3 }), r);
      r = await silent('host.admin.constellations', { host: H.host, limit: 2 });
      const r2 = await silent('host.admin.constellations', { host: H.host, limit: 2, after: r.r && r.r.next });
      check('a page of two says where the next page starts, and the next page is the last', r.ok && r.r.entries.length === 2 && r.r.next === 'alphabet' && r2.ok && eq(r2.r.entries.map((e) => e.name), ['vault-gamma']) && r2.r.next === null && r2.r.total === 3, [r, r2]);

      {
        // what a list request sends: the statement a request with no fields makes, plus exactly the fields asked for (a stray field would go to the host)
        const pk = pagePosts.length;
        await silent('host.admin.status', { host: H.host });
        await silent('host.admin.constellations', { host: H.host, limit: 2, after: 'alphabet' });
        await silent('host.admin.copies', { host: H.host, limit: 1, after: 'other.example/club-a' });
        const hs = pagePosts.slice(pk).filter((x) => x.url.endsWith('/admin')).map((x) => JSON.parse(x.body).msg.hello);
        const extra = (hl, base) => Object.keys(hl).filter((k) => base.indexOf(k) < 0).sort();
        check('a list request sends exactly the fields asked for and no other: the statement of a request with no fields, plus limit and after', hs.length === 3 && hs[0].op === 'status' && hs[1].op === 'constellations' && hs[2].op === 'copies' && eq(extra(hs[1], Object.keys(hs[0])), ['after', 'limit']) && eq(extra(hs[2], Object.keys(hs[0])), ['after', 'limit']), hs.map((x) => Object.keys(x)));
        const canon = await page.evaluate(() => [window.keoHostClient.adminInput('unlist', { name: ' Alpha-Club ' }), window.keoHostClient.adminInput('relist', { name: '  ALPHA-club ' })]);
        check('the shell reads a constellation name as a name: capitals and spaces around it are ignored', eq(canon, [{ fields: { name: 'alpha-club' } }, { fields: { name: 'alpha-club' } }]), canon);
      }

      // taking one off the list
      await sleep(5);
      const p0 = pagePosts.length;
      r = await asked('host.admin.unlist', { host: H.host, name: 'alpha-club' }, false);
      check('taking a constellation off the list asks first (a red button): it names the constellation and the host, says its owner cannot put it back until the person says so, and that its people and posts are not touched', r.q.title === 'Take the constellation alpha-club off the list of ' + H.host + '?' && r.q.yes === 'Take it off' && r.q.safe === false && /its owner cannot put it back until you say so/.test(r.q.text) && /people and its posts are not touched/.test(r.q.text), r.q);
      check('a "no" sends nothing, and the constellation is still listed', !r.ok && /not confirmed/.test(r.e) && pagePosts.length === p0 && (await hostGet(H, '/c/alpha-club')).listed === true, r);
      await sleep(noWait);
      r = await asked('host.admin.unlist', { host: H.host, name: ' Alpha-Club ' }, true);
      check('a "yes" takes it off (the name read as a name: capitals and spaces ignored): exactly { host, name, listed: false, delisted: true }', r.ok && eq(r.r, { host: H.host, name: 'alpha-club', listed: false, delisted: true }), r);
      const sentU = pagePosts.slice(p0).filter((x) => /\/admin$/.test(x.url)).map((x) => JSON.parse(x.body).msg.hello);
      check('...ONE statement was sent: op unlist, the constellation, signed by this identity and naming no other', sentU.length === 1 && sentU[0].op === 'unlist' && sentU[0].name === 'alpha-club' && sentU[0].did === DID1 && !('target' in sentU[0]), sentU);
      check('...the host itself now says it is not listed', (await hostGet(H, '/c/alpha-club')).listed === false && (await hostGet(H, '/listing')).entries.length === 0);
      const l2 = await nodeList(people.carol, 'alpha-club', true);
      check('...and its owner is refused when they list it again, in the host\'s words', l2.status === 403 && /took this constellation off the list/.test(l2.body.error), l2);
      r = await silent('host.admin.constellations', { host: H.host });
      check('...the list says it was taken off, and not listed', r.ok && eq(r.r.entries[0], row('alpha-club', { delisted: true })), r);
      await sleep(5);
      r = await asked('host.admin.unlist', { host: H.host, name: 'no-such-club' }, true);
      check('taking off one that is not on the host is refused in the host\'s words', !r.ok && /no such constellation/.test(r.e), r);

      // allowing it back
      await sleep(5);
      r = await asked('host.admin.relist', { host: H.host, name: 'alpha-club' }, true);
      check('allowing it back asks first (a green button): it says the owner has to put it back themselves', r.q.title === 'Let the owner of alpha-club list it again on ' + H.host + '?' && r.q.yes === 'Allow it' && r.q.safe === true && /does not put it back: the owner has to do that/.test(r.q.text), r.q);
      check('...the answer is exactly { host, name, delisted: false }, and nothing is listed by it', r.ok && eq(r.r, { host: H.host, name: 'alpha-club', delisted: false }) && (await hostGet(H, '/c/alpha-club')).listed === false, r);
      const l3 = await nodeList(people.carol, 'alpha-club', true);
      check('...and its owner may then list it', l3.status === 200 && (await hostGet(H, '/c/alpha-club')).listed === true, l3);

      // the copies (written into the host's store by this test: a real home host that forks is tests/federation.test.js in the other repository)
      r = await silent('host.admin.copies', { host: H.host });
      check('with no copies, the list is empty and says so', r.ok && eq(r.r, { host: H.host, entries: [], stopped: [], stoppedCount: 0, total: 0, next: null }), r);
      const putCopy = (host, name, seq, count) => { const members = {}; for (let i = 0; i < count; i++) members['did:keo:m' + i] = { role: 'member', seq: 1 }; H.store.saveMirror(host, name, 'keyz32', { cx: 'cx-' + host + name, seq, members }, [], {}); };
      putCopy('other.example', 'club-a', 4, 2); putCopy('third.example', 'club-c', 1, 1); putCopy('zebra.example', 'club-e', 2, 1);
      H.store.setMeta(mirrorLib.forkKey('zebra.example', 'club-e'), '{}');
      const cp = (host, name, seq, members, stopped) => ({ host, name, seq, members, stopped });
      r = await silent('host.admin.copies', { host: H.host });
      check('with three copies, one stopped: the stopped one first, then the others in order, each exactly host, name, how far read, people and whether stopped', r.ok && !r.asked && eq(r.r, { host: H.host, entries: [cp('other.example', 'club-a', 4, 2, false), cp('third.example', 'club-c', 1, 1, false)], stopped: [cp('zebra.example', 'club-e', 2, 1, true)], stoppedCount: 1, total: 3, next: null }), r);
      r = await silent('host.admin.copies', { host: H.host, limit: 1 });
      const r3 = await silent('host.admin.copies', { host: H.host, limit: 1, after: r.r && r.r.next });
      check('a page of one says where to go on; the stopped one is on the first page only; the next page is the last', r.ok && r.r.next === 'other.example/club-a' && r.r.stopped.length === 1 && r3.ok && eq(r3.r.entries.map((e) => e.name), ['club-c']) && r3.r.stopped.length === 0 && r3.r.next === null && r3.r.stoppedCount === 1, [r, r3]);

      // the counts
      r = await silent('host.admin.status', { host: H.host });
      const cn = H.store.counts();
      check('the counts are what the host\'s own store counts, and say what this test made (three constellations, three copies, one stopped, one person who runs the host)', r.ok && !r.asked && eq(r.r, { host: H.host, registration: 'open', names: cn.names, admins: cn.admins, waiting: cn.waiting, constellations: cn.constellations, listed: cn.listed, copies: cn.copies, stopped: cn.stopped }) && cn.constellations === 3 && cn.copies === 3 && cn.stopped === 1 && cn.admins === 1 && cn.listed === 1 && cn.names.active >= 3, [r, cn]);
    }

    // ---- an identity that runs nothing on another host ------------------------------------------------------------------------------------------
    phase = 'L';
    {
      const s0 = await signCount();
      let r = await asked('host.admin.me', { host: H2.host }, true);
      check('on a host the person does not run: the first read asks (a new certificate), and the answer is role null, not claimable (it has an owner), no registration shown', r.ok && eq(r.r, { host: H2.host, role: null, claimable: false }) && (await signCount()) === s0 + (((await keoCall(frame, 'pq.state')).r || {}).hasKeys ? 2 : 1), [r, await signCount() - s0]);
      await sleep(5);
      r = await asked('host.admin.policy', { host: H2.host, policy: 'closed' }, true);
      check('a write there is asked about, then refused by the host in its words; the host\'s policy is unchanged', !r.ok && /Only the people who run this host may do that/.test(r.e) && (await hostGet(H2, '/registration')).registration === 'open', r);
      r = await silent('host.admin.names', { host: H2.host });
      check('a read of its names is refused in the host\'s words, with no question (the certificate is held)', !r.ok && !r.asked && /Only the people who run this host/.test(r.e), r);
      await sleep(5);
      r = await asked('host.admin.claim', { host: H2.host, code: H2.adminCode }, true);
      check('the host\'s code is no use once it has an owner', !r.ok && /already has an owner/.test(r.e), r);
      for (const op of ['constellations', 'copies', 'status']) { const x = await silent('host.admin.' + op, { host: H2.host }); check('a read of ' + op + ' there is refused in the host\'s words, with no question', !x.ok && !x.asked && /Only the people who run this host/.test(x.e), x); }
      await sleep(5);
      r = await asked('host.admin.unlist', { host: H2.host, name: 'alpha-club' }, true);
      check('taking a constellation off the list there is asked about, then refused by the host in its words', !r.ok && /Only the people who run this host may do that/.test(r.e), r);
      await sleep(5);
      r = await asked('host.admin.relist', { host: H2.host, name: 'alpha-club' }, true);
      check('...and so is allowing one back', !r.ok && /Only the people who run this host may do that/.test(r.e), r);
      // the words of each new read, as the person first meets them: the first read for a host asks, and the question says what is asked (a fresh host for each, so each is a first read)
      for (const [op, words] of [['constellations', 'which constellations it holds'], ['copies', 'which copies of constellations from other hosts it keeps'], ['status', 'how many names, constellations and copies it holds']]) {
        const Hx = await realHost();
        await sleep(5);
        const x = await asked('host.admin.' + op, { host: Hx.host }, true);
        check('the first read of ' + op + ' for a host asks, in words that say what is asked and that nothing is changed', x.q.title === 'Look at how ' + Hx.host + ' is run?' && x.q.yes === 'Look' && x.q.safe && x.q.text.indexOf('asks, in your name, ' + words + '.') >= 0 && /Nothing is changed/.test(x.q.text), x.q);
        check('...and a host the person does not run refuses it in its words', !x.ok && /Only the people who run this host/.test(x.e), x);
      }
      const rr = await silent('host.registration', { host: H2.host });
      check('and a read of how it takes in names needs no admin', rr.ok && rr.r.registration === 'open', rr);
    }

    // ---- the stand-in host: wrong answers --------------------------------------------------------------------------------------------------------
    phase = 'M';
    const D1 = people.carol.did, D2 = people.dave.did, D3 = people.bob.did, ISO = new Date().toISOString();
    {
      const known = await silent('host.known', {});
      check('host.known lists the hosts this device already knows (where it holds a name): only the first host, as plain text', known.ok && eq(known.r, [H.host]), known);
      // registration answered wrongly
      const bads = [['a registration that is none', () => ({ status: 200, body: { ok: true, host: S.host, registration: 'whenever' } })], ['another host', () => ({ status: 200, body: { ok: true, host: 'someone.else', registration: 'open' } })],
        ['ok false', () => ({ status: 200, body: { ok: false, host: S.host, registration: 'open' } })], ['no registration', () => ({ status: 200, body: { ok: true, host: S.host } })], ['text that is not JSON', () => ({ status: 200, raw: 'not json' })],
        ['an error status', () => ({ status: 500, body: { ok: false, error: 'boom' } })], ['a redirect', () => ({ status: 302, raw: '', headers: { location: '/elsewhere' } })], ['an answer too large', () => ({ status: 200, raw: JSON.stringify({ ok: true, host: S.host, registration: 'open', pad: 'x'.repeat(1100 * 1024) }) })]];
      const f0 = S.seen.length;
      for (const [why, fn] of bads) { S.reg = fn; const x = await keoCall(frame, 'host.registration', { host: S.host }); check('the stand-in\'s ' + why + ' is refused in words and read as nothing', !x.ok && typeof x.e === 'string' && x.e.length > 10, x); }
      check('...only plain GETs of /registration were sent to it', S.seen.slice(f0).every((x) => x.method === 'GET' && x.url === '/registration' && !x.cookie && !x.auth), S.seen.slice(f0, f0 + 3));
      S.reg = () => ({ status: 200, body: { ok: true, host: S.host, registration: 'open' } });
      const g = await silent('host.registration', { host: S.host });
      check('...and a good answer from it is read like the real host\'s', g.ok && eq(g.r, { host: S.host, registration: 'open' }), g);

      // a claim whose answer is a waiting request of the wrong shape, a good one, and none
      S.claim = 'pending';
      let r = await asked('host.claim', { name: 'pendy', host: S.host }, true);
      check('on the stand-in a good waiting answer is told as waiting, with the same words', !r.ok && r.n === 'HostPending' && r.e === 'Your request for pendy@' + S.host + ' is waiting. The hosts who run ' + S.host + ' need to say yes first. We cannot tell you when they have, so please come back later and ask for it again.', r);
      check('...and nothing is kept for it', (await silent('host.records', {})).r.every((x) => x.host !== S.host));
      for (const [m, why] of [['pending-other-name', 'another name and address'], ['pending-name-only', 'another name only'], ['pending-other-address', 'another address'], ['pending-false', 'pending: false'], ['pending-with-record', 'a record beside pending'], ['ok-no-record', 'ok with no record (status 200)']]) {
        S.claim = m; await sleep(5);
        const x = await asked('host.claim', { name: 'pendy', host: S.host }, true);
        check('a waiting answer with ' + why + ' is refused in words, as not a claim answer', !x.ok && x.n !== 'HostPending' && /not a (reply to a claim|handle record)/.test(x.e), x);
      }
      // a record, and the key pinned from it
      S.claim = 'record'; await sleep(5);
      r = await asked('host.claim', { name: 'recd', host: S.host }, true);
      check('a good record from the stand-in is kept as before (this pins its key)', r.ok && r.r.address === 'recd@' + S.host && (await silent('host.known', {})).r.indexOf(S.host) >= 0, r);
      check('host.known now lists both hosts, sorted', eq((await silent('host.known', {})).r, [H.host, S.host].sort()));
    }

    // each op's wrong answers, and one good one: through the bridge, against the stand-in. The first read for the stand-in asks (a certificate).
    phase = 'N';
    {
      const A = (body) => () => ({ status: 200, body: Object.assign({ ok: true }, body) });
      const ok = (op, args, body, expect, why) => ({ op, args, body, expect, why });
      const R = (n) => Array.from({ length: n }, (_, i) => ({ target: D1, name: 'name' + String(i).padStart(3, '0'), status: 'pending', time: ISO }));
      const E = (n) => Array.from({ length: n }, (_, i) => ({ name: 'n' + String(i).padStart(3, '0'), target: D1, status: 'active', time: ISO }));
      const AD = (...rows) => rows.map(([t, role]) => ({ target: t, role, added: ISO }));
      const CX = (n, o) => Array.from({ length: n }, (_, i) => Object.assign({ name: 'club' + String(i).padStart(3, '0'), members: 2, join: 'open', sealed: false, history: false, listed: false, delisted: false }, o));
      const CP = (host, names, stopped) => names.map((nm, i) => ({ host, name: nm, seq: i + 1, members: 2, stopped: !!stopped }));
      const ST = { registration: 'open', names: { active: 3, released: 1, moved: 0 }, admins: 2, waiting: 1, constellations: 4, listed: 2, copies: 5, stopped: 1 };
      const h = S.host;
      const cases = [
        ['me', { host: h }, { host: h, role: 'admin', claimable: false, registration: 'open' }, { host: h, role: 'admin', claimable: false, registration: 'open' }],
        ['me', { host: h }, { host: h, role: null, claimable: true }, { host: h, role: null, claimable: true }],
        ['me', { host: h }, { host: 'someone.else', role: null, claimable: true }, 0, 'another host'], ['me', { host: h }, { host: h, role: 'root', claimable: false, registration: 'open' }, 0, 'a role that is none'],
        ['me', { host: h }, { host: h, role: 'owner', claimable: true, registration: 'open' }, 0, 'an owner and still claimable'], ['me', { host: h }, { host: h, role: 'admin', claimable: false }, 0, 'a role with no registration'],
        ['me', { host: h }, { host: h, role: null, claimable: true, registration: 'open' }, 0, 'registration shown to one who runs nothing'], ['me', { host: h }, { host: h, role: null, claimable: 'yes' }, 0, 'claimable as text'],
        ['requests', { host: h }, { registration: 'approval', total: 1, requests: [{ target: D1, name: 'maya', status: 'pending', time: ISO }] }, { host: h, registration: 'approval', total: 1, requests: [{ target: D1, name: 'maya', status: 'pending', time: ISO }] }],
        ['requests', { host: h }, { registration: 'approval', total: 0, requests: [] }, { host: h, registration: 'approval', total: 0, requests: [] }],
        ['requests', { host: h }, { registration: 'maybe', total: 0, requests: [] }, 0, 'a policy that is none'], ['requests', { host: h }, { registration: 'open', total: 0, requests: 'x' }, 0, 'requests that are not a list'],
        ['requests', { host: h }, { registration: 'open', total: 0, requests: R(1) }, 0, 'a total smaller than the list'], ['requests', { host: h }, { registration: 'open', total: -1, requests: [] }, 0, 'a negative total'],
        ['requests', { host: h }, { registration: 'open', total: 1.5, requests: [] }, 0, 'a fractional total'], ['requests', { host: h }, { registration: 'open', total: 1, requests: [{ target: 'x', name: 'maya', status: 'pending', time: ISO }] }, 0, 'a request from nobody'],
        ['requests', { host: h }, { registration: 'open', total: 1, requests: [{ target: D1, name: 'Admin', status: 'pending', time: ISO }] }, 0, 'a name that could not be one'], ['requests', { host: h }, { registration: 'open', total: 1, requests: [{ target: D1, name: 'maya', status: 'weird', time: ISO }] }, 0, 'a state that is none'],
        ['requests', { host: h }, { registration: 'open', total: 1, requests: [{ target: D1, name: 'maya', status: 'pending', time: 'yesterday' }] }, 0, 'a date that is none'], ['requests', { host: h }, { registration: 'open', total: 201, requests: R(201) }, 0, 'more than two hundred'],
        ['names', { host: h }, { entries: E(2), next: null }, { host: h, entries: E(2), next: null }],
        ['names', { host: h, limit: 2 }, { entries: E(2), next: 'n001' }, { host: h, entries: E(2), next: 'n001' }],
        ['names', { host: h, limit: 1 }, { entries: E(2), next: null }, 0, 'more than the page asked for'], ['names', { host: h }, { entries: [E(2)[1], E(2)[0]], next: null }, 0, 'names out of order'],
        ['names', { host: h, after: 'n005' }, { entries: E(2), next: null }, 0, 'names not after the place asked for'], ['names', { host: h }, { entries: E(2), next: 'n000' }, 0, 'a next place that is not the last name'],
        ['names', { host: h }, { entries: [], next: 'n000' }, 0, 'a next place with no names'], ['names', { host: h }, { entries: [{ name: 'n001', target: D1, status: 'weird', time: ISO }], next: null }, 0, 'a name state that is none'],
        ['names', { host: h }, { entries: [{ name: 'n001', status: 'active', time: ISO }], next: null }, 0, 'a name with no identity'], ['names', { host: h }, { entries: 'x', next: null }, 0, 'entries that are not a list'],
        ['admins', { host: h }, { admins: AD([D1, 'owner'], [D2, 'admin']) }, { host: h, admins: AD([D1, 'owner'], [D2, 'admin']) }],
        ['admins', { host: h }, { admins: [] }, 0, 'nobody running it'], ['admins', { host: h }, { admins: AD([D1, 'admin'], [D2, 'admin']) }, 0, 'no owner'], ['admins', { host: h }, { admins: AD([D1, 'owner'], [D2, 'owner']) }, 0, 'two owners'],
        ['admins', { host: h }, { admins: AD([D1, 'owner'], [D1, 'admin']) }, 0, 'the same identity twice'], ['admins', { host: h }, { admins: AD([D1, 'owner'], [D2, 'boss']) }, 0, 'a role that is none'],
        ['admins', { host: h }, { admins: AD([D1, 'owner']).concat(Array.from({ length: 20 }, () => ({ target: D2, role: 'admin', added: ISO }))) }, 0, 'more than twenty'],
        ['policy', { host: h, policy: 'closed' }, { registration: 'closed' }, { host: h, registration: 'closed' }], ['policy', { host: h, policy: 'closed' }, { registration: 'open' }, 0, 'another policy than the one asked'],
        ['claim', { host: h, code: CODE }, { role: 'owner' }, { host: h, role: 'owner' }], ['claim', { host: h, code: CODE }, { role: 'admin' }, 0, 'a role other than owner'],
        ['decide', { host: h, target: D1, name: 'maya', accept: true }, { target: D1, name: 'maya', status: 'approved' }, { host: h, target: D1, name: 'maya', status: 'approved' }],
        ['decide', { host: h, target: D1, name: 'maya', accept: true }, { target: D1, name: 'maya', status: 'declined' }, 0, 'the other decision'], ['decide', { host: h, target: D1, name: 'maya', accept: true }, { target: D2, name: 'maya', status: 'approved' }, 0, 'another person'],
        ['decide', { host: h, target: D1, name: 'maya', accept: false }, { target: D1, name: 'maya', status: 'approved' }, 0, 'the other decision (turned down asked)'],
        ['add', { host: h, target: D2 }, { target: D2, role: 'admin' }, { host: h, target: D2, role: 'admin' }], ['add', { host: h, target: D2 }, { target: D3, role: 'admin' }, 0, 'another identity than the one asked'],
        ['add', { host: h, name: 'dave' }, { target: D2, role: 'admin' }, { host: h, target: D2, role: 'admin' }], ['add', { host: h, name: 'dave' }, { target: 'x', role: 'admin' }, 0, 'a target that is no identity'],
        ['add', { host: h, target: D2 }, { target: D2, role: null }, 0, 'no role'], ['remove', { host: h, target: D2 }, { target: D2, role: null }, { host: h, target: D2, role: null }],
        ['remove', { host: h, target: D2 }, { target: D2, role: 'admin' }, 0, 'a role still held'], ['remove', { host: h, target: D2 }, { target: D1, role: null }, 0, 'another identity than the one asked']];
      cases.push(
        ['constellations', { host: h }, { entries: CX(2), next: null, total: 2 }, { host: h, entries: CX(2), next: null, total: 2 }],
        ['constellations', { host: h, limit: 2 }, { entries: CX(2), next: 'club001', total: 5 }, { host: h, entries: CX(2), next: 'club001', total: 5 }],
        ['constellations', { host: h }, { entries: CX(1, { sealed: true, history: true, join: 'invite', listed: true }), next: null, total: 1 }, { host: h, entries: CX(1, { sealed: true, history: true, join: 'invite', listed: true }), next: null, total: 1 }],
        ['constellations', { host: h, limit: 1 }, { entries: CX(2), next: null, total: 2 }, 0, 'more than the page asked for'], ['constellations', { host: h }, { entries: CX(2).reverse(), next: null, total: 2 }, 0, 'constellations out of order'],
        ['constellations', { host: h, after: 'club005' }, { entries: CX(2), next: null, total: 9 }, 0, 'constellations not after the place asked for'], ['constellations', { host: h }, { entries: CX(2), next: 'club000', total: 5 }, 0, 'a next place that is not the last name'],
        ['constellations', { host: h }, { entries: [], next: 'club000', total: 5 }, 0, 'a next place with no constellations'], ['constellations', { host: h }, { entries: CX(2), next: 'club001', total: 2 }, 0, 'a next place with nothing left'],
        ['constellations', { host: h }, { entries: CX(2), next: null, total: 1 }, 0, 'a total smaller than the list'], ['constellations', { host: h }, { entries: CX(1, { join: 'closed' }), next: null, total: 1 }, 0, 'a way to join that is none'],
        ['constellations', { host: h }, { entries: CX(1, { sealed: 'yes' }), next: null, total: 1 }, 0, 'private as text'], ['constellations', { host: h }, { entries: CX(1, { listed: 'yes' }), next: null, total: 1 }, 0, 'listed as text'], ['constellations', { host: h }, { entries: CX(1, { history: 1 }), next: null, total: 1 }, 0, 'the past shared as a number'],
        ['constellations', { host: h }, { entries: CX(1, { listed: true, delisted: true }), next: null, total: 1 }, 0, 'one that is both listed and taken off'], ['constellations', { host: h }, { entries: CX(1, { delisted: undefined }), next: null, total: 1 }, 0, 'no word on whether it was taken off'],
        ['constellations', { host: h }, { entries: CX(1, { members: -1 }), next: null, total: 1 }, 0, 'a negative number of people'], ['constellations', { host: h }, { entries: CX(1, { members: 1.5 }), next: null, total: 1 }, 0, 'a fractional number of people'],
        ['constellations', { host: h }, { entries: CX(1, { name: 'Admin' }), next: null, total: 1 }, 0, 'a name that could not be one'], ['constellations', { host: h }, { entries: 'x', next: null, total: 0 }, 0, 'entries that are not a list'],
        ['status', { host: h }, ST, { host: h, registration: 'open', names: { active: 3, released: 1, moved: 0 }, admins: 2, waiting: 1, constellations: 4, listed: 2, copies: 5, stopped: 1 }],
        ['status', { host: h }, Object.assign({}, ST, { registration: 'whenever' }), 0, 'a policy that is none'], ['status', { host: h }, Object.assign({}, ST, { names: undefined }), 0, 'no counts of names'],
        ['status', { host: h }, Object.assign({}, ST, { names: { active: -1, released: 0, moved: 0 } }), 0, 'a negative count of names'], ['status', { host: h }, Object.assign({}, ST, { names: { active: 1, released: 0, moved: 'none' } }), 0, 'a count of names that is text'],
        ['status', { host: h }, Object.assign({}, ST, { listed: 5 }), 0, 'more listed than there are'], ['status', { host: h }, Object.assign({}, ST, { admins: 0 }), 0, 'nobody running the host'],
        ['status', { host: h }, Object.assign({}, ST, { admins: 21 }), 0, 'more than twenty running it'], ['status', { host: h }, Object.assign({}, ST, { waiting: 1.5 }), 0, 'a fractional count waiting'],
        ['status', { host: h }, Object.assign({}, ST, { copies: undefined }), 0, 'no count of copies'],
        ['unlist', { host: h, name: 'club000' }, { name: 'club000', listed: false, delisted: true }, { host: h, name: 'club000', listed: false, delisted: true }], ['unlist', { host: h, name: 'club000' }, { name: 'club001', listed: false, delisted: true }, 0, 'another constellation than the one asked'],
        ['unlist', { host: h, name: 'club000' }, { name: 'club000', listed: true, delisted: true }, 0, 'still listed'], ['unlist', { host: h, name: 'club000' }, { name: 'club000', listed: false, delisted: false }, 0, 'not kept off the list'],
        ['relist', { host: h, name: 'club000' }, { name: 'club000', delisted: false }, { host: h, name: 'club000', delisted: false }], ['relist', { host: h, name: 'club000' }, { name: 'club001', delisted: false }, 0, 'another constellation than the one asked'],
        ['relist', { host: h, name: 'club000' }, { name: 'club000', delisted: true }, 0, 'still kept off the list'],
        ['copies', { host: h }, { entries: CP('a.example', ['one']), stopped: CP('b.example', ['two'], true), stoppedCount: 1, total: 1, next: null }, { host: h, entries: CP('a.example', ['one']), stopped: CP('b.example', ['two'], true), stoppedCount: 1, total: 1, next: null }],
        ['copies', { host: h, limit: 1 }, { entries: CP('a.example', ['one']), stopped: [], stoppedCount: 0, total: 3, next: 'a.example/one' }, { host: h, entries: CP('a.example', ['one']), stopped: [], stoppedCount: 0, total: 3, next: 'a.example/one' }],
        ['copies', { host: h, after: 'a.example/one', limit: 1 }, { entries: CP('b.example', ['two']), stopped: [], stoppedCount: 1, total: 3, next: null }, { host: h, entries: CP('b.example', ['two']), stopped: [], stoppedCount: 1, total: 3, next: null }],
        ['copies', { host: h, after: 'a.example/one' }, { entries: CP('a.example', ['two']), stopped: [], stoppedCount: 0, total: 2, next: null }, { host: h, entries: [{ host: 'a.example', name: 'two', seq: 1, members: 2, stopped: false }], stopped: [], stoppedCount: 0, total: 2, next: null }],
        ['copies', { host: h, after: 'a.example/two' }, { entries: [{ host: 'a.example', name: 'one', seq: 1, members: 2, stopped: false }], stopped: [], stoppedCount: 0, total: 2, next: null }, 0, 'an earlier copy of the same host than the place asked for'],
        ['copies', { host: h }, { entries: CP('localhost:9001', ['one']), stopped: [], stoppedCount: 0, total: 1, next: null }, { host: h, entries: CP('localhost:9001', ['one']), stopped: [], stoppedCount: 0, total: 1, next: null }],
        ['copies', { host: h, after: 'a.example/one' }, { entries: [], stopped: CP('b.example', ['two'], true), stoppedCount: 1, total: 1, next: null }, 0, 'stopped copies on a later page'],
        ['copies', { host: h }, { entries: [], stopped: [], stoppedCount: 1, total: 1, next: null }, 0, 'fewer stopped copies than it says'], ['copies', { host: h }, { entries: [], stopped: CP('b.example', ['two', 'three'], true), stoppedCount: 1, total: 1, next: null }, 0, 'more stopped copies than it says'],
        ['copies', { host: h }, { entries: [], stopped: Array.from({ length: 101 }, (_, i) => ({ host: 'b.example', name: 'copy' + String(i).padStart(3, '0'), seq: 1, members: 1, stopped: true })), stoppedCount: 101, total: 101, next: null }, 0, 'more than a hundred stopped copies on a page'],
        ['copies', { host: h }, { entries: [Object.assign(CP('a.example', ['one'])[0], { stopped: true })], stopped: [], stoppedCount: 0, total: 1, next: null }, 0, 'a stopped copy among the others'],
        ['copies', { host: h }, { entries: [], stopped: CP('b.example', ['two']), stoppedCount: 1, total: 1, next: null }, 0, 'a copy that is not stopped among the stopped'],
        ['copies', { host: h }, { entries: CP('a.example', ['one']), stopped: CP('a.example', ['one'], true), stoppedCount: 1, total: 1, next: null }, 0, 'the same copy twice'],
        ['copies', { host: h }, { entries: CP('A.example', ['one']), stopped: [], stoppedCount: 0, total: 1, next: null }, 0, 'a host with capitals'], ['copies', { host: h }, { entries: CP('a.example', ['Admin']), stopped: [], stoppedCount: 0, total: 1, next: null }, 0, 'a name that could not be one'],
        ['copies', { host: h }, { entries: [{ host: 'a.example', name: 'one', seq: -1, members: 1, stopped: false }], stopped: [], stoppedCount: 0, total: 1, next: null }, 0, 'a negative place read to'], ['copies', { host: h }, { entries: [{ host: 'a.example', name: 'one', seq: 1, members: 1.5, stopped: false }], stopped: [], stoppedCount: 0, total: 1, next: null }, 0, 'a fractional number of people'],
        ['copies', { host: h }, { entries: CP('a.example', ['two', 'one']), stopped: [], stoppedCount: 0, total: 2, next: null }, 0, 'copies out of order'], ['copies', { host: h, after: 'b.example/two' }, { entries: CP('a.example', ['one']), stopped: [], stoppedCount: 0, total: 2, next: null }, 0, 'copies not after the place asked for'],
        ['copies', { host: h }, { entries: CP('a.example', ['one', 'two']), stopped: [], stoppedCount: 0, total: 2, next: 'a.example/one' }, 0, 'a next place that is not the last copy'], ['copies', { host: h }, { entries: [], stopped: [], stoppedCount: 0, total: 2, next: 'a.example/one' }, 0, 'a next place with no copies'],
        ['copies', { host: h, limit: 1 }, { entries: CP('a.example', ['one', 'two']), stopped: [], stoppedCount: 0, total: 2, next: null }, 0, 'more than the page asked for'], ['copies', { host: h }, { entries: CP('a.example', ['one', 'two']), stopped: [], stoppedCount: 0, total: 1, next: null }, 0, 'a total smaller than the list'],
        ['copies', { host: h }, { entries: 'x', stopped: [], stoppedCount: 0, total: 0, next: null }, 0, 'entries that are not a list'], ['copies', { host: h }, { entries: [], stopped: 'x', stoppedCount: 0, total: 0, next: null }, 0, 'stopped copies that are not a list'],
        ['copies', { host: h }, { entries: [], stopped: [], stoppedCount: 0.5, total: 0, next: null }, 0, 'a fractional count of stopped copies'],
        ['copies', { host: h }, { entries: [], stopped: [], stoppedCount: 0, total: 'many', next: null }, 0, 'a total that is text'],
        ['copies', { host: h, after: 'a.example/one' }, { entries: [], stopped: [], stoppedCount: 'many', total: 0, next: null }, 0, 'a count of stopped copies that is text, on a later page'],
        ['status', { host: h }, Object.assign({}, ST, { names: { active: 1, released: 1.5, moved: 0 } }), 0, 'a fractional count of names left']);
      const writes = { policy: 1, claim: 1, decide: 1, add: 1, remove: 1, unlist: 1, relist: 1 };
      let n = 0, lastWrite = 0;
      for (const [k, args, body, expect, why] of cases) {
        const op = 'host.admin.' + k, wrote = !!writes[k];
        S.admin = A(body);
        if (wrote) await sleep(3);
        const f0 = S.seen.length;
        const x = wrote ? await asked(op, args, true) : await silent(op, args);
        n++;
        if (expect) check('the stand-in\'s good answer to ' + k + ' (' + JSON.stringify(body).slice(0, 60) + ') is read and rebuilt exactly', x.ok && eq(x.r, expect), x);
        else check('the stand-in\'s answer to ' + k + ' with ' + why + ' is refused in words' + (wrote ? ', and says the host may have done it all the same' : ''), !x.ok && /did not answer as a keo host does/.test(x.e) && (wrote ? /may have done it all the same/.test(x.e) : !/all the same/.test(x.e)) && x.r === undefined, x);
        if (wrote) lastWrite = n;
        void f0;
      }
      note('stand-in cases run: ' + n + ' (' + cases.filter((c) => c[3]).length + ' good, ' + cases.filter((c) => !c[3]).length + ' wrong)');
      const adminPosts = S.seen.filter((x) => x.url === '/admin');
      check('everything sent to the stand-in was a GET of /registration or the host key, or a POST to /admin or /handles; no cookie and no authorization header on any', S.seen.every((x) => (x.method === 'GET' && (x.url === '/registration' || x.url === '/.well-known/keo/host.json')) || (x.method === 'POST' && (x.url === '/admin' || x.url === '/handles'))) && S.seen.every((x) => !x.cookie && !x.auth), S.seen.filter((x) => !(x.method === 'GET' || x.url === '/admin' || x.url === '/handles')).slice(0, 3));
      void adminPosts; void lastWrite;
      // a host whose key changed: nothing is sent to it
      S.useOther = true; S.admin = A({ host: h, role: null, claimable: true }); await sleep(3);
      const f1 = S.seen.length;
      const kc = await silent('host.admin.me', { host: h });
      check('a host whose key is not the one pinned for it is refused in words before anything is sent to /admin', !kc.ok && /not the one pinned/.test(kc.e) && S.seen.slice(f1).every((x) => x.url !== '/admin'), [kc, S.seen.slice(f1)]);
      S.useOther = false;
    }

    // ---- move: a new host that only waits changes nothing on the old one ------------------------------------------------------------------------------
    phase = 'O';
    {
      {
        S.reg = () => ({ status: 200, body: { ok: true, host: S.host, registration: 'closed' } });
        const s0 = await signCount(), f0 = S.seen.length, posts0 = pagePosts.length;
        const c = await silent('host.move', { address: ADDR, name: 'mover', host: S.host });
        check('moving a name to a CLOSED host is refused in words before any question, passkey or request to claim, and the old webID is untouched', !c.ok && c.e === S.host + ' is not taking new names at the moment. Please try again another time.' && !c.asked && (await signCount()) === s0 && pagePosts.length === posts0 && S.seen.slice(f0).every((x) => x.method === 'GET'), [c, S.seen.slice(f0).map((x) => x.method + ' ' + x.url)]);
      }
      S.claim = 'pending'; S.reg = () => ({ status: 200, body: { ok: true, host: S.host, registration: 'approval' } }); await sleep(5);
      const posts0 = pagePosts.length, nodePosts = H.seen.length;
      const r = await asked('host.move', { address: ADDR, name: 'mover', host: S.host }, true);
      check('moving a name to a host that decides by approval: the question says the request may wait and nothing changes for the old name', /asks the hosts who run it before it gives out a name/.test(r.q.text) && /your request waits and nothing changes for/.test(r.q.text), r.q.text);
      check('...when the new host only waits, the move stops in the agreed words, and says the old webID is as it was', !r.ok && r.n === 'HostPending' && /is waiting\. The hosts who run/.test(r.e) && new RegExp(ADDR.replace(/\./g, '\\.') + ' is as it was\\.$').test(r.e), r);
      check('...the old host was told nothing (no POST to its /handles/move), and the person still holds the old webID', pagePosts.slice(posts0).every((x) => !/\/handles\/move$/.test(x.url)) && H.seen.slice(nodePosts).every((x) => x.url !== '/handles/move') && (await silent('host.records', {})).r.some((x) => x.address === ADDR && x.status === 'active'), pagePosts.slice(posts0).map((x) => x.url));
    }

    // ---- the world is handed nothing but the answers ----------------------------------------------------------------------------------------------------
    phase = 'P';
    {
      // answers to the world from the real host, read again and scanned: no key, certificate, signature or statement, and an identity only as a `target`
      const answers = [(await silent('host.admin.me', { host: H.host })).r, (await silent('host.admin.names', { host: H.host })).r, (await silent('host.admin.admins', { host: H.host })).r, (await silent('host.admin.requests', { host: H.host })).r, (await silent('host.registration', { host: H.host })).r, (await silent('host.known', {})).r,
        (await silent('host.admin.constellations', { host: H.host })).r, (await silent('host.admin.copies', { host: H.host })).r, (await silent('host.admin.status', { host: H.host })).r];
      const text = JSON.stringify(answers);
      check('no answer to the world holds a key, a certificate, a signature, a statement or a log', !/"(bundle|cert|sig|inception|assertion|devicePubKeyJwk|msg|hello|hostKey|key|jwk|secret|events)"/.test(text), text.slice(0, 200));
      const stray = [];
      (function walk(v, k) { if (Array.isArray(v)) v.forEach((x) => walk(x, k)); else if (v && typeof v === 'object') Object.keys(v).forEach((kk) => walk(v[kk], kk)); else if (typeof v === 'string' && /did:keo:/.test(v) && k !== 'target') stray.push(k); })(answers);
      check('...an identity appears only under `target`', stray.length === 0, stray);
      check('the page made no request but to the hosts this test started', pageOutside.length === 0, pageOutside.slice(0, 5));
      check('every POST of the page went to a host\'s /admin or /handles route', pagePosts.length > 0 && pagePosts.every((x) => /\/(admin|handles)(\/release)?$/.test(x.url)), pagePosts.filter((x) => !/\/(admin|handles)$/.test(x.url)).map((x) => x.url).slice(0, 5));
      check('every statement the page sent to /admin has purpose keo-host-admin and names the host it went to', pagePosts.filter((x) => /\/admin$/.test(x.url)).every((x) => { const b = JSON.parse(x.body); return b.msg.hello.purpose === 'keo-host-admin' && x.url === b.msg.hello.aud + '/admin' && b.bundle.cert.aud === b.msg.hello.aud; }));
      await page.evaluate(() => window.keoIdentity.signOut());
      const n1 = H.seen.length;
      const out = {};
      for (const [op, a] of valid) out[op] = await keoCall(frame, op, a);
      check('after signing out every new op is refused again, with no question, and the host is asked nothing', Object.values(out).every((o) => o.ok === false && /Sign in/.test(o.e)) && !(await questionUp()) && H.seen.length === n1, out);
    }
    phase = 'end';
    const noise = errors.filter((e) => !/beforeunload/.test(e));
    check('the page raised no error', noise.length === 0, noise.slice(0, 5));
  } catch (e) {
    console.log('FAIL test aborted in phase ' + phase + ': ' + (e && e.stack || e));
    console.log('errors seen: ' + JSON.stringify(errors.slice(-8)));
    failed++;
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH [' + phase + ']', e); process.exit(2); });
