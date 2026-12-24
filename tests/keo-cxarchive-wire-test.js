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
// ARCHIVING a room and restoring it IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a loopback port by this
// test (the host's own code, from the sibling repository): the bridge op cx.archive (shell/shell.js), its question, shell/keo-cxwrite.js archive, the `room-archive` event
// (keo-server lib/clog.js, keo-cxstate.js), the room's flag in cx.room and the archived entry of a signed cx.rooms. The page makes its own identity and a room; another
// person (Node, real identity logs, tests/cxlog-fixtures.js) is a member of it and makes a room of her own in which the page is only a member; a second reader (Node,
// keo-cxlog.js) reads every log to the end.
//
// What it shows: nobody signed in is refused; requests that cannot be made are refused in words with NO question and nothing sent; the shell's question for an archive
// and for a restore (a "no" sends nothing); an archive is ONE event, the host's summary then says archived and the plain list of rooms leaves it out; the person's own
// signed list carries it with `archived: true` and nobody else's does; cx.room says archived; a post, a join and a change of settings are refused in the shell's words
// before any question and, sent by another person straight to the host, in the host's; a restore brings it all back; a person who is only a member of a room cannot
// archive it (said before the question); the passkey count; only GETs and POSTs of events leave the page; the answers hold no DID, id or key.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxarchive-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator, a headed run, TLS, a running call being ended by an archive (a ticket is refused; a call already going is not stopped), anything DRAWN
// (tests/keo-lounge-archive-ui-test.js draws it).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxarchive-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ar-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxWrite.archive === 'function' && typeof window.keoCxRoom === 'object') && errors.filter((e) => !world(e)).length === 0, errors);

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
    const out0 = await keoCall(frame, 'cx.archive', { address: 'example.com/c/chat', archived: true });
    check('with nobody signed in cx.archive is refused with "Sign in", and no question is put', out0.ok === false && /Sign in/.test(out0.e) && !(await questionUp()), out0);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Roomer' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- a real host, and other people ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'ar-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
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
    // ---- a constellation, a room of it, and another person --------------------------------------------------------------------------------------
    phase = 'E';
    const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
    const card = (t) => ({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(t)] } });
    let p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes the constellation garden', r.ok && r.r.address === H.host + '/c/garden', r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/garden', name: 'chat', join: 'open', voice: true }); await ask(true); r = await p1;
    check('(setup) the page makes the room chat, with voice', r.ok && r.r.address === H.host + '/c/chat', r);
    cxOf.garden = (await summary('garden')).cx; cxOf.chat = (await summary('chat')).cx;
    await post('garden', E, 'member-join', {});
    await post('chat', E, 'member-join', {});
    // E's own constellation and room, in which the page is only a member (put there by E, so no question is asked)
    await post('elm', E, 'genesis', { name: 'elm', host: H.host, policy: { join: 'open' } });
    await post('elm-room', E, 'genesis', { name: 'elm-room', host: H.host, policy: { join: 'open' }, parent: 'elm' });
    await post('elm', E, 'member-add', { did: DID, role: 'member' });
    await post('elm-room', E, 'member-add', { did: DID, role: 'member' });
    const sumBefore = await summary('chat');
    check('(setup) the room has no `archived` in the host\'s summary', sumBefore && sumBefore.archived === undefined && sumBefore.parent === 'garden', sumBefore);

    // ---- requests that cannot be made: said in words, no question, nothing sent --------------------------------------------------------------------
    phase = 'F';
    const bad = [
      [{ address: 'nope', archived: true }, /address|name/i],
      [{ address: H.host + '/c/chat' }, /archive the room or to restore/],
      [{ address: H.host + '/c/chat', archived: 'yes' }, /archive the room or to restore/],
      [{ address: H.host + '/c/garden', archived: true }, /is not a room/],
      [{ address: H.host + '/c/nowhere', archived: true }, /nowhere/],
      [{ address: H.host + '/c/chat', archived: false }, /not archived/],
      [{ address: H.host + '/c/elm-room', archived: true }, /Only an owner or an admin may archive or restore the room/]
    ];
    const postsF = posts().length, badOut = [];
    for (const [a, re] of bad) { const x = await keoCall(frame, 'cx.archive', a); badOut.push(x.ok === false && re.test(x.e) ? 'ok' : [a, x]); }
    check('seven requests that cannot be made are each refused with a sentence (a member of another room among them)', badOut.every((x) => x === 'ok'), badOut);
    check('...no question was put and nothing was posted', !(await questionUp()) && posts().length === postsF, posts().slice(postsF));

    // ---- archiving ---------------------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    await sleep(500);
    let before = await signCount();
    const postsG = posts().length;
    p1 = keoCall(frame, 'cx.archive', { address: H.host + '/c/Chat', archived: true });
    let q = await ask(false); r = await p1;
    check('the question names the room as the shell read it, says it leaves the list and becomes read-only, that nothing is deleted and can be restored, that it is written in the log, the passkey, and no DID',
      q.title === 'Archive the room ' + H.host + '/c/chat?' && q.yes === 'Archive it' && /read-only/.test(q.text) && /Nothing is deleted/.test(q.text) && /restore/.test(q.text) && /own log/.test(q.text) && /passkey/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" refuses the call in words, nothing was posted and the room is not archived', r.ok === false && /^Not archived: it was not confirmed\.$/.test(r.e) && posts().length === postsG && (await summary('chat')).archived === undefined, r);
    await sleep(noWait);
    const primed = await keoCall(frame, 'cx.room', { address: H.host + '/c/chat' });      // the shell holds this read for a few seconds: the act must let it go
    p1 = keoCall(frame, 'cx.archive', { address: H.host + '/c/chat', archived: true }); await ask(true); r = await p1;
    answers.push(r);
    const justAfter = await keoCall(frame, 'cx.room', { address: H.host + '/c/chat' });
    check('a read made before the archive does not hide it: cx.room right afterwards already says archived', primed.ok && !('archived' in primed.r) && justAfter.ok && justAfter.r.archived === true, [primed, justAfter]);
    const promptsG = (await signCount()) - before;
    check('a "yes" archives it: the answer is the address, true, the id and the number of the entry', r.ok && r.r.address === H.host + '/c/chat' && r.r.archived === true && typeof r.r.id === 'string' && Object.keys(r.r).sort().join() === 'address,archived,id,seq', r);
    note('passkey assertions asked for the archive (the host\'s certificate was already held): ' + promptsG);
    check('the authenticator was not asked for it', promptsG === 0, promptsG);
    check('exactly one event was posted for it, to the events route of the room', eq(posts().slice(postsG).map((x) => x.replace(origin, '')), ['POST /c/chat/events']), posts().slice(postsG));
    let s = await summary('chat');
    check('the host\'s summary says archived: true, at the number the answer gave', s.archived === true && s.seq === r.r.seq, s);
    check('the body of that entry is exactly { archived: true }', eq(await entryBody('chat', r.r.seq), { archived: true }));
    let nr = await readNode('chat');
    check('a second reader (Node) reads it as archived, with nothing disputed', nr.info().archived === true && nr.info().disputed.length === 0, nr.info());
    const plain = await (await fetch(origin + '/c/garden/rooms')).json();
    check('the host\'s plain list of the rooms of garden no longer holds it', plain.ok && plain.entries.every((e) => e.name !== 'chat'), plain);
    r = await keoCall(frame, 'cx.rooms', { address: H.host + '/c/garden' });
    check('cx.rooms with no `mine` gives no word of it either', r.ok && r.r.entries.every((e) => e.name !== 'chat') && !/archived/.test(JSON.stringify(r.r)), r);
    const pr = keoCall(frame, 'cx.rooms', { address: H.host + '/c/garden', mine: true });
    await sleep(1500);
    if (await questionUp()) { note('the signed list asked the shell\'s question first'); await ask(true); }
    r = await pr; answers.push(r);
    const mine = r.ok && r.r.entries.filter((e) => e.name === 'chat')[0];
    check('cx.rooms with `mine` gives the person their archived room, flagged archived: true, with the same other fields as ever', !!mine && mine.archived === true && Object.keys(mine).sort().join() === 'address,archived,ephemeral,history,join,members,name,sealed,video,voice', r);
    await inPage(page, () => window.keoCxFeed.forget());
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/chat' });
    answers.push(r);
    check('cx.room says archived: true and that the person manages it', r.ok && r.r.archived === true && r.r.manage === true, r);
    const q0 = posts().length;
    r = await keoCall(frame, 'cx.post', { address: H.host + '/c/chat', card: card('hello') });
    check('a post from the page is refused in the shell\'s words, with no question and nothing sent', r.ok === false && /archived/.test(r.e) && !(await questionUp()) && posts().length === q0, r);
    r = await keoCall(frame, 'cx.roomset', { address: H.host + '/c/chat', voice: true });
    check('a change of the room\'s settings is refused in words, with no question and nothing sent', r.ok === false && /archived/.test(r.e) && !(await questionUp()) && posts().length === q0, r);
    r = await keoCall(frame, 'cx.archive', { address: H.host + '/c/chat', archived: true });
    check('archiving it again is refused in words, with no question', r.ok === false && /already archived/.test(r.e) && !(await questionUp()), r);
    // another person tries to post straight to the host: the host's own words
    let refused = null;
    try { await post('chat', E, 'post', { kind: 'text', text: 'anyone there?' }); } catch (e) { refused = e.message; }
    check('a post sent to the host by another member is refused in the host\'s words', !!refused && /archived/.test(refused), refused);
    nr = await readNode('chat');
    check('...and is not in the log: the log is as it was', nr.info().seq === s.seq && nr.info().disputed.length === 0, nr.info());

    // ---- restoring -----------------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    await sleep(noWait);
    before = await signCount();
    const postsH = posts().length;
    p1 = keoCall(frame, 'cx.archive', { address: H.host + '/c/chat', archived: false }); q = await ask(true); r = await p1;
    answers.push(r);
    check('the question for a restore says it comes back on the list and people can post, join and call again', q.title === 'Restore the room ' + H.host + '/c/chat?' && q.yes === 'Restore it' && /comes back on the list/.test(q.text) && /post, join and call/.test(q.text), q);
    check('a "yes" restores it: the answer says archived false', r.ok && r.r.archived === false && Object.keys(r.r).sort().join() === 'address,archived,id,seq', r);
    check('the authenticator was not asked for it', (await signCount()) === before);
    check('exactly one event was posted for it', eq(posts().slice(postsH).map((x) => x.replace(origin, '')), ['POST /c/chat/events']));
    s = await summary('chat');
    check('the host\'s summary no longer says archived, and the body of the entry is { archived: false }', s.archived === undefined && eq(await entryBody('chat', r.r.seq), { archived: false }), s);
    const plain2 = await (await fetch(origin + '/c/garden/rooms')).json();
    check('the plain list holds the room again', plain2.entries.some((e) => e.name === 'chat'), plain2);
    r = await keoCall(frame, 'cx.room', { address: H.host + '/c/chat' });
    check('cx.room has no `archived` any more, with no help (a read made while it was archived does not hide the restore)', r.ok && !('archived' in r.r), r);
    let ok2 = null;
    try { ok2 = await post('chat', E, 'post', { kind: 'text', text: 'back again' }); } catch (e) { ok2 = e.message; }
    check('another member can post again', typeof ok2 === 'string' && !/archived/.test(ok2) && /^[A-Za-z0-9_-]{43}$/.test(ok2), ok2);
    nr = await readNode('chat');
    check('Node reads the whole log: not archived, nothing disputed', nr.info().archived === undefined && nr.info().disputed.length === 0, nr.info());

    // ---- what the page did to the host, and what the world was told ------------------------------------------------------------------------------
    phase = 'K';
    const own = hostReqs();
    check('the page made only GETs and POSTs of events or of the list of rooms to the host', own.length > 0 && own.every((x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/(events|rooms(\?limit=\d+)?)$/.test(x)), own.filter((x) => !(/^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/(events|rooms(\?limit=\d+)?)$/.test(x))));
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed hold addresses, flags, ids of entries and sentences: no DID, no constellation id, no key', answers.length >= 4 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(key|keys|copies)"/.test(txt), txt.slice(0, 300));
    const bad2 = [];
    for (const n of ['garden', 'chat', 'elm', 'elm-room']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every log the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
