// The postcards of a constellation, read: for a private one the sealed posts a reader (keo-cxlog.js) kept, opened with the group keys THIS device holds, checked as
// keo-cxpost.js `openPost` checks them; for one that is not private the cards in the clear the reader kept (`cards()`), checked again with keo-cxpost.js `cardError`
// (the reader's rule has judged them already, this file never takes that on trust); and either way put into the shapes the lounge draws from. Loaded as a plain script in the shell page (window.keoCxFeed) and
// require()d by the tests that run without a browser. The bridge ops cx.feed, cx.card and cx.replies (shell.js) are the only callers.
//
// What this file will believe, and from where.
//   WHO WROTE A POST: the DID of the author's signed statement, as keo-cxlog.js checked it (the certificate, the identity log, the host's receipt). Never a
//     field the host adds. It is also the author in the sealed header, so a post sealed under one name and signed as another does not open.
//   WHAT IT SAYS: only what opens under the group key of the epoch the post names, with the constellation and that author in the sealed header, and then
//     passes keo-cxpost.js's own rules for a card (which rebuilds it: nothing the author wrote outside those rules reaches the world).
//   A PUBLIC post needs no key: whoever reads the log reads it, so nothing here is opened and no key is asked for. Its author is the DID of the checked statement
//     just the same, and what is drawn is the card REBUILT by keo-cxpost.js viewEnvelope.
//   WHEN: the host's `receivedAt`. It is a claim of the host's clock, held only to be no earlier than the entry before it, so it is shown but orders nothing:
//     the host's numbering (`seq`) does. The envelope for drawing says `created` from it and is not a proof of anything (see keo-cxpost.js viewEnvelope).
//   WHICH POST A REPLY ANSWERS: the id inside the sealed card, and only when it names a post that is READABLE here and was taken EARLIER in the log. A card
//     that names a later post, itself, a post that cannot be read here, or nothing that is in this log, is listed on its own, never hidden and never a thread
//     that loops (an earlier post cannot answer a later one, so no loop can be made).
// A key is held only for the moment a post is opened and overwritten after it. Only keys this device ALREADY holds are used (keo-epochkeys.js `get`): nothing
// is worked out, nothing is fetched from a host and no passkey is asked. A post under a key that is not held is one that cannot be read YET (`wait`), which is
// not a fault: an owner's key change may be waiting for the person's approval, or the post may predate the person or follow their removal, and the words say so.
// A post that is under a held key but does not open, or opens to something that is not a card this device draws, is `broken`: its author made it, no key repair
// helps, and it is counted and left out, never thrown.
//
// What the world gets (the ops): envelopes for drawing, the number of replies, sentences and counts. Never a key, never a sealed body, never a constellation's id.
// The author's DID is in each envelope (the card is drawn with its author) and is public in the log; beside it `authorName`, 'name@host', when the constellation's
// own host has given that person a name and the record checked (keo-cxlog.js fetchNames; see NAMES below). The reader keeps at most keo-cxlog.js MAX_POST_BYTES of
// sealed text, so a very long log shows its newest posts and says how many it could not hold.
//
// Pure logic first (tested in Node: tests/keo-cxfeed-test.js); the page's own wiring (who is signed in, the list, the cache) is at the end and runs only in the browser.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;
  var ID_RE = /^[A-Za-z0-9_-]{43}$/;
  var DEFAULT_PAGE = 20, MAX_PAGE = 50;

  function wipe(k) { if (k && k.fill) k.fill(0); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  var WORDS = {
    keyless: 'The keys this device holds could not be read, so these posts cannot be opened right now.',
    damaged: 'This post could not be opened with the group\'s key, so its author did not seal it properly.',
    other: 'This post could not be read.',
    lookWait: 'How this room looks is under a key this device does not hold. If a key is waiting for you, Approve in the Constellations window opens it.',
    lookKeyless: 'The keys this device holds could not be read, so how this room looks cannot be opened right now.',
    lookBroken: 'How this room looks could not be opened with the room\'s key, so the person who set it did not seal it properly.'
  };

  // What a screen says about the constellation itself, from what the reader holds: { isPrivate, members (how many), member (whether `viewer`, a DID, is one), join ('open' | 'invite'),
  // created (the host's own time for the first entry, an ISO text, or null), manage (whether `viewer` is an owner or an admin: the people who may make a room in it), room
  // (whether it is itself a room, which cannot hold rooms) }. Never a DID or an id: only counts and a yes or no. `created` is the host's claim, for display. `manage` and
  // `room` let a screen leave out a button the shell would refuse; the shell still refuses it, whatever a screen offers.
  // For a constellation that is not a room, private or not, `gather` adds `about` (see aboutText): the description the owners and admins gave it, as text ('' when there is none), which is
  // also how a screen learns that this shell can keep one (an older shell has no such field; a public constellation's description is a note in the clear, a private one's is sealed). `createdBy` (the name@host of whoever began it, checked, when there is one) is added by
  // `feed`, which is the only answer that carries it. Neither is a DID or an id.
  function spaceOf(info, viewer) {
    var ms = info.members || {}, join = info.policy && info.policy.join, has = typeof viewer === 'string' && Object.prototype.hasOwnProperty.call(ms, viewer), me = has ? ms[viewer] : null;
    return { isPrivate: !!(info.policy && info.policy.sealed), members: Object.keys(ms).length, member: has,
      join: join === 'open' ? 'open' : 'invite', created: typeof info.created === 'string' && info.created ? info.created : null,
      manage: !!me && (me.role === 'owner' || me.role === 'admin'), room: info.parent !== undefined };
  }

  // WHO IS IN: the people the constellation's own log lists, as { did, role: 'owner' | 'admin' | 'member', seq } in the order a window shows them (owners, then admins, then members;
  // within a role the order they came in, `seq` being the log's number of the event that put them there). This is the log's own list and nothing a person can ask to be left off:
  // a member has no say in whether the constellation shows them. It holds DIDs, which are public in the log (the same DID is on every post), so it is NOT part of `space`, which goes
  // out on every answer and holds counts only; it is kept on what `gather` returns and handed out only by `membersPage`. A role the reducer does not make is read as a member.
  var ROLE_RANK = { owner: 0, admin: 1, member: 2 };
  function rosterOf(info) {
    var ms = (info && info.members) || {};
    var out = Object.keys(ms).map(function (did) {
      var m = ms[did] || {}, role = Object.prototype.hasOwnProperty.call(ROLE_RANK, m.role) ? m.role : 'member';
      return { did: did, role: role, seq: Number.isInteger(m.seq) ? m.seq : 0 };
    });
    out.sort(function (a, b) { return (ROLE_RANK[a.role] - ROLE_RANK[b.role]) || (a.seq - b.seq) || (a.did < b.did ? -1 : a.did > b.did ? 1 : 0); });
    return out;
  }

  // The list a window draws its members column from: -> { people: [{ did, role, you, name?, out? }], total, parent?, takeover? }. `names` is { did: 'name@host' } for the people the host
  // gave a checked name (resolveNames below); a person with none has no `name` field and the window shows their short DID. `you` is whether the person is the viewer, worked out here
  // from the signed-in identity. Built field by field from the roster, so nothing else the reader holds reaches the world.
  //
  // `parent` ({ name, dids }: the constellation a CLUSTER belongs to and the people it lists, null for anything else or when it could not be read) adds three things, ONLY for a viewer
  // who is an owner or an admin of this cluster (nobody else may act on them, so nobody else is told): `parent` (its name), `out: true` on each person who is on the cluster's list and
  // not on the parent's (the host stops taking anything from such a person there but their leaving, and the cluster's log says nothing of it), and `takeover`, whether the viewer may
  // make HERSELF an owner now. `takeover` copies the rule keo-cxwrite.js `takeOver` refuses by, so a window offers the button only where the shell would take the press: the viewer is
  // an ADMIN (an owner already acts, a member cannot) and is still in the parent, there is an owner and EVERY owner is out of the parent, and the cluster has fewer than MAX_OWNERS
  // owners. The shell checks all of it again on the press, from a fresh read, whatever a window offers.
  var MAX_OWNERS = 8;     // the host's limit (keo-cxstate.js MAX_OWNERS; tests/keo-cxfeed-test.js compares the two)
  function membersPage(res, names, parent) {
    names = names || {};
    var viewer = typeof res.viewer === 'string' ? res.viewer : null;
    var people = (res.roster || []).map(function (m) {
      var o = { did: m.did, role: m.role, you: viewer !== null && m.did === viewer };
      var n = Object.prototype.hasOwnProperty.call(names, m.did) ? names[m.did] : null;
      if (typeof n === 'string' && n) o.name = n;
      return o;
    });
    var page = { people: people, total: people.length };
    var mine = null;
    people.forEach(function (p) { if (p.you) mine = p.role; });
    if (parent && typeof parent.name === 'string' && parent.name && Array.isArray(parent.dids) && (mine === 'owner' || mine === 'admin')) {
      var inside = Object.create(null);
      parent.dids.forEach(function (d) { if (typeof d === 'string') inside[d] = true; });
      var owners = people.filter(function (p) { return p.role === 'owner'; });
      people.forEach(function (p) { if (inside[p.did] !== true) p.out = true; });
      page.parent = parent.name;
      page.takeover = mine === 'admin' && inside[viewer] === true && owners.length > 0 && owners.length < MAX_OWNERS && owners.every(function (p) { return inside[p.did] !== true; });
    }
    return page;
  }

  // THE DESCRIPTION of a private constellation, from what was opened: the text of the LATEST description (state 'about') whose author was an owner or an admin when the host took it
  // (`role`, kept by the reader from the log as it stood then: a person made an admin later does not bring an old entry of theirs to life, and one who stopped being an admin does not
  // take theirs away). An entry by anybody else is ignored, because the host cannot tell a description from a card and so lets any member put one in the log. The latest valid one decides
  // even when it is empty (that is how a description is taken away). Only what this device can OPEN counts: a description under a key it does not hold is not seen, and an older one
  // that it can read is shown until the key comes (a post that waits is counted by `noteOf`; which of them is a description cannot be known). -> text ('' for none).
  function aboutText(items) {
    var best = null;
    items.forEach(function (it) { if (it.state === 'about' && (it.role === 'owner' || it.role === 'admin') && (!best || it.seq > best.seq)) best = it; });
    return best ? best.about.text : '';
  }

  // THE NEXT EVENT of a private constellation and the answers to it, from what was opened (keo-cxpost.js: the kinds 'event' and 'rsvp'). The host cannot tell either from a card, so every
  // rule is the reader's, applied to the posts in the order the log took them:
  //   - an event entry counts only if its author was an owner or an admin when the host took it (`role`, as for a description); the LATEST such entry decides, and an entry with nothing in it
  //     but v and kind (`none`) takes the event away;
  //   - an entry that names, in `of`, the entry that began the CURRENT event is an edit of it: the event keeps its identity (`root`), so the answers stay. Any other entry, including one
  //     whose `of` names an event that is not the current one any more, begins a new event with a new root, and the answers to the old one no longer show;
  //   - an answer counts when it names the current root in `event`, came after the root, and its author is IN the constellation now (a person who left, or was taken off, stops counting);
  //     the latest answer of each person decides.
  // Only what this device could open is here, so a post under a key it does not hold is not seen (`noteOf` says how many wait). -> null (no event), or { root (the id of the entry that
  // began it: what an answer and an edit name), id (of the entry that holds the words now), title, start, where ('' for none), at (the start in ms), answers: [{ did, what, seq }] oldest first }.
  function eventState(items, info, P) {
    var sorted = items.slice().sort(function (a, b) { return a.seq - b.seq; }), cur = null;
    sorted.forEach(function (it) {
      if (it.state !== 'event' || !it.event || !(it.role === 'owner' || it.role === 'admin')) return;
      var e = it.event;
      if (e.none === true) { cur = null; return; }
      var at = P.eventStartMs(e.start);
      if (at === null) return;
      var edit = cur !== null && typeof e.of === 'string' && e.of === cur.root;
      cur = { root: edit ? cur.root : it.id, rootSeq: edit ? cur.rootSeq : it.seq, id: it.id, title: e.title, start: e.start, where: e.where === undefined ? '' : e.where, at: at };
    });
    if (cur === null) return null;
    var members = (info && info.members) || {}, latest = Object.create(null);
    sorted.forEach(function (it) {
      if (it.state !== 'rsvp' || !it.rsvp || it.rsvp.event !== cur.root || it.seq <= cur.rootSeq) return;
      if (!Object.prototype.hasOwnProperty.call(members, it.author)) return;
      latest[it.author] = { did: it.author, what: it.rsvp.what, seq: it.seq };
    });
    var answers = Object.keys(latest).map(function (d) { return latest[d]; }).sort(function (a, b) { return a.seq - b.seq; });
    return { root: cur.root, id: cur.id, title: cur.title, start: cur.start, where: cur.where, at: cur.at, answers: answers };
  }
  // What the world is handed of the event, in the shape the kernel's event card draws (EditEventDialog and ConstellationLounge _renderEventCard: id, title, startsAt, location, attendees
  // (the people going, at most MAX_FACES of them: a card draws four), attendeeCount, maybeCount, myRsvp): null when there is none or its time has begun (the kernel's own host shows only an event
  // whose start is not in the past), else the object. `id` is the root, which is what an answer and an edit must name. The DIDs of the people going ARE handed out, for their pictures (the
  // members list gives them as well); nobody's "can't go" is, only that this person's own answer is. `now` is the caller's clock.
  var MAX_FACES = 4;
  function eventView(state, viewer, now) {
    if (!state || !(state.at >= now)) return null;
    var going = state.answers.filter(function (a) { return a.what === 'going'; }), mine = null;
    state.answers.forEach(function (a) { if (typeof viewer === 'string' && a.did === viewer) mine = a.what; });
    return { id: state.root, title: state.title, startsAt: state.start, location: state.where, attendees: going.slice(0, MAX_FACES).map(function (a) { return a.did; }), attendeeCount: going.length,
      maybeCount: state.answers.filter(function (a) { return a.what === 'maybe'; }).length, myRsvp: mine };
  }

  // Opens every post the reader holds. o: { reader, keys: { get(space, epoch) -> a key (a Uint8Array to overwrite) or null }, post: keo-cxpost.js }.
  // -> { name, sealed, items, dropped, waiting, broken, texts? }, and for a constellation that is not private (sealed false) the items are its cards in the clear, every one
  //    state 'open' or 'broken' (never 'wait': there is no key to wait for), epoch null, and `texts` is how many plain text posts there are (not cards: not shown)
  //    items    every post the reader holds, oldest first: { id, seq, author, at (ms), epoch, state: 'open' | 'chat' | 'signal' | 'reaction' | 'about' | 'event' | 'rsvp' | 'wait' | 'broken', card? (state open; or chat: the card a chat window DRAWS the line from, never a postcard), signal? ('started' |
//             'ended', state signal: a call announcement, see callsOf), reaction? ({ post, what, on }, state reaction: see reactionsOf), about? ({ text }), event? ({ none } | { title, start, where?, of? }, state event: see eventState), rsvp? ({ event, what }, state rsvp) and role? (the author's role when the host took it), why? (the others) }
  //    viewer   the DID the reading is for (or undefined): what `mine` in a post's reactions is worked out for
  //    waiting  how many are under a key this device does not hold; broken how many are held but do not open to a card; dropped how many older ones the reader let go
  async function gather(o) {
    var reader = o.reader, P = o.post, info = reader.info(), space = spaceOf(info, o.viewer);
    if (!info.policy || !info.policy.sealed) {
      var open = [], bad = 0;
      reader.cards().forEach(function (c) {
        var it = { id: c.id, seq: c.seq, author: c.author, at: Date.parse(c.receivedAt), epoch: null }, why = P.cardError(c.card);
        if (why) { it.state = 'broken'; it.why = why; bad++; } else { it.card = c.card; it.state = 'open'; }
        open.push(it);
      });
      // What a PUBLIC constellation says about itself, its next event and the answers to it are notes in the clear (keo-cxpost.js noteRead), checked again here and made into the same
      // items a private constellation's opened posts become, so aboutText and eventState read both. `role` is the author's role when the host took it, as the reader kept it. A reader
      // that holds no notes (an older one) gives none, and the constellation then says nothing about itself.
      var kept = typeof reader.notes === 'function' ? reader.notes() : [];
      kept.forEach(function (n) {
        var it = { id: n.id, seq: n.seq, author: n.author, at: Date.parse(n.receivedAt), epoch: null }, got = P.noteRead(n.note);
        if (!got) { it.state = 'broken'; it.why = WORDS.other; bad++; }
        else if (got.about) { it.about = got.about; it.role = n.role; it.state = 'about'; }
        else if (got.event) { it.event = got.event; it.role = n.role; it.state = 'event'; }
        else { it.rsvp = got.rsvp; it.state = 'rsvp'; }
        open.push(it);
      });
      open.sort(function (a, b) { return a.seq - b.seq; });
      var nextPublic;
      if (!space.room) { space.about = aboutText(open); nextPublic = eventState(open, info, P); }
      return { name: info.name, sealed: false, items: open, dropped: reader.cardsDropped + (reader.notesDropped || 0), waiting: 0, broken: bad, texts: reader.textPosts, space: space, roster: rosterOf(info), viewer: o.viewer, creator: typeof info.createdBy === 'string' ? info.createdBy : null, event: nextPublic };
    }
    var posts = reader.posts(), byEpoch = {}, items = [], waiting = 0, broken = 0, i;
    posts.forEach(function (p) { (byEpoch[p.epoch] = byEpoch[p.epoch] || []).push(p); });
    var opened = {};
    var epochs = Object.keys(byEpoch).map(Number);
    for (var e = 0; e < epochs.length; e++) {
      var n = epochs[e], key = null, trouble = false;
      try { key = await o.keys.get(info.cx, n); } catch (err) { trouble = true; }
      try {
        for (i = 0; i < byEpoch[n].length; i++) {
          var p = byEpoch[n][i], it = { id: p.id, seq: p.seq, author: p.author, at: Date.parse(p.receivedAt), epoch: n };
          if (!key) { it.state = 'wait'; it.why = trouble ? WORDS.keyless : null; waiting++; }
          else {
            try {
              // a sealed post is a card, a line of chat, a call announcement or a reaction (keo-cxpost.js openAny). A line of chat is READABLE (it can be answered and reacted to) but is NOT a
              // postcard: it has a state of its own and the reel (threads, feedPage, cardOf, repliesPage) never sees it. The announcement and the reaction are kept apart, never drawn and never counted as broken
              var got = await P.openAny({ kind: 'sealed', sealed: p.sealed }, key, { space: info.cx, author: p.author, epoch: n });
              if (got.signal) { it.signal = got.signal; it.state = 'signal'; }
              else if (got.reaction) { it.reaction = got.reaction; it.state = 'reaction'; }
              else if (got.chat) { it.chat = got.chat; it.card = P.chatCard(got.chat); it.state = 'chat'; }
              else if (got.about) { it.about = got.about; it.role = p.role; it.state = 'about'; }
              else if (got.event) { it.event = got.event; it.role = p.role; it.state = 'event'; }
              else if (got.rsvp) { it.rsvp = got.rsvp; it.state = 'rsvp'; }
              else { it.card = got.card; it.state = 'open'; }
            }
            catch (err) {
              it.state = 'broken'; broken++;
              it.why = err && err.code === 'card' && typeof err.message === 'string' ? err.message : err && err.code === 'damaged' ? WORDS.damaged : WORDS.other;
            }
          }
          opened[p.id] = it;
        }
      } finally { wipe(key); }
    }
    for (i = 0; i < posts.length; i++) items.push(opened[posts[i].id]);
    // a private constellation that is not a room says what it says about itself; a room has its look (roomView) and the other kinds have no such text
    if (space.isPrivate && !space.room) space.about = aboutText(items);
    var nextEvent = space.isPrivate && !space.room ? eventState(items, info, P) : undefined;
    return { name: info.name, sealed: true, items: items, dropped: reader.postsDropped, waiting: waiting, broken: broken, space: space, roster: rosterOf(info), viewer: o.viewer, creator: typeof info.createdBy === 'string' ? info.createdBy : null, event: nextEvent };
  }

  // A ROOM's settings and look, as they stand in its log (keo-cxroom.js; the reader keeps the latest `room-set` unopened, keo-cxlog.js `lookEntry`). o: { reader, keys:
  // { get(space, epoch) }, room: keo-cxroom.js, epoch: keo-epoch.js }. -> null when the constellation is not a room, else
  //   { parent (a name on the same host), join ('open' | 'invite'), sealed (is the room private), voice, video, ephemeral (each true or false), archived (only when true), look, lookState, why? }
  //   lookState 'none' (nobody has set a look: look is null), 'open' (look is { title?, activity?, pinned? }, rebuilt field by field through keo-cxroom.js and never what was
  //   parsed), 'wait' (a private room's look under a key this device does not hold: not a fault, `why` says so), 'broken' (under a held key that does not open, or opens to
  //   something that is not a look: counted by nobody, never thrown, `why` says so).
  // WHO SET IT: the author of the verified statement, which the sealed header binds, so a look sealed by one person and sent as another's does not open. A key is held for the
  // moment of opening and overwritten after; only keys this device ALREADY holds are used, as for posts.
  async function roomView(o) {
    var reader = o.reader, info = reader.info(), R = o.room;
    if (info.parent === undefined) return null;
    var flags = info.room || {}, sealed = !!(info.policy && info.policy.sealed);
    var view = { parent: info.parent, join: info.policy && info.policy.join === 'open' ? 'open' : 'invite', sealed: sealed, voice: flags.voice === true, video: flags.video === true, ephemeral: flags.ephemeral === true, look: null, lookState: 'none' };
    if (info.archived === true) view.archived = true;      // only when it is so, as the host's summary does: a room that was never archived reads exactly as before
    var entry = reader.lookEntry();
    // the look is only the entry the state says it is: a state with no look (no `room-set` yet, or a log with none taken) shows none, whatever else is held
    if (!entry || flags.look !== entry.seq) return view;
    var b = entry.body;
    if (!sealed) {
      var clear = {};
      R.LOOK_FIELDS.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(b, k)) clear[k] = b[k]; });
      if (R.lookError(clear)) { view.lookState = 'broken'; view.why = WORDS.lookBroken; return view; }
      view.look = R.lookOf(clear); view.lookState = 'open';
      return view;
    }
    var sb = b && b.sealed, n = sb && sb.epoch, key = null, trouble = false;
    if (!Number.isInteger(n)) { view.lookState = 'broken'; view.why = WORDS.lookBroken; return view; }
    try { key = await o.keys.get(info.cx, n); } catch (err) { trouble = true; }
    if (!key) { view.lookState = 'wait'; view.why = trouble ? WORDS.lookKeyless : WORDS.lookWait; return view; }
    var bytes = null;
    try {
      bytes = await o.epoch.openBody(sb, key, { space: info.cx, epoch: n, author: entry.author });
      var opened = JSON.parse(new TextDecoder().decode(bytes));
      if (R.openedLookError(opened)) throw new Error('not a look');
      var look = {};
      Object.keys(opened).forEach(function (k) { if (k !== 'v' && k !== 'kind') look[k] = opened[k]; });
      view.look = R.lookOf(look); view.lookState = 'open';
    } catch (err) { view.look = null; view.lookState = 'broken'; view.why = WORDS.lookBroken; }
    finally { wipe(key); wipe(bytes); }
    return view;
  }

  // The threads of what was opened: for each post that is a reply to a readable, earlier post, which one; `top` is every other readable post, newest first.
  // Only POSTCARDS are threaded, which is what the lounge's reel draws; a line of chat is left out unless `withChat` is true (a room's chat is the one place that draws them). A postcard
  // that answers a line of chat has no postcard to hang from, so it is listed on its own like any reply to a post that cannot be read here.
  function threads(res, withChat) {
    var byId = {}, kids = {}, top = [];
    var readable = function (it) { return it.state === 'open' || (withChat === true && it.state === 'chat'); };
    res.items.forEach(function (it) { if (readable(it)) byId[it.id] = it; });
    res.items.forEach(function (it) {
      if (!readable(it)) return;
      var par = it.card.replyTo && byId[it.card.replyTo.id];
      if (par && par.seq < it.seq) (kids[par.id] = kids[par.id] || []).push(it); else top.push(it);
    });
    top.reverse();
    return { byId: byId, kids: kids, top: top };
  }

  // WHO IS IN A CALL, from the announcements in what was opened. Each person's LATEST announcement decides: 'started' means they are in the call, 'ended' that they left. An
  // announcement older than ttlMs (by the host's own time, a claim of its clock) is let go, so a person whose device died in the middle of a call is not shown for ever.
  // Only a private constellation has any (a call is only made in one). -> { people: [{ author (DID), at (ms), id (the announcement's id), seq }] in the order they began, newest
  // last, count }. Never a key or a sealed body; the authors are the DIDs of the checked statements, as for any post. `now` is passed in so a test can fix it.
  function callsOf(res, now, ttlMs) {
    var latest = Object.create(null), out = [];
    res.items.forEach(function (it) { if (it.state === 'signal' && (!latest[it.author] || it.seq > latest[it.author].seq)) latest[it.author] = it; });
    Object.keys(latest).forEach(function (a) {
      var it = latest[a];
      if (it.signal === 'started' && Number.isFinite(it.at) && now - it.at < ttlMs && now - it.at > -ttlMs) out.push({ author: a, at: it.at, id: it.id, seq: it.seq });
    });
    out.sort(function (x, y) { return x.seq - y.seq; });
    return { people: out, count: out.length };
  }

  // REACTIONS, counted on this device from the reactions the members made (keo-cxpost.js sealReaction). A person holds ONE reaction to a post at most, the latest
  // they made in the log's order: `on: true` puts that kind in place of the one held (a goose after a star is a goose and no star), `on: false` lets go of that kind if it is the one held
  // (and does nothing otherwise); reacting again is the same, not two. Only a reaction to a post that is READABLE here as a card and was taken
  // EARLIER in the log counts (the rule replies follow: a post cannot be answered, or starred, before it exists, and one that cannot be read cannot be shown a count). A person's
  // own reaction to their own post counts like anybody's. The reader holds only the newest posts of a very long log, so the counts are of what it holds and an older reaction may be
  // missing; they are never made up for what is not held. `viewer` (a DID, or nothing) is whose `mine` is. -> { byPost: { id: { star, goose, mine: { star, goose } } } } for posts with
  // at least one reaction held; `forPost` gives the zero row for the others. Never a DID: only counts and the viewer's own yes or no.
  var KINDS = ['star', 'goose'];
  function zeroRow() { return { star: 0, goose: 0, mine: { star: false, goose: false } }; }
  function reactionsOf(res) {
    var byId = Object.create(null), mine = Object.create(null), byPost = Object.create(null);
    res.items.forEach(function (it) { if (it.state === 'open' || it.state === 'chat') byId[it.id] = it; });     // a line of chat can be starred too (only a chat window draws the count)
    res.items.forEach(function (it) {
      if (it.state !== 'reaction' || !it.reaction) return;
      var t = byId[it.reaction.post];
      if (!t || t.seq >= it.seq || KINDS.indexOf(it.reaction.what) < 0) return;
      var k = it.author + '|' + it.reaction.post;
      (mine[k] || (mine[k] = [])).push(it);
    });
    // ONE reaction a person per post: the person's reactions are read in the log's order and the one held at the end counts. `on` puts that kind in the place of whatever was held; taking
    // back only lets go of the kind that is held (so a late "star off" cannot undo a goose chosen after the star). Anything that is not exactly `on: true` is a taking back.
    Object.keys(mine).forEach(function (k) {
      var list = mine[k].sort(function (a, b) { return a.seq - b.seq; }), held = null;
      list.forEach(function (it) {
        if (it.reaction.on === true) held = it.reaction.what;
        else if (held === it.reaction.what) held = null;
      });
      if (held === null) return;
      var post = list[0].reaction.post, row = byPost[post] || (byPost[post] = zeroRow());
      row[held]++;
      if (typeof res.viewer === 'string' && list[0].author === res.viewer) row.mine[held] = true;
    });
    return { byPost: byPost };
  }

  function envelopeOf(it, res, P) { return P.viewEnvelope(it.card, { id: it.id, author: it.author, at: it.at, constellation: res.name }); }
  // `reactions` is counted afresh by every call that makes rows (the page functions below pass it in), so a row handed to the world shares nothing with what any other call hands out
  function rowOf(it, th, res, P, rx) {
    var r = rx && rx.byPost[it.id];
    return { objId: it.id, replies: (th.kids[it.id] || []).length, reactions: r || zeroRow(), envelope: envelopeOf(it, res, P) };
  }

  // What the screen is told besides the posts: how many could not be shown, and why, in words.
  function noteOf(res) {
    var parts = [];
    if (res.waiting) parts.push(plural(res.waiting, 'post is', 'posts are') + ' under a key this device does not hold. If a key is waiting for you, Approve in the Constellations window opens it; ' +
      'posts made before you came or after you left cannot be read here.');
    if (res.broken) parts.push(plural(res.broken, 'post was', 'posts were') + ' left out because ' + (res.broken === 1 ? 'it does' : 'they do') + ' not open to a card this device can show.');
    if (res.texts) parts.push(plural(res.texts, 'post here is', 'posts here are') + ' plain text, which is not a postcard and is not shown.');
    if (res.dropped) parts.push('This device holds only the newest posts of a very long log: ' + plural(res.dropped, 'older post is', 'older posts are') + ' not shown.');
    return parts.join(' ');
  }
  function limitOf(l) { return Number.isInteger(l) && l >= 1 ? Math.min(l, MAX_PAGE) : DEFAULT_PAGE; }
  function cursorOf(c) {
    if (c === undefined || c === null) return { ok: true, at: null };
    var n = typeof c === 'string' && /^[0-9]{1,12}$/.test(c) ? Number(c) : c;
    return Number.isInteger(n) && n >= 1 ? { ok: true, at: n } : { ok: false };
  }
  var BAD_CURSOR = 'That is not a place in the feed.';
  function badId(id) { return typeof id !== 'string' || !ID_RE.test(id); }

  // A page of the feed: the posts that answer nothing readable here, newest first. a: { limit?, cursor? } (the cursor is what the last page gave).
  // -> { postcards: [{ objId, replies, envelope }], cursor (null when no more), text, space, event? } or { error }
  //   event  the next event of a private constellation (eventView: null for none, the card's fields for one that has not begun); the field is LEFT OUT where this reader cannot tell
  //          (a plain constellation, a room), so a screen can tell a shell that keeps events from one that does not. `now` is the clock, for a test to hold still.
  function feedPage(res, P, a, now) {
    a = a || {};
    var cur = cursorOf(a.cursor), limit = limitOf(a.limit);
    if (!cur.ok) return { error: BAD_CURSOR };
    var th = threads(res), rx = reactionsOf(res), list = th.top.filter(function (it) { return cur.at === null || it.seq < cur.at; });
    var page = list.slice(0, limit);
    var out = { postcards: page.map(function (it) { return rowOf(it, th, res, P, rx); }), cursor: list.length > page.length ? String(page[page.length - 1].seq) : null, text: noteOf(res), space: Object.assign({}, res.space) };
    if (res.event !== undefined) out.event = eventView(res.event, res.viewer, typeof now === 'number' ? now : Date.now());
    return out;
  }
  // A ROOM'S CHAT: every post that is readable as a card OR as a line of chat, replies too, in the order the log numbered them (oldest first): the newest `limit` of those that come
  // before `cursor`. This is the only reader that gives a line of chat (a postcard's feed, one card and a card's replies never do: see threads).
  // A chat is one flat list, so a post that answers another is a row of its own and names the one it answers (`envelope.replyTo.objId`) whether or not that one is held here.
  // a: { limit? (default CHAT_PAGE, at most CHAT_MAX), cursor? (the number the last page's oldest row had: what is older comes before it) }.
  // -> { postcards: [{ objId, replies, reactions, mine, envelope }], cursor (null when nothing older is held), text, space } or { error }
  //   mine  whether the viewer wrote the post, worked out here from the signed statement's author, so the world is never given the viewer's DID to compare with
  // Posts that wait for a key or do not open are not rows; `text` says how many, in words, as the feed does. Never a key, a sealed body or the constellation's id.
  var CHAT_PAGE = 50, CHAT_MAX = 100;
  function chatLimitOf(l) { return Number.isInteger(l) && l >= 1 ? Math.min(l, CHAT_MAX) : CHAT_PAGE; }
  function chatPage(res, P, a) {
    a = a || {};
    var cur = cursorOf(a.cursor), limit = chatLimitOf(a.limit);
    if (!cur.ok) return { error: BAD_CURSOR };
    var th = threads(res, true), rx = reactionsOf(res);
    var held = res.items.filter(function (it) { return (it.state === 'open' || it.state === 'chat') && (cur.at === null || it.seq < cur.at); });
    var page = held.slice(Math.max(0, held.length - limit));
    var rows = page.map(function (it) { var r = rowOf(it, th, res, P, rx); r.mine = typeof res.viewer === 'string' && it.author === res.viewer; return r; });
    return { postcards: rows, cursor: held.length > page.length ? String(page[0].seq) : null, text: noteOf(res), space: Object.assign({}, res.space) };
  }
  // One post, whole. -> { postcard: { objId, replies, envelope } } or { error } (a sentence that says whether the post is under a key not held, or does not open)
  function cardOf(res, P, id) {
    if (badId(id)) return { error: 'That is not the id of a post.' };
    var it = res.items.filter(function (x) { return x.id === id; })[0];
    if (!it) return { error: 'There is no such post in this constellation, or this device no longer holds it.' };
    if (it.state === 'wait') return { error: it.why || 'This post is under a key this device does not hold yet. If a key is waiting for you, Approve in the Constellations window opens it.' };
    if (it.state === 'broken') return { error: it.why };
    if (it.state !== 'open') return { error: 'That post is not a postcard.' };
    return { postcard: rowOf(it, threads(res), res, P, reactionsOf(res)) };
  }
  // The direct replies to one post, oldest first. a: { limit?, cursor? }. -> { postcards, cursor, text } or { error }
  function repliesPage(res, P, id, a) {
    a = a || {};
    if (badId(id)) return { error: 'That is not the id of a post.' };
    var cur = cursorOf(a.cursor), limit = limitOf(a.limit);
    if (!cur.ok) return { error: BAD_CURSOR };
    var th = threads(res), rx = reactionsOf(res);
    if (!th.byId[id]) return { error: 'There is no post of that id that can be read here.' };
    var list = (th.kids[id] || []).filter(function (it) { return cur.at === null || it.seq > cur.at; }), page = list.slice(0, limit);
    return { postcards: page.map(function (it) { return rowOf(it, th, res, P, rx); }), cursor: list.length > page.length ? String(page[page.length - 1].seq) : null, text: '' };
  }

  // NAMES. A post's author is a DID; the constellation's host may have given that person a name, and `name@host` is what a person is shown instead of the DID
  // (the same name on two hosts is two people, which is why the host is part of it). `authorName` goes on the envelope beside `did`, which stays: it is a label for
  // drawing, put there only for a name keo-cxlog.js fetchNames checked (the host's signature under the pinned key and the person's own claim), and absent for a
  // person with no name there or when the host could not be asked. Nothing is ever made up for a person who has none.
  function listOf(page) { return page.postcards || (page.postcard ? [page.postcard] : []); }
  // the authors (DIDs, once each) of the postcards an answer holds
  function authorsOf(page) {
    var seen = Object.create(null), out = [];
    listOf(page).forEach(function (pc) { var d = pc.envelope && pc.envelope.did; if (typeof d === 'string' && !seen[d]) { seen[d] = true; out.push(d); } });
    return out;
  }
  // puts `authorName` on each envelope whose author has a name in `names` ({ did: 'name@host' }), and takes it off one that has not
  function nameEnvelopes(page, names) {
    listOf(page).forEach(function (pc) {
      var env = pc.envelope, n = env && Object.prototype.hasOwnProperty.call(names, env.did) ? names[env.did] : null;
      if (n) env.authorName = n; else if (env) delete env.authorName;
    });
    return page;
  }

  var logic = { eventState: eventState, eventView: eventView, MAX_FACES: MAX_FACES, aboutText: aboutText, rosterOf: rosterOf, membersPage: membersPage, roomView: roomView, gather: gather, threads: threads, feedPage: feedPage, chatPage: chatPage, cardOf: cardOf, repliesPage: repliesPage, noteOf: noteOf, callsOf: callsOf, reactionsOf: reactionsOf, authorsOf: authorsOf, nameEnvelopes: nameEnvelopes, MAX_OWNERS: MAX_OWNERS, WORDS: WORDS, DEFAULT_PAGE: DEFAULT_PAGE, MAX_PAGE: MAX_PAGE, CHAT_PAGE: CHAT_PAGE, CHAT_MAX: CHAT_MAX };
  if (node) { module.exports = logic; return; }
  root.keoCxFeedLogic = logic;

  // ---- the page's own wiring: who is signed in, which constellations may be read, and for how long what was read is kept ---------------------------------------
  // Reading a constellation is its whole log from its host, so the opened result of the LAST constellation asked about is kept for a short while (a second
  // card or a second page of the same feed is answered from it) and cleared when the session ends or something is posted. A PRIVATE constellation is read only
  // when it is ON THE PERSON'S LIST (the keys this device holds are the only way into it, and the world must not make the shell work on one the person has not
  // added). A constellation that is NOT private may be read from its address without being on the list: its log is public, the shell sends plain GETs only and asks
  // for no key, and that is what lets a person look at a listed constellation before joining it. What that lets a world do is make the shell read a public
  // log at any host address it names (the same reach `cx.lookup` has); the host's key is pinned only after its receipts verify (keo-hostclient.js).
  var FRESH_MS = 5 * 1000, KEEP_MS = 60 * 1000;
  var cache = null, inflight = null;       // { sid, address, at, res }  /  { sid, address, promise }

  function who() { return root.keoIdentity && root.keoIdentity.sessionWorldKey(); }
  function ready() { return !!(root.keoCxList && root.keoEpochKeys && root.keoHostClient && root.keoCxPost && root.keoCxView); }

  function load(text, maxAgeMs) {
    var s = who();
    if (!s) return Promise.reject(new Error('Sign in first.'));
    if (!ready()) return Promise.reject(new Error('The code that reads constellations is not loaded.'));
    var p = root.keoCxView.parse(text);
    if (!p.ok) return Promise.reject(new Error(p.error));
    if (cache && cache.sid === s.did && cache.address === p.address && Date.now() - cache.at < maxAgeMs) return Promise.resolve(cache.res);
    if (inflight && inflight.sid === s.did && inflight.address === p.address) return inflight.promise;
    var mine = { sid: s.did, address: p.address, promise: null };
    mine.promise = root.keoCxList.list().then(function (listed) {
      var onList = listed.some(function (g) { return g.host === p.host && g.name === p.name; });
      return root.keoHostClient.readConstellation({ host: p.host, name: p.name }).then(function (got) { return { got: got, onList: onList }; });
    }).then(function (x) {
      var sealed = !!(x.got.reader.info().policy && x.got.reader.info().policy.sealed);
      if (sealed && !x.onList) throw new Error(p.address + ' is not on your list. Add it from the Constellations window first.');
      var keys = { get: function (space, n) { return root.keoEpochKeys.get(space, n); } };
      return gather({ reader: x.got.reader, keys: keys, post: root.keoCxPost, viewer: mine.sid }).then(function (res) {
        // what `named` needs to ask the host for the names of the people on a page: whose session this is, which constellation, and how to ask
        res.sid = mine.sid; res.address = p.address; res.askNames = x.got.names;
        // a room's settings and look, read once with the posts (the look is small); null for a constellation that is not a room
        return roomView({ reader: x.got.reader, keys: keys, room: root.keoCxRoom, epoch: root.keoEpoch }).then(function (rv) { res.room = rv; return res; });
      });
    }).then(function (res) {
      if (inflight === mine) inflight = null;
      var c = who();
      if (!c || c.did !== mine.sid) throw new Error('The session ended.');
      cache = { sid: mine.sid, address: p.address, at: Date.now(), res: res };
      return res;
    }, function (e) { if (inflight === mine) inflight = null; throw e; });
    inflight = mine;
    return mine.promise;
  }
  function answer(r) { return r.error ? Promise.reject(new Error(r.error)) : r; }
  function withAddress(text, r) { var p = root.keoCxView.parse(text); r.address = p.address; return r; }
  function forget() { cache = null; inflight = null; parentMemo = null; }

  // THE PARENT OF A CLUSTER, for the members answer (membersPage above): { name, dids } (the name of the constellation the cluster belongs to and the people it lists), or null for a
  // constellation that is not a cluster, for a person who is neither an owner nor an admin of it (they are told nothing about the parent, so it is not read for them), and when the
  // parent could not be read (a host that fails, a key that changed, a session that ended while it was read): then the answer simply carries no `parent`, no `takeover` and no
  // `out`, as before, and the press on Take over is still checked by the shell. It is a SECOND whole-log read (the parent's), made at most every FRESH_MS and shared by two asks at once.
  var parentMemo = null;       // { sid, key, at, promise }
  function parentOf(res) {
    if (!res.room || typeof res.room.parent !== 'string' || !res.room.parent || !res.space || res.space.manage !== true) return Promise.resolve(null);
    var p = root.keoCxView.parse(res.address);
    if (!p.ok) return Promise.resolve(null);
    var key = p.host + '/c/' + res.room.parent;
    if (parentMemo && parentMemo.sid === res.sid && parentMemo.key === key && Date.now() - parentMemo.at < FRESH_MS) return parentMemo.promise;
    var mine = { sid: res.sid, key: key, at: Date.now(), promise: null };
    mine.promise = root.keoHostClient.readConstellation({ host: p.host, name: res.room.parent }).then(function (got) {
      var c = who();
      if (!c || c.did !== mine.sid) return null;
      return { name: res.room.parent, dids: Object.keys(got.reader.info().members || {}) };
    }).then(null, function () { if (parentMemo === mine) parentMemo = null; return null; });
    parentMemo = mine;
    return mine.promise;
  }

  // The names of the people on a page. What the host said is kept for a while apart from the read above (a post or a join drops that read, not who somebody is): a name
  // for NAME_TTL_MS, "no name there" for NAME_NONE_MS (a person may take one soon), and a host that could not be asked (an old host with no such route, a refusal, a
  // network fault) is not asked again for NAME_FAIL_MS, so a feed is never made slower by a host that cannot answer. A failure only means nobody is named: the feed is
  // answered either way. The memory is per session and constellation and is dropped when the session ends.
  var NAME_TTL_MS = 5 * 60 * 1000, NAME_NONE_MS = 60 * 1000, NAME_FAIL_MS = 60 * 1000;
  var nameMemo = {}, nameFail = {};
  function forgetNames() { nameMemo = {}; nameFail = {}; }
  function resolveNames(res, dids) {
    var out = {}, need = [], now = Date.now(), fk = res.sid + '|' + res.address;
    dids.forEach(function (d) {
      var m = nameMemo[fk + '|' + d];
      if (m && now - m.at < (m.text ? NAME_TTL_MS : NAME_NONE_MS)) { if (m.text) out[d] = m.text; } else need.push(d);
    });
    if (!need.length || typeof res.askNames !== 'function' || (nameFail[fk] && now - nameFail[fk] < NAME_FAIL_MS)) return Promise.resolve(out);
    return res.askNames(need).then(function (r) {
      var c = who();
      if (!c || c.did !== res.sid) return out;                    // the session ended while the host answered: nothing is kept
      need.forEach(function (d) { var t = r && r.names && r.names[d]; nameMemo[fk + '|' + d] = { text: t || null, at: Date.now() }; if (t) out[d] = t; });
      return out;
    }, function () { nameFail[fk] = Date.now(); return out; });
  }
  // `extra` is more people to ask the names of in the SAME request (the feed asks for the creator of a private constellation, once, with the authors on the page)
  function named(res, r, extra) {
    var dids = authorsOf(r), seen = Object.create(null);
    dids.forEach(function (d) { seen[d] = true; });
    (extra || []).forEach(function (d) { if (typeof d === 'string' && !seen[d]) { seen[d] = true; dids.push(d); } });
    return resolveNames(res, dids).then(function (m) { return { page: nameEnvelopes(r, m), names: m }; });
  }
  function finish(res, a, r, extra) { return (r.error ? answer(r) : named(res, r, extra)).then(function (x) { return withAddress(a.address, r.error ? x : x.page); }); }
  // WHO BEGAN a constellation (private or not, but not a room), as the feed's `space.createdBy`: the name@host the constellation's host gave the author of its first statement, checked, or nothing.
  // Asked for in the same request as the authors' names, and only for the feed, so the other answers (a room's chat, a card, its replies) ask for no one more.
  function creatorOf(res) { return res.space && res.space.room !== true && typeof res.creator === 'string' ? [res.creator] : []; }
  function feedAnswer(res, a, page) {
    var who = creatorOf(res);
    if (page.error || !who.length) return finish(res, a, page);
    return named(res, page, who).then(function (x) {
      if (x.names[who[0]]) page.space.createdBy = x.names[who[0]];
      return withAddress(a.address, x.page);
    });
  }
  if (root.keoIdentity && root.keoIdentity.onEnd) root.keoIdentity.onEnd(function () { forget(); forgetNames(); });

  root.keoCxFeed = {
    forget: forget,
    // a: { address, limit?, cursor? }. The first page (no cursor) is a read of the host at most every FRESH_MS; the next ones come from what that read found.
    feed: function (a) { a = a || {}; return load(a.address, a.cursor == null ? FRESH_MS : KEEP_MS).then(function (res) { return feedAnswer(res, a, feedPage(res, root.keoCxPost, a)); }); },
    // THE NEXT EVENT as this reader holds it, read afresh (no memory): null for none, else { root, id, title, start, where, at, answers: [{ did, what, seq }] }, past or not. For the shell's
    // own code only (keo-cxwrite.js eventSet and rsvp name the event by its `root`); NOT reached from the world: the DIDs and the time belong to the shell. a: { address }
    eventNow: function (a) { a = a || {}; return load(a.address, 0).then(function (res) { return res.event === undefined ? null : res.event; }); },
    // a room's chat, flat and oldest first (chatPage above). The first page (no cursor) is a read of the host at most every FRESH_MS, like the feed's.
    chat: function (a) { a = a || {}; return load(a.address, a.cursor == null ? FRESH_MS : KEEP_MS).then(function (res) { return finish(res, a, chatPage(res, root.keoCxPost, a)); }); },
    card: function (a) { a = a || {}; return load(a.address, KEEP_MS).then(function (res) { return finish(res, a, cardOf(res, root.keoCxPost, a.id)); }); },
    replies: function (a) { a = a || {}; return load(a.address, KEEP_MS).then(function (res) { return finish(res, a, repliesPage(res, root.keoCxPost, a.id, a)); }); },
    // WHO IS IN A CALL right now in a private constellation, for the notice that tells the others: [{ did, at, id, seq, name? }] from the announcements the members made (callsOf), `name`
    // the name@host the host has given that person, checked, when there is one. Reads the log of the constellation like every other read here (the 5-second memory is shared),
    // asks for no key but those held and no passkey. For this page only (keo-cxcalls.js): the DIDs are not for the world. a: { address, ttlMs }
    calls: function (a) {
      a = a || {};
      return load(a.address, FRESH_MS).then(function (res) {
        if (!res.space.isPrivate) return { address: res.address, people: [] };
        var c = callsOf(res, Date.now(), a.ttlMs > 0 ? a.ttlMs : 2 * 60 * 60 * 1000);
        var dids = c.people.map(function (p) { return p.author; });
        return resolveNames(res, dids).then(function (m) {
          return { address: res.address, name: res.name, people: c.people.map(function (p) { var o = { did: p.author, at: p.at, id: p.id, seq: p.seq }; if (m[p.author]) o.name = m[p.author]; return o; }) };
        });
      });
    },
    // WHO IS IN a constellation or a room, for the members column of a room window: { address, people: [{ did, role, you, name?, out? }], total, parent?, takeover? } (membersPage above). The
    // DIDs are the log's own list, public in it and on every post; `name` is the name@host the constellation's host gave that person, checked (a person with none has no field and is
    // shown by the DID). For an owner or an admin of a CLUSTER the answer also says which people have left the constellation it belongs to (`out`), its name (`parent`) and whether the
    // viewer may take the cluster over (`takeover`): that needs the parent's log too. Plain GETs of the logs and of the host's names route, no question, no passkey, no key; a private
    // constellation only when it is on the person's list, as for its posts.
    members: function (a) {
      a = a || {};
      return load(a.address, FRESH_MS).then(function (res) {
        var dids = (res.roster || []).map(function (m) { return m.did; });
        return Promise.all([resolveNames(res, dids), parentOf(res)]).then(function (x) { return withAddress(a.address, membersPage(res, x[0], x[1])); });
      });
    },
    // a room's settings and look: { address, parent, join, sealed, voice, video, ephemeral, look, lookState, why?, manage } (roomView above; `manage` is whether the viewer is an
    // owner or an admin of THIS room, so a screen can leave out the settings gear the shell would refuse). Nothing is asked of the host but the log.
    room: function (a) {
      a = a || {};
      return load(a.address, FRESH_MS).then(function (res) {
        if (!res.room) throw new Error(res.address + ' is not a room.');
        var out = JSON.parse(JSON.stringify(res.room));
        out.manage = res.space.manage === true;
        return withAddress(a.address, out);
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
