// THE POSTCARDS CARD OF THE HOMESTAR, THE WAY IN AND OUT OF THE POSTCARDS PAGE (kernel lively.identity.Homestar `_buildPostcardsCard`, HomestarUI `emblemUrl`, PostcardsPage, PostcardArt `tabs`,
// MenuBarEntry): a person gets to the page where postcards are made from the Postcards card of their homestar, not from the menu bar. By a real mouse and real keys, a virtual authenticator.
//   A  the card: its words and their order, the emblem, the four entries as outlined pills (white inside, a 1 px outline and words in Mailbox blue, Map green, Stamps pink, Studio violet, Map's words a darker green; a faint tint of the colour under the pointer; Mailbox and Map pale, with their tooltip; nothing solid, no ring),
//      "+ Postcard", the Gallery on its Stamps part (nine stamps in a 3 x 3 grid, the ones the person has first and whole, the rest faded, a count, the switch, the link to the album); the identity menu no longer holds "Postcards"
//   B  the card at widths of 1360, 1000, 700, 420 and 320 points: nothing over the edge or over anything else, no word cut off, the row of entries wrapping, the grid keeping three columns, the switch beside the
//      Gallery's name or under it
//   C  presses: Mailbox and Map and a stamp do nothing; Stamps, Studio, "+ Postcard", "See all 12 in Stamps" and "Open the Studio" go to the page at the right place; the emblem and the name lead back;
//      the switch (My postcards, Stamps, the part already shown doing nothing, the part kept through a redraw and not beyond the page)
//   D  on the page: the same four outlined entries, the open one alone marked (10% of its colour inside and a 2 px outline, no ring, no pill changing size), 6% of the colour under the pointer, Mailbox and Map pale and inert, the arrow keys passing them over,
//      "+ Postcard" keeping the card that is being made, the emblem leaving with what was typed a moment before kept
//   E  the page's head at narrow widths (the open pill inside the head and clear of the next pill)
//   F  a STAND-IN: a page served by a host (a handle, not an identity) still builds the old reel of postcards, and a local identity builds no reel
//   H  a STAND-IN: the Gallery in states this page cannot be made to show (the shell's ids not known, an id the album does not have, the drawings not loaded, the other part)
// NOT covered: a headed run, touch, a screen reader, a hover showing the tooltip (the title attribute the browser shows is read, not the bubble), a second press while the move is on (a click count of two does not reproduce it),
// the keyboard on the homestar's morphic buttons (they take no focus), a window under 320 points, postcards listed in "My postcards" (nothing can list one yet: its empty state is the only one there is).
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
    // how much of a morph's own colour reaches the screen: the product of the opacities of its node and every node above it
    const seen = (e) => { let o = 1; for (; e && e.nodeType === 1; e = e.parentNode) o *= parseFloat(getComputedStyle(e).opacity); return Math.round(o * 1000) / 1000; };
    (function walk(m, owner) { (m.submorphs || []).forEach((s) => {
      const n = s.renderContext().shapeNode, img = n.tagName === 'IMG' ? n : n.querySelector('img'), isText = typeof s.textString === 'string';
      items.push({ name: s.getName(), owner: owner, rect: rect(s), text: isText ? s.textString : null, fill: getComputedStyle(n).backgroundColor, border: getComputedStyle(n).borderTopColor, bw: getComputedStyle(n).borderTopWidth, shadow: getComputedStyle(n).boxShadow, opacity: seen(n), colour: isText ? (() => { let e = n; while (e.firstElementChild) e = e.firstElementChild; return getComputedStyle(e).color; })() : null, tip: n.parentNode && s.renderContext().morphNode ? s.renderContext().morphNode.getAttribute('title') : null, image: s instanceof lively.morphic.Image ? !!(img && img.complete && img.naturalWidth > 0) : null,
        clipped: isText && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1) });
      walk(s, s.getName() || owner); }); })(c, 'card');
    return { card: rect(c), win: [innerWidth, innerHeight], items: items };
  });
  // The stamps of the Gallery, read from the morphs and from the drawing each holds: the id from the morph's name, whether it is drawn faded, its tooltip, and the drawing's rectangle against the morph's
  const tiles = () => w.evaluate(() => {
    const c = $world.get('HomestarPostcards'), g = c && c.get('PostcardsGallery');
    if (!g) return [];
    return g.submorphs.filter((m) => /^PostcardsStamp_/.test(m.getName())).map((m) => {
      const n = m.renderContext().shapeNode, s = n.querySelector('.kpc-stamp'), b = n.getBoundingClientRect(), d = s && s.getBoundingClientRect(), cs = s && getComputedStyle(s);
      return { id: m.getName().slice('PostcardsStamp_'.length), rect: [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10), drawn: !!s, missing: !!s && s.classList.contains('missing'),
        tip: s ? s.getAttribute('title') : null, drawing: d ? [d.x, d.y, d.width, d.height].map((v) => Math.round(v * 10) / 10) : null, opacity: cs ? cs.opacity : null, filter: cs ? cs.filter : null,
        shown: !!n.querySelector('.kpc-stamp-art svg') };
    });
  });
  // the colours each entry is meant to have: its outline, its words, and 6% and 10% of the outline's colour over white (worked out by hand: 255 - (255 - channel) x 0.06 or 0.10, rounded), written out here and not read from the code under test
  const COLOURS = { Mailbox: { edge: [29, 78, 216], words: [29, 78, 216], t6: [241, 244, 253], t10: [232, 237, 251] }, Map: { edge: [47, 158, 91], words: [31, 122, 69], t6: [243, 249, 245], t10: [234, 245, 239] }, Stamps: { edge: [204, 0, 87], words: [204, 0, 87], t6: [252, 240, 245], t10: [250, 230, 238] }, Studio: { edge: [103, 58, 183], words: [103, 58, 183], t6: [246, 243, 251], t10: [240, 235, 248] } };
  // a colour as the browser reports it, whether as rgb() or as color(srgb ...), as three numbers out of 255
  const rgbOf = (c) => { const m = String(c).match(/^rgba?\(([^)]*)\)$/); if (m) return m[1].split(',').slice(0, 3).map(Number); const q = String(c).match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/); return q ? [q[1], q[2], q[3]].map((x) => Math.round(parseFloat(x) * 255)) : null; };
  const near = (c, want, tol) => { const a = rgbOf(c); return !!a && a.every((v, i) => Math.abs(v - want[i]) <= (tol === undefined ? 1 : tol)); };
  const WHITE = [255, 255, 255];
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
  // the stamps arrive after the card (the drawings are loaded on demand and the shell is asked which the person has), each by a redraw: wait until they are as they will stay
  const sres = await call(w, 'studio.stamps');
  check('the shell answers studio.stamps with the ids of the stamps the person has, four of them, and nothing else', sres.ok && Object.keys(sres.r).join() === 'stamps' && Array.isArray(sres.r.stamps) && sres.r.stamps.length === 4, sres);
  const heldIds = sres.ok && sres.r && Array.isArray(sres.r.stamps) ? sres.r.stamps : [];
  const album = await w.evaluate(() => lively.identity.postcardArt ? lively.identity.postcardArt.STAMPS.map((s) => s.id) : []);
  const order = heldIds.length ? album.filter((id) => heldIds.indexOf(id) >= 0).concat(album.filter((id) => heldIds.indexOf(id) < 0)).slice(0, 9) : [];
  await until(async () => { const ts = await tiles(); return ts.length === 9 && ts.slice(0, heldIds.length).every((x) => !x.missing) ? ts : null; }, 20000).catch(() => null);
  let c = await still();
  check('the homestar holds the Postcards card', !!c && c.items.length > 10, c && c.items.length);
  const words = c.items.filter((i) => i.text !== null).map((i) => i.text).sort();
  const total = album.length, countWords = heldIds.length + ' of ' + total + ' stamps';
  const want = ['+ Postcard', countWords, 'Gallery', 'Map', 'Mailbox', 'My postcards', 'Postcards', 'See all ' + total + ' in Stamps \u203A', 'Shared by you', 'Stamps', 'Stamps', 'Studio'].sort();
  check('with the words of the card and no others (the Gallery on its stamps: a count, the switch, the link)', JSON.stringify(words) === JSON.stringify(want), words);
  check('the person holds four of the twelve stamps, and the shell said which (ids only), so the count says "4 of 12 stamps"', heldIds.length === 4 && total === 12 && countWords === '4 of 12 stamps', [heldIds, total]);
  const entries = ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => byName(c, 'PostcardsEntry' + n));
  check('the four entries are in one row, in the order Mailbox, Map, Stamps, Studio', entries.every((e) => !!e) && entries.every((e, i) => i === 0 || (e.rect[0] > entries[i - 1].rect[0] + entries[i - 1].rect[2] - 1 && Math.abs(e.rect[1] - entries[0].rect[1]) < 1)), entries.map((e) => e && e.rect));
  const lab = (n) => textOf(c, 'PostcardsEntry' + n);
  check('Mailbox and Map carry the title "(coming soon)" that the browser shows when they are pointed at, Stamps and Studio carry none', byName(c, 'PostcardsEntryMailbox').tip === 'Mailbox (coming soon)' && byName(c, 'PostcardsEntryMap').tip === 'Map (coming soon)' && !byName(c, 'PostcardsEntryStamps').tip && !byName(c, 'PostcardsEntryStudio').tip, entries.map((e) => e.tip));
  const pillOf = (n) => byName(c, 'PostcardsEntry' + n);
  check('each entry is an outlined pill and nothing is solid: white inside, and the outline is 1 point thick and in its own colour (Mailbox blue, Map green, Stamps pink, Studio violet)', ['Mailbox', 'Map', 'Stamps', 'Studio'].every((n) => near(pillOf(n).fill, WHITE, 0) && near(pillOf(n).border, COLOURS[n].edge, 0) && pillOf(n).bw === '1px'), ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => [pillOf(n).fill, pillOf(n).border, pillOf(n).bw]));
  check('the words of each are in the entry\'s own colour, Map\'s in a darker green than its outline (the outline\'s green is too light for words on white)', ['Mailbox', 'Map', 'Stamps', 'Studio'].every((n) => near(lab(n).colour, COLOURS[n].words, 0)) && !near(lab('Map').colour, COLOURS.Map.edge, 20), ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => lab(n).colour));
  check('Mailbox and Map are drawn pale (about 45 in 100 as strong as the colour), Stamps and Studio in full', ['Mailbox', 'Map'].every((n) => Math.abs(pillOf(n).opacity - 0.45) < 0.01) && ['Stamps', 'Studio'].every((n) => pillOf(n).opacity === 1), ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => pillOf(n).opacity));
  check('no entry on the card has a ring: the card only leads to the page, it marks none as open', ['Mailbox', 'Map', 'Stamps', 'Studio'].every((n) => pillOf(n).shadow === 'none'), ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => pillOf(n).shadow));
  check('no entry on the card is marked as the open one: the card only leads to the page, so none has a tint of 10% or a thicker outline', ['Mailbox', 'Map', 'Stamps', 'Studio'].every((n) => pillOf(n).bw === '1px' && !near(pillOf(n).fill, COLOURS[n].t10, 1)), ['Mailbox', 'Map', 'Stamps', 'Studio'].map((n) => [pillOf(n).bw, pillOf(n).fill]));
  // under the pointer, by a real mouse move: a built entry goes to its darker shade, one that is not built gives no sign of being pressable
  const hov = async (n) => { const q = await pointOf(w, 'PostcardsEntry' + n); await page.mouse.move(q.x, q.y); await sleep(500); return byName(await look(), 'PostcardsEntry' + n); };
  const hs = await hov('Stamps'), hm = await hov('Mailbox'), ho = await hov('Studio');
  await page.mouse.move(5, 500); await sleep(400);
  const away = await look();
  check('under the pointer Stamps and Studio take 6% of their colour inside and keep their outline, and Mailbox (not built) does not change; away from it they are white again', near(hs.fill, COLOURS.Stamps.t6) && near(ho.fill, COLOURS.Studio.t6) && near(hs.border, COLOURS.Stamps.edge, 0) && near(ho.border, COLOURS.Studio.edge, 0) && near(hm.fill, WHITE, 0) && hm.opacity === 0.45 && near(byName(away, 'PostcardsEntryStamps').fill, WHITE, 0) && near(byName(away, 'PostcardsEntryStudio').fill, WHITE, 0), [hs.fill, ho.fill, hm.fill, hm.opacity]);
  const emblem = c.items.find((i) => i.image !== null), nameAt = c.items.find((i) => i.text === 'Postcards').rect, newBtn = byName(c, 'PostcardsNew');
  check('the emblem is drawn (its picture is loaded), 1.6 times as wide as it is high, before the name', !!emblem && emblem.image === true && Math.abs(emblem.rect[2] / emblem.rect[3] - 1.6) < 0.05 && emblem.rect[0] + emblem.rect[2] <= nameAt[0] + 1, [emblem, nameAt]);
  check('"+ Postcard" is at the right of the card, level with the name', !!newBtn && newBtn.rect[0] > nameAt[0] + nameAt[2] && newBtn.rect[1] < nameAt[1] + nameAt[3] && newBtn.rect[0] + newBtn.rect[2] <= c.card[0] + c.card[2] - 19, [newBtn && newBtn.rect, nameAt]);
  const tray = byName(c, 'PostcardsGallery');
  let ts = await tiles();
  check('the Gallery opens on the stamps: a tray with nine stamps, and no "Open the Studio" and no sentence about no postcards', !!tray && ts.length === 9 && !byName(c, 'PostcardsOpenStudio') && !c.items.some((i) => /no postcards/.test(i.text || '')), [!!tray, ts.length]);
  check('the nine are the four the person has, in the album\'s order, then the first five of the others in the album\'s order', JSON.stringify(ts.map((x) => x.id)) === JSON.stringify(order), [ts.map((x) => x.id), order]);
  check('each is a drawing of the album\'s own stamp (its picture is there), and the four held are whole and the other five faded (the album\'s own faded look: half as strong, grey)',
    ts.every((x) => x.drawn && x.shown) && ts.slice(0, 4).every((x) => !x.missing && x.opacity === '1') && ts.slice(4).every((x) => x.missing && x.opacity === '0.5' && /grayscale\(1\)/.test(x.filter)), ts.map((x) => [x.id, x.missing, x.opacity, x.filter]));
  check('each stamp\'s tooltip is its name, and those the person does not have say ", not collected"', ts.every((x) => x.tip && (x.missing ? /, not collected$/.test(x.tip) : !/not collected/.test(x.tip))), ts.map((x) => x.tip));
  const colsOf = (l) => Array.from(new Set(l.map((x) => Math.round(x.rect[0])))).sort((a, b) => a - b), rowsOf = (l) => Array.from(new Set(l.map((x) => Math.round(x.rect[1])))).sort((a, b) => a - b);
  const gridOk = (l, tr) => {
    const cx = colsOf(l), ry = rowsOf(l), wd = l[0].rect[2], ht = l[0].rect[3];
    return l.length === 9 && cx.length === 3 && ry.length === 3 && l.every((x) => Math.abs(x.rect[2] - wd) < 1 && Math.abs(x.rect[3] - ht) < 1 && Math.abs(x.rect[3] / x.rect[2] - 1.25) < 0.03)
      && Math.abs((cx[1] - cx[0]) - (cx[2] - cx[1])) <= 1 && Math.abs((ry[1] - ry[0]) - (ry[2] - ry[1])) <= 1 && Math.abs((cx[0] - tr[0]) - ((tr[0] + tr[2]) - (cx[2] + wd))) <= 1.5 && cx[0] >= tr[0] && cx[2] + wd <= tr[0] + tr[2] && ry[0] >= tr[1] && ry[2] + ht <= tr[1] + tr[3]
      && l.every((x, i) => Math.round(x.rect[0]) === cx[i % 3] && Math.round(x.rect[1]) === ry[Math.floor(i / 3)])
      && l.every((x) => x.drawing && Math.abs(x.drawing[2] - x.rect[2]) < 1.5 && Math.abs(x.drawing[3] - x.rect[3]) < 1.5 && Math.abs(x.drawing[0] - x.rect[0]) < 1.5 && Math.abs(x.drawing[1] - x.rect[1]) < 1.5);
  };
  check('they stand in a grid of three columns and three rows, in reading order, evenly spaced and centred in the tray, each 4 wide to 5 high, inside it, each drawing exactly filling its morph', gridOk(ts, tray.rect), [ts.map((x) => x.rect), tray.rect]);
  const galleryLabel = c.items.find((i) => i.text === 'Gallery'), countLabel = c.items.find((i) => i.text === countWords), swBox = byName(c, 'PostcardsSwitch');
  const segS = byName(c, 'PostcardsSwitch_stamps'), segM = byName(c, 'PostcardsSwitch_mine'), segWord = (n) => textOf(c, n);
  check('the head of the Gallery: its name, then the count, and at the right the switch of two segments, Stamps and My postcards', !!galleryLabel && !!countLabel && !!swBox && !!segS && !!segM && countLabel.rect[0] >= galleryLabel.rect[0] + galleryLabel.rect[2] - 1 && swBox.rect[0] >= countLabel.rect[0] + countLabel.rect[2] - 1 && segM.rect[0] >= segS.rect[0] + segS.rect[2] - 1 && inside(swBox.rect, c.card, 0), [galleryLabel && galleryLabel.rect, countLabel && countLabel.rect, swBox && swBox.rect]);
  check('Stamps is the part shown: its segment has the soft fill and words in the accent, the other segment is plain with grey words and the accent is the one of "Stamps" on the card\'s own words',
    segS.fill !== segM.fill && segWord('PostcardsSwitch_stamps').colour !== segWord('PostcardsSwitch_mine').colour && segWord('PostcardsSwitch_stamps').colour === textOf(c, 'PostcardsSeeAll').colour, [segS.fill, segM.fill, segWord('PostcardsSwitch_stamps').colour, segWord('PostcardsSwitch_mine').colour, textOf(c, 'PostcardsSeeAll').colour]);
  const seeAll = byName(c, 'PostcardsSeeAll'), lastRow = Math.max(...ts.map((x) => x.rect[1] + x.rect[3]));
  check('"See all 12 in Stamps ›" lies in the tray under the grid, centred on it', !!seeAll && seeAll.owner === 'PostcardsGallery' && seeAll.rect[1] >= lastRow && inside(seeAll.rect, tray.rect, 0) && Math.abs((seeAll.rect[0] + seeAll.rect[2] / 2) - (tray.rect[0] + tray.rect[2] / 2)) <= 1.5, [seeAll && seeAll.rect, lastRow, tray.rect]);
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
    const tw = await tiles(), trw = byName(c, 'PostcardsGallery').rect;
    check(width + ' wide: nine stamps in three columns and three rows inside the tray, evenly spaced, none over another, each drawing filling its morph', gridOk(tw, trw), [tw.map((x) => x.rect), trw]);
    const sw2 = byName(c, 'PostcardsSwitch').rect, gl = c.items.find((i) => i.text === 'Gallery').rect, cl = c.items.find((i) => i.text === countWords).rect, beside = sw2[1] < gl[1] + gl[3] - 1;
    check(width + ' wide: the switch is ' + (beside ? 'at the right of the Gallery\'s name and count' : 'under them, at the left') + ' and inside the card', (beside ? sw2[0] >= cl[0] + cl[2] - 1 : sw2[1] >= gl[1] + gl[3] - 1 && sw2[0] <= gl[0] + 6) && inside(sw2, c.card, 0), [sw2, gl, cl]);
    check(width + ' wide: the link is inside the tray, under the grid', (() => { const s = byName(c, 'PostcardsSeeAll').rect; return inside(s, trw, 0) && s[1] >= Math.max(...tw.map((x) => x.rect[1] + x.rect[3])); })());
    note(width + ' wide: a stamp is ' + tw[0].rect[2] + ' x ' + tw[0].rect[3] + ', columns ' + colsOf(tw).join('/') + ', the switch is ' + (beside ? 'beside' : 'under') + ' the name, the card is ' + c.card[2] + ' wide');
    const gx = colsOf(tw)[1] - colsOf(tw)[0] - tw[0].rect[2], gy = rowsOf(tw)[1] - rowsOf(tw)[0] - tw[0].rect[3];
    if (width === 1360) check('1360 wide: the switch is beside the name, a stamp has its full 104 points, and the gaps are 18 across and 16 down', beside && Math.abs(tw[0].rect[2] - 104) < 1 && Math.abs(gx - 18) <= 1 && Math.abs(gy - 16) <= 1, [beside, tw[0].rect, gx, gy]);
    if (width === 320) check('320 wide: the switch is under the name, a stamp is smaller than 104 and at least 40 points wide, and the nine stand closer together (10 across and 10 down)', !beside && tw[0].rect[2] < 104 && tw[0].rect[2] >= 40 && Math.abs(gx - 10) <= 1 && Math.abs(gy - 10) <= 1, [beside, tw[0].rect, gx, gy]);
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
  await pressMorph(page, w, 'PostcardsStamp_' + order[0]); await sleep(1500);
  check('nor does a press on a stamp: nothing opens', (await kind()) === 'homestar' && worldOf(page) === w && !!(await look()) && await w.evaluate(() => !document.querySelector('.kpp')));
  await pressMorph(page, w, 'PostcardsEntryStamps');
  w = await reach('a press on Stamps', 'postcards');
  await until(() => w.evaluate(() => document.querySelector('.kpa')));
  check('a press on Stamps opens the page at the album', await w.evaluate(() => !!document.querySelector('.kpa') && !document.querySelector('.kps') && document.querySelector('.kpp-views .on').getAttribute('data-tab') === 'stamps'));
  await shot('c-page-stamps');
  await w.locator('.kpp-home').click();
  w = await reach('the emblem and the name', 'homestar');
  check('the emblem and the name lead back to the homestar', (await kind()) === 'homestar' && !!(await until(() => look())));
  await until(async () => (await tiles()).length === 9);
  // the card is taller than a 1000-point window (the link lies under its lower edge), and the homestar scrolls: the person scrolls down, so the test does
  const below = await w.evaluate(() => $world.get('PostcardsSeeAll').renderContext().shapeNode.getBoundingClientRect().bottom > innerHeight);
  note('the link "See all 12 in Stamps" is ' + (below ? 'below' : 'inside') + ' the lower edge of a 1360 x 1000 window before scrolling');
  await w.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await sleep(400);
  await pressMorph(page, w, 'PostcardsSeeAll');
  w = await reach('a press on "See all 12 in Stamps"', 'postcards');
  await until(() => w.evaluate(() => document.querySelector('.kpa')));
  check('"See all 12 in Stamps" opens the page at the album', await w.evaluate(() => !!document.querySelector('.kpa') && !document.querySelector('.kps') && document.querySelector('.kpp-views .on').getAttribute('data-tab') === 'stamps'));
  await w.locator('.kpp-home').click();
  w = await reach('the emblem and the name', 'homestar');
  await until(() => look());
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
  // the switch: My postcards, then Stamps again; a press on the part that is shown does nothing
  await until(async () => (await tiles()).length === 9);
  const stampsFill = (await look()).items.find((i) => i.name === 'PostcardsSwitch_stamps').fill;
  await pressMorph(page, w, 'PostcardsSwitch_mine');
  let m = await until(async () => { const l = await look(); return l && byName(l, 'PostcardsOpenStudio') && l.items.length > 10 ? l : null; });
  check('a press on "My postcards" shows that part: no stamps, no link, no count of stamps, and the empty state with "Open the Studio"', !!m && (await tiles()).length === 0 && !byName(m, 'PostcardsSeeAll') && m.items.some((i) => i.text === '0 cards') && !m.items.some((i) => / stamps$/.test(i.text || '')), m && m.items.map((i) => i.text).filter(Boolean));
  const mWords = m.items.filter((i) => i.text !== null).map((i) => i.text).sort();
  const mWant = ['+ Postcard', '0 cards', 'Gallery', 'Map', 'Mailbox', 'My postcards', 'Only postcards you choose to list show here, and only yours. Make one in the Studio.', 'Open the Studio', 'Postcards', 'Shared by you', 'Stamps', 'Stamps', 'Studio', 'You list no postcards here yet'].sort();
  check('the words of the card with that part shown, and no others', JSON.stringify(mWords) === JSON.stringify(mWant), mWords);
  check('now "My postcards" has the chosen look and "Stamps" the plain one (the two swapped)', byName(m, 'PostcardsSwitch_mine').fill === stampsFill && byName(m, 'PostcardsSwitch_stamps').fill !== stampsFill, [byName(m, 'PostcardsSwitch_mine').fill, byName(m, 'PostcardsSwitch_stamps').fill, stampsFill]);
  check('"Open the Studio" is inside the tray; nothing over the edge, over anything else or cut off', byName(m, 'PostcardsOpenStudio').owner === 'PostcardsGallery' && problems(m).length === 0, problems(m));
  await shot('c-my-postcards');
  const rectsOf = (l) => JSON.stringify(l.items.map((i) => [i.name, i.rect]));
  await pressMorph(page, w, 'PostcardsSwitch_mine'); await sleep(700);
  const m2 = await look();
  check('a press on the part that is shown does nothing: the card is the same', !!m2 && rectsOf(m2) === rectsOf(m) && !!byName(m2, 'PostcardsOpenStudio'));
  await pressMorph(page, w, 'PostcardsSwitch_stamps');
  await until(async () => (await tiles()).length === 9);
  c = await still();
  ts = await tiles();
  check('a press on "Stamps" brings the stamps back, as they were', JSON.stringify(ts.map((x) => x.id)) === JSON.stringify(order) && ts.slice(0, 4).every((x) => !x.missing) && c.items.some((i) => i.text === countWords) && !!byName(c, 'PostcardsSeeAll') && !byName(c, 'PostcardsOpenStudio'), ts.map((x) => x.id));
  // the part chosen is kept when the homestar is drawn again (a resize draws it again)
  await pressMorph(page, w, 'PostcardsSwitch_mine');
  await until(async () => { const l = await look(); return l && byName(l, 'PostcardsOpenStudio'); });
  await w.evaluate(() => { $world.get('HomestarPostcards').testMark = 1; });      // the card's morph is a new one after a redraw, and then has no mark
  await page.setViewportSize({ width: 1100, height: 1000 }); await sleep(900);
  m = await still();
  check('the part chosen stays through a redraw of the homestar (a narrower window; the card was drawn again): still "My postcards"', !!byName(m, 'PostcardsOpenStudio') && (await tiles()).length === 0 && await w.evaluate(() => !$world.get('HomestarPostcards').testMark));
  await page.setViewportSize({ width: 1360, height: 1000 }); await sleep(900);
  await still();
  await pressMorph(page, w, 'PostcardsOpenStudio');
  w = await reach('a press on "Open the Studio"', 'postcards');
  check('"Open the Studio" in the empty "My postcards" opens the Studio', await w.evaluate(() => (document.querySelector('.kps h1') || {}).textContent) === 'Studio');
  check('the menu bar names the page', await until(() => w.evaluate(() => { const e = $world.get(/^MenuBar/).submorphs.find((m) => m.name === 'WorldNameMenuBarEntry'); return e.textString === 'Postcards'; })));
  // Every one of these moves was made by a real press, after which the browser asks "Leave site?" unless the world lifted its exit warning for the call
  check('none of these moves (the four buttons, and the emblem on the way back each time) raised the browser\'s leave-site question', t.dialogs.length === 0, t.dialogs);
  check('the runtime\'s exit warning is on in the world that was reached (a reload by the person still asks)', await w.evaluate(() => lively.Config.askBeforeQuit === true));

  phase('D on the page');
  const views = () => w.evaluate(() => Array.from(document.querySelectorAll('.kpp-views button')).map((b) => ({ id: b.getAttribute('data-tab'), soon: b.classList.contains('soon'), off: b.getAttribute('aria-disabled'), on: b.classList.contains('on'), tip: b.title, colour: getComputedStyle(b).color, bg: getComputedStyle(b).backgroundColor, border: getComputedStyle(b).borderTopColor, opacity: getComputedStyle(b).opacity, shadow: getComputedStyle(b).boxShadow, bw: getComputedStyle(b).borderTopWidth, box: (() => { const r = b.getBoundingClientRect(); return [Math.round(r.left * 100) / 100, Math.round(r.top * 100) / 100, Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100]; })(), text: b.textContent })));
  let v = await views();
  check('the page holds the same four entries in the same order, and "+ Postcard" at the right', v.map((x) => x.text).join() === 'Mailbox,Map,Stamps,Studio' && await w.evaluate(() => { const n = document.querySelector('.kpp-new'), t = document.querySelector('.kpp-views').getBoundingClientRect(), b = n.getBoundingClientRect(), box = document.querySelector('.kpp-top').getBoundingClientRect(); return n.textContent === '+ Postcard' && b.left > t.right && b.right <= box.right && b.right > box.right - 40; }), v.map((x) => x.text));
  check('Mailbox and Map say (coming soon) and are marked as not available; Stamps and Studio are not', v[0].soon && v[1].soon && v[0].off === 'true' && v[1].off === 'true' && v[0].tip === 'Mailbox (coming soon)' && v[1].tip === 'Map (coming soon)' && !v[2].soon && !v[3].soon && v[2].off === null && v[3].off === null, v);
  const NAMES = ['Mailbox', 'Map', 'Stamps', 'Studio'];
  check('on the page each entry that is not open is the pill it is on the card: white inside, a 1 point outline in its own colour, words in the colour the card gives them', v.every((x, i) => x.on || (near(x.bg, WHITE, 0) && near(x.border, COLOURS[NAMES[i]].edge, 0) && x.bw === '1px' && near(x.colour, COLOURS[NAMES[i]].words, 0))), v.map((x) => [x.bg, x.border, x.bw, x.colour]));
  check('the open one, Studio, alone is marked: 10% of its violet inside and a 2 point outline in its violet, its words violet; the other three are not', v[3].on && near(v[3].bg, COLOURS.Studio.t10) && near(v[3].border, COLOURS.Studio.edge, 0) && v[3].bw === '2px' && near(v[3].colour, COLOURS.Studio.words, 0) && v.slice(0, 3).every((x) => !x.on && x.bw === '1px' && near(x.bg, WHITE, 0)), v.map((x) => [x.on, x.bg, x.bw]));
  check('Mailbox and Map are drawn pale (45 in 100), Stamps and Studio in full', Math.abs(v[0].opacity - 0.45) < 0.01 && Math.abs(v[1].opacity - 0.45) < 0.01 && v[2].opacity === '1' && v[3].opacity === '1', v.map((x) => x.opacity));
  check('no pill has a ring or any shadow, the open one included', v.every((x) => x.shadow === 'none'), v.map((x) => x.shadow));
  const boxes0 = v.map((x) => x.box);
  const hoverBg = async (n) => { await w.locator('.kpp-views [data-tab=' + n.toLowerCase() + ']').hover({ force: true }); await sleep(450); return (await views()).map((x) => x.bg); };
  let hb = await hoverBg('Stamps');
  check('under the pointer Stamps takes 6% of its pink and the others keep white (the open Studio its 10%)', near(hb[2], COLOURS.Stamps.t6) && near(hb[0], WHITE, 0) && near(hb[1], WHITE, 0) && near(hb[3], COLOURS.Studio.t10), hb);
  hb = await hoverBg('Studio');
  check('the open Studio under the pointer stays as it is (10% of its violet, a 2 point outline), not lighter and not darker', near(hb[3], COLOURS.Studio.t10) && (await views())[3].bw === '2px', hb);
  hb = await hoverBg('Mailbox');
  check('a pale one (Mailbox) does not change under the pointer: it stays white inside and pale, and a not built entry gives no sign of being pressable', near(hb[0], WHITE, 0) && Math.abs((await views())[0].opacity - 0.45) < 0.01, hb);
  await page.mouse.move(700, 600); await sleep(300);
  check('the page\'s "+ Postcard" shares no key with the Studio\'s own "Start a new card" (a test and a script find that one by its key)', await w.evaluate(() => document.querySelectorAll('[data-k=new]').length === 1 && document.querySelector('[data-k=new]').textContent === 'Start a new card'));
  check('the open one is Studio', v[3].on && !v[2].on && !v[0].on && !v[1].on, v.map((x) => x.on));
  // `force`: the button is marked as not available, so the tool would wait for it for ever; the press is still a real mouse press at its middle
  await w.locator('.kpp-views [data-tab=mailbox]').click({ force: true }); await sleep(300);
  await w.locator('.kpp-views [data-tab=map]').click({ force: true }); await sleep(300);
  v = await views();
  check('a press on Mailbox or on Map changes nothing: still the Studio, neither is the open one', await w.evaluate(() => (document.querySelector('.kps h1') || {}).textContent) === 'Studio' && v[3].on && !v[0].on && !v[1].on, v.map((x) => x.on));
  await w.locator('.kpp-views [data-tab=stamps]').click();
  check('a press on Stamps opens the album', await until(() => w.evaluate(() => !!document.querySelector('.kpa'))) && (await views())[2].on);
  await sleep(450);      // the pills change colour over a moment: read them when they have settled
  v = await views();
  check('the mark moved with it: Stamps is 10% of its pink with a 2 point outline, Studio is white with 1 point again, and nothing has a shadow', near(v[2].bg, COLOURS.Stamps.t10) && v[2].bw === '2px' && near(v[3].bg, WHITE, 0) && v[3].bw === '1px' && v.every((x) => x.shadow === 'none'), v.map((x) => [x.bg, x.bw, x.shadow]));
  const rel = (bs) => bs.map((b) => [b[2], b[3], Math.round((b[0] - bs[0][0]) * 100) / 100, Math.round((b[1] - bs[0][1]) * 100) / 100]);      // each pill's width and height, and where it lies from the first pill: the whole row moves when the page behind it is wider or narrower
  check('no pill changed its size, or its place in the row, when the mark moved (the outline gains 1 point and the padding gives it up)', JSON.stringify(rel(v.map((x) => x.box))) === JSON.stringify(rel(boxes0)), [rel(boxes0), rel(v.map((x) => x.box))]);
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
  // My postcards was the part when the homestar was last left: a new visit opens on the stamps again (the choice is kept by the page and not beyond it)
  check('the homestar opens on the stamps again, though it was left with "My postcards" shown', !!(await until(async () => (await tiles()).length === 9)) && !byName(await look(), 'PostcardsOpenStudio'));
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

  // STAND-IN: `_buildPostcardsCard` is called on a stand-in for the page's object, whose `_add` keeps the card and puts it in the world (it is taken out again). These are the states this page cannot be made to
  // show: the shell's ids not known (the read failed), an id the album does not have, the drawings not loaded yet, and the other part. Nothing here is drawn by a real redraw.
  phase('H the Gallery in states made by a stand-in');
  const sts = await w.evaluate(() => {
    const P = lively.identity.HomestarController.prototype, art = lively.identity.postcardArt, out = {};
    // only inside the card itself: `get` also finds a morph of that name elsewhere in the world (the real card is there too)
    const find = (m, n) => { if (m.getName() === n) return m; for (const k of m.submorphs || []) { const f = find(k, n); if (f) return f; } return null; };
    const build = (key, held, view, withArt) => {
      let card = null;
      const fake = { _heldStamps: held, _postcardsView: view, _isLocalId: P._isLocalId, _scheduleRender: function () {}, _openPostcardsPage: function () {}, _galleryStamps: P._galleryStamps, _galleryMine: P._galleryMine, _add: function (m) { card = m; $world.addMorph(m); } };
      try {
        if (!withArt) lively.identity.postcardArt = undefined;
        P._buildPostcardsCard.call(fake, 0, 0, 700);
        const g = find(card, 'PostcardsGallery'), tiles = g.submorphs.filter((m) => /^PostcardsStamp_/.test(m.getName())), drawn = tiles.map((m) => m.renderContext().shapeNode.querySelector('.kpc-stamp'));
        out[key] = { tiles: tiles.length, ids: tiles.map((m) => m.getName().slice(15)), faded: drawn.filter((s) => s && s.classList.contains('missing')).length, tips: drawn.map((s) => s && s.getAttribute('title')),
          link: !!find(card, 'PostcardsSeeAll'), open: !!find(card, 'PostcardsOpenStudio'), words: (function all(m) { return (m.submorphs || []).reduce((l, k) => l.concat(typeof k.textString === 'string' ? [k.textString] : [], all(k)), []); })(card), trayH: g.getExtent().y, cardH: card.getExtent().y };
      } catch (e) { out[key] = { error: String(e && e.stack || e).slice(0, 300) }; }
      finally { lively.identity.postcardArt = art; if (card) card.remove(); }
    };
    build('unknown', null, 'stamps', true);
    build('foreign', ['st-kyoto-lantern', 'no-such-stamp', 7], 'stamps', true);
    build('noart', ['st-kyoto-lantern'], 'stamps', false);
    build('mine', ['st-kyoto-lantern'], 'mine', true);
    build('all', art.STAMPS.map((s) => s.id), 'stamps', true);
    return out;
  });
  check('STAND-IN: the shell\'s ids not known: nine stamps, every one faded, the count says "12 stamps", no tooltip says "not collected", and nothing throws', !sts.unknown.error && sts.unknown.tiles === 9 && sts.unknown.faded === 9 && sts.unknown.words.indexOf('12 stamps') >= 0 && sts.unknown.tips.every((x) => x && !/not collected/.test(x)) && sts.unknown.link, sts.unknown);
  check('STAND-IN: one id the album has and ones it does not (a name and a number): only the known one counts, "1 of 12 stamps", and it comes first and whole', !sts.foreign.error && sts.foreign.tiles === 9 && sts.foreign.faded === 8 && sts.foreign.ids[0] === 'st-kyoto-lantern' && sts.foreign.words.indexOf('1 of 12 stamps') >= 0, sts.foreign);
  check('STAND-IN: the drawings not loaded: no stamps, no link, no count, and the tray has the height it has with them (the card does not jump when they come)', !sts.noart.error && sts.noart.tiles === 0 && !sts.noart.link && !sts.noart.words.some((x) => / stamps$/.test(x)) && Math.abs(sts.noart.trayH - sts.unknown.trayH) <= 1 && Math.abs(sts.noart.cardH - sts.unknown.cardH) <= 1, [sts.noart, sts.unknown.trayH, sts.unknown.cardH]);
  check('STAND-IN: the other part: no stamps and no link, "0 cards", the empty state and "Open the Studio"', !sts.mine.error && sts.mine.tiles === 0 && !sts.mine.link && sts.mine.open && sts.mine.words.indexOf('0 cards') >= 0 && sts.mine.words.indexOf('You list no postcards here yet') >= 0, sts.mine);
  check('STAND-IN: all twelve held: nine whole stamps, none faded, "12 of 12 stamps"', !sts.all.error && sts.all.tiles === 9 && sts.all.faded === 0 && sts.all.words.indexOf('12 of 12 stamps') >= 0, sts.all);

  // The kernel's own call and the loader. `studioStamps` is called with the page's `keo.call` wrapped (only recording the names), and `_loadStamps` on a stand-in whose answer the test gives and which comes after the drawings are
  // there (the order the real page cannot be made to show every time): the card is drawn again when the ids come, whatever they are, and ids that are not text are dropped.
  const via = await w.evaluate(() => new Promise((done) => { const k = window.keo, orig = k.call, seen = []; k.call = function (op) { seen.push(op); return orig.apply(this, arguments); };
    lively.identity.localIdentity.studioStamps((err, r) => { k.call = orig; done({ err: err ? String(err) : null, ops: seen, keys: r ? Object.keys(r) : null, n: r && r.stamps && r.stamps.length }); }); }));
  check('the kernel asks the shell for studio.stamps (and not for the whole Studio) and gets the ids only', !via.err && via.ops.filter((o) => /^studio/.test(o)).join() === 'studio.stamps' && via.keys.join() === 'stamps' && via.n === 4, via);
  const loads = await w.evaluate(() => new Promise((done) => {
    const P = lively.identity.HomestarController.prototype, li = lively.identity.localIdentity, real = li.studioStamps, out = [];
    const cases = [{ k: 'good', give: [null, { stamps: ['st-a', 7, 'st-b', null] }] }, { k: 'error', give: [new Error('no'), null] }, { k: 'nolist', give: [null, { stamps: 'st-a' }] }, { k: 'nothing', give: [null, null] }];
    let i = 0;
    const next = () => {
      const c = cases[i++]; if (!c) { li.studioStamps = real; return done(out); }
      const fake = { _heldStamps: 'untouched', renders: 0, _isLocalId: () => true, _scheduleRender: function () { this.renders++; } };
      li.studioStamps = function (cb) { setTimeout(() => cb(c.give[0], c.give[1]), 50); };
      P._loadStamps.call(fake);
      const early = fake.renders;
      setTimeout(() => { out.push({ k: c.k, held: fake._heldStamps, early: early, renders: fake.renders }); next(); }, 500);
    };
    next();
  }));
  const L = (k) => loads.find((x) => x.k === k);
  check('STAND-IN: the ids come after the drawings: the card is drawn again when they come (two redraws in all), and only ids that are text are kept', L('good').renders === 2 && JSON.stringify(L('good').held) === JSON.stringify(['st-a', 'st-b']), loads);
  check('STAND-IN: an error, an answer with no list and no answer at all each leave "not known" (null) and the card is drawn again', ['error', 'nolist', 'nothing'].every((k) => L(k).held === null && L(k).renders === 2), loads);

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
