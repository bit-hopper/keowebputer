// Forgetting a host's pinned key (shell/keo-hostclient.js forget and holdsFor, shell/shell.js op host.forget) against REAL keo-server hosts started on
// loopback ports by this test (the host's own code, lib/server.js, from the sibling repository) and a virtual authenticator.
// Usage: [KEO_HEADLESS=1] node tests/keo-hostforget-test.js <repo root> <package folder> <work dir> <keo-server folder>
//        (headed unless KEO_HEADLESS=1; use a FRESH work dir each run)
// Parts:
//   A  the package has the two functions; nobody signed in is refused, directly and through the bridge, with no question
//   B  setup: one identity holds a name on host two (which pins its key) and one on host one; host two is then swapped for another host with another
//      key on the same address (what a reset does); every way of reaching it is refused and the refusal is NAMED `HostKeyChanged` (the screen's cue)
//   C  the op host.forget through the bridge: refusals that ask nothing (a bad host, a host this device holds nothing for), the question (names the
//      host and what goes, red Forget button, Cancel), a Cancel changes nothing and sends nothing, a Forget removes the pin and the names kept for THAT
//      host only, nothing is sent to any host, no passkey is asked
//   D  afterwards: the new host is believed (a claim there works and pins the NEW key), the other host's pin and name are untouched and still guard it
//      (a second swap of host one is still refused)
// NOT shown: a real authenticator, a screen (the kernel's button is tested in keo-hostforget-ui-test.js), a second identity on the same device, TLS.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostforget-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 800) : '')); }
const note = (s) => console.log('NOTE ' + s);
const errors = [];

async function realHost(tag, port) { return start({ dataDir: path.join(WORK, 'hf-host-' + process.pid + '-' + tag), dev: true, port: port || 0 }); }
const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForGate(page) {
  for (let i = 0; i < 200; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(1500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
// a call through the bridge from the world frame: { ok, r } or { ok: false, e: message, name } (the name is what the world is handed besides the words)
const keoCall = (frame, op, args, ms) => frame.evaluate(([o, a, t]) => window.keo.call(o, a, t).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message, name: e.name })), [op, args || {}, ms || 60000]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), keyChanged: !!(e && e.keyChanged), name: e && e.name }; }
}, [fn.toString(), arg]);
const claimIn = (page, a) => inPage(page, (a) => window.keoHostClient.claim(a), a);

(async () => {
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  const H1 = await realHost('one'), H2 = await realHost('two'), H3 = await realHost('three');
  const toClose = [H1, H2, H3];
  const allowedPorts = new Set([H1.port, H2.port, H3.port]);
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'hf-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown'));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => {
    const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return;
    let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ }
    if (own) outside.push(r.method() + ' ' + u);
  });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    const confirmBox = () => page.locator('#keo-confirm:not([hidden])');
    const answer = async (yes) => { const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 8000 }); await b.click(); };
    const held = (host) => inPage(page, (h) => window.keoHostClient.holdsFor({ host: h }), host);

    await page.goto(`chrome-extension://${ID}/start.html`);
    const frame = await waitForGate(page);

    // ============================================================ A
    phase = 'A';
    check('the package has forget and holdsFor in the shell page', await page.evaluate(() => typeof window.keoHostClient.forget === 'function' && typeof window.keoHostClient.holdsFor === 'function'));
    let r = await inPage(page, (h) => window.keoHostClient.forget({ host: h }), H2.host);
    check('nobody signed in: forget is refused in words', !r.ok && /Sign in/.test(r.e), r);
    r = await inPage(page, (h) => window.keoHostClient.holdsFor({ host: h }), H2.host);
    check('...and so is holdsFor', !r.ok && /Sign in/.test(r.e), r);
    r = await keoCall(frame, 'host.forget', { host: H2.host });
    check('...and through the bridge, with no question put to the person', !r.ok && /Sign in/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);

    // ============================================================ B
    phase = 'B';
    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Forgetter' }).then((x) => ({ did: x.did })));
    const DID = made.ok && made.r.did;
    check('an identity is made and signed in', /^did:keo:/.test(DID), made);
    r = await claimIn(page, { name: 'olly', host: H1.host });
    check('(setup) a name on host one, which pins host one\'s key', r.ok, r);
    r = await claimIn(page, { name: 'zedd', host: H2.host });
    check('(setup) a name on host two, which pins host two\'s key', r.ok, r);
    r = await held(H2.host);
    check('holdsFor says host two: a key and one name', r.ok && r.r.key === true && r.r.names === 1 && r.r.host === H2.host, r);
    r = await held(H3.host);
    check('...and host three, never seen: no key, no names', r.ok && r.r.key === false && r.r.names === 0, r);
    const keyTwo = H2.hostKey.publicZ32, portTwo = H2.port;
    await H2.close(); toClose.splice(toClose.indexOf(H2), 1);
    const H2b = await realHost('two-again', portTwo); toClose.push(H2b);
    check('(setup) another host now answers on host two\'s address with another key', H2b.host === H2.host && H2b.hostKey.publicZ32 !== keyTwo);
    r = await claimIn(page, { name: 'zedd2', host: H2b.host });
    check('a claim there is refused: the key is not the one pinned', !r.ok && r.keyChanged === true && /not the one pinned/.test(r.e), r);
    check('...and the refusal is NAMED HostKeyChanged in the page', r.name === 'HostKeyChanged', r);
    r = await keoCall(frame, 'host.admin.me', { host: H2b.host }, 20000);
    const meAnswer = r;
    check('through the bridge the world is handed the same name and the pinned-key words (a screen can tell this apart from any other refusal)', !r.ok && r.name === 'HostKeyChanged' && /not the one pinned/.test(r.e), r);
    await sleep(500);

    // ============================================================ C
    phase = 'C';
    outside.length = 0;
    const s0 = await signCount();
    r = await keoCall(frame, 'host.forget', { host: 'nohost' });
    check('a host that is no host is refused in words with no question', !r.ok && /needs a domain/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    r = await keoCall(frame, 'host.forget', { host: 5 });
    check('a host that is not text is refused in words with no question', !r.ok && /host/i.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    r = await keoCall(frame, 'host.forget', { host: H3.host });
    check('a host this device holds nothing for is refused in words with no question', !r.ok && /holds nothing for/.test(r.e) && await page.locator('#keo-confirm').isHidden(), r);
    check('...nothing was sent to any host and no passkey was asked', outside.length === 0 && await signCount() === s0, [outside, s0]);

    let call = keoCall(frame, 'host.forget', { host: H2b.host });
    await confirmBox().waitFor({ timeout: 8000 });
    const boxText = await confirmBox().innerText();
    check('the question names the host', boxText.indexOf('Forget what this device keeps for ' + H2b.host + '?') >= 0, boxText);
    check('...says that the key it pinned and one webID record go', /the key it pinned for/.test(boxText) && /1 webID held there/.test(boxText) && /its record of 1 webID/.test(boxText), boxText);
    check('...warns that the next key will be believed and to do this only for a reset host', /will be believed as its own/.test(boxText) && /reset or lost its key/.test(boxText), boxText);
    check('...says nothing is sent and no passkey is asked', /Nothing is sent to the host and your passkey is not asked/.test(boxText), boxText);
    check('...and the confirming button is the red one (not marked safe)', await page.locator('#keo-confirm:not([hidden]) button[data-ans="yes"]:not(.safe)').count() === 1);
    await answer(false);
    r = await call;
    check('Cancel: refused as not confirmed', !r.ok && /Not forgotten: it was not confirmed/.test(r.e), r);
    r = await held(H2b.host);
    check('...and nothing changed: the key and the name are still held', r.ok && r.r.key === true && r.r.names === 1, r);
    r = await claimIn(page, { name: 'zedd2', host: H2b.host });
    check('...and the host is still refused', !r.ok && r.keyChanged === true, r);
    check('...nothing was sent to any host and no passkey was asked', outside.filter((x) => /^POST/.test(x)).length === 0 && await signCount() === s0, [outside, s0]);
    await sleep(10500);           // the shell does not take a second question straight after a No

    outside.length = 0;
    call = keoCall(frame, 'host.forget', { host: ' ' + H2b.host.toUpperCase() + ' ' });
    await confirmBox().waitFor({ timeout: 8000 });
    check('a host typed in capitals with spaces is asked about as parsed (lower case, trimmed)', (await confirmBox().innerText()).indexOf('for ' + H2b.host + '?') >= 0);
    await answer(true);
    r = await call;
    check('Forget: answers { host, key: true, names: 1 } and nothing more', r.ok && JSON.stringify(r.r) === JSON.stringify({ host: H2b.host, key: true, names: 1 }), r);
    check('...no request left the page for it and no passkey was asked', outside.length === 0 && await signCount() === s0, [outside, s0]);
    r = await held(H2b.host);
    check('holdsFor now says nothing is held for host two', r.ok && r.r.key === false && r.r.names === 0, r);
    r = await inPage(page, () => window.keoHostClient.records());
    check('the names list has host one\'s name and not host two\'s', r.ok && r.r.map((x) => x.address).join() === 'olly@' + H1.host, r);
    r = await held(H1.host);
    check('host one\'s key and name are untouched', r.ok && r.r.key === true && r.r.names === 1, r);
    r = await inPage(page, (h) => window.keoHostClient.forget({ host: h }), H2b.host);
    check('forgetting again, straight on the function, is refused in words (nothing to forget)', !r.ok && /holds nothing for/.test(r.e), r);

    // ============================================================ D
    phase = 'D';
    r = await claimIn(page, { name: 'zedd2', host: H2b.host });
    check('the reset host is now believed: a claim there works', r.ok && r.r.address === 'zedd2@' + H2b.host && !!H2b.store.handle('zedd2'), r);
    r = await keoCall(frame, 'host.admin.me', { host: H2b.host }, 20000);
    check('...and the same bridge read that was refused before is no longer refused as a changed key', !(r.name === 'HostKeyChanged') , [r, meAnswer.name]);
    const keyOne = H1.hostKey.publicZ32, portOne = H1.port;
    await H1.close(); toClose.splice(toClose.indexOf(H1), 1);
    const H1b = await realHost('one-again', portOne); toClose.push(H1b);
    allowedPorts.add(H1b.port);
    check('(setup) host one is swapped for another key on the same address', H1b.host === H1.host && H1b.hostKey.publicZ32 !== keyOne);
    r = await claimIn(page, { name: 'olly2', host: H1b.host });
    check('host one\'s pin was NOT forgotten: the swapped host one is refused', !r.ok && r.keyChanged === true && r.name === 'HostKeyChanged', r);
    r = await inPage(page, () => window.keoHostClient.records());
    check('the names list is host one\'s olly and host two\'s zedd2', r.ok && r.r.map((x) => x.address).sort().join() === ['olly@' + H1.host, 'zedd2@' + H2b.host].sort().join(), r);

    phase = 'end';
    const bad = outside.filter((x) => { const m = /^(\w+) http:\/\/(localhost|127\.0\.0\.1):(\d+)\//.exec(x); return !m || !allowedPorts.has(+m[3]); });
    check('nothing the shell page sent went anywhere but the hosts this test started', bad.length === 0, bad.slice(0, 5));
    const other = errors.filter((e) => /youtube\.com\/iframe_api|Geolocation access has been blocked/.test(e));
    check('the page raised no other error', errors.filter((e) => other.indexOf(e) < 0).length === 0, errors.filter((e) => other.indexOf(e) < 0));
    note('the swapped host answered the world\'s read as ' + JSON.stringify({ ok: meAnswer.ok, name: meAnswer.name }));
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH [' + phase + ']', e); process.exit(2); });
