// Node test for shell/keo-picture.js (what a small picture's bytes say it is, and making one fit): no browser. The pictures are of two sorts: five small drawings a
// browser's canvas wrote (tests/vectors/pictures.json), and files put together here part by part, so that one part at a time can be added, cut or changed. The
// png ones are also checked against node's own zlib (they are whole pictures); the hand-made jpeg and webp ones have the right parts and a made-up content.
// Usage: node tests/keo-picture-test.js
const path = require('path');
const zlib = require('zlib');
const P = require(path.join(__dirname, '..', 'shell', 'keo-picture.js'));
const REAL = require('./vectors/pictures.json').pictures;
let passed = 0;
const ok = (name, cond, extra) => {
  if (typeof cond === 'function') { try { cond = cond(); } catch (e) { cond = false; extra = 'threw ' + (e && e.stack); } }        // a throw is this check's failure, not the test's end
  if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 400) : '')); process.exitCode = 1; return; }
  passed++;
};
// The code a call refuses with, or null when it did not refuse; any other kind of error is reported as itself and never counts as a refusal.
const code = (fn) => { try { fn(); return null; } catch (e) { return e && e.name === 'PictureError' ? e.code : 'WRONG KIND OF ERROR: ' + (e && e.stack || e); } };
const refuses = (name, bytes, want) => { const c = code(() => P.read(bytes)); ok(name, c === want, 'said: ' + c); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const u8 = (...p) => new Uint8Array(Buffer.concat(p.map((x) => typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x))));
const be32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255], le32 = (n) => be32(n).reverse(), le24 = (n) => le32(n).slice(0, 3);

// ---- files put together by hand -------------------------------------------------------------------------------------------------------------------
const crc = (b) => { let c, r = 0xffffffff; for (const x of b) { c = (r ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; r = c ^ (r >>> 8); } return (r ^ 0xffffffff) >>> 0; };
const pngPart = (name, body) => u8(be32(body.length), name, body, be32(crc(u8(name, body))));
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ihdr = (w, h) => pngPart('IHDR', u8(be32(w), be32(h), [8, 6, 0, 0, 0]));
const idat = (w, h) => pngPart('IDAT', zlib.deflateSync(Buffer.alloc((w * 4 + 1) * h)));
const IEND = pngPart('IEND', []);
const png = (w, h, before = [], after = []) => u8(PNG_SIG, ihdr(w, h), ...before, idat(w, h), ...after, IEND);

const riff = (...parts) => { const body = u8(...parts); return u8('RIFF', le32(body.length + 4), 'WEBP', body); };
const webpPart = (name, body) => u8(name, le32(body.length), body, body.length & 1 ? [0] : []);
const vp8 = (w, h, n = 20) => webpPart('VP8 ', u8([0x10, 0, 0, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8], Buffer.alloc(n, 5)));
const vp8l = (w, h) => webpPart('VP8L', u8([0x2f], le32(((w - 1) | ((h - 1) << 14)) >>> 0), Buffer.alloc(9, 3)));
const vp8x = (w, h, flags = 0) => webpPart('VP8X', u8([flags, 0, 0, 0], le24(w - 1), le24(h - 1)));

const seg = (m, body) => u8([0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255], body);
const JFIF = seg(0xe0, u8('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const sof = (w, h, m = 0xc0) => seg(m, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
const SCAN = u8(seg(0xda, [1, 1, 0, 0, 63, 0]), [0x12, 0xff, 0x00, 0x34, 0xff, 0xd3, 0x56]);       // data with a stuffed ff and a mark inside it
const jpeg = (w, h, extra = [], end = []) => u8([0xff, 0xd8], JFIF, ...extra, seg(0xdb, Buffer.alloc(65)), sof(w, h), seg(0xc4, Buffer.alloc(20)), SCAN, [0xff, 0xd9], ...end);

(async () => {
  // ================================================================ what a browser's canvas writes is taken, and read right
  for (const k of Object.keys(REAL)) {
    const r = REAL[k], b = new Uint8Array(Buffer.from(r.data, 'base64'));
    ok('a canvas\'s own ' + k + ' is read, with its kind and its size', () => same(P.read(b), { mime: r.mime, w: r.w, h: r.h }));
    ok('the same ' + k + ' cut short anywhere is refused', (() => { for (let n = 0; n < b.length; n++) { const c = code(() => P.read(b.slice(0, n))); if (c !== 'damaged' && c !== 'kind') return false; } return true; })());
    refuses('the same ' + k + ' with a byte after its end is refused', u8(b, [0]), 'extra');
  }
  ok('the samples hold both ways a webp writes a picture, and a colour profile in each jpeg and webp', /VP8L/.test(Buffer.from(REAL.webpLossless.data, 'base64').toString('latin1')) && /VP8 /.test(Buffer.from(REAL.webp.data, 'base64').toString('latin1'))
    && /ICC_PROFILE/.test(Buffer.from(REAL.jpeg.data, 'base64').toString('latin1')) && /ICCP/.test(Buffer.from(REAL.webp.data, 'base64').toString('latin1')));

  // ================================================================ the hand-made ones, at sizes that use every byte of the size
  for (const [w, h] of [[1, 1], [300, 200], [1200, 800], [4097, 259]]) {
    ok('a png of ' + w + ' x ' + h, () => same(P.read(png(w, h)), { mime: 'image/png', w, h }));
    ok('a webp of ' + w + ' x ' + h + ', plain, with a top part, and the lossless kind', () => [riff(vp8(w, h)), riff(vp8x(w, h), vp8(w, h)), riff(vp8l(w, h)), riff(vp8x(w, h, 16), webpPart('ALPH', [1, 2, 3]), vp8(w, h))].every((b) => same(P.read(b), { mime: 'image/webp', w, h })));
    ok('a jpeg of ' + w + ' x ' + h, () => same(P.read(jpeg(w, h)), { mime: 'image/jpeg', w, h }));
  }
  ok('a huge size written in a tiny file is read as what it says, so the caller can refuse it', same(P.read(u8(PNG_SIG, ihdr(60000, 70000), pngPart('IDAT', [1]), IEND)), { mime: 'image/png', w: 60000, h: 70000 }));
  ok('a jpeg written in several passes is read', () => { const b = u8([0xff, 0xd8], JFIF, sof(64, 48, 0xc2), SCAN, seg(0xc4, Buffer.alloc(20)), SCAN, [0xff, 0xd9]); return same(P.read(b), { mime: 'image/jpeg', w: 64, h: 48 }); });

  // ================================================================ nothing besides the picture
  refuses('a jpeg with camera data is refused', jpeg(9, 9, [seg(0xe1, u8('Exif\0\0', Buffer.alloc(30)))]), 'extra');
  refuses('a jpeg with an editing history is refused', jpeg(9, 9, [seg(0xe1, u8('<history/>'))]), 'extra');
  refuses('a jpeg with press data is refused', jpeg(9, 9, [seg(0xed, u8('press data'))]), 'extra');
  refuses('a jpeg with a comment is refused', jpeg(9, 9, [seg(0xfe, u8('hello'))]), 'extra');
  refuses('a jpeg with any other part of an application is refused', jpeg(9, 9, [seg(0xe5, u8('x'))]), 'extra');
  refuses('a jpeg with a thumbnail in its header is refused', jpeg(9, 9, [seg(0xe0, u8('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 1, 1], [1, 2, 3]))]), 'extra');
  refuses('a jpeg whose header says something else is refused', jpeg(9, 9, [seg(0xe0, u8('JFXX\0', Buffer.alloc(9)))]), 'extra');
  refuses('a jpeg with a list of more pictures (where a profile would be) is refused', jpeg(9, 9, [seg(0xe2, u8('MPF\0', Buffer.alloc(40)))]), 'extra');
  ok('a jpeg with a colour profile is taken', code(() => P.read(jpeg(9, 9, [seg(0xe2, u8('ICC_PROFILE\0', Buffer.alloc(500)))]))) === null);
  refuses('a jpeg with a colour profile larger than one is refused', jpeg(9, 9, [seg(0xe2, u8('ICC_PROFILE\0', Buffer.alloc(P.PROFILE_MAX)))]), 'extra');
  ok('a jpeg that says how its colours are written is taken', code(() => P.read(jpeg(9, 9, [seg(0xee, u8('Adobe', Buffer.alloc(7)))]))) === null);
  refuses('that part grown longer is refused', jpeg(9, 9, [seg(0xee, u8('Adobe', Buffer.alloc(70)))]), 'extra');
  refuses('a jpeg with something after its end is refused', jpeg(9, 9, [], [jpeg(9, 9)]), 'extra');
  for (const n of ['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'abCD']) refuses('a png with a ' + n + ' part is refused', png(9, 9, [pngPart(n, u8('Comment\0hi'))]), 'extra');
  refuses('also when it comes after the picture', png(9, 9, [], [pngPart('tEXt', u8('Comment\0hi'))]), 'extra');
  ok('a png with a colour profile is taken', code(() => P.read(png(9, 9, [pngPart('iCCP', Buffer.alloc(300))]))) === null);
  refuses('a png with a colour profile larger than one is refused', png(9, 9, [pngPart('iCCP', Buffer.alloc(P.PROFILE_MAX + 1))]), 'extra');
  refuses('a webp with camera data is refused', riff(vp8x(9, 9, 8), vp8(9, 9), webpPart('EXIF', Buffer.alloc(20))), 'extra');
  refuses('a webp with an editing history is refused', riff(vp8x(9, 9, 4), vp8(9, 9), webpPart('XMP ', Buffer.alloc(20))), 'extra');
  refuses('a webp with a part nobody knows is refused', riff(vp8x(9, 9), vp8(9, 9), webpPart('junk', Buffer.alloc(3))), 'extra');
  refuses('a webp with two pictures is refused', riff(vp8x(9, 9), vp8(9, 9), vp8(9, 9)), 'extra');
  refuses('a webp with a colour profile larger than one is refused', riff(vp8x(9, 9, 32), webpPart('ICCP', Buffer.alloc(P.PROFILE_MAX + 1)), vp8(9, 9)), 'extra');

  // ================================================================ a still picture
  refuses('a moving png is refused', png(9, 9, [pngPart('acTL', Buffer.alloc(8))]), 'moving');
  refuses('a webp that says it moves is refused', riff(vp8x(9, 9, 2), vp8(9, 9)), 'moving');
  refuses('a webp with the parts of a moving one is refused though it does not say so', riff(vp8x(9, 9), webpPart('ANIM', Buffer.alloc(6)), vp8(9, 9)), 'moving');

  // ================================================================ whole and in order
  refuses('a png whose first part is not its size', u8(PNG_SIG, idat(9, 9), IEND), 'damaged');
  refuses('a png with two sizes', png(9, 9, [ihdr(5, 5)]), 'damaged');
  refuses('a png with no picture in it', u8(PNG_SIG, ihdr(9, 9), IEND), 'damaged');
  refuses('a png whose part is longer than the file', u8(PNG_SIG, ihdr(9, 9), be32(0xfffffff0), 'IDAT', [1, 2, 3, 4, 5, 6]), 'damaged');
  refuses('a png with a size of nothing', png(0, 9), 'damaged');
  refuses('a webp whose top says another size than its picture', riff(vp8x(10, 9), vp8(9, 9)), 'damaged');
  refuses('a webp with no picture in it', riff(vp8x(9, 9)), 'damaged');
  refuses('a webp whose top part comes second', riff(vp8(9, 9), vp8x(9, 9)), 'damaged');
  refuses('a webp whose picture does not begin like one', riff(webpPart('VP8 ', Buffer.alloc(20))), 'damaged');
  refuses('also when what stands where its size would be is a size', riff(webpPart('VP8 ', Buffer.alloc(20, 7))), 'damaged');
  refuses('a webp that says it is longer than it is, though its parts are whole', (() => { const b = riff(vp8(9, 9)); b[4] += 2; return b; })(), 'damaged');
  refuses('a lossless webp whose picture does not begin like one', riff(webpPart('VP8L', Buffer.alloc(20))), 'damaged');
  refuses('a webp whose part is longer than the file', riff('VP8 ', le32(999), Buffer.alloc(12)), 'damaged');
  refuses('also when it begins like a picture with a size', (() => { const b = riff(vp8(9, 9)); b[16] = 200; return b; })(), 'damaged');
  refuses('a webp of height nothing', riff(vp8(9, 0)), 'damaged');
  refuses('a jpeg with no size before its picture', u8([0xff, 0xd8], JFIF, SCAN, [0xff, 0xd9]), 'damaged');
  refuses('a jpeg with two sizes', jpeg(9, 9, [sof(5, 5)]), 'damaged');
  refuses('a jpeg with no picture in it', u8([0xff, 0xd8], JFIF, sof(9, 9), [0xff, 0xd9]), 'damaged');
  refuses('a jpeg written in a way a browser does not draw', u8([0xff, 0xd8], JFIF, sof(9, 9, 0xc3), SCAN, [0xff, 0xd9]), 'damaged');
  refuses('a jpeg with a part of no length', u8([0xff, 0xd8], [0xff, 0xdb, 0, 1], sof(9, 9), SCAN, [0xff, 0xd9]), 'damaged');
  refuses('a jpeg with something between its parts', u8([0xff, 0xd8], JFIF, [0x00], sof(9, 9), SCAN, [0xff, 0xd9]), 'damaged');

  // ================================================================ other kinds of file, and things that are not bytes
  refuses('a drawing in text (svg) is refused', u8('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'kind');
  refuses('a gif is refused', u8('GIF89a', Buffer.alloc(40)), 'kind');
  refuses('a sound in the same wrapping as a webp is refused', u8('RIFF', le32(40), 'WAVE', Buffer.alloc(36)), 'kind');
  refuses('nothing at all is refused', new Uint8Array(0), 'kind');
  for (const [n, v] of [['text', 'x'], ['a list', [1, 2]], ['nothing', null], ['an ArrayBuffer', new ArrayBuffer(9)]]) refuses(n + ' is not bytes', v, 'bytes');
  ok('whatever bytes come, the answer is a picture or a refusal in words (20,000 damaged files)', (() => {
    const base = [jpeg(64, 48), png(20, 9), riff(vp8x(40, 30), webpPart('ALPH', [1, 2, 3]), vp8(40, 30)), riff(vp8l(40, 30))].concat(Object.values(REAL).map((r) => u8(Buffer.from(r.data, 'base64')))); let s = 11, bad = null;
    const rnd = (n) => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return (s >> 8) % n; };
    for (let i = 0; i < 20000 && !bad; i++) { const b = u8(base[i % base.length]); for (let k = rnd(4) + 1; k > 0; k--) b[rnd(rnd(2) ? b.length : Math.min(60, b.length))] = rnd(256); const c = code(() => { const r = P.read(b); if (!(r.w >= 1 && r.h >= 1 && r.mime)) throw new Error('read as ' + JSON.stringify(r)); }); if (c && /^WRONG/.test(c)) bad = c; }
    if (bad) console.error(bad); return !bad;
  })());

  // ================================================================ cutting to a shape
  ok('a wide picture cut square is cut from its middle', same(P.cut(1000, 400, 1), { x: 300, y: 0, w: 400, h: 400 }));
  ok('a tall one cut wide keeps its full width', same(P.cut(600, 1000, 1.5), { x: 0, y: 300, w: 600, h: 400 }));
  ok('one that has the shape already is not cut', same(P.cut(1200, 800, 1.5), { x: 0, y: 0, w: 1200, h: 800 }));
  ok('a cut never leaves the picture and is never nothing', (() => { for (const [w, h] of [[1, 1], [1, 5000], [5000, 1], [7, 3], [4032, 3024]]) for (const r of [0.3, 0.5, 2 / 3, 1, 4 / 3, 1.5, 3]) { const c = P.cut(w, h, r); if (!(c.x >= 0 && c.y >= 0 && c.w >= 1 && c.h >= 1 && c.x + c.w <= w && c.y + c.h <= h)) return false; } return true; })());

  // ================================================================ making one fit: a stand-in for the canvas whose files weigh what the test says
  const files = { 'image/webp': (w, h, n) => riff(vp8(w, h, Math.max(0, n - 30))), 'image/jpeg': (w, h) => jpeg(w, h), 'image/png': (w, h) => png(w, h) };
  const canvas = (weigh, writes = ['image/webp', 'image/jpeg', 'image/png']) => { const asked = []; const f = async (want, w, h, mime, q) => { asked.push([w, h, mime, q]); const m = writes.includes(mime) ? mime : 'image/png'; return files[m](w, h, weigh(w, h, q)); }; f.asked = asked; return f; };
  const said = async (p) => { try { await p; return null; } catch (e) { return e && e.name === 'PictureError' ? e.code : 'WRONG KIND: ' + (e && e.stack); } };
  const want = { w: 800, h: 600 };
  let c = canvas(() => 5000), r = await P.squeeze(c, want, 10000, ['image/webp', 'image/jpeg']);
  ok('a picture that fits at once is made once, at the finest quality and the size asked for', c.asked.length === 1 && r.w === 800 && r.h === 600 && r.quality === 0.82 && r.mime === 'image/webp' && same(P.read(r.bytes), { mime: 'image/webp', w: 800, h: 600 }), c.asked);
  c = canvas((w, h, q) => 20000 * q); r = await P.squeeze(c, want, 12000, ['image/webp']);
  ok('one that is too heavy has its quality lowered first, no further than needed', r.quality === 0.58 && r.w === 800 && c.asked.map((a) => a[3]).join() === '0.82,0.74,0.66,0.58' && r.bytes.length <= 12000, [r.quality, c.asked]);
  c = canvas((w, h, q) => w * h * q * 0.1); r = await P.squeeze(c, want, 12000, ['image/webp']);
  ok('then its size, keeping its shape, until it fits', r.w < 800 && Math.abs(r.w / r.h - 800 / 600) < 0.01 && r.bytes.length <= 12000, [r.w, r.h, r.quality]);
  ok('exactly the limit is enough, one byte more is not', await (async () => { const n = (await P.squeeze(canvas(() => 5000), want, 1e6, ['image/webp'])).bytes.length; const a = canvas(() => 5000), b = canvas((w) => w === 800 ? 5001 : 400); await P.squeeze(a, want, n, ['image/webp']); const s = await P.squeeze(b, want, n, ['image/webp']); return a.asked.length === 1 && s.w < 800; })());
  c = canvas(() => 50000);
  ok('one that never fits is given up in words, before it is too small to look at', await said(P.squeeze(c, want, 1000, ['image/webp'])) === 'small' && c.asked.every((a) => Math.max(a[0], a[1]) >= P.MIN_EDGE) && c.asked.length < 60, c.asked.length);
  ok('a picture that starts out small is still tried at its own size', (await P.squeeze(canvas(() => 100), { w: 40, h: 20 }, 1000, ['image/webp'])).w === 40);
  c = canvas(() => 900, ['image/jpeg']); r = await P.squeeze(c, want, 1e6, ['image/webp', 'image/jpeg']);
  ok('a browser that cannot write a webp (and quietly writes a png) gets a jpeg', r.mime === 'image/jpeg' && c.asked.map((a) => a[2]).join() === 'image/webp,image/jpeg');
  ok('one that can write neither is told so', await said(P.squeeze(canvas(() => 900, []), want, 1e6, ['image/webp', 'image/jpeg'])) === 'encoder');
  c = canvas(() => 900, ['image/png']); r = await P.squeeze(c, { w: 400, h: 400 }, png(400, 400).length - 1, ['image/webp', 'image/png']);
  ok('a png that is too heavy is made smaller at once, for it has no quality to lower', r.mime === 'image/png' && r.w < 400 && c.asked.filter((a) => a[0] === 400).length === 2 && new Set(c.asked.slice(1).map((a) => a[0])).size === c.asked.length - 1, c.asked);
  ok('a drawing that came out at another size is refused', await said(P.squeeze(async (wa, w, h) => files['image/webp'](w + 1, h, 90), want, 1e6, ['image/webp'])) === 'encoder');
  ok('a drawing that carries something besides the picture is refused', await said(P.squeeze(async (wa, w, h) => jpeg(w, h, [seg(0xfe, u8('hi'))]), want, 1e6, ['image/jpeg'])) === 'extra');

  console.log((process.exitCode ? 'FAILED' : 'PASSED') + ' ' + passed + ' checks');
})().catch((e) => { console.error('FAIL the test stopped before its end: ' + String(e && e.message).slice(0, 200)); console.error(e && e.stack); process.exit(2); });
