// The Constellations window (kernel lively.identity.LocalConstellations, opened from the menu bar's own "Constellations ..." entry) as a person uses it: real mouse
// clicks and real keys, against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository) and a virtual
// authenticator. The private constellations are made in Node by other people from real identity logs and put on the host over HTTP, with the page's identity
// in some of them (the wire test, keo-cxview-wire-test.js, covers the bridge ops one by one; this one is about what a person sees and does).
// What is looked at:
//   - the entry "Constellations ..." is in the TOP level of the menu, right after "Friends ...", and not in the Identity submenu; the window opens from it; its frame
//     (the profile's pink, title "Constellations"), an empty list that says so, one address field with three buttons (Add and Join pink, Make green) and the
//     choices Make asks for, the sentence that adding does not make anyone a member;
//   - Add with nothing typed says so and asks nothing; a webID typed where an address belongs is refused in words, with no question;
//   - Add asks the shell's own question naming the address as the shell read it (outside the window); No lists nothing and says "Nothing was sent" without
//     calling it an error, and what was typed stays; Yes lists the constellation, clears the field, and the window reads its state;
//   - five kinds of constellation (copies that wait, a removal, a plain one, one the host does not hold, one the person was never in) each show their own
//     state in words with its own colour (never the accent pink), and a sentence under it; nothing overlaps; nothing is wider than the window;
//   - the rows are grouped by what the person has to do ("Needs your approval", "Needs attention", "Open", "Can't be read here"), each group with its count;
//     the ONE green "Approve" is on the header of the first group and there is no strip in the window; the last group folds and opens by a real click;
//   - the row's state and its Remove button sit on the address line, the sentence under it;
//   - "Approve": its question says what happens; No opens nothing and asks the authenticator for nothing; Yes asks it once, opens exactly the keys made
//     for the person, says how many, says in words what did not open, and the group goes;
//   - the TOAST ("2 constellation keys need your approval", a box above the presence panel with a green "Approve"): not shown while the window is open; shown by
//     itself when keys wait and the window is closed (after a reload); showing it asks nothing; a click on its Approve opens the window and the shell's
//     question, and only an answer of Yes asks the authenticator; not shown again after the window is closed while the same keys wait;
//   - Remove asks nothing, takes one off the list and says the keys already held stay; closing and opening again reads the same list from the shell;
//   - the dot on the identity entry in the menu bar follows the number of constellations that wait, and the menu entry says "(n waiting)" (needs the
//     MenuBarEntry change in the package's boot bundle: when it is not there those checks are reported as NOT RUN, not as passed);
//   - nothing in the window asked the network for anything outside the package and the host this test started, and the host was sent no POST.
//   - WRITING (phase 8), by real clicks: the form's buttons and choices sit inside the window and overlap nothing; Make with nothing typed, or with an address that
//     is not host/c/name, says so and asks nothing; "Private" makes "New people read the past" available; Make asks the shell's question (naming the address, who may
//     join, private, the past) and makes a private, invitation-only constellation, whose row reads "Keys open" with an "Add a friend" button and no "Give the key";
//     "Add a friend" lists the friends the person added, choosing one asks the shell's question naming the friend by the name chosen, and adding makes the row read
//     "The key is due" in its own group with a green "Give the key"; that gives out the key (the friend's copy opens, in Node, to the key the page holds) and the
//     row goes back to "Keys open"; Join of a constellation Node made says the person joined; the page's POSTs to the host are counted.
// NOT covered: a real authenticator (a virtual one shows no prompt timing), a host on a real network or over TLS, the desktop app, a headed run, a
// list long enough to scroll (only its look is set), Enter in the address field (it does not submit: a known gap, like the webIDs window's).
// Needs a package whose kernel files hold LocalConstellations and the cx* methods of LocalIdentity, and the shell files of the screen.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxscreen-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass. Use a FRESH work dir for every run.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxscreen-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const { idOfPackage } = require('./two-origins.js');
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, notRun = 0, phase = '0 start';
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else { failed++; process.exitCode = 1; } }
const skipped = (name, why) => { notRun++; console.log('NOT RUN [' + phase + '] ' + name + ' (' + why + ')'); };
const note = (s) => console.log('NOTE ' + s);
const errors = [];
const headless = !!process.env.KEO_HEADLESS;
const hex = (b) => Buffer.from(b).toString('hex');

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) break; } catch (e) { /* not ready */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return frame;
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(250); } }
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };

const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "LocalConstellationsWindow"); return ws[ws.length - 1] || null; })()';
const partRect = (frame, name) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w && w.targetMorph && w.targetMorph.get(s.name); }, { win: WIN, name });
// the Remove button of the row that holds an address
const removeRect = (frame, address) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); if (!w) return null; let hit = null; (function walk(m) { if (hit) return; if (m.name === 'cxRemove' && m._address === s.address) hit = m; (m.submorphs || []).forEach(walk); })(w.targetMorph); return hit; }, { win: WIN, address });
// what the window shows: its texts, rows (address, state word and its colour, sentence), the address field, the note and its colour, the notice, and where things are
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const visible = (m) => m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0;
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && visible(m)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w.targetMorph || w);
  // The colour of a text is on the element that holds its characters, not on the morph's outer node (which reads black whatever is drawn): the first text node's parent.
  const css = (m, k) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tn = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }).nextNode(); return getComputedStyle(tn && tn.parentElement ? tn.parentElement : n)[k]; };
  const box = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const rows = []; (function walk(m) { if (m.name === 'cxRow') { const kids = m.submorphs || []; const st = kids.find((k) => k.name === 'cxState'), se = kids.find((k) => k.name === 'cxSentence'), ad = kids.find((k) => typeof k.textString === 'string' && /\/c\//.test(k.textString));
    const rmb = (function find(x) { if (x.name === 'cxRemove') return x; for (const k of (x.submorphs || [])) { const r = find(k); if (r) return r; } return null; })(m);
    rows.push({ address: ad && ad.textString, state: st && st.textString, color: css(st, 'color'), sentence: se && se.textString, row: box(m), sentenceBox: box(se), stateBox: box(st), addrBox: box(ad), rmBox: box(rmb) }); } (m.submorphs || []).forEach(walk); })(w.targetMorph);
  // the groups, in the order they were drawn (the order of the submorphs): a title starts one, the rows after it belong to it
  const sections = []; { const list = w.targetMorph.get('cxList'); const kids = list ? (list.submorphs || []).slice() : []; let cur = null;
    kids.forEach((k) => { if (k.name === 'cxSectionTitle') { cur = { title: k.textString.trim(), count: null, rows: [], titleBox: box(k) }; sections.push(cur); } else if (k.name === 'cxSectionCount' && cur) cur.count = k.textString.trim(); else if (k.name === 'cxRow' && cur) { const ad = (k.submorphs || []).find((x) => typeof x.textString === 'string' && /\/c\//.test(x.textString)); cur.rows.push(ad && ad.textString); } }); }
  const inkOf = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }); let b = null, t; while ((t = tw.nextNode())) { const r = document.createRange(); r.selectNodeContents(t); const q = r.getBoundingClientRect(); b = b ? { x: Math.min(b.x, q.x), y: Math.min(b.y, q.y), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.x, y: q.y, r: q.right, b: q.bottom }; } if (b) { b.w = b.r - b.x; b.h = b.b - b.y; } return b; };
  const openBtns = []; let openInk = null, openText = null; (function walk(m) { if (m.name === 'cxOpenKeys') { openBtns.push(box(m)); openInk = inkOf(m.label); openText = m.label && m.label.textString; } (m.submorphs || []).forEach(walk); })(w.targetMorph);
  const t = w.targetMorph, g = (n) => t.get(n), fillOf = (m) => { if (!m) return null; const c = m.getFill && m.getFill(); return c && c.toString ? c.toString() : null; };
  const note = g('cxNote'), strip = g('cxNotice');
  const waiting = w._notice ? w._notice.waiting : 0;
  return { title: w.getTitle ? w.getTitle() : null, texts, rows, busy: !!w._busy, items: w._items && w._items.map((r) => r.address), winFill: fillOf(w),
    address: g('cxAddress') ? g('cxAddress').textString : undefined, addFill: fillOf(g('cxAdd')), addBorder: g('cxAdd') && g('cxAdd').getBorderColor ? String(g('cxAdd').getBorderColor()) : null, makeFill: fillOf(g('cxMake')), openFill: fillOf(g('cxOpenKeys')),
    note: note ? note.textString : null, noteColor: css(note, 'color'), noteBox: box(note), strip: !!strip, waiting, sections, openBtns, openInk, openText,
    paneBox: box(t), closeBox: box(g('cxClose')), listBox: box(g('cxList')), winBox: box(w), addBox: box(g('cxAddress')) };
}, WIN);
// the form of the window (address field, Add / Join / Make, the choices Make asks for, the note, Close): where each is, its fill and border, its label
const FORM = ['cxAddress', 'cxAdd', 'cxJoin', 'cxMake', 'cxJoinOpen', 'cxJoinInvite', 'cxPrivate', 'cxHistory', 'cxNote', 'cxClose'];
const readForm = (frame) => frame.evaluate(([src, names]) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const t = w.targetMorph, g = (n) => t.get(n);
  const box = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const col = (c) => (c && c.toString ? c.toString() : null);
  const out = { pane: box(t), win: box(w), parts: {}, sections: [] };
  names.forEach((n) => { const m = g(n); out.parts[n] = m ? { box: box(m), fill: col(m.getFill && m.getFill()), border: col(m.getBorderColor && m.getBorderColor()), label: m.label ? m.label.textString : (m.textString || null) } : null; });
  const list = g('cxList'); (list ? list.submorphs : []).forEach((k) => { if (k.name === 'cxSectionTitle') out.sections.push(k.textString.trim()); });
  return out;
}, [WIN, FORM]);
const overlapping = (parts, names) => { const bad = []; for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const a = parts[names[i]] && parts[names[i]].box, b = parts[names[j]] && parts[names[j]].box; if (a && b && a.x < b.r - 0.5 && b.x < a.r - 0.5 && a.y < b.b - 0.5 && b.y < a.b - 0.5) bad.push(names[i] + ' x ' + names[j]); } return bad; };
// a button on a row (by name and the row's address) and an item of the menu the "Add a friend" button opens
const rowBtnRect = (frame, name, address) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); if (!w) return null; let hit = null; (function walk(m) { if (hit) return; if (m.name === s.name && m._address === s.address) hit = m; (m.submorphs || []).forEach(walk); })(w.targetMorph); return hit; }, { win: WIN, name, address });
const menuItemRect = (frame, label) => rectOf(frame, (l) => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === l && m.owner && m.owner.owner !== undefined && !(m.owner.name === 'cxRow')) { const n = m.renderContext && m.renderContext().shapeNode; if (n && n.getBoundingClientRect().width > 0 && /Menu/i.test(String((m.owner.constructor && m.owner.constructor.name) || '') + String(m.owner.className || ''))) hit = m; } (m.submorphs || []).forEach(walk); })($world); return hit; }, label);
const menuItems = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); return e.morphMenuItems().map((i) => i[0]); });
// the entries of the Identity submenu (the second element of the "Identity" item)
// The line under the group title says what Approve will do. The number is worked out HERE from the rows that are drawn (the keys each waiting row says it holds), not read from the header.
function headerCheck(w) {
  const waitRows = w.rows.filter((r) => r.state === 'Waiting for your approval');
  const keys = waitRows.reduce((s, r) => s + Number((/^(\d+) keys? made for you/.exec(r.sentence || '') || [0, 0])[1]), 0);
  const want = 'Approve opens ' + keys + (keys === 1 ? ' key' : ' keys') + ' made for you, in ' + waitRows.length + (waitRows.length === 1 ? ' constellation' : ' constellations') + '. Your passkey is asked once.';
  check('the line under "Needs your approval" says what Approve opens (' + keys + ' key' + (keys === 1 ? '' : 's') + ' in ' + waitRows.length + '): the keys the waiting rows hold, in how many constellations, for one passkey prompt', keys > 0 && w.texts.indexOf(want) >= 0, [want, w.texts.filter((t) => /^Approve opens/.test(t))]);
}
const identityItems = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); const id = e.morphMenuItems().find((i) => i[0] === 'Identity'); return id && Array.isArray(id[1]) ? id[1].map((i) => i[0]) : null; });
const identityClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); const id = e.morphMenuItems().find((i) => i[0] === 'Identity'); id[1].find((i) => i[0] === l || i[0].indexOf(l) === 0)[1](); }, label);
// an entry of the TOP level of the menu (the Constellations entry lives there, not in the Identity submenu), by its label or the start of it
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === l || i[0].indexOf(l) === 0)[1](); }, label);
// the toast: its words, where it is, and where the presence panel is (both as the page draws them)
const readToast = (frame) => frame.evaluate(() => {
  const t = $world.submorphs.filter((m) => m.name === 'KeysToast')[0] || null;
  const P = lively.identity.AmbientPresencePanel, p = P && P._panel && P._panel.world() ? P._panel : null;
  const box = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const out = { toast: box(t), panel: box(p), vw: window.innerWidth, vh: window.innerHeight };
  if (!t) return out;
  const kids = t.submorphs, say = (n) => (kids.find((k) => k.name === n) || {}).textString;
  const btn = kids.find((k) => k.name === 'toastOpenKeys'), fill = btn && btn.getFill && btn.getFill();
  // the box the CHARACTERS of a morph take (a range over its content), which is what overflows when a text is too long for its place
  const inkOf = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }); let b = null, t; while ((t = tw.nextNode())) { const r = document.createRange(); r.selectNodeContents(t); const q = r.getBoundingClientRect(); b = b ? { x: Math.min(b.x, q.x), y: Math.min(b.y, q.y), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.x, y: q.y, r: q.right, b: q.bottom }; } if (b) { b.w = b.r - b.x; b.h = b.b - b.y; } return b; };
  const ink = inkOf;
  const tt = kids.find((k) => k.name === 'toastTitle'), tx = kids.find((k) => k.name === 'toastText');
  return Object.assign(out, { title: say('toastTitle'), text: say('toastText'), btn: box(btn), btnFill: fill && fill.toString ? fill.toString() : null, btnLabel: ink(btn && btn.label), btnText: btn && btn.label ? btn.label.textString : null, inkTitle: ink(tt), inkText: ink(tx), boxTitle: box(tt), boxText: box(tx) });
});
const toastBtnRect = (frame) => rectOf(frame, () => { const t = $world.submorphs.filter((m) => m.name === 'KeysToast')[0]; return t && t.submorphs.find((k) => k.name === 'toastOpenKeys'); });
const toggleRect = (frame, key) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w && w.targetMorph && w.targetMorph.get('cxToggle_' + s.key); }, { win: WIN, key });
const barState = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); const b = lively.identity.MenuBarEntry; return { has: typeof b.setWaitingKeys === 'function', waiting: b.waitingKeys, dot: !!(e && e._unreadDot), tip: e && e.getToolTip ? e.getToolTip() : null }; });
const typeInto = async (page, frame, text) => {
  // A key pressed in the instant after a click into the field can be lost to the field taking focus: the field is read back and the typing done again.
  for (let k = 0; k < 4; k++) {
    await click(page, await partRect(frame, 'cxAddress'), 'the address field'); await sleep(150);
    await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
    if (text) await page.keyboard.type(text, { delay: 8 });
    await sleep(100);
    if (((await readWin(frame)).address || '') === (text || '')) return;
  }
};

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'cxs-host-' + process.pid), dev: true, port: 0 });
  const toClose = [H], origin = 'http://' + H.host;
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxs-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; host ' + H.host);
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [];
  // the name the shell now wants before it makes or joins anything is claimed on a SECOND host (tests/claim-name.js): its requests are kept apart, and
  // one check says they were that claim and nothing more
  let regHost = null; const regReqs = [];
  // POSTs the BROWSER sends to the host (the test's own POSTs, made from Node to set constellations up, do not pass here)
  let pagePosts = 0;
  ctx.on('request', (r) => { try { if (r.method() === 'POST' && new URL(r.url()).host === H.host) pagePosts++; } catch (e) { /* not a url */ } });
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; try { if (new URL(u).host === H.host) return; if (regHost && new URL(u).host === regHost) { regReqs.push(r.method() + ' ' + u); return; } } catch (e) { /* not a url */ } outside.push(r.method() + ' ' + u); });
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    const answer = async (yes) => { const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 10000 }); const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent })); await b.click(); return q; };
    let posts = 0; H.server.on('request', (req) => { if (req.method === 'POST') posts++; });
    let gets = 0, copies = []; H.server.on('request', (req) => { if (req.method === 'GET') { gets++; if (/\/copy\//.test(req.url)) copies.push(req.url.replace(/\/copy\/.*/, '')); } });

    phase = '1 an identity, and the constellations other people made';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }).then((x) => ({ did: x.did })));
    const DID = made.did;
    const proof = await page.evaluate(() => window.keoIdentity.deviceProof().then((p) => ({ inception: p.inception, sigs: p.sigs, events: p.events })));
    const verified = await kd.verifyLog({ inception: proof.inception, sigs: proof.sigs, events: proof.events }, DID);
    const Q = { did: DID, state: verified.state };
    check('(setup) an identity is made, and its log carries a mail key for Node to seal to', !!(verified.ok && Q.state.encryption && Q.state.encryption.key), verified.error);
    const keoCall = (fr, op, args) => fr.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); regHost = registrar.host;
    // the registrar's address is known only now, after its claim was made, so its requests were taken for outside ones: moved here
    for (let i = outside.length - 1; i >= 0; i--) { let h = null; try { h = new URL(outside[i].replace(/^[A-Z]+ /, '')).host; } catch (e) { /* not a url */ } if (h === regHost) regReqs.unshift(outside.splice(i, 1)[0]); }
    check('(setup) a name is claimed on a second host, because the shell refuses to make or join a constellation with none; that host saw one POST, the claim, and nothing else', regReqs.filter((x) => /^POST /.test(x)).length === 1 && regReqs.every((x) => /\/handles\b|\.well-known/.test(x)), regReqs);
    const people = {};
    for (const n of ['O', 'E']) people[n] = await F.makePerson('inception');
    const { O, E } = people;
    const certs = {};
    for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    const post = async (name, P, type, body, cp) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle, copies: cp }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const all = Object.assign({ Q }, people);
    const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(all).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    await post('vault', O, 'genesis', { name: 'vault', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('vault', O, 'member-add', { did: Q.did }); await post('vault', O, 'member-add', { did: E.did });
    const m1 = await ep.makeEpoch({ space: cxOf.vault, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const ve1 = await post('vault', O, 'epoch', m1.body, m1.copies);
    await post('shut', O, 'genesis', { name: 'shut', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('shut', O, 'member-add', { did: Q.did }); await post('shut', O, 'member-add', { did: E.did });
    const s1 = await ep.makeEpoch({ space: cxOf.shut, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
    const se1 = await post('shut', O, 'epoch', s1.body, s1.copies);
    await post('shut', O, 'member-remove', { did: Q.did });
    const s2 = await ep.makeEpoch({ space: cxOf.shut, epoch: 2, prev: se1, reason: 'remove', history: false, recipients: sealTo([O.did, E.did]) });
    await post('shut', O, 'epoch', s2.body, s2.copies);
    await post('plain', O, 'genesis', { name: 'plain', host: H.host, policy: { join: 'open' } });
    await post('stranger', O, 'genesis', { name: 'stranger', host: H.host, policy: { join: 'invite', sealed: true } });
    await post('stranger', O, 'member-add', { did: E.did });
    const t1 = await ep.makeEpoch({ space: cxOf.stranger, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, E.did]) });
    await post('stranger', O, 'epoch', t1.body, t1.copies);
    const keysOf = async (space) => page.evaluate(async (sp) => { const out = {}; for (const n of await window.keoEpochKeys.epochs(sp)) out[n] = Array.from(await window.keoEpochKeys.get(sp, n), (x) => x.toString(16).padStart(2, '0')).join(''); return out; }, space);
    const A = (n) => H.host + '/c/' + n;

    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');

    phase = '2 the menu and the window';
    const items = await menuItems(frame);
    const idItems = await identityItems(frame);
    const hasMenu = items.some((l) => /^Constellations \.\.\./.test(l));
    check('"Constellations ..." is an entry of the top level of the menu, right after "Friends ..."', hasMenu && items.indexOf(items.find((l) => /^Constellations/.test(l))) === items.indexOf('Friends ...') + 1, items);
    check('...and is not in the Identity submenu any more', !!idItems && !idItems.some((l) => /^Constellations/.test(l)), idItems);
    const bar0 = await barState(frame);
    const hasBar = bar0.has;
    if (hasMenu) await menuClick(frame, 'Constellations ...');
    else { note('the package\'s boot bundle has no menu entry: opening the window directly'); await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); }))); }
    let w = await until(async () => { const r = await readWin(frame); return r && r.items ? r : null; }, 30000);
    check('the window opens', !!w, w);
    check('it is titled "Constellations" and framed in the profile\'s pink', !!w && w.title === 'Constellations' && /204, ?0, ?87|#cc0057/i.test(w.winFill || ''), w && [w.title, w.winFill]);
    check('the list is empty and says so; there is one address field, a pink Add, a pink Join and a green Make, and the sentence that adding makes nobody a member', !!w && w.items.length === 0 && w.texts.indexOf('No constellations on your list yet') >= 0 && w.address === '' && /204, ?0, ?87|#cc0057/i.test(w.addBorder || '') && /47, ?158, ?91|#2f9e5b/i.test(w.makeFill || '') && w.texts.some((t) => /does not make you a member/.test(t)) && !w.strip && w.sections.length === 0 && w.openBtns.length === 0, w);
    await page.screenshot({ path: path.join(WORK, 'cxs-1-empty.png') });

    phase = '3 adding';
    let before = { posts, gets };
    await click(page, await partRect(frame, 'cxAdd'), 'Add');
    w = await until(async () => { const r = await readWin(frame); return r && r.note ? r : null; }, 8000);
    check('Add with nothing typed says so in words and asks nothing', !!w && /Type the address/.test(w.note) && await page.locator('#keo-confirm').isHidden() && posts === before.posts && gets === before.gets, w && w.note);
    await typeInto(page, frame, 'maya@example.com');
    await click(page, await partRect(frame, 'cxAdd'), 'Add');
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /webID/.test(r.note) ? r : null; }, 10000);
    check('a webID typed where an address belongs is refused in words, as an error, with no question and nothing sent', !!w && /not a constellation/.test(w.note) && await page.locator('#keo-confirm').isHidden() && gets === before.gets, w && w.note);
    check('what was typed stays in the field', !!w && w.address === 'maya@example.com', w && w.address);
    await typeInto(page, frame, 'HTTP://' + H.host + '/c/Vault/');
    await click(page, await partRect(frame, 'cxAdd'), 'Add');
    let q = await answer(false);
    check('the shell asks its own question, naming the address as it read it, and what the host will see', q.title === 'Add the constellation ' + A('vault') + '?' && /network address/.test(q.text) && /does not make you a member/.test(q.text), q);
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /not confirmed/.test(r.note) ? r : null; }, 10000);
    check('answering No lists nothing, and the window says "Nothing was sent" in the plain colour, not the error colour', !!w && /Nothing was sent/.test(w.note) && w.items.length === 0 && gets === before.gets && !/204, ?0, ?87/.test(w.noteColor || ''), w && [w.note, w.noteColor]);
    check('...and what was typed is still there', !!w && w.address === 'HTTP://' + H.host + '/c/Vault/', w && w.address);
    await sleep(10500);
    await click(page, await partRect(frame, 'cxAdd'), 'Add');
    q = await answer(true);
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.items && r.items.length === 1 && r.rows.length === 1 && r.rows[0].state ? r : null; }, 40000);
    check('answering Yes lists it, in the canonical form, and the field is clear for the next one', !!w && w.items[0] === A('vault') && w.address === '' && /is on your list/.test(w.note || ''), w);
    check('its state was read from the host: "Waiting for your approval" with a sentence under it', !!w && w.rows[0].state === 'Waiting for your approval' && /^1 key made for you waits here\. Approve opens it\.$/.test(w.rows[0].sentence), w && w.rows);
    check('there is no strip in the window; the first group "Needs your approval" says one constellation and has the one green "Approve" on its header', !!w && !w.strip && w.sections.length === 1 && w.sections[0].title === 'Needs your approval' && /^· 1 constellation$/.test(w.sections[0].count) && w.openBtns.length === 1 && /47, ?158, ?91|#2f9e5b/i.test(w.openFill || ''), w && [w.sections, w.openBtns.length, w.openFill]);
    headerCheck(w);
    check('keys wait and the window is open, so no toast is shown (the window says it)', (await readToast(frame)).toast === null);
    for (const n of ['shut', 'plain', 'nothere', 'stranger']) {
      await typeInto(page, frame, A(n));
      await click(page, await partRect(frame, 'cxAdd'), 'Add');
      await answer(true);
      await until(async () => { const r = await readWin(frame); return r && !r.busy && r.items && r.items.indexOf(A(n)) >= 0 && r.rows.some((x) => x.address === A(n) && x.state) ? r : null; }, 40000);
      await sleep(400);
    }
    w = await readWin(frame);
    const st = (n) => (w.rows.find((x) => x.address === A(n)) || {}).state;
    check('the shell lists five, in the order they were added', w.items.map((a) => a.replace(H.host + '/c/', '')).join() === 'vault,shut,plain,nothere,stranger', w.items);
    check('they are drawn in groups by what needs doing: approval (vault, shut), attention (nothere), can\'t be read here (plain, stranger), each with its count', w.sections.map((x) => x.title + ' ' + x.count + ' [' + x.rows.map((a) => a.replace(H.host + '/c/', '')).join() + ']').join(' | ') === 'Needs your approval · 2 constellations [vault,shut] | Needs attention · 1 [nothere] | Can\'t be read here · 2  (Not private, Not made for you) [plain,stranger]', w.sections);
    check('the window\'s button says "Approve" and its word sits inside the button with room at both sides', w.openText === 'Approve' && !!w.openInk && w.openInk.x >= w.openBtns[0].x + 6 && w.openInk.r <= w.openBtns[0].r - 6 && w.openInk.y >= w.openBtns[0].y - 1 && w.openInk.b <= w.openBtns[0].b + 1, [w.openText, w.openInk, w.openBtns[0]]);
    check('there is exactly one "Approve" and it is on the first group\'s header, level with its title and above its first row', w.openBtns.length === 1 && Math.abs(w.openBtns[0].y - w.sections[0].titleBox.y) < 20 && w.openBtns[0].b < w.rows[0].row.y + 1 && w.openBtns[0].r > w.rows[0].row.r - 14, [w.openBtns, w.sections[0].titleBox, w.rows[0].row]);
    check('in each row the state and Remove sit on the address line and the sentence is under them', w.rows.every((r) => r.addrBox && r.stateBox && r.rmBox && Math.abs(r.stateBox.y - r.addrBox.y) < 8 && Math.abs(r.rmBox.y + r.rmBox.h / 2 - (r.addrBox.y + r.addrBox.h / 2)) < 10 && r.sentenceBox.y >= r.addrBox.b - 2 && r.stateBox.r < r.rmBox.x), w.rows.map((r) => [r.address, r.addrBox, r.stateBox, r.rmBox, r.sentenceBox]));
    check('each says its own state in words', st('vault') === 'Waiting for your approval' && st('shut') === 'Waiting for your approval' && st('plain') === 'Not private' && st('nothere') === 'Not found on the host' && st('stranger') === 'Not made for you', w.rows.map((r) => [r.address, r.state]));
    const pink = /rgb\(204, ?0, ?87\)/;
    check('a state is never in the accent pink, and the colours tell waiting, not private and not-for-you apart', w.rows.every((r) => r.color && !pink.test(r.color)) && new Set(w.rows.map((r) => r.color)).size >= 3, w.rows.map((r) => r.color));
    check('every row has a sentence in words under its state', w.rows.every((r) => r.sentence && r.sentence.length > 20), w.rows.map((r) => r.sentence));
    headerCheck(w);
    check('the window itself counts two constellations waiting (the number the dot and the toast use)', w.waiting === 2, w.waiting);
    const bad = [];
    w.rows.forEach((r) => { if (r.sentenceBox && r.row && r.sentenceBox.b > r.row.b + 0.5) bad.push(['sentence below its row', r.address]); if (r.row && r.row.r > w.paneBox.r + 0.5) bad.push(['row wider than the pane', r.address]); });
    if (w.noteBox && w.closeBox && w.noteBox.b > w.closeBox.y + 0.5) bad.push('note runs into Close');
    if (w.listBox && w.addBox && w.listBox.b > w.addBox.y) bad.push('list runs into the address field');
    if (w.closeBox && w.closeBox.b > w.paneBox.b + 0.5) bad.push('Close below the pane');
    check('nothing overlaps and nothing is wider than the window (rows, notes, Close)', bad.length === 0, bad);
    await page.screenshot({ path: path.join(WORK, 'cxs-2-five.png') });
    {
      const g1 = gets;
      const tr = await toggleRect(frame, 'cant');
      await click(page, tr, 'the fold of "Can\'t be read here"');
      const f1 = await until(async () => { const r = await readWin(frame); return r && r.rows.length === 3 ? r : null; }, 5000);
      check('a click on "Can\'t be read here" folds it away (its two rows are gone, its title and count stay, the list is unchanged) and asks the shell nothing', !!f1 && f1.items.length === 5 && f1.sections.length === 3 && f1.sections[2].title === 'Can\'t be read here' && f1.sections[2].rows.length === 0 && gets === g1, [f1 && [f1.rows.length, f1.sections], tr, await frame.evaluate((src) => { const w = (new Function('return ' + src))(); return w && w._collapsed; }, WIN)]);
      await click(page, await toggleRect(frame, 'cant'), 'the fold');
      const f2 = await until(async () => { const r = await readWin(frame); return r && r.rows.length === 5 ? r : null; }, 5000);
      check('a second click opens it again', !!f2 && f2.sections[2].rows.length === 2 && gets === g1, f2 && f2.sections);
      w = await readWin(frame);
    }
    if (hasBar) {
      const b = await barState(frame);
      check('the dot on the identity entry shows, and its tooltip says keys wait in two constellations', b.waiting === 2 && b.dot === true && /keys are waiting for you in 2 constellations/.test(b.tip || ''), b);
      const lab = (await menuItems(frame)).find((l) => /^Constellations/.test(l));
      check('the menu entry says "(2 waiting)"', lab === 'Constellations ...  (2 waiting)', lab);
    } else skipped('the dot and the menu label while keys wait', 'the package\'s boot bundle has no MenuBarEntry change');
    check('so far nothing outside the package and this host was asked for, and the page sent the host no POST', outside.length === 0 && pagePosts === 0, [outside.slice(0, 3), pagePosts]);

    phase = '4 opening the keys';
    const prompts0 = await signCount(); copies = [];
    await click(page, await partRect(frame, 'cxOpenKeys'), 'Approve');
    q = await answer(false);
    check('the shell asks its question: the passkey once, then the keys made for the person, and what each host sees', q.title === 'Open the keys waiting for you?' && q.yes === 'Open keys' && /passkey once/.test(q.text) && /which identity asks/.test(q.text), q);
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /not confirmed/.test(r.note) ? r : null; }, 10000);
    check('No opens nothing: the window says so plainly, the authenticator was asked nothing, no copy was fetched, the first group and its button stay', !!w && /Nothing was sent/.test(w.note) && (await signCount()) === prompts0 && copies.length === 0 && w.waiting === 2 && w.openBtns.length === 1 && Object.keys(await keysOf(cxOf.vault)).length === 0, w && w.note);
    await sleep(10500);
    await click(page, await partRect(frame, 'cxOpenKeys'), 'Approve');
    await answer(true);
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^Opened/.test(r.note) ? r : null; }, 40000);
    check('Yes: the window says it opened two keys, and says in words what did not open (the constellation the host does not hold), as an error', !!w && /^Opened 2 keys\./.test(w.note) && w.note.indexOf(A('nothere')) >= 0 && /204, ?0, ?87/.test(w.noteColor || ''), w && [w.note, w.noteColor]);
    check('the authenticator was asked once, exactly the two copies made for the person were fetched, and the keys are the ones Node made', (await signCount()) - prompts0 === 1 && copies.slice().sort().join() === '/c/shut/epoch/1,/c/vault/epoch/1' && (await keysOf(cxOf.vault))[1] === hex(m1.key) && (await keysOf(cxOf.shut))[1] === hex(s1.key), [(await signCount()) - prompts0, copies]);
    w = await readWin(frame);
    const st2 = (n) => (w.rows.find((x) => x.address === A(n)) || {}).state;
    check('the rows now read "Keys open" for both and the other three read as they did', st2('vault') === 'Keys open' && st2('shut') === 'Keys open' && st2('plain') === 'Not private' && st2('nothere') === 'Not found on the host' && st2('stranger') === 'Not made for you', w.rows.map((r) => [r.address, r.state]));
    check('the first group and its "Approve" are gone, and the two opened ones are now in a group "Open", after the group that needs attention', w.waiting === 0 && w.openBtns.length === 0 && w.sections.map((x) => x.title).join() === 'Needs attention,Open,Can\'t be read here' && w.sections[1].rows.length === 2, w.sections);
    check('"shut" says one change was not made for the person', /1 change was not made for you/.test((w.rows.find((x) => x.address === A('shut')) || {}).sentence || ''));
    if (hasBar) { const b = await barState(frame); check('the dot is gone and the menu entry says plain "Constellations ..."', b.waiting === 0 && b.dot === false && (await menuItems(frame)).indexOf('Constellations ...') >= 0, b); }
    else skipped('the dot goes after opening', 'the package\'s boot bundle has no MenuBarEntry change');
    await page.screenshot({ path: path.join(WORK, 'cxs-3-opened.png') });

    phase = '5 removing, closing, opening again';
    const g0 = gets;
    await click(page, await removeRect(frame, A('nothere')), 'Remove nothere');
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.items && r.items.indexOf(A('nothere')) < 0 && /off your list/.test(r.note || '') ? r : null; }, 20000);
    check('Remove asked no question, took it off the list and said the keys already held stay', !!w && w.items.length === 4 && /keys this device already holds stay/.test(w.note) && await page.locator('#keo-confirm').isHidden(), w && [w.items, w.note]);
    check('the keys held are still held', Object.keys(await keysOf(cxOf.vault)).length === 1 && Object.keys(await keysOf(cxOf.shut)).length === 1);
    await click(page, await partRect(frame, 'cxClose'), 'Close');
    check('Close closes the window', await until(async () => (await readWin(frame)) === null, 5000) === true);
    if (hasMenu) await menuClick(frame, 'Constellations'); else await frame.evaluate(() => lively.identity.LocalConstellations.open());
    w = await until(async () => { const r = await readWin(frame); return r && r.items && r.items.length === 4 && r.rows.every((x) => x.state) ? r : null; }, 30000);
    check('opened again it reads the same four from the shell, none waiting, each with its state', !!w && w.items.join() === ['vault', 'shut', 'plain', 'stranger'].map(A).join() && w.waiting === 0 && w.rows.map((r) => r.state).join() === 'Keys open,Keys open,Not private,Not made for you', w && w.rows.map((r) => [r.address, r.state]));
    await page.screenshot({ path: path.join(WORK, 'cxs-4-again.png') });

    phase = '6 a key change made while signed in, and the dot after a reload';
    // 2 add W: followed with no passkey; 3 remove W: a copy waits
    const W = await F.makePerson('inception'); all.W = W; certs[W.did] = await F.cert(W, { aud: origin, now: Date.now() - 5 * 60000 });
    // the first key change's id (ve1, returned when it was posted) is what the next one chains to, as in keo-cxview-wire-test.js
    await post('vault', O, 'member-add', { did: W.did });
    {
      const m2 = await ep.makeEpoch({ space: cxOf.vault, epoch: 2, prev: ve1, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([W.did]) });
      const e2 = await post('vault', O, 'epoch', m2.body, m2.copies);
      await post('vault', O, 'member-remove', { did: W.did });
      const m3 = await ep.makeEpoch({ space: cxOf.vault, epoch: 3, prev: e2, reason: 'remove', history: false, recipients: sealTo([O.did, Q.did, E.did]) });
      await post('vault', O, 'epoch', m3.body, m3.copies);
      await page.reload(); await sleep(2500);
      frame = await waitForWorld(page, 'homestar');
      if (hasBar) {
        const dot = await until(async () => { const b = await barState(frame); return b.dot && b.waiting === 1 ? b : null; }, 60000);
        check('after a reload the dot comes back by itself (the shell reads in the background, the bar asks again), and says one constellation waits', !!dot && /one constellation/.test(dot.tip || ''), dot || await barState(frame));
        check('the menu entry says "(1 waiting)"', (await menuItems(frame)).indexOf('Constellations ...  (1 waiting)') >= 0, await menuItems(frame));
      } else skipped('the dot after a reload', 'the package\'s boot bundle has no MenuBarEntry change');
      if (hasBar) {
        // The toast: keys wait, the window is closed, nothing has been said yet this session.
        const p0 = await signCount(); copies = [];
        const t = await until(async () => { const r = await readToast(frame); return r.toast ? r : null; }, 15000);
        check('the toast shows by itself: it says one constellation key needs approval and that opening them asks for the passkey once', !!t && /^1 constellation key needs your approval$/.test(t.title) && /passkey once/.test(t.text), t);
        check('it sits above the presence panel with its right edge level with the panel\'s, inside the screen', !!t && !!t.panel && Math.abs(t.toast.r - t.panel.r) < 2 && t.toast.b <= t.panel.y && t.panel.y - t.toast.b < 30 && t.toast.x >= 0 && t.toast.y >= 0 && t.toast.r <= t.vw && t.toast.b <= t.vh, t && [t.toast, t.panel, t.vw, t.vh]);
        // Overflow, measured on the characters: the two lines stay inside the notice and clear of the button, and the button's word inside the button
        check('no text overflows the notice: both lines are inside it (a margin of 8 px at the left and bottom, and clear of the button on the right), the title is at most two lines, the second line at most two', !!t && t.inkTitle && t.inkText && t.inkTitle.x >= t.toast.x + 8 && t.inkText.x >= t.toast.x + 8 && t.inkTitle.r <= t.btn.x - 4 && t.inkText.r <= t.btn.x - 4 && t.inkText.b <= t.toast.b - 8 && t.inkTitle.b <= t.inkText.y + 2 && t.inkTitle.h <= 36 && t.inkText.h <= 36, t && [t.toast, t.btn, t.inkTitle, t.inkText]);
        check('the notice\'s button says "Approve" and its word sits inside the button with room at both sides', !!t && t.btnText === 'Approve' && !!t.btnLabel && t.btnLabel.x >= t.btn.x + 6 && t.btnLabel.r <= t.btn.r - 6 && t.btnLabel.h <= t.btn.h, t && [t.btnText, t.btnLabel, t.btn]);
        check('its "Approve" is green', !!t && /47, ?158, ?91|#2f9e5b/i.test(t.btnFill || '') && t.btn && t.btn.r <= t.toast.r && t.btn.x >= t.toast.x, t && [t.btnFill, t.btn, t.toast]);
        check('showing it asked nothing: no passkey, no question, no copy fetched', (await signCount()) === p0 && await page.locator('#keo-confirm').isHidden() && copies.length === 0);
        await page.screenshot({ path: path.join(WORK, 'cxs-5-toast.png') });
        // A real click on the toast: the window opens and the shell's question comes; the passkey is not asked until the answer is Yes. Here the answer is No.
        await click(page, await toastBtnRect(frame), 'the toast\'s Approve');
        q = await answer(false);
        check('a click on the toast\'s "Approve" brings the shell\'s question (the same one the window\'s button brings)', q.title === 'Open the keys waiting for you?' && q.yes === 'Open keys' && /passkey once/.test(q.text), q);
        w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /not confirmed/.test(r.note) && r.rows.length === 4 ? r : null; }, 20000);
        check('No: the window is open with its rows, says nothing was sent, the passkey was not asked, no copy was fetched, and the toast is gone', !!w && /Nothing was sent/.test(w.note) && (await signCount()) === p0 && copies.length === 0 && (await readToast(frame)).toast === null && w.sections[0].title === 'Needs your approval', w && [w.note, w.sections]);
        const k2 = await keysOf(cxOf.vault);
        check('the add after the first key was followed with no passkey: the key of the second key change is held and is the one Node made, and the third is not held', k2[2] === hex(m2.key) && !k2[3], k2);
        // closing the window while the same keys wait must not bring the toast back
        await click(page, await partRect(frame, 'cxClose'), 'Close');
        await until(async () => (await readWin(frame)) === null, 5000);
        await sleep(1500);
        check('after the window is closed the toast does not come back for the same waiting keys, though the dot stays', (await readToast(frame)).toast === null && (await barState(frame)).waiting === 1);
        // Arming the toast again takes a number that went to nothing and came back: the bar's own setter is called twice here, which is a stand-in for a
        // key change made later, not what a person does.
        await sleep(10500);
        await frame.evaluate(() => { lively.identity.MenuBarEntry.setWaitingKeys(0); lively.identity.MenuBarEntry.setWaitingKeys(1); });
        const t2 = await until(async () => { const r = await readToast(frame); return r.toast ? r : null; }, 5000);
        check('(stand-in) when the number goes to none and back, the toast is shown again', !!t2 && /^1 constellation key needs your approval$/.test(t2.title), t2);
        copies = []; const p1 = await signCount();
        await click(page, await toastBtnRect(frame), 'the toast\'s Approve');
        await answer(true);
        w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^Opened/.test(r.note) ? r : null; }, 40000);
        check('Yes: the window says one key was opened, the authenticator was asked once, exactly the one copy (key change 3) was fetched, and the key is the one Node made', !!w && /^Opened 1 key\./.test(w.note) && (await signCount()) - p1 === 1 && copies.join() === '/c/vault/epoch/3' && (await keysOf(cxOf.vault))[3] === hex(m3.key), w && [w.note, copies]);
        const b = await until(async () => { const x = await barState(frame); return !x.dot ? x : null; }, 5000);
        check('and the dot is gone, the window has no first group, and there is no toast', !!b && (await readToast(frame)).toast === null && w.openBtns.length === 0 && w.waiting === 0, await barState(frame));
        const k3 = await keysOf(cxOf.vault);
        check('both the second and the third key are held now, the ones Node made', k3[2] === hex(m2.key) && k3[3] === hex(m3.key), k3);
      } else {
        skipped('the toast (shown, its place, its button, a click, no passkey on a No, not again after Close, a Yes)', 'the package\'s boot bundle has no MenuBarEntry change');
        if (hasMenu) await menuClick(frame, 'Constellations'); else await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
        w = await until(async () => { const r = await readWin(frame); return r && r.items && r.items.length === 4 && r.rows.every((x) => x.state) ? r : null; }, 40000);
        copies = []; const p1 = await signCount();
        await click(page, await partRect(frame, 'cxOpenKeys'), 'Approve');
        await answer(true);
        w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^Opened/.test(r.note) ? r : null; }, 40000);
        check('opening them asks the passkey once, fetches the one copy (key change 3), and says one key was opened', !!w && /^Opened 1 key\./.test(w.note) && (await signCount()) - p1 === 1 && copies.join() === '/c/vault/epoch/3' && (await keysOf(cxOf.vault))[3] === hex(m3.key), w && [w.note, copies]);
      }
    }

    phase = '7 the network';
    check('nothing in the window or the shell asked for anything outside the package and the host this test started', outside.length === 0, outside.slice(0, 5));
    check('the host was sent no POST by the page, only GETs (the POSTs this test made itself from Node are not counted)', pagePosts === 0 && posts > 0, [pagePosts, posts]);
    const unload = errors.filter((e) => /beforeunload/.test(e));
    const other = errors.filter((e) => unload.indexOf(e) < 0);
    check('the page raised no error', other.length === 0, other.slice(0, 5));
    phase = '8 making, joining and adding a friend, by real clicks';
    {
      if (!(await readWin(frame))) { if (hasMenu) await menuClick(frame, 'Constellations'); else await frame.evaluate(() => lively.identity.LocalConstellations.open()); }
      w = await until(async () => { const r = await readWin(frame); return r && r.items && r.rows.every((x) => x.state) ? r : null; }, 30000);
      let form = await readForm(frame);
      const P = form.parts, pink = /rgb\(204, ?0, ?87\)/, green = /47, ?158, ?91|#2f9e5b/i;
      const inPane = Object.keys(P).filter((n) => P[n] && P[n].box).every((n) => P[n].box.x >= form.pane.x - 0.5 && P[n].box.r <= form.pane.r + 0.5 && P[n].box.b <= form.pane.b + 0.5);
      check('the form is there: an address field, Add, Join, Make, and the four choices (Anyone, Only people I add, Private, New people read what came before)', ['cxAddress', 'cxAdd', 'cxJoin', 'cxMake', 'cxJoinOpen', 'cxJoinInvite', 'cxPrivate', 'cxHistory'].every((n) => !!P[n]) && ['Add', 'Join', 'Make', 'Anyone', 'Only people I add', 'Private', 'New people read what came before'].every((l) => Object.values(P).some((p) => p && p.label === l)), Object.keys(P).map((n) => [n, P[n] && P[n].label]));
      check('Add and Join are pink-edged, Make is the one green button; "Anyone" is chosen (pink with white text), "Only people I add" and "Private" are not, and "New people read what came before" is not available yet', pink.test(P.cxAdd.border) && pink.test(P.cxJoin.border) && green.test(P.cxMake.fill) && pink.test(P.cxJoinOpen.fill) && !pink.test(P.cxJoinInvite.fill) && !pink.test(P.cxPrivate.fill) && /20[0-9], ?20[0-9], ?20[0-9]/.test(P.cxHistory.border), Object.keys(P).map((n) => [n, P[n] && P[n].fill, P[n] && P[n].border]));
      check('everything in the form is inside the window and nothing overlaps (the field, three buttons, four choices, Close)', inPane && overlapping(P, ['cxAddress', 'cxAdd', 'cxJoin', 'cxMake', 'cxJoinOpen', 'cxJoinInvite', 'cxPrivate', 'cxHistory', 'cxClose']).length === 0 && P.cxHistory.box.r <= form.pane.r - 8 && P.cxJoinInvite.box.r <= form.pane.r - 8, [form.pane, overlapping(P, FORM)]);
      await page.screenshot({ path: path.join(WORK, 'cxs-6-form.png') });

      // what is refused before anything is asked
      let b8 = { posts: pagePosts, gets };
      await typeInto(page, frame, '');
      await click(page, await partRect(frame, 'cxMake'), 'Make');
      w = await until(async () => { const r = await readWin(frame); return r && r.note && /Type the address/.test(r.note) ? r : null; }, 8000);
      check('Make with nothing typed says so in words and asks nothing', !!w && await page.locator('#keo-confirm').isHidden() && pagePosts === b8.posts, w && w.note);
      await typeInto(page, frame, H.host + '/garden');
      await click(page, await partRect(frame, 'cxMake'), 'Make');
      w = await until(async () => { const r = await readWin(frame); return r && r.note && /To make a constellation/.test(r.note) ? r : null; }, 8000);
      check('Make with an address that is not host/c/name says how it is written, as an error, asks nothing and sends nothing', !!w && /\/c\//.test(w.note) && await page.locator('#keo-confirm').isHidden() && pagePosts === b8.posts && /204, ?0, ?87/.test(w.noteColor || ''), w && [w.note, w.noteColor]);

      // choose: only people I add, private, new people read what came before
      await click(page, await partRect(frame, 'cxJoinInvite'), 'Only people I add');
      await click(page, await partRect(frame, 'cxPrivate'), 'Private');
      form = await readForm(frame);
      check('choosing "Only people I add" and "Private" turns them pink and makes "New people read what came before" available (no longer greyed)', pink.test(form.parts.cxJoinInvite.fill) && !pink.test(form.parts.cxJoinOpen.fill) && pink.test(form.parts.cxPrivate.fill) && !/20[0-9], ?20[0-9], ?20[0-9]/.test(form.parts.cxHistory.border), form.parts);
      await click(page, await partRect(frame, 'cxHistory'), 'New people read what came before');
      form = await readForm(frame);
      check('...and choosing that turns it pink too', pink.test(form.parts.cxHistory.fill), form.parts.cxHistory);
      await click(page, await partRect(frame, 'cxPrivate'), 'Private');
      form = await readForm(frame);
      check('turning "Private" off drops the past with it and greys that choice again', !pink.test(form.parts.cxPrivate.fill) && !pink.test(form.parts.cxHistory.fill) && /20[0-9], ?20[0-9], ?20[0-9]/.test(form.parts.cxHistory.border), form.parts);
      await click(page, await partRect(frame, 'cxPrivate'), 'Private');
      await click(page, await partRect(frame, 'cxHistory'), 'New people read what came before');

      // Make, a private constellation by invitation, by real clicks
      await typeInto(page, frame, 'HTTP://' + H.host + '/c/Club/');
      b8 = { posts: pagePosts, sign: await signCount() };
      await sleep(10500);
      await click(page, await partRect(frame, 'cxMake'), 'Make');
      q = await answer(true);
      check('the shell asks its question, naming the address as it read it, and says: owner, only the people you add, private, and that new people can read what came before', q.title === 'Make the constellation ' + A('club') + '?' && q.yes === 'Make' && /owner/.test(q.text) && /Only the people you add may join/.test(q.text) && /private/.test(q.text) && /can read what was posted before/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /is made/.test(r.note) && r.items && r.items.indexOf(A('club')) >= 0 && r.rows.some((x) => x.address === A('club') && x.state) ? r : null; }, 60000);
      check('the window says it is made and that its first key is made, the field is clear, and the row reads "Keys open"', !!w && new RegExp(A('club') + ' is made, and you are its owner\\. Its first key is made\\.').test(w.note) && w.address === '' && (w.rows.find((x) => x.address === A('club')) || {}).state === 'Keys open', w && [w.note, w.address, w.rows.map((r) => [r.address, r.state])]);
      let hs = await (await fetch(origin + '/c/club')).json();
      check('the host holds it: two entries (the genesis and the first key change), by invitation, private, with the past shared; the page posted exactly two events', hs.seq === 2 && hs.policy.join === 'invite' && hs.policy.sealed === true && hs.policy.history === true && pagePosts - b8.posts === 2, [hs, pagePosts - b8.posts]);
      const keyPrompts = (await signCount()) - b8.sign;
      note('passkey assertions asked for Make of a private constellation (the first write to this host in the session): ' + keyPrompts);
      check('the authenticator was asked once for it (the certificate for this host)', keyPrompts === 1, keyPrompts);
      cxOf.club = hs.cx;
      check('its row has an "Add a friend" button (the person owns it) and no "Give the key"', !!(await rowBtnRect(frame, 'cxInvite', A('club'))) && !(await rowBtnRect(frame, 'cxGive', A('club'))));
      check('a row the person only belongs to has neither (vault)', !(await rowBtnRect(frame, 'cxInvite', A('vault'))) && !(await rowBtnRect(frame, 'cxGive', A('vault'))));

      // a friend, and adding them from the row
      await page.evaluate(async (a) => { await window.keoContacts.ensure(); await window.keoContacts.add(a.did, 'Eve'); await window.keoWiki.pin(a.did, a.log); }, { did: E.did, log: E.log });
      await click(page, await rowBtnRect(frame, 'cxInvite', A('club')), 'Add a friend');
      const eveRect = await until(() => menuItemRect(frame, 'Eve'), 8000);
      check('"Add a friend" opens a menu of the friends the person added, by the name they gave', !!eveRect, eveRect);
      await page.screenshot({ path: path.join(WORK, 'cxs-7-friends.png') });
      await click(page, eveRect, 'Eve');
      b8.posts = pagePosts; b8.sign = await signCount();
      q = await answer(true);
      check('the shell asks its question naming the friend by the name chosen, the constellation, that they are in at once and that giving the key is one more step; it shows no DID', q.title === 'Add Eve to ' + A('club') + '?' && /in at once/.test(q.text) && /one more step/.test(q.text) && !/did:keo/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /Eve is in/.test(r.note) && (r.rows.find((x) => x.address === A('club')) || {}).state === 'The key is due' ? r : null; }, 60000);
      check('the window says Eve is in and that the key must be given, and the row now reads "The key is due" with its own group', !!w && /Give the key so they can read it\./.test(w.note) && w.sections.some((s) => s.title === 'The key is due') && /1 person has come in since the last key/.test((w.rows.find((x) => x.address === A('club')) || {}).sentence || ''), w && [w.note, w.sections, w.rows.map((r) => [r.address, r.state])]);
      check('the page posted one event, and the authenticator was not asked again', pagePosts - b8.posts === 1 && (await signCount()) === b8.sign, [pagePosts - b8.posts, (await signCount()) - b8.sign]);
      const giveRect = await rowBtnRect(frame, 'cxGive', A('club'));
      form = await readForm(frame);
      check('the row has a green "Give the key" button inside its row, clear of "Add a friend" and clear of the sentence above it', !!giveRect && !!(await rowBtnRect(frame, 'cxInvite', A('club'))) && (await frame.evaluate((src) => { const w = (new Function('return ' + src))(); let g = null, a = null, row = null, sen = null; (function walk(m) { if (m.name === 'cxRow') row = m; if (m.name === 'cxSentence' && row && !g) sen = m; if (m.name === 'cxGive' && m._address) g = [m, row]; if (m.name === 'cxInvite' && m._address) a = [m, row]; (m.submorphs || []).forEach(walk); })(w.targetMorph); const bx = (m) => m.renderContext().shapeNode.getBoundingClientRect(); const gb = bx(g[0]), ab = bx(a[0]), rb = bx(g[1]); const rg = document.createRange(); rg.selectNodeContents(sen.renderContext().shapeNode); const textBottom = rg.getBoundingClientRect().bottom; return gb.right <= ab.x && gb.x >= rb.x && ab.right <= rb.right && gb.bottom <= rb.bottom + 0.5 && textBottom <= gb.y + 0.5 && /47, ?158, ?91|#2f9e5b/i.test(String(g[0].getFill())); }, WIN)), giveRect);
      await page.screenshot({ path: path.join(WORK, 'cxs-8-give.png') });

      // giving the key
      b8.posts = pagePosts; b8.sign = await signCount();
      await sleep(10500);
      await click(page, giveRect, 'Give the key');
      q = await answer(true);
      check('the shell asks its question: what is done, for how many, that it is sealed to each person\'s own mail key and that the host never holds it', q.title === 'Give out the key of ' + A('club') + '?' && q.yes === 'Give the key' && /gives the key to 1 person who came in/.test(q.text) && /never holds it/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /is given to 1 person/.test(r.note) && (r.rows.find((x) => x.address === A('club')) || {}).state === 'Keys open' ? r : null; }, 60000);
      check('the window says the key is given to one person, and the row is back to "Keys open" with no "Give the key"', !!w && !(await rowBtnRect(frame, 'cxGive', A('club'))) && !w.sections.some((s) => s.title === 'The key is due'), w && [w.note, w.sections]);
      check('one more event, and the authenticator was not asked again', pagePosts - b8.posts === 1 && (await signCount()) === b8.sign, [pagePosts - b8.posts, (await signCount()) - b8.sign]);
      {
        const rd = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name: 'club', get: async (u) => { const x = await fetch(u); return { status: x.status, ok: x.ok, body: await x.json().catch(() => null) }; } });
        const e2 = rd.ok && rd.reader.epoch(2), dl = rd.ok && await cl.fetchCopy({ origin, name: 'club', get: async (u) => { const x = await fetch(u); return { status: x.status, ok: x.ok, body: await x.json().catch(() => null) }; }, reader: rd.reader, epoch: 2, did: E.did });
        const opened = dl && dl.ok && await ep.openEpoch(e2.body, E.ctx, { sealedTo: e2.sealedTo, download: dl.download });
        check('Eve (Node, the real library) opens her copy of the new key to the key the page holds, and the log reads to the end with no entry disputed', !!opened && hex(opened.key) === (await keysOf(cxOf.club))[2] && rd.reader.info().disputed.length === 0 && rd.reader.plan().due === false, [rd.ok, rd.reader && rd.reader.plan()]);
      }

      // joining a constellation Node made
      await post('nodeplain', O, 'genesis', { name: 'nodeplain', host: H.host, policy: { join: 'open' } });
      await typeInto(page, frame, A('nodeplain'));
      b8.posts = pagePosts;
      await sleep(10500);
      await click(page, await partRect(frame, 'cxJoin'), 'Join');
      q = await answer(true);
      check('Join asks the shell\'s question: the address, "as yourself", and that everyone in it can see you are a member', q.title === 'Join the constellation ' + A('nodeplain') + '?' && q.yes === 'Join' && /as yourself/.test(q.text) && /can see that you are a member/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^You joined/.test(r.note) && r.items && r.items.indexOf(A('nodeplain')) >= 0 && r.rows.some((x) => x.address === A('nodeplain') && x.state) ? r : null; }, 60000);
      check('the window says the person joined; it is on the list as "Not private"; the page posted one event; the field is clear', !!w && (w.rows.find((x) => x.address === A('nodeplain')) || {}).state === 'Not private' && pagePosts - b8.posts === 1 && w.address === '', w && [w.note, pagePosts - b8.posts]);
      form = await readForm(frame);
      check('after all of it the form is still inside the window and overlaps nothing, and the window is on the screen', overlapping(form.parts, ['cxAddress', 'cxAdd', 'cxJoin', 'cxMake', 'cxJoinOpen', 'cxJoinInvite', 'cxPrivate', 'cxHistory', 'cxClose']).length === 0 && form.win.y >= 0 && form.win.b <= 1000, [form.win, overlapping(form.parts, FORM)]);
      await page.screenshot({ path: path.join(WORK, 'cxs-9-after.png') });
      check('nothing in phase 8 went outside the package and the host', outside.length === 0, outside.slice(0, 5));
    }

    note((notRun ? notRun + ' check(s) NOT RUN because the package lacks the MenuBarEntry change; ' : 'every check ran (the package has the MenuBarEntry change); ') + 'screenshots are in ' + WORK);
  } catch (e) {
    console.log('FAIL test aborted in phase ' + phase + ': ' + (e && e.stack || e));
    console.log('errors seen: ' + JSON.stringify(errors.slice(-8)));
    failed++;
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed, ' + notRun + ' not run (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH [' + phase + ']', e); process.exit(2); });
