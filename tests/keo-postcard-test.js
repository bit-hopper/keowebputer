// Node test for shell/keo-postcard.js (the postcard one person sends another: its format, its checker, making one from a draft, its photos, the starting stamps): no
// browser, no host, no passkey. What is checked against something else is checked against that thing itself: the written bytes against a text written by hand and against
// node's own JSON, the webID rule against the rule in keo-hostclient.js (taken out of that file's source, which cannot be loaded in node), the location rule
// against keo-cxpost.js, the starting stamps against a second reading of the written rule made here with node's own SHA-256, the name's length against the profile's.
// The pictures are files with the right parts and a made-up content (they do not draw); the real ones are in tests/keo-picture-test.js.
// Usage: node tests/keo-postcard-test.js
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const SHELL = path.join(__dirname, '..', 'shell');
const C = require(path.join(SHELL, 'keo-postcard.js'));
const PIC = require(path.join(SHELL, 'keo-picture.js'));
const CX = require(path.join(SHELL, 'keo-cxpost.js'));
const KD = require(path.join(SHELL, 'keo-did.js'));
const PROFILE = require(path.join(SHELL, 'keo-profile.js'));
let passed = 0;
const ok = (name, cond, extra) => {
  if (typeof cond === 'function') { try { cond = cond(); } catch (e) { cond = false; extra = 'threw ' + (e && e.stack); } }        // a throw is this check's failure, not the test's end
  if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
// What a call refuses with ({ code, say }), or null when it did not refuse. Any other kind of error is reported as itself and never counts as a refusal.
const told = (e) => e && e.name === 'PostcardError' ? { code: e.code, say: e.message } : { code: 'WRONG KIND OF ERROR', say: String(e && e.stack || e) };
const refusal = (fn) => { try { fn(); return null; } catch (e) { return told(e); } };
const codeOf = (fn) => { const r = refusal(fn); return r ? r.code : null; };
const refuses = (name, fn, code, re) => { const r = refusal(fn); ok(name, r !== null && r.code === code && (!re || re.test(r.say)), r === null ? 'was not refused' : r); };
const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- pictures with the right parts ------------------------------------------------------------------------------------------------------------------
const le32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
const webp = (w, h, size = 200, seed = 1) => { const b = Buffer.alloc(size + (size & 1), 0); b.write('RIFF', 0, 'latin1'); Buffer.from(le32(b.length - 8)).copy(b, 4); b.write('WEBPVP8 ', 8, 'latin1'); Buffer.from(le32(b.length - 20)).copy(b, 16);
  Buffer.from([0x10, 0, 0, 0x9d, 1, 0x2a, w & 255, w >> 8, h & 255, h >> 8]).copy(b, 20); let s = seed; if (size > 30000) b.fill(seed % 251 + 1, 30); else for (let i = 30; i < b.length; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; b[i] = s >> 16; } return new Uint8Array(b); };
const jpeg = (w, h, size = 200, seed = 1) => { const head = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]), b = Buffer.alloc(Math.max(size, head.length + 2), (seed % 200) + 1); head.copy(b); b[b.length - 2] = 0xff; b[b.length - 1] = 0xd9; return new Uint8Array(b); };
const png = (w, h) => { const part = (n, body) => Buffer.concat([Buffer.from([0, 0, body.length >> 8, body.length & 255]), Buffer.from(n, 'latin1'), Buffer.from(body), Buffer.alloc(4)]); return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', [0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 6, 0, 0, 0]), part('IDAT', [1, 2, 3]), part('IEND', [])])); };
const P = (bytes) => ({ mime: PIC.read(bytes).mime, data: Buffer.from(bytes).toString('base64') });

// ---- fixtures ---------------------------------------------------------------------------------------------------------------------------------------
const BEN = { name: 'Ben', webid: 'ben@sky.example' }, CLARA = { name: 'Clara', webid: 'clara@harbour.example' };
const plain = (o) => Object.assign({ v: 1, kind: 'mail-card', from: BEN, to: CLARA, title: 'Low tide', message: 'The boats are\nasleep.', town: 'Lisbon', place: '8CCGPR00+', theme: 'cotton', frame: 'gallery', layout: 'single', gutter: 'classic',
  photos: [{ art: 'pattern-cobalt', caption: '' }], stickers: [], stamp: 'st-lisbon-tram', mark: { city: 'Lisbon', ink: 'cobalt' }, day: '2027-01-01', pictures: [] }, o || {});
const A = webp(600, 800, 900, 3), B = jpeg(700, 500, 800, 4), S = png(200, 180), S2 = webp(256, 256, 700, 9);
const scrap = (o) => plain(Object.assign({ layout: 'scrapbook', frame: 'stars', theme: 'starlight',
  photos: [{ pic: 0, caption: 'Alfama', x: 290, y: 460, width: 420, zoom: 100, turn: -5, print: 'polaroid' }, { art: 'pattern-stone', caption: '', x: 660, y: 370, width: 380, zoom: 110, turn: 5, print: 'taped' }, { pic: 1, caption: '', x: 640, y: 690, width: 330, zoom: 90, turn: 0, print: 'clean' }],
  stickers: [{ art: 'wax-seal', x: 800, y: 200, zoom: 95, turn: 6 }, { pic: 2, x: 200, y: 800, zoom: 120, turn: -30 }, { pic: 2, x: 300, y: 800, zoom: 60, turn: 30 }],
  pictures: [P(A), P(B), P(S)] }, o || {}));
const withMember = (path_, v) => { const c = clone(scrap()), ks = path_.split('.'); let o = c; while (ks.length > 1) o = o[ks.shift()]; if (v === undefined) delete o[ks[0]]; else o[ks[0]] = v; return c; };
const set = (name, where, v, code = 'bad', re) => refuses(name, () => C.check(withMember(where, v)), code, re);
const DID = (c, d = 'A') => 'did:keo:' + c.repeat(52) + ':' + d.repeat(43);

(async () => {
  // ================================================================ a whole card, and its one written form
  ok('a card with a pattern, and one with photos, captions, built-in stickers and a sticker of one\'s own used twice, are taken as they are', same(C.check(plain()), plain()) || KD.canonicalJson(C.check(plain())) === KD.canonicalJson(plain()));
  ok('the larger one too', KD.canonicalJson(C.check(scrap())) === KD.canonicalJson(scrap()));
  const HAND = '{"day":"2027-01-01","frame":"gallery","from":{"name":"Ben","webid":"ben@sky.example"},"gutter":"classic","kind":"mail-card","layout":"single","mark":{"city":"Lisbon","ink":"cobalt"},"message":"The boats are\\nasleep.","photos":[{"art":"pattern-cobalt","caption":""}],"pictures":[],"place":"8CCGPR00+","stamp":"st-lisbon-tram","stickers":[],"theme":"cotton","title":"Low tide","to":{"name":"Clara","webid":"clara@harbour.example"},"town":"Lisbon","v":1}';
  ok('the written form is exactly the text written by hand', Buffer.from(C.write(plain())).toString('utf8') === HAND, Buffer.from(C.write(plain())).toString('utf8'));
  ok('it reads back as the same card, both of them', KD.canonicalJson(C.read(C.write(plain()))) === HAND && same(C.read(C.write(scrap())), C.check(scrap())));
  const other = (s) => () => C.read(new Uint8Array(Buffer.from(s, 'utf8')));
  ok('the hand-written text is read', refusal(other(HAND)) === null);
  refuses('a card that would be refused cannot be written', () => C.write(plain({ title: '' })), 'empty');
  refuses('the same card with a space in it is not its written form', other(HAND.replace(',', ', ')), 'bad', /not written the way/);
  refuses('nor with its members in another order', other(JSON.stringify(plain())), 'bad', /not written the way/);
  refuses('nor with a member written twice', other(HAND.replace('"v":1', '"v":1,"v":1')), 'bad', /not written the way/);
  refuses('nor with a letter spelled by its number', other(HAND.replace('Low', '\\u004cow')), 'bad', /not written the way/);
  refuses('nor with a whole number written another way', other(HAND.replace('"v":1', '"v":1.0')), 'bad', /not written the way/);
  refuses('a mark at the start of the file is refused', other('\ufeff' + HAND), 'bad');
  refuses('bytes that are not text are refused', () => C.read(new Uint8Array([0xff, 0xfe, 0x7b])), 'bad');
  refuses('a member named __proto__ is refused', other(HAND.replace('{"day"', '{"__proto__":{"x":1},"day"')), 'bad', /carries something/);
  refuses('a file larger than a card can be is refused before it is read', () => C.read(new Uint8Array(C.MAX_BYTES + 1)), 'big');
  ok('one of exactly the limit is read (and is not a card)', codeOf(() => C.read(new Uint8Array(C.MAX_BYTES))) === 'bad');
  for (const [n, v] of [['text', HAND], ['nothing', null], ['a list of bytes', [1, 2]]]) refuses(n + ' is not the bytes of a card', () => C.read(v), 'bad');
  ok('the answer is a fresh object: changing it, or what was given, changes nothing else', (() => { const raw = scrap(), c = C.check(raw); c.photos[0].caption = 'x'; c.from.name = 'x'; c.mark.city = 'x'; c.pictures[0].mime = 'x'; c.stickers.length = 0; return same(raw, scrap()); })());
  ok('a card with nothing optional (no town, no place, no city, no captions) is taken', refusal(() => C.check((() => { const c = plain({ town: '', mark: { city: '', ink: 'forest' } }); delete c.place; return c; })())) === null);

  // ================================================================ every member has to be there, and nothing else
  for (const k of Object.keys(plain()).filter((k) => k !== 'place' && k !== 'v' && k !== 'kind')) refuses('a card without its ' + k + ' is refused', () => { const c = clone(plain()); delete c[k]; C.check(c); }, 'bad', /missing/);
  for (const k of ['from.webid', 'to.name', 'mark.ink', 'photos.0.caption', 'photos.0.print', 'photos.0.x', 'stickers.0.turn', 'pictures.0.mime', 'photos.1.art']) set('without ' + k, k, undefined);
  for (const k of ['likes', 'saved', 'replyTo', 'src', 'from.avatar', 'to.did', 'mark.color', 'photos.0.src', 'photos.0.customSrc', 'photos.0.art', 'stickers.0.href', 'stickers.0.pic', 'pictures.0.url', 'pictures.0.w']) set('with ' + k, k, 0, 'bad', /carries something/);
  ok('a list of things that are not a card are refused in words', [null, undefined, 1, 'x', [], [plain()], {}, { v: 1 }, { v: '1' }, { v: 0 }].every((x) => { const r = refusal(() => C.check(x)); return r && r.code === 'bad' && r.say.length > 10; }));
  refuses('a constellation\'s card is not one', () => C.check({ v: 1, kind: 'postcard', title: 'x', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] } }), 'bad', /not a postcard/);
  ok('and a constellation does not take this one', CX.cardError(plain()) !== null && CX.cardError(plain(), true) !== null);

  // ================================================================ made by a newer keo is not the same as broken
  refuses('a card of a later version says so', () => C.check({ v: 2, whatever: 1 }), 'newer', /newer keo/);
  for (const k of ['theme', 'frame', 'layout', 'gutter', 'stamp', 'mark.ink', 'photos.0.print', 'photos.1.art', 'stickers.0.art']) { set('a ' + k + ' this version does not know', k, 'aurora-9', 'newer', /newer keo.*aurora-9/); set('a ' + k + ' that is not a name', k, 'url(x)'); set('a ' + k + ' that is a number', k, 3); }
  for (const bad of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) ok('the layout "' + bad + '" is refused and not looked up in the engine', (() => { const r = refusal(() => C.check(plain({ layout: bad }))); return r && (r.code === 'bad' || r.code === 'newer'); })());
  ok('every name on offer is taken', C.THEMES.every((t) => C.check(plain({ theme: t }))) && C.FRAMES.every((t) => C.check(plain({ frame: t }))) && C.GUTTERS.every((t) => C.check(plain({ gutter: t }))) && C.INKS.every((t) => C.check(plain({ mark: { city: '', ink: t } })))
    && C.STAMPS.every((t) => C.check(plain({ stamp: t.id }))) && C.PATTERNS.every((t) => C.check(plain({ photos: [{ art: t, caption: '' }] }))) && C.STICKERS.every((t) => C.check(plain({ stickers: [{ art: t, x: 500, y: 500, zoom: 100, turn: 0 }] }))) && C.PRINTS.every((t) => C.check(withMember('photos.0.print', t))));
  ok('the lists hold what the Studio offers: 6 papers, 4 borders, 8 layouts, 4 spacings, 3 prints, 4 inks, 2 patterns, 16 stickers, 12 stamps', [C.THEMES, C.FRAMES, C.LAYOUTS, C.GUTTERS, C.PRINTS, C.INKS, C.PATTERNS, C.STICKERS, C.STAMPS].map((l) => l.length).join() === '6,4,8,4,3,4,2,16,12');

  // ================================================================ words
  const L = C.LIMITS;
  for (const [where, most] of [['from.name', L.name], ['to.name', L.name], ['title', L.title], ['message', L.message], ['town', L.town], ['mark.city', L.city], ['photos.0.caption', L.caption]]) {
    ok(where + ' may be ' + most + ' characters', refusal(() => C.check(withMember(where, 'a'.repeat(most)))) === null);
    set(where + ' may not be ' + (most + 1), where, 'a'.repeat(most + 1), 'long', new RegExp('at most ' + most));
    set(where + ' may not hold a control character', where, 'a\u0007b');
    set(where + ' may not hold half a character', where, 'a\ud83d');
    set(where + ' may not turn the writing around', where, 'abc\u202egnp');
    set(where + ' may not hold a character that does not show', where, 'a\u200bb');
    set(where + ' may not have space around it', where, ' a');
    set(where + ' may not be a number', where, 5, 'bad', /has to be text/);
    if (where !== 'message') set(where + ' is one line', where, 'a\nb', 'long', /one line/);
  }
  for (const where of ['from.name', 'to.name', 'title', 'message']) { set(where + ' may not be empty', where, '', 'empty'); set(where + ' may not be only characters that do not show', where, '\u200d\u200e\u200d', 'empty'); }
  for (const where of ['town', 'mark.city', 'photos.0.caption']) set(where + ' may be empty, but not look empty', where, '\u200d', 'empty');
  ok('a message may have ' + L.messageLines + ' lines', refusal(() => C.check(withMember('message', Array(L.messageLines).fill('a').join('\n')))) === null);
  set('and not one more', 'message', Array(L.messageLines + 1).fill('a').join('\n'), 'long', /30 lines/);
  set('a message keeps no tab', 'message', 'a\tb');
  ok('words in other scripts, emoji with joiners and a message of markup are taken and kept as they are (they are only ever drawn as text)', ['Dobrý den, Žofie', 'שלום \u200fלך', 'こんにちは', '👩‍🚀 👋🏽', '<img src=x onerror=1>', 'می‌خواهم'].every((t) => C.check(withMember('message', t)).message === t));
  ok('the name\'s limit is the profile\'s', L.name === PROFILE.LIMITS.name);

  // ================================================================ webIDs: the same rule as the names a host gives
  const src = fs.readFileSync(path.join(SHELL, 'keo-hostclient.js'), 'utf8'), from = src.indexOf('  var RESERVED = ['), end = src.indexOf('\n  }\n', src.indexOf('  function hostErrorOf(')) + 5;
  const rules = vm.runInNewContext('(function () {' + src.slice(from, end) + '\nreturn { nameError: nameError, hostError: hostError, reserved: RESERVED }; })()');
  const names = ['ben', 'al', 'a'.repeat(32), 'a'.repeat(33), 'b-n', '-ben', 'ben-', 'b--n', 'Ben', 'b.n', 'b_n', '1ab', '', 'ben ', 'bén', 'www', 'admin'], hosts = ['sky.example', 'a.b.c.example', 'sky', 'Sky.example', 'sky.example:443', 'sky.example.', '.example', 'sky..example', '-a.example', 'a-.example', 'a'.repeat(63) + '.example', 'a'.repeat(64) + '.example', '10.0.0.1', 'sky.1',
    'localhost', 'localhost:8080', 'localhost:0', 'localhost:080', 'localhost:65535', 'localhost:65536', 'a.localhost:99', '999.localhost', '127.0.0.1:8080', '127.0.0.999', '127.0.0.1.1', '128.0.0.1', 'sky.example/x', 'sky example', '', 'xn--sky.example', 'sky.example:8080', ('a'.repeat(60) + '.').repeat(5) + 'example'];
  const differs = []; names.forEach((n) => hosts.forEach((h) => { const theirs = (rules.nameError(n) === null || rules.reserved.includes(n)) && rules.hostError(h) === null; if (C.webidOk(n + '@' + h) !== theirs) differs.push(n + '@' + h); }));
  ok('on ' + names.length * hosts.length + ' names and hosts the card\'s rule is keo-hostclient.js\'s (but for the names a host keeps for itself)', differs.length === 0 && names.some((n) => C.webidOk(n + '@sky.example')), differs);
  for (const bad of ['ben', 'ben@', '@sky.example', 'ben@a@sky.example', 'https://ben@sky.example', 'BEN@sky.example', 7, null, { toString: () => 'ben@sky.example' }]) set('"' + bad + '" is not a webID', 'to.webid', bad, 'bad', /webID/);

  // ================================================================ where and when
  ok('the location rule is a constellation card\'s', (() => { let n = 0; for (let i = 0; i < 400; i++) { const code = CX.placeOf(-89 + (i * 37 % 178), -179 + (i * 91 % 358)); if (refusal(() => C.check(plain({ place: code }))) === null) n++; } return n === 400; })());
  for (const bad of ['8CCGPR00+X', '8CCGPR2Q+', '8CCGPR2Q+RW', '8CCG0000+', '8ccgpr00+', 'Lisbon', '', null, 5, { lat: 1 }, 'XXXXXX00+']) refuses('the location ' + JSON.stringify(bad) + ' is refused', () => C.check(plain({ place: bad })), 'bad', /six digits/);
  for (const good of ['2027-01-01', '2028-02-29', '2099-12-31']) ok('the day ' + good, refusal(() => C.check(plain({ day: good }))) === null);
  for (const bad of ['2027-02-29', '2027-13-01', '2027-00-10', '2027-04-31', '2027-1-1', '1999-01-01', '2027-01-01T10:00:00.000Z', 'today', '', 20270101]) refuses('the day ' + JSON.stringify(bad) + ' is refused', () => C.check(plain({ day: bad })), 'bad', /day/);

  // ================================================================ photos and where things lie
  const need = { 'single': 1, 'split-2': 2, 'stack-2': 2, 'trio-left': 3, 'trio-right': 3, 'strip-3': 3, 'quad': 4 };
  ok('each layout takes exactly as many photos as it has frames', Object.keys(need).every((l) => [0, 1, 2, 3, 4, 5].every((n) => (refusal(() => C.check(plain({ layout: l, photos: Array(n).fill({ art: 'pattern-stone', caption: '' }) }))) === null) === (n === need[l]))));
  const loose = { art: 'pattern-stone', caption: '', x: 500, y: 500, width: 300, zoom: 100, turn: 0, print: 'clean' };
  ok('a scrapbook takes one to six', [0, 1, 6, 7].map((n) => refusal(() => C.check(plain({ layout: 'scrapbook', photos: Array(n).fill(loose) }))) === null).join() === 'false,true,true,false');
  refuses('a photo in a frame has no place of its own', () => C.check(plain({ photos: [loose] })), 'bad', /carries something/);
  const at = { photos: { x: [120, 880], y: [140, 860], width: [200, 680], zoom: [50, 180], turn: [-180, 179] }, stickers: { x: [60, 940], y: [80, 920], zoom: [55, 210], turn: [-180, 179] } };
  for (const g of Object.keys(at)) for (const k of Object.keys(at[g])) {
    const [lo, hi] = at[g][k], w = g + '.0.' + k;
    ok(w + ' from ' + lo + ' to ' + hi, refusal(() => C.check(withMember(w, lo))) === null && refusal(() => C.check(withMember(w, hi))) === null);
    for (const bad of [lo - 1, hi + 1, lo + 0.5, String(lo), NaN, Infinity, null, true]) ok(w + ' is not ' + bad, (() => { const c = scrap(); c[g] = clone(c[g]); c[g][0][k] = bad; const r = refusal(() => C.check(c)); return r && r.code === 'bad'; })());
  }
  ok('a minus zero, which has a spelling of its own, is refused', (() => { const c = scrap(); c.stickers = clone(c.stickers); c.stickers[0].turn = -0; return codeOf(() => C.check(c)) === 'bad'; })());
  const st = { art: 'wax-seal', x: 500, y: 500, zoom: 100, turn: 0 };
  ok('a card takes 24 stickers and not 25', refusal(() => C.check(plain({ stickers: Array(24).fill(st) }))) === null && codeOf(() => C.check(plain({ stickers: Array(25).fill(st) }))) === 'bad');

  // ================================================================ the pictures in it
  set('a picture that is an address is refused', 'pictures.0.data', 'https://example.org/a.webp', 'picture');
  set('a picture with its own beginning of an address is refused', 'pictures.0.data', 'data:image/webp;base64,' + P(A).data, 'picture');
  set('a picture that says it is another kind is refused', 'pictures.0.mime', 'image/jpeg', 'picture', /kind it says/);
  set('a picture that is a number is refused', 'pictures.0.data', 5, 'picture');
  for (const [n, f] of [['a space in it', (d) => d.slice(0, 8) + ' ' + d.slice(8)], ['a line end after it', (d) => d + '\n'], ['its end left off', (d) => d.replace(/=+$/, '') + (/=$/.test(d) ? '' : 'A')], ['the other alphabet', (d) => d.replace(/[+/]/, '-')]]) set('a picture written with ' + n + ' is refused', 'pictures.0.data', f(P(A).data), 'picture');
  ok('a picture written with bits left over at its end is refused (the same bytes in another spelling)', (() => { const d = Buffer.from(webp(9, 9, 200)).toString('base64'); if (!/[A-Za-z0-9+/]{2}==$|=$/.test(d)) return false; const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', i = d.search(/=+$/) - 1, e = d.slice(0, i) + abc[abc.indexOf(d[i]) + 1] + d.slice(i + 1); return Buffer.from(e, 'base64').equals(Buffer.from(d, 'base64')) && codeOf(() => C.check(withMember('pictures.0.data', e))) === 'picture'; })());
  set('a photo with something besides the picture is refused', 'pictures.1.data', (() => { const b = Buffer.from(B); return Buffer.concat([b.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, 8]), Buffer.from('Exif\0\0', 'latin1'), b.subarray(2)]).toString('base64'); })(), 'picture', /besides the picture/);
  const one = (bytes, more) => plain(Object.assign({ photos: [{ pic: 0, caption: '' }], pictures: [P(bytes)] }, more));
  ok('a photo may be 1600 points along an edge and not more, and a tiny file that says it is enormous is refused', [[1600, 1600], [1601, 9], [9, 1601], [16000, 16000]].map(([w, h]) => refusal(() => C.check(one(webp(w, h)))) === null).join() === 'true,false,false,false');
  refuses('a photo may not be a png', () => C.check(one(png(20, 20))), 'picture', /webp or a jpeg/);
  const stick = (bytes) => plain({ stickers: [{ pic: 0, x: 500, y: 500, zoom: 100, turn: 0 }], pictures: [P(bytes)] });
  ok('a sticker of one\'s own may be a png or a webp, 320 points along an edge, 24,000 bytes, and not more', [png(320, 320), webp(320, 320), webp(9, 9, 24000), webp(321, 9), webp(9, 321), webp(9, 9, 24002)].map((b) => refusal(() => C.check(stick(b))) === null).join() === 'true,true,true,false,false,false');
  refuses('it may not be a jpeg, which cannot be see-through', () => C.check(stick(jpeg(20, 20))), 'picture', /webp or a png/);
  ok('a card takes four different stickers of one\'s own, however often each is used, and not five', [4, 5].map((n) => refusal(() => C.check(plain({ stickers: Array.from({ length: n * 2 }, (x, i) => ({ pic: i % n, x: 500, y: 500, zoom: 100, turn: 0 })), pictures: Array.from({ length: n }, (x, i) => P(webp(30, 30, 200, i + 1))) }))) === null).join() === 'true,false');
  set('a picture the card does not hold is refused', 'photos.0.pic', 3);
  refuses('so is the first one when it holds none', () => C.check(one(A, { pictures: [] })), 'bad', /does not hold/);
  for (const bad of [-1, 0.5, '0', null]) set('picture number ' + bad, 'photos.0.pic', bad);
  refuses('a picture that is held and not used is refused', () => C.check(scrap({ pictures: [P(A), P(B), P(S), P(S2)] })), 'bad', /not on it/);
  refuses('pictures held in another order than they are used are refused (a card has one form)', () => C.check((() => { const c = clone(scrap()); c.pictures.reverse(); c.photos[0].pic = 2; c.photos[2].pic = 1; c.stickers[1].pic = c.stickers[2].pic = 0; return c; })()), 'bad', /out of order/);
  refuses('the same picture held twice is refused', () => C.check(scrap({ pictures: [P(A), P(A), P(S)] })), 'bad', /twice/);
  ok('the pictures may weigh 210,000 bytes together and not more, in one or in several', [[210000], [210002], [100000, 110000], [100000, 110002]].map((ns) => refusal(() => C.check(plain({ layout: ns.length === 1 ? 'single' : 'split-2', photos: ns.map((n, i) => ({ pic: i, caption: '' })), pictures: ns.map((n, i) => P(webp(99, 99, n, i + 1))) }))) === null).join() === 'true,false,true,false');
  ok('a list of a thousand pictures is refused at once', codeOf(() => C.check(plain({ pictures: Array(1000).fill(P(A)) }))) === 'bad');
  ok('the refusals about a picture are this file\'s own kind of error, in words', refusal(() => C.check(withMember('pictures.0.data', ''))).say.length > 20);

  // the largest card there can be still fits what may be sent
  const wide = '\u6f22', big = (() => { const c = plain({ from: { name: wide.repeat(L.name), webid: 'a'.repeat(32) + '@' + ('a'.repeat(60) + '.').repeat(4) + 'example' }, title: wide.repeat(L.title), message: wide.repeat(L.message), town: wide.repeat(L.town), mark: { city: wide.repeat(L.city), ink: 'charcoal' }, layout: 'scrapbook', theme: 'starlight' }); c.to = c.from;
    const sizes = [24000, 24000, 24000, 24000, 19000, 19000, 19000, 19000, 19000, 19000], pics = sizes.map((n, i) => webp(200, 200, n, i + 1));
    c.photos = pics.slice(4).map((b, i) => ({ pic: i, caption: wide.repeat(L.caption), x: 880, y: 860, width: 680, zoom: 180, turn: -180, print: 'polaroid' })); c.stickers = Array.from({ length: 24 }, (x, i) => i < 4 ? { pic: 6 + i, x: 940, y: 920, zoom: 210, turn: -180 } : { art: 'vintage-camera', x: 940, y: 920, zoom: 210, turn: -180 }); c.pictures = pics.slice(4).concat(pics.slice(0, 4)).map(P); return c; })();
  const bigBytes = C.write(big).length;
  ok('the largest card that can be written is under the limit, so no card that is taken is ever too large to send', bigBytes <= C.MAX_BYTES && big.pictures.reduce((n, p) => n + Buffer.from(p.data, 'base64').length, 0) === C.PICTURES_MAX, bigBytes);
  const HOST = 512 * 1024, sealed = Math.ceil((C.MAX_BYTES + 57000 + 16) / 3) * 4;
  ok('sealed and written in base64 with 57,000 bytes for a statement and an identity log beside it, it leaves the host\'s limit some room', HOST - sealed > 40000, HOST - sealed);

  // ================================================================ the copy to show
  const pub = C.publicCopy(scrap());
  ok('the copy to show has neither the person it was for nor the square it came from, anywhere', pub.kind === 'gallery-card' && !('to' in pub) && !('place' in pub) && !/clara|harbour|8CCGPR/i.test(JSON.stringify(pub)));
  ok('the rest is the card\'s', (() => { const c = C.check(scrap()); delete c.to; delete c.place; c.kind = 'gallery-card'; return same(pub, c); })());
  ok('it is a card of its own kind, written and read like one', same(C.read(C.write(pub)), pub));
  refuses('a copy to show that names the person it was for is refused', () => C.check(Object.assign({}, pub, { to: CLARA })), 'bad', /carries something/);
  refuses('and one with a location', () => C.check(Object.assign({}, pub, { place: '8CCGPR00+' })), 'bad', /carries something/);
  refuses('mail without the person it is for is refused', () => C.check(Object.assign({}, pub, { kind: 'mail-card' })), 'bad', /missing its to/);
  refuses('a copy of a copy is not made', () => C.publicCopy(pub), 'bad', /already/);
  ok('making one leaves the card alone', (() => { const c = C.check(scrap()); C.publicCopy(c); return same(c, C.check(scrap())); })());

  // ================================================================ from a draft
  const draft = (o) => Object.assign({ from: BEN, to: CLARA, title: '  Low tide ', message: 'The boats are\r\nasleep.\u2028Good\tnight. ', town: 'Lisbon', place: '8CCGPR00+', theme: 'cotton', frame: 'gallery', layout: 'scrapbook', gutter: 'classic',
    photos: [{ picture: { bytes: A }, caption: ' Alfama ', x: 29.04, y: 46, width: 42, scale: 1.005, rotation: -5.4, print: 'polaroid' }, { art: 'pattern-stone', x: 2, y: 99, width: 90, scale: 9, rotation: 540, print: 'taped' }],
    stickers: [{ art: 'wax-seal', x: 0, y: 100, scale: 0.1, rotation: 180 }, { picture: { bytes: S }, x: 50, y: 50, scale: 1, rotation: -0.3 }, { picture: { bytes: new Uint8Array(S) }, x: 51, y: 50, scale: 1, rotation: 725 }], stamp: 'st-lisbon-tram', city: 'Lisbon', ink: 'cobalt', day: '2027-01-01' }, o || {});
  let made; ok('a draft becomes a card that is read as the same card', () => { made = C.make(draft()); return same(C.read(C.write(made)), made); });
  ok('its words are tidied: ends trimmed, line ends made the same, a tab a space', made.title === 'Low tide' && made.message === 'The boats are\nasleep.\nGood night.' && made.photos[0].caption === 'Alfama' && made.photos[1].caption === '', [made.title, made.message]);
  ok('places are rounded to the card\'s units and held to their ranges', same(made.photos.map((p) => [p.x, p.y, p.width, p.zoom, p.turn]), [[290, 460, 420, 100, -5], [120, 860, 680, 180, -180]]) && same(made.stickers.map((p) => [p.x, p.y, p.zoom, p.turn]), [[60, 920, 55, -180], [500, 500, 100, 0], [510, 500, 100, 5]]), [made.photos, made.stickers]);
  ok('a turn goes all the way round without a jump and is never a minus zero', () => [[-180, -180], [-181, 179], [179, 179], [180, -180], [359, -1], [360, 0], [-360, 0], [-0.4, 0], [1000, -80]].every(([d, w]) => Object.is(C.make(draft({ stickers: [{ art: 'wax-seal', x: 50, y: 50, scale: 1, rotation: d }] })).stickers[0].turn, w)));
  ok('the same sticker used twice is held once, and the pictures are in the order they are used', made.pictures.length === 2 && made.photos[0].pic === 0 && made.stickers[1].pic === 1 && made.stickers[2].pic === 1 && made.pictures[0].mime === 'image/webp' && made.pictures[1].mime === 'image/png');
  ok('a name copied with characters that do not show is mended, and a webID is made small', () => { const c = C.make(draft({ to: { name: '\u202aClara\u202c\n Reis', webid: ' Clara@Harbour.example ' } })); return c.to.name === 'Clara Reis' && c.to.webid === 'clara@harbour.example'; });
  ok('no town, place, city or stickers is fine', (() => { const d = draft({ place: '' }); delete d.town; delete d.city; delete d.stickers; const c = C.make(d); return c.town === '' && c.mark.city === '' && !('place' in c) && c.stickers.length === 0; })());
  ok('a null place is none', !('place' in C.make(draft({ place: null }))));
  ok('on a layout with frames a photo\'s old place is not kept', same(Object.keys(C.make(draft({ layout: 'split-2' })).photos[0]), ['pic', 'caption']));
  refuses('too long a message is not cut but refused', () => C.make(draft({ message: 'a'.repeat(1001) })), 'long', /at most 1000/);
  refuses('a message of nothing but spaces is refused', () => C.make(draft({ message: ' \n ' })), 'empty');
  refuses('something the draft should not hold is refused by name', () => C.make(draft({ likes: 3 })), 'bad', /"likes"/);
  refuses('also in a photo', () => C.make(draft({ photos: [{ art: 'pattern-stone', fileName: 'IMG_1.jpg' }] })), 'bad', /"fileName"/);
  refuses('also in a sticker', () => C.make(draft({ stickers: [{ art: 'wax-seal', id: 1 }] })), 'bad', /"id"/);
  refuses('a place that is not a number is refused', () => C.make(draft({ stickers: [{ art: 'wax-seal', x: NaN, y: 1, scale: 1, rotation: 0 }] })), 'bad', /no place/);
  refuses('so is a turn', () => C.make(draft({ stickers: [{ art: 'wax-seal', x: 1, y: 1, scale: 1, rotation: '5' }] })), 'bad', /no place/);
  refuses('a photo that was not made ready is refused', () => C.make(draft({ photos: [{ picture: { bytes: png(30, 30) }, x: 1, y: 1, width: 30, scale: 1, rotation: 0, print: 'clean' }] })), 'picture', /webp or a jpeg/);
  refuses('a picture that is not bytes is refused in words', () => C.make(draft({ photos: [{ picture: { bytes: 'x' } }] })), 'picture');
  refuses('a draft with no photos is refused', () => C.make(draft({ photos: undefined })), 'bad', /photos/i);
  refuses('a draft that is nothing is refused', () => C.make(null), 'bad');

  // ================================================================ photos made small enough
  const src_ = (key, w, h, more) => Object.assign({ source: { key, w, h }, x: 50, y: 50, width: 40, scale: 1, rotation: 0, print: 'clean' }, more);
  const plan = (l, ps) => C.planPhotos(l, ps).map((j) => [j.key, j.w, j.h, j.uses.join()].join(' '));
  ok('one photo fills the front', same(plan('single', [src_('a', 4032, 3024)]), ['a 1200 800 0']));
  ok('the part taken is the middle, in the shape of the frame', same(C.planPhotos('single', [src_('a', 4032, 3024)])[0].crop, { x: 0, y: 168, w: 4032, h: 2688 }));
  ok('each frame\'s shape and size', same(plan('split-2', [src_('a', 4000, 3000), src_('b', 4000, 3000)]), ['a 600 800 0', 'b 600 800 1']) && same(plan('stack-2', [src_('a', 4000, 3000), src_('b', 4000, 3000)]), ['a 1200 400 0', 'b 1200 400 1'])
    && same(plan('trio-left', [src_('a', 4000, 3000), src_('b', 4000, 3000), src_('c', 4000, 3000)]), ['b 500 400 1', 'c 500 400 2', 'a 700 800 0']) && same(plan('trio-right', [src_('a', 4000, 3000), src_('b', 4000, 3000), src_('c', 4000, 3000)]), ['a 500 400 0', 'b 500 400 1', 'c 700 800 2'])
    && same(plan('strip-3', [src_('a', 4000, 3000), src_('b', 4000, 3000), src_('c', 4000, 3000)]), ['a 400 800 0', 'b 400 800 1', 'c 400 800 2']) && same(plan('quad', Array(4).fill(0).map((x, i) => src_('abcd'[i], 4000, 3000))), ['a 600 400 0', 'b 600 400 1', 'c 600 400 2', 'd 600 400 3']), plan('trio-left', [src_('a', 4000, 3000), src_('b', 4000, 3000), src_('c', 4000, 3000)]));
  ok('the sizes of a layout\'s frames cover the front', Object.keys(need).every((l) => { const js = C.planPhotos(l, Array.from({ length: need[l] }, (x, i) => src_('k' + i, 9000, 9000))); return Math.abs(js.reduce((n, j) => n + j.w * j.h, 0) - 960000) < 5; }));
  ok('a scrapbook\'s photos are 4 by 3, as large as they are shown, never wider than the card', same(plan('scrapbook', [src_('a', 4000, 3000, { width: 50, scale: 1 }), src_('b', 4000, 3000, { width: 68, scale: 1.8 }), src_('c', 3000, 4000, { width: 20, scale: 0.5 })]), ['c 120 90 2', 'a 600 450 0', 'b 1200 900 1']), plan('scrapbook', [src_('a', 4000, 3000, { width: 50, scale: 1 }), src_('b', 4000, 3000, { width: 68, scale: 1.8 }), src_('c', 3000, 4000, { width: 20, scale: 0.5 })]));
  ok('a small original is never made larger', same(plan('single', [src_('a', 300, 300)]), ['a 300 200 0']));
  ok('one original in two frames of one shape is drawn once, at the larger size; in frames of two shapes, twice', same(plan('scrapbook', [src_('a', 4000, 3000, { width: 30 }), src_('a', 4000, 3000, { width: 60 })]), ['a 720 540 0,1']) && same(plan('scrapbook', [src_('a', 4000, 3000, { width: 60 }), src_('a', 4000, 3000, { width: 30 })]), ['a 720 540 0,1']) && plan('trio-left', [src_('a', 4000, 3000), src_('a', 4000, 3000), src_('a', 4000, 3000)]).join('|') === 'a 500 400 1,2|a 700 800 0');
  ok('the built-in ones need no drawing', C.planPhotos('split-2', [{ art: 'pattern-stone' }, src_('a', 4000, 3000)]).length === 1 && C.planPhotos('single', [{ art: 'pattern-stone' }]).length === 0);
  refuses('a layout with the wrong number of photos is refused', () => C.planPhotos('quad', [src_('a', 9, 9)]), 'bad', /have to be 4/);
  refuses('a layout that is none is refused', () => C.planPhotos('toString', []), 'bad');
  refuses('an original with no size is refused', () => C.planPhotos('single', [src_('a', 0, 9)]), 'picture');

  // a stand-in for the canvas: what a picture weighs follows its size in points and its quality, and how busy the original is
  const canvas = (busy) => { const f = async (job, w, h, mime, q) => { f.calls.push([job.key, w, h, mime, q]); return webp(w, h, Math.max(40, Math.round(w * h * q * (busy[job.key] || 0.25))), job.key.charCodeAt(0)); }; f.calls = []; return f; };
  const weigh = (ps) => [...new Set(ps.filter(Boolean).map((p) => p.bytes))].reduce((n, b) => n + b.length, 0);
  let cv = canvas({}), got = await C.shrinkPhotos('single', [src_('a', 4032, 3024)], [], cv);
  ok('an ordinary photo alone on a card is made once, at full size', cv.calls.length === 1 && same(cv.calls[0].slice(0, 3), ['a', 1200, 800]) && got.length === 1 && PIC.read(got[0].bytes).w === 1200);
  const FULL = [1, 2, 3, 4, 1].map((n) => ({ picture: { bytes: webp(99, 99, 24000, n) } })).concat({ art: 'wax-seal' });
  let fits = true; const worst = {};
  for (const l of Object.keys(need).concat('scrapbook')) for (const busy of [0.1, 0.5, 2]) for (const own of [[], FULL]) {
    const n = need[l] || 6, ps = Array.from({ length: n }, (x, i) => src_('abcdef'[i], 4032, 3024, { width: 68, scale: 1.8 })), b = {}; 'abcdef'.split('').forEach((k) => { b[k] = busy; });
    const r = await C.shrinkPhotos(l, ps, own, canvas(b)).catch((e) => { worst.said = l + ': ' + e.message; return [null]; }); if (weigh(r) + (own.length ? 96000 : 0) > C.PICTURES_MAX || r.some((p) => !p)) fits = false; worst[l] = r[0] && PIC.read(r[0].bytes).w;
  }
  ok('whatever the layout, however busy the photos and with four full stickers, they fit together', fits, worst);
  ok('four stickers of one\'s own take their weight once each, however often they are used', await (async () => { const at = async (n) => { const a = canvas({ a: n / (960000 * 0.82) }); await C.shrinkPhotos('single', [src_('a', 4000, 3000)], FULL, a); return a.calls.length; }; return await at(113000) === 1 && await at(115000) > 1; })());
  got = await C.shrinkPhotos('trio-left', [src_('a', 4000, 3000), src_('b', 4000, 3000), src_('c', 4000, 3000)], [], canvas({ a: 0.6, b: 0.02, c: 0.02 }));
  ok('what the plain ones do not need goes to the busy one', got[0].bytes.length > C.PICTURES_MAX * 560000 / 960000 && weigh(got) <= C.PICTURES_MAX, got.map((g) => g.bytes.length));
  got = await C.shrinkPhotos('scrapbook', [src_('a', 4000, 3000, { width: 30 }), { art: 'pattern-stone' }, src_('a', 4000, 3000, { width: 60 })], [], canvas({}));
  ok('each photo gets its own, a built-in one none, and a shared drawing is shared', got[1] === null && got[0].bytes === got[2].bytes);
  ok('they go straight into a card', (() => { const c = C.make(draft({ photos: [{ picture: got[0], x: 50, y: 50, width: 30, scale: 1, rotation: 0, print: 'clean' }, { art: 'pattern-stone', x: 50, y: 50, width: 30, scale: 1, rotation: 0, print: 'clean' }, { picture: got[2], x: 50, y: 50, width: 60, scale: 1, rotation: 0, print: 'clean' }] })); return c.photos[0].pic === 0 && c.photos[2].pic === 0; })());
  const refusedLater = async (p) => { try { await p; return null; } catch (e) { return told(e); } };
  ok('a photo that cannot be made to fit is refused in this file\'s words', await (async () => { const r = await refusedLater(C.shrinkPhotos('single', [src_('a', 4000, 3000)], [], canvas({ a: 90 }))); return r && r.code === 'picture' && /small enough/.test(r.say); })());
  ok('a fault of the canvas itself is not dressed up as a refusal', (await refusedLater(C.shrinkPhotos('single', [src_('a', 4000, 3000)], [], async () => { throw new TypeError('boom'); }))).code === 'WRONG KIND OF ERROR');
  cv = canvas({}); let sk = await C.shrinkSticker({ key: 's', w: 2000, h: 1000 }, cv);
  ok('a sticker is made whole, 256 points along its longer edge', same(cv.calls[0], ['s', 256, 128, 'image/webp', 0.82]) && refusal(() => C.check(stick(sk.bytes))) === null);
  cv = canvas({ s: 3 }); sk = await C.shrinkSticker({ key: 's', w: 900, h: 900 }, cv);
  ok('a busy one is made to fit 24,000 bytes', sk.bytes.length <= 24000 && refusal(() => C.check(stick(sk.bytes))) === null);
  ok('a small one stays its size', await (async () => { const c = canvas({}); await C.shrinkSticker({ key: 's', w: 90, h: 50 }, c); return c.calls[0][1] === 90 && c.calls[0][2] === 50; })());
  ok('in a browser that writes no webp it is a png, never a jpeg', await (async () => { const kinds = []; const r = await C.shrinkSticker({ key: 's', w: 90, h: 50 }, async (j, w, h, mime) => { kinds.push(mime); return png(w, h); }).catch(() => null); return !!r && kinds.join() === 'image/webp,image/png' && PIC.read(r.bytes).mime === 'image/png'; })());
  ok('in such a browser a photo is a jpeg', await (async () => { const r = await C.shrinkPhotos('single', [src_('a', 3000, 2000)], [], async (j, w, h, mime) => mime === 'image/jpeg' ? jpeg(w, h) : png(w, h)); return PIC.read(r[0].bytes).mime === 'image/jpeg'; })());
  ok('a sticker from nothing is refused', (await refusedLater(C.shrinkSticker(null, cv))).code === 'picture');

  // ================================================================ the stamps a person starts with
  // the rule read a second time, from its own words: weights 6, 3 and 1, four draws, each of four bytes of the hash, over what is left
  const W = { common: 6, rare: 3, legendary: 1 };
  const draw = (did) => { const h = crypto.createHash('sha256').update('keo/postcard/starters/v1\0' + did).digest(); let bag = C.STAMPS.slice(0, 12).flatMap((s) => Array(W[s.rarity]).fill(s.id)); const out = []; for (let i = 0; i < 4; i++) { const id = bag[h.readUInt32BE(4 * i) % bag.length]; out.push(id); bag = bag.filter((x) => x !== id); } return C.STAMPS.map((s) => s.id).filter((id) => out.includes(id)); };
  const Z = 'ybndrfg8ejkmcpqxot1uwisza345h769', dids = Array.from({ length: 6000 }, (x, i) => { const r = crypto.createHash('sha512').update('person ' + i).digest(); return 'did:keo:' + Array.from({ length: 52 }, (y, k) => Z[r[k] & 31]).join('') + ':' + r.subarray(32).toString('base64url').padEnd(43, 'A').slice(0, 43); });
  ok('the draw is the one its words describe, for 6,000 made-up identities', dids.every((d) => same(C.starterStamps(d), draw(d))));
  ok('always four different stamps, and always the same for one person', dids.slice(0, 500).every((d) => { const s = C.starterStamps(d); return s.length === 4 && new Set(s).size === 4 && same(s, C.starterStamps(d)); }));
  const count = {}; dids.forEach((d) => C.starterStamps(d).forEach((s) => { count[s] = (count[s] || 0) + 1; }));
  const of = (r) => C.STAMPS.filter((s) => s.rarity === r).map((s) => count[s.id] || 0);
  ok('every stamp is in somebody\'s hands, the common most often and the legendary least', C.STAMPS.every((s) => count[s.id] > 0) && Math.min(...of('common')) > Math.max(...of('rare')) && Math.min(...of('rare')) > Math.max(...of('legendary')), count);
  const sets = new Set(dids.map((d) => C.starterStamps(d).join())).size, lucky = dids.filter((d) => C.starterStamps(d).some((s) => of('legendary') && /pacific|archive/.test(s))).length;
  ok('the sets differ from person to person', sets > 300, sets);
  for (const bad of ['me', '', null, 'did:web:example.org', DID('v')]) refuses('there is no draw for ' + JSON.stringify(bad), () => C.starterStamps(bad), 'bad', /not an identity/);
  ok('one fixed identity\'s four, so that a change of the rule is seen', same(C.starterStamps(DID('y')), ['st-kyoto-lantern', 'st-lisbon-tram', 'st-paris-espresso', 'st-crescent-nocturne']), C.starterStamps(DID('y')));

  // ================================================================ whatever comes
  ok('20,000 damaged copies of two cards are each refused in words or are a card in its one written form', (() => {
    const base = [Buffer.from(C.write(plain())), Buffer.from(C.write(scrap()))]; let s = 5, taken = 0; const rnd = (n) => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return (s >> 8) % n; };
    for (let i = 0; i < 20000; i++) { const b = Buffer.from(base[i & 1]), lim = Math.min(b.length, 1400); for (let k = 1 + rnd(3); k > 0; k--) b[rnd(rnd(4) ? lim : b.length)] = rnd(5) ? 32 + rnd(95) : rnd(256);
      try { const c = C.read(new Uint8Array(b)); taken++; if (!Buffer.from(C.write(c)).equals(b)) return false; } catch (e) { if (!e || e.name !== 'PostcardError' || !e.message) { console.error(e && e.stack); return false; } } }
    return taken > 100 && taken < 19000;
  })());
  const own = ['keo-postcard.js', 'keo-picture.js'].map((f) => fs.readFileSync(path.join(SHELL, f), 'utf8').replace(/\/\/.*$/gm, '')).join('\n');
  ok('neither file reaches for the network, a disk, a session or a key (source text: weak)', !/\b(fetch|XMLHttpRequest|WebSocket|indexedDB|localStorage|keoIdentity|signWithDevice|postMessage|document|createElement)\b/.test(own));

  const t0 = process.hrtime.bigint(); for (let i = 0; i < 20; i++) C.read(C.write(big)); const ms = Number(process.hrtime.bigint() - t0) / 20e6;
  console.log('measured (node ' + process.version + ', one machine): the largest card is ' + bigBytes + ' bytes; writing and reading it takes about ' + ms.toFixed(0) + ' ms; ' + sets + ' different starting sets among ' + dids.length + ' made-up people, ' + (100 * lucky / dids.length).toFixed(0) + '% with a legendary stamp');
  console.log((process.exitCode ? 'FAILED' : 'PASSED') + ' ' + passed + ' checks');
})().catch((e) => { console.error('FAIL the test stopped before its end: ' + String(e && e.message).slice(0, 200)); console.error(e && e.stack); process.exit(2); });
