// The "Forget this host's key" button on the Host screen of the Constellations window (kernel LocalConstellations _doHostForget, LocalIdentity hostForget, over the shell's
// op host.forget), by real clicks and typing against a REAL keo-server host started on a loopback port by this test and a virtual authenticator. The host is swapped for
// another one with another key on the same address (what a reset does), so a Look is refused as a changed key.
//
// What it looks at:
//   - Look at a host whose key changed: the note says so in the shell's words with the way out, no question, no POST, and ONLY THEN the hint and the button appear, under the note,
//     inside the window, nothing overlapping or cut off, no sideways scroll;
//   - typing another character in the host field drops the note and the button (they belong to the host that was looked at); looking again brings them back;
//   - the button puts the shell's question (names the host, what goes, red Forget button); Cancel says "Not forgotten ... Nothing was sent.", keeps the button, sends nothing and
//     asks no passkey; after the shell's ten seconds, Forget: one green note saying so and pointing at Look, the button gone, the shell holds nothing for the host;
//   - Look again: the host is now believed (the card is drawn and says the reset host has no owner yet; the session already held a certificate for the host, so no question), no button, no changed-key note;
//   - no request outside the package and the host this test started, no page error.
// NOT covered: a real authenticator, a headed run, a narrow window, a host whose key changed while its card is open (the button is only drawn when Look is refused), the other windows
// that can show the same refusal (they show the sentence, which now names the Host screen).
// Needs a package whose kernel files hold the button (LocalConstellations, LocalIdentity) and the shell files with host.forget.
// Usage: [KEO_HEADLESS=1] node tests/keo-hostforget-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1; use a FRESH work dir)
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostforget-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const { idOfPackage } = require('./two-origins.js');
const ID = idOfPackage(EXT);
const headless = !!process.env.KEO_HEADLESS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, phase = '0 start';
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else { failed++; process.exitCode = 1; } }
const errors = [];

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page, kind) {
  let frame = null;
  for (let i = 0; i < 200; i++) {
    frame = worldFrame(page);
    if (frame) { try { if (await frame.evaluate((k) => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind === k), kind)) break; } catch (e) { /* not ready */ } }
    frame = null; await sleep(300);
  }
  if (!frame) throw new Error('the world did not start as ' + kind);
  await sleep(2500);
  return frame;
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 12000)) return v; await sleep(250); } }
const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "LocalConstellationsWindow"); return ws[ws.length - 1] || null; })()';
const L = (n) => '[data-lcx=' + n + ']';
async function rectOf(frame, sel) {
  const r = await frame.evaluate(([src, s]) => { const w = (new Function('return ' + src))(); if (!w) return null; const n = w.targetMorph.renderContext().shapeNode.querySelector(s); if (!n) return null; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ok */ } const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }, [WIN, sel]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const clickSel = async (page, frame, sel) => {
  await frame.evaluate((src) => { const w = (new Function('return ' + src))(); if (w) w.comeForward(); }, WIN); await sleep(120);
  const r = await rectOf(frame, sel); if (!r) throw new Error('nothing to click: ' + sel);
  await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
};
const typeInto = async (page, frame, sel, text) => {
  for (let k = 0; k < 4; k++) {
    await clickSel(page, frame, sel); await sleep(150);
    await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
    if (text) await page.keyboard.type(text, { delay: 8 });
    await sleep(100);
    const got = await frame.evaluate(([src, s]) => { const w = (new Function('return ' + src))(); const i = w.targetMorph.renderContext().shapeNode.querySelector(s); return i ? i.value : null; }, [WIN, sel]);
    if (got === (text || '')) return;
  }
};
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === l || i[0].indexOf(l) === 0)[1](); }, label);
// what the Host screen shows, as a person sees it
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const m = w.targetMorph, root = m.renderContext().shapeNode, q = (s) => root.querySelector(s), L = (n) => '[data-lcx=' + n + ']';
  const box = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const txt = (n) => (n ? n.textContent.trim() : null), content = q('.lcx-content'), nt = q(L('note')), bt = q(L('host-forget')), hint = q(L('host-forget-hint')), inp = q(L('host-input'));
  return { view: m._view, busy: !!m._busy, input: inp ? inp.value : undefined, note: nt ? { text: txt(nt), cls: nt.className, role: nt.getAttribute('role'), box: box(nt) } : null,
    button: bt ? { text: txt(bt), box: box(bt), disabled: bt.disabled, clipped: bt.scrollWidth > bt.clientWidth + 1 } : null, hint: hint ? { text: txt(hint), box: box(hint), clipped: hint.scrollWidth > hint.clientWidth + 1 } : null,
    card: q(L('host-card')) ? { host: q(L('host-card')).getAttribute('data-host'), claimable: txt(q(L('host-claimable'))), notAdmin: txt(q(L('host-notadmin'))), role: txt(q(L('host-role'))) } : null, contentBox: box(content), sideways: content ? content.scrollWidth > content.clientWidth + 1 : null };
}, WIN);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'hu-host-' + process.pid), dev: true, port: 0 });
  const toClose = [H];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'hu-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; host ' + H.host);
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [], seen = [], downReqs = [];       // downReqs: the page's attempts to reach the one address nobody listens on (localhost:1)
  ctx.on('request', (r) => {
    const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return;
    try { const pt = new URL(u).port; if (pt === String(H.port)) { seen.push(r.method() + ' ' + new URL(u).pathname); return; } if (pt === '1') { downReqs.push(r.method() + ' ' + new URL(u).pathname); return; } } catch (e) { /* not a url */ }
    outside.push(r.method() + ' ' + u);
  });
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation|Failed to load resource|net::/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const answer = async (yes) => {
      const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 15000 });
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm h2, #keo-confirm [data-q=title], #keo-confirm .title') ? document.querySelector('#keo-confirm h2, #keo-confirm [data-q=title], #keo-confirm .title').textContent : null, all: document.querySelector('#keo-confirm').innerText,
        yesSafe: !!document.querySelector('#keo-confirm button[data-ans=yes].safe') }));
      await b.click(); return q;
    };
    const posts = () => seen.filter((x) => /^POST /.test(x)).length;
    const inPage = (fn, arg) => page.evaluate(async ([src, a]) => { try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; } catch (e) { return { ok: false, e: (e && e.message) || String(e) }; } }, [fn.toString(), arg]);

    phase = '1 setup';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const DID = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }).then((x) => x.did));
    check('an identity is made', /^did:keo:/.test(DID));
    let r = await inPage((a) => window.keoHostClient.claim(a), { name: 'zedd', host: H.host });
    check('(setup) the identity takes a name on the host, which pins the host\'s key', r.ok, r);
    const keyBefore = H.hostKey.publicZ32, port = H.port;
    await H.close(); toClose.splice(toClose.indexOf(H), 1);
    const Hb = await start({ dataDir: path.join(WORK, 'hu-host-again-' + process.pid), dev: true, port }); toClose.push(Hb);
    check('(setup) another host now answers on that address with another key', Hb.host === H.host && Hb.hostKey.publicZ32 !== keyBefore);
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await menuClick(frame, 'Constellations ...');
    let w = await until(async () => { const x = await readWin(frame); return x && x.view ? x : null; }, 30000);
    check('the Constellations window opens', !!w, w);
    await clickSel(page, frame, L('tab-host'));
    w = await until(async () => { const x = await readWin(frame); return x && x.view === 'host' ? x : null; }, 8000);
    check('the Host screen is shown with no note and no forget button', !!w && w.note === null && w.button === null && w.hint === null, w);

    phase = '2 look at the swapped host';
    const p0 = posts(), s0 = await signCount();
    await typeInto(page, frame, L('host-input'), H.host);
    await clickSel(page, frame, L('host-look'));
    w = await until(async () => { const x = await readWin(frame); return x && x.note && x.note.cls.indexOf('error') >= 0 ? x : null; }, 15000);
    check('Look is refused in the window: the note is an error in words that say the key is not the one pinned', !!w && /not the one pinned/.test(w.note.text) && w.note.role === 'alert', w && w.note);
    check('...and the sentence says where the way out is (the Host screen can make this device forget the old key)', !!w && /Host screen of the Constellations window can make this device forget the old key/.test(w.note.text), w && w.note);
    check('the hint and the button "Forget this host\'s key" are drawn, and the button is enabled', !!w && !!w.button && w.button.text === 'Forget this host\'s key' && !w.button.disabled && !!w.hint && /reset or lost its key/.test(w.hint.text), w);
    check('no question was raised, nothing was POSTed and no passkey was asked by the Look', !(await questionUp()) && posts() === p0 && await signCount() === s0, [posts() - p0, await signCount() - s0]);
    {
      const c = w.contentBox, b = w.button.box, n = w.note.box, h = w.hint.box;
      check('the hint sits under the note and the button under the hint, nothing overlapping', h.y >= n.b - 1 && b.y >= h.b - 1, [n, h, b]);
      check('both are inside the window\'s pane (not cut off), the words are not clipped and there is no sideways scroll', b.r <= c.r + 1 && h.r <= c.r + 1 && b.x >= c.x && h.x >= c.x && !w.button.clipped && !w.hint.clipped && w.sideways === false, [c, b, h, w.button.clipped, w.hint.clipped, w.sideways]);
    }
    await page.screenshot({ path: path.join(WORK, 'hu-1-refused.png') });

    phase = '3 typing drops it';
    await clickSel(page, frame, L('host-input')); await page.keyboard.press('End'); await page.keyboard.type('x', { delay: 10 });
    w = await until(async () => { const x = await readWin(frame); return x && x.note === null ? x : null; }, 5000);
    check('typing another character in the host field drops the note, the hint and the button', !!w && w.note === null && w.button === null && w.hint === null, w);
    await page.keyboard.press('Backspace'); await sleep(300);
    await frame.evaluate((src) => { const win = (new Function('return ' + src))(); win.targetMorph._drawContent(); }, WIN);       // any later redraw of the screen (the typing alone does not redraw it)
    await sleep(300);
    w = await readWin(frame);
    check('deleting that character again (the field holds the host once more) does not bring the button back without the note it belongs to', !!w && w.input === H.host && w.button === null && w.hint === null && w.note === null, w);
    await typeInto(page, frame, L('host-input'), H.host);
    await clickSel(page, frame, L('host-look'));
    w = await until(async () => { const x = await readWin(frame); return x && x.button ? x : null; }, 15000);
    check('looking again at the host brings them back', !!w && !!w.button && !!w.hint, w);
    // a refusal for any OTHER reason is not a reason to forget a key: nobody answers on localhost:1
    await typeInto(page, frame, L('host-input'), 'localhost:1');
    await clickSel(page, frame, L('host-look'));
    await answer(true);                                // a host this session holds no certificate for: the shell asks first, then the read fails to connect
    w = await until(async () => { const x = await readWin(frame); return x && x.note && x.note.cls.indexOf('error') >= 0 && !x.busy ? x : null; }, 20000);
    check('a host nobody answers for is refused as an error with NO forget button and no hint', !!w && !/not the one pinned/.test(w.note.text) && w.button === null && w.hint === null, w && [w.note, w.button]);
    await typeInto(page, frame, L('host-input'), H.host);
    await clickSel(page, frame, L('host-look'));
    w = await until(async () => { const x = await readWin(frame); return x && x.button ? x : null; }, 15000);
    check('(setup) the swapped host again: the button is back', !!w && !!w.button, w);

    phase = '4 Cancel';
    const s1 = await signCount(), p1 = posts();
    await clickSel(page, frame, L('host-forget'));
    const q1 = await answer(false);
    check('the shell\'s question names the host, says what goes and that nothing is sent, and its Forget button is the red one', /Forget what this device keeps for/.test(q1.all) && q1.all.indexOf(H.host) >= 0 && /the key it pinned for/.test(q1.all) && /1 webID held there/.test(q1.all) && /Nothing is sent to the host/.test(q1.all) && q1.yesSafe === false, q1);
    w = await until(async () => { const x = await readWin(frame); return x && x.note && /not confirmed/.test(x.note.text) ? x : null; }, 8000);
    check('Cancel: the window says "Not forgotten: it was not confirmed. Nothing was sent." as information, not as an error', !!w && /Not forgotten: it was not confirmed\. Nothing was sent\./.test(w.note.text) && w.note.cls.indexOf('error') < 0, w && w.note);
    check('...the button is still there, nothing was POSTed and no passkey was asked', !!w && !!w.button && !w.busy && posts() === p1 && await signCount() === s1, [!!w && !!w.button, posts() - p1, await signCount() - s1]);
    await sleep(10500);           // the shell does not take a second question straight after a No

    phase = '5 Forget';
    await clickSel(page, frame, L('host-forget'));
    w = await until(async () => { const x = await readWin(frame); return x && x.busy ? x : null; }, 5000);
    check('while the question is open the window says it is waiting for the person', !!w && !!w.note && /Waiting for you/.test(w.note.text), w && w.note);
    await answer(true);
    w = await until(async () => { const x = await readWin(frame); return x && x.note && /forgot what it kept/.test(x.note.text) ? x : null; }, 8000);
    check('Forget: the note says this device forgot what it kept for the host and to press Look', !!w && w.note.text === 'This device forgot what it kept for ' + H.host + '. Press Look to ask it again.' && w.note.cls.indexOf('ok') >= 0, w && w.note);
    check('...the hint and the button are gone, and the window is not busy', !!w && w.button === null && w.hint === null && !w.busy, w);
    check('...nothing was POSTed and no passkey was asked', posts() === p1 && await signCount() === s1, [posts() - p1, await signCount() - s1]);
    r = await inPage((h) => window.keoHostClient.holdsFor({ host: h }), H.host);
    check('the shell now holds nothing for the host', r.ok && r.r.key === false && r.r.names === 0, r);
    await page.screenshot({ path: path.join(WORK, 'hu-2-forgotten.png') });

    phase = '6 look again';
    await clickSel(page, frame, L('host-look'));      // this session already holds a certificate for the host (the claim made it), so the shell asks nothing for the read
    w = await until(async () => { const x = await readWin(frame); return x && x.card ? x : null; }, 20000);
    check('...the read asked no question and no passkey', !(await questionUp()) && await signCount() === s1, await signCount() - s1);
    check('Look now reaches the host: its card is drawn for that host and says it has no owner yet (it is the reset one)', !!w && !!w.card && w.card.host === H.host && /no owner yet/.test(w.card.claimable || ''), w && w.card);
    check('...with no changed-key note, no hint and no button', !!w && w.button === null && w.hint === null && !(w.note && /not the one pinned/.test(w.note.text)), w && w.note);

    phase = '7 the whole run';
    check('no request left the package except to the host this test started', outside.length === 0, outside.slice(0, 6));
    check('...and what went to the address nobody listens on was only the browser\'s own attempts to read its key (no POST)', downReqs.length > 0 && downReqs.every((x) => /^(GET|OPTIONS) /.test(x)), downReqs);
    check('no page error and no console error during the run', errors.length === 0, errors.slice(0, 6));
  } catch (e) { check('the run finished', false, String(e && e.stack || e).slice(0, 900)); }
  finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})();
