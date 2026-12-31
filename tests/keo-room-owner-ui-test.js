// MAKING A CO-OWNER FROM THE CHAT WINDOW'S MEMBERS COLUMN (kernel RoomView local mode: `_renderLocalMembers`, `_localMoreGlyph`, `_localOpenMenu`, `_localMakeCoOwner`; LocalIdentity
// cxOwner over the shell's op cx.owner), by REAL clicks, a real mouse move and the Escape key, against a REAL keo-server host started on a loopback port by this test (the host's own
// code, from the sibling repository), a virtual authenticator and people made in Node. The shell's side (the refusals and the question's words) is tests/keo-cxowner-wire-test.js; the
// same act in the lounge's Members panel is tests/keo-lounge-owner-ui-test.js (this window's menu is written again in RoomView.js and must look and behave the same, on a purple column).
//
// What it shows: the package holds the code; a plain cluster the page made (ring, in its own constellation ownland; emma, olive and a person with no name joined) is opened with
// RoomView.openLocal, as the lounge's Open chat does: the page's own row says "Owner" and every other row carries a small "more" glyph at its right, level with the name, the words cut
// 22 px sooner so no label runs under it, nothing on the page's own row; a real mouse move tints a glyph; a real press opens ONE small menu under it (the person's label as its header,
// one item "Make co-owner") and does NOT copy that person's identity; a second press, a press elsewhere, Escape, a scroll of the list and a press on another glyph close it or swap it;
// a release on the item that followed a press on the header does nothing; a No to the shell's question leaves a grey "Not done: it was not confirmed." under the list and sends nothing;
// while the question is open the row says "Making co-owner…" in italics and the other glyphs are faded; a Yes sends ONE owner-add (the host's own table then holds the person) and both
// owners' rows say "Co-owner" (with two or more owners every owner's row does), a green sentence names the person, the glyph is gone from that row, the list is read again; a person
// who left meanwhile is refused by the shell in light red with no question and no write; a viewer who is only an ADMIN of a cluster (lodge, made in Node, with two owners) sees
// "Co-owner" on both owners and no glyph at all; stand-ins for the shell's answer (the page's calls to cxMembers and cxOwner replaced): a member, an admin, an owner alone, one of eight
// owners; a long refusal wrapping under the list; a held answer with the column redrawn meanwhile; the window closed while the question is open; a list of 40 with the menu on the last
// row (placed on the screen, above its glyph when there is no room below) closing when the list scrolls; a crowd of 300; no request of the world frame to a host; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-room-owner-ui-test.js <repo root> <package folder, built as it is with the working-tree kernel files> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after a "No".
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a headed run, real host names (the host here is 127.0.0.1:<port>), the hosted window (its
// code is untouched and guarded by `_local`), a person's eyes beyond my reading of the screenshots.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-room-owner-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});

// what the window's members column shows: the heading, each row (words, how far each runs, tooltip, place), each glyph (its place, words, font, colour), the notes under the list,
// and the one small menu if it is open (the menu is a morph of the world, so it is found by the mark the code puts on it)
const readCol = (frame) => frame.evaluate(() => {
  const c = lively.identity.RoomView._shown; if (!c || !c._membersBox) return null;
  const box = c._membersBox, node = box.renderContext().shapeNode, bb = node.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const hasTip = (m) => typeof m.toolTip === 'string' && m.toolTip.length;
  const rows = box.submorphs.filter((m) => hasTip(m) && !m._roomMemberMore);
  const glyphs = box.submorphs.filter((m) => m._roomMemberMore);
  const lineCount = (n) => { const rg = document.createRange(); rg.selectNodeContents(n); return new Set([].map.call(rg.getClientRects(), (q) => Math.round(q.top))).size; };
  const loose = box.submorphs.filter((m) => isText(m) && m !== c._membersHeading && !hasTip(m)).map((m) => { const n = m.renderContext().shapeNode; return { text: m.textString, color: m.getTextColor ? String(m.getTextColor()) : null, rect: R(n), fits: n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1, lines: lineCount(n) }; });
  const menuNode = document.querySelector('[data-room-member-menu]');
  const win = c._win ? R(c._win.renderContext().shapeNode) : null;
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight },
    win, heading: c._membersHeading ? c._membersHeading.textString : null, loose, count: rows.length, sending: c._localOwner ? c._localOwner.sending : null,
    rows: rows.map((row) => {
      const texts = row.submorphs.filter(isText);
      return { tip: row.toolTip, rect: R(row.renderContext().shapeNode), labels: texts.map((t) => t.textString),
        ends: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? R(sp).r : null; }),
        styles: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? getComputedStyle(sp).fontStyle : null; }) };
    }),
    glyphs: glyphs.map((g) => {
      const gn = g.renderContext().shapeNode, sp = gn.querySelector('span'), cs = getComputedStyle(gn);
      return { did: g._roomMemberMore, rect: R(gn), text: g.textString, tip: g.toolTip, ignored: g.eventsAreIgnored === true, bg: cs.backgroundColor, family: sp ? getComputedStyle(sp).fontFamily : cs.fontFamily,
        spanW: sp ? R(sp).w : null, mark: gn.getAttribute('data-room-member-more'), aria: gn.getAttribute('aria-label'), color: sp ? getComputedStyle(sp).color : null };
    }),
    menuCount: document.querySelectorAll('[data-room-member-menu]').length,
    menu: menuNode ? { rect: R(menuNode), did: menuNode.getAttribute('data-room-member-menu'), text: menuNode.innerText, items: [].map.call(menuNode.querySelectorAll('[data-room-member-make-owner]'), (n) => n.textContent.trim()),
      border: getComputedStyle(menuNode).borderColor, radius: getComputedStyle(menuNode).borderTopLeftRadius, bg: getComputedStyle(menuNode).backgroundColor } : null,
    text: node.innerText
  };
});

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-hostclient.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s room window holds the glyph, the menu and the act, and its LocalIdentity the call to the shell', /_localMoreGlyph/.test(K('RoomView.js')) && /_localOpenMenu/.test(K('RoomView.js')) && /_localMakeCoOwner/.test(K('RoomView.js')) && /cxOwner/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'rmo-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 1150 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const hostShaped = [];     // requests to a path only a host answers, from anywhere but the shell page
  ctx.on('request', (r) => {
    const u = r.url();
    try { const p = new URL(u); if (/^\/(@|c\/|dids\/)/.test(p.pathname) && !/start\.html/.test(r.frame() ? r.frame().url() : '')) hostShaped.push('[' + phase + '] ' + r.method() + ' ' + u); } catch (e) { /* not a URL */ }
    if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    (own ? outside : worldSide).push((own ? '' : '[' + phase + '] ') + r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|Permissions policy|youtube/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const waitQuestion = async () => { await page.bringToFront(); try { await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); } catch (e) { check('the shell raised its question when the page asked it to (the right op, for the right person)', false, String(e && e.message).slice(0, 100)); throw e; } };
    const ask = async (yes) => { await waitQuestion(); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const questionUp = async () => (await page.$('#keo-confirm:not([hidden])')) !== null;
    const questionText = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return e && !e.hidden ? { text: e.textContent, yes: (e.querySelector('button[data-ans="yes"]') || {}).textContent, no: (e.querySelector('button[data-ans="no"]') || {}).textContent } : null; });

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'rmo-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception'), O = await F.makePerson('inception'), U = await F.makePerson('inception'), V = await F.makePerson('inception');
    const certs = {}; for (const p of [E, O, U, V]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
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
    const log = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=200')).json()).entries.map((e) => ({ seq: e.receipt && e.receipt.seq, type: e.msg.hello.type, body: e.msg.hello.body }));
    const owners = (name) => H.store.ownerList(cxOf[name]).slice().sort();
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);
    // guild and lodge, made in Node: olive owns both, emma is an owner of both, the page is an ADMIN of both, a person with no name is a member
    await send('guild', O, 'genesis', { name: 'guild', host: H.host, policy: { join: 'open' } });
    await send('guild', E, 'member-join', {});
    await send('guild', O, 'owner-add', { did: E.did });
    await send('guild', O, 'member-add', { did: DID, role: 'admin' });
    await send('guild', V, 'member-join', {});
    await send('lodge', O, 'genesis', { name: 'lodge', host: H.host, policy: { join: 'open' }, parent: 'guild', room: {} });
    await send('lodge', E, 'member-join', {});
    await send('lodge', O, 'owner-add', { did: E.did });
    await send('lodge', O, 'member-add', { did: DID, role: 'admin' });
    await send('lodge', V, 'member-join', {});

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await sleep(500);
    // ownland: the page's own constellation; ring: a plain cluster of it, the page its only owner; emma, olive and a person with no name joined both
    let p1 = keoCall(frame, 'cx.create', { name: 'ownland', host: H.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes its own constellation ownland', r.ok, r);
    cxOf.ownland = (await summary('ownland')).cx;
    for (const P of [E, O, U]) await send('ownland', P, 'member-join', {});
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('ownland'), name: 'ring', join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes the cluster ring in it (its owner)', r.ok, r);
    cxOf.ring = (await summary('ring')).cx;
    for (const P of [E, O, U]) await send('ring', P, 'member-join', {});
    check('(setup) the host holds ring with four people and the page as its only owner, and lodge with olive and emma as owners', (await summary('ring')).members === 4 && eq(owners('ring'), [DID]) && eq(owners('lodge'), [O.did, E.did].sort()), [(await summary('ring')).members, owners('ring'), owners('lodge')]);
    const openChatOf = async (name) => {
      await frame.evaluate((a) => new Promise((res) => { lively.require('lively.identity.RoomView').toRun(function () { lively.identity.RoomView.openLocal(a, { rooms: [] }); res(); }); }), addr(name));
      return until(async () => {
        const x = await worldFrame(page).evaluate((a) => { const c = lively.identity.RoomView._shown; return c && c._name === a && c._membersBox && c._participants && c._participants.length ? c._participants.length : 0; }, addr(name));
        return x ? x : null;
      }, 60000);
    };
    const fr = () => worldFrame(page);
    let opened = await openChatOf('ring');
    frame = fr();
    check('(setup) the room window opens for ring and its column lists four people', opened === 4, opened);
    // what the page is asked to copy (the row under a glyph copies a person's identity; a press on the glyph must not)
    const spyCopy = () => fr().evaluate(() => { const LI = lively.identity.localIdentity; if (!window.__copyWrapped) { const o = LI.copyText; window.__copyWrapped = true; LI.copyText = function (t, cb) { window.__copied.push(t); return o.call(this, t, cb); }; } window.__copied = []; });
    await spyCopy();
    let P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 ? m : null; }, 20000);
    if (!P) { note('column: ' + JSON.stringify(await readCol(fr())).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'rmo-fail-ring.png') }); }
    const didOfRow = (m, i) => { const t = m.rows[i].tip; const x = /did:keo:[^ ]+/.exec(t); return x ? x[0] : null; };
    check('the page is first, "Owner" under its name with "(you)" whole (it is the only owner, so not "Co-owner"); the three who joined follow, with no role under their names', !!P && P.rows[0].labels[1] === 'Owner' && /\(you\)$/.test(P.rows[0].labels[0]) && P.rows.slice(1).every((x) => x.labels.length === 1) && didOfRow(P, 0) === DID, P && P.rows.map((x) => x.labels));
    const idx = {}; if (P) for (let i = 0; i < P.count; i++) idx[didOfRow(P, i)] = i;
    const emmaLabel0 = P && P.rows[idx[E.did]] && P.rows[idx[E.did]].labels[0];
    check('every person the page may make a co-owner has a glyph, and the page\'s own row has none: three glyphs, one for each of the people who are not owners', !!P && P.glyphs.length === 3 && eq(P.glyphs.map((g) => g.did).sort(), [E.did, O.did, U.did].sort()) && !P.glyphs.some((g) => g.did === DID), P && P.glyphs.map((g) => g.did));
    const G = (m, did) => m.glyphs.filter((g) => g.did === did)[0];
    const rowOf = (m, did) => m.rows[idx[did]];
    check('a glyph is a 20 px round "more" button, the ligature of the icon font (its word "more_vert" does not show: the drawn word is no wider than the glyph), with the tooltip "More" and no ignored events', !!P && P.glyphs.every((g) => g.text === 'more_vert' && Math.abs(g.rect.w - 20) < 1 && Math.abs(g.rect.h - 20) < 1 && /Material Symbols Rounded/.test(g.family) && g.spanW <= 24 && g.tip === 'More' && !g.ignored), P && P.glyphs.map((g) => [g.rect.w, g.rect.h, g.family, g.spanW, g.tip, g.ignored]));
    check('each glyph lies inside its own row, at the right, 10 px under the row\'s top (level with the name), inside the column', !!P && P.glyphs.every((g) => { const row = rowOf(P, g.did); return g.rect.y >= row.rect.y + 9 && g.rect.b <= row.rect.b - 9 && g.rect.r <= row.rect.r - 1 && g.rect.r >= row.rect.r - 8 && g.rect.r <= P.box.r - 4; }), P && P.glyphs.map((g) => [g.rect, rowOf(P, g.did).rect]));
    check('no label runs under a glyph: the words of a row with a glyph end before it, those of the page\'s own row run as far as before', !!P && P.glyphs.every((g) => rowOf(P, g.did).ends.every((e) => e !== null && e <= g.rect.x - 1)) && P.rows[0].ends.every((e) => e !== null && e <= P.rows[0].rect.r - 2), P && [P.glyphs.map((g) => g.rect.x), P.rows.map((x) => x.ends)]);
    check('a glyph is marked for a screen reader ("More for <name>") and carries the person\'s identity as its mark', !!P && P.glyphs.every((g) => /^More for /.test(g.aria || '') && g.mark === g.did), P && P.glyphs.map((g) => [g.aria, g.mark]));
    check('the heading counts four, no menu is open and no sentence stands under the list', !!P && /4$/.test(P.heading || '') && P.menuCount === 0 && P.loose.length === 0, P && [P.heading, P.menuCount, P.loose]);
    check('the column lies inside the window', !!P && !!P.win && P.box.x >= P.win.x && P.box.r <= P.win.r + 1 && P.box.b <= P.win.b + 1, P && [P.box, P.win]);
    await page.screenshot({ path: path.join(WORK, 'rmo-1-ring.png') });
    note('ring column: ' + JSON.stringify(P && { box: [Math.round(P.box.w), Math.round(P.box.h)], labels: P.rows.map((x) => x.labels), glyphs: P.glyphs.map((g) => [Math.round(g.rect.x - P.box.x), Math.round(g.rect.y - P.box.y)]) }));

    phase = 'E';
    const glyphRect = (did) => rectOf(fr(), (d) => lively.identity.RoomView._shown._membersBox.submorphs.filter((m) => m._roomMemberMore === d)[0], did);
    const rowRectOf = (did) => rectOf(fr(), (d) => lively.identity.RoomView._shown._membersBox.submorphs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length && !m._roomMemberMore && m.toolTip.indexOf(d) >= 0)[0], did);
    const itemRect = () => rectOf(fr(), () => document.querySelector('[data-room-member-make-owner]'), null);
    const bgOf = async (did) => (await readCol(fr())).glyphs.filter((g) => g.did === did)[0].bg;
    const gE = await glyphRect(E.did);
    const bg0 = await bgOf(E.did);
    await page.mouse.move(gE.x + gE.w / 2, gE.y + gE.h / 2, { steps: 4 }); await sleep(300);
    const bg1 = await bgOf(E.did);
    const rr0 = await rowRectOf(DID);
    await page.mouse.move(rr0.x + rr0.w / 2, rr0.y + rr0.h / 2, { steps: 4 }); await sleep(300);
    const bg2 = await bgOf(E.did);
    check('a real mouse move onto a glyph tints it (a white veil at 14 %) and moving off clears it', /rgba?\(0, 0, 0, 0\)|transparent/.test(bg0) && /rgba\(255, 255, 255, 0\.14/.test(bg1) && /rgba?\(0, 0, 0, 0\)|transparent/.test(bg2), [bg0, bg1, bg2]);

    phase = 'F';
    await click(page, await glyphRect(E.did), 'the glyph on emma\'s row');
    let M = await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 10000);
    check('a real press on emma\'s glyph opens one small menu, for emma, and the page was asked to copy nothing (the row under the glyph copies; the glyph takes the press)', !!M && M.menuCount === 1 && M.menu.did === E.did && eq(await fr().evaluate(() => window.__copied), []), M && [M.menuCount, M.menu]);
    check('the menu has the person\'s name as its header (cut to fit) and one item, "Make co-owner", and nothing else', !!M && M.menu.items.length === 1 && M.menu.items[0] === 'Make co-owner' && /^emma@\S*\s+Make co-owner$/.test(M.menu.text.trim()), M && M.menu.text);
    const gEo = M && G(M, E.did);
    const vw = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    check('the menu is white with a 1 px pink line and 8 px corners, 176 px wide, directly under its glyph with right edges level, on the screen', !!M && /255, 255, 255/.test(M.menu.bg) && /232, 73, 126/.test(M.menu.border) && /^8px/.test(M.menu.radius) && Math.abs(M.menu.rect.w - 176) <= 1 && Math.abs(M.menu.rect.r - gEo.rect.r) <= 1.5 && M.menu.rect.y >= gEo.rect.b && M.menu.rect.y <= gEo.rect.b + 8 && M.menu.rect.x >= 0 && M.menu.rect.b <= vw.h, M && [M.menu.rect, gEo.rect, vw]);
    check('the glyph of the open menu is tinted (a white veil at 22 %) while it is open', !!M && /rgba\(255, 255, 255, 0\.22/.test(gEo.bg), gEo && gEo.bg);
    await page.screenshot({ path: path.join(WORK, 'rmo-2-menu.png') });
    await click(page, await glyphRect(E.did), 'the same glyph again');
    M = await until(async () => { const m = await readCol(fr()); return m && !m.menu ? m : null; }, 5000);
    check('a second press on the same glyph closes the menu and the glyph is clear again', !!M && M.menuCount === 0 && !/0\.22/.test(G(M, E.did).bg), M && [M.menuCount, M.glyphs.map((g) => g.bg)]);
    // an open menu lies over the glyphs of the rows under it, so the second press is made on a glyph ABOVE it: olive's menu first, then emma's glyph
    await click(page, await glyphRect(O.did), 'olive');
    M = await until(async () => { const m = await readCol(fr()); return m && m.menu && m.menu.did === O.did ? m : null; }, 5000);
    await click(page, await glyphRect(E.did), 'emma');
    M = await until(async () => { const m = await readCol(fr()); return m && m.menu && m.menu.did === E.did ? m : null; }, 5000);
    check('a press on another glyph closes the first menu and opens that person\'s: one menu, for emma, and olive\'s glyph is clear again', !!M && M.menuCount === 1 && /^emma@/.test(M.menu.text.trim()) && !/0\.22/.test(G(M, O.did).bg), M && [M.menuCount, M.menu && M.menu.text, G(M, O.did).bg]);
    // a press that began on the menu's header and ends on the item is not a press on the item
    const mHead = await rectOf(fr(), () => document.querySelector('[data-room-member-menu]'), null);
    const mItem = await itemRect();
    await page.mouse.move(mHead.x + 40, mHead.y + 10); await page.mouse.down(); await page.mouse.move(mItem.x + mItem.w / 2, mItem.y + mItem.h / 2, { steps: 4 }); await page.mouse.up(); await sleep(1500);
    M = await readCol(fr());
    check('a release on "Make co-owner" that followed a press on the menu\'s header (not on the item) asks nothing: no question is raised and the menu is still open', !!M && M.menuCount === 1 && !(await questionUp()), M && M.menuCount);
    await page.keyboard.press('Escape');
    M = await until(async () => { const m = await readCol(fr()); return m && !m.menu ? m : null; }, 5000);
    check('Escape closes the menu', !!M && M.menuCount === 0, M && M.menuCount);
    await click(page, await glyphRect(U.did), 'the glyph of the person with no name');
    M = await until(async () => { const m = await readCol(fr()); return m && m.menu && m.menu.did === U.did ? m : null; }, 5000);
    check('a person with no name has a menu too, headed by the short identity ("@keo:…")', !!M && /^@keo:/.test(M.menu.text.trim()), M && M.menu && M.menu.text);
    // a redraw of the column (the list read again) closes an open menu: the rows are new morphs and the menu would point at nothing
    await fr().evaluate(() => lively.identity.RoomView._shown._localLoadMembers());
    await sleep(1500);
    M = await readCol(fr());
    check('a redraw of the column while a menu is open (the list is read again) closes the menu and leaves no glyph tinted', !!M && M.menuCount === 0 && M.glyphs.every((g) => !/0\.22/.test(g.bg)), M && [M.menuCount, M.glyphs.map((g) => g.bg)]);
    await click(page, await glyphRect(U.did), 'the glyph of the person with no name, once more');
    await until(async () => { const m = await readCol(fr()); return m && m.menu && m.menu.did === U.did ? m : null; }, 5000);
    const headR = await rectOf(fr(), () => lively.identity.RoomView._shown._membersHeading, null);
    await page.mouse.click(headR.x + 20, headR.y + headR.h / 2);
    M = await until(async () => { const m = await readCol(fr()); return m && !m.menu ? m : null; }, 5000);
    check('a press anywhere else (on the column\'s heading) closes the menu', !!M && M.menuCount === 0, M && M.menuCount);
    await click(page, await glyphRect(U.did), 'the glyph again');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    const chatR = await rectOf(fr(), () => lively.identity.RoomView._shown._chatBox, null);
    await page.mouse.click(chatR.x + chatR.w / 2, chatR.y + 120);
    M = await until(async () => { const m = await readCol(fr()); return m && !m.menu ? m : null; }, 5000);
    check('a press in the chat beside the column closes the menu too', !!M && M.menuCount === 0, M && M.menuCount);
    check('nothing was copied by any of those presses and no question was raised', eq(await fr().evaluate(() => window.__copied), []) && !(await questionUp()), await fr().evaluate(() => window.__copied));
    const oRow = await rowRectOf(O.did);
    await page.mouse.click(oRow.x + 40, oRow.y + 20);
    const copied = await until(async () => { const x = await fr().evaluate(() => window.__copied); return x && x.length ? x : null; }, 10000);
    check('a press on the row itself still asks the page to copy that person\'s identity, once', !!copied && eq(copied, [O.did]), copied);
    await fr().evaluate(() => { window.__copied = []; });

    phase = 'G';
    // a No: the shell's question, then a grey sentence under the list and nothing sent
    const posts0 = hostPosts().length, log0 = (await log('ring')).length;
    await click(page, await glyphRect(E.did), 'emma\'s glyph');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    await click(page, await itemRect(), 'Make co-owner');
    await waitQuestion();
    const q1 = await questionText();
    check('the shell raises its own question: the title makes emma a co-owner of ring, the button says "Make co-owner", the other "Cancel", the sentence names the host and says "(it has 1 owner now)"', !!q1 && /Make emma@\S+ a co-owner of \S+\/c\/ring\?/.test(q1.text) && (q1.yes || '').trim() === 'Make co-owner' && /Cancel/.test(q1.no || '') && /\(it has 1 owner now\)/.test(q1.text), q1);
    P = await readCol(fr());
    const emRow = P && P.rows[idx[E.did]];
    check('while the question is open emma\'s row says "Making co-owner\u2026" in italics under her name, her glyph is gone, the other two are faded (inert) and take no press, and no menu is open', !!P && emRow.labels[1] === 'Making co-owner\u2026' && emRow.styles[1] === 'italic' && !P.glyphs.some((g) => g.did === E.did) && P.glyphs.length === 2 && P.glyphs.every((g) => g.ignored && /150, 110, 180/.test(g.color || '')) && P.menuCount === 0, P && [emRow, P.glyphs.map((g) => [g.ignored, g.color])]);
    check('her name keeps the same room as before (the label is exactly the one it was), so nothing jumps while the question is open', !!P && !!emmaLabel0 && emRow.labels[0] === emmaLabel0, P && [emRow.labels[0], emmaLabel0]);
    await page.screenshot({ path: path.join(WORK, 'rmo-3-question.png') });
    await ask(false);
    P = await until(async () => { const m = await readCol(fr()); return m && m.loose.length ? m : null; }, 10000);
    check('a No leaves "Not done: it was not confirmed." in grey under the list, emma\'s row as it was (no role), all three glyphs back and active, and nothing sent to the host', !!P && P.loose.length === 1 && P.loose[0].text === 'Not done: it was not confirmed.' && /176,\s*180,\s*190/.test(P.loose[0].color || '') && P.rows[idx[E.did]].labels.length === 1 && P.glyphs.length === 3 && P.glyphs.every((g) => !g.ignored) && hostPosts().length === posts0 && (await log('ring')).length === log0 && eq(owners('ring'), [DID]), P && [P.loose, P.glyphs.length, hostPosts().length - posts0, owners('ring')]);
    note('the grey sentence colour is ' + (P && P.loose[0] && P.loose[0].color));
    check('the sentence lies under the last row, inside the column, and is drawn whole', !!P && P.loose[0].fits && P.loose[0].rect.y >= P.rows[3].rect.b - 1 && P.loose[0].rect.r <= P.box.r && P.loose[0].rect.b <= P.box.b + 1, P && [P.loose[0].rect, P.rows[3].rect, P.box]);
    await page.screenshot({ path: path.join(WORK, 'rmo-4-no.png') });
    check('nothing was copied during the question and the answer', eq(await fr().evaluate(() => window.__copied), []), await fr().evaluate(() => window.__copied));

    phase = 'H';
    // a Yes (after the shell's ten seconds): one owner-add, the host's table holds emma, both owners say "Co-owner", the glyph is gone from her row only
    await sleep(10500);
    const sendBefore = hostPosts().length, logBefore = await log('ring');
    await click(page, await glyphRect(E.did), 'emma\'s glyph');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    await click(page, await itemRect(), 'Make co-owner');
    await ask(true);
    P = await until(async () => { const m = await readCol(fr()); return m && m.rows[idx[E.did]] && m.rows[idx[E.did]].labels[1] === 'Co-owner' && !m.loose.length ? m : null; }, 30000);
    check('after a Yes the host holds emma as an owner next to the page\'s person', eq(owners('ring'), [DID, E.did].sort()), owners('ring'));
    const logAfter = await log('ring');
    check('exactly one event was added: an owner-add naming emma, with nothing else in its body', logAfter.length === logBefore.length + 1 && logAfter[logAfter.length - 1].type === 'owner-add' && logAfter[logAfter.length - 1].body.did === E.did && eq(Object.keys(logAfter[logAfter.length - 1].body), ['did']) && hostPosts().length === sendBefore + 1, logAfter.slice(logBefore.length));
    check('emma\'s row says "Co-owner" and so does the page\'s own row (two owners: every owner says so); olive and the person with no name say nothing', !!P && P.rows[idx[E.did]].labels[1] === 'Co-owner' && P.rows[0].labels[1] === 'Co-owner' && P.rows[idx[O.did]].labels.length === 1 && P.rows[idx[U.did]].labels.length === 1, P && P.rows.map((x) => x.labels));
    check('emma has no glyph any more; olive and the person with no name keep theirs, and the page\'s own row still has none', !!P && eq(P.glyphs.map((g) => g.did).sort(), [O.did, U.did].sort()) && P.glyphs.every((g) => !g.ignored), P && P.glyphs.map((g) => [g.did, g.ignored]));
    check('the row order did not change (the page first, then emma: an owner is listed before members), and no note stands under the list', !!P && didOfRow(P, 0) === DID && didOfRow(P, 1) === E.did && P.loose.length === 0, P && [didOfRow(P, 0), didOfRow(P, 1), P.loose]);
    const said = await until(() => fr().evaluate(() => { const m = /(\S+@\S+) is now a co-owner\./.exec(document.body.innerText); return m ? m[0] : null; }), 3000);
    check('a green sentence names the person: "emma@host is now a co-owner." (it stays three seconds; polled from the moment the row changed)', !!said && /^emma@\S+ is now a co-owner\.$/.test(said), said);
    check('nothing was copied by the whole act', eq(await fr().evaluate(() => window.__copied), []), await fr().evaluate(() => window.__copied));
    await page.screenshot({ path: path.join(WORK, 'rmo-5-yes.png') });
    await fr().evaluate(() => lively.identity.RoomView._shown._localLoadMembers());
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 && m.rows.some((x) => x.labels[1] === 'Co-owner') ? m : null; }, 20000);
    check('read again from the shell the list still says Co-owner on both owners (what the screen showed was what the host holds)', !!P && P.rows[0].labels[1] === 'Co-owner' && P.rows[idx[E.did]].labels[1] === 'Co-owner', P && P.rows.map((x) => x.labels));

    phase = 'I';
    // a person who left meanwhile: the shell reads the log fresh (after its five seconds), refuses in words with no question and nothing sent, and the column says it in light red
    await sleep(6500);
    await send('ring', U, 'member-remove', { did: U.did });
    const posts1 = hostPosts().length;
    await click(page, await glyphRect(U.did), 'the glyph of the person who left');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    await click(page, await itemRect(), 'Make co-owner');
    P = await until(async () => { const m = await readCol(fr()); return m && m.loose.length && /not in/.test(m.loose[0].text) ? m : null; }, 20000);
    check('a refusal is said in the shell\'s words under the list ("That person is not in ..."), in light red (255, 170, 170), drawn WHOLE (on two lines, nothing cut off at the column\'s edge), no question was raised, nothing was written to the host and the row is as it was', !!P && P.loose[0].fits && P.loose[0].lines >= 2 && /^That person is not in \S+\/c\/ring\.$/.test(P.loose[0].text) && /255,\s*170,\s*170/.test(P.loose[0].color || '') && !(await questionUp()) && hostPosts().length === posts1 && P.rows[idx[U.did]].labels.length === 1, P && [P.loose, hostPosts().length - posts1]);
    check('the glyphs are back after the refusal (olive\'s and the other one)', !!P && P.glyphs.length === 2 && P.glyphs.every((g) => !g.ignored), P && P.glyphs.length);
    await page.screenshot({ path: path.join(WORK, 'rmo-6-refused.png') });

    phase = 'J';
    // lodge: the page is an ADMIN there, and two owners: "Co-owner" on both for the person looking, and no glyph on any row
    opened = await openChatOf('lodge');
    frame = fr();
    await spyCopy();
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 ? m : null; }, 30000);
    if (!P) { note('lodge column: ' + JSON.stringify(await readCol(fr())).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'rmo-fail-lodge.png') }); }
    check('lodge lists four people: olive and emma first, both saying "Co-owner" (two owners), then the page as "Admin" with "(you)", then the person with no name', !!P && P.rows[0].labels[1] === 'Co-owner' && P.rows[1].labels[1] === 'Co-owner' && P.rows[2].labels[1] === 'Admin' && /\(you\)$/.test(P.rows[2].labels[0]) && P.rows[3].labels.length === 1, P && P.rows.map((x) => x.labels));
    check('an admin (not an owner) sees no glyph on any row and no menu', !!P && P.glyphs.length === 0 && P.menuCount === 0, P && P.glyphs.length);
    await page.screenshot({ path: path.join(WORK, 'rmo-7-lodge.png') });

    phase = 'K';
    // stand-ins for the shell's answers: only the page's calls to cxMembers and cxOwner are replaced, and put back
    const stub = (fnSrc) => fr().evaluate((src) => { const LI = lively.identity.localIdentity; if (!window.__realCxMembers) window.__realCxMembers = LI.cxMembers; LI.cxMembers = (new Function('return (' + src + ')'))(); lively.identity.RoomView._shown._localLoadMembers(); }, fnSrc.toString());
    const unstub = () => fr().evaluate(() => { if (window.__realCxMembers) lively.identity.localIdentity.cxMembers = window.__realCxMembers; if (window.__realCxOwner) lively.identity.localIdentity.cxOwner = window.__realCxOwner; });
    const D = (c, i) => 'did:keo:abc:' + (c + String(i)).padEnd(43, c);
    const setPeople = (people) => fr().evaluate((x) => { window.__people = x; }, people);
    const roleCases = [
      ['an owner alone', [{ did: D('a', 1), role: 'owner', you: true }], 0, ['Owner']],
      ['an ordinary member among two owners', [{ did: D('a', 1), role: 'owner', you: false }, { did: D('a', 2), role: 'owner', you: false }, { did: D('b', 3), role: 'member', you: true }, { did: D('b', 4), role: 'member', you: false }], 0, ['Co-owner', 'Co-owner', undefined, undefined]],
      ['an admin among an owner and members', [{ did: D('a', 1), role: 'owner', you: false }, { did: D('c', 2), role: 'admin', you: true }, { did: D('b', 3), role: 'member', you: false }], 0, ['Owner', 'Admin', undefined]],
      ['an owner with an admin and a member, so a glyph on each of the two', [{ did: D('a', 1), role: 'owner', you: true }, { did: D('c', 2), role: 'admin', you: false }, { did: D('b', 3), role: 'member', you: false }], 2, ['Owner', 'Admin', undefined]],
      ['one of eight owners with a member: the glyph stays and the shell says why it cannot', Array.from({ length: 8 }, (_, i) => ({ did: D('a', i + 1), role: 'owner', you: i === 3 })).concat([{ did: D('b', 9), role: 'member', you: false }]), 1, ['Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', undefined]]
    ];
    for (const [label, people, glyphs, words] of roleCases) {
      await setPeople(people);
      await stub(function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); });
      P = await until(async () => { const m = await readCol(fr()); return m && m.count === people.length ? m : null; }, 10000);
      check('(' + label + ') the column draws ' + glyphs + ' glyph(s) and the rows say ' + JSON.stringify(words.map((w) => w || '')), !!P && P.glyphs.length === glyphs && eq(P.rows.map((x) => x.labels[1]), words), P && [P.glyphs.length, P.rows.map((x) => x.labels)]);
    }
    // the shell's answer to the act is a stand-in too: a long refusal wraps under the list; a held answer keeps the busy state through a redraw and ends on the answer
    const people3 = [{ did: D('a', 1), role: 'owner', you: true }, { did: D('c', 2), role: 'admin', you: false }, { did: D('b', 3), role: 'member', you: false }];
    await setPeople(people3);
    await stub(function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); });
    await until(async () => { const m = await readCol(fr()); return m && m.count === 3 ? m : null; }, 10000);
    const LONG_SAY = 'This constellation already has as many owners as it may (8). Ask one of them to leave, or to be taken off, before making anybody else a co-owner of it, because the host will not take more than eight.';
    await fr().evaluate((s) => { const LI = lively.identity.localIdentity; if (!window.__realCxOwner) window.__realCxOwner = LI.cxOwner; window.__ownerCalls = []; LI.cxOwner = function (a, d, cb) { window.__ownerCalls.push([a, d]); cb(new Error(s)); }; }, LONG_SAY);
    await click(page, await glyphRect(D('b', 3)), 'the member\'s glyph');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    await click(page, await itemRect(), 'Make co-owner');
    P = await until(async () => { const m = await readCol(fr()); return m && m.loose.length ? m : null; }, 10000);
    const calls1 = await fr().evaluate(() => window.__ownerCalls);
    check('a long refusal wraps inside the column on several lines (at least five are drawn, none is cut off), in light red, under the last row, and the call named the cluster and the person', !!P && P.loose[0].text === LONG_SAY && P.loose[0].fits && P.loose[0].lines >= 5 && P.loose[0].rect.h >= 60 && P.loose[0].rect.r <= P.box.r && P.loose[0].rect.y >= P.rows[2].rect.b - 1 && /255,\s*170,\s*170/.test(P.loose[0].color || '') && calls1.length === 1 && calls1[0][1] === D('b', 3) && calls1[0][0] === addr('lodge'), P && [P.loose, calls1]);
    await page.screenshot({ path: path.join(WORK, 'rmo-8-long.png') });
    // a held answer: the busy state stays through a redraw (the column read again) and ends on the answer; presses meanwhile do nothing
    await fr().evaluate(() => { lively.identity.localIdentity.cxOwner = function (a, d, cb) { window.__ownerCalls.push([a, d]); window.__release = function (err, r) { cb(err, r); }; }; });
    await click(page, await glyphRect(D('b', 3)), 'the member\'s glyph');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    await click(page, await itemRect(), 'Make co-owner');
    P = await until(async () => { const m = await readCol(fr()); return m && m.sending === D('b', 3) ? m : null; }, 5000);
    check('while an answer is held the row says "Making co-owner\u2026", the sentence of the last try is gone and the other glyph is inert', !!P && P.rows[2].labels[1] === 'Making co-owner\u2026' && P.loose.length === 0 && P.glyphs.length === 1 && P.glyphs[0].ignored, P && [P.rows.map((x) => x.labels), P.loose, P.glyphs.length]);
    await fr().evaluate(() => lively.identity.RoomView._shown._localLoadMembers());
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 3 ? m : null; }, 5000);
    check('a redraw of the column while the answer is held keeps the busy state (the row still says so and the glyph is inert)', !!P && P.rows[2].labels[1] === 'Making co-owner\u2026' && P.glyphs.length === 1 && P.glyphs[0].ignored, P && P.rows.map((x) => x.labels));
    await click(page, await glyphRect(D('c', 2)).catch(() => null), 'the faded glyph').catch(() => {});
    await sleep(500);
    P = await readCol(fr());
    check('a press on the faded glyph while an answer is held opens no menu and makes no second call', !!P && P.menuCount === 0 && (await fr().evaluate(() => window.__ownerCalls)).length === 2, P && [P.menuCount, await fr().evaluate(() => window.__ownerCalls.length)]);
    await fr().evaluate(() => { lively.identity.RoomView._shown._localMakeCoOwner('did:keo:abc:' + 'c2'.padEnd(43, 'c')); });
    check('a second act asked for while one is held (the code called directly, which no press can do) sends nothing more', (await fr().evaluate(() => window.__ownerCalls)).length === 2, await fr().evaluate(() => window.__ownerCalls.length));
    // the shell's answer comes while the list is being read again: the row says "Co-owner" at once (the new reading is HELD, so what the row says between the answer and the reading
    // is seen on its own), the green sentence uses the name the shell answered (a 44-character name: the status box is made as wide as the sentence needs), the list is read again
    // once, and what that reading says is what the column then shows (here a fourth person, an owner who came meanwhile)
    const ZOE = 'zoe-with-a-rather-long-name@host.example.org', ZOE_SAID = ZOE + ' is now a co-owner.';
    const people4 = people3.map((x) => x.did === D('b', 3) ? Object.assign({}, x, { role: 'owner' }) : x).concat([{ did: D('a', 4), role: 'owner', you: false }]);
    await setPeople(people4);
    await fr().evaluate(() => { window.__heldReads = []; lively.identity.localIdentity.cxMembers = function (a, cb) { window.__heldReads.push(function () { cb(null, { address: a, people: window.__people, total: window.__people.length }); }); }; });
    await fr().evaluate((n) => window.__release(null, { address: 'x', name: n }), ZOE);
    P = await until(async () => { const m = await readCol(fr()); return m && m.rows[2] && m.rows[2].labels[1] === 'Co-owner' && !m.rows.some((x) => x.labels[1] === 'Making co-owner\u2026') ? m : null; }, 10000);
    check('the held answer ends the busy state at once (the new reading is still held): the person\'s row says "Co-owner", the page\'s own row too (two owners now), and the glyph of the admin is active again', !!P && P.count === 3 && P.rows[0].labels[1] === 'Co-owner' && P.rows[2].labels[1] === 'Co-owner' && P.glyphs.length === 1 && !P.glyphs[0].ignored, P && [P.rows.map((x) => x.labels), P.glyphs.map((g) => g.ignored)]);
    const saidZoe = await until(() => fr().evaluate((t) => document.body.innerText.indexOf(t) >= 0 ? t : null, ZOE_SAID), 3000);
    check('the green sentence uses the name the shell answered (a 44-character name) and sits on one line', saidZoe === ZOE_SAID && (await fr().evaluate((t) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let tn = null; while (w.nextNode()) { if (w.currentNode.nodeValue.indexOf(t) >= 0) { tn = w.currentNode; break; } } if (!tn) return false; const r = document.createRange(); r.selectNodeContents(tn); return [].map.call(r.getClientRects(), (c) => Math.round(c.top)).filter((v, i, a) => a.indexOf(v) === i).length === 1; }, ZOE_SAID)), saidZoe);
    const readsAsked = await until(() => fr().evaluate(() => window.__heldReads.length || null), 5000);
    check('after the shell\'s answer the list is read again, once', readsAsked === 1, readsAsked);
    await fr().evaluate(() => window.__heldReads.forEach((f) => f()));
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 ? m : null; }, 10000);
    check('the reading brings the fourth person, an owner who came meanwhile: four rows, every owner saying "Co-owner", only the admin\'s glyph left', !!P && eq(P.rows.map((x) => x.labels[1]), ['Co-owner', 'Admin', 'Co-owner', 'Co-owner']) && P.glyphs.length === 1, P && [P.rows.map((x) => x.labels), P.glyphs.length]);
    // a new act for the admin, held; the window is closed while the answer is held: the late answer must change nothing and throw nothing
    await fr().evaluate(() => { lively.identity.localIdentity.cxMembers = function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); }; lively.identity.RoomView._shown._localLoadMembers(); });
    await until(async () => { const m = await readCol(fr()); return m && m.count === 4 && m.glyphs.length === 1 ? m : null; }, 10000);
    await click(page, await glyphRect(D('c', 2)), 'the admin\'s glyph');
    await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    await click(page, await itemRect(), 'Make co-owner');
    P = await until(async () => { const m = await readCol(fr()); return m && m.sending === D('c', 2) ? m : null; }, 5000);
    check('a second act, for the admin, is held: her row says "Making co-owner\u2026"', !!P && P.rows[1].labels[1] === 'Making co-owner\u2026', P && P.rows.map((x) => x.labels));
    const errs0 = errors.length;
    const headerR = await rectOf(fr(), () => lively.identity.RoomView._shown._headerBox.submorphs.find(function (m) { return (m.submorphs || []).some(function (s) { return s.textString === 'Drift'; }); }), null);
    await click(page, headerR, 'Drift');
    await until(async () => (await fr().evaluate(() => !lively.identity.RoomView._shown)) ? true : null, 10000);
    await fr().evaluate(() => { window.__release(null, { name: 'late@host' }); });
    await sleep(1000);
    check('an answer that comes after the window was closed (Drift) changes nothing, shows no green sentence and raises no error', errors.length === errs0 && !(await fr().evaluate(() => /late@host/.test(document.body.innerText))) && !(await fr().evaluate(() => !!lively.identity.RoomView._shown)), errors.slice(errs0));
    await unstub();

    phase = 'L';
    // forty people and the menu on the last row: placed on the screen, above its glyph when there is no room under it, closed when the list scrolls
    opened = await openChatOf('ring');
    await spyCopy();
    const people40 = [{ did: D('a', 1), role: 'owner', you: true }].concat(Array.from({ length: 39 }, (_, i) => ({ did: D('m', i + 2), role: 'member', you: false })));
    await setPeople(people40);
    await stub(function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); });
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 40 ? m : null; }, 10000);
    check('a list of forty draws forty rows and thirty-nine glyphs and scrolls (the column is taller than the window shows)', !!P && P.glyphs.length === 39 && P.box.scrollHeight > P.box.clientHeight + 100, P && [P.glyphs.length, P.box.scrollHeight, P.box.clientHeight]);
    await fr().evaluate(() => { const n = lively.identity.RoomView._shown._membersBox.renderContext().shapeNode; n.scrollTop = n.scrollHeight; });
    await sleep(500);
    await click(page, await glyphRect(D('m', 40)), 'the last glyph');
    M = await until(async () => { const m = await readCol(fr()); return m && m.menu ? m : null; }, 5000);
    const vh = await page.evaluate(() => innerHeight);
    check('the menu of the last row lies ABOVE its glyph, inside the column and so inside the window (it would hang out of the window\'s bottom edge if it opened below), right edges level with the glyph\'s', !!M && M.menu.rect.b <= G(M, D('m', 40)).rect.y + 1 && M.menu.rect.y >= M.box.y && M.menu.rect.b <= M.box.b && M.menu.rect.b <= M.win.b && M.menu.rect.x >= 0 && Math.abs(M.menu.rect.r - G(M, D('m', 40)).rect.r) <= 1.5, M && [M.menu.rect, G(M, D('m', 40)).rect, M.box, M.win]);
    await page.screenshot({ path: path.join(WORK, 'rmo-9-last.png') });
    await page.mouse.wheel(0, -300);
    M = await until(async () => { const m = await readCol(fr()); return m && !m.menu ? m : null; }, 5000);
    check('scrolling the list with the wheel closes the menu', !!M && M.menuCount === 0, M && M.menuCount);
    // a menu that is open when the code opens ANOTHER cluster's window in this one's place goes with the old window (no press is made, so the outside-press handler cannot be what closes it)
    await click(page, await glyphRect(D('m', 2)), 'a glyph near the top');
    const open1 = await until(async () => { const m = await readCol(fr()); return m && m.menu ? m.menuCount : null; }, 5000);
    await openChatOf('lodge');
    await sleep(500);
    const left1 = await fr().evaluate(() => document.querySelectorAll('[data-room-member-menu]').length);
    check('a menu that is open when another cluster\'s window takes the place of this one goes with the old window: none is left in the world', open1 === 1 && left1 === 0, [open1, left1]);
    await unstub();
    // a crowd of 300: drawn whole, every row and glyph there
    opened = await openChatOf('ring');
    await setPeople([{ did: D('a', 1), role: 'owner', you: true }].concat(Array.from({ length: 299 }, (_, i) => ({ did: D('m', i + 2), role: 'member', you: false }))));
    const t300 = Date.now();
    await stub(function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); });
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 300 ? m : null; }, 30000);
    check('a crowd of 300 is drawn whole: 300 rows and 299 glyphs', !!P && P.glyphs.length === 299, P && [P.count, P.glyphs.length]);
    note('300 people drawn in ' + (Date.now() - t300) + ' ms (from the stand-in answer to the last row seen by a poll every 250 ms)');
    await unstub();

    phase = 'M';
    check('the world frame asked no host for anything (no request to a path only a host answers)', hostShaped.length === 0, hostShaped.slice(0, 5));
    const strays = outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf('http://' + registrar.host) < 0 && !/musicpod|cdn/i.test(x));
    check('nothing left the package but to the hosts this test started', strays.length === 0, strays.slice(0, 6));
    check('no page error and no console error', errors.length === 0, errors.slice(0, 5));
    if (worldSide.length) note('world-frame requests: ' + worldSide.slice(0, 6).join(' | '));
  } catch (e) {
    failed++;
    console.log('FATAL [' + phase + '] ' + (e && e.stack || e));
    try { const pg = ctx.pages()[0]; if (pg) await pg.screenshot({ path: path.join(WORK, 'rmo-fatal.png') }); } catch (e2) { /* nothing to shoot */ }
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + (failed ? 'FAILED: ' + failed + ' of ' + (passed + failed) : 'ALL PASSED: ' + passed) + ' (' + passed + ' passed)');
  process.exit(failed ? 1 : 0);
})();
