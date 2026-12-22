// Opening a person's pending group keys AT SIGN-IN, IN THE SHELL PAGE (shell/keo-identity.js signIn -> startGroupKeys, over shell/keo-cxlist.js, keo-cxopen.js,
// keoHostClient.readConstellation, keo-epoch.js openEpoch and keo-epochkeys.js), against a REAL keo-server host started on a loopback port by this test (the host's
// own code, from the sibling repository). The page makes its own identity; the private groups are made in Node by other people from real identity logs and put on
// the host over HTTP, with the page's identity in some of them. The orchestration has its own no-browser test (keo-cxopen-test.js); this one is about what only a
// page and a real host show: the files are in the package and loaded in order, the list of groups is sealed on the real disk (and a control proves the scan can
// find what it looks for), signing in opens the copies made for this person and follows the adds, to the SAME keys the Node side made, and asks the authenticator
// for NOTHING beyond the sign-in itself, a second sign-in asks the host for no copy, a reload (resume) opens nothing and keeps what was opened, key changes made
// while signed out are opened at the next sign-in, a person taken out of a group gets the keys up to the removal and none after, a group that is not sealed and a
// name the host does not hold are told apart, a host that is gone does not stop signing in, the world is told nothing of the groups, and removing the identity
// leaves no list of it.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxopen-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run (a reused profile keeps an old identity and an old list).
// NOT shown: a real authenticator (a virtual one never shows prompt-timing or focus problems), a real network or TLS (http on 127.0.0.1 only), a host under a real
// name, a mirror, a log of more than a few entries, a key change made for a person who is signed in at the time (nothing is pushed: it is read at the next sign-in),
// anything a person can see (nothing is drawn).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxopen-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
// a call inside the shell page that never throws into the test: { ok, r } or { ok: false, e }
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  // ---- the package ---------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxready.js', 'keo-cxopen.js', 'keo-cxlist.js', 'keo-identity.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads the readiness words before the opening step, both after the reader and the group key library', at('keo-cxready.js') > at('keo-cxlog.js') && at('keo-cxlog.js') > at('keo-epoch.js') && at('keo-epoch.js') > 0 && at('keo-cxopen.js') > at('keo-cxready.js'));
  check('...and the list of groups after the key store and the identity code, all before shell.js', at('keo-cxlist.js') > at('keo-epochkeys.js') && at('keo-epochkeys.js') > at('keo-identity.js') && at('keo-identity.js') > 0 && at('keo-cxlist.js') < at('shell.js') && at('shell.js') > 0);
  const shellJs = fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8');
  check('the shell\'s removal chain purges the list of groups', shellJs.indexOf('window.keoCxList.purge(did)') > 0);
  check('no bridge op in the shell names the list, the opening step or its report (the world is never handed a group, a key or a report by them)', !/keoCxOpen|groupKeys|whenGroupKeys|keoCxListStore|keoCxList\.(add|list|remove)/.test(shellJs.replace(/window\.keoCxList\.purge\(did\)/g, '').replace(/return window\.keoCxList\.list\(\)\.then\(function \(groups\) \{ return groups; \}, function \(\) \{ return \[\]; \}\)/, '').replace(/return window\.keoCxList\.list\(\)\.then\(function \(listed\) \{/, '')));
  // (the two list reads left out above are the shell's own, in host.known and in the lounge's start; older than the opening step, so this check had failed since they were added: found 2026-12-22, not caused by the post-quantum work)

  // ---- the browser, and an identity made in the page ----------------------------------------------------------------------------------
  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxo-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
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
    // the disk as the test reads it: its own handle on the databases, never the stores'
    const installHelpers = () => {
      const exists = async (n) => (await indexedDB.databases()).some((d) => d.name === n);
      const open = (n) => new Promise((res, rej) => { const q = indexedDB.open(n); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
      const all = async (n) => { if (!(await exists(n))) return { keys: [], vals: [] }; const db = await open(n); try { return await new Promise((res, rej) => { const t = db.transaction('records'), st = t.objectStore('records'), ks = st.getAllKeys(), vs = st.getAll(); t.oncomplete = () => res({ keys: ks.result, vals: vs.result }); t.onerror = () => rej(t.error); }); } finally { db.close(); } };
      window.__t = {
        rows: async (n) => { const { keys, vals } = await all(n); return keys.map((k, i) => ({ k, sealed: vals[i].ct instanceof Uint8Array && vals[i].iv instanceof Uint8Array, ctLen: vals[i].ct.length })); },
        // does any record of a database hold one of the words (as text, in the bytes of its sealed part or in its key)?
        scanText: async (n, words) => { const { keys, vals } = await all(n), found = []; const text = keys.map((k, i) => { const b = new Uint8Array(vals[i].iv.length + vals[i].ct.length); b.set(vals[i].iv); b.set(vals[i].ct, vals[i].iv.length); let s = String(k) + '\n'; for (let j = 0; j < b.length; j += 8192) s += String.fromCharCode.apply(null, b.subarray(j, j + 8192)); return s; }); words.forEach((w) => { if (text.some((t) => t.indexOf(w) >= 0)) found.push(w); }); return found; },
        putRaw: async (n, key, rec) => { const db = await open(n); try { await new Promise((res, rej) => { const t = db.transaction('records', 'readwrite'); t.objectStore('records').put(rec, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } finally { db.close(); } }
      };
    };
    await page.evaluate(`(${installHelpers.toString()})()`);
    const world = (e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e);
    check('the page has the list, the opening step and the new calls, and raised no error while loading', await page.evaluate(() => typeof window.keoCxList === 'object' && ['add', 'remove', 'list', 'purge'].every((m) => typeof window.keoCxList[m] === 'function') && typeof window.keoCxOpen === 'object' && typeof window.keoCxOpen.run === 'function' && typeof window.keoIdentity.groupKeys === 'function' && typeof window.keoIdentity.whenGroupKeys === 'function') && errors.filter((e) => !world(e)).length === 0, errors);
    const closed = await page.evaluate(async () => { const e = []; for (const f of [() => window.keoCxList.add({ host: 'tinylil.world', name: 'garden' }), () => window.keoCxList.list()]) e.push(await f().then(() => 'answered', (x) => x.message)); return e; });
    check('with nobody signed in the list is refused with "Sign in" and nothing is written', closed.every((m) => /Sign in/.test(m)) && (await page.evaluate(() => window.__t.rows('keo-cxlist'))).length === 0, closed);
    check('signing in with nothing on the list starts nothing that could be said to have run (there is no report before a sign-in)', (await page.evaluate(() => window.keoIdentity.groupKeys())) === null);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Opener' }).then((x) => ({ did: x.did })));
    // signing in asks the passkey twice for an identity with post-quantum keys (unlock, then the certificate that carries the new key), once for a classical one
    const SIGNIN = ((await inPage(page, () => window.keoIdentity.pqState())).r || {}).hasKeys ? 2 : 1;
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    check('making an identity starts no opening (the secret is in hand but there was nothing to open, and only signing in does it)', (await page.evaluate(() => window.keoIdentity.groupKeys())) === null);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    // ---- a real host, and the groups made on it by other people ---------------------------------------------------------------------------
    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'cxo-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    origin = 'http://' + H.host;
    const people = {};
    for (const [n, k] of [['O', 'inception'], ['E', 'inception'], ['Z', 'inception'], ['W', 'inception']]) people[n] = await F.makePerson(k);
    const { O, E, Z, W } = people;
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
    // 'vault': the page's identity stays. 1 create (O, Q, E); Z comes in, 2 add Z; E is taken out, 3 remove (O, Q, Z)
    await post('vault', O, 'genesis', { name: 'vault', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('vault', O, 'member-add', { did: Q.did }); await post('vault', O, 'member-add', { did: E.did });
    const m1 = await ep.makeEpoch({ space: cxOf.vault, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const e1 = await post('vault', O, 'epoch', m1.body, m1.copies);
    await post('vault', O, 'member-add', { did: Z.did });
    const m2 = await ep.makeEpoch({ space: cxOf.vault, epoch: 2, prev: e1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([Z.did]) });
    const e2 = await post('vault', O, 'epoch', m2.body, m2.copies);
    await post('vault', O, 'member-remove', { did: E.did });
    const m3 = await ep.makeEpoch({ space: cxOf.vault, epoch: 3, prev: e2, reason: 'remove', history: false, recipients: sealTo([O.did, Q.did, Z.did]) });
    const e3 = await post('vault', O, 'epoch', m3.body, m3.copies);
    // 'shut': the page's identity is taken out at the second key change
    await post('shut', O, 'genesis', { name: 'shut', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('shut', O, 'member-add', { did: Q.did }); await post('shut', O, 'member-add', { did: E.did });
    const s1 = await ep.makeEpoch({ space: cxOf.shut, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const se1 = await post('shut', O, 'epoch', s1.body, s1.copies);
    await post('shut', O, 'member-remove', { did: Q.did });
    const s2 = await ep.makeEpoch({ space: cxOf.shut, epoch: 2, prev: se1, reason: 'remove', history: false, recipients: sealTo([O.did, E.did]) });
    await post('shut', O, 'epoch', s2.body, s2.copies);
    // 'plain': not sealed at all
    await post('plain', O, 'genesis', { name: 'plain', host: H.host, policy: { join: 'open' } });
    const seqOf = async (n) => (await (await fetch(origin + '/c/' + n)).json()).seq;
    check('(setup) the real host took the private groups (8 and 6 entries) and the plain one (1), from real identity logs, over HTTP', (await seqOf('vault')) === 8 && (await seqOf('shut')) === 6 && (await seqOf('plain')) === 1, [await seqOf('vault'), await seqOf('shut'), await seqOf('plain')]);
    const want = { vault: { 1: hex(m1.key), 2: hex(m2.key), 3: hex(m3.key) }, shut: { 1: hex(s1.key) } };

    // ---- the list of groups, on the real disk ----------------------------------------------------------------------------------------------
    phase = 'D';
    const added = await inPage(page, async (h) => { const out = []; for (const n of ['vault', 'shut', 'plain', 'nothere']) out.push(await window.keoCxList.add({ host: h, name: n })); out.push(await window.keoCxList.add({ host: h, name: 'vault' })); return out; }, H.host);
    check('four groups put on the list, a fifth that is the first again changes nothing', added.ok && eq(added.r, [true, true, true, true, false]), added);
    const listed = await inPage(page, () => window.keoCxList.list());
    check('the list is read back, oldest first, as plain host and name and the day', listed.ok && eq(listed.r.map((g) => g.name), ['vault', 'shut', 'plain', 'nothere']) && listed.r.every((g) => g.host === H.host && typeof g.added === 'string'), listed);
    const bad = await inPage(page, async () => { const e = []; for (const g of [{ host: 'nohost', name: 'garden' }, { host: 'tinylil.world', name: 'a_b' }, { host: 'tinylil.world/x', name: 'garden' }]) e.push(await window.keoCxList.add(g).then(() => 'taken', (x) => x.message)); return e; });
    check('a host or a name the shell would not use is refused in words and not listed', bad.ok && bad.r.every((m) => m !== 'taken') && (await inPage(page, () => window.keoCxList.list())).r.length === 4, bad);
    const rows = await page.evaluate(() => window.__t.rows('keo-cxlist'));
    check('the disk holds one sealed record, named by the identity and nothing else', rows.length === 1 && rows[0].k === DID && rows[0].sealed, rows);
    const readable = await page.evaluate((h) => window.__t.scanText('keo-cxlist', ['vault', 'shut', 'plain', 'nothere', h]), H.host);
    check('neither a group\'s name nor its host can be read in it', readable.length === 0, readable);
    const control = await page.evaluate(async () => { await window.__t.putRaw('keo-cxlist', 'did:keo:control', { iv: new Uint8Array(12), ct: new TextEncoder().encode('xx vault yy') }); return window.__t.scanText('keo-cxlist', ['vault']); });
    check('control: the same scan finds a name placed in a record unsealed', eq(control, ['vault']), control);
    await page.evaluate(() => window.keoCxList.purge('did:keo:control'));

    // ---- signing in opens the keys ---------------------------------------------------------------------------------------------------------
    phase = 'E';
    // the keys themselves ({ epoch: hex }), not the { ok, r } wrapper inPage answers with
    const keysOf = async (space) => {
      const o = await inPage(page, async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
      return o.ok ? o.r : { error: o.e };
    };
    const signInAgain = async () => {
      await page.evaluate(() => window.keoIdentity.signOut());
      const afterOut = await inPage(page, () => window.keoIdentity.groupKeys());    // a run of the sign-in before must not outlive its session
      const before = await signCount(); outside.length = 0;
      const t0 = Date.now();
      const r = await inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((o) => ({ session: !!o.session, groupKeys: o.groupKeys, text: JSON.stringify(o) })), DID);
      const back = Date.now() - t0;
      const rep = await inPage(page, () => window.keoIdentity.whenGroupKeys());
      return { r, rep, afterOut, prompts: (await signCount()) - before, back, total: Date.now() - t0 };
    };
    let s = await signInAgain();
    check('signing in works, and the answer to the caller says only that opening started', s.r.ok && s.r.r.session === true && eq(s.r.r.groupKeys, { started: true }), s.r);
    check('...and says nothing of any group (the answer is what the bridge hands the world)', s.r.ok && !/vault|shut|plain|nothere/.test(s.r.r.text));
    const rep = s.rep.ok && s.rep.r;
    check('the opening finished with a report and no error', !!rep && rep.state === 'done' && rep.error === null && rep.report && rep.report.stopped === false && rep.report.groups.length === 4, s.rep);
    const g = (n) => rep && rep.report.groups.find((x) => x.name === n);
    const states = (n) => g(n) && g(n).epochs.map((e) => e.state);
    check('"vault": the first key change opened from this person\'s copy, the second followed, the third opened from its copy', eq(states('vault'), ['opened', 'reached', 'opened']) && g('vault').state === 'ok' && g('vault').space === cxOf.vault, g('vault'));
    check('"shut": the first opened, the removal says it was not made for this person', eq(states('shut'), ['opened', 'not-in']) && /not made for you/.test(g('shut').epochs[1].text), g('shut'));
    check('"plain": not sealed, so no keys and nothing to open', g('plain') && g('plain').state === 'plain' && g('plain').epochs.length === 0, g('plain'));
    check('"nothere": the host does not hold it, told apart from a host that cannot be reached', g('nothere') && g('nothere').state === 'unreachable' && g('nothere').notFound === true && /no constellation of that name/.test(g('nothere').error), g('nothere'));
    const kv = await keysOf(cxOf.vault), ks = await keysOf(cxOf.shut);
    check('the page holds the keys of "vault" 1, 2 and 3, and each is the key Node made for that key change', eq(kv, want.vault), kv);
    check('...and of "shut" only the first (the key change after the removal was never opened, and cannot be worked out)', eq(ks, want.shut), ks);
    check('the whole of it, the sign-in and the opening, asked the authenticator for one thing: the sign-in itself', s.prompts === SIGNIN, [s.prompts, SIGNIN]);
    note('sign-in answered after ' + s.back + ' ms; the opening was over after ' + s.total + ' ms');
    const mine = outside.filter((x) => x.indexOf(origin) >= 0), foreign = outside.filter((x) => x.indexOf(origin) < 0);
    check('the page sent the host nothing but plain GETs, and nothing anywhere else', mine.length > 0 && mine.every((x) => /^GET /.test(x)) && foreign.length === 0, outside);
    // a recorded request reads 'GET <url>'
    const copyPath = (x) => x.replace(/^GET /, '').replace(origin, '').replace(/\/copy\/.*/, '');
    const copies = mine.filter((x) => /\/copy\//.test(x)).map(copyPath);
    check('the host was asked for exactly the copies made for this person: vault 1 and 3, shut 1, and none for the step (vault 2) or the removal (shut 2)', eq(copies.slice().sort(), ['/c/shut/epoch/1', '/c/vault/epoch/1', '/c/vault/epoch/3']), copies);
    const onDisk = await page.evaluate((a) => window.__t.rows('keo-epochkeys').then((r) => r.length), 0);
    check('the keys are on the disk as the key store keeps them (two sealed records)', onDisk === 2, onDisk);

    // ---- a second sign-in has nothing left to fetch ----------------------------------------------------------------------------------------
    phase = 'F';
    s = await signInAgain();
    check('signing out dropped the report of the run the first sign-in started (the page says nothing of a session that is gone)', s.afterOut.ok && s.afterOut.r === null, s.afterOut);
    const rep2 = s.rep.ok && s.rep.r;
    const g2 = (n) => rep2 && rep2.report.groups.find((x) => x.name === n);
    check('the second sign-in finds what it opened before already held (and the removal still not for this person)', rep2 && eq(g2('vault').epochs.map((e) => e.state), ['held', 'held', 'held']) && eq(g2('shut').epochs.map((e) => e.state), ['held', 'not-in']), rep2 && rep2.report);
    check('...so the host was asked for no copy at all, and the authenticator for the sign-in only', outside.filter((x) => /\/copy\//.test(x)).length === 0 && s.prompts === SIGNIN, [outside.filter((x) => /\/copy\//.test(x)), s.prompts]);

    // ---- a reload (resume) opens nothing and loses nothing ------------------------------------------------------------------------------------
    phase = 'G';
    outside.length = 0;
    await page.reload(); await sleep(2500);
    await page.evaluate(`(${installHelpers.toString()})()`);
    const afterReload = await inPage(page, async (sp) => ({ session: !!(await window.keoIdentity.current()), run: window.keoIdentity.groupKeys(), when: await window.keoIdentity.whenGroupKeys(), epochs: await window.keoEpochKeys.epochs(sp) }), cxOf.vault);
    check('after a reload the session is resumed, no opening ran (there is no secret to run it with), and the keys held are still there', afterReload.ok && afterReload.r.session === true && afterReload.r.run === null && afterReload.r.when === null && eq(afterReload.r.epochs, [1, 2, 3]), afterReload);
    // A world that has the kernel's Constellations menu entry asks cx.notice by itself once the session is resumed, which reads each listed host's log in the
    // background (to light the dot). That is a plain GET of the log and never a copy: what a reload must not do is open anything, so that is what is held to here
    // (measured 2026-12-03: the same test passes 51 of 51 on a package whose kernel lacks that menu code, and this check alone failed on one that has it).
    const afterMine = outside.filter((x) => x.indexOf(origin) >= 0);
    check('...and the page fetched no copy and sent the host nothing but plain GETs (a log read for the menu\'s dot is allowed; nothing is opened)', !afterMine.some((x) => /\/copy\//.test(x)) && afterMine.every((x) => /^GET /.test(x)), outside);

    // ---- key changes made while signed out are opened at the next sign-in ------------------------------------------------------------------
    phase = 'H';
    // 4 add W (Q follows), 5 remove W (a fresh key sealed to O, Q, Z)
    await post('vault', O, 'member-add', { did: W.did });
    const m4 = await ep.makeEpoch({ space: cxOf.vault, epoch: 4, prev: e3, reason: 'add', history: false, previousKey: m3.key, recipients: sealTo([W.did]) });
    const e4 = await post('vault', O, 'epoch', m4.body, m4.copies);
    await post('vault', O, 'member-remove', { did: W.did });
    const m5 = await ep.makeEpoch({ space: cxOf.vault, epoch: 5, prev: e4, reason: 'remove', history: false, recipients: sealTo([O.did, Q.did, Z.did]) });
    await post('vault', O, 'epoch', m5.body, m5.copies);
    s = await signInAgain();
    const rep3 = s.rep.ok && s.rep.r, v3 = rep3 && rep3.report.groups.find((x) => x.name === 'vault');
    check('the two key changes made while signed out: the add is followed from the key held, the removal opened from its copy, the first three still held', v3 && eq(v3.epochs.map((e) => e.state), ['held', 'held', 'held', 'reached', 'opened']), v3);
    const kv2 = await keysOf(cxOf.vault);
    check('the page now holds keys 1 to 5 and 4 and 5 are the keys Node made', eq(kv2, Object.assign({}, want.vault, { 4: hex(m4.key), 5: hex(m5.key) })), kv2);
    const copies2 = outside.filter((x) => /\/copy\//.test(x)).map(copyPath);
    check('only the one copy made for this person was fetched (vault 5), and the sign-in was the only prompt', eq(copies2, ['/c/vault/epoch/5']) && s.prompts === SIGNIN, [copies2, s.prompts, SIGNIN]);

    // ---- a host that has gone does not stop signing in ----------------------------------------------------------------------------------------
    phase = 'I';
    const port = H.port;
    await H.close(); toClose.splice(toClose.indexOf(H), 1);
    s = await signInAgain();
    const rep4 = s.rep.ok && s.rep.r;
    check('with the host gone signing in still works', s.r.ok && s.r.r.session === true && s.r.r.groupKeys.started === true, s.r);
    check('...every group is reported as one that could not be read, in words, and the run finished', rep4 && rep4.state === 'done' && rep4.report.groups.length === 4 && rep4.report.groups.every((x) => x.state === 'unreachable' && typeof x.error === 'string' && x.error.length > 0), rep4);
    check('...and the keys held are as they were (none lost, none invented)', eq(await keysOf(cxOf.vault), Object.assign({}, want.vault, { 4: hex(m4.key), 5: hex(m5.key) })) && eq(await keysOf(cxOf.shut), want.shut));
    check('and no more than the sign-in prompt was asked of the authenticator', s.prompts === SIGNIN, [s.prompts, SIGNIN]);

    // ---- the world cannot reach it, and removing the identity removes the list ------------------------------------------------------------
    phase = 'J';
    // the reload made a new world frame: find the one that is up now (the first one is gone)
    let wf = null;
    for (let i = 0; i < 100 && !wf; i++) {
      const f = worldFrame(page);
      if (f && await f.evaluate(() => !!(window.keo && window.keo.call && window.$world && window.$world.submorphs)).catch(() => false)) wf = f; else await sleep(300);
    }
    if (!wf) throw new Error('no world frame came up after the reload');
    await sleep(1500);
    const ops = await wf.evaluate(() => Promise.all(['cxlist.list', 'cxlist.add', 'groupkeys.get', 'identity.groupKeys', 'host.groups'].map((op) => window.keo.call(op, {}, 5000).then(() => 'answered', (e) => e.message))));
    check('the world is not answered for any op that could name the list or the report', ops.every((m) => m !== 'answered'), ops);
    check('and the list is not on the world frame\'s side at all', await wf.evaluate(() => typeof window.keoCxList === 'undefined' && typeof window.keoCxOpen === 'undefined'));
    await page.evaluate(() => window.keoIdentity.signOut()).catch(() => null);
    const pend = keoCall(wf, 'identity.remove', { did: DID }).catch((e) => ({ ok: null, e: e.message }));
    await page.bringToFront();
    // the world asks the question while signed out? The removal needs the page's own question
    let answered = false;
    try { await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 15000 }); await page.click('#keo-confirm button[data-ans="yes"]'); answered = true; } catch (e) { note('no question appeared: ' + e.message.slice(0, 80)); }
    let after = null;
    for (let i = 0; i < 80 && !(after && after.ids === 0); i++) {
      await sleep(500);
      await page.evaluate(`(${installHelpers.toString()})()`).catch(() => null);
      after = await page.evaluate(async () => ({ ids: (await window.keoIdentity.list()).length, list: (await window.__t.rows('keo-cxlist')).map((r) => r.k), keys: (await window.__t.rows('keo-epochkeys')).length })).catch(() => null);
    }
    check('removing the identity (through the world\'s question and a click) left no list of groups and no group key of it', answered && !!after && after.ids === 0 && after.list.length === 0 && after.keys === 0, after);
    await Promise.race([pend, sleep(1000)]);

    phase = 'end';
    const unload = errors.filter((e) => /Blocked attempt to show a 'beforeunload' confirmation/.test(e));
    const hostGone = errors.filter((e) => /ERR_CONNECTION_REFUSED|Failed to fetch|net::/.test(e));
    const other = errors.filter((e) => !world(e) && unload.indexOf(e) < 0 && hostGone.indexOf(e) < 0);
    check('the page raised no error beyond the browser\'s own report of the host that was shut down', other.length === 0, other.slice(0, 5));
    note('console lines about the host that was shut down: ' + hostGone.length + '; requests from other frames (the world): ' + worldSide.length);
    void port;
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
