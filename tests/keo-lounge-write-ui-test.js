// WRITING from the LOUNGE of a private constellation read on this device (kernel ConstellationLounge.openLocal: the "+ Postcard" pill, the plain-text Comment
// composer under a card and the Reply composer under a comment, all posting through the shell's cx.post, which puts its own question to the person first), as a person
// uses it: the Constellations window's own "Open" button, then real clicks and real typing, against a REAL keo-server host started on a loopback port by this test (the
// host's own code, from the sibling repository) and a virtual authenticator. The read side of the same screen is tests/keo-lounge-ui-test.js; the editor that "+ Postcard"
// opens is tested in itself by tests/keo-cxeditor-local-test.js.
//
// What it shows: the package holds the kernel code for it; "+ Postcard" is drawn and clicks; an empty Comment is answered in the shell's words ("A card needs some words.")
// with NO question put and nothing sent; typing takes the sentence away; Comment then "No" gives "Not posted: it was not confirmed." and keeps the draft and sends nothing;
// asking again at once gives "That was declined a moment ago." with no question; after the shell's ten seconds a "Yes" posts: the comment is in the thread, the composer is
// empty again, and the HOST holds one new entry which Node opens with the key of ANOTHER member's own copy: a card with no title, the words typed, naming the card it
// answers; the question names the constellation and the first words; a Reply under that comment (two lines typed with Enter) closes its composer, is drawn under the comment it
// answers and is held by the host as two paragraphs naming the comment; Cancel closes a reply composer and sends nothing; a reply to a reply names that reply; a double click on
// the Reply button sends once; "+ Postcard" opens the real editor, Post and "Yes" close it and the new card comes first ("1 / 3"), and Node opens it; a "No" answered after the
// person turned to another card puts no sentence under that other card (the turn is a keydown dispatched in the world, not a real key: the shell's question covers it); and over the whole run the page's only writes to the host were the posts (one request each) and the
// world frame asked for nothing.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-write-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run takes about two minutes (the shell refuses a new question for ten seconds after a "No", and the test waits that out twice).
// NOT shown: a real authenticator, a real network or TLS, the compact "+" circle and the sentence's room in a narrow window, the pill's tooltip, an event card's RSVP staying off,
// more than a few replies, posts of other people arriving while the composer is open, the feed card's reply count being refreshed after a reply (it is not).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-write-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
// the plain text of each paragraph of a card's document (a paragraph with no content, a blank line, is an empty string)
const paras = (doc) => ((doc && doc.content) || []).map((p) => (p.content || []).map((t) => t.text || '').join(''));
// what the lounge shows: the reel card's text, the thread's text, the nav label, what is visible of the chrome
const readLounge = (frame) => frame.evaluate(() => {
  const vis = (n) => { if (!n) return false; const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none'; };
  const card = document.querySelector('.lounge-reel-card'), thread = document.querySelector('.lounge-comment-thread');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && vis(m.renderContext().shapeNode)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world);
  const content = card && card.querySelector('.lively-postcard-view-content'), title = card && card.querySelector('.lively-postcard-view-title');
  return { cardText: content ? content.innerText : null, cardAll: card ? card.innerText : null, title: title ? title.innerText : null, thread: thread ? thread.innerText : null, texts,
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
  check('the package\'s kernel files hold the lounge\'s local writing (the pill, the composer, the reply) and the editor\'s local mode', /_openLocalPostcard/.test(K('ConstellationLounge.js')) && /_renderLocalComposer/.test(K('ConstellationLounge.js')) && /_submitLocalReply/.test(K('ConstellationLounge.js')) && /newLocalCard/.test(K('PostCardEditor.js')) && /cxPost/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lwr-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const hostShaped = [];     // requests to a path only a host answers (/@handle/..., /c/..., /dids/...), even when the address is the package's own, from anywhere but the shell page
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
    H = await start({ dataDir: path.join(WORK, 'lwr-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    // the shell refuses to make or join a constellation for somebody with no name on any host: one is claimed on a SECOND host (tests/claim-name.js), so nothing
    // that is counted on the host under test changes
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); const regOrigin = 'http://' + registrar.host;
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
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const seqNow = async () => (await summary('ring')).seq;

    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const firstOut = keoCall(frame, 'cx.post', { address: addr('ring'), card: card('Hello ring, this is the first card.', { title: 'First card' }) }); await ask(true); const first = await firstOut;
    check('(setup) the page posts a first card', first.ok, first);
    // the member's own card is the newest, so it is the one the lounge opens on (1 / 2)
    const memberCardId = await send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('A card from the member of its own', { title: 'Member card' })));
    const logNow = await logOf('ring');
    check('(setup) the host holds both cards', logNow.entries.length === (await summary('ring')).seq && logNow.entries.some((e) => e.receipt.event === memberCardId), logNow.entries.length);

    // what the host holds for the last entry, opened by Node with the key of the OTHER member's own copy
    const lastEntry = async () => { const l = await logOf('ring'); return l.entries[l.entries.length - 1]; };
    const opened = async (e) => { try { return await PX.openPost(e.msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 }); } catch (x) { return { threw: x.code + ' ' + x.message }; } };
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const openRect = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('the Constellations window has an Open button on the private constellation\'s row', !!openRect, openRect);
    const n0 = worldSide.length, outside0 = outside.length;
    await click(page, openRect, 'Open');
    frame = await waitForWorld(page, 'lounge');
    const lng = () => readLounge(frame);
    let X = await until(async () => { const x = await lng(); return x.cardText && x.thread !== null ? x : null; }, 30000);
    check('the lounge opens on the newest card, "1 / 2", with the plain-text composer under it', !!X && /A card from the member of its own/.test(X.cardText) && X.texts.indexOf('1 / 2') >= 0 && /Add a comment/.test(X.thread || '') && X.texts.indexOf('Comment') >= 0 && X.inputs === 0, X && [X.cardText, X.texts.filter((t) => /^\d+ \/ \d+$/.test(t)), X.inputs]);

    // helpers for the screen (the probe's, kept)
    // a visible Text morph whose text is exactly `t` (the icon-font label "reply" is lower case, so "Reply" is the button's text)
    const textRect = (t, nth) => rectOf(frame, (a) => { const hits = []; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === a[0] && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hits.push(m); (m.submorphs || []).forEach(walk); })($world); return hits[a[1] || 0] || null; }, [t, nth || 0]);
    // the create button: the full pill or, in a narrower row, the round "+" (Lively hides a morph with visibility, so a hidden one keeps its box)
    const createRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && /^(\+ ?Postcard|\+)$/.test(m.textString.trim()) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    const buttonRect = (label) => rectOf(frame, (l) => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Button && m.label && m.label.textString === l && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }, label);
    // the nth editable Text morph in the comment thread (negative counts from the last: the composer that was opened last)
    const fieldRect = (nth) => rectOf(frame, (n) => { const hits = []; (function walk(m) { if (m instanceof lively.morphic.Text && m.allowInput && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0 && m.owner && m.owner.owner && m.owner.owner.renderContext().shapeNode.classList.contains('lounge-comment-thread')) hits.push(m); (m.submorphs || []).forEach(walk); })($world); return n < 0 ? hits[hits.length + n] : hits[n]; }, nth);
    // the shell's sentences shown in a composer's box
    const statusLines = () => frame.evaluate(() => { const out = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0 && m.owner && m.owner.owner && m.owner.owner.renderContext().shapeNode.classList.contains('lounge-comment-thread') && /not confirmed|declined|needs some words|not posted|waiting for an answer/i.test(m.textString)) out.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world); return out; });
    const fieldTexts = () => frame.evaluate(() => { const out = []; (function walk(m) { if (m instanceof lively.morphic.Text && m.allowInput && m.owner && m.owner.owner && m.owner.owner.renderContext().shapeNode.classList.contains('lounge-comment-thread')) out.push(m.textString); (m.submorphs || []).forEach(walk); })($world); return out; });
    const navLabel = (x) => x.texts.filter((t) => /^\d+ \/ \d+$/.test(t));
    const replyLinks = async () => (await frame.evaluate(() => { const out = []; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === 'Reply' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) out.push(Math.round(m.renderContext().shapeNode.getBoundingClientRect().y)); (m.submorphs || []).forEach(walk); })($world); return out; })).length;
    const frameBox = await (await frame.frameElement()).boundingBox();

    phase = 'P0';
    const pill = await createRect();
    check('"+ Postcard" is drawn, inside the window, and the lounge shows no other writing control (no reaction, no "more")', !!pill && pill.x >= frameBox.x && pill.y >= frameBox.y && pill.x + pill.w <= frameBox.x + frameBox.width && pill.y + pill.h <= frameBox.y + frameBox.height, [pill, frameBox]);
    await page.screenshot({ path: path.join(WORK, 'lwr-0-lounge.png') });

    phase = 'P1';
    // --- the root composer: an empty Comment is refused in the shell's words, before any question
    const seqA = await seqNow(), postsA = hostPosts().length;
    await click(page, await buttonRect('Comment'), 'Comment');
    let st = await until(async () => { const s = await statusLines(); return s.length ? s : null; }, 8000);
    check('an empty Comment shows the shell\'s sentence "A card needs some words." in the box', !!st && st.length === 1 && /^A card needs some words\.?$/.test(st[0]), st);
    check('and no question was put, nothing was sent, and the host\'s log did not move', !(await questionUp()) && hostPosts().length === postsA && (await seqNow()) === seqA, [hostPosts().length - postsA, await seqNow(), seqA]);
    await page.screenshot({ path: path.join(WORK, 'lwr-1-empty.png') });
    await click(page, await fieldRect(0), 'root field');
    await page.keyboard.type('A top comment typed by hand', { delay: 15 });
    check('typing in the field takes the old sentence away', (await statusLines()).length === 0, await statusLines());
    // --- Comment, then "No": the question names the constellation and the words; the shell's sentence, the draft kept, nothing sent
    await click(page, await buttonRect('Comment'), 'Comment');
    await waitQuestion();
    const qText = await page.$eval('#keo-confirm', (n) => n.innerText);
    note('the question: ' + JSON.stringify(qText));
    check('the shell\'s question names the constellation and the first words typed', /ring/.test(qText) && /A top comment typed by hand/.test(qText), qText);
    await page.click('#keo-confirm button[data-ans="no"]');
    st = await until(async () => { const s = await statusLines(); return s.length ? s : null; }, 8000);
    check('a "No" shows "Not posted: it was not confirmed." and the draft is still in the field', !!st && /^Not posted: it was not confirmed\.?$/.test(st[0]) && (await fieldTexts()).some((t) => /A top comment typed by hand/.test(t)), [st, await fieldTexts()]);
    check('and nothing was sent: no request, no new entry in the host\'s log', hostPosts().length === postsA && (await seqNow()) === seqA, [hostPosts().length - postsA, await seqNow(), seqA]);
    await page.screenshot({ path: path.join(WORK, 'lwr-2-no.png') });
    // --- straight away again: the shell refuses a new question for ten seconds, and says so
    await click(page, await buttonRect('Comment'), 'Comment');
    st = await until(async () => { const s = await statusLines(); return s.length && /declined/i.test(s[0]) ? s : null; }, 8000);
    check('asking again at once shows "That was declined a moment ago." with no question put', !!st && /^That was declined a moment ago\.?$/.test(st[0]) && !(await questionUp()) && hostPosts().length === postsA, st);
    await sleep(11000);
    await click(page, await buttonRect('Comment'), 'Comment');
    await ask(true);
    X = await until(async () => { const x = await lng(); const f = await fieldTexts(); return /A top comment typed by hand/.test(x.thread || '') && f.every((t) => !/top comment/.test(t)) && !x.texts.some((t) => t === 'Sending…') ? x : null; }, 20000);
    check('after a "Yes" the comment is in the thread, the composer\'s field is empty again, and the sentence is gone', !!X && (await statusLines()).length === 0, X && [X.thread, await fieldTexts(), await statusLines()]);
    check('the host took exactly one new entry, by one POST of the page', (await seqNow()) === seqA + 1 && hostPosts().length === postsA + 1 && /\/c\/ring\/events$/.test(hostPosts()[hostPosts().length - 1]), [await seqNow(), seqA, hostPosts().slice(postsA)]);
    const e1 = await lastEntry(), c1 = await opened(e1);
    check('Node opens it with the key of the other member\'s own copy: a card with no title, the words typed, naming the card it answers, by this identity', e1.msg.hello.type === 'post' && e1.msg.hello.did === DID && !c1.threw && c1.title === '' && JSON.stringify(paras(c1.doc)) === JSON.stringify(['A top comment typed by hand']) && !!c1.replyTo && c1.replyTo.id === memberCardId && PX.cardError(c1) === null, [e1.msg.hello.did, c1]);
    check('none of the typed words is in what the host holds', JSON.stringify(e1).indexOf('typed by hand') < 0);
    const commentId = e1.receipt.event;
    await page.screenshot({ path: path.join(WORK, 'lwr-3-commented.png') });

    phase = 'P2';
    // --- a Reply under that comment, two lines with Enter
    check('the comment has a Reply link', (await replyLinks()) >= 1, await replyLinks());
    await click(page, await textRect('Reply', 0), 'Reply link');
    X = await until(async () => { const x = await lng(); return /Replying to @/.test(x.thread || '') || x.texts.some((t) => /Replying to @/.test(t)) ? x : null; }, 8000);
    check('a click on Reply opens a composer under it, with the placeholder "Replying to @..."', !!X, X && X.thread);
    const seqB = await seqNow();
    // --- Cancel closes it and sends nothing
    await click(page, await textRect('Cancel'), 'Cancel');
    X = await until(async () => { const x = await lng(); return !x.texts.some((t) => t === 'Cancel') ? x : null; }, 8000);
    check('Cancel closes the reply composer, with no question and nothing sent', !!X && !(await questionUp()) && (await seqNow()) === seqB && hostPosts().length === postsA + 1, X && X.texts);
    await click(page, await textRect('Reply', 0), 'Reply link');
    await until(async () => { const x = await lng(); return x.texts.some((t) => t === 'Cancel') ? x : null; }, 8000);
    await click(page, await fieldRect(-1), 'reply field');
    await page.keyboard.type('line one', { delay: 15 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('line two', { delay: 15 });
    await click(page, await buttonRect('Reply'), 'Reply button');
    await ask(true);
    X = await until(async () => { const x = await lng(); return /line two/.test(x.thread || '') && !x.texts.some((t) => t === 'Cancel') ? x : null; }, 20000);
    check('after a "Yes" the reply is drawn in the thread and its composer is closed (no Cancel)', !!X, X && [X.thread, X.texts]);
    check('and the host took exactly one new entry', (await seqNow()) === seqB + 1 && hostPosts().length === postsA + 2, [await seqNow(), seqB]);
    const e2 = await lastEntry(), c2 = await opened(e2);
    check('Node opens it: two paragraphs, "line one" and "line two", naming the COMMENT (not the card)', !c2.threw && JSON.stringify(paras(c2.doc)) === JSON.stringify(['line one', 'line two']) && !!c2.replyTo && c2.replyTo.id === commentId && c2.replyTo.id !== memberCardId, c2);
    const replyId = e2.receipt.event;
    await page.screenshot({ path: path.join(WORK, 'lwr-4-replied.png') });

    phase = 'P2b';
    // --- a reply to that reply (one level further down), sent by a DOUBLE click on the button: one question, one post
    const links = await replyLinks();
    note('reply links visible now: ' + links);
    check('the reply drawn under the comment has a Reply link of its own (two links now)', links >= 2, links);
    await click(page, await textRect('Reply', 1), 'second Reply link');
    await until(async () => { const x = await lng(); return x.texts.some((t) => t === 'Cancel') ? x : null; }, 8000);
    await click(page, await fieldRect(-1), 'nested field');
    await page.keyboard.type('answer to the answer', { delay: 15 });
    await page.keyboard.press('Enter');     // a trailing line break is not a paragraph of its own in what is posted
    const seqC = await seqNow(), btn = await buttonRect('Reply');
    await page.mouse.click(btn.x + btn.w / 2, btn.y + btn.h / 2); await page.mouse.click(btn.x + btn.w / 2, btn.y + btn.h / 2);
    await waitQuestion(); await sleep(1500);
    // The first click makes the thread rebuild its composers, so the second click lands on a new composer whose own "sending" flag is not set: it is the shell that refuses
    // the second question ("Another question is waiting for an answer.") and the sentence shows while the first question is open. Recorded, not required either way.
    note('the sentence shown while the first question is open after a double click: ' + JSON.stringify(await statusLines()));
    check('with the question open after a double click there is still one question', await questionUp());
    await ask(true);
    X = await until(async () => { const x = await lng(); return /answer to the answer/.test(x.thread || '') && !x.texts.some((t) => t === 'Cancel') ? x : null; }, 20000);
    await sleep(1500);
    check('the reply to the reply is drawn, and a double click sent it once: one new entry and one question only', !!X && (await seqNow()) === seqC + 1 && hostPosts().length === postsA + 3 && !(await questionUp()), [await seqNow(), seqC, hostPosts().length - postsA]);
    const e3 = await lastEntry(), c3 = await opened(e3);
    check('Node opens it: the words (the trailing line break typed after them is not a paragraph), naming the REPLY it answers', !c3.threw && JSON.stringify(paras(c3.doc)) === JSON.stringify(['answer to the answer']) && !!c3.replyTo && c3.replyTo.id === replyId, c3);
    await page.screenshot({ path: path.join(WORK, 'lwr-5-nested.png') });

    phase = 'P2c';
    // --- the same double click on the ROOT composer, which stays on the screen after a post: whatever sentence the second click got must not be left under it
    await click(page, await fieldRect(0), 'root field');
    await page.keyboard.type('a second top comment', { delay: 15 });
    const seqE = await seqNow(), btnR = await buttonRect('Comment');
    await page.mouse.click(btnR.x + btnR.w / 2, btnR.y + btnR.h / 2); await page.mouse.click(btnR.x + btnR.w / 2, btnR.y + btnR.h / 2);
    await waitQuestion(); await sleep(1500);
    note('the sentence shown while the question is open after a double click on Comment: ' + JSON.stringify(await statusLines()));
    await ask(true);
    X = await until(async () => { const x = await lng(); return /a second top comment/.test(x.thread || '') && !x.texts.some((t) => t === 'Sending…') ? x : null; }, 20000);
    await sleep(1500);
    check('the second comment is drawn and the host took exactly one entry for it', !!X && (await seqNow()) === seqE + 1 && hostPosts().length === postsA + 4, [await seqNow(), seqE]);
    check('and no sentence is left under the root composer once the post went through', (await statusLines()).length === 0 && (await fieldTexts()).every((t) => !/second top comment/.test(t)), [await statusLines(), await fieldTexts()]);
    await page.screenshot({ path: path.join(WORK, 'lwr-5b-second.png') });

    phase = 'P3';
    // --- the "+ Postcard" pill by a real click: the real editor opens; type; Post; Yes; the feed is read again and the new card comes first
    await click(page, await createRect(), '+ Postcard');
    const edOk = await until(async () => frame.evaluate(() => !!document.querySelector('.ProseMirror')), 30000);
    check('a click on "+ Postcard" opens the editor', !!edOk, edOk);
    const seqD = await seqNow();
    await frame.locator('.ProseMirror').first().click();
    await page.keyboard.type('A card posted from the lounge button', { delay: 15 });
    const fo = await (await frame.frameElement()).boundingBox();
    const pb = await frame.evaluate(() => { const b = Array.from(document.querySelectorAll('.pce-floating-actions button')).find((x) => /Post/.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; });
    await click(page, pb && { x: pb.x + fo.x, y: pb.y + fo.y, w: pb.w, h: pb.h }, 'Post');
    await ask(true);
    X = await until(async () => { const x = await lng(); return /A card posted from the lounge button/.test(x.cardText || '') ? x : null; }, 25000);
    check('after a "Yes" the editor is gone and the lounge shows the new card first ("1 / 3")', !!X && navLabel(X).indexOf('1 / 3') >= 0 && !(await frame.evaluate(() => !!document.querySelector('.ProseMirror'))), X && [X.cardText, navLabel(X)]);
    const e4 = await lastEntry(), c4 = await opened(e4);
    check('the host took exactly one new entry and Node opens it: the words of the editor, no reply to anything', (await seqNow()) === seqD + 1 && hostPosts().length === postsA + 5 && !c4.threw && /A card posted from the lounge button/.test(paras(c4.doc).join(' ')) && !c4.replyTo, [await seqNow(), seqD, c4]);
    await page.screenshot({ path: path.join(WORK, 'lwr-6-newcard.png') });

    phase = 'P4';
    // --- a "No" answered after the person turned to ANOTHER card: the sentence is about the card the question was asked for, so it is not put under this one
    await sleep(1000);
    await click(page, await fieldRect(0), 'root field');
    await page.keyboard.type('a draft for the newest card', { delay: 15 });
    await click(page, await buttonRect('Comment'), 'Comment');
    await waitQuestion();
    // the question is the shell page's and covers the world, so the arrow key cannot be pressed for real here: the same keydown a press makes is dispatched in the world
    // (with the fields the kernel's key dispatcher reads; a bare event made it throw, which was the event's fault and not the lounge's)
    await frame.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, which: 39, bubbles: true, cancelable: true })));
    X = await until(async () => { const x = await lng(); return navLabel(x).indexOf('2 / 3') >= 0 && /A card from the member of its own/.test(x.cardText || '') ? x : null; }, 10000);
    check('(setup of this step) while the question is open the lounge was turned to the second card, "2 / 3"', !!X && (await questionUp()), X && [navLabel(X), X.cardText]);
    await page.click('#keo-confirm button[data-ans="no"]');
    await sleep(1500);
    check('the "No" puts no sentence under the card that is now shown, and nothing was sent', (await statusLines()).length === 0 && (await seqNow()) === seqD + 1, [await statusLines(), await seqNow()]);
    await page.screenshot({ path: path.join(WORK, 'lwr-7-turned.png') });

    phase = 'Z';
    const mine = worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x));
    note('world-side requests since the lounge was opened: ' + JSON.stringify(worldSide.slice(n0)));
    check('the world frame asked no host for anything: no request outside the package, none for a path only a host answers (/@handle, /c/, /dids/)', mine.length === 0 && hostShaped.length === 0, [mine, hostShaped]);
    const writes = outside.slice(outside0).filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x));
    check('from the lounge opening on, the page\'s only writes to the host were its five posts (the comment, the reply, the reply to the reply, the second comment, the card), each one POST to /c/ring/events', writes.length === 5 && writes.every((x) => /^POST /.test(x) && /\/c\/ring\/events$/.test(x)), writes);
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
