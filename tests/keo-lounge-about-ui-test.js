// The QUICK INFO PANEL of a PRIVATE constellation read on this device, slice (a): the pills, the people count, who began it, the description and the gear with its settings window
// (kernel ConstellationLounge local mode `_renderPrivateInfoLocal`, ConstellationAboutDialog, LocalIdentity cxAboutSet, over the shell's cx.feed `space.about` and `space.createdBy`
// and its op cx.aboutset), by REAL clicks, real typing and a real mouse, against a REAL keo-server host started on a loopback port by this test (the host's own code, from the
// sibling repository) and a virtual authenticator, with other people made in Node.
// The mock the look follows is research/constellation-panel/index.html in this repository (private, not published).
//
// What it shows: the package holds the code; a private constellation the page made (ring: the page its owner, a member who joined later) is opened from the Constellations window and its
// panel has the name, the host, "private . 2 members", "Created <date> by <name@host>" (the name pink, as plain text, its tooltip the whole name), three pills in the order Map, Wiki,
// Canvas (the kernel's own green, blue and purple at full strength; Map pressable; Wiki and Canvas take the arrow, say "coming soon" in the tooltip and a press does nothing: no question, no navigation), a press on Map opening the map of the postcards that have a place (slice c; Back brings the panel back), and for an owner the gear at the bottom right with the tooltip "Constellation settings"; the old sentence ("Private. Read on this device
// with the keys it holds.") is gone; a description written by an ordinary MEMBER is ignored (nothing drawn); the gear opens the settings window (About tab, Description box with the
// counter, the sealed note, Cancel and Save), typing and Enter make lines and the counter follows, Save with nothing changed says so without asking the shell, too many characters
// or too many lines are refused in the shell's words in an amber box BEFORE any question, a "No" at the shell's question keeps the window and the words and sends nothing, a "Yes"
// sends ONE sealed post (the host's log holds none of the words; Node opens it with another member's key to exactly {v:1, kind:'about', text}) and the panel shows the words at once
// without the reel moving; a later description written by a MEMBER still does not replace the owner's; emptying the box takes the description away (the question says so); a long
// description in a narrow window ends in an ellipsis with all of it in the tooltip and nothing runs out of the panel; an ADMIN (grove, made in Node) has the gear and may change it,
// and what the OWNER wrote there is shown; an ordinary MEMBER (garden) sees the description but has no gear, and the shell refuses its attempt in words with no question; a PUBLIC
// constellation (plaza) draws the same panel with Wiki and Canvas and no Map, no gear for an ordinary member, and the shell refuses a description from one (only an owner or an admin writes it); no request of the world frame to a
// host; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-about-ui-test.js <repo root> <package folder, built as it is with the kernel files> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a headed run, real host names (the host here is 127.0.0.1:<port>), a person who is given the
// key later (their description stays unseen: only what a device can open is shown), the pictures rows and the event card (later slices), a description from a very long log (the reader
// keeps the newest 32 MB of sealed posts).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-about-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), PX = sh('keo-cxpost.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const enc = new TextEncoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1200) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];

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
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "LocalConstellationsWindow"); return ws[ws.length - 1] || null; })()';
const winRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w ? w.targetMorph.renderContext().shapeNode.querySelector(s.sel) : null; }, { win: WIN, sel });
const rowBtnRect = (frame, name, address) => winRect(frame, '[data-lcx=row][data-address="' + address + '"] [data-lcx=' + name + ']');
const ABOUT_WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "IdentityConstellationAboutDialog"); return ws[ws.length - 1] || null; })()';
const aboutRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w ? w.renderContext().shapeNode.querySelector(s.sel) : null; }, { win: ABOUT_WIN, sel });
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});

// The lounge's controller is not kept anywhere, so it is taken the one way the page itself hands it out: its own layout runs on every window resize, and a wrapper of the layout
// (for that one call) writes `this` down. Only what the world frame holds, not a change to what the code does.
const grab = (frame) => frame.evaluate(() => new Promise((res) => {
  const P = lively.identity.ConstellationLoungeController.prototype, o = P._layout;
  window.__lng = null;
  P._layout = function () { window.__lng = this; P._layout = o; return o.apply(this, arguments); };
  window.dispatchEvent(new Event('resize'));
  setTimeout(() => res(!!window.__lng), 400);
}));
// what the quick info panel shows: every text (its words, colour, tooltip, where it lies), every pill (label, tooltip, how faded, the hand), the gear, and the panel's own box
const readPanel = (frame) => frame.evaluate(() => {
  const c = window.__lng; if (!c || !c._quickInfoBox) return null;
  const box = c._quickInfoBox, bb = box.renderContext().shapeNode.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const pills = box.submorphs.filter((m) => !isText(m) && m.submorphs && m.submorphs.some((s) => isText(s) && /^(Map|Wiki|Canvas)$/.test(s.textString)));
  const gear = box.submorphs.filter((m) => isText(m) && m.textString === 'settings')[0] || null;
  const texts = box.submorphs.filter((m) => isText(m) && m !== gear);
  const spanR = (m) => { const sp = m.renderContext().shapeNode.querySelector('span'); return sp ? R(sp) : null; };
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom },
    texts: texts.map((m) => ({ text: m.textString, color: String(m.getTextColor ? m.getTextColor() : ''), tip: typeof m.toolTip === 'string' ? m.toolTip : '', rect: R(m.renderContext().shapeNode), ink: spanR(m), ignored: m.eventsAreIgnored === true })),
    pills: pills.map((m) => ({ label: m.submorphs.filter(isText)[0].textString, tip: m.toolTip, opacity: Number(getComputedStyle(m.renderContext().shapeNode).opacity), fill: getComputedStyle(m.renderContext().shapeNode).backgroundColor, hand: getComputedStyle(m.renderContext().shapeNode).cursor, rect: R(m.renderContext().shapeNode) })),
    gear: gear ? { tip: gear.toolTip, rect: R(gear.renderContext().shapeNode), hand: getComputedStyle(gear.renderContext().shapeNode).cursor } : null,
    space: c._space ? JSON.parse(JSON.stringify(c._space)) : null,
    active: c._activeIndex
  };
});
const panelTexts = (P) => P.texts.map((t) => t.text);
const descOf = (P) => { const t = P && P.texts.filter((x) => /^(80, 80, 80|rgb\(80, ?80, ?80\))/.test(x.color) || /rgb\(80, 80, 80\)/.test(x.color))[0]; return t ? t.text : null; };
const isPink = (c) => /232, ?73, ?126/.test(c);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxpost.js', 'keo-cxlog.js', 'keo-hostclient.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.existsSync(path.join(EXT, 'core', 'lively', 'identity', f)) ? fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8') : '';
  check('the package\'s lounge holds the private panel and the gear\'s opener, its identity wrapper holds cxAboutSet and the settings window file is there',
    /_renderPrivateInfoLocal/.test(K('ConstellationLounge.js')) && /_openAboutDialog/.test(K('ConstellationLounge.js')) && /cxAboutSet/.test(K('LocalIdentity.js')) && /ConstellationAboutController/.test(K('ConstellationAboutDialog.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'abt-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const hostShaped = [];     // requests to a path only a host answers (/@handle/..., /c/..., /dids/...), from anywhere but the shell page
  ctx.on('request', (r) => {
    const u = r.url();
    try { const p = new URL(u); if (/^\/(@|c\/|dids\/)/.test(p.pathname) && !/start\.html/.test(r.frame() ? r.frame().url() : '')) hostShaped.push(r.method() + ' ' + u); } catch (e) { /* not a URL */ }
    if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    (own ? outside : worldSide).push(r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com\/iframe_api/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const ask = async (yes) => { await waitQuestion(); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const questionUp = async () => (await page.$('#keo-confirm:not([hidden])')) !== null;
    const questionText = async () => page.evaluate(() => { const q = document.querySelector('#keo-confirm'); return q ? q.innerText : ''; });

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'abt-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception'), O = await F.makePerson('inception'), U = await F.makePerson('inception');
    const certs = {}; for (const p of [E, O, U]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    for (const [P, nm] of [[E, 'emma'], [O, 'olive']]) {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-host-claim', aud: origin, name: nm }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the name ' + nm + ': ' + JSON.stringify(jj));
    }
    const cxOf = {};
    const send = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: copies }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);
    const nodeAbout = (name, P, key, n, text) => PX.sealAbout(key, { space: cxOf[name], epoch: n, author: P.did }, { text }).then((body) => send(name, P, 'post', body));
    // what the sealed entries of a constellation open to, read the way a member's device reads them (the key is the group's, made by the owner and handed to a member): the raw
    // objects of the entries that are descriptions, in the log's order (the author is tried among `authors` because the seal binds it)
    const aboutsIn = async (name, key, n, authors) => {
      const out = [];
      for (const e of (await logOf(name)).entries) {
        const body = e.msg && e.msg.hello && e.msg.hello.body;
        if (!body || body.kind !== 'sealed') continue;
        for (const a of authors) {
          try { const bytes = await ep.openBody(body.sealed, key, { space: cxOf[name], epoch: n, author: a }); const o = JSON.parse(new TextDecoder().decode(bytes)); if (o && o.kind === 'about') { out.push(o); break; } } catch (x) { /* another author, kind or key */ }
        }
      }
      return out;
    };
    const keyFor = async (name, P, n) => {
      const cl = sh('keo-cxlog.js');
      const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
      const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet });
      if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error);
      const e = rr.reader.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr.reader, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };

    // ring: private, made by the page (so it is the owner, with its first key); emma joins and is given the key
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    p1 = keoCall(frame, 'cx.post', { address: addr('ring'), card: card('Hello ring, the first card.', { title: 'First card' }) }); await ask(true); r = await p1;
    check('(setup) the page posts a first card so the lounge has something to open on', r.ok, r);
    const eKey2 = await keyFor('ring', E, 2);
    // a description written by an ordinary MEMBER: the host takes it (it cannot tell it from any other sealed post) and every reader ignores it
    await nodeAbout('ring', E, eKey2, 2, 'WRITTEN BY A MEMBER');
    check('(setup) a member put a description in the log, and the host took it', (await logOf('ring')).entries.length >= 5, (await logOf('ring')).entries.length);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const rowOpen = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('(setup) the window lists ring with an Open button', !!rowOpen);
    const n0 = worldSide.length, posts0 = hostPosts().length;
    await click(page, rowOpen, 'Open on the row of ring');
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the lounge\'s controller is taken from its own layout call', await grab(frame));
    let P = await until(async () => { const p = await readPanel(frame); return p && p.space && p.space.isPrivate === true && typeof p.space.about === 'string' && p.pills.length ? p : null; }, 40000);
    if (!P) { note('panel: ' + JSON.stringify(await readPanel(frame)).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'abt-fail-ring.png') }); }
    check('the shell tells the lounge what the constellation says about itself: a string, empty, because the only description is a member\'s', !!P && P.space.about === '', P && P.space);
    check('...and who began it: the page\'s own name from the other host (tester@host), and that the person may manage it', !!P && P.space.createdBy === 'tester@' + registrar.host && P.space.manage === true && P.space.members === 2, P && P.space);
    check('...and nothing in what the world is told holds a DID, a key or an id (the space is counts, yes or no and words)', !!P && !/did:keo|\bcx\b/.test(JSON.stringify(P.space)), P && P.space);
    const T = P ? panelTexts(P) : [];
    check('the panel names the constellation, the host, the people and when it began, and the old sentence about keys is gone', T[0] === 'c/ring' && T[1] === 'on ' + H.host && T[2] === 'private \u00b7 2 members' && /^Created /.test(T[3] || '') && !T.some((t) => /Read on this device with the keys it holds/.test(t)), T);
    const byT = P && P.texts.filter((t) => t.text === 'tester@' + registrar.host)[0];
    check('"by" is followed by the creator\'s name in pink as its own text, its tooltip the whole name, a plain text and no link (the hand is the arrow)', !!byT && isPink(byT.color) && byT.tip === 'tester@' + registrar.host, byT);
    check('no description is drawn: a member\'s words are ignored', !!P && !T.some((t) => /WRITTEN BY A MEMBER/.test(t)) && descOf(P) === null, T);
    note('pills drawn beside the event card at 1500 px: ' + (P ? P.pills.map((x) => x.label).join(', ') : '-'));
    check('the pills beside the event card are the first of Map, Wiki, Canvas (at least two: the event card takes the room of the others, as in the kernel\'s own panel), in order, in a row under the banner (the banner is 130 high), right of the avatar', !!P && P.pills.length >= 2 && eq(P.pills.map((x) => x.label), ['Map', 'Wiki', 'Canvas'].slice(0, P.pills.length)) && P.pills.every((x, i) => x.rect.y - P.box.y >= 134 && x.rect.y - P.box.y <= 142 && x.rect.x - P.box.x >= 100 && (i === 0 || P.pills[i - 1].rect.r <= x.rect.x)), P && P.pills.map((x) => [x.label, x.rect]));
    check('the pills drawn are in the kernel\'s own colours at full strength (Map green 46,160,90, Wiki blue 37,99,235); Map points and has its tooltip; Wiki takes the arrow and says "(coming soon)" in its tooltip', !!P && P.pills.every((x) => x.opacity === 1) && eq(P.pills.map((x) => x.fill), ['rgb(46, 160, 90)', 'rgb(37, 99, 235)', 'rgb(147, 51, 234)'].slice(0, P.pills.length)) && P.pills[0].hand === 'pointer' && P.pills[0].tip === 'Show the postcards that have a location on a map' && P.pills[1].hand !== 'pointer' && P.pills[1].tip === 'Wiki (coming soon)', P && P.pills.map((x) => [x.label, x.opacity, x.fill, x.hand, x.tip]));
    check('the gear is there for the owner at the bottom right of what is visible, inside the panel, with the tooltip "Constellation settings"', !!P && !!P.gear && P.gear.tip === 'Constellation settings' && P.gear.rect.r <= P.box.r - 4 && P.gear.rect.b <= P.box.b - 4 && P.gear.rect.y > P.box.y + 200 && P.gear.hand === 'pointer', P && P.gear);
    const inside = (P0) => P0.texts.every((t) => { const g = t.ink || t.rect; return g.x >= P0.box.x - 1 && g.r <= P0.box.r + 1 && g.y >= P0.box.y - 1 && g.b <= P0.box.b + 1; }) && P0.pills.every((x) => x.rect.r <= P0.box.r && x.rect.b <= P0.box.b);
    const apart = (P0) => { const L = P0.texts.map((t) => (t.ink || t.rect)).concat(P0.pills.map((x) => x.rect)); for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1) return [i, j, a, b]; } return null; };
    check('nothing lies outside the panel and no text or pill lies over another', !!P && inside(P) && apart(P) === null, P && [inside(P), apart(P)]);
    check('reading it asked no question, wrote nothing to the host and the world frame asked no host', !(await questionUp()) && hostPosts().length === posts0 && worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [hostPosts().slice(posts0), worldSide.slice(n0), hostShaped]);
    await page.screenshot({ path: path.join(WORK, 'abt-1-ring.png') });

    phase = 'E';
    // Map opens the offline map of the postcards that have a location (slice c: tests/keo-lounge-place-ui-test.js covers the map itself); Back brings the panel back; Wiki and Canvas do nothing
    const urlBefore = await frame.evaluate(() => location.href);
    await click(page, P.pills[0].rect, 'Map');
    const mapUp = await until(async () => frame.evaluate(() => !!(window.__lng && window.__lng._mapMode && document.querySelector('.leaflet-container'))), 30000);
    check('a press on Map opens the map in the panel (the offline map of the postcards that have a location, slice c), with no question, no write to the host and no change of page', !!mapUp && !(await questionUp()) && hostPosts().length === posts0 && (await frame.evaluate(() => location.href)) === urlBefore, [mapUp, await questionUp()]);
    await page.screenshot({ path: path.join(WORK, 'abt-2-map.png') });
    const backR = await rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m.textString === 'arrow_back' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    await click(page, backR, 'Back');
    let P2 = await until(async () => { const p = await readPanel(frame); return p && p.pills.length && !(await frame.evaluate(() => !!document.querySelector('.leaflet-container'))) ? p : null; }, 15000);
    check('Back puts the panel back: the name, the pills and the gear, and the map is gone', !!P2 && P2.pills.length >= 2 && !!P2.gear && inside(P2) && apart(P2) === null, P2 && [P2.pills.length, inside(P2), apart(P2)]);
    // STAND-IN: the event card takes the room of the third pill in a real private constellation (at 1500 px), so the Canvas pill, its colour, its tooltip and its press are tried in a panel that is given no event (a shell that says nothing of events)
    await frame.evaluate(() => { const c = window.__lng; c._event = undefined; c._renderQuickInfo(); });
    await sleep(500);
    const P3 = await readPanel(frame);
    check('STAND-IN, no event card: three pills in the order Map, Wiki, Canvas, in a row under the banner (the banner is 130 high), right of the avatar', !!P3 && eq(P3.pills.map((x) => x.label), ['Map', 'Wiki', 'Canvas']) && P3.pills.every((x) => x.rect.y - P3.box.y >= 134 && x.rect.y - P3.box.y <= 142 && x.rect.x - P3.box.x >= 100) && P3.pills[0].rect.r <= P3.pills[1].rect.x && P3.pills[1].rect.r <= P3.pills[2].rect.x, P3 && P3.pills.map((x) => [x.label, x.rect]));
    check('STAND-IN, no event card: the three pills are in the kernel\'s own colours at full strength (Map green 46,160,90, Wiki blue 37,99,235, Canvas purple 147,51,234, none faded); Map points and has its tooltip; Wiki and Canvas take the arrow and say "(coming soon)" in their tooltips', !!P3 && P3.pills.every((x) => x.opacity === 1) && eq(P3.pills.map((x) => x.fill), ['rgb(46, 160, 90)', 'rgb(37, 99, 235)', 'rgb(147, 51, 234)']) && P3.pills[0].hand === 'pointer' && P3.pills[0].tip === 'Show the postcards that have a location on a map' && P3.pills[1].hand !== 'pointer' && P3.pills[2].hand !== 'pointer' && P3.pills[1].tip === 'Wiki (coming soon)' && P3.pills[2].tip === 'Canvas (coming soon)', P3 && P3.pills.map((x) => [x.label, x.opacity, x.fill, x.hand, x.tip]));
    const nWorld = worldSide.length;
    await click(page, P3.pills[1].rect, 'Wiki'); await sleep(400);
    await click(page, P3.pills[2].rect, 'Canvas'); await sleep(400);
    // a real pointer over each pill: Map takes its hover colour (the control that a hover shows at all), Wiki and Canvas keep theirs
    const fillsAfterHover = async (i) => { const R = (await readPanel(frame)).pills[i].rect; await page.mouse.move(R.x + R.w / 2, R.y + R.h / 2); await sleep(350); const q = await readPanel(frame); const f = q.pills[i].fill; await page.mouse.move(5, 5); await sleep(200); return f; };
    const hoverMap = await fillsAfterHover(0), hoverWiki = await fillsAfterHover(1), hoverCanvas = await fillsAfterHover(2);
    check('under a real pointer Map takes its darker hover green, while Wiki and Canvas keep their own colours (no hover on a pill with nothing behind it)', /36, ?132, ?72/.test(hoverMap) && /37, ?99, ?235/.test(hoverWiki) && /147, ?51, ?234/.test(hoverCanvas), [hoverMap, hoverWiki, hoverCanvas]);
    check('a press on Wiki and on Canvas does nothing: no question, no request, the page and the panel as they were', !(await questionUp()) && hostPosts().length === posts0 && worldSide.length === nWorld && (await frame.evaluate(() => location.href)) === urlBefore, [worldSide.slice(nWorld)]);
    await frame.evaluate(() => window.__lng._refreshSpace());
    await until(async () => { const p = await readPanel(frame); return p && p.pills.length >= 2 && p.pills.length < 3 ? p : null; }, 20000);

    phase = 'F';
    // the gear opens the settings window
    await sleep(400);
    P = await readPanel(frame);
    await click(page, P.gear.rect, 'gear');
    const saveBtn = await until(() => aboutRect(frame, '[data-about=save]'), 20000);
    check('a real click on the gear opens the window "Constellation settings", with the About tab, the Description box, its counter at 0 / 300, the sealed note, Cancel and Save', !!saveBtn && !!(await aboutRect(frame, '[data-about=tab-about]')) && !!(await aboutRect(frame, '[data-about=text]')) && !!(await aboutRect(frame, '[data-about=cancel]')) && !!(await aboutRect(frame, '[data-about=seal]')));
    const winText = () => frame.evaluate((src) => { const w = (new Function('return ' + src))(); return w ? { text: w.renderContext().shapeNode.innerText, title: w.getTitle ? w.getTitle() : '' } : null; }, ABOUT_WIN);
    let W = await winText();
    check('its title names the constellation and it says: the Description label, "0 / 300", that it is sealed and that the host sees only that something changed', !!W && /ring/.test(W.title) && /Description/.test(W.text) && /\b0 \/ 300\b/.test(W.text) && /Sealed\. Only people in this constellation can read this\. The host sees that something changed, not what\./.test(W.text) && /Up to 300 characters and 6 lines/.test(W.text), W);
    const fieldText = () => frame.evaluate((src) => { const w = (new Function('return ' + src))(); const n = w && w.renderContext().shapeNode.querySelector('[data-about=text]'); return n ? n.innerText : null; }, ABOUT_WIN);
    check('the Description box starts empty (what the constellation says now is nothing: the member\'s words are not shown)', (await fieldText()) === '' || (await fieldText()) === '\n', await fieldText());
    const winShot = async (name) => { const rr = await rectOf(frame, (s) => (new Function('return ' + s))(), ABOUT_WIN); if (rr) await page.screenshot({ path: path.join(WORK, name), clip: { x: Math.max(0, rr.x - 6), y: Math.max(0, rr.y - 6), width: rr.w + 12, height: rr.h + 12 } }); };
    await winShot('abt-3-window-empty.png');
    // Save with nothing written: said by the window itself, nothing asked of the shell
    await click(page, saveBtn, 'Save (nothing written)');
    await sleep(500);
    W = await winText();
    check('Save with nothing written says so in the window and asks the shell nothing', !!W && /Nothing to save: it says nothing about itself now\./.test(W.text) && !(await questionUp()) && hostPosts().length === posts0, W && W.text);
    // typing: Enter makes a line, the counter follows
    await click(page, await aboutRect(frame, '[data-about=text]'), 'the box');
    await page.keyboard.type('Plant swaps', { delay: 15 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('and rotas', { delay: 15 });
    W = await until(async () => { const w = await winText(); return w && /\b21 \/ 300\b/.test(w.text) ? w : null; }, 5000) || await winText();
    check('typing with Enter makes two lines and the counter says 21 / 300 (the line break counts one)', !!W && /\b21 \/ 300\b/.test(W.text) && (await fieldText()).replace(/\n+/g, '\n').trim() === 'Plant swaps\nand rotas', [W && W.text, await fieldText()]);
    check('typing took the sentence about the last try away', !!W && !/Nothing to save/.test(W.text), W && W.text);
    // too many characters, in one paste: the counter turns amber, Save is refused in the shell's words before any question
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText('x'.repeat(301));
    await sleep(300);
    const counterColor = () => frame.evaluate((src) => { const w = (new Function('return ' + src))(); const n = w && w.renderContext().shapeNode.querySelector('[data-about=counter]'); return n ? { text: n.innerText, color: getComputedStyle(n.querySelector('span') || n).color } : null; }, ABOUT_WIN);
    const cc = await counterColor();
    check('a paste of 301 characters (a paste, not keys) is counted at once: "301 / 300" in the amber of a warning', !!cc && /301 \/ 300/.test(cc.text) && /138, ?86, ?10/.test(cc.color), cc);
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save (too long)');
    const noteNow = await until(async () => { const w = await winText(); return w && /at most 300 characters, and this has 301/.test(w.text) ? w : null; }, 15000);
    check('Save with 301 characters is refused in the shell\'s words in an amber box in the window, before any question', !!noteNow && !(await questionUp()) && hostPosts().length === posts0, noteNow && noteNow.text);
    // too many lines
    await click(page, await aboutRect(frame, '[data-about=text]'), 'the box');
    await page.keyboard.press('Control+A');
    for (let i = 1; i <= 7; i++) { await page.keyboard.type(String(i)); if (i < 7) await page.keyboard.press('Enter'); }
    await sleep(300);
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save (seven lines)');
    const noteLines = await until(async () => { const w = await winText(); return w && /at most 6 lines, and this has 7/.test(w.text) ? w : null; }, 15000);
    check('Save with seven lines is refused in the shell\'s words before any question', !!noteLines && !(await questionUp()) && hostPosts().length === posts0, noteLines && noteLines.text);
    await winShot('abt-4-window-refused.png');
    // the good words: Save asks; No keeps everything
    await click(page, await aboutRect(frame, '[data-about=text]'), 'the box');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Plant swaps'); await page.keyboard.press('Enter'); await page.keyboard.type('and rotas');
    await sleep(300);
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save');
    await waitQuestion();
    const q1 = await questionText();
    check('the shell\'s question names the constellation and the words, says they are sealed with the key its members hold, that the host sees only that something was posted, and how many passkey prompts',
      /Change what .*\/c\/ring says about itself\?/.test(q1) && /"Plant swaps and rotas"/.test(q1.replace(/\s+/g, ' ')) && /sealed with the key only the members of ring hold/.test(q1) && /not what it says/.test(q1) && /twice if your identity has quantum-safe keys/.test(q1) && /Anybody who joins later without being given the earlier key will not see it/.test(q1), q1);
    await ask(false);
    const noted = await until(async () => { const w = await winText(); return w && /Not changed: it was not confirmed\./.test(w.text) ? w : null; }, 15000);
    check('a "No" keeps the window, the words (still in the box) and says "Not changed: it was not confirmed." in the amber box, and nothing was sent', !!noted && (await fieldText()).replace(/\n+/g, '\n').trim() === 'Plant swaps\nand rotas' && hostPosts().length === posts0, [noted && noted.text, await fieldText(), hostPosts().slice(posts0)]);
    check('the box has the caret back at the end of its words (the redraw took it): a key typed now goes after them', await (async () => { await page.keyboard.type('!'); await sleep(200); const t = await fieldText(); await page.keyboard.press('Backspace'); await sleep(200); return /rotas!/.test(t); })(), await fieldText());
    // the browser draws its own square outline round the node that takes the focus (inside the round box); the box's own border goes green instead
    const focusLook = await frame.evaluate(() => { const a = document.activeElement, cs = a && getComputedStyle(a), box = a && a.closest('[data-about=text]'); return a ? { tag: a.tagName, outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, inField: !!box } : null; });
    check('the focused node of the Description box draws NO outline of its own (a square outline inside the round box looked like a black frame)', !!focusLook && focusLook.inField && (focusLook.outlineStyle === 'none' || parseFloat(focusLook.outlineWidth) === 0), focusLook);
    await sleep(10700);        // the shell does not ask the same thing again within ten seconds of a "No"
    const lastBefore = (await logOf('ring')).entries.length, activeBefore = (await readPanel(frame)).active, cardsBefore = await frame.evaluate(() => window.__lng._feedCards.length);
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save again');
    await waitQuestion();
    await ask(true);
    const closed = await until(async () => (await aboutRect(frame, '[data-about=save]')) === null, 40000);
    check('a "Yes" sends the change and the window closes by itself', closed === true);
    const after = await until(async () => { const l = (await logOf('ring')).entries.length; return l === lastBefore + 1 ? l : null; }, 15000);
    check('the host holds exactly ONE new entry, a post, and the shell asked no more than the one question', after === lastBefore + 1 && !(await questionUp()) && hostPosts().length === posts0 + 1, [after, lastBefore, hostPosts().slice(posts0)]);
    const logText = JSON.stringify(await logOf('ring'));
    check('what the host holds names no word of the description', !/Plant swaps/.test(logText) && !/rotas/.test(logText) && !/WRITTEN BY A MEMBER/.test(logText));
    const opened = await aboutsIn('ring', eKey2, 2, [DID, E.did]);
    check('Node opens the new entry with the member\'s own copy of the group key to exactly { v: 1, kind: "about", text } (and the member\'s own entry beside it)', opened.length === 2 && eq(opened[1], { v: 1, kind: 'about', text: 'Plant swaps\nand rotas' }) && eq(opened[0], { v: 1, kind: 'about', text: 'WRITTEN BY A MEMBER' }), opened);
    P = await until(async () => { const p = await readPanel(frame); return p && descOf(p) === 'Plant swaps\nand rotas' ? p : null; }, 20000);
    check('the panel shows the words at once, as two lines under the details, in its grey, left of the right limit', !!P && descOf(P) === 'Plant swaps\nand rotas', P && panelTexts(P));
    check('the reel did not move: the same card index and the same number of postcards (the space was read again, not the postcards)', !!P && P.active === activeBefore && (await frame.evaluate(() => window.__lng._feedCards.length)) === cardsBefore, [P && P.active, activeBefore]);
    check('the description lies under "Created ...", inside the panel, over nothing', !!P && (() => { const d = P.texts.filter((t) => t.text === 'Plant swaps\nand rotas')[0], c = P.texts.filter((t) => /^Created /.test(t.text))[0]; return d && c && d.rect.y >= c.rect.b - 6; })() && inside(P) && apart(P) === null, P && [inside(P), apart(P)]);
    await page.screenshot({ path: path.join(WORK, 'abt-5-described.png') });
    await page.screenshot({ path: path.join(WORK, 'abt-5-described-panel.png'), clip: { x: Math.max(0, P.box.x - 6), y: Math.max(0, P.box.y - 6), width: Math.min(1500 - Math.max(0, P.box.x - 6), P.box.w + 12), height: Math.min(900 - Math.max(0, P.box.y - 6), 400) } });
    const fp = await keoCall(frame, 'cx.feed', { address: addr('ring') });
    check('the shell\'s feed carries the same words as `space.about`', fp.ok && fp.r.space.about === 'Plant swaps\nand rotas', fp);
    check('(the reader) a description made by the OWNER while a member\'s older one is in the log: the owner\'s is the one shown, the member\'s is not', fp.ok && !/MEMBER/.test(fp.r.space.about));


    // ---- G: what a MEMBER writes later is ignored, and emptying the box takes the description away -----------------------------------------------------------------
    phase = 'G';
    await nodeAbout('ring', E, eKey2, 2, 'LATER MEMBER WORDS');
    await sleep(5600);                 // the shell keeps a read of a log for five seconds
    const fg = await keoCall(frame, 'cx.feed', { address: addr('ring') });
    check('a description a MEMBER wrote after the owner\'s changes nothing: the feed still says the owner\'s words', fg.ok && fg.r.space.about === 'Plant swaps\nand rotas', fg);
    P = await readPanel(frame);
    await click(page, P.gear.rect, 'gear (again)');
    const saveBtn2 = await until(() => aboutRect(frame, '[data-about=save]'), 20000);
    check('the window opened again starts with the words it says now (the owner\'s, not the member\'s)', !!saveBtn2 && (await fieldText()).replace(/\n+/g, '\n').trim() === 'Plant swaps\nand rotas', await fieldText());
    await click(page, await aboutRect(frame, '[data-about=text]'), 'the box');
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    W = await until(async () => { const w = await winText(); return w && /\b0 \/ 300\b/.test(w.text) ? w : null; }, 5000) || await winText();
    check('emptied, the counter says 0 / 300', !!W && /\b0 \/ 300\b/.test(W.text), W && W.text);
    const logBeforeClear = (await logOf('ring')).entries.length;
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save (emptied)');
    await waitQuestion();
    const q2 = await questionText();
    check('the question says the description is TAKEN AWAY (not that it is set to nothing), names the constellation, says that others will read nothing and has the button "Take it away"',
      /Take away what .*\/c\/ring says about itself\?/.test(q2) && /take(s)? away the description of ring/i.test(q2) && /Take it away/.test(q2) && !/set the description/.test(q2), q2);
    await ask(false);
    const clearNo = await until(async () => { const w = await winText(); return w && /Not changed: it was not confirmed\./.test(w.text) ? w : null; }, 15000);
    check('a "No" keeps the window and sends nothing', !!clearNo && (await logOf('ring')).entries.length === logBeforeClear && hostPosts().length === posts0 + 1);
    await sleep(10700);
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save (emptied, again)');
    await waitQuestion(); await ask(true);
    const closed2 = await until(async () => (await aboutRect(frame, '[data-about=save]')) === null, 40000);
    check('a "Yes" closes the window and the host holds exactly one more entry', closed2 === true && (await logOf('ring')).entries.length === logBeforeClear + 1, [closed2, (await logOf('ring')).entries.length, logBeforeClear]);
    const opened2 = await aboutsIn('ring', eKey2, 2, [DID, E.did]);
    check('Node opens it to { v: 1, kind: "about", text: "" } and the log\'s descriptions are, in order, the member\'s, the owner\'s, the member\'s later one and the empty one', opened2.length === 4 && eq(opened2[3], { v: 1, kind: 'about', text: '' }) && eq(opened2.map((x) => x.text), ['WRITTEN BY A MEMBER', 'Plant swaps\nand rotas', 'LATER MEMBER WORDS', '']), opened2);
    P = await until(async () => { const pp = await readPanel(frame); return pp && pp.space && pp.space.about === '' ? pp : null; }, 20000);
    check('the panel shows NO description now (the member\'s later words do not come back) and the sentence under the name is as before', !!P && descOf(P) === null && !panelTexts(P).some((t) => /MEMBER|Plant swaps/.test(t)) && /^Created /.test(panelTexts(P)[3] || ''), P && panelTexts(P));

    // ---- H: a long description in the real size and in narrower windows ----------------------------------------------------------------------------------------
    phase = 'H';
    const LONG = ['Seed swaps, a tool library and a monthly', 'work day on the allotments by the river.', 'New members are welcome: say hello in', 'a postcard and we will show you round.', 'Rotas are posted on the first of the month', 'and swaps happen on the last Saturday.'];
    P = await readPanel(frame);
    await click(page, P.gear.rect, 'gear (long)');
    await until(() => aboutRect(frame, '[data-about=save]'), 20000);
    await click(page, await aboutRect(frame, '[data-about=text]'), 'the box');
    for (let i = 0; i < LONG.length; i++) { await page.keyboard.type(LONG[i]); if (i < LONG.length - 1) await page.keyboard.press('Enter'); }
    const longN = LONG.join('\n').length;
    W = await until(async () => { const w = await winText(); return w && new RegExp('\\b' + longN + ' / 300\\b').test(w.text) ? w : null; }, 5000) || await winText();
    check('six lines of about forty characters are accepted by the box and counted (' + longN + ' / 300)', !!W && new RegExp('\\b' + longN + ' / 300\\b').test(W.text), W && W.text);
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save (six lines)');
    await waitQuestion(); await ask(true);
    await until(async () => (await aboutRect(frame, '[data-about=save]')) === null, 40000);
    P = await until(async () => { const pp = await readPanel(frame); return pp && descOf(pp) ? pp : null; }, 20000);
    const dT = P && P.texts.filter((t) => t.color && /80, ?80, ?80/.test(t.color))[0];
    const shownLines = dT ? dT.text.split('\n') : [];
    check('six lines were sent; the panel at its real size shows as many as fit under the details (five, measured), the last ending in an ellipsis, and its tooltip holds ALL of it', !!dT && shownLines.length === 5 && /\u2026$/.test(shownLines[4]) && eq(shownLines.slice(0, 4), LONG.slice(0, 4)) && dT.tip === LONG.join('\n'), dT && [dT.text, dT.tip]);
    check('...inside the panel, over nothing, above the gear', !!P && inside(P) && apart(P) === null, P && [inside(P), apart(P)]);
    await page.screenshot({ path: path.join(WORK, 'abt-6-long.png') });
    for (const wd of [1100, 900, 700]) {
      await page.setViewportSize({ width: wd, height: 900 }); await sleep(1200);
      await grab(frame);
      const PN = await readPanel(frame);
      const dN = PN && PN.texts.filter((t) => /80, ?80, ?80/.test(t.color || ''))[0];
      check('at ' + wd + ' px wide the panel keeps its words inside it, over nothing: ' + (PN ? PN.pills.length + ' pill(s) fit, ' + (dN ? dN.text.split('\n').length : 0) + ' description line(s)' : 'no panel'), !!PN && inside(PN) && apart(PN) === null && (!dN || dN.rect.r <= PN.box.r - 8) && (!PN.gear || (PN.gear.rect.r <= PN.box.r && PN.gear.rect.b <= PN.box.b)), PN && [inside(PN), apart(PN), dN && dN.rect, PN.box]);
      await page.screenshot({ path: path.join(WORK, 'abt-7-narrow-' + wd + '.png') });
    }
    await page.setViewportSize({ width: 1500, height: 900 }); await sleep(1200); await grab(frame);

    // the shell's own note (posts that wait for a key and so on) shares the panel's bottom with the description: a STAND-IN, the test puts the lounge's note in and draws the panel again
    // (a real waiting post needs a key this page does not hold, which no step here makes)
    const NOTE = '2 posts are waiting for a key this device does not hold yet. Open the keys in the Constellations window.';
    await frame.evaluate((t) => { window.__lng._localNote = t; window.__lng._renderQuickInfo(); }, NOTE);
    await sleep(500);
    P = await readPanel(frame);
    const noteT = P && P.texts.filter((t) => /150, ?95, ?10/.test(t.color || ''))[0], descN = P && P.texts.filter((t) => /80, ?80, ?80/.test(t.color || ''))[0];
    check('with the shell\'s note on the amber line at the bottom, the description gives it the room: fewer lines than without (three, measured), the last ending in an ellipsis, none lying over the note, all of it inside the panel and over nothing',
      !!noteT && !!descN && descN.text.split('\n').length === 3 && /\u2026$/.test(descN.text.split('\n')[2]) && descN.rect.b <= noteT.rect.y + 1 && inside(P) && apart(P) === null, P && [noteT && noteT.text, descN && descN.text.split('\n').length, descN && descN.rect, noteT && noteT.rect]);
    await page.screenshot({ path: path.join(WORK, 'abt-6b-long-with-note.png') });
    await frame.evaluate(() => { window.__lng._localNote = ''; window.__lng._renderQuickInfo(); });
    await sleep(300);

    // ---- I: refusals that need no browser question: a cluster, a constellation that is not private, one the person is not in ------------------------------------
    phase = 'I';
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('ring'), name: 'sub', join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes a cluster "sub" of ring', r.ok, r);
    await send('plaza', O, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    await send('outer', O, 'genesis', { name: 'outer', host: H.host, policy: { join: 'invite', sealed: true } });
    const refused = async (address, text) => { const q0 = hostPosts().length; const o = await keoCall(frame, 'cx.aboutset', { address, text: text === undefined ? 'Some words' : text }); return { o, asked: await questionUp(), posts: hostPosts().length - q0 }; };
    let rf = await refused(addr('sub'));
    check('a cluster is refused in words that point to its own settings, before any question, with nothing sent', rf.o.ok === false && /sub is a cluster\. A cluster says what it is in its own settings/.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);
    rf = await refused(addr('outer'));
    check('a constellation the person is not in is refused in words, before any question, with nothing sent', rf.o.ok === false && /Only a member of .*\/c\/outer may change what it says about itself\./.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);
    rf = await refused(addr('ring'), 'x'.repeat(301));
    check('301 characters are refused in words before anything is read or asked', rf.o.ok === false && /at most 300 characters, and this has 301/.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);
    rf = await refused(addr('ring'), 'a\nb\nc\nd\ne\nf\ng');
    check('seven lines are refused the same way', rf.o.ok === false && /at most 6 lines, and this has 7/.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);
    rf = await refused(addr('ring'), 'bell\u0007');
    check('words with a control character are refused', rf.o.ok === false && /cannot be kept as a description/.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);
    const nq = await keoCall(frame, 'cx.aboutset', { address: 'not an address', text: 'x' });
    check('something that is not an address is refused in words', nq.ok === false && typeof nq.e === 'string' && nq.e.length > 5, nq);
    p1 = keoCall(frame, 'cx.join', { address: addr('plaza') }); await ask(true); r = await p1;
    check('(setup) the page joins plaza, which is not private', r.ok, r);
    rf = await refused(addr('plaza'));
    check('an ordinary member of a constellation that is not private is refused in words (only an owner or an admin writes its description, and it is public, not sealed), before any question', rf.o.ok === false && /^Only an owner or an admin of \S+\/c\/plaza may change what it says about itself\.$/.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);

    // ---- J: a constellation made in Node, the page an ADMIN and the owner's description (grove), and one where the page is an ordinary member (garden) -------------------
    phase = 'J';
    const everyone = { Q, E, O };
    const sealTo = (list) => list.slice().sort().map((d) => { const pp = Object.values(everyone).find((q) => q.did === d); return { did: d, encryption: pp.state.encryption }; });
    const madeKeys = {};
    for (const [nm, role] of [['grove', 'admin'], ['garden', null]]) {
      await send(nm, O, 'genesis', { name: nm, host: H.host, policy: { join: 'invite', sealed: true } });
      await send(nm, O, 'member-add', { did: E.did });
      await send(nm, O, 'member-add', role ? { did: DID, role } : { did: DID });
      const m = await ep.makeEpoch({ space: cxOf[nm], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, E.did, DID]) });
      await send(nm, O, 'epoch', m.body, m.copies);
      madeKeys[nm] = m.key;
      await nodeAbout(nm, O, m.key, 1, nm === 'grove' ? 'OWNER WORDS IN GROVE' : 'Garden words from its owner.');
      await send(nm, O, 'post', await PX.sealPost(m.key, { space: cxOf[nm], epoch: 1, author: O.did }, card('A card in ' + nm, { title: 'Card of ' + nm })));
    }
    for (const nm of ['grove', 'garden']) { p1 = keoCall(frame, 'cx.add', { address: addr(nm) }); await ask(true); r = await p1; check('(setup) the person adds ' + nm + ' to the list', r.ok, r); }
    await sleep(500);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    check('(setup) approving opens the keys of both (one passkey ceremony)', r.ok, r);
    const openLounge = async (address) => {
      // the world's own move to a lounge (the page's constellations are on its list), which restarts the world frame as the lounge
      const go = await frame.evaluate((ad) => window.keo.call('world.go', { kind: 'lounge', address: ad }, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), address).catch(() => ({ ok: true }));
      if (go && go.ok === false) return null;
      frame = await waitForWorld(page, 'lounge');
      await grab(frame);
      return frame;
    };
    const lg = await openLounge(addr('grove'));
    check('(setup) the lounge of grove opens', !!lg);
    P = await until(async () => { const pp = await readPanel(frame); return pp && pp.space && pp.space.isPrivate === true && typeof pp.space.about === 'string' && pp.pills.length ? pp : null; }, 40000);
    check('grove shows the OWNER\'s words, the person being an admin; the creator is the owner\'s name on the host (olive@host); the gear is there for an admin', !!P && P.space.about === 'OWNER WORDS IN GROVE' && descOf(P) === 'OWNER WORDS IN GROVE' && P.space.createdBy === 'olive@' + H.host && P.space.manage === true && !!P.gear && panelTexts(P).includes('olive@' + H.host), P && [P.space, panelTexts(P), !!P.gear]);
    await page.screenshot({ path: path.join(WORK, 'abt-8-grove.png') });
    await click(page, P.gear.rect, 'gear (admin)');
    await until(() => aboutRect(frame, '[data-about=save]'), 20000);
    check('an admin\'s window starts with what the owner wrote', (await fieldText()).replace(/\n+/g, '\n').trim() === 'OWNER WORDS IN GROVE', await fieldText());
    await click(page, await aboutRect(frame, '[data-about=text]'), 'the box');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Admin words for grove');
    await sleep(300);
    const gLog = (await logOf('grove')).entries.length;
    await click(page, await aboutRect(frame, '[data-about=save]'), 'Save (admin)');
    await waitQuestion(); await ask(true);
    await until(async () => (await aboutRect(frame, '[data-about=save]')) === null, 40000);
    check('an admin\'s change is sent (one entry) and the panel shows it', (await until(async () => (await logOf('grove')).entries.length === gLog + 1, 15000)) === true && !!(await until(async () => { const pp = await readPanel(frame); return pp && descOf(pp) === 'Admin words for grove' ? pp : null; }, 20000)));
    const gAb = await aboutsIn('grove', madeKeys.grove, 1, [O.did, DID]);
    check('Node opens the admin\'s entry to exactly { v: 1, kind: "about", text } beside the owner\'s', gAb.length === 2 && eq(gAb[1], { v: 1, kind: 'about', text: 'Admin words for grove' }), gAb);
    // a person who is a plain member of grove writes one: it is ignored
    await nodeAbout('grove', E, madeKeys.grove, 1, 'EMMA IS ONLY A MEMBER');
    await sleep(5600);
    const gf = await keoCall(frame, 'cx.feed', { address: addr('grove') });
    check('and a description an ordinary member of grove writes afterwards is ignored there too', gf.ok && gf.r.space.about === 'Admin words for grove', gf);

    const lg2 = await openLounge(addr('garden'));
    check('(setup) the lounge of garden opens', !!lg2);
    P = await until(async () => { const pp = await readPanel(frame); return pp && pp.space && pp.space.isPrivate === true && typeof pp.space.about === 'string' && pp.pills.length ? pp : null; }, 40000);
    check('garden, where the person is an ordinary member: the owner\'s words are shown, the pills are there (two, beside the event card), and there is NO gear', !!P && descOf(P) === 'Garden words from its owner.' && P.space.manage === false && P.gear === null && P.pills.length >= 2, P && [P.space, panelTexts(P), P.gear]);
    await page.screenshot({ path: path.join(WORK, 'abt-9-garden.png') });
    rf = await refused(addr('garden'));
    check('and the shell refuses the person\'s own try at it in words, before any question, with nothing sent', rf.o.ok === false && /Only an owner or an admin of .*\/c\/garden may change what it says about itself\./.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);

    // ---- K: a public constellation keeps its panel as it was ---------------------------------------------------------------------------------------------------
    phase = 'K';
    const lg3 = await openLounge(addr('plaza'));
    check('(setup) the lounge of plaza opens', !!lg3);
    P = await until(async () => { const pp = await readPanel(frame); return pp && pp.space && pp.space.isPrivate === false ? pp : null; }, 40000);
    check('plaza (not private, the page an ordinary member) has the same fuller panel (slice d): "public . N members", the creator line, Wiki and Canvas and NO Map, no gear, no description, no "You are a member" sentence and no Join', !!P && /^public \u00b7 \d+ members?$/.test(panelTexts(P)[2] || '') && eq(P.pills.map((x) => x.label), ['Wiki', 'Canvas']) && P.gear === null && P.space.about === '' && P.texts.some((t) => /^Created .* by /.test(t.text)) &&
      !P.texts.some((t) => /You are (not )?a member/.test(t.text)) && !P.texts.some((t) => t.text === 'Join'), P && [panelTexts(P), P.pills.map((x) => x.label), P.gear, P.space]);

    phase = 'Z';
    check('every request of the world frame stayed inside the package and the test\'s hosts: no host-shaped request from the world', hostShaped.length === 0, hostShaped);
    check('nothing left the shell page for anywhere but the test\'s own hosts', outside.filter((x) => !/^(GET|POST|OPTIONS) https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(x)).length === 0, outside.filter((x) => !/^(GET|POST|OPTIONS) https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(x)).slice(0, 5));
    check('no page error', errors.filter((e) => /PAGEERROR/.test(e)).length === 0, errors.filter((e) => /PAGEERROR/.test(e)));
    console.log('\n' + passed + ' passed, ' + failed + ' failed');
  } finally {
    for (const c of toClose) { try { await c.close(); } catch (e) { /* closed */ } }
    await ctx.close();
  }
  if (errors.length) { console.log('errors seen: ' + errors.length); errors.slice(0, 10).forEach((e) => console.log('  ' + e)); }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FATAL', e && e.stack || e); process.exit(2); });
