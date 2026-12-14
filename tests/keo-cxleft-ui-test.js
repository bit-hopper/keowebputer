// The NOTICE THAT PEOPLE LEFT THE CONSTELLATION A PRIVATE CLUSTER BELONGS TO (kernel MenuBarEntry showLeftToast, LocalIdentity cxLeft, cxLeftDismiss and cxLeftRenew over the
// shell's cx.left, cx.left.dismiss and cx.left.renew, shell/keo-cxleft.js and keo-cxwrite.js dropLeft) by REAL clicks, against a REAL keo-server host and a virtual authenticator.
// The page makes a private constellation, plaza, and a private cluster of it, studio, and two members made in Node join both; the page gives studio's key to them. The members leave
// plaza by their own signed removal (Node).
// What it shows: nothing is shown while everybody is in plaza; when one leaves a box appears above the presence panel saying so and that they can still read studio until its key is
// made again, with a green "Renew key" and a grey "Later", no word overflowing its place, and showing it asks nothing (no question, no passkey, no POST) and sends nothing; a real
// click on "Later" takes it away and a later reading does not bring it back, but another person leaving (a different set) does; a real click on "Renew key" raises the SHELL's own
// question (the cluster, the constellation, how many are taken off and how many stay); a No is said in the box and sends nothing; a Yes takes the two off studio's list with one
// removal each and makes a fresh key for the one who stays, in that order, with three events and no passkey (the host's certificate was held), and the page holds the new key;
// afterwards nothing is left to do and asking again is refused in words before any question.
// NOT shown: a real authenticator, a headed run, the box next to the call box or the keys box, a cluster whose key could not be made after the people were taken off (the box
// then stays with the shell's sentence: covered by tests/keo-cxleft-test.js on the shell side only), an admin who is not the owner, an owner who left, more than 50 people, the box
// going when the person signs out, a narrow window, the page's own 30-second timer (the test asks for the reading, as the timer would).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxleft-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>   (headed unless KEO_HEADLESS=1)
// Use a FRESH work dir for every run. Needs the kernel change (MenuBarEntry.js, LocalIdentity.js) in the package.
const fs = require('fs');
const net = require('net');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxleft-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
  const t = $world.submorphs.filter((m) => m.name === 'LeftToast')[0] || null;
  const P = lively.identity.AmbientPresencePanel, p = P && P._panel && P._panel.world() ? P._panel : null;
  const box = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const out = { toast: box(t), panel: box(p), vw: window.innerWidth, vh: window.innerHeight };
  if (!t) return out;
  const kids = t.submorphs, say = (n) => (kids.find((k) => k.name === n) || {}).textString;
  const ink = (m) => { const n = m && m.renderContext && m.renderContext().shapeNode; if (!n) return null; const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (x) => x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT }); let b = null, t2; while ((t2 = tw.nextNode())) { const r = document.createRange(); r.selectNodeContents(t2); const q = r.getBoundingClientRect(); b = b ? { x: Math.min(b.x, q.x), y: Math.min(b.y, q.y), r: Math.max(b.r, q.right), b: Math.max(b.b, q.bottom) } : { x: q.x, y: q.y, r: q.right, b: q.bottom }; } return b; };
  const join = kids.find((k) => k.name === 'leftToastRenew'), dis = kids.find((k) => k.name === 'leftToastLater');
  const fill = (b) => { const f = b && b.getFill && b.getFill(); return f && f.toString ? f.toString() : null; };
  return Object.assign(out, { title: say('leftToastTitle'), text: say('leftToastText'), join: box(join), dismiss: box(dis), joinFill: fill(join), dismissFill: fill(dis), joinText: join && join.label ? join.label.textString : null, dismissText: dis && dis.label ? dis.label.textString : null,
    inkTitle: ink(kids.find((k) => k.name === 'leftToastTitle')), inkText: ink(kids.find((k) => k.name === 'leftToastText')), joinInk: ink(join && join.label), dismissInk: ink(dis && dis.label), id: t._leftId, address: t._address });
});
const toastBtn = (frame, name) => rectOf(frame, '() => { const t = $world.submorphs.filter((m) => m.name === "LeftToast")[0]; return t && t.submorphs.find((k) => k.name === "' + name + '"); }');

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; package ' + path.basename(EXT) + ' (extension id ' + ID + ')');
  phase = 'A';
  const K = (f) => fs.readFileSync(path.join(EXT, 'core', 'lively', 'identity', f), 'utf8');
  check('the package\'s kernel files hold the notice and the shell ops it asks', /showLeftToast/.test(K('MenuBarEntry.js')) && /cxLeft\b/.test(K('LocalIdentity.js')) && /cxLeftRenew/.test(K('LocalIdentity.js')) && /cxLeftDismiss/.test(K('LocalIdentity.js')));
  for (const f of ['keo-cxleft.js', 'keo-cxwrite.js', 'keo-hostclient.js', 'shell.js', 'start.html']) {
    const inRepo = path.join(REPO, 'shell', f);
    check('the package holds ' + f + ', byte for byte the repository\'s', fs.existsSync(path.join(EXT, f)) && fs.readFileSync(path.join(EXT, f)).equals(fs.readFileSync(inRepo)));
  }
  const html = fs.readFileSync(path.join(EXT, 'start.html'), 'utf8'), at = (f) => html.indexOf('<script src="' + f + '"></script>');
  check('start.html loads keo-cxleft.js after the writer and before shell.js', at('keo-cxwrite.js') > 0 && at('keo-cxleft.js') > at('keo-cxwrite.js') && at('keo-cxleft.js') < at('shell.js'), [at('keo-cxwrite.js'), at('keo-cxleft.js'), at('shell.js')]);

  const hostPort = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  const H = await start({ dataDir: path.join(WORK, 'lf-host-' + process.pid), dev: true, port: hostPort });
  const origin = 'http://' + H.host;
  const toClose = [H];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'lf-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--disable-gpu'] }, headless ? { channel: 'chromium' } : {}));
  const outside = [];
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u)) return; let own = false; try { own = /start.html/.test(r.frame().url()); } catch (e) { /* no frame */ } if (own) outside.push(r.method() + ' ' + u); });
  try {
    await sleep(2500);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|Failed to load resource/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page);
    const ask = async (yes) => { await page.bringToFront(); await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 }); await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); };
    const questionText = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return e && !e.hidden ? { text: e.textContent, yes: (e.querySelector('button[data-ans="yes"]') || {}).textContent, no: (e.querySelector('button[data-ans="no"]') || {}).textContent } : null; });
    const questionUp = () => page.evaluate(() => { const e = document.querySelector('#keo-confirm'); return !!e && !e.hidden; });
    const hostPosts = () => outside.filter((x) => x.indexOf(origin) >= 0 && /^POST /.test(x)).length;

    // ---- setup: the page makes a private constellation, plaza, and a private cluster of it, studio; two members made in Node join both ------------------
    phase = 'B';
    const made = await inPage(page, () => window.keoIdentity.create({ label: 'Reader' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made and signed in', made.ok && /^did:keo:/.test(made.r.did), made);
    frame = worldFrame(page);
    for (let i = 0; i < 100 && !(await frame.evaluate(() => !!(window.$world && window.keo)).catch(() => false)); i++) await sleep(300);
    const registrar = await claimNameElsewhere({ start, work: WORK, page, frame, keoCall }); toClose.push(registrar);
    let p1 = keoCall(frame, 'cx.create', { name: 'plaza', host: H.host, join: 'open', sealed: true }); await ask(true); let r = await p1;
    check('(setup) the private constellation plaza', r.ok && r.r.keyed === true, r);
    p1 = keoCall(frame, 'cx.makeroom', { parent: H.host + '/c/plaza', name: 'studio', join: 'open', sealed: true }); await ask(true); r = await p1;
    check('(setup) the private cluster studio of plaza', r.ok && r.r.keyed === true, r);
    const people = {}; for (const n of ['E', 'S']) people[n] = await F.makePerson('inception');
    const { E, S } = people;
    const certs = {}; for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: origin, now: Date.now() - 5 * 60000 });
    const sum = async (n) => (await fetch(origin + '/c/' + n)).json();
    const cxPlaza = (await sum('plaza')).cx, cxStudio = (await sum('studio')).cx;
    const post = async (P, name, cx, type, body) => {
      const st = await F.statement(P, certs[P.did], { purpose: 'keo-cx-event', aud: origin, cx, type, body }, { time: Date.now() });
      const res = await fetch(origin + '/c/' + name + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      const j = await res.json().catch(() => null);
      if (!(res.ok && j && j.ok)) throw new Error('the host refused ' + type + ': ' + JSON.stringify(j));
    };
    const log = async (name, after) => (await (await fetch(origin + '/c/' + name + '/log?after=' + (after || 0) + '&limit=200')).json()).entries.map((e) => ({ seq: e.receipt && e.receipt.seq, type: e.msg.hello.type, body: e.msg.hello.body }));
    for (const P of [E, S]) { await post(P, 'plaza', cxPlaza, 'member-join', {}); await post(P, 'studio', cxStudio, 'member-join', {}); }
    await sleep(500);
    p1 = keoCall(frame, 'cx.keychange', { address: H.host + '/c/studio' }); await ask(true); r = await p1;
    check('(setup) the page gives studio\'s key to the two who joined', r.ok && r.r.reason === 'add' && r.r.people === 2, r);
    check('(setup) the host holds studio with three people', (await sum('studio')).members === 3 || JSON.stringify(await sum('studio')).indexOf('"members":3') > 0, await sum('studio'));
    await page.reload(); await sleep(2500);
    frame = await waitForWorld(page);
    check('(setup) after a reload the person is still signed in, in a world that has the menu bar', await frame.evaluate(() => !!(window.$world && window.$world.get('IdentityMenuBarEntry') && lively.identity.MenuBarEntry)).catch(() => false));
    check('the world has the notice code (MenuBarEntry.refreshLeft) and the identity has the ops', await frame.evaluate(() => typeof lively.identity.MenuBarEntry.refreshLeft === 'function' && typeof lively.identity.localIdentity.cxLeft === 'function' && typeof lively.identity.localIdentity.cxLeftRenew === 'function'));
    const refresh = async () => { await page.evaluate(() => window.keoCxLeft.scan(true)); await frame.evaluate(() => lively.identity.MenuBarEntry.refreshLeft()); await sleep(1200); };
    errors.length = 0;

    // ---- nobody has left -----------------------------------------------------------------------------------------------------------------------------
    phase = 'C';
    await refresh();
    let t = await readToast(frame);
    check('with everybody still in plaza there is no notice', !t.toast, t);
    check('and the world is handed an empty list', eq((await keoCall(frame, 'cx.left')).r.clusters, []));

    // ---- one person leaves plaza -----------------------------------------------------------------------------------------------------------------------
    phase = 'D';
    await post(E, 'plaza', cxPlaza, 'member-remove', { did: E.did });
    const posts0 = hostPosts(), signs0 = await signCount();
    t = await until(async () => { await refresh(); const x = await readToast(frame); return x.toast ? x : null; }, 30000);
    check('a box appears: it says one person left plaza, and that they can still read studio until its key is made again', !!t && t.title === '1 person left plaza' && t.text === 'They can still read studio until its key is made again.', t && [t.title, t.text]);
    check('it sits above the presence panel with its right edge level with the panel\'s, inside the screen', !!t && !!t.panel && Math.abs(t.toast.r - t.panel.r) < 2 && t.toast.b <= t.panel.y && t.panel.y - t.toast.b < 30 && t.toast.x >= 0 && t.toast.y >= 0 && t.toast.r <= t.vw && t.toast.b <= t.vh, t && [t.toast, t.panel]);
    check('its two buttons say Renew key and Later and sit inside the box with room at both sides', !!t && t.joinText === 'Renew key' && t.dismissText === 'Later' && t.join.r <= t.toast.r && t.dismiss.r <= t.toast.r && t.joinInk.x >= t.join.x + 6 && t.joinInk.r <= t.join.r - 6 && t.dismissInk.x >= t.dismiss.x + 6 && t.dismissInk.r <= t.dismiss.r - 6, t && [t.join, t.joinInk, t.dismiss, t.dismissInk]);
    check('Renew key is the green of the other buttons and Later is a quiet grey', !!t && /47, ?158, ?91|#2f9e5b/i.test(t.joinFill || '') && !/47, ?158, ?91|#2f9e5b/i.test(t.dismissFill || ''), t && [t.joinFill, t.dismissFill]);
    check('no line overflows the box: both lines are inside it, clear of the buttons on the right', !!t && t.inkTitle && t.inkText && t.inkTitle.x >= t.toast.x + 8 && t.inkText.x >= t.toast.x + 8 && t.inkTitle.r <= t.join.x && t.inkText.r <= t.join.x && t.inkText.b <= t.toast.b - 4 && t.inkTitle.y >= t.toast.y, t && [t.inkTitle, t.inkText, t.toast]);
    check('what the world is handed has the address, the count, the parent and no person', eq(Object.keys((await keoCall(frame, 'cx.left')).r.clusters[0]).sort(), ['address', 'count', 'id', 'more', 'parent']) && !/did:keo/.test(JSON.stringify((await keoCall(frame, 'cx.left')).r)));
    check('showing it asked nothing: no question, no passkey, no POST to the host', !(await questionUp()) && (await signCount()) === signs0 && hostPosts() === posts0, [await signCount(), signs0, hostPosts(), posts0]);
    check('the host\'s studio log was not touched by showing it (still the genesis, the first key, two joins and one key change)', (await log('studio')).length === 5, (await log('studio')).map((x) => x.type));
    await page.screenshot({ path: path.join(WORK, 'lf-1-toast.png') });

    // ---- Later ---------------------------------------------------------------------------------------------------------------------------------------------
    phase = 'E';
    const id1 = t.id;
    await click(page, await toastBtn(frame, 'leftToastLater'), 'Later');
    check('a real click on Later takes the box away', !!(await until(async () => !(await readToast(frame)).toast, 8000)));
    await refresh();
    check('and a later reading does not bring it back: the shell was told, and sent nothing', !(await readToast(frame)).toast && eq((await keoCall(frame, 'cx.left')).r.clusters, []) && hostPosts() === posts0);
    await post(S, 'plaza', cxPlaza, 'member-remove', { did: S.did });
    t = await until(async () => { await refresh(); const x = await readToast(frame); return x.toast ? x : null; }, 30000);
    check('when another person leaves, it is a different set of people and the box comes back: 2 people', !!t && t.title === '2 people left plaza' && t.id !== id1, t && [t.title, t.id, id1]);

    // ---- Renew key: a No, then a Yes ------------------------------------------------------------------------------------------------------------------------
    phase = 'F';
    const before = await log('studio'), signsF = await signCount(), postsF = hostPosts();
    const certHeld = await page.evaluate((h) => window.keoHostClient.holdsCertificate(h), H.host);
    console.log('NOTE before the renewal the page ' + (certHeld ? 'holds' : 'does not hold') + ' a certificate for the host');
    await click(page, await toastBtn(frame, 'leftToastRenew'), 'Renew key');
    const q = await until(async () => await questionText(), 15000);
    check('a real click on Renew key raises the SHELL\'s own question, with Renew key and Cancel', !!q && /^\s*Renew key/.test(q.yes || '') && /Cancel/.test(q.no || ''), q);
    check('the question names the cluster, the constellation they left and the host', !!q && q.text.indexOf(H.host + '/c/studio') >= 0 && /left plaza/.test(q.text) && q.text.indexOf(H.host) >= 0, q && q.text.slice(0, 400));
    check('it says how many are taken off and how many stay, that they still hold the key, and that the host never holds the new one', !!q && /Take 2 people off/.test(q.text) && /2 people with no name on /.test(q.text) && /still hold its key/.test(q.text) && /new key for 1 person who stays,/.test(q.text) && /host never holds it/.test(q.text), q && q.text);
    await page.screenshot({ path: path.join(WORK, 'lf-2-question.png') });
    await ask(false);
    const said = await until(async () => { const x = await readToast(frame); return x.toast && /not confirmed/.test(x.text) ? x : null; }, 10000);
    check('a No is said in the box in the shell\'s words and the box stays', !!said, await readToast(frame));
    const afterNo = await log('studio');
    check('a No sent nothing: the host\'s log is as it was, and no passkey was asked', afterNo.length === before.length && hostPosts() === postsF && (await signCount()) === signsF, [afterNo.length, before.length, hostPosts(), postsF]);
    await sleep(10500);   // the shell refuses a second question for ten seconds after a No
    await click(page, await toastBtn(frame, 'leftToastRenew'), 'Renew key');
    await until(async () => await questionText(), 15000);
    await ask(true);
    await sleep(2500); { const x = await readToast(frame); console.log('NOTE the box right after the Yes: ' + JSON.stringify(x.toast ? x.text : null)); }
    const gone = await until(async () => !(await readToast(frame)).toast, 40000);
    check('after a Yes the box is gone', !!gone);
    const lg = await log('studio');
    const fresh = lg.slice(before.length);
    check('the host took exactly three more events in studio, in this order: a removal, a removal, a key change', eq(fresh.map((x) => x.type), ['member-remove', 'member-remove', 'epoch']), fresh.map((x) => x.type));
    check('the two removals name the two who left (not the page\'s person, nor the owner)', eq(fresh.slice(0, 2).map((x) => x.body.did).sort(), [E.did, S.did].sort()), fresh.slice(0, 2).map((x) => x.body.did));
    const ep = fresh[2] && fresh[2].body;
    check('the key change is a fresh key for exactly one person, made after the removals', !!ep && ep.reason === 'remove' && ep.members && ep.members.count === 1, ep && [ep.reason, ep.members]);
    check('studio now holds one person and plaza\'s two leavers are not in it', JSON.stringify(await sum('studio')).indexOf('"members":1') > 0, await sum('studio'));
    check('exactly three events were sent to the host for it, and the authenticator was asked ' + (certHeld ? 'not at all (a certificate for the host was held)' : 'once (no certificate for the host was held)'), hostPosts() - postsF === 3 && (await signCount()) - signsF === (certHeld ? 0 : 1), [hostPosts() - postsF, await signCount(), signsF, certHeld]);
    const nk = await inPage(page, async (a) => (await window.keoEpochKeys.get(a.cx, a.n)) ? 'held' : 'missing', { cx: cxStudio, n: ep ? ep.epoch : 0 });
    check('the page holds the new key', nk.ok && nk.r === 'held', nk);
    await refresh();
    check('a new reading finds nothing left to do', !(await readToast(frame)).toast && eq((await keoCall(frame, 'cx.left')).r.clusters, []));
    await page.screenshot({ path: path.join(WORK, 'lf-3-after.png') });
    check('plaza itself was not touched by it: no event of the page in plaza besides what the test made', (await log('plaza')).every((x) => ['genesis', 'member-join', 'member-remove', 'epoch'].indexOf(x.type) >= 0) && (await log('plaza')).filter((x) => x.type === 'member-remove').length === 2);

    // ---- asked for something that is not there ----------------------------------------------------------------------------------------------------------
    phase = 'G';
    const bad = await keoCall(frame, 'cx.left.renew', { address: H.host + '/c/studio' });
    check('asking again when nobody is left is refused in words before any question', !bad.ok && /Nobody who has left plaza/.test(bad.e) && !(await questionUp()), bad);
    const bad2 = await keoCall(frame, 'cx.left.renew', { address: H.host + '/c/plaza' });
    check('asking for a constellation that is not a cluster is refused in words before any question', !bad2.ok && /not a cluster/.test(bad2.e) && !(await questionUp()), bad2);
    const bad3 = await keoCall(frame, 'cx.left.renew', { address: 'nonsense' });
    check('an address that is not one is refused', !bad3.ok && !(await questionUp()), bad3);
    check('the world raised no error', errors.length === 0, errors.slice(0, 3));
    check('the page asked nothing of any host but the test\'s own', outside.every((x) => x.indexOf(origin) >= 0 || x.indexOf(registrar.host) >= 0 || /start\.html/.test(x)), outside.filter((x) => x.indexOf(origin) < 0 && x.indexOf(registrar.host) < 0).slice(0, 5));
  } finally {
    await ctx.close().catch(() => {});
    for (const c of toClose) { try { await c.close(); } catch (e) { /* closed */ } }
  }
  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'headless' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
