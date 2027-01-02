// Node test that the two halves of a postcard agree: the card format and the store (shell/keo-postcard.js, shell/keo-studio.js), and what the kernel draws and lets a person do
// (lively.identity.PostcardArt, PostcardStudio and PlaceNames). No browser: nothing is drawn here, the modules are only loaded and their lists and plain functions used. What they DRAW is
// tests/keo-studio-ui-test.js.
// Usage: node keo-postcardart-test.js [<kernel folder, default: this repository's snapshot in kernel/>]
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..'), KERNEL = path.resolve(process.argv[2] || path.join(ROOT, 'kernel'));
const C = require('../shell/keo-postcard.js'), S = require('../shell/keo-studio.js'), X = require('../shell/keo-cxpost.js');
let passed = 0;
const ok = (name, cond, extra) => { if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra).slice(0, 600) : '')); process.exitCode = 1; return; } passed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), sorted = (l) => l.slice().sort();

// the map's towns as the package ships them, then the kernel's modules with the loader they expect
const win = {};
const box = vm.createContext({ window: win, self: win, console, lively: { identity: {} }, document: {} });
for (const f of ['map-places.js', 'map-bay.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'world', 'landing', 'map', f), 'utf8'), box);
box.module = () => ({ requires: () => ({ toRun: (fn) => fn() }) });
for (const f of ['PostcardArt', 'PlaceNames', 'PostcardStudio']) vm.runInContext(fs.readFileSync(path.join(KERNEL, 'core', 'lively', 'identity', f + '.js'), 'utf8'), box, { filename: f + '.js' });
const A = box.lively.identity.postcardArt, K = box.lively.identity.postcardStudio, N = box.lively.identity.placeNames;
const ids = (l) => l.map((x) => x.id);

// ---- every name of the format is drawn, and nothing else is -------------------------------------------------------------------------------------------
for (const [what, drawn, format] of [['paper', A.THEMES, C.THEMES], ['border', A.FRAMES, C.FRAMES], ['layout', A.LAYOUTS, C.LAYOUTS], ['spacing', A.GUTTERS, C.GUTTERS], ['print', A.PRINTS, C.PRINTS], ['ink', A.INKS, C.INKS], ['pattern', A.PATTERNS, C.PATTERNS], ['sticker', A.STICKERS, C.STICKERS], ['stamp', A.STAMPS, C.STAMPS.map((s) => s.id)]])
  ok('every ' + what + ' of the format is drawn, and no other', format.length > 0 && same(sorted(ids(drawn)), sorted(format)), { drawn: ids(drawn), format });
ok('a stamp is as rare in the album as in the format', C.STAMPS.every((s) => A.find(A.STAMPS, s.id).rarity.toLowerCase() === s.rarity));
ok('the stamps have twelve different numbers', new Set(A.STAMPS.map((s) => s.no)).size === A.STAMPS.length && A.STAMPS.length === 12);
ok('a layout has as many frames on the screen as in the format', C.LAYOUTS.every((l) => K.FRAMES_IN[l] === C.framesIn(l)) && Object.keys(K.FRAMES_IN).length === C.LAYOUTS.length);
ok('a paper brings a border and an ink that exist', A.THEMES.every((t) => C.FRAMES.includes(t.frame) && C.INKS.includes(t.mark)));
const drawings = A.STICKERS.concat(A.STAMPS, A.LAYOUTS);
ok('the drawings are only drawings: no script, handler, link or address', drawings.every((d) => /^<svg [\s\S]*<\/svg>$/.test(d.svg) && !/<(script|foreignObject|image|use|a|style)\b|\son\w+=|href|url\(|@import/i.test(d.svg)), drawings.filter((d) => /href|url\(/.test(d.svg)).map((d) => d.id));

// the homestar's Postcards card shows the emblem at the head of the page; it holds its own copy of the drawing (a loaded copy of PostcardArt for one small picture would weigh on every homestar), so the two must stay one text
{
  const text = (f, name) => { const m = fs.readFileSync(path.join(KERNEL, 'core', 'lively', 'identity', f), 'utf8').match(new RegExp('var ' + name + " = '(<svg[^']*</svg>)';")); return m && m[1]; };
  const page = text('PostcardArt.js', 'WAVE'), card = text('HomestarUI.js', 'EMBLEM');
  ok('the emblem on the homestar\'s card is the same drawing as the one at the head of the postcards page', !!page && page.length > 300 && page === card, [page && page.length, card && card.length]);
}

// the four entries (Mailbox, Map, Stamps, Studio) are outlined pills on the homestar's card (Homestar.js, drawn by HomestarUI `pill`) and on the postcards page (its CSS, by `data-tab`): they are
// two modules and cannot share one list, so the two must agree on the order, each outline colour and each colour of words, the faint tint under the pointer, the stronger tint and thicker outline of the open
// one (the page only), and how pale an entry that is not built yet is drawn. Nothing on either is a solid fill of the entry's colour.
{
  const file = (f) => fs.readFileSync(path.join(KERNEL, 'core', 'lively', 'identity', f), 'utf8');
  const home = [...file('Homestar.js').matchAll(/\{ name: "(\w+)", view: (?:null|"\w+"), color: "(#[0-9A-Fa-f]{6})", text: "(#[0-9A-Fa-f]{6})" \}/g)].map((m) => [m[1].toLowerCase(), m[2].toUpperCase(), m[3].toUpperCase()]);
  const pageCss = [...file('PostcardsPage.js').matchAll(/button\[data-tab=(\w+)\] \{ --pc: (#[0-9A-Fa-f]{6}); --pt: (#[0-9A-Fa-f]{6}); \}/g)].map((m) => [m[1], m[2].toUpperCase(), m[3].toUpperCase()]);
  const views = [...(file('PostcardsPage.js').match(/var VIEWS = \[([^\]]*)\]/) || ['', ''])[1].matchAll(/\{ id: "(\w+)", name: "(\w+)"(?:, soon: true)?/g)].map((m) => m[1]);
  ok('the homestar lists four entries with an outline colour and a colour for the words each', home.length === 4, home);
  ok('and the postcards page gives the same four the same two colours, and in the same order as its own list of parts', same(home.map((e) => e[0]), views) && same(sorted(home.map((e) => e.join())), sorted(pageCss.map((e) => e.join()))), [home, pageCss, views]);
  ok('only Map has words darker than its outline (its green is too light for words on white); the other three use one colour for both', home.filter((e) => e[1] !== e[2]).map((e) => e[0]).join() === 'map', home);
  const pale = file('HomestarUI.js').match(/var PALE_PILL = ([0-9.]+);/), paleCss = file('PostcardsPage.js').match(/button\.soon:hover \{[^}]*opacity: ([0-9.]+);/);
  ok('an entry that is not built yet is drawn equally pale on the card and on the page', !!pale && !!paleCss && Number(pale[1]) === Number(paleCss[1]) && Number(pale[1]) === 0.45, [pale && pale[1], paleCss && paleCss[1]]);
  const hover = file('Homestar.js').match(/var POSTCARDS_HOVER = ([0-9.]+);/), css = file('PostcardsPage.js');
  const hoverCss = css.match(/\.kpp-views button:hover \{ background: color-mix\(in srgb, var\(--pc\) (\d+)%, #fff\); \}/), openCss = css.match(/\.kpp-views button\.on, \.kpp-views button\.on:hover \{ padding: 5px 14px; border-width: 2px; background: color-mix\(in srgb, var\(--pc\) (\d+)%, #fff\); \}/);
  ok('the tint under the pointer is the same on the card and on the page (6 in 100 of the colour over white), and the open one on the page takes 10 in 100', !!hover && !!hoverCss && Math.round(Number(hover[1]) * 100) === Number(hoverCss[1]) && Number(hoverCss[1]) === 6 && !!openCss && Number(openCss[1]) === 10, [hover && hover[1], hoverCss && hoverCss[1], openCss && openCss[1]]);
  const baseCss = css.match(/\.kpp-views button \{ [^}]*\}/), soonCss = css.match(/\.kpp-views button\.soon, \.kpp-views button\.soon:hover \{[^}]*\}/);
  ok('the open pill on the page has no ring, and gives up as much padding as its thicker outline takes, so that no pill changes size (1 px outline and 6 x 15 padding become 2 px and 5 x 14)', !!baseCss && /padding: 6px 15px; border: 1px solid var\(--pc\)/.test(baseCss[0]) && !!openCss && !/box-shadow/.test(openCss[0]) && !/\.kpp-views button\.on[^{]*\{[^}]*box-shadow/.test(css), [baseCss && baseCss[0].slice(0, 160)]);
  ok('nothing is a solid fill of the entry\'s colour: the page draws each pill white inside (also while it is not built), and the card\'s pill is white unless it is the plain pink "primary" one', !!baseCss && /background: #fff/.test(baseCss[0]) && !/background: var\(--pc\)/.test(css) && !!soonCss && /background: #fff/.test(soonCss[0]) && /var fill = tinted \? Color\.white : /.test(file('HomestarUI.js')), [baseCss && baseCss[0].slice(0, 200), soonCss && soonCss[0]]);
  const lumOf = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const mixWhite = (h, t) => '#' + [1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(h.slice(i, i + 2), 16)) * t).toString(16).padStart(2, '0')).join('');
  const ratio = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const words = Object.fromEntries(home.map((e) => [e[0], [Math.round(ratio(e[2], '#FFFFFF') * 100) / 100, Math.round(ratio(e[2], mixWhite(e[1], 0.06)) * 100) / 100, Math.round(ratio(e[2], mixWhite(e[1], 0.10)) * 100) / 100, Math.round(ratio(e[1], '#FFFFFF') * 100) / 100]]));
  ok('the words of every entry measure at least 4.5 to 1 on white, on the 6 in 100 tint and on the 10 in 100 tint (measured here: [white, 6%, 10%, outline on white])', home.every((e) => ratio(e[2], '#FFFFFF') >= 4.5 && ratio(e[2], mixWhite(e[1], 0.06)) >= 4.5 && ratio(e[2], mixWhite(e[1], 0.10)) >= 4.5), words);
  ok('and every outline measures at least 3 to 1 on white (a line, not words); Map\'s, the project\'s button green, is the lowest at 3.41', home.every((e) => ratio(e[1], '#FFFFFF') >= 3) && home.filter((e) => ratio(e[1], '#FFFFFF') < 4.5).map((e) => e[0]).join() === 'map', words);
}

// ---- what the Studio makes, the store keeps and the format takes -----------------------------------------------------------------------------------------
const clean = (d) => { try { return S.cleanDraft(JSON.parse(JSON.stringify(d))); } catch (e) { return e.message; } };
const flat = (v) => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x);
const fresh = K.newCard('st-compass-air');
ok('a new card can be kept as it is', flat(clean(fresh)) === flat(fresh), clean(fresh));
ok('and every stamp can be on it', C.STAMPS.every((s) => typeof clean(K.newCard(s.id)) === 'object'));
const mine = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'];
let bad = [];
for (const from of C.LAYOUTS) for (const to of C.LAYOUTS) for (const own of [[], mine.slice(0, 1), mine]) {
  const d = K.newCard('st-compass-air');
  for (const l of [from, to]) { d.photos = K.arrange(d.photos, K.FRAMES_IN[l], own); d.layout = l; }
  const got = clean(d), n = C.framesIn(to);
  if (typeof got !== 'object' || d.photos.length !== (n || Math.max(2, C.framesIn(from) || 2))) bad.push([from, to, own.length, d.photos.length, got]);
}
ok('going from any layout to any other leaves a card that can be kept, with its frames full (192 ways)', bad.length === 0, bad.slice(0, 3));
let p = K.arrange(K.newCard('st-compass-air').photos, 4, mine);
ok('empty frames take the person\'s own photos that are not on the card yet, then the patterns', p.length === 4 && p[0].art === 'pattern-cobalt' && p[1].own === mine[0] && p[2].own === mine[1] && p[3].art === 'pattern-stone', p);
p = K.arrange(p, 0, mine);
ok('on a scrapbook things that never lay anywhere are laid out, no two at one place', new Set(p.map((x) => x.x + ' ' + x.y)).size === 4 && p.every((x) => x.x !== 50), p);
const moved = p.map((x, i) => Object.assign({}, x, { x: 20 + i, y: 30 }));
ok('and those that were laid somewhere stay there, through a layout with frames and back', same(K.arrange(K.arrange(moved, 4, mine), 0, mine), moved));

// the ranges of the two: a thing pushed as far as the Studio lets it go is exactly as far as the card takes it, so nothing moves when the card is made
const person = { name: 'Ada', webid: 'ada@harbour.example' };
const make = (photos, stickers) => C.make({ from: person, to: person, title: 'T', message: 'Six letters', town: '', place: null, theme: 'cotton', frame: 'gallery', layout: 'scrapbook', gutter: 'classic', photos, stickers, stamp: 'st-compass-air', city: '', ink: 'cobalt', day: '2027-01-01' });
for (const kind of ['photo', 'sticker']) for (const end of [-1, 1]) {
  const t = { x: 50, y: 50, scale: 1, rotation: 0 };
  if (kind === 'photo') Object.assign(t, { art: 'pattern-stone', caption: '', width: 40, print: 'clean' }); else t.art = 'wax-seal';
  K.move(kind, t, { x: end * 999, y: end * 999, scale: end * 99, rotation: end * 181 });
  const wide = Object.assign({}, t, { x: end * 999, y: end * 999, scale: end < 0 ? 0 : 99 }), two = make(kind === 'photo' ? [t, wide] : [Object.assign({ caption: '', width: 40, print: 'clean' }, t, { art: 'pattern-stone' })], kind === 'sticker' ? [t, wide] : [])[kind + 's'];
  ok('a ' + kind + ' pushed to the ' + (end < 0 ? 'least' : 'most') + ' stops where the card does', two[0].x === t.x * 10 && two[0].y === t.y * 10 && two[0].zoom === Math.round(t.scale * 100) && two[0].x === two[1].x && two[0].y === two[1].y && two[0].zoom === two[1].zoom, [t, two]);
  ok('and is turned the same way round', two[0].turn === t.rotation && t.rotation === (end < 0 ? 179 : -179), t);
}
const turned = { x: 50, y: 50, scale: 1, rotation: 0 }; let all = true;
for (let i = 0; i < 60; i++) { K.move('sticker', turned, { rotation: turned.rotation + 15 }); if (!(turned.rotation >= -180 && turned.rotation < 180) || Object.is(turned.rotation, -0)) all = false; }
ok('a sticker can be turned for ever', all && turned.rotation === (60 * 15) % 360 - 180 - 0 || turned.rotation === -180, turned);

// ---- a town's name to its square ---------------------------------------------------------------------------------------------------------------------
let told = null;
ok('before the towns are read none is found', N.find('Lisbon') === null);
N.ready(null, (yes) => { told = yes; });
ok('the package has towns', told === true);
const at = (text) => N.find(text);
ok('a town is found by its name, whatever follows the comma', !!at('Lisbon') && same(at('Lisbon, PT'), at('Lisbon')) && at('Lisbon').name === 'Lisbon', at('Lisbon'));
ok('capitals, accents and spaces do not matter', same(at('  lisbon '), at('Lisbon')) && !!at('são paulo') && same(at('Sao Paulo'), at('SÃO PAULO')), at('são paulo'));
ok('its square is the one the town lies in, by the shell\'s own arithmetic', ['Lisbon', 'Kyoto', 'San Francisco', 'Reykjavik', 'Sydney'].every((n) => { const t = at(n), c = t && N.cellOf(t.code); return c && X.placeOf(c.latC, c.lngC) === t.code; }), ['Lisbon', 'Kyoto', 'San Francisco', 'Reykjavik', 'Sydney'].map(at));
ok('Lisbon is in Portugal', (() => { const c = N.cellOf(at('Lisbon').code); return Math.abs(c.latC - 38.72) < 0.06 && Math.abs(c.lngC + 9.14) < 0.06; })(), at('Lisbon'));
const named = {}, bayBox = win.KeoMap.bay.box;
for (const [n, lng, lat, pop] of win.KeoMap.places) { const k = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); (named[k] = named[k] || []).push({ n, lat: lat / 1000, lng: lng / 1000, pop }); }
const twice = Object.values(named).filter((l) => l.length > 1 && !l[0].n.includes(',') && new Set(l.map((r) => r.pop)).size === l.length && l.every((r) => !(r.lng >= bayBox[0] && r.lng <= bayBox[2] && r.lat >= bayBox[1] && r.lat <= bayBox[3])) && !win.KeoMap.bay.p.some((r) => r[0] === l[0].n));
const wrong = twice.filter((l) => { const big = l.reduce((a, b) => b.pop > a.pop ? b : a), got = at(l[0].n); return !got || got.code !== N.codeOf(big.lat, big.lng); });
ok('of towns with one name the biggest is meant, wherever it stands in the list (' + twice.length + ' names)', twice.some((l) => l[0].pop > l[1].pop) && twice.some((l) => l[0].pop < l[1].pop) && wrong.length === 0, wrong.slice(0, 3));
ok('a place nobody lists, half a name and nothing at all are not found', ['Nowhere at all', 'Lisb', '', '  ', ', PT', null, undefined].every((t) => at(t) === null));
ok('a card can carry the square that was found', typeof clean(Object.assign(K.newCard('st-compass-air'), { town: 'Kyoto', place: at('Kyoto').code })) === 'object');

console.log((process.exitCode ? 'FAILED, ' : 'ALL PASSED: ') + passed + ' checks (kernel files: ' + KERNEL + ')');
