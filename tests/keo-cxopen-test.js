// Node test for keo-cxopen.js (which group keys a device still lacks, and fetching and opening them at sign-in): no browser, no authenticator. Everything but
// the host is the real thing: the reader of a host's log (keo-cxlog.js) over a SCRIPTED host that signs receipts (tests/cxlog-fixtures.js), the group key library
// (keo-epoch.js, which opens the copies) and the group key store (keo-epochkeys.js over its in-memory disk). The `open` function the shell's identity code
// hands in is written here the way keo-identity.js writes it (openEpoch, then the store's `put`, then the key overwritten), over the person's real secret.
// Four people take the same constellation from nothing: one in it all along, one taken out, one who came in later, one who came in last.
// Usage: node keo-cxopen-test.js
const fs = require('fs');
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cl = sh('keo-cxlog.js'), cx = sh('keo-cxopen.js'), ek = sh('keo-epochkeys.js');
const F = require('./cxlog-fixtures.js');
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const same = (a, b) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));
const HOST = 'tinylil.world', ORIGIN = 'https://tinylil.world', MIN = 60000, HOUR = 60 * MIN;
const START = Date.now() - HOUR;

(async () => {
  const hostKey = await F.newHostKey();
  const people = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'event'], ['B', 'two'], ['C', 'inception'], ['D', 'inception'], ['X', 'none']]) people[n] = await F.makePerson(k);
  const { O, A, B, C, D, X } = people;
  const certs = {};
  for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: ORIGIN, now: START - 5 * MIN });
  const newHost = (name) => new F.Host({ host: HOST, origin: ORIGIN, key: hostKey, start: START, name: name || 'garden' });
  const take = (h, P, type, body, o) => h.take(P, certs[P.did], type, body, o);
  const sealTo = (list) => list.slice().sort().map((d) => { const p = Object.values(people).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });

  // ---- the constellation: 1 create (O, A, B), 2 add C, 3 remove B (O, A, C), 4 add D
  const S = {};
  await section('(setup) a private constellation with four key changes, made by the real library', async () => {
    const h = newHost('garden'); S.h = h;
    await take(h, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did });
    const m1 = await ep.makeEpoch({ space: h.cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did, B.did]) });
    const e1 = await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    await take(h, O, 'member-add', { did: C.did });
    const m2 = await ep.makeEpoch({ space: h.cx, epoch: 2, prev: e1.id, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([C.did]) });
    const e2 = await take(h, O, 'epoch', m2.body, { copies: m2.copies });
    await take(h, O, 'member-remove', { did: B.did });
    const m3 = await ep.makeEpoch({ space: h.cx, epoch: 3, prev: e2.id, reason: 'remove', history: false, recipients: sealTo([O.did, A.did, C.did]) });
    const e3 = await take(h, O, 'epoch', m3.body, { copies: m3.copies });
    await take(h, O, 'member-add', { did: D.did });
    const m4 = await ep.makeEpoch({ space: h.cx, epoch: 4, prev: e3.id, reason: 'add', history: false, previousKey: m3.key, recipients: sealTo([D.did]) });
    await take(h, O, 'epoch', m4.body, { copies: m4.copies });
    S.keys = { 1: m1.key, 2: m2.key, 3: m3.key, 4: m4.key };
    ok('the host holds 10 entries and the reducer reads four key changes with reasons create, add, remove, add', h.entries.length === 10 && (await cl.read({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, name: 'garden', get: h.get() })).reader.epochs().length === 4);
  });
  if (!S.keys) { console.log(failed + ' FAILED, setup failed'); return; }

  // ---- what the shell's pieces look like to the orchestrator, built from the real ones
  // a person's device: their key store (in-memory disk), their secret, and the calls the sign-in step makes
  const device = async (P, o) => {
    o = o || {};
    const store = o.store || ek.create({ backend: ek.memoryBackend(), key: await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), did: P.did });
    const log = { copyAsked: [], opened: [], wiped: 0, reachAsked: [] };
    const mkGet = (h, edit) => { const g = h.get(edit); return async (u) => { const m = /\/epoch\/(\d+)\/copy\//.exec(u); if (m) log.copyAsked.push(+m[1]); return g(u); }; };
    const secret = o.secret || P.secret;
    const dev = {
      store, log,
      did: P.did,
      read: async (g) => {
        const h = (o.hosts || { garden: S.h })[g.name];
        if (!h) throw Object.assign(new Error('That host has no constellation of that name.'), { notFound: true });
        const get = mkGet(h, o.edit);
        const r = await cl.read({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, name: g.name, get });
        if (!r.ok) throw Object.assign(new Error(r.error), { notFound: !!r.notFound });
        return { reader: r.reader, copy: async (n) => { const f = await cl.fetchCopy({ origin: ORIGIN, name: g.name, get, reader: r.reader, epoch: n, did: P.did }); if (!f.ok) throw Object.assign(new Error(f.error), { notFound: !!f.notFound, notSealed: !!f.notSealed }); return { download: f.download }; } };
      },
      held: (space) => store.epochs(space),
      reach: (space, n, reasons) => { log.reachAsked.push(n); return store.reach(space, n, reasons); },
      // keo-identity.js's own `open`, written again here: openEpoch with the secret, then the store, then the key overwritten
      open: async (item) => {
        const r = await ep.openEpoch(item.body, { accountSecretKey: secret, did: P.did, state: P.state }, { sealedTo: item.sealedTo, download: item.download });
        try { await store.put(item.space, item.epoch, r.key); log.opened.push(item.epoch); } finally { r.key.fill(0); log.wiped++; }
        return { how: r.how };
      },
      live: () => true
    };
    return dev;
  };
  const go = (dev, o) => cx.run(Object.assign({ did: dev.did, groups: [{ host: HOST, name: 'garden' }], read: dev.read, held: dev.held, reach: dev.reach, open: dev.open, live: dev.live }, o || {}));
  const states = (rep, gi) => (rep.groups[gi || 0].epochs).map((e) => e.state);
  const heldBy = async (dev) => dev.store.epochs(S.h.cx);
  const keyIs = async (dev, n) => same(await dev.store.get(S.h.cx, n), S.keys[n]);

  await section('A, in it all along, from nothing', async () => {
    const dev = await device(A); const rep = await go(dev);
    ok('the four key changes: a copy, a step, a copy, a step', eq(states(rep), ['opened', 'reached', 'opened', 'reached']) && rep.stopped === false && rep.groups[0].state === 'ok', rep);
    ok('the device holds all four keys and each is the one the key change made', eq(await heldBy(dev), [1, 2, 3, 4]) && (await keyIs(dev, 1)) && (await keyIs(dev, 2)) && (await keyIs(dev, 3)) && (await keyIs(dev, 4)));
    ok('only the two key changes made for A had a copy asked for (the host was not asked for the steps)', eq(dev.log.copyAsked, [1, 3]) && eq(dev.log.opened, [1, 3]));
    ok('every key the open function made was overwritten after it was kept', dev.log.wiped === 2);
    ok('the report names the space the log reads as and the host and name that were read', rep.groups[0].space === S.h.cx && rep.groups[0].host === HOST && rep.groups[0].name === 'garden');
    ok('the report says what A is in the group (a member, not an owner) and that no key change is due (the log is current)', rep.groups[0].role === 'member' && rep.groups[0].due === undefined, [rep.groups[0].role, rep.groups[0].due]);
    const again = await go(dev);
    ok('a second sign-in finds all four held, asks the host for no copy and opens nothing', eq(states(again), ['held', 'held', 'held', 'held']) && dev.log.copyAsked.length === 2 && dev.log.opened.length === 2);
  });

  await section('B, taken out at 3', async () => {
    const dev = await device(B); const rep = await go(dev);
    ok('B opens the first, follows the add, and is not given the removal or what follows it', eq(states(rep), ['opened', 'reached', 'not-in', 'not-in']), rep);
    ok('B holds keys 1 and 2 only, and they are right', eq(await heldBy(dev), [1, 2]) && (await keyIs(dev, 1)) && (await keyIs(dev, 2)));
    ok('the store was asked to follow the two adds (2 and 4) and never the removal (3): it follows 2 and refuses 4', eq(dev.log.reachAsked, [2, 4]), dev.log.reachAsked);
    ok('B never learns the key of a change made after it was taken out (3 or 4)', (await dev.store.get(S.h.cx, 3)) === null && (await dev.store.get(S.h.cx, 4)) === null);
    ok('the sentence for the person says the key was not made for them, and names nothing to repair', /not made for you/.test(rep.groups[0].epochs[2].text) && !/repair|key of your own|secret/i.test(JSON.stringify(rep)));
  });

  await section('a key change that is not for this group', async () => {
    const dev = await device(A), real = dev.read;
    const rep = await go(dev, { read: async (g) => { const got = await real(g), rd = got.reader; return { copy: got.copy, reader: { info: () => rd.info(), reasons: () => rd.reasons(), epochs: () => rd.epochs().map((e, i) => (i === 1 ? Object.assign({}, e, { body: Object.assign({}, e.body, { space: 'someone-elses-group' }) }) : e)) } }; } });
    ok('a key change whose body names another group is refused as a fault and nothing is kept for it', rep.groups[0].epochs[1].state === 'fault' && /not for this group/.test(rep.groups[0].epochs[1].text) && !(await heldBy(dev)).includes(2), rep.groups[0].epochs[1]);
    ok('...and the ones after it are not held up by it: 3 opens from its own copy and 4 is followed from 3', rep.groups[0].epochs[2].state === 'opened' && rep.groups[0].epochs[3].state === 'reached' && eq(await heldBy(dev), [1, 3, 4]));
  });

  await section('C, in at 2', async () => {
    const dev = await device(C); const rep = await go(dev);
    ok('C has no part of the first, opens its copy of the second and third, follows the fourth', eq(states(rep), ['not-in', 'opened', 'opened', 'reached']), rep);
    ok('C holds 2, 3 and 4 and cannot go back to 1', eq(await heldBy(dev), [2, 3, 4]) && (await keyIs(dev, 2)) && (await keyIs(dev, 3)) && (await keyIs(dev, 4)));
  });

  await section('D, in at 4', async () => {
    const dev = await device(D); const rep = await go(dev);
    ok('D can follow nothing before its own: the first three are not made for D, the fourth is a copy', eq(states(rep), ['not-in', 'not-in', 'not-in', 'opened']), rep);
    ok('D holds only key 4 and it is right', eq(await heldBy(dev), [4]) && (await keyIs(dev, 4)));
  });

  await section('a person who is not in the group at all', async () => {
    const dev = await device(X); const rep = await go(dev);
    ok('nothing is opened and the report says so for every key change', eq(states(rep), ['not-in', 'not-in', 'not-in', 'not-in']) && (await heldBy(dev)).length === 0 && dev.log.copyAsked.length === 0, rep);
  });

  await section('a key the device already holds is never asked for again, and a partial start is finished', async () => {
    const dev = await device(A);
    await dev.store.put(S.h.cx, 1, S.keys[1]);    // as if an earlier sign-in had opened the first
    const rep = await go(dev);
    ok('the first is held, the rest follow', eq(states(rep), ['held', 'reached', 'opened', 'reached']) && eq(dev.log.copyAsked, [3]), rep);
    // a device that was away while two key changes were made: holds 1, comes back
    const late = await device(A);
    await late.store.put(S.h.cx, 1, S.keys[1]); await late.store.put(S.h.cx, 2, S.keys[2]);
    const r2 = await go(late);
    ok('a device that held 1 and 2 opens 3 and follows 4', eq(states(r2), ['held', 'held', 'opened', 'reached']) && eq(await heldBy(late), [1, 2, 3, 4]));
  });

  await section('failures: one key change that will not open does not stop the others, and what needs it waits', async () => {
    // the host has no copy of the third for A
    let dev = await device(A, { edit: (u, body, status) => (/\/epoch\/3\/copy\//.test(u) ? { status: 404, body: { ok: false, error: 'gone' } } : null) });
    let rep = await go(dev);
    ok('no copy of 3: the first two are fine, 3 waits, 4 waits on it (it is not "not for you")', eq(states(rep), ['opened', 'reached', 'wait', 'blocked']) && /does not hold this device's copy/.test(rep.groups[0].epochs[2].text) && /number 3/.test(rep.groups[0].epochs[3].text), rep);
    ok('and what could be opened was kept', eq(await heldBy(dev), [1, 2]));
    // a host that cannot be reached for the copy
    dev = await device(A, { edit: (u) => { if (/\/epoch\/3\/copy\//.test(u)) throw new Error('The host did not answer.'); return null; } });
    rep = await go(dev);
    ok('a host that does not answer for a copy: waits, the sentence says it will try at the next sign-in', rep.groups[0].epochs[2].state === 'wait' && /next sign-in/.test(rep.groups[0].epochs[2].text), rep);
    // the next sign-in, with the host back, finishes the job
    const next = await device(A, { store: dev.store }), back = await go(next);   // the same person's store, the host answering again
    ok('...and the next sign-in, with the host answering again, finds 1 held and 2 held, opens 3 and follows 4', eq(states(back), ['held', 'held', 'opened', 'reached']) && eq(await heldBy(next), [1, 2, 3, 4]) && (await keyIs(next, 3)) && (await keyIs(next, 4)), back);
    // a copy that was changed on the way
    dev = await device(A, { edit: (u, body) => { if (/\/epoch\/1\/copy\//.test(u) && body.download) { const d = JSON.parse(JSON.stringify(body)); const ct = Buffer.from(kd.unb64u(d.download.copy.key)); ct[0] ^= 1; d.download.copy.key = kd.b64u(new Uint8Array(ct)); return { body: d }; } return null; } });
    rep = await go(dev);
    ok('a copy that was changed: not opened, said as a fault of whoever made the key change, and nothing is kept for it', rep.groups[0].epochs[0].state === 'fault' && /cannot be opened here/.test(rep.groups[0].epochs[0].text) && !(await heldBy(dev)).includes(1), rep.groups[0].epochs[0]);
    ok('...and the key changes after it that could not be followed are reported as waiting on it', rep.groups[0].epochs[1].state === 'blocked' && /number 1/.test(rep.groups[0].epochs[1].text));
    // a device whose secret is not the one that made the person's published key
    dev = await device(A, { secret: B.secret });
    rep = await go(dev);
    ok('a secret that is not the identity\'s: the copy is refused, said as being about the identity and not the group', rep.groups[0].epochs[0].state === 'identity' && /did not make/.test(rep.groups[0].epochs[0].text), rep.groups[0].epochs[0]);
    ok('...and nothing was kept', (await heldBy(dev)).length === 0);
    // the device cannot keep the key
    dev = await device(A); dev.open = async () => { throw new Error('Sign in to keep group keys.'); };
    rep = await go(dev, { open: dev.open });
    ok('a store that will not take the key: said as such, with the store\'s sentence', rep.groups[0].epochs[0].state === 'store' && /Sign in to keep/.test(rep.groups[0].epochs[0].text), rep.groups[0].epochs[0]);
  });

  await section('groups that are not there, not sealed, and several at once', async () => {
    const plain = newHost('open-plain');
    await take(plain, O, 'genesis', { name: 'open-plain', host: HOST, policy: { join: 'open' } });
    await take(plain, A, 'member-join', {});
    const dev = await device(A, { hosts: { garden: S.h, 'open-plain': plain } });
    const rep = await go(dev, { groups: [{ host: HOST, name: 'nothere' }, { host: HOST, name: 'open-plain' }, { host: HOST, name: 'garden' }] });
    ok('a name the host does not hold is said so and marked notFound, and the next group is still read', rep.groups[0].state === 'unreachable' && rep.groups[0].notFound === true && /no constellation of that name/.test(rep.groups[0].error));
    ok('a group that is not sealed has no keys and is left alone', rep.groups[1].state === 'plain' && rep.groups[1].epochs.length === 0 && dev.log.copyAsked.length === 2);
    ok('the third group is opened as if it were the only one', rep.groups[2].state === 'ok' && eq(states(rep, 2), ['opened', 'reached', 'opened', 'reached']));
    const none = await go(dev, { groups: [] });
    ok('an empty list is a report of nothing, and no reads were made', eq(none, { groups: [], stopped: false }));
    const boom = await go(await device(A), { held: async () => { throw new Error('The disk would not open.'); } });
    ok('a store that cannot be read: said for that group, nothing is opened', boom.groups[0].state === 'unreachable' && /disk would not open/.test(boom.groups[0].error));
  });

  // A ROOM (a cluster) is a constellation whose genesis names the constellation it belongs to. The report carries that name (read from the log the reader checked)
  // so the screens can say what each row is; a constellation, and a group that could not be read, carry none.
  await section('a room says which constellation it belongs to', async () => {
    const studio = newHost('studio'), den = newHost('den');
    await take(studio, O, 'genesis', { name: 'studio', host: HOST, policy: { join: 'open' }, parent: 'garden' });
    await take(studio, A, 'member-join', {});
    await take(den, O, 'genesis', { name: 'den', host: HOST, policy: { join: 'invite', sealed: true }, parent: 'garden' });
    await take(den, O, 'member-add', { did: A.did });
    const md = await ep.makeEpoch({ space: den.cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did]) });
    await take(den, O, 'epoch', md.body, { copies: md.copies });
    const dev = await device(A, { hosts: { garden: S.h, studio, den } });
    const rep = await go(dev, { groups: [{ host: HOST, name: 'garden' }, { host: HOST, name: 'studio' }, { host: HOST, name: 'den' }, { host: HOST, name: 'nothere' }] });
    ok('a constellation\'s group carries no parent', rep.groups[0].state === 'ok' && !('parent' in rep.groups[0]), rep.groups[0]);
    ok('a room that is not private says the constellation it is in, and is still "plain"', rep.groups[1].state === 'plain' && rep.groups[1].parent === 'garden', rep.groups[1]);
    ok('a private room says it too, and its key is opened as any other\'s', rep.groups[2].state === 'ok' && rep.groups[2].parent === 'garden' && eq(rep.groups[2].epochs.map((e) => e.state), ['opened']), rep.groups[2]);
    ok('a group the host does not hold says no parent (nothing is known of it)', rep.groups[3].state === 'unreachable' && !('parent' in rep.groups[3]), rep.groups[3]);
    ok('the parent is a plain name and nothing else was added to the group', typeof rep.groups[1].parent === 'string' && eq(Object.keys(rep.groups[1]).sort(), ['epochs', 'host', 'name', 'parent', 'role', 'space', 'state']), Object.keys(rep.groups[1]));
  });

  await section('stopping', async () => {
    let dev = await device(A), n = 0;
    let rep = await go(dev, { live: () => false });
    ok('a session that is gone at the start: nothing is read, and the report says it stopped', rep.stopped === true && rep.groups.length === 0 && dev.log.copyAsked.length === 0);
    dev = await device(A);
    rep = await go(dev, { groups: [{ host: HOST, name: 'garden' }, { host: HOST, name: 'garden' }], live: () => { n++; return n <= 3; } });
    ok('a session that ends part-way: what was opened stays, the rest is not tried, and the report says it stopped', rep.stopped === true && (await heldBy(dev)).length >= 1 && (await heldBy(dev)).length < 4, rep);
    // the session ends while a copy is being opened: the store refuses, and the run stops instead of calling that a store fault
    dev = await device(A); let alive = true;
    rep = await go(dev, { live: () => alive, open: async (item) => { alive = false; throw new Error('The session changed.'); } });
    ok('a key that could not be kept because the session ended is not reported as a fault of the store', rep.stopped === true && rep.groups[0].epochs[0].state === 'wait' && /session ended/.test(rep.groups[0].epochs[0].text), rep);
  });

  // A dry run is what the Constellations screen shows with no account secret: the same walk, but a copy that would have to be opened is "approve".
  await section('a dry run (no account secret): which keys wait for the person, and nothing is fetched or opened', async () => {
    const boom = async () => { throw new Error('open must not be called in a dry run'); };
    let dev = await device(A), rep = await go(dev, { dry: true, open: boom });
    ok('A from nothing: both copies wait for approval and the follows after each wait on it', eq(states(rep), ['approve', 'blocked', 'approve', 'blocked']) && rep.stopped === false, rep);
    ok('the host was asked for no copy, nothing was opened and nothing is held', dev.log.copyAsked.length === 0 && dev.log.opened.length === 0 && (await heldBy(dev)).length === 0);
    ok('the sentence says the passkey is asked once and names no key and no secret', /passkey once/.test(rep.groups[0].epochs[0].text) && !/secret|repair/i.test(rep.groups[0].epochs[0].text));
    const runAfter = await go(dev);
    ok('(control) a run that is not dry, made after it, still opens both copies: the dry run left nothing in the way', eq(states(runAfter), ['opened', 'reached', 'opened', 'reached']) && eq(await heldBy(dev), [1, 2, 3, 4]));
    const dry2 = await go(dev, { dry: true, open: boom });
    ok('once everything is held a dry run says held for each and nothing waits', eq(states(dry2), ['held', 'held', 'held', 'held']));

    dev = await device(A); await dev.store.put(S.h.cx, 1, S.keys[1]);
    rep = await go(dev, { dry: true, open: boom });
    ok('with the first key held: the step to 2 is worked out (no secret needed), 3 waits for approval and 4 waits on 3', eq(states(rep), ['held', 'reached', 'approve', 'blocked']) && eq(await heldBy(dev), [1, 2]) && (await keyIs(dev, 2)), rep);

    dev = await device(B); rep = await go(dev, { dry: true, open: boom });
    // 4 is an add that B was shut out of, but while 1 is unopened the walk reports every later add as waiting on it (a dry run cannot know what 4 will turn into):
    // so 4 is "blocked" here and becomes "not-in" in the real run, as the 'B, taken out at 3' section shows. 3 is a removal, which never depends on the gap.
    ok('B (taken out at 3): the first waits, the follow waits on it, the removal is "not-in" (not "approve"), and the last add waits on the first too', eq(states(rep), ['approve', 'blocked', 'not-in', 'blocked']), rep);

    dev = await device(X); rep = await go(dev, { dry: true, open: boom });
    ok('a person who is not in it: nothing waits, every change is not-in', eq(states(rep), ['not-in', 'not-in', 'not-in', 'not-in']));

    dev = await device(A); rep = await go(dev, { dry: true, open: boom, groups: [{ host: HOST, name: 'garden' }, { host: HOST, name: 'nowhere' }], read: dev.read });
    ok('a group the host does not hold is "unreachable" and notFound in a dry run too, and the other is still read', rep.groups[1].state === 'unreachable' && rep.groups[1].notFound === true && rep.groups[0].epochs[0].state === 'approve', rep);
  });

  await section('what this file may not hold', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'shell', 'keo-cxopen.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    ok('no code line of it names the account secret, a store call that keeps a key, or the library that opens one', !/accountSecret|secret|openEpoch|\.put\(/i.test(src));
    // a key that `reach` returned is overwritten by the orchestrator (the one key it ever holds)
    let handed = null;
    const dev = await device(A);
    await go(dev, { reach: async (space, n, reasons) => { const k = await dev.store.reach(space, n, reasons); handed = new Uint8Array(k); const out = new Uint8Array(k); k.fill(0); return out; } });
    ok('(control) the test\'s own reach hands out a real key', handed && handed.some((b) => b !== 0));
    let given = null; const dev2 = await device(A);
    await go(dev2, { reach: async (space, n, reasons) => { given = await dev2.store.reach(space, n, reasons); return given; } });
    ok('the key reach handed over is overwritten when the orchestrator is done with it', given && given.every((b) => b === 0));
  });

  console.log(failed ? failed + ' FAILED, ' + passed + ' passed' : 'all ' + passed + ' checks passed');
})().catch((e) => { console.error('test crashed:', e && e.stack); process.exitCode = 1; });
