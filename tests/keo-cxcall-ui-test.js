// The JOIN CALL button of a cluster's page in the lounge (kernel ConstellationLounge, local mode; LocalIdentity cxCall) by REAL clicks, against a REAL keo-server host with a call
// relay and a REAL keo-sfu relay, a virtual authenticator and the browser's fake microphone. The call itself (the shell's panel, the sealed sound, the refusals) is
// tests/keo-cxcall-wire-test.js; this test shows what the world's screen adds to it.
//
// What it shows: a private cluster (a room of a private constellation) that has voice, opened from the lounge's Clusters panel by a click on its card, offers a green "Join call"
// button on its page; a cluster with no voice offers none; a click on the button asks the shell, which raises ITS panel (outside the world frame) naming the cluster, with nothing
// captured yet; a real click on Join in that panel joins the call (the microphone asked for once, one ticket, the relay holding one person) and the world is told it is active
// (the cluster's page shows no sentence of refusal); leaving by a real click on Leave; a key this device does not hold is refused: the shell's sentence is drawn under the button
// and no panel comes; a cluster that is not private says calls are only made in private ones; the world frame asked neither the host nor the relay for anything.
// NOT shown: a real authenticator, a real microphone, other people in the call (the wire test has two), a headed run, how the button looks in a narrow window, a call started from
// a constellation's own page (only a cluster's page has the button).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxcall-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Needs the kernel change (ConstellationLounge.js, LocalIdentity.js) in the package.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxcall-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const SFU = path.join(SERVER, 'sfu');
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const { MediasoupEngine } = require(path.join(SFU, 'lib', 'engine-mediasoup.js'));
const { createRelay } = require(path.join(SFU, 'lib', 'relay.js'));
const workerBin = require(path.join(SFU, 'lib', 'worker-bin.js'));
const claimNameElsewhere = require('./claim-name.js');
const callCard = require('./call-card.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start as ' + kind);
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 15000)) return v; await sleep(250); } }
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
async function rectOfSel(frame, sel) {
  const r = await frame.evaluate((s) => { const n = document.querySelector(s); if (!n) return null; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, sel);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
async function rectOfButton(frame, label, inside) {
  const r = await frame.evaluate(([l, ins]) => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Button && m.label && m.label.textString === l && m.renderContext().shapeNode.getBoundingClientRect().width > 0 && (!ins || m.renderContext().shapeNode.closest(ins))) hit = m; (m.submorphs || []).forEach(walk); })($world); if (!hit) return null; try { hit.renderContext().shapeNode.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = hit.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, [label, inside || null]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const COUNTERS = `(() => { if (window.__cc) return; window.__cc = { gum: [], streams: [] }; const md = navigator.mediaDevices, gum = md && md.getUserMedia && md.getUserMedia.bind(md);
  if (gum) md.getUserMedia = async (c) => { window.__cc.gum.push(JSON.stringify(c)); const s = await gum(c); window.__cc.streams.push(s); return s; }; })();`;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the Join call button and the shell op it asks', /_startClusterCall/.test(K('ConstellationLounge.js')) && /cxCall\b/.test(K('LocalIdentity.js')));
  for (const f of ['keo-cxcall.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const chk = workerBin.check();
  if (!chk.ok) { console.error(chk.error); process.exit(1); }
  const secret = crypto.randomBytes(32), hostPort = await freePort(), relayPort = await freePort();
  const engine = await MediasoupEngine.create({ workerBin: chk.path, listenIp: '127.0.0.1', rtcMinPort: 44000, rtcMaxPort: 44999, logLevel: 'warn' });
  const relay = await createRelay({ host: 'localhost:' + hostPort, secret, engine, maxPeers: 8, port: relayPort, allowUnencryptedMedia: true, log: () => {} });
  const H = await start({ dataDir: path.join(WORK, 'cu-host-' + process.pid), dev: true, port: hostPort, relay: { secret, url: relay.url } });
  const origin = 'http://' + H.host;
  const toClose = [{ close: () => relay.close() }, H];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cu-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
      '--disable-gpu', '--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns'] }, headless ? { channel: 'chromium' } : {}));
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
    page.on('crash', () => console.log('NOTE the shell page CRASHED'));
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'enter').catch(async () => worldFrame(page));
    const world = (e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e);
    const ask = async (yes) => {
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
    };
    const panel = () => page.evaluate(() => { const e = document.querySelector('#keo-cxcall'); return e && !e.hidden ? { title: e.querySelector('.title').textContent, address: e.querySelector('.title').title, status: e.querySelector('.status').textContent, buttons: [...e.querySelectorAll('button')].map((b) => b.textContent) } : null; });
    const gums = () => page.evaluate(() => window.__cc.gum.slice());
    const tickets = () => outside.filter((x) => x.indexOf(origin) >= 0 && /\/call$/.test(x));
    const detailWords = () => frame.evaluate(() => { const n = document.querySelector('.lounge-cluster-detail'); return n ? n.innerText : ''; });

    // ---- setup: the page makes a private constellation, a private cluster with voice and one without ---------------------------------------------
    phase = 'B';
    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Host' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did), made);
    frame = worldFrame(page);
    for (let i = 0; i < 100 && !(await frame.evaluate(() => !!(window.$world && window.keo)).catch(() => false)); i++) await sleep(300);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    let p1 = keoCall(frame, 'cx.create', { name: 'hall', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the private constellation hall', r.ok && r.r.keyed === true, r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/hall', name: 'talk', join: 'open', voice: true }); await ask(true); r = await p1;
    check('(setup) a private cluster with voice, talk', r.ok && r.r.keyed === true, r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/hall', name: 'hush', join: 'open' }); await ask(true); r = await p1;
    check('(setup) a private cluster with no voice, hush', r.ok && r.r.keyed === true, r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/hall', name: 'talk2', join: 'open', voice: true }); await ask(true); r = await p1;
    check('(setup) a second private cluster with voice, talk2 (its key will be forgotten)', r.ok && r.r.keyed === true, r);
    const cx2 = (await (await fetch(origin + '/c/talk2')).json()).cx;

    // ---- the lounge, the Clusters panel, a card, its page -----------------------------------------------------------------------------------------
    phase = 'C';
    let go = await keoCall(frame, 'world.go', { kind: 'lounge', address: H.host + '/c/hall' });
    check('the world moves to the lounge of hall', go.ok, go);
    frame = await waitForWorld(page, 'lounge');
    const show = await until(() => { return frame.evaluate(() => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === 'Show my private clusters' && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); if (!hit) return null; const b = hit.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }).then(async (rr) => { if (!rr) return null; const off = await (await frame.frameElement()).boundingBox(); return { x: off.x + rr.x, y: off.y + rr.y, w: rr.w, h: rr.h }; }); }, 40000);
    await click(page, show, 'Show my private clusters');
    const cards = await until(async () => (await frame.evaluate(() => document.querySelectorAll('.lounge-cluster-card').length)) === 3, 30000);
    check('the private clusters are listed (three cards)', !!cards);
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=hush]'), 'the hush card');
    await until(async () => /What it has/.test(await detailWords()), 20000);
    let words = await detailWords();
    check('a cluster with no voice has no Join call button, and says voice and video are not available here (chat has its own button)', !(await rectOfButton(frame, 'Join call', '.lounge-cluster-detail')) && /Voice and video are not available on this screen yet/.test(words), words);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => !!(await rectOfSel(frame, '.lounge-cluster-card[data-cluster=talk]')), 15000);
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=talk]'), 'the talk card');
    await until(async () => /What it has/.test(await detailWords()), 20000);
    const jb = await until(() => rectOfButton(frame, 'Join call', '.lounge-cluster-detail'), 20000);
    words = await detailWords();
    check('a private cluster with voice, for a member, offers a Join call button, and no longer says that video is not available (the shell draws it)', !!jb && !/not available on this screen yet/.test(words) && !/Voice, video and chat/.test(words), words);
    await page.screenshot({ path: path.join(WORK, 'cu-1-detail.png') });

    // ---- the button asks the shell; the shell's panel takes the click that starts the sound --------------------------------------------------------
    phase = 'D';
    // TWO presses on the button while the shell has not answered the first yet. What the world sends is only COUNTED, and its answer is held back 1.5 s (the wrapper calls the real
    // function with the same arguments after the wait), so the second press comes at a fixed moment after the first, while the button is waiting ("Asking…"): the button's own
    // guard must turn it into nothing, so that one request goes to the shell. (A real double click is too quick to reach this: the page redraws between the two presses.)
    await frame.evaluate(() => { window.__presses = 0; window.__asks = 0; document.addEventListener('mousedown', () => { window.__presses++; }, true); const real = window.keo.call; window.keo.call = function (op) { if (op !== 'cx.call') return real.apply(window.keo, arguments); window.__asks++; const a = arguments; return new Promise((r) => setTimeout(r, 1500)).then(() => real.apply(window.keo, a)); }; });
    await page.mouse.click(jb.x + jb.w / 2, jb.y + jb.h / 2);
    await sleep(300);
    // the page was redrawn by the first press: the button is looked for again where it is now (it reads "Asking…" while the shell has not answered)
    const waiting = await rectOfButton(frame, 'Asking…', '.lounge-cluster-detail');
    const second = waiting || await rectOfButton(frame, 'Join call', '.lounge-cluster-detail');
    check('while the shell has not answered, the button reads "Asking…"', !!waiting);
    await page.mouse.click(second.x + second.w / 2, second.y + second.h / 2);
    const up = await until(async () => await panel(), 20000);
    if (!up) console.log('NOTE no panel; the cluster page says: ' + JSON.stringify(await detailWords()).slice(0, 400) + '; cx.call.state: ' + JSON.stringify(await keoCall(frame, 'cx.call.state')) + '; shell requests since: ' + JSON.stringify(outside.slice(-6))); if (!up) { await page.screenshot({ path: path.join(WORK, 'cu-fail.png') }); throw new Error('the shell raised no panel'); }
    check('a click on Join call raises the SHELL\'s panel (outside the world frame), naming the cluster, with Join call and Cancel', !!up && up.address === H.host + '/c/talk' && up.title === 'talk' && eq(up.buttons, ['Join call', 'Cancel']), up);
    check('nothing is captured and no ticket is asked for until the person clicks Join in that panel', (await gums()).length === 0 && tickets().length === 0, [await gums(), tickets()]);
    await sleep(2500);
    words = await detailWords();
    const counted = await frame.evaluate(() => ({ presses: window.__presses, asks: window.__asks }));
    check('two presses reached the page and the world asked the shell for a call ONCE (the guard on the button turned the second press into nothing)', counted.presses === 2 && counted.asks === 1, counted);
    check('the second press raised no second panel and no sentence about "already in a call" appeared under the button (it was turned into nothing)', !/already in a call/i.test(words) && eq(await panel(), up), [words, await panel()]);
    await page.click('#keo-cxcall button.join');
    const active = await until(async () => { const s = (await keoCall(frame, 'cx.call.state')).r; return s && s.state === 'active'; }, 30000);
    check('a real click on Join in the shell\'s panel joins the call: the microphone was asked for once, for sound only, one ticket, one person in the relay\'s room', active && (await gums()).length === 1 && /"video":false/.test((await gums())[0]) && tickets().length === 1 && relay.rooms.size === 1 && [...relay.rooms.values()][0].size === 1, [active, await gums(), tickets().length]);
    words = await detailWords();
    check('the cluster\'s page shows no sentence of refusal and its button is back to "Join call"', !!(await rectOfButton(frame, 'Join call', '.lounge-cluster-detail')) && !/could not|does not hold|not a member/i.test(words), words);
    await page.click('#keo-cxcall button.hang');
    check('a real click on Leave ends the call and lets the microphone go', /left the call/.test((await panel()).status) && await page.evaluate(() => window.__cc.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
    await page.click('#keo-cxcall button.close');
    check('the relay holds no room after the call', await until(async () => relay.rooms.size === 0, 8000));

    // ---- a key this device does not hold: the shell's sentence is drawn under the button, and no panel comes ------------------------------------
    phase = 'E';
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), cx2);
    await until(async () => !!(await rectOfSel(frame, '.lounge-cluster-card[data-cluster=talk2]')), 15000);
    await click(page, await rectOfSel(frame, '.lounge-cluster-card[data-cluster=talk2]'), 'the talk2 card');
    await until(async () => /What it has/.test(await detailWords()), 20000);
    const jb2 = await until(() => rectOfButton(frame, 'Join call', '.lounge-cluster-detail'), 20000);
    const g0 = (await gums()).length, t0 = tickets().length;
    await click(page, jb2, 'Join call talk2');
    const sentence = await until(async () => /does not hold the group's current key/.test(await detailWords()), 20000);
    words = await detailWords();
    check('the shell\'s sentence about the key it does not hold is drawn under the button, the button is still there, and no panel came, no microphone and no ticket',
      !!sentence && !!(await rectOfButton(frame, 'Join call', '.lounge-cluster-detail')) && (await panel()) === null && (await gums()).length === g0 && tickets().length === t0, words);
    await page.screenshot({ path: path.join(WORK, 'cu-2-refused.png') });

    // ---- what the card tells a person before the click: the cluster's own title and line, what kind of call it is, the real name kept beside the title --------------------
    phase = 'E2';
    // where the world's own presence panel is, in the page's coordinates (the world is a frame inside the page): the card must not lie over it
    const presence = async () => {
      const q = await frame.evaluate(() => { const p = lively.identity.AmbientPresencePanel._panel; if (!p) return null; const b = p.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; });
      if (!q) return null;
      const off = await (await frame.frameElement()).boundingBox();
      return { x: off.x + q.x, y: off.y + q.y, r: off.x + q.r, b: off.y + q.b };
    };
    const touches = (c, q) => c.x < q.r && q.x < c.x + c.w && c.y < q.b && q.y < c.y + c.h;
    // the card sits right over the panel: right edges level (within 2 px), its bottom 4 to 24 px above the panel's top, and the two do not touch
    const stacked = (c, q) => !touches(c, q) && Math.abs(c.x + c.w - q.r) <= 2 && q.y - (c.y + c.h) >= 4 && q.y - (c.y + c.h) <= 24;
    const LONG = 'Long evening club for people who play board games, card games and quiet puzzles online'.slice(0, 79) + 'z'; // exactly 80 characters, no space at either end (the rules refuse one)
    p1 = keoCall(frame, 'cx.roomset', { address: H.host + '/c/talk', voice: true, join: 'open', look: { title: 'Game club', activity: 'Playing on Tuesday' } }); await ask(true); r = await p1;
    check('(setup) the owner gives talk a title and a line (sealed: the cluster is private)', r.ok, r);
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/talk' });
    const cardT = await callCard.snapshot(page);
    check('(setup) asking to join talk gives the card', r.ok && r.r.state === 'asking' && !!cardT, r);
    check('the card is headed with the title the owner gave and the line about what is going on, and the tooltip and the line under keep the real name, the place and the host',
      !!cardT && cardT.title === 'Game club' && cardT.activity === 'Playing on Tuesday' && cardT.address === H.host + '/c/talk' && cardT.where === 'talk \u00b7 cluster of hall \u00b7 ' + H.host, cardT);
    check('the chips say what kind of call and cluster it is: Voice only, Private, Chat kept (it has no video: no warning chip, and its consent sentence says nothing of a camera)',
      !!cardT && eq(cardT.chips, [{ text: 'Voice only', warn: false }, { text: 'Private', warn: false }, { text: 'Chat kept', warn: false }]) && !/camera/i.test(cardT.consent || ''), cardT);
    check('nobody has announced a call here, so it says nobody is in it; the sentence names the CLUSTER\'s members; the buttons are Join call and Cancel',
      !!cardT && cardT.label === 'In the call' && cardT.liveOff && /^Nobody is in the call yet/.test(cardT.empty || '') && cardT.pics === 0 && /only this cluster's members hold/.test(cardT.consent || '') && eq(cardT.buttons, ['Join call', 'Cancel']), cardT);
    check('laid out as designed and inside the screen: header, chips, who is there, consent, buttons, nothing overflowing, nothing outside the card, nothing cut',
      !!cardT && cardT.order && eq(cardT.over, []) && eq(cardT.outside, []) && eq(cardT.cut, []) && cardT.inScreen, cardT);
    await page.screenshot({ path: path.join(WORK, 'cu-3-card-talk.png') });
    const presT = await presence();
    check('the card is stacked straight above the world\'s presence panel (a window 1200 wide): right edges level, a gap of 4 to 24 px between the card\'s bottom and the panel\'s top, no touching', !!presT && stacked(cardT.box, presT), [cardT && cardT.box, presT]);
    await page.click('#keo-cxcall button.cancel'); await page.click('#keo-cxcall button.close');

    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/hall', name: 'vid', join: 'open', voice: true, video: true, ephemeral: true }); await ask(true); r = await p1;
    check('(setup) a private cluster with voice and video that keeps no chat, vid', r.ok && r.r.keyed === true, r);
    await sleep(500);
    p1 = keoCall(frame, 'cx.roomset', { address: H.host + '/c/vid', voice: true, video: true, ephemeral: true, join: 'open', look: { title: LONG, activity: 'x'.repeat(40) } }); const asked = await ask(true).then(() => true, () => false); r = await Promise.race([p1, sleep(5000).then(() => ({ ok: false, e: 'no answer: the shell neither asked nor refused' }))]);
    check('(setup) vid gets the longest title and line the rules allow', asked && r.ok, [asked, r]);
    r = await keoCall(frame, 'cx.call', { address: H.host + '/c/vid' });
    const cardV = await callCard.snapshot(page);
    check('(setup) asking to join vid gives the card', r.ok && r.r.state === 'asking' && !!cardV, r);
    check('a cluster with video says Voice and video and that no chat is kept, has no amber chip about sound only any more, and its consent sentence says the camera stays off until it is turned on inside the call',
      !!cardV && eq(cardV.chips, [{ text: 'Voice and video', warn: false }, { text: 'Private', warn: false }, { text: 'No chat kept', warn: false }]) && /Your camera stays off until you turn it on inside the call\./.test(cardV.consent), cardV);
    check('the 80-character title and the 40-character line are drawn cut with an ellipsis inside the card (the title is the full text in the element), and the real name stays on the line below',
      !!cardV && cardV.title === LONG && cardV.cut.length >= 1 && eq(cardV.outside, []) && eq(cardV.over, []) && cardV.inScreen && cardV.where === 'vid \u00b7 cluster of hall \u00b7 ' + H.host && cardV.order, cardV);
    await page.screenshot({ path: path.join(WORK, 'cu-4-card-vid.png') });
    // a narrow window: the card is still above the panel and stays inside the window
    await page.setViewportSize({ width: 700, height: 800 }); await sleep(1200);
    const cardN = await callCard.snapshot(page), presN = await presence();
    check('in a window 700 wide the card is stacked above the panel in just the same way, lies inside the window and fits', !!cardN && !!presN && cardN.inScreen && eq(cardN.outside, []) && eq(cardN.over, []) && stacked(cardN.box, presN), [cardN && cardN.box, presN]);
    await page.screenshot({ path: path.join(WORK, 'cu-5-card-narrow.png') });
    await page.setViewportSize({ width: 1200, height: 800 }); await sleep(800);
    await page.click('#keo-cxcall button.cancel'); await page.click('#keo-cxcall button.close');
    check('(setup) neither card captured the microphone or asked for a ticket', (await gums()).length === g0 && tickets().length === t0, [await gums(), tickets().length]);

    phase = 'F';
    check('the world frame itself asked neither the host nor the relay for anything', worldSide.filter((x) => x.indexOf(origin) >= 0 || x.indexOf(relay.url) >= 0).length === 0, worldSide.filter((x) => x.indexOf(origin) >= 0 || x.indexOf(relay.url) >= 0));
    check('no page error was raised in the whole run', errors.filter((e) => !world(e)).length === 0, errors);
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
