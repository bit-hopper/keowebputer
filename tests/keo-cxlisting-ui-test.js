// The owner's "Listing" button in the Constellations window (kernel LocalConstellations, LocalIdentity cxListing, bridge op cx.listing) by real clicks against a REAL keo-server:
// which rows have the button (only a constellation the person OWNS), the box it opens under the row (what the host says now, the button that does the other thing), a second
// press closing it, the box closing when "Add a friend" opens its own, nothing asked of the person and no passkey for the read, the shell's own question for the write (a
// "No" sends nothing, says so and sends no POST; a "Yes" lists it), the sentence that comes back, what the host then lists (read by Node from the host's own /listing and by the
// Join pane's own search), taking it off again, text measured against the boxes that hold it, no request outside the package and the host.
// NOT shown: a real authenticator, a headed run, the window in a narrow size, a host that gives a wrong answer (the wire test does that).
// Usage: [KEO_HEADLESS=1] node tests/keo-cxlisting-ui-test.js <repo root> <package folder> <work dir> <keo-server folder>
// Headed unless KEO_HEADLESS=1 (the mode is printed first). Use a FRESH work dir for every run. Declined questions are not asked again for ten seconds.
const fs = require('fs');
const path = require('path');
const { REPO, EXT, WORK } = require('./args.js')();
const SERVER = path.resolve(process.argv[5] || '');
if (!process.argv[5] || !fs.existsSync(path.join(SERVER, 'lib', 'server.js'))) { console.error('usage: node tests/keo-cxlisting-ui-test.js <repo root> <package> <work dir> <keo-server folder>'); process.exit(2); }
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
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
const rowSel = (address, inner) => '[data-lcx=row][data-address="' + address + '"]' + (inner ? ' ' + inner : '');
// what the window shows of the rows and the note, as a person sees it
const readRows = (frame) => frame.evaluate((src) => {
  const w = (new Function('return ' + src))(); if (!w) return null;
  const root = w.targetMorph.renderContext().shapeNode;
  const qa = (s, from) => Array.from((from || root).querySelectorAll(s));
  const txt = (n) => (n ? n.textContent.trim() : null);
  const box = (n) => { if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
  const note = root.querySelector('[data-lcx=note]');
  return { view: w.targetMorph._view, busy: !!w.targetMorph._busy,
    note: note ? { kind: note.className.replace(/lcx-note|top/g, '').trim(), text: txt(note), role: note.getAttribute('role') } : null,
    rows: qa('[data-lcx=row]').map((c) => {
      const lb = c.querySelector('[data-lcx=listing-box]'), btn = c.querySelector('[data-lcx=listing]'), set = c.querySelector('[data-lcx=listing-set]'), st = c.querySelector('[data-lcx=listing-state]');
      return { address: c.getAttribute('data-address'), name: txt(c.querySelector('[data-lcx=name]')), buttons: qa('[data-lcx]', c).map((b) => b.getAttribute('data-lcx')).filter((k) => ['listing', 'invite', 'remove', 'give', 'lounge'].includes(k)),
        listingLabel: btn ? btn.getAttribute('aria-label') : null, box: lb ? { text: txt(st), button: txt(set), buttonClass: set ? set.className : null, boxRect: box(lb), stateRect: box(st), setRect: box(set), over: st.scrollWidth > st.clientWidth + 1 } : null,
        friends: !!c.querySelector('[data-lcx=friends]'), cardRect: box(c) };
    }) };
}, WIN);

(async () => {
  fs.mkdirSync(WORK, { recursive: true });
  const H = await start({ dataDir: path.join(WORK, 'cxl-host-' + process.pid), dev: true, port: 0 });
  const toClose = [H], origin = 'http://' + H.host;
  const ctx = await chromium.launchPersistentContext(path.join(WORK, 'cxl-profile-' + process.pid), Object.assign({ headless, viewport: { width: 1280, height: 1000 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }, headless ? { channel: 'chromium' } : {}));
  console.log('MODE ' + (headless ? 'HEADLESS (newer headless mode, channel chromium)' : 'headed') + '; browser ' + (ctx.browser() ? ctx.browser().version() : 'unknown') + '; package ' + path.basename(EXT) + '; host ' + H.host);
  await ctx.route((u) => { try { return new URL(u).port === '9001'; } catch (e) { return false; } }, (r) => r.abort());
  const outside = [], pagePosts = [];
  ctx.on('request', (r) => { try { if (r.method() === 'POST' && new URL(r.url()).host === H.host) pagePosts.push(new URL(r.url()).pathname); } catch (e) { /* not a url */ } });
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
    const gets = [];
    H.server.on('request', (req) => { if (req.method !== 'POST') gets.push(req.url); });
    const questionHidden = () => page.locator('#keo-confirm').isHidden();
    const answer = async (yes) => {
      await page.bringToFront();
      await page.waitForSelector('#keo-confirm:not([hidden])', { timeout: 30000 });
      const q = await page.evaluate(() => ({ title: document.querySelector('#keo-confirm .title').textContent, text: document.querySelector('#keo-confirm .text').textContent, yes: document.querySelector('#keo-confirm button[data-ans="yes"]').textContent }));
      await page.click('#keo-confirm button[data-ans="' + (yes ? 'yes' : 'no') + '"]');
      return q;
    };
    const hostJson = async (p) => (await fetch(origin + p)).json();
    const A = (n) => H.host + '/c/' + n;

    phase = '1 an identity with a name, two constellations it owns and one it only belongs to';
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
      check('(setup) the person claims a name on the host', r.ok === true, r);
    }
    {
      let p = keoCall(frame, 'cx.create', { name: 'garden', host: H.host, join: 'open' }); await answer(true); let r = await p;
      check('(setup) the person makes the open constellation garden', r.ok, r);
      p = keoCall(frame, 'cx.create', { name: 'club', host: H.host, join: 'invite' }); await answer(true); r = await p;
      check('(setup) ...and the invitation-only club', r.ok, r);
    }
    const O = await F.makePerson('inception');
    const cert = await F.cert(O, { aud: origin, now: Date.now() - 5 * 60000 });
    {
      const st = await F.statement(O, cert, { purpose: 'keo-cx-event', aud: origin, cx: null, type: 'genesis', body: { name: 'node-open', host: H.host, policy: { join: 'open' } } }, { time: Date.now() });
      const res = await fetch(origin + '/c/node-open/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msg: st.msg, bundle: st.bundle }) });
      if (res.status !== 200) throw new Error('the host refused node-open: ' + res.status);
      const p = keoCall(frame, 'cx.join', { address: A('node-open') }); await answer(true); const r = await p;
      check('(setup) another person makes node-open and the person joins it (only a member there)', r.ok, r);
    }
    check('(setup) the host lists nothing yet', (await hostJson('/listing')).entries.length === 0);

    phase = '2 the rows';
    await frame.evaluate(() => { const e = $world.get('IdentityMenuBarEntry'); e.morphMenuItems().find((i) => i[0].indexOf('Constellations ...') === 0)[1](); });
    await until(async () => (await frame.evaluate((src) => !!(new Function('return ' + src))(), WIN)) ? true : null, 20000);
    let v = await until(async () => { const r = await readRows(frame); return r && r.rows.length === 3 ? r : null; }, 30000);
    check('the window lists the three constellations', !!v && eq(v.rows.map((r) => r.name).sort(), ['club', 'garden', 'node-open']), v && v.rows.map((r) => r.name));
    const row = (n) => v.rows.find((r) => r.address === A(n));
    check('the rows the person OWNS (garden and club) have a Listing button, with a label that names the constellation', !!v && !!row('garden') && row('garden').buttons.includes('listing') && row('club').buttons.includes('listing') && row('garden').listingLabel === 'Whether ' + A('garden') + ' is listed on its host', v && v.rows);
    check('...the one the person is only a member of does not (and has no Add a friend either)', !!v && !row('node-open').buttons.includes('listing') && !row('node-open').buttons.includes('invite'), v && row('node-open'));
    check('...no box is open yet, and the page asked the host nothing about listing (the only read of /listing so far is the one made by the test itself, above)', !!v && v.rows.every((r) => !r.box) && gets.filter((u) => /^\/listing/.test(u)).length === 1 && !gets.some((u) => /^\/c\/[a-z-]+\/listing/.test(u)), gets.filter((u) => /listing/.test(u)));
    await page.screenshot({ path: path.join(WORK, 'cxl-1-rows.png') });

    phase = '3 opening and closing the box';
    {
      const g0 = gets.length, s0 = await signCount(), p0 = pagePosts.length;
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      v = await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.box) ? r : null; }, 15000);
      check('Listing opens a box under the row that says it is not listed on the host and that only people who know its address can find it, with a "List it" button', !!v && row('garden') && v.rows.find((r) => r.address === A('garden')).box.text === 'Not listed on ' + H.host + '. Only people who know its address can find it.' && v.rows.find((r) => r.address === A('garden')).box.button === 'List it', v && v.rows.map((r) => r.box));
      check('...only that row has a box; the host saw ONE GET of /c/garden; no POST, no question, no passkey', !!v && v.rows.filter((r) => r.box).length === 1 && gets.slice(g0).filter((u) => /^\/c\//.test(u)).join() === '/c/garden' && pagePosts.length === p0 && await questionHidden() && (await signCount()) === s0, gets.slice(g0));
      const b = v.rows.find((r) => r.address === A('garden')).box;
      check('...the box sits inside its row and the sentence and button fit their boxes', b.boxRect.x >= v.rows.find((r) => r.address === A('garden')).cardRect.x - 1 && b.boxRect.r <= v.rows.find((r) => r.address === A('garden')).cardRect.r + 1 && !b.over && b.setRect.r <= b.boxRect.r + 1, b);
      await page.screenshot({ path: path.join(WORK, 'cxl-2-box.png') });
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      v = await readRows(frame);
      check('a second press of Listing closes the box', v.rows.every((r) => !r.box), v.rows.map((r) => r.box));
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      v = await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.box) ? r : null; }, 15000);
      await clickSel(page, frame, rowSel(A('club'), L('listing')));
      v = await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.address === A('club') && x.box) ? r : null; }, 15000);
      check('opening it on another row moves the box there (one box at a time)', !!v && v.rows.filter((r) => r.box).length === 1 && !!v.rows.find((r) => r.address === A('club')).box, v && v.rows.map((r) => !!r.box));
      await clickSel(page, frame, rowSel(A('club'), L('invite')));
      v = await until(async () => { const r = await readRows(frame); return r && r.note && /no friends added yet/.test(r.note.text) ? r : null; }, 15000);
      check('"Add a friend" (this person has no friends added) answers in its own words and closes the listing box (the two do not sit on each other)', !!v && v.rows.every((r) => !r.box), v && [v.note, v.rows.map((r) => !!r.box)]);
    }

    phase = '4 listing it, and a no';
    {
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.address === A('garden') && x.box) ? r : null; }, 15000);
      const p0 = pagePosts.length, s0 = await signCount();
      await clickSel(page, frame, rowSel(A('garden'), L('listing-set')));
      const q = await answer(false);
      check('List it puts the shell\'s own question (naming the address) before anything is sent', q.title === 'List ' + A('garden') + ' on its host?' && q.yes === 'List it', q);
      v = await until(async () => { const r = await readRows(frame); return r && r.note && !r.busy ? r : null; }, 15000);
      check('a "No" is said as information, not an error ("Not done: it was not confirmed. Nothing was sent."), the box is gone and the window is not stuck', !!v && v.note.kind === 'info' && v.note.text === 'Not done: it was not confirmed. Nothing was sent.' && v.rows.every((r) => !r.box) && !v.busy, v && v.note);
      check('...no POST, no passkey, and the host does not list it', pagePosts.length === p0 && (await signCount()) === s0 && (await hostJson('/c/garden')).listed === false && (await hostJson('/listing')).entries.length === 0);
      await sleep(10500);
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.address === A('garden') && x.box) ? r : null; }, 15000);
      await clickSel(page, frame, rowSel(A('garden'), L('listing-set')));
      await answer(true);
      v = await until(async () => { const r = await readRows(frame); return r && r.note && r.note.kind === 'ok' ? r : null; }, 30000);
      check('a "Yes" lists it, and the window says so in words (in the ok colour) with the address', !!v && v.note.text === A('garden') + ' is listed on its host. Anyone who searches that host\'s list can find it.', v && v.note);
      check('...exactly one POST by the page since the "No", to the listing route of garden', eq(pagePosts.slice(p0), ['/c/garden/listing']), pagePosts.slice(p0));
      const l = await hostJson('/listing');
      check('...and the host\'s own list holds garden, open and not private, with no id, key or DID in it', eq(l.entries, [{ name: 'garden', members: 1, join: 'open', sealed: false, history: false }]) && !/did:keo/.test(JSON.stringify(l)), l);
      await page.screenshot({ path: path.join(WORK, 'cxl-3-listed.png') });
    }

    phase = '5 the box now says listed; taking it off';
    {
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      v = await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.address === A('garden') && x.box) ? r : null; }, 15000);
      const b = v && v.rows.find((r) => r.address === A('garden')).box;
      check('Listing now says it is listed and what that shows, with a "Take it off the list" button that is not the solid one', !!b && b.text === 'Listed on ' + H.host + ': anyone who searches that host\'s list can find its name, how many people are in it, who may join and whether it is private.' && b.button === 'Take it off the list' && !/solid/.test(b.buttonClass) && !b.over, b);
      const p0 = pagePosts.length;
      await clickSel(page, frame, rowSel(A('garden'), L('listing-set')));
      const q = await answer(true);
      check('the question for taking it off names the address and says people who know the address can still reach it', q.title === 'Take ' + A('garden') + ' off the list of its host?' && q.yes === 'Take it off' && /still reach it/.test(q.text), q);
      v = await until(async () => { const r = await readRows(frame); return r && r.note && r.note.kind === 'ok' ? r : null; }, 30000);
      check('the window says it is off the list, in words', !!v && v.note.text === A('garden') + ' is off its host\'s list. People who know its address can still reach it.', v && v.note);
      check('...one more POST, and the host lists nothing again', eq(pagePosts.slice(p0), ['/c/garden/listing']) && (await hostJson('/listing')).entries.length === 0 && (await hostJson('/c/garden')).listed === false);
    }

    phase = '6 an invitation-only one, found by the Join pane';
    {
      await sleep(500);
      await clickSel(page, frame, rowSel(A('club'), L('listing')));
      await until(async () => { const r = await readRows(frame); return r && r.rows.some((x) => x.address === A('club') && x.box) ? r : null; }, 15000);
      await clickSel(page, frame, rowSel(A('club'), L('listing-set')));
      await answer(true);
      v = await until(async () => { const r = await readRows(frame); return r && r.note && r.note.kind === 'ok' ? r : null; }, 30000);
      check('the owner lists the invitation-only club', !!v && /is listed on its host/.test(v.note.text), v && v.note);
      await clickSel(page, frame, L('tab-join'));
      await until(async () => (await frame.evaluate((src) => { const w = (new Function('return ' + src))(); return !!w.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=find-q]'); }, WIN)) ? true : null, 10000);
      await clickSel(page, frame, L('find-q')); await page.keyboard.type('club', { delay: 8 });
      await page.keyboard.press('Enter');
      const hit = await until(async () => frame.evaluate((src) => { const w = (new Function('return ' + src))(); const h = w.targetMorph.renderContext().shapeNode.querySelector('[data-lcx=hit]'); return h ? { address: h.getAttribute('data-address'), facts: h.querySelector('[data-lcx=hit-facts]').textContent.trim() } : null; }, WIN), 15000);
      check('the Join pane\'s own search then finds it and says it is for people the owner adds', !!hit && hit.address === A('club') && hit.facts === '1 member · Only people the owner adds · Not private', hit);
    }

    phase = '6b a host that cannot be reached';
    {
      await clickSel(page, frame, L('tab-list'));
      await until(async () => { const r = await readRows(frame); return r && r.view === 'list' && r.rows.length === 3 ? r : null; }, 15000);
      await H.close(); toClose.splice(toClose.indexOf(H), 1);
      await clickSel(page, frame, rowSel(A('garden'), L('listing')));
      v = await until(async () => { const r = await readRows(frame); return r && r.note && r.note.kind === 'error' ? r : null; }, 30000);
      check('with the host gone, Listing says so in words, in the error style, and opens no box', !!v && /^Could not reach the host/.test(v.note.text) && v.note.role === 'alert' && v.rows.every((r) => !r.box), v && [v.note, v.rows.map((r) => !!r.box)]);
    }

    phase = '7 what left the page';
    check('every POST the page made went to a listing or events route of the host (or the registrar\'s claim)', pagePosts.every((p) => /^\/c\/[a-z0-9-]+\/(events|listing)$/.test(p) || /^\/handles/.test(p)), pagePosts);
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
