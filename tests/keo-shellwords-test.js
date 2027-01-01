// No browser: the shell's own sentences about how often the passkey is asked (shell/shell.js, shell/keo-restore.js), read as TEXT.
// An identity with post-quantum keys is asked twice where a classical one is asked once (a restore, a sign-in, a certificate for a host), so a sentence that says "once" and
// nothing more is wrong for it. This reads the source, so it only shows that the words are there, not that a question carrying them is shown: the questions that have a browser
// test (restore, claim, leave, move, the first read of a host, the keys section) are checked there by what the page really shows.
// Usage: node tests/keo-shellwords-test.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'shell');
let passed = 0, failed = 0;
const check = (name, ok, detail) => { if (ok) passed++; else failed++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (!ok && detail !== undefined ? '  -> ' + JSON.stringify(detail).slice(0, 400) : '')); };
const shell = fs.readFileSync(path.join(root, 'shell.js'), 'utf8').replace(/\r\n/g, '\n');
const restore = fs.readFileSync(path.join(root, 'keo-restore.js'), 'utf8').replace(/\r\n/g, '\n');
const cxview = fs.readFileSync(path.join(root, 'keo-cxview.js'), 'utf8').replace(/\r\n/g, '\n');

const KEYS = ' (twice if your identity has quantum-safe keys)';
// every "passkey is asked once" / "at most once" for a certificate for a host carries the words for an identity with keys
// (a line of comment is not a sentence a person reads; the restore's own 'Your passkey is asked once.' is the answer for a classical file and is checked below)
const lineOf = (i) => { const a = shell.lastIndexOf('\n', i) + 1, b = shell.indexOf('\n', i); return shell.slice(a, b < 0 ? undefined : b); };
const once = [...shell.matchAll(/[Pp]asskey is asked (?:at most )?once(?!\s*\(twice if your identity has quantum-safe keys\))/g)]
  .filter((m) => !/^\s*\/\//.test(lineOf(m.index)) && !/^\.'\) \+ ' keo makes a new key/.test(shell.slice(m.index + m[0].length, m.index + m[0].length + 40)));
check('no sentence says the passkey is asked once (or at most once) without the words for an identity with quantum-safe keys', once.length === 0, once.map((m) => shell.slice(Math.max(0, m.index - 40), m.index + 90)));
const withKeys = shell.split('asked once' + KEYS + ' to vouch').length - 1 + shell.split('asked at most once' + KEYS + ', to vouch').length - 1;
check('the sentences that carry those words are there (the host questions: twenty of them, the publish question being the last and the description question the newest)', withKeys === 20, withKeys);
const moves = [...shell.matchAll(/asked up to twice, once for each host(?!\s*\(up to four times if your identity has quantum-safe keys\))/g)];
check('the move question says up to four times for an identity with keys', moves.length === 0 && shell.indexOf('up to twice, once for each host (up to four times if your identity has quantum-safe keys).') > 0, moves.length);
check('the restore question says twice for a file of an identity with keys and once for another, chosen by the file', /\(d\.pq \? 'Your passkey is asked twice: once to unlock the identity and once to approve the new key for this webputer\.' : 'Your passkey is asked once\.'\)/.test(shell));
check('the restore reader keeps whether a file is of an identity with keys, from the file\'s version, and hands it to the shell only', /pq: b\.v === 2 \}/.test(restore) && /pq: en\.pq === true \}/.test(restore) && /pq: it\.pq === true, folder/.test(restore) && !/pq:/.test(restore.slice(restore.indexOf('byDid[en.did].copies.push'), restore.indexOf('byDid[en.did].copies.push') + 160)));
// the questions of the next event are worded in keo-cxview.js (so a test can read them): the sentence is defined once, with the words for an identity with keys, and both questions use it
const evOnce = [...cxview.matchAll(/[Pp]asskey is asked (?:at most )?once(?!\s*\(twice if your identity has quantum-safe keys\))/g)].filter((m) => !/^\s*\/\//.test(cxview.slice(cxview.lastIndexOf('\n', m.index) + 1, m.index)));
check('keo-cxview.js has no sentence that says the passkey is asked once without the words for an identity with keys', evOnce.length === 0, evOnce.length);
check('the sentence of the next event\'s questions is defined once, with those words, and both questions (set, change or take away; answer) end with it', cxview.split("var EV_PASSKEY = 'Your passkey is asked at most once" + KEYS + ", to vouch for this device to that host.';").length === 2 && cxview.split('EV_PASSKEY').length - 1 === 4);       // the definition, the set question, and the answer question in its two forms (sealed, and public)
check('the shell asks the two questions of the next event with the words that cxview makes (and no passkey sentence of its own for them)', /keoCxViewLogic\.eventSetText\(/.test(shell) && /keoCxViewLogic\.eventAnswerText\(/.test(shell));
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
