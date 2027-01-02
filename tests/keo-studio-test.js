// Node test for keo-studio.js (the card being made and the person's own photos and stickers, kept sealed on this device): no browser, no authenticator. The backend is the in-memory
// one, whose contents the tests inspect as the "disk". The pictures are tests/vectors/pictures.json, written by a real browser's canvas.
// Usage: node keo-studio-test.js
const path = require('path');
const S = require(path.join(__dirname, '..', 'shell', 'keo-studio.js'));
const P = require(path.join(__dirname, '..', 'shell', 'keo-postcard.js'));
const vectors = require('./vectors/pictures.json').pictures;
const subtle = globalThis.crypto.subtle;
let passed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
const refused = async (fn) => { try { await fn(); return null; } catch (e) { return e.name === 'StudioError' ? e.message : 'NOT A REFUSAL: ' + e.stack; } };
const says = (m) => typeof m === 'string' && /^[A-Z].*\.$/.test(m) && !/NOT A REFUSAL/.test(m);
const DID_A = 'did:keo:' + 'a'.repeat(52) + ':' + 'A'.repeat(43), DID_B = 'did:keo:' + 'b'.repeat(52) + ':' + 'B'.repeat(43);
const newKey = () => subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const bytesOf = (k) => new Uint8Array(Buffer.from(vectors[k].data, 'base64'));
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const photo = (o) => Object.assign({ art: 'pattern-cobalt', caption: '', x: 50, y: 50, width: 40, scale: 1, rotation: 0, print: 'clean' }, o || {});
const own = (id, o) => { const p = photo(o); delete p.art; return Object.assign({ own: id }, p); };
const sticker = (o) => Object.assign({ art: 'wax-seal', x: 20, y: 30.5, scale: 1.05, rotation: -8 }, o || {});
const ownSticker = (id) => { const s = sticker(); delete s.art; return Object.assign({ own: id }, s); };
const draft = (o) => Object.assign({ v: 1, to: { name: 'Clara ', webid: 'clara@exam' }, title: 'Ferry', message: 'Hello\n', town: 'Lisbon, PT', place: '8CCGPR00+', theme: 'starlight', frame: 'stars', layout: 'single',
  gutter: 'none', photos: [photo()], stickers: [sticker()], stamp: 'st-compass-air', city: 'LISBOA', ink: 'cobalt' }, o || {});
// a whole webp picture of any size, by rewriting the size the real one states: the reader walks the parts and does not decode
const pngOf = (w, h) => { const zlib = require('zlib'), table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const part = (t, d) => { const l = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', ih), part('IDAT', zlib.deflateSync(Buffer.alloc((w + 1) * h))), part('IEND', Buffer.alloc(0))])); };

(async () => {
  const key = await newKey();
  const mk = (o) => { o = o || {}; const backend = o.backend || S.memoryBackend(); return { backend, st: S.create({ backend, key: o.key || key, did: o.did || DID_A, now: o.now }) }; };
  const keys = (b) => Array.from(b.raw.keys()).map((k) => k.replace(DID_A, 'A').replace(DID_B, 'B'));
  const webps = Object.keys(vectors).filter((k) => vectors[k].mime === 'image/webp'), jpeg = Object.keys(vectors).find((k) => vectors[k].mime === 'image/jpeg');
  ok('the test has a webp and a jpeg to work with', webps.length > 0 && !!jpeg, Object.keys(vectors));
  const webp = webps[0];

  // ================================================================ nothing kept yet
  const A = mk();
  let o = await A.st.open();
  ok('a Studio nobody has used opens with no card, no pictures and nothing to say', o.draft === null && o.pictures.length === 0 && o.note === '', o);
  ok('the stamps are the four the identity starts with', JSON.stringify(o.stamps) === JSON.stringify(P.starterStamps(DID_A)) && o.stamps.length === 4);
  ok('another identity has its own four', JSON.stringify((await mk({ did: DID_B }).st.open()).stamps) === JSON.stringify(P.starterStamps(DID_B)));
  ok('opening writes nothing', keys(A.backend).length === 0);
  // `stamps`: only the ids, for the homestar's Gallery, which must not have to carry the person's photos and stickers to get them
  const st4 = await A.st.stamps();
  ok('`stamps` gives the same four ids as `open`, in the album\'s order, and only ids', Array.isArray(st4) && JSON.stringify(st4) === JSON.stringify(o.stamps) && st4.length === 4 && st4.every((id) => typeof id === 'string' && P.STAMPS.some((s) => s.id === id)), st4);
  ok('another identity gets its own four from `stamps`', JSON.stringify(await mk({ did: DID_B }).st.stamps()) === JSON.stringify(P.starterStamps(DID_B)) && JSON.stringify(await mk({ did: DID_B }).st.stamps()) !== JSON.stringify(st4));
  st4.length = 0;
  ok('what `stamps` gives is a copy: emptying it changes nothing for the next ask', (await A.st.stamps()).length === 4);
  ok('`stamps` writes nothing and reads no record (a store with a backend that fails on every read still answers)', await (async () => { const dead = S.memoryBackend(); for (const f of ['all', 'get', 'put', 'del']) dead[f] = () => Promise.reject(new Error('disk gone')); return (await mk({ backend: dead }).st.stamps()).length === 4; })() && keys(A.backend).length === 0);
  ok('it says what a card is held to: the card format\'s own limits, and how much of their own a person can keep', Object.keys(P.LIMITS).every((k) => o.limits[k] === P.LIMITS[k]) && o.limits.keepPhotos === S.KEEP.photo && o.limits.keepStickers === S.KEEP.sticker && o.limits.photoBytes === S.PHOTO_BYTES && o.limits.photoKept === S.PHOTO_EDGE && Object.keys(o.limits).length === Object.keys(P.LIMITS).length + 4, o.limits);
  o.limits.title = 1;
  ok('and what it says is a copy: changing it changes no limit', P.LIMITS.title === 80 && (await A.st.open()).limits.title === 80);

  // ================================================================ a card kept and read back
  ok('keeping a card answers true', await A.st.save(draft()) === true);
  o = await mk({ backend: A.backend }).st.open();
  ok('a new store over the same disk gives the same card back, half-typed parts and all', JSON.stringify(o.draft) === JSON.stringify(draft()), o.draft);
  ok('one record, under the identity', JSON.stringify(keys(A.backend)) === '["A/draft"]', keys(A.backend));
  const disk = () => Buffer.concat(Array.from(A.backend.raw.values()).map((r) => Buffer.from(r.ct))).toString('latin1');
  ok('nothing written on the card can be read on the disk', !/Ferry|Hello|Lisbon|clara|stars/.test(disk()));
  ok('CONTROL: the same search finds them in the card as plain text', /Ferry/.test(JSON.stringify(draft())) && /clara/.test(JSON.stringify(draft())));
  await A.st.save(draft({ title: 'Tram' }));
  ok('keeping it again replaces it', (await A.st.open()).draft.title === 'Tram' && keys(A.backend).length === 1);
  const c1 = A.backend.raw.get(DID_A + '/draft'); await A.st.save(draft({ title: 'Tram' }));
  ok('the same card is never sealed the same way twice', !same(c1.ct, A.backend.raw.get(DID_A + '/draft').ct) && !same(c1.iv, A.backend.raw.get(DID_A + '/draft').iv));
  ok('forgetting it leaves nothing', await A.st.save(null) === true && keys(A.backend).length === 0 && (await A.st.open()).draft === null);

  // ================================================================ every layout, and what a card may hold
  for (const layout of P.LAYOUTS) {
    const n = P.framesIn(layout) || 2;
    ok('layout ' + layout + ' takes its number of photos', (await refused(async () => S.cleanDraft(draft({ layout, photos: Array.from({ length: n }, () => photo()) })))) === null);
    if (layout !== 'scrapbook') for (const k of [n - 1, n + 1]) ok('and not ' + k, says(await refused(async () => S.cleanDraft(draft({ layout, photos: Array.from({ length: k }, () => photo()) })))));
  }
  const bad = {
    'nothing': null, 'a text': 'card', 'a list': [draft()], 'another version': draft({ v: 2 }), 'an extra member': draft({ gallery: true }), 'a missing member': (() => { const d = draft(); delete d.town; return d; })(),
    'a recipient that is a text': draft({ to: 'clara' }), 'a recipient with more in it': draft({ to: { name: '', webid: '', did: 'x' } }), 'a title too long': draft({ title: 'x'.repeat(81) }), 'a message too long': draft({ message: 'x'.repeat(1001) }),
    'a town too long': draft({ town: 'x'.repeat(61) }), 'a city too long': draft({ city: 'x'.repeat(41) }), 'a name too long': draft({ to: { name: 'x'.repeat(65), webid: '' } }), 'a webID too long': draft({ to: { name: '', webid: 'x'.repeat(301) } }),
    'a title that is a number': draft({ title: 7 }), 'a location finer than the square': draft({ place: '8CCGPR47+GX' }), 'a location one step finer': draft({ place: '8CCGPVC6+' }), 'a location that is text': draft({ place: 'Lisbon' }), 'a location left undefined': draft({ place: undefined }),
    'a paper that is not one': draft({ theme: 'gold' }), 'a border that is not one': draft({ frame: 'gold' }), 'a layout that is not one': draft({ layout: 'five' }), 'a spacing that is not one': draft({ gutter: 'huge' }),
    'a stamp that is not one': draft({ stamp: 'st-none' }), 'an ink that is a colour': draft({ ink: '#1D4ED8' }), 'photos that are not a list': draft({ photos: {} }), 'seven scrapbook photos': draft({ layout: 'scrapbook', photos: Array.from({ length: 7 }, () => photo()) }),
    'an empty scrapbook': draft({ layout: 'scrapbook', photos: [] }), 'twenty-five stickers': draft({ stickers: Array.from({ length: 25 }, () => sticker()) }), 'a sticker that is not one': draft({ stickers: [sticker({ art: 'rocket' })] }),
    'a sticker with an address': draft({ stickers: [Object.assign(sticker(), { src: 'https://x.example/a.png' })] }), 'a photo with an address': draft({ photos: [Object.assign(photo(), { src: 'https://x.example/a.png' })] }),
    'a photo that is both': draft({ photos: [Object.assign(photo(), { own: 'abcdefghijkl' })] }), 'a picture by a wrong name': draft({ photos: [own('../draft')] }), 'a picture that is a number': draft({ photos: [own(7)] }),
    'a place that is not a number': draft({ stickers: [sticker({ x: NaN })] }), 'a place off the card': draft({ stickers: [sticker({ x: 101 })] }), 'a place that is text': draft({ stickers: [sticker({ y: '5' })] }),
    'a size of nothing': draft({ stickers: [sticker({ scale: 0 })] }), 'a photo of no size': draft({ photos: [photo({ scale: 0 })] }), 'a photo of any size': draft({ photos: [photo({ scale: 3.1 })] }), 'a turn past a half': draft({ photos: [photo({ rotation: 181 })] }), 'a print that is not one': draft({ photos: [photo({ print: 'gold' })] }),
    'a caption too long': draft({ photos: [photo({ caption: 'x'.repeat(81) })] }), 'a width of nothing': draft({ photos: [photo({ width: 0 })] }), 'a photo that is nothing': draft({ photos: [null] }), 'a sticker that is a text': draft({ stickers: ['wax-seal'] })
  };
  await A.st.save(draft());
  const before = A.backend.raw.get(DID_A + '/draft');
  for (const k of Object.keys(bad)) { if (bad[k] === null) continue; const m = await refused(() => A.st.save(bad[k])); ok('refused, in a sentence: ' + k, says(m), String(m)); }
  ok('none of them changed what was kept', A.backend.raw.get(DID_A + '/draft') === before);
  ok('a card at its longest is kept', (await refused(() => A.st.save(draft({ title: 'x'.repeat(80), message: 'x'.repeat(1000), town: 'x'.repeat(60), city: 'x'.repeat(40), to: { name: 'x'.repeat(64), webid: 'x'.repeat(300) }, photos: [photo({ caption: 'x'.repeat(80) })],
    stickers: Array.from({ length: 24 }, () => sticker()) })))) === null);
  const given = draft(), kept = S.cleanDraft(given); given.photos[0].x = 1; given.to.name = 'Z';
  ok('what is kept is a copy, not the object it was given', kept.photos[0].x === 50 && kept.to.name === 'Clara ');

  // ================================================================ pictures of the person's own
  const B = mk({ now: () => 1000 });
  const s1 = await B.st.add('sticker', bytesOf(webp)), p1 = await B.st.add('photo', bytesOf(jpeg)), p2 = await B.st.add('photo', bytesOf(webp));
  ok('adding one answers its name, kind and size and not its bytes', /^[a-z0-9]{12}$/.test(s1.id) && s1.role === 'sticker' && s1.mime === 'image/webp' && s1.w === vectors[webp].w && s1.h === vectors[webp].h && !('bytes' in s1), s1);
  o = await mk({ backend: B.backend }).st.open();
  const find = (x) => o.pictures.find((p) => p.id === x.id);
  ok('they come back byte for byte, in the tray they were added to', same(find(s1).bytes, bytesOf(webp)) && same(find(p1).bytes, bytesOf(jpeg)) && find(p1).role === 'photo' && find(s1).role === 'sticker' && o.pictures.every((p) => p.tray === true), o.pictures.length);
  ok('in the order they were added, also when the clock stands still', o.pictures.filter((p) => p.role === 'photo').map((p) => p.id).join() === [p1.id, p2.id].join());
  let clock = 9000; const back = mk({ now: () => (clock -= 1000) }), inTurn = [];
  for (let i = 0; i < 6; i++) inTurn.push((await back.st.add('photo', bytesOf(webp))).id);
  ok('and when the clock runs backwards', (await back.st.open()).pictures.map((p) => p.id).join() === inTurn.join());
  ok('a picture on the disk is not readable', !Buffer.from(B.backend.raw.get(DID_A + '/pic/' + p1.id).ct).includes(Buffer.from(bytesOf(jpeg).subarray(0, 24))) && Buffer.from(bytesOf(jpeg)).includes(Buffer.from(bytesOf(jpeg).subarray(0, 24))));

  const badPic = [['photo', new Uint8Array(0)], ['photo', enc('not a picture at all')], ['photo', Array.from(bytesOf(jpeg))], ['photo', null], ['photo', bytesOf(jpeg).subarray(0, 200)], ['sticker', bytesOf(jpeg)], ['stamp', bytesOf(webp)], [undefined, bytesOf(webp)],
    ['photo', new Uint8Array(Buffer.concat([Buffer.from(bytesOf(jpeg)), Buffer.from('tail')]))], ['sticker', pngOf(321, 10)], ['photo', pngOf(2401, 4)], ['photo', pngOf(4, 2401)]];
  const n0 = B.backend.raw.size;
  for (const [role, b] of badPic) { const m = await refused(() => B.st.add(role, b)); ok('refused, in a sentence: a ' + role + ' of ' + (b && b.length) + ' bytes', says(m), String(m)); }
  const heavy = (n) => { const b = Buffer.from(pngOf(8, 8)), z = Buffer.alloc(n - b.length - 12), head = Buffer.alloc(8); head.writeUInt32BE(z.length); head.write('IDAT', 4); return new Uint8Array(Buffer.concat([b.subarray(0, b.length - 12), head, z, Buffer.alloc(4), b.subarray(b.length - 12)])); };
  ok('a photo one byte over the limit is refused', says(await refused(() => B.st.add('photo', heavy(S.PHOTO_BYTES + 1)))));
  ok('a sticker one byte over the limit is refused', says(await refused(() => B.st.add('sticker', heavy(P.LIMITS.stickerBytes + 1)))));
  ok('nothing was written for any of them', B.backend.raw.size === n0);
  const big = await B.st.add('photo', heavy(S.PHOTO_BYTES)), edge = await B.st.add('sticker', pngOf(320, 320)), full = await B.st.add('sticker', heavy(P.LIMITS.stickerBytes));
  ok('at the limits they are kept', !!big.id && !!edge.id && !!full.id);

  // ================================================================ how many
  const C = mk(); const ids = [];
  for (let i = 0; i < S.KEEP.sticker; i++) ids.push((await C.st.add('sticker', bytesOf(webp))).id);
  ok('the same picture may be added twice and each has its own name', new Set(ids).size === S.KEEP.sticker);
  ok('one sticker more than a tray holds is refused', /12 stickers/.test(await refused(() => C.st.add('sticker', bytesOf(webp)))));
  ok('a photo still fits: the two trays are counted apart', (await refused(() => C.st.add('photo', bytesOf(webp)))) === null);
  await C.st.remove(ids[3]);
  ok('with one taken away there is room again', !!(await C.st.add('sticker', bytesOf(webp))).id);

  await C.st.save(draft({ stickers: [ownSticker(ids[0])] }));
  ok('one taken away that stays on the card leaves room in the tray too', await C.st.remove(ids[0]) === true && (await refused(() => C.st.add('sticker', bytesOf(webp)))) === null && (await C.st.open()).pictures.filter((p) => p.role === 'sticker' && p.tray).length === S.KEEP.sticker);

  // ================================================================ taking one away
  const D = mk(); const a = (await D.st.add('photo', bytesOf(jpeg))).id, b = (await D.st.add('photo', bytesOf(webp))).id, c = (await D.st.add('sticker', bytesOf(webp))).id;
  await D.st.save(draft({ layout: 'split-2', photos: [own(a), photo()], stickers: [ownSticker(c)] }));
  ok('one that is not on the card is deleted at once', await D.st.remove(b) === false && !keys(D.backend).some((k) => k.includes(b)));
  ok('one that is on the card leaves the tray and stays on the card', await D.st.remove(a) === true && (await D.st.open()).pictures.find((p) => p.id === a).tray === false && same((await D.st.open()).pictures.find((p) => p.id === a).bytes, bytesOf(jpeg)));
  await D.st.save(draft({ layout: 'split-2', photos: [own(a), photo()], stickers: [] }));
  ok('a sticker taken off the card stays in the tray', (await D.st.open()).pictures.some((p) => p.id === c && p.tray));
  ok('and the photo that is still on the card is still there', !!(await D.st.open()).pictures.find((p) => p.id === a));
  await D.st.save(draft());
  ok('once the photo is off the card too, it is gone', !keys(D.backend).some((k) => k.includes(a)) && keys(D.backend).length === 2, keys(D.backend));
  await D.st.save(draft({ stickers: [ownSticker(c)] }));
  ok('a sticker that is on the card leaves the tray and stays on the card too', await D.st.remove(c) === true && (await D.st.open()).pictures.find((p) => p.id === c).tray === false);
  await D.st.save(null);
  ok('forgetting the card takes what only it held', keys(D.backend).length === 0, keys(D.backend));
  ok('taking away what is not there is no error', await D.st.remove(c) === false);
  for (const x of ['', 'draft', '../draft', null, 5, a + '/']) ok('a wrong name is refused: ' + String(x), says(await refused(() => D.st.remove(x))));

  // ================================================================ records moved, changed, or of somebody else
  const E = mk(); const e1 = (await E.st.add('photo', bytesOf(jpeg))).id, e2 = (await E.st.add('photo', bytesOf(webp))).id; await E.st.save(draft());
  const F = S.memoryBackend(); E.backend.raw.forEach((rec, k) => F.raw.set(k.replace(DID_A, DID_B), rec));
  o = await mk({ backend: F, did: DID_B }).st.open();
  ok('records moved to another identity open as nothing, and it is said', o.draft === null && o.pictures.length === 0 && says(o.note), o);
  ok('another key reads nothing of them', (await mk({ backend: E.backend, key: await newKey() }).st.open()).pictures.length === 0);
  const swap = E.backend.raw.get(DID_A + '/pic/' + e1); E.backend.raw.set(DID_A + '/pic/' + e1, E.backend.raw.get(DID_A + '/pic/' + e2));
  o = await E.st.open();
  ok('one picture put in the place of another is not shown, the rest is, and it is said', o.pictures.length === 1 && o.pictures[0].id === e2 && o.draft !== null && /picture/.test(o.note), o.note);
  E.backend.raw.set(DID_A + '/pic/' + e1, swap);
  const cut = E.backend.raw.get(DID_A + '/draft'); cut.ct[5] ^= 1;
  o = await E.st.open();
  ok('a changed card is not shown, the pictures are, and it is said', o.draft === null && o.pictures.length === 2 && /card/.test(o.note), o.note);
  ok('and a new one can be kept over it', await E.st.save(draft({ title: 'New' })) === true && (await E.st.open()).draft.title === 'New' && (await E.st.open()).note === '');
  // sealed rightly, but not a card: what was kept is checked when it is read too
  const at = DID_A + '/draft', iv = crypto.getRandomValues(new Uint8Array(12)), sealed = async (v) => E.backend.raw.set(at, { iv, ct: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc('keo-studio\n' + at) }, key, enc(JSON.stringify(v)))) });
  await sealed(draft({ title: 'by hand' }));
  ok('CONTROL: a card sealed by hand is read', (await E.st.open()).draft.title === 'by hand');
  await sealed(draft({ theme: 'gold' })); o = await E.st.open();
  ok('what was sealed rightly and is no card is not shown, and it is said', o.draft === null && /card/.test(o.note), o);
  const both = S.memoryBackend(), sa = mk({ backend: both }).st, sb = mk({ backend: both, did: DID_B }).st;
  await sa.save(draft({ title: 'mine' })); await sb.save(draft({ title: 'theirs' })); await sb.add('photo', bytesOf(webp));
  ok('two identities on one disk see only their own', (await sa.open()).draft.title === 'mine' && (await sa.open()).pictures.length === 0 && (await sb.open()).pictures.length === 1);

  // ================================================================ at the same time
  const G = mk();
  await Promise.all(Array.from({ length: 20 }, (_, i) => G.st.save(draft({ title: 't' + i }))).concat(Array.from({ length: 14 }, () => G.st.add('photo', bytesOf(webp)).catch(() => null))));
  o = await G.st.open();
  ok('many at once: the last card wins and no tray is overfilled', o.draft.title === 't19' && o.pictures.length === S.KEEP.photo, [o.draft.title, o.pictures.length]);
  const slow = S.memoryBackend(), put = slow.put; slow.put = () => Promise.reject(new Error('disk full'));
  const H = mk({ backend: slow }).st; let m = null; try { await H.save(draft()); } catch (e) { m = e.message; }
  slow.put = put;
  ok('a write that fails is told, and the next one is made', m === 'disk full' && await H.save(draft()) === true);
  for (const x of [{}, { backend: S.memoryBackend(), key }, { backend: S.memoryBackend(), did: DID_A }, { backend: S.memoryBackend(), key, did: 'did:keo:a/b' }]) ok('a store is not made without all it needs', says(await refused(async () => S.create(x))));

  console.log(process.exitCode ? 'SOME CHECKS FAILED (' + passed + ' passed)' : 'ALL PASSED: ' + passed);
  function enc(s) { return new TextEncoder().encode(s); }
})().catch((e) => { console.error('FAIL the test stopped: ' + e.stack); process.exitCode = 1; });
