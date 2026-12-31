// The "New cluster" WINDOW of the lounge (kernel ClusterMakeDialog, opened by the green button in the Clusters panel's header of ConstellationLounge in local mode; LocalIdentity cxMakeRoom over
// the shell's cx.makeroom), by REAL clicks and keys, against REAL keo-server hosts started on loopback ports by this test (the host's own code, from the sibling repository) and a
// virtual authenticator. The panel itself is tests/keo-lounge-clusters-ui-test.js; the shell's side of the op is tests/keo-cxroomwrite-wire-test.js and the unit test of the summary the
// button reads (keo-cxfeed-test.js: `manage` and `room`).
//
// What it shows: the package holds the code. WHO IS OFFERED THE BUTTON: the owner of a plain constellation, an owner of a private one, an admin who was made one by somebody else; not
// an ordinary member, not a visitor to a public constellation they are not in, not anybody in a cluster's own lounge (a cluster cannot hold clusters). THE FORM: opened by a real
// click, it names the constellation, starts with the safe choices (by invitation, chat only, chat kept, PRIVATE: it starts on, so a cluster made with the form left alone is private), asks the person nothing of its own; video is one choice with
// voice; Private is on and holds open "New people can read what came before", and unticking it takes that away; in a private constellation Private is on and cannot be changed. REFUSED IN WORDS BEFORE ANY QUESTION: no name
// and a name the host already holds, each said under the buttons, with no question and no request to the host; typing clears the sentence. MAKING: the button reads "Making…" while
// the shell's question is open, the question names what the form chose, a "No" shows the shell's sentence and keeps what was typed and chosen and sends nothing, a "Yes" makes it
// (after the shell's ten seconds): the host holds one genesis, the shell reads back the settings that were chosen, the name typed in capitals is made lower case, the grid comes back
// with "Made studio." and the new card. A private cluster of a plain constellation: two events (the genesis and the first key), the card with its lock, found with no question.
// A cluster made by typing a name and pressing Make, touching nothing else, is private. Enter in the name field makes it. A narrow window keeps the header buttons and the whole form inside the panel. No request outside the package and the hosts, none from the world
// frame, no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-makecluster-ui-test.js <repo root> <package folder, built as it is> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out once, after a "No".
// NOT shown: a real authenticator, a real network or TLS, a headed run, a host that refuses an event the shell sent, a name claimed by somebody else while the question is open,
// the settings and look form (a later slice), a keyboard-only walk through the choices.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-makecluster-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const GREEN = 'rgb(46, 160, 90)', BUTTON_GREEN = 'rgb(47, 158, 91)', WHITE = 'rgb(255, 255, 255)';   // the green of the Clusters pill (the window, the pills, Make); the header button is the keo-wide primary green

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
const GLYPHS = ['lock', 'videocam', 'headset', 'chat', 'auto_delete', 'push_pin'];

// a rectangle in page coordinates of the first node a selector finds in the world frame (scrolled into view first)
async function rectOfSel(frame, sel) {
  const r = await frame.evaluate((s) => { const n = document.querySelector(s); if (!n) return null; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, sel);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
// what the panel shows: its cards (name, lines, glyphs), the texts, the panel's rectangle
const readPanel = (frame) => frame.evaluate((GL) => {
  const panel = Array.from(document.querySelectorAll('.lounge-listing-panel')).find((p) => /Clusters|All clusters/.test(p.innerText));
  if (!panel) return null;
  const pr = panel.getBoundingClientRect();
  const lines = (n) => n.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  const cards = Array.from(panel.querySelectorAll('.lounge-cluster-card')).map((n) => { const ls = lines(n); return { name: n.getAttribute('data-cluster'), lines: ls, glyphs: ls.filter((x) => GL.indexOf(x) >= 0), words: ls.filter((x) => GL.indexOf(x) < 0) }; });
  const nb = panel.querySelector('[data-cluster-new]'), ask = Array.from(panel.querySelectorAll('div')).find((d) => d.style.boxShadow && /inset/.test(d.style.boxShadow) && /private clusters/i.test(d.innerText));
  const rr = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right }; };
  return { panel: { x: pr.x, y: pr.y, w: pr.width, h: pr.height }, cards, text: panel.innerText, newBtn: nb ? Object.assign(rr(nb), { bg: getComputedStyle(nb).backgroundColor, ink: getComputedStyle(nb.querySelector('span') || nb).color, text: nb.innerText.trim() }) : null, askRect: rr(ask) };
}, GLYPHS);
// the form: every control by its key, with its state and place, and the sentence the shell last said
const readForm = (frame) => frame.evaluate(() => {
  const root = document.querySelector('.cluster-make-dialog');
  if (!root) return null;
  const win = root.closest('.Window'), rb = (win || root).getBoundingClientRect(), keys = {};
  root.querySelectorAll('[data-make]').forEach((n) => { const b = n.getBoundingClientRect(); keys[n.getAttribute('data-make')] = { checked: n.getAttribute('aria-checked'), disabled: n.getAttribute('aria-disabled') === 'true', text: n.innerText.trim(), x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bg: getComputedStyle(n).backgroundColor, ink: getComputedStyle(n.querySelector('span') || n).color }; });
  const nn = root.querySelector('[data-make=name]'), ring = (() => { for (let e = nn && nn.parentElement; e && e !== root; e = e.parentElement) { const b = getComputedStyle(e).boxShadow; if (b && b !== 'none') return b; } return null; })(), outline = nn ? getComputedStyle(nn).outlineStyle : null;
  const ws = win ? getComputedStyle(win) : null, ti = win ? win.querySelector('.window-title') : null;
  return { text: root.innerText, keys, card: { x: rb.x, y: rb.y, w: rb.width, h: rb.height, right: rb.right, bottom: rb.bottom }, vw: innerWidth, vh: innerHeight, ring, outline, title: ti ? ti.innerText.trim() : null, frameBg: ws ? ws.backgroundColor : null, frameRadius: ws ? ws.borderRadius : null,
    pillWidths: Array.from(root.querySelectorAll('[role=radio]')).map((n) => { const c = document.createElement('canvas').getContext('2d'); c.font = '12px Arial, sans-serif'; return { key: n.getAttribute('data-make'), w: n.getBoundingClientRect().width, text: c.measureText(n.getAttribute('aria-label')).width }; }) };
});
// Whether the lounge for this name is on screen and has applied the summary the shell gave (it says so in its own panel: "Private. Read on this device ..." or "public · N members").
// The lounge's controller is a plain object nothing keeps, so the summary itself is read from the shell (cx.feed), which is what the lounge reads too.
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
  check('the package\'s kernel files hold the window, the lounge\'s button that opens it and the wrapper of the shell\'s op', /lively\.identity\.ClusterMakeDialog/.test(K('ClusterMakeDialog.js')) && /ClusterMakeDialog/.test(K('ConstellationLounge.js')) && !/_renderClusterMake/.test(K('ConstellationLounge.js')) && /cxMakeRoom/.test(K('LocalIdentity.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lmk-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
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
    const Hh = await start({ dataDir: path.join(WORK, 'lmk-a-' + process.pid), dev: true, port: 0 }); toClose.push(Hh);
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
    const exists = async (n) => (await fetch(origin + '/c/' + n)).ok;
    const POSTS = (n) => outside.filter((x) => /^POST /.test(x) && x.includes(origin) && x.includes('/c/' + n + '/events')).length;
    // people-from-Node: three open constellations made by somebody else (the page is only a member of one, an admin of another, a visitor to the third)
    for (const n of ['guest', 'club', 'stranger']) { await send(n, 'genesis', { name: n, host: Hh.host, policy: { join: 'open' } }); await send(n, 'post', { kind: 'card', card: card('Hello from ' + n + '.', { title: n }) }); }
    await send('club', 'member-add', { did: made.r.did, role: 'admin' });

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await sleep(500);
    let p1 = keoCall(frame, 'cx.create', { name: 'plaza', host: Hh.host, join: 'open' }); await ask(true); let r = await p1;
    check('(setup) the page makes the plain constellation plaza and is its owner', r.ok && r.r.sealed === false, r);
    p1 = keoCall(frame, 'cx.create', { name: 'vault', host: Hh.host, join: 'invite', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes the private constellation vault', r.ok && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.join', { address: addr('guest') }); await ask(true); r = await p1;
    check('(setup) the page joins guest as an ordinary member', r.ok, r);

    // ---------------------------------------------------------------- who is offered the button
    phase = 'E';
    const openLounge = async (name) => {
      // the world frame is replaced by this move, so the answer may never come back: what counts is the new lounge being there
      await keoCall(frame, 'world.go', { kind: 'lounge', address: addr(name) }).catch(() => {});
      const s = await until(async () => {
        const fr = worldFrame(page); if (!fr || !(await loungeReady(fr, name))) return null;
        const p = await readPanel(fr); if (!p || !/Clusters/.test(p.text) || /Looking for clusters/.test(p.text)) return null;
        frame = fr; return { p };
      }, 60000);
      if (!s) return null;
      const f = await keoCall(frame, 'cx.feed', { address: addr(name), limit: 1 });
      s.space = f.ok ? f.r.space : null;
      await sleep(500);
      s.p = await readPanel(frame);
      return s;
    };
    let S = await openLounge('plaza');
    check('the owner of plaza is offered a green "New cluster" button in the Clusters header, with white words', !!S && !!S.p.newBtn && S.p.newBtn.text === 'New cluster' && S.p.newBtn.bg === BUTTON_GREEN && S.p.newBtn.ink === WHITE, S && S.p.newBtn);
    check('the summary the shell gave says the owner may manage it and that it is not a cluster', !!S && S.space.manage === true && S.space.room === false, S && S.space);
    const clip = await frame.evaluate(() => { const panel = Array.from(document.querySelectorAll('.lounge-listing-panel')).find((p) => /Clusters/.test(p.innerText)); const sp = panel && Array.from(panel.querySelectorAll('span')).find((n) => n.textContent.trim() === 'Clusters'); const t = sp && sp.closest('.Text'); return t ? { scrollH: t.scrollHeight, clientH: t.clientHeight } : null; });
    check('the word "Clusters" in the title pill is not clipped: its text box holds the whole line', !!clip && clip.scrollH <= clip.clientH + 0.5, clip);
    const colour = await rectOfSel(frame, '[data-cluster-new]');
    check('the button sits in the header row, right of the Clusters pill, inside the panel', !!S && !!colour && colour.x > S.p.panel.x + 40 && colour.x + colour.w <= S.p.panel.x + S.p.panel.w + 0.5 && colour.y < S.p.panel.y + 40, colour);
    await page.screenshot({ path: path.join(WORK, 'lmk-1-button.png') });
    S = await openLounge('vault');
    check('the owner of a private constellation is offered it too', !!S && !!S.p.newBtn && S.space.manage === true && S.space.isPrivate === true, S && S.space);
    S = await openLounge('club');
    check('an admin who was made one by somebody else is offered it', !!S && !!S.p.newBtn && S.space.manage === true && S.space.member === true, S && S.space);
    S = await openLounge('guest');
    check('an ordinary member is not offered it', !!S && S.space.member === true && S.space.manage === false && !S.p.newBtn, S && [S.space, S.p.newBtn]);
    S = await openLounge('stranger');
    check('a visitor to a public constellation they are not in is not offered it', !!S && S.space.member === false && S.space.manage === false && !S.p.newBtn, S && [S.space, S.p.newBtn]);

    // ---------------------------------------------------------------- the form
    phase = 'F';
    S = await openLounge('plaza');
    const posts0 = outside.filter((x) => /^POST /.test(x)).length;
    await click(page, await rectOfSel(frame, '[data-cluster-new]'), 'New cluster');
    let Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.name ? x : null; }, 15000);
    const P0 = await readPanel(frame);
    check('a real click on "New cluster" opens a WINDOW of its own, titled "New cluster", that names the constellation; the Clusters panel stays as it was', !!Fm && Fm.title === 'New cluster' && /A smaller room inside c\/plaza/.test(Fm.text) && !!P0 && /Clusters/.test(P0.text) && !!P0.newBtn && !/← All clusters/.test(P0.text), Fm && [Fm.title, Fm.text]);
    check('the window opens in the middle of the screen', !!Fm && Math.abs(Fm.card.x + Fm.card.w / 2 - Fm.vw / 2) <= 8 && Math.abs(Fm.card.y + Fm.card.h / 2 - Fm.vh / 2) <= 8, Fm && [Fm.card, Fm.vw, Fm.vh]);
    check('the name box has no browser outline; focused (it is when the window opens) its own border is the green', !!Fm && Fm.outline === 'none' && /rgb\(46, 160, 90\)/.test(Fm.ring || ''), Fm && [Fm.outline, Fm.ring]);
    check('the window is a morphic Window in the green of the Clusters pill, with soft corners (14 px)', !!Fm && Fm.frameBg === GREEN && parseFloat(Fm.frameRadius) >= 12, Fm && [Fm.frameBg, Fm.frameRadius]);
    const k = Fm ? Fm.keys : {};
    check('it starts on the safe choices: by invitation, chat only, chat kept, and PRIVATE (a cluster that looks member-only must not be made readable by everybody by leaving a box alone)', k['join-invite'] && k['join-invite'].checked === 'true' && k['join-open'].checked === 'false' && k['media-chat'].checked === 'true' && k['media-voice'].checked === 'false' && k['media-video'].checked === 'false' && k.ephemeral.checked === 'false' && k.private.checked === 'true', Fm && Object.entries(Fm.keys).map(([n, v]) => [n, v.checked]));
    check('"New people can read what came before" is there while Private is on, and off by itself', !!k.history && k.history.checked === 'false', Object.keys(k));
    check('the Private row says what leaving it unticked costs: nothing is sealed, anybody who can read the host\'s log can read it, and no chat can be written in it', !!Fm && /Without it nothing in the cluster is sealed: anybody who can read the host's log can read it, and no chat can be written in it\./.test(Fm.text), Fm && Fm.text);
    check('the words: the name hint, "Make cluster", "Cancel" and that the person will be asked once before anything is sent; the form asks nothing of its own', !!Fm && /3 to 32 letters, digits and hyphens\./.test(Fm.text) && k.make.text === 'Make cluster' && k.cancel.text === 'Cancel' && /You will be asked once before anything is sent\./.test(Fm.text) && !(await questionUp()), Fm && Fm.text);
    check('Make cluster is green with white words; the chosen pills are green and the others white', !!Fm && k.make.bg === GREEN && k.make.ink === WHITE && k['join-invite'].bg === GREEN && k['join-open'].bg === 'rgb(255, 255, 255)', Fm && [k.make, k['join-invite'], k['join-open']]);
    check('every pill is as wide as its words plus 28 px (hugging, not stretched)', !!Fm && Fm.pillWidths.length === 5 && Fm.pillWidths.every((q) => Math.abs(q.w - (q.text + 28)) <= 2), Fm && Fm.pillWidths);
    check('the controls share one column: the name box (its field sits 12 px inside it), the first pill of each row and every tick box start at the same x', !!Fm && Math.abs(k.name.x - 12 - k['join-invite'].x) <= 1 && Math.abs(k['join-invite'].x - k['media-chat'].x) <= 1 && Math.abs(k['join-invite'].x - k.ephemeral.x) <= 1 && Math.abs(k['join-invite'].x - k.private.x) <= 1, Fm && ['name', 'join-invite', 'media-chat', 'ephemeral', 'private'].map((n) => [n, k[n] && k[n].x]));
    await page.screenshot({ path: path.join(WORK, 'lmk-2-form.png') });

    // choices
    await click(page, await rectOfSel(frame, '[data-make=media-video]'), 'Voice and video');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys['media-video'] && x.keys['media-video'].checked === 'true' ? x : null; }, 10000);
    check('"Voice and video" is one choice with voice: choosing it turns Chat only and Voice off', !!Fm && Fm.keys['media-chat'].checked === 'false' && Fm.keys['media-voice'].checked === 'false' && Fm.keys['media-video'].checked === 'true', Fm && Object.entries(Fm.keys).map(([n, v]) => [n, v.checked]));
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.history ? x : null; }, 10000);
    check('Private is on from the start and holds open the sub-choice "New people can read what came before", off by itself', !!Fm && Fm.keys.private.checked === 'true' && Fm.keys.history.checked === 'false' && /Each person added later is given the earlier keys too\./.test(Fm.text), Fm && Fm.text);
    check('and the choice made before it is still on (the redraw keeps what was chosen)', !!Fm && Fm.keys['media-video'].checked === 'true');
    await click(page, await rectOfSel(frame, '[data-make=history]'), 'history');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.history && x.keys.history.checked === 'true' ? x : null; }, 10000);
    check('a press on the sub-choice turns it on, and its box is in the same column as the other tick boxes', !!Fm && Math.abs(Fm.keys.history.x - Fm.keys.private.x) <= 1, Fm && [Fm.keys.history.x, Fm.keys.private.x]);
    await click(page, await rectOfSel(frame, '[data-make=private]'), 'Private');
    Fm = await until(async () => { const x = await readForm(frame); return x && !x.keys.history ? x : null; }, 10000);
    check('unticking Private takes the sub-choice away', !!Fm && Fm.keys.private.checked === 'false');
    await click(page, await rectOfSel(frame, '[data-make=media-chat]'), 'Chat only');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys['media-chat'].checked === 'true' ? x : null; }, 10000);
    check('Chat only turns it back', !!Fm && Fm.keys['media-video'].checked === 'false');

    // refused in words, before any question
    await click(page, await rectOfSel(frame, '[data-make=make]'), 'Make cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.note ? x : null; }, 20000);
    check('Make with no name: the shell\'s sentence about names is said under the buttons, no question came and nothing was sent to the host', !!Fm && /3 to 32 letters/.test(Fm.keys.note.text) && !(await questionUp()) && outside.filter((x) => /^POST /.test(x)).length === posts0, Fm && Fm.keys.note);
    check('and the sentence is in the warning colour, not the colour of the hint', !!Fm && Fm.keys.note.ink !== Fm.keys.cancel.ink && Fm.keys.note.ink === 'rgb(138, 86, 10)', Fm && Fm.keys.note.ink);
    await click(page, await rectOfSel(frame, '[data-make=name]'), 'the name field');
    await page.keyboard.type('plaza', { delay: 40 });
    Fm = await until(async () => { const x = await readForm(frame); return x && !x.keys.note && /plaza/.test(x.keys.name.text) ? x : null; }, 10000);
    check('typing in the name field clears the sentence at once, and the typed name stands in the field', !!Fm, Fm && Fm.keys);
    await click(page, await rectOfSel(frame, '[data-make=make]'), 'Make cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.note ? x : null; }, 20000);
    check('a name the host already holds is refused in the shell\'s words, no question, nothing sent', !!Fm && /already has a constellation named plaza/.test(Fm.keys.note.text) && !(await questionUp()) && outside.filter((x) => /^POST /.test(x)).length === posts0, Fm && Fm.keys.note);
    check('after a refusal what was typed is still there', !!Fm && /plaza/.test(Fm.keys.name.text), Fm && Fm.keys.name);

    // Cancel, and a form that starts fresh
    await click(page, await rectOfSel(frame, '[data-make=cancel]'), 'Cancel');
    let P = await until(async () => { const x = await readPanel(frame); return x && !(await readForm(frame)) && x.cards.length === 0 && /No clusters yet/.test(x.text) ? x : null; }, 15000);
    check('Cancel closes the window, leaves the Clusters panel as it was (plaza has no clusters yet) and sends nothing', !!P && outside.filter((x) => /^POST /.test(x)).length === posts0, P && P.text);
    await click(page, await rectOfSel(frame, '[data-cluster-new]'), 'New cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.name ? x : null; }, 15000);
    check('opened again, the form is fresh: no name, no note, the safe choices, Private on again', !!Fm && Fm.keys.name.text === '' && !Fm.keys.note && Fm.keys['join-invite'].checked === 'true' && Fm.keys.private.checked === 'true', Fm && Fm.keys.name);

    // ---------------------------------------------------------------- making one, with a "No" first
    phase = 'G';
    await click(page, await rectOfSel(frame, '[data-make=name]'), 'the name field');
    await page.keyboard.type('Studio', { delay: 40 });
    await click(page, await rectOfSel(frame, '[data-make=join-open]'), 'Anyone in c/plaza');
    await click(page, await rectOfSel(frame, '[data-make=media-video]'), 'Voice and video');
    await click(page, await rectOfSel(frame, '[data-make=private]'), 'Private off (studio is meant to be a plain cluster)');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys['media-video'].checked === 'true' && x.keys['join-open'].checked === 'true' && x.keys.private.checked === 'false' ? x : null; }, 10000);
    check('the name typed before the choices is still in the field after they redrew the form', !!Fm && /Studio/.test(Fm.keys.name.text), Fm && Fm.keys.name);
    await page.screenshot({ path: path.join(WORK, 'lmk-3-filled.png') });
    // a taller window shows the lower half of the form (for the eye); a resize draws the form again, and what was typed and chosen must survive it
    await page.setViewportSize({ width: 1500, height: 1500 });
    await sleep(2500);
    Fm = await until(async () => { const x = await readForm(frame); return x && /Studio/.test(x.keys.name.text) && x.keys['media-video'].checked === 'true' && x.keys['join-open'].checked === 'true' && x.keys.private.checked === 'false' ? x : null; }, 20000);
    check('a resize of the browser window leaves the New cluster window with its name and choices', !!Fm, Fm && Fm.keys);
    await page.screenshot({ path: path.join(WORK, 'lmk-3b-filled-tall.png') });
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(2500);
    Fm = await until(async () => { const x = await readForm(frame); return x && /Studio/.test(x.keys.name.text) && x.keys['media-video'].checked === 'true' && x.keys.private.checked === 'false' ? x : null; }, 20000);
    check('and back at the first size they are still there', !!Fm, Fm && Fm.keys);
    await click(page, await rectOfSel(frame, '[data-make=make]'), 'Make cluster');
    const q1 = await ask(false);
    check('the shell\'s question names the cluster and its parent and says who may join, voice and video, and that it is not private', /Make the room .*\/c\/studio in .*\/c\/plaza\?/.test(q1.title) && /Anyone in plaza who has its address may join/.test(q1.text) && /voice and video/.test(q1.text) && /It is not private/.test(q1.text), q1);
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.note && /Not made: it was not confirmed\./.test(x.keys.note.text) ? x : null; }, 20000);
    check('a "No" shows the shell\'s sentence, keeps what was typed and chosen, and sends nothing: the host holds no studio', !!Fm && /Studio/.test(Fm.keys.name.text) && Fm.keys['media-video'].checked === 'true' && Fm.keys['join-open'].checked === 'true' && Fm.keys.private.checked === 'false' && POSTS('studio') === 0 && !(await exists('studio')), Fm && Fm.keys);
    check('the button is back to "Make cluster" after the answer', !!Fm && Fm.keys.make.text === 'Make cluster', Fm && Fm.keys.make);
    await sleep(10500);        // the shell does not ask again for ten seconds after a "No"
    { const r = await rectOfSel(frame, '[data-make=make]'); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2, { clickCount: 2 }); }        // two presses in a row: the second reaches the form before the shell's question is up
    await waitQuestion();
    await sleep(600);
    const during = await readForm(frame);
    check('while the shell\'s question is open the button reads "Making…" and a second press does not ask a second question', !!during && during.keys.make.text === 'Making…', during && during.keys.make);
    check('a quick double press made ONE request: the form shows no sentence about another question waiting', !!during && !during.keys.note, during && during.keys.note);
    await click(page, await rectOfSel(frame, '[data-make=make]'), 'Making…').catch(() => {});
    const q2 = await page.evaluate(() => document.querySelector('#keo-confirm .title').textContent);
    check('(the same question is still the one on screen)', q2 === q1.title, q2);
    await page.click('#keo-confirm button[data-ans="yes"]');
    P = await until(async () => { const x = await readPanel(frame); return x && !(await readForm(frame)) && x.cards.some((c) => c.name === 'studio') ? x : null; }, 60000);
    if (!P) { note('after Yes: ' + JSON.stringify(await readPanel(frame)).slice(0, 800) + ' / ' + JSON.stringify(await readForm(frame)).slice(0, 600)); }
    const studio = P && P.cards.find((c) => c.name === 'studio');
    check('a "Yes" makes it: the grid is back, says "Made studio." and shows the new card, named in lower case though it was typed in capitals', !!P && /Made studio\./.test(P.text) && !!studio, P && P.text);
    check('the card says what was chosen: voice and video, anyone can join, one person', !!studio && eq(studio.glyphs.slice().sort(), ['headset', 'videocam']) && studio.words.indexOf('Anyone can join') >= 0 && studio.words.indexOf('1 person') >= 0, studio);
    check('the host holds it, from exactly one event, and the question went with it', (await exists('studio')) && POSTS('studio') === 1, [POSTS('studio')]);
    const rs = await keoCall(frame, 'cx.room', { address: addr('studio') });
    check('the shell reads the settings back as chosen: a room of plaza, open, voice and video on, chat kept, not private', rs.ok && rs.r.parent === 'plaza' && rs.r.join === 'open' && rs.r.voice === true && rs.r.video === true && rs.r.ephemeral === false && rs.r.sealed === false, rs);
    check('the sentence of the "No" is gone from the grid and no question is left on screen', !!P && !/Not made/.test(P.text) && !(await questionUp()));
    await page.screenshot({ path: path.join(WORK, 'lmk-4-made.png') });

    // ---------------------------------------------------------------- a private cluster of a plain constellation
    phase = 'H';
    await click(page, await rectOfSel(frame, '[data-cluster-new]'), 'New cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.name ? x : null; }, 15000);
    check('the line "Made studio." is gone from the panel while the window is open, and the window is fresh', !!Fm && !/Made studio/.test((await readPanel(frame)).text) && Fm.keys.name.text === '');
    await click(page, await rectOfSel(frame, '[data-make=name]'), 'the name field');
    await page.keyboard.type('hush', { delay: 40 });
    await until(async () => { const x = await readForm(frame); return x && x.keys.history ? x : null; }, 10000);
    await click(page, await rectOfSel(frame, '[data-make=history]'), 'history');
    await until(async () => { const x = await readForm(frame); return x && x.keys.history.checked === 'true' ? x : null; }, 10000);
    await click(page, await rectOfSel(frame, '[data-make=private]'), 'Private off');
    await until(async () => { const x = await readForm(frame); return x && !x.keys.history ? x : null; }, 10000);
    await click(page, await rectOfSel(frame, '[data-make=private]'), 'Private on again');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.history ? x : null; }, 10000);
    check('unticking Private takes the past-shared choice with it: ticking Private again finds it off', !!Fm && Fm.keys.history.checked === 'false', Fm && Fm.keys.history);
    await click(page, await rectOfSel(frame, '[data-make=history]'), 'history again');
    await click(page, await rectOfSel(frame, '[data-make=ephemeral]'), 'Chat is not kept');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.history.checked === 'true' && x.keys.ephemeral.checked === 'true' ? x : null; }, 10000);
    check('Private, the past shared and "Chat is not kept" are on, and the name typed first is still there', !!Fm && /hush/.test(Fm.keys.name.text), Fm && Fm.keys);
    const before = outside.length;
    await click(page, await rectOfSel(frame, '[data-make=make]'), 'Make cluster');
    const q3 = await ask(true);
    check('the question says it is private, that the first key is made now, that people who join later can read what came before, and that chat is not kept', /It is private/.test(q3.text) && /first key/.test(q3.text) && /can read what was posted before/.test(q3.text) && /chat is not kept/.test(q3.text) && /Make the room .*\/c\/hush in/.test(q3.title), q3);
    P = await until(async () => { const x = await readPanel(frame); return x && !(await readForm(frame)) && x.cards.some((c) => c.name === 'hush') ? x : null; }, 60000);
    const hush = P && P.cards.find((c) => c.name === 'hush');
    check('"Made hush." and its card, with the lock and the "chat not kept" glyphs, is found with the private list asked as oneself and no question', !!P && /Made hush\./.test(P.text) && !!hush && hush.glyphs.indexOf('lock') >= 0 && hush.glyphs.indexOf('auto_delete') >= 0 && !(await questionUp()), P && [P.text, P.cards]);
    check('the host took two events for it (the cluster and its first key) and the studio card is still there beside it', POSTS('hush') === 2 && P.cards.some((c) => c.name === 'studio'), [POSTS('hush'), P && P.cards.map((c) => c.name)]);
    const rh = await keoCall(frame, 'cx.room', { address: addr('hush') });
    check('the shell reads it back: private, chat not kept, a room of plaza, by invitation', rh.ok && rh.r.sealed === true && rh.r.ephemeral === true && rh.r.parent === 'plaza' && rh.r.join === 'invite' && rh.r.voice === false, rh);
    check('what went out to the host was plain GETs, the two events of the new cluster and the one signed read of the list (asked as oneself); no other write', outside.slice(before).every((x) => /^GET /.test(x) || (/^POST /.test(x) && /\/c\/hush\/events$/.test(x)) || (/^POST /.test(x) && /\/c\/plaza\/rooms\?/.test(x))) && outside.slice(before).filter((x) => /\/c\/plaza\/rooms\?/.test(x) && /^POST /.test(x)).length === 1, outside.slice(before).filter((x) => !/^GET /.test(x)));
    await page.screenshot({ path: path.join(WORK, 'lmk-5-private.png') });

    // ---------------------------------------------------------------- a cluster made with the form left alone is private
    await click(page, await rectOfSel(frame, '[data-cluster-new]'), 'New cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.name ? x : null; }, 15000);
    await click(page, await rectOfSel(frame, '[data-make=name]'), 'the name field');
    await page.keyboard.type('quiet', { delay: 40 });
    await click(page, await rectOfSel(frame, '[data-make=make]'), 'Make cluster');
    const q5 = await ask(true);
    check('a cluster made by typing a name and pressing Make, touching nothing else, is private: the question says so and that its first key is made now', /Make the room .*\/c\/quiet in .*\/c\/plaza\?/.test(q5.title) && /It is private/.test(q5.text) && /first key/.test(q5.text) && !/It is not private/.test(q5.text), q5);
    P = await until(async () => { const x = await readPanel(frame); return x && !(await readForm(frame)) && x.cards.some((c) => c.name === 'quiet') ? x : null; }, 60000);
    const quiet = P && P.cards.find((c) => c.name === 'quiet');
    const rq = await keoCall(frame, 'cx.room', { address: addr('quiet') });
    check('the shell reads it back: private, by invitation, chat only, chat kept, a room of plaza', rq.ok && rq.r.sealed === true && rq.r.join === 'invite' && rq.r.voice === false && rq.r.video === false && rq.r.ephemeral === false && rq.r.parent === 'plaza', rq);
    check('the host took two events for it (the cluster and its first key) and its card shows the lock', POSTS('quiet') === 2 && !!quiet && quiet.glyphs.indexOf('lock') >= 0, [POSTS('quiet'), quiet]);

    // ---------------------------------------------------------------- a cluster has no New cluster button of its own
    phase = 'I';
    S = await openLounge('studio');
    check('in the lounge of a cluster (a room) there is no "New cluster": a cluster cannot hold clusters', !!S && S.space.room === true && !S.p.newBtn, S && [S.space, S.p.newBtn]);

    // ---------------------------------------------------------------- a private constellation: Private is on and locked; Enter makes it
    phase = 'J';
    S = await openLounge('vault');
    await click(page, await rectOfSel(frame, '[data-cluster-new]'), 'New cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.name ? x : null; }, 15000);
    check('in a private constellation Private is on, says why, and has a history sub-choice', !!Fm && Fm.keys.private.checked === 'true' && /Yes, like c\/vault/.test(Fm.text) && !!Fm.keys.history && Fm.keys.history.checked === 'false', Fm && Fm.keys.private);
    await click(page, await rectOfSel(frame, '[data-make=private]'), 'Private');
    await sleep(500);
    Fm = await readForm(frame);
    check('a press on the locked choice changes nothing', !!Fm && Fm.keys.private.checked === 'true' && Fm.keys.private.disabled === true && !!Fm.keys.history);
    await click(page, await rectOfSel(frame, '[data-make=media-voice]'), 'Voice');
    await click(page, await rectOfSel(frame, '[data-make=name]'), 'the name field');
    await page.keyboard.type('vault-two', { delay: 40 });
    await page.keyboard.press('Enter');
    const q4 = await ask(true);
    check('Enter in the name field makes it: the same question, private, with the first key', /Make the room .*\/c\/vault-two in .*\/c\/vault\?/.test(q4.title) && /It is private/.test(q4.text) && /cannot\) read|cannot read what was posted before/.test(q4.text), q4);
    P = await until(async () => { const x = await readPanel(frame); return x && !(await readForm(frame)) && x.cards.some((c) => c.name === 'vault-two') ? x : null; }, 60000);
    const rv = await keoCall(frame, 'cx.room', { address: addr('vault-two') });
    check('a voice-only choice is made with voice on and video OFF', rv.ok && rv.r.voice === true && rv.r.video === false, rv);
    check('the new private cluster of the private constellation is in the grid with its lock, and the sentence says it was made', !!P && /Made vault-two\./.test(P.text) && P.cards.find((c) => c.name === 'vault-two').glyphs.indexOf('lock') >= 0, P && P.text);

    // ---------------------------------------------------------------- a narrow window
    phase = 'K';
    S = await openLounge('plaza');
    await page.setViewportSize({ width: 700, height: 800 });
    // the lounge lays itself out again a moment after the window changes (it waits out a resize drag): measure once two readings 700 ms apart agree
    let prevKey = null;
    P = await until(async () => { const x = await readPanel(frame); if (!x || x.panel.w >= 330 || !x.newBtn || !x.askRect || x.cards.length < 1) { prevKey = null; return null; } const key = JSON.stringify([x.panel, x.newBtn, x.askRect]); if (key === prevKey) return x; prevKey = key; await sleep(700); return null; }, 30000);
    if (!P) { P = await readPanel(frame); note('narrow panel: ' + JSON.stringify(P && [P.panel, P.newBtn, P.askRect])); }
    check('in a narrow window the New cluster button and the private-clusters button are both inside the panel and do not overlap', !!P && !!P.newBtn && !!P.askRect && P.newBtn.x >= P.panel.x - 0.5 && P.newBtn.right <= P.panel.x + P.panel.w + 0.5 && P.askRect.right <= P.panel.x + P.panel.w + 0.5 &&
      (P.newBtn.right <= P.askRect.x + 0.5 || P.askRect.right <= P.newBtn.x + 0.5 || P.newBtn.y + P.newBtn.h <= P.askRect.y + 0.5 || P.askRect.y + P.askRect.h <= P.newBtn.y + 0.5), P && [P.panel, P.newBtn, P.askRect]);
    await page.screenshot({ path: path.join(WORK, 'lmk-6-narrow-grid.png') });
    await click(page, await rectOfSel(frame, '[data-cluster-new]'), 'New cluster');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.name ? x : null; }, 15000);
    await click(page, await rectOfSel(frame, '[data-make=media-video]'), 'Voice and video');
    Fm = await until(async () => { const x = await readForm(frame); return x && x.keys.history && x.keys['media-video'].checked === 'true' ? x : null; }, 10000);
    P = await readPanel(frame);
    check('the whole window is on screen in a 700 px wide browser window, whatever the choices (every control inside it)', !!Fm && Fm.card.x >= -0.5 && Fm.card.right <= Fm.vw + 0.5 && Fm.card.y >= -0.5 && Fm.card.bottom <= Fm.vh + 0.5 && Object.values(Fm.keys).every((v) => v.x >= Fm.card.x - 0.5 && v.right <= Fm.card.right + 0.5 && v.y >= Fm.card.y - 0.5 && v.y + v.h <= Fm.card.bottom + 0.5), Fm && [Fm.card, Fm.vw, Fm.vh]);
    const keys = Object.values(Fm ? Fm.keys : {}).filter((v) => v.w > 0);
    const clash = [];
    keys.forEach((a, i) => keys.forEach((b, j) => { if (j > i && !(a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5)) clash.push([a.text, b.text]); }));
    check('and no two controls overlap', clash.length === 0, clash);
    await page.screenshot({ path: path.join(WORK, 'lmk-7-narrow-form.png') });
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(1500);

    phase = 'L';
    const worldErrors = errors.filter((e) => !/youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    check('no page error was raised', worldErrors.length === 0, worldErrors);
    check('the world frame never asked a host for anything', worldSide.filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide, hostShaped]);
    check('the page asked nothing outside the package but the hosts the test started', outside.every((x) => x.includes(origin) || x.includes('//' + registrar.host)), outside.filter((x) => !x.includes(origin) && !x.includes('//' + registrar.host)));
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) { try { await (h.close ? h.close() : h.stop && h.stop()); } catch (e) { /* closing */ } }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('TEST CRASHED ' + (e && e.stack || e)); process.exit(1); });
