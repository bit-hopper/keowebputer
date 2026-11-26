// Node test for keo-badges.js (the identity's own badge row, kept sealed on this device): no browser, no authenticator. The backend is the
// in-memory one, whose contents the tests inspect as the "disk". The kernel's own catalog file (the lines, teams and schools the picker offers)
// is loaded from the snapshot, so a catalog entry the store would refuse fails here and not in front of a person.
// Usage: node keo-badges-test.js
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const B = require(path.join(__dirname, '..', 'shell', 'keo-badges.js'));
const subtle = globalThis.crypto.subtle;
let passed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
const refused = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
const DID_A = 'did:keo:' + 'a'.repeat(52) + ':' + 'A'.repeat(43), DID_B = 'did:keo:' + 'b'.repeat(52) + ':' + 'B'.repeat(43);
const newKey = () => subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const enc = new TextEncoder();
const place = (o) => Object.assign({ id: 'place001', kind: 'place', visibility: 'anyone', label: 'Oakland, CA' }, o || {});
const line = (o) => Object.assign({ id: 'line0001', kind: 'transit', visibility: 'friends', agency: 'BART', label: 'Orange Line', color: '#FF9933', textColor: '#241F2C' }, o || {});
const team = (o) => Object.assign({ id: 'team0001', kind: 'team', visibility: 'anyone', label: 'Warriors', abbr: 'GSW', color: '#1D428A', textColor: '#FDB927' }, o || {});
const school = (o) => Object.assign({ id: 'school01', kind: 'school', visibility: 'orbit', label: 'UC Berkeley', color: '#002676', textColor: '#FDB515' }, o || {});
const library = (o) => Object.assign({ id: 'lib00001', kind: 'library', visibility: 'private', label: 'Oakland Public Library', abbr: 'OPL' }, o || {});
const idOf = (n) => 'b' + String(n).padStart(7, '0');

(async () => {
  const key = await newKey();
  const mk = (o) => { o = o || {}; const backend = o.backend || B.memoryBackend(); return { backend, store: B.create({ backend, key: o.key || key, did: o.did || DID_A, now: o.now }) }; };

  // ================================================================ nothing kept yet
  const S1 = mk();
  const g0 = await S1.store.get();
  ok('badges nobody wrote answer an empty list and say nothing was stored', Array.isArray(g0.badges) && g0.badges.length === 0 && g0.stored === false && g0.updated === null);
  ok('asking wrote nothing to the disk', Object.keys(S1.backend.all()).length === 0);

  // ================================================================ a first save, read back
  const s1 = await S1.store.set([place(), line(), team(), school(), library()]);
  ok('a save answers what a read would, in the order given with the place first', s1.badges.map((b) => b.kind).join() === 'place,transit,team,school,library' && s1.stored === true);
  ok('a new store over the same disk reads the same list back', JSON.stringify((await mk({ backend: S1.backend }).store.get()).badges) === JSON.stringify(s1.badges));
  ok('every field of each kind is kept as written', JSON.stringify(s1.badges[1]) === JSON.stringify(line()) && JSON.stringify(s1.badges[3]) === JSON.stringify(school()) && JSON.stringify(s1.badges[4]) === JSON.stringify(library()));
  ok('the time of the first save and of the last are kept', typeof s1.created === 'string' && s1.created === s1.updated);

  // ================================================================ a second save replaces the list; dates
  let tick = 0;
  const S2 = mk({ now: () => '2026-11-2' + (tick++) + 'T00:00:00.000Z' });
  await S2.store.set([place()]);
  const s2 = await S2.store.set([place({ label: 'Berkeley, CA' }), line()]);
  ok('a second save replaces the whole list', s2.badges.length === 2 && s2.badges[0].label === 'Berkeley, CA');
  ok('the first date stays and the last date moves', s2.created === '2026-11-20T00:00:00.000Z' && s2.updated === '2026-11-21T00:00:00.000Z', [s2.created, s2.updated]);
  ok('an empty list is a real save (a person may remove every badge)', (await S2.store.set([])).badges.length === 0 && (await S2.store.get()).stored === true);
  ok('null and nothing both mean no badges', (await S2.store.set(null)).badges.length === 0 && (await S2.store.set(undefined)).badges.length === 0);

  // ================================================================ the place comes first
  const S3 = mk();
  const s3 = await S3.store.set([line(), team(), place()]);
  ok('a place sent last is moved to the front and the others keep their order', s3.badges.map((b) => b.kind).join() === 'place,transit,team');
  ok('two places are refused', /only one place/.test(await refused(S3.store.set([place(), place({ id: 'place002' })]))));
  ok('a refused save changes nothing', (await S3.store.get()).badges.map((b) => b.kind).join() === 'place,transit,team');

  // ================================================================ how many, ids
  const S4 = mk();
  const many = (n) => Array.from({ length: n }, (_, i) => library({ id: idOf(i) }));
  ok('twenty badges are kept', (await S4.store.set(many(20))).badges.length === 20);
  ok('twenty-one are refused', /at most 20/.test(await refused(S4.store.set(many(21)))));
  ok('a list that is not a list is refused', !!(await refused(S4.store.set({ 0: place() }))) && !!(await refused(S4.store.set('x'))) && !!(await refused(S4.store.set(5))));
  ok('a repeated id is refused', /same id/.test(await refused(S4.store.set([library(), library()]))));
  for (const [what, id] of [['too short', 'abc12'], ['too long', 'abcdefghijklm'], ['with capitals', 'ABCDEF1'], ['with a dash', 'abc-def1'], ['the stand-in a host gives a place read from an old profile', '_legacy'], ['a number', 123456], ['missing', undefined]]) {
    ok('an id ' + what + ' is refused', !!(await refused(S4.store.set([library({ id })]))), String(id));
  }
  ok('an id of 6 and one of 12 characters are kept', (await S4.store.set([library({ id: 'abc123' }), library({ id: 'abcdefghij12' })])).badges.length === 2);
  ok('a badge that is not an object is refused', !!(await refused(S4.store.set([null]))) && !!(await refused(S4.store.set(['x']))) && !!(await refused(S4.store.set([[]]))));

  // ================================================================ kinds
  ok('a kind that is not one of the five is refused', /not one of/.test(await refused(S4.store.set([library({ kind: 'mood' })]))) && !!(await refused(S4.store.set([library({ kind: undefined })]))));
  ok('a kind named like an Object member is refused', !!(await refused(S4.store.set([library({ kind: 'constructor' })]))) && !!(await refused(S4.store.set([library({ kind: '__proto__' })]))));

  // ================================================================ who may see it
  const noVis = (b) => { const c = Object.assign({}, b); delete c.visibility; return c; };
  ok('who may see a badge defaults to anyone when it was never chosen', (await S4.store.set([noVis(place())])).badges[0].visibility === 'anyone' && (await S4.store.set([place({ visibility: null })])).badges[0].visibility === 'anyone');
  for (const v of ['anyone', 'friends', 'orbit', 'private']) ok('"' + v + '" is kept and given back', (await S4.store.set([place({ visibility: v })])).badges[0].visibility === v);
  ok('another word is refused', !!(await refused(S4.store.set([place({ visibility: 'everyone' })]))) && !!(await refused(S4.store.set([place({ visibility: '' })]))) && !!(await refused(S4.store.set([place({ visibility: 3 })]))));

  // ================================================================ text
  const lab = async (b) => (await S4.store.set([b])).badges[0];
  ok('text is cleaned: controls become spaces, runs collapse, ends are trimmed', (await lab(place({ label: '  Oak\u0007land \n\n  CA\u0000 ' }))).label === 'Oak land CA');
  ok('a place of 41 characters is cut to 40', (await lab(place({ label: 'x'.repeat(41) }))).label.length === 40);
  ok('a name with only controls and spaces is refused as empty', /needs a name/.test(await refused(S4.store.set([place({ label: ' \u0007\n ' })]))) && /needs a name/.test(await refused(S4.store.set([place({ label: 7 })]))));
  ok('a school or a team or a library with no name is refused', !!(await refused(S4.store.set([school({ label: '' })]))) && !!(await refused(S4.store.set([team({ label: '' })]))) && !!(await refused(S4.store.set([library({ label: '' })]))));
  ok('a line needs an agency or a line, and either alone will do', /agency or a line/.test(await refused(S4.store.set([line({ agency: '', label: '' })]))) && (await lab(line({ agency: '' }))).agency === '' && (await lab(line({ label: '' }))).label === '');
  ok('an agency is cut to 24 and a line to 24', (await lab(line({ agency: 'a'.repeat(30), label: 'l'.repeat(30) }))).agency.length === 24 && (await lab(line({ agency: 'a', label: 'l'.repeat(30) }))).label.length === 24);
  ok('markup is kept as plain text and never turned into anything', (await lab(place({ label: '<img src=x onerror=1>' }))).label === '<img src=x onerror=1>');

  // ================================================================ colours
  ok('a colour pair is kept and written in capitals', (await lab(school({ color: '#002676', textColor: '#fdb515' }))).textColor === '#FDB515' && (await lab(school({ color: '#abcdef', textColor: '#000000' }))).color === '#ABCDEF');
  ok('a pair under 4.5 to 1 is refused, with the number', /hard to read.*1\.\d to 1/.test(await refused(S4.store.set([school({ color: '#777777', textColor: '#888888' })]))));
  ok('a pair at exactly the edge side is judged like the host does (white on #767676 passes, white on #777777 fails)', !!(await lab(school({ color: '#767676', textColor: '#FFFFFF' }))) && !!(await refused(S4.store.set([school({ color: '#777777', textColor: '#FFFFFF' })]))));
  for (const [what, o] of [['no colour', { color: undefined }], ['a short colour', { color: '#FFF' }], ['a colour with no #', { color: 'FF9933' }], ['a named colour', { color: 'red' }], ['a colour with a letter that is not a digit', { color: '#GG9933' }], ['no text colour', { textColor: undefined }], ['a number as the colour', { color: 0xff9933 }]]) {
    ok(what + ' is refused (a line)', !!(await refused(S4.store.set([line(o)]))));
  }
  ok('a place and a library keep no colour, even one that was sent', (await lab(place({ color: '#FF0000', textColor: '#000000' }))).color === undefined && (await lab(library({ color: '#FF0000' }))).color === undefined);

  // ================================================================ short names
  ok('a team keeps a short name of 1 to 3 letters or digits, in capitals', (await lab(team({ abbr: ' gs ' }))).abbr === 'GS' && (await lab(team({ abbr: 'a1' }))).abbr === 'A1');
  ok('a team with none, with four, or with a symbol is refused', !!(await refused(S4.store.set([team({ abbr: '' })]))) && !!(await refused(S4.store.set([team({ abbr: 'ABCD' })]))) && !!(await refused(S4.store.set([team({ abbr: 'A-' })]))) && !!(await refused(S4.store.set([team({ abbr: undefined })]))));
  ok('a library keeps up to four, and refuses five', (await lab(library({ abbr: 'abcd' }))).abbr === 'ABCD' && !!(await refused(S4.store.set([library({ abbr: 'ABCDE' })]))));
  ok('a school keeps no short name', (await lab(school({ abbr: 'UCB' }))).abbr === undefined);

  // ================================================================ keys that are not the badge's own
  const hostile = await lab(place({ extra: 'x', html: '<b>', constructor: 'c', ['__proto__']: { polluted: 1 } }));
  ok('any other key a caller sends is dropped, and nothing is changed on every object', Object.keys(hostile).sort().join() === 'id,kind,label,visibility' && ({}).polluted === undefined && ({}).extra === undefined, Object.keys(hostile));
  const parsed = JSON.parse('[{"id":"place001","kind":"place","label":"x","__proto__":{"polluted":1}}]');
  ok('a list parsed from text with a __proto__ key is taken without polluting', (await S4.store.set(parsed)).badges.length === 1 && ({}).polluted === undefined);

  // ================================================================ the whole list is checked, nothing is half kept
  const S5 = mk();
  await S5.store.set([place(), line()]);
  const before = JSON.stringify((await S5.store.get()).badges);
  ok('a list with one bad badge among good ones is refused with the badge named', /Badge 3/.test(await refused(S5.store.set([place(), line(), school({ color: 'nope' })]))));
  ok('and the stored list is as it was', JSON.stringify((await S5.store.get()).badges) === before);

  // ================================================================ the catalog the picker offers
  const cat = (() => {
    let run = null;
    const sandbox = { lively: { identity: {} }, Color: { rgb: () => ({}) }, module: () => ({ requires: () => ({ toRun: (fn) => { run = fn; } }) }) };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'kernel', 'core', 'lively', 'identity', 'BadgeCatalog.js'), 'utf8'), sandbox);
    run();
    return sandbox.lively.identity.BadgeCatalog;
  })();
  const S6 = mk();
  const fromCatalog = [];
  cat.AGENCIES.forEach((a) => {
    if (a.color) fromCatalog.push({ kind: 'transit', agency: a.label, label: '', color: a.color, textColor: a.textColor });
    a.lines.forEach((l) => fromCatalog.push({ kind: 'transit', agency: a.label, label: l.label, color: l.color, textColor: l.textColor }));
  });
  cat.TEAMS.forEach((t) => fromCatalog.push({ kind: 'team', label: t.name, abbr: t.abbr, color: t.color, textColor: t.textColor }));
  cat.SCHOOLS.forEach((s) => fromCatalog.push({ kind: 'school', label: s.name, color: s.color, textColor: s.textColor }));
  ok('the catalog has entries to try', fromCatalog.length > 20, fromCatalog.length);
  let bad = [];
  for (let i = 0; i < fromCatalog.length; i++) {
    const e = await refused(S6.store.set([Object.assign({ id: idOf(i), visibility: 'anyone' }, fromCatalog[i])]));
    if (e) bad.push(fromCatalog[i].label + ': ' + e);
  }
  ok('the store keeps every line, team and school the picker offers', bad.length === 0, bad);
  ok('and the picker\'s own text colour rule (white, the ink or black) always gives a pair it accepts', ['#FF0000', '#00FF00', '#808080', '#1A4FA0', '#FFFF00', '#7F7F7F'].every((c) => { const t = cat.textColorFor(c); return t && !!B.clean([{ id: 'abcdef12', kind: 'school', label: 'x', color: c, textColor: t }]); }));

  // ================================================================ sealed on the disk
  const S7 = mk();
  await S7.store.set([place({ label: 'Secret Hollow Street' }), line({ agency: 'Hidden Tram' })]);
  const rec = S7.backend.all()[DID_A];
  ok('the record is a nonce and a ciphertext, and nothing else', Object.keys(rec).sort().join() === 'ct,iv' && rec.iv.length === 12 && rec.ct.length > 16);
  const raw = Buffer.from(rec.ct).toString('latin1') + Buffer.from(rec.iv).toString('latin1') + JSON.stringify(Object.keys(S7.backend.all()));
  ok('no word of the badges is readable in what is on the disk', !/Secret|Hollow|Hidden|Tram|Oakland|BART|friends|anyone/.test(raw));
  ok('a copy of the record under another identity is refused', /could not be decrypted/.test(await refused((async () => { const b2 = B.memoryBackend(); await b2.put(DID_B, rec); return mk({ backend: b2, did: DID_B }).store.get(); })())));
  ok('another key cannot open it', /could not be decrypted/.test(await refused(mk({ backend: S7.backend, key: await newKey() }).store.get())));
  const flipped = { iv: rec.iv, ct: Uint8Array.from(rec.ct) }; flipped.ct[5] ^= 1;
  const b3 = B.memoryBackend(); await b3.put(DID_A, flipped);
  ok('a record with one changed byte is refused', /could not be decrypted/.test(await refused(mk({ backend: b3 }).store.get())));
  // A record that opens but says something this file would not have written (made by hand with the right key): refused, not shown.
  const sealRaw = async (obj) => { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('keo-badges\n' + DID_A) }, key, enc.encode(JSON.stringify(obj)))); return { iv, ct }; };
  for (const [what, obj] of [['a badge with a colour that is not a colour', { v: 1, created: 'a', updated: 'b', badges: [{ id: 'abcdef12', kind: 'school', visibility: 'anyone', label: 'x', color: 'red', textColor: '#000000' }] }], ['an unknown version', { v: 2, created: 'a', updated: 'b', badges: [] }], ['no dates', { v: 1, badges: [] }], ['a list with a place twice', { v: 1, created: 'a', updated: 'b', badges: [place(), place({ id: 'place002' })] }]]) {
    const b = B.memoryBackend(); await b.put(DID_A, await sealRaw(obj));
    ok('a sealed record with ' + what + ' is refused when read', !!(await refused(mk({ backend: b }).store.get())));
  }

  // ================================================================ saves in parallel, one after another
  const S8 = mk();
  await Promise.all([S8.store.set([library({ id: 'first001' })]), S8.store.set([library({ id: 'second01' })]), S8.store.set([library({ id: 'third001' })])]);
  ok('three saves started together end with the last one started', (await S8.store.get()).badges[0].id === 'third001');
  const mixed = await Promise.all([S8.store.set([place()]), refused(S8.store.set([place(), place({ id: 'place002' })])), S8.store.get()]);
  ok('a refused save in the middle of others does not stop them, and a read after a save sees it', mixed[0].badges.length === 1 && /only one place/.test(mixed[1]) && mixed[2].badges[0].kind === 'place');

  // ================================================================ removing
  await S8.store.remove();
  ok('removing leaves nothing on the disk and an empty answer', Object.keys(S8.backend.all()).length === 0 && (await S8.store.get()).stored === false);
  ok('the store is refused without a key, a backend or a real identity', !!(() => { try { B.create({ backend: B.memoryBackend(), did: DID_A }); } catch (e) { return e.message; } })() && !!(() => { try { B.create({ backend: B.memoryBackend(), key, did: 'x' }); } catch (e) { return e.message; } })());

  console.log((process.exitCode ? 'FAILED' : 'PASSED') + ' ' + passed + ' checks');
})().catch((e) => { console.error('CRASH', e && e.stack || e); process.exit(2); });
