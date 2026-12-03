// Node test for keo-cxlist.js (the list of private groups an identity is in and the host of each, kept sealed on this device): no browser, no authenticator.
// The backend is the in-memory one, whose contents the tests inspect as the "disk".
// Usage: node keo-cxlist-test.js
const path = require('path');
const S = require(path.join(__dirname, '..', 'shell', 'keo-cxlist.js'));
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const code = async (p) => { try { await p; return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
const Z = 'ybndrfg8ejkmcpqxot1uwisza345h769';
const fakeDid = (i) => 'did:keo:' + Array.from({ length: 52 }, (_, k) => Z[(i * 7 + k * 3) % 32]).join('') + ':' + String(i).padStart(43, 'A');
const DID_A = fakeDid(1), DID_B = fakeDid(2);
const newKey = () => subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

(async () => {
  const key = await newKey();
  const mkStore = (o) => { o = o || {}; const backend = o.backend || S.memoryBackend(); return { backend, store: S.create({ backend, key: o.key || key, did: o.did || DID_A, now: o.now, validate: o.validate }) }; };
  const sealRaw = async (did, obj, k) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv, ct: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('keo-cxlist\n' + did) }, k || key, enc.encode(JSON.stringify(obj)))) };
  };

  await section('empty', async () => {
    const T = mkStore();
    ok('nothing listed yet, and asking writes nothing', (await T.store.list()).length === 0 && Object.keys(T.backend.all()).length === 0);
    ok('taking off what is not there says so and writes nothing', (await T.store.remove({ host: 'tinylil.world', name: 'garden' })) === false && Object.keys(T.backend.all()).length === 0);
  });

  await section('add, list, remove', async () => {
    let t = 0; const T = mkStore({ now: () => '2026-12-03T10:00:0' + (t++) + 'Z' });
    ok('a group is added', (await T.store.add({ host: 'tinylil.world', name: 'garden' })) === true);
    ok('the same group again changes nothing', (await T.store.add({ host: 'tinylil.world', name: 'garden' })) === false && (await T.store.list()).length === 1);
    ok('the host and the name are read in lower case and trimmed, so the same group written another way is the same group', (await T.store.add({ host: ' TinyLil.World ', name: ' Garden ' })) === false);
    await T.store.add({ host: 'localhost:9444', name: 'vault' });
    await T.store.add({ host: 'tinylil.world', name: 'vault' });
    const l = await T.store.list();
    ok('the list is oldest first, with the day each was added, as plain data', l.length === 3 && l[0].name === 'garden' && l[1].host === 'localhost:9444' && l[2].host === 'tinylil.world' && l[2].name === 'vault' && /^2026-12-03/.test(l[0].added) && Object.keys(l[0]).sort().join() === 'added,host,name', l);
    ok('the same name on another host is another group', l[1].name === l[2].name && l[1].host !== l[2].host);
    ok('a group is taken off, the others stay', (await T.store.remove({ host: 'LOCALHOST:9444', name: 'vault' })) === true && (await T.store.list()).map((g) => g.host + '/' + g.name).join() === 'tinylil.world/garden,tinylil.world/vault');
    await T.store.remove({ host: 'tinylil.world', name: 'garden' }); await T.store.remove({ host: 'tinylil.world', name: 'vault' });
    ok('taking off the last one leaves nothing on the disk', Object.keys(T.backend.all()).length === 0 && (await T.store.list()).length === 0);
  });

  await section('what is refused', async () => {
    const T = mkStore();
    for (const [what, g] of [['a name that is too short', { host: 'tinylil.world', name: 'ab' }], ['a name with an underscore', { host: 'tinylil.world', name: 'a_b' }], ['a name with a slash', { host: 'tinylil.world', name: 'a/b/c' }],
      ['a host with a path', { host: 'tinylil.world/x', name: 'garden' }], ['a host with spaces inside', { host: 'tiny lil.world', name: 'garden' }], ['no host', { name: 'garden' }], ['a name that is not text', { host: 'tinylil.world', name: 5 }],
      ['nothing', null], ['a list', []], ['a text', 'garden']]) {
      ok('refused: ' + what, (await code(T.store.add(g))) === 'input');
    }
    ok('a refusal wrote nothing', Object.keys(T.backend.all()).length === 0);
    const V = mkStore({ validate: (g) => (g.host === 'bad.example' ? 'That host is no good.' : null) });
    let msg = null; try { await V.store.add({ host: 'bad.example', name: 'garden' }); } catch (e) { msg = e.message; }
    ok('a validator handed in decides, and its sentence is what the caller reads', msg === 'That host is no good.' && (await V.store.add({ host: 'good.example', name: 'garden' })) === true);
  });

  await section('the cap', async () => {
    const T = mkStore();
    for (let i = 0; i < S.LIMITS.groups; i++) await T.store.add({ host: 'tinylil.world', name: 'grp-' + String(i).padStart(4, '0') });
    ok('the list holds as many as the cap', (await T.store.list()).length === S.LIMITS.groups);
    ok('one more is refused as full, and the list is as it was', (await code(T.store.add({ host: 'tinylil.world', name: 'one-more' }))) === 'full' && (await T.store.list()).length === S.LIMITS.groups);
    ok('what is already there can still be said again, and a place is freed by taking one off', (await T.store.add({ host: 'tinylil.world', name: 'grp-0000' })) === false && (await T.store.remove({ host: 'tinylil.world', name: 'grp-0000' })) === true && (await T.store.add({ host: 'tinylil.world', name: 'one-more' })) === true);
  });

  await section('sealed on the disk', async () => {
    const T = mkStore();
    await T.store.add({ host: 'secret-host.example', name: 'the-hideout' });
    const raw = Buffer.from(Object.values(T.backend.all())[0].ct).toString('latin1');
    ok('the disk holds one record, under the identity and nothing else readable', Object.keys(T.backend.all()).length === 1 && Object.keys(T.backend.all())[0] === DID_A);
    ok('neither the host nor the name of a group is readable in it', raw.indexOf('secret-host') < 0 && raw.indexOf('hideout') < 0);
    ok('another key opens nothing', (await code(mkStore({ backend: T.backend, key: await newKey() }).store.list())) === 'unreadable');
    // a record moved to another identity's place does not open (the identity is part of what the seal covers)
    const B = S.memoryBackend(); B.put(DID_B, T.backend.all()[DID_A]);
    ok('a record moved to another identity is refused', (await code(mkStore({ backend: B, did: DID_B }).store.list())) === 'unreadable');
    // damaged records
    const flip = S.memoryBackend(); const rec = T.backend.all()[DID_A]; const ct = new Uint8Array(rec.ct); ct[3] ^= 1; flip.put(DID_A, { iv: rec.iv, ct });
    ok('a changed record is refused', (await code(mkStore({ backend: flip }).store.list())) === 'unreadable');
    const mk = async (obj) => { const b = S.memoryBackend(); b.put(DID_A, await sealRaw(DID_A, obj)); return b; };
    const good = { v: 1, groups: [{ host: 'tinylil.world', name: 'garden', added: '2026-12-03T10:00:00Z' }], updated: '2026-12-03T10:00:00Z' };
    ok('(control) a record of the right shape written by the test is read', (await mkStore({ backend: await mk(good) }).store.list()).length === 1);
    for (const [what, obj] of [['a version that is not known', Object.assign({}, good, { v: 2 })], ['no groups', { v: 1, updated: 'x' }], ['groups that are not a list', Object.assign({}, good, { groups: {} })],
      ['a group with a name that could never be one', Object.assign({}, good, { groups: [{ host: 'tinylil.world', name: 'A/B', added: 'x' }] })],
      ['the same group twice', Object.assign({}, good, { groups: [good.groups[0], good.groups[0]] })], ['a group with no date', Object.assign({}, good, { groups: [{ host: 'tinylil.world', name: 'garden' }] })],
      ['more groups than the cap', Object.assign({}, good, { groups: Array.from({ length: S.LIMITS.groups + 1 }, (_, i) => ({ host: 'tinylil.world', name: 'grp-' + String(i).padStart(4, '0'), added: 'x' })) })]]) {
      ok('a record that is not what this file writes is refused: ' + what, (await code(mkStore({ backend: await mk(obj) }).store.list())) === 'unreadable');
    }
    ok('a record that cannot be read is not written over by an add (the person is told, nothing is lost quietly)', await (async () => { const b = await mk(Object.assign({}, good, { v: 2 })); const before = Buffer.from(b.all()[DID_A].ct).toString('hex'); const c = await code(mkStore({ backend: b }).store.add({ host: 'tinylil.world', name: 'vault' })); return c === 'unreadable' && Buffer.from(b.all()[DID_A].ct).toString('hex') === before; })());
  });

  await section('two at once, two identities', async () => {
    const T = mkStore();
    await Promise.all(Array.from({ length: 12 }, (_, i) => T.store.add({ host: 'tinylil.world', name: 'par-' + String(i).padStart(2, '0') })));
    ok('twelve adds started together all land (none is lost to two changes starting from the same record)', (await T.store.list()).length === 12);
    const shared = S.memoryBackend(), one = mkStore({ backend: shared, did: DID_A }), two = mkStore({ backend: shared, did: DID_B });
    await one.store.add({ host: 'tinylil.world', name: 'garden' });
    ok('another identity on the same disk sees none of it', (await two.store.list()).length === 0 && (await one.store.list()).length === 1);
  });

  console.log(failed ? failed + ' FAILED, ' + passed + ' passed' : 'all ' + passed + ' checks passed');
})().catch((e) => { console.error('test crashed:', e && e.stack); process.exitCode = 1; });
