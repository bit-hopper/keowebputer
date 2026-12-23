// Node test for shell/keo-manifest.js (the signed manifest of public items a person publishes to a host): no browser, no host, no authenticator.
// The manifest is built and judged by pure functions; everything that is checked against something else is checked against that other thing itself:
//   - the bytes against a hand-written expected text and node's own SHA-256,
//   - the canonical writer against keo-did.js canonicalJson,
//   - every profile field rule against the profile store (keo-profile.js) run on the same values,
//   - the badge rules against the badge store (keo-badges.js),
//   - the home theme's name against the pattern in keo-worlds.js (read from the source: that file cannot be loaded in node).
// Usage: node tests/keo-manifest-test.js
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const SHELL = path.join(__dirname, '..', 'shell');
const M = require(path.join(SHELL, 'keo-manifest.js'));
const P = require(path.join(SHELL, 'keo-profile.js'));
const B = require(path.join(SHELL, 'keo-badges.js'));
const KD = require(path.join(SHELL, 'keo-did.js'));
const SHA = require(path.join(SHELL, 'keo-sha256.js'));
const subtle = globalThis.crypto.subtle;
let passed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
// The sentence a call refuses with, or null when it did not refuse. A throw of another kind than ManifestError is reported as itself (never as a
// refusal), so a crash inside the file cannot pass for a refusal.
const refusal = (fn) => { try { fn(); return null; } catch (e) { if (!e || e.name !== 'ManifestError') return 'WRONG KIND OF ERROR: ' + (e && e.stack || e); return e.message; } };
const refuses = (name, fn, re) => { const r = refusal(fn); ok(name, r !== null && !/^WRONG KIND/.test(r) && (!re || re.test(r)), r === null ? 'was not refused' : 'said: ' + r); };
const sha256hex = (u8) => crypto.createHash('sha256').update(u8).digest('hex');
const clone = (o) => JSON.parse(JSON.stringify(o));
const DID_A = 'did:keo:' + 'a'.repeat(52) + ':' + 'A'.repeat(43), DID_B = 'did:keo:' + 'b'.repeat(52) + ':' + 'B'.repeat(43);
const TIME = '2026-12-22T10:30:00.000Z';
const te = new TextEncoder();

// Small pictures that begin the way each kind does (not decodable images: the manifest checks how a picture begins, not that it draws).
const HEAD = { 'image/jpeg': [0xff, 0xd8, 0xff, 0xe0], 'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'image/webp': [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50] };
const picBytes = (mime, n, seed) => {
  const b = Buffer.alloc(n); HEAD[mime].forEach((x, i) => { if (i < n) b[i] = x; });
  let s = seed || 1;
  for (let i = HEAD[mime].length; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = (s >> 16) & 255; }
  return b;
};
const dataUrl = (mime, bytes) => 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64');
const JPG = picBytes('image/jpeg', 3000, 7), PNG = picBytes('image/png', 1501, 9), WEBP = picBytes('image/webp', 802, 11);

// ---- fixtures: a full profile, a full badge row, a theme --------------------------------------------------------------------
const ALL_PUBLIC = { displayName: 'anyone', pronouns: 'anyone', bio: 'anyone', links: 'anyone', sunSign: 'anyone', moonSign: 'anyone', risingSign: 'anyone', ethAddress: 'anyone', socialAccounts: 'anyone', avatarUrl: 'anyone', bannerUrl: 'anyone', orbit: 'anyone' };
const payload = () => ({
  displayName: 'Maya R', pronouns: 'she/her', bio: 'Line one\nLine two', avatarUrl: dataUrl('image/jpeg', JPG), bannerUrl: dataUrl('image/png', PNG),
  links: [{ label: 'My site', url: 'https://example.org/maya' }], sunSign: 'Leo', moonSign: 'Pisces', risingSign: 'Virgo', ethAddress: '0x' + 'ab'.repeat(20),
  socialAccounts: [{ platform: 'fedi', url: 'https://example.social/@maya' }], orbit: { status: { label: 'Busy', emoji: '\u2615' }, spotlights: [{ label: 'Pal', handle: 'sam' }] }
});
const badge = (kind, o) => Object.assign({
  place: { id: 'place001', kind: 'place', visibility: 'anyone', label: 'Oakland, CA' },
  transit: { id: 'line0001', kind: 'transit', visibility: 'anyone', agency: 'BART', label: 'Orange Line', color: '#FF9933', textColor: '#241F2C' },
  team: { id: 'team0001', kind: 'team', visibility: 'anyone', label: 'Warriors', abbr: 'GSW', color: '#1D428A', textColor: '#FDB927' },
  school: { id: 'school01', kind: 'school', visibility: 'anyone', label: 'UC Berkeley', color: '#002676', textColor: '#FDB515' },
  library: { id: 'lib00001', kind: 'library', visibility: 'anyone', label: 'Oakland Public Library', abbr: 'OPL' }
}[kind], o || {});
const row = () => [badge('transit'), badge('team'), badge('place'), badge('school'), badge('library')];   // the place is sent third: it must come first
const full = (o) => Object.assign({ did: DID_A, seq: 1, time: TIME, profile: { payload: payload(), visibility: ALL_PUBLIC }, badges: row(), theme: { name: 'savanna', visibility: 'anyone' } }, o || {});
const small = (o) => Object.assign({ did: DID_A, seq: 1, time: TIME, profile: { payload: { bio: 'Hello', pronouns: 'she/her' }, visibility: { bio: 'anyone' } }, badges: [badge('place')], theme: { name: 'savanna', visibility: 'anyone' } }, o || {});
const withPayload = (p, vis, o) => Object.assign({ did: DID_A, seq: 1, time: TIME, profile: { payload: p, visibility: vis } }, o || {});
const kindsOf = (m) => m.items.map((i) => i.kind + ':' + i.id);
// A fixture that cannot be built says which one, by name, before the run stops (a refusal that the test did not expect is a failure of the file).
const built = (what, fn) => { try { return fn(); } catch (e) { console.error('FAIL ' + what + ' could not be built: ' + e.message); process.exitCode = 1; throw e; } };
const leftOf = (b, kind) => b.left.filter((l) => l.kind === kind);

(async () => {
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

  // ================================================================ a manifest with nothing in it, and the known answers
  const nothing = built('the empty manifest', () => M.build({ did: DID_A, seq: 1, time: TIME }));
  ok('with nothing given a manifest has no items and says so in its bytes', nothing.manifest.items.length === 0 && Buffer.from(nothing.bytes).toString() === '{"did":"' + DID_A + '","items":[],"seq":1,"time":"' + TIME + '","v":1}');
  ok('an existing profile with no who-sees settings publishes nothing (every field reads as private)', M.build(withPayload(payload(), {}, { badges: [], theme: null })).manifest.items.length === 0);
  const s = built('the small manifest', () => M.build(small()));
  const expected = '{"did":"' + DID_A + '","items":[{"id":"bio","kind":"field","value":"Hello"},{"id":"place001","kind":"badge","value":{"kind":"place","label":"Oakland, CA"}},{"id":"home","kind":"theme","value":"savanna"}],"seq":1,"time":"' + TIME + '","v":1}';
  ok('the bytes are exactly the hand-written text (keys sorted, no spaces, items in the fixed order)', Buffer.from(s.bytes).toString() === expected, Buffer.from(s.bytes).toString());
  ok('the manifest\'s name is node\'s SHA-256 of those bytes', s.hash === sha256hex(Buffer.from(expected)) && M.digest(s.manifest) === s.hash);
  ok('a private field of the same profile is not in it and is listed as left out', !Buffer.from(s.bytes).toString().includes('she/her') && s.left.some((l) => l.id === 'pronouns' && l.why === 'private'));
  ok('the bytes of the manifest are the checked manifest\'s bytes', Buffer.from(M.bytes(s.manifest)).equals(Buffer.from(s.bytes)));

  // ================================================================ every kind, as written
  const F = built('the full manifest', () => M.build(full()));
  ok('a full profile gives every kind in the fixed order, the place first among the badges', kindsOf(F.manifest).join() === ['field:displayName', 'field:pronouns', 'field:bio', 'field:links', 'field:sunSign', 'field:moonSign', 'field:risingSign', 'field:ethAddress', 'field:socialAccounts', 'orbit:orbit', 'picture:picture', 'banner:banner', 'badge:place001', 'badge:line0001', 'badge:team0001', 'badge:school01', 'badge:lib00001', 'theme:home'].join(), kindsOf(F.manifest));
  ok('nothing was left out of a full public profile', F.left.length === 0, F.left);
  const val = (m, id) => m.items.find((i) => i.id === id).value;
  ok('text fields are as the profile keeps them (a bio keeps its line break)', val(F.manifest, 'bio') === 'Line one\nLine two' && val(F.manifest, 'displayName') === 'Maya R');
  ok('links, accounts, signs and the wallet address come through unchanged', JSON.stringify(val(F.manifest, 'links')) === JSON.stringify([{ label: 'My site', url: 'https://example.org/maya' }]) && val(F.manifest, 'moonSign') === 'Pisces' && val(F.manifest, 'ethAddress') === '0x' + 'ab'.repeat(20) && val(F.manifest, 'socialAccounts')[0].platform === 'fedi');
  ok('the orbit comes through unchanged', JSON.stringify(val(F.manifest, 'orbit')) === JSON.stringify({ status: { label: 'Busy', emoji: '\u2615' }, spotlights: [{ label: 'Pal', handle: 'sam' }] }));
  ok('a badge is written without its who-sees, each by its kind\'s own fields', JSON.stringify(val(F.manifest, 'line0001')) === JSON.stringify({ kind: 'transit', agency: 'BART', label: 'Orange Line', color: '#FF9933', textColor: '#241F2C' }) && JSON.stringify(val(F.manifest, 'lib00001')) === JSON.stringify({ kind: 'library', label: 'Oakland Public Library', abbr: 'OPL' }) && F.manifest.items.filter((i) => i.kind === 'badge').every((i) => !('visibility' in i.value) && !('id' in i.value)));
  ok('the theme is its name', val(F.manifest, 'home') === 'savanna');
  const picItem = F.manifest.items.find((i) => i.kind === 'picture'), banItem = F.manifest.items.find((i) => i.kind === 'banner');
  ok('the picture is an item naming its bytes by size, kind and node\'s SHA-256, not the data: address', JSON.stringify(picItem) === JSON.stringify({ kind: 'picture', id: 'picture', mime: 'image/jpeg', size: JPG.length, hash: sha256hex(JPG) }) && !Buffer.from(F.bytes).toString().includes('base64'));
  ok('the banner likewise (a png)', JSON.stringify(banItem) === JSON.stringify({ kind: 'banner', id: 'banner', mime: 'image/png', size: PNG.length, hash: sha256hex(PNG) }));
  ok('the pieces handed back are those bytes, by hash', Buffer.from(F.pieces[sha256hex(JPG)]).equals(JPG) && Buffer.from(F.pieces[sha256hex(PNG)]).equals(PNG) && Object.keys(F.pieces).length === 2);
  ok('a webp picture is taken too', M.build(withPayload({ avatarUrl: dataUrl('image/webp', WEBP) }, { avatarUrl: 'anyone' })).manifest.items[0].mime === 'image/webp');
  for (const n of [1, 2, 3, 4, 5, 100, 101, 102]) {
    const bytes = picBytes('image/jpeg', n + 3, n), b = M.build(withPayload({ avatarUrl: dataUrl('image/jpeg', bytes) }, { avatarUrl: 'anyone' }));
    ok('a picture of ' + (n + 3) + ' bytes (base64 with ' + ((n + 3) % 3) + ' padding groups) decodes to the same bytes and hash', Buffer.from(b.pieces[sha256hex(bytes)] || []).equals(bytes) && b.manifest.items[0].size === bytes.length);
  }
  ok('the same bytes as picture and as banner give one piece and two items', (() => { const u = dataUrl('image/jpeg', JPG), b = M.build(withPayload({ avatarUrl: u, bannerUrl: u }, { avatarUrl: 'anyone', bannerUrl: 'anyone' })); return Object.keys(b.pieces).length === 1 && b.manifest.items.length === 2 && M.missing(b.manifest, []).length === 1; })());

  // ================================================================ what is read back is accepted, and has one form
  ok('a built manifest is accepted by check and by parse of its bytes, and writes the same bytes again', Buffer.from(M.bytes(M.parse(F.bytes))).equals(Buffer.from(F.bytes)) && Buffer.from(M.bytes(M.check(clone(F.manifest)))).equals(Buffer.from(F.bytes)));
  ok('check gives a fresh object: changing it does not change the one passed in', (() => { const src = clone(F.manifest), out = M.check(src); out.items[0].value = 'changed'; out.seq = 99; return src.items[0].value === 'Maya R' && src.seq === 1; })());
  ok('building does not change what it was given', (() => { const inp = full(), before = JSON.stringify(inp); M.build(inp); return JSON.stringify(inp) === before; })());
  ok('the same input gives the same bytes every time, whatever order the keys were given in', (() => { const a = full(), b = { theme: a.theme, badges: a.badges, profile: { visibility: a.profile.visibility, payload: a.profile.payload }, time: a.time, seq: a.seq, did: a.did }; return Buffer.from(M.build(a).bytes).equals(Buffer.from(M.build(b).bytes)); })());

  // ================================================================ the same text as keo-did.js writes
  ok('the canonical writer writes what keo-did.js canonicalJson writes for the manifest', M.canonicalJson(F.manifest) === KD.canonicalJson(F.manifest) && M.canonicalJson(s.manifest) === KD.canonicalJson(s.manifest));
  ok('and for the manifest sitting inside a statement\'s hello (its bytes appear whole inside the signed text)', (() => { const hello = { v: 1, purpose: M.PURPOSE, aud: 'https://host.example', manifest: F.manifest }; return KD.canonicalJson(hello) === M.canonicalJson(hello) && KD.canonicalJson(hello).includes(Buffer.from(F.bytes).toString()); })());
  ok('the canonical writer refuses a fraction, a function, an undefined value and an object with a prototype', [() => M.canonicalJson({ a: 1.5 }), () => M.canonicalJson({ a: () => 1 }), () => M.canonicalJson({ a: undefined }), () => M.canonicalJson(new Date()), () => M.canonicalJson(NaN)].every((f) => refusal(f) !== null && !/^WRONG/.test(refusal(f))));
  ok('the purpose is its own: no other file of the shell uses the same word', fs.readdirSync(SHELL).filter((f) => /\.js$/.test(f) && f !== 'keo-manifest.js').every((f) => !fs.readFileSync(path.join(SHELL, f), 'utf8').includes(M.PURPOSE)) && M.PURPOSE === 'keo-publish-manifest');

  // ================================================================ the who-sees filter
  const vis = (v) => ({ bio: v, pronouns: v });
  for (const v of ['friends', 'orbit', 'private']) {
    const b = M.build(withPayload({ bio: 'Hello', pronouns: 'x' }, vis(v)));
    ok('a field that only ' + v + ' may see is not published', b.manifest.items.length === 0 && !Buffer.from(b.bytes).toString().includes('Hello'));
    ok('and is listed as left out for ' + (v === 'private' ? 'being private' : 'its audience'), (() => { const l = b.left.filter((x) => x.id === 'bio' || x.id === 'pronouns'); return l.length === 2 && l.every((x) => x.why === (v === 'private' ? 'private' : 'audience')); })(), b.left);
  }
  ok('a field with no setting, or a null one, is private', M.build(withPayload({ bio: 'Hello' }, {})).manifest.items.length === 0 && M.build(withPayload({ bio: 'Hello' }, { bio: null })).manifest.items.length === 0 && M.build({ did: DID_A, seq: 1, time: TIME, profile: { payload: { bio: 'Hello' } } }).manifest.items.length === 0);
  ok('only the fields named public are published when others have other settings', kindsOf(M.build(withPayload({ bio: 'B', pronouns: 'p', sunSign: 'Leo' }, { bio: 'anyone', pronouns: 'friends', sunSign: 'anyone' })).manifest).join() === 'field:bio,field:sunSign');
  refuses('a who-sees choice that is not one of the four is refused by name', () => M.build(withPayload({ bio: 'x' }, { bio: 'everyone' })), /bio must be one of anyone, friends, orbit, private/);
  refuses('a who-sees setting for something that is not a profile field is refused by name', () => M.build(withPayload({ bio: 'x' }, { bioo: 'anyone' })), /no profile field called "bioo"/);
  refuses('a payload key that is not a profile field is refused by name', () => M.build(withPayload({ friends: ['x'] }, {})), /"friends" is not something a profile keeps/);
  ok('the profile store\'s own bookkeeping key is ignored, as the store does', M.build(withPayload({ bio: 'x', updatedAt: 'then' }, { bio: 'anyone' })).manifest.items.length === 1);
  ok('a private value is never read: one that is too long, or not text, does not stop a public manifest', M.build(withPayload({ bio: 'x'.repeat(5000), pronouns: { a: 1 }, avatarUrl: 12, links: 'no', orbit: 5 }, { bio: 'private', pronouns: 'friends', avatarUrl: 'orbit', links: 'private', orbit: 'friends', displayName: 'anyone' }, { badges: [], theme: null })).manifest.items.length === 0);
  ok('the same value, public, is refused', refusal(() => M.build(withPayload({ bio: 'x'.repeat(5000) }, { bio: 'anyone' }))) !== null);
  ok('a person with a public name and picture still publishes nothing else of the profile', kindsOf(M.build(withPayload(payload(), { displayName: 'anyone', avatarUrl: 'anyone' })).manifest).join() === 'field:displayName,picture:picture');
  ok('an empty public field is not an item and is listed as empty', (() => { const b = M.build(withPayload({ bio: '', links: [], avatarUrl: null, bannerUrl: '', orbit: { status: null, spotlights: [] }, sunSign: '' }, { bio: 'anyone', links: 'anyone', avatarUrl: 'anyone', bannerUrl: 'anyone', orbit: 'anyone', sunSign: 'anyone' })); const e = b.left.filter((l) => l.why === 'empty'); return b.manifest.items.length === 0 && e.length === 6 && b.left.every((l) => l.why === 'empty' || l.why === 'private'); })());
  ok('a public field the payload does not have at all is left out as empty', M.build(withPayload({}, { bio: 'anyone', orbit: 'anyone', avatarUrl: 'anyone' })).left.filter((l) => l.why !== 'private').length === 3);
  ok('the name filled in from the webName is not a written name and is not published', (() => { const b = M.build({ did: DID_A, seq: 1, time: TIME, profile: { payload: { displayName: 'maya' }, visibility: { displayName: 'anyone' }, nameFromWebName: true } }); return b.manifest.items.length === 0 && b.left[0].why === 'empty'; })());
  ok('a written name is published when the flag is false', M.build({ did: DID_A, seq: 1, time: TIME, profile: { payload: { displayName: 'Maya' }, visibility: { displayName: 'anyone' }, nameFromWebName: false } }).manifest.items.length === 1);
  ok('what is left out says nothing of the values', !JSON.stringify(F.left.concat(s.left)).match(/Hello|she\/her|Oakland/) && s.left.every((l) => Object.keys(l).sort().join() === 'id,kind,why'));

  // badges
  const mixedRow = [badge('place', { visibility: 'anyone' }), badge('transit', { visibility: 'friends' }), badge('team', { visibility: 'orbit' }), badge('school', { visibility: 'private' }), badge('library')];
  const mb = M.build({ did: DID_A, seq: 1, time: TIME, badges: mixedRow });
  ok('only the badges that anyone may see are published, in the row\'s order', kindsOf(mb.manifest).join() === 'badge:place001,badge:lib00001', kindsOf(mb.manifest));
  ok('the others are listed as left out with the reason', JSON.stringify(leftOf(mb, 'badge').map((l) => l.id + ':' + l.why)) === JSON.stringify(['line0001:audience', 'team0001:audience', 'school01:private']), mb.left);
  ok('a badge with no who-sees is NOT published (the badge store would read it as anyone; here it is private)', (() => { const b = badge('place'); delete b.visibility; const n = badge('library'); n.visibility = null; const r = M.build({ did: DID_A, seq: 1, time: TIME, badges: [b, n] }); return r.manifest.items.length === 0 && leftOf(r, 'badge').length === 2 && leftOf(r, 'badge').every((l) => l.why === 'private'); })());
  ok('a place sent last still comes first, and when it is private the rest keep their order', kindsOf(M.build({ did: DID_A, seq: 1, time: TIME, badges: [badge('transit'), badge('team'), badge('place', { visibility: 'private' })] }).manifest).join() === 'badge:line0001,badge:team0001');
  refuses('two places are refused as the badge store refuses them', () => M.build({ did: DID_A, seq: 1, time: TIME, badges: [badge('place'), badge('place', { id: 'place002' })] }), /only one place/);
  refuses('21 badges are refused', () => M.build({ did: DID_A, seq: 1, time: TIME, badges: Array.from({ length: 21 }, (_, i) => badge('library', { id: 'lib' + String(i).padStart(5, '0') })) }), /at most 20 badges/);
  ok('20 badges are taken', M.build({ did: DID_A, seq: 1, time: TIME, badges: Array.from({ length: 20 }, (_, i) => badge('library', { id: 'lib' + String(i).padStart(5, '0') })) }).manifest.items.length === 20);
  refuses('a badge with a low-contrast colour pair is refused', () => M.build({ did: DID_A, seq: 1, time: TIME, badges: [badge('team', { color: '#FFFFFF', textColor: '#FFFFEE' })] }), /hard to read/);
  refuses('a list that is not a list is refused', () => M.build({ did: DID_A, seq: 1, time: TIME, badges: { a: 1 } }), /must be a list/);
  ok('a damaged PRIVATE badge still stops the build: the whole row is judged as the badge store judges it', refusal(() => M.build({ did: DID_A, seq: 1, time: TIME, badges: [badge('place'), badge('team', { visibility: 'private', color: 'red' })] })) !== null);
  ok('a refusal about a badge counts from the person\'s own row, not from the public ones', /Badge 2 /.test(refusal(() => M.build({ did: DID_A, seq: 1, time: TIME, badges: [badge('place', { visibility: 'private' }), badge('team', { label: '' })] })) || ''));

  // theme
  ok('a theme that only friends may see is not published, none is none, and a missing choice is private', leftOf(M.build({ did: DID_A, seq: 1, time: TIME, theme: { name: 'x', visibility: 'friends' } }), 'theme')[0].why === 'audience' && leftOf(M.build({ did: DID_A, seq: 1, time: TIME, theme: { name: null, visibility: 'anyone' } }), 'theme')[0].why === 'empty' && leftOf(M.build({ did: DID_A, seq: 1, time: TIME, theme: { name: 'x' } }), 'theme')[0].why === 'private');
  refuses('a theme\'s choice that is not one of the four is refused', () => M.build({ did: DID_A, seq: 1, time: TIME, theme: { name: 'x', visibility: 'all' } }), /theme must be one of/);
  refuses('a theme with a key that is not part of it is refused by name', () => M.build({ did: DID_A, seq: 1, time: TIME, theme: { name: 'x', visibility: 'anyone', css: 'body{}' } }), /"css"/);
  const themeSrc = /homeTheme: function \(v\) \{ return v === null \|\| \(typeof v === 'string' && \/(.+?)\/\.test\(v\)\); \}/.exec(fs.readFileSync(path.join(SHELL, 'keo-worlds.js'), 'utf8'));
  ok('the pattern for the theme in keo-worlds.js was found in its source', !!themeSrc);
  if (themeSrc) {
    const re = new RegExp(themeSrc[1]);
    ['savanna', 'Dark Mode', 'a_b-c', 'x'.repeat(64), 'x'.repeat(65), '', 'bad/name', 'tab\tname', 'émile', '<b>', ' '].forEach((t) => {
      const mine = refusal(() => M.build({ did: DID_A, seq: 1, time: TIME, theme: { name: t, visibility: 'anyone' } })) === null;
      ok('theme name ' + JSON.stringify(t.length > 20 ? t.length + ' chars' : t) + (re.test(t) ? ' is' : ' is not') + ' accepted, as keo-worlds.js has it', mine === re.test(t) || (t === '' && !mine));
    });
  }

  // ================================================================ every profile field against the profile store itself
  const store = () => P.create({ backend: P.memoryBackend(), key, did: DID_A });
  const NUL = '\u0000';
  const TEXTS = ['', 'ok', '  padded  ', 'a\tb', 'a\nb', 'a\r\nb', 'a\rb', 'bell' + '\u0007', 'x'.repeat(40), 'x'.repeat(41), 'x'.repeat(64), 'x'.repeat(65), 'x'.repeat(300), 'x'.repeat(301), '\u00e9\u00df\u4e2d', '\ud83d\ude00', 'nul' + NUL, 'del\u007f', '\u00a0nbsp\u00a0', 'a\u2028b', 5, null, ['a'], { a: 1 }, true];
  const FIELDS_TEXT = ['pronouns', 'bio', 'displayName'];
  const LISTS = {
    links: [[], [{ label: 'L', url: 'https://a.example' }], [{ label: '', url: 'https://a.example' }], [{ label: '  ', url: 'https://a.example' }], [{ url: 'https://a.example' }], [{ label: 'x'.repeat(80), url: 'http://a.example/p?q=1' }], [{ label: 'x'.repeat(81), url: 'https://a.example' }],
      [{ label: 'L', url: 'ftp://a.example' }], [{ label: 'L', url: 'javascript:alert(1)' }], [{ label: 'L', url: 'https://a b.example' }], [{ label: 'L', url: 'https://' + 'a'.repeat(292) }], [{ label: 'L', url: 'https://' + 'a'.repeat(293) }], Array.from({ length: 3 }, (_, i) => ({ label: 'L' + i, url: 'https://a.example/' + i })), Array.from({ length: 4 }, (_, i) => ({ label: 'L' + i, url: 'https://a.example/' + i })), 'no', [null], [5], [{ label: 5, url: 'https://a.example' }]],
    socialAccounts: [[], [{ platform: 'fedi', url: 'https://a.example/@x' }], [{ platform: 'Fedi', url: 'https://a.example' }], [{ platform: '', url: 'https://a.example' }], [{ platform: 'a'.repeat(24), url: 'https://a.example' }], [{ platform: 'a'.repeat(25), url: 'https://a.example' }], [{ platform: 'x', url: 'mailto:a@b.c' }], Array.from({ length: 5 }, (_, i) => ({ platform: 'p' + i, url: 'https://a.example/' + i })), Array.from({ length: 6 }, (_, i) => ({ platform: 'p' + i, url: 'https://a.example/' + i })), [{ platform: 'x' }]],
    orbit: [{ status: null, spotlights: [] }, { status: { label: 'Busy', emoji: '\u2615' }, spotlights: [] }, { status: { label: '', emoji: '' }, spotlights: [] }, { status: { label: 'x'.repeat(24) }, spotlights: [] }, { status: { label: 'x'.repeat(25) }, spotlights: [] }, { status: { label: 'a', emoji: 'x'.repeat(8) }, spotlights: [] }, { status: { label: 'a', emoji: 'x'.repeat(9) }, spotlights: [] },
      { spotlights: [{ label: 'Pal', handle: '@@sam' }] }, { spotlights: [{ label: 'x'.repeat(10), handle: 'h' }] }, { spotlights: [{ label: 'x'.repeat(11), handle: 'h' }] }, { spotlights: [{ label: '', handle: 'h' }, { label: 'ok', handle: '@' }, { label: 'ok', handle: 'real' }] }, { spotlights: Array.from({ length: 3 }, (_, i) => ({ label: 'l' + i, handle: 'h' + i })) }, { spotlights: Array.from({ length: 4 }, (_, i) => ({ label: 'l' + i, handle: 'h' + i })) },
      { spotlights: [{ label: 'a', handle: 'x'.repeat(64) }] }, { spotlights: [{ label: 'a', handle: 'x'.repeat(65) }] }, null, 'no', [], { status: 'busy', spotlights: [] }]
  };
  const SINGLE_TEXT = { sunSign: ['', 'Leo', 'leo', 'Ophiuchus', ...['Aries', 'Taurus', 'Gemini', 'Cancer', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'], null, 5], moonSign: ['Leo', 'x', ''], risingSign: ['Pisces', 'x', ''],
    ethAddress: ['', '0x' + 'ab'.repeat(20), '0x' + 'AB'.repeat(20), '0x' + 'ab'.repeat(19), '0x' + 'zz'.repeat(20), 'ab'.repeat(21), ' 0x' + 'ab'.repeat(20) + ' '] };
  // What a manifest does with a raw value, in the profile's own words: the item's value, 'EMPTY' when the field is left out as empty, or null when refused.
  const viaManifest = (field, v) => {
    const out = (() => { try { return M.build(withPayload({ [field]: v }, { [field]: 'anyone' })); } catch (e) { if (e.name !== 'ManifestError') throw e; return null; } })();
    if (!out) return null;
    return out.manifest.items.length ? out.manifest.items[0].value : 'EMPTY';
  };
  const viaStore = async (field, v) => { try { const r = await store().set({ [field]: v }, 'webname'); return { ok: true, value: field === 'displayName' && r.nameFromWebName ? '' : r.payload[field] }; } catch (e) { return { ok: false }; } };
  const isEmptyVal = (v) => v === '' || (Array.isArray(v) && v.length === 0) || (v && typeof v === 'object' && v.status === null && v.spotlights && v.spotlights.length === 0);
  let battery = 0, disagree = [];
  const cases = [];
  FIELDS_TEXT.forEach((f) => TEXTS.forEach((v) => cases.push([f, v])));
  Object.keys(LISTS).forEach((f) => LISTS[f].forEach((v) => cases.push([f, v])));
  Object.keys(SINGLE_TEXT).forEach((f) => SINGLE_TEXT[f].forEach((v) => cases.push([f, v])));
  for (const [f, v] of cases) {
    if (f === 'displayName' && v === 'webname') continue;
    battery++;
    const st = await viaStore(f, v), mf = viaManifest(f, v);
    // (1) whatever the manifest takes from a raw value, the store takes too, and gives the same value
    if (mf !== null && !st.ok) disagree.push(['manifest took what the store refuses', f, v]);
    // (a link given with an empty label is one the store fills in from the address; a manifest is built from what the store KEPT, so it is not asked to)
    else if (mf !== null && st.ok && f === 'links' && JSON.stringify(v).includes('"label":""')) { /* the store's filling in is the store's */ }
    else if (mf !== null && st.ok) { const want = isEmptyVal(st.value) ? 'EMPTY' : st.value; if (JSON.stringify(mf) !== JSON.stringify(want)) disagree.push(['different value', f, v, mf, want]); }
    // (2) whatever the store keeps, the manifest takes (except a lone surrogate half) and gives the same value: nothing the person has saved is unpublishable
    if (st.ok) {
      const back = viaManifest(f, st.value), want = isEmptyVal(st.value) ? 'EMPTY' : st.value;
      if (back === null || JSON.stringify(back) !== JSON.stringify(want)) disagree.push(['the stored value is not taken back', f, v, st.value, back]);
    }
  }
  ok('the manifest and the profile store agree on ' + battery + ' values over every text, list and orbit field (taken, refused and kept form)', disagree.length === 0, disagree.slice(0, 4));
  ok('the battery really contained values both ways (some taken, some refused, some empty)', (() => { let t = 0, r = 0, e = 0; cases.forEach(([f, v]) => { const m = viaManifest(f, v); if (m === null) r++; else if (m === 'EMPTY') e++; else t++; }); return t > 40 && r > 40 && e > 8; })());
  ok('the one deliberate difference: a lone surrogate half is refused here and kept by the profile store', (await viaStore('bio', 'a\ud800b')).ok === true && refusal(() => M.build(withPayload({ bio: 'a\ud800b' }, { bio: 'anyone' }))) !== null && refusal(() => M.build(withPayload({ bio: 'a\udc00' }, { bio: 'anyone' }))) !== null && viaManifest('bio', '\ud83d\ude00') === '\ud83d\ude00');
  ok('the text caps are the profile store\'s own numbers (taken from it, so a change there moves here)', (() => { const L = P.LIMITS; return viaManifest('displayName', 'x'.repeat(L.name)) !== null && viaManifest('displayName', 'x'.repeat(L.name + 1)) === null && viaManifest('bio', 'x'.repeat(L.bio + 1)) === null && viaManifest('pronouns', 'x'.repeat(L.pronouns + 1)) === null && viaManifest('links', Array.from({ length: L.links + 1 }, (_, i) => ({ label: 'a', url: 'https://a.example/' + i }))) === null && viaManifest('socialAccounts', Array.from({ length: L.accounts + 1 }, (_, i) => ({ platform: 'p' + i, url: 'https://a.example/' + i }))) === null && viaManifest('orbit', { spotlights: Array.from({ length: L.spotlights + 1 }, (_, i) => ({ label: 'l', handle: 'h' + i })) }) === null && viaManifest('links', [{ label: 'a', url: 'https://' + 'a'.repeat(L.url - 8) }]) !== 'EMPTY' && viaManifest('links', [{ label: 'a', url: 'https://' + 'a'.repeat(L.url - 7) }]) === null; })());
  // the badge rules against the badge store (not only the cap: every kind's refusals)
  const badgeCases = [badge('place'), badge('place', { label: '' }), badge('transit', { agency: '', label: '' }), badge('transit', { color: 'red' }), badge('team', { abbr: 'TOOLONG' }), badge('team', { abbr: '' }), badge('school', { textColor: '#002677' }), badge('library', { abbr: 'LONGER' }), badge('library', { abbr: 'ab1' }), { id: 'unk00001', kind: 'unknown', visibility: 'anyone', label: 'x' }, badge('place', { id: 'X' }), badge('place', { label: 'x'.repeat(100) }), badge('transit', { label: 'x'.repeat(100), agency: 'a'.repeat(100) }), badge('place', { extra: 'dropped' }), null, 'no', [], badge('team', { visibility: 'everyone' })];
  let bDis = [];
  for (let i = 0; i < badgeCases.length; i++) {
    const b = badgeCases[i], theirs = (() => { try { return B.clean([b]); } catch (e) { return null; } })();
    const mine = (() => { try { return M.build({ did: DID_A, seq: 1, time: TIME, badges: [b] }); } catch (e) { if (e.name !== 'ManifestError') throw e; return null; } })();
    if ((theirs === null) !== (mine === null)) bDis.push([i, b, theirs, mine && mine.manifest]);
    else if (theirs) { const t = theirs[0]; const w = {}; Object.keys(t).forEach((k) => { if (k !== 'id' && k !== 'visibility') w[k] = t[k]; }); if (t.visibility === 'anyone' && JSON.stringify(mine.manifest.items[0].value) !== JSON.stringify(w)) bDis.push(['value', i, mine.manifest.items[0].value, w]); }
  }
  ok('the badge rules are the badge store\'s: ' + badgeCases.length + ' good and bad badges are taken and refused together, with the same values', bDis.length === 0, bDis.slice(0, 3));
  ok('and an unknown extra key on a badge is dropped, as the badge store drops it', JSON.stringify(M.build({ did: DID_A, seq: 1, time: TIME, badges: [badge('place', { extra: 'x' })] }).manifest.items[0].value) === '{"kind":"place","label":"Oakland, CA"}');

  // ================================================================ pictures
  const pic = (u, field) => withPayload({ [field || 'avatarUrl']: u }, { [field || 'avatarUrl']: 'anyone' });
  refuses('a picture that is not a data: address is refused (an address to fetch is never taken)', () => M.build(pic('https://example.org/a.jpg')), /small jpeg, png or webp/);
  refuses('a gif and an svg are refused', () => M.build(pic('data:image/gif;base64,R0lGODlh')), /small jpeg, png or webp/);
  refuses('an svg is refused', () => M.build(pic('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')), /small jpeg, png or webp/);
  refuses('a picture that is not base64 is refused', () => M.build(pic('data:image/jpeg;base64,not base64!')), /small jpeg, png or webp/);
  refuses('a picture whose base64 is not whole groups of four is refused in words', () => M.build(pic('data:image/jpeg;base64,/9j/4AAQSk')), /whole groups of base64/);
  refuses('a picture that says jpeg and begins like a png is refused', () => M.build(pic(dataUrl('image/jpeg', PNG))), /does not begin like a jpeg/);
  refuses('a picture that says png and is text (a page) is refused', () => M.build(pic(dataUrl('image/png', Buffer.from('<html><script>alert(1)</script></html>')))), /does not begin like a png/);
  refuses('a webp that is only a riff header is refused', () => M.build(pic(dataUrl('image/webp', Buffer.from('RIFFxxxxWAVE')))), /does not begin like a webp/);
  refuses('a picture of no bytes at all is refused', () => M.build(pic('data:image/jpeg;base64,')), /small jpeg, png or webp/);
  refuses('bytes that begin like a png only in their first byte are refused', () => M.build(pic(dataUrl('image/png', Buffer.from([0x89, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])))), /does not begin like a png/);
  refuses('bytes that begin like a jpeg only in two bytes are refused', () => M.build(pic(dataUrl('image/jpeg', Buffer.from([0xff, 0xd8, 0, 0, 0])))), /does not begin like a jpeg/);
  ok('a badge may be called "banner" or "picture" beside the items of those names (an id is only unique within its kind)', (() => { try { const b = M.build(withPayload({ avatarUrl: dataUrl('image/jpeg', JPG), bannerUrl: dataUrl('image/png', PNG) }, { avatarUrl: 'anyone', bannerUrl: 'anyone' }, { badges: [badge('library', { id: 'banner' }), badge('library', { id: 'picture' })] })); return b.manifest.items.length === 4 && M.parse(b.bytes).items.length === 4; } catch (e) { return false; } })());
  refuses('a number is not a picture', () => M.build(pic(5)), /small jpeg, png or webp/);
  const L = M.limits();
  ok('the manifest limit is 64 KB and a manifest may have 33 items', L.manifestBytes === 65536 && L.items === 33);
  ok('the piece caps come from the profile store: three bytes for each four characters of its data: address', L.pictureBytes === Math.floor(P.LIMITS.avatar * 3 / 4) && L.bannerBytes === Math.floor(P.LIMITS.banner * 3 / 4) && L.pictureBytes === 225000 && L.bannerBytes === 300000);
  const prefix = 'data:image/jpeg;base64,'.length;
  const biggest = (cap) => Math.floor((cap - prefix) / 4) * 3;       // the most bytes a data: address of at most `cap` characters holds (whole groups of four)
  const bigPic = (n, mime) => picBytes(mime || 'image/jpeg', n, 3);
  const bigAvatar = bigPic(biggest(P.LIMITS.avatar)), bigBanner = bigPic(biggest(P.LIMITS.banner), 'image/png');
  const bigBuilt = built('the manifest with the largest pictures', () => M.build(withPayload({ avatarUrl: dataUrl('image/jpeg', bigAvatar), bannerUrl: dataUrl('image/png', bigBanner) }, { avatarUrl: 'anyone', bannerUrl: 'anyone' })));
  ok('the largest picture and banner the profile store would keep (' + bigAvatar.length + ' and ' + bigBanner.length + ' bytes) are taken and named by node\'s SHA-256', bigBuilt.manifest.items.length === 2 && bigBuilt.manifest.items[0].hash === sha256hex(bigAvatar) && bigBuilt.manifest.items[1].hash === sha256hex(bigBanner) && bigAvatar.length <= L.pictureBytes && bigBanner.length <= L.bannerBytes);
  ok('the largest ones together are more than the host\'s 512 KB request limit, but each alone is under it (so each goes in a request of its own)', bigAvatar.length + bigBanner.length > 512 * 1024 && bigAvatar.length < 512 * 1024 && bigBanner.length < 512 * 1024, [bigAvatar.length, bigBanner.length]);
  refuses('one group of four more than the profile store keeps is refused', () => M.build(pic('data:image/jpeg;base64,' + Buffer.from(bigPic(biggest(P.LIMITS.avatar) + 3)).toString('base64'))), /small jpeg, png or webp/);
  const bigStored = await viaStore('avatarUrl', dataUrl('image/jpeg', bigAvatar));
  ok('and the profile store itself keeps the largest picture and refuses the one past it', bigStored.ok === true && (await viaStore('avatarUrl', 'data:image/jpeg;base64,' + Buffer.from(bigPic(biggest(P.LIMITS.avatar) + 3)).toString('base64'))).ok === false);
  ok('the hash of the large piece is the same by this file\'s SHA-256, the platform\'s and node\'s', hexOf2(SHA.hash(bigAvatar)) === sha256hex(bigAvatar) && Buffer.from(await subtle.digest('SHA-256', bigAvatar)).toString('hex') === sha256hex(bigAvatar) && bigBuilt.manifest.items[0].hash === sha256hex(bigAvatar));
  function hexOf2(u8) { return Buffer.from(u8).toString('hex'); }

  // ================================================================ the size of the worst manifest
  const cjk = (n) => '\u6f22'.repeat(n);
  const worstPayload = {
    displayName: cjk(P.LIMITS.name), pronouns: cjk(P.LIMITS.pronouns), bio: cjk(P.LIMITS.bio), avatarUrl: dataUrl('image/jpeg', bigAvatar), bannerUrl: dataUrl('image/png', bigBanner),
    links: Array.from({ length: P.LIMITS.links }, () => ({ label: cjk(80), url: 'https://' + cjk(P.LIMITS.url - 8) })), sunSign: 'Sagittarius', moonSign: 'Sagittarius', risingSign: 'Sagittarius', ethAddress: '0x' + 'ab'.repeat(20),
    socialAccounts: Array.from({ length: P.LIMITS.accounts }, () => ({ platform: 'a'.repeat(24), url: 'https://' + cjk(P.LIMITS.url - 8) })),
    orbit: { status: { label: cjk(24), emoji: cjk(8) }, spotlights: Array.from({ length: P.LIMITS.spotlights }, (_, i) => ({ label: cjk(10), handle: cjk(64) })) }
  };
  const worstRow = Array.from({ length: B.LIMITS.max }, (_, i) => i === 0 ? { id: 'place001', kind: 'place', visibility: 'anyone', label: cjk(B.LIMITS.label) } : { id: 'line' + String(i).padStart(4, '0'), kind: 'transit', visibility: 'anyone', agency: cjk(B.LIMITS.agency), label: cjk(B.LIMITS.transitLabel), color: '#000000', textColor: '#FFFFFF' });
  const worst = built('the largest manifest', () => M.build({ did: DID_A, seq: M.limits().seq, time: TIME, profile: { payload: worstPayload, visibility: ALL_PUBLIC }, badges: worstRow, theme: { name: 'x'.repeat(64), visibility: 'anyone' } }));
  console.log('measured: the largest manifest the caps allow (every field at its cap in three-byte characters, twenty badges) is ' + worst.bytes.length + ' bytes; the limit is ' + L.manifestBytes + '; ' + worst.manifest.items.length + ' items; a small one is ' + s.bytes.length + ' bytes, a full ordinary one ' + F.bytes.length + ' bytes');
  ok('the largest manifest the caps allow fits the manifest limit with room to spare (under half), and has every item', worst.manifest.items.length === L.items && worst.bytes.length < L.manifestBytes / 2, worst.bytes.length);
  ok('and it is accepted again from its bytes', M.parse(worst.bytes).items.length === L.items);
  refuses('bytes over the manifest limit are refused as too large', () => M.parse(new Uint8Array(L.manifestBytes + 1).fill(32)), /too large/);

  // ================================================================ check(): every refusal, by name
  const good = () => clone(F.manifest);
  const bad = (name, mutate, re) => refuses(name, () => { const m = good(); mutate(m); M.check(m); }, re);
  bad('a manifest of another version is refused', (m) => { m.v = 2; }, /version 1/);
  bad('a version that is the text "1" is refused', (m) => { m.v = '1'; }, /version/);
  bad('a manifest with no identity is refused', (m) => { m.did = 'nobody'; }, /does not name an identity/);
  bad('an identity that is not text is refused', (m) => { m.did = 5; }, /does not name an identity/);
  [0, -1, 1.5, '1', null, 2147483648, NaN, Infinity].forEach((n) => bad('a sequence number of ' + JSON.stringify(n) + ' is refused', (m) => { m.seq = n; }, /sequence number/));
  ['2026-12-22', '2026-12-22T10:30:00Z', '2026-12-22T10:30:00.000+01:00', '2026-13-22T10:30:00.000Z', '2026-02-30T10:30:00.000Z', 'yesterday', 5, null, '2026-12-22T10:30:00.000z'].forEach((t) => bad('a time of ' + JSON.stringify(t) + ' is refused', (m) => { m.time = t; }, /time must be written like/));
  ok('a sequence number at the very limit (2147483647) is taken, one more is refused, and 2147483646 has a next', refusal(() => M.build(small({ seq: 2147483647 }))) === null && refusal(() => M.build(small({ seq: 2147483648 }))) !== null && (() => { try { return M.nextSeq(2147483646) === 2147483647; } catch (e) { return false; } })() && M.limits().seq === 2147483647);
  bad('a manifest with a key it does not have is refused by name', (m) => { m.extra = 1; }, /"extra"/);
  bad('a manifest with a missing key is refused by name', (m) => { delete m.seq; }, /missing "seq"/);
  bad('items that are not a list are refused', (m) => { m.items = {}; }, /must be a list/);
  bad('more items than a manifest can have are refused', (m) => { while (m.items.length <= L.items) m.items.push(clone(m.items[0])); }, /too many items/);
  bad('an item that is not an object is refused', (m) => { m.items[0] = 'x'; }, /Item 1 must be an object/);
  bad('an item of a kind that does not exist is refused', (m) => { m.items[0].kind = 'friend'; }, /Item 1 is not one of/);
  bad('an item that is a friend list is refused as a kind', (m) => { m.items.push({ kind: 'friends', id: 'all', value: [] }); }, /not one of/);
  bad('an item with a key it does not have is refused by name', (m) => { m.items[0].extra = 1; }, /"extra"/);
  bad('an item missing its value is refused by name', (m) => { delete m.items[0].value; }, /missing "value"/);
  bad('a field item for a field a manifest does not keep is refused', (m) => { m.items[0].id = 'passwordHint'; }, /not a profile field a manifest keeps/);
  bad('a field item whose id is not text is refused', (m) => { m.items[0].id = 5; }, /id must be text/);
  bad('an orbit with another id is refused', (m) => { m.items.find((i) => i.kind === 'orbit').id = 'planet'; }, /id must be "orbit"/);
  bad('a theme with another id is refused', (m) => { m.items.find((i) => i.kind === 'theme').id = 'work'; }, /id must be "home"/);
  bad('a picture with another id is refused', (m) => { m.items.find((i) => i.kind === 'picture').id = 'face'; }, /id must be "picture"/);
  bad('an item with the same kind and id twice is refused', (m) => { m.items.splice(1, 0, clone(m.items[0])); }, /appears twice/);
  bad('items out of their fixed order are refused', (m) => { const t = m.items[0]; m.items[0] = m.items[1]; m.items[1] = t; }, /not in the order/);
  bad('the theme before the fields is refused', (m) => { m.items.unshift(m.items.pop()); }, /not in the order/);
  bad('a badge row with the place not first is refused', (m) => { const bi = m.items.map((i, k) => i.kind === 'badge' ? k : -1).filter((k) => k >= 0); const t = m.items[bi[0]]; m.items[bi[0]] = m.items[bi[1]]; m.items[bi[1]] = t; }, /order|place/);
  bad('text with spaces at its ends is not the one form and is refused', (m) => { m.items[0].value = ' Maya R '; }, /one form/);
  bad('a bio with a carriage-return line break is not the one form and is refused', (m) => { m.items.find((i) => i.id === 'bio').value = 'a\r\nb'; }, /one form/);
  bad('an empty field is refused: an empty item is left out, not written', (m) => { m.items.find((i) => i.id === 'bio').value = ''; }, /nothing in it/);
  bad('an empty list is refused as an item', (m) => { m.items.find((i) => i.id === 'links').value = []; }, /nothing in it/);
  bad('an orbit with nothing in it is refused', (m) => { m.items.find((i) => i.kind === 'orbit').value = { status: null, spotlights: [] }; }, /nothing in it/);
  bad('a field that is too long is refused with the profile\'s sentence and its item', (m) => { m.items.find((i) => i.id === 'bio').value = 'x'.repeat(301); }, /Item 3: The bio is too long \(at most 300 characters\)/);
  bad('a link that is not a web address is refused', (m) => { m.items.find((i) => i.id === 'links').value[0].url = 'javascript:alert(1)'; }, /must start with http/);
  bad('a link with a key it does not have is not the one form and is refused', (m) => { m.items.find((i) => i.id === 'links').value[0].onclick = 'x'; }, /one form/);
  bad('a badge with a visibility inside its value is refused', (m) => { m.items.find((i) => i.kind === 'badge').value.visibility = 'friends'; }, /id and who-sees are not part/);
  bad('a badge with an id inside its value is refused', (m) => { m.items.find((i) => i.kind === 'badge').value.id = 'other001'; }, /id and who-sees are not part/);
  bad('a badge with an id that is not a badge id is refused', (m) => { m.items.find((i) => i.kind === 'badge').id = 'BAD ID'; }, /no valid id/);
  bad('a badge with a key its kind does not keep is not the one form', (m) => { m.items.find((i) => i.kind === 'badge').value.color = '#FF0000'; }, /one form/);
  bad('a badge whose colours do not read is refused', (m) => { const b = m.items.find((i) => i.id === 'team0001'); b.value.color = '#FFFFFF'; b.value.textColor = '#FFFFEE'; }, /hard to read/);
  bad('two places in the badges are refused', (m) => { m.items.splice(m.items.findIndex((i) => i.id === 'line0001'), 0, { kind: 'badge', id: 'place002', value: { kind: 'place', label: 'Elsewhere' } }); }, /only one place|order/);
  bad('a theme that is not a name is refused', (m) => { m.items.find((i) => i.kind === 'theme').value = 'a/b'; }, /theme's name must be/);
  bad('a picture with a kind that is not jpeg, png or webp is refused', (m) => { m.items.find((i) => i.kind === 'picture').mime = 'image/svg+xml'; }, /kind of picture must be/);
  [0, -5, 1.5, '3000', 225001, null].forEach((n) => bad('a picture of ' + JSON.stringify(n) + ' bytes is refused', (m) => { m.items.find((i) => i.kind === 'picture').size = n; }, /size must be/));
  bad('a banner of one byte over its cap is refused', (m) => { m.items.find((i) => i.kind === 'banner').size = L.bannerBytes + 1; }, /size must be/);
  ok('a banner of exactly its cap is taken', (() => { const m = good(); m.items.find((i) => i.kind === 'banner').size = L.bannerBytes; return refusal(() => M.check(m)) === null; })());
  ['abc', 'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 5, null, 'g'.repeat(64)].forEach((h) => bad('a hash of ' + JSON.stringify(String(h).slice(0, 12)) + ' is refused', (m) => { m.items.find((i) => i.kind === 'picture').hash = h; }, /hash must be 64 lowercase hex/));
  bad('a picture item with a value instead of bytes is refused by name', (m) => { m.items.find((i) => i.kind === 'picture').value = 'x'; }, /"value"/);
  bad('an inline item with a size is refused by name', (m) => { m.items[0].size = 5; }, /"size"/);
  refuses('not an object at all is refused', () => M.check(null), /must be an object/);
  refuses('a list is refused', () => M.check([]), /must be an object/);
  refuses('a __proto__ key in an item is refused by name', () => M.check(JSON.parse('{"v":1,"did":"' + DID_A + '","seq":1,"time":"' + TIME + '","items":[{"__proto__":{"a":1},"kind":"theme","id":"home","value":"x"}]}')), /__proto__/);

  // ================================================================ parse(): the bytes must BE the one form
  const raw = Buffer.from(F.bytes).toString();
  const parseText = (str) => () => M.parse(new Uint8Array(Buffer.from(str)));
  ok('the bytes of a built manifest parse', refusal(parseText(raw)) === null);
  refuses('spaces between the tokens are refused (the same meaning, another spelling)', parseText(raw.replace(',"items"', ', "items"')), /one form/);
  refuses('a line break at the end is refused', parseText(raw + '\n'), /one form/);
  refuses('the same keys in another order are refused', () => { const o = JSON.parse(raw), r = {}; ['v', 'time', 'seq', 'items', 'did'].forEach((k) => { r[k] = o[k]; }); M.parse(new Uint8Array(Buffer.from(JSON.stringify(r)))); }, /one form/);
  refuses('a repeated key is refused (the last would win and the first would be a second spelling)', parseText(raw.replace('"v":1}', '"v":1,"v":1}')), /one form/);
  refuses('a repeated seq with another value is refused', parseText(raw.replace('"seq":1,', '"seq":7,"seq":1,')), /one form/);
  refuses('a byte order mark in front is refused', () => M.parse(new Uint8Array(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(raw)]))), /not readable|not JSON/);
  refuses('bytes that are not UTF-8 are refused in words', () => M.parse(new Uint8Array(Buffer.concat([Buffer.from(raw.slice(0, 20)), Buffer.from([0xc3, 0x28]), Buffer.from(raw.slice(22))]))), /UTF-8/);
  refuses('a text that is not JSON is refused in words', parseText('hello'), /not JSON/);
  refuses('an empty input is refused in words', () => M.parse(new Uint8Array(0)), /not JSON/);
  refuses('JSON that is not a manifest is refused', parseText('[]'), /must be an object/);
  refuses('a string and not bytes is refused', () => M.parse(raw), /must arrive as bytes/);
  refuses('a Buffer-less plain array is refused', () => M.parse([1, 2, 3]), /must arrive as bytes/);
  refuses('input over the limit is refused before it is read', () => M.parse(new Uint8Array(L.manifestBytes + 1)), /too large/);
  refuses('very deep nesting is refused in words and does not crash', () => M.parse(new Uint8Array(Buffer.from('['.repeat(60000)))), /not JSON|must be an object/);
  refuses('an escaped spelling of a character is another spelling and is refused', parseText(raw.replace('"Maya R"', '"Maya\\u0020R"')), /one form/);
  refuses('a number written as 1.0 is refused', parseText(raw.replace('"seq":1', '"seq":1.0')), /one form/);

  // fuzz: damage the bytes of a manifest at random; whatever is taken must BE its own one form, and nothing may fail except in words
  let seed = 12345; const rnd = (n) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
  const base = [F.bytes, s.bytes, worst.bytes];
  let fuzzBad = null, fuzzTaken = 0, fuzzRefused = 0;
  for (let it = 0; it < 20000 && !fuzzBad; it++) {
    const src = base[it % base.length], b = Buffer.from(src), kind = rnd(5);
    let out = b;
    if (kind === 0) { out = Buffer.from(b); out[rnd(b.length)] ^= 1 << rnd(8); }
    else if (kind === 1) { const i = rnd(b.length); out = Buffer.concat([b.subarray(0, i), b.subarray(i + 1)]); }
    else if (kind === 2) { const i = rnd(b.length); out = Buffer.concat([b.subarray(0, i), Buffer.from([rnd(256)]), b.subarray(i)]); }
    else if (kind === 3) { out = b.subarray(0, rnd(b.length)); }
    else { const i = rnd(b.length), j = rnd(b.length); out = Buffer.from(b); const t = out[i]; out[i] = out[j]; out[j] = t; }
    try { const m = M.parse(new Uint8Array(out)); fuzzTaken++; if (!Buffer.from(M.bytes(m)).equals(out)) fuzzBad = ['taken but not its own form', out.toString().slice(0, 200)]; }
    catch (e) { fuzzRefused++; if (e.name !== 'ManifestError') fuzzBad = ['not a refusal', String(e && e.stack).slice(0, 300), out.toString().slice(0, 120)]; }
  }
  ok('20,000 damaged copies: each is refused in words or is exactly its own one form (taken ' + fuzzTaken + ', refused ' + fuzzRefused + ')', !fuzzBad, fuzzBad);
  ok('the fuzz refused most and also took some (a bit flipped in a digit of the sequence number is another valid manifest)', fuzzRefused > 15000 && fuzzTaken > 0, [fuzzRefused, fuzzTaken]);

  // ================================================================ sequence and comparing
  ok('the first sequence number is 1 and each next is one more', M.nextSeq() === 1 && M.nextSeq(null) === 1 && M.nextSeq(0) === 1 && M.nextSeq(1) === 2 && M.nextSeq(41) === 42);
  refuses('a sequence number past the limit has no next', () => M.nextSeq(2147483647), /sequence number/);
  refuses('a previous number that is not a whole number is refused', () => M.nextSeq(1.5), /sequence number/);
  refuses('a previous number that is negative is refused', () => M.nextSeq(-3), /sequence number/);
  const m1 = M.build(small({ seq: 1 })).manifest, m2 = M.build(small({ seq: 2 })).manifest, m1b = M.build(small({ seq: 1, profile: { payload: { bio: 'Other' }, visibility: { bio: 'anyone' } } })).manifest;
  ok('a manifest with a higher number is newer than the one held, a lower one older', M.compare(m1, m2) === 'newer' && M.compare(m2, m1) === 'older');
  ok('the same manifest is the same', M.compare(m1, clone(m1)) === 'same');
  ok('two with one number and different content are a conflict, not quietly one of them', M.compare(m1, m1b) === 'conflict' && M.compare(m1b, m1) === 'conflict');
  ok('the time alone does not make a manifest newer: same number, other time is a conflict', M.compare(m1, M.build(small({ seq: 1, time: '2026-12-23T10:30:00.000Z' })).manifest) === 'conflict');
  refuses('manifests of two identities are not compared', () => M.compare(m1, M.build(small({ did: DID_B })).manifest), /not of the same identity/);
  refuses('a manifest that is not one is not compared', () => M.compare(m1, { v: 1 }), /missing|manifest/);

  // ================================================================ pieces: what is named, what is missing, what arrived
  const named = M.pieces(F.manifest);
  ok('the pieces a manifest names are listed with kind, kind of picture, size and hash, in its order', JSON.stringify(named) === JSON.stringify([{ kind: 'picture', mime: 'image/jpeg', size: JPG.length, hash: sha256hex(JPG) }, { kind: 'banner', mime: 'image/png', size: PNG.length, hash: sha256hex(PNG) }]));
  ok('a manifest with no pictures names no pieces', M.pieces(s.manifest).length === 0 && M.missing(s.manifest, []).length === 0);
  ok('with nothing held both pieces are missing, each with its size', JSON.stringify(M.missing(F.manifest, [])) === JSON.stringify([{ hash: sha256hex(JPG), size: JPG.length }, { hash: sha256hex(PNG), size: PNG.length }]) && M.missing(F.manifest).length === 2 && M.missing(F.manifest, null).length === 2);
  ok('a piece held (as a list or as an object by hash) is not asked for again: a changed bio does not make the banner travel', JSON.stringify(M.missing(F.manifest, [sha256hex(JPG)])) === JSON.stringify([{ hash: sha256hex(PNG), size: PNG.length }]) && M.missing(F.manifest, { [sha256hex(JPG)]: true, [sha256hex(PNG)]: 1 }).length === 0);
  ok('the next manifest after a bio change asks for no piece when the host holds the last ones', (() => { const next = M.build(full({ seq: 2, profile: { payload: Object.assign(payload(), { bio: 'New bio' }), visibility: ALL_PUBLIC } })).manifest; return M.missing(next, M.pieces(F.manifest).map((p) => p.hash)).length === 0; })());
  refuses('what is held must be a list or an object', () => M.missing(F.manifest, 'abc'), /list or an object/);
  ok('every piece present and right is accepted', M.verifyPieces(F.manifest, F.pieces) === true && M.verifyPieces(s.manifest, {}) === true);
  refuses('a piece that is missing is refused naming which', () => M.verifyPieces(F.manifest, { [sha256hex(JPG)]: JPG }), /banner is named by the manifest but its bytes are missing/);
  refuses('a piece that came and is not named is refused', () => M.verifyPieces(F.manifest, Object.assign({}, F.pieces, { ['ab'.repeat(32)]: Buffer.from('x') })), /does not name/);
  refuses('a piece with one byte changed is refused by its hash', () => { const j = new Uint8Array(JPG); j[100] ^= 1; M.verifyPieces(F.manifest, { [sha256hex(JPG)]: j, [sha256hex(PNG)]: PNG }); }, /hash differs/);
  refuses('a piece of another length is refused by its size before its hash is read', () => M.verifyPieces(F.manifest, { [sha256hex(JPG)]: new Uint8Array(JPG.subarray(0, 10)), [sha256hex(PNG)]: PNG }), /is 10 bytes, not the 3000/);
  refuses('bytes under the right hash that do not begin like the picture are refused', () => {
    const fake = Buffer.from('<html>' + 'x'.repeat(30) + '</html>'), item = { kind: 'picture', id: 'picture', mime: 'image/jpeg', size: fake.length, hash: sha256hex(fake) };
    M.verifyPiece(item, new Uint8Array(fake));
  }, /does not begin like a jpeg/);
  refuses('a piece that is text and not bytes is refused', () => M.verifyPiece(picItem, 'text'), /must be bytes/);
  refuses('an item that has no separate bytes is not a piece', () => M.verifyPiece(F.manifest.items[0], JPG), /no separate bytes/);
  ok('a single piece is verified against its item', M.verifyPiece(picItem, new Uint8Array(JPG)) === true && M.verifyPiece(banItem, new Uint8Array(PNG)) === true);
  refuses('the pieces must be an object', () => M.verifyPieces(F.manifest, null), /keyed by hash/);

  // ================================================================ what this file is not
  const src = fs.readFileSync(path.join(SHELL, 'keo-manifest.js'), 'utf8').replace(/\/\/.*$/gm, '');
  ok('the file does not reach for the network, a disk or a session (source text: weak)', !/\b(fetch|XMLHttpRequest|WebSocket|indexedDB|localStorage|sessionWorldKey|keoIdentity|signWithDevice|postMessage)\b/.test(src));
  ok('there is no item kind for a friend, a chat, a file, a setting or a key', M.KINDS.join() === 'field,orbit,picture,banner,badge,theme' && M.FIELDS.join() === 'displayName,pronouns,bio,links,sunSign,moonSign,risingSign,ethAddress,socialAccounts');
  refuses('what a manifest is built from takes no friends, files, keys or secrets (named and refused)', () => M.build(Object.assign(full(), { friends: ['x'] })), /"friends" is not something a manifest is built from/);
  refuses('nor an account secret', () => M.build(Object.assign(full(), { accountSecret: 'x' })), /"accountSecret"/);
  refuses('nor a key given with the profile', () => M.build(full({ profile: { payload: payload(), visibility: ALL_PUBLIC, sessionKey: 'k' } })), /"sessionKey" is not part of what is given for the profile/);
  ok('the version and the visibility choices exported are what the badge store has', M.VERSION === 1 && JSON.stringify(M.VISIBILITY) === JSON.stringify(B.VISIBILITY));
  ok('the time defaults to now (an ISO text in the present) when it is not given', (() => { const t = M.build({ did: DID_A, seq: 1 }).manifest.time; return /^\d{4}-\d\d-\d\dT/.test(t) && Math.abs(Date.parse(t) - Date.now()) < 5000; })());
  refuses('a manifest cannot be built for something that is not an identity', () => M.build({ did: 'me', seq: 1, time: TIME }), /does not name an identity/);
  refuses('nor with no sequence number', () => M.build({ did: DID_A, time: TIME }), /sequence number/);
  refuses('nor with a bad time', () => M.build({ did: DID_A, seq: 1, time: 'now' }), /time must be written like/);
  refuses('nor from nothing', () => M.build(null), /must be an object/);

  // the hash really is made by shell/keo-sha256.js: a stand-in put in its place, and a fresh copy of the manifest file, hashes through the stand-in
  ok('hashing goes through keo-sha256.js (a stand-in for it, loaded under the same path, changes every hash)', (() => {
    const shaPath = require.resolve(path.join(SHELL, 'keo-sha256.js')), manPath = require.resolve(path.join(SHELL, 'keo-manifest.js'));
    const savedSha = require.cache[shaPath], savedMan = require.cache[manPath];
    try {
      require.cache[shaPath] = { id: shaPath, filename: shaPath, loaded: true, exports: { hash: () => new Uint8Array(32).fill(7) } };
      delete require.cache[manPath];
      const M2 = require(manPath), b = M2.build(withPayload({ avatarUrl: dataUrl('image/jpeg', JPG) }, { avatarUrl: 'anyone' }));
      return b.manifest.items[0].hash === '07'.repeat(32) && b.hash === '07'.repeat(32) && M2.digest(b.manifest) === '07'.repeat(32);
    } finally { require.cache[shaPath] = savedSha; require.cache[manPath] = savedMan; }
  })());

  // measured, not checked: the cost of the hash this file uses on the largest piece
  const t0 = process.hrtime.bigint(); for (let i = 0; i < 5; i++) SHA.hash(bigBanner); const t1 = process.hrtime.bigint();
  const t2 = process.hrtime.bigint(); for (let i = 0; i < 5; i++) sha256hex(bigBanner); const t3 = process.hrtime.bigint();
  console.log('measured (node ' + process.version + ', one machine, 5 runs each): hashing the largest banner (' + bigBanner.length + ' bytes) takes about ' + (Number(t1 - t0) / 5e6).toFixed(1) + ' ms with keo-sha256.js and ' + (Number(t3 - t2) / 5e6).toFixed(2) + ' ms with node\'s own; building the full manifest with both pictures takes about ' + (() => { const a = process.hrtime.bigint(); for (let i = 0; i < 5; i++) M.build(full()); return (Number(process.hrtime.bigint() - a) / 5e6).toFixed(1); })() + ' ms');

  console.log((process.exitCode ? 'FAILED' : 'PASSED') + ' ' + passed + ' checks');
})().catch((e) => { console.error('FAIL the test stopped before its end: ' + String(e && e.message).slice(0, 200)); console.error('CRASH', e && e.stack || e); process.exit(2); });
