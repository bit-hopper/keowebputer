// Node test for the READING of postcards: shell/keo-cxlog.js keeping the sealed posts it took, and shell/keo-cxfeed.js opening them with the group keys a device
// holds and shaping them for the lounge (cx.feed, cx.card, cx.replies). No browser, no authenticator, no network: the people have REAL identity logs (a WebAuthn
// assertion is imitated), the host is a SCRIPT (tests/cxlog-fixtures.js) whose receipts are signed by a hand-written copy of the written format, the key changes
// and the posts are made by the real libraries (keo-epoch.js, keo-cxpost.js), and the keys a device "holds" are in the real store (keo-epochkeys.js, memory).
// What is checked: which posts the reader keeps and what it keeps of each (the author from the verified statement, never from what the host says; the host's
// time; the sealed body rebuilt), what it does NOT keep (a disputed entry, a post by somebody not in, a post under another key, a plain text post), what it keeps of a public postcard (in a list of its own),
// its memory bound; then, for three devices (one holding every key, one that came later and holds two, one that holds none) and a store that fails: which posts
// open, which wait for a key and which are broken, the threads (a reply to a later post, to nothing, to a post that cannot be read here), the pages and cursors,
// one card, the replies of one post, the keys overwritten after use and asked for once per epoch, and that nothing a key or a seal reaches the answers.
// Usage: node keo-cxfeed-test.js
const path = require('path');
const sh = (f) => require(path.join(__dirname, '..', 'shell', f));
const kd = sh('keo-did.js'), ep = sh('keo-epoch.js'), cs = sh('keo-cxstate.js'), cl = sh('keo-cxlog.js'), EK = sh('keo-epochkeys.js'), PX = sh('keo-cxpost.js'), FD = sh('keo-cxfeed.js');
const F = require('./cxlog-fixtures.js');
const subtle = globalThis.crypto.subtle, enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = F.clone;
const HOST = 'tinylil.world', ORIGIN = 'https://tinylil.world', MIN = 60000, HOUR = 60 * MIN;
const START = Date.now() - HOUR;
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para(text)] } }, extra || {});
const textOf = (c) => c.doc.content[0].content[0].text;
const hex = (b) => Buffer.from(b).toString('hex');
// a check on what a call gives must fail by its own name when the call throws, so a throw is turned into a value that matches nothing
const safe = (fn) => { try { return fn(); } catch (e) { return { error: 'THREW: ' + e.message, postcards: [], waiting: -1, items: [] }; } };

(async () => {
  const hostKey = await F.newHostKey();
  const people = {};
  for (const [n, k] of [['O', 'inception'], ['A', 'event'], ['B', 'two'], ['C', 'inception'], ['N', 'none']]) people[n] = await F.makePerson(k);
  const { O, A, B, C, N } = people;
  const certs = {};
  for (const p of Object.values(people)) certs[p.did] = await F.cert(p, { aud: ORIGIN, now: START - 5 * MIN });
  const newHost = (name) => new F.Host({ host: HOST, origin: ORIGIN, key: hostKey, start: START, name: name });
  const take = (h, P, type, body, o) => h.take(P, certs[P.did], type, body, o);
  const book = () => { const m = new Map(); return { pin: async (did, log) => { const kept = m.get(did), c = kd.compareLogs(kept, log); if (c.status === 'new' || c.status === 'extended') m.set(did, log); return c.status === 'shorter' ? { status: 'shorter', kept } : c; } }; };
  const readHost = async (h, name, o) => cl.read(Object.assign({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, name: name || 'garden', get: h.get(), pin: book().pin }, o || {}));
  const sealTo = (list) => list.map((d) => { const p = Object.values(people).find((q) => q.did === d); return { did: d, encryption: p.state.encryption }; });
  const randomKey = () => crypto.getRandomValues(new Uint8Array(32));

  const S = {};
  // ------------------------------------------------------------------------------------------------------------------------------------------------
  await section('a private constellation with a life: three key changes, readable posts, replies, hostile posts, and entries that do not count', async () => {
    const h = newHost(); S.h = h;
    await take(h, O, 'genesis', { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did });
    const cx = h.cx; S.cx = cx;
    const st = await cs.replay(HOST, h.entries.map((e) => ({ id: e.receipt.event, type: e.msg.hello.type, cx: e.msg.hello.cx, who: e.msg.hello.did, body: e.msg.hello.body })));
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo(cs.plan(st.state).sealedTo) });
    const e1 = await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const ids = S.ids = {};
    const post = async (label, P, key, epoch, c, o) => {
      const body = await PX.sealPost(key, { space: cx, epoch, author: (o && o.sealAs) || P.did }, c);
      const r = await take(h, P, 'post', body, o); ids[label] = r.id; return r;
    };
    await post('p1', A, m1.key, 1, card('Hello garden', { title: 'First' }));
    await post('p2', B, m1.key, 1, card('Hello back', { replyTo: { id: ids.p1 } }));
    await post('p3', O, m1.key, 1, card('Third in the thread', { replyTo: { id: ids.p2 } }));
    await take(h, O, 'member-add', { did: C.did });
    const m2 = await ep.makeEpoch({ space: cx, epoch: 2, prev: e1.id, reason: 'add', history: false, previousKey: m1.key, recipients: sealTo([C.did]) });
    const e2 = await take(h, O, 'epoch', m2.body, { copies: m2.copies });
    await post('p4', C, m2.key, 2, card('C arrives'));
    await post('p5', A, m2.key, 2, card('Welcome C', { replyTo: { id: ids.p4 } }));
    await take(h, O, 'member-remove', { did: B.did });
    const m3 = await ep.makeEpoch({ space: cx, epoch: 3, prev: e2.id, reason: 'remove', history: false, recipients: sealTo([O.did, A.did, C.did].sort()) });
    const e3 = await take(h, O, 'epoch', m3.body, { copies: m3.copies });
    await post('p6', A, m3.key, 3, card('After B left'));
    await post('p7', O, m3.key, 3, card('A late answer to the first card', { replyTo: { id: ids.p1 } }));
    // hostile posts: each is TAKEN by the log (a member signed it, the body has the shape of a sealed post under the current key) and each is wrong inside the seal
    const ctx3 = (author) => ({ space: cx, epoch: 3, author });
    const raw = async (label, P, key, ctx, bytes) => { const r = await take(h, P, 'post', { kind: 'sealed', sealed: await ep.sealBody(key, ctx, bytes) }); ids[label] = r.id; };
    await post('h1', A, m3.key, 3, card('signed by A, sealed as O'), { sealAs: O.did });
    await raw('h2', A, randomKey(), ctx3(A.did), enc.encode(JSON.stringify(card('under a key that is not the group\'s'))));
    await raw('h3', A, m3.key, ctx3(A.did), enc.encode('just some words, not a card'));
    await raw('h4', A, m3.key, ctx3(A.did), enc.encode(JSON.stringify({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [para('look'), { type: 'image', attrs: { src: 'https://x.test/a.png' } }] } })));
    await post('h5', O, m3.key, 3, card('I answer a post that is not in this log', { replyTo: { id: 'z'.repeat(43) } }));
    // a reply to a post that comes LATER: the later post's statement is made first, so its id is known before it is received
    const yBody = await PX.sealPost(m3.key, { space: cx, epoch: 3, author: C.did }, card('I come after the one that answers me'));
    const yStatement = await h.statement(C, certs[C.did], 'post', yBody);
    ids.Y = await F.helloHash(yStatement.msg.hello);
    await post('X', O, m3.key, 3, card('I answer a post that has not been made yet', { replyTo: { id: ids.Y } }));
    await h.receive(yStatement);
    await post('p8', C, m3.key, 3, card('I answer a post that cannot be opened', { replyTo: { id: ids.h1 } }));
    // entries that do not count: each takes its number and has no effect
    const dBody = await PX.sealPost(m3.key, { space: cx, epoch: 3, author: N.did }, card('a stranger'));
    ids.d1 = (await take(h, N, 'post', dBody)).id;                                                  // not a member
    const old = await PX.sealPost(m2.key, { space: cx, epoch: 2, author: A.did }, card('under the old key'));
    ids.d2 = (await take(h, A, 'post', old)).id;                                                    // sealed under another key than the current one
    ids.d3 = (await take(h, A, 'post', await PX.sealPost(m3.key, { space: cx, epoch: 3, author: A.did }, card('for another host')), { aud: 'https://other.example' })).id;
    ids.d4 = (await h.receive(await F.statement(A, certs[A.did], { purpose: 'keo-cx-event', aud: ORIGIN, cx, type: 'post', body: await PX.sealPost(m3.key, { space: cx, epoch: 3, author: A.did }, card('A signs, and the statement says O')), did: O.did }, { time: h.clock }))).id;
    S.keys = { 1: m1.key, 2: m2.key, 3: m3.key };
    S.order = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'h1', 'h2', 'h3', 'h4', 'h5', 'X', 'Y', 'p8'];
    const got = await readHost(h);
    ok('(setup) the whole log is read to the end by the real reader', got.ok === true, got);
    S.reader = got.reader;
  });

  await section('the reader keeps the posts that were taken, and what it keeps of each', async () => {
    const r = S.reader, h = S.h, ids = S.ids, posts = r.posts();
    ok('15 posts are kept, in the host\'s order, and not one of the four entries that did not count', posts.length === 15 && eq(posts.map((p) => p.id), S.order.map((k) => ids[k])) && S.order.every((k) => !['d1', 'd2', 'd3', 'd4'].includes(k)), posts.map((p) => p.id));
    ok('the four that did not count are in the log, disputed, and nowhere in the kept posts', r.info().disputed.length === 4 && ['d1', 'd2', 'd3', 'd4'].every((k) => !posts.some((p) => p.id === ids[k])), r.info().disputed);
    ok('the reasons the four were refused are the rule\'s and the statement\'s own words', /Only a member may post/.test(r.info().disputed[0].error) && /another key/.test(r.info().disputed[1].error) && /another host/.test(r.info().disputed[2].error) && /another identity/.test(r.info().disputed[3].error), r.info().disputed);
    const entryOf = (id) => h.entries.find((e) => e.receipt.event === id);
    ok('each kept post has its id and its number from the host\'s receipt, and the time the host gave', posts.every((p) => { const e = entryOf(p.id); return e && p.seq === e.receipt.seq && p.receivedAt === e.receipt.receivedAt; }));
    ok('its author is the DID of the statement that checked out (a post signed by A and sealed as O is A\'s)', posts.every((p) => p.author === entryOf(p.id).msg.hello.did) && posts.find((p) => p.id === ids.h1).author === A.did && posts.find((p) => p.id === ids.p2).author === B.did && posts.find((p) => p.id === ids.p4).author === C.did);
    ok('its epoch is the key it was sealed under', eq(posts.map((p) => p.epoch), [1, 1, 1, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), posts.map((p) => p.epoch));
    ok('its sealed body is the host\'s, with exactly the five members of a sealed body', posts.every((p) => eq(p.sealed, entryOf(p.id).msg.hello.body.sealed) && eq(Object.keys(p.sealed).sort(), ['ct', 'epoch', 'salt', 'suite', 'v'])));
    ok('what is handed out is fresh every time: changing it changes nothing inside', (() => { const a = r.posts(); a[0].sealed.ct = 'x'; a[0].author = 'x'; a.length = 0; const b = r.posts(); return b.length === 15 && b[0].author === A.did && b[0].sealed.ct !== 'x'; })());
    {
      const live = clone(h.entries), rd = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 }), x = await rd.add(live, clone(h.bundles));
      live.find((e) => e.receipt.event === S.ids.p3).msg.hello.body.sealed.ct = 'tampered';
      ok('and it is not the object the host sent (a change made to the entries after reading changes nothing kept)', x.ok && rd.posts().length === 15 && rd.posts().every((p) => p.sealed.ct !== 'tampered'));
    }
    ok('nothing was dropped', r.postsDropped === 0);
  });

  await section('what the reader does not keep, and its bound', async () => {
    const h = S.h;
    // a plain constellation: a text post is only counted
    const hp = newHost('plain-one');
    await take(hp, O, 'genesis', { name: 'plain-one', host: HOST, policy: { join: 'open' } });
    await take(hp, A, 'member-join', {});
    await take(hp, A, 'post', { kind: 'text', text: 'hello' });
    const gp = await readHost(hp, 'plain-one');
    ok('a plain text post of a constellation that is not private is counted and is not kept, as a card or as a sealed post', gp.ok && gp.reader.info().seq === 3 && gp.reader.posts().length === 0 && gp.reader.postsDropped === 0 && gp.reader.cards().length === 0 && gp.reader.textPosts === 1, gp.ok ? gp.reader.posts() : gp);
    // a bound
    const all = S.reader.posts(), last3 = all.slice(-3).reduce((n, p) => n + p.sealed.ct.length, 0);
    const small = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, maxPostBytes: last3, pin: book().pin });
    await small.add(clone(h.entries), clone(h.bundles));
    ok('with room for the sealed text of three posts, the three newest are held, in order, and twelve older ones are counted as let go', eq(small.posts().map((p) => p.id), all.slice(-3).map((p) => p.id)) && small.postsDropped === 12, [small.posts().length, small.postsDropped]);
    ok('the log itself was still read in full: the same number, the same chain head, the same people', small.seq === S.reader.seq && small.head === S.reader.head && eq(small.info().members, S.reader.info().members));
    const one = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, maxPostBytes: 1, pin: book().pin });
    await one.add(clone(h.entries), clone(h.bundles));
    ok('even a bound too small for any post keeps the newest one (a reader never holds none of a log that has some)', one.posts().length === 1 && one.posts()[0].id === all[all.length - 1].id && one.postsDropped === 14);
    ok('the library\'s own bound is a whole number of megabytes, far above a post', cl.MAX_POST_BYTES >= 1024 * 1024 && cl.MAX_POST_BYTES % (1024 * 1024) === 0 && cl.MAX_POST_BYTES > 100 * PX.MAX_POST_BYTES);
    // the host showing the same posts under a changed author field cannot make a post another person's
    const tampered = clone(h.entries); const k = tampered.findIndex((e) => e.receipt.event === S.ids.p1); tampered[k].msg.hello.did = O.did;
    const rt = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, pin: book().pin });
    const res = await rt.add(tampered, clone(h.bundles));
    ok('an entry whose statement was changed after the host signed its receipt is a FAULT, not a post by somebody else (the reader stops there)', res.ok === false && /different event/.test(res.error) && rt.posts().length === 0, res);
  });

  // ------------------------------------------------------------------------------------------------------------------------------------------------
  // three devices: A holds every key, C came later (epochs 2 and 3), Z holds none
  const keysFor = async (P, which) => {
    const store = EK.create({ backend: EK.memoryBackend(), key: await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), did: P.did });
    for (const n of which) await store.put(S.cx, n, S.keys[n]);
    const asked = [], returned = [];
    return { get: async (space, n) => { asked.push(n); const k = await store.get(space, n); if (k) returned.push(k); return k; }, asked, returned };
  };
  const gatherFor = async (P, which, reader) => { const keys = await keysFor(P, which); const res = await FD.gather({ reader: reader || S.reader, keys, post: PX }); return { res, keys }; };
  const tops = (res) => FD.threads(res).top.map((it) => it.id);
  const label = (res, list) => list.map((id) => Object.keys(S.ids).find((k) => S.ids[k] === id));

  await section('a device that holds every key: what opens, what is broken, the threads', async () => {
    const { res, keys } = await gatherFor(A, [1, 2, 3]), ids = S.ids;
    const by = (k) => res.items.find((i) => i.id === ids[k]);
    ok('fifteen items in the host\'s order, eleven open and four broken, none waiting', res.sealed === true && res.items.length === 15 && res.items.filter((i) => i.state === 'open').length === 11 && res.broken === 4 && res.waiting === 0 && res.dropped === 0, res.items.map((i) => i.state));
    ok('each open post is the card its author wrote (title, words), rebuilt', textOf(by('p1').card) === 'Hello garden' && by('p1').card.title === 'First' && textOf(by('p6').card) === 'After B left' && by('p2').card.replyTo.id === ids.p1);
    ok('a post under the first key opens with the first key and one under the third with the third, though the person holds all three', by('p3').state === 'open' && by('p7').state === 'open');
    ok('a post sealed under another person\'s name is broken: it was not sealed as the one who signed it', by('h1').state === 'broken' && /could not be opened/.test(by('h1').why));
    ok('a post sealed under a key that is not the group\'s is broken in the same words', by('h2').state === 'broken' && by('h2').why === by('h1').why);
    ok('a post that opens to words and not to a card is broken, in the card rules\' words', by('h3').state === 'broken' && /not a card/.test(by('h3').why), by('h3'));
    ok('a post that holds a picture is broken, naming it', by('h4').state === 'broken' && /cannot hold a picture/.test(by('h4').why), by('h4'));
    ok('a broken post is not a thrown error and has no card', res.items.filter((i) => i.state === 'broken').every((i) => !('card' in i) && typeof i.why === 'string' && i.why));
    ok('the time of each post is the host\'s receipt time, in milliseconds', by('p1').at === Date.parse(S.h.entries.find((e) => e.receipt.event === ids.p1).receipt.receivedAt) && Number.isFinite(by('p1').at));
    const th = FD.threads(res);
    ok('the readable posts that answer nothing readable and earlier are the top of the feed, newest first: the late one, the answer to a later post, the answer to nothing, then three plain ones, and the one that answers a post that cannot be opened (that post is not here to be answered)', eq(label(res, th.top.map((i) => i.id)), ['p8', 'Y', 'X', 'h5', 'p6', 'p4', 'p1']), label(res, th.top.map((i) => i.id)));
    ok('the answers to the first card are the two that name it, oldest first, even from another key change (p7 is of the third key, p1 of the first)', eq(label(res, th.kids[ids.p1].map((i) => i.id)), ['p2', 'p7']) && eq(label(res, th.kids[ids.p2].map((i) => i.id)), ['p3']) && eq(label(res, th.kids[ids.p4].map((i) => i.id)), ['p5']));
    ok('a post that names one that comes LATER in the log is not an answer to it: it is listed on its own, and the later one has no replies', !th.kids[ids.Y] && th.top.some((i) => i.id === ids.X));
    ok('a post that answers one that cannot be opened is listed on its own, and the broken post has no replies', th.top.some((i) => i.id === ids.p8) && !th.kids[ids.h1]);
    ok('a post that names nothing in the log is listed on its own (it cannot be made to vanish by pointing it at nothing)', th.top.some((i) => i.id === ids.h5));
    ok('every key was asked for once per epoch of a post, and in no other', eq(keys.asked.slice().sort(), [1, 2, 3]), keys.asked);
    ok('every key handed over was overwritten after use', keys.returned.length === 3 && keys.returned.every((k) => k.every((b) => b === 0)));
  });

  await section('a device that came later: two keys, the first posts wait, and that is not a failure', async () => {
    const { res, keys } = await gatherFor(C, [2, 3]), ids = S.ids;
    const by = (k) => res.items.find((i) => i.id === ids[k]);
    ok('the three posts under the first key wait; the others are as for the first device; nothing threw', res.waiting === 3 && res.broken === 4 && res.items.filter((i) => i.state === 'open').length === 8 && ['p1', 'p2', 'p3'].every((k) => by(k).state === 'wait'), res.items.map((i) => i.state));
    ok('a post that waits has no card and no sentence of its own (the feed says it once), and is not "broken"', ['p1', 'p2', 'p3'].every((k) => !('card' in by(k)) && by(k).why === null));
    const th = FD.threads(res);
    ok('an answer to a post that cannot be read here (p7 answers p1) is listed on its own: the top is the newer ones and that answer', eq(label(res, th.top.map((i) => i.id)), ['p8', 'Y', 'X', 'h5', 'p7', 'p6', 'p4']), label(res, th.top.map((i) => i.id)));
    ok('the key the device does not hold was asked for (and found absent), once', eq(keys.asked.slice().sort(), [1, 2, 3]) && keys.returned.length === 2);
    ok('the note says how many wait and what to do, in words, and counts the broken ones', /3 posts are under a key this device does not hold/.test(FD.noteOf(res)) && /Approve/.test(FD.noteOf(res)) && /4 posts were left out/.test(FD.noteOf(res)), FD.noteOf(res));
  });

  await section('a device with no keys, and a store that fails', async () => {
    const { res } = await gatherFor(N, []);
    ok('nothing opens: fifteen wait, none are broken, and the feed has no posts', res.waiting === 15 && res.broken === 0 && res.items.every((i) => i.state === 'wait') && FD.feedPage(res, PX, {}).postcards.length === 0);
    ok('the note is the same words, with the count', /15 posts are under a key/.test(FD.noteOf(res)) && FD.feedPage(res, PX, {}).text === FD.noteOf(res));
    const fail = await FD.gather({ reader: S.reader, keys: { get: async () => { throw new Error('the disk fell'); } }, post: PX }).catch((e) => ({ waiting: -1, items: [], threw: e.message }));
    ok('a store that cannot be read is a wait with its own sentence, not a throw', fail.waiting === 15 && fail.items.every((i) => i.state === 'wait' && i.why === FD.WORDS.keyless));
    const wrong = await FD.gather({ reader: S.reader, keys: { get: async () => randomKey() }, post: PX });
    ok('a held key that is the wrong key for every epoch makes every post broken, not a throw (a device is never made to fail by a bad key)', wrong.broken === 15 && wrong.waiting === 0 && wrong.items.every((i) => i.state === 'broken' && i.why === FD.WORDS.damaged));
    const shape = await FD.gather({ reader: { info: () => ({ name: 'x', cx: S.cx, policy: { join: 'open' } }), posts: () => [], cards: () => [], cardsDropped: 0, textPosts: 0 }, keys: {}, post: PX });
    ok('a constellation that is not private and holds no card has no items, and nothing to say', shape.sealed === false && shape.items.length === 0 && FD.feedPage(shape, PX, {}).postcards.length === 0 && FD.feedPage(shape, PX, {}).text === '' && /no such post/.test(FD.cardOf(shape, PX, S.ids.p1).error));
  });

  // ------------------------------------------------------------------------------------------------------------------------------------------------
  await section('public postcards: kept by the reader in a list of their own, read with no key, threaded, and never taken on trust', async () => {
    const hp = newHost('pub-one');
    await take(hp, O, 'genesis', { name: 'pub-one', host: HOST, policy: { join: 'open' } });
    await take(hp, A, 'member-join', {}); await take(hp, B, 'member-join', {});
    const ids = {}, put = async (label, P, body) => { const r = await take(hp, P, 'post', body); ids[label] = r.id; return r; };
    await put('c1', A, { kind: 'card', card: card('Hello public', { title: 'First' }) });
    await put('c2', B, { kind: 'card', card: card('Hello back', { replyTo: { id: ids.c1 } }) });
    await put('t1', A, { kind: 'text', text: 'an old plain text post' });
    await put('c3', A, { kind: 'card', card: card('Answering nothing in this log', { replyTo: { id: 'z'.repeat(43) } }) });
    // entries that do not count: each takes its number and has no effect
    await put('d1', N, { kind: 'card', card: card('a stranger') });                                                                  // not a member
    await put('d2', A, { kind: 'card', card: card('') });                                                                            // a card with no words
    await put('d3', A, { kind: 'card', card: card('with a picture', { doc: { type: 'doc', content: [para('look'), { type: 'image', attrs: { src: 'https://x.test/a.png' } }] } }) });
    await put('d4', A, { kind: 'card', card: card('x'.repeat(19000), { doc: { type: 'doc', content: [para('x'.repeat(19000)), para('y'.repeat(19000))] } }) });   // over the host's size
    const g = await readHost(hp, 'pub-one');
    ok('(setup) the whole public log is read to the end by the real reader', g.ok === true && g.reader.info().seq === 3 + 7 + 1, g.ok ? g.reader.info().seq : g);
    const r = g.reader, kept = r.cards();
    ok('the three cards that counted are kept, oldest first, with the author of the checked statement and the host\'s time', eq(kept.map((c) => c.id), [ids.c1, ids.c2, ids.c3]) && kept[0].author === A.did && kept[1].author === B.did && kept.every((c) => typeof c.seq === 'number' && !isNaN(Date.parse(c.receivedAt))), kept.map((c) => c.id));
    ok('the cards are the cards that were posted', kept[0].card.title === 'First' && textOf(kept[0].card) === 'Hello public' && kept[1].card.replyTo.id === ids.c1);
    ok('the text post is counted and not kept; the four that did not count are disputed and kept nowhere', r.textPosts === 1 && r.posts().length === 0 && r.info().disputed.length === 4 && ['d1', 'd2', 'd3', 'd4'].every((k) => !kept.some((c) => c.id === ids[k])), r.info().disputed);
    ok('they were refused in the rule\'s own words', /Only a member may post/.test(r.info().disputed[0].error) && /text that is not valid/.test(r.info().disputed[1].error) && /picture/.test(r.info().disputed[2].error) && /too long/.test(r.info().disputed[3].error), r.info().disputed);
    ok('what is handed out is fresh every time: changing it changes nothing inside', (() => { const a = r.cards(); a[0].card.title = 'changed'; a[0].author = 'x'; a.length = 0; const b = r.cards(); return b.length === 3 && b[0].card.title === 'First' && b[0].author === A.did; })());
    const small = (await readHost(hp, 'pub-one', { maxPostBytes: 1 })).reader;
    ok('with a bound too small for any card the newest one is held and the two older are counted as let go; the log is still read in full', eq(small.cards().map((c) => c.id), [ids.c3]) && small.cardsDropped === 2 && small.seq === r.seq && small.head === r.head);
    ok('a sealed constellation\'s posts do not drop public cards and the other way round (the counters are separate)', r.postsDropped === 0 && r.cardsDropped === 0);
    {
      const live = clone(hp.entries), rd = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32 }), x = await rd.add(live, clone(hp.bundles));
      live.find((e) => e.receipt.event === ids.c1).msg.hello.body.card.title = 'tampered';
      ok('and a kept card is not the object the host sent (a change made to the entries after reading changes nothing kept)', x.ok && rd.cards().length === 3 && rd.cards().every((c) => c.card.title !== 'tampered') && rd.cards()[0].card.title === 'First');
    }
    // what the feed layer makes of it
    let asked = 0;
    const res = await FD.gather({ reader: r, keys: { get: async () => { asked++; return randomKey(); } }, post: PX });
    ok('a public constellation is read with no key: nothing was asked of the store', asked === 0 && res.sealed === false);
    ok('all three are open, none waits or is broken, and the epoch is none', res.items.length === 3 && res.items.every((i) => i.state === 'open' && i.epoch === null) && res.waiting === 0 && res.broken === 0 && res.dropped === 0 && res.texts === 1);
    const th = FD.threads(res);
    ok('the reply to a readable earlier card is its child; the card that answers nothing in the log is on top, newest first', eq(th.top.map((i) => i.id), [ids.c3, ids.c1]) && eq((th.kids[ids.c1] || []).map((i) => i.id), [ids.c2]));
    const page = safe(() => FD.feedPage(res, PX, {}));
    ok('the feed page: two posts, the number of replies, the envelope with the author, the name and the title, nothing of a key', page.postcards.length === 2 && page.postcards[1].objId === ids.c1 && page.postcards[1].replies === 1 && page.postcards[1].envelope.did === A.did && page.postcards[1].envelope.constellation === 'pub-one' && page.postcards[1].envelope.state.title === 'First' && page.cursor === null, page);
    ok('the note says how many plain text posts are not shown', /1 post here is plain text/.test(page.text) && page.text === FD.noteOf(res));
    ok('one card, whole, with its reply count; and the replies of a post', safe(() => FD.cardOf(res, PX, ids.c1)).postcard.replies === 1 && safe(() => FD.repliesPage(res, PX, ids.c1, {})).postcards.map((p) => p.objId).join() === ids.c2);
    ok('the answers hold no key, no sealed body and no constellation id', !JSON.stringify(page).includes(r.cx) && !/"(ct|salt|sealed)"/.test(JSON.stringify(page)));
    // what the screen is told about the constellation itself: counts and yes/no only
    const resA = await FD.gather({ reader: r, keys: {}, post: PX, viewer: A.did }), resN = await FD.gather({ reader: r, keys: {}, post: PX, viewer: N.did }), resNone = await FD.gather({ reader: r, keys: {}, post: PX });
    const firstAt = hp.entries[0].receipt.receivedAt;
    ok('the space summary of a public constellation: not private, three people (the owner and two joined), open to join, created at the host\'s time for the first entry', resA.space.isPrivate === false && resA.space.members === 3 && resA.space.join === 'open' && resA.space.created === firstAt && eq(Object.keys(resA.space).sort(), ['about', 'created', 'isPrivate', 'join', 'manage', 'member', 'members', 'room']) && resA.space.about === '', resA.space);
    {
      // manage: the owner and an admin yes, an ordinary member, a stranger and nobody asked no; room: only for a constellation whose genesis names a parent. Only yes or no, never a DID.
      await take(hp, O, 'member-add', { did: N.did, role: 'admin' });
      const g2 = (await readHost(hp, 'pub-one')).reader;
      const sp = async (viewer) => (await FD.gather({ reader: g2, keys: {}, post: PX, viewer })).space;
      const [sO, sA, sN] = [await sp(O.did), await sp(A.did), await sp(N.did)], sNone = await sp(undefined);
      ok('manage is yes for the owner and for an admin, no for an ordinary member and for nobody asked', sO.manage === true && sN.manage === true && sA.manage === false && sNone.manage === false, [sO, sA, sN, sNone]);
      ok('a person who is not in the constellation at all is not a manager', (await sp(B.did)).manage === false && (await sp('did:key:zNotThere')).manage === false);
      ok('a constellation that names no parent is not a room', sO.room === false && sA.room === false && !JSON.stringify([sO, sA, sN]).includes('did:'));
      const rm = newHost('pub-room');
      await take(rm, O, 'genesis', { name: 'pub-room', host: HOST, policy: { join: 'open' }, parent: 'pub-one' });
      const sr = (await FD.gather({ reader: (await readHost(rm, 'pub-room')).reader, keys: {}, post: PX, viewer: O.did })).space;
      ok('a room says it is a room, and its owner still manages it', sr.room === true && sr.manage === true, sr);
    }
    ok('it says whether the viewer is a member: a member yes, a stranger no, nobody asked no (never a DID: only a yes or no)', resA.space.member === true && resN.space.member === false && resNone.space.member === false && !JSON.stringify(resA.space).includes('did:'), [resA.space, resN.space, resNone.space]);
    ok('the feed page carries a copy of it, so changing the page changes nothing held', (() => { const pg = FD.feedPage(resA, PX, {}); pg.space.member = false; return eq(FD.feedPage(resA, PX, {}).space, resA.space) && resA.space.member === true; })());
    {
      const inv = newHost('pub-inv');
      await take(inv, O, 'genesis', { name: 'pub-inv', host: HOST, policy: { join: 'invite' } });
      const ri = (await readHost(inv, 'pub-inv')).reader, si = (await FD.gather({ reader: ri, keys: {}, post: PX, viewer: N.did })).space;
      ok('an invitation-only constellation says so (join invite), with the owner as its one person and the viewer not in', si.join === 'invite' && si.members === 1 && si.member === false, si);
    }
    // a card the reader holds that the checker refuses (a reader that went wrong, or a rule that changed): broken, counted, left out, never thrown
    const bad = { info: () => r.info(), cards: () => r.cards().concat([{ id: 'Q'.repeat(43), seq: 99, author: A.did, receivedAt: new Date(START).toISOString(), card: { v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [{ type: 'paragraph' }] } } }]), cardsDropped: 2, textPosts: 0 };
    const rb = await FD.gather({ reader: bad, keys: {}, post: PX });
    ok('a held card the checker refuses is broken with its sentence, counted and left out of the feed, and the dropped count is told', rb.broken === 1 && rb.items[3].state === 'broken' && /some words/.test(rb.items[3].why) && FD.feedPage(rb, PX, {}).postcards.length === 2 && /left out/.test(FD.noteOf(rb)) && /2 older posts are not shown/.test(FD.noteOf(rb)), FD.noteOf(rb));
    ok('and that post asked for by its id says why', /some words/.test(FD.cardOf(rb, PX, 'Q'.repeat(43)).error));
  });

  await section('the answers the lounge gets: envelopes, pages and cursors, one card, the replies of one post', async () => {
    const { res } = await gatherFor(A, [1, 2, 3]), ids = S.ids;
    const page1 = FD.feedPage(res, PX, {});
    ok('the feed\'s first page is the seven top posts, newest first, and says nothing is left', eq(label(res, page1.postcards.map((p) => p.objId)), ['p8', 'Y', 'X', 'h5', 'p6', 'p4', 'p1']) && page1.cursor === null && /4 posts were left out/.test(page1.text), page1);
    const row = page1.postcards.find((p) => p.objId === ids.p1);
    ok('a row is the id, the number of direct replies, the reactions and the envelope for drawing', eq(Object.keys(row).sort(), ['envelope', 'objId', 'reactions', 'replies']) && row.replies === 2 && page1.postcards.find((p) => p.objId === ids.p4).replies === 1 && page1.postcards.find((p) => p.objId === ids.p6).replies === 0);
    const env = row.envelope;
    ok('the envelope is the one keo-cxpost.js makes for drawing: id, author, host\'s time, constellation\'s name, the document and the title', env.objId === ids.p1 && env.did === A.did && env.type === 'postcard' && env.created === S.h.entries.find((e) => e.receipt.event === ids.p1).receipt.receivedAt && env.constellation === 'garden' && env.state.title === 'First' && env.record.payload.doc.content[0].content[0].text === 'Hello garden', env);
    ok('an answer carries what it answers', FD.cardOf(res, PX, ids.p2).postcard.envelope.replyTo.objId === ids.p1);
    const wire = JSON.stringify([page1, FD.cardOf(res, PX, ids.p3), FD.repliesPage(res, PX, ids.p1, {})]);
    ok('nothing a key or a seal is in any answer: no key bytes, no sealed member, no constellation id, no salt', !wire.includes(S.cx) && !/"(ct|salt|suite|sealed|key|copies)"/.test(wire) && Object.values(S.keys).every((k) => !wire.includes(hex(k)) && !wire.includes(kd.b64u(k))), wire.slice(0, 200));
    ok('the answers are plain data: a round trip through JSON changes nothing', eq(JSON.parse(wire), JSON.parse(JSON.stringify(JSON.parse(wire)))) && wire.length > 1000);
    // pages
    const walk = (limit) => { const seen = []; let cursor; let guard = 0; do { const p = FD.feedPage(res, PX, { limit, cursor }); if (p.error) return { error: p.error }; seen.push(...p.postcards.map((x) => x.objId)); cursor = p.cursor || undefined; } while (cursor && ++guard < 20); return seen; };
    ok('pages of two come to the same seven, newest first, each once', eq(walk(2), page1.postcards.map((p) => p.objId)) && eq(walk(1), page1.postcards.map((p) => p.objId)) && eq(walk(5), page1.postcards.map((p) => p.objId)));
    const p2 = FD.feedPage(res, PX, { limit: 2 });
    ok('the cursor of a page is the number of its last post, as text, and the next page begins after it', p2.cursor === String(S.reader.posts().find((p) => p.id === ids.Y).seq) && FD.feedPage(res, PX, { limit: 2, cursor: p2.cursor }).postcards[0].objId === ids.X);
    ok('a cursor may be given as a number too', FD.feedPage(res, PX, { limit: 2, cursor: Number(p2.cursor) }).postcards[0].objId === ids.X);
    ok('a cursor that is not a place is refused in words, and so are 0, a negative, a fraction and text', ['abc', '0', 0, -3, 1.5, '1e3', {}, [], '99999999999999'].every((c) => /not a place/.test(FD.feedPage(res, PX, { cursor: c }).error || '')), ['abc', '0', 0, -3, 1.5, '1e3', {}, [], '99999999999999'].map((c) => FD.feedPage(res, PX, { cursor: c }).error));
    ok('a limit that is not sensible is the default, and a big one is cut to the most a page may be', FD.feedPage(res, PX, { limit: 0 }).postcards.length === 7 && FD.feedPage(res, PX, { limit: -4 }).postcards.length === 7 && FD.feedPage(res, PX, { limit: 'x' }).postcards.length === 7 && FD.feedPage(res, PX, { limit: 1e9 }).postcards.length === 7 && FD.MAX_PAGE === 50 && FD.DEFAULT_PAGE === 20);
    // a long feed: the most a page may hold is cut, whatever is asked
    {
      const items = []; for (let i = 1; i <= 120; i++) items.push({ id: kd.b64u(new Uint8Array(32).fill(i % 250)).slice(0, 42) + String.fromCharCode(97 + (i % 26)), seq: i + 10, author: A.did, at: Date.now(), epoch: 1, state: 'open', card: card('post number ' + i) });
      items.forEach((it, i) => { it.id = (i < 26 ? 'a' : i < 52 ? 'b' : i < 78 ? 'c' : i < 104 ? 'd' : 'e').repeat(40) + String(1000 + i).slice(1); });
      const long = { name: 'garden', sealed: true, items, dropped: 0, waiting: 0, broken: 0 };
      ok('with 120 posts a page holds at most fifty, and twenty when it is not said, and what is said when it is sensible', FD.feedPage(long, PX, { limit: 1e9 }).postcards.length === 50 && FD.feedPage(long, PX, {}).postcards.length === 20 && FD.feedPage(long, PX, { limit: 30 }).postcards.length === 30 && FD.feedPage(long, PX, { limit: 3 }).postcards.length === 3);
      let n = 0, cursor, pages = 0; do { const p = FD.feedPage(long, PX, { limit: 50, cursor }); n += p.postcards.length; cursor = p.cursor || undefined; pages++; } while (cursor && pages < 10);
      ok('and the pages of fifty cover all 120 posts, in three pages', n === 120 && pages === 3);
    }
    // one card
    const one = FD.cardOf(res, PX, ids.p3);
    ok('one card is its row (a post that is itself an answer can be asked for by id)', one.postcard && one.postcard.objId === ids.p3 && one.postcard.replies === 0 && one.postcard.envelope.replyTo.objId === ids.p2);
    ok('a post that is broken gives its words, not a card', FD.cardOf(res, PX, ids.h4).error === res.items.find((i) => i.id === ids.h4).why && /picture/.test(FD.cardOf(res, PX, ids.h4).error));
    ok('an id that is not an id, and one that is not in the log, are told apart', /not the id of a post/.test(FD.cardOf(res, PX, 'nope').error) && /not the id of a post/.test(FD.cardOf(res, PX, 12).error) && /no such post/.test(FD.cardOf(res, PX, 'q'.repeat(43)).error) && /not the id of a post/.test(FD.cardOf(res, PX, undefined).error));
    ok('an entry that did not count is not a post: asking for it is "no such post"', ['d1', 'd2', 'd3', 'd4'].every((k) => /no such post/.test(FD.cardOf(res, PX, ids[k]).error)));
    // replies
    const rp = FD.repliesPage(res, PX, ids.p1, {});
    ok('the replies of a post are its direct answers, oldest first', eq(label(res, rp.postcards.map((p) => p.objId)), ['p2', 'p7']) && rp.cursor === null && rp.postcards[0].replies === 1);
    const r1 = FD.repliesPage(res, PX, ids.p1, { limit: 1 }), r1b = safe(() => FD.repliesPage(res, PX, ids.p1, { limit: 1, cursor: r1.cursor }));
    ok('with a limit of one the first page is the oldest answer and its cursor leads to the next', r1.postcards.length === 1 && r1.postcards[0].objId === ids.p2 && r1.cursor === String(S.reader.posts().find((p) => p.id === ids.p2).seq) && (r1b.postcards[0] || {}).objId === ids.p7 && r1b.cursor === null);
    ok('a post nobody answered has an empty list of replies, not an error', eq(FD.repliesPage(res, PX, ids.p6, {}).postcards, []) && FD.repliesPage(res, PX, ids.p6, {}).cursor === null);
    ok('replies of a post that is not there, or not an id, or broken, or with a bad cursor, are refused in words', /no post of that id/.test(FD.repliesPage(res, PX, 'q'.repeat(43), {}).error) && /not the id of a post/.test(FD.repliesPage(res, PX, 'x', {}).error) && /no post of that id that can be read/.test(FD.repliesPage(res, PX, ids.h1, {}).error) && /not a place/.test(FD.repliesPage(res, PX, ids.p1, { cursor: 'zz' }).error));
    ok('the replies of a post the device cannot read are refused (it cannot tell which are replies to it)', /no post of that id that can be read/.test(FD.repliesPage((await gatherFor(C, [2, 3])).res, PX, ids.p1, {}).error));
    const cRes = (await gatherFor(C, [2, 3])).res, cWait = safe(() => FD.cardOf(cRes, PX, ids.p1));
    ok('a post under a key the device does not hold says so and points at Approve', /does not hold/.test(cWait.error) && /Approve/.test(cWait.error), cWait);
    ok('and a device with no keys whose store fails says the keys could not be read', FD.cardOf(await FD.gather({ reader: S.reader, keys: { get: async () => { throw new Error('x'); } }, post: PX }), PX, ids.p1).error === FD.WORDS.keyless);
    // a feed with posts left out because of the memory bound says so
    const small = cl.createReader({ host: HOST, origin: ORIGIN, hostKey: hostKey.publicZ32, maxPostBytes: 1, pin: book().pin });
    await small.add(clone(S.h.entries), clone(S.h.bundles));
    const sres = await FD.gather({ reader: small, keys: await keysFor(A, [1, 2, 3]), post: PX });
    const sp = FD.feedPage(sres, PX, {});
    ok('a reader that let older posts go says how many, and the feed is what it still holds', sres.dropped === 14 && sp.postcards.length === 1 && sp.postcards[0].objId === ids.p8 && /14 older posts are not shown/.test(sp.text), sp);
  });

  await section('a room\'s chat, read flat: every readable post in order, replies as rows of their own, newest page first by cursor, "mine" from the signed author', async () => {
    const ids = S.ids, keys = await keysFor(A, [1, 2, 3]);
    const res = await FD.gather({ reader: S.reader, keys, post: PX, viewer: A.did });
    const full = FD.chatPage(res, PX, {});
    ok('the rows are the eleven readable posts, replies included, oldest first (the order the log numbered them), and nothing is older', eq(label(res, full.postcards.map((p) => p.objId)), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'h5', 'X', 'Y', 'p8']) && full.cursor === null, label(res, full.postcards.map((p) => p.objId)));
    ok('a row is the id, the replies, the reactions, whether it is mine and the envelope, and nothing else', full.postcards.every((p) => eq(Object.keys(p).sort(), ['envelope', 'mine', 'objId', 'reactions', 'replies'])), Object.keys(full.postcards[0]));
    ok('mine is true for exactly the posts the viewer wrote (A wrote p1, p5 and p6), from the signed statement\'s author', eq(full.postcards.filter((p) => p.mine).map((p) => label(res, [p.objId])[0]), ['p1', 'p5', 'p6']), full.postcards.filter((p) => p.mine).length);
    ok('with no viewer, or a viewer who wrote nothing, nothing is mine', FD.chatPage(await FD.gather({ reader: S.reader, keys: await keysFor(A, [1, 2, 3]), post: PX }), PX, {}).postcards.every((p) => p.mine === false) && FD.chatPage(await FD.gather({ reader: S.reader, keys: await keysFor(A, [1, 2, 3]), post: PX, viewer: N.did }), PX, {}).postcards.every((p) => p.mine === false));
    const row = (k) => full.postcards.find((p) => p.objId === ids[k]);
    ok('an answer is a row and names the post it answers, even one that is later in the log or not in it at all', row('p2').envelope.replyTo.objId === ids.p1 && row('X').envelope.replyTo.objId === ids.Y && row('h5').envelope.replyTo.objId === 'z'.repeat(43) && !row('p1').envelope.replyTo, [row('p2').envelope.replyTo, row('h5').envelope.replyTo]);
    ok('the number of direct replies is on the row as in the feed', row('p1').replies === 2 && row('p4').replies === 1 && row('p6').replies === 0);
    ok('the broken posts are not rows, and the note says how many were left out', full.postcards.length === 11 && /4 posts were left out/.test(full.text), full.text);
    ok('the space summary is the feed\'s (private, the viewer is a member)', full.space.isPrivate === true && full.space.member === true);
    // pages
    const two = FD.chatPage(res, PX, { limit: 4 });
    ok('a page of four is the newest four, oldest first, and the cursor is the number of its oldest row', eq(label(res, two.postcards.map((p) => p.objId)), ['h5', 'X', 'Y', 'p8']) && two.cursor === String(S.reader.posts().find((p) => p.id === ids.h5).seq), [label(res, two.postcards.map((p) => p.objId)), two.cursor]);
    const walk = (limit) => { let cursor, pages = [], guard = 0; do { const p = FD.chatPage(res, PX, { limit, cursor }); if (p.error) return { error: p.error }; pages.unshift(p.postcards.map((x) => x.objId)); cursor = p.cursor || undefined; } while (cursor && ++guard < 30); return [].concat(...pages); };
    ok('pages of one, three and four walked back from the newest give the same eleven rows in order, each once', eq(walk(1), full.postcards.map((p) => p.objId)) && eq(walk(3), full.postcards.map((p) => p.objId)) && eq(walk(4), full.postcards.map((p) => p.objId)));
    ok('a cursor may be given as a number', eq(FD.chatPage(res, PX, { limit: 4, cursor: Number(two.cursor) }).postcards.map((p) => p.objId), FD.chatPage(res, PX, { limit: 4, cursor: two.cursor }).postcards.map((p) => p.objId)));
    ok('the cursor of the oldest page is null and a cursor of the first post gives nothing', FD.chatPage(res, PX, { limit: 4, cursor: FD.chatPage(res, PX, { limit: 4, cursor: two.cursor }).cursor }).cursor === null && FD.chatPage(res, PX, { cursor: String(S.reader.posts()[0].seq) }).postcards.length === 0);
    ok('a cursor that is not a place is refused in words, and so are 0, a negative, a fraction and text', ['abc', '0', 0, -3, 1.5, '1e3', {}, [], '99999999999999'].every((c) => /not a place/.test(FD.chatPage(res, PX, { cursor: c }).error || '')));
    ok('a limit that is not a whole number of 1 or more is the default of fifty, and one above the most is cut to a hundred', FD.CHAT_PAGE === 50 && FD.CHAT_MAX === 100 && [0, -1, 1.5, '5', null, undefined, NaN].every((l) => FD.chatPage(res, PX, { limit: l }).postcards.length === 11) && FD.chatPage(res, PX, { limit: 100000 }).postcards.length === 11);
    // a long chat: 130 posts, the newest hundred at most
    const many = { items: [], sealed: true, space: res.space, viewer: A.did, name: 'long', waiting: 0, broken: 0, dropped: 0 };
    for (let i = 1; i <= 130; i++) many.items.push({ id: 'L' + String(i).padStart(42, '0'), seq: i, author: i % 2 ? A.did : B.did, at: START + i * 1000, epoch: 1, state: 'open', card: card('line ' + i) });
    const m1 = FD.chatPage(many, PX, { limit: 100000 }), m2 = FD.chatPage(many, PX, { cursor: m1.cursor, limit: 100000 });
    ok('130 posts: the most one page gives is the newest hundred, and the cursor leads to the other thirty', m1.postcards.length === 100 && m1.postcards[0].objId === 'L' + String(31).padStart(42, '0') && m1.postcards[99].objId === 'L' + String(130).padStart(42, '0') && m1.cursor === '31' && m2.postcards.length === 30 && m2.cursor === null, [m1.postcards.length, m1.cursor, m2.postcards.length, m2.cursor]);
    // a device that holds fewer keys: the posts under keys it does not hold are not rows and the note says so
    const later = await FD.gather({ reader: S.reader, keys: await keysFor(C, [2, 3]), post: PX, viewer: C.did });
    const lp = FD.chatPage(later, PX, {});
    ok('a device that came later has only the posts it can open as rows, and the note says three wait for a key', label(later, lp.postcards.map((p) => p.objId)).join() === 'p4,p5,p6,p7,h5,X,Y,p8' && /3 posts are under a key this device does not hold/.test(lp.text) && eq(label(later, lp.postcards.filter((p) => p.mine).map((p) => p.objId)), ['p4', 'Y', 'p8']), label(later, lp.postcards.map((p) => p.objId)));
    ok('a device with no key at all has no rows and the note says why', FD.chatPage(await FD.gather({ reader: S.reader, keys: await keysFor(N, []), post: PX, viewer: N.did }), PX, {}).postcards.length === 0);
    const wire = JSON.stringify([full, two, lp]);
    ok('nothing a key or a seal is in an answer: no key bytes, no sealed member, no constellation id', !wire.includes(S.cx) && !/"(ct|salt|suite|sealed|key|copies)"/.test(wire) && Object.values(S.keys).every((k) => !wire.includes(hex(k))));
    ok('a row shares nothing with the next call: changing one does not change a second read', (() => { const a1 = FD.chatPage(res, PX, {}), a2 = FD.chatPage(res, PX, {}); a1.postcards[0].reactions.star = 99; a1.postcards[0].envelope.did = 'x'; return a2.postcards[0].reactions.star === 0 && a2.postcards[0].envelope.did === A.did; })());
    ok('the answer\'s `space` is a copy too: changing it does not change a second read', (() => { const a1 = FD.chatPage(res, PX, {}), a2 = FD.chatPage(res, PX, {}); const was = a2.space.members; a1.space.members = 12345; a1.space.extra = 1; const a3 = FD.chatPage(res, PX, {}); return a3.space.members === was && a3.space.extra === undefined && a1.space !== a2.space; })());
  });

  await section('the posts of a constellation read over the host\'s own routes (cl.read), by a person who was removed', async () => {
    // B was taken out at epoch 3: B holds keys 1 only. What B could read is what B can still read; nothing else opens.
    const { res } = await gatherFor(B, [1]), ids = S.ids;
    ok('a person who left holds the first key: the posts of that key open, the later ones wait, and no post is "broken" because of it', res.items.filter((i) => i.state === 'open').map((i) => i.id).join() === [ids.p1, ids.p2, ids.p3].join() && res.waiting === 12 && res.broken === 0, [res.waiting, res.broken]);
    const wire = JSON.stringify(FD.feedPage(res, PX, {}));
    ok('and what they cannot read is not in what they are handed (no later card\'s words)', !/After B left|late answer|C arrives/.test(wire));
  });

  await section('the names of the people on a page: the authors collected once each, a name put on an envelope only where there is one', async () => {
    const { res } = await gatherFor(A, [1, 2, 3]), ids = S.ids;
    const page = FD.feedPage(res, PX, { limit: 50 });
    const dids = page.postcards.map((p) => p.envelope.did), distinct = dids.filter((d, i) => dids.indexOf(d) === i);
    ok('the page has more than one post and more than one author, so the checks below mean something', page.postcards.length >= 3 && distinct.length >= 2, { posts: page.postcards.length, authors: distinct.length });
    ok('authorsOf gives each author once, in the order of the page', eq(FD.authorsOf(page), distinct));
    ok('...of one card (cardOf) and of the replies (repliesPage) as well', eq(FD.authorsOf(FD.cardOf(res, PX, ids.p1)), [FD.cardOf(res, PX, ids.p1).postcard.envelope.did]) && eq(FD.authorsOf(FD.repliesPage(res, PX, ids.p1, {})), FD.repliesPage(res, PX, ids.p1, {}).postcards.map((p) => p.envelope.did).filter((d, i, a) => a.indexOf(d) === i)));
    ok('...and nothing for an answer that is only an error', eq(FD.authorsOf({ error: 'x' }), []));
    ok('before any name is put on, no envelope has the field', page.postcards.every((p) => !('authorName' in p.envelope)));
    const who = distinct[0], named = { [who]: 'someone@tinylil.world' };
    FD.nameEnvelopes(page, named);
    ok('a post whose author has a name carries it as authorName, beside the DID that stays', page.postcards.filter((p) => p.envelope.did === who).every((p) => p.envelope.authorName === 'someone@tinylil.world'));
    ok('a post whose author has none carries no field at all (no empty text, nothing made up)', page.postcards.filter((p) => p.envelope.did !== who).every((p) => !('authorName' in p.envelope)));
    ok('the DID of every envelope is what it was', eq(page.postcards.map((p) => p.envelope.did), dids));
    ok('the next page built from the same read is not marked: the names live on the answer, not in what was read', FD.feedPage(res, PX, { limit: 50 }).postcards.every((p) => !('authorName' in p.envelope)));
    FD.nameEnvelopes(page, {});
    ok('given no names, a name put on before is taken off', page.postcards.every((p) => !('authorName' in p.envelope)));
    const one = FD.cardOf(res, PX, ids.p1); FD.nameEnvelopes(one, { [one.postcard.envelope.did]: 'x@tinylil.world' });
    ok('a single card is named the same way', one.postcard.envelope.authorName === 'x@tinylil.world');
    const rp = FD.repliesPage(res, PX, ids.p1, {}); FD.nameEnvelopes(rp, { [rp.postcards[0].envelope.did]: 'y@tinylil.world' });
    ok('and so are replies', rp.postcards[0].envelope.authorName === 'y@tinylil.world');
    const odd = { postcards: [{ envelope: { did: 'constructor' } }, { envelope: { did: '__proto__' } }, { envelope: { did: 'toString' } }] };
    FD.nameEnvelopes(odd, {});
    ok('a name table that is an ordinary object gives nobody a name through its inherited keys (an author called constructor or toString)', odd.postcards.every((p) => !('authorName' in p.envelope)), odd);
    ok('an answer with an error and no postcards is left alone', eq(FD.nameEnvelopes({ error: 'x' }, { a: 'b' }), { error: 'x' }));
  });

  // ------------------------------------------------------------------------------------------------------------------------------------------------
  // CALL ANNOUNCEMENTS: sealed posts { v: 1, kind: 'call-started' | 'call-ended' }, read apart from the cards, and who is in a call worked out from them
  await section('call announcements: kept apart from the cards, never broken or drawn, and who is in a call from each person\'s latest', async () => {
    const h = newHost('vault'), MARK = 2 * MIN;
    await take(h, O, 'genesis', { name: 'vault', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did });
    const cx = h.cx;
    const st = await cs.replay(HOST, h.entries.map((e) => ({ id: e.receipt.event, type: e.msg.hello.type, cx: e.msg.hello.cx, who: e.msg.hello.did, body: e.msg.hello.body })));
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo(cs.plan(st.state).sealedTo) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const id = {};
    const sig = async (label, P, what, o) => { h.tick(MARK); const body = await PX.sealSignal(m1.key, { space: cx, epoch: 1, author: (o && o.sealAs) || P.did }, what); id[label] = (await take(h, P, 'post', body)).id; };
    const cardPost = async (label, P, text) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealPost(m1.key, { space: cx, epoch: 1, author: P.did }, card(text)))).id; };
    await sig('a1', A, 'started');
    await cardPost('c1', B, 'a card between them');
    await sig('b1', B, 'started');
    await sig('a2', A, 'ended');
    await sig('o1', O, 'started');
    await sig('o2', O, 'started');                                                  // started twice: still one person
    await sig('x1', A, 'started', { sealAs: B.did });                               // signed by A, sealed as B: does not open
    const got = await readHost(h, 'vault');
    ok('(setup) the log with the announcements is read to the end', got.ok === true, got);
    const keys = { get: async (space, n) => (n === 1 ? new Uint8Array(m1.key) : null) };
    const res = await FD.gather({ reader: got.reader, keys, post: PX, viewer: A.did });
    const by = (k) => res.items.find((i) => i.id === id[k]);
    ok('an announcement is an item of its own state with what it says, and no card', by('a1').state === 'signal' && by('a1').signal === 'started' && !('card' in by('a1')) && by('a2').signal === 'ended' && by('b1').signal === 'started', [by('a1'), by('a2')]);
    ok('a card among them is still a card', by('c1').state === 'open' && textOf(by('c1').card) === 'a card between them');
    ok('an announcement sealed as somebody else is broken and not an announcement', by('x1').state === 'broken' && by('x1').signal === undefined, by('x1'));
    ok('announcements are not counted as broken, not as waiting and not as dropped: only the one that does not open is', res.broken === 1 && res.waiting === 0 && res.dropped === 0, [res.broken, res.waiting, res.dropped]);
    const th = FD.threads(res);
    ok('the threads and the feed hold only the card: no announcement is drawn as a post', th.top.length === 1 && th.top[0].id === id.c1 && FD.feedPage(res, PX, {}).postcards.length === 1);
    ok('the note under the feed says nothing of announcements (only of the post that did not open)', !/announce|call/i.test(FD.noteOf(res)) && /1 post was left out/.test(FD.noteOf(res)), FD.noteOf(res));
    ok('asking for an announcement as a card says it is not a postcard, and does not throw', (() => { try { return FD.cardOf(res, PX, id.a1).error; } catch (e) { return 'threw: ' + e.message; } })() === 'That post is not a postcard.');
    ok('and its replies are not a thing: there is no readable post of that id', FD.repliesPage(res, PX, id.a1, {}).error === 'There is no post of that id that can be read here.');

    const now = h.clock + MIN, TTL = 2 * HOUR;
    const c = FD.callsOf(res, now, TTL);
    ok('who is in the call: each person\'s latest announcement decides: B and O are in (A left, O twice is one person)', c.count === 2 && c.people.length === 2 && eq(c.people.map((p) => p.author).sort(), [B.did, O.did].sort()), c);
    ok('they are listed in the order they began, with the id of the latest announcement of each', c.people[0].author === B.did && c.people[0].id === id.b1 && c.people[1].author === O.did && c.people[1].id === id.o2 && c.people[0].seq < c.people[1].seq, c);
    ok('each entry holds a time in ms, the host\'s', c.people.every((p) => Number.isFinite(p.at) && p.at === by(p.author === B.did ? 'b1' : 'o2').at));
    ok('after the TTL the people are let go: announcements older than it do not count', FD.callsOf(res, h.clock + TTL + HOUR, TTL).count === 0);
    ok('only the older announcements are let go: a TTL that covers one but not the other keeps the newer', (() => { const r = FD.callsOf(res, by('o2').at + MIN, 5 * MIN); return r.count === 1 && r.people[0].author === O.did; })());
    ok('a time in the far future (the host\'s clock wrong) is not counted either', FD.callsOf(res, h.clock - 3 * TTL, TTL).count === 0);
    ok('a constellation with no announcement has nobody in a call', FD.callsOf({ items: [{ state: 'open', author: A.did, seq: 1, at: now, card: card('x') }] }, now, TTL).count === 0);
    ok('a card posted after the announcement by the same person does not end their call (only an announcement does)', (() => { const r = FD.callsOf({ items: [{ state: 'signal', signal: 'started', author: A.did, seq: 1, at: now, id: 'a' }, { state: 'open', author: A.did, seq: 2, at: now, card: card('x'), id: 'b' }] }, now, TTL); return r.count === 1 && r.people[0].id === 'a'; })());
    ok('an item with no time is not counted', FD.callsOf({ items: [{ state: 'signal', signal: 'started', author: A.did, seq: 1, at: NaN, id: 'x' }] }, now, TTL).count === 0);
    ok('the answer holds no key and no sealed body', !/"(ct|salt|suite)"/.test(JSON.stringify(c)));
    // a device that does not hold the key: the announcements wait like any post and nobody is in a call
    const none = await FD.gather({ reader: got.reader, keys: { get: async () => null }, post: PX });
    ok('a device with no key sees nobody in a call and counts the posts as waiting, not broken', FD.callsOf(none, now, TTL).count === 0 && none.waiting === 7 && none.broken === 0, [none.waiting, none.broken]);
  });

  // ------------------------------------------------------------------------------------------------------------------------------------------------
  // REACTIONS: sealed posts { v: 1, kind: 'react', post, what, on }, read apart from the cards and counted on this device; each person holds one reaction to a post, the latest they put on
  await section('reactions: kept apart from the cards, counted as one reaction a person a post, only for a readable earlier post, handed on the row as counts and the viewer\'s own yes or no', async () => {
    const h = newHost('reefs'), MARK = 2 * MIN;
    await take(h, O, 'genesis', { name: 'reefs', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did });
    const cx = h.cx;
    const st = await cs.replay(HOST, h.entries.map((e) => ({ id: e.receipt.event, type: e.msg.hello.type, cx: e.msg.hello.cx, who: e.msg.hello.did, body: e.msg.hello.body })));
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo(cs.plan(st.state).sealedTo) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const id = {};
    const cardPost = async (label, P, text, replyTo) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealPost(m1.key, { space: cx, epoch: 1, author: P.did }, replyTo ? Object.assign(card(text), { replyTo: { id: replyTo } }) : card(text)))).id; };
    const react = async (label, P, post, what, on, o) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealReaction(m1.key, { space: cx, epoch: 1, author: (o && o.sealAs) || P.did }, { post, what, on }))).id; };
    const FAKE = 'f'.repeat(43);
    await cardPost('c1', B, 'a card to react to');
    await cardPost('c2', A, 'another card');
    await cardPost('r1', A, 'a comment on the first', id.c1);
    await cardPost('c3', B, 'nobody reacts to this one');
    await react('a-star-c1', A, id.c1, 'star', true);
    await react('b-star-c1', B, id.c1, 'star', true);
    await react('o-star-c1', O, id.c1, 'star', true);
    await react('b-star-c1-off', B, id.c1, 'star', false);                         // B takes it back: two stars left
    await react('a-goose-c1', A, id.c1, 'goose', true);                            // after A's star: the goose takes its place
    await react('a-goose-c1-again', A, id.c1, 'goose', true);                      // the same twice is one
    await react('a-star-c2', A, id.c2, 'star', true);
    await react('a-star-c2-off', A, id.c2, 'star', false);
    await react('a-star-c2-on', A, id.c2, 'star', true);                           // on, off, on: one
    await react('o-star-r1', O, id.r1, 'star', true);                              // on a comment
    await react('b-goose-nothing', B, FAKE, 'goose', true);                        // to a post that is not in the log
    await react('x1', A, id.c2, 'goose', true, { sealAs: B.did });                 // sealed as another author: does not open
    const got = await readHost(h, 'reefs');
    ok('(setup) the log with the reactions is read to the end', got.ok === true, got);
    const keys = { get: async (space, n) => (n === 1 ? new Uint8Array(m1.key) : null) };
    const res = await FD.gather({ reader: got.reader, keys, post: PX, viewer: A.did });
    const by = (k) => res.items.find((i) => i.id === id[k]);
    ok('a reaction is an item of its own state with what it says, and no card', by('a-star-c1').state === 'reaction' && eq(by('a-star-c1').reaction, { post: id.c1, what: 'star', on: true }) && !('card' in by('a-star-c1')) && by('b-star-c1-off').reaction.on === false, by('a-star-c1'));
    ok('reactions are not counted as broken, not as waiting and not as dropped: only the one sealed as another author is', res.broken === 1 && res.waiting === 0 && res.dropped === 0 && by('x1').state === 'broken', [res.broken, res.waiting, res.dropped]);
    const th = FD.threads(res), feed = FD.feedPage(res, PX, { limit: 50 });
    ok('the feed and the threads hold only the cards: no reaction is drawn as a post, and the note says nothing of reactions', th.top.length === 3 && feed.postcards.length === 3 && !/react|star|goose/i.test(FD.noteOf(res)), FD.noteOf(res));
    const rowOf = (pg, k) => (pg.postcards || [pg.postcard]).find((p) => p.objId === id[k]);
    const r1 = rowOf(feed, 'c1').reactions, r2 = rowOf(feed, 'c2').reactions;
    ok('one reaction a person: the first card has ONE star (O\'s: B took theirs back and A\'s star went to a goose) and one goose (A twice is one)', r1.star === 1 && r1.goose === 1, r1);
    ok('...and the second card has one star (on, off, on) and no goose (the one sealed as B did not open)', r2.star === 1 && r2.goose === 0, r2);
    ok('mine is the viewer\'s own yes or no: A holds the goose and NOT the star on the first card, and a star on the second', eq(r1.mine, { star: false, goose: true }) && eq(r2.mine, { star: true, goose: false }), [r1.mine, r2.mine]);
    const asB = await FD.gather({ reader: got.reader, keys, post: PX, viewer: B.did }), bRow = rowOf(FD.feedPage(asB, PX, { limit: 50 }), 'c1').reactions;
    ok('for B the counts are the same and mine says no (B took their star back)', bRow.star === 1 && bRow.goose === 1 && eq(bRow.mine, { star: false, goose: false }), bRow);
    const asNobody = await FD.gather({ reader: got.reader, keys, post: PX }), nRow = rowOf(FD.feedPage(asNobody, PX, { limit: 50 }), 'c1').reactions;
    ok('with no viewer mine is all no, and the counts are still counted', nRow.star === 1 && eq(nRow.mine, { star: false, goose: false }), nRow);
    ok('one card (cardOf) and a comment (repliesPage) carry the counts too', eq(rowOf(FD.cardOf(res, PX, id.c1), 'c1').reactions, r1) && rowOf(FD.repliesPage(res, PX, id.c1, {}), 'r1').reactions.star === 1, FD.repliesPage(res, PX, id.c1, {}).postcards[0].reactions);
    ok('a post nobody reacted to has the zero row, and a reaction to something not in the log is nowhere', eq(rowOf(feed, 'c3').reactions, { star: 0, goose: 0, mine: { star: false, goose: false } }) && !JSON.stringify(FD.reactionsOf(res).byPost).includes(FAKE), rowOf(feed, 'c3').reactions);
    ok('what is handed on is a copy: changing a row does not change the next one', (() => { r1.star = 99; r1.mine.goose = false; const again = rowOf(FD.feedPage(res, PX, { limit: 50 }), 'c1').reactions; return again.star === 1 && again.mine.goose === true; })());
    ok('the row holds no DID, no id and no key: counts and the viewer\'s own yes or no', !/did:|"(ct|salt|suite)"|"post"/.test(JSON.stringify(rowOf(feed, 'c1').reactions)) && eq(Object.keys(rowOf(feed, 'c1').reactions).sort(), ['goose', 'mine', 'star']), rowOf(feed, 'c1').reactions);

    // the rules on their own, with items made by hand (a post cannot be reacted to before it exists: the log cannot be made to say so)
    const T = (seq, o) => Object.assign({ state: 'open', author: B.did, seq, at: 0, id: 'p' + seq, card: card('t') }, o);
    const R = (seq, who, post, what, on, o) => Object.assign({ state: 'reaction', author: who.did, seq, at: 0, id: 'r' + seq, reaction: { post, what, on } }, o);
    const rx = (items, viewer) => FD.reactionsOf({ items, viewer }).byPost;
    ok('a reaction taken EARLIER than the post it names is not counted (nor is one at the same place)', Object.keys(rx([R(1, A, 'p2', 'star', true), T(2)])).length === 0 && Object.keys(rx([T(2), R(2, A, 'p2', 'star', true)])).length === 0);
    ok('a reaction to a post that cannot be read here (waiting, broken, a call announcement, another reaction) is not counted', Object.keys(rx([T(1, { state: 'wait', card: undefined }), T(2, { state: 'broken', card: undefined }), T(3, { state: 'signal', card: undefined, signal: 'started' }), R(4, A, 'p1', 'star', true), R(5, A, 'p2', 'star', true), R(6, A, 'p3', 'star', true), R(7, A, 'r4', 'star', true)])).length === 0);
    ok('the latest by NUMBER decides even if the items come in another order', rx([T(1), R(4, A, 'p1', 'star', false), R(3, A, 'p1', 'star', true)])['p1'] === undefined && rx([T(1), R(3, A, 'p1', 'star', false), R(4, A, 'p1', 'star', true)])['p1'].star === 1);
    // ONE reaction a person a post
    const one = (items, viewer) => { const r = rx([T(1)].concat(items), viewer || A.did)['p1']; return r ? { star: r.star, goose: r.goose, mine: r.mine } : null; };
    const want = (r, star, goose, mStar, mGoose) => !!r && r.star === star && r.goose === goose && r.mine.star === mStar && r.mine.goose === mGoose;
    ok('a goose after a star REPLACES it: one goose, no star, and mine says goose only', want(one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', true)]), 0, 1, false, true), one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', true)]));
    ok('...and a star after that goose replaces it back', want(one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', true), R(4, A, 'p1', 'star', true)]), 1, 0, true, false));
    ok('taking back the held one leaves nothing, and the star it replaced does not come back', one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', true), R(4, A, 'p1', 'goose', false)]) === null);
    ok('a late "star off" after the goose was chosen does NOT undo the goose (taking back lets go only of the kind held)', want(one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', true), R(4, A, 'p1', 'star', false)]), 0, 1, false, true));
    ok('a taking back of a kind that is not held, or with nothing held, does nothing', one([R(2, A, 'p1', 'goose', false)]) === null && want(one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', false)]), 1, 0, true, false));
    ok('the log\'s NUMBER decides which is later, whatever order the items come in (goose 3 then star 4 is a star; star 4 listed first still is)', want(one([R(4, A, 'p1', 'star', true), R(3, A, 'p1', 'goose', true)]), 1, 0, true, false) && want(one([R(3, A, 'p1', 'goose', true), R(4, A, 'p1', 'star', true)]), 1, 0, true, false));
    ok('two people each hold their own: a goose from A does not move B\'s star, and mine is the viewer\'s', (() => { const items = [R(2, B, 'p1', 'star', true), R(3, A, 'p1', 'star', true), R(4, A, 'p1', 'goose', true)]; return want(one(items, A.did), 1, 1, false, true) && want(one(items, B.did), 1, 1, true, false); })());
    ok('a reaction that is not counted (an unknown kind, or `on` that is not true) does not move what is held', want(one([R(2, A, 'p1', 'star', true), R(3, A, 'p1', 'heart', true), R(4, A, 'p1', 'goose', 'yes')]), 1, 0, true, false));
    ok('a reaction to ANOTHER post does not move what is held on this one', want(one([R(2, A, 'p1', 'star', true), T(3, { id: 'q3' }), R(4, A, 'q3', 'goose', true)]), 1, 0, true, false));
    ok('a person\'s reactions do not count for another person (two people, one each)', (() => { const r = rx([T(1), R(2, A, 'p1', 'star', true), R(3, B, 'p1', 'star', true)], A.did)['p1']; return r.star === 2 && r.mine.star === true && r.mine.goose === false; })());
    ok('a reaction of a kind this device does not know is not counted', Object.keys(rx([T(1), R(2, A, 'p1', 'heart', true)])).length === 0);
    ok('a reaction whose `on` is not exactly true is not counted', Object.keys(rx([T(1), R(2, A, 'p1', 'star', 'yes')])).length === 0 && Object.keys(rx([T(1), R(2, A, 'p1', 'star', 1)])).length === 0);
    ok('an author called __proto__ or constructor is only a name', (() => { const f = { did: '__proto__' }, g = { did: 'constructor' }; const r = rx([T(1), R(2, f, 'p1', 'star', true), R(3, g, 'p1', 'star', true)], '__proto__')['p1']; return r.star === 2 && r.mine.star === true; })());
    // no key: the reactions wait like any post and nothing is counted
    const none = await FD.gather({ reader: got.reader, keys: { get: async () => null }, post: PX });
    ok('a device with no key counts nothing and says the posts wait, not that they are broken', Object.keys(FD.reactionsOf(none).byPost).length === 0 && none.waiting === 16 && none.broken === 0, [none.waiting, none.broken]);
  });

  // THE FAULT THIS SECTION WAS WRITTEN FOR: a line of chat was a card, so the lounge's reel (the feed), a single card and a card's comments all drew it as a postcard. A line is its own
  // kind now, readable only by the chat.
  await section('lines of chat: readable by the room\'s chat and by nothing else (not the reel, not one card, not a card\'s comments), and still reacted to and answered there', async () => {
    const h = newHost('talk'), MARK = 2 * MIN;
    await take(h, O, 'genesis', { name: 'talk', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did });
    const cx = h.cx;
    const st = await cs.replay(HOST, h.entries.map((e) => ({ id: e.receipt.event, type: e.msg.hello.type, cx: e.msg.hello.cx, who: e.msg.hello.did, body: e.msg.hello.body })));
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo(cs.plan(st.state).sealedTo) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const id = {};
    const cardPost = async (label, P, text, replyTo) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealPost(m1.key, { space: cx, epoch: 1, author: P.did }, replyTo ? Object.assign(card(text), { replyTo: { id: replyTo } }) : card(text)))).id; };
    const say = async (label, P, text, replyTo) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealChat(m1.key, { space: cx, epoch: 1, author: P.did }, replyTo ? { text, replyTo: { id: replyTo } } : { text }))).id; };
    const react = async (label, P, post, what, on) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealReaction(m1.key, { space: cx, epoch: 1, author: P.did }, { post, what, on }))).id; };
    await say('l1', A, 'hello there');
    await cardPost('c1', B, 'a real postcard');
    await say('l2', B, 'an answer in the chat', id.l1);
    await cardPost('r1', A, 'a comment on the postcard', id.c1);
    await say('l3', A, 'a line that answers the postcard', id.c1);
    await cardPost('r2', B, 'a postcard that answers a chat line', id.l1);
    await react('star-l1', B, id.l1, 'star', true);                                   // a star on a line of chat
    await react('goose-c1', A, id.c1, 'goose', true);
    const got = await readHost(h, 'talk');
    ok('(setup) the log is read to the end', got.ok === true, got);
    const keys = { get: async (space, n) => (n === 1 ? new Uint8Array(m1.key) : null) };
    const res = await FD.gather({ reader: got.reader, keys, post: PX, viewer: A.did });
    const by = (k) => res.items.find((i) => i.id === id[k]);
    ok('a line of chat is an item of its own state with its words and the card to draw it from, and it is not counted as broken, waiting or dropped', by('l1').state === 'chat' && eq(by('l1').chat, { text: 'hello there' }) && by('l1').card.kind === 'postcard' && by('l2').state === 'chat' && eq(by('l2').chat.replyTo, { id: id.l1 }) && res.broken === 0 && res.waiting === 0 && res.dropped === 0, by('l1'));
    // THE REEL
    const feed = FD.feedPage(res, PX, { limit: 50 });
    ok('THE REEL (feedPage) holds the postcards and not one line of chat: the two postcards that are top level or answer a line, newest first', eq(feed.postcards.map((p) => p.objId), [id.r2, id.c1]) && !JSON.stringify(feed).includes('hello there') && !JSON.stringify(feed).includes('an answer in the chat'), feed.postcards.map((p) => p.objId));
    ok('...and a postcard that answers a line of chat is listed on its own (there is no postcard to hang it from), never hidden', feed.postcards.some((p) => p.objId === id.r2) && FD.threads(res).kids[id.l1] === undefined);
    ok('...and the reel\'s count of comments on a postcard is the postcards that answer it: the line of chat that answers it is not one', feed.postcards.find((p) => p.objId === id.c1).replies === 1, feed.postcards.find((p) => p.objId === id.c1).replies);
    ok('one card (cardOf) refuses a line of chat in words that say it is not a postcard, and the replies of a line (repliesPage) are refused as a post that cannot be read there', /not a postcard/.test(FD.cardOf(res, PX, id.l1).error || '') && !!FD.repliesPage(res, PX, id.l1, {}).error);
    ok('the replies of a postcard (repliesPage) are the postcards that answer it and not the line that does', eq(FD.repliesPage(res, PX, id.c1, {}).postcards.map((p) => p.objId), [id.r1]));
    ok('the note under the reel says nothing of lines of chat', !/chat|line|message/i.test(feed.text), feed.text);
    // THE CHAT
    const chat = FD.chatPage(res, PX, {});
    ok('THE CHAT (chatPage) holds the postcards AND the lines, oldest first, the order the log numbered them', eq(chat.postcards.map((p) => p.objId), [id.l1, id.c1, id.l2, id.r1, id.l3, id.r2]), chat.postcards.map((p) => p.objId));
    const row = (k) => chat.postcards.find((p) => p.objId === id[k]);
    ok('a line is drawn from its card: no title, its words, and the post it answers named', row('l1').envelope.record.payload.doc.content[0].content[0].text === 'hello there' && row('l1').envelope.state.title === '' && row('l2').envelope.replyTo.objId === id.l1 && row('l3').envelope.replyTo.objId === id.c1);
    ok('mine is true for the lines A wrote and not for the ones B wrote', row('l1').mine === true && row('l3').mine === true && row('l2').mine === false);
    ok('the number of replies on a chat row counts the lines and the postcards that answer it (the first line is answered by a line and a postcard)', row('l1').replies === 2 && row('c1').replies === 2 && row('l2').replies === 0, [row('l1').replies, row('c1').replies]);
    ok('a line of chat can be starred: B\'s star on the first line is on its row, and A\'s goose is on the postcard\'s', row('l1').reactions.star === 1 && row('l1').reactions.mine.star === false && row('c1').reactions.goose === 1 && row('c1').reactions.mine.goose === true, [row('l1').reactions, row('c1').reactions]);
    ok('...and a star on a line of chat is not in the reel, which has no such row', !JSON.stringify(feed).includes('"star":1'), feed.postcards.map((p) => p.reactions));
    const pg1 = FD.chatPage(res, PX, { limit: 2 }), pg2 = FD.chatPage(res, PX, { limit: 2, cursor: pg1.cursor });
    ok('pages walk back through lines and postcards alike: the newest two, then the two before them', eq(pg1.postcards.map((p) => p.objId), [id.l3, id.r2]) && eq(pg2.postcards.map((p) => p.objId), [id.l2, id.r1]), [pg1.postcards.map((p) => p.objId), pg2.postcards.map((p) => p.objId)]);
    ok('the answers hold no key and no seal, and no line is anywhere but in the chat', !JSON.stringify([feed, chat]).includes(cx) && !/"(ct|salt|suite|sealed|key|copies)"/.test(JSON.stringify([feed, chat])));
    // a device with no key: the lines wait like any post and nothing is shown
    const none = await FD.gather({ reader: got.reader, keys: { get: async () => null }, post: PX });
    ok('a device with no key says the posts wait, and has no row in the reel or the chat', none.waiting === 8 && FD.chatPage(none, PX, {}).postcards.length === 0 && FD.feedPage(none, PX, {}).postcards.length === 0, [none.waiting]);
    // the rules on their own, with items made by hand
    const pid = (n) => 'P' + String(n).padStart(42, '0');                   // an id is 43 characters, which a row needs to be drawn
    const T = (seq, o) => Object.assign({ state: 'open', author: B.did, seq, at: 0, id: pid(seq), card: card('t') }, o);
    const L = (seq, o) => Object.assign({ state: 'chat', author: B.did, seq, at: 0, id: pid(seq), chat: { text: 'x' }, card: PX.chatCard({ text: 'x' }) }, o);
    const R = (seq, post, what, on) => ({ state: 'reaction', author: A.did, seq, at: 0, id: 'r' + seq, reaction: { post: pid(post), what, on } });
    ok('a reaction taken earlier than the line it names does not count, and a later one does', Object.keys(FD.reactionsOf({ items: [R(1, 2, 'star', true), L(2)] }).byPost).length === 0 && FD.reactionsOf({ items: [L(1), R(2, 1, 'star', true)] }).byPost[pid(1)].star === 1);
    ok('the reel of items that are ONLY lines of chat is empty, whatever their number', FD.feedPage({ items: [L(1), L(2), L(3)], sealed: true, space: res.space, name: 'x', waiting: 0, broken: 0, dropped: 0 }, PX, {}).postcards.length === 0 && FD.threads({ items: [L(1), L(2)] }).top.length === 0);
    ok('the chat of items that are only lines shows all of them', FD.chatPage({ items: [L(1), L(2), L(3)], sealed: true, space: res.space, name: 'x', waiting: 0, broken: 0, dropped: 0 }, PX, {}).postcards.length === 3);
    // a constellation that is NOT private: its log is public, its cards are cards, a plain log can hold no chat line (the host refuses any body that is not a card)
    ok('in the clear there is no line of chat: a card sent to a constellation that is not private is only ever a card (state open), so it stays in the reel (this is how the old lines sent by an earlier build look, and they cannot be told from a postcard)', (() => { const pub = { items: [{ state: 'open', author: B.did, seq: 1, at: 0, id: pid(1), card: card('old line') }], sealed: false, space: res.space, name: 'x', waiting: 0, broken: 0, dropped: 0 }; return FD.feedPage(pub, PX, {}).postcards.length === 1 && FD.chatPage(pub, PX, {}).postcards.length === 1; })());
  });

  await section('what a private constellation says about itself: the latest description an owner or an admin wrote, by the role they had when the host took it', async () => {
    const h = newHost('attic'), MARK = 2 * MIN;
    await take(h, O, 'genesis', { name: 'attic', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did, role: 'admin' }); await take(h, O, 'member-add', { did: C.did });
    const cx = h.cx;
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did, B.did, C.did]) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const ctx1 = (P) => ({ space: cx, epoch: 1, author: P.did });
    const id = {};
    const tell = async (label, P, text) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealAbout(m1.key, ctx1(P), { text }))).id; };
    const cardPost = async (label, P, text) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealPost(m1.key, ctx1(P), card(text)))).id; };
    const keys = { get: async (space, n) => (n === 1 ? new Uint8Array(m1.key) : null) };
    const now = async (viewer) => { const got = await readHost(h, 'attic'); return FD.gather({ reader: got.reader, keys, post: PX, viewer: viewer || O.did }); };
    let res = await now();
    ok('a constellation that has no description says an empty one (a string, so a screen knows this shell can keep one)', res.space.isPrivate === true && res.space.about === '', res.space);
    await tell('a1', A, 'BY A MEMBER');
    res = await now();
    ok('a description by an ordinary member is not the constellation\'s: the answer is still empty, and the entry is an item of its own state, not broken and not waiting', res.space.about === '' && res.items.filter((i) => i.state === 'about').length === 1 && res.broken === 0 && res.waiting === 0, [res.space, res.items.map((i) => i.state)]);
    await tell('o1', O, 'by the owner');
    res = await now();
    ok('the owner\'s description is the constellation\'s', res.space.about === 'by the owner', res.space);
    await tell('b1', B, 'by the admin\nin two lines');
    res = await now();
    ok('an admin\'s later description replaces it (the latest valid one decides), line breaks kept', res.space.about === 'by the admin\nin two lines', res.space);
    await tell('a2', A, 'MEMBER AGAIN, LATER');
    await tell('c1', C, 'ANOTHER MEMBER, LATER STILL');
    res = await now();
    ok('what members write afterwards does not take its place', res.space.about === 'by the admin\nin two lines', res.space);
    ok('every description is an item with its words and the role its author had: member, owner, admin, member, member', eq(res.items.filter((i) => i.state === 'about').map((i) => [i.author, i.role, i.about.text]), [[A.did, 'member', 'BY A MEMBER'], [O.did, 'owner', 'by the owner'], [B.did, 'admin', 'by the admin\nin two lines'], [A.did, 'member', 'MEMBER AGAIN, LATER'], [C.did, 'member', 'ANOTHER MEMBER, LATER STILL']]));
    // a person made an owner later: what they wrote BEFORE stays a member's, what they write after counts
    await take(h, O, 'owner-add', { did: A.did });
    res = await now();
    ok('a person made an owner afterwards does not bring their old description to life', res.space.about === 'by the admin\nin two lines', res.space);
    await tell('a3', A, 'by a member who is now an owner');
    res = await now();
    ok('...and one they write once they are an owner counts', res.space.about === 'by a member who is now an owner', res.space);
    await tell('o2', O, '');
    res = await now();
    ok('an empty description by an owner takes it away: the answer is empty again, and the older ones do not come back', res.space.about === '', res.space);
    await tell('o3', O, 'the owner again');
    ok('...and a later one is shown', (await now()).space.about === 'the owner again');
    // the rule on its own, with items made by hand
    const I = (seq, role, text, state) => ({ state: state || 'about', seq, role: role, about: { text } });
    ok('aboutText: the highest seq among owner and admin entries, whatever the order of the list', FD.aboutText([I(5, 'owner', 'five'), I(2, 'admin', 'two'), I(9, 'member', 'nine'), I(4, 'admin', 'four')]) === 'five');
    ok('aboutText: nothing at all, only members, or other kinds of item give an empty answer', FD.aboutText([]) === '' && FD.aboutText([I(1, 'member', 'x')]) === '' && FD.aboutText([I(1, 'owner', 'x', 'open'), I(2, 'admin', 'x', 'chat')]) === '' && FD.aboutText([I(1, undefined, 'x')]) === '' && FD.aboutText([I(1, 'Owner', 'x')]) === '');
    ok('aboutText: an empty entry that is the latest gives an empty answer', FD.aboutText([I(1, 'owner', 'one'), I(2, 'admin', '')]) === '');
    // not shown anywhere a card is
    const feed = FD.feedPage(res, PX, {}), chat = FD.chatPage(res, PX, {});
    ok('no description is a row of the reel or of the chat, and the reel\'s note says nothing of them', feed.postcards.length === 0 && chat.postcards.length === 0 && !/description|about/i.test(feed.text || ''), [feed.postcards.length, chat.postcards.length, feed.text]);
    ok('one card (cardOf) refuses a description in words that say it is not a postcard', /not a postcard/.test(FD.cardOf(res, PX, id.o1).error || ''), FD.cardOf(res, PX, id.o1));
    await cardPost('card1', B, 'a real card among them');
    res = await now();
    ok('a card among the descriptions is still the reel\'s one row, the descriptions change no count', FD.feedPage(res, PX, {}).postcards.length === 1 && res.broken === 0 && res.waiting === 0 && FD.noteOf(res) === '', [FD.feedPage(res, PX, {}).postcards.length, res.broken, res.waiting, FD.noteOf(res)]);
    ok('the space the world is handed holds the words and no DID, id or key', !/did:keo|"cx"/.test(JSON.stringify(res.space)) && typeof res.space.about === 'string' && !JSON.stringify(res.space).includes(cx));
    ok('the feed page carries its own copy of the space: changing it changes nothing held', (() => { const pg = FD.feedPage(res, PX, {}); pg.space.about = 'changed'; return FD.feedPage(res, PX, {}).space.about === 'the owner again' && res.space.about === 'the owner again'; })());
    // who began it: the reader's createdBy goes on the answer as a DID the shell turns into a name; the room and the public cases
    ok('the answer carries who began the constellation, for the shell to ask the host for a name (the world is never handed it)', res.creator === O.did, res.creator);
    // a device with no key: nothing can be read, so no description is known, and that is not a failure
    const none = await FD.gather({ reader: (await readHost(h, 'attic')).reader, keys: { get: async () => null }, post: PX });
    ok('a device that holds no key says an empty description and says the posts wait: it cannot tell which of them is one', none.space.about === "" && none.waiting === 9 && FD.noteOf(none).length > 0 && none.items.every((i) => i.state === 'wait'), [none.space, none.waiting]);
    // a device that came later and holds only the second key sees descriptions under that key only
    // a room has its own look: the description is not kept in one
    const rm = newHost('attic-room');
    await take(rm, O, 'genesis', { name: 'attic-room', host: HOST, policy: { join: 'invite', sealed: true }, parent: 'attic' });
    const rm1 = await ep.makeEpoch({ space: rm.cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did]) });
    await take(rm, O, 'epoch', rm1.body, { copies: rm1.copies });
    await take(rm, O, 'post', await PX.sealAbout(rm1.key, { space: rm.cx, epoch: 1, author: O.did }, { text: 'words in a room' }));
    const rres = await FD.gather({ reader: (await readHost(rm, 'attic-room')).reader, keys: { get: async (sp, n) => (n === 1 ? new Uint8Array(rm1.key) : null) }, post: PX, viewer: O.did });
    ok('a cluster (a room) keeps no description: its space has no such member, whatever its log holds', rres.space.room === true && rres.space.isPrivate === true && !('about' in rres.space), rres.space);
    // not private: no description, no field
    const pub = newHost('open-one');
    await take(pub, O, 'genesis', { name: 'open-one', host: HOST, policy: { join: 'open' } });
    const pres = await FD.gather({ reader: (await readHost(pub, 'open-one')).reader, keys: {}, post: PX, viewer: O.did });
    ok('a constellation that is not private says an empty description when nobody has written one (public notes: see the section on them), and still says who began it', pres.space.about === '' && pres.creator === O.did, [pres.space, pres.creator]);
  });

  // WHO IS IN (the members column of a room window): the log's own list of people, in the order a window draws them, and the list the world is handed.
  await section('who is in: the roster the log makes (owners, admins, members; a removal, a second owner, a refused add), and the list the world gets (names only where there are some)', async () => {
    const h = newHost('who-is-in');
    await take(h, O, 'genesis', { name: 'who-is-in', host: HOST, policy: { join: 'open' } });          // seq 1: O, owner
    await take(h, O, 'member-add', { did: A.did, role: 'admin' });                                      // seq 2: A, admin
    await take(h, O, 'member-add', { did: B.did });                                                     // seq 3: B, member
    await take(h, N, 'member-join', {});                                                                // seq 4: N joins by themselves
    await take(h, O, 'member-add', { did: C.did });                                                     // seq 5: C, member
    await take(h, A, 'member-remove', { did: B.did });                                                  // seq 6: an admin takes B off
    await take(h, B, 'member-add', { did: B.did });                                                     // seq 7: B, no longer in, tries to add themselves back: refused
    await take(h, O, 'owner-add', { did: C.did });                                                      // seq 8: C becomes an owner (keeps the number they came in with)
    const g = await readHost(h, 'who-is-in');
    ok('(setup) the log is read to the end, eight entries, one of them refused', g.ok === true && g.reader.info().seq === 8 && g.reader.info().disputed.length === 1, g.ok ? [g.reader.info().seq, g.reader.info().disputed] : g);
    const info = g.reader.info(), roster = FD.rosterOf(info);
    ok('the roster is owners first, then admins, then members; within a role the order they came in (C came in at 5 and is an owner now, so after O and before the admin A who came in at 2)', eq(roster.map((m) => m.did), [O.did, C.did, A.did, N.did]) && eq(roster.map((m) => m.role), ['owner', 'owner', 'admin', 'member']), roster);
    ok('each entry is the DID, the role and the number of the event that put them in, and nothing else', roster.every((m) => eq(Object.keys(m).sort(), ['did', 'role', 'seq'])) && eq(roster.map((m) => m.seq), [1, 5, 2, 4]), roster);
    ok('a person who was taken off is not listed, and the refused attempt to come back changed nothing', !roster.some((m) => m.did === B.did) && roster.length === Object.keys(info.members).length);
    ok('the roster is as long as the count the constellation\'s summary gives (spaceOf)', roster.length === (await FD.gather({ reader: g.reader, keys: { get: async () => null }, post: PX, viewer: O.did })).space.members);
    // what gather carries, and what it does not put in the summary that goes out on every answer
    const res = await FD.gather({ reader: g.reader, keys: { get: async () => null }, post: PX, viewer: A.did });
    ok('gather carries the roster for a constellation that is not private', eq(res.roster, roster) && res.sealed === false);
    ok('the summary that goes out on every answer holds counts and yes or no only: no DID of anybody in it', !JSON.stringify(res.space).includes('did:keo:') && res.space.members === 4, res.space);
    ok('the roster is a copy: changing what was handed out changes nothing the reader holds', (() => { const r1 = FD.rosterOf(g.reader.info()); r1[0].role = 'admin'; r1.length = 0; const r2 = FD.rosterOf(g.reader.info()); return r2.length === 4 && r2[0].role === 'owner'; })());
    // the list the world is handed
    const page = FD.membersPage(res, {});
    ok('the list is the roster\'s people with the role and whether it is the viewer, and a total', eq(page.people.map((p) => p.did), [O.did, C.did, A.did, N.did]) && page.total === 4 && eq(Object.keys(page).sort(), ['people', 'total']), page);
    ok('with no name given, no entry has a name field at all', page.people.every((p) => !('name' in p) && eq(Object.keys(p).sort(), ['did', 'role', 'you'])), page.people);
    ok('`you` is true for the viewer alone, and for nobody when there is no viewer or the viewer is not in', eq(page.people.map((p) => p.you), [false, false, true, false]) && FD.membersPage({ roster, viewer: undefined }, {}).people.every((p) => p.you === false) && FD.membersPage({ roster, viewer: B.did }, {}).people.every((p) => p.you === false));
    const named = FD.membersPage(res, { [A.did]: 'amy@tinylil.world', [N.did]: '', [C.did]: 42, [B.did]: 'bob@tinylil.world', [O.did]: 'owen@tinylil.world' });
    ok('a checked name is put on its person; an empty one, one that is not text and one for somebody who is not in are left out', eq(named.people.map((p) => p.name), ['owen@tinylil.world', undefined, 'amy@tinylil.world', undefined]) && named.people.every((p) => ('name' in p) === (typeof p.name === 'string')) && !JSON.stringify(named).includes('bob@'), named.people);
    ok('a table of names that is an ordinary object gives nobody a name through its inherited keys', FD.membersPage({ roster: [{ did: 'constructor', role: 'member', seq: 1 }, { did: '__proto__', role: 'member', seq: 2 }, { did: 'toString', role: 'member', seq: 3 }], viewer: 'x' }, {}).people.every((p) => !('name' in p)));
    ok('the answer is a fresh copy every time: changing one changes nothing in the next', (() => { const a1 = FD.membersPage(res, {}); a1.people[0].role = 'member'; a1.people.pop(); const a2 = FD.membersPage(res, {}); return a2.people.length === 4 && a2.people[0].role === 'owner' && a2.total === 4; })());
    ok('it holds nothing but people: no constellation id, no key, no sealed member, no host receipt', (() => { const w = JSON.stringify(named); return !w.includes(h.cx) && !/"(ct|salt|suite|sealed|key|copies|receipt|epoch)"/.test(w); })());
    // hand-made and hostile inputs
    ok('a missing or empty member table gives an empty list, and a role the reducer does not make is read as a member, a number that is not whole as 0', eq(FD.rosterOf(null), []) && eq(FD.rosterOf({}), []) && eq(FD.rosterOf({ members: {} }), []) && eq(FD.rosterOf({ members: { 'did:keo:x': { role: 'wizard', seq: 'x' }, 'did:keo:y': null } }), [{ did: 'did:keo:x', role: 'member', seq: 0 }, { did: 'did:keo:y', role: 'member', seq: 0 }]));
    ok('a role named like an inherited key (constructor, toString) is read as a member, not as a rank', eq(FD.rosterOf({ members: { 'did:keo:a': { role: 'constructor', seq: 1 }, 'did:keo:b': { role: 'toString', seq: 2 } } }).map((m) => m.role), ['member', 'member']));
    ok('with no roster on what was read, the list is empty rather than an error', eq(FD.membersPage({ viewer: 'x' }, {}), { people: [], total: 0 }));
    const big = { members: {} }; for (let i = 0; i < 300; i++) big.members['did:keo:p' + String(i).padStart(3, '0')] = { role: i === 0 ? 'owner' : i % 50 === 0 ? 'admin' : 'member', seq: 300 - i };
    const bigList = FD.membersPage({ roster: FD.rosterOf(big), viewer: 'did:keo:p299' }, {});
    ok('300 people (the most a private constellation holds): all listed once, the owner first, the five admins next, then the members, and the viewer found', bigList.total === 300 && bigList.people[0].role === 'owner' && bigList.people.slice(1, 6).every((p) => p.role === 'admin') && bigList.people.slice(6).every((p) => p.role === 'member') && bigList.people.filter((p) => p.you).length === 1 && new Set(bigList.people.map((p) => p.did)).size === 300, [bigList.total, bigList.people.slice(0, 8).map((p) => p.role)]);
    // within a role the order is the order they came in (seq), NOT the order of their identities: here the identities run the other way (seq 300 - i), so the admins are p250 ... p050 and the first members p299, p298, ...
    ok('within a role the people are in the order they came in, not the order of their identities (the five admins p250, p200, p150, p100, p050; the members from p299 down)', eq(bigList.people.slice(1, 6).map((p) => p.did), ['did:keo:p250', 'did:keo:p200', 'did:keo:p150', 'did:keo:p100', 'did:keo:p050']) && eq(bigList.people.slice(6, 9).map((p) => p.did), ['did:keo:p299', 'did:keo:p298', 'did:keo:p297']), bigList.people.slice(0, 9).map((p) => p.did));
    // a PRIVATE constellation: the same roster, from the same log, and a device with no key still sees who is in (it is the log's list, not a post)
    const keys3 = await keysFor(A, [1, 2, 3]), sres = await FD.gather({ reader: S.reader, keys: keys3, post: PX, viewer: A.did });
    ok('a private constellation has its roster too: the same people the reader lists, the owner first, the viewer marked', sres.sealed === true && eq(sres.roster.map((m) => m.did), FD.rosterOf(S.reader.info()).map((m) => m.did)) && sres.roster[0].role === 'owner' && FD.membersPage(sres, {}).people.filter((p) => p.you).map((p) => p.did).join() === A.did, sres.roster);
    const nokey = await FD.gather({ reader: S.reader, keys: await keysFor(N, []), post: PX, viewer: N.did });
    ok('a device that holds no key still gets the same list (who is in does not depend on any key), with nobody marked as the viewer', eq(nokey.roster, sres.roster) && FD.membersPage(nokey, {}).people.every((p) => p.you === false) && FD.membersPage(nokey, {}).total === sres.roster.length);
  });

  // A CLUSTER'S PEOPLE AGAINST ITS PARENT (the members column's Take over notice and the marks on people who left): membersPage given what the parent lists
  await section('a cluster\'s people against its parent: who has left it, whether the viewer may take the cluster over, and who is told', async () => {
    const m = (did, role, seq) => ({ did, role, seq: seq || 0 });
    const D = (s) => 'did:keo:' + s;
    const ro = (list) => list.map((x, i) => m(D(x[0]), x[1], i + 1));
    const page = (roster, viewer, parent) => FD.membersPage({ roster: ro(roster), viewer: viewer ? D(viewer) : undefined }, {}, parent);
    const par = (...ids) => ({ name: 'plaza', dids: ids.map(D) });
    const outOf = (p) => p.people.filter((x) => x.out === true).map((x) => x.did.slice(8));
    // the roster of the scenario: o and a are owners (and have left), b the admin who is looking, c, d members
    const R = [['o', 'owner'], ['a', 'owner'], ['b', 'admin'], ['c', 'member'], ['d', 'member']];
    let p = page(R, 'b', par('b', 'c'));
    ok('the admin who looks, with every owner out of the parent and herself in it, is told the parent, who is out, and that she may take over', p.parent === 'plaza' && p.takeover === true && eq(outOf(p), ['o', 'a', 'd']) && p.total === 5, p);
    ok('what the answer holds beyond people and total is the parent and the yes or no, and a person is marked `out` only with the value true and never otherwise (no `out: false`)', eq(Object.keys(p).sort(), ['parent', 'people', 'takeover', 'total']) && p.people.every((x) => !('out' in x) || x.out === true), p);
    ok('the people keep their order, role and `you` (marks add a field and change nothing else)', eq(p.people.map((x) => [x.did.slice(8), x.role, x.you]), [['o', 'owner', false], ['a', 'owner', false], ['b', 'admin', true], ['c', 'member', false], ['d', 'member', false]]), p.people);
    // the cases that say no
    p = page(R, 'b', par('b', 'c', 'a'));
    ok('one owner still in the parent: no takeover, the others are still marked (that owner is the one to ask)', p.takeover === false && p.parent === 'plaza' && eq(outOf(p), ['o', 'd']), p);
    p = page(R, 'b', par('c'));
    ok('the admin herself no longer in the parent: no takeover (she can do nothing but leave), and she is marked out like the rest', p.takeover === false && eq(outOf(p), ['o', 'a', 'b', 'd']), p);
    p = page(R, 'o', par('c', 'd'));
    ok('an OWNER looking (herself out of the parent) is told the marks and the parent, and never that she may take over: she acts already', p.takeover === false && eq(outOf(p), ['o', 'a', 'b']) && p.parent === 'plaza', p);
    p = page(R, 'c', par('c'));
    ok('an ordinary member is told nothing about the parent: no parent, no marks, no takeover, the answer is what it was', eq(Object.keys(p).sort(), ['people', 'total']) && p.people.every((x) => !('out' in x)), p);
    p = page(R, 'zz', par('c'));
    ok('a viewer who is not on the cluster\'s list (a visitor of a public one) is told nothing about the parent', eq(Object.keys(p).sort(), ['people', 'total']) && p.people.every((x) => !('out' in x)), p);
    p = page(R, null, par('c'));
    ok('with no viewer at all the answer is the plain one', eq(Object.keys(p).sort(), ['people', 'total']) && p.people.every((x) => !('out' in x)), p);
    // the number of owners: the host takes at most eight
    const owners = (n) => Array.from({ length: n }, (_, i) => ['own' + i, 'owner']).concat([['b', 'admin']]);
    ok('with seven owners, all out, she may take over (that makes the eighth)', page(owners(7), 'b', par('b')).takeover === true);
    ok('with eight owners, all out, she may not: the host takes no ninth, and the shell would refuse (the answer still marks them)', page(owners(8), 'b', par('b')).takeover === false && outOf(page(owners(8), 'b', par('b'))).length === 8);
    ok('one owner alone, out, is enough', page([['o', 'owner'], ['b', 'admin']], 'b', par('b')).takeover === true);
    ok('a cluster with no owner in its roster is never offered a takeover (nobody "has left")', page([['b', 'admin'], ['c', 'member']], 'b', par('b', 'c')).takeover === false);
    ok('the limit the page uses is the host\'s: keo-cxfeed.js and keo-cxstate.js give the same number', FD.MAX_OWNERS === cs.MAX_OWNERS && cs.MAX_OWNERS === 8, [FD.MAX_OWNERS, cs.MAX_OWNERS]);
    // hostile or missing parents
    for (const [label, bad] of [['no parent', null], ['undefined', undefined], ['a name that is not text', { name: 7, dids: [D('b')] }], ['an empty name', { name: '', dids: [D('b')] }], ['a list that is not a list', { name: 'plaza', dids: 'did:keo:b' }], ['no list', { name: 'plaza' }]]) {
      const r = page(R, 'b', bad);
      ok('a parent that is ' + label + ' changes nothing: the plain answer, no takeover offered', eq(Object.keys(r).sort(), ['people', 'total']) && r.people.every((x) => !('out' in x)), r);
    }
    p = FD.membersPage({ roster: [m('constructor', 'owner', 1), m('__proto__', 'owner', 2), m(D('b'), 'admin', 3)], viewer: D('b') }, {}, { name: 'plaza', dids: [D('b')] });
    ok('people named like an inherited key (constructor, __proto__) are marked out when the parent does not list them: nothing is read through the prototype', p.takeover === true && p.people.filter((x) => x.out === true).length === 2, p);
    p = FD.membersPage({ roster: ro(R), viewer: D('b') }, {}, { name: 'plaza', dids: [D('b'), 42, null, { did: D('o') }] });
    ok('entries of the parent\'s list that are not identities (a number, null, an object) vouch for nobody', p.takeover === true && eq(outOf(p), ['o', 'a', 'c', 'd']), p);
    const given = { name: 'plaza', dids: [D('b'), D('c')] }, snap = JSON.stringify(given);
    p = FD.membersPage({ roster: ro(R), viewer: D('b') }, {}, given); p.people.pop(); p.parent = 'x';
    ok('the parent the caller handed in is not changed, and the answer is a fresh copy', JSON.stringify(given) === snap && page(R, 'b', given).parent === 'plaza' && page(R, 'b', given).people.length === 5);
    ok('the answer holds no list of the parent\'s people: a person who is in the parent and not in the cluster appears nowhere', !JSON.stringify(page(R, 'b', par('b', 'c', 'zz'))).includes('zz'));
    // the same with REAL logs: plaza (owned by C; O, A, N joined) and studio, a cluster of it (O owner; A admin; B and N members; B was never in plaza), then O leaves plaza
    const hp = newHost('plaza'), hs = newHost('studio');
    await take(hp, C, 'genesis', { name: 'plaza', host: HOST, policy: { join: 'open' } });
    for (const P of [O, A, N]) await take(hp, P, 'member-join', {});
    await take(hs, O, 'genesis', { name: 'studio', host: HOST, policy: { join: 'open' }, parent: 'plaza', room: {} });
    await take(hs, O, 'member-add', { did: A.did, role: 'admin' });
    for (const P of [B, N]) await take(hs, P, 'member-join', {});
    const parentOf = async () => { const g = await readHost(hp, 'plaza'); return { name: 'plaza', dids: Object.keys(g.reader.info().members) }; };
    const viewAs = async (P) => { const g = await readHost(hs, 'studio'); return FD.membersPage(await FD.gather({ reader: g.reader, keys: { get: async () => null }, post: PX, viewer: P.did }), {}, await parentOf()); };
    let v = await viewAs(A);
    ok('(real logs) while the owner O is still in plaza the admin A is told the parent and that B (never in plaza) is out, and may not take over', v.parent === 'plaza' && v.takeover === false && eq(v.people.filter((x) => x.out).map((x) => x.did), [B.did]), v);
    const left = await take(hp, O, 'member-remove', { did: O.did });
    ok('(real logs, setup) O, the only owner of studio, leaves plaza and the log takes it', left && left.ok !== false && !(await readHost(hp, 'plaza')).reader.info().members[O.did]);
    v = await viewAs(A);
    ok('(real logs) now every owner of studio is out: A is told so and may take over, and O and B are marked out, N and A are not', v.takeover === true && eq(v.people.filter((x) => x.out).map((x) => x.did).sort(), [O.did, B.did].sort()), v);
    v = await viewAs(O);
    ok('(real logs) O, the owner who left, is told the marks and never that she may take over', v.takeover === false && v.parent === 'plaza' && v.people.filter((x) => x.out).length === 2, v);
    v = await viewAs(N);
    ok('(real logs) N, an ordinary member of studio (in plaza), is told nothing about plaza', !('parent' in v) && !('takeover' in v) && v.people.every((x) => !('out' in x)), v);
  });

  await section('the next event of a private constellation and the answers to it: owners and admins set it, any member answers, the latest of each decides, all by the role the host saw', async () => {
    // a fifth member WITH a mail key (the shared N has none, so a key change cannot be made for them); it shadows N in this section only
    const N = await F.makePerson('inception'); people.N2 = N; certs[N.did] = await F.cert(N, { aud: ORIGIN, now: START - 5 * MIN });
    const h = newHost('mill'), MARK = 2 * MIN, FUT = '2099-06-01T18:00:00+00:00', FUT_MS = Date.UTC(2099, 5, 1, 18, 0, 0), FUT2 = '2099-07-02T09:30:00-07:00';
    await take(h, O, 'genesis', { name: 'mill', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did }); await take(h, O, 'member-add', { did: B.did, role: 'admin' }); await take(h, O, 'member-add', { did: C.did }); await take(h, O, 'member-add', { did: N.did });
    const cx = h.cx;
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did, B.did, C.did, N.did]) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const ctx1 = (P) => ({ space: cx, epoch: 1, author: P.did });
    const id = {};
    const tell = async (label, P, ev) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealEvent(m1.key, ctx1(P), ev))).id; };
    const answer = async (label, P, rootLabel, what) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealRsvp(m1.key, ctx1(P), { event: id[rootLabel] || rootLabel, what }))).id; };
    const keys = { get: async (space, n) => (n === 1 ? new Uint8Array(m1.key) : null) };
    const now = async (viewer) => { const got = await readHost(h, 'mill'); return FD.gather({ reader: got.reader, keys, post: PX, viewer: viewer || O.did }); };
    const NOW = Date.now(), view = (res, viewer) => FD.eventView(res.event, viewer || O.did, NOW);
    let res = await now();
    ok('a private constellation with no event says so: the state is null and the feed answer carries event: null (a shell that keeps events says none, an older shell leaves the field out)', res.event === null && FD.feedPage(res, PX, {}, NOW).event === null && 'event' in FD.feedPage(res, PX, {}, NOW), [res.event]);
    await tell('a1', A, { title: 'BY A MEMBER', start: FUT });
    res = await now();
    ok('an event by an ordinary member is nobody\'s: no event, and the entry is an item of its own state, not broken and not waiting and not a row of the reel', res.event === null && res.items.filter((i) => i.state === 'event').length === 1 && res.broken === 0 && res.waiting === 0 && FD.feedPage(res, PX, {}, NOW).postcards.length === 0, [res.event, res.items.map((i) => i.state)]);
    await tell('o1', O, { title: 'Seed swap', start: FUT, where: 'Elm Street hall' });
    res = await now();
    ok('the owner\'s event is the constellation\'s: title, start, place and the number the answers name', res.event && res.event.title === 'Seed swap' && res.event.start === FUT && res.event.where === 'Elm Street hall' && res.event.at === FUT_MS && res.event.root === id.o1 && res.event.id === id.o1 && res.event.answers.length === 0, res.event);
    let v = view(res);
    ok('the card\'s fields are the kernel\'s: id (the root), title, startsAt, location, attendees, attendeeCount, maybeCount and myRsvp, and nothing else', eq(Object.keys(v), ['id', 'title', 'startsAt', 'location', 'attendees', 'attendeeCount', 'maybeCount', 'myRsvp']) && v.id === id.o1 && v.startsAt === FUT && v.location === 'Elm Street hall' && v.attendeeCount === 0 && v.maybeCount === 0 && v.myRsvp === null && eq(v.attendees, []), v);
    // answers: any member, the latest of each person decides
    await answer('r1', A, 'o1', 'going');
    await answer('r2', C, 'o1', 'maybe');
    await answer('r3', N, 'o1', 'not_going');
    res = await now(A.did); v = view(res, A.did);
    ok('answers count by person: A going, C maybe, N not going', v.attendeeCount === 1 && v.maybeCount === 1 && eq(v.attendees, [A.did]) && v.myRsvp === 'going', v);
    await answer('r4', A, 'o1', 'not_going');
    await answer('r5', C, 'o1', 'going');
    res = await now(A.did); v = view(res, A.did);
    ok('the latest answer of a person decides: A changed to not going, C to going', v.attendeeCount === 1 && v.maybeCount === 0 && eq(v.attendees, [C.did]) && v.myRsvp === 'not_going', v);
    ok('the viewer\'s own answer is the one handed out as myRsvp, whoever looks (C going, N not going, B none)', view(res, C.did).myRsvp === 'going' && view(res, N.did).myRsvp === 'not_going' && view(res, B.did).myRsvp === null && view(res, 'did:keo:nobody').myRsvp === null && FD.eventView(res.event, undefined, NOW).myRsvp === null);
    await answer('r6', O, 'o1', 'going'); await answer('r7', B, 'o1', 'going');
    res = await now(); v = view(res);
    ok('owners and admins answer like anybody; the count is the real one, oldest answer first', v.attendeeCount === 3 && eq(v.attendees, [C.did, O.did, B.did]) && v.myRsvp === 'going', v);
    ok('nobody who is not going is handed out: not the maybe, not the not going', !JSON.stringify(v).includes(A.did) && !JSON.stringify(v).includes(N.did), v);
    ok('the event and its answers are no row of the reel, no row of the chat and no count of broken or waiting posts', FD.feedPage(res, PX, {}, NOW).postcards.length === 0 && FD.chatPage(res, PX, {}).postcards.length === 0 && res.broken === 0 && res.waiting === 0 && FD.noteOf(res) === '', [res.broken, res.waiting, FD.noteOf(res)]);
    ok('one card (cardOf) refuses an event and an answer in words that say it is not a postcard', /not a postcard/.test(FD.cardOf(res, PX, id.o1).error || '') && /not a postcard/.test(FD.cardOf(res, PX, id.r1).error || ''));
    // an edit keeps the answers; the editor may be another owner or an admin
    await tell('b1', B, { title: 'Seed swap (moved)', start: FUT2, where: 'Library', of: id.o1 });
    res = await now(); v = view(res);
    ok('an edit by an admin that names the event keeps the answers: new words and time, the same id, three still going', res.event.title === 'Seed swap (moved)' && res.event.start === FUT2 && res.event.at === Date.UTC(2099, 6, 2, 16, 30, 0) && res.event.root === id.o1 && res.event.id === id.b1 && v.id === id.o1 && v.attendeeCount === 3, [res.event, v]);
    await tell('a2', A, { title: 'A MEMBER TRIES', start: FUT, of: id.o1 });
    res = await now();
    ok('an edit by a member is nobody\'s: the event is as it was', res.event.title === 'Seed swap (moved)' && res.event.id === id.b1, res.event);
    // an entry with no "of", or a stale one, is a NEW event: the answers to the old one do not carry over
    await tell('o2', O, { title: 'Bulb sale', start: FUT });
    res = await now(); v = view(res);
    ok('an entry that names nothing begins a new event: new id, no answers', res.event.title === 'Bulb sale' && res.event.root === id.o2 && v.id === id.o2 && v.attendeeCount === 0 && v.maybeCount === 0 && v.myRsvp === null && v.location === '', [res.event, v]);
    await answer('r8', C, 'o1', 'going');
    res = await now();
    ok('an answer to the OLD event, sent after the new one began, counts for nothing', view(res).attendeeCount === 0 && res.event.answers.length === 0, res.event);
    await tell('b2', B, { title: 'Late edit of the old one', start: FUT, of: id.o1 });
    res = await now();
    ok('an edit that names the OLD event is a new event, not an edit of the current one', res.event.title === 'Late edit of the old one' && res.event.root === id.b2 && res.event.answers.length === 0, res.event);
    await tell('o3', O, { title: 'Bulb sale', start: FUT, of: id.b2 });
    await answer('r9', A, 'b2', 'maybe');
    res = await now(); v = view(res);
    ok('and an answer to that event (named by its root, not by the entry that holds the words now) counts', v.id === id.b2 && v.maybeCount === 1 && res.event.title === 'Bulb sale', [res.event, v]);
    // removal
    await tell('a3', A, { none: true });
    res = await now();
    ok('a removal by a member takes nothing away', res.event && res.event.title === 'Bulb sale');
    await tell('o4', O, { none: true });
    res = await now();
    ok('a removal by an owner takes the event away: null, and the feed answer says none', res.event === null && FD.feedPage(res, PX, {}, NOW).event === null);
    await answer('r10', C, 'b2', 'going');
    await tell('o5', O, { title: 'Back again', start: FUT, of: id.b2 });
    res = await now();
    ok('an entry that names the event that was removed starts a new one: the answers to the removed one do not come back', res.event.title === 'Back again' && res.event.root === id.o5 && res.event.answers.length === 0, res.event);
    // by the role the host saw: an ordinary member made an owner later (the removal of somebody makes a key change due and the host then takes no post, so it comes last)
    await tell('a4', A, { title: 'A MEMBER, LATE', start: FUT });
    await take(h, O, 'owner-add', { did: A.did });
    res = await now();
    ok('a person made an owner afterwards does not bring an old event of theirs to life: it is the latest event entry and still not the event', res.event.title === 'Back again', res.event);
    await tell('a5', A, { title: 'By a new owner', start: FUT, of: id.o5 });
    res = await now();
    ok('...and one they write once they are an owner counts (an edit of the event, so the same root)', res.event.title === 'By a new owner' && res.event.root === id.o5, res.event);
    // people leave
    await answer('r11', A, 'o5', 'going'); await answer('r12', C, 'o5', 'going'); await answer('r13', N, 'o5', 'maybe');
    res = await now(); v = view(res);
    ok('three answers to the event', v.attendeeCount === 2 && v.maybeCount === 1, v);
    await take(h, O, 'member-remove', { did: C.did });
    res = await now(); v = view(res);
    ok('a person taken out of the constellation stops counting: their going is gone, the others stay', v.attendeeCount === 1 && eq(v.attendees, [A.did]) && v.maybeCount === 1, v);
    // the rule on its own, with items made by hand
    const EVN = (seq, role, ev, author) => ({ state: 'event', seq, id: 'e' + seq, role, author: author || 'did:o', event: ev });
    const RS = (seq, event, what, author) => ({ state: 'rsvp', seq, id: 'a' + seq, author, rsvp: { event, what } });
    const info = { members: { 'did:o': { role: 'owner', seq: 1 }, 'did:m': { role: 'member', seq: 2 }, 'did:n': { role: 'member', seq: 3 } } };
    const ev = (t, o) => Object.assign({ title: t, start: FUT }, o || {});
    ok('eventState: nothing at all, or only members\' events and other kinds, give no event', FD.eventState([], info, PX) === null && FD.eventState([EVN(1, 'member', ev('x'))], info, PX) === null && FD.eventState([EVN(1, undefined, ev('x')), EVN(2, 'Owner', ev('x'))], info, PX) === null && FD.eventState([Object.assign(EVN(1, 'owner', ev('x')), { state: 'about' })], info, PX) === null);
    ok('eventState: the highest seq among owner and admin entries, whatever the order of the list', FD.eventState([EVN(5, 'owner', ev('five')), EVN(2, 'admin', ev('two')), EVN(9, 'member', ev('nine')), EVN(4, 'admin', ev('four'))], info, PX).title === 'five');
    ok('eventState: an answer that came BEFORE the entry that began the event (a lower number) does not count, one after does', FD.eventState([EVN(5, 'owner', ev('x')), RS(3, 'e5', 'going', 'did:m'), RS(7, 'e5', 'going', 'did:n')], info, PX).answers.length === 1 && FD.eventState([EVN(5, 'owner', ev('x')), RS(3, 'e5', 'going', 'did:m'), RS(7, 'e5', 'going', 'did:n')], info, PX).answers[0].did === 'did:n');
    ok('eventState: an answer by somebody who is not in the constellation is not counted', FD.eventState([EVN(1, 'owner', ev('x')), RS(2, 'e1', 'going', 'did:stranger')], info, PX).answers.length === 0);
    ok('eventState: the latest answer of a person decides whatever the order of the list, and the answers come oldest first', (() => { const st = FD.eventState([RS(6, 'e1', 'maybe', 'did:m'), EVN(1, 'owner', ev('x')), RS(3, 'e1', 'going', 'did:m'), RS(4, 'e1', 'going', 'did:n')], info, PX); return eq(st.answers.map((a) => [a.did, a.what]), [['did:n', 'going'], ['did:m', 'maybe']]); })());
    ok('eventState: an entry whose start is not a time is not an event (an earlier good one stays)', FD.eventState([EVN(1, 'owner', ev('good')), EVN(2, 'owner', ev('bad', { start: 'soon' }))], info, PX).title === 'good');
    ok('eventState: an edit with no place leaves the place empty (it is a text, never missing)', FD.eventState([EVN(1, 'owner', ev('x', { where: 'here' })), EVN(2, 'owner', ev('x', { of: 'e1' }))], info, PX).where === '');
    ok('eventState: a person called __proto__ or constructor is nobody', FD.eventState([EVN(1, 'owner', ev('x')), RS(2, 'e1', 'going', '__proto__'), RS(3, 'e1', 'going', 'constructor')], info, PX).answers.length === 0);
    // when it is over
    const st2 = FD.eventState([EVN(1, 'owner', ev('x'))], info, PX);
    ok('eventView: an event is shown until its start and not after (the kernel\'s own host shows the next event whose start is not in the past)', FD.eventView(st2, 'did:m', FUT_MS - 1) !== null && FD.eventView(st2, 'did:m', FUT_MS) !== null && FD.eventView(st2, 'did:m', FUT_MS + 1) === null);
    ok('eventView: nothing in, nothing out', FD.eventView(null, 'did:m', 0) === null && FD.eventView(undefined, 'did:m', 0) === null);
    ok('eventView gives a copy: changing what was handed out changes nothing held', (() => { const a = FD.eventView(st2, 'did:m', 0); a.title = 'changed'; a.attendees.push('x'); return FD.eventView(st2, 'did:m', 0).title === 'x' && st2.title === 'x'; })());
    ok('eventView hands out no more than four faces and counts every person going', (() => { const big = { root: 'r', title: 't', start: FUT, where: '', at: FUT_MS, answers: [1, 2, 3, 4, 5, 6].map((n) => ({ did: 'did:p' + n, what: 'going', seq: n })) }; const g = FD.eventView(big, 'did:p6', 0); return g.attendees.length === 4 && g.attendeeCount === 6 && g.myRsvp === 'going' && FD.MAX_FACES === 4; })());
    // the answer is the shell's: no key, id of the constellation, or DID of anybody who is not going
    ok('what the world is handed holds no key, no constellation id and no seal', !JSON.stringify(FD.feedPage(res, PX, {}, NOW)).includes(cx) && !/sealed|"key"/.test(JSON.stringify(FD.feedPage(res, PX, {}, NOW).event)));
    ok('the feed page without a clock reads the real one: an event in 2099 is still shown', FD.feedPage(res, PX, {}).event !== null && FD.feedPage(res, PX, {}).event.title === 'By a new owner');
    ok('a past event is not on the feed page: with a clock after it, the field is null', FD.feedPage(res, PX, {}, FUT_MS + 10 * 365 * 24 * HOUR).event === null);
    // not in a plain constellation, not in a room: no member, and the posts are not looked for as events there
    const rm = newHost('mill-room');
    await take(rm, O, 'genesis', { name: 'mill-room', host: HOST, policy: { join: 'invite', sealed: true }, parent: 'mill' });
    const rm1 = await ep.makeEpoch({ space: rm.cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did]) });
    await take(rm, O, 'epoch', rm1.body, { copies: rm1.copies });
    await take(rm, O, 'post', await PX.sealEvent(rm1.key, { space: rm.cx, epoch: 1, author: O.did }, { title: 'in a cluster', start: FUT }));
    const rres = await FD.gather({ reader: (await readHost(rm, 'mill-room')).reader, keys: { get: async (sp, n) => (n === 1 ? new Uint8Array(rm1.key) : null) }, post: PX, viewer: O.did });
    ok('a cluster keeps no next event: its read has none and its feed page has no event member', rres.event === undefined && !('event' in FD.feedPage(rres, PX, {}, NOW)));
    const pub = newHost('open-mill');
    await take(pub, O, 'genesis', { name: 'open-mill', host: HOST, policy: { join: 'open' } });
    const pres = await FD.gather({ reader: (await readHost(pub, 'open-mill')).reader, keys: {}, post: PX, viewer: O.did });
    ok('a constellation that is not private has no event until an owner or an admin sets one: null, and the feed answer carries it', pres.event === null && FD.feedPage(pres, PX, {}, NOW).event === null);
    // a device that holds no key cannot tell: nothing is known and the posts wait
    const nokey = await FD.gather({ reader: (await readHost(h, 'mill')).reader, keys: { get: async () => null }, post: PX, viewer: O.did });
    ok('a device that holds no key knows of no event (it cannot tell which post is one) and says the posts wait', nokey.event === null && nokey.waiting > 10 && FD.noteOf(nokey).length > 0, [nokey.event, nokey.waiting]);
  });

  await section('a place on a card: it reaches the envelope for drawing as the card\'s location, for the feed, one card and the replies, and only from a sealed card that names one', async () => {
    const h = newHost('spotted'), MARK = 2 * MIN;
    await take(h, O, 'genesis', { name: 'spotted', host: HOST, policy: { join: 'invite', sealed: true } });
    await take(h, O, 'member-add', { did: A.did });
    const cx = h.cx;
    const m1 = await ep.makeEpoch({ space: cx, epoch: 1, prev: null, reason: 'create', history: false, recipients: sealTo([O.did, A.did]) });
    await take(h, O, 'epoch', m1.body, { copies: m1.copies });
    const ctx1 = (P) => ({ space: cx, epoch: 1, author: P.did });
    const id = {};
    const cardPost = async (label, P, c) => { h.tick(MARK); id[label] = (await take(h, P, 'post', await PX.sealPost(m1.key, ctx1(P), c))).id; };
    await cardPost('here', O, card('Bay views', { title: 'Bay', place: '849VQH00+' }));
    await cardPost('nowhere', A, card('No place on this one'));
    await cardPost('reply', A, card('An answer', { replyTo: { id: id.here } }));
    const keys = { get: async (space, n) => (n === 1 ? new Uint8Array(m1.key) : null) };
    const res = await FD.gather({ reader: (await readHost(h, 'spotted')).reader, keys, post: PX, viewer: O.did });
    const page = FD.feedPage(res, PX, {});
    const byId = (i) => page.postcards.find((p) => p.objId === i);
    ok('a card that names a place has it on its envelope as state.location, the square\'s code', byId(id.here) && byId(id.here).envelope.state.location === '849VQH00+', byId(id.here) && byId(id.here).envelope.state);
    ok('a card that names none has no location (not an empty one)', byId(id.nowhere) && !('location' in (byId(id.nowhere).envelope.state || {})), byId(id.nowhere) && byId(id.nowhere).envelope.state);
    ok('the row keeps its four members, so a screen that knows the row is not broken by a place', eq(Object.keys(byId(id.here)).sort(), ['envelope', 'objId', 'reactions', 'replies']));
    ok('one card and the replies of a post carry the same', FD.cardOf(res, PX, id.here).postcard.envelope.state.location === '849VQH00+' && !('location' in (FD.repliesPage(res, PX, id.here, {}).postcards[0].envelope.state || {})));
    ok('the answer holds the code only as the location (no other member names it)', (JSON.stringify(page).match(/849VQH00\+/g) || []).length === 1, JSON.stringify(page).length);
    // a card with a place put into a constellation that is not private is not taken by the reader
    const pub = newHost('open-spot');
    await take(pub, O, 'genesis', { name: 'open-spot', host: HOST, policy: { join: 'open' } });
    await take(pub, O, 'post', { kind: 'card', card: card('public, no place') });
    await take(pub, O, 'post', { kind: 'card', card: card('public, with a place', { place: '849VQH00+' }) });
    const pres = await FD.gather({ reader: (await readHost(pub, 'open-spot')).reader, keys: {}, post: PX, viewer: O.did });
    const ppage = FD.feedPage(pres, PX, {});
    ok('a public card with a place is dropped by the reader\'s own check, and the one without is shown', ppage.postcards.length === 1 && !('location' in (ppage.postcards[0].envelope.state || {})), ppage.postcards.map((p) => p.envelope.state));
  });


  // ------------------------------------------------------------------------------------------------------------------------------------------------
  await section('what a PUBLIC constellation says about itself, its next event and the answers to it: notes in the clear, read with no key, by the role the host saw', async () => {
    const h = newHost('plaza'), MARK = 2 * MIN, FUT = '2099-06-01T18:00:00+00:00', FUT2 = '2099-07-02T09:30:00-07:00';
    await take(h, O, 'genesis', { name: 'plaza', host: HOST, policy: { join: 'open' } });
    await take(h, O, 'member-add', { did: A.did, role: 'admin' });
    await take(h, B, 'member-join', {}); await take(h, C, 'member-join', {});
    const id = {}, note = async (label, P, obj, o) => { h.tick(MARK); id[label] = (await take(h, P, 'post', PX.noteBody(obj), o)).id; return id[label]; };
    const about = (text) => PX.aboutOf({ text }), ev = (e) => PX.eventOf(e), rsvp = (root, what) => PX.rsvpOf({ event: id[root] || root, what });
    const now = async (viewer, o) => FD.gather({ reader: (await readHost(h, 'plaza', o)).reader, keys: {}, post: PX, viewer: viewer || O.did });
    const NOW = Date.now();
    let res = await now();
    ok('(setup) the log is read to the end by the real reader, and nothing has been written yet: an empty description and no event', res.sealed === false && res.space.isPrivate === false && res.space.about === '' && res.event === null && res.items.length === 0, [res.space, res.event]);
    // the description
    await note('m1', B, about('BY A MEMBER'));
    res = await now();
    const g0 = (await readHost(h, 'plaza')).reader;
    ok('a description by an ordinary member is refused by the rule (disputed, in the host\'s words) and changes nothing', res.space.about === '' && g0.info().disputed.length === 1 && /Only an owner or an admin may change what a constellation says about itself/.test(g0.info().disputed[0].error) && g0.notes().length === 0, g0.info().disputed);
    await note('o1', O, about('Seeds, swaps and slow Saturdays.'));
    res = await now();
    ok('the owner\'s description is the constellation\'s, read with no key at all', res.space.about === 'Seeds, swaps and slow Saturdays.' && res.waiting === 0 && res.broken === 0, res.space);
    await note('a1', A, about('The admin changed it.'));
    res = await now();
    ok('an admin\'s later description replaces it (the latest of the owners and the admins decides)', res.space.about === 'The admin changed it.', res.space);
    await note('o2', O, about(''));
    res = await now();
    ok('an empty description by an owner takes it away, and the older ones do not come back', res.space.about === '', res.space);
    await note('o3', O, about('Back again.'));
    ok('...and a later one is shown', (await now()).space.about === 'Back again.');
    // the event
    await note('m2', C, ev({ title: 'BY A MEMBER', start: FUT }));
    res = await now();
    ok('an event by an ordinary member is refused by the rule (disputed) and there is none', res.event === null && (await readHost(h, 'plaza')).reader.info().disputed.filter((d) => /set the next event/.test(d.error)).length === 1);
    await note('e1', O, ev({ title: 'Seed swap', start: FUT, where: 'Elm Street hall' }));
    res = await now();
    ok('the owner\'s event is the constellation\'s: title, start, place and the id the answers name', res.event && res.event.title === 'Seed swap' && res.event.start === FUT && res.event.where === 'Elm Street hall' && res.event.root === id.e1 && res.event.answers.length === 0, res.event);
    await note('r1', A, rsvp('e1', 'going')); await note('r2', B, rsvp('e1', 'maybe')); await note('r3', C, rsvp('e1', 'not_going'));
    res = await now(B.did);
    let v = FD.eventView(res.event, B.did, NOW);
    ok('answers of members count by person, read in the clear: A going, B maybe, C not going; the viewer\'s own is B\'s', v.attendeeCount === 1 && v.maybeCount === 1 && eq(v.attendees, [A.did]) && v.myRsvp === 'maybe', v);
    await note('r4', B, rsvp('e1', 'going'));
    res = await now(B.did); v = FD.eventView(res.event, B.did, NOW);
    ok('the latest answer of a person decides: B changed to going', v.attendeeCount === 2 && v.maybeCount === 0 && v.myRsvp === 'going', v);
    await note('r5', N, rsvp('e1', 'going'));
    res = await now();
    ok('an answer by somebody who is not in the constellation is refused (disputed) and does not count', FD.eventView(res.event, O.did, NOW).attendeeCount === 2 && (await readHost(h, 'plaza')).reader.info().disputed.some((d) => /Only a member may post/.test(d.error)));
    await note('e2', A, ev({ title: 'Seed swap (moved)', start: FUT2, where: 'Library', of: id.e1 }));
    res = await now(); v = FD.eventView(res.event, O.did, NOW);
    ok('an edit by an admin that names the event keeps the answers: new words and time, the same id, two still going', res.event.title === 'Seed swap (moved)' && res.event.root === id.e1 && res.event.id === id.e2 && v.id === id.e1 && v.attendeeCount === 2, [res.event, v]);
    await note('e3', O, ev({ title: 'Bulb sale', start: FUT }));
    res = await now(); v = FD.eventView(res.event, O.did, NOW);
    ok('an event that names nothing begins a new one: new id, nobody has answered it', res.event.root === id.e3 && v.attendeeCount === 0 && v.myRsvp === null, [res.event, v]);
    await note('e4', O, ev({ none: true }));
    res = await now();
    ok('taking the event away leaves none, and its answers are not shown for a later one', res.event === null && FD.feedPage(res, PX, {}, NOW).event === null);
    // not shown where a card is, counted nowhere
    await put_card();
    async function put_card() { h.tick(MARK); id.c1 = (await take(h, A, 'post', { kind: 'card', card: card('A real card among the notes', { title: 'Hello' }) })).id; }
    res = await now();
    const feed = FD.feedPage(res, PX, {}, NOW);
    ok('the notes are no row of the reel, no row of the chat (which holds only the card), no broken post, no plain text and no word in the reel\'s note; the card is the one row', feed.postcards.length === 1 && feed.postcards[0].objId === id.c1 && FD.chatPage(res, PX, {}).postcards.length === 1 && res.broken === 0 && res.waiting === 0 && res.texts === 0 && FD.noteOf(res) === '', [feed.postcards.length, res.broken, res.texts, FD.noteOf(res)]);
    ok('one card (cardOf) refuses a note in words that say it is not a postcard, and a reply cannot be to a note', FD.cardOf(res, PX, id.o1).error === 'That post is not a postcard.' && FD.repliesPage(res, PX, id.o1, {}).error !== undefined);
    ok('who began it is still the owner, and the space the world is handed holds no DID, id or key', res.creator === O.did && !/did:keo/.test(JSON.stringify(res.space)) && typeof res.space.about === 'string');
    // what the reader keeps
    const r = (await readHost(h, 'plaza')).reader, kept = r.notes();
    ok('the reader keeps the notes that counted, oldest first, each with the author of the checked statement and the role that author had when the host took it', kept.length === 12 && kept.every((k, i) => i === 0 || k.seq > kept[i - 1].seq) && kept.find((k) => k.id === id.a1).role === 'admin' && kept.find((k) => k.id === id.o1).role === 'owner' && kept.find((k) => k.id === id.r2).role === 'member' && kept.find((k) => k.id === id.r2).author === B.did, kept.map((k) => k.role));
    ok('what it hands out is fresh every time: changing it changes nothing inside', (() => { const a = r.notes(); a[0].note.text = 'changed'; a[0].role = 'owner'; a.length = 0; const b = r.notes(); return b.length === 12 && b[0].note.kind === 'about' && b[0].note.text === 'Seeds, swaps and slow Saturdays.' && b[0].role === 'owner'; })());
    const tiny = (await readHost(h, 'plaza', { maxPostBytes: 1 })).reader;
    ok('with a bound too small for any note the newest one is held and the older are counted as let go; the log is still read in full', tiny.notes().length === 1 && tiny.notesDropped === 11 && tiny.seq === r.seq && tiny.head === r.head, [tiny.notes().length, tiny.notesDropped]);
    const squeezed = await now(O.did, { maxPostBytes: 1 });
    ok('the feed says older posts were let go when notes were (the reel\'s note names them)', squeezed.dropped >= 11 && /older post/.test(FD.noteOf(squeezed)), [squeezed.dropped, FD.noteOf(squeezed)]);
    // a reader with no notes (an older one) says no description and no event, and does not throw
    const bare = { info: () => r.info(), cards: () => [], cardsDropped: 0, textPosts: 0 };
    const old = await FD.gather({ reader: bare, keys: {}, post: PX, viewer: O.did });
    ok('a reader that holds no notes at all gives an empty description and no event (and nothing is thrown)', old.space.about === '' && old.event === null);
    // a note that is not one: the reader re-checks what it kept
    const liar = { info: () => r.info(), cards: () => [], cardsDropped: 0, textPosts: 0, notes: () => [{ id: 'q'.repeat(43), seq: 99, author: O.did, receivedAt: new Date().toISOString(), role: 'owner', note: { v: 1, kind: 'about', text: 'x', extra: true } }], notesDropped: 0 };
    const lied = await FD.gather({ reader: liar, keys: {}, post: PX, viewer: O.did });
    ok('a kept note that is not exactly one is counted as broken and changes nothing', lied.broken === 1 && lied.space.about === '' && lied.items[0].state === 'broken', [lied.broken, lied.items]);
    // the role the reader kept decides in the feed too, whatever a reader hands over: the host and the reducer already refuse such a note, so this is a layer of its own (a reader that
    // was wrong, or a stand-in), and notes come out in the order the host numbered them even if a reader gives them in another
    const nowIso = new Date().toISOString(), nid = (c) => c.repeat(43);
    const standIn = (notes) => ({ info: () => r.info(), cards: () => [], cardsDropped: 0, textPosts: 0, notesDropped: 0, notes: () => notes });
    const byMember = await FD.gather({ reader: standIn([
      { id: nid('m'), seq: 90, author: B.did, receivedAt: nowIso, role: 'member', note: { v: 1, kind: 'about', text: 'BY A MEMBER' } },
      { id: nid('n'), seq: 91, author: B.did, receivedAt: nowIso, role: 'member', note: { v: 1, kind: 'event', title: 'By a member', start: FUT } }]), keys: {}, post: PX, viewer: O.did });
    ok('a kept description or event whose author was only a member when the host took it counts for nothing in the feed', byMember.space.about === '' && byMember.event === null && byMember.broken === 0, [byMember.space.about, byMember.event]);
    const reversed = await FD.gather({ reader: standIn([
      { id: nid('y'), seq: 96, author: O.did, receivedAt: nowIso, role: 'owner', note: { v: 1, kind: 'about', text: 'SECOND' } },
      { id: nid('x'), seq: 95, author: A.did, receivedAt: nowIso, role: 'admin', note: { v: 1, kind: 'about', text: 'FIRST' } }]), keys: {}, post: PX, viewer: O.did });
    ok('two descriptions handed over in the wrong order: the higher number wins, as the host numbered them', reversed.space.about === 'SECOND', reversed.space.about);
    // a cluster keeps none
    const rm = newHost('plaza-room');
    await take(rm, O, 'genesis', { name: 'plaza-room', host: HOST, policy: { join: 'open' }, parent: 'plaza' });
    await take(rm, O, 'post', PX.noteBody(about('words in a room')));
    const rr = (await readHost(rm, 'plaza-room')).reader;
    const rres = await FD.gather({ reader: rr, keys: {}, post: PX, viewer: O.did });
    ok('a cluster keeps no description or event in the clear either: the entry is disputed in the host\'s words, and its space has no such member', rr.info().disputed.length === 1 && /cluster does not keep/.test(rr.info().disputed[0].error) && rres.space.room === true && !('about' in rres.space) && rres.event === undefined, [rr.info().disputed, rres.space]);
    // a body that is not exactly a note
    const hb = newHost('plaza-bad');
    await take(hb, O, 'genesis', { name: 'plaza-bad', host: HOST, policy: { join: 'open' } });
    const bad = [{ kind: 'note' }, { kind: 'note', note: {} }, { kind: 'note', note: { v: 1, kind: 'about', text: 'x' }, extra: 1 }, { kind: 'note', note: { v: 1, kind: 'about', text: 'x'.repeat(301) } },
      { kind: 'note', note: { v: 1, kind: 'event', title: 'T', start: '2099-06-01T18:00:00Z' } }, { kind: 'note', note: { v: 1, kind: 'rsvp', event: 'short', what: 'going' } }, { kind: 'note', note: { v: 1, kind: 'react', post: 'z'.repeat(43), what: 'star', on: true } },
      { kind: 'note', note: { v: 1, kind: 'chat', text: 'hi' } }, { kind: 'note', note: { v: 2, kind: 'about', text: 'x' } }, { kind: 'note', note: 'about' }];
    for (const b of bad) await take(hb, O, 'post', b);
    const gb = (await readHost(hb, 'plaza-bad')).reader;
    ok('ten bodies that are not exactly a note (missing, empty, an extra member, too long, a time with no offset, a bad event id, a reaction, a line of chat, another version, a word) are each refused, and none is kept', gb.info().disputed.length === 10 && gb.notes().length === 0 && gb.info().disputed.every((d) => d.error === 'That is not a post.'), gb.info().disputed.map((d) => d.error));
  });

  console.log((failed ? 'FAILED' : 'ok') + ' ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('the test stopped: ' + (e && e.stack)); process.exit(1); });
