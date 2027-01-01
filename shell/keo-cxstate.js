// Who is in a constellation, and who the next key change must be for. Pure functions over plain data: no storage, no DOM, no network, no signing.
// Loaded as a plain script in the shell page (window.keoCxState) and require()d by the tests that run without a browser. NOT called by the shell yet.
//
// What this is for. A private constellation keeps its posts under a group key (keo-epoch.js). Whoever makes a key change must seal the key to exactly the
// people the HOST will accept (keo-server lib/clog.js `judge`): everybody who is in, or for an 'add' only the people added since the last key. The host
// works that list out from the log it keeps; this file works out the same list from the same log, so that a device never makes a key change the host
// refuses, and never trusts the host's word for who is in. The rules below are the host's, copied rule for rule and in the same order, with its sentences,
// because the point of the file is to AGREE with it: keo-server's tests/cxstate-agreement.test.js runs the same events through both and compares what each
// does with every one (applied or not, the sentence if not, who is in, the pending list, the key's number), including a long run of random events.
// A rule changed in one place and not the other is meant to fail that test, not to be found by a person whose key change was refused.
//
// What this does NOT do. It does not check a signature, a certificate, the host's receipt, the order of receipts or the time: an event is given to it as
// { id, type, cx, who, body }, already proved to be that person's by the caller (the host's own `verifyStatement` and receipt checks, which are NOT
// here: a shell that reads a host's entries needs its own reader first). It knows whether somebody has a mail key only for a JOIN, where the host's rule needs it and the
// caller gives it as `keyed` (true when the author's verified identity publishes one). For anybody else a key change cannot be made when they have none: that is the
// caller's plain-words case (keo-cxready.js), not a rule of the log. It does not hold keys and cannot open one.
//
// The state. { host, cx, name, policy, seq, disputed, seen, members, [epoch, epochPending, epochFresh when the constellation is private] }.
//   members  { did: { role, seq } }, role 'owner' | 'admin' | 'member'.
//   epoch    { n, id }: the number and event id of the last key change that was taken (n 0, id null: none yet).
//   epochPending  the people who came since the last key change, in the order they came (a key change for an 'add' is made for these only).
//   epochFresh    true when somebody has left since the last key change: the next one must be a FRESH key for everybody left, never a step on from the last.
//   disputed [{ seq, error }]: an event that did not apply (it still takes a number in the log, as at the host).
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-did.js') : root.keoDid, node ? require('./keo-epoch.js') : root.keoEpoch, node ? require('./keo-cxpost.js') : root.keoCxPost, node ? require('./keo-cxroom.js') : root.keoCxRoom);
  if (node) module.exports = api; else root.keoCxState = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd, ke, cp, cr) {
  'use strict';

  var TYPES = ['genesis', 'member-add', 'member-join', 'member-remove', 'owner-add', 'post', 'epoch', 'room-set', 'room-archive'];
  var JOIN_POLICIES = ['open', 'invite'];
  var ROLES = ['member', 'admin'];
  // The most owners one constellation may have: the host's figure (lib/clog.js). Whether an owner of a ROOM may be taken off, and an admin of one may make herself an owner, depends on who
  // is still in the room's parent, which only the home host knows; here those two are the plain owner's rule, so a log the host took is never refused by this reader for them.
  var MAX_OWNERS = 8;
  var MAX_TEXT = 8000, MAX_SEALED_BYTES = MAX_TEXT * 4;
  // The most people a private constellation may hold: the most one key change may be made for (the same figure the library and the host use).
  var MAX_SEALED_MEMBERS = ke.MAX_SEALS;

  // The host's rule for a constellation's name (keo-server lib/names.js nameError, RESERVED and NAME_RE), copied: whether the first event applies depends on it.
  // The agreement test compares this with the host's on a long list of names, so that a change there that is not made here is found.
  var RESERVED = ['www', 'c', 'api', 'mail', 'admin', 'root', 'keo', 'relay', 'turn', 'stun', 'static', 'assets', 'host', 'hosts', 'help', 'support',
    'about', 'login', 'logout', 'register', 'signin', 'signup', 'inbox', 'outbox', 'me', 'new', 'settings', 'status', 'federation',
    'wellknown', 'well-known', 'ns', 'ns1', 'ns2', 'smtp', 'imap', 'ftp', 'cdn', 'files', 'blog', 'dev', 'test', 'null', 'undefined'];
  var NAME_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
  function nameError(name) {
    if (typeof name !== 'string') return 'A name is text.';
    if (!NAME_RE.test(name)) return 'A name is 3 to 32 letters (a-z), digits and hyphens, and starts and ends with a letter or a digit.';
    if (name.indexOf('--') >= 0) return 'A name has no double hyphen.';
    if (RESERVED.indexOf(name) >= 0) return 'That name is kept for the host.';
    return null;
  }

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function exactKeys(o, allowed) { return Object.keys(o).every(function (k) { return allowed.indexOf(k) >= 0; }); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function ownerCount(state) { var n = 0; for (var d in state.members) if (has(state.members, d) && state.members[d].role === 'owner') n++; return n; }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  // A new state for a constellation whose home is `host` (the host's name as it writes it, e.g. "example.org"): nothing in it until the first event.
  function emptyState(host) {
    return { host: host, cx: null, name: null, policy: null, seq: 0, disputed: [], seen: {}, members: {} };
  }

  // Why an event cannot be applied, or { ok: true, effect } with the change to make. Reads `state` and changes nothing.
  async function judge(state, ev) {
    var fail = function (m) { return { ok: false, error: m }; };
    var who = ev.who, id = ev.id, seq = state.seq + 1;
    if (TYPES.indexOf(ev.type) < 0) return fail('That is not a kind of event.');
    if (!isObj(ev.body)) return fail('That event has no body.');
    if (has(state.seen, id)) return fail('That event is already in the log.');
    var me = has(state.members, who) ? state.members[who] : undefined;
    var effect, b = ev.body;
    if (ev.type === 'genesis') {
      if (state.seq !== 0) return fail('A constellation is started once.');
      if (ev.cx !== null) return fail('A first event belongs to no constellation yet.');
      if (!exactKeys(b, ['name', 'host', 'policy', 'parent', 'room']) || !isObj(b.policy) || !exactKeys(b.policy, ['join', 'sealed', 'history'])) return fail('That constellation is not described properly.');
      var ne = nameError(b.name);
      if (ne) return fail(ne);
      if (b.host !== state.host) return fail('That constellation names another host as its home.');
      if (JOIN_POLICIES.indexOf(b.policy.join) < 0) return fail('That is not a way to join.');
      for (var i = 0, ks = ['sealed', 'history']; i < ks.length; i++) if (b.policy[ks[i]] !== undefined && typeof b.policy[ks[i]] !== 'boolean') return fail('That constellation is not described properly.');
      if (b.policy.history && !b.policy.sealed) return fail('Only a private constellation has a past to share with new members.');
      // A room names the constellation it belongs to. Only the HOME HOST can see that constellation's people, so the host's checks of the link (who may start a room,
      // who may be in it, a private parent's room being private) are not made here, as for any reader that holds the log alone: only the shape is.
      if (b.parent !== undefined) {
        var pe = typeof b.parent === 'string' ? nameError(b.parent) : 'A room names the constellation it belongs to.';
        if (pe) return fail(pe);
      }
      if (b.room !== undefined) {
        if (b.parent === undefined) return fail('Only a room has those settings.');
        if (!isObj(b.room) || !exactKeys(b.room, cr.MECHANICS)) return fail('That room is not described properly.');
        var rw = cr.mechanicsError(b.room);
        if (rw) return fail(rw);
      }
      // the state holds only what is on: a constellation that is not private carries none of the key fields
      effect = function (s) {
        s.cx = id; s.name = b.name; s.policy = { join: b.policy.join };
        if (b.parent !== undefined) s.parent = b.parent;
        if (b.room !== undefined) { var m = cr.mechanicsOf(b.room); if (Object.keys(m).length) s.room = m; }
        if (b.policy.sealed) { s.policy.sealed = true; if (b.policy.history) s.policy.history = true; s.epoch = { n: 0, id: null }; s.epochPending = []; s.epochFresh = false; }
        s.members[who] = { role: 'owner', seq: seq };
      };
    } else {
      if (state.cx === null) return fail('There is no constellation yet.');
      if (ev.cx !== state.cx) return fail('That event is for another constellation.');
      // Copied from the host: an ARCHIVED room is read-only until it is restored. Leaving, taking somebody off, making an owner and a key change are still taken.
      if (state.archived && (ev.type === 'post' || ev.type === 'member-add' || ev.type === 'member-join' || ev.type === 'room-set')) return fail('This room is archived. Restore it first.');
      if (ev.type === 'member-add') {
        if (!exactKeys(b, ['did', 'role']) || !kd.parseDid(b.did)) return fail('That does not say who to add.');
        var role = b.role === undefined ? 'member' : b.role;
        if (ROLES.indexOf(role) < 0) return fail('That is not a role.');
        if (!me || (me.role !== 'owner' && me.role !== 'admin')) return fail('Only an owner or an admin may add somebody.');
        if (role === 'admin' && me.role !== 'owner') return fail('Only the owner may add an admin.');
        if (has(state.members, b.did)) return fail('That person is already in.');
        if (state.policy.sealed && Object.keys(state.members).length >= MAX_SEALED_MEMBERS) return fail('This private constellation already holds as many people as it may.');
        effect = function (s) { s.members[b.did] = { role: role, seq: seq }; if (s.policy.sealed) s.epochPending.push(b.did); };
      } else if (ev.type === 'member-join') {
        if (!exactKeys(b, [])) return fail('A join says nothing more.');
        if (state.policy.join !== 'open') return fail('This constellation is joined by invitation.');
        if (me) return fail('You are already in.');
        if (state.policy.sealed && Object.keys(state.members).length >= MAX_SEALED_MEMBERS) return fail('This private constellation already holds as many people as it may.');
        // The host reads the joiner's own verified identity and refuses a join with no mail key published (a key change could never be made for them). Here that fact
        // is GIVEN, as `ev.keyed`: only the caller that checked the statement knows it. Anything but true is taken as no key, so a caller that forgets it fails shut.
        if (state.policy.sealed && ev.keyed !== true) return fail('To join a private constellation your identity must have a mail key published; the key is how the group key reaches you.');
        effect = function (s) { s.members[who] = { role: 'member', seq: seq }; if (s.policy.sealed) s.epochPending.push(who); };
      } else if (ev.type === 'member-remove') {
        if (!exactKeys(b, ['did']) || !kd.parseDid(b.did)) return fail('That does not say who to remove.');
        var target = has(state.members, b.did) ? state.members[b.did] : undefined;
        if (!target) return fail('That person is not in.');
        var self = b.did === who;
        if (target.role === 'owner') {
          // an owner leaves or is taken off only while another owner remains, and only an owner takes one off
          if (ownerCount(state) < 2) return fail('The owner cannot be removed or leave.');
          if (!self && (!me || me.role !== 'owner')) return fail('You may not remove that person.');
        } else if (!self && !(me && (me.role === 'owner' || (me.role === 'admin' && target.role === 'member')))) return fail('You may not remove that person.');
        effect = function (s) { delete s.members[b.did]; if (s.policy.sealed) { s.epochPending = s.epochPending.filter(function (d) { return d !== b.did; }); s.epochFresh = true; } };
      } else if (ev.type === 'owner-add') {
        if (!exactKeys(b, ['did']) || !kd.parseDid(b.did)) return fail('That does not say who to make an owner.');
        var newOwner = has(state.members, b.did) ? state.members[b.did] : undefined;
        if (!newOwner) return fail('That person is not in.');
        if (newOwner.role === 'owner') return fail('That person is already an owner.');
        if (ownerCount(state) >= MAX_OWNERS) return fail('A constellation may have at most ' + MAX_OWNERS + ' owners.');
        // an admin may make HERSELF an owner (the host allows it only for a room whose owners have all left its parent); nobody else but an owner may make one
        if ((!me || me.role !== 'owner') && !(me && me.role === 'admin' && b.did === who)) return fail('Only an owner may make somebody an owner.');
        effect = function (s) { s.members[b.did] = { role: 'owner', seq: newOwner.seq }; };
      } else if (ev.type === 'epoch') {
        if (!state.policy.sealed) return fail('This constellation is not private, so it has no key.');
        if (!me || (me.role !== 'owner' && me.role !== 'admin')) return fail('Only an owner or an admin may change the key.');
        var last = state.epoch, why = ke.epochError(b, { space: state.cx, epoch: last.n + 1, prev: last.id, maxSeals: MAX_SEALED_MEMBERS });
        if (why) return fail('That key change ' + why + '.');
        if (b.history !== !!state.policy.history) return fail('That key change does not keep to whether new members read the past.');
        var expected;
        if (b.reason === 'add') {
          if (state.epochFresh) return fail('Somebody has left, so the key must be made fresh, not stepped on.');
          expected = state.epochPending.slice().sort();
        } else expected = Object.keys(state.members).sort();
        var wrong = b.reason === 'add' ? 'That key change must give the key to exactly the people added since the last one.' : 'That key change must give the key to everybody who is in.';
        var theirs = null;
        try { theirs = expected.length ? await ke.membersHash(expected) : null; } catch (e) { theirs = null; }
        if (theirs === null || b.members.count !== expected.length || b.members.hash !== theirs) return fail(wrong);
        effect = function (s) { s.epoch = { n: b.epoch, id: id }; s.epochPending = []; s.epochFresh = false; };
      } else if (ev.type === 'room-archive') {
        // Copied from the host: archiving takes a room off every list and makes it read-only, restoring undoes it; by the room's owner or an admin; only a change.
        if (state.parent === undefined) return fail('Only a room can be archived.');
        if (!me || (me.role !== 'owner' && me.role !== 'admin')) return fail('Only an owner or an admin may archive or restore the room.');
        if (!exactKeys(b, ['archived']) || typeof b.archived !== 'boolean') return fail('That is not an archive or a restore.');
        if (b.archived === !!state.archived) return fail(b.archived ? 'This room is already archived.' : 'This room is not archived.');
        effect = function (s) { if (b.archived) s.archived = true; else delete s.archived; };
      } else if (ev.type === 'room-set') {
        // Copied from the host (keo-server lib/clog.js): the settings of a room, all at once, by its owner or an admin; the look in the clear in a room that is
        // not private, a sealed body checked for shape and key as a post is in a private one.
        if (state.parent === undefined) return fail('Only a room has settings.');
        if (!me || (me.role !== 'owner' && me.role !== 'admin')) return fail('Only an owner or an admin may change the room.');
        var sealedRoom = !!state.policy.sealed;
        if (!exactKeys(b, sealedRoom ? ['voice', 'video', 'ephemeral', 'join', 'sealed'] : ['voice', 'video', 'ephemeral', 'join', 'title', 'activity', 'pinned'])) return fail('That is not a change to a room.');
        var mw = cr.mechanicsError(b);
        if (mw) return fail(mw);
        if (b.join !== undefined && JOIN_POLICIES.indexOf(b.join) < 0) return fail('That is not a way to join.');
        if (sealedRoom) {
          if (ke.bodyError(b.sealed, cr.MAX_LOOK_BYTES)) return fail('That is not a change to a room.');
          if (state.epoch.n === 0) return fail('This room has no key yet.');
          if (state.epochFresh || state.epochPending.length) return fail('The key has not been renewed since people came or left; try again in a moment.');
          if (b.sealed.epoch !== state.epoch.n) return fail('That change is sealed under another key.');
        } else {
          var look = {};
          for (var li = 0; li < cr.LOOK_FIELDS.length; li++) if (b[cr.LOOK_FIELDS[li]] !== undefined) look[cr.LOOK_FIELDS[li]] = b[cr.LOOK_FIELDS[li]];
          var lw = cr.lookError(look);
          if (lw) return fail(lw);
        }
        effect = function (s) { var m = cr.mechanicsOf(b); m.look = seq; s.room = m; if (b.join !== undefined) s.policy.join = b.join; };
      } else {
        // a post: it changes nobody's place and no key, so its effect here is only that it counted
        if (!me) return fail('Only a member may post.');
        if (state.room && state.room.ephemeral) return fail('This room does not keep its chat.');
        if (state.policy.sealed) {
          if (!exactKeys(b, ['kind', 'sealed']) || b.kind !== 'sealed' || ke.bodyError(b.sealed, MAX_SEALED_BYTES)) return fail('That is not a post.');
          if (state.epoch.n === 0) return fail('This constellation has no key yet.');
          if (state.epochFresh || state.epochPending.length) return fail('The key has not been renewed since people came or left; try again in a moment.');
          if (b.sealed.epoch !== state.epoch.n) return fail('That post is sealed under another key.');
        } else if (isObj(b) && b.kind === 'card') {
          // A public post: a postcard in the clear. Copied from the host (keo-server lib/clog.js): the shape by the card checker, the size by the limit a
          // sealed post has. The agreement test feeds both the same events.
          if (!exactKeys(b, ['kind', 'card'])) return fail('That is not a post.');
          var cardWhy = cp.cardError(b.card);
          if (cardWhy) return fail(cardWhy);
          if (new TextEncoder().encode(JSON.stringify(b.card)).length > cp.MAX_POST_BYTES) return fail('That card is too long to post.');
        } else if (isObj(b) && b.kind === 'note') {
          // What a public constellation says about itself, its next event and the answers to it, in the clear: copied from the host, role rule included (an owner or an admin as they
          // are when the entry arrives). A room keeps none.
          if (!exactKeys(b, ['kind', 'note'])) return fail('That is not a post.');
          if (state.parent !== undefined) return fail('A cluster does not keep a description or a next event. Only a constellation does.');
          var noteWhy = cp.noteError(b.note, me.role);
          if (noteWhy) return fail(noteWhy);
        } else if (!exactKeys(b, ['kind', 'text']) || b.kind !== 'text' || typeof b.text !== 'string' || b.text.length < 1 || b.text.length > MAX_TEXT) return fail('That is not a post.');
        effect = function () {};
      }
    }
    return { ok: true, effect: function (s) { effect(s); s.seen[id] = seq; } };
  }

  // Takes the next event of the log, in the order the host numbered them. `ev` is { id, type, cx, who, body }: the event's id (43 characters), its type, the
  // constellation it says it belongs to (null for the first), the DID that made it and its body, all already proved by the caller.
  // -> { ok: true, state, applied, error? }: an event that cannot apply still takes its place in the numbering and is written to state.disputed, as at the host;
  //    { ok: false, error }: `ev` or `state` is not usable at all (nothing changes).
  // By default `state` is left as it was and the answer holds a copy; with { inPlace: true } the answer IS `state`, changed (a refusal still changes only
  // `seq` and `disputed`; an exception inside leaves it as it was, because nothing is written before every check has passed).
  async function apply(state, ev, opts) {
    if (!isObj(state) || typeof state.seq !== 'number' || !isObj(state.members) || !isObj(state.seen)) return { ok: false, error: 'That is not a constellation state.' };
    if (!isObj(ev) || typeof ev.type !== 'string' || typeof ev.id !== 'string' || typeof ev.who !== 'string' || (ev.cx !== null && typeof ev.cx !== 'string')) return { ok: false, error: 'That is not an event.' };
    var j = await judge(state, ev);
    var next = opts && opts.inPlace ? state : clone(state);
    next.seq = state.seq + 1;
    if (!j.ok) { next.disputed.push({ seq: next.seq, error: j.error }); return { ok: true, state: next, applied: false, error: j.error }; }
    j.effect(next);
    return { ok: true, state: next, applied: true };
  }

  // Replays events in order from nothing. -> { ok: true, state } or { ok: false, error, at } (`at` counts from 1).
  async function replay(host, events) {
    var state = emptyState(host);
    for (var i = 0; i < events.length; i++) {
      var r = await apply(state, events[i], { inPlace: true });
      if (!r.ok) return { ok: false, error: r.error, at: i + 1 };
      state = r.state;
    }
    return { ok: true, state: state };
  }

  // What the next key change must be, if one is due now. A private constellation needs one when it has none yet, when somebody has left since the last
  // (a FRESH key for everybody left), or when people came since the last (a step on from it, sealed to the new people only). Posts are refused until it is made.
  // -> { sealed: false } (not a private constellation: no key at all)
  //    { sealed: true, due: false } (the key is current)
  //    { sealed: true, due: true, reason: 'create' | 'remove' | 'add', sealedTo: [DIDs, strictly ascending], epoch: n + 1, prev: id or null, history }
  // 'remove' stands for every fresh key made after a departure; a person who just wants a new key ('rekey') is not a due change and is not planned here.
  // `sealedTo` is exactly the list the host will accept for that reason, in the order the library wants it. The list is empty only for an 'add' that has nobody
  // to add, which is never due.
  function plan(state) {
    if (!state || !state.policy || !state.policy.sealed) return { sealed: false };
    var ep = state.epoch, all = Object.keys(state.members).sort();
    var out = { sealed: true, due: true, epoch: ep.n + 1, prev: ep.id, history: !!state.policy.history };
    if (ep.n === 0) { out.reason = 'create'; out.sealedTo = all; return out; }
    if (state.epochFresh) { out.reason = 'remove'; out.sealedTo = all; return out; }
    if (state.epochPending.length) { out.reason = 'add'; out.sealedTo = state.epochPending.slice().sort(); return out; }
    return { sealed: true, due: false };
  }

  // Whether a sealed post may be made now (the host's rule for taking one in): a key exists and nothing has changed in who is in since it was made, and the
  // constellation is not a room that keeps no chat.
  function canPost(state) {
    return !!state && !!state.policy && !!state.policy.sealed && state.epoch.n > 0 && !state.epochFresh && state.epochPending.length === 0 && !(state.room && state.room.ephemeral) && !state.archived;
  }

  return { MAX_OWNERS: MAX_OWNERS, MAX_SEALED_MEMBERS: MAX_SEALED_MEMBERS, nameError: nameError, emptyState: emptyState, apply: apply, replay: replay, plan: plan, canPost: canPost };
});
