// Node test for the pure part of keo-cxview.js (what the Constellations screen shows: the address a person pastes, a row's state and sentence, the notice
// that keys wait). No browser. The page's wiring (the cache, who is signed in, the real reports of keo-cxopen.js over a real host) is covered by the browser
// test that runs it in the shell page.
// Usage: node keo-cxview-test.js
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const v = sh('keo-cxview.js'), cs = sh('keo-cxstate.js');
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 500) : '')); process.exitCode = 1; return; }
  passed++;
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// the page's rules are the host client's (keo-hostclient.js, which needs a browser); these stand in with the same shape
const rules = {
  nameError: (n) => cs.nameError(n),
  hostError: (h) => (typeof h === 'string' && /^[a-z0-9.-]+(:\d{1,5})?$/.test(h) && h.indexOf('.') > 0 ? null : 'That is not a host name.')
};
const P = (t) => v.parseAddress(t, rules);

// ---- the address
ok('host/c/name is read', eq(P('example.com/c/garden'), { ok: true, host: 'example.com', name: 'garden', address: 'example.com/c/garden' }));
ok('a scheme in front, capitals and slashes after are fine, and the address is written the canonical way', eq(P('  HTTPS://Example.COM/c/Garden//  '), { ok: true, host: 'example.com', name: 'garden', address: 'example.com/c/garden' }));
ok('http in front is fine too (the shell chooses the scheme itself)', P('http://example.com/c/garden').ok === true);
ok('a host with a port is kept', P('example.com:8443/c/garden').host === 'example.com:8443');
ok('nothing typed is asked for in words and the form is shown', /Type or paste/.test(P('').error) && /host\/c\/name/.test(P('   ').error));
ok('not text is refused, not thrown', P(undefined).ok === false && P(null).ok === false && P(5).ok === false && P({}).ok === false);
ok('a webID is told apart from a constellation', /webID/.test(P('maya@example.com').error) && /host\/c\/name/.test(P('maya@example.com').error));
ok('a verified-domain form and a subdomain form are NOT read yet, and say so', P('example.com/@bigcorp.com').ok === false && P('maya.example.com').ok === false && /not an address this version reads/.test(P('maya.example.com').error));
ok('a path that goes further is refused', P('example.com/c/garden/log').ok === false && P('example.com/c/garden/x/y').ok === false);
ok('a name the rules refuse is refused in their words', P('example.com/c/ab').ok === false && /3 to 32/.test(P('example.com/c/ab').error) && P('example.com/c/Gar_den').ok === false);
ok('a host the rules refuse is refused in their words', P('nodot/c/garden').error === 'That is not a host name.');
ok('an at-sign or a space inside is refused', P('exa mple.com/c/garden').ok === false && P('example.com/c/gar den').ok === false && P('user@example.com/c/garden').ok === false);
ok('a very long text is refused before it is looked at', P('a'.repeat(400) + '.com/c/garden').ok === false && /too long/.test(P('a'.repeat(400)).error));
ok('with no rules handed in the shape alone is checked (nothing throws)', v.parseAddress('example.com/c/garden').ok === true && v.parseAddress('example.com/c/garden', null).ok === true);

// ---- the rows
const G = { host: 'example.com', name: 'garden', added: '2026-12-03T10:00:00.000Z' };
const grp = (state, epochs, more) => Object.assign({ host: G.host, name: G.name, state, epochs: epochs || [] }, more || {});
const row = (group) => v.rowFor(G, group);
const E = (state, text) => ({ epoch: 1, state, text });

let r = row(undefined);
ok('a constellation nothing has read yet is "unchecked" and says so', r.state === 'unchecked' && r.label === 'Not checked yet' && r.address === 'example.com/c/garden' && r.added === G.added);
r = row(grp('unreachable', [], { error: 'The host did not answer.' }));
ok('a host that could not be read says why, in the sentence it gave', r.state === 'unreachable' && r.text === 'The host did not answer.' && r.label === 'Host not reachable');
r = row(grp('unreachable', [], { error: 'x', notFound: true }));
ok('a host that has no such constellation is "missing" and names the host and name', r.state === 'missing' && /example\.com/.test(r.text) && /garden/.test(r.text));
r = row(grp('unreachable', [], {}));
ok('an unreachable group with no sentence still says something', r.state === 'unreachable' && r.text.length > 10);
r = row(grp('plain'));
ok('a constellation that is not sealed is "not private" and there is no key to open', r.state === 'plain' && /not private/.test(r.text) && r.waiting === 0);
r = row(grp('ok', []));
ok('a private constellation with no key change yet is "no key yet"', r.state === 'nokeys');
r = row(grp('ok', [E('opened'), E('reached'), E('held')]));
ok('everything held, opened or followed is "keys open", counted', r.state === 'open' && r.held === 3 && r.waiting === 0 && !/not made/.test(r.text));
r = row(grp('ok', [E('held'), E('not-in'), E('not-in')]));
ok('keys held with changes not made for the person are still open, and the sentence counts the others', r.state === 'open' && /2 changes were not made for you/.test(r.text));
r = row(grp('ok', [E('held'), E('not-in')]));
ok('...one change is singular', /1 change was not made for you/.test(r.text));
r = row(grp('ok', [E('not-in'), E('not-in')]));
ok('nothing made for the person is "not made for you" and says it cannot be read here', r.state === 'notin' && /cannot be read/.test(r.text) && r.held === 0);
r = row(grp('ok', [E('approve'), E('blocked'), E('approve')]));
ok('copies that wait for the passkey are "waiting for your approval", counted, and the sentence says how many and that Approve opens them', r.state === 'approve' && r.waiting === 2 && /^2 keys made for you wait here\. Approve opens them\.$/.test(r.text));
r = row(grp('ok', [E('approve'), E('blocked')]));
ok('one waiting copy is said in the singular', r.waiting === 1 && /^1 key made for you waits here\. Approve opens it\.$/.test(r.text));
r = row(grp('ok', [E('fault', 'A copy would not open.'), E('approve')]));
ok('a copy waiting for the passkey comes before trouble: the person can act on it', r.state === 'approve');
r = row(grp('ok', [E('held'), E('disagree', 'The host and the log disagree.')]));
ok('a copy that would not open is "needs attention" and shows the sentence it came with', r.state === 'trouble' && r.text === 'The host and the log disagree.' && r.label === 'Needs attention');
['fault', 'disagree', 'identity', 'internal', 'store'].forEach((k) => ok('trouble kind ' + k + ' is "trouble"', row(grp('ok', [E(k, 't')])).state === 'trouble'));
r = row(grp('ok', [E('held'), E('wait', 'The host does not hold this device\'s copy yet.')]));
ok('a copy the host has not got yet is "waiting for the host"', r.state === 'wait' && /host/.test(r.text) && r.label === 'Waiting for the host');
r = row(grp('ok', [E('blocked', 'waits')]));
ok('a change that waits on an earlier one is "waiting for the host", not "open"', r.state === 'wait');
r = row({ host: 'example.com', name: 'garden', state: 'ok' });
ok('a group with no epoch list does not throw', r.state === 'nokeys');

// ---- the list
const L = [{ host: 'a.example.com', name: 'one', added: 'x' }, { host: 'b.example.com', name: 'two', added: 'y' }, { host: 'c.example.com', name: 'three', added: 'z' }];
const rep = { stopped: false, groups: [{ host: 'b.example.com', name: 'two', state: 'plain', epochs: [] }, { host: 'a.example.com', name: 'one', state: 'ok', epochs: [E('approve')] }] };
let out = v.rowsFrom(L, rep);
ok('rows follow the LIST and are matched by host and name, not by position', out.rows.map((x) => x.address).join() === 'a.example.com/c/one,b.example.com/c/two,c.example.com/c/three' && out.rows[0].state === 'approve' && out.rows[1].state === 'plain');
ok('a constellation the report does not hold (a run that stopped, or one added since) is "unchecked"', out.rows[2].state === 'unchecked');
ok('a stopped run says so', v.rowsFrom(L, { stopped: true, groups: [] }).stopped === true && out.stopped === false);
ok('no report and no list do not throw', eq(v.rowsFrom([], null), { rows: [], stopped: false }) && v.rowsFrom(L, null).rows.length === 3 && v.rowsFrom(undefined, undefined).rows.length === 0);
ok('the same host and name on a different host is not matched', v.rowsFrom([{ host: 'z.example.com', name: 'one' }], rep).rows[0].state === 'unchecked');

// ---- the notice
ok('nothing waiting: no notice', v.noticeFrom(out.rows.filter((x) => x.state !== 'approve')) === null && v.noticeFrom([]) === null && v.noticeFrom(undefined) === null);
ok('one constellation waiting: a notice that says one', eq(v.noticeFrom(out.rows), { waiting: 1, text: '1 constellation key needs your approval' }));
ok('several: the number is said', v.noticeFrom([{ state: 'approve' }, { state: 'approve' }, { state: 'open' }]).text === '2 constellation keys need your approval');
ok('a row in trouble or waiting on a host is not a notice: only what the person can act on', v.noticeFrom([{ state: 'trouble' }, { state: 'wait' }, { state: 'unreachable' }]) === null);

// ---- what an approval did
const S0 = v.summaryOf(null);
ok('no run: nothing opened, nothing wrong', eq(S0, { opened: 0, followed: 0, problems: [], stopped: false }) && eq(v.summaryOf({ state: 'done', report: null, error: null }), S0));
const runR = { state: 'done', error: null, report: { stopped: false, groups: [
  { host: 'a.example.com', name: 'one', state: 'ok', epochs: [{ epoch: 1, state: 'opened' }, { epoch: 2, state: 'reached' }, { epoch: 3, state: 'held' }, { epoch: 4, state: 'not-in' }] },
  { host: 'b.example.com', name: 'two', state: 'ok', epochs: [{ epoch: 1, state: 'opened' }, { epoch: 2, state: 'disagree', text: 'The host and the log disagree.' }, { epoch: 3, state: 'blocked', text: 'This waits for an earlier change.' }] },
  { host: 'c.example.com', name: 'three', state: 'unreachable', error: 'The host did not answer.', epochs: [] }] } };
const S1 = v.summaryOf(runR);
ok('opened and followed are counted across constellations, held and not-in are neither', S1.opened === 2 && S1.followed === 1 && S1.stopped === false);
ok('what did not open is said with its address, the host that could not be reached too', eq(S1.problems, ['b.example.com/c/two: The host and the log disagree.', 'b.example.com/c/two: This waits for an earlier change.', 'c.example.com/c/three: The host did not answer.']), S1.problems);
ok('a run that stopped says so, and a run error is a problem too', v.summaryOf({ report: { stopped: true, groups: [] } }).stopped === true && v.summaryOf({ error: 'The identity does not match.', report: null }).problems[0] === 'The identity does not match.');
const many = { report: { groups: [{ host: 'h.example.com', name: 'many', state: 'ok', epochs: [1, 2, 3, 4, 5, 6].map((n) => ({ epoch: n, state: 'fault', text: 'bad ' + n })) }] } };
ok('at most four problems are listed, and the same sentence is not listed twice', v.summaryOf(many).problems.length === 4 && v.summaryOf({ report: { groups: [{ host: 'h.example.com', name: 'same', state: 'ok', epochs: [{ state: 'fault', text: 'x' }, { state: 'fault', text: 'x' }] }] } }).problems.length === 1);
ok('the summary carries no more than counts and sentences', eq(Object.keys(S1).sort(), ['followed', 'opened', 'problems', 'stopped']) && !/did:keo|sealedTo|download|body/.test(JSON.stringify(v.summaryOf({ report: { groups: [{ host: 'h.example.com', name: 'x', state: 'ok', epochs: [{ state: 'opened', body: { k: 1 }, download: 'D', sealedTo: ['did:keo:y'] }] }] } }))));

// ---- the key that is due: only an owner or an admin is offered it, and only after the copies waiting for them
const due = (reason, people) => ({ reason, people });
const heldEps = [{ epoch: 1, state: 'held' }];
ok('an owner of a private constellation whose log needs a key change sees "give" with the words for why and how many', (() => { const r = v.rowFor(G, grp('ok', heldEps, { role: 'owner', due: due('add', 2) })); return r.state === 'give' && r.label === 'The key is due' && /2 people have come in since the last key/.test(r.text) && r.role === 'owner' && eq(r.due, due('add', 2)); })());
ok('...one person, a departure, and a first key each have their own words', /1 person has come in/.test(v.rowFor(G, grp('ok', heldEps, { role: 'admin', due: due('add', 1) })).text) && /Somebody left, so the key must be made again for the 3 people still in/.test(v.rowFor(G, grp('ok', heldEps, { role: 'owner', due: due('remove', 3) })).text) && /no key yet, so nobody can post/.test(v.rowFor(G, grp('ok', [], { role: 'owner', due: due('create', 1) })).text));
ok('an admin is offered it too, an ordinary member and somebody not in it are not', v.rowFor(G, grp('ok', heldEps, { role: 'admin', due: due('add', 1) })).state === 'give' && v.rowFor(G, grp('ok', heldEps, { role: 'member', due: due('add', 1) })).state === 'open' && v.rowFor(G, grp('ok', heldEps, { role: null, due: due('add', 1) })).state === 'open');
ok('a copy of the owner\'s own that waits for the passkey comes before the key (a step on needs the key held)', v.rowFor(G, grp('ok', [{ epoch: 1, state: 'approve' }], { role: 'owner', due: due('add', 1) })).state === 'approve');
ok('an owner whose log needs no key change is not offered one; a member of a constellation with no key yet still reads "No key yet"', v.rowFor(G, grp('ok', heldEps, { role: 'owner' })).state === 'open' && v.rowFor(G, grp('ok', [], { role: 'member', due: due('create', 1) })).state === 'nokeys');
ok('a row that is not due carries no due', v.rowFor(G, grp('ok', heldEps, { role: 'owner' })).due === null && v.rowFor(G, grp('ok', heldEps, { role: 'member', due: due('add', 1) })).due === null);

// ---- a cluster (a room of a constellation) is on the list too, and says so; a row that was not read says nothing about what it is
const room = (state, epochs, more) => grp(state, epochs, Object.assign({ parent: 'plaza' }, more || {}));
ok('a read constellation is a "constellation" with no parent', row(grp('plain')).kind === 'constellation' && row(grp('plain')).parent === null && row(grp('ok', heldEps)).kind === 'constellation' && row(grp('ok', heldEps)).parent === null);
ok('a room says it is a "cluster" and names the constellation it is in (a name, the same host)', row(room('plain')).kind === 'cluster' && row(room('plain')).parent === 'plaza' && row(room('ok', heldEps)).kind === 'cluster' && row(room('ok', heldEps)).parent === 'plaza');
ok('a row that was not read (no report, a host that could not be reached, one that does not have it) has no kind and no parent, even if a parent was named', [row(undefined), row(grp('unreachable', [], { error: 'x', parent: 'plaza' })), row(grp('unreachable', [], { error: 'x', notFound: true, parent: 'plaza' }))].every((x) => x.kind === null && x.parent === null));
ok('a parent that is not a name is not taken (a row cannot be made a cluster by anything but a name)', [undefined, null, 5, {}, ['plaza'], ''].every((p) => row(grp('plain', [], { parent: p })).kind === 'constellation'));
ok('the sentence of a cluster that is not private says cluster, and a constellation\'s still says constellation', /^This cluster is not private: /.test(row(room('plain')).text) && !/constellation/.test(row(room('plain')).text) && /^This constellation is not private: /.test(row(grp('plain')).text));
ok('every sentence that named the constellation names the cluster for a cluster (no key yet, not made for you, trouble, waiting) and none still says constellation', (() => {
  const t = [row(room('ok', [])).text, row(room('ok', [E('not-in')])).text, row(room('ok', [E('fault')])).text, row(room('ok', [E('wait')])).text];
  return /^No key has been made for this cluster yet\.$/.test(t[0]) && /^No key of this cluster was made for you/.test(t[1]) && /^A key of this cluster could not be opened\.$/.test(t[2]) && /^A key of this cluster is not ready yet\.$/.test(t[3]) && t.every((x) => !/constellation/.test(x));
})());
ok('...and the same cases for a constellation are as they were', row(grp('ok', [])).text === 'No key has been made for this constellation yet.' && /^No key of this constellation was made for you/.test(row(grp('ok', [E('not-in')])).text) && row(grp('ok', [E('fault')])).text === 'A key of this constellation could not be opened.' && row(grp('ok', [E('wait')])).text === 'A key of this constellation is not ready yet.');
ok('the key that is due says cluster for a cluster: the first key, and the other two reasons name neither', /^This private cluster has no key yet, so nobody can post\./.test(row(room('ok', [], { role: 'owner', due: due('create', 1) })).text) && /^This private constellation has no key yet/.test(row(grp('ok', [], { role: 'owner', due: due('create', 1) })).text) && row(room('ok', heldEps, { role: 'owner', due: due('add', 2) })).text === row(grp('ok', heldEps, { role: 'owner', due: due('add', 2) })).text);
ok('a cluster has the same states and labels as anything else (only the words and the kind differ), and a cluster\'s parent does not change what it is offered', row(room('ok', [E('approve')])).state === 'approve' && row(room('ok', heldEps, { role: 'owner', due: due('add', 1) })).state === 'give' && row(room('ok', heldEps)).label === 'Keys open' && row(room('plain')).label === 'Not private');
ok('rowsFrom carries the kind: a list of a constellation and a cluster on one host, matched by name', (() => { const rs = v.rowsFrom([{ host: 'h.example.com', name: 'plaza', added: 'x' }, { host: 'h.example.com', name: 'studio', added: 'y' }], { stopped: false, groups: [{ host: 'h.example.com', name: 'plaza', state: 'plain', epochs: [] }, { host: 'h.example.com', name: 'studio', state: 'plain', parent: 'plaza', epochs: [] }] }).rows; return rs[0].kind === 'constellation' && rs[1].kind === 'cluster' && rs[1].parent === 'plaza'; })());
const nrows = (list) => list.map((k) => ({ state: 'approve', kind: k }));
ok('the notice names what waits: constellations as before, clusters as clusters, and a mix as both', v.noticeFrom(nrows(['constellation'])).text === '1 constellation key needs your approval' && v.noticeFrom(nrows(['cluster'])).text === '1 cluster key needs your approval' && v.noticeFrom(nrows(['cluster', 'cluster'])).text === '2 cluster keys need your approval' && v.noticeFrom(nrows(['cluster', 'constellation'])).text === '2 constellation and cluster keys need your approval' && v.noticeFrom(nrows([null, 'constellation'])).text === '2 constellation keys need your approval');
ok('the notice counts every row that waits, whatever it is, and its number is the same as before', v.noticeFrom(nrows(['cluster', 'constellation', 'cluster'])).waiting === 3 && v.noticeFrom([{ state: 'approve', kind: 'cluster' }, { state: 'open', kind: 'cluster' }]).waiting === 1);

// ---- the question before a cluster's window is opened (keo-cxview.js roomOpenText, asked by the shell's op cx.roomopen): what the cluster is and has, what opening does and does not do
const who = { name: 'studio', host: 'h.example.com' };
const rm = (more) => Object.assign({ parent: 'plaza', join: 'open', sealed: true, voice: true, video: false, ephemeral: false }, more || {});
const ot = (room, member) => v.roomOpenText(who, room, member);
ok('the question begins as the shell\'s other questions do, and names the cluster, its constellation and its host', /^Your webputer asked for this\. If you did not just press Open, press Cancel\. studio is a cluster of plaza on h\.example\.com\. /.test(ot(rm(), true)), ot(rm(), true).slice(0, 200));
ok('a private cluster with voice that the person is in: says what it has, that it is sealed, that the person is in it, and that a call starts only on Join call, asked again', (() => { const t = ot(rm(), true); return /It has voice\./.test(t) && /It keeps its chat\./.test(t) && /It is private: its messages are sealed/.test(t) && /You are in it\./.test(t) && /A call starts only if you press Join call in that window, and keo asks you again then\./.test(t); })(), ot(rm(), true));
ok('opening is said to turn on no microphone or camera and to write nothing, and the reads are said to carry no passkey and no signature', (() => { const t = ot(rm(), true); return /Opening turns on no microphone or camera and writes nothing\./.test(t) && /plain requests that carry no passkey and no signature, and again every ten seconds/.test(t); })());
ok('the question never says the passkey is asked (opening asks none), and never says constellation (this is a cluster)', [rm(), rm({ video: true }), rm({ sealed: false }), rm({ ephemeral: true }), rm({ archived: true })].every((r) => [true, false, undefined].every((m) => !/asked once|asked twice|passkey is asked/i.test(ot(r, m)) && !/constellation/i.test(ot(r, m)))));
ok('a video cluster says it has voice and video and no longer says that video is not available', /It has voice and video\./.test(ot(rm({ video: true }), true)) && !/not available on this screen yet/.test(ot(rm({ video: true }), true)) && !/only sound can be used/.test(ot(rm({ video: true }), true)));
ok('a video cluster that a call can be made in says the camera stays off until it is turned on inside the call, and asks again; a voice cluster does not say it', /You join with sound only: your camera stays off until you turn it on inside the call, and keo asks you again before it is turned on\./.test(ot(rm({ video: true }), true)) && !/camera/.test(ot(rm(), true).replace(/turns on no microphone or camera/, '')));
ok('a video cluster in which no call can be made (not private, or not a member) does not talk about the camera being turned on', !/stays off until/.test(ot(rm({ video: true, sealed: false }), true)) && !/stays off until/.test(ot(rm({ video: true }), false)));
ok('a cluster with no voice says so and says nothing about a call', (() => { const t = ot(rm({ voice: false }), true); return /It has no voice or video\./.test(t) && !/call/i.test(t); })());
ok('a cluster that keeps no chat says there is no chat to read; one that keeps it says it keeps it', /does not keep its chat, so there is no chat to read in it\./.test(ot(rm({ ephemeral: true }), true)) && /It keeps its chat\./.test(ot(rm(), true)) && !/does not keep/.test(ot(rm(), true)));
ok('a cluster that is not private says anybody who can reach the host can read it and nothing can be written from here, and not that it is sealed', (() => { const t = ot(rm({ sealed: false }), true); return /It is not private: anybody who can reach the host can read it, and nothing can be written in it from here\./.test(t) && !/sealed/.test(t); })());
ok('the person is said to be in it, not in it (read but not write), or nothing at all when it is not known', /You are in it\./.test(ot(rm(), true)) && /You are not in it, so you can read what is there but not write\./.test(ot(rm(), false)) && [undefined, null, 'yes', 1].every((m) => !/You are (not )?in it/.test(ot(rm(), m))));
ok('an archived cluster says it is read-only; one that was never archived does not', /It is archived, so it is read-only\./.test(ot(rm({ archived: true }), true)) && !/archived/.test(ot(rm(), true)) && !/archived/.test(ot(rm({ archived: false }), true)));
ok('the call is promised only where the window offers one (private, voice, the person is in it, not archived); everywhere else with voice it says no call can be made', (() => {
  let good = true;
  [true, false].forEach((sealed) => [true, false, undefined].forEach((m) => [true, undefined].forEach((arch) => {
    const t = ot(rm({ sealed, archived: arch }), m), offered = sealed && m === true && arch !== true;
    if (/Join call/.test(t) !== offered) good = false;
    if (/No call can be made from there: a call needs a private cluster that you are in and that is not archived\./.test(t) === offered) good = false;
  })));
  return good;
})());
ok('what the room says about its look (a title, a reason) is not carried into the question, nor is anything of an identity', (() => { const t = ot(rm({ look: { title: 'SECRET-TITLE' }, lookState: 'open', why: 'SECRET-WHY', id: 'did:keo:zzz', key: 'KEYBYTES' }), true); return !/SECRET|did:keo|KEYBYTES/.test(t); })());
ok('the question is one plain paragraph of sentences (no markup, no line breaks), as the shell prints it', [rm(), rm({ video: true, archived: true }), rm({ sealed: false, ephemeral: true })].every((r) => !/[<>\n]/.test(ot(r, true))));

// ---- what the world is handed
ok('nothing in a row but names, states and sentences: the keys of a row are a fixed small set', out.rows.every((x) => eq(Object.keys(x).sort(), ['added', 'address', 'due', 'held', 'host', 'kind', 'label', 'name', 'parent', 'role', 'state', 'text', 'waiting'])));
ok('...and a cluster\'s row has the very same keys (the parent is a name, not an address, id or key)', eq(Object.keys(row(room('ok', heldEps))).sort(), ['added', 'address', 'due', 'held', 'host', 'kind', 'label', 'name', 'parent', 'role', 'state', 'text', 'waiting']) && !/did:keo/.test(JSON.stringify(row(room('ok', heldEps)))));
ok('a row built from an epoch carrying more than the pipeline gives (a body, a copy) leaks none of it', !/body|download|sealedTo|did:keo/.test(JSON.stringify(v.rowFor(G, grp('ok', [{ epoch: 1, state: 'approve', text: 't', body: { secret: 1 }, download: 'D', sealedTo: ['did:keo:x'] }])))));
// ---- the next event: how a time is written and what the shell's questions say
{
  const W = v.eventWhen;
  ok('eventWhen writes the kernel card\'s form: weekday, month, day, year, the hour with AM or PM and the offset the event was given in', W('2027-03-06T11:00:00-08:00') === 'Sat, Mar 6, 2027 at 11 AM -08', W('2027-03-06T11:00:00-08:00'));
  ok('...the minutes only when there are some, with a zero in front below ten', W('2027-03-06T11:05:00-08:00') === 'Sat, Mar 6, 2027 at 11:05 AM -08' && W('2027-03-06T11:30:00-08:00') === 'Sat, Mar 6, 2027 at 11:30 AM -08');
  ok('...midnight is 12 AM and noon is 12 PM', W('2027-03-07T00:00:00+00:00') === 'Sun, Mar 7, 2027 at 12 AM +00' && W('2027-03-07T12:00:00+00:00') === 'Sun, Mar 7, 2027 at 12 PM +00' && W('2027-03-07T23:59:00+00:00') === 'Sun, Mar 7, 2027 at 11:59 PM +00');
  ok('...an offset with minutes keeps them, and September has four letters', W('2099-09-02T09:30:00+05:30') === 'Wed, Sept 2, 2099 at 9:30 AM +05:30' && /^[A-Z][a-z]{2}, Sept /.test(W('2099-09-02T09:30:00+05:30')));
  ok('...every month has its own abbreviation, in order', ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'].every((m, i) => W('2027-' + String(i + 1).padStart(2, '0') + '-10T10:00:00+00:00').split(', ')[1].split(' ')[0] === m));
  ok('...the time is the one in the offset it was written in: it is not converted to the zone of the machine', W('2027-03-06T23:00:00-08:00') === 'Sat, Mar 6, 2027 at 11 PM -08' && W('2027-03-06T01:00:00+14:00') === 'Sat, Mar 6, 2027 at 1 AM +14');
  ok('...a text that is not a time comes back as it is, and what is not a text as nothing', W('soon') === 'soon' && W('') === '' && W(5) === '' && W(null) === '' && W(undefined) === '');
}
{
  const who = { name: 'moot', host: 'h.example' }, T = '2099-06-01T18:00:00+00:00';
  const st = (w) => v.eventSetText(who, Object.assign({ remove: false, editing: false, title: 'Seed swap', start: T, where: 'Library', answers: 0 }, w));
  const an = (w) => v.eventAnswerText(who, Object.assign({ what: 'going', title: 'Seed swap', start: T, where: '' }, w));
  const t1 = st();
  ok('the question for a new event names the constellation, the title in quotes, the time in the event\'s own words and the place', /keo sets the next event of moot to: "Seed swap", Mon, Jun 1, 2099 at 6 PM \+00, at "Library"\./.test(t1), t1);
  ok('...says it is sealed with a key only the members hold, what the host sees (that a post was made, when and how long) and that it does not see the words', /sealed with the key only the members of moot hold/.test(t1) && /the host h\.example sees that you posted, when, and how long it is, and not what it says/.test(t1));
  ok('...says a new event starts with no answers, that a person who joins later without the earlier key will not see it, and how often the passkey is asked', /It starts with no answers\./.test(t1) && /joins later without being given the earlier key will not see it/.test(t1) && /Your passkey is asked at most once \(twice if your identity has quantum-safe keys\)/.test(t1));
  ok('...and tells the person which button to press if it was not them, as every question of the shell does', /^Your webputer asked for this\. If you did not just press Save, press Cancel\./.test(t1));
  ok('with no place there is no place in the words', !/, at "/.test(st({ where: '' })) && !/undefined|null/.test(st({ where: undefined })));
  ok('an edit says how many answers stay with the event: none, one, several', /Nobody has answered it yet\./.test(st({ editing: true, answers: 0 })) && /The one answer already given stays with it\./.test(st({ editing: true, answers: 1 })) && /The 7 answers already given stay with it\./.test(st({ editing: true, answers: 7 })));
  const rm = st({ remove: true, editing: true, answers: 3 });
  ok('the question for taking an event away says which one, how many answers stop showing, and presses Remove event', /^Your webputer asked for this\. If you did not just press Remove event, press Cancel\. keo takes away the next event of moot, "Seed swap"\. The 3 answers to it stop showing\./.test(rm), rm);
  ok('...it says nothing of a time or a place it is not setting, and names the host and how much the host sees', !/Jun 1/.test(rm) && !/at "Library"/.test(rm) && /host h\.example sees that you posted, when, and how long it is\./.test(rm));
  ok('...one answer and no answer are said in their own words', /The one answer to it stops showing\./.test(st({ remove: true, answers: 1 })) && /Nobody had answered it\./.test(st({ remove: true, answers: 0 })));
  ok('a count that is not a positive whole number is read as none', ['many', -2, 1.5, undefined, null, NaN].every((n) => /Nobody has answered it yet\./.test(st({ editing: true, answers: n })) && /Nobody had answered it\./.test(st({ remove: true, answers: n }))));
  const a1 = an();
  ok('the question for an answer names the event, its time and the answer in words', /You are answering "Seed swap" \(Mon, Jun 1, 2099 at 6 PM \+00\) with: Going\./.test(a1), a1);
  ok('...says the other members see how it was answered, the host only that a post was made, that another answer replaces it, and that it is asked once until sign-out', /The other members will see how you answered; the host sees only that you posted, when, and how long it is\./.test(a1) && /pressing another answer later replaces this one, and you will not be asked again for moot until you sign out\./.test(a1) && /quantum-safe keys/.test(a1));
  ok('the three answers have their own words, and the old kernel word for not going is nobody\'s', /with: Going\./.test(an({ what: 'going' })) && /with: Maybe\./.test(an({ what: 'maybe' })) && /with: Can't go\./.test(an({ what: 'not_going' })) && /with: \?\./.test(an({ what: 'declined' })));
  ok('every question is one plain paragraph of sentences: no line breaks, no markup', [t1, rm, a1, st({ editing: true, answers: 2 })].every((t) => typeof t === 'string' && !/[\n\r<>]/.test(t)));
  ok('the title is put in as it is: a title that holds quotes and angle brackets stays text and nothing is dropped', /"Bring a "friend" <3"/.test(st({ title: 'Bring a "friend" <3' })));
  // the same questions in a constellation that is NOT private: nothing is sealed, and each says so, that anybody who can reach the host can read it and that it cannot be taken back
  const pst = (w) => st(Object.assign({ public: true }, w)), pan = (w) => an(Object.assign({ public: true }, w));
  const p1 = pst();
  ok('the public question for a new event says it is NOT sealed, that the constellation is public, that the event goes to the host as it is, that anybody who can reach the host can read it, and that it cannot be taken back (the old one stays in the log)', /It is NOT sealed: moot is a public constellation, so the event goes to the host h\.example as it is, anybody who can reach that host can read it, and it cannot be taken back \(when it is changed or taken away, the old one stays in the log\)\./.test(p1), p1);
  ok('...it says nothing of a key, of sealing with one, of the host not seeing the words, or of somebody who joins later not seeing it', !/sealed with|the key only|not what it says|joins later/.test(p1), p1);
  ok('...it still names the event, says it starts with no answers, asks for the same passkey sentence and starts with the same line about which button to press', /keo sets the next event of moot to: "Seed swap", Mon, Jun 1, 2099 at 6 PM \+00, at "Library"\./.test(p1) && /It starts with no answers\./.test(p1) && /Your passkey is asked at most once \(twice if your identity has quantum-safe keys\), to vouch for this device to that host\.$/.test(p1) && /^Your webputer asked for this\. If you did not just press Save, press Cancel\./.test(p1));
  ok('...the answers that stay with an edit are said as before', /The 7 answers already given stay with it\./.test(pst({ editing: true, answers: 7 })));
  const prm = pst({ remove: true, editing: true, answers: 3 });
  ok('the public question for taking it away says it is NOT sealed and NOT taken back from the log: the host keeps the event and the answers and anybody who can reach it can still read them there', /This is NOT sealed and is not taken back from the log: the host h\.example keeps the event and the answers, and anybody who can reach it can still read them there\./.test(prm) && /The 3 answers to it stop showing\./.test(prm) && !/sealed with the key/.test(prm), prm);
  const pa1 = pan({ what: 'maybe' });
  ok('the public question for an answer names the event and the answer, and says it is NOT sealed: the host gets it as it is, anybody who can reach it can see who answered and how, and it cannot be taken back (answering again replaces it on the page, the earlier one stays in the log)', /You are answering "Seed swap" \(Mon, Jun 1, 2099 at 6 PM \+00\) with: Maybe\. This is NOT sealed: your answer goes to the host h\.example as it is, so anybody who can reach that host can see who you are and how you answered, and it cannot be taken back \(answering again replaces it on the page, and the earlier answer stays in the log\)\./.test(pa1), pa1);
  ok('...and that it asks once: "you will not be asked again for moot until you sign out", with the passkey sentence last; no word of sealing with a key or of what the host sees only', /you will not be asked again for moot until you sign out\. Your passkey is asked at most once \(twice if your identity has quantum-safe keys\), to vouch for this device to that host\.$/.test(pa1) && !/seals your answer|the key only|sees only/.test(pa1), pa1);
  ok('only exactly "public: true" makes the public words (a string, 1, an empty object and nothing are the sealed ones)', ['true', 1, {}, undefined, null, 'yes'].every((x) => st({ public: x }) === st() && an({ public: x }) === an()));
  ok('every public question is one plain paragraph: no line breaks, no markup', [p1, prm, pa1].every((t) => typeof t === 'string' && !/[\n\r<>]/.test(t)));
}

console.log(failed ? failed + ' FAILED, ' + passed + ' passed' : 'all ' + passed + ' checks passed');
