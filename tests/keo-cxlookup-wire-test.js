// Looking a constellation up before joining it: the bridge op cx.lookup (shell/shell.js, shell/keo-hostclient.js lookup) IN THE SHELL PAGE through the REAL bridge (the
// world frame's keo.call), against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository) and a scripted
// stand-in host (a plain Node server) that answers wrongly in the ways a host may.
//
// What it shows: the shell files are in the package; with nobody signed in the op is refused with no request; an address that is not a constellation's (empty, a webID,
// a name the rules refuse, text that is not text) is refused with a sentence and no request; for the real host's constellations (open and not private; invitation only
// and private; open and private with the past shared; a name in capitals with a scheme and a slash around it) the answer is exactly { address, host, name, members, join,
// sealed, history } with the values the host holds (members counted by Node from the host's own log), with ONE plain GET of /c/<name>, no cookie or credential, no POST,
// no question to the person, no passkey, and nothing in the answer that is an id, a key or a DID; a name the host does not hold is told in words; the stand-in host's
// wrong answers (a policy that is not a way to join, another name, a negative, a fractional or an enormous number of members, text that is not JSON, an error status, a
// redirect, an answer that is too large) are each refused in words and nothing is taken from them; a policy that shares the past without being private is read as not
// sharing it; after signing out the op is refused again.
// NOT shown: a real authenticator, TLS or a real host name, a host that never answers (the time limit is read from the code, not waited for), what the window draws (the
// window's own test, tests/keo-cxscreen-ui-test.js, does that).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxlookup-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxlookup-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 90000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-hostclient.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const toClose = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lk-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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

    // ---- the real host, and what it holds ------------------------------------------------------------------------------------------
    phase = 'B';
    const H = await start({ dataDir: path.join(WORK, 'lk-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const origin = 'http://' + H.host;
    const O = await F.makePerson('inception'), E = await F.makePerson('inception'), X = await F.makePerson('inception');
    const certs = {}; for (const p of [O, E, X]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const post = async (name, P, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    await post('garden', O, 'genesis', { name: 'garden', host: H.host, policy: { join: 'open' } });
    await post('inner', O, 'genesis', { name: 'inner', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('inner', O, 'member-add', { did: E.did }); await post('inner', O, 'member-add', { did: X.did });
    await post('door', O, 'genesis', { name: 'door', host: H.host, policy: { join: 'open', sealed: true, history: true } });
    // what the host says about each, read from the host by Node itself (the expected values are not typed in from memory of how the host behaves)
    const hostSays = async (n) => (await fetch(origin + '/c/' + n)).json();
    const want = {};
    for (const n of ['garden', 'inner', 'door']) { const j = await hostSays(n); want[n] = { address: H.host + '/c/' + n, host: H.host, name: n, members: j.members, join: j.policy.join, sealed: j.policy.sealed === true, history: j.policy.history === true }; }
    check('(setup) the host holds three constellations: open; invitation only and private (3 people); open, private, with the past shared', want.garden.join === 'open' && !want.garden.sealed && want.inner.join === 'invite' && want.inner.sealed && want.inner.members === 3 && want.door.join === 'open' && want.door.sealed && want.door.history, want);

    // ---- what the host sees ------------------------------------------------------------------------------------------------------
    const seen = [];
    H.server.on('request', (req) => { seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization, origin: req.headers.origin }); });
    // ---- the stand-in host: answers by name, wrongly in the ways a host may -------------------------------------------------------------
    const fakeSeen = [];
    const answers = {
      okfake:    () => ({ status: 200, body: { ok: true, host: 'x', name: 'okfake', cx: 'zz', seq: 1, head: 'h', policy: { join: 'open', sealed: true }, members: 0 } }),
      badjoin:   () => ({ status: 200, body: { ok: true, name: 'badjoin', policy: { join: 'whenever' }, members: 2 } }),
      othername: () => ({ status: 200, body: { ok: true, name: 'someoneelse', policy: { join: 'open' }, members: 2 } }),
      negative:  () => ({ status: 200, body: { ok: true, name: 'negative', policy: { join: 'open' }, members: -1 } }),
      fraction:  () => ({ status: 200, body: { ok: true, name: 'fraction', policy: { join: 'open' }, members: 1.5 } }),
      enormous:  () => ({ status: 200, body: { ok: true, name: 'enormous', policy: { join: 'open' }, members: 1e12 } }),
      astext:    () => ({ status: 200, raw: 'this is not json' }),
      notok:     () => ({ status: 200, body: { ok: false, name: 'notok', policy: { join: 'open' }, members: 2 } }),
      nopolicy:  () => ({ status: 200, body: { ok: true, name: 'nopolicy', policy: null, members: 2 } }),
      broken:    () => ({ status: 500, body: { ok: false, error: 'boom' } }),
      pastonly:  () => ({ status: 200, body: { ok: true, name: 'pastonly', policy: { join: 'open', history: true }, members: 4 } }),
      moved:     () => ({ status: 302, headers: { location: '/c/elsewhere' }, raw: '' }),
      toolarge:  () => ({ status: 200, raw: JSON.stringify({ ok: true, name: 'toolarge', policy: { join: 'open' }, members: 2, pad: 'x'.repeat(1100 * 1024) }) }),
    };
    const fake = http.createServer((req, res) => {
      fakeSeen.push({ method: req.method, url: req.url, cookie: req.headers.cookie });
      const m = /^\/c\/([^\/?]+)$/.exec(req.url), a = m && answers[m[1]];
      if (!a) { res.writeHead(404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ ok: false, error: 'There is no such constellation here.' })); }
      const r = a();
      // the real host lets any page read its answers; without this the page's read fails at the browser, which would test the stand-in and not the shell
      res.writeHead(r.status, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, r.headers || {}));
      res.end(r.raw !== undefined ? r.raw : JSON.stringify(r.body));
    });
    await new Promise((r) => fake.listen(0, '127.0.0.1', r)); toClose.push({ close: () => new Promise((r) => fake.close(r)) });
    const FH = 'localhost:' + fake.address().port;

    // ---- nobody is signed in -----------------------------------------------------------------------------------------------------
    phase = 'C';
    let n0 = seen.length;
    const out0 = await keoCall(frame, 'cx.lookup', { address: H.host + '/c/garden' });
    check('with nobody signed in cx.lookup is refused with "Sign in", and the host was asked nothing', out0.ok === false && /Sign in/.test(out0.e) && seen.length === n0, [out0, seen.length - n0]);

    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Looker' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', /^did:keo:/.test(made.did), made);

    // ---- an address that is not one: refused with a sentence, no request ----------------------------------------------------------
    phase = 'D';
    n0 = seen.length; const f0 = fakeSeen.length; const s0 = await signCount();
    const bad = {};
    for (const [k, a] of [['empty', ''], ['spaces', '   '], ['webid', 'maya@example.com'], ['noname', H.host + '/c/'], ['shortname', H.host + '/c/ab'], ['reserved', H.host + '/c/admin'], ['noscheme path', H.host + '/garden'], ['number', 12], ['missing', undefined], ['object', { a: 1 }], ['long', 'a'.repeat(400) + '/c/x']]) bad[k] = await keoCall(frame, 'cx.lookup', { address: a });
    check('an empty address, a webID, a short or reserved name, no /c/, text that is not text and an address that is too long are each refused with a sentence', Object.values(bad).every((r) => r.ok === false && typeof r.e === 'string' && r.e.length > 15), bad);
    check('...the webID is called what it is, and the empty one is asked to type an address', /webID \(name@host\), not a constellation/.test(bad.webid.e) && /Type or paste the address/.test(bad.empty.e), [bad.webid.e, bad.empty.e]);
    check('...and neither host was asked anything, no question was put to the person and no passkey was used', seen.length === n0 && fakeSeen.length === f0 && !(await questionUp()) && (await signCount()) === s0);

    // ---- the real host's answers -------------------------------------------------------------------------------------------------
    phase = 'E';
    for (const n of ['garden', 'inner', 'door']) {
      const n1 = seen.length, p1 = await signCount();
      const r = await keoCall(frame, 'cx.lookup', { address: H.host + '/c/' + n });
      const mine = seen.slice(n1);
      check(n + ': the answer is exactly the seven fields with the values the host holds', r.ok && eq(Object.keys(r.r).sort(), ['address', 'history', 'host', 'join', 'members', 'name', 'sealed']) && eq(r.r, want[n]), r);
      check(n + ': the host saw ONE request, a GET of /c/' + n + ', with no cookie and no authorization (the browser does send the page origin on a read from another address, which is not checked here); no question, no passkey', mine.length === 1 && mine[0].method === 'GET' && mine[0].url === '/c/' + n && !mine[0].cookie && !mine[0].auth && !(await questionUp()) && (await signCount()) === p1, mine);
      const text = JSON.stringify(r);
      check(n + ': nothing in the answer is the constellation\'s id, a key or a DID', !text.includes(cxOf[n]) && !/did:keo/.test(text) && !/key/i.test(Object.keys(r.r || {}).join()), text);
    }
    {
      const r = await keoCall(frame, 'cx.lookup', { address: 'HTTP://' + H.host.toUpperCase() + '/c/Garden/' });
      check('a scheme, capitals and a slash after are fine: the same answer, in the canonical form', r.ok && eq(r.r, want.garden), r);
    }
    {
      const n1 = seen.length;
      const r = await keoCall(frame, 'cx.lookup', { address: H.host + '/c/nothere' });
      check('a name the host does not hold is told in words, and the host saw one GET', r.ok === false && r.e === 'There is no such constellation on that host.' && seen.slice(n1).length === 1, [r, seen.slice(n1)]);
    }
    check('the host was sent no POST by the page in all of this (the setup\'s POSTs came from Node before the log started)', seen.every((x) => x.method === 'GET'), seen.filter((x) => x.method !== 'GET'));

    // ---- the stand-in host ---------------------------------------------------------------------------------------------------------
    phase = 'F';
    {
      const ok = await keoCall(frame, 'cx.lookup', { address: FH + '/c/okfake' });
      check('a good answer from the stand-in is read like the real host\'s (open, private, no people yet: 0 members)', ok.ok && eq(ok.r, { address: FH + '/c/okfake', host: FH, name: 'okfake', members: 0, join: 'open', sealed: true, history: false }), ok);
      const sentence = 'That host did not describe the constellation as a keo host does.';
      for (const [n, why] of [['badjoin', 'a policy that is not a way to join'], ['othername', 'another name than the one asked for'], ['negative', 'a negative number of people'], ['fraction', 'a fraction of a person'], ['enormous', 'an enormous number of people'], ['astext', 'text that is not JSON'], ['notok', 'ok: false'], ['nopolicy', 'no policy'], ['broken', 'an error status']]) {
        const r = await keoCall(frame, 'cx.lookup', { address: FH + '/c/' + n });
        check('the stand-in\'s ' + why + ' is refused: "' + sentence + '"', r.ok === false && r.e === sentence, r);
      }
      const p = await keoCall(frame, 'cx.lookup', { address: FH + '/c/pastonly' });
      check('a policy that shares the past without being private is read as not sharing it (and not private)', p.ok && p.r.sealed === false && p.r.history === false && p.r.members === 4, p);
      const mv = await keoCall(frame, 'cx.lookup', { address: FH + '/c/moved' });
      check('a host that redirects is not followed: it is called unreachable, in words', mv.ok === false && /^Could not reach the host/.test(mv.e) && fakeSeen.filter((x) => x.url === '/c/elsewhere').length === 0, [mv, fakeSeen.slice(-2)]);
      const tl = await keoCall(frame, 'cx.lookup', { address: FH + '/c/toolarge' });
      check('an answer that is too large is refused in words', tl.ok === false && /too large/.test(tl.e), tl);
      const nf = await keoCall(frame, 'cx.lookup', { address: FH + '/c/unknown' });
      check('and the stand-in\'s own "no such constellation" (404) is the same sentence as the real host\'s', nf.ok === false && nf.e === 'There is no such constellation on that host.', nf);
      check('the stand-in was sent only GETs without cookies', fakeSeen.length > 0 && fakeSeen.every((x) => x.method === 'GET' && !x.cookie), fakeSeen.slice(0, 3));
    }

    // ---- the world is handed nothing but the answer ---------------------------------------------------------------------------------
    phase = 'G';
    {
      const ops = await frame.evaluate(() => Promise.all(['cx.lookup.raw', 'cx.lookupAll'].map((o) => window.keo.call(o, {}, 5000).then(() => 'answered', (e) => e.message))));
      check('no op the table does not have answers (nothing named like a raw read of a host)', ops.every((m) => /unknown op/.test(m)), ops);
      await page.evaluate(() => window.keoIdentity.signOut());
      const n1 = seen.length;
      const r = await keoCall(frame, 'cx.lookup', { address: H.host + '/c/garden' });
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
