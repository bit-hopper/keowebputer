// What the Constellations screen shows, worked out in the shell page: the address a person pastes, one row per listed constellation with ONE plain state and
// a sentence, and the notice that keys are waiting. Loaded as a plain script in the shell page (window.keoCxView) and require()d by the tests that run without
// a browser.
//
// What this file hands the world: names, hosts, states and sentences. Never a key, a key change's body, a copy, a certificate, a DID of somebody else, or the
// account secret (it never has the secret: the status is a DRY run of keo-cxopen.js, which fetches and opens nothing). The one thing that needs the secret,
// opening what is waiting, is `approveGroupKeys` in keo-identity.js, behind the shell's question and one passkey prompt.
//
// What the status is NOT: a statement that the person is a member. It says where this device stands on the keys of the constellation's log as the log reads
// (checked entry by entry by keo-cxlog.js), which is what decides what the person can open. A constellation one pasted but is not in reads "not made for you".
//
// Pure logic first (tested in Node: tests/keo-cxview-test.js); the page's own wiring (who is signed in, the cache) is at the end and runs only in the browser.
(function (root) {
  'use strict';
  var node = typeof module === 'object' && module.exports;

  var FORMS = 'A constellation\'s address is written host/c/name, for example example.com/c/garden.';

  // The one parser of "an address" the screen takes. Other forms (a verified domain, name.host) are not read yet: they are refused with a sentence, and when
  // one is added it is added HERE, so the screen does not change. `rules` = { nameError(name), hostError(host) } (the host client's own, so a name or a host the
  // shell would refuse to reach is refused here in the same words). A scheme in front and slashes after are fine. -> { ok, host, name, address } | { ok: false, error }
  function parseAddress(text, rules) {
    if (typeof text !== 'string') return { ok: false, error: 'Type or paste the address of a constellation. ' + FORMS };
    var s = text.trim();
    if (!s) return { ok: false, error: 'Type or paste the address of a constellation. ' + FORMS };
    if (s.length > 300) return { ok: false, error: 'That address is too long. ' + FORMS };
    s = s.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    var m = /^([^\/\s@]+)\/c\/([^\/\s@]+)$/.exec(s);
    if (!m) {
      if (/^[^\/\s@]+@[^\/\s@]+$/.test(s)) return { ok: false, error: 'That is a webID (name@host), not a constellation. ' + FORMS };
      return { ok: false, error: 'That is not an address this version reads. ' + FORMS };
    }
    var host = m[1].toLowerCase(), name = m[2].toLowerCase();
    var why = rules && ((rules.hostError && rules.hostError(host)) || (rules.nameError && rules.nameError(name)));
    if (why) return { ok: false, error: why };
    return { ok: true, host: host, name: name, address: host + '/c/' + name };
  }

  // The words for each state (the screen's pill). The sentence under it is the row's `text`.
  var LABELS = {
    approve: 'Waiting for your approval', open: 'Keys open', notin: 'Not made for you', unreachable: 'Host not reachable', missing: 'Not found on the host',
    plain: 'Not private', trouble: 'Needs attention', wait: 'Waiting for the host', nokeys: 'No key yet', unchecked: 'Not checked yet',
    give: 'The key is due'
  };

  // What an owner or an admin sees when the log needs a key change (keo-cxwrite.js keychange makes it): why, in words, and for how many. `thing` is what the row
  // is, 'constellation' or 'cluster' (see rowFor).
  function giveText(due, thing) {
    var n = due.people, people = n === 1 ? '1 person' : n + ' people';
    if (due.reason === 'create') return 'This private ' + thing + ' has no key yet, so nobody can post. Giving the key makes the first one.';
    if (due.reason === 'remove') return 'Somebody left, so the key must be made again for the ' + people + ' still in. Nobody can post until it is.';
    return people + (n === 1 ? ' has' : ' have') + ' come in since the last key and cannot read yet. Giving the key lets them read; nobody can post until it is given.';
  }
  var TROUBLE = { fault: 1, disagree: 1, identity: 1, internal: 1, store: 1 };

  // One constellation's state from its group of the report of keo-cxopen.js (or none when it was not read). Order of weight: a copy that waits for the
  // person's passkey (they can act on it) comes before trouble, which comes before a wait on the host.
  // A ROOM (a cluster) is a constellation of its own on the host with a parent, and the person's list holds both alike, so each row says which it is: `kind` is
  // 'cluster' or 'constellation' once the log has been read (the log says it), and null for a row that could not be read, where nothing is known (the words
  // then say constellation, as before). `parent` is the name of the constellation a cluster is in (the same host), or null.
  function rowFor(g, group) {
    var address = g.host + '/c/' + g.name;
    var read = !!group && (group.state === 'ok' || group.state === 'plain');
    var parent = read && typeof group.parent === 'string' ? group.parent : null;
    var kind = read ? (parent ? 'cluster' : 'constellation') : null, thing = kind === 'cluster' ? 'cluster' : 'constellation';
    var row = { address: address, host: g.host, name: g.name, added: g.added || null, kind: kind, parent: parent, state: 'unchecked', label: LABELS.unchecked, text: 'This constellation has not been read yet.', waiting: 0, held: 0, role: null, due: null };
    function set(state, text) { row.state = state; row.label = LABELS[state]; row.text = text; return row; }
    if (!group) return row;
    row.role = group.role || null;
    if (group.state === 'unreachable') {
      if (group.notFound) return set('missing', 'The host ' + g.host + ' has no constellation named ' + g.name + '. Check the address with the person who gave it to you.');
      return set('unreachable', typeof group.error === 'string' && group.error ? group.error : 'That host could not be reached.');
    }
    if (group.state === 'plain') return set('plain', 'This ' + thing + ' is not private: nothing in it is sealed, so anyone can read it and there is no key to open. Open shows its postcards.');
    var eps = group.epochs || [], by = {};
    eps.forEach(function (e) { by[e.state] = (by[e.state] || 0) + 1; });
    row.waiting = by.approve || 0;
    row.held = (by.held || 0) + (by.opened || 0) + (by.reached || 0);
    // only an owner or an admin can make the key change the log needs; a copy of one's own that waits for the passkey comes first (a step on needs the key held)
    var mayGive = !!(group.due && (row.role === 'owner' || row.role === 'admin'));
    if (mayGive) row.due = { reason: group.due.reason, people: group.due.people };
    if (!eps.length) return mayGive ? set('give', giveText(group.due, thing)) : set('nokeys', 'No key has been made for this ' + thing + ' yet.');
    if (row.waiting) return set('approve', row.waiting === 1 ? '1 key made for you waits here. Approve opens it.' : row.waiting + ' keys made for you wait here. Approve opens them.');
    if (mayGive) return set('give', giveText(group.due, thing));
    var bad = eps.filter(function (e) { return TROUBLE[e.state]; })[0];
    if (bad) return set('trouble', bad.text || 'A key of this ' + thing + ' could not be opened.');
    var wait = eps.filter(function (e) { return e.state === 'wait' || e.state === 'blocked'; })[0];
    if (wait) return set('wait', wait.text || 'A key of this ' + thing + ' is not ready yet.');
    if (!row.held) return set('notin', 'No key of this ' + thing + ' was made for you, so what is posted in it cannot be read here.');
    var notin = by['not-in'] || 0;
    return set('open', notin ? 'The keys made for you are open on this device. ' + notin + (notin === 1 ? ' change was' : ' changes were') + ' not made for you.' : 'The keys made for you are open on this device.');
  }

  // listed: [{ host, name, added }] from keo-cxlist.js. report: the result of keo-cxopen.js run (dry), or null. -> { rows, stopped }
  function rowsFrom(listed, report) {
    var groups = (report && report.groups) || [];
    return {
      rows: (listed || []).map(function (g, i) {
        // the report lists the groups in the order they were given; match by name so a shorter report (a run that stopped) leaves the rest unchecked
        var gr = groups.filter(function (x) { return x.host === g.host && x.name === g.name; })[0];
        return rowFor(g, gr);
      }),
      stopped: !!(report && report.stopped)
    };
  }

  // The notice a person sees when keys wait: how many and a sentence. null when nothing waits. A cluster's key is said to be a cluster's: only constellations
  // read "constellation key", only clusters "cluster key", and a mix "constellation and cluster key".
  function noticeFrom(rows) {
    var waiting = (rows || []).filter(function (r) { return r.state === 'approve'; }), n = waiting.length;
    if (!n) return null;
    var clusters = waiting.filter(function (r) { return r.kind === 'cluster'; }).length;
    var noun = clusters === 0 ? 'constellation' : clusters === n ? 'cluster' : 'constellation and cluster';
    return { waiting: n, text: n === 1 ? '1 ' + noun + ' key needs your approval' : n + ' ' + noun + ' keys need your approval' };
  }

  // What an approval did, from the report keo-cxopen.js made when it opened keys: counts and the sentences of what did not open (at most four, no
  // repeats). `opened` are copies opened with the passkey, `followed` keys worked out from one already held, `problems` what failed or still waits.
  function summaryOf(run) {
    var out = { opened: 0, followed: 0, problems: [], stopped: false };
    var rep = run && run.report;
    if (run && run.error) out.problems.push(String(run.error));
    if (!rep) return out;
    out.stopped = !!rep.stopped;
    (rep.groups || []).forEach(function (g) {
      var where = g.host + '/c/' + g.name;
      if (g.state === 'unreachable') { out.problems.push(where + ': ' + (g.error || 'that host could not be reached.')); return; }
      (g.epochs || []).forEach(function (e) {
        if (e.state === 'opened') out.opened++;
        else if (e.state === 'reached') out.followed++;
        else if (TROUBLE[e.state] || e.state === 'wait' || e.state === 'blocked') {
          var t = where + ': ' + (e.text || 'a key could not be opened.');
          if (out.problems.indexOf(t) < 0) out.problems.push(t);
        }
      });
    });
    out.problems = out.problems.slice(0, 4);
    return out;
  }

  // The words of the question the shell puts before a cluster's room window is opened (the op cx.roomopen): what the cluster is and has, as its log reads (`room` is
  // keoCxFeed.room's answer; `member` is whether the person is in it: true, false, or anything else for "not known", which says nothing), and what opening does and does not
  // do. Opening reads and shows; it turns nothing on. The question is information first: nothing it names starts until the person presses something in the window, and the
  // call has its own panel then. `who` = { name, host } as the address parsed. It never says the passkey is asked: opening asks none (the reads are plain).
  function roomOpenText(who, room, member) {
    var out = ['Your webputer asked for this. If you did not just press Open, press Cancel.'];
    out.push(who.name + ' is a cluster of ' + room.parent + ' on ' + who.host + '.');
    out.push(room.video ? 'It has voice and video.' : room.voice ? 'It has voice.' : 'It has no voice or video.');
    out.push(room.ephemeral ? 'It does not keep its chat, so there is no chat to read in it.' : 'It keeps its chat.');
    out.push(room.sealed
      ? 'It is private: its messages are sealed with a key that only its members hold, and keo opens them with the keys this device holds.'
      : 'It is not private: anybody who can reach the host can read it, and nothing can be written in it from here.');
    if (member === true) out.push('You are in it.');
    else if (member === false) out.push('You are not in it, so you can read what is there but not write.');
    if (room.archived === true) out.push('It is archived, so it is read-only.');
    out.push('Opening it shows it in a window here. keo reads its log from the host with plain requests that carry no passkey and no signature, and again every ten seconds while ' +
      'the window is open. Opening turns on no microphone or camera and writes nothing.');
    if (room.voice) out.push(room.sealed && member === true && room.archived !== true
      ? 'A call starts only if you press Join call in that window, and keo asks you again then.' + (room.video ? ' You join with sound only: your camera stays off until you turn it on inside the call, and keo asks you again before it is turned on.' : '')
      : 'No call can be made from there: a call needs a private cluster that you are in and that is not archived.');
    return out.join(' ');
  }

  // THE NEXT EVENT (ops cx.eventset and cx.rsvp). The time of an event is written the way the kernel's event card writes it, in the event's OWN offset and never converted to this
  // device's zone: "Sat, Mar 6, 2027 at 11 AM -08" (the minutes only when there are some, the offset's minutes only when they are not 00, "Sept" for September, which the card keeps at four
  // letters). A text that is not a time is given back as it is. Used only to word the shell's questions; the card in the lounge has its own copy of the same rule.
  var EV_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], EV_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  function eventWhen(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(typeof iso === 'string' ? iso : '');
    if (!m) return typeof iso === 'string' ? iso : '';
    var year = +m[1], month = +m[2], day = +m[3], hour = +m[4], minute = +m[5];
    var weekday = EV_DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
    var time = (hour % 12 || 12) + (minute ? ':' + (minute < 10 ? '0' : '') + minute : '') + ' ' + (hour >= 12 ? 'PM' : 'AM');
    var off = '', om = m[7] && m[7] !== 'Z' ? /^([+-])(\d{2}):?(\d{2})$/.exec(m[7]) : null;
    if (om) off = ' ' + om[1] + om[2] + (om[3] !== '00' ? ':' + om[3] : '');
    return weekday + ', ' + EV_MONTHS[month - 1] + ' ' + day + ', ' + year + ' at ' + time + off;
  }
  var EV_PASSKEY = 'Your passkey is asked at most once (twice if your identity has quantum-safe keys), to vouch for this device to that host.';
  var EV_ANSWERS = { going: 'Going', maybe: 'Maybe', not_going: 'Can\'t go' };
  // The question before an owner or an admin sets, changes or takes away the next event. `who` = { name, host } as the address parsed; `w` is what keo-cxwrite.js eventSet hands its
  // confirm: { remove, editing, title, start, where, answers, public? } (the words as they will be kept, or those of the event being taken away). The sentences say what is kept and who can read
  // it, what the host sees (that a post was made, when and how long it is) and what happens to the answers; a person who joins later without the earlier key does not see it. In a constellation
  // that is not private (`public`) nothing is sealed: the sentence says the host gets it as it is, that anybody who can reach the host can read it and that it cannot be taken back.
  function eventSetText(who, w) {
    var out = ['Your webputer asked for this. If you did not just press ' + (w.remove ? 'Remove event' : 'Save') + ', press Cancel.'];
    var shown = '"' + w.title + '"' + (w.remove ? '' : ', ' + eventWhen(w.start) + (w.where ? ', at "' + w.where + '"' : ''));
    var n = Number.isInteger(w.answers) ? w.answers : 0;
    if (w.remove) {
      out.push('keo takes away the next event of ' + who.name + ', ' + shown + '.');
      out.push(n > 0 ? (n === 1 ? 'The one answer to it stops showing.' : 'The ' + n + ' answers to it stop showing.') : 'Nobody had answered it.');
      out.push(w.public === true
        ? 'This is NOT sealed and is not taken back from the log: the host ' + who.host + ' keeps the event and the answers, and anybody who can reach it can still read them there.'
        : 'The note that does it is sealed with the key only the members of ' + who.name + ' hold, and the host ' + who.host + ' sees that you posted, when, and how long it is.');
    } else {
      out.push('keo sets the next event of ' + who.name + ' to: ' + shown + '.');
      out.push(w.public === true
        ? 'It is NOT sealed: ' + who.name + ' is a public constellation, so the event goes to the host ' + who.host + ' as it is, anybody who can reach that host can read it, and it cannot be taken back (when it is changed or taken away, the old one stays in the log).'
        : 'It is sealed with the key only the members of ' + who.name + ' hold, so they read it in the lounge\'s info panel, and the host ' + who.host + ' sees that you posted, when, and how long it is, and not what it says.');
      out.push(w.editing ? (n > 0 ? (n === 1 ? 'The one answer already given stays with it.' : 'The ' + n + ' answers already given stay with it.') : 'Nobody has answered it yet.') : 'It starts with no answers.');
      if (w.public !== true) out.push('Anybody who joins later without being given the earlier key will not see it.');
    }
    out.push(EV_PASSKEY);
    return out.join(' ');
  }
  // The question before a member's answer is sent for the first time in a constellation in this sign-in (the op asks once, as for a reaction). `w` = { what, title, start, where, public? }.
  // In a constellation that is not private (`public`) the answer is NOT sealed: anybody who can reach the host can see who answered and how.
  function eventAnswerText(who, w) {
    if (w.public === true) return 'Your webputer asked for this. If you did not just press Going, Maybe or Can\'t go, press Cancel. You are answering "' + w.title + '" (' + eventWhen(w.start) + ') with: ' + (EV_ANSWERS[w.what] || '?') + '. ' +
      'This is NOT sealed: your answer goes to the host ' + who.host + ' as it is, so anybody who can reach that host can see who you are and how you answered, and it cannot be taken back (answering again replaces it on the page, and the earlier answer stays in the log). ' +
      'If you allow it, pressing another answer later replaces this one, and you will not be asked again for ' + who.name + ' until you sign out. ' + EV_PASSKEY;
    return 'Your webputer asked for this. If you did not just press Going, Maybe or Can\'t go, press Cancel. You are answering "' + w.title + '" (' + eventWhen(w.start) + ') with: ' + (EV_ANSWERS[w.what] || '?') + '. ' +
      'keo seals your answer with the key only the members of ' + who.name + ' hold and sends it to the host ' + who.host + '. The other members will see how you answered; the host sees only that you posted, when, and how long it is. ' +
      'If you allow it, pressing another answer later replaces this one, and you will not be asked again for ' + who.name + ' until you sign out. ' + EV_PASSKEY;
  }

  var logic = { parseAddress: parseAddress, rowFor: rowFor, rowsFrom: rowsFrom, noticeFrom: noticeFrom, summaryOf: summaryOf, roomOpenText: roomOpenText, eventWhen: eventWhen, eventSetText: eventSetText, eventAnswerText: eventAnswerText, LABELS: LABELS };
  if (node) { module.exports = logic; return; }
  root.keoCxViewLogic = logic;

  // ---- the page's own wiring: who is signed in, what was read, and for how long ----------------------------------------------------------
  // The status reads every listed constellation's whole log from its host, so it is kept for a while and asked for at most once at a time: a world that
  // asks in a loop is answered from here and the hosts are not read again. Opening the screen asks for a fresh one (maxAgeMs 0 is not allowed below SCREEN_MS).
  var CACHE_MS = 5 * 60 * 1000, SCREEN_MS = 15 * 1000, RUN_MS = 45 * 1000;
  var cache = null, inflight = null;       // { sid, at, view }   /  { sid, promise }

  function who() { return root.keoIdentity && root.keoIdentity.sessionWorldKey(); }
  function rules() { var hc = root.keoHostClient; return hc ? { nameError: hc.nameError, hostError: hc.hostError } : null; }
  function ready() { return !!(root.keoCxList && root.keoCxOpen && root.keoEpochKeys && root.keoHostClient); }

  // Reads the log of each listed constellation and says where this device stands. Needs a session, never the secret, never a prompt.
  function read() {
    var s = who();
    if (!s) return Promise.reject(new Error('Sign in first.'));
    if (!ready()) return Promise.reject(new Error('The code that reads constellations is not loaded.'));
    var deadline = Date.now() + RUN_MS;
    var live = function () { var c = who(); return !!c && c.key === s.key && Date.now() < deadline; };
    return root.keoCxList.list().then(function (listed) {
      return root.keoCxOpen.run({
        dry: true, did: s.did, groups: listed, live: live,
        read: function (g) { return root.keoHostClient.readConstellation({ host: g.host, name: g.name }); },
        held: function (space) { return root.keoEpochKeys.epochs(space); },
        reach: function (space, n, reasons) { return root.keoEpochKeys.reach(space, n, reasons); },
        open: function () { return Promise.reject(new Error('A dry run opens nothing.')); }
      }).then(function (report) {
        var v = logic.rowsFrom(listed, report);
        return { rows: v.rows, stopped: v.stopped, notice: logic.noticeFrom(v.rows), checkedAt: new Date().toISOString() };
      });
    });
  }

  // The status, from the cache when it is younger than maxAgeMs (never asked for less than SCREEN_MS, so a loop cannot read the hosts every time).
  function survey(maxAgeMs) {
    var s = who();
    if (!s) return Promise.reject(new Error('Sign in first.'));
    var age = Math.max(SCREEN_MS, maxAgeMs == null ? SCREEN_MS : maxAgeMs);
    if (cache && cache.sid === s.did && Date.now() - cache.at < age) return Promise.resolve(cache.view);
    if (inflight && inflight.sid === s.did) return inflight.promise;
    var mine = { sid: s.did, promise: null };
    mine.promise = read().then(function (view) {
      if (inflight === mine) inflight = null;
      var c = who();
      if (c && c.did === mine.sid) cache = { sid: mine.sid, at: Date.now(), view: view };
      return view;
    }, function (e) { if (inflight === mine) inflight = null; throw e; });
    inflight = mine;
    return mine.promise;
  }
  function forget() { cache = null; }
  // The status belongs to the session that read it: whoever signs in next must not be shown it.
  if (root.keoIdentity && root.keoIdentity.onEnd) root.keoIdentity.onEnd(function () { cache = null; inflight = null; });

  root.keoCxView = {
    parse: function (text) { return logic.parseAddress(text, rules()); },
    survey: survey,
    forget: forget,
    // What is known now WITHOUT asking any host: the last status, or null. Starts a read in the background when there is none or it is old, so the next
    // answer is a real one. This is what a menu entry may ask as often as it likes.
    notice: function () {
      var s = who();
      if (!s) return Promise.resolve(null);
      if (!cache || cache.sid !== s.did || Date.now() - cache.at > CACHE_MS) survey(CACHE_MS).catch(function () {});
      return Promise.resolve(cache && cache.sid === s.did ? { notice: cache.view.notice, checkedAt: cache.view.checkedAt } : { notice: null, checkedAt: null });
    },
    summary: logic.summaryOf,
    // The status as an approval's own run found it (keo-identity.js approveGroupKeys): that run already read every listed constellation, so the screen is
    // drawn from it and the hosts are not read a second time. null report (the run failed before it read anything): a fresh read instead.
    fromRun: function (run) {
      var s = who();
      if (!s) return Promise.reject(new Error('Sign in first.'));
      if (!run || !run.report) { forget(); return survey(0); }
      return root.keoCxList.list().then(function (listed) {
        var v = logic.rowsFrom(listed, run.report), view = { rows: v.rows, stopped: v.stopped, notice: logic.noticeFrom(v.rows), checkedAt: new Date().toISOString() };
        var c = who();
        if (c && c.did === s.did) cache = { sid: s.did, at: Date.now(), view: view };
        return view;
      });
    },
    add: function (text) {
      var p = logic.parseAddress(text, rules());
      if (!p.ok) return Promise.reject(new Error(p.error));
      return root.keoCxList.add({ host: p.host, name: p.name }).then(function (added) { forget(); return { added: added, address: p.address }; });
    },
    remove: function (text) {
      var p = logic.parseAddress(text, rules());
      if (!p.ok) return Promise.reject(new Error(p.error));
      return root.keoCxList.remove({ host: p.host, name: p.name }).then(function (removed) { forget(); return { removed: removed, address: p.address }; });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
