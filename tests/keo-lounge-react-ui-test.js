// STAR and GOOSE in the LOUNGE of a private constellation read on this device (kernel PostCardView localReactions, ConstellationLounge _pressReaction, LocalIdentity cxReact over the
// shell's cx.react, counts from cx.feed and cx.card), as a person uses them: the Constellations window's own "Open" button, then REAL mouse clicks, against a REAL keo-server host
// started on a loopback port by this test (the host's own code, from the sibling repository) and a virtual authenticator. The shell side of reactions is tested in itself by
// tests/keo-cxreact-wire-test.js; the counting rule by tests/keo-cxfeed-test.js.
//
// What it shows: the package holds the kernel code for it; the reel's card has ONE split pill (a star half and a goose half) with the member's star counted and neither half
// the person's; a real click on the star puts the shell's question (naming the constellation), the pressed half goes grey while it is open and a second press at that moment
// sends nothing (the second press is element.click() in the world: the question covers the page, so no real mouse can reach it); "No" puts the shell's sentence in a box on the card, sends
// nothing and leaves the pill as it was; after the shell's ten seconds a "Yes" sends ONE post, Node opens it as { star, on } to the right card, and the pill shows the star
// tinted with the count raised; a click on the goose then (no question any more) sends ONE post and the star lets go: the shell's own count agrees (one star, one goose,
// mine the goose), and the host holds ONE entry for it; a click on the held half takes it back (one post, on false); the Scroll view draws the same pill beside the comment chip on
// every row and a click there reacts to that row's card; comments get no pill; pressing again and again is refused by the shell's rate limit in its own words, shown in the card's
// box with no question and no post, the pill as it was, and turning to another card takes the sentence away; a public constellation's lounge draws no pill at all; and over
// the whole run the world frame asked no host for anything and the page's only writes to the host were the posts.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-react-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run takes about two minutes (the test waits out the shell's ten seconds after a "No").
// NOT shown: a real authenticator, a headed run, the pop animation, the tooltip itself (its text is read from the button), a narrow window, a cluster that keeps no chat,
// reactions of other people arriving while the card is open (the counts are read again only after the person's own press or a new feed), more than a few cards.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-react-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const TINT = 'rgb(253, 238, 243)', GREY = 'rgb(238, 238, 238)', RIM = 'rgb(240, 163, 191)', PLAIN_RIM = 'rgb(221, 221, 221)';

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind, address) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(([k, a]) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k && (!a || window.keo.init.startup.address === a)), [kind, address || null])) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start as ' + kind + (address ? ' ' + address : ''));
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
const readLounge = (frame) => frame.evaluate(() => {
  const vis = (n) => { if (!n) return false; const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none'; };
  const card = document.querySelector('.lounge-reel-card'), thread = document.querySelector('.lounge-comment-thread');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && vis(m.renderContext().shapeNode)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world);
  const content = card && card.querySelector('.lively-postcard-view-content');
  return { cardText: content ? content.innerText : null, thread: thread ? thread.innerText : null, texts, startup: window.keo.init.startup.kind + ' ' + window.keo.init.startup.address };
});

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-identity.js', 'keo-cxwrite.js', 'keo-cxfeed.js', 'keo-boot.js']) {
    const src = f === 'keo-boot.js' ? path.join(REPO, 'world', f) : path.join(REPO, 'shell', f);
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(src)));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the lounge\'s star and goose (the card view\'s local pill, the lounge\'s press, the bridge call)', /_renderLocalReactionPills/.test(K('PostCardView.js')) && /localReactions/.test(K('PostCardView.js')) && /_pressReaction/.test(K('ConstellationLounge.js')) && /cxReact/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lre-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    H = await start({ dataDir: path.join(WORK, 'lre-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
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
    const lastEntry = async () => { const l = await logOf('ring'); return l.entries[l.entries.length - 1]; };

    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const firstOut = keoCall(frame, 'cx.post', { address: addr('ring'), card: card('Hello ring, this is the first card.', { title: 'First card' }) }); await ask(true); const first = await firstOut;
    check('(setup) the page posts a first card', first.ok, first);
    const firstId = first.ok && first.r.id;
    const memberCardId = await send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('A card from the member of its own', { title: 'Member card' })));
    // the member's star on their own card, so the pill starts with a count that is not the person's
    await send('ring', E, 'post', await PX.sealReaction(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, { post: memberCardId, what: 'star', on: true }));
    // a comment under that card, so the thread the check of phase E looks into really holds one
    await send('ring', E, 'post', await PX.sealPost(eKey2, { space: cxOf.ring, epoch: 2, author: E.did }, card('A comment under the member card', { replyTo: { id: memberCardId } })));
    // a PUBLIC constellation with a card, for the last phase
    await send('plaza', E, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    cxOf.plaza = (await summary('plaza')).cx;
    await send('plaza', E, 'post', { kind: 'card', card: card('A card in the public plaza.', { title: 'Plaza card' }) });
    const opened = async (e) => { try { return await PX.openAny(e.msg.hello.body, eKey2, { space: cxOf.ring, author: DID, epoch: 2 }); } catch (x) { return { threw: x.code + ' ' + x.message }; } };
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0 && /\/c\/ring\/events$/.test(x));
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const openRect = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('the Constellations window has an Open button on the private constellation\'s row', !!openRect, openRect);
    const n0 = worldSide.length, outside0 = outside.length, postsOpen = hostPosts().length;
    await click(page, openRect, 'Open');
    frame = await waitForWorld(page, 'lounge');
    const lng = () => readLounge(frame);
    let X = await until(async () => { const x = await lng(); return x.cardText && x.thread !== null ? x : null; }, 30000);
    check('the lounge opens on the newest card, "1 / 2"', !!X && /A card from the member of its own/.test(X.cardText) && X.texts.indexOf('1 / 2') >= 0, X && [X.cardText, X.texts.filter((t) => /^\d+ \/ \d+$/.test(t))]);

    // the pills on the screen: every visible group (the reel's one, or one a row in the Scroll view), each half's text, label, colour and the group's rim
    const pills = () => frame.evaluate(() => {
      const vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden'; };
      return Array.from(document.querySelectorAll('[aria-label="Your reaction"]')).filter(vis).map((g) => {
        const bs = Array.from(g.querySelectorAll('button')), foot = g.closest('.lively-postcard-view-reactions-footer'), cardEl = g.closest('.lively-postcard-view') || g.closest('[class*=postcard]');
        const q = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
        const note = (g.closest('.lively-postcard-view-front') || foot.parentElement).querySelector('[role=status]');
        return { text: bs.map((b) => b.textContent.trim()), label: bs.map((b) => b.getAttribute('aria-label')), title: bs.map((b) => b.title), pressed: bs.map((b) => b.getAttribute('aria-pressed')), bg: bs.map((b) => getComputedStyle(b).backgroundColor),
          rim: getComputedStyle(g).borderTopColor, box: q(g), foot: foot ? q(foot) : null, chip: !!(foot && foot.querySelector('.material-symbols-rounded')), note: note ? note.textContent : null, noteBox: note ? q(note) : null,
          card: (function () { let n = g; while (n && !(n.className && /lively-postcard-view\b/.test(String(n.className)) && n.getBoundingClientRect().height > 100)) n = n.parentElement; return n ? q(n) : null; })() };
      });
    });
    const one = async () => (await pills())[0] || null;
    const halfRect = (nth, half) => rectOf(frame, (a) => { const vis = (n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).display !== 'none' && getComputedStyle(n).visibility !== 'hidden'; }; const gs =Array.from(document.querySelectorAll('[aria-label="Your reaction"]')).filter(vis); const g = gs[a[0]]; return g ? g.querySelectorAll('button')[a[1]] : null; }, [nth, half]);
    const settle = async () => { await until(async () => { const p = await one(); return p && p.bg.indexOf(GREY) < 0 ? p : null; }, 25000); await sleep(400); };
    // The view of the card now shown, kept by reference so a check can tell whether a late answer touched it. Read from the box that carries the reel card's class.
    const keepView = () => frame.evaluate(() => { let box = null; (function walk(m) { if (m && m.renderContext && m._renderedView && m.renderContext().shapeNode.classList.contains('lounge-reel-card')) box = m; ((m && m.submorphs) || []).forEach(walk); })($world); window.__keptView = box && box._renderedView; return !!window.__keptView; });
    const cardCounts = async (id) => { const c = await keoCall(frame, 'cx.card', { address: addr('ring'), id }); return c.ok ? c.r.postcard.reactions : c; };

    phase = 'E';
    let P = await one();
    check('the reel\'s card has ONE pill of two halves, star then goose, drawn in the footer strip', !!P && P.text.length === 2 && P.foot && P.box.y >= P.foot.y - 1 && P.box.y + P.box.h <= P.foot.y + P.foot.h + 1, P);
    check('the member\'s star is counted (1) and the goose has no count; neither half is the person\'s: no tint, a plain rim, not pressed', !!P && eq(P.text, ['⭐1', '🪿']) && eq(P.pressed, ['false', 'false']) && P.bg.every((c) => c !== TINT) && P.rim === PLAIN_RIM, P);
    check('each half is named for a person and a screen reader: "Star, 1" and "Goose", tooltip "Star" and "Goose"', !!P && eq(P.label, ['Star, 1', 'Goose']) && eq(P.title, ['Star', 'Goose']), P);
    // the thread must be there and hold the comment, or "holds none" would be true of an empty place
    const threadHas = await until(async () => frame.evaluate(() => { const th = document.querySelector('.lounge-comment-thread'); return !!th && th.textContent.indexOf('A comment under the member card') >= 0; }), 25000).catch(() => false);
    check('comments get no pill: the thread under the card shows the comment and holds none', !!threadHas && await frame.evaluate(() => !document.querySelector('.lounge-comment-thread [aria-label="Your reaction"]')), threadHas);
    await page.screenshot({ path: path.join(WORK, 'lre-1-pill.png') });
    // The shell's sentences are fixed words, so none can carry markup; the view's method is called directly with some, to see that it draws text and not markup.
    check('(setup) the view of the card is found', await keepView());
    const markup = await frame.evaluate(() => { window.__keptView.setReactionNote('<i id="zz-markup">x</i> & <b>y</b>'); const box = Array.from(document.querySelectorAll('[role="status"]')).pop(); const out = { text: box && box.textContent, made: !!document.getElementById('zz-markup') || !!(box && box.querySelector('i, b')) }; window.__keptView.setReactionNote(''); return out; });
    check('a sentence is drawn as text: markup in it shows as typed and makes no element', markup.text === '<i id="zz-markup">x</i> & <b>y</b>' && markup.made === false, markup);

    phase = 'N';
    const postsN = hostPosts().length;
    await click(page, await halfRect(0, 0), 'star');
    await waitQuestion();
    const qText = await page.$eval('#keo-confirm', (n) => n.innerText);
    check('the first press raises the shell\'s question, naming the constellation', /Let this world react in /.test(qText) && qText.indexOf(addr('ring')) >= 0, qText.slice(0, 200));
    P = await one();
    check('while it is open the pressed half is grey and the pill is as it was otherwise', !!P && P.bg[0] === GREY && P.bg[1] !== GREY && eq(P.text, ['⭐1', '🪿']), P);
    await frame.evaluate(() => { const g = Array.from(document.querySelectorAll('[aria-label="Your reaction"]'))[0]; g.querySelectorAll('button')[1].click(); });
    await sleep(800);
    check('a second press on the goose at that moment does nothing: still one question, nothing sent', (await questionUp()) && hostPosts().length === postsN && (await page.$$('#keo-confirm')).length === 1);
    P = await one();
    check('and the pill itself did not notice it: the star is still grey (the first press is still being answered) and no sentence has appeared', !!P && P.bg[0] === GREY && P.bg[1] !== GREY && P.note === null, P);
    await page.click('#keo-confirm button[data-ans="no"]');
    await settle();
    P = await one();
    check('"No": the shell\'s sentence "Not done: it was not confirmed." is in a box on the card, above the pill, and the pill is as it was', !!P && P.note === 'Not done: it was not confirmed.' && P.noteBox.y + P.noteBox.h <= P.box.y + 2 && P.noteBox.y >= P.card.y && eq(P.text, ['⭐1', '🪿']) && P.bg.every((c) => c !== TINT && c !== GREY), P);
    check('and nothing was sent', hostPosts().length === postsN, hostPosts().length - postsN);
    await page.screenshot({ path: path.join(WORK, 'lre-2-no.png') });
    await sleep(10500);

    phase = 'N2';
    // a "No" answered after the person turned to ANOTHER card: the sentence is about the card the question was asked for, so it is not put on this one. The turn is a keydown dispatched
    // in the world (the shell's question covers the page, so no key or mouse can reach it for real; the same dispatch as tests/keo-lounge-write-ui-test.js)
    const turn = (k, code) => frame.evaluate(([key, kc]) => document.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: kc, which: kc, bubbles: true, cancelable: true })), [k, code]);
    await keepView();
    await click(page, await halfRect(0, 0), 'star');
    await waitQuestion();
    await turn('ArrowRight', 39);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf('2 / 2') >= 0 && /Hello ring, this is the first card/.test(x.cardText || '') ? x : null; }, 10000);
    check('(setup of this step) while the question is open the lounge was turned to the second card, "2 / 2"', !!X && (await questionUp()), X && [X.cardText, X.texts.filter((t) => /^\d+ \/ \d+$/.test(t))]);
    await page.click('#keo-confirm button[data-ans="no"]');
    await sleep(1500);
    P = await one();
    check('the late "No" left the own view of the old card alone: it was given no sentence and was not told the answer had come (it was replaced, so nothing may be written into it)', await frame.evaluate(() => !!window.__keptView && !window.__keptView._reactNoteEl && window.__keptView._reactBusy === 'star'));
    check('the "No" puts no sentence on the card that is shown now, that card\'s pill is idle (nothing grey), and nothing was sent', !!P && P.note === null && P.bg.every((c) => c !== GREY && c !== TINT) && eq(P.text, ['⭐', '🪿']) && hostPosts().length === postsN, [P, hostPosts().length - postsN]);
    await turn('ArrowLeft', 37);
    X = await until(async () => { const x = await lng(); return x.texts.indexOf('1 / 2') >= 0 && /A card from the member of its own/.test(x.cardText || '') ? x : null; }, 10000);
    await sleep(800);
    P = await one();
    check('turned back, the first card\'s pill is idle (no half left grey by the press that was never answered here) and carries no sentence', !!X && !!P && P.note === null && P.bg.every((c) => c !== GREY && c !== TINT) && eq(P.text, ['⭐1', '🪿']), P);
    await sleep(10500);

    phase = 'Y';
    await click(page, await halfRect(0, 0), 'star');
    await ask(true);
    P = await until(async () => { const p = await one(); return p && p.pressed[0] === 'true' ? p : null; }, 25000);
    check('"Yes": the star is the person\'s: tinted, the rim turns pink, pressed, and the count is 2 (the member\'s and theirs); the goose is untouched', !!P && P.bg[0] === TINT && P.bg[1] !== TINT && P.rim === RIM && eq(P.text, ['⭐2', '🪿']) && P.label[0] === 'Take back your star, 2' && P.note === null, P);
    check('the host took exactly one post, and Node opens it to a star put ON the member\'s card', hostPosts().length === postsN + 1 && eq(await opened(await lastEntry()), { reaction: { post: memberCardId, what: 'star', on: true } }), [hostPosts().length - postsN, await opened(await lastEntry())]);
    check('the shell\'s own count agrees: two stars, mine the star', eq(await cardCounts(memberCardId), { star: 2, goose: 0, mine: { star: true, goose: false } }), await cardCounts(memberCardId));
    await page.screenshot({ path: path.join(WORK, 'lre-3-star.png') });

    phase = 'R';
    const postsR = hostPosts().length;
    await click(page, await halfRect(0, 1), 'goose');
    await sleep(500);
    check('the goose asks no question now', !(await questionUp()));
    P = await until(async () => { const p = await one(); return p && p.pressed[1] === 'true' ? p : null; }, 25000);
    check('the goose REPLACES the star: the star is no longer the person\'s and drops to the member\'s 1, the goose is tinted with 1', !!P && P.pressed[0] === 'false' && P.bg[0] !== TINT && P.bg[1] === TINT && eq(P.text, ['⭐1', '🪿1']) && P.rim === RIM, P);
    check('it took exactly ONE post (no "star off" was sent), and Node opens it to a goose put on', hostPosts().length === postsR + 1 && eq(await opened(await lastEntry()), { reaction: { post: memberCardId, what: 'goose', on: true } }), [hostPosts().length - postsR, await opened(await lastEntry())]);
    check('the shell\'s count agrees: one star (the member\'s), one goose, mine the goose', eq(await cardCounts(memberCardId), { star: 1, goose: 1, mine: { star: false, goose: true } }), await cardCounts(memberCardId));
    await page.screenshot({ path: path.join(WORK, 'lre-4-goose.png') });

    phase = 'T';
    const postsT = hostPosts().length;
    await click(page, await halfRect(0, 1), 'goose again');
    P = await until(async () => { const p = await one(); return p && p.pressed[1] === 'false' && p.text[1] === '🪿' ? p : null; }, 25000);
    check('pressing the held goose takes it back: no tint, a plain rim, no goose count, the member\'s star still 1', !!P && P.bg.every((c) => c !== TINT) && P.rim === PLAIN_RIM && eq(P.text, ['⭐1', '🪿']), P);
    check('one post, and Node opens it to a goose put OFF', hostPosts().length === postsT + 1 && eq(await opened(await lastEntry()), { reaction: { post: memberCardId, what: 'goose', on: false } }), [hostPosts().length - postsT, await opened(await lastEntry())]);

    phase = 'S';
    const postsS = hostPosts().length;
    await click(page, await rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === 'view_list' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }), 'Scroll glyph');
    const rows = await until(async () => { const ps = await pills(); return ps.length >= 2 ? ps : null; }, 30000);
    check('the Scroll view draws the same pill on both rows, beside the comment chip, in the footer strip', !!rows && rows.length === 2 && rows.every((p) => p.chip && p.text.length === 2), rows);
    check('the member\'s card row (the newest, first) has its star counted, the person\'s own first card row has none', !!rows && eq(rows[0].text, ['⭐1', '🪿']) && eq(rows[1].text, ['⭐', '🪿']), rows && rows.map((p) => p.text));
    await page.screenshot({ path: path.join(WORK, 'lre-5-scroll.png') });
    await click(page, await halfRect(1, 0), 'star on the second row');
    await until(async () => { const ps = await pills(); return ps[1] && ps[1].pressed[0] === 'true' ? ps : null; }, 25000);
    const rows2 = await pills();
    check('a click on the second row\'s star reacts to THAT row\'s card: its star is tinted with 1, the first row is as it was', !!rows2 && rows2[1].bg[0] === TINT && eq(rows2[1].text, ['⭐1', '🪿']) && eq(rows2[0].text, ['⭐1', '🪿']) && rows2[0].bg[0] !== TINT, rows2);
    check('one post, no question, and Node opens it to a star put on the page\'s FIRST card', hostPosts().length === postsS + 1 && !(await questionUp()) && eq(await opened(await lastEntry()), { reaction: { post: firstId, what: 'star', on: true } }), [hostPosts().length - postsS, await opened(await lastEntry())]);
    await click(page, await rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === 'view_carousel' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }), 'Reel glyph');
    P = await until(async () => { const ps = await pills(); return ps.length === 1 ? ps[0] : null; }, 25000);
    check('back in the reel the member\'s card shows the counts the shell last gave: star 1, goose none', !!P && eq(P.text, ['⭐1', '🪿']) && P.bg.every((c) => c !== TINT), P);

    phase = 'L';
    // press again and again (the star: on, off, on ...): the shell refuses past twelve a minute, counting the ones already sent in this minute
    const sentBefore = hostPosts().length - postsN;
    let refused = null, okPresses = 0, lastGood = await one();
    for (let i = 0; i < 20 && !refused; i++) {
      await click(page, await halfRect(0, 0), 'star ' + i);
      await settle();
      const p = await one();
      if (p && p.note) refused = p; else { okPresses++; lastGood = p; }
      if (await questionUp()) { note('a question appeared at press ' + i); await page.click('#keo-confirm button[data-ans="yes"]'); }
    }
    note('reactions sent in this run before the shell refused one: ' + (sentBefore + okPresses) + ' (the shell counts a minute; a "No" gives its place back)');
    check('pressing again and again is refused within the thirteenth reaction of the minute', !!refused && sentBefore + okPresses <= 12, [sentBefore, okPresses]);
    check('the refusal is the shell\'s sentence word for word, in the card\'s box', !!refused && /^You are reacting faster than this device sends\. Wait about \d+ seconds? and try again\.$/.test(refused.note), refused && refused.note);
    check('the box is on the card, above the pill and not over it', !!refused && refused.noteBox.y >= refused.card.y && refused.noteBox.y + refused.noteBox.h <= refused.box.y + 2 && refused.noteBox.x >= refused.card.x && refused.noteBox.x + refused.noteBox.w <= refused.card.x + refused.card.w + 1, refused);
    check('the pill is exactly as it was before the refused press (no half left grey or tinted by it), no question came, and nothing was sent for it', !!refused && eq(refused.text, lastGood.text) && eq(refused.bg, lastGood.bg) && eq(refused.pressed, lastGood.pressed) && !(await questionUp()) && hostPosts().length === postsN + sentBefore + okPresses, [refused && refused.text, lastGood && lastGood.text, hostPosts().length - postsN, sentBefore + okPresses]);
    await page.screenshot({ path: path.join(WORK, 'lre-6-limit.png') });
    await click(page, await halfRect(0, 1), 'goose after the refusal');
    await settle();
    P = await one();
    check('a press again is refused the same way and there is still ONE box, not two', !!P && !!P.note && /reacting faster/.test(P.note) && (await frame.evaluate(() => document.querySelectorAll('.lounge-reel-card [role=status]').length)) === 1, P);
    // the next arrow of the lounge's own row, by a real click (a key press did not reach the world after the mouse had been on the pill: the focus was elsewhere)
    await click(page, await rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === 'chevron_right' && m.renderContext && (function (n) { const b = n.getBoundingClientRect(); return b.width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }), 'next arrow');
    X = await until(async () => { const x = await lng(); return x.texts.indexOf('2 / 2') >= 0 && /Hello ring, this is the first card/.test(x.cardText || '') ? x : null; }, 15000);
    await sleep(800);
    P = await one();
    check('turning to another card (the page\'s own first card, which the page starred in the Scroll view) takes the sentence away: that card shows its own pill, the star its own and no box', !!X && !!P && P.note === null && P.pressed[0] === 'true' && eq(P.text, ['⭐1', '🪿']), [X && X.cardText, P]);
    const frozen = hostPosts().length;

    phase = 'P';
    const goP = await keoCall(frame, 'world.go', { kind: 'lounge', address: addr('plaza') });
    check('(setup) the world moves to the lounge of the public constellation', goP.ok, goP);
    frame = await waitForWorld(page, 'lounge', addr('plaza'));
    X = await until(async () => { const x = await readLounge(frame); return x.cardText && /public plaza/.test(x.cardText) ? x : null; }, 40000);
    check('the public constellation\'s lounge shows its card', !!X && X.texts.some((t) => /^public/.test(t)), X && [X.cardText, X.texts.slice(0, 12)]);
    check('and it draws NO star or goose, in the reel or anywhere on the screen', (await pills()).length === 0 && (await frame.evaluate(() => !document.querySelector('[aria-label="Your reaction"]'))));
    await page.screenshot({ path: path.join(WORK, 'lre-7-public.png') });

    phase = 'Z';
    const mine = worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x));
    note('world-side requests since the lounge was opened: ' + JSON.stringify(worldSide.slice(n0)).slice(0, 400));
    check('the world frame asked no host for anything: no request outside the package, none for a path only a host answers (/@handle, /c/, /dids/)', mine.length === 0 && hostShaped.length === 0, [mine, hostShaped]);
    const writes = outside.slice(outside0).filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x));
    check('from the lounge opening on, the page\'s only writes to the host were the reactions it sent, each one POST to /c/ring/events', writes.length === frozen - postsOpen && writes.every((x) => /^POST /.test(x) && /\/c\/ring\/events$/.test(x)), [writes.length, frozen - postsOpen]);
    const bad = [];
    for (const n of ['ring', 'plaza']) { const rr = await readNode(n); if (rr.info().disputed.length) bad.push(n); }
    check('both constellations read to the end with no entry disputed', bad.length === 0, bad);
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
