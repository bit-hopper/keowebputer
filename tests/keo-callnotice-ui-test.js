// The NOTICE THAT A CALL IS GOING ON (kernel MenuBarEntry showCallToast, LocalIdentity cxCalls and cxCallsDismiss over the shell's cx.calls and cx.calls.dismiss) by REAL clicks,
// against a REAL keo-server host, a virtual authenticator, and a second member made in Node who announces a call by the sealed post the shell's own call code makes
// (keo-cxpost.js sealSignal). The making and reading of the announcements, and what the shell's op tells the world, are in tests/keo-cxcall-wire-test.js (phase O) and the
// no-browser tests; this test shows what a person SEES and can press.
//
// What it shows: with nobody in a call there is no notice; when another member announces a call a box appears above the ambient presence panel (right edges together, inside the
// screen) saying who is in the call and where, with a green "Join" and a grey "Dismiss", no word overflowing its place; showing it asks nothing (no question, no passkey, no
// POST); it STAYS (it has no timer: it is still there after the 30 seconds the waiting-keys box lives); a real click on "Dismiss" takes it away and the shell is told (a later
// reading does not bring it back); a call that ends and begins again is shown again; a real click on "Join" raises the shell's own panel naming the constellation and saying the
// other members will be told, with nothing captured and no ticket asked for, and takes the box away; Cancel in the panel brings the box back (the call is still on); when the
// member leaves the box goes; when the shell refuses to join (people came since the last key) the box says so in the shell's words and stays.
// NOT shown: a real authenticator, a headed run, the box with a second call listed behind it, the box next to the waiting-keys box, the box going when the person signs out, a
// host on a real network, a narrow window, the 30-second wait of the page's own timer (the test asks the page to read at once, as the timer would).
// Usage: [KEO_HEADLESS=1] node tests/keo-callnotice-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Needs the kernel change (MenuBarEntry.js, LocalIdentity.js) in the package.
const fs = require('fs');
const net = require('net');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-callnotice-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { idOfPackage } = require('./two-origins.js');
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const sh = (f) => require(path.join(REPO, 'shell', f));
const ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), PX = sh('keo-cxpost.js');
const F = require('./cxlog-fixtures.js');
const claimNameElsewhere = require('./claim-name.js');
const headless = !!process.env.KEO_HEADLESS;
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = [];
const hex = (b) => Buffer.from(b).toString('hex');

const worldFrame = (page) => page.frames().find((f) => /world\.html$/.test(f.url()));
async function waitForWorld(page) {
  for (let i = 0; i < 240; i++) {
    const fr = worldFrame(page);
    if (fr) { try { if (await fr.evaluate(() => !!(window.$world && window.$world.submorphs && window.keo && window.keo.init && window.keo.init.startup))) { await sleep(2500); return fr; } } catch (e) { /* not ready */ } }
    await sleep(300);
  }
  throw new Error('the world did not start');
}
async function until(fn, ms) { const t = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > (ms || 15000)) return v; await sleep(250); } }
const keoCall = (frame, op, args) => frame.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
const inPage = (page, fn, arg) => page.evaluate(async ([src, a]) => {
  try { return { ok: true, r: await (new Function('return (' + src + ')')())(a) }; }
  catch (e) { return { ok: false, e: (e && e.message) || String(e) }; }
}, [fn.toString(), arg]);
// the rectangle (page coordinates) of a morph inside the world frame, found by a function that runs in the frame
async function rectOf(frame, pick) {
  const r = await frame.evaluate((src) => { const m = (new Function('return (' + src + ')'))()(); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; const b = n.getBoundingClientRect(); return b.width > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, pick.toString());
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };
// the notice as the page draws it: its words, where it is, where the presence panel is, and the box the characters of each line take
const readToast = (frame) => frame.evaluate(() => {
  const t = $world.submorphs.filter((m) => m.name === 'CallToast')[0] || null;
  const P = lively.identity.AmbientPresencePanel, p = P && P._panel && P._panel.world() ? P._panel : null;
  const box = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const out = { toast: box(t), panel: box(p), vw: window.innerWidth, vh: window.innerHeight };
  if (!t) return out;
  const kids = t.submorphs, say = (n) => (kids.find((k) => k.name === n) || {}).textString;
  const ink = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }); let b = null, t2; while ((t2 = tw.nextNode())) { const r = document.createRange(); r.selectNodeContents(t2); const q = r.getBoundingClientRect(); b = b ? { x: Math.min(b.x, q.x), y: Math.min(b.y, q.y), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.x, y: q.y, r: q.right, b: q.bottom }; } return b; };
  const join = kids.find((k) => k.name === 'callToastJoin'), dis = kids.find((k) => k.name === 'callToastDismiss');
  const fill = (b) => { const f = b && b.getFill && b.getFill(); return f && f.toString ? f.toString() : null; };
  return Object.assign(out, { title: say('callToastTitle'), text: say('callToastText'), join: box(join), dismiss: box(dis), joinFill: fill(join), dismissFill: fill(dis), joinText: join && join.label ? join.label.textString : null, dismissText: dis && dis.label ? dis.label.textString : null,
    inkTitle: ink(kids.find((k) => k.name === 'callToastTitle')), inkText: ink(kids.find((k) => k.name === 'callToastText')), joinInk: ink(join && join.label), dismissInk: ink(dis && dis.label), id: t._callId, address: t._address });
});
const toastBtn = (frame, name) => rectOf(frame, '() => { const t = $world.submorphs.filter((m) => m.name === "CallToast")[0]; return t && t.submorphs.find((k) => k.name === "' + name + '"); }');

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the notice and the shell ops it asks', /showCallToast/.test(K('MenuBarEntry.js')) && /cxCalls\b/.test(K('LocalIdentity.js')) && /cxCallsDismiss/.test(K('LocalIdentity.js')));
  for (const f of ['keo-cxcalls.js', 'keo-cxcall.js', 'keo-cxfeed.js', 'keo-cxwrite.js', 'keo-cxpost.js', 'shell.js']) check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(path.join(REPO, 'shell', f))));

  const hostPort = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const H = await start({ dataDir: path.join(WORK, 'cn-host-' + process.pid), dev: true, port: hostPort });
  const origin = 'http://' + H.host;
  const toClose = [H];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cn-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) outside.push(r.method() + ' ' + u); });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    await page.addInitScript(() => { window.__gum = []; const md = navigator.mediaDevices; if (md && md.getUserMedia) { const g = md.getUserMedia.bind(md); md.getUserMedia = (c) => { window.__gum.push(JSON.stringify(c)); return g(c); }; } });
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page);
    const ask = async (yes) => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const panel = () => page.evaluate(() => { const e = document.querySelector('#keo-cxcall'); return e && !e.hidden ? { title: e.querySelector('.title').textContent, address: e.querySelector('.title').title, status: e.querySelector('.status').textContent, buttons: [...e.querySelectorAll('button')].map((b) => b.textContent) } : null; });
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const hostPosts = () => outside.filter((x) => x.indexOf(origin) >= 0 && /^POST /.test(x)).length;

    // ---- setup: the page makes a private constellation; a second member made in Node joins it and the page gives the key ----------------------------------
    phase = 'B';
    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did), made);
    frame = worldFrame(page);
    for (let i = 0; i < 100 && !(await frame.evaluate(() => !!(window.$world && window.keo)).catch(() => false)); i++) await sleep(300);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    let p1 = keoCall(frame, 'cx.create', { name: 'hall', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the private constellation hall', r.ok && r.r.keyed === true, r);
    const people = {}; for (const n of ['E', 'S']) people[n] = await F.makePerson('inception');
    const { E, S } = people;
    const certs = {}; for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const cx = (await (await fetch(origin + '/c/hall')).json()).cx;
    const post = async (P, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx, type, body }, { time: Date.now() });
      const res = await fetch(origin + '/c/hall/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ': ' + JSON.stringify(j));
    };
    await post(E, 'member-join', {});
    await sleep(500);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/hall' }); await ask(true); r = await p1;
    check('(setup) the page gives the key to the second member', r.ok && r.r.reason === 'add', r);
    const pk = await inPage(page, async (c) => Array.from(await window.keoEpochKeys.get(c, 2), (x) => x.toString(16).padStart(2, '0')).join(''), cx);
    const K2 = pk.ok && Uint8Array.from(Buffer.from(pk.r, 'hex'));
    check('(setup) the page holds the key of epoch 2', !!K2 && K2.length === 32, pk);
    // the world that has the menu bar (and so the notice) is the one a signed-in person gets on a reload
    await page.reload(); await sleep(2500);
    frame = await waitForWorld(page);
    check('(setup) after a reload the person is still signed in, in a world that has the menu bar', await frame.evaluate(() => !!(window.$world && window.$world.get('IdentityMenuBarEntry') && lively.identity.MenuBarEntry)).catch(() => false));
    const announce = async (what) => post(E, 'post', await PX.sealSignal(K2, { space: cx, epoch: 2, author: E.did }, what));
    // what the page's timer does, at once: the shell reads the logs, then the world asks and draws
    const refresh = async () => { await page.evaluate(() => window.keoCxCalls.scan(true)); await frame.evaluate(() => lively.identity.MenuBarEntry.refreshCalls()); await sleep(1200); };
    check('the world has the notice code (MenuBarEntry.refreshCalls) and the identity has the ops', await frame.evaluate(() => typeof lively.identity.MenuBarEntry.refreshCalls === 'function' && typeof lively.identity.localIdentity.cxCalls === 'function'));

    // what the sign-in gate's start page said while it loaded (a permissions-policy notice, the video player's script refused by the page's script policy) is not about the notice: only what the menu-bar world says from here on counts
    errors.length = 0;

    // ---- nothing is going on ------------------------------------------------------------------------------------------------------------------------
    phase = 'C';
    await refresh();
    let t = await readToast(frame);
    check('with nobody in a call there is no notice', !t.toast, t);

    // ---- a member announces a call ----------------------------------------------------------------------------------------------------------------------
    phase = 'D';
    await announce('started');
    const posts0 = hostPosts(), signs0 = await signCount();
    await refresh();
    t = await until(async () => { await refresh(); const x = await readToast(frame); return x.toast ? x : null; }, 30000);
    check('a box appears: it says that somebody is in a call, and where', !!t && /^Someone is in a call$/.test(t.title) && t.text === H.host + '/c/hall', t && [t.title, t.text]);
    check('it sits above the presence panel with its right edge level with the panel\'s, inside the screen', !!t && !!t.panel && Math.abs(t.toast.r - t.panel.r) < 2 && t.toast.b <= t.panel.y && t.panel.y - t.toast.b < 30 && t.toast.x >= 0 && t.toast.y >= 0 && t.toast.r <= t.vw && t.toast.b <= t.vh, t && [t.toast, t.panel]);
    check('its two buttons say Join and Dismiss and sit inside the box with room at both sides', !!t && t.joinText === 'Join' && t.dismissText === 'Dismiss' && t.join.r <= t.toast.r && t.dismiss.r <= t.toast.r && t.joinInk.x >= t.join.x + 6 && t.joinInk.r <= t.join.r - 6 && t.dismissInk.x >= t.dismiss.x + 6 && t.dismissInk.r <= t.dismiss.r - 6 && t.join.b <= t.dismiss.y, t && [t.join, t.dismiss, t.joinInk, t.dismissInk]);
    check('Join is the green of the other buttons and Dismiss is a quiet grey', !!t && /47, ?158, ?91|#2f9e5b/i.test(t.joinFill || '') && !/47, ?158, ?91|#2f9e5b/i.test(t.dismissFill || ''), t && [t.joinFill, t.dismissFill]);
    check('no line overflows the box: both lines are inside it, clear of the buttons on the right', !!t && t.inkTitle && t.inkText && t.inkTitle.x >= t.toast.x + 8 && t.inkText.x >= t.toast.x + 8 && t.inkTitle.r <= t.join.x && t.inkText.r <= t.join.x && t.inkText.b <= t.toast.b - 4 && t.inkTitle.y >= t.toast.y, t && [t.inkTitle, t.inkText, t.toast]);
    check('showing it asked nothing: no question, no passkey, no POST to the host', !(await questionUp()) && (await signCount()) === signs0 && hostPosts() === posts0, [await signCount(), signs0, hostPosts(), posts0]);
    await page.screenshot({ path: path.join(WORK, 'cn-1-toast.png') });
    await sleep(32000);
    await refresh();
    t = await readToast(frame);
    check('it is still there after the 30 seconds the waiting-keys box lives: a call does not pass by itself', !!t.toast && t.id === (await readToast(frame)).id);

    // ---- Dismiss ---------------------------------------------------------------------------------------------------------------------------------------
    phase = 'E';
    const id1 = t.id;
    await click(page, await toastBtn(frame, 'callToastDismiss'), 'Dismiss');
    check('a real click on Dismiss takes the box away', !!(await until(async () => !(await readToast(frame)).toast, 8000)));
    await refresh();
    check('and a later reading does not bring it back: the shell was told', !(await readToast(frame)).toast && eq((await keoCall(frame, 'cx.calls')).r.calls, []));

    // ---- the call ends and another begins ----------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    await announce('ended'); await sleep(5500); await refresh();   // the shell's feed keeps a log it has read for 5 seconds: wait that out or the old log is read again
    check('when the member leaves nothing is shown', !(await readToast(frame)).toast);
    await announce('started'); await sleep(5500); await refresh();
    t = await until(async () => { const x = await readToast(frame); return x.toast ? x : null; }, 10000);
    check('a new call is shown again, with a new id', !!t && t.id !== id1, t && [t.id, id1]);
    // the call goes on and the same person announces once more (somebody new joining looks the same to the box): the box follows the newest announcement, so an earlier Dismiss does not hide it
    const idF = t && t.id;
    await announce('started'); await sleep(5500); await refresh();
    t = await until(async () => { const x = await readToast(frame); return x.toast && x.id !== idF ? x : null; }, 10000);
    check('a later announcement in the same call changes what the box was shown for (its id), and the box is still one box', !!t && t.id !== idF && t.id !== id1, t && [t.id, idF, id1]);
    // the call ends while the box is up: the box goes
    await announce('ended'); await sleep(5500); await refresh();
    check('when the call ends while the box is shown, the box goes', !!(await until(async () => !(await readToast(frame)).toast, 8000)));
    await announce('started'); await sleep(5500); await refresh();
    t = await until(async () => { const x = await readToast(frame); return x.toast ? x : null; }, 10000);
    check('and a call that begins after that is shown again', !!t);

    // ---- Join ----------------------------------------------------------------------------------------------------------------------------------------------------
    phase = 'G';
    const tickets0 = outside.filter((x) => /\/call$/.test(x)).length;
    await click(page, await toastBtn(frame, 'callToastJoin'), 'Join');
    const pn = await until(async () => await panel(), 15000);
    check('a real click on Join raises the SHELL\'s panel naming the constellation, with Join call and Cancel', !!pn && pn.address === H.host + '/c/hall' && eq(pn.buttons, ['Join call', 'Cancel']), pn);
    check('the panel says the microphone will be turned on, the sound sealed, and that the other members will be told', !!pn && /turns on your microphone/.test(pn.status) && /sealed/.test(pn.status) && /Members are told when you join and when you leave/.test(pn.status), pn);
    check('the notice has done its part and is gone; no ticket was asked for', !!(await until(async () => !(await readToast(frame)).toast, 8000)) && outside.filter((x) => /\/call$/.test(x)).length === tickets0 && (await page.evaluate(() => window.__gum.length)) === 0);
    await page.screenshot({ path: path.join(WORK, 'cn-2-panel.png') });
    await page.click('#keo-cxcall button.cancel');
    await page.click('#keo-cxcall button.close');
    await refresh();
    t = await until(async () => { await refresh(); const x = await readToast(frame); return x.toast ? x : null; }, 20000);
    check('after Cancel the call is still on, so the box comes back', !!t && /Someone is in a call/.test(t.title));

    // ---- the shell refuses: somebody came in since the last key --------------------------------------------------------------------------------------------------
    phase = 'H';
    await post(S, 'member-join', {});
    await sleep(500);
    await click(page, await toastBtn(frame, 'callToastJoin'), 'Join');
    const sentence = await until(async () => { const x = await readToast(frame); return x.toast && /key must be renewed/.test(x.text) ? x : null; }, 15000);
    check('the shell\'s refusal is said in the box, in the shell\'s own words, and the box stays', !!sentence, await readToast(frame));
    check('and no panel was raised', (await panel()) === null);

    // ---- the member leaves ----------------------------------------------------------------------------------------------------------------------------------------
    phase = 'I';
    // (the host takes no post while a key change is due, so this announcement is refused by the host: the member\'s announcement stays, which is what the time limit is for)
    let refused = false; try { await announce('ended'); } catch (e) { refused = /refused|key|renew/i.test(e.message); }
    check('the host takes no announcement while the key is due (so a call cannot be ended by post then: the time limit is what ends it)', refused);
    check('the world raised no error', errors.length === 0, errors.slice(0, 3));
  } finally {
    await ctx.close().catch(() => {});
    for (const c of toClose) { try { await c.close(); } catch (e) { /* closed */ } }
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
