// Looking through a host's list from the Join pane of the Constellations window (kernel lively.identity.LocalConstellations, cxSearch of LocalIdentity, the shell's
// cx.search), as a person uses it: real mouse clicks and real keys, against a REAL keo-server host started on a loopback port by this test (the host's own code, from
// the sibling repository, with its listing) and a virtual authenticator. The constellations are made in Node from real identity logs and some of them are listed by
// their owner's signed statement; one is made and not listed.
// What is looked at:
//   - Join has, under the address field and Look up, a section "Or look through a host's list": its hint (a constellation is not listed unless its owner says so), a
//     Host row naming the one host the person holds a name on, a field and a Search button; nothing is asked of the host until Search is pressed;
//   - Search with "garden" lists the listed constellations with that in the name, in name order, each card with its name, its people, who may join and private or not,
//     and a Choose button; the unlisted one is not there; the host saw one GET /listing?q=garden, no POST; nothing was asked of the person and no passkey was used;
//   - Enter in the field searches; typing again drops what was found (it belongs to the text searched); a search that finds nothing says that and that an owner has to
//     choose to list a constellation;
//   - Choose puts the address in the address field and looks it up (one GET of /c/<name>): an invitation-only one shows "Add to my list" and no Join, an open one has Join;
//     the pane is scrolled back to the top so the card is seen;
//   - an empty search shows the first fifty and "Show more", which adds the rest (nine) and goes away; the host saw the second GET with the place to go on from;
//   - no horizontal scroll, every card inside the pane, the field and its button in one row, the texts not wider than their boxes;
//   - a host that cannot be reached is told in words, in the error colour, and nothing is left looking busy;
//   - nothing in all of this asked the network for anything outside the package and the host this test started.
// NOT covered: a real authenticator, a host on a real network or over TLS, a headed run, more than one host in the Host row (the person holds one name), the owner's switch.
// Needs a package whose kernel files hold the Join pane's list search (LocalConstellations, LocalIdentity with cxSearch) and the shell files with `cx.search`.
// Usage: [KEO_HEADLESS=1] node tests/keo-cxfind-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). A headless pass is not a headed pass. Use a FRESH work dir for every run.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxfind-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'));
const { start } = require(path.join(SERVER, 'lib', 'server.js'));
const { idOfPackage } = require('./two-origins.js');
const F = require('./cxlog-fixtures.js');
const ID = idOfPackage(EXT);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0, phase = '0 start';
function check(name, ok, detail) { console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 900) : '')); if (ok) passed++; else { failed++; process.exitCode = 1; } }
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
const selRect = (frame, sel) => rectOf(frame, (s) => { const w = (new Function('return ' + s.win))(); return w && w.targetMorph.renderContext().shapeNode.querySelector(s.sel); }, { win: WIN, sel });
const L = (n) => '[data-lcx=' + n + ']';
const clickSel = async (page, frame, sel) => click(page, await selRect(frame, sel), sel);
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
// what the Join pane shows of the list search, as a person sees it
const readFind = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const m = w.targetMorph, root = m.renderContext().shapeNode;
  const q = (s) => root.querySelector(s), qa = (s) => Array.from(root.querySelectorAll(s)), L = (n) => '[data-lcx=' + n + ']';
  const box = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const cs = (n, k) => (n ? getComputedStyle(n)[k] : null);
  const txt = (n) => (n ? n.textContent.trim() : null);
  const content = q('.lcx-content');
  const found = q(L('found'));
  return { view: m._view, busy: !!m._busy,
    sub: txt(q('.lcx-sub')), hint: txt(q('.lcx-hint')), host: txt(q(L('find-host')) && q(L('find-host')).querySelector('span:not(.lcx-ms)')), hostOptions: qa(L('find-host-option')).map(txt), noHost: !!q(L('find-nohost')),
    qValue: q(L('find-q')) ? q(L('find-q')).value : null, qBox: box(q(L('find-q'))), findBtn: box(q(L('find'))), status: txt(q(L('find-status'))),
    error: q(L('find-error')) ? { text: txt(q(L('find-error'))), color: cs(q(L('find-error')), 'color') } : null, none: txt(q(L('find-none'))),
    hits: qa(L('hit')).map((h) => ({ address: h.getAttribute('data-address'), name: txt(h.querySelector(L('hit-name'))), facts: txt(h.querySelector(L('hit-facts'))), box: box(h), choose: !!h.querySelector(L('hit-choose')),
      nameOver: h.querySelector(L('hit-name')).scrollWidth > h.querySelector(L('hit-name')).clientWidth + 1, factsOver: h.querySelector(L('hit-facts')).scrollWidth > h.querySelector(L('hit-facts')).clientWidth + 1 })),
    more: !!q(L('find-more')), address: q(L('address')) ? q(L('address')).value : null,
    found: found ? { name: txt(found.querySelector('.lcx-found-n')), address: txt(found.querySelector('.lcx-found-a')), invite: !!found.querySelector(L('invite-only')), addlist: !!q(L('addlist')), join: !!q(L('join')) } : null,
    scrollTop: content.scrollTop, scrollW: content.scrollWidth, clientW: content.clientWidth, contentBox: box(content), winBox: box(root) };
}, WIN);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'cxf-host-' + process.pid), dev: true, port: 0 });
  const toClose = [H], origin = 'http://' + H.host;
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxf-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; host ' + H.host);
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [];
  let pagePosts = 0;
  ctx.on('request', (r) => { try { if (r.method() === 'POST' && new URL(r.url()).host === H.host) pagePosts++; } catch (e) { /* not a url */ } });
  ctx.on('request', (r) => { const u = r.url(); if (/^(chrome-extension|data|blob|about|chrome):/.test(u) || /youtube\.com/.test(u)) return; try { if (new URL(u).host === H.host) return; } catch (e) { /* not a url */ } outside.push(r.method() + ' ' + u); });
  await sleep(2500);
  try {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR [' + phase + '] ' + e.message.slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !/compute-pressure|ERR_FILE_NOT_FOUND|youtube\.com|Geolocation|Failed to load resource|net::/.test(m.text())) errors.push('console: [' + phase + '] ' + m.text().slice(0, 200)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
    const signCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.signCount).reduce((a, b) => a + b, 0);
    const keoCall = (fr, op, args) => fr.evaluate(([o, a]) => window.keo.call(o, a, 120000).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e: e.message })), [op, args || {}]);
    const gets = []; let posts = 0;
    H.server.on('request', (req) => { if (req.method === 'POST') posts++; else gets.push(req.url); });
    const questionHidden = () => page.locator('#keo-confirm').isHidden();

    phase = '1 an identity with a name on the host, and what its owners listed';
    await page.goto(`chrome-extension://${ID}/start.html`);
    let frame = await waitForWorld(page, 'gate');
    const made = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }).then((x) => ({ did: x.did })));
    check('(setup) an identity is made', /^did:keo:/.test(made.did), made);
    await frame.evaluate(() => window.keo.call('world.go', { kind: 'enter' }, 60000)).catch(() => {});
    frame = await waitForWorld(page, 'homestar');
    {
      const pending = keoCall(frame, 'host.claim', { name: 'maya-test', host: H.host });
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      await page.click('#keo-confirm button[data-ans="yes"]');
      const r = await pending;
      check('(setup) the person claims a name on the host (the one host the Join pane may then search)', r.ok === true, r);
    }
    const O = await F.makePerson('inception');
    const cert = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 });
    const cxOf = {};
    let clock = Date.now();
    const send = async (url, st) => { const res = await fetch(origin + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) }); return { status: res.status, json: await res.json().catch(() => null) }; };
    const make = async (name, policy, listed) => {
      const st = await F.statement(O, cert, { purpose: 'keo-cx-event', aud: origin, cx: null, type: 'genesis', body: { name, host: H.host, policy } }, { time: Date.now() });
      cxOf[name] = await F.helloHash(st.msg.hello);
      const r = await send('/c/' + name + '/events', st);
      if (r.status !== 200) throw new Error('the host refused ' + name + ': ' + JSON.stringify(r.json));
      if (listed) { clock = Math.max(clock + 1000, Date.now()); const l = await send('/c/' + name + '/listing', await F.statement(O, cert, { purpose: 'keo-cx-listing', aud: origin, name, listed: true }, { time: clock })); if (l.status !== 200) throw new Error('not listed ' + name + ': ' + JSON.stringify(l.json)); }
    };
    await make('garden-club', { join: 'open' }, true);
    await make('garden-shed', { join: 'invite' }, true);
    await make('inner-garden', { join: 'invite', sealed: true }, true);
    await make('lilac-door', { join: 'open', sealed: true, history: true }, true);
    await make('secret-garden', { join: 'open' }, false);
    for (let i = 0; i < 55; i++) await make('many-' + String(i).padStart(2, '0'), { join: 'open' }, true);
    const A = (n) => H.host + '/c/' + n;
    check('(setup) the host lists 59 constellations and holds the sixtieth, unlisted', (await (await fetch(origin + '/listing?limit=50')).json()).entries.length === 50 && (await (await fetch(origin + '/c/secret-garden')).json()).ok === true);

    phase = '2 the Join pane';
    const listingReadsBefore = gets.filter((u) => /^\/listing/.test(u)).length;      // the setup's own check above read it once
    await frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0].indexOf('Constellations ...') === 0)[1](); });
    await until(async () => (await frame.evaluate((src) => !!(new Function('return ' + src))(), WIN)) ? true : null, 20000);
    await until(async () => { const r = await frame.evaluate((src) => { const w = (new Function('return ' + src))(); return w && w.targetMorph._registered === true && w.targetMorph._items !== null; }, WIN); return r; }, 30000);
    await clickSel(page, frame, L('tab-join'));
    let f = await until(async () => { const r = await readFind(frame); return r && r.view === 'join' && r.sub ? r : null; }, 8000);
    check('Join has the section "Or look through a host\'s list", with its hint that nobody is listed unless their owner says so', !!f && f.sub === 'Or look through a host\'s list' && /not listed unless its owner says so/.test(f.hint), f && [f.sub, f.hint]);
    check('...the Host row names the one host the person holds a name on, and the field and Search are there, in one row', !!f && f.host === H.host && f.qValue === '' && !!f.findBtn && Math.abs(f.qBox.y - f.findBtn.y) < 12 && f.findBtn.x > f.qBox.r - 2, f && [f.host, f.qBox, f.findBtn]);
    check('...nothing was asked of the host for it (no /listing read yet), and nothing is listed', gets.filter((u) => /^\/listing/.test(u)).length === listingReadsBefore && f.hits.length === 0 && !f.more);
    await clickSel(page, frame, L('find-host'));
    f = await readFind(frame);
    check('the Host row opens a list of exactly the hosts the person holds a name on', f.hostOptions.length === 1 && f.hostOptions[0] === H.host, f.hostOptions);
    await clickSel(page, frame, L('find-host-option'));
    await page.screenshot({ path: path.join(WORK, 'cxf-1-join.png') });

    phase = '3 searching';
    {
      const g0 = gets.length, p0 = posts, s0 = await signCount(), pp0 = pagePosts;
      await typeInto(page, frame, L('find-q'), 'garden');
      await clickSel(page, frame, L('find'));
      f = await until(async () => { const r = await readFind(frame); return r && r.hits.length ? r : null; }, 15000);
      check('Search "garden" lists the three listed ones in name order: garden-club, garden-shed, inner-garden (and not secret-garden)', !!f && f.hits.map((h) => h.name).join() === 'garden-club,garden-shed,inner-garden', f && f.hits.map((h) => h.name));
      check('...each card says its people, who may join and private or not', !!f && f.hits[0].facts === '1 member · Anyone may join · Not private' && f.hits[1].facts === '1 member · Only people the owner adds · Not private' && f.hits[2].facts === '1 member · Only people the owner adds · Private', f && f.hits.map((h) => h.facts));
      check('...each has a Choose button and the address it stands for', !!f && f.hits.every((h) => h.choose && h.address === A(h.name)), f && f.hits.map((h) => h.address));
      check('...the host saw ONE read, GET /listing?q=garden; no POST by the page, nothing asked of the person, no passkey', gets.slice(g0).filter((u) => /^\/listing/.test(u)).join() === '/listing?q=garden' && posts === p0 && pagePosts === pp0 && await questionHidden() && (await signCount()) === s0, gets.slice(g0));
      check('...no horizontal scroll, every card inside the pane, no text wider than its box', !!f && f.scrollW <= f.clientW + 1 && f.hits.every((h) => h.box.x >= f.contentBox.x - 1 && h.box.r <= f.contentBox.r + 1 && !h.nameOver && !h.factsOver), f && [f.scrollW, f.clientW, f.hits.map((h) => h.box)]);
      await page.screenshot({ path: path.join(WORK, 'cxf-2-results.png') });
    }
    await typeInto(page, frame, L('find-q'), 'garden x');
    f = await readFind(frame);
    check('typing again drops what was found (it belongs to the text that was searched)', f.hits.length === 0 && !f.none && f.qValue === 'garden x', f && [f.hits.length, f.none, f.qValue]);
    await page.keyboard.press('Enter');
    f = await until(async () => { const r = await readFind(frame); return r && r.none ? r : null; }, 15000);
    check('Enter searches: a search that finds nothing says so and that an owner has to choose to list a constellation', !!f && f.none === 'Nothing is listed on ' + H.host + ' with that in its name. An owner has to choose to list a constellation.' && f.hits.length === 0 && !f.more, f && f.none);
    await typeInto(page, frame, L('find-q'), 'LILAC');
    await page.keyboard.press('Enter');
    f = await until(async () => { const r = await readFind(frame); return r && r.hits.length ? r : null; }, 15000);
    check('capitals in the text are ignored; a private one that shares the past says "Private"', !!f && f.hits.length === 1 && f.hits[0].name === 'lilac-door' && f.hits[0].facts === '1 member · Anyone may join · Private', f && f.hits);

    phase = '3b an answer that comes late';
    {
      // The host's answer to this one search is held back for three seconds; the text is changed meanwhile, so the answer belongs to a search that is gone.
      const hold = (route) => sleep(3000).then(() => route.continue()).catch(() => {});
      await ctx.route((u) => /\/listing\?q=garden$/.test(u), hold);
      await typeInto(page, frame, L('find-q'), 'garden');
      await clickSel(page, frame, L('find'));
      await typeInto(page, frame, L('find-q'), 'zzq');
      await sleep(4500);
      f = await readFind(frame);
      check('an answer that arrives after the text was changed is dropped: nothing from the old search is shown under the new text, and nothing is left "Searching ..."', !!f && f.qValue === 'zzq' && f.hits.length === 0 && !f.status && !f.none, f && [f.qValue, f.hits.length, f.status, f.none]);
      await ctx.unroute((u) => /\/listing\?q=garden$/.test(u), hold).catch(() => {});
    }

    phase = '4 choosing one';
    {
      await typeInto(page, frame, L('find-q'), 'garden');
      await page.keyboard.press('Enter');
      await until(async () => { const r = await readFind(frame); return r && r.hits.length === 3 ? r : null; }, 15000);
      // the pane is scrolled down first, with the wheel, so that "back to the top" is something the window has to do
      { const cb = (await readFind(frame)).contentBox; await page.mouse.move(cb.x + cb.w / 2, cb.y + cb.h / 2); await page.mouse.wheel(0, 900); await sleep(400); }
      const scrolled = (await readFind(frame)).scrollTop;
      check('(setup) the pane is scrolled down before one is chosen', scrolled > 50, scrolled);
      const g0 = gets.length, p0 = posts, s0 = await signCount();
      await clickSel(page, frame, '[data-lcx=hit][data-address="' + A('garden-shed') + '"] ' + L('hit-choose'));
      f = await until(async () => { const r = await readFind(frame); return r && r.found ? r : null; }, 15000);
      check('Choose on an invitation-only one puts its address in the address field and looks it up: the card says to ask an owner or an admin and offers "Add to my list", with no Join', !!f && f.address === A('garden-shed') && f.found.name === 'garden-shed' && f.found.invite && f.found.addlist && !f.found.join, f && [f.address, f.found]);
      check('...the pane is scrolled back to the top, so the card is in view', !!f && f.scrollTop === 0, f && f.scrollTop);
      check('...one GET of /c/garden-shed, nothing asked of the person, no passkey, no POST', gets.slice(g0).filter((u) => /^\/c\//.test(u)).join() === '/c/garden-shed' && posts === p0 && await questionHidden() && (await signCount()) === s0, gets.slice(g0));
      check('...and the results are still there under it', !!f && f.hits.length === 3);
      await clickSel(page, frame, '[data-lcx=hit][data-address="' + A('garden-club') + '"] ' + L('hit-choose'));
      f = await until(async () => { const r = await readFind(frame); return r && r.found && r.found.name === 'garden-club' ? r : null; }, 15000);
      check('Choose on an open one shows the Join button instead', !!f && f.address === A('garden-club') && f.found.join && !f.found.invite && !f.found.addlist, f && [f.address, f.found]);
      await page.screenshot({ path: path.join(WORK, 'cxf-3-chosen.png') });
    }

    phase = '5 everything, a page at a time';
    {
      await typeInto(page, frame, L('find-q'), '');
      const g0 = gets.length;
      await clickSel(page, frame, L('find'));
      f = await until(async () => { const r = await readFind(frame); return r && r.hits.length === 50 ? r : null; }, 15000);
      check('an empty search shows the first fifty, with "Show more"', !!f && f.hits.length === 50 && f.more, f && [f.hits.length, f.more]);
      const first = f.hits[49].name;
      await clickSel(page, frame, L('find-more'));
      f = await until(async () => { const r = await readFind(frame); return r && r.hits.length === 59 ? r : null; }, 15000);
      const names = f && f.hits.map((h) => h.name);
      check('"Show more" adds the other nine and goes away; all 59 are there once, in order, and not the unlisted one', !!f && !f.more && new Set(names).size === 59 && names.join() === names.slice().sort().join() && !names.includes('secret-garden') && names[49] === first, f && [f.hits.length, f.more]);
      check('...the host saw GET /listing?q= and then GET /listing?q=&after=' + first, gets.slice(g0).filter((u) => /^\/listing/.test(u)).join(' ') === '/listing?q= /listing?q=&after=' + first, gets.slice(g0));
      check('...still no horizontal scroll', !!f && f.scrollW <= f.clientW + 1, f && [f.scrollW, f.clientW]);
    }

    phase = '6 a host that cannot be reached';
    {
      await typeInto(page, frame, L('find-q'), 'garden');
      await H.close(); toClose.splice(toClose.indexOf(H), 1);
      await clickSel(page, frame, L('find'));
      f = await until(async () => { const r = await readFind(frame); return r && r.error ? r : null; }, 30000);
      check('a host that is gone is told in words, in the error colour, with nothing left "Searching ..." and no results', !!f && /^Could not reach the host/.test(f.error.text) && /rgb\(2\d\d, ?\d+, ?\d+\)|rgb\(225, 29, 72\)/.test(f.error.color) && !f.status && f.hits.length === 0, f && [f.error, f.status, f.hits.length]);
    }
    phase = '7 what left the page';
    check('nothing asked the network for anything outside the package and the host this test started', outside.length === 0, outside.slice(0, 5));
    const noise = errors.filter((e) => !/beforeunload/.test(e));
    check('the page raised no error', noise.length === 0, noise.slice(0, 5));
  } catch (e) {
    console.log('FAIL test aborted in phase ' + phase + ': ' + (e && e.stack || e));
    console.log('errors seen: ' + JSON.stringify(errors.slice(-8)));
    failed++; process.exitCode = 1;
  } finally {
    await ctx.close().catch(() => {});
    for (const h of toClose) await h.close().catch(() => {});
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed (' + (headless ? 'HEADLESS' : 'headed') + ')');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('CRASH [' + phase + ']', e); process.exit(2); });
