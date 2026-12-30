// THE ROOM WINDOW (the kernel's RoomView in its LOCAL mode: a cluster's chat read and written on this device through the shell's cx.chat, cx.say, cx.react and cx.room), opened by
// the green "Open chat" button on a cluster's page in the lounge, by REAL clicks and keys, against a REAL keo-server started by this test (the host's own code, from the sibling
// repository) and a virtual authenticator. The shell's side is tests/keo-cxsay-wire-test.js (and the no-browser tests keo-cxwrite-test.js and keo-cxfeed-test.js).
// A line of chat is written ONLY in a private cluster (the shell refuses one that is not private, and the window offers no box there): the writing phases use the private clusters hush and den; every plain cluster here is read-only.
// Usage: [KEO_HEADLESS=1] node tests/keo-room-ui-test.js <repo root> <package folder, built with the kernel changes> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after a "No".
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-room-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const GREEN = 'rgb(46, 160, 90)', SAVE_GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)', LIGHT_GREEN = 'rgb(227, 246, 232)', WARN = 'rgb(138, 86, 10)';
const NOT_PRIVATE = 'This cluster is not private, so nothing can be written in it: anything written here could be read by anybody who can reach the host, even if joining is by invitation. Make a private cluster to talk with its members.';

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
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const GLYPHS = ['lock', 'videocam', 'headset', 'chat', 'auto_delete', 'push_pin', 'settings'];

async function rectOfSel(frame, sel) {
  const r = await frame.evaluate((s) => { const n = document.querySelector(s); if (!n) return null; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, sel);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
// what the panel shows: its cards (name, lines, glyphs, gear), the texts, the panel's rectangle
const readPanel = (frame) => frame.evaluate((GL) => {
  const panel = Array.from(document.querySelectorAll('.lounge-listing-panel')).find((p) => /Clusters|All clusters/.test(p.innerText));
  if (!panel) return null;
  const pr = panel.getBoundingClientRect();
  const lines = (n) => n.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  const cards = Array.from(panel.querySelectorAll('.lounge-cluster-card')).map((n) => {
    const ls = lines(n), g = n.querySelector('[data-cluster-gear]'), cb = n.getBoundingClientRect(), gb = g ? g.getBoundingClientRect() : null;
    return { name: n.getAttribute('data-cluster'), lines: ls, glyphs: ls.filter((x) => GL.indexOf(x) >= 0), words: ls.filter((x) => GL.indexOf(x) < 0), gear: g ? { x: gb.x, y: gb.y, w: gb.width, h: gb.height, right: gb.right, bottom: gb.bottom, inCard: gb.x >= cb.x && gb.right <= cb.right + 0.5 && gb.y >= cb.y && gb.bottom <= cb.bottom + 0.5 } : null };
  });
  return { panel: { x: pr.x, y: pr.y, w: pr.width, h: pr.height }, cards, text: panel.innerText };
}, GLYPHS);
// the window: every control by its key, with its state and place, the fields' text, the counters, the sentence the shell last said
const readSet = (frame) => frame.evaluate(() => {
  const root = document.querySelector('.cluster-settings-dialog');
  if (!root) return null;
  const win = root.closest('.Window'), rb = (win || root).getBoundingClientRect(), keys = {};
  root.querySelectorAll('[data-cset]').forEach((n) => { const b = n.getBoundingClientRect(); keys[n.getAttribute('data-cset')] = { checked: n.getAttribute('aria-checked'), selected: n.getAttribute('aria-selected'), disabled: n.getAttribute('aria-disabled') === 'true', text: n.innerText.trim(), x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bg: getComputedStyle(n).backgroundColor, ink: getComputedStyle(n.querySelector('span') || n).color, ring: getComputedStyle(n).boxShadow }; });
  const counters = Array.from(root.querySelectorAll('span')).filter((s) => /^\d+ \/ \d+$/.test(s.textContent.trim())).map((s) => ({ text: s.textContent.trim(), ink: getComputedStyle(s).color }));
  const nn = root.querySelector('[data-cset=title]'), outline = nn ? getComputedStyle(nn).outlineStyle : null;
  const ws = win ? getComputedStyle(win) : null, ti = win ? win.querySelector('.window-title') : null;
  // the dimmed body: the nearest ancestor of a control that has an opacity
  let dimmed = null; const probe = root.querySelector('[data-cset=title]') || root.querySelector('[data-cset=media-chat]');
  for (let e = probe; e && e !== root.parentElement; e = e.parentElement) { const o = getComputedStyle(e).opacity; if (o !== '1') { dimmed = { opacity: o, events: getComputedStyle(e).pointerEvents }; break; } }
  return { text: root.innerText, keys, counters, card: { x: rb.x, y: rb.y, w: rb.width, h: rb.height, right: rb.right, bottom: rb.bottom }, vw: innerWidth, vh: innerHeight, outline, title: ti ? ti.innerText.trim() : null, frameBg: ws ? ws.backgroundColor : null, frameRadius: ws ? ws.borderRadius : null, dimmed };
});
// a private constellation lists its clusters only to the people in them, and only when they ask: press the button and wait for the cards
const showPrivate = async (page, frame) => {
  const r = await frame.evaluate(() => { const d = Array.from(document.querySelectorAll('div')).find((x) => x.style.boxShadow && /inset/.test(x.style.boxShadow) && /private clusters/i.test(x.innerText) && x.innerText.length < 40); if (!d) return null; const b = d.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  if (!r) return false;
  const off = await (await frame.frameElement()).boundingBox();
  await page.mouse.click(off.x + r.x + r.w / 2, off.y + r.y + r.h / 2);
  return true;
};
const loungeReady = (fr, name) => fr.evaluate((n) => { let title = false; (function walk(m) { if (title) return; if (typeof m.textString === 'string' && m.textString.trim() === 'c/' + n) title = true; (m.submorphs || []).forEach(walk); })($world); return title && /Private\. Read on this device|public · \d+ members?/.test(document.body.innerText); }, name);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-hostclient.js', 'keo-cxview.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the room window\'s local mode, the lounge button that opens it and the wrappers of the shell\'s ops', /openLocal/.test(K('RoomView.js')) && /data-cluster-chat/.test(K('ConstellationLounge.js')) && /cxChat/.test(K('LocalIdentity.js')) && /cxSay/.test(K('LocalIdentity.js')));
  check('the package\'s RoomView.js offers no box in a cluster that is not private (only a private cluster is writable, and the reason is in words)', /_room\.sealed === true/.test(K('RoomView.js')) && /This cluster is not private, so nothing can be written in it/.test(K('RoomView.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'room-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 1150 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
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
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|Permissions policy|youtube/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 300)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const ask = async (yes) => {
      await waitQuestion();
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    const H = await start({ dataDir: path.join(WORK, 'room-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    const origin = 'http://' + H.host;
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
    const say = (name, P, text, extra) => send(name, P, 'post', { kind: 'card', card: card(text, extra) });
    const summary = async (name) => { const rr = await fetch(origin + '/c/' + name); return rr.ok ? rr.json() : null; };
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=500')).json());
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);

    // plaza: open and not private. studio: a cluster of it that anybody in plaza may join, with 156 lines (the oldest one holds a word nothing else does and lies beyond the first hundred, so finding it takes the shell's second page; one old filler line holds "menu" and not "café"), a reply, a card with a title,
    // a link and a line with an accent. gallery: by invitation, the page is not in it. fleeting: a cluster that keeps no chat.
    await send('plaza', O, 'genesis', { name: 'plaza', host: H.host, policy: { join: 'open' } });
    await send('plaza', E, 'member-join', {});
    await send('studio', O, 'genesis', { name: 'studio', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: { voice: true } });
    await send('studio', E, 'member-join', {});
    await say('studio', O, 'The zebra crossing is the oldest line here');
    for (let i = 1; i <= 150; i++) await say('studio', i % 2 ? O : E, 'filler line ' + (i < 10 ? '0' : '') + i + (i === 5 ? ' (menu board)' : ''));
    const idWelcome = await say('studio', O, 'Welcome to the studio');
    const idMorning = await say('studio', E, 'Morning!');
    const idCafe = await say('studio', O, 'Anyone seen the café menu?');
    const idReply = await say('studio', E, 'Yes, it is on the wall', { replyTo: { id: idCafe } });
    const idRota = await say('studio', O, 'Cleaning is on Friday', { title: 'Rota' });
    const idLink = await say('studio', E, 'see https://example.com/news for details');
    await send('gallery', O, 'genesis', { name: 'gallery', host: H.host, policy: { join: 'invite' }, parent: 'plaza', room: {} });
    await say('gallery', O, 'A line in the gallery');
    await send('fleeting', O, 'genesis', { name: 'fleeting', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: { ephemeral: true } });
    await send('attic', O, 'genesis', { name: 'attic', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: {} });
    await send('attic', E, 'member-join', {});
    await say('attic', O, 'The attic keeps its old lines');
    note('the host holds ' + (await summary('studio')).seq + ' entries in studio');

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await sleep(500);
    let p1 = keoCall(frame, 'cx.join', { address: addr('plaza') }); await ask(true); let r = await p1;
    check('(setup) the page joins plaza', r.ok, r);
    p1 = keoCall(frame, 'cx.join', { address: addr('studio') }); await ask(true); r = await p1;
    check('(setup) the page joins the cluster studio', r.ok, r);
    p1 = keoCall(frame, 'cx.join', { address: addr('attic') }); await ask(true); r = await p1;
    check('(setup) the page joins the cluster attic', r.ok, r);
    await send('attic', O, 'room-archive', { archived: true });
    note('attic archived by its owner: ' + JSON.stringify((await summary('attic')).archived));
    p1 = keoCall(frame, 'cx.create', { name: 'ownland', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes its own constellation ownland', r.ok, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('ownland'), name: 'den', join: 'invite', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private cluster den in it (its owner)', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('ownland'), name: 'plainden', join: 'invite' }); await ask(true); r = await p1;
    check('(setup) the page makes the cluster plainden in it, one that is not private (its owner)', r.ok && !r.r.sealed, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('ownland'), name: 'mist', join: 'invite', ephemeral: true }); await ask(true); r = await p1;
    check('(setup) the page makes the cluster mist in it, one that keeps no chat (its owner)', r.ok, r);
    p1 = keoCall(frame, 'cx.create', { name: 'vault', host: H.host, join: 'invite', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private constellation vault', r.ok && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('vault'), name: 'hush', join: 'invite', sealed: true, history: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private cluster hush in it (its owner)', r.ok && r.r.sealed === true && r.r.keyed === true, r);

    // ---------------------------------------------------------------- the lounge: the button that opens the window
    phase = 'E';
    const openLounge = async (name, wantCards) => {
      await keoCall(frame, 'world.go', { kind: 'lounge', address: addr(name) }).catch(() => {});
      const s = await until(async () => {
        const fr = worldFrame(page); if (!fr || !(await loungeReady(fr, name))) return null;
        const p = await readPanel(fr); if (!p || !/Clusters/.test(p.text) || /Looking for clusters/.test(p.text)) return null;
        if (wantCards && p.cards.length < wantCards) return null;
        frame = fr; return { p };
      }, 60000);
      if (!s) return null;
      await sleep(1500);
      s.p = await readPanel(frame);
      return s;
    };
    const cardRect = (fr, name) => rectOfSel(fr, '.lounge-cluster-card[data-cluster="' + name + '"]');
    const detailsOf = (fr) => fr.evaluate(() => { const d = document.querySelector('.lounge-cluster-detail'); if (!d) return null; const b = d.querySelector('[data-cluster-chat]'); return { text: d.innerText, chat: b ? b.innerText.trim() : null }; });
    let S = await openLounge('plaza', 3);
    check('the lounge of plaza lists studio, gallery and fleeting (attic is archived and not listed)', !!S && eq(S.p.cards.map((c) => c.name).sort(), ['fleeting', 'gallery', 'studio']), S && S.p.cards.map((c) => c.name));
    await click(page, await cardRect(frame, 'studio'), 'the studio card');
    let D = await until(async () => { const d = await detailsOf(frame); return d && /You are in this cluster/.test(d.text) ? d : null; }, 30000);
    check('the page of studio (the person is in it) offers an Open chat button and says only voice and video are missing', !!D && D.chat === 'Open chat' && /Video is not available on this screen yet\./.test(D.text) && !/chat are not available/.test(D.text), D);
    await page.screenshot({ path: path.join(WORK, 'room-1-details.png') });
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => (await readPanel(frame)) && (await cardRect(frame, 'gallery')), 15000);
    await click(page, await cardRect(frame, 'gallery'), 'the gallery card');
    D = await until(async () => { const d = await detailsOf(frame); return d && /invitation/.test(d.text) ? d : null; }, 30000);
    check('the page of gallery (invitation only, not private, the person is not in it) still offers Open chat, for reading', !!D && D.chat === 'Open chat', D);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => (await readPanel(frame)) && (await cardRect(frame, 'fleeting')), 15000);
    await click(page, await cardRect(frame, 'fleeting'), 'the fleeting card');
    D = await until(async () => { const d = await detailsOf(frame); return d && /chat not kept/.test(d.text) ? d : null; }, 30000);
    check('the page of fleeting (its chat is not kept) offers no Open chat and keeps the old sentence about chat', !!D && D.chat === null && /not available on this screen yet/.test(D.text) && /chat/.test((D.text.match(/[^.]*not available on this screen yet\./) || [''])[0]), D);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => (await readPanel(frame)) && (await cardRect(frame, 'studio')), 15000);
    await click(page, await cardRect(frame, 'studio'), 'the studio card');
    D = await until(async () => { const d = await detailsOf(frame); return d && d.chat ? d : null; }, 30000);
    const reqs0 = { out: outside.length, world: worldSide.length };
    await click(page, await rectOfSel(frame, '[data-cluster-chat]'), 'Open chat');

    // ---------------------------------------------------------------- the window
    phase = 'F';
    const roomInfo = (fr) => fr.evaluate(() => {
      const RV = lively.identity.RoomView, c = RV._shown;
      if (!c) return null;
      const R = (m) => { try { const b = m.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; } catch (e) { return null; } };
      const T = (m) => { try { return m.renderContext().shapeNode.innerText; } catch (e) { return null; } };
      const wins = Array.from(document.querySelectorAll('.Window.room-view-accent-chrome'));
      return {
        name: c._name, local: c._local === true, room: c._room, member: c._localMember, writable: c._localWritable(), title: c._win ? (c._win.titleBar && c._win.titleBar.label ? c._win.titleBar.label.textString : null) : null,
        winCount: wins.length, win: c._win ? R(c._win) : null, header: c._headerBox ? { r: R(c._headerBox), t: T(c._headerBox) } : null, rail: c._roomsPanelBox ? { r: R(c._roomsPanelBox), t: T(c._roomsPanelBox) } : null,
        chat: c._chatBox ? R(c._chatBox) : null, list: c._msgListBox ? { r: R(c._msgListBox), t: T(c._msgListBox) } : null, input: c._inputM ? { r: R(c._inputM), vis: c._inputM.isVisible ? c._inputM.isVisible() : null } : null,
        pill: c._pillM ? { r: R(c._pillM), t: T(c._pillM) } : null, placeholder: c._placeholderM ? { text: c._placeholderM.textString, vis: c._placeholderM.isVisible ? c._placeholderM.isVisible() : null } : null,
        members: !!c._membersBox, grid: !!c._gridBox, pickers: (c._pickerBtns || []).length, count: c._countM ? c._countM.textString : null,
        msgs: (c._messages || []).map((m) => ({ id: m.objId, text: m.text, handle: m.handle, mine: m.mine, reactions: m.reactions, replyTo: m.replyTo })),
        search: c._searchActive, results: c._searchResults ? c._searchResults.map((m) => m.text) : null, note: c._localNoteText, sending: c._sendingMessage, pollTimer: !!c._messagePollTimer, railTimer: !!c._railTimer,
        info: c._localInfo, readError: c._localReadError,
      };
    });
    let W = await until(async () => { const x = await roomInfo(worldFrame(page) || frame); return x && x.msgs.length && x.header ? x : null; }, 60000);
    check('Open chat opens the room window in local mode for studio, with a header, a rail and the chat', !!W && W.local && W.name === addr('studio') && W.winCount === 1 && !!W.rail && !!W.chat, W && [W.name, W.winCount]);
    frame = worldFrame(page);
    if (W) {
      note('title ' + JSON.stringify(W.title) + '; header ' + JSON.stringify(W.header.t) + '; count ' + JSON.stringify(W.count) + '; rail ' + JSON.stringify(W.rail.t));
      note('messages ' + W.msgs.length + '; first ' + JSON.stringify(W.msgs[0].text) + '; last ' + JSON.stringify(W.msgs[W.msgs.length - 1].text) + '; placeholder ' + JSON.stringify(W.placeholder));
    }
    await page.screenshot({ path: path.join(WORK, 'room-2-window.png') });

    // ---------------------------------------------------------------- what the window is: structure, words, rows
    phase = 'F';
    const morphRect = async (src) => {
      const fr = worldFrame(page); if (!fr) return null;
      const r = await fr.evaluate((s) => { try { const c = lively.identity.RoomView._shown; if (!c) return null; const m = (new Function('return (' + s + ')')())(c); if (!m) return null; const b = m.renderContext().shapeNode.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; } catch (e) { return null; } }, src);
      if (!r) return null;
      const o = await (await fr.frameElement()).boundingBox();
      return { x: o.x + r.x, y: o.y + r.y, w: r.w, h: r.h };
    };
    const live = async () => roomInfo(worldFrame(page));
    // the members column as drawn: the heading, each row (its rectangle, tooltip, hand, the texts of its labels, how many children are not labels [the picture; a status dot would be one more], and whether each label's text is no wider than its box [the height is not judged: a 13-point line is 23 px high in a 22 px box here and in the hosted column, and draws whole]), and any sentence under the rows
    const membersOf = (fr) => fr.evaluate(() => {
      const c = lively.identity.RoomView._shown;
      if (!c || !c._membersBox) return null;
      const R = (m) => { try { const b = m.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom }; } catch (e) { return null; } };
      const isText = (k) => typeof k.textString === 'string';
      const subs = c._membersBox.submorphs || [];
      const rows = subs.filter((m) => typeof m.toolTip === 'string' && m.toolTip.length).map((m) => {
        const kids = m.submorphs || [], labels = kids.filter(isText);
        return { r: R(m), tip: m.toolTip, hand: m.handStyle, labels: labels.map((k) => k.textString), others: kids.length - labels.length,
          fit: labels.map((k) => { try { const n = k.renderContext().shapeNode; return n.scrollWidth <= n.clientWidth + 1; } catch (e) { return null; } }) };
      });
      return { box: R(c._membersBox), heading: c._membersHeading ? c._membersHeading.textString : null, rows, note: subs.filter((m) => isText(m) && m !== c._membersHeading).map((m) => m.textString),
        count: c._countM ? c._countM.textString : null, people: c._localPeople, err: c._localMembersError, chat: c._chatBox ? R(c._chatBox) : null, win: c._win ? R(c._win) : null };
    });
    // a label as drawn is the whole text, or the start of it cut with an ellipsis (a name@host can be wider than the column), the tail (" (you)") kept whole
    const labelOf = (got, full, tail) => { tail = tail || ''; return got === full + tail || (typeof got === 'string' && got.length > 1 + tail.length && got.endsWith('\u2026' + tail) && got.length < full.length + tail.length && full.startsWith(got.slice(0, got.length - 1 - tail.length))); };
    // the short form of an identity as the window draws it (the same as the one beside a message): "keo:" and the first and last four characters of the hash part
    const shortOf = (did) => { const m = /^did:keo:[^:]+:([A-Za-z0-9_-]{43})$/.exec(did); return m ? 'keo:' + m[1].slice(0, 4) + '\u2026' + m[1].slice(-4) : did; };
    const winText = () => worldFrame(page).evaluate(() => { const w = document.querySelector('.Window.room-view-accent-chrome'); return w ? w.innerText : null; });
    const rowRect = (text) => morphRect('(c) => { var m = c._messages.find(function (x) { return x.text === ' + JSON.stringify(text) + '; }); return m && c._rowMorphByObjId && c._rowMorphByObjId[m.objId]; }');
    const hover = async (text) => { const r = await rowRect(text); if (!r) throw new Error('no row for ' + text); await page.mouse.move(r.x + r.w * 0.6, r.y + r.h / 2); await sleep(250); await page.mouse.move(r.x + r.w * 0.6 + 4, r.y + r.h / 2 + 2); await sleep(250); return r; };
    const hostEvents = (n) => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin + '/c/' + n + '/events') >= 0).length;
    const cardsOf = async (n) => (await logOf(n)).entries.map((e) => { const b = e.msg && e.msg.hello && e.msg.hello.body; return b && b.card ? { text: JSON.stringify(b.card.doc), card: b.card, seq: e.seq } : null; }).filter(Boolean);
    const cardText = (c) => { let t = ''; (function w(n) { if (!n) return; if (typeof n.text === 'string') t += n.text; (n.content || []).forEach(w); })(c.card.doc); return t; };

    if (W) {
      check('the window is the room window in local mode, titled with the cluster, as wide as the hosted one (between 1,240 and 1,300 px with its frame; it was 1,012 before the members column), whole on the screen', W.title === 'studio' && W.win.w >= 1240 && W.win.w <= 1300 && W.win.x >= 0 && W.win.right <= 1500 && W.win.bottom <= 1150, [W.title, W.win]);
      check('the header says the name, a headset glyph (voice), "3 people", the search glyph and Drift, and has no gear (the person does not own this cluster)', /^studio\nheadset\n3 people\nDrift\nsearch$/.test(W.header.t) && !/settings/.test(W.header.t), W.header.t);
      check('the rail lists the lounge\'s clusters, the open one last here and marked, each with its people', /CLUSTERS\nfleeting\nchat\n1 person\ngallery\nchat\n1 person\nstudio\nheadset\n3 people/.test(W.rail.t), W.rail.t);
      check('there is a members column, and still no video grid and no picker buttons (voice and video are not in this window yet)', W.members === true && !W.grid && W.pickers === 0, [W.members, W.grid, W.pickers]);
      const M1 = await membersOf(worldFrame(page));
      note('studio column: ' + JSON.stringify(M1 && { heading: M1.heading, rows: M1.rows.map((x) => x.labels), tips: M1.rows.map((x) => x.tip), others: M1.rows.map((x) => x.others), fit: M1.rows.map((x) => x.fit), note: M1.note }));
      check('the column says "MEMBERS \u2014 3" and lists the owner first (olive@host and, under it, Owner), then emma@host, then the person at the screen with "(you)" (a name wider than the column is cut with an ellipsis: the tooltip holds it whole)', !!M1 && M1.heading === 'MEMBERS \u2014 3' && M1.rows.length === 3 && M1.rows[0].labels.length === 2 && labelOf(M1.rows[0].labels[0], 'olive@' + H.host) && M1.rows[0].labels[1] === 'Owner' && M1.rows[1].labels.length === 1 && labelOf(M1.rows[1].labels[0], 'emma@' + H.host) && M1.rows[2].labels.length === 1 && labelOf(M1.rows[2].labels[0], 'tester@' + registrar.host, ' (you)') && M1.rows.filter((x) => /\(you\)/.test(x.labels.join(''))).length === 1, M1 && [M1.heading, M1.rows.map((x) => x.labels)]);
      check('the header\'s count and the column agree ("3 people"), and nothing says who is online: every row is a picture and its words and no status dot', !!M1 && M1.count === '3 people' && M1.rows.every((x) => x.others === 1), M1 && [M1.count, M1.rows.map((x) => x.others)]);
      check('the column sits right of the chat inside the window, its rows lie inside it one under the other without touching, and no label is wider than its box', !!M1 && !!M1.box && !!M1.chat && !!M1.win && M1.box.x >= M1.chat.right - 1 && M1.box.right <= M1.win.right + 1 && M1.rows.every((x, i) => x.r && x.r.x >= M1.box.x && x.r.right <= M1.box.right + 0.5 && x.r.bottom <= M1.box.bottom + 0.5 && (i === 0 || x.r.y >= M1.rows[i - 1].r.bottom - 0.5) && x.fit.every((f) => f === true)), M1 && [M1.box, M1.chat, M1.win, M1.rows.map((x) => [x.r, x.fit])]);
      check('a row shows the full identity as its tooltip (and says it can be pressed to copy), and the pointer says it can be pressed', !!M1 && M1.rows.every((x) => /^(\S+@\S+   )?did:keo:\S+   \(press to copy\)$/.test(x.tip) && x.hand === 'pointer') && M1.rows[0].tip.indexOf('olive@' + H.host + '   did:keo:') === 0 && M1.rows[0].tip.indexOf(O.did) >= 0 && M1.rows[1].tip.indexOf(E.did) >= 0, M1 && M1.rows.map((x) => x.tip));
      await page.screenshot({ path: path.join(WORK, 'room-2b-members.png') });
      check('the newest 50 messages are shown, oldest first (107 older ones are left to the search)', W.msgs.length === 50 && W.msgs[0].text === 'filler line 107' && W.msgs[49].text === 'see https://example.com/news for details' && !W.msgs.some((m) => /zebra/.test(m.text)), [W.msgs.length, W.msgs[0] && W.msgs[0].text]);
      const names = new Set(W.msgs.map((m) => m.handle));
      check('every message carries the author\'s checked name@host, and none is marked as the page\'s own', eq(Array.from(names).sort(), ['emma@' + H.host, 'olive@' + H.host]) && W.msgs.every((m) => m.mine === false), Array.from(names));
      const rota = W.msgs.find((m) => /Cleaning is on Friday/.test(m.text));
      check('a card with a title shows the title and its words, one under the other', !!rota && rota.text === 'Rota\nCleaning is on Friday', rota);
      const rep = W.msgs.find((m) => m.text === 'Yes, it is on the wall');
      check('a reply carries the message it answers', !!rep && !!rep.replyTo, rep);
      const wt = await winText();
      check('the reply\'s row shows who and what it answers above it', /olive@[^\n]*\s+Anyone seen the café menu\?\s*\n[^\n]*emma@/.test(wt) || (wt.match(/Anyone seen the café menu\?/g) || []).length === 2, wt && wt.slice(0, 600));
      const link = await worldFrame(page).evaluate(() => { const a = Array.from(document.querySelectorAll('.Window.room-view-accent-chrome a[href]')).find((x) => /example\.com/.test(x.href)); return a ? { href: a.href, target: a.target, rel: a.rel, text: a.textContent } : null; });
      check('a web address in a line is a link that opens a new tab and passes nothing on', !!link && link.target === '_blank' && /noopener/.test(link.rel) && /noreferrer/.test(link.rel) && /^https:\/\/example\.com\/news/.test(link.href), link);
      check('nothing is drawn in the note place or the info place while all is well', !(await worldFrame(page).evaluate(() => document.querySelector('[data-room-note]') || document.querySelector('[data-room-info]'))), null);
      check('studio is a plain cluster: the window offers no box, hides it and puts the reason in its place (the person is in it, so it is not the membership reason)', W.writable === false && !!W.input && W.input.vis === false && !!W.placeholder && W.placeholder.vis === true && W.placeholder.text === NOT_PRIVATE, [W.member, W.room, W.writable, W.input, W.placeholder]);
    }
    check('opening the window made no request but the shell\'s own (the world frame asked no host)', worldSide.length === reqs0.world && hostShaped.length === 0, [worldSide.slice(reqs0.world), hostShaped.slice(0, 3)]);
    {
      const hr = await hover('Welcome to the studio');
      check('hovering a row of studio (plain, the person is in it) brings no strip: no reply, star or goose, because nothing may be written there', !(await rectOfSel(worldFrame(page), '[data-room-tool]')), hr);
    }

    // ---------------------------------------------------------------- writing: a line of chat goes only into a private cluster (hush, which the page owns): the shell's question once per cluster, a No, a Yes
    phase = 'G';
    const openChatOf = async (name) => {
      await frame.evaluate((a) => new Promise((res) => { lively.require('lively.identity.RoomView').toRun(function () { lively.identity.RoomView.openLocal(a, { rooms: [] }); res(); }); }), addr(name));
      return until(async () => { const x = await live(); return x && x.name === addr(name) && x.header && x.chat ? x : null; }, 60000);
    };
    const typeIn = async (text) => { const r = await morphRect('(c) => c._inputM'); if (!r) throw new Error('no composer'); await page.mouse.click(r.x + 20, r.y + r.h / 2); await sleep(200); await page.keyboard.press('End'); if (text) await page.keyboard.type(text, { delay: 15 }); await sleep(150); };
    const noteText = () => worldFrame(page).evaluate(() => { const n = document.querySelector('[data-room-note]'); return n ? n.innerText.trim() : null; });
    const logEntries = async (n) => (await logOf(n)).entries;
    const bodyOf = (e) => e && e.msg && e.msg.hello && e.msg.hello.body;
    W = await openChatOf('hush');
    check('(setup) the window opens for hush, a private cluster the page owns: gear in the header, an empty chat saying so, a box to write in', !!W && /settings/.test(W.header.t) && W.room.sealed === true && W.writable === true && /No messages yet\./.test((await winText()) || ''), W && [W.header.t, W.room]);
    frame = worldFrame(page);
    const seq0 = (await logEntries('hush')).length, ev0 = hostEvents('hush');
    await typeIn('Hello from the page');
    const typed = await live();
    check('typing hides the placeholder and puts the words in the box', !!typed && typed.placeholder && typed.placeholder.vis === false, typed && typed.placeholder);
    await page.keyboard.press('Enter');
    const q1 = await ask(false);
    const gaddr = addr('hush');
    check('the first message in a cluster raises the shell\'s question, naming the cluster, saying the message is sealed with the members\' key and the host sees only that it was posted, how it begins and the limit', q1.title === 'Let this world send messages in ' + gaddr + '?' && !/NOT sealed/.test(q1.text) && /seals each message with the key only the members of hush hold/.test(q1.text) && /and not what it says/.test(q1.text) && /This first message begins: "Hello from the page"\./.test(q1.text) && /At most 30 messages a minute/.test(q1.text) && /until you sign out/.test(q1.text), q1);
    const t1 = Date.now();
    W = await until(async () => { const x = await live(); return x && x.note ? x : null; }, 20000);
    check('a "No" says so above the box in the shell\'s words', !!W && W.note === 'Not posted: it was not confirmed.' && (await noteText()) === 'Not posted: it was not confirmed.', W && W.note);
    const afterNo = await live();
    check('...and the words stay in the box, nothing was sent, and the cluster is as it was', !!afterNo && afterNo.sending === false && (await worldFrame(page).evaluate(() => lively.identity.RoomView._shown._inputM.textString)) === 'Hello from the page' && hostEvents('hush') === ev0 && (await logEntries('hush')).length === seq0, [afterNo && afterNo.sending, hostEvents('hush'), ev0]);
    await page.screenshot({ path: path.join(WORK, 'room-3-declined.png') });
    await typeIn('!');
    check('typing again takes the sentence away', (await noteText()) === null && (await live()).note === null, await noteText());
    await page.keyboard.press('Enter');
    W = await until(async () => { const x = await live(); return x && x.note ? x : null; }, 20000);
    check('asking again at once is refused in the shell\'s words about the "No" just given, with no question', !!W && /declined a moment ago/.test(W.note) && !(await questionUp()), W && W.note);
    note('the second ask said: ' + JSON.stringify(W && W.note));
    await sleep(Math.max(0, 10600 - (Date.now() - t1)));
    await typeIn('');
    await page.keyboard.press('Enter');
    const q2 = await ask(true);
    check('after the shell\'s ten seconds the question comes again, now with the edited words', q2.title === q1.title && /This first message begins: "Hello from the page!"\./.test(q2.text), q2.text.slice(0, 400));
    W = await until(async () => { const x = await live(); return x && x.msgs.some((m) => m.text === 'Hello from the page!') ? x : null; }, 30000);
    check('a "Yes" sends the message: it is in the window, marked as the person\'s own, the box is empty again', !!W && W.msgs[W.msgs.length - 1].text === 'Hello from the page!' && W.msgs[W.msgs.length - 1].mine === true && W.placeholder.vis === true && W.note === null, W && W.msgs[W.msgs.length - 1]);
    const hl = await logEntries('hush'), lastBody = bodyOf(hl[hl.length - 1]);
    check('the host holds ONE new entry, a sealed body and not a card, and not one word of the message', hl.length === seq0 + 1 && hostEvents('hush') === ev0 + 1 && !!lastBody && eq(Object.keys(lastBody).sort(), ['kind', 'sealed']) && lastBody.kind === 'sealed' && !JSON.stringify(hl).includes('Hello from the page'), [hl.length, seq0, lastBody && Object.keys(lastBody)]);
    await page.screenshot({ path: path.join(WORK, 'room-4-sent.png') });
    await typeIn('Second line');
    await page.keyboard.press('Enter');
    W = await until(async () => { const x = await live(); return x && x.msgs.some((m) => m.text === 'Second line') ? x : null; }, 30000);
    check('the next line in the same cluster goes with no question', !!W && !(await questionUp()) && hostEvents('hush') === ev0 + 2, [hostEvents('hush'), ev0]);
    check('an empty box sends nothing (Enter on an empty box)', await (async () => { const n = hostEvents('hush'); await page.keyboard.press('Enter'); await sleep(1200); return hostEvents('hush') === n && !(await questionUp()); })());

    // ---------------------------------------------------------------- a reply from the toolbar
    phase = 'H';
    await hover('Hello from the page!');
    const tbReply = await rectOfSel(worldFrame(page), '[data-room-tool="reply"]');
    check('hovering a row brings the strip with the reply button', !!tbReply, tbReply);
    await click(page, tbReply, 'Reply');
    W = await until(async () => { const x = await live(); return x && (await worldFrame(page).evaluate(() => !!lively.identity.RoomView._shown._replyingTo)) ? x : null; }, 10000);
    const strip = await winText();
    check('the Reply button puts a strip above the box naming who and what is answered', !!W && /Replying to [^\n]+/.test(strip) && /Hello from the page!/.test(strip), strip && strip.slice(-300));
    await page.screenshot({ path: path.join(WORK, 'room-5-replying.png') });
    const lastRowBox = await rowRect('Second line'), listBox = await morphRect('(c) => c._msgListBox');
    check('the strip shrinks the list but the newest line stays whole above it (the list keeps its bottom)', !!lastRowBox && !!listBox && lastRowBox.y + lastRowBox.h <= listBox.y + listBox.h + 2, [lastRowBox, listBox]);
    await typeIn('It is on the wall by the door');
    await page.keyboard.press('Enter');
    W = await until(async () => { const x = await live(); return x && x.msgs.some((m) => m.text === 'It is on the wall by the door') ? x : null; }, 30000);
    const mine = W && W.msgs.find((m) => m.text === 'It is on the wall by the door');
    check('the reply goes out with no question and shows the message it answers', !!mine && !!mine.replyTo && mine.mine === true && !(await questionUp()), mine);
    const firstId = W && W.msgs.find((m) => m.text === 'Hello from the page!').id;
    const hl2 = await logEntries('hush'), lb2 = bodyOf(hl2[hl2.length - 1]);
    check('the reply is one more sealed body on the host with none of its words, and the window shows it answering the first message', hl2.length === seq0 + 3 && !!lb2 && lb2.kind === 'sealed' && !JSON.stringify(hl2).includes('on the wall by the door') && !!mine && !!mine.replyTo && mine.replyTo.objId === firstId, [hl2.length, seq0, mine && mine.replyTo, firstId]);
    check('the strip is gone after sending', !(await worldFrame(page).evaluate(() => !!lively.identity.RoomView._shown._replyingTo)));

    // ---------------------------------------------------------------- stars and geese are only kept in a private cluster, which hush is (the window is still hush's)
    phase = 'I';
    await hover('Hello from the page!');
    check('in the private cluster the strip offers a star, a goose and a reply', !!(await rectOfSel(worldFrame(page), '[data-room-tool="star"]')) && !!(await rectOfSel(worldFrame(page), '[data-room-tool="goose"]')) && !!(await rectOfSel(worldFrame(page), '[data-room-tool="reply"]')), null);
    const evh = hostEvents('hush');
    await click(page, await rectOfSel(worldFrame(page), '[data-room-tool="star"]'), 'the star');
    const qs = await ask(true);
    note('the first star asked: ' + JSON.stringify(qs.title));
    check('the first star in the cluster raises the shell\'s own question about reactions (not the chat question)', !!qs && /star/i.test(qs.title + ' ' + qs.text) && qs.title !== q1.title, qs);
    W = await until(async () => { const x = await live(); const m = x && x.msgs.find((y) => y.text === 'Hello from the page!'); return m && m.reactions && m.reactions.star === 1 ? x : null; }, 40000);
    check('a "Yes" puts one star on the message, the person\'s own, as one more event on the host', !!W && hostEvents('hush') === evh + 1 && W.msgs.find((m) => m.text === 'Hello from the page!').reactions.mine.star === true, W && W.msgs.find((m) => m.text === 'Hello from the page!').reactions);
    const pill = await rectOfSel(worldFrame(page), '[data-room-reaction="star"]');
    check('the star shows as a pill under the message with its count', !!pill && /1/.test(await worldFrame(page).evaluate(() => document.querySelector('[data-room-reaction="star"]').innerText)), pill);
    await page.screenshot({ path: path.join(WORK, 'room-6-star.png') });
    await click(page, pill, 'the star pill');
    W = await until(async () => { const x = await live(); const m = x && x.msgs.find((y) => y.text === 'Hello from the page!'); return m && m.reactions && m.reactions.star === 0 ? x : null; }, 40000);
    check('pressing the pill again takes the star back, with no question', !!W && !(await questionUp()) && hostEvents('hush') === evh + 2 && !(await rectOfSel(worldFrame(page), '[data-room-reaction="star"]')), [hostEvents('hush'), evh]);
    await hover('Hello from the page!');
    await click(page, await rectOfSel(worldFrame(page), '[data-room-tool="goose"]'), 'the goose');
    W = await until(async () => { const x = await live(); const m = x && x.msgs.find((y) => y.text === 'Hello from the page!'); return m && m.reactions && m.reactions.goose === 1 ? x : null; }, 40000);
    check('a goose goes the same way (no new question) and shows as its own pill', !!W && !(await questionUp()) && !!(await rectOfSel(worldFrame(page), '[data-room-reaction="goose"]')), null);
    await click(page, await morphRect('(c) => c._headerBox.submorphs.find(function (m) { return (m.submorphs || []).some(function (s) { return s.textString === "Drift"; }); })'), 'Drift');
    await until(async () => !(await live()), 10000);
    frame = worldFrame(page);
    await click(page, await rectOfSel(frame, '[data-cluster-chat]'), 'Open chat again');
    W = await until(async () => { const x = await live(); return x && x.name === addr('studio') && x.msgs.length ? x : null; }, 60000);
    check('(setup) Open chat on the lounge\'s page brings studio back, with its rail', !!W && W.rail && /fleeting/.test(W.rail.t), W && W.name);

    // ---------------------------------------------------------------- search
    phase = 'J';
    const searchBtn = () => morphRect('(c) => c._headerBox.submorphs.find(function (m) { return m.textString === "search"; })');
    await click(page, await searchBtn(), 'the search glyph');
    W = await until(async () => { const x = await live(); return x && x.search ? x : null; }, 10000);
    check('the search glyph opens a search box at the top of the list', !!W && W.search === true, W && W.search);
    const sbox = await morphRect('(c) => c._msgListBox.submorphs[0].submorphs[0]');
    await page.mouse.click(sbox.x + 20, sbox.y + sbox.h / 2); await sleep(200);
    await page.keyboard.type('zebra', { delay: 20 }); await sleep(300); await page.keyboard.press('Enter');
    W = await until(async () => { const x = await live(); return x && x.results && x.results.length === 1 ? x : null; }, 30000);
    check('"zebra" finds the one old message that is not among the newest 50 (it lies on the shell\'s second page of a hundred, so the place is passed on)', !!W && eq(W.results, ['The zebra crossing is the oldest line here']), W && W.results);
    await page.screenshot({ path: path.join(WORK, 'room-7-search.png') });
    await page.keyboard.press('Control+A'); await page.keyboard.type('CAFE menu', { delay: 20 }); await sleep(300); await page.keyboard.press('Enter');
    W = await until(async () => { const x = await live(); return x && x.results && x.results.length === 1 && /caf/.test(x.results[0]) ? x : null; }, 30000);
    check('capitals and accents are ignored and every word must be there ("CAFE menu" finds the café line and only it: an older line that holds "menu" alone is not found)', !!W && eq(W.results, ['Anyone seen the café menu?']), W && W.results);
    await page.keyboard.press('Control+A'); await page.keyboard.type('qwertyuiop', { delay: 20 }); await sleep(300); await page.keyboard.press('Enter');
    W = await until(async () => { const x = await live(); return x && x.results && x.results.length === 0 && x.search ? x : null; }, 30000);
    const none = await winText();
    check('a word nothing holds shows no messages and says so', !!W && /No messages found\./.test(none || ''), none && none.slice(0, 300));
    await click(page, await searchBtn(), 'the search glyph again');
    W = await until(async () => { const x = await live(); return x && !x.search && x.results === null ? x : null; }, 10000);
    check('the glyph again closes the search and the live messages come back, newest at the bottom', !!W && W.msgs.length >= 50, W && W.msgs.length);

    // ---------------------------------------------------------------- the rail: another cluster, read-only for a person who is not in it
    phase = 'K';
    const railRow = (nm) => morphRect('(c) => c._roomsPanelBox._roomItemMorphs.find(function (r) { return r.submorphs[0] && r.submorphs[0].textString === ' + JSON.stringify(nm) + '; })');
    await click(page, await railRow('gallery'), 'the gallery row');
    W = await until(async () => { const x = await live(); return x && x.name === addr('gallery') && x.msgs.length ? x : null; }, 40000);
    check('a press on a rail row swaps the window to that cluster, and there is still just one window', !!W && W.winCount === 1 && W.title === 'gallery' && /^gallery\n/.test(W.header.t) && /1 person/.test(W.header.t), W && [W.winCount, W.title, W.header.t]);
    check('the gallery (plain, the person is not in it) shows its one line and is read-only: no box, the not-private reason in its place', !!W && eq(W.msgs.map((m) => m.text), ['A line in the gallery']) && W.writable === false && W.input && W.input.vis === false && W.placeholder.vis === true && W.placeholder.text === NOT_PRIVATE, W && [W.msgs.length, W.placeholder]);
    const gm = await rowRect('A line in the gallery');
    await page.mouse.move(gm.x + gm.w * 0.6, gm.y + gm.h / 2); await sleep(300); await page.mouse.move(gm.x + gm.w * 0.6 + 4, gm.y + gm.h / 2 + 2); await sleep(300);
    check('hovering a row there brings no strip (no star, goose or reply for a person who cannot write)', !(await rectOfSel(worldFrame(page), '[data-room-tool]')), null);
    const gi = await morphRect('(c) => c._placeholderM');
    await page.mouse.click(gi.x + 30, gi.y + gi.h / 2); await page.keyboard.type('hello?'); await page.keyboard.press('Enter'); await sleep(800);
    check('clicking and typing where the box would be asks nothing and sends nothing', !(await questionUp()) && hostEvents('gallery') === 0, hostEvents('gallery'));
    await page.screenshot({ path: path.join(WORK, 'room-8-readonly.png') });
    await click(page, await railRow('fleeting'), 'the fleeting row');
    W = await until(async () => { const x = await live(); return x && x.name === addr('fleeting') ? x : null; }, 40000);
    await sleep(2500);
    W = await live();
    note('fleeting: header ' + JSON.stringify(W && W.header.t) + '; placeholder ' + JSON.stringify(W && W.placeholder) + '; info ' + JSON.stringify(W && [W.info, W.readError]) + '; msgs ' + JSON.stringify(W && W.msgs.length) + '; window ' + JSON.stringify((await winText() || '').split('\n').slice(-6)));
    check('a cluster that keeps no chat opens read-only and says why in the box\'s place', !!W && W.writable === false && W.placeholder.text === 'This cluster does not keep its chat, so there is nothing to write in.', W && W.placeholder);
    check('...and does not also say "No messages yet." (it keeps none to wait for)', !/No messages yet\./.test((await winText()) || ''), (await winText() || '').split('\n').slice(-4));
    await page.screenshot({ path: path.join(WORK, 'room-9-fleeting.png') });
    W = await openChatOf('mist');
    W = await until(async () => { const x = await live(); return x && x.name === addr('mist') && x.member === true && x.room ? x : null; }, 30000);
    check('a cluster that keeps no chat is read-only for its own owner too: no box, the same reason in its place', !!W && W.member === true && W.room.ephemeral === true && W.writable === false && W.input && W.input.vis === false && W.placeholder.vis === true && W.placeholder.text === 'This cluster does not keep its chat, so there is nothing to write in.', W && [W.member, W.room, W.writable, W.input, W.placeholder]);

    // ---------------------------------------------------------------- an archived cluster, opened straight (the rail has nothing but it)
    phase = 'L';
    W = await openChatOf('attic');
    await sleep(1500);
    W = await live();
    check('an archived cluster shows its lines and says it is read-only; the person is a member but cannot write', !!W && eq(W.msgs.map((m) => m.text), ['The attic keeps its old lines']) && W.writable === false && W.placeholder.text === 'This cluster is archived. It is read-only.', W && [W.msgs.length, W.placeholder]);

    // ---------------------------------------------------------------- the owner's gear
    phase = 'M';
    W = await openChatOf('plainden');
    await sleep(1500);
    W = await live();
    check('in a plain cluster the person owns the header has the gear but there is no box: the not-private reason stands in its place', !!W && /settings/.test(W.header.t) && W.writable === false && !!W.input && W.input.vis === false && W.placeholder.vis === true && W.placeholder.text === NOT_PRIVATE, W && [W.header.t, W.writable, W.input, W.placeholder]);
    await page.screenshot({ path: path.join(WORK, 'room-12-plain-owner.png') });
    W = await openChatOf('den');
    await sleep(1500);
    W = await live();
    check('in a private cluster the person owns the header has the gear, and the empty chat says so', !!W && /settings/.test(W.header.t) && /No messages yet\./.test((await winText()) || '') && W.writable === true, W && W.header.t);
    const gear = () => morphRect('(c) => c._headerBox.submorphs.find(function (m) { return m.textString === "settings"; })');
    await click(page, await gear(), 'the gear');
    const dlg = await until(async () => worldFrame(page).evaluate(() => { const d = document.querySelector('.cluster-settings-dialog'); return d ? d.innerText : null; }), 20000);
    check('the gear opens the cluster\'s own settings window (the lounge\'s), and it asked nothing', !!dlg && /Looks/.test(dlg) && /Rules/.test(dlg) && !(await questionUp()), dlg && dlg.slice(0, 200));
    await click(page, await rectOfSel(worldFrame(page), '[data-cset=cancel]'), 'Cancel');
    await until(async () => !(await worldFrame(page).evaluate(() => !!document.querySelector('.cluster-settings-dialog'))), 10000);
    await typeIn('Opening day');
    await page.keyboard.press('Enter');
    const qd = await ask(true);
    check('the first line in den asks its own question (a grant is per cluster) and says the line is sealed, not public', qd.title === 'Let this world send messages in ' + addr('den') + '?' && !/NOT sealed/.test(qd.text) && /seals each message with the key only the members of den hold/.test(qd.text), qd.title);
    W = await until(async () => { const x = await live(); return x && x.msgs.some((m) => m.text === 'Opening day') ? x : null; }, 30000);
    check('the line is sent: it is in the window and the host holds a sealed body with none of its words', !!W && !JSON.stringify(await logOf('den')).includes('Opening day') && ((bodyOf((await logEntries('den')).pop()) || {}).kind === 'sealed'), null);

    // ---------------------------------------------------------------- Drift
    phase = 'N';
    await frame.evaluate(() => { window.__oldRV = lively.identity.RoomView._shown; });
    await click(page, await morphRect('(c) => c._headerBox.submorphs.find(function (m) { return (m.submorphs || []).some(function (s) { return s.textString === "Drift"; }); })'), 'Drift');
    const gone = await until(async () => { const x = await frame.evaluate(() => ({ shown: !!lively.identity.RoomView._shown, wins: document.querySelectorAll('.Window.room-view-accent-chrome').length, poll: !!(window.__oldRV && window.__oldRV._messagePollTimer), left: !!(window.__oldRV && window.__oldRV._roomLeft) })); return !x.shown && x.wins === 0 ? x : null; }, 10000);
    check('Drift closes the window, forgets the controller, stops the polling and leaves the lounge as it was', !!gone && gone.poll === false && gone.left === true && !!(await rectOfSel(frame, '[data-cluster-chat]')), gone);

    // ---------------------------------------------------------------- a new line from somebody else arrives by the poll
    phase = 'O';
    await click(page, await rectOfSel(frame, '[data-cluster-chat]'), 'Open chat');
    W = await until(async () => { const x = await live(); return x && x.name === addr('studio') && x.msgs.length ? x : null; }, 60000);
    check('(setup) studio again, through the lounge', !!W, W && W.name);
    const nBefore = W.msgs.length;
    await say('studio', O, 'A new line from olive');
    W = await until(async () => { const x = await live(); return x && x.msgs.some((m) => m.text === 'A new line from olive') ? x : null; }, 60000);
    check('a line somebody else posts shows up by itself (the window reads again every ten seconds)', !!W && W.msgs.length === nBefore + 1 && W.msgs[W.msgs.length - 1].handle === 'olive@' + H.host, W && W.msgs.length);
    await page.screenshot({ path: path.join(WORK, 'room-10-poll.png') });

    // ---------------------------------------------------------------- a private cluster the person is not in: the lounge offers no Open chat for it
    phase = 'P';
    await send('locked', O, 'genesis', { name: 'locked', host: H.host, policy: { join: 'open', sealed: true }, parent: 'plaza', room: {} });
    await click(page, await morphRect('(c) => c._headerBox.submorphs.find(function (m) { return (m.submorphs || []).some(function (s) { return s.textString === "Drift"; }); })'), 'Drift');
    await until(async () => !(await frame.evaluate(() => !!lively.identity.RoomView._shown)), 10000);
    await click(page, await rectOfSel(frame, '[data-cluster-back]'), 'All clusters');
    await until(async () => (await readPanel(frame)) && (await cardRect(frame, 'studio')), 15000);
    check('(setup) the lounge offers "Show my private clusters" for plaza', await showPrivate(page, frame), null);
    let lockedCard = null;
    for (let i = 0; i < 160 && !lockedCard; i++) {
      if (await questionUp()) await ask(true);
      lockedCard = await cardRect(frame, 'locked');
      if (!lockedCard) await sleep(250);
    }
    check('(setup) the private cluster locked, which the person may join and is not in, is listed after the ask', !!lockedCard, null);
    if (lockedCard) {
      await click(page, lockedCard, 'the locked card');
      D = await until(async () => { const d = await detailsOf(frame); return d && /c\/locked/.test(d.text) && /not on your list/.test(d.text) ? d : null; }, 30000);
      if (!D) { note('locked: no details page; panel ' + JSON.stringify(((await readPanel(frame)) || {}).text)); await page.screenshot({ path: path.join(WORK, 'room-11-locked.png') }); }
      check('the page of locked (private, the person is not in it, so not on their list) says so, offers no Open chat and keeps the old sentence about chat', !!D && /is not on your list/.test(D.text) && D.chat === null && /Voice, video and chat are not available on this screen yet\./.test(D.text), D);
    }

    // ---------------------------------------------------------------- who is in a cluster: the people of its log, by checked name where there is one and by identity where there is not
    phase = 'Q';
    const U1 = await F.makePerson('inception'), U2 = await F.makePerson('inception'), U3 = await F.makePerson('inception'), LN = await F.makePerson('inception');
    for (const p of [U1, U2, U3, LN]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    {
      const st = await F.statement(LN, certs[LN.did], { purpose: 'keo-host-claim', aud: origin, name: 'a-very-long-member-name' }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the long name: ' + JSON.stringify(jj));
    }
    // roster: a cluster of plaza made by olive, emma its admin, then a person with a long name and two with no name at all (the page is NOT in it)
    await send('roster', O, 'genesis', { name: 'roster', host: H.host, policy: { join: 'open' }, parent: 'plaza', room: {} });
    await send('roster', O, 'member-add', { did: E.did, role: 'admin' });
    for (const p of [LN, U1, U2]) { await send('plaza', p, 'member-join', {}); await send('roster', p, 'member-join', {}); }
    await say('roster', U1, 'Hello from a person with no name');
    await say('roster', LN, 'Hello from a long name');
    W = await openChatOf('roster');
    check('(setup) the window opens for roster, a cluster the person is not in', !!W && W.name === addr('roster') && W.local === true && W.member === false, W && [W.name, W.member]);
    let M2 = await until(async () => { const m = await membersOf(worldFrame(page)); return m && m.rows.length === 5 ? m : null; }, 30000);
    note('roster column: ' + JSON.stringify(M2 && { heading: M2.heading, rows: M2.rows.map((x) => x.labels), fit: M2.rows.map((x) => x.fit), count: M2.count, note: M2.note }));
    const rowLabels = (m) => m.rows.map((x) => x.labels);
    check('the column lists five people: the owner, the admin (with the word under the name), the long name, and the two with no name shown by the short form of their identity', !!M2 && M2.heading === 'MEMBERS \u2014 5' && M2.rows.length === 5 && labelOf(M2.rows[0].labels[0], 'olive@' + H.host) && M2.rows[0].labels[1] === 'Owner' && M2.rows[0].labels.length === 2 && labelOf(M2.rows[1].labels[0], 'emma@' + H.host) && M2.rows[1].labels[1] === 'Admin' && M2.rows[1].labels.length === 2 && M2.rows[2].labels.length === 1 && labelOf(M2.rows[2].labels[0], 'a-very-long-member-name@' + H.host) && eq(M2.rows[3].labels, ['@' + shortOf(U1.did)]) && eq(M2.rows[4].labels, ['@' + shortOf(U2.did)]), M2 && [M2.heading, rowLabels(M2)]);
    check('the long name does not fit the column, so it is shown cut with an ellipsis (never mid-letter with nothing to show it was cut) and its tooltip holds the whole name and the identity', !!M2 && /\u2026$/.test(M2.rows[2].labels[0]) && M2.rows[2].labels[0].length < ('a-very-long-member-name@' + H.host).length && M2.rows[2].tip.indexOf('a-very-long-member-name@' + H.host + '   did:keo:') === 0, M2 && [M2.rows[2].labels, M2.rows[2].tip]);
    check('the header counts five people and no row says "(you)": the person at the screen is not in this cluster', !!M2 && M2.count === '5 people' && !M2.rows.some((x) => /\(you\)/.test(x.labels.join(''))), M2 && [M2.count, rowLabels(M2)]);
    check('no label is wider than its box, the long name too, and each row is a picture and its words with no status dot', !!M2 && M2.rows.every((x) => x.fit.every((f) => f === true) && x.others === 1), M2 && M2.rows.map((x) => [x.fit, x.others]));
    check('a person with no name has the full identity as the tooltip and nothing else (no name in front); a named person has the name first', !!M2 && M2.rows[3].tip === U1.did + '   (press to copy)' && M2.rows[4].tip === U2.did + '   (press to copy)' && M2.rows[2].tip === 'a-very-long-member-name@' + H.host + '   ' + LN.did + '   (press to copy)', M2 && M2.rows.map((x) => x.tip));
    check('the short form in the column is the one beside the person\'s message: the same label, so a name and a message can be matched', !!M2 && !!W && W.msgs.some((m) => m.handle === shortOf(U1.did) && m.text === 'Hello from a person with no name') && '@' + W.msgs.find((m) => /no name/.test(m.text)).handle === M2.rows[3].labels[0] && W.msgs.find((m) => /long name/.test(m.text)).handle === 'a-very-long-member-name@' + H.host, W && W.msgs.map((m) => m.handle));
    await page.screenshot({ path: path.join(WORK, 'room-13-roster.png') });
    // a real press on the row of a person with no name copies the FULL identity (the label is a short form, and two people could be made to look alike)
    await worldFrame(page).evaluate(() => { const LI = lively.identity.localIdentity, o = LI.copyText; window.__copied = []; LI.copyText = function (t, cb) { window.__copied.push(t); return o.call(this, t, cb); }; });
    const rowOf = (i) => morphRect('(c) => c._membersBox.submorphs.filter(function (m) { return typeof m.toolTip === "string" && m.toolTip.length; })[' + i + ']');
    await click(page, await rowOf(3), 'the row of the first person with no name');
    const copied = await until(async () => { const x = await worldFrame(page).evaluate(() => window.__copied); return x && x.length ? x : null; }, 10000);
    check('a press on that row asks the page to copy the full identity of exactly that person, once', !!copied && eq(copied, [U1.did]), copied);
    await worldFrame(page).evaluate(() => { window.__copied = []; });
    await click(page, await rowOf(0), 'the row of the owner');
    const copied2 = await until(async () => { const x = await worldFrame(page).evaluate(() => window.__copied); return x && x.length ? x : null; }, 10000);
    check('the owner\'s row copies the owner\'s full identity (a named person too)', !!copied2 && eq(copied2, [O.did]), copied2);
    // somebody comes in while the window is open: the column and the count follow within the poll (ten seconds), by the head count the chat's answer carries
    await send('plaza', U3, 'member-join', {});
    await send('roster', U3, 'member-join', {});
    M2 = await until(async () => { const m = await membersOf(worldFrame(page)); return m && m.rows.length === 6 ? m : null; }, 60000);
    check('a person who joins while the window is open appears in the column and the count by itself, last, shown by the short form of their identity', !!M2 && M2.heading === 'MEMBERS \u2014 6' && M2.count === '6 people' && eq(M2.rows[5].labels, ['@' + shortOf(U3.did)]), M2 && [M2.heading, M2.count, rowLabels(M2)]);
    // a read that fails keeps the people shown and says the list may be old; the next poll reads again and the sentence goes (the shell's answer is replaced for a moment by a refusal)
    await worldFrame(page).evaluate(() => { const LI = lively.identity.localIdentity; window.__realMembers = LI.cxMembers; LI.cxMembers = function (a, cb) { cb(new Error('The people in this cluster could not be listed just now.')); }; });
    await worldFrame(page).evaluate(() => lively.identity.RoomView._shown._localLoadMembers());
    const M3 = await until(async () => { const m = await membersOf(worldFrame(page)); return m && m.note.length ? m : null; }, 10000);
    check('a failed read keeps the six people and says under them that the list may be out of date, with the reason', !!M3 && M3.rows.length === 6 && M3.note.length === 1 && M3.note[0] === 'This list may be out of date: The people in this cluster could not be listed just now.', M3 && [M3.rows.length, M3.note]);
    await worldFrame(page).evaluate(() => { lively.identity.localIdentity.cxMembers = window.__realMembers; });
    const M4 = await until(async () => { const m = await membersOf(worldFrame(page)); return m && !m.note.length && m.rows.length === 6 ? m : null; }, 40000);
    check('the next poll reads the list again and the sentence goes', !!M4, M4);
    // the shell's refusals reach the window as sentences: a private constellation that is not on the person's list, a name the host does not hold, something that is not an address
    for (const [what, address] of [['a private cluster the person is not in (locked)', addr('locked')], ['a constellation the host does not hold', addr('nowhere')], ['something that is not an address', 'not an address']]) {
      const x = await keoCall(worldFrame(page), 'cx.members', { address });
      check('cx.members refuses ' + what + ' in words, with no list', x.ok === false && typeof x.e === 'string' && x.e.length > 5 && !/did:keo/.test(x.e), x);
    }

    phase = 'Z';
    check('no request left the package except to the test\'s own hosts', outside.every((x) => /^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)), outside.filter((x) => !/^(GET|POST) http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(x)).slice(0, 5));
    check('the world frame asked no host for anything', hostShaped.length === 0 && worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0, [hostShaped.slice(0, 5), worldSide.slice(0, 5)]);
    check('no page error', errors.length === 0, errors.slice(0, 5));
  } finally {
    for (const c of toClose) { try { await c.close(); } catch (e) { /* closing */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('TEST ERROR', e); process.exit(2); });
