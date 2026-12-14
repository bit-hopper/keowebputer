// Node test for the people who left the constellation a private cluster belongs to (shell/keo-cxleft.js: the rule `leftOf`, the watcher `make`, and shell/keo-cxwrite.js
// `dropLeft`, which takes them off the cluster's list and makes its key again). No browser, no host, no key library: every outside thing is a stand-in, so this tests what
// the code DECIDES (who counts, who the person may remove, what is refused before the question, the order and kind of the events sent, what a failure leaves behind, what
// the world is handed), not the host's rules or the key's cryptography (those are tests/keo-cxwrite-test.js and tests/keo-cxleft-wire-test.js against a real host).
// Usage: node tests/keo-cxleft-test.js [<path of a keo-cxleft.js to test>] [<path of a keo-cxwrite.js to test>]   (the single-breakage run points it at changed copies)
const path = require('path');
const LEFT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'shell', 'keo-cxleft.js');
const WRITE = process.argv[3] ? path.resolve(process.argv[3]) : path.join(__dirname, '..', 'shell', 'keo-cxwrite.js');
const L = require(LEFT);
const W = require(WRITE);

let passed = 0, failed = 0, phase = 'start';
function check(name, ok, detail) { if (ok) passed++; else { failed++; process.exitCode = 1; } console.log((ok ? 'PASS ' : 'FAIL ') + '[' + phase + '] ' + name + (detail !== undefined && !ok ? '  -> ' + JSON.stringify(detail).slice(0, 700) : '')); }
const tick = () => new Promise((r) => setImmediate(r));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rejected = async (p) => { try { await p; return null; } catch (e) { return e && e.message ? e.message : String(e); } };

const ME = 'did:keo:me', ADM = 'did:keo:adm', P1 = 'did:keo:p1', P2 = 'did:keo:p2', P3 = 'did:keo:p3', OWN = 'did:keo:own', STAY = 'did:keo:stay';
const m = (role) => ({ role, seq: 1 });
// a cluster: sealed room of 'plaza'
function cluster(members, over) { return Object.assign({ host: 'h.example', cx: 'cx-studio', name: 'studio', parent: 'plaza', policy: { join: 'invite', sealed: true }, seq: 9, members }, over || {}); }
function parentOf(dids) { const mem = {}; dids.forEach((d, i) => { mem[d] = m(i === 0 ? 'owner' : 'member'); }); return { host: 'h.example', cx: 'cx-plaza', name: 'plaza', policy: { join: 'invite', sealed: true }, seq: 4, members: mem }; }

(async () => {
  // ---------------------------------------------------------------- the rule
  phase = 'A rule';
  let info = cluster({ [OWN]: m('owner'), [ME]: m('admin'), [P1]: m('member'), [P2]: m('member'), [STAY]: m('member') });
  let par = parentOf([OWN, ME, STAY]);
  let r = L.leftOf(info, par, OWN);
  check('an owner of a private cluster is offered the members who are no longer in the parent, sorted', r.applies === true && eq(r.removable, [P1, P2]), r);
  r = L.leftOf(info, par, ME);
  check('an admin is offered the same members', r.applies === true && eq(r.removable, [P1, P2]), r);
  check('nobody counts who is still in the parent', !r.removable.includes(STAY) && !r.removable.includes(OWN) && !r.removable.includes(ME));
  check('an ordinary member is offered nothing', L.leftOf(info, par, STAY).applies === false && L.leftOf(info, par, STAY).removable.length === 0);
  check('a person not on the cluster at all is offered nothing', L.leftOf(info, par, P3).applies === false);
  check('a cluster that is not private is offered nothing', L.leftOf(cluster(info.members, { policy: { join: 'invite' } }), par, OWN).applies === false);
  const noParent = cluster(info.members); delete noParent.parent;
  check('a constellation that is not a cluster (names no parent) is offered nothing', L.leftOf(noParent, par, OWN).applies === false);
  check('the parent could not be read: nothing is offered', L.leftOf(info, null, OWN).applies === false);
  r = L.leftOf(info, parentOf([OWN, STAY]), ME);
  check('a person who is no longer in the parent themselves is told they are out and offered nothing', r.applies === false && r.viewerOut === true && r.removable.length === 0, r);
  info = cluster({ [OWN]: m('owner'), [ADM]: m('admin'), [ME]: m('admin'), [P1]: m('member') });
  par = parentOf([OWN, ME]);
  r = L.leftOf(info, par, OWN);
  check('the owner may take off an admin who left', eq(r.removable, [ADM, P1]) && r.blocked === 0, r);
  r = L.leftOf(info, par, ME);
  check('an admin may not take off another admin: that one is counted as blocked, not offered', eq(r.removable, [P1]) && r.blocked === 1, r);
  r = L.leftOf(cluster({ [OWN]: m('owner'), [ME]: m('admin'), [ADM]: m('admin') }), parentOf([ME, ADM]), ME);
  check('when the owner left the parent nothing is offered and the case is named', r.applies === false && r.ownerOut === true && r.removable.length === 0, r);
  r = L.leftOf(cluster({ [OWN]: m('owner'), [ME]: m('admin'), [P1]: m('member') }), parentOf([OWN, ME, P1]), OWN);
  check('everybody still in the parent: nothing to do', r.applies === false && r.removable.length === 0 && r.ownerOut === false);
  check('a member id that is a prototype name is not mistaken for a member', L.leftOf(cluster({ [OWN]: m('owner') }), parentOf([OWN]), 'constructor').applies === false);
  check('the fingerprint tells one set of people from another and the same set from itself', L.fingerprint([P1, P2]) === L.fingerprint([P1, P2]) && L.fingerprint([P1, P2]) !== L.fingerprint([P1, P3]) && L.fingerprint([P1]) !== L.fingerprint([P1, P2]));
  check('the fingerprint holds no DID', !/did:keo/.test(L.fingerprint([P1, P2])));

  // ---------------------------------------------------------------- the watcher
  phase = 'B watcher';
  function rig(over) {
    const s = { t: 1000000, me: OWN, reads: [], groups: [{ host: 'h.example', name: 'plaza' }, { host: 'h.example', name: 'studio' }, { host: 'h.example', name: 'lab' }, { host: 'h.example', name: 'open' }], logs: {}, fail: {} };
    s.logs['plaza'] = parentOf([OWN, STAY]);
    s.logs['studio'] = cluster({ [OWN]: m('owner'), [P1]: m('member'), [P2]: m('member'), [STAY]: m('member') });
    s.logs['lab'] = cluster({ [OWN]: m('owner'), [STAY]: m('member') }, { name: 'lab', cx: 'cx-lab' });
    s.logs['open'] = cluster({ [OWN]: m('owner'), [P1]: m('member') }, { name: 'open', cx: 'cx-open', policy: { join: 'open' } });
    const d = {
      me: () => s.me,
      list: async () => s.groups,
      read: async (a) => { s.reads.push(a.name); await tick(); if (s.fail[a.name]) throw new Error('down'); const i = s.logs[a.name]; if (!i) throw new Error('none'); return { reader: { info: () => JSON.parse(JSON.stringify(i)) } }; },
      now: () => s.t
    };
    Object.assign(d, over || {});
    s.d = d; s.w = L.make(d);
    return s;
  }
  let s = rig();
  check('before any reading nothing is known', eq(s.w.current().clusters, []) || s.w.current().clusters.length === 0);
  await s.w.scan(true);
  let c = s.w.current();
  check('the cluster with people who left is listed with its address, parent and the count', c.clusters.length === 1 && c.clusters[0].address === 'h.example/c/studio' && c.clusters[0].parent === 'plaza' && c.clusters[0].count === 2 && c.clusters[0].more === 0, c);
  check('a cluster with nobody gone and one that is not private are not listed', !c.clusters.some((x) => /lab|open|plaza/.test(x.address)));
  check('what the world is handed holds no DID', !/did:keo/.test(JSON.stringify(c)), c);
  s.reads.length = 0; await s.w.scan(true);
  check('the parent is read once per round for all its private clusters (twice in all: once as a listed group, once for studio and lab together)', s.reads.filter((n) => n === 'plaza').length === 2 && s.reads.filter((n) => n === 'studio').length === 1, s.reads);
  c.clusters[0].count = 99; c.clusters.length = 0;
  check('what current() hands out is a copy', s.w.current().clusters.length === 1 && s.w.current().clusters[0].count === 2);
  const n0 = s.reads.length; s.w.current(); await tick();
  check('asking again soon reads nothing', s.reads.length === n0, s.reads.length - n0);
  s.t += L.SCAN_MS + 1; s.w.current(); await tick(); await tick();
  check('asking after SCAN_MS starts a new round in the background', s.reads.length > n0, s.reads.length - n0);

  s = rig(); await s.w.scan(true);
  const id = s.w.current().clusters[0].id;
  check('a dismissal hides that set of people', eq(s.w.dismiss({ address: 'h.example/c/studio', id }), { dismissed: true }) && s.w.current().clusters.length === 0);
  check('a dismissal of an address the page does not show keeps nothing', eq(s.w.dismiss({ address: 'h.example/c/made-up', id: 'x' }), { dismissed: false }));
  check('a dismissal with the wrong id keeps nothing', eq(s.w.dismiss({ address: 'h.example/c/studio', id: 'nope' }), { dismissed: false }));
  s.logs['studio'].members['did:keo:p3'] = m('member');
  await s.w.scan(true);
  check('somebody else leaving the parent shows the cluster again (a new set of people)', s.w.current().clusters.length === 1 && s.w.current().clusters[0].count === 3 && s.w.current().clusters[0].id !== id);
  s.w.reset();
  check('after reset nothing is known and nothing is dismissed', s.w.current().clusters.length === 0 && eq(s.w.dismiss({ address: 'h.example/c/studio', id }), { dismissed: false }));
  s = rig(); await s.w.scan(true); s.w.forget();
  { const n = s.reads.length; s.w.current(); await tick(); await tick(); check('forget() drops what was read: the next ask starts a round', s.reads.length > n, s.reads.length - n); }

  s = rig(); s.fail['plaza'] = true; await s.w.scan(true);
  check('a parent that cannot be read leaves the cluster unlisted, and the round goes on', s.w.current().clusters.length === 0);
  s = rig(); s.fail['studio'] = true; s.logs['lab'].members[P1] = m('member'); await s.w.scan(true);
  check('a cluster that cannot be read is skipped and the next one is still looked at', eq(s.w.current().clusters.map((x) => x.address), ['h.example/c/lab']), s.w.current());
  s = rig(); s.me = null;
  check('nobody signed in: nothing listed, nothing read', eq(s.w.current(), { clusters: [], checkedAt: null }) && s.reads.length === 0);
  let who = ME;
  s = rig({ me: () => who, list: async () => { who = null; return [{ host: 'h.example', name: 'studio' }]; } });
  s.logs['plaza'] = parentOf([ME, STAY]); s.logs['studio'] = cluster({ [ME]: m('owner'), [P1]: m('member') });
  const out = await s.w.scan(true);
  check('a round for a session that ended is thrown away', out === null && s.w.current().clusters.length === 0);
  // the session ends in the middle of a round: no more reading after that (the check at the head of the loop), and a round that ends with the session gone gives nothing (the check at its end)
  who = ME;
  s = rig({ me: () => who, read: async (a) => { s.reads.push(a.name); await tick(); if (a.name === 'plaza') who = null; const i = s.logs[a.name]; return { reader: { info: () => JSON.parse(JSON.stringify(i)) } }; } });
  s.logs['plaza'] = parentOf([ME, STAY]);
  await s.w.scan(true);
  check('when the session ends during the first read, no other constellation is read after it', eq(s.reads, ['plaza']), s.reads);
  who = ME;
  s = rig({ me: () => who, list: async () => [{ host: 'h.example', name: 'studio' }], read: async (a) => { s.reads.push(a.name); await tick(); if (s.reads.length === 2) who = null; const i = s.logs[a.name]; return { reader: { info: () => JSON.parse(JSON.stringify(i)) } }; } });
  s.logs['plaza'] = parentOf([ME, STAY]); s.logs['studio'] = cluster({ [ME]: m('owner'), [P1]: m('member') });
  check('a round whose session ended during its LAST read gives nothing', (await s.w.scan(true)) === null && s.reads.length === 2, s.reads);
  who = ME;
  s = rig({ me: () => who }); s.logs['plain'] = { host: 'h.example', cx: 'cx-plain', name: 'plain', policy: { join: 'open' }, seq: 1, members: { [OWN]: m('owner') } }; s.groups.push({ host: 'h.example', name: 'plain' });
  await s.w.scan(true);
  check('a constellation that is not a cluster is not looked into: no parent is asked for on its account', !s.reads.includes('undefined') && s.reads.filter((n) => n === 'plain').length === 1, s.reads);
  s = rig(); s.groups = Array.from({ length: 40 }, (_, i) => ({ host: 'h.example', name: 'g' + i }));
  await s.w.scan(true);
  check('at most MAX_WATCH constellations are read', s.reads.filter((n) => /^g/.test(n)).length === L.MAX_WATCH, s.reads.length);
  s = rig(); s.logs['studio'] = cluster({ [OWN]: m('owner'), [ADM]: m('admin'), [P1]: m('member') }); s.logs['plaza'] = parentOf([OWN]);
  s.me = ADM; s.logs['studio'].members[ADM] = m('admin'); s.logs['plaza'].members[ADM] = m('member'); s.logs['studio'].members[P2] = m('admin');
  await s.w.scan(true);
  check('an admin sees only what an admin may remove, and the others as `more`', s.w.current().clusters.length === 1 && s.w.current().clusters[0].count === 1 && s.w.current().clusters[0].more === 1, s.w.current());

  // ---------------------------------------------------------------- dropLeft
  phase = 'C dropLeft';
  // a live stand-in host: `members` and `epochFresh` change as events are sent, the reader's plan says a key is due once a removal was taken
  function wrig(o) {
    o = o || {};
    const st = { sent: [], asked: [], keyPuts: [], wiped: 0, changed: 0, failAt: null, mailMissing: false, names: o.names || {}, namesFail: !!o.namesFail };
    st.members = Object.assign({ [OWN]: m('owner'), [ME]: m('admin'), [P1]: m('member'), [P2]: m('member'), [STAY]: m('member') }, o.members || {});
    st.parentMembers = o.parentMembers || [OWN, ME, STAY];
    st.sealed = o.sealed !== false; st.isRoom = o.isRoom !== false;
    st.self = o.self || ME;
    st.fresh = false;
    function readerFor(name) {
      if (name === 'plaza') return { info: () => JSON.parse(JSON.stringify(parentOf(st.parentMembers))), plan: () => ({ sealed: true, due: false }) };
      const i = () => { const x = cluster(JSON.parse(JSON.stringify(st.members)), { policy: st.sealed ? { join: 'invite', sealed: true } : { join: 'invite' } }); if (!st.isRoom) delete x.parent; return x; };
      return { info: i, plan: () => ({ sealed: st.sealed, due: st.fresh, reason: 'remove', epoch: 2, prev: 'prev', history: false, sealedTo: Object.keys(st.members) }), logOf: () => null };
    }
    const d = {
      self: async () => ({ did: st.self, label: 'me' }),
      parse: (t) => { const mm = /^([^/]+)\/c\/([^/]+)$/.exec(String(t)); return mm ? { ok: true, host: mm[1], name: mm[2], address: t } : { ok: false, error: 'That is not an address.' }; },
      read: async (a) => { if (a.name !== 'plaza' && a.name !== 'studio') { const e = new Error('no'); e.notFound = true; throw e; } const rd = readerFor(a.name); return { reader: rd, names: st.namesFail ? async () => { throw new Error('names down'); } : async (dids) => ({ names: Object.fromEntries(dids.filter((x) => st.names[x]).map((x) => [x, st.names[x]])) }) }; },
      send: async (a) => {
        st.sent.push({ type: a.type, name: a.name, cx: a.cx, body: a.body });
        if (st.failAt !== null && st.sent.length === st.failAt) throw new Error('The host did not take that: ' + st.failWhy);
        if (a.type === 'member-remove') { delete st.members[a.body.did]; st.fresh = true; }
        if (a.type === 'epoch') st.fresh = false;
        return { id: 'e' + st.sent.length, seq: st.sent.length, cx: a.cx };
      },
      ownLog: async () => ({}), bookLog: () => null, friend: () => null, prepare: async () => {}, canPublishOwn: async () => true,
      keys: { put: async (space, n, k) => { st.keyPuts.push({ space, n }); }, get: async () => null },
      list: { add: async () => {} }, changed: () => { st.changed++; },
      epoch: { makeEpoch: async (x) => ({ body: { epoch: x.epoch, reason: x.reason }, copies: x.recipients.map((r) => r.did), key: new Uint8Array(32).fill(7) }) },
      ready: { check: async (plan) => st.mailMissing ? { ok: false, sentence: 'olive has no mail key.' } : { ok: true, recipients: plan.sealedTo.map((did) => ({ did })) }, addCheck: async () => ({ ok: true }) },
      left: L, post: {}, room: {}
    };
    st.d = d; st.w = W.make(d);
    st.ask = (yes) => async (w) => { st.asked.push(w); return yes === undefined ? true : yes; };
    return st;
  }
  const ADDR = 'h.example/c/studio';
  let k = wrig();
  let res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('the people who left are taken off one by one and then the key is made again, in that order', eq(k.sent.map((x) => x.type), ['member-remove', 'member-remove', 'epoch']) && eq(k.sent.slice(0, 2).map((x) => x.body.did), [P1, P2]), k.sent.map((x) => x.type));
  check('each removal is sent to the cluster (its name and id), not to the parent', k.sent.every((x) => x.name === 'studio' && x.cx === 'cx-studio'));
  check('the answer says two were taken off and the key was made, with no problem', eq(res, { address: ADDR, removed: 2, keyed: true, problem: null }), res);
  check('the key was kept for the new epoch only after the host took the change', eq(k.keyPuts, [{ space: 'cx-studio', n: 2 }]));
  check('the person was asked once, with the cluster, the parent, how many and how many stay', k.asked.length === 1 && k.asked[0].address === ADDR && k.asked[0].parent === 'plaza' && k.asked[0].count === 2 && k.asked[0].stays === 3 && k.asked[0].more === 0, k.asked);
  check('the question holds no DID', !/did:keo/.test(JSON.stringify(k.asked)), k.asked);
  check('the question comes before anything is sent (resolved)', await (async () => { const t = wrig(); let before = null; await t.w.dropLeft({ address: ADDR, confirm: async () => { before = t.sent.length; return true; } }); return before === 0; })());
  check('the log was said to have moved at the end', k.changed >= 1);

  k = wrig({ names: { [P1]: 'olive@h.example' } });
  await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('people the host names are named in the question, the others are null', eq(k.asked[0].named, ['olive@h.example', null]), k.asked[0].named);
  k = wrig({ namesFail: true });
  res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('a host that cannot name them does not stop the act: they are shown as unnamed', eq(k.asked[0].named, [null, null]) && res.removed === 2 && res.keyed === true, res);

  k = wrig();
  let e = await rejected(k.w.dropLeft({ address: ADDR, confirm: k.ask(false) }));
  check('a "No" sends nothing and says so', k.sent.length === 0 && /not confirmed/.test(e || ''), e);
  e = await rejected(k.w.dropLeft({ address: ADDR }));
  check('with no question to ask the act is refused', k.sent.length === 0 && /asking the person first/.test(e || ''), e);
  e = await rejected(k.w.dropLeft({ address: ADDR, confirm: async () => 'yes' }));
  check('only a real true counts as a yes', k.sent.length === 0 && /not confirmed/.test(e || ''), e);
  k = wrig();
  e = await rejected(k.w.dropLeft({ address: 'nonsense', confirm: k.ask() }));
  check('an address that is not one is refused with nothing asked', /not an address/.test(e || '') && k.asked.length === 0 && k.sent.length === 0, e);

  const refused = async (label, o, re, who) => {
    const t = wrig(o); if (who) t.self = who; t.st = t;
    const msg = await rejected(t.w.dropLeft({ address: o && o.addr || ADDR, confirm: t.ask() }));
    check(label, re.test(msg || '') && t.asked.length === 0 && t.sent.length === 0, { msg, asked: t.asked.length, sent: t.sent.length });
  };
  await refused('a constellation that is not a cluster is refused before the question', { isRoom: false }, /not a cluster/);
  await refused('a cluster that is not private is refused before the question', { sealed: false }, /not private/);
  await refused('an ordinary member is refused before the question', { self: STAY }, /Only an owner or an admin/);
  await refused('a person no longer in the parent is refused in words before the question', { parentMembers: [OWN, STAY] }, /no longer in plaza/);
  await refused('nobody gone: refused in words before the question', { members: { [P1]: undefined } , parentMembers: [OWN, ME, STAY, P1, P2] }, /Nobody who has left plaza/);
  await refused('a cluster that is not on the host is said so', { addr: 'h.example/c/nothing' }, /no constellation named nothing/);
  await refused('an owner who left: nothing can be done, said in words', { self: ME, members: { [OWN]: m('owner') }, parentMembers: [ME, STAY, P1, P2] }, /owner has left plaza/);
  await refused('an admin who left cannot be taken off by an admin (said before the question)', { self: ME, members: { [ADM]: m('admin'), [P1]: undefined, [P2]: undefined }, parentMembers: [OWN, ME, STAY] }, /Only the owner can take off an admin/);

  k = wrig({ members: { [ADM]: m('admin') } }); k.self = OWN;
  res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('the owner takes off an admin who left together with the members', eq(k.sent.filter((x) => x.type === 'member-remove').map((x) => x.body.did), [ADM, P1, P2]) && res.keyed === true, k.sent.map((x) => x.body.did || x.type));
  k = wrig({ members: { [ADM]: m('admin') } });
  res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('an admin does not remove another admin; the question says one admin is left for the owner', eq(k.sent.filter((x) => x.type === 'member-remove').map((x) => x.body.did), [P1, P2]) && k.asked[0].blocked === 1, k.asked[0]);

  // a large set: the cap
  const many = {}; const gone = []; for (let i = 0; i < 60; i++) { const dd = 'did:keo:g' + String(i).padStart(2, '0'); many[dd] = m('member'); gone.push(dd); }
  k = wrig({ members: many });
  res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('at most MAX_AT_ONCE people are taken in one act, and the question says how many more wait', k.sent.filter((x) => x.type === 'member-remove').length === L.MAX_AT_ONCE && k.asked[0].count === L.MAX_AT_ONCE && k.asked[0].more === 62 - L.MAX_AT_ONCE, { n: k.sent.length, asked: k.asked[0] });

  // failures
  k = wrig(); k.failAt = 2; k.failWhy = 'You may not remove that person.';
  e = await rejected(k.w.dropLeft({ address: ADDR, confirm: k.ask() }));
  check('a refused removal stops the act at once: no more removals, no key', k.sent.length === 2 && !k.sent.some((x) => x.type === 'epoch') && k.keyPuts.length === 0, k.sent.map((x) => x.type));
  check('and says how many were already taken off and that the key is due now', /1 of 2 people were taken off/.test(e || '') && /key has not been made again/.test(e || '') && /You may not remove that person/.test(e || ''), e);
  let tErr = null;
  k = wrig(); k.failAt = 2; k.failWhy = 'You may not remove that person.';
  try { await k.w.dropLeft({ address: ADDR, confirm: k.ask() }); } catch (x) { tErr = x; }
  check('a stop half way is marked `touched`, so whoever asked reads the log again', !!tErr && tErr.touched === true, tErr && tErr.touched);
  k = wrig(); k.failAt = 1; k.failWhy = 'That person is not in.'; tErr = null;
  try { await k.w.dropLeft({ address: ADDR, confirm: k.ask() }); } catch (x) { tErr = x; }
  check('a first removal refused is not `touched`: nothing changed', !!tErr && tErr.touched === false, tErr && tErr.touched);
  tErr = null; k = wrig();
  try { await k.w.dropLeft({ address: ADDR, confirm: k.ask(false) }); } catch (x) { tErr = x; }
  check('a No is not `touched` either', !!tErr && !tErr.touched, tErr && tErr.touched);
  k = wrig(); k.failAt = 1; k.failWhy = 'That person is not in.';
  e = await rejected(k.w.dropLeft({ address: ADDR, confirm: k.ask() }));
  check('a first removal refused says nobody was taken off', /Nobody was taken off/.test(e || '') && !/key has not been made/.test(e || '') && k.sent.length === 1, e);
  k = wrig(); k.failAt = 3; k.failWhy = 'That key change does not match who is in.';
  res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('a refused key change after the removals is not an error: they are off, `keyed` is false and the problem says why and where to go', res.removed === 2 && res.keyed === false && /taken off, but the key was not made again/.test(res.problem) && /Constellations window/.test(res.problem) && /That key change does not match/.test(res.problem), res);
  check('and no key was kept', k.keyPuts.length === 0);
  k = wrig(); k.mailMissing = true;
  res = await k.w.dropLeft({ address: ADDR, confirm: k.ask() });
  check('somebody who stays has no mail key: they are off the list, the key is not made, and the words are the readiness check\'s', res.removed === 2 && res.keyed === false && /olive has no mail key/.test(res.problem) && !k.sent.some((x) => x.type === 'epoch'), res);

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
})().catch((e) => { console.error('THE TEST STOPPED: ' + (e && e.stack)); process.exit(1); });
