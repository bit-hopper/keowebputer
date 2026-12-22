// A postcard sent to a private constellation IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a
// loopback port by this test (the host's own code, from the sibling repository): the bridge op cx.post (shell/shell.js), its question, shell/keo-cxwrite.js `post`,
// shell/keo-cxpost.js (checking, sealing), the group key kept by shell/keo-epochkeys.js, and keo-hostclient.js sendEvent with a `post` event. The page makes its
// own identity and its own private constellation. Other people (Node, real identity logs, the hand-written signing of tests/cxlog-fixtures.js) join it, open the
// key changes with the real library and open the page's posts with the key THEIR copy opens to (not the page's), so what the page sealed is read by a second hand.
//
// What it shows: the files are in the package and loaded in order; nobody signed in is refused with no question; a card that cannot be sent (not a card, with an
// attachment, with a picture, with no words, too long) is refused in words with NO question and NO request to the host; a constellation that does not exist, one
// that is not private, one the person is not in, one with no key yet, one whose key change is due, and a device that holds no key are each refused in words after a
// read of the log (GETs only) and before any question; the question names the address, the card's title and first words, and says what the host sees; a "no" sends
// nothing and asks the authenticator for nothing; a "yes" sends one POST, the host numbers it, and a second reader (Node) opens the host's body with the key a
// member's own copy gives, as the author, to the card sent (rebuilt); the host's log holds none of the card's words; a reply's id is inside the seal only; a card of
// exactly the host's size cap is taken by the real host and one a byte over is refused by the page; a post sealed under a key that is no longer the current one (a
// person joined while the question was open) is refused by the host in the host's words and nothing is kept, and after the key is given the same card goes
// through, sealed under the new key; what the passkey was asked, counted, for the first write of a session (a fresh sign-in) and for those after it; the only
// requests the page makes to the host are GETs of logs and copies and POSTs to /c/<name>/events; the answers the world gets hold no key, no DID and no
// constellation id; every log the page took part in is read to the end by a second reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxpost-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, a real host name, anything DRAWN (nothing draws a
// postcard in the page yet and nothing READS one: the reader is the next piece), that the real editor's output passes the card rules, attachments, a constellation
// of more than a few people, whether the signature of an author is post-quantum (the body's secrecy is: it is under a key that reached each member in an X-Wing copy).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxpost-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  // ---- the package -----------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxpost.js', 'keo-cxwrite.js', 'keo-hostclient.js', 'keo-epoch.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxpost.js after keo-epoch.js and before keo-cxwrite.js', at('keo-epoch.js') > 0 && at('keo-cxpost.js') > at('keo-epoch.js') && at('keo-cxpost.js') < at('keo-cxwrite.js'), [at('keo-epoch.js'), at('keo-cxpost.js'), at('keo-cxwrite.js')]);

  // ---- the browser -------------------------------------------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxp-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    let frame = await waitForGate(page);
    const world = (e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e);
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxPost === 'object' && ['cardError', 'excerpt', 'sealPost', 'openPost'].every((m) => typeof window.keoCxPost[m] === 'function') && typeof window.keoCxWrite.post === 'function') && errors.filter((e) => !world(e)).length === 0, errors);

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const readQuestion = () => page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); const q = await readQuestion(); await answer(yes); return q; };
    const noWait = 10500;

    // nobody is signed in
    let r = await keoCall(frame, 'cx.post', { address: 'example.com/c/garden', card: card('x') });
    check('with nobody signed in cx.post is refused with "Sign in", and no question is put', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Poster' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- a real host, and other people ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxp-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    // the shell refuses to make or join a constellation for somebody with no name on any host: one is claimed on a SECOND host (tests/claim-name.js), so nothing
    // that is counted on the host under test changes
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception'], ['S', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E, S } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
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
    const lastEntry = async (name) => { const j = await logOf(name); return j.entries[j.entries.length - 1]; };
    const keysOf = async (space) => {
      const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
      return o.ok ? o.r : { error: o.e };
    };
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const posts = () => hostReqs().filter((x) => /^POST /.test(x));
    // the key a member's OWN copy opens to, made by Node and the real library: not the page's key store
    const keyFor = async (name, P, n) => {
      const rr = await readNode(name), e = rr.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    const openEntry = async (name, entry, key, n, who) => PX.openPost(entry.msg.hello.body, key, { space: cxOf[name], author: who, epoch: n });
    const answers = [];

    // ---- a private constellation the page owns, and a member who joined it -------------------------------------------------------------------
    phase = 'D';
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    const reqsBefore = hostReqs().length, postsBefore = posts().length;
    r = await keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('too early') });
    check('with a member who joined and no key change made yet, a post is refused in words that tell the owner to give the key, with no question and nothing posted', r.ok === false && /must be renewed/.test(r.e) && /Give the key from the Constellations window/.test(r.e) && !(await questionUp()) && posts().length === postsBefore, r);
    check('...only the log was read (GETs)', hostReqs().slice(reqsBefore).length > 0 && hostReqs().slice(reqsBefore).every((x) => /^GET /.test(x)), hostReqs().slice(reqsBefore));
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/ring' }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const pageKey2 = (await keysOf(cxOf.ring))[2];
    const eKey2 = await keyFor('ring', E, 2);
    check('(setup) the page\'s key for epoch 2 equals the key the member\'s own copy opens to', hex(eKey2) === pageKey2, pageKey2);

    // ---- cards that cannot be sent: no question, nothing asked of the host ----------------------------------------------------------------
    phase = 'E';
    const reqs0 = hostReqs().length;
    const big = card('x'.repeat(19000)); big.doc.content.push(para('y'.repeat(19000)));
    const bad = [
      ['something that is not a card', 'hello', /not a card/],
      ['no card', undefined, /not a card/],
      ['a card with an attachment', card('x', { attachments: [{ name: 'a.png' }] }), /cannot carry attachments/],
      ['a card with a picture', { v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para('x'), { type: 'image', attrs: { src: 'https://x.test/a.png' } }] } }, /cannot hold a picture/],
      ['a card with no words', card('   '), /needs some words/],
      ['a card with a link that is not a web or mail address', { v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] } }, /web or mail address/],
      ['a card too long to send', big, /too long to send/]
    ];
    const badOut = [];
    for (const [what, c, re] of bad) { const o = await keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: c }); badOut.push([what, o.ok === false && re.test(o.e), o.e]); }
    check('seven cards that cannot be sent are each refused with their own sentence', badOut.every((x) => x[1]), badOut.filter((x) => !x[1]));
    check('...no question was put and the host was sent no request at all', !(await questionUp()) && hostReqs().length === reqs0, hostReqs().slice(reqs0));
    r = await keoCall(frame, 'cx.post', { address: 'maya@example.com', card: card('x') });
    check('an address that is a webID is refused with the screen\'s own sentence and no question', r.ok === false && /webID/.test(r.e) && !(await questionUp()) && hostReqs().length === reqs0, r);

    // ---- places a post cannot go: the log is read (GETs), nothing is asked of the person ---------------------------------------------------------
    phase = 'F';
    p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes a constellation that is not private', r.ok && r.r.sealed === false, r);
    await send('nokey', O, 'genesis', { name: 'nokey', host: H.host, policy: { join: 'open', sealed: true } });
    await send('stranger', O, 'genesis', { name: 'stranger', host: H.host, policy: { join: 'open', sealed: true } });
    const m1 = await ep.makeEpoch({ space: cxOf.stranger, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did: O.did, encryption: O.state.encryption }] });
    await send('stranger', O, 'epoch', m1.body, m1.copies);
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/nokey' }); await ask(true); r = await p1;
    check('(setup) the page joins a private constellation that has no key yet', r.ok && r.r.sealed === true, r);
    const cases = [
      ['a constellation the host does not hold', H.host + '/c/ghost', /has no constellation named ghost/],
      ['a private constellation the person is not in', H.host + '/c/stranger', /Only a member of .* may post/],
      ['a private constellation with no key yet', H.host + '/c/nokey', /has no key yet/]
    ];
    const caseOut = [];
    for (const [what, addr, re] of cases) {
      const b = posts().length, o = await keoCall(frame, 'cx.post', { address: addr, card: card('x') });
      caseOut.push([what, o.ok === false && re.test(o.e) && !(await questionUp()) && posts().length === b, o.e]);
    }
    check('each of those is refused in words, with no question and no POST', caseOut.every((x) => x[1]), caseOut.filter((x) => !x[1]));
    const noKeyAnswer = await keoCall(frame, 'cx.post', { address: H.host + '/c/nokey', card: card('x') });
    check('somebody who is not an owner or an admin is told to ask one for the first key', /An owner or an admin has to give the key/.test(noKeyAnswer.e), noKeyAnswer);
    // the device does not hold the key: forget it, and the sentence says to approve
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), cxOf.ring);
    r = await keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('x') });
    check('a device that does not hold the current key says so, points at Approve, and puts no question', r.ok === false && /does not hold the group's current key/.test(r.e) && /Approve/.test(r.e) && !(await questionUp()), r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    check('(setup) approving gives the keys back, and the key for epoch 2 is the same', r.ok && (await keysOf(cxOf.ring))[2] === pageKey2, [r, await keysOf(cxOf.ring)]);

    // ---- a post: the question, a "no", a "yes" ------------------------------------------------------------------------------------------------------
    phase = 'G';
    const first = card('Hello ring, this is the first card. It has two sentences.', { title: 'First card' });
    first.doc.content.push(para('A second paragraph, to be sure.'));
    const seq0 = (await summary('ring')).seq, count0 = await signCount();
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: first });
    let q = await ask(false); r = await p1;
    check('the question names the address as the shell read it, the card\'s title and first words, that only members hold the key, what the host sees, and the passkey; it names no identity', q.title === 'Post to ' + H.host + '/c/ring?' && q.yes === 'Post' && /Its title is "First card"/.test(q.text) && /It begins: "Hello ring, this is the first card\. It has two sentences\. A second paragraph, to be sure\."/.test(q.text) && /only the members of ring hold/.test(q.text) && /not what it says/.test(q.text) && /at most once/.test(q.text) && !/did:keo/.test(q.text) && !/answers an earlier post/.test(q.text), q);
    check('a "no" is refused in words, nothing was posted, and the authenticator was asked for nothing', r.ok === false && /Not posted: it was not confirmed/.test(r.e) && (await summary('ring')).seq === seq0 && (await signCount()) === count0, r);
    await sleep(noWait);
    const posts0 = posts().length;
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: first }); await ask(true); r = await p1;
    answers.push(r);
    check('a "yes" posts: the answer is the address, the post\'s id (43 characters) and its number, and nothing else', r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq']) && r.r.address === H.host + '/c/ring' && /^[A-Za-z0-9_-]{43}$/.test(r.r.id) && r.r.seq === seq0 + 1, r);
    const post1 = r.r;
    check('exactly one POST was made, to the events route of that name, and the host numbered it', eq(posts().slice(posts0).map((x) => x.replace(origin, '')), ['POST /c/ring/events']) && (await summary('ring')).seq === seq0 + 1, posts().slice(posts0));
    check('the authenticator was not asked: the certificate for this host was already held this session', (await signCount()) === count0, (await signCount()) - count0);
    let entry = await lastEntry('ring');
    check('the host\'s last entry is a post by the page\'s identity, with the id the answer gave, a sealed body for epoch 2 and nothing else in it', entry.msg.hello.type === 'post' && entry.msg.hello.did === DID && entry.receipt.event === post1.id && eq(Object.keys(entry.msg.hello.body).sort(), ['kind', 'sealed']) && entry.msg.hello.body.kind === 'sealed' && entry.msg.hello.body.sealed.epoch === 2, entry.msg.hello);
    const opened = await openEntry('ring', entry, eKey2, 2, DID);
    check('Node opens it with the key the OTHER member\'s copy gives, as the page\'s identity, to the card that was sent (rebuilt)', eq(opened, { v: 1, kind: 'postcard', title: 'First card', doc: first.doc }), opened);
    check('it does not open as another author or in another constellation', await (async () => {
      const a1 = await PX.openPost(entry.msg.hello.body, eKey2, { space: cxOf.ring, author: E.did, epoch: 2 }).then(() => 'opened', (e) => e.code);
      const a2 = await PX.openPost(entry.msg.hello.body, eKey2, { space: cxOf.garden || 'x'.repeat(43), author: DID, epoch: 2 }).then(() => 'opened', (e) => e.code);
      return a1 === 'damaged' && a2 === 'damaged';
    })());
    const logText = JSON.stringify(await logOf('ring'));
    check('nothing the card says is anywhere in what the host holds: no title, no word of the text', !/First card|Hello ring|second paragraph|sentences/.test(logText));
    let nodeR = await readNode('ring');
    check('a second reader applies it: nothing disputed, a post may be made, and the length of the log is the number the host gave the post', nodeR.info().disputed.length === 0 && nodeR.canPost() === true && nodeR.info().seq === seq0 + 1, nodeR.info());

    // ---- a reply, and another member's post --------------------------------------------------------------------------------------------------------
    phase = 'H';
    p1 = keoCall(frame, 'cx.post', { address: 'HTTP://' + H.host.toUpperCase() + '/c/Ring/', card: card('Thanks for coming', { replyTo: { id: post1.id } }) }); q = await ask(true); r = await p1;
    answers.push(r);
    entry = await lastEntry('ring');
    check('a reply, typed with another spelling of the address, says in the question that it answers an earlier post and names the address as the shell read it, and is posted', r.ok && /answers an earlier post/.test(q.text) && q.title === 'Post to ' + H.host + '/c/ring?' && r.r.address === H.host + '/c/ring' && r.r.seq === post1.seq + 1, [r, q.title, q.text]);
    check('the id of the post it answers is inside the seal and nowhere in what the host holds', (await openEntry('ring', entry, eKey2, 2, DID)).replyTo.id === post1.id && !JSON.stringify(entry).includes(post1.id.slice(0, 20)), entry.msg.hello.body);
    const eCard = await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('From the member, by Node'));
    await send('ring', E, 'post', eCard);
    nodeR = await readNode('ring');
    check('the real host takes a post sealed by Node for the same epoch, as it takes the page\'s, and nothing is disputed', nodeR.info().disputed.length === 0 && nodeR.info().seq === post1.seq + 2, nodeR.info());

    // ---- a post in a constellation that is NOT private: in the clear, with a question that says so ---------------------------------------------------
    phase = 'H2';
    await sleep(noWait);
    const pub = card('Hello world, in the open.', { title: 'A public card' });
    const sc0 = await signCount(), pseq0 = (await summary('garden')).seq;
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/garden', card: pub });
    q = await ask(false); r = await p1;
    check('the question for a constellation that is not private says so: not sealed, readable by anybody who can reach the host, cannot be taken back; it names the title and the first words and the passkey', q.title === 'Post to ' + H.host + '/c/garden?' && /public constellation/.test(q.text) && /NOT sealed/.test(q.text) && /anybody who can reach that host can read it/.test(q.text) && /cannot be taken back/.test(q.text) && /A public card/.test(q.text) && /Hello world, in the open./.test(q.text) && /passkey is asked at most once/.test(q.text) && !/key only the members/.test(q.text), q);
    check('a "no" posts nothing and asks the authenticator for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('garden')).seq === pseq0 && (await signCount()) === sc0, r);
    await sleep(noWait);
    const pposts0 = posts().length;
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/garden', card: pub }); await ask(true); r = await p1;
    answers.push(r);
    check('a "yes" posts: the address, the id and the number, one POST to the events route of that name, and the authenticator was not asked', r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq']) && r.r.seq === pseq0 + 1 && eq(posts().slice(pposts0).map((x) => x.replace(origin, '')), ['POST /c/garden/events']) && (await signCount()) === sc0, [r, posts().slice(pposts0)]);
    entry = await lastEntry('garden');
    check('the host holds a post by the identity of the page with the body { kind: card, card } and the card as posted, readable by anybody', entry.msg.hello.type === 'post' && entry.msg.hello.did === DID && eq(Object.keys(entry.msg.hello.body), ['kind', 'card']) && eq(entry.msg.hello.body.card, pub) && /Hello world, in the open/.test(JSON.stringify(await logOf('garden'))), entry.msg.hello.body);
    nodeR = await readNode('garden');
    check('a second reader takes it as a public card by that identity, nothing disputed', nodeR.info().disputed.length === 0 && nodeR.cards().length === 1 && nodeR.cards()[0].author === DID && nodeR.cards()[0].id === r.r.id && nodeR.posts().length === 0, nodeR.cards());
    const gfeed = await keoCall(frame, 'cx.feed', { address: H.host + '/c/garden' });
    check('the page reads its own public post back through the feed, with its author and title', gfeed.ok && gfeed.r.postcards.length === 1 && gfeed.r.postcards[0].objId === r.r.id && gfeed.r.postcards[0].envelope.did === DID && gfeed.r.postcards[0].envelope.state.title === 'A public card', gfeed);
    r = await keoCall(frame, 'cx.post', { address: H.host + '/c/garden', card: card('') });
    check('a card with no words is refused by the page before any question, with no request', r.ok === false && !(await questionUp()) && posts().length === pposts0 + 1, r);

    // ---- the size cap: the real host's -----------------------------------------------------------------------------------------------------------------
    phase = 'I';
    const sized = (n) => { const c = card('a'.repeat(18000)); c.doc.content.push(para('b'.repeat(n))); return c; };
    const sizeOf = (c) => { try { return PX.toBytes(c).length; } catch (e) { if (e.code === 'too-big') return Infinity; throw e; } };
    let lo = 1, hi = 19000;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (sizeOf(sized(mid)) <= PX.MAX_POST_BYTES) lo = mid; else hi = mid - 1; }
    const atCap = sized(lo), over = sized(lo + 1);
    check('(setup) a card of exactly the cap, and one a byte over, are built', sizeOf(atCap) === 32000 && PX.cardError(over) === null && sizeOf(over) === Infinity, [sizeOf(atCap)]);
    const bOver = posts().length;
    r = await keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: over });
    check('a card a byte over the cap is refused in words by the page, with no question and no request', r.ok === false && /too long to send/.test(r.e) && !(await questionUp()) && posts().length === bOver, r);
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: atCap }); await ask(true); r = await p1;
    answers.push(r);
    check('a card of exactly 32,000 bytes is taken by the real host', r.ok && r.r.seq === post1.seq + 3, r);
    entry = await lastEntry('ring');
    check('Node opens it, to a card of exactly that size', eq(await openEntry('ring', entry, eKey2, 2, DID), JSON.parse(Buffer.from(PX.toBytes(atCap)).toString())), 'compared');

    // ---- the log moves while the question is open: the host refuses, in its words, and nothing is kept ------------------------------------------
    phase = 'J';
    await sleep(noWait);
    const seqS = (await summary('ring')).seq, putsBefore = await keysOf(cxOf.ring);
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('sealed under a key that is about to be old') });
    await waitQuestion();
    await send('ring', S, 'member-join', {});        // somebody joins while the question is on the screen: a key change is now due
    await answer(true); r = await p1;
    check('the host refuses the post in its own words (the key was not renewed since somebody came), and the person is told', r.ok === false && /key has not been renewed/.test(r.e), r);
    check('nothing was added to the log by it, and the page\'s keys are as they were', (await summary('ring')).seq === seqS + 1 && eq(await keysOf(cxOf.ring), putsBefore), [(await summary('ring')).seq, seqS]);
    nodeR = await readNode('ring');
    check('a second reader sees the join and a key change due, and the refused post is nowhere', nodeR.plan().due === true && nodeR.plan().reason === 'add' && eq(nodeR.plan().sealedTo, [S.did]) && nodeR.info().disputed.length === 0, nodeR.plan());
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/ring' }); await ask(true); r = await p1;
    check('(setup) the owner gives the new key (epoch 3)', r.ok && r.r.reason === 'add', r);
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('sealed under the new key') }); await ask(true); r = await p1;
    answers.push(r);
    check('the same act then goes through', r.ok && r.r.seq === seqS + 3, r);
    entry = await lastEntry('ring');
    const sKey3 = await keyFor('ring', S, 3);
    check('it is sealed under epoch 3 and Node opens it with the key the NEW member\'s copy gives, equal to the page\'s', entry.msg.hello.body.sealed.epoch === 3 && hex(sKey3) === (await keysOf(cxOf.ring))[3] && (await openEntry('ring', entry, sKey3, 3, DID)).doc.content[0].content[0].text === 'sealed under the new key');
    check('the old key does not open it', (await PX.openPost(entry.msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 }).then(() => 'opened', (e) => e.code)) === 'wrong-epoch');

    // ---- the passkey, counted: a fresh sign-in, then the first post, then the next ------------------------------------------------------------------
    phase = 'K';
    await page.evaluate(() => window.keoIdentity.signOut());
    const rIn = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session })), DID);
    await inPage(page, () => window.keoIdentity.whenGroupKeys());
    check('(setup) signed out and in again: this session holds no certificate for the host yet', rIn.ok && rIn.r.session === true, rIn);
    await sleep(noWait);
    let c0 = await signCount();
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('first write of a session') }); await ask(true); r = await p1;
    const promptsFirst = (await signCount()) - c0;
    answers.push(r);
    note('passkey assertions asked for the first post of a session: ' + promptsFirst);
    const wantCert = ((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1;   // two for an identity with post-quantum keys (the first prompt unlocks the secret)
    check('the first post of a session is taken, and asks the authenticator exactly once (twice with post-quantum keys) for the certificate that names this host', r.ok && promptsFirst === wantCert, [r, promptsFirst, wantCert]);
    await sleep(noWait);
    c0 = await signCount();
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('second write of a session') }); await ask(true); r = await p1;
    const promptsNext = (await signCount()) - c0;
    answers.push(r);
    note('passkey assertions asked for the next post: ' + promptsNext);
    check('the next post asks the authenticator for nothing', r.ok && promptsNext === 0, [r, promptsNext]);
    entry = await lastEntry('ring');
    check('it is by the same identity under the same epoch, and Node opens it', (await openEntry('ring', entry, sKey3, 3, DID)).doc.content[0].content[0].text === 'second write of a session');

    // ---- what the page did to the host, and what the world was told ----------------------------------------------------------------------------
    phase = 'L';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x);
    check('the page made only GETs and POSTs of events to the host (no other kind of request, no other route)', own.length > 0 && own.every(okReq), own.filter((x) => !okReq(x)));
    const regReqs = outside.filter((x) => x.indexOf(regOrigin) >= 0);
    check('nothing went anywhere but the host (no request from the shell page to another origin), except the one claim on the registrar host: a POST of the claim and nothing more', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(regOrigin) >= 0) && regReqs.filter((x) => /^POST /.test(x)).length === 1 && regReqs.every((x) => /\/handles\b|\.well-known|^GET [^ ]*\/registration$/.test(x)), [outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(regOrigin) < 0), regReqs]);
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed hold addresses, post ids and numbers: no DID, no constellation id, no key', answers.length >= 6 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(cx|key|copies|did|sealed)"/.test(txt), txt.slice(0, 300));
    const bad2 = [];
    for (const n of ['ring', 'garden', 'nokey', 'stranger']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every constellation the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
