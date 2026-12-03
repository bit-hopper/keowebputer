// Opening a person's pending group keys at sign-in when the host is reached over HTTPS under a made-up domain name, in real (not --dev) mode.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxopen-https-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run (a reused profile keeps an old identity and an old list). Port 443 on 127.0.0.1 must be free.
// WHAT THIS IS: the same sign-in step as tests/keo-cxopen-wire-test.js (shell/keo-identity.js signIn -> startGroupKeys, over keoCxList, keoCxOpen, keoHostClient.readConstellation,
// keo-epoch.js and keoEpochKeys), but against a real keo-server started WITHOUT --dev under the name keo-test.example (its rate limits, its address guard and its rule that
// a statement names an https origin are on), behind a small TLS proxy this script runs on 127.0.0.1:443 with a throwaway certificate made by openssl. The browser maps
// keo-test.example to 127.0.0.1 and trusts that ONE key (by its hash), so every request the page makes for the group keys is a real https request to a name on the standard
// port that a TLS handshake must pass. The groups are made in Node by other people from real identity logs and put on the host over the host's own plain port (the
// statements name the https origin, as a real person's would). One group is OPEN and PRIVATE: a person with a mail key joins it, a person with none is refused by the host
// with the sentence the shell uses, and the page's identity is added by the owner and opens the key made for it.
// Parts:
//   A  the shell accepts the name; the host is in real mode, its origin is https
//   B  the groups on the host: a closed private one with three key changes (create, add, remove), an open private one (a join with a key taken, a join with no key refused over the wire)
//   C  the page signs in and opens the copies over https: the keys equal the ones Node made, every request of the page went to https://NAME and was a GET, the TLS proxy carried them,
//      the host counted no POST from the page
//   D  the CONTROL: a second browser that does not trust the test's key. Its sign-in still works, its report says the host could not be reached (not "no such group"), it holds no key,
//      and the host saw no request from it. Without this part a pass could mean the proxy was not in the way at all.
// NOT shown: a real domain, a real certificate authority, DNS, a real network, a real authenticator (a virtual one answers), a mirror, a host anyone else can reach, the desktop build.
// The browser is told to trust the test's key, which a person's browser would not: that is the part of "a real https host" that stays unchecked.
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const cp = require('child_process');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxopen-https-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js');
const F = require('./cxlog-fixtures.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const NAME = 'keo-test.example';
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
// a call inside the shell page that never throws into the test: { ok, r } or { ok: false, e }
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const limited = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' did not finish in ' + ms / 1000 + ' s')), ms))]);

// the throwaway certificate, and the hash of its public key (what the browser is told to trust)
function makeCert(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  const run = (cmd, args, input) => cp.spawnSync(cmd, args, { encoding: 'buffer', input, env: Object.assign({}, process.env, { MSYS_NO_PATHCONV: '1' }) });
  const r = run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=' + NAME, '-addext', 'subjectAltName=DNS:' + NAME]);
  if (r.status !== 0) throw new Error('openssl could not make the certificate: ' + String(r.stderr || r.error));
  const pub = run('openssl', ['x509', '-in', cert, '-pubkey', '-noout']);
  const der = run('openssl', ['pkey', '-pubin', '-outform', 'der'], pub.stdout);
  if (pub.status !== 0 || der.status !== 0) throw new Error('openssl could not read the key: ' + String(pub.stderr || der.stderr));
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), spki: require('crypto').createHash('sha256').update(der.stdout).digest('base64') };
}
// the TLS proxy: terminates TLS on 127.0.0.1:443 and forwards to the host's plain http port, naming the client in X-Forwarded-For
function proxyTo(port, tls, log) {
  const srv = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
    log.push(req.method + ' ' + req.url);
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: Object.assign({}, req.headers, { 'x-forwarded-for': req.socket.remoteAddress }) }, (ur) => { res.writeHead(ur.statusCode, ur.headers); ur.pipe(res); });
    up.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  return new Promise((res, rej) => { srv.once('error', rej); srv.listen(443, '127.0.0.1', () => res(srv)); });
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + ', virtual authenticator; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  const tls = makeCert(path.join(WORK, 'cxh-tls-' + process.pid));
  const H = await start({ dataDir: path.join(WORK, 'cxh-host-' + process.pid), host: NAME, dev: false, trustProxy: true, port: 0 });
  const seen = []; let hostPosts = 0; H.server.on('request', (req) => { if (req.method === 'POST') hostPosts++; });
  let proxy;
  try { proxy = await proxyTo(H.port, tls, seen); }
  catch (e) { await H.close().catch(() => {}); console.log('FATAL cannot listen on 127.0.0.1:443: ' + e.message + ' (is something else using the port?)'); process.exit(2); }
  note('host ' + H.host + ' (' + H.origin + ') in real mode, backend on port ' + H.port + ', TLS proxy on 127.0.0.1:443');
  const launch = (tag, trust) => chromium.launchPersistentContext(path.join(WORK, 'cxh-profile-' + tag + '-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP ' + NAME + ' 127.0.0.1'].concat(trust ? ['--ignore-certificate-errors-spki-list=' + tls.spki] : []) }, headless ? { channel: 'chromium' } : {}));
  // a browser with a virtual authenticator, the page at start.html, and the list of every request the shell page itself made (not the world frame, not the extension)
  async function session(ctx) {
    await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
    const out = [];
    ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) out.push(r.method() + ' ' + u); });
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    await waitForGate(page);
    await page.bringToFront();
    return { page, out };
  }
  const makeIdentity = async (page, label) => {
    const made = await limited(inPage(page, (l) => window.keoIdentity.create({ label: l }).then((x) => ({ did: x.did })), label), 150000, 'create');
    if (!made.ok) throw new Error('create failed: ' + made.e);
    return made.r.did;
  };
  const signInAgain = async (page, did) => {
    await page.evaluate(() => window.keoIdentity.signOut());
    const r = await limited(inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session, groupKeys: o.groupKeys })), did), 150000, 'sign-in');
    const rep = await limited(inPage(page, () => window.keoIdentity.whenGroupKeys()), 90000, 'the opening');
    return { r, rep };
  };
  // the keys themselves ({ epoch: hex }), not the { ok, r } wrapper inPage answers with
  const keysOf = async (page, space) => {
    const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
    return o.ok ? o.r : { error: o.e };
  };
  const ctx = await launch('a', true);
  let ctx2 = null;
  try {
    const { page, out } = await session(ctx);

    // ---- A -----------------------------------------------------------------------------------------------------------------------------
    phase = 'A rules';
    const rules = await inPage(page, () => ({ hostErr: window.keoHostClient.hostError('keo-test.example'), origin: window.keoHostClient.originOf('keo-test.example') }));
    check('the shell accepts the name and builds an https origin for it', rules.ok && rules.r.hostErr === null && rules.r.origin === 'https://' + NAME, rules);
    check('the host is in real mode: it answers for the name and its origin is https', H.host === NAME && H.origin === 'https://' + NAME, [H.host, H.origin]);

    const DID = await makeIdentity(page, 'Https group keys');
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), DID);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- B: the groups, made in Node by other people and put on the host's own port ----------------------------------------------------------
    phase = 'B groups';
    const origin = H.origin;     // what the statements name: the host's https origin, as a real person's would
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception'], ['Z', 'inception'], ['K', 'inception'], ['N', 'none']]) people[n] = await F.makePerson(k);
    const { O, E, Z, K, N } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const send = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      const res = await fetch(H.url + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (res.ok && j && j.ok && type === 'genesis') cxOf[name] = id;
      return { status: res.status, j, id };
    };
    const post = async (name, P, type, body, copies) => { const r = await send(name, P, type, body, copies); if (!(r.status === 200 && r.j && r.j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(r.j)); return r.id; };
    const all = Object.assign({ Q: Q }, people);
    const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(all).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    // 'vault' (invitation only): 1 create (O, Q, E); Z comes in, 2 add Z; E is taken out, 3 remove (O, Q, Z)
    await post('vault', O, 'genesis', { name: 'vault', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('vault', O, 'member-add', { did: Q.did }); await post('vault', O, 'member-add', { did: E.did });
    const m1 = await ep.makeEpoch({ space: cxOf.vault, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const e1 = await post('vault', O, 'epoch', m1.body, m1.copies);
    await post('vault', O, 'member-add', { did: Z.did });
    const m2 = await ep.makeEpoch({ space: cxOf.vault, epoch: 2, prev: e1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([Z.did]) });
    const e2 = await post('vault', O, 'epoch', m2.body, m2.copies);
    await post('vault', O, 'member-remove', { did: E.did });
    const m3 = await ep.makeEpoch({ space: cxOf.vault, epoch: 3, prev: e2, reason: 'remove', history: false, recipients: sealTo([O.did, Q.did, Z.did]) });
    await post('vault', O, 'epoch', m3.body, m3.copies);
    // 'club' (open and private): K joins on their own with a mail key; N has none and is refused by the host; the owner adds the page's identity; one key change for the three
    await post('club', O, 'genesis', { name: 'club', host: H.host, policy: { join: 'open', sealed: true } });
    const kJoin = await send('club', K, 'member-join', {});
    const nJoin = await send('club', N, 'member-join', {});
    // checked here, before anything else is built on it: a join the host wrongly took would only show later as a key change the host refuses
    const afterJoins = (await (await fetch(H.url + '/c/club')).json()).seq;
    check('a person with a mail key joins the open private group', kJoin.status === 200 && kJoin.j && kJoin.j.ok === true, kJoin);
    check('a person with none is refused by the real host, in the words the shell uses, and takes no place in the log (genesis and one join: 2 entries)', nJoin.status !== 200 && nJoin.j && nJoin.j.ok === false && /mail key published/.test(nJoin.j.error || '') && afterJoins === 2, [nJoin, afterJoins]);
    await post('club', O, 'member-add', { did: Q.did });
    const c1 = await ep.makeEpoch({ space: cxOf.club, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, K.did, Q.did]) });
    await post('club', O, 'epoch', c1.body, c1.copies);
    const seqOf = async (n) => (await (await fetch(H.url + '/c/' + n)).json()).seq;
    check('(setup) the real host took "vault" (8 entries) and "club" (genesis, one join, one add, one key change: 4), from real identity logs', (await seqOf('vault')) === 8 && (await seqOf('club')) === 4, [await seqOf('vault'), await seqOf('club')]);
    const want = { vault: { 1: hex(m1.key), 2: hex(m2.key), 3: hex(m3.key) }, club: { 1: hex(c1.key) } };

    // ---- C: sign in, and the keys are opened over https --------------------------------------------------------------------------------------
    phase = 'C opening over https';
    const added = await inPage(page, async (h) => { const o = []; for (const n of ['vault', 'club', 'nothere']) o.push(await window.keoCxList.add({ host: h, name: n })); return o; }, NAME);
    check('the groups are put on the list under the https host\'s name', added.ok && eq(added.r, [true, true, true]), added);
    out.length = 0; seen.length = 0; const postsBefore = hostPosts;
    const s = await signInAgain(page, DID);
    check('signing in works, and the answer says only that opening started', s.r.ok && s.r.r.session === true && eq(s.r.r.groupKeys, { started: true }), s.r);
    const rep = s.rep.ok && s.rep.r;
    check('the opening finished with a report and no error', !!rep && rep.state === 'done' && rep.error === null && rep.report && rep.report.stopped === false && rep.report.groups.length === 3, s.rep);
    const g = (n) => rep && rep.report.groups.find((x) => x.name === n);
    const states = (n) => g(n) && g(n).epochs.map((e) => e.state);
    check('"vault": opened from this person\'s copy, followed, opened from the copy after the removal', eq(states('vault'), ['opened', 'reached', 'opened']) && g('vault').state === 'ok', g('vault'));
    check('"club": the key change for the three (the joiner, the one added, the owner) is opened from this person\'s copy', eq(states('club'), ['opened']) && g('club').state === 'ok', g('club'));
    check('"nothere": the host does not hold it, told apart from a host that cannot be reached', g('nothere') && g('nothere').state === 'unreachable' && g('nothere').notFound === true, g('nothere'));
    const kv = await keysOf(page, cxOf.vault), kc = await keysOf(page, cxOf.club);
    check('the page holds the keys of "vault" 1, 2 and 3, each the key Node made for that key change', eq(kv, want.vault), kv);
    check('...and of "club" the one key Node made', eq(kc, want.club), kc);
    const rx = new RegExp('^(GET|OPTIONS) https://' + NAME.replace(/\./g, '\\.') + '/');
    check('every request the shell page made went to https://' + NAME + ' and was a GET (none to plain http, none straight to the backend\'s port, no POST)', out.length > 0 && out.every((x) => rx.test(x)), out.slice(0, 8));
    check('...the log and a copy were fetched for each key change that was sealed to this person (3 copies: vault 1 and 3 and club 1, none for the follow)', (() => { const cp2 = out.filter((x) => /\/copy\//.test(x)); return cp2.length === 3; })(), out);
    check('the TLS proxy carried those requests, and the host counted no POST from the page', seen.length >= out.length && seen.every((x) => /^(GET|OPTIONS) /.test(x)) && hostPosts === postsBefore, { seen: seen.slice(0, 6), posts: hostPosts - postsBefore });
    await ctx.close().catch(() => {});

    // ---- D: the control, a browser that does not trust the key ---------------------------------------------------------------------------------
    phase = 'D control: a browser that does not trust the key';
    ctx2 = await launch('b', false);
    const s2 = await session(ctx2);
    const DID2 = await makeIdentity(s2.page, 'Https control');
    const l2 = await inPage(s2.page, (h) => window.keoCxList.add({ host: h, name: 'vault' }), NAME);
    check('(setup) a second identity lists the same group', l2.ok && l2.r === true, l2);
    const seenBefore = seen.length, postsBefore2 = hostPosts; s2.out.length = 0;
    const t2 = await signInAgain(s2.page, DID2);
    check('signing in is not stopped by a host that cannot be reached', t2.r.ok && t2.r.r.session === true && eq(t2.r.r.groupKeys, { started: true }), t2.r);
    const rep2 = t2.rep.ok && t2.rep.r, g2 = rep2 && rep2.report && rep2.report.groups[0];
    note('what the control report said: ' + JSON.stringify(g2 && { state: g2.state, notFound: g2.notFound, error: g2.error }));
    check('the report says the host could not be reached, in words, and does not say there is no such group', !!g2 && g2.state === 'unreachable' && g2.notFound !== true && typeof g2.error === 'string' && /reach|connect|network/i.test(g2.error), g2);
    check('...it holds no key of the group, and the host saw no request at all from it', eq(await keysOf(s2.page, cxOf.vault), {}) && seen.length === seenBefore && hostPosts === postsBefore2, { more: seen.length - seenBefore });
    check('...the page did try over https (its requests are https ones that failed), and sent nothing to plain http', s2.out.length > 0 && s2.out.every((x) => /^(GET|OPTIONS) https:\/\//.test(x)), s2.out.slice(0, 6));
    check('no page error in either browser', errors.length === 0, errors.slice(0, 4));
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
  } finally {
    await ctx.close().catch(() => {}); if (ctx2) await ctx2.close().catch(() => {});
    await new Promise((r) => proxy.close(() => r())); await H.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'DONE') + ': ' + passed + ' passed, ' + failed + ' failed (virtual authenticator' + (headless ? ', headless' : ', headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
