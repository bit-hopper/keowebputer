// The webIDs window (kernel lively.identity.WebIDDialog, opened from the profile window's "Manage") against a REAL authenticator. A person
// must approve the OS prompts. The script does everything else with real mouse clicks and real keys in a headed browser: keep your hands off
// the mouse and keyboard while it runs.
// Usage: node tests/keo-webid-real.js <repo root> <package folder> <work dir> <keo-server folder>
// A REAL keo-server host (the sibling repository's own code) is started on a loopback port by this script, so nothing leaves this machine.
// What it adds to tests/keo-hostclient-real.js (which calls the shell's module directly): the whole thing through the window a person uses,
// with the shell's own question answered by a click, and the kept record read back in the window after a sign-in made with a real PRF output.
// Prompts, in order (each is announced BEFORE it starts, with the time):
//   1 + 2  create the identity (make the passkey, then sign the inception with it)
//   3      Claim in the window: after the shell's question is answered Yes, the passkey vouches for this device to THAT host
//   4      sign in again after a reload; the window behind then lists the kept webID, which needs the same world key the first sign-in made
//   5      Give back: after the question is answered Yes the passkey vouches again (a certificate lasts only for a session, and the reload ended
//          it). If NO prompt appears for this one, that is a result worth knowing: say so.
// The number of prompts is NOT counted by the script: the person's own account of what appeared is the evidence for that.
// While a prompt is pending the script prints the page's focus and visibility whenever they change, and gives up after 150 s, closing its window.
// The passkey stays in the authenticator (a page cannot delete one): remove "Real webID test" for the extension id in the OS passkey settings if
// it is not wanted. The work dir holds the browser profile; delete it afterwards.
// KEO_VIRTUAL=1 answers every prompt with a virtual authenticator in a headless browser: a dry run of THIS SCRIPT only. It proves nothing about a
// real authenticator and must never be reported as the real run.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-webid-real.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const handles = require(path.join(SERVER, 'lib', 'handles.js'));
const ID = idOfPackage(EXT);
const virtual = process.env.KEO_VIRTUAL === '1';
const LIMIT_MS = 150 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (m) => console.log('[' + new Date().toLocaleTimeString() + '] ' + m);
const results = {};
function check(name, ok, detail) { results[name] = { ok: !!ok, detail }; say((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }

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
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(250); } }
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
const partRect = (frame, win, name) => rectOf(frame, (s) => { const w = (new Function('return ' + (s.win)))(); return w && w.targetMorph && w.targetMorph.get(s.name); }, { win, name });
const readWin = (frame, win) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const texts = []; (function walk(m) { if (typeof m.textString === 'string' && m.renderContext && m.renderContext().shapeNode && m.renderContext().shapeNode.getBoundingClientRect().width > 0) texts.push(m.textString.trim()); (m.submorphs || []).forEach(walk); })(w.targetMorph || w);
  return { texts, items: (w._items || null) && w._items.map((r) => r.address), busy: !!w._busy, note: (w.targetMorph.get('webidNote') || {}).textString || null };
}, win);
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === 'Identity')[1].find((i) => i[0] === l)[1](); }, label);
const typeInto = async (page, frame, name, text) => { await click(page, await partRect(frame, WEBID, name), 'field ' + name); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); if (text) await page.keyboard.type(text, { delay: 15 }); };
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e), name: e && e.name, status: e && e.status }; }
}, [fn.toString(), arg]);
// waits for `promise` (it ends when the person has answered a prompt), printing the page's focus and visibility as they change; gives up after limitMs
async function watch(page, label, promise, limitMs) {
  let last = '', stop = false, timer;
  const poll = (async () => {
    while (!stop) {
      try { const s = await page.evaluate(() => 'focus=' + document.hasFocus() + ' visibility=' + document.visibilityState); if (s !== last) { last = s; say('(' + label + ') page: ' + s); } } catch (e) { /* page busy */ }
      await sleep(2000);
    }
  })();
  const limit = new Promise((res) => { timer = setTimeout(() => res({ timedOut: true }), limitMs); });
  try { return await Promise.race([promise, limit]); } finally { stop = true; clearTimeout(timer); await poll; }
}
// the window's busy flag goes back to false, and what it then says
const settled = (frame, ok) => (async () => { for (;;) { const r = await readWin(frame, WEBID); if (r && !r.busy && ok(r)) return r; await sleep(500); } })();

(async () => {
  const host = await start({ dataDir: path.join(WORK, 'wir-host-' + process.pid), dev: true, port: 0 });
  say('host: ' + host.host + ' (a real keo-server on a loopback port, started by this script)');
  const outside = [];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'wir-profile-' + process.pid), Object.assign({
    headless: virtual, viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, virtual ? { channel: 'chromium' } : {}));
  try {
    await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
    ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; try { if (new URL(u).host === host.host) return; } catch (e) { /* not a url */ } outside.push(r.method() + ' ' + u); });
    await sleep(2500);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource|youtube\.com|Geolocation/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
    if (virtual) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('WebAuthn.enable', { enableUI: false });
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
      say('KEO_VIRTUAL=1: a VIRTUAL authenticator answers, headless. This is a dry run of the script, not the real-authenticator run.');
    }
    const answer = async (yes) => { const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 15000 }); const q = await page.evaluate(() => document.querySelector('#keo-confirm .title').textContent); await b.click(); return q; };
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const env = await page.evaluate(async () => ({ ua: navigator.userAgent, uvpaa: await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() }));
    say('browser: ' + env.ua); say('platform authenticator available: ' + env.uvpaa);
    await page.bringToFront();

    // ---- prompts 1 and 2: create
    say('>>> PROMPT 1 of 5 next: creating the passkey. Approve it.');
    say('>>> PROMPT 2 of 5 follows right after: signing the new identity with that passkey. Approve it too.');
    let t0 = Date.now();
    const made = await watch(page, 'create', inPage(page, () => window.keoIdentity.create({ label: 'Real webID test' }).then((x) => ({ did: x.did }))), LIMIT_MS);
    if (made.timedOut) throw new Error('create did not finish in ' + LIMIT_MS / 1000 + ' s: a prompt was not answered or never appeared');
    say('create finished after ' + Math.round((Date.now() - t0) / 1000) + ' s');
    check('create: an identity is made on the real authenticator', made.ok && /^did:keo:/.test(made.r.did), made);
    if (!made.ok) throw new Error('create failed: ' + made.name + ': ' + made.e);
    const DID = made.r.did;
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');

    // ---- the profile window and the webIDs window
    await menuClick(frame, 'My profile ...');
    let pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('Edit') >= 0 && r.texts.indexOf('Manage') >= 0 ? r : null; }, 30000);
    check('the profile window shows the webID heading, "None yet" and "Manage"', !!pr && pr.texts.indexOf('webID') >= 0 && pr.texts.indexOf('None yet') >= 0, pr && pr.texts);
    await click(page, await textRect(frame, PROF, 'Manage'), 'Manage');
    let w = await until(async () => { const r = await readWin(frame, WEBID); return r && r.items ? r : null; }, 20000);
    check('a real click on "Manage" opens the webIDs window with an empty list', !!w && w.items.length === 0, w);

    // ---- prompt 3: claim
    await typeInto(page, frame, 'webidName', 'realwebid');
    await typeInto(page, frame, 'webidHost', host.host);
    outside.length = 0;
    await click(page, await partRect(frame, WEBID, 'webidClaim'), 'Claim');
    const q1 = await answer(true);
    check('the shell asked its own question, naming the address', q1 === 'Claim the webID realwebid@' + host.host + '?', q1);
    await page.bringToFront();
    say('>>> PROMPT 3 of 5 next: the claim. Your passkey vouches for this device to the host ' + host.host + '. Approve it.');
    t0 = Date.now();
    w = await watch(page, 'claim', settled(frame, (r) => r.note !== null), LIMIT_MS);
    if (w.timedOut) throw new Error('the claim did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared');
    say('the claim finished after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, which includes the person approving the prompt');
    check('the window lists realwebid@' + host.host + ' as held, and says it is yours', w.items.length === 1 && w.items[0] === 'realwebid@' + host.host && w.texts.indexOf('Held') >= 0 && /is yours/.test(w.note), w);
    const stored = host.store.handle('realwebid');
    check('the host holds the name for the DID', !!stored && stored.did === DID && stored.status === 'active', stored);
    const pub = await (await fetch(host.url + '/.well-known/keo/id/realwebid')).json();
    const hv = pub.ok ? await handles.verifyRecord(pub.record, { host: host.host, name: 'realwebid', hostKeyZ32: host.hostKey.publicZ32, now: Date.now() }) : { ok: false, error: 'no record published' };
    check('the host\'s own verifier accepts the record for this DID (the real passkey\'s assertion is inside the claim it rests on)', hv.ok && hv.did === DID && hv.status === 'active', hv);
    check('the shell page asked only the host it was told to', outside.every((x) => new RegExp('^(GET|POST|OPTIONS) http://localhost:' + host.port + '/').test(x)), outside);

    // ---- prompt 4: sign in after a reload; the kept record is read back
    await page.evaluate(() => window.keoIdentity.signOut());
    await page.reload();
    frame = await waitForWorld(page, 'gate');
    await page.bringToFront();
    say('>>> PROMPT 4 of 5 next: signing in again after a reload. Approve it.');
    const si = await watch(page, 'sign-in', inPage(page, (d) => window.keoIdentity.signIn({ did: d }).then((x) => x.session.did), DID), LIMIT_MS);
    if (si.timedOut) throw new Error('the sign-in did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared');
    check('sign in after a reload works', si.ok && si.r === DID, si);
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await menuClick(frame, 'My profile ...');
    pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('Edit') >= 0 && r.texts.indexOf('Manage') >= 0 ? r : null; }, 30000);
    check('the profile window lists the kept webID after the sign in (the world key a real PRF output makes opens the sealed record)', !!pr && pr.texts.indexOf('realwebid@' + host.host) >= 0 && pr.texts.indexOf('Held') >= 0, pr && pr.texts);

    // ---- prompt 5: give back
    await click(page, await textRect(frame, PROF, 'Manage'), 'Manage');
    w = await until(async () => { const r = await readWin(frame, WEBID); return r && r.items && r.items.length === 1 ? r : null; }, 20000);
    check('the webIDs window lists it', !!w, w);
    await click(page, await partRect(frame, WEBID, 'webidGive'), 'Give back');
    const q2 = await answer(true);
    check('the shell asked its own question for the give-back, naming the address', q2 === 'Give back the webID realwebid@' + host.host + '?', q2);
    await page.bringToFront();
    say('>>> PROMPT 5 of 5 (expected, because the reload ended the session\'s certificate): giving the name back. Approve it. If NO prompt appears, say so.');
    t0 = Date.now();
    w = await watch(page, 'give-back', settled(frame, (r) => r.note !== null && r.items && r.items.length === 0), LIMIT_MS);
    if (w.timedOut) throw new Error('the give-back did not finish in ' + LIMIT_MS / 1000 + ' s: the prompt was not answered or never appeared');
    say('the give-back finished after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, which includes the person approving the prompt (if there was one)');
    check('the window says it was given back and the list is empty', /gave back realwebid@/.test(w.note) && w.texts.indexOf('You hold no webID yet') >= 0, w);
    const after = host.store.handle('realwebid');
    check('the host no longer holds the name for this DID (released or removed)', !after || after.status === 'released', after);
    pr = await until(async () => { const r = await readWin(frame, PROF); return r && r.texts.indexOf('realwebid@' + host.host) < 0 && r.texts.indexOf('None yet') >= 0 ? r : null; }, 20000);
    check('the profile window behind says "None yet" again', !!pr, pr && pr.texts);
    check('no page errors', errors.length === 0, errors.slice(0, 5));
  } finally { await ctx.close(); await host.close(); }
  fs.writeFileSync(path.join(WORK, 'keo-webid-real.json'), JSON.stringify(results, null, 2));
  const failed = Object.keys(results).filter((k) => !results[k].ok);
  say(failed.length ? 'FAILED: ' + failed.length + ' of ' + Object.keys(results).length + ' (' + failed.join('; ') + ')' : 'ALL PASSED (' + Object.keys(results).length + ')');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.log('FATAL', e); process.exit(2); });
