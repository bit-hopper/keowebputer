// THE STUDIO'S STORE IN THE SHELL PAGE, through the real bridge (shell/keo-studio.js over shell.js studio.*), on its real disk, and the postcards page as a world of its own:
//   - signed out, nothing of it can be asked for;
//   - what a hostile world could send (a card with something extra, one too large, a script for a sticker, bytes that are no picture, somebody else's id) is refused in words and changes nothing;
//   - a card and a picture kept, read back equal, and after a reload; nothing of them readable on the disk (with a control);
//   - the page comes back after a reload, as the part that was open; only that page may say which; another world forgets it; signing out does;
//   - a world that is saved holds nothing of the page or of the card;
//   - removing the identity removes its records and leaves another identity's alone.
// The store's own rules are tests/keo-studio-test.js (no browser); the page used by a person is tests/keo-studio-ui-test.js.
// NOT covered: a real authenticator, a headed run, a disk that is full, two tabs at once.
// Usage: [KEO_HEADLESS=1] node keo-studio-wire-test.js <repo root> <package folder> <work dir>
const fs = require('fs'), path = require('path');
const args = require('./args.js')(), { check, until, world, call, go, start, phase } = require('./studio-rig.js');
const pics = require('./vectors/pictures.json').pictures, webp = Object.keys(pics).map((k) => pics[k]).find((p) => p.mime === 'image/webp');
const draft = (o) => Object.assign({ v: 1, to: { name: 'Clara Zanzibar', webid: 'clara@harbour.example' }, title: 'Ferryboat Sunday', message: 'Marzipan for breakfast', town: 'Lisbon, PT', place: '8CCGPR00+', theme: 'cotton', frame: 'gallery', layout: 'single', gutter: 'none',
  photos: [{ art: 'pattern-cobalt', caption: '', x: 50, y: 50, width: 40, scale: 1, rotation: 0, print: 'clean' }], stickers: [], stamp: 'st-compass-air', city: 'LISBOA', ink: 'cobalt' }, o || {});
// bytes cross the bridge as bytes: they are made in the frame from base64
const add = (frame, role, b64) => frame.evaluate(([r, d]) => window.keo.call('studio.add', { role: r, bytes: Uint8Array.from(atob(d), (c) => c.charCodeAt(0)) }, 20000).then((x) => ({ ok: true, r: x }), (e) => ({ ok: false, e: e.message })), [role, b64]);
const open = (frame) => frame.evaluate(() => window.keo.call('studio.open', {}, 20000).then((s) => ({ draft: s.draft, stamps: s.stamps, limits: s.limits, note: s.note, pictures: s.pictures.map((p) => Object.assign({}, p, { bytes: btoa(String.fromCharCode.apply(null, p.bytes)) })) }), (e) => ({ e: e.message })));
const flat = (v) => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((n) => [n, x[n]])) : x);
// what lies on the disk under the Studio's store: the keys, and every readable byte of the records
const disk = (page) => page.evaluate(() => new Promise((done, no) => { const q = indexedDB.open('keo-studio'); q.onerror = () => no(q.error); q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('records')) { db.close(); return done({ keys: [], text: '' }); }
  const st = db.transaction('records').objectStore('records'), k = st.getAllKeys(), v = st.getAll(); v.onsuccess = () => { db.close(); const dec = new TextDecoder('latin1'); done({ keys: k.result, text: v.result.map((r) => Object.keys(r).map((n) => n + dec.decode(r[n])).join('')).join('\n') }); }; }; }));

start(args, {}, async (page, t) => {
  phase('A signed out');
  let w = await world(page, 'gate'), r;
  for (const [op, a] of [['studio.open', {}], ['studio.stamps', {}], ['studio.save', { draft: draft() }], ['studio.add', { role: 'photo', bytes: [1] }], ['studio.remove', { id: 'aaaaaaaaaaaa' }]]) { r = await call(w, op, a); check('signed out, ' + op + ' is refused', !r.ok && /Sign in/.test(r.e), r); }

  phase('B a card and a picture');
  const ben = await page.evaluate(() => window.keoIdentity.create({ label: 'Ben' }));
  w = await go(page, w, { kind: 'enter' }, 'homestar');
  r = await open(w);
  check('a new identity has no card, no pictures, four stamps and the limits', r.draft === null && r.pictures.length === 0 && r.stamps.length === 4 && r.limits.title === 80 && r.note === '', r);
  const st = await call(w, 'studio.stamps'), benStamps = r.stamps;
  check('studio.stamps (what the homestar\'s Gallery asks) gives the four ids that studio.open gives, in the same order, and nothing else: no card, no pictures, no limits', st.ok && flat(st.r) === flat({ stamps: benStamps }) && benStamps.length === 4 && new Set(benStamps).size === 4 && benStamps.every((x) => /^st-[a-z-]+$/.test(x)), st);
  r = await call(w, 'studio.save', { draft: draft() });
  check('a card is kept', r.ok && r.r === true, r);
  r = await add(w, 'photo', webp.data);
  check('a picture is added', r.ok && /^[a-z0-9]{12}$/.test(r.r.id) && r.r.tray === true && r.r.mime === 'image/webp', r);
  const id = r.r.id;
  r = await call(w, 'studio.save', { draft: draft({ photos: [{ own: id, caption: '', x: 50, y: 50, width: 40, scale: 1, rotation: 0, print: 'clean' }] }) });
  const kept = await open(w);
  check('both come back as they were, byte for byte', r.ok && kept.draft.photos[0].own === id && kept.pictures.length === 1 && kept.pictures[0].bytes === webp.data, { r, draft: kept.draft });

  phase('C a hostile world');
  const bad = [['something extra on the card', { draft: Object.assign(draft(), { js: 'x' }) }], ['a title over its limit', { draft: draft({ title: 'a'.repeat(81) }) }], ['a paper that is none', { draft: draft({ theme: '__proto__' }) }], ['no card at all', {}], ['a list', { draft: [] }],
    ['a sticker that is an address', { draft: draft({ stickers: [{ art: 'https://x.example/a.svg', x: 1, y: 1, scale: 1, rotation: 0 }] }) }]];
  for (const [what, a] of bad) { r = await call(w, 'studio.save', a); check('a card with ' + what + ' is refused in words', !r.ok && /^[A-Z].*\.$/.test(r.e), r); }
  r = await add(w, 'photo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>').toString('base64'));
  check('bytes that are no picture are refused', !r.ok && /picture/i.test(r.e), r);
  r = await add(w, 'sound', webp.data);
  check('and a picture that is neither a photo nor a sticker', !r.ok, r);
  r = await call(w, 'studio.remove', { id: ben.did + '/draft' });
  check('something that is not a picture cannot be taken away through remove', !r.ok, r);
  r = await call(w, 'studio.here', { view: 'stamps' });
  check('only the postcards page may say which of its parts is open', !r.ok && /postcards page/.test(r.e), r);
  check('after all that the card and the picture are as they were', flat(await open(w)) === flat(kept));

  phase('D the disk');
  let d = await disk(page);
  const words = /Zanzibar|Ferryboat|Marzipan|harbour|LISBOA|WEBP|image\/webp/;
  check('two records, under the identity', d.keys.length === 2 && d.keys.every((k) => k.startsWith(ben.did + '/')), d.keys);
  check('nothing that was written or added can be read on the disk', d.text.length > webp.data.length / 2 && !words.test(d.text), d.text.length);
  check('CONTROL: the same search finds it in the plain card', words.test(JSON.stringify(kept.draft)) && words.test(Buffer.from(webp.data, 'base64').toString('latin1')));

  phase('E the page, and a reload');
  w = await go(page, w, { kind: 'postcards', view: 'anything else' });
  check('the page opens as a world of its own, on the Studio, with the card that was kept', await w.evaluate(() => window.keo.init.startup.view === 'studio' && document.querySelector('.kps .kpc-title b').textContent === 'Ferryboat Sunday'));
  check('with the picture drawn', await until(() => w.evaluate(() => { const i = document.querySelector('.kps .kpc-frame img'); return !!i && /^blob:/.test(i.src) && i.complete && i.naturalWidth > 0; })));
  await w.locator('.kpp-views [data-tab=stamps]').click();
  await until(() => page.evaluate(() => { const p = window.keoIdentity.place && window.keoIdentity.place(); return p && p.view === 'stamps'; }));
  await page.reload();
  w = await world(page, 'postcards');
  check('a reload comes back to the part that was open', await w.evaluate(() => !!document.querySelector('.kpa') && window.keo.init.startup.view === 'stamps'));

  phase('F a world that is saved');
  const saved = await w.evaluate(() => { const P = lively.identity.PostcardsPage.current; const text = lively.persistence.Serializer.serialize($world); return { page: P.owner === $world, len: text.length, name: /PostcardsPage/.test(text), card: /Ferryboat|Marzipan|Zanzibar/.test(text) }; });
  check('a copy of this world holds neither the page nor anything of the card', saved.page && saved.len > 1000 && !saved.name && !saved.card, saved);

  phase('G another world, signing out');
  w = await go(page, w, { kind: 'homestar' });
  await page.reload();
  w = await world(page, 'homestar');
  check('another world forgets the page: a reload there stays there', !!w);
  w = await go(page, w, { kind: 'postcards', view: 'studio' });
  await w.evaluate(() => { window.keo.call('session.signOut', {}, 20000).catch(() => {}); });
  w = await world(page, 'gate');
  check('signing out leads to the start page, not back to the postcards', !(await page.evaluate(() => window.keoIdentity.sessionWorldKey())));
  r = await page.evaluate(() => window.keoStudio.open().then(() => 'opened', (e) => e.message));
  check('and the Studio cannot be opened any more', /Sign in/.test(r), r);
  r = await page.evaluate(() => window.keoStudio.stamps().then(() => 'answered', (e) => e.message));
  check('nor the stamps asked for (the Gallery\'s question)', /Sign in/.test(r), r);

  phase('H another identity, and removing the first');
  const cleo = await page.evaluate(() => window.keoIdentity.create({ label: 'Cleo' }));
  w = await go(page, w, { kind: 'enter' }, 'homestar');
  r = await open(w);
  check('another identity on this device finds nothing of the first one\'s', r.draft === null && r.pictures.length === 0, r);
  const cleoStamps = await call(w, 'studio.stamps');
  check('and is asked for its own stamps: four ids, the ones its own studio.open gives', cleoStamps.ok && flat(cleoStamps.r) === flat({ stamps: r.stamps }) && r.stamps.length === 4, [cleoStamps, r.stamps]);
  await call(w, 'studio.save', { draft: draft({ title: 'Cleo\'s own' }) });
  check('the disk holds both, each under its own identity', (await disk(page)).keys.filter((k) => k.startsWith(ben.did)).length === 2 && (await disk(page)).keys.length === 3);
  const ask = w.evaluate((did) => window.keo.call('identity.remove', { did }, 20000).then((x) => ({ ok: x }), (e) => ({ e: e.message })), ben.did);
  const yes = await until(async () => { const b = page.locator('button', { hasText: /^Remove/ }).first(); return await b.isVisible() ? b : null; });
  await page.waitForTimeout(700);
  if (yes) await yes.click();
  r = await ask;
  d = await disk(page);
  check('removing an identity takes its card and its pictures, and nobody else\'s', r.ok === true && d.keys.length === 1 && d.keys[0].startsWith(cleo.did), { r, keys: d.keys });
  check('nothing was asked for outside the package', t.asked.length === 0, t.asked);
  check('no error on the page', t.errors.length === 0, t.errors);
});
