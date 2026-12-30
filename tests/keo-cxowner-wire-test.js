// MORE THAN ONE OWNER, and an owner or an admin of a cluster whose owners left the constellation it belongs to, IN THE SHELL PAGE through the real bridge (ops cx.owner and
// cx.takeover, and cx.left.renew for an owner who left; shell/keo-cxwrite.js makeOwner and takeOver, keo-cxleft.js leftOf) against a REAL keo-server on a loopback port (its own
// code, in this process, so the test can read the host's table of owners) and a virtual authenticator. No screen draws these yet, so the world frame is asked by `keo.call`; the
// shell's own question is answered by REAL clicks.
// What it shows: nothing is sent or asked for what can be refused in words (a bad address, a person not in the cluster, one who is already an owner, an owner still in the parent when
// an admin asks to take over); a "No" sends nothing; a "Yes" sends ONE owner-add and the host's own table then holds the person as an owner, who can then act as one (the host takes
// an owner-add from them); two owners of a private cluster leave its parent and are taken off its list by the page, as an owner, with a fresh key, in the order removal, removal, key
// change; an admin of a cluster whose only owner was taken out of its parent by the parent's owner makes herself an owner (the host takes it, its table then holds her); no DID is in
// any answer or question; nothing is asked of a host but the test's own.
// NOT shown: a real authenticator, a headed run, an admin who is not the owner using cx.left.renew, the 8-owner cap through the page (tests/keo-cxleft-test.js shows it with stand-ins and
// keo-server tests/owners.test.js against the host), a self-leave of the parent refused by the host (no shell op leaves a constellation yet), a screen.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxowner-wire-test.js <repo root> <package folder> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
const fs = require('fs');
const net = require('net');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxowner-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 15000)) return v; await sleep(250); } }
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-cxwrite.js', 'keo-cxleft.js', 'keo-cxstate.js', 'keo-hostclient.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const hostPort = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const H = await start({ dataDir: path.join(WORK, 'ow-host-' + process.pid), dev: true, port: hostPort });
  const origin = 'http://' + H.host;
  const toClose = [H];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'ow-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) outside.push(r.method() + ' ' + u); });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page);
    const ask = async (yes) => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const questionText = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return e && !e.hidden ? { text: e.textContent, yes: (e.querySelector('button[data-ans="yes"]') || {}).textContent, no: (e.querySelector('button[data-ans="no"]') || {}).textContent } : null; });
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const hostPosts = () => outside.filter((x) => x.indexOf(origin) >= 0 && /^POST /.test(x)).length;

    // ---- setup: the page makes a private constellation, plaza, and a private cluster of it, studio; two members made in Node join both -------------------
    phase = 'B';
    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did), made);
    const ME = made.r.did;
    frame = worldFrame(page);
    for (let i = 0; i < 100 && !(await frame.evaluate(() => !!(window.$world && window.keo)).catch(() => false)); i++) await sleep(300);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    let p1 = keoCall(frame, 'cx.create', { name: 'plaza', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the private constellation plaza', r.ok && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/plaza', name: 'studio', join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the private cluster studio of plaza', r.ok && r.r.keyed === true, r);
    const people = {}; for (const n of ['E', 'S', 'Z', 'X', 'O', 'N']) people[n] = await F.makePerson('inception');
    const { E, S, Z, X, O, N } = people;
    const certs = {}; for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const sum = async (n) => (await fetch(origin + '/c/' + n)).json();
    const cxPlaza = (await sum('plaza')).cx, cxStudio = (await sum('studio')).cx;
    const cxIds = { plaza: cxPlaza, studio: cxStudio };
    const post = async (P, name, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxIds[name], type, body }, { time: Date.now() });
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (type === 'genesis' && res.ok && j && j.ok) cxIds[name] = j.cx || (await sum(name)).cx;
      return { ok: !!(res.ok && j && j.ok), j };
    };
    const must = async (P, name, type, body) => { const x = await post(P, name, type, body); if (!x.ok) throw new Error('the host refused ' + type + ': ' + JSON.stringify(x.j)); return x; };
    const log = async (name, after) => (await (await fetch(origin + '/c/' + name + '/log?after=' + (after || 0) + '&limit=200')).json()).entries.map((e) => ({ seq: e.receipt && e.receipt.seq, type: e.msg.hello.type, body: e.msg.hello.body }));
    const owners = (name) => H.store.ownerList(cxIds[name]).slice().sort();
    for (const P of [E, S, Z, X]) await must(P, 'plaza', 'member-join', {});
    for (const P of [E, S, Z]) await must(P, 'studio', 'member-join', {});
    await sleep(500);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/studio' }); await ask(true); r = await p1;
    check('(setup) the page gives studio\'s key to the three who joined', r.ok && r.r.reason === 'add' && r.r.people === 3, r);
    check('(setup) studio has one owner, the page\'s person', eq(owners('studio'), [ME]), owners('studio'));
    errors.length = 0;
    const ADDR = H.host + '/c/studio';
    const noDid = (x) => !/did:keo/.test(JSON.stringify(x));

    // ---- what is refused before any question ---------------------------------------------------------------------------------------------------------------
    phase = 'C';
    let posts0 = hostPosts(), signs0 = await signCount();
    for (const [label, args, re] of [
      ['an address that is not one', { address: 'nonsense', did: E.did }, /address|not a/i],
      ['a constellation the host does not hold', { address: H.host + '/c/nothing', did: E.did }, /no constellation named nothing/],
      ['no person', { address: ADDR }, /not somebody who can be made an owner/],
      ['something that is not an identity', { address: ADDR, did: 'nobody' }, /not somebody who can be made an owner/],
      ['somebody who is not in studio', { address: ADDR, did: X.did }, /not in /],
      ['the person who already is an owner', { address: ADDR, did: ME }, /already an owner/]
    ]) {
      const x = await keoCall(frame, 'cx.owner', args);
      check('cx.owner for ' + label + ' is refused in words, with no question', !x.ok && re.test(x.e) && !(await questionUp()), x);
    }
    check('nothing was sent and no passkey was asked for any of them', hostPosts() === posts0 && (await signCount()) === signs0, [hostPosts(), posts0]);

    // ---- an owner makes another: a No, then a Yes -----------------------------------------------------------------------------------------------------------
    phase = 'D';
    const before = await log('studio');
    p1 = keoCall(frame, 'cx.owner', { address: ADDR, did: E.did });
    let q = await until(async () => await questionText(), 15000);
    check('a real call raises the SHELL\'s own question, with Make co-owner and Cancel (the words say co-owner; the old button word is gone)', !!q && (q.yes || '').trim() === 'Make co-owner' && /Cancel/.test(q.no || ''), q);
    check('the question says co-owner in its title and its sentences (it makes somebody "a co-owner of studio", "A co-owner cannot be made an ordinary member again", "If you did not just press Make co-owner") and no longer says "an owner of studio" or "press Make owner"', !!q && /a co-owner of /.test(q.text) && /Make [^?]* a co-owner of /.test(q.text) && /If you did not just press Make co-owner, press Cancel/.test(q.text) && /A co-owner cannot be made an ordinary member again from here/.test(q.text) && !/an owner of studio|press Make owner|An owner cannot be made/.test(q.text), q && q.text.slice(0, 600));
    check('it names the cluster and the host, says what an owner can do and that the key does not change, and holds no identity', !!q && q.text.indexOf(ADDR) >= 0 && /An owner can add and take off/.test(q.text) && /Nothing about the key changes/.test(q.text) && /took off|take another owner off once that owner has left plaza/.test(q.text) && noDid(q), q && q.text.slice(0, 500));
    await ask(false); r = await p1;
    check('a No is said in the shell\'s words and sends nothing', !r.ok && /not confirmed/.test(r.e) && eq(await log('studio'), before) && eq(owners('studio'), [ME]), r);
    await sleep(10500);   // the shell refuses a second question for ten seconds after a No
    const signsD = await signCount(), postsD = hostPosts();
    p1 = keoCall(frame, 'cx.owner', { address: ADDR, did: E.did }); await ask(true); r = await p1;
    check('a Yes makes the answer { address, name } with no identity', r.ok && r.r.address === ADDR && typeof r.r.name === 'string' && noDid(r.r), r);
    const after = await log('studio');
    check('the host took exactly one more event in studio: an owner-add for E', after.length === before.length + 1 && after[after.length - 1].type === 'owner-add' && after[after.length - 1].body.did === E.did && eq(Object.keys(after[after.length - 1].body), ['did']), after.slice(before.length));
    check('the host\'s own table now holds E as an owner next to the page\'s person', eq(owners('studio'), [ME, E.did].sort()), owners('studio'));
    check('one POST was sent and the authenticator was asked ' + ((await signCount()) - signsD) + ' time(s)', hostPosts() - postsD === 1, [hostPosts() - postsD, (await signCount()) - signsD]);
    console.log('NOTE the authenticator was asked ' + ((await signCount()) - signsD) + ' time(s) for the owner-add');
    const again = await keoCall(frame, 'cx.owner', { address: ADDR, did: E.did });
    check('asking again for E is refused in words before any question', !again.ok && /already an owner/.test(again.e) && !(await questionUp()), again);
    const byE = await post(E, 'studio', 'owner-add', { did: S.did });
    check('E, an owner now, makes S an owner: the host takes it from E', byE.ok && eq(owners('studio'), [ME, E.did, S.did].sort()), byE.j);

    const zOut = await post(Z, 'plaza', 'member-remove', { did: Z.did });
    check('Z, an ordinary member of studio, leaves plaza: the host takes it (Z owns nothing)', zOut.ok, zOut.j);
    const noZ = await keoCall(frame, 'cx.owner', { address: ADDR, did: Z.did });
    check('cx.owner for a member of studio who is out of plaza is refused in words, with no question', !noZ.ok && /Only people in plaza may be made owners of studio/.test(noZ.e) && !(await questionUp()), noZ);

    // ---- two owners leave the parent; the page, an owner, takes them off and makes the key again -------------------------------------------------------------------
    phase = 'E';
    const out1 = await post(E, 'plaza', 'member-remove', { did: E.did }), out2 = await post(S, 'plaza', 'member-remove', { did: S.did });
    check('E and S, owners of studio, leave plaza: the host takes it, because the page owns studio too and is still in plaza', out1.ok && out2.ok, [out1.j, out2.j]);
    await page.evaluate(() => window.keoCxLeft.scan(true));
    const left = (await keoCall(frame, 'cx.left')).r;
    check('the shell now reports studio with three people to take off, and no person in the answer', left.clusters.length === 1 && left.clusters[0].address === ADDR && left.clusters[0].count === 3 && left.clusters[0].more === 0 && noDid(left), left);
    const beforeE = await log('studio'), signsE = await signCount(), postsE = hostPosts();
    p1 = keoCall(frame, 'cx.left.renew', { address: ADDR });
    q = await until(async () => await questionText(), 15000);
    check('the question says three left plaza, that two of them are owners of studio and that the person is an owner too', !!q && /Take 3 people off/.test(q.text) && /2 of them are owners of studio/.test(q.text) && /you are an owner too/.test(q.text) && noDid(q), q && q.text.slice(0, 600));
    await ask(true); r = await p1;
    check('a Yes takes all three off and makes the key again', r.ok && r.r.removed === 3 && r.r.keyed === true && r.r.problem === null, r);
    const fresh = (await log('studio')).slice(beforeE.length);
    check('the host took four events in this order: three removals, a key change', eq(fresh.map((x) => x.type), ['member-remove', 'member-remove', 'member-remove', 'epoch']), fresh.map((x) => x.type));
    check('the removals name E, S and Z', eq(fresh.slice(0, 3).map((x) => x.body.did).sort(), [E.did, S.did, Z.did].sort()), fresh.slice(0, 3).map((x) => x.body.did));
    check('the host\'s table holds only the page\'s person as an owner now', eq(owners('studio'), [ME]), owners('studio'));
    check('the key change is a fresh key for exactly the one person left', fresh[3] && fresh[3].body.reason === 'remove' && fresh[3].body.members.count === 1, fresh[3] && fresh[3].body);
    console.log('NOTE the owner renewal sent ' + (hostPosts() - postsE) + ' POSTs and asked the authenticator ' + ((await signCount()) - signsE) + ' time(s)');
    const gone = await keoCall(frame, 'cx.left.renew', { address: ADDR });
    check('asking again when nobody is left is refused in words before any question', !gone.ok && /Nobody who has left plaza/.test(gone.e) && !(await questionUp()), gone);

    // ---- an admin takes over a cluster whose only owner was taken out of its parent by the parent's owner ---------------------------------------------------------
    phase = 'F';
    await must(O, 'hub2', 'genesis', { name: 'hub2', host: H.host, policy: { join: 'open' } });
    await must(O, 'hub2', 'member-add', { did: N.did, role: 'admin' });
    p1 = keoCall(frame, 'cx.join', { address: H.host + '/c/hub2' }); await ask(true); r = await p1;
    check('(setup) the page joins hub2, a plain constellation of O\'s, as a member', r.ok, r);
    await must(N, 'club', 'genesis', { name: 'club', host: H.host, policy: { join: 'invite' }, parent: 'hub2' });
    await must(N, 'club', 'member-add', { did: ME, role: 'admin' });
    check('(setup) N, an admin of hub2, made the cluster club and put the page\'s person in it as an admin; N is its only owner', eq(owners('club'), [N.did]) && (await sum('club')).members === 2, owners('club'));
    const CADDR = H.host + '/c/club';
    const byAdmin = await keoCall(frame, 'cx.owner', { address: CADDR, did: N.did });
    check('cx.owner by an admin of club is refused in words, with no question: only an owner makes an owner', !byAdmin.ok && /Only an owner of /.test(byAdmin.e) && !(await questionUp()), byAdmin);
    for (const [label, args, re] of [
      ['an owner still in the parent', { address: CADDR }, /still has an owner in hub2\. Ask them/],
      ['a constellation that is not a cluster', { address: H.host + '/c/hub2' }, /not a cluster/],
      ['an address that is not one', { address: 'nonsense' }, /address|not a/i]
    ]) {
      const x = await keoCall(frame, 'cx.takeover', args);
      check('cx.takeover for ' + label + ' is refused in words, with no question', !x.ok && re.test(x.e) && !(await questionUp()), x);
    }
    check('nothing was sent for those: the log of club holds no owner-add', (await log('club')).filter((x) => x.type === 'owner-add').length === 0 && !(await questionUp()));
    const rm = await post(O, 'hub2', 'member-remove', { did: N.did });
    check('(setup) O, the owner of hub2, takes N out of hub2: the host takes it', rm.ok && (await sum('hub2')).members === 2, rm.j);
    const beforeC = await log('club'), signsF = await signCount(), postsF = hostPosts();
    p1 = keoCall(frame, 'cx.takeover', { address: CADDR });
    q = await until(async () => await questionText(), 15000);
    check('the shell\'s own question, with Take over and Cancel, names the cluster and the constellation its owner left, and does not promise a new key when the cluster is not private', !!q && /Take over/.test(q.yes || '') && /Cancel/.test(q.no || '') && q.text.indexOf(CADDR) >= 0 && /has left hub2/.test(q.text) && !/make its key again/.test(q.text) && noDid(q), q && q.text.slice(0, 600));
    await ask(false); r = await p1;
    check('a No is said in the shell\'s words and sends nothing', !r.ok && /not confirmed/.test(r.e) && eq(await log('club'), beforeC) && eq(owners('club'), [N.did]), r);
    await sleep(10500);
    p1 = keoCall(frame, 'cx.takeover', { address: CADDR }); await ask(true); r = await p1;
    check('a Yes answers { address } and nothing else', r.ok && eq(r.r, { address: CADDR }), r);
    const afterC = await log('club');
    check('the host took exactly one more event in club: an owner-add naming the page\'s person', afterC.length === beforeC.length + 1 && afterC[afterC.length - 1].type === 'owner-add' && afterC[afterC.length - 1].body.did === ME, afterC.slice(beforeC.length));
    check('the table of the host holds the page\'s person as an owner next to N, who left', eq(owners('club'), [N.did, ME].sort()), owners('club'));
    console.log('NOTE the takeover sent ' + (hostPosts() - postsF) + ' POST(s) and asked the authenticator ' + ((await signCount()) - signsF) + ' time(s)');
    const twice = await keoCall(frame, 'cx.takeover', { address: CADDR });
    check('a second takeover is refused in words before any question: she is an owner now', !twice.ok && /already an owner/.test(twice.e) && !(await questionUp()), twice);
    check('the world raised no error', errors.length === 0, errors.slice(0, 3));
    check('the page asked nothing of any host but the test\'s own', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(registrar.host) >= 0 || /start\.html/.test(x)), outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(registrar.host) < 0).slice(0, 3));
  } finally {
    await ctx.close().catch(() => {});
    for (const c of toClose) { try { await c.close(); } catch (e) { /* closed */ } }
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
