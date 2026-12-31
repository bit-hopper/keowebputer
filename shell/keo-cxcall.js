// A call in a private constellation or room (audio), SHELL side. Runs in the extension's own page, like keo-call.js and for the same reasons: only this page may capture a
// microphone, hold the group's keys or draw the panel that says who is in the call. The world gets a way to ASK for a call and plain-data events about it (state, the
// names of the people, whether the microphone is on), never a stream, a key, a ticket or somebody's identity.
//
// The rules (the world is assumed hostile):
//  - Capture starts only after the person clicks "Join" in the panel this page draws, outside the world's frame. A request from the world (cx.call) only raises that panel,
//    after every refusal that can be said up front has been said in words; the panel names the constellation as THIS page parsed it, never text the world sent.
//  - The world may lower what is captured (mute: cx.call.lower) and never raise it, and may end the call.
//  - One call at a time, and not while a call over a connection (keo-call.js) is going.
//  - The sound is sealed under the group's key before it leaves this page (the relay never has the key): the call is joined only with a key this device holds, in a
//    constellation that is private. A constellation that is not private has no key, so it has no call yet.
//  - The relay is sent a ticket the host made for this person (keo-hostclient.js callTicket) and nothing else: no identity, no log, no key.
//  - THE OTHERS ARE TOLD. When the person's join has worked, a sealed post { kind: 'call-started' } is made in the constellation (d.announce, keo-cxwrite.js `signal`), and
//    { kind: 'call-ended' } when they leave, so members who are not in the call can be told it is going on (keo-cxcalls.js). The panel says so before the click on Join, which is
//    the consent: nothing else is asked. The announcement is BEST EFFORT: if it is refused (a key due, a room that keeps no chat, the host down) the call goes on and the panel
//    says the others were not told. Nothing is announced when the session ends (nobody can sign then); that announcement ages out by itself (keo-cxfeed.js callsOf).
//  - WHILE THE CALL IS ON the constellation is read again every WATCH_MS (d.every). Somebody who is no longer a member is dropped from the call by their own page with a
//    sentence (a courtesy: a modified client ignores it, and the relay is not told in this slice). The protection is the KEY: when an owner or an admin has made a new one (after
//    somebody left) it is handed to the running call (setKeys) and the sound is sealed under it from then on. Until it is made the call goes on and the panel SAYS that the person
//    who left could still hear (the owner decided: no auto-mute, no ending). A new key this device cannot open without the passkey is offered as "Approve new key" (the shell's
//    own question and one prompt); one that can be worked out (people added) is followed without asking. A member who has not switched still hears everyone, but cannot hear
//    people who already did until they approve. A read that fails changes nothing: the next one tries again.
//    The host tells the relay as soon as it takes a removal (keo-server tellRelay), and the relay drops that person and refuses their older tickets; the person's own call then
//    ends with the relay's word 'removed'. That is best effort (a relay that is down or unreachable is not retried for long), so the watcher above stays as the second line.
//  - BEFORE THE CLICK the panel says what the person is about to join, so the click is an informed one: the cluster's own title and activity line (words its owner chose, drawn as text
//    only; the cluster's real name and host stay on the card beside them, so a title cannot stand in for where the call is), what kind of call it is (voice; video, which this screen
//    cannot use; private; whether chat is kept) and who has said they are in the call. All of it comes from the log `d.read` has JUST read (`d.prime`: no second read, no key but those
//    this device holds, no passkey) and none of it goes to the world: it is for the person at the screen. The list of people is what members ANNOUNCED (keo-cxfeed.js callsOf), so it
//    can hold somebody whose device died (up to the two-hour limit) and miss somebody whose announcement was refused: a hint to look at, never a roster, which is why the card says
//    "In the call" with when it started and never "right now" or who is speaking. It is bounded (PRIME_MS): a read that is slow or fails leaves the card without the list, with a
//    sentence, and the join is still offered.
//  - VIDEO (a cluster whose owner switched video on, and nothing else: a constellation that is not a room has none, and the relay itself refuses a picture where the ticket says no
//    video). The call is joined with SOUND ONLY, exactly as before; the camera stays off until the person turns it on inside the call. Pressing "Camera on" in the panel this page draws
//    turns the camera on FOR THE PERSON ALONE (a local preview, nothing sent) and asks "Turn on your camera?"; only the green button in that question starts sending, sealed under the
//    same group key as the sound (frame encryption in the relay client's worker). "Not now" lets the camera go again. The world may turn the camera OFF (cx.call.lower, what 'cam')
//    and may never turn it on, and it is never handed a picture, a track or a stream: the pictures are drawn by THIS page (keo-cxstage.js) from tracks held here, and the world is
//    told no more than a yes or no for the person's own camera. The camera is let go on every way a call ends, like the microphone, and when the camera itself stops (unplugged).
//    The pictures of others come from the relay client's follow() (at most the relay's last-N video streams flow at once: the speaker, the pinned person and the last ones who spoke);
//    a person whose picture is not flowing, or who has no camera, is drawn as their picture-less tile.
// Not done in this slice: a call that survives the page reloading, a removal from a PARENT constellation reaching the calls of its rooms, 1080p, a pop-out window.
//
// `make(d)` holds the logic with every outside thing handed in, so a test can drive it with stand-ins; the page's own wiring and the panel are at the end and run only in
// the browser.
//   d.self() -> { did, label }              d.parse(text) -> { ok, host, name, address } | { ok: false, error }
//   d.read({ host, name }) -> { reader, names(dids) } (hostclient readConstellation)           d.ticket({ host, name }) -> { ticket, relay, expires }
//   d.keys.epochs(cx) -> [n], d.keys.get(cx, n) -> Uint8Array | null
//   d.mic() -> Promise<MediaStream>         d.join({ relay, ticket, e2ee }) -> call (the relay client's joinCall)      d.worker() -> Worker     d.play(track) -> stop()
//   d.cam() -> Promise<MediaStream>         the camera (video only), asked for only after the person's click on "Camera on" (optional: with none a cluster's video is not offered)
//   d.busy() -> sentence | null (another call is going)
//   d.announce({ address, what: 'started' | 'ended' }) -> Promise (optional: keo-cxwrite.js signal; a rejection is a sentence for the panel)
//   d.every(fn, ms) -> stop()               (optional: with none the call does not watch the constellation)
//   d.catchUp({ host, name }) -> Promise<{ approve }>   works out the keys that follow from one held (people added) and says whether one waits for the passkey (optional)
//   d.renew({ address }) / d.approve() -> Promise       the shell's own questions for a new key and for opening a waiting one (optional; a rejection is a sentence for the panel)
//   d.prime({ reader, me, cx }) -> Promise<{ look: { title?, activity? } | null, calls: [{ did, at }] }>   what the card shows before the click (optional: with none the card shows the
//                                                       cluster's name and host and nothing about who is there). `calls` are the members whose latest announcement says they are in a call.
//   d.primeMs (optional) overrides PRIME_MS
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else factory(root);
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var WATCH_MS = 15 * 1000;                         // how often the constellation is read while a call is on (the read is the whole log: its cost has not been measured)
  var KEEP_KEYS = 200;                              // the newest epochs given to the call's worker (a person who was in more than this many key changes is not helped by older ones)
  var JOIN_MS = 30000;                              // the time the join may take before it is called failed
  var PRIME_MS = 6000;                              // the time the card may wait to learn who is in the call; after it the card is shown without (and says so)
  var PICTURES = 6;                                 // the row of pictures: five people and a "+N" tile when there are more
  // The picture is sent as three layers (a 1280x720 camera: 320x180, 640x360 and the whole), lowest first, so the relay can give a small tile the small one and the speaker the big
  // one (the relay client's follow() chooses). The bit rates are the ones the relay's own browser test used (sfu/tests/real-call.mjs); not measured on a real network.
  var SIMULCAST = [{ rid: 'r0', scaleResolutionDownBy: 4, maxBitrate: 300000 }, { rid: 'r1', scaleResolutionDownBy: 2, maxBitrate: 900000 }, { rid: 'r2', scaleResolutionDownBy: 1, maxBitrate: 2400000 }];
  var CAM_START_KBPS = 2400;                        // codecOptions.videoGoogleStartBitrate, as in that test, so the biggest layer starts at once
  var NO_CAMERA = 'This device has no camera, so you are in with sound only. The others see your picture tile.';
  var CAMERA_REFUSED = 'The browser did not allow the camera, so you are in with sound only. You can change that in the browser\'s settings for this page, then press Camera on.';

  function say(msg) { var e = new Error(msg); e.name = 'CallError'; return e; }
  function sentenceOf(e, fallback) { return e && typeof e.message === 'string' && e.message ? e.message : fallback; }
  function wipe(b) { if (b && b.fill) b.fill(0); }

  // ---- what the card says before the click (pure: tested in Node) ----------------------------------------------------------------------------------
  // How long ago something began, in words a person reads at a glance. Never exact: the time is the host's own claim of its clock.
  function startedText(at, now) {
    if (!Number.isFinite(at) || !Number.isFinite(now)) return '';
    var ms = Math.max(0, now - at), m = Math.round(ms / 60000), h = Math.round(ms / 3600000);
    if (ms < 60000) return 'Started less than a minute ago';
    if (m < 60) return 'Started about ' + m + (m === 1 ? ' minute' : ' minutes') + ' ago';
    return 'Started about ' + h + (h === 1 ? ' hour' : ' hours') + ' ago';
  }
  // A name the host gave ('name@host') drawn short when it is on the constellation's OWN host: the card already says which host that is, and on one host a name is one person.
  // A name from any other host keeps its '@host', because the same name on two hosts is two people.
  function shortName(full, host) {
    if (typeof full !== 'string' || !full) return null;
    var at = full.lastIndexOf('@');
    if (at > 0 && host && full.slice(at + 1).toLowerCase() === String(host).toLowerCase()) return full.slice(0, at);
    return full;
  }
  // The sentence about who is there, as pieces the page draws ({ text, bold }): names are listed only where there are names (two at most, then "and N others"); people the host has
  // given no checked name are counted, never listed as "Someone, Someone".
  function whoLine(people, host) {
    var n = people ? people.length : 0;
    if (!n) return [];
    var named = people.filter(function (p) { return p && typeof p.name === 'string' && p.name; }).map(function (p) { return shortName(p.name, host); });
    var verb = n === 1 ? ' is in the call' : ' are in the call';
    if (!named.length) return [{ text: n === 1 ? 'Somebody' : n + ' people', bold: false }, { text: verb, bold: false }];
    var out = [], shown = (n === named.length && n <= 3) ? named : named.slice(0, 2), rest = n - shown.length;
    shown.forEach(function (s, i) {
      if (i > 0) out.push({ text: i === shown.length - 1 && !rest ? ' and ' : ', ', bold: false });
      out.push({ text: s, bold: true });
    });
    if (rest) out.push({ text: ' and ' + rest + (rest === 1 ? ' other' : ' others'), bold: false });
    out.push({ text: verb, bold: false });
    return out;
  }
  // What the card holds, worked out from the log the page has read (`info`) and what `d.prime` found (`raw`: undefined when the module has no way to ask, null when asking failed
  // or took too long, else { look, people }). `people` is undefined (not asked), null (could not be read) or the list of the OTHER members whose announcement stands.
  function primeOf(ctx, raw) {
    var info = ctx.info || {}, room = info.parent !== undefined, flags = info.room || {};
    var look = raw && raw.look && typeof raw.look === 'object' ? raw.look : null;
    var title = look && typeof look.title === 'string' && look.title ? look.title : ctx.name;
    var activity = look && typeof look.activity === 'string' && look.activity ? look.activity : '';
    // The cluster's real name stays on the card whenever the owner's title is something else, so the title cannot make one cluster look like another.
    var where = room ? (title !== ctx.name ? ctx.name + ' \u00b7 ' : '') + 'cluster of ' + info.parent + ' \u00b7 ' + ctx.host : 'constellation \u00b7 ' + ctx.host;
    var people = raw === undefined ? undefined : raw === null ? null : raw.people;
    var started = null;
    (people || []).forEach(function (p) { if (Number.isFinite(p.at) && (started === null || p.at < started)) started = p.at; });
    return { kind: room ? 'cluster' : 'constellation', title: title, activity: activity, where: where, video: room && flags.video === true, noChat: room && flags.ephemeral === true,
      people: people, startedAt: started, members: Object.keys(info.members || {}).length };
  }

  // ---- who is drawn when the call has pictures (pure: used by the page and tested in Node) ---------------------------------------------------------------
  // The person who is speaking now: the first of the relay's list (newest first) who is in this call, or null.
  function speakerOf(c) {
    var sp = (c.call && c.call.state && c.call.state.speakers) || [];
    for (var i = 0; i < sp.length; i++) if (c.people.has(sp[i])) return sp[i];
    return null;
  }
  // The people to draw when there is room for `limit` pictures: the person first, then the one they pinned, then whoever is speaking (in the relay's order), then those whose picture is
  // flowing, then everybody else in the order they came in. `more` counts those left out. An entry is { peer, did, you, name, tile } where `tile` is the held picture or null.
  function stageList(c, limit) {
    var sp = (c.call && c.call.state && c.call.state.speakers) || [], all = [], i = 0;
    c.people.forEach(function (p, peer) {
      var tile = c.tiles && c.tiles.get(peer) || null, rank = p.you ? 0 : peer === c.pinned ? 1 : sp.indexOf(peer) >= 0 ? 2 + sp.indexOf(peer) : tile ? 50 : 100;
      all.push({ peer: peer, did: p.did || null, you: !!p.you, name: p.name || null, tile: tile, rank: rank, at: i++ });
    });
    all.sort(function (a, b) { return a.rank - b.rank || a.at - b.at; });
    var n = limit > 0 ? limit : all.length;
    return { list: all.slice(0, n), more: Math.max(0, all.length - n), speaking: speakerOf(c), pinned: c.pinned || null };
  }

  // The sentences under the controls while the call is on, in order: a key change that is due, a newer key that waits for the passkey, what went wrong handing a key over, and
  // whether the other members were told. Shared by the card and by the stage (keo-cxstage.js), so both say the same words. The stage shows the good news ("were told") as a quiet
  // line of its own and asks for the rest only: `withTold` false leaves that one sentence out.
  var TOLD = 'The other members were told.';
  function noteLines(c, withTold) {
    var out = [];
    if (c.state !== 'active') return out;
    if (c.keyDue) out.push('Somebody left ' + c.address + ' and the key has not been renewed yet, so they could still hear this call until it is.' + (c.keyDue.mine ? '' : ' An owner or an admin has to renew it.'));
    if (c.needsKey) out.push('A newer key has been made. Until you approve it you cannot hear the people who already use it.');
    if (c.keyNote) out.push(c.keyNote);
    var told = c.told === true ? (withTold === false ? '' : TOLD) : typeof c.told === 'string' ? 'The other members were not told: ' + c.told : '';
    if (told) out.push(told);
    return out;
  }

  function make(d) {
    var cur = null, listener = null;

    // What the world is told: text, counts and names. No DID, no key, no ticket, no stream. For a cluster with video, whether the person's OWN camera is on (a yes or no).
    function view(c) {
      var names = [];
      c.people.forEach(function (p) { names.push(p.you ? 'You' : (p.name || 'Someone')); });
      var v = { type: 'cxcall', address: c.address, state: c.state, mic: c.state === 'active' ? c.mic : false, people: c.people.size, names: names.slice(0, 50), why: c.why || undefined };
      if (c.video) { v.video = true; v.cam = c.state === 'active' && c.cam === 'on'; }
      return v;
    }
    function emit(c) { if (listener && cur === c) { try { listener(view(c)); } catch (e) { /* the listener's fault */ } } if (c.paint) c.paint(c); }
    // The pictures or the speaker changed: the page redraws, and the world is told nothing (what it is told did not change).
    function repaint(c) { if (c.paint && cur === c && !c.done) c.paint(c); }
    function stopStream(s) { if (s) s.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* stopped */ } }); }
    function set(c, state, why) { c.state = state; if (why !== undefined) c.why = why; emit(c); }

    function finish(c, why) {
      if (c.done) return;
      c.done = true;
      if (c.watch) { try { c.watch(); } catch (e) { /* stopped */ } c.watch = null; }
      if (c.follow) { try { c.follow.stop(); } catch (e) { /* stopped */ } }
      Object.keys(c.plays).forEach(function (k) { try { c.plays[k](); } catch (e) { /* gone */ } });
      c.plays = {};
      if (c.stream) { stopStream(c.stream); c.stream = null; }
      // the camera goes the same way as the microphone, on EVERY ending (also while it is only being previewed, or being asked for), and the held pictures with it
      camStop(c); c.camToken = (c.camToken || 0) + 1;
      if (c.tiles) c.tiles.clear();
      // the others are told the person has left, once the announcement that they came has been settled (it may still be on its way); never waited for and never an error
      if (c.announcing || c.announced) {
        var settled = c.announcing || Promise.resolve();
        c.announcing = settled.then(function () { return c.announced ? d.announce({ address: c.address, what: 'ended' }) : null; }).then(function () { c.announced = false; }, function () { c.announced = false; });
      }
      var call = c.call, worker = c.worker; c.call = null; c.worker = null;
      var closing = call ? call.leave().catch(function () { /* the relay is gone */ }) : Promise.resolve();
      closing.then(function () { if (worker) { try { worker.terminate(); } catch (e) { /* ended */ } } });
      if (c.state !== 'ended') set(c, 'ended', why || 'The call is over.');
    }

    // Who is in the call, as names (best effort: a name the host does not give is "Someone").
    async function refreshPeople(c) {
      if (!c.call || c.done) return;
      var me = c.me, mapped = new Map(), dids = [];
      c.call.state.peers.forEach(function (p) { if (typeof p.did === 'string' && p.peer !== c.call.hello.peer) { mapped.set(p.peer, p.did); if (c.known[p.did] === undefined) dids.push(p.did); } });
      // the relay's list of people holds the others; the person is always there first
      var mine = c.call.hello.peer;
      c.people = new Map(); c.people.set(mine, { you: true, name: null, did: me });
      mapped.forEach(function (did, peer) { if (peer !== mine) c.people.set(peer, { you: false, name: c.known[did] || null, did: did }); });
      emit(c);
      if (dids.length && c.names && !c.askedNames) {
        c.askedNames = true;
        try {
          var got = await c.names(dids), shown = (got && got.names) || {};
          dids.forEach(function (did) { c.known[did] = typeof shown[did] === 'string' ? shown[did] : null; });
        } catch (e) { /* the names are a nicety */ }
        c.askedNames = false;
        if (!c.done && c.call) { var changed = false; c.people.forEach(function (p, peer) { var did = mapped.get(peer); if (did && did !== me && !p.name && c.known[did]) { p.name = c.known[did]; changed = true; } }); if (changed) emit(c); }
      }
    }

    // What the card shows of the people already in the call, from the log just read. -> undefined when there is no way to ask (the card says nothing about people), null when asking
    // failed or took longer than PRIME_MS (the card says it could not be read), else { look, people: [{ did, at, name }] } with the person's own announcement left out (they are
    // not "there": a call of theirs on another device is shown to them by the notice, keo-cxcalls.js). Names are the host's checked names, asked once for the lot and best effort.
    async function readPrime(got, reader, info, me) {
      if (typeof d.prime !== 'function') return undefined;
      var work = (async function () {
        var raw = await d.prime({ reader: reader, me: me, cx: info.cx });
        var people = [];
        ((raw && raw.calls) || []).forEach(function (x) { if (x && typeof x.did === 'string' && x.did !== me) people.push({ did: x.did, at: x.at, name: null }); });
        if (people.length && got.names) {
          try {
            var r = await got.names(people.map(function (x) { return x.did; })), shown = (r && r.names) || {};
            people.forEach(function (x) { if (typeof shown[x.did] === 'string' && shown[x.did]) x.name = shown[x.did]; });
          } catch (e) { /* the names are a nicety */ }
        }
        return { look: raw && raw.look, people: people };
      })();
      var timer, limit = new Promise(function (resolve) { timer = setTimeout(function () { resolve(null); }, d.primeMs > 0 ? d.primeMs : PRIME_MS); });
      var out = null;
      try { out = await Promise.race([work, limit]); } catch (e) { out = null; } finally { clearTimeout(timer); }
      work.catch(function () { /* a failure after the card was shown is nobody's */ });
      return out;
    }

    // args: { address } -> { address, state: 'asking' }. Everything that can be refused is refused here, in words, before the panel is raised.
    async function start(args) {
      var me = await d.self(), p = d.parse(args && args.address);
      if (!p.ok) throw say(p.error);
      var busy = d.busy && d.busy();
      if (busy) throw say(busy);
      if (cur && !cur.done) throw say('You are already in a call.');
      var got;
      try { got = await d.read({ host: p.host, name: p.name }); }
      catch (e) {
        if (e && e.notFound) throw say('The host ' + p.host + ' has no constellation named ' + p.name + '. Check the address with the person who gave it to you.');
        throw e;
      }
      if (cur && !cur.done) throw say('You are already in a call.');
      var reader = got.reader, info = reader.info();
      if (!info.members[me.did]) throw say('Only a member of ' + p.address + ' may join its call. Join it first, or ask an owner or an admin to add you.');
      if (!(info.policy && info.policy.sealed)) throw say('This constellation is not private, so its sound could not be sealed with a key only its members hold. Calls are only made in private ones for now.');
      if (info.parent !== undefined && info.archived) throw say('This room is archived, so it has no calls. An owner or an admin can restore it.');
      if (info.parent !== undefined && !(info.room && info.room.voice)) throw say('This room has no calls.');
      var n = info.epoch.n;
      if (!(n > 0)) throw say('This constellation has no key yet, so it has no call. ' + (info.members[me.did].role === 'owner' || info.members[me.did].role === 'admin' ? 'Give the key from the Constellations window.' : 'An owner or an admin has to give the key first.'));
      var plan = reader.plan();
      if (plan && plan.due) throw say('People have come or left since the last key was made, so the key must be renewed before the call can be joined. An owner or an admin has to do that first.');
      var held = await d.keys.get(info.cx, n);
      if (!held) throw say('This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.');
      wipe(held);
      var raw = await readPrime(got, reader, info, me.did);
      // checked again HERE, after every wait above and right before the call is made: two requests made at the same moment (the reads above take time) must make one call
      if (cur && !cur.done) throw say('You are already in a call.');
      var prime = primeOf({ name: p.name, host: p.host, info: info }, raw);
      var c = { address: p.address, host: p.host, name: p.name, cx: info.cx, epoch: n, me: me.did, state: 'asking', why: '', mic: true, people: new Map(), known: {}, plays: {}, done: false,
        call: null, worker: null, stream: null, follow: null, names: got.names ? function (dids) { return got.names(dids); } : null, paint: d.paint || null,
        prime: prime,
        // video: only a cluster that has it, and only where this page has a way to ask for a camera. cam: 'off' | 'preview' (on for the person alone, nothing sent) | 'on' | 'none' (no
        // camera on this device) | 'denied' (the browser refused). tiles: relay peer id -> { track, full, producer } for the pictures that are flowing now.
        video: !!(prime.video && typeof d.cam === 'function'), cam: 'off', camStream: null, camNote: null, camBusy: false, camToken: 0, tiles: new Map(), pinned: null };
      cur = c;
      c.people.set('self', { you: true, name: null });
      emit(c);
      return { address: p.address, state: 'asking' };
    }

    // The person's click in the panel.
    async function act(what, arg) {
      var c = cur;
      if (c && what === 'close' && c.state === 'ended') { cur = null; if (listener) { try { listener(null); } catch (e) { /* ignore */ } } if (d.hide) d.hide(); return; }
      if (!c || c.done) return;
      if (what === 'cancel' && c.state === 'asking') return finish(c, 'You did not join.');
      if (what === 'hang') return finish(c, 'You left the call.');
      if (what === 'mute') return setMic(c, !c.mic);
      if (what === 'renew' || what === 'approve') return doKey(c, what);
      if (what === 'camera') return camPreview(c);
      if (what === 'camera-yes') return camSend(c);
      if (what === 'camera-no' || what === 'camera-off') return camOff(c);
      if (what === 'pin') return pin(c, arg);
      if (what !== 'join' || c.state !== 'asking') return;
      set(c, 'joining');
      var timer = setTimeout(function () { if (!c.done && c.state === 'joining') finish(c, 'The call did not start in time.'); }, JOIN_MS);
      var keys = null;
      try {
        var s = await d.mic();
        if (c.done) { s.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* stopped */ } }); return; }
        c.stream = s;
        var tk = await d.ticket({ host: c.host, name: c.name });
        if (c.done) return;
        // every key of this group the device holds (the newest KEEP_KEYS), handed to the worker by message and overwritten here as soon as the call has them
        keys = {};
        var held = (await d.keys.epochs(c.cx)).filter(function (e) { return e <= c.epoch; }).sort(function (a, b) { return b - a; }).slice(0, KEEP_KEYS);
        for (var i = 0; i < held.length; i++) { var k = await d.keys.get(c.cx, held[i]); if (k) keys[held[i]] = k; }
        if (!keys[c.epoch]) throw say('This device no longer holds the group\'s current key.');
        c.worker = d.worker();
        var call = await d.join({ relay: tk.relay, ticket: tk.ticket, e2ee: { worker: c.worker, space: c.cx, epoch: c.epoch, keys: keys } });
        if (c.done) { try { await call.leave(); } catch (e) { /* gone */ } try { c.worker.terminate(); } catch (e) { /* ended */ } c.worker = null; return; }
        c.call = call;
        // the relay's own word beats the log's: a ticket that says no video means no picture is taken or sent, whatever the cluster's settings say
        if (c.video && call.hello && call.hello.room && call.hello.room.video === false) c.video = false;
        ['peer-joined', 'peer-left'].forEach(function (t) { call.on(t, function (x) {
          if (t === 'peer-left' && x && c.tiles) { c.tiles.delete(x.peer); if (c.pinned === x.peer) c.pinned = null; }
          refreshPeople(c);
        }); });
        // who is speaking changed: only the picture's ring moves, the world hears nothing
        call.on('speakers', function () { repaint(c); });
        // 'removed' is the host's word, passed on by the relay, that this person is no longer a member: said in plain words, not as a fault of the relay
        call.on('closed', function (x) {
          if (x && x.reason === 'removed') return finish(c, 'You are no longer a member of ' + c.address + ', so the call was ended for you.');
          finish(c, 'The call was ended by the relay' + (x && x.reason ? ' (' + x.reason + ')' : '') + '.');
        });
        call.on('lost', function () { finish(c, 'The connection to the call was lost.'); });
        var out = await call.send({ audio: c.stream.getAudioTracks()[0] });
        void out;
        // a page that draws no pictures asks for sound only: the other kind is then never taken from the relay at all
        c.follow = call.follow({ kinds: c.video ? ['audio', 'video'] : ['audio'] });
        c.follow.on('flow', function (f) {
          if (f.kind === 'video') {
            if (!c.video || c.done) return;
            if (f.flowing) c.tiles.set(f.peer, { track: f.track, full: !!f.full, producer: f.producer });
            else if (c.tiles.get(f.peer) && c.tiles.get(f.peer).producer === f.producer) c.tiles.delete(f.peer);
            return repaint(c);
          }
          if (f.kind !== 'audio') return;
          if (c.plays[f.producer]) { try { c.plays[f.producer](); } catch (e) { /* gone */ } delete c.plays[f.producer]; }
          if (f.flowing && !c.done) c.plays[f.producer] = d.play(f.track);
        });
        c.follow.on('error', function (f) { c.note = f && f.message; });
        if (!c.mic) setMic(c, false);
        set(c, 'active');
        refreshPeople(c);
        tell(c);
        if (d.every) c.watch = d.every(function () { check(c); }, WATCH_MS);
      } catch (e) {
        finish(c, sentenceOf(e, 'The call could not be joined.'));
      } finally {
        clearTimeout(timer);
        if (keys) Object.keys(keys).forEach(function (n) { wipe(keys[n]); });
      }
    }
    // ---- while the call is on: who is still a member, and which key is the newest ------------------------------------------------------------------
    // One check at a time. A failed read or a failed hand-over is no reason to end the call: it is said once in the note and tried again at the next check.
    function check(c) {
      if (c.checking) return c.checking;
      if (c.done || c.state !== 'active') return Promise.resolve();
      var p = (async function () {
        var changed = false;
        try {
          var got = await d.read({ host: c.host, name: c.name });
          if (c.done) return;
          var reader = got.reader, info = reader.info(), mine = info.members && info.members[c.me];
          if (!mine) return finish(c, 'You are no longer a member of ' + c.address + ', so the call was ended for you.');
          var plan = reader.plan(), due = plan && plan.due && plan.reason === 'remove' ? { mine: mine.role === 'owner' || mine.role === 'admin' } : null;
          if (JSON.stringify(due) !== JSON.stringify(c.keyDue || null)) { c.keyDue = due; changed = true; }
          var n = info.epoch && info.epoch.n;
          if (n > c.epoch) { if (await adopt(c, n)) changed = true; }
          else if (c.needsKey) { c.needsKey = null; changed = true; }
        } catch (e) { /* the next check tries again */ }
        finally { c.checking = null; if (changed && !c.done) emit(c); }
      })();
      c.checking = p;
      return p;
    }
    // The key of epoch n, given to the running call. Resolves true when something the panel shows changed.
    async function adopt(c, n) {
      var held = await d.keys.get(c.cx, n);
      if (!held && d.catchUp) {
        var r = await d.catchUp({ host: c.host, name: c.name });
        if (c.done) return false;
        held = await d.keys.get(c.cx, n);
        if (!held) { var was = c.needsKey; c.needsKey = r && r.approve ? n : null; return was !== c.needsKey; }
      }
      if (!held) return false;
      wipe(held);
      var keys = {};
      try {
        var have = (await d.keys.epochs(c.cx)).filter(function (e) { return e <= n; }).sort(function (a, b) { return b - a; }).slice(0, KEEP_KEYS);
        for (var i = 0; i < have.length; i++) { var k = await d.keys.get(c.cx, have[i]); if (k) keys[have[i]] = k; }
        if (c.done || !c.call) return false;
        if (!keys[n]) return false;
        if (typeof c.call.setKeys !== 'function') throw say('This call cannot be given a new key.');
        await c.call.setKeys({ epoch: n, keys: keys });
        c.epoch = n; c.needsKey = null; c.keyNote = null;
        return true;
      } catch (e) {
        var note = 'The new key could not be given to the call: ' + sentenceOf(e, 'it was refused.');
        if (c.keyNote === note) return false;
        c.keyNote = note; return true;
      } finally { Object.keys(keys).forEach(function (k) { wipe(keys[k]); }); }
    }
    // The panel's two buttons: both are the shell's own questions (d.renew, d.approve), asked only after a real click, and one at a time.
    async function doKey(c, what) {
      var fn = what === 'renew' ? d.renew : d.approve;
      if (typeof fn !== 'function' || c.busyKey || c.done || c.state !== 'active') return;
      if (what === 'renew' && !(c.keyDue && c.keyDue.mine)) return;
      if (what === 'approve' && !c.needsKey) return;
      c.busyKey = what; c.keyNote = null; emit(c);
      try { await (what === 'renew' ? fn({ address: c.address }) : fn()); }
      catch (e) { c.keyNote = sentenceOf(e, what === 'renew' ? 'The key was not renewed.' : 'The key was not opened.'); }
      c.busyKey = null;
      if (c.done) return;
      if (c.checking) { try { await c.checking; } catch (e) { /* ignore */ } }
      await check(c);
      if (!c.done) emit(c);
    }

    // Tells the others the person is in the call (see the head of this file). Sets c.told: undefined (not tried) | true | a sentence (not told, and why).
    function tell(c) {
      if (!d.announce || c.done) return;
      c.announcing = Promise.resolve().then(function () { return d.announce({ address: c.address, what: 'started' }); }).then(function () {
        c.announced = true; c.told = true; if (c.paint && !c.done) c.paint(c);
      }, function (e) {
        c.told = sentenceOf(e, 'The others could not be told.'); if (c.paint && !c.done) c.paint(c);
      });
    }
    function setMic(c, on) {
      c.mic = !!on;
      if (c.stream) c.stream.getAudioTracks().forEach(function (t) { t.enabled = c.mic; });
      emit(c);
    }

    // ---- the camera -----------------------------------------------------------------------------------------------------------------------------------
    // Every way in starts from the person's click in the panel this page draws (keo-cxstage.js passes only real clicks); the world has none (it may only lower, below).
    // Lets the camera go: the tracks stop (the light goes out at once, without waiting for the relay) and the state falls back to 'off'. Safe to call at any time and twice.
    function camStop(c) {
      var s = c.camStream; c.camStream = null;
      if (s) stopStream(s);
      if (c.cam === 'preview' || c.cam === 'on') c.cam = 'off';
    }
    // The camera went away by itself (unplugged, or taken by the system): said once in the panel, and the relay's copy of the picture is closed.
    function camLost(c, s) {
      if (c.done || c.camStream !== s) return;
      var wasOn = c.cam === 'on';
      camStop(c); c.camToken++; c.camNote = 'Your camera stopped, so it was turned off.';
      emit(c);
      if (wasOn && c.call) c.call.stopSending('video').catch(function () { /* the relay is gone: the track has stopped */ });
    }
    // "Camera on": the camera is turned on for the person ALONE and the panel asks "Turn on your camera?". Nothing is sent. A refusal by the browser or a device that is not
    // there is said in words and leaves the person in the call with sound only.
    async function camPreview(c) {
      if (!c.video || c.done || c.state !== 'active' || c.camBusy || c.cam === 'preview' || c.cam === 'on') return;
      c.camBusy = true; c.camNote = null; var token = ++c.camToken;
      emit(c);
      try {
        var s = await d.cam();
        if (c.done || c.camToken !== token) { stopStream(s); return; }     // the call ended while the browser asked: the camera is let go at once
        c.camStream = s; c.cam = 'preview';
        s.getTracks().forEach(function (t) { if (t.addEventListener) t.addEventListener('ended', function () { camLost(c, s); }); });
      } catch (e) {
        if (c.done || c.camToken !== token) return;
        var nm = e && e.name;
        if (nm === 'NotAllowedError' || nm === 'SecurityError' || nm === 'PermissionDeniedError') { c.cam = 'denied'; c.camNote = CAMERA_REFUSED; }
        else if (nm === 'NotFoundError' || nm === 'DevicesNotFoundError' || nm === 'OverconstrainedError') { c.cam = 'none'; c.camNote = NO_CAMERA; }
        else if (nm === 'NotReadableError') { c.cam = 'off'; c.camNote = 'The camera could not be started. Another program may be using it.'; }
        else { c.cam = 'off'; c.camNote = sentenceOf(e, 'The camera could not be turned on.'); }
      } finally { c.camBusy = false; if (!c.done) emit(c); }
    }
    // The green button in the question: the picture starts to be sent, sealed like the sound. A relay or a ticket that takes no video says so and the camera is let go.
    async function camSend(c) {
      if (c.cam !== 'preview' || !c.camStream || !c.call || c.done || c.state !== 'active' || c.camBusy) return;
      c.camBusy = true; var token = c.camToken, s = c.camStream, tr = s.getVideoTracks()[0];
      emit(c);
      try {
        if (!tr) throw say('The camera gave no picture.');
        await c.call.send({ video: tr, simulcast: SIMULCAST, codecOptions: { videoGoogleStartBitrate: CAM_START_KBPS } });
        if (c.done) return;
        // the camera was let go while the relay was being asked ("Not now", or the camera stopped): the picture that was just opened is closed again
        if (c.camToken !== token || c.camStream !== s) { c.call.stopSending('video').catch(function () { /* gone */ }); return; }
        c.cam = 'on';
      } catch (e) {
        if (c.camStream === s) camStop(c);
        if (!c.done) c.camNote = sentenceOf(e, 'The camera could not be turned on.');
      } finally { c.camBusy = false; if (!c.done) emit(c); }
    }
    // "Not now" in the question, "Camera off" in the bar, and the world's own lowering: the camera goes, at once.
    function camOff(c) {
      if (c.done || (c.cam !== 'preview' && c.cam !== 'on')) return;
      var wasOn = c.cam === 'on';
      camStop(c); c.camToken++; c.camNote = null;
      emit(c);
      if (wasOn && c.call) return c.call.stopSending('video').catch(function () { /* the relay is gone: the track has stopped */ });
    }
    // Hold one person's picture big (click again to let go). Only a person who is in this call may be pinned, and never the person themselves.
    function pin(c, peer) {
      if (!c.video || c.done || c.state !== 'active' || !c.follow || typeof c.follow.pin !== 'function') return;
      var next = peer === null || peer === undefined ? null : peer;
      if (next !== null && !(typeof next === 'string' && c.call && c.call.state.peers.has(next) && next !== c.call.hello.peer)) return;
      c.pinned = next !== null && c.pinned === next ? null : next;
      repaint(c);
      return c.follow.pin(c.pinned);
    }

    return {
      start: start, act: act,
      // the world may only lower: mute, and (in a call with video) turn the camera off. Never unmute and never turn a camera on.
      lower: function (args) {
        var c = cur; if (!c || c.done) throw say('There is no call.');
        if (args && args.what === 'cam' && c.video) { camOff(c); return view(c); }
        if (!args || args.what !== 'mic') throw say(c.video ? 'The world may only turn the microphone or the camera off.' : 'The world may only turn the microphone off.');
        setMic(c, false); return view(c);
      },
      end: function () { var c = cur; if (c && !c.done) finish(c, 'You left the call.'); return c ? view(c) : null; },
      state: function () { return cur ? view(cur) : null; },
      // one look at the constellation now (the timer does this every WATCH_MS; a test or a person's own action may ask)
      check: function () { var c = cur; return c ? check(c) : Promise.resolve(); },
      onEvent: function (f) { listener = f; },
      // the session ended: the call, the microphone and the keys go with it
      reset: function () { var c = cur; cur = null; if (c) { c.paint = null; finish(c, 'The session ended.'); } if (d.hide) d.hide(); },
      get active() { return !!cur && !cur.done; }
    };
  }

  var api = { make: make, primeOf: primeOf, whoLine: whoLine, startedText: startedText, shortName: shortName, stageList: stageList, speakerOf: speakerOf, noteLines: noteLines, TOLD: TOLD, PRIME_MS: PRIME_MS, PICTURES: PICTURES,
    SIMULCAST: SIMULCAST, NO_CAMERA: NO_CAMERA, CAMERA_REFUSED: CAMERA_REFUSED };
  if (typeof module === 'object' && module.exports) return api;
  if (!root.document) return api;
  root.keoCxCallLogic = api;

  // ---- the page: the panel and the real pieces ------------------------------------------------------------------------------------
  function el(tag, cls, text) { var e = root.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // Small pictures drawn here as shapes (this page has no icon font). Constants only: nothing a host or a member wrote ever reaches an attribute.
  var ICONS = {
    mic: 'M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z',
    lock: 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z',
    video: 'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
    chat: 'M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z',
    nochat: 'M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-3 11H7v-2h10v2z',
    info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z'
  };
  function icon(name, cls) {
    var NS = 'http://www.w3.org/2000/svg', s = root.document.createElementNS(NS, 'svg'), path = root.document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
    path.setAttribute('d', ICONS[name]); s.appendChild(path);
    return s;
  }
  // The small square picture of a person, the one the menu bar and the connect dialog draw from the same identity (keo-identicon.js). Kept for the session, dropped with the card.
  var pics = {};
  function picture(did) {
    if (!pics[did]) { var i = root.keoIdenticon; pics[did] = i ? i.dataUrl(did, 68) : ''; }
    return pics[did];
  }
  var ui = null;
  function build() {
    if (ui) return ui;
    var box = el('div'); box.id = 'keo-cxcall'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Call');
    var top = el('div', 'top'), tile = el('div', 'tile'), names = el('div', 'names');
    var title = el('div', 'title'), activity = el('div', 'activity'), where = el('div', 'where');
    tile.appendChild(icon('mic'));
    // the card's picture follows the kind of call (set in paint)
    [title, activity, where].forEach(function (x) { names.appendChild(x); });
    top.appendChild(tile); top.appendChild(names);
    var chips = el('div', 'chips'), there = el('div', 'there');
    var status = el('div', 'status'), micIcon = icon('mic', 'micicon'), statusText = el('span', 'text');
    status.appendChild(micIcon); status.appendChild(statusText);
    var people = el('div', 'people'), note = el('div', 'note'), btns = el('div', 'btns');
    [top, chips, there, status, people, note, btns].forEach(function (x) { box.appendChild(x); });
    root.document.body.appendChild(box);
    // Only a real click counts.
    box.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest && ev.target.closest('button[data-act]');
      if (!b || !ev.isTrusted) return;
      logic.act(b.getAttribute('data-act'));
    });
    ui = { box: box, tile: tile, title: title, activity: activity, where: where, chips: chips, there: there, status: status, micIcon: micIcon, statusText: statusText, people: people, note: note, btns: btns };
    return ui;
  }
  var LABELS = { join: 'Join call', cancel: 'Cancel', hang: 'Leave', mute: 'Mute', unmute: 'Unmute', close: 'Close', renew: 'Renew key', approve: 'Approve new key' };
  function chip(name, text, cls) { var c = el('span', 'chip' + (cls ? ' ' + cls : '')); c.appendChild(icon(name)); c.appendChild(root.document.createTextNode(text)); return c; }
  // What kind of call this is, in the card's own words (never the owner's). A cluster with video is joined with sound only; the camera is turned on inside the call.
  function paintChips(u, pr) {
    u.chips.textContent = '';
    u.chips.appendChild(pr.video ? chip('video', 'Voice and video') : chip('mic', 'Voice only'));
    u.chips.appendChild(chip('lock', 'Private'));
    if (pr.kind === 'cluster') u.chips.appendChild(pr.noChat ? chip('nochat', 'No chat kept') : chip('chat', 'Chat kept'));
  }
  // Who has said they are in the call: pictures, a sentence, and when it began. All of it from members' own announcements (see the head of this file).
  function paintThere(u, c) {
    var pr = c.prime, t = u.there, ppl = pr.people;
    t.textContent = '';
    var sec = el('div', 'sec');
    sec.appendChild(el('span', 'live' + (ppl && ppl.length ? '' : ' off')));
    sec.appendChild(el('span', null, 'In the call'));
    t.appendChild(sec);
    if (ppl === null) { t.appendChild(el('div', 'fail', 'Who is in the call could not be read just now. You can still join.')); return; }
    if (!ppl.length) { t.appendChild(el('div', 'empty', 'Nobody is in the call yet. You would be the first, and the other members are told when you join.')); return; }
    var stack = el('div', 'stack'), shown = ppl.length > PICTURES ? PICTURES - 1 : ppl.length, i;
    for (i = 0; i < shown; i++) { var im = el('img'); im.src = picture(ppl[i].did); im.width = im.height = 34; im.alt = ''; stack.appendChild(im); }
    if (ppl.length > shown) stack.appendChild(el('span', 'more', '+' + (ppl.length - shown)));
    t.appendChild(stack);
    var who = el('div', 'who');
    whoLine(ppl, c.host).forEach(function (s) { who.appendChild(s.bold ? el('b', null, s.text) : root.document.createTextNode(s.text)); });
    t.appendChild(who);
    var bits = [], st = startedText(pr.startedAt, root.Date.now());
    if (st) bits.push(st);
    if (pr.members >= ppl.length) bits.push(ppl.length + ' of ' + pr.members + ' members');
    if (bits.length) t.appendChild(el('div', 'sub', bits.join(' \u00b7 ')));
  }
  function paint(c) {
    // A call with pictures that is going is drawn by the stage (keo-cxstage.js); before it starts, while it joins and once it is over the card says it, as for a call of sound only.
    var S = root.keoCxStage;
    if (c.video && c.state === 'active' && S && typeof S.paint === 'function') { if (ui) ui.box.hidden = true; S.paint(c); return; }
    if (S && typeof S.hide === 'function') S.hide();
    var u = build(), pr = c.prime, asking = c.state === 'asking';
    // The header names the cluster. The title is the owner's own words, so the tooltip and the line under it keep the real name and host as this page parsed them.
    u.title.textContent = pr ? pr.title : c.name;
    u.title.title = c.address;
    var wantVideo = !!(pr && pr.video); if (u.tile._video !== wantVideo) { u.tile._video = wantVideo; u.tile.replaceChild(icon(wantVideo ? 'video' : 'mic'), u.tile.firstChild); }
    u.activity.textContent = pr ? pr.activity : ''; u.activity.hidden = !(pr && pr.activity);
    u.where.textContent = pr ? pr.where : c.host;
    u.chips.hidden = !(asking && pr);
    if (asking && pr) paintChips(u, pr);
    u.there.hidden = !(asking && pr && pr.people !== undefined);
    if (!u.there.hidden) paintThere(u, c);
    var text = c.state === 'asking' ? 'Pressing Join turns on your microphone. What you say is sealed with a key only this ' + (pr && pr.kind === 'cluster' ? 'cluster\'s' : 'group\'s') + ' members hold. Members are told when you join and when you leave.' + (c.video ? ' Your camera stays off until you turn it on inside the call.' : '')
      : c.state === 'joining' ? 'Joining…' : c.state === 'active' ? 'In the call — microphone ' + (c.mic ? 'on' : 'off') : (c.why || 'The call is over.');
    u.statusText.textContent = text;
    u.micIcon.style.display = asking ? '' : 'none';
    u.status.classList.toggle('consent', asking);
    u.people.textContent = '';
    if (c.state === 'active') c.people.forEach(function (p) { u.people.appendChild(el('div', 'person', p.you ? 'You' : (p.name || 'Someone'))); });
    // whether the others were told, once the call is going (a sentence when they were not: the call goes on either way)
    var lines = noteLines(c);
    u.note.textContent = lines.join(' '); u.note.hidden = !lines.length;
    u.btns.textContent = '';
    var acts = c.state === 'asking' ? ['join', 'cancel'] : c.state === 'joining' ? ['cancel'] : c.state === 'active' ? ['mute', 'hang'] : ['close'];
    if (c.state === 'active' && c.needsKey) acts.unshift('approve');
    if (c.state === 'active' && c.keyDue && c.keyDue.mine) acts.unshift('renew');
    acts.forEach(function (a) {
      var label = a === 'mute' && !c.mic ? LABELS.unmute : LABELS[a];
      if (a === 'cancel' && c.state === 'joining') a = 'hang';
      var b = el('button', a, label); b.type = 'button'; b.setAttribute('data-act', a); if (c.busyKey === a) b.disabled = true;
      if (a === 'join') b.insertBefore(icon('mic'), b.firstChild);
      u.btns.appendChild(b);
    });
    u.box.hidden = false;
  }

  var deps = {
    self: function () { return root.keoIdentity.current().then(function (c) { if (!c) throw say('Sign in first.'); return { did: c.did, label: c.label }; }); },
    parse: function (t) { return root.keoCxView.parse(t); },
    read: function (a) { return root.keoHostClient.readConstellation(a); },
    ticket: function (a) { return root.keoHostClient.callTicket(a); },
    keys: { epochs: function (cx) { return root.keoEpochKeys.epochs(cx); }, get: function (cx, n) { return root.keoEpochKeys.get(cx, n); } },
    mic: function () { return root.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); },
    // The camera is asked for only after a real click on "Camera on" in the panel (keo-cxstage.js): 1280x720 at 30 frames, a picture and no sound (the microphone is its own stream).
    cam: function () { return root.navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); },
    join: function (o) { if (!root.keoRelayClient) return Promise.reject(say('This build has no call client.')); return root.keoRelayClient.joinCall(o); },
    worker: function () { return new root.Worker('keo-callworker.js'); },
    play: function (track) {
      var a = root.document.createElement('audio'); a.autoplay = true; a.srcObject = new root.MediaStream([track]); a.setAttribute('data-keo-cxcall-audio', '1');
      root.document.body.appendChild(a); var pl = a.play(); if (pl && pl.catch) pl.catch(function () { /* the page may not play yet */ });
      return function () { a.srcObject = null; if (a.parentNode) a.parentNode.removeChild(a); };
    },
    busy: function () { return root.keoCall && root.keoCall.state && root.keoCall.state() ? 'A call over a connection is going. Finish it first.' : null; },
    announce: function (a) { return root.keoCxWrite.signal(a); },
    every: function (fn, ms) { var t = root.setInterval(fn, ms); return function () { root.clearInterval(t); }; },
    // The keys that follow from one this device holds (people added) are worked out here, with no passkey (keo-cxopen.js, a dry run: nothing is fetched or opened); the answer says
    // whether a key made for this person is still waiting for the passkey.
    catchUp: function (a) {
      var s = root.keoIdentity.sessionWorldKey();
      if (!s || !root.keoCxOpen) return Promise.resolve({ approve: false });
      return root.keoCxOpen.run({
        dry: true, did: s.did, groups: [{ host: a.host, name: a.name }],
        live: function () { var x = root.keoIdentity.sessionWorldKey(); return !!x && x.key === s.key; },
        read: function (g) { return root.keoHostClient.readConstellation({ host: g.host, name: g.name }); },
        held: function (space) { return root.keoEpochKeys.epochs(space); },
        reach: function (space, n, reasons) { return root.keoEpochKeys.reach(space, n, reasons); },
        open: function () { return Promise.reject(new Error('A dry run opens nothing.')); }
      }).then(function (rep) {
        var g = rep.groups[0];
        return { approve: !!g && (g.epochs || []).some(function (e) { return e.state === 'approve'; }) };
      });
    },
    // the shell's own questions (shell.js): the person's click in this panel is the gesture, and the question is asked before anything else
    renew: function (a) { return root.keoCxCallOps.renew(a); },
    approve: function () { return root.keoCxCallOps.approve(); },
    // What the card shows before the click, worked out from the log `read` has just given (no second read): the room's look and who has announced they are in a call. Uses only
    // the keys this device already holds and asks no passkey (keo-cxfeed.js `gather`, `roomView` and `callsOf`, the same code the lounge and the notice use).
    prime: function (a) {
      var F = root.keoCxFeedLogic, ttl = root.keoCxCallsLogic && root.keoCxCallsLogic.CALL_TTL_MS ? root.keoCxCallsLogic.CALL_TTL_MS : 2 * 60 * 60 * 1000;
      if (!F || !root.keoCxPost || !root.keoCxRoom || !root.keoEpoch || !root.keoEpochKeys) return Promise.reject(new Error('The code that reads a constellation is not loaded.'));
      var keys = { get: function (space, n) { return root.keoEpochKeys.get(space, n); } };
      return F.gather({ reader: a.reader, keys: keys, post: root.keoCxPost, viewer: a.me }).then(function (res) {
        return F.roomView({ reader: a.reader, keys: keys, room: root.keoCxRoom, epoch: root.keoEpoch }).then(function (rv) {
          var calls = F.callsOf(res, root.Date.now(), ttl);
          return { look: rv && rv.lookState === 'open' ? rv.look : null, calls: calls.people.map(function (x) { return { did: x.author, at: x.at }; }) };
        });
      });
    },
    paint: paint,
    hide: function () { if (ui) ui.box.hidden = true; if (root.keoCxStage && root.keoCxStage.hide) root.keoCxStage.hide(); pics = {}; }
  };
  var logic = make(deps);
  root.keoCxCall = logic;
  return api;
});
