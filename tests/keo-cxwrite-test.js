// Node test for shell/keo-cxwrite.js: making, joining and adding people to a constellation, and giving out its key. No browser, no authenticator, no network.
// The people have REAL identity logs (tests/cxlog-fixtures.js), the key changes are made and opened by the real library (keo-epoch.js) and kept by the real
// store (keo-epochkeys.js, memory backend), what a person has to be told before anything is sent is judged by the real readiness code (keo-cxready.js), and the
// host is a SCRIPT (it takes whatever it is sent and numbers it): after each act the log is read back by the real reader (keo-cxlog.js, which applies the
// host's rules), so a wrong event shows up as an event the reader does not apply. keo-server's own rules are exercised by tests/keo-cxwrite-wire-test.js, which
// runs the same acts in the shell page against a real host.
// What is checked: the exact events each act sends (their kinds, bodies and order); that every refusal that can be said up front is said, in words, with NOTHING
// sent; a private constellation made with its first key in the same act, and the key kept only after the host took it; a key change that fails leaving no key
// kept and the constellation saying a key is due; a joiner and a friend with and without a mail key; the three reasons for a key change (create, add, remove)
// and who can make one; and that the key kept is the one the people given a copy open.
// Usage: node tests/keo-cxwrite-test.js
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cs = sh('keo-cxstate.js'), cl = sh('keo-cxlog.js'), EK = sh('keo-epochkeys.js'), ready = sh('keo-cxready.js');
const W = sh('keo-cxwrite.js'), V = sh('keo-cxview.js'), PX = sh('keo-cxpost.js'), FD = sh('keo-cxfeed.js');
const F = require('./cxlog-fixtures.js');
const subtle = globalThis.crypto.subtle;
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const HOST = 'tinylil.world', ORIGIN = 'https://tinylil.world', MIN = 60000, HOUR = 60 * MIN, START = Date.now() - HOUR;
const same = (a, b) => !!a && !!b && a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
const rejected = async (p) => { try { await p; return null; } catch (e) { return e && e.message ? e.message : String(e); } };
// a call that must go through: if it throws, that is a NAMED failure here (and the value is undefined), not a section that stops on an error
const attempt = async (name, p) => { try { return await p; } catch (e) { ok(name + ' (it threw: ' + (e && e.message) + ')', false); return undefined; } };

(async () => {
  const hostKey = await F.newHostKey();
  const people = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'event'], ['C', 'inception'], ['N', 'none'], ['X', 'inception']]) people[n] = await F.makePerson(k);
  const { O, A, C, N, X } = people;
  const certs = {};
  for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: ORIGIN, now: START - 5 * MIN });
  const aesKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const rules = { nameError: cs.nameError, hostError: (h) => (h === HOST ? null : 'That host is not one of the test\'s.') };

  // one scripted host for one constellation name; `actor` is somebody using the code under test, with a key store of their own and what they sent
  function world(name, o) {
    o = o || {};
    const H = new F.Host({ host: HOST, origin: ORIGIN, name: name || 'garden', key: hostKey, start: START });
    const friends = new Map();
    const actor = (P, aopts) => {
      aopts = aopts || {};
      const store = EK.create({ backend: EK.memoryBackend(), key: aesKey, did: P.did });
      const a = { P, store, sent: [], listed: [], changed: 0, failOn: null, reads: 0, putBytes: [], gotBytes: [], ownLogs: 0, ownOverride: null, prepared: 0, friendsReady: false, asked: [], answer: true };
      const d = {
        self: async () => ({ did: (a.as || P).did, label: 'test' }),   // `as`: the page's person changed (a sign-out and another sign-in)
        parse: (t) => V.parseAddress(t, rules),   // keo-cxview.js exports its logic in Node
        nameError: cs.nameError, hostError: rules.hostError,
        read: async (g) => {
          a.reads++;
          // a FAST actor (aopts.readers: { name: reader }) reads readers built once and sends to no host, so many reactions cost little; for how-fast tests only
          if (aopts.readers) { if (!aopts.readers[g.name]) throw Object.assign(new Error('That host has no constellation of that name.'), { notFound: true }); return { reader: aopts.readers[g.name], copy: async () => { throw new Error('not used'); } }; }
          if (!H.cx || g.name !== H.name) throw Object.assign(new Error('That host has no constellation of that name.'), { notFound: true });
          const r = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 });
          const res = await r.add(JSON.parse(JSON.stringify(H.entries)), JSON.parse(JSON.stringify(H.bundles)));
          if (!res.ok) throw new Error(res.error);
          return { reader: r, copy: async () => { throw new Error('not used'); } };
        },
        send: async (s) => {
          a.sent.push(s);
          if (a.failOn && a.failOn === s.type) throw Object.assign(new Error(a.failMessage || 'The host answered 422: test refusal.'), { status: 422 });
          if (aopts.readers) return { id: 'q' + String(a.sent.length).padStart(42, '0'), seq: a.sent.length, cx: s.cx };
          const st = await H.statement(P, certs[P.did], s.type, s.body, { cx: s.cx });
          const r = await H.receive(st, { copies: s.copies });
          return { id: r.id, seq: H.entries.length, cx: H.cx };
        },
        ownLog: async () => { a.ownLogs++; return a.ownOverride || P.log; },
        // the friend book is read into memory by `prepare`: until it is, nobody is a friend (as in the page)
        prepare: async () => { a.prepared++; a.friendsReady = true; },
        bookLog: async (did) => (people[Object.keys(people).find((k) => people[k].did === did)] || {}).log || null,
        friend: (did) => (a.friendsReady && friends.has(did) ? { did, name: friends.get(did) } : null),
        canPublishOwn: async () => false,
        keys: { put: (s, e, b) => { a.putBytes.push(b); return store.put(s, e, b); }, get: async (s, e) => { a.keyAsks = (a.keyAsks || 0) + 1; const r = await store.get(s, e); if (r) a.gotBytes.push(r); return r; } },
        list: { add: async (g) => { a.listed.push(g); } },
        changed: () => { a.changed++; },
        now: () => (a.clock === undefined ? Date.now() : a.clock),   // a test sets `clock` to move time without waiting
        epoch: ep, ready, post: PX,
        // the next event as the feed's reader holds it (the page asks keoCxFeed.eventNow): the posts opened with the keys of THIS actor, read from the same reader d.read gives
        eventNow: async (address) => {
          const pa = V.parseAddress(address, rules), g = await d.read({ host: pa.host, name: pa.name });
          const res = await FD.gather({ reader: g.reader, keys: { get: (s, e) => store.get(s, e) }, post: PX, viewer: (a.as || P).did });
          return res.event === undefined ? null : res.event;
        }
      };
      a.w = W.make(d);
      return a;
    };
    const read = async () => { const r = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 }); await r.add(JSON.parse(JSON.stringify(H.entries)), JSON.parse(JSON.stringify(H.bundles))); return r; };
    return { H, actor, friends, read };
  }
  const kinds = (a) => a.sent.map((s) => s.type);

  await section('create: a plain open constellation', async () => {
    const w = world('garden'), o = w.actor(O);
    const out = await o.w.create({ name: ' Garden ', host: HOST, join: 'open' });
    ok('one event is sent, a genesis for no constellation, with exactly the policy asked for', eq(kinds(o), ['genesis']) && o.sent[0].cx === null && eq(o.sent[0].body, { name: 'garden', host: HOST, policy: { join: 'open' } }), o.sent);
    ok('the answer names the address and the id the host numbered, and says it is not private and has no key', out.address === HOST + '/c/garden' && out.cx === w.H.cx && out.sealed === false && out.keyed === false && out.problem === null, out);
    ok('it is put on the person\'s list and the screen is told to read again', eq(o.listed, [{ host: HOST, name: 'garden' }]) && o.changed === 1, [o.listed, o.changed]);
    const r = await w.read(), info = r.info();
    ok('the log read back has the person as its owner, open to anybody, and no key', info.members[O.did].role === 'owner' && info.policy.join === 'open' && !info.policy.sealed && info.disputed.length === 0, info);
    ok('a name that is already a constellation on the host is refused with no event sent', /already has a constellation named garden/.test(await rejected(w.actor(C).w.create({ name: 'garden', host: HOST, join: 'open' }))));
  });

  await section('create: what is refused before anything is sent', async () => {
    const w = world('orchard'), o = w.actor(O), n = w.actor(N);
    const cases = [
      ['a name that is not a name', { name: 'a', host: HOST, join: 'open' }, /name/i],
      ['a reserved name', { name: 'admin', host: HOST, join: 'open' }, /kept for the host/],
      ['a host that is not valid', { name: 'orchard', host: 'nowhere', join: 'open' }, /not one of the test/],
      ['no way to join', { name: 'orchard', host: HOST }, /whether anyone may join/],
      ['a way to join that is not one', { name: 'orchard', host: HOST, join: 'closed' }, /whether anyone may join/],
      ['a past to share in a constellation that is not private', { name: 'orchard', host: HOST, join: 'open', history: true }, /Only a private constellation/]
    ];
    for (const [what, a, re] of cases) { const m = await rejected(o.w.create(a)); ok('refused: ' + what, !!m && re.test(m), m); }
    ok('a private constellation by somebody whose identity has no mail key is refused in words that name no key to look after, and sends nothing', await (async () => {
      const m = await rejected(n.w.create({ name: 'orchard', host: HOST, join: 'open', sealed: true }));
      return /not set up a way to receive/.test(m) && /cannot set it up for you/.test(m) && n.sent.length === 0 && !w.H.cx;
    })());
    const readsBefore = [o.reads, n.reads], sentBefore = n.sent.length;
    ok('sealProblem says the same without sending or reading anything, and is null for somebody with a key', (await n.w.sealProblem()) !== null && (await o.w.sealProblem()) === null && n.sent.length === sentBefore && n.reads === readsBefore[1] && o.reads === readsBefore[0]);
    ok('nothing was sent for any of these and the host holds nothing', o.sent.length === 0 && !w.H.cx);
    ok('a person with no mail key may still make a constellation that is not private', await (async () => { const out = await n.w.create({ name: 'orchard', host: HOST, join: 'invite' }); return out.cx === w.H.cx && eq(kinds(n), ['genesis']) && eq(n.sent[0].body.policy, { join: 'invite' }); })());
  });

  await section('create: a private constellation with its first key', async () => {
    const w = world('ring'), o = w.actor(O);
    const out = await o.w.create({ name: 'ring', host: HOST, join: 'open', sealed: true });
    ok('two events are sent, in order: a genesis that says private, then the first key change for that constellation', eq(kinds(o), ['genesis', 'epoch']) && eq(o.sent[0].body.policy, { join: 'open', sealed: true }) && o.sent[1].cx === w.H.cx, o.sent.map((s) => [s.type, s.cx]));
    ok('the key change is the first, a creation, with no past to share, and carries one copy for the person', o.sent[1].body.epoch === 1 && o.sent[1].body.reason === 'create' && o.sent[1].body.prev === null && o.sent[1].body.history === false && o.sent[1].copies.length === 1 && o.sent[1].copies[0].to === O.did, o.sent[1].body);
    ok('the answer says it is private and keyed, with no problem', out.sealed === true && out.keyed === true && out.problem === null, out);
    const r = await w.read();
    ok('the log read back applies both events and says no key change is due, and a post may be made', r.info().disputed.length === 0 && r.plan().due === false && r.canPost() === true, r.plan());
    const kept = await o.store.get(w.H.cx, 1);
    ok('a key is kept for epoch 1 of this constellation', !!kept && kept.length === 32);
    const dl = await ep.copyFor(r.epoch(1).body, w.H.epochs[1].copies, O.did);
    const opened = await ep.openEpoch(r.epoch(1).body, O.ctx, { sealedTo: r.epoch(1).sealedTo, download: dl });
    ok('the key kept is the one the person\'s own copy opens to', same(opened.key, kept));
    ok('a private constellation that lets new people read the past says so in its genesis', await (async () => { const w2 = world('ring2'), o2 = w2.actor(O); await o2.w.create({ name: 'ring2', host: HOST, join: 'invite', sealed: true, history: true }); return eq(o2.sent[0].body.policy, { join: 'invite', sealed: true, history: true }) && o2.sent[1].body.history === true; })());
  });

  await section('create: the key change fails after the genesis was taken', async () => {
    const w = world('ring'), o = w.actor(O);
    o.failOn = 'epoch';
    const out = await o.w.create({ name: 'ring', host: HOST, join: 'open', sealed: true });
    ok('the act does not fail: the constellation exists, and the answer says the key was not made, in words, and says what to do', out.keyed === false && /was made, but its key was not/.test(out.problem) && /Give the key/.test(out.problem) && /test refusal/.test(out.problem), out);
    ok('no key was kept (a key the host never took is never kept)', (await o.store.get(w.H.cx, 1)) === null);
    ok('it is on the list all the same', o.listed.length === 1);
    const r = await w.read();
    ok('the log says the first key is due, for the one person', r.plan().due === true && r.plan().reason === 'create' && eq(r.plan().sealedTo, [O.did]) && r.canPost() === false, r.plan());
    o.failOn = null;
    const k = await o.w.keychange({ address: HOST + '/c/ring' });
    ok('keychange then makes the first key: it says what it did, sends one epoch, and keeps the key', k.due === true && k.reason === 'create' && k.people === 1 && o.sent.filter((s) => s.type === 'epoch').length === 2 && (await o.store.get(w.H.cx, 1)) !== null, k);
    ok('and the log says nothing is due now', (await w.read()).plan().due === false);
    ok('a second keychange finds nothing due and sends nothing', await (async () => { const n = o.sent.length; const k2 = await o.w.keychange({ address: HOST + '/c/ring' }); return k2.due === false && o.sent.length === n; })());
  });

  await section('join, add, and the key that follows', async () => {
    const w = world('ring'), o = w.actor(O), a = w.actor(A), n = w.actor(N), c = w.actor(C);
    await o.w.create({ name: 'ring', host: HOST, join: 'open', sealed: true });
    const join = await a.w.join({ address: 'https://' + HOST + '/c/ring/' });
    ok('a join sends one member-join for this constellation with nothing in its body, and the answer says private', eq(kinds(a), ['member-join']) && a.sent[0].cx === w.H.cx && eq(a.sent[0].body, {}) && join.sealed === true && join.already === false, a.sent);
    ok('the constellation is put on the joiner\'s list', eq(a.listed, [{ host: HOST, name: 'ring' }]));
    let r = await w.read();
    ok('the log applies it: the joiner is a member, and a key change for the new person is now due, so nobody can post', r.info().members[A.did].role === 'member' && r.info().disputed.length === 0 && r.plan().reason === 'add' && eq(r.plan().sealedTo, [A.did]) && r.canPost() === false, r.plan());
    ok('somebody joining a private constellation with no mail key is refused up front, in words, and sends nothing', await (async () => { const m = await rejected(n.w.join({ address: HOST + '/c/ring' })); return /not set up a way to receive/.test(m) && n.sent.length === 0; })());
    ok('joining a constellation that does not exist says which host has none, and sends nothing', await (async () => { const m = await rejected(c.w.join({ address: HOST + '/c/nothere' })); return /has no constellation named nothere/.test(m) && c.sent.length === 0; })());
    ok('an address that is not an address is refused with the screen\'s own sentence', /not an address this version reads|Type or paste/.test(await rejected(c.w.join({ address: 'banana' }))) && c.sent.length === 0);
    ok('somebody already in only has it put on their list: nothing is sent', await (async () => { const before = a.sent.length; const again = await a.w.join({ address: HOST + '/c/ring' }); return again.already === true && a.sent.length === before; })());

    // the owner gives the key to the person who joined
    const reasonless = await a.w.keychange({ address: HOST + '/c/ring' }).catch((e) => e.message);
    ok('a member who is not an owner or an admin cannot give out the key', /Only an owner or an admin may give out the key/.test(reasonless), reasonless);
    const fresh = w.actor(O);
    const m1 = await rejected(fresh.w.keychange({ address: HOST + '/c/ring' }));
    ok('an owner whose device does not hold the current key is told to open the waiting keys first, and nothing is sent', /does not hold the group's current key/.test(m1) && !fresh.sent.some((s) => s.type === 'epoch'), m1);
    const k = await o.w.keychange({ address: HOST + '/c/ring' });
    ok('the owner\'s key change is a step on (add), epoch 2, with one copy, for the person who joined only', k.reason === 'add' && k.people === 1 && o.sent[o.sent.length - 1].body.epoch === 2 && o.sent[o.sent.length - 1].body.reason === 'add' && eq(o.sent[o.sent.length - 1].copies.map((x) => x.to), [A.did]), o.sent[o.sent.length - 1].body);
    r = await w.read();
    ok('the log applies it and the constellation can be posted to again', r.info().disputed.length === 0 && r.plan().due === false && r.canPost() === true);
    const k1 = await o.store.get(w.H.cx, 1), k2 = await o.store.get(w.H.cx, 2);
    ok('the owner keeps the new key, which is the first key stepped on', !!k2 && same(await ep.ratchetKey(k1, w.H.cx, 2), k2));
    const e2 = r.epoch(2), dl = await ep.copyFor(e2.body, w.H.epochs[2].copies, A.did);
    const opened = await ep.openEpoch(e2.body, A.ctx, { sealedTo: e2.sealedTo, download: dl });
    ok('the person who joined opens their copy to the same key', same(opened.key, k2));

    // a failed key change keeps nothing
    await w.H.take(C, certs[C.did], 'member-join', {});
    r = await w.read();
    ok('(setup) a second person joins and the next key is due for them alone', r.plan().due === true && eq(r.plan().sealedTo, [C.did]));
    o.failOn = 'epoch';
    ok('the host refusing the key change is said in the host\'s words', /test refusal/.test(await rejected(o.w.keychange({ address: HOST + '/c/ring' }))));
    ok('and no key for epoch 3 is kept, so the owner\'s store has not run ahead of the log', (await o.store.get(w.H.cx, 3)) === null && (await w.read()).plan().due === true);
    o.failOn = null;
    await o.w.keychange({ address: HOST + '/c/ring' });
    ok('the same key change succeeds when the host takes it', (await o.store.get(w.H.cx, 3)) !== null && (await w.read()).plan().due === false);

    // a departure: a FRESH key for everybody left
    await w.H.take(A, certs[A.did], 'member-remove', { did: A.did });
    r = await w.read();
    ok('(setup) after somebody leaves a fresh key is due for everybody left', r.plan().reason === 'remove' && eq(r.plan().sealedTo, [C.did, O.did].sort()), r.plan());
    const before = o.sent.length;
    const rk = await o.w.keychange({ address: HOST + '/c/ring' });
    ok('keychange makes a new key for them (not a step on), epoch 4, with a copy each', rk.reason === 'remove' && rk.people === 2 && o.sent[before].body.reason === 'remove' && o.sent[before].body.epoch === 4 && o.sent[before].copies.length === 2, o.sent[before].body);
    const k3 = await o.store.get(w.H.cx, 3), k4 = await o.store.get(w.H.cx, 4);
    ok('the new key is not the old one stepped on', !!k4 && !same(await ep.ratchetKey(k3, w.H.cx, 4), k4));
  });

  await section('a private constellation that is not open, and adding a friend', async () => {
    const w = world('club'), o = w.actor(O), a = w.actor(A), c = w.actor(C), n = w.actor(N), x = w.actor(X);
    await o.w.create({ name: 'club', host: HOST, join: 'invite', sealed: true });
    ok('joining a constellation that is by invitation is refused in words and sends nothing', /joined by invitation/.test(await rejected(x.w.join({ address: HOST + '/c/club' }))) && x.sent.length === 0);
    w.friends.set(C.did, 'Cleo'); w.friends.set(N.did, 'Nils'); w.friends.set(A.did, 'Ada');
    ok('somebody who is not a friend is refused and nothing is sent', /Only a friend you have added/.test(await rejected(o.w.invite({ address: HOST + '/c/club', did: X.did }))) && o.sent.length === 2);
    ok('something that is not an identity is refused', /not somebody who can be added/.test(await rejected(o.w.invite({ address: HOST + '/c/club', did: 'did:keo:nope' }))));
    ok('a friend whose identity has no mail key cannot be added to a private constellation: the sentence names them and says to ask them, and nothing is sent', await (async () => {
      const m = await rejected(o.w.invite({ address: HOST + '/c/club', did: N.did }));
      return /Nils/.test(m) && /Ask them to set that up first/.test(m) && o.sent.length === 2;
    })());
    const added = await o.w.invite({ address: HOST + '/c/club', did: C.did });
    ok('adding a friend sends one member-add naming their identity as a member, and says their name', eq(o.sent[2].type, 'member-add') && eq(o.sent[2].body, { did: C.did, role: 'member' }) && o.sent[2].cx === w.H.cx && added.name === 'Cleo' && added.sealed === true, [o.sent[2], added]);
    let r = await w.read();
    ok('the log applies it and a key for the friend is due, for them alone', r.info().members[C.did].role === 'member' && r.info().disputed.length === 0 && r.plan().reason === 'add' && eq(r.plan().sealedTo, [C.did]), r.plan());
    ok('adding somebody who is already in is refused', /Cleo is already in/.test(await rejected(o.w.invite({ address: HOST + '/c/club', did: C.did }))));
    ok('a member who is not an owner or an admin may not add anybody', await (async () => { const m = await rejected(c.w.invite({ address: HOST + '/c/club', did: A.did })); return /Only an owner or an admin may add somebody/.test(m) && c.sent.length === 0 ? true : m; })() === true);
    ok('(the friend list is the actor\'s own: a friend of somebody else is not one here)', await (async () => { const fresh = world('club'); return fresh.actor(O).w.invite({ address: HOST + '/c/club', did: C.did }).then(() => false, (e) => /friend/.test(e.message) || /no constellation/.test(e.message)); })());
    await o.w.keychange({ address: HOST + '/c/club' });
    r = await w.read();
    ok('the owner then gives the key and the friend can open it', r.plan().due === false && r.canPost() === true);
    ok('a constellation that is not private takes a friend with no mail key', await (async () => { const w2 = world('plain'), o2 = w2.actor(O); await o2.w.create({ name: 'plain', host: HOST, join: 'invite' }); w2.friends.set(N.did, 'Nils'); const out = await o2.w.invite({ address: HOST + '/c/plain', did: N.did }); const rr = await w2.read(); return out.sealed === false && rr.info().members[N.did].role === 'member' && rr.plan().sealed === false; })());
  });

  await section('keys are overwritten, the friend book is read, the own log is the one used', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const w = world('ring'), o = w.actor(O);
    await o.w.create({ name: 'ring', host: HOST, join: 'open', sealed: true });
    ok('the key made for a private constellation is overwritten once the act is over, and the store still holds it', o.putBytes.length === 1 && zero(o.putBytes[0]) && (await o.store.get(w.H.cx, 1)).some((x) => x !== 0));
    await w.H.take(A, certs[A.did], 'member-join', {});
    o.gotBytes.length = 0; o.putBytes.length = 0;
    await o.w.keychange({ address: HOST + '/c/ring' });
    ok('the earlier key read to step on from, and the new key, are both overwritten after a key change', o.gotBytes.length === 1 && zero(o.gotBytes[0]) && o.putBytes.length === 1 && zero(o.putBytes[0]), [o.gotBytes.length, o.putBytes.length]);
    ok('a key change for a step on reads the friend book first', o.prepared >= 1, o.prepared);

    // a fresh key for everybody left is sealed to the owner too, so it reads the owner's own log from this device
    await w.H.take(C, certs[C.did], 'member-join', {});
    await w.H.take(A, certs[A.did], 'member-remove', { did: A.did });
    const bad = w.actor(O);
    await bad.store.put(w.H.cx, 1, new Uint8Array(32).fill(7)); await bad.store.put(w.H.cx, 2, new Uint8Array(32).fill(8));
    bad.ownOverride = N.log;
    const m = await rejected(bad.w.keychange({ address: HOST + '/c/ring' }));
    ok('a key change is refused in words, with nothing sent, when the log kept on this device has no key for the owner to be given a copy', !!m && /mail key|way to receive|record/i.test(m) && bad.sent.length === 0 && bad.ownLogs >= 1, [m, bad.ownLogs]);
    ok('with the right log from this device the same owner gets as far as sending a fresh key', await (async () => { const good = w.actor(O); const n0 = good.ownLogs; const k = await good.w.keychange({ address: HOST + '/c/ring' }); return k.due === true && k.reason === 'remove' && good.sent.length === 1 && good.ownLogs > n0; })());

    // a private constellation that lets new people read the past: a fresh key for the people left still needs the key before it
    const wh = world('hist'), oh = wh.actor(O);
    await oh.w.create({ name: 'hist', host: HOST, join: 'invite', sealed: true, history: true });
    wh.friends.set(C.did, 'Cleo');
    await oh.w.invite({ address: HOST + '/c/hist', did: C.did });
    await oh.w.keychange({ address: HOST + '/c/hist' });
    await wh.H.take(O, certs[O.did], 'member-remove', { did: C.did });
    const lost = wh.actor(O);
    const mh = await rejected(lost.w.keychange({ address: HOST + '/c/hist' }));
    ok('where new people read the past, a fresh key after a departure needs the earlier key too: without it the person is told to open the waiting keys, and nothing is sent', /does not hold the group's current key/.test(mh) && !lost.sent.some((x) => x.type === 'epoch'), mh);
    const rr = await oh.w.keychange({ address: HOST + '/c/hist' });
    ok('and with it the key change is made (a fresh key, epoch 3) and the past is kept', rr.reason === 'remove' && oh.sent[oh.sent.length - 1].body.epoch === 3 && oh.sent[oh.sent.length - 1].body.history === true, oh.sent[oh.sent.length - 1].body);
  });

  await section('post: a postcard in a private constellation', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }, extra || {});
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const ADDR = HOST + '/c/ring';
    const w = world('ring'), o = w.actor(O), a = w.actor(A);
    await o.w.create({ name: 'ring', host: HOST, join: 'open', sealed: true });
    const sentBefore = o.sent.length, listedBefore = o.listed.length, changedBefore = o.changed;
    o.gotBytes.length = 0;
    const out = await o.w.post({ address: ADDR, card: card('Hello, ring', { title: 'First' }), confirm: confirmOf(o) });
    const ev = w.H.entries[w.H.entries.length - 1], hello = ev.msg.hello;
    ok('one event is sent, a post for this constellation, whose body is a sealed post and nothing else', eq(kinds(o).slice(sentBefore), ['post']) && o.sent[sentBefore].cx === w.H.cx && Object.keys(o.sent[sentBefore].body).sort().join() === 'kind,sealed' && o.sent[sentBefore].body.kind === 'sealed', o.sent[sentBefore]);
    ok('it is sealed under epoch 1, the key made at creation, and the host holds exactly that body', o.sent[sentBefore].body.sealed.epoch === 1 && hello.type === 'post' && eq(hello.body, o.sent[sentBefore].body), hello.body);
    ok('the answer is the address, the post\'s id and its number, and nothing else (no key, no constellation id)', eq(Object.keys(out).sort(), ['address', 'id', 'seq']) && out.address === ADDR && /^[A-Za-z0-9_-]{43}$/.test(out.id) && out.seq === w.H.entries.length && out.id === (await F.helloHash(hello)), out);
    let r = await w.read();
    ok('the log read back by the real reader applies it, disputes nothing, and the constellation can still be posted to', r.info().disputed.length === 0 && r.info().seq === out.seq && r.canPost() === true, r.info());
    const k1 = await o.store.get(w.H.cx, 1);
    const opened = await PX.openPost(hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 });
    ok('opened with the key this device kept, as the author, it is the card sent (rebuilt)', eq(opened, { v: 1, kind: 'postcard', title: 'First', doc: card('Hello, ring').doc }), opened);
    ok('it does not open as another author, or in another constellation', await (async () => {
      const m1 = await PX.openPost(hello.body, k1, { space: w.H.cx, author: A.did, epoch: 1 }).then(() => null, (e) => e.code);
      const m2 = await PX.openPost(hello.body, k1, { space: 'x'.repeat(43), author: O.did, epoch: 1 }).then(() => null, (e) => e.code);
      return m1 === 'damaged' && m2 === 'damaged';
    })());
    ok('the question was asked once, after the checks, with the address, the card\'s own title and its first words, and whether it answers a post', o.asked.length === 1 && eq(o.asked[0], { address: ADDR, title: 'First', excerpt: 'Hello, ring', reply: false }), o.asked);
    ok('the key was read twice (to see that it is held, then to seal) and every copy read is overwritten', o.gotBytes.length === 2 && o.gotBytes.every(zero), o.gotBytes.length);
    ok('nothing was kept: no key written, nothing put on a list, the screen not told to read again', o.putBytes.length === 1 && o.listed.length === listedBefore && o.changed === changedBefore, [o.putBytes.length, o.listed.length, o.changed]);

    ok('the question names the address as the code parsed it, not as it was written', await (async () => { const n = o.asked.length; await o.w.post({ address: 'HTTPS://' + HOST.toUpperCase() + '/c/Ring/', card: card('typed another way'), confirm: confirmOf(o) }); return o.asked[n].address === ADDR; })());
    ok('a certificate kind given by code in this page reaches the send, and none is added when none is given', await (async () => { const n = o.sent.length; await o.w.post({ address: ADDR, card: card('via'), via: 'inception', confirm: confirmOf(o) }); await o.w.post({ address: ADDR, card: card('no via'), confirm: confirmOf(o) }); return o.sent[n].via === 'inception' && o.sent[n + 1].via === undefined; })());
    ok('a key that is gone from this device while the question was open is said in words, and nothing is sent', await (async () => {
      const n = o.sent.length, m = await rejected(o.w.post({ address: ADDR, card: card('gone'), confirm: async () => { await o.store.forget(w.H.cx); return true; } }));
      await o.store.put(w.H.cx, 1, k1);
      return /does not hold the group's current key/.test(m) && o.sent.length === n;
    })());

    // a reply names an earlier post in the sealed card, not in anything the host sees
    const lenBeforeReply = w.H.entries.length;
    const rep = await o.w.post({ address: ADDR, card: card('Thanks', { replyTo: { id: out.id } }), confirm: confirmOf(o) });
    const replyAsk = o.asked[o.asked.length - 1];
    ok('a reply says so in the question, carries the id inside the sealed card, and the host sees nothing of it', replyAsk.reply === true && (await PX.openPost(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 })).replyTo.id === out.id && !JSON.stringify(w.H.entries[w.H.entries.length - 1].msg.hello.body).includes(out.id) && rep.seq === lenBeforeReply + 1);

    // the question: only a plain yes sends
    const n0 = o.sent.length;
    o.answer = false;
    ok('a "no" sends nothing and says it was not confirmed', /Not posted: it was not confirmed/.test(await rejected(o.w.post({ address: ADDR, card: card('no'), confirm: confirmOf(o) }))) && o.sent.length === n0);
    o.gotBytes.length = 0;
    o.answer = 'yes';
    ok('an answer that is not exactly true is no (a string, a number)', /not confirmed/.test(await rejected(o.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(o) }))) && o.sent.length === n0);
    o.answer = 1;
    ok('... a one is no too', /not confirmed/.test(await rejected(o.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(o) }))) && o.sent.length === n0);
    ok('after two more refusals the key read each time to see that it is held was overwritten, and no second read was made to seal', o.gotBytes.length === 2 && o.gotBytes.every(zero), o.gotBytes.length);
    o.answer = true;
    ok('no question function at all is refused: a post is never sent without asking', /not sent without asking/.test(await rejected(o.w.post({ address: ADDR, card: card('x') }))) && o.sent.length === n0);

    // everything that can be refused is refused before the question
    const asked0 = o.asked.length;
    const big = card('x'.repeat(19000), { title: '' }); big.doc.content.push({ type: 'paragraph', content: [{ type: 'text', text: 'y'.repeat(19000) }] });
    const cases = [
      ['an address that is not one', { address: 'banana', card: card('x') }, /not an address this version reads|Type or paste/],
      ['something that is not a card', { address: ADDR, card: 'hello' }, /not a card/],
      ['no card', { address: ADDR }, /not a card/],
      ['a card with attachments', { address: ADDR, card: card('x', { attachments: [{ name: 'a.png' }] }) }, /cannot carry attachments/],
      ['a card with a picture in it', { address: ADDR, card: { v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, { type: 'image', attrs: { src: 'https://x.test/a.png' } }] } } }, /cannot hold a picture/],
      ['a card with no words', { address: ADDR, card: card('   ') }, /needs some words/],
      ['a card that is too long to send', { address: ADDR, card: big }, /too long to send/]
    ];
    for (const [what, args, re] of cases) { const m = await rejected(o.w.post(Object.assign({ confirm: confirmOf(o) }, args))); ok('refused before the question: ' + what, !!m && re.test(m), m); }
    ok('a card with an empty list of attachments is the same as one with none, and the list is not sent', await (async () => {
      const q = await o.w.post({ address: ADDR, card: card('none', { attachments: [] }), confirm: confirmOf(o) });
      const body = await PX.openPost(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 });
      return q.seq === w.H.entries.length && !('attachments' in body);
    })());
    ok('nothing was sent and no question asked for any of those but the last', o.sent.length === n0 + 1 && o.asked.length === asked0 + 1, [o.sent.length - n0, o.asked.length - asked0]);

    // where posting is not possible
    const asked1 = o.asked.length;
    const plain = world('garden'), po = plain.actor(O);
    await po.w.create({ name: 'garden', host: HOST, join: 'open' });
    const PADDR = HOST + '/c/garden';
    // a constellation that is not private takes the card in the clear
    {
      const withAttachments = Object.assign(card('Hello everyone', { title: 'Welcome' }), { attachments: [] });
      const out = await po.w.post({ address: PADDR, card: withAttachments, confirm: confirmOf(po) });
      const sentBody = po.sent[1] && po.sent[1].body, held = plain.H.entries[plain.H.entries.length - 1].msg.hello.body;
      ok('a card in a constellation that is not private is sent in the clear: one question, one event of type post with the body { kind: card, card }', po.sent.length === 2 && po.sent[1].type === 'post' && eq(Object.keys(sentBody), ['kind', 'card']) && sentBody.kind === 'card' && po.asked.length === 1, [po.sent.length, po.asked.length]);
      ok('...the card is the card REBUILT by the checker (the empty attachments list an editor writes is not sent), with the title and the words', !('attachments' in sentBody.card) && sentBody.card.title === 'Welcome' && sentBody.card.doc.content[0].content[0].text === 'Hello everyone' && eq(held, sentBody));
      ok('...the question says the post is public: the flag, the address, the title and the first words', po.asked[0].public === true && po.asked[0].address === PADDR && po.asked[0].title === 'Welcome' && po.asked[0].excerpt === 'Hello everyone' && po.asked[0].reply === false, po.asked[0]);
      ok('...no key was asked of the store, the answer names the address, the id the host gave and the number', po.gotBytes.length === 0 && !po.keyAsks && out.address === PADDR && out.id === plain.H.entries[plain.H.entries.length - 1].receipt.event && out.seq === plain.H.entries.length, out);
      ok('...and the reader of the log keeps it as a public card of its own by the poster', await (async () => { const r = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 }); await r.add(JSON.parse(JSON.stringify(plain.H.entries)), JSON.parse(JSON.stringify(plain.H.bundles))); const c = r.cards(); return c.length === 1 && c[0].author === O.did && c[0].card.title === 'Welcome' && r.posts().length === 0; })());
      const before = po.sent.length, askedBefore = po.asked.length;
      po.answer = false;
      const declined = await rejected(po.w.post({ address: PADDR, card: card('Not this one'), confirm: confirmOf(po) }));
      po.answer = true;
      ok('a "no" to the question sends nothing and says it was not confirmed', /not confirmed/.test(declined) && po.sent.length === before && po.asked.length === askedBefore + 1, declined);
      const reply = await po.w.post({ address: PADDR, card: card('A reply', { replyTo: { id: out.id } }), confirm: confirmOf(po) });
      ok('a reply names the post it answers, in the card, and the question says it answers an earlier post', po.sent[po.sent.length - 1].body.card.replyTo.id === out.id && po.asked[po.asked.length - 1].reply === true && reply.seq === out.seq + 1);
      const b1 = po.sent.length, a1 = po.asked.length;
      const refusals = [];
      for (const [what, c, re] of [['a card with no words', card(''), /text that is not valid|some words/], ['a card with a picture', card('look', { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'look' }] }, { type: 'image', attrs: { src: 'https://x.test/a.png' } }] } }), /picture/], ['a card that is too long', card('x', { doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(15000) }] }, { type: 'paragraph', content: [{ type: 'text', text: 'y'.repeat(15000) }] }, { type: 'paragraph', content: [{ type: 'text', text: 'z'.repeat(15000) }] }] } }), /too long/]]) refusals.push([what, re.test(await rejected(po.w.post({ address: PADDR, card: c, confirm: confirmOf(po) })))]);
      ok('a card with no words, with a picture, and one that is too long are each refused in words before the question', refusals.every((r) => r[1]) && po.sent.length === b1 && po.asked.length === a1, refusals);
      const xw = plain.actor(X), mx = await rejected(xw.w.post({ address: PADDR, card: card('x'), confirm: confirmOf(xw) }));
      ok('somebody who is not in a constellation that is not private is refused in words before any question, with nothing sent', /Only a member/.test(mx) && xw.sent.length === 0 && xw.asked.length === 0, mx);
    }
    ok('somebody who is not in the constellation is refused in words, with nothing sent and no question', await (async () => { const x = w.actor(X), m = await rejected(x.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(x) })); return /Only a member of .* may post/.test(m) && x.sent.length === 0 && x.asked.length === 0; })());
    ok('a constellation that does not exist is refused in the words for it', /has no constellation named nothere/.test(await rejected(o.w.post({ address: HOST + '/c/nothere', card: card('x'), confirm: confirmOf(o) }))));
    const bare = world('bare'), bo = bare.actor(O);
    bo.failOn = 'epoch';
    await bo.w.create({ name: 'bare', host: HOST, join: 'open', sealed: true });
    bo.failOn = null;
    await bare.H.take(A, certs[A.did], 'member-join', {});
    const ba = bare.actor(A);
    ok('with no key made yet: the owner is told to give it from the Constellations window, a member to ask an owner or an admin, and nothing is sent or asked', await (async () => {
      const m1 = await rejected(bo.w.post({ address: HOST + '/c/bare', card: card('x'), confirm: confirmOf(bo) })), m2 = await rejected(ba.w.post({ address: HOST + '/c/bare', card: card('x'), confirm: confirmOf(ba) }));
      return /has no key yet/.test(m1) && /Give the key from the Constellations window/.test(m1) && /has no key yet/.test(m2) && /owner or an admin has to give the key/.test(m2) && eq(kinds(bo), ['genesis', 'epoch']) && ba.sent.length === 0 && bo.asked.length + ba.asked.length === 0;
    })());

    // a key change is due: the second person has joined the first group
    await a.w.join({ address: ADDR });
    ok('with a key change due (somebody joined) the owner is told to give the key, a member to ask for it, and nothing is sent or asked', await (async () => {
      const m1 = await rejected(o.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(o) })), m2 = await rejected(a.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(a) }));
      return /must be renewed/.test(m1) && /Give the key from the Constellations window/.test(m1) && /must be renewed/.test(m2) && /owner or an admin has to do that first/.test(m2) && a.sent.length === 1 && a.asked.length === 0 && o.asked.length === asked1;
    })());
    const lone = w.actor(O), mk = await rejected(lone.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(lone) }));
    ok('(a key change is due for them too, so that is the answer a device with no key gets first: the log is checked before the store)', /must be renewed/.test(mk) && lone.sent.length === 0);
    await o.w.keychange({ address: ADDR });
    const fresh = w.actor(O), mf = await rejected(fresh.w.post({ address: ADDR, card: card('x'), confirm: confirmOf(fresh) }));
    ok('a device that does not hold the current key is told to open the waiting keys, with nothing sent and no question', /does not hold the group's current key/.test(mf) && /Approve/.test(mf) && fresh.sent.length === 0 && fresh.asked.length === 0, mf);

    // a second person, with the key their own copy opens to, posts under their own name in epoch 2
    const k2 = await o.store.get(w.H.cx, 2);
    await a.store.put(w.H.cx, 2, k2);
    const ap = await a.w.post({ address: ADDR, card: card('From Ada'), confirm: confirmOf(a) });
    const aev = w.H.entries[w.H.entries.length - 1];
    ok('the second person\'s post is sealed under epoch 2, as them, and the host shows them as its author', ap.seq === w.H.entries.length && aev.msg.hello.body.sealed.epoch === 2 && aev.msg.hello.did === A.did, [aev.msg.hello.body.sealed.epoch, aev.msg.hello.did]);
    ok('it opens with the epoch 2 key as them and not as the owner', (await PX.openPost(aev.msg.hello.body, k2, { space: w.H.cx, author: A.did, epoch: 2 })).doc.content[0].content[0].text === 'From Ada' && (await PX.openPost(aev.msg.hello.body, k2, { space: w.H.cx, author: O.did, epoch: 2 }).then(() => 'opened', (e) => e.code)) === 'damaged');
    ok('it does not open with the epoch 1 key (said to be the key of epoch 1)', (await PX.openPost(aev.msg.hello.body, k1, { space: w.H.cx, author: A.did, epoch: 1 }).then(() => 'opened', (e) => e.code)) === 'wrong-epoch');
    r = await w.read();
    ok('the log applies both people\'s posts with nothing disputed', r.info().disputed.length === 0 && r.canPost() === true);

    // a send that fails keeps nothing, and the same post can be tried again
    const f0 = { sent: o.sent.length, listed: o.listed.length, changed: o.changed, put: o.putBytes.length, entries: w.H.entries.length };
    o.gotBytes.length = 0; o.failOn = 'post';
    const mfail = await rejected(o.w.post({ address: ADDR, card: card('will fail'), confirm: confirmOf(o) }));
    ok('the host\'s refusal is said in the host\'s words', /test refusal/.test(mfail), mfail);
    ok('one attempt was made, and the host holds nothing new', o.sent.length === f0.sent + 1 && w.H.entries.length === f0.entries);
    ok('nothing is kept after a failed send: no key written, no list entry, no screen refresh, and every key copy read is overwritten', o.putBytes.length === f0.put && o.listed.length === f0.listed && o.changed === f0.changed && o.gotBytes.length === 2 && o.gotBytes.every(zero) && (await o.store.get(w.H.cx, 3)) === null, [o.putBytes.length, o.gotBytes.length]);
    o.failOn = null;
    const again = await o.w.post({ address: ADDR, card: card('will not fail'), confirm: confirmOf(o) });
    ok('the same act then goes through, as the next number', again.seq === f0.entries + 1 && (await w.read()).info().disputed.length === 0);
  });

  await section('post: a place on a card (a square, sealed with the card, never in the clear)', async () => {
    const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }, extra || {});
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const ADDR = HOST + '/c/spot';
    const w = world('spot'), o = w.actor(O);
    await o.w.create({ name: 'spot', host: HOST, join: 'open', sealed: true });
    const k1 = await o.store.get(w.H.cx, 1);
    const n0 = o.sent.length;
    const out = await o.w.post({ address: ADDR, card: card('From the bay', { title: 'Bay', place: '849VQH00+' }), confirm: confirmOf(o) });
    const held = w.H.entries[w.H.entries.length - 1].msg.hello;
    ok('a card with a place is sent as one sealed post, the same shape as any other', o.sent.length === n0 + 1 && o.sent[n0].type === 'post' && Object.keys(o.sent[n0].body).sort().join() === 'kind,sealed' && out.seq === w.H.entries.length, Object.keys(o.sent[n0].body));
    const opened = await PX.openPost(held.body, k1, { space: w.H.cx, author: O.did, epoch: 1 });
    ok('opened with the group key the place is inside the card, as the square', opened.place === '849VQH00+' && opened.title === 'Bay', opened);
    ok('the host entry holds no word of the place, nor the code (it is inside the seal)', !JSON.stringify(w.H.entries[w.H.entries.length - 1]).includes('849VQH'), null);
    ok('the question carries the square as the checker rebuilt it, and is asked once', o.asked.length === 1 && o.asked[0].place === '849VQH00+' && o.asked[0].title === 'Bay' && o.asked[0].reply === false, o.asked[0]);
    await o.w.post({ address: ADDR, card: card('No place here'), confirm: confirmOf(o) });
    ok('a card with no place is asked about with no place member at all', !('place' in o.asked[1]), o.asked[1]);
    await o.w.post({ address: ADDR, card: card('Null place', { place: null }), confirm: confirmOf(o) });
    ok('a place of null means none, and is not sent', !('place' in o.asked[2]) && !('place' in (await PX.openPost(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 }))), o.asked[2]);

    // the bytes of the card that the shell rebuilds (to check it, and to read the square back for the question) hold the person's words: each array it is handed is overwritten after use.
    // The module's `toBytes` is wrapped for this one post only, to keep what it hands out; the wrapper changes nothing else and is taken off again.
    {
      const realTo = PX.toBytes, seen = [];
      PX.toBytes = function () { const r = realTo.apply(this, arguments); seen.push(r); return r; };
      try { await o.w.post({ address: ADDR, card: card('Wipe check', { title: 'Wipe', place: '849VQH00+' }), confirm: confirmOf(o) }); } finally { PX.toBytes = realTo; }
      ok('every array of card bytes the shell asked for while posting a card with a location is overwritten afterwards (at least the checking one and the one read for the question)', seen.length >= 2 && seen.every((b) => b.every((x) => x === 0)), seen.map((b) => b.length));
    }
    // what is refused, before the question, with nothing sent
    const asked0 = o.asked.length, sent0 = o.sent.length;
    const bad = [
      ['a longer code (a finer square)', '849VQH00+GG', /code of six digits/],
      ['a code with eight digits', '849VQHFG+', /code of six digits/],
      ['a code with a lower-case letter', '849vqh00+', /code of six digits/],
      ['a code with a letter outside the alphabet', '849VQA00+', /code of six digits/],
      ['a code with no plus', '849VQH00', /code of six digits/],
      ['a latitude beyond the pole', 'X9VQH000+', /code of six digits/],
      ['a number', 849, /code of six digits/],
      ['an object', { lat: 37, lng: -122 }, /code of six digits/],
      ['an empty string', '', /code of six digits/]
    ];
    for (const [what, place, re] of bad) { const m = await rejected(o.w.post({ address: ADDR, card: card('x', { place }), confirm: confirmOf(o) })); ok('refused before the question: ' + what, !!m && re.test(m), m); }
    const rm = await rejected(o.w.post({ address: ADDR, card: card('a reply', { replyTo: { id: out.id }, place: '849VQH00+' }), confirm: confirmOf(o) }));
    ok('a reply that names a place is refused in words before the question', /reply does not carry a location/.test(rm || ''), rm);
    ok('none of those asked anything or sent anything', o.asked.length === asked0 && o.sent.length === sent0, [o.asked.length - asked0, o.sent.length - sent0]);

    // a "no" sends nothing; the key copies are overwritten
    o.answer = false; o.gotBytes.length = 0;
    const declined = await rejected(o.w.post({ address: ADDR, card: card('Not this', { place: '849VQH00+' }), confirm: confirmOf(o) }));
    o.answer = true;
    ok('a "no" to a card with a place sends nothing', /not confirmed/.test(declined || '') && o.sent.length === sent0 && o.gotBytes.every((b) => b.every((x) => x === 0)), declined);

    // a constellation that is not private takes cards in the clear, so it takes no place
    const plain = world('meadow'), po = plain.actor(O);
    await po.w.create({ name: 'meadow', host: HOST, join: 'open' });
    const PADDR = HOST + '/c/meadow', ps0 = po.sent.length, pa0 = po.asked.length;
    const pm = await rejected(po.w.post({ address: PADDR, card: card('In the open', { place: '849VQH00+' }), confirm: confirmOf(po) }));
    ok('in a constellation that is not private a card with a place is refused in words, before the question, with nothing sent', /only be put on a card in a private constellation/.test(pm || '') && po.sent.length === ps0 && po.asked.length === pa0, pm);
    await po.w.post({ address: PADDR, card: card('In the open, no place'), confirm: confirmOf(po) });
    ok('the same card without a place still goes, in the clear, and the question is not told of a place', po.sent.length === ps0 + 1 && po.asked.length === pa0 + 1 && !('place' in po.asked[pa0]) && po.asked[pa0].public === true, po.asked[pa0]);
  });

  await section('signal: the sealed announcement that a call began or ended (no question, no bridge op)', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const ADDR = HOST + '/c/hum';
    const w = world('hum'), o = w.actor(O);
    await o.w.create({ name: 'hum', host: HOST, join: 'open', sealed: true });
    const k1 = await o.store.get(w.H.cx, 1);
    const n0 = o.sent.length, listed0 = o.listed.length, changed0 = o.changed, put0 = o.putBytes.length;
    o.gotBytes.length = 0;
    const out = await o.w.signal({ address: ADDR, what: 'started' });
    const ev = w.H.entries[w.H.entries.length - 1];
    ok('one post event is sent, a sealed body and nothing else, for this constellation', eq(kinds(o).slice(n0), ['post']) && Object.keys(o.sent[n0].body).sort().join() === 'kind,sealed' && o.sent[n0].cx === w.H.cx && eq(ev.msg.hello.body, o.sent[n0].body));
    ok('the answer is the address, the id and the number and nothing else', eq(Object.keys(out).sort(), ['address', 'id', 'seq']) && out.address === ADDR && out.seq === w.H.entries.length);
    ok('it opens, with the key this device kept and the person as author, to a call announcement and not to a card', eq(await PX.openAny(ev.msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 }).catch((e) => 'threw: ' + e.message), { signal: 'started' }));
    ok('no question was asked (there is no way to ask one) and the key copy read was overwritten', o.asked.length === 0 && o.gotBytes.length === 1 && o.gotBytes.every(zero), [o.asked.length, o.gotBytes.length]);
    ok('nothing was kept: no key written, nothing listed, the screen not told', o.putBytes.length === put0 && o.listed.length === listed0 && o.changed === changed0, [o.putBytes.length, put0]);
    await o.w.signal({ address: HOST.toUpperCase() + '/c/Hum', what: 'ended' });
    ok('"ended" is sealed the same way, the address typed another way is the same constellation', eq(await PX.openAny(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 }), { signal: 'ended' }));
    const r = await w.read();
    ok('the real reader applies both, disputes nothing, and the constellation can still be posted to', r.info().disputed.length === 0 && r.canPost() === true);
    const before = o.sent.length;
    for (const [what, args, re] of [['a word that is not started or ended', { address: ADDR, what: 'begun' }, /not a call announcement/], ['no word', { address: ADDR }, /not a call announcement/], ['an address that is not one', { address: 'nonsense', what: 'started' }, /./], ['a constellation the host does not hold', { address: HOST + '/c/nothere', what: 'started' }, /has no constellation named nothere/]]) {
      const m = await rejected(o.w.signal(args));
      ok('refused in words, with nothing sent: ' + what, !!m && re.test(m) && o.sent.length === before, m);
    }
    const x = w.actor(X), mx = await rejected(x.w.signal({ address: ADDR, what: 'started' }));
    ok('somebody who is not in the constellation is refused, with nothing sent', /Only a member/.test(mx) && x.sent.length === 0, mx);
    // a constellation that is not private announces nothing
    const pw = world('open'), po = pw.actor(O);
    await po.w.create({ name: 'open', host: HOST, join: 'open' });
    const m1 = await rejected(po.w.signal({ address: HOST + '/c/open', what: 'started' }));
    ok('a constellation that is not private is refused in words and nothing is sent', /Only a private constellation announces/.test(m1) && !kinds(po).includes('post'), m1);
    // a key change is due: somebody joined
    const a = w.actor(A);
    await a.w.join({ address: ADDR });
    const m2 = await rejected(o.w.signal({ address: ADDR, what: 'started' }));
    ok('with a key change due the announcement is refused in words and nothing is sent (the call itself is refused before that)', /nothing can be announced until it is renewed/.test(m2) && o.sent.length === before, m2);
    await o.w.keychange({ address: ADDR });
    const fresh = w.actor(O), mf = await rejected(fresh.w.signal({ address: ADDR, what: 'started' }));
    ok('a device that does not hold the current key is refused in words, with nothing sent', /does not hold the group's current key/.test(mf) && fresh.sent.length === 0, mf);
    // a refusal by the host is said in its words, and the same announcement can then go through
    o.failOn = 'post';
    const mh = await rejected(o.w.signal({ address: ADDR, what: 'started' }));
    ok('the host\'s refusal is said in its words', /test refusal/.test(mh), mh);
    o.failOn = null;
    const again = await o.w.signal({ address: ADDR, what: 'started' });
    ok('the same act then goes through as the next number, under the new key (epoch 2)', again.seq === w.H.entries.length && w.H.entries[w.H.entries.length - 1].msg.hello.body.sealed.epoch === 2 && (await w.read()).info().disputed.length === 0);
    { const n = o.sent.length; await o.w.signal({ address: ADDR, what: 'started', via: 'inception' }); await o.w.signal({ address: ADDR, what: 'ended' });
      ok('a certificate kind given by code in this page reaches the send, and none is added when none is given', o.sent[n].via === 'inception' && o.sent[n + 1].via === undefined, [o.sent[n].via, o.sent[n + 1].via]); }
  });

  await section('react: a star or a goose on a post, or taking it back (the sealed reaction; the question is the caller\'s)', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const ADDR = HOST + '/c/reef';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const card = (text) => ({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });
    const w = world('reef'), o = w.actor(O);
    await o.w.create({ name: 'reef', host: HOST, join: 'open', sealed: true });
    const target = await o.w.post({ address: ADDR, card: card('react to me'), confirm: confirmOf(o) });
    const k1 = await o.store.get(w.H.cx, 1);
    o.asked.length = 0;
    const n0 = o.sent.length, listed0 = o.listed.length, changed0 = o.changed, put0 = o.putBytes.length;
    o.gotBytes.length = 0;
    const out = await o.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(o) });
    const ev = w.H.entries[w.H.entries.length - 1];
    ok('one post event is sent, a sealed body and nothing else, for this constellation', eq(kinds(o).slice(n0), ['post']) && Object.keys(o.sent[n0].body).sort().join() === 'kind,sealed' && o.sent[n0].cx === w.H.cx && eq(ev.msg.hello.body, o.sent[n0].body));
    ok('the answer is the address, the id, the number and what was done, and nothing else', eq(Object.keys(out).sort(), ['address', 'id', 'on', 'seq', 'what']) && out.address === ADDR && out.seq === w.H.entries.length && out.what === 'star' && out.on === true);
    ok('it opens, with the key this device kept and the person as author, to that reaction and not to a card', JSON.stringify(await PX.openAny(ev.msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 }).catch((e) => 'threw: ' + e.message)) === JSON.stringify({ reaction: { post: target.id, what: 'star', on: true } }));
    ok('the question was asked once, after the checks, with the address as parsed, the host, the name, what and whether it is put on', o.asked.length === 1 && eq(o.asked[0], { address: ADDR, host: HOST, name: 'reef', what: 'star', on: true }), o.asked);
    ok('the key copy read was overwritten (once for the check, once for the sealing) and nothing was kept: no key written, nothing listed, the screen not refreshed by this call', o.gotBytes.length === 2 && o.gotBytes.every(zero) && o.putBytes.length === put0 && o.listed.length === listed0 && o.changed === changed0, [o.gotBytes.length]);
    await o.w.react({ address: HOST.toUpperCase() + '/c/Reef/', post: target.id, what: 'goose', on: false, confirm: confirmOf(o) });
    ok('a goose taken back is sealed the same way, the address typed another way is the same constellation', JSON.stringify(await PX.openAny(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 })) === JSON.stringify({ reaction: { post: target.id, what: 'goose', on: false } }));
    const r = await w.read();
    ok('the real reader applies them, disputes nothing and the constellation can still be posted to', r.info().disputed.length === 0 && r.canPost() === true);
    ok('the real reader holds the reaction among the posts it keeps, with the person as author', r.posts().length === 3 && r.posts()[1].author === O.did);

    const before = o.sent.length, asked = o.asked.length;
    const bad = [['a kind that is not star or goose', { post: target.id, what: 'heart', on: true }, /not a reaction/], ['no kind', { post: target.id, on: true }, /not a reaction/], ['`on` that is not true or false', { post: target.id, what: 'star', on: 'yes' }, /put on or taken back/],
      ['no `on`', { post: target.id, what: 'star' }, /put on or taken back/], ['an id that is not a post id', { post: 'x', what: 'star', on: true }, /not the id of a post/], ['no id', { what: 'star', on: true }, /not the id of a post/],
      ['an id that no post of this constellation has', { post: 'e'.repeat(43), what: 'star', on: true }, /not in .*reef/], ['an address that is not one', { address: 'nonsense', post: target.id, what: 'star', on: true }, /./],
      ['a constellation the host does not hold', { address: HOST + '/c/nothere', post: target.id, what: 'star', on: true }, /has no constellation named nothere/]];
    for (const [what, args, re] of bad) {
      const m = await rejected(o.w.react(Object.assign({ address: ADDR, confirm: confirmOf(o) }, args)));
      ok('refused in words, with nothing sent and no question: ' + what, !!m && re.test(m) && o.sent.length === before && o.asked.length === asked, m);
    }
    ok('no question function is refused, not skipped: a reaction is never sent without the caller asking', /without asking the person first/.test(await rejected(o.w.react({ address: ADDR, post: target.id, what: 'star', on: true }))) && o.sent.length === before);
    const x = w.actor(X), mx = await rejected(x.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(x) }));
    ok('somebody who is not in the constellation is refused, with nothing sent and no question', /Only a member/.test(mx) && x.sent.length === 0 && x.asked.length === 0, mx);
    // a "no" sends nothing and keeps nothing
    o.answer = false;
    const mno = await rejected(o.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(o) }));
    ok('a "no" is said in words, sends nothing and the key copy read is overwritten', /not confirmed/.test(mno) && o.sent.length === before && o.gotBytes.slice(-1).every(zero), mno);
    o.answer = true;
    // a constellation that is not private keeps no reactions
    const pw = world('open'), po = pw.actor(O);
    await po.w.create({ name: 'open', host: HOST, join: 'open' });
    const pt = await po.w.post({ address: HOST + '/c/open', card: card('in the clear'), confirm: confirmOf(po) });
    po.asked.length = 0;
    const m1 = await rejected(po.w.react({ address: HOST + '/c/open', post: pt.id, what: 'star', on: true, confirm: confirmOf(po) }));
    ok('a constellation that is not private is refused in words, with no question and nothing sent', /only kept in a private constellation/.test(m1) && po.asked.length === 0 && po.sent.length === 2, m1);
    // a key change is due: somebody joined
    const a = w.actor(A);
    await a.w.join({ address: ADDR });
    const m2 = await rejected(o.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(o) }));
    ok('with a key change due the reaction is refused in words and nothing is sent', /must be renewed before anybody can react/.test(m2) && o.sent.length === before, m2);
    await o.w.keychange({ address: ADDR });
    const fresh = w.actor(O), mf = await rejected(fresh.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(fresh) }));
    ok('a device that does not hold the current key is refused in words, with nothing sent and no question', /does not hold the group's current key/.test(mf) && fresh.sent.length === 0 && fresh.asked.length === 0, mf);
    // a refusal by the host is said in its words, and the same reaction can then go through, under the new key
    o.failOn = 'post';
    const mh = await rejected(o.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(o) }));
    ok('the host\'s refusal is said in its words', /test refusal/.test(mh), mh);
    o.failOn = null;
    const again = await o.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(o) });
    ok('the same act then goes through as the next number, under the new key (epoch 2), and the reader disputes nothing', again.seq === w.H.entries.length && w.H.entries[w.H.entries.length - 1].msg.hello.body.sealed.epoch === 2 && (await w.read()).info().disputed.length === 0);
    { const n = o.sent.length; await o.w.react({ address: ADDR, post: target.id, what: 'star', on: true, confirm: confirmOf(o), via: 'inception' }); await o.w.react({ address: ADDR, post: target.id, what: 'star', on: false, confirm: confirmOf(o) });
      ok('a certificate kind given by code in this page reaches the send, and none is added when none is given', o.sent[n].via === 'inception' && o.sent[n + 1].via === undefined, [o.sent[n].via, o.sent[n + 1].via]); }
  });

  await section('react: how fast one person may react (12 in a minute, 300 in a day, per person and constellation)', async () => {
    const ADDR = HOST + '/c/pace', ADDR2 = HOST + '/c/pace2';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const card = (text) => ({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });
    // two constellations: pace has O and A (both hold the key of epoch 2), pace2 has O alone (epoch 1)
    const w = world('pace'), o = w.actor(O);
    await o.w.create({ name: 'pace', host: HOST, join: 'open', sealed: true });
    const target = await o.w.post({ address: ADDR, card: card('go fast'), confirm: confirmOf(o) });
    await w.actor(A).w.join({ address: ADDR });
    await o.w.keychange({ address: ADDR });
    const k2 = await o.store.get(w.H.cx, 2);
    const w2 = world('pace2'), o2 = w2.actor(O);
    await o2.w.create({ name: 'pace2', host: HOST, join: 'open', sealed: true });
    const target2 = await o2.w.post({ address: ADDR2, card: card('go fast too'), confirm: confirmOf(o2) });
    const k1b = await o2.store.get(w2.H.cx, 1);
    const readers = { pace: await w.read(), pace2: await w2.read() };
    // a fast actor reads readers built once and sends to no host; each has its own memory of how fast it has gone, as the page's one writer has
    const fast = async (P) => { const f = w.actor(P, { readers }); await f.store.put(w.H.cx, 2, new Uint8Array(k2)); await f.store.put(w2.H.cx, 1, new Uint8Array(k1b)); return f; };
    ok('the setup: both people are members of pace, nothing is due, and a key change was made', readers.pace.canPost() === true && readers.pace2.canPost() === true && readers.pace.info().members[A.did].role === 'member');
    const T0 = 1750000000000, SEC = 1000, MIN = 60 * SEC, HR = 60 * MIN, DAY = 24 * HR;
    const go = (a, i, addr, tg) => a.w.react({ address: addr || ADDR, post: (tg || target).id, what: 'star', on: i % 2 === 0, confirm: confirmOf(a) });
    const slow = async (p) => { try { await p; return null; } catch (e) { return { message: e && e.message, code: e && e.code, retry: e && e.retryAfterMs }; } };
    // n reactions one after another at the clock times given (or the actor's present clock); how many of them were refused
    const burst = async (a, n, addr, tg, at) => { let refused = 0; for (let i = 0; i < n; i++) { if (at) a.clock = at(i); if (await slow(go(a, i, addr, tg))) refused++; } return refused; };

    const fo = await fast(O);
    fo.clock = T0;
    ok('twelve reactions in one instant are all sent, each asked about (taking one back counts like putting one on)', (await burst(fo, 12)) === 0 && fo.sent.length === 12 && fo.asked.length === 12, [fo.sent.length, fo.asked.length]);
    const asks0 = fo.keyAsks, sent0 = fo.sent.length, q0 = fo.asked.length;
    const t13 = await slow(go(fo, 12));
    ok('the thirteenth is refused in words that say how long to wait, with a code and the wait in milliseconds', !!t13 && /reacting faster than this device sends\. Wait about 60 seconds/.test(t13.message) && t13.code === 'slow-down' && t13.retry === 60000, t13);
    ok('the refusal comes before the question and before any key is read: nothing sent, nothing asked, no key copy read', fo.sent.length === sent0 && fo.asked.length === q0 && fo.keyAsks === asks0, [fo.sent.length, fo.asked.length, fo.keyAsks, asks0]);
    fo.clock = T0 + 59999;
    const t14 = await slow(go(fo, 12));
    ok('one millisecond before the minute is up it is still refused, and says one second', !!t14 && /Wait about 1 second and/.test(t14.message) && t14.retry === 1, t14);
    fo.clock = T0 + 60000;
    ok('at exactly a minute the first twelve have run out and the next one is sent', (await burst(fo, 1)) === 0 && fo.sent.length === sent0 + 1);

    // somebody else, and the same person elsewhere, have counts of their own
    const fa = await fast(A);
    fa.clock = T0;
    ok('another person in the same constellation is not held back by the first one\'s count', (await burst(fa, 12)) === 0 && fa.sent.length === 12);
    const a13 = await slow(go(fa, 12));
    ok('and has the same limit of their own', !!a13 && a13.code === 'slow-down', a13);
    fo.clock = T0 + 30 * SEC;
    fo.as = A;
    const asA = await burst(fo, 12);
    const asA13 = await slow(go(fo, 12));
    fo.as = null;
    ok('in one page, when the person at the screen changes, the new person has a count of their own (12 pass, the 13th is refused)', asA === 0 && !!asA13 && asA13.code === 'slow-down', [asA, asA13]);
    const asO13 = await slow(go(fo, 12));
    ok('and the first person is still held by theirs when they come back', !!asO13 && asO13.code === 'slow-down', asO13);
    fo.clock = T0;
    const before2 = fo.sent.length;
    const r2 = await burst(fo, 12, ADDR2, target2);
    const p13 = await slow(go(fo, 12, ADDR2, target2));
    ok('the same person in another constellation is not held back by pace, and gets the same limit there', r2 === 0 && fo.sent.length === before2 + 12 && !!p13 && p13.code === 'slow-down', [r2, fo.sent.length - before2, p13]);

    // a wait is counted from the oldest of the last twelve, not from the newest
    const fs1 = await fast(O);
    ok('twelve spread over eleven seconds are all sent', (await burst(fs1, 12, null, null, (i) => T0 + 4 * HR + i * SEC)) === 0);
    fs1.clock = T0 + 4 * HR + 12 * SEC + 500;
    const sp = await slow(go(fs1, 12));
    ok('the thirteenth waits until the OLDEST of them is a minute old, the seconds rounded up (47.5 s: about 48)', !!sp && sp.retry === 47500 && /Wait about 48 seconds/.test(sp.message), sp);

    // what is not sent is not counted
    const fn = await fast(O);
    fn.clock = T0 + 10 * MIN;
    fn.answer = false;
    const declined = await burst(fn, 14);
    fn.answer = true;
    fn.failOn = 'post';
    const failed14 = await burst(fn, 14);
    fn.failOn = null;
    ok('fourteen "no" answers and fourteen refusals by the host all failed for their own reasons, none for speed', declined === 14 && failed14 === 14 && fn.sent.length === 14 && !fn.sent.some((x) => x.type !== 'post'));
    ok('and used none of the places: twelve are then sent', (await burst(fn, 12)) === 0 && fn.sent.length === 14 + 12);
    ok('and then the thirteenth is refused for speed', ((await slow(go(fn, 12))) || {}).code === 'slow-down');

    // two presses at the same moment cannot both take the last place
    const fp = await fast(O);
    fp.clock = T0 + 30 * MIN;
    const both = await Promise.all(Array.from({ length: 13 }, (_, i) => slow(go(fp, i))));
    ok('thirteen presses started together send twelve and refuse one for speed', fp.sent.length === 12 && both.filter((x) => x && x.code === 'slow-down').length === 1, [fp.sent.length, both.filter(Boolean).length]);

    // the day: 300 in twenty-five minutes, then no more until the first of them is a day old
    const f = await fast(O);
    const START2 = T0 + 3 * DAY;
    const r300 = await burst(f, 300, null, null, (i) => START2 + Math.floor(i / 12) * 61 * SEC + (i % 12) * SEC);
    ok('twelve a minute for 25 minutes, 300 in all, goes through', r300 === 0 && f.sent.length === 300, [r300, f.sent.length]);
    f.clock = START2 + 25 * 61 * SEC;
    const d1 = await slow(go(f, 0));
    ok('the next one is refused for the day, in words that say it is 300 and when it can go (about 24 hours), and the wait is counted from the OLDEST of the 300', !!d1 && /300 reactions in .*pace in the last day/.test(d1.message) && /about 24 hours/.test(d1.message) && d1.code === 'slow-down' && d1.retry === START2 + DAY - f.clock, d1);
    f.clock = START2 + DAY - 10 * MIN - 30 * SEC;
    const dm = await slow(go(f, 0));
    ok('ten and a half minutes before that it says about 11 minutes (rounded up), not seconds and not hours', !!dm && dm.retry === 630000 && /The next one can go in about 11 minutes\./.test(dm.message), dm);
    f.clock = START2 + DAY - 1;
    const d2 = await slow(go(f, 0));
    ok('a millisecond before the first one is a day old it is still refused', !!d2 && d2.retry === 1, d2);
    f.clock = START2 + DAY;
    const sentD = f.sent.length;
    ok('when the first one is a day old its place comes back: one is sent', (await burst(f, 1)) === 0 && f.sent.length === sentD + 1);
    ok('and the next is refused again', ((await slow(go(f, 1))) || {}).code === 'slow-down');

    // a clock put far back must not shut a person out for as long
    const g = await fast(O);
    g.clock = T0 + 10 * DAY;
    await burst(g, 12);
    g.clock = T0;
    const back = await slow(go(g, 12));
    ok('a clock turned back a long way does not hold the person for that long: the wait is at most a minute', !!back && back.code === 'slow-down' && back.retry <= 60000, back);
    const x = w.actor(X, { readers: { pace: readers.pace } });
    ok('a person who is not a member is refused as before, not as too fast', /Only a member/.test(await rejected(go(x, 0))));
  });

  await section('speak: a line of chat, sealed by the shell from words and never a card (the question is the caller\'s)', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const ADDR = HOST + '/c/chat';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const w = world('chat'), o = w.actor(O), a = w.actor(A);
    await o.w.create({ name: 'chat', host: HOST, join: 'open', sealed: true });
    const k1 = await o.store.get(w.H.cx, 1);
    const n0 = o.sent.length;
    o.gotBytes.length = 0;
    const out = await o.w.speak({ address: ADDR, text: '  Hello,\r\n\r\nroom  ', confirm: confirmOf(o) });
    const ev = w.H.entries[w.H.entries.length - 1];
    ok('one post event is sent, a sealed body and nothing else, for this constellation', eq(kinds(o).slice(n0), ['post']) && Object.keys(o.sent[n0].body).sort().join() === 'kind,sealed' && o.sent[n0].cx === w.H.cx && eq(ev.msg.hello.body, o.sent[n0].body));
    ok('the answer is the address, the id and the number, and nothing else', eq(Object.keys(out).sort(), ['address', 'id', 'seq']) && out.address === ADDR && out.seq === w.H.entries.length && /^[A-Za-z0-9_-]{43}$/.test(out.id), out);
    const opened = await PX.openAny(ev.msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 });
    ok('it opens, as the author, to a LINE OF CHAT and not a card: the words with the line breaks kept and the ends trimmed, and no other member',
      eq(opened, { chat: { text: 'Hello,\n\nroom' } }) && opened.card === undefined, opened);
    ok('...which is not a card at all: openPost, which gives cards only, refuses it', /line of chat/.test(await rejected(PX.openPost(ev.msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 }))));
    ok('the question was asked once, after the checks, with the first words and no reply (and no word about the post being public: there is no such line)', o.asked.length === 1 && eq(o.asked[0], { address: ADDR, host: HOST, name: 'chat', excerpt: 'Hello, room', reply: false }), o.asked);
    ok('the key copy read was overwritten and nothing was kept', o.gotBytes.length === 2 && o.gotBytes.every(zero) && o.putBytes.length === 1, [o.gotBytes.length, o.putBytes.length]);
    const rep = await o.w.speak({ address: ADDR, text: 'an answer', replyTo: out.id, confirm: confirmOf(o) });
    const op2 = (await PX.openAny(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 })).chat;
    ok('an answer names the post it answers by its id, and the question says it answers one', eq(op2.replyTo, { id: out.id }) && rep.seq === out.seq + 1 && o.asked[o.asked.length - 1].reply === true, [op2.replyTo, o.asked[o.asked.length - 1]]);
    const r = await w.read();
    ok('the real reader applies both, disputes nothing and the room can still be posted to', r.info().disputed.length === 0 && r.canPost() === true && r.posts().length === 2);

    const sent0 = o.sent.length, asked0 = o.asked.length;
    const bad = [
      ['no words', { text: '' }, /Write something/], ['only spaces and line breaks', { text: ' \n\r\n \t ' }, /Write something/], ['words that are not text', { text: 12 }, /Write something/], ['no words given', {}, /Write something/],
      ['2,001 characters', { text: 'x'.repeat(2001) }, /at most 2000 characters, and this one has 2001/], ['41 lines', { text: Array.from({ length: 41 }, (_, i) => 'l' + i).join('\n') }, /at most 40 lines, and this one has 41/],
      ['an answer that is not the id of a message', { text: 'hi', replyTo: 'abc' }, /not the id of a message/], ['an answer given as a number', { text: 'hi', replyTo: 5 }, /not the id of a message/],
      ['a control character in the words', { text: 'a\u0000b' }, /^Those words cannot be sent as a message\.$/], ['an address that is not one', { address: 'nowhere', text: 'hi' }, /./]
    ];
    for (const [what, args, re] of bad) { const m = await rejected(o.w.speak(Object.assign({ address: ADDR, confirm: confirmOf(o) }, args))); ok('refused in words before the question: ' + what, !!m && re.test(m), m); }
    ok('2,000 characters and 40 lines are taken (the edge is in)', await (async () => { await o.w.speak({ address: ADDR, text: 'y'.repeat(2000), confirm: confirmOf(o) }); await o.w.speak({ address: ADDR, text: Array.from({ length: 40 }, () => 'z').join('\n'), confirm: confirmOf(o) }); return true; })());
    ok('nothing was sent and nothing asked for any refused one', o.sent.length === sent0 + 2 && o.asked.length === asked0 + 2, [o.sent.length - sent0, o.asked.length - asked0]);
    ok('no question function is a refusal, nothing sent', await (async () => { const n = o.sent.length; const m = await rejected(o.w.speak({ address: ADDR, text: 'hi' })); return /^A message is not sent without asking the person first\.$/.test(m) && o.sent.length === n; })());
    o.answer = false;
    const n1 = o.sent.length;
    ok('a "no" sends nothing and says it was not confirmed', /Not posted: it was not confirmed/.test(await rejected(o.w.speak({ address: ADDR, text: 'no', confirm: confirmOf(o) }))) && o.sent.length === n1);
    o.answer = true;
    const x = w.actor(X), mx = await rejected(x.w.speak({ address: ADDR, text: 'hi', confirm: confirmOf(x) }));
    ok('somebody who is not in the room is refused in post\'s words, nothing asked and nothing sent', /Only a member of/.test(mx) && x.asked.length === 0 && x.sent.length === 0, mx);
    await a.w.join({ address: ADDR });
    const ma = await rejected(a.w.speak({ address: ADDR, text: 'hi', confirm: confirmOf(a) }));
    ok('a new member before the key is renewed is refused in post\'s words about people having come or left', /come or left|key/i.test(ma) && a.asked.length === 0, ma);
    // A CONSTELLATION THAT IS NOT PRIVATE HAS NO CHAT: its log is readable by anybody who can reach the host, so a line put there would be public however the cluster is described.
    // This is the fault that was found on a real host: lines sent in "a cluster by invitation" were readable by anyone, and drawn as postcards.
    for (const [what, join] of [['open', 'open'], ['by invitation', 'invite']]) {
      const pw = world('pub' + join), po = pw.actor(O);
      await po.w.create({ name: 'pub' + join, host: HOST, join });
      const n0 = pw.H.entries.length, s0 = po.sent.length, g0 = po.keyAsks || 0;
      const m = await rejected(po.w.speak({ address: HOST + '/c/pub' + join, text: 'in the clear', confirm: confirmOf(po) }));
      ok('a constellation that is ' + what + ' but not private refuses a line in words that say why and what to do', /^Messages are only kept in a private cluster\. pub\w+ is not private, so a message sent in it could be read by anybody who can reach tinylil\.world, whoever the cluster is for\. Make a private cluster to talk with its members\.$/.test(m), m);
      ok('...with no question, nothing sent, nothing added to the host\'s log and no key asked of the store', po.asked.length === 0 && po.sent.length === s0 && pw.H.entries.length === n0 && (po.keyAsks || 0) === g0, [po.asked.length, po.sent.length - s0, pw.H.entries.length - n0]);
      // and the place is given back: thirty refusals do not use up the thirty lines a minute this person may send
      for (let i = 0; i < 31; i++) await rejected(po.w.speak({ address: HOST + '/c/pub' + join, text: 'again ' + i, confirm: confirmOf(po) }));
      ok('...and a refused line is not counted: after thirty-one of them the answer is still the same sentence, not "faster than this device sends"', /^Messages are only kept in a private cluster\./.test(await rejected(po.w.speak({ address: HOST + '/c/pub' + join, text: 'once more', confirm: confirmOf(po) }))));
    }
    // a member is told that first, before the cluster's own kind: somebody who is not in it is refused as a non-member
    const gw = world('gate'), go_ = gw.actor(O), gx = gw.actor(X);
    await go_.w.create({ name: 'gate', host: HOST, join: 'invite' });
    ok('somebody who is not in a cluster that is not private is told that they are not a member, as before', /Only a member of/.test(await rejected(gx.w.speak({ address: HOST + '/c/gate', text: 'hi', confirm: confirmOf(gx) }))));
  });

  await section('aboutSet: what a private constellation says about itself, sealed by the shell and kept only for an owner or an admin to write (the question is the caller\'s)', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const ADDR = HOST + '/c/inner';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const w = world('inner'), o = w.actor(O), a = w.actor(A), c = w.actor(C);
    await o.w.create({ name: 'inner', host: HOST, join: 'open', sealed: true });
    const k1 = await o.store.get(w.H.cx, 1);
    const n0 = o.sent.length;
    o.gotBytes.length = 0;
    const out = await o.w.aboutSet({ address: ADDR, text: '  Plant swaps\r\nand rotas  ', confirm: confirmOf(o) });
    const ev = w.H.entries[w.H.entries.length - 1];
    ok('one post event is sent, a sealed body and nothing else, for this constellation', eq(kinds(o).slice(n0), ['post']) && Object.keys(o.sent[n0].body).sort().join() === 'kind,sealed' && o.sent[n0].cx === w.H.cx && eq(ev.msg.hello.body, o.sent[n0].body));
    ok('the answer is the address, the id and the number, and nothing else', eq(Object.keys(out).sort(), ['address', 'id', 'seq']) && out.address === ADDR && out.seq === w.H.entries.length && /^[A-Za-z0-9_-]{43}$/.test(out.id), out);
    const opened = await PX.openAny(ev.msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 });
    ok('it opens, as the author, to a DESCRIPTION and not a card or a line of chat: the words with the line break kept and the ends trimmed', eq(opened, { about: { text: 'Plant swaps\nand rotas' } }) && opened.card === undefined && opened.chat === undefined, opened);
    ok('...which is not a card: openPost, which gives cards only, refuses it', /description/.test(await rejected(PX.openPost(ev.msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 }))));
    ok('the question was asked once, after the checks, with the words as they will be kept and no word about taking them away', o.asked.length === 1 && eq(o.asked[0], { address: ADDR, host: HOST, name: 'inner', text: 'Plant swaps\nand rotas', clearing: false }), o.asked);
    ok('the key copy read was overwritten and nothing was kept', o.gotBytes.length === 2 && o.gotBytes.every(zero) && o.putBytes.length === 1, [o.gotBytes.length, o.putBytes.length]);
    let r = await w.read();
    ok('the real reader applies it, disputes nothing, and keeps the entry with the OWNER as the role its author had when the host took it', r.info().disputed.length === 0 && r.canPost() === true && r.posts().length === 1 && r.posts()[0].role === 'owner' && r.posts()[0].author === O.did, r.posts());
    const cleared = await o.w.aboutSet({ address: ADDR, text: ' \n ', confirm: confirmOf(o) });
    const opC = await PX.openAny(w.H.entries[w.H.entries.length - 1].msg.hello.body, k1, { space: w.H.cx, author: O.did, epoch: 1 });
    ok('no words at all take the description away: one more entry that says nothing, and the question says it is being taken away', cleared.seq === out.seq + 1 && eq(opC, { about: { text: '' } }) && o.asked[1].clearing === true && o.asked[1].text === '', [opC, o.asked[1]]);

    const sent0 = o.sent.length, asked0 = o.asked.length, keys0 = o.keyAsks || 0;
    const bad = [
      ['words that are not text', { text: 12 }, /Write what the constellation says about itself/], ['no words given', {}, /Write what the constellation says about itself/],
      ['301 characters', { text: 'x'.repeat(301) }, /at most 300 characters, and this has 301\./], ['seven lines', { text: Array.from({ length: 7 }, (_, i) => 'l' + i).join('\n') }, /at most 6 lines, and this has 7\./],
      ['a control character in the words', { text: 'a\u0000b' }, /^Those words cannot be kept as a description\.$/], ['an address that is not one', { address: 'nowhere', text: 'hi' }, /./]
    ];
    for (const [what, args, re] of bad) { const m = await rejected(o.w.aboutSet(Object.assign({ address: ADDR, confirm: confirmOf(o) }, args))); ok('refused in words before the question: ' + what, !!m && re.test(m), m); }
    ok('nothing was sent, nothing asked and no key read for any of those', o.sent.length === sent0 && o.asked.length === asked0 && (o.keyAsks || 0) === keys0, [o.sent.length - sent0, o.asked.length - asked0]);
    ok('300 characters and six lines are taken (the edge is in)', await (async () => { await o.w.aboutSet({ address: ADDR, text: 'y'.repeat(300), confirm: confirmOf(o) }); await o.w.aboutSet({ address: ADDR, text: Array.from({ length: 6 }, () => 'z').join('\n'), confirm: confirmOf(o) }); return true; })());
    ok('no question function is a refusal, nothing sent', await (async () => { const n = o.sent.length; const m = await rejected(o.w.aboutSet({ address: ADDR, text: 'hi' })); return /^A description is not changed without asking the person first\.$/.test(m) && o.sent.length === n; })());
    o.answer = false;
    const n1 = o.sent.length;
    ok('a "no" sends nothing and says it was not confirmed', /^Not changed: it was not confirmed\.$/.test(await rejected(o.w.aboutSet({ address: ADDR, text: 'no', confirm: confirmOf(o) }))) && o.sent.length === n1);
    o.answer = true;

    // who may write one: an owner or an admin, nobody else
    const x = w.actor(X), mx = await rejected(x.w.aboutSet({ address: ADDR, text: 'hi', confirm: confirmOf(x) }));
    ok('somebody who is not in the constellation is refused in words, nothing asked and nothing sent', /^Only a member of tinylil\.world\/c\/inner may change what it says about itself\.$/.test(mx) && x.asked.length === 0 && x.sent.length === 0, mx);
    await a.w.join({ address: ADDR });
    await o.w.keychange({ address: ADDR });
    const k2 = await o.store.get(w.H.cx, 2);
    const e2 = (await w.read()).epoch(2), dlA = await ep.copyFor(e2.body, w.H.epochs[2].copies, A.did);
    await a.store.put(w.H.cx, 2, (await ep.openEpoch(e2.body, A.ctx, { sealedTo: e2.sealedTo, download: dlA })).key);
    ok('(setup) the member holds the new key, so the only thing between them and a description is their role', !!k2 && same(await a.store.get(w.H.cx, 2), k2));
    const ma = await rejected(a.w.aboutSet({ address: ADDR, text: 'my words', confirm: confirmOf(a) }));
    ok('an ordinary member is refused in words that name the address, before the question, nothing sent', /^Only an owner or an admin of tinylil\.world\/c\/inner may change what it says about itself\.$/.test(ma) && a.asked.length === 0 && a.sent.length === 1, ma);
    // an admin: the owner makes the member one, gives the key again and the admin writes
    await w.H.take(O, certs[O.did], 'member-add', { did: C.did, role: 'admin' });
    await o.w.keychange({ address: ADDR });
    const k3 = await o.store.get(w.H.cx, 3), e3 = (await w.read()).epoch(3), dlC = await ep.copyFor(e3.body, w.H.epochs[3].copies, C.did);
    await c.store.put(w.H.cx, 3, (await ep.openEpoch(e3.body, C.ctx, { sealedTo: e3.sealedTo, download: dlC })).key);
    const before = c.sent.length;
    const outC = await c.w.aboutSet({ address: ADDR, text: 'An admin writes', confirm: confirmOf(c) });
    ok('an ADMIN may: one post event, sealed under the current key, that the owner\'s own device opens as the admin\'s', kinds(c).slice(before).join() === 'post' && !!outC.id && eq(await PX.openAny(w.H.entries[w.H.entries.length - 1].msg.hello.body, k3, { space: w.H.cx, author: C.did, epoch: 3 }), { about: { text: 'An admin writes' } }));
    r = await w.read();
    ok('the reader keeps the admin\'s entry with the role ADMIN, and the member\'s later (never sent here) would not count', r.info().disputed.length === 0 && r.posts().filter((p) => p.role === 'admin').length === 1, r.posts().map((p) => p.role));

    // a cluster, a constellation that is not private, a missing key
    const cw = world('sub'), co = cw.actor(O);
    await cw.H.take(O, certs[O.did], 'genesis', { name: 'sub', host: HOST, policy: { join: 'open', sealed: true }, parent: 'inner', room: { voice: true } });
    const mc = await rejected(co.w.aboutSet({ address: HOST + '/c/sub', text: 'hi', confirm: confirmOf(co) }));
    ok('a cluster is refused in words that point to its own settings, before the question, nothing sent', /^sub is a cluster\. A cluster says what it is in its own settings \(the gear on its card in the lounge\)\.$/.test(mc) && co.asked.length === 0 && co.sent.length === 0, mc);
    const pw = world('plain'), po = pw.actor(O);
    await po.w.create({ name: 'plain', host: HOST, join: 'open' });
    const pn = pw.H.entries.length, pk = po.keyAsks || 0;
    // a constellation that is NOT private keeps a description as a note in the clear: no key is read, the question says it is not sealed, the owner's device sends ONE post of { kind: 'note', note }
    const about0 = pw.H.entries.length;
    const mp = await po.w.aboutSet({ address: HOST + '/c/plain', text: '  in the clear ', confirm: confirmOf(po) });
    const pbody = pw.H.entries[pw.H.entries.length - 1].msg.hello.body;
    ok('a constellation that is not private: the answer is the address, the id and the number, one post event is sent, and it holds the words in the clear as a note (nothing sealed)', eq(Object.keys(mp).sort(), ['address', 'id', 'seq']) && pw.H.entries.length === about0 + 1 && eq(pbody, { kind: 'note', note: { v: 1, kind: 'about', text: 'in the clear' } }) && eq(kinds(po).slice(-1), ['post']), [mp, pbody]);
    ok('...the question was asked once, after the checks, and said the constellation is public; no key was asked of the store', po.asked.length === 1 && po.asked[0].public === true && po.asked[0].clearing === false && po.asked[0].text === 'in the clear' && po.asked[0].name === 'plain' && (po.keyAsks || 0) === pk, [po.asked, po.keyAsks]);
    const pr = await pw.read();
    ok('...the real reader applies it, disputes nothing, and keeps it as a note by an OWNER (and no sealed post)', pr.info().disputed.length === 0 && pr.notes().length === 1 && pr.notes()[0].role === 'owner' && pr.notes()[0].author === O.did && pr.posts().length === 0 && pr.notes()[0].note.text === 'in the clear', pr.notes());
    const pfeed = await FD.gather({ reader: pr, keys: {}, post: PX, viewer: O.did });
    ok('...and the feed says it: the space\'s description is the words', pfeed.space.about === 'in the clear', pfeed.space);
    po.asked.length = 0;
    await po.w.aboutSet({ address: HOST + '/c/plain', text: '', confirm: confirmOf(po) });
    ok('an empty description takes it away, and the question says so (clearing) and that it is public', po.asked.length === 1 && po.asked[0].clearing === true && po.asked[0].public === true && eq(pw.H.entries[pw.H.entries.length - 1].msg.hello.body, { kind: 'note', note: { v: 1, kind: 'about', text: '' } }));
    const qa = pw.actor(A); await qa.w.join({ address: HOST + '/c/plain' });
    const mq = await rejected(qa.w.aboutSet({ address: HOST + '/c/plain', text: 'a member writes', confirm: confirmOf(qa) }));
    ok('a member who is not an owner or an admin is refused in words, before the question, nothing sent but the join', /^Only an owner or an admin of tinylil\.world\/c\/plain may change what it says about itself\.$/.test(mq) && qa.asked.length === 0 && eq(kinds(qa), ['member-join']), [mq, kinds(qa)]);
    po.asked.length = 0; po.answer = false;
    const nn = pw.H.entries.length, mno = await rejected(po.w.aboutSet({ address: HOST + '/c/plain', text: 'never sent', confirm: confirmOf(po) }));
    po.answer = true;
    ok('a "no" sends nothing: in words, one question, nothing added to the host\'s log', /^Not changed: it was not confirmed\.$/.test(mno) && po.asked.length === 1 && pw.H.entries.length === nn, mno);
    po.failOn = 'post'; po.failMessage = 'That is not a post.';
    const mb = await rejected(po.w.aboutSet({ address: HOST + '/c/plain', text: 'to an old host', confirm: confirmOf(po) }));
    ok('a host that refuses it as "That is not a post." (made before notes) is named as behind, in words, and nothing was changed', /^This host does not keep a description, an event or answers to one yet \(it refused them as "That is not a post\."\)\. Whoever runs it has to update it first\. Nothing was changed\.$/.test(mb), mb);
    po.failMessage = 'The host answered 422: something else.';
    ok('any other refusal of the host is shown in its own words, as before', /^The host answered 422: something else\.$/.test(await rejected(po.w.aboutSet({ address: HOST + '/c/plain', text: 'again', confirm: confirmOf(po) }))));
    po.failOn = null; po.failMessage = undefined;
    // a cluster of a constellation that is not private keeps none either
    const sw = world('subpub'), so = sw.actor(O);
    await sw.H.take(O, certs[O.did], 'genesis', { name: 'subpub', host: HOST, policy: { join: 'open' }, parent: 'plain' });
    ok('a cluster that is not private is refused in words that point to its own settings, before the question', /^subpub is a cluster\./.test(await rejected(so.w.aboutSet({ address: HOST + '/c/subpub', text: 'hi', confirm: confirmOf(so) }))) && so.asked.length === 0 && so.sent.length === 0);
    const fresh = w.actor(O), mf = await rejected(fresh.w.aboutSet({ address: ADDR, text: 'hi', confirm: confirmOf(fresh) }));
    ok('an owner whose device does not hold the current key is told to open the waiting keys first, nothing asked, nothing sent', /does not hold the group's current key/.test(mf) && fresh.asked.length === 0 && fresh.sent.length === 0, mf);
    const dw = world('due'), dO = dw.actor(O), dA = dw.actor(A);
    await dO.w.create({ name: 'due', host: HOST, join: 'open', sealed: true });
    await dA.w.join({ address: HOST + '/c/due' });
    const md = await rejected(dO.w.aboutSet({ address: HOST + '/c/due', text: 'hi', confirm: confirmOf(dO) }));
    ok('with a key change due (somebody has just joined) nothing can be kept, and the words say the key must be renewed first', /must be renewed/.test(md) && /Give the key from the Constellations window/.test(md) && dO.asked.length === 0, md);
  });

  await section('speak: how fast one person may send lines of chat (30 in a minute, 1,000 in a day, per person and room)', async () => {
    const ADDR = HOST + '/c/talk', ADDR2 = HOST + '/c/talk2';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const w = world('talk'), o = w.actor(O);
    await o.w.create({ name: 'talk', host: HOST, join: 'open', sealed: true });
    await w.actor(A).w.join({ address: ADDR });
    await o.w.keychange({ address: ADDR });
    const w2 = world('talk2'), o2 = w2.actor(O);
    await o2.w.create({ name: 'talk2', host: HOST, join: 'open', sealed: true });
    const k2 = await o.store.get(w.H.cx, 2), k1b = await o2.store.get(w2.H.cx, 1);
    const readers = { talk: await w.read(), talk2: await w2.read() };
    const fast = async (P) => { const f = w.actor(P, { readers }); await f.store.put(w.H.cx, 2, new Uint8Array(k2)); await f.store.put(w2.H.cx, 1, new Uint8Array(k1b)); return f; };
    const T0 = 1750000000000, SEC = 1000, MIN = 60 * SEC, HR = 60 * MIN, DAY = 24 * HR;
    const go = (a, i, addr) => a.w.speak({ address: addr || ADDR, text: 'line ' + i, confirm: confirmOf(a) });
    const slow = async (p) => { try { await p; return null; } catch (e) { return { message: e && e.message, code: e && e.code, retry: e && e.retryAfterMs }; } };
    const burst = async (a, n, addr, at) => { let refused = 0; for (let i = 0; i < n; i++) { if (at) a.clock = at(i); if (await slow(go(a, i, addr))) refused++; } return refused; };

    const fo = await fast(O);
    fo.clock = T0;
    ok('thirty lines in one instant are all sent, each asked about', (await burst(fo, 30)) === 0 && fo.sent.length === 30 && fo.asked.length === 30, [fo.sent.length, fo.asked.length]);
    const asks0 = fo.keyAsks, sent0 = fo.sent.length, q0 = fo.asked.length;
    const t31 = await slow(go(fo, 30));
    ok('the 31st is refused in words that say how long to wait, with a code and the wait in milliseconds', !!t31 && /sending messages faster than this device sends\. Wait about 60 seconds and try again\./.test(t31.message) && t31.code === 'slow-down' && t31.retry === 60000, t31);
    ok('the refusal comes before the question and before any key is read', fo.sent.length === sent0 && fo.asked.length === q0 && fo.keyAsks === asks0, [fo.sent.length, fo.asked.length, fo.keyAsks, asks0]);
    fo.clock = T0 + 59999;
    const t32 = await slow(go(fo, 30));
    ok('one millisecond before the minute is up it is still refused and says one second', !!t32 && /Wait about 1 second and/.test(t32.message) && t32.retry === 1, t32);
    fo.clock = T0 + 60000;
    ok('at exactly a minute the first thirty have run out and the next one is sent', (await burst(fo, 1)) === 0 && fo.sent.length === sent0 + 1);

    const fa = await fast(A);
    fa.clock = T0;
    ok('another person in the same room has a count of their own', (await burst(fa, 30)) === 0 && ((await slow(go(fa, 30))) || {}).code === 'slow-down');
    fo.clock = T0;
    const before2 = fo.sent.length;
    ok('the same person in another room has a count of their own there', (await burst(fo, 30, ADDR2)) === 0 && fo.sent.length === before2 + 30 && ((await slow(go(fo, 30, ADDR2))) || {}).code === 'slow-down');

    const fs1 = await fast(O);
    ok('thirty spread over twenty-nine seconds are all sent', (await burst(fs1, 30, null, (i) => T0 + 4 * HR + i * SEC)) === 0);
    fs1.clock = T0 + 4 * HR + 30 * SEC + 500;
    const sp = await slow(go(fs1, 30));
    ok('the 31st waits until the OLDEST of the last thirty is a minute old, the seconds rounded up (29.5 s: about 30)', !!sp && sp.retry === 29500 && /Wait about 30 seconds/.test(sp.message), sp);

    // what is not sent is not counted
    const fn = await fast(O);
    fn.clock = T0 + 8 * HR;
    fn.answer = false;
    const refused = await burst(fn, 40);
    fn.answer = true;
    ok('forty lines that were each answered "no" are not counted: then thirty are still sent', refused === 40 && (await burst(fn, 30)) === 0 && fn.sent.length === 30 && ((await slow(go(fn, 30))) || {}).code === 'slow-down', [refused, fn.sent.length]);

    // the day: twenty-five lines a minute for forty minutes are 1,000 and never meet the minute's limit; the 1,001st meets the day's
    const f = await fast(O), START2 = T0 + 20 * DAY;
    let day = 0;
    for (let i = 0; i < 1000; i++) { f.clock = START2 + Math.floor(i / 25) * MIN; if (!(await slow(go(f, i)))) day++; }
    ok('a thousand lines in forty minutes (25 a minute) are all sent', day === 1000 && f.sent.length === 1000, [day, f.sent.length]);
    f.clock = START2 + 40 * MIN;
    const dm = await slow(go(f, 1000));
    ok('the 1,001st is refused with the words for a day, the wait counted from the first of the thousand (23 hours 20 minutes: about 24 hours)', !!dm && dm.code === 'slow-down' && /You have sent 1000 messages in .* in the last day/.test(dm.message) && /about 24 hours\./.test(dm.message) && dm.retry === DAY - 40 * MIN, dm);
    f.clock = START2 + DAY;
    ok('when the first minute\'s 25 lines are a day old their places come back together: 25 more are sent and the 26th is refused again with the words for a day', (await burst(f, 25)) === 0 && f.sent.length === 1025 && /last day/.test(((await slow(go(f, 1025))) || {}).message || ''), f.sent.length);

    // a clock put far back must not shut a person out for as long
    const g = await fast(O);
    g.clock = T0 + 40 * DAY;
    await burst(g, 30);
    g.clock = T0;
    const back = await slow(go(g, 30));
    ok('a clock turned back a long way does not hold the person for that long: the wait is at most a minute', !!back && back.code === 'slow-down' && back.retry <= 60000, back);
    const x = w.actor(X, { readers: { talk: readers.talk } });
    ok('a person who is not a member is refused as before, not as too fast', /Only a member/.test(await rejected(go(x, 0))));
  });

  await section('eventSet and rsvp: the next event of a private constellation (sealed by the shell, set only by an owner or an admin, answered by any member; the question is the caller\'s)', async () => {
    const zero = (b) => !!b && b.length > 0 && b.every((x) => x === 0);
    const ADDR = HOST + '/c/moot', FUT = '2099-06-01T18:00:00+00:00', FUT2 = '2099-07-02T09:30:00-07:00';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const w = world('moot'), o = w.actor(O), a = w.actor(A), c = w.actor(C);
    await o.w.create({ name: 'moot', host: HOST, join: 'open', sealed: true });
    await a.w.join({ address: ADDR });
    await o.w.keychange({ address: ADDR });
    await w.H.take(O, certs[O.did], 'member-add', { did: C.did, role: 'admin' });
    await o.w.keychange({ address: ADDR });
    await a.store.put(w.H.cx, 3, new Uint8Array(await o.store.get(w.H.cx, 3))); await c.store.put(w.H.cx, 3, new Uint8Array(await o.store.get(w.H.cx, 3)));     // the member steps forward from the key held; here the same bytes are simply put on both devices
    const k3 = await o.store.get(w.H.cx, 3);
    const lastBody = () => w.H.entries[w.H.entries.length - 1].msg.hello.body;
    const openLast = (P) => PX.openAny(lastBody(), k3, { space: w.H.cx, author: P.did, epoch: 3 });
    ok('(setup) three people hold the third key: an owner, a member and an admin', !!k3 && same(await a.store.get(w.H.cx, 3), k3) && same(await c.store.get(w.H.cx, 3), k3));
    const n0 = o.sent.length;
    o.gotBytes.length = 0;
    const out = await o.w.eventSet({ address: ADDR, title: '  Seed   swap ', start: FUT, where: ' Elm Street  hall ', confirm: confirmOf(o) });
    const ev = w.H.entries[w.H.entries.length - 1];
    ok('one post event is sent, a sealed body and nothing else, for this constellation', eq(kinds(o).slice(n0), ['post']) && Object.keys(o.sent[n0].body).sort().join() === 'kind,sealed' && o.sent[n0].cx === w.H.cx && eq(ev.msg.hello.body, o.sent[n0].body));
    ok('the answer is the address, the id and the number, and nothing else', eq(Object.keys(out).sort(), ['address', 'id', 'seq']) && out.address === ADDR && out.seq === w.H.entries.length && /^[A-Za-z0-9_-]{43}$/.test(out.id), out);
    const op1 = await openLast(O);
    ok('it opens, as the author, to an EVENT and not a card: the title and place with their white space tidied, the time as given, no edit named', eq(op1, { event: { title: 'Seed swap', start: FUT, where: 'Elm Street hall' } }) && op1.card === undefined, op1);
    ok('...which is not a card: openPost refuses it', /event/.test(await rejected(PX.openPost(lastBody(), k3, { space: w.H.cx, author: O.did, epoch: 3 }))));
    ok('the question was asked once, after the checks, with what will be kept and no answers to lose', o.asked.length === 1 && eq(o.asked[0], { address: ADDR, host: HOST, name: 'moot', remove: false, editing: false, title: 'Seed swap', start: FUT, where: 'Elm Street hall', answers: 0, public: false }), o.asked);
    ok('the key copy read was overwritten and nothing was kept', o.gotBytes.length === 2 && o.gotBytes.every(zero), [o.gotBytes.length]);
    let r = await w.read();
    ok('the real reader applies it, disputes nothing, and keeps the entry with the OWNER as the role its author had when the host took it', r.info().disputed.length === 0 && r.posts().length === 1 && r.posts()[0].role === 'owner' && r.posts()[0].author === O.did, r.posts());
    ok('a place is optional: no place is a body with no place at all', await (async () => { await o.w.eventSet({ address: ADDR, title: 'Seed swap', start: FUT, where: '   ', of: out.id, confirm: confirmOf(o) }); return eq(await openLast(O), { event: { title: 'Seed swap', start: FUT, of: out.id } }); })());
    // the member's answer, and then an edit that keeps it
    o.asked.length = 0; a.asked.length = 0; a.gotBytes.length = 0;
    const ans = await a.w.rsvp({ address: ADDR, event: out.id, what: 'going', confirm: confirmOf(a) });
    ok('an answer is one post event, sealed; it opens, as the member, to { rsvp: { event, what } } naming the entry that BEGAN the event', eq(Object.keys(ans).sort(), ['address', 'id', 'seq', 'what']) && ans.what === 'going' && eq(await openLast(A), { rsvp: { event: out.id, what: 'going' } }));
    ok('the question names the event as it is now (title, time, place) and the answer, once', a.asked.length === 1 && eq(a.asked[0], { address: ADDR, host: HOST, name: 'moot', what: 'going', title: 'Seed swap', start: FUT, where: '', public: false }), a.asked);
    ok('the key copy read for the answer was overwritten', a.gotBytes.length === 2 && a.gotBytes.every(zero), [a.gotBytes.length]);
    const edit = await o.w.eventSet({ address: ADDR, title: 'Seed swap (moved)', start: FUT2, where: 'Library', of: out.id, confirm: confirmOf(o) });
    ok('an edit names the entry that began the event and the question says it is an edit and how many answers stay with it', eq(await openLast(O), { event: { title: 'Seed swap (moved)', start: FUT2, where: 'Library', of: out.id } }) && o.asked[o.asked.length - 1].editing === true && o.asked[o.asked.length - 1].answers === 1, o.asked[o.asked.length - 1]);
    r = await w.read();
    const FDx = sh('keo-cxfeed.js');
    const gathered = await FDx.gather({ reader: r, keys: { get: async (s, e) => o.store.get(s, e) }, post: PX, viewer: O.did });
    ok('read back by the feed\'s reader: one event, the same root as the first entry, the new words, the member\'s answer kept', gathered.event.root === out.id && gathered.event.title === 'Seed swap (moved)' && gathered.event.answers.length === 1 && gathered.event.answers[0].what === 'going', gathered.event);

    // every refusal before the question, in words
    const sent0 = o.sent.length, asked0 = o.asked.length, keys0 = o.keyAsks || 0;
    const bad = [
      ['no title', { start: FUT }, /^Give a title\.$/], ['a title that is not text', { title: 5, start: FUT }, /^Give a title as text\.$/], ['a title of only spaces', { title: '   ', start: FUT }, /^Give a title\.$/],
      ['81 characters of title', { title: 'x'.repeat(81), start: FUT }, /^A title is at most 80 characters, and this has 81\.$/], ['121 characters of place', { title: 'x', start: FUT, where: 'y'.repeat(121) }, /^A place is at most 120 characters, and this has 121\.$/],
      ['a control character in the title', { title: 'a\u0000b', start: FUT }, /^That cannot be kept as a title\.$/], ['a place that is not text', { title: 'x', start: FUT, where: 7 }, /^Give a place as text\.$/],
      ['no time', { title: 'x' }, /^Give the date and time of the event\.$/], ['a time that is not a time', { title: 'x', start: 'tomorrow' }, /^Give the date and time of the event\.$/], ['a time of a day that does not exist', { title: 'x', start: '2099-02-30T10:00:00+00:00' }, /^Give the date and time of the event\.$/],
      ['a time that has passed', { title: 'x', start: '2001-01-01T10:00:00+00:00' }, /^That time has already passed\. Choose a time that is still to come\.$/],
      ['an of that is not an id', { title: 'x', start: FUT, of: 'abc' }, /^That is not the id of an event\.$/], ['an of that is a number', { title: 'x', start: FUT, of: 4 }, /^That is not the id of an event\.$/],
      ['a removal that is not yes or no', { remove: 'yes', of: out.id }, /^Taking the event away is yes or no\.$/], ['a removal with a title', { remove: true, of: out.id, title: 'x' }, /^Taking the event away takes no title, time or place\.$/],
      ['a removal that names no event', { remove: true }, /^Say which event to take away\.$/], ['an address that is not one', { address: 'nowhere', title: 'x', start: FUT }, /./]
    ];
    for (const [what, args, re] of bad) { const m = await rejected(o.w.eventSet(Object.assign({ address: ADDR, confirm: confirmOf(o) }, args))); ok('refused in words before the question: ' + what, !!m && re.test(m), m); }
    ok('nothing was sent, nothing asked and no key read for any of those', o.sent.length === sent0 && o.asked.length === asked0 && (o.keyAsks || 0) === keys0, [o.sent.length - sent0, o.asked.length - asked0, (o.keyAsks || 0) - keys0]);
    ok('80 characters of title and 120 of place are taken (the edge is in)', await (async () => { await o.w.eventSet({ address: ADDR, title: 'x'.repeat(80), start: FUT, where: 'y'.repeat(120), of: out.id, confirm: confirmOf(o) }); return true; })());
    ok('no question function is a refusal, nothing sent', await (async () => { const n = o.sent.length; const m = await rejected(o.w.eventSet({ address: ADDR, title: 'x', start: FUT, of: out.id })); return /^The next event is not changed without asking the person first\.$/.test(m) && o.sent.length === n; })());
    o.answer = false;
    const n1 = o.sent.length;
    ok('a "no" sends nothing and says it was not confirmed', /^Not changed: it was not confirmed\.$/.test(await rejected(o.w.eventSet({ address: ADDR, title: 'no', start: FUT, of: out.id, confirm: confirmOf(o) }))) && o.sent.length === n1);
    o.answer = true;

    // what changed meanwhile: an edit of an event that is not the event any more, a new event while one stands
    const n2 = o.sent.length, asked1 = o.asked.length;
    const stale = await rejected(o.w.eventSet({ address: ADDR, title: 'x', start: FUT, of: 'A'.repeat(43), confirm: confirmOf(o) }));
    ok('an edit that names an event that is not the next event is refused: it changed since the person opened it, before the question, nothing sent', /^The next event changed since you opened it\. Close this and open it again to see the new one\.$/.test(stale) && o.sent.length === n2 && o.asked.length === asked1, stale);
    const twice = await rejected(o.w.eventSet({ address: ADDR, title: 'second', start: FUT, confirm: confirmOf(o) }));
    ok('a NEW event while there is one is refused and names it, before the question, nothing sent', /^Somebody has already set the next event \(xxxxxxxx/.test(twice) && o.sent.length === n2 && o.asked.length === asked1, twice);
    const ansBad = await rejected(a.w.rsvp({ address: ADDR, event: 'A'.repeat(43), what: 'going', confirm: confirmOf(a) }));
    ok('an answer that names an event that is not the next event is refused the same way, nothing asked', /^The next event changed since you opened it\./.test(ansBad) && a.asked.length === 1, ansBad);

    // who may write one: an owner or an admin, nobody else
    const x = w.actor(X), mx = await rejected(x.w.eventSet({ address: ADDR, title: 'x', start: FUT, confirm: confirmOf(x) }));
    ok('somebody who is not in the constellation is refused in words, nothing asked and nothing sent', /^Only a member of tinylil\.world\/c\/moot may change its next event\.$/.test(mx) && x.asked.length === 0 && x.sent.length === 0, mx);
    const sa = a.sent.length, ma = await rejected(a.w.eventSet({ address: ADDR, title: 'mine', start: FUT, of: out.id, confirm: confirmOf(a) }));
    ok('an ordinary member is refused in words that name the address, before the question, nothing sent', /^Only an owner or an admin of tinylil\.world\/c\/moot may change its next event\.$/.test(ma) && a.asked.length === 1 && a.sent.length === sa, ma);
    const before = c.sent.length;
    const outC = await c.w.eventSet({ address: ADDR, title: 'An admin edits', start: FUT, of: out.id, confirm: confirmOf(c) });
    ok('an ADMIN may: one post event, that opens as the admin\'s', kinds(c).slice(before).join() === 'post' && !!outC.id && eq(await openLast(C), { event: { title: 'An admin edits', start: FUT, of: out.id } }));
    r = await w.read();
    ok('the reader keeps the admin\'s entry with the role ADMIN', r.info().disputed.length === 0 && r.posts().filter((p) => p.role === 'admin').length === 1, r.posts().map((p) => p.role));

    // taking the event away
    const nr = o.sent.length;
    await o.w.eventSet({ address: ADDR, remove: true, of: out.id, confirm: confirmOf(o) });
    ok('taking it away sends one post that opens to { event: { none: true } }, and the question says so and names the words it was', eq(await openLast(O), { event: { none: true } }) && o.sent.length === nr + 1 && o.asked[o.asked.length - 1].remove === true && o.asked[o.asked.length - 1].title === 'An admin edits' && o.asked[o.asked.length - 1].answers === 1, o.asked[o.asked.length - 1]);
    const again = await rejected(o.w.eventSet({ address: ADDR, remove: true, of: out.id, confirm: confirmOf(o) }));
    ok('taking away an event that is already gone is refused as a change since the person opened it', /changed since you opened it/.test(again), again);
    const out2 = await o.w.eventSet({ address: ADDR, title: 'A new one', start: FUT, confirm: confirmOf(o) });
    ok('a new event can be set once the old one is gone', eq(await openLast(O), { event: { title: 'A new one', start: FUT } }) && !!out2.id);
    // an event whose time has come is over: nothing can be changed or answered, and a new one can be set
    o.clock = Date.UTC(2100, 0, 1);
    const over = await rejected(o.w.eventSet({ address: ADDR, title: 'late', start: '2101-01-01T10:00:00+00:00', of: out2.id, confirm: confirmOf(o) }));
    ok('an event whose time has passed is over: an edit of it is refused', /changed since you opened it/.test(over), over);
    const out3 = await o.w.eventSet({ address: ADDR, title: 'The next one', start: '2101-01-01T10:00:00+00:00', confirm: confirmOf(o) });
    ok('...and a new one can then be set', !!out3.id);
    a.clock = Date.UTC(2102, 0, 2);
    const qOver = a.asked.length, sOver = a.sent.length;
    ok('...and an answer to an event that is over is refused, in words, before the question', /^There is no next event to answer\.$/.test(await rejected(a.w.rsvp({ address: ADDR, event: out3.id, what: 'going', confirm: confirmOf(a) }))) && a.asked.length === qOver && a.sent.length === sOver);
    o.clock = undefined; a.clock = undefined;

    // a cluster, a constellation that is not private, a missing key, a key due
    const cw = world('sub'), co = cw.actor(O);
    await cw.H.take(O, certs[O.did], 'genesis', { name: 'sub', host: HOST, policy: { join: 'open', sealed: true }, parent: 'moot', room: { voice: true } });
    const mc = await rejected(co.w.eventSet({ address: HOST + '/c/sub', title: 'x', start: FUT, confirm: confirmOf(co) }));
    ok('a cluster is refused in words, before the question, nothing sent', /^sub is a cluster\. The next event belongs to a constellation, not to a cluster in it\.$/.test(mc) && co.asked.length === 0 && co.sent.length === 0, mc);
    ok('and cannot be answered either', /^sub is a cluster\./.test(await rejected(co.w.rsvp({ address: HOST + '/c/sub', event: 'A'.repeat(43), what: 'going', confirm: confirmOf(co) }))) && co.asked.length === 0);
    const pw = world('plain'), po = pw.actor(O);
    await po.w.create({ name: 'plain', host: HOST, join: 'open' });
    const pn = pw.H.entries.length, pk = po.keyAsks || 0;
    // a constellation that is NOT private keeps the event and the answers as notes in the clear: no key is read, the questions say it is public, the host gets the strict bodies as they are
    const pEv = async () => pw.H.entries[pw.H.entries.length - 1].msg.hello.body;
    const pe0 = pw.H.entries.length;
    const mp = await attempt('a constellation that is not private: the event is sent', po.w.eventSet({ address: HOST + '/c/plain', title: '  Seed   swap ', start: FUT, where: ' Elm Street  hall ', confirm: confirmOf(po) }));
    ok('a constellation that is not private: the event is one post event whose body is a NOTE holding the tidied words, nothing sealed', eq(Object.keys(mp).sort(), ['address', 'id', 'seq']) && pw.H.entries.length === pe0 + 1 && eq(await pEv(), { kind: 'note', note: { v: 1, kind: 'event', title: 'Seed swap', start: FUT, where: 'Elm Street hall' } }), await pEv());
    ok('...the question was asked once and said the constellation is public, and no key was asked of the store', po.asked.length === 1 && po.asked[0].public === true && po.asked[0].remove === false && po.asked[0].editing === false && po.asked[0].title === 'Seed swap' && (po.keyAsks || 0) === pk, [po.asked, po.keyAsks]);
    const pm = pw.actor(A); await pm.w.join({ address: HOST + '/c/plain' });
    const pMember = await rejected(pm.w.eventSet({ address: HOST + '/c/plain', title: 'x', start: FUT, of: mp.id, confirm: confirmOf(pm) }));
    ok('a member who is not an owner or an admin cannot set or change it: refused in words, before the question, nothing sent but the join', /^Only an owner or an admin of tinylil\.world\/c\/plain may change its next event\.$/.test(pMember) && pm.asked.length === 0 && eq(kinds(pm), ['member-join']), [pMember, kinds(pm)]);
    const pAns = await attempt('a member of a constellation that is not private answers its event', pm.w.rsvp({ address: HOST + '/c/plain', event: mp.id, what: 'going', confirm: confirmOf(pm) }));
    ok('a member answers: one post event, a NOTE holding exactly the answer and the id of the event; the question said public and named the event', eq(Object.keys(pAns).sort(), ['address', 'id', 'seq', 'what']) && eq(await pEv(), { kind: 'note', note: { v: 1, kind: 'rsvp', event: mp.id, what: 'going' } }) && pm.asked.length === 1 && pm.asked[0].public === true && pm.asked[0].title === 'Seed swap' && pm.asked[0].what === 'going' && (pm.keyAsks || 0) === 0, [pm.asked, pm.keyAsks]);
    const pe1 = pw.H.entries.length;
    const pEdit = await po.w.eventSet({ address: HOST + '/c/plain', title: 'Seed swap (moved)', start: FUT2, of: mp.id, confirm: confirmOf(po) });
    // a host made before notes refuses an answer too: the same words, and nothing was changed (the question it asked is taken out of the count below)
    pm.failOn = 'post'; pm.failMessage = 'That is not a post.';
    const pAnsBehind = await rejected(pm.w.rsvp({ address: HOST + '/c/plain', event: mp.id, what: 'maybe', confirm: confirmOf(pm) }));
    ok('a host that refuses a note as "That is not a post." is named as behind, in words, for an answer too', /^This host does not keep a description, an event or answers to one yet/.test(pAnsBehind) && /Nothing was changed\.$/.test(pAnsBehind), pAnsBehind);
    pm.failOn = null; pm.failMessage = undefined;
    const pmAsked = pm.asked.length;
    ok('an edit names the event it edits and the question counts the answer that stays with it', pw.H.entries.length === pe1 + 1 && eq(await pEv(), { kind: 'note', note: { v: 1, kind: 'event', title: 'Seed swap (moved)', start: FUT2, of: mp.id } }) && po.asked[po.asked.length - 1].editing === true && po.asked[po.asked.length - 1].answers === 1 && po.asked[po.asked.length - 1].public === true, po.asked[po.asked.length - 1]);
    const prd = await pw.read();
    const pfeed = await FD.gather({ reader: prd, keys: {}, post: PX, viewer: A.did });
    ok('the real reader disputes nothing, keeps three notes (an owner\'s event, a member\'s answer, an owner\'s edit) and the feed gives the edited event with the answer still there', prd.info().disputed.length === 0 && prd.notes().map((n) => n.role).join() === 'owner,member,owner' && pfeed.event && pfeed.event.root === mp.id && pfeed.event.title === 'Seed swap (moved)' && pfeed.event.answers.length === 1 && pfeed.event.answers[0].did === A.did, [prd.info().disputed, pfeed.event]);
    const pe2 = pw.H.entries.length;
    await po.w.eventSet({ address: HOST + '/c/plain', of: mp.id, remove: true, confirm: confirmOf(po) });
    ok('taking it away: a NOTE that holds only its version and kind; the question said remove, public, and that one answer stops showing', pw.H.entries.length === pe2 + 1 && eq(await pEv(), { kind: 'note', note: { v: 1, kind: 'event' } }) && po.asked[po.asked.length - 1].remove === true && po.asked[po.asked.length - 1].public === true && po.asked[po.asked.length - 1].answers === 1, po.asked[po.asked.length - 1]);
    const prd2 = await pw.read(), pfeed2 = await FD.gather({ reader: prd2, keys: {}, post: PX, viewer: A.did });
    ok('...and the feed then says there is no event', pfeed2.event === null && prd2.info().disputed.length === 0);
    ok('...and an answer to an event that is gone is refused in words, before the question', /^There is no next event to answer\.$/.test(await rejected(pm.w.rsvp({ address: HOST + '/c/plain', event: mp.id, what: 'maybe', confirm: confirmOf(pm) }))) && pm.asked.length === pmAsked);
    ok('a person who is not in the constellation cannot answer: refused in words, nothing asked', /^Only a member of tinylil\.world\/c\/plain may answer its events/.test(await rejected(pw.actor(C).w.rsvp({ address: HOST + '/c/plain', event: mp.id, what: 'going', confirm: async () => true }))));
    po.failOn = 'post'; po.failMessage = 'That is not a post.';
    const pBehind = await rejected(po.w.eventSet({ address: HOST + '/c/plain', title: 'To an old host', start: FUT, confirm: confirmOf(po) }));
    ok('a host that refuses a note as "That is not a post." is named as behind, in words, for an event too', /^This host does not keep a description, an event or answers to one yet/.test(pBehind) && /Nothing was changed\.$/.test(pBehind), pBehind);
    po.failOn = null; po.failMessage = undefined;
    ok('...and a cluster of a constellation that is not private cannot be answered either', /^sub is a cluster\./.test(await rejected(co.w.rsvp({ address: HOST + '/c/sub', event: 'A'.repeat(43), what: 'going', confirm: confirmOf(co) }))));
    const fresh = w.actor(O), mf = await rejected(fresh.w.eventSet({ address: ADDR, title: 'x', start: FUT, confirm: confirmOf(fresh) }));
    ok('an owner whose device does not hold the current key is told to open the waiting keys first, nothing asked, nothing sent', /does not hold the group's current key/.test(mf) && fresh.asked.length === 0 && fresh.sent.length === 0, mf);
    const dw = world('due'), dO = dw.actor(O), dA = dw.actor(A);
    await dO.w.create({ name: 'due', host: HOST, join: 'open', sealed: true });
    await dA.w.join({ address: HOST + '/c/due' });
    const md = await rejected(dO.w.eventSet({ address: HOST + '/c/due', title: 'x', start: FUT, confirm: confirmOf(dO) }));
    ok('with a key change due nothing can be kept, and the words say the key must be renewed first', /must be renewed/.test(md) && /Give the key from the Constellations window/.test(md) && dO.asked.length === 0, md);
    const mdA = await rejected(dA.w.rsvp({ address: HOST + '/c/due', event: 'A'.repeat(43), what: 'going', confirm: confirmOf(dA) }));
    ok('...and a member who may not make the key is told an owner or an admin has to', /must be renewed before anybody can answer/.test(mdA) && /An owner or an admin has to do that first/.test(mdA) && dA.asked.length === 0, mdA);

    // an answer: what is refused and what is not counted
    const sa2 = a.sent.length, qa = a.asked.length;
    const abad = [['an answer that is not one', { what: 'yes' }, /^That is not an answer this device can send\.$/], ['the old word for not going', { what: 'declined' }, /^That is not an answer this device can send\.$/], ['no event', { event: undefined }, /^That is not the id of an event\.$/],
      ['an event that is not an id', { event: 'abc' }, /^That is not the id of an event\.$/]];
    for (const [what, args, re] of abad) { const m = await rejected(a.w.rsvp(Object.assign({ address: ADDR, event: out3.id, what: 'maybe', confirm: confirmOf(a) }, args))); ok('refused in words before the question: ' + what, !!m && re.test(m), m); }
    ok('no question function is a refusal, nothing sent', /^An answer is not sent without asking the person first\.$/.test(await rejected(a.w.rsvp({ address: ADDR, event: out3.id, what: 'maybe' }))) && a.sent.length === sa2 && a.asked.length === qa);
    const sx = x.sent.length, mxa = await rejected(x.w.rsvp({ address: ADDR, event: out3.id, what: 'going', confirm: confirmOf(x) }));
    ok('somebody who is not in the constellation may not answer, in words that say how to get in, nothing asked, nothing sent', /^Only a member of tinylil\.world\/c\/moot may answer its events\. Join it first, or ask an owner or an admin to add you\.$/.test(mxa) && x.asked.length === 0 && x.sent.length === sx, mxa);
    a.answer = false;
    ok('a "no" sends nothing', /^Not sent: it was not confirmed\.$/.test(await rejected(a.w.rsvp({ address: ADDR, event: out3.id, what: 'maybe', confirm: confirmOf(a) }))) && a.sent.length === sa2);
    a.answer = true;
    for (const what of ['maybe', 'not_going']) { await a.w.rsvp({ address: ADDR, event: out3.id, what, confirm: confirmOf(a) }); ok('the answer ' + what + ' is sent and opens as itself', eq(await openLast(A), { rsvp: { event: out3.id, what } })); }
    const an = await FDx.gather({ reader: await w.read(), keys: { get: async (s, e) => o.store.get(s, e) }, post: PX, viewer: A.did });
    ok('the latest answer of the member is the one that stands: not going', an.event && an.event.answers.length === 1 && an.event.answers[0].what === 'not_going', an.event);
  });

  await section('rsvp: how fast one person may answer (10 in a minute, 100 in a day, per person and constellation)', async () => {
    const ADDR = HOST + '/c/beat', FUT = '2099-06-01T18:00:00+00:00';
    const confirmOf = (a) => async (what) => { a.asked.push(what); return a.answer; };
    const w = world('beat'), o = w.actor(O);
    await o.w.create({ name: 'beat', host: HOST, join: 'open', sealed: true });
    const ev = await o.w.eventSet({ address: ADDR, title: 'Tempo', start: FUT, confirm: confirmOf(o) });
    const k1 = await o.store.get(w.H.cx, 1);
    const readers = { beat: await w.read() };
    const fast = async (P) => { const f = w.actor(P, { readers }); await f.store.put(w.H.cx, 1, new Uint8Array(k1)); return f; };
    const T0 = 1750000000000, SEC = 1000, MIN_ = 60 * SEC, HR = 60 * MIN_, DAY = 24 * HR;
    const go = (a, i) => a.w.rsvp({ address: ADDR, event: ev.id, what: ['going', 'maybe', 'not_going'][i % 3], confirm: confirmOf(a) });
    const slow = async (p) => { try { await p; return null; } catch (e) { return { message: e && e.message, code: e && e.code, retry: e && e.retryAfterMs }; } };
    const burst = async (a, n, at) => { let refused = 0; for (let i = 0; i < n; i++) { if (at) a.clock = at(i); if (await slow(go(a, i))) refused++; } return refused; };
    const fo = await fast(O);
    fo.clock = T0;
    ok('ten answers in one instant are all sent, each asked about', (await burst(fo, 10)) === 0 && fo.sent.length === 10 && fo.asked.length === 10, [fo.sent.length, fo.asked.length]);
    const asks0 = fo.keyAsks, sent0 = fo.sent.length, q0 = fo.asked.length;
    const t11 = await slow(go(fo, 10));
    ok('the eleventh is refused in words that say how long to wait, with a code and the wait in milliseconds', !!t11 && /^You are answering faster than this device sends\. Wait about 60 seconds and try again\.$/.test(t11.message) && t11.code === 'slow-down' && t11.retry === 60000, t11);
    ok('the refusal comes before the question and before any key is read: nothing sent, nothing asked, no key copy read', fo.sent.length === sent0 && fo.asked.length === q0 && fo.keyAsks === asks0, [fo.sent.length, fo.asked.length, fo.keyAsks, asks0]);
    fo.clock = T0 + 60000;
    ok('at exactly a minute the first ten have run out and the next one is sent', (await burst(fo, 1)) === 0 && fo.sent.length === sent0 + 1);
    // what is not sent is not counted
    const fn = await fast(O);
    fn.clock = T0 + 2 * HR;
    fn.answer = false;
    let refusedN = 0; for (let i = 0; i < 25; i++) if (await slow(go(fn, i))) refusedN++;
    fn.answer = true;
    ok('twenty-five answers turned down at the question use up no places: the next ten are all sent', refusedN === 25 && (await burst(fn, 10)) === 0 && fn.sent.length === 10, [refusedN, fn.sent.length]);
    // the day
    const fd = await fast(O);
    ok('a hundred answers, one every 61 seconds (never ten in a minute), are all sent', (await burst(fd, 100, (i) => T0 + 6 * HR + i * 61 * SEC)) === 0 && fd.sent.length === 100, fd.sent.length);
    fd.clock = T0 + 6 * HR + 100 * 61 * SEC;
    const d101 = await slow(go(fd, 100));
    ok('the hundred-and-first inside a day is refused with the day\'s sentence and a wait that is hours', !!d101 && /^You have sent 100 answers in tinylil\.world\/c\/beat in the last day, which is as many as this device sends\. The next one can go in about \d+ hours\.$/.test(d101.message) && d101.code === 'slow-down' && d101.retry > 15 * HR, d101);
    fd.clock = T0 + 6 * HR + DAY;
    ok('a day after the first of them it goes through', (await burst(fd, 1)) === 0);
    // answers and reactions are counted apart: after ten answers a person may still send twelve reactions in the same instant (the event is itself a post that can be starred)
    const fr = await fast(O);
    fr.clock = T0 + 8 * DAY;
    await burst(fr, 10);
    let reactRefused = 0; for (let i = 0; i < 12; i++) if (await slow(fr.w.react({ address: ADDR, post: ev.id, what: 'star', on: i % 2 === 0, confirm: confirmOf(fr) }))) reactRefused++;
    ok('the limit of answers is its own: ten answers and then twelve reactions in one instant are all sent', reactRefused === 0 && fr.sent.length === 22, [reactRefused, fr.sent.length]);
    ok('...and the thirteenth reaction is then refused by the reactions\' own limit', (await slow(fr.w.react({ address: ADDR, post: ev.id, what: 'star', on: true, confirm: confirmOf(fr) })))?.code === 'slow-down');
  });

  await section('what the file does not do', async () => {
    const w = world('garden'), o = w.actor(O);
    await o.w.create({ name: 'garden', host: HOST, join: 'open' });
    ok('a key change in a constellation that is not private is refused in words', /not private, so it has no key/.test(await rejected(o.w.keychange({ address: HOST + '/c/garden' }))));
  });

  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed');
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
