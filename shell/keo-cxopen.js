// Works out which group keys a device still lacks and fetches and opens them, for the sign-in step in keo-identity.js. Loaded as a plain script in the shell
// page (window.keoCxOpen) and require()d by the tests that run without a browser.
//
// What this file is NOT allowed to hold: the account secret, or any key it could keep. Opening a copy needs the secret (keo-epoch.js openEpoch), and the
// secret is only in hand while a person signs in, inside keo-identity.js; that file hands this one an `open` function that closes over the secret, does
// the opening, gives the key to keo-epochkeys.js and overwrites it, and answers with plain data. The one key this file ever holds is one that
// `reach` returns (worked out by stepping through 'add' key changes, keo-epochkeys.js), and it overwrites that at once.
//
// What it does, group by group (the groups come from keo-cxlist.js, the log from keoHostClient.readConstellation):
//   1. read the group's log (checked entry by entry by keo-cxlog.js). A group that is not sealed has no keys and is left alone.
//   2. take the key changes in order. One this device already holds a key for is left. One that was SEALED TO this person has its copy fetched and
//      opened. Any other is followed forward from the key before it (`reach`) when it is an 'add', which is the only change a key can be worked out
//      across; a removal or a rekey that was not made for this person is theirs to be shut out of, and is said to be "not made for you".
//   3. a key change that fails does not stop the others, but the ones after it that need it are reported as waiting on it, not as "not for you".
// A failure is reported as plain data with a sentence for the person (keo-cxready.js describeOpenFault for a copy that will not open); the sentences name
// no key and ask for nothing to be repaired. Nothing here prompts for a passkey: it runs only where the secret is already in hand.
//
// Limits: groups are read one after another; a read is as long as the group's whole log (nothing is kept between reads); `live()` ends the run at the next
// step when the session is gone or the time allowed is up, and what was opened until then stays.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-cxready.js') : root.keoCxReady);
  if (node) module.exports = api; else root.keoCxOpen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ready) {
  'use strict';

  function sentence(e, fallback) { return e && typeof e.message === 'string' && e.message ? e.message : fallback; }
  function wipe(k) { if (k && k.fill) k.fill(0); }

  // o: {
  //   did            the signed-in identity's DID.
  //   groups         [{ host, name }] from keo-cxlist.js.
  //   read(g)        -> { reader, copy(n) } (keoHostClient.readConstellation), or throws a sentence.
  //   held(space)    -> the epochs a key is already held for (keoEpochKeys.epochs).
  //   reach(space, n, reasons) -> a key for the caller to overwrite, or throws 'no-start' / 'not-reachable' / 'full' (keoEpochKeys.reach).
  //   open(item)     -> { how }. item: { space, epoch, body, sealedTo, download }. Opens the copy, keeps the key and overwrites it, all on the other side.
  //   live()         whether to go on (the session is the same and there is time).
  //   dry            true: nothing is fetched or opened (`open` is never called, `got.copy` never asked); a copy made for this person that is not held
  //                  comes out as state 'approve'. Still works out the keys that follow from one held (`reach`), which needs no secret.
  //   describe(err, o) the sentence for a copy that would not open; defaults to keo-cxready.js describeOpenFault.
  // }
  // -> { groups: [{ host, name, state, space?, role?, parent?, due?, error?, epochs: [{ epoch, state, how?, kind?, text? }] }], stopped: boolean }
  //    `role` is the person's own place in the group's log ('owner', 'admin', 'member' or null); `due` is { reason, people } when the log needs a key change
  //    (it is for an owner or an admin to make: keo-cxwrite.js), with `people` how many it is for. `parent` is there only for a ROOM (a cluster): the name of the
  //    constellation, on the same host, that it belongs to.
  // Group states: 'ok' (read), 'plain' (not sealed: no keys), 'unreachable' (could not be read, `error` says why; `notFound` when the host has no such group).
  // Epoch states: 'approve' (dry run only: a copy waits for the person's passkey), 'held' (this device had it), 'opened' (copy opened), 'reached' (worked out from the key before), 'not-in' (not made for this person),
  // 'blocked' (waits on an earlier key change that did not open), and for a copy that did not open the kinds of describeOpenFault: 'fault', 'wait',
  // 'disagree', 'identity', 'internal'; 'store' when this device could not keep the key.
  async function run(o) {
    var describe = o.describe || ready.describeOpenFault;
    var report = { groups: [], stopped: false };
    for (var gi = 0; gi < o.groups.length; gi++) {
      if (!o.live()) { report.stopped = true; break; }
      var g = o.groups[gi], out = { host: g.host, name: g.name, state: 'ok', epochs: [] };
      report.groups.push(out);
      var got;
      try { got = await o.read(g); }
      catch (e) { out.state = 'unreachable'; out.error = sentence(e, 'That group could not be read.'); if (e && e.notFound) out.notFound = true; continue; }
      var reader = got.reader, info = reader.info();
      out.space = info.cx;
      // A ROOM (a cluster) names the constellation of the same host it belongs to. That is read from the log as keo-cxlog.js checked it, never from the host's own
      // summary, and it is only handed on so the screens can say what each thing is: the list must not show a cluster as if it were a constellation.
      if (typeof info.parent === 'string') out.parent = info.parent;
      // what the person is here, and whether a key change is due: the owner or an admin is the one who can make it (keo-cxwrite.js keychange); anybody else only waits
      var mine = info.members && info.members[o.did];
      out.role = mine ? mine.role : null;
      if (info.policy && info.policy.sealed && typeof reader.plan === 'function') { var due = reader.plan(); if (due && due.due) out.due = { reason: due.reason, people: due.sealedTo.length }; }
      if (!info.policy || !info.policy.sealed) { out.state = 'plain'; continue; }
      var eps = reader.epochs(), reasons = reader.reasons(), held;
      try { held = await o.held(info.cx); } catch (e) { out.state = 'unreachable'; out.error = sentence(e, 'The keys this device holds could not be read.'); continue; }
      var have = {}; held.forEach(function (n) { have[n] = true; });
      var gap = null;    // the first key change of this group that did not give a key and could have: later ones that need it wait on it
      for (var i = 0; i < eps.length; i++) {
        if (!o.live()) { report.stopped = true; break; }
        var ep = eps[i], row = { epoch: ep.n, state: null };
        out.epochs.push(row);
        if (have[ep.n]) { row.state = 'held'; continue; }
        if (ep.body.space !== info.cx) { row.state = 'fault'; row.kind = 'fault'; row.text = 'This key change is not for this group.'; gap = gap === null ? ep.n : gap; continue; }
        if (ep.sealedTo.indexOf(o.did) >= 0) {
          // A dry run (the Constellations screen's status, which has no account secret) fetches and opens nothing: a copy made for this person that this
          // device does not hold is said to need approval, and the later changes that need it wait on it as they do when an opening fails.
          if (o.dry) {
            row.state = 'approve'; row.kind = 'approve';
            row.text = 'This device has not opened its copy of the group\'s key yet. Opening it asks for your passkey once.';
            gap = gap === null ? ep.n : gap; continue;
          }
          var dl;
          try { dl = await got.copy(ep.n); }
          catch (e) {
            row.state = 'wait'; row.kind = 'wait';
            row.text = e && e.notFound ? 'The host does not hold this device\'s copy of the group\'s key yet. It will try again at the next sign-in.' : 'The group\'s host could not be reached for the group\'s key (' + sentence(e, 'no answer') + '). It will try again at the next sign-in.';
            gap = gap === null ? ep.n : gap; continue;
          }
          try { var r = await o.open({ space: info.cx, epoch: ep.n, body: ep.body, sealedTo: ep.sealedTo, download: dl.download }); row.state = 'opened'; row.how = r && r.how; }
          catch (e) {
            if (!o.live()) { report.stopped = true; row.state = 'wait'; row.kind = 'wait'; row.text = 'The session ended before this key was opened.'; break; }
            if (e && (e.name === 'EpochKeyError' || !e.code)) { row.state = 'store'; row.kind = 'store'; row.text = sentence(e, 'This device could not keep the group\'s key.'); }
            else { var d = describe(e, { author: null }); row.state = d.kind; row.kind = d.kind; row.text = d.text; }
            gap = gap === null ? ep.n : gap;
          }
          continue;
        }
        // not made for this person: only an 'add' can be followed, from the key before it
        if (ep.reason !== 'add') { row.state = 'not-in'; row.kind = 'not-in'; row.text = 'The group\'s key was not made for you from this change on, so the posts under it cannot be read here.'; continue; }
        var k = null;
        try { k = await o.reach(info.cx, ep.n, reasons); row.state = 'reached'; row.how = 'ratcheted'; }
        catch (e) {
          if (gap !== null) { row.state = 'blocked'; row.kind = 'wait'; row.text = 'This waits for an earlier change of the group\'s key (number ' + gap + ') to open first.'; }
          else if (e && (e.code === 'no-start' || e.code === 'not-reachable')) { row.state = 'not-in'; row.kind = 'not-in'; row.text = 'The group\'s key was not made for you, so the posts under it cannot be read here.'; }
          else { row.state = 'store'; row.kind = 'store'; row.text = sentence(e, 'This device could not work out the group\'s key.'); }
        } finally { wipe(k); }
      }
      if (report.stopped) break;
    }
    return report;
  }

  return { run: run };
});
