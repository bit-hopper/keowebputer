// Node test for shell/keo-cxlog.js: a reader of a host's constellation log. No browser, no authenticator, no network: the people have REAL identity logs
// (a WebAuthn assertion is imitated), the host is a script (tests/cxlog-fixtures.js) whose receipts are signed by a hand-written copy of the written format,
// and the key changes are made and opened by the real library (keo-epoch.js) and kept by the real store (keo-epochkeys.js, memory backend).
// What is checked: a whole private constellation read to the end and compared with the plain reducer run over the same events; every kind of fault in a
// receipt (the reader stops for good and keeps what it took before); every kind of fault in an author's statement (the entry is disputed, takes its place
// in the numbering, and the log goes on); the log book (`pin`) and what it does to a removed device; paging, the host's own summary, limits; and a member's
// copy fetched, checked and opened, with the reasons for `reach` read from the log.
// keo-server's tests/cxlog-agreement.test.js runs the same entries through the host's own reader.
// Usage: node keo-cxlog-test.js
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cs = sh('keo-cxstate.js'), cl = sh('keo-cxlog.js'), EK = sh('keo-epochkeys.js');
const F = require('./cxlog-fixtures.js');
const subtle = globalThis.crypto.subtle, enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = F.clone;
const HOST = 'tinylil.world', ORIGIN = 'https://tinylil.world', MIN = 60000, HOUR = 60 * MIN;
const START = Date.now() - HOUR;                              // the host's clock starts an hour ago; people were made three hours ago

(async () => {
  const hostKey = await F.newHostKey(), otherKey = await F.newHostKey();
  const people = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'event'], ['B', 'two'], ['C', 'inception'], ['N', 'none'], ['M', 'none']]) people[n] = await F.makePerson(k);
  const { O, A, B, C, N, M } = people;
  const certs = {};
  for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: ORIGIN, now: START - 5 * MIN });
  const newHost = (o) => new F.Host(Object.assign({ host: HOST, origin: ORIGIN, key: hostKey, start: START }, o || {}));
  const reader = (h, o) => cl.createReader(Object.assign({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 }, o || {}));
  // takes everything a scripted host holds
  const readAll = async (h, o) => { const r = reader(h, o); const res = await r.add(clone(h.entries), clone(h.bundles)); return { r, res }; };
  const take = (h, P, type, body, o) => h.take(P, certs[P.did], type, body, o);
  const eventsOf = (h) => h.entries.map((e) => ({ id: e.receipt.event, type: e.msg.hello.type, cx: e.msg.hello.cx, who: e.msg.hello.did, body: e.msg.hello.body }));
  const book = () => { const m = new Map(); return { m, pin: async (did, log) => { const kept = m.get(did), c = kd.compareLogs(kept, log); if (c.status === 'new' || c.status === 'extended') m.set(did, log); return c.status === 'shorter' ? { status: 'shorter', kept } : c; } }; };

  // ------------------------------------------------------------------------------------------------------------------------------------------------
  const S = {};   // what the first section leaves for the later ones
  await section('a whole private constellation: made by real key changes, read to the end, compared with the plain reducer', async () => {
    const h = newHost(); S.h = h;
    await take(h, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did });
    const cx = h.cx; S.cx = cx;
    const sealTo = (list) => list.map((d) => { const p = Object.values(people).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    // key change 1: a fresh key for everybody in (the plan says who)
    const st = await cs.replay(HOST, eventsOf(h)); const plan1 = cs.plan(st.state);
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: plan1.reason, history: false, recipients: sealTo(plan1.sealedTo) });
    const e1 = await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    // add C, then the step on for C alone
    await take(h, O, 'member-add', { did: C.did });
    const m2 = await ep.makeEpoch({ space: cx, epoch: 2, prev: e1.id, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([C.did]) });
    const e2 = await take(h, O, 'epoch', m2.body, { copies: m2.copies });
    // B leaves; a fresh key for O, A and C
    await take(h, O, 'member-remove', { did: B.did });
    const m3 = await ep.makeEpoch({ space: cx, epoch: 3, prev: e2.id, reason: 'remove', history: false, recipients: sealTo([O.did, A.did, C.did].sort()) });
    const e3 = await take(h, O, 'epoch', m3.body, { copies: m3.copies });
    // a sealed post by A under the third key
    const sealed = await ep.sealBody(m3.key, { space: cx, epoch: 3, author: A.did }, enc.encode('hello garden'));
    await take(h, A, 'post', { kind: 'sealed', sealed });
    S.keys = { 1: m1.key, 2: m2.key, 3: m3.key }; S.made = { 1: m1, 2: m2, 3: m3 };

    const { r, res } = await readAll(h); S.r = r;
    ok('the whole log is taken: ' + h.entries.length + ' entries, every one applied', res.ok === true && res.taken === h.entries.length && res.applied === h.entries.length, res);
    ok('the reader\'s numbering and chain head are the host\'s', r.seq === h.entries.length && r.head === h.head && r.chain().length === h.entries.length);
    const plain = await cs.replay(HOST, eventsOf(h));
    const info = r.info();
    ok('who is in, the key and who waits are what the plain reducer finds over the same events', plain.ok && eq(info.members, plain.state.members) && eq(info.epoch, plain.state.epoch) && eq(info.epochPending, plain.state.epochPending) && info.epochFresh === plain.state.epochFresh && eq(info.policy, plain.state.policy) && info.cx === plain.state.cx && eq(info.disputed, []));
    ok('B is out and C is in, the key is the third and nothing waits', !(B.did in info.members) && info.members[C.did].role === 'member' && info.epoch.n === 3 && info.epoch.id === e3.id && info.epochPending.length === 0 && info.epochFresh === false);
    ok('posting is allowed and no key change is due', r.canPost() === true && eq(r.plan(), { sealed: true, due: false }));
    ok('the reasons of the epochs come from the log: create, add, remove', eq(r.reasons(), { 1: 'create', 2: 'add', 3: 'remove' }) && r.reasonOf(2) === 'add' && r.reasonOf(3) === 'remove' && r.reasonOf(4) === undefined);
    ok('each key change records who it was sealed to, in the library\'s order', eq(r.epoch(1).sealedTo, [O.did, A.did, B.did].sort()) && eq(r.epoch(2).sealedTo, [C.did]) && eq(r.epoch(3).sealedTo, [O.did, A.did, C.did].sort()));
    ok('and its id, its place in the log and its checked body (with the root)', r.epoch(1).id === e1.id && r.epoch(1).seq === 4 && r.epoch(3).body.root === m3.body.root && eq(r.epochs().map((e) => e.n), [1, 2, 3]) && r.epoch(9) === null);
    ok('the people who wrote entries have their logs here, and each verifies as their own', (await kd.verifyLog(r.logOf(O.did), O.did)).ok && (await kd.verifyLog(r.logOf(A.did), A.did)).ok && eq(r.logOf(A.did).events, A.log.events));
    ok('a person who wrote nothing (added, never spoke) has no log here', r.logOf(B.did) === null && r.logOf(N.did) === null);
    ok('what the reader hands out is a copy: changing it changes nothing inside', (() => { r.info().members[O.did].role = 'x'; r.epoch(1).sealedTo.length = 0; r.logOf(O.did).events.length = 0; return r.info().members[O.did].role === 'owner' && r.epoch(1).sealedTo.length === 3 && r.logOf(O.did) !== null; })());
    // the same through the open door of the plan: after B's key change was due, the reader said so before the third epoch was taken
    const midway = reader(h), upTo = h.entries.length - 2;   // up to and including "B removed"
    await midway.add(clone(h.entries.slice(0, upTo)), clone(h.bundles));
    ok('read only as far as B\'s removal, the reader says a fresh key for O, A and C is due and posting is not yet allowed', eq(midway.plan().reason, 'remove') && eq(midway.plan().sealedTo, [O.did, A.did, C.did].sort()) && midway.canPost() === false && midway.plan().epoch === 3);
    // an unrelated reading: three entries at a time gives the same answer as all at once
    const slow = reader(h); for (let i = 0; i < h.entries.length; i += 3) await slow.add(clone(h.entries.slice(i, i + 3)), clone(h.bundles));
    ok('three entries at a time gives the same state and chain as all at once', slow.head === r.head && eq(slow.info(), r.info()) && eq(slow.chain(), r.chain()) && eq(slow.reasons(), r.reasons()));
  });

  await section('keys: the copies are fetched, checked and opened, and the reasons from the log decide how far a key can be worked out', async () => {
    const { h, r, keys, cx } = S, get = h.get(), a = { origin: ORIGIN, name: 'garden', get, reader: r, epoch: 1 };
    const eq32 = (x, y) => Buffer.from(x).equals(Buffer.from(y));
    for (const [P, n] of [[O, 1], [A, 1], [B, 1], [C, 2], [O, 3], [A, 3], [C, 3]]) {
      const f = await cl.fetchCopy(Object.assign({}, a, { epoch: n, did: P.did }));
      if (!f.ok) { ok('copy ' + n + ' for a member is fetched', false, f); continue; }
      const got = await ep.openEpoch(r.epoch(n).body, P.ctx, { sealedTo: r.epoch(n).sealedTo, download: f.download });
      ok('epoch ' + n + ': the copy for ' + (P === O ? 'O' : P === A ? 'A' : P === B ? 'B' : 'C') + ' is fetched, leads to the root the log holds, and opens to the key', eq32(got.key, keys[n]) && got.how === 'sealed');
    }
    const follow = await cl.fetchCopy(Object.assign({}, a, { epoch: 2, did: A.did }));
    ok('a person the step-on was NOT made for gets no copy and is told so: they follow it from the key before', follow.ok === false && follow.notSealed === true && /follow it from the one before/.test(follow.error));
    const stepped = await ep.openEpoch(r.epoch(2).body, A.ctx, { sealedTo: r.epoch(2).sealedTo, previousKey: keys[1] });
    ok('and they work the key out from the one they hold, which is the one the log\'s epoch makes', eq32(stepped.key, keys[2]) && stepped.how === 'ratcheted');
    const gone = await cl.fetchCopy(Object.assign({}, a, { epoch: 3, did: B.did }));
    ok('a person taken out has no copy of the key after it', gone.ok === false && gone.notSealed === true);
    let asked = 0; const unread = await cl.fetchCopy(Object.assign({}, a, { epoch: 7, did: O.did, get: async (u) => { asked++; return get(u); } }));
    ok('a key change this device did not read is refused before any request, in words', unread.ok === false && asked === 0 && /not in the log this device read/.test(unread.error), unread);

    // reach: a device holding key 1 gets key 2 (an add) and is stopped at key 3 (a removal), by the reasons read from the log
    const mem = EK.memoryBackend(), key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const store = EK.create({ backend: mem, key, did: A.did });
    await store.put(cx, 1, keys[1]);
    const k2 = await store.reach(cx, 2, r.reasons());
    ok('reach steps over the add, with the reasons read from the log, to the key the log\'s epoch makes', eq32(k2, keys[2]));
    let stop = null; try { await store.reach(cx, 3, r.reasons()); } catch (e) { stop = e; }
    ok('and stops at the removal, naming it: a fresh key cannot be worked out', stop && stop.code === 'not-reachable' && stop.at === 3);
    ok('the reasons may be given as a function too', eq32(await store.reach(cx, 2, (n) => r.reasonOf(n)), keys[2]));
    let lied = null; try { await EK.create({ backend: EK.memoryBackend(), key, did: A.did }).reach(cx, 3, { 1: 'create', 2: 'add', 3: 'add' }); } catch (e) { lied = e; }
    ok('(control) a store with nothing held below cannot reach, whatever it is told', lied && lied.code === 'no-start');

    // what a host may answer wrongly about a copy
    const edit = (f) => ({ origin: ORIGIN, name: 'garden', reader: r, epoch: 1, did: A.did, get: h.get(f) });
    const bad = async (label, f, re) => { const x = await cl.fetchCopy(edit(f)); ok(label, x.ok === false && re.test(x.error), x); };
    await bad('a copy for another key change is refused', (u, b) => ({ body: Object.assign({}, b, { epoch: 2 }) }), /another key change/);
    await bad('a copy for another constellation is refused', (u, b) => ({ body: Object.assign({}, b, { cx: 'x'.repeat(43) }) }), /another key change/);
    await bad('a copy with a path that is not a list of hashes is refused', (u, b) => { const d = clone(b.download); d.path = 'nope'; return { body: Object.assign({}, b, { download: d }) }; }, /hashes/);
    await bad('a copy that is not a copy is refused', (u, b) => ({ body: Object.assign({}, b, { download: { copy: 1, index: 0, path: [] } }) }), /copy/);
    await bad('a copy for somebody else is refused', (u, b) => { const d = clone(b.download); d.copy.to = O.did; return { body: Object.assign({}, b, { download: d }) }; }, /not this person/);
    await bad('a copy in another place of the list is refused', (u, b) => { const d = clone(b.download); d.index = (d.index + 1) % 3; return { body: Object.assign({}, b, { download: d }) }; }, /not this person/);
    await bad('a host with no copy says so in words', () => ({ status: 404, body: { ok: false } }), /holds no copy/);
    ok('and the answer is marked notFound, so a caller can tell it from a host that failed', (await cl.fetchCopy(edit(() => ({ status: 404, body: { ok: false } })))).notFound === true && (await cl.fetchCopy(edit(() => ({ status: 500, body: { ok: false } })))).notFound === undefined);
    await bad('a host that answers an error gives its own words', () => ({ status: 500, body: { ok: false, error: 'The shelf fell.' } }), /shelf fell/);
    const thrown = await cl.fetchCopy({ origin: ORIGIN, name: 'garden', reader: r, epoch: 1, did: A.did, get: async () => { throw new Error('Could not reach the host.'); } });
    ok('a host that cannot be reached is a sentence, not a crash', thrown.ok === false && /Could not reach/.test(thrown.error));
    // the path must lead to THE LOG'S root: a copy from a host that made another key change is not opened (openEpoch's check)
    const other = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: [O, A, B].sort((x, y) => (x.did < y.did ? -1 : 1)).map((p) => ({ did: p.did, encryption: p.state.encryption })) });
    const fake = await ep.copyFor(other.body, other.copies, A.did);
    const refused = await ep.openEpoch(r.epoch(1).body, A.ctx, { sealedTo: r.epoch(1).sealedTo, download: fake }).then(() => null, (e) => e);
    ok('a well-formed copy from another key change does not lead to the root the log holds, and is not opened', refused && refused.code === 'bad-path');
  });

  // ------------------------------------------------------------------------------------------------------------------------------------------------
  // a small plain constellation for the faults: O starts it (open to join), A joins, O adds N, A posts, O posts
  const script = [
    [O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } }],
    [A, 'member-join', {}],
    [O, 'member-add', { did: N.did }],
    [A, 'post', { kind: 'text', text: 'hello' }],
    [O, 'post', { kind: 'text', text: 'welcome' }]
  ];
  // builds the script on a fresh host; `at[k]` are the options of entry k (1-based) given to take(), `pre[k]` a function that changes the statement's options
  const build = async (at, upTo) => {
    const h = newHost(); at = at || {};
    for (let i = 0; i < (upTo || script.length); i++) { const [P, t, b] = script[i]; await h.take(P, at[i + 1] && at[i + 1].cert || certs[P.did], t, b, at[i + 1]); }
    return h;
  };
  const tryAdd = async (h, o) => { const r = reader(h, o); const res = await r.add(clone(h.entries), clone(h.bundles)); return { r, res }; };

  await section('a fault in the host\'s receipt: the reader stops for good and keeps what it took before', async () => {
    const good = await build();
    const g = await tryAdd(good);
    ok('(control) the unbroken script is taken whole', g.res.ok && g.res.applied === 5 && g.r.info().members[A.did] && g.r.info().members[N.did]);
    const fault = async (label, at, re, k, mutate) => {
      const h = await build(at); if (mutate) mutate(h);
      const { r, res } = await tryAdd(h);
      ok(label + ': refused with the host\'s words', res.ok === false && re.test(res.error), res);
      ok(label + ': at the place it should be (' + k + ') and what came before is kept', res.at === k && r.seq === k - 1 && r.fault && r.fault.at === k, { at: res.at, seq: r.seq });
    };
    await fault('a receipt signed by another key', { 3: { key: otherKey } }, /did not sign/, 3);
    await fault('a receipt of another host (signed, so only the name is wrong)', { 3: { host: 'other.example' } }, /another host/, 3);
    await fault('a receipt that skips a number', { 3: { receipt: { seq: 9 } } }, /does not follow the last one \(seq\)/, 3);
    await fault('a receipt that does not point at the last one', { 3: { receipt: { prev: 'zzzz' } } }, /does not point at the last one \(prev\)/, 3);
    await fault('a receipt dated before the one before it', { 3: { receivedAt: START - 10 * MIN } }, /dated before the one before it/, 3);
    await fault('a receipt dated in the future', { 3: { receivedAt: Date.now() + 10 * MIN } }, /in the future/, 3);
    await fault('a receipt with no time', { 3: { receipt: { receivedAt: 'junk' } } }, /has no time/, 3);
    await fault('a receipt for another event', { 3: { receipt: { event: 'z'.repeat(43) } } }, /different event/, 3);
    await fault('a receipt for another constellation', { 3: { receipt: { cx: 'z'.repeat(43) } } }, /another constellation/, 3);
    await fault('the very first entry signed by the wrong key', { 1: { key: otherKey } }, /did not sign/, 1);
    await fault('the very first entry for a constellation that is not its own id', { 1: { receipt: { cx: 'z'.repeat(43) } } }, /another constellation/, 1);
    // two receipts with the SAME time are fine (the host's clock has a grain); only an earlier one is a fault
    const same = await tryAdd(await build({ 3: { after: 0 } }));
    ok('a receipt dated the same moment as the one before it is taken (only an earlier one is a fault)', same.res.ok && same.res.applied === 5, same.res);
    // a DISPUTED entry still moves the clock: the entry after it may not be dated before it
    const dh = newHost();
    await dh.take(O, certs[O.did], 'genesis', script[0][2]);
    await dh.receive(await dh.statement(A, certs[A.did], 'member-join', {}, { aud: 'https://other.example' }), { receivedAt: START + 10 * MIN });
    await dh.take(O, certs[O.did], 'member-add', { did: N.did }, { receivedAt: START + 5 * MIN });
    const dd = await tryAdd(dh);
    ok('an entry dated before a DISPUTED entry before it is a fault: a disputed entry moves the clock too', dd.res.ok === false && dd.res.at === 3 && /dated before the one before it/.test(dd.res.error) && dd.r.info().disputed.length === 1, dd.res);
    await fault('a receipt whose body was changed after signing', {}, /did not sign/, 3, (h) => { h.entries[2].receipt.receivedAt = new Date(Date.parse(h.entries[2].receipt.receivedAt) + 1000).toISOString(); });
    await fault('an entry with its statement swapped for another', {}, /different event/, 3, (h) => { h.entries[2].msg = h.entries[3].msg; });
    await fault('an entry that is not an entry', {}, /not a log entry/, 3, (h) => { h.entries[2] = { receipt: 5 }; });
    await fault('an entry left out', {}, /does not follow the last one \(seq\)/, 3, (h) => { h.entries.splice(2, 1); });
    await fault('two entries in the wrong order', {}, /does not follow the last one \(seq\)/, 3, (h) => { const t = h.entries[2]; h.entries[2] = h.entries[3]; h.entries[3] = t; });
    // the pinned key is the only one believed
    const h = await build(); const wrongKey = await tryAdd(h, { hostKey: otherKey.publicZ32 });
    ok('a log read under another pinned key fails at its first receipt', wrongKey.res.ok === false && wrongKey.res.at === 1 && /did not sign/.test(wrongKey.res.error));
    ok('a key that is not a key is just a refusal', (await tryAdd(h, { hostKey: 'not a key' })).res.ok === false);
    // after a fault the reader stays stopped, even for an entry that is fine
    const stuck = await build({ 3: { key: otherKey } });
    const { r } = await tryAdd(stuck);
    const mended = clone(stuck.entries[2]); mended.rsig = await F.hostSign(hostKey.privateKey, 'cx-receipt', mended.receipt);   // entry 3 as the host should have signed it
    const control = reader(stuck); const ctl = await control.add(clone([stuck.entries[0], stuck.entries[1], mended]), clone(stuck.bundles));
    ok('(control) the mended entry 3 is right: a fresh reader takes it', ctl.ok === true && ctl.taken === 3 && control.seq === 3, ctl);
    const later = await r.add([mended], clone(stuck.bundles));
    ok('after a fault nothing more is taken, even an entry that would have been right', later.ok === false && later.at === 3 && r.seq === 2 && r.fault.at === 3, later);
    ok('a reader cannot be made without the host, its origin and its pinned key', (() => { try { cl.createReader({ host: HOST, origin: ORIGIN }); return false; } catch (e) { return true; } })());
    ok('entries that are not a list are refused without changing anything', (await reader(good).add('x', {})).ok === false);
    // an entry taken twice: the second try does not follow
    const dup = reader(good); await dup.add(clone(good.entries.slice(0, 2)), clone(good.bundles));
    ok('the same entry again is not the next one', (await dup.add(clone(good.entries.slice(1, 2)), clone(good.bundles))).ok === false);
  });

  await section('a fault in an author\'s statement: the entry is disputed, keeps its number, and the log goes on', async () => {
    // entry 3 is "O adds N". Each variant spoils the statement; the very same add is then made properly as entry 6, and works.
    const dispute = async (label, st, re, mk) => {
      const h = newHost();
      await h.take(O, certs[O.did], 'genesis', script[0][2]); await h.take(A, certs[A.did], 'member-join', {});
      const spoiled = await (mk || ((x) => x))(await h.statement(O, st && st.cert || certs[O.did], 'member-add', { did: N.did }, st));
      await h.receive(spoiled);
      await h.take(O, certs[O.did], 'member-add', { did: N.did });
      const { r, res } = await tryAdd(h, st && st.reader);
      const i = r.info();
      ok(label + ': taken, disputed with the host\'s words, and the log goes on', res.ok === true && res.taken === 4 && res.applied === 3 && i.disputed.length === 1 && re.test(i.disputed[0].error) && i.disputed[0].seq === 3, { res, d: i.disputed });
      ok(label + ': the spoiled entry changed nothing, the proper one did, and the numbering counted both', i.seq === 4 && i.members[N.did].seq === 4 && r.fault === null);
    };
    await dispute('a signature that does not match', null, /signature does not match/, (s) => { s.msg.sig = kd.b64u(new Uint8Array(64)); return s; });
    await dispute('a statement for another host', { aud: 'https://other.example' }, /for another host/);
    await dispute('a statement for something else', { purpose: 'keo-host-claim' }, /for something else/);
    await dispute('a statement with a bad nonce', null, /bad nonce/, (s) => { s.msg.hello.nonce = 'short'; return s; });
    await dispute('a statement older than a day when the host took it in', { time: START - 25 * HOUR }, /too old/);
    await dispute('a statement dated ahead of the host\'s clock', { time: START + 10 * MIN }, /in the future/);
    await dispute('a proof that does not match the statement', { bundleRef: 'x'.repeat(43) }, /proof does not match/);
    await dispute('a proof for another identity', null, /proof is for another identity/, async (s) => { s.bundle.did = A.did; s.msg.hello.bundle = await F.bundleRef(s.bundle); return s; });
    await dispute('a delegation that had run out when the statement was made', { cert: await F.cert(O, { aud: ORIGIN, now: START - 14 * HOUR, ttl: 12 * HOUR }) }, /had expired/);
    await dispute('a delegation made for another host', { cert: await F.cert(O, { aud: 'https://other.example', now: START - 5 * MIN }) }, /for another host/);
    await dispute('a delegation without the signing scope', { cert: await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN, scope: ['world:read'] }) }, /does not allow signing/);
    await dispute('a delegation that lasts longer than a session may', { cert: await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN, ttl: 20 * HOUR }) }, /longer than a session/);
    await dispute('a delegation naming an authority key the identity does not have', { cert: await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN, authorityKeyId: 'nope' }) }, /authority key the identity does not have/);
    await dispute('a delegation the passkey did not sign', { cert: await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN, authKey: A.auth }) }, /passkey signature does not verify/);
    await dispute('a delegation of the no-prompt kind, long after the device was listed', { cert: await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN, kind: 'inception' }) }, /first session has run out/);
    await dispute('a statement signed by a key that is not the delegation\'s device', { device: A.dev }, /signature does not match/);
    // each of these is refused for ITS OWN reason: the words say which check did it (a refusal for another reason would hide a check that is missing)
    await dispute('an identity log that does not verify (its inception was changed)', null, /The identity does not verify/, async (s) => { s.bundle.inception = Object.assign({}, s.bundle.inception, { time: new Date(0).toISOString() }); s.msg.hello.bundle = await F.bundleRef(s.bundle); return s; });
    await dispute('a proof that is the log of ANOTHER identity under this identity\'s name', null, /does not match its proof/, async (s) => { s.bundle = Object.assign(F.bundleOf(A, certs[A.did]), { did: O.did }); s.msg.hello.bundle = await F.bundleRef(s.bundle); return s; });
    await dispute('a delegation made for another identity', { cert: certs[A.did] }, /delegation is not for this identity/);
    await dispute('a delegation whose device key is not a public key', { cert: Object.assign(await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN }), { devicePubKeyJwk: { kty: 'EC', crv: 'P-256' } }) }, /device key is malformed/);
    await dispute('a delegation of a kind nobody defined', { cert: Object.assign(await F.cert(O, { aud: ORIGIN, now: START - 5 * MIN }), { via: 'weird' }) }, /of an unknown kind/);
    // a statement made 23 hours before the host took it in is still good (a day's queue is the limit, not five minutes)
    const old = newHost(); await old.take(O, await F.cert(O, { aud: ORIGIN, now: START - 23 * HOUR - 5 * MIN }), 'genesis', script[0][2], { time: START - 23 * HOUR });
    const oldRead = await tryAdd(old);
    ok('a statement the host took in 23 hours after it was made is applied', oldRead.res.ok && oldRead.res.applied === 1, oldRead.r.info().disputed);
    // a certificate naming several hosts, this one among them, is fine
    const multi = newHost(); const mc = await F.cert(O, { aud: ['https://elsewhere.example', ORIGIN], now: START - 5 * MIN });
    await multi.take(O, mc, 'genesis', script[0][2]);
    ok('a delegation that names several hosts, this one among them, stands', (await tryAdd(multi)).res.applied === 1);
    // a proof that is not sent, and an event sent twice
    const np = newHost(); await np.take(O, certs[O.did], 'genesis', script[0][2]); await np.take(A, certs[A.did], 'member-join', {});
    const x = reader(np); const first = np.entries[0].msg.hello.bundle; const res = await x.add(clone(np.entries), { [first]: clone(np.bundles[first]) });
    ok('an entry whose proof was not sent is disputed, not a fault', res.ok === true && res.applied === 1 && /proof was not sent/.test(x.info().disputed[0].error) && x.seq === 2 && x.info().disputed[0].seq === 2);
    const nothing = reader(np); const none = await nothing.add(clone(np.entries), {});
    ok('(and a first entry with no proof leaves no constellation: the next receipt is for one that does not exist, which a host never produces)', none.ok === false && none.at === 2 && /another constellation/.test(none.error));
    const rep = newHost(); const s1 = await rep.statement(O, certs[O.did], 'genesis', script[0][2]); await rep.receive(s1); await rep.receive(s1);
    const rr = await tryAdd(rep);
    ok('the same statement taken in twice: the second is disputed as already in the log', rr.res.ok === true && rr.res.applied === 1 && /already in the log/.test(rr.r.info().disputed[0].error));
    // the rule's own refusals come through with the reducer's words
    const rule = newHost(); await rule.take(O, certs[O.did], 'genesis', script[0][2]); await rule.take(A, certs[A.did], 'member-join', {});
    await rule.take(A, certs[A.did], 'member-add', { did: N.did }); await rule.take(N, certs[N.did], 'post', { kind: 'text', text: 'hi' }); await rule.take(O, certs[O.did], 'weird', {});
    const rl = await tryAdd(rule); const d = rl.r.info().disputed.map((e) => e.error);
    ok('a member who adds, a stranger who posts and a kind of event nobody knows are disputed with the reducer\'s words', rl.res.ok && d.length === 3 && /Only an owner or an admin may add/.test(d[0]) && /Only a member may post/.test(d[1]) && /not a kind of event/.test(d[2]), d);
    // a statement whose constellation is missing or not text still takes its number
    const odd = newHost(); await odd.take(O, certs[O.did], 'genesis', script[0][2]); await odd.take(A, certs[A.did], 'member-join', {}, { cx: 5 });
    const od = await tryAdd(odd);
    ok('a statement that names a constellation that is not text is disputed as for another constellation', od.res.ok && od.res.applied === 1 && /another constellation/.test(od.r.info().disputed[0].error));
  });

  await section('devices: a removal counts from when the host took the statement in', async () => {
    const P = await F.makePerson('none');
    const d2 = await F.addDevice(P, START - 2 * HOUR);                     // a second device, listed two hours before the host's clock starts
    const c1 = await F.cert(P, { aud: ORIGIN, now: START - 5 * MIN }), c2 = await F.cert(P, { aud: ORIGIN, now: START - 5 * MIN, device: d2 });
    const log0 = clone(P.log);                                              // the identity's log as it was before the first device was removed
    await F.removeDevice(P, P.dev, START + 30 * MIN);                       // the first device removed 30 minutes into the host's day
    const joined = async (after, cert, device, bundleEvents) => {
      const h = newHost(); await h.take(O, certs[O.did], 'genesis', script[0][2]);
      h.clock = START + after * MIN;
      let st;
      if (bundleEvents) {                                                   // the statement carries an OLDER log of the identity than the one that holds the removal
        const b = F.bundleOf(P, cert); b.events = bundleEvents;
        st = await F.statement(P, cert, { purpose: 'keo-cx-event', aud: ORIGIN, cx: h.cx, type: 'member-join', body: {} }, { time: h.clock, device: device, bundleRef: await F.bundleRef(b) });
        st.bundle = b;
      } else st = await h.statement(P, cert, 'member-join', {}, { device: device });
      await h.receive(st);
      return h;
    };
    const before = await tryAdd(await joined(10, c1, P.dev));
    ok('a device removed LATER than the host took the statement in: the statement stood when it was received, and is applied', before.res.ok && before.res.applied === 2, before.r.info().disputed);
    const after = await tryAdd(await joined(40, c1, P.dev));
    ok('a device removed BEFORE the host took the statement in is refused as removed', after.res.ok && after.res.applied === 1 && /had been removed from the identity/.test(after.r.info().disputed[0].error));
    const other = await tryAdd(await joined(40, c2, d2));
    ok('the other device of the same identity is unaffected', other.res.ok && other.res.applied === 2, other.r.info().disputed);
    // the moment itself: removed at 30 minutes exactly, the host took a statement in at exactly 30 minutes (refused: the removal came first or with it) and
    // a millisecond before (applied: it stood when it was received)
    const exact = async (receivedAt) => {
      const h = newHost(); await h.take(O, certs[O.did], 'genesis', script[0][2]);
      h.clock = START + 30 * MIN;
      await h.receive(await h.statement(P, c1, 'member-join', {}, { device: P.dev }), { receivedAt: receivedAt });
      return tryAdd(h);
    };
    const at0 = await exact(START + 30 * MIN), at1 = await exact(START + 30 * MIN - 1);
    ok('a statement taken in at the very moment the device was removed is refused as removed', at0.res.ok && at0.res.applied === 1 && /had been removed from the identity/.test(at0.r.info().disputed[0].error), at0.r.info().disputed);
    ok('and one taken in a millisecond before it stood', at1.res.ok && at1.res.applied === 2, at1.r.info().disputed);
    // the no-prompt kind (no passkey signature) only vouches for a device the INCEPTION lists: a device added later by an event is not one
    const cI = await F.cert(P, { aud: ORIGIN, now: START - 5 * MIN, device: d2, kind: 'inception', ttl: HOUR });
    const noPrompt = await tryAdd(await joined(10, cI, d2));
    ok('a no-prompt delegation for a device the inception does not list is refused, though the log lists it', noPrompt.res.ok && noPrompt.res.applied === 1 && /not listed in the identity's inception/.test(noPrompt.r.info().disputed[0].error), noPrompt.r.info().disputed);
    // the log book: an older copy of the identity's log, shown after the newer one was seen
    const bk = book();
    await bk.pin(P.did, { inception: P.log.inception, sigs: P.log.sigs, events: P.log.events });   // the book has seen the log with the removal
    const hOld = await joined(40, c1, P.dev, log0.events);
    const noBook = await tryAdd(hOld), withBook = await tryAdd(hOld, { pin: bk.pin });
    ok('(control) the older log of that identity, shown with no log book, makes the removed device look fine', noBook.res.applied === 2, noBook.r.info().disputed);
    ok('with the log book the older log is only an older copy: the kept log decides and the removed device is refused', withBook.res.ok && withBook.res.applied === 1 && /had been removed from the identity/.test(withBook.r.info().disputed[0].error), withBook.r.info().disputed);
    // a fork: two different, each valid, later histories of one identity
    const Q = await F.makePerson('none'), base = clone(Q.log);
    await F.addDevice(Q, START - HOUR); const logA = clone(Q.log);
    Q.log = clone(base); await F.addDevice(Q, START - 50 * MIN); const logB = clone(Q.log);
    ok('(control) the two histories each verify and they differ', (await kd.verifyLog(logA, Q.did)).ok && (await kd.verifyLog(logB, Q.did)).ok && kd.compareLogs(logA, logB).status === 'fork');
    const bk2 = book(); await bk2.pin(Q.did, logA);
    const qc = await F.cert(Q, { aud: ORIGIN, now: START - 5 * MIN });
    const hf = newHost(); await hf.take(O, certs[O.did], 'genesis', script[0][2]); await hf.receive(await hf.statement(Q, qc, 'member-join', {}));
    const fr = await tryAdd(hf, { pin: bk2.pin }), fnb = await tryAdd(hf);
    ok('(control) the second history is fine when no book has seen the first', fnb.res.applied === 2);
    ok('an identity whose history disagrees with what the book has seen is refused, not trusted', fr.res.ok && fr.res.applied === 1 && /disagrees with what this host has already seen/.test(fr.r.info().disputed[0].error), fr.r.info().disputed);
    ok('a pin that gives a status nobody knows is a refusal', await (async () => { const h = await build(null, 1); const x = await tryAdd(h, { pin: async () => ({ status: 'banana' }) }); return x.res.ok && x.res.applied === 0 && /could not be checked against/.test(x.r.info().disputed[0].error); })());
    ok('a pin that throws is a refusal, not a crash', await (async () => { const h = await build(null, 1); const x = await tryAdd(h, { pin: async () => { throw new Error('boom'); } }); return x.res.ok && x.res.applied === 0 && /could not be checked/.test(x.r.info().disputed[0].error); })());
  });

  await section('what is kept of the people: the longest identity log shown by a statement that checked out, and nothing from one that did not', async () => {
    const P = await F.makePerson('none'), pc = await F.cert(P, { aud: ORIGIN, now: START - 5 * MIN });
    const h = newHost(); await h.take(O, certs[O.did], 'genesis', script[0][2]);
    await h.take(P, pc, 'member-join', {});                                           // P shows the log it has: no events yet
    const shortLog = clone(P.log);
    await F.addDevice(P, START - 30 * MIN);                                           // the identity grows by one event
    await h.take(P, pc, 'post', { kind: 'text', text: 'hello' });                    // P shows the longer log
    // and a later statement that carries the OLDER log again (a stale copy: with no log book nothing refuses it)
    const stale = F.bundleOf(P, pc); stale.events = shortLog.events;
    const sst = await F.statement(P, pc, { purpose: 'keo-cx-event', aud: ORIGIN, cx: h.cx, type: 'post', body: { kind: 'text', text: 'again' } }, { time: h.clock, bundleRef: await F.bundleRef(stale) }); sst.bundle = stale;
    await h.receive(sst);
    const x = await tryAdd(h);
    ok('(control) all four entries are applied, the stale one too', x.res.ok && x.res.applied === 4, x.r.info().disputed);
    ok('the log kept for P is the longest one shown: the first one is replaced by the longer, and the stale one does not replace it', x.r.logOf(P.did) && x.r.logOf(P.did).events.length === 1 && eq(x.r.logOf(P.did).events, P.log.events));
    // a statement that is refused leaves nothing: its proof is not believed, so its log is not kept
    const M2 = await F.makePerson('none'), mc = await F.cert(M2, { aud: ORIGIN, now: START - 5 * MIN });
    const g = newHost(); await g.take(O, certs[O.did], 'genesis', script[0][2]);
    const bad = await g.statement(M2, mc, 'member-join', {}); bad.msg.sig = kd.b64u(new Uint8Array(64)); await g.receive(bad);
    await g.take(A, certs[A.did], 'member-join', {});
    const y = await tryAdd(g);
    ok('a person whose only statement was refused has no log here, and one whose statement was taken has', y.res.ok && y.r.info().disputed.length === 1 && y.r.logOf(M2.did) === null && y.r.logOf(A.did) !== null, y.r.info().disputed);
  });

  await section('key changes: who each was sealed to is listed in the library\'s order whatever order people came in, and a refused one is not recorded', async () => {
    // the pairs are made so that the order they come in is NEVER the sorted order (a list that is only sometimes unsorted would hide a missing sort)
    const pair = async () => (await Promise.all([F.makePerson('inception'), F.makePerson('inception')])).sort((a, b) => (a.did < b.did ? 1 : -1));
    const [X1, X2] = await pair(), [Y1, Y2] = await pair();
    const dids = (l) => l.map((p) => p.did).sort(), seal = (l) => l.map((p) => ({ did: p.did, encryption: p.state.encryption })).sort((a, b) => (a.did < b.did ? -1 : 1));
    const h = newHost();
    await take(h, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: X1.did }); await take(h, O, 'member-add', { did: X2.did });
    const m1 = await ep.makeEpoch({ space: h.cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: seal([O, X1, X2]) });
    const e1 = await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    await take(h, O, 'member-add', { did: Y1.did }); await take(h, O, 'member-add', { did: Y2.did });
    const m2 = await ep.makeEpoch({ space: h.cx, epoch: 2, prev: e1.id, reason: 'add', history: false, previousKey: m1.key, recipients: seal([Y1, Y2]) });
    const e2 = await take(h, O, 'epoch', m2.body, { copies: m2.copies });
    // a key change that skips a number: the reducer refuses it, and it must not appear among the key changes
    const m4 = await ep.makeEpoch({ space: h.cx, epoch: 4, prev: e2.id, reason: 'remove', history: false, recipients: seal([O, X1, X2, Y1, Y2]) });
    await take(h, O, 'epoch', m4.body, { copies: m4.copies });
    const { r, res } = await readAll(h);
    ok('(control) the log is read to the end, three entries after the key changes among them, one refused', res.ok && r.seq === h.entries.length && r.info().disputed.length === 1 && /key change/.test(r.info().disputed[0].error), r.info().disputed);
    ok('the people came in the order high-to-low, and the key change for them is listed low-to-high', r.info().members[X1.did].seq < r.info().members[X2.did].seq && eq(r.epoch(1).sealedTo, dids([O, X1, X2])));
    ok('an add is listed low-to-high too', eq(r.epoch(2).sealedTo, dids([Y1, Y2])) && r.epoch(2).reason === 'add');
    ok('a key change the reducer refused is not among the key changes, and has no reason', eq(r.epochs().map((e) => e.n), [1, 2]) && r.epoch(4) === null && r.reasonOf(4) === undefined && eq(r.reasons(), { 1: 'create', 2: 'add' }), r.epochs().map((e) => e.n));
  });

  await section('joining a private open constellation needs a mail key in the verified log of the person who joins, as at the host', async () => {
    const KEY = 'To join a private constellation your identity must have a mail key published; the key is how the group key reaches you.';
    const h = newHost();
    await take(h, O, 'genesis', { name: 'open-vault', host: HOST, policy: { join: 'open', sealed: true } });
    await take(h, N, 'member-join', {});     // no mail key at all
    await take(h, A, 'member-join', {});     // a key published by an event of the log
    await take(h, C, 'member-join', {});     // a key in the inception
    await take(h, M, 'member-join', {});     // no mail key at all
    const { r, res } = await readAll(h);
    const dis = r.info().disputed, m = r.info().members;
    ok('(control) the log is read to the end', res.ok && r.seq === h.entries.length, res);
    ok('somebody with no mail key who joins is refused in the words the host uses, twice, and is not in', dis.length === 2 && dis.every((d) => d.error === KEY) && !m[N.did] && !m[M.did], dis);
    ok('a key published by an event, and a key in the inception, both let a join through, and both people are then owed the first key', !!m[A.did] && !!m[C.did] && eq((r.plan().sealedTo || []).slice().sort(), [A.did, C.did, O.did].sort()), r.plan());
    // the same log read as a log of a constellation that is not private: no key is asked for
    const p = newHost();
    await take(p, O, 'genesis', { name: 'open-plain', host: HOST, policy: { join: 'open' } });
    await take(p, N, 'member-join', {});
    const q = await readAll(p);
    ok('a constellation that is not private takes the same person', q.res.ok && !!q.r.info().members[N.did] && q.r.info().disputed.length === 0, q.r.info().disputed);
  });

  await section('cost: an identity\'s log is checked once however many entries it signed', async () => {
    const h = await build(); let calls = 0; const orig = kd.verifyLog;
    kd.verifyLog = function () { calls++; return orig.apply(this, arguments); };
    try { await tryAdd(h); } finally { kd.verifyLog = orig; }
    ok('five entries by two people cost two checks of an identity log', calls === 2, calls);
  });

  await section('reading from a host page by page (read), and what a host may answer wrongly', async () => {
    const h = await build(), mkGet = (f) => { const n = { n: 0 }; const g = h.get(f); return { n, get: async (u) => { n.n++; return g(u); } }; };
    const base = (o) => Object.assign({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, name: 'garden' }, o);
    const a = mkGet();
    const r = await cl.read(base({ get: a.get, pageSize: 2 }));
    ok('five entries, two at a time: read whole, in three requests', r.ok === true && r.reader.seq === 5 && a.n.n === 3 && r.reader.head === h.head, { n: a.n.n, r: r.error });
    const b = mkGet(); const big = await cl.read(base({ get: b.get }));
    ok('by default one request holds this small log', big.ok === true && b.n.n === 1 && eq(big.reader.info().members, r.reader.info().members));
    ok('what was asked for is a page of fifty by default', cl.PAGE === 50 && (await (async () => { let url; await cl.read(base({ get: async (u) => { url = u; return h.get()(u); } })); return /after=0&limit=50$/.test(url); })()));
    const empty = newHost(); const none = await cl.read(base({ get: empty.get(), name: 'garden' }));
    ok('a constellation with nothing in it yet reads as an empty log', none.ok === true && none.reader.seq === 0 && none.reader.cx === null && none.reader.head === null);
    const nf = await cl.read(base({ get: h.get(), name: 'nothere' }));
    ok('a name the host does not hold is said so in words and marked notFound', nf.ok === false && nf.notFound === true && /no constellation of that name/.test(nf.error));
    let asked = 0; const badName = await cl.read(base({ get: async () => { asked++; return h.get()(''); }, name: 'A_B' }));
    ok('a name that could never be a constellation is refused before any request', badName.ok === false && asked === 0 && /A name is/.test(badName.error));
    const wrong = async (label, f, re, o) => { const x = await cl.read(base(Object.assign({ get: h.get(f) }, o))); ok(label, x.ok === false && re.test(x.error), x); return x; };
    await wrong('a summary (head) that is not the chain of its own entries is refused', (u, b2) => ({ body: Object.assign({}, b2, { head: 'x' }) }), /summary of its log does not match/);
    await wrong('a log longer than it says is refused', (u, b2) => ({ body: Object.assign({}, b2, { seq: 2 }) }), /contradicts itself/);
    await wrong('a log shorter than it says is refused', (u, b2, s) => (/after=0/.test(u) ? { body: Object.assign({}, b2, { seq: 9, entries: [], bundles: {} }) } : null), /shorter than it says/);
    await wrong('a page of more entries than were asked for is refused', (u, b2) => ({ body: Object.assign({}, b2, { entries: b2.entries.concat(b2.entries) }) }), /not a page of a log/, { pageSize: 5 });
    await wrong('a page for another name is refused', (u, b2) => ({ body: Object.assign({}, b2, { name: 'else' }) }), /not a page of a log/);
    await wrong('a page with no entries list is refused', (u, b2) => ({ body: Object.assign({}, b2, { entries: null }) }), /not a page of a log/);
    await wrong('a page that says it is another constellation is refused', (u, b2) => ({ body: Object.assign({}, b2, { cx: 'y'.repeat(43) }) }), /another constellation/);
    await wrong('an error from the host comes through in its own words', () => ({ status: 503, body: { ok: false, error: 'Busy, try later.' } }), /Busy, try later/);
    await wrong('an answer that is not JSON is a sentence', () => ({ status: 200, body: null }), /did not give that log/);
    const thrown = await cl.read(base({ get: async () => { throw new Error('The host did not answer in time.'); } }));
    ok('a host that cannot be reached is a sentence', thrown.ok === false && /did not answer in time/.test(thrown.error));
    const capped = await cl.read(base({ get: h.get(), pageSize: 2, maxEntries: 3 }));
    ok('a log longer than this device will read is refused in words, not half read', capped.ok === false && /longer than this device will read/.test(capped.error));
    const faulty = await cl.read(base({ get: (await build({ 4: { key: otherKey } })).get() }));
    ok('a receipt fault in the middle comes back with the place it happened', faulty.ok === false && faulty.at === 4 && /did not sign/.test(faulty.error));
    const wk = await cl.read(base({ get: h.get(), hostKey: otherKey.publicZ32 }));
    ok('read under a key other than the host\'s fails at the first receipt', wk.ok === false && wk.at === 1);
    const nokey = await cl.read({ host: HOST, origin: ORIGIN, name: 'garden', get: h.get() });
    ok('read with no pinned key is refused in words, not a crash', nokey.ok === false && /pinned key/.test(nokey.error));
  });

  await section('NAMES: the name@host a host gave to its people, believed only when the host\'s record and the person\'s claim both check', async () => {
    // The host's records are built from the written format: the person's claim is a real statement from a device, the host's signature is made by the hand-written copy.
    const NAMES = { O: 'olive', A: 'alice', B: 'bobby', C: 'carol' };
    const nameRec = async (P, name, o) => {
      o = o || {};
      const claim = await F.statement(P, o.cert || certs[P.did], Object.assign({ purpose: 'keo-host-claim', aud: ORIGIN, name: o.claimName || name }, o.claimFields), { time: o.claimTime !== undefined ? o.claimTime : START });
      const att = Object.assign({ v: 2, type: 'handle', host: HOST, name, did: P.did, claim: await F.helloHash(claim.msg.hello), seq: 1, status: 'active', time: F.iso(o.time !== undefined ? o.time : START + 2000) }, o.att);
      const sig = await F.hostSign((o.key || hostKey).privateKey, 'handle', att);
      return clone({ attestation: att, sig: o.sig || sig, claim: o.noClaim ? undefined : (o.claim || claim) });
    };
    const table = {}; for (const k of Object.keys(NAMES)) table[people[k].did] = await nameRec(people[k], NAMES[k]);
    // a stand-in for the shell's request(): answers GET /c/<name>/names?dids=a,b,c from `tab`; `edit(body, asked)` may change the answer
    const namesGet = (tab, o) => {
      o = o || {}; const calls = [];
      const get = async (url) => {
        calls.push(url);
        const m = /^https:\/\/tinylil\.world\/c\/([^\/?]+)\/names\?dids=(.*)$/.exec(url);
        if (!m) return { status: 404, ok: false, body: { ok: false, error: 'No such thing.' } };
        const asked = m[2].split(',').map(decodeURIComponent), names = {};
        asked.forEach((d) => { if (Object.prototype.hasOwnProperty.call(tab, d)) names[d] = tab[d]; });
        let r = { status: 200, body: { ok: true, host: HOST, name: decodeURIComponent(m[1]), names } };
        if (o.edit) { const e = o.edit(r.body, asked, url); if (e) r = { status: e.status !== undefined ? e.status : 200, body: e.body !== undefined ? e.body : r.body }; }
        return { status: r.status, ok: r.status >= 200 && r.status < 300, body: clone(r.body) };
      };
      return { get, calls };
    };
    const base = (g, dids, o) => Object.assign({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, name: 'garden', get: g.get, dids: dids }, o);
    const addr = (k) => NAMES[k] + '@' + HOST;
    const everyone = [O, A, B, C, N, M].map((p) => p.did);

    // ---- the good case
    const g1 = namesGet(table);
    let r = await cl.fetchNames(base(g1, everyone));
    ok('the people who hold a name get name@host, the others are left out (not made up)', r.ok === true && eq(Object.keys(r.names).sort(), [O.did, A.did, B.did, C.did].sort()) && r.names[A.did] === addr('A') && r.names[B.did] === addr('B') && r.names[O.did] === addr('O') && !(N.did in r.names) && !(M.did in r.names), r);
    ok('...in one plain request that names exactly the people asked about, nothing was refused', g1.calls.length === 1 && g1.calls[0].indexOf('https://tinylil.world/c/garden/names?dids=') === 0 && r.refused === 0, g1.calls);
    ok('the asked DIDs are in the request, each URL-encoded and comma separated', eq(decodeURIComponent(g1.calls[0].split('dids=')[1]).split(',').sort(), everyone.slice().sort()) && g1.calls[0].indexOf(O.did) < 0);

    // ---- what is asked: nobody, repeats, many
    const g2 = namesGet(table);
    r = await cl.fetchNames(base(g2, []));
    ok('asking about nobody sends nothing', r.ok === true && Object.keys(r.names).length === 0 && g2.calls.length === 0);
    r = await cl.fetchNames(base(g2, [A.did, A.did, 12, null, A.did]));
    ok('a DID asked twice is asked once, and things that are not text are not asked', r.ok === true && g2.calls.length === 1 && eq(Object.keys(r.names), [A.did]) && decodeURIComponent(g2.calls[0].split('dids=')[1]) === A.did, g2.calls);
    const lots = []; for (let i = 0; i < 45; i++) lots.push('did:keo:fake' + i);
    const g3 = namesGet(table);
    // the two named people sit on either side of the first boundary between requests (the 20th and the 21st asked about)
    const edge = lots.slice(0, 19).concat([B.did, A.did], lots.slice(19, 40));
    r = await cl.fetchNames(base(g3, edge));
    ok('forty-two people are asked about twenty at a time (three requests), the two either side of a boundary both named, and the answers put together', r.ok === true && edge.length === 42 && g3.calls.length === 3 && cl.NAMES_ASK === 20 && g3.calls.every((u) => decodeURIComponent(u.split('dids=')[1]).split(',').length <= 20) && eq(Object.keys(r.names).sort(), [A.did, B.did].sort()), { n: g3.calls.length, got: r.names });
    const g3b = namesGet(table);
    r = await cl.fetchNames(base(g3b, ['constructor', 'toString', 'hasOwnProperty', A.did]));
    ok('a person called constructor or toString has no record: nobody is named from the object\'s own methods, and nothing is counted refused', r.ok === true && eq(Object.keys(r.names), [A.did]) && r.refused === 0, r);
    const badAsked = await cl.fetchNames(base(g3, [A.did], { name: 'A_B' }));
    ok('a name that could never be a constellation is refused before any request', badAsked.ok === false && /A name is/.test(badAsked.error) && g3.calls.length === 3);

    // ---- a record that does not check is left out, never half believed: each case on its own, with the reason it gives
    const alice = (o) => nameRec(A, 'alice', o);
    const judge = (rec, o) => cl.verifyNameRecord(rec, Object.assign({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, did: A.did }, o));
    const good = await judge(await alice());
    ok('a good record checks on its own: the address, and its sequence number', good.ok === true && good.address === 'alice@tinylil.world' && good.seq === 1, good);
    const bad = async (label, rec, re, o) => { const v = await judge(rec, o); ok(label, v.ok === false && re.test(v.error), v); };
    const past = Date.now() - 2 * HOUR, soon = Date.now() + 10 * MIN, c2 = (aud) => F.cert(A, { aud: aud, now: START - 5 * MIN });
    await bad('a record signed by another key than the host\'s pinned one', await alice({ key: otherKey }), /did not sign/);
    await bad('...the same under the right key but with a signature copied from another record', await alice({ sig: (await nameRec(B, 'bobby')).sig }), /did not sign/);
    await bad('a record for another host', await alice({ att: { host: 'elsewhere.example' } }), /another host/);
    await bad('a name the host\'s rules would not give (too short)', await alice({ att: { name: 'al' } }), /another host or has a name/);
    await bad('a name the host keeps for itself', await alice({ att: { name: 'admin' } }), /another host or has a name/);
    await bad('a record about another identity than the one asked about (bob\'s record, checked as alice\'s)', await nameRec(B, 'bobby'), /another identity/);
    for (const [st, re] of [['released', /not an active/], ['moved', /not an active/], ['gone', /not an active/]]) await bad('a ' + st + ' record is not a name this person holds now', await alice({ att: { status: st } }), re);
    await bad('an active record that carries a place it moved to', await alice({ att: { to: 'a@b.example' } }), /not an active/);
    await bad('a sequence number of zero', await alice({ att: { seq: 0 } }), /sequence/);
    await bad('a sequence number that is not whole', await alice({ att: { seq: 1.5 } }), /sequence/);
    await bad('an old format (version 1)', await alice({ att: { v: 1 } }), /not a name record/);
    await bad('another type of record', await alice({ att: { type: 'mail' } }), /not a name record/);
    await bad('a record dated well into the future', await alice({ time: soon + HOUR, claimTime: soon + HOUR }), /bad date/, { now: Date.now() });
    await bad('a record with no date', await alice({ att: { time: 'yesterday' } }), /bad date/);
    await bad('a record with no claim', await alice({ noClaim: true }), /without the claim/);
    await bad('a claim that is not the one the host signed for (its hash differs)', await alice({ att: { claim: 'x'.repeat(43) } }), /not the one the host recorded/);
    const other = await F.statement(A, certs[A.did], { purpose: 'keo-host-claim', aud: ORIGIN, name: 'alice' }, { time: START + 500 });
    await bad('a different claim by the same person (so another hash)', await alice({ claim: other }), /not the one the host recorded/);
    await bad('a claim by somebody else, the host having signed its hash', await (async () => { const cl2 = await F.statement(B, certs[B.did], { purpose: 'keo-host-claim', aud: ORIGIN, name: 'alice' }, { time: START }); return alice({ claim: cl2, att: { claim: await F.helloHash(cl2.msg.hello) } }); })(), /another identity|claim does not hold/);
    await bad('a claim for another name than the record gives', await alice({ claimName: 'alicia' }), /another identity or for another name/);
    await bad('a claim for another purpose', await alice({ claimFields: { purpose: 'keo-cx-event' } }), /claim does not hold.*something else/);
    await bad('a claim made for another host', await alice({ claimFields: { aud: 'https://elsewhere.example' }, cert: await c2('https://elsewhere.example') }), /claim does not hold.*another host/);
    await bad('a claim from a device whose certificate names another host', await alice({ cert: await c2('https://elsewhere.example') }), /claim does not hold/);
    await bad('a claim made more than an hour before the host signed', await alice({ claimTime: START - 2 * HOUR, time: START + 2000 }), /claim does not hold.*too old/);
    await bad('a claim whose proof of identity was changed after it was signed', await (async () => { const rec = await alice(); rec.claim.bundle.events = rec.claim.bundle.events.concat([{ event: {}, sigs: {} }]); return rec; })(), /claim does not hold/);
    await bad('a record that is not an object', 'yes', /not a name record/);
    await bad('a record with the attestation missing', {}, /not a name record/);
    await bad('a record with the signature missing', await (async () => { const rec = await alice(); delete rec.sig; return rec; })(), /not a name record/);
    ok('a record that makes the checker itself fail is a sentence, not a crash', await (async () => { const v = await cl.verifyNameRecord(await alice(), { host: HOST, origin: ORIGIN, hostKey: null, did: A.did }); return v.ok === false && typeof v.error === 'string'; })());

    // ---- the same refusals through fetchNames: the bad one is out, counted, and the good ones stay
    const tab = Object.assign({}, table, { [A.did]: await alice({ key: otherKey }) });
    r = await cl.fetchNames(base(namesGet(tab), [A.did, B.did, C.did]));
    ok('one bad record among three: that person has no name, the others do, and one is counted refused', r.ok === true && eq(Object.keys(r.names).sort(), [B.did, C.did].sort()) && r.refused === 1, r);
    const swapped = Object.assign({}, table, { [A.did]: table[B.did] });
    r = await cl.fetchNames(base(namesGet(swapped), [A.did, B.did]));
    ok('a host that gives bob\'s record as alice\'s: refused for alice (it is for another identity), bob\'s own is fine', r.ok === true && eq(Object.keys(r.names), [B.did]) && r.refused === 1, r);
    const bk = await cl.fetchNames(base(namesGet(table), [A.did, B.did], { hostKey: otherKey.publicZ32 }));
    ok('read under a host key that is not the host\'s: nobody is named', bk.ok === true && Object.keys(bk.names).length === 0 && bk.refused === 2, bk);

    // ---- what a host may answer wrongly
    const wrong = async (label, o, re, extra) => { const x = await cl.fetchNames(base(namesGet(table, o), [A.did], extra)); ok(label, x.ok === false && re.test(x.error), x); return x; };
    const x404 = await wrong('a host with no such route (404) is said so and marked notFound', { edit: () => ({ status: 404, body: { ok: false, error: 'No such page.' } }) }, /does not give the names/);
    ok('...with the flag the caller reads', x404.notFound === true);
    await wrong('an error from the host comes through in its own words', { edit: () => ({ status: 503, body: { ok: false, error: 'Busy, try later.' } }) }, /Busy, try later/);
    await wrong('an answer that is not JSON is a sentence', { edit: () => ({ status: 200, body: null }) }, /did not give those names/);
    await wrong('an answer with ok false is refused', { edit: (b) => ({ body: Object.assign({}, b, { ok: false }) }) }, /did not give those names/);
    await wrong('an answer for another host is refused', { edit: (b) => ({ body: Object.assign({}, b, { host: 'else.example' }) }) }, /not a list of names/);
    await wrong('an answer for another constellation is refused', { edit: (b) => ({ body: Object.assign({}, b, { name: 'else' }) }) }, /not a list of names/);
    await wrong('an answer whose names are not an object is refused', { edit: (b) => ({ body: Object.assign({}, b, { names: [] }) }) }, /not a list of names/);
    await wrong('an answer with no names at all is refused', { edit: (b) => ({ body: { ok: true, host: b.host, name: b.name } }) }, /not a list of names/);
    const thrown = await cl.fetchNames(base({ get: async () => { throw new Error('The host did not answer in time.'); } }, [A.did]));
    ok('a host that cannot be reached is a sentence', thrown.ok === false && /did not answer in time/.test(thrown.error));
    r = await cl.fetchNames(base(namesGet(table, { edit: (b) => ({ body: Object.assign({}, b, { names: Object.assign({}, b.names, { [N.did]: table[A.did], 'did:keo:nobody': table[B.did] }) }) }) }), [A.did]));
    ok('a name the host adds for somebody that was NOT asked about is ignored (it asked about alice only)', r.ok === true && eq(Object.keys(r.names), [A.did]) && r.refused === 0, r);
    // JSON.parse makes `__proto__` an ordinary own key, as a host's answer would
    const protoBody = (b) => ({ body: Object.assign({}, b, { names: JSON.parse('{"__proto__":' + JSON.stringify(table[A.did]) + '}') }) });
    ok('(the answer built for the next check really has an own key called __proto__)', Object.prototype.hasOwnProperty.call(protoBody({}).body.names, '__proto__'));
    r = await cl.fetchNames(base(namesGet(table, { edit: protoBody }), ['__proto__', A.did]));
    ok('a key called __proto__ is no way in: it is read as a record for a DID of that name, refused, and nobody is named', r.ok === true && Object.keys(r.names).length === 0 && r.refused === 1 && Object.getPrototypeOf(r.names) === Object.prototype && ({}).kind === undefined, r);

    // ---- the log book is consulted for the identity in a claim, as for an author's statement
    let seen = []; const spy = async (did, log) => { seen.push(did); return { status: 'new' }; };
    r = await cl.fetchNames(base(namesGet(table), [A.did, B.did], { pin: spy }));
    ok('the pin is asked about each person whose claim is checked', r.ok === true && eq(seen.slice().sort(), [A.did, B.did].sort()) && Object.keys(r.names).length === 2, { seen: seen.length });
    r = await cl.fetchNames(base(namesGet(table), [A.did, B.did], { pin: async () => ({ status: 'fork' }) }));
    ok('an identity whose history disagrees with what the log book holds is not named', r.ok === true && Object.keys(r.names).length === 0 && r.refused === 2, r);
    const bk2 = book(); r = await cl.fetchNames(base(namesGet(table), [A.did, B.did, C.did], { pin: bk2.pin }));
    ok('with the real kind of log book, three people are named and their logs are kept', r.ok === true && Object.keys(r.names).length === 3 && bk2.m.size === 3, r);
    let n = 0; const orig = kd.verifyLog; kd.verifyLog = function () { n++; return orig.apply(this, arguments); };
    try { const cache = new Map(); await cl.fetchNames(base(namesGet(table), [A.did, B.did], { cache: cache })); await cl.fetchNames(base(namesGet(table), [A.did, B.did], { cache: cache })); } finally { kd.verifyLog = orig; }
    ok('with a cache given, an identity\'s log is checked once however often it is asked', n === 2, n);
  });

  await section('CARRIED NAMES: the name record a member puts in the bundle of their own statements, kept as what they said and never believed here', async () => {
    // A person whose name is on ANOTHER host carries their record (host-signed, with their claim) in `bundle.names`. The reader only keeps it: keo-hostclient.js checks it.
    const OTHER = 'elsewhere.example', ORIGIN2 = 'https://' + OTHER;
    const rec = async (P, name, o) => {
      o = o || {}; const c2 = await F.cert(P, { aud: ORIGIN2, now: START - 5 * MIN });
      const claim = await F.statement(P, c2, { purpose: 'keo-host-claim', aud: ORIGIN2, name }, { time: START });
      const att = { v: 2, type: 'handle', host: OTHER, name, did: P.did, claim: await F.helloHash(claim.msg.hello), seq: o.seq || 1, status: 'active', time: F.iso(START + 2000) };
      return clone({ attestation: att, sig: await F.hostSign((o.key || otherKey).privateKey, 'handle', att), claim });
    };
    const carry = (r) => ({ bundleExtra: { names: [r] } });
    const h = newHost();
    const rO = await rec(O, 'olive'), rA = await rec(A, 'alice'), rB = await rec(B, 'bobby'), rB2 = await rec(B, 'bobby', { seq: 2 });
    await take(h, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } }, carry(rO));
    await take(h, A, 'member-join', {}, carry(rA));
    await take(h, B, 'member-join', {}, carry(rB));
    await take(h, C, 'member-join', {});
    let { r, res } = await readAll(h);
    ok('(the constellation with carried names is read to the end, every entry applied)', res.ok === true && res.applied === h.entries.length, res);
    ok('a creator\'s, a joiner\'s and a second joiner\'s carried records are kept exactly as they sent them', eq(r.carried(O.did), rO) && eq(r.carried(A.did), rA) && eq(r.carried(B.did), rB));
    ok('a member who carried nothing has nothing, and nor has a person who never wrote', r.carried(C.did) === null && r.carried(N.did) === null);
    ok('what is handed out is a copy: changing it changes nothing inside', (() => { r.carried(A.did).attestation.name = 'x'; return eq(r.carried(A.did), rA); })());
    ok('names that are not DIDs (inherited keys, a number, nothing) give nothing', r.carried('__proto__') === null && r.carried('constructor') === null && r.carried('toString') === null && r.carried(7) === null && r.carried() === null);
    ok('the bundle is what the statement is signed over: its hash is the one the reader checked, with the record in it', h.entries[0].msg.hello.bundle === await F.bundleRef(h.bundles[h.entries[0].msg.hello.bundle]) && Array.isArray(h.bundles[h.entries[0].msg.hello.bundle].names));

    // the latest statement of an author decides
    await take(h, B, 'post', { kind: 'text', text: 'a newer record' }, carry(rB2));
    await take(h, A, 'post', { kind: 'text', text: 'no record this time' });
    ({ r } = await readAll(h));
    ok('a later statement with another record replaces it', eq(r.carried(B.did), rB2) && !eq(r.carried(B.did), rB));
    ok('a later statement with none clears it: the person chose to carry nothing now', r.carried(A.did) === null);
    await take(h, A, 'post', { kind: 'text', text: 'back again' }, carry(rA));
    ({ r } = await readAll(h));
    ok('and a still later one puts it back', eq(r.carried(A.did), rA));

    // what is never kept
    const before = h.entries.length;
    await take(h, N, 'post', { kind: 'text', text: 'I am not in' }, carry(await rec(N, 'nobody')));
    await take(h, C, 'post', { kind: 'text', text: 'disputed proof' }, Object.assign(carry(await rec(C, 'chuck')), { bundleRef: 'x'.repeat(43) }));
    ({ r, res } = await readAll(h));
    ok('(a stranger\'s post and a post whose proof does not match were taken into the log as entries)', res.ok === true && h.entries.length === before + 2);
    ok('a record from a person who is not in the constellation is not kept (the event was refused by the rule)', r.carried(N.did) === null);
    ok('a record in a statement whose proof does not match is not kept (the entry is disputed)', r.carried(C.did) === null && r.info().disputed.length >= 1);
    const bad = async (label, names, did) => {
      const hb = newHost(); await take(hb, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } }, carry(rO));
      await take(hb, A, 'member-join', {}, { bundleExtra: { names } });
      const rr = (await readAll(hb)).r; ok(label, rr.carried(A.did) === null && rr.carried(O.did) !== null, rr.carried(A.did));
    };
    await bad('names that are not a list are not kept', rA);
    await bad('an empty list is not kept', []);
    await bad('two records are not kept (a person carries one)', [rA, rA]);
    await bad('a list holding something that is not an object is not kept', ['alice@elsewhere.example']);
    await bad('a list holding null is not kept', [null]);
    await bad('a record over the byte cap is not kept', [Object.assign({}, rA, { pad: 'x'.repeat(cl.MAX_CARRIED_BYTES) })]);
    const justUnder = clone(rA); justUnder.pad = ''; justUnder.pad = 'x'.repeat(cl.MAX_CARRIED_BYTES - JSON.stringify(justUnder).length);
    const hu = newHost(); await take(hu, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } }); await take(hu, A, 'member-join', {}, carry(justUnder));
    ok('a record of exactly the cap is kept', JSON.stringify(justUnder).length === cl.MAX_CARRIED_BYTES && (await readAll(hu)).r.carried(A.did) !== null);
    const ho = newHost(); await take(ho, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } }); await take(ho, A, 'member-join', {}, carry(Object.assign(clone(justUnder), { pad: justUnder.pad + 'x' })));
    ok('and one byte over is not', (await readAll(ho)).r.carried(A.did) === null);
    const hc = newHost(); await take(hc, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } }, carry(rO)); await take(hc, A, 'member-join', {}, carry(rA));
    await take(hc, A, 'post', { kind: 'text', text: 'too big now' }, carry(Object.assign({}, rA, { pad: 'x'.repeat(cl.MAX_CARRIED_BYTES) })));
    ok('an over-cap record in a later statement clears the earlier one rather than leaving it', (await readAll(hc)).r.carried(A.did) === null);

    // a key change carries nothing by design, and says nothing about a name
    const hs = newHost(); await take(hs, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true } }, carry(rO)); await take(hs, O, 'member-add', { did: A.did }, carry(rO));
    const stS = await cs.replay(HOST, eventsOf(hs)), plan = cs.plan(stS.state);
    const sealTo = (list) => list.map((d) => { const p = Object.values(people).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    const m1 = await ep.makeEpoch({ space: hs.cx, epoch: 1, prev: null, reason: plan.reason, history: false, recipients: sealTo(plan.sealedTo) });
    await take(hs, O, 'epoch', m1.body, Object.assign({ copies: m1.copies }, carry(rB)));
    const rs = (await readAll(hs)).r;
    ok('(the key change was taken, so the next check is about a key change that counted)', rs.epoch(1) !== null && rs.info().epoch.n === 1);
    ok('a key change neither sets nor clears what its author carries (the record in it is not read, the earlier one stays)', rs.carried(O.did) !== null && eq(rs.carried(O.did), rO), rs.carried(O.did));
    const hs2 = newHost(); await take(hs2, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true } }); await take(hs2, O, 'member-add', { did: A.did });
    const st2 = await cs.replay(HOST, eventsOf(hs2)), plan2 = cs.plan(st2.state);
    const m2 = await ep.makeEpoch({ space: hs2.cx, epoch: 1, prev: null, reason: plan2.reason, history: false, recipients: sealTo(plan2.sealedTo) });
    await take(hs2, O, 'epoch', m2.body, Object.assign({ copies: m2.copies }, carry(rO)));
    const rs2 = (await readAll(hs2)).r;
    ok('and a record in a key change\'s bundle is not kept either (the key change was taken)', rs2.epoch(1) !== null && rs2.carried(O.did) === null);

    // a hostile constellation cannot make the reader hold more than the cap of authors
    const many = newHost(); await take(many, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'open' } });
    const crowd = []; for (let i = 0; i < cl.MAX_CARRIED_AUTHORS + 3; i++) crowd.push(await F.makePerson('none'));
    for (const P of crowd) { const c = await F.cert(P, { aud: ORIGIN, now: START - 5 * MIN }); await many.take(P, c, 'member-join', {}, { bundleExtra: { names: [{ n: P.did.slice(-6) }] } }); }
    const rm = (await readAll(many)).r;
    const kept = crowd.filter((P) => rm.carried(P.did) !== null).length;
    ok('with ' + crowd.length + ' authors each carrying one, only the latest ' + cl.MAX_CARRIED_AUTHORS + ' are kept (the first three, shown longest ago, are let go)', kept === cl.MAX_CARRIED_AUTHORS && crowd.slice(0, 3).every((P) => rm.carried(P.did) === null) && rm.carried(crowd[crowd.length - 1].did) !== null, kept);
  });

  await section('two readers comparing what they were shown (compareChains)', async () => {
    const h = await build(), x = (await tryAdd(h)).r.chain();
    ok('nothing kept: new', cl.compareChains(null, x).status === 'new');
    ok('the same list: same', cl.compareChains(x, x.slice()).status === 'same');
    ok('a longer list: extended; a shorter one: shorter', cl.compareChains(x.slice(0, 3), x).status === 'extended' && cl.compareChains(x, x.slice(0, 3)).status === 'shorter');
    const forked = x.slice(); forked[3] = 'zzzz';
    const f = cl.compareChains(x, forked);
    ok('one hash that differs: fork, and where', f.status === 'fork' && f.at === 4);
    await take(h, O, 'post', { kind: 'text', text: 'more' });
    ok('the same host later, with one entry more: the chain it showed before is a prefix of the new one', cl.compareChains(x, (await tryAdd(h)).r.chain()).status === 'extended');
    const other = await build();
    ok('another run of the script (other nonces, so other event ids) is a different history', cl.compareChains(x, (await tryAdd(other)).r.chain()).status === 'fork');
  });

  await section('WHO WROTE A SEALED POST AND AS WHAT: the role the author had when the host took it is kept with the post, and the reader says who began the constellation', async () => {
    const h = newHost();
    await take(h, O, 'genesis', { name: 'attic', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did, role: 'admin' }); await take(h, O, 'member-add', { did: C.did });
    const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(people).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
    const m1 = await ep.makeEpoch({ space: h.cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did, B.did, C.did]) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const say = async (P, text) => take(h, P, 'post', { kind: 'sealed', sealed: await ep.sealBody(m1.key, { space: h.cx, epoch: 1, author: P.did }, enc.encode(text)) });
    await say(O, 'by the owner'); await say(A, 'by a member'); await say(B, 'by an admin'); await say(C, 'by another member');
    await take(h, O, 'owner-add', { did: A.did });           // a member who becomes an owner
    await say(A, 'by the same person, now an owner');
    const r = (await readAll(h)).r;
    const kept = r.posts();
    ok('five posts are kept, in the order the host took them, each with the role its author had THEN: owner, member, admin, member, and the same person as an owner after being made one',
      kept.length === 5 && eq(kept.map((x) => [x.author, x.role]), [[O.did, 'owner'], [A.did, 'member'], [B.did, 'admin'], [C.did, 'member'], [A.did, 'owner']]), kept.map((x) => [x.author, x.role]));
    ok('the earlier post of the person made an owner later still says member: a later change does not rewrite what they were', kept[1].role === 'member' && r.info().members[A.did].role === 'owner');
    ok('the role is one of three words and nothing else', kept.every((x) => x.role === 'owner' || x.role === 'admin' || x.role === 'member'));
    ok('the posts are copies: changing a role handed out changes nothing inside', (() => { r.posts()[0].role = 'member'; return r.posts()[0].role === 'owner'; })());
    ok('the reader says who began the constellation: the author of the first statement, as a DID', r.info().createdBy === O.did);
    ok('that is a copy as well', (() => { const i = r.info(); i.createdBy = 'x'; return r.info().createdBy === O.did; })());
    ok('a reader that took nothing yet does not know', reader(h).info().createdBy === null);
    ok('a reader that stopped before the first entry was applied still says nothing about it', (await (async () => { const rr = reader(h); await rr.add(clone(h.entries.slice(0, 1)), clone(h.bundles)); return rr.info().createdBy; })()) === O.did);
    // a constellation that is not private keeps no sealed posts, and still says who began it
    const pub = newHost(); await take(pub, C, 'genesis', { name: 'plaza', host: HOST, policy: { join: 'open' } });
    await take(pub, A, 'member-join', {}); await take(pub, A, 'post', { kind: 'card', card: { v: 1, kind: 'postcard', title: 'Hi', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] } } });
    const rp = (await readAll(pub)).r;
    ok('a constellation that is not private says who began it too, and keeps its card as it did (no sealed post, and no role on a card)', rp.info().createdBy === C.did && rp.posts().length === 0 && rp.cards().length === 1 && rp.cards()[0].role === undefined, [rp.info().createdBy, rp.posts().length, rp.cards()]);
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('FAIL the test stopped on an error: ' + (e && e.stack)); process.exitCode = 1; });
