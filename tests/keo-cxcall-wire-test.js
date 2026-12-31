// A CALL IN A PRIVATE CONSTELLATION (audio), IN THE SHELL PAGE (shell/keo-cxcall.js, keo-hostclient.js callTicket, the bridge ops cx.call, cx.call.state, cx.call.lower,
// cx.call.end; shell/keo-callclient.js and keo-callworker.js, the built copies of the relay's browser client and frame worker) against a REAL keo-server host with a call
// relay, a REAL keo-sfu relay with the real media worker (the sibling repository's own code), a second person made in Node who joins from a plain browser tab, and a
// virtual authenticator for the shell page's own identity. Real WebRTC over loopback, the browser's fake microphone (a beep) for the shell page and a tone for the tab.
//
// What it shows: the new files are in the package and loaded in order; every refusal that can be said up front is said in words with no panel, no microphone and no ticket
// asked for (nobody signed in, a bad address, an address the host does not hold, not a member, a constellation that is not private, a room with no calls, a private
// constellation with no key yet, a key that is due, a key this device does not hold); a good request raises the shell's panel that names the constellation as the shell parsed
// it and captures NOTHING until a real click on Join; Cancel ends it; Join captures the microphone (audio only, once), asks the host for ONE ticket and joins the relay;
// the other person hears the page and the page hears them, which only works when both seal under the same group key (the key the page holds and the one Node opened from the
// host's copy); a listener with the wrong key gets packets and no sound; the page takes no video the other person sends; the world may mute and never unmute, and a real click
// on Unmute brings the sound back; the other person leaving and the page leaving by a real click; the microphone is let go; the sign-out ends a call; nothing the world is
// told holds an identity, a key or a ticket.
// Phase N: the host's real ticket answer is changed on the way (another name or host, a relay address keo will not send a ticket to, a damaged or expired ticket): the call ends in words, the microphone is let go, no relay is asked; then the connection to the relay is cut in the middle of a call through a TCP pipe the test sits in.
// Phase O: the announcements. Joining makes ONE sealed post (an announcement that the page's person is in the call), and no passkey; leaving adds none when the host would refuse it (a key change was due), so the
// announcement stays until the time limit lets it go; the real reader reads the log with none disputed; a third member given the key makes the page's constellation list ANOTHER member's call for the world as
// { address, id, count, names } only, found by reading alone (no POST, no question, no passkey).
// Phase Q: a PERSON REMOVED IN THE MIDDLE OF A CALL (the removal cut-off, slice 1). A constellation Node's owner makes, with the page as an admin and two more people in a tab each; the
// page opens its key by Approve (one passkey) and joins; the owner removes one of them; the page's own timer finds it (no help from the test), the panel says the key is due and offers
// Renew key; a real click and the shell's question (worded as the panel's own); the page makes the new key without a passkey, hands it to the running call and the call goes on. What
// each ear hears is counted by streams whose decoded energy rises: the removed person hears nothing of the page after the switch; the other person hears nothing of it until Node
// hands THEIR tab the new key. A second removal made by Node: the key is sealed to the page, so the panel offers Approve new key; a real click, the shell's question, ONE passkey,
// and the page holds the key Node made and the call is given it.
// Phase R: a person taken out of the PARENT of a cluster in the middle of its call (a removal from a parent writes nothing in the cluster's log). A private parent and a private cluster with voice, made in Node;
// the page and a second person are in both and in the cluster's call; the owner takes the second person out of the parent: the cluster's log and list do not change, yet the relay closes their call with
// "removed", a ticket they had asked for before is refused, the host gives them no new one and takes no post from them in the cluster; the page's call goes on. Then the owner takes the PAGE's person out
// of the parent: its call ends with the plain sentence, the microphone is let go, and asking again gets the host's words (no ticket, nothing joins the relay).
// NOT shown: a real authenticator, a real microphone or speech (a beep and a tone), more than three people at once, a person removed from the constellation being CUT OFF from
// the relay (slice 2: the relay is not told, so they stay in the call), TLS or a relay on another machine, a headed run, what the panel looks like to a person (the panel's words and buttons are read, not judged).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxcall-wire-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds, so the run takes a few minutes.
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxcall-wire-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const SFU = path.join(SERVER, 'sfu');
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const callCard = require('./call-card.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const { build } = require(path.join(SFU, 'node_modules', 'esbuild'));
const { MediasoupEngine } = require(path.join(SFU, 'lib', 'engine-mediasoup.js'));
const { createRelay } = require(path.join(SFU, 'lib', 'relay.js'));
const workerBin = require(path.join(SFU, 'lib', 'worker-bin.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), kd = sh('keo-did.js');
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
const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 8000)) { try { if (await f()) return true; } catch (e) { /* not yet */ } await sleep(150); } return false; };
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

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
const hex = (b) => Buffer.from(b).toString('hex');

// What the test counts in the shell page, installed before any page script runs: how often the microphone was asked for (and with what), the streams handed out, and the
// peer connections made (so their statistics can be read). It only COUNTS and keeps references: it does not change what a call returns.
const COUNTERS = `(() => {
  if (window.__cc) return; window.__cc = { gum: [], streams: [], pcs: [] };
  const md = navigator.mediaDevices, gum = md && md.getUserMedia && md.getUserMedia.bind(md);
  if (gum) md.getUserMedia = async (c) => { window.__cc.gum.push(JSON.stringify(c)); if (window.__cc.failVideo && c && c.video) { const n = window.__cc.failVideo; window.__cc.failVideo = null; throw new DOMException('made to fail by the test', n); } const s = await gum(c); window.__cc.streams.push(s); return s; };
  const PC = window.RTCPeerConnection;
  if (PC) window.RTCPeerConnection = function (...a) { const pc = new PC(...a); window.__cc.pcs.push(pc); return pc; }, window.RTCPeerConnection.prototype = PC.prototype;
})();`;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  // ---- the package -----------------------------------------------------------------------------------------------------------------
  phase = 'A';
  for (const f of ['keo-cxcall.js', 'keo-callclient.js', 'keo-callworker.js', 'keo-hostclient.js', 'shell.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads the relay client and then the call module, both before shell.js and after the host client', at('keo-hostclient.js') > 0 && at('keo-hostclient.js') < at('keo-callclient.js') && at('keo-callclient.js') < at('keo-cxcall.js') && at('keo-cxcall.js') < at('shell.js'), [at('keo-hostclient.js'), at('keo-callclient.js'), at('keo-cxcall.js'), at('shell.js')]);

  // ---- a real host with a relay, and the media worker ------------------------------------------------------------------------------------
  phase = 'B';
  const chk = workerBin.check();
  if (!chk.ok) { console.error(chk.error); process.exit(1); }
  const secret = crypto.randomBytes(32), hostPort = await freePort(), relayPort = await freePort();
  const engine = await MediasoupEngine.create({ workerBin: chk.path, listenIp: '127.0.0.1', rtcMinPort: 43000, rtcMaxPort: 43999, logLevel: 'warn' });
  const relayLog = [];
  const relay = await createRelay({ host: 'localhost:' + hostPort, secret, engine, maxPeers: 8, port: relayPort, allowUnencryptedMedia: true, log: (l, t) => relayLog.push(l + ' ' + t) });
  const H = await start({ dataDir: path.join(WORK, 'cc-host-' + process.pid), dev: true, port: hostPort, relay: { secret, url: relay.url } });
  const origin = 'http://' + H.host;
  const toClose = [{ close: () => relay.close() }, H];
  check('the host and the relay agree on the host\'s name', H.host === 'localhost:' + hostPort, H.host);

  // the tab of the person made in Node: the sfu test page and its frame worker, built here and served over loopback
  const scratch = path.join(WORK, 'cc-tab'); fs.mkdirSync(scratch, { recursive: true });
  await build({ entryPoints: [path.join(SFU, 'tests', 'page', 'real-call-page.mjs')], bundle: true, format: 'iife', outfile: path.join(scratch, 'page.js'), logLevel: 'error' });
  await build({ entryPoints: [path.join(SFU, 'client', 'keo-frame-worker.mjs')], bundle: true, format: 'iife', outfile: path.join(scratch, 'frame-worker.js'), logLevel: 'error' });
  const tabSrv = http.createServer((q, s) => { if (q.url === '/frame-worker.js') { s.setHeader('content-type', 'text/javascript'); return s.end(fs.readFileSync(path.join(scratch, 'frame-worker.js'))); } s.setHeader('content-type', 'text/html'); s.end('<!doctype html><title>call</title>'); });
  await new Promise((r) => tabSrv.listen(0, '127.0.0.1', r)); toClose.push({ close: () => new Promise((r) => tabSrv.close(r)) });
  const tabOrigin = 'http://127.0.0.1:' + tabSrv.address().port;

  // ---- the browser ----------------------------------------------------------------------------------------------------------------------
  phase = 'C';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cc-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-gpu',
      '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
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
    await page.addInitScript(COUNTERS);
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
    check('the page has the call module and raised no error while loading its scripts', await page.evaluate(() => typeof window.keoCxCall === 'object' && typeof window.keoRelayClient.joinCall === 'function' && typeof window.keoHostClient.callTicket === 'function') && errors.filter((e) => !world(e)).length === 0, errors);
    check('the counters were installed in the shell page before its own scripts', await page.evaluate(() => !!window.__cc && typeof window.__cc.gum.push === 'function'));

    const ask = async (yes) => {
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const panel = () => page.evaluate(() => { const e = document.querySelector('#keo-cxcall'); return e && !e.hidden ? { title: e.querySelector('.title').textContent, address: e.querySelector('.title').title, status: e.querySelector('.status').textContent, buttons: [...e.querySelectorAll('button')].map((b) => b.textContent), people: [...e.querySelectorAll('.person')].map((p) => p.textContent) } : null; });
    const gums = () => page.evaluate(() => window.__cc.gum.slice());
    const hostReqs = () => outside.filter((x) => x.indexOf(origin) >= 0);
    const tickets = () => hostReqs().filter((x) => /\/call$/.test(x));

    // world events: the world frame hears every cxcall event (a listener added here only reads what arrives)
    await frame.evaluate(() => { window.__ev = []; window.addEventListener('message', (e) => { if (e.data && e.data.keo === 1 && e.data.event === 'cxcall') window.__ev.push(JSON.stringify(e.data.data)); }); });

    // ---- nobody signed in --------------------------------------------------------------------------------------------------------------------
    const out0 = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    check('with nobody signed in the call is refused with "Sign in", with no panel and no microphone', out0.ok === false && /Sign in/.test(out0.e) && (await panel()) === null && (await gums()).length === 0, out0);

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Caller' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    // ---- people made in Node, and the constellations --------------------------------------------------------------------------------------------
    phase = 'D';
    const people = {};
    for (const [n, k] of [['E', 'inception'], ['O', 'inception'], ['S', 'inception']]) people[n] = await F.makePerson(k);
    const { E, O, S } = people;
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
    const ticketFor = async (P, name) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-call-join', aud: origin, name }, { time: Date.now() });
      const res = await fetch(origin + '/c/' + name + '/call', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      return res.json();
    };
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall });
    toClose.push(registrar);
    const noWait = 10500;

    // the refusals: each said in words, with no panel, no microphone and no ticket
    await post('node-plain', O, 'genesis', { name: 'node-plain', host: H.host, policy: { join: 'open' } });
    await post('node-plain', O, 'member-add', { did: DID, role: 'member' });
    await post('node-other', O, 'genesis', { name: 'node-other', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('node-nokey', O, 'genesis', { name: 'node-nokey', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('node-nokey', O, 'member-add', { did: DID, role: 'member' });
    let p1 = keoCall(frame, 'cx.create', { name: 'vault', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes the private constellation vault and holds its first key', r.ok && r.r.keyed === true, r);
    cxOf.vault = (await summary('vault')).cx;
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/vault', name: 'vault-quiet', join: 'open' }); await ask(true); r = await p1;
    check('(setup) a private room of it with no calls', r.ok && r.r.keyed === true, r);

    phase = 'E';
    const refuse = async (address, re, label) => {
      const before = (await gums()).length, t0 = tickets().length;
      const o = await keoCall(frame, 'cx.call', { address });
      check(label, o.ok === false && re.test(o.e) && (await panel()) === null && (await gums()).length === before && tickets().length === t0 && !(await questionUp()), o);
    };
    await refuse('not an address', /address|constellation/i, 'an address that is not a constellation\'s is refused in words');
    await refuse(H.host + '/c/nowhere', /has no constellation named nowhere/, 'an address the host does not hold is refused in words');
    await refuse(H.host + '/c/node-other', /Only a member/, 'a constellation the person is not in is refused in words');
    await refuse(H.host + '/c/node-plain', /not private/, 'a constellation that is not private is refused in words (it has no key to seal the sound with)');
    await refuse(H.host + '/c/vault-quiet', /no calls/, 'a room that has no voice is refused in words');
    await refuse(H.host + '/c/node-nokey', /no key yet/, 'a private constellation with no key yet is refused in words');
    await post('vault', E, 'member-join', {});
    await refuse(H.host + '/c/vault', /key must be renewed/, 'a private constellation whose key is due (somebody came in) is refused in words');
    await sleep(500);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/vault' }); await ask(true); r = await p1;
    check('(setup) the page gives the key to the person who came in (epoch 2)', r.ok && r.r.reason === 'add', r);
    // the key Node opens from the host's copy: the one the page holds
    const nodeR = await readNode('vault'), e2 = nodeR.epoch(2), dl = await cl.fetchCopy({ origin, name: 'vault', get: nodeGet, reader: nodeR, epoch: 2, did: E.did });
    const opened = dl.ok && await ep.openEpoch(e2.body, E.ctx, { sealedTo: e2.sealedTo, download: dl.download });
    const K2 = opened && hex(opened.key);
    const pageK2 = await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 2), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf.vault);
    check('(setup) the person made in Node opens their copy of the key to the one the page holds', !!K2 && pageK2.ok && pageK2.r === K2, [!!K2, pageK2]);
    // a key this device does not hold: a second private constellation whose key is forgotten
    p1 = keoCall(frame, 'cx.create', { name: 'vault2', host: H.host, join: 'invite', sealed: true }); await ask(true); r = await p1;
    cxOf.vault2 = (await summary('vault2')).cx;
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), cxOf.vault2);
    await refuse(H.host + '/c/vault2', /does not hold the group's current key/, 'a key this device does not hold is refused in words, pointing at Approve');

    // ---- the panel: nothing captured until a click; Cancel ----------------------------------------------------------------------------------
    phase = 'F';
    const signs0 = await signCount();
    r = await keoCall(frame, 'cx.call', { address: 'http://' + H.host.toUpperCase() + '/c/Vault/' });
    check('a good request answers "asking" and raises the panel, which names the constellation as the shell parsed it and offers Join and Cancel', r.ok && eq(r.r, { address: H.host + '/c/vault', state: 'asking' }), r);
    let pn = await panel();
    check('the panel says the microphone will be turned on and that the sound is sealed, with Join call and Cancel', !!pn && pn.address === H.host + '/c/vault' && /turns on your microphone/.test(pn.status) && /sealed/.test(pn.status) && eq(pn.buttons, ['Join call', 'Cancel']), pn);
    // what the card tells a person BEFORE the click, for a constellation nobody has announced a call in: its name and where it is, what kind of call, that nobody is in it
    const cardF = await callCard.snapshot(page);
    check('the card names the constellation as the shell parsed it, says where it is, and offers the kind of call: a title "vault", the line "constellation · host", chips Voice only and Private (no chat chip: it is not a cluster)',
      !!cardF && cardF.title === 'vault' && cardF.address === H.host + '/c/vault' && cardF.activity === null && cardF.where === 'constellation \u00b7 ' + H.host && eq(cardF.chips, [{ text: 'Voice only', warn: false }, { text: 'Private', warn: false }]), cardF);
    check('with nobody announced it says "In the call", that nobody is, with the live dot grey, no pictures and no times, and that the others are told on Join',
      !!cardF && cardF.thereShown && cardF.label === 'In the call' && cardF.liveOff && /^Nobody is in the call yet\. You would be the first, and the other members are told when you join\.$/.test(cardF.empty || '') && cardF.pics === 0 && cardF.who === null && cardF.sub === null, cardF);
    check('the consent sentence sits under who is there and above the buttons Join call and Cancel; nothing overflows its box or the card; the card is on the screen',
      !!cardF && cardF.order && eq(cardF.over, []) && eq(cardF.outside, []) && cardF.inScreen && eq(cardF.buttons, ['Join call', 'Cancel']) && /^Pressing Join turns on your microphone\./.test(cardF.consent || ''), cardF);
    await sleep(800);
    check('nothing was captured and no ticket was asked for while the panel waits', (await gums()).length === 0 && tickets().length === 0, [await gums(), tickets()]);
    const reqsBeforeAgain = hostReqs().length;
    const again = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    check('a second request while the panel is up is refused in words', again.ok === false && /already in a call/.test(again.e), again);
    check('and it is refused before the host is asked anything', hostReqs().length === reqsBeforeAgain, hostReqs().slice(reqsBeforeAgain));
    await page.click('#keo-cxcall button.cancel');
    pn = await panel();
    check('Cancel ends it: the panel says so and offers Close; still no microphone and no ticket', !!pn && /did not join/.test(pn.status) && eq(pn.buttons, ['Close']) && (await gums()).length === 0 && tickets().length === 0, pn);
    await page.click('#keo-cxcall button.close');
    check('Close takes the panel away', (await panel()) === null && (await keoCall(frame, 'cx.call.state')).r === null);

    // the read that fills in who is there FAILS (the page's own reader is made to refuse once, by replacing the one function for a moment; nothing else is changed): the card still
    // comes, says in words that it could not be read, still offers Join, and the call itself is not hurt by it
    await page.evaluate(() => { window.__gatherReal = window.keoCxFeedLogic.gather; window.keoCxFeedLogic.gather = () => Promise.reject(new Error('read refused for the test')); });
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    const cardX = await callCard.snapshot(page);
    await page.evaluate(() => { window.keoCxFeedLogic.gather = window.__gatherReal; delete window.__gatherReal; });
    check('(setup) a request while the read of who is there fails is still answered "asking"', r.ok && r.r.state === 'asking', r);
    check('the card says in words that who is in the call could not be read, that the person can still join, draws no list and no pictures, and still offers Join call and Cancel',
      !!cardX && cardX.thereShown && cardX.label === 'In the call' && cardX.liveOff && cardX.fail === 'Who is in the call could not be read just now. You can still join.' && cardX.pics === 0 && cardX.who === null && eq(cardX.buttons, ['Join call', 'Cancel']) && eq(cardX.over, []), cardX);
    check('the kind of call and the name are still drawn without that read', !!cardX && cardX.title === 'vault' && eq(cardX.chips.map((c) => c.text), ['Voice only', 'Private']), cardX);
    await page.click('#keo-cxcall button.cancel'); await page.click('#keo-cxcall button.close');
    check('(setup) that card is closed again, nothing captured, no ticket', (await panel()) === null && (await gums()).length === 0 && tickets().length === 0);

    // ---- joining ---------------------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    await page.click('#keo-cxcall button.join');
    const active = await until(async () => { const s = (await keoCall(frame, 'cx.call.state')).r; return s && s.state === 'active'; }, 30000);
    const st = (await keoCall(frame, 'cx.call.state')).r;
    check('a real click on Join joins the call: the state is active, the microphone is on and the person is alone in it', active && st.mic === true && st.people === 1 && eq(st.names, ['You']), st);
    const g = await gums();
    check('the microphone was asked for once, for sound only', g.length === 1 && /"audio"/.test(g[0]) && /"video":false/.test(g[0]), g);
    check('exactly one ticket was asked of the host, by one POST to the call route of this constellation', eq(tickets().map((x) => x.replace(origin, '')), ['POST /c/vault/call']), tickets());
    check('the authenticator was not asked for it (the host\'s certificate was already held)', (await signCount()) === signs0, [signs0, await signCount()]);
    pn = await panel();
    check('the panel now says the call is on with the microphone on, and offers Mute and Leave', !!pn && /In the call/.test(pn.status) && /microphone on/.test(pn.status) && eq(pn.buttons, ['Mute', 'Leave']) && eq(pn.people, ['You']), pn);
    check('the relay holds one room with one person', relay.rooms.size === 1 && [...relay.rooms.values()][0].size === 1);
    const second = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    check('a second request while the call is on is refused in words, and the call goes on', second.ok === false && /already in a call/.test(second.e) && (await keoCall(frame, 'cx.call.state')).r.state === 'active', second);
    // a call over a connection with a friend (keo-call.js) cannot be started here for want of a friend: its state is stood in for, for the length of one request, by a page-side stub
    // of the one thing the module reads (keoCall.state), then put back. The stub changes nothing else.
    const busy = await page.evaluate(async (addr) => { const real = window.keoCall.state; window.keoCall.state = () => ({ state: 'active' }); try { await window.keoCxCall.start({ address: addr }); return 'started'; } catch (e) { return e.message; } finally { window.keoCall.state = real; } }, H.host + '/c/vault');
    check('while a call over a connection is going (its state stood in for) the request is refused in words', /call over a connection is going/.test(busy), busy);

    // ---- the other person joins from a tab ---------------------------------------------------------------------------------------------------
    phase = 'H';
    const mkTab = async () => { const c = await ctx.browser().newContext(); const t = await c.newPage(); t.on('pageerror', (e) => errors.push('TABERROR ' + String(e).slice(0, 200))); await t.goto(tabOrigin); await t.addScriptTag({ path: path.join(scratch, 'page.js') }); return t; };
    const tabE = await mkTab();
    const tk = await ticketFor(E, 'vault');
    check('the host gives the person made in Node a ticket naming this relay', tk.ok === true && tk.relay === relay.url, tk);
    const jE = await tabE.evaluate((o) => window.go(o), { relay: relay.url, ticket: tk.ticket, who: 'E', send: true, w: 320, h: 180, kbps: [80, 150, 250], sim: false, e2ee: { space: cxOf.vault, epoch: 2, keyHex: K2 }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check('the tab joined and is sending sound and a picture, sealed under the group key', jE && jE.sending === true, jE);
    // the shell page hears them: its receiver's decoded audio energy rises (only possible if the page opened the frames with the right key)
    const heard = async () => page.evaluate(async () => { let best = 0, n = 0; for (const pc of window.__cc.pcs) { if (pc.connectionState === 'closed') continue; for (const r of (await pc.getStats()).values()) if (r.type === 'inbound-rtp' && r.kind === 'audio') { n++; best = Math.max(best, r.totalAudioEnergy || 0); } } return { best, n }; });
    const gotAudio = await until(async () => (await heard()).best > 0, 20000);
    check('the page hears the other person: decoded sound arrives from them', gotAudio, await heard());
    const tabHears = async () => tabE.evaluate(async () => { const s = await window.stats(); return { best: Math.max(0, ...s.inA.map((a) => a.energy || 0)), n: s.inA.length }; });
    const tabGot = await until(async () => (await tabHears()).best > 0, 20000);
    check('the other person hears the page: decoded sound arrives from the page, which holds the same key', tabGot, await tabHears());
    const stNow = (await keoCall(frame, 'cx.call.state')).r;
    check('the page now shows two people: "You" and "Someone" (the person has no name on the host)', stNow.people === 2 && eq(stNow.names.slice().sort(), ['Someone', 'You']), stNow);
    pn = await panel();
    check('the panel lists them', !!pn && eq(pn.people.slice().sort(), ['Someone', 'You']), pn);
    const shellStats = await page.evaluate(async () => { const out = { inA: 0, inV: 0, outA: 0, outV: 0 }; for (const pc of window.__cc.pcs) { if (pc.connectionState === 'closed') continue; for (const r of (await pc.getStats()).values()) { if (r.type === 'inbound-rtp' && r.ssrc !== 1234) out[r.kind === 'audio' ? 'inA' : 'inV']++; if (r.type === 'outbound-rtp') out[r.kind === 'audio' ? 'outA' : 'outV']++; } } return out; });
    check('the page takes the other person\'s sound and none of their video, and sends sound and no video', shellStats.inA === 1 && shellStats.inV === 0 && shellStats.outA === 1 && shellStats.outV === 0, shellStats);
    check('one audio element plays the other person\'s sound, placed by the shell page', (await page.evaluate(() => document.querySelectorAll('audio[data-keo-cxcall-audio]').length)) === 1);
    const evs = await frame.evaluate(() => window.__ev.slice());
    check('the world heard the call\'s states as text: asking, ended, asking, joining, active, with names and counts and no identity, key or ticket', evs.length >= 5 && !/did:keo|ticket|"key"|k1\./.test(evs.join('')) && JSON.parse(evs[evs.length - 1]).people === 2, evs.slice(-3));

    // ---- a listener with the wrong key hears nothing ----------------------------------------------------------------------------------
    phase = 'I';
    await post('vault', S, 'member-join', {});
    const tabW = await mkTab();
    const tk2 = await ticketFor(S, 'vault');
    const wrong = crypto.randomBytes(32).toString('hex');
    const jW = await tabW.evaluate((o) => window.go(o), { relay: relay.url, ticket: tk2.ticket, who: 'W', send: false, e2ee: { space: cxOf.vault, epoch: 2, keyHex: wrong }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check('a third member (who has not been given the key) joins from another tab with a WRONG key', jW && !jW.error, jW);
    await sleep(9000);
    const wSt = await tabW.evaluate(async () => { const f = await window.followState(); const c = await window.workerCounts(); return { f, c: c.counts }; });
    const wAudio = wSt.f.filter((x) => x.kind === 'audio');
    check('it is given the packets of both people and decodes no sound: its worker drops every frame it cannot open (a bad tag)', wAudio.length >= 1 && wAudio.every((x) => x.packets > 20 && (x.level || 0) === 0) && (wSt.c.dropped.tag || 0) > 20 && wSt.c.opened === 0, wSt);
    await tabW.evaluate(() => window.leave());

    // ---- the world may mute, never unmute; a real click unmutes -------------------------------------------------------------------------------
    phase = 'J';
    const bad = await keoCall(frame, 'cx.call.lower', { what: 'camera' });
    check('the world may only turn the microphone off: another request is refused in words', bad.ok === false && /only turn the microphone off/.test(bad.e), bad);
    const lowered = await keoCall(frame, 'cx.call.lower', { what: 'mic' });
    check('the world turns the microphone off and is told so', lowered.ok && lowered.r.mic === false, lowered);
    pn = await panel();
    check('the panel shows it: microphone off, and the button now says Unmute', !!pn && /microphone off/.test(pn.status) && eq(pn.buttons, ['Unmute', 'Leave']), pn);
    const level = async (secs) => { let best = 0; const t0 = Date.now(); while (Date.now() - t0 < secs * 1000) { const s = await tabE.evaluate(async () => { const x = await window.followState(); return x.filter((e) => e.kind === 'audio').map((e) => e.level); }); best = Math.max(best, ...s, 0); await sleep(200); } return best; };
    await sleep(1500);
    const muted = await level(4);
    check('while muted the other person hears no sound from the page', muted === 0, muted);
    r = await keoCall(frame, 'cx.call.lower', { what: 'mic' });
    check('lowering again changes nothing and the world has no way to turn it on', r.ok && r.r.mic === false);
    await page.click('#keo-cxcall button.mute');
    check('a real click on Unmute turns the microphone on', (await keoCall(frame, 'cx.call.state')).r.mic === true && /microphone on/.test((await panel()).status));
    const unmuted = await until(async () => (await level(2)) > 0, 20000);
    check('and the other person hears the page again', unmuted);

    // ---- the other person leaves; the page leaves ---------------------------------------------------------------------------------------------
    phase = 'K';
    await tabE.evaluate(() => window.leave());
    const alone = await until(async () => { const s = (await keoCall(frame, 'cx.call.state')).r; return s && s.people === 1; }, 15000);
    check('when the other person leaves the page shows one person again and its audio element is taken away', alone && (await page.evaluate(() => document.querySelectorAll('audio[data-keo-cxcall-audio]').length)) === 0);
    const streams = await page.evaluate(() => window.__cc.streams.length);
    await page.click('#keo-cxcall button.hang');
    pn = await panel();
    check('a real click on Leave ends the call: the panel says so and offers Close', !!pn && /You left the call/.test(pn.status) && eq(pn.buttons, ['Close']), pn);
    const ended = await page.evaluate(() => window.__cc.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended')));
    check('the microphone was let go (every track of every stream handed out has ended)', streams === 1 && ended, streams);
    check('the relay holds no room any more', await until(async () => relay.rooms.size === 0, 8000), relay.rooms.size);
    await page.click('#keo-cxcall button.close');

    // ---- the others are told: the sealed announcements in the host's log, and the notice's data (cx.calls) ------------------------------------------------------
    phase = 'O';
    const PX = sh('keo-cxpost.js'), FD = sh('keo-cxfeed.js');
    const bytesOf = (h) => Uint8Array.from(Buffer.from(h, 'hex'));
    const K2b = bytesOf(K2);
    let K3b = null;
    // every announcement in the host's log of a constellation that Node can open with the keys given, oldest first: { author, seq, signal, epoch }
    const signalsOf = async (name, keyOf) => {
      const rd = await readNode(name), out = [];
      for (const p of rd.posts()) {
        const kk = keyOf(p.epoch); if (!kk) continue;
        try { const g = await PX.openAny({ kind: 'sealed', sealed: p.sealed }, kk, { space: cxOf[name], author: p.author, epoch: p.epoch }); if (g.signal) out.push({ author: p.author, seq: p.seq, signal: g.signal, epoch: p.epoch }); } catch (e) { /* not for this key */ }
      }
      return out;
    };
    const mineOf = async (name, keyOf) => (await signalsOf(name, keyOf)).filter((x) => x.author === DID).map((x) => x.signal);
    const oldKeys = (n) => (n === 2 ? K2b : null);
    check('Joining in phase G made ONE announcement in the host\'s log, as the page\'s own identity, sealed under the key of that time: "started"', eq(await mineOf('vault', oldKeys), ['started']), await signalsOf('vault', oldKeys));
    check('Leaving did not add an "ended" (somebody joined meanwhile, so the key was due and the host takes no post): the call ended, the announcement stays until it ages out', eq(await mineOf('vault', oldKeys), ['started']));
    check('the log the real reader reads from the host holds no disputed entry after those posts', (await readNode('vault')).info().disputed.length === 0);
    check('the page asked the authenticator for nothing in all of that (the host\'s certificate was held)', (await signCount()) === signs0, [signs0, await signCount()]);

    // the key change that lets people post again, and the key it made
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/vault' }); await ask(true); r = await p1;
    check('(setup) the page gives the key to the third member (epoch 3)', r.ok && r.r.reason === 'add', r);
    const pageK3 = await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 3), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf.vault);
    K3b = pageK3.ok && bytesOf(pageK3.r);
    check('(setup) the page holds the key of epoch 3', !!K3b && K3b.length === 32, pageK3);
    const allKeys = (n) => (n === 2 ? K2b : n === 3 ? K3b : null);

    // a call another member is in: Node makes the announcement (as E, sealed with the key the page holds), the shell page finds it
    const eStart = await PX.sealSignal(K3b, { space: cxOf.vault, epoch: 3, author: E.did }, 'started');
    await post('vault', E, 'post', eStart);
    const postsToHost = () => hostReqs().filter((x) => /^POST /.test(x)).length;
    const posts0 = postsToHost(), asked0 = await signCount();
    let calls = null;
    const gotCall = await until(async () => { const o = await keoCall(frame, 'cx.calls'); calls = o.ok ? o.r : null; return !!calls && calls.calls.length === 1; }, 30000);
    check('the world is told of the call another member is in: one call, this constellation, one person, named "Someone" (the host has given them no name)', gotCall && calls.calls[0].address === H.host + '/c/vault' && calls.calls[0].count === 1 && eq(calls.calls[0].names, ['Someone']), calls);
    check('what the world gets is the address, an id, a count and names, and no identity, key or sealed text', eq(Object.keys(calls.calls[0]).sort(), ['address', 'count', 'id', 'names']) && typeof calls.calls[0].id === 'string' && !/did:keo|"ct"|salt|suite/.test(JSON.stringify(calls)), calls);
    check('finding it was reading only: no POST to the host, no question, no passkey', postsToHost() === posts0 && (await signCount()) === asked0 && !(await questionUp()), [posts0, postsToHost()]);
    const id1 = calls.calls[0].id;

    // dismissing
    let dm = await keoCall(frame, 'cx.calls.dismiss', { address: H.host + '/c/vault', id: id1 });
    check('Dismiss hides it for this session', dm.ok && dm.r.dismissed === true && (await keoCall(frame, 'cx.calls')).r.calls.length === 0, dm);
    dm = await keoCall(frame, 'cx.calls.dismiss', { address: H.host + '/c/vault', id: 'nope' });
    check('dismissing something that is not shown keeps nothing', dm.ok && dm.r.dismissed === false);
    dm = await keoCall(frame, 'cx.calls.dismiss', { address: 'evil.example/c/x', id: id1 });
    check('and so does an address the world made up', dm.ok && dm.r.dismissed === false);

    // the call ends and another begins: shown again with a new id; the page scans at once through its own module (the op itself reads at most once a minute)
    const rescan = () => page.evaluate(() => window.keoCxCalls.scan(true).then((l) => !!l));
    await post('vault', E, 'post', await PX.sealSignal(K3b, { space: cxOf.vault, epoch: 3, author: E.did }, 'ended'));
    await rescan();
    check('when the other member leaves the call is gone from what the world is told', (await keoCall(frame, 'cx.calls')).r.calls.length === 0);
    await post('vault', E, 'post', await PX.sealSignal(K3b, { space: cxOf.vault, epoch: 3, author: E.did }, 'started'));
    await rescan();
    const relist = (await keoCall(frame, 'cx.calls')).r;
    check('and a new call by them is shown again, with a new id (the dismissal was for the old one)', relist.calls.length === 1 && relist.calls[0].id !== id1, [relist, id1]);

    // the page joins that call: nothing is told to it about its own call; the announcement goes into the log; the panel says the others were told
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    check('(setup) the page asks to join the call in vault again', r.ok && r.r.state === 'asking', r);
    pn = await panel();
    check('before the click the panel says the others will be told', !!pn && /Members are told when you join and when you leave/.test(pn.status), pn);
    // another member is in a call: the card shows who, with the host's own time of their announcement; the page's own earlier announcement is not counted
    const cardO = await callCard.snapshot(page);
    const nMembers = Object.keys((await readNode('vault')).info().members).length;
    check('with another member in a call the card says so: "In the call" with a live dot, ONE picture drawn (decoded, a data address), and the sentence "Somebody is in the call" (the host gave them no name, so none is made up)',
      !!cardO && cardO.thereShown && cardO.label === 'In the call' && !cardO.liveOff && cardO.pics === 1 && cardO.picsOk && cardO.who === 'Somebody is in the call' && cardO.empty === null && cardO.fail === null, cardO);
    check('and says when it began and how many of the members that is, from the host\'s time and the log\'s members (the page\'s own earlier announcement is not counted)',
      !!cardO && new RegExp('^Started (less than a minute|about \\d+ minutes?) ago \u00b7 1 of ' + nMembers + ' members$').test(cardO.sub || ''), [cardO && cardO.sub, nMembers]);
    check('the card with people in it is laid out as designed and fits: nothing overflows, nothing outside the card, the card on the screen',
      !!cardO && cardO.order && eq(cardO.over, []) && eq(cardO.outside, []) && cardO.inScreen, cardO);
    await page.screenshot({ path: path.join(WORK, 'cc-card-people.png') });
    check('while the panel only asks, nothing new is announced (the one "started" in the log is the first call\'s)', eq(await mineOf('vault', allKeys), ['started']));
    await page.click('#keo-cxcall button.join');
    const act2 = await until(async () => { const s = (await keoCall(frame, 'cx.call.state')).r; return s && s.state === 'active'; }, 30000);
    check('Join works: the call is active', act2);
    const told = await until(async () => eq(await mineOf('vault', allKeys), ['started', 'started']), 15000);
    const mineNow = (await signalsOf('vault', allKeys)).filter((x) => x.author === DID);
    check('a second "started" by the page is in the host\'s log, sealed under epoch 3 (the first was under epoch 2)', told && eq(mineNow.map((x) => x.epoch), [2, 3]), mineNow);
    check('the panel says the other members were told', await until(async () => /The other members were told/.test(await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent)), 8000));
    check('the world is not shown the call it is in itself', (await keoCall(frame, 'cx.calls')).r.calls.length === 0);
    await page.click('#keo-cxcall button.hang');
    const leftSeen = await until(async () => eq(await mineOf('vault', allKeys), ['started', 'started', 'ended']), 15000);
    check('leaving puts "ended" after it in the log', leftSeen, await mineOf('vault', allKeys));
    await page.click('#keo-cxcall button.close');
    check('and the other member\'s call is shown to the page again once it has left its own', (await keoCall(frame, 'cx.calls')).r.calls.length === 1);

    // what Node works out from the host's log: who is in a call
    const resN = await FD.gather({ reader: await readNode('vault'), keys: { get: async (space, n) => allKeys(n) }, post: PX });
    const inCall = FD.callsOf(resN, Date.now(), 2 * 60 * 60 * 1000);
    check('read from the log by the reader\'s own rule: only the other member is in a call; the page\'s latest announcement is "ended"', inCall.count === 1 && inCall.people[0].author === E.did, inCall);
    check('and no announcement is drawn as a card or counted as broken', FD.feedPage(resN, PX, {}).postcards.length === 0 && resN.broken === 0, [resN.broken]);
    check('the log has no disputed entry and the host holds exactly the announcements made', (await readNode('vault')).info().disputed.length === 0);

    // ---- a host that answers the ticket request wrongly; a relay that is cut ---------------------------------------------------------------------------
    // The host is the real one; the test changes ITS ANSWER on the way (the browser's own request interception), so the page meets a host that says something false. The
    // microphone is captured BEFORE the ticket is asked for, so each of these leaves a microphone that only the module itself can let go (no call exists to do it).
    phase = 'N';
    await sleep(500);
    // (the key change for the third member who came in was made in phase O, where the announcements needed it)
    check('(setup) the key is current: no key change is due', (await readNode('vault')).plan().due === false);
    let mode = null;
    await ctx.route((u) => { try { return /\/c\/vault\/call$/.test(new URL(u).pathname); } catch (e) { return false; } }, async (route) => {
      if (!mode || route.request().method() !== 'POST') return route.continue();
      const real = await route.fetch(); const j = await real.json();
      return route.fulfill({ response: real, json: mode(j) });
    });
    const endedPanel = async () => until(async () => { const q = await panel(); return q && eq(q.buttons, ['Close']); }, 25000);
    const bads = [
      ['an answer for another constellation\'s name', (j) => Object.assign({}, j, { name: 'vault-x' }), /answer is for another constellation/],
      ['an answer for another host', (j) => Object.assign({}, j, { host: 'other.example' }), /answer is for another constellation/],
      ['a relay at a plain web address on another machine', (j) => Object.assign({}, j, { relay: 'http://relay.example:8080' }), /will not send a ticket to/],
      ['a relay address with a path', (j) => Object.assign({}, j, { relay: relay.url + '/x' }), /will not send a ticket to/],
      ['a relay address with a password in it', (j) => Object.assign({}, j, { relay: 'http://user:pass@' + relay.url.replace(/^http:\/\//, '') }), /will not send a ticket to/],
      ['something that is not a ticket', (j) => Object.assign({}, j, { ticket: 'nope' }), /holds no ticket this version can use/],
      ['a ticket that has already run out', (j) => Object.assign({}, j, { expires: new Date(Date.now() - 3600000).toISOString() }), /already run out/]
    ];
    for (const [label, f, re] of bads) {
      mode = f;
      const nReq = outside.length, nStreams = await page.evaluate(() => window.__cc.streams.length);
      const o = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
      if (!o.ok) throw new Error('cx.call refused before the case "' + label + '": ' + JSON.stringify(o));
      await page.click('#keo-cxcall button.join');
      const done = await endedPanel();
      pn = await panel();
      check('the host answers with ' + label + ': the call ends in the page\'s own words and offers Close', o.ok && done && re.test(pn.status), pn);
      const st2 = await page.evaluate(() => ({ n: window.__cc.streams.length, live: window.__cc.streams.filter((s) => s.getTracks().some((t) => t.readyState !== 'ended')).length }));
      check('  the microphone it had captured is let go (one stream was made and none is live)', st2.n === nStreams + 1 && st2.live === 0, [nStreams, st2]);
      const toRelay = outside.slice(nReq).filter((x) => x.indexOf(relay.url) >= 0 || /relay\.example/.test(x));
      check('  nothing was sent to any relay, and the real relay holds no room', toRelay.length === 0 && relay.rooms.size === 0, toRelay);
      await page.click('#keo-cxcall button.close');
    }
    mode = null;
    // a relay that is cut in the middle of a call: the test sits between the page and the relay (a plain TCP pipe) and breaks the connections. Only what the page asks the relay
    // for goes through it: the host's real ticket is given a new relay address.
    const pipes = new Set();
    const proxy = net.createServer((c) => {
      const u = net.connect(relayPort, '127.0.0.1'); pipes.add(c); pipes.add(u); c.pipe(u); u.pipe(c);
      const gone = () => { c.destroy(); u.destroy(); }; c.on('error', gone); u.on('error', gone); c.on('close', gone); u.on('close', gone);
    });
    await new Promise((res) => proxy.listen(0, '127.0.0.1', res));
    toClose.push({ close: () => { pipes.forEach((s) => s.destroy()); return new Promise((res) => proxy.close(res)); } });
    const proxyUrl = 'http://127.0.0.1:' + proxy.address().port;
    mode = (j) => Object.assign({}, j, { relay: proxyUrl });
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault' });
    await page.click('#keo-cxcall button.join');
    const onProxy = await until(async () => { const s = (await keoCall(frame, 'cx.call.state')).r; return s && s.state === 'active'; }, 30000);
    check('a call is joined through the test\'s pipe to the relay (the relay holds one person)', onProxy && pipes.size > 0 && relay.rooms.size === 1, [onProxy, pipes.size, relay.rooms.size]);
    pipes.forEach((s) => s.destroy());
    const lost = await endedPanel();
    pn = await panel();
    check('when the connection to the relay breaks with no word the call ends and the panel says it was lost', lost && /connection to the call was lost/.test(pn.status), pn);
    check('  the world was told it ended, and the microphone was let go', (await keoCall(frame, 'cx.call.state')).r.state === 'ended' && await page.evaluate(() => window.__cc.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
    check('  the relay holds no room any more', await until(async () => relay.rooms.size === 0, 10000), relay.rooms.size);
    await page.click('#keo-cxcall button.close');
    mode = null;
    const tL = tickets().length;

    // ---- signing out ends a call --------------------------------------------------------------------------------------------------------------------

    // ---- a person removed in the middle of a call (the removal cut-off, slice 1) ---------------------------------------------------------------------
    phase = 'Q';
    const R = 'vault-r';
    const postX = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const proofQ = await inPage(page, () => window.keoIdentity.deviceProof().then((x) => ({ inception: x.inception, sigs: x.sigs, events: x.events })));
    const verQ = proofQ.ok && await kd.verifyLog(proofQ.r, DID);
    check('(setup) the page\'s identity publishes a mail key in its own log, so Node can seal a key to it', !!(verQ && verQ.ok && verQ.state.encryption && verQ.state.encryption.key), verQ && verQ.error);
    const pageP = { did: DID, state: verQ.state };
    const sealQ = (list) => list.slice().sort().map((d) => ({ did: d, encryption: ([E, O, S, pageP].find((q) => q.did === d)).state.encryption }));
    await postX(R, O, 'genesis', { name: R, host: H.host, policy: { join: 'invite', sealed: true } });
    await postX(R, O, 'member-add', { did: DID, role: 'admin' }); await postX(R, O, 'member-add', { did: E.did }); await postX(R, O, 'member-add', { did: S.did });
    const q1 = await ep.makeEpoch({ space: cxOf[R], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealQ([O.did, DID, E.did, S.did]) });
    await postX(R, O, 'epoch', q1.body, q1.copies);
    const KQ1 = hex(q1.key);
    // the page can only seal a new key to people whose identity log it has seen: a member shows theirs by authoring something, so each of the two Node members posts once
    for (const P of [E, S]) await postX(R, P, 'post', await PX.sealSignal(Uint8Array.from(Buffer.from(KQ1, 'hex')), { space: cxOf[R], epoch: 1, author: P.did }, 'ended'));
    p1 = keoCall(frame, 'cx.add', { address: H.host + '/c/' + R }); await ask(true); r = await p1;
    check('(setup) the page puts the constellation Node made on its list', r.ok, r);
    const signsQ0 = await signCount();
    p1 = keoCall(frame, 'cx.approve', {}); const qa = await ask(true); r = await p1;
    check('(setup) the page opens its key by Approve: ONE passkey, and the key is the one Node made', r.ok && (await signCount()) === signsQ0 + 1 &&
      (await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 1), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf[R])).r === KQ1, [r, signsQ0, await signCount()]);
    check('  (the approval\'s question from the world is worded as the world\'s: "Your webputer asked for this")', /Your webputer asked for this/.test(qa.text), qa);
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/' + R });
    check('(setup) the page asks to join the call in the constellation Node made', r.ok && r.r.state === 'asking', r);
    await page.click('#keo-cxcall button.join');
    check('(setup) the page is in the call', await until(async () => { const x = (await keoCall(frame, 'cx.call.state')).r; return x && x.state === 'active'; }, 30000));
    const tabQE = await mkTab(), tabQS = await mkTab();
    const tkE = await ticketFor(E, R), tkS = await ticketFor(S, R);
    const tkEold = await ticketFor(E, R);     // asked for before the removal and kept unused: the relay must refuse it afterwards
    const jQE = await tabQE.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkE.ticket, who: 'E', send: true, w: 320, h: 180, kbps: [80, 150, 250], sim: false, e2ee: { space: cxOf[R], epoch: 1, keyHex: KQ1 }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    const jQS = await tabQS.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkS.ticket, who: 'S', send: false, e2ee: { space: cxOf[R], epoch: 1, keyHex: KQ1 }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check('(setup) the two other members are in the call: one sends, one only listens', jQE && jQE.sending === true && jQS && jQS.sending === false && !jQS.error, [jQE, jQS]);
    // which ears hear sound: the number of incoming audio streams whose decoded energy rises over three seconds (streams are told apart by their place in the list, which does not change)
    const tabEnergies = (t) => t.evaluate(async () => (await window.stats()).inA.map((a) => a.energy || 0));
    const pageEnergies = () => page.evaluate(async () => { const out = []; for (const pc of window.__cc.pcs) { if (pc.connectionState === 'closed') continue; for (const x of (await pc.getStats()).values()) if (x.type === 'inbound-rtp' && x.kind === 'audio') out.push(x.totalAudioEnergy || 0); } return out; });
    const rising = async (get) => { const a = await get(); await sleep(3000); const b = await get(); return b.filter((x, i) => x > (a[i] || 0)).length; };
    await until(async () => (await rising(() => tabEnergies(tabQS))) >= 2, 40000);
    const before = { page: await rising(pageEnergies), listener: await rising(() => tabEnergies(tabQS)), sender: await rising(() => tabEnergies(tabQE)) };
    check('before anything changes every ear hears: the page hears one stream (the person who sends), the person who listens hears two (the page and the other), the other hears one (the page)', eq(before, { page: 1, listener: 2, sender: 1 }), before);
    pn = await panel();
    check('no warning and no key button while nobody has left', !!pn && eq(pn.buttons, ['Mute', 'Leave']) && !/left/.test(await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent)), pn);

    // Node's owner removes one of them: the page finds it with its OWN timer (15 seconds), nothing asks it to look
    const logOf = (t) => t.evaluate(() => window.log()).catch(() => []);
    await postX(R, O, 'member-remove', { did: E.did });
    const signsQ1 = await signCount(), postsQ1 = hostReqs().filter((x) => /^POST /.test(x)).length;
    // the removal is slice 2's part: the host tells the relay as soon as it takes the event, so the person is dropped within moments, with nobody pressing anything
    const droppedE = await until(async () => (await logOf(tabQE)).includes('closed removed'), 15000);
    check('the host told the relay: the call of the removed person is closed by the relay with the reason "removed", within seconds and before anything on the page has looked', droppedE, await logOf(tabQE));
    check('  the call holds the page and the other person only, and the other person was told somebody left', await until(async () => relay.rooms.get(cxOf[R]) && relay.rooms.get(cxOf[R]).size === 2, 10000) && (await logOf(tabQS)).some((l) => /^left /.test(l)), [relay.rooms.get(cxOf[R]) && relay.rooms.get(cxOf[R]).size, await logOf(tabQS)]);
    const reE = await tabQE.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkEold.ticket, who: 'E', send: false, w: 320, h: 180, kbps: [80], sim: false, e2ee: { space: cxOf[R], epoch: 1, keyHex: KQ1 }, follow: {} }).then((x) => ({ joined: true, x }), (e) => ({ error: String(e).slice(0, 300) }));
    check('  a ticket the removed person asked for before the removal is refused by the relay in words, and nothing is added to the call', !!reE.error && /no longer a member/.test(reE.error) && relay.rooms.get(cxOf[R]).size === 2, [reE, relay.rooms.get(cxOf[R]).size]);
    const warned = await until(async () => { const q = await panel(); return q && q.buttons.includes('Renew key'); }, 40000);
    pn = await panel();
    const noteQ = await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent);
    check('the page\'s own timer finds the removal: the call goes on, the panel says somebody left and the key is not renewed, and offers Renew key (the page is an admin)',
      warned && /Somebody left/.test(noteQ) && /could still hear/.test(noteQ) && eq(pn.buttons, ['Renew key', 'Mute', 'Leave']) && (await keoCall(frame, 'cx.call.state')).r.state === 'active', [pn, noteQ]);
    check('  finding it was reading only: no post, no passkey, no question', hostReqs().filter((x) => /^POST /.test(x)).length === postsQ1 && (await signCount()) === signsQ1 && !(await questionUp()));
    check('  the page no longer hears the removed person (no stream of the page rises) though no new key has been made yet', (await rising(pageEnergies)) === 0, await pageEnergies());

    // Renew key: a real click, the shell's own question, no passkey (the page makes the key itself)
    await page.click('#keo-cxcall button.renew');
    const qr = await ask(true);
    check('the question names the constellation, says it makes a new key so the person who left cannot read what is posted next, and says the person pressed Renew key in the call panel',
      /Give out the key of /.test(qr.title) && qr.title.indexOf(H.host + '/c/' + R) >= 0 && /new key for the \d+ people? still in/.test(qr.text) && /You pressed Renew key in the call panel/.test(qr.text) && !/Your webputer asked/.test(qr.text), qr);
    const gone = await until(async () => { const q = await panel(); return q && !q.buttons.includes('Renew key'); }, 40000);
    const noteAfter = await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent);
    check('the new key arrives: Renew key goes from the panel, the call is the same call (the page asked the host for one ticket in this constellation, and is still in it)',
      gone && (await keoCall(frame, 'cx.call.state')).r.state === 'active' && tickets().filter((x) => /vault-r\/call$/.test(x)).length === 1, [gone, noteAfter, tickets().filter((x) => /vault-r\/call$/.test(x)).length]);
    const nodeRQ = await readNode(R);
    check('the host holds the key change as a removal, and no key change is due any more', !!nodeRQ.epoch(2) && nodeRQ.epoch(2).reason === 'remove' && nodeRQ.plan().due === false, nodeRQ.epoch(2) && nodeRQ.epoch(2).reason);
    check('the page asked the authenticator for nothing (it made the key itself and the host\'s certificate was held)', (await signCount()) === signsQ1, [signsQ1, await signCount()]);
    const pageK2q = await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 2), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf[R]);
    check('the page holds the new key', pageK2q.ok && pageK2q.r.length === 64, pageK2q);
    await sleep(1500);
    check('the other person, who has not been given the new key yet, hears nobody now: the removed person is gone and the page sends under the new key', (await rising(() => tabEnergies(tabQS))) === 0);
    const nodeOpen = async (P, n) => { const rd = await readNode(R), e = rd.epoch(n), d = await cl.fetchCopy({ origin, name: R, get: nodeGet, reader: rd, epoch: n, did: P.did }); const o = d.ok && await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: d.download }); return o && hex(o.key); };
    const KQ2 = await nodeOpen(S, 2);
    check('Node opens the new key from the host\'s copy made for the other person, and it is the one the page holds', !!KQ2 && KQ2 === pageK2q.r, [!!KQ2]);
    await tabQS.evaluate(([n, m]) => window.setKeys(n, m), [2, { 1: KQ1, 2: KQ2 }]);
    check('given the new key the other person hears the page again: one stream rises (the removed person is not in the call)', await until(async () => (await rising(() => tabEnergies(tabQS))) === 1, 30000));
    const stillHeard = await rising(pageEnergies);
    check('the page hears nothing from the removed person any more: no stream rises (before the host told the relay, one measured run found it still heard them)', stillHeard === 0, stillHeard);

    // a second removal made by Node: the key is sealed to the page, which must open it with its passkey
    await postX(R, O, 'member-remove', { did: S.did });
    check('the second removal: the relay closes the call of that person too with the reason "removed" and only the page is left in it', await until(async () => (await logOf(tabQS)).includes('closed removed'), 15000) && await until(async () => relay.rooms.get(cxOf[R]) && relay.rooms.get(cxOf[R]).size === 1, 10000), [await logOf(tabQS), relay.rooms.get(cxOf[R]) && relay.rooms.get(cxOf[R]).size]);
    await page.evaluate(() => window.keoCxCall.check());
    pn = await panel();
    check('a second removal: the panel warns again and offers Renew key', !!pn && pn.buttons.includes('Renew key') && /Somebody left/.test(await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent)), pn);
    const rdQ = await readNode(R);
    const q3 = await ep.makeEpoch({ space: cxOf[R], epoch: 3, prev: rdQ.epoch(2).id, reason: 'remove', history: false, recipients: sealQ([O.did, DID]) });
    await postX(R, O, 'epoch', q3.body, q3.copies);
    const signsQ2 = await signCount();
    await page.evaluate(() => window.keoCxCall.check());
    pn = await panel();
    const noteQ3 = await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent);
    check('Node made the key, sealed to the page: the panel offers Approve new key and says it cannot hear those who use it until then; the call goes on with no prompt shown',
      !!pn && pn.buttons[0] === 'Approve new key' && !pn.buttons.includes('Renew key') && /newer key has been made/.test(noteQ3) && !(await questionUp()) && (await signCount()) === signsQ2, [pn, noteQ3]);
    await page.click('#keo-cxcall button.approve');
    const qap = await ask(true);
    check('the question is the shell\'s own, worded as the panel\'s own button', /Open the keys waiting for you/.test(qap.title) && /You pressed Approve new key in the call panel/.test(qap.text) && !/Your webputer asked/.test(qap.text), qap);
    check('after the click the offer goes from the panel and the same call goes on', await until(async () => { const q = await panel(); return q && !q.buttons.includes('Approve new key'); }, 40000) && (await keoCall(frame, 'cx.call.state')).r.state === 'active');
    check('it cost ONE passkey (measured by the authenticator)', (await signCount()) === signsQ2 + 1, [signsQ2, await signCount()]);
    const pageK3q = await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 3), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf[R]);
    check('the page holds exactly the key Node made', pageK3q.ok && pageK3q.r === hex(q3.key), pageK3q);
    check('and the panel carries no warning or offer any more', !/newer key|Somebody left/.test(await page.evaluate(() => document.querySelector('#keo-cxcall .note').textContent)));
    const evsQ = (await frame.evaluate(() => window.__ev.slice())).join('');
    check('nothing the world was told in all of this holds an identity, a key, a ticket or the constellation\'s id', !/did:keo|k1\./.test(evsQ) && evsQ.indexOf(cxOf[R]) < 0 && evsQ.indexOf(KQ1) < 0 && evsQ.indexOf(KQ2) < 0, evsQ.slice(0, 200));
    await tabQE.evaluate(() => window.leave()).catch(() => {}); await tabQS.evaluate(() => window.leave()).catch(() => {});
    await page.click('#keo-cxcall button.hang');
    check('Leave ends it and the relay holds no room', await until(async () => relay.rooms.size === 0, 15000), relay.rooms.size);
    await page.click('#keo-cxcall button.close');

    // ---- a person taken out of the PARENT of a cluster in the middle of its call ------------------------------------------------------------------------
    // A removal from a parent writes nothing in its clusters' logs. The host itself must stop the person: the relay drops their call, a ticket they asked for before is
    // refused, they get no new ticket and the host takes no post from them in the cluster, while the cluster's own list still holds them.
    phase = 'R';
    const PAR = 'vault-p', CL = 'vault-p-r';
    await postX(PAR, O, 'genesis', { name: PAR, host: H.host, policy: { join: 'invite', sealed: true } });
    await postX(PAR, O, 'member-add', { did: DID }); await postX(PAR, O, 'member-add', { did: E.did });
    const r1p = await ep.makeEpoch({ space: cxOf[PAR], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealQ([O.did, DID, E.did]) });
    await postX(PAR, O, 'epoch', r1p.body, r1p.copies);
    await postX(CL, O, 'genesis', { name: CL, host: H.host, policy: { join: 'invite', sealed: true }, parent: PAR, room: { voice: true, video: false, ephemeral: false } });
    await postX(CL, O, 'member-add', { did: DID }); await postX(CL, O, 'member-add', { did: E.did });
    const r1c = await ep.makeEpoch({ space: cxOf[CL], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealQ([O.did, DID, E.did]) });
    await postX(CL, O, 'epoch', r1c.body, r1c.copies);
    const KC1 = hex(r1c.key);
    p1 = keoCall(frame, 'cx.add', { address: H.host + '/c/' + CL }); await ask(true); r = await p1;
    check('(setup) the page puts the private cluster on its list', r.ok, r);
    p1 = keoCall(frame, 'cx.approve', {}); await ask(true); r = await p1;
    check('(setup) the page opens the cluster\'s key, the one Node made', r.ok && (await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 1), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf[CL])).r === KC1, r);
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/' + CL });
    check('(setup) the page asks to join the cluster\'s call', r.ok && r.r.state === 'asking', r);
    await page.click('#keo-cxcall button.join');
    check('(setup) the page is in the cluster\'s call', await until(async () => { const x = (await keoCall(frame, 'cx.call.state')).r; return x && x.state === 'active'; }, 30000));
    const tabRE = await mkTab();
    const tkRE = await ticketFor(E, CL), tkREold = await ticketFor(E, CL);
    check('(setup) the host gives a member of the parent and the cluster a ticket for the cluster', !!tkRE.ok && !!tkRE.ticket && !!tkREold.ticket, tkRE);
    const jRE = await tabRE.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkRE.ticket, who: 'E', send: false, kbps: [80], sim: false, e2ee: { space: cxOf[CL], epoch: 1, keyHex: KC1 }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check('(setup) the other person is in the cluster\'s call too: the relay holds two', !!jRE && !jRE.error && await until(async () => relay.rooms.get(cxOf[CL]) && relay.rooms.get(cxOf[CL]).size === 2, 10000), [jRE, relay.rooms.get(cxOf[CL]) && relay.rooms.get(cxOf[CL]).size]);
    const clSeq0 = (await summary(CL)).seq;
    await postX(PAR, O, 'member-remove', { did: E.did });
    check('the owner takes the other person out of the PARENT: the cluster\'s own log is not touched and its list still holds them', (await summary(CL)).seq === clSeq0 && (await summary(CL)).members === 3, await summary(CL));
    check('the host told the relay: the call of the other person is closed with the reason "removed" within seconds, though nothing in the cluster\'s log changed', await until(async () => (await logOf(tabRE)).includes('closed removed'), 15000), await logOf(tabRE));
    check('  the call holds the page alone', await until(async () => relay.rooms.get(cxOf[CL]) && relay.rooms.get(cxOf[CL]).size === 1, 10000), relay.rooms.get(cxOf[CL]) && relay.rooms.get(cxOf[CL]).size);
    const reRE = await tabRE.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkREold.ticket, who: 'E', send: false, w: 320, h: 180, kbps: [80], sim: false, e2ee: { space: cxOf[CL], epoch: 1, keyHex: KC1 }, follow: {} }).then((x) => ({ joined: true, x }), (e) => ({ error: String(e).slice(0, 300) }));
    check('  a ticket asked for before the removal and kept unused is refused by the relay, and nothing is added to the call', !!reRE.error && /no longer a member/.test(reRE.error) && relay.rooms.get(cxOf[CL]).size === 1, [reRE, relay.rooms.get(cxOf[CL]).size]);
    const tkNew = await ticketFor(E, CL);
    check('  the host gives them no new ticket for the cluster, in words that name the parent', !tkNew.ok && /no longer in the constellation this room belongs to, so you cannot join its call/.test(tkNew.error), tkNew);
    const stP = await F.statement(E, certs[E.did], { purpose: 'keo-cx-event', aud: origin, cx: cxOf[CL], type: 'post', body: await PX.sealSignal(Uint8Array.from(Buffer.from(KC1, 'hex')), { space: cxOf[CL], epoch: 1, author: E.did }, 'started') }, { time: Date.now() });
    const resP = await fetch(origin + '/c/' + CL + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: stP.msg, bundle: stP.bundle }) });
    const jP = await resP.json().catch(() => null);
    check('  and the host takes no post from them in the cluster', resP.status === 422 && jP && /no longer in the constellation this room belongs to/.test(jP.error) && (await summary(CL)).seq === clSeq0, [resP.status, jP]);
    check('the call of the page, still in the parent, goes on and it can still ask for a ticket', (await keoCall(frame, 'cx.call.state')).r.state === 'active' && (await ticketFor(O, CL)).ok === true);

    // the page itself is taken out of the parent: its own call is ended by the relay with the host's word, and it can get no new ticket
    const tPre = tickets().length;
    await postX(PAR, O, 'member-remove', { did: DID });
    check('the owner takes the PAGE\'s person out of the parent: the page\'s call ends (the relay\'s word, within seconds) with the plain sentence', await until(async () => { const x = (await keoCall(frame, 'cx.call.state')).r; return x && x.state === 'ended' && /no longer a member of .+, so the call was ended for you/.test(x.why || ''); }, 20000), (await keoCall(frame, 'cx.call.state')).r);
    check('  the microphone is let go and the relay holds no room', await page.evaluate(() => window.__cc.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))) && await until(async () => relay.rooms.size === 0, 10000), relay.rooms.size);
    await page.click('#keo-cxcall button.close').catch(() => {});
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/' + CL });
    note('asking to join again, as the page\'s person who is out of the parent, gave: ' + JSON.stringify(r).slice(0, 300) + ' (a panel ' + (await panel() ? 'is' : 'is not') + ' up)');
    if (await panel()) { await page.click('#keo-cxcall button.join').catch(() => {}); await sleep(2000); note('after Join: ' + JSON.stringify(await panel()) + ' ' + JSON.stringify((await keoCall(frame, 'cx.call.state')).r)); }
    check('  the host was asked for a ticket and gave none, and nothing joined the relay', tickets().length >= tPre && relay.rooms.size === 0, [tickets().slice(tPre), relay.rooms.size]);
    await page.click('#keo-cxcall button.close').catch(() => {});
    await tabRE.evaluate(() => window.leave()).catch(() => {});

    // ---- VIDEO: a cluster with video, the stage, the camera question and the pictures sealed under the group key ------------------------------------------------------------
    // The page joins with sound only. Nothing of its camera is asked for or sent until a real click on the stage's Camera on and then on the green button of its question. The other
    // person is a tab made in Node that sends a drawn camera (the same encoders and RTP path as a real camera) under the cluster's key; a third, with a wrong key, sees nothing.
    phase = 'V';
    const PARV = 'vault-v', CLV = 'vault-v-c';
    await postX(PARV, O, 'genesis', { name: PARV, host: H.host, policy: { join: 'invite', sealed: true } });
    for (const P of [DID, E.did, S.did]) await postX(PARV, O, 'member-add', { did: P });
    const v1p = await ep.makeEpoch({ space: cxOf[PARV], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealQ([O.did, DID, E.did, S.did]) });
    await postX(PARV, O, 'epoch', v1p.body, v1p.copies);
    await postX(CLV, O, 'genesis', { name: CLV, host: H.host, policy: { join: 'invite', sealed: true }, parent: PARV, room: { voice: true, video: true, ephemeral: false } });
    for (const P of [DID, E.did, S.did]) await postX(CLV, O, 'member-add', { did: P });
    const v1c = await ep.makeEpoch({ space: cxOf[CLV], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealQ([O.did, DID, E.did, S.did]) });
    await postX(CLV, O, 'epoch', v1c.body, v1c.copies);
    const KV1 = hex(v1c.key);
    p1 = keoCall(frame, 'cx.add', { address: H.host + '/c/' + CLV }); await ask(true); r = await p1;
    check('(setup) the page puts the private cluster with video on its list', r.ok, r);
    p1 = keoCall(frame, 'cx.approve', {}); await ask(true); r = await p1;
    check('(setup) the page opens the cluster\'s key, the one Node made', r.ok && (await inPage(page, async (cx) => Array.from(await window.keoEpochKeys.get(cx, 1), (x) => x.toString(16).padStart(2, '0')).join(''), cxOf[CLV])).r === KV1, r);

    const stageNow = () => page.evaluate(() => {
      const s = document.querySelector('#keo-cxstage'), c = document.querySelector('#keo-cxcall');
      if (!s) return null;
      const vis = (e) => !!e && !e.hidden && e.getBoundingClientRect().width > 0;
      return { shown: vis(s), mode: s.getAttribute('data-mode'), cardShown: vis(c), text: s.innerText, tiles: [...s.querySelectorAll('.panel .grid .vt')].map((t) => ({ name: (t.querySelector('.nm') || {}).textContent, mine: t.classList.contains('mine'), pic: !!t.querySelector('video'), sp: t.classList.contains('sp') })),
        discs: s.querySelectorAll('.dock .cd').length, asking: !!s.querySelector('.panel .confirm') && !s.querySelector('.panel .confirm').hidden, banner: (s.querySelector('.banner') || {}).hidden === false ? s.querySelector('.banner').innerText : '' };
    });
    const pics = () => page.evaluate(() => [...document.querySelectorAll('#keo-cxstage video')].filter((v) => v.srcObject && !v.closest('.confirm')).map((v) => {
      let colors = 0; try { const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.drawImage(v, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data, u = new Set(); for (let i = 0; i < d.length; i += 16) u.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); colors = u.size; } catch (e) { /* not drawable */ }
      return { mine: !!v.closest('.mine'), w: v.videoWidth, h: v.videoHeight, frames: v.getVideoPlaybackQuality().totalVideoFrames, colors, live: v.srcObject.getVideoTracks().length > 0 && v.srcObject.getVideoTracks().every((t) => t.readyState === 'live') };
    }));
    const rtp = () => page.evaluate(async () => { const o = { inV: 0, outV: 0, outRids: [], decoded: 0 }; for (const pc of window.__cc.pcs) { if (pc.connectionState === 'closed') continue; for (const x of (await pc.getStats()).values()) { if (x.type === 'inbound-rtp' && x.kind === 'video' && x.ssrc !== 1234) { o.inV++; o.decoded += x.framesDecoded || 0; } if (x.type === 'outbound-rtp' && x.kind === 'video') { o.outV++; o.outRids.push(x.rid || ''); } } } return o; });
    const camTracks = () => page.evaluate(() => window.__cc.streams.flatMap((s) => s.getVideoTracks()).map((t) => t.readyState));
    const videoAsks = async () => (await gums()).filter((g) => { try { const c = JSON.parse(g); return !!c.video; } catch (e) { return false; } });
    const stageClick = (sel) => page.click('#keo-cxstage ' + sel);

    const gumsV0 = (await gums()).length;
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/' + CLV });
    check('asking to join the cluster with video raises the shell\'s card, with nothing captured', r.ok && r.r.state === 'asking' && (await gums()).length === gumsV0, r);
    const cardV = await page.evaluate(() => { const e = document.querySelector('#keo-cxcall'); return e && !e.hidden ? { text: e.innerText, chips: [...e.querySelectorAll('.chip')].map((c) => c.textContent.trim()) } : null; });
    check('the card says Voice and video, Private and Chat kept, no longer warns that only sound is possible, and says the camera stays off until it is turned on inside the call',
      !!cardV && cardV.chips.includes('Voice and video') && cardV.chips.includes('Private') && !/Sound only on this screen/.test(cardV.text) && /Your camera stays off until you turn it on inside the call\./.test(cardV.text), cardV);
    check('the stage is not up while the card asks', (await stageNow()) === null || (await stageNow()).shown === false, await stageNow());
    await page.click('#keo-cxcall button.join');
    check('the page joined the call', await until(async () => { const x = (await keoCall(frame, 'cx.call.state')).r; return x && x.state === 'active'; }, 30000), (await keoCall(frame, 'cx.call.state')).r);
    check('joining asked the browser for the microphone and NOT for a camera', (await gums()).length === gumsV0 + 1 && (await videoAsks()).length === 0, await gums());
    let sg = await until(async () => { const s = await stageNow(); return s && s.shown && !s.cardShown; }, 10000) && await stageNow();
    check('the compact stage is up in place of the card, with a tile for the person and Camera on in the bar', !!sg && sg.mode === 'compact' && sg.tiles.length === 1 && sg.tiles[0].name === 'You' && /In the call · 1 person/.test(sg.text) && /Camera on/.test(sg.text) && /Mute/.test(sg.text) && /Leave/.test(sg.text), sg);
    const rt0 = await rtp();
    check('the page sends no video yet (no outgoing video stream)', rt0.outV === 0, rt0);
    check('the world is told the call has video and that the camera is off, and nothing else of it', eq(Object.keys((await keoCall(frame, 'cx.call.state')).r).filter((k) => k !== 'why').sort(), ['address', 'cam', 'mic', 'names', 'people', 'state', 'type', 'video']) && (await keoCall(frame, 'cx.call.state')).r.cam === false && (await keoCall(frame, 'cx.call.state')).r.video === true, (await keoCall(frame, 'cx.call.state')).r);

    // the other person joins with a camera: the page shows their picture
    const tabVE = await mkTab(), tkVE = await ticketFor(E, CLV);
    check('the host gives the other member a ticket for the video cluster', !!tkVE.ok && !!tkVE.ticket, tkVE);
    const jVE = await tabVE.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkVE.ticket, who: 'E', send: true, w: 640, h: 360, kbps: [300, 900, 2400], sim: true, e2ee: { space: cxOf[CLV], epoch: 1, keyHex: KV1 }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check('the tab joined and sends a drawn camera in three layers and sound, sealed under the cluster\'s key', !!jVE && jVE.sending === true, jVE);
    let ps = [];
    const gotPic = await until(async () => { ps = (await pics()).filter((p) => !p.mine); return ps.length === 1 && ps[0].w > 0 && ps[0].frames > 5 && ps[0].colors > 8 && ps[0].live; }, 30000);
    check('the page draws the other person\'s picture in the stage: a <video> that plays live frames (width, frames and colours read from the element)', gotPic, ps);
    const f1 = ps[0] && ps[0].frames; await sleep(1500); ps = (await pics()).filter((p) => !p.mine);
    check('  and it keeps playing: more frames a moment later', ps.length === 1 && ps[0].frames > f1, [f1, ps]);
    sg = await stageNow();
    check('  the tile carries the person as "Someone" with a picture, and the person\'s own tile is the identicon', sg.tiles.length === 2 && sg.tiles[0].name === 'You' && sg.tiles[0].pic === false && sg.tiles[1].name === 'Someone' && sg.tiles[1].pic === true, sg.tiles);
    const rt1 = await rtp();
    check('  the page\'s receiver decoded video from the relay (under the group key), and still sends none', rt1.inV >= 1 && rt1.decoded > 5 && rt1.outV === 0, rt1);

    // the camera: a real click, a question, then a second real click
    const askC0 = (await videoAsks()).length;
    await stageClick('.panel .bar button[data-act="camera"]');
    check('a real click on Camera on turns the camera on for the person ALONE: the browser is asked for a camera (one request) and the question comes', await until(async () => (await stageNow()).asking, 15000) && (await videoAsks()).length === askC0 + 1, [await stageNow(), await videoAsks()]);
    sg = await stageNow();
    check('  the question is "Turn on your camera?", names the cluster, says nothing is shown to the others until the green button, and offers Turn on camera and Not now', /Turn on your camera\?/.test(sg.text) && /Nothing is shown to them until you press the green button/.test(sg.text) && /Turn on camera/.test(sg.text) && /Not now/.test(sg.text) && /vault-v-c/.test(sg.text), sg.text);
    const prev = await page.evaluate(() => { const v = document.querySelector('#keo-cxstage .panel .confirm video'); return v && v.srcObject ? { w: v.videoWidth, live: v.srcObject.getVideoTracks().every((t) => t.readyState === 'live') } : null; });
    check('  the person sees their own camera in it', !!prev && prev.live && await until(async () => (await page.evaluate(() => { const v = document.querySelector('#keo-cxstage .panel .confirm video'); return v.videoWidth; })) > 0, 10000), prev);
    await sleep(3000);
    const rtQ = await rtp(), tabSeesQ = await tabVE.evaluate(async () => (await window.stats()).inV.length);
    check('  while the question is open NOTHING is sent: the page has no outgoing video stream and the other person receives none', rtQ.outV === 0 && tabSeesQ === 0, [rtQ, tabSeesQ]);
    check('  the world is told nothing of the question: the camera is still off', (await keoCall(frame, 'cx.call.state')).r.cam === false);
    await stageClick('.panel .confirm button[data-act="camera-yes"]');
    check('the green button starts sending: the page has an outgoing video stream', await until(async () => (await rtp()).outV >= 1, 20000), await rtp());
    const rtS = await rtp();
    check('  in layers (rids r0, r1, r2 as far as the camera is large enough; this fake camera is 640 x 480 or smaller)', rtS.outRids.length >= 1 && rtS.outRids.every((x) => /^r[0-2]$/.test(x)), rtS);
    let tabPic = null;
    const tabGotPic = await until(async () => { tabPic = await tabVE.evaluate(async () => (await window.stats()).inV); return tabPic.length >= 1 && tabPic.some((x) => x.dec > 5 && x.w > 0); }, 30000);
    check('the other person decodes the page\'s picture: their receiver has decoded frames (the picture was sealed under the key they hold)', tabGotPic, tabPic);
    sg = await stageNow();
    check('  the question has gone, the button reads Camera off and the person\'s own tile now shows their camera, mirrored', !sg.asking && /Camera off/.test(sg.text) && sg.tiles[0].pic === true && sg.tiles[0].mine === true, sg);
    check('  the world is told the camera is on, as a yes or no and nothing more', (await keoCall(frame, 'cx.call.state')).r.cam === true && !/stream|track|MediaStream|blob:/.test(JSON.stringify((await keoCall(frame, 'cx.call.state')).r)));
    // a member with the WRONG key is given the packets and decodes nothing
    const tabVW = await mkTab(), tkVW = await ticketFor(S, CLV), wrongV = crypto.randomBytes(32).toString('hex');
    const jVW = await tabVW.evaluate((o) => window.go(o), { relay: relay.url, ticket: tkVW.ticket, who: 'W', send: false, e2ee: { space: cxOf[CLV], epoch: 1, keyHex: wrongV }, follow: {} }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check('(control) a member who was not given the key joins from another tab with a WRONG key', !!jVW && !jVW.error, jVW);
    await sleep(8000);
    const wV = await tabVW.evaluate(async () => { const f = await window.followState(); const c = await window.workerCounts(); return { f, c: c.counts }; });
    const wVid = wV.f.filter((x) => x.kind === 'video');
    check('  it is given the pictures\' packets and decodes no frame: its worker drops what it cannot open', wVid.length >= 1 && wVid.some((x) => x.packets > 20) && wVid.every((x) => (x.dec || 0) === 0) && (wV.c.dropped.tag || 0) > 20, wV);
    await tabVW.evaluate(() => window.leave()).catch(() => {});

    // the world may turn the camera off and never on
    const badV = await keoCall(frame, 'cx.call.lower', { what: 'camera' });
    check('the world may only turn the microphone or the camera off: another word is refused in the shell\'s words', badV.ok === false && /only turn the microphone or the camera off/.test(badV.e), badV);
    const lowV = await keoCall(frame, 'cx.call.lower', { what: 'cam' });
    check('the world turns the camera off and is told so', lowV.ok && lowV.r.cam === false && lowV.r.video === true, lowV);
    check('  the camera is let go (its tracks end) and the page sends no video', await until(async () => (await camTracks()).length > 0 && (await camTracks()).every((x) => x === 'ended'), 10000) && await until(async () => (await rtp()).outV === 0, 10000), [await camTracks(), await rtp()]);
    check('  the other person is told the picture stopped (the flow ends in their follower)', await until(async () => (await logOf(tabVE)).some((l) => /^flow video \S+ false$/.test(l)), 15000), await logOf(tabVE));
    const raiseV = await keoCall(frame, 'cx.call.lower', { what: 'cam', on: true });
    check('  asking with "on" lowers all the same: the world cannot raise the camera', raiseV.ok && raiseV.r.cam === false && (await videoAsks()).length === askC0 + 1, [raiseV, await videoAsks()]);
    sg = await stageNow();
    check('  the person\'s own tile is the identicon again and the bar says Camera on', sg.tiles[0].pic === false && /Camera on/.test(sg.text), sg);

    // Not now lets the camera go again
    await stageClick('.panel .bar button[data-act="camera"]');
    check('Camera on again: the question comes again with a new request to the browser', await until(async () => (await stageNow()).asking, 15000) && (await videoAsks()).length === askC0 + 2, await videoAsks());
    await stageClick('.panel .confirm button[data-act="camera-no"]');
    check('Not now: the question goes, the camera is let go and nothing was sent', await until(async () => !(await stageNow()).asking, 10000) && await until(async () => (await camTracks()).every((x) => x === 'ended'), 10000) && (await rtp()).outV === 0, [await stageNow(), await camTracks(), await rtp()]);

    // a device with no camera: the call goes on and says so
    await page.evaluate(() => { window.__cc.failVideo = 'NotFoundError'; });
    await stageClick('.panel .bar button[data-act="camera"]');
    check('a device with no camera (the browser answers "not found", made to by the test for one request): the stage says so in words and the call goes on',
      await until(async () => /This device has no camera, so you are in with sound only\. The others see your picture tile\./.test((await stageNow()).banner), 10000) && (await keoCall(frame, 'cx.call.state')).r.state === 'active', await stageNow());
    check('  Camera on can be pressed again (a camera may be plugged in)', (await page.evaluate(() => { const b = document.querySelector('#keo-cxstage .panel .bar button[data-act="camera"]'); return b && !b.disabled; })) === true);

    // the big stage: a real click on Expand, a pin by a real click, the circles
    await stageClick('.panel .hd button[data-act="size-big"]');
    sg = await stageNow();
    check('Expand makes the big stage: about 760 px wide, the cluster and where it is, and the layout buttons', sg.mode === 'big' && /cluster|vault-v/.test(sg.text) && /Gallery/.test(sg.text) && /Speaker/.test(sg.text) && /sealed/.test(sg.text) && /Compact/.test(sg.text), sg);
    const wBig = await page.evaluate(() => Math.round(document.querySelector('#keo-cxstage .panel').getBoundingClientRect().width));
    check('  its width is about 760 px', wBig >= 700 && wBig <= 800, wBig);
    const tileE = await page.evaluate(() => { const t = [...document.querySelectorAll('#keo-cxstage .panel .grid .vt')].find((x) => !x.classList.contains('mine') && (x.querySelector('.nm') || {}).textContent === 'Someone'); if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(tileE.x, tileE.y);
    await page.click('#keo-cxstage .panel .grid .vt:not(.mine) button.pin');
    check('pointing at the other person\'s tile shows a pin and a real click on it pins them', await until(async () => await page.evaluate(() => !!document.querySelector('#keo-cxstage .panel .grid .vt:not(.mine) button.pin.pinned')), 10000));
    check('  the picture keeps playing after the pin (the same element, more frames)', await until(async () => { const q = (await pics()).filter((p) => !p.mine); return q.length === 1 && q[0].frames > ps[0].frames && q[0].live; }, 20000), await pics());
    await stageClick('.panel .hd button[data-act="size-circles"]');
    sg = await stageNow();
    check('Circles: the panel is gone, there is a round picture for each of the two people and the other person\'s is playing', sg.mode === 'circles' && sg.discs === 2 && await until(async () => { const q = (await pics()).filter((p) => !p.mine); return q.length === 1 && q[0].w > 0 && q[0].live; }, 20000), [sg, await pics()]);
    check('  the big stage\'s pictures were let go (no <video> left among its tiles, and the question\'s preview holds no stream)', (await page.evaluate(() => document.querySelectorAll('#keo-cxstage .panel .grid video').length)) === 0 && (await page.evaluate(() => [...document.querySelectorAll('#keo-cxstage .confirm video, #keo-cxstage .dconfirm video')].filter((v) => v.srcObject).length)) === 0);

    // the camera is turned on again from the circles and the question is left open, so that Leave has a camera to let go that was only being previewed (the earlier steps had turned it off; a camera that is being SENT is stopped by the call client itself, a camera that is only previewed is stopped by the shell alone)
    const vAsksBefore = (await videoAsks()).length, outBefore = (await rtp()).outV;
    await stageClick('.dock .ctlpill button[data-act="camera"]');
    check('in the circles, Camera on asks the browser for the camera again and the question comes above the pill, with nothing sent yet',
      await until(async () => await page.evaluate(() => { const q = document.querySelector('#keo-cxstage .dconfirm'); return !!q && !q.hidden; }), 15000) && (await videoAsks()).length === vAsksBefore + 1 && (await rtp()).outV === outBefore, [vAsksBefore, (await videoAsks()).length, outBefore, (await rtp()).outV]);
    check('  the camera is on for the person alone: one live camera track, the preview in the question, and still nothing sent',
      (await camTracks()).filter((s) => s === 'live').length === 1 && await page.evaluate(() => { const v = document.querySelector('#keo-cxstage .dconfirm video'); return !!v && !!v.srcObject; }) && (await rtp()).outV === outBefore, [await camTracks(), outBefore, await rtp()]);

    // Leave: everything is let go
    await stageClick('.dock .ctlpill button.hang');
    check('Leave in the circles ends the call: the stage is gone and the call holds only the other person', await until(async () => { const s = await stageNow(); return s && !s.shown; }, 15000) && await until(async () => relay.rooms.get(cxOf[CLV]) && relay.rooms.get(cxOf[CLV]).size === 1, 15000), [await stageNow(), relay.rooms.get(cxOf[CLV]) && relay.rooms.get(cxOf[CLV]).size]);
    check('  every picture is let go: no <video> with a stream in the stage, the camera (that was only being previewed) and microphone tracks are ended', (await page.evaluate(() => [...document.querySelectorAll('#keo-cxstage video')].filter((v) => v.srcObject).length)) === 0 && await page.evaluate(() => window.__cc.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))), await camTracks());
    await page.click('#keo-cxcall button.close').catch(() => {});
    await tabVE.evaluate(() => window.leave()).catch(() => {});
    check('  and when the other person has left too the relay holds no room', await until(async () => relay.rooms.size === 0, 15000), relay.rooms.size);
    const evsV = (await frame.evaluate(() => window.__ev.slice())).join('');
    check('nothing the world was told in the video call holds an identity, a key, a ticket, a stream or a picture', !/did:keo|k1\.|MediaStream|blob:|data:image/.test(evsV) && evsV.indexOf(KV1) < 0, evsV.slice(0, 200));

    phase = 'L';
    p1 = keoCall(frame, 'cx.create', { name: 'vault-b', host: H.host, join: 'invite', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a second private constellation, vault-b', r.ok && r.r.keyed === true, r);
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/vault-b' });
    await page.click('#keo-cxcall button.join');
    const again2 = await until(async () => { const s = (await keoCall(frame, 'cx.call.state')).r; return s && s.state === 'active'; }, 30000);
    check('a second call is joined with a new ticket', again2 && eq(tickets().slice(tL).filter((x) => !/vault-(p-r|r|v-c)\/call$/.test(x)).map((x) => x.replace(origin, '')), ['POST /c/vault-b/call']), tickets().slice(tL));
    await inPage(page, () => window.keoIdentity.signOut());
    await sleep(1500);
    check('signing out ends the call: the panel is gone and the microphone is let go', (await panel()) === null && await page.evaluate(() => window.__cc.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
    check('the relay holds no room after the sign-out', await until(async () => relay.rooms.size === 0, 8000), relay.rooms.size);

    // ---- what the page did and what the world was told --------------------------------------------------------------------------------------
    phase = 'M';
    const own = hostReqs();
    const okReq = (x) => /^GET /.test(x) || /^POST \S+\/c\/[a-z0-9-]+\/events$/.test(x) || /^POST \S+\/c\/vault(-b|-r|-p-r|-v-c)?\/call$/.test(x);
    check('the page asked the host only for plain reads, event posts and the tickets of its calls', own.length > 0 && own.every(okReq), own.filter((x) => !okReq(x)));
    const relayReqs = outside.filter((x) => x.indexOf(relay.url) >= 0);
    check('the page talked to the relay only with the relay client\'s own requests (the event stream and the calls)', relayReqs.length > 0 && relayReqs.every((x) => /^(GET|POST) \S+\/v1\/(events|rpc)$/.test(x)), relayReqs.filter((x) => !/^(GET|POST) \S+\/v1\/(events|rpc)$/.test(x)));
    check('the world frame itself asked neither the host nor the relay for anything', worldSide.filter((x) => x.indexOf(origin) >= 0 || x.indexOf(relay.url) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0 || x.indexOf(relay.url) >= 0));
    const allEvents = (await frame.evaluate(() => window.__ev.slice())).join('');
    check('nothing the world was told holds an identity, a key, a ticket or the constellation\'s id', !/did:keo|k1\./.test(allEvents) && allEvents.indexOf(cxOf.vault) < 0 && allEvents.indexOf(K2) < 0, allEvents.slice(0, 200));
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
