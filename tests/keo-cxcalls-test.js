// The LOGIC of the watcher that tells a person which calls are going on in the private constellations they are in (shell/keo-cxcalls.js `make(d)`), with every outside
// thing a stand-in: no browser, no host. The reading of the logs and the working out of who is in a call are tested where they live (tests/keo-cxfeed-test.js); this
// file is about what the WATCHER does with what it is told: whose own call is left out, what a dismissal remembers, how often it reads, what a failing host does, and what
// is handed to the world.
// NOT shown: the page's own wiring (the timer is the world's, the session hook), a real host, anything drawn.
// Usage: node tests/keo-cxcalls-test.js [<path of a keo-cxcalls.js to test, default the repository's>]   (the single-breakage run points it at a changed copy)
const path = require('path');
const FILE = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'shell', 'keo-cxcalls.js');
const L = require(FILE);

let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else failed++; console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 600) : '')); }
const tick = () => new Promise((r) => setImmediate(r));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const gate = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };

const ME = 'did:keo:me', OLIVE = 'did:keo:olive', EMMA = 'did:keo:emma';
// groups: what the list holds; table: address -> the people (or an Error) a read of it gives
function rig(over) {
  const r = { t: 1000000, me: ME, mine: null, reads: [], groups: [{ host: 'h.example', name: 'plaza' }, { host: 'h.example', name: 'vault' }], table: {} };
  const d = {
    me: () => r.me,
    list: async () => r.groups,
    calls: async (a) => { r.reads.push(a); await tick(); const t = r.table[a.address]; if (t instanceof Error) throw t; return { address: a.address, people: t || [] }; },
    inCall: () => r.mine,
    now: () => r.t
  };
  Object.assign(d, over || {});
  r.d = d; r.w = L.make(d);
  return r;
}
const person = (did, seq, name) => Object.assign({ did, at: 1, id: 'id' + seq, seq }, name ? { name } : {});

(async () => {
  phase = 'A';
  let r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5, 'olive@h.example'), person(EMMA, 7)];
  check('before any reading nothing is known: an empty list, no time', eq(r.w.current(), { calls: [], checkedAt: null }) || (r.w.current().calls.length === 0));
  await r.w.scan(true);
  let c = r.w.current();
  check('a call somebody else is in is listed with its address, an id, the count and their names', c.calls.length === 1 && c.calls[0].address === 'h.example/c/vault' && c.calls[0].count === 2 && eq(c.calls[0].names, ['olive@h.example', 'Someone']), c);
  check('the id is the number of the latest announcement of the call (so a later one changes it)', c.calls[0].id === '7', c.calls[0]);
  check('what the world is handed holds no DID', !/did:keo/.test(JSON.stringify(c)), c);
  check('a constellation with nobody in a call is not listed', !c.calls.some((x) => x.address === 'h.example/c/plaza'));
  check('every listed constellation was asked about, one at a time, with the time limit', eq(r.reads.map((x) => x.address), ['h.example/c/plaza', 'h.example/c/vault']) && r.reads.every((x) => x.ttlMs === L.CALL_TTL_MS), r.reads);
  c.calls[0].names.push('x'); c.calls.length = 0;
  check('what current() hands out is a copy: changing it changes nothing kept', r.w.current().calls.length === 1 && r.w.current().calls[0].names.length === 2);

  phase = 'B';
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5), person(ME, 6)];
  await r.w.scan(true);
  check('your own announcement is left out: a call with somebody else in it counts only the other', r.w.current().calls.length === 1 && r.w.current().calls[0].count === 1 && r.w.current().calls[0].id === '5', r.w.current());
  r.table['h.example/c/vault'] = [person(ME, 6)];
  await r.w.scan(true);
  check('and a call with only the person in it (even a stale announcement of theirs) is not shown', r.w.current().calls.length === 0);
  r.table['h.example/c/vault'] = [person(ME, 4), person(OLIVE, 5)];
  await r.w.scan(true);
  check('a stale announcement of your own does not hide another person call', r.w.current().calls.length === 1 && r.w.current().calls[0].names.length === 1);
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  r.mine = 'h.example/c/vault';
  await r.w.scan(true);
  check('a call this device is in is not shown to the person either', r.w.current().calls.length === 0);
  r.mine = null;
  check('and it comes back when they have left it', r.w.current().calls.length === 1);

  phase = 'C';
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  await r.w.scan(true);
  const shown = r.w.current().calls[0];
  check('dismissing the call shown hides it', eq(r.w.dismiss({ address: shown.address, id: shown.id }), { dismissed: true }) && r.w.current().calls.length === 0);
  r.table['h.example/c/vault'] = [person(OLIVE, 5), person(EMMA, 9)];
  await r.w.scan(true);
  check('somebody new joining the call afterwards shows it again (its id changed)', r.w.current().calls.length === 1 && r.w.current().calls[0].id === '9');
  check('dismissing an id that is not the one shown does nothing and says so', eq(r.w.dismiss({ address: shown.address, id: '5' }), { dismissed: false }) && r.w.current().calls.length === 1);
  check('dismissing an address the world made up keeps nothing', eq(r.w.dismiss({ address: 'evil.example/c/x', id: '1' }), { dismissed: false }));
  check('dismissing with no arguments does nothing and does not throw', eq(r.w.dismiss(), { dismissed: false }));
  const proto = r.w.dismiss({ address: '__proto__', id: '1' });
  check('a prototype key is not an address', proto.dismissed === false && ({}).__proto__.x === undefined);
  r.w.dismiss({ address: 'h.example/c/vault', id: '9' });
  check('a dismissed call stays hidden through further readings of the same call', (await r.w.scan(true), r.w.current().calls.length === 0));
  r.w.reset();
  r.table['h.example/c/vault'] = [person(OLIVE, 5), person(EMMA, 9)];
  await r.w.scan(true);
  check('after a reset (the session ended) the dismissal is forgotten', r.w.current().calls.length === 1);

  phase = 'D';
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  r.w.current(); await tick(); await tick(); await tick();
  const first = r.reads.length;
  check('asking current() starts a reading in the background', first === 2, r.reads.length);
  check('and the next ask finds what it read', r.w.current().calls.length === 1);
  r.t += L.SCAN_MS - 1000;
  r.w.current(); await tick(); await tick(); await tick();
  check('asking again before SCAN_MS have passed reads nothing more', r.reads.length === first, r.reads.length);
  r.t += 2000;
  r.w.current(); await tick(); await tick(); await tick();
  check('asking after SCAN_MS reads again', r.reads.length === first * 2, r.reads.length);
  const gt = gate();
  r = rig({ list: async () => { await gt.p; return r.groups; } });
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  const p1 = r.w.scan(false), p2 = r.w.scan(true);
  check('two readings asked for at once are one reading', p1 === p2);
  gt.res(); await p1;
  check('and it read each constellation once', r.reads.length === 2, r.reads.length);

  phase = 'E';
  r = rig();
  r.table['h.example/c/plaza'] = new Error('The host could not be reached.');
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  await r.w.scan(true);
  check('a host that fails is skipped for this round and the others are still read', r.w.current().calls.length === 1 && r.reads.length === 2);
  r = rig({ list: async () => { throw new Error('the list is damaged'); } });
  let msg = ''; try { await r.w.scan(true); } catch (e) { msg = e.message; }
  check('a list that cannot be read is an error of the scan, which current() swallows', /damaged/.test(msg) && eq(r.w.current().calls, []));
  r = rig();
  r.groups = []; for (let i = 0; i < L.MAX_WATCH + 12; i++) r.groups.push({ host: 'h.example', name: 'c' + i });
  await r.w.scan(true);
  check('at most MAX_WATCH constellations are read in a round', r.reads.length === L.MAX_WATCH, r.reads.length);
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 1), person('did:keo:a', 2), person('did:keo:b', 3), person('did:keo:c', 4), person('did:keo:d', 5), person('did:keo:e', 6)];
  await r.w.scan(true);
  const many = r.w.current().calls[0];
  check('the count is the number of people, the names are at most four (the rest are counted)', many.count === 6 && many.names.length === L.MAX_NAMES, many);
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5, '')];
  await r.w.scan(true);
  check('an empty name is shown as Someone', eq(r.w.current().calls[0].names, ['Someone']));
  r = rig();
  r.table['h.example/c/vault'] = [{ did: OLIVE, at: 1, id: 'x', seq: 3, name: { evil: 1 } }];
  await r.w.scan(true);
  check('a name that is not text is shown as Someone', eq(r.w.current().calls[0].names, ['Someone']));

  phase = 'F';
  r = rig({ me: () => r.me });
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  await r.w.scan(true);
  r.me = null;
  check('with nobody signed in nothing is listed and nothing is read', eq(r.w.current(), { calls: [], checkedAt: null }));
  let thrown = false; try { r.w.dismiss({ address: 'h.example/c/vault', id: '5' }); } catch (e) { thrown = true; }
  check('and a dismissal is refused', thrown);
  const before = r.reads.length;
  check('a scan with nobody signed in answers null and reads nothing', (await r.w.scan(true)) === null && r.reads.length === before);
  r.me = 'did:keo:somebody-else';
  check('whoever signs in next is not shown what the last person saw', r.w.current().calls.length === 0);
  // the session changes in the middle of a round: its result is thrown away
  r = rig();
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  const gg = gate();
  r.d.calls = async (a) => { r.reads.push(a); await gg.p; return { address: a.address, people: r.table[a.address] || [] }; };
  r.w = L.make(r.d);
  const mid = r.w.scan(true);
  await tick(); r.me = 'did:keo:other'; gg.res();
  check('a reading that finishes after the session changed is thrown away', (await mid) === null && r.w.current().calls.length === 0);
  check('and the next constellation is not read for somebody who is no longer signed in', r.reads.length === 1, r.reads.map((x) => x.address));
  // the same when the change comes during the LAST constellation's reading: the answer is still thrown away
  r = rig(); r.groups = [{ host: 'h.example', name: 'vault' }];
  r.table['h.example/c/vault'] = [person(OLIVE, 5)];
  const g2 = gate();
  r.d.calls = async (a) => { r.reads.push(a); await g2.p; return { address: a.address, people: r.table[a.address] || [] }; };
  r.w = L.make(r.d);
  const last = r.w.scan(true);
  await tick(); r.me = 'did:keo:other'; g2.res();
  check('a reading of the last constellation that finishes after the session changed is thrown away too', (await last) === null && r.w.current().calls.length === 0);

  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
