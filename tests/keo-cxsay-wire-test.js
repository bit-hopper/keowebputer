// A LINE OF CHAT (cx.say) AND A ROOM'S CHAT READ FLAT (cx.chat) IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a
// loopback port by this test (the host's own code, from the sibling repository): shell/shell.js (the ops, the question put ONCE for a room and a sign-in, `sayGranted`),
// shell/keo-cxwrite.js `speak` (the words made into a plain card, the limits, the rate), shell/keo-cxfeed.js `chatPage` and keoCxFeed.chat (every readable post of a room, replies too,
// oldest first, in pages). The page makes its own identity, a plain constellation with clusters, and a private constellation with a private cluster; another person (Node, real
// identity logs, the hand-written signing of tests/cxlog-fixtures.js) makes a second constellation and posts lines of its own.
//
// What it shows: the files are in the package; nobody signed in is refused; what cannot be sent (an address that is a webID, words that are not text, only spaces, 2,001 characters,
// 41 lines, a reply that names no message, a constellation the host does not hold, a cluster the person is not in, one that keeps no chat, an archived one) is refused in words with NO
// question and NO POST; the first line in a cluster puts the shell's question (its words checked: public means NOT sealed, how the line begins, the limit, "until you sign out"), a "no" sends
// nothing and asks the authenticator nothing and an ask straight after is refused in the shell's words; a "yes" sends ONE POST and the host holds a card in the clear (Node's own checker
// accepts it) with the words the page was given and no title; the next lines in that cluster go straight through (no question, one POST each); a reply names its message; another cluster
// asks again; a private cluster's question says the line is sealed, and the host's log holds not one word of it; cx.chat gives the newest fifty readable posts oldest first with a place to go
// on from, pages back to the first one, limits and a bad place said in words, the viewer's own lines marked, a stranger's cluster readable with member false, and no key or constellation id in
// the answer; thirty lines a minute are taken and the thirty-first is refused in words with no question and no POST; a fresh sign-in asks again; the only requests the page makes to the
// host are GETs and POSTs of events; every log reads to the end by a second reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxsay-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. A declined question is not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, anything DRAWN (tests/keo-room-ui-test.js draws it), a cluster of more than
// a few people, a day's limit of 1,000 lines (the number is read from the code, not run), a clock moved forward.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxsay-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const textOfCard = (c) => { let t = ''; (function w(n) { if (!n) return; if (typeof n.text === 'string') t += n.text; (n.content || []).forEach(w); })(c && c.doc); return t; };

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['keo-cxfeed.js', 'keo-cxwrite.js', 'keo-hostclient.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxs-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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

    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const readQuestion = () => page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent, no: document.querySelector('#keo-confirm button[data-ans="no"]').textContent }));
    const answer = (yes) => page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    const ask = async (yes) => { await waitQuestion(); const q = await readQuestion(); await answer(yes); return q; };
    // A question that may not come: a missing question is then a named failure of the check that wanted it, not a crash at a wait.
    const askIf = async (p, yes) => { const got = await Promise.race([waitQuestion().then(() => true, () => false), p.then(() => false, () => false)]); if (!got) return null; const q = await readQuestion(); await answer(yes); return q; };
    const noWait = 10500;

    // nobody is signed in
    let r = await keoCall(frame, 'cx.say', { address: 'example.com/c/garden', text: 'hello' });
    check('with nobody signed in cx.say is refused with "Sign in", and no question is put', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()), r);
    r = await keoCall(frame, 'cx.chat', { address: 'example.com/c/garden' });
    check('with nobody signed in cx.chat is refused with "Sign in" too', r.ok === false && /Sign in/.test(r.e), r);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Speaker' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- a real host, and another person ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxs-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const O = await F.makePerson('inception');
    const certO = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const send = async (name, type, body) => {
      const st = await F.statement(O, certO, { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const nodeSay = (name, text, extra) => send(name, 'post', { kind: 'card', card: card(text, extra) });
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
    const readNode = async (name) => { const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error); return rr.reader; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=500')).json());
    const lastEntry = async (name) => { const j = await logOf(name); return j.entries[j.entries.length - 1]; };
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const posts = () => hostReqs().filter((x) => /^POST /.test(x));
    const addr = (n) => H.host + '/c/' + n;
    const say = (name, text, replyTo) => keoCall(frame, 'cx.say', { address: addr(name), text, replyTo });
    const chat = async (name, extra) => { const o = await keoCall(frame, 'cx.chat', Object.assign({ address: addr(name) }, extra || {})); return o.ok ? o.r : { error: o.e }; };
    const answers = [];

    // the page's constellations: a plain one with clusters, and a private one with a private cluster
    const make = async (op, args, want) => { const p = keoCall(frame, op, args); await ask(true); const o = await p; check('(setup) ' + want, o.ok, o); return o; };
    await make('cx.create', { name: 'plaza', host: H.host, join: 'open' }, 'the page makes the plain constellation plaza');
    await make('cx.makeroom', { parent: addr('plaza'), name: 'lounge', join: 'open' }, 'the page makes the cluster lounge in it');
    await make('cx.makeroom', { parent: addr('plaza'), name: 'burst', join: 'open' }, 'the page makes the cluster burst (for the rate)');
    await make('cx.makeroom', { parent: addr('plaza'), name: 'still', join: 'open', ephemeral: true }, 'the page makes the cluster still, which keeps no chat');
    await make('cx.makeroom', { parent: addr('plaza'), name: 'old', join: 'open' }, 'the page makes the cluster old');
    await make('cx.archive', { address: addr('old'), archived: true }, 'the page archives old');
    await make('cx.create', { name: 'vault', host: H.host, join: 'invite', sealed: true }, 'the page makes the private constellation vault');
    await make('cx.makeroom', { parent: addr('vault'), name: 'hush', join: 'invite', sealed: true, history: true }, 'the page makes the private cluster hush');
    // another person: joins plaza and lounge and talks there; has a constellation of their own with an invitation-only cluster the page is not in
    cxOf.plaza = (await summary('plaza')).cx; cxOf.lounge = (await summary('lounge')).cx;
    await send('plaza', 'member-join', {});
    await send('lounge', 'member-join', {});
    await send('outer', 'genesis', { name: 'outer', host: H.host, policy: { join: 'open' } });
    await send('gate', 'genesis', { name: 'gate', host: H.host, policy: { join: 'invite' }, parent: 'outer', room: {} });
    await nodeSay('gate', 'A line behind the gate');
    await nodeSay('lounge', 'The zebra crossing is the oldest line here');
    for (let i = 1; i <= 57; i++) await nodeSay('lounge', 'filler line ' + (i < 10 ? '0' : '') + i);
    note('the host holds ' + (await summary('lounge')).seq + ' entries in lounge before the page says anything');

    // ---- what cannot be sent: no question, no POST ---------------------------------------------------------------------------------------------
    phase = 'D';
    const p0 = posts().length;
    const cases = [
      ['an address that is a webID', { address: 'maya@example.com', text: 'hi' }, /webID/],
      ['words that are not text', { address: addr('lounge'), text: 5 }, /Write something to send/],
      ['only spaces and a line break', { address: addr('lounge'), text: '  \n ' }, /Write something to send/],
      ['2,001 characters', { address: addr('lounge'), text: 'x'.repeat(2001) }, /at most 2000 characters, and this one has 2001/],
      ['41 lines', { address: addr('lounge'), text: Array(41).fill('a').join('\n') }, /at most 40 lines, and this one has 41/],
      ['a reply that is not the id of a message', { address: addr('lounge'), text: 'hi', replyTo: 'nope' }, /not the id of a message/],
      ['a constellation the host does not hold', { address: addr('ghost'), text: 'hi' }, /has no constellation named ghost/],
      ['a cluster the person is not in', { address: addr('gate'), text: 'hi' }, /Only a member of/],
      ['a cluster that keeps no chat', { address: addr('still'), text: 'hi' }, /does not keep its chat/],
      ['an archived cluster', { address: addr('old'), text: 'hi' }, /archived/]
    ];
    const caseOut = [];
    for (const [what, a, re] of cases) { const o = await keoCall(frame, 'cx.say', a); caseOut.push([what, o.ok === false && re.test(o.e) && !(await questionUp()), o.e]); }
    check('ten requests that cannot be made are each refused in their own words, with no question', caseOut.every((x) => x[1]), caseOut.filter((x) => !x[1]));
    check('...and not one POST was sent for them', posts().length === p0, posts().slice(p0));

    // ---- the first line in a cluster: the question, a "no", a "yes" ----------------------------------------------------------------------------------
    phase = 'E';
    const seq0 = (await summary('lounge')).seq, count0 = await signCount();
    let p1 = say('lounge', 'Hello, lounge');
    let q = await ask(false); r = await p1;
    check('the question names the cluster, offers Allow messages and Cancel, says a public line is NOT sealed, how the line begins, the limit and until when', q.title === 'Let this world send messages in ' + addr('lounge') + '?' && q.yes === 'Allow messages' && q.no === 'Cancel' && /NOT sealed/.test(q.text) && /This first message begins: "Hello, lounge"\./.test(q.text) && /At most 30 messages a minute/.test(q.text) && /until you sign out/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" is refused in words, nothing was posted and the authenticator was asked for nothing', r.ok === false && r.e === 'Not posted: it was not confirmed.' && (await summary('lounge')).seq === seq0 && (await signCount()) === count0, r);
    r = await say('lounge', 'Hello, lounge');
    note('asked again at once, the shell said: ' + JSON.stringify(r.e));
    check('asked again at once the shell refuses in its words about the "no" just given, with no question', r.ok === false && /declined a moment ago|not confirmed/.test(r.e) && !(await questionUp()), r);
    await sleep(noWait);
    const posts1 = posts().length;
    p1 = say('lounge', '  Hello, lounge  \n'); q = await ask(true); r = await p1; answers.push(r);
    check('a "yes" sends the line: the answer holds an address, an id and a number and nothing else', r.ok && eq(Object.keys(r.r).sort(), ['address', 'id', 'seq']) && /^[A-Za-z0-9_-]{43}$/.test(r.r.id) && r.r.address === addr('lounge'), r);
    const helloId = r.ok && r.r.id;
    check('...as ONE POST of an event', posts().length === posts1 + 1 && /\/c\/lounge\/events$/.test(posts()[posts().length - 1]), posts().slice(posts1));
    let ent = await lastEntry('lounge');
    const sent = ent.msg.hello.body;
    check('the host holds a card in the clear (plaza is not private) with the words the page was given, trimmed, no title and no reply, and Node\'s own checker accepts it', sent.kind === 'card' && textOfCard(sent.card) === 'Hello, lounge' && sent.card.title === '' && !sent.card.replyTo && !PX.cardError(sent.card), sent);
    check('the line is the page\'s: the entry is by its identity', JSON.stringify(ent).indexOf(DID) >= 0, null);
    const posts2 = posts().length, c1 = await signCount();
    r = await say('lounge', 'A second line'); answers.push(r);
    check('the next line in the same cluster asks nothing: no question, no passkey, one POST', r.ok && !(await questionUp()) && (await signCount()) === c1 && posts().length === posts2 + 1, r);
    r = await say('lounge', 'Line one\n\nLine three', helloId); answers.push(r);
    ent = await lastEntry('lounge');
    const rc = ent.msg.hello.body.card;
    check('a reply names its message, and an empty line in the words is an empty paragraph', r.ok && rc.replyTo && rc.replyTo.id === helloId && rc.doc.content.length === 3 && rc.doc.content[1].content === undefined && !PX.cardError(rc), rc);
    p1 = say('burst', 'first in burst'); q = await askIf(p1, true); r = await p1;
    check('another cluster asks again, naming that cluster', !!q && r.ok && q.title === 'Let this world send messages in ' + addr('burst') + '?', [r, q && q.title]);

    // ---- reading the chat -------------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    const total = 58 + 3;        // Node's 58 lines and the page's three in lounge
    const reqsBefore = posts().length;
    let c = await chat('lounge'); answers.push(c);
    const rowKeys = c.postcards && c.postcards[0] && Object.keys(c.postcards[0]).sort();
    check('the chat is the newest fifty readable posts, oldest first, with a place to go on from, what the shell says about what it could not show, and what it says about the viewer', !c.error && c.postcards.length === 50 && typeof c.cursor === 'string' && typeof c.text === 'string' && c.space && c.space.member === true, c.error || [c.postcards && c.postcards.length, c.cursor, c.space]);
    check('each row holds an id, a count of replies, the counts of reactions, whether it is the viewer\'s and the envelope, and nothing else', eq(rowKeys, ['envelope', 'mine', 'objId', 'reactions', 'replies']), rowKeys);
    const lastRow = c.postcards[c.postcards.length - 1], textOfRow = (row) => textOfCard({ doc: row.envelope.record.payload.doc });
    check('the last row is the page\'s newest line (the paragraphs run together in the text a card holds)', textOfRow(lastRow) === 'Line oneLine three', textOfRow(lastRow));
    check('...with the reply named and mine true', lastRow.mine === true && lastRow.envelope.replyTo && lastRow.envelope.replyTo.objId === helloId, lastRow.envelope);
    check('only the page\'s own three lines are marked as its own, and they are the newest three', c.postcards.filter((x) => x.mine).length === 3 && c.postcards.slice(-3).every((x) => x.mine), c.postcards.map((x) => x.mine));
    const more = await chat('lounge', { cursor: c.cursor });
    check('the place given goes on backwards: the older eleven, the oldest first of all, and no place left', !more.error && more.postcards.length === total - 50 && textOfRow(more.postcards[0]) === 'The zebra crossing is the oldest line here' && more.cursor === null, more.error || [more.postcards && more.postcards.length, more.cursor]);
    const one = await chat('lounge', { limit: 20 });
    check('a limit of 20 gives twenty, and a limit over a hundred gives at most a hundred (here all of them)', one.postcards.length === 20 && (await chat('lounge', { limit: 500 })).postcards.length === total && (await chat('lounge', { limit: 0 })).postcards.length === 50, one.postcards && one.postcards.length);
    const bad = await chat('lounge', { cursor: 'abc' });
    check('a place that is not one is said in words', !!bad.error && /not a place/.test(bad.error), bad);
    const gate = await chat('gate'); answers.push(gate);
    check('a cluster the person is not in can be read (it is not private) and says the person is not a member', !gate.error && gate.postcards.length === 1 && textOfRow(gate.postcards[0]) === 'A line behind the gate' && gate.space.member === false && gate.postcards[0].mine === false, gate.error || gate.space);
    const still = await chat('still');
    note('chat of a cluster that keeps no chat: ' + JSON.stringify(still).slice(0, 300));
    const txt = JSON.stringify(answers);
    check('what the world was handed holds no key and no constellation id (the author of a row is named by the envelope\'s `did`, which is a label for drawing)', !Object.values(cxOf).some((x) => txt.indexOf(x) >= 0) && !/"(key|copies|sealed|epoch)"\s*:/.test(txt), txt.slice(0, 300));
    check('reading the chat made no POST', posts().length === reqsBefore, posts().slice(reqsBefore));

    // ---- a private cluster -------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    const seqH = (await summary('hush')).seq;
    p1 = say('hush', 'A sealed hello'); q = await ask(true); r = await p1; answers.push(r);
    check('a private cluster\'s question says the line is sealed with the members\' key and that the host does not see what it says', /Let this world send messages in .*\/c\/hush\?/.test(q.title) && !/NOT sealed/.test(q.text) && /seals each message with the key only the members of hush hold/.test(q.text) && /not what it says/.test(q.text), q);
    check('the line is sent and the host holds one more entry', r.ok && (await summary('hush')).seq === seqH + 1, r);
    check('...and not one word of it is in the host\'s log', !JSON.stringify(await logOf('hush')).includes('sealed hello'), null);
    const hc = await chat('hush');
    check('the chat of the private cluster gives the line back, read with the key this device holds, as the viewer\'s own', !hc.error && hc.postcards.length === 1 && textOfRow(hc.postcards[0]) === 'A sealed hello' && hc.postcards[0].mine === true && hc.space.member === true, hc.error || hc.postcards);
    const c2 = await signCount();
    r = await say('hush', 'And a second one');
    check('the second line goes with no question and no passkey', r.ok && !(await questionUp()) && (await signCount()) === c2, r);
    const hc2 = await chat('hush');
    check('a read made straight after a line shows it: the shell does not answer from what it kept of the feed before the line', !hc2.error && hc2.postcards.length === 2 && textOfRow(hc2.postcards[1]) === 'And a second one' && hc2.postcards[1].mine === true, hc2.error || hc2.postcards.map(textOfRow));

    // ---- how fast: thirty in a minute in one cluster -------------------------------------------------------------------------------------------
    phase = 'H';
    const bH = posts().length;
    let sent2 = 0, refused = null, qUp = false;
    const c3 = await signCount();
    for (let i = 2; i <= 40 && !refused; i++) {
      r = await say('burst', 'burst line ' + i);
      if (r.ok) sent2++; else refused = r;
      if (await questionUp()) qUp = true;
    }
    note('lines sent in burst before one was refused, the first line before this phase included: ' + (sent2 + 1));
    check('the thirty-first line in the minute is refused: thirty lines are sent in all', !!refused && sent2 + 1 === 30, [sent2, refused]);
    check('the refusal says how long to wait, in the shell\'s words', !!refused && /^You are sending messages faster than this device sends\. Wait about \d+ seconds? and try again\.$/.test(refused.e), refused);
    check('no question came for any of them, and the authenticator was not asked', !qUp && (await signCount()) === c3, [qUp, (await signCount()) - c3]);
    await sleep(800);
    check('the host holds exactly the lines that were sent: one POST each, none for the refused one', posts().length === bH + sent2, [posts().length - bH, sent2]);
    r = await say('lounge', 'Still free in another cluster');
    check('a cluster of its own has its own count: lounge still takes a line', r.ok, r);

    // ---- a fresh sign-in asks again -------------------------------------------------------------------------------------------------------------
    phase = 'I';
    await page.evaluate(() => window.keoIdentity.signOut());
    r = await say('lounge', 'after sign-out');
    check('after sign-out a line is refused with "Sign in"', r.ok === false && /Sign in/.test(r.e), r);
    const rIn = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session })), DID);
    await inPage(page, () => window.keoIdentity.whenGroupKeys());
    check('(setup) signed in again', rIn.ok && rIn.r.session === true, rIn);
    frame = worldFrame(page) || frame;
    await sleep(noWait);
    const seq3 = (await summary('lounge')).seq;
    p1 = say('lounge', 'after sign-in'); q = await askIf(p1, false); r = await p1;
    check('after a new sign-in the question comes again for a cluster that was allowed before (a "no" here sends nothing)', !!q && q.title === 'Let this world send messages in ' + addr('lounge') + '?' && r.ok === false && (await summary('lounge')).seq === seq3, [q && q.title, r]);

    // ---- what the page did to the host, and what the world was told -----------------------------------------------------------------------------
    phase = 'L';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x);
    check('the page made only GETs and POSTs of events to the host', own.length > 0 && own.every(okReq), own.filter((x) => !okReq(x)));
    check('nothing went anywhere but the host, except the one claim on the registrar host', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(regOrigin) >= 0) && outside.filter((x) => x.indexOf(regOrigin) >= 0 && /^POST /.test(x)).length === 1, outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(regOrigin) < 0));
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const bad2 = [];
    for (const n of ['plaza', 'lounge', 'burst', 'vault', 'hush', 'gate', 'outer']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every constellation and cluster read in this run reads to the end with no entry disputed', bad2.length === 0, bad2);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
