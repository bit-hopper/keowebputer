// The Constellations window (kernel lively.identity.LocalConstellations, opened from the menu bar's own "Constellations ..." entry) as a person uses it: real mouse
// clicks and real keys, against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository) and a virtual
// authenticator. The private constellations other people made are made in Node from real identity logs and put on the host over HTTP, with the page's identity in
// some of them (the wire test, keo-cxview-wire-test.js, covers the bridge ops one by one; this one is about what a person sees and does).
// The window is DOM in a Box (like the kernel's own constellations browser): a tab bar over a pane, read here through its data-lcx attributes and its computed style.
// What is looked at:
//   - the entry "Constellations ..." is in the TOP level of the menu, right after "Friends ...", not in the Identity submenu; the window opens from it;
//   - with no name on any host the window says "Register with a host first", Create and Join are dimmed and a click on one does nothing and asks nothing, the
//     card's button opens the webIDs window; after a name is claimed the "My constellations" tab reads the records again and the pills are lit up;
//   - the frame: purple, titled "Constellations", Create and Join centred in the bar, the active one lit, Back at the far left of the bar on every screen but the
//     list, the search a rounded pill with margins (shown only when the list has rows), the host list inside the pane;
//   - JOIN: "Look up" with nothing typed, with a webID, with a name the host does not hold, each said in words, nothing asked of the person and nothing but one
//     plain GET sent; a found constellation shows its people, who may join and whether it is private; an invitation-only one says to ask an owner or an admin
//     and offers "Add to my list" (the shell's question; No lists nothing; Yes lists it); an open one has Join; editing the address drops what was looked up; Enter
//     looks up;
//   - five kinds of constellation (copies that wait, a removal, a plain one, one the host does not hold, one the person was never in) each show their own state in
//     words with its own colour (never the accent), and a sentence; the rows are grouped by what the person has to do, each group with its count; the ONE
//     "Approve" button is on the header of the first group; the last group folds and opens by a real click and asks the shell nothing;
//   - "Approve": its question says what happens; No opens nothing and asks the authenticator for nothing; Yes asks it once, opens exactly the keys made for the
//     person, says how many, says in words what did not open, and the group goes;
//   - the TOAST ("2 constellation keys need your approval", above the presence panel): not shown while the window is open; shown by itself when keys wait and the
//     window is closed (after a reload); showing it asks nothing; a click on its Approve opens the window and the shell's question, and only a Yes asks the
//     authenticator; not shown again after the window is closed while the same keys wait;
//   - Remove asks nothing, takes one off the list and says the keys already held stay; closing and opening again reads the same list from the shell;
//   - the dot on the identity entry in the menu bar follows the number of constellations that wait, and the menu entry says "(n waiting)" (needs the MenuBarEntry
//     change in the package's boot bundle: when it is not there those checks are reported as NOT RUN, not as passed);
//   - nothing in the window asked the network for anything outside the package and the hosts this test started, and the page sent the host no POST until it was
//     asked to write;
//   - CREATE (phase 8), by real clicks: three choices (Public; Private; Private, anyone may ask to join), each with a name form whose Host row lists exactly the hosts
//     the person holds a name on; a refused name is said in the shell's words before any question; the checkbox "New people can read what came before" is only on the
//     private forms; the shell's question names the address and what will be sent; each choice puts the right policy on the host (public: open, not sealed; private:
//     by invitation, sealed; private, anyone may ask: open, sealed); Enter in the name field creates; the new row reads "Keys open" with "Add a friend" and no "Give the
//     key"; "Add a friend" lists the friends the person added, in the window; choosing one asks the shell's question naming the friend, and adding makes the row read "The
//     key is due" with "Give the key", which gives out the key (the friend's copy opens, in Node, to the key the page holds); Join of an open constellation Node made.
//   - CLUSTERS (phase 9): a cluster of a plain constellation and a private one are made through the shell (cx.makeroom); the host's own summary names the parent of
//     each; the list draws each as a cluster (a card mark, a line "Cluster in <constellation>" on the row of the name and the address, in no accent or state colour,
//     sentences that say cluster), with the same states, groups and buttons as a constellation, and the constellations beside them as before; the search finds one.
// NOT covered: a real authenticator (a virtual one shows no prompt timing), a host on a real network or over TLS, the desktop app, a headed run, a list long enough to
// scroll, the toast's going away by itself after thirty seconds.
// Needs a package whose kernel files hold the DOM LocalConstellations and the cx* methods (cxLookup too) of LocalIdentity, and the shell files with `cx.lookup`.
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
// The rectangle (in page coordinates) of a morph, or of a DOM node when `pick` returns one.
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };

const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "LocalConstellationsWindow"); return ws[ws.length - 1] || null; })()';
// a node of the window by a CSS selector (data-lcx names what a person would call it); `all` is every node that matches
const selRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w && w.targetMorph.renderContext().shapeNode.querySelector(s.sel); }, { win: WIN, sel });
const L = (n) => '[data-lcx=' + n + ']';
const rowSel = (address, n) => '[data-lcx=row][data-address="' + address + '"] ' + L(n);
const clickSel = async (page, frame, sel) => click(page, await selRect(frame, sel), sel);
// what the window shows, as a person sees it: its words, the cards (address, state word and colour, sentence, buttons), the groups in the order drawn, the tabs, the
// note, the fields, and where things are
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const m = w.targetMorph, root = m.renderContext().shapeNode;
  const q = (s) => root.querySelector(s), qa = (s) => Array.from(root.querySelectorAll(s)), L = (n) => '[data-lcx=' + n + ']';   // L again: this runs in the page
  const vis = (n) => !!n && n.getBoundingClientRect().width > 0 && getComputedStyle(n).display !== 'none';
  const box = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const cs = (n, k) => (n ? getComputedStyle(n)[k] : null);
  const txt = (n) => (n ? n.textContent.trim() : null);
  const content = q('.lcx-content');
  const cards = qa('[data-lcx=row]').map((c) => { const st = c.querySelector('[data-lcx=state]'), kn = c.querySelector('[data-lcx=kind]'); return { address: c.getAttribute('data-address'), name: txt(c.querySelector('[data-lcx=name]')), state: txt(st).replace(/^[a-z_]+(?=[A-Z])/, ''), color: cs(st, 'color'), sentence: txt(c.querySelector('[data-lcx=sentence]')), actions: Array.from(c.querySelectorAll('.lcx-actions button')).map((b) => b.getAttribute('data-lcx')), box: box(c),
    // what kind of thing the card says it is: the card's own mark, the line naming the constellation a cluster is in (none on a constellation), and where the head's three parts lie
    kind: c.getAttribute('data-kind'), chip: kn ? txt(kn).replace(/^[a-z_]+(?=[A-Z])/, '') : null, chipBox: box(kn), nameBox: box(c.querySelector('[data-lcx=name]')), addrBox: box(c.querySelector('.lcx-card-addr')) }; });
  const sections = []; let cur = null;
  Array.from(content.children).forEach((k) => { if (k.classList.contains('lcx-sec')) { cur = { title: txt(k.querySelector('[data-lcx=section-title]')), count: txt(k.querySelector('[data-lcx=section-count]')), rows: [], box: box(k), hasApprove: !!k.querySelector('[data-lcx=approve]') }; sections.push(cur); } else if (k.getAttribute('data-lcx') === 'row' && cur) cur.rows.push(k.getAttribute('data-address')); });
  const tab = (n) => { const b = q(L(n)); return b ? { box: box(b), on: b.classList.contains('active'), disabled: b.getAttribute('aria-disabled') === 'true', bg: cs(b, 'backgroundImage'), opacity: cs(b, 'opacity'), color: cs(b, 'color'), text: txt(b) } : null; };
  const n = q(L('note')), ap = q(L('approve')), st = q(L('state'));
  const hostTrig = q(L('host')), found = q(L('found'));
  const inp = (s) => { const i = q(s); return i ? i.value : undefined; };
  return { title: w.getTitle ? w.getTitle() : null, view: m._view, items: m._items && m._items.map((r) => r.address), busy: !!m._busy, registered: m._registered, hosts: m._hosts.slice(), waiting: m._notice ? m._notice.waiting : 0,
    cards, sections, tabs: { list: tab('tab-list'), create: tab('tab-create'), join: tab('tab-join'), back: tab('back') },
    note: n ? { text: txt(n), cls: n.className, color: cs(n, 'color'), box: box(n) } : null,
    approve: ap ? { box: box(ap), text: txt(ap), bg: cs(ap, 'backgroundImage'), color: cs(ap, 'color') } : null, approveWhat: txt(q(L('approve-what'))),
    header: txt(q('.lcx-hdr')), emptyText: q(L('empty')) ? txt(q(L('empty'))) : null, banner: q(L('register')) ? { text: txt(q(L('register'))), box: box(q(L('register'))), btn: !!q(L('register-open')) } : null,
    search: { shown: vis(q('.lcx-searchrow')), box: box(q('.lcx-search')), radius: cs(q('.lcx-search'), 'borderTopLeftRadius'), value: inp(L('search')) },
    address: inp(L('address')), name: inp(L('name-input')), host: hostTrig ? txt(hostTrig.querySelector('span:not(.lcx-ms)')) : null, hostOptions: qa(L('host-option')).map(txt), hostOpen: !!q(L('host-list')),
    kinds: qa('[data-lcx^=kind-]').map((b) => ({ id: b.getAttribute('data-lcx'), text: txt(b), box: box(b) })), formHeader: txt(q(L('form-header'))),
    history: q(L('history')) ? { checked: q(L('history')).getAttribute('aria-checked') === 'true', text: txt(q(L('history'))) } : null,
    found: found ? { text: txt(found), name: txt(found.querySelector('.lcx-found-n')), address: txt(found.querySelector('.lcx-found-a')), facts: Array.from(found.querySelectorAll('.lcx-facts div')).map((d) => d.querySelector('span:last-child').textContent), invite: !!q(L('invite-only')), addlist: !!q(L('addlist')), box: box(found) } : null,
    join: !!q(L('join')), lookup: !!q(L('lookup')), lookupStatus: txt(q(L('lookup-status'))), friends: qa(L('friend')).map(txt), friendsOpen: !!q(L('friends')),
    winBox: box(root), contentBox: box(content), barBox: box(q('.lcx-bar')), winBg: cs(w.renderContext().shapeNode, 'backgroundImage'), winClass: w.renderContext().shapeNode.className, winNodeBox: box(w.renderContext().shapeNode),
    texts: Array.from(root.querySelectorAll('*')).filter((x) => x.children.length === 0 && vis(x)).map((x) => x.textContent.trim()).filter(Boolean), stateColor: cs(st, 'color') };
}, WIN);
const menuItems = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); return e.morphMenuItems().map((i) => i[0]); });
const identityItems = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); const id = e.morphMenuItems().find((i) => i[0] === 'Identity'); return id && Array.isArray(id[1]) ? id[1].map((i) => i[0]) : null; });
// an entry of the TOP level of the menu (the Constellations entry lives there, not in the Identity submenu), by its label or the start of it
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === l || i[0].indexOf(l) === 0)[1](); }, label);
// The line under the group title says what Approve will do. The number is worked out HERE from the cards that are drawn (the keys each waiting card says it holds), not read from the header.
function headerCheck(w) {
  const waitRows = w.cards.filter((r) => r.state === 'Waiting for your approval');
  const keys = waitRows.reduce((s, r) => s + Number((/^(\d+) keys? made for you/.exec(r.sentence || '') || [0, 0])[1]), 0);
  const want = 'Approve opens ' + keys + (keys === 1 ? ' key' : ' keys') + ' made for you, in ' + waitRows.length + (waitRows.length === 1 ? ' constellation' : ' constellations') + '. Your passkey is asked once.';
  check('the line under "Needs your approval" says what Approve opens (' + keys + ' key' + (keys === 1 ? '' : 's') + ' in ' + waitRows.length + '): the keys the waiting cards hold, in how many constellations, for one passkey prompt', keys > 0 && w.approveWhat === want, [want, w.approveWhat]);
}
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
  const ink = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }); let b = null, t2; while ((t2 = tw.nextNode())) { const r = document.createRange(); r.selectNodeContents(t2); const q = r.getBoundingClientRect(); b = b ? { x: Math.min(b.x, q.x), y: Math.min(b.y, q.y), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.x, y: q.y, r: q.right, b: q.bottom }; } if (b) { b.w = b.r - b.x; b.h = b.b - b.y; } return b; };
  const tt = kids.find((k) => k.name === 'toastTitle'), tx = kids.find((k) => k.name === 'toastText');
  return Object.assign(out, { title: say('toastTitle'), text: say('toastText'), btn: box(btn), btnFill: fill && fill.toString ? fill.toString() : null, btnLabel: ink(btn && btn.label), btnText: btn && btn.label ? btn.label.textString : null, inkTitle: ink(tt), inkText: ink(tx), boxTitle: box(tt), boxText: box(tx) });
});
const toastBtnRect = (frame) => rectOf(frame, () => { const t = $world.submorphs.filter((m) => m.name === 'KeysToast')[0]; return t && t.submorphs.find((k) => k.name === 'toastOpenKeys'); });
// the window's own close control (the frame's)
const closeRect = (frame) => rectOf(frame, (s) => { const w = (new Function('return ' + s))(); return w && w.closeButton; }, WIN);
const barState = (frame) => frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); const b = lively.identity.MenuBarEntry; return { has: typeof b.setWaitingKeys === 'function', waiting: b.waitingKeys, dot: !!(e && e._unreadDot), tip: e && e.getToolTip ? e.getToolTip() : null }; });
// real typing into one of the window's fields: click it, select what is there, type; read back and do it again if a key was lost to the field taking focus
const typeInto = async (page, frame, sel, text) => {
  for (let k = 0; k < 4; k++) {
    await clickSel(page, frame, sel); await sleep(150);
    await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
    if (text) await page.keyboard.type(text, { delay: 8 });
    await sleep(100);
    const got = await frame.evaluate(([src, s]) => { const w = (new Function('return ' + src))(); const i = w.targetMorph.renderContext().shapeNode.querySelector(s); return i ? i.value : null; }, [WIN, sel]);
    if (got === (text || '')) return;
  }
};
const purple = /rgb\(103, ?58, ?183\)/, pink = /rgb\(204, ?0, ?87\)/;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'cxs-host-' + process.pid), dev: true, port: 0 });
  const toClose = [H], origin = 'http://' + H.host;
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxs-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; host ' + H.host);
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [];
  // the name the shell wants before it makes or joins anything is first claimed on a SECOND host (tests/claim-name.js), the one the window's Host row then lists alone;
  // its requests are kept apart, and one check says they were that claim and nothing more
  let regHost = null; const regReqs = [];
  // POSTs the BROWSER sends to the host (the test's own POSTs, made from Node to set constellations up, do not pass here)
  let pagePosts = 0;
  ctx.on('request', (r) => { try { if (r.method() === 'POST' && new URL(r.url()).host === H.host) pagePosts++; } catch (e) { /* not a url */ } });
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; try { if (new URL(u).host === H.host) return; if (regHost && new URL(u).host === regHost) { regReqs.push(r.method() + ' ' + u); return; } } catch (e) { /* not a url */ } outside.push(r.method() + ' ' + u); });
  // counts what the page asks of the microphone and camera (and passes it on): phase 10 says opening a cluster turns neither on
  await ctx.addInitScript("(() => { if (window.__cc) return; window.__cc = { gum: [] }; const md = navigator.mediaDevices, gum = md && md.getUserMedia && md.getUserMedia.bind(md); if (gum) md.getUserMedia = (c) => { window.__cc.gum.push(JSON.stringify(c)); return gum(c); }; })();");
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
    let gets = 0, copies = []; const summaryGets = [];
    H.server.on('request', (req) => { if (req.method === 'GET') { gets++; if (/\/copy\//.test(req.url)) copies.push(req.url.replace(/\/copy\/.*/, '')); if (/^\/c\/[^\/?]+$/.test(req.url)) summaryGets.push(req.url); } });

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

    phase = '2 the menu, the window, and no name on any host yet';
    const items = await menuItems(frame);
    const idItems = await identityItems(frame);
    const hasMenu = items.some((l) => /^Constellations \.\.\./.test(l));
    check('"Constellations ..." is an entry of the top level of the menu, right after "Friends ..."', hasMenu && items.indexOf(items.find((l) => /^Constellations/.test(l))) === items.indexOf('Friends ...') + 1, items);
    check('...and is not in the Identity submenu', !!idItems && !idItems.some((l) => /^Constellations/.test(l)), idItems);
    const bar0 = await barState(frame);
    const hasBar = bar0.has;
    const openWindow = async () => { if (hasMenu) await menuClick(frame, 'Constellations ...'); else await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); }))); };
    if (!hasMenu) note('the package\'s boot bundle has no menu entry: opening the window directly');
    await openWindow();
    let w = await until(async () => { const r = await readWin(frame); return r && r.items && r.registered !== null ? r : null; }, 30000);
    check('the window opens and reads the shell', !!w, w);
    check('it is titled "Constellations" and framed in the kernel\'s purple (the frame\'s own background)', !!w && w.title === 'Constellations' && /lcx-chrome/.test(w.winClass) && purple.test(w.winBg || ''), w && [w.title, w.winClass, w.winBg]);
    check('with no name on any host: the card says "Register with a host first" and has its button, Create and Join are dimmed, "My constellations" is the lit tab, and there is no Back and no search', !!w && w.registered === false && !!w.banner && /Register with a host first/.test(w.banner.text) && w.banner.btn && w.tabs.create.disabled && w.tabs.join.disabled && +w.tabs.create.opacity < 0.6 && w.tabs.list.on && !w.tabs.back && !w.search.shown, w && [w.registered, w.banner, w.tabs, w.search.shown]);
    check('the list is empty and the card is all there is (no "No constellations" text under it)', !!w && w.items.length === 0 && w.emptyText === null && w.sections.length === 0, w && [w.items, w.emptyText]);
    await page.screenshot({ path: path.join(WORK, 'cxs-0-register.png') });
    {
      const g0 = gets, p0 = posts, s0 = await signCount();
      await clickSel(page, frame, L('tab-create'));
      await sleep(600);
      const w2 = await readWin(frame);
      check('a click on a dimmed Create does nothing: still the list, nothing asked of the person, nothing sent', !!w2 && w2.view === 'list' && await page.locator('#keo-confirm').isHidden() && gets === g0 && posts === p0 && (await signCount()) === s0, w2 && w2.view);
      await clickSel(page, frame, L('tab-join'));
      await sleep(600);
      check('...and the same for Join', (await readWin(frame)).view === 'list' && await page.locator('#keo-confirm').isHidden());
      await clickSel(page, frame, L('register-open'));
      const wid = await until(() => frame.evaluate(() => $world.submorphs.some((m) => m.name === 'WebIDWindow')), 20000);
      check('the card\'s "Register with a host" opens the webIDs window', wid === true);
      await frame.evaluate(() => { $world.submorphs.filter((m) => m.name === 'WebIDWindow').forEach((m) => m.remove()); });   // closed from here: its own close control is the webIDs test's business
    }
    // the person claims a name (on a second host, as the helper always does); the tab then reads the records again
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar); regHost = registrar.host;
    // the registrar's address is known only now, after its claim was made, so its requests were taken for outside ones: moved here
    for (let i = outside.length - 1; i >= 0; i--) { let h = null; try { h = new URL(outside[i].replace(/^[A-Z]+ /, '')).host; } catch (e) { /* not a url */ } if (h === regHost) regReqs.unshift(outside.splice(i, 1)[0]); }
    check('(setup) a name is claimed on a second host; that host saw one POST, the claim, and otherwise only the reads of its key and of how it takes in names', regReqs.filter((x) => /^POST /.test(x)).length === 1 && regReqs.every((x) => /\/handles\b|\.well-known|\/registration$/.test(x)), regReqs);
    await clickSel(page, frame, L('tab-list'));
    w = await until(async () => { const r = await readWin(frame); return r && r.registered === true ? r : null; }, 15000);
    check('"My constellations" reads the names again: the card is gone, Create and Join are lit up (no longer dimmed), the list says it is empty, and Host knows the second host', !!w && !w.banner && !w.tabs.create.disabled && !w.tabs.join.disabled && +w.tabs.create.opacity === 1 && w.hosts.join() === regHost && /No constellations on your list yet/.test(w.emptyText || ''), w && [w.banner, w.tabs, w.hosts, w.emptyText]);
    {
      const bb = w.barBox, wb = w.winBox, c = w.tabs;
      const mid = (c.list.box.x + c.join.box.r) / 2, barMid = (bb.x + bb.r) / 2;
      check('the tab "My constellations" and the pills Create and Join sit in the middle of the bar (their group is centred), in one row', Math.abs(mid - barMid) < 12 && Math.abs(c.list.box.y - c.create.box.y) < 3 && Math.abs(c.create.box.y - c.join.box.y) < 3 && c.list.box.r <= c.create.box.x + 1 && c.create.box.r <= c.join.box.x + 1, [mid, barMid, c]);
      check('the empty list has no search row (a search over nothing is not offered)', !w.search.shown);
    }
    await page.screenshot({ path: path.join(WORK, 'cxs-1-empty.png') });

    phase = '3 Join: look up, and the list';
    await clickSel(page, frame, L('tab-join'));
    w = await until(async () => { const r = await readWin(frame); return r && r.view === 'join' ? r : null; }, 8000);
    check('Join shows its screen: "Join a constellation", the address field with Look up under it, and Back at the far left of the bar; Join is the lit pill and Create is not', !!w && w.header === 'Join a constellation' && w.lookup && w.address === '' && !!w.tabs.back && w.tabs.back.box.x - w.barBox.x < 20 && w.tabs.back.box.r < w.tabs.list.box.x && w.tabs.join.on && !w.tabs.create.on && /rgb\(103, ?58, ?183\)/.test(w.tabs.join.bg || '') && !/rgb\(103, ?58, ?183\)/.test(w.tabs.create.bg || ''), w && [w.header, w.tabs.back, w.tabs.join.on, w.tabs.create.on]);
    check('Look up says what it does and that nothing is joined', !!w && w.lookupStatus === 'Looks the address up. Nothing is joined yet.', w && w.lookupStatus);
    await page.screenshot({ path: path.join(WORK, 'cxs-2-join.png') });
    {
      let b = { gets, posts, sign: await signCount(), s: summaryGets.length };
      const quiet = async () => await page.locator('#keo-confirm').isHidden() && posts === b.posts && (await signCount()) === b.sign;
      await clickSel(page, frame, L('lookup'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note ? r : null; }, 8000);
      check('Look up with nothing typed says to type an address, as an error, asks nothing and sends nothing', !!w && /Type or paste the address/.test(w.note.text) && /error/.test(w.note.cls) && gets === b.gets && await quiet(), w && w.note);
      await typeInto(page, frame, L('address'), 'maya@example.com');
      await clickSel(page, frame, L('lookup'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note && /webID/.test(r.note.text) ? r : null; }, 8000);
      check('a webID typed where an address belongs is refused in words, with no request to any host', !!w && /not a constellation/.test(w.note.text) && gets === b.gets && await quiet(), w && w.note);
      check('what was typed stays in the field', !!w && w.address === 'maya@example.com', w && w.address);
      await typeInto(page, frame, L('address'), A('nothere'));
      await clickSel(page, frame, L('lookup'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note && /no such constellation/.test(r.note.text) ? r : null; }, 15000);
      check('a name the host does not hold says "There is no such constellation on that host.", in the error colour, with no Join and nothing found; one plain GET of /c/nothere was made, nothing was asked of the person and nothing was POSTed', !!w && /error/.test(w.note.cls) && !w.found && !w.join && summaryGets.length - b.s === 1 && summaryGets[summaryGets.length - 1] === '/c/nothere' && await quiet(), w && [w.note, summaryGets.slice(b.s)]);
      b = { gets, posts, sign: await signCount(), s: summaryGets.length };
      await typeInto(page, frame, L('address'), 'HTTP://' + H.host + '/c/Vault/');
      await clickSel(page, frame, L('lookup'));
      w = await until(async () => { const r = await readWin(frame); return r && r.found ? r : null; }, 15000);
      check('an invitation-only private one (vault) shows its name and address as the shell read them, "3 members", "Only people the owner adds can join" and "Private", and no Join', !!w && w.found.name === 'vault' && w.found.address === A('vault') && w.found.facts.join('|') === '3 members|Only people the owner adds can join|Private' && !w.join, w && w.found);
      check('it says to ask an owner or an admin, and offers "Add to my list"; one GET of /c/vault, no question, no passkey, no POST', !!w && w.found.invite && /Ask an owner or an admin to add you/.test(w.found.text) && w.found.addlist && summaryGets.length - b.s === 1 && summaryGets[summaryGets.length - 1] === '/c/vault' && await quiet(), w && [w.found, summaryGets.slice(b.s)]);
      await page.screenshot({ path: path.join(WORK, 'cxs-3-found-invite.png') });
      await typeInto(page, frame, L('address'), 'x');
      w = await readWin(frame);
      check('typing in the address field drops what was looked up (the card and its buttons are gone): it was found for another address', !!w && !w.found && w.lookup && w.address === 'x', w && [w.found, w.address]);
      await typeInto(page, frame, L('address'), A('plain'));
      await page.keyboard.press('Enter');
      w = await until(async () => { const r = await readWin(frame); return r && r.found ? r : null; }, 15000);
      check('Enter in the address field looks up: an open, not private one (plain) shows "Anyone may join" and "Not private", the Join button, and the sentence that you will be asked first', !!w && w.found.name === 'plain' && w.found.facts.join('|') === '1 member|Anyone may join|Not private' && w.join && !w.found.invite && !w.found.addlist && w.texts.indexOf('You will be asked once before you join.') >= 0, w && [w.found, w.join]);
      await page.screenshot({ path: path.join(WORK, 'cxs-4-found-open.png') });
      // Add to my list for the invitation-only one: No, then Yes
      await typeInto(page, frame, L('address'), A('vault'));
      await clickSel(page, frame, L('lookup'));
      await until(async () => { const r = await readWin(frame); return r && r.found && r.found.name === 'vault' ? r : null; }, 15000);
      b = { gets, posts, sign: await signCount() };
      await clickSel(page, frame, L('addlist'));
      let q = await answer(false);
      check('"Add to my list" brings the shell\'s own question, naming the address as it read it, what the host will see, and that adding makes nobody a member', q.title === 'Add the constellation ' + A('vault') + '?' && /network address/.test(q.text) && /does not make you a member/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /not confirmed/.test(r.note.text) ? r : null; }, 10000);
      check('No lists nothing, says "Nothing was sent" in the plain colour (not the error colour), and the found card is still there; nothing was read from the host', !!w && /Nothing was sent/.test(w.note.text) && !/error/.test(w.note.cls) && w.items.length === 0 && !!w.found && gets === b.gets && posts === b.posts, w && [w.note, w.items]);
      await sleep(10500);
      await clickSel(page, frame, L('addlist'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.view === 'list' && r.items && r.items.length === 1 && r.cards.length === 1 && r.cards[0].state ? r : null; }, 40000);
      check('Yes puts it on the list and goes back to the list: it says so, and the card\'s state was read from the host', !!w && w.items[0] === A('vault') && /is on your list/.test((w.note || {}).text || '') && w.cards[0].state === 'Waiting for your approval' && /^1 key made for you waits here\. Approve opens it\.$/.test(w.cards[0].sentence), w && [w.items, w.note, w.cards]);
      check('the search row is there now that the list has a row, and the first group "Needs your approval" says one constellation and has the one Approve on its header', !!w && w.search.shown && w.sections.length === 1 && w.sections[0].title === 'Needs your approval' && /^· 1 constellation$/.test(w.sections[0].count) && w.sections[0].hasApprove && !!w.approve, w && [w.search, w.sections, w.approve]);
      headerCheck(w);
      check('keys wait and the window is open, so no toast is shown (the window says it)', (await readToast(frame)).toast === null);
      await page.screenshot({ path: path.join(WORK, 'cxs-5-one.png') });
    }
    // the other four are put on the list through the bridge, the way any code in a world could (the shell asks its question each time)
    for (const n of ['shut', 'plain', 'nothere', 'stranger']) {
      const pending = keoCall(frame, 'cx.add', { address: A(n) });
      await answer(true); const r = await pending;
      if (!r.ok) throw new Error('cx.add ' + n + ': ' + r.e);
    }
    await clickSel(page, frame, L('tab-list'));
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.items && r.items.length === 5 && r.cards.length === 5 && r.cards.every((x) => x.state) ? r : null; }, 40000);
    const st = (n) => (w.cards.find((x) => x.address === A(n)) || {}).state;
    check('the shell lists five, in the order they were added', !!w && w.items.map((a) => a.replace(H.host + '/c/', '')).join() === 'vault,shut,plain,nothere,stranger', w && w.items);
    check('they are drawn in groups by what needs doing: approval (vault, shut), attention (nothere), not private (plain), can\'t be read here (stranger), each with its count', !!w && w.sections.map((x) => x.title + ' ' + x.count + ' [' + x.rows.map((a) => a.replace(H.host + '/c/', '')).join() + ']').join(' | ') === 'Needs your approval · 2 constellations [vault,shut] | Needs attention · 1 [nothere] | Not private · 1 [plain] | Can\'t be read here · 1  (Not made for you) [stranger]', w && w.sections);
    check('there is exactly one "Approve" and it is on the first group\'s header, above the first card', !!w && w.sections.filter((s) => s.hasApprove).length === 1 && w.sections[0].hasApprove && w.approve.text === 'Approve' && w.approve.box.b <= w.cards[0].box.y + 1 && Math.abs(w.approve.box.y - w.sections[0].box.y) < 12, w && [w.approve, w.sections[0].box, w.cards[0].box]);
    check('the Approve button is the lit purple, with white text (not a green or a pink one)', !!w && purple.test(w.approve.bg || '') && /rgb\(255, ?255, ?255\)/.test(w.approve.color), w && w.approve);
    check('each says its own state in words', !!w && st('vault') === 'Waiting for your approval' && st('shut') === 'Waiting for your approval' && st('plain') === 'Not private' && st('nothere') === 'Not found on the host' && st('stranger') === 'Not made for you', w && w.cards.map((r) => [r.address, r.state]));
    check('a state is never in the accent (purple or pink), and the colours tell waiting, not private and not-for-you apart', !!w && w.cards.every((r) => r.color && !pink.test(r.color) && !purple.test(r.color)) && new Set(w.cards.map((r) => r.color)).size >= 3, w && w.cards.map((r) => r.color));
    check('every card has its name, its address, and a sentence in words under its state', !!w && w.cards.every((r) => r.sentence && r.sentence.length > 20 && r.name === r.address.split('/c/')[1]), w && w.cards.map((r) => [r.name, r.sentence]));
    headerCheck(w);
    check('the window itself counts two constellations waiting (the number the dot and the toast use)', !!w && w.waiting === 2, w && w.waiting);
    check('every card sits inside the pane, none overlaps another, and the cards\' buttons stay inside their card', !!w && w.cards.every((c, i) => c.box.x >= w.contentBox.x && c.box.r <= w.contentBox.r + 0.5 && (i === 0 || c.box.y >= w.cards[i - 1].box.b - 0.5)), w && w.cards.map((c) => c.box));
    await page.screenshot({ path: path.join(WORK, 'cxs-6-five.png') });
    {
      const q1 = await readWin(frame);
      check('the search is a rounded pill with a margin at both sides, under the bar', q1.search.shown && parseFloat(q1.search.radius) >= 20 && q1.search.box.x - q1.winBox.x >= 20 && q1.winBox.r - q1.search.box.r >= 20 && q1.search.box.y >= q1.barBox.b - 1, q1.search);
      await typeInto(page, frame, L('search'), 'sh');
      let r1 = await readWin(frame);
      check('typing in the search narrows the list to the addresses that hold it (shut), and "Needs attention" and the others go with their rows', r1.cards.map((c) => c.name).join() === 'shut' && r1.sections.length === 1, r1.cards.map((c) => c.name));
      await typeInto(page, frame, L('search'), 'zzz');
      r1 = await readWin(frame);
      check('a search that finds nothing says so', r1.cards.length === 0 && /Nothing on your list matches that/.test(r1.emptyText || ''), r1.emptyText);
      await typeInto(page, frame, L('search'), '');
      r1 = await readWin(frame);
      check('clearing it brings all five back', r1.cards.length === 5, r1.cards.length);
    }
    {
      const g1 = gets;
      await clickSel(page, frame, L('toggle-cant'));
      const f1 = await until(async () => { const r = await readWin(frame); return r && r.cards.length === 4 ? r : null; }, 5000);
      check('a click on "Can\'t be read here" folds it away (its card is gone, its title and count stay, the list is unchanged) and asks the shell nothing', !!f1 && f1.items.length === 5 && f1.sections.length === 4 && f1.sections[3].title === 'Can\'t be read here' && f1.sections[3].rows.length === 0 && gets === g1, f1 && f1.sections);
      await clickSel(page, frame, L('toggle-cant'));
      const f2 = await until(async () => { const r = await readWin(frame); return r && r.cards.length === 5 ? r : null; }, 5000);
      check('a second click opens it again', !!f2 && f2.sections[3].rows.length === 1 && gets === g1, f2 && f2.sections);
      w = await readWin(frame);
    }
    if (hasBar) {
      const b = await barState(frame);
      check('the dot on the identity entry shows, and its tooltip says keys wait in two constellations', b.waiting === 2 && b.dot === true && /keys are waiting for you in 2 constellations/.test(b.tip || ''), b);
      const lab = (await menuItems(frame)).find((l) => /^Constellations/.test(l));
      check('the menu entry says "(2 waiting)"', lab === 'Constellations ...  (2 waiting)', lab);
    } else skipped('the dot and the menu label while keys wait', 'the package\'s boot bundle has no MenuBarEntry change');
    check('so far nothing outside the package and the hosts this test started was asked for, and the page sent the host no POST', outside.length === 0 && pagePosts === 0, [outside.slice(0, 3), pagePosts]);

    phase = '4 opening the keys';
    const prompts0 = await signCount(); copies = [];
    await clickSel(page, frame, L('approve'));
    let q = await answer(false);
    check('the shell asks its question: the passkey once, then the keys made for the person, and what each host sees', q.title === 'Open the keys waiting for you?' && q.yes === 'Open keys' && /passkey once/.test(q.text) && /which identity asks/.test(q.text), q);
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /not confirmed/.test(r.note.text) ? r : null; }, 10000);
    check('No opens nothing: the window says so plainly, the authenticator was asked nothing, no copy was fetched, the first group and its button stay', !!w && /Nothing was sent/.test(w.note.text) && (await signCount()) === prompts0 && copies.length === 0 && w.waiting === 2 && !!w.approve && Object.keys(await keysOf(cxOf.vault)).length === 0, w && w.note);
    await sleep(10500);
    await clickSel(page, frame, L('approve'));
    await answer(true);
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^Opened/.test(r.note.text) ? r : null; }, 40000);
    check('Yes: the window says it opened two keys, and says in words what did not open (the constellation the host does not hold), as an error', !!w && /^Opened 2 keys\./.test(w.note.text) && w.note.text.indexOf(A('nothere')) >= 0 && /error/.test(w.note.cls), w && w.note);
    check('the authenticator was asked once, exactly the two copies made for the person were fetched, and the keys are the ones Node made', (await signCount()) - prompts0 === 1 && copies.slice().sort().join() === '/c/shut/epoch/1,/c/vault/epoch/1' && (await keysOf(cxOf.vault))[1] === hex(m1.key) && (await keysOf(cxOf.shut))[1] === hex(s1.key), [(await signCount()) - prompts0, copies]);
    w = await readWin(frame);
    const st2 = (n) => (w.cards.find((x) => x.address === A(n)) || {}).state;
    check('the cards now read "Keys open" for both and the other three read as they did', st2('vault') === 'Keys open' && st2('shut') === 'Keys open' && st2('plain') === 'Not private' && st2('nothere') === 'Not found on the host' && st2('stranger') === 'Not made for you', w.cards.map((r) => [r.address, r.state]));
    check('the first group and its "Approve" are gone, and the two opened ones are now in a group "Open", after the group that needs attention', w.waiting === 0 && !w.approve && w.sections.map((x) => x.title).join() === 'Needs attention,Open,Not private,Can\'t be read here' && w.sections[1].rows.length === 2, w.sections);
    check('"shut" says one change was not made for the person', /1 change was not made for you/.test((w.cards.find((x) => x.address === A('shut')) || {}).sentence || ''));
    check('the cards that can be read here (keys open, or not private) have an Open button; the others have none', w.cards.every((c) => (c.state === 'Keys open' || c.state === 'Not private') === (c.actions.indexOf('lounge') >= 0)), w.cards.map((c) => [c.address, c.actions]));
    if (hasBar) { const b = await barState(frame); check('the dot is gone and the menu entry says plain "Constellations ..."', b.waiting === 0 && b.dot === false && (await menuItems(frame)).indexOf('Constellations ...') >= 0, b); }
    else skipped('the dot goes after opening', 'the package\'s boot bundle has no MenuBarEntry change');
    await page.screenshot({ path: path.join(WORK, 'cxs-7-opened.png') });

    phase = '5 removing, closing, opening again';
    await clickSel(page, frame, rowSel(A('nothere'), 'remove'));
    w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.items && r.items.indexOf(A('nothere')) < 0 && /off your list/.test((r.note || {}).text || '') ? r : null; }, 20000);
    check('Remove asked no question, took it off the list and said the keys already held stay', !!w && w.items.length === 4 && /keys this device already holds stay/.test(w.note.text) && await page.locator('#keo-confirm').isHidden(), w && [w.items, w.note]);
    check('the keys held are still held', Object.keys(await keysOf(cxOf.vault)).length === 1 && Object.keys(await keysOf(cxOf.shut)).length === 1);
    await click(page, await closeRect(frame), 'the window\'s close');
    check('the window\'s close control closes it', await until(async () => (await readWin(frame)) === null, 5000) === true);
    await openWindow();
    w = await until(async () => { const r = await readWin(frame); return r && r.items && r.items.length === 4 && r.cards.every((x) => x.state) ? r : null; }, 30000);
    check('opened again it opens on the list and reads the same four from the shell, none waiting, each with its state', !!w && w.view === 'list' && w.items.join() === ['vault', 'shut', 'plain', 'stranger'].map(A).join() && w.waiting === 0 && w.cards.map((r) => r.state).join() === 'Keys open,Keys open,Not private,Not made for you', w && w.cards.map((r) => [r.address, r.state]));
    await page.screenshot({ path: path.join(WORK, 'cxs-8-again.png') });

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
        check('no text overflows the notice: both lines are inside it (a margin of 8 px at the left and bottom, and clear of the button on the right), the title is at most two lines, the second line at most two', !!t && t.inkTitle && t.inkText && t.inkTitle.x >= t.toast.x + 8 && t.inkText.x >= t.toast.x + 8 && t.inkTitle.r <= t.btn.x - 4 && t.inkText.r <= t.btn.x - 4 && t.inkText.b <= t.toast.b - 8 && t.inkTitle.h <= 40 && t.inkText.h <= 40, t && [t.inkTitle, t.inkText, t.toast, t.btn]);
        check('the notice\'s button says "Approve" and its word sits inside the button with room at both sides', !!t && t.btnText === 'Approve' && !!t.btnLabel && t.btnLabel.x >= t.btn.x + 6 && t.btnLabel.r <= t.btn.r - 6 && t.btnLabel.h <= t.btn.h, t && [t.btnText, t.btnLabel, t.btn]);
        check('its "Approve" is green', !!t && /47, ?158, ?91|#2f9e5b/i.test(t.btnFill || '') && t.btn && t.btn.r <= t.toast.r && t.btn.x >= t.toast.x, t && [t.btnFill, t.btn, t.toast]);
        check('showing it asked nothing: no passkey, no question, no copy fetched', (await signCount()) === p0 && await page.locator('#keo-confirm').isHidden() && copies.length === 0);
        await page.screenshot({ path: path.join(WORK, 'cxs-9-toast.png') });
        // A real click on the toast: the window opens and the shell's question comes; the passkey is not asked until the answer is Yes. Here the answer is No.
        await click(page, await toastBtnRect(frame), 'the toast\'s Approve');
        q = await answer(false);
        check('a click on the toast\'s "Approve" brings the shell\'s question (the same one the window\'s button brings)', q.title === 'Open the keys waiting for you?' && q.yes === 'Open keys' && /passkey once/.test(q.text), q);
        w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /not confirmed/.test(r.note.text) && r.cards.length === 4 ? r : null; }, 20000);
        check('No: the window is open with its cards, says nothing was sent, the passkey was not asked, no copy was fetched, and the toast is gone', !!w && /Nothing was sent/.test(w.note.text) && (await signCount()) === p0 && copies.length === 0 && (await readToast(frame)).toast === null && w.sections[0].title === 'Needs your approval', w && [w.note, w.sections]);
        const k2 = await keysOf(cxOf.vault);
        check('the add after the first key was followed with no passkey: the key of the second key change is held and is the one Node made, and the third is not held', k2[2] === hex(m2.key) && !k2[3], k2);
        // closing the window while the same keys wait must not bring the toast back
        await click(page, await closeRect(frame), 'the window\'s close');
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
        w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^Opened/.test(r.note.text) ? r : null; }, 40000);
        check('Yes: the window says one key was opened, the authenticator was asked once, exactly the one copy (key change 3) was fetched, and the key is the one Node made', !!w && /^Opened 1 key\./.test(w.note.text) && (await signCount()) - p1 === 1 && copies.join() === '/c/vault/epoch/3' && (await keysOf(cxOf.vault))[3] === hex(m3.key), w && [w.note, copies]);
        const b = await until(async () => { const x = await barState(frame); return !x.dot ? x : null; }, 5000);
        check('and the dot is gone, the window has no first group, and there is no toast', !!b && (await readToast(frame)).toast === null && !w.approve && w.waiting === 0, await barState(frame));
        const k3 = await keysOf(cxOf.vault);
        check('both the second and the third key are held now, the ones Node made', k3[2] === hex(m2.key) && k3[3] === hex(m3.key), k3);
      } else {
        skipped('the toast (shown, its place, its button, a click, no passkey on a No, not again after Close, a Yes)', 'the package\'s boot bundle has no MenuBarEntry change');
        await openWindow();
        w = await until(async () => { const r = await readWin(frame); return r && r.items && r.items.length === 4 && r.cards.every((x) => x.state) ? r : null; }, 40000);
        copies = []; const p1 = await signCount();
        await clickSel(page, frame, L('approve'));
        await answer(true);
        w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /^Opened/.test(r.note.text) ? r : null; }, 40000);
        check('opening them asks the passkey once, fetches the one copy (key change 3), and says one key was opened', !!w && /^Opened 1 key\./.test(w.note.text) && (await signCount()) - p1 === 1 && copies.join() === '/c/vault/epoch/3' && (await keysOf(cxOf.vault))[3] === hex(m3.key), w && [w.note, copies]);
      }
    }

    phase = '7 the network';
    check('nothing in the window or the shell asked for anything outside the package and the hosts this test started', outside.length === 0, outside.slice(0, 5));
    check('the host was sent no POST by the page, only GETs (the POSTs this test made itself from Node are not counted)', pagePosts === 0 && posts > 0, [pagePosts, posts]);
    const unload = errors.filter((e) => /beforeunload/.test(e));
    const other = errors.filter((e) => unload.indexOf(e) < 0);
    check('the page raised no error', other.length === 0, other.slice(0, 5));

    phase = '8 creating, joining and adding a friend, by real clicks';
    {
      if (!(await readWin(frame))) await openWindow();
      w = await until(async () => { const r = await readWin(frame); return r && r.items && r.cards.every((x) => x.state) ? r : null; }, 30000);
      // the person now holds a name on the host under test too; the window reads the records when "My constellations" is pressed
      const s8 = await signCount();
      const pc = keoCall(frame, 'host.claim', { name: 'mayah', host: H.host });
      q = await answer(true); const cr = await pc;
      check('(setup) a name is claimed on the host under test, so the Host row can offer it; the question is the shell\'s', cr.ok && /Claim the webID mayah@/.test(q.title), [cr, q.title]);
      const claimPrompts = (await signCount()) - s8;
      note('passkey assertions asked for the claim on the host under test: ' + claimPrompts);
      await clickSel(page, frame, L('tab-list'));
      await until(async () => { const r = await readWin(frame); return r && r.hosts.length === 2 ? r : null; }, 15000);

      // the picker
      await clickSel(page, frame, L('tab-create'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'pick' ? r : null; }, 8000);
      check('Create shows three choices in this order: Public; Private; Private, anyone may ask to join, each with its sentence, and no fourth', !!w && w.header === 'Create new constellation' && w.kinds.map((k) => k.id).join() === 'kind-public,kind-private,kind-ask' && /^public.*Public.*Anyone with its address can join/.test(w.kinds[0].text) && /^lock.*Private.*Only people you add can join, and only members can read/.test(w.kinds[1].text) && /^door_open.*Private, anyone may ask to join.*only people you give the key to can read/.test(w.kinds[2].text), w && w.kinds);
      check('Create is the lit pill and "My constellations" is not; Back is at the far left of the bar; the search is gone', !!w && w.tabs.create.on && !w.tabs.list.on && !!w.tabs.back && w.tabs.back.box.x - w.barBox.x < 20 && !w.search.shown && purple.test(w.tabs.create.bg || ''), w && [w.tabs.create.on, w.tabs.back, w.search.shown]);
      check('the three choices are inside the pane, one under the other, none overlapping', !!w && w.kinds.every((k, i) => k.box.x >= w.contentBox.x && k.box.r <= w.contentBox.r + 0.5 && (i === 0 || k.box.y >= w.kinds[i - 1].box.b - 0.5)), w && w.kinds.map((k) => k.box));
      await page.screenshot({ path: path.join(WORK, 'cxs-10-pick.png') });
      await clickSel(page, frame, L('back'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'list' ? r : null; }, 8000);
      check('Back from the choices returns to the list (and Back is gone from the bar)', !!w && !w.tabs.back && w.tabs.list.on);

      // private, by invitation, with the past: the form
      let before = { posts: pagePosts, sign: await signCount() };
      await clickSel(page, frame, L('tab-create')); await clickSel(page, frame, L('kind-private'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'form' ? r : null; }, 8000);
      check('the form for a private one: "New private constellation", a Host row, a Name field, the checkbox "New people can read what came before" (not checked), and Create', !!w && w.formHeader === 'New private constellation' && w.host !== null && w.name === '' && !!w.history && !w.history.checked && /New people can read what came before/.test(w.history.text) && w.texts.indexOf('Create') >= 0, w && [w.formHeader, w.host, w.history]);
      check('Back is still at the far left and Create is still the lit pill', !!w && !!w.tabs.back && w.tabs.create.on);
      await clickSel(page, frame, L('back'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'pick' ? r : null; }, 8000);
      check('Back from a name form goes back to the three choices (one step), not to the list; choosing Private again gives a fresh form', !!w && w.kinds.length === 3 && !!w.tabs.back);
      await clickSel(page, frame, L('kind-private'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'form' ? r : null; }, 8000);
      await clickSel(page, frame, L('host'));
      w = await until(async () => { const r = await readWin(frame); return r && r.hostOpen ? r : null; }, 5000);
      check('the Host row opens a list of exactly the hosts the person holds a name on (the two), inside the pane', !!w && w.hostOptions.slice().sort().join() === [H.host, regHost].sort().join() && w.hostOptions.length === 2, w && w.hostOptions);
      await page.screenshot({ path: path.join(WORK, 'cxs-11-host.png') });
      await clickSel(page, frame, '[data-lcx=host-option]:not(.on)');
      w = await readWin(frame);
      const other2 = w.host;
      await clickSel(page, frame, L('host'));
      await sleep(200);
      await click(page, await selRect(frame, L('form-header')), 'the header');
      w = await readWin(frame);
      check('choosing a host closes the list and the row shows it; a click anywhere else closes an open list without choosing', !!w && !w.hostOpen && w.host === other2, w && [w.host, w.hostOpen]);
      await clickSel(page, frame, L('host'));
      await sleep(200);
      await click(page, await rectOf(frame, (s) => { const w2 = (new Function('return ' + s.win))(); return Array.from(w2.targetMorph.renderContext().shapeNode.querySelectorAll('[data-lcx=host-option]')).find((o) => o.textContent === s.host); }, { win: WIN, host: H.host }), 'the host under test');
      w = await readWin(frame);
      check('the host under test is chosen', w.host === H.host && !w.hostOpen, w.host);
      // refused before any question
      await clickSel(page, frame, L('create'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note ? r : null; }, 8000);
      check('Create with no name says to type one, as an error, asks nothing and sends nothing', !!w && /Type a name/.test(w.note.text) && /error/.test(w.note.cls) && await page.locator('#keo-confirm').isHidden() && pagePosts === before.posts, w && w.note);
      await typeInto(page, frame, L('name-input'), 'Ab');
      await clickSel(page, frame, L('create'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note && /A name is 3 to 32/.test(r.note.text) ? r : null; }, 8000);
      check('a name the shell does not take is refused in the shell\'s words before any question, with what was typed left in the field', !!w && w.name === 'Ab' && await page.locator('#keo-confirm').isHidden() && pagePosts === before.posts, w && [w.note, w.name]);
      await typeInto(page, frame, L('name-input'), 'Club');
      w = await readWin(frame);
      check('typing again clears the sentence of the last refusal', !!w && w.note === null && w.name === 'Club', w && w.note);
      await clickSel(page, frame, L('history'));
      w = await readWin(frame);
      check('the checkbox turns on by a click', !!w && w.history.checked === true, w && w.history);
      await page.screenshot({ path: path.join(WORK, 'cxs-12-form.png') });
      await clickSel(page, frame, L('create'));
      q = await answer(true);
      check('the shell asks its question, naming the address as it read it (the name in lower case), and says: owner, only the people you add, private, and that new people can read what came before', q.title === 'Make the constellation ' + A('club') + '?' && q.yes === 'Make' && /owner/.test(q.text) && /Only the people you add may join/.test(q.text) && /private/.test(q.text) && /can read what was posted before/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.view === 'list' && r.note && /is made/.test(r.note.text) && r.items && r.items.indexOf(A('club')) >= 0 && r.cards.some((x) => x.address === A('club') && x.state) ? r : null; }, 60000);
      check('the window goes back to the list and says it is made and that its first key is made, and the card reads "Keys open"', !!w && new RegExp(A('club') + ' is made, and you are its owner\\. Its first key is made\\.').test(w.note.text) && (w.cards.find((x) => x.address === A('club')) || {}).state === 'Keys open', w && [w.note, w.view, w.cards.map((r) => [r.address, r.state])]);
      let hs = await (await fetch(origin + '/c/club')).json();
      check('the host holds it: two entries (the genesis and the first key change), by invitation, private, with the past shared; the page posted exactly two events', hs.seq === 2 && hs.policy.join === 'invite' && hs.policy.sealed === true && hs.policy.history === true && pagePosts - before.posts === 2, [hs, pagePosts - before.posts]);
      const keyPrompts = (await signCount()) - before.sign;
      note('passkey assertions asked for Make of a private constellation after the claim on this host: ' + keyPrompts + ' (the claim itself: ' + claimPrompts + ')');
      // an identity made in a shipped build has quantum-safe keys, and the certificate for a host is then signed with a second key: the secret is unlocked by one prompt and the
      // certificate signed by a second (measured on a real authenticator by tests/keo-pqhost-real.js); the Make after the claim holds the certificate already and asks none
      check('the certificate of this host cost two prompts at the claim (the identity has quantum-safe keys) and the Make after it asked none', claimPrompts === 2 && keyPrompts === 0, [claimPrompts, keyPrompts]);
      cxOf.club = hs.cx;
      const clubCard = w.cards.find((x) => x.address === A('club')), vaultCard = w.cards.find((x) => x.address === A('vault'));
      check('its card has an "Add a friend" button (the person owns it) and no "Give the key"; a card the person only belongs to has neither (vault)', clubCard.actions.indexOf('invite') >= 0 && clubCard.actions.indexOf('give') < 0 && vaultCard.actions.indexOf('invite') < 0 && vaultCard.actions.indexOf('give') < 0, [clubCard.actions, vaultCard.actions]);

      // a friend, and adding them from the card
      await page.evaluate(async (a) => { await window.keoContacts.ensure(); await window.keoContacts.add(a.did, 'Eve'); await window.keoWiki.pin(a.did, a.log); }, { did: E.did, log: E.log });
      // the presence panel sits over the bottom of the window and a card's buttons can lie under it: bring the card to the top of the list first, so a real click lands on the button
      await frame.evaluate(([src, addr]) => { const w = (new Function('return ' + src))(); const c = w.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=row][data-address="' + addr + '"]'); if (c) c.scrollIntoView({ block: 'start' }); }, [WIN, A('club')]);
      await clickSel(page, frame, rowSel(A('club'), 'invite'));
      w = await until(async () => { const r = await readWin(frame); return r && r.friendsOpen ? r : null; }, 8000);
      check('"Add a friend" lists the friends the person added in the window, under the card, by the name they gave', !!w && w.friends.join() === 'Eve', w && w.friends);
      await page.screenshot({ path: path.join(WORK, 'cxs-13-friends.png') });
      await clickSel(page, frame, L('friend'));
      before = { posts: pagePosts, sign: await signCount() };
      q = await answer(true);
      check('the shell asks its question naming the friend by the name chosen, the constellation, that they are in at once and that giving the key is one more step; it shows no DID', q.title === 'Add Eve to ' + A('club') + '?' && /in at once/.test(q.text) && /one more step/.test(q.text) && !/did:keo/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /Eve is in/.test(r.note.text) && (r.cards.find((x) => x.address === A('club')) || {}).state === 'The key is due' ? r : null; }, 60000);
      check('the window says Eve is in and that the key must be given, and the card now reads "The key is due" in its own group with a "Give the key" button', !!w && /Give the key so they can read it\./.test(w.note.text) && w.sections.some((s) => s.title === 'The key is due') && /1 person has come in since the last key/.test((w.cards.find((x) => x.address === A('club')) || {}).sentence || '') && w.cards.find((x) => x.address === A('club')).actions.indexOf('give') >= 0, w && [w.note, w.sections, w.cards.map((r) => [r.address, r.state, r.actions])]);
      check('the page posted one event, and the authenticator was not asked again', pagePosts - before.posts === 1 && (await signCount()) === before.sign, [pagePosts - before.posts, (await signCount()) - before.sign]);
      check('the buttons of the card sit inside it, in one row, clear of the sentence above', await frame.evaluate(([src, sel]) => { const w2 = (new Function('return ' + src))(); const c = w2.targetMorph.renderContext().shapeNode.querySelector(sel); const bs = Array.from(c.querySelectorAll('.lcx-actions button')).map((b) => b.getBoundingClientRect()); const cb = c.getBoundingClientRect(), sen = c.querySelector('[data-lcx=sentence]').getBoundingClientRect(); return bs.length >= 3 && bs.every((b) => b.x >= cb.x && b.right <= cb.right && b.bottom <= cb.bottom && b.top >= sen.bottom - 0.5) && bs.every((b) => Math.abs(b.top - bs[0].top) < 3); }, [WIN, '[data-lcx=row][data-address="' + A('club') + '"]']));
      await page.screenshot({ path: path.join(WORK, 'cxs-14-give.png') });

      // giving the key
      before = { posts: pagePosts, sign: await signCount() };
      await clickSel(page, frame, rowSel(A('club'), 'give'));
      q = await answer(true);
      check('the shell asks its question: what is done, for how many, that it is sealed to each person\'s own mail key and that the host never holds it', q.title === 'Give out the key of ' + A('club') + '?' && q.yes === 'Give the key' && /gives the key to 1 person who came in/.test(q.text) && /never holds it/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.note && /is given to 1 person/.test(r.note.text) && (r.cards.find((x) => x.address === A('club')) || {}).state === 'Keys open' ? r : null; }, 60000);
      check('the window says the key is given to one person, and the card is back to "Keys open" with no "Give the key"', !!w && w.cards.find((x) => x.address === A('club')).actions.indexOf('give') < 0 && !w.sections.some((s) => s.title === 'The key is due'), w && [w.note, w.sections]);
      check('one more event, and the authenticator was not asked again', pagePosts - before.posts === 1 && (await signCount()) === before.sign, [pagePosts - before.posts, (await signCount()) - before.sign]);
      {
        const get = async (u) => { const x = await fetch(u); return { status: x.status, ok: x.ok, body: await x.json().catch(() => null) }; };
        const rd = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name: 'club', get });
        const e2 = rd.ok && rd.reader.epoch(2), dl = rd.ok && await cl.fetchCopy({ origin, name: 'club', get, reader: rd.reader, epoch: 2, did: E.did });
        const opened = dl && dl.ok && await ep.openEpoch(e2.body, E.ctx, { sealedTo: e2.sealedTo, download: dl.download });
        check('Eve (Node, the real library) opens her copy of the new key to the key the page holds, and the log reads to the end with no entry disputed', !!opened && hex(opened.key) === (await keysOf(cxOf.club))[2] && rd.reader.info().disputed.length === 0 && rd.reader.plan().due === false, [rd.ok, rd.reader && rd.reader.plan()]);
      }

      // the other two choices: what each puts on the host
      before = { posts: pagePosts, sign: await signCount() };
      await clickSel(page, frame, L('tab-create')); await clickSel(page, frame, L('kind-ask'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'form' ? r : null; }, 8000);
      check('the third choice\'s form is headed "New private constellation, open to join", has the past checkbox, and keeps the host chosen before', !!w && w.formHeader === 'New private constellation, open to join' && !!w.history && w.host === H.host, w && [w.formHeader, w.host]);
      await typeInto(page, frame, L('name-input'), 'opendoor');
      await clickSel(page, frame, L('create'));
      q = await answer(true);
      check('its question says anyone who has the address may join and that it is private, with the past not shared', /Anyone who has its address may join/.test(q.text) && /private/.test(q.text) && /cannot read what was posted before/.test(q.text), q.text);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.view === 'list' && r.note && /opendoor is made/.test(r.note.text) && r.cards.some((x) => x.address === A('opendoor') && x.state) ? r : null; }, 60000);
      hs = await (await fetch(origin + '/c/opendoor')).json();
      check('the "Keys open" state is drawn in green, not in the accent (purple or pink)', !!w && (() => { const c = (w.cards.find((x) => x.address === A('opendoor')) || {}).color || ''; const m = /rgb\((\d+), ?(\d+), ?(\d+)\)/.exec(c); return !!m && +m[2] > +m[1] && +m[2] > +m[3] && !purple.test(c) && !pink.test(c); })(), w && (w.cards.find((x) => x.address === A('opendoor')) || {}).color);
      check('the host holds it as open to join, private, with no past shared (join open, sealed, no history); two events, and the card reads "Keys open"', !!w && hs.policy.join === 'open' && hs.policy.sealed === true && !hs.policy.history && pagePosts - before.posts === 2 && (w.cards.find((x) => x.address === A('opendoor')) || {}).state === 'Keys open', [hs, pagePosts - before.posts]);
      before = { posts: pagePosts };
      await clickSel(page, frame, L('tab-create')); await clickSel(page, frame, L('kind-public'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'form' ? r : null; }, 8000);
      check('the Public form is headed "New public constellation" and has no past checkbox', !!w && w.formHeader === 'New public constellation' && w.history === null, w && [w.formHeader, w.history]);
      await typeInto(page, frame, L('name-input'), 'lawn');
      await page.keyboard.press('Enter');
      q = await answer(true);
      check('Enter in the name field creates: the shell\'s question comes, saying it is not private', q.title === 'Make the constellation ' + A('lawn') + '?' && /not private/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.view === 'list' && r.note && /lawn is made/.test(r.note.text) ? r : null; }, 60000);
      hs = await (await fetch(origin + '/c/lawn')).json();
      check('the host holds it as open to join and not private (join open, no seal); one event, no key made, and the sentence does not speak of a key', !!w && hs.policy.join === 'open' && !hs.policy.sealed && hs.seq === 1 && pagePosts - before.posts === 1 && !/key/.test(w.note.text), [hs, w && w.note]);

      // joining by Look up: an open one Node made, then a private one the person already belongs to
      await post('nodeplain', O, 'genesis', { name: 'nodeplain', host: H.host, policy: { join: 'open' } });
      await clickSel(page, frame, L('tab-join'));
      await typeInto(page, frame, L('address'), A('nodeplain'));
      await clickSel(page, frame, L('lookup'));
      w = await until(async () => { const r = await readWin(frame); return r && r.found ? r : null; }, 15000);
      check('Look up of an open one shows it with a Join button', !!w && w.found.name === 'nodeplain' && w.join, w && w.found);
      before = { posts: pagePosts };
      await clickSel(page, frame, L('join'));
      q = await answer(true);
      check('Join asks the shell\'s question: the address, "as yourself", and that everyone in it can see you are a member', q.title === 'Join the constellation ' + A('nodeplain') + '?' && q.yes === 'Join' && /as yourself/.test(q.text) && /can see that you are a member/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.view === 'list' && r.note && /^You joined/.test(r.note.text) && r.items && r.items.indexOf(A('nodeplain')) >= 0 && r.cards.some((x) => x.address === A('nodeplain') && x.state) ? r : null; }, 60000);
      check('the window says the person joined and goes back to the list; the card reads "Not private"; the page posted one event', !!w && (w.cards.find((x) => x.address === A('nodeplain')) || {}).state === 'Not private' && pagePosts - before.posts === 1, w && [w.note, pagePosts - before.posts]);
      await clickSel(page, frame, L('tab-join'));
      await typeInto(page, frame, L('address'), A('opendoor'));
      await clickSel(page, frame, L('lookup'));
      w = await until(async () => { const r = await readWin(frame); return r && r.found ? r : null; }, 15000);
      check('Look up of the private one the person made shows "1 member", "Anyone may join" and that it is private (read after an owner or an admin gives the key)', !!w && w.found.facts.join('|') === '1 member|Anyone may join|Private: you can read it after an owner or an admin gives you its key', w && w.found);
      await page.screenshot({ path: path.join(WORK, 'cxs-15-found-private.png') });
      before = { posts: pagePosts };
      await clickSel(page, frame, L('join'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && !r.busy && r.view === 'list' && r.note ? r : null; }, 60000);
      check('Join of one the person is already in says so, sends nothing, and goes back to the list', !!w && /You are already in/.test(w.note.text) && pagePosts === before.posts, w && w.note);
      check('the window is on the screen and nothing it drew is wider than it', w.winNodeBox.y >= 0 && w.winNodeBox.b <= 1000 && w.cards.every((c) => c.box.r <= w.contentBox.r + 0.5), [w.winNodeBox]);
      await page.screenshot({ path: path.join(WORK, 'cxs-16-after.png') });
      check('nothing in phase 8 went outside the package and the hosts', outside.length === 0, outside.slice(0, 5));
    }

    // A CLUSTER (a room of a constellation) is a constellation on the host with a parent, and the person's list holds it like any other. The list must say which it is:
    // the host has always said so (its summary names the parent); this phase is about the window not dropping that on the way.
    phase = '9 a cluster is listed as a cluster, and names the constellation it is in';
    {
      let before9 = { posts: pagePosts };
      const mk1 = keoCall(frame, 'cx.makeroom', { parent: A('lawn'), name: 'studio', join: 'open' });
      q = await answer(true); const m1r = await mk1;
      check('(setup) a cluster "studio" is made in the plain constellation lawn, through the shell\'s question', m1r.ok && m1r.r.address === A('studio') && m1r.r.parent === A('lawn') && m1r.r.sealed === false && /^Make the room /.test(q.title), [m1r, q.title]);
      const mk2 = keoCall(frame, 'cx.makeroom', { parent: A('club'), name: 'den', join: 'invite' });
      q = await answer(true); const m2r = await mk2;
      check('(setup) a private cluster "den" is made in the private constellation club, and its first key is made', m2r.ok && m2r.r.address === A('den') && m2r.r.sealed === true && m2r.r.keyed === true, m2r);
      const sums = {};
      for (const n of ['lawn', 'club', 'studio', 'den']) sums[n] = await (await fetch(origin + '/c/' + n)).json();
      check('the HOST tells a cluster from a constellation: its summary of a cluster names the constellation it is in, and a constellation names none', sums.studio.parent === 'lawn' && sums.den.parent === 'club' && sums.lawn.parent === undefined && sums.club.parent === undefined, [sums.studio.parent, sums.den.parent, sums.lawn.parent, sums.club.parent]);
      check('the page made the two clusters with its own events only (a genesis for the plain one; a genesis and a key for the private one)', pagePosts - before9.posts === 3, pagePosts - before9.posts);

      await clickSel(page, frame, L('tab-list'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'list' && ['studio', 'den', 'lawn', 'club'].every((n) => r.cards.some((x) => x.address === A(n) && x.state)) ? r : null; }, 45000);
      const by = (n) => (w && w.cards.find((x) => x.address === A(n))) || {};
      const sSt = by('studio'), sDn = by('den'), sLw = by('lawn'), sCb = by('club');
      check('the two clusters are on the list, each drawn as a cluster, and the constellations beside them are not', !!w && sSt.kind === 'cluster' && sDn.kind === 'cluster' && sLw.kind === 'constellation' && sCb.kind === 'constellation', w && w.cards.map((r) => [r.address, r.kind]));
      check('a cluster\'s card names the constellation it is in ("Cluster in lawn", "Cluster in club"); a constellation\'s card has no such line', sSt.chip === 'Cluster in lawn' && sDn.chip === 'Cluster in club' && sLw.chip === null && sCb.chip === null, [sSt.chip, sDn.chip, sLw.chip, sCb.chip]);
      check('the sentences under a cluster speak of a cluster and never of a constellation (not private; private with its keys open); a constellation\'s still say constellation', /^This cluster is not private/.test(sSt.sentence || '') && !/constellation/i.test(sSt.sentence || '') && /^The keys made for you are open on this device/.test(sDn.sentence || '') && !/constellation/i.test(sDn.sentence || '') && /^This constellation is not private/.test(sLw.sentence || ''), [sSt.sentence, sDn.sentence, sLw.sentence]);
      check('a cluster has the same state words and groups as any other row: "Not private" for the plain one and "Keys open" for the private one', sSt.state === 'Not private' && sDn.state === 'Keys open' && w.sections.some((s) => s.title === 'Not private' && s.rows.indexOf(A('studio')) >= 0) && w.sections.some((s) => s.title === 'Open' && s.rows.indexOf(A('den')) >= 0), w && [sSt.state, sDn.state, w.sections.map((s) => [s.title, s.rows])]);
      check('a cluster of a constellation the person owns offers the same buttons as a constellation (Open, Listing, Add a friend, Remove); its Open is its own button ("open-cluster", not the lounge\'s)', ['open-cluster', 'listing', 'invite', 'remove'].every((a) => sSt.actions.indexOf(a) >= 0 && sDn.actions.indexOf(a) >= 0) && sSt.actions.indexOf('lounge') < 0 && sDn.actions.indexOf('lounge') < 0 && sLw.actions.indexOf('lounge') >= 0 && sLw.actions.indexOf('open-cluster') < 0, [sSt.actions, sDn.actions, sLw.actions]);
      check('the line naming the constellation lies inside the card on the row of the name and the address, clear of both', [sSt, sDn].every((c) => !!c.chipBox && c.chipBox.x >= c.box.x && c.chipBox.r <= c.box.r + 0.5 && c.chipBox.w > 20 && c.chipBox.h > 8 && (c.chipBox.r <= c.nameBox.x + 0.5 || c.chipBox.x >= c.nameBox.r - 0.5 || c.chipBox.b <= c.nameBox.y + 0.5 || c.chipBox.y >= c.nameBox.b - 0.5) && (c.chipBox.r <= c.addrBox.x + 0.5 || c.chipBox.x >= c.addrBox.r - 0.5 || c.chipBox.b <= c.addrBox.y + 0.5 || c.chipBox.y >= c.addrBox.b - 0.5)), [sSt.chipBox, sSt.nameBox, sSt.addrBox]);
      const kindColor = await frame.evaluate(([src, addr]) => { const w2 = (new Function('return ' + src))(); const c = w2.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=row][data-address="' + addr + '"] [data-lcx=kind]'); return c ? getComputedStyle(c).color : null; }, [WIN, A('studio')]);
      check('the line is not drawn in the accent (pink or purple) and is not one of the state colours: a kind is not a state', !!kindColor && !pink.test(kindColor) && !purple.test(kindColor) && w.cards.every((r) => r.color !== kindColor), [kindColor, w.cards.map((r) => r.color)]);
      // one picture of each cluster's card with its neighbours, scrolled to the top of the pane so the presence panel does not lie over it
      for (const n of ['den', 'studio']) {
        await frame.evaluate(([src, addr]) => { const w2 = (new Function('return ' + src))(); const c = w2.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=row][data-address="' + addr + '"]'); if (c) c.scrollIntoView({ block: 'start' }); }, [WIN, A(n)]);
        await sleep(300);
        await page.screenshot({ path: path.join(WORK, 'cxs-17-cluster-' + n + '.png') });
      }

      // the search of the list works on a cluster as on anything else
      await typeInto(page, frame, L('search'), 'studio');
      w = await until(async () => { const r = await readWin(frame); return r && r.cards.length === 1 ? r : null; }, 8000);
      check('the search box still finds a cluster by its name (one card, the cluster)', !!w && w.cards.length === 1 && w.cards[0].address === A('studio') && w.cards[0].kind === 'cluster', w && w.cards.map((r) => r.address));
      await typeInto(page, frame, L('search'), '');

      // keys that WAIT in a cluster: a private cluster of the private constellation vault (the person is in vault) with the first key sealed to the person, made in Node;
      // then the same for a private constellation of its own. Put on the page's list the way any code in a world could (the shell asks its question each time).
      await post('vcl', O, 'genesis', { name: 'vcl', host: H.host, policy: { join: 'invite', sealed: true }, parent: 'vault' });
      await post('vcl', O, 'member-add', { did: Q.did });
      const mv = await ep.makeEpoch({ space: cxOf.vcl, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did]) });
      await post('vcl', O, 'epoch', mv.body, mv.copies);
      await post('wcx', O, 'genesis', { name: 'wcx', host: H.host, policy: { join: 'invite', sealed: true } });
      await post('wcx', O, 'member-add', { did: Q.did });
      const mw = await ep.makeEpoch({ space: cxOf.wcx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, Q.did]) });
      await post('wcx', O, 'epoch', mw.body, mw.copies);
      const waitingNow = async () => { const r = await readWin(frame); return r && r.sections.some((s) => s.title === 'Needs your approval') ? r : null; };
      await clickSel(page, frame, L('tab-list'));
      let wc = await until(waitingNow, 1500);
      check('(setup) nothing waits before the two are put on the list', !wc, wc && wc.sections.map((s) => s.title));
      for (const n of ['vcl']) { const pending = keoCall(frame, 'cx.add', { address: A(n) }); await answer(true); const r = await pending; if (!r.ok) throw new Error('cx.add ' + n + ': ' + r.e); }
      await clickSel(page, frame, L('tab-list'));
      wc = await until(async () => { const r = await waitingNow(); return r && r.cards.find((x) => x.address === A('vcl') && x.state === 'Waiting for your approval') ? r : null; }, 40000);
      const wsec = wc && wc.sections.find((s) => s.title === 'Needs your approval');
      check('a cluster whose key waits reads "Waiting for your approval" and the group counts it as a cluster ("· 1 cluster"), and Approve says in how many', !!wc && wsec.rows.join() === A('vcl') && wsec.count === '· 1 cluster' && /^Approve opens 1 key made for you, in 1 cluster\. Your passkey is asked once\.$/.test(wc.approveWhat || ''), wc && [wsec, wc.approveWhat]);
      for (const n of ['wcx']) { const pending = keoCall(frame, 'cx.add', { address: A(n) }); await answer(true); const r = await pending; if (!r.ok) throw new Error('cx.add ' + n + ': ' + r.e); }
      await clickSel(page, frame, L('tab-list'));
      wc = await until(async () => { const r = await waitingNow(); return r && r.cards.find((x) => x.address === A('wcx') && x.state === 'Waiting for your approval') ? r : null; }, 40000);
      const wsec2 = wc && wc.sections.find((s) => s.title === 'Needs your approval');
      check('with a constellation waiting too, the group and the line say both ("· 1 constellation and 1 cluster"), not one word for the two', !!wc && wsec2.rows.length === 2 && wsec2.count === '· 1 constellation and 1 cluster' && /^Approve opens 2 keys made for you, in 1 constellation and 1 cluster\./.test(wc.approveWhat || ''), wc && [wsec2, wc.approveWhat]);
      check('the waiting cluster\'s own card still says cluster, in its sentence and in its mark', (() => { const c = wc && wc.cards.find((x) => x.address === A('vcl')); return !!c && c.kind === 'cluster' && c.chip === 'Cluster in vault'; })(), wc && wc.cards.map((x) => [x.address, x.kind, x.chip]));
      await page.screenshot({ path: path.join(WORK, 'cxs-18-waiting.png') });
      check('nothing in phase 9 went outside the package and the hosts', outside.length === 0, outside.slice(0, 5));
    }

    // ---- OPEN on a cluster's row: the shell's question first, then the cluster's own window (not the lounge, which is a constellation's page) ----------------------------------
    phase = '10 Open on a cluster: the shell asks first, then the cluster\'s own window';
    {
      const kindNow = () => frame.evaluate(() => window.keo.init.startup.kind);
      const roomNow = () => frame.evaluate(() => { const c = lively.identity.RoomView && lively.identity.RoomView._shown; return c ? { name: c._name, local: !!c._local, title: c._room && c._room.name, call: !!document.querySelector('[data-room-call]'), note: c._localNoteText || null } : null; });
      const gumN = () => page.evaluate(() => (window.__cc ? window.__cc.gum.length : -1));
      const questionShown = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
      const noteNow = async () => { const r = await readWin(frame); return r && r.note ? { text: r.note.text, cls: r.note.cls } : null; };
      const scrollTo = (n) => frame.evaluate(([src, addr]) => { const w2 = (new Function('return ' + src))(); const c = w2.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=row][data-address="' + addr + '"]'); if (c) c.scrollIntoView({ block: 'start' }); }, [WIN, A(n)]);
      const pressOpen = async (n) => { await scrollTo(n); await sleep(250); await click(page, await selRect(frame, rowSel(A(n), 'open-cluster')), 'Open on ' + n); };
      // the question as a person reads it, with what the world looked like while it was up (nothing is opened until it is answered)
      const askRead = async (yes, shot) => {
        await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 20000 });
        const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent, yesClass: document.querySelector('#keo-confirm button[data-ans="yes"]').className, no: document.querySelector('#keo-confirm button[data-ans="no"]').textContent }));
        const during = { room: await roomNow(), kind: await kindNow(), gum: await gumN() };
        if (shot) await page.screenshot({ path: path.join(WORK, shot) });
        await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
        return { q, during };
      };

      const mkT = keoCall(frame, 'cx.makeroom', { parent: A('club'), name: 'talk', join: 'invite', voice: true });
      await answer(true); const mkTr = await mkT;
      check('(setup) a private cluster "talk" with voice is made in club, and its first key is made', mkTr.ok && mkTr.r.address === A('talk') && mkTr.r.sealed === true && mkTr.r.keyed === true, mkTr);
      // a cluster that is not private but has voice (a call is never offered in it), and a private one with voice that is then archived (a call is never offered in it either)
      const mkC = keoCall(frame, 'cx.makeroom', { parent: A('lawn'), name: 'chorus', join: 'open', voice: true });
      await answer(true); const mkCr = await mkC;
      check('(setup) a cluster "chorus" with voice that is NOT private is made in lawn', mkCr.ok && mkCr.r.address === A('chorus') && mkCr.r.sealed === false, mkCr);
      const mkQ = keoCall(frame, 'cx.makeroom', { parent: A('club'), name: 'choir', join: 'invite', voice: true });
      await answer(true); const mkQr = await mkQ;
      check('(setup) a private cluster "choir" with voice is made in club', mkQr.ok && mkQr.r.address === A('choir') && mkQr.r.sealed === true && mkQr.r.keyed === true, mkQr);
      const arC = keoCall(frame, 'cx.archive', { address: A('choir'), archived: true });
      const arQ = await answer(true); const arCr = await arC;
      check('(setup) "choir" is archived (the shell asked first)', arCr.ok && /Archive the room/.test(arQ.title) && arCr.r.archived === true, [arQ.title, arCr]);
      await post('hid', O, 'genesis', { name: 'hid', host: H.host, policy: { join: 'invite', sealed: true }, parent: 'vault' });
      await clickSel(page, frame, L('tab-list'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'list' && ['studio', 'den', 'talk', 'chorus', 'lawn'].every((n) => r.cards.some((x) => x.address === A(n) && x.state)) ? r : null; }, 45000);
      const by10 = (n) => (w && w.cards.find((x) => x.address === A(n))) || {};
      check('(setup) "talk" is on the list as a cluster, and its Open is the cluster\'s own button like studio\'s and den\'s, and a constellation\'s is still the lounge\'s', !!w && by10('talk').kind === 'cluster' && ['studio', 'den', 'talk'].every((n) => by10(n).actions.indexOf('open-cluster') >= 0 && by10(n).actions.indexOf('lounge') < 0) && by10('lawn').actions.indexOf('lounge') >= 0 && by10('lawn').actions.indexOf('open-cluster') < 0, w && w.cards.map((x) => [x.name, x.kind, x.actions]));
      const kind0 = await kindNow(), sign0 = await signCount(), posts0 = pagePosts, gets0 = gets;

      // -- the cluster that is not private: the question, a No
      await pressOpen('studio');
      let a = await askRead(false, 'cxs-19-open-question.png');
      check('Open on a cluster\'s row puts the shell\'s question, titled with the cluster\'s address, with Open it (the green, safe button) and Cancel', a.q.title === 'Open the cluster ' + A('studio') + '?' && a.q.yes === 'Open it' && a.q.no === 'Cancel' && /\bsafe\b/.test(a.q.yesClass), a.q);
      check('the question names the cluster, its constellation and its host, and says what it has: no voice, a kept chat, not private, nothing can be written, that the person is in it', (() => { const t = a.q.text; return t.indexOf('Your webputer asked for this. If you did not just press Open, press Cancel. studio is a cluster of lawn on ' + H.host + '.') === 0 && /It has no voice or video\./.test(t) && /It keeps its chat\./.test(t) && /It is not private: anybody who can reach the host can read it, and nothing can be written in it from here\./.test(t) && /You are in it\./.test(t); })(), a.q.text);
      check('the question says opening turns on no microphone or camera and writes nothing, that its reads carry no passkey, and offers no call (there is no voice); it never says constellation or that the passkey is asked', (() => { const t = a.q.text; return /Opening turns on no microphone or camera and writes nothing\./.test(t) && /carry no passkey and no signature/.test(t) && !/call/i.test(t) && !/constellation/i.test(t) && !/passkey is asked/i.test(t); })(), a.q.text);
      check('while the question is up nothing is open: no cluster window, the world has not moved, no microphone asked for', a.during.room === null && a.during.kind === kind0 && a.during.gum === 0, a.during);
      await sleep(600);
      let nt = await until(async () => { const x = await noteNow(); return x && /Not opened/.test(x.text) ? x : null; }, 6000);
      check('a No opens nothing and the window says so as information, in the shell\'s words ("Not opened: it was not confirmed." and the window\'s "Nothing was sent.")', !!nt && nt.text === 'Not opened: it was not confirmed. Nothing was sent.' && !/error/.test(nt.cls), nt);
      check('...no cluster window is open, the world has not moved, and nothing was written or asked of the passkey', (await roomNow()) === null && (await kindNow()) === kind0 && pagePosts === posts0 && (await signCount()) === sign0, [await roomNow(), pagePosts - posts0]);

      // -- straight after a No the shell does not ask again (its ten seconds), and says so
      await pressOpen('studio');
      await sleep(1500);
      nt = await noteNow();
      check('an Open straight after a No puts no second question and the window says the shell\'s words ("That was declined a moment ago.")', !(await questionShown()) && !!nt && nt.text === 'That was declined a moment ago.', [await questionShown(), nt]);
      await sleep(10500);

      // -- a Yes opens the cluster's window, beside this one, and the world stays where it is
      await pressOpen('studio');
      a = await askRead(true);
      let rn = await until(roomNow, 30000);
      check('a Yes opens the cluster\'s own window for studio (the room window in its local mode, named studio), and the Constellations window is still there', !!rn && rn.name === A('studio') && rn.local === true && rn.title === 'studio' && !!(await frame.evaluate((src) => !!(new Function('return ' + src))(), WIN)), rn);
      check('the world did not move (it is not the lounge): the same start kind as before, and the sentence of the No is gone from the window', (await kindNow()) === kind0 && !(await noteNow()), [await kindNow(), await noteNow()]);
      check('a cluster that is not private has no Join call (and no voice): nothing in its window offers a call', rn.call === false, rn);
      await frame.evaluate(() => lively.identity.RoomView._shown.leave());
      check('(the window is closed again by its own Drift)', await until(async () => (await roomNow()) === null, 8000));

      // -- a private cluster that keeps its chat and has no voice
      await pressOpen('den');
      a = await askRead(true);
      check('a private cluster\'s question says it is private, that its messages are sealed with the members\' key, that the person is in it, and says nothing about a call', (() => { const t = a.q.text; return t.indexOf('studio') < 0 && /den is a cluster of club on /.test(t) && /It is private: its messages are sealed with a key that only its members hold, and keo opens them with the keys this device holds\./.test(t) && /You are in it\./.test(t) && !/call/i.test(t); })(), a.q.text);
      rn = await until(roomNow, 30000);
      check('...its window opens (named den) with no Join call', !!rn && rn.name === A('den') && rn.call === false, rn);
      await frame.evaluate(() => lively.identity.RoomView._shown.leave());
      await until(async () => (await roomNow()) === null, 8000);

      // -- a cluster that is not private but has voice: the question promises no call and the window offers none, though the person is in it and it has voice
      const memberKnown = () => frame.evaluate(() => { const c = lively.identity.RoomView._shown; return !!c && c._localMember !== null && c._localMember !== undefined; });
      await pressOpen('chorus');
      a = await askRead(true);
      check('the question for a cluster with voice that is not private says so, that nothing can be written in it, and that no call can be made from there (it promises none)', (() => { const t = a.q.text; return /chorus is a cluster of lawn on /.test(t) && /It has voice\./.test(t) && /It is not private: anybody who can reach the host can read it, and nothing can be written in it from here\./.test(t) && /You are in it\./.test(t) && /No call can be made from there: a call needs a private cluster that you are in and that is not archived\./.test(t) && !/Join call in that window/.test(t); })(), a.q.text);
      rn = await until(async () => { const x = await roomNow(); return x && (await memberKnown()) ? x : null; }, 30000);
      check('...its window opens (named chorus), the person is known to be in it, and it still has no Join call (it is not private)', !!rn && rn.name === A('chorus') && rn.call === false, rn);
      await frame.evaluate(() => lively.identity.RoomView._shown.leave());
      await until(async () => (await roomNow()) === null, 8000);

      // -- a private cluster with voice: the call is promised only where the window offers it
      await pressOpen('talk');
      a = await askRead(true, 'cxs-20-open-question-voice.png');
      check('the question for a private cluster with voice says it has voice and that a call starts only if the person presses Join call in that window, asked again', (() => { const t = a.q.text; return /talk is a cluster of club on /.test(t) && /It has voice\./.test(t) && !/video/i.test(t) && /A call starts only if you press Join call in that window, and keo asks you again then\./.test(t); })(), a.q.text);
      rn = await until(async () => { const x = await roomNow(); return x && x.call ? x : null; }, 30000);
      check('its window opens (named talk) with a Join call button', !!rn && rn.name === A('talk') && rn.call === true, rn);
      const railText = await frame.evaluate(() => { const c = lively.identity.RoomView._shown; return c && c._roomsPanelBox ? c._roomsPanelBox.renderContext().shapeNode.innerText : null; });
      check('the rail lists this cluster and claims no number of people for it (opened from here, its people are not known: it must not say "0 people")', typeof railText === 'string' && /talk/.test(railText) && !/people|person/.test(railText), railText);
      const hdrNow = () => frame.evaluate(() => {
        const c = lively.identity.RoomView._shown; if (!c || !c._headerBox) return null;
        const box = (m) => { const b = m.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
        const kids = c._headerBox.submorphs.map((m) => ({ text: (m.textString || (m.submorphs[0] && m.submorphs[0].textString) || '').trim(), box: box(m) }));
        const n = document.querySelector('[data-room-call]'), cb = n && n.getBoundingClientRect(), lab = n && n.querySelector('span');
        return { hb: box(c._headerBox), kids, call: n ? { x: cb.x, y: cb.y, w: cb.width, h: cb.height, r: cb.right, b: cb.bottom, text: n.innerText.trim(), bg: getComputedStyle(n).backgroundColor, color: lab ? getComputedStyle(lab).color : null, tip: c._headerBox.submorphs.length } : null };
      });
      let hd = await hdrNow();
      const ov = (p, q2) => p.x < q2.r - 0.5 && q2.x < p.r - 0.5 && p.y < q2.b - 0.5 && q2.y < p.b - 0.5;
      const neighbours = hd ? hd.kids.filter((k) => ['search', 'settings', 'Drift'].indexOf(k.text) >= 0) : [];
      check('the Join call pill is green with white words, inside the header, and lies clear of the search, the gear and Drift', !!hd && !!hd.call && /^Join call$/.test(hd.call.text) && hd.call.bg === 'rgb(47, 158, 91)' && /255, 255, 255/.test(hd.call.color || '') && hd.call.x >= hd.hb.x && hd.call.r <= hd.hb.r && hd.call.y >= hd.hb.y && hd.call.b <= hd.hb.b + 0.5 && neighbours.length === 3 && neighbours.every((k) => !ov(hd.call, k.box)), hd && [hd.call, neighbours.map((k) => [k.text, k.box.x, k.box.r])]);
      await page.screenshot({ path: path.join(WORK, 'cxs-21-room-window-talk.png') });

      // -- a real press on Join call: the shell's own panel, and nothing captured until Join is pressed in it
      const callPanel = () => page.evaluate(() => { const e = document.querySelector('#keo-cxcall'); return e && !e.hidden ? { title: e.querySelector('.title').textContent, address: e.querySelector('.title').title, status: e.querySelector('.status').textContent, buttons: [...e.querySelectorAll('button')].map((b) => b.textContent) } : null; });
      await click(page, await rectOf(frame, () => document.querySelector('[data-room-call]')), 'Join call');
      const up = await until(callPanel, 20000);
      check('a real click on Join call raises the SHELL\'s call panel, naming the cluster, with Join call and Cancel', !!up && up.address === A('talk') && eq(up.buttons, ['Join call', 'Cancel']), up);
      check('nothing is captured and the passkey is not asked until Join is pressed in that panel', (await gumN()) === 0 && (await signCount()) === sign0, [await gumN(), (await signCount()) - sign0]);
      await page.click('#keo-cxcall button.cancel');
      const ended = await until(async () => { const x = await callPanel(); return x && eq(x.buttons, ['Close']) ? x : null; }, 10000);
      check('Cancel in the shell\'s panel ends the ask in its own words ("You did not join.") and leaves only Close', !!ended && ended.status === 'You did not join.', ended);
      await page.click('#keo-cxcall button.close');
      const back = await until(async () => { const x = await hdrNow(); return x && x.call && x.call.text === 'Join call' && !(await callPanel()) ? x : null; }, 15000);
      check('Closing the panel leaves the window as it was: the button is "Join call" again, no sentence of refusal, nothing captured, no passkey, nothing written', !!back && !(await callPanel()) && (await gumN()) === 0 && (await signCount()) === sign0 && pagePosts === posts0 && !(await roomNow()).note, [back && back.call, await gumN(), await roomNow()]);
      // -- a second press while the shell's panel is up: the shell refuses in its words, and the window says them above the message box (nothing starts)
      await click(page, await rectOf(frame, () => document.querySelector('[data-room-call]')), 'Join call (again)');
      const up2 = await until(callPanel, 20000);
      await click(page, await rectOf(frame, () => document.querySelector('[data-room-call]')), 'Join call (a second press while the panel is up)');
      const refusedNote = await until(async () => { const x = await roomNow(); return x && x.note ? x : null; }, 15000);
      check('a second press on Join call while the shell\'s panel is up is refused in the shell\'s words and the window says them above the box (nothing is started)', !!up2 && !!refusedNote && /call/i.test(refusedNote.note) && (await gumN()) === 0 && (await callPanel()) !== null, [up2, refusedNote]);
      await page.click('#keo-cxcall button.cancel');
      await until(async () => { const x = await callPanel(); return x && eq(x.buttons, ['Close']) ? x : null; }, 10000);
      await page.click('#keo-cxcall button.close');
      await until(async () => !(await callPanel()), 10000);
      await frame.evaluate(() => lively.identity.RoomView._shown.leave());
      await until(async () => (await roomNow()) === null, 8000);

      // -- an archived private cluster with voice: the question says archived and promises no call, and the window offers none
      const dArc = keoCall(frame, 'cx.roomopen', { address: A('choir') });
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 20000 });
      const arcText = await page.evaluate(() => document.querySelector('#keo-confirm .text').textContent);
      await page.click('#keo-confirm button[data-ans="yes"]'); await dArc;
      check('the question for an archived private cluster with voice says it is archived and read-only and that no call can be made from there', /choir is a cluster of club on /.test(arcText) && /It is archived, so it is read-only\./.test(arcText) && /No call can be made from there/.test(arcText) && !/Join call in that window/.test(arcText), arcText);
      await frame.evaluate((addr) => { lively.identity.RoomView.openLocal(addr, {}); }, A('choir'));
      rn = await until(async () => { const x = await roomNow(); return x && x.name === A('choir') && (await memberKnown()) ? x : null; }, 30000);
      check('...its window (opened straight) has no Join call, though the person is in it and it is private with voice (it is archived)', !!rn && rn.call === false, rn);
      await frame.evaluate(() => lively.identity.RoomView._shown.leave());
      await until(async () => (await roomNow()) === null, 8000);

      // -- what the shell refuses, in words, before any question
      const refuse = async (args) => { const r = await keoCall(frame, 'cx.roomopen', args); return { r, up: await questionShown() }; };
      let f1 = await refuse({ address: A('lawn') });
      check('a constellation that is not a cluster is refused in the shell\'s words with no question', f1.r.ok === false && /is not a room\.$/.test(f1.r.e) && !f1.up, f1);
      let f2 = await refuse({ address: A('hid') });
      check('a private cluster that is not on the person\'s list is refused in words with no question (the shell does not read it)', f2.r.ok === false && /list/i.test(f2.r.e) && !f2.up, f2);
      let f3 = await refuse({ address: 'someone@example.com' });
      check('a webID, an empty address and no address at all are refused in words with no question', f3.r.ok === false && /webID/.test(f3.r.e) && !f3.up && (await refuse({ address: '' })).r.ok === false && (await refuse({})).r.ok === false && !(await questionShown()), f3);
      check('what was refused wrote nothing and asked no passkey', pagePosts === posts0 && (await signCount()) === sign0, [pagePosts - posts0, (await signCount()) - sign0]);
      const direct = keoCall(frame, 'cx.roomopen', { address: A('studio') });
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 20000 }); await page.click('#keo-confirm button[data-ans="yes"]');
      const dr = await direct;
      check('a Yes gives back the address and nothing else (no key, id or identity), and still no passkey and no POST', dr.ok && eq(Object.keys(dr.r), ['address']) && dr.r.address === A('studio') && (await signCount()) === sign0 && pagePosts === posts0, dr);
      check('through the whole of phase 10 the page made only plain reads of the host (no POST of its own) and asked for no microphone', pagePosts === posts0 && (await gumN()) === 0 && gets > gets0, [pagePosts - posts0, await gumN(), gets - gets0]);
      check('nothing in phase 10 went outside the package and the hosts', outside.length === 0, outside.slice(0, 5));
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
