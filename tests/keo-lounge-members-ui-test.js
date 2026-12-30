// The MEMBERS PANEL of the lounge of a constellation read on this device (kernel ConstellationLounge local mode: `_loadLocalMembers`, `_renderLocalMembersPanel`, over
// LocalIdentity cxMembers and the shell's op cx.members), by REAL clicks and mouse moves, against a REAL keo-server host started on a loopback port by this test (the host's own
// code, from the sibling repository) and a virtual authenticator. Before this the panel said "Who is in this constellation is kept in its log. This screen does not list them yet."
// The cluster chat window draws the same list (tests/keo-room-ui-test.js); the shell's side is tests/keo-cxmembers-wire-test.js and tests/keo-cxfeed-test.js.
//
// What it shows: the package holds the code and the old sentence is gone from it; a PRIVATE constellation the page made (ring: the page its owner, a member who joined later) is
// opened by a real click on the row's Open and its panel lists the page first as "Owner" and "(you)" by the short form of its identity, then the member by the name the host gave
// (emma@host), the heading counting them; a PUBLIC constellation made in Node (plaza: an owner and an admin who have names on the host, a person with a name too long for the
// column, and two with no name at all; the page not in it) is opened from the Join pane's found card and lists five people, owners first, then admins, then members in the order they came in,
// each a picture and its words and for an owner or an admin the role under the name, no status dot, no word of the old sentence, a name that does not fit cut with an ellipsis (the
// tooltip holds the whole name and the identity), no label wider than its row, no row over another or outside the panel, the tooltip of a person with no name the identity alone; a
// real mouse move over a row tints it and moving off clears it; a real click on a row asks the page to copy that person's FULL identity, once; reading the list asks no question, no
// passkey and writes nothing to the host (GETs only); Join in the lounge by real clicks (the shell's question, a Yes) and the list grows by itself to six, the page last as "(you)",
// the heading following; stand-ins for the shell's answer (the page's call to cxMembers replaced): a read that fails with nobody shown yet says so in red; a read that fails after
// people were shown keeps them and says under them that the list may be out of date; the next feed read tries again; an empty answer says "Nobody is listed."; a name too long with
// "(you)" is cut and keeps "(you)" whole; a crowd of 300 is drawn whole, the last row reached by scrolling the panel (the time to draw it is printed); a narrow window (the column
// shrinks) keeps every label inside its row; no request of the world frame to a host; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-members-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a headed run, real host names (the host here is 127.0.0.1:<port>), the lounge of a constellation
// the person only reads without being a member of a PRIVATE one (the lounge refuses it), owner actions on a row (tests/keo-lounge-owner-ui-test.js covers the Make co-owner menu), a name that changes while the lounge is open (the shell keeps
// names five minutes), a person who joins while the lounge is open and nobody read the feed (the panel reads the list again only when the feed's head count differs: there is no timer).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-members-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 1200) : '')); }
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const shortOf = (did) => { const m = /^did:keo:[^:]+:([A-Za-z0-9_-]{43})$/.exec(did); return m ? 'keo:' + m[1].slice(0, 4) + '\u2026' + m[1].slice(-4) : did; };

// The lounge's controller is not kept anywhere, so it is taken the one way the page itself hands it out: its own layout runs on every window resize, and a wrapper of the layout
// (for that one call) writes `this` down. Only what the world frame holds, not a change to what the code does.
const grab = (frame) => frame.evaluate(() => new Promise((res) => {
  const P = lively.identity.ConstellationLoungeController.prototype, o = P._layout;
  window.__lng = null;
  P._layout = function () { window.__lng = this; P._layout = o; return o.apply(this, arguments); };
  window.dispatchEvent(new Event('resize'));
  setTimeout(() => res(!!window.__lng), 400);
}));
// what the Members panel shows: its heading, each row (the words of each label and how far each runs, the tooltip, what else the row holds, where it lies), and what stands apart from the rows
const readMembers = (frame) => frame.evaluate(() => {
  const c = window.__lng; if (!c || !c._membersBox) return null;
  const box = c._membersBox, node = box.renderContext().shapeNode, bb = node.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const rows = box.submorphs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length && !m._memberMore);
  const heading = box.submorphs.filter((m) => isText(m) && /^Members/.test(m.textString)).map((m) => m.textString)[0] || null;
  const loose = box.submorphs.filter((m) => isText(m) && m.textString !== heading && !(typeof m.toolTip === 'string' && m.toolTip.length)).map((m) => ({ text: m.textString, color: m.getTextColor ? String(m.getTextColor()) : null, rect: R(m.renderContext().shapeNode) }));
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight },
    heading, loose, count: rows.length,
    rows: rows.map((row) => {
      const rn = row.renderContext().shapeNode, rr = R(rn);
      const texts = row.submorphs.filter(isText);
      return { tip: row.toolTip, rect: rr, labels: texts.map((t) => t.textString),
        ends: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? R(sp).r : null; }),
        images: row.submorphs.filter((m) => m instanceof lively.morphic.Image).length, others: row.submorphs.filter((m) => !isText(m) && !(m instanceof lively.morphic.Image)).length,
        imgOk: row.submorphs.filter((m) => m instanceof lively.morphic.Image).every((m) => /^data:image\//.test(String(m.getImageURL ? m.getImageURL() : m.url || ''))),
        hand: row.handStyle };
    }),
    text: node.innerText
  };
});

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-hostclient.js', 'keo-cxlog.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s lounge holds the Members panel (the load and the draw) and no longer holds the sentence that said it did not list people', /_loadLocalMembers/.test(K('ConstellationLounge.js')) && /_renderLocalMembersPanel/.test(K('ConstellationLounge.js')) && !/does not list them yet/.test(K('ConstellationLounge.js')) && /cxMembers/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lmb-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    H = await start({ dataDir: path.join(WORK, 'lmb-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception'), O = await F.makePerson('inception'), LN = await F.makePerson('inception'), U1 = await F.makePerson('inception'), U2 = await F.makePerson('inception');
    const certs = {}; for (const p of [E, O, LN, U1, U2]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const LONG = 'a-very-long-member-name';
    for (const [P, nm] of [[E, 'emma'], [O, 'olive'], [LN, LONG]]) {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-host-claim', aud: origin, name: nm }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the name ' + nm + ': ' + JSON.stringify(jj));
    }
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
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);

    // ring: private, made by the page (so it is the owner, with its first key); emma joins and is given the key
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    p1 = keoCall(frame, 'cx.post', { address: addr('ring'), card: card('Hello ring, the first card.', { title: 'First card' }) }); await ask(true); r = await p1;
    check('(setup) the page posts a first card so the lounge has something to open on', r.ok, r);
    // plaza: open, not private. olive owner, emma an admin (both named on the host), then a person with a name too long for the column and two with no name
    await send('plaza', O, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    await send('plaza', O, 'member-add', { did: E.did, role: 'admin' });
    for (const P of [LN, U1, U2]) await send('plaza', P, 'member-join', {});
    await send('plaza', O, 'post', { kind: 'card', card: card('Welcome to the plaza.', { title: 'Welcome' }) });
    check('(setup) the host holds ring with two people and plaza with five', (await summary('ring')).members === 2 && (await summary('plaza')).members === 5, [(await summary('ring')).members, (await summary('plaza')).members]);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const rowOpen = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('(setup) the window lists ring with an Open button', !!rowOpen);
    const n0 = worldSide.length, posts0 = hostPosts().length;
    await click(page, rowOpen, 'Open on the row of ring');
    frame = await waitForWorld(page, 'lounge');
    check('a real click on Open on ring moves the world to the lounge of ring', (await frame.evaluate(() => window.keo.init.startup.kind + ' ' + window.keo.init.startup.address)) === 'lounge ' + addr('ring'));
    check('(setup) the lounge\'s controller is taken from its own layout call', await grab(frame));
    let M = await until(async () => { const m = await readMembers(frame); return m && m.heading === 'Members \u2014 2' && m.count === 2 ? m : null; }, 40000);
    if (!M) { note('members: ' + JSON.stringify(await readMembers(frame)).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lmb-fail-ring.png') }); }
    check('the Members panel of the private constellation says "Members \u2014 2" and lists two people', !!M && M.heading === 'Members \u2014 2' && M.count === 2, M && [M.heading, M.count]);
    // the host of ring gave the page no name, but the page holds one on the registrar host and a name on another host travels with a member's statements (the shell's carried names), so the
    // column shows tester@<registrar host>, cut to fit, with "(you)" kept whole after it
    const myName = 'tester@' + registrar.host;
    check('the page is first, as "Owner", by the name it holds on another host (tester@host, cut to fit) with "(you)" whole after it; the tooltip holds the whole name and its identity', !!M && /^tester@.*\(you\)$/.test(M.rows[0].labels[0]) && myName.startsWith(M.rows[0].labels[0].replace(/\u2026? \(you\)$/, '')) && M.rows[0].labels[1] === 'Owner' && M.rows[0].tip === myName + '   ' + DID + '   (press to copy)', M && M.rows[0]);
    check('the member is second, by the name the host gave (emma@host), no role under it', !!M && M.rows[1].labels.length === 1 && (function (l) { var full = 'emma@' + H.host; return l === full || (l.slice(-1) === '\u2026' && l.length > 8 && full.indexOf(l.slice(0, -1)) === 0); })(M.rows[1].labels[0]) && !/\(you\)/.test(M.rows[1].labels[0]), M && M.rows[1]);
    check('the old sentence is gone from the whole lounge (the box and the page)', !!M && !/does not list them/.test(M.text) && !/kept in its log/.test(M.text) && !(await frame.evaluate(() => /does not list them/.test(document.body.innerText))), M && M.text);
    check('reading who is in it asked no question, no passkey was needed and nothing was written to the host (GETs only), and the world frame asked no host', !(await questionUp()) && hostPosts().length === posts0 && worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [hostPosts().slice(posts0), worldSide.slice(n0), hostShaped]);
    await page.screenshot({ path: path.join(WORK, 'lmb-1-ring.png') });

    phase = 'E';
    // the PUBLIC constellation, from the Join pane's found card
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    await until(() => winRect(frame, '[data-lcx=tab-join]'), 40000);
    await click(page, await winRect(frame, '[data-lcx=tab-join]'), 'Join tab');
    await until(() => winRect(frame, '[data-lcx=address]'), 15000);
    await click(page, await winRect(frame, '[data-lcx=address]'), 'address field');
    await page.keyboard.press('Control+A'); await page.keyboard.type(addr('plaza'), { delay: 10 }); await page.keyboard.press('Enter');
    const openFound = await until(() => winRect(frame, '[data-lcx=open-found]'), 30000);
    check('(setup) looking plaza up shows its found card with an Open button', !!openFound);
    await click(page, openFound, 'Open on the found card');
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the world is the lounge of plaza, and its controller is taken', (await frame.evaluate(() => window.keo.init.startup.address)) === addr('plaza') && await grab(frame));
    M = await until(async () => { const m = await readMembers(frame); return m && m.heading === 'Members \u2014 5' && m.count === 5 ? m : null; }, 40000);
    if (!M) { note('members: ' + JSON.stringify(await readMembers(frame)).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lmb-fail-plaza.png') }); }
    const labels = (m) => m.rows.map((x) => x.labels);
    note('plaza panel: ' + JSON.stringify(M && { heading: M.heading, labels: labels(M), box: [Math.round(M.box.w), Math.round(M.box.h)] }));
    check('the panel says "Members \u2014 5" and lists five rows', !!M && M.heading === 'Members \u2014 5' && M.count === 5, M && [M.heading, M.count]);
    const full = (nm) => nm + '@' + H.host;
    const isNameOrCut = (label, name) => label === full(name) || (/\u2026$/.test(label) && full(name).startsWith(label.slice(0, -1)));
    check('the order is owner, admin, then members in the order they came in: olive (Owner), emma (Admin), the long name, then the two with no name', !!M && isNameOrCut(M.rows[0].labels[0], 'olive') && M.rows[0].labels[1] === 'Owner' && isNameOrCut(M.rows[1].labels[0], 'emma') && M.rows[1].labels[1] === 'Admin' && isNameOrCut(M.rows[2].labels[0], LONG) && M.rows[2].labels.length === 1 && eq(M.rows[3].labels, ['@' + shortOf(U1.did)]) && eq(M.rows[4].labels, ['@' + shortOf(U2.did)]), M && labels(M));
    check('the long name does not fit the column, so it is cut with an ellipsis (never mid-letter with nothing to show), and its tooltip holds the whole name, then the identity', !!M && /\u2026$/.test(M.rows[2].labels[0]) && M.rows[2].labels[0].length < full(LONG).length && M.rows[2].tip === full(LONG) + '   ' + LN.did + '   (press to copy)', M && [M.rows[2].labels, M.rows[2].tip]);
    check('a person with no name has the identity alone as the tooltip (nothing in front); a named one has the name first', !!M && M.rows[3].tip === U1.did + '   (press to copy)' && M.rows[4].tip === U2.did + '   (press to copy)' && M.rows[0].tip === full('olive') + '   ' + O.did + '   (press to copy)' && M.rows[1].tip === full('emma') + '   ' + E.did + '   (press to copy)', M && M.rows.map((x) => x.tip));
    check('nobody has "(you)": the page is not in plaza', !!M && !M.rows.some((x) => /\(you\)/.test(x.labels.join(''))), M && labels(M));
    check('each row is a picture and its words: one identicon (a data address), no status dot or anything else, a pointing hand', !!M && M.rows.every((x) => x.images === 1 && x.others === 0 && x.imgOk && x.hand === 'pointer'), M && M.rows.map((x) => [x.images, x.others, x.imgOk, x.hand]));
    const fits = (m) => m.rows.every((x) => x.ends.every((e) => e !== null && e <= x.rect.r - 2 && e <= m.box.r - 12));
    const stacked = (m) => m.rows.every((x, i) => i === 0 || (x.rect.y >= m.rows[i - 1].rect.b - 0.5)) && m.rows.every((x) => x.rect.x >= m.box.x && x.rect.r <= m.box.r);
    check('no label runs past its row or out of the panel (the cut name too), and the rows lie one under another inside the panel', !!M && fits(M) && stacked(M), M && [M.rows.map((x) => [x.ends, x.rect.r]), M.box]);
    check('the heading and the rows lie inside the panel, below its top (the heading above the first row)', !!M && M.rows[0].rect.y > M.box.y + 30 && M.rows.every((x) => x.rect.b <= M.box.b + 1), M && [M.box, M.rows[0].rect]);
    const plaza5 = labels(M);
    check('reading plaza\'s people asked no question and wrote nothing to the host; the world frame asked no host', !(await questionUp()) && hostPosts().length === posts0, hostPosts().slice(posts0));
    await page.screenshot({ path: path.join(WORK, 'lmb-2-plaza.png') });
    await page.screenshot({ path: path.join(WORK, 'lmb-2-plaza-panel.png'), clip: { x: Math.max(0, M.box.x - 6), y: Math.max(0, M.box.y - 6), width: Math.min(1500 - Math.max(0, M.box.x - 6), M.box.w + 12), height: Math.min(900 - Math.max(0, M.box.y - 6), 420) } });

    phase = 'F';
    // a real mouse move over a row tints it and moving off clears it (read from the browser's own paint, not from the model)
    const paint = (i) => frame.evaluate((k) => { const rows = window.__lng._membersBox.submorphs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length && !m._memberMore); const n = rows[k].renderContext().shapeNode; return getComputedStyle(n).backgroundColor; }, i);
    const rowRect = async (i) => rectOf(frame, (k) => window.__lng._membersBox.submorphs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length && !m._memberMore)[k], i);
    const before = await paint(3);
    const rr3 = await rowRect(3);
    await page.mouse.move(rr3.x + rr3.w / 2, rr3.y + rr3.h / 2, { steps: 4 });
    await sleep(300);
    const over = await paint(3);
    const rr0 = await rowRect(0);
    await page.mouse.move(rr0.x + rr0.w / 2, rr0.y + rr0.h / 2, { steps: 4 });
    await sleep(300);
    const away = await paint(3);
    check('a real mouse move over a row tints it, and moving to another row clears the first', /rgba?\(0, 0, 0, 0\)|transparent/.test(before) && over !== before && /rgb\(244, 244, 246\)/.test(over) && /rgba?\(0, 0, 0, 0\)|transparent/.test(away), [before, over, away]);
    // a real click on a row asks the page to copy that person's FULL identity, once
    await frame.evaluate(() => { const LI = lively.identity.localIdentity, o = LI.copyText; window.__copied = []; LI.copyText = function (t, cb) { window.__copied.push(t); return o.call(this, t, cb); }; });
    await click(page, await rowRect(3), 'the row of the first person with no name');
    const copied = await until(async () => { const x = await frame.evaluate(() => window.__copied); return x && x.length ? x : null; }, 10000);
    check('a press on the row of a person with no name asks the page to copy exactly that person\'s full identity, once', !!copied && eq(copied, [U1.did]), copied);
    await frame.evaluate(() => { window.__copied = []; });
    await click(page, await rowRect(2), 'the row of the long name');
    const copied2 = await until(async () => { const x = await frame.evaluate(() => window.__copied); return x && x.length ? x : null; }, 10000);
    check('a press on the cut name copies the whole identity of that person, not the label', !!copied2 && eq(copied2, [LN.did]), copied2);

    phase = 'G';
    // Join in the lounge: the list grows by itself (the feed's answer carries the head count; the panel reads the list again when it differs)
    const joinBtn = (label) => rectOf(frame, (l) => { let hit = null; (function walk(m) { if (hit) return; if (m instanceof lively.morphic.Button && m.label && m.label.textString === l && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; }, label);
    await click(page, await joinBtn('Join'), 'Join');
    await ask(true);
    M = await until(async () => { const m = await readMembers(frame); return m && m.heading === 'Members \u2014 6' && m.count === 6 ? m : null; }, 60000);
    if (!M) { note('members after join: ' + JSON.stringify(await readMembers(frame)).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lmb-fail-join.png') }); }
    check('after a Join (a real click, the shell\'s question, a Yes) the list reads again by itself: six rows and the heading says so', !!M && M.heading === 'Members \u2014 6' && M.count === 6, M && [M.heading, M.count]);
    check('the page is last, by its name with "(you)" whole after it, and no role under it; the five before are unchanged', !!M && M.rows[5].labels.length === 1 && /^tester@.*\(you\)$/.test(M.rows[5].labels[0]) && eq(labels(M).slice(0, 5), plaza5) && M.rows[5].tip === 'tester@' + registrar.host + '   ' + DID + '   (press to copy)', M && labels(M));
    check('the host holds the join (six people) and the page\'s only write was that ONE POST', (await summary('plaza')).members === 6 && hostPosts().length === posts0 + 1 && /\/c\/plaza\/events$/.test(hostPosts()[posts0] || ''), [await summary('plaza'), hostPosts().slice(posts0)]);
    await page.screenshot({ path: path.join(WORK, 'lmb-3-joined.png') });

    phase = 'H';
    // stand-ins for the shell's answer: only the page's call to cxMembers is replaced, and put back
    const stub = (fnSrc) => frame.evaluate((src) => { const LI = lively.identity.localIdentity; if (!window.__realCxMembers) window.__realCxMembers = LI.cxMembers; LI.cxMembers = (new Function('return (' + src + ')'))(); window.__lng._loadLocalMembers(); }, fnSrc.toString());
    const unstub = () => frame.evaluate(() => { if (window.__realCxMembers) lively.identity.localIdentity.cxMembers = window.__realCxMembers; });
    // a failed read with the six people shown: they stay and a line under them says the list may be old, with the reason
    await stub(function (a, cb) { cb(new Error('The people in this constellation could not be listed just now.')); });
    M = await until(async () => { const m = await readMembers(frame); return m && m.loose.length ? m : null; }, 10000);
    check('a read that fails after the people were shown keeps all six and says under them that the list may be out of date, with the reason', !!M && M.count === 6 && M.loose.length === 1 && M.loose[0].text === 'This list may be out of date: The people in this constellation could not be listed just now.' && M.loose[0].rect.y >= M.rows[5].rect.b - 1, M && [M.count, M.loose]);
    check('the heading still counts the six (it is the last list that was read)', !!M && M.heading === 'Members \u2014 6', M && M.heading);
    await unstub();
    // the next feed read tries again: a card read again by the sort or the search does the same; here the shell's own feed answer is asked for by the page
    await frame.evaluate(() => window.__lng._fetchFeedLocal());
    M = await until(async () => { const m = await readMembers(frame); return m && !m.loose.length && m.count === 6 ? m : null; }, 30000);
    check('the next feed read reads the list again (the failure was held), and the sentence goes', !!M, M && M.loose);
    // a failed read with nobody shown yet: in red, in place of the list
    await frame.evaluate(() => { const c = window.__lng, st = c._localMembers; st.people = []; st.state = 'idle'; st.error = ''; });
    await stub(function (a, cb) { cb(new Error('The host could not be reached.')); });
    M = await until(async () => { const m = await readMembers(frame); return m && m.loose.length ? m : null; }, 10000);
    check('a read that fails with nobody shown yet says why in the list\'s place, in red, and the heading is just "Members"', !!M && M.count === 0 && M.heading === 'Members' && M.loose.length === 1 && M.loose[0].text === 'The host could not be reached.' && /176,\s*42,\s*55/.test(M.loose[0].color || ''), M && [M.count, M.heading, M.loose]);
    // an empty answer
    await stub(function (a, cb) { cb(null, { address: a, people: [], total: 0 }); });
    M = await until(async () => { const m = await readMembers(frame); return m && m.loose.length && m.loose[0].text === 'Nobody is listed.' ? m : null; }, 10000);
    check('an answer with nobody in it says "Nobody is listed." (heading "Members \u2014 0")', !!M && M.count === 0 && M.heading === 'Members \u2014 0', M && [M.heading, M.loose]);
    // an answer that is not a list at all
    await stub(function (a, cb) { cb(null, { address: a, people: 'nobody' }); });
    M = await until(async () => { const m = await readMembers(frame); return m && m.loose.length && /could not be listed/.test(m.loose[0].text) ? m : null; }, 10000);
    check('an answer that is not a list is taken as a failed read, in words, never thrown', !!M && M.count === 0 && M.loose[0].text === 'The people in this constellation could not be listed.', M && M.loose);
    // two reads at once: the answer to the older one, which comes last, is dropped
    await frame.evaluate(() => {
      const LI = lively.identity.localIdentity, mk = (n) => Array.from({ length: n }, (_, i) => ({ did: 'did:keo:abc:' + String(i).padStart(43, 'x'), role: 'member', you: false }));
      const waiting = [];
      LI.cxMembers = function (a, cb) { waiting.push(cb); };
      window.__lng._loadLocalMembers(); window.__lng._loadLocalMembers();
      waiting[1](null, { people: mk(3) });
      waiting[0](null, { people: mk(1) });
    });
    M = await until(async () => { const m = await readMembers(frame); return m && m.count === 3 ? m : null; }, 10000);
    await sleep(500);
    M = await readMembers(frame);
    check('an answer that comes after a newer read was asked for is dropped (the three from the newer read stay, not the one from the older)', !!M && M.count === 3 && M.heading === 'Members \u2014 3', M && [M.count, M.heading]);
    // the page's own row with a name too long: "(you)" is kept whole
    await stub(function (a, cb) { cb(null, { address: a, people: [{ did: 'did:keo:abc:' + 'y'.repeat(43), role: 'owner', you: true, name: 'an-extremely-long-name-that-cannot-fit@some-very-long-host.example' }, { did: 'did:keo:abc:' + 'z'.repeat(43), role: 'admin', you: false, name: '\ud83d\ude00'.repeat(40) + '@host' }], total: 2 }); });
    M = await until(async () => { const m = await readMembers(frame); return m && m.count === 2 ? m : null; }, 10000);
    check('a long name for the person at the screen is cut but keeps " (you)" whole at the end, and fits', !!M && /\u2026 \(you\)$/.test(M.rows[0].labels[0]) && M.rows[0].labels[1] === 'Owner' && fits(M), M && [M.rows[0].labels, M.rows[0].ends, M.rows[0].rect.r]);
    check('a name made of surrogate pairs is cut between whole characters (no lone half before the ellipsis) and fits', !!M && !/[\ud800-\udbff]\u2026/.test(M.rows[1].labels[0]) && /\u2026$/.test(M.rows[1].labels[0]) && fits(M), M && M.rows[1].labels);
    // the cut itself, called directly for every width from 24 to 400 px: whatever the width, a name of whole pairs is never left with a lone half, the label never runs wider than it was
    // given (once it is given room for "…" and the tail), and " (you)" stays whole at its end; a name with no pairs is cut the same way
    const sweep = await frame.evaluate(() => {
      const c = window.__lng, ctx = document.createElement('canvas').getContext('2d'), out = { loneHalf: [], tooWide: [], noTail: [], runs: 0, cutRuns: 0 };
      [['\ud83d\ude00'.repeat(12) + 'ab', 'pairs'], ['\ud83d\ude00a'.repeat(9), 'mixed'], ['plain-name@some-host.example', 'plain']].forEach((nm) => {
        for (let px = 24; px <= 400; px += 1.5) {
          const t = c._fitMemberLabel(ctx, nm[0], ' (you)', px, 10 * 4 / 3, false); out.runs++;
          if (t.length < nm[0].length + 6) out.cutRuns++;
          if (/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/.test(t)) out.loneHalf.push([nm[1], px, t]);
          if (px >= 60 && c._memberTextWidth(ctx, t, 10 * 4 / 3, false) > px + 0.01) out.tooWide.push([nm[1], px, t]);
          if (!/ \(you\)$/.test(t)) out.noTail.push([nm[1], px, t]);
        }
      });
      return out;
    });
    check('the cut, asked for every width from 24 to 400 px, never leaves a lone half of a pair, never runs wider than its room, and keeps " (you)" whole', sweep.runs > 400 && sweep.cutRuns > 100 && sweep.loneHalf.length === 0 && sweep.tooWide.length === 0 && sweep.noTail.length === 0, sweep.loneHalf.slice(0, 3).concat(sweep.tooWide.slice(0, 3), sweep.noTail.slice(0, 3), [sweep.runs, sweep.cutRuns]));
    await unstub();
    await frame.evaluate(() => window.__lng._fetchFeedLocal());
    M = await until(async () => { const m = await readMembers(frame); return m && m.count === 6 && !m.loose.length ? m : null; }, 30000);
    check('with the real shell put back the six people come back at the next feed read (the fakes, whose count the feed says is wrong, are replaced)', !!M, M && [M.count, M.loose]);
    // while the people are being read: the panel put back to its first state (as when the lounge opens) and an answer that is held back; it says it is reading, has no rows and its heading
    // is just "Members"; the held answer then draws its one person. (The state is set from the page: the real shell answers within a few milliseconds, too fast to be looked at.)
    await frame.evaluate(() => {
      const c = window.__lng, LI = lively.identity.localIdentity;
      c._localMembers.state = 'idle'; c._localMembers.people = []; c._localMembers.error = '';
      if (!window.__realCxMembers) window.__realCxMembers = LI.cxMembers;
      LI.cxMembers = function (a, cb) { window.__held = function () { cb(null, { address: a, people: [{ did: 'did:keo:abc:' + 'w'.repeat(43), role: 'owner', you: false, name: 'held@host' }], total: 1 }); }; };
      c._loadLocalMembers();
    });
    M = await readMembers(frame);
    check('while the people are being read the panel says "Reading who is in this constellation…", has no rows, and its heading is just "Members"', !!M && M.count === 0 && M.heading === 'Members' && M.loose.length === 1 && M.loose[0].text === 'Reading who is in this constellation\u2026', M && [M.heading, M.count, M.loose.map((l) => l.text)]);
    await frame.evaluate(() => window.__held());
    M = await until(async () => { const m = await readMembers(frame); return m && m.count === 1 && !m.loose.length ? m : null; }, 10000);
    check('the held answer then draws its one person and the heading counts it', !!M && M.heading === 'Members \u2014 1' && M.rows[0].labels[0] === 'held@host' && M.rows[0].labels[1] === 'Owner', M && [M.heading, M.rows[0] && M.rows[0].labels]);
    await unstub();
    await frame.evaluate(() => window.__lng._fetchFeedLocal());
    M = await until(async () => { const m = await readMembers(frame); return m && m.count === 6 && !m.loose.length ? m : null; }, 30000);
    check('and the real shell brings the six back at the next feed read', !!M, M && [M.count, M.heading]);

    phase = 'I';
    // a crowd of 300 (the most a constellation holds), drawn whole; the time is printed. The shell's answer is a stand-in: nobody makes 300 identities here
    const crowd = await frame.evaluate(() => {
      const LI = lively.identity.localIdentity, abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
      const did = (i) => 'did:keo:abc:' + (abc[i % 64] + abc[(i * 7 + 3) % 64] + String(1000 + i)).padEnd(43, abc[(i * 5) % 64]);
      const people = Array.from({ length: 300 }, (_, i) => ({ did: did(i), role: i === 0 ? 'owner' : i < 4 ? 'admin' : 'member', you: i === 120, name: i % 3 === 0 ? 'person' + i + '@host.example' : undefined }));
      LI.cxMembers = function (a, cb) { cb(null, { address: a, people: people, total: 300 }); };
      const t0 = performance.now(); window.__lng._loadLocalMembers(); const ms = performance.now() - t0;
      return { ms: Math.round(ms), n: window.__lng._membersBox.submorphs.length };
    });
    note('300 people: _loadLocalMembers (answer given at once, so the whole draw) took ' + crowd.ms + ' ms, ' + crowd.n + ' morphs in the panel box');
    M = await until(async () => { const m = await readMembers(frame); return m && m.count === 300 ? m : null; }, 30000);
    check('a crowd of 300 is drawn whole: 300 rows and the heading says "Members \u2014 300"', !!M && M.count === 300 && M.heading === 'Members \u2014 300', M && [M.count, M.heading]);
    check('the draw of 300 people took less than five seconds (a loose guard; the measured time is printed above)', crowd.ms < 5000, crowd);
    check('the panel scrolls: its content is taller than the panel, and the last row is reached by scrolling to the bottom and lies inside the panel', !!M && M.box.scrollHeight > M.box.clientHeight + 100, M && M.box);
    await frame.evaluate(() => { const n = window.__lng._membersBox.renderContext().shapeNode; n.scrollTop = n.scrollHeight; });
    await sleep(300);
    M = await readMembers(frame);
    const last = M && M.rows[299];
    check('after scrolling to the bottom the last row lies inside the panel, not under its edge, with a scrollbar\'s room left on its right', !!last && last.rect.b <= M.box.b + 1 && last.rect.y >= M.box.y && last.rect.r <= M.box.r - 10, last && [last.rect, M.box]);
    check('with the scrollbar showing no label runs under it', !!M && M.rows.slice(280).every((x) => x.ends.every((e) => e <= M.box.r - 12)), M && M.rows.slice(295).map((x) => [x.ends, x.rect.r]));
    check('the page\'s own row (the 121st) is marked "(you)" and the three admins and the owner carry their words', !!M && /\(you\)$/.test(M.rows[120].labels[0]) && M.rows[0].labels[1] === 'Owner' && M.rows[1].labels[1] === 'Admin' && M.rows[3].labels[1] === 'Admin' && M.rows[4].labels.length === 1, M && [M.rows[120].labels, M.rows[0].labels, M.rows[3].labels]);
    await page.screenshot({ path: path.join(WORK, 'lmb-4-crowd.png') });

    phase = 'J';
    // a narrow window: the column shrinks (its floor is 160) and every label still fits its row
    await frame.evaluate(() => { const n = window.__lng._membersBox.renderContext().shapeNode; n.scrollTop = 0; });
    await unstub();
    await stub(function (a, cb) { cb(null, { address: a, people: [{ did: 'did:keo:abc:' + 'a'.repeat(43), role: 'owner', you: false, name: 'olive@127.0.0.1:12345' }, { did: 'did:keo:abc:' + 'b'.repeat(43), role: 'admin', you: false, name: 'a-very-long-member-name@127.0.0.1:12345' }, { did: 'did:keo:abc:' + 'c'.repeat(43), role: 'member', you: true }], total: 3 }); });
    await until(async () => { const m = await readMembers(frame); return m && m.count === 3 ? m : null; }, 10000);
    const wide = (await readMembers(frame)).box.w;
    const widths = {};
    for (const W of [1100, 900, 700]) {
      await page.setViewportSize({ width: W, height: 900 });
      await sleep(1500);     // the window's own resize handler redraws the panels after 150 ms
      M = await readMembers(frame);
      widths[W] = Math.round(M.box.w);
      check('at a window ' + W + ' px wide (the column is ' + Math.round(M.box.w) + ' px) every label stays inside its row and the rows inside the column, and the person with no name at all keeps "(you)" whole (the short identity is cut to fit)', !!M && M.count === 3 && fits(M) && stacked(M) && /^@keo:cccc.*\(you\)$/.test(M.rows[2].labels[0]), M && [M.box, M.rows.map((x) => [x.labels, x.ends, x.rect.r])]);
    }
    note('column widths by window width: ' + JSON.stringify(Object.assign({ 1500: Math.round(wide) }, widths)));
    check('the column really shrank in the narrower windows (so the checks above were made at the floor too)', widths[700] < wide - 20, [wide, widths]);
    await page.screenshot({ path: path.join(WORK, 'lmb-5-narrow.png') });
    await page.setViewportSize({ width: 1500, height: 900 });
    await unstub();

    phase = 'Z';
    check('no request left the package except to the test\'s own hosts', outside.every((x) => /^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)), outside.filter((x) => !/^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)).slice(0, 5));
    check('the world frame asked no host for anything in the whole run', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide.slice(0, 5), hostShaped.slice(0, 5)]);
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
