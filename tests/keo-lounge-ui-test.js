// The LOUNGE of a private constellation, read on this device (kernel ConstellationLounge.openLocal, started as the world kind `lounge` by the shell, filled by the
// bridge ops cx.feed, cx.card and cx.replies), as a person reaches it: the Constellations window's own "Open" button on a row whose keys are open, by a REAL click,
// against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository) and a virtual authenticator.
//
// What it shows: the package holds the kernel files and the shell files of the lounge; the row of a constellation whose keys are open has an Open button, and a row
// that is not open has none; a real click on it moves the world to the lounge (start kind `lounge`, the address kept for a refresh); the lounge draws the newest top-level
// post as a real postcard with its words and title, the author by name (the person's own label for the person, a short form of the DID for another member), the
// count "1 / 2", and below it the comments of that post once it is turned to (the replies of both people, oldest first, under a plain-text "Add a comment" composer, each with a Reply button);
// the arrow key turns the card; the search box, the view toggle and "+ Postcard" are shown (the search and the toggle are tested by tests/keo-lounge-search-ui-test.js) and sort is not (that these write is tested by tests/keo-cxeditor-local-test.js
// for the editor and, for the lounge's own button and composers, by tests/keo-lounge-write-ui-test.js); the Clusters panel says why a private constellation lists none and offers its button, and the members panel lists the two people in it (the list itself is tested by tests/keo-lounge-members-ui-test.js); the quick
// info panel says where it is kept and that it is private; the menu bar names the constellation; a reload lands on the lounge again; the shell refuses to go to a
// constellation that is not on the list, in words; and the world asked NO host for anything (every request of the world frame was to the package), while the
// page's own requests to the host were plain GETs of the log and the key file.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator, a real network or TLS, WRITING from the lounge (the button and the composer are only seen to be there, not used here: see tests/keo-lounge-write-ui-test.js), posts under a key the device does not hold being listed
// by the lounge (the shell's words for them are tested through the ops), a log of more than a few entries.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), PX = sh('keo-cxpost.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const note = (s) => console.log('NOTE ' + s);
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
const rowBtnRect = (frame, name, address) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); if (!w) return null; return w.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=row][data-address="' + s.address + '"] [data-lcx=' + s.name + ']'); }, { win: WIN, name, address });  // the window is DOM in a Box: a button of a row by its data-lcx and the row's address
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
// what the lounge shows: the reel card's text, the thread's text, the nav label, what is visible of the chrome
const readLounge = (frame) => frame.evaluate(() => {
  const vis = (n) => { if (!n) return false; const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none'; };
  const card = document.querySelector('.lounge-reel-card'), thread = document.querySelector('.lounge-comment-thread');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && vis(m.renderContext().shapeNode)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world);
  const content = card && card.querySelector('.lively-postcard-view-content'), title = card && card.querySelector('.lively-postcard-view-title');
  return { cardText: content ? content.innerText : null, cardAll: card ? card.innerText : null, title: title ? title.innerText : null, thread: thread ? thread.innerText : null, texts,
    footerShown: !!(card && card.querySelector('.lively-postcard-view-reactions-footer') && vis(card.querySelector('.lively-postcard-view-reactions-footer'))),
    footerButtons: card && card.querySelector('.lively-postcard-view-reactions-footer') ? card.querySelectorAll('.lively-postcard-view-reactions-footer button').length : 0,
    groupButtons: card ? card.querySelectorAll('.lively-postcard-view-reactions-footer [aria-label="Your reaction"] button').length : 0,
    moreShown: !!(card && Array.from(card.querySelectorAll('button')).some((b) => b.title === 'More' && vis(b))),
    inputs: document.querySelectorAll('textarea,input').length, startup: window.keo.init.startup.kind + ' ' + window.keo.init.startup.address };
});

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-identity.js', 'keo-boot.js']) {
    const src = f === 'keo-boot.js' ? path.join(REPO, 'world', f) : path.join(REPO, 'shell', f);
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(src)));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the local lounge (openLocal, the Open button, the local card)', /openLocal: function/.test(K('ConstellationLounge.js')) && /_doOpenLounge/.test(K('LocalConstellations.js')) && /loungeGo/.test(K('LocalIdentity.js')) && /_showLocalBadge/.test(K('PostCardView.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lng-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const hostShaped = [];     // requests to a path only a host answers (/@handle/..., /c/..., /dids/...), even when the address is the package's own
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
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const ask = async (yes) => { await waitQuestion(); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'lng-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    // the shell refuses to make or join a constellation for somebody with no name on any host: one is claimed on a SECOND host (tests/claim-name.js), so nothing
    // that is counted on the host under test changes
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception'), O = await F.makePerson('inception');
    const certs = {}; for (const p of [E, O]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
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
    const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
    const readNode = async (name) => { const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet }); if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error); return rr.reader; };
    const keyFor = async (name, P, n) => {
      const rr = await readNode(name), e = rr.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    const addr = (n) => H.host + '/c/' + n;

    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const post = async (c) => { const o = keoCall(frame, 'cx.post', { address: addr('ring'), card: c }); await ask(true); const x = await o; if (!x.ok) throw new Error('cx.post: ' + x.e); return x.r; };
    const first = await post(card('Hello ring, this is the first card.', { title: 'First card' }));
    const memberReply = await send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('The member answers the first card', { replyTo: { id: first.id } })));
    await post(card('The owner answers the member', { replyTo: { id: first.id } }));
    await post(card('A reply to the reply, one level down', { replyTo: { id: memberReply } }));
    await send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('A card from the member of its own', { title: 'Member card' })));
    // a second constellation the page is on the list of but cannot read: no Open button there
    await send('closed', O, 'genesis', { name: 'closed', host: H.host, policy: { join: 'open', sealed: true } });
    const m1 = await ep.makeEpoch({ space: cxOf.closed, epoch: 1, prev: null, reason: 'create', history: false, recipients: [{ did: O.did, encryption: O.state.encryption }] });
    await send('closed', O, 'epoch', m1.body, m1.copies);
    p1 = keoCall(frame, 'cx.add', { address: addr('closed') }); await ask(true); r = await p1;
    check('(setup) a constellation the page cannot read is added to its list', r.ok, r);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const rowsNow = () => frame.evaluate((src) => { const w = (new Function('return ' + src))(); if (!w) return null; const root = w.targetMorph.renderContext().shapeNode; const open = Array.from(root.querySelectorAll('[data-lcx=lounge]')).map((b) => b.closest('[data-lcx=row]').getAttribute('data-address')); const rows = Array.from(root.querySelectorAll('[data-lcx=row]')).map((r) => r.getAttribute('data-address')); return { open, rows }; }, WIN);
    const rows = await until(async () => { const x = await rowsNow(); return x && x.rows.length >= 2 ? x : null; }, 40000);
    check('the window lists both constellations', !!rows && rows.rows.length === 2, rows);
    check('the row whose keys are open has an Open button, and the other row has none', !!rows && rows.open.length === 1 && rows.open[0] === addr('ring'), rows);
    await page.screenshot({ path: path.join(WORK, 'lng-1-window.png') });

    phase = 'E';
    const n0 = worldSide.length;
    await click(page, await rowBtnRect(frame, 'lounge', addr('ring')), 'Open');
    frame = await waitForWorld(page, 'lounge');
    let L = await until(async () => { const x = await readLounge(frame); return x.cardText && x.thread !== null ? x : null; }, 30000);
    if (!L) { note('lounge read: ' + JSON.stringify(await readLounge(frame).catch((e) => String(e))).slice(0, 1500)); note('errors: ' + JSON.stringify(errors.filter((e) => !/youtube|Geolocation/.test(e))).slice(0, 2500)); note('module: ' + await frame.evaluate(() => new Promise((res) => { setTimeout(() => res('timeout'), 20000); try { lively.require('lively.identity.ConstellationLounge').toRun(() => { try { const c = lively.identity.ConstellationLounge.open; res('loaded ' + typeof c + ' ' + typeof lively.identity.ConstellationLoungeController.prototype.openLocal); } catch (e) { res('ERR in toRun ' + e.message); } }); } catch (e) { res('ERR ' + e.message); } })).catch((e) => String(e))); await page.screenshot({ path: path.join(WORK, 'lng-fail.png') }); }
    check('a real click on Open moves the world to the lounge of that address', !!L && L.startup === 'lounge ' + addr('ring'), L && L.startup);
    check('the newest top-level post is drawn as a real postcard: its title and its words', !!L && /Member card/.test(L.title || '') && /A card from the member of its own/.test(L.cardText || ''), L && [L.title, L.cardText]);
    check('the card is drawn with its author as a short form of the DID (it is another member\'s), not as the person\'s own name', !!L && /@keo:\S+/.test(L.cardAll || '') && !/@Reader/.test(L.cardAll || '') && L.cardAll.indexOf('tester@') < 0, L && L.cardAll);
    check('the nav label says "1 / 2"', !!L && L.texts.indexOf('1 / 2') >= 0, L && L.texts);
    check('the comments start with the plain-text composer ("Add a comment" and a Comment button), made of morphs: no page text field or textarea', !!L && L.inputs === 0 && /Add a comment/.test(L.thread || '') && L.texts.indexOf('Comment') >= 0, L && [L.inputs, L.thread, L.texts]);
    // since the star and goose (tests/keo-lounge-react-ui-test.js) the footer is there in a private constellation, with the person's two halves in it and nothing the hosted pill adds
    check('the card\'s footer holds only the star and the goose of this device (two buttons, both in the "Your reaction" group), and there is no "more" button (it needs a host)', !!L && L.footerShown === true && L.footerButtons === 2 && L.groupButtons === 2 && L.moreShown === false, L && [L.footerShown, L.footerButtons, L.groupButtons, L.moreShown]);
    await page.screenshot({ path: path.join(WORK, 'lng-2-lounge.png') });

    phase = 'F';
    await page.keyboard.press('ArrowRight');
    L = await until(async () => { const x = await readLounge(frame); return x.cardText && /Hello ring/.test(x.cardText) && x.thread && /answers/.test(x.thread) ? x : null; }, 15000);
    check('the arrow key turns to the first card, drawn with its own title and words', !!L && /First card/.test(L.title || '') && /Hello ring, this is the first card/.test(L.cardText || ''), L && [L.title, L.cardText]);
    check('its two replies are the comments under it, the member\'s first and the owner\'s after, no more', !!L && /The member answers the first card/.test(L.thread) && /The owner answers the member/.test(L.thread) && L.thread.indexOf('The member answers') < L.thread.indexOf('The owner answers'), L && L.thread);
    // the person's own cards and comments carry the name the person holds on a host (tester@<the registrar host>, claimed in the setup), as a name does beside every card since the names
    // work; their identity label, "Reader", is not what a card shows. Another member with no name is still a short form of the identity.
    const myName = 'tester@' + registrar.host;
    check('the owner\'s own comment is by the name the person holds on a host (' + myName + '), not by the identity label "Reader", and the member\'s by a short DID', !!L && L.thread.indexOf(myName) >= 0 && !/@Reader/.test(L.thread) && /@keo:\S+/.test(L.thread), L && L.thread);
    check('the first card is drawn as the person\'s own: by the name the person holds on a host (' + myName + ')', !!L && (L.cardAll || '').indexOf(myName) >= 0 && !/@Reader/.test(L.cardAll || ''), L && L.cardAll);
    check('the nav label says "2 / 2"', !!L && L.texts.indexOf('2 / 2') >= 0, L && L.texts);
    check('the reply to a reply is NOT shown yet, and each of the two comments has a Reply button', !!L && !/one level down/.test(L.thread) && L.texts.filter((t) => t === 'Reply').length === 2, L && [L.thread, L.texts]);
    // the member's comment's "Replies", by a real click
    const repliesRect = await rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === 'Replies' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    await click(page, repliesRect, 'Replies');
    const nested = await until(async () => { const x = await readLounge(frame); return x.thread && /one level down/.test(x.thread) ? x : null; }, 15000);
    check('a real click on "Replies" under the member\'s comment shows the reply to that comment, by name', !!nested && /one level down/.test(nested.thread) && nested.texts.indexOf('Hide replies') >= 0, nested && [nested.thread, nested.texts]);
    await page.screenshot({ path: path.join(WORK, 'lng-3-turned.png') });

    phase = 'G';
    const L2 = await readLounge(frame);
    check('the "+ Postcard" button is shown (the round "+" at this width), so are the search box and the view toggle (their use is tested by tests/keo-lounge-search-ui-test.js), and there is no "Sort"', L2.texts.some((t) => /^\+ ?Postcard$|^\+$/.test(t)) && L2.texts.some((t) => /^Search c\/ring/.test(t)) && L2.texts.indexOf('view_carousel') >= 0 && L2.texts.indexOf('view_list') >= 0 && !L2.texts.some((t) => /^Sort by|^Stellar$|^Hyphy$|^Goosed$/.test(t)), L2.texts);
    check('the Clusters panel says the clusters of a private constellation are listed only to the people in them (a plain read gives none) and offers the button; the members panel lists the two people (heading "Members — 2", the old sentence gone)', L2.texts.some((t) => /^The clusters of a private constellation are listed only to the people in them/.test(t)) && L2.texts.some((t) => t === 'Show my private clusters') && !L2.texts.some((t) => /Rooms are not available|No clusters yet/.test(t)) && L2.texts.some((t) => t === 'Members \u2014 2') && !L2.texts.some((t) => /does not list them yet|kept in its log/.test(t)), L2.texts);
    check('the quick info panel names the constellation and its host, and says it is private with its number of people (the old line "Private. Read on this device ..." is gone since the panel says what the constellation says about itself)', L2.texts.some((t) => t === 'c/ring') && L2.texts.some((t) => t === 'on ' + H.host) && L2.texts.some((t) => /^private \u00b7 \d+ members?$/.test(t)) && !L2.texts.some((t) => /Read on this device/.test(t)), L2.texts);
    const bar = await frame.evaluate(() => { const mb = $world.get(/^MenuBar/); const e = mb && (mb.submorphs || []).find((m) => m.name === 'WorldNameMenuBarEntry'); return e ? e.currentWorldDisplayName() : null; });
    check('the menu bar names the constellation', bar === 'c/ring', bar);
    note('world-side requests since the click: ' + JSON.stringify(worldSide.slice(n0)));
    check('the world frame asked no host for anything: no request outside the package, and none for a path only a host answers (/@handle, /c/, /dids/)', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide, hostShaped]);
    check('the page\'s own requests to the host were GETs only', outside.filter((x) => x.indexOf(origin) >= 0).every((x) => /^GET /.test(x) || /\/events$/.test(x)), outside.filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x) && !/\/events$/.test(x)));

    phase = 'H';
    const away = await keoCall(frame, 'world.go', { kind: 'lounge', address: addr('nothere') });
    check('going to an address the host holds no constellation for is refused in the words of the host (the shell asks the host before it lets a constellation that is not on the list be looked at: only one that is not private can be)', away.ok === false && /no such constellation/i.test(away.e), away);
    const bad = await keoCall(frame, 'world.go', { kind: 'lounge', address: 'maya@example.com' });
    check('and so is an address that is not one', bad.ok === false && /webID/.test(bad.e), bad);
    await page.reload();
    frame = await waitForWorld(page, 'lounge').catch(() => null);
    const back = frame ? await until(async () => { const x = await readLounge(frame); return x.cardText ? x : null; }, 30000) : null;
    check('a reload comes back to the lounge of the same constellation with its card drawn', !!back && back.startup === 'lounge ' + addr('ring'), back && back.startup);
    await page.screenshot({ path: path.join(WORK, 'lng-4-reload.png') });
    const real = errors.filter((e) => !/youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    check('no page error was raised in the whole run (the world\'s two known messages, about a video player script and geolocation, left out)', real.length === 0, real);
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closing */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
