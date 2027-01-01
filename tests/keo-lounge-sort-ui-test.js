// SORT (Stellar, New, Hyphy and Goosed) of the lounge of a private constellation read on this device (kernel ConstellationLounge.openLocal, "sort by"), by REAL clicks and typing
// against a REAL keo-server host started on a loopback port by this test and a virtual authenticator.
//
// What it shows: the lounge opens on Stellar (the order the menu starts with) and draws the Sort button (reading "Stellar") left of the Reel / Scroll toggle, which is left of the
// search box, which is left of "+ Postcard", in one row, with no overlap and all inside the window; the first card is the one with the most stars, from every page of the feed;
// a real click on the button opens a menu that offers all four orders, a second click closes it; Stellar puts the postcards in order of their stars (the oldest one, beyond the
// shell's first twenty, is among the first), equal counts newest first, those with no star after those with some (a person's goose after a star is a goose and no star); Goosed
// does the same with the geese and a search keeps it; a real click on a card's star while an order is on moves nothing, and the new order shows when the feed is read again;
// choosing Hyphy by a real click puts the postcards in order of their number of comments, most first, and equal numbers newest first, reading every page of the
// feed (the OLDEST post, beyond the shell's first twenty, has the most comments and comes first; "1 / 25" with no "+"); the Scroll view lists the same order with the comment chips
// showing why; a turn of the reel goes down the ranking; a search typed while Hyphy is on keeps the order ("2 of 25", the commented card before the uncommented one) and New puts the
// feed's order back; the menu has only its one header line while the constellation is not over the bound; a post made while Hyphy is on puts the order back to New and the new card
// first; and, in a second constellation of more than 500 postcards, the order is made from the newest 500 only (a comment or a star on the very oldest postcard does not lift it)
// and the menu says "Newest 500 postcards only" (at once, since Stellar is the first order); the world frame asked no host for anything; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-sort-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator, a headed run, a narrow window for the menu itself, more than 520 postcards, other people's reactions arriving while the lounge is open.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-sort-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const NEW = 'New \u{1FAE7}', HYPHY = 'Hyphy \u{1F525}', STELLAR = 'Stellar ⭐', GOOSED = 'Goosed \u{1FABF}';   // the button's and the rows' texts (name, space, emoji)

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
// what the lounge shows: the reel card's text and marks, every visible morph text
const readLounge = (frame) => frame.evaluate(() => {
  const vis = (n) => { if (!n) return false; const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none'; };
  const card = document.querySelector('.lounge-reel-card');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && vis(m.renderContext().shapeNode)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world);
  const content = card && card.querySelector('.lively-postcard-view-content'), title = card && card.querySelector('.lively-postcard-view-title');
  return { cardText: content ? content.innerText : null, title: title ? title.innerText : null, reelShown: !!card && vis(card), texts };
});
// the Scroll view's rows: each card's title and its comment chip's count
const readRows = (frame) => frame.evaluate(() => {
  const vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden'; };
  const out = [];
  Array.from(document.querySelectorAll('.lively-postcard-view-title')).forEach((t) => {
    if (t.closest('.lounge-reel-card') || !vis(t)) return;
    let n = t; while (n.parentElement && n.parentElement.querySelectorAll('.lively-postcard-view-title').length === 1) n = n.parentElement;
    const chip = Array.from(n.querySelectorAll('button')).find((b) => /mode_comment/.test(b.textContent));
    out.push({ title: t.textContent, chip: chip ? chip.textContent.replace('mode_comment', '').trim() : null });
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
  check('the package\'s lounge holds the local sort (SORT_OPTIONS_LOCAL, _sortOptions, _resetSort, the ranked read in _fetchFeedLocal)', /SORT_OPTIONS_LOCAL/.test(K('ConstellationLounge.js')) && /_sortOptions:/.test(K('ConstellationLounge.js')) && /_resetSort:/.test(K('ConstellationLounge.js')) && /_sortCapped/.test(K('ConstellationLounge.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lso-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'lso-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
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
    const seqNow = async (name) => (await summary(name || 'ring')).seq;

    // a private open constellation with the page as its owner and E as a member holding the key
    const makeSpace = async (name) => {
      const p = keoCall(frame, 'cx.create', { name, host: H.host, join: 'open', sealed: true }); await ask(true); const r = await p;
      if (!r.ok) throw new Error('cx.create ' + name + ': ' + r.e);
      cxOf[name] = (await summary(name)).cx;
      await send(name, E, 'member-join', {});
      const p2 = keoCall(frame, 'cx.keychange', { address: addr(name) }); await ask(true); const r2 = await p2;
      if (!(r2.ok && r2.r.reason === 'add')) throw new Error('cx.keychange ' + name + ': ' + JSON.stringify(r2));
      return { key: await keyFor(name, E, 2) };
    };
    const ring = await makeSpace('ring');
    check('(setup) the page makes a private open constellation, gives E the key (epoch 2)', !!ring.key);
    const asE = async (c) => send('ring', E, 'post', await PX.sealPost(ring.key, { space: cxOf.ring, epoch: 2, author: E.did }, c));
    const asPage = async (c) => { const o = keoCall(frame, 'cx.post', { address: addr('ring'), card: c }); await ask(true); const x = await o; if (!x.ok) throw new Error('cx.post: ' + x.e); return x.r; };
    // oldest first. The oldest post gets the most comments (it is beyond the shell's first page of twenty once everything is there); two cards have two comments each (a tie: the
    // newer one must come first); the newest has none.
    const needle = await asPage(card('the needle in the haystack', { title: 'Needle card' }));
    for (let i = 1; i <= 20; i++) await asE(card('nothing to see in number ' + i, { title: 'Filler ' + i }));
    const tomato = await asPage(card('', { title: 'Tomato seedlings', doc: { type: 'doc', content: [para('Eleven came up in the window box'), para('The garden shed roof needs mending.')] } }));
    const seeds = await asPage(card('Bring what you have too many of.', { title: 'Seed swap' }));
    const shed = await asPage(card('Roof needs mending before the rains.', { title: 'Shed roof' }));
    await asE(card('Café opened near the garden gate.', { title: 'Garden notes' }));
    for (let i = 1; i <= 5; i++) await asE(card('needle comment ' + i, { replyTo: { id: needle.id } }));
    for (let i = 1; i <= 3; i++) await asE(card('shed comment ' + i, { replyTo: { id: shed.id } }));
    for (let i = 1; i <= 2; i++) await asE(card('seeds comment ' + i, { replyTo: { id: seeds.id } }));
    for (let i = 1; i <= 2; i++) await asE(card('tomato comment ' + i, { replyTo: { id: tomato.id } }));
    check('(setup) the host holds 25 top-level cards and 12 comments (comments: Needle 5, Shed roof 3, Seed swap 2, Tomato 2)', (await seqNow()) >= 37 + 3, await seqNow());
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);
    // Reactions, one a person a post: E (Node) and the page (through the shell's cx.react, which asks its question once for the constellation). The ids are the shell's own, read from its feed.
    //   stars: Filler 3 two (E, page), Seed swap one (page), Needle card one (E); geese: Tomato seedlings two (E, page), Filler 7 one (E, who starred it first: a goose after a star is a goose).
    // Stellar is then: Filler 3, Seed swap and Needle card (equal: the newer first), then the rest newest first; Goosed: Tomato seedlings, Filler 7, then the rest newest first.
    const idOfTitle = {};
    { const fr = await keoCall(frame, 'cx.feed', { address: addr('ring'), limit: 50 });
      if (!fr.ok) throw new Error('cx.feed: ' + fr.e);
      for (const p of fr.r.postcards) if (p.envelope && p.envelope.state) idOfTitle[String(p.envelope.state.title).trim()] = p.objId; }
    check('(setup) the shell\'s feed names the 25 cards by title (the ids the reactions will name)', Object.keys(idOfTitle).length === 25 && !!idOfTitle['Filler 3'] && !!idOfTitle['Filler 7'] && idOfTitle['Needle card'] === needle.id, Object.keys(idOfTitle).length);
    const asEreact = async (title, what, on) => send('ring', E, 'post', await PX.sealReaction(ring.key, { space: cxOf.ring, epoch: 2, author: E.did }, { post: idOfTitle[title], what, on: on !== false }));
    await asEreact('Filler 3', 'star'); await asEreact('Needle card', 'star'); await asEreact('Filler 7', 'star'); await asEreact('Filler 7', 'goose'); await asEreact('Tomato seedlings', 'goose');
    const pageReact = async (title, what, first) => { const o = keoCall(frame, 'cx.react', { address: addr('ring'), post: idOfTitle[title], what, on: true }); if (first) await ask(true); const x = await o; if (!x.ok) throw new Error('cx.react ' + title + ': ' + x.e); return x.r; };
    await pageReact('Filler 3', 'star', true); await pageReact('Seed swap', 'star'); await pageReact('Tomato seedlings', 'goose');
    { const fr = await keoCall(frame, 'cx.feed', { address: addr('ring'), limit: 50 });
      const cnt = (t, k) => { const p = fr.ok && fr.r.postcards.find((x) => x.objId === idOfTitle[t]); return p && p.reactions ? p.reactions[k] : null; };
      check('(setup) the shell counts the reactions as planned: stars Filler 3 = 2, Seed swap = 1, Needle card = 1, Filler 7 = 0 (its goose replaced the star); geese Tomato seedlings = 2, Filler 7 = 1',
        cnt('Filler 3', 'star') === 2 && cnt('Seed swap', 'star') === 1 && cnt('Needle card', 'star') === 1 && cnt('Filler 7', 'star') === 0 && cnt('Tomato seedlings', 'goose') === 2 && cnt('Filler 7', 'goose') === 1, ['Filler 3', 'Seed swap', 'Needle card', 'Filler 7', 'Tomato seedlings'].map((t) => [t, cnt(t, 'star'), cnt(t, 'goose')])); }
    await sleep(5500);   // the shell keeps a read of the feed in memory for five seconds: the lounge must read the host's log as it is now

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
    const buttonLabelRect = (label) => ownerRectOfText(label);   // the Sort button's own box (the label's owner)
    // the search box's own field: the editable Text whose box also holds the "search" glyph
    const searchFieldRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Text && m.allowInput && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search') && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const searchBoxRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Text && m.allowInput && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search') && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m.owner; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const closeRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (m.textString === 'close' && m.owner && (m.owner.submorphs || []).some((s) => s.textString === 'search') && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const createRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && /^(\+ ?Postcard|\+|add)$/.test(m.textString.trim()) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; if (m.renderContext && (function (n) { var cs = getComputedStyle(n); return cs.borderTopWidth === '2px' && /232, 73, 126/.test(cs.borderTopColor); })(m.renderContext().shapeNode)) return; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const doSearch = async (q) => {
      await click(page, await searchFieldRect(), 'search field');
      await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
      if (q) await page.keyboard.type(q, { delay: 15 });
      await page.keyboard.press('Enter');
    };
    // the button's own label: the order chosen. With the menu closed it is the one order word drawn; with the menu open the chosen one is drawn twice (button and row).
    const chosenOrder = async () => { const t = (await lng()).texts, all = [STELLAR, NEW, HYPHY, GOOSED], n = (l) => t.filter((x) => x === l).length; return all.find((l) => n(l) === 2) || all.find((l) => n(l) >= 1); };
    const openMenu = async () => { await click(page, await buttonLabelRect(await chosenOrder()), 'Sort button'); };
    const pickOption = async (label) => { const rr = await textRect(label, (await lng()).texts.filter((t) => t === label).length > 1 ? 1 : 0); await click(page, rr, 'menu row ' + label); };

    phase = 'E';
    check('the lounge opens on Stellar: its first card is "Filler 3" (two stars, and beyond the shell\'s first page of twenty), nav "1 / 25" with no "+" (every page was read)', !!X && /Filler 3$/.test((X.title || '').trim()) && navLabel(X).indexOf('1 / 25') >= 0, X && [X.title, navLabel(X)]);
    const sortBox = await buttonLabelRect(STELLAR), tog1 = await textRect('view_carousel'), tog2 = await textRect('view_list'), box = await searchBoxRect(), pill = await createRect();
    check('the Sort button is drawn and reads "Stellar \u2B50" (the first order of the menu), and none of the other three orders is drawn with the menu closed', !!sortBox && X.texts.indexOf(STELLAR) >= 0 && [NEW, HYPHY, GOOSED].every((l) => X.texts.indexOf(l) < 0), [sortBox, X.texts.filter((t) => /New|Hyphy|Stellar|Goosed/.test(t))]);
    check('the row runs left to right: Sort button, view toggle, search box, "+ Postcard" (or its circle): no overlap, all inside the window', !!(sortBox && tog1 && tog2 && box && pill) && sortBox.x + sortBox.w <= tog1.x && tog2.x + tog2.w <= box.x && box.x + box.w <= pill.x && sortBox.x >= frameBox.x && pill.x + pill.w <= frameBox.x + frameBox.width && Math.abs((sortBox.y + sortBox.h / 2) - (box.y + box.h / 2)) < box.h, { sortBox, tog1, tog2, box, pill, frameBox });
    note('row geometry: ' + JSON.stringify({ sortBox, tog1, tog2, box, pill }) + '; the create control reads ' + JSON.stringify((await lng()).texts.filter((t) => /^(\+ ?Postcard|\+)$/.test(t))));
    check('the menu is closed to begin with (no "Sort by" line, no "Hyphy" row)', !X.texts.some((t) => /^Sort by/.test(t) || t === HYPHY), X.texts.filter((t) => /Sort|Hyphy/.test(t)));
    await page.screenshot({ path: path.join(WORK, 'lso-1-lounge.png') });

    phase = 'F';
    await openMenu();
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(HYPHY) >= 0 ? x : null; }, 10000);
    check('a real click on the button opens the menu: "Sort by" and the four orders, Stellar first and drawn twice (the button and its row: it is the one chosen)', !!X && X.texts.some((t) => t === 'Sort by') && X.texts.filter((t) => t === STELLAR).length === 2 && [NEW, HYPHY, GOOSED].every((l) => X.texts.filter((t) => t === l).length === 1), X && X.texts.filter((t) => /Sort|New|Hyphy|Stellar|Goosed/.test(t)));
    check('the menu\'s header is the one line "Sort by": the constellation holds fewer than 500 postcards', !!X && !X.texts.some((t) => /Newest \d+ postcards only/.test(t)), X && X.texts.filter((t) => /Newest/.test(t)));
    await page.screenshot({ path: path.join(WORK, 'lso-2-menu.png') });
    await openMenu();
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(HYPHY) < 0 ? x : null; }, 10000);
    check('a second click on the button closes the menu', !!X && !X.texts.some((t) => t === 'Sort by'), X && X.texts.filter((t) => /Sort|Hyphy/.test(t)));

    phase = 'S';
    // Stellar, the order the lounge opened on, in the Scroll view: the cards with stars first (two, then the two with one: Seed swap is newer than Needle card, which is the oldest card of
    // all), then the cards with none newest first. Filler 7 held a star that its goose replaced, so it is among the cards with none.
    let rows = null;
    const titlesOf = (rs, n) => (rs || []).slice(0, n).map((y) => y.title.trim());
    const toScroll = async () => { await click(page, await textRect('view_list'), 'scroll glyph'); return until(async () => { const x = await readRows(frame); return x.length >= 8 ? x : null; }, 60000); };
    const toReel = async () => { await click(page, await textRect('view_carousel'), 'reel glyph'); await until(async () => (await lng()).reelShown, 20000); };
    rows = await toScroll();
    check('the Scroll view lists Stellar: Filler 3 (2 stars), Seed swap (1), Needle card (1: the oldest card of all, past the first page), then the cards with no star newest first (Garden notes, Shed roof, Tomato seedlings, Filler 20, Filler 19); Filler 7 (its star was replaced by a goose) is not among the starred', !!rows && JSON.stringify(titlesOf(rows, 8)) === JSON.stringify(['Filler 3', 'Seed swap', 'Needle card', 'Garden notes', 'Shed roof', 'Tomato seedlings', 'Filler 20', 'Filler 19']), titlesOf(rows, 8));
    await page.screenshot({ path: path.join(WORK, 'lso-S-stellar.png') });
    await toReel();

    phase = 'T';
    const posts1 = hostPosts().length, seq1 = await seqNow();
    await openMenu();
    await until(async () => (await lng()).texts.indexOf(GOOSED) >= 0, 10000);
    await pickOption(GOOSED);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(GOOSED) >= 0 && x.texts.indexOf(STELLAR) < 0 && /Tomato/.test(x.title || '') && navLabel(x).indexOf('1 / 25') >= 0 ? x : null; }, 40000);
    check('choosing Goosed by a real click closes the menu, the button reads Goosed, and the reel shows the card with the most geese first: "Tomato seedlings" (2 geese; "1 / 25")', !!X && !X.texts.some((t) => t === 'Sort by'), X && [X.title, navLabel(X), X.texts.filter((t) => /Sort|New|Hyphy|Stellar|Goosed/.test(t))]);
    check('choosing Goosed asked nothing of the person and sent nothing to the host', hostPosts().length === posts1 && (await seqNow()) === seq1, [hostPosts().length, posts1]);
    rows = await toScroll();
    check('the Scroll view lists Goosed: Tomato seedlings (2 geese), Filler 7 (1: its goose came after its star), then the cards with no goose newest first (Garden notes, Shed roof, Seed swap, Filler 20, Filler 19)', !!rows && JSON.stringify(titlesOf(rows, 7)) === JSON.stringify(['Tomato seedlings', 'Filler 7', 'Garden notes', 'Shed roof', 'Seed swap', 'Filler 20', 'Filler 19']), titlesOf(rows, 7));
    await page.screenshot({ path: path.join(WORK, 'lso-T-goosed.png') });
    await toReel();
    // a search typed while Goosed is on keeps the order: Tomato seedlings (2 geese) before Garden notes (none), the reverse of the feed's own order
    await doSearch('garden');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '2 of 25' && /Tomato/.test(x.title || '') ? x : null; }, 40000);
    check('"garden" with Goosed on finds two of the 25 and shows the one with geese first: "Tomato seedlings" ("2 of 25", "1 / 2")', !!X && navLabel(X).indexOf('1 / 2') >= 0, X && [countLabel(X), navLabel(X), X.title]);
    await click(page, await closeRect(), 'close glyph');
    X = await until(async () => { const x = await lng(); return countLabel(x).length === 0 && /Tomato/.test(x.title || '') && navLabel(x).indexOf('1 / 25') >= 0 ? x : null; }, 30000);
    check('closing the search keeps Goosed on: every card is back in the order of the geese ("1 / 25", Tomato seedlings first)', !!X, X && [navLabel(X), X.title, countLabel(X)]);

    phase = 'U';
    // a reaction while an order is on moves nothing: the card stays where it is, and the new order shows when the feed is read again (another order and back)
    const pillLabels = () => frame.evaluate(() => { const vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden'; }; const g = Array.from(document.querySelectorAll('[aria-label="Your reaction"]')).filter(vis)[0]; return g ? Array.from(g.querySelectorAll('button')).map((b) => b.getAttribute('aria-label')) : null; });
    const starHalf = () => rectOf(frame, () => { const vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden'; }; const g = Array.from(document.querySelectorAll('[aria-label="Your reaction"]')).filter(vis)[0]; return g ? g.querySelectorAll('button')[0] : null; });
    await openMenu();
    await until(async () => (await lng()).texts.indexOf(STELLAR) >= 0, 10000);
    await pickOption(STELLAR);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(STELLAR) >= 0 && /Filler 3$/.test((x.title || '').trim()) && navLabel(x).indexOf('1 / 25') >= 0 ? x : null; }, 40000);
    check('choosing Stellar again by a real click puts the card with the most stars first: "Filler 3" ("1 / 25")', !!X, X && [X.title, navLabel(X)]);
    for (let i = 0; i < 3; i++) {
      const before = (await lng()).title;
      await click(page, await textRect('chevron_right'), 'next');
      await until(async () => { const x = await lng(); return x.title && x.title !== before ? x : null; }, 15000);
    }
    X = await lng();
    check('three turns of the reel (a real click on the next arrow) reach "Garden notes", the first card with no star ("4 / 25")', /Garden notes/.test(X.title || '') && navLabel(X).indexOf('4 / 25') >= 0, [X.title, navLabel(X)]);
    check('its pill says nobody starred it yet ("Star" and "Goose" with no count)', JSON.stringify(await pillLabels()) === JSON.stringify(['Star', 'Goose']), await pillLabels());
    const seq2 = await seqNow();
    await click(page, await starHalf(), 'star half');
    const asked = await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 4000 }).then(() => true, () => false);
    if (asked) { note('the shell put its question to the first press from the lounge although the setup had granted the constellation'); await page.click('#keo-confirm button[data-ans="yes"]'); }
    const starred = await until(async () => { const l = await pillLabels(); return l && l[0] === 'Take back your star, 1' ? l : null; }, 30000);
    check('a real click on the star of "Garden notes" sends one event and its star half now reads "Take back your star, 1" (the half you chose, with its count)', !!starred && (await seqNow()) === seq2 + 1, [await pillLabels(), await seqNow(), seq2]);
    await sleep(2000);
    X = await lng();
    check('the card did not move: still "Garden notes", "4 / 25" (the order is made when the feed is read, not when somebody reacts)', /Garden notes/.test(X.title || '') && navLabel(X).indexOf('4 / 25') >= 0, [X.title, navLabel(X)]);
    await openMenu(); await until(async () => (await lng()).texts.some((t) => t === 'Sort by'), 10000); await pickOption(HYPHY);
    await until(async () => { const x = await lng(); return x.texts.indexOf(HYPHY) >= 0 && /Needle/.test(x.title || '') ? x : null; }, 40000);
    await openMenu(); await until(async () => (await lng()).texts.some((t) => t === 'Sort by'), 10000); await pickOption(STELLAR);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(STELLAR) >= 0 && /Filler 3$/.test((x.title || '').trim()) && navLabel(x).indexOf('1 / 25') >= 0 ? x : null; }, 40000);
    await click(page, await textRect('chevron_right'), 'next');
    X = await until(async () => { const x = await lng(); return /Garden notes/.test(x.title || '') && navLabel(x).indexOf('2 / 25') >= 0 ? x : null; }, 15000);
    check('read again (Hyphy and back to Stellar) the card has moved up: "Garden notes" is second, "2 / 25", ahead of Seed swap and Needle card (one star each, but it is newer)', !!X, X && [X.title, navLabel(X)]);

    phase = 'G';
    const posts0 = hostPosts().length, seq0 = await seqNow();
    await openMenu();
    await until(async () => (await lng()).texts.indexOf(HYPHY) >= 0, 10000);
    await pickOption(HYPHY);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(HYPHY) >= 0 && x.texts.indexOf(NEW) < 0 && /Needle/.test(x.title || '') && navLabel(x).indexOf('1 / 25') >= 0 ? x : null; }, 40000);
    check('choosing Hyphy by a real click closes the menu, the button reads Hyphy, and the reel shows the postcard with the most comments first: the OLDEST one, "Needle card" ("1 / 25", no "+": every page was read)', !!X && !X.texts.some((t) => t === 'Sort by'), X && [X.title, navLabel(X), X.texts.filter((t) => /Hyphy|New|Sort/.test(t))]);
    check('choosing an order asked nothing of the person and sent nothing to the host', hostPosts().length === posts0 && (await seqNow()) === seq0, [hostPosts().length, posts0]);
    await page.screenshot({ path: path.join(WORK, 'lso-3-hyphy.png') });
    // a turn goes down the ranking (a real click on the next arrow)
    const order = [];
    order.push(X.title);
    for (let i = 0; i < 4; i++) {
      await click(page, await textRect('chevron_right'), 'next');
      const before = order[order.length - 1];
      const y = await until(async () => { const x = await lng(); return x.title && x.title !== before ? x : null; }, 15000);
      order.push(y && y.title);
    }
    check('turning with the next arrow goes down the ranking: Needle card (5), Shed roof (3), Seed swap (2), Tomato seedlings (2), Garden notes (0, the newest of the uncommented)', JSON.stringify(order.map((t) => String(t).trim())) === JSON.stringify(['Needle card', 'Shed roof', 'Seed swap', 'Tomato seedlings', 'Garden notes']), order);

    // the menu opened WITH Hyphy chosen, in a constellation of fewer than 500 postcards, is still just "Sort by" (the bound line belongs only to an order made from a cut list)
    await click(page, await buttonLabelRect(HYPHY), 'Sort button (Hyphy chosen)');
    X = await until(async () => { const x = await lng(); return x.texts.some((t) => t === 'Sort by') ? x : null; }, 10000);
    check('with Hyphy chosen, in a constellation of fewer than 500 postcards, the menu\'s header is still only "Sort by" and the menu offers all four orders', !!X && !X.texts.some((t) => /Newest \d+ postcards only/.test(t)) && [STELLAR, NEW, GOOSED].every((l) => X.texts.indexOf(l) >= 0), X && X.texts.filter((t) => /Sort|Newest|New|Hyphy|Stellar|Goosed/.test(t)));
    await click(page, await buttonLabelRect(HYPHY), 'Sort button (close)');
    X = await until(async () => { const x = await lng(); return !x.texts.some((t) => t === 'Sort by') ? x : null; }, 10000);
    check('a second click on the button closes that menu too, Hyphy still chosen', !!X && X.texts.indexOf(HYPHY) >= 0, X && X.texts.filter((t) => /Sort|Hyphy|New/.test(t)));

    phase = 'H';
    await click(page, await textRect('view_list'), 'scroll glyph');
    rows = await until(async () => { const x = await readRows(frame); return x.length >= 8 && x.slice(0, 5).every((y) => y.chip !== null) ? x : null; }, 60000);
    check('the Scroll view lists the same order, the chips showing why: 5, 3, 2, 2, then the uncommented cards newest first (Garden notes, Filler 20, Filler 19)', !!rows && JSON.stringify(rows.slice(0, 7).map((y) => [y.title.trim(), y.chip])) === JSON.stringify([['Needle card', '5'], ['Shed roof', '3'], ['Seed swap', '2'], ['Tomato seedlings', '2'], ['Garden notes', ''], ['Filler 20', ''], ['Filler 19', '']]), rows && rows.slice(0, 7).map((y) => [y.title, y.chip]));
    await page.screenshot({ path: path.join(WORK, 'lso-4-scroll-hyphy.png') });
    await click(page, await textRect('view_carousel'), 'reel glyph');
    await until(async () => (await lng()).reelShown, 20000);

    phase = 'I';
    // a search typed while Hyphy is on keeps the order: Tomato (2 comments) before Garden notes (none), the reverse of the feed's own order
    await doSearch('garden');
    X = await until(async () => { const x = await lng(); return countLabel(x)[0] === '2 of 25' && /Tomato/.test(x.title || '') ? x : null; }, 40000);
    check('"garden" with Hyphy on finds two of the 25 and shows the commented one first: "Tomato seedlings" ("2 of 25", "1 / 2")', !!X && navLabel(X).indexOf('1 / 2') >= 0, X && [countLabel(X), navLabel(X), X.title]);
    // choosing New with the search on keeps the search and puts the feed's order back
    await openMenu();
    await until(async () => (await lng()).texts.indexOf(NEW) >= 0 && (await lng()).texts.some((t) => t === 'Sort by'), 10000);
    await pickOption(NEW);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(NEW) >= 0 && /Garden notes/.test(x.title || '') && countLabel(x)[0] === '2 of 25' ? x : null; }, 40000);
    check('choosing New with the search still on keeps the search ("2 of 25") and puts the feed\'s order back: "Garden notes" (the newest) first', !!X && navLabel(X).indexOf('1 / 2') >= 0, X && [countLabel(X), navLabel(X), X.title]);
    await click(page, await closeRect(), 'close glyph');
    X = await until(async () => { const x = await lng(); return countLabel(x).length === 0 && navLabel(x).indexOf('1 / 20+') >= 0 ? x : null; }, 30000);
    check('with New and the search closed the reel is the feed as it comes ("1 / 20+", the newest card first)', !!X && /Garden notes/.test(X.title || ''), X && [navLabel(X), X.title]);

    phase = 'J';
    // a post made while Hyphy is on puts the order back to New and the new card first
    await openMenu(); await until(async () => (await lng()).texts.indexOf(HYPHY) >= 0, 10000); await pickOption(HYPHY);
    await until(async () => { const x = await lng(); return /Needle/.test(x.title || '') && x.texts.indexOf(HYPHY) >= 0 ? x : null; }, 40000);
    await sleep(11000);
    await click(page, await createRect(), '+ Postcard');
    const edOk = await until(async () => frame.evaluate(() => !!document.querySelector('.ProseMirror')), 30000);
    check('"+ Postcard" opens the editor while Hyphy is on', !!edOk, edOk);
    const seqD = await seqNow();
    await frame.locator('.ProseMirror').first().click();
    await page.keyboard.type('A fresh card with other words', { delay: 15 });
    const fo = await (await frame.frameElement()).boundingBox();
    const pb = await frame.evaluate(() => { const b = Array.from(document.querySelectorAll('.pce-floating-actions button')).find((x) => /Post/.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; });
    await click(page, pb && { x: pb.x + fo.x, y: pb.y + fo.y, w: pb.w, h: pb.h }, 'Post');
    await ask(true);
    X = await until(async () => { const x = await lng(); return /A fresh card with other words/.test(x.cardText || '') ? x : null; }, 40000);
    check('after the post the button reads New again and the new card (no comments) is first', !!X && X.texts.indexOf(NEW) >= 0 && X.texts.indexOf(HYPHY) < 0 && navLabel(X).indexOf('1 / 20+') >= 0, X && [X.texts.filter((t) => /New|Hyphy/.test(t)), navLabel(X)]);
    check('the host took exactly one new entry', (await seqNow()) === seqD + 1, [await seqNow(), seqD]);
    await page.screenshot({ path: path.join(WORK, 'lso-5-after-post.png') });

    phase = 'L';
    // --- narrower windows: what the row does when there is less room (the browser window is made narrower; the lounge lays itself out again)
    // Below the width where the search box and the "+" fit together the search folds to its round icon; the Sort button, the toggle and the "+ Postcard" pill stay.
    // the search box itself, whether folded or not: the morph that holds both the magnifier glyph and the editable field (the menu bar has a "search" word of its own, which must not be taken)
    const iconBoxRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; const kids = m.submorphs || []; if (kids.some((s) => s.textString === 'search') && kids.some((s) => s instanceof lively.morphic.Text && s.allowInput) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; kids.forEach(walk); })($world); return hit; });
    // the panel's heading: "Members" while the people are being read, "Members \u2014 N" once they are known (the old panel's heading was the bare word)
    const membersRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && /^Members( \u2014 \d+)?$/.test(m.textString.trim()) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    // what the search box looks like from inside: its tooltip, fill, glyph colour, glyph centre against the box's, and the field's text
    const boxInfo = () => frame.evaluate(() => { let r = null; (function walk(m) { if (r) return; const kids = m.submorphs || []; const g = kids.find((k) => k.textString === 'search'); const f = kids.find((k) => k instanceof lively.morphic.Text && k.allowInput); if (g && f) r = { tip: m.toolTip, fill: String(m.getFill && m.getFill()), glyph: (function () { const n = g.renderContext().shapeNode, all = [n].concat(Array.prototype.slice.call(n.querySelectorAll('*'))); return all.map((e) => getComputedStyle(e).color).join(' | '); })(), gcx: g.getPosition().x + g.getExtent().x / 2, bw: m.getExtent().x, field: f.textString }; kids.forEach(walk); })($world); return r; });
    const countDrawn = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && /^\d+ of \d+\+?$/.test(m.textString.trim()) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const widths = [1500, 1350, 1250, 1150, 1050];
    const rowAt = {};
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 900 });
      await sleep(2500);
      const fb2 = await (await frame.frameElement()).boundingBox();
      const t = (await lng()).texts;
      const sb = await buttonLabelRect(t.indexOf(NEW) >= 0 ? NEW : HYPHY), a1 = await textRect('view_carousel'), a2 = await textRect('view_list'), bx = await iconBoxRect(), cr = await createRect(), mem = await membersRect();
      rowAt[w] = { frame: fb2 && { x: fb2.x, w: fb2.width }, sb, a1, a2, bx, cr, mem, field: await searchFieldRect(), crText: t.filter((s) => /^(\+ ?Postcard|\+)$/.test(s)) };
      note('width ' + w + ': ' + JSON.stringify(rowAt[w]));
      await page.screenshot({ path: path.join(WORK, 'lso-L-' + w + '.png') });
    }
    const folded = (w) => rowAt[w].bx && rowAt[w].bx.w < 100;
    const rowOk = (r) => !!(r.sb && r.a1 && r.a2 && r.bx) && r.sb.x + r.sb.w <= r.a1.x && r.a2.x + r.a2.w <= r.bx.x && r.sb.x >= r.frame.x && r.bx.x + r.bx.w <= r.frame.x + r.frame.w
      && (r.bx.w < 100 ? Math.abs(r.bx.w - 45) <= 2 && !r.field : r.bx.w >= 255)
      && (!r.cr || (r.bx.x + r.bx.w <= r.cr.x && r.cr.x + r.cr.w <= r.frame.x + r.frame.w))
      && (!r.mem || (r.bx.x + r.bx.w <= r.mem.x && (!r.cr || r.cr.x + r.cr.w <= r.mem.x)));
    check('at every width tried (1500, 1350, 1250, 1150, 1050) the row runs Sort button, toggle, search (box or icon), "+" control left to right, inside the window, nothing runs under the Members panel, an unfolded box is never narrower than its floor and a folded one is the round icon (about 45 wide, no field drawn)', widths.every((w) => rowOk(rowAt[w])), widths.filter((w) => !rowOk(rowAt[w])).map((w) => [w, rowAt[w]]));
    check('the Members panel was found at every width (so the "nothing under Members" part of the check above is not skipped)', widths.every((w) => !!rowAt[w].mem), widths.map((w) => [w, rowAt[w].mem]));
    check('at 1500 the full "+ Postcard" pill is drawn right of the search box', rowAt[1500].crText.join('|') === '+ Postcard' && !!rowAt[1500].cr && !folded(1500), rowAt[1500]);
    check('at 1350 and 1250 the pill gives way to the round "+", still drawn right of the (unfolded) search box', [1350, 1250].every((w) => rowAt[w].crText.join('|') === '+' && !!rowAt[w].cr && !folded(w)), [1350, 1250].map((w) => rowAt[w]));
    check('at 1150 and 1050 the search is folded to its round icon and the full "+ Postcard" pill is drawn right of it (there is room for the words at both widths): the person can post at every width', [1150, 1050].every((w) => folded(w) && !!rowAt[w].cr && rowAt[w].crText.join('|') === '+ Postcard'), [1150, 1050].map((w) => rowAt[w]));
    note('the create control at 1150 reads ' + JSON.stringify(rowAt[1150].crText) + ' and at 1050 ' + JSON.stringify(rowAt[1050].crText));

    // below 1050 the row keeps its order but the pill no longer fits beside the icon: the round "+" takes its place, and in the end nothing (measured: "+" at 950, 900 and 850, none at 800)
    const lowAt = {};
    for (const w of [950, 850, 800]) {
      await page.setViewportSize({ width: w, height: 900 }); await sleep(2500);
      lowAt[w] = { bx: await iconBoxRect(), cr: await createRect(), mem: await membersRect(), crText: (await lng()).texts.filter((t) => /^(\+ ?Postcard|\+)$/.test(t)) };
      note('width ' + w + ': ' + JSON.stringify(lowAt[w]));
    }
    check('at 950 and 850 the folded icon is still there and the pill has given way to the round "+", right of the icon and left of Members', [950, 850].every((w) => lowAt[w].bx && lowAt[w].bx.w < 100 && lowAt[w].crText.join('|') === '+' && lowAt[w].cr && lowAt[w].bx.x + lowAt[w].bx.w <= lowAt[w].cr.x && lowAt[w].cr.x + lowAt[w].cr.w <= lowAt[w].mem.x), [950, 850].map((w) => lowAt[w]));
    check('at 800 no create control is drawn (recorded as observed, NOT a wanted state: below about 850 pixels the lounge has no way to post; this check must change when that is fixed)', !lowAt[800].cr && lowAt[800].crText.length === 0, lowAt[800]);
    // --- the folded icon by real clicks, at 1150
    await page.setViewportSize({ width: 1150, height: 900 });
    await sleep(2500);
    const iconAt = async () => iconBoxRect();
    let ic = await iconAt();
    const tip0b = await boxInfo();
    const tip0 = await frame.evaluate(() => { let r = null; (function walk(m) { if (r) return; const kids = m.submorphs || []; if (kids.some((s) => s.textString === 'search') && kids.some((s) => s instanceof lively.morphic.Text && s.allowInput)) r = { tip: m.toolTip, fill: String(m.getFill && m.getFill()) }; kids.forEach(walk); })($world); return r; });
    check('(1150) the folded icon is white (no pink fill) with the tooltip "Search" while no search is on', !!ic && !!tip0 && tip0.tip === 'Search' && !/232, ?73, ?126/.test(tip0.fill), [ic, tip0]);
    check('(1150) the magnifier glyph is centred in the round icon (within 3 px)', !!tip0b && Math.abs(tip0b.gcx - tip0b.bw / 2) <= 3, tip0b);
    await click(page, ic, 'folded search icon');
    let op = await until(async () => { const f = await searchFieldRect(); return f ? { f, bx: await iconBoxRect(), cr: await createRect() } : null; }, 10000);
    check('a real click on the folded icon opens the box in place: the field is drawn, the box is wider than the icon, still inside the window and clear of Members, and the "+" control steps out of the way', !!op && op.bx.w > 150 && op.bx.x + op.bx.w <= (rowAt[1150].mem ? rowAt[1150].mem.x : 1e9) && op.bx.x + op.bx.w <= rowAt[1150].frame.x + rowAt[1150].frame.w && !op.cr, op);
    await page.screenshot({ path: path.join(WORK, 'lso-L-1150-open.png') });
    await page.keyboard.type('shed', { delay: 15 }); await page.keyboard.press('Enter');
    X = await until(async () => { const x = await lng(); return countLabel(x).length ? x : null; }, 40000);
    check('typing into the opened box takes the focus at once (the click needed no second one) and Enter searches: "2 of 26"', !!X && countLabel(X).indexOf('2 of 26') >= 0, X && countLabel(X));
    await page.keyboard.press('Escape');
    op = await until(async () => { const f = await searchFieldRect(); const b = await iconBoxRect(); return !f && b && b.w < 100 ? b : null; }, 10000);
    X = await lng();
    check('Esc folds the box back to the icon, the search stays on (the card shown is one that holds "shed") and the "+" control is back', !!op && /shed/i.test((X.cardText || '') + (X.title || '')) && !!(await createRect()), op);
    const filled = await rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; const kids = m.submorphs || []; if (kids.some((s) => s.textString === 'search') && kids.some((s) => s instanceof lively.morphic.Text && s.allowInput)) hit = m; kids.forEach(walk); })($world); return hit; });
    const tip = await frame.evaluate(() => { let r = null; (function walk(m) { if (r) return; const kids = m.submorphs || []; if (kids.some((s) => s.textString === 'search') && kids.some((s) => s instanceof lively.morphic.Text && s.allowInput)) r = { tip: m.toolTip, fill: String(m.getFill && m.getFill()) }; kids.forEach(walk); })($world); return r; });
    check('folded with a search on, the icon is filled pink and its tooltip names the words and the count ("Search: shed (2 of 26)")', !!tip && /232, ?73, ?126/.test(tip.fill) && tip.tip === 'Search: shed (2 of 26)', tip);
    const fi = await boxInfo();
    check('folded with a search on, the magnifier glyph is white on the pink fill and no "N of M" is drawn (the count is in the tooltip)', !!fi && /rgb\(255, ?255, ?255\)/.test(fi.glyph) && !/rgb\(232, ?73, ?126\)/.test(fi.glyph) && !(await countDrawn()), [fi, await countDrawn()]);
    await page.screenshot({ path: path.join(WORK, 'lso-L-1150-filled.png') });
    // open again, type something and click away: what was typed and not searched goes, the search that is on stays
    await click(page, filled, 'folded search icon again');
    await until(async () => await searchFieldRect(), 10000);
    await page.keyboard.press('Control+A'); await page.keyboard.type('zzz', { delay: 15 });
    await click(page, await textRect('chevron_right') || await textRect('view_list'), 'away from the box');
    await until(async () => !(await searchFieldRect()), 10000);
    const tip2 = await frame.evaluate(() => { let r = null; (function walk(m) { if (r) return; const kids = m.submorphs || []; if (kids.some((s) => s.textString === 'search') && kids.some((s) => s instanceof lively.morphic.Text && s.allowInput)) r = m.toolTip; kids.forEach(walk); })($world); return r; });
    check('a click away from an opened box folds it and drops what was typed but not searched (the tooltip still names "shed", the search is unchanged)', tip2 === 'Search: shed (2 of 26)', tip2);
    // open, then the close glyph ends the search
    await click(page, await iconAt(), 'folded search icon third time');
    await until(async () => await searchFieldRect(), 10000);
    const reopened = await boxInfo();
    check('opened again after the click away, the field holds the words that are on ("shed"), not the "zzz" that was typed and not searched', !!reopened && reopened.field === 'shed', reopened);
    const clRect = await until(async () => await closeRect(), 10000);
    check('the opened box shows the "N of M" and its close glyph', !!clRect, clRect);
    await click(page, clRect, 'close glyph');
    X = await until(async () => { const x = await lng(); return !countLabel(x).length && navLabel(x).some((t) => /^\d+ \/ 2\d\+?$/.test(t)) ? x : null; }, 40000);
    X = X || await lng();
    check('the close glyph ends the search: every card is back, no "N of M"', !!X && navLabel(X).some((t) => /^\d+ \/ 2\d\+?$/.test(t)), X && navLabel(X));
    await page.keyboard.press('Escape');
    await until(async () => !(await searchFieldRect()), 10000);
    // at 1050 the opened box is cut short by the Members panel (its own width would run under it)
    await page.setViewportSize({ width: 1050, height: 900 });
    await sleep(2500);
    await click(page, await iconAt(), 'folded search icon at 1050');
    const op1050 = await until(async () => { const f = await searchFieldRect(); return f ? { bx: await iconBoxRect(), mem: await membersRect() } : null; }, 10000);
    check('(1050) the opened box ends before the Members panel and is as wide as the room allows (wider than the icon)', !!op1050 && !!op1050.mem && op1050.bx.w > 150 && op1050.bx.x + op1050.bx.w <= op1050.mem.x, op1050);
    await page.keyboard.press('Escape');
    await until(async () => !(await searchFieldRect()), 10000);
    // opened, then the window widened and made narrow again: the box must come back folded, not still open
    await page.setViewportSize({ width: 1150, height: 900 });
    await sleep(2500);
    await click(page, await iconAt(), 'folded search icon before widening');
    await until(async () => await searchFieldRect(), 10000);
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(2500);
    await page.setViewportSize({ width: 1150, height: 900 });
    await sleep(2500);
    const again = await iconBoxRect();
    check('a box left open while the window was widened (so it unfolded) is folded again when the window narrows: it does not come back open', !!again && again.w < 100 && !(await searchFieldRect()), again);
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(2500);
    const wide = await iconBoxRect();
    check('widening the window back to 1500 unfolds the box (wide again, field drawn, the pill is back)', !!wide && wide.w >= 255 && !!(await searchFieldRect()) && (await lng()).texts.indexOf('+ Postcard') >= 0, wide);

    phase = 'M';
    // --- more than 500 postcards: the order is made from the newest 500
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'homestar' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    const big = await makeSpace('big');
    check('(setup) a second private constellation is made, E holds its key', !!big.key);
    const asEbig = async (c) => send('big', E, 'post', await PX.sealPost(big.key, { space: cxOf.big, epoch: 2, author: E.did }, c));
    const t0 = Date.now();
    await asEbig(card('the very oldest', { title: 'Oldest of all' }));
    for (let i = 1; i <= 519; i++) await asEbig(card('number ' + i, { title: 'Card ' + i }));   // 520 top-level cards in all; the newest is "Card 519"
    note('520 cards sent in ' + Math.round((Date.now() - t0) / 1000) + ' s');
    // A comment names its parent by the id the shell gives a post (not the id Node computes), so the parents' ids are read from the shell's own feed, newest first: every page is
    // walked, the last row is the oldest card and the row titled "Card 300" is one inside the newest 500.
    let cursor = null, c300id = null, c400id = null, oldestId = null, seen = 0;
    for (let g = 0; g < 30; g++) {
      const pg = await keoCall(frame, 'cx.feed', Object.assign({ address: addr('big'), limit: 50 }, cursor ? { cursor } : {}));
      if (!pg.ok) throw new Error('cx.feed: ' + pg.e);
      for (const p of pg.r.postcards) { seen++; oldestId = p.objId; if (p.envelope && p.envelope.state && p.envelope.state.title === 'Card 300') c300id = p.objId; if (p.envelope && p.envelope.state && p.envelope.state.title === 'Card 400') c400id = p.objId; }
      cursor = pg.r.cursor; if (!cursor) break;
    }
    check('(setup) the shell\'s feed gives all 520 cards, the oldest last, and Card 300 and Card 400 among them', seen === 520 && !!c300id && !!c400id && !!oldestId, [seen, c300id, c400id, oldestId]);
    // one comment on the very oldest (outside the newest 500) and one on Card 300 (inside it)
    await asEbig(card('a comment on the oldest', { replyTo: { id: oldestId } }));
    await asEbig(card('a comment on card 300', { replyTo: { id: c300id } }));
    // and a star on the very oldest (outside the newest 500) and one on Card 400 (inside it): Stellar must put Card 400 first, and Hyphy Card 300
    const bigReact = async (post, what) => send('big', E, 'post', await PX.sealReaction(big.key, { space: cxOf.big, epoch: 2, author: E.did }, { post, what, on: true }));
    await bigReact(oldestId, 'star'); await bigReact(c400id, 'star');
    await sleep(6500);   // the shell keeps a read of the feed in memory for five seconds: the one made above must not answer for the lounge
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const openBig = await until(() => rowBtnRect(frame, 'lounge', addr('big')), 40000);
    check('the Constellations window has an Open button on the big constellation\'s row', !!openBig, openBig);
    await click(page, openBig, 'Open big');
    frame = await waitForWorld(page, 'lounge');
    X = await until(async () => { const x = await lng(); return x.cardText && navLabel(x).length ? x : null; }, 60000);
    check('the big constellation opens on Stellar and its first card is "Card 400" (a star inside the newest 500), NOT "Oldest of all" (its star is outside them): "1 / 500", no "+"', !!X && /Card 400/.test(X.title || '') && X.texts.indexOf(STELLAR) >= 0 && navLabel(X).indexOf('1 / 500') >= 0, X && [X.title, navLabel(X)]);
    await openMenu();
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(HYPHY) >= 0 ? x : null; }, 10000);
    check('the menu already says what the order was made from, since the lounge opened on a ranked order: "Newest 500 postcards only"', !!X && X.texts.indexOf('Newest 500 postcards only') >= 0, X && X.texts.filter((t) => /Newest|Sort/.test(t)));
    await pickOption(HYPHY);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(HYPHY) >= 0 && /Card 300/.test(x.title || '') && navLabel(x).length ? x : null; }, 120000);
    check('with Hyphy on, the first card is "Card 300" (a comment inside the newest 500), NOT "Oldest of all" (its comment is outside them), and the count is "1 / 500"', !!X && navLabel(X).indexOf('1 / 500') >= 0, X && [X.title, navLabel(X)]);
    await openMenu();
    X = await until(async () => { const x = await lng(); return x.texts.some((t) => t === 'Sort by') ? x : null; }, 10000);
    check('the menu now says what the order was made from: "Newest 500 postcards only"', !!X && X.texts.indexOf('Newest 500 postcards only') >= 0, X && X.texts.filter((t) => /Newest|Sort/.test(t)));
    await page.screenshot({ path: path.join(WORK, 'lso-6-capped-menu.png') });
    await pickOption(NEW);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf(NEW) >= 0 && /Card 519/.test(x.title || '') && navLabel(x).some((t) => /\+$/.test(t)) ? x : null; }, 60000);
    await openMenu();
    X = await until(async () => { const x = await lng(); return x.texts.some((t) => t === 'Sort by') ? x : null; }, 10000);
    check('back on New the feed is paged as before ("+" in the count) and the menu has only its one line again', !!X && !X.texts.some((t) => /Newest \d+ postcards only/.test(t)) && navLabel(X).some((t) => /\+$/.test(t)), X && [X.texts.filter((t) => /Newest|Sort/.test(t)), navLabel(X)]);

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
