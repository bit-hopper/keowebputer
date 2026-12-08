// Searching a host's listing: the bridge op cx.search (shell/shell.js, shell/keo-hostclient.js search) IN THE SHELL PAGE through the REAL bridge (the world frame's
// keo.call), against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository, with its listing) and a scripted
// stand-in host (a plain Node server) that answers wrongly in the ways a host may.
//
// What it shows: the shell files are in the package; with nobody signed in the op is refused with no request; a host that is not one, a search that is not text or is too long
// and a place that is not a name are refused with a sentence and no request; against the real host, where the owners (statements made in Node with the owners' keys, sent to
// the host's own listing address) listed some constellations and not others, a search gives exactly the listed ones whose names hold the text (what Node reads from the host
// itself), each as { address, name, members, join, sealed, history } and nothing else, with ONE plain GET, no cookie or credential, no POST, no question to the person, no
// passkey, and nothing in the answer that is an id, a key or a DID; capitals and spaces around the text are ignored; an empty search walks every listed one over two pages
// by the place the host names, to the same names Node walks; nothing found is an empty list; the stand-in host's wrong answers (another host, entries that are not a list, more
// than a page, an entry with an extra or a missing field, a name that could not be one, a way to join that is not one, the past shared without being private, a number of people
// that is not a whole number, out of order, repeated, not holding the text, not after the place asked for, a next place that is not the last name, text that is not JSON, an
// error status, a redirect, an answer that is too large) are each refused in words; after signing out the op is refused again.
// NOT shown: a real authenticator, TLS or a real host name, a host that never answers (the time limit is read from the code, not waited for), what the window draws (the
// window's own test, tests/keo-cxscreen-ui-test.js, does that).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxsearch-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxsearch-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 90000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const SENTENCE = 'That host did not answer a search as a keo host does.';

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-hostclient.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const toClose = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'sr-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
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

    // ---- the real host, and what its owners listed --------------------------------------------------------------------------------
    phase = 'B';
    const H = await start({ dataDir: path.join(WORK, 'sr-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const origin = 'http://' + H.host;
    const O = await F.makePerson('inception'), E = await F.makePerson('inception'), X = await F.makePerson('inception');
    const certs = {}; for (const p of [O, E, X]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    let clock = Date.now();
    const send = async (url, st) => { const res = await fetch(origin + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) }); return { status: res.status, json: await res.json().catch(() => null) }; };
    const post = async (name, P, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const r = await send('/c/' + name + '/events', st);
      if (!(r.status === 200 && r.json && r.json.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(r.json));
      return id;
    };
    const setListed = async (name, P, listed) => { clock = Math.max(clock + 1000, Date.now()); return send('/c/' + name + '/listing', await F.statement(P, certs[P.did], { purpose: 'keo-cx-listing', aud: origin, name, listed }, { time: clock })); };
    await post('garden-club', O, 'genesis', { name: 'garden-club', host: H.host, policy: { join: 'open' } });
    await post('garden-shed', O, 'genesis', { name: 'garden-shed', host: H.host, policy: { join: 'invite' } });
    await post('inner-garden', O, 'genesis', { name: 'inner-garden', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('inner-garden', O, 'member-add', { did: E.did }); await post('inner-garden', O, 'member-add', { did: X.did });
    await post('door-wide', O, 'genesis', { name: 'door-wide', host: H.host, policy: { join: 'open', sealed: true, history: true } });
    await post('secret-garden', O, 'genesis', { name: 'secret-garden', host: H.host, policy: { join: 'open' } });      // never listed
    for (const n of ['garden-club', 'garden-shed', 'inner-garden', 'door-wide']) { const r = await setListed(n, O, true); if (r.status !== 200) throw new Error('could not list ' + n + ': ' + JSON.stringify(r.json)); }
    for (let i = 0; i < 55; i++) { const n = 'many-' + String(i).padStart(2, '0'); await post(n, O, 'genesis', { name: n, host: H.host, policy: { join: 'open' } }); await setListed(n, O, true); }
    // what the host says, read by Node itself (the expected values are not typed in from memory of how the host behaves)
    const hostList = async (qs) => (await fetch(origin + '/listing' + (qs ? '?' + qs : ''))).json();
    const asAnswer = (e) => ({ address: H.host + '/c/' + e.name, name: e.name, members: e.members, join: e.join, sealed: e.sealed, history: e.history });
    const wantGarden = (await hostList('q=garden')).entries.map(asAnswer);
    check('(setup) the host lists four named constellations and fifty-five more, and not the sixth made; "garden" finds three of the four', wantGarden.length === 3 && eq(wantGarden.map((e) => e.name), ['garden-club', 'garden-shed', 'inner-garden']) &&
      eq(wantGarden.map((e) => [e.join, e.sealed, e.history, e.members]), [['open', false, false, 1], ['invite', false, false, 1], ['invite', true, false, 3]]) && (await hostList()).entries.length === 50, wantGarden);

    // ---- what the host sees ------------------------------------------------------------------------------------------------------
    const seen = [];
    H.server.on('request', (req) => { seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization, origin: req.headers.origin }); });
    // ---- the stand-in host: answers by what is searched for, wrongly in the ways a host may ------------------------------------------
    const fakeSeen = [];
    let FH = '';
    const entry = (name, over) => Object.assign({ name: name, members: 1, join: 'open', sealed: false, history: false }, over || {});
    const list = (names, over) => Object.assign({ ok: true, host: FH, entries: names.map((n) => entry(n)), next: null }, over || {});
    const many = (q, n) => Array.from({ length: n }, (x, i) => q + '-' + String(i).padStart(3, '0'));
    const answers = {
      good:        () => ({ status: 200, body: list(['good-a', 'good-b'], { next: 'good-b' }) }),
      goodend:     () => ({ status: 200, body: list(['goodend-a']) }),
      goodnone:    () => ({ status: 200, body: list([]) }),
      goodfull:    () => ({ status: 200, body: list(many('goodfull', 50), { next: 'goodfull-049' }) }),
      otherhost:   () => ({ status: 200, body: list(['otherhost-a'], { host: 'someone-else.example' }) }),
      notok:       () => ({ status: 200, body: list(['notok-a'], { ok: false }) }),
      noentries:   () => ({ status: 200, body: list([], { entries: 'a list' }) }),
      toomany:     () => ({ status: 200, body: list(many('toomany', 51)) }),
      extrakey:    () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('extrakey-a', { did: 'did:keo:x' })], next: null } }),
      missingkey:  () => { const e = entry('missingkey-a'); delete e.history; return { status: 200, body: { ok: true, host: FH, entries: [e], next: null } }; },
      badname:     () => ({ status: 200, body: list(['badname--a']) }),
      badjoin:     () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('badjoin-a', { join: 'whenever' })], next: null } }),
      histnoseal:  () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('histnoseal-a', { history: true })], next: null } }),
      fraction:    () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('fraction-a', { members: 1.5 })], next: null } }),
      negative:    () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('negative-a', { members: -1 })], next: null } }),
      enormous:    () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('enormous-a', { members: 1e12 })], next: null } }),
      textmembers: () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('textmembers-a', { members: '3' })], next: null } }),
      unordered:   () => ({ status: 200, body: list(['unordered-b', 'unordered-a']) }),
      repeated:    () => ({ status: 200, body: list(['repeated-a', 'repeated-a']) }),
      notholding:  () => ({ status: 200, body: list(['something-else']) }),
      beforeplace: () => ({ status: 200, body: list(['beforeplace-a']) }),
      nextwrong:   () => ({ status: 200, body: list(['nextwrong-a'], { next: 'nextwrong-z' }) }),
      nextnoentry: () => ({ status: 200, body: list([], { next: 'nextnoentry-a' }) }),
      sealedtext:  () => ({ status: 200, body: { ok: true, host: FH, entries: [entry('sealedtext-a', { sealed: 'yes' })], next: null } }),
      nextsame:    () => ({ status: 200, body: list([], { next: 'nextsame-a' }) }),
      nextnumber:  () => ({ status: 200, body: list(['nextnumber-a'], { next: 5 }) }),
      astext:      () => ({ status: 200, raw: 'this is not json' }),
      broken:      () => ({ status: 500, body: { ok: false, error: 'boom' } }),
      moved:       () => ({ status: 302, headers: { location: '/listing?q=elsewhere' }, raw: '' }),
      toolarge:    () => ({ status: 200, raw: JSON.stringify(Object.assign(list(['toolarge-a']), { pad: 'x'.repeat(1100 * 1024) })) }),
    };
    const fake = http.createServer((req, res) => {
      fakeSeen.push({ method: req.method, url: req.url, cookie: req.headers.cookie });
      const u = new URL(req.url, 'http://x'), a = u.pathname === '/listing' && answers[u.searchParams.get('q')];
      if (!a) { res.writeHead(404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ ok: false, error: 'Not found.' })); }
      const r = a();
      // the real host lets any page read its answers; without this the page's read fails at the browser, which would test the stand-in and not the shell
      res.writeHead(r.status, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, r.headers || {}));
      res.end(r.raw !== undefined ? r.raw : JSON.stringify(r.body));
    });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r)); toClose.push({ close: () => new Promise((r) => fake.close(r)) });
    FH = 'localhost:' + fake.address().port;

    // ---- nobody is signed in -----------------------------------------------------------------------------------------------------
    phase = 'C';
    let n0 = seen.length;
    const out0 = await keoCall(frame, 'cx.search', { host: H.host, q: 'garden' });
    check('with nobody signed in cx.search is refused with "Sign in", and the host was asked nothing', out0.ok === false && /Sign in/.test(out0.e) && seen.length === n0, [out0, seen.length - n0]);

    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Searcher' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', /^did:keo:/.test(made.did), made);

    // ---- what is not a search: refused with a sentence, no request ---------------------------------------------------------------
    phase = 'D';
    n0 = seen.length; const f0 = fakeSeen.length; const s0 = await signCount();
    const bad = {};
    for (const [k, a] of [['no host', { q: 'a' }], ['empty host', { host: '', q: 'a' }], ['not a host', { host: 'not a host', q: 'a' }], ['a webID', { host: 'maya@example.com', q: 'a' }], ['host a number', { host: 12, q: 'a' }],
      ['q a number', { host: H.host, q: 12 }], ['q an object', { host: H.host, q: { a: 1 } }], ['q too long', { host: H.host, q: 'a'.repeat(65) }], ['q long with spaces', { host: H.host, q: ' ' + 'a'.repeat(65) + ' ' }],
      ['after not text', { host: H.host, q: 'a', after: 12 }], ['after in capitals', { host: H.host, q: 'a', after: 'ABC' }], ['after too long', { host: H.host, q: 'a', after: 'a'.repeat(33) }], ['after with a slash', { host: H.host, q: 'a', after: 'a/b' }]]) bad[k] = await keoCall(frame, 'cx.search', a);
    check('a missing, empty or invalid host, a search that is not text or is over 64 characters, and a place that is not a name are each refused with a sentence', Object.values(bad).every((r) => r.ok === false && typeof r.e === 'string' && r.e.length > 10), bad);
    check('...the long search is told so, and the place is called a place in the list', /too long/.test(bad['q too long'].e) && /not a place in the list/.test(bad['after in capitals'].e), [bad['q too long'].e, bad['after in capitals'].e]);
    check('...and neither host was asked anything, no question was put to the person and no passkey was used', seen.length === n0 && fakeSeen.length === f0 && !(await questionUp()) && (await signCount()) === s0);
    { const r = await keoCall(frame, 'cx.search', { host: H.host, q: 'a'.repeat(64) });
      check('64 characters is allowed', r.ok === true && r.r.entries.length === 0, r); }

    // ---- the real host's answers -------------------------------------------------------------------------------------------------
    phase = 'E';
    {
      const n1 = seen.length, p1 = await signCount();
      const r = await keoCall(frame, 'cx.search', { host: H.host, q: 'garden' });
      const mine = seen.slice(n1);
      check('"garden": exactly the three listed ones, in name order, with the values the host holds (and not the unlisted secret-garden or the fifty-five others)', r.ok && eq(r.r.entries, wantGarden) && r.r.next === null && r.r.host === H.host && r.r.q === 'garden', r);
      check('...each entry has exactly six fields: address, name, members, join, sealed, history', r.ok && r.r.entries.every((e) => eq(Object.keys(e).sort(), ['address', 'history', 'join', 'members', 'name', 'sealed'])), r);
      check('...the host saw ONE request, a GET of /listing?q=garden, with no cookie and no authorization (the browser does send the page origin on a read from another address); no question, no passkey', mine.length === 1 && mine[0].method === 'GET' && mine[0].url === '/listing?q=garden' && !mine[0].cookie && !mine[0].auth && !(await questionUp()) && (await signCount()) === p1, mine);
      const text = JSON.stringify(r);
      check('...nothing in the answer is a constellation\'s id, a key or a DID', Object.values(cxOf).every((id) => !text.includes(id)) && !/did:keo/.test(text) && !/"key/i.test(text), text.slice(0, 300));
    }
    {
      const n1 = seen.length;
      const r = await keoCall(frame, 'cx.search', { host: ' ' + H.host.toUpperCase() + ' ', q: '  GARDEN ' });
      check('capitals and spaces around the host and the text are ignored: the same answer, and the host is asked for q=garden', r.ok && eq(r.r.entries, wantGarden) && seen.slice(n1).length === 1 && seen[n1].url === '/listing?q=garden', [r, seen.slice(n1)]);
    }
    {
      const n1 = seen.length;
      const r = await keoCall(frame, 'cx.search', { host: H.host, q: 'a&after=zzz #' });
      check('a search with characters that mean something in an address is sent as text (one GET, and the host reads it as plain text: nothing found)', r.ok && r.r.entries.length === 0 && seen.slice(n1).length === 1 && seen[n1].url === '/listing?q=a%26after%3Dzzz%20%23', [r, seen.slice(n1)]);
    }
    {
      const r1 = await keoCall(frame, 'cx.search', { host: H.host });
      const want1 = await hostList(), want2 = await hostList('after=' + want1.next);
      check('an empty search is the first page of everything listed: fifty, and the place to go on from', r1.ok && r1.r.entries.length === 50 && eq(r1.r.entries, want1.entries.map(asAnswer)) && r1.r.next === want1.next && typeof r1.r.next === 'string', r1);
      const n1 = seen.length;
      const r2 = await keoCall(frame, 'cx.search', { host: H.host, q: '', after: r1.r.next });
      check('...the next page, asked for by that place, is the rest (nine) and has none after it', r2.ok && r2.r.entries.length === 9 && eq(r2.r.entries, want2.entries.map(asAnswer)) && r2.r.next === null && seen.slice(n1).length === 1 && seen[n1].url === '/listing?q=&after=' + r1.r.next, [r2, seen.slice(n1)]);
      const all = r1.r.entries.concat(r2.r.entries).map((e) => e.name);
      check('...together every listed name once, in order, and not the unlisted one', all.length === 59 && new Set(all).size === 59 && eq(all, all.slice().sort()) && !all.includes('secret-garden'), all.length);
    }
    {
      const r = await keoCall(frame, 'cx.search', { host: H.host, q: 'zzzz' });
      check('a search that finds nothing is an empty list, not an error', r.ok && eq(r.r.entries, []) && r.r.next === null, r);
    }
    check('the host was sent no POST by the page in all of this (the setup\'s POSTs came from Node before the log started)', seen.every((x) => x.method === 'GET'), seen.filter((x) => x.method !== 'GET'));

    // ---- the stand-in host ---------------------------------------------------------------------------------------------------------
    phase = 'F';
    {
      const g = await keoCall(frame, 'cx.search', { host: FH, q: 'good' });
      check('a good answer from the stand-in is read like the real host\'s (and the page is told where to go on from)', g.ok && eq(g.r, { host: FH, q: 'good', entries: [{ address: FH + '/c/good-a', name: 'good-a', members: 1, join: 'open', sealed: false, history: false }, { address: FH + '/c/good-b', name: 'good-b', members: 1, join: 'open', sealed: false, history: false }], next: 'good-b' }), g);
      const ge = await keoCall(frame, 'cx.search', { host: FH, q: 'goodend' });
      check('...the last page has no place to go on from', ge.ok && ge.r.entries.length === 1 && ge.r.next === null, ge);
      const gn = await keoCall(frame, 'cx.search', { host: FH, q: 'goodnone' });
      check('...an empty page is fine', gn.ok && eq(gn.r.entries, []) && gn.r.next === null, gn);
      const gf = await keoCall(frame, 'cx.search', { host: FH, q: 'goodfull' });
      check('...a full page of fifty is fine', gf.ok && gf.r.entries.length === 50 && gf.r.next === 'goodfull-049', gf.ok ? gf.r.entries.length : gf);
      const names = [['otherhost', 'another host\'s name in the answer'], ['notok', 'ok: false'], ['noentries', 'entries that are not a list'], ['toomany', 'fifty-one entries'], ['extrakey', 'an entry with an extra field (a DID)'],
        ['missingkey', 'an entry missing a field'], ['badname', 'a name that could not be one'], ['badjoin', 'a way to join that is not one'], ['histnoseal', 'the past shared without being private'],
        ['fraction', 'a fraction of a person'], ['negative', 'a negative number of people'], ['enormous', 'an enormous number of people'], ['textmembers', 'a number of people sent as text'],
        ['unordered', 'entries out of order'], ['repeated', 'an entry twice'], ['notholding', 'an entry that does not hold what was searched for'], ['nextwrong', 'a next place that is not the last name'],
        ['nextnoentry', 'a next place with no entries'], ['sealedtext', 'a "private" that is text, not true or false'], ['nextnumber', 'a next place that is a number'], ['astext', 'text that is not JSON'], ['broken', 'an error status']];
      for (const [n, why] of names) {
        const r = await keoCall(frame, 'cx.search', { host: FH, q: n });
        check('the stand-in\'s ' + why + ' is refused: "' + SENTENCE + '"', r.ok === false && r.e === SENTENCE, r);
      }
      const bp = await keoCall(frame, 'cx.search', { host: FH, q: 'beforeplace', after: 'zzz-after' });
      check('an entry that is not after the place asked for is refused in the same words', bp.ok === false && bp.r === undefined && bp.e === SENTENCE, bp);
      const ns = await keoCall(frame, 'cx.search', { host: FH, q: 'nextsame', after: 'nextsame-a' });
      check('an empty page whose next place is the place just asked for (a page that would be asked for again for ever) is refused in the same words', ns.ok === false && ns.e === SENTENCE, ns);
      const mv = await keoCall(frame, 'cx.search', { host: FH, q: 'moved' });
      check('a host that redirects is not followed: it is called unreachable, in words', mv.ok === false && /^Could not reach the host/.test(mv.e) && fakeSeen.filter((x) => x.url === '/listing?q=elsewhere').length === 0, [mv, fakeSeen.slice(-2)]);
      const tl = await keoCall(frame, 'cx.search', { host: FH, q: 'toolarge' });
      check('an answer that is too large is refused in words', tl.ok === false && /too large/.test(tl.e), tl);
      check('the stand-in was sent only GETs without cookies', fakeSeen.length > 0 && fakeSeen.every((x) => x.method === 'GET' && !x.cookie), fakeSeen.slice(0, 3));
    }

    // ---- the world is handed nothing but the answer ---------------------------------------------------------------------------------
    phase = 'G';
    {
      const ops = await frame.evaluate(() => Promise.all(['cx.search.raw', 'cx.searchAll'].map((o) => window.keo.call(o, {}, 5000).then(() => 'answered', (e) => e.message))));
      check('no op the table does not have answers (nothing named like a raw read of a host)', ops.every((m) => /unknown op/.test(m)), ops);
      await page.evaluate(() => window.keoIdentity.signOut());
      const n1 = seen.length;
      const r = await keoCall(frame, 'cx.search', { host: H.host, q: 'garden' });
      check('after signing out the op is refused again, and the host is asked nothing', r.ok === false && /Sign in/.test(r.e) && seen.length === n1, [r, seen.length - n1]);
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
