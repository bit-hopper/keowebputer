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
// Not done in this slice: video, a person removed in the middle of a call being cut off (a new key reaches the call only when it is joined again: see the limit in
// keo-server DESIGN.md section 21), last-N beyond what the relay enforces, a call that survives the page reloading.
//
// `make(d)` holds the logic with every outside thing handed in, so a test can drive it with stand-ins; the page's own wiring and the panel are at the end and run only in
// the browser.
//   d.self() -> { did, label }              d.parse(text) -> { ok, host, name, address } | { ok: false, error }
//   d.read({ host, name }) -> { reader, names(dids) } (hostclient readConstellation)           d.ticket({ host, name }) -> { ticket, relay, expires }
//   d.keys.epochs(cx) -> [n], d.keys.get(cx, n) -> Uint8Array | null
//   d.mic() -> Promise<MediaStream>         d.join({ relay, ticket, e2ee }) -> call (the relay client's joinCall)      d.worker() -> Worker     d.play(track) -> stop()
//   d.busy() -> sentence | null (another call is going)
//   d.announce({ address, what: 'started' | 'ended' }) -> Promise (optional: keo-cxwrite.js signal; a rejection is a sentence for the panel)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else factory(root);
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var KEEP_KEYS = 200;                              // the newest epochs given to the call's worker (a person who was in more than this many key changes is not helped by older ones)
  var JOIN_MS = 30000;                              // the time the join may take before it is called failed

  function say(msg) { var e = new Error(msg); e.name = 'CallError'; return e; }
  function sentenceOf(e, fallback) { return e && typeof e.message === 'string' && e.message ? e.message : fallback; }
  function wipe(b) { if (b && b.fill) b.fill(0); }

  function make(d) {
    var cur = null, listener = null;

    // What the world is told: text, counts and names. No DID, no key, no ticket, no stream.
    function view(c) {
      var names = [];
      c.people.forEach(function (p) { names.push(p.you ? 'You' : (p.name || 'Someone')); });
      return { type: 'cxcall', address: c.address, state: c.state, mic: c.state === 'active' ? c.mic : false, people: c.people.size, names: names.slice(0, 50), why: c.why || undefined };
    }
    function emit(c) { if (listener && cur === c) { try { listener(view(c)); } catch (e) { /* the listener's fault */ } } if (c.paint) c.paint(c); }
    function set(c, state, why) { c.state = state; if (why !== undefined) c.why = why; emit(c); }

    function finish(c, why) {
      if (c.done) return;
      c.done = true;
      if (c.follow) { try { c.follow.stop(); } catch (e) { /* stopped */ } }
      Object.keys(c.plays).forEach(function (k) { try { c.plays[k](); } catch (e) { /* gone */ } });
      c.plays = {};
      if (c.stream) { c.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* stopped */ } }); c.stream = null; }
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
      c.people = new Map(); c.people.set(mine, { you: true, name: null });
      mapped.forEach(function (did, peer) { if (peer !== mine) c.people.set(peer, { you: false, name: c.known[did] || null }); });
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
      if (info.parent !== undefined && !(info.room && info.room.voice)) throw say('This room has no calls.');
      var n = info.epoch.n;
      if (!(n > 0)) throw say('This constellation has no key yet, so it has no call. ' + (info.members[me.did].role === 'owner' || info.members[me.did].role === 'admin' ? 'Give the key from the Constellations window.' : 'An owner or an admin has to give the key first.'));
      var plan = reader.plan();
      if (plan && plan.due) throw say('People have come or left since the last key was made, so the key must be renewed before the call can be joined. An owner or an admin has to do that first.');
      var held = await d.keys.get(info.cx, n);
      if (!held) throw say('This device does not hold the group\'s current key yet. Open the keys that wait for you first (Approve), then try again.');
      wipe(held);
      var c = { address: p.address, host: p.host, name: p.name, cx: info.cx, epoch: n, me: me.did, state: 'asking', why: '', mic: true, people: new Map(), known: {}, plays: {}, done: false,
        call: null, worker: null, stream: null, follow: null, names: got.names ? function (dids) { return got.names(dids); } : null, paint: d.paint || null };
      cur = c;
      c.people.set('self', { you: true, name: null });
      emit(c);
      return { address: p.address, state: 'asking' };
    }

    // The person's click in the panel.
    async function act(what) {
      var c = cur;
      if (c && what === 'close' && c.state === 'ended') { cur = null; if (listener) { try { listener(null); } catch (e) { /* ignore */ } } if (d.hide) d.hide(); return; }
      if (!c || c.done) return;
      if (what === 'cancel' && c.state === 'asking') return finish(c, 'You did not join.');
      if (what === 'hang') return finish(c, 'You left the call.');
      if (what === 'mute') return setMic(c, !c.mic);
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
        ['peer-joined', 'peer-left'].forEach(function (t) { call.on(t, function () { refreshPeople(c); }); });
        call.on('closed', function (x) { finish(c, 'The call was ended by the relay' + (x && x.reason ? ' (' + x.reason + ')' : '') + '.'); });
        call.on('lost', function () { finish(c, 'The connection to the call was lost.'); });
        var out = await call.send({ audio: c.stream.getAudioTracks()[0] });
        void out;
        c.follow = call.follow({ kinds: ['audio'] });
        c.follow.on('flow', function (f) {
          if (f.kind !== 'audio') return;
          if (c.plays[f.producer]) { try { c.plays[f.producer](); } catch (e) { /* gone */ } delete c.plays[f.producer]; }
          if (f.flowing && !c.done) c.plays[f.producer] = d.play(f.track);
        });
        c.follow.on('error', function (f) { c.note = f && f.message; });
        if (!c.mic) setMic(c, false);
        set(c, 'active');
        refreshPeople(c);
        tell(c);
      } catch (e) {
        finish(c, sentenceOf(e, 'The call could not be joined.'));
      } finally {
        clearTimeout(timer);
        if (keys) Object.keys(keys).forEach(function (n) { wipe(keys[n]); });
      }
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

    return {
      start: start, act: act,
      // the world may only lower: mute. Never unmute.
      lower: function (args) {
        var c = cur; if (!c || c.done) throw say('There is no call.');
        if (!args || args.what !== 'mic') throw say('The world may only turn the microphone off.');
        setMic(c, false); return view(c);
      },
      end: function () { var c = cur; if (c && !c.done) finish(c, 'You left the call.'); return c ? view(c) : null; },
      state: function () { return cur ? view(cur) : null; },
      onEvent: function (f) { listener = f; },
      // the session ended: the call, the microphone and the keys go with it
      reset: function () { var c = cur; cur = null; if (c) { c.paint = null; finish(c, 'The session ended.'); } if (d.hide) d.hide(); },
      get active() { return !!cur && !cur.done; }
    };
  }

  var api = { make: make };
  if (typeof module === 'object' && module.exports) return api;
  if (!root.document) return api;
  root.keoCxCallLogic = api;

  // ---- the page: the panel and the real pieces ------------------------------------------------------------------------------------
  var icons = root.keoIdenticon;
  function el(tag, cls, text) { var e = root.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var ui = null;
  function build() {
    if (ui) return ui;
    var box = el('div'); box.id = 'keo-cxcall'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Call');
    var title = el('div', 'title'), status = el('div', 'status'), people = el('div', 'people'), note = el('div', 'note'), btns = el('div', 'btns');
    [title, status, people, note, btns].forEach(function (x) { box.appendChild(x); });
    root.document.body.appendChild(box);
    // Only a real click counts.
    box.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest && ev.target.closest('button[data-act]');
      if (!b || !ev.isTrusted) return;
      logic.act(b.getAttribute('data-act'));
    });
    ui = { box: box, title: title, status: status, people: people, note: note, btns: btns };
    return ui;
  }
  var LABELS = { join: 'Join', cancel: 'Cancel', hang: 'Leave', mute: 'Mute', unmute: 'Unmute', close: 'Close' };
  function paint(c) {
    var u = build();
    u.title.textContent = c.address;
    var text = c.state === 'asking' ? 'Join the call? Your microphone will be turned on, and what you say is sealed with the key only this group\'s members hold. The other members are told you are in the call, and again when you leave.'
      : c.state === 'joining' ? 'Joining…' : c.state === 'active' ? 'In the call — microphone ' + (c.mic ? 'on' : 'off') : (c.why || 'The call is over.');
    u.status.textContent = text;
    u.people.textContent = '';
    if (c.state === 'active') c.people.forEach(function (p) { u.people.appendChild(el('div', 'person', p.you ? 'You' : (p.name || 'Someone'))); });
    // whether the others were told, once the call is going (a sentence when they were not: the call goes on either way)
    var told = c.state === 'active' ? (c.told === true ? 'The other members were told.' : typeof c.told === 'string' ? 'The other members were not told: ' + c.told : '') : '';
    u.note.textContent = told; u.note.hidden = !told;
    u.btns.textContent = '';
    var acts = c.state === 'asking' ? ['join', 'cancel'] : c.state === 'joining' ? ['cancel'] : c.state === 'active' ? ['mute', 'hang'] : ['close'];
    acts.forEach(function (a) {
      var label = a === 'mute' && !c.mic ? LABELS.unmute : LABELS[a];
      if (a === 'cancel' && c.state === 'joining') a = 'hang';
      var b = el('button', a, label); b.type = 'button'; b.setAttribute('data-act', a); u.btns.appendChild(b);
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
    join: function (o) { if (!root.keoRelayClient) return Promise.reject(say('This build has no call client.')); return root.keoRelayClient.joinCall(o); },
    worker: function () { return new root.Worker('keo-callworker.js'); },
    play: function (track) {
      var a = root.document.createElement('audio'); a.autoplay = true; a.srcObject = new root.MediaStream([track]); a.setAttribute('data-keo-cxcall-audio', '1');
      root.document.body.appendChild(a); var pl = a.play(); if (pl && pl.catch) pl.catch(function () { /* the page may not play yet */ });
      return function () { a.srcObject = null; if (a.parentNode) a.parentNode.removeChild(a); };
    },
    busy: function () { return root.keoCall && root.keoCall.state && root.keoCall.state() ? 'A call over a connection is going. Finish it first.' : null; },
    announce: function (a) { return root.keoCxWrite.signal(a); },
    paint: paint,
    hide: function () { if (ui) ui.box.hidden = true; }
  };
  var logic = make(deps);
  root.keoCxCall = logic;
  return api;
});
