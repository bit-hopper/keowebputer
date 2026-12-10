// NAMES ON OTHER HOSTS, IN THE SHELL PAGE through the REAL bridge, against REAL keo-server hosts started on loopback ports by this test (the host's own code, from the
// sibling repository). A person whose name is on a host other than the constellation's CARRIES their own signed name record in the bundle of their statements
// (shell/keo-hostclient.js carriedName); a reader keeps it (shell/keo-cxlog.js reader.carried) and checks it under the key of the host that signed it
// (keo-hostclient.js carriedNames); the feed (shell/keo-cxfeed.js) puts `authorName` on the envelope. Four hosts: H1 holds the constellations, H2 and H3 hold names of the
// people, H4 is a host the page has never seen.
//
// What it shows, on the WRITING side (the page is the author): with a name on H2 only, the genesis of a public constellation and of a private one carries ONE record, that of
// H2, which checks under H2's key; the key change of the private one carries none; a post carries it; with a newer name on H3 a post carries that one (the newest), and with a
// name on H1 itself nothing is carried. The size of what is carried is printed (measured, one machine).
// On the READING side (other people made in Node, real claims, real events): a person named only on H2 is shown as name@H2; a person named on H1 and carrying a stale record
// of H2 is shown by H1; a person with no name has no `authorName`; a record that is another identity's, a record of a host that cannot be reached and a record that is not a
// record leave that person unnamed and the feed whole; a host seen for the first time is believed for that record only after the record verifies under the key it
// published and is then PINNED (a later record that only a different key would make valid is refused); at most eight other hosts are tried in one read; the only request any
// of this makes to a host other than H1 is a plain GET of its public key file, with no DID and no constellation named in it; no question, no passkey, no POST; a home host that
// answers 404 to the names route still lets a carried name through; a host that is down leaves its people unnamed and the feed whole; nothing in an answer to the world holds a
// record, a signature or a key.
// Usage: [KEO_HEADLESS=1] node tests/keo-names-carried-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator, TLS, a real network; a record naming a loopback host while the constellation's host is a real one (refused by reading, not run: every host here
// is on loopback); a name given back after it was carried (the record has no expiry: a name is a label, see keo-cxlog.js); anything drawn (the kernel lounge shows `authorName`
// as it shows the names of the constellation's own host, and has its own test).
const fs = require('fs');
const net = require('net');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-names-carried-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const cl = sh('keo-cxlog.js');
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (title, text) => ({ v: 1, kind: 'postcard', title, doc: { type: 'doc', content: [para(text || title)] } });
const deadPort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['keo-cxlog.js', 'keo-hostclient.js', 'keo-cxfeed.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'nc-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => {
    const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    if (own) outside.push(r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|net::ERR_/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    const frame = await waitForGate(page);
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const ask = async (yes) => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- four real hosts ------------------------------------------------------------------------------------------------------------------
    phase = 'C';
    const mk = async (tag) => { const H = await start({ dataDir: path.join(WORK, 'nc-' + tag + '-' + process.pid), dev: true, port: 0 }); toClose.push(H); return { H, host: H.host, origin: 'http://' + H.host, certs: {}, cxOf: {} }; };
    const H1 = await mk('h1'), H2 = await mk('h2'), H3 = await mk('h3'), H4 = await mk('h4');
    const certFor = async (hx, P) => hx.certs[P.did] || (hx.certs[P.did] = await F.cert(P, { aud: hx.origin, now: Date.now() - 5 * 60000 }));
    const claimAt = async (hx, P, name) => {
      const st = await F.statement(P, await certFor(hx, P), { purpose: 'keo-host-claim', aud: hx.origin, name }, { time: Date.now() });
      const res = await fetch(hx.origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host did not give the name ' + name + ': ' + JSON.stringify(j));
      return j.record;      // { attestation, sig, claim }: what the shell keeps and what a person carries
    };
    const sendAt = async (hx, name, P, type, body, record) => {
      const st = await F.statement(P, await certFor(hx, P), { purpose: 'keo-cx-event', aud: hx.origin, cx: type === 'genesis' ? null : hx.cxOf[name], type, body }, { time: Date.now(), bundleExtra: record ? { names: [record] } : undefined });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') hx.cxOf[name] = id;
      const res = await fetch(hx.origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const logOf = async (hx, name) => (await (await fetch(hx.origin + '/c/' + name + '/log?after=0&limit=200')).json());
    // the entries of a constellation with the bundle each was sent with
    const bundlesOf = async (hx, name) => { const l = await logOf(hx, name); return l.entries.map((e) => ({ type: e.msg.hello.type, did: e.msg.hello.did, bundle: l.bundles[e.msg.hello.bundle] })); };
    const pin = async () => ({ status: 'new' });
    const checksOut = (rec, hx, did) => cl.verifyNameRecord(rec, { host: hx.host, origin: hx.origin, hostKey: hx.H.hostKey.publicZ32, did, pin });

    // ---- the page as the AUTHOR ------------------------------------------------------------------------------------------------------------
    phase = 'D';
    let r;
    let claim = keoCall(frame, 'host.claim', { name: 'reader', host: H2.host }); await ask(true); r = await claim;
    check('(setup) the page\'s identity takes the name reader on H2, by the bridge (its own question and passkey)', r.ok, r);
    let p = keoCall(frame, 'cx.create', { name: 'ring', host: H1.host, join: 'open' }); await ask(true); r = await p;
    check('(setup) the page makes a public constellation ring on H1, where it holds no name', r.ok, r);
    let b = await bundlesOf(H1, 'ring');
    check('the genesis carries exactly ONE name record', b.length === 1 && b[0].type === 'genesis' && Array.isArray(b[0].bundle.names) && b[0].bundle.names.length === 1, b.map((x) => [x.type, x.bundle && x.bundle.names && x.bundle.names.length]));
    const carried1 = b[0] && b[0].bundle.names && b[0].bundle.names[0];
    check('...it is the page\'s own record on H2 (name reader, this identity), and it is the whole record the host gave: attestation, signature and the claim', !!carried1 && carried1.attestation.name === 'reader' && carried1.attestation.host === H2.host && carried1.attestation.did === DID && typeof carried1.sig === 'string' && !!carried1.claim && !!carried1.claim.msg && !!carried1.claim.bundle, carried1 && carried1.attestation);
    const v1 = carried1 && await checksOut(carried1, H2, DID);
    check('...and anybody can check it with no request: it verifies under H2\'s key as reader@H2 (Node, keo-cxlog.js verifyNameRecord)', !!v1 && v1.ok === true && v1.address === 'reader@' + H2.host, v1);
    note('MEASURED (one machine, one run): the carried record is ' + (carried1 ? JSON.stringify(carried1).length : 'absent') + ' bytes of JSON; the genesis\'s whole bundle is ' + JSON.stringify(b[0].bundle).length + ' bytes (the host\'s request limit is 524,288; the reader\'s cap per record is ' + cl.MAX_CARRIED_BYTES + ')');

    p = keoCall(frame, 'cx.create', { name: 'vault', host: H1.host, join: 'open', sealed: true }); await ask(true); r = await p;
    check('(setup) the page makes a private constellation vault on H1', r.ok && r.r.sealed === true, r);
    b = await bundlesOf(H1, 'vault');
    check('a private constellation\'s genesis carries the record, and its first KEY CHANGE carries none (its request is full of copies)', b.length === 2 && b[0].type === 'genesis' && b[0].bundle.names && b[0].bundle.names.length === 1 && b[1].type === 'epoch' && b[1].bundle.names === undefined, b.map((x) => [x.type, x.bundle && x.bundle.names && x.bundle.names.length]));

    p = keoCall(frame, 'cx.post', { address: H1.host + '/c/ring', card: card('From the page, first') }); await ask(true); r = await p;
    check('(setup) the page posts a card to ring', r.ok, r);
    b = await bundlesOf(H1, 'ring');
    check('a post carries the record too (the same one: it is the only name the page holds)', b.length === 2 && b[1].type === 'post' && eq(b[1].bundle.names, [carried1]), b.map((x) => [x.type, x.bundle && x.bundle.names && x.bundle.names.length]));

    await sleep(1300);       // so that the next name is newer by the host's own clock, which counts seconds
    claim = keoCall(frame, 'host.claim', { name: 'newer', host: H3.host }); await ask(true); r = await claim;
    check('(setup) the page takes a second name, newer, on H3', r.ok, r);
    p = keoCall(frame, 'cx.post', { address: H1.host + '/c/ring', card: card('From the page, second') }); await ask(true); r = await p;
    b = await bundlesOf(H1, 'ring');
    const last = b[b.length - 1], carried3 = last && last.bundle.names && last.bundle.names[0];
    check('holding names on two other hosts, a post carries ONE record: the newest (newer on H3), not both', r.ok && b.length === 3 && Array.isArray(last.bundle.names) && last.bundle.names.length === 1 && carried3.attestation.name === 'newer' && carried3.attestation.host === H3.host, last && last.bundle.names && last.bundle.names.map((x) => x.attestation));
    const v3 = carried3 && await checksOut(carried3, H3, DID);
    check('...and that one verifies under H3\'s key', !!v3 && v3.ok === true && v3.address === 'newer@' + H3.host, v3);

    claim = keoCall(frame, 'host.claim', { name: 'readerone', host: H1.host }); await ask(true); r = await claim;
    check('(setup) the page takes a name on H1 itself, readerone', r.ok, r);
    p = keoCall(frame, 'cx.post', { address: H1.host + '/c/ring', card: card('From the page, third') }); await ask(true); r = await p;
    b = await bundlesOf(H1, 'ring');
    check('with a name on the constellation\'s own host nothing is carried: that host gives the name itself', r.ok && b.length === 4 && b[3].bundle.names === undefined, b.map((x) => [x.type, x.bundle && x.bundle.names && x.bundle.names.length]));

    // ---- other people, made in Node ------------------------------------------------------------------------------------------------------------
    phase = 'E';
    const people = {};
    for (const n of ['E', 'X', 'Y', 'Z', 'U', 'W', 'V']) people[n] = await F.makePerson('inception');
    const { E, X, Y, Z, U, W, V } = people;
    const recE = await claimAt(H2, E, 'emma'), recXold = await claimAt(H2, X, 'xander'), recV = await claimAt(H4, V, 'victor');
    await claimAt(H1, X, 'xavier');
    const dead = await deadPort();
    const ghost = (P, h) => ({ attestation: { v: 2, type: 'handle', host: h, name: 'ghost', did: P.did, claim: 'x'.repeat(43), seq: 1, status: 'active', time: new Date().toISOString() }, sig: 'x'.repeat(86), claim: { msg: { hello: {} }, bundle: {} } });
    // a public constellation made in Node, everybody joins it and posts one card each; `rec` is what each carries
    const hall = async (name, who) => {
      await sendAt(H1, name, E, 'genesis', { name, host: H1.host, policy: { join: 'open' } }, undefined);
      for (const [P, rec, title] of who) {
        if (P !== E) await sendAt(H1, name, P, 'member-join', {}, rec);
        await sendAt(H1, name, P, 'post', { kind: 'card', card: card(title) }, rec);
      }
    };
    const titles = (x) => Object.fromEntries((x.ok ? x.r.postcards : []).map((c) => [c.envelope.state.title, c.envelope.authorName]));
    const feed = async (name) => keoCall(frame, 'cx.feed', { address: H1.host + '/c/' + name });
    const reqsFor = (since) => outside.slice(since);
    const otherHostReqs = (since) => reqsFor(since).filter((x) => x.indexOf(H1.origin) < 0);

    await hall('plaza', [[E, recE, 'by E'], [X, recXold, 'by X'], [Y, undefined, 'by Y'], [Z, recE, 'by Z'], [U, ghost(U, '127.0.0.1:' + dead), 'by U'], [W, undefined, 'by W']]);
    // W carries something that is not a record at all: a statement with a bundle holding a list of text
    await sendAt(H1, 'plaza', W, 'post', { kind: 'card', card: card('by W again') }, 'emma@elsewhere');
    let n0 = outside.length, c0 = await signCount();
    let f = await feed('plaza'); let t = titles(f);
    check('the feed of a constellation answers with every card, whatever the names did', f.ok && f.r.postcards.length === 7, f.ok ? f.r.postcards.length : f);
    check('a person named only on H2 is shown as emma@H2 (their own record, checked under H2\'s key)', t['by E'] === 'emma@' + H2.host, t);
    check('a person named on H1 who carries a stale record of H2 is shown by H1 (the constellation\'s host wins): xavier@H1, not xander@H2', t['by X'] === 'xavier@' + H1.host, t);
    check('a person with no name has no authorName (nothing made up)', 'by Y' in t && t['by Y'] === undefined);
    check('a record that is another identity\'s (Z carries E\'s) names nobody', 'by Z' in t && t['by Z'] === undefined, t);
    check('a record of a host that cannot be reached names nobody and does not stop the feed', 'by U' in t && t['by U'] === undefined, t);
    check('something that is not a record (text in the list) names nobody', 'by W again' in t && t['by W again'] === undefined, t);
    const others = otherHostReqs(n0);
    check('the ONLY requests the reading made to a host other than H1: a plain GET of the key file of H2 and of the unreachable one, with no DID and no constellation in them', others.length > 0 && others.every((x) => /^GET http:\/\/[^\/]+\/\.well-known\/keo\/host\.json$/.test(x)) && others.some((x) => x.indexOf(H2.origin) >= 0) && !others.some((x) => x.indexOf(DID) >= 0 || /plaza|did:keo/.test(x)), others);
    check('...H3 and H4 were not asked about at all (nobody carried a record of theirs), and nothing was POSTed', !others.some((x) => x.indexOf(H3.origin) >= 0 || x.indexOf(H4.origin) >= 0) && !reqsFor(n0).some((x) => /^POST /.test(x)), reqsFor(n0).filter((x) => /^POST /.test(x)));
    check('...no question was put and no passkey asked', !(await questionUp()) && (await signCount()) === c0);
    check('nothing in the answer holds a record, a signature, a claim or a key', !/attestation|"sig"|"claim"|"bundle"/.test(JSON.stringify(f.r || f)) && !JSON.stringify(f.r || f).includes(recE.sig), null);
    n0 = outside.length;
    f = await feed('plaza');
    check('the same feed asked again at once: the names are remembered, no other host is asked again', f.ok && titles(f)['by E'] === 'emma@' + H2.host && otherHostReqs(n0).length === 0, otherHostReqs(n0));

    // ---- a host seen for the first time is believed for that record only after the record verifies, and is then PINNED --------------------------------
    phase = 'F';
    await hall('plaza2', [[E, undefined, 'by E'], [V, recV, 'by V']]);
    n0 = outside.length;
    f = await feed('plaza2'); t = titles(f);
    check('a host the page has never seen (H4): its person is shown as victor@H4, after its key file was fetched and the record checked under it', f.ok && t['by V'] === 'victor@' + H4.host && otherHostReqs(n0).some((x) => x.indexOf(H4.origin) >= 0), [t, otherHostReqs(n0)]);
    // H4 now publishes ANOTHER key, and V carries the same record signed again with it: valid under the new key, so only the PIN can tell
    const fake = await F.newHostKey();
    const real = await (await fetch(H4.origin + '/.well-known/keo/host.json')).json();
    const body = { v: real.v, host: real.host, key: fake.publicZ32, created: real.created, handleDomain: real.handleDomain };
    const fakeRec = Object.assign({}, body, { sig: await F.hostSign(fake.privateKey, 'host-record', body) });
    let swapped = false;
    await ctx.route((u) => swapped && u.href === H4.origin + '/.well-known/keo/host.json', (rt) => rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(fakeRec) }));
    const resigned = Object.assign({}, recV, { sig: await F.hostSign(fake.privateKey, 'handle', recV.attestation) });
    const vv = await cl.verifyNameRecord(resigned, { host: H4.host, origin: H4.origin, hostKey: fake.publicZ32, did: V.did, pin });
    check('(setup) the re-signed record is valid under the new key, so the old key\'s pin is the only thing that can refuse it', vv.ok === true, vv);
    swapped = true;
    await hall('plaza3', [[E, undefined, 'by E'], [V, resigned, 'by V']]);
    f = await feed('plaza3'); t = titles(f);
    check('the host now answers with another key: the pinned key is not that one, so the record is refused and that person is shown without a name (the feed is whole)', f.ok && f.r.postcards.length === 2 && 'by V' in t && t['by V'] === undefined, t);

    // ---- how many hosts one read will try ------------------------------------------------------------------------------------------------------------
    phase = 'G';
    const crowd = []; for (let i = 0; i < 11; i++) crowd.push([await F.makePerson('none'), await deadPort()]);
    await hall('plaza4', [[E, undefined, 'by E']].concat(crowd.map(([P, port], i) => [P, ghost(P, '127.0.0.1:' + port), 'by C' + i])));
    n0 = outside.length;
    f = await feed('plaza4');
    const tried = new Set(otherHostReqs(n0).map((x) => (/http:\/\/([^\/]+)\//.exec(x) || [])[1]).filter(Boolean));
    check('eleven people each carrying a record of a different host: the feed is whole (12 cards) and at most EIGHT other hosts were tried', f.ok && f.r.postcards.length === 12 && tried.size === 8, [f.ok && f.r.postcards.length, tried.size]);

    // ---- a home host with no names route, and a host that is down -----------------------------------------------------------------------------------
    phase = 'H';
    await ctx.route((u) => /\/c\/plaza5\/names$/.test(u.pathname), (rt) => rt.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'No such page.' }) }));
    await hall('plaza5', [[E, recE, 'by E'], [X, undefined, 'by X'], [Y, undefined, 'by Y']]);
    f = await feed('plaza5'); t = titles(f);
    check('a host with no names route (404, as an older host): a carried name still comes through, the others are shown as before, and it is not an error', f.ok && f.r.postcards.length === 3 && t['by E'] === 'emma@' + H2.host && t['by X'] === undefined && t['by Y'] === undefined, t);
    await H2.H.close(); toClose.splice(toClose.indexOf(H2.H), 1);
    await hall('plaza6', [[E, recE, 'by E'], [X, undefined, 'by X']]);
    f = await feed('plaza6'); t = titles(f);
    check('with H2 DOWN: the person named only there is shown without a name, the one named on H1 keeps theirs, the feed is whole', f.ok && f.r.postcards.length === 2 && t['by E'] === undefined && t['by X'] === 'xavier@' + H1.host, t);

    phase = 'Z';
    check('the page raised no error of its own while all this ran', errors.filter((e) => !/youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e)).length === 0, errors);
  } finally {
    for (const H of toClose) { try { await H.close(); } catch (e) { /* closed */ } }
    await ctx.close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('FAIL the test stopped on an error: ' + (e && e.stack)); process.exitCode = 1; });
