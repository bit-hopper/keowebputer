// THE NEXT EVENT on the QUICK INFO PANEL of a PRIVATE constellation read on this device, slice (b): the event card (kernel ConstellationLounge local mode: `_renderEventCard`,
// `_renderEmptyEventCard`, `_respondToEventLocal`, `_openEventDialog`, `_cleanEvent`), the event window (kernel EditEventDialog `openLocal`), LocalIdentity `cxEventSet` and `cxRsvp`,
// over the shell's cx.feed `event` and its ops cx.eventset and cx.rsvp, by REAL clicks, real typing and a real mouse, against a REAL keo-server host started on a loopback port by this
// test (the host's own code, from the sibling repository) and a virtual authenticator, with other people made in Node. The card's look is the hosted panel's own (its numbers are
// read from the kernel, not redrawn); the mock of what the hosted panel does not have (the window's sealed note, the amber line and the Remove button) is
// research/constellation-panel/events.html in this repository (private, not published); the owner had NOT seen it when this was built.
//
// What it shows: the package holds the code; an owner (the page, in ring, with a member emma) sees "No events scheduled" with the plus, the pills keep clear of it; the plus opens "New
// Event" (title, a little calendar, the time, the place, the sealed note, Save, and no Remove); a title left empty and a time that is not HH:MM are refused inside the window with no
// question; a time that has already passed is refused in the shell's words inside the window with no question; a good event asks the shell's question (its words), a "No" keeps the
// window and the words and says so, a "Yes" closes the window, sends ONE sealed post (the host's log holds none of its words; Node opens it with another member's key to exactly the
// event) and the card shows the title (green), the time in the event's own offset (orange), the place (grey), the people going as pictures, "N maybe", the three answers and, for an
// owner, the pencil; a real click on an answer asks the shell the first time in the constellation (a "No" says so in amber beside the card and changes nothing), a "Yes" sends ONE sealed
// answer and the card shows it (the answer pink, "1 maybe"), the next answer asks nothing, the answer already held is not sent again, somebody else's answer (made in Node) is counted
// after the next read, an answer by a person who has left is not; an edit by the pencil keeps the answers and says so in the question; Remove event is a red question, a "No" sends
// nothing, a "Yes" empties the card again; a member (grove) has the answers and no plus or pencil and cannot set an event; an ordinary member's own event is ignored; an admin (copse) has
// the plus; a public constellation has no card; the panel at 1100, 900 and 700 px wide keeps everything inside it and over nothing; no request of the world frame to a host; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-event-ui-test.js <repo root> <package folder, built as it is with the kernel files> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. A declined question is not asked again for ten seconds, so the run takes several minutes.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a headed run, real host names, the "+N Others" label with real people (it is drawn once from a
// stand-in event the test puts into the lounge, because five people going would need five identities), a card for an event whose time passes while the lounge is open (the card stays
// until the next read: nothing polls), a window under 700 px, a keyboard-only walk (the answers and the pencil take a press only), a person's eyes beyond my reading of screenshots.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-event-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), PX = sh('keo-cxpost.js'), cl = sh('keo-cxlog.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1400) : '')); }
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
const EV_WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "EditEventDialog"); return ws[ws.length - 1] || null; })()';
const evRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w ? w.renderContext().shapeNode.querySelector(s.sel) : null; }, { win: EV_WIN, sel });
const evMorphRect = (frame, pickSrc, arg) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); const c = w && w.get('eventContent'); if (!c) return null; return (new Function('c', 'a', 'return (' + s.pick + ')(c, a)'))(c, s.arg); }, { win: EV_WIN, pick: pickSrc, arg });
const evField = (frame, name) => evMorphRect(frame, '(c, n) => c.get(n)', name);
const evInfo = (frame) => frame.evaluate((src) => { const w = (new Function('return ' + src))(); if (!w) return null; const c = w.get('eventContent'); const f = (n) => { const m = c && c.get(n); return m ? m.textString : null; };
  const texts = c.submorphs.filter((m) => typeof m.textString === 'string').map((m) => m.textString);
  const q = (s) => { const n = w.renderContext().shapeNode.querySelector(s); return n ? n.innerText : null; };
  return { title: w.getTitle ? w.getTitle() : '', text: w.renderContext().shapeNode.innerText, fTitle: f('eedTitle'), fTime: f('eedTime'), fWhere: f('eedLocation'), seal: q('[data-event=seal]'), note: q('[data-event=note]'), hasRemove: !!w.renderContext().shapeNode.querySelector('[data-event=remove]'),
    save: q('[data-event=save]'), remove: q('[data-event=remove]'), texts, rect: (() => { const b = w.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; })() }; }, EV_WIN);
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});

// the event's time in the words the card uses, made here with the platform's own weekday and month names and the offset the browser's zone has, not with the kernel's code
const pad2 = (n) => (n < 10 ? '0' : '') + n;
function startOf(d) { const off = -d.getTimezoneOffset(), a = Math.abs(off); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':00' + (off >= 0 ? '+' : '-') + pad2(Math.floor(a / 60)) + ':' + pad2(a % 60); }
function wordsOf(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):\d{2}([+-])(\d{2}):(\d{2})$/.exec(iso); if (!m) return iso;
  const wd = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const mon = new Date(Date.UTC(+m[1], +m[2] - 1, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).replace('Sep', 'Sept');
  const h = +m[4], h12 = h % 12 || 12;
  return wd + ', ' + mon + ' ' + (+m[3]) + ', ' + m[1] + ' at ' + h12 + (m[5] !== '00' ? ':' + m[5] : '') + ' ' + (h >= 12 ? 'PM' : 'AM') + ' ' + m[6] + m[7] + (m[8] !== '00' ? ':' + m[8] : '');
}
const DESC = 'Seedswap regulars bring cuttings, jars and labels and leave with something new to grow; newcomers are welcome and nobody is expected to know the names of things.';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// The lounge's controller is not kept anywhere, so it is taken the one way the page itself hands it out: its own layout runs on every window resize, and a wrapper of the layout
// (for that one call) writes `this` down. Only what the world frame holds, not a change to what the code does.
const grab = (frame) => frame.evaluate(() => new Promise((res) => {
  const P = lively.identity.ConstellationLoungeController.prototype, o = P._layout;
  window.__lng = null;
  P._layout = function () { window.__lng = this; P._layout = o; return o.apply(this, arguments); };
  window.dispatchEvent(new Event('resize'));
  setTimeout(() => res(!!window.__lng), 400);
}));
// what the quick info panel shows: the panel's own texts, pills and gear; the event card (its texts with colour, weight, size and ink, its pictures, its answers); the shell's `space` and `event`
const readAll = (frame) => frame.evaluate(() => {
  const c = window.__lng; if (!c || !c._quickInfoBox) return null;
  const box = c._quickInfoBox, bb = box.renderContext().shapeNode.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const spanOf = (m) => m.renderContext().shapeNode.querySelector('span');
  const look = (m) => { const n = m.renderContext().shapeNode, sp = spanOf(m), cs = getComputedStyle(n), cp = sp ? getComputedStyle(sp) : null;
    return { text: m.textString, col: cp ? cp.color : '', weight: cp ? cp.fontWeight : '', size: cp ? cp.fontSize : '', fill: cs.backgroundColor, ring: cs.borderTopColor, tip: typeof m.toolTip === 'string' ? m.toolTip : '', hand: cs.cursor, rect: R(n), ink: sp ? R(sp) : null, ignored: m.eventsAreIgnored === true }; };
  const isCard = (m) => { if (isText(m) || !m.renderContext) return false; const cs = getComputedStyle(m.renderContext().shapeNode); return cs.borderTopWidth === '2px' && /232, 73, 126/.test(cs.borderTopColor) && (m.getExtent().x >= 150); };
  const cardM = box.submorphs.filter(isCard)[0] || null;
  const pills = box.submorphs.filter((m) => !isText(m) && m.submorphs && m.submorphs.some((s) => isText(s) && /^(Map|Wiki|Canvas)$/.test(s.textString)));
  const gear = box.submorphs.filter((m) => isText(m) && m.textString === 'settings')[0] || null;
  const texts = box.submorphs.filter((m) => isText(m) && m !== gear).map(look);
  const kids = cardM ? cardM.submorphs : [];
  const cardTexts = kids.filter(isText).map(look);
  const images = kids.filter((m) => typeof m.setImageURL === 'function').map((m) => R(m.renderContext().shapeNode));
  const visibleW = c._quickInfoVisibleW();
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom }, visibleW,
    texts, pills: pills.map((m) => ({ label: m.submorphs.filter(isText)[0].textString, tip: m.toolTip, fill: getComputedStyle(m.renderContext().shapeNode).backgroundColor, rect: R(m.renderContext().shapeNode) })),
    gear: gear ? { tip: gear.toolTip, rect: R(gear.renderContext().shapeNode) } : null,
    card: cardM ? { rect: R(cardM.renderContext().shapeNode), texts: cardTexts, images, ring: getComputedStyle(cardM.renderContext().shapeNode).borderTopColor, radius: getComputedStyle(cardM.renderContext().shapeNode).borderTopLeftRadius } : null,
    space: c._space ? JSON.parse(JSON.stringify(c._space)) : null, event: c._event === undefined ? 'undefined' : JSON.parse(JSON.stringify(c._event)), busy: c._eventBusy, enote: c._eventNote,
  };
});
const cardText = (P, re) => P && P.card && P.card.texts.filter((t) => re.test(t.text))[0];
const panelTexts = (P) => P.texts.map((t) => t.text);
const inside = (P) => P.texts.every((t) => { const g = t.ink || t.rect; return g.x >= P.box.x - 1 && g.r <= P.box.r + 1 && g.y >= P.box.y - 1 && g.b <= P.box.b + 1; }) && P.pills.every((x) => x.rect.r <= P.box.r && x.rect.b <= P.box.b) && (!P.card || (P.card.rect.x >= P.box.x && P.card.rect.r <= P.box.x + P.visibleW && P.card.rect.b <= P.box.b && P.card.rect.y >= P.box.y));
const apart = (P) => {
  const L = P.texts.map((t) => ({ n: 'text ' + t.text.slice(0, 20), ...(t.ink || t.rect) })).concat(P.pills.map((x) => ({ n: 'pill ' + x.label, ...x.rect }))).concat(P.card ? [{ n: 'card', ...P.card.rect }] : []).concat(P.gear ? [{ n: 'gear', ...P.gear.rect }] : []);
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1) return [a.n, b.n, a, b]; }
  return null;
};
// inside the card: no text or picture runs out of its border and no two of them overlap (the pills of the answers and the words above them are apart)
const cardClean = (P) => { if (!P || !P.card) return false; const C = P.card.rect; const L = P.card.texts.map((t) => ({ n: t.text.slice(0, 16), ...(t.ink && /^(Going|Maybe|Can't go)$/.test(t.text) ? t.rect : (t.ink || t.rect)) })).concat(P.card.images.map((i) => ({ n: 'picture', ...i })));
  for (const a of L) if (a.x < C.x - 1 || a.r > C.r + 1 || a.y < C.y - 1 || a.b > C.b + 1) return ['out', a, C];
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (a.n === 'picture' && b.n === 'picture') continue; if (a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1) return ['over', a, b]; }   // (the people going are drawn overlapping on purpose: 26 px wide, 18 apart)
  return null; };
// what the card's own border cuts off (the hosted card clips its content at its border; at its 160 px least width the date and the third button are cut): the texts whose words run past its right edge
const cardCuts = (P) => P && P.card ? P.card.texts.filter((t) => t.ink && t.ink.r > P.card.rect.r - 2 && !/^(Going|Maybe|Can't go)$/.test(t.text)).map((t) => t.text).concat(P.card.texts.filter((t) => /^(Going|Maybe|Can't go)$/.test(t.text) && t.rect.r > P.card.rect.r - 2).map((t) => t.text + ' (button)')) : [];

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxpost.js', 'keo-cxview.js', 'keo-cxlog.js', 'keo-hostclient.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.existsSync(path.join(EXT, 'core', 'lively', 'identity', f)) ? fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8') : '';
  check('the package\'s lounge holds the event card\'s local gates and answer, its dialog holds the local mode and its identity wrapper holds cxEventSet and cxRsvp',
    /_respondToEventLocal/.test(K('ConstellationLounge.js')) && /_eventCanEdit/.test(K('ConstellationLounge.js')) && /openLocal/.test(K('EditEventDialog.js')) && /_saveLocal/.test(K('EditEventDialog.js')) && /cxEventSet/.test(K('LocalIdentity.js')) && /cxRsvp/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'evt-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com\/iframe_api/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    // a question that does not come is a NAMED failure (and the run then stops, as it cannot go on): otherwise a shell that refuses in words before asking is seen only as a timeout
    const waitQuestion = async (what) => { await page.bringToFront(); try { await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); } catch (e) { const st = await frame.evaluate(() => { const c = window.__lng; return c ? { busy: c._eventBusy, note: c._eventNote, ev: c._event && c._event.id, myRsvp: c._event && c._event.myRsvp } : null; }).catch((x) => String(x)); check('the shell\'s question came up' + (what ? ' for ' + what : ''), false, ['no question within 30 s', st]); throw e; } };
    const ask = async (yes) => { await waitQuestion(); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const questionUp = async () => (await page.$('#keo-confirm:not([hidden])')) !== null;
    const questionText = async () => page.evaluate(() => { const q = document.querySelector('#keo-confirm'); return q ? q.innerText.replace(/\s+/g, ' ') : ''; });
    const questionYes = async () => page.evaluate(() => { const b = document.querySelector('#keo-confirm button[data-ans="yes"]'); return b ? { label: b.textContent, cls: b.className } : null; });
    const NOWAIT = 10700;    // the shell does not ask the same thing again within ten seconds of a "No"

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Organiser' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);
    const proof = await inPage(page, () => window.keoIdentity.deviceProof().then((p) => ({ did: p.did, inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = proof.ok && await kd.verifyLog({ inception: proof.r.inception, sigs: proof.r.sigs, events: proof.r.events }, DID);
    const Q = { did: DID, state: verified && verified.state };
    check('(setup) the page\'s identity publishes a mail key in its own log (read by Node, which will seal to it)', !!(verified && verified.ok && Q.state.encryption && Q.state.encryption.key), verified && verified.error);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'evt-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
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
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json());
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);
    const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
    const keyFor = async (name, P, n) => {
      const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet });
      if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error);
      const e = rr.reader.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr.reader, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    // the sealed events and answers of a constellation as a member's device opens them, in the log's order: [{ author?, event | rsvp }]
    const eventsIn = async (name, key, n, authors) => {
      const out = [];
      for (const e of (await logOf(name)).entries) {
        const body = e.msg && e.msg.hello && e.msg.hello.body;
        if (!body || body.kind !== 'sealed') continue;
        for (const a of authors) {
          try { const o = await PX.openAny(body, key, { space: cxOf[name], author: a, epoch: n }); if (o && (o.event || o.rsvp)) { out.push(Object.assign({ author: a }, o)); break; } } catch (x) { /* another author, kind or key */ }
        }
      }
      return out;
    };
    const nodeEvent = (name, P, key, n, ev) => PX.sealEvent(key, { space: cxOf[name], epoch: n, author: P.did }, ev).then((body) => send(name, P, 'post', body));
    const nodeRsvp = (name, P, key, n, r) => PX.sealRsvp(key, { space: cxOf[name], epoch: n, author: P.did }, r).then((body) => send(name, P, 'post', body));
    for (const [P, nm] of [[E, 'emma'], [O, 'olive']]) {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-host-claim', aud: origin, name: nm }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the name ' + nm + ': ' + JSON.stringify(jj));
    }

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
    // an EVENT written by an ordinary MEMBER before the owner's: the host takes it and every reader ignores it
    await nodeEvent('ring', E, eKey2, 2, { title: 'MEMBER EVENT', start: startOf(new Date(Date.now() + 40 * 86400000)) });

    // ---- D: the empty card for an owner ----------------------------------------------------------------------------------------------------------------------------------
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
    let P = await until(async () => { const p = await readAll(frame); return p && p.space && p.space.isPrivate === true && p.event !== 'undefined' && p.pills.length && p.card ? p : null; }, 40000);
    if (!P) { note('panel: ' + JSON.stringify(await readAll(frame)).slice(0, 1800)); await page.screenshot({ path: path.join(WORK, 'evt-fail-ring.png') }); }
    check('the shell says there is no next event (null), not that it knows nothing of events, although a member wrote an event: a member\'s event is ignored', !!P && P.event === null, P && P.event);
    check('an empty card is drawn: pink ring 2 px, 12 px corners, "No events scheduled", the calendar glyph and, for an owner, the plus with its tooltip "Add event"', !!P && !!P.card && /232, 73, 126/.test(P.card.ring) && P.card.radius === '12px' && !!cardText(P, /^No events scheduled$/) && !!cardText(P, /^calendar_month$/) && !!cardText(P, /^add$/) && cardText(P, /^add$/).tip === 'Add event' && cardText(P, /^add$/).hand === 'pointer', P && P.card);
    check('the empty card is 300 wide and 160 high, its right edge 28 px inside the visible panel, its top 28 px under the banner (130), and it lies inside the panel', !!P && P.card && Math.abs(P.card.rect.w - 300) <= 2 && Math.abs(P.card.rect.h - 160) <= 2 && Math.abs(P.card.rect.r - (P.box.x + P.visibleW - 28)) <= 2 && Math.abs(P.card.rect.y - (P.box.y + 158)) <= 2 && inside(P), P && [P.card && P.card.rect, P.box, P.visibleW]);
    note('pills drawn beside the empty card at 1500 px: ' + (P ? P.pills.map((x) => x.label).join(', ') : '?'));
    check('the pills that are drawn are the first of Map, Wiki, Canvas (the ones that do not fit are left out, last first), each ends at least 16 px before the card\'s left edge, and nothing lies over anything', !!P && P.pills.length >= 2 && eq(P.pills.map((x) => x.label), ['Map', 'Wiki', 'Canvas'].slice(0, P.pills.length)) && P.pills.every((x) => x.rect.r + 16 <= P.card.rect.x + 1) && apart(P) === null, P && [P.pills.map((x) => [x.label, x.rect.r]), P.card.rect.x, apart(P)]);
    check('the plus lies in the card\'s top right corner, the calendar glyph and the words are centred in the card and nothing runs out of it', !!P && cardClean(P) === null && (() => { const a = cardText(P, /^add$/).rect, C = P.card.rect; return a.r <= C.r - 2 && a.y <= C.y + 12 && a.x >= C.x + C.w - 40; })(), P && [cardClean(P), P.card.texts.map((t) => [t.text, t.rect])]);
    check('reading it asked no question, wrote nothing to the host and the world frame asked no host', !(await questionUp()) && hostPosts().length === posts0 && worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [hostPosts().slice(posts0), worldSide.slice(n0), hostShaped]);
    await page.screenshot({ path: path.join(WORK, 'evt-1-empty.png') });

    // ---- E: the event window: what the window itself refuses, and what the shell refuses -------------------------------------------------------------------------------------
    phase = 'E';
    await click(page, cardText(P, /^add$/).rect, 'the plus');
    const saveR = await until(() => evRect(frame, '[data-event=save]'), 20000);
    let W = await evInfo(frame);
    check('a real click on the plus opens "New Event": the Title, the calendar with its month, the Time, the Location, the blue note that it is sealed, Save, and NO Remove button', !!saveR && !!W && W.title === 'New Event' && /Title/.test(W.text) && /Starts at/.test(W.text) && /Time \(24h HH:MM\)/.test(W.text) && /Location \(optional\)/.test(W.text) && /^Sealed\. Only people in this constellation can read this event and who answered\. The host sees that something changed, not what\.$/.test((W.seal || '').replace(/\s+/g, ' ')) && !W.hasRemove && W.save === 'Save', W);
    check('the fields start as the hosted window starts them: an empty title, the time now (HH:MM), an empty place, and no sentence yet', !!W && W.fTitle === '' && /^\d\d:\d\d$/.test(W.fTime) && W.fWhere === '' && W.note === null, W);
    await page.screenshot({ path: path.join(WORK, 'evt-2-new-window.png') });
    // Save with no title: said in the window, no question, nothing sent
    await click(page, saveR, 'Save (no title)');
    W = await until(async () => { const w = await evInfo(frame); return w && w.note ? w : null; }, 8000);
    check('Save with no title says "Title is required." in the amber box inside the window, and asks the shell nothing', !!W && /^Title is required\.$/.test(W.note.trim()) && !(await questionUp()) && hostPosts().length === posts0, W && W.note);
    // a time that is not HH:MM
    await click(page, await evField(frame, 'eedTitle'), 'the title');
    await page.keyboard.type('Seed swap in the park', { delay: 10 });
    await click(page, await evField(frame, 'eedTime'), 'the time');
    await page.keyboard.press('Control+A'); await page.keyboard.type('25:00');
    await click(page, await evRect(frame, '[data-event=save]'), 'Save (bad time)');
    W = await until(async () => { const w = await evInfo(frame); return w && w.note && /24-hour/.test(w.note) ? w : null; }, 8000);
    check('typed words survive the window being drawn again, and a time of 25:00 is refused in the window: "Time must be in 24-hour HH:MM format, for example 18:00."', !!W && W.fTitle === 'Seed swap in the park' && W.fTime === '25:00' && /^Time must be in 24-hour HH:MM format, for example 18:00\.$/.test(W.note.trim()) && !(await questionUp()) && hostPosts().length === posts0, W && [W.fTitle, W.fTime, W.note]);
    // the date picked by real clicks two months ahead, and the place
    const nowD = new Date();
    const calMonth = () => frame.evaluate((src) => { const w = (new Function('return ' + src))(); const c = w.get('eventContent'); const t = c.submorphs.concat(...c.submorphs.map((m) => m.submorphs || [])).filter((m) => typeof m.textString === 'string'); const mon = t.filter((m) => /^[A-Z][a-z]+ \d{4}$/.test(m.textString))[0], sel = t.filter((m) => /^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(m.textString))[0]; return { month: mon && mon.textString, selected: sel && sel.textString }; }, EV_WIN);
    const chev = (glyph) => evMorphRect(frame, '(c, g) => { const all = c.submorphs.concat.apply(c.submorphs, c.submorphs.map((m) => m.submorphs || [])); return all.filter((m) => m.textString === g)[0]; }', glyph);
    const dayCell = (day) => evMorphRect(frame, '(c, d) => { const cal = c.submorphs.filter((m) => m.submorphs && m.submorphs.length > 30)[0]; if (!cal) return null; const hits = cal.submorphs.filter((m) => m.submorphs && m.submorphs.length === 1 && m.submorphs[0].textString === String(d)); const grey = (m) => { const sp = m.submorphs[0].renderContext().shapeNode.querySelector("span"); return !!sp && getComputedStyle(sp).color === "rgb(180, 180, 180)"; }; return hits.filter((m) => !grey(m))[0] || null; }', day);
    const m0 = await calMonth();
    check('the little calendar starts on this month and the selected day is today', !!m0 && m0.month === MONTHS[nowD.getMonth()] + ' ' + nowD.getFullYear() && m0.selected === MONTHS[nowD.getMonth()] + ' ' + nowD.getDate() + ', ' + nowD.getFullYear(), m0);
    await click(page, await chev('chevron_right'), 'next month'); await sleep(300);
    await click(page, await chev('chevron_right'), 'next month'); await sleep(300);
    const tgt = new Date(nowD.getFullYear(), nowD.getMonth() + 2, 15, 18, 30);
    await click(page, await dayCell(15), 'day 15'); await sleep(300);
    const m1 = await calMonth(); W = await evInfo(frame);
    check('two presses on the next-month arrow and one on the 15th select it, and the words typed before (title and the bad time) are still in their fields', !!m1 && m1.month === MONTHS[tgt.getMonth()] + ' ' + tgt.getFullYear() && m1.selected === MONTHS[tgt.getMonth()] + ' 15, ' + tgt.getFullYear() && W.fTitle === 'Seed swap in the park' && W.fTime === '25:00', [m1, W && [W.fTitle, W.fTime]]);
    await click(page, await evField(frame, 'eedTime'), 'the time'); await page.keyboard.press('Control+A'); await page.keyboard.type('18:30');
    await click(page, await evField(frame, 'eedLocation'), 'the place'); await page.keyboard.type('Corner of Elm and 4th', { delay: 10 });
    const START1 = startOf(tgt), WORDS1 = wordsOf(START1);
    // a time that has passed is refused by the SHELL, in words, before its question: today at 00:00 (which has always passed but for the first minute of the day)
    // (the calendar shows the month two ahead, so step back to this month by two presses and pick today)
    await click(page, await chev('chevron_left'), 'previous month'); await sleep(250);
    await click(page, await chev('chevron_left'), 'previous month'); await sleep(250);
    await click(page, await dayCell(nowD.getDate()), 'today'); await sleep(250);
    await click(page, await evField(frame, 'eedTime'), 'the time'); await page.keyboard.press('Control+A'); await page.keyboard.type('00:00');
    const backN = hostPosts().length;
    await click(page, await evRect(frame, '[data-event=save]'), 'Save (past)');
    W = await until(async () => { const w = await evInfo(frame); return w && w.note && /already passed/.test(w.note) ? w : null; }, 15000);
    const pastOk = nowD.getHours() === 0 && nowD.getMinutes() === 0;
    check('a time that has already passed (today at 00:00) is refused in the shell\'s words in the window: "That time has already passed. Choose a time that is still to come.", before any question' + (pastOk ? ' (skipped in the first minute of the day)' : ''), pastOk || (!!W && /^That time has already passed\. Choose a time that is still to come\.$/.test(W.note.trim()) && !(await questionUp()) && hostPosts().length === backN), W && W.note);
    await page.screenshot({ path: path.join(WORK, 'evt-3-refused.png') });
    // back to the good date
    await click(page, await chev('chevron_right'), 'next month'); await sleep(250);
    await click(page, await chev('chevron_right'), 'next month'); await sleep(250);
    await click(page, await dayCell(15), 'day 15'); await sleep(250);
    await click(page, await evField(frame, 'eedTime'), 'the time'); await page.keyboard.press('Control+A'); await page.keyboard.type('18:30');
    W = await evInfo(frame); const m2 = await calMonth();
    check('the good date and time are back (15th, 18:30) with the title and the place still typed', !!W && W.fTitle === 'Seed swap in the park' && W.fTime === '18:30' && W.fWhere === 'Corner of Elm and 4th' && m2.selected === MONTHS[tgt.getMonth()] + ' 15, ' + tgt.getFullYear(), [W && [W.fTitle, W.fTime, W.fWhere], m2]);

    // ---- F: the shell's question, a "No", a "Yes" ------------------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    await sleep(NOWAIT);
    const logBefore = (await logOf('ring')).entries.length;
    await click(page, await evRect(frame, '[data-event=save]'), 'Save');
    await waitQuestion('Save of a new event');
    const q1 = await questionText(), y1 = await questionYes();
    check('the shell\'s question names the constellation, the title in quotes, the time in the event\'s own words and the place, says it is sealed and that the host sees only that something was posted, says it starts with no answers, and has a green Save event',
      new RegExp('Set the next event of .*/c/ring\\?').test(q1) && q1.indexOf('keo sets the next event of ring to: "Seed swap in the park", ' + WORDS1 + ', at "Corner of Elm and 4th".') >= 0 && /sealed with the key only the members of ring hold/.test(q1) && /not what it says/.test(q1) && /It starts with no answers\./.test(q1) && /twice if your identity has quantum-safe keys/.test(q1) && y1 && y1.label === 'Save event' && /safe/.test(y1.cls), [q1, y1]);
    W = await evInfo(frame);
    check('while the question is open the window says "Saving…" and its buttons take no press', !!W && W.save === 'Saving\u2026', W && W.save);
    await ask(false);
    W = await until(async () => { const w = await evInfo(frame); return w && w.note && /not confirmed/.test(w.note) ? w : null; }, 15000);
    check('a "No" keeps the window with everything typed and says "Not changed: it was not confirmed." in the amber box; nothing was sent', !!W && /^Not changed: it was not confirmed\.$/.test(W.note.trim()) && W.fTitle === 'Seed swap in the park' && W.fWhere === 'Corner of Elm and 4th' && W.fTime === '18:30' && W.save === 'Save' && (await logOf('ring')).entries.length === logBefore && hostPosts().length === posts0, W && [W.note, W.fTitle, W.save]);
    await sleep(NOWAIT);
    await click(page, await evRect(frame, '[data-event=save]'), 'Save again');
    await waitQuestion('Save again'); await ask(true);
    const closed = await until(async () => (await evRect(frame, '[data-event=save]')) === null, 40000);
    check('a "Yes" sends the event and the window closes by itself', closed === true);
    const after = await until(async () => { const l = (await logOf('ring')).entries.length; return l === logBefore + 1 ? l : null; }, 15000);
    check('the host holds exactly ONE new entry, a post, and the shell asked no more than the one question', after === logBefore + 1 && !(await questionUp()) && hostPosts().length === posts0 + 1, [after, logBefore, hostPosts().slice(posts0)]);
    const logText = JSON.stringify(await logOf('ring'));
    check('what the host holds names no word of the event: not the title, not the place, not the year', !/Seed swap|Elm and 4th|MEMBER EVENT/.test(logText) && !logText.includes(String(tgt.getFullYear()) + '-' + pad2(tgt.getMonth() + 1)));
    const evs = await eventsIn('ring', eKey2, 2, [DID, E.did]);
    check('Node opens the new entry with the member\'s own copy of the group key to exactly the event { title, start, where } by the page (no `of`), beside the member\'s ignored one', evs.length === 2 && evs[0].author === E.did && evs[1].author === DID && eq(evs[1].event, { title: 'Seed swap in the park', start: START1, where: 'Corner of Elm and 4th' }), evs);
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event !== 'undefined' && p.event.title === 'Seed swap in the park' && cardText(p, /Seed swap/) ? p : null; }, 20000);
    const EV1 = P && P.event && P.event.id;
    check('the panel shows the event at once (the space was read again), its id a 43-character number, its time as given, nothing answered yet', !!P && /^[A-Za-z0-9_-]{43}$/.test(EV1) && P.event.startsAt === START1 && P.event.location === 'Corner of Elm and 4th' && P.event.attendeeCount === 0 && P.event.maybeCount === 0 && P.event.myRsvp === null && P.event.attendees.length === 0, P && P.event);
    const tT = cardText(P, /^Seed swap in the park$/), dT = cardText(P, new RegExp('^' + wordsOf(START1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')), lT = cardText(P, /^Corner of Elm and 4th$/);
    check('the card draws the title in green bold 20 px, the time in the event\'s own offset in orange bold 16 px and the place in grey 16 px, one above the other', !!tT && !!dT && !!lT && tT.col === 'rgb(4, 168, 34)' && /700|bold/.test(tT.weight) && tT.size === '20px' && dT.col === 'rgb(230, 126, 34)' && /700|bold/.test(dT.weight) && dT.size === '16px' && lT.col === 'rgb(110, 110, 110)' && lT.size === '16px' && tT.ink.b <= dT.ink.y + 2 && dT.ink.b <= lT.ink.y + 2, [tT, dT, lT]);
    const rs = P ? P.card.texts.filter((t) => /^(Going|Maybe|Can't go)$/.test(t.text)) : [];
    check('an owner who is a member sees the three answers, 26 high and 62, 62 and 74 wide, none active, and the pencil with its tooltip "Edit event" (no plus now)', rs.length === 3 && eq(rs.map((t) => t.text), ['Going', 'Maybe', "Can't go"]) && eq(rs.map((t) => Math.round(t.rect.w)), [62, 62, 74]) && rs.every((t) => Math.round(t.rect.h) === 26 && t.fill !== 'rgb(232, 73, 126)') && !!cardText(P, /^edit$/) && cardText(P, /^edit$/).tip === 'Edit event' && !cardText(P, /^add$/), rs.map((t) => [t.text, t.rect, t.fill]));
    check('the card is at most 300 wide and 200 high, ends 28 px inside the visible panel, 28 px under the banner; nothing runs out of it or lies over anything; the pills keep 16 px clear of it', !!P && P.card.rect.w <= 302 && P.card.rect.h <= 202 && Math.abs(P.card.rect.r - (P.box.x + P.visibleW - 28)) <= 2 && Math.abs(P.card.rect.y - (P.box.y + 158)) <= 2 && cardClean(P) === null && apart(P) === null && P.pills.every((x) => x.rect.r + 16 <= P.card.rect.x + 1) && inside(P), P && [P.card.rect, cardClean(P), apart(P)]);
    await page.screenshot({ path: path.join(WORK, 'evt-4-event.png') });
    await page.screenshot({ path: path.join(WORK, 'evt-4-event-panel.png'), clip: { x: Math.max(0, P.box.x - 6), y: Math.max(0, P.box.y - 6), width: Math.min(1500 - Math.max(0, P.box.x - 6), P.box.w + 12), height: Math.min(900 - Math.max(0, P.box.y - 6), 400) } });

    // ---- G: answering by real clicks -----------------------------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    const pillOf = (PP, label) => PP.card.texts.filter((t) => t.text === label)[0];
    const p0 = hostPosts().length;
    // the card may have been laid out again since it was last read (the window saved and the space was read again): read where the button is NOW, and say if it moved
    { const Pn = await readAll(frame), ro = pillOf(P, 'Maybe').rect, rn = pillOf(Pn, 'Maybe').rect; if (Math.abs(ro.x - rn.x) > 1 || Math.abs(ro.y - rn.y) > 1) console.log('NOTE the Maybe button had moved since it was last read: ' + JSON.stringify([ro, rn])); P = Pn; }
    await click(page, pillOf(P, 'Maybe').rect, 'the first answer (Maybe)');
    await waitQuestion('the first answer');
    const q2 = await questionText(), y2 = await questionYes();
    check('the first answer in this constellation asks the shell: it names the event, its time and the answer in words, says the other members see it and the host only that something was posted, that a later press replaces it and that it will not ask again until sign-out; the button is green and says Allow answers',
      /Answer events in .*\/c\/ring\?/.test(q2) && q2.indexOf('You are answering "Seed swap in the park" (' + WORDS1 + ') with: Maybe.') >= 0 && /The other members will see how you answered; the host sees only that you posted/.test(q2) && /will not be asked again for ring until you sign out/.test(q2) && y2 && y2.label === 'Allow answers' && /safe/.test(y2.cls), [q2, y2]);
    let PB = await readAll(frame);
    check('while the question is open the pressed button is grey (a busy state), and none is the active pink', !!PB && PB.busy === 'maybe' && pillOf(PB, 'Maybe').fill === 'rgb(170, 170, 170)' && pillOf(PB, 'Going').fill !== 'rgb(232, 73, 126)', PB && [PB.busy, pillOf(PB, 'Maybe').fill]);
    await click(page, pillOf(PB, 'Going').rect, 'Going (while the question is up)').catch(() => {});
    // a second answer started from CODE while the first question is open (a real press cannot get through the question's panel): it is ignored
    await frame.evaluate(() => { const c = window.__lng; c._respondToEventLocal(c._event.id, 'going'); });
    await sleep(800);
    const PB2 = await readAll(frame);
    check('a second answer started while the first question is open is ignored: the first button is still the busy one, and no sentence appeared', !!PB2 && PB2.busy === 'maybe' && !PB2.enote, PB2 && [PB2.busy, PB2.enote]);
    await ask(false);
    PB = await until(async () => { const p = await readAll(frame); return p && p.enote ? p : null; }, 15000);
    const noteT = PB && PB.texts.filter((t) => /^Not sent: it was not confirmed\.$/.test(t.text))[0];
    check('a "No" says "Not sent: it was not confirmed." in amber on the line at the bottom of the panel, left of the card, the pressed button is itself again, and nothing was sent', !!PB && !!noteT && noteT.col === 'rgb(150, 95, 10)' && noteT.rect.r <= PB.card.rect.x + 1 && PB.busy === null && pillOf(PB, 'Maybe').fill !== 'rgb(170, 170, 170)' && PB.event.myRsvp === null && hostPosts().length === p0, PB && [PB.enote, PB.busy, noteT]);
    check('...inside the panel, over nothing (the sentence is beside the card, not under it)', !!PB && inside(PB) && apart(PB) === null, PB && [inside(PB), apart(PB)]);
    await frame.evaluate(() => { window.__lng._respondToEventLocal('Z'.repeat(43), 'going'); });
    await sleep(800);
    const PS = await readAll(frame);
    check('an answer for an event the card does not show is ignored: no question, no busy state, and the sentence of the declined answer is still the one shown', !(await questionUp()) && !!PS && PS.busy === null && PS.enote === 'Not sent: it was not confirmed.', PS && [PS.busy, PS.enote]);
    await page.screenshot({ path: path.join(WORK, 'evt-5-declined.png') });
    await sleep(NOWAIT);
    PB = await readAll(frame);
    await click(page, pillOf(PB, 'Maybe').rect, 'Maybe again');
    await waitQuestion(); await ask(true);
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event.myRsvp === 'maybe' ? p : null; }, 30000);
    check('a "Yes" sends ONE answer; the card shows it at once: Maybe is pink with white words, "1 maybe" is under the row of people, nobody going', !!P && hostPosts().length === p0 + 1 && pillOf(P, 'Maybe').fill === 'rgb(232, 73, 126)' && /255, 255, 255/.test(pillOf(P, 'Maybe').col) && !!cardText(P, /^1 maybe$/) && P.event.attendeeCount === 0 && P.event.maybeCount === 1 && P.enote === '', P && [hostPosts().length - p0, P.event, P.enote]);
    const evs2 = await eventsIn('ring', eKey2, 2, [DID, E.did]);
    check('Node opens the answer to exactly { event: <the id the feed gave>, what: "maybe" } by the page; the host\'s entry has no word of it', evs2.length === 3 && evs2[2].author === DID && eq(evs2[2].rsvp, { event: EV1, what: 'maybe' }) && !/maybe|rsvp/.test(JSON.stringify((await logOf('ring')).entries.slice(-1)[0].msg.hello.body)), evs2.slice(2));
    check('the card has not run out of itself and the panel is still clean', cardClean(P) === null && apart(P) === null && inside(P), P && [cardClean(P), apart(P)]);
    // the next answer goes straight through
    await click(page, pillOf(P, 'Going').rect, 'Going');
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event.myRsvp === 'going' ? p : null; }, 30000);
    check('the next answer asks nothing: no question, one more POST, Going is pink and Maybe is not, one picture (the page itself) is drawn and "1 maybe" is gone', !!P && !(await questionUp()) && hostPosts().length === p0 + 2 && pillOf(P, 'Going').fill === 'rgb(232, 73, 126)' && pillOf(P, 'Maybe').fill !== 'rgb(232, 73, 126)' && P.card.images.length === 1 && !cardText(P, /maybe$/) && P.event.attendeeCount === 1 && P.event.maybeCount === 0, P && [hostPosts().length - p0, P.event, P.card.images.length]);
    // the answer already held is not sent again
    await click(page, pillOf(P, 'Going').rect, 'Going (held)'); await sleep(1500);
    check('pressing the answer already held sends nothing and asks nothing', !(await questionUp()) && hostPosts().length === p0 + 2, hostPosts().length - p0);
    // somebody else's answer, made in Node: counted after the next read; the person who has left stops counting (checked in the unit tests); here a second going
    await nodeRsvp('ring', E, eKey2, 2, { event: EV1, what: 'going' });
    await sleep(5600);      // the shell keeps a read of a log for five seconds
    await frame.evaluate(() => window.__lng._refreshSpace());
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event.attendeeCount === 2 ? p : null; }, 20000);
    check('an answer made in Node by the member is counted after the next read: two going, two pictures, Going still mine', !!P && P.event.attendeeCount === 2 && P.card.images.length === 2 && P.event.myRsvp === 'going' && cardClean(P) === null, P && [P.event, P.card.images.length, cardClean(P)]);
    await page.screenshot({ path: path.join(WORK, 'evt-6-answered.png') });
    // the "+N Others" label: a STAND-IN event (five people would need five identities) put into the lounge and drawn by the same code
    await frame.evaluate((e) => { const c = window.__lng; c._event = c._cleanEvent(Object.assign({}, c._event, { attendees: ['did:keo:aaa', 'did:keo:bbb', 'did:keo:ccc', 'did:keo:ddd'], attendeeCount: 7, maybeCount: 2 })); c._renderQuickInfo(); }, null);
    await sleep(500);
    P = await readAll(frame);
    check('STAND-IN: an event with seven going (four faces given) draws four pictures, "+3 Others" and "2 maybe", the row inside the card and over nothing', !!P && P.card.images.length >= 3 && P.card.images.length <= 4 && !!cardText(P, /^\+\d Others$/) && !!cardText(P, /^2 maybe$/) && cardClean(P) === null, P && [P.card.images.length, P.card.texts.map((t) => t.text), cardClean(P)]);
    // STAND-INS for a longer list of people going (six: the shell hands out four) and for a description (the real one is the about slice's test): drawn by the same code
    await frame.evaluate(() => { const c = window.__lng; c._event = c._cleanEvent(Object.assign({}, c._event, { attendees: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => 'did:keo:' + x + x + x), attendeeCount: 6, maybeCount: 0 })); c._renderQuickInfo(); });
    await sleep(400); P = await readAll(frame);
    check('STAND-IN: a card given six people going draws four pictures and "+2 Others" (no more than four faces)', !!P && P.card.images.length === 4 && !!cardText(P, /^\+2 Others$/), P && [P.card.images.length, P.card.texts.map((t) => t.text)]);
    await frame.evaluate((d) => { const c = window.__lng; c._space = Object.assign({}, c._space, { about: d }); c._renderQuickInfo(); }, DESC);
    await sleep(400); P = await readAll(frame);
    const descT = P && P.texts.filter((t) => /^Seedswap regulars/.test(t.text))[0];
    check('STAND-IN: a long description is drawn under the details, wrapped to stay at least 16 px left of the card and over nothing (it is cut with an ellipsis if it does not fit)', !!descT && descT.ink.r <= P.card.rect.x - 16 + 2 && apart(P) === null && inside(P), P && [descT && descT.ink, P.card.rect, apart(P)]);
    // STAND-INS for states the shell never gives this page: a person who is not a member (a private constellation cannot be read by one), a shell that knows nothing of events, and a title at its limit
    await frame.evaluate(() => { const c = window.__lng; c._space = Object.assign({}, c._space, { member: false }); c._renderQuickInfo(); });
    await sleep(400); P = await readAll(frame);
    check('STAND-IN: a card given a space where the person is not a member draws no answer buttons', !!P && !!P.card && P.card.texts.filter((t) => /^(Going|Maybe|Can't go)$/.test(t.text)).length === 0, P && P.card && P.card.texts.map((t) => t.text));
    await frame.evaluate(() => { const c = window.__lng; c._space = Object.assign({}, c._space, { member: true }); c._event = undefined; c._renderQuickInfo(); });
    await sleep(400); P = await readAll(frame);
    check('STAND-IN: an answer from a shell that says nothing of events draws no card and no empty card, and the details do not make room for one', !!P && !P.card && !P.texts.some((t) => /No events scheduled/.test(t.text)), P && [!!P.card, P.texts.map((t) => t.text)]);
    await frame.evaluate(() => window.__lng._refreshSpace());
    await until(async () => { const p = await readAll(frame); return p && p.event && p.event.attendeeCount === 2 ? p : null; }, 20000);
    const LONG = 'Annual community seed swap and plant sale at the Elm Street hall and gardens today';
    await frame.evaluate((t) => { const c = window.__lng; c._event = c._cleanEvent(Object.assign({}, c._event, { title: t })); c._renderQuickInfo(); }, LONG);
    await sleep(400); P = await readAll(frame);
    const longT = P && P.card && P.card.texts.filter((t) => /^Annual community/.test(t.text))[0], penT = P && cardText(P, /^edit$/);
    check('STAND-IN: a title of 80 characters stays inside the card and clear of the pencil (it is cut with an ellipsis)', !!longT && !!penT && cardClean(P) === null && (longT.ink || longT.rect).r <= penT.rect.x + 1, P && [longT && (longT.ink || longT.rect), penT && penT.rect, cardClean(P)]);
    await frame.evaluate(() => window.__lng._refreshSpace());
    await until(async () => { const p = await readAll(frame); return p && p.event && p.event.attendeeCount === 2 && p.event.title === 'Seed swap in the park' ? p : null; }, 20000);

    // ---- H: changing it keeps the answers; taking it away --------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    P = await readAll(frame);
    await click(page, cardText(P, /^edit$/).rect, 'the pencil');
    const saveR2 = await until(() => evRect(frame, '[data-event=save]'), 20000);
    W = await evInfo(frame);
    check('a real click on the pencil opens "Edit Event" with the event\'s title and place in the fields, the time as HH:MM in this zone, a Remove event button, the sealed note and Save', !!saveR2 && !!W && W.title === 'Edit Event' && W.fTitle === 'Seed swap in the park' && W.fWhere === 'Corner of Elm and 4th' && W.fTime === '18:30' && W.hasRemove && /Remove event/.test(W.remove || '') && /Sealed\./.test(W.seal || ''), W);
    await page.screenshot({ path: path.join(WORK, 'evt-7-edit-window.png') });
    await click(page, await evField(frame, 'eedTitle'), 'the title'); await page.keyboard.press('Control+A'); await page.keyboard.type('Seed swap moved indoors');
    await click(page, await evField(frame, 'eedLocation'), 'the place'); await page.keyboard.press('Control+A'); await page.keyboard.type('Library');
    await sleep(NOWAIT);
    const logH = (await logOf('ring')).entries.length;
    await click(page, await evRect(frame, '[data-event=save]'), 'Save (edit)');
    await waitQuestion('Save of an edit');
    const q3 = await questionText(), y3 = await questionYes();
    check('the question says it CHANGES the next event, names the new title, time and place, and that the 2 answers already given stay with it; the button says Save event',
      new RegExp('Change the next event of .*/c/ring\\?').test(q3) && q3.indexOf('keo sets the next event of ring to: "Seed swap moved indoors", ' + WORDS1 + ', at "Library".') >= 0 && /The 2 answers already given stay with it\./.test(q3) && y3 && y3.label === 'Save event', [q3, y3]);
    await ask(true);
    await until(async () => (await evRect(frame, '[data-event=save]')) === null, 40000);
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event.title === 'Seed swap moved indoors' ? p : null; }, 20000);
    check('one more entry; the card shows the new title and place under the SAME id, and both answers are still there (two going, mine going)', !!P && (await logOf('ring')).entries.length === logH + 1 && P.event.id === EV1 && P.event.location === 'Library' && P.event.attendeeCount === 2 && P.event.myRsvp === 'going', P && [P.event, (await logOf('ring')).entries.length - logH]);
    const evs3 = await eventsIn('ring', eKey2, 2, [DID, E.did]);
    check('Node opens the edit to an event that names the one it changes: { title, start, where, of: <id> }', eq(evs3[evs3.length - 1].event, { title: 'Seed swap moved indoors', start: START1, where: 'Library', of: EV1 }), evs3[evs3.length - 1]);
    // Remove: a "No", then a "Yes"
    await click(page, cardText(P, /^edit$/).rect, 'the pencil (remove)');
    await until(() => evRect(frame, '[data-event=remove]'), 20000);
    await sleep(NOWAIT);
    const logR = (await logOf('ring')).entries.length;
    await click(page, await evRect(frame, '[data-event=remove]'), 'Remove event');
    await waitQuestion('Remove event');
    const q4 = await questionText(), y4 = await questionYes();
    check('Remove event asks "Take away the next event", names it and says the 2 answers stop showing; the button says Remove event and is RED (not the green of a safe act)', new RegExp('Take away the next event of .*/c/ring\\?').test(q4) && /keo takes away the next event of ring, "Seed swap moved indoors"\. The 2 answers to it stop showing\./.test(q4) && y4 && y4.label === 'Remove event' && !/safe/.test(y4.cls), [q4, y4]);
    await ask(false);
    W = await until(async () => { const w = await evInfo(frame); return w && w.note && /not confirmed/.test(w.note) ? w : null; }, 15000);
    check('a "No" keeps the window (the event is not taken away), says so in the amber box and sends nothing', !!W && (await logOf('ring')).entries.length === logR && W.hasRemove, W && W.note);
    await sleep(NOWAIT);
    await click(page, await evRect(frame, '[data-event=remove]'), 'Remove event (again)');
    await waitQuestion('Remove event (again)'); await ask(true);
    await until(async () => (await evRect(frame, '[data-event=remove]')) === null, 40000);
    P = await until(async () => { const p = await readAll(frame); return p && p.event === null ? p : null; }, 20000);
    check('a "Yes" closes the window, sends ONE entry and the card is the empty one again, with the plus', !!P && (await logOf('ring')).entries.length === logR + 1 && !!cardText(P, /^No events scheduled$/) && !!cardText(P, /^add$/), P && [P.event, (await logOf('ring')).entries.length - logR]);
    const evs4 = await eventsIn('ring', eKey2, 2, [DID, E.did]);
    check('Node opens it to an event with nothing in it: { kind: event } and no title', eq(evs4[evs4.length - 1].event, { none: true }) || eq(evs4[evs4.length - 1].event, {}), evs4[evs4.length - 1]);

    // ---- I: a member, an admin and the stale sentences: constellations made in Node ---------------------------------------------------------------------------------------------
    phase = 'I';
    const everyone = { Q, E, O };
    const sealTo = (list) => list.slice().sort().map((d) => { const pp = Object.values(everyone).find((q) => q.did === d); return { did: d, encryption: pp.state.encryption }; });
    const madeKeys = {};
    const START3 = startOf(new Date(nowD.getFullYear(), nowD.getMonth() + 3, 9, 9, 15)), WORDS3 = wordsOf(START3);
    for (const [nm, role, withEvent] of [['grove', null, true], ['copse', 'admin', false], ['fern', null, false]]) {
      await send(nm, O, 'genesis', { name: nm, host: H.host, policy: { join: 'invite', sealed: true } });
      await send(nm, O, 'member-add', { did: E.did });
      await send(nm, O, 'member-add', role ? { did: DID, role } : { did: DID });
      const m = await ep.makeEpoch({ space: cxOf[nm], epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, E.did, DID]) });
      await send(nm, O, 'epoch', m.body, m.copies);
      madeKeys[nm] = m.key;
      await send(nm, O, 'post', await PX.sealPost(m.key, { space: cxOf[nm], epoch: 1, author: O.did }, card('A card in ' + nm, { title: 'Card of ' + nm })));
      if (withEvent) await nodeEvent(nm, O, m.key, 1, { title: 'Tool library open day', start: START3, where: 'The old depot' });
    }
    for (const nm of ['grove', 'copse', 'fern']) { p1 = keoCall(frame, 'cx.add', { address: addr(nm) }); await ask(true); r = await p1; check('(setup) the person adds ' + nm + ' to the list', r.ok, r); }
    await sleep(500);
    p1 = keoCall(frame, 'cx.approve'); await ask(true); r = await p1;
    check('(setup) approving opens the keys of both', r.ok, r);
    const openLounge = async (address) => {
      const go = await frame.evaluate((ad) => window.keo.call('world.go', { kind: 'lounge', address: ad }, 60000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), address).catch(() => ({ ok: true }));
      if (go && go.ok === false) return null;
      frame = await waitForWorld(page, 'lounge');
      await grab(frame);
      return frame;
    };
    const lg = await openLounge(addr('grove'));
    check('(setup) the lounge of grove opens', !!lg);
    P = await until(async () => { const p = await readAll(frame); return p && p.space && p.space.isPrivate === true && p.event !== 'undefined' && p.card && p.pills.length ? p : null; }, 40000);
    const EVG = P && P.event && P.event.id;
    check('grove, where the person is an ordinary member and the owner set an event: the card shows it (title, time, place), the three answers, NO pencil, NO plus and no gear', !!P && P.event && P.event.title === 'Tool library open day' && !!cardText(P, /^Tool library open day$/) && !!cardText(P, new RegExp('^' + WORDS3.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')) && !!cardText(P, /^The old depot$/) && ['Going', 'Maybe', "Can't go"].every((l) => !!pillOf(P, l)) && !cardText(P, /^(edit|add)$/) && P.gear === null && P.space.manage === false && P.space.member === true, P && [P.event, P.card.texts.map((t) => t.text), P.gear]);
    check('...clean: nothing runs out of the card or lies over anything', !!P && cardClean(P) === null && apart(P) === null && inside(P), P && [cardClean(P), apart(P)]);
    await page.screenshot({ path: path.join(WORK, 'evt-8-grove.png') });
    // the member answers: the question is asked for grove (its own grant)
    const pg = hostPosts().length;
    await click(page, pillOf(P, "Can't go").rect, "Can't go");
    await waitQuestion();
    const q5 = await questionText();
    check('the first answer in grove asks again (the grant is for one constellation): it names grove, the event and "Can\'t go"', /Answer events in .*\/c\/grove\?/.test(q5) && q5.indexOf('You are answering "Tool library open day" (' + WORDS3 + ') with: Can\'t go.') >= 0, q5);
    await ask(true);
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event.myRsvp === 'not_going' ? p : null; }, 30000);
    check('a "Yes": one POST and the card shows Can\'t go pink; nobody is going, no picture, no "maybe" line', !!P && hostPosts().length === pg + 1 && pillOf(P, "Can't go").fill === 'rgb(232, 73, 126)' && P.card.images.length === 0 && P.event.attendeeCount === 0, P && [hostPosts().length - pg, P.event]);
    const evG = await eventsIn('grove', madeKeys.grove, 1, [O.did, DID, E.did]);
    check('Node opens it: { event: <the owner\'s event id>, what: "not_going" } by the page; the owner\'s event is the first', evG.length === 2 && evG[0].author === O.did && eq(evG[1].rsvp, { event: EVG, what: 'not_going' }), evG);
    // a member writes an event and an edit: ignored by every reader, and the shell refuses the page's own try in words
    const refused = async (address, a) => { const q0 = hostPosts().length; const o = await keoCall(frame, 'cx.eventset', Object.assign({ address }, a)); return { o, asked: await questionUp(), posts: hostPosts().length - q0 }; };
    let rf = await refused(addr('grove'), { title: 'Mine', start: START3, of: EVG });
    check('the page, a member of grove, is refused in words if it tries to change the event: only an owner or an admin may, before any question', rf.o.ok === false && /Only an owner or an admin of .*\/c\/grove may change its next event\./.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);
    await nodeEvent('grove', E, madeKeys.grove, 1, { title: 'EMMA EVENT', start: START3, of: EVG });
    await sleep(5600);
    await frame.evaluate(() => window.__lng._refreshSpace());
    await sleep(1500);
    P = await readAll(frame);
    check('an edit of the event written by another ordinary member is ignored: the card still says "Tool library open day"', !!P && P.event && P.event.title === 'Tool library open day' && !panelTexts(P).some((t) => /EMMA/.test(t)) && !P.card.texts.some((t) => /EMMA/.test(t.text)), P && P.event);
    // copse: an admin, no event: the plus is there and the card is empty
    const lg2 = await openLounge(addr('copse'));
    check('(setup) the lounge of copse opens', !!lg2);
    P = await until(async () => { const p = await readAll(frame); return p && p.space && p.space.isPrivate === true && p.event !== 'undefined' && p.card && p.pills.length ? p : null; }, 40000);
    check('copse, where the person is an ADMIN and no event is set: the empty card with the plus, and the gear', !!P && P.event === null && !!cardText(P, /^add$/) && !!P.gear && P.space.manage === true, P && [P.event, P.gear]);
    await click(page, cardText(P, /^add$/).rect, 'the plus (admin)');
    await until(() => evRect(frame, '[data-event=save]'), 20000);
    W = await evInfo(frame);
    check('an admin\'s plus opens the same "New Event" window', !!W && W.title === 'New Event' && !W.hasRemove, W && W.title);
    await click(page, await evField(frame, 'eedTitle'), 'the title'); await page.keyboard.type('Admin\'s event', { delay: 10 });
    await click(page, await chev('chevron_right'), 'next month'); await sleep(250);
    await click(page, await chev('chevron_right'), 'next month'); await sleep(250);
    await click(page, await dayCell(20), 'day 20'); await sleep(250);
    await sleep(NOWAIT);
    await click(page, await evRect(frame, '[data-event=save]'), 'Save (admin)');
    await waitQuestion(); await ask(true);
    await until(async () => (await evRect(frame, '[data-event=save]')) === null, 40000);
    P = await until(async () => { const p = await readAll(frame); return p && p.event && p.event.title === 'Admin\'s event' ? p : null; }, 20000);
    const evC = await eventsIn('copse', madeKeys.copse, 1, [O.did, DID, E.did]);
    check('an admin\'s event is sent (one sealed entry Node opens to { title, start } with no place) and the card shows it with no place line', !!P && evC.length === 1 && evC[0].author === DID && eq(Object.keys(evC[0].event).sort(), ['start', 'title']) && !cardText(P, /^The old depot$/) && P.event.location === '', P && [evC, P.event]);
    // the event is in the past by the time it is read: shown nothing (the shell hides it): an event made in Node with a time that has passed after being set cannot be made, so it is a STAND-IN: the lounge is given a feed that says null
    await page.screenshot({ path: path.join(WORK, 'evt-9-copse.png') });

    // an ORDINARY MEMBER of a constellation with no event: the empty card with no plus (only an owner or an admin sets one), no gear
    const lg5 = await openLounge(addr('fern'));
    check('(setup) the lounge of fern opens', !!lg5);
    P = await until(async () => { const p = await readAll(frame); return p && p.space && p.space.isPrivate === true && p.event !== 'undefined' && p.card && p.pills.length ? p : null; }, 40000);
    check('fern, where the person is an ordinary member and there is no event: the empty card says "No events scheduled" with NO plus, and there is no gear', !!P && P.event === null && !!cardText(P, /^No events scheduled$/) && !cardText(P, /^add$/) && P.gear === null && P.space.manage === false && P.space.member === true, P && [P.event, P.card && P.card.texts.map((t) => t.text), P.gear]);
    check('...and the empty card is the same size and place as the owner\'s', !!P && Math.abs(P.card.rect.w - 300) <= 2 && Math.abs(P.card.rect.h - 160) <= 2 && cardClean(P) === null, P && P.card && P.card.rect);

    // ---- J: narrow windows -----------------------------------------------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    const lg3 = await openLounge(addr('grove'));
    check('(setup) the lounge of grove opens again', !!lg3);
    await until(async () => { const p = await readAll(frame); return p && p.card && p.event && p.event !== 'undefined' ? p : null; }, 40000);
    for (const wd of [1100, 900, 700]) {
      await page.setViewportSize({ width: wd, height: 900 }); await sleep(1500);
      await grab(frame);
      await frame.evaluate((d) => { const c = window.__lng; c._space = Object.assign({}, c._space, { about: d }); c._renderQuickInfo(); }, DESC);
      await sleep(400);
      const PN = await readAll(frame);
      note('at ' + wd + ' px: ' + (PN ? PN.pills.length + ' pill(s), ' + (PN.card ? 'card ' + Math.round(PN.card.rect.w) + ' px wide, cut by its own border: [' + cardCuts(PN).join(' | ') + ']' : 'no card') : 'no panel'));
      check('at ' + wd + ' px wide the panel keeps everything inside it and over nothing (the card lies clear of the words and the pills)', !!PN && inside(PN) && apart(PN) === null && (!PN.card || PN.pills.every((x) => x.rect.r + 16 <= PN.card.rect.x + 1)), PN && [inside(PN), apart(PN)]);
      await page.screenshot({ path: path.join(WORK, 'evt-10-narrow-' + wd + '.png') });
    }
    await page.setViewportSize({ width: 1500, height: 900 }); await sleep(1500); await grab(frame);

    // ---- K: a public constellation has no card and the shell refuses events there --------------------------------------------------------------------------------------------
    phase = 'K';
    await send('plaza', O, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    p1 = keoCall(frame, 'cx.join', { address: addr('plaza') }); await ask(true); r = await p1;
    check('(setup) the page joins plaza, which is not private', r.ok, r);
    const lg4 = await openLounge(addr('plaza'));
    check('(setup) the lounge of plaza opens', !!lg4);
    P = await until(async () => { const p = await readAll(frame); return p && p.space && p.space.isPrivate === false ? p : null; }, 40000);
    check('plaza (not private, the page an ordinary member) now draws the event card too (slice d): no event, so the empty card with its words and NO plus, and the pills Wiki and Canvas (no Map: a public postcard carries no location)', !!P && P.event === null && !!P.card && P.card.texts.some((t) => t.text === 'No events scheduled') && !P.card.texts.some((t) => t.text === 'add') && eq(P.pills.map((x) => x.label), ['Wiki', 'Canvas']), P && [P.event, P.card && P.card.texts.map((t) => t.text), P.pills.map((x) => x.label)]);
    rf = await refused(addr('plaza'), { title: 'x', start: START3 });
    check('the shell refuses an ordinary member\'s event in a constellation that is not private, in words, before any question (only an owner or an admin sets it)', rf.o.ok === false && /^Only an owner or an admin of \S+\/c\/plaza may change its next event\.$/.test(rf.o.e) && !rf.asked && rf.posts === 0, rf);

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
