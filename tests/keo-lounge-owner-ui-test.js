// MAKING A CO-OWNER FROM THE LOUNGE'S MEMBERS PANEL (kernel ConstellationLounge local mode: `_memberMoreGlyph`, `_openMemberMenu`, `_makeCoOwner`, the row words of
// `_renderLocalMembersPanel`; LocalIdentity cxOwner over the shell's op cx.owner), by REAL clicks, a real mouse move and the Escape key, against a REAL keo-server host started on a
// loopback port by this test (the host's own code, from the sibling repository), a virtual authenticator and people made in Node. The shell's side (the refusals and the question's
// words) is tests/keo-cxowner-wire-test.js; the panel without this action is tests/keo-lounge-members-ui-test.js.
//
// What it shows: the package holds the code; a PRIVATE constellation the page made (ring: the page its only owner; emma, olive and a person with no name joined, the key given) is opened
// by a real click on the row's Open: the page's own row says "Owner" and every other row carries a small "more" glyph at its right, level with the name, the words cut 22 px sooner
// so no label runs under it, nothing on the page's own row; a real press on a glyph opens ONE small menu under it (the person's label as its header, one item "Make co-owner"; right
// edges level with the glyph's, inside the window) and does NOT copy that person's identity (the row under the glyph does that); a second press on the glyph, a press anywhere else,
// Escape, a scroll of the list and a press on another glyph each close it (or swap it); a No to the shell's question (its title says "a co-owner of ring", its button "Make co-owner")
// leaves a grey "Not done: it was not confirmed." under the list, sends nothing; while the question is open the row says "Making co-owner…" in italics, the glyph of that row is
// gone and the others are faded and take no press; a Yes sends ONE owner-add (the host's own table then holds the person), the row says "Co-owner" and so does the page's own row
// (with two or more owners every owner's row says so, for every viewer), the green status message says who is now a co-owner, the glyph is gone from that row and stays on the others,
// the list is read again, nothing was copied; a person who left meanwhile is refused by the shell in red with no question and no write; a viewer who is only an ADMIN of a constellation
// (guild, made in Node with two owners) sees "Co-owner" on both owners and no glyph at all; stand-ins for the shell's answer (the page's calls to cxMembers and cxOwner replaced):
// a viewer who is a member, an admin, an owner alone or one of eight owners; a long refusal wrapping under the list; a late answer; the panel redrawn (a resize) while the question is
// open; a list of 40 with the menu on the last row (placed inside the window, under or above its glyph) closing when the list scrolls; a crowd of 300; a narrow window; no request of the
// world frame to a host; no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-owner-ui-test.js <repo root> <package folder, built as it is with the working-tree kernel files> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
// NOT shown: a real authenticator (a virtual one shows no prompt-timing or focus problem), a headed run, real host names (the host here is 127.0.0.1:<port>), a person with a quantum-safe
// identity beyond what the virtual authenticator made, the real look beside the mock (read from screenshots by eye only), the font of the page (the glyph's ligature is checked by its width).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-owner-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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

// The lounge's controller is taken the one way the page itself hands it out (its layout runs on every resize); only what the world frame holds, not a change to what the code does.
const grab = (frame) => frame.evaluate(() => new Promise((res) => {
  const P = lively.identity.ConstellationLoungeController.prototype, o = P._layout;
  window.__lng = null;
  P._layout = function () { window.__lng = this; P._layout = o; return o.apply(this, arguments); };
  window.dispatchEvent(new Event('resize'));
  setTimeout(() => res(!!window.__lng), 400);
}));
// what the Members panel shows: the heading, each row (words, how far each runs, tooltip, place), each glyph (its place, words, font, colour), the notes under the list, and the one
// small menu if it is open (the menu is a morph of the world, so it is found by the mark the code puts on it)
const readPanel = (frame) => frame.evaluate(() => {
  const c = window.__lng; if (!c || !c._membersBox) return null;
  const box = c._membersBox, node = box.renderContext().shapeNode, bb = node.getBoundingClientRect();
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const isText = (m) => typeof m.textString === 'string';
  const rows = box.submorphs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length && !m._memberMore);
  const glyphs = box.submorphs.filter((m) => m._memberMore);
  const heading = box.submorphs.filter((m) => isText(m) && /^Members/.test(m.textString)).map((m) => m.textString)[0] || null;
  const loose = box.submorphs.filter((m) => isText(m) && m.textString !== heading && !(typeof m.toolTip === 'string' && m.toolTip.length)).map((m) => ({ text: m.textString, color: m.getTextColor ? String(m.getTextColor()) : null, rect: R(m.renderContext().shapeNode) }));
  const menuNode = document.querySelector('[data-member-menu]');
  return {
    box: { x: bb.x, y: bb.y, w: bb.width, h: bb.height, r: bb.right, b: bb.bottom, scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight },
    heading, loose, count: rows.length,
    rows: rows.map((row) => {
      const texts = row.submorphs.filter(isText);
      return { tip: row.toolTip, rect: R(row.renderContext().shapeNode), labels: texts.map((t) => t.textString),
        ends: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? R(sp).r : null; }),
        styles: texts.map((t) => { const sp = t.renderContext().shapeNode.querySelector('span'); return sp ? getComputedStyle(sp).fontStyle : null; }) };
    }),
    glyphs: glyphs.map((g) => {
      const gn = g.renderContext().shapeNode, sp = gn.querySelector('span'), cs = getComputedStyle(gn);
      return { did: g._memberMore, rect: R(gn), text: g.textString, tip: g.toolTip, ignored: g.eventsAreIgnored === true, bg: cs.backgroundColor, family: sp ? getComputedStyle(sp).fontFamily : cs.fontFamily,
        spanW: sp ? R(sp).w : null, mark: gn.getAttribute('data-member-more'), aria: gn.getAttribute('aria-label'), color: sp ? getComputedStyle(sp).color : null };
    }),
    menuCount: document.querySelectorAll('[data-member-menu]').length,
    menu: menuNode ? { rect: R(menuNode), did: menuNode.getAttribute('data-member-menu'), text: menuNode.innerText, items: [].map.call(menuNode.querySelectorAll('[data-member-make-owner]'), (n) => n.textContent.trim()),
      border: getComputedStyle(menuNode).borderColor, radius: getComputedStyle(menuNode).borderTopLeftRadius } : null,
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
  check('the package\'s lounge holds the glyph, the menu and the act, and its LocalIdentity the call to the shell', /_memberMoreGlyph/.test(K('ConstellationLounge.js')) && /_openMemberMenu/.test(K('ConstellationLounge.js')) && /_makeCoOwner/.test(K('ConstellationLounge.js')) && /cxOwner/.test(K('LocalIdentity.js')));
  check('the shell\'s question for cx.owner says co-owner (title, button and the sentence about what cannot be undone) and no longer "Make owner"', /a co-owner of /.test(fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8')) && /'Make co-owner'/.test(fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8')) && !/yes: 'Make owner'/.test(fs.readFileSync(path.join(EXT, 'shell.js'), 'utf8')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lmo-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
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
    H = await start({ dataDir: path.join(WORK, 'lmo-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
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
    // ring: private, made by the page (so it is the owner, with its first key); emma, olive and a person with no name join, and the page gives them the key
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    for (const P of [E, O, U]) await send('ring', P, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the three who joined', r.ok && r.r.reason === 'add', r);
    p1 = keoCall(frame, 'cx.post', { address: addr('ring'), card: card('Hello ring, the first card.', { title: 'First card' }) }); await ask(true); r = await p1;
    check('(setup) the page posts a first card so the lounge has something to open on', r.ok, r);
    // guild: public, made in Node: olive its owner, emma joined and made an owner by olive (two owners), the page an ADMIN, a person with no name
    await send('guild', O, 'genesis', { name: 'guild', host: H.host, policy: { join: 'open' } });
    await send('guild', E, 'member-join', {});
    await send('guild', O, 'owner-add', { did: E.did });
    await send('guild', O, 'member-add', { did: DID, role: 'admin' });
    await send('guild', V, 'member-join', {});
    await send('guild', O, 'post', { kind: 'card', card: card('Welcome to the guild.', { title: 'Welcome' }) });
    check('(setup) the host holds ring with four people (two owners in guild: olive and emma) and the page\'s only owner of ring', (await summary('ring')).members === 4 && eq(owners('ring'), [DID]) && eq(owners('guild'), [O.did, E.did].sort()), [(await summary('ring')).members, owners('ring'), owners('guild')]);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const rowOpen = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('(setup) the window lists ring with an Open button', !!rowOpen);
    await click(page, rowOpen, 'Open on the row of ring');
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the lounge\'s controller is taken from its own layout call', await grab(frame));
    // what the page is asked to copy (the row under a glyph copies a person's identity; a press on the glyph must not)
    const spyCopy = () => frame.evaluate(() => { const LI = lively.identity.localIdentity; if (!window.__copyWrapped) { const o = LI.copyText; window.__copyWrapped = true; LI.copyText = function (t, cb) { window.__copied.push(t); return o.call(this, t, cb); }; } window.__copied = []; });
    await spyCopy();
    let P = await until(async () => { const m = await readPanel(frame); return m && m.heading === 'Members \u2014 4' && m.count === 4 ? m : null; }, 40000);
    if (!P) { note('panel: ' + JSON.stringify(await readPanel(frame)).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lmo-fail-ring.png') }); }
    check('the Members panel of ring lists four people', !!P && P.heading === 'Members \u2014 4' && P.count === 4, P && [P.heading, P.count]);
    const didOfRow = (m, i) => { const t = m.rows[i].tip; const x = /did:keo:[^ ]+/.exec(t); return x ? x[0] : null; };
    check('the page is first, "Owner" under its name with "(you)" whole (it is the only owner, so not "Co-owner"); the three who joined follow, with no role under their names', !!P && P.rows[0].labels[1] === 'Owner' && /\(you\)$/.test(P.rows[0].labels[0]) && P.rows.slice(1).every((x) => x.labels.length === 1) && didOfRow(P, 0) === DID, P && P.rows.map((x) => x.labels));
    const idx = {}; if (P) for (let i = 0; i < P.count; i++) idx[didOfRow(P, i)] = i;
    const emmaLabel0 = P && P.rows[idx[E.did]] && P.rows[idx[E.did]].labels[0];
    check('every person the page may make a co-owner has a glyph, and the page\'s own row has none: three glyphs, one for each of the people who are not owners', !!P && P.glyphs.length === 3 && eq(P.glyphs.map((g) => g.did).sort(), [E.did, O.did, U.did].sort()) && !P.glyphs.some((g) => g.did === DID), P && P.glyphs.map((g) => g.did));
    const G = (m, did) => m.glyphs.filter((g) => g.did === did)[0];
    const rowOf = (m, did) => m.rows[idx[did]];
    check('a glyph is a 20 px round "more" button, the ligature of the icon font (its word "more_vert" does not show: the drawn word is no wider than the glyph), with the tooltip "More" and a pointing hand', !!P && P.glyphs.every((g) => g.text === 'more_vert' && Math.abs(g.rect.w - 20) < 1 && Math.abs(g.rect.h - 20) < 1 && /Material Symbols Rounded/.test(g.family) && g.spanW <= 24 && g.tip === 'More' && !g.ignored), P && P.glyphs);
    check('each glyph lies inside its own row, at the right, 10 px under the row\'s top (level with the name), with a scrollbar\'s room left of the panel\'s edge', !!P && P.glyphs.every((g) => { const row = rowOf(P, g.did); return g.rect.y >= row.rect.y + 9 && g.rect.b <= row.rect.b - 9 && g.rect.r <= row.rect.r - 1 && g.rect.r >= row.rect.r - 4 && g.rect.r <= P.box.r - 10; }), P && P.glyphs.map((g) => [g.rect, rowOf(P, g.did).rect]));
    check('no label runs under a glyph: the words of a row with a glyph end before it (22 px sooner than the page\'s own row\'s room), those of the page\'s own row run as far as before', !!P && P.glyphs.every((g) => rowOf(P, g.did).ends.every((e) => e !== null && e <= g.rect.x - 1)) && P.rows[0].ends.every((e) => e !== null && e <= P.rows[0].rect.r - 2), P && [P.glyphs.map((g) => g.rect.x), P.rows.map((x) => x.ends)]);
    check('a glyph is marked for a screen reader ("More for <name>") and holds no word of the identity but the mark', !!P && P.glyphs.every((g) => /^More for /.test(g.aria || '') && g.mark === g.did), P && P.glyphs.map((g) => [g.aria, g.mark]));
    check('no menu is open and no sentence stands under the list', !!P && P.menuCount === 0 && P.loose.length === 0, P && [P.menuCount, P.loose]);
    await page.screenshot({ path: path.join(WORK, 'lmo-1-ring.png') });
    note('ring panel: ' + JSON.stringify(P && { box: [Math.round(P.box.w), Math.round(P.box.h)], labels: P.rows.map((x) => x.labels), glyphs: P.glyphs.map((g) => [Math.round(g.rect.x - P.box.x), Math.round(g.rect.y - P.box.y)]) }));

    phase = 'E';
    // a real mouse move over a glyph tints it and moving off clears it (the browser's own paint)
    const glyphRect = (did) => rectOf(frame, (d) => window.__lng._membersBox.submorphs.filter((m) => m._memberMore === d)[0], did);
    const rowRectOf = (did) => rectOf(frame, (d) => window.__lng._membersBox.submorphs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length && !m._memberMore && m.toolTip.indexOf(d) >= 0)[0], did);
    const bgOf = async (did) => (await readPanel(frame)).glyphs.filter((g) => g.did === did)[0].bg;
    const gE = await glyphRect(E.did);
    const bg0 = await bgOf(E.did);
    await page.mouse.move(gE.x + gE.w / 2, gE.y + gE.h / 2, { steps: 4 }); await sleep(300);
    const bg1 = await bgOf(E.did);
    const rr0 = await rowRectOf(DID);
    await page.mouse.move(rr0.x + rr0.w / 2, rr0.y + rr0.h / 2, { steps: 4 }); await sleep(300);
    const bg2 = await bgOf(E.did);
    check('a real mouse move onto a glyph tints it (grey 238) and moving off clears it', /rgba?\(0, 0, 0, 0\)|transparent/.test(bg0) && /rgb\(238, 238, 238\)/.test(bg1) && /rgba?\(0, 0, 0, 0\)|transparent/.test(bg2), [bg0, bg1, bg2]);

    phase = 'F';
    // a real press on a glyph opens ONE small menu and copies nothing
    await click(page, await glyphRect(E.did), 'the glyph on emma\'s row');
    let M = await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 10000);
    check('a real press on emma\'s glyph opens one small menu, for emma, and the page was asked to copy nothing (the row under the glyph copies; the glyph takes the press)', !!M && M.menuCount === 1 && M.menu.did === E.did && eq(await frame.evaluate(() => window.__copied), []), M && [M.menuCount, M.menu, null]);
    check('the menu has the person\'s name as its header (cut to fit) and one item, "Make co-owner", and nothing else', !!M && M.menu.items.length === 1 && M.menu.items[0] === 'Make co-owner' && /^emma@\S*\s+Make co-owner$/.test(M.menu.text.trim()), M && M.menu.text);
    const gEo = M && G(M, E.did);
    check('the menu is the Sort menu\'s look (white, a 1 px pink line, 8 px corners), 176 px wide, directly under its glyph with right edges level, inside the window', !!M && /232, 73, 126/.test(M.menu.border) && /^8px/.test(M.menu.radius) && Math.abs(M.menu.rect.w - 176) <= 1 && Math.abs(M.menu.rect.r - gEo.rect.r) <= 1.5 && M.menu.rect.y >= gEo.rect.b && M.menu.rect.y <= gEo.rect.b + 8 && M.menu.rect.x >= 0 && M.menu.rect.b <= 900, M && [M.menu.rect, gEo.rect, M.menu.border]);
    check('the glyph of the open menu is tinted (grey 230, 230, 234) while it is open', !!M && /rgb\(230, 230, 234\)/.test(gEo.bg), gEo && gEo.bg);
    await page.screenshot({ path: path.join(WORK, 'lmo-2-menu.png') });
    // a second press on the same glyph closes it
    await click(page, await glyphRect(E.did), 'the same glyph again');
    M = await until(async () => { const m = await readPanel(frame); return m && !m.menu ? m : null; }, 5000);
    check('a second press on the same glyph closes the menu and the glyph is clear again', !!M && M.menuCount === 0 && !/rgb\(230, 230, 234\)/.test(G(M, E.did).bg), M && [M.menuCount, M.glyphs.map((g) => g.bg)]);
    // a press on another glyph swaps: only one menu at a time. An open menu lies over the glyphs of the rows under it (as any menu lies over what it opens on), so the second press is
    // made on a glyph ABOVE it: olive's menu first, then emma's glyph.
    await click(page, await glyphRect(O.did), 'olive');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu && m.menu.did === O.did ? m : null; }, 5000);
    const overU = M && G(M, U.did) && M.menu.rect.y < G(M, U.did).rect.b && M.menu.rect.b > G(M, U.did).rect.y && M.menu.rect.x < G(M, U.did).rect.r;
    check('an open menu lies over the glyph of the row under it (olive\'s menu covers the glyph of the person with no name)', !!M && !!overU, M && [M.menu.rect, G(M, U.did) && G(M, U.did).rect]);
    await click(page, await glyphRect(E.did), 'emma');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu && m.menu.did === E.did ? m : null; }, 5000);
    check('a press on another glyph closes the first menu and opens that person\'s: one menu, for emma, and olive\'s glyph is clear again', !!M && M.menuCount === 1 && /^emma@/.test(M.menu.text.trim()) && !/rgb\(230, 230, 234\)/.test(G(M, O.did).bg), M && [M.menuCount, M.menu && M.menu.text, G(M, O.did).bg]);
    // a press that began on the menu's header and ends on the item is not a press on the item
    const mHead = await rectOf(frame, () => document.querySelector('[data-member-menu]'), null);
    const mItem = await rectOf(frame, () => document.querySelector('[data-member-make-owner]'), null);
    await page.mouse.move(mHead.x + 40, mHead.y + 10); await page.mouse.down(); await page.mouse.move(mItem.x + mItem.w / 2, mItem.y + mItem.h / 2, { steps: 4 }); await page.mouse.up(); await sleep(1500);
    M = await readPanel(frame);
    check('a release on "Make co-owner" that followed a press on the menu\'s header (not on the item) asks nothing: no question is raised and the menu is still open', !!M && M.menuCount === 1 && !(await questionUp()), M && M.menuCount);
    // Escape
    await page.keyboard.press('Escape');
    M = await until(async () => { const m = await readPanel(frame); return m && !m.menu ? m : null; }, 5000);
    check('Escape closes the menu', !!M && M.menuCount === 0, M && M.menuCount);
    // a press anywhere else (on the panel's empty heading corner)
    await click(page, await glyphRect(U.did), 'the glyph of the person with no name');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu && m.menu.did === U.did ? m : null; }, 5000);
    check('a person with no name has a menu too, headed by the short identity ("@keo:…")', !!M && /^@keo:/.test(M.menu.text.trim()), M && M.menu && M.menu.text);
    const heading = await rectOf(frame, () => window.__lng._membersBox, null);
    await page.mouse.click(heading.x + 40, heading.y + 14);
    M = await until(async () => { const m = await readPanel(frame); return m && !m.menu ? m : null; }, 5000);
    check('a press anywhere else (on the panel\'s heading) closes the menu', !!M && M.menuCount === 0, M && M.menuCount);
    check('nothing was copied by any of those presses and no question was raised', eq(await frame.evaluate(() => window.__copied), []) && !(await questionUp()), await frame.evaluate(() => window.__copied));
    // a press on the ROW (not the glyph) still copies that person's identity, once
    await click(page, { x: (await rowRectOf(O.did)).x + 40, y: (await rowRectOf(O.did)).y + 20, w: 0, h: 0 }, 'olive\'s row, on its picture');
    const copied = await until(async () => { const x = await frame.evaluate(() => window.__copied); return x && x.length ? x : null; }, 10000);
    check('a press on the row itself still asks the page to copy that person\'s identity, once', !!copied && eq(copied, [O.did]), copied);
    await frame.evaluate(() => { window.__copied = []; });

    phase = 'G';
    // a No: the shell's question, then a grey sentence under the list and nothing sent
    const posts0 = hostPosts().length, log0 = (await log('ring')).length;
    await click(page, await glyphRect(E.did), 'emma\'s glyph');
    await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    await click(page, await rectOf(frame, () => document.querySelector('[data-member-make-owner]'), null), 'Make co-owner');
    await waitQuestion();
    const q1 = await questionText();
    check('the shell raises its own question: the title makes emma a co-owner of ring, the button says "Make co-owner", the other "Cancel", the sentence names the host and says "(it has 1 owner now)" and that a co-owner cannot be made an ordinary member again', !!q1 && /Make emma@\S+ a co-owner of \S+\/c\/ring\?/.test(q1.text) && (q1.yes || '').trim() === 'Make co-owner' && /Cancel/.test(q1.no || '') && /\(it has 1 owner now\)/.test(q1.text) && /A co-owner cannot be made an ordinary member again from here/.test(q1.text) && /If you did not just press Make co-owner, press Cancel/.test(q1.text) && !/an owner of ring|press Make owner/.test(q1.text), q1 && q1.text.slice(0, 700));
    await page.screenshot({ path: path.join(WORK, 'lmo-3-question.png') });
    // while it is open the panel shows the busy state
    P = await readPanel(frame);
    const emRow = P && P.rows[idx[E.did]];
    check('while the question is open emma\'s row says "Making co-owner\u2026" in italics under her name, her glyph is gone, olive\'s and the other glyph are faded (grey 200) and take no press, and no menu is open', !!P && emRow.labels[1] === 'Making co-owner\u2026' && emRow.styles[1] === 'italic' && !P.glyphs.some((g) => g.did === E.did) && P.glyphs.length === 2 && P.glyphs.every((g) => g.ignored && /200, 200, 205/.test(g.color || '')) && P.menuCount === 0, P && [emRow, P.glyphs.map((g) => [g.did === O.did, g.ignored, g.color])]);
    check('her name keeps the same room as before (the label is exactly the one it was, cut the same), so nothing jumps under the person\'s eyes while the question is open', !!P && !!emmaLabel0 && emRow.labels[0] === emmaLabel0, P && [emRow.labels[0], emmaLabel0]);
    await ask(false);
    P = await until(async () => { const m = await readPanel(frame); return m && m.loose.length ? m : null; }, 10000);
    check('a No leaves "Not done: it was not confirmed." in grey under the list, emma\'s row as it was (no role), all three glyphs back and active, and nothing sent to the host', !!P && P.loose.length === 1 && P.loose[0].text === 'Not done: it was not confirmed.' && /110,\s*110,\s*118/.test(P.loose[0].color || '') && P.rows[idx[E.did]].labels.length === 1 && P.glyphs.length === 3 && P.glyphs.every((g) => !g.ignored) && hostPosts().length === posts0 && (await log('ring')).length === log0 && eq(owners('ring'), [DID]), P && [P.loose, P.rows[idx[E.did]], hostPosts().length - posts0]);
    check('the sentence lies under the last row, inside the panel', !!P && P.loose[0].rect.y >= P.rows[3].rect.b - 1 && P.loose[0].rect.r <= P.box.r && P.loose[0].rect.b <= P.box.b + 1, P && [P.loose[0].rect, P.rows[3].rect, P.box]);
    await page.screenshot({ path: path.join(WORK, 'lmo-4-no.png') });
    check('nothing was copied during the question and the answer', eq(await frame.evaluate(() => window.__copied), []), await frame.evaluate(() => window.__copied));

    phase = 'H';
    // a Yes (after the shell's ten seconds): one owner-add, the host's table holds emma, both owners say "Co-owner", the glyph is gone from her row only
    await sleep(10500);
    const sendBefore = hostPosts().length, logBefore = await log('ring');
    await click(page, await glyphRect(E.did), 'emma\'s glyph');
    await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    await click(page, await rectOf(frame, () => document.querySelector('[data-member-make-owner]'), null), 'Make co-owner');
    await ask(true);
    P = await until(async () => { const m = await readPanel(frame); return m && m.rows[idx[E.did]] && m.rows[idx[E.did]].labels[1] === 'Co-owner' && !m.loose.length ? m : null; }, 30000);
    check('after a Yes the host holds emma as an owner next to the page\'s person', eq(owners('ring'), [DID, E.did].sort()), owners('ring'));
    const logAfter = await log('ring');
    check('exactly one event was added: an owner-add naming emma, with nothing else in its body', logAfter.length === logBefore.length + 1 && logAfter[logAfter.length - 1].type === 'owner-add' && logAfter[logAfter.length - 1].body.did === E.did && eq(Object.keys(logAfter[logAfter.length - 1].body), ['did']) && hostPosts().length === sendBefore + 1, logAfter.slice(logBefore.length));
    check('emma\'s row says "Co-owner" and so does the page\'s own row (two owners: every owner says so); olive and the person with no name say nothing', !!P && P.rows[idx[E.did]].labels[1] === 'Co-owner' && P.rows[0].labels[1] === 'Co-owner' && P.rows[idx[O.did]].labels.length === 1 && P.rows[idx[U.did]].labels.length === 1, P && P.rows.map((x) => x.labels));
    check('emma has no glyph any more; olive and the person with no name keep theirs, and the page\'s own row still has none', !!P && eq(P.glyphs.map((g) => g.did).sort(), [O.did, U.did].sort()) && P.glyphs.every((g) => !g.ignored), P && P.glyphs.map((g) => [g.did, g.ignored]));
    check('the row order did not change (the page first, then emma: an owner is listed before members), and no note stands under the list', !!P && didOfRow(P, 0) === DID && didOfRow(P, 1) === E.did && P.loose.length === 0 && P.heading === 'Members \u2014 4', P && [didOfRow(P, 0), didOfRow(P, 1), P.loose]);
    const said = await until(() => frame.evaluate(() => { const m = /(\S+@\S+) is now a co-owner\./.exec(document.body.innerText); return m ? m[0] : null; }), 3000);
    check('a green sentence names the person: "emma@host is now a co-owner." (it stays three seconds; polled from the moment the row changed)', !!said && /^emma@\S+ is now a co-owner\.$/.test(said), said);
    check('nothing was copied by the whole act', eq(await frame.evaluate(() => window.__copied), []), await frame.evaluate(() => window.__copied));
    await page.screenshot({ path: path.join(WORK, 'lmo-5-yes.png') });
    // the list was read again: a fresh feed read keeps the same people and roles
    await frame.evaluate(() => window.__lng._loadLocalMembers());
    P = await until(async () => { const m = await readPanel(frame); return m && m.count === 4 && m.rows.some((x) => x.labels[1] === 'Co-owner') ? m : null; }, 20000);
    check('read again from the shell the list still says Co-owner on both owners (what the screen showed was what the host holds)', !!P && P.rows[0].labels[1] === 'Co-owner' && P.rows[idx[E.did]].labels[1] === 'Co-owner', P && P.rows.map((x) => x.labels));

    phase = 'I';
    // a person who left meanwhile: the shell reads the log fresh (after its five seconds), refuses in words with no question and nothing sent, and the panel says it in red
    await sleep(6500);
    await send('ring', U, 'member-remove', { did: U.did });
    const posts1 = hostPosts().length;
    await click(page, await glyphRect(U.did), 'the glyph of the person who left');
    await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    await click(page, await rectOf(frame, () => document.querySelector('[data-member-make-owner]'), null), 'Make co-owner');
    P = await until(async () => { const m = await readPanel(frame); return m && m.loose.length && /not in/.test(m.loose[0].text) ? m : null; }, 20000);
    check('a refusal is said in the shell\'s words in red under the list ("That person is not in ..."), no question was raised, nothing was written to the host and the row is as it was', !!P && /^That person is not in \S+\/c\/ring\.$/.test(P.loose[0].text) && /176,\s*42,\s*55/.test(P.loose[0].color || '') && !(await questionUp()) && hostPosts().length === posts1 && P.rows[idx[U.did]].labels.length === 1, P && [P.loose, hostPosts().length - posts1]);
    check('the glyphs are back after the refusal (olive\'s and the other one)', !!P && P.glyphs.length === 2 && P.glyphs.every((g) => !g.ignored), P && P.glyphs.length);
    await page.screenshot({ path: path.join(WORK, 'lmo-6-refused.png') });

    phase = 'J';
    // guild: the page is an ADMIN there, and two owners: "Co-owner" on both for the person looking, and no glyph on any row
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    await until(() => winRect(frame, '[data-lcx=tab-join]'), 40000);
    await click(page, await winRect(frame, '[data-lcx=tab-join]'), 'Join tab');
    await until(() => winRect(frame, '[data-lcx=address]'), 15000);
    await click(page, await winRect(frame, '[data-lcx=address]'), 'address field');
    await page.keyboard.press('Control+A'); await page.keyboard.type(addr('guild'), { delay: 10 }); await page.keyboard.press('Enter');
    const openFound = await until(() => winRect(frame, '[data-lcx=open-found]'), 30000);
    check('(setup) looking guild up shows its found card with an Open button', !!openFound);
    await click(page, openFound, 'Open on the found card');
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the world is the lounge of guild, and its controller is taken', (await frame.evaluate(() => window.keo.init.startup.address)) === addr('guild') && await grab(frame));
    await spyCopy();
    P = await until(async () => { const m = await readPanel(frame); return m && m.heading === 'Members \u2014 4' && m.count === 4 ? m : null; }, 40000);
    if (!P) { note('guild panel: ' + JSON.stringify(await readPanel(frame)).slice(0, 1500)); await page.screenshot({ path: path.join(WORK, 'lmo-fail-guild.png') }); }
    check('guild lists four people: olive and emma first, both saying "Co-owner" (two owners), then the page as "Admin" with "(you)", then the person with no name', !!P && P.rows[0].labels[1] === 'Co-owner' && P.rows[1].labels[1] === 'Co-owner' && P.rows[2].labels[1] === 'Admin' && /\(you\)$/.test(P.rows[2].labels[0]) && P.rows[3].labels.length === 1, P && P.rows.map((x) => x.labels));
    check('an admin (not an owner) sees no glyph on any row and no menu', !!P && P.glyphs.length === 0 && P.menuCount === 0, P && P.glyphs.length);
    await page.screenshot({ path: path.join(WORK, 'lmo-7-guild.png') });

    phase = 'K';
    // stand-ins for the shell's answers: only the page's calls to cxMembers and cxOwner are replaced, and put back
    const stub = (fnSrc) => frame.evaluate((src) => { const LI = lively.identity.localIdentity; if (!window.__realCxMembers) window.__realCxMembers = LI.cxMembers; LI.cxMembers = (new Function('return (' + src + ')'))(); window.__lng._loadLocalMembers(); }, fnSrc.toString());
    const unstub = () => frame.evaluate(() => { if (window.__realCxMembers) lively.identity.localIdentity.cxMembers = window.__realCxMembers; if (window.__realCxOwner) lively.identity.localIdentity.cxOwner = window.__realCxOwner; });
    const D = (c, i) => 'did:keo:abc:' + (c + String(i)).padEnd(43, c);
    // who sees a glyph, and what the owners' rows say: an owner alone, a member, an admin, an owner with an admin and a member, and one of eight owners
    const setPeople = (people) => frame.evaluate((x) => { window.__people = x; }, people);
    const roleCases = [
      ['an owner alone in the constellation', [{ did: D('a', 1), role: 'owner', you: true }], 0, ['Owner']],
      ['an ordinary member among two owners', [{ did: D('a', 1), role: 'owner', you: false }, { did: D('a', 2), role: 'owner', you: false }, { did: D('b', 3), role: 'member', you: true }, { did: D('b', 4), role: 'member', you: false }], 0, ['Co-owner', 'Co-owner', undefined, undefined]],
      ['an admin among an owner and members', [{ did: D('a', 1), role: 'owner', you: false }, { did: D('c', 2), role: 'admin', you: true }, { did: D('b', 3), role: 'member', you: false }], 0, ['Owner', 'Admin', undefined]],
      ['an owner with an admin and a member, so a glyph on each of the two', [{ did: D('a', 1), role: 'owner', you: true }, { did: D('c', 2), role: 'admin', you: false }, { did: D('b', 3), role: 'member', you: false }], 2, ['Owner', 'Admin', undefined]],
      ['one of eight owners with a member: the glyph stays and the shell says why it cannot', Array.from({ length: 8 }, (_, i) => ({ did: D('a', i + 1), role: 'owner', you: i === 3 })).concat([{ did: D('b', 9), role: 'member', you: false }]), 1, ['Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', 'Co-owner', undefined]]
    ];
    for (const [label, people, glyphs, words] of roleCases) {
      await setPeople(people);
      await stub(function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); });
      P = await until(async () => { const m = await readPanel(frame); return m && m.count === people.length ? m : null; }, 10000);
      check('(' + label + ') the panel draws ' + glyphs + ' glyph(s) and the rows say ' + JSON.stringify(words.map((w) => w || '')), !!P && P.glyphs.length === glyphs && eq(P.rows.map((x) => x.labels[1]), words), P && [P.glyphs.length, P.rows.map((x) => x.labels)]);
    }
    // the shell's answer to the act is a stand-in too: a long refusal wraps under the list; a held answer keeps the busy state through a redraw and ends on the answer. The stand-in
    // for the list says what the host would say, so it follows the person made a co-owner.
    const people3 = [{ did: D('a', 1), role: 'owner', you: true }, { did: D('c', 2), role: 'admin', you: false }, { did: D('b', 3), role: 'member', you: false }];
    await setPeople(people3);
    await stub(function (a, cb) { cb(null, { address: a, people: window.__people, total: window.__people.length }); });
    await until(async () => { const m = await readPanel(frame); return m && m.count === 3 ? m : null; }, 10000);
    const LONG_SAY = 'This constellation already has as many owners as it may (8). Ask one of them to leave, or to be taken off, before making anybody else a co-owner of it, because the host will not take more than eight.';
    await frame.evaluate((s) => { const LI = lively.identity.localIdentity; if (!window.__realCxOwner) window.__realCxOwner = LI.cxOwner; window.__ownerCalls = []; LI.cxOwner = function (a, d, cb) { window.__ownerCalls.push([a, d]); cb(new Error(s)); }; }, LONG_SAY);
    const gB = (await readPanel(frame)).glyphs.filter((g) => g.did === D('b', 3))[0];
    await click(page, await glyphRect(gB.did), 'the glyph of the member');
    await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    await click(page, await rectOf(frame, () => document.querySelector('[data-member-make-owner]'), null), 'Make co-owner');
    P = await until(async () => { const m = await readPanel(frame); return m && m.loose.length && m.loose[0].text === LONG_SAY ? m : null; }, 10000);
    const calls1 = await frame.evaluate(() => window.__ownerCalls);
    check('a long refusal is drawn in red under the list, wrapped (taller than one line), inside the panel with no word cut', !!P && P.loose[0].rect.h > 30 && P.loose[0].rect.r <= P.box.r && P.loose[0].rect.b <= P.box.b + 1 && /176,\s*42,\s*55/.test(P.loose[0].color || ''), P && [P.loose, P.box]);
    check('the page\'s call to the shell was made once, with the address of the lounge and the identity of the person whose menu it was', calls1.length === 1 && calls1[0][0] === addr('guild') && calls1[0][1] === gB.did, calls1);
    await frame.evaluate(() => { lively.identity.localIdentity.cxOwner = function (a, d, cb) { window.__ownerCalls.push([a, d]); window.__release = function (err, r) { cb(err, r); }; }; });
    await click(page, await glyphRect(gB.did), 'the glyph again');
    await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    await click(page, await rectOf(frame, () => document.querySelector('[data-member-make-owner]'), null), 'Make co-owner');
    P = await until(async () => { const m = await readPanel(frame); return m && m.rows.some((x) => x.labels[1] === 'Making co-owner\u2026') ? m : null; }, 10000);
    check('while the answer is held the row says "Making co-owner\u2026", the earlier red sentence is gone, and the other glyph (the admin\'s) is faded and inert', !!P && P.loose.length === 0 && P.glyphs.length === 1 && P.glyphs[0].ignored && P.glyphs[0].did === D('c', 2), P && [P.loose, P.glyphs.map((g) => [g.did, g.ignored])]);
    await page.setViewportSize({ width: 1300, height: 900 }); await sleep(1500);
    P = await readPanel(frame);
    check('a redraw of the panel (the window made narrower) keeps the busy state: the row still says "Making co-owner\u2026" and the other glyph stays inert', !!P && P.rows.some((x) => x.labels[1] === 'Making co-owner\u2026') && P.glyphs.length === 1 && P.glyphs[0].ignored, P && [P.rows.map((x) => x.labels), P.glyphs.map((g) => g.ignored)]);
    await page.setViewportSize({ width: 1500, height: 900 }); await sleep(1500);
    const glyphNow = (await readPanel(frame)).glyphs[0];
    await page.mouse.click(glyphNow.rect.x + 10, glyphNow.rect.y + 10); await sleep(500);
    check('a press on the faded glyph while an answer is awaited opens no menu and makes no second call', (await readPanel(frame)).menuCount === 0 && (await frame.evaluate(() => window.__ownerCalls)).length === 2, await frame.evaluate(() => window.__ownerCalls.length));
    await frame.evaluate(() => { window.__lng._makeCoOwner(window.__lng._localMembers.people[0].did); }); await sleep(300);
    check('a second act asked for while one is awaited (the code called directly, which no press can do) sends nothing more', (await frame.evaluate(() => window.__ownerCalls)).length === 2, await frame.evaluate(() => window.__ownerCalls.length));
    // the host would now say the person is an owner, and that a fourth person (an owner) came meanwhile: the stand-in for the list says so, but its answer is HELD, so that what the
    // row says between the shell's answer and the new reading can be seen; then the shell's answer is given
    const ZOE = 'zoe-with-a-rather-long-name@host.example.org';
    const ZOE_SAID = ZOE + ' is now a co-owner.';
    const people4 = people3.map((x) => x.did === gB.did ? Object.assign({}, x, { role: 'owner' }) : x).concat([{ did: D('a', 4), role: 'owner', you: false }]);
    await setPeople(people4);
    await frame.evaluate(() => { window.__heldReads = []; lively.identity.localIdentity.cxMembers = function (a, cb) { window.__heldReads.push(function () { cb(null, { address: a, people: window.__people, total: window.__people.length }); }); }; });
    await frame.evaluate((n) => window.__release(null, { address: 'x', name: n }), ZOE);
    P = await until(async () => { const m = await readPanel(frame); return m && m.rows[2] && m.rows[2].labels[1] === 'Co-owner' && !m.rows.some((x) => x.labels[1] === 'Making co-owner\u2026') ? m : null; }, 10000);
    check('the held answer ends the busy state: the person\'s row says "Co-owner", the page\'s own row too (two owners now), and the glyph of the admin is active again', !!P && P.rows[0].labels[1] === 'Co-owner' && P.rows[2].labels[1] === 'Co-owner' && P.glyphs.length === 1 && !P.glyphs[0].ignored, P && [P.rows.map((x) => x.labels), P.glyphs.map((g) => g.ignored)]);
    const saidZoe = await until(() => frame.evaluate((t) => { const m = document.body.innerText.indexOf(t) >= 0; return m ? t : null; }, ZOE_SAID), 3000);
    check('the green sentence uses the name the shell answered (a 44-character name, "...is now a co-owner.") and sits on one line (the status box is made as wide as the sentence needs, the default 280 px would break it)', saidZoe === ZOE_SAID && (await frame.evaluate((t) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let tn = null; while (w.nextNode()) { if (w.currentNode.nodeValue.indexOf(t) >= 0) { tn = w.currentNode; break; } } if (!tn) return false; const r = document.createRange(); r.selectNodeContents(tn); const tops = [].map.call(r.getClientRects(), (c) => Math.round(c.top)).filter((v, i, a) => a.indexOf(v) === i); return tops.length === 1; }, ZOE_SAID)), saidZoe);
    // the list is read again after the answer (the held read is the one asked for), and what that reading says is what the panel then shows
    const readsAsked = await until(() => frame.evaluate(() => window.__heldReads.length || null), 5000);
    check('after the shell\'s answer the list is read again, once', readsAsked === 1, readsAsked);
    await frame.evaluate(() => window.__heldReads.forEach((f) => f()));
    P = await until(async () => { const m = await readPanel(frame); return m && m.count === 4 ? m : null; }, 10000);
    check('the reading brings the fourth person, an owner who came meanwhile: four rows, every owner saying "Co-owner", only the admin\'s glyph left', !!P && eq(P.rows.map((x) => x.labels[1]), ['Co-owner', 'Admin', 'Co-owner', 'Co-owner']) && P.glyphs.length === 1, P && [P.rows.map((x) => x.labels), P.glyphs.length]);
    await unstub();

    phase = 'L';
    // a list of 40 with the page as owner: a menu opens inside the window, a scroll of the list closes it, and a glyph near the bottom edge gets its menu ABOVE it
    await stub(function (a, cb) { cb(null, { address: a, people: Array.from({ length: 40 }, (_, i) => ({ did: 'did:keo:abc:' + ('m' + String(i + 1)).padEnd(43, 'm'), role: i === 0 ? 'owner' : 'member', you: i === 0, name: i % 2 ? 'person' + i + '@host.example' : undefined })), total: 40 }); });
    P = await until(async () => { const m = await readPanel(frame); return m && m.count === 40 ? m : null; }, 15000);
    check('forty people are drawn with a glyph on each row but the page\'s own (39), the panel scrolls', !!P && P.glyphs.length === 39 && P.box.scrollHeight > P.box.clientHeight + 100, P && [P.glyphs.length, P.box]);
    const firstDid = P && P.glyphs[0].did;
    await click(page, await glyphRect(firstDid), 'the first glyph');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    check('the menu of the first row opens inside the window', !!M && M.menu.rect.y >= 0 && M.menu.rect.b <= 900 && M.menu.rect.x >= 0 && M.menu.rect.r <= 1500, M && M.menu.rect);
    await frame.evaluate(() => { const n = window.__lng._membersBox.renderContext().shapeNode; n.scrollTop = 120; });
    M = await until(async () => { const m = await readPanel(frame); return m && !m.menu ? m : null; }, 5000);
    check('a scroll of the list closes the menu (it would point at the wrong row otherwise)', !!M && M.menuCount === 0 && M.box.scrollTop > 0, M && [M.menuCount, M.box.scrollTop]);
    // a glyph just above the bottom of the window (the pink presence panel covers the last 64 px, so it is put 66 px above the edge by scrolling the list): there is no room under it for
    // the menu (62 px and a 4 px gap), so the menu goes ABOVE it
    P = await readPanel(frame);
    const target = P.glyphs[20];
    await frame.evaluate(([did, wh]) => { const c = window.__lng, n = c._membersBox.renderContext().shapeNode, g = c._membersBox.submorphs.filter((m) => m._memberMore === did)[0].renderContext().shapeNode; n.scrollTop += g.getBoundingClientRect().bottom - (wh - 66); }, [target.did, 900]);
    await sleep(500);
    P = await readPanel(frame);
    const gt = G(P, target.did);
    check('(setup) the glyph was scrolled to 66 px above the bottom edge of the window, inside the panel', !!gt && Math.abs(gt.rect.b - 834) <= 1.5 && gt.rect.b <= P.box.b, gt && [gt.rect, P.box]);
    await click(page, await glyphRect(target.did), 'the glyph near the bottom edge');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    const gl = M && G(M, target.did);
    check('the menu of a glyph with no room under it lies ABOVE it, right edges level, inside the window', !!M && !!gl && M.menu.rect.b <= gl.rect.y + 1 && M.menu.rect.y >= 0 && M.menu.rect.b <= 900 && Math.abs(M.menu.rect.r - gl.rect.r) <= 1.5, M && gl && [M.menu.rect, gl.rect]);
    await page.screenshot({ path: path.join(WORK, 'lmo-8-flipped.png') });
    await page.keyboard.press('Escape');
    await frame.evaluate(() => { const n = window.__lng._membersBox.renderContext().shapeNode; n.scrollTop = 0; });

    phase = 'M';
    // a crowd of 300 with the page as an owner: 299 glyphs, the time to draw it is printed
    const crowd = await frame.evaluate(() => {
      const LI = lively.identity.localIdentity, abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
      const did = (i) => 'did:keo:abc:' + (abc[i % 64] + abc[(i * 7 + 3) % 64] + String(1000 + i)).padEnd(43, abc[(i * 5) % 64]);
      const people = Array.from({ length: 300 }, (_, i) => ({ did: did(i), role: i === 0 ? 'owner' : i < 4 ? 'admin' : 'member', you: i === 0, name: i % 3 === 0 ? 'person' + i + '@host.example' : undefined }));
      LI.cxMembers = function (a, cb) { cb(null, { address: a, people: people, total: 300 }); };
      const t0 = performance.now(); window.__lng._loadLocalMembers(); const ms = performance.now() - t0;
      return { ms: Math.round(ms), n: window.__lng._membersBox.submorphs.length };
    });
    note('300 people with 299 glyphs: _loadLocalMembers took ' + crowd.ms + ' ms, ' + crowd.n + ' morphs in the panel box');
    P = await until(async () => { const m = await readPanel(frame); return m && m.count === 300 ? m : null; }, 30000);
    check('a crowd of 300 is drawn whole with 299 glyphs, in under eight seconds (a loose guard; the time is printed above)', !!P && P.count === 300 && P.glyphs.length === 299 && crowd.ms < 8000, P && [P.count, P.glyphs.length, crowd]);
    await frame.evaluate(() => { const n = window.__lng._membersBox.renderContext().shapeNode; n.scrollTop = n.scrollHeight; });
    await sleep(400);
    P = await readPanel(frame);
    const lastRow = P.rows[299], lastGl = P.glyphs[P.glyphs.length - 1];
    check('after scrolling to the bottom the last row and its glyph lie inside the panel with the scrollbar\'s room left, the glyph level with its row', !!lastRow && lastGl.rect.b <= P.box.b + 1 && lastGl.rect.r <= P.box.r - 10 && lastGl.rect.y >= lastRow.rect.y + 9 && lastGl.rect.b <= lastRow.rect.b - 9 && lastRow.ends.every((e) => e <= lastGl.rect.x - 1), lastRow && [lastGl.rect, lastRow.rect, P.box]);
    await frame.evaluate(() => { const n = window.__lng._membersBox.renderContext().shapeNode; n.scrollTop = 0; });
    await unstub();

    phase = 'N';
    // a narrow window: the column shrinks (its floor is 160); every glyph stays inside its row and every label ends before it
    await stub(function (a, cb) { cb(null, { address: a, people: [{ did: 'did:keo:abc:' + 'a'.repeat(43), role: 'owner', you: true, name: 'tester@127.0.0.1:12345' }, { did: 'did:keo:abc:' + 'b'.repeat(43), role: 'admin', you: false, name: 'a-very-long-member-name@127.0.0.1:12345' }, { did: 'did:keo:abc:' + 'c'.repeat(43), role: 'member', you: false }], total: 3 }); });
    await until(async () => { const m = await readPanel(frame); return m && m.count === 3 ? m : null; }, 10000);
    // a menu open while the panel is drawn again (the window made narrower) is closed: the rows moved, so it would point at nothing
    await click(page, await glyphRect('did:keo:abc:' + 'b'.repeat(43)), 'a glyph before a redraw');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    check('(setup) a menu is open before the window is made narrower', !!M && M.menuCount === 1, M && M.menuCount);
    await page.setViewportSize({ width: 1300, height: 900 }); await sleep(1500);
    P = await readPanel(frame);
    check('a redraw of the panel closes an open menu (the rows moved under it)', !!P && P.menuCount === 0 && P.count === 3, P && [P.menuCount, P.count]);
    await page.setViewportSize({ width: 1500, height: 900 }); await sleep(1500);
    const widths = {};
    for (const W of [1500, 1100, 900, 700]) {
      await page.setViewportSize({ width: W, height: 900 });
      await sleep(1500);
      P = await readPanel(frame);
      widths[W] = Math.round(P.box.w);
      check('at a window ' + W + ' px wide (the column is ' + Math.round(P.box.w) + ' px) both glyphs lie inside their rows and the panel, and every label ends before the glyph of its row', !!P && P.count === 3 && P.glyphs.length === 2 && P.glyphs.every((g) => { const row = P.rows.filter((x) => x.tip.indexOf(g.did) >= 0)[0]; return g.rect.r <= row.rect.r && g.rect.x >= row.rect.x && g.rect.r <= P.box.r - 10 && row.ends.every((e) => e <= g.rect.x - 1); }), P && [P.box, P.glyphs.map((g) => g.rect), P.rows.map((x) => x.ends)]);
    }
    note('column widths by window width: ' + JSON.stringify(widths));
    await click(page, await glyphRect('did:keo:abc:' + 'b'.repeat(43)), 'the glyph of the admin in the narrow window');
    M = await until(async () => { const m = await readPanel(frame); return m && m.menu ? m : null; }, 5000);
    check('in the narrowest window the menu header (a long name) is cut with an ellipsis inside the 176 px menu and the menu lies inside the window', !!M && M.menu.rect.x >= 0 && M.menu.rect.r <= 700 && /\u2026/.test(M.menu.text) , M && [M.menu.rect, M.menu.text]);
    await page.screenshot({ path: path.join(WORK, 'lmo-9-narrow.png') });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1500, height: 900 });
    await unstub();

    phase = 'Z';
    check('no request left the package except to the test\'s own hosts', outside.every((x) => /^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)), outside.filter((x) => !/^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)).slice(0, 5));
    check('the world frame asked no host for anything in the whole run', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide.slice(0, 5).map((x) => x.slice(0, 90)), hostShaped.slice(0, 5).map((x) => x.slice(0, 90))]);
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
