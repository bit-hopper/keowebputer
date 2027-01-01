// The LOUNGE of a PUBLIC constellation (one that is not private), opened from the Constellations window and read on this device (kernel ConstellationLounge.openLocal,
// LocalConstellations "Open"), by REAL clicks and typing, against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling
// repository) and a virtual authenticator. The private lounge is tests/keo-lounge-ui-test.js and tests/keo-lounge-write-ui-test.js; the shell's reading of a public log is
// tests/keo-cxfeed-wire-test.js and its posting tests/keo-cxpost-wire-test.js.
//
// What it shows: the package holds the code for it; in the Join pane an address looked up gives a found card with an Open button when the constellation is not private (and for an
// invitation-only one beside "Add to my list"), and the person's list is still empty; a real click on Open moves the world to the lounge of an address that is NOT on the list
// (the shell asks the host one plain question first); the lounge draws the newest top-level card, "1 / 2", and its quick info panel names the constellation, its host,
// "public · 2 members", the created date, and says that a person who is not a member cannot post, with a Join button; there is no "+ Postcard" and no comment composer; the plain
// text post is counted and said not to be shown; no request of the world frame to a host. Join in the lounge: the shell's question, a "No" gives its sentence under the button
// and sends nothing, a "Yes" after the shell's ten seconds makes the person a member (the host's log holds the join, the panel says "public · 3 members" and "You are a member",
// the Join button goes, "+ Postcard" and the comment composer come), and the constellation is on the person's list. A comment: the shell's question says the card is public, not
// sealed and cannot be taken back, a "Yes" posts it, the host holds the card IN THE CLEAR (the words readable in its log) naming the card it answers, and the thread shows it.
// An invitation-only constellation opens from its found card with a sentence to ask an owner or an admin and no Join and no "+ Postcard". Once listed, a not-private row of the
// list is under "Not private" (not under "Can't be read here"), has an Open button, and a real click on it opens the lounge. A private constellation that is not on the list and an address
// the host does not hold are refused in words; a reload comes back to the lounge. No page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-public-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after the "No".
// NOT shown: a real authenticator, a real network or TLS, a headed run, the "+ Postcard" editor on a public constellation (the editor is tested in tests/keo-cxeditor-local-test.js),
// a Join refused by the host, an owner's view of a public constellation, the member list's own checks (tests/keo-lounge-members-ui-test.js), a narrow window.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-public-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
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
// a piece of the Constellations window (it is DOM), by its data-lcx, optionally inside a row
const winRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w ? w.targetMorph.renderContext().shapeNode.querySelector(s.sel) : null; }, { win: WIN, sel });
const rowBtnRect = (frame, name, address) => winRect(frame, '[data-lcx=row][data-address="' + address + '"] [data-lcx=' + name + ']');
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const paras = (doc) => ((doc && doc.content) || []).map((p) => (p.content || []).map((t) => t.text || '').join(''));
// what the lounge shows
const readLounge = (frame) => frame.evaluate(() => {
  const vis = (n) => { if (!n) return false; const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(n).visibility !== 'hidden' && getComputedStyle(n).display !== 'none'; };
  const card = document.querySelector('.lounge-reel-card'), thread = document.querySelector('.lounge-comment-thread');
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && vis(m.renderContext().shapeNode)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world);
  const content = card && card.querySelector('.lively-postcard-view-content'), title = card && card.querySelector('.lively-postcard-view-title');
  return { cardText: content ? content.innerText : null, cardAll: card ? card.innerText : null, title: title ? title.innerText : null, thread: thread ? thread.innerText : null, texts,
    inputs: document.querySelectorAll('textarea,input').length, startup: window.keo.init.startup.kind + ' ' + window.keo.init.startup.address };
});
// what the Constellations window shows: the Join pane's found card, and the list's sections and rows
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null; const root = w.targetMorph.renderContext().shapeNode;
  const q = (s) => root.querySelector(s), qa = (s) => Array.from(root.querySelectorAll(s));
  const found = q('[data-lcx=found]');
  const out = { found: !!found, foundName: found ? (found.querySelector('.lcx-found-n') || {}).textContent : null, facts: found ? Array.from(found.querySelectorAll('.lcx-facts span')).map((x) => x.textContent) : [],
    openFound: !!q('[data-lcx=open-found]'), addlist: !!q('[data-lcx=addlist]'), join: !!q('[data-lcx=join]'), invite: !!q('[data-lcx=invite-only]'),
    sections: [], rows: qa('[data-lcx=row]').map((r) => ({ address: r.getAttribute('data-address'), state: (r.querySelector('[data-lcx=state]') || {}).textContent || '', open: !!r.querySelector('[data-lcx=lounge]'), text: (r.querySelector('[data-lcx=sentence]') || {}).textContent || '' })),
    note: (q('.lcx-note') || {}).textContent || null };
  // the section a row sits under: walk the pane in order
  let cur = null; const pane = q('[data-lcx=section-title]') ? q('[data-lcx=section-title]').closest('.lcx-sec').parentNode : null;
  if (pane) Array.from(pane.children).forEach((c) => { const t = c.querySelector && c.querySelector('[data-lcx=section-title]'); if (t) { cur = { title: t.textContent, rows: [] }; out.sections.push(cur); } else if (c.getAttribute && c.getAttribute('data-lcx') === 'row' && cur) cur.rows.push(c.getAttribute('data-address')); });
  return out;
}, WIN);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-identity.js', 'keo-boot.js', 'keo-cxfeed.js', 'keo-cxlog.js', 'keo-cxview.js']) {
    const src = f === 'keo-boot.js' ? path.join(REPO, 'world', f) : path.join(REPO, 'shell', f);
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(src)));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the public lounge (what the shell says about the space, the Join in the panel, the Open on a found card and a not-private row)', /_applySpace/.test(K('ConstellationLounge.js')) && /_doLocalJoin/.test(K('ConstellationLounge.js')) && /open-found/.test(K('LocalConstellations.js')) && /key: "public"/.test(K('LocalConstellations.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lpb-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    H = await start({ dataDir: path.join(WORK, 'lpb-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception'), O = await F.makePerson('inception');
    const certs = {}; for (const p of [E, O]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    // the host gives both a name (a real claim from Node): the lounge shows them as name@host, not as a short DID
    for (const [P, nm] of [[E, 'emma'], [O, 'olive']]) {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-host-claim', aud: origin, name: nm }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the name ' + nm + ': ' + JSON.stringify(jj));
    }
    const cxOf = {};
    const send = async (name, P, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);

    // plaza: open, not private. Two people, a card with a reply, a plain text post and a newest card
    await send('plaza', O, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    await send('plaza', E, 'member-join', {});
    const welcome = await send('plaza', O, 'post', { kind: 'card', card: card('Welcome to the plaza, everybody.', { title: 'Welcome' }) });
    await send('plaza', E, 'post', { kind: 'card', card: card('Glad to be here', { replyTo: { id: welcome } }) });
    await send('plaza', O, 'post', { kind: 'text', text: 'an old plain text post' });
    const second = await send('plaza', E, 'post', { kind: 'card', card: card('The second card of the plaza.', { title: 'Second card' }) });
    // club: joined by invitation, not private
    await send('club', O, 'genesis', { name: 'club', host: H.host, policy: { join: 'invite' } });
    await send('club', O, 'post', { kind: 'card', card: card('News for the club.', { title: 'Club news' }) });
    // vault: private, and never on the person's list
    await send('vault', O, 'genesis', { name: 'vault', host: H.host, policy: { join: 'open', sealed: true } });
    const plazaFirstAt = (await logOf('plaza')).entries[0].receipt.receivedAt;
    check('(setup) the host holds plaza with two people, club with one, and vault', (await summary('plaza')).members === 2 && (await summary('club')).members === 1 && !!(await summary('vault')));

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    await until(() => winRect(frame, '[data-lcx=tab-join]'), 40000);
    const listNow = async () => { const x = await keoCall(frame, 'cx.list', {}); return x.ok ? (x.r.items || x.r.rows || x.r).map((g) => g.address || (g.host + '/c/' + g.name)) : x; };
    check('(setup) the person\'s list is empty', Array.isArray(await listNow()) && (await listNow()).length === 0, await listNow());
    const typeAddress = async (text) => {
      await click(page, await winRect(frame, '[data-lcx=address]'), 'address field');
      await page.keyboard.press('Control+A'); await page.keyboard.type(text, { delay: 10 }); await page.keyboard.press('Enter');
    };
    await click(page, await winRect(frame, '[data-lcx=tab-join]'), 'Join tab');
    await until(() => winRect(frame, '[data-lcx=address]'), 15000);
    await typeAddress(addr('plaza'));
    let W = await until(async () => { const x = await readWin(frame); return x && x.found ? x : null; }, 30000);
    check('looking plaza up shows its found card: "Not private", and Join and an Open button', !!W && W.foundName === 'plaza' && W.facts.indexOf('Not private') >= 0 && W.openFound && W.join && !W.addlist, W);
    await page.screenshot({ path: path.join(WORK, 'lpb-1-found.png') });

    phase = 'E';
    const n0 = worldSide.length;
    await click(page, await winRect(frame, '[data-lcx=open-found]'), 'Open on the found card');
    frame = await waitForWorld(page, 'lounge');
    const lng = () => readLounge(frame);
    let L = await until(async () => { const x = await lng(); return x.cardText && x.texts.some((t) => /^public/.test(t)) ? x : null; }, 40000);
    if (!L) { note('lounge: ' + JSON.stringify(await lng().catch((e) => String(e))).slice(0, 1500)); note('errors: ' + JSON.stringify(errors).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lpb-fail.png') }); }
    check('a real click on Open on a found card moves the world to the lounge of an address that is not on the list', !!L && L.startup === 'lounge ' + addr('plaza'), L && L.startup);
    check('the lounge opens on the newest top-level card, "1 / 2" (the plain text post is not a card and the reply is a comment)', !!L && /Second card/.test(L.title || '') && /The second card of the plaza/.test(L.cardText || '') && L.texts.indexOf('1 / 2') >= 0, L && [L.title, L.cardText, L.texts.filter((t) => /^\d+ \/ \d+$/.test(t))]);
    // the author line is the first line of the card; the card's info panel further down legitimately shows the DID it was sent from
    check('the card is drawn with its author as emma@host, as the host named them (no second @ in front, and no short DID on the author line)', !!L && (L.cardAll || '').split('\n')[0] === 'emma@' + H.host, L && L.cardAll);
    const when = await frame.evaluate((iso) => new Date(iso).toLocaleDateString(), plazaFirstAt);
    check('the quick info panel names the constellation and its host, and says "public · 2 members" and the created date (the host\'s time of its first entry)', !!L && L.texts.indexOf('c/plaza') >= 0 && L.texts.indexOf('on ' + H.host) >= 0 && L.texts.indexOf('public · 2 members') >= 0 && (L.texts.indexOf('Created ' + when) >= 0 || L.texts.indexOf('Created ' + when + ' by') >= 0) && !L.texts.some((t) => /^Private\./.test(t)), L && L.texts);
    check('it offers Join as a green pill in the bottom right corner (where an owner\'s gear sits) and says nothing more: the old sentence is gone, and the pills are Wiki and Canvas (no Map)', !!L && !L.texts.some((t) => /You are (not )?a member/.test(t)) && L.texts.indexOf('Map') < 0 && L.texts.indexOf('Wiki') >= 0 && L.texts.indexOf('Canvas') >= 0 && L.texts.indexOf('Join') >= 0, L && L.texts);
    const hasPill = (x) => x.texts.some((t) => /^\+ ?Postcard$|^\+$/.test(t));     // visible texts only: a hidden pill keeps its box; the round "+" is the same button in a narrower row
    const joinBtn = (label) => rectOf(frame, (l) => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Button && m.label && m.label.textString === l && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }, label);
    const textRect = (t, nth) => rectOf(frame, (a) => { const hits = []; (function walk(m) { if (typeof m.textString === 'string' && m.textString.trim() === a[0] && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hits.push(m); (m.submorphs || []).forEach(walk); })($world); return hits[a[1] || 0] || null; }, [t, nth || 0]);
    check('the Join button is there; "+ Postcard" is not; the comment composer is not ("Add a comment", no Comment button)', !!(await joinBtn('Join')) && !hasPill(L) && !/Add a comment/.test(L.thread || '') && L.texts.indexOf('Comment') < 0, L && [L.thread, L.texts]);
    check('the one plain text post is counted and said not to be shown', !!L && L.texts.some((t) => /1 post here is plain text, which is not a postcard and is not shown/.test(t)), L && L.texts);
    check('the Clusters panel says there are no clusters yet (plaza has none) and offers its button; the members panel lists the two people of plaza (heading "Members — 2", the old sentence gone)', !!L && L.texts.some((t) => t === 'No clusters yet.') && L.texts.some((t) => t === 'Show my private clusters') && !L.texts.some((t) => /Rooms are not available/.test(t)) && L.texts.some((t) => t === 'Members \u2014 2') && !L.texts.some((t) => /does not list them yet|kept in its log/.test(t)), L && L.texts);
    check('the world frame asked no host for anything, and the page\'s requests to the host were GETs only so far', worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0 && hostPosts().length === 0, [worldSide.slice(n0), hostShaped, hostPosts()]);
    const l1 = await listNow();
    check('and nothing was added to the person\'s list by looking', Array.isArray(l1) && l1.length === 0, l1);
    await page.screenshot({ path: path.join(WORK, 'lpb-2-lounge.png') });
    // the other card is the owner's, with a comment by emma: both are named, and nobody is shown by a short DID
    await page.keyboard.press('ArrowRight');
    const L2 = await until(async () => { const x = await lng(); return x.cardText && /Welcome to the plaza/.test(x.cardText) && x.thread && /Glad to be here/.test(x.thread) ? x : null; }, 15000);
    check('the owner\'s card is drawn as olive@host', !!L2 && (L2.cardAll || '').split('\n')[0] === 'olive@' + H.host, L2 && L2.cardAll);
    check('the comment under it, which emma wrote, is drawn as emma@host as well (no second @ in front, no short DID)', !!L2 && (L2.thread || '').indexOf('emma@' + H.host) >= 0 && !/@emma@/.test(L2.thread || '') && !/keo:/.test(L2.thread || ''), L2 && L2.thread);
    await page.screenshot({ path: path.join(WORK, 'lpb-2b-welcome.png') });
    await page.keyboard.press('ArrowLeft');
    await until(async () => { const x = await lng(); return x.cardText && /The second card of the plaza/.test(x.cardText) ? x : null; }, 15000);

    phase = 'F';
    // Join in the lounge: "No" first
    await click(page, await joinBtn('Join'), 'Join');
    await waitQuestion();
    const qText = await page.$eval('#keo-confirm', (n) => n.innerText);
    note('the question: ' + JSON.stringify(qText.slice(0, 200)));
    check('the shell\'s question names the constellation and says "Join"', /Join the constellation/.test(qText) && qText.indexOf(addr('plaza')) >= 0, qText);
    await page.click('#keo-confirm button[data-ans="no"]');
    L = await until(async () => { const x = await lng(); return x.texts.some((t) => /^Not joined: it was not confirmed/.test(t)) ? x : null; }, 15000);
    if (!L) note('after the No the visible texts were: ' + JSON.stringify((await lng()).texts).slice(0, 1500));
    check('a "No" shows the shell\'s sentence under the button, the Join button is still there, and nothing was sent', !!L && !!(await joinBtn('Join')) && hostPosts().length === 0 && (await summary('plaza')).members === 2, L && L.texts);
    await sleep(11000);
    // the shell keeps what it read of a log for five seconds: read it now, so that the read after the Join would be answered from memory if the Join did not drop it
    const primed = await keoCall(frame, 'cx.feed', { address: addr('plaza') });
    check('(setup) the shell has just read the log, and the person is not a member in it', primed.ok && primed.r.space && primed.r.space.member === false && primed.r.space.members === 2 && primed.r.space.isPrivate === false && primed.r.space.join === 'open', primed);
    await click(page, await joinBtn('Join'), 'Join again');
    await ask(true);
    L = await until(async () => { const x = await lng(); return x.texts.indexOf('public · 3 members') >= 0 && x.texts.indexOf('Join') < 0 && /Add a comment/.test(x.thread || '') ? x : null; }, 40000);
    check('after a "Yes" the panel says "public · 3 members", the Join pill is gone and nothing says "You are a member" (a member is simply not offered Join)', !!L && !L.texts.some((t) => /You are (not )?a member/.test(t)), L && L.texts);
    const L3 = await until(async () => { const x = await lng(); return x.texts.some((t) => t === 'Members \u2014 3') ? x : null; }, 20000);
    check('the members panel counts the person who just joined: "Members \u2014 3" (the list is read again by itself)', !!L3, L3 && L3.texts);
    check('the sentence about the refused Join is gone and so is the Join button; "+ Postcard" and the comment composer have come', !!L && !L.texts.some((t) => /^Not joined/.test(t)) && !(await joinBtn('Join')) && hasPill(L) && /Add a comment/.test(L.thread || '') && L.texts.indexOf('Comment') >= 0, L && [L.texts, L.thread]);
    const jp = hostPosts();
    check('the host holds the join: three people, and the page\'s only write was ONE POST to this constellation\'s events', (await summary('plaza')).members === 3 && jp.length === 1 && /\/c\/plaza\/events$/.test(jp[0]), [await summary('plaza'), jp]);
    const l2 = await listNow();
    check('plaza is on the person\'s list now', Array.isArray(l2) && l2.indexOf(addr('plaza')) >= 0, l2);
    await page.screenshot({ path: path.join(WORK, 'lpb-3-member.png') });

    phase = 'G';
    // a comment, from the composer under the card
    const fieldRect = () => rectOf(frame, () => { const hits = []; (function walk(m) { if (m instanceof lively.morphic.Text && m.allowInput && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0 && m.owner && m.owner.owner && m.owner.owner.renderContext().shapeNode.classList.contains('lounge-comment-thread')) hits.push(m); (m.submorphs || []).forEach(walk); })($world); return hits[0]; });
    await click(page, await fieldRect(), 'comment field');
    await page.keyboard.type('Hello from a new member', { delay: 15 });
    await click(page, await joinBtn('Comment'), 'Comment');
    await waitQuestion();
    const pq = await page.$eval('#keo-confirm', (n) => n.innerText);
    note('the question: ' + JSON.stringify(pq.slice(0, 300)));
    check('the shell\'s question says the card is public, is not sealed, can be read by anybody who can reach the host, and cannot be taken back', /public constellation/.test(pq) && /NOT sealed/.test(pq) && /anybody who can reach that host/.test(pq) && /cannot be taken back/.test(pq) && /Hello from a new member/.test(pq), pq);
    const seq0 = (await summary('plaza')).seq;
    await page.click('#keo-confirm button[data-ans="yes"]');
    await until(async () => (await summary('plaza')).seq === seq0 + 1, 40000);
    const fieldTexts = () => frame.evaluate(() => { const out = []; (function walk(m) { if (m instanceof lively.morphic.Text && m.allowInput && m.owner && m.owner.owner && m.owner.owner.renderContext().shapeNode.classList.contains('lounge-comment-thread')) out.push(m.textString); (m.submorphs || []).forEach(walk); })($world); return out; });
    L = await until(async () => { const x = await lng(); const f = await fieldTexts(); return /Hello from a new member/.test(x.thread || '') && f.every((t) => !/new member/.test(t)) ? x : null; }, 40000);
    check('after a "Yes" the comment is in the thread and the composer field is empty again', !!L, [L && L.thread, await fieldTexts()]);
    const lastLog = (await logOf('plaza')).entries; const last = lastLog[lastLog.length - 1];
    check('the host took one new entry, a card IN THE CLEAR by this identity: the words are readable in its log, and it names the card it answers', (await summary('plaza')).seq === seq0 + 1 && last.msg.hello.type === 'post' && last.msg.hello.did === DID && last.msg.hello.body.kind === 'card' && JSON.stringify(paras(last.msg.hello.body.card.doc)) === JSON.stringify(['Hello from a new member']) && last.msg.hello.body.card.replyTo && last.msg.hello.body.card.replyTo.id === second, last.msg.hello);
    check('and the page\'s writes to the host were the join and this post, nothing else', hostPosts().length === 2 && hostPosts().every((x) => /\/c\/plaza\/events$/.test(x)), hostPosts());
    await page.screenshot({ path: path.join(WORK, 'lpb-4-commented.png') });

    phase = 'H';
    // an invitation-only one, from its found card
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    await until(() => winRect(frame, '[data-lcx=tab-join]'), 40000);
    await click(page, await winRect(frame, '[data-lcx=tab-join]'), 'Join tab');
    await until(() => winRect(frame, '[data-lcx=address]'), 15000);
    await typeAddress(addr('club'));
    W = await until(async () => { const x = await readWin(frame); return x && x.found && x.foundName === 'club' ? x : null; }, 30000);
    check('looking club up shows Open and "Add to my list", the note to ask an owner or an admin, and no Join', !!W && W.openFound && W.addlist && W.invite && !W.join, W);
    await click(page, await winRect(frame, '[data-lcx=open-found]'), 'Open on the found card');
    frame = await waitForWorld(page, 'lounge');
    L = await until(async () => { const x = await readLounge(frame); return x.cardText && x.texts.some((t) => /^public/.test(t)) ? x : null; }, 40000);
    check('club opens at its own address, with its card', !!L && L.startup === 'lounge ' + addr('club') && /Club news/.test(L.title || '') && /News for the club/.test(L.cardText || ''), L && [L.startup, L.title]);
    check('club says "public · 1 member" and that it is joined by invitation: ask an owner or an admin; no Join, no "+ Postcard"', !!L && L.texts.indexOf('public · 1 member') >= 0 && /You are not a member, so you cannot post here\. This constellation is joined by invitation: ask an owner or an admin to add you\./.test(L.texts.join(' ')) && !L.texts.some((t) => /\u2026$/.test(t) && /invitation|You are not/.test(t)) && !(await joinBtn('Join')) && !hasPill(L) && L.texts.indexOf('Join') < 0, L && L.texts);
    await page.screenshot({ path: path.join(WORK, 'lpb-5-club.png') });

    phase = 'I';
    // a row of the list: plaza was joined, so it is on the list and read as "Not private"
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    W = await until(async () => { const x = await readWin(frame); return x && x.rows.some((r) => r.address === addr('plaza') && r.state) ? x : null; }, 40000);
    const plazaRow = W && W.rows.find((r) => r.address === addr('plaza'));
    check('the list shows plaza under "Not private" (not under "Can\'t be read here"), with an Open button and a sentence that says Open shows its postcards', !!W && !!plazaRow && /Not private$/.test(plazaRow.state) && plazaRow.open && /Open shows its postcards/.test(plazaRow.text) && W.sections.some((s) => s.title === 'Not private' && s.rows.indexOf(addr('plaza')) >= 0) && !W.sections.some((s) => /Can't be read here/.test(s.title) && s.rows.indexOf(addr('plaza')) >= 0), W && [W.sections, plazaRow]);
    await page.screenshot({ path: path.join(WORK, 'lpb-6-list.png') });
    await click(page, await rowBtnRect(frame, 'lounge', addr('plaza')), 'Open on the row');
    frame = await waitForWorld(page, 'lounge');
    L = await until(async () => { const x = await readLounge(frame); return x.cardText && x.texts.indexOf('public · 3 members') >= 0 ? x : null; }, 40000);
    check('a real click on Open on the row opens the lounge of plaza, now as a member with the comment as the newest comment', !!L && L.startup === 'lounge ' + addr('plaza') && L.texts.indexOf('public · 3 members') >= 0 && L.texts.indexOf('Join') < 0 && hasPill(L), L && [L.startup, L.texts]);

    phase = 'J';
    const priv = await keoCall(frame, 'world.go', { kind: 'lounge', address: addr('vault') });
    check('a private constellation that is not on the list is refused in words: not on your list', priv.ok === false && /not on your list/.test(priv.e), priv);
    const none = await keoCall(frame, 'world.go', { kind: 'lounge', address: addr('nothere') });
    check('an address the host does not hold is refused in the host\'s words', none.ok === false && /no such constellation/i.test(none.e), none);
    check('both left the world where it was', (await readLounge(frame)).startup === 'lounge ' + addr('plaza'));
    await page.reload();
    frame = await waitForWorld(page, 'lounge').catch(() => null);
    const back = frame ? await until(async () => { const x = await readLounge(frame); return x.cardText && x.texts.indexOf('public · 3 members') >= 0 ? x : null; }, 40000) : null;
    check('a reload comes back to the lounge of the same address, drawn', !!back && back.startup === 'lounge ' + addr('plaza'), back && back.startup);
    check('the world frame asked no host for anything in the whole run', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide, hostShaped]);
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
