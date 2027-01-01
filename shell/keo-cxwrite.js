// Making, joining and adding people to a constellation, and giving out its key: the shell's WRITING side (the reading side is keo-cxlog.js / keo-cxview.js).
// Loaded as a plain script in the shell page (window.keoCxWrite) and require()d by tests/keo-cxwrite-test.js, which runs the rules below against stand-ins.
//
// What it decides, and what it does not. It decides WHETHER an event may be sent (a name that is free, a person who may do it, a mail key where the host will
// ask for one) and says why not in plain words BEFORE a passkey is asked, and it makes the key change that follows a private constellation's genesis, an add
// or a departure. Signing, sending and checking the host's receipt are keo-hostclient.js `sendEvent`; the plain-words question the person answers first is the
// bridge op's (shell.js), as for claiming a name. The host re-checks every rule here (keo-server lib/clog.js `judge`), so a rule this file gets wrong costs a
// refusal from the host, never a wrong log.
//
// Five acts, each one request of the person:
//   create    a constellation: the genesis, and for a private one its first key change (so ONE passkey prompt covers both: the certificate for the host is kept
//             for the session). If the genesis is taken and the key change then fails, the constellation exists with no key and says so; `keychange` makes it.
//   join      an OPEN constellation, as oneself.
//   invite    a friend (somebody this device holds as a friend: the log book has their identity log, which a private constellation needs for their mail key).
//   keychange the key change the log says is due, for an owner or an admin: 'create' (the first key), 'add' (stepped on from the key held, sealed to the people
//             added since) or 'remove' (a FRESH key for everybody left). Never made by itself: it needs a prompt for the certificate in most sessions anyway.
//   dropLeft  the people who left the constellation a private cluster belongs to, taken off the cluster's list one by one, then its key made again (keo-cxleft.js)
//   makeOwner an owner makes somebody who is already in an owner too (`owner-add`); takeOver: an admin of a cluster whose every owner has left its parent makes HERSELF one.
//             Both ask the person first, as `post` does; neither touches a key (the person already holds it)
//   post      a postcard in a constellation: sealed under the group key held on this device when it is private, sent in the clear when it is not (keo-cxpost.js). The
//            question is part of the act (see `post`).
//   makeRoom  a ROOM in a constellation the person owns or administers (keo-cxroom.js): a constellation of its own whose genesis names the parent, with the
//             mechanics (voice, video, whether its chat is kept) and, if private, its first key. The question is part of the act, as for `post`.
//   aboutSet  what a PRIVATE constellation says about itself (its description, shown in the lounge's quick info panel), by an owner or an admin: one sealed post of the kind
//             'about' (keo-cxpost.js). Readers believe only an entry whose author was an owner or an admin when the host took it (keo-cxfeed.js aboutText), so this refuses anybody
//             else here in words, but the rule is the readers', not the host's: the host cannot tell this post from any other. The question is part of the act; no rate slot (an
//             owner changing a description is not a reaction or a line of chat, and each change asks the person).
//   eventSet  THE NEXT EVENT of a PRIVATE constellation (title, date and time, place), by an owner or an admin: one sealed post of the kind 'event' (keo-cxpost.js), or the removal of
//             it. A change names the entry that began the event (`of`), so the answers stay with it; an entry that names nothing is a new event. Readers believe only an entry whose
//             author was an owner or an admin when the host took it (keo-cxfeed.js eventState), so this refuses anybody else here in words, but the rule is the readers', not the host's.
//             The question is part of the act and is asked every time; no rate slot.
//   rsvp      a member's answer to the next event (going, maybe, can't go): one sealed post of the kind 'rsvp' that names the entry that began the event. The latest answer of a person
//             is theirs. Held to ten a minute and a hundred a day in one constellation (each answer is an entry in a log that only grows); the question is the caller's to ask once
//             for a constellation, as for a reaction.
//   roomSet   a room's settings and look, all at once, in one `room-set` event: in the clear in a room that is not private, sealed under the room's key in a
//             private one. The question is part of the act.
//   archive   a room taken off every list and made read-only, or brought back (`room-archive`): by the room's owner or an admin, nothing deleted, nothing sealed (no
//             key is asked). The question is part of the act.
// A person who is not registered with the host (has no name there) CAN be added or can join: the host asks for a verified identity log and a device certificate,
// not for a name. Who may do what, a private constellation's mail-key rule and the cap of 300 are the host's, copied in keo-cxstate.js.
//
// A key is never handed to the world and never kept here: it is made by keo-epoch.js makeEpoch, kept by keo-epochkeys.js `put` only AFTER the host took the key
// change, and overwritten when this file is done with it.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-did.js') : root.keoDid);
  if (node) module.exports = api; else root.keoCxWrite = api.make(api.pageDeps(root));
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd) {
  'use strict';
  var enc = new TextEncoder();

  var JOINS = ['open', 'invite'];
  function say(m) { return new Error(m); }
  function sentenceOf(e, fallback) { return e && typeof e.message === 'string' && e.message ? e.message : fallback; }
  function wipe(b) { if (b && b.fill) b.fill(0); }
  function mayChangeKey(me) { return !!me && (me.role === 'owner' || me.role === 'admin'); }
  // A host that was made before a constellation could keep a description, an event or an answer in the clear refuses the whole post as "That is not a post." (its only rule for a body it
  // does not know). It is the one reply that says the host is behind, not the person, so it is told in words; every other refusal is the host's own sentence, as it always was.
  var HOST_BEHIND = 'This host does not keep a description, an event or answers to one yet (it refused them as "That is not a post."). Whoever runs it has to update it first. Nothing was changed.';

  // d: the pieces this file works with (the page's are in pageDeps; the tests give stand-ins).
  //   self() -> { did, label }         parse(text) -> { ok, host, name, address } | { ok: false, error }        nameError(n), hostError(h) -> sentence | null
  //   read({ host, name }) -> { reader, copy } or rejects (`notFound` when the host has none)       send(args) -> { id, seq, cx }   (hostclient sendEvent)
  //   ownLog() -> this identity's log        bookLog(did) -> the log book's verified log of somebody, or null        friend(did) -> { did, name } | null
  //   prepare() (optional: makes `friend` ready)   canPublishOwn() -> boolean             keys: { put(space, epoch, bytes), get(space, epoch) }     list: { add({ host, name }) }     changed()
  //   now() (optional: milliseconds, for how fast reactions go; the page's is the clock)
  //   epoch: keo-epoch.js        ready: keo-cxready.js        post: keo-cxpost.js (cardError, excerpt, toBytes, sealPost)        room: keo-cxroom.js (rooms only)
  function make(d) {
    async function lookup(host, name) {
      try { return { exists: true, got: await d.read({ host: host, name: name }) }; }
      catch (e) { if (e && e.notFound) return { exists: false }; throw e; }
    }
    // Reads a constellation that must be there.
    async function mustRead(p) {
      try { return await d.read({ host: p.host, name: p.name }); }
      catch (e) {
        if (e && e.notFound) throw say('The host ' + p.host + ' has no constellation named ' + p.name + '. Check the address with the person who gave it to you.');
        throw e;
      }
    }
    async function ownKey(me) {
      var r = await d.ready.addCheck(me.did, { logOf: function () { return d.ownLog(); }, self: me.did, canPublishOwn: await d.canPublishOwn() });
      if (!r.ok) throw say(r.sentence);
      return r.encryption;
    }
    async function kept(p) {
      try { await d.list.add({ host: p.host, name: p.name }); d.changed(); return null; }
      catch (e) { return 'It could not be put on your list: ' + sentenceOf(e, 'this device could not keep it.'); }
    }

    // Makes the key change `plan` describes and sends it; keeps the key AFTER the host took it. o: { host, name, cx, plan, recipients, via? }.
    // plan = { reason: 'create' | 'add' | 'remove', epoch, prev, history }; recipients as keo-epoch.js makeEpoch wants them.
    async function giveKey(o) {
      var p = o.plan, previous = null, made = null;
      try {
        if (p.reason === 'add' || (p.history && p.epoch > 1)) {
          previous = await d.keys.get(o.cx, p.epoch - 1);
          if (!previous) throw say('This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.');
        }
        made = await d.epoch.makeEpoch({ space: o.cx, epoch: p.epoch, prev: p.prev, reason: p.reason, history: !!p.history, previousKey: previous || undefined, recipients: o.recipients });
        await d.send({ host: o.host, name: o.name, type: 'epoch', cx: o.cx, body: made.body, copies: made.copies, via: o.via });
        try { await d.keys.put(o.cx, p.epoch, made.key); }
        catch (e) { throw say('The host took the key change, but this device could not keep the key (' + sentenceOf(e, 'it could not be stored') + '). Open the keys that wait for you (Approve) to get it back.'); }
      } finally { wipe(previous); if (made) wipe(made.key); }
    }

    // args: { name, host, join: 'open' | 'invite', sealed?, history?, via? }
    // -> { address, cx, sealed, keyed, problem }. `keyed` is false for a private one whose key change failed (`problem` says why; the constellation exists).
    async function create(args) {
      var me = await d.self(), a = args || {};
      var name = String(a.name == null ? '' : a.name).trim().toLowerCase(), host = String(a.host == null ? '' : a.host).trim().toLowerCase();
      var why = d.nameError(name) || d.hostError(host);
      if (why) throw say(why);
      if (JOINS.indexOf(a.join) < 0) throw say('Say whether anyone may join or only the people you add.');
      var sealed = a.sealed === true, history = a.history === true;
      if (history && !sealed) throw say('Only a private constellation can let new people read what came before.');
      if ((await lookup(host, name)).exists) throw say('The host ' + host + ' already has a constellation named ' + name + '.');
      var mine = sealed ? await ownKey(me) : null;
      var policy = { join: a.join };
      if (sealed) { policy.sealed = true; if (history) policy.history = true; }
      var g = await d.send({ host: host, name: name, type: 'genesis', cx: null, body: { name: name, host: host, policy: policy }, via: a.via });
      return afterGenesis({ host: host, name: name, cx: g.cx, sealed: sealed, history: history, me: me, mine: mine, via: a.via, what: 'constellation' });
    }
    // What follows a genesis the host took, for a constellation and for a room alike: put it on the person's list and, if private, make its first key.
    // o: { host, name, cx, sealed, history, me, mine (the person's own mail key, when sealed), via?, what ('constellation' | 'room') }.
    async function afterGenesis(o) {
      var out = { address: o.host + '/c/' + o.name, cx: o.cx, sealed: o.sealed, keyed: false, problem: null };
      var listed = await kept({ host: o.host, name: o.name });
      if (!o.sealed) { out.problem = listed; return out; }
      try {
        await giveKey({ host: o.host, name: o.name, cx: o.cx, plan: { reason: 'create', epoch: 1, prev: null, history: o.history }, recipients: [{ did: o.me.did, encryption: o.mine }], via: o.via });
        out.keyed = true;
        d.changed();
        out.problem = listed;
      } catch (e) {
        out.problem = 'The ' + o.what + ' was made, but its key was not: ' + sentenceOf(e, 'the key could not be made.') + ' Nobody can post until a key is made. Give the key from the Constellations window to try again.';
      }
      return out;
    }

    // The settings of a room from what was asked: voice, video and ephemeral each yes or no (a flag left out is off, as the host reads it). -> { flags } with
    // only the ones that are ON, or { error } (a sentence).
    function mechanics(a) {
      var flags = {};
      for (var i = 0; i < d.room.MECHANICS.length; i++) {
        var k = d.room.MECHANICS[i];
        if (a[k] !== undefined && typeof a[k] !== 'boolean') return { error: 'Voice, video and keeping the chat are each yes or no.' };
        if (a[k] === true) flags[k] = true;
      }
      var why = d.room.mechanicsError(flags);
      return why ? { error: why } : { flags: flags };
    }

    // A ROOM in a constellation. args: { parent (its address), name, join: 'open' | 'invite', sealed?, history?, voice?, video?, ephemeral?, confirm, via? }
    // -> { address, parent, cx, sealed, keyed, problem }  (as `create`: `keyed` is false for a private room whose first key failed; the room then exists).
    // The room lives on its parent's host. Everything the host would refuse is refused here first, BEFORE the question, in words: the parent must be there and not
    // itself a room, the person its owner or an admin, the room's name free, and a room of a private parent private too (`sealed` left out follows the parent;
    // saying it is not private is refused). `confirm(what)` is the bridge op's question and is required, as for `post`.
    async function makeRoom(args) {
      var me = await d.self(), a = args || {}, pp = d.parse(a.parent);
      if (!pp.ok) throw say(pp.error);
      if (typeof a.confirm !== 'function') throw say('A room is not made without asking the person first.');
      var name = String(a.name == null ? '' : a.name).trim().toLowerCase(), why = d.nameError(name);
      if (why) throw say(why);
      if (JOINS.indexOf(a.join) < 0) throw say('Say whether anyone in the group may join or only the people you add.');
      if (a.sealed !== undefined && typeof a.sealed !== 'boolean') throw say('Say whether the room is private.');
      var mech = mechanics(a);
      if (mech.error) throw say(mech.error);
      var got = await mustRead(pp), pinfo = got.reader.info();
      if (pinfo.parent !== undefined) throw say('A room cannot hold rooms, and ' + pp.address + ' is a room.');
      if (!mayChangeKey(pinfo.members[me.did])) throw say('Only an owner or an admin of ' + pp.address + ' may make a room in it.');
      var parentSealed = !!(pinfo.policy && pinfo.policy.sealed), sealed = a.sealed === undefined ? parentSealed : a.sealed, history = a.history === true;
      if (parentSealed && !sealed) throw say('A room of a private constellation is private too.');
      if (history && !sealed) throw say('Only a private room can let new people read what came before.');
      if ((await lookup(pp.host, name)).exists) throw say('The host ' + pp.host + ' already has a constellation named ' + name + '.');
      var mine = sealed ? await ownKey(me) : null;
      var policy = { join: a.join };
      if (sealed) { policy.sealed = true; if (history) policy.history = true; }
      var body = { name: name, host: pp.host, policy: policy, parent: pp.name };
      if (Object.keys(mech.flags).length) body.room = mech.flags;
      var address = pp.host + '/c/' + name;
      var yes = await a.confirm({ address: address, parent: pp.address, join: a.join, sealed: sealed, history: history, voice: !!mech.flags.voice, video: !!mech.flags.video, ephemeral: !!mech.flags.ephemeral });
      if (yes !== true) throw say('Not made: it was not confirmed.');
      var g = await d.send({ host: pp.host, name: name, type: 'genesis', cx: null, body: body, via: a.via });
      var out = await afterGenesis({ host: pp.host, name: name, cx: g.cx, sealed: sealed, history: history, me: me, mine: mine, via: a.via, what: 'room' });
      out.parent = pp.address;
      return out;
    }

    // A room's settings and look, all at once. args: { address, voice?, video?, ephemeral?, join?, look?: { title?, activity?, pinned? }, confirm, via? }
    // -> { address, id, seq }. EVERYTHING is stated each time, as the host reads it: a flag or a look field left out is off or cleared, and `join` left out is unchanged.
    // The question says what the room will be afterwards, so a caller that forgot a field is seen. In a room that is not private the look goes in the clear; in a
    // private one it is sealed under the room's key (the plaintext is { v: 1, kind: 'room-look', ...look }, at most keo-cxroom.js MAX_LOOK_BYTES) with the person as the
    // author in the sealed header, and needs the CURRENT key, which this device must hold. The key is read AFTER the answer and overwritten as soon as the look is sealed.
    async function roomSet(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('A room is not changed without asking the person first.');
      var mech = mechanics(a);
      if (mech.error) throw say(mech.error);
      if (a.join !== undefined && JOINS.indexOf(a.join) < 0) throw say('Say whether anyone in the group may join or only the people you add.');
      var look = a.look === undefined ? {} : a.look, lw = d.room.lookError(look);
      if (lw) throw say(lw);
      look = d.room.lookOf(look);
      var got = await mustRead(p), info = got.reader.info();
      if (info.parent === undefined) throw say(p.address + ' is not a room.');
      if (!mayChangeKey(info.members[me.did])) throw say('Only an owner or an admin may change the room.');
      if (info.archived) throw say('This room is archived, so its settings cannot be changed. Restore it first.');
      var sealed = !!(info.policy && info.policy.sealed), n = 0, noKey = 'This device does not hold the room\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
      if (sealed) {
        n = info.epoch.n;
        if (n === 0) throw say('This room has no key yet. ' + 'Give the key from the Constellations window first.');
        if (info.epochFresh || info.epochPending.length) throw say('People have come or left since the last key was made, so the key must be renewed first. Give the key from the Constellations window.');
        var held = await d.keys.get(info.cx, n);
        if (!held) throw say(noKey);
        wipe(held);
      }
      var yes = await a.confirm({ address: p.address, parent: info.parent, join: a.join === undefined ? (info.policy.join === 'open' ? 'open' : 'invite') : a.join, sealed: sealed,
        voice: !!mech.flags.voice, video: !!mech.flags.video, ephemeral: !!mech.flags.ephemeral, look: JSON.parse(JSON.stringify(look)) });
      if (yes !== true) throw say('Not changed: it was not confirmed.');
      var body = Object.assign({}, mech.flags);
      if (a.join !== undefined) body.join = a.join;
      if (!sealed) Object.assign(body, look);
      else {
        var key = await d.keys.get(info.cx, n), bytes = null;
        if (!key) throw say(noKey);
        try {
          bytes = enc.encode(JSON.stringify(Object.assign({ v: 1, kind: d.room.LOOK_KIND }, look)));
          if (bytes.length > d.room.MAX_LOOK_BYTES) throw say('That look is too long to send.');
          body.sealed = await d.epoch.sealBody(key, { space: info.cx, epoch: n, author: me.did }, bytes);
        } catch (e) { throw say(sentenceOf(e, 'That look could not be sealed.')); }
        finally { wipe(key); wipe(bytes); }
      }
      var sent = await d.send({ host: p.host, name: p.name, type: 'room-set', cx: info.cx, body: body, via: a.via });
      return { address: p.address, id: sent.id, seq: sent.seq };
    }

    // Archives a room, or restores it. args: { address, archived (true to archive, false to restore), confirm, via? } -> { address, archived, id, seq }. Read from the log
    // first, so a room that is already in the state asked for, a constellation that is not a room and a person who may not are said in words BEFORE the question; the host
    // and the reducer say the same afterwards (keo-server lib/clog.js, keo-cxstate.js). Nothing is deleted and nothing is sealed, so no key is read.
    async function archive(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('A room is not archived or restored without asking the person first.');
      if (a.archived !== true && a.archived !== false) throw say('Say whether to archive the room or to restore it.');
      var got = await mustRead(p), info = got.reader.info();
      if (info.parent === undefined) throw say(p.address + ' is not a room.');
      if (!mayChangeKey(info.members[me.did])) throw say('Only an owner or an admin may archive or restore the room.');
      if (a.archived && info.archived === true) throw say('This room is already archived.');
      if (!a.archived && info.archived !== true) throw say('This room is not archived.');
      var yes = await a.confirm({ address: p.address, parent: info.parent, archived: a.archived, sealed: !!(info.policy && info.policy.sealed) });
      if (yes !== true) throw say(a.archived ? 'Not archived: it was not confirmed.' : 'Not restored: it was not confirmed.');
      var sent = await d.send({ host: p.host, name: p.name, type: 'room-archive', cx: info.cx, body: { archived: a.archived }, via: a.via });
      return { address: p.address, archived: a.archived, id: sent.id, seq: sent.seq };
    }

    // args: { address, via? } -> { address, cx, sealed, already, problem }
    async function join(args) {
      var me = await d.self(), p = d.parse(args && args.address);
      if (!p.ok) throw say(p.error);
      var got = await mustRead(p), info = got.reader.info();
      if (info.members[me.did]) return { address: p.address, cx: info.cx, sealed: !!info.policy.sealed, already: true, problem: await kept(p) };
      if (info.archived) throw say('This room is archived, so nobody can join it. An owner or an admin can restore it.');
      if (info.policy.join !== 'open') throw say('This constellation is joined by invitation. Ask its owner or an admin to add you.');
      var sealed = !!info.policy.sealed;
      if (sealed) await ownKey(me);
      await d.send({ host: p.host, name: p.name, type: 'member-join', cx: info.cx, body: {}, via: args.via });
      return { address: p.address, cx: info.cx, sealed: sealed, already: false, problem: await kept(p) };
    }

    // args: { address, did, via? } -> { address, did, name, sealed }. `did` must be a friend: the person picked a friend, and a private constellation needs
    // the friend's identity log (for their mail key), which the log book holds for friends only.
    async function invite(args) {
      var me = await d.self(), p = d.parse(args && args.address), did = args && args.did;
      if (!p.ok) throw say(p.error);
      if (typeof did !== 'string' || !kd.parseDid(did)) throw say('That is not somebody who can be added.');
      if (d.prepare) await d.prepare();
      var friend = d.friend(did);
      if (!friend) throw say('Only a friend you have added can be added to a constellation from here.');
      var got = await mustRead(p), info = got.reader.info();
      if (!mayChangeKey(info.members[me.did])) throw say('Only an owner or an admin may add somebody.');
      if (info.archived) throw say('This room is archived, so nobody can be added to it. Restore it first.');
      var who = friend.name || 'That friend';
      if (info.members[did]) throw say(who + ' is already in.');
      var sealed = !!info.policy.sealed;
      if (sealed) {
        var k = await d.ready.addCheck(did, { logOf: function (x) { return d.bookLog(x); }, self: me.did, nameOf: function () { return friend.name || null; } });
        if (!k.ok) throw say(k.sentence);
      }
      await d.send({ host: p.host, name: p.name, type: 'member-add', cx: info.cx, body: { did: did, role: 'member' }, via: args.via });
      d.changed();
      return { address: p.address, did: did, name: friend.name || '', sealed: sealed };
    }

    // The key change the log says is due. args: { address, via? } -> { address, due: false } | { address, due: true, reason, people }
    async function keychange(args) {
      var me = await d.self(), p = d.parse(args && args.address);
      if (!p.ok) throw say(p.error);
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan();
      if (!plan.sealed) throw say('This constellation is not private, so it has no key.');
      if (!plan.due) return { address: p.address, due: false };
      if (!mayChangeKey(info.members[me.did])) throw say('Only an owner or an admin may give out the key.');
      if (d.prepare) await d.prepare();
      var chk = await d.ready.check(plan, {
        logOf: function (x) { return x === me.did ? d.ownLog() : (reader.logOf(x) || d.bookLog(x)); },
        self: me.did, nameOf: function (x) { var f = d.friend(x); return f && f.name ? f.name : null; }, canPublishOwn: await d.canPublishOwn()
      });
      if (!chk.ok) throw say(chk.sentence);
      await giveKey({ host: p.host, name: p.name, cx: info.cx, plan: plan, recipients: chk.recipients, via: args.via });
      d.changed();
      return { address: p.address, due: true, reason: plan.reason, people: plan.sealedTo.length };
    }

    // PEOPLE WHO LEFT THE PARENT of a private cluster: takes them off the cluster's list (one `member-remove` each) and then makes the cluster's key again, so what they hold
    // opens nothing posted from now on. args: { address, confirm, via? } -> { address, removed, keyed, problem }. See keo-cxleft.js for who counts and why.
    // Everything that can be refused is refused in words BEFORE the question (not a private cluster, not an owner or an admin of it, the person no longer in the parent, nobody
    // to take off); the question names the cluster, its parent, the people (as named by the host where it names them) and how many stay, and is required, as for `post`. At most
    // MAX_AT_ONCE people are taken in one act; the rest are found again by the next look. A removal the host refuses stops the act: the ones already taken off stay off (the
    // key is then due, and `keychange` or the Constellations window makes it). The key is made through `keychange`, so its rules are the same; if it fails the people ARE off
    // the list, `keyed` is false and `problem` says why.
    async function dropLeft(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('People are not taken off a list without asking the person first.');
      var got = await mustRead(p), info = got.reader.info();
      if (info.parent === undefined) throw say(p.address + ' is not a cluster, so it has no constellation to have left.');
      if (!info.policy.sealed) throw say(p.address + ' is not private, so it has no key to renew.');
      if (!mayChangeKey(info.members[me.did])) throw say('Only an owner or an admin of ' + p.address + ' may take people off its list.');
      var parent = await mustRead({ host: p.host, name: info.parent }), left = d.left.leftOf(info, parent.reader.info(), me.did);
      if (left.viewerOut) throw say('You are no longer in ' + info.parent + ', so you can do nothing more in ' + p.name + ' except leave it.');
      if (!left.applies) throw say(left.ownerOut ? 'Nobody can be taken off ' + p.address + ' here: its owner has left ' + info.parent + ', and only an owner can take an owner off.' + (left.takeover ? ' You are an admin of it: you can make yourself an owner first.' : '') : 'Nobody who has left ' + info.parent + ' is on the list of ' + p.address + ' for you to take off.' + (left.blocked ? ' Only the owner can take off an admin.' : ''));
      var dids = left.removable.slice(0, d.left.MAX_AT_ONCE), names = {};
      try { var nm = await got.names(dids); names = (nm && nm.names) || {}; } catch (e) { names = {}; }
      var named = dids.map(function (x) { return typeof names[x] === 'string' ? names[x] : null; });
      var total = Object.keys(info.members).length;
      var owners = dids.filter(function (x) { return info.members[x].role === 'owner'; }).length;
      var yes = await a.confirm({ address: p.address, parent: info.parent, host: p.host, count: dids.length, named: named, stays: total - dids.length, more: left.removable.length - dids.length, blocked: left.blocked, owners: owners });
      if (yes !== true) throw say('Not done: it was not confirmed.');
      var removed = 0;
      try {
        for (var i = 0; i < dids.length; i++) {
          await d.send({ host: p.host, name: p.name, type: 'member-remove', cx: info.cx, body: { did: dids[i] }, via: a.via });
          removed++;
        }
      } catch (e) {
        d.changed();
        var stopped = say((removed ? removed + ' of ' + dids.length + ' people were taken off the list of ' + p.address + ', then it stopped: ' : 'Nobody was taken off the list of ' + p.address + ': ') + sentenceOf(e, 'the host refused it.') +
          (removed ? ' The key has not been made again; it is due now. Give the key from the Constellations window.' : ''));
        stopped.touched = removed > 0;      // the log moved: whoever asked must read it again (a refusal before anything was sent leaves everything as it was)
        throw stopped;
      }
      d.changed();
      try {
        await keychange({ address: p.address, via: a.via });
        return { address: p.address, removed: removed, keyed: true, problem: null };
      } catch (e) {
        return { address: p.address, removed: removed, keyed: false, problem: 'The people were taken off, but the key was not made again: ' + sentenceOf(e, 'the key could not be made.') + ' Nobody can post until it is. Give the key from the Constellations window to try again.' };
      }
    }

    // MAKING AN OWNER. args: { address, did, confirm, via? } -> { address, name } (name: what the host calls them, or ''). An owner makes somebody who is already in an owner too: a
    // second owner can take the first off when the first has left the constellation a cluster belongs to, and can renew the key. The refusals the host would make are made
    // here in words BEFORE the question (not an owner, the person not in, already an owner, the most owners, a cluster and the person not in its parent); the question names the
    // person where the host names them and says what an owner can do. Nothing changes about the key: the person holds it already.
    async function makeOwner(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address), did = a.did;
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('Nobody is made an owner without asking the person first.');
      if (typeof did !== 'string' || !kd.parseDid(did)) throw say('That is not somebody who can be made an owner.');
      var got = await mustRead(p), info = got.reader.info(), mine = info.members[me.did];
      if (!mine || mine.role !== 'owner') throw say('Only an owner of ' + p.address + ' may make somebody an owner.');
      var target = info.members[did];
      if (!target) throw say('That person is not in ' + p.address + '.');
      if (target.role === 'owner') throw say('That person is already an owner of ' + p.address + '.');
      var most = d.maxOwners || 8, owners = Object.keys(info.members).filter(function (x) { return info.members[x].role === 'owner'; }).length;
      if (owners >= most) throw say(p.address + ' already has as many owners as it may (' + most + ').');
      if (info.parent !== undefined) {
        var parent = await mustRead({ host: p.host, name: info.parent });
        if (!parent.reader.info().members[did]) throw say('Only people in ' + info.parent + ' may be made owners of ' + p.name + '.');
      }
      var name = '';
      try { var nm = await got.names([did]); name = (nm && nm.names && typeof nm.names[did] === 'string') ? nm.names[did] : ''; } catch (e) { name = ''; }
      var yes = await a.confirm({ address: p.address, host: p.host, name: name || null, role: target.role, parent: info.parent === undefined ? null : info.parent, owners: owners });
      if (yes !== true) throw say('Not done: it was not confirmed.');
      await d.send({ host: p.host, name: p.name, type: 'owner-add', cx: info.cx, body: { did: did }, via: a.via });
      d.changed();
      return { address: p.address, name: name };
    }

    // TAKING OVER A CLUSTER whose every owner has left its parent: an admin who is still in the parent makes HERSELF an owner (`owner-add`; the host allows this one case only),
    // so that somebody who can act is there to take the owners who left off its list and renew a private cluster's key. args: { address, confirm, via? } -> { address }.
    // Refused in words before the question: not a cluster, not an admin of it (an owner already acts; a member cannot), the person is out of the parent too, an owner is still
    // in the parent (then that owner is the one to ask), and the most owners.
    async function takeOver(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('Nobody takes a cluster over without asking the person first.');
      var got = await mustRead(p), info = got.reader.info(), mine = info.members[me.did];
      if (info.parent === undefined) throw say(p.address + ' is not a cluster, so it has no constellation its owners could have left.');
      if (!mine) throw say('You are not in ' + p.address + '.');
      if (mine.role === 'owner') throw say('You are already an owner of ' + p.address + '.');
      if (mine.role !== 'admin') throw say('Only an admin of ' + p.address + ' may take it over.');
      var parent = await mustRead({ host: p.host, name: info.parent }), pm = parent.reader.info().members;
      if (!pm[me.did]) throw say('You are no longer in ' + info.parent + ', so you can do nothing more in ' + p.name + ' except leave it.');
      var owners = Object.keys(info.members).filter(function (x) { return info.members[x].role === 'owner'; });
      if (owners.some(function (x) { return pm[x]; })) throw say(p.address + ' still has an owner in ' + info.parent + '. Ask them: an admin may take a cluster over only when every owner has left ' + info.parent + '.');
      if (owners.length >= (d.maxOwners || 8)) throw say(p.address + ' already has as many owners as it may.');
      var yes = await a.confirm({ address: p.address, host: p.host, parent: info.parent, owners: owners.length, sealed: !!info.policy.sealed });
      if (yes !== true) throw say('Not done: it was not confirmed.');
      await d.send({ host: p.host, name: p.name, type: 'owner-add', cx: info.cx, body: { did: me.did }, via: a.via });
      d.changed();
      return { address: p.address };
    }

    // A postcard in a constellation. args: { address, card, confirm, via? } -> { address, id, seq }.
    // Everything that can be refused is refused BEFORE the question is asked, so nobody says yes to something that cannot be done: the card (keo-cxpost.js
    // cardError, then its size), whether the constellation is private, whether the person is in it, whether a key exists and is current, and whether THIS device holds
    // that key. `confirm(what)` is the question (the bridge op's, shell.js: it must put the shell's own words to the person and resolve true only for a yes); it is
    // required, because a post is never sent without it. The key is read AFTER the answer and overwritten as soon as the card is sealed. Nothing is kept: no copy of
    // the card, no entry on a list, no key, whether the host takes the post or not. A log that moved while the question was open (a new key change) is the host's
    // to refuse, in its own words. Only the epoch the log says is current is sealed for, with the person as the author in the sealed header.
    // A constellation that is NOT private takes the card IN THE CLEAR ({ kind: 'card', card }, the card rebuilt by the checker, never what the world sent): there is no key to
    // hold, so nothing is asked of the key store, and the question says plainly that everybody who can reach the host can read it and that it cannot be taken back.
    async function post(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('A post is not sent without asking the person first.');
      // a card may name a place only when it is going into a SEALED post; a constellation that is not private takes its card in the clear and refuses one with a place (below, before the question)
      var why = d.post.cardError(a.card, true);
      if (why) throw say(why);
      try { d.post.toBytes(a.card).fill(0); } catch (e) { throw say(sentenceOf(e, 'That card cannot be sent.')); }
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan();
      if (!info.members[me.did]) throw say('Only a member of ' + p.address + ' may post in it. Join it first, or ask an owner or an admin to add you.');
      if (info.archived) throw say('This room is archived, so nothing can be posted to it. An owner or an admin can restore it.');
      if (info.room && info.room.ephemeral) throw say('This room does not keep its chat, so nothing can be posted to it.');
      if (!plan.sealed) {
        var clear;
        try { var bytes = d.post.toBytes(a.card); clear = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw say(sentenceOf(e, 'That card cannot be sent.')); }
        var clearWhy = d.post.cardError(clear);     // the host's own check: a card in the clear carries no place
        if (clearWhy) throw say(clearWhy);
        var okay = await a.confirm({ address: p.address, title: typeof clear.title === 'string' ? clear.title : '', excerpt: d.post.excerpt(clear, 160), reply: !!clear.replyTo, public: true });
        if (okay !== true) throw say('Not posted: it was not confirmed.');
        var shown = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: { kind: 'card', card: clear }, via: a.via });
        return { address: p.address, id: shown.id, seq: shown.seq };
      }
      if (!reader.canPost()) {
        if (info.epoch.n === 0) throw say('This constellation has no key yet, so nobody can post. ' + (mayChangeKey(info.members[me.did]) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to give the key first.'));
        throw say('People have come or left since the last key was made, so the key must be renewed before anybody can post. ' +
          (mayChangeKey(info.members[me.did]) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to do that first.'));
      }
      var n = info.epoch.n, noKey = 'This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
      var held = await d.keys.get(info.cx, n);
      if (!held) throw say(noKey);
      wipe(held);
      // what the question may show is read from the card as it was checked (a title is a clean line of at most 200 characters, the excerpt is plain text)
      // `place` is the square's code as the checker rebuilt it (never what the world sent), so the question can say what the card names
      var rebuilt = d.post.toBytes(a.card), placed = null;
      try { placed = JSON.parse(new TextDecoder().decode(rebuilt)).place || null; } finally { rebuilt.fill(0); }
      var asking = { address: p.address, title: typeof a.card.title === 'string' ? a.card.title : '', excerpt: d.post.excerpt(a.card, 160), reply: !!a.card.replyTo };
      if (placed) asking.place = placed;     // only when there is one, so a card with no place is asked about exactly as before
      var yes = await a.confirm(asking);
      if (yes !== true) throw say('Not posted: it was not confirmed.');
      var key = await d.keys.get(info.cx, n), body;
      if (!key) throw say(noKey);
      try { body = await d.post.sealPost(key, { space: info.cx, epoch: n, author: me.did }, a.card); }
      catch (e) { throw say(sentenceOf(e, 'That card could not be sealed.')); }
      finally { wipe(key); }
      var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: body, via: a.via });
      return { address: p.address, id: sent.id, seq: sent.seq };
    }

    // A CALL ANNOUNCEMENT: the sealed post that tells the other members a call has begun ('started') or that this person has left it ('ended'), made by keo-cxcall.js when the
    // person joins and leaves a call. args: { address, what } -> { address, id, seq }. There is NO question here and no bridge op reaches this: the person's own click on Join in
    // the call panel (which says the others are told) is the consent, and only the shell's call code calls it. It is held to the rules of a post (a member, a private
    // constellation, a key that is current and held on this device, a room that keeps its posts) and is refused in words otherwise; the caller treats a refusal as "the
    // others were not told", never as a reason to stop the call. The body holds no words: { v: 1, kind: 'call-started' | 'call-ended' } (keo-cxpost.js sealSignal).
    async function signal(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (a.what !== 'started' && a.what !== 'ended') throw say('That is not a call announcement.');
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan();
      if (!info.members[me.did]) throw say('Only a member of ' + p.address + ' may announce a call in it.');
      if (!plan.sealed) throw say('Only a private constellation announces its calls.');
      if (info.archived) throw say('This room is archived, so a call here cannot be announced.');
      if (info.room && info.room.ephemeral) throw say('This room does not keep its chat, so a call here cannot be announced.');
      if (!reader.canPost()) throw say(info.epoch.n === 0 ? 'This constellation has no key yet, so nothing can be announced in it.' : 'People have come or left since the last key was made, so nothing can be announced until it is renewed.');
      var n = info.epoch.n, key = await d.keys.get(info.cx, n), body;
      if (!key) throw say('This device does not hold the group\'s current key yet.');
      try { body = await d.post.sealSignal(key, { space: info.cx, epoch: n, author: me.did }, a.what); }
      catch (e) { throw say(sentenceOf(e, 'That announcement could not be sealed.')); }
      finally { wipe(key); }
      var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: body, via: a.via });
      return { address: p.address, id: sent.id, seq: sent.seq };
    }

    // A REACTION to a post (a star or a goose, or taking one back): the sealed post { v: 1, kind: 'react', post, what, on } (keo-cxpost.js sealReaction), counted by whoever reads the log
    // (keo-cxfeed.js reactionsOf). args: { address, post (the id), what: 'star' | 'goose', on: true | false, confirm, via? } -> { address, id, seq, what, on }. It is held to the rules of a
    // post and refused in words BEFORE the question: a reaction to something that is not in this log, a constellation that is not private (a reaction has no place in the clear),
    // not a member, a key that is missing, due or not held here. `confirm(what)` is the question: required, and it is the caller's to make it once for a constellation if it wants (the
    // bridge op does), because a reaction is cheap to take back; it is put AFTER every refusal that does not need the key and the key is read after the answer and overwritten.
    // Nothing is kept. A log that moved while the question was open is the host's to refuse, in its own words.
    //
    // HOW FAST: one person may send at most REACT_BURST reactions in any REACT_BURST_MS and REACT_DAY in any REACT_DAY_MS, in one constellation, counting a reaction taken back as
    // one (it is an entry in the log like the first). Why: the log only grows, a reader gives up on a whole log past keo-cxlog.js MAX_ENTRIES, and a reaction costs a press, so
    // without a bound one stuck loop or one hand on a button could fill it. The limit is refused in words BEFORE the question and before any key is read, a reaction that is not
    // sent (a "no", a refusal, a failure) is not counted, and two presses at the same moment cannot both pass on the last place (the place is taken before the question and given back
    // if nothing is sent). WHAT IT IS NOT: it is kept in this page's memory, by person and constellation (a reload forgets it; a sign-out does not clear it, which keo-cxreact-wire-test.js phase M indicates, by counting more places used than were sent since the sign-in, and does not isolate; another device has its own) and it is only this shell obeying it; a
    // member who sends events by other means is not held by it, and the host cannot hold them to it because it cannot tell a reaction from a card (both are sealed).
    var REACT_BURST = 12, REACT_BURST_MS = 60 * 1000, REACT_DAY = 300, REACT_DAY_MS = 24 * 60 * 60 * 1000;
    function nowMs() { var t = typeof d.now === 'function' ? d.now() : Date.now(); return Number.isFinite(t) ? t : Date.now(); }
    function waitWords(ms) {
      var s = Math.max(1, Math.ceil(ms / 1000));
      if (s <= 90) return s + (s === 1 ? ' second' : ' seconds');
      var m = Math.ceil(s / 60);
      if (m <= 90) return m + ' minutes';
      return Math.ceil(m / 60) + ' hours';
    }
    // One limiter per kind of thing that is cheap to press: { take(key, address) -> the slot taken ({ t }) or throws the refusal, giveBack(key, slot) }. `key` is the person and the constellation.
    // spec: { burst, burstMs, day, dayMs, fast(wait) (the whole sentence for too fast, `wait` being the time in words), daily(address, wait) (the same for the day's count) }.
    function makeLimiter(spec) {
      var held = Object.create(null);
      return {
        take: function (key, address) {
          var now = nowMs(), wait = 0, day = false;
          // a time in the future (the clock was turned back) is taken as now, so a person is never held for as long as it was turned back. The list stays in order of time because
          // every place is taken at the time of the call and this makes none later than now, so the Nth most recent is always the Nth from the end.
          var list = (held[key] || []).filter(function (s) { return now - s.t < spec.dayMs; });
          list.forEach(function (s) { if (s.t > now) s.t = now; });
          // the time left before the burst-th most recent place is a minute old (nothing or less when it already is, which is how a full list that is old enough lets a person through)
          if (list.length >= spec.burst) wait = list[list.length - spec.burst].t + spec.burstMs - now;
          if (list.length >= spec.day) { var wd = list[list.length - spec.day].t + spec.dayMs - now; if (wd > wait) { wait = wd; day = true; } }
          if (wait > 0) {
            held[key] = list;
            var err = say(day ? spec.daily(address, waitWords(wait)) : spec.fast(waitWords(wait)));
            err.code = 'slow-down'; err.retryAfterMs = Math.ceil(wait);
            throw err;
          }
          var slot = { t: now };
          list.push(slot); held[key] = list;
          return slot;
        },
        giveBack: function (key, slot) {
          var list = held[key];
          if (!list) return;
          var at = list.indexOf(slot);
          if (at >= 0) list.splice(at, 1);
          if (list.length === 0) delete held[key];
        }
      };
    }
    var reactLimit = makeLimiter({ burst: REACT_BURST, burstMs: REACT_BURST_MS, day: REACT_DAY, dayMs: REACT_DAY_MS,
      fast: function (wait) { return 'You are reacting faster than this device sends. Wait about ' + wait + ' and try again.'; },
      daily: function (address, wait) { return 'You have sent ' + REACT_DAY + ' reactions in ' + address + ' in the last day, which is as many as this device sends. The next one can go in about ' + wait + '.'; } });
    function takeReactSlot(key, address) { return reactLimit.take(key, address); }
    function giveBackReactSlot(key, slot) { reactLimit.giveBack(key, slot); }
    async function react(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('A reaction is not sent without asking the person first.');
      if (a.what !== 'star' && a.what !== 'goose') throw say('That is not a reaction this device can send.');
      if (typeof a.on !== 'boolean') throw say('A reaction is either put on or taken back.');
      if (typeof a.post !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(a.post)) throw say('That is not the id of a post.');
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan();
      if (!info.members[me.did]) throw say('Only a member of ' + p.address + ' may react in it. Join it first, or ask an owner or an admin to add you.');
      if (!plan.sealed) throw say('Reactions are only kept in a private constellation.');
      if (info.archived) throw say('This room is archived, so a reaction cannot be kept in it.');
      if (info.room && info.room.ephemeral) throw say('This room does not keep its chat, so a reaction cannot be kept in it.');
      var target = reader.posts().filter(function (x) { return x.id === a.post; })[0];
      if (!target) throw say('That post is not in ' + p.address + ', or this device no longer holds it.');
      if (!reader.canPost()) {
        if (info.epoch.n === 0) throw say('This constellation has no key yet, so nothing can be posted in it. ' + (mayChangeKey(info.members[me.did]) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to give the key first.'));
        throw say('People have come or left since the last key was made, so the key must be renewed before anybody can react. ' + (mayChangeKey(info.members[me.did]) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to do that first.'));
      }
      var slotKey = me.did + '|' + info.cx, slot = takeReactSlot(slotKey, p.address);
      try {
        var n = info.epoch.n, noKey = 'This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
        var held = await d.keys.get(info.cx, n);
        if (!held) throw say(noKey);
        wipe(held);
        var yes = await a.confirm({ address: p.address, host: p.host, name: p.name, what: a.what, on: a.on });
        if (yes !== true) throw say('Not done: it was not confirmed.');
        var key = await d.keys.get(info.cx, n), body;
        if (!key) throw say(noKey);
        try { body = await d.post.sealReaction(key, { space: info.cx, epoch: n, author: me.did }, { post: a.post, what: a.what, on: a.on }); }
        catch (e) { throw say(sentenceOf(e, 'That reaction could not be sealed.')); }
        finally { wipe(key); }
        var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: body, via: a.via });
        return { address: p.address, id: sent.id, seq: sent.seq, what: a.what, on: a.on };
      } catch (e) { giveBackReactSlot(slotKey, slot); throw e; }
    }

    // A LINE OF CHAT in a room: a sealed post { v: 1, kind: 'chat', text, replyTo? } (keo-cxpost.js sealChat), which is NOT a postcard, so the lounge's reel never draws it. It is held to
    // the rules of a post and refused in the same words and before the question: not a member, a room that keeps no chat, an archived room, no key or a key due, a key not held on this
    // device, AND a constellation that is not private, where there is nothing to seal a line with and the host's log is readable by anybody (the way `react` refuses a reaction there).
    // args: { address, text, replyTo? (the 43-character id of the post answered), confirm, via? } -> { address, id, seq }. The WORLD sends words and never a card or a body: the line is
    // made HERE, so a world that was let through the question once cannot send anything but chat lines. `confirm` is the question, and the bridge op (shell.js cx.say) puts it ONCE for a
    // room and a sign-in, as it does for reactions: a line of chat is cheap to send and a question on every line would make a chat unusable. The limits below are the same numbers as
    // keo-cxpost.js CHAT_MAX_CHARS and CHAT_MAX_LINES, which a reader holds every line to (a line this file lets through that the reader refused would be sent and then never shown).
    //
    // HOW FAST: at most SPEAK_BURST lines in any SPEAK_BURST_MS and SPEAK_DAY in any SPEAK_DAY_MS, in one room, a refused or declined line not counted. WHY: each line is an entry in a
    // log that only grows and that a reader gives up on past keo-cxlog.js MAX_ENTRIES, and a stuck loop would fill it in minutes. These numbers are this file's own (the host holds
    // nobody to any limit on posts), chosen so that nobody who is typing meets them. The limit is refused in words BEFORE anything else is done (the log is not read from the host and
    // no key is read); the place is taken first and given back when nothing is sent, so two lines at one moment cannot both pass on the last place. Kept in this page's memory
    // by person and room, like the reactions' (a reload forgets it), and it holds nobody who sends events by other means.
    var SPEAK_BURST = 30, SPEAK_BURST_MS = 60 * 1000, SPEAK_DAY = 1000, SPEAK_DAY_MS = 24 * 60 * 60 * 1000, SPEAK_MAX_CHARS = 2000, SPEAK_MAX_LINES = 40;
    var spoke = Object.create(null);
    function takeSpeakSlot(key, address) {
      var now = nowMs(), wait = 0, day = false;
      var list = (spoke[key] || []).filter(function (s) { return now - s.t < SPEAK_DAY_MS; });
      list.forEach(function (s) { if (s.t > now) s.t = now; });        // a clock turned back: a place in the future is taken as now, so nobody is held for as long as it was turned back
      if (list.length >= SPEAK_BURST) wait = list[list.length - SPEAK_BURST].t + SPEAK_BURST_MS - now;
      if (list.length >= SPEAK_DAY) { var wd = list[list.length - SPEAK_DAY].t + SPEAK_DAY_MS - now; if (wd > wait) { wait = wd; day = true; } }
      if (wait > 0) {
        spoke[key] = list;
        var err = say(day ? 'You have sent ' + SPEAK_DAY + ' messages in ' + address + ' in the last day, which is as many as this device sends. The next one can go in about ' + waitWords(wait) + '.'
          : 'You are sending messages faster than this device sends. Wait about ' + waitWords(wait) + ' and try again.');
        err.code = 'slow-down'; err.retryAfterMs = Math.ceil(wait);
        throw err;
      }
      var slot = { t: now };
      list.push(slot); spoke[key] = list;
      return slot;
    }
    function giveBackSpeakSlot(key, slot) {
      var list = spoke[key];
      if (!list) return;
      var at = list.indexOf(slot);
      if (at >= 0) list.splice(at, 1);
      if (list.length === 0) delete spoke[key];
    }
    // the line for some words (keo-cxpost.js chatOf): the ends trimmed, line breaks as \n, the answer named by its id. Throws the sentence for words that cannot be sent. It is NOT a card:
    // a line of chat is its own sealed kind, so that the lounge's reel (which draws cards) never draws one.
    function chatLine(text, replyTo) {
      if (typeof text !== 'string') throw say('Write something to send.');
      var t = text.replace(/\r\n?/g, '\n').replace(/^\s+|\s+$/g, '');
      if (!t) throw say('Write something to send.');
      if (t.length > SPEAK_MAX_CHARS) throw say('A message here is at most ' + SPEAK_MAX_CHARS + ' characters, and this one has ' + t.length + '.');
      var lines = t.split('\n');
      if (lines.length > SPEAK_MAX_LINES) throw say('A message here is at most ' + SPEAK_MAX_LINES + ' lines, and this one has ' + lines.length + '.');
      var line = { text: t };
      if (replyTo !== undefined && replyTo !== null) {
        if (typeof replyTo !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(replyTo)) throw say('That is not the id of a message.');
        line.replyTo = { id: replyTo };
      }
      if (!d.post.chatOf(line)) throw say('Those words cannot be sent as a message.');     // control characters and the like: the same rule the reader holds a line to
      return line;
    }
    // Every refusal is made BEFORE the question, in words. A line is sent ONLY to a private constellation: the host keeps the log of one that is not private in the clear, for anybody who
    // can reach it to read, and a chat line put there would be public however the cluster is described ("by invitation" says who may JOIN, not who may READ). So there is no question to put
    // for it and nothing is sent.
    async function speak(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('A message is not sent without asking the person first.');
      var line = chatLine(a.text, a.replyTo), slotKey = me.did + '|' + p.address;
      // the place is taken FIRST, before the log is read from the host and before any key is read: a person over the limit costs the device nothing, and a refusal made after this
      // (not a member, a room that keeps no chat, not private, a "no", a host that refuses) gives the place back, so only a line that was sent is counted
      var slot = takeSpeakSlot(slotKey, p.address);
      try {
        var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan();
        if (!info.members[me.did]) throw say('Only a member of ' + p.address + ' may post in it. Join it first, or ask an owner or an admin to add you.');
        if (info.archived) throw say('This room is archived, so nothing can be posted to it. An owner or an admin can restore it.');
        if (info.room && info.room.ephemeral) throw say('This room does not keep its chat, so nothing can be posted to it.');
        if (!plan.sealed) throw say('Messages are only kept in a private cluster. ' + p.name + ' is not private, so a message sent in it could be read by anybody who can reach ' + p.host + ', whoever the cluster is for. Make a private cluster to talk with its members.');
        if (!reader.canPost()) {
          if (info.epoch.n === 0) throw say('This constellation has no key yet, so nobody can post. ' + (mayChangeKey(info.members[me.did]) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to give the key first.'));
          throw say('People have come or left since the last key was made, so the key must be renewed before anybody can post. ' +
            (mayChangeKey(info.members[me.did]) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to do that first.'));
        }
        var n = info.epoch.n, noKey = 'This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
        var held = await d.keys.get(info.cx, n);
        if (!held) throw say(noKey);
        wipe(held);
        // what the question may show is the line as it will be sent: its first words, and whether it answers one
        var yes = await a.confirm({ address: p.address, host: p.host, name: p.name, excerpt: d.post.excerpt(d.post.chatCard(line), 160), reply: !!line.replyTo });
        if (yes !== true) throw say('Not posted: it was not confirmed.');
        var key = await d.keys.get(info.cx, n), body;
        if (!key) throw say(noKey);
        try { body = await d.post.sealChat(key, { space: info.cx, epoch: n, author: me.did }, line); }
        catch (e) { throw say(sentenceOf(e, 'That message could not be sealed.')); }
        finally { wipe(key); }
        var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: body, via: a.via });
        return { address: p.address, id: sent.id, seq: sent.seq };
      } catch (e) { giveBackSpeakSlot(slotKey, slot); throw e; }
    }

    // The words for a description: the ends trimmed, line breaks as \n, nothing for no words (that takes the description away). Throws the sentence for words that cannot be kept.
    function aboutWords(text) {
      if (typeof text !== 'string') throw say('Write what the constellation says about itself, or leave it empty to take it away.');
      var t = text.replace(/\r\n?/g, '\n').replace(/^\s+|\s+$/g, '');
      if (t.length > d.post.ABOUT_MAX_CHARS) throw say('What it says about itself is at most ' + d.post.ABOUT_MAX_CHARS + ' characters, and this has ' + t.length + '.');
      var lines = t.split('\n').length;
      if (lines > d.post.ABOUT_MAX_LINES) throw say('What it says about itself is at most ' + d.post.ABOUT_MAX_LINES + ' lines, and this has ' + lines + '.');
      if (!d.post.aboutOf({ text: t })) throw say('Those words cannot be kept as a description.');     // control characters and the like: the rule the reader holds an entry to
      return t;
    }
    // Every refusal is made BEFORE the question, in words. A description is kept in a constellation that is not a room (a room has its own title and activity line, roomSet). In a PRIVATE one
    // it is sealed with the group's key; in one that is NOT private it is a note in the clear (keo-cxpost.js noteBody), which anybody who can reach the host can read and which the host
    // itself refuses from anybody but an owner or an admin. The question says which (`public`).
    async function sendClear(o) {
      try { return await d.send(o); }
      catch (e) { if (e && e.message === 'That is not a post.') throw say(HOST_BEHIND); throw e; }
    }
    async function aboutSet(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('A description is not changed without asking the person first.');
      var text = aboutWords(a.text);
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan(), mine = info.members[me.did];
      if (!mine) throw say('Only a member of ' + p.address + ' may change what it says about itself.');
      if (info.parent !== undefined) throw say(p.name + ' is a cluster. A cluster says what it is in its own settings (the gear on its card in the lounge).');
      if (!mayChangeKey(mine)) throw say('Only an owner or an admin of ' + p.address + ' may change what it says about itself.');
      if (!plan.sealed) {
        // in the clear: no key is read or made, and nothing waits for one
        var yesPublic = await a.confirm({ address: p.address, host: p.host, name: p.name, text: text, clearing: text === '', public: true });
        if (yesPublic !== true) throw say('Not changed: it was not confirmed.');
        var sentPublic = await sendClear({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: d.post.noteBody(d.post.aboutOf({ text: text })), via: a.via });
        return { address: p.address, id: sentPublic.id, seq: sentPublic.seq };
      }
      if (!reader.canPost()) {
        if (info.epoch.n === 0) throw say('This constellation has no key yet, so nothing can be kept in it. Give the key from the Constellations window.');
        throw say('People have come or left since the last key was made, so the key must be renewed before anything can be kept in it. Give the key from the Constellations window.');
      }
      var n = info.epoch.n, noKey = 'This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
      var held = await d.keys.get(info.cx, n);
      if (!held) throw say(noKey);
      wipe(held);
      // what the question may show: the words as they will be kept, or that they are being taken away
      var yes = await a.confirm({ address: p.address, host: p.host, name: p.name, text: text, clearing: text === '' });
      if (yes !== true) throw say('Not changed: it was not confirmed.');
      var key = await d.keys.get(info.cx, n), body;
      if (!key) throw say(noKey);
      try { body = await d.post.sealAbout(key, { space: info.cx, epoch: n, author: me.did }, { text: text }); }
      catch (e) { throw say(sentenceOf(e, 'That description could not be sealed.')); }
      finally { wipe(key); }
      var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: body, via: a.via });
      return { address: p.address, id: sent.id, seq: sent.seq };
    }

    // ---- THE NEXT EVENT -------------------------------------------------------------------------------------------------------------------------------------------------
    // What the shell knows of the event comes from the reader of the feed (keo-cxfeed.js eventState, through `d.eventNow`), which opens the posts this device holds the keys for:
    // { root, id, title, start, where, at, answers } for the event that is the latest set by an owner or an admin, past or not, or null. The OPENING of the posts cannot be done here
    // (this file holds one key, the current one; the event may be sealed under an older epoch), and a stand-in for it is what the tests give.
    var EVENT_ID_RE = /^[A-Za-z0-9_-]{43}$/;
    function eventLine(v, what, max, optional, field) {
      if (v === undefined || v === null) { if (optional) return undefined; throw say('Give ' + what + '.'); }
      if (typeof v !== 'string') throw say('Give ' + what + ' as text.');
      var t = v.replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
      if (t === '') { if (optional) return undefined; throw say('Give ' + what + '.'); }
      if (t.length > max) throw say(what.charAt(0).toUpperCase() + what.slice(1) + ' is at most ' + max + ' characters, and this has ' + t.length + '.');
      var probe = field === 'where' ? { title: 'x', start: '2000-01-01T00:00:00+00:00', where: t } : { title: t, start: '2000-01-01T00:00:00+00:00' };
      if (!d.post.eventOf(probe)) throw say('That cannot be kept as ' + what + '.');     // control characters and the like: the rule the reader holds an entry to
      return t;
    }
    function keyProblem(info, plan, me, what) {
      if (info.epoch.n === 0) return 'This constellation has no key yet, so nothing can be kept in it. ' + (mayChangeKey(me) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to give the key first.');
      return 'People have come or left since the last key was made, so the key must be renewed before ' + what + '. ' + (mayChangeKey(me) ? 'Give the key from the Constellations window.' : 'An owner or an admin has to do that first.');
    }
    var EVENT_STALE = 'The next event changed since you opened it. Close this and open it again to see the new one.';
    // args: { address, title, start (YYYY-MM-DDTHH:MM:00+HH:MM, the kernel's form), where?, of? (the id the feed gave the event), remove? (true takes it away), confirm, via? } -> { address, id, seq }.
    // Every refusal is made BEFORE the question, in words.
    async function eventSet(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('The next event is not changed without asking the person first.');
      if (a.remove !== undefined && typeof a.remove !== 'boolean') throw say('Taking the event away is yes or no.');
      var remove = a.remove === true;
      if (a.of !== undefined && a.of !== null && (typeof a.of !== 'string' || !EVENT_ID_RE.test(a.of))) throw say('That is not the id of an event.');
      var title, where, at = null, body;
      if (remove) {
        if (a.title !== undefined || a.start !== undefined || a.where !== undefined) throw say('Taking the event away takes no title, time or place.');
        if (typeof a.of !== 'string') throw say('Say which event to take away.');
        body = { none: true };
      } else {
        title = eventLine(a.title, 'a title', d.post.EVENT_TITLE_MAX, false, 'title');
        where = eventLine(a.where, 'a place', d.post.EVENT_WHERE_MAX, true, 'where');
        at = typeof a.start === 'string' ? d.post.eventStartMs(a.start) : null;
        if (at === null) throw say('Give the date and time of the event.');
        if (at <= nowMs()) throw say('That time has already passed. Choose a time that is still to come.');
        body = { title: title, start: a.start };
        if (where !== undefined) body.where = where;
        if (typeof a.of === 'string') body.of = a.of;
      }
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan(), mine = info.members[me.did];
      if (!mine) throw say('Only a member of ' + p.address + ' may change its next event.');
      if (info.parent !== undefined) throw say(p.name + ' is a cluster. The next event belongs to a constellation, not to a cluster in it.');
      if (!mayChangeKey(mine)) throw say('Only an owner or an admin of ' + p.address + ' may change its next event.');
      var clear = !plan.sealed, n = 0, noKey = 'This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
      if (!clear) {
        if (!reader.canPost()) throw say(keyProblem(info, plan, mine, 'anything can be kept in it'));
        n = info.epoch.n;
        var held = await d.keys.get(info.cx, n);
        if (!held) throw say(noKey);
        wipe(held);
      }
      var cur = await d.eventNow(p.address), live = cur && cur.at >= nowMs() ? cur : null;
      if (typeof a.of === 'string' && (!live || live.root !== a.of)) throw say(EVENT_STALE);
      if (typeof a.of !== 'string' && live) throw say('Somebody has already set the next event (' + live.title + '). ' + EVENT_STALE);
      var yes = await a.confirm({ address: p.address, host: p.host, name: p.name, remove: remove, editing: typeof a.of === 'string', title: remove ? live.title : title, start: remove ? live.start : a.start, where: remove ? live.where : (where === undefined ? '' : where),
        answers: remove || typeof a.of === 'string' ? live.answers.length : 0, public: clear });
      if (yes !== true) throw say('Not changed: it was not confirmed.');
      if (clear) {
        var sentClear = await sendClear({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: d.post.noteBody(d.post.eventOf(body)), via: a.via });
        return { address: p.address, id: sentClear.id, seq: sentClear.seq };
      }
      var key = await d.keys.get(info.cx, n);
      if (!key) throw say(noKey);
      var sealed;
      try { sealed = await d.post.sealEvent(key, { space: info.cx, epoch: n, author: me.did }, body); }
      catch (e) { throw say(sentenceOf(e, 'That event could not be sealed.')); }
      finally { wipe(key); }
      var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: sealed, via: a.via });
      return { address: p.address, id: sent.id, seq: sent.seq };
    }

    // An ANSWER to the next event. args: { address, event (the id the feed gave the event), what: 'going' | 'maybe' | 'not_going', confirm, via? } -> { address, id, seq, what }.
    // `confirm` is the question: required, and the caller may ask it once for a constellation (the bridge op does) because an answer is cheap to change; it is put after every refusal
    // that does not need the key and the key is read after the answer. The title, time and place of the event are handed to it so the question can name them.
    var rsvpLimit = makeLimiter({ burst: 10, burstMs: 60 * 1000, day: 100, dayMs: 24 * 60 * 60 * 1000,
      fast: function (wait) { return 'You are answering faster than this device sends. Wait about ' + wait + ' and try again.'; },
      daily: function (address, wait) { return 'You have sent 100 answers in ' + address + ' in the last day, which is as many as this device sends. The next one can go in about ' + wait + '.'; } });
    async function rsvp(args) {
      var me = await d.self(), a = args || {}, p = d.parse(a.address);
      if (!p.ok) throw say(p.error);
      if (typeof a.confirm !== 'function') throw say('An answer is not sent without asking the person first.');
      if (d.post.ANSWERS.indexOf(a.what) < 0) throw say('That is not an answer this device can send.');
      if (typeof a.event !== 'string' || !EVENT_ID_RE.test(a.event)) throw say('That is not the id of an event.');
      var got = await mustRead(p), reader = got.reader, info = reader.info(), plan = reader.plan(), mine = info.members[me.did];
      if (!mine) throw say('Only a member of ' + p.address + ' may answer its events. Join it first, or ask an owner or an admin to add you.');
      if (info.parent !== undefined) throw say(p.name + ' is a cluster. The next event belongs to a constellation, not to a cluster in it.');
      var clearAnswer = !plan.sealed;
      if (!clearAnswer && !reader.canPost()) throw say(keyProblem(info, plan, mine, 'anybody can answer'));
      // the place is taken first, before any key is read or any question asked, and given back if nothing is sent (as for a reaction)
      var slotKey = me.did + '|' + info.cx, slot = rsvpLimit.take(slotKey, p.address);
      try {
        var n = clearAnswer ? 0 : info.epoch.n, noKey = 'This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.';
        if (!clearAnswer) {
          var held = await d.keys.get(info.cx, n);
          if (!held) throw say(noKey);
          wipe(held);
        }
        var cur = await d.eventNow(p.address);
        if (!cur || cur.at < nowMs()) throw say('There is no next event to answer.');
        if (cur.root !== a.event) throw say(EVENT_STALE);
        var yes = await a.confirm({ address: p.address, host: p.host, name: p.name, what: a.what, title: cur.title, start: cur.start, where: cur.where, public: clearAnswer });
        if (yes !== true) throw say('Not sent: it was not confirmed.');
        if (clearAnswer) {
          var sentAnswer = await sendClear({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: d.post.noteBody(d.post.rsvpOf({ event: a.event, what: a.what })), via: a.via });
          return { address: p.address, id: sentAnswer.id, seq: sentAnswer.seq, what: a.what };
        }
        var key = await d.keys.get(info.cx, n), body;
        if (!key) throw say(noKey);
        try { body = await d.post.sealRsvp(key, { space: info.cx, epoch: n, author: me.did }, { event: a.event, what: a.what }); }
        catch (e) { throw say(sentenceOf(e, 'That answer could not be sealed.')); }
        finally { wipe(key); }
        var sent = await d.send({ host: p.host, name: p.name, type: 'post', cx: info.cx, body: body, via: a.via });
        return { address: p.address, id: sent.id, seq: sent.seq, what: a.what };
      } catch (e) { rsvpLimit.giveBack(slotKey, slot); throw e; }
    }

    // null, or the sentence for why this person cannot make or join a private constellation (their own identity has no mail key). Reads nothing from a host.
    async function sealProblem() {
      var me = await d.self();
      try { await ownKey(me); return null; } catch (e) { return sentenceOf(e, 'This identity cannot be given a private constellation\'s key.'); }
    }

    return { create: create, join: join, invite: invite, keychange: keychange, dropLeft: dropLeft, makeOwner: makeOwner, takeOver: takeOver, post: post, speak: speak, aboutSet: aboutSet, eventSet: eventSet, rsvp: rsvp, signal: signal, react: react, makeRoom: makeRoom, roomSet: roomSet, archive: archive, sealProblem: sealProblem };
  }

  // The page's pieces, looked up when they are used (a file that loads later is found then).
  function pageDeps(root) {
    var hc = function () { return root.keoHostClient; };
    return {
      self: function () { return root.keoIdentity.current().then(function (c) { if (!c) throw new Error('Sign in first.'); return { did: c.did, label: c.label }; }); },
      parse: function (t) { return root.keoCxView.parse(t); },
      nameError: function (n) { return hc().nameError(n); },
      hostError: function (h) { return hc().hostError(h); },
      read: function (a) { return hc().readConstellation(a); },
      send: function (a) { return hc().sendEvent(a); },
      ownLog: function () { return root.keoIdentity.deviceProof().then(function (p) {
        var log = { inception: p.inception, sigs: p.sigs, events: p.events || [] };
        if (p.pqHead !== undefined) log.pqHead = p.pqHead;       // the attestation of the log's end goes with a log that has one
        return log;
      }); },
      bookLog: function (did) { return root.keoWiki.store().logOf(did); },
      // the friend book is read into memory once per session: `prepare` makes sure it is, and `friend` then answers at once
      prepare: function () { return root.keoContacts.ensure(); },
      friend: function (did) { var c = root.keoContacts; return c && c.isAdded(did) ? c.get(did) : null; },
      canPublishOwn: function () { return root.keoIdentity.mailKeyState().then(function (s) { return !!s.canPublish; }); },
      keys: { put: function (s, e, b) { return root.keoEpochKeys.put(s, e, b); }, get: function (s, e) { return root.keoEpochKeys.get(s, e); } },
      list: { add: function (g) { return root.keoCxList.add(g); } },
      changed: function () { if (root.keoCxView) root.keoCxView.forget(); },
      get epoch() { return root.keoEpoch; },
      get post() { return root.keoCxPost; },
      get room() { return root.keoCxRoom; },
      get left() { return root.keoCxLeftLogic; },
      get maxOwners() { return root.keoCxState && root.keoCxState.MAX_OWNERS; },
      get ready() { return root.keoCxReady; },
      // the latest next event (past or not) as the feed's reader holds it, read afresh: what an edit and an answer must name (keo-cxfeed.js eventNow)
      eventNow: function (address) { return root.keoCxFeed.eventNow({ address: address }); }
    };
  }

  return { make: make, pageDeps: pageDeps };
});
