// Node test for keo-profile.js (the identity's own profile, kept sealed on this device): no browser, no authenticator. The backend is the
// in-memory one, whose contents the tests inspect as the "disk".
// Usage: node keo-profile-test.js
const path = require('path');
const P = require(path.join(__dirname, '..', 'shell', 'keo-profile.js'));
const subtle = globalThis.crypto.subtle;
let passed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
const refused = async (p) => { try { await p; return null; } catch (e) { return e.message; } };
const DID_A = 'did:keo:' + 'a'.repeat(52) + ':' + 'A'.repeat(43), DID_B = 'did:keo:' + 'b'.repeat(52) + ':' + 'B'.repeat(43);
const newKey = () => subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
// A small real-looking picture address (the bytes are not a decodable image: the store checks the shape, the browser decodes).
const jpeg = (n) => 'data:image/jpeg;base64,' + 'QUJD'.repeat(n || 8);

(async () => {
  const key = await newKey();
  const mk = (o) => { o = o || {}; const backend = o.backend || P.memoryBackend(); return { backend, store: P.create({ backend, key: o.key || key, did: o.did || DID_A, now: o.now }) }; };

  // ================================================================ nothing kept yet
  const S1 = mk();
  const g0 = await S1.store.get('Maya');
  ok('a profile nobody wrote answers the webName as the name and says nothing was stored', g0.payload.displayName === 'Maya' && g0.stored === false && g0.nameFromWebName === true && g0.updated === null);
  ok('and every other field is empty', g0.payload.bio === '' && g0.payload.avatarUrl === null && g0.payload.links.length === 0 && g0.payload.orbit.status === null && g0.payload.socialAccounts.length === 0);
  ok('asking wrote nothing to the disk', Object.keys(S1.backend.all()).length === 0);

  // ================================================================ a first save, read back
  const s1 = await S1.store.set({ displayName: 'Maya R', bio: 'Line one\nLine two', pronouns: 'she/her' }, 'Maya');
  ok('a save answers what a read would', s1.payload.displayName === 'Maya R' && s1.payload.bio === 'Line one\nLine two' && s1.stored === true && s1.nameFromWebName === false);
  const g1 = await S1.store.get('Maya');
  ok('a new store over the same disk reads it back', (await mk({ backend: S1.backend }).store.get('Maya')).payload.bio === 'Line one\nLine two' && g1.payload.pronouns === 'she/her');
  ok('the time of the first save and of the last are kept', typeof g1.created === 'string' && g1.created === g1.updated);

  // ================================================================ a second save changes only what it names
  let tick = 0;
  const S2 = mk({ now: () => '2026-11-2' + (tick++) + 'T00:00:00.000Z' });
  await S2.store.set({ displayName: 'One', bio: 'bio', sunSign: 'Leo' });
  const s2 = await S2.store.set({ bio: 'changed' });
  ok('a second save keeps the fields it did not name', s2.payload.displayName === 'One' && s2.payload.sunSign === 'Leo' && s2.payload.bio === 'changed');
  ok('the first date stays and the last date moves', s2.created === '2026-11-20T00:00:00.000Z' && s2.updated === '2026-11-21T00:00:00.000Z', [s2.created, s2.updated]);
  ok('the whole payload a window sends back (every field, and updatedAt it was given) is taken', !!(await S2.store.set({ displayName: 'One', pronouns: '', bio: 'changed', avatarUrl: null, bannerUrl: null, links: [], sunSign: 'Leo', moonSign: '', risingSign: '', ethAddress: '', socialAccounts: [], orbit: { status: null, spotlights: [] }, updatedAt: 'now' })));
  ok('updatedAt from a caller is never kept as the store\'s date', (await S2.store.get('x')).updated !== 'now');

  // ================================================================ the name
  const S3 = mk();
  await S3.store.set({ displayName: '' });
  ok('an empty name is not stored: the webName shows (and shows a rename)', (await S3.store.get('Maya')).payload.displayName === 'Maya' && (await S3.store.get('Maya Two')).payload.displayName === 'Maya Two');
  await S3.store.set({ displayName: 'Maya' }, 'Maya');
  ok('saving the name the window showed (the webName) keeps it as "none written", so a rename still shows through', (await S3.store.get('Maya')).nameFromWebName === true && (await S3.store.get('Mayo')).payload.displayName === 'Mayo');
  await S3.store.set({ displayName: 'Maya Two' }, 'Maya');
  ok('a name that differs from the webName is kept as written, and a rename does not change it', (await S3.store.get('Mayo')).payload.displayName === 'Maya Two' && (await S3.store.get('Mayo')).nameFromWebName === false);
  const didAsName = await refused(S3.store.set({ displayName: DID_A }));     // a refusal must fail the check below, not end the run
  ok('a name that is the identity\'s own DID (what the window sends for "no name") is taken as none', didAsName === null && (await S3.store.get('Maya')).payload.displayName === 'Maya', didAsName);
  await S3.store.set({ displayName: '  Padded  ' });
  ok('a name is trimmed', (await S3.store.get('x')).payload.displayName === 'Padded');
  ok('a name of 65 characters is refused, 64 is kept', /too long/.test(await refused(S3.store.set({ displayName: 'x'.repeat(65) }))) && (await S3.store.set({ displayName: 'x'.repeat(64) })).payload.displayName.length === 64);
  ok('a name with a line break or a control character is refused', !!(await refused(S3.store.set({ displayName: 'a\nb' }))) && !!(await refused(S3.store.set({ displayName: 'a\u0007b' }))) && !!(await refused(S3.store.set({ displayName: 'a\u0000b' }))));
  ok('a name that is not text is refused', !!(await refused(S3.store.set({ displayName: 5 }))) && !!(await refused(S3.store.set({ displayName: null }))) && !!(await refused(S3.store.set({ displayName: { a: 1 } }))));

  // ================================================================ bio and pronouns
  ok('a bio of 301 characters is refused, 300 is kept', /too long/.test(await refused(S3.store.set({ bio: 'b'.repeat(301) }))) && (await S3.store.set({ bio: 'b'.repeat(300) })).payload.bio.length === 300);
  ok('a bio keeps its line breaks and drops carriage returns', (await S3.store.set({ bio: 'a\r\nb\rc' })).payload.bio === 'a\nb\nc');
  ok('a bio with a control character is refused', !!(await refused(S3.store.set({ bio: 'a\u0001' }))));
  ok('pronouns over 40 characters are refused', !!(await refused(S3.store.set({ pronouns: 'p'.repeat(41) }))));

  // ================================================================ pictures
  const S4 = mk();
  ok('a small jpeg picture is kept as it is', (await S4.store.set({ avatarUrl: jpeg(8) })).payload.avatarUrl === jpeg(8));
  ok('a png and a webp picture are kept', !!(await S4.store.set({ bannerUrl: 'data:image/png;base64,QUJD' })) && !!(await S4.store.set({ bannerUrl: 'data:image/webp;base64,QUJD' })));
  ok('null removes a picture', (await S4.store.set({ avatarUrl: null })).payload.avatarUrl === null);
  ok('an empty text removes a picture, too (what the window sends when its box is empty)', (await S4.store.set({ avatarUrl: jpeg(2) }), (await S4.store.set({ avatarUrl: '' })).payload.avatarUrl === null));
  for (const [name, v] of [['an address on the web', 'https://example.com/a.jpg'], ['an svg picture (it can carry a script)', 'data:image/svg+xml;base64,QUJD'], ['a data address of something else', 'data:text/html;base64,QUJD'],
    ['a picture that is not base64', 'data:image/jpeg;base64,not base 64!'], ['a picture with no data', 'data:image/jpeg;base64,'], ['a javascript address', 'javascript:alert(1)'], ['a number', 7]]) {
    ok('the picture refused: ' + name, !!(await refused(S4.store.set({ avatarUrl: v }))));
  }
  ok('an avatar over the size limit is refused', /small jpeg/.test(await refused(S4.store.set({ avatarUrl: 'data:image/jpeg;base64,' + 'A'.repeat(P.LIMITS.avatar) }))));
  ok('a banner over its own limit is refused, one under it is kept', !!(await refused(S4.store.set({ bannerUrl: 'data:image/jpeg;base64,' + 'A'.repeat(P.LIMITS.banner) }))) && !!(await S4.store.set({ bannerUrl: 'data:image/jpeg;base64,' + 'A'.repeat(P.LIMITS.banner - 30) })));

  // ================================================================ links
  const S5 = mk();
  const l1 = await S5.store.set({ links: [{ label: 'My site', url: 'https://example.org/me' }, { url: 'http://www.example.com/' }] });
  ok('links are kept; a link with no label is labelled by its address', l1.payload.links[0].label === 'My site' && l1.payload.links[1].label === 'example.com' && l1.payload.links[1].url === 'http://www.example.com/', l1.payload.links);
  ok('four links are refused', /too many/.test(await refused(S5.store.set({ links: [1, 2, 3, 4].map((i) => ({ url: 'https://e.org/' + i })) }))));
  for (const u of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.org', 'example.org', 'https://exa mple.org', 'https://a.org/\u0001', '']) {
    ok('a link refused: ' + JSON.stringify(u), !!(await refused(S5.store.set({ links: [{ url: u }] }))));
  }
  ok('a link that is not an object, and links that are not a list, are refused', !!(await refused(S5.store.set({ links: ['https://e.org'] }))) && !!(await refused(S5.store.set({ links: 'https://e.org' }))));
  ok('a link longer than 300 characters is refused', !!(await refused(S5.store.set({ links: [{ url: 'https://e.org/' + 'a'.repeat(300) }] }))));

  // ================================================================ signs, wallet, accounts, orbit
  const S6 = mk();
  ok('the twelve signs are kept and an empty one clears', (await S6.store.set({ sunSign: 'Aries', moonSign: 'Pisces', risingSign: 'Capricorn' })).payload.moonSign === 'Pisces' && (await S6.store.set({ moonSign: '' })).payload.moonSign === '');
  ok('a sign that is not one of the twelve is refused', !!(await refused(S6.store.set({ sunSign: 'Ophiuchus' }))) && !!(await refused(S6.store.set({ sunSign: 'leo' }))));
  const eth = '0x' + 'aB'.repeat(20);
  ok('a wallet address of 0x and forty hex digits is kept; empty clears', (await S6.store.set({ ethAddress: eth })).payload.ethAddress === eth && (await S6.store.set({ ethAddress: '' })).payload.ethAddress === '');
  ok('a wallet address that is short, long or not hex is refused', !!(await refused(S6.store.set({ ethAddress: '0x12' }))) && !!(await refused(S6.store.set({ ethAddress: '0x' + 'g'.repeat(40) }))) && !!(await refused(S6.store.set({ ethAddress: eth + '0' }))));
  const acc = (await S6.store.set({ socialAccounts: [{ platform: 'sitea', url: 'https://a.example.org/maya' }, { platform: 'siteb', url: 'https://b.example.org/profile/maya' }] })).payload.socialAccounts;
  ok('accounts are kept as a platform and an address', acc.length === 2 && acc[0].platform === 'sitea' && acc[1].url === 'https://b.example.org/profile/maya');
  ok('six accounts, a platform with a capital or a slash, and a script address are refused', !!(await refused(S6.store.set({ socialAccounts: [1, 2, 3, 4, 5, 6].map((i) => ({ platform: 'sitea', url: 'https://g.example.org/' + i })) }))) && !!(await refused(S6.store.set({ socialAccounts: [{ platform: 'SiteA', url: 'https://g.com' }] }))) && !!(await refused(S6.store.set({ socialAccounts: [{ platform: '../x', url: 'https://g.com' }] }))) && !!(await refused(S6.store.set({ socialAccounts: [{ platform: 'sitea', url: 'javascript:1' }] }))));
  const orb = (await S6.store.set({ orbit: { status: { label: 'Single', emoji: '✨' }, spotlights: [{ label: 'Band', handle: '@someone' }, { label: '', handle: 'x' }, { label: 'Book', handle: '' }] } })).payload.orbit;
  ok('an orbit keeps its status; a spotlight needs both a label and a name, and a leading @ is dropped', orb.status.label === 'Single' && orb.spotlights.length === 1 && orb.spotlights[0].handle === 'someone', orb);
  ok('an orbit with no status is kept as none', (await S6.store.set({ orbit: { status: null, spotlights: [] } })).payload.orbit.status === null);
  ok('four spotlights, a spotlight label over 10 characters and an orbit that is a list are refused', !!(await refused(S6.store.set({ orbit: { status: null, spotlights: [1, 2, 3, 4].map((i) => ({ label: 'l', handle: 'h' + i })) } }))) && !!(await refused(S6.store.set({ orbit: { status: null, spotlights: [{ label: 'x'.repeat(11), handle: 'h' }] } }))) && !!(await refused(S6.store.set({ orbit: [] }))));

  // ================================================================ keys that are not profile fields
  const S7 = mk();
  const unk = await refused(S7.store.set({ displayName: 'Z', isAdmin: true }));
  ok('a key that is not a profile field is refused by name', /"isAdmin"/.test(unk || ''), unk);
  ok('and nothing of that save was kept (the field before it in the same call too)', (await S7.store.get('L')).stored === false);
  ok('the fields a host keeps beside the profile (location, homestar, accountX25519Pub) are refused too, not dropped', !!(await refused(S7.store.set({ location: 'x' }))) && !!(await refused(S7.store.set({ homestar: {} }))) && !!(await refused(S7.store.set({ accountX25519Pub: 'k' }))));
  ok('a payload that is not an object is refused', !!(await refused(S7.store.set(null))) && !!(await refused(S7.store.set('bio'))) && !!(await refused(S7.store.set([]))));
  ok('"__proto__" and "constructor" are not fields', !!(await refused(S7.store.set(JSON.parse('{"__proto__":{"x":1}}')))) && !!(await refused(S7.store.set({ constructor: 1 }))));

  // ================================================================ a refused save leaves the kept profile alone
  const S8 = mk();
  await S8.store.set({ displayName: 'Keep', bio: 'keep me' });
  const before = JSON.stringify(S8.backend.all()[DID_A].ct);
  await refused(S8.store.set({ bio: 'new', links: [{ url: 'javascript:1' }] }));
  ok('after a refused save the same record is on the disk and reads as before', JSON.stringify(S8.backend.all()[DID_A].ct) === before && (await S8.store.get('x')).payload.bio === 'keep me');

  // ================================================================ sealed on the disk
  const S9 = mk();
  await S9.store.set({ displayName: 'Secret Name', bio: 'a private sentence about my day', links: [{ url: 'https://private.example/page' }], avatarUrl: jpeg(8) });
  const rec = S9.backend.all()[DID_A];
  const raw = Buffer.from(rec.ct).toString('latin1') + Buffer.from(rec.iv).toString('latin1') + Object.keys(S9.backend.all()).join();
  ok('the record is only { iv, ct }', Object.keys(rec).sort().join() === 'ct,iv' && rec.iv.length === 12);
  ok('no word of the profile can be found on the disk (name, bio, link, picture)', !/Secret|private|sentence|data:image|example/.test(raw));
  ok('two saves of the same words are not the same bytes on the disk (a fresh iv each time)', await (async () => { const a = JSON.stringify(Array.from(S9.backend.all()[DID_A].ct)); await S9.store.set({ bio: 'a private sentence about my day' }); return a !== JSON.stringify(Array.from(S9.backend.all()[DID_A].ct)); })());
  // wrong identity (a record moved to another identity's place), wrong key, a changed byte
  const moved = P.memoryBackend(); await moved.put(DID_B, rec);
  ok('a record moved to another identity cannot be read there', /could not be decrypted/.test(await refused(P.create({ backend: moved, key, did: DID_B }).get('x'))));
  ok('a record read with another key is refused', /could not be decrypted/.test(await refused(mk({ backend: S9.backend, key: await newKey() }).store.get('x'))));
  const flipped = P.memoryBackend(); const ct2 = new Uint8Array(rec.ct); ct2[5] ^= 1; await flipped.put(DID_A, { iv: rec.iv, ct: ct2 });
  ok('a record with one changed byte is refused', /could not be decrypted/.test(await refused(P.create({ backend: flipped, key, did: DID_A }).get('x'))));
  ok('another identity on the same disk has none of it', (await mk({ backend: S9.backend, did: DID_B }).store.get('Bee')).stored === false);

  // a record sealed with the right key whose content this file would never write is refused on reading
  const aad = new TextEncoder().encode('keo-profile\n' + DID_A);
  const forge = async (obj) => { const iv = crypto.getRandomValues(new Uint8Array(12)); const b = P.memoryBackend(); await b.put(DID_A, { iv, ct: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, new TextEncoder().encode(JSON.stringify(obj)))) }); return P.create({ backend: b, key, did: DID_A }); };
  ok('a sealed record with a field that is not a profile field is refused when read', !!(await refused((await forge({ v: 1, payload: { rogue: 1 }, created: 'a', updated: 'b' })).get('x'))));
  ok('a sealed record with a script address as its picture is refused when read', !!(await refused((await forge({ v: 1, payload: { avatarUrl: 'javascript:1' }, created: 'a', updated: 'b' })).get('x'))));
  ok('a sealed record of another version is refused', !!(await refused((await forge({ v: 2, payload: {}, created: 'a', updated: 'b' })).get('x'))));
  ok('a sealed record that is not JSON is refused', await (async () => { const iv = crypto.getRandomValues(new Uint8Array(12)); const b = P.memoryBackend(); await b.put(DID_A, { iv, ct: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, new TextEncoder().encode('not json'))) }); return !!(await refused(P.create({ backend: b, key, did: DID_A }).get('x'))); })());

  // ================================================================ two saves at once
  const S10 = mk();
  await Promise.all([S10.store.set({ bio: 'from one' }), S10.store.set({ pronouns: 'from two' }), S10.store.set({ sunSign: 'Virgo' })]);
  const g10 = (await S10.store.get('x')).payload;
  ok('three saves started together are all kept (none starts from a record the others have not written)', g10.bio === 'from one' && g10.pronouns === 'from two' && g10.sunSign === 'Virgo', g10);
  const r = await refused(Promise.all([S10.store.set({ bio: 'x' }), S10.store.set({ sunSign: 'nope' })]));
  ok('a refused save in the middle does not stop the ones after it', !!r && (await S10.store.set({ moonSign: 'Leo' })).payload.moonSign === 'Leo');

  // ================================================================ who sees each field (P-1 of publishing a snapshot)
  const M = require(path.join(__dirname, '..', 'shell', 'keo-manifest.js'));
  const SV = mk();
  const v0 = await SV.store.get('Vee');
  ok('with nothing kept every field is private, and every field is named', !!v0.visibility && P.FIELDS.every((k) => v0.visibility[k] === 'private') && Object.keys(v0.visibility).length === P.FIELDS.length, v0.visibility);
  ok('the module names the four choices, in the badges\' order', JSON.stringify(P.VISIBILITY) === JSON.stringify(['anyone', 'friends', 'orbit', 'private']));
  ok('the choices are the manifest\'s own four', JSON.stringify(P.VISIBILITY) === JSON.stringify(M.VISIBILITY));
  const vs1 = await SV.store.set({ bio: 'hello', pronouns: 'they' }, 'Vee');
  ok('a save that names no choice leaves every field private', P.FIELDS.every((k) => vs1.visibility[k] === 'private'), vs1.visibility);
  const vs2 = await SV.store.set({}, 'Vee', { bio: 'anyone', orbit: 'friends' });
  ok('a choice alone (no field changes) is kept and given back for every field', vs2.visibility.bio === 'anyone' && vs2.visibility.orbit === 'friends' && vs2.visibility.pronouns === 'private' && vs2.payload.bio === 'hello', vs2.visibility);
  ok('a read from a new store over the same disk gives the same choices', JSON.stringify((await mk({ backend: SV.backend }).store.get('Vee')).visibility) === JSON.stringify(vs2.visibility));
  const vs3 = await SV.store.set({ bio: 'changed' }, 'Vee');
  ok('a save of a field that names no choice keeps the choices already made', vs3.visibility.bio === 'anyone' && vs3.visibility.orbit === 'friends');
  const vs4 = await SV.store.set({}, 'Vee', { bio: 'orbit' });
  ok('a choice names only what changes: the others stay', vs4.visibility.bio === 'orbit' && vs4.visibility.orbit === 'friends');
  const vs5 = await SV.store.set({ pronouns: 'she' }, 'Vee', { pronouns: 'anyone' });
  ok('a field and its choice can be saved together', vs5.payload.pronouns === 'she' && vs5.visibility.pronouns === 'anyone');
  const vs6 = await SV.store.set({}, 'Vee', { bio: 'private', orbit: 'private', pronouns: 'private' });
  ok('choosing private again takes a field back', P.FIELDS.every((k) => vs6.visibility[k] === 'private'), vs6.visibility);
  ok('only choices that are not private are stored (one stored form)', await (async () => {
    const SS = mk(); await SS.store.set({ bio: 'x' }, 'L', { bio: 'private', sunSign: 'anyone' });
    const raw = SS.backend.all()[DID_A], dec = await subtle.decrypt({ name: 'AES-GCM', iv: raw.iv, additionalData: new TextEncoder().encode('keo-profile\n' + DID_A) }, key, raw.ct);
    return JSON.stringify(JSON.parse(new TextDecoder().decode(dec)).visibility) === JSON.stringify({ sunSign: 'anyone' });
  })());
  const nullErr = await refused(SV.store.set({ bio: 'n' }, 'Vee', null)), undefErr = await refused(SV.store.set({ bio: 'u' }, 'Vee', undefined));
  ok('a choice with null or undefined means no change (nothing refused, nothing changed)', nullErr === null && undefErr === null && (await SV.store.get('Vee')).visibility.bio === 'private', [nullErr, undefErr]);

  // what is refused (and nothing of the same save is written)
  const SR = mk();
  await SR.store.set({ bio: 'kept' }, 'L', { bio: 'anyone' });
  const beforeWho = JSON.stringify(SR.backend.all()[DID_A].ct);
  for (const [name, who] of [['a field that is not a profile field', { rogue: 'anyone' }], ['the badges as a field', { badges: 'anyone' }], ['updatedAt', { updatedAt: 'anyone' }],
    ['a choice that is not one of the four', { bio: 'public' }], ['a choice in capitals', { bio: 'Anyone' }], ['an empty choice', { bio: '' }], ['a number', { bio: 1 }], ['null', { bio: null }], ['a list', { bio: ['anyone'] }],
    ['a list as the whole', ['bio']], ['text as the whole', 'anyone'], ['a number as the whole', 7], ['a __proto__ key', JSON.parse('{"__proto__":"anyone"}')], ['constructor', { constructor: 'anyone' }]]) {
    const msg = await refused(SR.store.set({ bio: 'should not be kept' }, 'L', who));
    ok('who-sees refused: ' + name, !!msg && (await SR.store.get('L')).payload.bio === 'kept' && JSON.stringify(SR.backend.all()[DID_A].ct) === beforeWho, msg);
  }
  ok('a refused choice names the field, cut to forty characters', /There is no profile field called "x{40}"/.test(await refused(SR.store.set({}, 'L', { ['x'.repeat(100)]: 'anyone' }))));
  ok('the sentence for a bad choice lists the four', /anyone, friends, orbit, private/.test(await refused(SR.store.set({}, 'L', { bio: 'all' }))));

  // a record on the disk
  ok('a record from before who-sees existed (no member) reads as every field private', await (async () => {
    const rs = await forge({ v: 1, payload: { bio: 'old' }, created: 'a', updated: 'b' });
    const g = await rs.get('x');
    return g.payload.bio === 'old' && P.FIELDS.every((k) => g.visibility[k] === 'private');
  })());
  ok('a sealed record with a choice for a field that is not one is refused when read', !!(await refused((await forge({ v: 1, payload: {}, visibility: { rogue: 'anyone' }, created: 'a', updated: 'b' })).get('x'))));
  ok('a sealed record with a choice that is not one of the four is refused when read', !!(await refused((await forge({ v: 1, payload: {}, visibility: { bio: 'everyone' }, created: 'a', updated: 'b' })).get('x'))));
  ok('a sealed record whose choices are not an object is refused when read', !!(await refused((await forge({ v: 1, payload: {}, visibility: 'anyone', created: 'a', updated: 'b' })).get('x'))) && !!(await refused((await forge({ v: 1, payload: {}, visibility: null, created: 'a', updated: 'b' })).get('x'))));
  ok('a sealed record that says private is read as private', (await (await forge({ v: 1, payload: {}, visibility: { bio: 'private' }, created: 'a', updated: 'b' })).get('x')).visibility.bio === 'private');
  ok('the choices are sealed with the rest: the disk holds no choice in the open', await (async () => {
    const SC = mk(); await SC.store.set({ bio: 'x' }, 'L', { bio: 'anyone' });
    const raw = SC.backend.all()[DID_A]; return !/anyone|visibility/.test(Buffer.from(raw.ct).toString('latin1'));
  })());
  ok('another identity on the same disk has none of these choices', await (async () => {
    const b = P.memoryBackend(); await mk({ backend: b }).store.set({ bio: 'x' }, 'A', { bio: 'anyone' });
    return (await mk({ backend: b, did: DID_B }).store.get('B')).visibility.bio === 'private';
  })());

  // what the manifest takes: the store's answer, as it is, is the manifest's input
  const given = (g) => ({ payload: g.payload, visibility: g.visibility, nameFromWebName: g.nameFromWebName });
  const SM = mk();
  await SM.store.set({ displayName: 'Maya R', bio: 'public bio', pronouns: 'she/her', sunSign: 'Leo' }, 'Maya', { bio: 'anyone', displayName: 'anyone', sunSign: 'friends' });
  const built = M.build({ did: DID_A, seq: 1, time: '2026-12-23T00:00:00.000Z', profile: given(await SM.store.get('Maya')) });
  const pubKeys = built.manifest.items.map((it) => it.kind + ':' + (it.id || '')).join(',');
  ok('the manifest takes the store\'s answer: the fields chosen anyone are published', built.manifest.items.length === 2 && /bio/.test(JSON.stringify(built.manifest.items)) && /Maya R/.test(JSON.stringify(built.manifest.items)), pubKeys);
  ok('a field chosen friends is left out and said so', built.left.some((l) => /sunSign/.test(l.id || '') && l.why === 'audience'), built.left);
  ok('a private field is left out and its words are not in the manifest', !/she\/her/.test(Buffer.from(built.bytes).toString()) && built.left.some((l) => /pronouns/.test(l.id || '') && l.why === 'private'), built.left);
  ok('a profile nobody has chosen anything for publishes nothing', M.build({ did: DID_A, seq: 1, time: '2026-12-23T00:00:00.000Z', profile: given(await mk().store.get('Maya')) }).manifest.items.length === 0);
  ok('every field the store can keep has a choice the manifest knows', P.FIELDS.every((k) => { try { M.build({ did: DID_A, seq: 1, time: '2026-12-23T00:00:00.000Z', profile: { payload: {}, visibility: { [k]: 'anyone' } } }); return true; } catch (e) { return false; } }));

  // ================================================================ removing
  const S11 = mk();
  await S11.store.set({ bio: 'x' });
  await S11.store.remove();
  ok('removing the profile deletes the record and a read answers nothing stored', Object.keys(S11.backend.all()).length === 0 && (await S11.store.get('L')).stored === false);

  // ================================================================ what a store needs
  ok('a store with no key, no backend or a DID that is not one is refused', !!(() => { try { P.create({ backend: P.memoryBackend(), did: DID_A }); } catch (e) { return e.message; } })() && !!(() => { try { P.create({ key, did: DID_A }); } catch (e) { return e.message; } })() && !!(() => { try { P.create({ backend: P.memoryBackend(), key, did: 'not a did' }); } catch (e) { return e.message; } })());
  ok('the module names the fields it keeps, twelve of them', P.FIELDS.length === 12 && P.FIELDS.indexOf('orbit') >= 0);

  console.log(passed + ' checks passed' + (process.exitCode ? ', SOME FAILED' : ''));
})().catch((e) => { console.error('FATAL', e); process.exit(2); });
