// The hybrid link grant between the browser extension and the DESKTOP APP (the keo-desktop repo, started by its own entry on a package
// built with `node extension/build.js <folder> --desktop`), in both directions, with virtual authenticators. The desktop app is attached over
// a debugging port (a test-only flag, never part of the app) and stopped by the PID started here, nothing else.
// Usage: [KEO_HEADLESS=1] node keo-enroll-hybrid-desktop-test.js <repo root> <extension package> <work dir> <desktop repo> <desktop package>
//   (the extension side is headless with KEO_HEADLESS=1; the app's window is always drawn)
// Origins: the extension's is chrome-extension://<id> with that as passkey rpId, the app's is https://keo.test with rpId keo.test.
// Shown: the request from either side carries the X-Wing key, the grant from either side carries its ciphertext, the secret arrives and is the
// same on both (data sealed on one opens on the other), and the new side refused a version 1 reply to its version 2 request, in the app too.
// NOT shown: a real authenticator (scripts/real.js and tests/keo-enroll-real.js), another operating system, the dialog (tests/keo-enroll-ui-test.js).
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });

async function addAuthenticator(ctx, page) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
}
async function launchExt(dir, profile) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  await sleep(2500);
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
  await addAuthenticator(ctx, page);
  return { ctx, page, errors, close: () => ctx.close() };
}
async function launchDesktop(d) {
  const ud = path.join(WORK, 'userdata-hybrid-desktop');
  fs.rmSync(ud, { recursive: true, force: true }); fs.mkdirSync(ud, { recursive: true });
  const port = await freePort();
  const exe = require(path.join(d.repo, 'node_modules', 'electron'));
  const env = Object.assign({}, process.env, { KEO_USER_DATA: ud }); delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, [d.repo, '--package', d.pkg, '--remote-debugging-port=' + port], { env, stdio: 'ignore' });
  const exited = new Promise((r) => child.on('exit', r));
  console.log('INFO desktop app started, pid ' + child.pid);
  let browser = null;
  try {
    for (let i = 0; i < 60 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port); } catch (e) { await sleep(500); } }
    if (!browser) throw new Error('could not attach to the desktop app');
    let page = null;
    for (let i = 0; i < 100 && !page; i++) { page = browser.contexts()[0].pages().find((p) => /^https:\/\/keo\.test\//.test(p.url())) || null; if (!page) await sleep(500); }
    if (!page) throw new Error('the desktop app opened no window on https://keo.test');
    const errors = []; page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    await addAuthenticator(browser.contexts()[0], page);
    return { page, errors, close: async () => { try { await browser.close(); } catch (e) {} child.kill(); await exited; } };
  } catch (e) { try { if (browser) await browser.close(); } catch (x) {} child.kill(); await exited; throw e; }
}

// One direction: `oldSide` holds `did` and grants, `newSide` asks. Returns nothing; every step is a check.
async function link(label, oldSide, newSide, did, newName) {
  const req = await call(newSide.page, (n) => window.keoIdentity.enrollRequest({ label: n }), newName);
  check(label + ': the new side makes a version 2 request with an X-Wing key of 1216 bytes', req.ok && req.r.request.v === 2 && req.r.request.pq && Buffer.from(req.r.request.pq.key, 'base64url').length === 1216, req.ok ? req.r.request.v : req);
  if (!req.ok) return;
  const gr = await call(oldSide.page, (a) => window.keoIdentity.enrollGrant(a), { did, request: req.r.request, confirm: req.r.words.join(' ') });
  check(label + ': the old side answers with a version 2 grant and a ciphertext of 1120 bytes', gr.ok && gr.r.v === 2 && gr.r.pq && Buffer.from(gr.r.pq.ct, 'base64url').length === 1120, gr.ok ? gr.r.v : gr);
  if (!gr.ok) return;
  const asClassic = JSON.parse(JSON.stringify(gr.r)); asClassic.v = 1; delete asClassic.pq;
  const pre = await call(newSide.page, (g) => window.keoIdentity.enrollPreview(g), gr.r), words = pre.ok ? pre.r.words.join(' ') : '';
  const down = await call(newSide.page, (a) => window.keoIdentity.enrollComplete(a), { grant: asClassic, confirm: words });
  check(label + ': a version 1 reply to the version 2 request is refused, saying the other side is older', !down.ok && /older version of keo/.test(down.err), down);
  const done = await call(newSide.page, (a) => window.keoIdentity.enrollComplete(a), { grant: gr.r, confirm: words });
  check(label + ': the right reply completes: two passkeys, on two origins', done.ok && done.r.did === did && done.r.authorityKeys === 2, done);
  const sealed = await call(oldSide.page, async () => { const wk = window.keoIdentity.sessionWorldKey(), iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv: Array.from(iv), ct: Array.from(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wk.key, new TextEncoder().encode('sealed by the old side')))) }; });
  const opened = await call(newSide.page, async (s) => new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(s.iv) }, window.keoIdentity.sessionWorldKey().key, new Uint8Array(s.ct))), sealed.r);
  check(label + ': data sealed on the old side opens on the new one: it is the same account secret', opened.ok && opened.r === 'sealed by the old side', opened);
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const di = process.argv.indexOf('--desktop');
  const desk = { repo: path.resolve(process.argv[5] || ''), pkg: path.resolve(process.argv[6] || '') };
  if (!process.argv[5] || !process.argv[6] || !fs.existsSync(path.join(desk.repo, 'node_modules', 'electron')) || !fs.existsSync(path.join(desk.pkg, 'desktop.json'))) {
    console.error('usage: node tests/keo-enroll-hybrid-desktop-test.js <repo root> <extension package> <work dir> <desktop repo, with node_modules> <desktop package built with --desktop>'); process.exit(2);
  }
  console.log('MODE extension side ' + (headless ? 'HEADLESS' : 'headed') + ', desktop app window drawn');
  const ID_A = idOfPackage(EXT);
  let A = null, D = null;
  try {
    A = await launchExt(EXT, 'profile-ehd-a');
    await A.page.goto(`chrome-extension://${ID_A}/start.html#guest`);
    D = await launchDesktop(desk);
    await sleep(3000);
    const origins = [await A.page.evaluate(() => location.origin), await D.page.evaluate(() => location.origin)];
    check('the two sides are the extension and the desktop app, on two origins', origins[0] === 'chrome-extension://' + ID_A && origins[1] === 'https://keo.test', origins);
    const has = (p) => call(p, () => !!(window.keoIdentity && window.keoMlkem && window.keoMlkem.xwing && window.keoEnroll));
    const ready = [await has(A.page), await has(D.page)];
    check('both shell pages have the identity module, the X-Wing code and the link dialog', ready.every((r) => r.ok && r.r === true), ready);

    // direction 1: the identity is on the extension, the desktop app asks
    const made = await call(A.page, () => window.keoIdentity.create({ label: 'Hybrid ext' }));
    check('extension: an identity is made', made.ok && /^did:keo:/.test(made.r.did), made);
    await link('extension grants to the desktop app', A, D, made.r.did, 'Hybrid desktop');

    // direction 2: another identity is made on the desktop app, the extension asks
    await call(D.page, () => window.keoIdentity.signOut());
    const made2 = await call(D.page, () => window.keoIdentity.create({ label: 'Hybrid desk' }));
    check('desktop app: a second identity is made', made2.ok && /^did:keo:/.test(made2.r.did), made2);
    await call(A.page, () => window.keoIdentity.signOut());
    await link('desktop app grants to the extension', D, A, made2.r.did, 'Hybrid ext asks');
    check('no error from the pages', A.errors.length === 0 && D.errors.length === 0, { a: A.errors, d: D.errors });
  } catch (e) {
    failed++; console.log('FAIL the test crashed: ' + (e && e.stack || e));
  } finally {
    if (A) await A.close().catch(() => {}); if (D) await D.close().catch(() => {});
  }
  console.log(passed + ' passed, ' + failed + ' failed' + (headless ? ' (extension side HEADLESS)' : ' (headed)'));
  process.exit(failed ? 1 : 0);
})();
