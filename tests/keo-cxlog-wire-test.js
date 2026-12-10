// Reading a constellation from its home host IN THE SHELL PAGE (shell/keo-hostclient.js readConstellation over shell/keo-cxlog.js and keo-cxstate.js, loaded by
// start.html and shipped by extension/build.js), against a REAL keo-server host started on a loopback port by this test (the host's own code, lib/server.js,
// from the sibling repository). The checking itself has its own no-browser test (keo-cxlog-test.js, 177 checks, a scripted host) and the host's own reader is
// run over the same entries in keo-server's tests/cxlog-agreement.test.js; this one is about what only a page and a real host show: the files are in the
// package and loaded in order, nobody signed in is refused, a real host's entries (made here, in Node, from real identity logs and posted over HTTP) are
// read by the page to the same answer as a second reader run in Node over the same host, with the host's own summary, no passkey prompt and nothing but plain
// GETs sent, a private constellation's key changes read with their reasons and people, a key change not made for this person refused in words, a name the host
// does not hold, a host that comes back under another key refused with nothing asked of it, and nothing of this reachable from the world.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxlog-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// NOT shown: a real authenticator (a virtual one never shows prompt-timing or focus problems), a real network or TLS (http on 127.0.0.1 only), a host under another
// name than localhost:<port>, a mirror, a log of more than a few entries, a copy opened for the person who is signed in (the signed-in person is not a member of
// these constellations), anything a person can see (nothing is drawn).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxlog-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cs = sh('keo-cxstate.js'), cl = sh('keo-cxlog.js');
const F = require('./cxlog-fixtures.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 800) : '')); }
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
// a call inside the shell page that never throws into the test: { ok, r } or { ok: false, e, notFound, notSealed, keyChanged, at }
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), notFound: !!(e && e.notFound), notSealed: !!(e && e.notSealed), keyChanged: !!(e && e.keyChanged), at: e && e.at }; }
}, [fn.toString(), arg]);
const nodeGet = async (url) => { const r = await fetch(url); let b = null; try { b = await r.json(); } catch (e) { b = null; } return { status: r.status, ok: r.ok, body: b }; };

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  // ---- the package ---------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxstate.js', 'keo-cxlog.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads the reducer after the group key library and the reader after the reducer, both before the host client', at('keo-epoch.js') > 0 && at('keo-cxstate.js') > at('keo-epoch.js') && at('keo-cxlog.js') > at('keo-cxstate.js') && at('keo-hostclient.js') > at('keo-cxlog.js'));
  const shellJs = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
  check('no bridge op in the shell names the reader (the world is never handed a constellation or a copy by it)', !/readConstellation|keoCxLog|keoCxState/.test(shellJs));

  // ---- a real host, and what is put in it from Node -------------------------------------------------------------------------------
  phase = 'B';
  let H = await start({ dataDir: path.join(WORK, 'cx-host-' + process.pid + '-a'), dev: true, port: 0 });
  const toClose = [H];
  const origin = 'http://' + H.host;
  const people = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'event'], ['B', 'two'], ['C', 'inception'], ['N', 'none']]) people[n] = await F.makePerson(k);
  const { O, A, B, C, N } = people;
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
  // a plain constellation: O starts it (open), A joins, O adds N, A posts, O posts
  await post('garden', O, 'genesis', { name: 'garden', host: H.host, policy: { join: 'open' } });
  await post('garden', A, 'member-join', {}); await post('garden', O, 'member-add', { did: N.did });
  await post('garden', A, 'post', { kind: 'text', text: 'hello' }); await post('garden', O, 'post', { kind: 'text', text: 'welcome' });
  // a private one: O starts it, adds A and B, a key for all three, C comes and a step on for C, B leaves and a fresh key for the rest, a sealed post
  const enc = new TextEncoder();
  const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(people).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
  await post('vault', O, 'genesis', { name: 'vault', host: H.host, policy: { join: 'invite', sealed: true } });
  await post('vault', O, 'member-add', { did: A.did }); await post('vault', O, 'member-add', { did: B.did });
  const cx = cxOf.vault;
  const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did, B.did]) });
  const e1 = await post('vault', O, 'epoch', m1.body, m1.copies);
  await post('vault', O, 'member-add', { did: C.did });
  const m2 = await ep.makeEpoch({ space: cx, epoch: 2, prev: e1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([C.did]) });
  const e2 = await post('vault', O, 'epoch', m2.body, m2.copies);
  await post('vault', O, 'member-remove', { did: B.did });
  const m3 = await ep.makeEpoch({ space: cx, epoch: 3, prev: e2, reason: 'remove', history: false, recipients: sealTo([O.did, A.did, C.did]) });
  await post('vault', O, 'epoch', m3.body, m3.copies);
  await post('vault', A, 'post', { kind: 'sealed', sealed: await ep.sealBody(m3.key, { space: cx, epoch: 3, author: A.did }, enc.encode('hello vault')) });
  check('(setup) the real host took 5 entries of a plain constellation and 9 of a private one, from real identity logs, over HTTP', (await nodeGet(origin + '/c/garden')).body.seq === 5 && (await nodeGet(origin + '/c/vault')).body.seq === 9);
  // two ROOMS: one in the plain constellation (settings and a look in the clear, a member who joined and posted), one in the private one (its key made by the
  // library, its look sealed under that key by the library, and chat switched off)
  await post('garden-chat', O, 'genesis', { name: 'garden-chat', host: H.host, policy: { join: 'open' }, parent: 'garden', room: { voice: true, video: true } });
  await post('garden-chat', O, 'room-set', { voice: true, video: true, title: 'Chat', activity: 'Jamming', pinned: true });
  await post('garden-chat', A, 'member-join', {}); await post('garden-chat', A, 'post', { kind: 'text', text: 'hi room' });
  await post('vault-chat', O, 'genesis', { name: 'vault-chat', host: H.host, policy: { join: 'invite', sealed: true }, parent: 'vault' });
  const rcx = cxOf['vault-chat'];
  const rk = await ep.makeEpoch({ space: rcx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did]) });
  await post('vault-chat', O, 'epoch', rk.body, rk.copies);
  const sealedLook = await ep.sealBody(rk.key, { space: rcx, epoch: 1, author: O.did }, enc.encode(JSON.stringify({ v: 1, kind: 'room-look', title: 'Hush', pinned: true })));
  await post('vault-chat', O, 'room-set', { ephemeral: true, sealed: sealedLook });

  // what a second reader, run in Node over the same host with its public key, finds: the answer the page must give
  const readNode = async (name) => { const r = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!r.ok) throw new Error(r.error); return r.reader; };
  const nGarden = await readNode('garden'), nVault = await readNode('vault');
  check('(control) the Node reader takes every entry of both, none disputed', nGarden.seq === 5 && nVault.seq === 9 && nGarden.info().disputed.length === 0 && nVault.info().disputed.length === 0);
  check('(control) and agrees with what the host says of itself (its summary: number and chain head)', eq([nGarden.seq, nGarden.head], [(await nodeGet(origin + '/c/garden')).body.seq, (await nodeGet(origin + '/c/garden')).body.head]) && eq([nVault.seq, nVault.head], [(await nodeGet(origin + '/c/vault')).body.seq, (await nodeGet(origin + '/c/vault')).body.head]));
  check('(control) the private one is read with its reasons: create, add, remove', eq(nVault.reasons(), { 1: 'create', 2: 'add', 3: 'remove' }) && nVault.info().epoch.n === 3 && nVault.canPost() === true);
  const nRoom = await readNode('garden-chat'), nHush = await readNode('vault-chat');
  check('(control) the Node reader takes every entry of both rooms, none disputed, and finds their parents and settings', nRoom.seq === 4 && nHush.seq === 3 && nRoom.info().disputed.length === 0 && nHush.info().disputed.length === 0 && nRoom.info().parent === 'garden' && nHush.info().parent === 'vault' && eq(nRoom.info().room, { voice: true, video: true, look: 2 }) && eq(nHush.info().room, { ephemeral: true, look: 3 }) && nHush.canPost() === false);

  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cx-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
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
    await page.goto(`chrome-extension://${ID}/start.html`);
    const frame = await waitForGate(page);

    phase = 'C';
    check('the reader and the reducer are in the shell page, and the host client has the new call', await page.evaluate(() => typeof window.keoCxLog === 'object' && typeof window.keoCxLog.read === 'function' && typeof window.keoCxState === 'object' && typeof window.keoHostClient.readConstellation === 'function'));
    const world = (e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e);   // the world frame's own errors, not this feature's
    check('the page raised no error while loading them', errors.filter((e) => !world(e)).length === 0, errors.filter((e) => !world(e)));
    let r = await inPage(page, (a) => window.keoHostClient.readConstellation(a), { host: H.host, name: 'garden' });
    check('nobody signed in: refused in words, nothing sent', !r.ok && /Sign in/.test(r.e) && outside.filter((x) => x.indexOf(origin) >= 0).length === 0, [r, outside]);

    phase = 'D';
    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    outside.length = 0;
    const s0 = await signCount();
    const readIn = (name) => inPage(page, async (a) => {
      const x = await window.keoHostClient.readConstellation(a), rd = x.reader;
      return { info: rd.info(), epochs: rd.epochs(), reasons: rd.reasons(), chain: rd.chain(), plan: rd.plan(), canPost: rd.canPost(), seq: rd.seq, head: rd.head, cx: rd.cx, fault: rd.fault };
    }, { host: H.host, name: name });
    const pg = await readIn('garden');
    check('a plain constellation is read by the page: five entries, none disputed', pg.ok && pg.r.seq === 5 && pg.r.info.disputed.length === 0 && pg.r.fault === null, pg);
    check('...and the page\'s answer is the Node reader\'s over the same host, whole (who is in, the policy, the chain, the head)', pg.ok && eq(pg.r.info, nGarden.info()) && eq(pg.r.chain, nGarden.chain()) && pg.r.head === nGarden.head && eq(pg.r.plan, nGarden.plan()) && pg.r.canPost === nGarden.canPost(), pg.ok && [pg.r.info, nGarden.info()]);
    check('...and the people are the ones the host let in: O owner, A member, N member', pg.ok && pg.r.info.members[O.did].role === 'owner' && pg.r.info.members[A.did].role === 'member' && pg.r.info.members[N.did].role === 'member');
    const pv = await readIn('vault');
    check('a private constellation is read by the page: nine entries, none disputed', pv.ok && pv.r.seq === 9 && pv.r.info.disputed.length === 0, pv);
    check('...with the same members, key, chain and head as the Node reader', pv.ok && eq(pv.r.info, nVault.info()) && eq(pv.r.chain, nVault.chain()) && pv.r.head === nVault.head);
    check('...the three key changes with their reasons from the log (create, add, remove) and who each was sealed to, as the Node reader finds them', pv.ok && eq(pv.r.reasons, { 1: 'create', 2: 'add', 3: 'remove' }) && eq(pv.r.epochs, nVault.epochs()) && eq(pv.r.epochs.map((e) => e.sealedTo), [[O.did, A.did, B.did].sort(), [C.did], [O.did, A.did, C.did].sort()]));
    check('...B (taken out) is not in, the key is the third, and posting is allowed', pv.ok && !(B.did in pv.r.info.members) && pv.r.info.epoch.n === 3 && pv.r.canPost === true);
    const prm = await readIn('garden-chat'), phs = await readIn('vault-chat');
    check('a room is read by the page: four entries, its parent, its settings that are on and the place of its look', prm.ok && prm.r.seq === 4 && prm.r.info.disputed.length === 0 && prm.r.info.parent === 'garden' && eq(prm.r.info.room, { voice: true, video: true, look: 2 }), prm);
    check('...whole, as the Node reader reads it over the same host (members, policy, chain, head)', prm.ok && eq(prm.r.info, nRoom.info()) && eq(prm.r.chain, nRoom.chain()) && prm.r.head === nRoom.head);
    check('a private room is read by the page: three entries, its key, chat switched off and the look sealed, with a post refused by the plan', phs.ok && phs.r.seq === 3 && phs.r.info.disputed.length === 0 && phs.r.info.epoch.n === 1 && eq(phs.r.info.room, { ephemeral: true, look: 3 }) && phs.r.canPost === false, phs);
    check('...whole, as the Node reader reads it', phs.ok && eq(phs.r.info, nHush.info()) && eq(phs.r.chain, nHush.chain()) && phs.r.head === nHush.head);
    check('the look is in the log entry at the place the state names, sealed: no title in the clear, and the library opens it with the key of the room', await (async () => { const e = (await nodeGet(origin + '/c/vault-chat/log?after=2&limit=1')).body.entries[0]; const b = e.msg.hello.body; if (e.receipt.seq !== 3 || b.title !== undefined || !b.sealed) return false; const o = JSON.parse(new TextDecoder().decode(await ep.openBody(b.sealed, rk.key, { space: rcx, epoch: 1, author: O.did }))); return o.title === 'Hush' && o.kind === 'room-look'; })());
    check('reading asked for no passkey: no signature was made by the authenticator', await signCount() === s0, [s0, await signCount()]);
    const mine = outside.filter((x) => x.indexOf(origin) >= 0), foreign = outside.filter((x) => x.indexOf(origin) < 0);
    check('the page sent the host nothing but plain GETs (the well-known host record and the log pages), no POST, and nothing anywhere else', mine.length > 0 && mine.every((x) => /^GET /.test(x)) && foreign.length === 0, outside);
    note('requests from the shell page during the two reads: ' + mine.length + ' (' + Array.from(new Set(mine.map((x) => x.replace(origin, '').replace(/\?.*/, '')))).join(', ') + ')');

    phase = 'E';
    r = await inPage(page, (a) => window.keoHostClient.readConstellation(a), { host: H.host, name: 'nothere' });
    check('a name the host does not hold: refused in words and marked notFound', !r.ok && r.notFound === true && /no constellation of that name/.test(r.e), r);
    outside.length = 0;
    r = await inPage(page, (a) => window.keoHostClient.readConstellation(a), { host: 'nohost', name: 'garden' });
    check('a host that is no host is refused before anything is sent', !r.ok && /needs a domain/.test(r.e) && outside.length === 0, [r, outside]);
    r = await inPage(page, (a) => window.keoHostClient.readConstellation(a), { host: H.host, name: 'A_B' });
    check('a name that could never be a constellation is refused before anything is sent', !r.ok && outside.filter((x) => /\/c\//.test(x)).length === 0, [r, outside]);
    r = await inPage(page, async (a) => { const x = await window.keoHostClient.readConstellation(a); return x.copy(2); }, { host: H.host, name: 'vault' });
    check('a key change that was not made for the person signed in (they are not in this constellation): refused in words, marked notSealed', !r.ok && r.notSealed === true && /follow it from the one before/.test(r.e), r);
    r = await inPage(page, async (a) => { const x = await window.keoHostClient.readConstellation(a); return x.copy(9); }, { host: H.host, name: 'vault' });
    check('and a key change that is not in the log, in words, before a request', !r.ok && /not in the log this device read/.test(r.e), r);

    phase = 'F';
    // a copy from the real host, fetched by the page and by Node: the same bytes, and Node opens it to the key the log's key change makes
    const dl = await inPage(page, async (a) => {
      const rd = (await window.keoCxLog.read({ host: a.host, origin: a.origin, hostKey: a.hostKey, name: 'vault', get: async (u) => { const x = await fetch(u); let b = null; try { b = await x.json(); } catch (e) { b = null; } return { status: x.status, ok: x.ok, body: b }; } })).reader;
      const f = await window.keoCxLog.fetchCopy({ origin: a.origin, name: 'vault', reader: rd, epoch: 1, did: a.did, get: async (u) => { const x = await fetch(u); return { status: x.status, ok: x.ok, body: await x.json() }; } });
      return f;
    }, { host: H.host, origin: origin, hostKey: H.hostKey.publicZ32, did: A.did });
    const nodeCopy = await cl.fetchCopy({ origin, name: 'vault', get: nodeGet, reader: nVault, epoch: 1, did: A.did });
    check('a copy of the first key change for A, fetched by the page from the real host, is the one Node fetches', dl.ok && dl.r.ok === true && nodeCopy.ok === true && eq(dl.r.download, nodeCopy.download), [dl, nodeCopy.ok]);
    const opened = await ep.openEpoch(nVault.epoch(1).body, A.ctx, { sealedTo: nVault.epoch(1).sealedTo, download: nodeCopy.download });
    check('...and it leads to the root the log holds and opens, for A, to the key the first key change made', Buffer.from(opened.key).equals(Buffer.from(m1.key)) && opened.how === 'sealed');
    const gone = await cl.fetchCopy({ origin, name: 'vault', get: nodeGet, reader: nVault, epoch: 3, did: B.did });
    check('B, who was taken out, has no copy of the third key change and is told so', gone.ok === false && gone.notSealed === true);

    phase = 'G';
    // the pinned key: the first reads pinned this host's key; another host on the same address with another key is refused with nothing asked of it
    const port = H.port, keyBefore = H.hostKey.publicZ32;
    await H.close(); toClose.splice(toClose.indexOf(H), 1);
    H = await start({ dataDir: path.join(WORK, 'cx-host-' + process.pid + '-b'), dev: true, port: port }); toClose.push(H);
    const reqs = { n: 0 }; H.server.on('request', () => { reqs.n++; });
    check('(setup) a different host now answers on the same address with another key', H.host === 'localhost:' + port && H.hostKey.publicZ32 !== keyBefore);
    reqs.n = 0; outside.length = 0;
    r = await inPage(page, (a) => window.keoHostClient.readConstellation(a), { host: H.host, name: 'garden' });
    check('reading from it is refused: the key is not the one pinned', !r.ok && r.keyChanged === true && /not the one pinned/.test(r.e), r);
    check('...and the only thing asked of it was its host record (no log page was requested)', outside.filter((x) => /\/c\//.test(x)).length === 0, outside);

    phase = 'end';
    const bad = outside.filter((x) => { const m = /^(\w+) http:\/\/(localhost|127\.0\.0\.1):(\d+)\//.exec(x); return !m || +m[3] !== port; });
    check('nothing the shell page sent in the last step went anywhere but that host, and nothing to port 9001', bad.length === 0, bad.slice(0, 5));
    note('requests from other frames (the world, not this feature): ' + worldSide.length + ' (' + Array.from(new Set(worldSide)).slice(0, 4).join(', ') + ')');
    const other = errors.filter(world);
    check('the page raised no other error', errors.filter((e) => other.indexOf(e) < 0).length === 0, errors.filter((e) => other.indexOf(e) < 0));
    // nothing is reachable from the world
    for (const op of ['host.read', 'host.constellation', 'cx.read', 'host.copy']) {
      const u = await keoCall(frame, op, {});
      check('there is no bridge op "' + op + '"', !u.ok && /unknown op/.test(u.e), u);
    }
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH [' + phase + ']', e); process.exit(2); });
