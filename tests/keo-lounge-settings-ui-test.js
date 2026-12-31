// The cluster SETTINGS WINDOW of the lounge (kernel ClusterSettingsDialog, opened by the gear on a cluster's card in the Clusters panel of ConstellationLounge in local mode;
// LocalIdentity cxRoom to read and cxRoomSet to change, over the shell's cx.room and cx.roomset), by REAL clicks and keys, against REAL keo-server hosts started on loopback ports by
// this test (the host's own code, from the sibling repository) and a virtual authenticator. The panel is tests/keo-lounge-clusters-ui-test.js, the New cluster window is
// tests/keo-lounge-makecluster-ui-test.js, the shell's side of the ops is tests/keo-cxroomwrite-wire-test.js.
//
// What it shows: the package holds the code. WHO HAS THE GEAR: the owner of a cluster, in a plain and in a private constellation; not a person who is only in the constellation of
// a cluster somebody else owns. THE WINDOW: a real press on the gear opens a window of its own (the page stays the grid), titled with the cluster's name, in the green of the Clusters
// pill, in the middle of the screen, three pill tabs (Looks, Rules, Danger zone); it reads what the cluster has and shows it (title, activity line, pin, voice/video/chat, who may join, whether chat
// is kept, whether it is private), asks nothing and sends nothing by opening. Rules: video carries voice, voice off turns video off, Chat turns both off. What was typed on Looks
// is still there after a look at Rules. REFUSED IN WORDS BEFORE ANY QUESTION: a title of 81 characters (the counter turns to the warning colour), typing clears the sentence.
// CHANGING: the question names the settings and the look, a "No" keeps the window and what was chosen and sends nothing, a "Yes" (after the shell's ten seconds) sends ONE event, closes
// the window and the card in the grid shows the new title, glyphs and who may join with "Changed studio." above. A private cluster: the window says its look is sealed, the question
// says so, and the shell reads the new look back. A private cluster whose key this device does not hold: the fields are dimmed, the key's sentence is shown, Save is off and a press on it
// asks and sends nothing. A narrow window keeps the window on screen. No request outside the package and the hosts, none from the world frame, no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-settings-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after a "No".
// NOT shown: a real authenticator, a headed run, a host refusing an event the shell sent, a private cluster whose key change is due (the shell's sentence for it is covered by
// tests/keo-cxroomwrite-wire-test.js), a cluster beyond the twelve whose look the panel reads, the header picture (not built), and archive and restore (see tests/keo-lounge-archive-ui-test.js; there is no delete).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-settings-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const loungeReady = (fr, name) => fr.evaluate((n) => { let title = false; (function walk(m) { if (title) return; if (typeof m.textString === 'string' && m.textString.trim() === 'c/' + n) title = true; (m.submorphs || []).forEach(walk); })($world); return title && /Private\. Read on this device|private · \d+ members?|public · \d+ members?/.test(document.body.innerText); }, name);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-identity.js', 'keo-boot.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-hostclient.js', 'keo-cxview.js']) {
    const src = f === 'keo-boot.js' ? path.join(REPO, 'world', f) : path.join(REPO, 'shell', f);
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(src)));
  }
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the window, the lounge\'s gear that opens it and the wrapper of the shell\'s op', /lively\.identity\.ClusterSettingsDialog/.test(K('ClusterSettingsDialog.js')) && /ClusterSettingsDialog/.test(K('ConstellationLounge.js')) && /cxRoomSet/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lst-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|Permissions policy|youtube/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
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
    check('(setup) an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did), made);

    phase = 'C';
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    const O = await F.makePerson('inception');
    const Hh = await start({ dataDir: path.join(WORK, 'lst-a-' + process.pid), dev: true, port: 0 }); toClose.push(Hh);
    const origin = 'http://' + Hh.host, cert = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 }), cxOf = {};
    const send = async (name, type, body) => {
      const st = await F.statement(O, cert, { purpose: 'keo-cx-event', aud: origin, cx: type === 'genesis' ? null : cxOf[name], type, body }, { time: Date.now() });
      const id = await F.helloHash(st.msg.hello);
      if (type === 'genesis') cxOf[name] = id;
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ' in ' + name + ': ' + JSON.stringify(j));
      return id;
    };
    const addr = (n) => Hh.host + '/c/' + n;
    const POSTS = (n) => outside.filter((x) => /^POST /.test(x) && x.includes(origin) && x.includes('/c/' + n + '/events')).length;
    const summary = async (n) => { const r = await fetch(origin + '/c/' + n); return r.ok ? r.json() : null; };
    // somebody else's constellation with a cluster of theirs: the page joins the constellation and is nothing in the cluster
    await send('guestland', 'genesis', { name: 'guestland', host: Hh.host, policy: { join: 'open' } });
    await send('crew', 'genesis', { name: 'crew', host: Hh.host, policy: { join: 'open' }, parent: 'guestland', room: { voice: true } });
    await send('guestland', 'post', { kind: 'card', card: card('Hello from guestland.', { title: 'guestland' }) });

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await sleep(500);
    let p1 = keoCall(frame, 'cx.create', { name: 'plaza', host: Hh.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes the plain constellation plaza and is its owner', r.ok && r.r.sealed === false, r);
    p1 = keoCall(frame, 'cx.create', { name: 'vault', host: Hh.host, join: 'invite', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private constellation vault', r.ok && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.join', { address: addr('guestland') }); await ask(true); r = await p1;
    check('(setup) the page joins guestland as an ordinary member', r.ok, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('plaza'), name: 'studio', join: 'invite', voice: true }); await ask(true); r = await p1;
    check('(setup) the page makes the cluster studio in plaza (voice, by invitation)', r.ok, r);
    p1 = keoCall(frame, 'cx.roomset', { address: addr('studio'), voice: true, video: false, ephemeral: false, join: 'invite', look: { title: 'The Studio', activity: 'Painting' } }); await ask(true); r = await p1;
    check('(setup) the page gives studio a title and a line about what is going on', r.ok, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('vault'), name: 'hush', join: 'invite', sealed: true, history: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private cluster hush in the private constellation vault', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.roomset', { address: addr('hush'), look: { title: 'Hush hush', activity: 'Quiet', pinned: true } }); await ask(true); r = await p1;
    check('(setup) the page gives hush a sealed look: a title, a line and a pin', r.ok, r);
    const hushCx = (await summary('hush') || {}).cx;

    // ---------------------------------------------------------------- the gear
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
      await sleep(1500);        // the looks of the cards are read after the list: the gear comes with them
      s.p = await readPanel(frame);
      return s;
    };
    let S = await openLounge('plaza', 1);
    const studio0 = S && S.p.cards.find((c) => c.name === 'studio');
    check('the owner of studio sees a gear on its card, inside the card at the bottom right', !!studio0 && !!studio0.gear && studio0.gear.inCard && studio0.gear.w > 20 && studio0.gear.w < 32 && studio0.gear.x > studio0.gear.right - 60, studio0);
    check('the card shows the title and the line the owner set, and its glyphs', !!studio0 && studio0.words.indexOf('The Studio') >= 0 && studio0.lines.some((l) => /Painting/.test(l)) && studio0.glyphs.indexOf('headset') >= 0, studio0);
    await page.screenshot({ path: path.join(WORK, 'lst-1-gear.png') });
    S = await openLounge('guestland', 1);
    const crew = S && S.p.cards.find((c) => c.name === 'crew');
    const rc = await keoCall(frame, 'cx.room', { address: addr('crew') });
    check('a person who is only in the constellation of a cluster somebody else owns is shown it with no gear, and the shell says they may not manage it', !!crew && !crew.gear && rc.ok && rc.r.manage === false, [crew, rc]);

    // ---------------------------------------------------------------- opening the window
    phase = 'F';
    S = await openLounge('plaza', 1);
    const posts0 = outside.filter((x) => /^POST /.test(x)).length;
    await click(page, await rectOfSel(frame, '[data-cluster-gear="studio"]'), 'the gear of studio');
    let W = await until(async () => { const x = await readSet(frame); return x && x.keys.title && x.keys['tab-looks'] ? x : null; }, 30000);
    const P0 = await readPanel(frame);
    check('a real press on the gear opens a WINDOW of its own, titled with the cluster\'s name; the page stays the grid (no "All clusters" page)', !!W && W.title === 'Cluster Settings — studio' && !!P0 && !/← All clusters/.test(P0.text) && P0.cards.length >= 1, W && [W.title, P0 && P0.text]);
    check('opening it asked no question and sent nothing to the host', !(await questionUp()) && outside.filter((x) => /^POST /.test(x)).length === posts0);
    check('the window opens in the middle of the screen, in the green of the Clusters pill with soft corners', !!W && Math.abs(W.card.x + W.card.w / 2 - W.vw / 2) <= 8 && Math.abs(W.card.y + W.card.h / 2 - W.vh / 2) <= 8 && W.frameBg === GREEN && parseFloat(W.frameRadius) >= 12, W && [W.card, W.frameBg, W.frameRadius]);
    check('three pill tabs, Looks, Rules and Danger zone; Looks is the one shown, green with white words, the other two white', !!W && W.keys['tab-looks'].selected === 'true' && W.keys['tab-looks'].bg === GREEN && W.keys['tab-rules'].selected === 'false' && W.keys['tab-rules'].bg === WHITE && !!W.keys['tab-danger'] && W.keys['tab-danger'].bg === WHITE, W && [W.keys['tab-looks'], W.keys['tab-rules']]);
    check('the tabs are as wide as the profile card\'s (124) and sit side by side on one row', !!W && Math.abs(W.keys['tab-looks'].w - 124) <= 1 && Math.abs(W.keys['tab-rules'].w - 124) <= 1 && Math.abs(W.keys['tab-looks'].y - W.keys['tab-rules'].y) <= 1 && W.keys['tab-rules'].x > W.keys['tab-looks'].right, W && [W.keys['tab-looks'], W.keys['tab-rules']]);
    check('Looks holds what the cluster has: its title and its line in the fields, the pin off, with their counters', !!W && W.keys.title.text === 'The Studio' && W.keys.activity.text === 'Painting' && W.keys.pinned.checked === 'false' && eq(W.counters.map((c) => c.text), ['10 / 80', '8 / 40']), W && [W.keys.title.text, W.keys.activity.text, W.counters]);
    check('the words: the address does not change, the line is shown on the card, the pin\'s sentence, and that the look of a cluster that is not private is in the clear', !!W && /Its address does not change\./.test(W.text) && /A short line on its card\./.test(W.text) && /Pinned clusters show first for everyone in this constellation\./.test(W.text) && /written in the clear/.test(W.text) && !/c\/plaza, a cluster of/.test(W.text), W && W.text);
    check('no header picture or nameplate, and nothing about archiving on Looks (it is on the Danger zone tab: tests/keo-lounge-archive-ui-test.js)', !!W && !/Header image|Nameplate|Archive|delete/i.test(W.text), W && W.text);
    check('the footer: the one-question sentence, a green "Save changes" with white words, and Cancel', !!W && /You will be asked once before anything is sent\./.test(W.text) && W.keys.save.text === 'Save changes' && W.keys.save.bg === SAVE_GREEN && W.keys.save.ink === WHITE && W.keys.cancel.text === 'Cancel', W && [W.keys.save, W.keys.cancel]);
    check('the title field has no browser outline', !!W && W.outline === 'none', W && W.outline);
    const looksH = W && W.card.h;
    await page.screenshot({ path: path.join(WORK, 'lst-2-looks.png') });

    // ---------------------------------------------------------------- Rules
    phase = 'G';
    await click(page, await rectOfSel(frame, '[data-cset=title]'), 'the title field');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Studio Two', { delay: 40 });
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.title.text === 'Studio Two' && x.counters[0].text === '10 / 80' ? x : null; }, 10000);
    check('typing in the title field changes the text and the counter follows (10 / 80)', !!W, W && [W.keys.title, W.counters]);
    await click(page, await rectOfSel(frame, '[data-cset=tab-rules]'), 'the Rules tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-chat'] ? x : null; }, 10000);
    check('the Rules tab is the one shown now, and the tab pills swapped colours', !!W && W.keys['tab-rules'].selected === 'true' && W.keys['tab-rules'].bg === GREEN && W.keys['tab-looks'].bg === WHITE, W && [W.keys['tab-looks'], W.keys['tab-rules']]);
    check('the window is as high on Rules as it was on Looks: switching tabs does not move its edges', !!W && Math.abs(W.card.h - looksH) <= 1, W && [W.card.h, looksH]);
    check('Rules holds what the cluster has: Voice on (not Video, not Chat), by invitation, chat kept, not private', !!W && W.keys['media-voice'].checked === 'true' && W.keys['media-video'].checked === 'false' && W.keys['media-chat'].checked === 'false' && W.keys['join-invite'].checked === 'true' && W.keys['join-open'].checked === 'false' && W.keys['keep-yes'].checked === 'true' && W.keys['keep-no'].checked === 'false' && /Not private\./.test(W.text), W && Object.entries(W.keys).map(([n, v]) => [n, v.checked]));
    check('a chip that is on is light green with a green ring; one that is off is white', !!W && W.keys['media-voice'].bg === LIGHT_GREEN && /46, 160, 90/.test(W.keys['media-voice'].ring) && W.keys['media-video'].bg === WHITE, W && [W.keys['media-voice'], W.keys['media-video']]);
    check('access and retention are pills (green when chosen); the encryption line says it was set when the cluster was made and cannot be changed here', !!W && W.keys['join-invite'].bg === GREEN && W.keys['keep-yes'].bg === GREEN && /Set when the cluster is made\. It cannot be changed here\./.test(W.text) && /Anyone in c\/plaza/.test(W.keys['join-open'].text), W && W.text);
    await page.screenshot({ path: path.join(WORK, 'lst-3-rules.png') });
    await click(page, await rectOfSel(frame, '[data-cset=media-video]'), 'Video');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-video'].checked === 'true' ? x : null; }, 10000);
    check('Video carries Voice: choosing it turns both on and Chat off', !!W && W.keys['media-voice'].checked === 'true' && W.keys['media-chat'].checked === 'false', W && Object.entries(W.keys).map(([n, v]) => [n, v.checked]));
    await click(page, await rectOfSel(frame, '[data-cset=media-voice]'), 'Voice');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-voice'].checked === 'false' ? x : null; }, 10000);
    check('turning Voice off turns Video off with it, and Chat is lit', !!W && W.keys['media-video'].checked === 'false' && W.keys['media-chat'].checked === 'true', W && Object.entries(W.keys).map(([n, v]) => [n, v.checked]));
    await click(page, await rectOfSel(frame, '[data-cset=media-video]'), 'Video');
    await click(page, await rectOfSel(frame, '[data-cset=media-chat]'), 'Chat');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-chat'].checked === 'true' && x.keys['media-voice'].checked === 'false' && x.keys['media-video'].checked === 'false' ? x : null; }, 10000);
    check('Chat turns Video and Voice both off', !!W);
    await click(page, await rectOfSel(frame, '[data-cset=media-video]'), 'Video');
    await click(page, await rectOfSel(frame, '[data-cset=join-open]'), 'Anyone in c/plaza');
    await click(page, await rectOfSel(frame, '[data-cset=keep-no]'), 'Ephemeral');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['join-open'].checked === 'true' && x.keys['keep-no'].checked === 'true' && x.keys['media-video'].checked === 'true' ? x : null; }, 10000);
    check('Anyone in the constellation and Ephemeral are chosen, with the words that go with them', !!W && /nothing can be posted/.test(W.text) && /Anybody in c\/plaza can join the cluster\./.test(W.text), W && W.text);
    await click(page, await rectOfSel(frame, '[data-cset=tab-looks]'), 'the Looks tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.title ? x : null; }, 10000);
    check('back on Looks, what was typed there is still in the field after the look at Rules', !!W && W.keys.title.text === 'Studio Two' && W.keys.activity.text === 'Painting', W && [W.keys.title, W.keys.activity]);
    await click(page, await rectOfSel(frame, '[data-cset=pinned]'), 'Pin');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.pinned.checked === 'true' ? x : null; }, 10000);
    check('a press on the pin ticks it, and the typed title is still there after the redraw', !!W && W.keys.title.text === 'Studio Two', W && W.keys.title);
    check('nothing was asked and nothing sent while choosing', !(await questionUp()) && outside.filter((x) => /^POST /.test(x)).length === posts0);

    // ---------------------------------------------------------------- refused in words
    phase = 'H';
    await click(page, await rectOfSel(frame, '[data-cset=title]'), 'the title field');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('x'.repeat(81), { delay: 4 });
    W = await until(async () => { const x = await readSet(frame); return x && x.counters[0].text === '81 / 80' ? x : null; }, 10000);
    check('81 characters: the counter reads 81 / 80 and is in the warning colour', !!W && W.counters[0].ink === WARN, W && W.counters);
    await click(page, await rectOfSel(frame, '[data-cset=save]'), 'Save changes');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.note ? x : null; }, 20000);
    check('Save is refused in the shell\'s words under the buttons, with no question and nothing sent', !!W && /at most 80 characters/.test(W.keys.note.text) && W.keys.note.ink === WARN && !(await questionUp()) && outside.filter((x) => /^POST /.test(x)).length === posts0, W && W.keys.note);
    check('after the refusal the choices and the text are still there', !!W && W.keys.pinned.checked === 'true' && W.keys.title.text.length === 81, W && W.keys.title.text.length);
    await page.screenshot({ path: path.join(WORK, 'lst-4-refused.png') });
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Studio Two', { delay: 40 });
    W = await until(async () => { const x = await readSet(frame); return x && !x.keys.note && x.keys.title.text === 'Studio Two' ? x : null; }, 10000);
    check('typing clears the sentence at once', !!W, W && W.keys);

    // ---------------------------------------------------------------- changing it: a "No" first
    phase = 'I';
    await click(page, await rectOfSel(frame, '[data-cset=save]'), 'Save changes');
    const q1 = await ask(false);
    check('the shell\'s question names the cluster and says what it will be: voice and video, its chat not kept, anyone in plaza may join, and its title; the look is not sealed', /Change the room .*\/c\/studio\?/.test(q1.title) && /voice and video on/.test(q1.text) && /its chat not kept/.test(q1.text) && /anyone in plaza may join/.test(q1.text) && /"Studio Two"/.test(q1.text) && /"Painting"/.test(q1.text) && /it will be pinned/.test(q1.text) && /NOT sealed/.test(q1.text), q1);
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.note && /Not changed: it was not confirmed\./.test(x.keys.note.text) ? x : null; }, 20000);
    check('a "No" shows the shell\'s sentence, keeps the window with what was typed and chosen, and sends nothing', !!W && W.keys.title.text === 'Studio Two' && W.keys.pinned.checked === 'true' && POSTS('studio') === 2 && W.keys.save.text === 'Save changes', W && W.keys);
    const rNo = await keoCall(frame, 'cx.room', { address: addr('studio') });
    check('the host still has the old look and the old settings', rNo.ok && rNo.r.look.title === 'The Studio' && rNo.r.join === 'invite' && rNo.r.video === false && rNo.r.ephemeral === false, rNo);
    await sleep(10500);        // the shell does not ask again for ten seconds after a "No"
    await click(page, await rectOfSel(frame, '[data-cset=save]'), 'Save changes');
    await waitQuestion();
    await sleep(600);
    W = await readSet(frame);
    check('while the shell\'s question is open the button reads "Saving…" and is not offered as a second press', !!W && W.keys.save.text === 'Saving…', W && W.keys.save);
    await page.click('#keo-confirm button[data-ans="yes"]');
    // the card's title and gear come with the read of its look, a moment after the list: wait for them too
    let P = await until(async () => { const x = await readPanel(frame); const c = x && x.cards.find((q) => q.name === 'studio'); return x && !(await readSet(frame)) && /Changed studio\./.test(x.text) && c && c.gear && c.words.indexOf('Studio Two') >= 0 ? x : null; }, 60000);
    const studio = P && P.cards.find((c) => c.name === 'studio');
    check('a "Yes" sends ONE event and closes the window; the grid says "Changed studio." and the card shows the new title, pinned, video and voice, chat not kept, anyone can join', !!P && !!studio && POSTS('studio') === 3 && studio.words.indexOf('Studio Two') >= 0 && eq(studio.glyphs.filter((g) => g !== 'settings').sort(), ['auto_delete', 'headset', 'push_pin', 'videocam']) && studio.words.indexOf('Anyone can join') >= 0, P && [P.text, studio]);
    const rYes = await keoCall(frame, 'cx.room', { address: addr('studio') });
    check('the shell reads it back as chosen: video and voice on, chat not kept, anyone may join, the new title and the pin, the line unchanged', rYes.ok && rYes.r.video === true && rYes.r.voice === true && rYes.r.ephemeral === true && rYes.r.join === 'open' && eq(rYes.r.look, { title: 'Studio Two', activity: 'Painting', pinned: true }), rYes);
    check('the card of a cluster the person manages still has its gear after the grid was read again', !!studio && !!studio.gear, studio);
    await page.screenshot({ path: path.join(WORK, 'lst-5-changed.png') });

    // opened again, the window shows what the host now holds (not the defaults), and a voice-only choice is sent with video OFF
    phase = 'I2';
    await click(page, await rectOfSel(frame, '[data-cluster-gear="studio"]'), 'the gear of studio');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.title && x.keys.title.text === 'Studio Two' ? x : null; }, 30000);
    check('opened again, Looks shows the new title and the pin on', !!W && W.keys.pinned.checked === 'true', W && W.keys);
    await click(page, await rectOfSel(frame, '[data-cset=tab-rules]'), 'the Rules tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-chat'] ? x : null; }, 10000);
    check('Rules shows what the host holds now: Video on, Anyone in c/plaza, Ephemeral', !!W && W.keys['media-video'].checked === 'true' && W.keys['media-voice'].checked === 'true' && W.keys['join-open'].checked === 'true' && W.keys['keep-no'].checked === 'true' && W.keys['join-invite'].checked === 'false' && W.keys['keep-yes'].checked === 'false', W && Object.entries(W.keys).map(([n, v]) => [n, v.checked]));
    await click(page, await rectOfSel(frame, '[data-cset=media-video]'), 'Video off');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-video'].checked === 'false' && x.keys['media-voice'].checked === 'true' ? x : null; }, 10000);
    check('pressing Video when it is on leaves Voice', !!W, W && Object.entries(W.keys).map(([n, v]) => [n, v.checked]));
    await click(page, await rectOfSel(frame, '[data-cset=save]'), 'Save changes');
    const q3 = await ask(true);
    check('the question says voice on, video off', /voice on, video off/.test(q3.text), q3);
    P = await until(async () => { const x = await readPanel(frame); return x && !(await readSet(frame)) && /Changed studio\./.test(x.text) ? x : null; }, 60000);
    const rV = await keoCall(frame, 'cx.room', { address: addr('studio') });
    check('the host holds voice on and video OFF, the rest as it was', !!P && rV.ok && rV.r.voice === true && rV.r.video === false && rV.r.join === 'open' && rV.r.ephemeral === true && POSTS('studio') === 4, [rV, POSTS('studio')]);

    // ---------------------------------------------------------------- a private cluster
    phase = 'J';
    S = await openLounge('vault');
    check('(setup) the private constellation lists no cluster until the person asks, and the button is there', !!S && S.p.cards.length === 0 && await showPrivate(page, frame));
    S = { p: await until(async () => { const x = await readPanel(frame); return x && x.cards.length >= 1 && x.cards.some((c) => c.gear) ? x : null; }, 40000) };
    const hush0 = S && S.p.cards.find((c) => c.name === 'hush');
    check('the owner of the private cluster hush has a gear on its card, which shows its sealed title', !!hush0 && !!hush0.gear && hush0.words.indexOf('Hush hush') >= 0 && hush0.glyphs.indexOf('lock') >= 0, hush0);
    await click(page, await rectOfSel(frame, '[data-cluster-gear="hush"]'), 'the gear of hush');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.title && x.keys.title.text === 'Hush hush' ? x : null; }, 30000);
    check('the window shows the opened look (title, line, pin on) and says it is sealed with the cluster\'s key', !!W && W.keys.activity.text === 'Quiet' && W.keys.pinned.checked === 'true' && /sealed with the cluster's key/.test(W.text) && !/written in the clear/.test(W.text), W && [W.keys, W.text]);
    await click(page, await rectOfSel(frame, '[data-cset=tab-rules]'), 'the Rules tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-chat'] ? x : null; }, 10000);
    check('Rules says it is private, set when it was made', !!W && /Private\. Sealed with a key only its members hold\./.test(W.text), W && W.text);
    await click(page, await rectOfSel(frame, '[data-cset=tab-looks]'), 'the Looks tab');
    await click(page, await rectOfSel(frame, '[data-cset=activity]'), 'the activity field');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Reading', { delay: 40 });
    await click(page, await rectOfSel(frame, '[data-cset=save]'), 'Save changes');
    const q2 = await ask(true);
    check('the question says the look is sealed with the room\'s key and gives the new line', /Change the room .*\/c\/hush\?/.test(q2.title) && /sealed with the room's key/.test(q2.text) && /"Reading"/.test(q2.text) && !/NOT sealed/.test(q2.text), q2);
    P = await until(async () => { const x = await readPanel(frame); return x && !(await readSet(frame)) && /Changed hush\./.test(x.text) ? x : null; }, 60000);
    const rh = await keoCall(frame, 'cx.room', { address: addr('hush') });
    check('the window closed, the grid says "Changed hush." and the shell reads the new sealed look back with the room\'s key', !!P && rh.ok && rh.r.lookState === 'open' && eq(rh.r.look, { title: 'Hush hush', activity: 'Reading', pinned: true }) && rh.r.sealed === true, [P && P.text, rh]);
    const body = await fetch(origin + '/c/hush/log?after=0&limit=100').then((x) => x.text()).catch(() => '');
    check('the host\'s log of hush holds none of the look\'s words', !/Reading|Hush hush/.test(body) && body.length > 0, body.slice(0, 200));

    // ---------------------------------------------------------------- a key this device does not hold
    phase = 'K';
    await inPage(page, (sp) => window.keoEpochKeys.forget(sp), hushCx);
    await inPage(page, () => window.keoCxFeed.forget());
    S = await openLounge('vault');
    await showPrivate(page, frame);
    S = { p: await until(async () => { const x = await readPanel(frame); return x && x.cards.length >= 1 && x.cards.some((c) => c.gear) ? x : null; }, 40000) };
    const postsK = outside.filter((x) => /^POST /.test(x)).length;
    await click(page, await rectOfSel(frame, '[data-cluster-gear="hush"]'), 'the gear of hush');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.note ? x : null; }, 30000);
    check('with the key forgotten the window opens with the shell\'s sentence about a key this device does not hold, pointing at Approve', !!W && /does not hold/.test(W.keys.note.text) && /Approve/.test(W.keys.note.text), W && W.keys.note);
    check('its fields are dimmed and take no press, "Save changes" is dimmed, and the footer says nothing can be saved without the key', !!W && !!W.dimmed && W.dimmed.opacity !== '1' && W.dimmed.events === 'none' && W.keys.save.disabled === true && /Nothing can be saved until this device holds the key\./.test(W.text), W && [W.dimmed, W.keys.save]);
    await click(page, await rectOfSel(frame, '[data-cset=save]'), 'Save changes');
    await sleep(1500);
    check('a press on the dimmed Save asks nothing and sends nothing', !(await questionUp()) && outside.filter((x) => /^POST /.test(x)).length === postsK);
    await page.screenshot({ path: path.join(WORK, 'lst-6-key-missing.png') });
    // the window is high enough here that its Cancel button lies over hush's gear on the card below: the release of the press that closes the window lands on the gear
    const cancelR = await rectOfSel(frame, '[data-cset=cancel]'), gearR = await rectOfSel(frame, '[data-cluster-gear="hush"]');
    const cx0 = cancelR && cancelR.x + cancelR.w / 2, cy0 = cancelR && cancelR.y + cancelR.h / 2;
    check('(setup) Cancel lies over the gear of the card below it, so the release that closes the window lands on the gear', !!gearR && !!cancelR && cx0 >= gearR.x && cx0 <= gearR.x + gearR.w && cy0 >= gearR.y && cy0 <= gearR.y + gearR.h, [cancelR, gearR]);
    await click(page, cancelR, 'Cancel');
    const closedK = await until(async () => (await readSet(frame)) ? null : true, 10000);
    const lateK = outside.filter((x) => /^POST /.test(x)).slice(postsK);
    if (!closedK) { const dbg = await readSet(frame); note('after Cancel: ' + JSON.stringify(dbg && [dbg.title, dbg.card, Object.keys(dbg.keys)])); await page.screenshot({ path: path.join(WORK, 'lst-6b-not-closed.png') }); }
    check('Cancel closes the window', !!closedK, closedK);
    check('...and nothing was sent since the window was opened', lateK.length === 0, lateK);

    // ---------------------------------------------------------------- a narrow window
    phase = 'L';
    S = await openLounge('plaza', 1);
    await page.setViewportSize({ width: 700, height: 1000 });      // tall enough that the first card is above the presence panel at the bottom
    await sleep(2500);
    await click(page, await rectOfSel(frame, '[data-cluster-gear="studio"]'), 'the gear of studio');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.title ? x : null; }, 30000);
    check('in a 700 px wide browser the window is wholly on screen', !!W && W.card.x >= -0.5 && W.card.right <= W.vw + 0.5 && W.card.y >= -0.5, W && [W.card, W.vw, W.vh]);
    await page.screenshot({ path: path.join(WORK, 'lst-7-narrow.png') });
    await click(page, await rectOfSel(frame, '[data-cset=cancel]'), 'Cancel');
    await page.setViewportSize({ width: 1500, height: 900 });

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
