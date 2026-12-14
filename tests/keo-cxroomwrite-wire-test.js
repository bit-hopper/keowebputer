// Making a ROOM and changing its settings and look IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a
// loopback port by this test (the host's own code, from the sibling repository): the bridge ops cx.makeroom and cx.roomset (shell/shell.js), their questions,
// shell/keo-cxwrite.js makeRoom and roomSet, keo-hostclient.js sendEvent (which now sends a `room-set`). The page makes its own identity. Other people (Node, real
// identity logs, tests/cxlog-fixtures.js) make a constellation in which the page is only a member, and a second reader (Node, keo-cxlog.js) reads every log the page took
// part in, so each act is read back by a SECOND implementation and judged by the host's own rules for rooms (the parent link).
//
// What it shows: the two ops are in the package, loaded by the page; nobody signed in is refused; a person with no name on any host is refused before the question (the gate
// of making a constellation); requests that cannot be made are refused in words with NO question and nothing sent; a room of a constellation that is not private is made
// with ONE event, after the shell's own question, which names the room, its parent, who may join, the settings and the passkey (a "no" sends nothing); the host holds a room
// that names its parent; settings and look in the clear in a room that is not private (the host holds the words, and the question says so); a room of a private parent is
// private too, made with its first key in the same act, and its look is SEALED (the host's entry holds no words; Node opens it with the key the page holds, with the
// room and the person as author) and the room's mechanics in the clear; refusals that need the log are said before the question (a person who is only a member of the
// parent, a room of a room, a parent the host does not hold, a name taken, a room that is not a room); the passkey count per act; the only requests the page makes to the
// host are GETs and POSTs of events; the answers the world gets name no key, no id and no DID; every log read to the end by a second reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxroomwrite-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator, a real network or TLS, anything DRAWN (no screen calls these ops yet), a host that refuses an event the shell sent (the shell refuses
// first; keo-server's own tests cover the host's refusals), the room being used (voice, video and the chat's rules are the later presence slice).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxroomwrite-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), CR = sh('keo-cxroom.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// the same data whatever the order of the keys (an answer gets its address added last)
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((n) => [n, v[n]])) : v));
const same = (a, b) => canon(a) === canon(b);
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

  // ---- the package -----------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxwrite.js', 'keo-hostclient.js', 'keo-cxroom.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxroom.js before the writer and the writer before shell.js', at('keo-cxroom.js') > 0 && at('keo-cxroom.js') < at('keo-cxwrite.js') && at('keo-cxwrite.js') < at('shell.js'), [at('keo-cxroom.js'), at('keo-cxwrite.js'), at('shell.js')]);

  // ---- the browser -------------------------------------------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'rw-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxWrite.makeRoom === 'function' && typeof window.keoCxWrite.roomSet === 'function' && typeof window.keoCxRoom === 'object') && errors.filter((e) => !world(e)).length === 0, errors);

    const ask = async (yes) => {
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const noWait = 10500;

    // nobody is signed in
    const out0 = {};
    for (const [op, args] of [['cx.makeroom', { parent: 'example.com/c/garden', name: 'chat', join: 'open' }], ['cx.roomset', { address: 'example.com/c/chat' }]]) out0[op] = await keoCall(frame, op, args);
    check('with nobody signed in both ops are refused with "Sign in", and no question is put', Object.values(out0).every((o) => o.ok === false && /Sign in/.test(o.e)) && !(await questionUp()), out0);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Roomer' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- a real host, and other people ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'rw-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['E', 'inception']]) people[n] = await F.makePerson(k);
    const { E } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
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
    const summary = async (name) => { const r = await fetch(origin + '/c/' + name); return r.ok ? r.json() : null; };
    const nodeGet = async (u) => { const r = await fetch(u); return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) }; };
    const readNode = async (name) => { const r = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!r.ok) throw new Error('Node could not read ' + name + ': ' + r.error); return r.reader; };
    const entryBody = async (name, seq) => { const j = await (await fetch(origin + '/c/' + name + '/log?after=' + (seq - 1) + '&limit=1')).json(); return j.entries[0].msg.hello.body; };
    const keyOf = async (space, n) => {
      const o = await inPage(page, async (a) => Array.from(await window.keoEpochKeys.get(a[0], a[1]), (x) => x.toString(16).padStart(2, '0')).join(''), [space, n]);
      return o.ok ? Buffer.from(o.r, 'hex') : null;
    };
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const posts = () => hostReqs().filter((x) => /^POST /.test(x));
    const answers = [];

    // ---- a name on some host is needed, as for making a constellation ------------------------------------------------------------------------
    phase = 'D';
    const gate = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open' });
    check('(gate) with no name on any host a good request is refused in the gate\'s words, with no question, nothing sent and no passkey asked', gate.ok === false && /You need a name on a host first/.test(gate.e) && !(await questionUp()) && hostReqs().length === 0, gate);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall });
    toClose.push(registrar);

    // ---- requests that are no good are refused in words, with no question -----------------------------------------------------------------------
    const bad = [
      ['cx.makeroom', { parent: 'not an address', name: 'chat', join: 'open' }, /address|name/i],
      ['cx.makeroom', { parent: H.host + '/c/garden', name: 'a', join: 'open' }, /3 to 32/],
      ['cx.makeroom', { parent: H.host + '/c/garden', name: 'admin', join: 'open' }, /kept for the host/],
      ['cx.makeroom', { parent: H.host + '/c/garden', name: 'chat' }, /whether anyone in the group may join/],
      ['cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open', video: true }, /video room carries voice/],
      ['cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open', voice: 'yes' }, /each yes or no/],
      ['cx.makeroom', {}, /./],
      ['cx.roomset', { address: 'nope' }, /address|name/i],
      ['cx.roomset', { address: H.host + '/c/chat', look: { title: 'a\nb' } }, /one line/],
      ['cx.roomset', { address: H.host + '/c/chat', look: { title: 'x'.repeat(81) } }, /at most 80/]
    ];
    const badOut = [];
    for (const [op, a, re] of bad) { const r = await keoCall(frame, op, a); badOut.push(r.ok === false && re.test(r.e) ? 'ok' : [op, r]); }
    check('ten requests that cannot be made are each refused with a sentence', badOut.every((x) => x === 'ok'), badOut);
    check('...no question was put and the host was sent nothing', !(await questionUp()) && hostReqs().filter((x) => /^POST /.test(x)).length === 0, hostReqs());

    // ---- a constellation that is not private, and a room of it ------------------------------------------------------------------------------------
    phase = 'E';
    let p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes the constellation garden', r.ok && r.r.address === H.host + '/c/garden', r);
    r = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open', history: true });
    check('a past to share in a room that is not private is refused in words once the parent is read, with no question and nothing sent', r.ok === false && /Only a private room/.test(r.e) && !(await questionUp()) && (await summary('chat')) === null, r);
    await sleep(500);
    let before = await signCount();
    const postsBefore = posts().length;
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/Garden', name: 'Chat', join: 'open', voice: true, video: true });
    let q = await ask(false); r = await p1;
    check('the question names the room and its parent as the shell read them, the host, the owner, who may join, voice and video, that it is not private, the passkey, and no DID',
      q.title === 'Make the room ' + H.host + '/c/chat in ' + H.host + '/c/garden?' && q.yes === 'Make' && /owner/.test(q.text) && /Anyone in garden who has its address may join/.test(q.text) && /voice and video/.test(q.text) && /not private/.test(q.text) && /Only people who are in garden/.test(q.text) && /at most once/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" refuses the call in words, the host holds no room, nothing was posted and the authenticator was asked for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('chat')) === null && posts().length === postsBefore && (await signCount()) === before, [r, posts().length - postsBefore]);
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open', voice: true, video: true }); await ask(true); r = await p1;
    answers.push(r);
    const prompts1 = (await signCount()) - before;
    check('a "yes" makes it: the answer names the room and its parent, says it is not private and has no key, and carries no id', r.ok && eq(r.r, { address: H.host + '/c/chat', parent: H.host + '/c/garden', sealed: false, keyed: false, problem: null }), r);
    let s = await summary('chat');
    check('the host holds it: one entry, one member, open, and it names its parent and its settings', !!s && s.seq === 1 && s.members === 1 && eq(s.policy, { join: 'open' }) && s.parent === 'garden' && eq(s.room, { voice: true, video: true }), s);
    check('exactly one event was posted for it, to the events route of the room', eq(posts().slice(postsBefore).map((x) => x.replace(origin, '')), ['POST /c/chat/events']), posts().slice(postsBefore));
    note('passkey assertions asked for making the room (the host\'s certificate was already held): ' + prompts1);
    check('the authenticator was not asked again for it', prompts1 === 0, prompts1);
    let nr = await readNode('chat');
    check('a second reader (Node) reads the room: the page\'s identity is its owner, its parent is garden, voice and video are on, nothing is disputed', nr.info().members[DID] && nr.info().members[DID].role === 'owner' && nr.info().parent === 'garden' && eq(nr.info().room, { voice: true, video: true }) && nr.info().disputed.length === 0, nr.info());

    // ---- the settings and the look in the clear ----------------------------------------------------------------------------------------------------
    phase = 'F';
    await sleep(500);
    before = await signCount();
    const cleanLook = { title: 'Chat', activity: 'Jamming', pinned: true };
    p1 = keoCall(frame, 'cx.roomset', { address: H.host + '/c/chat', voice: true, ephemeral: true, join: 'invite', look: cleanLook });
    q = await ask(true); r = await p1;
    answers.push(r);
    check('the question says what the room will be: voice on and video off, its chat not kept, who may join, the title and the line, and that the look is NOT sealed',
      q.title === 'Change the room ' + H.host + '/c/chat?' && q.yes === 'Change it' && /voice on, video off/.test(q.text) && /chat not kept/.test(q.text) && /only people you add may join/.test(q.text) && /"Chat"/.test(q.text) && /"Jamming"/.test(q.text) && /pinned/.test(q.text) && /NOT sealed/.test(q.text) && !/did:keo/.test(q.text), q);
    check('the answer is the address, the id and the entry\'s number', r.ok && r.r.address === H.host + '/c/chat' && typeof r.r.id === 'string' && r.r.seq === 2 && Object.keys(r.r).sort().join() === 'address,id,seq', r);
    check('the authenticator was not asked for it', (await signCount()) === before);
    nr = await readNode('chat');
    check('Node reads the log: the settings that are on, the place of the look, the way to join changed, nothing disputed', eq(nr.info().room, { voice: true, ephemeral: true, look: 2 }) && nr.info().policy.join === 'invite' && nr.info().disputed.length === 0, nr.info());
    const body2 = await entryBody('chat', 2);
    check('the host holds the look in the clear, as the person gave it', eq(body2, { voice: true, ephemeral: true, join: 'invite', title: 'Chat', activity: 'Jamming', pinned: true }), body2);
    const getsBeforeRead = hostReqs().length, signsBeforeRead = await signCount();
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/chat' });
    answers.push(r);
    check('cx.room gives the room as the log holds it: the parent, who may join, the settings, the look in the clear, and says the look is open', r.ok && same(r.r, { address: H.host + '/c/chat', parent: 'garden', join: 'invite', sealed: false, voice: true, video: false, ephemeral: true, look: cleanLook, lookState: 'open', manage: true }), r);
    check('...reading asked no question and no passkey and sent only GETs to the host', !(await questionUp()) && (await signCount()) === signsBeforeRead && hostReqs().slice(getsBeforeRead).every((x) => /^GET /.test(x)) && hostReqs().length > getsBeforeRead, hostReqs().slice(getsBeforeRead));
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.roomset', { address: H.host + '/c/chat' }); q = await ask(true); r = await p1;
    check('a call that says nothing clears the look and turns the settings off, and the question says so', r.ok && /no title, no line about what is going on/.test(q.text) && /voice and video off/.test(q.text) && eq(await entryBody('chat', 3), {}), [r, q.text]);
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/chat' });
    check('cx.room then gives the room with its look cleared (the read made after a change is fresh, not the one made before it)', r.ok && r.r.lookState === 'open' && eq(r.r.look, {}) && r.r.voice === false && r.r.ephemeral === false && r.r.join === 'invite', r);
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/garden' });
    check('cx.room of a constellation that is not a room is refused in words', r.ok === false && /is not a room/.test(r.e), r);
    r = await keoCall(frame, 'cx.roomset', { address: H.host + '/c/garden' });
    check('a constellation that is not a room is refused in words after the log was read, with no question', r.ok === false && /is not a room/.test(r.e) && !(await questionUp()), r);

    // ---- a room cannot hold rooms; and the person has to be an owner or an admin of the parent -------------------------------------------------------
    phase = 'G';
    r = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/chat', name: 'inner', join: 'open' });
    check('a room of a room is refused in words, with no question and nothing sent', r.ok === false && /cannot hold rooms/.test(r.e) && !(await questionUp()) && (await summary('inner')) === null, r);
    r = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/nowhere', name: 'inner', join: 'open' });
    check('a parent the host does not hold is refused in words', r.ok === false && /has no constellation named nowhere/.test(r.e) && !(await questionUp()), r);
    r = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open' });
    check('a name the host already has is refused in words, before the question', r.ok === false && /already has a constellation named chat/.test(r.e) && !(await questionUp()), r);
    await post('elm', E, 'genesis', { name: 'elm', host: H.host, policy: { join: 'open' } });
    await post('elm', E, 'member-add', { did: DID, role: 'member' });
    r = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/elm', name: 'elm-chat', join: 'open' });
    check('a person who is only a member of the parent is told so, with no question and nothing posted', r.ok === false && /Only an owner or an admin of/.test(r.e) && !(await questionUp()) && (await summary('elm-chat')) === null, r);
    await post('elm-room', E, 'genesis', { name: 'elm-room', host: H.host, policy: { join: 'open' }, parent: 'elm' });
    await post('elm-room', E, 'member-add', { did: DID, role: 'member' });
    r = await keoCall(frame, 'cx.roomset', { address: H.host + '/c/elm-room', voice: true });
    check('a member of a room that is not its owner or an admin may not change it: said with no question', r.ok === false && /Only an owner or an admin may change the room/.test(r.e) && !(await questionUp()), r);

    // ---- a room of a private constellation: private too, with its first key, and a SEALED look -------------------------------------------------------
    phase = 'H';
    await sleep(500);
    p1 = keoCall(frame, 'cx.create', { name: 'vault', host: H.host, join: 'invite', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private constellation vault', r.ok && r.r.keyed === true, r);
    r = await keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/vault', name: 'open-room', join: 'open', sealed: false });
    check('a room of a private constellation that says it is not private is refused in words, with no question', r.ok === false && /A room of a private constellation is private too/.test(r.e) && !(await questionUp()) && (await summary('open-room')) === null, r);
    await sleep(noWait);
    before = await signCount();
    const postsH = posts().length;
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/vault', name: 'vault-chat', join: 'invite', ephemeral: true, history: true });
    q = await ask(true); r = await p1;
    answers.push(r);
    check('the question says the room is private, sealed with a key only its members hold, that the first key is made now and that people who join later can read the past; and that its chat is not kept', /It is private/.test(q.text) && /only its members hold/.test(q.text) && /can read what was posted before/.test(q.text) && /chat is not kept/.test(q.text), q.text);
    check('the answer says the room is private and keyed, with its parent', r.ok && eq(r.r, { address: H.host + '/c/vault-chat', parent: H.host + '/c/vault', sealed: true, keyed: true, problem: null }), r);
    s = await summary('vault-chat'); cxOf['vault-chat'] = s && s.cx;
    check('the host holds two entries for the room (the genesis and the first key), private, with its parent and settings', !!s && s.seq === 2 && eq(s.policy, { join: 'invite', sealed: true, history: true }) && s.parent === 'vault' && eq(s.room, { ephemeral: true }), s);
    check('two events were posted for it, both to the room', eq(posts().slice(postsH).map((x) => x.replace(origin, '')), ['POST /c/vault-chat/events', 'POST /c/vault-chat/events']), posts().slice(postsH));
    check('the authenticator was not asked again for it', (await signCount()) === before);
    const rk = await keyOf(cxOf['vault-chat'], 1);
    check('the page holds the room\'s first key (32 bytes), and no key for the parent\'s constellation was used for the room', !!rk && rk.length === 32 && !!(await keyOf((await summary('vault')).cx, 1)) && !Buffer.from(rk).equals(Buffer.from(await keyOf((await summary('vault')).cx, 1))));
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.roomset', { address: H.host + '/c/vault-chat', ephemeral: true, voice: true, look: { title: 'Hush hush', activity: 'Quiet', pinned: true } });
    q = await ask(true); r = await p1;
    answers.push(r);
    check('the question gives the words the person is about to seal and says they are sealed with the room\'s key so the host does not see them', /"Hush hush"/.test(q.text) && /sealed with the room's key/.test(q.text) && !/NOT sealed/.test(q.text), q.text);
    check('the answer is the address, the id and the number (three)', r.ok && r.r.seq === 3 && Object.keys(r.r).sort().join() === 'address,id,seq', r);
    const body3 = await entryBody('vault-chat', 3);
    check('the host holds the mechanics in the clear and the look only as a sealed body: no word of it is there', eq(Object.keys(body3).sort(), ['ephemeral', 'sealed', 'voice']) && !/Hush|Quiet|pinned|title|activity/.test(JSON.stringify(body3)), body3);
    const opened = JSON.parse(new TextDecoder().decode(await ep.openBody(body3.sealed, rk, { space: cxOf['vault-chat'], epoch: 1, author: DID })));
    check('Node opens the sealed look with the room\'s key, the room and the person as author: the words the person gave, a room look the rules accept', eq(opened, { v: 1, kind: 'room-look', title: 'Hush hush', activity: 'Quiet', pinned: true }) && CR.openedLookError(opened) === null, opened);
    nr = await readNode('vault-chat');
    check('Node reads the private room: three entries, the settings that are on, the place of the look, no key change due, nothing disputed', nr.seq === 3 && eq(nr.info().room, { voice: true, ephemeral: true, look: 3 }) && nr.plan().due === false && nr.info().disputed.length === 0, nr.info());
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/vault-chat' });
    answers.push(r);
    check('cx.room opens the sealed look with the key this page holds and gives the words the person set, with the settings in the clear', r.ok && same(r.r, { address: H.host + '/c/vault-chat', parent: 'vault', join: 'invite', sealed: true, voice: true, video: false, ephemeral: true, look: { title: 'Hush hush', activity: 'Quiet', pinned: true }, lookState: 'open', manage: true }), r);
    // a key the device does not hold: said before the question
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), cxOf['vault-chat']);
    await inPage(page, () => window.keoCxFeed.forget());
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/vault-chat' });
    check('with the room\'s key forgotten cx.room says the look waits for a key, in words that point at Approve, still gives the settings and no look, and asks nothing', r.ok && r.r.lookState === 'wait' && r.r.look === null && /Approve/.test(r.r.why) && r.r.ephemeral === true && !(await questionUp()), r);
    r = await keoCall(frame, 'cx.roomset', { address: H.host + '/c/vault-chat', look: { title: 'Again' } });
    check('with the room\'s key forgotten on this device a look is refused in words, with no question and nothing posted', r.ok === false && /does not hold the room's current key/.test(r.e) && !(await questionUp()) && (await summary('vault-chat')).seq === 3, r);

    // ---- what the page did to the host, and what the world was told ----------------------------------------------------------------------------
    phase = 'K';
    const own = hostReqs();
    check('the page made only GETs and POSTs of events to the host (no other kind of request, no other route)', own.length > 0 && own.every((x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x)), own.filter((x) => !(/^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x))));
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed hold addresses, flags, ids of entries and sentences: no DID, no constellation id, no key', answers.length >= 6 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => c && txt.indexOf(c) >= 0) && !/"(cx|key|copies|did)"/.test(txt), txt.slice(0, 300));
    const bad2 = [];
    for (const n of ['garden', 'chat', 'vault', 'vault-chat', 'elm', 'elm-room']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every log the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
