// SEARCH and the REEL / SCROLL TOGGLE of the lounge of a private constellation read on this device (kernel ConstellationLounge.openLocal; PostCardView's comment chip
// for a local card), by REAL clicks, typing and keys against a REAL keo-server host started on a loopback port by this test and a virtual authenticator.
//
// What it shows: the package holds the kernel code for it; the lounge opened by the Constellations window's Open button draws the view toggle, the search box and "+ Postcard"
// side by side in one row, inside the window and not over each other (the sort button is drawn left of the toggle and reads "Stellar", the order the lounge opens on: see keo-lounge-sort-ui-test.js); the feed has 28 top-level posts, of which the shell gives twenty a page, and Stellar reads every page, so the lounge opens on "1 / 28";
// a search typed into the box by real keys and sent by Enter reads every page (the oldest post, beyond the first twenty, is found), keeps the posts that hold every word in
// their title or words (capitals and accents ignored: "TOMATO", "cafe" finds "Café"), says "N of M" and shows a close glyph inside the box, marks the words found in the card
// (title and text), says in words when nothing matches ("compost" is only in a comment: comments are not searched) and shows "0 / 0"; the close glyph and an emptied box with
// Enter bring everything back; the Scroll view (a real click on its glyph) lists the cards with a comment chip showing the count the feed gave, opens a card's comments in place
// (a click on the chip), has the plain-text comment box there (an empty Comment answered in the shell's words with no question, a "No" shown in the box with nothing sent, a
// "Yes" after the shell's ten seconds posting one entry that Node opens with another member's key, the chip's count going up), takes a search too (rows filtered, words marked,
// "No postcards match" in the list's place when nothing does); back to the Reel by its glyph; a post made with "+ Postcard" while a search is on ends the search and the new card
// comes first; the world frame asked no host for anything and the page's own requests to the host were GETs and event posts; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-search-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator, a headed run, more than 500 posts (the bound), a search of a post waiting for a key, a narrow window, the keyboard moving between the toggle's two
// glyphs, the sort (its own test).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-search-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const rowBtnRect = (frame, name, address) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); if (!w) return null; return w.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=row][data-address="' + s.address + '"] [data-lcx=' + s.name + ']'); }, { win: WIN, name, address });
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const paras = (doc) => ((doc && doc.content) || []).map((p) => (p.content || []).map((t) => t.text || '').join(''));
// what the lounge shows: the reel card's text and marks, the nav label, every visible morph text
const readLounge = (frame) => frame.evaluate(() => {
  const vis = (n) => { if (!n) return false; const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none'; };
  const card = document.querySelector('.lounge-reel-card');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && vis(m.renderContext().shapeNode)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world);
  const content = card && card.querySelector('.lively-postcard-view-content'), title = card && card.querySelector('.lively-postcard-view-title');
  const marks = card ? Array.from(card.querySelectorAll('mark.lounge-hit')).map((x) => x.textContent) : [];
  const titleMarks = title ? Array.from(title.querySelectorAll('mark.lounge-hit')).map((x) => x.textContent) : [];
  const bodies = Array.from(document.querySelectorAll('.lounge-comment-body')).filter((n) => vis(n)).map((n) => n.innerText.trim());
  return { bodies, cardText: content ? content.innerText : null, title: title ? title.innerText : null, marks, titleMarks, reelShown: !!card && vis(card), texts, startup: window.keo.init.startup.kind + ' ' + window.keo.init.startup.address };
});
// the Scroll view's rows: each card's title, its comment chip's count, the marks in it, and where the chip is on the screen (frame coordinates)
const readRows = (frame) => frame.evaluate(() => {
  const vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden'; };
  const out = [];
  Array.from(document.querySelectorAll('.lively-postcard-view-title')).forEach((t) => {
    if (t.closest('.lounge-reel-card') || !vis(t)) return;
    let n = t; while (n.parentElement && n.parentElement.querySelectorAll('.lively-postcard-view-title').length === 1) n = n.parentElement;
    const chip = Array.from(n.querySelectorAll('button')).find((b) => /mode_comment/.test(b.textContent));
    const cb = chip ? chip.getBoundingClientRect() : null;
    out.push({ title: t.textContent, chip: chip ? chip.textContent.replace('mode_comment', '').trim() : null, chipRect: cb && { x: cb.x, y: cb.y, w: cb.width, h: cb.height }, marks: Array.from(n.querySelectorAll('mark.lounge-hit')).map((x) => x.textContent), titleMarks: Array.from(t.querySelectorAll('mark.lounge-hit')).map((x) => x.textContent) });
  });
  return out;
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
  check('the package\'s kernel files hold the local search (_searchTextOf, _markSearchHits, _fetchFeedLocal reading every page) and the local comment chip', /_searchTextOf/.test(K('ConstellationLounge.js')) && /_markSearchHits/.test(K('ConstellationLounge.js')) && /LOCAL_SEARCH_MAX/.test(K('ConstellationLounge.js')) && /_showCommentChip \|\| this\._compactMode/.test(K('PostCardView.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lsr-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const hostShaped = [];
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
    const questionUp = async () => (await page.$('#keo-confirm:not([hidden])')) !== null;

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'lsr-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception');
    const certE = await F.cert(E, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const send = async (name, P, type, body, copies) => {
      const st = await F.statement(P, certE, { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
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
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=500')).json());
    const seqNow = async () => (await summary('ring')).seq;

    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const asE = async (c) => send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, c));
    const asPage = async (c) => { const o = keoCall(frame, 'cx.post', { address: addr('ring'), card: c }); await ask(true); const x = await o; if (!x.ok) throw new Error('cx.post: ' + x.e); return x.r; };
    // oldest first: the needle (beyond the shell's first page of twenty once everything is there), 24 fillers, then the cards a search should find, newest last
    await asE(card('the needle in the haystack', { title: 'Needle card' }));
    for (let i = 1; i <= 24; i++) await asE(card('nothing to see in number ' + i, { title: 'Filler ' + i }));
    // two paragraphs, so that a search can be tried across the end of one and the start of the next
    const tomato = await asPage(card('', { title: 'Tomato seedlings', doc: { type: 'doc', content: [para('Eleven came up in the window box'), para('The garden shed roof needs mending.')] } }));
    const seeds = await asPage(card('Bring what you have too many of.', { title: 'Seed swap' }));
    await asE(card('Café opened near the garden gate.', { title: 'Garden notes' }));
    await asPage(card('Add compost to the beds', { replyTo: { id: tomato.id } }));
    await asE(card('I will bring tea', { replyTo: { id: seeds.id } }));
    await asPage(card('Count me in', { replyTo: { id: seeds.id } }));
    const logNow = await logOf('ring');
    check('(setup) the host holds the genesis, the key changes, the member and 31 posts (28 top-level cards and 3 replies)', logNow.entries.length === (await summary('ring')).seq && logNow.entries.length >= 31, logNow.entries.length);
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);
    const lastEntry = async () => { const l = await logOf('ring'); return l.entries[l.entries.length - 1]; };
    const opened = async (e) => { try { return await PX.openPost(e.msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 }); } catch (x) { return { threw: x.code + ' ' + x.message }; } };

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const openRect = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('the Constellations window has an Open button on the private constellation\'s row', !!openRect, openRect);
    const n0 = worldSide.length;
    await click(page, openRect, 'Open');
    frame = await waitForWorld(page, 'lounge');
    const lng = () => readLounge(frame);
    const navLabel = (x) => x.texts.filter((t) => /^\d+ \/ \d+\+?$/.test(t));
    const countLabel = (x) => x.texts.filter((t) => /^\d+ of \d+\+?$/.test(t));
    let X = await until(async () => { const x = await lng(); return x.cardText && navLabel(x).length ? x : null; }, 40000);
    const frameBox = await (await frame.frameElement()).boundingBox();
    const textRect = (t, nth) => rectOf(frame, (a) => { const hits = []; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === a[0] && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hits.push(m); (m.submorphs || []).forEach(walk); })($world); return hits[a[1] || 0] || null; }, [t, nth || 0]);
    const ownerRectOfText = (t) => rectOf(frame, (s) => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === s && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit && hit.owner; }, t);
    const buttonRect = (label) => rectOf(frame, (l) => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Button && m.label && m.label.textString === l && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }, label);
    // the search box's own field: the editable Text whose box also holds the "search" glyph
    const searchFieldRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Text && m.allowInput && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search') && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    // the search BOX (the one whose submorphs hold the "search" glyph), and the close glyph inside it (the menu bar has a "close" of its own)
    const searchBoxRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Text && m.allowInput && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search') && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m.owner; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const closeRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m.textString === 'close' && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search') && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const searchFieldText = () => frame.evaluate(() => { let t = null; (function walk(m) { if (m instanceof lively.morphic.Text && m.allowInput && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search')) t = m.textString; (m.submorphs || []).forEach(walk); })($world); return t; });
    // an editable field that is not the search box's (a comment box), the nth visible one
    const commentFieldRect = (nth) => rectOf(frame, (n) => { const hits = []; (function walk(m) { if (m instanceof lively.morphic.Text && m.allowInput && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode) && !(m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search'))) hits.push(m); (m.submorphs || []).forEach(walk); })($world); return n < 0 ? hits[hits.length + n] : hits[n]; }, nth);
    const doSearch = async (q) => {
      await click(page, await searchFieldRect(), 'search field');
      await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
      if (q) await page.keyboard.type(q, { delay: 15 });
      await page.keyboard.press('Enter');
    };

    phase = 'E';
    check('the lounge opens on its newest card with a nav label of "1 / 28" (the lounge opens on Stellar, which reads every page, so all 28 are held at once and the label has no "+")', !!X && /Caf/.test(X.cardText || '') && navLabel(X).indexOf('1 / 28') >= 0, X && [X.cardText, navLabel(X)]);
    const createRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && /^(\+ ?Postcard|\+|add)$/.test(m.textString.trim()) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const tog1 = await textRect('view_carousel'), tog2 = await textRect('view_list'), box = await searchBoxRect(), ph = await textRect('Search c/ring…'), pill = await createRect();
    note('create control: ' + JSON.stringify(pill) + '; visible texts of the chrome row: ' + JSON.stringify(X.texts.filter((t) => t.length < 14)));
    check('the view toggle, the search box and "+ Postcard" are drawn', !!tog1 && !!tog2 && !!box && !!ph && !!pill, [tog1, tog2, box, ph, pill]);
    if (tog1 && tog2 && box && pill) {
      const togRight = tog2.x + tog2.w, onRow = (a) => Math.abs((a.y + a.h / 2) - (box.y + box.h / 2)) < box.h;
      check('they sit in one row, left to right: toggle, search box, "+ Postcard", with no overlap, and all inside the window', togRight <= box.x && box.x + box.w <= pill.x && onRow(tog1) && onRow(pill) && tog1.x >= frameBox.x && pill.x + pill.w <= frameBox.x + frameBox.width && box.y >= frameBox.y, { tog1, tog2, box, pill, frameBox });
    }
    check('the Sort button is drawn and reads "Stellar" (the lounge opens on it; its own test is keo-lounge-sort-ui-test.js); the menu is closed, so no "Sort by" and no other order is listed', X.texts.indexOf('Stellar \u2B50') >= 0 && !X.texts.some((t) => /^Sort by$|^Hyphy|^Goosed|^New \u{1FAE7}/u.test(t)), X.texts.filter((t) => /Sort|Stellar|Hyphy|Goosed|New/.test(t)));
    check('the Reel is the active view and there is no count and no close glyph yet', countLabel(X).length === 0 && X.texts.indexOf('close') < 0, [countLabel(X), X.texts]);
    await page.screenshot({ path: path.join(WORK, 'lsr-1-lounge.png') });

    phase = 'F';
    await doSearch('garden shed');
    X = await until(async () => { const x = await lng(); return countLabel(x).length && /Tomato/.test(x.title || '') ? x : null; }, 40000);
    check('"garden shed" (typed by real keys, Enter) keeps one post of the 28: the tomato card; the box says "1 of 28" and shows a close glyph', !!X && countLabel(X)[0] === '1 of 28' && !!(await closeRect()) && navLabel(X).indexOf('1 / 1') >= 0, X && [countLabel(X), navLabel(X), X.title]);
    check('both words are marked in the card\'s text (as written: "garden", "shed") and the title has none', !!X && X.marks.join('|') === 'garden|shed' && X.titleMarks.length === 0, X && [X.marks, X.titleMarks]);
    const fb = await searchBoxRect();
    const cl1 = await closeRect(), cn1 = await textRect(countLabel(X)[0] || '1 of 28'), fld1 = await searchFieldRect();
    check('the count and the close glyph are inside the search box, to the right of the field, and the box is where it was (same row, same width)', !!fb && !!cl1 && !!cn1 && !!fld1 && cl1.x >= fb.x && cl1.x + cl1.w <= fb.x + fb.w + 1 && cn1.x >= fb.x && cn1.x + cn1.w <= cl1.x + 1 && fld1.x + fld1.w <= cn1.x + 1 && Math.abs(fb.x - box.x) < 2 && Math.abs(fb.w - box.w) < 2, { fb, cl1, cn1, fld1, box });
    note('the focused search field: ' + JSON.stringify(await frame.evaluate(() => { const a = document.activeElement; if (!a) return null; const c = getComputedStyle(a); return { tag: a.tagName, cls: a.className, outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor, border: c.borderTopStyle + ' ' + c.borderTopWidth + ' ' + c.borderTopColor }; })));
    await page.screenshot({ path: path.join(WORK, 'lsr-2-search.png') });

    await doSearch('garden');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '2 of 28' && /Garden notes/.test(x.title || '') && x.titleMarks.length ? x : null; }, 30000);
    check('"garden" keeps two posts: the newest, "Garden notes", comes first ("1 / 2"), the tomato card second', !!X && navLabel(X).indexOf('1 / 2') >= 0 && /Garden notes/.test(X.title || ''), X && [countLabel(X), navLabel(X), X.title]);
    check('the word is marked in the title ("Garden", as written) and in the text', !!X && X.titleMarks.join('|') === 'Garden' && X.marks.indexOf('garden') >= 0, X && [X.titleMarks, X.marks]);

    await doSearch('CAFE');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' && /Caf/.test(x.cardText || '') && x.marks.length ? x : null; }, 30000);
    check('"CAFE" (capitals, no accent) finds "Café" and marks it as written', !!X && X.marks.join('|') === 'Café', X && [countLabel(X), X.marks]);

    // an accent in the QUERY only (the card says "window"): the query is folded too
    await doSearch('wíndow');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' && /Tomato/.test(x.title || '') && x.marks.length ? x : null; }, 30000);
    check('"wíndow" (an accent the card does not have) finds the card that says "window" and marks it as written', !!X && X.marks.join('|') === 'window', X && [countLabel(X), X.marks]);
    // Run-together words must find nothing. Each "finds nothing" search follows one that finds the card, so a "0 of 28" left from before cannot answer for it.
    // The end of a title and the start of its words are two words:
    await doSearch('seedlingseleven');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '0 of 28' ? x : null; }, 30000);
    check('"seedlingseleven" (the end of a title and the start of its words, run together) finds nothing: "0 of 28"', !!X && navLabel(X).indexOf('0 / 0') >= 0, X && [countLabel(X), navLabel(X)]);
    await doSearch('window');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' && /Tomato/.test(x.title || '') ? x : null; }, 30000);
    check('"window" finds the card again (so the next "finds nothing" is a new answer)', !!X, X && countLabel(X));
    // the last word of one paragraph and the first of the next are two words:
    await doSearch('boxthe');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '0 of 28' ? x : null; }, 30000);
    check('"boxthe" (the last word of one paragraph and the first of the next, run together) finds nothing: "0 of 28"', !!X && navLabel(X).indexOf('0 / 0') >= 0, X && [countLabel(X), navLabel(X)]);

    await doSearch('needle');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' && /Needle/.test(x.title || '') ? x : null; }, 30000);
    check('"needle" finds the OLDEST post, which is beyond the first page of twenty: every page is read ("1 of 28", no "+")', !!X && navLabel(X).indexOf('1 / 1') >= 0, X && [countLabel(X), navLabel(X), X.title]);

    await doSearch('compost');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '0 of 28' ? x : null; }, 30000);
    check('"compost" is in a comment only: nothing matches, "0 of 28", "0 / 0", and the card\'s place says so in words, with the reason', !!X && navLabel(X).indexOf('0 / 0') >= 0 && X.texts.some((t) => /^No postcards match “compost”\./.test(t) && /comments are not\./.test(t)), X && [countLabel(X), navLabel(X), X.texts.filter((t) => /match/.test(t))]);
    await page.screenshot({ path: path.join(WORK, 'lsr-3-nomatch.png') });

    await doSearch('TOMATO');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' && /Tomato/.test(x.title || '') && x.titleMarks.length ? x : null; }, 30000);   // the marks are drawn up to 1.8 s after the card shows
    check('"TOMATO" finds the tomato card (the title is searched; marked "Tomato")', !!X && X.titleMarks.join('|') === 'Tomato', X && [X.titleMarks, X.marks]);

    phase = 'G';
    // the close glyph by a real click
    await click(page, await closeRect(), 'close glyph');
    X = await until(async () => { const x = await lng(); return countLabel(x).length === 0 && /Caf/.test(x.cardText || '') && navLabel(x).indexOf('1 / 28') >= 0 ? x : null; }, 30000);
    check('a click on the close glyph empties the box, takes the count and the glyph away and brings every post back ("1 / 28", the newest card, no marks)', !!X && !(await closeRect()) && X.marks.length === 0 && (await searchFieldText()) === '', X && [countLabel(X), navLabel(X), X.marks, await closeRect(), await searchFieldText()]);
    check('the placeholder is shown again', !!(await textRect('Search c/ring…')));
    // an emptied box and Enter
    await doSearch('tomato');
    await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' ? x : null; }, 30000);
    await doSearch('');
    X = await until(async () => { const x = await lng(); return countLabel(x).length === 0 && navLabel(x).indexOf('1 / 28') >= 0 ? x : null; }, 30000);
    check('an emptied box and Enter bring every post back too', !!X, X && [countLabel(X), navLabel(X)]);

    phase = 'H';
    // --- the Scroll view, by a real click on its glyph
    await click(page, await textRect('view_list'), 'scroll glyph');
    let rows = await until(async () => { const x = await readRows(frame); return x.length >= 28 && x.slice(0, 3).every((y) => y.chip !== null) ? x : null; }, 60000);
    check('a real click on the scroll glyph shows the list: all 28 cards (every page was read at opening) newest first, and the reel card is hidden', !!rows && rows.length === 28 && /Garden notes/.test(rows[0].title) && /Seed swap/.test(rows[1].title) && /Tomato/.test(rows[2].title) && (await lng()).reelShown === false, rows && rows.slice(0, 4).map((y) => y.title));
    check('each card has a comment chip, and its number is the count the feed gave: none, 2 and 1 for the first three; no further request to the shell was needed for them', !!rows && rows[0].chip === '' && rows[1].chip === '2' && rows[2].chip === '1', rows && rows.slice(0, 3).map((y) => y.chip));
    await page.screenshot({ path: path.join(WORK, 'lsr-4-scroll.png') });
    // open the "Seed swap" comments by a real click on its chip
    const off = await (await frame.frameElement()).boundingBox();
    const chip = rows && rows[1].chipRect;
    await click(page, chip && { x: chip.x + off.x, y: chip.y + off.y, w: chip.w, h: chip.h }, 'chip of Seed swap');
    X = await until(async () => { const x = await lng(); return x.bodies.some((t) => /I will bring tea/.test(t)) && x.bodies.some((t) => /Count me in/.test(t)) ? x : null; }, 30000);
    check('a click on the chip opens the card\'s two comments in place, oldest first', !!X && X.texts.indexOf('Add a comment') >= 0 && X.texts.filter((t) => t === 'Reply').length === 2, X && [X.bodies, X.texts.filter((t) => /Reply|Add a comment/.test(t))]);
    await page.screenshot({ path: path.join(WORK, 'lsr-5-comments.png') });

    // the plain-text comment box of the list
    const posts0 = hostPosts().length, seq0 = await seqNow();
    await click(page, await buttonRect('Comment'), 'Comment (empty)');
    X = await until(async () => { const x = await lng(); return x.texts.some((t) => /^A card needs some words\.?$/.test(t)) ? x : null; }, 10000);
    check('an empty Comment is answered in the shell\'s words in the box, with no question, nothing sent', !!X && !(await questionUp()) && hostPosts().length === posts0 && (await seqNow()) === seq0, X && X.texts.filter((t) => /words/.test(t)));
    await page.screenshot({ path: path.join(WORK, 'lsr-5b-empty-comment.png') });
    note('errors so far: ' + JSON.stringify(errors.slice(-6)));
    await click(page, await commentFieldRect(-1), 'comment field');
    await page.keyboard.type('Tea for two', { delay: 15 });
    X = await lng();
    check('typing takes the sentence away', !X.texts.some((t) => /^A card needs some words/.test(t)), X.texts.filter((t) => /words/.test(t)));
    await click(page, await buttonRect('Comment'), 'Comment');
    await ask(false);
    X = await until(async () => { const x = await lng(); return x.texts.some((t) => /^Not posted: it was not confirmed\.?$/.test(t)) ? x : null; }, 15000);
    check('a "No" gives "Not posted: it was not confirmed." in the box and sends nothing', !!X && hostPosts().length === posts0 && (await seqNow()) === seq0, X && X.texts.filter((t) => /Not posted/.test(t)));
    await sleep(11000);
    await click(page, await buttonRect('Comment'), 'Comment again');
    await ask(true);
    X = await until(async () => { const x = await lng(); return x.bodies.some((t) => /^Tea for two$/.test(t)) ? x : null; }, 30000);
    check('after the shell\'s ten seconds a "Yes" posts: the comment is in the list under the card, the sentence is gone', !!X && !X.texts.some((t) => /Not posted/.test(t)), X && [X.bodies, X.texts.filter((t) => /Not posted/.test(t))]);
    await sleep(1000);
    check('the host took exactly one new entry, and Node opens it: the words, naming the CARD it answers', (await seqNow()) === seq0 + 1 && hostPosts().length === posts0 + 1, [await seqNow(), seq0]);
    const e1 = await lastEntry(), c1 = await opened(e1);
    check('(opened by Node) the card has no title, the words typed, and replyTo is the Seed swap card', !c1.threw && JSON.stringify(paras(c1.doc)) === JSON.stringify(['Tea for two']) && !!c1.replyTo && c1.replyTo.id === seeds.id, c1);
    rows = await readRows(frame);
    check('the chip of that card now says 3', !!rows && /Seed swap/.test(rows[1].title) && rows[1].chip === '3', rows && rows.slice(0, 3).map((y) => [y.title, y.chip]));
    await page.screenshot({ path: path.join(WORK, 'lsr-6-posted.png') });

    phase = 'I';
    // --- a search in the Scroll view
    await doSearch('garden');
    rows = await until(async () => { const x = await readRows(frame); return x.length === 2 && x[0].titleMarks.length && x[1].marks.length ? x : null; }, 40000);   // the marks are drawn up to 1.8 s after the rows show
    X = await lng();
    check('"garden" in the Scroll view leaves two rows ("Garden notes", the tomato card), with the words marked, and says "2 of 28"', !!rows && /Garden notes/.test(rows[0].title) && /Tomato/.test(rows[1].title) && rows[0].titleMarks.join('') === 'Garden' && rows[1].marks.indexOf('garden') >= 0 && countLabel(X)[0] === '2 of 28', rows && [rows.map((y) => [y.title, y.marks, y.titleMarks]), countLabel(X)]);
    check('the open comments went with the old rows', !X.bodies.some((t) => /Tea for two|Count me in/.test(t)), X.bodies);
    await page.screenshot({ path: path.join(WORK, 'lsr-7-scroll-search.png') });
    await doSearch('zzzz');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '0 of 28' ? x : null; }, 30000);
    rows = await readRows(frame);
    check('a search that finds nothing, in the Scroll view, empties the list and says why in the list\'s place', !!X && rows.length === 0 && X.texts.filter((t) => /^No postcards match “zzzz”\./.test(t)).length >= 1, X && [rows.length, X.texts.filter((t) => /match/.test(t))]);
    await click(page, await closeRect(), 'close glyph');
    rows = await until(async () => { const x = await readRows(frame); return x.length >= 28 ? x : null; }, 40000);
    check('the close glyph brings all 28 rows back, and the empty-list sentence is gone', !!rows && rows.length === 28 && !(await lng()).texts.some((t) => /^No postcards match/.test(t)), rows && rows.length);

    phase = 'J';
    // --- back to the Reel by its glyph
    await click(page, await textRect('view_carousel'), 'reel glyph');
    X = await until(async () => { const x = await lng(); return x.reelShown && /Caf/.test(x.cardText || '') ? x : null; }, 30000);
    check('a click on the reel glyph shows the reel again with its card and nav label', !!X && navLabel(X).indexOf('1 / 28') >= 0 && (await readRows(frame)).length === 0, X && [navLabel(X), X.reelShown]);

    phase = 'K';
    // --- a post made while a search is on ends the search and the new card comes first
    await doSearch('needle');
    await until(async () => { const x = await lng(); return countLabel(x)[0] === '1 of 28' ? x : null; }, 30000);
    await sleep(11000);
    await click(page, await createRect(), '+ Postcard');
    const edOk = await until(async () => frame.evaluate(() => !!document.querySelector('.ProseMirror')), 30000);
    check('"+ Postcard" opens the editor while a search is on', !!edOk, edOk);
    const seqD = await seqNow();
    await frame.locator('.ProseMirror').first().click();
    await page.keyboard.type('A fresh card with other words', { delay: 15 });
    const fo = await (await frame.frameElement()).boundingBox();
    const pb = await frame.evaluate(() => { const b = Array.from(document.querySelectorAll('.pce-floating-actions button')).find((x) => /Post/.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; });
    await click(page, pb && { x: pb.x + fo.x, y: pb.y + fo.y, w: pb.w, h: pb.h }, 'Post');
    await ask(true);
    X = await until(async () => { const x = await lng(); return /A fresh card with other words/.test(x.cardText || '') ? x : null; }, 40000);
    check('after the post the search is over (no count, no close glyph, empty box) and the new card is first, with no marks', !!X && countLabel(X).length === 0 && !(await closeRect()) && X.marks.length === 0 && (await searchFieldText()) === '', X && [countLabel(X), navLabel(X), X.marks]);
    check('the host took exactly one new entry', (await seqNow()) === seqD + 1, [await seqNow(), seqD]);
    await page.screenshot({ path: path.join(WORK, 'lsr-8-after-post.png') });

    phase = 'Z';
    const mine = worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x));
    note('world-side requests since the lounge was opened: ' + JSON.stringify(worldSide.slice(n0)));
    check('the world frame asked no host for anything: no request outside the package, none for a path only a host answers (/@handle, /c/, /dids/)', mine.length === 0 && hostShaped.length === 0, [mine, hostShaped]);
    check('the page\'s own requests to the host were GETs and event posts only', outside.filter((x) => x.indexOf(origin) >= 0).every((x) => /^GET /.test(x) || /^POST .*\/events$/.test(x)), outside.filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x) && !/^POST .*\/events$/.test(x)));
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
