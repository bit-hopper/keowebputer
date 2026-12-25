// The Constellations screen's shell side, IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server host started on a
// loopback port by this test (the host's own code, from the sibling repository): the bridge ops cx.list, cx.notice, cx.add, cx.remove and cx.approve
// (shell/shell.js), the status worked out with no account secret (shell/keo-cxview.js over keo-cxopen.js's dry run), and the approval (shell/keo-identity.js
// approveGroupKeys). The page makes its own identity; the private constellations are made in Node by other people from real identity logs and put on the host
// over HTTP, with the page's identity in some of them.
//
// What it shows: the files are in the package and loaded in order; with nobody signed in every op is refused; an address that is not a constellation's is refused
// with a sentence and NO question is put to the person; adding asks the shell's own question, naming the address as the shell parsed it (a "no" lists nothing and
// asks the host nothing, and a second question straight after a "no" is refused); the status of five kinds of constellation (copies that wait, a removal, a plain
// one, one the host does not hold, one the person is not in), read with no passkey prompt and only plain GETs of the log (no copy); a second ask within a few
// seconds is answered from memory (no request); the notice; approving puts a question first, a "no" asks the authenticator for nothing and opens nothing, a
// "yes" asks it ONCE and opens exactly the copies made for the person, to the SAME keys the Node side made; a key change made while the person is signed in is
// shown as waiting (and an add that can be followed from a key held is followed with no prompt); the screen after a reload; a host that has gone; removing
// from the list; the world is handed no key, no key change and no DID; the world frame has none of the code.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxview-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits about a minute in all (a question that was answered "no" is not asked again for ten seconds, and the status is
// kept for fifteen).
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a real network or TLS, a real host name, anything DRAWN (the window is
// the kernel's and has its own test), a constellation of more than a few entries.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxview-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js');
const F = require('./cxlog-fixtures.js');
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 90000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  // ---- the package -----------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxview.js', 'keo-cxopen.js', 'keo-identity.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxview.js after the list of groups, the key store and the identity code, and before shell.js', at('keo-cxview.js') > at('keo-cxlist.js') && at('keo-cxlist.js') > at('keo-epochkeys.js') && at('keo-epochkeys.js') > at('keo-identity.js') && at('keo-identity.js') > 0 && at('keo-cxview.js') < at('shell.js'), [at('keo-cxview.js'), at('keo-cxlist.js'), at('shell.js')]);

  // ---- the browser and an identity made in the page --------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxv-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    check('the page has the new code and raised no error while loading', await page.evaluate(() => typeof window.keoCxView === 'object' && ['parse', 'survey', 'notice', 'add', 'remove', 'fromRun', 'summary', 'forget'].every((m) => typeof window.keoCxView[m] === 'function') && typeof window.keoIdentity.approveGroupKeys === 'function') && errors.filter((e) => !world(e)).length === 0, errors);

    // the question the shell puts to the person: wait for it, read it, click. Returns { title, text } as drawn.
    const ask = async (yes) => {
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 20000 });
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const noWait = 10500;    // a question answered "no" is not put again for 10 s (keo-confirm.js REFUSE_MS)

    // nobody is signed in
    const out0 = {};
    for (const [op, args] of [['cx.list', {}], ['cx.notice', {}], ['cx.add', { address: 'example.com/c/garden' }], ['cx.remove', { address: 'example.com/c/garden' }], ['cx.approve', {}]]) out0[op] = await keoCall(frame, op, args);
    check('with nobody signed in cx.list, cx.add, cx.remove and cx.approve are refused with "Sign in", and no question is put', ['cx.list', 'cx.add', 'cx.remove', 'cx.approve'].every((o) => out0[o].ok === false && /Sign in/.test(out0[o].e)) && !(await questionUp()), out0);
    check('...and cx.notice answers nothing (not an error: a menu may ask before anyone has signed in)', out0['cx.notice'].ok === true && out0['cx.notice'].r === null, out0['cx.notice']);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Screen' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- a real host, and the constellations made on it by other people ----------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxv-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception'], ['W', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E, W } = people;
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
    const all = Object.assign({ Q: Q }, people);
    const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(all).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    // 'vault': 1 create (O, Q, E): the person's copy waits.  Later (phase K) 2 add W and 3 remove W are made while the person is signed in.
    await post('vault', O, 'genesis', { name: 'vault', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('vault', O, 'member-add', { did: Q.did }); await post('vault', O, 'member-add', { did: E.did });
    const m1 = await ep.makeEpoch({ space: cxOf.vault, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const e1 = await post('vault', O, 'epoch', m1.body, m1.copies);
    // 'shut': the person is taken out at the second key change
    await post('shut', O, 'genesis', { name: 'shut', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('shut', O, 'member-add', { did: Q.did }); await post('shut', O, 'member-add', { did: E.did });
    const s1 = await ep.makeEpoch({ space: cxOf.shut, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const se1 = await post('shut', O, 'epoch', s1.body, s1.copies);
    await post('shut', O, 'member-remove', { did: Q.did });
    const s2 = await ep.makeEpoch({ space: cxOf.shut, epoch: 2, prev: se1, reason: 'remove', history: false, recipients: sealTo([O.did, E.did]) });
    await post('shut', O, 'epoch', s2.body, s2.copies);
    // 'plain': not sealed.  'stranger': private and the person was never in it.
    await post('plain', O, 'genesis', { name: 'plain', host: H.host, policy: { join: 'open' } });
    await post('stranger', O, 'genesis', { name: 'stranger', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('stranger', O, 'member-add', { did: E.did });
    const t1 = await ep.makeEpoch({ space: cxOf.stranger, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, E.did]) });
    await post('stranger', O, 'epoch', t1.body, t1.copies);
    const seqOf = async (n) => (await (await fetch(origin + '/c/' + n)).json()).seq;
    check('(setup) the real host took the private constellations and the plain one, from real identity logs, over HTTP', (await seqOf('vault')) === 4 && (await seqOf('shut')) === 6 && (await seqOf('plain')) === 1 && (await seqOf('stranger')) === 3, [await seqOf('vault'), await seqOf('shut'), await seqOf('plain'), await seqOf('stranger')]);
    const want = { vault: { 1: hex(m1.key) }, shut: { 1: hex(s1.key) } };
    const keysOf = async (space) => {
      const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
      return o.ok ? o.r : { error: o.e };
    };
    const copyPath = (x) => x.replace(/^GET /, '').replace(origin, '').replace(/\/copy\/.*/, '');
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);

    // ---- the screen with nothing on the list -------------------------------------------------------------------------------------------
    phase = 'D';
    let r = await keoCall(frame, 'cx.list');
    check('an empty list is an empty screen: no rows, no notice, and the answer says when it was read', r.ok && eq(r.r.rows, []) && r.r.notice === null && r.r.stopped === false && typeof r.r.checkedAt === 'string', r);
    r = await keoCall(frame, 'cx.notice');
    check('cx.notice has the status just read and no notice', r.ok && r.r && r.r.notice === null && typeof r.r.checkedAt === 'string', r);

    // ---- an address that is not a constellation's is refused with a sentence, and the person is not asked -----------------------------------
    phase = 'E';
    const badAddr = ['', 'maya@example.com', 'example.com/@bigcorp.com', 'maya.example.com', 'nodot/c/garden', H.host + '/c/ab', H.host + '/c/vault/log', 'x'.repeat(400)];
    const badOut = [];
    for (const a of badAddr) badOut.push(await keoCall(frame, 'cx.add', { address: a }));
    check('eight addresses that are not a constellation\'s are each refused with a sentence', badOut.every((o) => o.ok === false && typeof o.e === 'string' && o.e.length > 15), badOut.map((o) => o.e));
    check('...the webID is told apart, the two forms not read yet say so, and a name or a host the shell would refuse is refused in the shell\'s words', /webID/.test(badOut[1].e) && /not an address this version reads/.test(badOut[3].e) && /3 to 32/.test(badOut[5].e) && /domain/.test(badOut[4].e), badOut.map((o) => o.e));
    check('...no question was put to the person, nothing was listed and the host was asked nothing', !(await questionUp()) && (await keoCall(frame, 'cx.list')).r.rows.length === 0 && hostReqs().length === 0, hostReqs());
    r = await keoCall(frame, 'cx.add', {});
    check('a call with no address at all is refused, not thrown', r.ok === false && /Type or paste/.test(r.e), r);

    // ---- adding asks the shell's own question ------------------------------------------------------------------------------------------
    phase = 'F';
    const pasted = 'HTTP://' + H.host + '/c/Vault/';
    let p1 = keoCall(frame, 'cx.add', { address: pasted });
    let q = await ask(false);
    r = await p1;
    check('the question names the address as the shell read it (lower case, no scheme, no slash), the host and the name, and says it is not membership', q.title === 'Add the constellation ' + H.host + '/c/vault?' && q.yes === 'Add' && q.text.indexOf(H.host) > 0 && /does not make you a member/.test(q.text) && /If you did not just press Add, press Cancel/.test(q.text), q);
    check('a "no" refuses the call in words, lists nothing and asks the host nothing', r.ok === false && /not confirmed/.test(r.e) && (await keoCall(frame, 'cx.list')).r.rows.length === 0 && hostReqs().length === 0, [r, hostReqs()]);
    r = await keoCall(frame, 'cx.add', { address: pasted });
    check('a second question straight after a "no" is refused with no question shown (a world cannot keep asking until the person gives in)', r.ok === false && !(await questionUp()), r);
    await sleep(noWait);
    const addOne = async (name) => { const p = keoCall(frame, 'cx.add', { address: H.host + '/c/' + name }); await ask(true); return p; };
    r = null;
    p1 = keoCall(frame, 'cx.add', { address: pasted }); await ask(true); r = await p1;
    check('a "yes" lists it, the answer says so and names the address', r.ok && eq(r.r, { added: true, address: H.host + '/c/vault' }), r);
    const more = [];
    for (const n of ['shut', 'plain', 'nothere', 'stranger']) { more.push(await addOne(n)); if (n !== 'stranger') await sleep(500); }
    check('four more are listed, each after its own question', more.every((o) => o.ok && o.r.added === true), more);
    p1 = keoCall(frame, 'cx.add', { address: H.host + '/c/vault' }); await ask(true); r = await p1;
    check('adding one that is on the list already changes nothing and says so', r.ok && r.r.added === false, r);
    const rowsOnDisk = await page.evaluate(() => indexedDB.databases().then((d) => d.map((x) => x.name)));
    check('the list is the sealed one on the disk (keo-cxlist) and nothing in the page asked the host while adding', rowsOnDisk.indexOf('keo-cxlist') >= 0 && hostReqs().length === 0, [rowsOnDisk, hostReqs()]);

    // ---- the status of five kinds of constellation, with no passkey and no copy -------------------------------------------------------------
    phase = 'G';
    outside.length = 0;
    let before = await signCount();
    const view = await keoCall(frame, 'cx.list');
    const prompts0 = (await signCount()) - before;
    const row = (v, n) => v.rows.find((x) => x.name === n);
    check('five rows, in the order they were added', view.ok && view.r.rows.map((x) => x.name).join() === 'vault,shut,plain,nothere,stranger', view);
    check('"vault": its copy waits for the passkey (one key), "shut": the first copy waits and the removal is not for this person', row(view.r, 'vault').state === 'approve' && row(view.r, 'vault').waiting === 1 && row(view.r, 'shut').state === 'approve' && row(view.r, 'shut').waiting === 1, view.r.rows.slice(0, 2));
    check('"plain" is not private, "nothere" is not found on the host (told apart from one that could not be reached), "stranger" is not made for this person', row(view.r, 'plain').state === 'plain' && row(view.r, 'nothere').state === 'missing' && row(view.r, 'stranger').state === 'notin', view.r.rows.slice(2));
    check('the labels and sentences are words for a person', view.r.rows.every((x) => x.label && x.text.length > 20 && x.address === H.host + '/c/' + x.name) && row(view.r, 'vault').label === 'Waiting for your approval', view.r.rows.map((x) => x.label));
    check('the notice counts the two that wait', eq(view.r.notice, { waiting: 2, text: '2 constellation keys need your approval' }), view.r.notice);
    check('reading the status asked the authenticator for nothing', prompts0 === 0, prompts0);
    const reqs = hostReqs();
    check('the host was sent plain GETs of the constellations\' logs only: no copy was asked for, nothing was posted, nothing went anywhere else', reqs.length > 0 && reqs.every((x) => /^GET /.test(x)) && !reqs.some((x) => /\/copy\//.test(x)) && outside.length === reqs.length, outside);
    check('nothing was opened: the page holds no key of either constellation', eq(await keysOf(cxOf.vault), {}) && eq(await keysOf(cxOf.shut), {}));
    const answerText = JSON.stringify(view.r);
    check('the answer the world got holds names, hosts, states and sentences: no key, no DID, no key change, no copy', !/did:keo|download|sealedTo|body/.test(answerText) && !Object.values(want).some((w) => Object.values(w).some((k) => answerText.indexOf(k) >= 0)) && view.r.rows.every((x) => eq(Object.keys(x).sort(), ['added', 'address', 'due', 'held', 'host', 'kind', 'label', 'name', 'parent', 'role', 'state', 'text', 'waiting'])), Object.keys(view.r.rows[0]));

    // ---- asked again within a few seconds: from memory ---------------------------------------------------------------------------------
    phase = 'H';
    outside.length = 0;
    const again = await keoCall(frame, 'cx.list'), notice = await keoCall(frame, 'cx.notice');
    check('asked again straight away the answer is the same one (same time of reading) and the host was not read again', again.ok && again.r.checkedAt === view.r.checkedAt && hostReqs().length === 0, [again.r && again.r.checkedAt, view.r.checkedAt, hostReqs()]);
    check('cx.notice is the same notice with no read at all', notice.ok && notice.r.notice && notice.r.notice.waiting === 2 && notice.r.checkedAt === view.r.checkedAt && hostReqs().length === 0, notice);
    const loop = await Promise.all([1, 2, 3, 4, 5, 6].map(() => keoCall(frame, 'cx.list')));
    check('six asks at once (a world in a loop) are all answered with that one reading and the host is still not read', loop.every((o) => o.ok && o.r.checkedAt === view.r.checkedAt) && hostReqs().length === 0, loop.map((o) => o.ok && o.r.checkedAt));

    // ---- approving: the question first, a "no" opens nothing -------------------------------------------------------------------------
    phase = 'I';
    before = await signCount(); outside.length = 0;
    p1 = keoCall(frame, 'cx.approve');
    q = await ask(false);
    r = await p1;
    check('the question says what happens (the passkey once, then the keys made for the person, and that each host sees which identity asks) and offers Open keys', q.title === 'Open the keys waiting for you?' && q.yes === 'Open keys' && /passkey once/.test(q.text) && /which identity asks/.test(q.text) && /If you did not just press Approve, press Cancel/.test(q.text), q);
    check('a "no" is refused in words, the authenticator was asked for nothing, nothing was fetched and nothing was opened', r.ok === false && /not confirmed/.test(r.e) && (await signCount()) === before && hostReqs().length === 0 && eq(await keysOf(cxOf.vault), {}), [r, hostReqs()]);
    r = await keoCall(frame, 'cx.approve');
    check('asking again straight away is refused and no question appears', r.ok === false && !(await questionUp()), r);
    await sleep(noWait);

    // ---- a "yes": one passkey, exactly the copies made for this person --------------------------------------------------------------------
    phase = 'J';
    before = await signCount(); outside.length = 0;
    const t0 = Date.now();
    p1 = keoCall(frame, 'cx.approve');
    await ask(true);
    r = await p1;
    const took = Date.now() - t0;
    const prompts1 = (await signCount()) - before;
    check('the call answers with a summary and the screen as that run found it', r.ok && r.r.summary && r.r.view && Array.isArray(r.r.view.rows), r);
    check('two keys were opened (the copy of "vault" and of "shut"), none followed, and the one thing that did not open is said with its address: the constellation the host does not hold', r.ok && r.r.summary.opened === 2 && r.r.summary.followed === 0 && eq(r.r.summary.problems, [H.host + '/c/nothere: That host has no constellation of that name.']) && r.r.summary.stopped === false, r.r && r.r.summary);
    check('the authenticator was asked ONCE for the whole of it', prompts1 === 1, prompts1);
    const copies = hostReqs().filter((x) => /\/copy\//.test(x)).map(copyPath);
    check('the host was asked for exactly the two copies made for this person (vault 1, shut 1), and only with plain GETs', eq(copies.slice().sort(), ['/c/shut/epoch/1', '/c/vault/epoch/1']) && hostReqs().every((x) => /^GET /.test(x)), hostReqs());
    check('the page holds the keys, and each is the key the Node side made for that key change', eq(await keysOf(cxOf.vault), want.vault) && eq(await keysOf(cxOf.shut), want.shut), [await keysOf(cxOf.vault), await keysOf(cxOf.shut)]);
    const v2 = r.ok && r.r.view;
    check('the screen now says "keys open" for both (the removal in "shut" is noted as not made for this person), and nothing waits', v2 && row(v2, 'vault').state === 'open' && row(v2, 'shut').state === 'open' && /1 change was not made for you/.test(row(v2, 'shut').text) && v2.notice === null && row(v2, 'plain').state === 'plain' && row(v2, 'stranger').state === 'notin', v2 && v2.rows.map((x) => x.state));
    note('approving answered after ' + took + ' ms (virtual authenticator, loopback host)');
    outside.length = 0;
    const noticeNow = await keoCall(frame, 'cx.notice');
    check('cx.notice is empty after approving, with no read of any host (the screen was drawn from the approval\'s own run)', noticeNow.ok && noticeNow.r.notice === null && hostReqs().length === 0, [noticeNow, hostReqs()]);
    const sumText = JSON.stringify(r.r);
    check('the answer to the world holds no key (neither the ones the Node side made nor any DID)', !/did:keo/.test(sumText) && !Object.values(want).some((w) => Object.values(w).some((k) => sumText.indexOf(k) >= 0)));

    // ---- a key change made while the person is signed in ---------------------------------------------------------------------------------
    phase = 'K';
    // 2 add W (the person follows from the key held), 3 remove W (a fresh key, a copy for the person)
    await post('vault', O, 'member-add', { did: W.did });
    const m2 = await ep.makeEpoch({ space: cxOf.vault, epoch: 2, prev: e1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([W.did]) });
    const e2 = await post('vault', O, 'epoch', m2.body, m2.copies);
    await post('vault', O, 'member-remove', { did: W.did });
    const m3 = await ep.makeEpoch({ space: cxOf.vault, epoch: 3, prev: e2, reason: 'remove', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    await post('vault', O, 'epoch', m3.body, m3.copies);
    const stale = await keoCall(frame, 'cx.list'), age = Date.now() - Date.parse(v2.checkedAt);
    if (age < 12000) check('the screen asked right after is still the earlier reading (kept for fifteen seconds), so it does not yet show the new key changes', stale.ok && row(stale.r, 'vault').state === 'open' && stale.r.checkedAt === v2.checkedAt, stale.r && row(stale.r, 'vault'));
    else note('the earlier reading was ' + age + ' ms old when asked again (the host and the key changes took a while): the "kept" check was skipped, not passed');
    await sleep(15500);
    outside.length = 0; before = await signCount();
    const view3 = await keoCall(frame, 'cx.list');
    check('a fresh reading sees them: "vault" waits again (the removal\'s copy) and the notice says one constellation', view3.ok && row(view3.r, 'vault').state === 'approve' && row(view3.r, 'vault').waiting === 1 && eq(view3.r.notice, { waiting: 1, text: '1 constellation key needs your approval' }), view3.r && [row(view3.r, 'vault'), view3.r.notice]);
    check('the add was followed from the key already held with no passkey (key 2 is held and is the one Node made), the removal\'s key is not held, and the authenticator was asked nothing', eq(await keysOf(cxOf.vault), { 1: hex(m1.key), 2: hex(m2.key) }) && (await signCount()) === before, [await keysOf(cxOf.vault), (await signCount()) - before]);
    check('the reading asked for no copy', !hostReqs().some((x) => /\/copy\//.test(x)) && hostReqs().length > 0, hostReqs());
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    const prompts2 = (await signCount()) - before;
    check('approving opens the one key that waited: one passkey, one copy (vault 3), and it is the key Node made', r.ok && r.r.summary.opened === 1 && prompts2 === 1 && eq(hostReqs().filter((x) => /\/copy\//.test(x)).map(copyPath), ['/c/vault/epoch/3']) && eq(await keysOf(cxOf.vault), { 1: hex(m1.key), 2: hex(m2.key), 3: hex(m3.key) }), [r.r && r.r.summary, prompts2, hostReqs()]);
    check('...and nothing waits any more', r.ok && r.r.view.notice === null && row(r.r.view, 'vault').state === 'open');

    // ---- a reload: the screen from what the disk holds, no secret in hand -------------------------------------------------------------------
    phase = 'L';
    // Requests are recorded from BEFORE the reload: in a package whose world has the kernel's menu entry, that entry asks cx.notice by itself after the session is
    // resumed, which starts a reading in the background, and cx.list is then answered from that reading (a cache hit, no new request). Either way the reading
    // that fed the screen must have asked for logs only, and when it was made is printed.
    outside.length = 0;
    await page.reload(); await sleep(2500);
    frame = await waitForGate(page);
    before = await signCount();
    const askedAt4 = Date.now();
    const view4 = await keoCall(frame, 'cx.list');
    if (view4.ok) note('after the reload cx.list was answered with a reading made ' + (askedAt4 - Date.parse(view4.r.checkedAt)) + ' ms before it was asked (negative: made for this call)');
    check('after a reload the session is resumed and the screen is right with no passkey: every key held reads as open, the three that cannot be opened read as they did', view4.ok && row(view4.r, 'vault').state === 'open' && row(view4.r, 'shut').state === 'open' && row(view4.r, 'plain').state === 'plain' && row(view4.r, 'nothere').state === 'missing' && row(view4.r, 'stranger').state === 'notin' && (await signCount()) === before && view4.r.notice === null, view4.ok ? view4.r.rows.map((x) => x.state) : view4);
    check('...and it asked the host for logs only (no copy)', hostReqs().length > 0 && !hostReqs().some((x) => /\/copy\//.test(x)), hostReqs());

    // ---- removing from the list -------------------------------------------------------------------------------------------------------------
    phase = 'M';
    outside.length = 0;
    r = await keoCall(frame, 'cx.remove', { address: 'http://' + H.host + '/c/NOTHERE/' });
    check('removing one needs no question and says it was on the list; nothing was sent anywhere', r.ok && eq(r.r, { removed: true, address: H.host + '/c/nothere' }) && !(await questionUp()) && hostReqs().length === 0, r);
    r = await keoCall(frame, 'cx.remove', { address: H.host + '/c/nothere' });
    check('removing it again says it was not there', r.ok && r.r.removed === false, r);
    r = await keoCall(frame, 'cx.remove', { address: 'maya@example.com' });
    check('a bad address is refused here too', r.ok === false && /webID/.test(r.e), r);
    const view5 = await keoCall(frame, 'cx.list');
    check('the next reading is a new one (the list changed) and lacks the removed one; the keys already held stay', view5.ok && view5.r.rows.map((x) => x.name).join() === 'vault,shut,plain,stranger' && view5.r.checkedAt !== view4.r.checkedAt && Object.keys(await keysOf(cxOf.vault)).length === 3, view5.r && view5.r.rows.map((x) => x.name));

    // ---- the opening twice at once; signing out and in again; a notice with nothing known --------------------------------------------------------
    // These close four gaps a breakage run found (2026-12-03): approving twice at once, the earlier screen surviving a sign-out, and cx.notice not starting a reading.
    phase = 'P';
    before = await signCount();
    const twice = await inPage(page, () => { const a = window.keoIdentity.approveGroupKeys(), b = window.keoIdentity.approveGroupKeys(); return Promise.allSettled([a, b]).then((x) => x.map((o) => o.status === 'fulfilled' ? 'ok' : o.reason.message)); });
    check('the opening started twice at once runs once: the second is refused in words, and the authenticator was asked ONCE', twice.ok && twice.r[0] === 'ok' && /already being asked/.test(twice.r[1]) && (await signCount()) - before === 1, [twice, (await signCount()) - before]);
    before = await signCount();
    const third = await inPage(page, () => window.keoIdentity.approveGroupKeys().then(() => 'ok', (e) => e.message));
    check('...and once the first has finished the next one runs (the guard lets go)', third.ok && third.r === 'ok' && (await signCount()) - before === 1, [third, (await signCount()) - before]);
    // the status the screen holds belongs to the session that read it
    const viewP = await keoCall(frame, 'cx.list');
    check('(setup) the screen has a reading to lose', viewP.ok && typeof viewP.r.checkedAt === 'string' && viewP.r.rows.length === 4, viewP);
    await page.evaluate(() => window.keoIdentity.signOut());
    const reIn = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => !!o.session), DID);
    check('(setup) the same identity signs in again', reIn.ok && reIn.r === true, reIn);
    const cold = await keoCall(frame, 'cx.notice');
    check('after signing out and in again the earlier status is gone: cx.notice answers with no notice and no time of reading, though the earlier one was a few seconds old', cold.ok && cold.r && cold.r.notice === null && cold.r.checkedAt === null, cold);
    let warm = null;
    for (let i = 0; i < 60; i++) { await sleep(250); warm = await keoCall(frame, 'cx.notice'); if (warm.ok && warm.r && warm.r.checkedAt) break; }
    check('...and that call started a reading of the hosts in the background: a later cx.notice, with no cx.list between, has a new time of reading', warm.ok && !!warm.r && !!warm.r.checkedAt && warm.r.checkedAt !== viewP.r.checkedAt, [warm, viewP.r.checkedAt]);

    // ---- a host that has gone ---------------------------------------------------------------------------------------------------------------
    phase = 'N';
    await H.close(); toClose.splice(toClose.indexOf(H), 1);
    await sleep(15500);
    const view6 = await keoCall(frame, 'cx.list');
    check('with the host gone every row says the host could not be reached, in words, and the call still answers', view6.ok && view6.r.rows.length === 4 && view6.r.rows.every((x) => x.state === 'unreachable' && x.text.length > 10), view6);
    check('...the keys held are as they were, and no notice is made out of it', Object.keys(await keysOf(cxOf.vault)).length === 3 && view6.r.notice === null);

    // ---- the world frame has none of it, and signing out forgets the screen ---------------------------------------------------------------
    phase = 'O';
    check('the world frame has no code of the screen, the list or the keys', await frame.evaluate(() => ['keoCxView', 'keoCxViewLogic', 'keoCxList', 'keoCxOpen', 'keoEpochKeys', 'keoIdentity'].every((n) => typeof window[n] === 'undefined')));
    const ops = await frame.evaluate(() => Promise.all(['cx.keys', 'cx.report', 'cx.get', 'cx.open', 'cxview.list'].map((op) => window.keo.call(op, {}, 5000).then(() => 'answered', (e) => e.message))));
    check('an op the table does not have is refused (nothing named like a key, a report or an opening)', ops.every((m) => m !== 'answered' && /unknown op/.test(m)), ops);
    // A session that ends while the passkey prompt is up. The situation is made by a wrapper that, on the FIRST credentials.get only, signs out and makes and signs
    // in a different identity before the real prompt is given to the authenticator (the wrapper is removed the moment it is called, so the second identity's own
    // prompts are not touched). The wrapper changes nothing about the answer the authenticator gives: it only makes time pass in the way a slow prompt would.
    phase = 'Q';
    before = await signCount(); outside.length = 0;
    const ended = await inPage(page, async () => {
      const orig = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = async function (o) {
        delete navigator.credentials.get;
        await window.keoIdentity.signOut();
        await window.keoIdentity.create({ label: 'Other' });
        return orig(o);
      };
      try { await window.keoIdentity.approveGroupKeys(); return { msg: 'opened' }; }
      catch (e) { return { msg: e.message }; }
      finally { delete navigator.credentials.get; }
    });
    const nowWho = await inPage(page, () => { const s = window.keoIdentity.sessionWorldKey(); return s && s.did; });
    check('(setup) the session really changed while the prompt was up: another identity is signed in', nowWho.ok && /^did:keo:/.test(nowWho.r) && nowWho.r !== DID, [nowWho, DID]);
    check('an approval whose session ended during the passkey prompt is refused in words, and nothing was opened or fetched for whoever is signed in now', ended.ok && ended.r.msg === 'The session ended while your passkey was being asked for, so no keys were opened.' && hostReqs().length === 0, [ended, hostReqs()]);
    await page.evaluate(() => window.keoIdentity.signOut());
    const afterOut = await keoCall(frame, 'cx.list'), noticeOut = await keoCall(frame, 'cx.notice');
    check('after signing out cx.list is refused and cx.notice answers nothing: the status of the earlier session is not shown to whoever signs in next', afterOut.ok === false && /Sign in/.test(afterOut.e) && noticeOut.ok && noticeOut.r === null, [afterOut, noticeOut]);

    phase = 'end';
    const unload = errors.filter((e) => /Blocked attempt to show a 'beforeunload' confirmation/.test(e));
    const hostGone = errors.filter((e) => /ERR_CONNECTION_REFUSED|Failed to fetch|net::/.test(e));
    const other = errors.filter((e) => !world(e) && unload.indexOf(e) < 0 && hostGone.indexOf(e) < 0);
    check('the page raised no error beyond the browser\'s own report of the host that was shut down', other.length === 0, other.slice(0, 5));
    note('console lines about the host that was shut down: ' + hostGone.length + '; requests from other frames (the world): ' + worldSide.length);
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
