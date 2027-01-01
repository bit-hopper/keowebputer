// THE QUICK INFO PANEL OF A PUBLIC CONSTELLATION (slice d): what the lounge read on this device draws for a constellation that is NOT private, by real clicks and keys, against REAL keo-server
// hosts and a virtual authenticator (kernel ConstellationLounge `_renderPrivateInfoLocal`, ConstellationAboutDialog and EditEventDialog with `isPrivate: false`, over the shell's cx.feed,
// cx.aboutset, cx.eventset, cx.rsvp and cx.join; the words are notes in the clear, see tests/keo-cxpublicnote-wire-test.js).
//
// What it shows: the package holds the code; the page makes a public open constellation (garden) and owns it: its panel is the fuller one (name, host, "public . 1 member", the creator's
// line, the pills Wiki and Canvas and NO Map, the empty event card with its plus, the gear), nothing says "You are a member", no Join; the gear opens the settings window whose note is AMBER
// and says "Public." (not the blue "Sealed."), a real click on Save raises the shell's question that says NOT sealed, a "Yes" puts the words on the panel and the host's own log holds them in
// the clear; the plus opens the New Event window with the same amber note; an event set through the shell (the question says NOT sealed) is drawn on the card with the three answer buttons
// (the owner is a member), a real click on one asks the shell's question (NOT sealed) and the answer is counted; a constellation Node owns (meadow, open) with a description and an event in
// the clear: the page, who is not a member, sees the description and the event with NO answer buttons, a green Join pill 96 x 30 in the bottom right corner (its right edge level with the
// card's, 10 px above the bottom) and no sentence; a real click on Join asks, a "No" says so in red on the last row and the pill stays, a "Yes" makes the person a member: the pill goes, the
// answer buttons come; a constellation joined by invitation (lodge): no pill, one grey sentence on up to three rows, and the same event card without buttons; at four window widths nothing
// lies over anything else and nothing runs out of the panel; no request of the world frame to a host, no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-public-note-ui-test.js <repo root> <package with the three working-tree kernel files ConstellationLounge.js, EditEventDialog.js and
//   ConstellationAboutDialog.js> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1). Use a FRESH work dir for every run; a declined question is not asked again for ten seconds.
// NOT shown: a real authenticator, a headed run, an ADMIN who is not the owner, the event window's typing and calendar (tests/keo-lounge-event-ui-test.js covers them in a private constellation;
// here the window is opened and its note read, and the event is set through the shell), a person's eyes beyond my reading of the screenshots.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-public-note-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const sh = (f) => require(path.join(REPO, 'shell', f));
const PX = sh('keo-cxpost.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1200) : '')); }
const note = (s) => console.log('NOTE ' + s);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];
const FUT = '2099-06-01T18:00:00+00:00';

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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});

// the lounge's controller is taken from its own layout call (see keo-lounge-about-ui-test.js)
const grab = (frame) => frame.evaluate(() => new Promise((res) => {
  const P = lively.identity.ConstellationLoungeController.prototype, o = P._layout;
  window.__lng = null;
  P._layout = function () { window.__lng = this; P._layout = o; return o.apply(this, arguments); };
  window.dispatchEvent(new Event('resize'));
  setTimeout(() => res(!!window.__lng), 400);
}));
// everything the panel draws: texts, pills, the gear, the Join pill (a kernel Button), the event card and what is in it
const readAll = (frame) => frame.evaluate(() => {
  const c = window.__lng; if (!c || !c._quickInfoBox) return null;
  const box = c._quickInfoBox, bb = box.renderContext().shapeNode.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const spanOf = (m) => m.renderContext().shapeNode.querySelector('span');
  const look = (m) => { const n = m.renderContext().shapeNode, sp = spanOf(m), cs = getComputedStyle(n), cp = sp ? getComputedStyle(sp) : null;
    return { text: m.textString, col: cp ? cp.color : '', fill: cs.backgroundColor, ring: cs.borderTopColor, tip: typeof m.toolTip === 'string' ? m.toolTip : '', rect: R(n), ink: sp ? R(sp) : null }; };
  const isCard = (m) => { if (isText(m) || !m.renderContext) return false; const cs = getComputedStyle(m.renderContext().shapeNode); return cs.borderTopWidth === '2px' && /232, 73, 126/.test(cs.borderTopColor) && (m.getExtent().x >= 150); };
  const cardM = box.submorphs.filter(isCard)[0] || null;
  const pills = box.submorphs.filter((m) => !isText(m) && m.submorphs && m.submorphs.some((s) => isText(s) && /^(Map|Wiki|Canvas)$/.test(s.textString)));
  const gear = box.submorphs.filter((m) => isText(m) && m.textString === 'settings')[0] || null;
  const join = box.submorphs.filter((m) => m instanceof lively.morphic.Button && m.label && m.label.textString === 'Join' || m instanceof lively.morphic.Button && m.label && m.label.textString === 'Joining\u2026')[0] || null;
  const texts = box.submorphs.filter((m) => isText(m) && m !== gear).map(look);
  const kids = cardM ? cardM.submorphs : [];
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom }, visibleW: c._quickInfoVisibleW(),
    texts, pills: pills.map((m) => ({ label: m.submorphs.filter(isText)[0].textString, tip: m.toolTip, rect: R(m.renderContext().shapeNode) })),
    gear: gear ? { tip: gear.toolTip, rect: R(gear.renderContext().shapeNode) } : null,
    join: join ? { label: join.label.textString, tip: join.toolTip, rect: R(join.renderContext().shapeNode), fill: getComputedStyle(join.renderContext().shapeNode).backgroundColor } : null,
    card: cardM ? { rect: R(cardM.renderContext().shapeNode), texts: kids.filter(isText).map(look) } : null,
    space: c._space ? JSON.parse(JSON.stringify(c._space)) : null, event: c._event === undefined ? 'undefined' : JSON.parse(JSON.stringify(c._event))
  };
});
const panelTexts = (P) => P.texts.map((t) => t.text);
const cardText = (P, re) => P && P.card && P.card.texts.filter((t) => re.test(t.text))[0];
const overlap = (a, b) => a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1;
// nothing lies over anything else, and nothing is outside the panel's visible part
const layoutProblem = (P) => {
  const L = P.texts.map((t) => ({ n: 'text ' + t.text.slice(0, 24), ...(t.ink || t.rect) })).concat(P.pills.map((x) => ({ n: 'pill ' + x.label, ...x.rect }))).concat(P.card ? [{ n: 'card', ...P.card.rect }] : [])
    .concat(P.gear ? [{ n: 'gear', ...P.gear.rect }] : []).concat(P.join ? [{ n: 'join', ...P.join.rect }] : []);
  for (let i = 0; i < L.length; i++) {
    const a = L[i];
    if (a.x < P.box.x - 1 || a.r > P.box.x + P.visibleW + 1 || a.y < P.box.y - 1 || a.b > P.box.b + 1) return ['outside', a.n, a];
    for (let j = i + 1; j < L.length; j++) if (overlap(a, L[j])) return ['overlap', a.n, L[j].n];
  }
  return null;
};
const dialogNote = (frame, winName, attr) => frame.evaluate(([w, a]) => {
  const ws = $world.submorphs.filter((m) => m.name === w), win = ws[ws.length - 1]; if (!win) return null;
  const n = win.renderContext().shapeNode.querySelector('[data-' + a.split('=')[0] + '=' + a.split('=')[1] + ']'); if (!n) return null;
  const cs = getComputedStyle(n), leaf = Array.from(n.querySelectorAll('*')).filter((e) => e.children.length === 0 && e.innerText && e.innerText.trim())[0]; return { text: n.innerText, fill: cs.backgroundColor, ring: cs.boxShadow, ink: leaf ? getComputedStyle(leaf).color : null };
}, [winName, attr]);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxpost.js', 'keo-cxlog.js', 'keo-cxstate.js', 'keo-cxview.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.existsSync(path.join(EXT, 'core', 'lively', 'identity', f)) ? fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8') : '';
  check('the package\'s kernel files hold the public panel (the Join pill, the public notes of both windows)', /joinDrawn/.test(K('ConstellationLounge.js')) && /isPrivate === false/.test(K('EditEventDialog.js')) && /isPrivate === false/.test(K('ConstellationAboutDialog.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'pn-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [], hostShaped = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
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
    const ask = async (yes) => { await waitQuestion(); const t = await page.$eval('#keo-confirm', (n) => n.innerText); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); return t; };
    const questionUp = async () => (await page.$('#keo-confirm:not([hidden])')) !== null;

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'pn-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception'), O = await F.makePerson('inception');
    const certs = {}; for (const p of [E, O]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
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
    const DESC = 'A place for people who garden on balconies and in borrowed yards. Swap seeds, ask what is wrong with your tomatoes, show what grew. Newcomers are welcome.';

    // garden: made by the page (its owner), open, not private
    let p1 = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes a constellation that is not private and owns it', r.ok && r.r.sealed === false, r);
    cxOf.garden = (await summary('garden')).cx;
    await send('garden', E, 'member-join', {});
    // meadow: Node's, open, with a description and an event in the clear, and a card so the lounge has something to open on
    await send('meadow', O, 'genesis', { name: 'meadow', host: H.host, policy: { join: 'open' } });
    await send('meadow', O, 'post', { kind: 'card', card: card('The meadow is open.', { title: 'Hello' }) });
    await send('meadow', O, 'post', PX.noteBody(PX.aboutOf({ text: DESC })));
    const mEv = await send('meadow', O, 'post', PX.noteBody(PX.eventOf({ title: 'Seed swap in the park', start: FUT, where: 'Corner of Elm and 4th' })));
    await send('meadow', E, 'member-join', {});
    await send('meadow', E, 'post', PX.noteBody(PX.rsvpOf({ event: mEv, what: 'going' })));
    // lodge: Node's, joined by invitation, with a description
    await send('lodge', O, 'genesis', { name: 'lodge', host: H.host, policy: { join: 'invite' } });
    await send('lodge', O, 'post', { kind: 'card', card: card('News for the lodge.', { title: 'Lodge news' }) });
    await send('lodge', O, 'post', PX.noteBody(PX.aboutOf({ text: 'Plant swaps and watering rotas for the shared greenhouse. Everybody may read; members are added by Olive.' })));
    await send('lodge', O, 'post', PX.noteBody(PX.eventOf({ title: 'Watering rota', start: FUT })));

    const openLounge = async (address) => {
      // the world's own move to a lounge; for an address that is not on the person's list the shell asks one plain question first
      frame.evaluate((ad) => window.keo.call('world.go', { kind: 'lounge', address: ad }, 60000).then(() => null, () => null), address).catch(() => null);
      const shown = await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 5000 }).then(() => true, () => false);
      if (shown) await page.click('#keo-confirm button[data-ans="yes"]');
      frame = await waitForWorld(page, 'lounge');
      await grab(frame);
      return frame;
    };
    const panel = (pred) => until(async () => { const p = await readAll(frame); return p && p.space && p.space.isPrivate === false && typeof p.space.about === 'string' && (!pred || pred(p)) ? p : null; }, 40000);

    // ---- D: the owner's panel ----------------------------------------------------------------------------------------------------------------------------
    phase = 'D';
    await openLounge(addr('garden'));
    let P = await panel();
    check('(setup) the lounge of garden opens with the fuller panel', !!P);
    check('garden, as its owner: the name, the host, "public · 2 members" and the creator line (olive is not the creator: the page is)', !!P && panelTexts(P).indexOf('c/garden') >= 0 && panelTexts(P).indexOf('on ' + H.host) >= 0 && panelTexts(P).indexOf('public · 2 members') >= 0 && panelTexts(P).some((t) => /^Created .*/.test(t)), P && panelTexts(P));
    check('the pills are Wiki and Canvas and NOT Map (a public postcard carries no location), both dimmed with "(coming soon)"', !!P && eq(P.pills.map((x) => x.label), ['Wiki', 'Canvas']) && P.pills.every((x) => /coming soon/.test(x.tip)), P && P.pills);
    check('nothing says "You are a member" or "You are not a member", and there is no Join', !!P && !panelTexts(P).some((t) => /You are (not )?a member/.test(t)) && P.join === null, P && [panelTexts(P), P.join]);
    check('the empty event card is drawn with its words and, for an owner, the plus; the gear is there with its tooltip', !!P && !!cardText(P, /^No events scheduled$/) && !!cardText(P, /^add$/) && !!P.gear && P.gear.tip === 'Constellation settings', P && [P.card && P.card.texts.map((t) => t.text), P.gear]);
    check('no text, pill, card, gear or button runs out of the panel or over another', !!P && layoutProblem(P) === null, P && layoutProblem(P));

    // the settings window: the note is AMBER and says Public
    await click(page, P.gear.rect, 'the gear');
    const about = await until(() => dialogNote(frame, 'IdentityConstellationAboutDialog', 'about=seal'), 20000);
    check('the gear opens "Constellation settings" whose note is AMBER and begins "Public." (not the blue "Sealed.")', !!about && /^Public\. Anybody who can reach this host can read this, and it cannot be taken back/.test(about.text) && /255, 244, 222/.test(about.fill) && !/Sealed/.test(about.text) && about.ink === 'rgb(138, 86, 10)', about);
    const aboutR = (sel) => rectOf(frame, (s) => { const ws = $world.submorphs.filter((m) => m.name === 'IdentityConstellationAboutDialog'); const w = ws[ws.length - 1]; return w ? w.renderContext().shapeNode.querySelector(s) : null; }, sel);
    await click(page, await aboutR('[data-about=text]'), 'the box');
    await page.keyboard.type(DESC);
    await sleep(300);
    const lenBefore = (await logOf('garden')).entries.length, pBefore = hostPosts().length;
    await click(page, await aboutR('[data-about=save]'), 'Save');
    const q1 = await ask(true);
    check('Save raises the shell\'s question, which says it is NOT sealed and public', /NOT sealed: garden is a public constellation/.test(q1) && /anybody who can reach that host can read them/.test(q1), q1);
    await until(async () => (await aboutR('[data-about=save]')) === null, 40000);
    check('a "Yes" sends ONE post, the host\'s log holds the words IN THE CLEAR, and the panel shows them', (await until(async () => (await logOf('garden')).entries.length === lenBefore + 1, 15000)) === true && hostPosts().length === pBefore + 1 &&
      JSON.stringify((await logOf('garden')).entries.slice(-1)[0].msg.hello.body) === JSON.stringify({ kind: 'note', note: { v: 1, kind: 'about', text: DESC } }), JSON.stringify((await logOf('garden')).entries.slice(-1)[0].msg.hello.body));
    P = await panel((p) => p.space.about === DESC);
    check('the description is drawn on the panel, in the lines of the description (grey, at most six)', !!P && P.texts.some((t) => t.text.replace(/\n/g, ' ') === DESC || t.text.replace(/\n/g, ' ').indexOf('A place for people who garden') === 0), P && panelTexts(P));
    await page.screenshot({ path: path.join(WORK, 'pn-1-owner.png') });

    // the event window: the same amber note
    P = await panel();
    await click(page, cardText(P, /^add$/).rect, 'the plus');
    const evNote = await until(() => dialogNote(frame, 'EditEventDialog', 'event=seal'), 20000);
    check('the plus opens "New Event" whose note is AMBER and begins "Public." and names the answers', !!evNote && /^Public\. Anybody who can reach this host can read this event and who answered, and it cannot be taken back: an older version stays in the log\./.test(evNote.text) && /255, 244, 222/.test(evNote.fill) && !/Sealed/.test(evNote.text) && evNote.ink === 'rgb(138, 86, 10)', evNote);
    await page.screenshot({ path: path.join(WORK, 'pn-2-eventwindow.png') });
    await frame.evaluate(() => { const ws = $world.submorphs.filter((m) => m.name === 'EditEventDialog'); ws.forEach((w) => w.remove()); });

    // an event through the shell (its question says NOT sealed); the card then shows it with the three answers, and a real click answers
    let pe = keoCall(frame, 'cx.eventset', { address: addr('garden'), title: 'Seed swap', start: FUT, where: 'Elm Street hall' });
    const q2 = await ask(true); r = await pe;
    check('(setup) an event is set through the shell; its question says NOT sealed', r.ok && /NOT sealed/.test(q2), [q2, r]);
    const gEv = r.ok ? r.r.id : null;
    await sleep(5500);
    await keoCall(frame, 'cx.feed', { address: addr('garden'), limit: 1 });
    await frame.evaluate(() => window.__lng._refreshSpace());
    P = await panel((p) => p.event && p.event.id === gEv);
    check('the card shows the event with the three answer buttons (the owner is a member), and the empty card is gone', !!P && !!cardText(P, /^Seed swap$/) && !!cardText(P, /^Going$/) && !!cardText(P, /^Maybe$/) && !!cardText(P, /^Can't go$/) && !cardText(P, /^No events scheduled$/), P && [P.event, P.card && P.card.texts.map((t) => t.text)]);
    check('...and the layout is clean', !!P && layoutProblem(P) === null, P && layoutProblem(P));
    const seqG = (await summary('garden')).seq;
    await click(page, cardText(P, /^Going$/).rect, 'Going');
    const q3 = await ask(true);
    check('a real click on Going raises the shell\'s question: NOT sealed, anybody who can reach the host can see who answered', /Answer events in /.test(q3) && /NOT sealed/.test(q3) && /see who you are and how you answered/.test(q3), q3);
    await until(async () => (await summary('garden')).seq === seqG + 1, 15000);
    const ansEntry = (await logOf('garden')).entries.slice(-1)[0].msg.hello;
    check('the host holds the answer in the clear, naming the event, by the page\'s identity', eq(ansEntry.body, { kind: 'note', note: { v: 1, kind: 'rsvp', event: gEv, what: 'going' } }) && ansEntry.did === DID, ansEntry.body);

    // ---- E: a visitor of an open constellation -----------------------------------------------------------------------------------------------------------------
    phase = 'E';
    await openLounge(addr('meadow'));
    P = await panel((p) => p.event && p.event !== 'undefined' && p.space.member === false);
    check('meadow, as somebody who is not a member: the description is drawn whole, the event card shows the event and the one person going and NO answer buttons', !!P && P.space.about === DESC && !!cardText(P, /^Seed swap in the park$/) && !cardText(P, /^(Going|Maybe|Can't go)$/) && P.event.attendeeCount === 1, P && [P.space, P.event, P.card && P.card.texts.map((t) => t.text)]);
    check('the panel says who began meadow, by the name the host gave that person (read from the host, whoever looks)', !!P && panelTexts(P).some((t) => /^Created .*\bby$|^Created .* by /.test(t)) && P.texts.some((t) => /^olive@\S+$/.test(t.text)), P && panelTexts(P));
    check('no sentence about being a member, the pills are Wiki and Canvas, no gear', !!P && !panelTexts(P).some((t) => /You are (not )?a member/.test(t)) && eq(P.pills.map((x) => x.label), ['Wiki', 'Canvas']) && P.gear === null, P && [panelTexts(P), P.pills.map((x) => x.label), P.gear]);
    const descT = P && P.texts.filter((t) => t.text.replace(/\n/g, ' ').indexOf('A place for people who garden') === 0)[0];
    check('the description keeps all its lines (nothing cut, no ellipsis) and lies above the Join pill', !!descT && descT.text.replace(/\n/g, ' ') === DESC && P.join && descT.rect.b <= P.join.rect.y + 1, descT && [descT.text, P.join && P.join.rect]);
    const jr = P && P.join;
    // the kernel button's node lies one pixel inside its 96 x 30 frame on every side (measured: 94 x 28 in the page), so the frame's right edge is 28 px and its bottom 10 px from the panel's
    check('the Join pill is green, 96 x 30 (its node 94 x 28 inside that frame), its frame\'s right edge level with the event card\'s and 10 px above the panel\'s bottom, with its tooltip', !!jr && jr.label === 'Join' && Math.abs(jr.rect.w - 94) < 1.5 && Math.abs(jr.rect.h - 28) < 1.5 && Math.abs((jr.rect.r + 1) - P.card.rect.r) < 2.5 && Math.abs(P.box.b - (jr.rect.b + 1) - 10) < 1.5 && jr.fill === 'rgb(47, 158, 91)' && /Become a member of this constellation so you can answer and post/.test(jr.tip), jr && [jr, P.card.rect.r, P.box.b]);
    check('no text, pill, card or button runs out of the panel or over another', !!P && layoutProblem(P) === null, P && layoutProblem(P));
    await page.screenshot({ path: path.join(WORK, 'pn-3-visitor.png') });
    await click(page, jr.rect, 'Join');
    let q4 = null, joiningLabel = null, redrawLabel = null;
    try { await waitQuestion(); joiningLabel = await until(async () => { const x = await readAll(frame); return x && x.join && x.join.label === 'Joining\u2026' ? x.join.label : null; }, 3000); await page.setViewportSize({ width: 1480, height: 900 }); await sleep(1200); await grab(frame); redrawLabel = await until(async () => { const x = await readAll(frame); return x && x.join && x.join.label === 'Joining\u2026' ? x.join.label : null; }, 3000); await page.setViewportSize({ width: 1500, height: 900 }); await sleep(800); await grab(frame); q4 = await ask(false); } catch (e) { q4 = null; }
    check('a real click on Join raises the shell\'s question (it names the constellation)', !!q4 && /Join the constellation/.test(q4) && q4.indexOf(addr('meadow')) >= 0, q4);
    check('while the question is open the pill reads "Joining\u2026", and still does when the panel is drawn again (the window made a little narrower)', joiningLabel === 'Joining\u2026' && redrawLabel === 'Joining\u2026', [joiningLabel, redrawLabel]);
    P = await until(async () => { const x = await readAll(frame); return x && x.texts.some((t) => /^Not joined: it was not confirmed/.test(t.text)) ? x : null; }, 15000);
    const sent = P && P.texts.filter((t) => /^Not joined/.test(t.text))[0];
    check('a "No" says so on the last row in red, the Join pill is still there, and nothing was sent', !!P && !!P.join && /176, 42, 55/.test(sent.col) && sent.rect.y > P.card.rect.b - 1 && (await summary('meadow')).members === 2 && layoutProblem(P) === null, P && [sent, P.join, layoutProblem(P)]);
    await sleep(11000);
    await click(page, P.join.rect, 'Join again');
    await ask(true);
    P = await panel((p) => p.space.member === true && p.join === null);
    check('a "Yes" makes the person a member: the pill and the sentence are gone and "public · 3 members" says so', !!P && panelTexts(P).indexOf('public · 3 members') >= 0 && !panelTexts(P).some((t) => /^Not joined/.test(t)) && (await summary('meadow')).members === 3, P && panelTexts(P));
    check('...and the event card now has the three answer buttons', !!P && !!cardText(P, /^Going$/) && !!cardText(P, /^Maybe$/) && !!cardText(P, /^Can't go$/), P && P.card && P.card.texts.map((t) => t.text));
    await page.screenshot({ path: path.join(WORK, 'pn-4-joined.png') });

    // ---- F: a visitor of a constellation joined by invitation ------------------------------------------------------------------------------------------------------
    phase = 'F';
    await openLounge(addr('lodge'));
    P = await panel((p) => p.space.member === false && p.event !== 'undefined');
    const inv = P && P.texts.filter((t) => /You are not a member|constellation is joined|admin to add you|invitation/.test(t.text));
    check('lodge: no Join pill and no Join button anywhere', !!P && P.join === null && !panelTexts(P).some((t) => t === 'Join'), P && [P.join, panelTexts(P)]);
    check('one grey sentence (on up to three rows) says the person is not a member, that it is joined by invitation and to ask an owner or an admin; nothing is cut with an ellipsis', !!P && inv.length >= 1 && inv.length <= 3 && /You are not a member, so you cannot post here\. This constellation is joined by invitation: ask an owner or an admin to add you\./.test(inv.map((t) => t.text).join(' ')) &&
      inv.every((t) => /110, 110, 118/.test(t.col) && !/\u2026$/.test(t.text)), inv);
    check('the event card shows "Watering rota" with no answer buttons, the description is drawn, and the layout is clean', !!P && !!cardText(P, /^Watering rota$/) && !cardText(P, /^(Going|Maybe|Can't go)$/) && P.space.about.indexOf('Plant swaps') === 0 && layoutProblem(P) === null, P && [layoutProblem(P), P.card && P.card.texts.map((t) => t.text)]);
    await page.screenshot({ path: path.join(WORK, 'pn-5-invitation.png') });
    // a wide window: the sentence has a row of its own wide enough for all of it, so it is drawn on ONE row (at 1500 px it does not fit and is wrapped, above)
    await page.setViewportSize({ width: 1900, height: 900 });
    await sleep(1500);
    await grab(frame);
    const Xw = await until(async () => { const x = await readAll(frame); return x && x.space && x.space.member === false && x.space.isPrivate === false ? x : null; }, 15000);
    const invW = Xw && Xw.texts.filter((t) => /You are not a member|admin to add you|invitation/.test(t.text));
    check('lodge at 1900 px: the whole sentence is on ONE row and the layout is clean', !!Xw && invW.length === 1 && /admin to add you\.$/.test(invW[0].text) && layoutProblem(Xw) === null, Xw && [invW, layoutProblem(Xw), Math.round(Xw.visibleW)]);
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(800);

    // ---- G: four window widths, for the open visitor and the invitation visitor -------------------------------------------------------------------------------------------
    phase = 'G';
    const sizes = [1500, 1200, 1000, 900];
    for (const [name, tag] of [['lodge', 'invitation'], ['garden', 'owner']]) {
      if (name === 'garden') { await openLounge(addr('garden')); await panel(); }
      for (const w of sizes) {
        await page.setViewportSize({ width: w, height: 900 });
        await sleep(1200);
        await grab(frame);
        const X = await until(async () => { const x = await readAll(frame); return x && x.space && x.space.isPrivate === false ? x : null; }, 15000);
        check(tag + ' at ' + w + ' px: the panel\'s visible part is ' + (X && Math.round(X.visibleW)) + ' px and nothing runs out of it or over anything else', !!X && layoutProblem(X) === null, X && layoutProblem(X));
      }
      await page.setViewportSize({ width: 1500, height: 900 });
      await sleep(800);
    }
    // the open visitor's Join pill at the narrowest width (the page is a member of meadow now, so a stand-in: a space with member false drawn in place)
    await openLounge(addr('meadow'));
    await panel();
    await page.setViewportSize({ width: 900, height: 900 });
    await sleep(1200);
    await grab(frame);
    await frame.evaluate(() => { const c = window.__lng; c._space = Object.assign({}, c._space, { member: false, manage: false }); c._renderQuickInfo(); });
    const X2 = await readAll(frame);
    check('STAND-IN (the page is a member of meadow, so the space is changed in place): an open visitor at 900 px has the Join pill inside the panel and clear of the card, the description and the words', !!X2 && !!X2.join && layoutProblem(X2) === null, X2 && [layoutProblem(X2), X2.join && X2.join.rect]);
    // STAND-INS, same way, at 900 and at 700 px (no event card is drawn at 700): a description of six lines, and a long sentence of the shell's after a refused Join, each beside the Join pill
    const LONG = ['Seeds, soil and swaps: a place for people who garden.', 'Bring cuttings on the first Saturday of the month.', 'Ask what is wrong with your tomatoes and show what grew.', 'Newcomers are welcome, and so are people who only look.', 'Balconies, borrowed yards, windowsills and allotments.', 'Be kind about everybody\'s slugs.'].join('\n');
    const LONGNOTE = 'Not joined: joining needs a name on a host, and this webputer holds none yet, so claim one in the Constellations window first and try again.';
    for (const w of [900, 700]) {
      await page.setViewportSize({ width: w, height: 900 });
      await sleep(1200);
      await grab(frame);
      await frame.evaluate((t) => { const c = window.__lng; c._space = Object.assign({}, c._space, { member: false, manage: false, about: t }); c._joinNote = ''; c._renderQuickInfo(); }, LONG);
      const X3 = await readAll(frame);
      check('STAND-IN: an open visitor at ' + w + ' px with a description of six lines: every line lies clear of the Join pill, the card and the words', !!X3 && !!X3.join && X3.texts.some((t) => /Seeds, soil and swaps/.test(t.text)) && layoutProblem(X3) === null, X3 && [layoutProblem(X3), X3.join && X3.join.rect]);
      await frame.evaluate((t) => { const c = window.__lng; c._joinNote = t; c._renderQuickInfo(); }, LONGNOTE);
      const X4 = await readAll(frame);
      await page.screenshot({ path: path.join(WORK, 'pn-6-standin-' + w + '.png') });
      check('STAND-IN: at ' + w + ' px a long sentence of the shell\'s after a refused Join lies clear of the Join pill and of the card, and is drawn', !!X4 && !!X4.join && X4.texts.some((t) => /^Not joined:/.test(t.text)) && layoutProblem(X4) === null, X4 && [layoutProblem(X4), X4.texts.filter((t) => /^Not joined/.test(t.text)).map((t) => t.rect)]);
    }
    // every length of sentence from 40 to 124 characters (in steps of 4) at 1500 px: one of them is as long as the room beside the Join pill allows and one is as long as the row would be without the pill
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(1200);
    await grab(frame);
    const sweep = [];
    for (let n = 40; n <= 124; n += 4) {
      const txt = ('Not joined: ' + 'no name on a host yet, claim one first and try again. '.repeat(3)).slice(0, n).trim();
      await frame.evaluate((a) => { const c = window.__lng; c._space = Object.assign({}, c._space, { member: false, manage: false, about: a[0] }); c._joinNote = a[1]; c._renderQuickInfo(); }, [LONG, txt]);
      const Xs = await readAll(frame), prob = Xs && Xs.join ? layoutProblem(Xs) : 'no pill';
      if (prob !== null) sweep.push([n, prob]);
    }
    check('STAND-IN: sentences of every length from 40 to 124 characters, after a refused Join, never run under the Join pill, the card or the description', sweep.length === 0, sweep);
    await frame.evaluate(() => { const c = window.__lng; c._joinNote = ''; });

    phase = 'Z';
    check('no request of the world frame to a host, and nothing left the shell page but to the test\'s own hosts', hostShaped.length === 0 && outside.every((x) => /^(GET|POST|OPTIONS) https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(x)), [hostShaped, outside.filter((x) => !/^(GET|POST|OPTIONS) https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(x)).slice(0, 5)]);
    check('no page error', errors.filter((e) => /PAGEERROR/.test(e)).length === 0, errors.filter((e) => /PAGEERROR/.test(e)));
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
