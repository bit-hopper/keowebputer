// Whether the people a key change must be sealed to CAN be given a copy, and what to say when they cannot. Pure functions: no storage, no DOM, no network,
// no signing, no keys. Loaded as a plain script in the shell page (window.keoCxReady) and require()d by the tests that run without a browser.
// NOT called by the shell yet (nothing in the shell makes a key change yet).
//
// What this is for. keo-cxstate.js `plan` says who the next key change must be for; keo-epoch.js `makeEpoch` needs, for each of them, the mail key their
// identity log publishes. A person whose identity has published none (an older identity: publishing is still off in every build, MAIL_KEY_PUBLISH_ENABLED
// in keo-identity.js) cannot be given a copy, and a key change cannot be made for part of the list: the host refuses it and every post stays refused until
// one is made. So this file finds out BEFORE the key change is made, and before somebody is added, and says so in plain words instead of letting
// makeEpoch throw.
//
// The key of a person is read from THEIR identity log, which this file checks again itself (kd.verifyLog against their DID): a log handed over by the log
// book, a host or a friend is not taken on its word, and a key written anywhere else (a host's profile, a card) is never used. `logOf(did)` only has to
// bring the log; it is the caller's to find it (the log book keeps the ones this device has checked: keo-wikistore.js logOf; the host's copy of a member's
// log is another source). A person whose log this device does not hold is its own case ('no-log'): that is not the same as "has no key", and the sentence
// does not say it is.
//
// What this does NOT do. It makes no key change, publishes nothing and asks no passkey: for a member who has no key it can only SAY that one is needed, and
// for the person using this device it says whether this build can offer to publish one (`canPublishOwn`, from keo-identity.js mailKeyState().canPublish),
// which is the caller's one plain-words approval. It does not check that a published key is the one a device derives from the account secret (that is
// keo-identity.js mailKeyCheck, which needs the secret, and only for the signed-in identity). It does not decide who is in a constellation.
//
// What a person sees. The sentences are written for the person at the screen, with no word about keys of their own to look after: nobody handles a key.
// `describeOpenFault` is the other half: a copy that will not open is shown as the fault of whoever made the key change, never as something to repair.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-did.js') : root.keoDid);
  if (node) module.exports = api; else root.keoCxReady = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd) {
  'use strict';

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  // The latest published mail key of `did`, from the log `logOf` brings, after checking that log. Never throws.
  // -> { ok: true, encryption: { alg, version, key } }
  //    { ok: false, why: 'no-log' | 'bad-log' | 'no-key' | 'bad-key', error }
  // 'no-log': nothing was brought. 'bad-log': it does not verify as this identity's log (or could not be checked). 'no-key': the log is good and publishes no
  // mail key. 'bad-key': it publishes one that is not a usable entry (verifyLog already refuses a malformed one, so this is a second line of defence).
  async function keyOf(did, logOf) {
    var log;
    try { log = await logOf(did); } catch (e) { return { ok: false, why: 'no-log', error: 'The record of this identity could not be read.' }; }
    if (!log) return { ok: false, why: 'no-log', error: 'This device holds no record of this identity.' };
    var v;
    try { v = await kd.verifyCurrent(log, did); } catch (e) { return { ok: false, why: 'bad-log', error: 'The record of this identity could not be checked.' }; }
    if (!v || !v.ok) return { ok: false, why: 'bad-log', error: 'The record of this identity does not check out' + (v && v.error ? ': ' + v.error : '.') };
    var entry = v.state && v.state.encryption;
    if (!entry) return { ok: false, why: 'no-key', error: 'This identity has not set up a way to receive a group\'s key.' };
    if (kd.encryptionEntryError(entry)) return { ok: false, why: 'bad-key', error: 'The key this identity publishes cannot be used.' };
    return { ok: true, encryption: entry };
  }

  // "A", "A and B", "A, B and C", "A, B and 3 more". A person with no name given is counted, not shown by their DID.
  function names(list, nameOf) {
    var shown = [], unnamed = 0;
    list.forEach(function (d) { var n = nameOf ? nameOf(d) : null; if (typeof n === 'string' && n.length) shown.push(n); else unnamed++; });
    if (unnamed) shown.push(unnamed === 1 ? (shown.length ? 'one more person' : 'one person') : unnamed + (shown.length ? ' more people' : ' people'));
    if (shown.length === 1) return shown[0];
    if (shown.length <= 3) return shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1];
    return shown.slice(0, 2).join(', ') + ' and ' + (shown.length - 2) + ' others';
  }
  function verb(list, one, many) { return list.length === 1 ? one : many; }

  // Whether the key change `plan` says is due can be made now, and for whom.
  //   plan: keo-cxstate.js plan(state).   o: { logOf(did) -> log | null, self: the DID of the person at this screen, nameOf(did) -> text | null,
  //   canPublishOwn: whether this build can offer to publish the person's own key }.
  // -> { ok: true, due: false | true, recipients: [{ did, encryption }] }  (recipients in the order of plan.sealedTo, ready for makeEpoch; empty when
  //    nothing is due or the constellation is not private)
  //    { ok: false, missing: [{ did, why, self }], offer: 'publish-own' | null, sentence }
  // The sentence is the whole answer in plain words; `offer` says that the person may be asked ONE approval to publish their own key.
  async function check(plan, o) {
    o = o || {};
    if (!isObj(plan) || !plan.sealed || !plan.due) return { ok: true, due: false, recipients: [] };
    if (!Array.isArray(plan.sealedTo) || !plan.sealedTo.length) return { ok: false, missing: [], offer: null, sentence: 'There is nobody to give the group\'s key to.' };
    var recipients = [], missing = [];
    for (var i = 0; i < plan.sealedTo.length; i++) {
      var did = plan.sealedTo[i], k = await keyOf(did, o.logOf || function () { return null; });
      if (k.ok) recipients.push({ did: did, encryption: k.encryption });
      else missing.push({ did: did, why: k.why, self: did === o.self });
    }
    if (!missing.length) return { ok: true, due: true, recipients: recipients };
    return explain(missing, o);
  }

  // Whether `did` may be added to a private constellation now: the key change that must follow cannot be made for somebody with no key, and until it is
  // made nobody can post, so the add is refused up front. -> { ok: true, encryption } or { ok: false, why, offer, sentence }.
  async function addCheck(did, o) {
    o = o || {};
    var k = await keyOf(did, o.logOf || function () { return null; });
    if (k.ok) return { ok: true, encryption: k.encryption };
    var r = explain([{ did: did, why: k.why, self: did === o.self }], o, true);
    return { ok: false, why: k.why, offer: r.offer, sentence: r.sentence };
  }

  // The plain words for a list of people who cannot be given the key. `adding`: the person is not in yet.
  function explain(missing, o, adding) {
    var mine = missing.filter(function (m) { return m.self; }), others = missing.filter(function (m) { return !m.self; });
    var parts = [], offer = null;
    if (mine.length) {
      if (mine[0].why === 'no-key') {
        if (o.canPublishOwn) { offer = 'publish-own'; parts.push('Your identity has not set up a way to receive this group\'s key yet. It takes one approval with your passkey, and then the key can be given to you.'); }
        else parts.push('Your identity has not set up a way to receive this group\'s key yet, and this version cannot set it up for you.');
      } else if (mine[0].why === 'no-log' || mine[0].why === 'bad-log') parts.push('This device cannot check your own identity\'s record, so the group\'s key is not given out.');
      else parts.push('The key your identity publishes cannot be used for this group.');
    }
    var by = { 'no-key': [], 'no-log': [], 'bad-log': [], 'bad-key': [] };
    others.forEach(function (m) { (by[m.why] || by['bad-key']).push(m.did); });
    // for a person already in, the group is stuck until this is sorted, and an owner or admin (the only ones who make a key change) may take them out
    var tail = adding ? '.' : '. Until then nobody can post. You can wait, or take them out of the group.';
    if (by['no-key'].length) {
      var a = by['no-key'];
      parts.push(names(a, o.nameOf) + ' ' + verb(a, 'has', 'have') + ' not set up a way to receive a private group\'s key yet' + (adding ? ', so they cannot be added yet. Ask them to set that up first.' : '. Ask them to set that up first' + tail));
    }
    if (by['no-log'].length) {
      var b = by['no-log'];
      parts.push('This device has no checked record of ' + names(b, o.nameOf) + ', so it cannot tell whether they can receive the key' + tail);
    }
    if (by['bad-log'].length) {
      var c = by['bad-log'];
      parts.push('The record this device holds for ' + names(c, o.nameOf) + ' does not check out, so the key is not given to them' + tail);
    }
    if (by['bad-key'].length) {
      var d = by['bad-key'];
      parts.push('The key ' + names(d, o.nameOf) + ' ' + verb(d, 'publishes', 'publish') + ' cannot be used for this group' + tail);
    }
    return { ok: false, missing: missing, offer: offer, sentence: parts.join(' ') };
  }

  // What to tell the person when this device could not open its copy of a key change (an EpochError from keo-epoch.js openEpoch, by its `code`).
  //   o: { author: the DID that made the key change, nameOf }.
  // -> { kind, blame, text, repair: null }. `repair` is ALWAYS null: nothing here is for the person to mend, and no text sends them to a key. `kind`:
  //    'fault'     the key change itself is bad: 'damaged' (the copy does not open), 'unknown-version' (sealed to a key version the person never published),
  //                'bad-path' (the copy does not lead to what the log holds), 'shape'. The author made it (blame 'author'); an owner or admin can make another.
  //    'wait'      this device does not have the copy yet ('need-copy', 'need-previous'): not a fault of anybody.
  //    'not-in'    the key change was not made for this person ('not-for-me').
  //    'disagree'  this device and the key change disagree about who it was for ('bad-members').
  //    'identity'  the person's own record lists a key this device did not make ('key-mismatch'): about their identity, not about the group.
  //    'internal'  anything else (a bad call): a fault of this program.
  function describeOpenFault(err, o) {
    o = o || {};
    var code = err && err.code, who = o.author ? ((o.nameOf && o.nameOf(o.author)) || 'the person who changed the key') : 'the person who changed the key';
    var out = function (kind, blame, text) { return { kind: kind, blame: blame, text: text, repair: null }; };
    switch (code) {
      case 'damaged':
      case 'unknown-version':
      case 'bad-path':
      case 'shape':
        return out('fault', 'author', 'The key change made by ' + who + ' cannot be opened here. It was not made properly, and nothing on your side can repair it. An owner or admin of the group can make a new one.');
      case 'need-copy':
      case 'need-previous':
        return out('wait', null, 'This device has not received its copy of the group\'s key yet. It will try again; nothing is wrong with your identity.');
      case 'not-for-me':
        return out('not-in', null, 'The group\'s key was not made for you, so the posts under it cannot be read here.');
      case 'bad-members':
        return out('disagree', null, 'This device and the key change disagree about who the key was made for, so it is not used. Nothing is lost; the group\'s record may still be arriving.');
      case 'key-mismatch':
        return out('identity', null, 'Your identity\'s record lists a mail key that this device did not make. Someone with control over your identity may have put it there, so this device will not open anything with it.');
      default:
        return out('internal', null, 'This device could not work out the group\'s key.');
    }
  }

  return { keyOf: keyOf, check: check, addCheck: addCheck, describeOpenFault: describeOpenFault };
});
