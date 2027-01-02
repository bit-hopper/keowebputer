// What the browser tests of the postcards page share (keo-studio-wire-test.js, keo-studio-ui-test.js, keo-homestar-postcards-ui-test.js): a browser with the package loaded and a virtual authenticator, an identity, the
// page itself, and pictures made here. Nothing in it is a check of its own.
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ID = 'keoapnoighmdpncpbfffhcdgdjgjmpdn';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v || Date.now() - t > (ms || 8000)) return v; await sleep(60); } };

const state = { passed: 0, failed: 0, phase: 'start' };
const check = (name, ok, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && detail !== undefined ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) state.passed++; else state.failed++; };
const note = (s) => console.log('NOTE ' + s);

// A png of w x h points. paint(x, y) -> [r, g, b, a]
function png(w, h, paint) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const part = (type, data) => { const len = Buffer.alloc(4), c = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const head = Buffer.alloc(13), raw = Buffer.alloc((w * 4 + 1) * h);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(paint(x, y)).copy(raw, y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}

const worldOf = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
// The world frame once it runs as `kind` (and, for the postcards page, once it has drawn what it holds and the menu bar and the presence panel are there)
async function world(page, kind) {
  const f = await until(async () => { const w = worldOf(page); return w && await w.evaluate((k) => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k
    && (k !== 'postcards' ? window.$world.submorphs.length : (document.querySelector('.kps, .kpa') && window.$world.get(/^MenuBar/) && window.$world.submorphs.some((m) => m.name === 'AmbientPresencePanel')))), kind) ? w : null; }, 25000);
  if (!f) throw new Error('the world did not start as ' + kind);
  return f;
}
const call = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 20000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
// A move to another world ends the frame that asked, so its answer may never come
const go = async (page, frame, args, kind) => { await frame.evaluate((a) => { window.keo.call('world.go', a, 60000).catch(() => {}); }, args).catch(() => {}); await sleep(300); return world(page, kind || args.kind); };

// Where a morph of the world is on the browser window, in points, for a real mouse: the middle of the morph named `name` and the rectangle. The world frame lies inside the shell's page, so its
// own coordinates are moved by the frame's place. A morph is built again whenever the homestar is drawn again (a resize, an answer), so the place is read until two readings a moment apart are
// the same, and null is given when there is no such morph.
async function pointOf(frame, name) {
  const read = () => frame.evaluate((n) => { const m = window.$world && $world.get(n); if (!m) return null; const b = m.renderContext().shapeNode.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }, name).catch(() => null);
  let a = null;
  for (let i = 0; i < 40; i++) { const b = await read(); if (b && a && b.every((v, k) => Math.abs(v - a[k]) < 0.5)) { const off = await (await frame.frameElement()).boundingBox(); return { x: off.x + b[0] + b[2] / 2, y: off.y + b[1] + b[3] / 2, rect: [off.x + b[0], off.y + b[1], b[2], b[3]] }; } a = b; await sleep(250); }
  return null;
}
// A real press and release at the middle of a morph of the world
async function pressMorph(page, frame, name) {
  const p = await pointOf(frame, name);
  if (!p) throw new Error('no morph named ' + name + ' held still');
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up();
  return p;
}

// run(page, tools): what a test does. tools: { ctx, outside(): what was asked for outside the package, errors }
async function start({ REPO, EXT, WORK }, opts, run) {
  const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core')), headless = !!process.env.KEO_HEADLESS;
  fs.mkdirSync(WORK, { recursive: true });
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'p' + process.pid), Object.assign({ headless, viewport: opts.viewport || { width: 1360, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT));
  const errors = [], asked = [], dialogs = [];
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push('[' + state.phase + '] ' + String(e.stack || e.message).slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|youtube\.com|Geolocation/.test(m.text())) errors.push('console [' + state.phase + '] ' + m.text().slice(0, 200)); });
    page.on('request', (r) => { if (!/^(chrome-extension|blob|data|about):/.test(r.url()) && !/youtube\.com/.test(r.url())) asked.push('[' + state.phase + '] ' + r.url().slice(0, 120)); });
    page.on('dialog', (d) => { dialogs.push(d.type()); d.accept().catch(() => {}); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    await until(() => page.goto(`chrome-extension://${ID}/start.html`).then(() => true), 15000);
    await run(page, { ctx, errors, asked, dialogs });
    check('the test ran to its end', true);
  } catch (e) {
    check('the test ran to its end (stopped in: ' + state.phase + ')', false, String(e && e.stack).slice(0, 700));
  } finally { await ctx.close().catch(() => {}); }
  console.log((state.failed ? 'FAILED: ' + state.failed + ', passed ' : 'ALL PASSED: ') + state.passed);
  process.exit(state.failed ? 1 : 0);
}
module.exports = { ID, sleep, until, check, note, png, world, worldOf, call, go, start, pointOf, pressMorph, phase: (p) => { state.phase = p; } };
