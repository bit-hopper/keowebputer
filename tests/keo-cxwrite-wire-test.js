// Making, joining and adding people to a constellation, and giving out its key, IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a
// REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository): the bridge ops cx.create, cx.join, cx.invite and
// cx.keychange (shell/shell.js), their questions, shell/keo-cxwrite.js, keo-hostclient.js sendEvent (signing, the certificate for the host, the receipt check) and
// the status row that offers the key (keo-cxview.js "give"). The page makes its own identity. Other people (Node, real identity logs, the hand-written signing of
// tests/cxlog-fixtures.js) make constellations on the same host, join the page's, and open the page's key changes with the real library, so each act is read
// back by a SECOND implementation.
//
// What it shows: the files are in the package and loaded in order; nobody signed in is refused with no question; bad requests are refused in words with NO question
// and nothing sent; each act puts the shell's own question first (a "no" sends nothing and asks the authenticator for nothing); a plain constellation is made with
// one event; a private one with two (the genesis and its first key) and, after the host took them, the page holds the key, which is the SAME key the host's copy
// opens to (the page forgets it, the person approves, and the key that comes back equals the one kept at creation); somebody joining a private constellation
// makes the key due and the status offers it to the owner alone; giving it posts one key change that the joiner's copy opens to the same key the page holds;
// adding a friend (a name the person chose), refusals that are said in words (not a friend, no mail key, invitation only, already in, not found, not an owner);
// joining a constellation Node made, plain and private, and, once its owner gives the key, opening it; what the passkey was asked, counted, per act; the only
// requests the page makes to the host are GETs of logs and copies and POSTs to /c/<name>/events; the answers the world gets name no key, no id and no DID; every
// log the page took part in is read to the end by a second reader with no entry disputed.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxwrite-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, a real host name, anything DRAWN (the window is the
// kernel's and has its own test), a constellation of more than a few people, a host that refuses an event the shell sent (the shell refuses first).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxwrite-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hex = (b) => Buffer.from(b).toString('hex');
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
  for (const f of ['keo-cxwrite.js', 'keo-hostclient.js', 'keo-cxview.js', 'keo-cxopen.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxwrite.js after the host client and before shell.js', at('keo-cxwrite.js') > at('keo-hostclient.js') && at('keo-hostclient.js') > 0 && at('keo-cxwrite.js') < at('shell.js'), [at('keo-hostclient.js'), at('keo-cxwrite.js'), at('shell.js')]);

  // ---- the browser -------------------------------------------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxw-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxWrite === 'object' && ['create', 'join', 'invite', 'keychange', 'sealProblem'].every((m) => typeof window.keoCxWrite[m] === 'function') && typeof window.keoHostClient.sendEvent === 'function') && errors.filter((e) => !world(e)).length === 0, errors);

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
    for (const [op, args] of [['cx.create', { name: 'garden', host: 'example.com', join: 'open' }], ['cx.join', { address: 'example.com/c/garden' }], ['cx.invite', { address: 'example.com/c/garden', did: 'did:keo:x' }], ['cx.keychange', { address: 'example.com/c/garden' }]]) out0[op] = await keoCall(frame, op, args);
    check('with nobody signed in the four ops are refused with "Sign in" (or, for a request that is no good, in words), and no question is put', Object.values(out0).every((o) => o.ok === false && typeof o.e === 'string' && o.e.length > 5) && ['cx.create', 'cx.join', 'cx.keychange'].every((o) => /Sign in/.test(out0[o].e)) && !(await questionUp()), out0);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Writer' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- a real host, and other people ----------------------------------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxw-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception'], ['N', 'none'], ['S', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E, N, S } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const post = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const summary = async (name) => { const r = await fetch(origin + '/c/' + name); return r.ok ? r.json() : null; };
    // the log as a SECOND reader (Node, keo-cxlog.js) reads it: the host's receipts against the host's key, every author's statement judged
    const nodeGet = async (u) => { const r = await fetch(u); return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) }; };
    const readNode = async (name) => { const r = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!r.ok) throw new Error('Node could not read ' + name + ': ' + r.error); return r.reader; };
    const keysOf = async (space) => {
      const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
      return o.ok ? o.r : { error: o.e };
    };
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const posts = () => hostReqs().filter((x) => /^POST /.test(x));
    const freshView = async () => { await inPage(page, () => window.keoCxView.forget()); const v = await keoCall(frame, 'cx.list'); return v.ok ? v.r : { rows: [], error: v.e }; };
    const rowOf = (v, n) => v.rows.find((x) => x.name === n);
    const sealTo = (list) => list.map((p) => ({ did: p.did, encryption: p.state.encryption }));
    const answers = [];

    // ---- requests that are no good are refused in words, with no question --------------------------------------------------------------------
    phase = 'D';
    const bad = [
      [{ name: 'a', host: H.host, join: 'open' }, /3 to 32/],
      [{ name: 'admin', host: H.host, join: 'open' }, /kept for the host/],
      [{ name: 'garden', host: 'nodot', join: 'open' }, /./],
      [{ name: 'garden', host: H.host }, /whether anyone may join/],
      [{ name: 'garden', host: H.host, join: 'open', history: true }, /Only a private constellation/],
      [{}, /./]
    ];
    const badOut = [];
    for (const [a, re] of bad) { const r = await keoCall(frame, 'cx.create', a); badOut.push(r.ok === false && re.test(r.e)); }
    check('six requests that cannot be made are each refused with a sentence', badOut.every(Boolean), badOut);
    check('...no question was put and the host was sent nothing', !(await questionUp()) && hostReqs().length === 0, hostReqs());
    let r = await keoCall(frame, 'cx.keychange', { address: H.host + '/c/nothere' });
    check('asking for a key change in a constellation the host does not hold is refused in words with no question', r.ok === false && /No key change is waiting/.test(r.e) && !(await questionUp()), r);
    r = await keoCall(frame, 'cx.join', { address: 'maya@example.com' });
    check('joining by a webID is refused with the screen\'s own sentence and no question', r.ok === false && /webID/.test(r.e) && !(await questionUp()), r);

    // ---- no name on any host: making and joining are refused before the question and before the passkey --------------------------------------
    phase = 'D2';
    const gateBefore = await signCount();
    const recs0 = await keoCall(frame, 'host.records');
    check('(gate) this identity holds no name on any host yet', recs0.ok && Array.isArray(recs0.r) && recs0.r.length === 0, recs0);
    const gated = {};
    for (const [k, op, a] of [['plain', 'cx.create', { name: 'garden', host: H.host, join: 'open' }], ['private', 'cx.create', { name: 'ring', host: H.host, join: 'invite', sealed: true }],
      ['join', 'cx.join', { address: H.host + '/c/nodeplain' }]]) gated[k] = await keoCall(frame, op, a);
    check('(gate) a good request to make a plain, make a private one and join one is each refused in the same plain words, naming where to claim a name', Object.values(gated).every((g) => g.ok === false && /You need a name on a host first/.test(g.e) && /My profile/.test(g.e) && /webID/.test(g.e)), gated);
    check('(gate) ...no question was put, the authenticator was asked for nothing and the host was sent nothing', !(await questionUp()) && (await signCount()) === gateBefore && hostReqs().length === 0, [gateBefore, hostReqs()]);
    r = await keoCall(frame, 'cx.invite', { address: H.host + '/c/garden', did: 'did:keo:x' });
    check('(gate) adding a friend is not gated by it (refused for its own reason, not for a missing name)', r.ok === false && !/You need a name on a host first/.test(r.e), r);

    // the name is claimed on a second host, so what the later phases count on the host under test is not touched
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall });
    toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    const recs1 = await keoCall(frame, 'host.records');
    check('(gate) after a name is claimed on another host, the identity holds one active name', recs1.ok && recs1.r.length === 1 && recs1.r[0].status === 'active' && recs1.r[0].host === registrar.host, recs1);
    check('(gate) ...and the host under test was sent nothing by that', hostReqs().length === 0, hostReqs());

    // ---- a name that was left does not count; one still held does -------------------------------------------------------------------------------
    phase = 'D3';
    const registrar2 = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall, name: 'second' });
    toClose.push(registrar2); const regOrigin2 = 'http://' + registrar2.host;
    const leave = async (address) => { const pl = keoCall(frame, 'host.release', { address }); await ask(true); return pl; };
    let rl = await leave('tester@' + registrar.host);
    const recs2 = await keoCall(frame, 'host.records');
    const st2 = recs2.ok ? recs2.r.map((x) => x.name + '@' + x.host + ':' + x.status).sort() : recs2;
    // leaving a name deletes what this device kept for it (keo-hostclient.js release), so a left name is simply no longer listed
    check('(gate) one name left and a second one still held: only the second is listed, and it is active', rl.ok && eq(st2, ['second@' + registrar2.host + ':active']), [rl, st2]);
    const pStill = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' });
    const qStill = await ask(false).catch(() => null); await pStill;
    check('(gate) ...a name that was left does not stop the one still held from counting: the question is put', qStill !== null && /^Make the constellation /.test(qStill.title), qStill);
    await sleep(noWait);
    rl = await leave('second@' + registrar2.host);
    const recs3 = await keoCall(frame, 'host.records');
    check('(gate) with every name left, the identity holds no name at all', rl.ok && recs3.ok && recs3.r.length === 0, [rl, recs3]);
    const gate3 = await keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' });
    check('(gate) ...and making a constellation is refused again in the gate\'s words, with no question', gate3.ok === false && /You need a name on a host first/.test(gate3.e) && !(await questionUp()), gate3);
    const pc = keoCall(frame, 'host.claim', { name: 'second', host: registrar2.host }); await ask(true); const rc = await pc;
    const recs4 = await keoCall(frame, 'host.records');
    check('(gate) a name taken again counts at once', rc.ok && recs4.ok && recs4.r.some((x) => x.host === registrar2.host && x.status === 'active'), [rc, recs4]);

    // ---- a plain, open constellation ---------------------------------------------------------------------------------------------------------
    phase = 'E';
    let before = await signCount();
    let p1 = keoCall(frame, 'cx.create', { name: 'Garden', host: H.host, join: 'open' });
    const q0 = await ask(false).catch(() => null);
    check('(gate) a name on ANOTHER host than the constellation\'s is enough: the question is put', q0 !== null, q0);
    let q = q0 || { title: '', text: '', yes: '' };
    r = await p1;
    check('the question names the address as the shell read it and the host, says the person is the owner, who may join, that it is not private, what the host is sent, and the passkey', q.title === 'Make the constellation ' + H.host + '/c/garden?' && q.yes === 'Make' && /owner/.test(q.text) && /Anyone who has its address may join/.test(q.text) && /not private/.test(q.text) && /public identity record/.test(q.text) && /at most once/.test(q.text) && !/did:keo/.test(q.text), q);
    check('a "no" refuses the call in words, the host holds nothing, nothing was sent and the authenticator was asked for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('garden')) === null && posts().length === 0 && (await signCount()) === before, [r, posts()]);
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.create', { name: 'Garden', host: H.host, join: 'open' }); await ask(true); r = await p1;
    const prompts1 = (await signCount()) - before;
    answers.push(r);
    check('a "yes" makes it: the answer names the address, says it is not private and has no key, and carries no id', r.ok && eq(r.r, { address: H.host + '/c/garden', sealed: false, keyed: false, problem: null }), r);
    let s = await summary('garden');
    check('the host holds it: one entry, one member, open', !!s && s.seq === 1 && s.members === 1 && eq(s.policy, { join: 'open' }), s);
    check('exactly one event was posted, to the events route of that name', eq(posts().map((x) => x.replace(origin, '')), ['POST /c/garden/events']), posts());
    note('passkey assertions asked for the plain constellation: ' + prompts1);
    // an identity with post-quantum keys makes the host certificate in two prompts (the first unlocks the secret): the count follows the identity
    const wantCert = ((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1;
    check('the authenticator was asked once, or twice for an identity with post-quantum keys (the certificate that names this host)', prompts1 === wantCert, [prompts1, wantCert]);
    let nodeR = await readNode('garden');
    check('a second reader (Node) reads the log: the page\'s identity is the owner and nothing is disputed', nodeR.info().members[DID] && nodeR.info().members[DID].role === 'owner' && nodeR.info().disputed.length === 0, nodeR.info().members);
    let view = await freshView();
    check('the status lists it (put on the list by the act) as not private', !!rowOf(view, 'garden') && rowOf(view, 'garden').state === 'plain' && rowOf(view, 'garden').role === 'owner', view.rows);
    p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('making one with a name the host already has is refused in words, after the question, and posts nothing', r.ok === false && /already has a constellation named garden/.test(r.e) && posts().length === 1, [r, posts()]);

    // ---- a private constellation with its first key ------------------------------------------------------------------------------------------
    phase = 'F';
    await sleep(500);
    before = await signCount();
    p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true });
    q = await ask(true); r = await p1;
    answers.push(r);
    const prompts2 = (await signCount()) - before;
    check('the question says it is private, who holds the key, that the first key is made now, and that people who join later cannot read what came before', /private/.test(q.text) && /only its members hold/.test(q.text) && /cannot read what was posted before/.test(q.text), q.text);
    check('the answer says it is private and keyed with no problem', r.ok && eq(r.r, { address: H.host + '/c/ring', sealed: true, keyed: true, problem: null }), r);
    s = await summary('ring');
    cxOf.ring = s && s.cx;
    check('the host holds two entries (the genesis and the first key change), private, open', !!s && s.seq === 2 && eq(s.policy, { join: 'open', sealed: true }), s);
    note('passkey assertions asked for the private constellation (the host\'s certificate was already held): ' + prompts2);
    check('the authenticator was not asked again: the certificate for this host was kept for the session', prompts2 === 0, prompts2);
    const k1 = (await keysOf(cxOf.ring))[1];
    check('the page holds the first key (32 bytes)', typeof k1 === 'string' && k1.length === 64, await keysOf(cxOf.ring));
    nodeR = await readNode('ring');
    check('a second reader says no key change is due and a post may be made', nodeR.plan().due === false && nodeR.canPost() === true && nodeR.info().disputed.length === 0, nodeR.plan());
    // the key kept is the key the host's copy opens to: forget it, approve, and what comes back is the same
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), cxOf.ring);
    view = await freshView();
    check('with the key forgotten the status says a copy waits for the passkey (so the host\'s copy is the owner\'s own)', rowOf(view, 'ring') && rowOf(view, 'ring').state === 'approve', rowOf(view, 'ring'));
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    check('approving opens it', r.ok && r.r.summary.opened === 1, r);
    check('the key that came back from the host\'s copy equals the one the page kept when it made the key', (await keysOf(cxOf.ring))[1] === k1, [await keysOf(cxOf.ring), k1]);

    // ---- somebody joins: the key is due, the owner is offered it, and gives it ---------------------------------------------------------------------
    phase = 'G';
    await post('ring', E, 'member-join', {});
    view = await freshView();
    const ring = rowOf(view, 'ring');
    check('the status offers the owner the key for the one person who joined, in words', ring && ring.state === 'give' && ring.label === 'The key is due' && eq(ring.due, { reason: 'add', people: 1 }) && ring.role === 'owner' && /1 person has come in/.test(ring.text), ring);
    r = await keoCall(frame, 'cx.keychange', { address: H.host + '/c/garden' });
    check('a constellation with no key due is refused in words with no question', r.ok === false && /No key change is waiting/.test(r.e) && !(await questionUp()), r);
    before = await signCount();
    const seqBefore = (await summary('ring')).seq;
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/ring' });
    q = await ask(false); r = await p1;
    check('the question says what is done, for how many, that it is sealed to each person\'s own mail key and that the host never holds it', /gives the key to 1 person who came in/.test(q.text) && /sealed to each person/.test(q.text) && /never holds it/.test(q.text) && q.yes === 'Give the key', q);
    check('a "no" posts nothing and asks the authenticator for nothing', r.ok === false && /not confirmed/.test(r.e) && (await summary('ring')).seq === seqBefore && (await signCount()) === before, r);
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/ring' }); await ask(true); r = await p1;
    answers.push(r);
    check('a "yes" gives the key: the answer says the reason and how many', r.ok && eq(r.r, { address: H.host + '/c/ring', due: true, reason: 'add', people: 1 }), r);
    check('one more entry is on the host and the authenticator was not asked again', (await summary('ring')).seq === seqBefore + 1 && (await signCount()) === before, [(await summary('ring')).seq, seqBefore]);
    const k2 = (await keysOf(cxOf.ring))[2];
    nodeR = await readNode('ring');
    check('a second reader applies it: no key change is due, a post may be made, nothing disputed, two members', nodeR.plan().due === false && nodeR.canPost() === true && nodeR.info().disputed.length === 0 && Object.keys(nodeR.info().members).length === 2, nodeR.plan());
    const e2 = nodeR.epoch(2), dl = await cl.fetchCopy({ origin, name: 'ring', get: nodeGet, reader: nodeR, epoch: 2, did: E.did });
    const opened = dl.ok && await ep.openEpoch(e2.body, E.ctx, { sealedTo: e2.sealedTo, download: dl.download });
    check('the person who joined opens their copy of the new key (Node, the real library) to the key the page holds', !!opened && hex(opened.key) === k2 && e2.reason === 'add' && eq(e2.sealedTo, [E.did]), [dl.ok, k2]);
    view = await freshView();
    check('the status no longer offers a key', rowOf(view, 'ring').state === 'open' && rowOf(view, 'ring').due === null, rowOf(view, 'ring'));

    // ---- adding a friend ---------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    p1 = keoCall(frame, 'cx.create', { name: 'club', host: H.host, join: 'invite', sealed: true, history: true }); q = await ask(true); r = await p1;
    answers.push(r);
    check('an invitation-only private constellation that lets new people read the past is made: the question says so', r.ok && r.r.keyed === true && /only the people you add/i.test(q.text) && /can read what was posted before/.test(q.text), [r, q.text]);
    cxOf.club = (await summary('club')).cx;
    const befores = await inPage(page, async (a) => {
      await window.keoContacts.ensure();
      await window.keoContacts.add(a.E.did, 'Eve'); await window.keoContacts.add(a.N.did, 'Nils');
      await window.keoWiki.pin(a.E.did, a.E.log); await window.keoWiki.pin(a.N.did, a.N.log);
      return true;
    }, { E: { did: E.did, log: E.log }, N: { did: N.did, log: N.log } });
    check('(setup) two friends are on the list and their identity logs are in the log book', befores.ok, befores);
    r = await keoCall(frame, 'cx.invite', { address: H.host + '/c/club', did: S.did });
    check('somebody who is not a friend is refused with no question', r.ok === false && /Only a friend you have added/.test(r.e) && !(await questionUp()), r);
    const clubSeq = (await summary('club')).seq;
    p1 = keoCall(frame, 'cx.invite', { address: H.host + '/c/club', did: N.did }); q = await ask(true); r = await p1;
    check('a friend with no mail key cannot be added to a private constellation: after the question the sentence names them and says to ask them; nothing was posted', r.ok === false && /Nils/.test(r.e) && /Ask them to set that up first/.test(r.e) && (await summary('club')).seq === clubSeq && q.title === 'Add Nils to ' + H.host + '/c/club?', [r, q.title]);
    p1 = keoCall(frame, 'cx.invite', { address: H.host + '/c/club', did: E.did }); q = await ask(true); r = await p1;
    answers.push(r);
    check('the question names the friend by the name the person chose (not a DID) and the constellation, and says they are in at once and that giving the key is one more step', q.title === 'Add Eve to ' + H.host + '/c/club?' && !/did:keo/.test(q.text) && /in at once/.test(q.text) && /one more step/.test(q.text), q);
    check('a "yes" adds them: the answer says who and that it is private', r.ok && eq(r.r, { address: H.host + '/c/club', name: 'Eve', sealed: true }), r);
    nodeR = await readNode('club');
    check('a second reader applies the add: Eve is a member and a key change is due for her alone', nodeR.info().members[E.did] && nodeR.info().members[E.did].role === 'member' && nodeR.plan().reason === 'add' && eq(nodeR.plan().sealedTo, [E.did]) && nodeR.info().disputed.length === 0, nodeR.plan());
    view = await freshView();
    check('the status offers the owner the key', rowOf(view, 'club').state === 'give', rowOf(view, 'club'));
    p1 = keoCall(frame, 'cx.invite', { address: H.host + '/c/club', did: E.did }); q = await ask(true); r = await p1;
    check('adding somebody who is already in is refused in words after the question, and posts nothing', r.ok === false && /Eve is already in/.test(r.e), r);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/club' }); await ask(true); r = await p1;
    answers.push(r);
    nodeR = await readNode('club');
    const c2 = nodeR.epoch(2), cd = await cl.fetchCopy({ origin, name: 'club', get: nodeGet, reader: nodeR, epoch: 2, did: E.did });
    const kc2 = (await keysOf(cxOf.club))[2];
    const copen = cd.ok && await ep.openEpoch(c2.body, E.ctx, { sealedTo: c2.sealedTo, download: cd.download });
    check('the key is given; Eve opens it to the key the page holds; this constellation lets her read the past, so the key change carries the chain to the key before', r.ok && r.r.reason === 'add' && !!copen && hex(copen.key) === kc2 && c2.body.history === true && typeof c2.body.chain === 'string' && nodeR.canPost() === true, [r, !!copen]);

    // ---- joining constellations Node made ----------------------------------------------------------------------------------------------------
    phase = 'I';
    await post('nodeplain', O, 'genesis', { name: 'nodeplain', host: H.host, policy: { join: 'open' } });
    await post('nodeinv', O, 'genesis', { name: 'nodeinv', host: H.host, policy: { join: 'invite' } });
    await post('nodering', O, 'genesis', { name: 'nodering', host: H.host, policy: { join: 'open', sealed: true } });
    const m1 = await ep.makeEpoch({ space: cxOf.nodering, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O]) });
    const ne1 = await post('nodering', O, 'epoch', m1.body, m1.copies);
    p1 = keoCall(frame, 'cx.join', { address: 'HTTP://' + H.host + '/c/NodePlain/' }); q = await ask(true); r = await p1;
    answers.push(r);
    check('the question names the address as the shell read it, says the person becomes a member as themselves and that everyone in it can see it, and what a private one needs', q.title === 'Join the constellation ' + H.host + '/c/nodeplain?' && q.yes === 'Join' && /as yourself/.test(q.text) && /can see that you are a member/.test(q.text) && /only after an owner or an admin gives you its key/.test(q.text), q);
    check('a "yes" joins: the answer says so, and the host counts a second member', r.ok && eq(r.r, { address: H.host + '/c/nodeplain', sealed: false, already: false, problem: null }) && (await summary('nodeplain')).members === 2, [r, await summary('nodeplain')]);
    nodeR = await readNode('nodeplain');
    check('a second reader reads the page\'s identity as a member, nothing disputed', nodeR.info().members[DID] && nodeR.info().members[DID].role === 'member' && nodeR.info().disputed.length === 0);
    const sp = (await summary('nodeplain')).seq;
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/nodeplain' }); await ask(true); r = await p1;
    check('joining one the person is in already says so and posts nothing', r.ok && r.r.already === true && (await summary('nodeplain')).seq === sp, r);
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/nodeinv' }); await ask(true); r = await p1;
    check('joining one that is by invitation is refused in words and nothing is posted', r.ok === false && /joined by invitation/.test(r.e) && (await summary('nodeinv')).members === 1, r);
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/ghost' }); await ask(true); r = await p1;
    check('joining one the host does not hold says which host has none', r.ok === false && /has no constellation named ghost/.test(r.e), r);
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/nodering' }); await ask(true); r = await p1;
    answers.push(r);
    check('joining a private open one works for an identity with a mail key and says it is private', r.ok && r.r.sealed === true && r.r.already === false && (await summary('nodering')).members === 2, r);
    nodeR = await readNode('nodering');
    check('a second reader: a key change is due for the page\'s identity, and no post may be made yet', nodeR.plan().reason === 'add' && eq(nodeR.plan().sealedTo, [DID]) && nodeR.canPost() === false, nodeR.plan());
    view = await freshView();
    check('the page is not offered the key (it is not an owner), and the status says there is no key for it yet', rowOf(view, 'nodering').state !== 'give' && rowOf(view, 'nodering').role === 'member', rowOf(view, 'nodering'));
    r = await keoCall(frame, 'cx.keychange', { address: H.host + '/c/nodering' });
    check('asking to give the key is refused in words: nothing is due for the page to make', r.ok === false && /No key change is waiting/.test(r.e) && !(await questionUp()), r);
    // the owner (Node) gives the key; the page opens it
    const m2 = await ep.makeEpoch({ space: cxOf.nodering, epoch: 2, prev: ne1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([{ did: DID, state: Q.state }]) });
    await post('nodering', O, 'epoch', m2.body, m2.copies);
    view = await freshView();
    check('once the owner has made the key change, a copy for the page waits', rowOf(view, 'nodering').state === 'approve', rowOf(view, 'nodering'));
    await sleep(noWait);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    check('approving opens it, and the key the page holds is the one Node made', r.ok && (await keysOf(cxOf.nodering))[2] === hex(m2.key), [r, await keysOf(cxOf.nodering)]);

    // ---- a host that is not there ------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    before = await signCount();
    p1 = keoCall(frame, 'cx.create', { name: 'lost', host: '127.0.0.1:1', join: 'open' }); await ask(true); r = await p1;
    check('a host that cannot be reached is said in words, no key was asked of the authenticator', r.ok === false && typeof r.e === 'string' && r.e.length > 10 && (await signCount()) === before, r);

    // ---- what the page did to the host, and what the world was told ----------------------------------------------------------------------------
    phase = 'K';
    const own = hostReqs();
    check('the page made only GETs and POSTs of events to the host (no other kind of request, no other route)', own.length > 0 && own.every((x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x)), own.filter((x) => !(/^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x))));
    const regReqs = outside.filter((x) => x.indexOf(regOrigin) >= 0 || x.indexOf(regOrigin2) >= 0), regPosts = regReqs.filter((x) => /^POST /.test(x));
    check('nothing went anywhere but the host (no request from the shell page to another origin), except the two registrar hosts: five POSTs (three claims, two leaves) and nothing more', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(regOrigin) >= 0 || x.indexOf(regOrigin2) >= 0 || /^GET http:\/\/127\.0\.0\.1:1\b/.test(x) || /^(POST|GET) http:\/\/127\.0\.0\.1:1\b/.test(x)) && regPosts.length === 5 && regPosts.filter((x) => /\/handles\/release$/.test(x)).length === 2 && regPosts.filter((x) => /\/handles$/.test(x)).length === 3 && regReqs.every((x) => /\/handles\b|\.well-known|^GET [^ ]*\/registration$/.test(x)), [outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(regOrigin) < 0 && x.indexOf(regOrigin2) < 0), regReqs]);
    check('the world frame itself asked the host for nothing', worldSide.filter((x) => x.indexOf(origin) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0));
    const txt = JSON.stringify(answers);
    check('the answers the world was handed hold addresses, flags, counts and sentences: no DID, no constellation id, no key', answers.length >= 8 && !/did:keo/.test(txt) && !Object.values(cxOf).some((c) => txt.indexOf(c) >= 0) && !/"(cx|key|copies|did)"/.test(txt), txt.slice(0, 300));
    // every log the page took part in, read to the end by the second reader
    const bad2 = [];
    for (const n of ['garden', 'ring', 'club', 'nodeplain', 'nodering']) { const rr = await readNode(n); if (rr.info().disputed.length || rr.fault) bad2.push(n); }
    check('every constellation the page took part in reads to the end with no entry disputed', bad2.length === 0, bad2);

    // ---- the kept names cannot be read: the gate fails shut, not open (LAST, because nothing that needs the kept names works afterwards) -----------------------
    phase = 'L';
    const corrupted = await inPage(page, (did) => new Promise((res, rej) => { const q = indexedDB.open('keo-hostclient'); q.onerror = () => rej(q.error); q.onsuccess = () => { const db = q.result; const t = db.transaction('records', 'readwrite'); t.objectStore('records').put({ iv: new Uint8Array(12), ct: new Uint8Array(32) }, did); t.oncomplete = () => { db.close(); res(true); }; t.onerror = () => rej(t.error); }; }), DID);
    check('(gate) (setup) the kept names are damaged on the disk', corrupted.ok && corrupted.r === true, corrupted);
    const postsL = posts().length, gate5 = {};
    for (const [k, op, a] of [['create', 'cx.create', { name: 'unread', host: H.host, join: 'open' }], ['join', 'cx.join', { address: H.host + '/c/nodeplain' }]]) gate5[k] = await keoCall(frame, op, a);
    check('(gate) with the kept names unreadable, making and joining are refused (the gate fails shut), in words, with no question and nothing sent', Object.values(gate5).every((g) => g.ok === false && /kept host records could not be/.test(g.e)) && !(await questionUp()) && posts().length === postsL, [gate5, postsL, posts().length]);
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
