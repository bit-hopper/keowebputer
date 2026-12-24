// Node test for shell/keo-cxwrite.js makeRoom and roomSet: making a room in a constellation and changing its settings and look. No browser, no authenticator, no network.
// As tests/keo-cxwrite-test.js: the people have REAL identity logs (tests/cxlog-fixtures.js), key changes are made and opened by the real library (keo-epoch.js) and kept
// by the real store (keo-epochkeys.js, memory backend), readiness is judged by keo-cxready.js, and the host is a SCRIPT that takes whatever it is sent, one per
// constellation name on the same host (a room and its parent are two logs on one host). After each act the log is read back by the real reader (keo-cxlog.js, which
// applies the rules), so a wrong event shows up as one the reader does not apply. keo-server's own rules for rooms (the parent link) are checked by
// tests/keo-cxroomwrite-wire-test.js against a real host.
// What is checked: the exact events each act sends and in what order; that everything the host would refuse and that can be said up front is said, in words, BEFORE the
// question and with NOTHING sent; that the question is asked once, after those checks, and a "no" sends nothing; a room of a private parent private too and its first key
// made in the same act; a look in the clear in a room that is not private and sealed under the room's key in a private one (opened here by the real library and read back
// by the real reader), with the key read after the answer and overwritten; and what stops a sealed look (no key, a key not held, people waiting for a key).
// The last section reads a room back: the reader's `lookEntry` (keo-cxlog.js) and the feed's `roomView` (keo-cxfeed.js), which opens a private room's look with a key this
// device holds and says in words when it cannot (no key, a key store that cannot be read, a look that does not open).
// Usage: node tests/keo-cxroomwrite-test.js
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const ep = sh('keo-epoch.js'), cs = sh('keo-cxstate.js'), cl = sh('keo-cxlog.js'), EK = sh('keo-epochkeys.js'), ready = sh('keo-cxready.js');
const FEED = sh('keo-cxfeed.js'), W = sh('keo-cxwrite.js'), V = sh('keo-cxview.js'), PX = sh('keo-cxpost.js'), CR = sh('keo-cxroom.js');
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
const rejected = async (p) => { try { await p; return null; } catch (e) { return e && e.message ? e.message : String(e); } };
const allZero = (list) => list.length > 0 && list.every((b) => b.every((x) => x === 0));

(async () => {
  const hostKey = await F.newHostKey();
  const people = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'inception'], ['N', 'none']]) people[n] = await F.makePerson(k);
  const { O, A, N } = people;
  const certs = {};
  for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: ORIGIN, now: START - 5 * MIN });
  const aesKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const rules = { nameError: cs.nameError, hostError: (h) => (h === HOST ? null : 'That host is not one of the test\'s.') };

  // one host holding any number of constellations; `actor` is somebody using the code under test, with a key store of their own and what they sent
  function world() {
    const hosts = {};
    const get = (name) => hosts[name] || null;
    const actor = (P) => {
      const store = EK.create({ backend: EK.memoryBackend(), key: aesKey, did: P.did });
      const a = { P, store, sent: [], listed: [], changed: 0, failOn: null, gotBytes: [], asked: [], answer: true, order: [], friends: {} };
      const d = {
        self: async () => ({ did: P.did, label: 'test' }),
        parse: (t) => V.parseAddress(t, rules),
        nameError: cs.nameError, hostError: rules.hostError,
        read: async (g) => {
          const H = get(g.name);
          if (!H || !H.cx) throw Object.assign(new Error('That host has no constellation of that name.'), { notFound: true });
          const r = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 });
          const res = await r.add(JSON.parse(JSON.stringify(H.entries)), JSON.parse(JSON.stringify(H.bundles)));
          if (!res.ok) throw new Error(res.error);
          return { reader: r, copy: async () => { throw new Error('not used'); } };
        },
        send: async (s) => {
          a.order.push('send:' + s.type);
          a.sent.push(s);
          if (a.failOn && a.failOn === s.type) throw Object.assign(new Error('The host answered 422: test refusal.'), { status: 422 });
          if (s.type === 'genesis' && !hosts[s.name]) hosts[s.name] = new F.Host({ host: HOST, origin: ORIGIN, name: s.name, key: hostKey, start: START });
          const H = hosts[s.name];
          const st = await H.statement(P, certs[P.did], s.type, s.body, { cx: s.cx });
          const r = await H.receive(st, { copies: s.copies });
          return { id: r.id, seq: H.entries.length, cx: H.cx };
        },
        ownLog: async () => P.log,
        prepare: async () => {},
        bookLog: async () => null,
        friend: (did) => a.friends[did] || null,
        canPublishOwn: async () => false,
        keys: { put: (s, e, b) => store.put(s, e, b), get: async (s, e) => { const r = await store.get(s, e); if (r) a.gotBytes.push(r); return r; } },
        list: { add: async (g) => { a.listed.push(g); } },
        changed: () => { a.changed++; },
        epoch: ep, ready, post: PX, room: CR
      };
      a.w = W.make(d);
      a.confirm = async (what) => { a.order.push('ask'); a.asked.push(what); return a.answer; };
      return a;
    };
    const read = async (name) => { const H = get(name), r = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 }); await r.add(JSON.parse(JSON.stringify(H.entries)), JSON.parse(JSON.stringify(H.bundles))); return r; };
    // somebody added to a constellation by its owner, straight on the scripted host
    const add = (name, owner, who, role) => get(name).take(owner, certs[owner.did], 'member-add', { did: who.did, role: role || 'member' });
    return { hosts, get, actor, read, add };
  }
  const kinds = (a) => a.sent.map((s) => s.type);
  const room = (a, o) => Object.assign({ confirm: a.confirm }, o);

  await section('makeRoom: a room of a constellation that is not private', async () => {
    const w = world(), o = w.actor(O);
    await o.w.create({ name: 'garden', host: HOST, join: 'open' });
    o.sent.length = 0; o.order.length = 0; o.listed.length = 0;
    const out = await o.w.makeRoom(room(o, { parent: ' ' + HOST + '/c/Garden ', name: ' Garden-Chat ', join: 'open', voice: true, video: true }));
    ok('one event is sent, a genesis for no constellation, naming the parent, with only the settings that are on', eq(kinds(o), ['genesis']) && o.sent[0].cx === null && eq(o.sent[0].body, { name: 'garden-chat', host: HOST, policy: { join: 'open' }, parent: 'garden', room: { voice: true, video: true } }), o.sent);
    ok('the person is asked once, BEFORE anything is sent, and told what the room will be', eq(o.order, ['ask', 'send:genesis']) && o.asked.length === 1 && eq(o.asked[0], { address: HOST + '/c/garden-chat', parent: HOST + '/c/garden', join: 'open', sealed: false, history: false, voice: true, video: true, ephemeral: false }), o.asked);
    ok('the answer names the room, its parent and the id the host numbered, with no key', out.address === HOST + '/c/garden-chat' && out.parent === HOST + '/c/garden' && out.cx === w.get('garden-chat').cx && out.sealed === false && out.keyed === false && out.problem === null, out);
    ok('it is put on the person\'s list', eq(o.listed, [{ host: HOST, name: 'garden-chat' }]));
    const r = await w.read('garden-chat'), info = r.info();
    ok('the log read back applies the genesis: a room of garden, its owner the person, voice and video on, nothing else', info.disputed.length === 0 && info.parent === 'garden' && eq(info.room, { voice: true, video: true }) && info.members[O.did].role === 'owner' && !info.policy.sealed, info);
    const o2 = w.actor(O);
    await o2.w.makeRoom(room(o2, { parent: HOST + '/c/garden', name: 'quiet', join: 'invite' }));
    ok('a room with nothing switched on sends no settings at all, and one that is joined by invitation says so', eq(o2.sent[0].body, { name: 'quiet', host: HOST, policy: { join: 'invite' }, parent: 'garden' }) && (await w.read('quiet')).info().room === undefined);
    const o3 = w.actor(O);
    await o3.w.makeRoom(room(o3, { parent: HOST + '/c/garden', name: 'hush', join: 'open', ephemeral: true }));
    ok('a room that keeps no chat says so in the genesis', eq(o3.sent[0].body.room, { ephemeral: true }) && eq((await w.read('hush')).info().room, { ephemeral: true }));
  });

  await section('makeRoom: what is refused before the question, with nothing sent', async () => {
    const w = world(), o = w.actor(O), a = w.actor(A), n = w.actor(N);
    await o.w.create({ name: 'garden', host: HOST, join: 'open' });
    await w.add('garden', O, A, 'member');
    await o.w.makeRoom(room(o, { parent: HOST + '/c/garden', name: 'chat', join: 'open' }));
    await n.w.create({ name: 'nest', host: HOST, join: 'open' });
    o.sent.length = 0; a.sent.length = 0; n.sent.length = 0; o.asked.length = 0; a.asked.length = 0; n.asked.length = 0;
    const g = HOST + '/c/garden';
    const cases = [
      ['a parent that is not an address', o, { parent: 'not an address', name: 'rm1', join: 'open' }, /address|name/i],
      ['a name that is not a name', o, { parent: g, name: 'a', join: 'open' }, /name/i],
      ['a reserved name', o, { parent: g, name: 'admin', join: 'open' }, /kept for the host/],
      ['no way to join', o, { parent: g, name: 'rm2' }, /whether anyone in the group may join/],
      ['a way to join that is not one', o, { parent: g, name: 'rm3', join: 'closed' }, /whether anyone in the group may join/],
      ['"private" that is not yes or no', o, { parent: g, name: 'rm4', join: 'open', sealed: 'yes' }, /whether the room is private/],
      ['voice that is not yes or no', o, { parent: g, name: 'rm5', join: 'open', voice: 'on' }, /each yes or no/],
      ['video without voice', o, { parent: g, name: 'rm6', join: 'open', video: true }, /video room carries voice/],
      ['a past to share in a room that is not private', o, { parent: g, name: 'rm7', join: 'open', history: true }, /Only a private room/],
      ['a parent the host does not hold', o, { parent: HOST + '/c/nowhere', name: 'rm8', join: 'open' }, /has no constellation named nowhere/],
      ['a parent that is itself a room', o, { parent: HOST + '/c/chat', name: 'rm9', join: 'open' }, /cannot hold rooms/],
      ['a person who is only a member of the parent', a, { parent: g, name: 'rma', join: 'open' }, /Only an owner or an admin/],
      ['a person who is not in the parent at all', n, { parent: g, name: 'rmb', join: 'open' }, /Only an owner or an admin/],
      ['a name the host already has', o, { parent: g, name: 'chat', join: 'open' }, /already has a constellation named chat/],
      ['a private room by somebody whose identity has no mail key', n, { parent: HOST + '/c/nest', name: 'rmc', join: 'open', sealed: true }, /not set up a way to receive/]
    ];
    for (const [what, who, args, re] of cases) { const m = await rejected(who.w.makeRoom(room(who, args))); ok('refused: ' + what, !!m && re.test(m), m); }
    ok('no question was asked and nothing was sent for any of these', o.asked.length === 0 && a.asked.length === 0 && n.asked.length === 0 && o.sent.length === 0 && a.sent.length === 0 && n.sent.length === 0, [o.asked.length, o.sent.length, a.sent.length, n.sent.length]);
    ok('and the host holds none of them', ['rm1', 'rm2', 'rm5', 'rm6', 'rm9', 'rma', 'rmb', 'rmc'].every((x) => !w.get(x)));
    ok('a call with no question to put is refused', /not made without asking/.test(await rejected(o.w.makeRoom({ parent: g, name: 'rmd', join: 'open' }))) && o.sent.length === 0);
    o.answer = false;
    const m = await rejected(o.w.makeRoom(room(o, { parent: g, name: 'rme', join: 'open' })));
    ok('a "no" to the question is said in words and nothing is sent', /^Not made: it was not confirmed\.$/.test(m) && o.asked.length === 1 && o.sent.length === 0 && !w.get('rme'), m);
    o.answer = 'yes';
    ok('only a true answer counts as a yes', /not confirmed/.test(await rejected(o.w.makeRoom(room(o, { parent: g, name: 'rmf', join: 'open' })))) && o.sent.length === 0);
  });

  await section('makeRoom: a room of a private constellation is private too, with its first key', async () => {
    const w = world(), o = w.actor(O);
    await o.w.create({ name: 'vault', host: HOST, join: 'invite', sealed: true });
    o.sent.length = 0; o.order.length = 0;
    ok('a room of a private constellation that says it is not private is refused in words, before the question', /A room of a private constellation is private too/.test(await rejected(o.w.makeRoom(room(o, { parent: HOST + '/c/vault', name: 'open-room', join: 'open', sealed: false})))) && o.sent.length === 0 && o.asked.length === 0);
    const out = await o.w.makeRoom(room(o, { parent: HOST + '/c/vault', name: 'vault-chat', join: 'invite', ephemeral: true, history: true }));
    ok('two events are sent, in order: a private genesis naming the parent, then the first key change for the ROOM', eq(kinds(o), ['genesis', 'epoch']) && eq(o.sent[0].body, { name: 'vault-chat', host: HOST, policy: { join: 'invite', sealed: true, history: true }, parent: 'vault', room: { ephemeral: true } }) && o.sent[1].cx === w.get('vault-chat').cx && o.sent[1].body.reason === 'create' && o.sent[1].body.history === true, o.sent.map((s) => [s.type, s.cx]));
    ok('the question came first, and said private and with its past', eq(o.order, ['ask', 'send:genesis', 'send:epoch']) && o.asked[0].sealed === true && o.asked[0].history === true && o.asked[0].ephemeral === true);
    ok('the answer says the room is private and keyed', out.sealed === true && out.keyed === true && out.problem === null && out.parent === HOST + '/c/vault', out);
    // a room that keeps no chat takes no post, so nobody announces a call in it (the words say why; the parent, which does keep its chat, still can)
    { const n = o.sent.length; const m = await rejected(o.w.signal({ address: HOST + '/c/vault-chat', what: 'started' }));
      ok('an announcement in a private room that keeps no chat is refused in words that say so, with nothing sent', /does not keep its chat/.test(m) && o.sent.length === n, m);
      const okp = await o.w.signal({ address: HOST + '/c/vault', what: 'started' });
      ok('and the parent constellation takes one', okp.address === HOST + '/c/vault' && o.sent.length === n + 1);
      // nor is a reaction kept in it: the words say why, and they come before the words about a post that is not there (the post named here is not in the room, so only the order shows the check)
      const n2 = o.sent.length, asked2 = o.asked.length, m2 = await rejected(o.w.react({ address: HOST + '/c/vault-chat', post: 'q'.repeat(43), what: 'star', on: true, confirm: o.confirm }));
      ok('a reaction in a private room that keeps no chat is refused in words that say so, with no question and nothing sent', /does not keep its chat/.test(m2) && o.sent.length === n2 && o.asked.length === asked2, m2); }
    const kept = await o.store.get(w.get('vault-chat').cx, 1);
    ok('the room\'s key is kept, for the room and not for its parent', !!kept && kept.length === 32 && (await o.store.get(w.get('vault').cx, 1)) !== null && (await o.store.get(w.get('vault-chat').cx, 2)) === null);
    const r = await w.read('vault-chat');
    ok('the log read back applies both events, the room is private with a current key, and no key change is due', r.info().disputed.length === 0 && r.info().epoch.n === 1 && r.plan().due === false && r.info().parent === 'vault', r.plan());
    ok('a private room of a PRIVATE parent follows it with no word about sealing, and a private room of a plain parent can be asked for', await (async () => {
      const w2 = world(), p = w2.actor(O);
      await p.w.create({ name: 'garden', host: HOST, join: 'open' });
      await p.w.makeRoom(room(p, { parent: HOST + '/c/garden', name: 'secret', join: 'invite', sealed: true }));
      const q = w.actor(O);
      await q.w.makeRoom(room(q, { parent: HOST + '/c/vault', name: 'follow', join: 'invite' }));
      return eq(p.sent.slice(-2).map((s) => s.type), ['genesis', 'epoch']) && p.sent[p.sent.length - 2].body.policy.sealed === true && q.sent[0].body.policy.sealed === true;
    })());
  });

  await section('makeRoom: the first key fails after the genesis was taken', async () => {
    const w = world(), o = w.actor(O);
    await o.w.create({ name: 'vault', host: HOST, join: 'invite', sealed: true });
    o.failOn = 'epoch';
    const out = await o.w.makeRoom(room(o, { parent: HOST + '/c/vault', name: 'vault-chat', join: 'invite' }));
    ok('the act does not fail: the room exists and the answer says its key was not made, in words about a room', out.keyed === false && /The room was made, but its key was not/.test(out.problem) && /test refusal/.test(out.problem) && out.address === HOST + '/c/vault-chat', out);
    ok('no key was kept and the log says the first key is due', (await o.store.get(w.get('vault-chat').cx, 1)) === null && (await w.read('vault-chat')).plan().reason === 'create');
    ok('it is on the list all the same', o.listed.some((g) => g.name === 'vault-chat'));
  });

  await section('roomSet: a room that is not private, in the clear', async () => {
    const w = world(), o = w.actor(O), a = w.actor(A);
    await o.w.create({ name: 'garden', host: HOST, join: 'open' });
    await o.w.makeRoom(room(o, { parent: HOST + '/c/garden', name: 'chat', join: 'open' }));
    await w.add('chat', O, A, 'member');
    o.sent.length = 0; o.order.length = 0; o.asked.length = 0;
    const out = await o.w.roomSet(room(o, { address: HOST + '/c/chat', voice: true, ephemeral: true, join: 'invite', look: { title: 'Chat', activity: 'Jamming', pinned: true } }));
    ok('one room-set is sent for the room, in the clear, with the settings that are on, the way to join and the look', eq(kinds(o), ['room-set']) && o.sent[0].cx === w.get('chat').cx && eq(o.sent[0].body, { voice: true, ephemeral: true, join: 'invite', title: 'Chat', activity: 'Jamming', pinned: true }), o.sent);
    ok('the person was asked first, and told what the room will be afterwards', eq(o.order, ['ask', 'send:room-set']) && eq(o.asked[0], { address: HOST + '/c/chat', parent: 'garden', join: 'invite', sealed: false, voice: true, video: false, ephemeral: true, look: { title: 'Chat', activity: 'Jamming', pinned: true } }), o.asked);
    ok('the answer is the address, the id and the number of the entry', out.address === HOST + '/c/chat' && out.seq === w.get('chat').entries.length && typeof out.id === 'string', out);
    const r = await w.read('chat'), info = r.info();
    ok('the log read back applies it: the settings that are on, the place of the look, and the way to join changed', info.disputed.length === 0 && eq(info.room, { voice: true, ephemeral: true, look: out.seq }) && info.policy.join === 'invite', info);
    const o2 = w.actor(O);
    await o2.w.roomSet(room(o2, { address: HOST + '/c/chat' }));
    ok('a call that says nothing turns every setting off, clears the look and leaves the way to join as it was', eq(o2.sent[0].body, {}) && eq((await w.read('chat')).info().room, { look: w.get('chat').entries.length }) && (await w.read('chat')).info().policy.join === 'invite');
    ok('the way to join is changed back by saying so', await (async () => { const o3 = w.actor(O); await o3.w.roomSet(room(o3, { address: HOST + '/c/chat', join: 'open', video: true, voice: true })); return eq(o3.sent[0].body, { voice: true, video: true, join: 'open' }) && (await w.read('chat')).info().policy.join === 'open'; })());
    ok('an owner may change a room another admin made, and an admin may too', await (async () => {
      const w2 = world(), p = w2.actor(O), q = w2.actor(A);
      await p.w.create({ name: 'garden', host: HOST, join: 'open' });
      await p.w.makeRoom(room(p, { parent: HOST + '/c/garden', name: 'chat', join: 'open' }));
      await w2.add('chat', O, A, 'admin');
      await q.w.roomSet(room(q, { address: HOST + '/c/chat', voice: true, look: { title: 'By an admin' } }));
      return (await w2.read('chat')).info().disputed.length === 0 && eq((await w2.read('chat')).info().room.voice, true);
    })());
    a.sent.length = 0; a.asked.length = 0;
    const cases = [
      ['a plain member', a, { address: HOST + '/c/chat', voice: true }, /Only an owner or an admin may change the room/],
      ['a constellation that is not a room', o, { address: HOST + '/c/garden' }, /is not a room/],
      ['a constellation the host does not hold', o, { address: HOST + '/c/nowhere' }, /has no constellation named nowhere/],
      ['an address that is not one', o, { address: 'nope' }, /address|name/i],
      ['video without voice', o, { address: HOST + '/c/chat', video: true }, /video room carries voice/],
      ['a flag that is not yes or no', o, { address: HOST + '/c/chat', ephemeral: 1 }, /each yes or no/],
      ['a way to join that is not one', o, { address: HOST + '/c/chat', join: 'maybe' }, /whether anyone in the group may join/],
      ['a title with a line break', o, { address: HOST + '/c/chat', look: { title: 'a\nb' } }, /one line/],
      ['a title of 81 characters', o, { address: HOST + '/c/chat', look: { title: 'x'.repeat(81) } }, /at most 80/],
      ['an activity line of 41 characters', o, { address: HOST + '/c/chat', look: { activity: 'x'.repeat(41) } }, /at most 40/],
      ['a look with a field that is not one', o, { address: HOST + '/c/chat', look: { title: 'ok', cover: 'x' } }, /not a look/],
      ['a look that is not an object', o, { address: HOST + '/c/chat', look: 'Chat' }, /not a look/],
      ['pinned that is not yes or no', o, { address: HOST + '/c/chat', look: { pinned: 'yes' } }, /Pinned is yes or no/]
    ];
    o.sent.length = 0; o.asked.length = 0;
    for (const [what, who, args, re] of cases) { const m = await rejected(who.w.roomSet(room(who, args))); ok('refused: ' + what, !!m && re.test(m), m); }
    ok('no question was asked and nothing was sent for any of these', o.asked.length === 0 && o.sent.length === 0 && a.asked.length === 0 && a.sent.length === 0, [o.asked.length, o.sent.length, a.asked.length, a.sent.length]);
    ok('a call with no question to put is refused', /not changed without asking/.test(await rejected(o.w.roomSet({ address: HOST + '/c/chat' }))) && o.sent.length === 0);
    o.answer = false;
    const before = w.get('chat').entries.length;
    ok('a "no" is said in words and nothing is sent', /^Not changed: it was not confirmed\.$/.test(await rejected(o.w.roomSet(room(o, { address: HOST + '/c/chat', voice: true })))) && o.sent.length === 0 && w.get('chat').entries.length === before);
  });

  await section('roomSet: a private room, the look sealed under the room\'s key', async () => {
    const w = world(), o = w.actor(O);
    await o.w.create({ name: 'vault', host: HOST, join: 'invite', sealed: true });
    await o.w.makeRoom(room(o, { parent: HOST + '/c/vault', name: 'vault-chat', join: 'invite' }));
    const cx = w.get('vault-chat').cx;
    o.sent.length = 0; o.order.length = 0; o.asked.length = 0; o.gotBytes.length = 0;
    const out = await o.w.roomSet(room(o, { address: HOST + '/c/vault-chat', voice: true, ephemeral: true, look: { title: 'Hush hush', pinned: true } }));
    const body = o.sent[0].body;
    ok('one room-set is sent, the settings in the clear and the look only as a sealed body', eq(kinds(o), ['room-set']) && eq(Object.keys(body).sort(), ['ephemeral', 'sealed', 'voice']) && body.voice === true && body.ephemeral === true && body.sealed.epoch === 1, body);
    ok('nothing of the look is in what the host is sent', !/Hush|pinned|title/.test(JSON.stringify(body)));
    ok('the question came first, and gives the look for the person to read', eq(o.order, ['ask', 'send:room-set']) && o.asked[0].sealed === true && eq(o.asked[0].look, { title: 'Hush hush', pinned: true }));
    const key = await o.store.get(cx, 1);
    const bytes = await ep.openBody(body.sealed, key, { space: cx, epoch: 1, author: O.did });
    const opened = JSON.parse(new TextDecoder().decode(bytes));
    ok('the sealed body opens with the room\'s key, the room and the person as author, to a room look that the rules accept', eq(opened, { v: 1, kind: 'room-look', title: 'Hush hush', pinned: true }) && CR.openedLookError(opened) === null, opened);
    ok('it does not open for another author or another room', await (async () => {
      let bad = 0;
      for (const ctx of [{ space: cx, epoch: 1, author: A.did }, { space: w.get('vault').cx, epoch: 1, author: O.did }]) { try { await ep.openBody(body.sealed, key, ctx); } catch (e) { bad++; } }
      return bad === 2;
    })());
    const r = await w.read('vault-chat');
    ok('the log read back applies it, with the settings that are on and the place of the look, and the room still takes no post', r.info().disputed.length === 0 && eq(r.info().room, { voice: true, ephemeral: true, look: out.seq }) && r.canPost() === false, r.info());
    ok('both copies of the key that this device read (the check before the question and the one after the answer) were overwritten', o.gotBytes.length === 2 && allZero(o.gotBytes), o.gotBytes.length);
    // saying nothing
    const n0 = o.sent.length;
    await o.w.roomSet(room(o, { address: HOST + '/c/vault-chat' }));
    const empty = o.sent[n0].body, again = await ep.openBody(empty.sealed, key, { space: cx, epoch: 1, author: O.did });
    ok('a sealed room with nothing said still sends a sealed look, with nothing on it, and every setting off', eq(Object.keys(empty), ['sealed']) && eq(JSON.parse(new TextDecoder().decode(again)), { v: 1, kind: 'room-look' }));
    // a "no" reads no key after the check and sends nothing
    o.answer = false; o.gotBytes.length = 0;
    const sentBefore = o.sent.length;
    ok('a "no" sends nothing and the key was read only for the check, then overwritten', /not confirmed/.test(await rejected(o.w.roomSet(room(o, { address: HOST + '/c/vault-chat', look: { title: 'x' } })))) && o.sent.length === sentBefore && o.gotBytes.length === 1 && allZero(o.gotBytes));
    o.answer = true;
    // a device that does not hold the key
    const other = w.actor(O);
    other.asked.length = 0;
    ok('a device that does not hold the room\'s current key is told so, before the question, and sends nothing', /does not hold the room's current key/.test(await rejected(other.w.roomSet(room(other, { address: HOST + '/c/vault-chat', look: { title: 'x' } })))) && other.asked.length === 0 && other.sent.length === 0);
    // people waiting for a key
    await w.add('vault-chat', O, A, 'member');
    o.asked.length = 0;
    const m = await rejected(o.w.roomSet(room(o, { address: HOST + '/c/vault-chat', look: { title: 'x' } })));
    ok('with somebody added since the last key, the key must be renewed first: said before the question, nothing sent', /key must be renewed/.test(m) && o.asked.length === 0, m);
    // a room that has no key yet
    const w2 = world(), p = w2.actor(O);
    await p.w.create({ name: 'vault', host: HOST, join: 'invite', sealed: true });
    p.failOn = 'epoch';
    await p.w.makeRoom(room(p, { parent: HOST + '/c/vault', name: 'vault-chat', join: 'invite' }));
    p.failOn = null; p.sent.length = 0; p.asked.length = 0;
    ok('a private room that has no key yet cannot be given a look: said before the question', /has no key yet/.test(await rejected(p.w.roomSet(room(p, { address: HOST + '/c/vault-chat', look: { title: 'x' } })))) && p.asked.length === 0 && p.sent.length === 0);
  });

  await section('reading a room back: the reader keeps the look unopened, the feed opens it with a key this device holds', async () => {
    const w = world(), o = w.actor(O);
    await o.w.create({ name: 'garden', host: HOST, join: 'open' });
    await o.w.makeRoom(room(o, { parent: HOST + '/c/garden', name: 'chat', join: 'open', voice: true }));
    const view = async (r, store) => FEED.roomView({ reader: r, keys: { get: (sp, n) => store.get(sp, n) }, room: CR, epoch: ep });
    let r = await w.read('chat');
    ok('a room nobody has set a look on has none to give: the reader holds no entry and the view says none, with the settings of its genesis', r.lookEntry() === null && eq(await view(r, o.store), { parent: 'garden', join: 'open', sealed: false, voice: true, video: false, ephemeral: false, look: null, lookState: 'none' }));
    ok('a constellation that is not a room has no view and no look', (await view(await w.read('garden'), o.store)) === null && (await w.read('garden')).lookEntry() === null);
    await o.w.roomSet(room(o, { address: HOST + '/c/chat', voice: true, video: true, join: 'invite', look: { title: 'Chat', activity: 'Jamming', pinned: true } }));
    r = await w.read('chat');
    const e1 = r.lookEntry();
    ok('the reader keeps the entry that holds the look: its number is the one the state names, its author is the person, its body is what was sent', e1.seq === r.info().room.look && e1.author === O.did && eq(e1.body, { voice: true, video: true, join: 'invite', title: 'Chat', activity: 'Jamming', pinned: true }) && typeof e1.receivedAt === 'string', e1);
    ok('what is handed out is a copy: changing it changes nothing in the reader', (() => { e1.body.title = 'changed'; return r.lookEntry().body.title === 'Chat'; })());
    ok('the view of a room that is not private gives the look as it stands in the log, the settings and the way to join', eq(await view(r, o.store), { parent: 'garden', join: 'invite', sealed: false, voice: true, video: true, ephemeral: false, look: { title: 'Chat', activity: 'Jamming', pinned: true }, lookState: 'open' }));
    await o.w.roomSet(room(o, { address: HOST + '/c/chat', look: { title: 'Second' } }));
    r = await w.read('chat');
    ok('the LATEST room-set decides: the new look, the settings off again', eq((await view(r, o.store)).look, { title: 'Second' }) && (await view(r, o.store)).voice === false && r.lookEntry().seq === r.info().room.look && r.lookEntry().seq === w.get('chat').entries.length);
    await o.w.roomSet(room(o, { address: HOST + '/c/chat' }));
    ok('a room-set with no look clears it: open, with nothing on it', (await view(await w.read('chat'), o.store)).lookState === 'open' && eq((await view(await w.read('chat'), o.store)).look, {}));
    ok('a state that names another entry than the one held shows no look (a look is never shown as current when it is not)', await (async () => {
      const real = await w.read('chat'), info = real.info();
      const fake = { info: () => Object.assign({}, info, { room: Object.assign({}, info.room, { look: info.room.look + 1 }) }), lookEntry: () => real.lookEntry() };
      return (await view(fake, o.store)).lookState === 'none';
    })());
    ok('what the reader keeps is its own copy: changing the entries it was given afterwards changes nothing in it', await (async () => {
      const H = w.get('chat'), ents = JSON.parse(JSON.stringify(H.entries)), rr = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 });
      await rr.add(ents, JSON.parse(JSON.stringify(H.bundles)));
      const was = JSON.stringify(rr.lookEntry());
      for (const e of ents) { if (e.msg.hello.type === 'room-set') { e.msg.hello.body.title = 'mutated'; e.msg.hello.body.extra = 1; } }
      return was.indexOf('mutated') < 0 && JSON.stringify(rr.lookEntry()) === was;
    })());
    ok('a stored look the rules would not take is shown as broken, never drawn', await (async () => {
      const real = await w.read('chat'), info = real.info(), en = real.lookEntry();
      en.body.title = 'a\nb';
      const v = await view({ info: () => info, lookEntry: () => en }, o.store);
      return v.lookState === 'broken' && v.look === null && /could not be opened/.test(v.why);
    })());
    // a private room
    const w2 = world(), p = w2.actor(O);
    await p.w.create({ name: 'vault', host: HOST, join: 'invite', sealed: true });
    await p.w.makeRoom(room(p, { parent: HOST + '/c/vault', name: 'vault-chat', join: 'invite' }));
    const cx = w2.get('vault-chat').cx, v2 = async (r2, store, who) => FEED.roomView({ reader: r2, keys: { get: (sp, n) => store.get(sp, n) }, room: CR, epoch: ep });
    ok('a private room with no look yet gives none', (await v2(await w2.read('vault-chat'), p.store)).lookState === 'none');
    await p.w.roomSet(room(p, { address: HOST + '/c/vault-chat', ephemeral: true, look: { title: 'Hush hush', activity: 'Quiet', pinned: true } }));
    const r2 = await w2.read('vault-chat');
    const seen = [], spy = { get: async (sp, n) => { const k = await p.store.get(sp, n); if (k) seen.push(k); return k; } };
    const got = await FEED.roomView({ reader: r2, keys: spy, room: CR, epoch: ep });
    ok('the view of a private room opens the look with the key this device holds, the room and the person who set it as the author', eq(got, { parent: 'vault', join: 'invite', sealed: true, voice: false, video: false, ephemeral: true, look: { title: 'Hush hush', activity: 'Quiet', pinned: true }, lookState: 'open' }), got);
    ok('the key that was held for it was overwritten', seen.length === 1 && allZero(seen));
    ok('what the reader holds of it is sealed: no word of the look is in it', !/Hush|Quiet|pinned/.test(JSON.stringify(r2.lookEntry())));
    const other = w2.actor(O), waits = await v2(r2, other.store);
    ok('a device that does not hold the room\'s key says the look waits for one, in words, with the settings still shown and no look', waits.lookState === 'wait' && waits.look === null && /does not hold/.test(waits.why) && waits.ephemeral === true && /Approve/.test(waits.why), waits);
    const brokenKeys = await FEED.roomView({ reader: r2, keys: { get: async () => { throw new Error('disk gone'); } }, room: CR, epoch: ep });
    ok('a key store that cannot be read says so in words, and is not mistaken for a key that is not held', brokenKeys.lookState === 'wait' && /could not be read/.test(brokenKeys.why), brokenKeys);
    const en = r2.lookEntry(), info2 = r2.info();
    const tamper = async (mut) => { const e2 = JSON.parse(JSON.stringify(en)); mut(e2); return FEED.roomView({ reader: { info: () => info2, lookEntry: () => e2 }, keys: spy, room: CR, epoch: ep }); };
    ok('a look sealed by one person but sent as another\'s does not open: broken, nothing drawn', await (async () => { const v = await tamper((e2) => { e2.author = A.did; }); return v.lookState === 'broken' && v.look === null; })());
    ok('a damaged sealed body does not open: broken', await (async () => { const v = await tamper((e2) => { e2.body.sealed.ct = e2.body.sealed.ct.slice(0, -4) + 'AAAA'; }); return v.lookState === 'broken'; })());
    ok('a sealed body that opens but holds something that is not a look is broken: a title that is too long, a body of another kind, text that is not JSON', await (async () => {
      const key = await p.store.get(cx, 1), res = [];
      for (const plain of [{ v: 1, kind: 'room-look', title: 'x'.repeat(100) }, { v: 1, kind: 'post', title: 'ok' }, { v: 1, kind: 'room-look', cover: 'a' }, 'not json']) {
        const bytes = typeof plain === 'string' ? new TextEncoder().encode(plain) : new TextEncoder().encode(JSON.stringify(plain));
        const sealed = await ep.sealBody(key, { space: cx, epoch: 1, author: O.did }, bytes);
        const v = await tamper((e2) => { e2.body.sealed = sealed; });
        res.push(v.lookState === 'broken' && v.look === null);
      }
      return res.every(Boolean);
    })());
    ok('a sealed body with no epoch is broken without asking for a key', await (async () => { const n0 = seen.length; const v = await tamper((e2) => { delete e2.body.sealed.epoch; }); return v.lookState === 'broken' && seen.length === n0; })());
    ok('every key read in all of this was overwritten', seen.length >= 3 && allZero(seen), seen.length);
    ok('the Node reader of a private room holds nothing but the sealed entry for the look', r2.lookEntry().seq === r2.info().room.look && eq(Object.keys(r2.lookEntry().body).sort(), ['ephemeral', 'sealed']));
  });

  await section('archive: a room taken off the lists and made read-only, and brought back', async () => {
    const w = world(), o = w.actor(O), a = w.actor(A), n = w.actor(N);
    await o.w.create({ name: 'garden', host: HOST, join: 'open' });
    await o.w.makeRoom(room(o, { parent: HOST + '/c/garden', name: 'chat', join: 'open', voice: true }));
    await w.add('chat', O, A, 'member');
    o.sent.length = 0; o.order.length = 0; o.asked.length = 0;
    ok('a room that is not archived cannot be restored: said before the question, nothing sent', /is not archived/.test(await rejected(o.w.archive(room(o, { address: HOST + '/c/chat', archived: false })))) && o.asked.length === 0 && o.sent.length === 0);
    const out = await o.w.archive(room(o, { address: HOST + '/c/chat', archived: true }));
    ok('one room-archive is sent, saying only that it is archived', eq(kinds(o), ['room-archive']) && eq(o.sent[0].body, { archived: true }) && o.sent[0].cx === w.get('chat').cx, o.sent);
    ok('the person was asked first and told what is to be done', eq(o.order, ['ask', 'send:room-archive']) && eq(o.asked[0], { address: HOST + '/c/chat', parent: 'garden', archived: true, sealed: false }), o.asked);
    ok('the answer is the address, what was done, the id and the number of the entry', out.address === HOST + '/c/chat' && out.archived === true && out.seq === w.get('chat').entries.length && typeof out.id === 'string', out);
    const info = (await w.read('chat')).info();
    const vA = await FEED.roomView({ reader: await w.read('chat'), keys: { get: async () => null }, room: CR, epoch: ep });
    ok('the room as the world is shown it says `archived: true` while it is archived', vA && vA.archived === true && vA.state !== 'error', vA);
    ok('the log read back says archived and nothing was disputed', info.archived === true && info.disputed.length === 0, info);
    a.sent.length = 0; a.asked.length = 0; o.sent.length = 0; o.asked.length = 0;
    const cases = [
      ['archiving it again', o, { address: HOST + '/c/chat', archived: true }, /already archived/],
      ['a plain member', a, { address: HOST + '/c/chat', archived: false }, /Only an owner or an admin/],
      ['a constellation that is not a room', o, { address: HOST + '/c/garden', archived: true }, /is not a room/],
      ['a constellation the host does not hold', o, { address: HOST + '/c/nowhere', archived: true }, /has no constellation named nowhere/],
      ['an address that is not one', o, { address: 'nope', archived: true }, /address|name/i],
      ['no word on which of the two', o, { address: HOST + '/c/chat' }, /archive the room or to restore/],
      ['a word that is not yes or no', o, { address: HOST + '/c/chat', archived: 'yes' }, /archive the room or to restore/]
    ];
    for (const [what, who, args, re] of cases) { const m = await rejected(who.w.archive(room(who, args))); ok('refused: ' + what, !!m && re.test(m), m); }
    ok('no question was asked and nothing was sent for any of these', o.asked.length === 0 && o.sent.length === 0 && a.asked.length === 0 && a.sent.length === 0, [o.asked.length, o.sent.length, a.asked.length, a.sent.length]);
    ok('a call with no question to put is refused', /without asking/.test(await rejected(o.w.archive({ address: HOST + '/c/chat', archived: false }))) && o.sent.length === 0);
    ok('the room\'s settings cannot be changed while it is archived: said before the question', /archived/.test(await rejected(o.w.roomSet(room(o, { address: HOST + '/c/chat', voice: true })))) && o.asked.length === 0 && o.sent.length === 0);
    ok('nobody can join it', /archived/.test(await rejected(n.w.join({ address: HOST + '/c/chat' }))) && n.sent.length === 0);
    o.friends[N.did] = { did: N.did, name: 'Nia' };
    ok('nobody can be added to it, said before the question', /archived/.test(await rejected(o.w.invite(room(o, { address: HOST + '/c/chat', did: N.did })))) && o.asked.length === 0 && o.sent.length === 0);
    const hi = { v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] } };
    ok('nothing can be posted to it, said before the question', /archived/.test(await rejected(o.w.post(room(o, { address: HOST + '/c/chat', card: hi })))) && o.asked.length === 0 && o.sent.length === 0);
    o.answer = false;
    const before = w.get('chat').entries.length;
    ok('a "no" to a restore is said in words and nothing is sent', /^Not restored: it was not confirmed\.$/.test(await rejected(o.w.archive(room(o, { address: HOST + '/c/chat', archived: false })))) && o.sent.length === 0 && w.get('chat').entries.length === before);
    o.answer = true;
    const back = await o.w.archive(room(o, { address: HOST + '/c/chat', archived: false }));
    ok('a restore sends one room-archive saying it is not archived', back.archived === false && eq(o.sent[0].body, { archived: false }) && eq(o.asked[o.asked.length - 1], { address: HOST + '/c/chat', parent: 'garden', archived: false, sealed: false }));
    const vB = await FEED.roomView({ reader: await w.read('chat'), keys: { get: async () => null }, room: CR, epoch: ep });
    ok('...and says nothing about it once restored (the field is absent, as for a room that was never archived)', vB && !('archived' in vB), vB);
    ok('the log read back has no `archived` and nothing disputed', (await w.read('chat')).info().archived === undefined && (await w.read('chat')).info().disputed.length === 0);
    ok('the settings can be changed again', (await o.w.roomSet(room(o, { address: HOST + '/c/chat', voice: true }))).seq === w.get('chat').entries.length);
    o.answer = false;
    ok('a "no" to an archive is said in words', /^Not archived: it was not confirmed\.$/.test(await rejected(o.w.archive(room(o, { address: HOST + '/c/chat', archived: true })))));
  });

  await section('archive: a private room is archived with no key read, and the reader still says it is a room read-only', async () => {
    const w = world(), o = w.actor(O);
    await o.w.create({ name: 'vault', host: HOST, join: 'invite', sealed: true });
    await o.w.makeRoom(room(o, { parent: HOST + '/c/vault', name: 'vault-chat', join: 'invite', sealed: true }));
    o.gotBytes.length = 0;
    await o.w.archive(room(o, { address: HOST + '/c/vault-chat', archived: true }));
    ok('the room is archived, and no key was read to do it', (await w.read('vault-chat')).info().archived === true && o.gotBytes.length === 0, o.gotBytes.length);
    ok('...and the shell says nothing can be posted, in its own words, before any question', /archived/.test(await rejected(o.w.signal({ address: HOST + '/c/vault-chat', what: 'started' }))));
    o.asked.length = 0; o.sent.length = 0;
    ok('...and a reaction cannot be kept in it, said before the question', /archived/.test(await rejected(o.w.react(room(o, { address: HOST + '/c/vault-chat', post: 'q'.repeat(43), what: 'star', on: true })))) && o.asked.length === 0 && o.sent.length === 0);
  });

  console.log((failed ? 'FAILED ' : 'ok ') + passed + ' passed, ' + failed + ' failed');
})().catch((e) => { console.error(e); process.exit(1); });
