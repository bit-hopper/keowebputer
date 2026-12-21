// The identity backup FILE: what is written, and the one strict reader of it. No storage, no DOM, no passkey: pure functions over keo-did.js, so a Node test
// can check them. Making a file from the kept record and putting one back are in keo-identity.js (exportBackup, backupPreview, importBackup), which call this.
//
// WHAT IS IN THE FILE (version 1), one JSON object with exactly these members:
//   v, kind        1 and 'keo-identity-backup'
//   madeAt         when the file was made
//   did, label, createdAt, rpId, credentialId     as the record keeps them (createdAt is when the identity was made on the device the record came from)
//   inception, sigs, events                         the identity's whole log as this device holds it (keo-did.js verifyLog checks it)
//   wrappedAccountSecret, check                     the account secret wrapped under the passkey's PRF output (AES-KW, 40 bytes) and its check value (32 bytes)
// VERSION 2 is the same file for an identity that has post-quantum keys (keo-pq.js), with ONE more member, `pqHead`: the identity's attestation of the log's end
// (keo-did.js verifyCurrent), which a record keeps beside the log and a restore needs, because a verifier takes such an identity's log as its present state only
// with it. Nothing else is new: the post-quantum keys are not in the file (they are made again from the account secret, like the discovery key), and the log
// already names the key and each device's commitment. An identity WITHOUT post-quantum keys is still written as version 1, byte for byte as before, so every
// build that reads version 1 reads it; a build that does not know version 2 refuses a version 2 file by its number, in words, and changes nothing (that is the
// right outcome for it: it could not keep the attestation, and an identity restored without it would be refused by every verifier).
// Everything in it is public or wrapped: the secret opens only with the passkey, which a file cannot hold. The file does name the person's identity, its log
// and the label they gave it, so it is private in that sense and not secret in the other.
//
// WHAT IS NOT IN THE FILE, and why:
//   the device key      made non-extractable (keo-identity.js create), so it cannot be written down. A restore makes a NEW device key and the passkey adds it to
//                       the log with an `add-device` event (keo-identity.js importBackup). The old device key stays listed in the log; it is not removed.
//   the discovery key   made again from the account secret (keo-did.js discoverySeed), so a restore recovers the same key and checks it against the log.
//   the data stores     (worlds, files, wiki pages, profile, badges, contacts, chat, group keys, host names): a LATER file. The saved worlds and the
//                       library are sealed under keys made from the account secret, so a store that survives opens again once the identity is back.
//
// A BACKUP IS A SNAPSHOT OF THE LOG. A copy made before a device was linked or removed lacks that event: restoring it puts the older log back and the new
// device's event on top of it, which another device that holds the longer log will see as a log that forked from its own. Make a new file after any change to
// the identity's devices or passkeys. This file cannot know that it is old: nothing here asks a host or a friend.
//
// THE READER IS STRICT because a file is hostile input. It takes only the members above (an unknown or missing member, another version, a text over the
// limit, a log that does not verify, a DID that is not the log's, a passkey the log does not list, a rpId that is not the one the log records for it: each
// refused in words), and what it returns is the parsed object only after all of that, so it has exactly the members above and no others.
(function (root, factory) {
  var kd = typeof module === 'object' && module.exports ? require('./keo-did.js') : root.keoDid;
  var api = factory(kd);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.keoBackup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd) {
  'use strict';

  var FORMAT = 'keo-identity-backup', VERSION = 1, VERSION_PQ = 2;
  var MEMBERS = ['v', 'kind', 'madeAt', 'did', 'label', 'createdAt', 'rpId', 'credentialId', 'inception', 'sigs', 'events', 'wrappedAccountSecret', 'check'];
  var MEMBERS_PQ = ['v', 'kind', 'madeAt', 'did', 'label', 'createdAt', 'rpId', 'credentialId', 'inception', 'sigs', 'events', 'pqHead', 'wrappedAccountSecret', 'check'];
  var TEXT_MAX = 1048576;          // characters; a log of a few hundred events is far smaller, and a file this big is not one of ours
  var EVENTS_MAX = 500;
  var WRAPPED_BYTES = 40, CHECK_BYTES = 32;     // a 32-byte secret wrapped by AES-KW is 40 bytes; the check is an HMAC-SHA-256 output

  function bad(msg) { var e = new Error(msg); e.backup = true; return e; }
  function isPlain(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function isoOk(s) { if (typeof s !== 'string') return false; var t = Date.parse(s); return t > 0 && new Date(t).toISOString() === s; }
  function b64uBytes(s, n) {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) return false;
    var r; try { r = kd.unb64u(s); } catch (e) { return false; }
    return kd.b64u(r) === s && (n === undefined || r.length === n);
  }
  function labelOk(s) { return typeof s === 'string' && s.length >= 1 && s.length <= 64 && !/[\u0000-\u001f\u007f]/.test(s); }

  // Whether a record's log shows post-quantum keys: in the inception, in a `set-pq` event, or by an attestation kept beside it. A hint for choosing the file's
  // version and nothing more, read without checking anything: the reader (parse) is what decides, and a record that looks post-quantum but is damaged (no
  // attestation) is written as version 2 without one and refused there, never written as a version 1 file that would pass for a classical identity.
  function looksPq(rec) {
    return rec.pqHead !== undefined || !!(isPlain(rec.inception) && isPlain(rec.inception.state) && rec.inception.state.pq !== undefined) ||
      (Array.isArray(rec.events) && rec.events.some(function (e) { return !!e && isPlain(e.event) && e.event.type === 'set-pq'; }));
  }

  // The object to write, from a record as keo-identity.js keeps it. Only the members above are taken, so a key kept in the record can never reach a file
  // by being added to the record later. Not checked here (parse does that on the text, and exportBackup runs it on its own output).
  function fromRecord(rec, madeAt) {
    if (!isPlain(rec)) throw bad('There is no identity record to back up.');
    var pq = looksPq(rec);
    var out = {
      v: pq ? VERSION_PQ : VERSION, kind: FORMAT, madeAt: madeAt, did: rec.did, label: rec.label, createdAt: rec.createdAt, rpId: rec.rpId, credentialId: rec.credentialId,
      inception: rec.inception, sigs: rec.sigs, events: rec.events || [] };
    if (pq && rec.pqHead !== undefined) out.pqHead = rec.pqHead;
    out.wrappedAccountSecret = rec.wrappedAccountSecret; out.check = rec.check;
    return JSON.parse(JSON.stringify(out));       // a copy, so the file's object shares nothing with the record
  }

  // The file's text: members in a fixed order (the version's own), two spaces of indent so a person who opens it sees what it is.
  function toText(obj) {
    var o = {};
    (obj && obj.v === VERSION_PQ ? MEMBERS_PQ : MEMBERS).forEach(function (m) { o[m] = obj[m]; });
    return JSON.stringify(o, null, 2) + '\n';
  }

  // A short name for the file that does not carry the label (a label is the person's own word): the start of the identity's discovery key, then the day and the
  // time to the second, in UTC (madeAt is in UTC, and a name that changed with the clock's time zone would not be the same name from two machines). The time is there
  // so that two copies made on one day do not take the same name.
  function fileName(obj) {
    var p = kd.parseDid(obj.did), m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(String(obj.madeAt));
    var when = m ? m[1] + '-' + m[2] + m[3] + m[4] : String(obj.madeAt).slice(0, 10);
    return 'keo-identity-' + (p && p.dk ? p.dk.slice(0, 8) : 'backup') + '-' + when + '.json';
  }

  // The first part of every name fileName makes for this identity, so the files of one identity in a folder can be told from another's without opening them.
  function namePrefix(did) {
    var p = kd.parseDid(did);
    return 'keo-identity-' + (p && p.dk ? p.dk.slice(0, 8) : 'backup') + '-';
  }

  // What a file NAME says, for listing a folder without opening its files; null for a name that is not one of ours. It is only a name: a file given such a name by hand is
  // listed, and the reader (parse) is what decides whether it is a backup. { who: the identity's short part, at: the time in the name as an ISO date (UTC), dayOnly: the
  // name has no time (the first names did not), n: the number a taken name got (-2, -3 ...; 1 for none) }.
  var NAME_RE = /^keo-identity-([A-Za-z0-9]{1,16})-(\d{4})-(\d{2})-(\d{2})(?:-(\d{2})(\d{2})(\d{2}))?(?:-(\d{1,3}))?\.json$/;
  function parseName(name) {
    var m = typeof name === 'string' && name.length <= 255 ? NAME_RE.exec(name) : null;
    if (!m) return null;
    var dayOnly = m[5] === undefined, t = Date.UTC(+m[2], +m[3] - 1, +m[4], dayOnly ? 0 : +m[5], dayOnly ? 0 : +m[6], dayOnly ? 0 : +m[7]), d = new Date(t);
    if (!(t > 0) || d.getUTCFullYear() !== +m[2] || d.getUTCMonth() !== +m[3] - 1 || d.getUTCDate() !== +m[4] || (!dayOnly && (d.getUTCHours() !== +m[5] || d.getUTCMinutes() !== +m[6] || d.getUTCSeconds() !== +m[7]))) return null;
    return { who: m[1], at: d.toISOString(), dayOnly: dayOnly, n: m[8] === undefined ? 1 : +m[8] };
  }

  // The reader. `text` is what the file holds. Resolves to { backup, did, state } where `backup` is the checked file and `state` is the log folded
  // (keo-did.js verifyLog), or throws an Error whose message is a sentence for the person. Reads no storage and asks for no passkey.
  async function parse(text) {
    if (typeof text !== 'string') throw bad('That is not a keo identity backup.');
    if (text.length > TEXT_MAX) throw bad('That file is too big to be a keo identity backup.');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var o;
    try { o = JSON.parse(text); } catch (e) { throw bad('That file is not a keo identity backup (it is not readable as one).'); }
    if (!isPlain(o) || o.kind !== FORMAT) throw bad('That file is not a keo identity backup.');
    if (o.v !== VERSION && o.v !== VERSION_PQ) throw bad('That backup was made by another version of keo (' + (typeof o.v === 'number' ? 'version ' + o.v : 'no version') + '), which this one does not read. Nothing was changed.');
    var members = o.v === VERSION_PQ ? MEMBERS_PQ : MEMBERS;
    var keys = Object.keys(o), i;
    for (i = 0; i < keys.length; i++) if (members.indexOf(keys[i]) < 0) throw bad('That backup holds something this version does not know (' + String(keys[i]).slice(0, 40) + '), so it was not used.');
    for (i = 0; i < members.length; i++) if (!Object.prototype.hasOwnProperty.call(o, members[i])) throw bad('That backup is incomplete (it has no "' + members[i] + '").');
    if (!isoOk(o.madeAt) || !isoOk(o.createdAt)) throw bad('That backup has a date that is not a date.');
    if (!labelOk(o.label)) throw bad('That backup has a name for the identity that cannot be used.');
    if (typeof o.did !== 'string' || !kd.parseDid(o.did)) throw bad('That backup does not name a keo identity.');
    if (typeof o.rpId !== 'string' || !o.rpId || o.rpId.length > 300) throw bad('That backup has a passkey address that cannot be used.');
    if (!b64uBytes(o.credentialId) || o.credentialId.length > 1400) throw bad('That backup has a passkey that cannot be used.');
    if (!b64uBytes(o.wrappedAccountSecret, WRAPPED_BYTES) || !b64uBytes(o.check, CHECK_BYTES)) throw bad('That backup\'s protected secret is damaged.');
    if (!isPlain(o.inception) || !isPlain(o.sigs)) throw bad('That backup\'s identity record is damaged.');
    if (!Array.isArray(o.events)) throw bad('That backup\'s log is damaged.');
    if (o.events.length > EVENTS_MAX) throw bad('That backup\'s log is longer than this version reads.');
    var log = { inception: o.inception, sigs: o.sigs, events: o.events }, v;
    if (o.v === VERSION_PQ) {
      // The attestation travels with the log and must cover ITS end (verifyCurrent): a file whose log was cut or extended after the attestation was made,
      // or whose attestation is not by the identity's own post-quantum key, is refused here, not at the first use.
      if (!isPlain(o.pqHead)) throw bad('That backup\'s attestation of its log is damaged.');
      log.pqHead = o.pqHead;
      v = await kd.verifyCurrent(log, o.did);
    } else v = await kd.verifyLog(log, o.did);
    if (!v.ok) throw bad('That backup\'s identity record does not check out: ' + v.error + '.');
    // The two versions are not interchangeable: version 1 has no attestation, so it cannot hold an identity that needs one, and version 2 is for those only.
    if (o.v === VERSION && v.state.pq) throw bad('That backup is for an identity with post-quantum keys but does not carry the attestation of its log that such an identity needs, so it was not used.');
    if (o.v === VERSION_PQ && !v.state.pq) throw bad('That backup says its identity has post-quantum keys, and the identity\'s record shows none, so it was not used.');
    var key = v.state.authority.keys.filter(function (k) { return k.id === o.credentialId; })[0];
    if (!key) throw bad('The passkey in that backup is not one the identity lists, so it was not used.');
    if (key.kind === 'phone') throw bad('That backup is for an identity held on a phone, which this cannot restore.');
    if (key.rpId !== o.rpId) throw bad('That backup names a different place for its passkey than the identity itself does, so it was not used.');
    if (v.state.authority.threshold !== 1) throw bad('That identity needs several passkeys, which this cannot restore yet.');
    // o holds exactly the members of its version and each was checked: it is what the file said, and nothing else (a parsed object has only own, plain members)
    return { backup: o, did: v.did, state: v.state };
  }

  return { FORMAT: FORMAT, VERSION: VERSION, VERSION_PQ: VERSION_PQ, MEMBERS: MEMBERS.slice(), MEMBERS_PQ: MEMBERS_PQ.slice(), TEXT_MAX: TEXT_MAX, EVENTS_MAX: EVENTS_MAX, WRAPPED_BYTES: WRAPPED_BYTES, CHECK_BYTES: CHECK_BYTES,
    fromRecord: fromRecord, toText: toText, fileName: fileName, namePrefix: namePrefix, parseName: parseName, parse: parse };
});
