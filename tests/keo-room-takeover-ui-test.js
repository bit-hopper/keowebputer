// TAKING A CLUSTER OVER FROM THE CHAT WINDOW'S MEMBERS COLUMN (kernel RoomView local mode: `_localTakeoverNotice`, `_localTakeOver`, the marks "left <constellation>" in `_renderLocalMembers`;
// LocalIdentity cxTakeover over the shell's op cx.takeover; the shell's cx.members saying `parent`, `out` and `takeover`), by REAL clicks, against a REAL keo-server host started on a
// loopback port by this test (the host's own code, from the sibling repository), a virtual authenticator and people made in Node. The shell's side (what cx.members says, the refusals
// and the question's words) is tests/keo-cxmembers-wire-test.js and tests/keo-cxowner-wire-test.js; the same column's co-owner menu is tests/keo-room-owner-ui-test.js.
//
// What it shows: the package holds the code; plaza (made in Node, olive its owner) with the cluster studio (emma its only owner, the page an ADMIN, two members of whom one has left plaza) is
// opened with RoomView.openLocal, as the lounge's Open chat does: while emma is still in plaza there is no notice and the person who left says "Left plaza" in amber under their name;
// when olive, plaza's owner, takes emma out of plaza (an owner of rooms cannot leave on her own: the host says to make another owner first) and the list is read again an amber notice stands at the top of the column ("The owner has left plaza", "Nobody who owns studio can act in it now. You are an admin,
// so you can make yourself an owner.", a green Take over), emma's row says "Owner · left plaza" with the mark in amber, everything lies inside the column and is drawn whole; a real press
// on Take over raises the shell's own question (the cluster, the host, what is made of the person), the button reads "Taking over…" in grey while it is open and presses do nothing, a No
// leaves the grey sentence under the notice and sends nothing; after emma comes back to plaza (made a member again) a press is refused by the shell in words with no question (light red), the notice goes
// at the re-read and emma's mark with it; after emma is taken out again a Yes sends ONE owner-add naming the page (the host's own table then holds it), the notice goes, both owners say
// "Co-owner", a green sentence says "You are now an owner of studio.", the people's glyphs appear; annex (two owners, emma and U) says "Every owner has left plaza" only when BOTH have been taken out; a
// member of a cluster is told nothing (no notice, no marks); the owner of a cluster (ring, in the page's own ownland) sees the mark and no notice; stand-ins for the shell's answers (the
// page's calls to cxMembers and cxTakeover replaced): a long parent and cluster name, the names cut where they would run past the box, a notice with no parent named, a held answer kept
// through a redraw, a late answer after the window was closed, a long refusal wrapping; no request of the world frame to a host; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-room-takeover-ui-test.js <repo root> <package folder, built as it is with the working-tree kernel files> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after a "No", and the shell's five seconds of memory several times.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a headed run, real host names (the host here is 127.0.0.1:<port>), the hosted window (its code is
// untouched and guarded by `_local`), a private cluster's key being made again afterwards, a window narrower than the one this opens, a person's eyes beyond my reading of the screenshots.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-room-takeover-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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

// A screenshot decoded here (8-bit PNG, RGB or RGBA, as the browser writes it), so that a check can look at the pixels a person sees: how many rows a word's ink fills.
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0, bd = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.slice(p + 8, p + 8 + len); p += 12 + len;
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; } else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
  }
  if (bd !== 8 || (ct !== 2 && ct !== 6)) throw new Error('png: not 8-bit RGB or RGBA (' + bd + '/' + ct + ')');
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i], a = i >= bpp ? out[dst + i - bpp] : 0, b = y ? out[dst - stride + i] : 0, c = (i >= bpp && y) ? out[dst - stride + i - bpp] : 0;
      let v;
      if (f === 0) v = x; else if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[dst + i] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
// the first and last row (counted from the top of the clip) that hold pixels near the colour `rgb` (the sum of the three channel differences at most `tol`), and how many rows between
async function inkSpan(page, r, rgb, tol) {
  const im = decodePng(await page.screenshot({ clip: { x: r.x, y: r.y, width: r.w, height: r.h } }));
  let first = -1, last = -1;
  for (let y = 0; y < im.h; y++) {
    let n = 0;
    for (let x = 0; x < im.w; x++) { const i = (y * im.w + x) * im.bpp; if (Math.abs(im.data[i] - rgb[0]) + Math.abs(im.data[i + 1] - rgb[1]) + Math.abs(im.data[i + 2] - rgb[2]) <= tol) n++; }
    if (n > 0) { if (first < 0) first = y; last = y; }
  }
  return { first, last, rows: first < 0 ? 0 : last - first + 1, clipH: im.h };
}

// what the window's members column shows: the heading, each row (its words, the colour and the end of each word, tooltip, place), each glyph, the sentences under the notice and the list, and
// the Take over notice (its box, its words, its button), if it is drawn
const readCol = (frame) => frame.evaluate(() => {
  const c = lively.identity.RoomView._shown; if (!c || !c._membersBox) return null;
  const box = c._membersBox, node = box.renderContext().shapeNode, bb = node.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const hasTip = (m) => typeof m.toolTip === 'string' && m.toolTip.length;
  const attr = (m, a) => { const n = m.renderContext && m.renderContext().shapeNode; return n && n.getAttribute ? n.getAttribute(a) : null; };
  const rows = box.submorphs.filter((m) => hasTip(m) && !m._roomMemberMore);
  const glyphs = box.submorphs.filter((m) => m._roomMemberMore);
  const lineCount = (n) => { const rg = document.createRange(); rg.selectNodeContents(n); return new Set([].map.call(rg.getClientRects(), (q) => Math.round(q.top))).size; };
  const loose = box.submorphs.filter((m) => isText(m) && m !== c._membersHeading && !hasTip(m)).map((m) => { const n = m.renderContext().shapeNode; return { text: m.textString, color: m.getTextColor ? String(m.getTextColor()) : null, rect: R(n), fits: n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1, lines: lineCount(n) }; });
  const nb = box.submorphs.find((m) => attr(m, 'data-room-takeover-notice'));
  let notice = null;
  if (nb) {
    const nn = nb.renderContext().shapeNode, cs = getComputedStyle(nn);
    const labels = nb.submorphs.filter(isText).map((t) => { const tn = t.renderContext().shapeNode, sp = tn.querySelector('span'); return { text: t.textString, rect: R(tn), end: sp ? R(sp).r : null, bottom: sp ? R(sp).b : null, lines: lineCount(tn), color: sp ? getComputedStyle(sp).color : null, weight: sp ? getComputedStyle(sp).fontWeight : null, fits: tn.scrollWidth <= tn.clientWidth + 1 && tn.scrollHeight <= tn.clientHeight + 1 }; });
    const bm = nb.submorphs.find((m) => attr(m, 'data-room-takeover'));
    let btn = null;
    if (bm) {
      const bn = bm.renderContext().shapeNode, inner = bm.submorphs.filter(isText)[0], isp = inner ? inner.renderContext().shapeNode.querySelector('span') : null, bcs = getComputedStyle(bn);
      btn = { rect: R(bn), text: inner ? inner.textString : null, bg: bcs.backgroundColor, radius: bcs.borderTopLeftRadius, color: isp ? getComputedStyle(isp).color : null, textEnd: isp ? R(isp).r : null, textStart: isp ? R(isp).x : null,
        aria: bn.getAttribute('aria-label'), role: bn.getAttribute('role'), tip: bm.toolTip, cursor: bm.handStyle };
    }
    notice = { rect: R(nn), bg: cs.backgroundColor, border: cs.borderTopColor, borderW: cs.borderTopWidth, radius: cs.borderTopLeftRadius, labels, btn };
  }
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight },
    heading: c._membersHeading ? c._membersHeading.textString : null, headingRect: c._membersHeading ? R(c._membersHeading.renderContext().shapeNode) : null, loose, count: rows.length,
    sending: c._localOwner ? c._localOwner.sending : null, takeSending: c._localTakeSt ? c._localTakeSt.sending : null, win: c._win ? R(c._win.renderContext().shapeNode) : null,
    rows: rows.map((row) => {
      const texts = row.submorphs.filter(isText);
      return { tip: row.toolTip, rect: R(row.renderContext().shapeNode), labels: texts.map((t) => t.textString),
        ends: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? R(sp).r : null; }),
        starts: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? R(sp).x : null; }),
        tops: texts.map((t) => R(t.renderContext().shapeNode).y),
        rects: texts.map((t) => R(t.renderContext().shapeNode)),
        colors: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? getComputedStyle(sp).color : null; }) };
    }),
    glyphs: glyphs.map((g) => ({ did: g._roomMemberMore, rect: R(g.renderContext().shapeNode), ignored: g.eventsAreIgnored === true })),
    notice, text: node.innerText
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
  check('the package\'s room window holds the notice and the act, and its LocalIdentity the call to the shell', /_localTakeoverNotice/.test(K('RoomView.js')) && /_localTakeOver/.test(K('RoomView.js')) && /cxTakeover/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'rtk-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 1150 },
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
    H = await start({ dataDir: path.join(WORK, 'rtk-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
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
    const LONGC = 'quiet-reading-room-of-the-north';

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await sleep(500);
    // plaza: made in Node, olive its owner, emma an admin; a person with no name (U), V and the page are in it
    await send('plaza', O, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    await send('plaza', O, 'member-add', { did: E.did, role: 'admin' });      // a room is made by an owner or an admin of its constellation
    for (const P of [U, V]) await send('plaza', P, 'member-join', {});
    let p1 = keoCall(frame, 'cx.join', { address: addr('plaza') }); await ask(true); let r = await p1;
    check('(setup) the page joins plaza as a member', r.ok, r);
    // studio: emma its only owner, the page an admin, U and V members; annex: emma and U owners, the page an admin, olive a member; tower: emma owner, the page an ordinary member
    await send('studio', E, 'genesis', { name: 'studio', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: {} });
    await send('studio', E, 'member-add', { did: DID, role: 'admin' });
    for (const P of [U, V]) await send('studio', P, 'member-join', {});
    await send('annex', E, 'genesis', { name: 'annex', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: {} });
    await send('annex', U, 'member-join', {});
    await send('annex', E, 'owner-add', { did: U.did });
    await send('annex', E, 'member-add', { did: DID, role: 'admin' });
    await send('annex', O, 'member-join', {});
    await send('tower', E, 'genesis', { name: 'tower', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: {} });
    await send('tower', U, 'member-join', {});
    p1 = keoCall(frame, 'cx.join', { address: addr('tower') }); await ask(true); r = await p1;
    check('(setup) the page joins the cluster tower as an ordinary member', r.ok, r);
    await send(LONGC, E, 'genesis', { name: LONGC, host: H.host, policy: { join: 'open' }, parent: 'plaza', room: {} });
    // V leaves plaza and stays in studio: the one person who has left, while the owner has not
    await send('plaza', V, 'member-remove', { did: V.did });
    check('(setup) the host holds studio with emma as its only owner and the page an admin, and annex with emma and U as owners', eq(owners('studio'), [E.did]) && eq(owners('annex'), [E.did, U.did].sort()) && (await summary('studio')).members === 4, [owners('studio'), owners('annex'), (await summary('studio')).members]);
    // ownland and ring: the page's own constellation and its own cluster (the page the owner of both); emma, olive and U are in both
    p1 = keoCall(frame, 'cx.create', { name: 'ownland', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes its own constellation ownland', r.ok, r);
    cxOf.ownland = (await summary('ownland')).cx;
    for (const P of [E, O, U]) await send('ownland', P, 'member-join', {});
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('ownland'), name: 'ring', join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes the cluster ring in it (its owner)', r.ok, r);
    cxOf.ring = (await summary('ring')).cx;
    for (const P of [E, O, U]) await send('ring', P, 'member-join', {});

    const fr = () => worldFrame(page);
    const openChatOf = async (name, n) => {
      await frame.evaluate((a) => new Promise((res) => { lively.require('lively.identity.RoomView').toRun(function () { lively.identity.RoomView.openLocal(a, { rooms: [] }); res(); }); }), addr(name));
      return until(async () => {
        const x = await worldFrame(page).evaluate((a) => { const c = lively.identity.RoomView._shown; return c && c._name === a && c._membersBox && c._participants && c._participants.length ? c._participants.length : 0; }, addr(name));
        return x ? x : null;
      }, 60000);
    };
    const reread = async () => { await fr().evaluate(() => lively.identity.RoomView._shown._localLoadMembers()); await sleep(1200); };
    const rowFor = (m, did) => m.rows.filter((x) => x.tip.indexOf(did) >= 0)[0];
    const INK_MIN = 13, AMBER = /238,\s*205,\s*140/, FAINT = /176,\s*180,\s*190/;
    const noticeText = (m) => m && m.notice ? m.notice.labels.map((l) => l.text).join(' | ').replace(/\n/g, ' ') : null;
    const btnRect = () => rectOf(fr(), () => document.querySelector('[data-room-takeover]'), null);
    const statusSaid = (re) => until(() => fr().evaluate((s) => { const m = new RegExp(s).exec(document.body.innerText); return m ? m[0] : null; }, re.source), 3000);

    // ---- studio, nobody who owns it has left plaza yet -----------------------------------------------------------------------------------------------------------------
    phase = 'E';
    let opened = await openChatOf('studio');
    frame = fr();
    let P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 ? m : null; }, 20000);
    if (!P) { note('column: ' + JSON.stringify(await readCol(fr())).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'rtk-fail-studio.png') }); }
    check('(setup) the room window opens for studio and its column lists four people: emma (owner), the page (admin), U and V', opened === 4 && !!P && eq(P.rows.map((x) => x.tip.indexOf(E.did) >= 0 ? 'E' : x.tip.indexOf(DID) >= 0 ? 'me' : x.tip.indexOf(U.did) >= 0 ? 'U' : x.tip.indexOf(V.did) >= 0 ? 'V' : '?'), ['E', 'me', 'U', 'V']), P && P.rows.map((x) => x.labels));
    check('no notice stands in the column while emma, the owner, is still in plaza', !!P && P.notice === null, P && P.notice);
    const vRow = P && rowFor(P, V.did);
    check('V, an ordinary member who has left plaza, has "Left plaza" under their name, alone (no role word), in the amber of the kernel\'s notices; nobody else is marked', !!vRow && eq(vRow.labels.slice(1), ['Left plaza']) && AMBER.test(vRow.colors[1] || '') && P.rows.filter((x) => x !== vRow).every((x) => x.labels.every((l) => !/left plaza/i.test(l))), P && P.rows.map((x) => [x.labels, x.colors]));
    check('emma\'s row says "Owner" and the page\'s own row "Admin", each in the column\'s muted colour with nothing after it, and the page has no glyph (an admin makes nobody a co-owner)', !!P && rowFor(P, E.did).labels[1] === 'Owner' && rowFor(P, E.did).labels.length === 2 && FAINT.test(rowFor(P, E.did).colors[1]) && rowFor(P, DID).labels[1] === 'Admin' && rowFor(P, DID).labels.length === 2 && P.glyphs.length === 0, P && P.rows.map((x) => x.labels));
    check('the mark fits: it ends inside its row, with room, and its line is the role line (level with where "Owner" stands)', !!vRow && vRow.ends[1] <= vRow.rect.r - 4 && Math.abs((vRow.tops[1] - vRow.rect.y) - (rowFor(P, E.did).tops[1] - rowFor(P, E.did).rect.y)) <= 1.5, vRow && [vRow.ends, vRow.rect, vRow.tops]);
    await page.screenshot({ path: path.join(WORK, 'rtk-1-before.png') });

    // ---- olive, plaza's owner, takes emma out of plaza (an owner of rooms cannot leave on her own: the host says to make another owner first): the notice ----------------------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    await send('plaza', O, 'member-remove', { did: E.did });
    await sleep(5400);       // the shell keeps what it read for five seconds
    await reread();
    P = await until(async () => { const m = await readCol(fr()); return m && m.notice ? m : null; }, 15000);
    if (!P) { note('column: ' + JSON.stringify(await readCol(fr())).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'rtk-fail-notice.png') }); }
    const N = P && P.notice;
    check('the notice stands in the column, with one owner it says "The owner has left plaza" and the sentence about studio and what the person is', !!N && N.labels.length === 2 && N.labels[0].text === 'The owner has left plaza' && N.labels[1].text.replace(/\n/g, ' ') === 'Nobody who owns studio can act in it now. You are an admin, so you can make yourself an owner.', N && N.labels.map((l) => l.text));
    check('it has the look of the kernel\'s amber notices: the fill (255, 247, 230), a 1 px line (238, 205, 140), 12 px corners, a bold dark title and a grey sentence', !!N && /255, 247, 230/.test(N.bg) && AMBER.test(N.border) && N.borderW === '1px' && N.radius === '12px' && /30, 30, 30/.test(N.labels[0].color) && Number(N.labels[0].weight) >= 600 && /90, 90, 98/.test(N.labels[1].color), N && [N.bg, N.border, N.borderW, N.radius, N.labels.map((l) => [l.color, l.weight])]);
    check('it is the first thing under the heading: its top is where the first row used to start (44 px from the column\'s top), 224 px wide, 8 px in from both sides, and the people follow below it', !!N && Math.abs(N.rect.y - P.box.y - 44) <= 2 && Math.abs(N.rect.w - 224) <= 1 && Math.abs(N.rect.x - P.box.x - 8) <= 1 && N.rect.r <= P.box.r - 7 && P.rows[0].rect.y >= N.rect.b + 4, N && [N.rect, P.box, P.rows[0].rect]);
    check('the words are drawn whole: the title on one line and the sentence on 3 or 4, nothing cut off, every word ends 8 px or more before the notice\'s right edge, the sentence lies under the title', !!N && N.labels[0].lines === 1 && N.labels[1].lines >= 3 && N.labels[1].lines <= 4 && N.labels.every((l) => l.fits && l.end <= N.rect.r - 8) && N.labels[1].rect.y >= N.labels[0].rect.y + 14, N && N.labels.map((l) => [l.lines, l.fits, l.end, l.rect]));
    const B = N && N.btn;
    check('the button is the kernel\'s green (47, 158, 91) with white words "Take over", a pill (13 px corners, 26 px tall), at the notice\'s bottom right, under the sentence, with the words centred in it', !!B && B.text === 'Take over' && /47, 158, 91/.test(B.bg) && /255, 255, 255/.test(B.color) && B.radius === '13px' && Math.abs(B.rect.h - 26) <= 1 && B.rect.r <= N.rect.r - 8 && B.rect.r >= N.rect.r - 20 && B.rect.b <= N.rect.b - 8 && B.rect.y >= N.labels[1].bottom + 2 && Math.abs((B.textStart - B.rect.x) - (B.rect.r - B.textEnd)) <= 3, B && [B, N.rect]);
    check('it is a button for a screen reader and says what it does in its tooltip', !!B && B.role === 'button' && B.aria === 'Take over studio' && B.tip === 'Make yourself an owner of this cluster: its owner has left plaza' && B.cursor === 'pointer', B && [B.role, B.aria, B.tip, B.cursor]);
    const eRow = P && rowFor(P, E.did), vRow2 = P && rowFor(P, V.did);
    check('emma\'s row says "Owner" and then "left plaza" in amber on the same line, the mark starting where the role word ends; V still says "Left plaza" alone; the page\'s row "Admin" with no mark', !!eRow && eRow.labels.length === 3 && eRow.labels[1] === 'Owner \u00b7 ' && eRow.labels[2] === 'left plaza' && FAINT.test(eRow.colors[1]) && AMBER.test(eRow.colors[2]) && Math.abs(eRow.tops[1] - eRow.tops[2]) <= 1 && Math.abs(eRow.starts[2] - eRow.ends[1]) <= 5 && eq(vRow2.labels.slice(1), ['Left plaza']) && eq(rowFor(P, DID).labels.slice(1), ['Admin']), P && P.rows.map((x) => [x.labels, x.colors, x.starts, x.ends]));
    check('no mark runs past its row, and the heading still counts four', !!P && P.rows.every((x) => x.ends.every((e) => e === null || e <= x.rect.r - 2)) && /4$/.test(P.heading || ''), P && P.rows.map((x) => x.ends));
    // the pixels a person sees: the amber of "left plaza" and "Left plaza" is drawn from the top of the ascender of the l to the bottom of the descender of the p, which no box may cut off
    const off0 = await (await fr().frameElement()).boundingBox();
    const inkOf = async (row, k) => { const lr = row.rects[k]; return inkSpan(page, { x: off0.x + lr.x, y: off0.y + lr.y - 2, w: Math.min(lr.w, 80), h: lr.h + 10 }, [238, 205, 140], 120); };
    const inkE = await inkOf(eRow, 2), inkV = await inkOf(vRow2, 1);
    note('the amber ink of emma\'s mark fills ' + inkE.rows + ' rows (rows ' + inkE.first + ' to ' + inkE.last + ' of ' + inkE.clipH + '), V\'s ' + inkV.rows + ' (' + inkV.first + ' to ' + inkV.last + ')');
    check('a mark is drawn whole: the amber ink of "left plaza" and of "Left plaza" fills at least 13 pixel rows, from the top of the l to the bottom of the p (a label box that is too short cuts the descender off)', inkE.rows >= INK_MIN && inkV.rows >= INK_MIN, [inkE, inkV]);
    check('no glyph is drawn (an admin makes nobody a co-owner) and no sentence stands under the notice', !!P && P.glyphs.length === 0 && P.loose.length === 0, P && [P.glyphs.length, P.loose]);
    await page.screenshot({ path: path.join(WORK, 'rtk-2-notice.png') });
    note('notice: ' + JSON.stringify(N && { rect: [Math.round(N.rect.w), Math.round(N.rect.h)], title: N.labels[0].lines, body: N.labels[1].lines, btn: B && [Math.round(B.rect.w), Math.round(B.rect.h)] }));

    // ---- a No ---------------------------------------------------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    const posts0 = hostPosts().length, log0 = (await log('studio')).length;
    await click(page, await btnRect(), 'Take over');
    await waitQuestion();
    const q1 = await questionText();
    check('a real press on the button raises the shell\'s own question: "Make yourself an owner of <address>?", the button "Take over", the other "Cancel", naming the cluster, plaza, and that the owner left, and no identity in it', !!q1 && /Make yourself an owner of \S+\/c\/studio\?/.test(q1.text) && (q1.yes || '').trim() === 'Take over' && /Cancel/.test(q1.no || '') && /The owner of studio has left plaza/.test(q1.text) && /an admin of studio, an owner of it/.test(q1.text) && !/did:keo/.test(q1.text), q1 && q1.text.slice(0, 700));
    P = await readCol(fr());
    check('while the question is open the button says "Taking over\u2026" on grey (150, 150, 156), the notice is still there with the same title and the heading did not move', !!P && !!P.notice && P.takeSending === true && P.notice.btn.text === 'Taking over\u2026' && /150, 150, 156/.test(P.notice.btn.bg) && P.notice.labels[0].text === 'The owner has left plaza' && Math.abs(P.notice.rect.y - N.rect.y) <= 1 && P.notice.btn.cursor !== 'pointer', P && P.notice && [P.notice.btn, P.takeSending]);
    check('the grey button lies where the green one did, right edge level, inside the notice', !!P && Math.abs(P.notice.btn.rect.r - B.rect.r) <= 1 && P.notice.btn.rect.b <= P.notice.rect.b - 8 && P.notice.btn.textEnd <= P.notice.btn.rect.r - 4, P && [P.notice.btn.rect, B.rect]);
    await page.screenshot({ path: path.join(WORK, 'rtk-3-question.png') });
    await ask(false);
    P = await until(async () => { const m = await readCol(fr()); return m && m.loose.length && m.takeSending === false ? m : null; }, 10000);
    check('a No leaves "Not done: it was not confirmed." in the soft grey under the notice (and above the people), the notice with its green button again, and nothing sent to the host', !!P && P.loose.length === 1 && P.loose[0].text === 'Not done: it was not confirmed.' && FAINT.test(P.loose[0].color || '') && !!P.notice && P.notice.btn.text === 'Take over' && /47, 158, 91/.test(P.notice.btn.bg) && P.loose[0].rect.y >= P.notice.rect.b && P.rows[0].rect.y >= P.loose[0].rect.b - 2 && hostPosts().length === posts0 && (await log('studio')).length === log0 && eq(owners('studio'), [E.did]), P && [P.loose, hostPosts().length - posts0, owners('studio')]);
    check('the sentence is drawn whole inside the column', !!P && P.loose[0].fits && P.loose[0].rect.r <= P.box.r, P && P.loose[0].rect);
    await page.screenshot({ path: path.join(WORK, 'rtk-4-no.png') });

    // ---- the owner came back: the shell refuses in words ------------------------------------------------------------------------------------------------------------------
    phase = 'H';
    await sleep(10500);      // the shell refuses a second question for ten seconds after a No
    await reread();          // a fresh reading through the shell, so that what the shell remembers (five seconds) is NEW when emma comes back: only a refusal that drops it lets the next reading see her
    await send('plaza', E, 'member-join', {});
    const posts1 = hostPosts().length, log1 = (await log('studio')).length;
    await click(page, await btnRect(), 'Take over (the window has not heard that emma is back)');
    P = await until(async () => { const m = await readCol(fr()); return m && m.loose.length && /still has an owner/.test(m.loose[0].text) ? m : null; }, 20000);
    check('a press made from the old reading is refused by the shell in its words ("... still has an owner in plaza. Ask them ..."), in light red (255, 170, 170), with no question and nothing sent', !!P && /still has an owner in plaza\. Ask them/.test(P.loose[0].text) && /studio/.test(P.loose[0].text) && /255,\s*170,\s*170/.test(P.loose[0].color || '') && !(await questionUp()) && hostPosts().length === posts1 + 0 && (await log('studio')).length === log1, P && [P.loose, hostPosts().length - posts1]);
    P = await until(async () => { const m = await readCol(fr()); return m && !m.notice && m.loose.length ? m : null; }, 15000);
    check('the list is read again after a refusal: the notice is gone, the red sentence stays where it was (under the heading) and says why, emma\'s mark is gone and V\'s stays', !!P && P.notice === null && P.loose.length === 1 && rowFor(P, E.did).labels.length === 2 && rowFor(P, E.did).labels[1] === 'Owner' && eq(rowFor(P, V.did).labels.slice(1), ['Left plaza']), P && [P.loose, P.rows.map((x) => x.labels)]);
    check('the red sentence is drawn whole, on two lines or more, inside the column', !!P && P.loose[0].fits && P.loose[0].lines >= 2 && P.loose[0].rect.r <= P.box.r && P.loose[0].rect.y >= P.headingRect.b - 2, P && P.loose[0]);
    await page.screenshot({ path: path.join(WORK, 'rtk-5-refused.png') });

    // ---- emma is taken out again; a Yes ----------------------------------------------------------------------------------------------------------------------------------------------
    phase = 'I';
    await send('plaza', O, 'member-remove', { did: E.did });
    await sleep(5400);
    await reread();
    P = await until(async () => { const m = await readCol(fr()); return m && m.notice ? m : null; }, 15000);
    check('with emma gone again the notice comes back, and the old red sentence does not stand under it (a notice that has come back clears what an earlier try said)', !!P && !!P.notice && P.loose.length === 0, P && [P.loose, !!P.notice]);
    const sendBefore = hostPosts().length, logBefore = await log('studio');
    await click(page, await btnRect(), 'Take over');
    await ask(true);
    P = await until(async () => { const m = await readCol(fr()); return m && !m.notice && rowFor(m, DID) && rowFor(m, DID).labels[1] === 'Co-owner' && m.takeSending === false ? m : null; }, 30000);
    check('after a Yes the host holds the page\'s person as an owner next to emma', eq(owners('studio'), [DID, E.did].sort()), owners('studio'));
    const logAfter = await log('studio');
    check('exactly one event was added: an owner-add naming the page\'s person, with nothing else in its body, in one POST', logAfter.length === logBefore.length + 1 && logAfter[logAfter.length - 1].type === 'owner-add' && logAfter[logAfter.length - 1].body.did === DID && eq(Object.keys(logAfter[logAfter.length - 1].body), ['did']) && hostPosts().length === sendBefore + 1, [logAfter.slice(logBefore.length), hostPosts().length - sendBefore]);
    check('the notice is gone and no sentence stands under the heading', !!P && P.notice === null && P.loose.length === 0, P && [P.notice, P.loose]);
    check('the page\'s own row says "Co-owner" (two owners now), emma\'s "Co-owner" and then "left plaza" in amber, V "Left plaza"', !!P && eq(rowFor(P, DID).labels.slice(1), ['Co-owner']) && eq(rowFor(P, E.did).labels.slice(1), ['Co-owner \u00b7 ', 'left plaza']) && eq(rowFor(P, V.did).labels.slice(1), ['Left plaza']), P && P.rows.map((x) => x.labels));
    check('the page is an owner now, so the people who are not owners have a "more" glyph: U and V', !!P && eq(P.glyphs.map((g) => g.did).sort(), [U.did, V.did].sort()) && P.glyphs.every((g) => !g.ignored), P && P.glyphs.map((g) => g.did));
    check('no mark or word runs under a glyph', !!P && P.glyphs.every((g) => rowFor(P, g.did).ends.every((e) => e === null || e <= g.rect.x - 1)), P && [P.glyphs.map((g) => g.rect.x), P.rows.map((x) => x.ends)]);
    const saidYes = await statusSaid(/You are now an owner of studio\./);
    check('a green sentence says "You are now an owner of studio." (it stays three seconds; polled from the moment the row changed)', saidYes === 'You are now an owner of studio.', saidYes);
    await page.screenshot({ path: path.join(WORK, 'rtk-6-yes.png') });
    const again = await keoCall(frame, 'cx.takeover', { address: addr('studio') });
    check('asking the shell again is refused in words before any question: the person is an owner now', !again.ok && /already an owner/.test(again.e) && !(await questionUp()), again);

    // ---- annex: two owners, one of them still in plaza ------------------------------------------------------------------------------------------------------------------
    phase = 'J';
    opened = await openChatOf('annex');
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 ? m : null; }, 30000);
    check('annex lists four people (emma and U its owners, the page as admin, olive); emma is marked "Co-owner \u00b7 left plaza", U (still in plaza) is not, and no notice stands in the column (an owner is still in plaza)', !!P && P.notice === null && eq(rowFor(P, E.did).labels.slice(1), ['Co-owner \u00b7 ', 'left plaza']) && eq(rowFor(P, U.did).labels.slice(1), ['Co-owner']) && eq(rowFor(P, DID).labels.slice(1), ['Admin']) && rowFor(P, O.did).labels.length === 1, P && P.rows.map((x) => x.labels));
    await send('plaza', O, 'member-remove', { did: U.did });
    await sleep(5400);
    await reread();
    P = await until(async () => { const m = await readCol(fr()); return m && m.notice ? m : null; }, 15000);
    const N2 = P && P.notice;
    check('when U has been taken out of plaza too, the notice comes, and with two owners it says "Every owner has left plaza"', !!N2 && N2.labels[0].text === 'Every owner has left plaza' && N2.labels[1].text.replace(/\n/g, ' ') === 'Nobody who owns annex can act in it now. You are an admin, so you can make yourself an owner.' && N2.btn.tip === 'Make yourself an owner of this cluster: every owner has left plaza', N2 && N2.labels.map((l) => l.text));
    check('both owners are marked "Co-owner \u00b7 left plaza" in amber, the page "Admin", and everything lies inside the column', !!P && [E.did, U.did].every((d) => eq(rowFor(P, d).labels.slice(1), ['Co-owner \u00b7 ', 'left plaza']) && AMBER.test(rowFor(P, d).colors[2])) && N2.labels.every((l) => l.fits && l.end <= N2.rect.r - 8) && N2.rect.r <= P.box.r - 7, P && P.rows.map((x) => x.labels));
    await page.screenshot({ path: path.join(WORK, 'rtk-7-annex.png') });

    // ---- a member is told nothing; an owner is told the marks and no notice -------------------------------------------------------------------------------------------
    phase = 'K';
    opened = await openChatOf('tower');
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 3 ? m : null; }, 30000);
    check('tower (the page an ordinary member, its owner emma out of plaza): no notice and no mark on anybody, and no glyph', !!P && P.notice === null && P.glyphs.length === 0 && P.rows.every((x) => x.labels.every((l) => !/left plaza/i.test(l))), P && P.rows.map((x) => x.labels));
    await send('ownland', E, 'member-remove', { did: E.did });
    await sleep(5400);
    opened = await openChatOf('ring');
    P = await until(async () => { const m = await readCol(fr()); return m && m.count === 4 ? m : null; }, 30000);
    check('ring (the page its OWNER, in its own ownland, which emma has left): emma is marked "Left ownland" (alone, she is only a member), nobody else is, no notice stands in the column', !!P && P.notice === null && eq(rowFor(P, E.did).labels.slice(1), ['Left ownland']) && AMBER.test(rowFor(P, E.did).colors[1]) && P.rows.filter((x) => x.tip.indexOf(E.did) < 0).every((x) => x.labels.every((l) => !/left ownland/i.test(l))), P && P.rows.map((x) => x.labels));
    check('the owner\'s glyphs are still drawn beside the marks, and no mark runs under one', !!P && P.glyphs.length === 3 && P.glyphs.every((g) => rowFor(P, g.did).ends.every((e) => e === null || e <= g.rect.x - 1)), P && [P.glyphs.length, P.rows.map((x) => x.ends)]);
    await page.screenshot({ path: path.join(WORK, 'rtk-8-ring.png') });

    // ---- stand-ins for the shell's answers ------------------------------------------------------------------------------------------------------------------------------------
    phase = 'L';
    const D = (c, i) => 'did:keo:abc:' + (c + String(i)).padEnd(43, c);
    const answer = (obj) => fr().evaluate((x) => { window.__answer = x; const LI = lively.identity.localIdentity; if (!window.__realCxMembers) window.__realCxMembers = LI.cxMembers; LI.cxMembers = function (a, cb) { cb(null, window.__answer); }; lively.identity.RoomView._shown._localLoadMembers(); }, obj);
    const unstub = () => fr().evaluate(() => { const LI = lively.identity.localIdentity; if (window.__realCxMembers) LI.cxMembers = window.__realCxMembers; if (window.__realCxTakeover) LI.cxTakeover = window.__realCxTakeover; });
    const mk = (parent, takeover, people) => ({ address: 'x', parent, takeover, total: people.length, people });
    const LONGP = 'a-constellation-with-a-very-long-name-that-goes-on-and-on';
    opened = await openChatOf(LONGC);
    await answer(mk(LONGP, true, [{ did: D('a', 1), role: 'owner', you: false, out: true }, { did: D('c', 2), role: 'admin', you: true }, { did: D('b', 3), role: 'member', you: false }]));
    P = await until(async () => { const m = await readCol(fr()); return m && m.notice && m.count === 3 ? m : null; }, 10000);
    const NL = P && P.notice;
    check('a long constellation name and a long cluster name are cut with an ellipsis where they would run past the notice: nothing past the notice\'s edge, the title on one line', !!NL && /\u2026/.test(NL.labels[0].text) && /^The owner has left a-\S*\u2026$/.test(NL.labels[0].text) && NL.labels[0].lines === 1 && NL.labels.every((l) => l.fits && l.end <= NL.rect.r - 8), NL && NL.labels.map((l) => [l.text, l.lines, l.end, NL.rect.r]));
    check('the sentence cuts the long cluster name with an ellipsis (it takes at most 60 % of the line) and ends as it always does: "can act in it now. You are an admin, so you can make yourself an owner."', !!NL && /^Nobody who owns quiet\S*\u2026 can act in it now\. You are an admin, so you can make yourself an owner\.$/.test(NL.labels[1].text.replace(/\n/g, ' ')) && NL.labels[1].lines >= 3, NL && NL.labels[1]);
    check('the button still lies at the bottom right inside the notice under the longer sentence', !!NL && NL.btn.rect.y >= NL.labels[1].bottom + 2 && NL.btn.rect.r <= NL.rect.r - 8 && NL.btn.rect.b <= NL.rect.b - 8, NL && [NL.btn.rect, NL.rect, NL.labels[1].bottom]);
    const lr = P && rowFor(P, D('a', 1));
    check('the owner\'s mark with the long parent is cut with an ellipsis before the end of the row ("Owner \u00b7 left a-constellation\u2026")', !!lr && lr.labels.length === 3 && lr.labels[2].startsWith('left a-') && /\u2026$/.test(lr.labels[2]) && lr.ends[2] <= lr.rect.r - 4 && AMBER.test(lr.colors[2]), lr && [lr.labels, lr.ends, lr.rect]);
    await page.screenshot({ path: path.join(WORK, 'rtk-9-long.png') });
    await answer(mk('plaza', true, [{ did: D('a', 1), role: 'owner', you: false, out: true }, { did: D('c', 2), role: 'admin', you: true }]));
    await sleep(800);
    P = await readCol(fr());
    check('the shell names plaza and says takeover: the notice is drawn (with one owner, singular)', !!P && !!P.notice, P && P.notice);
    await answer(mk('', true, [{ did: D('a', 1), role: 'owner', you: false, out: true }, { did: D('c', 2), role: 'admin', you: true }]));
    await sleep(800);
    P = await readCol(fr());
    check('takeover with an empty parent (a shell that did not say where the owners left) draws no notice and no mark: the notice has nothing to say', !!P && P.notice === null && rowFor(P, D('a', 1)).labels.length === 2, P && [P.notice, P.rows.map((x) => x.labels)]);
    await answer(mk('plaza', false, [{ did: D('a', 1), role: 'owner', you: false, out: true }, { did: D('c', 2), role: 'admin', you: true }, { did: D('b', 3), role: 'member', you: false, out: true }]));
    await sleep(800);
    P = await readCol(fr());
    check('takeover false (an owner is still in, or she is not in): marks are drawn, no notice', !!P && P.notice === null && eq(rowFor(P, D('a', 1)).labels.slice(1), ['Owner \u00b7 ', 'left plaza']) && eq(rowFor(P, D('b', 3)).labels.slice(1), ['Left plaza']), P && P.rows.map((x) => x.labels));
    await answer(mk('plaza', true, [{ did: D('a', 1), role: 'owner', you: false, out: true }, { did: D('c', 2), role: 'admin', you: true, out: true }]));
    await sleep(800);
    P = await readCol(fr());
    check('an admin who is marked out herself ("Admin \u00b7 left plaza") is still shown the notice when the shell says so (the shell decides; the window only draws it)', !!P && !!P.notice && eq(rowFor(P, D('c', 2)).labels.slice(1), ['Admin \u00b7 ', 'left plaza']), P && P.rows.map((x) => x.labels));

    // a refusal that wraps; a held answer kept through a redraw; a late answer after the window was closed
    const people2 = [{ did: D('a', 1), role: 'owner', you: false, out: true }, { did: D('c', 2), role: 'admin', you: true }, { did: D('b', 3), role: 'member', you: false }];
    await answer(mk('plaza', true, people2));
    await until(async () => { const m = await readCol(fr()); return m && m.notice ? m : null; }, 5000);
    const LONG_SAY = 'This cluster already has as many owners as it may (8). Ask one of them to leave, or to be taken off, before making anybody else an owner of it, because the host will not take more than eight.';
    await fr().evaluate((s) => { const LI = lively.identity.localIdentity; if (!window.__realCxTakeover) window.__realCxTakeover = LI.cxTakeover; window.__takeCalls = []; LI.cxTakeover = function (a, cb) { window.__takeCalls.push(a); cb(new Error(s)); }; }, LONG_SAY);
    await click(page, await btnRect(), 'Take over');
    P = await until(async () => { const m = await readCol(fr()); return m && m.loose.length ? m : null; }, 10000);
    const calls1 = await fr().evaluate(() => window.__takeCalls);
    check('a long refusal wraps inside the column on five lines or more under the notice, in light red, whole, and the call named the cluster', !!P && P.loose[0].text === LONG_SAY && P.loose[0].fits && P.loose[0].lines >= 5 && P.loose[0].rect.r <= P.box.r && !!P.notice && P.loose[0].rect.y >= P.notice.rect.b && /255,\s*170,\s*170/.test(P.loose[0].color || '') && calls1.length === 1 && calls1[0] === addr(LONGC), P && [P.loose, calls1]);
    check('after a refusal that is not a "No" the list is read again once (the stand-in answers the same, so the notice stays and the sentence with it)', !!P && !!P.notice && P.takeSending === false, P && [!!P.notice, P.takeSending]);
    await page.screenshot({ path: path.join(WORK, 'rtk-10-long-refusal.png') });
    await fr().evaluate(() => { lively.identity.localIdentity.cxTakeover = function (a, cb) { window.__takeCalls.push(a); window.__release = function (err, r) { cb(err, r); }; }; });
    await click(page, await btnRect(), 'Take over');
    P = await until(async () => { const m = await readCol(fr()); return m && m.takeSending === true ? m : null; }, 5000);
    check('while an answer is held the button says "Taking over\u2026" on grey, the sentence of the last try is gone, and the call was made once more', !!P && P.notice.btn.text === 'Taking over\u2026' && /150, 150, 156/.test(P.notice.btn.bg) && P.loose.length === 0 && (await fr().evaluate(() => window.__takeCalls.length)) === 2, P && [P.notice && P.notice.btn.text, P.loose]);
    await answer(mk('plaza', false, people2));
    await sleep(800);
    P = await readCol(fr());
    check('a redraw while the answer is held keeps the notice and the grey button, even when the new reading says it no longer applies (the question is still open)', !!P && !!P.notice && P.notice.btn.text === 'Taking over\u2026' && P.takeSending === true, P && [!!P.notice, P.takeSending]);
    await click(page, await btnRect(), 'the grey button');
    await sleep(500);
    check('a press on the grey button makes no second call', (await fr().evaluate(() => window.__takeCalls.length)) === 2 && !(await questionUp()), await fr().evaluate(() => window.__takeCalls.length));
    await fr().evaluate(() => { lively.identity.RoomView._shown._localTakeOver(); });
    check('a second act asked for while one is held (the code called directly, which no press can do) sends nothing more', (await fr().evaluate(() => window.__takeCalls.length)) === 2, await fr().evaluate(() => window.__takeCalls.length));
    // the answer: yes, with the reading that follows held, so what the row says in between is seen on its own
    await fr().evaluate(() => { window.__heldReads = []; window.__readAt = []; lively.identity.localIdentity.cxMembers = function (a, cb) { window.__readAt.push(Date.now()); window.__heldReads.push(function () { cb(null, window.__answer); }); }; });
    await fr().evaluate(() => { window.__releasedAt = Date.now(); window.__release(null, { address: 'x' }); });
    P = await until(async () => { const m = await readCol(fr()); return m && !m.notice && m.takeSending === false && rowFor(m, D('c', 2)) && rowFor(m, D('c', 2)).labels[1] === 'Co-owner' ? m : null; }, 10000);
    check('the answer ends the busy state at once, the notice is gone and the page\'s row says "Co-owner" (two owners), before the new reading arrives', !!P && P.loose.length === 0 && P.count === 3, P && [P.rows.map((x) => x.labels), P.loose]);
    const saidX = await statusSaid(/You are now an owner of quiet-reading-room-of-the-north\./);
    check('the green sentence names the cluster by its whole name, on one line', saidX === 'You are now an owner of ' + LONGC + '.' && (await fr().evaluate((t) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let tn = null; while (w.nextNode()) { if (w.currentNode.nodeValue.indexOf(t) >= 0) { tn = w.currentNode; break; } } if (!tn) return false; const rg = document.createRange(); rg.selectNodeContents(tn); return [].map.call(rg.getClientRects(), (c) => Math.round(c.top)).filter((v, i, a) => a.indexOf(v) === i).length === 1; }, 'You are now an owner of ' + LONGC + '.')), saidX);
    const asked = await until(() => fr().evaluate(() => window.__heldReads.length || null), 5000);
    // the chat's own poll (every ten seconds) also reads the list when it sees a different head count, and this test's made-up list never matches the host's, so a read that comes
    // later than a moment after the answer may be the poll's: the answer's own read must come straight away
    const lag = await fr().evaluate(() => (window.__readAt[0] || 0) - window.__releasedAt);
    check('after the answer the list is read again, once, straight away (within a second and a half, so it is not the chat poll\'s read)', asked === 1 && lag >= 0 && lag < 1500, [asked, lag]);
    await fr().evaluate(() => window.__heldReads.forEach((f) => f()));
    await sleep(800);
    // a new act held; the window is closed meanwhile; the late answer changes nothing and throws nothing
    await answer(mk('plaza', true, people2));
    await until(async () => { const m = await readCol(fr()); return m && m.notice ? m : null; }, 5000);
    await fr().evaluate(() => { lively.identity.localIdentity.cxTakeover = function (a, cb) { window.__release = function (err, r) { cb(err, r); }; }; });
    await click(page, await btnRect(), 'Take over');
    await until(async () => { const m = await readCol(fr()); return m && m.takeSending === true ? m : null; }, 5000);
    const errs0 = errors.length;
    const headerR = await rectOf(fr(), () => lively.identity.RoomView._shown._headerBox.submorphs.find(function (m) { return (m.submorphs || []).some(function (s) { return s.textString === 'Drift'; }); }), null);
    await click(page, headerR, 'Drift');
    await until(async () => (await fr().evaluate(() => !lively.identity.RoomView._shown)) ? true : null, 10000);
    await fr().evaluate(() => { window.__release(null, { address: 'x' }); });
    await sleep(1000);
    check('an answer that comes after the window was closed (Drift) changes nothing, shows no green sentence and raises no error', errors.length === errs0 && !(await fr().evaluate(() => !!lively.identity.RoomView._shown)), errors.slice(errs0));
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
    try { const pg = ctx.pages()[0]; if (pg) await pg.screenshot({ path: path.join(WORK, 'rtk-fatal.png') }); } catch (e2) { /* nothing to shoot */ }
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + (failed ? 'FAILED: ' + failed + ' of ' + (passed + failed) : 'ALL PASSED: ' + passed) + ' (' + passed + ' passed)');
  process.exit(failed ? 1 : 0);
})();
