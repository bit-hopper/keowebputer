// The owner's choice to list a constellation in its host's list: the bridge op cx.listing (shell/shell.js, shell/keo-hostclient.js listed and setListing) IN THE SHELL PAGE
// through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling
// repository: its GET /c/<name> saying `listed`, its POST /c/<name>/listing, its GET /listing) and a scripted stand-in host that answers the read wrongly.
//
// What it shows: the shell files are in the package; with nobody signed in the op is refused with no request; an address that is no good and a `listed` that is not true or
// false are refused with a sentence, no question and no request; a READ (no `listed`) is one plain GET of /c/<name>, no question, no passkey, and the answer is exactly
// { address, listed }; a constellation that is not on the person's list, and one the person is only a member of, are refused in words BEFORE the question, with nothing sent;
// for an owner: a "no" sends nothing and asks the authenticator for nothing, a "yes" makes ONE POST to /c/<name>/listing and the host then lists it (read back from the
// host's own /listing by Node, and the summary says so) and its entry says what it is (open or invitation only); taking it off lists it no more; the question says what
// listing shows and what it does not; the same signed request sent again by Node is refused by the host (a replay); nothing in an answer to the world is an id, a key or a DID;
// the stand-in host's wrong answers to the read (a `listed` that is not true or false, another name, `ok: false`, text that is not JSON, an error status, a redirect, an
// answer too large) are each refused in words; the page makes no request but to the hosts the test started; after signing out the op is refused again.
// NOT shown: a real authenticator, TLS or a real host name, a host that refuses the request the shell sent (the shell refuses first), what the window draws (the window's
// own test, tests/keo-cxlisting-ui-test.js, does that).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxlisting-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a minute or two.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxlisting-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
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

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-hostclient.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const toClose = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ls-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const pagePosts = [];   // every POST the shell page made: method, url, body
  const pageOutside = []; // every request of the shell page that is not to a host this test started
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
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const noWait = 10500;

    // ---- the real host, and what it holds ------------------------------------------------------------------------------------------
    phase = 'B';
    const H = await start({ dataDir: path.join(WORK, 'ls-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const origin = 'http://' + H.host;
    const O = await F.makePerson('inception');
    const cert = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 });
    let ocx = null;
    {
      const st = await F.statement(O, cert, { purpose: 'keo-cx-event', aud: origin, cx: null, type: 'genesis', body: { name: 'node-open', host: H.host, policy: { join: 'open' } } }, { time: Date.now() });
      ocx = await F.helloHash(st.msg.hello);
      const res = await fetch(origin + '/c/node-open/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused the genesis of node-open: ' + JSON.stringify(j));
    }
    const seen = [];
    H.server.on('request', (req) => { seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization }); });
    const hostJson = async (p) => (await fetch(origin + p)).json();
    const hostList = (q) => hostJson('/listing?q=' + encodeURIComponent(q || ''));
    ctx.on('request', (r) => {
      const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
      let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
      if (!own) return;
      if (r.method() === 'POST') pagePosts.push({ url: u, body: r.postData() });
      if (u.indexOf(origin) < 0 && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(u)) pageOutside.push(r.method() + ' ' + u);
    });

    // ---- the stand-in host: answers the READ by name, wrongly in the ways a host may -------------------------------------------------------
    const fakeSeen = [];
    const answers = {
      good:      () => ({ status: 200, body: { ok: true, name: 'good', cx: 'zz', seq: 1, head: 'h', policy: { join: 'open' }, members: 2, listed: true } }),
      goodno:    () => ({ status: 200, body: { ok: true, name: 'goodno', policy: { join: 'open' }, members: 2, listed: false } }),
      listedtext: () => ({ status: 200, body: { ok: true, name: 'listedtext', policy: { join: 'open' }, members: 2, listed: 'yes' } }),
      nolisted:  () => ({ status: 200, body: { ok: true, name: 'nolisted', policy: { join: 'open' }, members: 2 } }),
      othername: () => ({ status: 200, body: { ok: true, name: 'someoneelse', policy: { join: 'open' }, members: 2, listed: true } }),
      notok:     () => ({ status: 200, body: { ok: false, name: 'notok', policy: { join: 'open' }, members: 2, listed: true } }),
      astext:    () => ({ status: 200, raw: 'this is not json' }),
      broken:    () => ({ status: 500, body: { ok: false, error: 'boom' } }),
      moved:     () => ({ status: 302, headers: { location: '/c/elsewhere' }, raw: '' }),
      toolarge:  () => ({ status: 200, raw: JSON.stringify({ ok: true, name: 'toolarge', policy: { join: 'open' }, members: 2, listed: true, pad: 'x'.repeat(1100 * 1024) }) }),
    };
    const fake = http.createServer((req, res) => {
      fakeSeen.push({ method: req.method, url: req.url, cookie: req.headers.cookie });
      const m = /^\/c\/([^\/?]+)$/.exec(req.url), a = m && answers[m[1]];
      if (!a) { res.writeHead(404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ ok: false, error: 'There is no such constellation here.' })); }
      const r = a();
      res.writeHead(r.status, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, r.headers || {}));
      res.end(r.raw !== undefined ? r.raw : JSON.stringify(r.body));
    });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r)); toClose.push({ close: () => new Promise((r) => fake.close(r)) });
    const FH = 'localhost:' + fake.address().port;

    // ---- nobody is signed in -----------------------------------------------------------------------------------------------------
    phase = 'C';
    let n0 = seen.length;
    const out0 = {};
    out0.read = await keoCall(frame, 'cx.listing', { address: H.host + '/c/node-open' });
    out0.set = await keoCall(frame, 'cx.listing', { address: H.host + '/c/node-open', listed: true });
    check('with nobody signed in cx.listing is refused with "Sign in" (read and write), no question is put and the host was asked nothing', Object.values(out0).every((o) => o.ok === false && /Sign in/.test(o.e)) && !(await questionUp()) && seen.length === n0, [out0, seen.length - n0]);

    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Lister' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', /^did:keo:/.test(made.did), made);

    // ---- what is not a request: refused with a sentence, nothing sent ----------------------------------------------------------------------
    phase = 'D';
    n0 = seen.length; let f0 = fakeSeen.length; let s0 = await signCount();
    const bad = {};
    for (const [k, a] of [['no address', {}], ['empty address', { address: '' }], ['a webID', { address: 'maya@example.com' }], ['a number', { address: 12 }], ['a host with no name', { address: H.host }],
      ['listed as text', { address: H.host + '/c/node-open', listed: 'yes' }], ['listed as a number', { address: H.host + '/c/node-open', listed: 1 }], ['listed as an object', { address: H.host + '/c/node-open', listed: {} }]]) bad[k] = await keoCall(frame, 'cx.listing', a);
    check('an address that is not a constellation\'s and a `listed` that is not true or false are each refused with a sentence', Object.values(bad).every((r) => r.ok === false && typeof r.e === 'string' && r.e.length > 10), bad);
    check('...the host was asked nothing, no question was put and the authenticator was asked for nothing', seen.length === n0 && fakeSeen.length === f0 && !(await questionUp()) && (await signCount()) === s0, seen.slice(n0));

    // ---- a name on a host first (the same gate as making a constellation), then the page's own constellations ------------------------------------
    phase = 'E';
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    let p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes the open constellation garden (it is its owner)', r.ok && r.r.address === H.host + '/c/garden', r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.create', { name: 'club', host: H.host, join: 'invite' }); await ask(true); r = await p1;
    check('(setup) ...and the invitation-only constellation club', r.ok && r.r.address === H.host + '/c/club', r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/node-open' }); await ask(true); r = await p1;
    check('(setup) ...and joins node-open, which somebody else made (it is only a member there)', r.ok, r);
    const garden = await hostJson('/c/garden');
    check('(setup) the host says garden and club are not listed, and nothing is in its list', garden.listed === false && (await hostJson('/c/club')).listed === false && (await hostList('')).entries.length === 0, [garden, await hostList('')]);

    // ---- a read ---------------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    {
      const n1 = seen.length, p0 = await signCount();
      r = await keoCall(frame, 'cx.listing', { address: H.host + '/c/garden' });
      const mine = seen.slice(n1);
      check('a read answers exactly { address, listed } and says it is not listed', r.ok && eq(r.r, { address: H.host + '/c/garden', listed: false }), r);
      check('...the host saw ONE request, a GET of /c/garden, with no cookie and no authorization; no question, no passkey', mine.length === 1 && mine[0].method === 'GET' && mine[0].url === '/c/garden' && !mine[0].cookie && !mine[0].auth && !(await questionUp()) && (await signCount()) === p0, mine);
      r = await keoCall(frame, 'cx.listing', { address: ' ' + H.host.toUpperCase() + '/c/Garden ' });
      check('capitals and spaces around the address are ignored', r.ok && eq(r.r, { address: H.host + '/c/garden', listed: false }), r);
      r = await keoCall(frame, 'cx.listing', { address: H.host + '/c/nothing-here' });
      check('a name the host does not hold is told in words', r.ok === false && /no such constellation/i.test(r.e), r);
    }

    // ---- refusals BEFORE the question -------------------------------------------------------------------------------------------------------
    phase = 'G';
    {
      const n1 = seen.length, p0 = await signCount(), posts0 = pagePosts.length;
      const notMine = await keoCall(frame, 'cx.listing', { address: H.host + '/c/unknown', listed: true });
      check('a constellation that is not on the person\'s list is refused in words, with no question', notMine.ok === false && /not on your list/.test(notMine.e) && !(await questionUp()), notMine);
      const member = await keoCall(frame, 'cx.listing', { address: H.host + '/c/node-open', listed: true });
      check('a constellation the person is only a member of is refused in words (only an owner may), with no question', member.ok === false && /Only the owner/.test(member.e) && !(await questionUp()), member);
      check('...nothing was posted, the authenticator was asked for nothing and the host holds node-open as not listed', pagePosts.length === posts0 && (await signCount()) === p0 && (await hostJson('/c/node-open')).listed === false, [pagePosts.slice(posts0), seen.slice(n1)]);
    }

    // ---- an owner: a "no", then a "yes" ---------------------------------------------------------------------------------------------------------
    phase = 'H';
    {
      let posts0 = pagePosts.length; const p0 = await signCount();
      p1 = keoCall(frame, 'cx.listing', { address: H.host + '/c/garden', listed: true });
      const q = await ask(false); r = await p1;
      check('the question names the address and the host, says what listing shows (its name, how many people, who may join, whether it is private) and that it can be taken off again', q.title === 'List ' + H.host + '/c/garden on its host?' && q.yes === 'List it' && /signed request/.test(q.text) && new RegExp(H.host.replace(/\./g, '\\.')).test(q.text) && /how many people/.test(q.text) && /who may join/.test(q.text) && /private/.test(q.text) && /take it off the list again/.test(q.text), q);
      check('a "no" refuses the call in words, nothing was posted, the authenticator was asked for nothing and the host still says not listed', r.ok === false && /not confirmed/.test(r.e) && pagePosts.length === posts0 && (await signCount()) === p0 && (await hostJson('/c/garden')).listed === false && (await hostList('garden')).entries.length === 0, [r, pagePosts.slice(posts0)]);
      await sleep(noWait);
      const n1 = seen.length;
      p1 = keoCall(frame, 'cx.listing', { address: H.host + '/c/garden', listed: true }); await ask(true); r = await p1;
      const prompts = (await signCount()) - p0;
      note('passkey assertions asked for the first listing (the certificate for this host was already made by creating garden): ' + prompts);
      check('a "yes" lists it: the answer is exactly { address, listed: true }', r.ok && eq(r.r, { address: H.host + '/c/garden', listed: true }), r);
      const mine = pagePosts.slice(posts0);
      check('...ONE POST by the page, to /c/garden/listing, and nothing posted for anything else', mine.length === 1 && mine[0].url === origin + '/c/garden/listing', mine.map((x) => x.url));
      check('...the authenticator was asked at most once', prompts <= 1, prompts);
      const l = await hostList('garden');
      check('the host\'s own list now holds exactly garden: open, not private, one person, with no id, key or DID in the entry', eq(l.entries, [{ name: 'garden', members: 1, join: 'open', sealed: false, history: false }]) && !/did:keo/.test(JSON.stringify(l)), l);
      check('...and its summary says listed', (await hostJson('/c/garden')).listed === true);
      r = await keoCall(frame, 'cx.listing', { address: H.host + '/c/garden' });
      check('a read now says listed', r.ok && eq(r.r, { address: H.host + '/c/garden', listed: true }), r);
      const text = JSON.stringify(mine) ;
      // a replay: the very request the page sent, sent again by Node (the host must refuse: a later statement was already taken)
      const replay = await fetch(origin + '/c/garden/listing', { method: 'POST', headers: { 'content-type': 'application/json' }, body: mine[0].body });
      const rj = await replay.json().catch(() => null);
      check('the same signed request sent again by Node is refused by the host (a replay), in its words', replay.status === 409 && rj && rj.ok === false && /later statement/.test(rj.error), [replay.status, rj]);
      check('...and the list is as it was', eq((await hostList('')).entries.map((e) => e.name), ['garden']));
      void n1; void text;
    }

    // ---- an invitation-only one says so; taking one off ---------------------------------------------------------------------------------------
    phase = 'I';
    {
      await sleep(500);
      const posts0 = pagePosts.length;
      p1 = keoCall(frame, 'cx.listing', { address: H.host + '/c/club', listed: true }); await ask(true); r = await p1;
      check('the owner lists the invitation-only club', r.ok && eq(r.r, { address: H.host + '/c/club', listed: true }), r);
      const l = await hostList('');
      check('the host\'s list holds both, in name order, and says club is invitation only', eq(l.entries.map((e) => [e.name, e.join]), [['club', 'invite'], ['garden', 'open']]), l);
      // set it the same again: allowed (the host takes a later statement), and the answer says what was asked
      await sleep(5);
      p1 = keoCall(frame, 'cx.listing', { address: H.host + '/c/club', listed: true }); await ask(true); r = await p1;
      check('listing one that is listed already is taken (nothing to refuse) and answers listed', r.ok && r.r.listed === true && (await hostList('')).entries.length === 2, r);
      p1 = keoCall(frame, 'cx.listing', { address: H.host + '/c/club', listed: false });
      const q = await ask(true); r = await p1;
      check('the question for taking one off says it is taken off the list and that people who know the address can still reach it', q.title === 'Take ' + H.host + '/c/club off the list of its host?' && q.yes === 'Take it off' && /still reach it/.test(q.text), q);
      check('taking it off answers { address, listed: false } and the host\'s list holds only garden again', r.ok && eq(r.r, { address: H.host + '/c/club', listed: false }) && eq((await hostList('')).entries.map((e) => e.name), ['garden']) && (await hostJson('/c/club')).listed === false, r);
      const text = JSON.stringify(pagePosts.slice(posts0).map((x) => x.url));
      check('every POST of the page in this phase went to a /listing route of the host', pagePosts.slice(posts0).length === 3 && pagePosts.slice(posts0).every((x) => /\/c\/club\/listing$/.test(x.url)), text);
    }

    // ---- the stand-in host: wrong answers to the read ------------------------------------------------------------------------------------------
    phase = 'J';
    {
      const g = await keoCall(frame, 'cx.listing', { address: FH + '/c/good' });
      check('a good answer from the stand-in is read like the real host\'s (listed)', g.ok && eq(g.r, { address: FH + '/c/good', listed: true }), g);
      const gn = await keoCall(frame, 'cx.listing', { address: FH + '/c/goodno' });
      check('...and one that says not listed', gn.ok && eq(gn.r, { address: FH + '/c/goodno', listed: false }), gn);
      const wrong = [['listedtext', 'a `listed` that is text'], ['nolisted', 'an answer that does not say whether it is listed'], ['othername', 'another constellation\'s name'], ['notok', 'ok: false'], ['astext', 'text that is not JSON'], ['broken', 'an error status']];
      for (const [n, why] of wrong) {
        const x = await keoCall(frame, 'cx.listing', { address: FH + '/c/' + n });
        check('the stand-in\'s ' + why + ' is refused in words and read as nothing', x.ok === false && typeof x.e === 'string' && x.e.length > 10 && x.r === undefined, x);
      }
      const mv = await keoCall(frame, 'cx.listing', { address: FH + '/c/moved' });
      check('a host that redirects is not followed: it is called unreachable, in words', mv.ok === false && /^Could not reach the host/.test(mv.e) && fakeSeen.filter((x) => x.url === '/c/elsewhere').length === 0, [mv, fakeSeen.slice(-2)]);
      const tl = await keoCall(frame, 'cx.listing', { address: FH + '/c/toolarge' });
      check('an answer that is too large is refused in words', tl.ok === false && /too large/.test(tl.e), tl);
      const nf = await keoCall(frame, 'cx.listing', { address: FH + '/c/absent' });
      check('a name the stand-in does not hold is told in words', nf.ok === false && /no such constellation/i.test(nf.e), nf);
      check('the stand-in was sent only GETs without cookies', fakeSeen.length > 0 && fakeSeen.every((x) => x.method === 'GET' && !x.cookie), fakeSeen.slice(0, 3));
      const ownerOfStandIn = await keoCall(frame, 'cx.listing', { address: FH + '/c/good', listed: true });
      check('asking to list one on the stand-in is refused (it is not on the person\'s list), with no question, and the stand-in was sent no POST', ownerOfStandIn.ok === false && /not on your list/.test(ownerOfStandIn.e) && !(await questionUp()) && fakeSeen.every((x) => x.method === 'GET'), ownerOfStandIn);
    }

    // ---- the world is handed nothing but the answer ---------------------------------------------------------------------------------------------
    phase = 'K';
    {
      const ops = await frame.evaluate(() => Promise.all(['cx.listing.raw', 'cx.setListing'].map((o) => window.keo.call(o, {}, 5000).then(() => 'answered', (e) => e.message))));
      check('no op the table does not have answers (nothing named like a raw write to a host)', ops.every((m) => /unknown op/.test(m)), ops);
      check('the page made no request but to the hosts this test started', pageOutside.length === 0, pageOutside.slice(0, 5));
      check('every POST of the page went to the host\'s events or listing routes, or to the registrar\'s handle routes', pagePosts.every((x) => /\/c\/[a-z0-9-]+\/(events|listing)$/.test(x.url) || /\/handles(\/release)?$/.test(x.url)), pagePosts.map((x) => x.url));
      await page.evaluate(() => window.keoIdentity.signOut());
      const n1 = seen.length;
      r = await keoCall(frame, 'cx.listing', { address: H.host + '/c/garden', listed: false });
      check('after signing out the op is refused again, with no question, and the host is asked nothing', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()) && seen.length === n1, [r, seen.length - n1]);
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
