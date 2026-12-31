// ARCHIVING AND RESTORING A CLUSTER in the lounge read on this device (kernel ClusterSettingsDialog's red Danger zone tab, ConstellationLounge's folded "Archived (n)" row and an
// archived cluster's page, LocalIdentity cxArchive over the shell's cx.archive), by REAL clicks, against REAL keo-server hosts started by this test (the host's own code, from the
// sibling repository) and a virtual authenticator. The shell's side of the op is tests/keo-cxarchive-wire-test.js; the rules are keo-server tests/room-archive.test.js.
//
// What it shows: the settings window has a third tab, "Danger zone", a RED pill (red fill with white words when shown, white with a red ring and red words when not); it holds
// "Archive this cluster" with a button whose words are red, and "There is no permanent delete"; the footer has Close and no Save. A "No" to the shell's question changes nothing
// and says so in the window; a "Yes" closes the window, the card leaves the grid, the line "Archived studio." is shown above it and the folded row "Archived (1)" appears; opened,
// it lists the cluster with a green Restore; a press on the row opens its page (amber sentence, no Join call, a Restore cluster button) and "All clusters" returns; Restore from the
// page and from the row each ask the shell (a "No" says so and keeps the row), a "Yes" puts the card back and the host no longer says archived. The settings window of an archived
// cluster (opened by the same code the gear calls) dims Looks and Rules with the sentence that says why, has Save off and offers a green Restore cluster in its Danger zone.
// No request outside the package and the test's hosts, none from the world frame, no page error.
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-archive-ui-test.js <repo root> <package folder, built with the kernel changes> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. The run waits the shell's ten seconds out twice, after a "No".
// NOT shown: a real authenticator, a headed run, a private cluster archived without its key (the shell's side: tests/keo-cxarchive-wire-test.js), a call already running when a
// cluster is archived (the host only refuses new tickets), a narrow window, a list with more than a few archived clusters, a person who is not an owner or an admin (they are never
// shown the row: the host does not list archived clusters to them, tested in keo-server).
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-archive-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
  check('the package\'s kernel files hold the window, the lounge\'s gear that opens it and the wrapper of the shell\'s op', /lively\.identity\.ClusterSettingsDialog/.test(K('ClusterSettingsDialog.js')) && /ClusterSettingsDialog/.test(K('ConstellationLounge.js')) && /cxArchive/.test(K('LocalIdentity.js')) && /Danger zone/.test(K('ClusterSettingsDialog.js')) && /data-cluster-archived-toggle/.test(K('ConstellationLounge.js')));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'arc-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 1150 },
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
    const Hh = await start({ dataDir: path.join(WORK, 'arc-a-' + process.pid), dev: true, port: 0 }); toClose.push(Hh);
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
    p1 = keoCall(frame, 'cx.makeroom', { parent: addr('plaza'), name: 'annex', join: 'invite' }); await ask(true); r = await p1;
    check('(setup) the page makes a second cluster, annex, that stays in the grid while studio is archived', r.ok, r);

    // ---------------------------------------------------------------- the red tab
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
    const RED = 'rgb(200, 55, 45)', RED_INK = 'rgb(155, 44, 32)';
    const postsOf = () => outside.filter((x) => /^POST /.test(x) && /\/events$/.test(x)).length;      // event posts only: a signed list read is a POST too
    const waitPanel = (pred, ms) => until(async () => { const p = await readPanel(frame); return p && !/Looking for clusters/.test(p.text) && pred(p) ? p : null; }, ms || 30000);
    const archivedBits = (fr) => fr.evaluate(() => {
      const t = document.querySelector('[data-cluster-archived-toggle]');
      const rows = Array.from(document.querySelectorAll('[data-cluster-archived]')).map((n) => { const b = n.getBoundingClientRect(), r = n.querySelector('[data-cluster-restore]'), rb = r ? r.getBoundingClientRect() : null; return { name: n.getAttribute('data-cluster-archived'), text: n.innerText.split('\n').map((s) => s.trim()).filter(Boolean), x: b.x, y: b.y, w: b.width, h: b.height, restore: rb ? { x: rb.x, y: rb.y, w: rb.width, h: rb.height, text: r.innerText.trim(), bg: getComputedStyle(r).backgroundColor } : null }; });
      return { toggle: t ? { text: t.innerText.trim(), expanded: t.getAttribute('aria-expanded') } : null, rows };
    });

    let S = await openLounge('plaza', 1);
    const studio0 = S && S.p.cards.find((c) => c.name === 'studio');
    check('(setup) the lounge of plaza shows studio with a gear and no Archived row yet', !!studio0 && !!studio0.gear && !(await archivedBits(frame)).toggle, studio0);
    await click(page, await rectOfSel(frame, '[data-cluster-gear="studio"]'), 'the gear of studio');
    let W = await until(async () => { const x = await readSet(frame); return x && x.keys.title && x.keys['tab-looks'] ? x : null; }, 30000);
    check('the window has THREE tabs, Looks, Rules and Danger zone, in one row', !!W && !!W.keys['tab-danger'] && Math.abs(W.keys['tab-danger'].w - 124) <= 1 && Math.abs(W.keys['tab-danger'].y - W.keys['tab-looks'].y) <= 1 && W.keys['tab-danger'].x > W.keys['tab-rules'].right && W.keys['tab-danger'].text === 'Danger zone', W && W.keys['tab-danger']);
    check('the Danger zone pill is RED when it is not the one shown: white with a red ring and red words', !!W && W.keys['tab-danger'].selected === 'false' && W.keys['tab-danger'].bg === WHITE && W.keys['tab-danger'].ink === RED_INK && /200|227, 163, 158|e3a39e/i.test(W.keys['tab-danger'].ring), W && W.keys['tab-danger']);
    const looksH = W && W.card.h;
    await click(page, await rectOfSel(frame, '[data-cset=tab-danger]'), 'the Danger zone tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.archive ? x : null; }, 10000);
    check('the Danger zone tab shown is a red pill with white words, and the other two are white', !!W && W.keys['tab-danger'].selected === 'true' && W.keys['tab-danger'].bg === RED && W.keys['tab-danger'].ink === WHITE && W.keys['tab-looks'].bg === WHITE && W.keys['tab-rules'].bg === WHITE, W && [W.keys['tab-danger'], W.keys['tab-looks']]);
    check('it offers to archive the cluster, saying what that does, and says there is no permanent delete', !!W && /Archive this cluster/.test(W.text) && /leaves the cluster list and becomes read-only/.test(W.text) && /Nothing is deleted/.test(W.text) && /an owner or an admin can restore it/.test(W.text) && /There is no permanent delete/.test(W.text), W && W.text);
    check('the Archive button is a quiet one with RED words, not green', !!W && W.keys.archive.text === 'Archive cluster' && W.keys.archive.ink === RED_INK && W.keys.archive.bg === WHITE, W && W.keys.archive);
    check('nothing here needs Save: the footer has a Close button and no Save, and says so', !!W && !W.keys.save && !!W.keys.close && W.keys.close.text === 'Close' && /Nothing on this tab needs Save\./.test(W.text), W && Object.keys(W.keys));
    check('the window is as high on the Danger zone as on Looks, or shorter, and wholly on screen', !!W && W.card.h <= looksH + 1 && W.card.right <= W.vw && W.card.bottom <= W.vh, W && [W.card.h, looksH]);
    check('opening the tab asked no question and sent nothing', !(await questionUp()));
    await page.screenshot({ path: path.join(WORK, 'arc-1-danger.png') });

    // ---------------------------------------------------------------- archive: a "No", then a "Yes"
    phase = 'F';
    const posts0 = postsOf();
    await click(page, await rectOfSel(frame, '[data-cset=archive]'), 'Archive cluster');
    const q1 = await ask(false);
    check('the shell\'s question names the room and says it leaves the list, becomes read-only and nothing is deleted', /Archive the room .*\/c\/studio\?/.test(q1.title) && /leaves the list of rooms of .*plaza/.test(q1.text) && /read-only/.test(q1.text) && /Nothing is deleted/.test(q1.text) && /an owner or an admin can restore it/.test(q1.text), q1);
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.note && /Not archived: it was not confirmed\./.test(x.keys.note.text) ? x : null; }, 20000);
    check('a "No" says so in the window, keeps it open on the Danger zone and sends nothing', !!W && W.keys.archive.text === 'Archive cluster' && postsOf() === posts0 && W.keys['tab-danger'].selected === 'true', W && W.keys.note);
    const sNo = await summary('studio');
    check('the host does not say studio is archived', !!sNo && sNo.archived === undefined, sNo);
    await sleep(10500);        // the shell does not ask again for ten seconds after a "No"
    await click(page, await rectOfSel(frame, '[data-cset=archive]'), 'Archive cluster');
    await waitQuestion();
    const busy = await readSet(frame);
    check('while the question is open the button reads "Archiving…" and takes no press', !!busy && busy.keys.archive.text === 'Archiving…', busy && busy.keys.archive);
    await page.click('#keo-confirm button[data-ans="yes"]');
    const gone = await until(async () => { const x = await readSet(frame); return x === null ? true : null; }, 30000);
    check('after a "Yes" the window closes', gone === true);
    let P = await waitPanel((p) => !p.cards.some((c) => c.name === 'studio') && /Archived \(1\)/.test(p.text), 40000);
    check('the card leaves the grid, the line "Archived studio." is shown and the folded row "Archived (1)" is under it', !!P && /Archived studio\./.test(P.text) && !P.cards.some((c) => c.name === 'studio'), P && P.text);
    const sYes = await summary('studio');
    check('the host says studio is archived and one event was sent', !!sYes && sYes.archived === true && postsOf() === posts0 + 1, [sYes, postsOf() - posts0]);
    check('the plain list of the host no longer holds studio', await (async () => { const r = await fetch(origin + '/c/plaza/rooms'); const j = await r.json(); return !(j.entries || []).some((e) => e.name === 'studio'); })());
    check('the other cluster, annex, stays in the grid and the folded row sits BELOW the grid\'s last card', !!P && P.cards.some((c) => c.name === 'annex') && await (async () => { const t = await rectOfSel(frame, '[data-cluster-archived-toggle]'), c = await rectOfSel(frame, '.lounge-cluster-card[data-cluster="annex"]'); return !!t && !!c && t.y >= c.y + c.h; })(), P && P.text);
    let A = await archivedBits(frame);
    check('the row is folded: its heading reads "Archived (1)" and no cluster is listed under it', !!A.toggle && /Archived \(1\)/.test(A.toggle.text) && A.toggle.expanded === 'false' && A.rows.length === 0, A);
    await page.screenshot({ path: path.join(WORK, 'arc-2-folded.png') });

    // ---------------------------------------------------------------- the row, the page
    phase = 'G';
    await sleep(1500);      // the cards' looks arrive after the list and move what is under them
    await click(page, await rectOfSel(frame, '[data-cluster-archived-toggle]'), 'the Archived heading');
    A = await until(async () => { const a = await archivedBits(frame); return a.rows.length ? a : null; }, 10000);
    check('opening it lists studio with its people and a green Restore button inside the row', !!A && A.toggle.expanded === 'true' && A.rows[0].name === 'studio' && /1 person/.test(A.rows[0].text.join(' ')) && !!A.rows[0].restore && A.rows[0].restore.text === 'Restore' && A.rows[0].restore.bg === SAVE_GREEN
      && A.rows[0].restore.x >= A.rows[0].x && A.rows[0].restore.x + A.rows[0].restore.w <= A.rows[0].x + A.rows[0].w, A);
    P = await readPanel(frame);
    check('the panel says archived clusters are read-only and listed to their owners and admins only', !!P && /read-only and are listed to their owners and admins only/.test(P.text), P && P.text);
    await page.screenshot({ path: path.join(WORK, 'arc-3-row.png') });
    const rowRect = await rectOfSel(frame, '[data-cluster-archived="studio"]');
    await page.mouse.click(rowRect.x + 30, rowRect.y + rowRect.h / 2);
    P = await until(async () => { const p = await readPanel(frame); return p && /This cluster is archived\./.test(p.text) ? p : null; }, 30000);
    check('a press on the row (not on Restore) opens the cluster\'s page with the amber sentence', !!P && /This cluster is archived\. It is read-only: nobody can post, join or call in it, and it is not on the cluster list\. What was written before stays as it was\./.test(P.text), P && P.text);
    check('the page offers a Restore cluster button and no Join and no Join call', !!P && /Restore cluster/.test(P.text) && !/Join call/.test(P.text) && !/\nJoin\n/.test(P.text) && !/You are in this cluster/.test(P.text), P && P.text);
    await page.screenshot({ path: path.join(WORK, 'arc-4-page.png') });

    // ---------------------------------------------------------------- restore from the page
    phase = 'H';
    const posts1 = postsOf();
    await sleep(1500);      // the cards' looks arrive after the list and move what is under them
    await click(page, await rectOfSel(frame, '[data-cluster-restore="studio"]'), 'Restore cluster');
    const q2 = await ask(true);
    check('the shell\'s question says it restores the room, puts it back on the list and lets people post, join and call again', /Restore the room .*\/c\/studio\?/.test(q2.title) && /comes back on the list of rooms of/.test(q2.text) && /post, join and call in it again/.test(q2.text), q2);
    P = await waitPanel((p) => p.cards.some((c) => c.name === 'studio') && /Restored studio\./.test(p.text), 40000);
    check('a "Yes" leaves the page, the card is back in the grid and "Restored studio." is shown', !!P && !/This cluster is archived\./.test(P.text), P && P.text);
    A = await archivedBits(frame);
    check('the Archived row is gone and the host no longer says archived', !A.toggle && (await summary('studio')).archived === undefined && postsOf() === posts1 + 1, [A, postsOf() - posts1]);

    // ---------------------------------------------------------------- restore from the row, a "No" then a "Yes"
    phase = 'I';
    await click(page, await until(() => rectOfSel(frame, '[data-cluster-gear="studio"]'), 30000), 'the gear of studio');      // its look is read again after a restore
    await until(async () => { const x = await readSet(frame); return x && x.keys['tab-danger'] ? x : null; }, 30000);
    await click(page, await rectOfSel(frame, '[data-cset=tab-danger]'), 'the Danger zone tab');
    await until(async () => { const x = await readSet(frame); return x && x.keys.archive ? x : null; }, 10000);
    await click(page, await rectOfSel(frame, '[data-cset=archive]'), 'Archive cluster');
    await ask(true);
    P = await waitPanel((p) => !p.cards.some((c) => c.name === 'studio') && /Archived \(1\)/.test(p.text), 40000);
    check('(setup) archived again through the window', !!P && (await summary('studio')).archived === true, P && P.text);
    A = await archivedBits(frame);
    check('the Archived row stays open from the last time it was opened (the choice is kept while the lounge is open)', !!A.toggle && A.toggle.expanded === 'true', A);
    A = await until(async () => { const a = await archivedBits(frame); return a.rows.length ? a : null; }, 10000);
    const posts2 = postsOf();
    await sleep(1500);      // the cards' looks arrive after the list and move what is under them
    const rr0 = await until(() => rectOfSel(frame, '[data-cluster-restore="studio"]'), 15000);
    await click(page, rr0, 'Restore on the row');
    if (!(await until(() => questionUp(), 5000))) { note('DIAG no question after the press on Restore; rect ' + JSON.stringify(rr0) + '; panel: ' + JSON.stringify(((await readPanel(frame)) || {}).text)); await page.screenshot({ path: path.join(WORK, 'arc-diag.png') }); }
    const q3 = await ask(false);
    P = await until(async () => { const p = await readPanel(frame); return p && /Not restored: it was not confirmed\./.test(p.text) ? p : null; }, 20000);
    A = await archivedBits(frame);
    check('a "No" on the row says "Not restored: it was not confirmed." under the heading, keeps the row and sends nothing', !!P && /Restore the room/.test(q3.title) && A.rows.length === 1 && postsOf() === posts2 && (await summary('studio')).archived === true, [A, P && P.text]);
    await sleep(10500);
    await sleep(1500);      // the cards' looks arrive after the list and move what is under them
    await click(page, await until(() => rectOfSel(frame, '[data-cluster-restore="studio"]'), 15000), 'Restore on the row');
    await ask(true);
    P = await waitPanel((p) => p.cards.some((c) => c.name === 'studio') && /Restored studio\./.test(p.text), 40000);
    check('a "Yes" on the row puts the card back and the host holds the restore', !!P && (await summary('studio')).archived === undefined && postsOf() === posts2 + 1, P && P.text);

    // ---------------------------------------------------------------- the window of an archived cluster
    phase = 'J';
    await click(page, await until(() => rectOfSel(frame, '[data-cluster-gear="studio"]'), 30000), 'the gear of studio');      // its look is read again after a restore
    await until(async () => { const x = await readSet(frame); return x && x.keys['tab-danger'] ? x : null; }, 30000);
    await click(page, await rectOfSel(frame, '[data-cset=tab-danger]'), 'the Danger zone tab');
    await until(async () => { const x = await readSet(frame); return x && x.keys.archive ? x : null; }, 10000);
    await click(page, await rectOfSel(frame, '[data-cset=archive]'), 'Archive cluster');
    await ask(true);
    await waitPanel((p) => !p.cards.some((c) => c.name === 'studio') && /Archived \(1\)/.test(p.text), 40000);
    // the grid has no gear for an archived cluster, so the window is opened by the call the gear makes, with a callback of the test's own (the lounge's wiring of it is the Danger zone phase above)
    await frame.evaluate((a) => new Promise((res) => lively.require('lively.identity.ClusterSettingsDialog').toRun(() => { window.__changed = null; lively.identity.ClusterSettingsDialog.open({ address: a, name: 'studio', onChanged: (r) => { window.__changed = r; } }); res(); })), addr('studio'));
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.title && x.keys['tab-danger'] ? x : null; }, 30000);
    check('the Looks tab of an archived cluster is dimmed and takes no press, with the sentence that says why', !!W && !!W.dimmed && W.dimmed.opacity === '0.45' && W.dimmed.events === 'none' && /Restore this cluster to change its settings\./.test(W.text), W && [W.dimmed, W.text]);
    check('Save is off ("Nothing can be saved while the cluster is archived.")', !!W && W.keys.save.disabled === true && /Nothing can be saved while the cluster is archived\./.test(W.text), W && W.keys.save);
    await click(page, await rectOfSel(frame, '[data-cset=tab-rules]'), 'the Rules tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys['media-chat'] ? x : null; }, 10000);
    check('Rules is dimmed too', !!W && !!W.dimmed && W.dimmed.opacity === '0.45', W && W.dimmed);
    await click(page, await rectOfSel(frame, '[data-cset=tab-danger]'), 'the Danger zone tab');
    W = await until(async () => { const x = await readSet(frame); return x && x.keys.restore ? x : null; }, 10000);
    check('the Danger zone is not dimmed and offers a GREEN "Restore cluster", no Archive button', !!W && !W.dimmed && W.keys.restore.text === 'Restore cluster' && W.keys.restore.bg === SAVE_GREEN && !W.keys.archive && /Restore this cluster/.test(W.text) && /This cluster is archived\./.test(W.text), W && [W.keys, W.text]);
    await page.screenshot({ path: path.join(WORK, 'arc-5-archived-window.png') });
    await click(page, await rectOfSel(frame, '[data-cset=restore]'), 'Restore cluster');
    await ask(true);
    const gone2 = await until(async () => { const x = await readSet(frame); return x === null ? true : null; }, 30000);
    const changed = await frame.evaluate(() => window.__changed);
    check('a "Yes" restores it from the window: the window closes, onChanged is told { archived: false } and the host holds the restore', gone2 === true && !!changed && changed.archived === false && (await summary('studio')).archived === undefined, [changed, await summary('studio')]);
    S = await openLounge('plaza', 1);
    check('the lounge opened again lists studio in the grid and has no Archived row', !!S && S.p.cards.some((c) => c.name === 'studio') && !(await archivedBits(frame)).toggle, S && S.p.text);

    // ---------------------------------------------------------------- nothing left in the grid
    phase = 'K';
    S = await openLounge('plaza', 2);
    const askAll = async (addrOf, archived) => { const pp = keoCall(frame, 'cx.archive', { address: addr(addrOf), archived }); await ask(true); return pp; };
    r = await askAll('studio', true); const rA = await askAll('annex', true);
    check('(setup) both clusters archived through the shell', r.ok && rA.ok, [r, rA]);
    S = await openLounge('plaza', 0);
    P = await readPanel(frame);
    check('a lounge opened afresh reads the plain list, which holds no archived cluster: it says "No clusters yet." and has no Archived row until the person asks the host as themselves', !!P && /No clusters yet\./.test(P.text) && !(await archivedBits(frame)).toggle, P && P.text);
    check('(setup) the button "Show my private clusters" is pressed', await showPrivate(page, frame) === true);
    P = await waitPanel((p) => p.cards.length === 0 && /Archived \(2\)/.test(p.text), 40000);
    check('with every cluster archived the grid is empty, says so, and the folded row still lists both (annex and studio)', !!P && /No clusters are on the list right now\./.test(P.text) && !/Looking for clusters/.test(P.text), P && P.text);
    await page.screenshot({ path: path.join(WORK, 'arc-6-all-archived.png') });
    A = await archivedBits(frame);
    if (A.toggle && A.toggle.expanded === 'false') { await sleep(1500);      // the cards' looks arrive after the list and move what is under them
    await click(page, await rectOfSel(frame, '[data-cluster-archived-toggle]'), 'the Archived heading'); A = await until(async () => { const a = await archivedBits(frame); return a.rows.length ? a : null; }, 10000); }
    check('...and when it is opened both rows are there with a Restore each', !!A && A.rows.length === 2 && eq(A.rows.map((x) => x.name).sort(), ['annex', 'studio']) && A.rows.every((x) => !!x.restore), A);
    r = await askAll('studio', false); const rB = await askAll('annex', false);
    check('(cleanup) both restored through the shell', r.ok && rB.ok, [r, rB]);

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
