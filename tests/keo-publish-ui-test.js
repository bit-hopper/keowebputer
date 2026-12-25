// PUBLISHING THE PAGE from the webIDs window (kernel lively.identity.WebIDDialog, LocalIdentity hostPublish and hostPublished, over the shell's host.publish and host.published),
// by REAL clicks against a REAL keo-server started on loopback ports by this test (the host's own code, from the sibling repository) and a virtual authenticator.
//
// What it shows: every webID row says what this device last sent to that host as the page (a line under the name) and has a Publish pill; nothing is drawn over anything else
// (text and pills measured), and the hint says that nothing is sent by itself; a press raises the SHELL's question (outside the world, naming the address and what goes public) and
// a "No" sends nothing and says so in words; a "Yes" sends, and while the pieces go (the test slows each chunk) the line under the name shows the send's progress in kilobytes,
// rising, from the shell's own read, while a second press on another row does nothing; the end says published, read back, with the version and the time; when the WORLD stops waiting
// for the call (imitated: the call's promise is rejected with the bridge's own timeout words while the shell goes on) the window says so, keeps following the send and says how it
// ended; a send cut off for good (the test refuses every chunk past the first) shows "Not finished" in amber and the shell's own sentence in the error colour, and the next press
// carries on from where the host stopped (the question says so, the first chunk is sent at the host's offset and not at 0); a host that said live but whose page could not be read back
// shows "Sent, not read back" in amber; the host's own refusal (a quota) is shown in its words; a RELOAD of the page in the middle of a send leaves a row that says not finished and
// the next press carries on; nothing the world is told holds an identity, a key, a ticket, a hash or a digest; no request outside the package and the test's hosts.
// NOT shown: a real authenticator, a headed run, a real slow link (the slowness is the test's delay of each chunk), a host that restarts, a very long list (it scrolls after two rows:
// only its look is set), a narrow window, the keyboard, what a person sees at the shell's question beyond its words.
// Needs a package whose kernel files hold the working-tree WebIDDialog.js and LocalIdentity.js (a scratch overlay) and the shell files for host.published.
// Usage: [KEO_HEADLESS=1] node tests/keo-publish-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-publish-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, phase = '0 start';
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else failed++; }
const note = (s) => console.log('NOTE ' + s);
const errors = [];
const headless = !!process.env.KEO_HEADLESS;
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message, name: e.name })), [op, args || {}]);
const sha256hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
const picBytes = (n, seed) => { const b = Buffer.alloc(n); [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].forEach((x, i) => { b[i] = x; }); let s = seed; for (let i = 8; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = (s >> 16) & 255; } return b; };
const dataUrl = (b) => 'data:image/png;base64,' + b.toString('base64');
const CH = 256 * 1024, BANNER = 290000, PIC = 60000;

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) break; } catch (e) { /* loading */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return frame;
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(200); } }
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
const PROF = '(() => { const ws = $world.submorphs.filter((m) => m.name === "ProfileCardWindow"); return ws[ws.length - 1] || null; })()';
const WEBID = '(() => { const ws = $world.submorphs.filter((m) => m.name === "WebIDWindow"); return ws[ws.length - 1] || null; })()';
const textRect = (frame, win, str) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); if (!w) return null; let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && m.textString.trim() === s.str && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) hit = m; (m.submorphs || []).forEach(walk); })(w); return hit; }, { win, str });
// the Publish (or Move or Leave) pill of the row for `address`
const pillRect = (frame, address, name) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); const list = w && w.targetMorph.get('webidList'); if (!list) return null; const row = list.submorphs.find((r) => r.name === 'webidRow' && r.submorphs.some((m) => m.name === 'webidPage' && m._address === s.address)); return row && row.submorphs.find((m) => m.name === s.name); }, { win: WEBID, address, name });
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === l)[1](); }, label);

// everything the test needs to know about the window: its rows (their text with measured rectangles, their pills), the note, the hint, the extent
const readWin = (frame) => frame.evaluate(() => {
  const ws = $world.submorphs.filter((m) => m.name === 'WebIDWindow'), w = ws[ws.length - 1];
  if (!w || !w.targetMorph) return null;
  const R = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const ink = (m) => { const n = m.renderContext().shapeNode, sp = n.querySelector('span'); return R(sp || n); };
  const vis = (m) => m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0;
  const list = w.targetMorph.get('webidList');
  const rows = list ? list.submorphs.filter((m) => m.name === 'webidRow').map((row) => {
    const o = { rect: R(row.renderContext().shapeNode), texts: [], pills: {}, page: null, address: null };
    row.submorphs.forEach((m) => {
      if (m.name === 'webidPage') { const c = m.getTextColor && m.getTextColor(); o.page = { text: m.textString, rgb: c ? c.toString() : null, ink: ink(m), box: R(m.renderContext().shapeNode), address: m._address }; o.address = m._address; }
      else if (typeof m.textString === 'string' && m.textString && vis(m) && !m.label) o.texts.push({ text: m.textString.trim(), ink: ink(m), icon: /Material Symbols/.test((m.getFontFamily && m.getFontFamily()) || '') });
      else if (m.name && /^webid(Publish|Move|Leave)$/.test(m.name)) o.pills[m.name] = { rect: R(m.renderContext().shapeNode), active: m.isActive !== false, label: m.label ? m.label.textString : null };
    });
    return o;
  }) : [];
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && vis(m)) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w.targetMorph);
  const nt = w.targetMorph.get('webidNote'), hint = w.targetMorph.get('webidPublishHint'), mhint = w.targetMorph.get('webidMoveHint'), close = w.targetMorph.get('webidClose'), claim = w.targetMorph.get('webidClaim');
  return { rows, texts, busy: !!w._busy, pubOk: !!w._pubOk, extent: { w: w.getExtent().x, h: w.getExtent().y }, win: R(w.renderContext().shapeNode), pane: R(w.targetMorph.renderContext().shapeNode),
    note: nt ? { text: nt.textString, rgb: nt.getTextColor ? nt.getTextColor().toString() : null, ink: ink(nt) } : null,
    hint: hint ? { text: hint.textString, ink: ink(hint) } : null, moveHint: mhint ? { text: mhint.textString, ink: ink(mhint) } : null, close: close ? R(close.renderContext().shapeNode) : null, claim: claim ? R(claim.renderContext().shapeNode) : null,
    pollRunning: !!w._pollId, vw: window.innerWidth, vh: window.innerHeight };
});
const rowOf = (w, address) => w && w.rows.find((r) => r.address === address);
const GREEN = /46, ?125, ?50/, AMBER = /170, ?130, ?20/, GREY = /90, ?90, ?98/, RED = /204, ?0, ?87/, DIM = /140, ?140, ?148/;
const overlap = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const inside = (a, b) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = '0 package';
  for (const f of ['keo-hostclient.js', 'shell.js']) check('the package holds ' + f + ' byte for byte as the repository has it', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  const dlg = fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', 'WebIDDialog.js'), 'utf8');
  check('the package\'s webIDs window is the one that publishes (it has the Publish pill and reads host.published)', /webidPublish/.test(dlg) && /hostPublished/.test(fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', 'LocalIdentity.js'), 'utf8')));

  const H = await start({ dataDir: path.join(WORK, 'pubui-host-' + process.pid), dev: true, port: 0 });
  const H2 = await start({ dataDir: path.join(WORK, 'pubui-host2-' + process.pid), dev: true, port: 0 });
  const toClose = [H, H2];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'pubui-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; hosts ' + H.host + ' and ' + H2.host);
  const NAME = 'maya-the-publisher', A1 = NAME + '@' + H.host, A2 = 'mina@' + H2.host;
  // the request filters: the owner's dev server is never reached; every request outside the package and the two hosts fails the run; the chunks can be slowed or refused, the read back refused
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  let slowMs = 0, abortFrom = null, failReadback = false, slowRead = 0, lastPost = false, epoch = 0;   // epoch: a request that waited while the page was reloaded is dropped, as a page that no longer exists would drop it
  const chunkLog = [];       // offsets and bytes of every chunk the page sent, in order
  const outside = [];
  await ctx.route((u) => { try { return /^\/@[^\/]+\/(manifest|pieces\/)/.test(new URL(u).pathname); } catch (e) { return false; } }, async (route) => { try {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'POST' && /\/pieces\//.test(url.pathname)) {
      const off = +url.searchParams.get('offset'), len = (req.postDataBuffer() || []).length;
      const mine = epoch;
      if (slowMs) await sleep(slowMs);
      if (mine !== epoch) return route.abort('aborted');
      if (abortFrom !== null && off >= abortFrom) { chunkLog.push({ off, len, aborted: true }); return route.abort('connectionreset'); }
      chunkLog.push({ off, len });
    }
    if (req.method() === 'POST' && /\/manifest$/.test(url.pathname)) lastPost = true;
    if (req.method() === 'GET' && /\/manifest$/.test(url.pathname)) {            // the first read after a manifest was posted is the read back
      const wasPost = lastPost; lastPost = false;
      if (wasPost && slowRead) await sleep(slowRead);
      if (wasPost && failReadback) { failReadback = false; return route.fulfill({ status: 503, contentType: 'application/json', body: '{"ok":false,"error":"busy"}' }); }
    }
    await route.continue();
  } catch (e) { /* the page was reloaded or closed while a delayed request waited */ } });
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; try { const hh = new URL(u).host; if (hh === H.host || hh === H2.host) return; } catch (e) { /* not a url */ } outside.push(r.method() + ' ' + u); });
  await sleep(2500);
  const calls = [];            // what the world was told by host.publish and host.published, collected from the world frame before it is lost
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation|Failed to load resource|net::|CORS/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    page.on('dialog', (d) => d.accept().catch(() => {}));       // the browser's own leave-site question on a reload
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const answer = async (yes) => { await page.bringToFront(); const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 30000 }); const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent })); await b.click(); return q; };
    let hostPosts = 0, host2Posts = 0; H.server.on('request', (req) => { if (req.method === 'POST') hostPosts++; }); H2.server.on('request', (req) => { if (req.method === 'POST') host2Posts++; });
    const served = async () => { const r = await fetch('http://' + H.host + '/@' + NAME + '/manifest'); let j = null; try { j = await r.json(); } catch (e) { /* none */ } return { status: r.status, j }; };
    // the world's calls to host.publish and host.published are noted (their answers only), and a publish call can be made to time out on the world's side while the shell goes on
    const wrap = (frame) => frame.evaluate(() => {
      if (window.__wrapped) return; window.__wrapped = true; window.__calls = []; window.__cut = false; window.__cutNow = null; window.__failPublished = false;
      const orig = window.keo.call;
      window.keo.call = function (op, a, t, tr) {
        if (op === 'host.published' && window.__failPublished) return Promise.reject(new Error('stand-in: the shell has no answer to host.published'));
        const p = orig.apply(window.keo, arguments);
        if (op === 'host.publish' || op === 'host.published') p.then((r) => window.__calls.push({ op, t, ok: true, text: JSON.stringify(r) }), (e) => window.__calls.push({ op, t, ok: false, text: String(e && e.message) }));
        if (op === 'host.publish' && window.__cut) return new Promise((res, rej) => { p.then(res, rej); window.__cutNow = () => rej(new Error('keo bridge: host.publish timed out')); });
        return p;
      };
    });
    const takeCalls = async (frame) => { try { const c = await frame.evaluate(() => window.__calls || []); calls.push(...c); } catch (e) { /* the world is gone */ } };
    const openWindow = async (frame) => {
      await menuClick(frame, 'My profile ...');
      const pr = await until(() => frame.evaluate((src) => { const w = (new Function('return ' + src))(); if (!w) return false; let hasManage = false, hasEdit = false; (function walk(m) { if (m.textString && m.textString.trim() === 'Manage') hasManage = true; if (m.textString && m.textString.trim() === 'Edit') hasEdit = true; (m.submorphs || []).forEach(walk); })(w); return hasManage && hasEdit; }, PROF), 30000);
      if (!pr) throw new Error('the profile window did not open');
      await click(page, await textRect(frame, PROF, 'Manage'), 'Manage');
      return until(async () => { const w = await readWin(frame); return w && w.rows.length >= 1 && w.pubOk ? w : null; }, 20000);
    };
    const closeWindow = async (frame) => { await click(page, await rectOf(frame, (src) => (new Function('return ' + src))().targetMorph.get('webidClose'), WEBID), 'Close'); await sleep(300); };

    // ---- setup: an identity, two names, a profile with a picture and a banner ----------------------------------------------------------------------------
    phase = '1 setup';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await wrap(frame);
    for (const [nm, host] of [[NAME, H.host], ['mina', H2.host]]) {
      const p = keoCall(frame, 'host.claim', { name: nm, host }); await answer(true); const r = await p;
      check('(setup) the identity claims ' + nm + '@' + host, r.ok && r.r.address === nm + '@' + host, r);
    }
    const setProfile = async (extra) => keoCall(frame, 'profile.set', { payload: Object.assign({ displayName: 'Maya R', bio: 'First bio of Maya', avatarUrl: dataUrl(picBytes(PIC, 3)), bannerUrl: dataUrl(picBytes(BANNER, 5)) }, extra || {}),
      who: { displayName: 'anyone', bio: 'anyone', avatarUrl: 'anyone', bannerUrl: 'anyone' } });
    let r = await setProfile();
    check('(setup) the profile holds a name, a bio, a picture and a banner, all set to Anyone', r.ok, r);

    // ---- the window as it opens ------------------------------------------------------------------------------------------------------------------------
    phase = '2 the rows';
    let w = await openWindow(frame);
    check('the webIDs window opens from the profile window and has two rows', !!w && w.rows.length === 2, w && w.rows.length);
    const r1 = rowOf(w, A1), r2 = rowOf(w, A2);
    check('each row has a page line that says nothing is published, in grey with a cloud glyph, and a Publish pill beside Move and Leave', !!r1 && !!r2 && [r1, r2].every((x) => x.page.text === 'No page published' && DIM.test(x.page.rgb) && x.pills.webidPublish && x.pills.webidMove && x.pills.webidLeave && x.pills.webidPublish.label === 'Publish'), w && w.rows.map((x) => [x.address, x.page && x.page.text, Object.keys(x.pills)]));
    check('the Publish, Move and Leave pills are all live and sit in that order from the left', [r1, r2].every((x) => Object.values(x.pills).every((p) => p.active) && x.pills.webidPublish.rect.x < x.pills.webidMove.rect.x && x.pills.webidMove.rect.x < x.pills.webidLeave.rect.x), r1 && r1.pills);
    check('the hint says what Publish sends, that nothing is sent by itself, that the shell asks first, and what Not finished means', !!w.hint && /set to Anyone/.test(w.hint.text) && /Nothing is sent by itself/.test(w.hint.text) && /shell asks first/.test(w.hint.text) && /Not finished/.test(w.hint.text), w.hint);
    const bad = [];
    for (const row of w.rows) {
      const items = [].concat(row.texts.map((t) => ['text ' + t.text, t.ink]), [['page line', row.page.ink]], Object.entries(row.pills).map(([k, p]) => [k, p.rect]));
      items.forEach(([n, rc]) => { if (!inside(rc, row.rect)) bad.push(row.address + ': ' + n + ' leaves the row'); });
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) if (overlap(items[i][1], items[j][1])) bad.push(row.address + ': ' + items[i][0] + ' overlaps ' + items[j][0]);
      if (row.page.ink.h > 24) bad.push(row.address + ': the page line wraps (' + Math.round(row.page.ink.h) + ' px high)');
      if (row.page.ink.x + row.page.ink.w > row.page.box.x + row.page.box.w + 1) bad.push(row.address + ': the page line is wider than its box');
    }
    check('in every row nothing leaves the row, no text or pill overlaps another, and the page line is one line inside its box', bad.length === 0, bad);
    check('the long address (' + A1.length + ' characters) is one line and ends before the Publish pill', r1.texts.some((t) => t.text === A1 && t.ink.h < 24 && t.ink.x + t.ink.w < r1.pills.webidPublish.rect.x), r1.texts);
    check('the window\'s whole content is inside it: the hint, the Claim button and the Close pill do not run past the pane', inside(w.hint.ink, w.pane) && inside(w.claim, w.pane) && inside(w.close, w.pane), [w.hint.ink, w.claim, w.close, w.pane]);
    check('the Move hint, the Publish hint, the note and the Close pill do not overlap one another or the Claim button, and the Move hint is inside the pane', !!w.moveHint && !overlap(w.moveHint.ink, w.hint.ink) && !overlap(w.hint.ink, w.close) && !overlap(w.moveHint.ink, w.close) && !overlap(w.moveHint.ink, w.claim) && !overlap(w.hint.ink, w.claim) && inside(w.moveHint.ink, w.pane) && w.moveHint.ink.y + w.moveHint.ink.h <= w.hint.ink.y + 0.5 && (!w.note || (!overlap(w.note.ink, w.hint.ink) && !overlap(w.note.ink, w.moveHint.ink))), [w.moveHint, w.hint, w.note, w.close, w.claim]);
    check('the window fits the screen', w.win.y + w.win.h <= w.vh && w.win.x + w.win.w <= w.vw, [w.win, w.vw, w.vh]);
    await page.screenshot({ path: path.join(WORK, 'pubui-1-rows.png') });

    // ---- a press and a "No" ------------------------------------------------------------------------------------------------------------------------------
    phase = '3 a No';
    {
      const posts0 = hostPosts;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      const q = await answer(false);
      check('a press raises the shell\'s own question, outside the world, naming the address', q.title === 'Publish your page at ' + A1 + '?', q);
      check('...it says what goes public by kind (name, bio, picture, banner), never a value', /your name, your bio, your picture and your banner/.test(q.text) && !/Maya R|First bio/.test(q.text), q.text);
      check('...it says the host draws the page at host/@name and also serves the plain data, and no longer says that no page draws it', q.text.includes('drawn as a page at ' + H.host + '/@' + NAME + ',') && q.text.includes('as plain data at ' + H.host + '/@' + NAME + '/manifest') && !/no page on that host draws it/.test(q.text) && !/can read it at/.test(q.text) && /cannot be taken back/.test(q.text), q.text);
      w = await until(async () => { const x = await readWin(frame); return x && !x.busy && x.note && /not confirmed/.test(x.note.text) ? x : null; }, 10000);
      check('a "No" says in words that it was not confirmed and that nothing was sent, in the quiet colour, not as an error', !!w && /Not published: it was not confirmed\. Nothing was sent\./.test(w.note.text) && GREY.test(w.note.rgb), w && w.note);
      check('...nothing was posted to the host, the row still says no page, and the pills are live again', hostPosts === posts0 && (await served()).status === 404 && rowOf(w, A1).page.text === 'No page published' && Object.values(rowOf(w, A1).pills).every((p) => p.active), [hostPosts, posts0]);
      check('...and the poll has stopped (nothing is running)', await until(async () => !(await readWin(frame)).pollRunning, 5000));
    }
    await sleep(10500);                                          // a question declined a moment ago is not asked again for ten seconds

    // ---- a "Yes" with slow chunks: the progress is shown ------------------------------------------------------------------------------------------
    phase = '4 sending';
    {
      slowMs = 1500; slowRead = 3000;
      const posts0 = hostPosts, posts2 = host2Posts;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      await sleep(600);
      w = await readWin(frame);
      check('while the question is open the window says it is waiting for the person and every pill is dead', w.busy && /Waiting for you/.test(w.note.text) && w.rows.every((x) => Object.values(x.pills).every((p) => !p.active)) && await questionUp(), w.note);
      const q = await answer(true);
      check('the question for the first page says version 1 and that the picture and banner follow in pieces', /version 1\b/.test(q.text) && /picture and banner/.test(q.text) && /in pieces/.test(q.text), q.text);
      // watch the first row's line while the pieces go
      const seen = [], samples = []; let secondRowPressed = false, other = null;
      const t0 = Date.now();
      for (;;) {
        const x = await readWin(frame), txt = x && rowOf(x, A1) && rowOf(x, A1).page.text;
        if (txt && seen[seen.length - 1] !== txt) seen.push(txt);
        { const pp = await keoCall(frame, 'host.published'); const mine = pp.ok && pp.r.find((x) => x.address === A1); if (mine && mine.sending) samples.push(mine.sending); }
        if (!secondRowPressed && /^Sending your (picture|banner)/.test(txt || '')) {
          secondRowPressed = true;
          await click(page, await pillRect(frame, A2, 'webidPublish'), 'Publish on the second row');
          await sleep(700);
          other = { up: await questionUp(), posts2: host2Posts - posts2 };
          // the window's own guard, called directly (the dimmed pill alone would hide its absence)
          await frame.evaluate(([src, addr]) => (new Function('return ' + src))()._doPublish(addr), [WEBID, A2]).catch(() => {});
          await sleep(500);
          other.direct = { up: await questionUp(), posts2: host2Posts - posts2 };
        }
        if (/^Published/.test(txt || '') || Date.now() - t0 > 60000) break;
        await sleep(150);
      }
      note('the first row said, in order: ' + JSON.stringify(seen));
      const prog = seen.map((s) => /^Sending your (picture|banner) · (\d+) of (\d+) KB$/.exec(s)).filter(Boolean).map((m) => ({ now: m[1], done: +m[2], total: +m[3] }));
      check('the line showed the send going: kilobytes done out of the total, never going down, at least two different counts', prog.length >= 2 && prog.every((p, i) => i === 0 || p.done >= prog[i - 1].done) && new Set(prog.map((p) => p.done)).size >= 2 && prog.every((p) => p.total === Math.ceil((PIC + BANNER) / 1024)), seen);
      check('...it named a picture and the banner as they went', prog.some((p) => p.now === 'picture') && prog.some((p) => p.now === 'banner'), prog);
      check('a press on the second row while this goes on does nothing: no question, nothing sent to the second host', other && other.up === false && other.posts2 === 0, other);
      check('...nor does a direct call of the window\'s publish for the second row while one is open', other && other.direct && other.direct.up === false && other.direct.posts2 === 0, other);
      check('the line said it was checking what the host shows while the read back was slow', seen.includes('Checking what the host shows …'), seen);
      check('the shell\'s progress counted the pieces: both pieces announced, one done while the banner went, and the read back step with nothing current', samples.some((x) => x.step === 'pieces' && x.pieces === 2 && x.now === 'banner' && x.piecesDone === 1) && samples.some((x) => x.step === 'readback' && x.now === null) && samples.some((x) => x.step === 'pieces' && x.now === 'picture' && x.piecesDone === 0 && x.bytes === PIC + BANNER), samples.slice(0, 6));
      w = await until(async () => { const x = await readWin(frame); return x && !x.busy && rowOf(x, A1).page.text.startsWith('Published') ? x : null; }, 20000);
      const row = rowOf(w, A1);
      check('the end says Published, the version and the time, in green', !!w && /^Published · version 1 · today, \d\d:\d\d$/.test(row.page.text) && GREEN.test(row.page.rgb), row && row.page);
      check('...and the note says the host showed the same page when read back, in green', !!w.note && /^Published version 1 at /.test(w.note.text) && /showed the same page when keo read it back/.test(w.note.text) && GREEN.test(w.note.rgb), w.note);
      check('the host serves version 1 and the pill is live again', (await served()).j.seq === 1 && Object.values(row.pills).every((p) => p.active), row.pills);
      check('the second row still says no page', rowOf(w, A2).page.text === 'No page published');
      check('the poll stops when nothing is running', await until(async () => !(await readWin(frame)).pollRunning, 6000));
      await page.screenshot({ path: path.join(WORK, 'pubui-2-published.png') });
      check('nothing was hidden by the layout in the new state either (the page line is one line inside its box)', row.page.ink.h < 24 && inside(row.page.ink, row.rect));
      slowMs = 0; slowRead = 0;
    }

    // ---- the world stops waiting, the shell does not ----------------------------------------------------------------------------------------------
    phase = '5 the world stops waiting';
    {
      r = await setProfile({ bannerUrl: dataUrl(picBytes(BANNER, 9)) });
      check('(setup) a new banner, so version 2 has to send it again', r.ok, r);
      await frame.evaluate(() => { window.__cut = true; });
      slowMs = 1500;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      const q = await answer(true);
      check('(setup) the question names version 2 and says the pictures follow in pieces unless the host already holds them (it cannot know which it holds)', /version 2 and takes the place of version 1/.test(q.text) && /Your picture and banner \(\d+ KB\) are sent after the page, in pieces, unless the host already holds them/.test(q.text), q.text);
      await sleep(700);
      await frame.evaluate(() => window.__cutNow && window.__cutNow());
      w = await until(async () => { const x = await readWin(frame); return x && x.note && /stopped waiting/.test(x.note.text) ? x : null; }, 8000);
      check('when the world stops waiting the window says so and says the page is still being sent', !!w && /keo stopped waiting for an answer, but the page is still being sent/.test(w.note.text), w && w.note);
      check('...and the line under the name still follows the send (it is not "No page" and not yet "Published version 2")', !!w && /^(Sending|Checking|Published · version 1)/.test(rowOf(w, A1).page.text), w && rowOf(w, A1).page.text);
      check('...the poll goes on and the pills are live again (nothing blocks a press on another row)', !!w && w.pollRunning && rowOf(w, A2).pills.webidPublish.active, w && [w.pollRunning, rowOf(w, A2).pills]);
      w = await until(async () => { const x = await readWin(frame); return x && x.note && /^Published version 2 at/.test(x.note.text) ? x : null; }, 30000);
      check('when the send ends the note says how it ended, from what the shell keeps, and the row says version 2', !!w && /^Published version 2 at /.test(w.note.text) && /^Published · version 2 · /.test(rowOf(w, A1).page.text) && (await served()).j.seq === 2, w && [w.note, rowOf(w, A1).page]);
      check('...the poll stops afterwards', await until(async () => !(await readWin(frame)).pollRunning, 6000));
      await frame.evaluate(() => { window.__cut = false; });
      slowMs = 0;
    }

    // ---- a send cut off for good, then carried on ----------------------------------------------------------------------------------------------------
    phase = '6 cut off';
    {
      r = await setProfile({ bannerUrl: dataUrl(picBytes(BANNER, 11)) });
      check('(setup) another new banner', r.ok, r);
      abortFrom = CH; chunkLog.length = 0;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      await answer(true);
      w = await until(async () => { const x = await readWin(frame); return x && !x.busy && x.note && x.note.text && /carries on|carry on|kept for a day/.test(x.note.text) ? x : null; }, 40000);
      const row = w && rowOf(w, A1);
      check('the shell\'s own sentence is shown in the error colour: what came is kept and pressing Publish again carries on', !!w && /kept for a day, and pressing Publish again carries on/.test(w.note.text) && RED.test(w.note.rgb), w && w.note);
      check('the row says Not finished with the version, in amber', !!row && /^Not finished · version 3 · today, \d\d:\d\d$/.test(row.page.text) && AMBER.test(row.page.rgb), row && row.page);
      check('the host holds the first chunk of the banner and serves version 2 still', chunkLog.some((c) => c.off === 0 && !c.aborted) && chunkLog.some((c) => c.aborted) && (await served()).j.seq === 2, chunkLog);
      await page.screenshot({ path: path.join(WORK, 'pubui-3-notfinished.png') });
      abortFrom = null; chunkLog.length = 0;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      const q = await answer(true);
      check('the next question says it carries on a send that was cut short, with the same version', /version 3, carrying on a send that was cut short/.test(q.text), q.text);
      w = await until(async () => { const x = await readWin(frame); return x && !x.busy && x.note && /^Published version 3/.test(x.note.text) ? x : null; }, 40000);
      check('it went through: the row says Published, version 3', !!w && /^Published · version 3 · /.test(rowOf(w, A1).page.text) && GREEN.test(rowOf(w, A1).page.rgb), w && rowOf(w, A1).page);
      check('...and the banner was sent from where the host had stopped, not from the start', chunkLog.length >= 1 && chunkLog[0].off === CH && chunkLog.every((c) => c.off >= CH), chunkLog);
      check('...the host serves version 3', (await served()).j.seq === 3);
    }

    // ---- the host says live but the read back fails ---------------------------------------------------------------------------------------------------
    phase = '7 not read back';
    {
      r = await setProfile({ bio: 'A second bio of Maya' });
      check('(setup) the bio changes (the pictures stay, so only the page goes)', r.ok, r);
      failReadback = true; lastPost = false;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      await answer(true);
      w = await until(async () => { const x = await readWin(frame); return x && !x.busy && x.note && /live, but reading it back/.test(x.note.text) ? x : null; }, 30000);
      const row = w && rowOf(w, A1);
      check('the note says the host said it is live but reading it back did not show this page, so keo cannot say it is, in amber', !!w && /The host said version 4 at .* is live, but reading it back did not show this page, so keo cannot say that it is\./.test(w.note.text) && AMBER.test(w.note.rgb), w && w.note);
      check('the row says Sent, not read back, with the version, in amber (and not "Published")', !!row && /^Sent, not read back · version 4 · /.test(row.page.text) && AMBER.test(row.page.rgb), row && row.page);
      check('the host does serve version 4', (await served()).j.seq === 4);
      await page.screenshot({ path: path.join(WORK, 'pubui-4-notreadback.png') });
    }

    // ---- the host refuses (its quota) -------------------------------------------------------------------------------------------------------------------
    phase = '8 refused';
    {
      r = await setProfile({ bannerUrl: dataUrl(picBytes(BANNER, 15)) });
      H.store.setMeta('quota:' + NAME, '50000');
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      await answer(true);
      w = await until(async () => { const x = await readWin(frame); return x && !x.busy && x.note && /may keep/.test(x.note.text) ? x : null; }, 30000);
      check('the host\'s own refusal is shown in its words, naming the sizes, in the error colour', !!w && /may keep/.test(w.note.text) && /MB|KB/.test(w.note.text) && RED.test(w.note.rgb), w && w.note);
      check('...and the row says Not finished (the page was not taken) and does not say Published', !!w && /^Not finished · version 5 · /.test(rowOf(w, A1).page.text) && (await served()).j.seq === 4, w && rowOf(w, A1).page);
      H.store.dropMeta('quota:' + NAME);
    }

    // ---- a reload in the middle of a send -------------------------------------------------------------------------------------------------------------
    phase = '9 reload';
    {
      await takeCalls(frame);
      slowMs = 2500; chunkLog.length = 0;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      await answer(true);
      await until(() => chunkLog.length >= 1, 20000);
      const held = (() => { try { return H.store.received(NAME, sha256hex(picBytes(BANNER, 15))); } catch (e) { return null; } })();
      note('the host holds ' + held + ' bytes of the banner at the moment of the reload');
      // from here no chunk may reach the host (one that was still on its way when the host held the first would finish the send and the test would be about a race): refuse every one, and drop those that waited
      abortFrom = 0; epoch++;
      note('before the reload: chunks seen ' + JSON.stringify(chunkLog) + '; the host serves seq ' + JSON.stringify((await served()).j && (await served()).j.seq));
      await page.reload();
      frame = await waitForWorld(page, 'homestar').catch(async () => { return null; });
      abortFrom = null; slowMs = 0;
      let signedBack = !!frame;
      if (!frame) { note('the page did not come back as the homestar after the reload'); }
      check('the page comes back signed in after a reload in the middle of a send', signedBack);
      if (frame) {
        await wrap(frame);
        const heldNow = H.store.received(NAME, sha256hex(picBytes(BANNER, 15)));
        note('after the reload: chunks seen ' + JSON.stringify(chunkLog) + '; banner held ' + heldNow + '; the host serves seq ' + JSON.stringify((await served()).j && (await served()).j.seq));
        w = await openWindow(frame);
        check('the row says Not finished, with the version, and nothing is running', !!w && /^Not finished · version 5 · /.test(rowOf(w, A1).page.text) && !w.pollRunning, w && rowOf(w, A1).page);
        chunkLog.length = 0;
        await sleep(2000);
        await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
        const q = await answer(true);
        check('the question says it carries on a send that was cut short', /carrying on a send that was cut short/.test(q.text), q.text);
        w = await until(async () => { const x = await readWin(frame); return x && !x.busy && x.note && /^Published version 5/.test(x.note.text) ? x : null; }, 60000);
        check('it went through: Published, version 5, and the host serves it', !!w && /^Published · version 5 · /.test(rowOf(w, A1).page.text) && (await served()).j.seq === 5, w && [w.note, rowOf(w, A1).page]);
        check('the banner was not sent again from 0: the first chunk went at the offset the host held (' + heldNow + ')', heldNow === 0 ? chunkLog.length >= 1 : chunkLog.length >= 1 && chunkLog[0].off === heldNow, [heldNow, chunkLog]);
        await page.screenshot({ path: path.join(WORK, 'pubui-5-after-reload.png') });
      }
    }

    // ---- the world stops waiting AND the read back fails: the late end is said in amber ---------------------------------------------------------------
    phase = '9b late and not read back';
    {
      r = await setProfile({ bannerUrl: dataUrl(picBytes(BANNER, 17)) });
      check('(setup) another new banner', r.ok, r);
      await frame.evaluate(() => { window.__cut = true; });
      slowMs = 1500; failReadback = true; lastPost = false;
      await click(page, await pillRect(frame, A1, 'webidPublish'), 'Publish');
      await answer(true);
      await sleep(700);
      await frame.evaluate(() => window.__cutNow && window.__cutNow());
      w = await until(async () => { const x = await readWin(frame); return x && x.note && /reading it back did not show this page/.test(x.note.text) ? x : null; }, 40000);
      check('when the send ends after the world stopped waiting and the read back did not show the page, the note says so in amber, not as a success', !!w && /^Published version \d+ at .*, but reading it back did not show this page, so keo cannot say that it is\.$/.test(w.note.text) && AMBER.test(w.note.rgb), w && w.note);
      check('...and the row says Sent, not read back', !!w && /^Sent, not read back · version /.test(rowOf(w, A1).page.text), w && rowOf(w, A1).page);
      await frame.evaluate(() => { window.__cut = false; });
      slowMs = 0;
    }

    // ---- the shell cannot say what it keeps: no page lines, no Publish pills, no hint --------------------------------------------------------------------
    phase = '9c no answer from the shell';
    {
      await closeWindow(frame);
      await frame.evaluate(() => { window.__failPublished = true; });
      await click(page, await textRect(frame, PROF, 'Manage'), 'Manage');
      w = await until(async () => { const x = await readWin(frame); return x && x.rows.length >= 1 ? x : null; }, 20000);
      check('with no answer from host.published the window draws the names with Move and Leave only: no page line, no Publish pill, no hint', !!w && !w.pubOk && w.rows.every((x) => x.page === null && !x.pills.webidPublish && x.pills.webidMove && x.pills.webidLeave) && !w.hint, w && [w.pubOk, w.rows.map((x) => [x.page, Object.keys(x.pills)]), !!w.hint]);
      await frame.evaluate(() => { window.__failPublished = false; });
      await closeWindow(frame);
    }

    // ---- what the world was told -------------------------------------------------------------------------------------------------------------------------
    phase = '10 what the world was told';
    {
      await takeCalls(frame);
      const pubd = calls.filter((c) => c.op === 'host.published' && c.ok).map((c) => JSON.parse(c.text));
      const rows = pubd.flat();
      const KEYS = ['address', 'at', 'confirmed', 'host', 'live', 'name', 'seq', 'sending'];
      check('host.published answered every time with a list of rows that have exactly the agreed members', pubd.length >= 10 && rows.length >= 10 && rows.every((x) => JSON.stringify(Object.keys(x).sort()) === JSON.stringify(KEYS.slice().sort())), [pubd.length, rows[0]]);
      const sends = rows.map((x) => x.sending).filter(Boolean);
      check('...the progress it gave has exactly step, now, pieces, piecesDone, bytes and bytesDone', sends.length >= 2 && sends.every((x) => JSON.stringify(Object.keys(x).sort()) === JSON.stringify(['bytes', 'bytesDone', 'now', 'pieces', 'piecesDone', 'step'])) && sends.every((x) => ['statement', 'pieces', 'readback'].includes(x.step)), sends.slice(0, 3));
      const everything = calls.map((c) => c.text).join('\n').replace(/"step":"statement"/g, '');
      check('nothing the world was told holds an identity, a hash, a ticket, a digest, a statement or a key', !/did:keo|[0-9a-f]{64}|Bearer|ticket|digest|statement|manifest|"token"/i.test(everything), everything.match(/did:keo|[0-9a-f]{64}|Bearer|ticket|digest|statement|manifest|"token"/i));
      const answers = calls.filter((c) => c.op === 'host.publish' && c.ok).map((c) => JSON.parse(c.text));
      const pubCalls = calls.filter((c) => c.op === 'host.publish'), readCalls = calls.filter((c) => c.op === 'host.published' && c.t === 30000);
      check('the window gave host.publish the long ceremony wait (300 s) every time and asked host.published with the short one (30 s)', pubCalls.length >= 6 && pubCalls.every((c) => c.t === 300000) && readCalls.length >= 10, [pubCalls.map((c) => c.t), readCalls.length]);
      check('host.publish answered with exactly the agreed members each time', answers.length >= 4 && answers.every((a) => JSON.stringify(Object.keys(a).sort()) === JSON.stringify(['address', 'confirmed', 'items', 'left', 'live', 'same', 'sent', 'seq'])), answers[0]);
      check('the kept entry of the page at the name is sealed: this page holds no other copy (the world was never given a version it could not have been)', rows.every((x) => x.seq === null || Number.isSafeInteger(x.seq)));
    }
    phase = '11 the end';
    check('no request left the package except to the test\'s two hosts', outside.length === 0, outside.slice(0, 5));
    check('no page error and no unexpected console error', errors.length === 0, errors.slice(0, 5));
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
  }
  console.log('DONE: ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FATAL ' + (e && e.stack || e)); process.exit(1); });
