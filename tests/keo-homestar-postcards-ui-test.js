// THE POSTCARDS CARD OF THE HOMESTAR, THE WAY IN AND OUT OF THE POSTCARDS PAGE (kernel lively.identity.Homestar `_buildPostcardsCard`, HomestarUI `emblemUrl`, PostcardsPage, PostcardArt `tabs`,
// MenuBarEntry): a person gets to the page where postcards are made from the Postcards card of their homestar, not from the menu bar. By a real mouse and real keys, a virtual authenticator.
//   A  the card: its words and their order, the emblem, Mailbox and Map grey with their tooltip, "+ Postcard", the empty Gallery; the identity menu no longer holds "Postcards"
//   B  the card at widths of 1360, 1000, 700, 420 and 320 points: nothing over the edge or over anything else, no word cut off, the row of entries wrapping
//   C  presses: Mailbox and Map do nothing; Stamps, Studio, "+ Postcard" and "Open the Studio" go to the page at the right place; the emblem and the name lead back
//   D  on the page: the same four entries, Mailbox and Map grey and inert, the arrow keys passing them over, "+ Postcard" keeping the card that is being made, the emblem leaving with what
//      was typed a moment before kept
//   E  the page's head at narrow widths
//   F  a STAND-IN: a page served by a host (a handle, not an identity) still builds the old reel of postcards, and a local identity builds no reel
// NOT covered: a headed run, touch, a screen reader, a hover showing the tooltip (the title attribute the browser shows is read, not the bubble), a second press while the move is on (a click count of two does not reproduce it),
// the keyboard on the homestar's morphic buttons (they take no focus), a window under 320 points.
// Usage: [KEO_HEADLESS=1] node keo-homestar-postcards-ui-test.js <repo root> <package folder> <work dir>          KEO_SHOTS=<folder> keeps screenshots
const path = require('path');
const args = require('./args.js')(), { check, note, until, sleep, world, worldOf, call, go, start, phase, pointOf, pressMorph } = require('./studio-rig.js');

start(args, { viewport: { width: 1360, height: 1000 } }, async (page, t) => {
  let w;
  const shot = async (name) => { if (process.env.KEO_SHOTS) { await sleep(500); await page.screenshot({ path: path.join(process.env.KEO_SHOTS, name + '.png') }); } };
  const kind = () => w.evaluate(() => window.keo.init.startup.kind).catch(() => null);
  const kept = async () => { const r = await call(w, 'studio.open'); return r.ok ? r.r : r; };
  const draft = () => w.evaluate(() => JSON.parse(JSON.stringify(lively.identity.PostcardsPage.current.page.draft)));
  const tabOn = () => w.evaluate(() => { const o = document.querySelector('.kps-tabs .on'); return o && o.getAttribute('data-tab'); });
  // Arrives at another world, or says by name that it did not (a press that does nothing, or goes to the wrong world, must not show only as a test that stopped)
  const reach = async (what, wanted) => { const f = await world(page, wanted).catch(() => null); check(what + ' takes the person to the ' + (wanted === 'homestar' ? 'homestar' : 'postcards page'), !!f); if (!f) throw new Error('did not arrive at ' + wanted + ' (' + what + ')'); return f; };
  // Everything the card holds, read from the morphs: the rectangles are on the browser window
  const look = () => w.evaluate(() => {
    const c = $world.get('HomestarPostcards');
    if (!c) return null;
    const rect = (m) => { const b = m.renderContext().shapeNode.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10); };
    const items = [];
    (function walk(m, owner) { (m.submorphs || []).forEach((s) => {
      const n = s.renderContext().shapeNode, img = n.tagName === 'IMG' ? n : n.querySelector('img'), isText = typeof s.textString === 'string';
      items.push({ name: s.getName(), owner: owner, rect: rect(s), text: isText ? s.textString : null, colour: isText ? (() => { let e = n; while (e.firstElementChild) e = e.firstElementChild; return getComputedStyle(e).color; })() : null, tip: n.parentNode && s.renderContext().morphNode ? s.renderContext().morphNode.getAttribute('title') : null, image: s instanceof lively.morphic.Image ? !!(img && img.complete && img.naturalWidth > 0) : null,
        clipped: isText && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1) });
      walk(s, s.getName() || owner); }); })(c, 'card');
    return { card: rect(c), win: [innerWidth, innerHeight], items: items };
  });
  const byName = (l, n) => l.items.find((i) => i.name === n);
  const textOf = (l, n) => l.items.find((i) => i.owner === n && i.text !== null);
  const inside = (r, o, by) => r[0] >= o[0] - by && r[1] >= o[1] - by && r[0] + r[2] <= o[0] + o[2] + by && r[1] + r[3] <= o[1] + o[3] + by;
  const apart = (a, b) => a[0] + a[2] <= b[0] + 0.5 || b[0] + b[2] <= a[0] + 0.5 || a[1] + a[3] <= b[1] + 0.5 || b[1] + b[3] <= a[1] + 0.5;
  // what is wrong with the card as drawn: a part outside its owner, two parts of one owner on each other, a word cut off, the card outside the window
  const problems = (l) => {
    const bad = [], owners = { card: l.card };
    l.items.forEach((i) => { if (i.name) owners[i.name] = i.rect; });
    l.items.forEach((i) => { if (!inside(i.rect, owners[i.owner] || l.card, 1)) bad.push('outside its owner: ' + (i.name || i.text)); if (i.clipped) bad.push('cut off: ' + i.text); });
    const kids = {}; l.items.forEach((i) => { (kids[i.owner] = kids[i.owner] || []).push(i); });
    Object.keys(kids).forEach((o) => { const k = kids[o]; for (let a = 0; a < k.length; a++) for (let b = a + 1; b < k.length; b++) if (!apart(k[a].rect, k[b].rect)) bad.push('lying over each other: ' + (k[a].name || k[a].text) + ' and ' + (k[b].name || k[b].text)); });
    if (l.card[0] < 0 || l.card[0] + l.card[2] > l.win[0]) bad.push('the card is outside the window');
    return bad;
  };
  // the card, once it has held still for a moment (the homestar is drawn again after a resize, and the morphs are new ones)
  const still = async () => { let a = null; for (let i = 0; i < 40; i++) { const l = await look().catch(() => null); if (l && a && JSON.stringify(l.card) === JSON.stringify(a.card) && l.items.length === a.items.length) return l; a = l; await sleep(300); } return a; };

  phase('A the card');
  w = await world(page, 'gate');
  await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
  w = await go(page, w, { kind: 'enter' }, 'homestar');
  const menu = await until(() => w.evaluate(() => { const l = $world.get('IdentityMenuBarEntry').morphMenuItems().map((i) => i[0]); return l.indexOf('Sign out') >= 0 ? l : null; }));
  check('the identity menu holds no "Postcards": the way in is the homestar\'s card', !!menu && menu.indexOf('Postcards') < 0 && menu.indexOf('Diary') >= 0, menu);
  await until(() => pointOf(w, 'HomestarPostcards'));
  let c = await still();
  check('the homestar holds the Postcards card', !!c && c.items.length > 10, c && c.items.length);
  const words = c.items.filter((i) => i.text !== null).map((i) => i.text).sort();
  const want = ['+ Postcard', '0 cards', 'Gallery', 'Map', 'Mailbox', 'Open the Studio', 'Postcards', 'Shared by you', 'Showing your cards here comes later. Until then you can make one in the Studio.', 'Stamps', 'Studio', 'You show no postcards here yet'].sort();
  check('with the words of the card and no others', JSON.stringify(words) === JSON.stringify(want), words);
  const entries = ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => byName(c, 'PostcardsEntry' + n));
  check('the four entries are in one row, in the order Mailbox, Map, Stamps, Studio', entries.every((e) => !!e) && entries.every((e, i) => i === 0 || (e.rect[0] > entries[i - 1].rect[0] + entries[i - 1].rect[2] - 1 && Math.abs(e.rect[1] - entries[0].rect[1]) < 1)), entries.map((e) => e && e.rect));
  const lab = (n) => textOf(c, 'PostcardsEntry' + n);
  check('Mailbox and Map carry the title "(coming soon)" that the browser shows when they are pointed at, Stamps and Studio carry none', byName(c, 'PostcardsEntryMailbox').tip === 'Mailbox (coming soon)' && byName(c, 'PostcardsEntryMap').tip === 'Map (coming soon)' && !byName(c, 'PostcardsEntryStamps').tip && !byName(c, 'PostcardsEntryStudio').tip, entries.map((e) => e.tip));
  check('and are written in a grey, the other two in the accent', lab('Mailbox').colour === lab('Map').colour && lab('Stamps').colour === lab('Studio').colour && lab('Mailbox').colour !== lab('Stamps').colour, ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => lab(n).colour));
  const emblem = c.items.find((i) => i.image !== null), nameAt = c.items.find((i) => i.text === 'Postcards').rect, newBtn = byName(c, 'PostcardsNew');
  check('the emblem is drawn (its picture is loaded), 1.6 times as wide as it is high, before the name', !!emblem && emblem.image === true && Math.abs(emblem.rect[2] / emblem.rect[3] - 1.6) < 0.05 && emblem.rect[0] + emblem.rect[2] <= nameAt[0] + 1, [emblem, nameAt]);
  check('"+ Postcard" is at the right of the card, level with the name', !!newBtn && newBtn.rect[0] > nameAt[0] + nameAt[2] && newBtn.rect[1] < nameAt[1] + nameAt[3] && newBtn.rect[0] + newBtn.rect[2] <= c.card[0] + c.card[2] - 19, [newBtn && newBtn.rect, nameAt]);
  const tray = byName(c, 'PostcardsGallery');
  check('the Gallery is empty and says so, with "Open the Studio" inside its tray', !!tray && /no postcards here yet/.test(c.items.find((i) => i.owner === 'PostcardsGallery' && /no postcards/.test(i.text || '')).text) && !!byName(c, 'PostcardsOpenStudio') && byName(c, 'PostcardsOpenStudio').owner === 'PostcardsGallery');
  check('nothing over the edge, over anything else or cut off', problems(c).length === 0, problems(c));
  await shot('a-homestar-1360');

  phase('B widths');
  for (const width of [1360, 1000, 700, 420, 320]) {
    await page.setViewportSize({ width, height: 1000 }); await sleep(500);
    c = await still();
    const bad = c ? problems(c) : ['no card'];
    check(width + ' wide: the card is inside the window, nothing lies over anything or is cut off', !!c && bad.length === 0, bad);
    const e = ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => byName(c, 'PostcardsEntry' + n).rect), rows = new Set(e.map((r) => Math.round(r[1]))).size, nb = byName(c, 'PostcardsNew').rect, nm = c.items.find((i) => i.text === 'Postcards').rect;
    const need = e.reduce((s, r) => s + r[2], 0) + 3 * 8, room = c.card[2] - 40;         // the four entries and their gaps, and the card's inside
    check(width + ' wide: the entries are in ' + (need <= room + 0.5 ? 'one row' : 'more than one row'), need <= room + 0.5 ? rows === 1 : rows >= 2, [rows, need, room]);
    if (width === 1360) check('1360 wide: one row', rows === 1, rows);
    if (width === 320) check('320 wide: the row wraps', rows >= 2, rows);
    check(width + ' wide: "+ Postcard" is ' + (c.card[2] >= 336 ? 'beside the name' : 'under the name'), c.card[2] >= 336 ? nb[1] < nm[1] + nm[3] : nb[1] >= nm[1] + nm[3] - 1, [nb, nm]);
    const e0 = e.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    check(width + ' wide: the entries read in the same order along the rows', e.every((r, i) => r === e0[i]), e);
    await shot('b-homestar-' + width);
  }
  await page.setViewportSize({ width: 1360, height: 1000 }); await sleep(500);
  c = await still();

  phase('C presses');
  t.dialogs.length = 0;      // the browser's own questions are recorded by the rig; none may come from these moves
  await pressMorph(page, w, 'PostcardsEntryMailbox'); await sleep(1500);
  check('a press on Mailbox does nothing: the same world, still the homestar', (await kind()) === 'homestar' && worldOf(page) === w && !!(await look()));
  await pressMorph(page, w, 'PostcardsEntryMap'); await sleep(1500);
  check('nor one on Map', (await kind()) === 'homestar' && worldOf(page) === w && !!(await look()));
  check('the page did not come', await w.evaluate(() => !document.querySelector('.kpp')));
  await pressMorph(page, w, 'PostcardsEntryStamps');
  w = await reach('a press on Stamps', 'postcards');
  await until(() => w.evaluate(() => document.querySelector('.kpa')));
  check('a press on Stamps opens the page at the album', await w.evaluate(() => !!document.querySelector('.kpa') && !document.querySelector('.kps') && document.querySelector('.kpp-views .on').getAttribute('data-tab') === 'stamps'));
  await shot('c-page-stamps');
  await w.locator('.kpp-home').click();
  w = await reach('the emblem and the name', 'homestar');
  check('the emblem and the name lead back to the homestar', (await kind()) === 'homestar' && !!(await until(() => look())));
  await pressMorph(page, w, 'PostcardsEntryStudio');
  w = await reach('a press on Studio', 'postcards');
  check('a press on Studio opens the page at the Studio, at its first tab', await w.evaluate(() => (document.querySelector('.kps h1') || {}).textContent === 'Studio' && document.querySelector('.kpp-views .on').getAttribute('data-tab') === 'studio') && await tabOn() === 'collage', await tabOn());
  await w.locator('.kpp-home').click();
  w = await reach('the emblem and the name', 'homestar');
  await until(() => look());
  await pressMorph(page, w, 'PostcardsNew');
  w = await reach('a press on "+ Postcard"', 'postcards');
  check('"+ Postcard" on the card opens the Studio', await w.evaluate(() => (document.querySelector('.kps h1') || {}).textContent) === 'Studio' && await tabOn() === 'collage');
  await w.locator('.kpp-home').click();
  w = await reach('the emblem and the name', 'homestar');
  await until(() => look());
  await pressMorph(page, w, 'PostcardsOpenStudio');
  w = await reach('a press on "Open the Studio"', 'postcards');
  check('"Open the Studio" in the empty Gallery opens the Studio', await w.evaluate(() => (document.querySelector('.kps h1') || {}).textContent) === 'Studio');
  check('the menu bar names the page', await until(() => w.evaluate(() => { const e = $world.get(/^MenuBar/).submorphs.find((m) => m.name === 'WorldNameMenuBarEntry'); return e.textString === 'Postcards'; })));
  // Every one of these moves was made by a real press, after which the browser asks "Leave site?" unless the world lifted its exit warning for the call
  check('none of these moves (the four buttons, and the emblem on the way back each time) raised the browser\'s leave-site question', t.dialogs.length === 0, t.dialogs);
  check('the runtime\'s exit warning is on in the world that was reached (a reload by the person still asks)', await w.evaluate(() => lively.Config.askBeforeQuit === true));

  phase('D on the page');
  const views = () => w.evaluate(() => Array.from(document.querySelectorAll('.kpp-views button')).map((b) => ({ id: b.getAttribute('data-tab'), soon: b.classList.contains('soon'), off: b.getAttribute('aria-disabled'), on: b.classList.contains('on'), tip: b.title, colour: getComputedStyle(b).color, text: b.textContent })));
  let v = await views();
  check('the page holds the same four entries in the same order, and "+ Postcard" at the right', v.map((x) => x.text).join() === 'Mailbox,Map,Stamps,Studio' && await w.evaluate(() => { const n = document.querySelector('.kpp-new'), t = document.querySelector('.kpp-views').getBoundingClientRect(), b = n.getBoundingClientRect(), box = document.querySelector('.kpp-top').getBoundingClientRect(); return n.textContent === '+ Postcard' && b.left > t.right && b.right <= box.right && b.right > box.right - 40; }), v.map((x) => x.text));
  check('Mailbox and Map are grey, say (coming soon) and are marked as not available; Stamps and Studio are not', v[0].soon && v[1].soon && v[0].off === 'true' && v[1].off === 'true' && v[0].tip === 'Mailbox (coming soon)' && v[1].tip === 'Map (coming soon)' && !v[2].soon && !v[3].soon && v[2].off === null && v[3].off === null && v[0].colour === v[1].colour && v[0].colour !== v[2].colour && v[0].colour !== 'rgb(255, 255, 255)', v);
  check('the page\'s "+ Postcard" shares no key with the Studio\'s own "Start a new card" (a test and a script find that one by its key)', await w.evaluate(() => document.querySelectorAll('[data-k=new]').length === 1 && document.querySelector('[data-k=new]').textContent === 'Start a new card'));
  check('the open one is Studio', v[3].on && !v[2].on && !v[0].on && !v[1].on, v.map((x) => x.on));
  // `force`: the button is marked as not available, so the tool would wait for it for ever; the press is still a real mouse press at its middle
  await w.locator('.kpp-views [data-tab=mailbox]').click({ force: true }); await sleep(300);
  await w.locator('.kpp-views [data-tab=map]').click({ force: true }); await sleep(300);
  v = await views();
  check('a press on Mailbox or on Map changes nothing: still the Studio, neither is the open one', await w.evaluate(() => (document.querySelector('.kps h1') || {}).textContent) === 'Studio' && v[3].on && !v[0].on && !v[1].on, v.map((x) => x.on));
  await w.locator('.kpp-views [data-tab=stamps]').click();
  check('a press on Stamps opens the album', await until(() => w.evaluate(() => !!document.querySelector('.kpa'))) && (await views())[2].on);
  await page.keyboard.press('ArrowLeft'); await sleep(250);
  let f = await w.evaluate(() => ({ tab: document.activeElement.getAttribute('data-tab'), on: document.querySelector('.kpp-views .on').getAttribute('data-tab') }));
  check('the left arrow from Stamps passes over Map and Mailbox and goes to Studio', f.tab === 'studio' && f.on === 'studio', f);
  await page.keyboard.press('ArrowRight'); await sleep(250);
  f = await w.evaluate(() => ({ tab: document.activeElement.getAttribute('data-tab'), on: document.querySelector('.kpp-views .on').getAttribute('data-tab') }));
  check('the right arrow from Studio goes round, passing over Mailbox and Map, to Stamps', f.tab === 'stamps' && f.on === 'stamps', f);
  await shot('d-page-stamps-1360');

  // a card in the making: a layout and a title; then away to the album and "+ Postcard"
  await w.locator('.kpp-views [data-tab=studio]').click(); await sleep(300);
  await w.locator('[data-k="l-trio-left"]').click();
  await w.locator('.kps-tabs [data-tab=theme]').click();
  await w.locator('[data-pc=title]').click(); await page.keyboard.type('By the sea', { delay: 5 });
  await until(async () => (await kept()).draft && (await kept()).draft.title === 'By the sea');
  await w.locator('.kpp-views [data-tab=stamps]').click(); await until(() => w.evaluate(() => !!document.querySelector('.kpa')));
  await w.locator('.kpp-new').click();
  await until(() => w.evaluate(() => !!document.querySelector('.kps')));
  let d = await draft();
  check('"+ Postcard" on the page opens the Studio at its first tab with the card that was being made, not a new one', await tabOn() === 'collage' && d.layout === 'trio-left' && d.title === 'By the sea', [await tabOn(), d.layout, d.title]);
  // typed in the last moment, then the emblem at once
  await w.locator('.kps-tabs [data-tab=theme]').click();
  await w.locator('[data-pc=title]').click(); await page.keyboard.type(' again', { delay: 5 });
  await w.locator('.kpp-home').click();
  w = await reach('the emblem (with text typed a moment before)', 'homestar');
  await until(() => look());
  check('leaving by the emblem keeps what was typed in the last moment', (await kept()).draft.title === 'By the sea again', (await kept()).draft);
  await pressMorph(page, w, 'PostcardsNew');
  w = await reach('a press on "+ Postcard" (after that)', 'postcards');
  d = await draft();
  check('and "+ Postcard" on the homestar brings the same card back', d.title === 'By the sea again' && d.layout === 'trio-left' && await tabOn() === 'collage', [d.title, d.layout]);

  phase('E the page at narrow widths');
  const headOk = () => w.evaluate(() => {
    const bad = [], W = innerWidth, top = document.querySelector('.kpp-top'), tb = top.getBoundingClientRect(), parts = [document.querySelector('.kpp-home'), ...Array.from(document.querySelectorAll('.kpp-views button')), document.querySelector('.kpp-new')];
    const r = parts.map((p) => p.getBoundingClientRect());
    r.forEach((b, i) => { if (b.left < tb.left - 1 || b.right > tb.right + 1 || b.bottom > tb.bottom + 1 || b.right > W + 1) bad.push('outside the head: ' + parts[i].textContent.trim()); if (parts[i].scrollWidth > parts[i].clientWidth + 2) bad.push('cut off: ' + parts[i].textContent.trim());
      for (let j = i + 1; j < r.length; j++) if (!(b.right <= r[j].left + 0.5 || r[j].right <= b.left + 0.5 || b.bottom <= r[j].top + 0.5 || r[j].bottom <= b.top + 0.5)) bad.push('over each other: ' + parts[i].textContent.trim() + ' and ' + parts[j].textContent.trim()); });
    return { bad: bad, rows: new Set(r.map((b) => Math.round(b.top))).size };
  });
  for (const width of [1360, 700, 420, 320]) {
    await page.setViewportSize({ width, height: 900 }); await sleep(350);
    const h = await headOk();
    check(width + ' wide: the head of the page has everything inside it, nothing over anything or cut off', h.bad.length === 0, h.bad);
    await shot('e-page-' + width);
  }
  check('and at 320 the head is in more than one row', (await headOk()).rows >= 2);
  await page.setViewportSize({ width: 1360, height: 1000 }); await sleep(400);

  phase('F a host\'s page (stand-in)');
  await w.locator('.kpp-home').click();
  w = await reach('the emblem', 'homestar');
  await until(() => look());
  // The homestar object is not reachable from a page, so its method is called on a stand-in with a handle, and the reel it would make is a recording stand-in (no request is made)
  const built = await w.evaluate(() => {
    const P = lively.identity.HomestarController.prototype, Real = lively.identity.PostcardReel, made = [];
    lively.identity.PostcardReel = function (o) { made.push(o.handle); this.attach = function (x, y) { return y + 1; }; };
    const out = {};
    try {
      [['hosted', 'maya'], ['local', 'did:keo:abc']].forEach(([k, handle]) => {
        let card = 0;
        const fake = { _handle: handle, _shown: handle, _viewer: null, _isOwner: false, _isLocalId: P._isLocalId, _buildPostcardsCard: function () { card++; return 5; }, _scheduleRender: function () {}, _newPostcard: function () {}, _mapPanel: null };
        const y = P._buildPostcards.call(fake, 0, 0, 500);
        out[k] = { y: y, card: card, reel: !!fake._reel, handles: made.slice() };
        made.length = 0;
      });
    } finally { lively.identity.PostcardReel = Real; }
    return out;
  });
  check('STAND-IN: for a host\'s page (a handle) the old reel of postcards is built and the new card is not', built.hosted.reel && built.hosted.card === 0 && built.hosted.handles[0] === 'maya', built.hosted);
  check('STAND-IN: for a local identity the card is built and no reel', !built.local.reel && built.local.card === 1 && built.local.y === 5 && built.local.handles.length === 0, built.local);

  check('nothing was asked for outside the package', t.asked.length === 0, t.asked);
  check('no error on the page', t.errors.length === 0, t.errors);

  // Only the moves between the homestar and the postcards page lift the warning (world/keo-bridge.js): any other move keeps it, whichever page it starts from.
  // Each step first clicks in the world it is in (the browser asks "Leave site?" only of a page the person has clicked in).
  phase('G other moves keep the warning');
  const keeps = async (what, to, at) => {
    if (at) await page.mouse.click(at[0], at[1]); else await pressMorph(page, w, 'PostcardsEntryMailbox');      // the press on a grey entry does nothing
    t.dialogs.length = 0;
    await w.evaluate((k) => { const li = lively.identity.localIdentity; if (k === 'postcards') li.postcardsGo('studio'); else li.go(k); }, to);
    await until(() => t.dialogs.length > 0, 8000);
    check(what + ' still raises the browser\'s leave-site question', t.dialogs.indexOf('beforeunload') >= 0, t.dialogs);
    w = await world(page, to); await sleep(1500);
  };
  w = worldOf(page);
  await keeps('a move from the homestar to a blank world', 'blank', null);
  await keeps('a move from a blank world to the postcards page', 'postcards', [700, 500]);
  await keeps('a move from the postcards page to a blank world', 'blank', [20, 500]);
  await keeps('a move home from a blank world', 'homestar', [700, 500]);
});
