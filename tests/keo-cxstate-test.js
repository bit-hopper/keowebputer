// Test (run with no browser) for shell/keo-cxstate.js: who is in a constellation and who the next key change must be for. No browser, no server, no signing.
// The rules are the HOST's (keo-server lib/clog.js `judge`), copied; that the two agree is tested on the host's side, in keo-server tests/cxstate-agreement.test.js
// (it needs both repositories). This file shows what the rules give on fixed sequences of events, that nothing is changed behind a caller's back, and, with real
// keys, that the list the reducer says a key change is due for is the list the library's own check accepts and every person on it can open.
// Usage: node keo-cxstate-test.js
const path = require('path');
const crypto_ = require('crypto');
const kd = require(path.join(__dirname, '..', 'shell', 'keo-did.js'));
const mk = require(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'));
const ep = require(path.join(__dirname, '..', 'shell', 'keo-epoch.js'));
const cx = require(path.join(__dirname, '..', 'shell', 'keo-cxstate.js'));
const subtle = globalThis.crypto.subtle;
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const HOST = 'tinylil.world';
const Z = 'ybndrfg8ejkmcpqxot1uwisza345h769';
const fakeDid = (i) => 'did:keo:' + Array.from({ length: 52 }, (_, k) => Z[(i * 7 + k * 3) % 32]).join('') + ':' + String(i).padStart(43, 'A');
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const evId = (n) => b64u(crypto_.createHash('sha256').update('event ' + n).digest());
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const clone = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (a) => a.slice().sort();

// A log being written: its state, its constellation, and a counter for event ids. `push` builds the event the way the host's judge reads one and applies it.
const newLog = () => ({ s: cx.emptyState(HOST), cx: null, n: 0 });
async function push(L, type, who, body, o) {
  o = o || {};
  const id = o.id || evId(++L.n);
  // `keyed` is what the caller that checked the statement knows (the author's identity publishes a mail key); a join is judged on it, so a push says yes unless told otherwise
  const ev = { id, type, cx: o.cx !== undefined ? o.cx : (type === 'genesis' ? null : L.cx), who, keyed: o.keyed !== undefined ? o.keyed : true, body };
  const r = await cx.apply(L.s, ev);
  if (r.ok) L.s = r.state;
  if (r.ok && r.applied && type === 'genesis') L.cx = id;
  r.ev = ev;
  return r;
}
// a key change as the host judges one: the right SHAPE and the right PEOPLE (the copies are not looked at by the log's rules), made with random bytes for the root
const rawEpoch = async (L, reason, dids, o) => {
  o = o || {};
  const epoch = o.epoch || L.s.epoch.n + 1, history = o.history !== undefined ? o.history : !!L.s.policy.history;
  const body = { v: 1, suite: ep.SEAL_SUITE, space: L.cx, epoch, prev: epoch === 1 ? null : L.s.epoch.id, reason, history, members: { count: dids.length, hash: await ep.membersHash(sorted(dids)) }, root: b64u(rnd(32)) };
  if (history && epoch > 1) body.chain = b64u(rnd(48));
  return body;
};
const genesis = (o) => ({ name: 'garden', host: HOST, policy: Object.assign({ join: 'invite', sealed: true, history: false }, o) });

(async () => {
  const [OWN, A, B, C, D, E] = [1, 2, 3, 4, 5, 6].map(fakeDid);

  await section('a constellation that is not private', async () => {
    const L = newLog();
    const g = await push(L, 'genesis', OWN, genesis({ sealed: false, history: undefined }));
    ok('a first event applies, the owner is in, and the state holds no key fields', g.ok && g.applied && eq(L.s.members, { [OWN]: { role: 'owner', seq: 1 } }) && L.s.epoch === undefined && L.s.epochPending === undefined && L.s.epochFresh === undefined, JSON.stringify(g));
    ok('the name, the home and the way to join are kept', L.s.name === 'garden' && L.s.cx === L.cx && L.s.policy.join === 'invite' && L.s.policy.sealed === undefined);
    ok('plan says there is no key to make', eq(cx.plan(L.s), { sealed: false }) && cx.canPost(L.s) === false);
    const p = await push(L, 'post', OWN, { kind: 'text', text: 'hello' });
    ok('a text post by a member applies', p.applied === true);
    ok('a sealed post is not a post here', (await push(L, 'post', OWN, { kind: 'sealed', sealed: {} })).error === 'That is not a post.');
    // (a reducer that THROWS here must fail this check by name, not stop the whole section: hence the catch)
    ok('a key change is refused: this is not private', await (async () => {
      try { return (await push(L, 'epoch', OWN, await rawEpoch(Object.assign({}, L, { s: Object.assign({}, L.s, { epoch: { n: 0, id: null } }), cx: L.cx }), 'create', [OWN], { history: false }))).error === 'This constellation is not private, so it has no key.'; } catch (e) { return false; }
    })());
    ok('a person who is not in cannot post', (await push(L, 'post', A, { kind: 'text', text: 'hi' })).error === 'Only a member may post.');
    ok('text must be 1 to 8000 characters', (await push(L, 'post', OWN, { kind: 'text', text: '' })).error === 'That is not a post.' && (await push(L, 'post', OWN, { kind: 'text', text: 'x'.repeat(8001) })).error === 'That is not a post.' && (await push(L, 'post', OWN, { kind: 'text', text: 'x'.repeat(8000) })).applied === true);
  });

  await section('the key of a private constellation, from nothing', async () => {
    const L = newLog();
    await push(L, 'genesis', OWN, genesis());
    ok('a new private constellation has epoch 0 and nobody pending', eq(L.s.epoch, { n: 0, id: null }) && eq(L.s.epochPending, []) && L.s.epochFresh === false && L.s.policy.sealed === true && L.s.policy.history === undefined);
    ok('plan: a first key is due, for the owner alone', eq(cx.plan(L.s), { sealed: true, due: true, epoch: 1, prev: null, history: false, reason: 'create', sealedTo: [OWN] }), JSON.stringify(cx.plan(L.s)));
    ok('nobody can post until there is a key', cx.canPost(L.s) === false);
    ok('a sealed post before the first key is refused in the host\'s words', (await push(L, 'post', OWN, { kind: 'sealed', sealed: { v: 1, suite: ep.BODY_SUITE, epoch: 1, salt: b64u(rnd(16)), ct: b64u(rnd(40)) } })).error === 'This constellation has no key yet.');
    const e1 = await push(L, 'epoch', OWN, await rawEpoch(L, 'create', [OWN]));
    ok('the first key change applies', e1.applied === true && L.s.epoch.n === 1 && L.s.epoch.id === e1.ev.id, JSON.stringify(e1));
    ok('plan: nothing is due, and posting is allowed', eq(cx.plan(L.s), { sealed: true, due: false }) && cx.canPost(L.s) === true);
    const sp = (n) => ({ kind: 'sealed', sealed: { v: 1, suite: ep.BODY_SUITE, epoch: n, salt: b64u(rnd(16)), ct: b64u(rnd(40)) } });
    ok('a sealed post under the current key applies', (await push(L, 'post', OWN, sp(1))).applied === true);
    ok('one under another key is refused', (await push(L, 'post', OWN, sp(2))).error === 'That post is sealed under another key.');
    ok('a key change that skips a number is refused', /^That key change /.test((await push(L, 'epoch', OWN, await rawEpoch(L, 'rekey', [OWN], { epoch: 3 }))).error));
    ok('a key change that flips whether the past is shared is refused', (await push(L, 'epoch', OWN, await rawEpoch(L, 'rekey', [OWN], { history: true }))).error !== undefined);
  });

  await section('people come and go', async () => {
    const L = newLog();
    await push(L, 'genesis', OWN, genesis());
    await push(L, 'epoch', OWN, await rawEpoch(L, 'create', [OWN]));
    ok('the owner adds A and B: both are in, both are pending, in the order they came', (await push(L, 'member-add', OWN, { did: A, role: 'member' })).applied && (await push(L, 'member-add', OWN, { did: B })).applied && eq(L.s.epochPending, [A, B]) && L.s.members[B].role === 'member');
    ok('plan: an add, for the two of them only', eq(cx.plan(L.s), { sealed: true, due: true, epoch: 2, prev: L.s.epoch.id, history: false, reason: 'add', sealedTo: sorted([A, B]) }), JSON.stringify(cx.plan(L.s)));
    ok('posting waits for the key', cx.canPost(L.s) === false && (await push(L, 'post', OWN, { kind: 'sealed', sealed: { v: 1, suite: ep.BODY_SUITE, epoch: 1, salt: b64u(rnd(16)), ct: b64u(rnd(40)) } })).error === 'The key has not been renewed since people came or left; try again in a moment.');
    ok('an add made for everybody is refused', (await push(L, 'epoch', OWN, await rawEpoch(L, 'add', [OWN, A, B]))).error === 'That key change must give the key to exactly the people added since the last one.');
    const WRONG_ADD = 'That key change must give the key to exactly the people added since the last one.';
    ok('an add for the same number of people but not these two is refused (the hash says no, not the count)', (await push(L, 'epoch', OWN, await rawEpoch(L, 'add', [A, fakeDid(50)]))).error === WRONG_ADD);
    ok('an add whose hash is right and whose count is not is refused (the count says no)', await (async () => { const b = await rawEpoch(L, 'add', [A, B]); b.members.count = 3; return (await push(L, 'epoch', OWN, b)).error === WRONG_ADD; })());
    ok('an add made for one of them only is refused', (await push(L, 'epoch', OWN, await rawEpoch(L, 'add', [A]))).error === 'That key change must give the key to exactly the people added since the last one.');
    ok('a fresh key for everybody is accepted at this point too (the host takes any non-add for all who are in)', (await cx.apply(L.s, { id: evId(900), type: 'epoch', cx: L.cx, who: OWN, body: await rawEpoch(L, 'rekey', [OWN, A, B]) })).applied === true);
    const add = await push(L, 'epoch', OWN, await rawEpoch(L, 'add', [A, B]));
    ok('the add for exactly the two is accepted, and clears the pending list', add.applied === true && eq(L.s.epochPending, []) && L.s.epoch.n === 2 && cx.canPost(L.s) === true, JSON.stringify(add));
    ok('B leaves of their own will: B is out and the next key must be fresh', (await push(L, 'member-remove', B, { did: B })).applied && L.s.members[B] === undefined && L.s.epochFresh === true && cx.canPost(L.s) === false);
    ok('plan: a fresh key for the two who are left', eq(cx.plan(L.s), { sealed: true, due: true, epoch: 3, prev: L.s.epoch.id, history: false, reason: 'remove', sealedTo: sorted([OWN, A]) }));
    ok('adding C now leaves C pending, and a step-on key is refused (somebody has left)', (await push(L, 'member-add', OWN, { did: C })).applied && (await push(L, 'epoch', OWN, await rawEpoch(L, 'add', [C]))).error === 'Somebody has left, so the key must be made fresh, not stepped on.');
    ok('plan: still a fresh key, now for three', eq(cx.plan(L.s).sealedTo, sorted([OWN, A, C])) && cx.plan(L.s).reason === 'remove');
    ok('the fresh key for the wrong people is refused', (await push(L, 'epoch', OWN, await rawEpoch(L, 'remove', [OWN, A]))).error === 'That key change must give the key to everybody who is in.');
    ok('the fresh key for the three is accepted and resets both flags', (await push(L, 'epoch', OWN, await rawEpoch(L, 'remove', [OWN, A, C]))).applied === true && L.s.epochFresh === false && eq(L.s.epochPending, []) && L.s.epoch.n === 3);
    ok('somebody added and removed before the next key is not owed one, but the removal makes the next key fresh', (await push(L, 'member-add', OWN, { did: D })).applied && (await push(L, 'member-remove', OWN, { did: D })).applied && eq(L.s.epochPending, []) && L.s.epochFresh === true && cx.plan(L.s).reason === 'remove');
  });

  await section('who may do what', async () => {
    const L = newLog();
    await push(L, 'genesis', OWN, genesis({ sealed: false, history: undefined }));
    ok('a stranger cannot add', (await push(L, 'member-add', A, { did: B })).error === 'Only an owner or an admin may add somebody.');
    await push(L, 'member-add', OWN, { did: A, role: 'admin' });
    await push(L, 'member-add', OWN, { did: B });
    ok('an admin can add a member', (await push(L, 'member-add', A, { did: C })).applied === true);
    ok('an admin cannot add an admin', (await push(L, 'member-add', A, { did: D, role: 'admin' })).error === 'Only the owner may add an admin.');
    ok('a member cannot add', (await push(L, 'member-add', B, { did: D })).error === 'Only an owner or an admin may add somebody.');
    ok('nobody is added twice', (await push(L, 'member-add', OWN, { did: B })).error === 'That person is already in.');
    ok('a role must be one of the two', (await push(L, 'member-add', OWN, { did: D, role: 'owner' })).error === 'That is not a role.');
    ok('what is not a DID is not added', (await push(L, 'member-add', OWN, { did: 'nobody' })).error === 'That does not say who to add.');
    ok('extra fields in an event are refused', (await push(L, 'member-add', OWN, { did: D, role: 'member', x: 1 })).error === 'That does not say who to add.');
    ok('the owner cannot be removed, not even by themselves', (await push(L, 'member-remove', OWN, { did: OWN })).error === 'The owner cannot be removed or leave.' && (await push(L, 'member-remove', A, { did: OWN })).error === 'The owner cannot be removed or leave.');
    ok('an admin cannot remove an admin, a member cannot remove anybody else', (await push(L, 'member-add', OWN, { did: D, role: 'admin' })).applied && (await push(L, 'member-remove', A, { did: D })).error === 'You may not remove that person.' && (await push(L, 'member-remove', B, { did: C })).error === 'You may not remove that person.');
    ok('an admin can remove a member, and the owner an admin', (await push(L, 'member-remove', A, { did: C })).applied && (await push(L, 'member-remove', OWN, { did: D })).applied);
    ok('somebody who is not in cannot be removed', (await push(L, 'member-remove', OWN, { did: E })).error === 'That person is not in.');
    ok('an invitation-only constellation cannot be joined', (await push(L, 'member-join', E, {})).error === 'This constellation is joined by invitation.');
    const O = newLog();
    await push(O, 'genesis', OWN, genesis({ sealed: false, history: undefined, join: 'open' }));
    ok('an open one can: the person comes in as a member, once', (await push(O, 'member-join', E, {})).applied && O.s.members[E].role === 'member' && (await push(O, 'member-join', E, {})).error === 'You are already in.' && (await push(O, 'member-join', E, { x: 1 })).error === 'A join says nothing more.');
    const S = newLog();
    await push(S, 'genesis', OWN, genesis({ join: 'open' }));
    await push(S, 'epoch', OWN, await rawEpoch(S, 'create', [OWN]));
    ok('in a private one a person who joins is pending, and the key then goes to them alone', (await push(S, 'member-join', E, {})).applied && eq(S.s.epochPending, [E]) && cx.plan(S.s).reason === 'add' && eq(cx.plan(S.s).sealedTo, [E]));
    {
      const KEY = 'To join a private constellation your identity must have a mail key published; the key is how the group key reaches you.';
      const before = S.s.epochPending.slice();
      const X = fakeDid(77), Y = fakeDid(78);
      const r1 = await push(S, 'member-join', X, {}, { keyed: false }), r2 = await push(S, 'member-join', Y, {}, {});
      // r2 above is keyed (the push default); the next two are the cases the rule is about: no word given at all, and a word that is not true
      const nw = await cx.apply(S.s, { id: evId(90001), type: 'member-join', cx: S.cx, who: fakeDid(79), body: {} });
      const odd = await cx.apply(S.s, { id: evId(90002), type: 'member-join', cx: S.cx, who: fakeDid(80), keyed: 'yes', body: {} });
      ok('in a private one a join by somebody with no mail key is refused in the words the host uses and leaves nobody pending or in', r1.error === KEY && !S.s.members[X] && !before.includes(X) && !S.s.epochPending.includes(X) && r1.applied === false);
      ok('a join with no word on the key, or a word that is not true, is refused too (fails shut), and a keyed one is taken', nw.error === KEY && odd.error === KEY && r2.applied === true && S.s.members[Y] && S.s.epochPending.includes(Y));
      const Q = newLog();
      await push(Q, 'genesis', OWN, genesis({ sealed: false, history: undefined, join: 'open' }));
      ok('a constellation that is not private takes a join with no mail key', (await push(Q, 'member-join', E, {}, { keyed: false })).applied === true);
    }
    ok('a member cannot make a key change', (await push(S, 'epoch', E, await rawEpoch(S, 'add', [E]))).error === 'Only an owner or an admin may change the key.');
  });

  // More than one owner. The reducer holds the rules a log carries; what depends on who is still in a room's parent is the host's own (keo-server tests/owners.test.js).
  await section('owners', async () => {
    const L = newLog();
    await push(L, 'genesis', OWN, genesis({ sealed: false, history: undefined }));
    await push(L, 'member-add', OWN, { did: A, role: 'admin' }); await push(L, 'member-add', OWN, { did: B }); await push(L, 'member-add', OWN, { did: C });
    ok('a member cannot make an owner', (await push(L, 'owner-add', B, { did: C })).error === 'Only an owner may make somebody an owner.' && L.s.members[C].role === 'member');
    ok('an admin cannot make somebody else an owner', (await push(L, 'owner-add', A, { did: B })).error === 'Only an owner may make somebody an owner.');
    ok('somebody who is not in cannot be made one', (await push(L, 'owner-add', OWN, { did: D })).error === 'That person is not in.');
    ok('nor can the owner again', (await push(L, 'owner-add', OWN, { did: OWN })).error === 'That person is already an owner.');
    ok('what is not a DID, an extra field and a missing one are refused', (await push(L, 'owner-add', OWN, { did: 'nobody' })).error === 'That does not say who to make an owner.' && (await push(L, 'owner-add', OWN, { did: B, role: 'owner' })).error === 'That does not say who to make an owner.' && (await push(L, 'owner-add', OWN, {})).error === 'That does not say who to make an owner.');
    const seqB = L.s.members[B].seq, count = Object.keys(L.s.members).length;
    const r = await push(L, 'owner-add', OWN, { did: B });
    ok('the owner makes B an owner: the role changes, the place in the log stays, nobody is added', r.applied && L.s.members[B].role === 'owner' && L.s.members[B].seq === seqB && Object.keys(L.s.members).length === count);
    ok('nobody is made an owner twice', (await push(L, 'owner-add', OWN, { did: B })).error === 'That person is already an owner.');
    ok('an admin may make HERSELF an owner here (a reader cannot know the parent: the host decides that)', (await push(L, 'owner-add', A, { did: A })).applied && L.s.members[A].role === 'owner');
    ok('B, an owner now, does what an owner does: adds an admin and takes the admin off', (await push(L, 'member-add', B, { did: D, role: 'admin' })).applied && (await push(L, 'member-remove', B, { did: D })).applied);
    ok('a member may not take an owner off, an owner may', (await push(L, 'member-remove', C, { did: A })).error === 'You may not remove that person.' && (await push(L, 'member-remove', B, { did: A })).applied && L.s.members[A] === undefined);
    ok('an owner leaves while another remains, and the last one cannot', (await push(L, 'member-remove', OWN, { did: OWN })).applied && (await push(L, 'member-remove', B, { did: B })).error === 'The owner cannot be removed or leave.' && L.s.members[B].role === 'owner');
    // the cap
    const C8 = newLog(); const ids = [OWN, A, B, C, D, E, fakeDid(7), fakeDid(8), fakeDid(9)];
    await push(C8, 'genesis', OWN, genesis({ sealed: false, history: undefined, join: 'open' }));
    for (const d of ids.slice(1)) await push(C8, 'member-join', d, {});
    let n = 0, last = null;
    for (const d of ids.slice(1)) { const q = await push(C8, 'owner-add', OWN, { did: d }); if (q.applied) n++; else { last = q; break; } }
    ok('at most eight owners in all', n === 7 && last && last.error === 'A constellation may have at most 8 owners.' && Object.keys(C8.s.members).filter((d) => C8.s.members[d].role === 'owner').length === 8);
    // a private one: making an owner changes nobody's copy
    const P = newLog();
    await push(P, 'genesis', OWN, genesis({}));
    await push(P, 'member-add', OWN, { did: A });
    const pending = P.s.epochPending.slice();
    await push(P, 'owner-add', OWN, { did: A });
    ok('(private) making an owner owes nobody a copy and drops nobody', eq(P.s.epochPending, pending) && P.s.members[A].role === 'owner');
  });

  await section('the log\'s numbering, and what is not an event', async () => {
    const L = newLog();
    const g = await push(L, 'genesis', OWN, genesis({ sealed: false, history: undefined }));
    ok('the first event is number 1', L.s.seq === 1 && L.s.members[OWN].seq === 1);
    const bad = await push(L, 'member-add', A, { did: B });
    ok('an event that does not apply still takes a number, and is written down with its words', bad.applied === false && L.s.seq === 2 && eq(L.s.disputed, [{ seq: 2, error: 'Only an owner or an admin may add somebody.' }]));
    await push(L, 'member-add', OWN, { did: A });
    ok('and the next one that applies is number 3', L.s.members[A].seq === 3 && L.s.seq === 3);
    ok('the same event twice: the second is already in the log', (await push(L, 'post', OWN, { kind: 'text', text: 'x' }, { id: g.ev.id })).error === 'That event is already in the log.');
    ok('an event for another constellation is refused', (await push(L, 'post', OWN, { kind: 'text', text: 'x' }, { cx: evId(777) })).error === 'That event is for another constellation.');
    ok('a second first event is refused', (await push(L, 'genesis', A, genesis({ sealed: false, history: undefined }))).error === 'A constellation is started once.');
    ok('an event before the first has no constellation yet: it does not apply, in those words, and still takes number 1', await (async () => {
      const x = await cx.apply(cx.emptyState(HOST), { id: evId(1), type: 'post', cx: evId(2), who: OWN, body: { kind: 'text', text: 'x' } });
      return x.ok && x.applied === false && x.error === 'There is no constellation yet.' && x.state.seq === 1 && x.state.disputed[0].error === 'There is no constellation yet.';
    })());
    ok('a kind of event that does not exist is refused', (await push(L, 'poke', OWN, {})).error === 'That is not a kind of event.');
    ok('an event without a body is refused', (await push(L, 'post', OWN, null)).error === 'That event has no body.');
    // the first event, judged one thing at a time
    const G = async (body, o) => (await cx.apply(cx.emptyState(HOST), Object.assign({ id: evId(1), type: 'genesis', cx: null, who: OWN, body }, o))).error;
    ok('a first event that names a constellation is refused', (await G(genesis(), { cx: evId(3) })) === 'A first event belongs to no constellation yet.');
    ok('a first event with a field too many is refused', (await G(Object.assign(genesis(), { x: 1 }))) === 'That constellation is not described properly.');
    ok('a first event with a policy field too many is refused', (await G(genesis({ x: 1 }))) === 'That constellation is not described properly.');
    ok('a first event for another home is refused', (await G(Object.assign(genesis(), { host: 'other.example' }))) === 'That constellation names another host as its home.');
    ok('a first event with a way to join that does not exist is refused', (await G(genesis({ join: 'closed' }))) === 'That is not a way to join.');
    ok('a first event whose flags are not true or false is refused', (await G(genesis({ sealed: 'yes' }))) === 'That constellation is not described properly.' && (await G(genesis({ history: 1 }))) === 'That constellation is not described properly.');
    ok('a past to share needs a private constellation', (await G(genesis({ sealed: false, history: true }))) === 'Only a private constellation has a past to share with new members.');
    ok('a private constellation that shares its past carries that flag', (await cx.apply(cx.emptyState(HOST), { id: evId(1), type: 'genesis', cx: null, who: OWN, body: genesis({ history: true }) })).state.policy.history === true);
    ok('the name is the host\'s rule: too short, capitals, a double hyphen, a kept word', ['ab', 'Garden', 'a--b', 'www', '-abc', 'abc-', 'a'.repeat(33), 7, null].every((n) => /^A name|^That name/.test(String(cx.nameError(n)))) && cx.nameError('abc') === null && cx.nameError('a'.repeat(32)) === null && cx.nameError('a-b') === null);
    ok('a bad name stops the first event, with the sentence', (await G(Object.assign(genesis(), { name: 'WWW' }))) === 'A name is 3 to 32 letters (a-z), digits and hyphens, and starts and ends with a letter or a digit.');
  });

  await section('nothing behind a caller\'s back', async () => {
    const s0 = cx.emptyState(HOST), before = JSON.stringify(s0);
    const r = await cx.apply(s0, { id: evId(1), type: 'genesis', cx: null, who: OWN, body: genesis() });
    ok('apply leaves the state it was given as it was and returns a new one', JSON.stringify(s0) === before && r.state !== s0 && r.state.seq === 1);
    const r2 = await cx.apply(r.state, { id: evId(2), type: 'member-add', cx: evId(1), who: OWN, body: { did: A } });
    ok('...the same for a later event (the new state does not share its parts with the old one)', r2.state.members !== r.state.members && Object.keys(r.state.members).length === 1 && r.state.epochPending.length === 0 && r2.state.epochPending.length === 1);
    const s1 = clone(r.state), r3 = await cx.apply(s1, { id: evId(2), type: 'member-add', cx: evId(1), who: OWN, body: { did: A } }, { inPlace: true });
    ok('with inPlace the answer IS the state and it has changed', r3.state === s1 && s1.members[A] !== undefined && s1.seq === 2);
    const s2 = clone(r.state), r4 = await cx.apply(s2, { id: evId(2), type: 'member-add', cx: evId(1), who: A, body: { did: B } }, { inPlace: true });
    ok('a refusal in place changes only the number and the list of refused events', r4.applied === false && s2.seq === 2 && Object.keys(s2.members).length === 1 && s2.disputed.length === 1 && s2.seen[evId(2)] === undefined);
    ok('what is not a state or not an event is told so and nothing changes', (await cx.apply({}, {})).error === 'That is not a constellation state.' && (await cx.apply(s0, null)).error === 'That is not an event.' && (await cx.apply(s0, { id: 1, type: 'post', cx: null, who: OWN, body: {} })).error === 'That is not an event.' && (await cx.apply(s0, { id: evId(1), type: 'post', who: OWN, body: {} })).error === 'That is not an event.');
    ok('replay builds the same state by the events in order, and says where it stopped when one is not an event', await (async () => {
      const evs = [{ id: evId(1), type: 'genesis', cx: null, who: OWN, body: genesis() }, { id: evId(2), type: 'member-add', cx: evId(1), who: OWN, body: { did: A } }];
      const a = await cx.replay(HOST, evs), b = await cx.replay(HOST, evs.concat([{ nope: 1 }]));
      return a.ok && eq(a.state.members, r2.state.members) && b.ok === false && b.at === 3;
    })());
    ok('plan and canPost are safe on nothing', eq(cx.plan(null), { sealed: false }) && eq(cx.plan(undefined), { sealed: false }) && cx.canPost(null) === false && cx.canPost(undefined) === false);
  });

  await section('the cap', async () => {
    const L = newLog();
    await push(L, 'genesis', OWN, genesis());
    const r = { s: L.s };
    let n = 1, refused = null;
    for (let i = 10; n < cx.MAX_SEALED_MEMBERS + 1; i++) {
      const x = await cx.apply(r.s, { id: evId(10000 + i), type: 'member-add', cx: L.cx, who: OWN, body: { did: fakeDid(i) } }, { inPlace: true });
      if (x.applied) n++; else { refused = x.error; break; }
    }
    ok('a private constellation takes up to ' + cx.MAX_SEALED_MEMBERS + ' people and then says so', n === cx.MAX_SEALED_MEMBERS && refused === 'This private constellation already holds as many people as it may.' && Object.keys(r.s.members).length === cx.MAX_SEALED_MEMBERS, n + ' ' + refused);
    {
      // an OPEN private constellation, filled to the cap by joins: the next join is refused in the same words and the person is not pending
      const J = newLog();
      await push(J, 'genesis', OWN, genesis({ join: 'open' }));
      let joined = 1, why = null;
      for (let i = 10; joined < cx.MAX_SEALED_MEMBERS + 1; i++) {
        const x = await cx.apply(J.s, { id: evId(30000 + i), type: 'member-join', cx: J.cx, who: fakeDid(i), keyed: true, body: {} }, { inPlace: true });
        if (x.applied) joined++; else { why = x.error; break; }
      }
      const fullNoKey = await cx.apply(J.s, { id: evId(90003), type: 'member-join', cx: J.cx, who: fakeDid(5001), keyed: false, body: {} });
      ok('the cap is checked before the key, as at the host: a full private constellation says it is full to somebody with no key', fullNoKey.error === 'This private constellation already holds as many people as it may.');
      ok('a join is refused at the cap in the same words, and the person is not left pending', joined === cx.MAX_SEALED_MEMBERS && why === 'This private constellation already holds as many people as it may.' && J.s.epochPending.length === cx.MAX_SEALED_MEMBERS - 1, joined + ' ' + why);
    }
    ok('plan names all of them for a first key, in ascending order', (() => { const p = cx.plan(r.s); return p.reason === 'create' && p.sealedTo.length === cx.MAX_SEALED_MEMBERS && eq(p.sealedTo, sorted(p.sealedTo)); })());
    const P = newLog();
    await push(P, 'genesis', OWN, genesis({ sealed: false, history: undefined }));
    let m = 1; for (let i = 10; m < 320; i++) { const x = await cx.apply(P.s, { id: evId(20000 + i), type: 'member-add', cx: P.cx, who: OWN, body: { did: fakeDid(i) } }, { inPlace: true }); if (x.applied) m++; else break; }
    ok('a constellation that is not private has no such cap', m === 320);
  });

  // ---- with real keys: what plan says is what the library accepts and what every person on the list can open
  await section('driven by plan, with real keys', async () => {
    const mkMember = async (i) => { const raw = rnd(32), secret = await subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), entry = await mk.entryFor(secret, 1), did = fakeDid(i);
      return { did, ctx: { accountSecretKey: secret, did, state: { encryptionHistory: [entry] } }, recipient: { did, encryption: entry } }; };
    const M = {}; for (const [n, i] of [['O', 1], ['A', 2], ['B', 3], ['C', 4]]) M[n] = await mkMember(i);
    for (const history of [false, true]) {
      const L = newLog();
      await push(L, 'genesis', M.O.did, genesis({ history }));
      const keys = {};
      // one round of "do what is due": plan -> makeEpoch for exactly plan.sealedTo -> the event -> the reducer, then every person on the list opens their copy
      const round = async (label) => {
        const p = cx.plan(L.s);
        if (!p.due) return null;
        const byDid = (d) => Object.values(M).find((m) => m.did === d);
        const made = await ep.makeEpoch({ space: L.cx, epoch: p.epoch, prev: p.prev, reason: p.reason, history: p.history, previousKey: keys[p.epoch - 1], recipients: p.sealedTo.map((d) => byDid(d).recipient) });
        const r = await push(L, 'epoch', M.O.did, made.body);
        ok((history ? 'history on: ' : 'history off: ') + label + ': the key change made for exactly the planned people applies', r.applied === true, JSON.stringify(r.error));
        keys[p.epoch] = made.key;
        for (const d of p.sealedTo) {
          const dl = await ep.copyFor(made.body, made.copies, d), got = await ep.openEpoch(made.body, byDid(d).ctx, { sealedTo: p.sealedTo, download: dl });
          if (Buffer.from(got.key).compare(Buffer.from(made.key)) !== 0) ok(label + ': ' + d + ' opens the key', false);
        }
        ok((history ? 'history on: ' : 'history off: ') + label + ': every person on the list opens their copy to the key', true);
        return p;
      };
      const p1 = await round('first key');
      ok('the first key was a create for the owner alone', p1.reason === 'create' && eq(p1.sealedTo, [M.O.did]));
      await push(L, 'member-add', M.O.did, { did: M.A.did });
      await push(L, 'member-add', M.O.did, { did: M.B.did });
      const p2 = await round('two added');
      ok('the second was an add for the two who came', p2.reason === 'add' && eq(p2.sealedTo, sorted([M.A.did, M.B.did])));
      await push(L, 'member-remove', M.B.did, { did: M.B.did });
      const p3 = await round('one left');
      ok('the third was a fresh key for the two who are left', p3.reason === 'remove' && eq(p3.sealedTo, sorted([M.O.did, M.A.did])));
      await push(L, 'member-add', M.O.did, { did: M.C.did });
      const p4 = await round('one more came');
      ok('the fourth was an add for the new one alone', p4.reason === 'add' && eq(p4.sealedTo, [M.C.did]));
      ok('and then nothing is due and posting is allowed', cx.plan(L.s).due === false && cx.canPost(L.s) === true);
      const sealed = await ep.sealBody(keys[4], { space: L.cx, author: M.O.did, epoch: 4 }, new TextEncoder().encode('hello'));
      ok('a body sealed with the last key is a post the log takes', (await push(L, 'post', M.O.did, { kind: 'sealed', sealed })).applied === true);
    }
  });

  await section('rooms: a parent, settings, a look, a room that keeps no chat', async () => {
    const gen = (o, policy) => Object.assign({ name: 'lounge', host: HOST, policy: Object.assign({ join: 'open' }, policy), parent: 'garden' }, o);
    const L = newLog();
    const g = await push(L, 'genesis', OWN, gen({ room: { voice: true, video: true } }));
    ok('a room is started: its parent and its settings that are on are in the state', g.ok && g.applied && L.s.parent === 'garden' && eq(L.s.room, { voice: true, video: true }), JSON.stringify(g));
    const P = newLog();
    await push(P, 'genesis', OWN, gen({ room: {} }));
    ok('a room with nothing on keeps no `room` in its state', P.s.parent === 'garden' && P.s.room === undefined);
    const N = newLog();
    await push(N, 'genesis', OWN, { name: 'garden', host: HOST, policy: { join: 'open' } });
    ok('a constellation that is not a room has neither field', N.s.parent === undefined && N.s.room === undefined);
    const refusals = [['video without voice', gen({ room: { video: true } }), 'voice too'], ['a setting that is text', gen({ room: { voice: 'yes' } }), 'not a kind of room'],
      ['a setting too many', gen({ room: { voice: true, cover: 'x' } }), 'not described'], ['settings and no parent', Object.assign(gen({ room: { voice: true } }), { parent: undefined }), 'Only a room has those settings'],
      ['a parent that is not a name', gen({ parent: 'Garden' }), 'A name is'], ['a parent that is a number', gen({ parent: 3 }), 'names the constellation']];
    for (const [what, body, needle] of refusals) { const X = newLog(); const r = await push(X, 'genesis', OWN, JSON.parse(JSON.stringify(body))); ok('a first event with ' + what + ' is refused, in the host\'s words', r.ok && !r.applied && r.error.indexOf(needle) >= 0, JSON.stringify(r)); }

    // a room that is not private: the look in the clear
    const set = (who, body) => push(L, 'room-set', who, body);
    let r = await set(A, { voice: true });
    ok('somebody who is not in cannot change it', r.ok && !r.applied && /owner or an admin/.test(r.error), JSON.stringify(r));
    r = await set(OWN, { voice: true, title: 'The Lounge', activity: 'Jamming', pinned: true });
    ok('the owner sets the settings and a look', r.applied && eq(L.s.room, { voice: true, look: L.s.seq }), JSON.stringify(L.s.room));
    r = await set(OWN, { title: 'x'.repeat(81) });
    ok('a title that is too long is refused and the last settings stay', !r.applied && /at most 80/.test(r.error) && L.s.room.voice === true);
    r = await set(OWN, { sealed: { v: 1 } });
    ok('a sealed look in a room that is not private is refused', !r.applied && /not a change/.test(r.error));
    r = await set(OWN, { join: 'invite' });
    ok('the way to join is changed, and what a change leaves out is off', r.applied && L.s.policy.join === 'invite' && L.s.room.voice === undefined, JSON.stringify(L.s));
    r = await set(OWN, { ephemeral: true });
    ok('chat is switched off', r.applied && L.s.room.ephemeral === true);
    r = await push(L, 'member-add', OWN, { did: A });
    r = await push(L, 'post', A, { kind: 'text', text: 'hi' });
    ok('a post is refused for a room that keeps no chat', !r.applied && /does not keep its chat/.test(r.error), JSON.stringify(r));
    ok('canPost says no for it', cx.canPost(L.s) === false);
    r = await set(OWN, {});
    r = await push(L, 'post', A, { kind: 'text', text: 'hi' });
    ok('switched back on, a post is taken', r.applied);
    const T = newLog();
    r = await push(T, 'room-set', OWN, { voice: true });
    ok('a log with no first event takes no change', !r.applied);
    const M = newLog();
    await push(M, 'genesis', OWN, { name: 'garden', host: HOST, policy: { join: 'open' } });
    r = await push(M, 'room-set', OWN, { voice: true });
    ok('a constellation that is not a room has no settings to change', !r.applied && /Only a room has settings/.test(r.error), JSON.stringify(r));

    // a private room: the look is sealed
    const S = newLog();
    await push(S, 'genesis', OWN, gen({}, { sealed: true, history: false, join: 'invite' }));
    r = await push(S, 'room-set', OWN, { sealed: { v: 1, suite: ep.BODY_SUITE, epoch: 1, salt: b64u(rnd(16)), ct: b64u(rnd(40)) } });
    ok('a sealed look before there is a key is refused', !r.applied && /no key yet/.test(r.error), JSON.stringify(r));
    await push(S, 'epoch', OWN, await rawEpoch(S, 'create', [OWN]));
    const look = (n) => ({ sealed: { v: 1, suite: ep.BODY_SUITE, epoch: n, salt: b64u(rnd(16)), ct: b64u(rnd(40)) } });
    r = await push(S, 'room-set', OWN, { title: 'clear' });
    ok('a look in the clear in a private room is refused', !r.applied && /not a change/.test(r.error));
    r = await push(S, 'room-set', OWN, look(2));
    ok('a look under another key is refused', !r.applied && /another key/.test(r.error));
    r = await push(S, 'room-set', OWN, Object.assign({ voice: true }, look(1)));
    ok('a sealed look is taken with the settings in the clear, and the state holds the place of the look, not the look', r.applied && eq(S.s.room, { voice: true, look: S.s.seq }) && JSON.stringify(S.s).indexOf('ct') < 0, JSON.stringify(S.s.room));
    await push(S, 'member-add', OWN, { did: B });
    r = await push(S, 'room-set', OWN, look(1));
    ok('after somebody is added the key must be renewed first', !r.applied && /not been renewed/.test(r.error));
    const E = newLog();
    await push(E, 'genesis', OWN, gen({ room: { ephemeral: true } }, { sealed: true, history: false, join: 'invite' }));
    await push(E, 'epoch', OWN, await rawEpoch(E, 'create', [OWN]));
    ok('a private room that keeps no chat has a key and still cannot be posted to', E.s.epoch.n === 1 && E.s.epochPending.length === 0 && cx.canPost(E.s) === false);
    const F = newLog();
    await push(F, 'genesis', OWN, gen({}, { sealed: true, history: false, join: 'invite' }));
    await push(F, 'epoch', OWN, await rawEpoch(F, 'create', [OWN]));
    ok('the same room with chat on can be', cx.canPost(F.s) === true);
    r = await push(E, 'post', OWN, { kind: 'sealed', sealed: { v: 1, suite: ep.BODY_SUITE, epoch: 1, salt: b64u(rnd(16)), ct: b64u(rnd(40)) } });
    ok('and a sealed post to it is refused by the log too', !r.applied && /does not keep its chat/.test(r.error), JSON.stringify(r));
  });

  await section('rooms: archive and restore', async () => {
    const gen = (o) => Object.assign({ name: 'lounge', host: HOST, policy: { join: 'open' }, parent: 'garden' }, o);
    const L = newLog();
    await push(L, 'genesis', OWN, gen({ room: { voice: true } }));
    await push(L, 'member-add', OWN, { did: A });
    const arch = (who, on) => push(L, 'room-archive', who, { archived: on });
    let r = await arch(A, true);
    ok('a plain member may not archive', r.ok && !r.applied && /owner or an admin/.test(r.error), JSON.stringify(r));
    r = await push(L, 'room-archive', OWN, { archived: 'yes' });
    ok('a body that says yes in words is refused', !r.applied && /not an archive/.test(r.error));
    r = await push(L, 'room-archive', OWN, {});
    ok('an empty body is refused', !r.applied && /not an archive/.test(r.error));
    r = await push(L, 'room-archive', OWN, { archived: true, why: 'x' });
    ok('a body with another field is refused', !r.applied && /not an archive/.test(r.error));
    r = await arch(OWN, false);
    ok('restoring a room that is not archived is refused', !r.applied && /not archived/.test(r.error));
    ok('...and the state has no `archived`', L.s.archived === undefined);
    r = await arch(OWN, true);
    ok('the owner archives it', r.applied && L.s.archived === true, JSON.stringify(r));
    r = await arch(OWN, true);
    ok('archiving it again is refused', !r.applied && /already archived/.test(r.error));
    for (const [what, type, who, body] of [['a post', 'post', A, { kind: 'text', text: 'hi' }], ['an addition', 'member-add', OWN, { did: B }], ['a change of settings', 'room-set', OWN, { voice: true }]]) {
      r = await push(L, type, who, body);
      ok(what + ' is refused in an archived room', r.ok && !r.applied && /archived/.test(r.error), JSON.stringify(r));
    }
    r = await push(L, 'member-join', B, {});
    ok('a join is refused in an archived room', !r.applied && /archived/.test(r.error), JSON.stringify(r));
    r = await push(L, 'owner-add', OWN, { did: A });
    ok('an owner may still be made', r.applied && L.s.members[A].role === 'owner');
    r = await push(L, 'member-remove', A, { did: A });
    ok('a person may still leave', r.applied && L.s.members[A] === undefined);
    r = await arch(OWN, false);
    ok('the owner restores it', r.applied && L.s.archived === undefined && Object.prototype.hasOwnProperty.call(L.s, 'archived') === false, JSON.stringify(r));
    r = await push(L, 'room-set', OWN, { voice: true });
    ok('a change of settings is taken again', r.applied);
    const N = newLog();
    await push(N, 'genesis', OWN, { name: 'garden', host: HOST, policy: { join: 'open' } });
    r = await push(N, 'room-archive', OWN, { archived: true });
    ok('a constellation that is not a room cannot be archived', !r.applied && /Only a room/.test(r.error));
    const S = newLog();
    await push(S, 'genesis', OWN, gen({ policy: { join: 'invite', sealed: true } }));
    r = await push(S, 'room-archive', OWN, { archived: true });
    ok('a private room is archived with no key at all', r.applied && S.s.archived === true);
    await push(S, 'epoch', OWN, await rawEpoch(S, 'create', [OWN]));
    ok('...a key change is still taken while archived, and nobody can post', S.s.epoch.n === 1 && cx.canPost(S.s) === false);
  });

  await section('a note in the clear: what a constellation that is not private says about itself, its next event and the answers (the host\'s role rule, copied)', async () => {
    const PX = require(path.join(__dirname, '..', 'shell', 'keo-cxpost.js'));
    const FUT = '2099-06-01T18:00:00+00:00', ROOT = evId(500);
    const note = (o) => PX.noteBody(o);
    const about = (t) => note(PX.aboutOf({ text: t })), event = (e) => note(PX.eventOf(e)), answer = (what) => note(PX.rsvpOf({ event: ROOT, what }));
    const L = newLog();
    await push(L, 'genesis', OWN, { name: 'plaza', host: HOST, policy: { join: 'open' } });
    await push(L, 'member-add', OWN, { did: A, role: 'admin' });
    await push(L, 'member-join', B, {});
    const SA = 'Only an owner or an admin may change what a constellation says about itself.', SE = 'Only an owner or an admin may set the next event.';
    let r = await push(L, 'post', OWN, about('Seeds and swaps.'));
    ok('an owner\'s description is taken', r.ok && r.applied === true, r.error);
    r = await push(L, 'post', A, about('An admin changes it.'));
    ok('an admin\'s description is taken', r.applied === true, r.error);
    r = await push(L, 'post', B, about('A member tries.'));
    ok('a member\'s description is refused in the host\'s words, and the event still takes its number', r.ok && r.applied === false && r.error === SA && L.s.seq === 6, [r.error, L.s.seq]);
    r = await push(L, 'post', B, event({ title: 'A member tries', start: FUT }));
    ok('a member\'s event is refused in the host\'s words', r.applied === false && r.error === SE, r.error);
    r = await push(L, 'post', B, note(PX.eventOf({ none: true })));
    ok('...and so is a member\'s removal of the event', r.applied === false && r.error === SE, r.error);
    ok('an owner and an admin set and take away the event', (await push(L, 'post', OWN, event({ title: 'Seed swap', start: FUT }))).applied === true && (await push(L, 'post', A, note(PX.eventOf({ none: true })))).applied === true);
    ok('a member answers', (await push(L, 'post', B, answer('going'))).applied === true && (await push(L, 'post', OWN, answer('maybe'))).applied === true);
    r = await push(L, 'post', D, answer('going'));
    ok('a person who is not in cannot answer: the rule that only a member posts comes first', r.applied === false && r.error === 'Only a member may post.', r.error);
    r = await push(L, 'post', D, about('A stranger.'));
    ok('...nor write a description', r.applied === false && r.error === 'Only a member may post.', r.error);
    // the shape
    const shaped = [['an extra member beside note', { kind: 'note', note: PX.aboutOf({ text: 'x' }), extra: 1 }], ['no note', { kind: 'note' }], ['a note that is null', { kind: 'note', note: null }], ['a note that is text', { kind: 'note', note: 'about' }], ['a note that is a list', { kind: 'note', note: [] }],
      ['a reaction inside', { kind: 'note', note: { v: 1, kind: 'react', post: ROOT, what: 'star', on: true } }], ['a line of chat inside', { kind: 'note', note: { v: 1, kind: 'chat', text: 'hi' } }], ['a description over 300 characters', { kind: 'note', note: { v: 1, kind: 'about', text: 'x'.repeat(301) } }],
      ['an event time with no offset', { kind: 'note', note: { v: 1, kind: 'event', title: 'T', start: '2099-06-01T18:00:00Z' } }], ['a note inside a note', { kind: 'note', note: { kind: 'note', note: PX.aboutOf({ text: 'x' }) } }]];
    for (const [what, body] of shaped) { r = await push(L, 'post', OWN, body); ok(what + ' is refused as not a post', r.applied === false && r.error === 'That is not a post.', r.error); }
    // the same body in a private constellation and as a card or text is judged as before
    const P2 = newLog();
    await push(P2, 'genesis', OWN, genesis({}));
    r = await push(P2, 'post', OWN, about('sealed or nothing'));
    ok('a note is not a post of a PRIVATE constellation (it takes a sealed body only)', r.applied === false && r.error === 'That is not a post.', r.error);
    // a cluster keeps none
    const R = newLog();
    await push(R, 'genesis', OWN, { name: 'lounge', host: HOST, policy: { join: 'open' }, parent: 'plaza' });
    r = await push(R, 'post', OWN, about('words in a room'));
    ok('a cluster keeps no description, event or answer in the clear: refused in words', r.applied === false && /^A cluster does not keep a description or a next event\. Only a constellation does\.$/.test(r.error), r.error);
    r = await push(R, 'post', OWN, answer('going'));
    ok('...nor an answer', r.applied === false && /A cluster does not keep/.test(r.error), r.error);
    // the rule does not change a card or text
    ok('a public card and a plain text post are judged as before', (await push(L, 'post', B, { kind: 'text', text: 'still fine' })).applied === true);
    // the roles the rule is given are the ones in the state at the moment: an admin who is taken off stops counting at once
    await push(L, 'member-remove', OWN, { did: A });
    r = await push(L, 'post', A, about('after removal'));
    ok('a person who was an admin and is no longer in is refused as a non-member', r.applied === false && r.error === 'Only a member may post.', r.error);
    await push(L, 'member-join', A, {});
    r = await push(L, 'post', A, about('back as a member'));
    ok('...and one who came back as an ordinary member is refused as a member: the old role is not remembered', r.applied === false && r.error === SA, r.error);
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
