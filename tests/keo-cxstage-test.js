// Node test for the pure helpers of keo-cxstage.js (the stage of a call that has pictures): the pastel colour of a person's name pill, how many columns the gallery has, how many
// people each size draws, who is the lead in the speaker layout, and where a dragged circle may go. No browser. What the stage DRAWS and what a real click does is covered by
// tests/keo-cxstage-ui-test.js in the shell page; what feeds it is covered by tests/keo-cxcall-test.js.
// Usage: node keo-cxstage-test.js
const path = require('path');
const s = require(path.join(__dirname, '..', 'shell', 'keo-cxstage.js'));
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 300) : '')); process.exitCode = 1; return; }
  passed++;
};

// ---- the node build exports the helpers and draws nothing (there is no page)
ok('the file loads in Node and exports its helpers', typeof s.fillOf === 'function' && typeof s.colsFor === 'function' && typeof s.limitFor === 'function' && typeof s.leadOf === 'function' && typeof s.clampSpot === 'function');
ok('it does not offer a way to paint or to hide in Node', s.paint === undefined && s.hide === undefined && s.mode === undefined);
ok('the circles are 96 px and 40 px must stay in view', s.DISC === 96 && s.KEEP_VISIBLE === 40);

// ---- the colour of a name pill
ok('six pastel fills, the room window\'s own', s.FILLS.length === 6 && s.FILLS.join(' ') === '#ddd6fe #bbf7d0 #fef08a #fbcfe8 #bae6fd #fed7aa');
ok('a person keeps one colour', s.fillOf('did:keo:ann') === s.fillOf('did:keo:ann') && s.fillOf('') === s.fillOf(null) && s.fillOf(undefined) === s.fillOf(''));
ok('the colour is one of the six for any input', ['did:keo:a', 'did:keo:b', 'x', '', null, 5, '\u{1F600}'.repeat(40)].every((d) => s.FILLS.includes(s.fillOf(d))));
const seen = new Set(); for (let i = 0; i < 200; i++) seen.add(s.fillOf('did:keo:person-' + i));
ok('two hundred people use every colour (the hash spreads them)', seen.size === 6, seen.size);
ok('a long identity is hashed without throwing and stays inside the list', s.FILLS.includes(s.fillOf('d'.repeat(100000))));
ok('a known value worked by hand (djb2 of "a" is 5381 * 33 + 97 = 177670, which is 4 modulo 6): the colour of an identity must not move between versions', s.fillOf('a') === '#bae6fd');
ok('and a longer one agrees with a second, plain djb2 written here', s.fillOf('did:keo:ann') === s.FILLS[(() => { let h = 5381; for (const ch of 'did:keo:ann') h = (((h << 5) + h) + ch.charCodeAt(0)) | 0; return (h >>> 0) % 6; })()]);

// ---- columns
const cols = (n, big) => s.colsFor(n, big);
ok('compact: one picture alone fills the width, two or more make two columns', cols(0, false) === 1 && cols(1, false) === 1 && cols(2, false) === 2 && cols(4, false) === 2 && cols(9, false) === 2);
ok('big: one alone, two to four in two columns, five and more in three', cols(1, true) === 1 && cols(2, true) === 2 && cols(4, true) === 2 && cols(5, true) === 3 && cols(9, true) === 3 && cols(0, true) === 1);

// ---- how many are drawn
ok('compact draws four, the gallery nine, the speaker layout six, the circles everybody', s.limitFor('compact', 'gallery') === 4 && s.limitFor('big', 'gallery') === 9 && s.limitFor('big', 'speaker') === 6 && s.limitFor('circles', 'gallery') === 0 && s.limitFor('circles', 'speaker') === 0);
ok('the layout does not change the compact stage', s.limitFor('compact', 'speaker') === 4);
ok('a word that is no size is treated as big (the gallery)', s.limitFor('whatever', 'gallery') === 9 && s.limitFor(undefined, undefined) === 9);

// ---- the lead of the speaker layout
const L = [{ peer: 'me', you: true }, { peer: 'a' }, { peer: 'b' }, { peer: 'c' }];
ok('the pinned person leads', s.leadOf(L, 'c', 'b').peer === 'c');
ok('with no pin the one speaking leads', s.leadOf(L, null, 'b').peer === 'b');
ok('with neither, the first person who is not you leads', s.leadOf(L, null, null).peer === 'a');
ok('a pin on somebody who left falls back to the speaker', s.leadOf(L, 'gone', 'b').peer === 'b');
ok('a speaker who is not in the list falls back to the first other person', s.leadOf(L, null, 'gone').peer === 'a');
ok('you alone: you lead', s.leadOf([{ peer: 'me', you: true }], null, null).peer === 'me');
ok('you can be pinned or speaking and still lead', s.leadOf(L, 'me', null).peer === 'me' && s.leadOf(L, null, 'me').peer === 'me');
ok('an empty list has no lead and nothing throws', s.leadOf([], null, null) === null && s.leadOf([], 'x', 'y') === null);
ok('the pin wins over the speaker even when you are first in the list', s.leadOf(L, 'a', 'b').peer === 'a');

// ---- where a dragged circle may go
const view = { w: 1000, h: 700 }, base = { left: 24, top: 580 };
const at = (x, y) => s.clampSpot(base, { x, y }, view);
const same = (a, b) => a.x === b.x && a.y === b.y;
ok('a move that keeps the circle well inside is kept as asked', same(at(100, -200), { x: 100, y: -200 }));
ok('no move stays no move', same(at(0, 0), { x: 0, y: 0 }));
ok('to the right: at least 40 px stay on the screen', at(5000, 0).x === 1000 - 40 - 24 && base.left + at(5000, 0).x === 960);
ok('to the left: at least 40 px stay on the screen', at(-5000, 0).x === 40 - 96 - 24 && base.left + at(-5000, 0).x + 96 === 40);
ok('down: at least 40 px stay on the screen', at(0, 5000).y === 700 - 40 - 580 && base.top + at(0, 5000).y === 660);
ok('up: at least 40 px stay on the screen', at(0, -5000).y === 40 - 96 - 580 && base.top + at(0, -5000).y + 96 === 40);
ok('the two axes are clamped separately', same(at(5000, -5000), { x: 936, y: -636 }) && same(at(-5000, 5000), { x: -80, y: 80 }));
ok('the exact edge is allowed and one pixel past it is not', at(936, 0).x === 936 && at(937, 0).x === 936 && at(-80, 0).x === -80 && at(-81, 0).x === -80);
ok('the call does not change what it was given', (() => { const b = { left: 24, top: 580 }, o = { x: 9999, y: 9999 }, v = { w: 1000, h: 700 }; s.clampSpot(b, o, v); return b.left === 24 && b.top === 580 && o.x === 9999 && o.y === 9999 && v.w === 1000 && v.h === 700; })());
ok('a very small window still gives a spot (nothing throws, the answer is numbers)', (() => { const r = s.clampSpot({ left: 24, top: 24 }, { x: 10, y: 10 }, { w: 30, h: 30 }); return Number.isFinite(r.x) && Number.isFinite(r.y); })());

console.log((failed ? 'FAILED ' : 'ok ') + passed + ' passed, ' + failed + ' failed');
