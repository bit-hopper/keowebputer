// Node test for keo-epochkeys.js (the group keys this device holds, kept sealed under the signed-in identity): no browser, no authenticator. The backend
// is the in-memory one, whose contents the tests inspect as the "disk". The step from one key to the next is checked against tests/epoch-byhand.js (the
// hand-written implementation of the written format), and a whole life of a group is run with the real library: epochs made by keo-epoch.js, opened by
// keo-epoch.js, kept and reached through the store.
// Usage: node keo-epochkeys-test.js
const path = require('path');
const crypto_ = require('crypto');
const S = require(path.join(__dirname, '..', 'shell', 'keo-epochkeys.js'));
const ep = require(path.join(__dirname, '..', 'shell', 'keo-epoch.js'));
const mk = require(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'));
const hand = require('./epoch-byhand.js');
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const code = async (p) => { try { await p; return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
const eq = (a, b) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));
const rnd = () => new Uint8Array(crypto_.randomBytes(32));
const Z = 'ybndrfg8ejkmcpqxot1uwisza345h769';
const fakeDid = (i) => 'did:keo:' + Array.from({ length: 52 }, (_, k) => Z[(i * 7 + k * 3) % 32]).join('') + ':' + String(i).padStart(43, 'A');
const DID_A = fakeDid(1), DID_B = fakeDid(2);
const SP = 'cx-one', SP2 = 'cx-two';
const newKey = () => subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const hex = (b) => Buffer.from(b).toString('hex');

(async () => {
  const key = await newKey();
  const mkStore = (o) => { o = o || {}; const backend = o.backend || S.memoryBackend(); return { backend, store: S.create({ backend, key: o.key || key, did: o.did || DID_A, now: o.now, ratchet: o.ratchet }) }; };
  // seal an arbitrary payload the way the store does, to put a record on the "disk" that the store itself would never have written
  const sealRaw = async (did, space, obj, k) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv, ct: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('keo-epochkeys\n' + did + '\n' + space) }, k || key, enc.encode(JSON.stringify(obj)))) };
  };

  // ================================================================ nothing kept yet
  await section('empty', async () => {
    const T = mkStore();
    ok('nothing held: get, head, epochs and spaces say so', (await T.store.get(SP, 1)) === null && (await T.store.head(SP)) === null && (await T.store.epochs(SP)).length === 0 && (await T.store.spaces()).length === 0);
    ok('asking wrote nothing to the disk', Object.keys(T.backend.all()).length === 0);
    ok('forgetting what is not held is fine and writes nothing', (await code(T.store.forget(SP))) === null && (await code(T.store.forget())) === null && Object.keys(T.backend.all()).length === 0);
  });

  // ================================================================ put and get
  await section('put and get', async () => {
    const T = mkStore(), k1 = rnd(), k1copy = Uint8Array.from(k1);
    ok('a first key is kept (answers true)', (await T.store.put(SP, 1, k1)) === true);
    wipeIt(k1);
    const g = await T.store.get(SP, 1);
    ok('it is read back as the bytes that were put, though the caller overwrote its own copy after putting', eq(g, k1copy) && g.length === 32);
    g.fill(0);
    ok('overwriting what get gave changes nothing kept', eq(await T.store.get(SP, 1), k1copy));
    ok('another epoch of the same group is not held', (await T.store.get(SP, 2)) === null);
    ok('another group is not held', (await T.store.get(SP2, 1)) === null);
    ok('the same key again is accepted and answers false, writing nothing new', await (async () => {
      const before = JSON.stringify(Array.from(T.backend.all()[DID_A + '\n' + SP].ct));
      const r = await T.store.put(SP, 1, Uint8Array.from(k1copy));
      return r === false && JSON.stringify(Array.from(T.backend.all()[DID_A + '\n' + SP].ct)) === before;
    })());
    const k2 = rnd();
    ok('a DIFFERENT key for an epoch already held is refused as a conflict', (await code(T.store.put(SP, 1, k2))) === 'conflict');
    ok('and the key held is still the first one', eq(await T.store.get(SP, 1), k1copy));
    await T.store.put(SP, 5, rnd()); await T.store.put(SP, 3, rnd()); await T.store.put(SP, 4, rnd());
    ok('the epochs held are listed oldest first whatever order they came in', JSON.stringify(await T.store.epochs(SP)) === '[1,3,4,5]');
    const h = await T.store.head(SP);
    ok('head is the newest epoch held with its key', h.epoch === 5 && eq(h.key, await T.store.get(SP, 5)));
    await T.store.put(SP2, 1, rnd());
    ok('groups are listed', JSON.stringify(await T.store.spaces()) === JSON.stringify([SP, SP2].sort()));
  });
  function wipeIt(b) { b.fill(0); }

  // ================================================================ what is refused
  await section('refusals', async () => {
    const T = mkStore();
    for (const [what, k] of [['31 bytes', new Uint8Array(31)], ['33 bytes', new Uint8Array(33)], ['empty', new Uint8Array(0)], ['an ordinary array', Array(32).fill(1)], ['text', 'x'.repeat(32)], ['null', null], ['a buffer view of another shape', new Uint16Array(16)]])
      ok('a key that is ' + what + ' is refused', (await code(T.store.put(SP, 1, k))) === 'input');
    for (const [what, n] of [['0', 0], ['negative', -1], ['fractional', 1.5], ['text', '1'], ['not a number', NaN], ['infinite', Infinity], ['over the largest', 1000000001], ['missing', undefined]])
      ok('an epoch that is ' + what + ' is refused', (await code(T.store.put(SP, n, rnd()))) === 'input' && (await code(T.store.get(SP, n))) === 'input');
    for (const [what, s] of [['empty', ''], ['with a space', 'a b'], ['with a newline', 'a\nb'], ['too long', 'a'.repeat(201)], ['a number', 5], ['missing', undefined], ['with a slash', 'a/b']])
      ok('a group that is ' + what + ' is refused', (await code(T.store.put(s, 1, rnd()))) === 'input' && (await code(T.store.get(s, 1))) === 'input' && (await code(T.store.head(s))) === 'input');
    ok('nothing was written by any refusal', Object.keys(T.backend.all()).length === 0);
    ok('a store with no identity, key or backend is refused', (() => { try { S.create({ backend: S.memoryBackend(), key, did: 'nobody' }); return false; } catch (e) { return e.code === 'input'; } })() && (() => { try { S.create({ backend: S.memoryBackend(), did: DID_A }); return false; } catch (e) { return e.code === 'input'; } })());
    ok('a group id of the largest allowed length and the largest epoch are accepted', (await T.store.put('a'.repeat(200), 1000000000, rnd())) === true);
  });

  // ================================================================ on the disk
  await section('at rest', async () => {
    const T = mkStore(), k1 = rnd(), k2 = rnd();
    await T.store.put(SP, 1, k1); await T.store.put(SP, 2, k2);
    const rec = T.backend.all()[DID_A + '\n' + SP];
    const needles = (k) => [Buffer.from(k), Buffer.from(Buffer.from(k).toString('base64url')), Buffer.from(Buffer.from(k).toString('base64')), Buffer.from(hex(k))];
    const hay = Buffer.concat([Buffer.from(rec.iv), Buffer.from(rec.ct)]);
    ok('the sealed record holds neither key, as raw bytes nor as base64 or hex text', [k1, k2].every((k) => needles(k).every((nd) => hay.indexOf(nd) < 0)));
    ok('control: the same scan finds a key in a record that is not sealed', needles(k1).some((nd) => Buffer.from(JSON.stringify({ k: Buffer.from(k1).toString('base64url') })).indexOf(nd) >= 0));
    ok('the record is told apart by identity and group only (those are in its name)', Object.keys(T.backend.all()).length === 1 && Object.keys(T.backend.all())[0] === DID_A + '\n' + SP);
    ok('the record changes when sealed again (a fresh iv each time)', await (async () => { const a = hex(rec.iv); await T.store.put(SP, 3, rnd()); return hex(T.backend.all()[DID_A + '\n' + SP].iv) !== a; })());
    // a store for another identity over the same disk
    const B = mkStore({ backend: T.backend, did: DID_B });
    ok('another identity over the same disk holds nothing and lists nothing', (await B.store.get(SP, 1)) === null && (await B.store.spaces()).length === 0);
    ok('the same disk under another session key cannot open it', await (async () => { const W = mkStore({ backend: T.backend, key: await newKey() }); return (await code(W.store.get(SP, 1))) === 'unreadable'; })());
    // a record moved to another identity or another group
    const moved = S.memoryBackend(); await moved.put(DID_B + '\n' + SP, rec);
    ok('a record moved to another identity is refused', (await code(mkStore({ backend: moved, did: DID_B }).store.get(SP, 1))) === 'unreadable');
    const moved2 = S.memoryBackend(); await moved2.put(DID_A + '\n' + SP2, rec);
    ok('a record moved to another group of the same identity is refused', (await code(mkStore({ backend: moved2 }).store.get(SP2, 1))) === 'unreadable');
    const flipped = S.memoryBackend(); const ct2 = Uint8Array.from(rec.ct); ct2[5] ^= 1; await flipped.put(DID_A + '\n' + SP, { iv: rec.iv, ct: ct2 });
    ok('a record with one changed byte is refused', (await code(mkStore({ backend: flipped }).store.get(SP, 1))) === 'unreadable');
    ok('and a refused record is not written over by a put', (await code(mkStore({ backend: flipped }).store.put(SP, 9, rnd()))) === 'unreadable');
  });

  // ================================================================ a record sealed with the right key but not what this file writes
  await section('damaged but sealed', async () => {
    const good = Buffer.from(rnd()).toString('base64url'), upd = '2026-12-03T00:00:00.000Z';
    const cases = [
      ['a version that is not 1', { v: 2, space: SP, keys: { 1: good }, updated: upd }],
      ['another group named inside', { v: 1, space: SP2, keys: { 1: good }, updated: upd }],
      ['no time', { v: 1, space: SP, keys: { 1: good } }],
      ['keys that are a list', { v: 1, space: SP, keys: [good], updated: upd }],
      ['keys that are an empty list', { v: 1, space: SP, keys: [], updated: upd }],
      ['a key of 31 bytes', { v: 1, space: SP, keys: { 1: Buffer.from(new Uint8Array(31)).toString('base64url') }, updated: upd }],
      ['a key that is not base64url', { v: 1, space: SP, keys: { 1: good + '!' }, updated: upd }],
      ['a key in the padded form', { v: 1, space: SP, keys: { 1: Buffer.from(new Uint8Array(32)).toString('base64') }, updated: upd }],
      ['an epoch written 01', { v: 1, space: SP, keys: { '01': good }, updated: upd }],
      ['an epoch of 0', { v: 1, space: SP, keys: { 0: good }, updated: upd }],
      ['an epoch that is text', { v: 1, space: SP, keys: { one: good }, updated: upd }],
      ['a key that is a number', { v: 1, space: SP, keys: { 1: 5 }, updated: upd }],
      ['nothing', null], ['a list', [1]],
    ];
    for (const [what, obj] of cases) {
      const B = S.memoryBackend(); await B.put(DID_A + '\n' + SP, await sealRaw(DID_A, SP, obj));
      ok('a sealed record with ' + what + ' is refused when read', (await code(mkStore({ backend: B }).store.get(SP, 1))) === 'unreadable');
    }
    const B = S.memoryBackend(); await B.put(DID_A + '\n' + SP, await sealRaw(DID_A, SP, { v: 1, space: SP, keys: { 1: good }, updated: upd }));
    ok('control: the same shape with a good key is read', eq(await mkStore({ backend: B }).store.get(SP, 1), Buffer.from(good, 'base64url')));
    const notJson = S.memoryBackend(); const iv = crypto.getRandomValues(new Uint8Array(12));
    await notJson.put(DID_A + '\n' + SP, { iv, ct: new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('keo-epochkeys\n' + DID_A + '\n' + SP) }, key, enc.encode('not json'))) });
    ok('a sealed record that is not JSON is refused', (await code(mkStore({ backend: notJson }).store.get(SP, 1))) === 'unreadable');
  });

  // ================================================================ the step from one key to the next
  await section('reach', async () => {
    const T = mkStore(), k1 = rnd();
    await T.store.put(SP, 1, k1);
    ok('with nothing held below, reach says it has no start', (await code(mkStore().store.reach(SP, 2, { 2: 'add' }))) === 'no-start');
    ok('an epoch that is already held is answered as it is', eq(await T.store.reach(SP, 1, {}), k1));
    const want2 = hand.ratchet(k1, SP, 2), want3 = hand.ratchet(want2, SP, 3), want4 = hand.ratchet(want3, SP, 4);
    const r3 = await T.store.reach(SP, 3, { 2: 'add', 3: 'add' });
    ok('over two adds it gives the key the hand-written ratchet gives (K(1) to K(2) to K(3))', eq(r3, want3));
    ok('and it kept the key of every step on the way', JSON.stringify(await T.store.epochs(SP)) === '[1,2,3]' && eq(await T.store.get(SP, 2), want2) && eq(await T.store.get(SP, 3), want3));
    ok('a reason may be given as a function; the next step starts from the newest key held below', eq(await T.store.reach(SP, 4, (n) => (n === 4 ? 'add' : undefined)), want4) && (await T.store.epochs(SP)).length === 4);
    const U = mkStore(); await U.store.put(SP, 1, k1); const snap = JSON.stringify(Array.from(U.backend.all()[DID_A + '\n' + SP].ct));
    let e = null; try { await U.store.reach(SP, 4, { 2: 'add', 3: 'remove', 4: 'add' }); } catch (x) { e = x; }
    ok('a removal in the way stops the walk and names that epoch', e && e.code === 'not-reachable' && e.at === 3);
    ok('and nothing was written, not even the step before it', JSON.stringify(Array.from(U.backend.all()[DID_A + '\n' + SP].ct)) === snap && (await U.store.epochs(SP)).length === 1);
    for (const why of ['remove', 'rekey', 'create', 'ADD', '', null, 5, undefined]) {
      let er = null; try { await U.store.reach(SP, 2, { 2: why }); } catch (x) { er = x; }
      ok('a step whose reason is ' + JSON.stringify(why) + ' is not taken', er && er.code === 'not-reachable' && er.at === 2);
    }
    ok('a step with no reasons given at all is not taken', (await code(U.store.reach(SP, 2))) === 'not-reachable' && (await code(U.store.reach(SP, 2, null))) === 'not-reachable');
    ok('a reason named like an object member is not read from the prototype', (await code(U.store.reach(SP, 2, {}))) === 'not-reachable');
    ok('the walk never goes backwards: with only a later key held, an earlier epoch is not worked out', await (async () => { const L = mkStore(); await L.store.put(SP, 3, rnd()); return (await code(L.store.reach(SP, 2, { 2: 'add', 3: 'add' }))) === 'no-start' && (await L.store.get(SP, 2)) === null; })());
    // a ratchet function that throws leaves the record untouched
    const F = mkStore({ ratchet: async () => { throw new Error('boom'); } }); await F.store.put(SP, 1, k1);
    ok('a step that fails writes nothing', (await code(F.store.reach(SP, 2, { 2: 'add' }))) === 'other:boom' && (await F.store.epochs(SP)).length === 1);
    // intermediate keys are overwritten by the walk: the ratchet function is given copies it may not keep
    const seen = []; const G = mkStore({ ratchet: async (prev, sp, n) => { seen.push([prev, n]); return ep.ratchetKey(prev, sp, n); } }); await G.store.put(SP, 1, k1);
    await G.store.reach(SP, 3, { 2: 'add', 3: 'add' });
    ok('the walk calls the step once per epoch, in order, from the key held', seen.length === 2 && seen[0][1] === 2 && seen[1][1] === 3);
    ok('the keys the walk handed to the step are overwritten when it is done (the one it started from is the store\'s own copy)', seen.every(([p]) => p.every((b) => b === 0)));
  });

  // ================================================================ limits
  await section('limits', async () => {
    const T = mkStore();
    for (let i = 1; i <= S.LIMITS.keys; i++) await T.store.put(SP, i, rnd());
    ok('a group keeps up to ' + S.LIMITS.keys + ' keys', (await T.store.epochs(SP)).length === S.LIMITS.keys);
    ok('one more is refused as full', (await code(T.store.put(SP, S.LIMITS.keys + 1, rnd()))) === 'full');
    ok('and so is a walk that would pass the limit', (await code(T.store.reach(SP, S.LIMITS.keys + 2, () => 'add'))) === 'full');
    ok('the same key again at the limit is still accepted', (await T.store.put(SP, 1, await T.store.get(SP, 1))) === false);
    const M = mkStore();
    for (let i = 0; i < S.LIMITS.spaces; i++) await M.store.put('s' + i, 1, rnd());
    ok('an identity keeps keys for up to ' + S.LIMITS.spaces + ' groups', (await M.store.spaces()).length === S.LIMITS.spaces);
    ok('a key for one more group is refused as full', (await code(M.store.put('one-more', 1, rnd()))) === 'full');
    ok('but another key for a group already kept is not', (await M.store.put('s0', 2, rnd())) === true);
  });

  // ================================================================ forget, serial changes, a write that fails
  await section('forget and order', async () => {
    const T = mkStore(), O = mkStore({ backend: T.backend, did: DID_B });
    await T.store.put(SP, 1, rnd()); await T.store.put(SP2, 1, rnd()); await O.store.put(SP, 1, rnd());
    await T.store.forget(SP);
    ok('forgetting one group drops it and leaves the other group and the other identity', (await T.store.get(SP, 1)) === null && (await T.store.get(SP2, 1)) !== null && (await O.store.get(SP, 1)) !== null);
    await T.store.forget();
    ok('forgetting everything drops every group of this identity and not the other identity\'s', (await T.store.spaces()).length === 0 && (await O.store.spaces()).length === 1 && Object.keys(T.backend.all()).length === 1);
    const P = mkStore(), ks = [];
    for (let i = 1; i <= 25; i++) ks.push(rnd());
    await Promise.all(ks.map((k, i) => P.store.put(SP, i + 1, k)));
    ok('twenty-five puts started together are all kept (none lost to another)', (await P.store.epochs(SP)).length === 25 && (await Promise.all(ks.map(async (k, i) => eq(await P.store.get(SP, i + 1), k)))).every(Boolean));
    const W = S.memoryBackend(), real = W.put; let fail = false; W.put = (k, r) => (fail ? Promise.reject(new Error('disk full')) : real(k, r));
    const X = mkStore({ backend: W }); await X.store.put(SP, 1, rnd());
    fail = true; const k2 = rnd();
    ok('a write the disk refuses is an error to the caller', (await code(X.store.put(SP, 2, k2))) === 'other:disk full');
    fail = false;
    ok('and nothing of it was kept, and the store goes on working', (await X.store.get(SP, 2)) === null && (await X.store.put(SP, 2, k2)) === true && eq(await X.store.get(SP, 2), k2));
  });

  // ================================================================ a whole life of a group, with the real library
  await section('a group over time', async () => {
    const secretFrom = (raw) => subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const member = async (did) => { const raw = rnd(), secret = await secretFrom(raw), entry = await mk.entryFor(secret, 1); return { did, recipient: { did, encryption: entry }, ctx: { accountSecretKey: secret, did, state: { encryptionHistory: [entry] } } }; };
    const [A, B, C] = [await member(fakeDid(11)), await member(fakeDid(12)), await member(fakeDid(13))];
    const evId = (n) => hand.b64u(crypto_.createHash('sha256').update('event ' + n).digest());
    const open = async (made, m, extra) => {
      const sealedTo = made.copies.map((c) => c.to), o = Object.assign({ sealedTo }, extra);
      if (sealedTo.indexOf(m.did) >= 0) o.download = await ep.copyFor(made.body, made.copies, m.did);
      return ep.openEpoch(made.body, m.ctx, o);
    };
    const e1 = await ep.makeEpoch({ space: SP, epoch: 1, prev: null, reason: 'create', history: false, recipients: [A.recipient, B.recipient] });
    const e2 = await ep.makeEpoch({ space: SP, epoch: 2, prev: evId(1), reason: 'add', history: false, previousKey: e1.key, recipients: [C.recipient] });
    const e3 = await ep.makeEpoch({ space: SP, epoch: 3, prev: evId(2), reason: 'remove', history: false, recipients: [A.recipient, C.recipient] });
    const e4 = await ep.makeEpoch({ space: SP, epoch: 4, prev: evId(3), reason: 'add', history: false, previousKey: e3.key, recipients: [B.recipient] });
    const reasons = { 1: 'create', 2: 'add', 3: 'remove', 4: 'add' };

    // A: in from the start. Opens its copy of epoch 1 (the passkey approval), and gets the rest as the log shows them.
    const A_ = mkStore({ did: A.did });
    await A_.store.put(SP, 1, (await open(e1, A)).key);
    ok('A works out epoch 2 from epoch 1 with no copy, and it is the key the author made', eq(await A_.store.reach(SP, 2, reasons), e2.key));
    let r = null; try { await A_.store.reach(SP, 3, reasons); } catch (x) { r = x; }
    ok('A cannot work out epoch 3 (a removal made it): the store says epoch 3 needs the copy', r && r.code === 'not-reachable' && r.at === 3);
    await A_.store.put(SP, 3, (await open(e3, A)).key);
    ok('A opens its copy of epoch 3 and holds the key the author made', eq(await A_.store.get(SP, 3), e3.key));
    ok('A then works out epoch 4 from epoch 3 (an add) and it is the author\'s', eq(await A_.store.reach(SP, 4, reasons), e4.key));
    ok('A still holds every key it learned, so it reads the posts of every epoch it was in', JSON.stringify(await A_.store.epochs(SP)) === '[1,2,3,4]');

    // a NEW device of A has an empty store and only the copies: it gets the same keys
    const A2 = mkStore({ did: A.did });
    await A2.store.put(SP, 3, (await open(e3, A)).key);
    ok('a new device of A, holding only epoch 3 (opened from its copy), reaches epoch 4 and gets the same key', eq(await A2.store.reach(SP, 4, reasons), e4.key));
    ok('and cannot reach epoch 2 from epoch 3 (no key below it)', (await code(A2.store.reach(SP, 2, reasons))) === 'no-start');

    // B: in at the start, removed at epoch 3, added again at epoch 4
    const B_ = mkStore({ did: B.did });
    await B_.store.put(SP, 1, (await open(e1, B)).key);
    ok('B reaches epoch 2 (an add) and holds the key the author made', eq(await B_.store.reach(SP, 2, reasons), e2.key));
    let rb = null; try { await B_.store.reach(SP, 3, reasons); } catch (x) { rb = x; }
    ok('B cannot reach epoch 3: the store refuses to step over the removal', rb && rb.code === 'not-reachable' && rb.at === 3);
    ok('B has no copy of epoch 3 to open either', (await code(open(e3, B))) === 'not-for-me');
    ok('B, added again at epoch 4, has its own copy of epoch 4 (the added are sealed to) and it opens to the key the author made', eq((await open(e4, B)).key, e4.key));
    ok('the key B could work out if it WERE told epoch 3 was an add is not epoch 3\'s key (a lying reason gives a wrong key, never the right one)', await (async () => { const L = mkStore(); await L.store.put(SP, 2, e2.key); const w = await L.store.reach(SP, 3, { 3: 'add' }); return !eq(w, e3.key); })());

    // C: added at epoch 2 with a copy, then the removal's fresh key arrives as a copy as well
    const C_ = mkStore({ did: C.did });
    await C_.store.put(SP, 2, (await open(e2, C)).key);
    ok('C, added at epoch 2, holds epoch 2 and cannot reach back to epoch 1', eq(await C_.store.get(SP, 2), e2.key) && (await C_.store.get(SP, 1)) === null && (await code(C_.store.reach(SP, 1, reasons))) === 'no-start');
    await C_.store.put(SP, 3, (await open(e3, C)).key);
    ok('C opens epoch 3 from its copy and reaches epoch 4 by the add', eq(await C_.store.reach(SP, 4, reasons), e4.key));
  });

  console.log(failed ? failed + ' FAILED, ' + passed + ' passed' : 'all ' + passed + ' checks passed');
})().catch((e) => { console.error('test crashed:', e && e.stack); process.exitCode = 1; });
