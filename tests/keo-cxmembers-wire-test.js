// WHO IS IN A CONSTELLATION OR A CLUSTER (cx.members) IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a loopback port
// by this test (the host's own code, from the sibling repository): shell/shell.js (the op), shell/keo-cxfeed.js `rosterOf`, `membersPage` and keoCxFeed.members (the log's own list of people,
// owners first, then admins, then members in the order they came in; each with the name@host the host gave them where that checks, and `you` for the person at the screen).
// This is the list the room window's members column draws (tests/keo-room-ui-test.js draws it); the no-browser side is tests/keo-cxfeed-test.js.
//
// What it shows: the files are in the package; nobody signed in is refused; what cannot be asked (no address, a webID, a number, nothing) is refused in words with no request at all;
// a constellation Node made (olive its owner, emma an admin, a person with no name, a person with no name who is later taken off) gives exactly { address, people, total } with each person
// as { did, role, you, name? }, owners first and the rest in the order they came in, the names only where the host gave one, `you` on the page's own row alone, the page's own identity
// being the one it made; taking somebody off shows after the shell's five-second memory; a crowd of 46 is listed whole and the names are asked of the host twenty at a time (three
// requests); a cluster lists ITS people and not its parent's; the page's private constellation lists the page alone; a private constellation the page is not in is refused in words after plain
// GETs only; a host whose names route fails still gives the list, with nobody named; every call is plain GETs of the host (no POST, no cookie), no question and no passkey (the
// authenticator's sign counter does not move); nothing in an answer holds a key, an epoch, an id or a receipt.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxmembers-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, anything DRAWN (tests/keo-room-ui-test.js draws it), a constellation of the
// full 300 people (the reducer's cap is tested without a browser), a name that changes while the list is open (names are kept five minutes), a clock moved forward.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxmembers-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-hostclient.js', 'keo-cxlog.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const shellSrc = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
  check('the package\'s shell.js names the op cx.members exactly once and keo-cxfeed.js exports `members`', (shellSrc.match(/'cx\.members'/g) || []).length === 1 && /members: function \(a\)/.test(fs.readFileSync(path.join(EXT, 'keo-cxfeed.js'), 'utf8')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxm-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|aborted|youtube\.com\/iframe_api/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForGate(page);

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const ask = async (yes) => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };

    // nobody is signed in
    let r = await keoCall(frame, 'cx.members', { address: 'example.com/c/garden' });
    check('with nobody signed in cx.members is refused with "Sign in", and no question is put', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- a real host and other people ---------------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxm-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const certs = {}, cxOf = {};
    const person = async () => { const P = await F.makePerson('inception'); certs[P.did] = await F.cert(P, { aud: origin, now: Date.now() - 5 * 60000 }); return P; };
    const claim = async (P, name) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-host-claim', aud: origin, name }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the name ' + name + ': ' + JSON.stringify(jj));
    };
    const send = async (name, P, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const addr = (n) => H.host + '/c/' + n;
    const O = await person(), E = await person(), U1 = await person(), U2 = await person();
    await claim(O, 'olive'); await claim(E, 'emma');
    const make = async (op, args, want) => { const p = keoCall(frame, op, args); await ask(true); const o = await p; check('(setup) ' + want, o.ok, o); return o; };

    // gathering: olive's, a person with no name, then emma made an admin (so she comes third in arrival and first after the owner by role), another with no name (U2, taken off later), then the page joins
    await send('gathering', O, 'genesis', { name: 'gathering', host: H.host, policy: { join: 'open' } });
    await send('gathering', U1, 'member-join', {});
    await send('gathering', O, 'member-add', { did: E.did, role: 'admin' });     // the admin comes AFTER a member, so that order by role and order of arrival differ
    await send('gathering', U2, 'member-join', {});
    await make('cx.join', { address: addr('gathering') }, 'the page joins gathering');

    // ---- what cannot be asked: refused in words with NO request at all ------------------------------------------------------------------------------
    phase = 'D';
    const n0 = outside.length;
    const bad = [['nothing', {}], ['an address that is a webID', { address: 'maya@example.com' }], ['an address that is a number', { address: 5 }], ['an empty address', { address: '' }], ['words that are not an address', { address: 'not an address' }]];
    const badOut = [];
    for (const [what, a] of bad) { const o = await keoCall(frame, 'cx.members', a); badOut.push([what, o.ok === false && typeof o.e === 'string' && o.e.length > 5 && !(await questionUp()), o.e]); }
    check('five requests that are not an address of a constellation are each refused in words, with no question', badOut.every((x) => x[1]), badOut.filter((x) => !x[1]));
    note('the sentences: ' + JSON.stringify(badOut.map((x) => x[2])));
    check('...and not one request left the page for them', outside.length === n0, outside.slice(n0));

    // ---- a constellation made in Node ---------------------------------------------------------------------------------------------------------------
    phase = 'E';
    const reqs0 = outside.length, sc0 = await signCount();
    r = await keoCall(frame, 'cx.members', { address: addr('gathering') });
    const A = r.ok ? r.r : null;
    note('gathering: ' + JSON.stringify(A && A.people.map((p) => [p.role, p.you, p.name || null])));
    check('the answer is exactly { address, people, total } and each person is { did, role, you } with a name only where the host gave one', r.ok && eq(Object.keys(A).sort(), ['address', 'people', 'total']) && A.address === addr('gathering') && A.total === 5 && A.people.length === 5 && A.people.every((p) => /^did:keo:/.test(p.did) && ['owner', 'admin', 'member'].indexOf(p.role) >= 0 && typeof p.you === 'boolean' && Object.keys(p).every((k) => ['did', 'role', 'you', 'name'].indexOf(k) >= 0)), r);
    const dids = A ? A.people.map((p) => p.did) : [];
    check('the people are olive (owner), emma (admin), the two with no name in the order they came in, then the page, which is the identity this page made', A && eq(dids, [O.did, E.did, U1.did, U2.did, DID]) && eq(A.people.map((p) => p.role), ['owner', 'admin', 'member', 'member', 'member']), A && A.people.map((p) => [p.did.slice(-6), p.role]));
    check('only the page\'s own row says `you`', A && eq(A.people.map((p) => p.you), [false, false, false, false, true]), A && A.people.map((p) => p.you));
    check('olive and emma are named olive@host and emma@host and the two with no name have no `name` at all; the page has no name on this host', A && A.people[0].name === 'olive@' + H.host && A.people[1].name === 'emma@' + H.host && !('name' in A.people[2]) && !('name' in A.people[3]), A && A.people.map((p) => p.name));
    note('the page\'s own row name: ' + JSON.stringify(A && A.people[4].name));
    const mine = outside.slice(reqs0).filter((x) => x.indexOf(origin) >= 0);
    check('the call was plain GETs of the host (the log, its key, the names) and nothing else: no POST, no question, no passkey', mine.length > 0 && mine.every((x) => /^GET /.test(x)) && !(await questionUp()) && (await signCount()) === sc0, [mine.slice(0, 6), await signCount(), sc0]);
    check('nothing in the answer holds a key, an epoch, a seal, a receipt or a constellation id', !/epoch|sealed|receipt|"key"|cx"|"id"|signature|secret/i.test(JSON.stringify(A)), A && JSON.stringify(A).slice(0, 300));
    check('the world frame asked no host for anything', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0, worldSide.slice(0, 5));

    // somebody is taken off: the list follows once the shell's memory of the read (five seconds) is over
    await send('gathering', O, 'member-remove', { did: U2.did });
    await sleep(5400);
    r = await keoCall(frame, 'cx.members', { address: addr('gathering') });
    check('a person taken off by the owner is gone from the list (the others stay in order) after the five seconds', r.ok && r.r.total === 4 && eq(r.r.people.map((p) => p.did), [O.did, E.did, U1.did, DID]), r.ok ? r.r.people.map((p) => p.did.slice(-6)) : r);

    // ---- a crowd: 46 people, the names asked twenty at a time ------------------------------------------------------------------------------------------------
    phase = 'F';
    await send('crowd', O, 'genesis', { name: 'crowd', host: H.host, policy: { join: 'open' } });
    const crowd = [O.did];
    for (let i = 0; i < 45; i++) { const P = await person(); await send('crowd', P, 'member-join', {}); crowd.push(P.did); }
    const c0 = outside.length;
    r = await keoCall(frame, 'cx.members', { address: addr('crowd') });
    const namesGets = outside.slice(c0).filter((x) => /^GET .*\/c\/crowd\/names\?/.test(x));
    check('a crowd of 46 is listed whole, owner first and the rest in the order they came in, none of them `you` (the page is not in it: a public constellation may be read by anybody)', r.ok && r.r.total === 46 && eq(r.r.people.map((p) => p.did), crowd) && r.r.people.every((p) => p.you === false), r.ok ? [r.r.total, r.r.people.length] : r);
    check('olive is named and the other 45 are not', r.ok && r.r.people[0].name === 'olive@' + H.host && r.r.people.slice(1).every((p) => !('name' in p)), r.ok && r.r.people.slice(0, 3).map((p) => p.name));
    check('the names were asked of the host twenty people at a time: three requests for 46, and no other request but GETs', namesGets.length === 3 && outside.slice(c0).filter((x) => x.indexOf(origin) >= 0).every((x) => /^GET /.test(x)), [namesGets.length, outside.slice(c0).length]);
    note('MEASURED: 46 people took ' + namesGets.length + ' names requests and ' + outside.slice(c0).filter((x) => x.indexOf(origin) >= 0).length + ' requests to the host in all');
    const c1 = outside.length;
    r = await keoCall(frame, 'cx.members', { address: addr('crowd') });
    check('asked again at once the list comes from the shell\'s memory (five seconds) and the names from its own (five minutes): the host is asked nothing', r.ok && r.r.total === 46 && outside.slice(c1).filter((x) => x.indexOf(origin) >= 0).length === 0, [r.ok && r.r.total, outside.slice(c1)]);

    // ---- a cluster lists ITS people, the page's private constellation lists the page alone -----------------------------------------------------------------------
    phase = 'G';
    await make('cx.create', { name: 'ownland', host: H.host, join: 'open' }, 'the page makes its own constellation ownland');
    await make('cx.makeroom', { parent: addr('ownland'), name: 'studio', join: 'open' }, 'the page makes the cluster studio in it');
    cxOf.ownland = (await summary('ownland')).cx; cxOf.studio = (await summary('studio')).cx;
    await send('ownland', O, 'member-join', {});
    await send('ownland', E, 'member-join', {});
    await send('studio', O, 'member-join', {});
    r = await keoCall(frame, 'cx.members', { address: addr('studio') });
    check('the cluster studio lists its own two people, the page (owner, `you`) and olive, and not emma, who is in the constellation and not in the cluster', r.ok && r.r.total === 2 && eq(r.r.people.map((p) => [p.did, p.role, p.you]), [[DID, 'owner', true], [O.did, 'member', false]]), r.ok ? r.r.people.map((p) => [p.did.slice(-6), p.role, p.you]) : r);
    r = await keoCall(frame, 'cx.members', { address: addr('ownland') });
    check('and the constellation lists its three: the page, olive and emma', r.ok && r.r.total === 3 && eq(r.r.people.map((p) => p.did), [DID, O.did, E.did]), r.ok ? r.r.people.map((p) => p.did.slice(-6)) : r);
    await make('cx.create', { name: 'vault', host: H.host, join: 'invite', sealed: true }, 'the page makes the private constellation vault');
    r = await keoCall(frame, 'cx.members', { address: addr('vault') });
    check('the page\'s private constellation lists the page alone, as its owner', r.ok && r.r.total === 1 && r.r.people[0].did === DID && r.r.people[0].role === 'owner' && r.r.people[0].you === true, r);

    // ---- what is refused after reading: a private constellation that is not on the person's list ----------------------------------------------------------------
    phase = 'H';
    await send('locked', O, 'genesis', { name: 'locked', host: H.host, policy: { join: 'open', sealed: true } });
    const l0 = outside.length;
    r = await keoCall(frame, 'cx.members', { address: addr('locked') });
    note('locked said: ' + JSON.stringify(r.e));
    check('a private constellation that is not on the person\'s list is refused in words, with no list and no identity in the sentence', r.ok === false && typeof r.e === 'string' && r.e.length > 5 && !/did:keo/.test(r.e), r);
    check('...after plain GETs only, no question and no passkey', outside.slice(l0).filter((x) => x.indexOf(origin) >= 0).every((x) => /^GET /.test(x)) && !(await questionUp()), outside.slice(l0));
    r = await keoCall(frame, 'cx.members', { address: addr('nowhere') });
    check('a constellation the host does not hold is refused in words (the host\'s own: "That host has no constellation of that name.")', r.ok === false && /no constellation of that name/.test(r.e), r);

    // ---- a host whose names route fails still gives the list ------------------------------------------------------------------------------------------------------
    phase = 'I';
    await send('quiet', O, 'genesis', { name: 'quiet', host: H.host, policy: { join: 'open' } });
    await send('quiet', E, 'member-join', {});
    await ctx.route((u) => /\/c\/quiet\/names/.test(u), (rt) => rt.abort());
    r = await keoCall(frame, 'cx.members', { address: addr('quiet') });
    check('with the names route failing the list is still given, with both people and nobody named', r.ok && r.r.total === 2 && eq(r.r.people.map((p) => p.did), [O.did, E.did]) && r.r.people.every((p) => !('name' in p)), r);

    // ---- a cluster against its parent: who has left it, and whether an admin may take the cluster over (the Take over notice and the marks in the members column) ------------------
    phase = 'J';
    const N = await person(), M = await person(), Z = await person();
    await send('hubx', O, 'genesis', { name: 'hubx', host: H.host, policy: { join: 'open' } });
    await send('hubx', O, 'member-add', { did: N.did, role: 'admin' });
    await send('hubx', M, 'member-join', {});
    await send('hubx', Z, 'member-join', {});
    await make('cx.join', { address: addr('hubx') }, 'the page joins hubx, a plain constellation of olive\'s, as a member');
    await send('clubx', N, 'genesis', { name: 'clubx', host: H.host, policy: { join: 'invite' }, parent: 'hubx' });
    await send('clubx', N, 'member-add', { did: DID, role: 'admin' });
    await send('clubx', N, 'member-add', { did: M.did, role: 'member' });
    // a second parent and a cluster of it, for the shell's memory of a parent: N is an admin of hubq and is in it, so the N who is out of hubx (below) is not out of hubq
    await send('hubq', O, 'genesis', { name: 'hubq', host: H.host, policy: { join: 'open' } });
    await send('hubq', O, 'member-add', { did: N.did, role: 'admin' });
    await make('cx.join', { address: addr('hubq') }, 'the page joins hubq');
    await send('clubq', N, 'genesis', { name: 'clubq', host: H.host, policy: { join: 'invite' }, parent: 'hubq' });
    await send('clubq', N, 'member-add', { did: DID, role: 'admin' });
    const j0 = outside.length, jsc0 = await signCount();
    r = await keoCall(frame, 'cx.members', { address: addr('clubx') });
    let J = r.ok ? r.r : null;
    check('the page, an ADMIN of the cluster clubx, whose owner N is still in hubx, is told the parent and that nobody may be taken over: { address, parent, people, takeover: false, total } with nobody marked out', J && eq(Object.keys(J).sort(), ['address', 'parent', 'people', 'takeover', 'total']) && J.parent === 'hubx' && J.takeover === false && J.total === 3 && eq(J.people.map((p) => p.did), [N.did, DID, M.did]) && J.people.every((p) => !('out' in p)), r);
    const jmine = outside.slice(j0).filter((x) => x.indexOf(origin) >= 0);
    check('...made of plain GETs of the host (the cluster\'s log and the parent\'s), no POST, no question, no passkey', jmine.length > 0 && jmine.every((x) => /^GET /.test(x)) && jmine.some((x) => /\/c\/hubx/.test(x)) && !(await questionUp()) && (await signCount()) === jsc0, [jmine.slice(0, 8), await signCount(), jsc0]);
    await send('hubx', O, 'member-remove', { did: N.did });
    await sleep(5400);
    const j1 = outside.length;
    r = await keoCall(frame, 'cx.members', { address: addr('clubx') });
    J = r.ok ? r.r : null;
    check('after olive takes N, the cluster\'s only owner, out of hubx, the page is told it may take clubx over, and that N (and nobody else) is out of hubx', J && J.parent === 'hubx' && J.takeover === true && J.total === 3 && eq(J.people.map((p) => [p.did, p.role, p.out === true]), [[N.did, 'owner', true], [DID, 'admin', false], [M.did, 'member', false]]), r);
    check('a person is marked `out` only with the value true (no `out: false`), and `you` stays on the page\'s own row', J && J.people.every((p) => !('out' in p) || p.out === true) && eq(J.people.map((p) => p.you), [false, true, false]), J && J.people);
    check('Z, who is in hubx and not in clubx, is nowhere in the answer, and nothing in it holds a key, an epoch, an id or the parent\'s list of people', J && JSON.stringify(J).indexOf(Z.did) < 0 && !/epoch|sealed|receipt|"key"|cx"|"id"|signature|secret|"dids"/i.test(JSON.stringify(J)), J && JSON.stringify(J).slice(0, 300));
    const j2 = outside.length;
    r = await keoCall(frame, 'cx.members', { address: addr('clubx') });
    check('asked again at once the answer is the same, from the shell\'s memory: neither clubx nor hubx is asked again', r.ok && eq(r.r, J) && outside.slice(j2).filter((x) => x.indexOf(origin) >= 0).length === 0, [r.ok && r.r, outside.slice(j2)]);
    check('the page\'s ask for the Take over notice made only plain GETs and no question', outside.slice(j1).filter((x) => x.indexOf(origin) >= 0).every((x) => /^GET /.test(x)) && !(await questionUp()) && (await signCount()) === jsc0);
    // the memory of a parent is kept per parent: a second cluster, read within the same few seconds, is judged by ITS parent (where N, who is out of hubx, is in)
    r = await keoCall(frame, 'cx.members', { address: addr('clubq') });
    check('a cluster of another constellation (hubq, where N is in), read straight after, is judged by its own parent and not by the memory of hubx: N is not out and nothing may be taken over', r.ok && r.r.parent === 'hubq' && r.r.takeover === false && r.r.total === 2 && r.r.people.every((p) => !('out' in p)), r);

    // an ordinary MEMBER of a cluster is told nothing about the parent, and the parent is not even asked for (a request nobody needs)
    await send('hubm', O, 'genesis', { name: 'hubm', host: H.host, policy: { join: 'open' } });
    await send('hubm', M, 'member-join', {});
    await make('cx.join', { address: addr('hubm') }, 'the page joins hubm (a cluster can be joined only by somebody in its constellation)');
    await send('clubm', O, 'genesis', { name: 'clubm', host: H.host, policy: { join: 'open' }, parent: 'hubm' });
    await send('clubm', M, 'member-join', {});
    await make('cx.join', { address: addr('clubm') }, 'the page joins the cluster clubm as a member');
    const jm0 = outside.length;
    r = await keoCall(frame, 'cx.members', { address: addr('clubm') });
    check('the page, an ordinary member of the cluster clubm, gets the plain answer { address, people, total }: no parent, no marks, no takeover', r.ok && eq(Object.keys(r.r).sort(), ['address', 'people', 'total']) && r.r.total === 3 && r.r.people.every((p) => !('out' in p)), r);
    check('...and the cluster\'s parent (hubm) was not asked for at all: the cluster\'s own log was read and nothing of the parent\'s', outside.slice(jm0).some((x) => /\/c\/clubm/.test(x)) && !outside.slice(jm0).some((x) => /\/c\/hubm/.test(x)), outside.slice(jm0));

    // an OWNER of a cluster is told the parent and the marks, never that she may take over
    r = await keoCall(frame, 'cx.members', { address: addr('studio') });
    check('the page, an OWNER of the cluster studio (its parent is ownland, where everybody is in), gets the parent, nobody marked and takeover false', r.ok && eq(Object.keys(r.r).sort(), ['address', 'parent', 'people', 'takeover', 'total']) && r.r.parent === 'ownland' && r.r.takeover === false && r.r.people.every((p) => !('out' in p)), r);

    // a constellation is no cluster: no parent, however much the page manages it
    r = await keoCall(frame, 'cx.members', { address: addr('ownland') });
    check('the page, the owner of the constellation ownland (not a cluster), gets the plain answer { address, people, total }', r.ok && eq(Object.keys(r.r).sort(), ['address', 'people', 'total']) && r.r.people.every((p) => !('out' in p)), r);

    // a parent that cannot be read: the list is still given, with nothing said about the parent
    await send('hubf', O, 'genesis', { name: 'hubf', host: H.host, policy: { join: 'open' } });
    await make('cx.join', { address: addr('hubf') }, 'the page joins hubf');
    await send('clubf', O, 'genesis', { name: 'clubf', host: H.host, policy: { join: 'open' }, parent: 'hubf' });
    await send('clubf', O, 'member-add', { did: DID, role: 'admin' });
    await ctx.route((u) => /\/c\/hubf(\/|\?|$)/.test(u), (rt) => rt.abort());
    r = await keoCall(frame, 'cx.members', { address: addr('clubf') });
    check('with the PARENT\'s log failing to load the list of the cluster is still given, exactly { address, people, total }, nobody marked and no takeover offered', r.ok && eq(Object.keys(r.r).sort(), ['address', 'people', 'total']) && r.r.total === 2 && eq(r.r.people.map((p) => p.did), [O.did, DID]) && r.r.people.every((p) => !('out' in p)), r);

    phase = 'Z';
    check('no request left the package except to the test\'s own hosts', outside.every((x) => /^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)), outside.filter((x) => !/^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)).slice(0, 5));
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } finally {
    for (const c of toClose) { try { await c.close(); } catch (e) { /* closing */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('TEST ERROR', e); process.exit(2); });
