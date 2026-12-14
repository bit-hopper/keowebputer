// Who has left the constellation a private CLUSTER belongs to and is still on the cluster's list, so the cluster's owner or an admin can be told and can take them off and
// make the cluster's key again. Loaded as a plain script in the shell page (window.keoCxLeft, with the pure rule as window.keoCxLeftLogic) and require()d by
// tests/keo-cxleft-test.js, which runs the logic against stand-ins.
//
// WHY. A person taken out of (or who left) a constellation stays on the list of every cluster of it: the host stops taking anything from them there but one thing, leaving
// (keo-server lib/clog.js `judge`), and gives them no call, but it writes nothing in the cluster's log. A private cluster's key is only made again when somebody is taken off
// its OWN list, so until its owner or an admin does that the person keeps the key they have and can read what a member of the cluster still holds the means to read. This file
// finds those people; keo-cxwrite.js `dropLeft` takes them off and makes the key again.
//
// WHAT IT DECIDES (`leftOf`): for a cluster (a room whose log names a parent) that is private, where the person is an owner or an admin AND is still in the parent: whoever
// is on the cluster's list and not on the parent's, minus the people the person may not remove. An owner of the cluster who left the parent is taken off by another owner (the
// host's rule: an owner is taken off only by an owner, and only while another owner remains, which the person is), so for an owner they are removable like anybody; for an admin
// they are not, and the cluster is reported as `ownerOut`, and as `takeover` when EVERY owner is out of the parent: then an admin who is still in it may make herself an owner
// (keo-cxwrite.js takeOver) and take them off. An admin who left can be removed only by an owner. A person who is no longer in the parent themselves is told nothing: the
// host would refuse them everything but leaving.
//
// WHEN IT READS. At most once every SCAN_MS however often it is asked, one constellation at a time, at most MAX_WATCH of them, and the parent of a cluster once per round. Each
// read is a read of a whole log (the cost grows with the logs and has not been measured). Asking `current()` costs nothing: it answers from the last round and starts a new
// one when that is old. A host that fails is skipped for the round.
//
// WHAT THE WORLD GETS: for each cluster { address, id, count (people who can be taken off), parent (its name), more (people who left and that this person cannot remove) }. Never
// a DID, a key or a log; the id is a short fingerprint of WHO, so a dismissal holds until the set of people changes.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.keoCxLeftLogic = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var SCAN_MS = 5 * 60 * 1000, MAX_WATCH = 30, MAX_AT_ONCE = 50;
  var own = Object.prototype.hasOwnProperty;

  // info, parentInfo: keo-cxlog.js reader.info() of the cluster and of its parent. me: the person's DID.
  // -> { applies, removable: [did] (sorted), blocked, ownerOut, viewerOut, takeover }
  function leftOf(info, parentInfo, me) {
    var out = { applies: false, removable: [], blocked: 0, ownerOut: false, viewerOut: false, takeover: false };
    if (!info || info.parent === undefined || !info.policy || info.policy.sealed !== true || !info.members) return out;
    var mine = own.call(info.members, me) ? info.members[me] : null;
    if (!mine || (mine.role !== 'owner' && mine.role !== 'admin')) return out;
    if (!parentInfo || !parentInfo.members) return out;
    if (!own.call(parentInfo.members, me)) { out.viewerOut = true; return out; }
    var owners = 0, ownersIn = 0;
    Object.keys(info.members).sort().forEach(function (did) {
      var role = info.members[did] && info.members[did].role, inParent = own.call(parentInfo.members, did);
      if (role === 'owner') { owners++; if (inParent) ownersIn++; }
      if (inParent) return;
      if (role === 'owner') { if (mine.role === 'owner') out.removable.push(did); else out.ownerOut = true; }
      else if (role === 'admin' && mine.role !== 'owner') out.blocked++;
      else out.removable.push(did);
    });
    out.takeover = mine.role === 'admin' && owners > 0 && ownersIn === 0;
    out.applies = out.removable.length > 0;
    return out;
  }

  // A short fingerprint of a list of strings (FNV-1a, 32 bits): only to tell one set of people from another, never a secret and not collision resistant.
  function fingerprint(list) {
    var h = 0x811c9dc5, s = list.join('\n'), i;
    for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16);
  }

  // d.me() -> the signed-in DID | null     d.list() -> Promise<[{ host, name }]>     d.read({ host, name }) -> Promise<{ reader }> (keo-hostclient.js readConstellation)     d.now() -> ms
  function make(d) {
    var state = null;                       // { me, at, list }
    var running = null;                     // { me, promise }
    var dismissed = Object.create(null);    // address -> the id that was dismissed

    async function round(me) {
      var groups = ((await d.list()) || []).slice(0, MAX_WATCH), out = [], parents = Object.create(null);
      for (var i = 0; i < groups.length; i++) {
        if (d.me() !== me) return null;                       // the session changed in the middle of a round
        var g = groups[i], info, left;
        try {
          info = (await d.read({ host: g.host, name: g.name })).reader.info();
          if (info.parent === undefined || !info.policy || info.policy.sealed !== true) continue;
          var pk = g.host + '/c/' + info.parent;
          if (!parents[pk]) parents[pk] = d.read({ host: g.host, name: info.parent }).then(function (r) { return r.reader.info(); }, function () { return null; });
          left = leftOf(info, await parents[pk], me);
        } catch (e) { continue; }
        if (left.applies) out.push({ address: g.host + '/c/' + g.name, id: fingerprint(left.removable), count: left.removable.length, parent: info.parent, more: left.blocked });
      }
      return d.me() === me ? out : null;
    }

    // Starts a round unless one is going or the last one is younger than SCAN_MS (`force` ignores the age).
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

    // What is known now, without waiting for a read: the clusters of the last round less the ones dismissed. Starts a round in the background when the last is old.
    function current() {
      var me = d.me();
      if (!me) return { clusters: [], checkedAt: null };
      scan(false).catch(function () { /* the next ask tries again */ });
      var list = state && state.me === me ? state.list : [];
      return {
        clusters: list.filter(function (c) { return dismissed[c.address] !== c.id; }).map(function (c) { return { address: c.address, id: c.id, count: c.count, parent: c.parent, more: c.more }; }),
        checkedAt: state && state.me === me ? state.at : null
      };
    }

    function dismiss(a) {
      var me = d.me();
      if (!me) throw new Error('Sign in first.');
      var address = a && a.address, id = a && a.id, c = state && state.me === me && state.list.filter(function (x) { return x.address === address && x.id === id; })[0];
      if (!c) return { dismissed: false };            // not a cluster this page is showing: nothing is kept for an address the world made up
      dismissed[address] = id;
      return { dismissed: true };
    }
    // After the person acts (or the log is known to have moved): the next ask reads again.
    function forget() { state = null; }
    function reset() { state = null; running = null; dismissed = Object.create(null); }

    return { scan: scan, current: current, dismiss: dismiss, forget: forget, reset: reset };
  }

  return { make: make, leftOf: leftOf, fingerprint: fingerprint, SCAN_MS: SCAN_MS, MAX_WATCH: MAX_WATCH, MAX_AT_ONCE: MAX_AT_ONCE };
});

// ---- the page's own wiring ---------------------------------------------------------------------------------------------------------------------------------
(function (root) {
  'use strict';
  if (!root.document || !root.keoCxLeftLogic) return;
  var logic = root.keoCxLeftLogic;
  function who() { return root.keoIdentity && root.keoIdentity.sessionWorldKey(); }
  var left = logic.make({
    me: function () { var s = who(); return s ? s.did : null; },
    list: function () { return root.keoCxList.list(); },
    read: function (a) { return root.keoHostClient.readConstellation(a); },
    now: function () { return Date.now(); }
  });
  root.keoCxLeft = left;
  if (root.keoIdentity && root.keoIdentity.onEnd) root.keoIdentity.onEnd(function () { left.reset(); });
})(typeof window !== 'undefined' ? window : globalThis);
