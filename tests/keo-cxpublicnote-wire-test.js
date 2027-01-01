// WHAT A PUBLIC CONSTELLATION SAYS ABOUT ITSELF, ITS NEXT EVENT AND THE ANSWERS TO IT (slice d of the quick info panel) IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call),
// against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository): shell/shell.js (cx.aboutset, cx.eventset and cx.rsvp, the
// questions), shell/keo-cxwrite.js (`aboutSet`, `eventSet` and `rsvp` sending a NOTE IN THE CLEAR to a constellation that is not private, and refusing first what the host would), shell/keo-cxview.js
// (the words), shell/keo-cxpost.js (`noteBody`, `noteError`), shell/keo-cxlog.js (the reader keeping notes with the author's role when the host took them) and shell/keo-cxfeed.js (the
// description and the event of a public constellation). The host's own rule (lib/clog.js: only an owner or an admin may write a description or an event; any member may answer) is met by the
// shell AND by Node posting straight to the host.
//
// What it shows: the files are in the package; the page makes a public open constellation (garden) and is its owner; another person (Node, real identity logs) is an ordinary member of it,
// and owns two more (commons, open, where the page is made an ordinary member by a real join; greenhouse, joined by invitation, where the page is nobody); what the shell refuses before any
// question or POST (an ordinary member's description or event, a person who is not a member's answer); a description: the question says it is NOT sealed, a "no" sends nothing and asks the
// authenticator nothing, a "yes" sends ONE POST and the host's log holds the words IN THE CLEAR as a note by the owner, which a second reader keeps with the role owner; cx.feed carries the
// words as `space.about`; an ordinary member's description and event posted by Node straight to the host are refused in the host's own words and change nothing; the page's event (the
// question, the clear log, the feed's `event`), an answer by Node and the page's own (the question says not sealed and asks once), an edit that keeps the answers, taking it away; a person who
// is not a member sees the constellation and its description and is refused an answer; a host too old to know the note ("That is not a post.") gives the shell's own sentence and changes nothing;
// the only requests made to the host are GETs and POSTs of events; every log reads to the end with nothing disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxpublicnote-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. A declined question is not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator, a real network or TLS, anything DRAWN (tests/keo-lounge-public-note-ui-test.js draws it), an ADMIN who is not the owner using the page (the role rule is
// tested against real logs in tests/keo-cxfeed-test.js, and by both readers in keo-server's tests/cxstate-agreement.test.js), an old host that really is old (the refusal is IMITATED by
// answering the page's POST in the browser with the host's words), a constellation of more than a few people.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxpublicnote-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const cl = sh('keo-cxlog.js'), PX = sh('keo-cxpost.js');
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

const dayName = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const FUT = '2099-06-01T18:00:00+00:00', FUT_WORDS = dayName(2099, 6, 1) + ', Jun 1, 2099 at 6 PM +00';
const FUT2 = '2099-07-02T09:30:00-07:00';
const ABOUT = 'Seeds and swaps for people who garden on balconies.';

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
  for (const f of ['keo-cxpost.js', 'keo-cxstate.js', 'keo-cxlog.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxview.js', 'keo-hostclient.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'pn-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  let oldHost = false;                 // while true, the page's POST of an event to garden is answered in the browser with the words an older host uses
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  await ctx.route((u) => { try { return /\/c\/garden\/events$/.test(new URL(u).pathname); } catch (e) { return false; } }, (route) => {
    const req = route.request();
    if (!oldHost) return route.continue();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 422, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: JSON.stringify({ ok: false, error: 'That is not a post.' }) });
  });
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxPost.noteBody === 'function' && typeof window.keoCxPost.noteError === 'function' &&
      typeof window.keoCxWrite.aboutSet === 'function' && typeof window.keoCxWrite.eventSet === 'function' && typeof window.keoCxWrite.rsvp === 'function') && errors.filter((e) => !world(e)).length === 0, errors);

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const readQuestion = () => page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent,
      yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent, yesClass: document.querySelector('#keo-confirm button[data-ans="yes"]').className }));
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); const q = await readQuestion(); await answer(yes); return q; };
    const askMaybe = async (yes) => {
      const shown = await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 8000 }).then(() => true, () => false);
      if (!shown) return null;
      const q = await readQuestion(); await answer(yes); return q;
    };
    const noWait = 10500;

    const addr = (name) => H.host + '/c/' + name;
    const feedOf = async (name) => { const o = await keoCall(frame, 'cx.feed', { address: addr(name), limit: 50 }); return o.ok ? o.r : { error: o.e }; };
    const freshFeed = async (name) => { await sleep(5500); return feedOf(name); };
    const setAbout = (name, text) => keoCall(frame, 'cx.aboutset', { address: addr(name), text });
    const setEvent = (name, a) => keoCall(frame, 'cx.eventset', Object.assign({ address: addr(name) }, a));
    const rsvp = (name, event, what) => keoCall(frame, 'cx.rsvp', { address: addr(name), event, what });

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Organiser' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- a real host, and other people ---------------------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'pn-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const trySend = async (name, P, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      return { status: res.status, ok: !!(res.ok && j && j.ok), j, id };
    };
    const send = async (name, P, type, body) => {
      const o = await trySend(name, P, type, body);
      if (!o.ok) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(o.j));
      if (type === 'genesis') cxOf[name] = o.id;
      return o.id;
    };
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
    const readNode = async (name) => { const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error); return rr.reader; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const lastEntry = async (name) => { const j = await logOf(name); return j.entries[j.entries.length - 1]; };
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const posts = () => hostReqs().filter((x) => /^POST /.test(x));
    const answers = [];

    phase = 'D';
    let p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes a constellation that is not private and is its owner', r.ok && r.r.sealed === false, r);
    cxOf.garden = (await summary('garden')).cx;
    await send('garden', E, 'member-join', {});
    await send('commons', O, 'genesis', { name: 'commons', host: H.host, policy: { join: 'open' } });
    await send('greenhouse', O, 'genesis', { name: 'greenhouse', host: H.host, policy: { join: 'invite' } });
    p1 = keoCall(frame, 'cx.join', { address: addr('commons') }); await ask(true); r = await p1;
    check('(setup) the page joins commons, which Node owns, as an ordinary member', r.ok, r);
    let feed = await feedOf('garden');
    check('a public constellation with nothing said: the feed says so (an empty description, event null), no postcards, the page is its owner', feed.error === undefined && feed.space && feed.space.about === '' && feed.event === null && feed.space.manage === true && feed.space.isPrivate === false && feed.postcards.length === 0, feed);
    const gfeed = await feedOf('commons');
    check('in commons the page is a member and not a manager: the same fields, manage false', gfeed.space && gfeed.space.member === true && gfeed.space.manage === false && gfeed.space.about === '' && gfeed.event === null, gfeed.space);

    // ---- what is refused before any question --------------------------------------------------------------------------------------------------------------------
    phase = 'E';
    const p0 = posts().length, c0 = await signCount();
    const cases = [
      ['an ordinary member\'s description', 'cx.aboutset', { address: addr('commons'), text: 'my words' }, /^Only an owner or an admin of \S+\/c\/commons may change what it says about itself\.$/],
      ['an ordinary member\'s event', 'cx.eventset', { address: addr('commons'), title: 'x', start: FUT }, /^Only an owner or an admin of \S+\/c\/commons may change its next event\.$/],
      ['a description of a constellation the person is not in', 'cx.aboutset', { address: addr('greenhouse'), text: 'x' }, /Only a member/],
      ['an event of a constellation the person is not in', 'cx.eventset', { address: addr('greenhouse'), title: 'x', start: FUT }, /Only a member/],
      ['an answer in a constellation the person is not in', 'cx.rsvp', { address: addr('greenhouse'), event: 'a'.repeat(43), what: 'going' }, /Only a member/],
      ['an answer when there is no event', 'cx.rsvp', { address: addr('garden'), event: 'a'.repeat(43), what: 'going' }, /There is no next event to answer/],
      ['a description over 300 characters', 'cx.aboutset', { address: addr('garden'), text: 'x'.repeat(301) }, /300/],
      ['a constellation the host does not hold', 'cx.aboutset', { address: addr('ghost'), text: 'x' }, /has no constellation named ghost/]
    ];
    const caseOut = [];
    for (const [what, op, a, re] of cases) { const o = await keoCall(frame, op, a); caseOut.push([what, o.ok === false && re.test(o.e) && !(await questionUp()), o.e]); }
    check('eight requests that cannot be made are each refused in their own words, with no question', caseOut.every((x) => x[1]), caseOut.filter((x) => !x[1]));
    check('...and not one POST was sent for any of them, and the authenticator was asked for nothing', posts().length === p0 && (await signCount()) === c0, [posts().slice(p0), (await signCount()) - c0]);

    // ---- a description: the question, a "no", a "yes" -----------------------------------------------------------------------------------------------------------
    phase = 'F';
    const seq0 = (await summary('garden')).seq;
    p1 = setAbout('garden', '  ' + ABOUT + '  ');
    let q = await ask(false); r = await p1;
    check('the question names the constellation and the words, says it is NOT sealed, that garden is public, that the host and anybody who can reach it can read it, that it cannot be taken back and how often the passkey is asked; the button is green',
      q.title === 'Change what ' + addr('garden') + ' says about itself?' && q.yes === 'Change it' && /safe/.test(q.yesClass) && q.text.indexOf('keo sets the description of garden to: "' + ABOUT + '".') >= 0 &&
      /It is NOT sealed: garden is a public constellation, so the words go to the host [^ ]+ as they are, anybody who can reach that host can read them, and it cannot be taken back/.test(q.text) &&
      !/sealed with the key only/.test(q.text) && /at most once \(twice if your identity has quantum-safe keys\)/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" is refused in words, nothing was posted, and the authenticator was asked for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('garden')).seq === seq0 && (await signCount()) === c0, r);
    await sleep(noWait);
    const posts0 = posts().length;
    p1 = setAbout('garden', '  ' + ABOUT + '  '); q = await askMaybe(true); r = await p1;
    check('after a "no" the next ask puts the question again', q !== null && /^Change what /.test(q.title), q);
    check('a "yes" sets it: the answer is the address, the id and the number, and nothing else', r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq']) && r.r.address === addr('garden') && /^[A-Za-z0-9_-]{43}$/.test(r.r.id) && r.r.seq === seq0 + 1, r);
    if (r.ok) answers.push(r);
    const AB1 = r.ok ? r.r.id : null;
    check('exactly one POST was made, to the events route of garden', eq(posts().slice(posts0).map((x) => x.replace(origin, '')), ['POST /c/garden/events']), posts().slice(posts0));
    note('the passkey was asked ' + ((await signCount()) - c0) + ' time(s) for the first public description after the constellation was made (the certificate for this host was already held)');
    let entry = await lastEntry('garden');
    check('the host\'s last entry is a post by the page\'s identity with the id the answer gave; its body is a NOTE with the words IN THE CLEAR, tidied, and nothing else', entry.msg.hello.type === 'post' && entry.msg.hello.did === DID && entry.receipt.event === AB1 &&
      eq(entry.msg.hello.body, { kind: 'note', note: { v: 1, kind: 'about', text: ABOUT } }), entry.msg.hello.body);
    let nodeR = await readNode('garden');
    check('a second reader applies it: nothing disputed, and it keeps the note with the role OWNER (the role the host saw)', nodeR.info().disputed.length === 0 && nodeR.notes().length === 1 && nodeR.notes()[0].role === 'owner' && nodeR.notes()[0].author === DID && nodeR.notes()[0].note.text === ABOUT, nodeR.notes());
    feed = await feedOf('garden');
    check('cx.feed carries the words as space.about, still no event, and the note is no postcard and nothing is said to be left out', feed.space.about === ABOUT && feed.event === null && feed.postcards.length === 0 && !/left out|not shown|under a key/i.test(feed.text || ''), [feed.space, feed.event, feed.postcards.length, feed.text]);
    const one = await keoCall(frame, 'cx.card', { address: addr('garden'), id: AB1 });
    check('one card (cx.card) refuses the note in words that say it is not a postcard', one.ok === false && /not a postcard|no postcard|not a card/i.test(one.e), one);

    // ---- the host's own rule, met by Node posting straight to it ----------------------------------------------------------------------------------------------------
    phase = 'G';
    const seqG = (await summary('garden')).seq;
    let tr = await trySend('garden', E, 'post', PX.noteBody(PX.aboutOf({ text: 'A member tries.' })));
    check('an ordinary member\'s description, posted straight to the host, is refused in the host\'s words', !tr.ok && tr.status === 422 && tr.j && tr.j.error === 'Only an owner or an admin may change what a constellation says about itself.', [tr.status, tr.j]);
    tr = await trySend('garden', E, 'post', PX.noteBody(PX.eventOf({ title: 'A member tries', start: FUT })));
    check('...and so is a member\'s event', !tr.ok && tr.status === 422 && tr.j && tr.j.error === 'Only an owner or an admin may set the next event.', [tr.status, tr.j]);
    tr = await trySend('garden', E, 'post', { kind: 'note', note: { v: 1, kind: 'about', text: 'x' }, extra: 1 });
    check('...and a note with an extra member is not a post', !tr.ok && tr.j && tr.j.error === 'That is not a post.', [tr.status, tr.j]);
    check('the log did not grow', (await summary('garden')).seq === seqG, [(await summary('garden')).seq, seqG]);

    // ---- the page's event, an answer by Node, the page's own answer ---------------------------------------------------------------------------------------------------------
    phase = 'H';
    await sleep(noWait);
    p1 = setEvent('garden', { title: '  Seed   swap ', start: FUT, where: 'Elm Street hall' });
    q = await ask(false); r = await p1;
    check('the event\'s question says Save event (green), gives the time in its own words and the place, says it is NOT sealed and that a constellation that is public lets anybody who can reach the host read it',
      q.title === 'Set the next event of ' + addr('garden') + '?' && q.yes === 'Save event' && /safe/.test(q.yesClass) && q.text.indexOf('"Seed swap", ' + FUT_WORDS + ', at "Elm Street hall"') >= 0 &&
      /NOT sealed/.test(q.text) && /anybody who can reach that host can read it, and it cannot be taken back/.test(q.text) && !/sealed with the key/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" is refused in words and nothing was posted', r.ok === false && /not confirmed/.test(r.e), r);
    await sleep(noWait);
    p1 = setEvent('garden', { title: '  Seed   swap ', start: FUT, where: 'Elm Street hall' }); q = await askMaybe(true); r = await p1;
    check('a "yes" sets it', q !== null && r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq']), [q, r]);
    if (r.ok) answers.push(r);
    const EV1 = r.ok ? r.r.id : null;
    entry = await lastEntry('garden');
    check('the host holds the event IN THE CLEAR as a note: title, time and place are in its log', eq(entry.msg.hello.body, { kind: 'note', note: { v: 1, kind: 'event', title: 'Seed swap', start: FUT, where: 'Elm Street hall' } }) && entry.receipt.event === EV1, entry.msg.hello.body);
    feed = await freshFeed('garden');
    check('cx.feed carries the event with the card\'s fields and the description is still there', eq(feed.event, { id: EV1, title: 'Seed swap', startsAt: FUT, location: 'Elm Street hall', attendees: [], attendeeCount: 0, maybeCount: 0, myRsvp: null }) && feed.space.about === ABOUT, [feed.event, feed.space.about]);
    tr = await trySend('garden', E, 'post', PX.noteBody(PX.eventOf({ title: 'Mine instead', start: FUT2 })));
    check('a member still cannot replace it by posting to the host', !tr.ok && tr.j && /Only an owner or an admin may set the next event/.test(tr.j.error), [tr.status, tr.j]);
    await send('garden', E, 'post', PX.noteBody(PX.rsvpOf({ event: EV1, what: 'going' })));
    feed = await freshFeed('garden');
    check('the member\'s answer, made in Node in the clear, is counted: one going, whose identity is handed out to draw the picture, none of mine', eq(feed.event.attendees, [E.did]) && feed.event.attendeeCount === 1 && feed.event.maybeCount === 0 && feed.event.myRsvp === null, feed.event);
    await sleep(noWait);
    const seqH = (await summary('garden')).seq;
    p1 = rsvp('garden', EV1, 'maybe'); q = await ask(false); r = await p1;
    check('the page\'s first answer asks: it names the event, its time and the answer, says it is NOT sealed and that anybody who can reach the host can see who answered and how, and says it will not ask again until sign-out; the button is green and says Allow answers',
      q.title === 'Answer events in ' + addr('garden') + '?' && q.yes === 'Allow answers' && /safe/.test(q.yesClass) && q.text.indexOf('You are answering "Seed swap" (' + FUT_WORDS + ') with: Maybe.') >= 0 && /NOT sealed/.test(q.text) &&
      /anybody who can reach that host can see who you are and how you answered/.test(q.text) && /you will not be asked again for garden until you sign out/.test(q.text) && !/The other members will see how you answered/.test(q.text), q);
    check('a "no" is refused in words and nothing was posted', r.ok === false && /not confirmed/.test(r.e) && (await summary('garden')).seq === seqH, r);
    await sleep(noWait);
    p1 = rsvp('garden', EV1, 'maybe'); q = await askMaybe(true); r = await p1;
    check('a "yes" sends one answer: the address, the id, the number and the word, and nothing else', q !== null && r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq', 'what']) && r.r.what === 'maybe', [q && q.title, r]);
    if (r.ok) answers.push(r);
    entry = await lastEntry('garden');
    check('the host holds the answer IN THE CLEAR, naming the event, by the page\'s identity', eq(entry.msg.hello.body, { kind: 'note', note: { v: 1, kind: 'rsvp', event: EV1, what: 'maybe' } }) && entry.msg.hello.did === DID, entry.msg.hello);
    const seqH2 = (await summary('garden')).seq;
    r = await rsvp('garden', EV1, 'going');
    check('the next answer in the same constellation asks nothing and replaces the first', r.ok && !(await questionUp()) && (await summary('garden')).seq === seqH2 + 1, r);
    if (r.ok) answers.push(r);
    feed = await freshFeed('garden');
    check('the feed counts two going and none maybe, and says my answer is going', eq(feed.event.attendees.slice().sort(), [DID, E.did].sort()) && feed.event.attendeeCount === 2 && feed.event.maybeCount === 0 && feed.event.myRsvp === 'going', feed.event);

    // ---- an edit keeps the answers; taking it away ---------------------------------------------------------------------------------------------------------------------
    phase = 'I';
    await sleep(noWait);
    p1 = setEvent('garden', { title: 'Seed swap (moved)', start: FUT2, of: EV1 }); q = await ask(true); r = await p1;
    check('an edit that names the event asks ("Change"), is sent, and keeps its id', q.title === 'Change the next event of ' + addr('garden') + '?' && r.ok, [q.title, r]);
    if (r.ok) answers.push(r);
    feed = await freshFeed('garden');
    check('the feed shows the new title and time with the same id and the same two people going', feed.event && feed.event.id === EV1 && feed.event.title === 'Seed swap (moved)' && feed.event.startsAt === FUT2 && feed.event.attendeeCount === 2 && feed.event.myRsvp === 'going', feed.event);
    await sleep(noWait);
    p1 = setEvent('garden', { remove: true, of: EV1 }); q = await ask(true); r = await p1;
    check('taking it away asks in red, says NOT sealed and that the host keeps the event and the answers, and is sent', /^Take away the next event of /.test(q.title) && q.yes === 'Remove event' && !/safe/.test(q.yesClass) && /NOT sealed and is not taken back from the log/.test(q.text) && r.ok, [q, r]);
    if (r.ok) answers.push(r);
    feed = await freshFeed('garden');
    check('the feed then has no event, and the old one is still in the host\'s log (not taken back)', feed.event === null && JSON.stringify((await logOf('garden')).entries).indexOf('Seed swap') >= 0, feed.event);
    r = await rsvp('garden', EV1, 'going');
    check('an answer to the removed event is refused in words', r.ok === false && /no next event|not the next event|There is no next event/i.test(r.e), r);

    // ---- a person who is not a member ------------------------------------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    await send('greenhouse', O, 'post', PX.noteBody(PX.aboutOf({ text: 'Everybody may read; members are added by Olive.' })));
    feed = await feedOf('greenhouse');
    check('a person who is not a member can read a public constellation, its description included, and is told they are not a member and that it is joined by invitation', feed.error === undefined && feed.space.member === false && feed.space.join === 'invite' && feed.space.manage === false &&
      feed.space.about === 'Everybody may read; members are added by Olive.' && feed.event === null, feed.space);

    // ---- a host that does not know the note yet ----------------------------------------------------------------------------------------------------------------------------------
    phase = 'K';
    await sleep(noWait);
    const seqK = (await summary('garden')).seq;
    oldHost = true;
    p1 = setAbout('garden', 'Words for an old host'); q = await askMaybe(true); r = await p1;
    oldHost = false;
    check('when the host answers "That is not a post." the page says in its own words that this host does not keep a description, an event or answers yet, that whoever runs it has to update it, and that nothing was changed',
      q !== null && r.ok === false && /does not keep a description, an event or answers to one yet/.test(r.e) && /has to update it first/.test(r.e) && /Nothing was changed/.test(r.e) && !/That is not a post\.$/.test(r.e), r);
    check('...and the real host\'s log did not change', (await summary('garden')).seq === seqK, [(await summary('garden')).seq, seqK]);

    // ---- what the page did to the host, and what the world was told ------------------------------------------------------------------------------------------------------------------
    phase = 'M';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x) || /^POST \S+\/handles/.test(x) || /^OPTIONS /.test(x);
    check('the page made only GETs and POSTs of events to the host', own.length > 0 && own.every(okReq), own.filter((x) => !okReq(x)));
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed to its writes hold addresses, ids and numbers: no DID, no constellation id, no key', answers.length >= 6 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(cx|key|copies|did|sealed)"/.test(txt), txt.slice(0, 300));
    const bad = [];
    for (const n of ['garden', 'commons', 'greenhouse']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad.push(n); }
    check('every constellation read to the end with no entry disputed', bad.length === 0, bad);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
