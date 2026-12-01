// Approving a new device when a clock is wrong: shell/keo-identity.js enrollGrant refuses, in plain words and BEFORE the passkey is asked,
// when this device's clock is behind the identity's history (the date it would write is refused by every verifier) or when the new device's
// clock, as written on its request, is well ahead of this one. Two browsers, each with the package under its own extension id, each with a
// virtual authenticator. The clocks are moved by a wrapper around Date in each page (the test sets `window.__skew`, in milliseconds).
// Usage: [KEO_HEADLESS=1] node keo-enroll-clock-test.js <repo root> <package folder> <work dir>   (headed unless KEO_HEADLESS=1)
// Shows: the refusals and their sentences; that no passkey assertion was made on a refusal (the virtual authenticator's signature counter
// does not move, and does move on a grant); that a clock a few minutes off is still accepted; the date written in the event is the clock read.
// NOT shown: a real authenticator, a real clock changed in the operating system, the dialog's own rendering of the sentence, the desktop app.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage, buildSecond } = require('./two-origins.js');
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60 * 1000;
let passed = 0, failed = 0;
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const call = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, err: (e && e.name) + ': ' + (e && e.message) }; }
}, [fn.toString(), arg]);

async function launch(dir, profile) {
  const ctx = await chromium.launchPersistentContext(path.join(WORK, profile), Object.assign({ headless, viewport: { width: 1100, height: 760 },
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--host-resolver-rules=MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND'] }, headless ? { channel: 'chromium' } : {}));
  // The page's clock: Date and Date.now move by window.__skew. Set before any script of the page runs, every time it loads.
  await ctx.addInitScript(() => {
    const Real = Date; window.__skew = 0;
    class Skewed extends Real { constructor(...a) { if (a.length === 0) super(Real.now() + window.__skew); else super(...a); } static now() { return Real.now() + window.__skew; } }
    window.Date = Skewed;
  });
  await sleep(2500);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR ' + e.message.slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
  return { ctx, page, signCount };
}

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const second = buildSecond(REPO, WORK), EXT_B = second.dir, ID_A = idOfPackage(EXT), ID_B = second.id;
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed'));
  check('the two packages are two different origins', ID_A !== ID_B);
  const A = await launch(EXT, 'profile-clock-a'), B = await launch(EXT_B, 'profile-clock-b');
  try {
    await A.page.goto(`chrome-extension://${ID_A}/start.html#guest`);
    await B.page.goto(`chrome-extension://${ID_B}/start.html#guest`);
    await sleep(3000);
    const skew = (side, ms) => side.page.evaluate((m) => { window.__skew = m; }, ms);
    const made = await call(A.page, () => window.keoIdentity.create({ label: 'Clock test A' }));
    check('A: an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did) && made.r.session, made);
    const DID = made.r.did;
    const req = async (label) => { const r = await call(B.page, (l) => window.keoIdentity.enrollRequest({ label: l }), label); return r; };
    const grant = (R) => call(A.page, (a) => window.keoIdentity.enrollGrant(a), { did: DID, request: R.request, confirm: R.words.join(' ') });

    // ---- a clock that is behind the identity's history
    const R1 = (await req('first')).r;
    check('B: a request is made', !!(R1 && R1.request && R1.words.length === 8), R1);
    const c0 = await A.signCount();
    await skew(A, -30 * MIN);
    const g1 = await grant(R1);
    check('A with its clock 30 minutes behind: approving is refused, naming the clock and the minutes', !g1.ok && /clock is about 3[01] minutes behind the latest change/.test(g1.err) && /Check the date and time/.test(g1.err), g1);
    check('...and no passkey assertion was made for it (the authenticator\'s counter did not move)', (await A.signCount()) === c0, { before: c0, after: await A.signCount() });
    await skew(A, -5 * MIN);
    const t5 = Date.now();
    const g2 = await grant(R1);
    check('A with its clock 5 minutes behind (inside the allowance): the same request is approved', g2.ok && g2.r && g2.r.event && g2.r.event.type === 'add-authority', g2);
    check('...and the passkey WAS asked this time (the counter moved: so the check above is a real measure)', (await A.signCount()) > c0, { before: c0, after: await A.signCount() });
    const written = g2.ok ? Date.parse(g2.r.event.time) : NaN;
    check('...and the date written in the event is the clock that was read (5 minutes behind the real time, to within 30 seconds)', Math.abs(written - (t5 - 5 * MIN)) < 30000, { written: g2.ok && g2.r.event.time, expected: new Date(t5 - 5 * MIN).toISOString() });
    await skew(A, 0);

    // ---- a new device whose clock is ahead
    const c1 = await A.signCount();
    await skew(B, 60 * MIN);
    const R2 = (await req('second')).r;
    await skew(B, 0);
    const g3 = await grant(R2);
    check('B with its clock an hour ahead when it made its request: approving is refused, naming the other device and the minutes', !g3.ok && /The other device's clock is about (59|60|61) minutes ahead of this one\. Set the right date and time on both devices, then try again\./.test(g3.err), g3);
    check('...and no passkey assertion was made for it', (await A.signCount()) === c1, { before: c1, after: await A.signCount() });
    await skew(B, 5 * MIN);
    const R3 = (await req('third')).r;
    await skew(B, 0);
    const g4 = await grant(R3);
    check('B with its clock 5 minutes ahead (inside the allowance): approved', g4.ok && g4.r && g4.r.event && g4.r.event.type === 'add-authority', g4);

    // ---- both clocks right
    // (a fourth request is not made: a fourth passkey creation on one virtual authenticator fails here with NotAllowedError, with or without
    // the clock wrapper, which is not what this test is about; so the first request, made with right clocks, is approved once more)
    const g5 = await grant(R1);
    check('both clocks right: the first request is approved again, and the date written is within a minute of the real time', g5.ok && Math.abs(Date.parse(g5.r.event.time) - Date.now()) < 60000, g5);
    // the grant is the same shape as before: the log and the sealed secret travel with it
    check('the grant still carries the log, the signed event and the sealed secret', g5.ok && !!(g5.r.inception && g5.r.sigs && Array.isArray(g5.r.events) && typeof g5.r.sealed === 'string'), g5.ok && Object.keys(g5.r));
  } finally { await A.ctx.close(); await B.ctx.close(); }
  console.log(passed + ' passed, ' + failed + ' failed' + (headless ? ' (HEADLESS)' : ' (headed)'));
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH ' + (e && e.stack || e)); process.exit(2); });
