// THE NEXT EVENT OF A PRIVATE CONSTELLATION (cx.eventset, cx.rsvp, and the `event` of cx.feed) IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL
// keo-server host started on a loopback port by this test (the host's own code, from the sibling repository): shell/shell.js (the two ops, the question put EVERY time for the event and
// ONCE for a constellation and sign-in for answers, `rsvpGranted`), shell/keo-cxwrite.js `eventSet` and `rsvp` (the words made into SEALED posts, the refusals before the question, the
// rate), shell/keo-cxview.js (the words of the two questions, `eventWhen`), shell/keo-cxfeed.js (`eventState` and `eventView`: which entry is the event, whose answers count) and
// shell/keo-cxpost.js (the kinds 'event' and 'rsvp'). The page makes its own identity and a private constellation it owns; another person (Node, real identity logs, the hand-written signing
// of tests/cxlog-fixtures.js) is an ordinary member who answers, and who also tries to set an event (which readers must ignore: only an owner or an admin counts, by the role the host saw).
//
// What it shows: the files are in the package; nobody signed in is refused; what cannot be done (an address that is a webID, no or too long a title, a time that is not a time or has passed,
// a constellation that is not private, one the person is not in, one the host does not hold, an id that is not an event's, taking away with no event named, answering with no event or a
// wrong word) is refused in words with NO question and NO POST; the first event puts the shell's question (its words checked), a "no" sends nothing and asks the authenticator nothing, a
// "yes" sends ONE POST and the host holds a sealed post with not one word of the event in its log, which Node opens, as the page's identity, to exactly that event; cx.feed carries `event`
// with the card's fields (id, title, startsAt, location, attendees, attendeeCount, maybeCount, myRsvp) and a post is no row of the reel; a member's answer made in Node is counted; the page's
// own first answer asks (naming the event, its time and the answer) and the next ones do not; the latest answer of each person decides; the people going (and nobody else) are handed out as
// pictures to draw; an event or an edit by an ordinary member is ignored; an edit that names the event keeps the answers and its question says how many; an edit that names another event
// and a new event while one stands are refused before the question; taking the event away asks (a red Remove event) and the answers to it do not come back with a new event; an answer to
// the removed event is refused; a new sign-in asks again; at most ten answers a minute go from one device; the only requests the page makes to the host are GETs and POSTs of events; every log
// reads to the end by a second reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxevent-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. A declined question is not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, anything DRAWN (tests/keo-lounge-event-ui-test.js draws it), an event set by
// an ADMIN through the page (an admin is tested against real logs in tests/keo-cxfeed-test.js and tests/keo-cxwrite-test.js), a constellation of more than a few people, a day's limit of
// 100 answers (the number is read from the code, not run), a clock moved forward.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxevent-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const errors = [];

// the same words the card writes, made another way (the platform's own formatter, for the weekday), so the check does not only compare the code with itself
const dayName = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const FUT = '2099-06-01T18:00:00+00:00', FUT_WORDS = dayName(2099, 6, 1) + ', Jun 1, 2099 at 6 PM +00';
const FUT2 = '2099-07-02T09:30:00-07:00', FUT2_WORDS = dayName(2099, 7, 2) + ', Jul 2, 2099 at 9:30 AM -07';
const FUT3 = '2099-09-15T20:00:00+02:00', FUT3_WORDS = dayName(2099, 9, 15) + ', Sept 15, 2099 at 8 PM +02';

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

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['keo-cxpost.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxview.js', 'keo-hostclient.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxe-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxWrite.eventSet === 'function' && typeof window.keoCxWrite.rsvp === 'function' && typeof window.keoCxPost.sealEvent === 'function' &&
      typeof window.keoCxPost.sealRsvp === 'function' && typeof window.keoCxViewLogic.eventSetText === 'function' && typeof window.keoCxFeed.eventNow === 'function') && errors.filter((e) => !world(e)).length === 0, errors);

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const readQuestion = () => page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent,
      yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent, yesClass: document.querySelector('#keo-confirm button[data-ans="yes"]').className }));
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); const q = await readQuestion(); await answer(yes); return q; };
    const noWait = 10500;
    // like `ask`, but says so (null) when no question comes within 8 seconds, so a missing question is a named failure and not a test that stops; the call is left to finish
    const askMaybe = async (yes) => {
      const shown = await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 8000 }).then(() => true, () => false);
      if (!shown) return null;
      const q = await readQuestion(); await answer(yes); return q;
    };

    const feedOf = async (name) => { const o = await keoCall(frame, 'cx.feed', { address: H.host + '/c/' + name, limit: 50 }); return o.ok ? o.r : { error: o.e }; };
    // the shell keeps what it read for five seconds; what Node posted is seen after that (a post of the page's own drops it)
    const freshFeed = async (name) => { await sleep(5500); return feedOf(name); };
    const setEvent = (name, a) => keoCall(frame, 'cx.eventset', Object.assign({ address: H.host + '/c/' + name }, a));
    const rsvp = (name, event, what) => keoCall(frame, 'cx.rsvp', { address: H.host + '/c/' + name, event, what });

    // nobody is signed in
    let r = await keoCall(frame, 'cx.eventset', { address: 'example.com/c/garden', title: 'x', start: FUT });
    check('with nobody signed in cx.eventset is refused with "Sign in", and no question is put', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);
    r = await keoCall(frame, 'cx.rsvp', { address: 'example.com/c/garden', event: 'a'.repeat(43), what: 'going' });
    check('with nobody signed in cx.rsvp is refused with "Sign in" too', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Organiser' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- a real host, and another person ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxe-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E } = people;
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
    const ringA = () => H.host + '/c/ring';

    phase = 'D';
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: ringA() }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes a constellation that is not private', r.ok && r.r.sealed === false, r);
    await send('stranger', O, 'genesis', { name: 'stranger', host: H.host, policy: { join: 'open', sealed: true } });
    const m1 = await ep.makeEpoch({ space: cxOf.stranger, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did: O.did, encryption: O.state.encryption }] });
    await send('stranger', O, 'epoch', m1.body, m1.copies);
    let feed = await feedOf('ring');
    check('a private constellation with no event: the feed carries event: null (a shell that keeps events says so) and the space has no word of it', feed.event === null && feed.postcards.length === 0 && !('event' in (feed.space || {})), [feed.event, feed.space]);
    const gfeed = await feedOf('garden');
    check('a constellation that is not private carries no event member at all', gfeed.postcards !== undefined && !('event' in gfeed), Object.keys(gfeed));

    // ---- what cannot be done: no question, no POST ---------------------------------------------------------------------------------------------
    phase = 'E';
    const p0 = posts().length, c0 = await signCount();
    const ok1 = { title: 'Seed swap', start: FUT };
    const evCases = [
      ['an address that is a webID', { address: 'maya@example.com', title: 'x', start: FUT }, /webID/],
      ['no title', { start: FUT }, /Give a title/], ['a title of 81 characters', { title: 'x'.repeat(81), start: FUT }, /at most 80 characters, and this has 81/],
      ['a place of 121 characters', { title: 'x', start: FUT, where: 'y'.repeat(121) }, /at most 120 characters/], ['no time', { title: 'x' }, /Give the date and time/],
      ['a time that is not a time', { title: 'x', start: 'tomorrow' }, /Give the date and time/], ['a time that has passed', { title: 'x', start: '2001-01-01T10:00:00+00:00' }, /already passed/],
      ['a change that names something that is not an id', { title: 'x', start: FUT, of: 'abc' }, /not the id of an event/], ['taking away with no event named', { remove: true }, /Say which event/],
      ['a constellation that is not private', { address: H.host + '/c/garden', title: 'x', start: FUT }, /only kept in a private constellation/],
      ['a private constellation the person is not in', { address: H.host + '/c/stranger', title: 'x', start: FUT }, /Only a member of/],
      ['a constellation the host does not hold', { address: H.host + '/c/ghost', title: 'x', start: FUT }, /has no constellation named ghost/],
      ['a change when there is no event', { title: 'x', start: FUT, of: 'A'.repeat(43) }, /changed since you opened it/]
    ];
    const caseOut = [];
    for (const [what, a, re] of evCases) { const o = await keoCall(frame, 'cx.eventset', Object.assign({ address: ringA() }, a)); caseOut.push([what, o.ok === false && re.test(o.e) && !(await questionUp()), o.e]); }
    check('thirteen requests to set an event that cannot be made are each refused in their own words, with no question', caseOut.every((x) => x[1]), caseOut.filter((x) => !x[1]));
    const rsCases = [
      ['an answer that is not one', { address: ringA(), event: 'a'.repeat(43), what: 'yes' }, /not an answer/], ['no event named', { address: ringA(), what: 'going' }, /not the id of an event/],
      ['an id that is not an event\'s', { address: ringA(), event: 'abc', what: 'going' }, /not the id of an event/], ['an event when there is none', { address: ringA(), event: 'a'.repeat(43), what: 'going' }, /There is no next event to answer/],
      ['a constellation that is not private', { address: H.host + '/c/garden', event: 'a'.repeat(43), what: 'going' }, /only kept in a private constellation/],
      ['a private constellation the person is not in', { address: H.host + '/c/stranger', event: 'a'.repeat(43), what: 'going' }, /Only a member of/],
      ['a constellation the host does not hold', { address: H.host + '/c/ghost', event: 'a'.repeat(43), what: 'going' }, /has no constellation named ghost/]
    ];
    const rsOut = [];
    for (const [what, a, re] of rsCases) { const o = await keoCall(frame, 'cx.rsvp', a); rsOut.push([what, o.ok === false && re.test(o.e) && !(await questionUp()), o.e]); }
    check('seven requests to answer that cannot be made are each refused in their own words, with no question', rsOut.every((x) => x[1]), rsOut.filter((x) => !x[1]));
    check('...and not one POST was sent for any of them, and the authenticator was asked for nothing', posts().length === p0 && (await signCount()) === c0, [posts().slice(p0), (await signCount()) - c0]);

    // ---- the first event: the question, a "no", a "yes" -------------------------------------------------------------------------------------------------
    phase = 'F';
    const seq0 = (await summary('ring')).seq;
    await sleep(noWait);
    p1 = setEvent('ring', { title: '  Seed   swap ', start: FUT, where: 'Elm Street hall' });
    let q = await ask(false); r = await p1;
    check('the question names the constellation, the title in quotes, the time in the event\'s own words and the place; it says sealed, who reads it, what the host sees, that there are no answers yet and how often the passkey is asked; the button says Save event and is green',
      q.title === 'Set the next event of ' + ringA() + '?' && q.yes === 'Save event' && /safe/.test(q.yesClass) && q.text.indexOf('keo sets the next event of ring to: "Seed swap", ' + FUT_WORDS + ', at "Elm Street hall".') >= 0 &&
      /sealed with the key only the members of ring hold/.test(q.text) && /the host [^ ]+ sees that you posted, when, and how long it is, and not what it says/.test(q.text) && /It starts with no answers\./.test(q.text) && /at most once \(twice if your identity has quantum-safe keys\)/.test(q.text) &&
      !/did:keo/.test(q.text), q);
    check('a "no" is refused in words, nothing was posted, and the authenticator was asked for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('ring')).seq === seq0 && (await signCount()) === c0, r);
    await sleep(noWait);
    const posts0 = posts().length;
    p1 = setEvent('ring', { title: '  Seed   swap ', start: FUT, where: 'Elm Street hall' }); q = await askMaybe(true); r = await p1;
    check('after a "no" the next ask puts the question again', q !== null && /^Set the next event of /.test(q.title), q);
    check('a "yes" sets it: the answer is the address, the id and the number, and nothing else', r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq']) && r.r.address === ringA() && /^[A-Za-z0-9_-]{43}$/.test(r.r.id) && r.r.seq === seq0 + 1, r);
    const EV1 = r.ok ? r.r.id : null;
    check('exactly one POST was made, to the events route of that name, and the authenticator was not asked (the certificate for this host was already held)', eq(posts().slice(posts0).map((x) => x.replace(origin, '')), ['POST /c/ring/events']) && (await signCount()) === c0, [posts().slice(posts0), (await signCount()) - c0]);
    let entry = await lastEntry('ring');
    check('the host\'s last entry is a post by the page\'s identity with the id the answer gave, a sealed body for epoch 2 and nothing else in it', entry.msg.hello.type === 'post' && entry.msg.hello.did === DID && entry.receipt.event === EV1 && eq(Object.keys(entry.msg.hello.body).sort(), ['kind', 'sealed']) && entry.msg.hello.body.kind === 'sealed', entry.msg.hello.body);
    check('Node opens it with the key the OTHER member\'s copy gives, as the page\'s identity, to exactly that event: the white space tidied, the time as given', eq(await openAnyEntry('ring', entry, eKey2, 2, DID), { event: { title: 'Seed swap', start: FUT, where: 'Elm Street hall' } }));
    check('it does not open as another author', (await openAnyEntry('ring', entry, eKey2, 2, E.did).then(() => 'opened', (e) => e.code)) === 'damaged');
    check('nothing of it is in the clear in the host\'s log: not the title, not the place, not the year, and the body names no kind but "sealed"', !/Seed|Elm Street|2099/.test(JSON.stringify(entry)) && !/event|rsvp/.test(JSON.stringify(entry.msg.hello.body)), entry.msg.hello.body);
    let nodeR = await readNode('ring');
    check('a second reader applies it: nothing disputed, the constellation can still be posted to, and the entry is kept with the role OWNER', nodeR.info().disputed.length === 0 && nodeR.canPost() === true && nodeR.posts().filter((p) => p.role === 'owner' && p.author === DID).length === 1, nodeR.posts().map((p) => p.role));
    feed = await feedOf('ring');
    check('cx.feed carries the event with the card\'s fields: id (the number that answers and edits must name), title, startsAt, location, nobody going, nobody maybe, no answer of mine', eq(feed.event, { id: EV1, title: 'Seed swap', startsAt: FUT, location: 'Elm Street hall', attendees: [], attendeeCount: 0, maybeCount: 0, myRsvp: null }), feed.event);
    check('the event is no row of the reel, the reel\'s note says nothing of it, and the shell counts it as nothing broken or waiting', feed.postcards.length === 0 && !/event|left out|under a key/i.test(feed.text || ''), [feed.postcards.length, feed.text]);
    const one = await keoCall(frame, 'cx.card', { address: ringA(), id: EV1 });
    check('one card (cx.card) refuses the event in words that say it is not a postcard', one.ok === false && /not a postcard/.test(one.e), one);

    // ---- an answer by another member, and the page's own --------------------------------------------------------------------------------------------
    phase = 'G';
    await send('ring', E, 'post', await PX.sealRsvp(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { event: EV1, what: 'going' }));
    feed = await freshFeed('ring');
    check('the member\'s answer, made in Node, is counted: one going, whose identity is handed out to draw their picture, and none of mine', eq(feed.event.attendees, [E.did]) && feed.event.attendeeCount === 1 && feed.event.maybeCount === 0 && feed.event.myRsvp === null, feed.event);
    await sleep(noWait);
    const seqG = (await summary('ring')).seq, cG = await signCount();
    p1 = rsvp('ring', EV1, 'maybe');
    q = await ask(false); r = await p1;
    check('the page\'s first answer asks: the question names the constellation, the event, its time and the answer in words, the others\' and the host\'s part, "until you sign out", and the passkey; the button is green and says Allow answers',
      q.title === 'Answer events in ' + ringA() + '?' && q.yes === 'Allow answers' && /safe/.test(q.yesClass) && q.text.indexOf('You are answering "Seed swap" (' + FUT_WORDS + ') with: Maybe.') >= 0 && /The other members will see how you answered; the host sees only that you posted, when, and how long it is/.test(q.text) &&
      /you will not be asked again for ring until you sign out/.test(q.text) && /quantum-safe keys/.test(q.text), q);
    check('a "no" is refused in words, nothing was posted, and the authenticator was asked for nothing', r.ok === false && /Not sent: it was not confirmed/.test(r.e) && (await summary('ring')).seq === seqG && (await signCount()) === cG, r);
    await sleep(noWait);
    const posts1 = posts().length;
    p1 = rsvp('ring', EV1, 'maybe'); q = await askMaybe(true); r = await p1; answers.push(r);
    check('after a "no" it asks again (a "no" grants nothing); a "yes" sends one answer: the address, the id, the number and the word, and nothing else', q !== null && r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq', 'what']) && r.r.what === 'maybe' && r.r.seq === seqG + 1 && posts().length === posts1 + 1, [r, q && q.title]);
    entry = await lastEntry('ring');
    check('Node opens it, as the page\'s identity, to an answer that names the event by the id the feed gave', eq(await openAnyEntry('ring', entry, eKey2, 2, DID), { rsvp: { event: EV1, what: 'maybe' } }) && !/maybe|rsvp/.test(JSON.stringify(entry.msg.hello.body)));
    feed = await feedOf('ring');     // at once: an answer of the page's own drops what was read
    check('a read right after the answer shows it: the member going, the page maybe, and mine says maybe', eq(feed.event.attendees, [E.did]) && feed.event.attendeeCount === 1 && feed.event.maybeCount === 1 && feed.event.myRsvp === 'maybe', feed.event);
    const posts2 = posts().length;
    r = await rsvp('ring', EV1, 'going'); answers.push(r);
    check('the next answer in the same constellation asks nothing and is one POST', r.ok && r.r.what === 'going' && !(await questionUp()) && posts().length === posts2 + 1 && (await signCount()) === cG, [r, posts().length - posts2]);
    feed = await feedOf('ring');
    check('the latest answer of the page decides: going now, maybe gone; the two going are in the order they answered; mine says going', eq(feed.event.attendees, [E.did, DID]) && feed.event.attendeeCount === 2 && feed.event.maybeCount === 0 && feed.event.myRsvp === 'going', feed.event);
    await send('ring', E, 'post', await PX.sealRsvp(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { event: EV1, what: 'not_going' }));
    feed = await freshFeed('ring');
    check('the member changes to not going: the count drops and their identity is no longer handed out (nobody who is not going is)', eq(feed.event.attendees, [DID]) && feed.event.attendeeCount === 1 && feed.event.maybeCount === 0 && feed.event.myRsvp === 'going' && !JSON.stringify(feed.event).includes(E.did), feed.event);

    // ---- what a member cannot do ----------------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    await send('ring', E, 'post', await PX.sealEvent(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { title: 'MEMBER EVENT', start: FUT2 }));
    await send('ring', E, 'post', await PX.sealEvent(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { title: 'MEMBER EDIT', start: FUT2, of: EV1 }));
    feed = await freshFeed('ring');
    check('an event, and an edit of the event, posted by an ordinary member are ignored: the event is as it was, with its answers', feed.event.title === 'Seed swap' && feed.event.id === EV1 && feed.event.attendeeCount === 1 && feed.event.myRsvp === 'going', feed.event);
    check('...and they count as nothing broken or waiting and are not rows of the reel', feed.postcards.length === 0 && !/left out|under a key|could not/i.test(feed.text || ''), feed.text);
    nodeR = await readNode('ring');
    check('the reader keeps those two entries as a MEMBER\'s (the host took them: it cannot tell what they are)', nodeR.info().disputed.length === 0 && nodeR.posts().filter((p) => p.role === 'member').length >= 2, nodeR.posts().map((p) => p.role));

    // ---- an edit keeps the answers; a stale one and a second event are refused ----------------------------------------------------------------------------------
    phase = 'I';
    const pI = posts().length;
    let o = await setEvent('ring', { title: 'x', start: FUT2, of: 'A'.repeat(43) });
    check('an edit that names another event is refused: it changed since the person opened it; no question, no POST', o.ok === false && /^The next event changed since you opened it\./.test(o.e) && !(await questionUp()) && posts().length === pI, o);
    o = await setEvent('ring', { title: 'A second one', start: FUT2 });
    check('a NEW event while one stands is refused and names it; no question, no POST', o.ok === false && /^Somebody has already set the next event \(Seed swap\)\./.test(o.e) && !(await questionUp()) && posts().length === pI, o);
    await sleep(noWait);
    p1 = setEvent('ring', { title: 'Seed swap (moved)', start: FUT2, where: 'Library', of: EV1 }); q = await ask(true); r = await p1;
    check('an edit asks "Change the next event", says it is the event\'s words and time as they will be kept, and that the one answer already given stays with it',
      q.title === 'Change the next event of ' + ringA() + '?' && q.yes === 'Save event' && q.text.indexOf('keo sets the next event of ring to: "Seed swap (moved)", ' + FUT2_WORDS + ', at "Library".') >= 0 && /The 2 answers already given stay with it\./.test(q.text), q);
    check('...and it goes through as one POST', r.ok && /^[A-Za-z0-9_-]{43}$/.test(r.r.id) && r.r.id !== EV1, r);
    entry = await lastEntry('ring');
    check('Node opens it to an event that names the one it edits', eq(await openAnyEntry('ring', entry, eKey2, 2, DID), { event: { title: 'Seed swap (moved)', start: FUT2, where: 'Library', of: EV1 } }));
    feed = await feedOf('ring');
    check('the feed gives the new words and time under the SAME id, and the answers are still there', eq(feed.event, { id: EV1, title: 'Seed swap (moved)', startsAt: FUT2, location: 'Library', attendees: [DID], attendeeCount: 1, maybeCount: 0, myRsvp: 'going' }), feed.event);

    // ---- taking it away, and a new one --------------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    await sleep(noWait);
    p1 = setEvent('ring', { remove: true, of: EV1 }); q = await ask(true); r = await p1;
    check('taking it away asks "Take away the next event", names it, says how many answers (two: the member\'s "can\'t go" is one too) stop showing, and the button says Remove event and is RED',
      q.title === 'Take away the next event of ' + ringA() + '?' && q.yes === 'Remove event' && !/safe/.test(q.yesClass) && /keo takes away the next event of ring, "Seed swap \(moved\)"\. The 2 answers to it stop showing\./.test(q.text), q);
    check('...and it goes through as one POST that Node opens to an event with nothing in it', r.ok && eq(await openAnyEntry('ring', await lastEntry('ring'), eKey2, 2, DID), { event: { none: true } }), r);
    feed = await feedOf('ring');
    check('the feed says there is none (null, not a missing field)', feed.event === null && !('error' in feed), feed);
    o = await setEvent('ring', { remove: true, of: EV1 });
    check('taking away an event that is already gone is refused as a change since the person opened it, with no question', o.ok === false && /changed since you opened it/.test(o.e) && !(await questionUp()), o);
    o = await rsvp('ring', EV1, 'going');
    check('an answer to the event that was taken away is refused in words, with no question', o.ok === false && /^There is no next event to answer\./.test(o.e) && !(await questionUp()), o);
    await send('ring', E, 'post', await PX.sealRsvp(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { event: EV1, what: 'going' }));
    await sleep(noWait);
    p1 = setEvent('ring', { title: 'Plant sale', start: FUT3 }); q = await ask(true); r = await p1;
    check('a new event asks "Set the next event" again, and says it starts with no answers', q.title === 'Set the next event of ' + ringA() + '?' && q.text.indexOf('"Plant sale", ' + FUT3_WORDS + '.') >= 0 && /It starts with no answers\./.test(q.text) && !/, at "/.test(q.text), q);
    const EV2 = r.ok ? r.r.id : null;
    feed = await freshFeed('ring');
    check('the new event has a new id, no place, and NONE of the answers to the old one, though the member answered it again after it was taken away', feed.event && feed.event.id === EV2 && EV2 !== EV1 && feed.event.title === 'Plant sale' && feed.event.location === '' && feed.event.attendeeCount === 0 && feed.event.maybeCount === 0 && feed.event.myRsvp === null, feed.event);
    await send('ring', E, 'post', await PX.sealRsvp(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { event: EV2, what: 'maybe' }));
    feed = await freshFeed('ring');
    check('an answer to the new event is counted', feed.event.maybeCount === 1 && feed.event.attendeeCount === 0, feed.event);

    // ---- a new sign-in asks again -----------------------------------------------------------------------------------------------------------------------------
    phase = 'K';
    await page.evaluate(() => window.keoIdentity.signOut());
    const rIn = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((x) => ({ session: !!x.session })), DID);
    await inPage(page, () => window.keoIdentity.whenGroupKeys());
    check('(setup) signed out and in again', rIn.ok && rIn.r.session === true, rIn);
    await sleep(noWait);
    const cK = await signCount();
    p1 = rsvp('ring', EV2, 'going'); q = await askMaybe(true); r = await p1; answers.push(r);
    const prompts = (await signCount()) - cK;
    note('passkey assertions asked for the first answer of a session: ' + prompts);
    check('after a new sign-in the question is asked again, naming the new event, and the answer is sent', q !== null && r.ok && q.title === 'Answer events in ' + ringA() + '?' && /You are answering "Plant sale" \(/.test(q.text), [r, q && q.title]);
    check('the first write of the session asks the authenticator once, or twice for an identity with quantum-safe keys (measured, printed above), and the next none', (prompts === 1 || prompts === 2) && (await signCount()) - cK === prompts, prompts);

    // ---- how fast: at most ten answers a minute -----------------------------------------------------------------------------------------------------------------
    phase = 'L';
    const bL = posts().length, cL = await signCount();
    let sentL = 0, refusedL = null, qUpL = false;
    for (let i = 0; i < 20 && !refusedL; i++) {
      r = await rsvp('ring', EV2, ['going', 'maybe', 'not_going'][i % 3]);
      if (r.ok) { sentL++; answers.push(r); } else refusedL = r;
      if (await questionUp()) qUpL = true;
    }
    note('answers the page sent before it refused one (the ones sent in the last minute before this phase count too): ' + sentL);
    check('pressing again and again, the page refuses one within the eleventh press of the minute (ten at most, fewer because earlier ones in the minute count)', !!refusedL && sentL <= 10, [sentL, refusedL]);
    check('the refusal is in the shell\'s words and says how long to wait', !!refusedL && /^You are answering faster than this device sends\. Wait about \d+ seconds? and try again\.$/.test(refusedL.e), refusedL);
    check('no question came for any of those presses, and the authenticator was not asked', !qUpL && (await signCount()) === cL, [qUpL, (await signCount()) - cL]);
    await sleep(1500);
    check('the host holds exactly the answers that were sent, and none for the refused press', posts().length === bL + sentL, [posts().length - bL, sentL]);

    // ---- the permission to answer is asked for each constellation, not once for all of them --------------------------------------------------------------------
    phase = 'L2';
    await sleep(noWait);
    let pL = keoCall(frame, 'cx.create', { name: 'pond', host: H.host, join: 'open', sealed: true }); await ask(true); r = await pL;
    check('(setup) the page makes a second private constellation, with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    pL = setEvent('pond', { title: 'Pond day', start: FUT }); await ask(true); r = await pL;
    check('(setup) the owner sets the next event of the second constellation', r.ok, r);
    const feedP = await feedOf('pond');
    check('(setup) the feed of the second constellation gives the event', !!feedP.event && feedP.event.title === 'Pond day' && /^[A-Za-z0-9_-]{43}$/.test(feedP.event.id), feedP);
    pL = rsvp('pond', feedP.event && feedP.event.id, 'going'); q = await askMaybe(true); r = await pL;
    check('an answer in the second constellation asks again although answers in the first were allowed; the question names the second one', q !== null && q.title === 'Answer events in ' + H.host + '/c/pond?' && r.ok && r.r.what === 'going', [q, r]);
    if (r.ok) answers.push(r);
    const pL2 = posts().length;
    r = await rsvp('pond', feedP.event && feedP.event.id, 'maybe');
    check('...and the next answer there asks nothing', r.ok && !(await questionUp()) && posts().length === pL2 + 1, r);
    if (r.ok) answers.push(r);

    // ---- what the page did to the host, and what the world was told ---------------------------------------------------------------------------------------------
    phase = 'M';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x);
    check('the page made only GETs and POSTs of events to the host', own.length > 0 && own.every(okReq), own.filter((x) => !okReq(x)));
    check('nothing went anywhere but the host, except the one claim on the registrar host', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(regOrigin) >= 0) && outside.filter((x) => x.indexOf(regOrigin) >= 0 && /^POST /.test(x)).length === 1, outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(regOrigin) < 0));
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed to its writes hold addresses, ids, numbers and the word: no DID, no constellation id, no key', answers.length >= 5 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(cx|key|copies|did|sealed)"/.test(txt), txt.slice(0, 300));
    const lastFeed = JSON.stringify(await feedOf('ring'));
    check('the feed holds no key, no constellation id and no seal, and a DID only inside the list of the people going', !Object.values(cxOf).some((c) => lastFeed.indexOf(c) >= 0) && !/"(key|copies|sealed|epoch)"/.test(lastFeed), lastFeed.slice(0, 300));
    const bad2 = [];
    for (const n of ['ring', 'garden', 'stranger', 'pond']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every constellation the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
