// The LOGIC of a call in a private constellation (shell/keo-cxcall.js `make(d)`), with every outside thing a stand-in: no browser, no host, no relay. What the wire test
// (tests/keo-cxcall-wire-test.js) cannot see from outside the page is seen here: what happens to the microphone, the keys and the worker on every way a call can end,
// and the two "already in a call" refusals each on its own.
//
// What it shows: the microphone is let go on every way a call ends that the relay client would NOT clean up itself (a ticket the host refuses, a relay that cannot be
// joined, Leave pressed while the ticket is awaited, Leave pressed while the microphone is awaited, the relay's word that the call is over, the connection to it lost);
// every copy of the group's keys the module asked for is overwritten when the join is over, whether it worked or not, and the keys the join was given were really there
// when it was given them; two requests made at the same moment make one call, and a second request made later is refused before the host is asked anything; a call that
// is cancelled in the panel never touches the microphone.
// BEFORE THE CLICK (phase Q): what the card says of the cluster and of who has said they are in the call, worked out from the one read the module already made (no second read),
// the words for how long ago, the names (a name on the constellation's own host drawn short, any other keeping its host, people with no name counted, never listed as "Someone"),
// the person's own announcement left out, names asked once and a failing name lookup harmless, a read that fails or never ends leaving the card without the list in time and the join
// still offered, nothing of it in what the world is told, and two requests at one moment making one call even when the reads in between take time.
// NOT shown: that the real relay client stops tracks itself (it does: that is why a call that has begun sending is cleaned up twice), anything drawn, any real stream.
// Usage: node tests/keo-cxcall-test.js [<path of a keo-cxcall.js to test, default the repository's>]   (the single-breakage run points it at a changed copy)
const path = require('path');
const FILE = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'shell', 'keo-cxcall.js');
const { make } = require(FILE);

let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 600) : '')); }
const tick = () => new Promise((r) => setImmediate(r));
const until = async (f, n) => { for (let i = 0; i < (n || 200); i++) { if (f()) return true; await tick(); } return !!f(); };
const gate = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };

// A set of stand-ins and what they saw.
function rig(over) {
  const r = { reads: 0, tickets: 0, mics: 0, streams: [], calls: [], workers: [], handed: [], given: [], joins: 0, painted: [] };
  const track = () => ({ readyState: 'live', enabled: true, stop() { this.readyState = 'ended'; } });
  const stream = () => { const t = track(); const s = { tracks: [t], getTracks() { return this.tracks; }, getAudioTracks() { return this.tracks; } }; r.streams.push(s); return s; };
  const d = {
    self: async () => ({ did: 'did:keo:me', label: 'Me' }),
    parse: (t) => t === 'bad' ? { ok: false, error: 'That is not an address.' } : { ok: true, host: 'h.example', name: 'vault', address: 'h.example/c/vault' },
    read: async () => {
      r.reads++; await tick();
      return { reader: { info: () => ({ cx: 'cx1', members: { 'did:keo:me': { role: 'member' } }, policy: { sealed: true }, epoch: { n: 2 } }), plan: () => ({ due: false }) }, names: null };
    },
    ticket: async () => { r.tickets++; return { ticket: 'k1.a.b', relay: 'http://localhost:1', expires: Date.now() + 100000 }; },
    keys: {
      epochs: async () => [1, 2],
      get: async (cx, n) => { const b = new Uint8Array(32).fill(n + 10); r.handed.push(b); return b; }
    },
    mic: async () => { r.mics++; return stream(); },
    join: async (o) => {
      r.joins++;
      r.given.push({ epochs: Object.keys(o.e2ee.keys).map(Number).sort(), live: Object.keys(o.e2ee.keys).every((k) => o.e2ee.keys[k].every((x) => x === Number(k) + 10)) });
      const call = { hello: { peer: 'p1' }, state: { peers: new Map() }, handlers: {}, left: 0, on(t, f) { this.handlers[t] = f; }, send: async () => ({}),
        follow() { return { on() {}, stop() {} }; }, leave: async function () { call.left++; } };
      r.calls.push(call); return call;
    },
    worker: () => { const w = { ended: 0, terminate() { this.ended++; } }; r.workers.push(w); return w; },
    play: () => () => {},
    busy: () => null,
    paint: (c) => { r.painted.push(c.state); }
  };
  Object.assign(d, typeof over === 'function' ? over(r) : over || {});
  r.d = d; r.logic = make(d);
  r.live = () => r.streams.some((s) => s.tracks.some((t) => t.readyState !== 'ended'));
  r.zeroed = () => r.handed.length > 0 && r.handed.every((b) => b.every((x) => x === 0));
  return r;
}
const stateOf = (r) => { const s = r.logic.state(); return s && s.state; };
const whyOf = (r) => { const s = r.logic.state(); return s && s.why; };

(async () => {
  // ---- a call that works, and every way it ends -----------------------------------------------------------------------------------------
  phase = 'A';
  let r = rig();
  let s = await r.logic.start({ address: 'x' });
  check('a good request answers "asking" and touches neither the microphone nor the host\'s ticket route', s.state === 'asking' && r.mics === 0 && r.tickets === 0 && r.streams.length === 0, [s, r.mics, r.tickets]);
  await r.logic.act('join');
  check('Join makes the call active: one microphone, one ticket, one join, one worker', stateOf(r) === 'active' && r.mics === 1 && r.tickets === 1 && r.joins === 1 && r.workers.length === 1, [stateOf(r), r.mics, r.tickets, r.joins]);
  check('the join was given the key of every epoch the device holds up to the current one, and those keys held their real bytes at that moment', eq(r.given[0], { epochs: [1, 2], live: true }), r.given);
  check('every copy of a key the module asked the store for is overwritten once the join is over (the ones handed to the join as well as the first check\'s)', r.zeroed(), r.handed.map((b) => b[0]));
  check('while the call is on the microphone is live and the worker has not been stopped', r.live() && r.workers[0].ended === 0);
  await r.logic.act('hang');
  check('Leave ends the call: the relay is left once, the worker stopped, the microphone let go', await until(() => r.workers[0].ended === 1) && stateOf(r) === 'ended' && r.calls[0].left === 1 && !r.live(), [stateOf(r), r.calls[0].left, r.live()]);

  phase = 'B';
  r = rig({ ticket: async () => { throw new Error('The host refused the ticket.'); } });
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  check('a ticket the host will not give ends the call with the host\'s sentence', stateOf(r) === 'ended' && whyOf(r) === 'The host refused the ticket.', [stateOf(r), whyOf(r)]);
  check('the microphone that was already captured is let go (no call exists, so nothing but this module can let it go)', r.streams.length === 1 && !r.live(), r.streams.map((x) => x.tracks.map((t) => t.readyState)));
  check('no key was given out and no relay was joined', r.joins === 0 && r.workers.length === 0, [r.joins, r.workers.length]);

  phase = 'C';
  r = rig({ join: async () => { throw new Error('The relay could not be reached.'); } });
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  check('a relay that cannot be joined ends the call with its sentence', stateOf(r) === 'ended' && whyOf(r) === 'The relay could not be reached.', [stateOf(r), whyOf(r)]);
  check('the microphone is let go and the worker made for the call is stopped', !r.live() && r.workers.length === 1 && await until(() => r.workers[0].ended === 1), [r.live(), r.workers.map((w) => w.ended)]);
  check('the keys that were fetched for the join are overwritten although the join failed', r.zeroed(), r.handed.map((b) => b[0]));

  // ---- Leave while something is awaited ------------------------------------------------------------------------------------------------------
  phase = 'D';
  const tg = gate();
  r = rig({ ticket: async () => { r.tickets++; return tg.p; } });
  await r.logic.start({ address: 'x' });
  const joining = r.logic.act('join');
  await until(() => r.tickets === 1);
  check('while the ticket is awaited the call is "joining" with the microphone captured', stateOf(r) === 'joining' && r.streams.length === 1 && r.live(), [stateOf(r), r.streams.length]);
  await r.logic.act('hang');
  check('Leave in that moment ends the call and lets the microphone go at once, before the ticket comes', stateOf(r) === 'ended' && whyOf(r) === 'You left the call.' && !r.live(), [stateOf(r), r.live()]);
  tg.res({ ticket: 'k1.a.b', relay: 'http://localhost:1', expires: Date.now() + 100000 });
  await joining; await tick();
  check('the ticket arriving afterwards joins nothing and fetches no key for a join', r.joins === 0 && r.workers.length === 0 && stateOf(r) === 'ended', [r.joins, stateOf(r)]);

  phase = 'E';
  const mg = gate();
  r = rig({ mic: () => { r.mics++; return mg.p; } });
  await r.logic.start({ address: 'x' });
  const joining2 = r.logic.act('join');
  await until(() => r.mics === 1);
  await r.logic.act('hang');
  const late = { tracks: [{ readyState: 'live', stop() { this.readyState = 'ended'; } }], getTracks() { return this.tracks; }, getAudioTracks() { return this.tracks; } };
  mg.res(late); await joining2; await tick();
  check('a microphone that is granted AFTER Leave was pressed is let go at once and no ticket is asked for', late.tracks[0].readyState === 'ended' && r.tickets === 0 && stateOf(r) === 'ended', [late.tracks[0].readyState, r.tickets]);

  phase = 'F';
  r = rig();
  await r.logic.start({ address: 'x' });
  await r.logic.act('cancel');
  check('Cancel in the panel ends it with no microphone, no ticket and no join', stateOf(r) === 'ended' && whyOf(r) === 'You did not join.' && r.mics === 0 && r.tickets === 0 && r.joins === 0, [stateOf(r), whyOf(r)]);

  // ---- the relay ends it: its word, and no word ---------------------------------------------------------------------------------------------------
  phase = 'G';
  r = rig();
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  check('the module listens for the word "lost" from the relay', typeof r.calls[0].handlers.lost === 'function', Object.keys(r.calls[0].handlers));
  if (r.calls[0].handlers.lost) r.calls[0].handlers.lost({ reason: 'The connection to the relay broke.' });
  check('a connection to the relay that breaks with no word ends the call and says it was lost', stateOf(r) === 'ended' && /connection to the call was lost/.test(whyOf(r)), [stateOf(r), whyOf(r)]);
  check('and the microphone is let go, the relay left and the worker stopped', !r.live() && await until(() => r.workers[0].ended === 1) && r.calls[0].left === 1, [r.live(), r.calls[0].left]);
  r = rig();
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  check('the module listens for the word "closed" from the relay', typeof r.calls[0].handlers.closed === 'function', Object.keys(r.calls[0].handlers));
  if (r.calls[0].handlers.closed) r.calls[0].handlers.closed({ reason: 'removed' });
  check('the relay\'s word that the person was removed ends the call in plain words (not as a fault of the relay)', stateOf(r) === 'ended' && /no longer a member of .+, so the call was ended for you/.test(whyOf(r)) && !/relay/.test(whyOf(r)) && !r.live(), [stateOf(r), whyOf(r)]);
  r = rig();
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  r.calls[0].handlers.closed({ reason: 'relay-stopping' });
  check('any other word from the relay still ends the call with the reason it gave', stateOf(r) === 'ended' && /ended by the relay \(relay-stopping\)/.test(whyOf(r)) && !r.live(), [stateOf(r), whyOf(r)]);
  r = rig();
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  r.calls[0].handlers.closed(undefined);
  check('a closed with no reason at all still ends the call', stateOf(r) === 'ended' && /ended by the relay\./.test(whyOf(r)) && !r.live(), [stateOf(r), whyOf(r)]);

  // ---- "already in a call": each refusal on its own ------------------------------------------------------------------------------------------------
  phase = 'H';
  r = rig();
  const both = await Promise.allSettled([r.logic.start({ address: 'x' }), r.logic.start({ address: 'x' })]);
  const ok = both.filter((x) => x.status === 'fulfilled'), bad = both.filter((x) => x.status === 'rejected');
  check('two requests made at the same moment make ONE call: one is answered, the other refused in words', ok.length === 1 && bad.length === 1 && /already in a call/.test(bad[0].reason.message), both.map((x) => x.status));
  check('the call that stands is a single one that can be joined', stateOf(r) === 'asking');
  r = rig();
  await r.logic.start({ address: 'x' });
  const readsBefore = r.reads;
  let msg = ''; try { await r.logic.start({ address: 'x' }); } catch (e) { msg = e.message; }
  check('a request made later, while the panel waits, is refused in words', /already in a call/.test(msg), msg);
  check('and it is refused BEFORE the host is asked anything', r.reads === readsBefore, [readsBefore, r.reads]);

  // ---- the others are told (the sealed announcement made when the person joins and when they leave) ----------------------------------------------------
  phase = 'N';
  const sent = [];
  const ann = (extra) => (rg) => Object.assign({ announce: async (a) => { sent.push(a.what + ':' + a.address); } }, extra || {});
  sent.length = 0;
  r = rig(ann());
  await r.logic.start({ address: 'x' });
  check('nothing is announced by asking for a call (the panel waits for a click)', sent.length === 0, sent);
  await r.logic.act('join');
  check('a call that has begun is announced once, as started, with the address the module parsed', await until(() => sent.length === 1) && sent[0] === 'started:h.example/c/vault', sent);
  await r.logic.act('hang');
  check('leaving announces it ended, once', await until(() => sent.length === 2) && sent[1] === 'ended:h.example/c/vault', sent);
  await tick(); await tick();
  check('and nothing more is sent afterwards', sent.length === 2, sent);

  sent.length = 0;
  r = rig(ann());
  await r.logic.start({ address: 'x' });
  await r.logic.act('cancel');
  check('a call cancelled in the panel announces nothing, neither started nor ended', sent.length === 0, sent);

  sent.length = 0;
  r = rig(() => ({ ticket: async () => { throw new Error('The host refused the ticket.'); }, announce: async (a) => { sent.push(a.what); } }));
  await r.logic.start({ address: 'x' }); await r.logic.act('join'); await tick(); await tick();
  check('a call that never began (the ticket refused) announces nothing', sent.length === 0, sent);

  // the announcement is slow, and the person leaves before it is settled: the ended one follows the started one, never goes before it
  sent.length = 0;
  const ag = gate();
  r = rig({ announce: async (a) => { sent.push(a.what + '>'); if (a.what === 'started') await ag.p; sent.push(a.what + '<'); } });
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  await until(() => sent.length === 1);
  await r.logic.act('hang');
  await tick(); await tick();
  check('Leave while the first announcement is still on its way does not send "ended" ahead of it', eq(sent, ['started>']), sent);
  ag.res();
  check('once it is settled the ended one is sent, in that order', await until(() => sent.length === 4) && eq(sent, ['started>', 'started<', 'ended>', 'ended<']), sent);

  // refused announcements: the call goes on and the person is told the others were not
  sent.length = 0;
  r = rig({ announce: async (a) => { sent.push(a.what); throw new Error('People have come or left since the last key was made, so nothing can be announced until it is renewed.'); } });
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  await until(() => sent.length === 1); await tick(); await tick();
  check('a refused announcement does not end the call', stateOf(r) === 'active' && r.live(), [stateOf(r)]);
  await r.logic.act('hang');
  await tick(); await tick(); await tick();
  check('and nothing says "ended" for a call that was never announced', eq(sent, ['started']), sent);

  // a build with no way to announce still has a call
  r = rig();
  await r.logic.start({ address: 'x' }); await r.logic.act('join');
  check('with no announce dependency the call works as before', stateOf(r) === 'active');

  // the session ends in the middle of a call: the leave is attempted, its failure is not an error
  sent.length = 0;
  r = rig({ announce: async (a) => { sent.push(a.what); if (a.what === 'ended') throw new Error('Sign in first.'); } });
  await r.logic.start({ address: 'x' }); await r.logic.act('join'); await until(() => sent.length === 1);
  let threw = false; try { r.logic.reset(); await tick(); await tick(); await tick(); } catch (e) { threw = true; }
  check('a session that ends during a call tries to announce the leave and its refusal raises nothing', !threw && eq(sent, ['started', 'ended']), [threw, sent]);

  // ---- while the call is on: somebody removed, a new key, the passkey (slice 1 of the removal cut-off) -----------------------------------------------------
  phase = 'P';
  // A constellation that changes under the call. w.members, w.epoch, w.due ('remove' | 'add' | false), w.held (the epochs this device holds), w.fail (the host does not answer).
  const world = (x) => Object.assign({ members: { 'did:keo:me': { role: 'member' }, 'did:keo:ann': { role: 'owner' } }, epoch: 2, due: false, held: new Set([1, 2]), fail: false, reads: 0 }, x || {});
  const rg = (w, extra) => (r) => Object.assign({
    read: async () => {
      w.reads++; await tick(); if (w.fail) throw new Error('The host did not answer.');
      return { reader: { info: () => ({ cx: 'cx1', members: w.members, policy: { sealed: true }, epoch: { n: w.epoch } }), plan: () => w.due ? { due: true, reason: w.due } : { due: false } }, names: null };
    },
    keys: {
      epochs: async () => [...w.held].sort((a, b) => a - b),
      get: async (cx, n) => { if (!w.held.has(n)) return null; const b = new Uint8Array(32).fill(n + 10); r.handed.push(b); return b; }
    },
    every: (fn, ms) => { r.every = { fn, ms, stopped: 0 }; return () => { r.every.stopped++; }; },
    paint: (c) => { r.painted.push(c.state); r.lastC = c; },
    join: async (o) => {
      r.joins++;
      const call = { hello: { peer: 'p1' }, state: { peers: new Map() }, handlers: {}, left: 0, keysGiven: [], on(t, f) { this.handlers[t] = f; }, send: async () => ({}),
        follow() { return { on() {}, stop() {} }; }, leave: async function () { call.left++; },
        setKeys: async function (a) { if (r.setKeysFails) throw new Error('The worker did not answer.'); call.keysGiven.push({ epoch: a.epoch, epochs: Object.keys(a.keys).map(Number).sort(), live: Object.keys(a.keys).every((k) => a.keys[k].every((v) => v === Number(k) + 10)) }); } };
      r.calls.push(call); return call;
    }
  }, extra || {});
  const joined = async (w, extra) => { const x = rig(rg(w, extra)); await x.logic.start({ address: 'x' }); await x.logic.act('join'); return x; };

  let w = world();
  r = await joined(w);
  check('a call that is on is watched: the timer is set once at 15 seconds and nothing is read until it fires', r.every && r.every.ms === 15000 && w.reads === 1, [r.every && r.every.ms, w.reads]);
  await r.logic.check();
  check('a look at an unchanged constellation changes nothing (still active, no key given to the call, no warning, no button)', stateOf(r) === 'active' && r.calls[0].keysGiven.length === 0 && !r.lastC.keyDue && !r.lastC.needsKey && w.reads === 2, [stateOf(r), r.calls[0].keysGiven]);
  await Promise.all([r.logic.check(), r.logic.check(), r.logic.check()]);
  check('three looks at the same moment read the host once', w.reads === 3, w.reads);
  await r.logic.act('hang');
  check('Leave stops the timer', r.every.stopped === 1 && await until(() => r.workers[0].ended === 1), r.every.stopped);
  const readsAfter = w.reads; await r.logic.check();
  check('a look after the call is over reads nothing', w.reads === readsAfter, [w.reads, readsAfter]);

  // the relay ends it / the connection is lost: the timer stops as well
  r = await joined(world()); r.calls[0].handlers.lost({}); await tick();
  check('a lost connection also stops the timer', stateOf(r) === 'ended' && r.every.stopped === 1, [stateOf(r), r.every.stopped]);
  r = await joined(world()); r.logic.reset();
  check('a session that ends stops the timer', r.every.stopped === 1, r.every.stopped);

  // this person is no longer a member
  w = world(); r = await joined(w);
  delete w.members['did:keo:me']; await r.logic.check();
  check('a person who is no longer a member is dropped from the call, with the reason in words', stateOf(r) === 'ended' && /no longer a member of h\.example\/c\/vault/.test(whyOf(r) || ''), [stateOf(r), whyOf(r)]);
  check('and the microphone is let go, the relay left once, the worker stopped and the timer stopped', !r.live() && r.calls[0].left === 1 && await until(() => r.workers[0].ended === 1) && r.every.stopped === 1, [r.live(), r.calls[0].left, r.every.stopped]);
  check('every copy of a key that was asked for is overwritten', r.zeroed());

  // somebody else was removed: the key is due
  w = world(); r = await joined(w); w.due = 'remove'; await r.logic.check();
  check('somebody removed and the key not renewed: the call goes on', stateOf(r) === 'active' && r.live(), stateOf(r));
  check('the panel is told the key is due, and that a member who is not an owner or an admin cannot renew it', r.lastC.keyDue && r.lastC.keyDue.mine === false, r.lastC.keyDue);
  let asked = 0;
  w.due = false; r = await joined(w, { renew: async () => { asked++; } }); w.due = 'remove'; await r.logic.check();
  await r.logic.act('renew');
  check('a member who is not an owner or an admin cannot make the renew question appear', asked === 0, asked);

  // people added: a key is due but nobody left, nothing to warn about
  w = world(); r = await joined(w); w.due = 'add'; await r.logic.check();
  check('a key due only because people were added is no warning', !r.lastC.keyDue, r.lastC.keyDue);

  // the owner renews: the question is asked once, and the new key goes to the running call
  w = world({ members: { 'did:keo:me': { role: 'owner' }, 'did:keo:bob': { role: 'member' } } });
  let renews = [], gateR = gate();
  r = await joined(w, { renew: async (a) => { renews.push(a.address); await gateR.p; w.epoch = 3; w.due = false; w.held.add(3); } });
  w.due = 'remove'; await r.logic.check();
  check('for an owner the panel offers to renew', r.lastC.keyDue && r.lastC.keyDue.mine === true, r.lastC.keyDue);
  const a1 = r.logic.act('renew'); const a2 = r.logic.act('renew'); await tick();
  check('Renew asks the shell once, with the address the module parsed, however often it is pressed', eq(renews, ['h.example/c/vault']), renews);
  gateR.res(); await a1; await a2;
  check('once the key is made the running call is given every key it holds up to the new one, those keys held their real bytes, and the epoch it seals under is the new one',
    r.calls[0].keysGiven.length === 1 && r.calls[0].keysGiven[0].epoch === 3 && eq(r.calls[0].keysGiven[0].epochs, [1, 2, 3]) && r.calls[0].keysGiven[0].live, r.calls[0].keysGiven);
  check('the warning is gone, the call is the same call, and every copy of a key asked for is overwritten', !r.lastC.keyDue && stateOf(r) === 'active' && r.joins === 1 && r.zeroed(), [r.lastC.keyDue, stateOf(r), r.joins]);
  await r.logic.check();
  check('a later look at the same epoch gives the call nothing more', r.calls[0].keysGiven.length === 1, r.calls[0].keysGiven.length);

  // a renew that is refused: said, and the call goes on
  w = world({ members: { 'did:keo:me': { role: 'admin' } } });
  r = await joined(w, { renew: async () => { throw new Error('Not given: it was not confirmed.'); } });
  w.due = 'remove'; await r.logic.check(); await r.logic.act('renew');
  check('a renew that was not confirmed is said in the shell\'s words and the call goes on', stateOf(r) === 'active' && r.lastC.keyNote === 'Not given: it was not confirmed.' && r.lastC.busyKey === null, [stateOf(r), r.lastC.keyNote, r.lastC.busyKey]);

  // a newer key this device already holds, or can work out without the passkey (people added)
  w = world(); r = await joined(w, { catchUp: async () => { w.held.add(3); return { approve: false }; }, approve: async () => { asked++; } });
  asked = 0; w.epoch = 3; await r.logic.check();
  check('a newer key that can be worked out is given to the call without asking anything', r.calls[0].keysGiven.length === 1 && r.calls[0].keysGiven[0].epoch === 3 && asked === 0 && !r.lastC.needsKey, [r.calls[0].keysGiven, asked]);

  // a newer key that waits for the passkey: offered, not forced; the person's click opens it and the call is given it
  w = world(); let approves = 0;
  r = await joined(w, { catchUp: async () => ({ approve: true }), approve: async () => { approves++; w.held.add(3); } });
  w.epoch = 3; await r.logic.check();
  check('a key that waits for the passkey is offered, not asked for, and the call is not given it yet', r.lastC.needsKey === 3 && approves === 0 && r.calls[0].keysGiven.length === 0 && stateOf(r) === 'active', [r.lastC.needsKey, approves]);
  await r.logic.act('approve');
  check('Approve asks the shell once and the call is then given the key', approves === 1 && r.calls[0].keysGiven.length === 1 && r.calls[0].keysGiven[0].epoch === 3 && !r.lastC.needsKey, [approves, r.calls[0].keysGiven, r.lastC.needsKey]);
  await r.logic.act('approve');
  check('Approve with nothing waiting asks nothing', approves === 1, approves);

  // an approval that is cancelled
  w = world(); r = await joined(w, { catchUp: async () => ({ approve: true }), approve: async () => { throw new Error('Not opened: it was not confirmed.'); } });
  w.epoch = 3; await r.logic.check(); await r.logic.act('approve');
  check('an approval that was not confirmed is said, the key is still offered, the call goes on', r.lastC.keyNote === 'Not opened: it was not confirmed.' && r.lastC.needsKey === 3 && stateOf(r) === 'active', [r.lastC.keyNote, r.lastC.needsKey]);

  // the host does not answer: nothing happens, and the next look recovers
  w = world(); r = await joined(w); w.fail = true; w.epoch = 3; w.held.add(3);
  let threw2 = false; try { await r.logic.check(); } catch (e) { threw2 = true; }
  check('a host that does not answer neither ends the call nor throws', !threw2 && stateOf(r) === 'active' && r.calls[0].keysGiven.length === 0, [threw2, stateOf(r)]);
  w.fail = false; await r.logic.check();
  check('and the next look gives the call the key', r.calls[0].keysGiven.length === 1 && r.calls[0].keysGiven[0].epoch === 3, r.calls[0].keysGiven);

  // the call's worker refuses the keys: said, the call goes on, nothing is left unwiped
  w = world(); r = await joined(w); r.setKeysFails = true; w.epoch = 3; w.held.add(3); await r.logic.check();
  check('keys the worker refuses are said in the note, the call goes on, and the copies are overwritten', stateOf(r) === 'active' && /could not be given to the call/.test(r.lastC.keyNote || '') && r.zeroed(), [stateOf(r), r.lastC.keyNote]);

  // an older stand-in with no timer, no catch-up and no questions still has a call
  r = rig(); await r.logic.start({ address: 'x' }); await r.logic.act('join');
  check('with no timer dependency the call has no watcher and still works', stateOf(r) === 'active' && !r.every);

  // an archived room has no calls: refused in words before any microphone, ticket or key, whatever else is true of it; an archived constellation that is not a room is not a thing
  phase = 'R';
  const roomRig = (extra) => rig({ read: async () => ({ reader: { info: () => Object.assign({ cx: 'cx1', parent: 'plaza', room: { voice: true }, members: { 'did:keo:me': { role: 'member' } }, policy: { sealed: true }, epoch: { n: 2 } }, extra), plan: () => ({ due: false }) }, names: null }) });
  r = roomRig({ archived: true });
  let said = null; try { await r.logic.start({ address: 'x' }); } catch (e) { said = e && e.message; }
  check('a call in an archived room is refused in words with no microphone, ticket or key asked for', /This room is archived, so it has no calls\. An owner or an admin can restore it\./.test(said || '') && r.mics === 0 && r.tickets === 0 && r.handed.length === 0 && !r.logic.state(), [said, r.mics, r.tickets, r.handed.length]);
  r = roomRig({});
  s = await r.logic.start({ address: 'x' });
  check('the same room, not archived, is asked for the call as before (the refusal is the archive\'s)', s.state === 'asking', s);

  // ---- BEFORE THE CLICK: what the card says of the cluster and of who is in the call --------------------------------------------------------------------
  phase = 'Q';
  const L = require(FILE);
  const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
  check('"started" says less than a minute, minutes and hours as a person would, never an exact time', L.startedText(0, 30 * SEC) === 'Started less than a minute ago' && L.startedText(0, 60 * SEC) === 'Started about 1 minute ago' && L.startedText(0, 12 * MIN + 20 * SEC) === 'Started about 12 minutes ago' && L.startedText(0, 59 * MIN + 40 * SEC) === 'Started about 1 hour ago' && L.startedText(0, 2 * HOUR) === 'Started about 2 hours ago', [L.startedText(0, 30 * SEC), L.startedText(0, 12 * MIN), L.startedText(0, 2 * HOUR)]);
  check('a start time in the future (a host clock ahead) reads as just now, and an unknown time says nothing', L.startedText(5 * MIN, 0) === 'Started less than a minute ago' && L.startedText(NaN, 1) === '' && L.startedText(undefined, 1) === '' && L.startedText(1, undefined) === '');
  check('a name on the constellation\'s own host is drawn short, in any capitals; a name from another host keeps its host', L.shortName('olive@H.example', 'h.example') === 'olive' && L.shortName('mika@other.example', 'h.example') === 'mika@other.example' && L.shortName('olive', 'h.example') === 'olive' && L.shortName('', 'h.example') === null && L.shortName(null, 'h.example') === null);
  const sayWho = (ppl) => L.whoLine(ppl, 'h.example').map((x) => (x.bold ? '*' + x.text + '*' : x.text)).join('');
  const P = (n, name) => ({ did: 'did:keo:p' + n, at: 1, name: name || null });
  check('nobody gives no sentence', eq(L.whoLine([], 'h.example'), []) && eq(L.whoLine(undefined, 'h.example'), []) && eq(L.whoLine(null, 'h.example'), []));
  check('one named person: "olive is in the call"', sayWho([P(1, 'olive@h.example')]) === '*olive* is in the call', sayWho([P(1, 'olive@h.example')]));
  check('two and three named people are listed in full', sayWho([P(1, 'olive@h.example'), P(2, 'emma@h.example')]) === '*olive* and *emma* are in the call' && sayWho([P(1, 'olive@h.example'), P(2, 'emma@h.example'), P(3, 'mika@other.example')]) === '*olive*, *emma* and *mika@other.example* are in the call');
  check('more than three: two names and a count of the others', sayWho([1, 2, 3, 4, 5, 6, 7].map((i) => P(i, 'n' + i + '@h.example'))) === '*n1*, *n2* and 5 others are in the call' && sayWho([1, 2, 3, 4].map((i) => P(i, 'n' + i + '@h.example'))) === '*n1*, *n2* and 2 others are in the call');
  check('people with no name are counted and never listed as "Someone"', sayWho([P(1), P(2), P(3)]) === '3 people are in the call' && sayWho([P(1)]) === 'Somebody is in the call' && !/Someone/.test(sayWho([P(1), P(2)])), sayWho([P(1), P(2)]));
  check('a mix keeps the names it has and counts the rest', sayWho([P(1, 'olive@h.example'), P(2), P(3)]) === '*olive* and 2 others are in the call' && sayWho([P(1, 'olive@h.example'), P(2, 'emma@h.example'), P(3)]) === '*olive*, *emma* and 1 other are in the call', [sayWho([P(1, 'olive@h.example'), P(2), P(3)]), sayWho([P(1, 'olive@h.example'), P(2, 'emma@h.example'), P(3)])]);

  const roomInfo = (over) => Object.assign({ cx: 'cx1', parent: 'plaza', room: { voice: true }, members: { 'did:keo:me': { role: 'member' }, 'did:keo:p1': { role: 'member' }, 'did:keo:p2': { role: 'member' } }, policy: { sealed: true }, epoch: { n: 2 } }, over || {});
  let pr = L.primeOf({ name: 'club', host: 'h.example', info: roomInfo() }, { look: { title: 'Game Club', activity: 'Friday co-op' }, people: [{ did: 'did:keo:p1', at: 5 * MIN }, { did: 'did:keo:p2', at: 2 * MIN }] });
  check('a cluster\'s card has the owner\'s title and activity, the real name and host beside them, and the earliest announcement as the start', pr.kind === 'cluster' && pr.title === 'Game Club' && pr.activity === 'Friday co-op' && pr.where === 'club \u00b7 cluster of plaza \u00b7 h.example' && pr.startedAt === 2 * MIN && pr.members === 3 && pr.people.length === 2, pr);
  pr = L.primeOf({ name: 'club', host: 'h.example', info: roomInfo() }, { look: null, people: [] });
  check('with no look the card falls back to the cluster\'s own name, with no activity line and the name not repeated', pr.title === 'club' && pr.activity === '' && pr.where === 'cluster of plaza \u00b7 h.example' && pr.startedAt === null, pr);
  pr = L.primeOf({ name: 'club', host: 'h.example', info: roomInfo() }, { look: { title: '', activity: 7 }, people: [] });
  const pr2 = L.primeOf({ name: 'club', host: 'h.example', info: roomInfo() }, { look: { title: 42, activity: ['x'] }, people: [] });
  check('a look whose fields are not text is read as none', pr.title === 'club' && pr.activity === '' && pr2.title === 'club' && pr2.activity === '', [pr, pr2]);
  pr = L.primeOf({ name: 'vault', host: 'h.example', info: roomInfo({ parent: undefined, room: undefined }) }, { look: { title: 'a title nobody set for a constellation' }, people: [] });
  check('a constellation that is not a room is "constellation", has no chat chip to draw (kind), and no video', pr.kind === 'constellation' && pr.where === 'constellation \u00b7 h.example' && pr.noChat === false && pr.video === false, pr);
  pr = L.primeOf({ name: 'film', host: 'h.example', info: roomInfo({ room: { voice: true, video: true, ephemeral: true } }) }, { people: [] });
  check('a cluster with video says so, and one that keeps no chat says so', pr.video === true && pr.noChat === true, pr);
  check('"not asked", "could not be read" and "nobody" are three different things', L.primeOf({ name: 'a', host: 'h', info: roomInfo() }, undefined).people === undefined && L.primeOf({ name: 'a', host: 'h', info: roomInfo() }, null).people === null && eq(L.primeOf({ name: 'a', host: 'h', info: roomInfo() }, { people: [] }).people, []));

  // the module itself: one read, then the card's facts
  const readWith = (r, over) => async () => {
    r.reads++; await tick();
    return { reader: { info: () => roomInfo(over && over.info), plan: () => ({ due: false }) }, names: over && over.names };
  };
  const primeRig = (calls, over) => {
    over = over || {};
    return rig((r) => Object.assign({
      read: readWith(r, over),
      prime: async (a) => { r.primed = (r.primed || []).concat([a]); if (over.primeFails) throw new Error('boom'); if (over.primeHangs) return new Promise(() => {}); return { look: over.look === undefined ? { title: 'Game Club', activity: 'Friday co-op' } : over.look, calls: calls }; },
      paint: (c) => { r.lastC = c; r.painted.push(c.state); }
    }, over.d || {}));
  };
  let pq = primeRig([{ did: 'did:keo:p1', at: 10 * MIN }, { did: 'did:keo:me', at: 11 * MIN }, { did: 'did:keo:p2', at: 5 * MIN }], { names: async (dids) => { pq.asked = (pq.asked || []).concat([dids]); return { names: { 'did:keo:p1': 'olive@h.example', 'did:keo:p2': 'mika@other.example' } }; } });
  s = await pq.logic.start({ address: 'x' });
  check('with a way to ask, the card is made from the ONE read the call already made: one read, the module asked once with the reader, the person and the group', s.state === 'asking' && pq.reads === 1 && pq.primed.length === 1 && pq.primed[0].me === 'did:keo:me' && pq.primed[0].cx === 'cx1' && typeof pq.primed[0].reader.info === 'function', [pq.reads, pq.primed && pq.primed.length]);
  check('the person\'s own announcement is left out and the others come in the order given, with the names the host gave', eq(pq.lastC.prime.people.map((x) => [x.did, x.name]), [['did:keo:p1', 'olive@h.example'], ['did:keo:p2', 'mika@other.example']]), pq.lastC.prime.people);
  check('names are asked once, for the others only', pq.asked.length === 1 && eq(pq.asked[0], ['did:keo:p1', 'did:keo:p2']), pq.asked);
  check('the card has the owner\'s title and the earliest start of the others', pq.lastC.prime.title === 'Game Club' && pq.lastC.prime.startedAt === 5 * MIN, pq.lastC.prime);
  check('nothing of it goes to the world: the state holds no identity, title or start time', !/did:keo|Game Club|Friday|olive|mika/.test(JSON.stringify(pq.logic.state())), pq.logic.state());
  check('and the microphone and the ticket were not touched by making the card', pq.mics === 0 && pq.tickets === 0 && pq.streams.length === 0);

  pq = primeRig([], { names: async () => { throw new Error('no names'); } });
  s = await pq.logic.start({ address: 'x' });
  check('nobody in the call is an empty list', eq(pq.lastC.prime.people, []) && s.state === 'asking');

  pq = primeRig([{ did: 'did:keo:p1', at: 1 }], { names: async () => { throw new Error('the host is down'); } });
  s = await pq.logic.start({ address: 'x' });
  check('a failing name lookup changes nothing but the names: the person is still listed, unnamed', s.state === 'asking' && Array.isArray(pq.lastC.prime.people) && pq.lastC.prime.people.length === 1 && pq.lastC.prime.people[0].name === null, pq.lastC.prime.people);

  pq = primeRig([{ did: 'did:keo:p1', at: 1 }], { names: async () => ({ names: { 'did:keo:p1': 12345 } }) });
  s = await pq.logic.start({ address: 'x' });
  check('a name that is not text is not used', Array.isArray(pq.lastC.prime.people) && pq.lastC.prime.people.length === 1 && pq.lastC.prime.people[0].name === null, pq.lastC.prime.people);

  pq = primeRig([], { primeFails: true });
  let primeThrew = null; s = null; try { s = await pq.logic.start({ address: 'x' }); } catch (e) { primeThrew = e && e.message; }
  check('a read that fails leaves the card without the list ("could not be read": null) and the join is still offered', !primeThrew && s && s.state === 'asking' && pq.lastC && pq.lastC.prime.people === null && pq.lastC.prime.title === 'vault', [primeThrew, pq.lastC && pq.lastC.prime]);
  await pq.logic.act('join');
  check('and the call can still be joined from it', stateOf(pq) === 'active' && pq.joins === 1, stateOf(pq));

  const t0 = Date.now();
  pq = primeRig([], { primeHangs: true, d: { primeMs: 40 } });
  let wd; const raced = await Promise.race([pq.logic.start({ address: 'x' }), new Promise((res) => { wd = setTimeout(() => res('no answer in 4 s'), 4000); })]); clearTimeout(wd);
  check('a read that never ends is given up after the time limit, the card says it could not be read, and the answer is not held for ever', raced !== 'no answer in 4 s' && raced.state === 'asking' && pq.lastC.prime.people === null && Date.now() - t0 < 3000, [raced, Date.now() - t0]);

  pq = rig({ paint: (c) => { pq.lastC = c; } });
  s = await pq.logic.start({ address: 'x' });
  check('with no way to ask the card is the name and host only: nothing is said about people, neither a list nor a failure', s.state === 'asking' && pq.lastC.prime.people === undefined && pq.lastC.prime.title === 'vault', pq.lastC.prime);

  pq = primeRig([{ did: 'did:keo:p1', at: 1 }], { look: null });
  await pq.logic.start({ address: 'x' });
  check('a room with no look shows its own name', pq.lastC.prime.title === 'vault', pq.lastC.prime.title);

  // two requests at one moment make one call even though the reads between the checks and the call take time
  const hold = gate();
  const raceRig = rig({ keys: { epochs: async () => [1, 2], get: async () => { await hold.p; return new Uint8Array(32).fill(12); } } });
  const pair = Promise.allSettled([raceRig.logic.start({ address: 'x' }), raceRig.logic.start({ address: 'x' })]);
  await tick(); await tick(); await tick();
  hold.res();
  const two = await pair, won = two.filter((x) => x.status === 'fulfilled'), lost = two.filter((x) => x.status === 'rejected');
  check('two requests that are both waiting for the key at the same moment still make ONE call: the second is refused in words', won.length === 1 && lost.length === 1 && /already in a call/.test(lost[0].reason.message), two.map((x) => x.status));

  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
