// A PLACE ON A POSTCARD AND THE MAP of a PRIVATE constellation read on this device, slice (c) of the quick info panel (kernel PostCardEditor's place pill, PlaceChooserDialog,
// PlacesMap, PlaceNames, LocalMap's pick and pin modes, PostCardView's place line, ConstellationLounge's Map pill, over the shell's cx.post and cx.feed), by REAL clicks,
// a real mouse and real typing, against a REAL keo-server host started on a loopback port by this test (the host's own code, from the sibling repository) and a virtual
// authenticator, with another person made in Node.
// The mock the look follows is research/constellation-panel/places.html in this repository (private, not published).
// Usage: [KEO_HEADLESS=1] node tests/keo-lounge-place-ui-test.js <repo root> <package folder, built as it is with the kernel files> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-lounge-place-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const sh = (f) => require(path.join(REPO, 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), PX = sh('keo-cxpost.js');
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
    if (fr) { try { if (await fr.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) { await sleep(2500); return fr; } } catch (e) { /* the frame is being replaced */ } }
    await sleep(300);
  }
  throw new Error('the world did not start as ' + kind);
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 15000)) return v; await sleep(250); } }
// the rectangle (in page coordinates) of what `pick(arg)` finds in the world frame; a morph gives its shape node
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, [pick.toString(), arg]);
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
const paras = (doc) => ((doc && doc.content) || []).map((p) => (p.content || []).map((t) => t.text || '').join(''));

// the lounge's controller is not kept anywhere, so it is taken the one way the page itself hands it out: its own layout runs on every window resize, and a wrapper of the layout
// (for that one call) writes `this` down. Only what the world frame holds, not a change to what the code does.
const grab = (frame) => frame.evaluate(() => new Promise((res) => {
  const P = lively.identity.ConstellationLoungeController.prototype, o = P._layout;
  window.__lng = null;
  P._layout = function () { window.__lng = this; P._layout = o; return o.apply(this, arguments); };
  window.dispatchEvent(new Event('resize'));
  setTimeout(() => res(!!window.__lng), 400);
}));

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');

  phase = 'A';
  for (const f of ['shell.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxpost.js', 'keo-cxlog.js', 'keo-hostclient.js']) {
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));
  }
  const K = (f) => fs.existsSync(path.join(EXT, 'core', 'lively', 'identity', f)) ? fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8') : '';
  check('the package holds the place files and the code that uses them (PlaceNames, PlacesMap, PlaceChooserDialog, the editor\'s place pill, the card\'s place line, the lounge\'s map)',
    /placeNames/.test(K('PlaceNames.js')) && /PlacesMap/.test(K('PlacesMap.js')) && /PlaceChooserWindow/.test(K('PlaceChooserDialog.js')) && /_openPlaceWindow/.test(K('PostCardEditor.js'))
    && /_renderPlaceLine/.test(K('PostCardView.js')) && /_openQuickInfoMap/.test(K('ConstellationLounge.js')) && /setPins/.test(K('LocalMap.js')));
  for (const f of ['map-places.js', 'map-bay.js']) check('the package holds the map data file ' + f + ' that the names come from', fs.existsSync(path.join(EXT, 'landing', 'map', f)));

  phase = 'B';
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'plc-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1500, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const toClose = [];
  let H = null, origin = null;
  const outside = [], worldSide = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const hostShaped = [];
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
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com\/iframe_api/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const waitQuestion = async () => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); };
    const ask = async (yes) => { await waitQuestion(); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const questionUp = async () => (await page.$('#keo-confirm:not([hidden])')) !== null;
    const questionText = async () => page.evaluate(() => { const q = document.querySelector('#keo-confirm'); return q ? q.innerText : ''; });

    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('(setup) an identity is made and signed in', /^did:keo:/.test(DID), made);

    phase = 'C';
    H = await start({ dataDir: path.join(WORK, 'plc-host-' + process.pid), dev: true, port: 0 }); toClose.push(H);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    origin = 'http://' + H.host;
    const E = await F.makePerson('inception');
    const certs = {}; for (const p of [E]) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    {
      const st = await F.statement(E, certs[E.did], { purpose: 'keo-host-claim', aud: origin, name: 'emma' }, { time: Date.now() });
      const rr = await fetch(origin + '/handles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(st) });
      const jj = await rr.json().catch(() => null);
      if (!(rr.ok && jj && jj.ok)) throw new Error('the host did not give the name emma: ' + JSON.stringify(jj));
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
    const logOf = async (name) => (await (await fetch(origin + '/c/' + name + '/log?after=0&limit=500')).json());
    const addr = (n) => H.host + '/c/' + n;
    const hostPosts = () => outside.filter((x) => /^POST /.test(x) && x.indexOf(origin) >= 0);
    const keyFor = async (name, P, n) => {
      const cl = sh('keo-cxlog.js');
      const nodeGet = async (u) => { const rr = await fetch(u); return { status: rr.status, ok: rr.ok, body: await rr.json().catch(() => null) }; };
      const rr = await cl.read({ host: H.host, origin, hostKey: H.hostKey.publicZ32, name, get: nodeGet });
      if (!rr.ok) throw new Error('Node could not read ' + name + ': ' + rr.error);
      const e = rr.reader.epoch(n), dl = await cl.fetchCopy({ origin, name, get: nodeGet, reader: rr.reader, epoch: n, did: P.did });
      if (!dl.ok) throw new Error('no copy for ' + P.did + ' at epoch ' + n + ': ' + dl.error);
      return (await ep.openEpoch(e.body, P.ctx, { sealedTo: e.sealedTo, download: dl.download })).key;
    };
    // every sealed entry of a constellation opened the way a member's device opens it, in the log's order: { id, card } or { id, other }
    const opened = async (name, key, n, authors) => {
      const out = [];
      for (const e of (await logOf(name)).entries) {
        const body = e.msg && e.msg.hello && e.msg.hello.body;
        if (!body || body.kind !== 'sealed') continue;
        for (const a of authors) {
          try { const bytes = await ep.openBody(body.sealed, key, { space: cxOf[name], epoch: n, author: a }); out.push({ seq: e.seq, json: JSON.parse(new TextDecoder().decode(bytes)) }); break; } catch (x) { /* another author or epoch */ }
        }
      }
      return out;
    };

    // two squares that are far apart: the Bay Area (the map's finest data) and Paris; a third, in the same Bay square as the first, to make a pile
    const SF = PX.placeOf(37.7749, -122.4194), SF2 = PX.placeOf(37.7802, -122.4101), PARIS = PX.placeOf(48.8566, 2.3522);
    check('(setup) the squares are six digits: the Bay Area twice (one square) and Paris', /^849VQH00\+$/.test(SF) && SF2 === SF && /^8FW4V700\+$/.test(PARIS) || (SF2 === SF && /^[0-9A-Z]{6}00\+$/.test(PARIS)), [SF, SF2, PARIS]);

    // ring: private, made by the page (so it is the owner, with its first key); emma joins and is given the key
    let p1 = keoCall(frame, 'cx.create', { name: 'ring', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the page makes a private open constellation with its first key', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    cxOf.ring = (await summary('ring')).cx;
    await send('ring', E, 'member-join', {});
    p1 = keoCall(frame, 'cx.keychange', { address: addr('ring') }); await ask(true); r = await p1;
    check('(setup) the owner gives the key to the member (epoch 2)', r.ok && r.r.reason === 'add', r);
    const eKey2 = await keyFor('ring', E, 2);
    const nodeCard = (P, key, n, c) => PX.sealPost(key, { space: cxOf.ring, epoch: n, author: P.did }, c).then((body) => send('ring', P, 'post', body));
    await nodeCard(E, eKey2, 2, card('The bridge in the fog', { title: 'Golden Gate', place: SF }));
    await nodeCard(E, eKey2, 2, card('Coffee by the water', { title: 'Ferry Building', place: SF2 }));
    await nodeCard(E, eKey2, 2, card('A boat on the river', { title: 'Seine', place: PARIS }));
    await nodeCard(E, eKey2, 2, card('A card with no place at all', { title: 'Nowhere in particular' }));
    check('(setup) the host took the member\'s four cards', (await logOf('ring')).entries.length >= 8, (await logOf('ring')).entries.length);

    phase = 'D';
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.LocalConstellations').toRun(() => { lively.identity.LocalConstellations.open(); res(); })));
    const rowOpen = await until(() => rowBtnRect(frame, 'lounge', addr('ring')), 40000);
    check('(setup) the window lists ring with an Open button', !!rowOpen);
    await click(page, rowOpen, 'Open on the row of ring');
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the lounge\'s controller is taken from its own layout call', await grab(frame));
    await sleep(2500);
    await page.screenshot({ path: path.join(WORK, 'plc-1-lounge.png') });
    const lng = () => frame.evaluate(() => {
      const c = window.__lng; if (!c) return null;
      const card = document.querySelector('.lounge-reel-card');
      const place = card && card.querySelector('.lively-postcard-view-place');
      const title = card && card.querySelector('.lively-postcard-view-title');
      return { title: title && title.innerText, place: place ? { text: place.innerText, code: place.getAttribute('data-place'), tip: place.title || '', hand: getComputedStyle(place).cursor } : null, mapMode: !!c._mapMode };
    });
    note('lounge: ' + JSON.stringify(await lng()));

    // ------------------------------------------------------------------------------------------------ helpers for this screen
    const frameBox = async () => (await frame.frameElement()).boundingBox();
    // the rectangle, in page coordinates, of the nth VISIBLE element the selector finds in the world frame's document
    const domRect = async (sel, nth) => {
      const r = await frame.evaluate(([s, n]) => { const els = Array.from(document.querySelectorAll(s)).filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }); const e = els[n || 0]; if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, [sel, nth || 0]);
      if (!r) return null;
      const o = await frameBox();
      return { x: o.x + r.x, y: o.y + r.y, w: r.w, h: r.h };
    };
    const createRect = () => rectOf(frame, () => { let hit = null; (function walk(m) { if (hit) return; if (typeof m.textString === 'string' && /^(\+ ?Postcard|\+)$/.test(m.textString.trim()) && m.renderContext && (function (n) { return n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden'; })(m.renderContext().shapeNode)) hit = m; (m.submorphs || []).forEach(walk); })($world); return hit; });
    // the place window: what each [data-place] part says (and whether it is dimmed), where the window is
    const dlg = () => frame.evaluate(() => {
      const w = $world.submorphs.filter((m) => m.name === 'IdentityPlaceChooserDialog'); if (!w.length) return null;
      const n = w[w.length - 1].renderContext().shapeNode, b = n.getBoundingClientRect(), parts = {};
      Array.from(n.querySelectorAll('[data-place]')).forEach((e) => { parts[e.getAttribute('data-place')] = { text: (e.innerText || '').replace(/\s*\n\s*/g, ' | ').trim(), dim: e.getAttribute('aria-disabled') === 'true' }; });
      return { rect: { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }, title: /Location for this card/.test(n.innerText), parts, chosenPin: n.querySelectorAll('.lively-localmap-chosen').length, mePin: n.querySelectorAll('.lively-localmap-me').length,
        hover: Array.from(n.querySelectorAll('.leaflet-overlay-pane path')).filter((p) => /e8497e/i.test(p.getAttribute('stroke') || '')).length };
    });
    const dlgRect = (part) => domRect('[data-place=' + part + ']');
    // the Leaflet map (and its size) of the place window or of the lounge, and the latitude and longitude at a fraction of its box
    const mapAt = (which, fx, fy) => frame.evaluate(([w, fx, fy]) => {
      let hit = null;
      (function walk(m) { if (hit) return; if (m._ctl && m._ctl._map && m.renderContext && (w === 'dialog') === (m.renderContext().shapeNode.getAttribute('data-place') === 'map')) hit = m; (m.submorphs || []).forEach(walk); })($world);
      if (!hit) return null;
      const map = hit._ctl._map, s = map.getSize(), ll = map.containerPointToLatLng([s.x * fx, s.y * fy]);
      return { lat: ll.lat, lng: ll.lng, zoom: map.getZoom(), minZoom: map.getMinZoom(), maxZoom: map.getMaxZoom(), w: s.x, h: s.y, center: map.getCenter() };
    }, [which, fx || 0, fy || 0]);
    // A press at the middle pixel of the square that lies under a fraction of the dialog map's box (so a sub-pixel error of the browser cannot change the square), by a real mouse click.
    // Returns the square Node works out (keo-cxpost placeOf, not the kernel's) from the latitude and longitude of the pixel that was pressed, and the pixel.
    const pressSquareAt = async (fx, fy) => {
      const o = await frameBox();
      const ll = await mapAt('dialog', fx, fy), code0 = PX.placeOf(ll.lat, ll.lng);
      const pt = await frame.evaluate((code) => { let hit = null; (function walk(m) { if (hit) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') === 'map') hit = m; (m.submorphs || []).forEach(walk); })($world);
        const cell = lively.identity.placeNames.cellOf(code), map = hit._ctl._map, q = map.latLngToContainerPoint([cell.latC, cell.lngC]), c = map.getContainer().getBoundingClientRect(); return { x: c.left + q.x, y: c.top + q.y, cw: map.latLngToContainerPoint([cell.lat0, cell.lng0 + cell.size]).x - q.x }; }, code0);
      const x = Math.round(o.x + pt.x), y = Math.round(o.y + pt.y);
      await page.mouse.click(x, y);
      const real = await frame.evaluate(([x, y]) => { let hit = null; (function walk(m) { if (hit) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') === 'map') hit = m; (m.submorphs || []).forEach(walk); })($world);
        const map = hit._ctl._map, c = map.getContainer().getBoundingClientRect(), ll = map.containerPointToLatLng([x - c.left, y - c.top]); return { lat: ll.lat, lng: ll.lng }; }, [x - o.x, y - o.y]);
      return { code: PX.placeOf(real.lat, real.lng), aimed: code0, cellPx: Math.abs(pt.cw), ll: real };
    };
    // where the chosen pin's TIP lies against where the map puts the square's middle (both in page pixels of the world frame)
    const tipOffset = (code) => frame.evaluate((code) => {
      let hit = null;
      (function walk(m) { if (hit) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') === 'map') hit = m; (m.submorphs || []).forEach(walk); })($world);
      if (!hit) return null;
      const cell = lively.identity.placeNames.cellOf(code), map = hit._ctl._map, pt = map.latLngToContainerPoint([cell.latC, cell.lngC]);
      const cont = map.getContainer().getBoundingClientRect(), el = map.getContainer().querySelector('.lively-localmap-chosen'); if (!el) return null;
      const b = el.getBoundingClientRect();
      return { dx: (b.left + 16) - (cont.left + pt.x), dy: (b.top + 29) - (cont.top + pt.y) };
    }, code);
    // the editor's place pill
    const pill = () => frame.evaluate(() => { const b = document.querySelector('[data-pce=place]'); if (!b) return null; const x = document.querySelector('[data-pce=place-clear]'); const r = b.getBoundingClientRect(); return { text: b.innerText.replace(/\s*\n\s*/g, ' ').trim(), tip: b.title || '', aria: b.getAttribute('aria-label'), cls: b.className, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, clear: !!x, clearTip: x ? x.title || x.getAttribute('aria-label') : null, width: r.width }; });
    // the reel's card: title, the place line (words, code, tooltip, hand, glyph colour, where it lies) and where the content starts
    const reel = () => frame.evaluate(() => {
      const card = document.querySelector('.lounge-reel-card'); if (!card) return null;
      const place = card.querySelector('.lively-postcard-view-place'), title = card.querySelector('.lively-postcard-view-title'), content = card.querySelector('.lively-postcard-view-content');
      const pr = place && place.getBoundingClientRect(), cr = card.getBoundingClientRect(), g = place && place.querySelector('span');
      return { title: title && title.innerText, text: content && content.innerText,
        place: place ? { text: place.innerText.replace(/\s*\n\s*/g, ' ').trim(), code: place.getAttribute('data-place'), tip: place.title || '', hand: getComputedStyle(place).cursor, role: place.getAttribute('role'), glyph: g ? getComputedStyle(g).color : null,
          rect: { x: pr.x, y: pr.y, w: pr.width, h: pr.height }, overflow: place.scrollWidth > place.clientWidth + 1 } : null,
        cardRect: { x: cr.x, y: cr.y, w: cr.width, h: cr.height }, contentTop: content ? content.offsetTop : null, titleRect: title ? (() => { const b = title.getBoundingClientRect(); return { y: b.y, b: b.bottom }; })() : null };
    });
    const navLabel = () => frame.evaluate(() => { const out = []; (function walk(m) { if (typeof m.textString === 'string' && /^\d+ \/ \d+\+?$/.test(m.textString.trim()) && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) out.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })($world); return out[0] || null; });
    const nextRect = () => rectOf(frame, () => window.__lng._nextBtn);
    const prevRect = () => rectOf(frame, () => window.__lng._prevBtn);
    // turn the reel (real presses on its round arrows) until the card with this title is shown
    const goTo = async (title) => {
      for (let i = 0; i < 8; i++) {
        const x = await reel(); if (x && x.title === title) return x;
        await click(page, await nextRect(), 'next card'); await sleep(900);
      }
      for (let i = 0; i < 8; i++) {
        const x = await reel(); if (x && x.title === title) return x;
        await click(page, await prevRect(), 'previous card'); await sleep(900);
      }
      return null;
    };
    // the lounge's map: the pins (square, badge number, ringed), the status pill, the list popup, the box of the map and the Back button
    const lmap = () => frame.evaluate(() => {
      const c = window.__lng; if (!c) return null;
      const el = document.querySelector('[data-places=status]');
      let box = null; (function walk(m) { if (box) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') !== 'map') box = m; (m.submorphs || []).forEach(walk); })($world);
      const mb = box && box.renderContext().shapeNode.getBoundingClientRect();
      const pins = Array.from(document.querySelectorAll('[data-pin]')).map((p) => { const b = p.getBoundingClientRect(), i = p.querySelector('i'); return { code: p.getAttribute('data-pin'), badge: i ? i.textContent : '', ringed: /232, ?73, ?126/.test(getComputedStyle(p).boxShadow), rect: { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }, tip: (() => { const t = p.parentElement && p.parentElement.getAttribute('aria-describedby'); return t; })() }; });
      const list = document.querySelector('[data-places=list]');
      const rows = Array.from(document.querySelectorAll('[data-places=row]')).map((r) => { const b = r.getBoundingClientRect(); return { text: r.innerText.replace(/\s*\n\s*/g, ' | ').trim(), rect: { x: b.x, y: b.y, w: b.width, h: b.height }, img: !!r.querySelector('img') }; });
      let back = null; (function walk(m) { if (back) return; if (m.textString === 'arrow_back' && m.renderContext && m.renderContext().shapeNode.getBoundingClientRect().width > 0) back = m; (m.submorphs || []).forEach(walk); })($world);
      const lr = list && list.getBoundingClientRect(), sr = el && el.getBoundingClientRect();
      return { mode: !!c._mapMode, status: el && el.style.display !== 'none' ? el.textContent : null, statusRect: sr && { x: sr.x, y: sr.y, w: sr.width, h: sr.height, r: sr.right, b: sr.bottom }, box: mb && { x: mb.x, y: mb.y, w: mb.width, h: mb.height, r: mb.right, b: mb.bottom }, pins,
        list: list ? { heading: (list.innerText.split('\n')[0] || '').trim(), rect: { x: lr.x, y: lr.y, w: lr.width, h: lr.height, r: lr.right, b: lr.bottom } } : null, rows, back: back ? (() => { const b = back.renderContext().shapeNode.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })() : null,
        credit: Array.from(document.querySelectorAll('.leaflet-control-attribution')).map((e) => e.innerText.trim()).join(' / '), panelMap: !!document.querySelector('.leaflet-container') };
    });
    const mapPillRect = () => rectOf(frame, () => { const b = window.__lng._quickInfoBox; let hit = null; (b.submorphs || []).forEach((m) => { if (!hit && m.submorphs && m.submorphs.some((s) => typeof s.textString === 'string' && s.textString === 'Map')) hit = m; }); return hit; });
    const pinRect = async (code) => { const o = await frameBox(), m = await lmap(); const p = m && m.pins.filter((x) => x.code === code)[0]; return p ? { x: o.x + p.rect.x, y: o.y + p.rect.y, w: p.rect.w, h: p.rect.h } : null; };
    const geoCount = () => frame.evaluate(() => window.__geo || 0);
    const seqNow = async (name) => ((await summary(name)) || {}).seq;
    const hostWritesSince = (n) => outside.slice(n).filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x));

    // a counting wrapper on the browser's location call, in the world frame (it only counts; it asks for nothing itself)
    await frame.evaluate(() => { window.__geo = 0; const g = navigator.geolocation, real = g.getCurrentPosition.bind(g); g.getCurrentPosition = function () { window.__geo++; return real.apply(null, arguments); }; });
    const n0 = worldSide.length;

    phase = 'E';
    // --- before anything: the reel shows the newest card (no place) with no place line, and nothing has asked for a location
    let X = await reel();
    check('the newest card has no place, so it has no place line and its words start where they always did (76 px down)', !!X && X.place === null && X.contentTop === 76, X);
    check('opening the lounge asked nobody for a location', (await geoCount()) === 0, await geoCount());
    await click(page, await createRect(), '+ Postcard');
    const edOk = await until(async () => frame.evaluate(() => !!document.querySelector('.ProseMirror') && !!document.querySelector('[data-pce=place]')), 30000);
    check('"+ Postcard" opens the editor with a place pill beside the eye and Post', !!edOk);
    let pl = await pill();
    check('the pill reads "Add location" with the glyph, is neutral (not the accent), has a name for screen readers and a tooltip that says how coarse a place is', !!pl && pl.text === 'add_location Add location' && /neutral/.test(pl.cls) && pl.aria === 'Add location' && /about 5 km across/.test(pl.tip) && !pl.clear, pl);
    const eyeAndPost = await frame.evaluate(() => { const r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, r: b.right, y: b.y, b: b.bottom }; }; const p = document.querySelector('[data-pce=place]'); const post = Array.from(document.querySelectorAll('.pce-floating-actions button')).find((x) => /Post/.test(x.textContent)); return p && post ? { place: r(p), post: r(post), bar: r(p.closest('.pce-floating-actions')) } : null; });
    check('the place pill lies inside the floating bar, left of Post and clear of it', !!eyeAndPost && eyeAndPost.place.r <= eyeAndPost.post.x && eyeAndPost.place.x >= eyeAndPost.bar.x && eyeAndPost.place.r <= eyeAndPost.bar.r && eyeAndPost.place.y >= eyeAndPost.bar.y - 1 && eyeAndPost.place.b <= eyeAndPost.bar.b + 1, eyeAndPost);

    // --- the window
    await click(page, { x: pl.rect.x + (await frameBox()).x, y: pl.rect.y + (await frameBox()).y, w: pl.rect.w, h: pl.rect.h }, 'Add location');
    const w1 = await until(async () => { const d = await dlg(); return d && d.parts.map ? d : null; }, 30000);
    check('a press on the pill opens a window of its own, "Location for this card", with the map, a "no location yet" line, the sealed sentence, Cancel and a dimmed "Use this location"', !!w1 && w1.title && !!w1.parts.map && /No location chosen yet/.test(w1.parts.name.text) && /Press the map/.test(w1.parts.detail.text) && /Sealed with the card\. Only people in this constellation can see the location\./.test(w1.parts.seal.text) && w1.parts.use.dim && !w1.parts.cancel.dim, w1);
    check('...it says the location stays with the card once posted', !!w1 && /its location stays with it/.test(w1.parts.seal.text), w1 && w1.parts.seal);
    const vp = page.viewportSize();
    check('...it lies wholly inside the browser window', !!w1 && w1.rect.x >= 0 && w1.rect.y >= 0 && w1.rect.r <= vp.width && w1.rect.b <= vp.height, w1 && w1.rect);
    await sleep(3000);
    const m0 = await mapAt('dialog', 0.5, 0.5);
    check('the map in it is drawn from the package (528 x 250), opens on the whole world at the smallest zoom (3), with the largest 9', !!m0 && Math.round(m0.w) === 528 && Math.round(m0.h) === 250 && m0.zoom === 3 && m0.minZoom === 3 && m0.maxZoom === 9, m0);
    const credit0 = await frame.evaluate(() => Array.from(document.querySelectorAll('[data-place=map] .leaflet-control-attribution')).map((e) => e.innerText.trim()).join(' '));
    check('the map carries its credit line (Natural Earth, OpenStreetMap contributors) and the button "Use my location" (not "Near me")', /Natural Earth/.test(credit0) && /OpenStreetMap contributors/.test(credit0) && /Use my location/.test(w1 && w1.parts.map.text) && !/Near me/.test(w1 && w1.parts.map.text), [credit0, w1 && w1.parts.map.text]);
    const ctl0 = await frame.evaluate((sel) => { const c = document.querySelector(sel), R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; }; const z = c.querySelector('.leaflet-control-zoom'), n = c.querySelector('.lively-localmap-near'); return z && n ? { map: R(c), zoom: R(z), near: R(n) } : null; }, '[data-place=map]');
    check('the zoom buttons are at the map\'s top left and "Use my location" at its top right, each within 16 px of its corner, and they do not touch', !!ctl0 && ctl0.zoom.x - ctl0.map.x <= 16 && ctl0.zoom.y - ctl0.map.y <= 16 && ctl0.map.r - ctl0.near.r <= 16 && ctl0.near.y - ctl0.map.y <= 16 && ctl0.zoom.r < ctl0.near.x, ctl0);
    check('nothing has asked for a location yet', (await geoCount()) === 0, await geoCount());

    // --- the mouse over the map draws the square it would choose, a press chooses it. At the whole-world zoom one pixel is three squares wide, so the map is first zoomed in with its own
    // buttons (real presses) until a square is several pixels across.
    for (let i = 0; i < 5; i++) { await click(page, await domRect('[data-place=map] .leaflet-control-zoom-in'), 'zoom in'); await sleep(450); }
    const mz = await mapAt('dialog', 0.5, 0.5);
    check('the zoom buttons work (five presses: zoom 3 to 8) and keep the limits (9 at most, 3 at least)', !!mz && mz.zoom === 8, mz);
    const mp0 = await dlgRect('map');
    const px = (fx, fy) => ({ x: mp0.x + mp0.w * fx, y: mp0.y + mp0.h * fy });
    await page.mouse.move(px(0.3, 0.55).x, px(0.3, 0.55).y); await sleep(500);
    let d1 = await dlg();
    check('moving the mouse over the map draws the square in the accent pink and changes nothing else (still no place chosen)', !!d1 && d1.hover >= 1 && /No location chosen yet/.test(d1.parts.name.text) && d1.parts.use.dim, d1 && [d1.hover, d1.parts.name]);
    const s1 = await pressSquareAt(0.3, 0.55); await sleep(1200);
    d1 = await dlg();
    const want1 = s1.code;
    check('the square is several pixels across at this zoom (so the press lands inside it with room to spare)', s1.cellPx >= 5 && s1.aimed === s1.code, s1);
    check('a press on the map chooses the square of the spot pressed: the code in the window is the one Node works out from the map\'s own latitude and longitude at the pixel pressed (6 digits)', !!d1 && new RegExp('code ' + want1.replace('+', '\\+')).test(d1.parts.detail.text) && /^[23456789CFGHJMPQRVWX]{6}00\+$/.test(want1), [want1, d1 && d1.parts.detail.text, s1]);
    check('...the name line says "Near ..." (a place of the package\'s own list, no network), the detail gives the size in km, "Use this location" is now lit and there is one pin and no "you are here" dot', !!d1 && /^Near /.test(d1.parts.name.text) && /A square about \d+\.\d km tall and \d+\.\d km wide/.test(d1.parts.detail.text) && !d1.parts.use.dim && d1.chosenPin === 1 && d1.mePin === 0, d1 && [d1.parts.name, d1.parts.detail, d1.chosenPin, d1.mePin]);
    const t1 = await tipOffset(want1);
    check('the pin\'s tip lies on the middle of the chosen square (within 2 px)', !!t1 && Math.abs(t1.dx) <= 2 && Math.abs(t1.dy) <= 2, t1);
    // the size said is the square's own at its latitude, worked out HERE from the code (the kernel's sizeWords is not used for the expectation)
    const c1 = PX.placeCell(want1), tall1 = 0.05 * 111.32, wide1 = tall1 * Math.cos(c1.latC * Math.PI / 180), r1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
    check('...the size said is the square\'s own at that latitude ("A square about ' + r1(tall1) + ' km tall and ' + r1(wide1) + ' km wide", worked out here from the code: a degree of longitude is shorter away from the equator)', !!d1 && d1.parts.detail.text.indexOf('A square about ' + r1(tall1) + ' km tall and ' + r1(wide1) + ' km wide') >= 0, d1 && d1.parts.detail.text);
    // the outline of the chosen square on the map: its corners are the code's own
    const cb1 = await frame.evaluate(() => { let hit = null; (function walk(m) { if (hit) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') === 'map') hit = m; (m.submorphs || []).forEach(walk); })($world);
      const r = hit && hit._ctl._chosenRect && hit._ctl._chosenRect.getBounds(); return r ? { s: r.getSouth(), w: r.getWest(), n: r.getNorth(), e: r.getEast() } : null; });
    check('the dashed outline of the chosen square has the code\'s own corners, 0.05 degree on a side (each within a millionth of a degree of what Node works out)', !!cb1 && Math.abs(cb1.s - c1.lat0) < 1e-6 && Math.abs(cb1.w - c1.lng0) < 1e-6 && Math.abs(cb1.n - (c1.lat0 + 0.05)) < 1e-6 && Math.abs(cb1.e - (c1.lng0 + 0.05)) < 1e-6, [cb1, c1]);
    // the kernel's own arithmetic (PlaceNames) against the shell's (keo-cxpost.js, worked out apart from it), by a direct call in the page: every kind of code and of point
    const codesIn = ['849VQH00+', '8FW4V700+', want1, '22222200+', 'XXXXXX00+', '849VQHF00+', '849VQHFG00+', '849VQHFG+', '849VQH00', '849vqh00+', 'G9VQHH00+', '8WVQHH00+', 'X9VQH000+', '849VQH00+22', '', 849, null, {}];
    const ptsIn = [[37.7599, -122.4148], [48.8566, 2.3522], [-90, -180], [90, 180], [0, 0], [-0.0001, -0.0001], [89.9999, 179.9999], [10, 190], [10, -190], [10, -540], [10, 540], [10, -180.0001], [10, 179.9999], [91, 0], [0, 200], [-90.0001, 0]];
    const kn = await frame.evaluate(([cs, ps]) => { const pn = lively.identity.placeNames; return { cells: cs.map((c) => pn.cellOf(c)), codes: ps.map((p) => pn.codeOf(p[0], p[1])), plain: pn.plainName('849VQH00+'), size: pn.sizeWords('849VQH00+'), sizeBad: pn.sizeWords('849VQHF00+') }; }, [codesIn, ptsIn]);
    check('STAND-IN (a direct call in the page): the kernel\'s cellOf gives exactly what the shell\'s placeCell gives for ' + codesIn.length + ' codes (the good ones and every kind of bad one), and codeOf what placeOf gives for ' + ptsIn.length + ' points (the poles, both sides of the date line, whole turns)',
      JSON.stringify(kn.cells) === JSON.stringify(codesIn.map((c) => PX.placeCell(c))) && JSON.stringify(kn.codes) === JSON.stringify(ptsIn.map((p) => PX.placeOf(p[0], p[1]))), [kn.cells.map((c) => c && c.latC), kn.codes]);
    check('STAND-IN: the name for a square with no town is the word "Location" and the code, and the size words are empty for a code that is no square', kn.plain === 'Location 849VQH00+' && kn.sizeBad === '' && /^a square about 5\.6 km tall and 4\.4 km wide$/.test(kn.size), kn);
    check('the map did not move under the pointer when it was pressed (still zoom 8)', (await mapAt('dialog', 0.5, 0.5)).zoom === 8);
    await page.screenshot({ path: path.join(WORK, 'plc-3-chosen.png') });
    // a second press moves the choice, and there is still one pin
    const s2 = await pressSquareAt(0.62, 0.35); await sleep(900);
    const d2 = await dlg(), want2 = s2.code;
    check('a second press moves the choice to the new square and there is still one pin', !!d2 && new RegExp('code ' + want2.replace('+', '\\+')).test(d2.parts.detail.text) && want2 !== want1 && d2.chosenPin === 1, [want2, want1, d2 && d2.parts.detail.text]);
    check('choosing by the map asked nobody for a location', (await geoCount()) === 0, await geoCount());

    // --- "Use my location": first with no permission, then with one
    phase = 'E2';
    const chosenBefore = want2;
    await click(page, await domRect('[data-place=map] .lively-localmap-near'), 'Use my location');
    const dn = await until(async () => { const d = await dlg(); return d && d.parts.note ? d : null; }, 20000);
    note('the note after a refusal: ' + JSON.stringify(dn && dn.parts.note));
    check('with no permission, one press asks the browser ONCE and the window says so in the amber line (and names what to do), the window stays open', !!dn && (await geoCount()) === 1 && /You can still press the map|cannot tell where you are|could not be found/.test(dn.parts.note.text), [dn && dn.parts.note, await geoCount()]);
    check('...the square chosen before is still the choice (a refusal takes nothing away) and Use is still lit', !!dn && new RegExp('code ' + chosenBefore.replace('+', '\\+')).test(dn.parts.detail.text) && !dn.parts.use.dim, dn && dn.parts.detail);
    await page.screenshot({ path: path.join(WORK, 'plc-4-refused.png') });
    // a made-up place (the middle of San Francisco) that the BROWSER is told to report: granted at the browser level only now
    await ctx.setGeolocation({ latitude: 37.7749, longitude: -122.4194 });
    await ctx.grantPermissions(['geolocation']);
    await click(page, await domRect('[data-place=map] .lively-localmap-near'), 'Use my location');
    const d3 = await until(async () => { const d = await dlg(); return d && /San Francisco/.test(d.parts.name.text) ? d : null; }, 20000);
    check('with a location given, one more press asks once more and chooses the square that holds it: "Near San Francisco", the code Node works out for those coordinates', !!d3 && (await geoCount()) === 2 && new RegExp('code ' + SF.replace('+', '\\+')).test(d3.parts.detail.text), [d3 && d3.parts, await geoCount()]);
    check('...the amber line is gone, Use is lit, there is one pin and NO "you are here" dot (only the square is kept)', !!d3 && !d3.parts.note && !d3.parts.use.dim && d3.chosenPin === 1 && d3.mePin === 0, d3 && [d3.parts.note, d3.chosenPin, d3.mePin]);
    const m3 = await mapAt('dialog', 0.5, 0.5);
    check('...the map moved to the place and shows it close (zoom 8 or 9)', !!m3 && m3.zoom >= 8 && Math.abs(m3.center.lat - 37.7749) < 0.3 && Math.abs(m3.center.lng + 122.4194) < 0.3, m3);
    const t3 = await tipOffset(SF);
    check('...the pin\'s tip lies on the middle of the square, not on the spot given (within 2 px, and the square\'s middle is not the spot)', !!t3 && Math.abs(t3.dx) <= 2 && Math.abs(t3.dy) <= 2, t3);
    await sleep(800);
    await page.screenshot({ path: path.join(WORK, 'plc-5-located.png') });

    phase = 'E3';
    // --- Use this place: the window closes, the pill takes the place
    await click(page, await dlgRect('use'), 'Use this location');
    await until(async () => (await dlg()) === null, 10000);
    check('"Use this location" closes the window and the map in it is taken down with it', (await dlg()) === null && (await frame.evaluate(() => document.querySelectorAll('.leaflet-container').length)) === 0);
    pl = await until(async () => { const p = await pill(); return p && /San Francisco/.test(p.text) ? p : null; }, 10000);
    check('the pill now reads "Near San Francisco" in the accent with a small close sign, and its tooltip gives the size and the code', !!pl && /location_on/.test(pl.text) && /accent|soft|place-on|active/i.test(pl.cls) && pl.clear && /849VQH00\+/.test(pl.tip) && /km/.test(pl.tip), pl);
    // the close sign takes it off again
    await click(page, await domRect('[data-pce=place-clear]'), 'the close sign on the pill');
    pl = await until(async () => { const p = await pill(); return p && /Add location/.test(p.text) ? p : null; }, 5000);
    check('the small close sign takes the place off: the pill reads "Add location" again and has no close sign', !!pl && !pl.clear, pl);
    // opened again, the window remembers the square chosen last in this page and opens on it, close up
    await click(page, await domRect('[data-pce=place]'), 'Add location');
    const w4 = await until(async () => { const d = await dlg(); return d && d.parts.map ? d : null; }, 20000);
    await sleep(2500);
    const m4 = await mapAt('dialog', 0.5, 0.5);
    check('opened again, the window opens close (zoom 9) on the square chosen last (San Francisco), but nothing is chosen until the person presses: "No location chosen yet" and "Use this location" dimmed', !!w4 && /No location chosen yet/.test(w4.parts.name.text) && w4.parts.use.dim && !!m4 && m4.zoom === 9 && Math.abs(m4.center.lat - 37.775) < 0.1 && Math.abs(m4.center.lng + 122.425) < 0.1, [w4 && w4.parts.name, m4]);
    // Cancel changes nothing
    await click(page, await dlgRect('cancel'), 'Cancel');
    await until(async () => (await dlg()) === null, 10000);
    pl = await pill();
    check('Cancel closes the window and the pill still reads "Add location"', (await dlg()) === null && !!pl && /Add location/.test(pl.text), pl);
    // a third time: the window is one at a time; choose and use
    await click(page, await domRect('[data-pce=place]'), 'Add location');
    await until(async () => { const d = await dlg(); return d && d.parts.map ? d : null; }, 20000);
    await click(page, await domRect('[data-pce=place]'), 'Add location (again, while the window is open)');
    await sleep(800);
    const winCount = await frame.evaluate(() => $world.submorphs.filter((m) => m.name === 'IdentityPlaceChooserDialog').length);
    check('pressing the pill while the window is open does not open a second window', winCount === 1, winCount);
    // the real press above may not reach the pill (the window lies over it), so the opening call the pill makes is called directly as well
    const winCount2 = await frame.evaluate(() => { lively.identity.PlaceChooserDialog.open({ code: null, onChosen() {} }); return $world.submorphs.filter((m) => m.name === 'IdentityPlaceChooserDialog').length; });
    check('STAND-IN (a direct call): the call the pill makes while the window is open brings that window forward and opens no second', winCount2 === 1, winCount2);
    await click(page, await domRect('[data-place=map] .lively-localmap-near'), 'Use my location');
    await until(async () => { const d = await dlg(); return d && /San Francisco/.test(d.parts.name.text) ? d : null; }, 20000);
    await click(page, await dlgRect('use'), 'Use this location');
    await until(async () => (await dlg()) === null, 10000);
    pl = await until(async () => { const p = await pill(); return p && /San Francisco/.test(p.text) ? p : null; }, 10000);
    check('the square is on the pill again', !!pl && pl.clear, pl);

    phase = 'F';
    // --- posting: title and words typed for real; the shell's question names the square; a No sends nothing, a Yes sends ONE sealed post
    const seq0 = await seqNow('ring'), w0 = outside.length;
    await frame.locator('[placeholder^="Optional"]').first().click();
    await page.keyboard.type('Bay morning', { delay: 15 });
    await frame.locator('.ProseMirror').first().click();
    await page.keyboard.type('Fog over the Bay this morning', { delay: 15 });
    const postBtn = async () => { const r = await frame.evaluate(() => { const b = Array.from(document.querySelectorAll('.pce-floating-actions button')).find((x) => /Post/.test(x.textContent)); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height }; }); if (!r) return null; const o = await frameBox(); return { x: o.x + r.x, y: o.y + r.y, w: r.w, h: r.h }; };
    await click(page, await postBtn(), 'Post');
    await waitQuestion();
    const qt = await questionText();
    note('the question: ' + qt.replace(/\s+/g, ' ').slice(0, 700));
    check('the shell\'s question names the place: "the square 849VQH00+, about 5 km across", that it is sealed with the card so only the members can see it, and that it stays with the card once posted', /the square 849VQH00\+, about 5 km across/.test(qt) && /sealed with the card/i.test(qt) && /only the members of/.test(qt) && /stays with the card once posted/.test(qt), qt);
    await page.click('#keo-confirm button[data-ans="no"]');
    await sleep(1500);
    pl = await pill();
    check('a "No" sends nothing, leaves the editor open with its words and the place on the pill', (await seqNow('ring')) === seq0 && hostWritesSince(w0).length === 0 && !!pl && /San Francisco/.test(pl.text) && await frame.evaluate(() => /Fog over the Bay/.test(document.querySelector('.ProseMirror').innerText)), [await seqNow('ring'), seq0, pl]);
    const sentence = await frame.evaluate(() => { const b = document.querySelector('.pce-floating-actions'); return b ? b.innerText.replace(/\s*\n\s*/g, ' | ') : null; });
    check('the editor says in words beside Post that the card was not posted because it was not confirmed', /not confirmed/i.test(sentence || ''), sentence);
    await sleep(10500);   // the shell does not ask again for ten seconds after a No
    await click(page, await postBtn(), 'Post again');
    await ask(true);
    const xNew = await until(async () => { const x = await reel(); return x && x.title === 'Bay morning' ? x : null; }, 30000);
    check('after a "Yes" the editor is gone and the new card comes first in the reel ("1 / 5")', !!xNew && (await navLabel()) === '1 / 5' && !(await frame.evaluate(() => !!document.querySelector('.ProseMirror'))), [xNew && xNew.title, await navLabel()]);
    const writes = hostWritesSince(w0);
    check('the host took exactly one new entry, by ONE POST to /c/ring/events', (await seqNow('ring')) === seq0 + 1 && writes.length === 1 && /\/c\/ring\/events$/.test(writes[0]), [await seqNow('ring'), seq0, writes]);
    const raw = JSON.stringify(await logOf('ring'));
    check('the host\'s log holds NO trace of the place (neither the code, nor its digits, nor a town), nor of the words or the title', !/849VQH/.test(raw) && !/8FW4V7/.test(raw) && !/San Francisco/.test(raw) && !/Fog over/.test(raw) && !/Bay morning/.test(raw));
    const openedAll = await opened('ring', eKey2, 2, [DID, E.did]);
    const mine = openedAll.map((x) => x.json).filter((j) => j.kind === 'postcard' && j.title === 'Bay morning')[0];
    check('Node opens the new entry with a member\'s key: a postcard with the title, the words and place "' + SF + '" as the LAST member, and no other extra', !!mine && mine.place === SF && eq(Object.keys(mine), ['v', 'kind', 'title', 'doc', 'place']) && paras(mine.doc).join(' ') === 'Fog over the Bay this morning', mine);
    check('the Node-made cards still open to their own places (the same three squares plus one card without)', eq(openedAll.map((x) => x.json.place || null).sort(), [null, PARIS, SF, SF, SF].sort()), openedAll.map((x) => x.json.place || null));

    phase = 'G';
    // --- the card's place line
    X = await reel();
    const P = X && X.place;
    check('the new card shows its place as a line under the title: "Near San Francisco", the code in its data, a hand and a button role (it can be pressed), a tooltip that says so and gives the size', !!P && /Near San Francisco/.test(P.text) && P.code === SF && P.hand === 'pointer' && P.role === 'button' && /Show this location on the map/.test(P.tip) && /km/.test(P.tip), P);
    check('...the glyph is the accent pink, the line sits below the title and inside the card, is not cut off, and the words start below it (92 px down, not 76)', !!P && /232, ?73, ?126/.test(P.glyph) && P.rect.y >= X.titleRect.b - 1 && P.rect.x >= X.cardRect.x && P.rect.x + P.rect.w <= X.cardRect.x + X.cardRect.w + 1 && !P.overflow && X.contentTop === 92, X);
    await page.screenshot({ path: path.join(WORK, 'plc-6-card.png') });
    const ferry = await goTo('Ferry Building');
    check('a card from another member with a place in the same square shows the same line', !!ferry && !!ferry.place && /Near San Francisco/.test(ferry.place.text) && ferry.place.code === SF, ferry);
    const seine = await goTo('Seine');
    check('a card in Paris says "Near Paris"', !!seine && !!seine.place && /Near Paris/.test(seine.place.text) && seine.place.code === PARIS, seine && seine.place);
    const nowhere = await goTo('Nowhere in particular');
    check('a card with no place has no line, and its words are where they always were (76 px)', !!nowhere && nowhere.place === null && nowhere.contentTop === 76, nowhere);

    phase = 'H';
    // --- the Map pill: the offline map of the postcards that have a place
    const mapRect0 = await mapPillRect();
    check('the Map pill is there in the quick info panel', !!mapRect0);
    const gN = await geoCount(), wq = worldSide.length, wr0 = outside.length;
    await click(page, mapRect0, 'Map');
    const L1 = await until(async () => { const m = await lmap(); return m && m.mode && m.pins.length >= 2 && m.status ? m : null; }, 40000);
    if (!L1) note('lounge map after the press: ' + JSON.stringify(await lmap()).slice(0, 1500));
    check('a press on Map opens the map in the quick info panel with no question, no request and no location asked', !!L1 && !(await questionUp()) && hostWritesSince(wr0).length === 0 && (await geoCount()) === gN, [await questionUp(), hostWritesSince(wr0), await geoCount()]);
    const pinBy = (m, code) => m.pins.filter((p) => p.code === code)[0];
    check('...one pin for each square that has postcards: San Francisco with a badge "3" and Paris with none; no pin for the card with no place', !!L1 && L1.pins.length === 2 && !!pinBy(L1, SF) && pinBy(L1, SF).badge === '3' && !!pinBy(L1, PARIS) && pinBy(L1, PARIS).badge === '', L1 && L1.pins);
    check('...the status pill says "4 postcards on the map", the credit line is there and Back is at the map\'s top left', !!L1 && L1.status === '4 postcards on the map' && /Natural Earth/.test(L1.credit) && !!L1.back && L1.back.x >= L1.box.x && L1.back.y >= L1.box.y, L1 && [L1.status, L1.credit, L1.back]);
    check('...every pin lies inside the map box (the map fitted them) and no pin is ringed (the card shown has no place)', !!L1 && L1.pins.every((p) => p.rect.x >= L1.box.x && p.rect.r <= L1.box.r && p.rect.y >= L1.box.y && p.rect.b <= L1.box.b) && L1.pins.every((p) => !p.ringed), L1 && [L1.box, L1.pins]);
    const ctl1 = await frame.evaluate(() => { const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; }; const z = document.querySelector('.leaflet-control-zoom'), n = document.querySelector('.lively-localmap-near'); return z && n ? { zoom: R(z), near: R(n) } : null; });
    check('in the lounge\'s map the zoom buttons are at the top left BELOW the Back button (not over it) and "Near me" is at the top right', !!ctl1 && !!L1 && ctl1.zoom.y >= L1.back.y + L1.back.h && ctl1.zoom.x - L1.box.x <= 16 && L1.box.r - ctl1.near.r <= 16 && ctl1.near.y - L1.box.y <= 16 && ctl1.zoom.r < ctl1.near.x, [ctl1, L1 && L1.back, L1 && L1.box]);
    await page.screenshot({ path: path.join(WORK, 'plc-7-map.png') });
    // the pointer over a pin names what is there: the author and title for one card, the count for a pile
    const tipAt = async (code) => { const r = await pinRect(code); await page.mouse.move(5, 5); await sleep(200); await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2); await sleep(700); const s = await frame.evaluate(() => Array.from(document.querySelectorAll('.leaflet-tooltip')).map((e) => e.innerText.trim())); await page.mouse.move(5, 5); await sleep(300); return s; };
    const tipPar = await tipAt(PARIS), tipSf = await tipAt(SF);
    check('the pointer over the Paris pin says who and what ("emma@host \u2014 Seine") and over the pile "3 postcards"', tipPar.length === 1 && /^emma@.+ \u2014 Seine$/.test(tipPar[0]) && tipSf.length === 1 && tipSf[0] === '3 postcards', [tipPar, tipSf]);
    // a press on the Paris pin shows its card and rings it
    await click(page, await pinRect(PARIS), 'the Paris pin');
    X = await until(async () => { const x = await reel(); return x && x.title === 'Seine' ? x : null; }, 10000);
    let L2 = await lmap();
    check('a press on the Paris pin shows the Seine card in the reel and rings that pin (and only that one)', !!X && !!L2 && pinBy(L2, PARIS).ringed && !pinBy(L2, SF).ringed, [X && X.title, L2 && L2.pins]);
    // the San Francisco pin holds three cards: a list
    await click(page, await pinRect(SF), 'the San Francisco pin');
    const L3 = await until(async () => { const m = await lmap(); return m && m.list ? m : null; }, 10000);
    check('a press on the pin with three postcards opens a list headed "3 postcards near San Francisco", one row for each card with the name@host and a picture, inside the map box', !!L3 && /3 postcards near San Francisco/.test(L3.list.heading) && L3.rows.length === 3 && L3.rows.every((r) => r.img && /@/.test(r.text)) && L3.list.rect.x >= L3.box.x - 1 && L3.list.rect.r <= L3.box.r + 1 && L3.list.rect.b <= L3.box.b + 1 && L3.list.rect.y >= L3.box.y - 1, L3 && [L3.list, L3.rows]);
    check('...the rows carry the titles Bay morning, Ferry Building and Golden Gate', !!L3 && ['Bay morning', 'Ferry Building', 'Golden Gate'].every((t) => L3.rows.some((r) => r.text.indexOf(t) >= 0)), L3 && L3.rows);
    await page.screenshot({ path: path.join(WORK, 'plc-8-list.png') });
    // Escape closes it, a second press opens it, a press on the map's empty part closes it
    await page.keyboard.press('Escape'); await sleep(400);
    check('Escape closes the list', !(await lmap()).list);
    await click(page, await pinRect(SF), 'the San Francisco pin'); await sleep(500);
    check('a second press opens it again', !!(await lmap()).list);
    const mb = (await lmap()).box, ob = await frameBox();
    await page.mouse.click(ob.x + mb.x + 30, ob.y + mb.b - 70); await sleep(400);
    check('a press on an empty part of the map closes it', !(await lmap()).list);
    await click(page, await pinRect(SF), 'the San Francisco pin'); await sleep(500);
    const L4 = await lmap();
    const rowFerry = L4.rows.filter((r) => /Ferry Building/.test(r.text))[0];
    await click(page, { x: ob.x + rowFerry.rect.x, y: ob.y + rowFerry.rect.y, w: rowFerry.rect.w, h: rowFerry.rect.h }, 'the Ferry Building row');
    X = await until(async () => { const x = await reel(); return x && x.title === 'Ferry Building' ? x : null; }, 10000);
    const L5 = await lmap();
    check('a press on a row shows that card in the reel, closes the list and rings the San Francisco pin', !!X && !L5.list && pinBy(L5, SF).ringed && !pinBy(L5, PARIS).ringed, [X && X.title, L5 && L5.list, L5 && L5.pins]);
    // the place line of a card, with the map open, moves the map to that square
    X = await goTo('Seine');
    await click(page, { x: (await frameBox()).x + X.place.rect.x, y: (await frameBox()).y + X.place.rect.y, w: X.place.rect.w, h: X.place.rect.h }, 'the place line of the Seine card');
    await sleep(1800);
    const mm = await mapAt('lounge', 0.5, 0.5);
    const L6 = await lmap();
    check('with the map open, a press on a card\'s place line moves the map to that square, close up (zoom 9), and rings its pin', !!mm && mm.zoom === 9 && Math.abs(mm.center.lat - 48.8566) < 0.2 && Math.abs(mm.center.lng - 2.35) < 0.2 && pinBy(L6, PARIS).ringed, [mm, L6 && L6.pins]);
    // Back
    await click(page, { x: ob.x + L6.back.x, y: ob.y + L6.back.y, w: L6.back.w, h: L6.back.h }, 'Back');
    await sleep(1500);
    const L7 = await lmap();
    check('Back puts the quick info panel (the pills) back and the map is gone', !!L7 && !L7.mode && !L7.panelMap && !!(await mapPillRect()), L7 && [L7.mode, L7.panelMap]);
    // the place line with the map CLOSED opens it on that square
    X = await goTo('Golden Gate');
    await click(page, { x: (await frameBox()).x + X.place.rect.x, y: (await frameBox()).y + X.place.rect.y, w: X.place.rect.w, h: X.place.rect.h }, 'the place line of the Golden Gate card');
    const L8 = await until(async () => { const m = await lmap(); return m && m.mode && m.pins.length === 2 ? m : null; }, 30000);
    await sleep(1500);
    const mm8 = await mapAt('lounge', 0.5, 0.5);
    check('a press on a place line with the map closed opens the map on that square at the closest zoom, its pin ringed', !!L8 && !!mm8 && mm8.zoom === 9 && Math.abs(mm8.center.lat - 37.7749) < 0.2 && pinBy(await lmap(), SF).ringed, [mm8, L8 && L8.pins]);
    await page.screenshot({ path: path.join(WORK, 'plc-9-focus.png') });
    check('from the first press on Map to here the world frame asked no host for anything, and nothing outside the package was fetched', worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x)).length === 0 && hostShaped.length === 0, [worldSide.slice(n0), hostShaped]);
    note('requests of the page itself since the map was first opened: ' + JSON.stringify(outside.slice(wr0).filter((x) => x.indexOf(origin) >= 0)));

    phase = 'J';
    // --- a PUBLIC constellation takes no place: its editor has no pill (the shell would refuse it), and nothing else about its editor changes
    p1 = keoCall(frame, 'cx.create', { name: 'plaza', host: H.host, join: 'open' }); await ask(true); r = await p1;
    check('(setup) the page makes a constellation that is not private', r.ok && r.r.sealed === false, r);
    await frame.evaluate((ad) => window.keo.call('world.go', { kind: 'lounge', address: ad }, 60000).then(() => null, () => null), addr('plaza')).catch(() => {});
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the lounge of plaza is open and its controller taken', await grab(frame));
    await sleep(2500);
    const isPub = await frame.evaluate(() => window.__lng && window.__lng._space && window.__lng._space.isPrivate === false);
    check('(setup) the shell says plaza is not private', !!isPub);
    await click(page, await createRect(), '+ Postcard');
    const ed2 = await until(async () => frame.evaluate(() => !!document.querySelector('.ProseMirror') && !!document.querySelector('.pce-floating-actions')), 30000);
    check('in a constellation that is not private the editor opens with Post and no place pill (a place is only for sealed cards)', !!ed2 && await frame.evaluate(() => !document.querySelector('[data-pce=place]') && !!Array.from(document.querySelectorAll('.pce-floating-actions button')).find((b) => /Post/.test(b.textContent))));
    await page.screenshot({ path: path.join(WORK, 'plc-10-public-editor.png') });

    phase = 'I';
    // --- a private constellation whose cards have no place: the map says so and how to give one; then a narrow window
    p1 = keoCall(frame, 'cx.create', { name: 'bare', host: H.host, join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the page makes a private constellation "bare"', r.ok && r.r.sealed === true && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.post', { address: addr('bare'), card: card('A card with no place here', { title: 'Plain' }) }); await ask(true); r = await p1;
    check('(setup) the page posts one card with no place', r.ok, r);
    await frame.evaluate((ad) => window.keo.call('world.go', { kind: 'lounge', address: ad }, 60000).then(() => null, () => null), addr('bare')).catch(() => {});
    frame = await waitForWorld(page, 'lounge');
    check('(setup) the lounge of bare is open and its controller taken', await grab(frame));
    await sleep(2500);
    await click(page, await mapPillRect(), 'Map');
    const E1 = await until(async () => { const m = await lmap(); return m && m.mode && m.box && m.status && !/^Reading/.test(m.status) && (await mapAt('lounge', 0.5, 0.5)) ? m : null; }, 40000);
    check('with no postcard placed the status says so and how to give one, and there is no pin', !!E1 && E1.status === 'No postcard has a location yet. Add one when you write a card.' && E1.pins.length === 0, E1 && [E1.status, E1.pins]);
    const mz2 = await mapAt('lounge', 0.5, 0.5);
    check('...the map shows the whole world at its smallest zoom (2), nothing over it but the controls and the credit', !!mz2 && mz2.zoom === 2 && mz2.minZoom === 2, mz2);
    await page.screenshot({ path: path.join(WORK, 'plc-11-empty.png') });
    await page.setViewportSize({ width: 700, height: 800 });
    await sleep(2500);
    const N1 = await lmap();
    const sizes = await frame.evaluate(() => { let box = null; (function walk(m) { if (box) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') !== 'map') box = m; (m.submorphs || []).forEach(walk); })($world); const s = box._ctl._map.getSize(), b = box.renderContext().shapeNode.getBoundingClientRect(); return { leaflet: { w: s.x, h: s.y }, box: { w: b.width, h: b.height } }; });
    check('in a 700 px window the map has a size, Leaflet knows it (the same as its box, within 1 px), and the status, Back, zoom, "Near me" and the credit lie inside it', !!N1 && N1.box.w > 200 && Math.abs(sizes.leaflet.w - sizes.box.w) <= 1 && Math.abs(sizes.leaflet.h - sizes.box.h) <= 1 && N1.statusRect.x >= N1.box.x && N1.statusRect.r <= N1.box.r && N1.statusRect.b <= N1.box.b && !!N1.back && N1.back.x >= N1.box.x, [N1 && N1.box, sizes, N1 && N1.statusRect]);
    const ctl2 = await frame.evaluate(() => { const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom }; }; const z = document.querySelector('.leaflet-control-zoom'), n = document.querySelector('.lively-localmap-near'), c = document.querySelector('.leaflet-control-attribution'); return z && n && c ? { zoom: R(z), near: R(n), credit: R(c) } : null; });
    check('...the zoom buttons are at the top left below Back, "Near me" at the top right, and they do not touch', !!ctl2 && !!N1 && ctl2.zoom.y >= N1.back.y + N1.back.h && ctl2.zoom.r < ctl2.near.x && ctl2.near.r <= N1.box.r && ctl2.credit.r <= N1.box.r + 1 && ctl2.credit.b <= N1.box.b + 1, [ctl2, N1 && N1.back]);
    await page.screenshot({ path: path.join(WORK, 'plc-12-narrow.png') });
    await page.setViewportSize({ width: 1500, height: 900 });
    await sleep(1500);

    phase = 'I2';
    // --- ONE card with a location in bare: the words say "1 postcard" (singular), the map fits the one pin by going as close as it goes; a later read does not move a map the person has moved
    p1 = keoCall(frame, 'cx.post', { address: addr('bare'), card: card('A card from the bay', { title: 'Bay only', place: SF }) }); await ask(true); r = await p1;
    check('(setup) the page posts ONE card that names a location, in bare', r.ok, r);
    {
      const L0 = await lmap(), ob = await frameBox();
      await click(page, { x: ob.x + L0.back.x, y: ob.y + L0.back.y, w: L0.back.w, h: L0.back.h }, 'Back');
      await until(async () => { const m = await lmap(); return m && !m.mode ? m : null; }, 15000);
      await sleep(1500);
      await click(page, await mapPillRect(), 'Map');
    }
    const I2 = await until(async () => { const m = await lmap(); return m && m.mode && m.status && !/^Reading/.test(m.status) && m.pins.length ? m : null; }, 40000);
    check('one card with a location: the status says "1 postcard on the map" (singular), and there is one pin with no number on it, on that square', !!I2 && I2.status === '1 postcard on the map' && I2.pins.length === 1 && I2.pins[0].code === SF && I2.pins[0].badge === '', I2 && [I2.status, I2.pins]);
    await sleep(1500);
    const z1 = await mapAt('lounge', 0.5, 0.5), sfc = PX.placeCell(SF);
    check('...the map fits the ONE pin by going as close as it goes (zoom 9), centred on the pin\'s square', !!z1 && z1.zoom === 9 && Math.abs(z1.center.lat - sfc.latC) < 0.02 && Math.abs(z1.center.lng - sfc.lngC) < 0.02, z1);
    // STAND-IN: a later read of the postcards (the lounge's own reading, called directly; a real one comes after a post or a new order) must not move a map the person has moved
    await frame.evaluate(() => { let box = null; (function walk(m) { if (box) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') !== 'map') box = m; (m.submorphs || []).forEach(walk); })($world);
      box._ctl._map.setView([0, 0], 4, { animate: false }); window.__lng._loadMapPins(); });
    await until(async () => { const m = await lmap(); return m && m.status === '1 postcard on the map' && m.pins.length === 1 ? m : null; }, 20000);
    await sleep(1200);
    const z2 = await mapAt('lounge', 0.5, 0.5);
    check('STAND-IN: a later read of the postcards does not move a map the person has moved (still zoom 4, centred on 0, 0)', !!z2 && z2.zoom === 4 && Math.abs(z2.center.lat) < 0.5 && Math.abs(z2.center.lng) < 0.5, z2);
    // STAND-IN: the map's own calls, made directly: a new list of pins takes the old markers off, and a list opened at the right and bottom edges is moved back inside
    const dc = await frame.evaluate(([paris]) => {
      let box = null; (function walk(m) { if (box) return; if (m._ctl && m._ctl._map && m.renderContext && m.renderContext().shapeNode.getAttribute('data-place') !== 'map') box = m; (m.submorphs || []).forEach(walk); })($world);
      box.setPins([{ code: paris, count: 2, tip: 'two' }], false);
      const pins = Array.from(document.querySelectorAll('[data-pin]')).map((p) => p.getAttribute('data-pin'));
      const W = box.getExtent().x, H = box.getExtent().y;
      box.showList('Two cards', [{ id: 'a', title: 'One', who: 'x' }, { id: 'b', title: 'Two', who: 'y' }], { x: W - 4, y: H - 4 }, function () {});
      const l = document.querySelector('[data-places=list]'), lr = l.getBoundingClientRect(), mr = box.renderContext().shapeNode.getBoundingClientRect();
      const out = { pins, W, H, left: lr.left - mr.left, top: lr.top - mr.top, right: lr.right - mr.left, bottom: lr.bottom - mr.top };
      box.hideList();
      return out;
    }, [PARIS]);
    check('STAND-IN: setting a new list of pins takes the old markers off (only the new pin is on the map)', eq(dc.pins, [PARIS]), dc.pins);
    check('STAND-IN: a list opened by a pin at the bottom right corner of the map lies wholly inside it, at least 8 px from the edges, and to the LEFT of the pin (at least 16 px from it)', dc.left >= 7.5 && dc.top >= 7.5 && dc.bottom <= dc.H - 7.5 && dc.right <= dc.W - 7.5 && dc.right <= dc.W - 4 - 16 + 1, dc);
    await page.screenshot({ path: path.join(WORK, 'plc-13-single.png') });

    phase = 'Z';
    const mineZ = worldSide.slice(n0).filter((x) => !/youtube\.com\/iframe_api/.test(x));
    note('world-side requests in the whole run: ' + JSON.stringify(worldSide.slice(n0)));
    check('in the whole run the world frame asked no host for anything: no request outside the package, none for a path only a host answers (/@handle, /c/, /dids/)', mineZ.length === 0 && hostShaped.length === 0, [mineZ, hostShaped]);
    const allowedWrites = outside.filter((x) => x.indexOf(origin) >= 0 && !/^GET /.test(x));
    check('every write the page made to the host is a POST of events, handles or a certificate: nothing to a map or place service', allowedWrites.every((x) => /^POST /.test(x)) && !outside.some((x) => !/localhost|127\.0\.0\.1/.test(x)), allowedWrites.concat(outside.filter((x) => !/localhost|127\.0\.0\.1/.test(x))));
    const real = errors.filter((e) => !/Geolocation access has been blocked/.test(e));
    check('no page error was raised in the whole run (the browser\'s own note about a blocked location left out)', real.length === 0, real);
    note('errors seen: ' + JSON.stringify(errors));
  } catch (e) {
    failed++; console.log('FAIL [' + phase + '] the run stopped: ' + (e && e.stack || e));
  } finally {
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closing */ } }
    await ctx.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
