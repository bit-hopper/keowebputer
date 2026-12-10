// Test (run with no browser) for shell/keo-cxroom.js: the settings of a room the host enforces and the look it is drawn with. Pure rules over plain data.
// That the HOST (keo-server lib/clog.js) and the shell's reducer (keo-cxstate.js) use these rules the same way is tested in keo-server tests/cxstate-agreement.test.js.
// Usage: node keo-cxroom-test.js
const path = require('path');
const cr = require(path.join(__dirname, '..', 'shell', 'keo-cxroom.js'));
let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (!cond) { failed++; console.error('FAIL ' + name + (extra ? ' ' + extra : '')); process.exitCode = 1; } else { passed++; console.log('ok   ' + name); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- the settings
ok('nothing on is fine', cr.mechanicsError({}) === null && cr.mechanicsError({ voice: false, video: false, ephemeral: false }) === null);
ok('voice, voice and video, and ephemeral are fine', cr.mechanicsError({ voice: true }) === null && cr.mechanicsError({ voice: true, video: true }) === null && cr.mechanicsError({ ephemeral: true }) === null);
ok('video needs voice', /voice too/.test(cr.mechanicsError({ video: true })) && /voice too/.test(cr.mechanicsError({ voice: false, video: true })));
for (const v of ['yes', 1, 0, null, [], {}]) ok('a setting that is ' + JSON.stringify(v) + ' is refused', /not a kind of room/.test(cr.mechanicsError({ voice: v })) && /not a kind of room/.test(cr.mechanicsError({ ephemeral: v })));
ok('settings that are not an object are refused', ['x', 5, null, undefined, []].every((v) => /not a kind of room/.test(cr.mechanicsError(v))));
ok('other fields are not its business (the caller checks the keys)', cr.mechanicsError({ voice: true, title: 'x', sealed: {} }) === null);
ok('mechanicsOf keeps only what is on', eq(cr.mechanicsOf({ voice: true, video: false, ephemeral: true, title: 'x' }), { voice: true, ephemeral: true }) && eq(cr.mechanicsOf({}), {}) && eq(cr.mechanicsOf({ voice: false }), {}));
ok('mechanicsOf does not take a prototype key or a stray field', eq(cr.mechanicsOf(JSON.parse('{"__proto__":{"voice":true},"voice":true}')), { voice: true }) && ({}).voice === undefined);

// ---- the look
ok('an empty look is a look with nothing on it', cr.lookError({}) === null);
ok('a title, an activity line and a pin', cr.lookError({ title: 'The Lounge', activity: 'Jamming', pinned: true }) === null && cr.lookError({ pinned: false }) === null);
ok('the limits are the kernel\'s: 80 and 40', cr.MAX_TITLE === 80 && cr.MAX_ACTIVITY === 40);
ok('a title of exactly 80 and an activity of exactly 40 are fine', cr.lookError({ title: 'x'.repeat(80), activity: 'y'.repeat(40) }) === null);
ok('one more is refused, with the limit in the words', /at most 80/.test(cr.lookError({ title: 'x'.repeat(81) })) && /at most 40/.test(cr.lookError({ activity: 'y'.repeat(41) })));
ok('empty text is refused, not taken as nothing', /cannot be empty/.test(cr.lookError({ title: '' })) && /cannot be empty/.test(cr.lookError({ activity: '' })));
ok('text that is not text is refused', ['title', 'activity'].every((k) => [5, null, true, [], {}].every((v) => /is text/.test(cr.lookError({ [k]: v })))));
ok('spaces at the start or end are refused, not trimmed', /spaces/.test(cr.lookError({ title: ' a' })) && /spaces/.test(cr.lookError({ activity: 'a ' })));
ok('a line break or another control character is refused', ['a\nb', 'a\rb', 'a\tb', 'a\u0000b', 'a\u007fb', 'a\u0085b', 'a\u2028b', 'a\u2029b'].every((s) => /one line/.test(cr.lookError({ title: s }))));
ok('letters of other scripts and emoji are fine', cr.lookError({ title: 'Salón de té ☕', activity: '会話' }) === null);
ok('a pin that is not yes or no is refused', ['yes', 1, null, []].every((v) => /yes or no/.test(cr.lookError({ pinned: v }))));
ok('a field that is not part of a look is refused (a cover is not one)', /not a look/.test(cr.lookError({ cover: 'data:image/png;base64,AAAA' })) && /not a look/.test(cr.lookError({ title: 'a', extra: 1 })));
ok('a look that is not an object is refused', ['x', 5, null, undefined, []].every((v) => /not a look/.test(cr.lookError(v))));
ok('lookOf rebuilds the look from its three fields only', eq(cr.lookOf({ title: 'a', pinned: true, extra: 1, v: 1 }), { title: 'a', pinned: true }));

// ---- a look opened from a sealed body
ok('an opened look has its version and kind and then the same fields', cr.openedLookError({ v: 1, kind: 'room-look', title: 'Hush', pinned: true }) === null && cr.openedLookError({ v: 1, kind: 'room-look' }) === null);
ok('...and nothing else', /not a look/.test(cr.openedLookError({ v: 1, kind: 'room-look', cover: 'x' })) && /not a look/.test(cr.openedLookError({ v: 2, kind: 'room-look' })) && /not a look/.test(cr.openedLookError({ v: 1, kind: 'postcard' })) && /not a look/.test(cr.openedLookError(null)));
ok('...and the same limits', /at most 80/.test(cr.openedLookError({ v: 1, kind: 'room-look', title: 'x'.repeat(81) })));
ok('the plaintext of the longest look fits the sealed limit', new TextEncoder().encode(JSON.stringify({ v: 1, kind: cr.LOOK_KIND, title: '𝔘'.repeat(40), activity: '𝔘'.repeat(20), pinned: true })).length < cr.MAX_LOOK_BYTES);
ok('even with every one of 80 and 40 characters four bytes long', new TextEncoder().encode(JSON.stringify({ v: 1, kind: cr.LOOK_KIND, title: '😀'.repeat(40) + '😀'.repeat(0), activity: '😀'.repeat(20), pinned: true })).length < cr.MAX_LOOK_BYTES);

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
