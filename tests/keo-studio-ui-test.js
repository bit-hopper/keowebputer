// THE STUDIO AND THE STAMP ALBUM AS A PERSON USES THEM (kernel lively.identity.PostcardsPage, PostcardStudio, PostcardArt) over the shell's sealed store: a real mouse, real keys, the
// browser's own file chooser, pictures made here. What is looked at:
//   A  getting there from the Postcards card of the homestar (tests/keo-homestar-postcards-ui-test.js looks at that card itself); the page under the menu bar and behind the other morphs; a card nobody has made anything of;
//   B  layouts, spacing, frames; a photo chosen, made smaller, free of what the camera wrote, put in the chosen frame; dragging one from the sheet into another frame; swap and cycle;
//   C  a scrapbook: prints dragged, turned, sized, layered, their look and caption, taken off; its limits;
//   D  stickers: pressed, dragged onto the card and about on it, with the keys, doubled, taken off; a sticker of the person's own, from a picture with a see-through edge;
//   E  the title, paper, border, stamp, postmark, the address and the note, on the card as they are typed; a town and its square on the map; what is missing; nothing can be sent yet;
//   F  the card kept without a Save button: after a reload, and when the page is left in the same moment; a card that cannot be kept says so and is kept as soon as it can be;
//   G  a new card, only after it was asked for twice; the album: its filters, order and series, a stamp used on a card;
//   H  widths of 1360, 900 and 700 points: nothing runs out of its box or over the edge; the words that can be read.
// Not a check of how it looks: the screenshots go to KEO_SHOTS=<folder> for that.
// NOT covered: a headed run, touch, a screen reader, a real phone's photo, another browser.
// Usage: [KEO_HEADLESS=1] [KEO_PART=1|2|3] node keo-studio-ui-test.js <repo root> <package folder> <work dir>     parts: 1 = A B C, 2 = A D F, 3 = A E G H; all when none is named
const fs = require('fs'), path = require('path');
const args = require('./args.js')(), { check, note, until, sleep, png, world, call, go, start, phase, pressMorph } = require('./studio-rig.js');
const sorted = (v) => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x);
const part = (n) => !process.env.KEO_PART || Number(process.env.KEO_PART) === n;
const near = (a, b, by) => Math.abs(a - b) <= by;

start(args, {}, async (page, t) => {
  let w, off;
  const $ = (sel) => w.locator(sel).first();
  const shot = async (name) => { if (process.env.KEO_SHOTS) { await sleep(600); await page.screenshot({ path: path.join(process.env.KEO_SHOTS, name + '.png') }); } };
  // what the page holds, as the shell would be given it
  const card = () => w.evaluate(() => JSON.parse(JSON.stringify(lively.identity.PostcardsPage.current.page.draft)));
  const kept = async () => { const r = await call(w, 'studio.open'); return r.ok ? r.r : r; };
  const settled = () => until(async () => await w.evaluate(() => { const p = lively.identity.PostcardsPage.current.page; return !p.dirty && !p.keeping; }));
  const box = async (sel) => { const b = await $(sel).boundingBox(); return b && { x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2 }; };
  const tab = (id) => $('.kps-tabs [data-tab=' + id + ']').click();
  const face = () => box('.kps-desk .kpc-side.front .kpc-face');
  const drag = async (from, to) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 }); await page.mouse.move(to.x, to.y, { steps: 6 }); };
  const choose = async (button, name, buffer, type) => { const wait = page.waitForEvent('filechooser'); await $(button).click(); await (await wait).setFiles({ name, mimeType: type || 'image/png', buffer }); };
  const say = (sel) => w.evaluate((s) => { const n = document.querySelector(s); return n ? n.textContent : null; }, sel);

  phase('A getting there');
  w = await world(page, 'gate');
  const me = await page.evaluate(() => window.keoIdentity.create({ label: 'Maya' }));
  w = await go(page, w, { kind: 'enter' }, 'homestar');
  const entries = await until(() => w.evaluate(() => { const l = $world.get('IdentityMenuBarEntry').morphMenuItems().map((i) => i[0]); return l.indexOf('Sign out') >= 0 ? l : null; }));
  check('the identity menu holds no "Postcards": the way in is the homestar\'s Postcards card', !!entries && entries.indexOf('Postcards') < 0, entries);
  await pressMorph(page, w, 'PostcardsEntryStudio');
  w = await world(page, 'postcards');
  const first = await w.evaluate(() => {
    const P = lively.identity.PostcardsPage.current, n = document.querySelector('.kpp').getBoundingClientRect(), top = document.querySelector('.kpp-top').getBoundingClientRect(), bar = $world.get(/^MenuBar/).globalBounds();
    return { fills: [n.x, n.y, n.width, n.height], win: [innerWidth, innerHeight], below: top.y - bar.bottom(), last: $world.submorphs.indexOf(P), head: document.querySelector('.kps h1').textContent, count: document.querySelector('.kpp-count').textContent, text: document.querySelector('.kpp').innerText, views: Array.from(document.querySelectorAll('.kpp-views button')).map((b) => [b.textContent, b.classList.contains('soon'), b.getAttribute('aria-disabled')]) };
  });
  check('it opens the Studio, over the whole window, below the menu bar and behind every other morph', first.head === 'Studio' && first.fills[0] === 0 && first.fills[1] === 0 && first.fills[2] === first.win[0] && first.fills[3] === first.win[1] && first.below > 8 && first.last === 0, first);
  check('a card nobody has made anything of: one photo, no stickers', first.count === '1 photo · 0 stickers', first.count);
  check('Mailbox and Map are there, grey, and not available; Stamps and Studio are the two that are', JSON.stringify(first.views) === JSON.stringify([['Mailbox', true, 'true'], ['Map', true, 'true'], ['Stamps', false, null], ['Studio', false, null]]), first.views);
  check('the side that is turned away cannot be reached', await w.evaluate(() => document.querySelector('.kps-desk .kpc-side.back').inert && !document.querySelector('.kps-desk .kpc-side.front').inert));
  check('the menu bar names the page', await until(() => w.evaluate(() => { const e = $world.get(/^MenuBar/).submorphs.find((m) => m.name === 'WorldNameMenuBarEntry'); return e.textString === 'Postcards' && e.currentWorldDisplayName() === 'Postcards'; })));
  check('nothing was kept just because it was opened', (await kept()).draft === null);
  await shot('a-studio');

  // a jpeg as a camera writes it: the browser draws it, then a block with a place and a maker in it is put behind its first two bytes
  const jpeg = (a, b, wide, high) => w.evaluate(([c1, c2, W, H]) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = c1; g.fillRect(0, 0, W / 2, H); g.fillStyle = c2; g.fillRect(W / 2, 0, W / 2, H); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, [a, b, wide, high]).then((s) => {
    const j = Buffer.from(s, 'base64');
    // Exif: one IFD with Make = "KeoCam Lisbon 38.72N" and Orientation = 6 (stored on its side: shown, it is turned a quarter to the right)
    const text = Buffer.from('KeoCam Lisbon 38.72N\0'), tiff = Buffer.alloc(8 + 2 + 24 + 4 + text.length);
    tiff.write('MM', 0); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4); tiff.writeUInt16BE(2, 8);
    tiff.writeUInt16BE(0x010f, 10); tiff.writeUInt16BE(2, 12); tiff.writeUInt32BE(text.length, 14); tiff.writeUInt32BE(38, 18);
    tiff.writeUInt16BE(0x0112, 22); tiff.writeUInt16BE(3, 24); tiff.writeUInt32BE(1, 26); tiff.writeUInt16BE(6, 30); text.copy(tiff, 38);
    const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]), head = Buffer.from([0xff, 0xe1, 0, 0]); head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([j.subarray(0, 2), head, body, j.subarray(2)]);
  });
  // the colour of a point of the card, in percent of it, from what is really on the screen
  const colour = async (x, y) => { const f = await face(), s = await page.screenshot({ clip: { x: Math.round(f.x + f.w * x / 100), y: Math.round(f.y + f.h * y / 100), width: 1, height: 1 } });
    return w.evaluate(async (d) => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))])); const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return Array.from(g.getImageData(0, 0, 1, 1).data).slice(0, 3); }, s.toString('base64')); };
  const is = (c, want) => c.every((v, i) => near(v, want[i], 14));
  const RED = [200, 30, 40], BLUE = [30, 60, 200], GREEN = [20, 140, 70], GOLD = [230, 180, 20], css = (c) => 'rgb(' + c.join() + ')';

  if (part(1)) {
    phase('B layouts and photos');
    await $('[data-k="l-trio-left"]').click();
    let d = await card();
    check('a layout with three frames has three photos in it, and a gap between them', d.layout === 'trio-left' && d.photos.length === 3 && d.gutter === 'classic' && await w.locator('.kps-desk [data-frame]').count() === 3, d);
    await $('.kps-desk [data-frame="1"]').click();
    check('a pressed frame is the one the next photo goes into', await say('.kps-panel > div:nth-child(3) h2') === 'Photo in frame 2' && await w.evaluate(() => document.querySelector('.kps-desk [data-frame="1"]').classList.contains('on')));
    const big = await jpeg(css(RED), css(BLUE), 3000, 2000);
    check('(the photo that is chosen really holds what a camera writes)', big.includes('KeoCam Lisbon'));
    await choose('[data-k=upload]', 'IMG_0412.jpg', big, 'image/jpeg');
    d = await until(async () => { const c = await card(); return c.photos[1].own ? c : null; });
    check('the photo chosen goes into that frame', !!d && d.photos[0].art && d.photos[2].art, d && d.photos);
    const p = await w.evaluate((id) => { const x = lively.identity.PostcardsPage.current.page.pictures[id]; return { w: x.w, h: x.h }; }, d.photos[1].own);
    check('it was made smaller, and stands upright as the camera meant', p.w === 1200 && p.h === 1800, p);
    let k = await until(async () => { const s = await kept(); return s.draft && s.draft.photos[1].own ? s : null; });
    const bytes = k && await w.evaluate(() => window.keo.call('studio.open', {}, 9000).then((s) => String.fromCharCode.apply(null, s.pictures[0].bytes.slice(0, 60000))));
    check('what the camera wrote is not in what is kept', !!bytes && !/KeoCam|Exif|Lisbon/.test(bytes) && /^RIFF/.test(bytes) && k.pictures[0].bytes !== undefined, bytes && bytes.length);
    const f2 = await box('.kps-desk [data-frame="1"]'), f = await face();
    const at = (x, y) => colour((f2.x + f2.w * x - f.x) / f.w * 100, (f2.y + f2.h * y - f.y) / f.h * 100);
    await sleep(300);
    check('it is drawn upright: its left half is above its right half', is(await at(0.5, 0.15), RED) && is(await at(0.5, 0.85), BLUE), [await at(0.5, 0.15), await at(0.5, 0.85)]);
    await choose('[data-k=upload]', 'notes.txt', Buffer.from('hello'), 'text/plain');
    check('a file that is no picture is refused in words, and the card stays', await until(async () => /can’t be read as a picture/.test(await say('.kps-panel .kpp-warn') || '')) && JSON.stringify((await card()).photos) === JSON.stringify(d.photos));
    await $('.kps-desk [data-frame="0"]').click();
    await choose('[data-k=upload]', 'green.png', png(300, 200, (X) => X < 225 ? [...GREEN, 255] : [0, 0, 0, 0]));
    await until(async () => (await card()).photos[0].own);
    const thru = await w.evaluate(async (id) => { const P = lively.identity.PostcardsPage.current.page, i = await createImageBitmap(await (await fetch(P.pictures[id].url)).blob()), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [30, 280].map((x) => Array.from(g.getImageData(x, 100, 1, 1).data)); }, (await card()).photos[0].own);
    check('what was see-through on a photo is white paper now', is(thru[0].slice(0, 3), GREEN) && thru[0][3] === 255 && thru[1].every((v) => v > 250), thru);
    await shot('b-trio');

    // a drag from the sheet into the third frame
    let from = await box('[data-photo="' + d.photos[1].own + '"]'), to = await box('.kps-desk [data-frame="2"]');
    await drag({ x: from.cx, y: from.cy }, { x: to.cx, y: to.cy });
    check('while a photo is dragged it follows the pointer and the frame below it is marked', await w.evaluate(() => !!document.querySelector('.kps-ghost.photo img') && document.querySelector('.kps-desk .drop').getAttribute('data-frame') === '2'));
    await page.mouse.up();
    d = await card();
    check('dropped there, it is in that frame', d.photos[2].own === d.photos[1].own && !(await w.evaluate(() => document.querySelector('.kps-ghost, .drop'))), d.photos);
    const before = d.photos.map((x) => x.own);
    from = await box('[data-photo="' + d.photos[0].own + '"]');
    await drag({ x: from.cx, y: from.cy }, { x: 20, y: 300 }); await page.mouse.up();
    check('dropped beside the card, nothing happens', JSON.stringify((await card()).photos) === JSON.stringify(d.photos));
    await $('.kps-desk [data-frame="0"]').click();
    await $('[data-k=swap]').click();
    d = await card();
    check('Swap changes the chosen frame with the next one', before[0] !== before[1] && JSON.stringify(d.photos.map((x) => x.own)) === JSON.stringify([before[1], before[0], before[2]]), [before, d.photos.map((x) => x.own)]);
    const s1 = d.photos.map((x) => x.own);
    await $('[data-k=cycle]').click();
    check('Cycle moves every photo one frame on', JSON.stringify((await card()).photos.map((x) => x.own)) === JSON.stringify([s1[1], s1[2], s1[0]]));
    await $('[data-k="g-wide"]').click();
    const gap = async () => { const a = await box('.kps-desk [data-frame="0"]'), b = await box('.kps-desk [data-frame="1"]'); return b.x - a.x - a.w; };
    await sleep(300); const g1 = await gap(); await $('[data-k="g-none"]').click(); await sleep(300); const g0 = await gap();
    check('the spacing is what was chosen', near(g1, 14, 1) && near(g0, 0, 1), [g1, g0]);
    const first = (await card()).photos[0].own; await $('[data-k="l-single"]').click(); await $('[data-k="l-trio-left"]').click(); d = await card();
    check('frames nobody has chosen for get the person\'s own photos that are not on the card yet, then a pattern', d.photos[0].own === first && !!d.photos[1].own && d.photos[1].own !== first && !!d.photos[2].art, d.photos);
    // taking a photo away that is on the card
    await settled();
    const gone = (await card()).photos[0].own;
    await w.evaluate((id) => document.querySelector('[data-photo="' + id + '"]').parentNode.querySelector('.kps-away').scrollIntoView({ block: 'center' }), gone);
    await w.locator('.kps-cell', { has: w.locator('[data-photo="' + gone + '"]') }).locator('.kps-away').click();
    await until(async () => await w.locator('[data-photo="' + gone + '"]').count() === 0);
    check('a photo taken away leaves the sheet and stays on the card', (await card()).photos[0].own === gone && await w.evaluate(() => { const i = document.querySelector('.kps-desk [data-frame="0"] img'); return !!i && i.naturalWidth > 0; }));
    // two more photos, added without the chooser, and the small cross of one pressed twice before the first press was answered
    const extra = await w.evaluate(async () => { const P = lively.identity.PostcardsPage.current.page, out = []; for (let i = 0; i < 2; i++) { const c = document.createElement('canvas'); c.width = c.height = 40; c.getContext('2d').fillRect(0, 0, 20 + i, 40); const b = await new Promise((d) => c.toBlob(d, 'image/webp', 0.9)); out.push(await new Promise((d) => P.add('photo', b, (e, id) => d(id)))); } P.part.drawPanel(); return out; });
    const tray = () => w.evaluate(() => lively.identity.PostcardsPage.current.page.tray('photo')), had = await tray();
    await w.evaluate((id) => { const b = document.querySelector('[data-photo="' + id + '"]').parentNode.querySelector('.kps-away'); b.click(); b.click(); }, extra[0]);
    await until(async () => !(await tray()).includes(extra[0])); await sleep(200);
    check('pressed twice, the small cross takes away that photo and no other', had.length >= 3 && JSON.stringify(await tray()) === JSON.stringify(had.filter((x) => x !== extra[0])) && await w.locator('.kps-cell [data-photo]').count() === had.length - 1, [had, await tray()]);
    // one put on the card and taken away in the same moment: the card is kept first, so the shell knows that the photo is on it
    await $('.kps-desk [data-frame="2"]').click();
    await w.evaluate((id) => { document.querySelector('[data-photo="' + id + '"]').click(); document.querySelector('[data-photo="' + id + '"]').parentNode.querySelector('.kps-away').click(); }, extra[1]);
    await until(async () => !(await tray()).includes(extra[1])); k = await kept();
    check('put on and taken away at once, it is still there for the card', k.draft.photos[2].own === extra[1] && k.pictures.some((x) => x.id === extra[1] && !x.tray) && await w.evaluate(() => { const i = document.querySelector('.kps-desk [data-frame="2"] img'); return !!i && i.naturalWidth > 0; }), k.draft.photos);
    await $('[data-k="l-single"]').click();
    check('one photo needs no spacing', (await card()).photos.length === 1 && await w.locator('[data-k="g-none"]').count() === 0);

    phase('C a scrapbook');
    await $('[data-k="l-scrapbook"]').click();
    d = await card();
    check('a scrapbook starts with two prints, laid apart', d.photos.length === 2 && d.photos[0].x !== d.photos[1].x && d.photos[0].print === 'polaroid', d.photos);
    const a0 = await box('.kps-desk [data-print="0"]'), fc = await face(), x0 = d.photos[0].x, y0 = d.photos[0].y;
    await drag({ x: a0.cx, y: a0.cy }, { x: a0.cx + fc.w * 0.2, y: a0.cy + fc.h * 0.1 });
    check('a print that is dragged is lifted, and keeps its place in the list', await w.evaluate(() => document.querySelector('.kps-desk [data-print="0"]').classList.contains('lifted')));
    await page.mouse.up();
    d = await card();
    check('it lies where it was let go: 20% to the right and 10% down', near(d.photos[0].x - x0, 20, 0.6) && near(d.photos[0].y - y0, 10, 0.6), [x0, y0, d.photos[0]]);
    check('and the keys are its own now', await w.evaluate(() => document.activeElement.getAttribute('data-print') === '0'));
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowUp');
    let n = (await card()).photos[0];
    check('the arrow keys move it: a little, and more with Shift', near(n.x - d.photos[0].x, 1.5, 0.01) && near(d.photos[0].y - n.y, 5, 0.01), [d.photos[0], n]);
    check('which is said for those who cannot see it', await say('.kps-left .kpp-hidden') === 'Moved up');
    for (const [b, test] of [['rotate_left', (o, x) => x.rotation === o.rotation - 6], ['add', (o, x) => near(x.scale, o.scale + 0.12, 0.001)], ['remove', (o, x) => near(x.scale, o.scale - 0.12, 0.001)], ['rotate_right', (o, x) => x.rotation === o.rotation + 6]]) { const o = (await card()).photos[0]; await $('.kps-tool[data-do=' + b + ']').click(); const x = (await card()).photos[0]; check('the button ' + b + ' does what it says', test(o, x), [o, x]); }
    const ids = (await card()).photos.map((x) => x.own || x.art);
    await $('.kps-tool[data-do=arrow_upward]').click();
    check('brought to the front it is drawn last, and is still the one that is chosen', JSON.stringify((await card()).photos.map((x) => x.own || x.art)) === JSON.stringify([ids[1], ids[0]]) && await w.evaluate(() => document.querySelector('.kps-desk [data-print="1"]').classList.contains('on')));
    await $('.kps-bar [data-do=polaroid]').click();
    await $('[data-pc=caption]').click();
    await page.keyboard.type('Low tide, 7 am', { delay: 15 });
    check('a caption is written on the print while it is typed', await say('.kps-desk [data-print="1"] .kpc-caption') === 'Low tide, 7 am' && (await card()).photos[1].caption === 'Low tide, 7 am');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Backspace');
    d = await card();
    check('and in the field the arrow keys and Backspace are the field\'s', d.photos.length === 2 && d.photos[1].caption === 'Low tide, 7 m', d.photos);
    await $('.kps-bar [data-do=taped]').click();
    check('another look: taped, and no caption field', (await card()).photos[1].print === 'taped' && await w.locator('[data-pc=caption]').count() === 0);
    for (let i = 0; i < 4; i++) await $('[data-photo=pattern-stone]').click();
    check('six prints at most', (await card()).photos.length === 6);
    await $('[data-photo=pattern-stone]').click();
    check('a seventh is refused in words', /holds 6 photos/.test(await say('.kps-panel .kpp-warn') || '') && (await card()).photos.length === 6);
    await shot('c-scrapbook');
    await $('.kps-desk [data-print="5"]').click({ position: { x: 30, y: 30 } });
    await page.keyboard.press('Delete');
    check('Delete takes the chosen one off', (await card()).photos.length === 5);
    await page.keyboard.press('Escape');
    for (let i = 0; i < 5; i++) { await w.evaluate(() => { lively.identity.PostcardsPage.current.page.part.select({ kind: 'photo', i: 0 }); }); const bin = $('.kps-tool[data-do=delete]'); if (await bin.count()) await bin.click(); }
    await page.keyboard.press('Delete');
    check('the last photo cannot be taken off, by the button or the key', (await card()).photos.length === 1 && await w.locator('.kps-tool[data-do=delete]').count() === 0, (await card()).photos.length);
    await settled();
    k = await kept();
    check('the store holds the card as it is on the screen', JSON.stringify(k.draft.photos.length) === '1' && k.draft.layout === 'scrapbook', k.draft);
    check('the photo that was taken away, and is on the card no more, is gone for good', !!gone && !(await card()).photos.some((x) => x.own === gone) && !k.pictures.some((x) => x.id === gone), k.pictures.map((x) => [x.id, x.tray]));
  }

  if (part(2)) {
    phase('D stickers');
    await tab('stickers');
    check('sixteen stickers, and a chip for each kind', await w.locator('[data-art]').count() === 16 && await w.locator('[data-k^="c-"]').count() === 5);
    await $('[data-k="c-Botanical"]').click();
    const few = await w.locator('[data-art]').count();
    check('a chip leaves only its kind', few > 0 && few < 16, few);
    await $('[data-k="c-All"]').click();
    await $('[data-art="wax-seal"]').click();
    let d = await card();
    check('a pressed sticker is on the card, chosen', d.stickers.length === 1 && d.stickers[0].art === 'wax-seal' && await w.evaluate(() => document.querySelector('.kps-desk [data-sticker="0"]').classList.contains('on')), d.stickers);
    let f = await face(), from = await box('[data-art="compass-rose"]');
    await drag({ x: from.cx, y: from.cy }, { x: f.x + f.w * 0.7, y: f.y + f.h * 0.3 });
    check('a sticker that is dragged from the sheet follows the pointer', await w.evaluate(() => !!document.querySelector('.kps-ghost.sticker svg') && document.querySelector('.kps-desk').classList.contains('drop')));
    await page.mouse.up();
    d = await card();
    check('and nothing stays under the pointer', await w.locator('.kps-ghost, .drop').count() === 0);
    check('and lies where it was dropped', d.stickers.length === 2 && near(d.stickers[1].x, 70, 0.6) && near(d.stickers[1].y, 30, 0.6), d.stickers);
    await sleep(350);
    let s = await box('.kps-desk [data-sticker="1"]');
    check('on the screen too', near(s.cx, f.x + f.w * 0.7, 3) && near(s.cy, f.y + f.h * 0.3, 3), [s, f]);
    from = await box('[data-art="compass-rose"]'); await drag({ x: from.cx, y: from.cy }, { x: f.cx, y: f.cy }); await page.mouse.move(from.cx, from.cy, { steps: 6 }); await page.mouse.up(); await sleep(80);
    check('taken back to the sheet and let go of there, nothing is put on', (await card()).stickers.length === 2 && await w.locator('.kps-ghost').count() === 0);
    await page.mouse.move(s.cx, s.cy); await page.mouse.down(); await page.mouse.move(3, s.cy, { steps: 8 }); await page.mouse.up();
    check('a sticker cannot be dragged off the card', (await card()).stickers[1].x === 6);
    s = await box('.kps-desk [data-sticker="1"]');
    await page.mouse.move(s.cx, s.cy); await page.mouse.down(); await page.mouse.move(s.cx, s.cy + 40, { steps: 4 }); await page.mouse.move(-60, s.cy, { steps: 4 }); await page.mouse.up();
    await page.mouse.move(f.x + f.w * 0.5, f.y + f.h * 0.9, { steps: 4 });
    d = await card();
    check('let go of outside the window, it is let go of: it does not follow the mouse when that comes back', d.stickers[1].x === 6 && await w.evaluate(() => !document.querySelector('.lifted') && !lively.identity.PostcardsPage.current.page.part.drag), d.stickers[1]);
    check('dragging on the page selects nothing in the world below', await w.evaluate(() => $world.submorphs.every((m) => !/Selection/.test(m.constructor.name || m.name || '')) && String(getSelection()) === ''));
    s = await box('.kps-desk [data-sticker="1"]');
    await page.mouse.move(s.cx, s.cy); await page.mouse.down(); await page.mouse.move(s.cx + 2, s.cy + 1); await page.mouse.up();
    check('a press that trembles does not move it', (await card()).stickers[1].x === 6 && (await card()).stickers[1].y === d.stickers[1].y, (await card()).stickers[1]);
    await page.keyboard.press('ArrowRight');
    check('the arrow keys move it', (await card()).stickers[1].x === 7.5);
    const o = (await card()).stickers[1];
    await $('.kps-tool[data-do=rotate_right]').click(); await $('.kps-tool[data-do=add]').click();
    let x = (await card()).stickers[1];
    check('a sticker turns by 15 degrees and grows by 0.15', x.rotation === o.rotation + 15 && near(x.scale, o.scale + 0.15, 0.001), [o, x]);
    await $('.kps-tool[data-do=library_add]').click();
    d = await card();
    check('another one like it lies a little beside it', d.stickers.length === 3 && d.stickers[2].art === 'compass-rose' && near(d.stickers[2].x, x.x + 8, 0.11) && d.stickers[2].scale === x.scale && d.stickers[2].rotation === x.rotation, d.stickers);
    await page.keyboard.press('Escape');
    check('Escape lets go of it', await w.evaluate(() => !document.querySelector('.kps-desk [data-sticker].on')) && await w.locator('.kps-tool[data-do=delete]').count() === 0);
    await $('.kps-desk [data-sticker="2"]').focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Backspace');
    check('with the keys alone: Enter chooses a sticker, Backspace takes it off', (await card()).stickers.length === 2);
    await $('[data-art="wax-seal"]').focus(); await page.keyboard.press('Enter');
    check('and Enter puts one on', (await card()).stickers.length === 3);

    // one of the person's own: a red disc on nothing, with a wide empty margin
    const disc = png(400, 300, (X, Y) => Math.hypot(X - 200, Y - 150) < 70 ? [...RED, 255] : [0, 0, 0, 0]);
    await choose('[data-k=own-up]', 'disc.png', disc);
    await until(() => w.evaluate(() => { const i = document.querySelector('.kps-checks img'); return i && i.naturalWidth; }));
    const made = await w.evaluate(() => { const i = document.querySelector('.kps-checks img'); return [i.naturalWidth, i.naturalHeight, document.querySelector('.kps-making .kpp-chip.on').textContent, document.querySelector('[data-k=m-edge]').checked]; });
    check('its empty margin is cut off, its own shape kept, a white edge put round it', made[0] === 256 && made[1] === 256 && made[2] === 'As it is' && made[3] === true, made);
    await shot('d-own');
    await $('[data-k="m-round"]').click(); await $('[data-k="m-whole"]').click();
    await until(() => w.evaluate(() => !document.querySelector('[data-k=m-yes]').disabled));
    await $('[data-k=m-yes]').click();
    d = await until(async () => { const c = await card(); return c.stickers.length === 4 ? c : null; });
    const own = d && d.stickers[3].own;
    check('added, it is on the card and among the person\'s stickers', !!own && await w.locator('[data-own="' + own + '"]').count() === 1 && /1 of 4/.test(await say('.kps-panel')), d && d.stickers);
    const pic = (await kept()).pictures.find((p) => p.id === own);
    check('it is small enough to travel', !!pic && pic.role === 'sticker' && Object.keys(pic.bytes).length <= 24000, pic && Object.keys(pic.bytes).length);
    await sleep(350);
    f = await face(); const at = d.stickers[3];
    const half = 32 * f.w / 628 * at.scale;
    const c0 = await colour(at.x, at.y), c1 = await colour(at.x + (half * 0.94) / f.w * 100, at.y), c2 = await colour(at.x + (half * 0.9) / f.w * 100, at.y + (half * 0.9) / f.h * 100);
    check('on the screen: red in the middle, white at its edge, and the card seen through its corner', is(c0, RED) && c1.every((v) => v > 225) && !is(c2, RED) && !c2.every((v) => v > 225), [c0, c1, c2]);
    // an oblong one, all colour: made round it is a whole disc, and a choice that is ready late does not take the place of the last one
    await choose('[data-k=own-up]', 'flag.png', png(300, 100, () => [...RED, 255]));
    await until(() => w.evaluate(() => { const i = document.querySelector('.kps-checks img'); return i && i.naturalWidth; }));
    check('a picture with nothing see-through in it starts with soft corners', await say('.kps-making .kpp-chip.on') === 'Soft corners');
    const look = () => w.evaluate(async () => { const i = document.querySelector('.kps-checks img'); await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const at = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data); return { w: c.width, h: c.height, top: at(c.width >> 1, 30), corner: at(3, 3) }; });
    await $('[data-k=m-edge]').click(); await $('[data-k="m-round"]').click();
    const round = await until(async () => { const l = await look(); return l.h === 256 ? l : null; });
    check('made round it is a disc, full from top to bottom, and see-through at its corners', !!round && round.w === 256 && is(round.top.slice(0, 3), RED) && round.top[3] === 255 && round.corner[3] === 0, round);
    await w.evaluate(() => { const real = HTMLCanvasElement.prototype.toBlob; let n = 0; HTMLCanvasElement.prototype.toBlob = function (done, a, b) { const late = n++ === 0 ? 500 : 0; real.call(this, (x) => setTimeout(() => done(x), late), a, b); if (n === 2) HTMLCanvasElement.prototype.toBlob = real; }; });
    await $('[data-k="m-rounded"]').click(); await $('[data-k="m-round"]').click(); await sleep(800);
    check('two choices in a row: the last one is what is shown, whichever is ready first', (await look()).h === 256 && await say('.kps-making .kpp-chip.on') === 'Round', await look());
    await $('[data-k=m-no]').click();
    check('Cancel makes no sticker', await w.locator('.kps-making').count() === 0 && await w.locator('[data-own]').count() === 1 && (await card()).stickers.length === 4);
    await choose('[data-k=own-up]', 'empty.png', png(40, 40, () => [0, 0, 0, 0]));
    check('a picture with nothing in it makes no sticker', await until(async () => /can’t be made into a sticker/.test(await say('.kps-panel .kpp-warn') || '')));
    for (let i = 0; i < 24; i++) { if ((await card()).stickers.length >= 24) break; await $('[data-art="heart-note"], [data-art]').click(); }
    await $('[data-art]').click();
    check('twenty-four stickers at most, and the next is refused in words', (await card()).stickers.length === 24 && /24 stickers/.test(await say('.kps-panel .kpp-warn') || ''), await say('.kps-panel .kpp-warn'));
    await $('[data-k=clear]').click();
    check('Clear takes them all off; the person\'s own stays in the sheet', (await card()).stickers.length === 0 && await w.locator('[data-own="' + own + '"]').count() === 1);
    // five of one's own, four of which fit on a card (added without the chooser)
    const five = await w.evaluate(async () => { const P = lively.identity.PostcardsPage.current.page, out = []; for (let i = 0; i < 5; i++) { const c = document.createElement('canvas'); c.width = c.height = 50; c.getContext('2d').fillRect(0, 0, 20 + i, 50); const b = await new Promise((d) => c.toBlob(d, 'image/webp', 0.9)); out.push(await new Promise((d) => P.add('sticker', b, (e, id) => d(id)))); } P.part.drawPanel(); return out; });
    for (const id of five) await $('[data-own="' + id + '"]').click();
    d = await card();
    check('of one\'s own four different ones go on a card, and the fifth is refused in words', d.stickers.map((x) => x.own).join() === five.slice(0, 4).join() && /already carries 4 of your own/.test(await say('.kps-panel .kpp-warn') || ''), [d.stickers.length, await say('.kps-panel .kpp-warn')]);
    await $('[data-own="' + five[0] + '"]').click();
    check('one that is on it already may go on again', (await card()).stickers.length === 5 && !(await say('.kps-panel .kpp-warn')));
    await $('[data-k=clear]').click();
    await $('.kpp-seg [data-tab=back]').click();
    await $('[data-own="' + own + '"]').click();
    check('pressed while the back is shown, the card turns to the front and the sticker is chosen', await w.evaluate(() => !document.querySelector('.kpc-turn').classList.contains('over') && document.querySelector('.kps-desk [data-sticker="0"]').classList.contains('on')));

    phase('F keeping it');
    await tab('theme');
    await $('[data-pc=title]').click(); await page.keyboard.type('Left in a hurry', { delay: 5 });
    w = await go(page, w, { kind: 'homestar' });
    w = await go(page, w, { kind: 'postcards', view: 'studio' });
    check('what was typed in the last moment before leaving is there', (await card()).title === 'Left in a hurry' && await say('.kps .kpc-title b') === 'Left in a hurry', (await card()).title);
    check('with the sticker on it', (await card()).stickers.length === 1 && await until(() => w.evaluate(() => { const i = document.querySelector('.kps-desk [data-sticker="0"] img'); return !!i && i.naturalWidth > 0; })));
    // a fault on purpose: the shell's answer to a save is an error until it is put right
    await w.evaluate(() => { const L = lively.identity.localIdentity; window.realSave = L.studioSave; L.studioSave = function (dr, done) { done(new Error('The disk is full.')); }; });
    await tab('theme'); await $('[data-pc=title]').click(); await page.keyboard.press('End'); await page.keyboard.type('!');
    check('a card that cannot be kept says so', await until(async () => /could not be kept: The disk is full\./.test(await say('.kps-foot .kpp-warn') || '')), await say('.kps-foot'));
    const stuck = await w.evaluate(() => lively.identity.PostcardsPage.keepNow().then(() => 'kept', (e) => e.message));
    check('and the page cannot be left without a word: the reason is given', stuck === 'The disk is full.', stuck);
    await w.evaluate(() => { lively.identity.localIdentity.studioSave = window.realSave; });
    check('as soon as it can be kept it is, and the words go', await until(async () => !(await say('.kps-foot .kpp-warn')) && (await kept()).draft.title === 'Left in a hurry!', 9000));
    // the card's record on the disk is damaged while the page is away
    await page.evaluate(() => new Promise((done, no) => { const q = indexedDB.open('keo-studio'); q.onerror = () => no(q.error); q.onsuccess = () => { const db = q.result, tx = db.transaction('records', 'readwrite'), st = tx.objectStore('records'), c = st.openCursor(); c.onsuccess = () => { const at = c.result; if (!at) return; if (/\/draft$/.test(at.key)) { at.value.ct[9] ^= 1; at.update(at.value); } at.continue(); }; tx.oncomplete = () => { db.close(); done(); }; }; }));
    await page.reload(); w = await world(page, 'postcards');
    check('a card that cannot be read any more is a new one, and that is said', await until(async () => /could not be opened, so this is a new one/.test(await say('.kps-foot .kpp-warn') || '')) && (await card()).title === '' && (await kept()).pictures.length > 0, await say('.kps-foot'));
    await $('[data-k="l-quad"]').click();
    check('the words go with the first change', await say('.kps-foot .kpp-warn') === null);
  }

  if (part(3)) {
    phase('E the words and the address');
    await tab('theme');
    await $('[data-pc=title]').click(); await page.keyboard.type('Notes from the ferry', { delay: 5 });
    await $('[data-k="t-midnight"]').click();
    let d = await card();
    check('the title is on the card, and the paper brings its border and ink', d.title === 'Notes from the ferry' && d.theme === 'midnight' && await say('.kps .kpc-title b') === 'Notes from the ferry' && await w.evaluate(() => { const A = lively.identity.postcardArt, t = A.find(A.THEMES, 'midnight'), c = lively.identity.PostcardsPage.current.page.draft; return c.frame === t.frame && c.ink === t.mark; }), d);
    await $('[data-k="f-ledger"]').click();
    check('another border, and the title under the photo', (await card()).frame === 'ledger' && await say('.kps .kpc-ledger b') === 'Notes from the ferry');
    await shot('e-theme');
    await tab('stamp');
    check('the Stamp tab turns the card over and offers the four the person has', await w.evaluate(() => document.querySelector('.kpc-turn').classList.contains('over')) && await w.locator('.kps-stampy').count() === 4);
    await w.locator('.kps-stampy').nth(2).click();
    const st = (await card()).stamp;
    check('the stamp chosen is on the card', await w.evaluate((id) => { const A = lively.identity.postcardArt; return document.querySelector('.kpc-post .kpc-stamp-name').textContent === A.find(A.STAMPS, id).name; }, st) && st === await w.locator('.kps-stampy').nth(2).getAttribute('data-stamp'));
    await $('[data-pc=city]').click(); await page.keyboard.type('Kyoto Central', { delay: 5 }); await $('[data-k="i-crimson"]').click();
    check('the postmark has the city and the ink', await w.evaluate(() => { const s = document.querySelector('.kpc-seal'); return s.querySelector('text').textContent === 'KYOTO' && getComputedStyle(s).color === 'rgb(185, 28, 28)'; }));
    await shot('e-stamp');
    await tab('send');
    const type = async (k, text) => { await $('[data-pc=' + k + ']').click(); await page.keyboard.type(text, { delay: 5 }); };
    await $('[data-k=ready]').click();
    check('"What is missing?" names every field that is', await w.evaluate(() => Array.from(document.querySelectorAll('.kps-why')).map((n) => n.textContent).length) === 3 && await w.evaluate(() => document.activeElement.getAttribute('data-pc') === 'to' && document.activeElement.getAttribute('aria-invalid') === 'true'));
    await type('to', 'Clara Sato'); await type('webid', 'clara@kyoto.example');
    check('a field that is right is not marked any more, and the card has the address', await w.locator('.kps-why').count() === 1 && await w.evaluate(() => { const l = document.querySelectorAll('.kpc-line'); return l[0].querySelector('b').textContent === 'Clara Sato' && l[1].textContent === 'clara@kyoto.example'; }));
    await type('town', 'Lisbon, PT');
    check('a town the map knows is a square, not a point', await until(async () => /5 km square near Lisbon, not a point/.test(await say('[data-pc=town-says]'))) && (await card()).place === '8CCGPV00+', [await say('[data-pc=town-says]'), (await card()).place]);
    // STAND-IN: the list of towns comes late, and then not at all
    await w.evaluate(() => { const N = lively.identity.placeNames, P = lively.identity.PostcardsPage.current.page, f = N.find, r = N.ready; N.find = () => null; N.ready = (b, done) => { window.townsCome = (ok) => { N.find = ok ? f : () => null; N.ready = r; done(ok); N.find = f; }; }; P.placesRead = null; P.readingPlaces = false; });
    await tab('theme'); await tab('send'); await $('[data-pc=town]').click(); await page.keyboard.press('Control+A'); await page.keyboard.type('Porto');
    check('while the list of towns is being read it says so', /Looking for it on the map/.test(await say('[data-pc=town-says]')) && (await card()).place === null, await say('[data-pc=town-says]'));
    await w.evaluate(() => window.townsCome(true));
    const porto = (await card()).place;
    check('and when it has come the town that was written has its square', /near Porto/.test(await say('[data-pc=town-says]')) && porto === '8CHH5900+', [await say('[data-pc=town-says]'), porto]);
    await w.evaluate(() => { const N = lively.identity.placeNames, P = lively.identity.PostcardsPage.current.page, f = N.find; P.placesRead = null; N.find = () => null; P.placesRead = false; P.part.placesCame(); N.find = f; });
    check('a list that cannot be read takes no square away', (await card()).place === porto);
    await $('[data-pc=town]').click(); await page.keyboard.press('Control+A'); await page.keyboard.type('Atlantis');
    check('one it does not know has no square', /Not on the offline map/.test(await say('[data-pc=town-says]')) && (await card()).place === null);
    await page.keyboard.press('Control+A'); await page.keyboard.press('Delete');
    check('and none at all gets no pin', /No location/.test(await say('[data-pc=town-says]')) && (await card()).town === '');
    await page.keyboard.type('Lisbon, PT');
    const nb = await box('.kpc-side.back [data-pc=note]');
    await page.mouse.click(nb.x + 40, nb.y + 20); await page.keyboard.type('The boats are asleep.\nGood night.', { delay: 5 });
    check('the note is written on the card itself, and is in the sheet too', (await card()).message === 'The boats are asleep.\nGood night.' && await $('[data-pc=message]').inputValue() === 'The boats are asleep.\nGood night.');
    await $('[data-pc=message]').click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' Maya');
    check('or in the sheet, and is on the card too', await w.evaluate(() => document.querySelector('.kpc-side.back [data-pc=note]').value) === 'The boats are asleep.\nGood night. Maya');
    await $('.kpc-side.back [data-pc=note]').dblclick({ position: { x: 20, y: 12 } });
    check('a word of it can be marked with the mouse', await w.evaluate(() => { const n = document.activeElement; return n.value.slice(n.selectionStart, n.selectionEnd).trim().length > 0; }));
    const good = await $('[data-pc=message]').inputValue();
    const noted = () => w.evaluate(() => { const n = document.querySelector('.kpc-side.back [data-pc=note]'); return { size: parseFloat(getComputedStyle(n).fontSize), over: n.scrollHeight - n.clientHeight }; });
    const sizes = [await noted()]; for (const n of [45, 75]) { await $('[data-pc=message]').fill('The boats '.repeat(n).trim()); sizes.push(await noted()); }
    check('a longer note is written smaller, twice, and fits', sizes[0].size > sizes[1].size && sizes[1].size > sizes[2].size && sizes.every((x) => x.over <= 1), sizes);
    await $('[data-pc=message]').fill('line\n'.repeat(31) + 'end'); await $('[data-k=ready]').click();
    check('a note of too many lines is one of the things', /too many lines: a card takes 30/.test(await say('.kps-why') || ''), await say('.kps-why'));
    await $('[data-pc=message]').fill(good);
    await $('[data-k=ready]').click();
    check('now nothing is missing', /Nothing is missing/.test(await say('.kps-ok')), await say('.kps-foot'));
    await $('[data-pc=message]').click(); await page.keyboard.press('Control+End'); await page.keyboard.type('!');
    check('that is not said any longer once something was written', await say('.kps-ok') === '');
    await page.keyboard.press('Backspace');
    check('but it cannot be sent yet, and that is said', await $('.kps-panel .kpp-pill').isDisabled() && /Sending is coming soon/.test(await say('.kps-panel')));
    await shot('e-send');
    await settled();
    // STAND-IN: the names this device holds on hosts (this identity has none)
    await w.evaluate(() => { const L = lively.identity.localIdentity, f = L.hostRecords; L.hostRecords = (done) => { L.hostRecords = f; done(null, [{ address: 'old@left.example', status: 'released' }, { address: 'maya@home.example', status: 'active' }]); }; lively.identity.PostcardsPage.current.page.read(); });
    check('the card says who it is from, and the name that person holds on a host', await until(async () => await say('.kpc-from') === 'Maya' + 'maya@home.example' || /Maya.*maya@home\.example/.test(await say('.kpc-from'))), await say('.kpc-from'));
    const all = await card();
    await page.reload(); w = await world(page, 'postcards');
    check('all of it is there after a reload', sorted(await card()) === sorted(all) && all.message.length > 20 && all.place === '8CCGPV00+', [all, await card()]);

    phase('G a new card, and the album');
    await $('[data-k=new]').click();
    check('a new card is asked for twice', /goes away for good/.test(await say('.kps-ask') || '') && (await card()).title !== '');
    await $('[data-k=new-no]').click();
    check('"Keep this one" keeps it', (await card()).title === 'Notes from the ferry' && await w.locator('.kps-ask').count() === 0);
    await $('[data-k=new]').click(); await $('[data-k=new-yes]').click(); await settled();
    d = await card();
    check('a new card is empty, and the old one is gone from the store too', d.title === '' && d.to.name === '' && d.message === '' && (await kept()).draft.title === '', d);

    await $('[data-k=ready]').click();
    check('for an empty card the title is missing too, and its line leads to the field', /Give the card a title/.test(await say('[data-k=to-title]') || '') && await w.locator('.kps-why').count() === 3);
    await $('[data-k=to-title]').click();
    check('which is in the Theme tab', await w.locator('[data-pc=title]').count() === 1 && await w.evaluate(() => document.querySelector('.kps-tabs .on').getAttribute('data-tab')) === 'theme');

    await $('.kpp-views [data-tab=stamps]').click(); await sleep(300);
    await page.reload(); w = await world(page, 'postcards');
    check('a refresh of the album comes back to the album', await w.locator('.kpa-one').count() > 0);
    check('the album: twelve stamps, four of them the person\'s', await w.locator('.kpa-one').count() === 12 && await say('.kpa .kpp-count') === '4/12 · 33%' && await w.locator('.kpa-one .kpc-stamp:not(.missing)').count() === 4);
    const names = () => w.evaluate(() => Array.from(document.querySelectorAll('.kpa-one')).map((n) => n.getAttribute('data-stamp')));
    const rarity = (l) => w.evaluate((x) => x.map((id) => lively.identity.postcardArt.find(lively.identity.postcardArt.STAMPS, id).rarity), l);
    const rank = { Legendary: 0, Rare: 1, Common: 2 }, up = (l) => l.every((v, i) => !i || rank[l[i - 1]] <= rank[v]);
    check('the rarest first', up(await rarity(await names())));
    await $('[data-k=sort]').click();
    check('then the most common first', up((await rarity(await names())).reverse()));
    await $('[data-k=sort]').click();
    const numbers = await w.evaluate(() => Array.from(document.querySelectorAll('.kpa-one > small')).map((n) => n.textContent));
    check('then by their numbers', JSON.stringify(numbers) === JSON.stringify(numbers.slice().sort()), numbers);
    await $('[data-k="h-got"]').click();
    const mine = await names();
    check('Collected leaves the four', mine.length === 4);
    await $('[data-k="h-missing"]').click();
    check('Missing the other eight, and says how one gets them', (await names()).length === 8 && /when somebody sends you a postcard/.test(await say('.kpa-sheet')) && await w.locator('[data-k=use]').count() === 0);
    await $('[data-k="h-got"]').click(); await $('[data-k="r-Legendary"]').click();
    const none = (await names()).length;
    await $('[data-k="h-missing"]').click(); await $('.kpa-sel').selectOption('Voyage');
    const few = await names();
    check('the filters go together', few.length < 8 && (await rarity(few)).every((r) => r === 'Legendary'), [none, few]);
    if (!few.length) { check('with nothing left it says so and offers the way back', /No stamps match/.test(await say('.kpa-none'))); await $('[data-k=again]').click(); } else { await $('.kpa-sel').selectOption('all'); await $('[data-k="r-all"]').click(); await $('[data-k="h-all"]').click(); }
    check('and all twelve are back', (await names()).length === 12);
    await shot('g-album');
    await $('.kpa-one[data-stamp="' + mine[3] + '"]').click();
    await $('[data-k=use]').click();
    check('"Use on a Postcard" puts it on the card and opens the Stamp tab', (await card()).stamp === mine[3] && await w.evaluate(() => document.querySelector('.kps-tabs .on').getAttribute('data-tab') === 'stamp' && document.querySelector('.kpc-turn').classList.contains('over')));

    phase('H narrower windows');
    const fit = () => w.evaluate(() => {
      const root = document.querySelector('.kpp'), bad = [], W = root.clientWidth;
      if (root.scrollWidth > W + 1) bad.push('the page is ' + root.scrollWidth + ' wide in ' + W);
      root.querySelectorAll('button, h1, h2, label, input, select, textarea, .kps-small, .kpp-count').forEach((n) => { const b = n.getBoundingClientRect(); if (!b.width || n.closest('.kpc') || n.closest('.kpp-hidden') || n.classList.contains('kpp-hidden')) return;
        if (b.left < -1 || b.right > W + 1) bad.push('over the edge: ' + n.textContent.slice(0, 30)); if (n.tagName === 'BUTTON' && !n.closest('.kpa-grid') && (n.scrollWidth > n.clientWidth + 2 || n.scrollHeight > n.clientHeight + 2)) bad.push('cut off: ' + n.textContent.slice(0, 30)); });
      const small = []; root.querySelectorAll('*').forEach((n) => { if (n.closest('.kpc, .kpc-stamp, svg, .kpc-ms') || !Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())) return; if (parseFloat(getComputedStyle(n).fontSize) < 12) small.push(n.textContent.slice(0, 20)); });
      if (small.length) bad.push('smaller than 12: ' + small.join());
      return bad;
    });
    for (const width of [1360, 900, 700]) {
      await page.setViewportSize({ width, height: 900 }); await sleep(250);
      const wide = await w.evaluate(() => document.querySelector('.kpp').getBoundingClientRect().width); check(width + ' wide: the page is as wide as the window', near(wide, width, 2), wide); if (!near(wide, width, 2)) break;
      for (const v of ['collage', 'theme', 'stickers', 'stamp', 'send']) { await tab(v); await sleep(60); const bad = await fit(); check(width + ' wide, ' + v + ': everything is inside the page and can be read', bad.length === 0, bad); }
      await shot('h-' + width + '-studio');
      const cols = await w.evaluate(() => { const a = document.querySelector('.kps-left').getBoundingClientRect(), b = document.querySelector('.kps-panel').getBoundingClientRect(); return b.left >= a.right - 1 ? 2 : b.top >= a.bottom - 1 ? 1 : 0; });
      check(width + ' wide: the sheet is ' + (width > 950 ? 'beside' : 'below') + ' the card', cols === (width > 950 ? 2 : 1), cols);
      await $('.kpp-views [data-tab=stamps]').click(); const bad = await fit(); check(width + ' wide, the album: the same', bad.length === 0, bad);
      await shot('h-' + width + '-album');
      await $('.kpa-one[data-stamp="st-compass-air"]').click(); const about = await box('.kpa-sheet h2');
      check(width + ' wide: a pressed stamp is looked at closely, where it can be seen', /True North/.test(await say('.kpa-sheet h2')) && about.y > 60 && about.y < 830, about);
      await $('.kpp-views [data-tab=studio]').click();
    }
    await w.evaluate(() => { document.querySelector('.kpp').scrollTop = 0; });
    await page.mouse.move(350, 400); await page.mouse.wheel(0, 300); await sleep(400);
    check('the mouse wheel scrolls the page', await w.evaluate(() => document.querySelector('.kpp').scrollTop) > 200);
    await page.mouse.wheel(0, 9000); await sleep(400);
    const end = await w.evaluate(() => { const last = document.querySelector('.kps-foot').getBoundingClientRect(), p = $world.submorphs.find((m) => m.name === 'AmbientPresencePanel').globalBounds(); return [last.bottom, p.top()]; });
    check('scrolled to its end, the last line is above the presence panel', end[0] <= end[1], end);
  }

  check('nothing was asked for outside the package', t.asked.length === 0, t.asked);
  check('no error on the page', t.errors.length === 0, t.errors);
});
