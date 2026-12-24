// The LIST OF A CONSTELLATION'S ROOMS read IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call): the bridge op cx.rooms (shell/shell.js) and
// shell/keo-hostclient.js `rooms`, against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository, with its
// /c/<name>/rooms route) and a scripted stand-in host (a plain Node server) that answers wrongly in the ways a host may. The page makes its own identity; other people
// (Node, real identity logs, tests/cxlog-fixtures.js) make the constellations and rooms, so what the page is shown is judged against what was made, typed in here by hand.
//
// What it shows: the op and the client are in the package; nobody signed in is refused with no request; an address that is not a constellation's, a `mine` that is not true
// or false, a page size that is not 1 to 50 and a place that is not a name are refused in words with NO request (the last two with `mine` off: with `mine` on they are
// said only after the shell's question, see the end of this note); the plain read is ONE GET with no cookie, no question and no passkey, and gives exactly the rooms that
// are not private, each as { address, name, members, join, sealed, history, voice, video, ephemeral }; the signed read (`mine: true`) is ONE POST, the shell puts its question
// first (and a "no" sends nothing and asks the authenticator nothing) only while no certificate for that host is held, and it adds the private rooms this identity is in and
// the private rooms of the constellation's own that its people may join (a room that is by invitation only and has not this person stays out, with no word of it); a second
// signed read asks nothing and no passkey; a private constellation shows nothing to a plain read and its rooms to its member; paging by the place the host names; a room has
// no rooms; a constellation the host does not hold is said so; the stand-in's wrong answers (another host or name, entries that are not a list, more than the page asked
// for, an extra or a missing field, a name that could not be one or is the parent's, a way to join that is not one, the past shared without being private, video without
// voice, a number of people that is not a whole number, out of order or repeated or not after the place asked for, a next place that is not the last name, text that is not
// JSON, an error status, a redirect, an answer that is too large) are each refused in one sentence; a signed read of a host whose key is not pinned is refused with nothing
// sent; nothing in an answer is a DID, an id or a key; the world frame asks no host for anything.
// NOT shown: a real authenticator, a real network or TLS, a host that never answers (the time limit is read from the code, not waited for), anything DRAWN (no screen calls
// this op yet), and the order of the shell's checks when `mine` is on and the page size is wrong (the question comes first: not tested, not changed).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxrooms-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. A declined question is not asked again for ten seconds, so the run takes about a minute.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxrooms-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const SENTENCE = 'That host did not answer a request for rooms as a keo host does.', NOHOLD = 'There is no such constellation on that host.';

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-hostclient.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const toClose = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'rl-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const worldSide = [];
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com|Geolocation|CORS|redirect|net::/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    ctx.on('request', (r) => {
      const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
      let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
      if (!own) worldSide.push(r.method() + ' ' + u);
    });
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
    check('the page has the new client function and raised no error while loading', await page.evaluate(() => typeof window.keoHostClient.rooms === 'function') && errors.length === 0, errors);

    // ---- the real host, and the people and rooms Node makes ---------------------------------------------------------------------------------------
    phase = 'B';
    const H = await start({ dataDir: path.join(WORK, 'rl-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const origin = 'http://' + H.host;
    const seen = [];
    H.server.on('request', (req) => { seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization }); });
    const O = await F.makePerson('inception');
    const certO = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const post = async (name, type, body) => {
      const st = await F.statement(O, certO, { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const nodeGet = async (p) => { const r = await fetch(origin + p); return { status: r.status, body: await r.json().catch(() => null) }; };
    const hostRooms = async (name, qs) => (await nodeGet('/c/' + name + '/rooms' + (qs || ''))).body;

    // ---- nobody is signed in -----------------------------------------------------------------------------------------------------------------
    phase = 'C';
    let n0 = seen.length;
    const out0 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/park' });
    check('with nobody signed in cx.rooms is refused with "Sign in", the host was asked nothing and no question was put', out0.ok === false && /Sign in/.test(out0.e) && seen.length === n0 && !(await questionUp()), out0);
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Looker' }).then((x) => ({ did: x.did })));
    const DID = made.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }).then((h) => toClose.push(h));

    // park: not private, open; the page is a member. Its rooms: two plain, three private (one the page is in, one by invitation with no page, one anybody in park may join).
    await post('park', 'genesis', { name: 'park', host: H.host, policy: { join: 'open' } });
    await post('park', 'member-add', { did: DID, role: 'member' });
    const room = (name, parent, policy, extra) => post(name, 'genesis', Object.assign({ name, host: H.host, policy, parent }, extra || {}));
    await room('pk-open', 'park', { join: 'open' });
    await room('pk-voice', 'park', { join: 'invite' }, { room: { voice: true, video: true, ephemeral: true } });
    await room('pk-secret', 'park', { join: 'invite', sealed: true });
    await room('pk-mine', 'park', { join: 'invite', sealed: true, history: true }); await post('pk-mine', 'member-add', { did: DID, role: 'member' });
    await room('pk-door', 'park', { join: 'open', sealed: true });
    // vault: private. Its rooms are private too: one the page is in, one by invitation, one anybody in vault may join.
    await post('vault', 'genesis', { name: 'vault', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('vault', 'member-add', { did: DID, role: 'member' });
    await room('vt-a', 'vault', { join: 'invite', sealed: true }); await post('vt-a', 'member-add', { did: DID, role: 'member' });
    await room('vt-b', 'vault', { join: 'invite', sealed: true });
    await room('vt-c', 'vault', { join: 'open', sealed: true });
    // many: sixty plain rooms, to page through
    await post('many', 'genesis', { name: 'many', host: H.host, policy: { join: 'open' } });
    for (let i = 0; i < 60; i++) await room('mr-' + String(i).padStart(2, '0'), 'many', { join: 'open' });
    const E = (name, over) => Object.assign({ address: H.host + '/c/' + name, name, members: 1, join: 'open', sealed: false, history: false, voice: false, video: false, ephemeral: false }, over || {});
    const namesOf = (r) => r.ok ? r.r.entries.map((e) => e.name) : null;

    // ---- what is no good is refused in words, with no request -------------------------------------------------------------------------------------
    phase = 'D';
    n0 = seen.length; let s0 = await signCount();
    const bad = {};
    for (const [k, a] of [['no address', {}], ['not an address', { address: 'not an address' }], ['a webID', { address: 'maya@example.com' }], ['mine as text', { address: H.host + '/c/park', mine: 'yes' }], ['mine as a number', { address: H.host + '/c/park', mine: 1 }],
      ['limit zero', { address: H.host + '/c/park', limit: 0 }], ['limit fifty-one', { address: H.host + '/c/park', limit: 51 }], ['limit a fraction', { address: H.host + '/c/park', limit: 1.5 }], ['limit as text', { address: H.host + '/c/park', limit: '5' }],
      ['after in capitals', { address: H.host + '/c/park', after: 'ABC' }], ['after with a slash', { address: H.host + '/c/park', after: 'a/b' }], ['after too long', { address: H.host + '/c/park', after: 'a'.repeat(33) }], ['after a number', { address: H.host + '/c/park', after: 5 }]]) bad[k] = await keoCall(frame, 'cx.rooms', a);
    check('thirteen requests that cannot be made are each refused with a sentence', Object.values(bad).every((r) => r.ok === false && typeof r.e === 'string' && r.e.length > 10), bad);
    check('...the page size and the place are named as such', /between 1 and 50/.test(bad['limit zero'].e) && /not a place in the list of rooms/.test(bad['after in capitals'].e), [bad['limit zero'].e, bad['after in capitals'].e]);
    check('...the host was asked nothing, no question was put to the person and no passkey was used', seen.length === n0 && !(await questionUp()) && (await signCount()) === s0);

    // ---- the plain read ----------------------------------------------------------------------------------------------------------------------
    phase = 'E';
    let r;
    {
      const n1 = seen.length; s0 = await signCount();
      r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/park' });
      const mine = seen.slice(n1);
      check('a plain read of park gives the two rooms that are not private, in name order, with the host\'s values (voice, video and an ephemeral chat on the second)', r.ok && eq(r.r.entries, [E('pk-open'), E('pk-voice', { join: 'invite', voice: true, video: true, ephemeral: true })]) && r.r.next === null && r.r.signed === false && r.r.address === H.host + '/c/park', r);
      check('...each entry has exactly ten fields', r.ok && r.r.entries.every((e) => eq(Object.keys(e).sort(), ['address', 'ephemeral', 'history', 'join', 'members', 'name', 'sealed', 'video', 'voice'])), r);
      check('...the host saw ONE request, a GET of /c/park/rooms with no cookie and no authorization; no question and no passkey', mine.length === 1 && mine[0].method === 'GET' && /^\/c\/park\/rooms\?limit=50$/.test(mine[0].url) && !mine[0].cookie && !mine[0].auth && !(await questionUp()) && (await signCount()) === s0, mine);
      const text = JSON.stringify(r);
      check('...no word of the three private rooms, and nothing in the answer is a DID, an id or a key', !/pk-secret|pk-mine|pk-door/.test(text) && !/did:keo/.test(text) && Object.values(cxOf).every((id) => !text.includes(id)) && !/"(cx|key|copies|did)"/.test(text), text.slice(0, 300));
    }
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/vault', mine: false });
    check('a plain read of a private constellation gives an empty list, and says nothing of the three rooms it has (mine: false is the same as leaving it out)', r.ok && eq(r.r.entries, []) && r.r.next === null && !/vt-/.test(JSON.stringify(r)), r);
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/pk-open' });
    check('a room has no rooms: its answer is an empty list', r.ok && eq(r.r.entries, []) && r.r.next === null, r);
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/nowhere' });
    check('a constellation the host does not hold is said so in the words of the client', r.ok === false && r.e === NOHOLD, r);
    {
      const n1 = seen.length;
      r = await keoCall(frame, 'cx.rooms', { address: ' ' + H.host.toUpperCase() + '/c/PARK ' });
      check('capitals and spaces around the address are ignored: the same two rooms, and the host is asked for /c/park', r.ok && eq(namesOf(r), ['pk-open', 'pk-voice']) && seen.slice(n1).length === 1 && /^\/c\/park\/rooms/.test(seen[n1].url), [r, seen.slice(n1)]);
    }
    {
      // paging: sixty rooms of many, fifty and then ten, by the place the host names
      const want = (await hostRooms('many')), want2 = (await hostRooms('many', '?after=' + want.next));
      const r1 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/many' });
      check('sixty rooms: the first page is fifty, in order, with the place to go on from', r1.ok && r1.r.entries.length === 50 && eq(r1.r.entries.map((e) => e.name), want.entries.map((e) => e.name)) && r1.r.next === 'mr-49', r1.ok ? [r1.r.entries.length, r1.r.next] : r1);
      const n1 = seen.length;
      const r2 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/many', after: r1.r.next });
      check('...the next page, asked for by that place, is the other ten and has none after it', r2.ok && r2.r.entries.length === 10 && eq(r2.r.entries.map((e) => e.name), want2.entries.map((e) => e.name)) && r2.r.next === null && seen.slice(n1).length === 1 && seen[n1].url === '/c/many/rooms?limit=50&after=mr-49', [r2, seen.slice(n1)]);
      const r3 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/many', limit: 7 });
      check('a smaller page can be asked for: seven, and the place to go on from is the seventh', r3.ok && r3.r.entries.length === 7 && r3.r.next === 'mr-06', r3.ok ? [r3.r.entries.length, r3.r.next] : r3);
      const all = r1.r.entries.concat(r2.r.entries).map((e) => e.name);
      check('...together the sixty rooms once each', all.length === 60 && new Set(all).size === 60 && eq(all, all.slice().sort()), all.length);
    }
    check('the page has made no POST so far (the setup\'s POSTs came from Node)', !seen.some((x) => x.method === 'POST' && /\/rooms/.test(x.url)), seen.filter((x) => x.method === 'POST'));

    // ---- the signed read ---------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    await sleep(500);
    let nPost = seen.length, before = await signCount();
    let p1 = keoCall(frame, 'cx.rooms', { address: H.host + '/c/park', mine: true });
    let q = await ask(false); r = await p1;
    check('a signed read with no certificate held puts the shell\'s question first: it names the constellation, the host, says nothing is changed and that the passkey is asked once, and has no DID', q.title === 'Look at the rooms of ' + H.host + '/c/park?' && q.yes === 'Look' && new RegExp(H.host.replace(/\./g, '\\.')).test(q.text) && /Nothing is changed/.test(q.text) && /once/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" refuses the call in words, the host was sent nothing and the authenticator was asked for nothing', r.ok === false && /not confirmed/.test(r.e) && seen.length === nPost && (await signCount()) === before, [r, seen.length - nPost]);
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.rooms', { address: H.host + '/c/park', mine: true }); await ask(true); r = await p1;
    const prompts = (await signCount()) - before;
    note('passkey assertions asked for the first signed read (the certificate for this host was not held): ' + prompts);
    check('a "yes" gives what the person may see: the two plain rooms, the private room they are in and the private room anybody in park may join; not the private room by invitation', r.ok && r.r.signed === true && eq(namesOf(r), ['pk-door', 'pk-mine', 'pk-open', 'pk-voice']), r);
    check('...each private room says so, and the one with its past shared says that too; the members are counted', r.ok && eq(r.r.entries[0], E('pk-door', { sealed: true })) && eq(r.r.entries[1], E('pk-mine', { join: 'invite', sealed: true, history: true, members: 2 })), r.ok ? r.r.entries.slice(0, 2) : r);
    const mineReqs = seen.slice(nPost);
    check('...the host saw ONE request, a POST of /c/park/rooms; no cookie; the authenticator was asked once (twice for an identity with post-quantum keys), for the certificate', mineReqs.length >= 1 && mineReqs.filter((x) => x.method === 'POST').length === 1 && /^\/c\/park\/rooms\?limit=50$/.test(mineReqs.filter((x) => x.method === 'POST')[0].url) && !mineReqs.some((x) => x.cookie) && prompts === (((await keoCall(frame, 'pq.state')).r || {}).hasKeys ? 2 : 1), [mineReqs, prompts]);
    check('...the answer holds no DID, no id and no key', !/did:keo/.test(JSON.stringify(r)) && Object.values(cxOf).every((id) => !JSON.stringify(r).includes(id)) && !/"(cx|key|copies|did)"/.test(JSON.stringify(r)));
    {
      nPost = seen.length; before = await signCount();
      const r2 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/park', mine: true });
      check('a second signed read asks no question and no passkey, makes one POST (a statement is used once, so it is a new one), and gives the same rooms', r2.ok && eq(r2.r, r.r) && !(await questionUp()) && (await signCount()) === before && seen.slice(nPost).filter((x) => x.method === 'POST').length === 1, [r2, seen.slice(nPost)]);
      nPost = seen.length;
      const r3 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/park', mine: true, limit: 2 });
      const r4 = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/park', mine: true, limit: 2, after: r3.ok && r3.r.next });
      check('paging a signed read by two: the first two and a place to go on from, then the other two and none (the hidden room is never counted or named)', r3.ok && eq(namesOf(r3), ['pk-door', 'pk-mine']) && r3.r.next === 'pk-mine' && r4.ok && eq(namesOf(r4), ['pk-open', 'pk-voice']) && r4.r.next === null && !/pk-secret/.test(JSON.stringify([r3, r4])), [r3, r4]);
      check('...each page was a request of its own (two POSTs)', seen.slice(nPost).filter((x) => x.method === 'POST').length === 2, seen.slice(nPost));
    }
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/vault', mine: true });
    check('a signed read of the private constellation, as a member, gives the private room they are in and the one its people may join, and not the one by invitation', r.ok && eq(namesOf(r), ['vt-a', 'vt-c']) && r.r.entries.every((e) => e.sealed) && !/vt-b/.test(JSON.stringify(r)), r);
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/nowhere', mine: true });
    check('a signed read of a constellation the host does not hold is said so in the words of the client, not the host', r.ok === false && r.e === NOHOLD, r);
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/pk-mine', mine: true });
    check('a signed read of a room gives an empty list', r.ok && eq(r.r.entries, []), r);
    check('...no request of the page to the host was anything but a GET or a POST of /c/<name>/rooms (no other route, no cookie)', seen.every((x) => (x.method === 'GET' || x.method === 'POST') && !x.cookie) && seen.filter((x) => x.method === 'POST' && !/^\/c\/[a-z0-9-]+\/rooms/.test(x.url) && !/\/events$/.test(x.url)).length === 0, seen.filter((x) => x.method === 'POST').map((x) => x.url));
    check('the world frame itself asked no host for anything', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide);

    {
      // the client itself, called in the page (the bridge op never passes these): a `signed` that is not true or false, and the flag a missing constellation carries
      const f0 = seen.length;
      const tellIn = (args) => page.evaluate((a) => window.keoHostClient.rooms(a).then(() => ({ ok: true }), (e) => ({ ok: false, msg: e.message, notFound: e.notFound === true })), args);
      const badSigned = await tellIn({ host: H.host, name: 'park', signed: 'yes' }), badVia = await tellIn({ host: H.host, name: 'park', via: 'other' });
      const sent = seen.length - f0;
      const d = { badSigned, badVia, plain404: await tellIn({ host: H.host, name: 'nowhere' }), signed404: await tellIn({ host: H.host, name: 'nowhere', signed: true }) };
      check('called straight, the client refuses a `signed` that is not true or false and a kind of certificate it does not know, and sends nothing', d.badSigned.ok === false && /Say whether/.test(d.badSigned.msg) && d.badVia.ok === false && /not known/.test(d.badVia.msg) && sent === 0, [d, sent]);
      check('...a constellation the host does not hold carries the not-found flag, plain or signed, with the same sentence', d.plain404.ok === false && d.plain404.notFound === true && d.plain404.msg === NOHOLD && d.signed404.ok === false && d.signed404.notFound === true && d.signed404.msg === NOHOLD, d);
    }

    // ---- the stand-in host -------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    const fakeSeen = [];
    let FH = '';
    const entry = (name, over) => Object.assign({ name, members: 1, join: 'open', sealed: false, history: false, voice: false, video: false, ephemeral: false }, over || {});
    const list = (names, over) => Object.assign({ ok: true, host: FH, name: 'x', entries: names.map((n) => entry(n)), next: null }, over || {});
    const one = (over, e) => Object.assign({ ok: true, host: FH, name: 'x', entries: [e], next: null }, over || {});
    const many = (p, n) => Array.from({ length: n }, (x, i) => p + '-' + String(i).padStart(3, '0'));
    // `x` in the body stands for the name asked about; it is filled in by the server below
    const answers = {
      good:        () => ({ status: 200, body: list(['good-a', 'good-b'], { next: 'good-b' }) }),
      goodend:     () => ({ status: 200, body: list(['goodend-a']) }),
      goodnone:    () => ({ status: 200, body: list([]) }),
      goodfull:    () => ({ status: 200, body: list(many('goodfull', 50), { next: 'goodfull-049' }) }),
      goodrich:    () => ({ status: 200, body: one({}, entry('goodrich-a', { join: 'invite', sealed: true, history: true, voice: true, video: true, ephemeral: true, members: 7 })) }),
      otherhost:   () => ({ status: 200, body: list(['otherhost-a'], { host: 'someone-else.example' }) }),
      othername:   () => ({ status: 200, body: list(['othername-a'], { name: 'someone-else' }) }),
      notok:       () => ({ status: 200, body: list(['notok-a'], { ok: false }) }),
      noentries:   () => ({ status: 200, body: list([], { entries: 'a list' }) }),
      toomany:     () => ({ status: 200, body: list(many('toomany', 51)) }),
      extrakey:    () => ({ status: 200, body: one({}, entry('extrakey-a', { did: 'did:keo:x' })) }),
      archivedplain: () => ({ status: 200, body: one({}, entry('archivedplain-a', { archived: true })) }),
      missingkey:  () => { const e = entry('missingkey-a'); delete e.ephemeral; return { status: 200, body: one({}, e) }; },
      badname:     () => ({ status: 200, body: list(['badname--a']) }),
      selfname:    () => ({ status: 200, body: list(['selfname']) }),
      badjoin:     () => ({ status: 200, body: one({}, entry('badjoin-a', { join: 'whenever' })) }),
      histnoseal:  () => ({ status: 200, body: one({}, entry('histnoseal-a', { history: true })) }),
      videonovoice: () => ({ status: 200, body: one({}, entry('videonovoice-a', { video: true })) }),
      sealedtext:  () => ({ status: 200, body: one({}, entry('sealedtext-a', { sealed: 'yes' })) }),
      voicetext:   () => ({ status: 200, body: one({}, entry('voicetext-a', { voice: 1 })) }),
      fraction:    () => ({ status: 200, body: one({}, entry('fraction-a', { members: 1.5 })) }),
      negative:    () => ({ status: 200, body: one({}, entry('negative-a', { members: -1 })) }),
      enormous:    () => ({ status: 200, body: one({}, entry('enormous-a', { members: 1e12 })) }),
      textmembers: () => ({ status: 200, body: one({}, entry('textmembers-a', { members: '3' })) }),
      unordered:   () => ({ status: 200, body: list(['unordered-b', 'unordered-a']) }),
      repeated:    () => ({ status: 200, body: list(['repeated-a', 'repeated-a']) }),
      beforeplace: () => ({ status: 200, body: list(['beforeplace-a']) }),
      nextwrong:   () => ({ status: 200, body: list(['nextwrong-a'], { next: 'nextwrong-z' }) }),
      nextnoentry: () => ({ status: 200, body: list([], { next: 'nextnoentry-a' }) }),
      nextsame:    () => ({ status: 200, body: list([], { next: 'nextsame-a' }) }),
      nextnumber:  () => ({ status: 200, body: list(['nextnumber-a'], { next: 5 }) }),
      astext:      () => ({ status: 200, raw: 'this is not json' }),
      broken:      () => ({ status: 500, body: { ok: false, error: 'boom' } }),
      moved:       () => ({ status: 302, headers: { location: '/c/elsewhere/rooms' }, raw: '' }),
      toolarge:    () => ({ status: 200, raw: JSON.stringify(Object.assign(list(['toolarge-a']), { pad: 'x'.repeat(1100 * 1024) })) }),
    };
    const fake = http.createServer((req, res) => {
      fakeSeen.push({ method: req.method, url: req.url, cookie: req.headers.cookie });
      const u = new URL(req.url, 'http://x'), m = /^\/c\/([a-z0-9-]+)\/rooms$/.exec(u.pathname), a = m && req.method === 'GET' && answers[m[1]];
      if (!a) { res.writeHead(404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return res.end(JSON.stringify({ ok: false, error: 'Not found.' })); }
      const r = a();
      if (r.body && r.body.name === 'x') r.body.name = m[1];
      res.writeHead(r.status, Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, r.headers || {}));
      res.end(r.raw !== undefined ? r.raw : JSON.stringify(r.body));
    });
    await new Promise((res) => fake.listen(0, '127.0.0.1', res)); toClose.push({ close: () => new Promise((res) => fake.close(res)) });
    FH = 'localhost:' + fake.address().port;
    {
      const g = await keoCall(frame, 'cx.rooms', { address: FH + '/c/good' });
      check('a good answer from the stand-in is read like the real host\'s, with the place to go on from', g.ok && eq(g.r, { address: FH + '/c/good', signed: false, entries: [E('good-a'), E('good-b')].map((e) => Object.assign({}, e, { address: FH + '/c/' + e.name })), next: 'good-b' }), g);
      const ge = await keoCall(frame, 'cx.rooms', { address: FH + '/c/goodend' });
      check('...the last page has no place to go on from', ge.ok && ge.r.entries.length === 1 && ge.r.next === null, ge);
      const gn = await keoCall(frame, 'cx.rooms', { address: FH + '/c/goodnone' });
      check('...an empty page is fine', gn.ok && eq(gn.r.entries, []) && gn.r.next === null, gn);
      const gf = await keoCall(frame, 'cx.rooms', { address: FH + '/c/goodfull' });
      check('...a full page of fifty is fine', gf.ok && gf.r.entries.length === 50 && gf.r.next === 'goodfull-049', gf.ok ? gf.r.entries.length : gf);
      const gr = await keoCall(frame, 'cx.rooms', { address: FH + '/c/goodrich' });
      check('...a private room with its past shared, voice, video, a chat not kept and seven people is read as it is', gr.ok && eq(gr.r.entries, [{ address: FH + '/c/goodrich-a', name: 'goodrich-a', members: 7, join: 'invite', sealed: true, history: true, voice: true, video: true, ephemeral: true }]), gr);
      const names = [['otherhost', 'another host\'s name in the answer'], ['othername', 'another constellation\'s name in the answer'], ['notok', 'ok: false'], ['noentries', 'entries that are not a list'], ['toomany', 'fifty-one entries'],
        ['extrakey', 'an entry with an extra field (a DID)'], ['archivedplain', 'an entry marked `archived` in a plain list (only a signed list may carry it)'], ['missingkey', 'an entry missing a field'], ['badname', 'a name that could not be one'], ['selfname', 'a room with the parent\'s own name'], ['badjoin', 'a way to join that is not one'],
        ['histnoseal', 'the past shared without being private'], ['videonovoice', 'video without voice'], ['sealedtext', 'a "private" that is text, not true or false'], ['voicetext', 'a "voice" that is a number'],
        ['fraction', 'a fraction of a person'], ['negative', 'a negative number of people'], ['enormous', 'an enormous number of people'], ['textmembers', 'a number of people sent as text'],
        ['unordered', 'entries out of order'], ['repeated', 'an entry twice'], ['nextwrong', 'a next place that is not the last name'], ['nextnoentry', 'a next place with no entries'], ['nextnumber', 'a next place that is a number'],
        ['astext', 'text that is not JSON'], ['broken', 'an error status']];
      for (const [n, why] of names) {
        const rr = await keoCall(frame, 'cx.rooms', { address: FH + '/c/' + n });
        check('the stand-in\'s ' + why + ' is refused: "' + SENTENCE + '"', rr.ok === false && rr.e === SENTENCE, rr);
      }
      const bp = await keoCall(frame, 'cx.rooms', { address: FH + '/c/beforeplace', after: 'zzz-after' });
      check('an entry that is not after the place asked for is refused in the same words', bp.ok === false && bp.e === SENTENCE, bp);
      const ns = await keoCall(frame, 'cx.rooms', { address: FH + '/c/nextsame', after: 'nextsame-a' });
      check('an empty page whose next place is the place just asked for (a page that would be asked for again for ever) is refused in the same words', ns.ok === false && ns.e === SENTENCE, ns);
      const mv = await keoCall(frame, 'cx.rooms', { address: FH + '/c/moved' });
      check('a host that redirects is not followed: it is called unreachable, in words', mv.ok === false && /^Could not reach the host/.test(mv.e) && fakeSeen.filter((x) => x.url === '/c/elsewhere/rooms').length === 0, [mv, fakeSeen.slice(-2)]);
      const tl = await keoCall(frame, 'cx.rooms', { address: FH + '/c/toolarge' });
      check('an answer that is too large is refused in words', tl.ok === false && /too large/.test(tl.e), tl);
      const nf = await keoCall(frame, 'cx.rooms', { address: FH + '/c/unknown-name' });
      check('a 404 from the stand-in is said in the same words', nf.ok === false && nf.e === NOHOLD, nf);
      check('the stand-in was sent only GETs without cookies', fakeSeen.length > 0 && fakeSeen.every((x) => x.method === 'GET' && !x.cookie), fakeSeen.filter((x) => x.method !== 'GET' || x.cookie).slice(0, 3));
      // a signed read: sent only to a host whose key is pinned. This host has none to show, so nothing is sent and the person is asked nothing more than the shell's question.
      const f0 = fakeSeen.length; const s1 = await signCount();
      const sgp = keoCall(frame, 'cx.rooms', { address: FH + '/c/good', mine: true });
      const sq = await ask(true);      // no certificate for this host is held, so the shell asks first; the person says yes, and the host's key is then what stops it
      const sg = await sgp;
      check('a signed read of a host that cannot show its key is refused after the question, in words, and the stand-in is sent no POST', sq.title === 'Look at the rooms of ' + FH + '/c/good?' && sg.ok === false && !/not confirmed/.test(sg.e) && !fakeSeen.slice(f0).some((x) => x.method === 'POST'), [sq.title, sg, fakeSeen.slice(f0)]);
      note('the signed read of the stand-in: refusal = ' + (sg.e || '').slice(0, 160) + ', passkey assertions = ' + ((await signCount()) - s1));
    }

    // ---- the world is handed nothing but the answer -------------------------------------------------------------------------------------------
    phase = 'H';
    {
      const ops = await frame.evaluate(() => Promise.all(['cx.rooms.raw', 'cx.roomsAll'].map((o) => window.keo.call(o, {}, 5000).then(() => 'answered', (e) => e.message))));
      check('no op the table does not have answers (nothing named like a raw read of rooms)', ops.every((m) => /unknown op/.test(m)), ops);
      await page.evaluate(() => window.keoIdentity.signOut());
      const n1 = seen.length;
      const rr = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/park' });
      check('after signing out the op is refused again, and the host is asked nothing', rr.ok === false && /Sign in/.test(rr.e) && seen.length === n1, [rr, seen.length - n1]);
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
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
