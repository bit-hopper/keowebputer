// The HOST screen of the Constellations window (kernel LocalConstellations, "Host" at the right of the bar; LocalIdentity hostKnown / hostRegistration / hostAdmin), by real clicks,
// typing and keys against REAL keo-server hosts started on loopback ports by this test (the host's own code, from the sibling repository), a virtual authenticator, and people made
// in Node who ask hosts for names. And the webIDs window's handling of a claim a host holds for the hosts who run it to say yes to (the error named HostPending).
//
// What it looks at (counted by the checks below):
//   - the bar: "Host" is a lit-able item at the right edge, in the window's own purple, never dimmed (the person holds no name on any host and Create and Join are dimmed), clear of
//     Back and of the centred group; its screen: "Run a host", the field, Look, the hosts this device knows of as buttons that fill the field and send nothing;
//   - Look with nothing typed and with a host that is no host: said in words, no question, no request; a "No" to the shell's question sends nothing and is information, not an error;
//   - a host with no owner: the card says so, offers the one-time code and "Become the owner"; an empty code and a code of the wrong shape are said before any question; a wrong code is
//     refused by the host in its words and the code stays typed; the right code (typed in small letters with dashes) makes the person the owner: the Owner badge, the policy, the
//     requests (none yet); the host holds this identity as its owner and the code no longer works;
//   - the policy: three pills, the host's own value lit; a "No" changes nothing; a "Yes" changes it (the host's own page says so) and the words under the pills follow;
//   - requests: people made in Node ask for names under approval; Refresh lists them (name, short identity, date, waiting first); Say yes and Turn down each ask the shell's question that
//     names the name; the host then holds the answer (the person who was said yes to claims again and holds the name; the one turned down does not), and the rows say so;
//   - a host the person does not run: "You do not run this host", no badge, no policy, no code box; a host that is down: a sentence, the window still works;
//   - typing another host drops what was shown; the last host looked at is still shown on coming back to the screen, with no new question; a pasted link is read as its host;
//   - the webIDs window: a claim under approval comes back as INFORMATION in the shell's own words (not the error colour, not "is yours"), the typed name and host stay, the list stays empty;
//     the person, as owner, says yes to their own request on the Host screen, and the same claim then goes through;
//   - buttons are the window's purple; no sideways scroll; no request outside the package and the hosts this test started.
// NOT covered: a real authenticator (a virtual one shows no prompt timing), TLS or a real host name, a headed run, an admin who is not the owner using the screen, a long list of requests
// (the host and the shell cap it at 200: only the code path is read), the names, admins and constellations parts of a host (slice 4).
// Needs a package whose kernel files hold the Host screen (LocalConstellations, LocalIdentity hostAdmin, WebIDDialog's HostPending) and the shell files of slice 2.
// Usage: [KEO_HEADLESS=1] node tests/keo-hostscreen-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass. Use a FRESH work dir for every run. A declined question is not asked again for ten
// seconds, so the run takes a few minutes.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-hostscreen-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const { idOfPackage } = require('./two-origins.js');
const F = require('./cxlog-fixtures.js');
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, phase = '0 start';
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else { failed++; process.exitCode = 1; } }
const note = (s) => console.log('NOTE ' + s);
const errors = [];
const headless = !!process.env.KEO_HEADLESS;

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
async function rectOf(frame, pick, arg) {
  const r = await frame.evaluate(([src, a]) => { const m = (new Function('return (' + src + ')'))()(a); if (!m) return null; const n = m.renderContext ? m.renderContext().shapeNode : m; try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; }, [pick.toString(), arg]);
  if (!r) return null;
  const off = await (await frame.frameElement()).boundingBox();
  return { x: off.x + r.x, y: off.y + r.y, w: r.w, h: r.h };
}
const click = async (page, r, what) => { if (!r) throw new Error('nothing to click: ' + (what || '?')); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2); };

const WIN = '(() => { const ws = $world.submorphs.filter((m) => m.name === "LocalConstellationsWindow"); return ws[ws.length - 1] || null; })()';
const WEBID = '(() => { const ws = $world.submorphs.filter((m) => m.name === "WebIDWindow"); return ws[ws.length - 1] || null; })()';
const selRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w && w.targetMorph.renderContext().shapeNode.querySelector(s.sel); }, { win: WIN, sel });
const L = (n) => '[data-lcx=' + n + ']';
const clickSel = async (page, frame, sel) => { await frame.evaluate((src) => { const w = (new Function('return ' + src))(); if (w) w.comeForward(); }, WIN); await sleep(120); return click(page, await selRect(frame, sel), sel); };
// what the Host screen shows, as a person sees it
const readWin = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const m = w.targetMorph, root = m.renderContext().shapeNode;
  const q = (s) => root.querySelector(s), qa = (s) => Array.from(root.querySelectorAll(s)), L = (n) => '[data-lcx=' + n + ']';
  const box = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const cs = (n, k) => (n ? getComputedStyle(n)[k] : null);
  const txt = (n) => (n ? n.textContent.trim() : null);
  const tab = (n) => { const b = q(L(n)); return b ? { box: box(b), on: b.classList.contains('active'), disabled: b.getAttribute('aria-disabled') === 'true', bg: cs(b, 'backgroundImage'), opacity: cs(b, 'opacity'), text: txt(b) } : null; };
  const nt = q(L('note')), card = q(L('host-card')), inp = q(L('host-input')), code = q(L('host-code')), content = q('.lcx-content');
  const btn = (n) => { const b = q(L(n)); return b ? { bg: cs(b, 'backgroundImage'), color: cs(b, 'color'), disabled: b.disabled, text: txt(b) } : null; };
  return { title: w.getTitle ? w.getTitle() : null, view: m._view, busy: !!m._busy, header: txt(q('.lcx-hdr')), registered: m._registered,
    tabs: { list: tab('tab-list'), create: tab('tab-create'), join: tab('tab-join'), host: tab('tab-host'), back: tab('back') }, barBox: box(q('.lcx-bar')), winBox: box(root), contentBox: box(content),
    sideways: content ? content.scrollWidth > content.clientWidth + 1 : null,
    input: inp ? inp.value : undefined, look: !!q(L('host-look')), chips: qa(L('host-known-option')).map(txt), chipsEl: !!q(L('host-known')) && qa(L('host-known-option')).length > 0,
    note: nt ? { text: txt(nt), cls: nt.className, color: cs(nt, 'color') } : null,
    card: card ? { host: card.getAttribute('data-host'), name: txt(q(L('host-name'))), role: txt(q(L('host-role'))), claimable: txt(q(L('host-claimable'))), notAdmin: txt(q(L('host-notadmin'))),
      codeBox: !!code, codeValue: code ? code.value : null, claimBtn: btn('host-claim'), policies: ['open', 'approval', 'closed'].map((p) => { const b = q(L('policy-' + p)); return b ? { id: p, text: txt(b), on: b.classList.contains('active'), pressed: b.getAttribute('aria-pressed'), disabled: b.disabled, bg: cs(b, 'backgroundImage') } : null; }).filter(Boolean),
      words: txt(q(L('policy-words'))), box: box(card) } : null,
    requests: q(L('requests-title')) ? { title: txt(q(L('requests-title'))), count: txt(q(L('requests-count'))), none: txt(q(L('requests-none'))), reading: txt(q(L('requests-reading'))), refresh: !!q(L('requests-refresh')),
      rows: qa(L('request')).map((r) => ({ name: txt(r.querySelector(L('request-name'))), who: txt(r.querySelector(L('request-who'))), status: r.getAttribute('data-status'), state: txt(r.querySelector(L('request-state'))).replace(/^[a-z_]+(?=[A-Z])/, ''), buttons: Array.from(r.querySelectorAll('.lcx-actions button')).map(txt), yesBg: cs(r.querySelector(L('request-yes')), 'backgroundImage'), grey: r.classList.contains('grey') })) } : null,
    texts: Array.from(root.querySelectorAll('*')).filter((x) => x.children.length === 0 && x.getBoundingClientRect().width > 0).map((x) => x.textContent.trim()).filter(Boolean) };
}, WIN);
const readWid = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const pane = w.targetMorph, f = (n) => { const m = pane.get(n); return m ? m.textString : undefined; };
  const nm = pane.get('webidNote');
  let color = null;
  if (nm) { const tw = document.createTreeWalker(nm.renderContext().shapeNode, NodeFilter.SHOW_TEXT, { acceptNode: (x) => (x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) }); const t = tw.nextNode(); if (t) color = getComputedStyle(t.parentNode).color; }
  return { fields: { name: f('webidName'), host: f('webidHost') }, items: w._items && w._items.map((r) => r.address), busy: !!w._busy, note: nm ? nm.textString : null, noteKind: w._note ? w._note.kind : null, noteColor: color };
}, WEBID);
const widPart = async (frame, name) => { await frame.evaluate((src) => { const w = (new Function('return ' + src))(); if (w) w.comeForward(); }, WEBID); await sleep(120); return widRect(frame, name); };
const widRect = (frame, name) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w && w.targetMorph && w.targetMorph.get(s.name); }, { win: WEBID, name });
const widType = async (page, frame, name, text) => {
  const part = name === 'webidName' ? 'name' : 'host';
  for (let k = 0; k < 4; k++) {
    await click(page, await widPart(frame, name), 'field ' + name); await sleep(150);
    await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
    if (text) await page.keyboard.type(text, { delay: 10 });
    await sleep(100);
    if ((await readWid(frame)).fields[part] === (text || '')) return;
  }
};
const menuClick = (frame, label) => frame.evaluate((l) => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0] === l || i[0].indexOf(l) === 0)[1](); }, label);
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
const purple = /rgb\(103, ?58, ?183\)/, pink = /rgb\(204, ?0, ?87\)/;
const ISO_DAY = /^[A-Z][a-z]{2} \d{1,2}$/;

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'hs-host-' + process.pid), dev: true, port: 0 });
  const H2 = await start({ dataDir: path.join(WORK, 'hs-host2-' + process.pid), dev: true, port: 0 });
  const toClose = [H, H2];
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'hs-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; hosts ' + H.host + ', ' + H2.host);
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [];
  const DOWN = 'localhost:1';
  const downReqs = [];
  const seenOn = { H: [], H2: [] };
  ctx.on('request', (r) => {
    const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return;
    try { const h = new URL(u).host; if (h === H.host) { seenOn.H.push(r.method() + ' ' + new URL(u).pathname); return; } if (h === H2.host) { seenOn.H2.push(r.method() + ' ' + new URL(u).pathname); return; } if (h === DOWN) { downReqs.push(r.method() + ' ' + u); return; } } catch (e) { /* not a url */ }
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
    // the shell's question, answered by a click; the question as asked is returned
    const answer = async (yes) => { const b = page.locator('#keo-confirm:not([hidden]) button[data-ans="' + (yes ? 'yes' : 'no') + '"]'); await b.waitFor({ timeout: 15000 }); const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent })); await b.click(); return q; };
    const keoCall = (fr, op, args) => fr.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message, n: e.name })), [op, args || {}]);
    const nodePosts = (h) => seenOn[h === H ? 'H' : 'H2'].filter((x) => /^POST /.test(x)).length;
    const hostGet = async (h, p) => (await fetch('http://' + h.host + p)).json();
    const postJson = async (h, p, st) => { const res = await fetch('http://' + h.host + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) }); return { status: res.status, body: await res.json().catch(() => null) }; };
    const personStatement = async (P, h, fields) => F.statement(P, await F.cert(P, { aud: 'http://' + h.host, now: Date.now() - 5 * 60000 }), Object.assign({ aud: 'http://' + h.host }, fields), { time: Date.now() });
    const nodeClaim = async (h, P, name) => postJson(h, '/handles', await personStatement(P, h, { purpose: 'keo-host-claim', name }));
    const nodeAdmin = async (h, P, fields) => postJson(h, '/admin', await personStatement(P, h, Object.assign({ purpose: 'keo-host-admin' }, fields)));
    // the pages the Node side may use: everything the page sent to a host is counted before and after an act
    const people = {};
    for (const n of ['carol', 'dave', 'bob', 'owner2']) people[n] = await F.makePerson('inception');
    const short = (did) => 'keo:' + did.split(':')[3].slice(0, 4) + '…' + did.split(':')[3].slice(-4);

    phase = '1 setup';
    check('both hosts made a one-time code', typeof H.adminCode === 'string' && typeof H2.adminCode === 'string' && H.adminCode !== H2.adminCode);
    { const r = await nodeAdmin(H2, people.owner2, { op: 'claim', code: H2.adminCode }); check('(setup) the second host is claimed by a person made in Node: its owner is not this page\'s identity', r.status === 200 && r.body.role === 'owner', r); }
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const DID = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }).then((x) => x.did));
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    await menuClick(frame, 'Constellations ...');
    let w = await until(async () => { const r = await readWin(frame); return r && r.registered === false ? r : null; }, 30000);
    check('the Constellations window opens; the person holds no name on any host (Create and Join are dimmed)', !!w && w.tabs.create.disabled && w.tabs.join.disabled, w && w.tabs);

    phase = '2 the bar';
    check('"Host" is in the bar, and is NOT dimmed (nobody needs a name on a host to run it)', !!w.tabs.host && !w.tabs.host.disabled && +w.tabs.host.opacity === 1 && !w.tabs.host.on && w.tabs.host.text === 'dnsHost', w.tabs.host);
    {
      const t = w.tabs, bb = w.barBox, hb = t.host.box;
      check('it sits at the right edge of the bar, inside it, clear of the centred group, in the same row', hb.r <= bb.r - 4 && hb.r > bb.r - 20 && hb.x >= t.join.box.r + 4 && Math.abs(hb.y - t.join.box.y) < 3 && hb.x > bb.x + bb.w / 2, [hb, t.join.box, bb]);
      const mid = (t.list.box.x + t.join.box.r) / 2, barMid = (bb.x + bb.r) / 2;
      check('the group of "My constellations", Create and Join is still centred in the bar', Math.abs(mid - barMid) < 12, [mid, barMid]);
    }

    phase = '3 the screen';
    await clickSel(page, frame, L('tab-host'));
    w = await until(async () => { const r = await readWin(frame); return r && r.view === 'host' ? r : null; }, 8000);
    check('a click on Host shows "Run a host" with an empty host field and Look; Host is the lit pill in the window\'s purple', !!w && w.header === 'Run a host' && w.input === '' && w.look && w.tabs.host.on && purple.test(w.tabs.host.bg || '') && !w.tabs.list.on, w && [w.header, w.input, w.tabs.host]);
    check('Back is at the far left of the bar and clear of the tabs', !!w && !!w.tabs.back && w.tabs.back.box.x - w.barBox.x < 20 && w.tabs.back.box.r < w.tabs.list.box.x, w && w.tabs.back);
    check('the screen says a name on a host is not needed, and what Look will and will not do', !!w && w.texts.some((t) => /do not need a name on a host to run it/.test(t)) && w.texts.some((t) => /Nothing is changed by looking\./.test(t) && /passkey/.test(t)), w && w.texts);
    check('no host is known to this device yet, so there are no buttons for known hosts', !!w && w.chips.length === 0 && w.card === null && w.note === null);
    await page.screenshot({ path: path.join(WORK, 'hs-1-screen.png') });
    {
      const s0 = await signCount(), p0 = seenOn.H.length + seenOn.H2.length;
      await clickSel(page, frame, L('host-look'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note ? r : null; }, 5000);
      check('Look with nothing typed says "Type the host." in the error style, asks nothing and sends nothing', !!w && w.note.text === 'Type the host.' && /error/.test(w.note.cls) && !(await questionUp()) && (await signCount()) === s0 && seenOn.H.length + seenOn.H2.length === p0, w && w.note);
      await typeInto(page, frame, L('host-input'), 'not a host!!');
      await clickSel(page, frame, L('host-look'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note && !r.busy && r.note.text !== 'Type the host.' ? r : null; }, 8000);
      check('a host that is no host is refused in the shell\'s words before any question', !!w && /error/.test(w.note.cls) && w.note.text.length > 10 && !(await questionUp()) && (await signCount()) === s0, w && w.note);
      check('the typed host is still in the field after a refusal', !!w && w.input === 'not a host!!', w && w.input);
    }

    phase = '4 a host with no owner: look, and the code';
    await typeInto(page, frame, L('host-input'), H.host);
    {
      const posts0 = nodePosts(H), s0 = await signCount();
      await clickSel(page, frame, L('host-look'));
      const q = await answer(false);
      check('Look asks the shell\'s question first, naming the host and saying it only looks', q.title === 'Look at how ' + H.host + ' is run?' && /Nothing is changed/.test(q.text) && /passkey/.test(q.text) && q.yes === 'Look', q);
      w = await until(async () => { const r = await readWin(frame); return r && r.note && !r.busy ? r : null; }, 8000);
      check('a "No" is information, not an error: "Nothing was sent.", no card, nothing sent to the host, no passkey', !!w && /info/.test(w.note.cls) && /Nothing was sent\./.test(w.note.text) && !/error/.test(w.note.cls) && w.card === null && nodePosts(H) === posts0 && (await signCount()) === s0, w && w.note);
      await sleep(10600);
      await clickSel(page, frame, L('host-look'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && r.card ? r : null; }, 20000);
      check('a "Yes" shows the host\'s card: the host\'s name, no badge, "no owner yet", the code field and "Become the owner"', !!w && w.card.host === H.host && w.card.name === H.host && w.card.role === null && /no owner yet/.test(w.card.claimable || '') && w.card.codeBox && !!w.card.claimBtn && w.card.claimBtn.text === 'Become the owner', w && w.card);
      check('...no policy pills and no requests are drawn for somebody who does not run it', !!w && w.card.policies.length === 0 && w.requests === null);
      check('...the one passkey prompt was asked, and exactly one request went to the host (the signed read)', (await signCount()) === s0 + 1 && nodePosts(H) === posts0 + 1, [await signCount(), s0, nodePosts(H), posts0]);
      check('"Become the owner" is the window\'s purple with white text', !!w && purple.test(w.card.claimBtn.bg || '') && /255, ?255, ?255/.test(w.card.claimBtn.color || ''), w && w.card.claimBtn);
    }
    await page.screenshot({ path: path.join(WORK, 'hs-2-claimable.png') });
    {
      const posts0 = nodePosts(H);
      await clickSel(page, frame, L('host-claim'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note && r.note.text === 'Type the one-time code the host printed.' ? r : null; }, 5000);
      check('an empty code is said in words: no question, nothing sent', !!w && /error/.test(w.note.cls) && !(await questionUp()) && nodePosts(H) === posts0, w && w.note);
      await typeInto(page, frame, L('host-code'), 'ABC-12');
      await clickSel(page, frame, L('host-claim'));
      w = await until(async () => { const r = await readWin(frame); return r && r.note && !r.busy && r.note.text !== 'Type the one-time code the host printed.' ? r : null; }, 8000);
      check('a code of the wrong shape is refused by the shell in its words before any question, and what was typed stays', !!w && /error/.test(w.note.cls) && /twenty letters and digits/.test(w.note.text) && !(await questionUp()) && nodePosts(H) === posts0 && w.card.codeValue === 'ABC-12', w && [w.note, w.card && w.card.codeValue]);
    }
    {
      const wrong = 'ABCDE-12345-FGHJK-MNPQR';
      const hostSays = await nodeAdmin(H, people.carol, { op: 'claim', code: wrong });
      await typeInto(page, frame, L('host-code'), wrong);
      const posts0 = nodePosts(H), s0 = await signCount();
      await clickSel(page, frame, L('host-claim'));
      const q = await answer(true);
      check('Become the owner asks the shell\'s question, naming the host, saying the owner decides who is let in and who helps', q.title === 'Become the owner of ' + H.host + '?' && /owner decides who is let in/.test(q.text) && q.yes === 'Become the owner', q);
      w = await until(async () => { const r = await readWin(frame); return r && r.note && !r.busy && /error/.test(r.note.cls) && r.note.text !== 'Type the one-time code the host printed.' && !/twenty letters/.test(r.note.text) ? r : null; }, 15000);
      check('a wrong code is refused by the host in its own words, shown in the error style; the card is still the claim card and the code stays typed', !!w && w.note.text === (hostSays.body && hostSays.body.error) && !!w.card && !!w.card.claimable && w.card.codeValue === wrong && w.card.role === null, w && [w.note, hostSays.body]);
      check('...one more request went to the host and no new passkey prompt (the certificate was held)', nodePosts(H) === posts0 + 1 && (await signCount()) === s0, [nodePosts(H), posts0, await signCount(), s0]);
    }

    phase = '5 becoming the owner';
    {
      const typed = H.adminCode.toLowerCase().replace(/-/g, ' ');
      await typeInto(page, frame, L('host-code'), typed);
      const s0 = await signCount();
      await clickSel(page, frame, L('host-claim'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && r.card && r.card.role && r.requests && r.requests.none ? r : null; }, 25000);
      check('the right code, typed in small letters and spaces, makes the person the owner: the Owner badge, no claim box, no code field', !!w && w.card.role === 'Owner' && !w.card.claimable && !w.card.codeBox && !w.card.claimBtn, w && w.card);
      check('...the note says so, in the ok style', !!w && !!w.note && /ok/.test(w.note.cls) && w.note.text === 'You are the owner of ' + H.host + '.', w && w.note);
      check('...the policy pills are there with the host\'s own value lit (open), and the words under them say what open means', !!w && w.card.policies.length === 3 && w.card.policies.filter((p) => p.on).map((p) => p.id).join() === 'open' && w.card.policies.map((p) => p.text).join() === 'Open,Needs approval,Closed' && w.card.words === 'Anybody may be given a name on ' + H.host + '.', w && w.card.policies);
      check('...the requests section says nobody has asked for a name yet, with a Refresh button', !!w && w.requests.title === 'Requests for a webID' && w.requests.none === 'Nobody has asked for a webID on ' + H.host + ' yet.' && w.requests.refresh && w.requests.rows.length === 0, w && w.requests);
      check('...the lit pill is the window\'s purple', !!w && purple.test(w.card.policies.find((p) => p.on).bg || '') && !purple.test(w.card.policies.find((p) => !p.on).bg || ''), w && w.card.policies);
      check('...the claim was the only passkey prompt after the look (the certificate was held for the reads that followed)', (await signCount()) === s0, [await signCount(), s0]);
      const admins = await keoCall(frame, 'host.admin.admins', { host: H.host });
      check('the host holds this identity as its owner (read through the shell, no question)', admins.ok && admins.r.admins.length === 1 && admins.r.admins[0].target === DID && admins.r.admins[0].role === 'owner' && !(await questionUp()), admins);
      const again = await nodeAdmin(H, people.carol, { op: 'claim', code: H.adminCode });
      check('the one-time code does not work again', again.status >= 400, again);
    }
    await page.screenshot({ path: path.join(WORK, 'hs-3-owner.png') });

    phase = '6 the policy';
    {
      const p0 = nodePosts(H);
      await clickSel(page, frame, L('policy-approval'));
      let q = await answer(false);
      check('a policy pill asks the shell\'s question: it names the policy, says what it means and that names already given are not touched', q.title === 'Change how ' + H.host + ' takes in new names?' && /"approval"/.test(q.text) && /wait until the hosts who run it say yes/.test(q.text) && /Names already given are not touched/.test(q.text), q);
      w = await until(async () => { const r = await readWin(frame); return r && r.note && /info/.test(r.note.cls) && !r.busy ? r : null; }, 8000);
      check('a "No" changes nothing: the host still takes names openly, the pills are as they were, the note is information', !!w && w.card.policies.find((p) => p.on).id === 'open' && (await hostGet(H, '/registration')).registration === 'open' && nodePosts(H) === p0, w && w.card.policies);
      await sleep(10600);
      await clickSel(page, frame, L('policy-approval'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && r.card && r.card.policies.length && r.card.policies.find((p) => p.on) && r.card.policies.find((p) => p.on).id === 'approval' ? r : null; }, 15000);
      check('a "Yes" lights "Needs approval", and the words under the pills say new people wait', !!w && w.card.words === 'New people wait until the people who run ' + H.host + ' say yes.' && w.note === null, w && [w.card.policies, w.card.words, w.note]);
      check('the host\'s own page says approval', (await hostGet(H, '/registration')).registration === 'approval');
      check('the pills are exclusive: exactly one is lit and aria-pressed follows it', !!w && w.card.policies.filter((p) => p.on).length === 1 && w.card.policies.every((p) => (p.pressed === 'true') === p.on), w && w.card.policies);
    }

    phase = '7 requests';
    const REQ = [['carol', 'garden'], ['dave', 'orchard'], ['bob', 'fern']];
    for (const [who, nm] of REQ) { const r = await nodeClaim(H, people[who], nm); check('(setup) ' + who + ' asks for the name ' + nm + ' and the host holds the request (202)', r.status === 202 && r.body && r.body.pending === true, r); }
    {
      const s0 = await signCount();
      await clickSel(page, frame, L('requests-refresh'));
      w = await until(async () => { const r = await readWin(frame); return r && r.requests && r.requests.rows.length === 3 ? r : null; }, 15000);
      check('Refresh lists the three requests with no question and no passkey prompt', !!w && !(await questionUp()) && (await signCount()) === s0, w && w.requests);
      check('...the heading says "3 waiting", each row names the name asked for and the asker\'s short identity and a date, and says it is waiting', !!w && w.requests.count === '· 3 waiting' && w.requests.rows.every((r) => r.status === 'pending' && r.state === 'Waiting for your answer' && ISO_DAY.test((r.who.split(' · ')[1] || '')) && r.buttons.join() === 'Say yes,Turn down') && REQ.every(([who, nm]) => w.requests.rows.some((r) => r.name === nm && r.who.split(' · ')[0] === short(people[who].did))), w && w.requests);
      check('...Say yes is the window\'s purple, Turn down is the plain button', !!w && w.requests.rows.every((r) => purple.test(r.yesBg || '')));
    }
    await page.screenshot({ path: path.join(WORK, 'hs-4-requests.png') });
    {
      const rowBtn = (nm, id) => '[data-lcx=request][data-name="' + nm + '"] ' + L(id);
      await clickSel(page, frame, rowBtn('orchard', 'request-no'));
      let q = await answer(true);
      check('Turn down asks the shell\'s question, naming the name and the asker, and saying they are told so', /^Turn down the request for the webID orchard@/.test(q.title) && q.title.endsWith(H.host + '?') && q.text.indexOf(people.dave.did.slice(0, 16) + '...' + people.dave.did.slice(-6)) >= 0 && /They are told so if they ask again/.test(q.text) && q.yes === 'Turn it down', q);
      w = await until(async () => { const r = await readWin(frame); return r && r.requests && r.requests.rows.some((x) => x.name === 'orchard' && x.status === 'declined') ? r : null; }, 15000);
      check('the row is now grey and says "Turned down", it has no buttons, and it sorts after the ones still waiting', !!w && (() => { const r = w.requests.rows.find((x) => x.name === 'orchard'); return r.state === 'Turned down' && r.grey && r.buttons.length === 0 && w.requests.rows[w.requests.rows.length - 1].name === 'orchard'; })(), w && w.requests);
      check('...the heading says "2 waiting · 3 in all"', !!w && w.requests.count === '· 2 waiting · 3 in all', w && w.requests.count);
      const claim = await nodeClaim(H, people.dave, 'orchard');
      check('the host holds the answer: dave\'s claim for orchard is refused', claim.status >= 400, claim);

      await clickSel(page, frame, rowBtn('garden', 'request-yes'));
      q = await answer(true);
      check('Say yes asks the question, naming the name, saying they can then claim it by asking again', /^Say yes to the request for the webID garden@/.test(q.title) && /They are then able to claim it, by asking again/.test(q.text) && q.yes === 'Say yes', q);
      w = await until(async () => { const r = await readWin(frame); return r && r.requests && r.requests.rows.some((x) => x.name === 'garden' && x.status === 'approved') ? r : null; }, 15000);
      check('the row says "Said yes: they can claim it by asking again" and has no buttons; one request is still waiting and is listed first', !!w && (() => { const r = w.requests.rows.find((x) => x.name === 'garden'); return r.state === 'Said yes: they can claim it by asking again' && r.buttons.length === 0 && w.requests.rows[0].name === 'fern' && w.requests.rows[0].status === 'pending'; })(), w && w.requests);
      const mine = await nodeClaim(H, people.carol, 'garden');
      check('carol claims again and holds the name garden (the host answers 200 with her record)', mine.status === 200 && mine.body && mine.body.ok === true, mine);
      await clickSel(page, frame, L('requests-refresh'));
      w = await until(async () => { const r = await readWin(frame); return r && r.requests && r.requests.rows.length === 2 ? r : null; }, 15000);
      check('once she holds the name her request is gone from the list (the host keeps no spent request): fern, waiting, and orchard, turned down, remain; the heading says "1 waiting · 2 in all"', !!w && w.requests.rows.map((x) => x.name).join() === 'fern,orchard' && w.requests.count === '· 1 waiting · 2 in all', w && w.requests);
    }

    phase = '8 a host the person does not run, a host that is down, and typing';
    await typeInto(page, frame, L('host-input'), H2.host);
    check('typing another host drops the card, the requests and the note', await (async () => { const r = await readWin(frame); return !!r && r.card === null && r.requests === null && r.note === null && r.input === H2.host; })());
    {
      const s0 = await signCount();
      await clickSel(page, frame, L('host-look'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && r.card ? r : null; }, 20000);
      check('a host the person does not run: the card says "You do not run this host", has no badge, no policy, no requests and no code box', !!w && w.card.host === H2.host && w.card.role === null && /You do not run this host/.test(w.card.notAdmin || '') && w.card.policies.length === 0 && !w.card.codeBox && w.requests === null && !w.card.claimable, w && w.card);
      check('...a new host asks the passkey once more (its own certificate)', (await signCount()) === s0 + 1, [await signCount(), s0]);
    }
    {
      const s0 = await signCount();
      await typeInto(page, frame, L('host-input'), 'http://' + H.host + '/');
      await clickSel(page, frame, L('host-look'));
      w = await until(async () => { const r = await readWin(frame); return r && r.card && r.card.host === H.host && r.requests && r.requests.rows.length ? r : null; }, 15000);
      check('a pasted link is read as its host, with no question and no passkey (the certificate for H is still held); the card is the owner\'s again', !!w && w.card.role === 'Owner' && !(await questionUp()) && (await signCount()) === s0 && w.requests && w.requests.rows.map((x) => x.name).sort().join() === 'fern,orchard', w && [w.card && w.card.role, w.requests && w.requests.rows.length, await questionUp(), await signCount(), s0]);
    }
    {
      await typeInto(page, frame, L('host-input'), DOWN);
      await clickSel(page, frame, L('host-look'));
      let sawQ = null;
      w = await until(async () => { if (await questionUp()) { sawQ = await answer(true); } const r = await readWin(frame); return r && r.note && !r.busy && /error/.test(r.note.cls) ? r : null; }, 30000);
      check('a host that is down: a sentence in the error style, no card, the window still answers', !!w && w.note.text.length > 10 && w.card === null && w.view === 'host', w && w.note);
      note('the host that is down: question ' + (sawQ ? 'asked ("' + sawQ.title + '")' : 'not asked') + '; the sentence: ' + (w && w.note && w.note.text));
      await typeInto(page, frame, L('host-input'), H2.host);
      check('and typing again brings the window back to a plain field', await (async () => { const r = await readWin(frame); return !!r && r.note === null && r.card === null; })());
    }

    phase = '9 leaving the screen and coming back; known hosts';
    {
      await typeInto(page, frame, L('host-input'), H.host);
      await clickSel(page, frame, L('host-look'));
      await until(async () => { const r = await readWin(frame); return r && r.card && r.card.host === H.host && r.requests && r.requests.rows.length === 2 ? r : null; }, 15000);
      await clickSel(page, frame, L('tab-list'));
      await until(async () => { const r = await readWin(frame); return r && r.view === 'list' ? r : null; }, 8000);
      const s0 = await signCount(), p0 = seenOn.H.length;
      await clickSel(page, frame, L('tab-host'));
      w = await until(async () => { const r = await readWin(frame); return r && r.view === 'host' ? r : null; }, 8000);
      check('coming back to Host shows the last host and its card as they were, with no question and no request', !!w && w.input === H.host && !!w.card && w.card.host === H.host && w.card.role === 'Owner' && w.requests.rows.length === 2 && !(await questionUp()) && (await signCount()) === s0 && seenOn.H.length === p0, w && [w.input, w.card && w.card.host, w.requests && w.requests.rows.length, await questionUp(), [await signCount(), s0], seenOn.H.slice(p0)]);
    }
    {
      // a constellation on the list makes its host known to this device: the person can then pick it instead of typing it
      const add = keoCall(frame, 'cx.add', { address: H2.host + '/c/garden' });
      await answer(true);
      const r = await add;
      check('(setup) a constellation on the second host is put on the list, so the device knows that host', r.ok, r);
      await clickSel(page, frame, L('tab-list'));
      await until(async () => { const r2 = await readWin(frame); return r2 && r2.view === 'list' ? r2 : null; }, 8000);
      await clickSel(page, frame, L('tab-host'));
      w = await until(async () => { const r2 = await readWin(frame); return r2 && r2.view === 'host' && r2.chips.length ? r2 : null; }, 8000);
      check('the screen offers the known host as a button, labelled "Known:"', !!w && w.chips.join() === H2.host && w.texts.indexOf('Known:') >= 0, w && w.chips);
      const p0 = seenOn.H.length + seenOn.H2.length;
      await clickSel(page, frame, L('host-known-option'));
      w = await until(async () => { const r2 = await readWin(frame); return r2 && r2.input === H2.host ? r2 : null; }, 8000);
      check('a click on it puts the host in the field and sends nothing; the earlier card is dropped (it was about another host)', !!w && w.card === null && !(await questionUp()) && seenOn.H.length + seenOn.H2.length === p0, w && [w.input, w.card]);
    }

    phase = '10 the webIDs window: a claim that waits';
    await typeInto(page, frame, L('host-input'), H.host);
    await clickSel(page, frame, L('host-look'));
    await until(async () => { const r = await readWin(frame); return r && r.card && r.card.host === H.host ? r : null; }, 15000);
    await frame.evaluate(() => new Promise((res) => lively.require('lively.identity.WebIDDialog').toRun(() => { lively.identity.WebIDDialog.open({}); res(); })));
    let wid = await until(async () => { const r = await readWid(frame); return r && r.items ? r : null; }, 20000);
    check('the webIDs window opens with no webID', !!wid && wid.items.length === 0, wid);
    await widType(page, frame, 'webidName', 'maya');
    await widType(page, frame, 'webidHost', H.host);
    {
      await click(page, await widPart(frame, 'webidClaim'), 'Claim');
      const q = await answer(true);
      check('the claim question on a host that decides by approval says the request waits for the hosts who run it', /asks the hosts who run it before it gives out a name, so your request waits for their answer/.test(q.text), q);
      wid = await until(async () => { const r = await readWid(frame); return r && r.note && !r.busy ? r : null; }, 25000);
      check('the window shows the host\'s waiting as INFORMATION, in the shell\'s words: "The hosts who run <host> need to say yes first"', !!wid && wid.noteKind === 'info' && /The hosts who run /.test(wid.note) && wid.note.indexOf(H.host) >= 0 && /need to say yes first/.test(wid.note), wid);
      check('...not in the error colour (pink), and not as "is yours"', !!wid && !pink.test(wid.noteColor || '') && !/is yours/.test(wid.note), wid && [wid.noteColor, wid.note]);
      {
        // the ink of the note (a Range over its text, one rectangle per line) against the Close button and the window's own bottom: the sentence runs to three lines
        // and used to sit under Close with no webID listed
        const ink = await frame.evaluate((src) => {
          const w = (new Function('return ' + src))(); const pane = w.targetMorph, nm = pane.get('webidNote'), cl = pane.get('webidClose');
          const tw = document.createTreeWalker(nm.renderContext().shapeNode, NodeFilter.SHOW_TEXT); const rs = [];
          for (let t = tw.nextNode(); t; t = tw.nextNode()) { if (!t.nodeValue.trim()) continue; const r = document.createRange(); r.selectNodeContents(t); for (const b of r.getClientRects()) if (b.width > 0) rs.push({ l: b.left, t: b.top, r: b.right, b: b.bottom }); }
          const c = cl.renderContext().shapeNode.getBoundingClientRect(), p = pane.renderContext().shapeNode.getBoundingClientRect();
          return { lines: rs, close: { l: c.left, t: c.top, r: c.right, b: c.bottom }, pane: { l: p.left, t: p.top, r: p.right, b: p.bottom } };
        }, WEBID);
        const hit = ink.lines.filter((a) => a.l < ink.close.r && a.r > ink.close.l && a.t < ink.close.b && a.b > ink.close.t);
        const out = ink.lines.filter((a) => a.l < ink.pane.l - 1 || a.r > ink.pane.r + 1 || a.b > ink.pane.b + 1);
        check('the waiting sentence, however many lines it takes, does not run under the Close button and stays inside the window', ink.lines.length > 0 && hit.length === 0 && out.length === 0, { lines: ink.lines.length, hit, out, close: ink.close, pane: ink.pane });
      }
      check('...the list stays empty and the typed name and host stay in their boxes', !!wid && wid.items.length === 0 && wid.fields.name === 'maya' && wid.fields.host === H.host, wid);
      await page.screenshot({ path: path.join(WORK, 'hs-5-pending.png') });
    }
    {
      await clickSel(page, frame, L('requests-refresh'));
      w = await until(async () => { const r = await readWin(frame); return r && r.requests && r.requests.rows.some((x) => x.name === 'maya') ? r : null; }, 15000);
      check('on the Host screen the person\'s own request is listed, waiting, from their own short identity', !!w && (() => { const r = w.requests.rows.find((x) => x.name === 'maya'); return r.status === 'pending' && r.who.split(' · ')[0] === short(DID); })(), w && w.requests);
      await clickSel(page, frame, '[data-lcx=request][data-name="maya"] ' + L('request-yes'));
      await answer(true);
      w = await until(async () => { const r = await readWin(frame); return r && r.requests && r.requests.rows.some((x) => x.name === 'maya' && x.status === 'approved') ? r : null; }, 15000);
      check('Say yes to it: the row reads "Said yes"', !!w, w && w.requests);
      await click(page, await widPart(frame, 'webidClaim'), 'Claim');
      await answer(true);
      wid = await until(async () => { const r = await readWid(frame); return r && r.items && r.items.length === 1 && !r.busy ? r : null; }, 30000);
      check('the same claim, made again, goes through: the webID is listed and the note says it is the person\'s', !!wid && wid.items[0] === 'maya@' + H.host && wid.noteKind === 'ok' && /is yours/.test(wid.note), wid);
    }

    phase = '11 the whole run';
    w = await readWin(frame);
    check('no sideways scroll in the window\'s pane on the Host screen', !!w && w.sideways === false, w && w.sideways);
    check('no request left the package except to the hosts this test started (and the one that is down)', outside.length === 0, outside.slice(0, 6));
    check('the requests to the host that is down were only the browser\'s own attempts to reach it (no POST)', downReqs.every((x) => /^(GET|OPTIONS) /.test(x)), downReqs);
    check('no page error and no console error during the run', errors.length === 0, errors.slice(0, 6));
  } catch (e) { check('the run finished', false, String(e && e.stack || e).slice(0, 900)); }
  finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) { try { await h.close(); } catch (e) { /* closed */ } }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
