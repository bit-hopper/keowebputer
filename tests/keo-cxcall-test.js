// The LOGIC of a call in a private constellation (shell/keo-cxcall.js `make(d)`), with every outside thing a stand-in: no browser, no host, no relay. What the wire test
// (tests/keo-cxcall-wire-test.js) cannot see from outside the page is seen here: what happens to the microphone, the keys and the worker on every way a call can end,
// and the two "already in a call" refusals each on its own.
//
// What it shows: the microphone is let go on every way a call ends that the relay client would NOT clean up itself (a ticket the host refuses, a relay that cannot be
// joined, Leave pressed while the ticket is awaited, Leave pressed while the microphone is awaited, the relay's word that the call is over, the connection to it lost);
// every copy of the group's keys the module asked for is overwritten when the join is over, whether it worked or not, and the keys the join was given were really there
// when it was given them; two requests made at the same moment make one call, and a second request made later is refused before the host is asked anything; a call that
// is cancelled in the panel never touches the microphone.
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
  check('the relay\'s own word that the call is over ends it, with the reason it gave', stateOf(r) === 'ended' && /ended by the relay \(removed\)/.test(whyOf(r)) && !r.live(), [stateOf(r), whyOf(r)]);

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

  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
