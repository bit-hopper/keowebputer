// Which calls are going on in the private constellations this person is in, so the world can tell them ("Olive is in a call in plaza/studio"). Loaded as a plain script in
// the shell page (window.keoCxCalls) and require()d by tests/keo-cxcalls-test.js, which runs the logic against stand-ins.
//
// WHERE IT COMES FROM. A member who joins a call makes a sealed post { kind: 'call-started' } in the constellation and one { kind: 'call-ended' } when they leave
// (keo-cxcall.js, keo-cxwrite.js signal). Nothing connects a member who is not in the call to the relay, so the only way they can learn of it is the constellation's log, which
// this file reads the way every other reader does (keo-cxfeed.js `calls`: the whole log from its host, plain GETs, only keys this device already holds, no passkey). Who is in a
// call is each member's LATEST announcement, ignoring one older than CALL_TTL_MS (keo-cxfeed.js callsOf), so a device that died in the middle of a call is not shown for ever.
// What this can NOT tell: a call nobody announced (the announcement was refused, or made before this feature), and the exact moment a call ended when the last person's
// 'ended' post was refused or never sent; the second is bounded by the time limit, the first is not.
//
// WHEN IT READS. At most once every SCAN_MS however often it is asked, one constellation at a time, at most MAX_WATCH of them, only private ones (the feed's own rule), and a
// host that fails is skipped for this round and does not stop the others. Each read is a read of a whole log, so the cost grows with the logs; it has not been measured.
// Asking `current()` costs nothing: it answers from the last round and starts a new one in the background when that is old.
//
// WHAT THE WORLD GETS: for each call, { address, id, count (people in it, not the person), names (at most four: 'name@host' or 'Someone') }. Never a DID, a key or a log.
// Left out: the person's own announcements (so a call is "somebody else is in it"), a call the person is in on this device, and one they dismissed. Dismissing is kept in this page only, for
// the session: a call that somebody new joins afterwards (a later announcement) is shown again, and so is every call after a reload.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.keoCxCallsLogic = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var SCAN_MS = 60 * 1000, CALL_TTL_MS = 2 * 60 * 60 * 1000, MAX_WATCH = 30, MAX_NAMES = 4;

  // d.me() -> the signed-in DID | null     d.list() -> Promise<[{ host, name }]>     d.calls({ address: 'host/c/name', ttlMs }) -> Promise<{ address, people: [{ did, at, id, seq, name? }] }>
  // d.inCall() -> the address of the call this device is in, or null      d.now() -> ms
  function make(d) {
    var state = null;                       // { me, at (when the round ended), list }
    var running = null;                     // the round in progress, { me, promise }
    var dismissed = Object.create(null);    // address -> the id that was dismissed

    function entryOf(r, me) {
      var people = (r && r.people) || [], others = [], seq = 0, i;
      // the person's own announcements are left out, on this device or another: one whose 'ended' was refused (a key due) would otherwise hide everybody else's call for the
      // length of the time limit. A call the person is in on THIS device is left out by `current` (it knows the panel); one they are in on another device is shown here.
      for (i = 0; i < people.length; i++) { if (people[i].did === me) continue; others.push(people[i]); if (people[i].seq > seq) seq = people[i].seq; }
      if (!others.length) return null;
      return { address: r.address, id: String(seq), count: others.length, names: others.slice(0, MAX_NAMES).map(function (p) { return typeof p.name === 'string' && p.name ? p.name : 'Someone'; }) };
    }

    async function round(me) {
      var groups = await d.list(), out = [];
      groups = (groups || []).slice(0, MAX_WATCH);
      for (var i = 0; i < groups.length; i++) {
        if (d.me() !== me) return null;                       // the session changed in the middle of a round
        var address = groups[i].host + '/c/' + groups[i].name, r;
        try { r = await d.calls({ address: address, ttlMs: CALL_TTL_MS }); } catch (e) { continue; }
        var e = entryOf(r, me);
        if (e) out.push(e);
      }
      return d.me() === me ? out : null;
    }

    // Starts a round unless one is going or the last one is younger than SCAN_MS (`force` ignores the age, for a test and for a person's own action).
    function scan(force) {
      var me = d.me();
      if (!me) { state = null; return Promise.resolve(null); }
      if (running && running.me === me) return running.promise;
      if (!force && state && state.me === me && d.now() - state.at < SCAN_MS) return Promise.resolve(state.list);
      var mine = { me: me, promise: null };
      mine.promise = round(me).then(function (list) {
        if (running === mine) running = null;
        if (list && d.me() === me) state = { me: me, at: d.now(), list: list };
        return list;
      }, function (e) { if (running === mine) running = null; throw e; });
      running = mine;
      return mine.promise;
    }

    // What is known now, without waiting for a read: the calls of the last round less the ones dismissed or joined since. Starts a round in the background when the last is old.
    function current() {
      var me = d.me();
      if (!me) return { calls: [], checkedAt: null };
      scan(false).catch(function () { /* the next ask tries again */ });
      var mine = d.inCall(), list = state && state.me === me ? state.list : [];
      return {
        calls: list.filter(function (c) { return c.address !== mine && dismissed[c.address] !== c.id; }).map(function (c) { return { address: c.address, id: c.id, count: c.count, names: c.names.slice() }; }),
        checkedAt: state && state.me === me ? state.at : null
      };
    }

    function dismiss(a) {
      var me = d.me();
      if (!me) throw new Error('Sign in first.');
      var address = a && a.address, id = a && a.id, c = state && state.me === me && state.list.filter(function (x) { return x.address === address && x.id === id; })[0];
      if (!c) return { dismissed: false };            // not a call this page is showing: nothing is kept for an address the world made up
      dismissed[address] = id;
      return { dismissed: true };
    }
    function reset() { state = null; running = null; dismissed = Object.create(null); }

    return { scan: scan, current: current, dismiss: dismiss, reset: reset };
  }

  return { make: make, SCAN_MS: SCAN_MS, CALL_TTL_MS: CALL_TTL_MS, MAX_WATCH: MAX_WATCH, MAX_NAMES: MAX_NAMES };
});

// ---- the page's own wiring ---------------------------------------------------------------------------------------------------------------------------------
(function (root) {
  'use strict';
  if (!root.document || !root.keoCxCallsLogic) return;
  var logic = root.keoCxCallsLogic;
  function who() { return root.keoIdentity && root.keoIdentity.sessionWorldKey(); }
  var calls = logic.make({
    me: function () { var s = who(); return s ? s.did : null; },
    list: function () { return root.keoCxList.list(); },
    calls: function (a) { return root.keoCxFeed.calls(a); },
    inCall: function () { var s = root.keoCxCall && root.keoCxCall.state(); return s && s.state !== 'ended' ? s.address : null; },
    now: function () { return Date.now(); }
  });
  root.keoCxCalls = calls;
  if (root.keoIdentity && root.keoIdentity.onEnd) root.keoIdentity.onEnd(function () { calls.reset(); });
})(typeof window !== 'undefined' ? window : globalThis);
