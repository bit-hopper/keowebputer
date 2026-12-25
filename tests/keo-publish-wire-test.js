// PUBLISHING THE PERSON'S PAGE to a host that holds their name: the bridge op host.publish (shell/shell.js), keo-hostclient.js publishPlan and publish, and shell/keo-manifest.js
// loaded by start.html, IN THE SHELL PAGE through the REAL bridge (the world frame's keo.call), against a REAL keo-server started on a loopback port by this test (the host's own
// code, from the sibling repository: lib/publish.js, POST /@name/manifest and /@name/pieces/<hash>, GET /@name/manifest). The page's own identity holds a name there.
//
// What it shows: the files are in the package and load in order; with nobody signed in, with an address that is no good and for a name this device holds no record of, the op is
// refused in words with no question and nothing sent; the question names the host and the page, lists what goes public by kind and never a value, says how many items are not set to
// Anyone, which version this is and what it replaces, and a "No" sends nothing; a page with nothing public is sent as an empty page; a first publish with a picture and a banner
// (the banner in two chunks) goes through as ONE signed statement whose hello has exactly the nine keys, then the pieces under the ticket at the offsets the host reports, and the host
// serves the manifest and the bytes; a bio edit resends no picture; a chunk whose answer is lost and one that never arrives are asked again at the same offset; a lost answer to the
// LAST chunk is settled by a plain read; a send cut off for good is carried on by the next press from where the host stopped, with the same version, while a changed profile is a new
// version sent from the start; the quota refusal comes in the host's words with no chunk sent and the same page goes through after more room; the version is the host's own when this
// device lost its record; the host's wrong answers (the browser rewrites them: every kind a host may get wrong) are refused in words; the passkey is asked as the question says; a
// leave drops what was kept; a host that now shows another key is refused with nothing sent; nothing the world is told holds a DID, a ticket or a key.
// NOT shown: a real authenticator, TLS or a real host name, a real cut connection (the cuts are made by the test's request interception), a host that restarts in the middle of a
// chunk, 50 MB for one name, a slow link, the world's own 30 s call limit (this test waits 120 s).
// Usage: [KEO_HEADLESS=1] node tests/keo-publish-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-publish-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const M = require(path.join(REPO, 'shell', 'keo-manifest.js'));
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
const errors = [];

// pictures that begin the way a png does (the manifest checks how a picture begins, not that it draws)
const picBytes = (n, seed) => {
  const b = Buffer.alloc(n); [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].forEach((x, i) => { b[i] = x; });
  let s = seed;
  for (let i = 8; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = (s >> 16) & 255; }
  return b;
};
const dataUrl = (b) => 'data:image/png;base64,' + b.toString('base64');
const CH = 256 * 1024, BANNER_SIZE = 290000, PIC_SIZE = 60000;
const HELLO_KEYS = ['aud', 'bundle', 'did', 'manifest', 'name', 'nonce', 'purpose', 'time', 'v'];
const ANSWER_KEYS = ['address', 'confirmed', 'items', 'left', 'live', 'same', 'sent', 'seq'];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForGate(page) {
  for (let i = 0; i < 200; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(1500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message, name: e.name })), [op, args || {}]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  for (const f of ['keo-hostclient.js', 'shell.js', 'keo-manifest.js', 'start.html']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  {
    const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8');
    const at = (f) => html.indexOf('src="' + f + '"');
    check('start.html loads the manifest file after the hash, the profile and the badges and before the host client', at('keo-manifest.js') > at('keo-sha256.js') && at('keo-manifest.js') > at('keo-profile.js') && at('keo-manifest.js') > at('keo-badges.js') && at('keo-sha256.js') > 0 && at('keo-manifest.js') < at('keo-hostclient.js'), [at('keo-sha256.js'), at('keo-profile.js'), at('keo-badges.js'), at('keo-manifest.js'), at('keo-hostclient.js')]);
  }

  const toClose = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'pub-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  const wire = [];          // every request of the shell page to a path under /@: method, path, offset, bytes, authorization
  const outside = [];       // every request of the shell page to anywhere but the hosts this test started
  const answers = [];       // every answer the world was given by host.publish
  let allowedPorts = new Set();
  let tamper = null;        // async (route, req) => true when it answered the request itself
  try {
    await sleep(2500);
    await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
    await ctx.route((u) => { try { return /^\/@[^\/]+\/(manifest|pieces\/)/.test(new URL(u).pathname); } catch (e) { return false; } }, async (route) => {
      if (tamper) { const done = await tamper(route, route.request()); if (done) return; }
      await route.continue();
    });
    ctx.on('request', async (r) => {
      const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
      let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
      if (!own) return;
      const url = new URL(u);
      if (!allowedPorts.has(url.port)) outside.push(r.method() + ' ' + u);
      if (/^\/@/.test(url.pathname)) {
        const h = await r.allHeaders().catch(() => ({}));
        const body = r.postDataBuffer();
        wire.push({ method: r.method(), path: url.pathname, offset: url.searchParams.has('offset') ? +url.searchParams.get('offset') : null, bytes: body ? body.length : 0, auth: h.authorization, type: h['content-type'], cookie: h.cookie, port: url.port });
      }
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com|Geolocation|CORS|redirect|net::/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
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

    // ---- two real hosts, and what the test can read of them -----------------------------------------------------------------------------
    phase = 'B';
    const H = await start({ dataDir: path.join(WORK, 'pub-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    let H2 = await start({ dataDir: path.join(WORK, 'pub-host2-' + process.pid), dev: true, port: 0 }); toClose.push(H2);
    allowedPorts = new Set([String(H.port), String(H2.port)]);
    const origin = 'http://' + H.host, ADDR = 'maya@' + H.host, ADDR2 = 'mina@' + H2.host;
    const seenByHost = [];
    H.server.on('request', (req) => { seenByHost.push({ method: req.method, url: req.url }); });
    const served = async () => { const r = await fetch(origin + '/@maya/manifest'); let j = null; try { j = await r.json(); } catch (e) { /* not json */ } return { status: r.status, j }; };
    const pieceOf = async (hash, o) => { const r = await fetch((o || origin) + '/@maya/pieces/' + hash); return { status: r.status, type: r.headers.get('content-type'), bytes: Buffer.from(await r.arrayBuffer()) }; };
    const keptRec = (address) => page.evaluate(async (addr) => {
      const s = window.keoIdentity.sessionWorldKey();
      const rec = await new Promise((res, rej) => { const q = indexedDB.open('keo-hostclient'); q.onerror = () => rej(q.error); q.onsuccess = () => { const db = q.result, r = db.transaction('records').objectStore('records').get(s.did); r.onsuccess = () => { db.close(); res(r.result); }; r.onerror = () => rej(r.error); }; });
      if (!rec) return null;
      const obj = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv, additionalData: new TextEncoder().encode('keo-hostclient\n' + s.did) }, s.key, rec.ct)));
      return { entry: obj.published ? obj.published[addr] || null : null, any: Object.keys(obj.published || {}), names: Object.keys(obj.names) };
    }, address);
    const mark = () => wire.length;
    const since = (m) => wire.slice(m);
    const chunks = (m) => since(m).filter((w) => w.method === 'POST' && /\/pieces\//.test(w.path));
    const posts = (m) => since(m).filter((w) => w.method === 'POST');
    const pub = async (yes, address) => { const p = keoCall(frame, 'host.publish', { address: address || ADDR }); const q = await ask(yes !== false); const r = await p; if (r.ok) answers.push(r.r); return { q, r }; };
    const setProfile = (payload, who) => keoCall(frame, 'profile.set', { payload, who });
    const claim = async (name, host) => { const p = keoCall(frame, 'host.claim', { name, host }); await ask(true); return p; };
    const bannerOf = (seed) => picBytes(BANNER_SIZE, seed), picOf = (seed) => picBytes(PIC_SIZE, seed);
    const PIC_A = picOf(3), BANNER_A = bannerOf(5);
    const sizeOffsets = (m) => chunks(m).map((w) => w.offset);

    // ---- nobody is signed in --------------------------------------------------------------------------------------------------------------
    phase = 'C';
    let m0 = mark(), n0 = seenByHost.length;
    let r = await keoCall(frame, 'host.publish', { address: ADDR });
    check('with nobody signed in host.publish is refused with "Sign in", no question, nothing asked of the host', r.ok === false && /Sign in/.test(r.e) && !(await questionUp()) && since(m0).length === 0 && seenByHost.length === n0, [r, since(m0)]);
    r = await keoCall(frame, 'host.published');
    check('with nobody signed in host.published is refused with "Sign in" as well', r.ok === false && /Sign in/.test(r.e), r);
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Pubber' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', /^did:keo:/.test(made.did), made);
    check('the page holds the manifest file (a build of it works)', await page.evaluate(() => !!window.keoManifest && window.keoManifest.PURPOSE === 'keo-publish-manifest' && typeof window.keoManifest.build === 'function'));

    // ---- a name on each host ---------------------------------------------------------------------------------------------------------------
    phase = 'D';
    r = await claim('maya', H.host);
    check('(setup) the identity claims maya on host one', r.ok && r.r.address === ADDR, r);
    r = await claim('mina', H2.host);
    check('(setup) ...and mina on host two', r.ok && r.r.address === ADDR2, r);

    // ---- what is not a request --------------------------------------------------------------------------------------------------------------
    phase = 'E';
    {
      m0 = mark(); n0 = seenByHost.length; const s0 = await signCount();
      const bad = {};
      for (const [k, a] of [['no address', {}], ['empty', { address: '' }], ['no @', { address: 'maya' }], ['a name that is too short', { address: 'x@' + H.host }], ['no host', { address: 'maya@' }], ['a host that is no host', { address: 'maya@not a host' }], ['a number', { address: 12 }]]) bad[k] = await keoCall(frame, 'host.publish', a);
      check('an address that is no webID is refused with a sentence', Object.values(bad).every((x) => x.ok === false && typeof x.e === 'string' && x.e.length > 10), bad);
      const norec = await keoCall(frame, 'host.publish', { address: 'nobody@' + H.host });
      check('a webID this device holds no record of is refused in words', norec.ok === false && /holds no record of nobody@/.test(norec.e), norec);
      check('...with no question, nothing asked of any host and no passkey', !(await questionUp()) && since(m0).length === 0 && seenByHost.length === n0 && (await signCount()) === s0, [since(m0), seenByHost.slice(n0)]);
    }

    // ---- a page with nothing public: a "No", then a "Yes" ------------------------------------------------------------------------------------
    phase = 'F';
    {
      m0 = mark(); const s0 = await signCount();
      const out = await pub(false);
      check('the question names the page and the host, says it takes the place of nothing and that the page has nothing in it', out.q.title === 'Publish your page at ' + ADDR + '?' && out.q.yes === 'Publish' && /nothing in it/.test(out.q.text) && /version 1\./.test(out.q.text) && !/takes the place/.test(out.q.text) && /Your webputer asked for this/.test(out.q.text) && new RegExp(H.host.replace(/\./g, '\\.')).test(out.q.text), out.q);
      check('a "No" refuses in words and nothing was posted, the passkey was not asked and the host serves nothing', out.r.ok === false && /Not published: it was not confirmed/.test(out.r.e) && posts(m0).length === 0 && (await signCount()) === s0 && (await served()).status === 404, [out.r, posts(m0)]);
      check('...the plan wrote nothing to the kept record', (await keptRec(ADDR)).entry === null);
      check('...it read the host\'s page once (a plain GET) and nothing else', eq(since(m0).map((w) => w.method), ['GET']), since(m0));
      await sleep(noWait);
      m0 = mark();
      const yes = await pub(true);
      check('a "Yes" publishes the empty page: the answer has exactly the agreed members and says live, confirmed, version 1, nothing sent', yes.r.ok && eq(Object.keys(yes.r.r).sort(), ANSWER_KEYS) && eq(yes.r.r, { address: ADDR, seq: 1, live: true, same: false, items: 0, left: 0, sent: { pieces: 0, bytes: 0 }, confirmed: true }), yes.r);
      check('...the wire is a read, ONE signed POST of the manifest and a read to confirm', eq(since(m0).map((w) => w.method), ['GET', 'POST', 'GET']) && since(m0).every((w) => !w.cookie), since(m0));
      const g = await served();
      const hello = g.j && g.j.statement && g.j.statement.msg && g.j.statement.msg.hello;
      check('the host serves version 1', g.status === 200 && g.j.seq === 1 && hello && hello.manifest.items.length === 0, g);
      check('the statement\'s hello has EXACTLY the nine keys, the purpose, this host\'s origin, this name and this identity', hello && eq(Object.keys(hello).sort(), HELLO_KEYS) && hello.purpose === 'keo-publish-manifest' && hello.aud === origin && hello.name === 'maya' && hello.did === made.did, hello && Object.keys(hello));
      check('...and the manifest in it passes the manifest file\'s own check', (() => { try { return M.check(hello.manifest).seq === 1; } catch (e) { return false; } })());
      check('the passkey was not asked (the session already held this host\'s certificate from the claim)', (await signCount()) === s0, [s0, await signCount()]);
      const kept = await keptRec(ADDR);
      check('the kept record says version 1, live, with the manifest\'s digest', kept.entry && kept.entry.seq === 1 && kept.entry.live === true && kept.entry.digest === M.digest(hello.manifest) && kept.entry.time === hello.manifest.time, kept);
    }

    // ---- a first page with a picture, a banner (two chunks) and a badge ------------------------------------------------------------------------
    phase = 'G';
    {
      r = await setProfile({ displayName: 'Maya R', pronouns: 'she/her', bio: 'First bio of Maya', links: [{ label: 'My site', url: 'https://example.org/maya' }], avatarUrl: dataUrl(PIC_A), bannerUrl: dataUrl(BANNER_A) },
        { displayName: 'anyone', bio: 'anyone', links: 'anyone', avatarUrl: 'anyone', bannerUrl: 'anyone' });
      check('(setup) the profile holds a name, a bio, a link, a picture and a banner set to Anyone and pronouns left private', r.ok, r);
      r = await keoCall(frame, 'badges.set', { badges: [{ id: 'lib00001', kind: 'library', visibility: 'anyone', label: 'Oakland Public Library', abbr: 'OPL' }, { id: 'team0001', kind: 'team', visibility: 'private', label: 'Warriors', abbr: 'GSW', color: '#1D428A', textColor: '#FDB927' }] });
      check('(setup) two badges, one for Anyone and one private', r.ok, r);
      await page.evaluate(() => window.keoHostClient.reset());      // the session forgets its certificate for the host: this publish must ask the passkey itself
      m0 = mark(); const s0 = await signCount();
      const out = await pub(true);
      const t = out.q.text;
      check('the question lists what goes public by kind and size: your name, your bio, 1 link, your picture, your banner and 1 badge', /your name, your bio, 1 link, your picture, your banner and 1 badge\./.test(t), t);
      check('...it names where it will be read, that it cannot be taken back, how many items are not set to Anyone (pronouns and one badge), which version this is and what it replaces', new RegExp(H.host.replace(/\./g, '\\.') + '/@maya').test(t) && /cannot be taken back/.test(t) && /2 other items are not set to Anyone, so they are not sent/.test(t) && /version 2 and takes the place of version 1/.test(t), t);
      check('...it says the pictures follow in pieces, and how often the passkey is asked', new RegExp('picture and banner \\(' + Math.ceil((PIC_SIZE + BANNER_SIZE) / 1024) + ' KB\\) are sent after the page, in pieces').test(t) && /at most once \(twice if your identity has quantum-safe keys\)/.test(t), t);
      check('...and it holds NO value: not the name, the bio, the link or the pronouns', !/Maya R|First bio|example\.org\/maya|she\/her|Oakland Public|Warriors/.test(t), t);
      const a = out.r;
      check('the answer: version 2, live, confirmed, 6 items, 2 not sent, both pieces sent in full', a.ok && eq(Object.keys(a.r).sort(), ANSWER_KEYS) && eq(a.r, { address: ADDR, seq: 2, live: true, same: false, items: 6, left: 2, sent: { pieces: 2, bytes: PIC_SIZE + BANNER_SIZE }, confirmed: true }), a);
      const mine = since(m0);
      const ck = chunks(m0);
      check('the wire: a read, one POST of the manifest, three chunk POSTs (the picture, the banner in two), a read to confirm', eq(mine.map((w) => w.method + ':' + (/\/pieces\//.test(w.path) ? 'piece' : 'manifest')), ['GET:manifest', 'POST:manifest', 'POST:piece', 'POST:piece', 'POST:piece', 'GET:manifest']), mine);
      check('...the chunks go in order at the offsets 0, 0 and 262144, none over 256 KiB, as raw bytes under a bearer ticket and no cookie', eq(ck.map((w) => w.offset), [0, 0, CH]) && eq(ck.map((w) => w.bytes), [PIC_SIZE, CH, BANNER_SIZE - CH]) && ck.every((w) => /^Bearer [A-Za-z0-9_-]{16,64}$/.test(w.auth || '') && w.type === 'application/octet-stream' && !w.cookie), ck);
      check('...the first goes to the picture\'s name and the next two to the banner\'s (the name is the SHA-256 of the bytes)', ck[0].path === '/@maya/pieces/' + crypto.createHash('sha256').update(PIC_A).digest('hex') && ck[1].path === '/@maya/pieces/' + crypto.createHash('sha256').update(BANNER_A).digest('hex') && ck[2].path === ck[1].path, ck.map((w) => w.path));
      const n1 = await signCount() - s0;
      note('MEASURED: this publish moved the virtual authenticator\'s sign counter by ' + n1 + ' (the certificate for the host was asked again after reset())');
      check('the passkey was asked as the question says (once, or twice with quantum-safe keys)', n1 >= 1 && n1 <= 2, n1);
      const g = await served();
      const items = g.j.statement.msg.hello.manifest.items;
      check('the host serves version 2 with the six items in the manifest\'s order', g.j.seq === 2 && eq(items.map((i) => i.kind), ['field', 'field', 'field', 'picture', 'banner', 'badge']), items.map((i) => i.kind));
      const pa = await pieceOf(crypto.createHash('sha256').update(PIC_A).digest('hex')), pb = await pieceOf(crypto.createHash('sha256').update(BANNER_A).digest('hex'));
      check('the host serves both pieces, byte for byte, as png', pa.status === 200 && pa.bytes.equals(PIC_A) && pb.status === 200 && pb.bytes.equals(BANNER_A) && /image\/png/.test(pa.type), [pa.status, pb.status, pa.type]);
      check('the private badge and the private pronouns are NOT in what the host serves', !JSON.stringify(g.j).includes('Warriors') && !JSON.stringify(g.j).includes('she/her'));
    }

    // ---- a bio edit resends no picture ----------------------------------------------------------------------------------------------------------
    phase = 'H';
    {
      r = await setProfile({ bio: 'Second bio of Maya' });
      m0 = mark();
      const out = await pub(true);
      check('the question says version 3 and what it replaces', /version 3 and takes the place of version 2/.test(out.q.text), out.q.text);
      check('the answer: version 3, nothing sent in pieces, confirmed', out.r.ok && out.r.r.seq === 3 && eq(out.r.r.sent, { pieces: 0, bytes: 0 }) && out.r.r.confirmed === true, out.r);
      check('the wire has NO chunk POST: one POST, the manifest', posts(m0).length === 1 && chunks(m0).length === 0, since(m0));
      const g = await served();
      check('the host serves the new bio and still holds both pictures', g.j.seq === 3 && JSON.stringify(g.j).includes('Second bio') && (await pieceOf(sha256hex(PIC_A))).status === 200 && (await pieceOf(sha256hex(BANNER_A))).status === 200);
    }

    // ---- the same plan again, a plan the page did not issue, two at once --------------------------------------------------------------------------
    phase = 'I';
    {
      const res = await page.evaluate(async (addr) => {
        const hc = window.keoHostClient, out = {};
        const plan = await hc.publishPlan({ address: addr });
        out.first = await hc.publish({ plan });
        out.again = await hc.publish({ plan }).catch((e) => ({ err: e.message }));
        out.fake = await hc.publish({ plan: { address: addr, did: plan.did, seq: 99 } }).catch((e) => ({ err: e.message }));
        out.none = await hc.publish({}).catch((e) => ({ err: e.message }));
        const p2 = await hc.publishPlan({ address: addr });
        out.two = await Promise.all([hc.publish({ plan: p2 }).then((x) => ({ ok: x.seq }), (e) => ({ err: e.message })), hc.publish({ plan: p2 }).then((x) => ({ ok: x.seq }), (e) => ({ err: e.message }))]);
        out.seqs = [plan.seq, p2.seq];
        return out;
      }, ADDR);
      check('the first send of a plan is version 4', res.first.seq === 4 && res.first.same === false && res.first.live === true, res.first);
      check('sending the SAME plan again (same manifest, a newer statement) is taken by the host as the same page: same is true, the version is the same', res.again.seq === 4 && res.again.same === true && res.again.live === true && res.again.confirmed === true, res.again);
      check('a plan the page did not issue is refused, and so is a call with none', /not a plan this device made/.test(res.fake.err || '') && /not a plan this device made/.test(res.none.err || ''), [res.fake, res.none]);
      check('two sends of one plan at once: one goes, the other is told a page is already being sent', res.two.filter((x) => x.ok).length === 1 && res.two.filter((x) => /already being sent/.test(x.err || '')).length === 1 && res.seqs[1] === 5, res);
    }

    // ---- cuts: an answer lost, a request that never arrives, the last answer lost ---------------------------------------------------------------------
    phase = 'J';
    let seedNo = 100;
    const freshBanner = async () => { const b = bannerOf(++seedNo); await setProfile({ bannerUrl: dataUrl(b) }); return b; };
    const wasRequest = (req, off) => req.method() === 'POST' && /\/pieces\//.test(req.url()) && new RegExp('offset=' + off + '$').test(req.url());
    {
      // J1: the answer to the first banner chunk is lost (the host has the bytes)
      const b1 = await freshBanner(); let lost = 0;
      tamper = async (route, req) => { if (wasRequest(req, 0) && lost++ === 0) { await route.fetch(); await route.abort('connectionreset'); return true; } return false; };
      m0 = mark(); n0 = seenByHost.length;
      let out = await pub(true); tamper = null;
      check('J1 an answer to a chunk is lost: the same offset is asked again, the host says where it is (409) and the page goes on', out.r.ok && out.r.r.live === true && out.r.r.confirmed === true && out.r.r.sent.bytes === BANNER_SIZE, out.r);
      check('...the wire shows offset 0 twice and then 262144 once', eq(sizeOffsets(m0), [0, 0, CH]), sizeOffsets(m0));
      check('...and the host serves the banner byte for byte', (await pieceOf(sha256hex(b1))).bytes.equals(b1));

      // J2: the answer to the LAST chunk is lost (the host has gone live)
      const b2 = await freshBanner(); lost = 0;
      tamper = async (route, req) => { if (wasRequest(req, CH) && lost++ === 0) { await route.fetch(); await route.abort('connectionreset'); return true; } return false; };
      m0 = mark();
      out = await pub(true); tamper = null;
      check('J2 the answer to the LAST chunk is lost: the host refuses the retry (nothing waits), a plain read shows the page is live and the call succeeds', out.r.ok && out.r.r.live === true && out.r.r.confirmed === true, out.r);
      check('...the wire shows 0, 262144 and 262144 again', eq(sizeOffsets(m0), [0, CH, CH]), sizeOffsets(m0));
      check('...the host serves that banner', (await pieceOf(sha256hex(b2))).bytes.equals(b2));

      // J3: a request that never arrives
      await freshBanner(); lost = 0;
      tamper = async (route, req) => { if (wasRequest(req, 0) && lost++ === 0) { await route.abort('connectionrefused'); return true; } return false; };
      m0 = mark();
      const hostSaw0 = () => seenByHost.filter((x) => /\/pieces\/.*offset=0$/.test(x.url)).length;
      const before = hostSaw0();
      out = await pub(true); tamper = null;
      check('J3 a chunk that never arrives is sent again and the call succeeds', out.r.ok && out.r.r.confirmed === true, out.r);
      check('...the page made two requests at offset 0 and the host saw one of them', sizeOffsets(m0).filter((o) => o === 0).length === 2 && hostSaw0() - before === 1, [sizeOffsets(m0), hostSaw0() - before]);

      // J4: cut for good, then carried on
      const b4 = await freshBanner();
      tamper = async (route, req) => { if (wasRequest(req, CH)) { await route.abort('connectionrefused'); return true; } return false; };
      m0 = mark();
      out = await pub(true); tamper = null;
      const rec4 = await keptRec(ADDR);
      check('J4 a send cut off for good says so in words: what came is kept for a day and pressing Publish again carries on', out.r.ok === false && /kept for a day/.test(out.r.e) && /Publish again/.test(out.r.e), out.r);
      check('...the chunk that would not go was tried three times, the first chunk once', eq(sizeOffsets(m0), [0, CH, CH, CH]), sizeOffsets(m0));
      check('...the host holds 262144 bytes of the banner for the waiting manifest and the kept record says the send is not live', H.store.received('maya', sha256hex(b4)) === CH && H.store.pending('maya') && rec4.entry && rec4.entry.live === false && H.store.pending('maya').seq === rec4.entry.seq, [H.store.received('maya', sha256hex(b4)), rec4.entry]);
      m0 = mark();
      const sentSeq = rec4.entry.seq;
      out = await pub(true);
      check('the next press says it carries on a send that was cut short, with the same version', /carrying on a send that was cut short/.test(out.q.text) && new RegExp('version ' + sentSeq + ',').test(out.q.text), out.q.text);
      check('...and sends only what the host lacks, from where it stopped: one chunk at 262144', out.r.ok && out.r.r.seq === sentSeq && out.r.r.sent.bytes === BANNER_SIZE - CH && eq(sizeOffsets(m0), [CH]) && out.r.r.confirmed === true, [out.r, sizeOffsets(m0)]);

      // J5: cut again, then the profile changes: a new version, sent from the start
      const b5 = await freshBanner();
      tamper = async (route, req) => { if (wasRequest(req, CH)) { await route.abort('connectionrefused'); return true; } return false; };
      out = await pub(true); tamper = null;
      const rec5 = await keptRec(ADDR);
      check('J5 (setup) a second send is cut off', out.r.ok === false && rec5.entry && rec5.entry.live === false, out.r);
      await setProfile({ bio: 'Third bio of Maya' });
      m0 = mark();
      out = await pub(true);
      check('the profile changed since: the question does NOT say it carries on, and the version is the next one', !/carrying on/.test(out.q.text) && new RegExp('version ' + (rec5.entry.seq + 1) + ' ').test(out.q.text), out.q.text);
      check('...and the banner goes again from the start (the host dropped what came for the old page)', out.r.ok && out.r.r.seq === rec5.entry.seq + 1 && out.r.r.sent.bytes === BANNER_SIZE && eq(sizeOffsets(m0), [0, CH]), [out.r, sizeOffsets(m0)]);
      check('...the host serves that banner', (await pieceOf(sha256hex(b5))).bytes.equals(b5));
    }

    // ---- the quota --------------------------------------------------------------------------------------------------------------------------------
    phase = 'K';
    {
      const bq = await freshBanner();
      H.store.setMeta('quota:maya', '50000');
      m0 = mark();
      let out = await pub(true);
      check('a name over its quota is refused in the host\'s own words naming the sizes', out.r.ok === false && /may keep/.test(out.r.e) && /MB|KB/.test(out.r.e), out.r);
      check('...no chunk was sent, the host serves the page it did before and the kept record says not live', chunks(m0).length === 0 && posts(m0).length === 1 && (await served()).j.seq !== undefined && (await keptRec(ADDR)).entry.live === false && !H.store.pending('maya'));
      H.store.dropMeta('quota:maya');
      m0 = mark();
      out = await pub(true);
      check('with room again the same page goes through (a send that the host never took is sent as a new one)', out.r.ok && out.r.r.live === true && out.r.r.confirmed === true && (await pieceOf(sha256hex(bq))).bytes.equals(bq), out.r);
    }

    // ---- the host's wrong answers to the manifest ---------------------------------------------------------------------------------------------------
    phase = 'L';
    {
      const picHash = sha256hex(PIC_A), good = (extra) => Object.assign({ live: false, need: [{ hash: picHash, size: PIC_SIZE, received: 0 }], upload: { token: 'T'.repeat(32), expires: new Date(Date.now() + 3600000).toISOString(), chunk: CH } }, extra);
      const cases = [
        ['a version that is not the one sent', (j) => Object.assign(j, { seq: j.seq + 1 })],
        ['`live` that is not true or false', (j) => Object.assign(j, { live: 'yes' })],
        ['`need` that is not a list', (j) => Object.assign(j, { need: {} })],
        ['live with pieces still needed', (j) => Object.assign(j, { live: true, need: [{ hash: picHash, size: PIC_SIZE, received: 0 }] })],
        ['not live and nothing needed', (j) => Object.assign(j, good({ need: [] }))],
        ['a piece the manifest does not name', (j) => Object.assign(j, good({ need: [{ hash: 'a'.repeat(64), size: 10, received: 0 }] }))],
        ['a piece of another size than the manifest says', (j) => Object.assign(j, good({ need: [{ hash: picHash, size: PIC_SIZE + 1, received: 0 }] }))],
        ['more bytes received than the piece has', (j) => Object.assign(j, good({ need: [{ hash: picHash, size: PIC_SIZE, received: PIC_SIZE + 1 }] }))],
        ['a negative number of bytes received', (j) => Object.assign(j, good({ need: [{ hash: picHash, size: PIC_SIZE, received: -1 }] }))],
        ['the same piece twice', (j) => Object.assign(j, good({ need: [{ hash: picHash, size: PIC_SIZE, received: 0 }, { hash: picHash, size: PIC_SIZE, received: 0 }] }))],
        ['a hash that is not a hash', (j) => Object.assign(j, good({ need: [{ hash: 'zz', size: PIC_SIZE, received: 0 }] }))],
        ['no upload ticket', (j) => Object.assign(j, good({ upload: undefined }))],
        ['an upload ticket that is too short', (j) => Object.assign(j, good({ upload: { token: 'short', chunk: CH } }))],
        ['a chunk size of 0', (j) => Object.assign(j, good({ upload: { token: 'T'.repeat(32), chunk: 0 } }))],
        ['a chunk size that is not a whole number', (j) => Object.assign(j, good({ upload: { token: 'T'.repeat(32), chunk: 1.5 } }))],
        ['`same` that is not true', (j) => Object.assign(j, { same: 'yes' })],
        ['ok false in a 200 answer', (j) => Object.assign(j, { ok: false })]
      ];
      const orderOfCases = [];
      for (const [name, mutate] of cases) {
        tamper = async (route, req) => {
          if (req.method() === 'POST' && /\/manifest$/.test(req.url())) { const resp = await route.fetch(); const j = await resp.json(); await route.fulfill({ response: resp, body: JSON.stringify(mutate(j)) }); return true; }
          return false;
        };
        m0 = mark();
        const out = await pub(true); tamper = null;
        orderOfCases.push(name);
        check('the host answers with ' + name + ': refused in words', out.r.ok === false && /did not answer a publication|asked for a piece|upload ticket|host answered/.test(out.r.e), out.r);
        check('...and no chunk was sent (' + name + ')', chunks(m0).length === 0, chunks(m0));
      }
      // a believable ask for a piece that the host then refuses
      tamper = async (route, req) => {
        if (req.method() === 'POST' && /\/manifest$/.test(req.url())) { const resp = await route.fetch(); const j = await resp.json(); await route.fulfill({ response: resp, body: JSON.stringify(Object.assign(j, good())) }); return true; }
        return false;
      };
      m0 = mark();
      let out = await pub(true); tamper = null;
      check('the host asks for a piece and then refuses it (nothing waits): its own words come back and one chunk was tried', out.r.ok === false && /No manifest is waiting/.test(out.r.e) && chunks(m0).length === 1, [out.r, chunks(m0).length]);

      // the host's second read lies
      let postSeen = false;
      const lieAfter = (fn) => async (route, req) => {
        if (req.method() === 'POST' && /\/manifest$/.test(req.url())) { postSeen = true; return false; }
        if (req.method() === 'GET' && /\/manifest$/.test(req.url()) && postSeen) { postSeen = false; return fn(route); }
        return false;
      };
      const rewriteGet = (mutate) => async (route) => { const resp = await route.fetch(); const j = await resp.json(); await route.fulfill({ response: resp, body: JSON.stringify(mutate(j)) }); return true; };
      const lies = [
        ['an older version', rewriteGet((j) => Object.assign(j, { seq: j.seq - 1 })), /not that/],
        ['nothing published', async (route) => { await route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'Nothing is published at that name.' }) }); return true; }, /not that/],
        ['another manifest under the same version', rewriteGet((j) => { j.statement.msg.hello.manifest = Object.assign({}, j.statement.msg.hello.manifest, { items: [] }); return j; }), /not that/]
      ];
      for (const [name, fn, re] of lies) {
        postSeen = false; tamper = lieAfter(fn);
        out = await pub(true); tamper = null;
        check('the confirming read shows ' + name + ' though the host said live: the call is refused in words', out.r.ok === false && re.test(out.r.e), out.r);
      }
      postSeen = false; tamper = lieAfter(async (route) => { await route.abort('connectionreset'); return true; });
      out = await pub(true); tamper = null;
      check('the confirming read cannot be made: the call still succeeds because the host said live, and `confirmed` says false', out.r.ok && out.r.r.live === true && out.r.r.confirmed === false, out.r);
      postSeen = false; tamper = lieAfter(rewriteGet((j) => Object.assign(j, { seq: j.seq + 5 })));
      out = await pub(true); tamper = null;
      check('the confirming read shows a NEWER version (another device published meanwhile): the call succeeds with `confirmed` false', out.r.ok && out.r.r.confirmed === false, out.r);
    }

    // ---- the host's wrong answers to a chunk ---------------------------------------------------------------------------------------------------------
    phase = 'M';
    {
      const cases = [
        ['a number of bytes received that is not what was sent', (j, s) => ({ status: s, body: Object.assign(j, { received: j.received + 1 }) }), /does not match what was sent/],
        ['another piece\'s name', (j, s) => ({ status: s, body: Object.assign(j, { hash: 'f'.repeat(64) }) }), /does not match what was sent/],
        ['another size', (j, s) => ({ status: s, body: Object.assign(j, { size: j.size + 1 }) }), /does not match what was sent/],
        ['ok false in a 200', (j, s) => ({ status: s, body: { ok: false } }), /host answered 200/],
        ['a 409 that says it is no further on', () => ({ status: 409, body: { ok: false, error: 'Continue from there.', received: 0 } }), /Continue from there/],
        ['a 409 that says it holds more than the piece has', () => ({ status: 409, body: { ok: false, error: 'Too much.', received: PIC_SIZE + 5 } }), /Too much/],
        ['a 500', () => ({ status: 500, body: { ok: false, error: 'boom' } }), /boom/],
        ['a 429', () => ({ status: 429, body: { ok: false, error: 'Too many requests from you; wait a moment.' } }), /Too many requests/],
        ['text that is not JSON', () => ({ status: 200, raw: 'not json' }), /host answered 200/]
      ];
      for (const [name, mk, re] of cases) {
        await setProfile({ avatarUrl: dataUrl(picOf(++seedNo)) });
        tamper = async (route, req) => {
          if (req.method() === 'POST' && /\/pieces\//.test(req.url())) {
            const resp = await route.fetch(); let j = null; try { j = await resp.json(); } catch (e) { /* not json */ }
            const o = mk(j, resp.status());
            await route.fulfill(o.raw !== undefined ? { status: o.status, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: o.raw } : { status: o.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o.body) });
            return true;
          }
          return false;
        };
        m0 = mark();
        const out = await pub(true); tamper = null;
        check('the host answers a chunk with ' + name + ': refused in words that end with the way to carry on', out.r.ok === false && re.test(out.r.e) && /kept for a day/.test(out.r.e), out.r);
        check('...and the page did not go on (one chunk was sent)', chunks(m0).length === 1, chunks(m0).length);
      }
    }

    // ---- what the host says about the last chunk, a chunk size it may not set, a refused version --------------------------------------------------------------
    phase = 'X';
    {
      const lastChunkAnswer = (mutate) => async (route, req) => {
        if (wasRequest(req, CH)) { const resp = await route.fetch(); const j = await resp.json(); await route.fulfill({ response: resp, body: JSON.stringify(mutate(j)) }); return true; }
        return false;
      };
      // X1: a host that offers chunks bigger than the page's own cap
      const bx1 = await freshBanner();
      tamper = async (route, req) => {
        if (req.method() === 'POST' && /\/manifest$/.test(req.url())) { const resp = await route.fetch(); const j = await resp.json(); if (j.upload) j.upload.chunk = 4 * CH; await route.fulfill({ response: resp, body: JSON.stringify(j) }); return true; }
        return false;
      };
      m0 = mark();
      let out = await pub(true); tamper = null;
      check('X1 a host that names a chunk of 1 MB: the page still sends 256 KB at most at a time', out.r.ok && eq(sizeOffsets(m0), [0, CH]) && chunks(m0).every((w) => w.bytes <= CH), [out.r, chunks(m0).map((w) => [w.offset, w.bytes])]);
      check('...and the host serves that banner', (await pieceOf(sha256hex(bx1))).bytes.equals(bx1));

      // X2: the last chunk's answer says the page is not live yet, and the host's page shows it is
      await freshBanner();
      tamper = lastChunkAnswer((j) => Object.assign(j, { live: false }));
      out = await pub(true); tamper = null;
      check('X2 the last chunk is answered "not live" but the confirming read shows the page: the call succeeds, live and confirmed', out.r.ok && out.r.r.live === true && out.r.r.confirmed === true, out.r);

      // X3: ... and the confirming read cannot be made: the page cannot be said to be live
      await freshBanner();
      let afterLast = false;
      tamper = async (route, req) => {
        if (wasRequest(req, CH)) { afterLast = true; const resp = await route.fetch(); const j = await resp.json(); await route.fulfill({ response: resp, body: JSON.stringify(Object.assign(j, { live: false })) }); return true; }
        if (afterLast && req.method() === 'GET' && /\/manifest$/.test(req.url())) { await route.abort('connectionreset'); return true; }
        return false;
      };
      out = await pub(true); tamper = null;
      const rec3 = await keptRec(ADDR);
      check('X3 the last chunk is answered "not live" and the confirming read fails: the call is refused in words (the page is not said to be live)', out.r.ok === false && /did not say that the page is live/.test(out.r.e), out.r);
      check('...and the kept record says the send is not live', rec3.entry && rec3.entry.live === false, rec3);
      // X4: the host did in fact take it; the next press must not "carry on" with a version the host already serves
      const hostSeq = (await served()).j.seq;
      check('X4 (setup) the host did go live with that version though the page was not told', hostSeq === rec3.entry.seq, [hostSeq, rec3.entry]);
      out = await pub(true);
      check('...so the next press says it takes the place of that version and is the next one, not a send carried on', !/carrying on/.test(out.q.text) && new RegExp('version ' + (hostSeq + 1) + ' and takes the place of version ' + hostSeq).test(out.q.text) && out.r.ok && out.r.r.seq === hostSeq + 1, [out.q.text, out.r]);

      // X5: the last chunk is answered live and the confirming read cannot be made
      await freshBanner();
      afterLast = false;
      tamper = async (route, req) => {
        if (wasRequest(req, CH)) { afterLast = true; return false; }
        if (afterLast && req.method() === 'GET' && /\/manifest$/.test(req.url())) { await route.abort('connectionreset'); return true; }
        return false;
      };
      out = await pub(true); tamper = null;
      check('X5 the last chunk is answered "live" and the confirming read fails: the call succeeds, live, with confirmed false', out.r.ok && out.r.r.live === true && out.r.r.confirmed === false, out.r);

      // X6: the host refuses the version with a 409
      await freshBanner();
      tamper = async (route, req) => {
        if (req.method() === 'POST' && /\/manifest$/.test(req.url())) { await route.fulfill({ status: 409, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, error: 'Another page with this version is already held.' }) }); return true; }
        return false;
      };
      m0 = mark();
      out = await pub(true); tamper = null;
      check('X6 the host refuses the version (409): its words come back with "Press Publish again." and no chunk is sent', out.r.ok === false && /already held/.test(out.r.e) && /Press Publish again\./.test(out.r.e) && chunks(m0).length === 0, out.r);
    }

    // ---- this device loses its record: the host's version is the floor ------------------------------------------------------------------------
    phase = 'N';
    {
      const before = (await served()).j.seq;
      let q = keoCall(frame, 'host.forget', { host: H.host }); const fq = await ask(true); r = await q;
      check('(setup) the device forgets the host (its pinned key and its record of maya)', r.ok && r.r.names === 1 && r.r.key === true && /Forget/.test(fq.title), [r, fq]);
      const kept = await keptRec(ADDR);
      check('forgetting the host also removed what was kept about the published page', kept.entry === null && !kept.any.includes(ADDR) && !kept.names.includes(ADDR), kept);
      m0 = mark(); n0 = seenByHost.length;
      r = await keoCall(frame, 'host.publish', { address: ADDR });
      check('with no record of the name, publishing is refused in words with no question and no request', r.ok === false && /holds no record of/.test(r.e) && !(await questionUp()) && since(m0).length === 0, [r, since(m0)]);
      r = await claim('maya', H.host);
      check('(setup) the same identity claims maya again (the host refreshes the record)', r.ok && r.r.address === ADDR, r);
      const out = await pub(true);
      check('this device has no version of its own now: it carries on from the host\'s (' + before + '): the question says so and the answer is the next version', new RegExp('version ' + (before + 1) + ' and takes the place of version ' + before + '\\.').test(out.q.text) && out.r.ok && out.r.r.seq === before + 1, [out.q.text, out.r]);
    }

    // ---- the words of the question for every kind of item ---------------------------------------------------------------------------------
    phase = 'W';
    {
      r = await setProfile({ pronouns: 'she/her', links: [{ label: 'My site', url: 'https://example.org/maya' }, { label: 'Other', url: 'https://example.org/other' }], sunSign: 'Leo', moonSign: 'Pisces', risingSign: 'Virgo', ethAddress: '0x' + 'ab'.repeat(20),
        socialAccounts: [{ platform: 'fedi', url: 'https://example.social/@maya' }, { platform: 'mast', url: 'https://mast.example/@maya' }], orbit: { status: { label: 'Busy', emoji: '\u2615' }, spotlights: [{ label: 'Pal', handle: 'sam' }] } },
        { pronouns: 'anyone', links: 'anyone', sunSign: 'anyone', moonSign: 'anyone', risingSign: 'anyone', ethAddress: 'anyone', socialAccounts: 'anyone', orbit: 'anyone' });
      check('(setup) every kind of field is set to Anyone', r.ok, r);
      r = await keoCall(frame, 'badges.set', { badges: [{ id: 'lib00001', kind: 'library', visibility: 'anyone', label: 'Oakland Public Library', abbr: 'OPL' }, { id: 'team0001', kind: 'team', visibility: 'anyone', label: 'Warriors', abbr: 'GSW', color: '#1D428A', textColor: '#FDB927' }, { id: 'school01', kind: 'school', visibility: 'anyone', label: 'UC Berkeley', color: '#002676', textColor: '#FDB515' }] });
      check('(setup) three badges, all for Anyone', r.ok, r);
      m0 = mark();
      const out = await pub(false);
      check('the question lists every kind by its own words, accounts and links by number, badges in the plural', /your name, your pronouns, your bio, 2 links, your sun sign, your moon sign, your rising sign, your wallet address, 2 accounts, your orbit \(status and spotlights\), your picture, your banner and 3 badges\./.test(out.q.text) && !/not set to Anyone/.test(out.q.text), out.q.text);
      check('...it holds no value (not the wallet address, the accounts, the status or the spotlight)', !/0xabab|example\.social|mast\.example|Busy|sam|Leo|Pisces|Virgo/.test(out.q.text), out.q.text);
      check('...a "No" posts nothing', out.r.ok === false && posts(m0).length === 0, out.r);
      await sleep(noWait);
    }

    // ---- a second host, from nothing ---------------------------------------------------------------------------------------------------------------------
    phase = 'O';
    {
      m0 = mark();
      const out = await pub(true, ADDR2);
      check('a second host (nothing published there yet) is sent version 1, with no "takes the place"', out.r.ok && out.r.r.seq === 1 && !/takes the place/.test(out.q.text) && out.q.title === 'Publish your page at ' + ADDR2 + '?', [out.q, out.r]);
      check('...all three chunks went to it, to ITS port only', chunks(m0).length === 3 && since(m0).every((w) => w.port === String(H2.port)), since(m0).map((w) => w.port + ' ' + w.path));
      check('...and host one\'s page is as it was', (await served()).j.seq > 1);
    }

    // ---- moving a name drops what was kept about its page ------------------------------------------------------------------------------------------
    phase = 'O2';
    let H3 = await start({ dataDir: path.join(WORK, 'pub-host3-' + process.pid), dev: true, port: 0 }); toClose.push(H3);
    allowedPorts.add(String(H3.port));
    const ADDR3 = 'mina@' + H3.host;
    {
      const before = await keptRec(ADDR2);
      check('(setup) the page at the second host is in the kept record', before.entry && before.entry.live === true, before);
      const q = keoCall(frame, 'host.move', { address: ADDR2, host: H3.host }); const mq = await ask(true); r = await q;
      check('(setup) the name moves from the second host to a third', r.ok && r.r.status === 'moved' && r.r.to === ADDR3 && /Move/.test(mq.title), [r, mq.title]);
      const after = await keptRec(ADDR2);
      check('after the move the kept record has nothing about the page that was at the old address', after.entry === null && !after.any.includes(ADDR2) && !after.names.includes(ADDR2) && after.names.includes(ADDR3), after);
    }

    // ---- what the shell says it keeps about the page at each name (host.published) --------------------------------------------------------------------
    phase = 'S';
    {
      const PUBKEYS = ['address', 'at', 'confirmed', 'host', 'live', 'name', 'seq', 'sending'].sort(), RUNKEYS = ['bytes', 'bytesDone', 'now', 'piecesDone', 'pieces', 'step'].sort();
      const rowFor = (rows, a) => rows.find((x) => x.address === a);
      m0 = mark(); const n1 = seenByHost.length, s0 = await signCount();
      r = await keoCall(frame, 'host.published');
      const rows0 = r.ok ? r.r : [];
      check('host.published lists one row per held name, in address order, each with exactly the agreed members', r.ok && rows0.length >= 2 && rows0.every((x) => eq(Object.keys(x).sort(), PUBKEYS)) && eq(rows0.map((x) => x.address), rows0.map((x) => x.address).slice().sort()), r);
      const mr = rowFor(rows0, ADDR), mn = rowFor(rows0, ADDR3);
      const kept0 = await keptRec(ADDR);
      check('...the first name carries the version, time and read-back the kept record holds, and nothing is sending', !!mr && mr.seq === kept0.entry.seq && mr.live === true && mr.confirmed === true && mr.at === kept0.entry.at && Number.isFinite(Date.parse(mr.at)) && mr.sending === null && mr.host === H.host && mr.name === 'maya', [mr, kept0.entry]);
      check('...a name nothing was published at has no version, no time and nothing sending, and the address the name moved away from is not listed', !rowFor(rows0, ADDR2) && !!mn && mn.seq === null && mn.live === null && mn.at === null && mn.confirmed === null && mn.sending === null, mn);
      check('...asking sent nothing to any host, asked no question and no passkey', since(m0).length === 0 && seenByHost.length === n1 && !(await questionUp()) && (await signCount()) === s0, [since(m0), seenByHost.length - n1]);
      check('...and the answer holds no identity, hash, digest or ticket', !/did:keo|[0-9a-f]{64}|digest|ticket|Bearer/.test(JSON.stringify(rows0)), rows0);

      // a send whose chunks are slow: the progress is there to read while the call is still open
      r = await setProfile({ bannerUrl: dataUrl(bannerOf(21)) });
      tamper = async (route, req) => { if (req.method() === 'POST' && /\/pieces\//.test(new URL(req.url()).pathname)) await sleep(1200); return false; };
      const call = keoCall(frame, 'host.publish', { address: ADDR });
      await ask(true);
      const seen = []; let done = false; call.then(() => { done = true; });
      const t0 = Date.now();
      while (!done && Date.now() - t0 < 60000) { const x = await keoCall(frame, 'host.published'); const row = x.ok && rowFor(x.r, ADDR); if (row && row.sending) seen.push(row.sending); await sleep(150); }
      r = await call; if (r.ok) answers.push(r.r);
      tamper = null;
      check('(setup) the slow send went through', r.ok && r.r.live === true && r.r.sent.bytes === BANNER_SIZE, r);
      check('while it went, the progress had exactly the agreed members and a known step', seen.length >= 3 && seen.every((x) => eq(Object.keys(x).sort(), RUNKEYS) && ['statement', 'pieces', 'readback'].includes(x.step)), seen.slice(0, 3));
      const inPieces = seen.filter((x) => x.step === 'pieces');
      check('...it counted the banner in pieces: one piece, its whole size, bytes done never going down and passing the first chunk', inPieces.length >= 2 && inPieces.every((x) => x.now === 'banner' && x.pieces === 1 && x.bytes === BANNER_SIZE) && inPieces.every((x, i) => i === 0 || x.bytesDone >= inPieces[i - 1].bytesDone) && inPieces[inPieces.length - 1].bytesDone >= CH, inPieces);
      const after = (await keoCall(frame, 'host.published')).r, ar = rowFor(after, ADDR), kept1 = await keptRec(ADDR);
      check('...afterwards nothing is sending and the row holds the new version, live and read back', ar.sending === null && ar.seq === r.r.seq && ar.live === true && ar.confirmed === true && ar.seq === kept0.entry.seq + 1, ar);
      check('...the kept record holds that the second read showed the page', kept1.entry.confirmed === true && kept1.entry.seq === ar.seq, kept1.entry);

      // a send cut off for good: not live, not confirmed, nothing sending; carrying on makes it live and confirmed
      r = await setProfile({ bannerUrl: dataUrl(bannerOf(23)) });
      tamper = async (route, req) => { if (req.method() === 'POST' && /\/pieces\//.test(new URL(req.url()).pathname) && +new URL(req.url()).searchParams.get('offset') >= CH) { await route.abort('connectionreset'); return true; } return false; };
      let out = await pub(true);
      tamper = null;
      const cut = rowFor((await keoCall(frame, 'host.published')).r, ADDR), keptCut = await keptRec(ADDR);
      check('a send cut off for good is refused in words and the row says not live and not read back, with the version, and nothing sending', out.r.ok === false && cut.live === false && cut.confirmed === false && cut.sending === null && cut.seq === ar.seq + 1 && keptCut.entry.confirmed === false, [out.r, cut]);
      out = await pub(true);
      const fin = rowFor((await keoCall(frame, 'host.published')).r, ADDR);
      check('carrying on makes the same version live and read back', out.r.ok && out.r.r.seq === cut.seq && fin.live === true && fin.confirmed === true && fin.seq === cut.seq && /carrying on/.test(out.q.text), [out.r, fin]);
      // a send that went live but could not be read back
      r = await setProfile({ bio: 'A bio for the read back' });
      let sawPost = false;
      tamper = async (route, req) => { const u = new URL(req.url()); if (req.method() === 'POST' && /\/manifest$/.test(u.pathname)) sawPost = true; if (req.method() === 'GET' && /\/manifest$/.test(u.pathname) && sawPost) { sawPost = false; await route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false}' }); return true; } return false; };
      out = await pub(true);
      tamper = null;
      const nr = rowFor((await keoCall(frame, 'host.published')).r, ADDR);
      check('a page the host said was live whose read back failed is live but NOT confirmed, in the answer and in the row', out.r.ok && out.r.r.live === true && out.r.r.confirmed === false && nr.live === true && nr.confirmed === false && nr.seq === fin.seq + 1, [out.r, nr]);
    }

    // ---- leaving the name ------------------------------------------------------------------------------------------------------------------------------
    phase = 'Q';
    {
      const q = keoCall(frame, 'host.release', { address: ADDR }); await ask(true); r = await q;
      check('(setup) the identity leaves maya', r.ok && r.r.status === 'released', r);
      const kept = await keptRec(ADDR);
      check('leaving removed what was kept about the published page', kept.entry === null && !kept.any.includes(ADDR), kept);
      const g = await served();
      check('the host no longer serves the page (it was dropped with the name)', g.status === 410, g);
      r = await keoCall(frame, 'host.publish', { address: ADDR });
      check('publishing at a name that was left is refused in words, with no question', r.ok === false && /holds no record of/.test(r.e) && !(await questionUp()), r);
    }

    // ---- the host shows another key ---------------------------------------------------------------------------------------------------------------------
    phase = 'P';
    {
      // P0: the host is swapped for another key while the question is open: the send is refused, nothing is posted
      m0 = mark();
      const pp = keoCall(frame, 'host.publish', { address: ADDR3 });
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      const port3 = H3.port; await H3.close(); toClose.splice(toClose.indexOf(H3), 1);
      const H3b = await start({ dataDir: path.join(WORK, 'pub-host3b-' + process.pid), dev: true, port: port3 }); toClose.push(H3b);
      const seen2 = []; H3b.server.on('request', (req) => { seen2.push(req.method + ' ' + req.url); });
      await page.click('#keo-confirm button[data-ans="yes"]');
      r = await pp;
      check('P0 the host shows another key after the question was answered: the send is refused as a changed key and nothing is posted', r.ok === false && r.name === 'HostKeyChanged' && posts(m0).length === 0 && seen2.every((x) => !/^POST /.test(x)), [r, since(m0).map((w) => w.method + ' ' + w.path)]);
      m0 = mark(); seen2.length = 0;
      r = await keoCall(frame, 'host.publish', { address: ADDR3 });
      check('a host that now shows another key is refused in words that say it is not the one pinned', r.ok === false && /not the one pinned/.test(r.e) && r.name === 'HostKeyChanged', r);
      check('...no question was put, nothing was posted and the host saw only a read of its own key file', !(await questionUp()) && posts(m0).length === 0 && seen2.every((x) => /^GET \/\.well-known\/keo\/host\.json/.test(x)) && seen2.length >= 1, [since(m0), seen2]);
    }

    // ---- what the world was told -------------------------------------------------------------------------------------------------------------------------
    phase = 'R';
    {
      const tokens = [...new Set(wire.map((w) => w.auth).filter(Boolean).map((a) => a.replace(/^Bearer /, '')))];
      const text = JSON.stringify(answers);
      check('every answer the world was given has exactly the agreed members', answers.length > 10 && answers.every((a) => eq(Object.keys(a).sort(), ANSWER_KEYS)), answers.length);
      check('...and none holds an identity, a ticket, a key, a certificate or a statement', !/did:keo|Bearer|token|ticket|attestation|hello|bundle|sig"/i.test(text) && tokens.length > 3 && tokens.every((t) => !text.includes(t)), tokens.length);
      check('the shell page made no request to anything but the three hosts this test started', outside.length === 0, outside.slice(0, 5));
      check('no page error', errors.length === 0, errors.slice(0, 5));
    }
  } finally {
    for (const c of toClose.reverse()) { try { await c.close(); } catch (e) { /* closing */ } }
    try { await ctx.close(); } catch (e) { /* closed */ }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (errors.length) console.log(errors.join('\n'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
