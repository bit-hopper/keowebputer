// The READER of postcards IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a loopback port by this
// test (the host's own code, from the sibling repository): the bridge ops cx.feed, cx.card and cx.replies (shell/shell.js), shell/keo-cxfeed.js (opening, threads,
// the short memory of what was read), shell/keo-cxlog.js keeping the sealed posts, the keys held by shell/keo-epochkeys.js, and the ops cx.post / cx.approve that
// write and open. The page makes its own identity and its own private constellation; other people (Node, real identity logs, the hand-written signing of
// tests/cxlog-fixtures.js) join it and post cards with the key THEIR copy opens to, including cards that are wrong inside the seal; a second private constellation
// is made in Node and the page is added to it AFTER its first post, so that the page holds the second key and not the first.
//
// What it shows: the files are in the package and loaded in order; nobody signed in is refused with no request to any host; a PRIVATE constellation that is not on the
// person's list is refused in words after plain GETs of its log (the shell has to read it to know it is private; no question, no passkey, no key) and a PUBLIC one
// that is not on the list is read: its cards, replies and counts, with no key asked for; the feed of the page's own constellation lists the posts that answer nothing readable, newest first,
// with the number of replies of each, an envelope for drawing (author, the host's time, the constellation's name, the card) that equals what Node opens with another
// member's key; a post sealed under the wrong key and one that opens to words and not to a card are left out and counted; cards, replies and pages (a cursor, a
// limit) come back as asked and a cursor that is not a place is refused; none of it asks the person anything or the authenticator for anything, and the host is sent
// plain GETs of the log and nothing else (no copy of a key is fetched); a second feed within a few seconds is answered from memory with no request, a post made after
// it is seen by the next feed (the cache was dropped) and a sign-out then a sign-in drops it too; keys the device does not hold make the posts under them wait, in
// words, and are not a failure, and approving gives them back; a constellation joined after its first post is read as far as the keys go; the answers the world
// got hold no key, no sealed body, no constellation id, and a DID only as an author in an envelope; every log the page took part in is read to the end by a second
// reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxfeed-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run takes a few minutes (waits for the cache and for declined questions).
// NOT shown: a real authenticator, a real network or TLS, anything DRAWN (nothing draws a feed in the page yet: the lounge does not call these ops), that the real
// editor's output passes the card rules, PostCardView given the envelope, a log of more than a few dozen entries, whether the signature of an author is post-quantum.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxfeed-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), PX = sh('keo-cxpost.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = new TextEncoder();
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hex = (b) => Buffer.from(b).toString('hex');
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
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const textOfEnv = (env) => env.record.payload.doc.content[0].content[0].text;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  // ---- the package -----------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxfeed.js', 'keo-cxlog.js', 'keo-cxpost.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxfeed.js after keo-cxwrite.js', at('keo-cxwrite.js') > 0 && at('keo-cxfeed.js') > at('keo-cxwrite.js'), [at('keo-cxwrite.js'), at('keo-cxfeed.js')]);

  // ---- the browser -------------------------------------------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxf-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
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
    const world = (e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e);
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxFeed === 'object' && ['feed', 'card', 'replies', 'forget'].every((m) => typeof window.keoCxFeed[m] === 'function')) && errors.filter((e) => !world(e)).length === 0, errors);

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); await answer(yes); };

    // nobody is signed in: refused, and nothing asked of any host
    const answers = [];
    let r;
    for (const [op, a] of [['cx.feed', { address: 'example.com/c/garden' }], ['cx.card', { address: 'example.com/c/garden', id: 'a'.repeat(43) }], ['cx.replies', { address: 'example.com/c/garden', id: 'a'.repeat(43) }]]) {
      r = await keoCall(frame, op, a);
      check(op + ' with nobody signed in is refused with "Sign in", and no question is put', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);
    }
    check('...and the page asked no host for anything', outside.length === 0, outside);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- a real host, and other people ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxf-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    // the shell refuses to make or join a constellation for somebody with no name on any host: one is claimed on a SECOND host (tests/claim-name.js), so nothing
    // that is counted on the host under test changes
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception'], ['X', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E, X } = people;       // X takes no name: a person with none is shown as they always were
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    // NAMES. The host gives names to some of the people, and a reader shows name@host instead of a DID: E and O take theirs here, from Node, with real claims; the
    // page's own identity takes one in phase D by the bridge (its own question and passkey), so a card by the page is named too. A person with no name stays a DID.
    const claimNode = async (P, name) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-host-claim', aud: origin, name }, { time: Date.now() });
      const res = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host did not give the name ' + name + ': ' + JSON.stringify(j));
    };
    await claimNode(E, 'emma'); await claimNode(O, 'olive');
    const cxOf = {};
    const send = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
    const readNode = async (name) => { const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error); return rr.reader; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const keysOf = async (space) => {
      const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
      return o.ok ? o.r : { error: o.e };
    };
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const keyFor = async (name, P, n) => {
      const rr = await readNode(name), e = rr.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    const noWait = 10500;
    const addr = (n) => H.host + '/c/' + n;

    // ---- the page's own constellation, a member, and the first cards ---------------------------------------------------------------------------
    phase = 'D';
    const nameClaim = keoCall(frame, 'host.claim', { name: 'reader', host: H.host }); await ask(true); r = await nameClaim;
    check('(setup) the page\'s identity takes the name reader on the host under test, by the bridge', r.ok, r);
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const post = async (c) => { const o = keoCall(frame, 'cx.post', { address: addr('ring'), card: c }); await ask(true); const x = await o; if (!x.ok) throw new Error('cx.post: ' + x.e); return x.r; };
    const first = await post(card('Hello ring, this is the first card.', { title: 'First card' }));
    const eSend = async (c) => { const body = await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, c); return send('ring', E, 'post', body); };
    const e1 = await eSend(card('The member answers the first card', { replyTo: { id: first.id } }));
    const second = await post(card('The owner answers the member', { replyTo: { id: first.id } }));
    const e2 = await eSend(card('A card from the member of its own', { title: 'Member card' }));
    // two that are wrong inside the seal: a key that is not the group's, and words that are not a card
    const wrongKey = crypto.getRandomValues(new Uint8Array(32));
    const eb1 = await send('ring', E, 'post', { kind: 'sealed', sealed: await ep.sealBody(wrongKey, { space: cxOf.ring, epoch: 2, author: E.did }, enc.encode(JSON.stringify(card('under another key')))) });
    const eb2 = await send('ring', E, 'post', { kind: 'sealed', sealed: await ep.sealBody(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, enc.encode('words, not a card')) });
    check('(setup) four cards by the member and the owner, and two wrong ones, are in the host\'s log, and the host took them all', (await summary('ring')).seq === (await logOf('ring')).entries.length && (await readNode('ring')).posts().length === 6 && (await readNode('ring')).info().disputed.length === 0);
    const receivedAt = {}; (await logOf('ring')).entries.forEach((e) => { receivedAt[e.receipt.event] = e.receipt.receivedAt; });
    const pageKeys = await keysOf(cxOf.ring);

    // ---- a constellation that is not on the list ------------------------------------------------------------------------------------------------
    phase = 'E';
    await send('stranger', O, 'genesis', { name: 'stranger', host: H.host, policy: { join: 'open', sealed: true } });
    const m1 = await ep.makeEpoch({ space: cxOf.stranger, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did: O.did, encryption: O.state.encryption }] });
    await send('stranger', O, 'epoch', m1.body, m1.copies);
    let n0 = hostReqs().length, c0 = await signCount();
    const off = [];
    for (const [op, a] of [['cx.feed', {}], ['cx.card', { id: 'a'.repeat(43) }], ['cx.replies', { id: 'a'.repeat(43) }]]) off.push(await keoCall(frame, op, Object.assign({ address: addr('stranger') }, a)));
    check('a constellation that is not on the list is refused in words by each of the three ops', off.every((x) => x.ok === false && /not on your list/.test(x.e) && /Constellations window/.test(x.e)), off);
    check('...after plain GETs of the log and nothing else: no POST, no question, no passkey', hostReqs().length > n0 && hostReqs().slice(n0).every((x) => /^GET /.test(x)) && !(await questionUp()) && (await signCount()) === c0, hostReqs().slice(n0));
    // a PUBLIC constellation the person has not added: its cards are read from the log, with no key
    phase = 'E2';
    await send('openhall', O, 'genesis', { name: 'openhall', host: H.host, policy: { join: 'open' } });
    const pc1 = await send('openhall', O, 'post', { kind: 'card', card: card('Hello everyone', { title: 'Welcome' }) });
    const pc2 = await send('openhall', O, 'post', { kind: 'card', card: card('A reply to the welcome', { replyTo: { id: pc1 } }) });
    await send('openhall', O, 'post', { kind: 'text', text: 'an old plain text post' });
    n0 = hostReqs().length; c0 = await signCount();
    const pf = await keoCall(frame, 'cx.feed', { address: addr('openhall') });
    check('a public constellation that is not on the list is read: one card that answers nothing, with its reply count, its author and its title', pf.ok && pf.r.postcards.length === 1 && pf.r.postcards[0].objId === pc1 && pf.r.postcards[0].replies === 1 && pf.r.postcards[0].envelope.did === O.did && pf.r.postcards[0].envelope.state.title === 'Welcome' && pf.r.postcards[0].envelope.constellation === 'openhall', pf);
    check('...and the note says the plain text post is not shown', pf.ok && /1 post here is plain text/.test(pf.r.text), pf);
    check('the author of a public card is shown by the name the host gave them (olive@host), with the DID still in the envelope', pf.ok && pf.r.postcards[0].envelope.authorName === 'olive@' + H.host && pf.r.postcards[0].envelope.did === O.did, pf);
    const pcard = await keoCall(frame, 'cx.card', { address: addr('openhall'), id: pc1 }), prep = await keoCall(frame, 'cx.replies', { address: addr('openhall'), id: pc1 });
    check('one card and the replies of it are read the same way', pcard.ok && pcard.r.postcard.replies === 1 && prep.ok && prep.r.postcards.length === 1 && prep.r.postcards[0].objId === pc2 && prep.r.postcards[0].envelope.replyTo.objId === pc1, [pcard, prep]);
    check('...with plain GETs of the host only: no POST, no question, no passkey', hostReqs().length > n0 && hostReqs().slice(n0).every((x) => /^GET /.test(x)) && !(await questionUp()) && (await signCount()) === c0, hostReqs().slice(n0));
    check('...and nothing in the answers holds a key, a sealed body or the id of the constellation', !JSON.stringify([pf, pcard, prep]).includes(cxOf.openhall) && !/"(ct|salt|sealed)"/.test(JSON.stringify([pf, pcard, prep])));
    n0 = hostReqs().length; c0 = await signCount(); phase = 'E';
    for (const [what, a, re] of [['an address that is a webID', { address: 'maya@example.com' }, /webID/], ['no address', {}, /Type or paste/], ['an address with a host that is not allowed', { address: 'bad host/c/ring' }, /./]]) {
      const x = await keoCall(frame, 'cx.feed', a);
      check('cx.feed with ' + what + ' is refused with the screen\'s own words and nothing is asked of any host', x.ok === false && re.test(x.e) && hostReqs().length === n0, x);
    }

    // ---- the feed of the page's own constellation ---------------------------------------------------------------------------------------------------
    phase = 'F';
    n0 = hostReqs().length; c0 = await signCount();
    r = await keoCall(frame, 'cx.feed', { address: addr('ring') }); answers.push(r);
    const feedReqs = hostReqs().slice(n0);
    check('cx.feed answers', r.ok && Array.isArray(r.r.postcards) && r.r.address === addr('ring'), r);
    const rows = r.ok ? r.r.postcards : [];
    check('the feed lists the posts that answer nothing readable, newest first: the member\'s own card, then the first card', eq(rows.map((x) => x.objId), [e2, first.id]), rows.map((x) => x.objId));
    check('the first card says it has two replies and the other none', rows.find((x) => x.objId === first.id).replies === 2 && rows.find((x) => x.objId === e2).replies === 0);
    check('a row is the id, the number of replies, the reactions (counts) and an envelope, and nothing else', rows.every((x) => eq(Object.keys(x).sort(), ['envelope', 'objId', 'reactions', 'replies'])));
    const envFirst = rows.find((x) => x.objId === first.id).envelope;
    check('the envelope names the card\'s id, its author (the page\'s identity), the host\'s own time of receipt, the constellation\'s name and the title and words written', envFirst.objId === first.id && envFirst.did === DID && envFirst.created === receivedAt[first.id] && envFirst.constellation === 'ring' && envFirst.state.title === 'First card' && textOfEnv(envFirst) === 'Hello ring, this is the first card.', envFirst);
    const envE2 = rows.find((x) => x.objId === e2).envelope;
    check('the member\'s card has the MEMBER as its author, read from the signed statement', envE2.did === E.did && envE2.state.title === 'Member card' && textOfEnv(envE2) === 'A card from the member of its own');
    const nodeOpened = await PX.openPost((await logOf('ring')).entries.find((e) => e.receipt.event === first.id).msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 });
    check('what the page shows of the first card is what Node opens with the OTHER member\'s key, to the same document', eq(envFirst.record.payload.doc, nodeOpened.doc) && envFirst.state.title === nodeOpened.title);
    check('the two wrong posts are left out and counted, in words, and the feed says nothing of waiting', /2 posts were left out/.test(r.r.text) && !/does not hold/.test(r.r.text) && r.r.cursor === null, r.r.text);
    check('the feed asked the host for its public key file, the log and the names of the two people on the page: plain GETs, no copy of a key, no POST, nothing else', feedReqs.length > 0 && feedReqs.some((x) => /\/c\/ring\/log\?/.test(x)) &&
      feedReqs.every((x) => /^GET \S+(\/\.well-known\/keo\/host\.json|\/c\/ring\/log\?\S*|\/c\/ring\/names\?dids=\S+)$/.test(x)) && !feedReqs.some((x) => /epoch|copy/.test(x)), feedReqs);
    const nameReqs = feedReqs.filter((x) => /\/names\?/.test(x));
    check('...the names were asked for ONCE, for exactly the people who wrote the cards on the page (the page\'s identity and the member), each written out in full and not the owner twice', nameReqs.length === 1 &&
      eq(decodeURIComponent(nameReqs[0].split('dids=')[1]).split(',').sort(), [DID, E.did].sort()), nameReqs);
    check('the page\'s own card is named reader@host and the member\'s emma@host, and both envelopes still carry the DID that wrote them', envFirst.authorName === 'reader@' + H.host && envFirst.did === DID && envE2.authorName === 'emma@' + H.host && envE2.did === E.did, [envFirst.authorName, envE2.authorName]);
    check('the name is a label put beside the DID: the rest of the envelope is what it was (nothing else was added to it)', !Object.keys(envE2).some((k) => /name|handle/i.test(k) && k !== 'authorName'), Object.keys(envE2));
    check('and no question was put and the authenticator was not asked', !(await questionUp()) && (await signCount()) === c0);

    // one card, replies, pages
    const card1 = await keoCall(frame, 'cx.card', { address: addr('ring'), id: e1 }); answers.push(card1);
    check('cx.card gives one post, even one that is itself an answer, with what it answers', card1.ok && card1.r.postcard.objId === e1 && card1.r.postcard.replies === 0 && card1.r.postcard.envelope.replyTo.objId === first.id && card1.r.postcard.envelope.did === E.did && textOfEnv(card1.r.postcard.envelope) === 'The member answers the first card', card1);
    const reps = await keoCall(frame, 'cx.replies', { address: addr('ring'), id: first.id }); answers.push(reps);
    check('cx.replies gives the two answers to the first card, oldest first (the member\'s, then the owner\'s)', reps.ok && eq(reps.r.postcards.map((x) => x.objId), [e1, second.id]) && reps.r.cursor === null, reps);
    check('one card and its replies carry the names too (emma@host wrote the first answer, reader@host the second)', card1.ok && card1.r.postcard.envelope.authorName === 'emma@' + H.host && reps.ok && reps.r.postcards[0].envelope.authorName === 'emma@' + H.host && reps.r.postcards[1].envelope.authorName === 'reader@' + H.host, [card1.ok && card1.r.postcard.envelope.authorName, reps.ok && reps.r.postcards.map((x) => x.envelope.authorName)]);
    const rep1 = await keoCall(frame, 'cx.replies', { address: addr('ring'), id: first.id, limit: 1 }); answers.push(rep1);
    const rep2 = rep1.ok ? await keoCall(frame, 'cx.replies', { address: addr('ring'), id: first.id, limit: 1, cursor: rep1.r.cursor }) : null; answers.push(rep2);
    check('with a limit of one the replies come in two pages, by the cursor of the first', rep1.ok && rep1.r.postcards.length === 1 && rep1.r.postcards[0].objId === e1 && !!rep1.r.cursor && rep2 && rep2.ok && rep2.r.postcards[0].objId === second.id && rep2.r.cursor === null, [rep1, rep2]);
    const pg1 = await keoCall(frame, 'cx.feed', { address: addr('ring'), limit: 1 }); answers.push(pg1);
    const pg2 = pg1.ok ? await keoCall(frame, 'cx.feed', { address: addr('ring'), limit: 1, cursor: pg1.r.cursor }) : null; answers.push(pg2);
    check('the feed in pages of one: the member\'s card with a cursor, then the first card with none', pg1.ok && pg1.r.postcards[0].objId === e2 && typeof pg1.r.cursor === 'string' && pg2 && pg2.ok && pg2.r.postcards[0].objId === first.id && pg2.r.cursor === null, [pg1, pg2]);
    const badCursor = await keoCall(frame, 'cx.feed', { address: addr('ring'), cursor: 'not a place' });
    check('a cursor that is not a place is refused in words', badCursor.ok === false && /not a place/.test(badCursor.e), badCursor);
    const broken = await keoCall(frame, 'cx.card', { address: addr('ring'), id: eb2 });
    check('a post that opens to words and not a card gives its words, not a card', broken.ok === false && /not a card/.test(broken.e), broken);
    const wrong = await keoCall(frame, 'cx.card', { address: addr('ring'), id: eb1 });
    check('a post sealed under another key says it could not be opened, and does not call it a missing key', wrong.ok === false && /could not be opened/.test(wrong.e) && !/does not hold/.test(wrong.e), wrong);
    const none = await keoCall(frame, 'cx.card', { address: addr('ring'), id: 'q'.repeat(43) });
    const malformed = await keoCall(frame, 'cx.card', { address: addr('ring'), id: 'nope' });
    check('an id that is not in the log and one that is not an id are told apart', /no such post/.test(none.e) && /not the id of a post/.test(malformed.e), [none, malformed]);
    const noReps = await keoCall(frame, 'cx.replies', { address: addr('ring'), id: e2 });
    check('a post nobody answered has an empty list of replies, not an error', noReps.ok && noReps.r.postcards.length === 0 && noReps.r.cursor === null, noReps);
    check('the pages, cards and replies were all answered from the one read: no more requests to the host than the first feed made', hostReqs().length === n0 + feedReqs.length, hostReqs().slice(n0 + feedReqs.length));
    check('and none asked a question or the authenticator', !(await questionUp()) && (await signCount()) === c0);

    // ---- memory: a post then drops it, and so does a sign-out ---------------------------------------------------------------------------------
    phase = 'G';
    await keoCall(frame, 'cx.feed', { address: addr('ring') });
    n0 = hostReqs().length;
    r = await keoCall(frame, 'cx.feed', { address: addr('ring') });
    check('a second feed within a few seconds is answered from memory: no request to the host', r.ok && hostReqs().length === n0, hostReqs().slice(n0));
    const third = await post(card('A post made after the feed was read'));
    n0 = hostReqs().length;
    r = await keoCall(frame, 'cx.feed', { address: addr('ring') }); answers.push(r);
    check('after the page posts, the next feed reads the log again and has the new card first (the memory was dropped)', r.ok && hostReqs().length > n0 && r.r.postcards[0].objId === third.id && textOfEnv(r.r.postcards[0].envelope) === 'A post made after the feed was read', r);
    await page.evaluate(() => window.keoIdentity.signOut());
    r = await keoCall(frame, 'cx.feed', { address: addr('ring') });
    check('signed out, cx.feed is refused with "Sign in"', r.ok === false && /Sign in/.test(r.e), r);
    const rIn = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session })), DID);
    await inPage(page, () => window.keoIdentity.whenGroupKeys());
    check('(setup) signed in again', rIn.ok && rIn.r.session === true, rIn);
    n0 = hostReqs().length;
    r = await keoCall(frame, 'cx.card', { address: addr('ring'), id: third.id }); answers.push(r);
    check('signed in again, a card is read from the host again, not from what the earlier session read (the memory of a card lasts a minute)', r.ok && hostReqs().length > n0 && r.r.postcard.objId === third.id, r);

    // ---- keys not held: the posts wait, in words ---------------------------------------------------------------------------------------------------------
    phase = 'H';
    await sleep(5600);   // the memory of a feed lasts five seconds
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), cxOf.ring);
    r = await keoCall(frame, 'cx.feed', { address: addr('ring') }); answers.push(r);
    check('with no key held the feed is empty and says how many posts are under a key this device does not hold, and to Approve', r.ok && r.r.postcards.length === 0 && /\d+ posts are under a key this device does not hold/.test(r.r.text) && /Approve/.test(r.r.text), r);
    const cw = await keoCall(frame, 'cx.card', { address: addr('ring'), id: first.id });
    check('one card of those says the same and points at Approve', cw.ok === false && /does not hold/.test(cw.e) && /Approve/.test(cw.e), cw);
    await sleep(500);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    check('(setup) approving opens the keys again, to the same keys as before', r.ok && eq(await keysOf(cxOf.ring), pageKeys), [r, await keysOf(cxOf.ring)]);
    await sleep(5600);
    r = await keoCall(frame, 'cx.feed', { address: addr('ring') }); answers.push(r);
    check('and the feed has its cards again', r.ok && r.r.postcards.length === 3 && r.r.postcards[0].objId === third.id, r);

    // ---- a constellation joined after its first post -------------------------------------------------------------------------------------------------------
    phase = 'I';
    await send('late', O, 'genesis', { name: 'late', host: H.host, policy: { join: 'invite', sealed: true } });
    const lm1 = await ep.makeEpoch({ space: cxOf.late, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did: O.did, encryption: O.state.encryption }] });
    const le1 = await send('late', O, 'epoch', lm1.body, lm1.copies);
    const lpost = async (key, n, c) => send('late', O, 'post', await PX.sealPost(key, { space: cxOf.late, epoch: n, author: O.did }, c));
    const l1 = await lpost(lm1.key, 1, card('Said before you came'));
    await send('late', O, 'member-add', { did: DID });
    const lm2 = await ep.makeEpoch({ space: cxOf.late, epoch: 2, prev: le1, reason: 'add', history: false, previousKey: lm1.key, recipients: [{ did: DID, encryption: Q.state.encryption }] });
    await send('late', O, 'epoch', lm2.body, lm2.copies);
    const l2 = await lpost(lm2.key, 2, card('Said after you came'));
    const l3 = await lpost(lm2.key, 2, card('An answer to what was said before', { replyTo: { id: l1 } }));
    n0 = hostReqs().length;
    r = await keoCall(frame, 'cx.feed', { address: addr('late') });
    check('(setup) the page was added by Node but has not put the constellation on its list: the feed says so (after plain GETs of its log, as for any private constellation not on the list)', r.ok === false && /not on your list/.test(r.e) && hostReqs().slice(n0).every((x) => /^GET /.test(x)), r);
    p1 = keoCall(frame, 'cx.add', { address: addr('late') }); await ask(true); r = await p1;
    check('(setup) the person adds it to the list', r.ok, r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    const lateKeys = await keysOf(cxOf.late);
    check('(setup) approving opens the second key only: the first was not made for this person', r.ok && eq(Object.keys(lateKeys), ['2']) && hex(lm2.key) === lateKeys[2], [r, lateKeys]);
    r = await keoCall(frame, 'cx.feed', { address: addr('late') }); answers.push(r);
    const lrows = r.ok ? r.r.postcards : [];
    check('the feed has the posts under the key the device holds, newest first, and the answer to a post that cannot be read is listed on its own', r.ok && eq(lrows.map((x) => x.objId), [l3, l2]), r);
    check('and says that one post is under a key this device does not hold, and that posts made before the person came cannot be read', r.ok && /1 post is under a key this device does not hold/.test(r.r.text) && /before you came/.test(r.r.text), r.ok && r.r.text);
    check('the author of what was read is the other person, from the signed statement', lrows.every((x) => x.envelope.did === O.did));
    const cl1 = await keoCall(frame, 'cx.card', { address: addr('late'), id: l1 });
    check('the post under the key not held is not given, and the sentence says why', cl1.ok === false && /does not hold/.test(cl1.e), cl1);

    // ---- names: a person with none, a host that cannot give them, and the names coming back ----------------------------------------------------------
    phase = 'K';
    await send('mixed', O, 'genesis', { name: 'mixed', host: H.host, policy: { join: 'open' } });
    await send('mixed', E, 'member-join', {}); await send('mixed', X, 'member-join', {});
    const kPost = (P, text) => send('mixed', P, 'post', { kind: 'card', card: card(text) });
    const k1 = await kPost(O, 'from olive'), k2 = await kPost(X, 'from somebody with no name'), k3 = await kPost(E, 'from emma');
    const namesOf = () => hostReqs().filter((x) => /\/c\/mixed\/names\?/.test(x));
    const authorNames = (rr) => rr.ok ? rr.r.postcards.map((x) => x.envelope.authorName) : null;
    const cycle = async () => {
      await page.evaluate(() => window.keoIdentity.signOut());
      const o = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((x) => ({ session: !!x.session })), DID);
      await inPage(page, () => window.keoIdentity.whenGroupKeys());
      return o.ok && o.r.session === true;
    };
    c0 = await signCount();
    r = await keoCall(frame, 'cx.feed', { address: addr('mixed') }); answers.push(r);
    check('a constellation with three authors, one of whom holds no name: the cards come newest first, and each is named as its author is (emma, nobody, olive)', r.ok && eq(r.r.postcards.map((x) => x.objId), [k3, k2, k1]) && eq(authorNames(r), ['emma@' + H.host, undefined, 'olive@' + H.host]), r);
    check('the author with no name has NO field at all (not an empty one, not a DID or a made-up name), and their DID is still the author', r.ok && !('authorName' in r.r.postcards[1].envelope) && r.r.postcards[1].envelope.did === X.did, r.ok && r.r.postcards[1].envelope);
    check('one request for the three authors\' names, all in it, and it is a plain GET (no question, no passkey)', namesOf().length === 1 && eq(decodeURIComponent(namesOf()[0].split('dids=')[1]).split(',').sort(), [O.did, E.did, X.did].sort()) && /^GET /.test(namesOf()[0]) && !(await questionUp()) && (await signCount()) === c0, namesOf());
    // a host that has no such route (an older one) or cannot answer: the feed still comes, nobody is named, and the host is not pestered
    let namesGone = false;
    await ctx.route((u) => /\/c\/mixed\/names$/.test(u.pathname), (rt) => namesGone ? rt.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'No such page.' }) }) : rt.continue());
    namesGone = true;
    check('(setup) signed out and in again, so that what was learned about names is dropped', await cycle());
    n0 = namesOf().length;
    r = await keoCall(frame, 'cx.feed', { address: addr('mixed') }); answers.push(r);
    check('a host that answers 404 to the names (as an older host does): the feed still comes with all three cards, nobody is named, and nothing is said as an error', r.ok && r.r.postcards.length === 3 && authorNames(r).every((x) => x === undefined) && namesOf().length === n0 + 1, [authorNames(r), namesOf().length - n0]);
    await sleep(5600);   // the memory of a feed lasts five seconds
    r = await keoCall(frame, 'cx.feed', { address: addr('mixed') }); answers.push(r);
    check('the same feed read again after that: the log is read again, but the host that could not give names is not asked again for a while', r.ok && r.r.postcards.length === 3 && namesOf().length === n0 + 1, [namesOf().length - n0]);
    namesGone = false;
    check('(setup) signed out and in again with the host able to answer', await cycle());
    r = await keoCall(frame, 'cx.feed', { address: addr('mixed') }); answers.push(r);
    check('then the names are there again', r.ok && eq(authorNames(r), ['emma@' + H.host, undefined, 'olive@' + H.host]) && namesOf().length === n0 + 2, [authorNames(r), namesOf().length - n0]);

    // ---- what the page did to the host, and what the world was told ----------------------------------------------------------------------------
    phase = 'J';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x) || /^POST \S+\/handles$/.test(x);
    check('the page made only GETs and POSTs to the host: of events (cx.create, cx.keychange, cx.post) and one claim of the name reader', own.length > 0 && own.every(okReq) && own.filter((x) => /\/handles$/.test(x)).length === 1, own.filter((x) => !okReq(x)));
    const regReqs = outside.filter((x) => x.indexOf(regOrigin) >= 0);
    check('nothing went anywhere but the host (no request from the shell page to another origin), except the one claim on the registrar host: a POST of the claim and nothing more', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(regOrigin) >= 0) && regReqs.filter((x) => /^POST /.test(x)).length === 1 && regReqs.every((x) => /\/handles\b|\.well-known|^GET [^ ]*\/registration$/.test(x)), [outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(regOrigin) < 0), regReqs]);
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers.filter(Boolean));
    check('the answers the world was handed hold no key, no sealed body and no constellation id', answers.filter((a) => a && a.ok).length >= 10 && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(ct|salt|suite|sealed|key|copies|cx)"/.test(txt) && Object.values(pageKeys).every((k) => !txt.includes(k)) && !txt.includes(hex(lm2.key)), txt.slice(0, 200));
    const dids = txt.match(/did:keo:[A-Za-z0-9_-]+/g) || [], asAuthor = txt.match(/"did":"did:keo:/g) || [];
    check('a DID is in the answers only as the author of an envelope', dids.length > 0 && dids.length === asAuthor.length, [dids.length, asAuthor.length]);
    const bad2 = [];
    for (const n of ['ring', 'late', 'stranger', 'mixed']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every constellation the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
