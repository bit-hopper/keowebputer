// A REACTION (a star or a goose on a post, or taking it back) IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started
// on a loopback port by this test (the host's own code, from the sibling repository): the bridge op cx.react (shell/shell.js) with its question put ONCE for a constellation and a
// sign-in, shell/keo-cxwrite.js `react`, shell/keo-cxpost.js (sealReaction, openAny), the group key kept by shell/keo-epochkeys.js, and the counts handed on the rows of cx.feed,
// cx.card and cx.replies (shell/keo-cxfeed.js reactionsOf). The page makes its own identity and its own private constellation; another member (Node, real identity logs, the
// hand-written signing of tests/cxlog-fixtures.js) joins it, posts a card and reactions of its own, and opens what the page sealed with the key ITS copy opens to.
//
// What it shows: the files are in the package; nobody signed in is refused; what cannot be sent (a kind that is not star or goose, `on` that is not true or false, an id that is not
// one, a post the constellation does not hold, a constellation that is not private, one the person is not in) is refused in words with NO question and NO POST; the first reaction in a
// constellation puts the shell's question (words checked), a "no" sends nothing and asks the authenticator for nothing, a "yes" sends one POST and the host holds a sealed post that Node
// opens, as the page's identity, to exactly that reaction; the next reactions in the same constellation go straight through (no question, one POST each); another constellation asks
// again; a key change due refuses in words whatever was allowed; a fresh sign-in asks again; the host's log holds none of the words of a reaction; the feed and one card carry counts and
// the viewer's own yes or no, worked out from every member's latest, with a reaction to a post nobody holds counted nowhere; what the world is handed holds no DID, key or id of a
// constellation; the only requests the page makes to the host are GETs and POSTs of events; every log is read to the end by a second reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxreact-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator, a real network or TLS, anything DRAWN (no screen presses a star yet), a constellation of more than a few people, a reaction in a public constellation (refused).
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, a real host name, anything DRAWN (nothing draws a
// postcard in the page yet and nothing READS one: the reader is the next piece), that the real editor's output passes the card rules, attachments, a constellation
// of more than a few people, whether the signature of an author is post-quantum (the body's secrecy is: it is under a key that reached each member in an X-Wing copy).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxreact-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
  for (const f of ['keo-cxpost.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-hostclient.js', 'keo-epoch.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxpost.js after keo-epoch.js and before keo-cxwrite.js', at('keo-epoch.js') > 0 && at('keo-cxpost.js') > at('keo-epoch.js') && at('keo-cxpost.js') < at('keo-cxwrite.js'), [at('keo-epoch.js'), at('keo-cxpost.js'), at('keo-cxwrite.js')]);

  // ---- the browser -------------------------------------------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxr-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxPost === 'object' && ['cardError', 'excerpt', 'sealPost', 'openPost'].every((m) => typeof window.keoCxPost[m] === 'function') && typeof window.keoCxWrite.react === 'function' && typeof window.keoCxPost.sealReaction === 'function') && errors.filter((e) => !world(e)).length === 0, errors);

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const readQuestion = () => page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); const q = await readQuestion(); await answer(yes); return q; };
    const noWait = 10500;
    // like `ask`, but says so (null) when no question comes within 8 seconds, so a missing question is a named failure and not a test that stops; the call is left to finish
    const askMaybe = async (yes) => {
      const shown = await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 8000 }).then(() => true, () => false);
      if (!shown) return null;
      const q = await readQuestion(); await answer(yes); return q;
    };

    const feedRows = async (name) => { const o = await keoCall(frame, 'cx.feed', { address: H.host + '/c/' + name, limit: 50 }); return o.ok ? o.r : { error: o.e }; };
    const rowOf = (feed, id) => (feed.postcards || []).find((p) => p.objId === id);
    const react = (name, post, what, on) => keoCall(frame, 'cx.react', { address: H.host + '/c/' + name, post, what, on });

    // nobody is signed in
    let r = await keoCall(frame, 'cx.react', { address: 'example.com/c/garden', post: 'a'.repeat(43), what: 'star', on: true });
    check('with nobody signed in cx.react is refused with "Sign in", and no question is put', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Poster' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- a real host, and other people ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxr-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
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
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const posts = () => hostReqs().filter((x) => /^POST /.test(x));
    const keyFor = async (name, P, n) => {
      const rr = await readNode(name), e = rr.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    const openAnyEntry = async (name, entry, key, n, who) => PX.openAny(entry.msg.hello.body, key, { space: cxOf[name], author: who, epoch: n });
    const answers = [];

    // ---- a private constellation the page owns, a member, a card of the page's and a card of the member's -------------------------------------
    phase = 'D';
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/ring' }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring', card: card('The page\'s card', { title: 'Page card' }) }); await ask(true); r = await p1;
    check('(setup) the page posts a card', r.ok, r);
    const post1 = r.r;
    await send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('The member\'s card')));
    const post2id = (await lastEntry('ring')).receipt.event;
    check('(setup) the member posts a card, sealed by Node', /^[A-Za-z0-9_-]{43}$/.test(post2id) && post2id !== post1.id, post2id);
    p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes a constellation that is not private', r.ok && r.r.sealed === false, r);
    await send('stranger', O, 'genesis', { name: 'stranger', host: H.host, policy: { join: 'open', sealed: true } });
    const m1 = await ep.makeEpoch({ space: cxOf.stranger, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did: O.did, encryption: O.state.encryption }] });
    await send('stranger', O, 'epoch', m1.body, m1.copies);

    // ---- what cannot be sent: no question, no POST ---------------------------------------------------------------------------------------------
    phase = 'E';
    const p0 = posts().length;
    const ringA = H.host + '/c/ring', P1ID = post1.id;
    const cases = [
      ['a kind that is not star or goose', { address: ringA, post: P1ID, what: 'heart', on: true }, /not a reaction/],
      ['no kind', { address: ringA, post: P1ID, on: true }, /not a reaction/],
      ['`on` that is not true or false', { address: ringA, post: P1ID, what: 'star', on: 'yes' }, /put on or taken back/],
      ['an id that is not a post id', { address: ringA, post: 'nope', what: 'star', on: true }, /not the id of a post/],
      ['an address that is a webID', { address: 'maya@example.com', post: P1ID, what: 'star', on: true }, /webID/],
      ['a post this constellation does not hold', { address: ringA, post: 'b'.repeat(43), what: 'star', on: true }, /not in .*ring/],
      ['a constellation the host does not hold', { address: H.host + '/c/ghost', post: P1ID, what: 'star', on: true }, /has no constellation named ghost/],
      ['a private constellation the person is not in', { address: H.host + '/c/stranger', post: P1ID, what: 'star', on: true }, /Only a member of/],
      ['a constellation that is not private', { address: H.host + '/c/garden', post: P1ID, what: 'star', on: true }, /only kept in a private constellation/]
    ];
    const caseOut = [];
    for (const [what, a, re] of cases) { const o = await keoCall(frame, 'cx.react', a); caseOut.push([what, o.ok === false && re.test(o.e) && !(await questionUp()), o.e]); }
    check('nine requests that cannot be made are each refused in their own words, with no question', caseOut.every((x) => x[1]), caseOut.filter((x) => !x[1]));
    check('...and not one POST was sent for them', posts().length === p0, posts().slice(p0));

    // ---- the first reaction in a constellation: the question, a "no", a "yes" -------------------------------------------------------------------------
    phase = 'F';
    const seq0 = (await summary('ring')).seq, count0 = await signCount();
    await sleep(noWait);
    p1 = react('ring', post1.id, 'star', true);
    let q = await ask(false); r = await p1;
    check('the question says what is being allowed: this world, reactions, in this constellation, until sign-out, who sees what, and the passkey; it names no identity and offers Allow reactions', q.title === 'Let this world react in ' + ringA + '?' && q.yes === 'Allow reactions' && /star or a goose/.test(q.text) && /only the members of ring hold/.test(q.text) && /until you sign out/.test(q.text) && /other members will see that you reacted/.test(q.text) && /not be asked again/.test(q.text) && /at most once/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" is refused in words, nothing was posted, and the authenticator was asked for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('ring')).seq === seq0 && (await signCount()) === count0, r);
    await sleep(noWait);
    const posts0 = posts().length;
    p1 = react('ring', post1.id, 'star', true); q = await askMaybe(true); r = await p1;
    answers.push(r);
    check('after a "no" the next press asks again (a "no" grants nothing)', q !== null && /^Let this world react in /.test(q.title), q);
    check('a "yes" reacts: the answer is the address, the id, the number, what and on, and nothing else', r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'on', 'seq', 'what']) && r.r.address === ringA && /^[A-Za-z0-9_-]{43}$/.test(r.r.id) && r.r.seq === seq0 + 1 && r.r.what === 'star' && r.r.on === true, r);
    check('exactly one POST was made, to the events route of that name', eq(posts().slice(posts0).map((x) => x.replace(origin, '')), ['POST /c/ring/events']) && (await summary('ring')).seq === seq0 + 1, posts().slice(posts0));
    check('the authenticator was not asked: the certificate for this host was already held', (await signCount()) === count0, (await signCount()) - count0);
    let entry = await lastEntry('ring');
    check('the host\'s last entry is a post by the page\'s identity with the id the answer gave, a sealed body for epoch 2 and nothing else in it', entry.msg.hello.type === 'post' && entry.msg.hello.did === DID && entry.receipt.event === r.r.id && eq(Object.keys(entry.msg.hello.body).sort(), ['kind', 'sealed']) && entry.msg.hello.body.sealed.epoch === 2, entry.msg.hello);
    check('Node opens it with the key the OTHER member\'s copy gives, as the page\'s identity, to exactly that reaction', eq(await openAnyEntry('ring', entry, eKey2, 2, DID), { reaction: { post: post1.id, what: 'star', on: true } }));
    check('it does not open as another author', (await openAnyEntry('ring', entry, eKey2, 2, E.did).then(() => 'opened', (e) => e.code)) === 'damaged');
    check('nothing of it is in the clear in the host\'s log: not the post\'s id, not the word star', !JSON.stringify(entry).includes(post1.id.slice(0, 20)) && !/"star"|react/.test(JSON.stringify(entry.msg.hello.body)));
    let nodeR = await readNode('ring');
    check('a second reader applies it: nothing disputed and the constellation can still be posted to', nodeR.info().disputed.length === 0 && nodeR.canPost() === true);

    // ---- after a "yes" the next reactions go straight through -----------------------------------------------------------------------------------------
    phase = 'G';
    const posts1 = posts().length;
    r = await react('ring', post2id, 'goose', true); answers.push(r);
    check('a goose on the member\'s card goes through with NO question, as one POST', r.ok && r.r.what === 'goose' && !(await questionUp()) && posts().length === posts1 + 1, [r, posts().slice(posts1)]);
    check('Node opens it to that reaction', eq(await openAnyEntry('ring', await lastEntry('ring'), eKey2, 2, DID), { reaction: { post: post2id, what: 'goose', on: true } }));
    r = await react('ring', post1.id, 'star', false); answers.push(r);
    check('taking the star back is a reaction with on false, with no question', r.ok && r.r.on === false && !(await questionUp()), r);
    check('Node opens it to that', eq(await openAnyEntry('ring', await lastEntry('ring'), eKey2, 2, DID), { reaction: { post: post1.id, what: 'star', on: false } }));

    // ---- what the feed counts ----------------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    let feed = await feedRows('ring');
    check('the feed lists the two cards and no reaction; each row carries reactions (counts and mine)', feed.postcards && feed.postcards.length === 2 && feed.postcards.every((p) => p.reactions && eq(Object.keys(p.reactions).sort(), ['goose', 'mine', 'star'])), feed);
    check('the page\'s own card: its star was taken back, so none; the member\'s card has the page\'s goose, and mine says so', eq(rowOf(feed, post1.id).reactions, { star: 0, goose: 0, mine: { star: false, goose: false } }) && eq(rowOf(feed, post2id).reactions, { star: 0, goose: 1, mine: { star: false, goose: true } }), [rowOf(feed, post1.id), rowOf(feed, post2id)]);
    check('the feed says nothing of reactions in its note and counts none of them as broken or waiting', !/react|star|goose/i.test(feed.text || '') && !/left out|under a key/.test(feed.text || ''), feed.text);
    // the member reacts too (Node): a star on the page's card, a goose on the member's own, and a star on a post that is not in the log
    await send('ring', E, 'post', await PX.sealReaction(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { post: post1.id, what: 'star', on: true }));
    await send('ring', E, 'post', await PX.sealReaction(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { post: post2id, what: 'goose', on: true }));
    await send('ring', E, 'post', await PX.sealReaction(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { post: 'c'.repeat(43), what: 'star', on: true }));
    await sleep(5500);
    feed = await feedRows('ring');
    check('the member\'s reactions are counted next to the page\'s: one star on the page\'s card (not mine), two geese on the member\'s (one mine); the one to nothing is nowhere', eq(rowOf(feed, post1.id).reactions, { star: 1, goose: 0, mine: { star: false, goose: false } }) && eq(rowOf(feed, post2id).reactions, { star: 0, goose: 2, mine: { star: false, goose: true } }) && feed.postcards.length === 2, [rowOf(feed, post1.id).reactions, rowOf(feed, post2id).reactions]);
    // the page puts its star back and the member takes theirs away
    r = await react('ring', post1.id, 'star', true); answers.push(r);
    const soon = await feedRows('ring');      // at once, with no wait: a reaction drops what was read, so the very next read shows it
    check('a read right after a reaction shows it (the shell does not answer from what it read before): two stars, mine', eq(rowOf(soon, post1.id).reactions, { star: 2, goose: 0, mine: { star: true, goose: false } }), rowOf(soon, post1.id).reactions);
    await send('ring', E, 'post', await PX.sealReaction(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { post: post1.id, what: 'star', on: false }));
    await sleep(5500);
    feed = await feedRows('ring');
    check('the latest of each person decides: the page\'s star is back (mine) and the member\'s is gone: one star, mine', eq(rowOf(feed, post1.id).reactions, { star: 1, goose: 0, mine: { star: true, goose: false } }), rowOf(feed, post1.id).reactions);
    const one = await keoCall(frame, 'cx.card', { address: ringA, id: post1.id });
    check('one card (cx.card) carries the same counts', one.ok && eq(one.r.postcard.reactions, rowOf(feed, post1.id).reactions), one);
    const wire = JSON.stringify([feed.postcards.map((p) => p.reactions), one.r.postcard.reactions]);
    check('the counts hold no identity, no id and no key: only numbers and the person\'s own yes or no', !/did:keo/.test(wire) && !/[A-Za-z0-9_-]{43}/.test(wire) && !/"(ct|salt|suite|sealed)"/.test(wire), wire);
    nodeR = await readNode('ring');
    check('a second reader applies all of it, nothing disputed', nodeR.info().disputed.length === 0 && nodeR.posts().length === 10, [nodeR.info().disputed, nodeR.posts().length]);

    // ---- another constellation asks again; so does a new sign-in -------------------------------------------------------------------------------------
    phase = 'I';
    p1 = keoCall(frame, 'cx.create', { name: 'ring2', host: H.host, join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a second private constellation', r.ok && r.r.keyed === true, r);
    cxOf.ring2 = (await summary('ring2')).cx;
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.post', { address: H.host + '/c/ring2', card: card('A card in the second one') }); await ask(true); r = await p1;
    const r2post = r.r;
    await sleep(noWait);
    const bR2 = posts().length;
    // typed another way (capitals, a scheme, a closing slash): the question and the answer name the address as the shell parsed it
    p1 = keoCall(frame, 'cx.react', { address: 'HTTP://' + H.host.toUpperCase() + '/c/Ring2/', post: r2post.id, what: 'goose', on: true }); q = await askMaybe(true); r = await p1; answers.push(r);
    check('the first reaction in the SECOND constellation asks again, naming that one, and goes through', q !== null && r.ok && q.title === 'Let this world react in ' + H.host + '/c/ring2?' && posts().length === bR2 + 1 && r.r.address === H.host + '/c/ring2', [r, q && q.title]);
    const bAgain = posts().length;
    r = await react('ring', post2id, 'star', true); answers.push(r);
    check('...and the first constellation still does not ask', r.ok && !(await questionUp()) && posts().length === bAgain + 1, r);
    // ONE reaction a person a post: the page held a goose on the member's card (phase G) and has just put a star there, in ONE post; the goose no longer counts, the member's still does
    const swapped = await feedRows('ring');
    check('a star after the page\'s goose REPLACES it, read through the real bridge: one star (mine), only the member\'s goose left', eq(rowOf(swapped, post2id).reactions, { star: 1, goose: 1, mine: { star: true, goose: false } }), rowOf(swapped, post2id).reactions);
    // a key change is due in ring2: refused in words, with no question, though the grant is held
    await send('ring2', S, 'member-join', {});
    const bDue = posts().length;
    r = await react('ring2', r2post.id, 'star', true);
    check('with a key change due a reaction is refused in words, with no question and no POST, whatever was allowed before', r.ok === false && /must be renewed before anybody can react/.test(r.e) && !(await questionUp()) && posts().length === bDue, r);
    await page.evaluate(() => window.keoIdentity.signOut());
    const rIn = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session })), DID);
    await inPage(page, () => window.keoIdentity.whenGroupKeys());
    check('(setup) signed out and in again', rIn.ok && rIn.r.session === true, rIn);
    await sleep(noWait);
    let c0 = await signCount();
    p1 = react('ring', post1.id, 'goose', true); q = await askMaybe(true); r = await p1; answers.push(r);
    const prompts = (await signCount()) - c0;
    note('passkey assertions asked for the first reaction of a session: ' + prompts);
    check('after a new sign-in the question is asked again for the first constellation, and the reaction is taken', q !== null && r.ok && q.title === 'Let this world react in ' + ringA + '?', [r, q && q.title]);
    const wantCert = ((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1;   // two for an identity with post-quantum keys
    check('the first write of the session asks the authenticator exactly once (twice with post-quantum keys)', prompts === wantCert, [prompts, wantCert]);
    c0 = await signCount();
    r = await react('ring', post1.id, 'goose', false); answers.push(r);
    check('the next one asks nothing: no question and no passkey', r.ok && !(await questionUp()) && (await signCount()) === c0, r);

    // ---- how fast: at most twelve in a minute, per person and constellation, said in words before any question ---------------------------------------------
    phase = 'M';
    const bM = posts().length;
    c0 = await signCount();
    let sentM = 0, refusedM = null, qUpM = false;
    for (let i = 0; i < 20 && !refusedM; i++) {
      r = await react('ring', post1.id, 'star', i % 2 === 0);
      if (r.ok) sentM++; else refusedM = r;
      if (await questionUp()) qUpM = true;
    }
    note('reactions the page sent in this constellation before it refused one, with the ones sent in the last minute before this phase counted too: ' + sentM);
    check('pressing again and again, the page refuses one within the thirteenth press of the minute (twelve at most, fewer because earlier ones in the minute count)', !!refusedM && sentM <= 12, [sentM, refusedM]);
    check('the refusal is in the shell\'s words and says how long to wait', !!refusedM && /^You are reacting faster than this device sends\. Wait about \d+ seconds? and try again\.$/.test(refusedM.e), refusedM);
    check('no question came for any of those presses, and the authenticator was not asked', !qUpM && (await signCount()) === c0, [qUpM, (await signCount()) - c0]);
    await sleep(1500);
    check('the host holds exactly the reactions that were sent, and none for the refused press', posts().length === bM + sentM, [posts().length - bM, sentM]);
    r = await react('ring', post1.id, 'star', true);
    check('and the next press a moment later is refused the same way', r.ok === false && /reacting faster/.test(r.e) && posts().length === bM + sentM, r);

    // ---- what the page did to the host, and what the world was told -----------------------------------------------------------------------------------
    phase = 'L';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x);
    check('the page made only GETs and POSTs of events to the host', own.length > 0 && own.every(okReq), own.filter((x) => !okReq(x)));
    check('nothing went anywhere but the host, except the one claim on the registrar host', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(regOrigin) >= 0) && outside.filter((x) => x.indexOf(regOrigin) >= 0 && /^POST /.test(x)).length === 1, outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(regOrigin) < 0));
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed hold addresses, ids, numbers, what and on: no DID, no constellation id, no key', answers.length >= 8 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(cx|key|copies|did|sealed)"/.test(txt), txt.slice(0, 300));
    const bad2 = [];
    for (const n of ['ring', 'ring2', 'garden', 'stranger']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every constellation the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
