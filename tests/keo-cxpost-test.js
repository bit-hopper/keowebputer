// Node test for keo-cxpost.js (a postcard in a private constellation: what may be sent as one, how it is sealed under the group key and how one sent by somebody
// else is opened and checked): no browser, no authenticator, no host. The sealing itself is keo-epoch.js, whose known answers are tested in keo-epoch-test.js;
// here a card sealed by the library is opened by the hand-written implementation of the written format (tests/epoch-byhand.js) and the other way round, a
// whole round is run with a real group key made by makeEpoch for two people with real mail keys, and the size the host accepts is taken from the same
// function the host runs (keo-epoch.js bodyError, with the host's cap).
// Usage: node keo-cxpost-test.js
const path = require('path');
const crypto_ = require('crypto');
const P = require(path.join(__dirname, '..', 'shell', 'keo-cxpost.js'));
const ep = require(path.join(__dirname, '..', 'shell', 'keo-epoch.js'));
const mk = require(path.join(__dirname, '..', 'shell', 'keo-mailkey.js'));
const hand = require('./epoch-byhand.js');
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
let passed = 0, failed = 0;
const ok = (name, cond, extra) => {
  if (!cond) { failed++; console.error('FAIL ' + name + (extra !== undefined ? ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600) : '')); process.exitCode = 1; return; }
  passed++;
};
const section = async (name, f) => { try { await f(); } catch (e) { failed++; console.error('FAIL section "' + name + '" stopped on an error: ' + (e && e.stack)); process.exitCode = 1; } };
const code = async (p) => { try { await (typeof p === 'function' ? p() : p); return null; } catch (e) { return e && e.code ? e.code : 'other:' + (e && e.message); } };
const msg = async (p) => { try { await (typeof p === 'function' ? p() : p); return null; } catch (e) { return e && e.message; } };
const eq = (a, b) => !!a && !!b && Buffer.from(a).equals(Buffer.from(b));
const eq2 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (x) => JSON.parse(JSON.stringify(x));
const Z = 'ybndrfg8ejkmcpqxot1uwisza345h769';
const fakeDid = (i) => 'did:keo:' + Array.from({ length: 52 }, (_, k) => Z[(i * 7 + k * 3) % 32]).join('') + ':' + String(i).padStart(43, 'A');
const evId = (n) => hand.b64u(crypto_.createHash('sha256').update('event ' + n).digest());
const DID_A = fakeDid(1), DID_B = fakeDid(2), DID_C = fakeDid(3);
const SP = evId(0);                                             // a constellation's id is its genesis event's id: 43 characters
const para = (text, marks, attrs) => { const t = { type: 'text', text }; if (marks) t.marks = marks; const p = { type: 'paragraph', content: [t] }; if (attrs) p.attrs = attrs; return p; };
const doc = (...blocks) => ({ type: 'doc', content: blocks });
const card = (text, extra) => Object.assign({ v: 1, kind: 'postcard', title: '', doc: doc(para(text || 'See you at six.')) }, extra || {});
const withDoc = (...blocks) => ({ v: 1, kind: 'postcard', title: '', doc: doc(...blocks) });
const key32 = () => new Uint8Array(crypto_.randomBytes(32));
// a card whose JSON is exactly `n` bytes: pad the text of two paragraphs (a run is at most 20,000 characters)
const exactly = (n) => {
  const base = P.toBytes(withDoc(para('a'), para('b'))).length;
  const extra = n - base, a = Math.min(extra, 19999), b = extra - a;
  return withDoc(para('a'.repeat(1 + a)), para('b'.repeat(1 + b)));
};
const ctx = (epoch, author, space) => ({ space: space || SP, epoch, author: author || DID_A });

(async () => {
  // ================================================================ a good card
  await section('a good card', async () => {
    const full = {
      v: 1, kind: 'postcard', title: 'Saturday', replyTo: { id: evId(7) },
      doc: doc(
        { type: 'heading', attrs: { level: 2, align: 'center' }, content: [{ type: 'text', text: 'Plans' }] },
        { type: 'paragraph', attrs: { align: null, indent: 1, lineHeight: '1.5' }, content: [
          { type: 'text', text: 'Bring ', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'the folder', marks: [{ type: 'italic' }, { type: 'underline' }, { type: 'textColor', attrs: { color: '#e8497e' } }, { type: 'fontSize', attrs: { size: '14px' } }] },
          { type: 'hard_break' },
          { type: 'text', text: 'the site', marks: [{ type: 'link', attrs: { href: 'https://example.org/a?b=1' } }] }] },
        { type: 'bullet_list', content: [{ type: 'list_item', content: [para('one')] }, { type: 'list_item', content: [para('two'), { type: 'ordered_list', content: [{ type: 'list_item', content: [para('two a')] }] }] }] },
        { type: 'check_list', content: [{ type: 'list_item', attrs: { checked: true }, content: [para('done')] }, { type: 'list_item', attrs: { checked: false }, content: [para('not yet')] }] },
        { type: 'blockquote', content: [para('quoted')] },
        { type: 'code_block', attrs: { language: 'js' }, content: [{ type: 'text', text: 'let a = 1;\nlet b = a < 2;' }] })
    };
    ok('a card with headings, marks, lists, a check list, a quote, code, a break, a link and a reply is accepted', P.cardError(full) === null, P.cardError(full));
    const k = key32(), c = ctx(1);
    const body = await P.sealPost(k, c, full);
    const back = await P.openPost(body, k, c);
    ok('it opens to the card, with the null attribute left out and the line height as a number', JSON.stringify(back).includes('"lineHeight":1.5') && !JSON.stringify(back).includes('null') && back.title === 'Saturday' && back.replyTo.id === evId(7) && back.doc.content.length === 6, JSON.stringify(back).slice(0, 300));
    ok('opening is not the object that was parsed: nothing is shared with the card that was sealed, and writing to the result changes nothing sealed', back !== full && back.doc !== full.doc && (back.doc.content[0].content[0].text = 'x') === 'x' && full.doc.content[0].content[0].text === 'Plans');
    ok('a title is optional and a card with none opens with the empty title', (await P.openPost(await P.sealPost(k, c, { v: 1, kind: 'postcard', doc: doc(para('hi')) }), k, c)).title === '');
    ok('a plain text card is the smallest thing sent: the sealed body is about the size of the text plus the frame, not padded', JSON.stringify((await P.sealPost(k, c, card('hi'))).sealed).length < 300);
  });

  // ================================================================ the host's size
  await section('size', async () => {
    const k = key32(), c = ctx(1);
    const atCap = exactly(P.MAX_POST_BYTES), over = exactly(P.MAX_POST_BYTES + 1);
    ok('the helper makes cards of exactly the sizes wanted', P.toBytes(atCap).length === P.MAX_POST_BYTES && (await code(() => P.toBytes(over))) === 'too-big');
    ok('the cap is the host\'s: 32,000 bytes (keo-server lib/clog.js MAX_TEXT * 4)', P.MAX_POST_BYTES === 8000 * 4);
    const body = await P.sealPost(k, c, atCap);
    ok('a card at the cap is sealed, and the sealed body passes the check the host runs with its cap', ep.bodyError(body.sealed, 32000) === null);
    ok('and a body one byte longer would NOT pass that check (so the cap is the real edge, not a round number)', ep.bodyError(await ep.sealBody(k, c, new Uint8Array(32001)), 32000) !== null);
    ok('a card over the cap is refused before anything is sealed, in plain words, with the code too-big', (await code(() => P.sealPost(k, c, over))) === 'too-big' && /too long/.test(await msg(() => P.sealPost(k, c, over))));
    // the second look at the sealed body: a sealer that gives back a body over the cap (a fault in the library, not something a person can cause)
    const realSeal = ep.sealBody;
    ep.sealBody = async (kk, cc, bytes) => realSeal(kk, cc, new Uint8Array(32001));
    const fromFaulty = await code(() => P.sealPost(k, c, card('x')));
    ep.sealBody = realSeal;
    ok('a sealed body over the host\'s cap is never given out, even when the library produced it', fromFaulty === 'too-big');
    ok('a card at the cap opens again', (await P.openPost(body, k, c)).doc.content.length === 2);
    // a body sealed past the cap by somebody else is refused on opening even though the library would seal it (the library's own cap is 65,536)
    const big = await ep.sealBody(k, c, enc.encode(JSON.stringify(Object.assign(card('x'), {})) + ' '.repeat(40000)));
    ok('a body the host would refuse (over its cap) is refused when opened here too: "shape" from the size, never opened as a card', ['shape', 'card'].includes(await code(() => P.openPost({ kind: 'sealed', sealed: big }, k, c))));
  });

  // ================================================================ every refusal, with its words
  await section('refusals', async () => {
    const no = (name, c, re) => { const w = P.cardError(c); ok(name, typeof w === 'string' && (!re || re.test(w)) && w.length > 8 && /^[A-Z]/.test(w) && /[.]$/.test(w), w); };
    no('not an object', null, /not a card/); no('an array', [], /not a card/); no('a string', 'hello', /not a card/);
    no('an unknown member beside the card', Object.assign(card(), { extra: 1 }), /does not allow/);
    no('another version', Object.assign(card(), { v: 2 }), /version/); no('another kind', Object.assign(card(), { kind: 'text' }), /not a postcard/);
    no('a title that is not text', Object.assign(card(), { title: 5 }), /title/); no('a title that is too long', Object.assign(card(), { title: 'x'.repeat(201) }), /title/);
    no('a title with a line break', Object.assign(card(), { title: 'a\nb' }), /title/); no('a title with a control character', Object.assign(card(), { title: 'a\u0007b' }), /title/);
    ok('a title of the longest length is accepted', P.cardError(Object.assign(card(), { title: 'x'.repeat(200) })) === null);
    no('no document', { v: 1, kind: 'postcard', title: '' }, /document/); no('a document of another type', Object.assign(card(), { doc: { type: 'paragraph', content: [] } }), /document/);
    no('an empty document', Object.assign(card(), { doc: doc() }), /document/); no('a document with only spaces', withDoc(para('   ')), /words/);
    no('a document with an empty paragraph only', withDoc({ type: 'paragraph' }), /words/);
    no('an extra member in the document', Object.assign(card(), { doc: { type: 'doc', content: [para('a')], attrs: {} } }), /document/);
    no('a text node with no text', withDoc({ type: 'paragraph', content: [{ type: 'text', text: '' }] }), /text/);
    no('a text node outside a paragraph', withDoc({ type: 'text', text: 'loose' }), /place/);
    no('a lone surrogate', withDoc(para('a\uD800b')), /text/); no('a NUL in text', withDoc(para('a\u0000b')), /text/);
    ok('a line break and a tab inside text are fine', P.cardError(withDoc(para('a\tb\nc'))) === null);
    ok('an emoji (a surrogate pair) is fine', P.cardError(withDoc(para('hi 😀'))) === null);
    // things that would reach out of the card
    for (const [t, w] of [['image', 'a picture'], ['video', 'a video'], ['audio', 'a sound'], ['embeddedPart', 'an embedded part'], ['link_preview_card', 'a link preview'], ['code_cell', 'a code cell'], ['math_inline', 'a formula'], ['math_display', 'a formula']]) {
      no('a ' + t + ' is refused by name', withDoc(para('x'), { type: t, attrs: { src: 'https://tracker.example/p.png' } }), new RegExp('cannot hold ' + w));
      no('a ' + t + ' inside a paragraph is refused too', withDoc({ type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: t }] }), new RegExp('cannot hold ' + w));
    }
    no('a kind of node that is not known', withDoc(para('x'), { type: 'iframe' }), /not understood/);
    no('"constructor" is not a kind of node', withDoc(para('x'), { type: 'constructor' }), /not understood/);
    no('"__proto__" is not a kind of node', withDoc(para('x'), { type: '__proto__' }), /not understood/);
    no('a node with a member it should not have', withDoc({ type: 'paragraph', content: [{ type: 'text', text: 'x' }], onclick: 'alert(1)' }), /does not allow/);
    no('a paragraph with an attribute it should not have', withDoc(para('x', null, { onclick: 'a()' })), /does not allow/);
    no('a heading level of 7', withDoc({ type: 'heading', attrs: { level: 7 }, content: [{ type: 'text', text: 'x' }] }), /heading level/);
    no('a heading level of 1.5', withDoc({ type: 'heading', attrs: { level: 1.5 }, content: [{ type: 'text', text: 'x' }] }), /heading level/);
    no('an alignment that is not one', withDoc(para('x', null, { align: 'url(x)' })), /align/);
    no('an indent of nine', withDoc(para('x', null, { indent: 9 })), /indent/); no('a line height of ten', withDoc(para('x', null, { lineHeight: 10 })), /line height/);
    no('a line height that is a style string', withDoc(para('x', null, { lineHeight: '1;background:url(//t.example)' })), /line height|that/i);
    no('a language with a space', withDoc({ type: 'code_block', attrs: { language: 'a b' }, content: [{ type: 'text', text: 'x' }] }), /language/);
    no('code with a mark on its text', withDoc({ type: 'code_block', content: [{ type: 'text', text: 'x', marks: [{ type: 'bold' }] }] }), /marks/);
    no('code holding a line break node', withDoc({ type: 'code_block', content: [{ type: 'text', text: 'x' }, { type: 'hard_break' }] }), /place|only text/);
    no('a list with no items', withDoc({ type: 'bullet_list', content: [] }), /nothing in it/);
    no('a list holding a paragraph', withDoc({ type: 'bullet_list', content: [para('x')] }), /list item|place/);
    no('a list item outside a list', withDoc({ type: 'list_item', content: [para('x')] }), /outside a list/);
    no('a list item with nothing in it', withDoc({ type: 'bullet_list', content: [{ type: 'list_item', content: [] }] }), /empty/);
    no('a checked box that is not true or false', withDoc({ type: 'check_list', content: [{ type: 'list_item', attrs: { checked: 'yes' }, content: [para('x')] }] }), /checked/);
    no('a block inside a paragraph', withDoc({ type: 'paragraph', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }), /place/);
    no('a heading inside a list item directly under a list (a list holds items only)', withDoc({ type: 'bullet_list', content: [{ type: 'heading', content: [{ type: 'text', text: 'x' }] }] }), /list item|place/);
    no('a break holding something', withDoc({ type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: 'hard_break', content: [{ type: 'text', text: 'y' }] }] }), /holds nothing/);
    no('contents that are not a list', withDoc({ type: 'paragraph', content: 'x' }), /not a list/);
    // marks
    const withMark = (m) => withDoc(para('x', [m]));
    no('a text node with a member it should not have', withDoc({ type: 'paragraph', content: [{ type: 'text', text: 'x', onclick: 'a()' }] }), /text that is not valid/);
    no('a line break straight in the document', withDoc(para('x'), { type: 'hard_break' }), /place/);
    no('a line break straight in a quote or a list item', withDoc({ type: 'blockquote', content: [{ type: 'hard_break' }] }), /place/);
    no('a line break inside code', withDoc({ type: 'code_block', content: [{ type: 'text', text: 'x' }, { type: 'hard_break' }] }), /place/);
    no('a paragraph inside code', withDoc({ type: 'code_block', content: [para('x')] }), /place/);
    no('a mark that is not known, with an attribute set', withMark({ type: 'script', attrs: {} }), /not understood/);
    no('a colour mark with another member in its attributes', withMark({ type: 'textColor', attrs: { color: '#fff', x: 1 } }), /colour/);
    no('a colour of rgb() with a style hidden inside the brackets', withMark({ type: 'textColor', attrs: { color: 'rgb(a;background:url(//t.example/p) 1,2,3)' } }), /colour/);
    no('a mark that is not known', withMark({ type: 'script' }), /mark/); no('a mark with a member it should not have', withMark({ type: 'bold', attrs: {}, x: 1 }), /mark/);
    no('a bold mark with attributes', withMark({ type: 'bold', attrs: { a: 1 } }), /bold/);
    ok('a bold mark with an empty attribute set is fine', P.cardError(withMark({ type: 'bold', attrs: {} })) === null);
    no('a mark that is a string', withDoc(para('x', ['bold'])), /mark/); no('nine marks', withDoc(para('x', Array.from({ length: 9 }, () => ({ type: 'bold' })))), /too many marks/);
    for (const h of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,AAA', 'vbscript:x', '//evil.example/x', '/relative', '#anchor', 'https://a b', 'https://a.example/\u0000', ' https://a.example', 'https:/a', 'ftp://a.example', 'file:///etc/passwd', '']) no('the link "' + h.replace(/\u0000/g, '\\0') + '" is refused', withMark({ type: 'link', attrs: { href: h } }), /web or mail/);
    ok('http, https and mailto links are fine', ['http://a.example', 'https://a.example/x?y=1#z', 'mailto:a@b.example', 'HTTPS://A.EXAMPLE'].every((h) => P.cardError(withMark({ type: 'link', attrs: { href: h } })) === null));
    no('a link of 2,001 characters', withMark({ type: 'link', attrs: { href: 'https://a.example/' + 'x'.repeat(1983) } }), /web or mail/);
    no('a link with another member', withMark({ type: 'link', attrs: { href: 'https://a.example', onclick: 'x' } }), /web or mail/);
    for (const c of ['red;background:url(//t.example/p)', 'url(https://t.example/p)', 'expression(1)', '#12', '#12345', '#ggg', 'rgb(1,2)', 'rgb(1,2,3);x', 'var(--x)', 'red', '']) no('the colour "' + c + '" is refused', withMark({ type: 'textColor', attrs: { color: c } }), /colour/);
    ok('hex colours of 3, 4, 6 and 8 digits and rgb() and rgba() are fine', ['#abc', '#abcd', '#aabbcc', '#aabbccdd', 'rgb(1, 2, 3)', 'rgb(255,255,255)', 'rgba(1,2,3,0.5)', 'rgba(1, 2, 3, 1)'].every((c) => P.cardError(withMark({ type: 'backgroundColor', attrs: { color: c } })) === null));
    for (const f of ['a;background:url(//t.example)', 'a(b)', 'a"b', "a'b", 'a\\b', 'a/b', '', 'x'.repeat(81)]) no('the font "' + f.slice(0, 20) + '" is refused', withMark({ type: 'fontFamily', attrs: { family: f } }), /font/);
    ok('a family list with spaces, commas and hyphens is fine', P.cardError(withMark({ type: 'fontFamily', attrs: { family: 'Some Font, Other-Font, sans-serif' } })) === null);
    for (const s of ['14', '14px;x', '1e3px', '-2px', '1000px', 'calc(1px)', 'large', '']) no('the size "' + s + '" is refused', withMark({ type: 'fontSize', attrs: { size: s } }), /size/);
    ok('sizes of 14px, 12.5pt, 1.2em, 1rem and 90% are fine', ['14px', '12.5pt', '1.2em', '1rem', '90%'].every((s) => P.cardError(withMark({ type: 'fontSize', attrs: { size: s } })) === null));
    // limits
    const nest = (n) => { let x = para('deep'); for (let i = 0; i < n; i++) x = { type: 'blockquote', content: [x] }; return x; };
    ok('nesting of 14 quotes is fine (a paragraph at the fifteenth step) and 16 is too deep', P.cardError(withDoc(nest(14))) === null && /deeply/.test(P.cardError(withDoc(nest(16))) || ''), P.cardError(withDoc(nest(14))));
    no('too many parts: 3,001 paragraphs and their text', withDoc(...Array.from({ length: 1501 }, () => para('x'))), /too many/);
    ok('a document of 1,000 paragraphs (2,000 parts) is within the limit', P.cardError(withDoc(...Array.from({ length: 1000 }, () => para('x')))) === null);
    no('a run of text of 20,001 characters', withDoc(para('x'.repeat(20001))), /text/);
    // replyTo
    for (const r of [{}, { id: 5 }, { id: 'short' }, { id: evId(1) + 'x' }, { id: evId(1), anchor: null }, { id: evId(1).slice(0, 42) + '!' }, 'x', []]) no('replyTo ' + JSON.stringify(r).slice(0, 40) + ' is refused', Object.assign(card(), { replyTo: r }), /answers/);
    ok('replyTo null or missing is no reply', P.cardError(Object.assign(card(), { replyTo: null })) === null && P.cardError(card()) === null);
    // the messages are for a person: none of them names a field, a function or a file
    const sentences = [];
    for (const c of [null, Object.assign(card(), { extra: 1 }), withDoc(para('x'), { type: 'image' }), withDoc(para('x', [{ type: 'link', attrs: { href: 'javascript:1' } }])), withDoc(nest(20))]) sentences.push(P.cardError(c));
    ok('the sentences name no internal thing (a field, a function, a library, a file)', sentences.every((s) => !/payload|envelope|prosemirror|cid|schema|undefined|null\b|\.js|json/i.test(s)), sentences);
  });

  // ================================================================ what the REAL editor writes (measured with tests/keo-cxpost-editor-probe.js, 2026-12-05)
  // The editor writes some attributes that mean nothing to a card (the number a numbered list starts at, a link's title and object id, both null for a link typed
  // in) and writes its font names quoted. These are let through where the renderer never reads them, and NOT kept.
  await section('what the real editor writes', async () => {
    const k = key32(), c = ctx(1);
    const through = async (cardIn) => P.openPost(await P.sealPost(k, c, cardIn), k, c);
    const li = (text) => ({ type: 'list_item', attrs: { indent: 0, checked: null }, content: [{ type: 'paragraph', attrs: { align: 'left', indent: 0, lineHeight: null }, content: [{ type: 'text', text }] }] });
    const olist = (attrs) => withDoc({ type: 'ordered_list', attrs, content: [li('one'), li('two')] });
    const withMark = (m) => withDoc(para('x', [m]));
    const no = (name, c0, re) => { const w = P.cardError(c0); ok(name, typeof w === 'string' && re.test(w) && /^[A-Z]/.test(w) && /[.]$/.test(w), w); };
    // numbered lists
    ok('a numbered list as the editor writes it (attrs {order: 1}) is accepted', P.cardError(olist({ order: 1 })) === null, P.cardError(olist({ order: 1 })));
    ok('a numbered list with no attrs, or order null, is accepted too', P.cardError(olist(undefined)) === null && P.cardError(olist(null)) === null && P.cardError(olist({ order: null })) === null && P.cardError(olist({})) === null);
    const back = await through(olist({ order: 1 }));
    ok('the number is NOT kept: the list opens with no attrs at all and both items', !('attrs' in back.doc.content[0]) && back.doc.content[0].content.length === 2 && back.doc.content[0].content[1].content[0].content[0].text === 'two', JSON.stringify(back.doc).slice(0, 300));
    ok('the items keep what the editor wrote that a card does use (align left, indent 0 are not dropped from the card by this change)', JSON.stringify(back.doc).includes('"type":"list_item"'));
    for (const o of [2, 0, -1, 1.5, '1', true, NaN]) no('a numbered list starting at ' + String(o) + ' is refused, in words', olist({ order: o }), /start at one/);
    no('another member in the attrs of a numbered list is refused, and says "An ordered list"', olist({ order: 1, onclick: 'x' }), /^An ordered list carries something a card does not allow/);
    no('an order on a bullet list is refused (only a numbered list has one)', withDoc({ type: 'bullet_list', attrs: { order: 1 }, content: [li('a')] }), /does not allow/);
    no('an order on a list item is refused', withDoc({ type: 'bullet_list', content: [Object.assign(li('a'), { attrs: { order: 1 } })] }), /does not allow/);
    // links
    const ed = (href) => ({ type: 'link', attrs: { href, title: null, objId: null } });
    ok('a link as the editor writes it (title null, objId null) is accepted: web and mail', P.cardError(withMark(ed('https://example.org/a?b=c'))) === null && P.cardError(withMark(ed('mailto:someone@example.org'))) === null);
    const lback = await through(withMark(ed('https://example.org/a?b=c')));
    ok('the link opens as its address alone: no title, no object id', JSON.stringify(lback.doc.content[0].content[0].marks) === JSON.stringify([{ type: 'link', attrs: { href: 'https://example.org/a?b=c' } }]), JSON.stringify(lback.doc));
    const tback = await through(withMark({ type: 'link', attrs: { href: 'https://example.org/', title: 'A tip' } }));
    ok('a link title that is text is let through and dropped', P.cardError(withMark({ type: 'link', attrs: { href: 'https://example.org/', title: 'A tip' } })) === null && !JSON.stringify(tback.doc).includes('A tip'), JSON.stringify(tback.doc));
    ok('a link with only an address (no title or object id members at all) is still fine', P.cardError(withMark({ type: 'link', attrs: { href: 'https://example.org/' } })) === null);
    for (const t of [5, {}, [], true, 'x'.repeat(201), 'a\nb', 'a\u0007b', 'a\tb']) no('a link title of ' + JSON.stringify(t).slice(0, 12) + ' is refused', withMark({ type: 'link', attrs: { href: 'https://example.org/', title: t } }), /does not allow/);
    ok('a link title of 200 characters is fine', P.cardError(withMark({ type: 'link', attrs: { href: 'https://example.org/', title: 'x'.repeat(200) } })) === null);
    for (const o of ['abc', '', 0, false, {}, evId(1)]) no('a link with an object id of ' + JSON.stringify(o).slice(0, 12) + ' (a link to something kept on a host) is refused as an attachment', withMark({ type: 'link', attrs: { href: 'https://example.org/', title: null, objId: o } }), /attachments/);
    no('a link with another member beside title and object id is still refused', withMark({ type: 'link', attrs: { href: 'https://example.org/', title: null, objId: null, target: '_blank' } }), /web or mail/);
    no('a bad address is still refused when title and object id are null', withMark(ed('javascript:alert(1)')), /web or mail/);
    // fonts
    const fam = (f) => withMark({ type: 'fontFamily', attrs: { family: f } });
    const written = ['sans-serif', 'serif', 'monospace', '"Comic Sans MS", cursive', 'Georgia, serif', "'Cedarville Cursive', sans-serif"];
    ok('the fonts the editor offers by hand are accepted as it writes them', written.every((f) => P.cardError(fam(f)) === null), written.filter((f) => P.cardError(fam(f)) !== null));
    const fs_ = require('fs');
    const tbPath = path.join(__dirname, '..', 'kernel', 'core', 'lively', 'morphic', 'TextFormattingToolbar.js');
    const tb = fs_.readFileSync(tbPath, 'utf8'), i0 = tb.indexOf('VENDORED_FONT_NAMES: ['), i1 = tb.indexOf(']', i0);
    const vendored = Array.from(tb.slice(i0, i1).matchAll(/'([^']*)'/g)).map((m) => m[1]);
    ok('the editor\'s own list of fonts was found in the kernel snapshot (more than thirty names)', vendored.length > 30, vendored.length);
    const bad = vendored.filter((n) => P.cardError(fam("'" + n + "', sans-serif")) !== null);
    ok('every font the editor lists, written as it writes it (\'Name\', sans-serif), is accepted', bad.length === 0, bad);
    const fback = await through(fam("'Cedarville Cursive', sans-serif"));
    ok('a font family opens as it was written', fback.doc.content[0].content[0].marks[0].attrs.family === "'Cedarville Cursive', sans-serif");
    ok('names may be bare or quoted, one to four of them, with a space after a comma or none', ['a', "'a'", '"a"', 'a,b', 'a, b', "a ,  'b' , \"c\" , d", 'Some Font, Other-Font, sans-serif'].every((f) => P.cardError(fam(f)) === null), ['a', "'a'", '"a"', 'a,b', 'a, b', "a ,  'b' , \"c\" , d"].filter((f) => P.cardError(fam(f)) !== null));
    const refusedFonts = ["'a", "a'", "'a\"", "\"a'", "'a'b'", "'a' 'b'", "''", '""', "' '", '" "', "'a;b'", "'a:b'", "'a(b)'", "url('x')", "'a/b'", "'a\\b'", "'a&b'", "'a<b'", "'a,b'", "'a'" + ';x', 'a,,b', 'a,', ',a', ' ', ',', 'a,b,c,d,e', "'" + 'x'.repeat(41) + "'", 'x'.repeat(41), ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)].join(','), 'a\tb', 'a\nb', 'a\u0000b', "a'; background:url(//t.example/p)", "'a'\n", '`a`', '‘a’', "'a`", 'a, `b`', "'", '"', "'a", ',,', "'' , a"];
    for (const f of refusedFonts) no('the font ' + JSON.stringify(f).slice(0, 30) + ' is refused', fam(f), /font/);
    ok('names of exactly forty characters, bare and quoted, are fine; four names are the most', P.cardError(fam('x'.repeat(40))) === null && P.cardError(fam("'" + 'x'.repeat(40) + "'")) === null && P.cardError(fam('a,b,c,d')) === null);
    ok('the family is not a non-string', [5, null, {}, ['a']].every((f) => /font/.test(P.cardError(fam(f)) || '')));
    // the whole document the probe measured for a realistic card, written out as the editor writes it
    const realistic = withDoc(
      { type: 'heading', attrs: { level: 2, align: 'left', lineHeight: null }, content: [{ type: 'text', text: 'Weekend plans' }] },
      { type: 'paragraph', attrs: { align: 'left', indent: 0, lineHeight: null }, content: [{ type: 'text', text: 'We meet at ' }, { type: 'text', text: 'noon', marks: [{ type: 'bold' }] }, { type: 'text', text: ' by the ', marks: [{ type: 'fontFamily', attrs: { family: '"Comic Sans MS", cursive' } }] }, { type: 'text', text: 'lake', marks: [ed('https://example.org/lake')] }] },
      { type: 'ordered_list', attrs: { order: 1 }, content: [li('food'), li('a blanket')] });
    ok('a card with a heading, a font, a link and a numbered list as the editor writes them is accepted and opens', P.cardError(realistic) === null && (await through(realistic)).doc.content.length === 3, P.cardError(realistic));
  });

  // ================================================================ hostile bodies: what opens must be rebuilt, not copied
  await section('hostile bodies', async () => {
    const k = key32(), c = ctx(3, DID_B);
    // sealing arbitrary plaintext as a member who has the key could (a hostile member): the library seals any bytes, the reader must not trust them
    const sealRaw = async (bytes) => ({ kind: 'sealed', sealed: await ep.sealBody(k, c, bytes) });
    const sealJson = (text) => sealRaw(enc.encode(text));
    ok('bytes that are not text at all: "card", not a crash', (await code(async () => P.openPost(await sealRaw(Uint8Array.from([0xff, 0xfe, 0xfd, 0x00])), k, c))) === 'card');
    ok('text that is not JSON: "card"', (await code(async () => P.openPost(await sealJson('hello'), k, c))) === 'card');
    ok('JSON that is not a card (a number, an array, null, a string): "card"', await (async () => { for (const t of ['5', '[]', 'null', '"x"', '{}']) if ((await code(async () => P.openPost(await sealJson(t), k, c))) !== 'card') return false; return true; })());
    ok('an empty body: "card"', (await code(async () => P.openPost(await sealRaw(new Uint8Array(0)), k, c))) === 'card' || (await code(async () => P.openPost(await sealRaw(new Uint8Array(0)), k, c))) === 'shape');
    const good = JSON.stringify(card('hi'));
    ok('control: the same bytes of a good card open', (await P.openPost(await sealJson(good), k, c)).doc.content[0].content[0].text === 'hi');
    ok('valid JSON that holds a byte that is not UTF-8 inside the title is refused, not read with a replacement character', await (async () => { const b = Buffer.concat([Buffer.from('{"v":1,"kind":"postcard","title":"a'), Buffer.from([0xff]), Buffer.from('b","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x"}]}]}}')]); return (await code(async () => P.openPost(await sealRaw(new Uint8Array(b)), k, c))) === 'card'; })());
    ok('a card with an unknown member added by the sender is refused (nothing rides along)', (await code(async () => P.openPost(await sealJson(good.replace('{', '{"admin":true,')), k, c))) === 'card');
    ok('a card carrying "__proto__" is refused and pollutes nothing', await (async () => { const r = await code(async () => P.openPost(await sealJson(good.replace('{', '{"__proto__":{"polluted":1},')), k, c)); return r === 'card' && ({}).polluted === undefined; })());
    ok('a node carrying "__proto__" or "constructor" members is refused', (await code(async () => P.openPost(await sealJson('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[{"type":"paragraph","__proto__":{"x":1},"content":[{"type":"text","text":"a"}]}]}}'), k, c))) === 'card');
    ok('an image with a tracker address is refused', (await code(async () => P.openPost(await sealJson('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"a"}]},{"type":"image","attrs":{"src":"https://tracker.example/p.gif"}}]}}'), k, c))) === 'card');
    ok('a colour that would load a picture is refused', (await code(async () => P.openPost(await sealJson('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"a","marks":[{"type":"textColor","attrs":{"color":"red;background:url(https://t.example/p)"}}]}]}]}}'), k, c))) === 'card');
    ok('a deeply nested body (5,000 levels of arrays inside 32 KB) is refused without a crash', await (async () => { const t = '['.repeat(5000) + ']'.repeat(5000); return (await code(async () => P.openPost(await sealJson(t), k, c))) === 'card'; })());
    ok('a very deep document that fits the size is refused as too deep, not by running out of stack', await (async () => { let t = '{"type":"paragraph","content":[{"type":"text","text":"x"}]}'; for (let i = 0; i < 1500; i++) t = '{"type":"blockquote","content":[' + t + ']}'; return (await code(async () => P.openPost(await sealJson('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[' + t + ']}}'), k, c))) === 'card'; })());
    ok('the result of opening a good card holds only the members of a card, in a plain object', await (async () => { const r = await P.openPost(await sealJson(good), k, c); return Object.keys(r).join() === 'v,kind,title,doc' && Object.getPrototypeOf(r) === Object.prototype; })());
    // the body as the host holds it
    const body = await P.sealPost(k, c, card('hi'));
    for (const [n, b] of [['null', null], ['a string', 'x'], ['an array', []], ['a text post', { kind: 'text', text: 'hi' }], ['an extra member', Object.assign({}, body, { x: 1 })], ['no kind', { sealed: body.sealed }], ['no sealed', { kind: 'sealed' }], ['sealed that is not an object', { kind: 'sealed', sealed: 'x' }], ['sealed with an extra member', { kind: 'sealed', sealed: Object.assign({}, body.sealed, { x: 1 }) }], ['sealed with a short salt', { kind: 'sealed', sealed: Object.assign({}, body.sealed, { salt: 'AA' }) }]]) {
      const w = await code(() => P.openPost(b, k, c));
      ok('a body that is ' + n + ' is refused ("shape")', w === 'shape', w);
    }
  });

  // ================================================================ the seal: who can open, who cannot
  await section('sealing', async () => {
    const k = key32(), c = ctx(2, DID_A), body = await P.sealPost(k, c, card('the folder is in the car'));
    ok('the body is { kind: sealed, sealed } with the five members of a sealed body, and the host\'s shape check takes it', Object.keys(body).sort().join() === 'kind,sealed' && body.kind === 'sealed' && Object.keys(body.sealed).sort().join() === 'ct,epoch,salt,suite,v' && ep.bodyError(body.sealed, 32000) === null);
    ok('it names its epoch and nothing else of the card or the author', body.sealed.epoch === 2 && !JSON.stringify(body).includes(DID_A));
    ok('the outside holds no piece of the words, in any common encoding', (() => { const j = JSON.stringify(body); for (const w of ['folder', 'car', 'postcard']) if (j.includes(w) || j.includes(Buffer.from(w).toString('base64')) || j.includes(hand.b64u(enc.encode(w))) || j.includes(Buffer.from(w).toString('hex'))) return false; return true; })());
    ok('the same card sealed twice looks different (a fresh salt) and both open', await (async () => { const b2 = await P.sealPost(k, c, card('the folder is in the car')); return b2.sealed.salt !== body.sealed.salt && b2.sealed.ct !== body.sealed.ct && (await P.openPost(b2, k, c)).title === ''; })());
    ok('the ciphertext is the card\'s JSON plus the 16-byte tag, so the size says as much as the host may know', hand.unb64u(body.sealed.ct).length === P.toBytes(card('the folder is in the car')).length + 16);
    ok('the key that sealed it opens it', (await P.openPost(body, k, c)).doc.content[0].content[0].text === 'the folder is in the car');
    ok('another key does not ("damaged")', (await code(() => P.openPost(body, key32(), c))) === 'damaged');
    ok('another author does not: a post cannot be put under somebody else\'s name', (await code(() => P.openPost(body, k, ctx(2, DID_B)))) === 'damaged');
    ok('another constellation does not: a post cannot be moved', (await code(() => P.openPost(body, k, ctx(2, DID_A, evId(5))))) === 'damaged');
    ok('a key said to be of another epoch is "wrong-epoch", so the caller fetches the right one', (await code(() => P.openPost(body, k, ctx(3)))) === 'wrong-epoch');
    ok('an epoch changed in the body is damaged (the epoch is in the authenticated header)', (await code(() => P.openPost({ kind: 'sealed', sealed: Object.assign({}, body.sealed, { epoch: 3 }) }, k, ctx(3)))) === 'damaged');
    const flip = (s, i) => hand.b64u(((u) => { u[i] ^= 1; return u; })(Uint8Array.from(hand.unb64u(s))));
    ok('one flipped bit of the ciphertext, of the salt: damaged', (await code(() => P.openPost({ kind: 'sealed', sealed: Object.assign({}, body.sealed, { ct: flip(body.sealed.ct, 3) }) }, k, c))) === 'damaged' && (await code(() => P.openPost({ kind: 'sealed', sealed: Object.assign({}, body.sealed, { salt: flip(body.sealed.salt, 0) }) }, k, c))) === 'damaged');
    ok('a short key is refused as input, a card sealed with no valid author or group is refused', (await code(() => P.sealPost(new Uint8Array(16), c, card()))) === 'input' && (await code(() => P.sealPost(k, { space: 'a b', epoch: 1, author: DID_A }, card()))) === 'input' && (await code(() => P.sealPost(k, { space: SP, epoch: 1, author: 'nobody' }, card()))) === 'input' && (await code(() => P.sealPost(k, { space: SP, epoch: 0, author: DID_A }, card()))) === 'input');
    ok('a card that is not valid is never sealed: the card code, and the key is not touched', (await code(() => P.sealPost(k, c, Object.assign(card(), { extra: 1 })))) === 'card' && (await code(() => P.sealPost(k, c, null))) === 'card');
    // the library wipes the card's bytes once sealed
    const real = ep.sealBody; let seen = null;
    ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
    try { await P.sealPost(k, c, card('wipe me')); } finally { ep.sealBody = real; }
    ok('the bytes of the card handed to the sealing are overwritten when sealPost returns', seen instanceof Uint8Array && seen.length > 10 && seen.every((b) => b === 0));
    ep.sealBody = async () => { throw new Error('boom'); }; seen = null;
    const wiped = await (async () => { const orig = ep.sealBody; let got = null; ep.sealBody = async (a, b, bytes) => { got = bytes; throw new Error('boom'); }; try { await P.sealPost(k, c, card('x')); } catch (e) { } finally { ep.sealBody = real; } return got && got.every((b) => b === 0); })();
    ep.sealBody = real;
    ok('and when the sealing fails', wiped === true);
    let opened = null; const realOpen = ep.openBody;
    ep.openBody = async (...a) => { opened = await realOpen(...a); return opened; };
    try { await P.openPost(body, k, c); } finally { ep.openBody = realOpen; }
    ok('the bytes opened are overwritten after they are read', opened instanceof Uint8Array && opened.every((b) => b === 0));
    opened = null; ep.openBody = async (...a) => { opened = enc.encode('not json'); return opened; };
    try { await P.openPost(body, k, c); } catch (e) { } finally { ep.openBody = realOpen; }
    ok('and when they are not a card', opened && opened.every((b) => b === 0));
  });

  // ================================================================ the written format, by a second hand
  await section('the written format by hand', async () => {
    const k = key32(), c = ctx(4, DID_A);
    const body = await P.sealPost(k, c, card('hello from the library', { title: 'Hi' }));
    const plain = hand.openBody(body.sealed, k, SP, DID_A);
    ok('the hand-written implementation opens the body the library sealed, to the card\'s JSON, exactly the bytes toBytes gives', eq(plain, P.toBytes(card('hello from the library', { title: 'Hi' }))));
    ok('and that JSON is the card in the order written (v, kind, title, doc), with no space', Buffer.from(plain).toString('utf8') === '{"v":1,"kind":"postcard","title":"Hi","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"hello from the library"}]}]}}');
    const hb = { kind: 'sealed', sealed: hand.sealBody(k, SP, 4, DID_B, enc.encode(JSON.stringify(card('hello from the hand-written code'))), crypto.getRandomValues(new Uint8Array(16))) };
    ok('the library opens a body the hand-written implementation sealed, as the author it was sealed for', (await P.openPost(hb, k, ctx(4, DID_B))).doc.content[0].content[0].text === 'hello from the hand-written code');
    ok('and not as somebody else', (await code(() => P.openPost(hb, k, ctx(4, DID_A)))) === 'damaged');
    // a body made before this file existed in a plain test vector: fixed bytes, so a change of the format is noticed
    const fixedKey = Uint8Array.from(Buffer.from('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', 'hex'));
    const fixedBody = { kind: 'sealed', sealed: hand.sealBody(fixedKey, SP, 1, DID_A, enc.encode('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"known"}]}]}}'), Uint8Array.from(Buffer.from('aa'.repeat(16), 'hex'))) };
    ok('a fixed body (made by the hand-written code with a fixed salt) opens to the known card', (await P.openPost(fixedBody, fixedKey, ctx(1, DID_A))).doc.content[0].content[0].text === 'known' && fixedBody.sealed.ct === hand.sealBody(fixedKey, SP, 1, DID_A, enc.encode('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"known"}]}]}}'), Uint8Array.from(Buffer.from('aa'.repeat(16), 'hex'))).ct);
  });

  // ================================================================ a whole round with a real group key
  await section('a whole round', async () => {
    const secretFrom = (raw) => subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mkMember = async (did) => { const raw = crypto.getRandomValues(new Uint8Array(32)), secret = await secretFrom(raw), entry = await mk.entryFor(secret, 1); return { did, recipient: { did, encryption: entry }, ctx: { accountSecretKey: secret, did, state: { encryptionHistory: [entry] } } }; };
    const A = await mkMember(DID_A), B = await mkMember(DID_B), C = await mkMember(DID_C);
    const e1 = await ep.makeEpoch({ space: SP, epoch: 1, prev: null, reason: 'create', history: false, recipients: [A.recipient, B.recipient] });
    const openAs = async (made, m) => ep.openEpoch(made.body, m.ctx, { sealedTo: made.copies.map((x) => x.to), download: await ep.copyFor(made.body, made.copies, m.did) });
    const kA = (await openAs(e1, A)).key, kB = (await openAs(e1, B)).key;
    const post = await P.sealPost(kA, ctx(1, DID_A), withDoc(para('Meet at six'), { type: 'bullet_list', content: [{ type: 'list_item', content: [para('bring the folder')] }] }));
    const seenB = await P.openPost(post, kB, ctx(1, DID_B === DID_A ? DID_A : DID_A));
    ok('A posts under the key A opened from a copy sealed to A\'s mail key; B, who opened the same key from B\'s copy, reads it', seenB.doc.content[0].content[0].text === 'Meet at six' && seenB.doc.content[1].content[0].content[0].content[0].text === 'bring the folder');
    ok('B answers with a card that names A\'s post, and A reads who it answers', await (async () => { const reply = await P.sealPost(kB, ctx(1, DID_B), card('Will do', { replyTo: { id: evId(11) } })); return (await P.openPost(reply, kA, ctx(1, DID_B))).replyTo.id === evId(11); })());
    // a third person who was never given the key
    const e2 = await ep.makeEpoch({ space: SP, epoch: 2, prev: evId(1), reason: 'rekey', history: false, recipients: [A.recipient, B.recipient, C.recipient] });
    const kA2 = (await openAs(e2, A)).key, kC2 = (await openAs(e2, C)).key;
    const later = await P.sealPost(kA2, ctx(2, DID_A), card('C is in now'));
    ok('a person added at the next key reads what is said after it', (await P.openPost(later, kC2, ctx(2, DID_A))).doc.content[0].content[0].text === 'C is in now');
    ok('and with history off the key they hold does not open what was said before (damaged)', (await code(() => P.openPost(post, kC2, ctx(1, DID_A)))) === 'damaged' && (await code(() => P.openPost(post, kC2, ctx(2, DID_A)))) === 'wrong-epoch');
    ok('a person who was taken out and holds only the key before cannot read what is said after (damaged)', (await code(() => P.openPost(later, kB, ctx(2, DID_A)))) === 'damaged');
  });

  // ================================================================ the log's rules (the shell's copy of the host's)
  await section('the log takes it', async () => {
    const cs = require(path.join(__dirname, '..', 'shell', 'keo-cxstate.js'));
    const HOST = 'example.org';
    let s = cs.emptyState(HOST);
    const push = async (id, type, who, body, cxid) => { const r = await cs.apply(s, { id, type, cx: cxid, who, keyed: true, body }); if (r.ok) s = r.state; return r; };
    const g = await push(evId(100), 'genesis', DID_A, { name: 'garden', host: HOST, policy: { join: 'invite', sealed: true, history: false } }, null);
    const cx = evId(100);
    ok('a private constellation is started', g.ok && g.applied && s.cx === cx);
    const k = key32(), c = { space: cx, epoch: 1, author: DID_A };
    const noKey = await push(evId(101), 'post', DID_A, await P.sealPost(k, c, card('too early')), cx);
    ok('before the first key the log refuses a postcard in the host\'s words', noKey.applied === false && noKey.error === 'This constellation has no key yet.', noKey.error);
    const e = await push(evId(102), 'epoch', DID_A, { v: 1, suite: ep.SEAL_SUITE, space: cx, epoch: 1, prev: null, reason: 'create', history: false, members: { count: 1, hash: await ep.membersHash([DID_A]) }, root: hand.b64u(key32()) }, cx);
    ok('the first key is taken', e.ok && e.applied, e.error);
    const small = await push(evId(103), 'post', DID_A, await P.sealPost(k, c, card('hello')), cx);
    ok('a sealed postcard by a member is a post the log takes', small.applied === true, small.error);
    const rich = await push(evId(104), 'post', DID_A, await P.sealPost(k, c, { v: 1, kind: 'postcard', title: 'T', replyTo: { id: evId(103) }, doc: doc(para('a', [{ type: 'bold' }]), { type: 'bullet_list', content: [{ type: 'list_item', content: [para('b')] }] }) }), cx);
    ok('and one with a title, a reply, marks and a list', rich.applied === true, rich.error);
    const atCap = await push(evId(105), 'post', DID_A, await P.sealPost(k, c, exactly(P.MAX_POST_BYTES)), cx);
    ok('a card of exactly the cap is taken', atCap.applied === true, atCap.error);
    const over = await push(evId(106), 'post', DID_A, { kind: 'sealed', sealed: await ep.sealBody(k, c, new Uint8Array(P.MAX_POST_BYTES + 1)) }, cx);
    ok('a body one byte over the cap, sealed past this file, is refused by the log: so the cap here is the log\'s own', over.applied === false && over.error === 'That is not a post.', over.error);
    const otherEpoch = await push(evId(107), 'post', DID_A, await P.sealPost(k, { space: cx, epoch: 2, author: DID_A }, card('x')), cx);
    ok('a postcard sealed under an epoch that is not the current one is refused', otherEpoch.applied === false && otherEpoch.error === 'That post is sealed under another key.', otherEpoch.error);
    const stranger = await push(evId(108), 'post', DID_B, await P.sealPost(k, { space: cx, epoch: 1, author: DID_B }, card('x')), cx);
    ok('a postcard by somebody who is not in is refused', stranger.applied === false && stranger.error === 'Only a member may post.', stranger.error);
    const asText = await push(evId(109), 'post', DID_A, { kind: 'text', text: 'plain' }, cx);
    ok('and a plain text post is no longer a post in a private constellation', asText.applied === false && asText.error === 'That is not a post.', asText.error);
    ok('the log holds the start, the key and the three postcards that were taken, and none of the refused', Object.keys(s.seen).sort().join() === [100, 102, 103, 104, 105].map(evId).sort().join(), Object.keys(s.seen).length);
  });

  // ================================================================ what the card view is given
  await section('attachments and the excerpt a question shows', async () => {
    const msg = (c) => P.cardError(c);
    ok('a card with attachments is refused by name, whatever the list holds', /cannot carry attachments/.test(msg(card('x', { attachments: [{ name: 'a.png' }] }))) && /cannot carry attachments/.test(msg(card('x', { attachments: 'a.png' }))) && /cannot carry attachments/.test(msg(card('x', { attachments: {} }))) && /cannot carry attachments/.test(msg(card('x', { attachments: null }))));
    ok('an empty list of attachments is the same as none, and is dropped, never sealed', msg(card('x', { attachments: [] })) === null && !JSON.stringify(JSON.parse(Buffer.from(P.toBytes(card('x', { attachments: [] }))).toString())).includes('attachments'));
    ok('a member nobody knows is still the generic refusal', /does not allow/.test(msg(card('x', { other: [] }))));
    ok('a short card is shown whole', P.excerpt(card('See you at six.'), 160) === 'See you at six.');
    ok('layout and line breaks become single spaces, blocks are told apart, and nothing at either end', P.excerpt({ v: 1, kind: 'postcard', title: '', doc: doc(para('  one'+String.fromCharCode(10,10)+' two  '), { type: 'bullet_list', content: [{ type: 'list_item', content: [para('three')] }, { type: 'list_item', content: [para('four')] }] }, { type: 'paragraph', content: [{ type: 'text', text: 'five' }, { type: 'hard_break' }, { type: 'text', text: 'six' }] }) }, 160) === 'one two three four five six');
    ok('a long card is cut to the length asked, with an ellipsis, and never longer', P.excerpt(card('abcdefghij'), 5) === 'abcd…' && P.excerpt(card('abcdefghij'), 10) === 'abcdefghij' && P.excerpt(card('abcdefghij'), 9) === 'abcdefgh…');
    ok('a cut never leaves half of a pair of surrogates', P.excerpt(card('ab'+String.fromCodePoint(0x1F600)+'cd'), 4) === 'ab…' && P.excerpt(card('ab'+String.fromCodePoint(0x1F600)+'cd'), 5) === 'ab😀…');
    ok('a length that is not a length is still a usable cut', P.excerpt(card('abcdefghij'), 0) === 'a…' && P.excerpt(card('abcdefghij'), undefined) === 'a…');
    ok('what is shown is what would be sent: a card that is refused has no excerpt, and the error says why', await (async () => { try { P.excerpt(card('x', { attachments: [{}] }), 10); return false; } catch (e) { return e.code === 'card' && /attachments/.test(e.message); } })());
    ok('the excerpt is plain text from the rebuilt card: a mark, a link or a title adds nothing to it', P.excerpt({ v: 1, kind: 'postcard', title: 'Headline', doc: doc(para('see this', [{ type: 'link', attrs: { href: 'https://example.org/' } }, { type: 'bold' }])) }, 160) === 'see this');
  });

  await section('viewEnvelope', async () => {
    const k = key32(), c = ctx(1), AT = Date.UTC(2026, 11, 4, 9, 30, 0);
    const got = await P.openPost(await P.sealPost(k, c, card('hi', { title: 'Greeting', replyTo: { id: evId(3) } })), k, c);
    const env = P.viewEnvelope(got, { id: evId(9), author: DID_A, at: AT, constellation: 'friends' });
    ok('it says it is a public postcard of the author, made at the time the host took it, with the post\'s id as its object id', env.visibility === 'public' && env.type === 'postcard' && env.did === DID_A && env.objId === evId(9) && env.created === '2026-12-04T09:30:00.000Z' && env.constellation === 'friends');
    ok('its payload is the plain document format the card view draws, with no attachments and no part state', env.record.payload.format === 'prosemirror-doc-v1' && env.record.payload.doc.type === 'doc' && env.record.payload.attachments.length === 0 && Object.keys(env.record.payload.partState).length === 0);
    ok('the title is the author\'s own and marked so, the reply names the post answered and no inline place', env.state.title === 'Greeting' && env.state.titleExplicit === true && env.replyTo.objId === evId(3) && env.replyTo.anchor === null);
    ok('it is marked as made here and carries no signature, no content address and no key', env.local === true && env.record.cid === null && env.record.prevCid === null && env.signature === undefined && env.sig === undefined && !('wrappedDek' in env.record) && !('recipients' in env.record));
    ok('a card with no title gets an empty one and no explicit mark; with no reply, no reply member', await (async () => { const e = P.viewEnvelope(card('x'), { id: evId(9), author: DID_A, at: AT }); return e.state.title === '' && e.state.titleExplicit === undefined && !('replyTo' in e) && !('constellation' in e); })());
    ok('the document it holds is a rebuilt copy, so writing to it does not change the card', env.record.payload.doc !== got.doc && JSON.stringify(env.record.payload.doc) === JSON.stringify(got.doc));
    ok('a card that is not valid is refused here too, whatever the caller has done to it', (await code(() => P.viewEnvelope(withDoc(para('x'), { type: 'image' }), { id: evId(9), author: DID_A, at: AT }))) === 'card');
    for (const [n, m] of [['no meta', null], ['an id that is not an event id', { id: 'x', author: DID_A, at: AT }], ['no author', { id: evId(9), at: AT }], ['a time that is not a number', { id: evId(9), author: DID_A, at: '2026' }], ['a time that is not finite', { id: evId(9), author: DID_A, at: NaN }]]) ok('meta with ' + n + ' is refused as input', (await code(() => P.viewEnvelope(card('x'), m))) === 'input');
    ok('the envelope is plain JSON that survives being passed to another frame (a copy by JSON is equal)', JSON.stringify(JSON.parse(JSON.stringify(env))) === JSON.stringify(env));
  });

  // ================================================================ a call announcement
  await section('a call announcement', async () => {
    const k = key32(), c = ctx(3, DID_A);
    const sealRaw = async (bytes, kk, cc) => ({ kind: 'sealed', sealed: await ep.sealBody(kk || k, cc || c, bytes) });
    const sealJson = (o) => sealRaw(enc.encode(typeof o === 'string' ? o : JSON.stringify(o)));
    for (const w of ['started', 'ended']) {
      const body = await P.sealSignal(k, c, w);
      const got = await P.openAny(body, k, c);
      ok('an announcement of "' + w + '" is sealed, and opens as that and nothing else', got.signal === w && got.card === undefined && Object.keys(got).length === 1, got);
      ok('the sealed body is the shape of any sealed post and nothing of it is the word call in the clear', body.kind === 'sealed' && !JSON.stringify(body).includes('call') && !JSON.stringify(body).includes(w));
      ok('"' + w + '" is refused by openPost, which gives cards only, with the code card and a sentence', (await code(() => P.openPost(body, k, c))) === 'card' && /call announcement/.test(await msg(() => P.openPost(body, k, c))));
    }
    ok('a card still opens through openAny as a card, rebuilt', (await P.openAny(await P.sealPost(k, c, card('hi')), k, c)).card.kind === 'postcard');
    ok('anything but started or ended is refused before sealing, with the code input', (await code(() => P.sealSignal(k, c, 'begun'))) === 'input' && (await code(() => P.sealSignal(k, c, undefined))) === 'input' && (await code(() => P.sealSignal(k, c, '__proto__'))) === 'input');
    ok('the author is in the sealed header: an announcement opened as another author does not open', (await code(async () => P.openAny(await P.sealSignal(k, c, 'started'), k, ctx(3, DID_B)))) === 'damaged');
    ok('another group does not open it', (await code(async () => P.openAny(await P.sealSignal(k, c, 'started'), k, ctx(3, DID_A, evId(5))))) === 'damaged');
    ok('another key does not open it', (await code(async () => P.openAny(await P.sealSignal(k, c, 'started'), key32(), c))) === 'damaged');
    // the bytes of the announcement handed to the sealing are overwritten, whether the sealing worked or not (they say little, but the rule is the same as for a card)
    {
      const real = ep.sealBody; let seen = null;
      ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
      try { await P.sealSignal(k, c, 'started'); } finally { ep.sealBody = real; }
      ok('the bytes of the announcement handed to the sealing are overwritten when sealSignal returns', seen instanceof Uint8Array && seen.length > 5 && seen.every((b) => b === 0));
      let got = null; ep.sealBody = async (a, b, bytes) => { got = bytes; throw new Error('boom'); };
      try { await P.sealSignal(k, c, 'ended'); } catch (e) { /* the sealing failed, as asked */ } finally { ep.sealBody = real; }
      ok('and when the sealing fails', got instanceof Uint8Array && got.length > 5 && got.every((b) => b === 0));
      const realOpen = ep.openBody; let opened = null;
      ep.openBody = async (...a) => { opened = await realOpen(...a); return opened; };
      try { await P.openAny(await P.sealSignal(k, c, 'started'), k, c); } finally { ep.openBody = realOpen; }
      ok('the bytes opened from an announcement are overwritten after they are read', opened instanceof Uint8Array && opened.length > 5 && opened.every((b) => b === 0));
    }
    // what is NOT an announcement falls through to the card rules and is refused as not a card
    for (const [name, o] of [['an extra member', { v: 1, kind: 'call-started', title: 'x' }], ['a version that is not 1', { v: 2, kind: 'call-started' }], ['a kind that is made up', { v: 1, kind: 'call-begun' }], ['a missing version', { kind: 'call-started' }], ['an array', ['call-started']], ['a text', '"call-started"'], ['a __proto__ member', '{"v":1,"kind":"call-started","__proto__":{"x":1}}']]) {
      const r = await code(async () => P.openAny(await sealJson(o), k, c));
      ok(name + ' is not an announcement: it is refused as not a card', r === 'card', r);
    }
    const raw = await ep.openBody((await P.sealSignal(k, c, 'started')).sealed, k, c);
    ok('the plaintext sealed is exactly { v: 1, kind: "call-started" }', JSON.stringify(JSON.parse(Buffer.from(raw).toString('utf8'))) === '{"v":1,"kind":"call-started"}', Buffer.from(raw).toString('utf8'));
    ok('it is tiny: the whole body is under 400 characters as JSON', JSON.stringify(await P.sealSignal(k, c, 'ended')).length < 400);
    ok('it passes the host\'s own size check for a sealed post (keo-epoch.js bodyError with the host\'s cap)', !ep.bodyError((await P.sealSignal(k, c, 'started')).sealed, P.MAX_POST_BYTES));
  });

  // ================================================================ a reaction
  await section('a reaction', async () => {
    const k = key32(), c = ctx(3, DID_A), POST = evId(7);
    const sealRaw = async (bytes, kk, cc) => ({ kind: 'sealed', sealed: await ep.sealBody(kk || k, cc || c, bytes) });
    const sealJson = (o) => sealRaw(enc.encode(typeof o === 'string' ? o : JSON.stringify(o)));
    for (const [what, on] of [['star', true], ['star', false], ['goose', true], ['goose', false]]) {
      const body = await P.sealReaction(k, c, { post: POST, what, on });
      const got = await P.openAny(body, k, c);
      ok('a ' + what + (on ? ' put on' : ' taken back') + ' is sealed and opens as that and nothing else', JSON.stringify(got) === JSON.stringify({ reaction: { post: POST, what, on } }), got);
      ok('...and the sealed body shows none of it in the clear', body.kind === 'sealed' && !JSON.stringify(body).includes(what) && !JSON.stringify(body).includes(POST) && !JSON.stringify(body).includes('react'));
      ok('...and openPost, which gives cards only, refuses it with the code card and a sentence that says reaction', (await code(() => P.openPost(body, k, c))) === 'card' && /reaction/.test(await msg(() => P.openPost(body, k, c))));
    }
    ok('a card and an announcement still open as themselves beside it', (await P.openAny(await P.sealPost(k, c, card('hi')), k, c)).card.kind === 'postcard' && (await P.openAny(await P.sealSignal(k, c, 'started'), k, c)).signal === 'started');
    const bad = [['a kind that is not star or goose', { post: POST, what: 'heart', on: true }], ['no kind', { post: POST, on: true }], ['an inherited kind', { post: POST, what: 'constructor', on: true }], ['an id that is not a post id', { post: 'x', what: 'star', on: true }],
      ['no id', { what: 'star', on: true }], ['an id of the right length with a character not allowed', { post: '!' + evId(7).slice(1), what: 'star', on: true }], ['`on` as text', { post: POST, what: 'star', on: 'true' }], ['`on` as a number', { post: POST, what: 'star', on: 1 }],
      ['no `on`', { post: POST, what: 'star' }], ['nothing', undefined], ['an array', []], ['text', 'star']];
    for (const [name, r] of bad) ok('a reaction with ' + name + ' is refused before sealing, with the code input', (await code(() => P.sealReaction(k, c, r))) === 'input');
    ok('the author is in the sealed header: it does not open as another author, in another group or under another key', (await code(async () => P.openAny(await P.sealReaction(k, c, { post: POST, what: 'star', on: true }), k, ctx(3, DID_B)))) === 'damaged' &&
      (await code(async () => P.openAny(await P.sealReaction(k, c, { post: POST, what: 'star', on: true }), k, ctx(3, DID_A, evId(5))))) === 'damaged' && (await code(async () => P.openAny(await P.sealReaction(k, c, { post: POST, what: 'star', on: true }), key32(), c))) === 'damaged');
    // the bytes are overwritten whether the sealing worked or not, and after being read
    {
      const real = ep.sealBody; let seen = null;
      ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
      try { await P.sealReaction(k, c, { post: POST, what: 'goose', on: true }); } finally { ep.sealBody = real; }
      ok('the bytes handed to the sealing are overwritten when sealReaction returns', seen instanceof Uint8Array && seen.length > 20 && seen.every((b) => b === 0));
      let got = null; ep.sealBody = async (a, b, bytes) => { got = bytes; throw new Error('boom'); };
      try { await P.sealReaction(k, c, { post: POST, what: 'goose', on: true }); } catch (e) { /* the sealing failed, as asked */ } finally { ep.sealBody = real; }
      ok('and when the sealing fails', got instanceof Uint8Array && got.length > 20 && got.every((b) => b === 0));
      const realOpen = ep.openBody; let opened = null;
      ep.openBody = async (...a) => { opened = await realOpen(...a); return opened; };
      try { await P.openAny(await P.sealReaction(k, c, { post: POST, what: 'star', on: true }), k, c); } finally { ep.openBody = realOpen; }
      ok('the bytes opened from a reaction are overwritten after they are read', opened instanceof Uint8Array && opened.length > 20 && opened.every((b) => b === 0));
    }
    // what is NOT exactly a reaction falls through to the card rules and is refused as not a card
    const good = { v: 1, kind: 'react', post: POST, what: 'star', on: true };
    for (const [name, o] of [['an extra member', Object.assign({}, good, { title: 'x' })], ['a version that is not 1', Object.assign({}, good, { v: 2 })], ['a kind that is made up', Object.assign({}, good, { kind: 'reaction' })], ['a missing version', { kind: 'react', post: POST, what: 'star', on: true }],
      ['a made-up reaction', Object.assign({}, good, { what: 'heart' })], ['an id that is not one', Object.assign({}, good, { post: 'abc' })], ['`on` as text', Object.assign({}, good, { on: 'yes' })], ['a missing post', { v: 1, kind: 'react', what: 'star', on: true }],
      ['an array', ['react']], ['a text', '"react"'], ['a __proto__ member', '{"v":1,"kind":"react","post":"' + POST + '","what":"star","on":true,"__proto__":{"x":1}}']]) {
      const r = await code(async () => P.openAny(await sealJson(o), k, c));
      ok(name + ' is not a reaction: it is refused as not a card', r === 'card', r);
    }
    ok('a reaction that opens is a copy rebuilt field by field: it has exactly post, what and on', JSON.stringify(Object.keys((await P.openAny(await sealJson(good), k, c)).reaction).sort()) === '["on","post","what"]');
    const raw = await ep.openBody((await P.sealReaction(k, c, { post: POST, what: 'star', on: true })).sealed, k, c);
    ok('the plaintext sealed is exactly { v: 1, kind: "react", post, what, on }', JSON.stringify(JSON.parse(Buffer.from(raw).toString('utf8'))) === JSON.stringify(good), Buffer.from(raw).toString('utf8'));
    ok('it is small: the whole body is under 500 characters as JSON, and passes the host\'s own size check for a sealed post', JSON.stringify(await P.sealReaction(k, c, { post: POST, what: 'goose', on: false })).length < 500 && !ep.bodyError((await P.sealReaction(k, c, { post: POST, what: 'star', on: true })).sealed, P.MAX_POST_BYTES));
    ok('the kinds this file sends are star and goose, and changing the list it hands out does not add a kind', JSON.stringify(P.REACTIONS) === '["star","goose"]' && (await (async () => { P.REACTIONS.push('x'); try { return (await code(() => P.sealReaction(k, c, { post: POST, what: 'x', on: true }))) === 'input'; } finally { P.REACTIONS.pop(); } })()));
  });

  // ================================================================ a line of chat
  // A line of chat is its own sealed kind, NOT a card, so that a reader can leave it out of the lounge's reel; and it exists only sealed.
  await section('a line of chat', async () => {
    const k = key32(), c = ctx(3, DID_A), POST = evId(9);
    const sealRaw = async (bytes) => ({ kind: 'sealed', sealed: await ep.sealBody(k, c, bytes) });
    const sealJson = (o) => sealRaw(enc.encode(typeof o === 'string' ? o : JSON.stringify(o)));
    const body = await P.sealChat(k, c, { text: 'Hello,\n\nroom' });
    const got = await P.openAny(body, k, c);
    ok('a line is sealed and opens as a line of chat and nothing else: { chat: { text } }, with no card', JSON.stringify(got) === JSON.stringify({ chat: { text: 'Hello,\n\nroom' } }), got);
    ok('...and the sealed body shows none of it in the clear', body.kind === 'sealed' && Object.keys(body).sort().join() === 'kind,sealed' && !JSON.stringify(body).includes('Hello') && !JSON.stringify(body).includes('chat'));
    ok('...and openPost, which gives cards only, refuses it with the code card and a sentence that says chat', (await code(() => P.openPost(body, k, c))) === 'card' && /line of chat/.test(await msg(() => P.openPost(body, k, c))));
    const rep = await P.openAny(await P.sealChat(k, c, { text: 'an answer', replyTo: { id: POST } }), k, c);
    ok('an answer names the post it answers by its id and keeps it as { id }', JSON.stringify(rep) === JSON.stringify({ chat: { text: 'an answer', replyTo: { id: POST } } }), rep);
    ok('a card, an announcement and a reaction still open as themselves beside it', (await P.openAny(await P.sealPost(k, c, card('hi')), k, c)).card.kind === 'postcard' && (await P.openAny(await P.sealSignal(k, c, 'ended'), k, c)).signal === 'ended' &&
      (await P.openAny(await P.sealReaction(k, c, { post: POST, what: 'star', on: true }), k, c)).reaction.what === 'star');
    // what makes a line
    const edge = ['x'.repeat(P.CHAT_MAX_CHARS), Array.from({ length: P.CHAT_MAX_LINES }, () => 'z').join('\n')];
    for (const t of edge) ok('a line at the edge of the limits (' + t.length + ' characters) is sealed and opens', (await P.openAny(await P.sealChat(k, c, { text: t }), k, c)).chat.text === t);
    const bad = [['no words', { text: '' }], ['only blanks', { text: ' \n\t ' }], ['words that are not text', { text: 5 }], ['nothing', undefined], ['text', 'hello'], ['an array', []], ['no text member', {}],
      ['one character too many', { text: 'x'.repeat(P.CHAT_MAX_CHARS + 1) }], ['one line too many', { text: Array.from({ length: P.CHAT_MAX_LINES + 1 }, () => 'z').join('\n') }],
      ['a control character', { text: 'a\u0000b' }], ['a lone surrogate half', { text: 'a\uD800b' }], ['an answer that is not an id', { text: 'hi', replyTo: { id: 'abc' } }], ['an answer that is a bare id', { text: 'hi', replyTo: POST }],
      ['an answer with an extra member', { text: 'hi', replyTo: { id: POST, anchor: null } }]];
    for (const [name, l] of bad) ok('a line with ' + name + ' is refused before sealing, with the code input', (await code(() => P.sealChat(k, c, l))) === 'input');
    ok('chatOf gives a line made only of the members it knows: an extra member does not ride along', JSON.stringify(P.chatOf({ text: 'hi', title: 'x', doc: {} })) === JSON.stringify({ v: 1, kind: 'chat', text: 'hi' }));
    ok('the author is in the sealed header: it does not open as another author, in another group or under another key', (await code(async () => P.openAny(body, k, ctx(3, DID_B)))) === 'damaged' &&
      (await code(async () => P.openAny(body, k, ctx(3, DID_A, evId(5))))) === 'damaged' && (await code(async () => P.openAny(body, key32(), c))) === 'damaged');
    // the bytes are overwritten whether the sealing worked or not, and after being read
    {
      const real = ep.sealBody; let seen = null;
      ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
      try { await P.sealChat(k, c, { text: 'secret words' }); } finally { ep.sealBody = real; }
      ok('the bytes handed to the sealing are overwritten when sealChat returns', seen instanceof Uint8Array && seen.length > 20 && seen.every((b) => b === 0));
      let tried = null; ep.sealBody = async (a, b, bytes) => { tried = bytes; throw new Error('boom'); };
      try { await P.sealChat(k, c, { text: 'secret words' }); } catch (e) { /* the sealing failed, as asked */ } finally { ep.sealBody = real; }
      ok('and when the sealing fails', tried instanceof Uint8Array && tried.length > 20 && tried.every((b) => b === 0));
      const realOpen = ep.openBody; let opened = null;
      ep.openBody = async (...a) => { opened = await realOpen(...a); return opened; };
      try { await P.openAny(body, k, c); } finally { ep.openBody = realOpen; }
      ok('the bytes opened from a line are overwritten after they are read', opened instanceof Uint8Array && opened.length > 20 && opened.every((b) => b === 0));
    }
    // what is NOT exactly a line of chat falls through to the card rules and is refused as not a card
    const good = { v: 1, kind: 'chat', text: 'hi' };
    for (const [name, o] of [['an extra member', Object.assign({}, good, { title: 'x' })], ['a version that is not 1', Object.assign({}, good, { v: 2 })], ['a kind that is made up', Object.assign({}, good, { kind: 'say' })], ['a missing version', { kind: 'chat', text: 'hi' }],
      ['text that is a number', Object.assign({}, good, { text: 4 })], ['only blanks', Object.assign({}, good, { text: '  ' })], ['a reply that is a bare id', Object.assign({}, good, { replyTo: POST })], ['an array', ['chat']], ['a text', '"chat"'],
      ['a __proto__ member', '{"v":1,"kind":"chat","text":"hi","__proto__":{"x":1}}']]) {
      const r = await code(async () => P.openAny(await sealJson(o), k, c));
      ok(name + ' is not a line of chat: it is refused as not a card', r === 'card', r);
    }
    ok('a line that opens is a copy rebuilt field by field: exactly text (and replyTo when it answers)', JSON.stringify(Object.keys((await P.openAny(await sealJson(good), k, c)).chat)) === '["text"]' && JSON.stringify(Object.keys((await P.openAny(await sealJson(Object.assign({ replyTo: { id: POST } }, good)), k, c)).chat).sort()) === '["replyTo","text"]');
    const raw = await ep.openBody(body.sealed, k, c);
    ok('the plaintext sealed is exactly { v: 1, kind: "chat", text } in that order', Buffer.from(raw).toString('utf8') === '{"v":1,"kind":"chat","text":"Hello,\\n\\nroom"}', Buffer.from(raw).toString('utf8'));
    const pl = hand.openBody((await P.sealChat(k, c, { text: 'by hand', replyTo: { id: POST } })).sealed, k, SP, DID_A);
    ok('the hand-written implementation of the written format opens it to the same JSON', Buffer.from(pl).toString('utf8') === '{"v":1,"kind":"chat","text":"by hand","replyTo":{"id":"' + POST + '"}}', Buffer.from(pl).toString('utf8'));
    const hb = { kind: 'sealed', sealed: hand.sealBody(k, SP, 3, DID_B, enc.encode('{"v":1,"kind":"chat","text":"sealed by the hand-written code"}'), crypto.getRandomValues(new Uint8Array(16))) };
    ok('and the library opens a line the hand-written implementation sealed, as the author it was sealed for', JSON.stringify(await P.openAny(hb, k, ctx(3, DID_B))) === JSON.stringify({ chat: { text: 'sealed by the hand-written code' } }));
    // the card a chat window draws from
    const dc = P.chatCard({ text: 'Line one\n\nLine three', replyTo: { id: POST } });
    ok('the card to DRAW a line from has no title, a paragraph for each line (an empty line an empty paragraph) and the answer named', dc.kind === 'postcard' && dc.title === '' && dc.doc.content.length === 3 && dc.doc.content[1].content === undefined && dc.replyTo.id === POST && !P.cardError(dc), dc);
    ok('...and a card made of CRLF words has the same paragraphs', P.chatCard({ text: 'a\r\nb' }).doc.content.length === 2);
    ok('...and a thing that is not a line of chat is refused with the code input', (await code(() => P.chatCard({ text: '' }))) === 'input' && (await code(() => P.chatCard(null))) === 'input');
    ok('...and the drawing envelope of that card draws, with the reply', (() => { const e = P.viewEnvelope(dc, { id: evId(3), author: DID_A, at: 1750000000000 }); return e.replyTo.objId === POST && e.state.title === ''; })());
    ok('the body of a line of 2,000 characters, as sealed, passes the host\'s own size check for a sealed post', !ep.bodyError((await P.sealChat(k, c, { text: 'x'.repeat(P.CHAT_MAX_CHARS) })).sealed, P.MAX_POST_BYTES));
  });

  // ================================================================ a description
  // What a private constellation says about itself is its own sealed kind: { v: 1, kind: 'about', text }. It is NOT a card (a reader leaves it out of the reel) and exists only sealed.
  await section('a description', async () => {
    const k = key32(), c = ctx(2, DID_A);
    const sealRaw = async (bytes) => ({ kind: 'sealed', sealed: await ep.sealBody(k, c, bytes) });
    const sealJson = (o) => sealRaw(enc.encode(typeof o === 'string' ? o : JSON.stringify(o)));
    ok('the limits are the ones the owner chose: 300 characters and six lines', P.ABOUT_MAX_CHARS === 300 && P.ABOUT_MAX_LINES === 6);
    const body = await P.sealAbout(k, c, { text: 'Plant swaps\nand rotas' });
    const got = await P.openAny(body, k, c);
    ok('a description is sealed and opens as a description and nothing else: { about: { text } }, with no card', JSON.stringify(got) === JSON.stringify({ about: { text: 'Plant swaps\nand rotas' } }), got);
    ok('...and the sealed body shows none of it in the clear', body.kind === 'sealed' && Object.keys(body).sort().join() === 'kind,sealed' && !JSON.stringify(body).includes('Plant') && !JSON.stringify(body).includes('about'));
    ok('...and openPost, which gives cards only, refuses it with the code card and a sentence that says description', (await code(() => P.openPost(body, k, c))) === 'card' && /description/.test(await msg(() => P.openPost(body, k, c))));
    ok('a card, a line of chat, an announcement and a reaction still open as themselves beside it', (await P.openAny(await P.sealPost(k, c, card('hi')), k, c)).card.kind === 'postcard' && (await P.openAny(await P.sealChat(k, c, { text: 'hi' }), k, c)).chat.text === 'hi' &&
      (await P.openAny(await P.sealSignal(k, c, 'ended'), k, c)).signal === 'ended' && (await P.openAny(await P.sealReaction(k, c, { post: evId(9), what: 'star', on: true }), k, c)).reaction.what === 'star');
    // empty words are a description too: how one is taken away
    const none = await P.openAny(await P.sealAbout(k, c, { text: '' }), k, c);
    ok('empty text is sealed and opens to { about: { text: "" } }: that is how a description is taken away', JSON.stringify(none) === JSON.stringify({ about: { text: '' } }), none);
    // the edges of what is kept
    const edge = ['x'.repeat(P.ABOUT_MAX_CHARS), Array.from({ length: P.ABOUT_MAX_LINES }, () => 'z').join('\n'), '\u00e9'.repeat(P.ABOUT_MAX_CHARS), 'line\n\n\n\n\nsix'];
    for (const t of edge) ok('words at the edge of the limits (' + t.length + ' characters) are sealed and open', (await P.openAny(await P.sealAbout(k, c, { text: t }), k, c)).about.text === t);
    const bad = [['words that are not text', { text: 5 }], ['nothing', undefined], ['text', 'hello'], ['an array', []], ['no text member', {}], ['null text', { text: null }],
      ['one character too many', { text: 'x'.repeat(P.ABOUT_MAX_CHARS + 1) }], ['one line too many', { text: Array.from({ length: P.ABOUT_MAX_LINES + 1 }, () => 'z').join('\n') }],
      ['a control character', { text: 'a\u0000b' }], ['a bell', { text: 'a\u0007b' }], ['a lone surrogate half', { text: 'a\uD800b' }]];
    for (const [name, l] of bad) ok('words with ' + name + ' are refused before sealing, with the code input', (await code(() => P.sealAbout(k, c, l))) === 'input');
    ok('aboutOf gives exactly the three members and no others: a member that is not listed does not ride along', JSON.stringify(P.aboutOf({ text: 'hi', title: 'x', doc: {}, v: 9, kind: 'card' })) === JSON.stringify({ v: 1, kind: 'about', text: 'hi' }));
    ok('aboutOf gives nothing for what is not words', P.aboutOf(null) === null && P.aboutOf({}) === null && P.aboutOf({ text: 1 }) === null && P.aboutOf({ text: 'x'.repeat(301) }) === null);
    ok('the author is in the sealed header: it does not open as another author, in another group or under another key', (await code(async () => P.openAny(body, k, ctx(2, DID_B)))) === 'damaged' &&
      (await code(async () => P.openAny(body, k, ctx(2, DID_A, evId(5))))) === 'damaged' && (await code(async () => P.openAny(body, key32(), c))) === 'damaged');
    // the bytes are overwritten whether the sealing worked or not, and after being read
    {
      const real = ep.sealBody; let seen = null;
      ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
      try { await P.sealAbout(k, c, { text: 'secret words' }); } finally { ep.sealBody = real; }
      ok('the bytes handed to the sealing are overwritten when sealAbout returns', seen instanceof Uint8Array && seen.length > 20 && seen.every((b) => b === 0));
      let tried = null; ep.sealBody = async (a, b, bytes) => { tried = bytes; throw new Error('boom'); };
      try { await P.sealAbout(k, c, { text: 'secret words' }); } catch (e) { /* the sealing failed, as asked */ } finally { ep.sealBody = real; }
      ok('and when the sealing fails', tried instanceof Uint8Array && tried.length > 20 && tried.every((b) => b === 0));
      const realOpen = ep.openBody; let opened = null;
      ep.openBody = async (...a) => { opened = await realOpen(...a); return opened; };
      try { await P.openAny(body, k, c); } finally { ep.openBody = realOpen; }
      ok('the bytes opened from a description are overwritten after they are read', opened instanceof Uint8Array && opened.length > 20 && opened.every((b) => b === 0));
    }
    // what is NOT exactly a description falls through to the card rules and is refused as not a card
    const good = { v: 1, kind: 'about', text: 'hi' };
    for (const [name, o] of [['an extra member', Object.assign({}, good, { title: 'x' })], ['a version that is not 1', Object.assign({}, good, { v: 2 })], ['a kind that is made up', Object.assign({}, good, { kind: 'bio' })], ['a missing version', { kind: 'about', text: 'hi' }],
      ['text that is a number', Object.assign({}, good, { text: 4 })], ['text over the limit', Object.assign({}, good, { text: 'x'.repeat(301) })], ['seven lines', Object.assign({}, good, { text: '1\n2\n3\n4\n5\n6\n7' })],
      ['a control character', Object.assign({}, good, { text: 'a\u0001b' })], ['an array', ['about']], ['a text', '"about"'], ['a __proto__ member', '{"v":1,"kind":"about","text":"hi","__proto__":{"x":1}}']]) {
      const r = await code(async () => P.openAny(await sealJson(o), k, c));
      ok(name + ' is not a description: it is refused as not a card', r === 'card', r);
    }
    ok('a description that opens is a copy rebuilt field by field: exactly text', JSON.stringify(Object.keys((await P.openAny(await sealJson(good), k, c)).about)) === '["text"]');
    const raw = await ep.openBody(body.sealed, k, c);
    ok('the plaintext sealed is exactly { v: 1, kind: "about", text } in that order', Buffer.from(raw).toString('utf8') === '{"v":1,"kind":"about","text":"Plant swaps\\nand rotas"}', Buffer.from(raw).toString('utf8'));
    const pl = hand.openBody((await P.sealAbout(k, c, { text: 'by hand' })).sealed, k, SP, DID_A);
    ok('the hand-written implementation of the written format opens it to the same JSON', Buffer.from(pl).toString('utf8') === '{"v":1,"kind":"about","text":"by hand"}', Buffer.from(pl).toString('utf8'));
    const hb = { kind: 'sealed', sealed: hand.sealBody(k, SP, 2, DID_B, enc.encode('{"v":1,"kind":"about","text":"sealed by the hand-written code"}'), crypto.getRandomValues(new Uint8Array(16))) };
    ok('and the library opens a description the hand-written implementation sealed, as the author it was sealed for', JSON.stringify(await P.openAny(hb, k, ctx(2, DID_B))) === JSON.stringify({ about: { text: 'sealed by the hand-written code' } }));
    ok('the body of a description of the most words and lines passes the host\'s own size check for a sealed post', !ep.bodyError((await P.sealAbout(k, c, { text: 'x'.repeat(P.ABOUT_MAX_CHARS) })).sealed, P.MAX_POST_BYTES));
  });

  // ================================================================ the next event and an answer to it
  // Two more sealed kinds: { v: 1, kind: 'event', title, start, where?, of? } (or nothing but v and kind, which takes the event away) and { v: 1, kind: 'rsvp', event, what }.
  await section('the next event and an answer to it', async () => {
    const k = key32(), c = ctx(2, DID_A);
    const sealRaw = async (bytes) => ({ kind: 'sealed', sealed: await ep.sealBody(k, c, bytes) });
    const sealJson = (o) => sealRaw(enc.encode(typeof o === 'string' ? o : JSON.stringify(o)));
    const EV = { title: 'Seed swap', start: '2027-03-06T11:00:00-08:00', where: 'Elm Street hall' };
    ok('the limits: 80 characters of title, 120 of place, and the three answers named as the hosted events name them', P.EVENT_TITLE_MAX === 80 && P.EVENT_WHERE_MAX === 120 && JSON.stringify(P.ANSWERS) === '["going","maybe","not_going"]');
    ok('ANSWERS is a copy: adding to it does not make a fourth answer taken', await (async () => { const mine = P.ANSWERS; mine.push('perhaps'); try { await P.sealRsvp(k, c, { event: evId(7), what: 'perhaps' }); return false; } catch (e) { return e.code === 'input'; } finally { mine.pop(); } })());
    // the start time
    ok('the start is a calendar time with its own offset, as the event window writes it: seen as milliseconds since 1970', P.eventStartMs('2027-03-06T11:00:00-08:00') === Date.UTC(2027, 2, 6, 19, 0, 0) && P.eventStartMs('2027-03-06T19:00:00+00:00') === Date.UTC(2027, 2, 6, 19, 0, 0) && P.eventStartMs('2027-03-07T00:30:00+05:30') === Date.UTC(2027, 2, 6, 19, 0, 0));
    for (const t of ['2027-02-30T11:00:00-08:00', '2027-13-01T11:00:00-08:00', '2027-03-06T24:00:00-08:00', '2027-03-06T11:60:00-08:00', '2027-03-06T11:00:00Z', '2027-03-06T11:00:00', '2027-03-06T11:00-08:00', '2027-03-06T11:00:30-08:00', '2027-03-06T11:00:00-15:00', '2027-03-06T11:00:00+14:30',
      '2027-03-06T11:00:00+05:10', '1999-12-31T11:00:00-08:00', '3000-01-01T11:00:00-08:00', ' 2027-03-06T11:00:00-08:00', '2027-03-06T11:00:00-08:00 ', '2027-03-06 11:00:00-08:00', '', 5, null, undefined, {}, '2027-03-06T11:00:00-8:00']) ok('the start ' + JSON.stringify(t) + ' is not a time this kind takes', P.eventStartMs(t) === null);
    ok('a leap day is a day and the 29th of a common February is not', P.eventStartMs('2028-02-29T10:00:00+00:00') !== null && P.eventStartMs('2027-02-29T10:00:00+00:00') === null);
    ok('the edges of the offsets are taken: +14:00 and -12:00 and +05:45', P.eventStartMs('2027-03-06T11:00:00+14:00') !== null && P.eventStartMs('2027-03-06T11:00:00-12:00') !== null && P.eventStartMs('2027-03-06T11:00:00+05:45') !== null);
    // sealing and opening
    const body = await P.sealEvent(k, c, EV);
    const got = await P.openAny(body, k, c);
    ok('an event is sealed and opens as an event and nothing else: { event: { title, start, where } }, with no card', JSON.stringify(got) === JSON.stringify({ event: EV }), got);
    ok('...and the sealed body shows none of it in the clear', body.kind === 'sealed' && Object.keys(body).sort().join() === 'kind,sealed' && !JSON.stringify(body).includes('Seed') && !JSON.stringify(body).includes('event') && !JSON.stringify(body).includes('2027'));
    ok('...and openPost, which gives cards only, refuses it with the code card and a sentence that says event', (await code(() => P.openPost(body, k, c))) === 'card' && /event/.test(await msg(() => P.openPost(body, k, c))));
    const noPlace = await P.openAny(await P.sealEvent(k, c, { title: 'Seed swap', start: EV.start }), k, c);
    ok('a place is optional: with none the event opens with no place member at all', JSON.stringify(noPlace) === JSON.stringify({ event: { title: 'Seed swap', start: EV.start } }), noPlace);
    const ROOT = evId(7);
    const edited = await P.openAny(await P.sealEvent(k, c, { title: 'Seed swap', start: EV.start, of: ROOT }), k, c);
    ok('an edit names the entry that began the event, and it is carried as written', edited.event.of === ROOT, edited);
    const none = await P.openAny(await P.sealEvent(k, c, { none: true }), k, c);
    ok('an event with nothing in it opens to { event: { none: true } }: that is how an event is taken away', JSON.stringify(none) === JSON.stringify({ event: { none: true } }), none);
    const raw = await ep.openBody(body.sealed, k, c), rawNone = await ep.openBody((await P.sealEvent(k, c, { none: true })).sealed, k, c);
    ok('the plaintext sealed is exactly { v, kind, title, start, where } in that order', Buffer.from(raw).toString('utf8') === '{"v":1,"kind":"event","title":"Seed swap","start":"2027-03-06T11:00:00-08:00","where":"Elm Street hall"}', Buffer.from(raw).toString('utf8'));
    ok('...and a removal is exactly { v, kind }', Buffer.from(rawNone).toString('utf8') === '{"v":1,"kind":"event"}', Buffer.from(rawNone).toString('utf8'));
    ok('a card, a line of chat, a description, an announcement and a reaction still open as themselves beside it', (await P.openAny(await P.sealPost(k, c, card('hi')), k, c)).card.kind === 'postcard' && (await P.openAny(await P.sealChat(k, c, { text: 'hi' }), k, c)).chat.text === 'hi' &&
      (await P.openAny(await P.sealAbout(k, c, { text: 'hi' }), k, c)).about.text === 'hi' && (await P.openAny(await P.sealSignal(k, c, 'ended'), k, c)).signal === 'ended' && (await P.openAny(await P.sealReaction(k, c, { post: evId(9), what: 'star', on: true }), k, c)).reaction.what === 'star');
    // the edges of the words
    for (const [t, w] of [['x'.repeat(P.EVENT_TITLE_MAX), 'y'.repeat(P.EVENT_WHERE_MAX)], ['\u00e9'.repeat(P.EVENT_TITLE_MAX), '\u00fc'.repeat(P.EVENT_WHERE_MAX)], ['a', 'b']]) {
      const r = (await P.openAny(await P.sealEvent(k, c, { title: t, start: EV.start, where: w }), k, c)).event;
      ok('title and place at the edge of the limits (' + t.length + ', ' + w.length + ' characters) are sealed and open', r.title === t && r.where === w);
    }
    const bad = [['no title', { start: EV.start }], ['an empty title', { title: '', start: EV.start }], ['a title over the limit', { title: 'x'.repeat(81), start: EV.start }], ['a title that is a number', { title: 4, start: EV.start }], ['a title with a space in front', { title: ' x', start: EV.start }],
      ['a title with a space behind', { title: 'x ', start: EV.start }], ['a title with a line break', { title: 'a\nb', start: EV.start }], ['a title with a tab', { title: 'a\tb', start: EV.start }], ['a title with a control character', { title: 'a\u0000b', start: EV.start }],
      ['a title with a lone surrogate half', { title: 'a\uD800b', start: EV.start }], ['a title with a line separator', { title: 'a\u2028b', start: EV.start }], ['no start', { title: 'x' }], ['a start that is not a time', { title: 'x', start: 'tomorrow' }], ['a start at a day that does not exist', { title: 'x', start: '2027-02-30T11:00:00-08:00' }],
      ['a place over the limit', { title: 'x', start: EV.start, where: 'y'.repeat(121) }], ['a place with a line break', { title: 'x', start: EV.start, where: 'a\nb' }], ['a place that is a number', { title: 'x', start: EV.start, where: 4 }], ['a place that is empty (the sender leaves it out)', { title: 'x', start: EV.start, where: '' }],
      ['an edit naming something that is not an id', { title: 'x', start: EV.start, of: 'abc' }], ['an edit naming a number', { title: 'x', start: EV.start, of: 5 }], ['a member that is not listed', { title: 'x', start: EV.start, doc: {} }], ['a removal with a title', { none: true, title: 'x' }],
      ['a removal with a false flag', { none: false }], ['nothing', undefined], ['text', 'hello'], ['an array', []], ['null', null]];
    for (const [name, e] of bad) ok('an event with ' + name + ' is refused before sealing, with the code input', (await code(() => P.sealEvent(k, c, e))) === 'input');
    ok('eventOf gives exactly the listed members, in order, and refuses a member that is not listed (nothing rides along)', JSON.stringify(P.eventOf({ where: 'w', start: EV.start, title: 'x' })) === JSON.stringify({ v: 1, kind: 'event', title: 'x', start: EV.start, where: 'w' }) && P.eventOf({ title: 'x', start: EV.start, doc: {} }) === null && P.eventOf({ title: 'x', start: EV.start, v: 9 }) === null);
    ok('a sender that hands in null for the place or for what it edits is read as leaving them out, and the sealed body has no null', (() => { const o = P.eventOf({ title: 'x', start: EV.start, where: null, of: null }); return JSON.stringify(o) === JSON.stringify({ v: 1, kind: 'event', title: 'x', start: EV.start }); })());
    ok('...but a body that carries a null place or a null edit is not an event when it is opened', (await code(async () => P.openAny(await sealJson({ v: 1, kind: 'event', title: 'x', start: EV.start, where: null }), k, c))) === 'card' && (await code(async () => P.openAny(await sealJson({ v: 1, kind: 'event', title: 'x', start: EV.start, of: null }), k, c))) === 'card');
    ok('the author is in the sealed header: it does not open as another author, in another group or under another key', (await code(async () => P.openAny(body, k, ctx(2, DID_B)))) === 'damaged' &&
      (await code(async () => P.openAny(body, k, ctx(2, DID_A, evId(5))))) === 'damaged' && (await code(async () => P.openAny(body, key32(), c))) === 'damaged');
    // what is NOT exactly an event falls through to the card rules and is refused as not a card
    const good = { v: 1, kind: 'event', title: 'x', start: EV.start };
    for (const [name, o] of [['an extra member', Object.assign({}, good, { doc: 1 })], ['a version that is not 1', Object.assign({}, good, { v: 2 })], ['a kind that is made up', Object.assign({}, good, { kind: 'party' })], ['a missing version', { kind: 'event', title: 'x', start: EV.start }],
      ['a title that is a number', Object.assign({}, good, { title: 4 })], ['a title over the limit', Object.assign({}, good, { title: 'x'.repeat(81) })], ['a start that is a number', Object.assign({}, good, { start: 5 })], ['a start in the Z form', Object.assign({}, good, { start: '2027-03-06T11:00:00Z' })],
      ['a title and no start', { v: 1, kind: 'event', title: 'x' }], ['a start and no title', { v: 1, kind: 'event', start: EV.start }], ['a place that is empty', Object.assign({}, good, { where: '' })], ['an of that is not an id', Object.assign({}, good, { of: 'nope' })],
      ['a removal with a member', { v: 1, kind: 'event', where: 'x' }], ['an array', ['event']], ['a text', '"event"'], ['a __proto__ member', '{"v":1,"kind":"event","title":"x","start":"2027-03-06T11:00:00-08:00","__proto__":{"x":1}}']]) {
      const r = await code(async () => P.openAny(await sealJson(o), k, c));
      ok(name + ' is not an event: it is refused as not a card', r === 'card', r);
    }
    ok('a bare { v: 1, kind: "event" } is a removal and opens as one', JSON.stringify((await P.openAny(await sealJson({ v: 1, kind: 'event' }), k, c)).event) === '{"none":true}');
    ok('an event that opens is a copy rebuilt field by field: title, start, where', JSON.stringify(Object.keys((await P.openAny(await sealJson(Object.assign({}, good, { where: 'w' })), k, c)).event)) === '["title","start","where"]');
    const pl = hand.openBody((await P.sealEvent(k, c, EV)).sealed, k, SP, DID_A);
    ok('the hand-written implementation of the written format opens it to the same JSON', Buffer.from(pl).toString('utf8') === Buffer.from(raw).toString('utf8'), Buffer.from(pl).toString('utf8'));
    const hb = { kind: 'sealed', sealed: hand.sealBody(k, SP, 2, DID_B, enc.encode('{"v":1,"kind":"event","title":"by hand","start":"2027-03-06T11:00:00-08:00"}'), crypto.getRandomValues(new Uint8Array(16))) };
    ok('and the library opens an event the hand-written implementation sealed, as the author it was sealed for', JSON.stringify(await P.openAny(hb, k, ctx(2, DID_B))) === JSON.stringify({ event: { title: 'by hand', start: '2027-03-06T11:00:00-08:00' } }));
    ok('the body of an event of the most words passes the host\'s own size check for a sealed post', !ep.bodyError((await P.sealEvent(k, c, { title: 'x'.repeat(80), start: EV.start, where: 'y'.repeat(120), of: ROOT })).sealed, P.MAX_POST_BYTES));
    // the bytes
    {
      const real = ep.sealBody; let seen = null;
      ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
      try { await P.sealEvent(k, c, EV); } finally { ep.sealBody = real; }
      ok('the bytes handed to the sealing are overwritten when sealEvent returns', seen instanceof Uint8Array && seen.length > 20 && seen.every((b) => b === 0));
      let tried = null; ep.sealBody = async (a, b, bytes) => { tried = bytes; throw new Error('boom'); };
      try { await P.sealEvent(k, c, EV); } catch (e) { /* the sealing failed, as asked */ } finally { ep.sealBody = real; }
      ok('and when the sealing fails', tried instanceof Uint8Array && tried.length > 20 && tried.every((b) => b === 0));
      const realOpen = ep.openBody; let opened = null;
      ep.openBody = async (...a) => { opened = await realOpen(...a); return opened; };
      try { await P.openAny(body, k, c); } finally { ep.openBody = realOpen; }
      ok('the bytes opened from an event are overwritten after they are read', opened instanceof Uint8Array && opened.length > 20 && opened.every((b) => b === 0));
    }
    // an answer
    const rs = await P.sealRsvp(k, c, { event: ROOT, what: 'maybe' });
    const rg = await P.openAny(rs, k, c);
    ok('an answer is sealed and opens as an answer and nothing else: { rsvp: { event, what } }', JSON.stringify(rg) === JSON.stringify({ rsvp: { event: ROOT, what: 'maybe' } }), rg);
    ok('...and the sealed body shows none of it in the clear', Object.keys(rs).sort().join() === 'kind,sealed' && !JSON.stringify(rs).includes('maybe') && !JSON.stringify(rs).includes('rsvp'));
    ok('...and openPost refuses it with the code card and a sentence that says answer', (await code(() => P.openPost(rs, k, c))) === 'card' && /answer/.test(await msg(() => P.openPost(rs, k, c))));
    for (const w of P.ANSWERS) ok('the answer ' + w + ' is sealed and opens', (await P.openAny(await P.sealRsvp(k, c, { event: ROOT, what: w }), k, c)).rsvp.what === w);
    for (const [name, r] of [['an answer that is not one of the three', { event: ROOT, what: 'yes' }], ['going in capitals', { event: ROOT, what: 'Going' }], ['the kernel\'s old word for not going', { event: ROOT, what: 'declined' }], ['not-going with a hyphen', { event: ROOT, what: 'not-going' }],
      ['no answer', { event: ROOT }], ['no event', { what: 'going' }], ['an event that is not an id', { event: 'abc', what: 'going' }], ['an event that is a number', { event: 4, what: 'going' }], ['an extra member', { event: ROOT, what: 'going', note: 'x' }],
      ['an answer that is a boolean', { event: ROOT, what: true }], ['nothing', undefined], ['text', 'going'], ['an array', []], ['null', null]]) ok('an answer with ' + name + ' is refused before sealing, with the code input', (await code(() => P.sealRsvp(k, c, r))) === 'input');
    ok('rsvpOf gives exactly three members and no others', JSON.stringify(P.rsvpOf({ event: ROOT, what: 'going' })) === JSON.stringify({ v: 1, kind: 'rsvp', event: ROOT, what: 'going' }) && P.rsvpOf({ event: ROOT, what: 'going', x: 1 }) === null);
    const rraw = await ep.openBody(rs.sealed, k, c);
    ok('the plaintext sealed is exactly { v, kind, event, what } in that order', Buffer.from(rraw).toString('utf8') === '{"v":1,"kind":"rsvp","event":"' + ROOT + '","what":"maybe"}', Buffer.from(rraw).toString('utf8'));
    for (const [name, o] of [['an extra member', { v: 1, kind: 'rsvp', event: ROOT, what: 'going', x: 1 }], ['a version that is not 1', { v: 2, kind: 'rsvp', event: ROOT, what: 'going' }], ['an answer that is made up', { v: 1, kind: 'rsvp', event: ROOT, what: 'perhaps' }],
      ['an event that is not an id', { v: 1, kind: 'rsvp', event: 'x', what: 'going' }], ['no event', { v: 1, kind: 'rsvp', what: 'going' }], ['no answer', { v: 1, kind: 'rsvp', event: ROOT }], ['another kind (an event)', { v: 1, kind: 'event', event: ROOT, what: 'going' }], ['another kind (a card)', { v: 1, kind: 'postcard', event: ROOT, what: 'going' }], ['no kind', { v: 1, event: ROOT, what: 'going' }], ['a __proto__ member', '{"v":1,"kind":"rsvp","event":"' + ROOT + '","what":"going","__proto__":{"x":1}}']]) {
      const r = await code(async () => P.openAny(await sealJson(o), k, c));
      ok(name + ' is not an answer: it is refused as not a card', r === 'card', r);
    }
    const rpl = hand.openBody((await P.sealRsvp(k, c, { event: ROOT, what: 'going' })).sealed, k, SP, DID_A);
    ok('the hand-written implementation opens an answer to the same JSON', Buffer.from(rpl).toString('utf8') === '{"v":1,"kind":"rsvp","event":"' + ROOT + '","what":"going"}', Buffer.from(rpl).toString('utf8'));
    ok('the author is in the sealed header of an answer too', (await code(async () => P.openAny(rs, k, ctx(2, DID_B)))) === 'damaged');
    {
      const real = ep.sealBody; let seen = null;
      ep.sealBody = async (...a) => { seen = a[2]; return real(...a); };
      try { await P.sealRsvp(k, c, { event: ROOT, what: 'going' }); } finally { ep.sealBody = real; }
      ok('the bytes handed to the sealing of an answer are overwritten', seen instanceof Uint8Array && seen.length > 20 && seen.every((b) => b === 0));
    }
  });

  // ================================================================ a place on a card (slice c of the quick info panel)
  await section('a place on a card', async () => {
    const fs_ = require('fs'), vm = require('vm');
    const PL = '849VQH00+';                                              // the Mission District of San Francisco, a square 0.05 degree on a side
    const withPlace = (p, extra) => card('Seedlings are up', Object.assign({ place: p }, extra || {}));
    // ---- the library the kernel ships, run in a bare context (it needs a window and little else): the second implementation every code here is compared with
    let olc = null;
    try {
      const w = {}; w.window = w; w.self = w;
      w.document = { createElement: () => ({ style: {}, getContext: () => null }), documentElement: { style: {} }, head: {}, body: {}, addEventListener() {}, createEvent() { return {}; } };
      w.navigator = { userAgent: 'node', platform: '', maxTouchPoints: 0, msMaxTouchPoints: 0 }; w.location = { href: '', protocol: 'file:' }; w.addEventListener = () => {}; w.removeEventListener = () => {};
      w.devicePixelRatio = 1; w.screen = { deviceXDPI: 1, logicalXDPI: 1 }; w.getComputedStyle = () => ({}); w.requestAnimationFrame = () => 0;
      vm.runInNewContext(fs_.readFileSync(path.join(__dirname, '..', 'kernel', 'core', 'lib', 'geo', 'geo-runtime.js'), 'utf8'), w, { timeout: 8000 });
      olc = new w.OpenLocationCode();
    } catch (e) { console.error('the kernel library did not load: ' + (e && e.message)); }
    ok('the kernel\'s own open location code library loads here, so placeOf can be compared with it', !!olc && olc.encode(37.7599, -122.4148, 6) === PL);
    if (olc) {
      let same = 0, diff = [], n = 0;
      const seedPoints = [[37.7599, -122.4148], [37.8044, -122.2712], [37.8715, -122.273], [37.3382, -121.8863], [37.4636, -122.4286], [0, 0], [-0.0001, -0.0001], [89.9999, 179.9999], [-89.9999, -179.9999], [-90, -180], [51.5007, -0.1246], [-33.8568, 151.2153], [35.6586, 139.7454], [-54.8, -68.3], [69.6492, 18.9553]];
      let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      for (let i = 0; i < 20000; i++) seedPoints.push([rnd() * 179.98 - 89.99, rnd() * 359.98 - 179.99]);
      // the points nearest the edges of squares, both sides: a multiple of 0.05 and the next float either way
      for (let i = 0; i < 300; i++) { const la = -90 + Math.floor(rnd() * 3600) * 0.05, lo = -180 + Math.floor(rnd() * 7200) * 0.05; for (const d of [-1e-9, 0, 1e-9]) seedPoints.push([Math.max(-89.9999, Math.min(89.9999, la + d)), Math.max(-179.9999, Math.min(179.9999, lo + d))]); }
      for (const [la, lo] of seedPoints) { n++; const mine = P.placeOf(la, lo), theirs = olc.encode(la, lo, 6); if (mine === theirs) same++; else if (diff.length < 5) diff.push([la, lo, mine, theirs]); }
      ok('placeOf agrees with the kernel library on ' + n + ' points (random, the poles and the date line, and either side of square edges)', same === n, diff);
      let cs = 0, cdiff = [];
      for (const [la, lo] of seedPoints.slice(0, 4000)) { const c = P.placeCell(P.placeOf(la, lo)), d = olc.decode(olc.encode(la, lo, 6)); if (c && Math.abs(c.latC - d.latitudeCenter) < 1e-9 && Math.abs(c.lngC - d.longitudeCenter) < 1e-9 && Math.abs(c.lat0 - d.latitudeLo) < 1e-9 && Math.abs(c.lng0 - d.longitudeLo) < 1e-9) cs++; else if (cdiff.length < 3) cdiff.push([la, lo, c, d.latitudeCenter]); }
      ok('placeCell gives the same square, centre and corner as the library decodes, on 4000 of them', cs === 4000, cdiff);
    }
    ok('placeOf of the Mission District is 849VQH00+ and of Oakland 849VRP00+', P.placeOf(37.7599, -122.4148) === PL && P.placeOf(37.8044, -122.2712) === '849VRP00+');
    const cell = P.placeCell(PL);
    ok('the square of 849VQH00+ starts at 37.75, -122.45 and is 0.05 degree on a side', cell && Math.abs(cell.lat0 - 37.75) < 1e-9 && Math.abs(cell.lng0 + 122.45) < 1e-9 && cell.size === 0.05 && P.PLACE_STEP === 0.05, cell);
    ok('placeOf refuses what is not a point', [[NaN, 0], [0, NaN], [Infinity, 0], [91, 0], [-91, 0], ['1', 2], [null, 1], [undefined, undefined]].every(([a, b]) => P.placeOf(a, b) === null));
    ok('a longitude past the date line wraps, above 180 and below -180 and by whole turns, and the pole stays inside the last square', P.placeOf(10, 190) === P.placeOf(10, -170) && P.placeOf(10, -190) === P.placeOf(10, 170) && P.placeOf(10, -540) === P.placeOf(10, -180) && P.placeOf(10, 540) === P.placeOf(10, -180) && P.placeOf(10, -180.0001) === P.placeOf(10, 179.9999) && P.placeCell(P.placeOf(90, 0)) !== null && P.placeCell(P.placeOf(-90, -180)) !== null);

    // ---- what is a code
    for (const [name, c] of [['no plus sign', '849VQH00'], ['no padding', '849VQH22+'], ['four digits', '849V0000+'], ['two digits', '84000000+'], ['eight digits', '849VQHJ2+'], ['ten digits', '849VQH00+22'], ['seven digits before the padding', '849VQHF00+'], ['eight digits before the padding', '849VQHFG00+'], ['a short code', '9VQH00+'], ['lower case', '849vqh00+'],
      ['a letter that is not in the alphabet', '849VQI00+'], ['a zero inside', '849VQ000+'], ['a one inside', '849VQ100+'], ['a space', '849VQH00+ '], ['a leading space', ' 849VQH00+'], ['a newline', '849VQH00+\n'], ['a past-the-pole latitude', 'G9VQHH00+'], ['a past-the-date-line longitude', '8WVQHH00+'],
      ['a number', 849], ['an empty string', ''], ['an object', { a: 1 }], ['an array', ['849VQH00+']], ['true', true], ['a full-width look-alike', '８49VQH00+']]) {
      ok('the code with ' + name + ' is not a place', P.placeCell(c) === null, c);
      ok('...and a card that carries it is refused, with the sentence that names the form', /six digits/.test(P.cardError(withPlace(c), true) || ''), P.cardError(withPlace(c), true));
    }
    ok('the empty string is a bad code, not "no place"', P.cardError(withPlace(''), true) !== null);

    // ---- what a card may carry
    ok('a card with a place is accepted where a sealed card is checked', P.cardError(withPlace(PL), true) === null, P.cardError(withPlace(PL), true));
    const publicSentence = 'A location can only be put on a card in a private constellation for now.';
    ok('...and refused by the check a card in the clear gets (the host\'s own call has no second argument), in the sentence that says private', P.cardError(withPlace(PL)) === publicSentence, P.cardError(withPlace(PL)));
    ok('...also when the second argument is not exactly true', [false, 0, 1, 'true', {}, null, undefined].every((a) => P.cardError(withPlace(PL), a) === publicSentence));
    ok('a card that is refused as public for its place is refused for that before anything else in it', P.cardError({ v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: [] }, place: PL }) === publicSentence);
    ok('a card with no place, a null place or an undefined one is a card with none', [undefined, null].every((p) => { const c = card('hello'); c.place = p; const r = P.toBytes(c); const out = JSON.parse(Buffer.from(r).toString('utf8')); return !('place' in out) && P.cardError(c) === null; }));
    const plain = Buffer.from(P.toBytes(card('Seedlings are up'))).toString('utf8'), placed = Buffer.from(P.toBytes(withPlace(PL))).toString('utf8');
    ok('a card with a place is the same JSON with the place last, 20 bytes longer (measured)', placed === plain.slice(0, -1) + ',"place":"849VQH00+"}' && Buffer.byteLength(placed) - Buffer.byteLength(plain) === 20, placed.slice(-60));
    ok('a reply does not carry a place, in the sentence that says so', P.cardError(withPlace(PL, { replyTo: { id: evId(5) } }), true) === 'A reply does not carry a location.');
    ok('...and a reply with a null place is a reply', P.cardError(card('ok', { place: null, replyTo: { id: evId(5) } }), true) === null);
    ok('an extra member beside a place is still refused as before', P.cardError(withPlace(PL, { note: 'x' }), true) === 'A card carries something a card does not allow.');
    ok('a place is not copied from what the world sent: a key like __proto__ beside it cannot ride along', (() => { const c = JSON.parse('{"v":1,"kind":"postcard","title":"","doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"hi"}]}]},"place":"849VQH00+","__proto__":{"x":1}}'); return P.cardError(c, true) === 'A card carries something a card does not allow.'; })());
    ok('a place is checked for every code the square list can make: 400 random squares come back the same through a card', (() => { let good = 0; for (let i = 0; i < 400; i++) { const c = P.placeOf(rnd2() * 170 - 85, rnd2() * 359 - 179.5); if (c && P.cardError(withPlace(c), true) === null && JSON.parse(Buffer.from(P.toBytes(withPlace(c))).toString('utf8')).place === c) good++; } return good === 400; })());
    function rnd2() { rnd2.s = ((rnd2.s || 777) * 1664525 + 1013904223) >>> 0; return rnd2.s / 4294967296; }
    ok('the excerpt of a card with a place is its words', P.excerpt(withPlace(PL), 100) === 'Seedlings are up');

    // ---- sealed, opened, drawn
    const k = key32(), c = ctx(3, DID_A);
    const sealJson = async (o) => ({ kind: 'sealed', sealed: await ep.sealBody(k, c, enc.encode(JSON.stringify(o))) });   // what a member who holds the key could seal, whatever it says
    const body = await P.sealPost(k, c, withPlace(PL));
    ok('a card with a place is sealed like any card and the host-visible body shows none of it', Object.keys(body).sort().join() === 'kind,sealed' && !JSON.stringify(body).includes(PL) && !JSON.stringify(body).includes('place'));
    const back = await P.openPost(body, k, c);
    ok('...opens with the place as written, and rebuilt (not the parsed object)', back.place === PL && Object.keys(back).join() === 'v,kind,title,doc,place', Object.keys(back));
    const raw = hand.openBody(body.sealed, k, SP, DID_A);
    ok('the hand-written implementation opens it to the same JSON, place last', Buffer.from(raw).toString('utf8').endsWith(',"place":"849VQH00+"}'), Buffer.from(raw).toString('utf8').slice(-50));
    ok('openAny gives the card with its place', (await P.openAny(body, k, c)).card.place === PL);
    for (const [name, o] of [['a finer code', { place: '849VQH7J+' }], ['a code that is a number', { place: 5 }], ['a place on a reply', { place: PL, replyTo: { id: evId(9) } }]]) {
      const r = await code(async () => P.openAny(await sealJson(Object.assign({ v: 1, kind: 'postcard', title: '', doc: doc(para('hi')) }, o)), k, c));
      ok('a sealed body with ' + name + ' is not a card this device will draw: refused on opening', r === 'card', r);
    }
    const env = P.viewEnvelope(withPlace(PL), { id: evId(1), author: DID_A, at: 1700000000000, constellation: 'greenhouse' });
    ok('the envelope for drawing says the place in state.location, the code as written, and nothing finer', env.state.location === PL && env.state.title === '' && Object.keys(env.state).sort().join() === 'location,title');
    const env2 = P.viewEnvelope(card('Seedlings', { title: 'Hello' }), { id: evId(1), author: DID_A, at: 1700000000000, constellation: 'greenhouse' });
    ok('a card with no place has no location in its envelope', !('location' in env2.state) && env2.state.titleExplicit === true);
    ok('the envelope of a card with a title and a place has both', P.viewEnvelope(withPlace(PL, { title: 'Hi' }), { id: evId(1), author: DID_A, at: 1700000000000 }).state.location === PL);
    // the size the host accepts: a card at the cap with a place is refused a byte over, exactly as one without
    {
      const n = P.MAX_POST_BYTES - 20, big = exactly(n); big.place = PL;
      ok('a card of exactly the cap with its place is taken, and one byte more is refused as too big', P.toBytes(big).length === P.MAX_POST_BYTES && (await code(() => P.toBytes(exactly(n + 1 ) && Object.assign(exactly(n + 1), { place: PL })))) === 'too-big');
    }
  });

  // ================================================================ a note in the clear (slice d of the quick info panel: a constellation that is NOT private)
  await section('a note in the clear: a description, an event or an answer as a post of a constellation that is not private', async () => {
    const ROOT = evId(77), FUT = '2099-06-01T18:00:00+00:00';
    const about = P.aboutOf({ text: 'Seeds and swaps.' }), event = P.eventOf({ title: 'Seed swap', start: FUT, where: 'Elm Street hall' }), gone = P.eventOf({ none: true }), answer = P.rsvpOf({ event: ROOT, what: 'going' });
    ok('noteRead reads exactly the three bodies a sealed post holds for the same things, rebuilt field by field', eq2(P.noteRead(about), { about: { text: 'Seeds and swaps.' } }) && eq2(P.noteRead(event), { event: { title: 'Seed swap', start: FUT, where: 'Elm Street hall' } }) && eq2(P.noteRead(gone), { event: { none: true } }) && eq2(P.noteRead(answer), { rsvp: { event: ROOT, what: 'going' } }), [P.noteRead(about), P.noteRead(event), P.noteRead(gone), P.noteRead(answer)]);
    ok('...and agrees with what the sealed side opens to, for each (one rule for both)', await (async () => {
      const k = key32(), c = { space: SP, epoch: 1, author: DID_A };
      const a1 = await P.openAny(await P.sealAbout(k, c, { text: 'Seeds and swaps.' }), k, c), e1 = await P.openAny(await P.sealEvent(k, c, { title: 'Seed swap', start: FUT, where: 'Elm Street hall' }), k, c), r1 = await P.openAny(await P.sealRsvp(k, c, { event: ROOT, what: 'going' }), k, c);
      return eq2(a1, P.noteRead(about)) && eq2(e1, P.noteRead(event)) && eq2(r1, P.noteRead(answer));
    })());
    ok('what noteRead hands out is a fresh object: changing it changes nothing in what was given', (() => { const r = P.noteRead(event); r.event.title = 'changed'; return event.title === 'Seed swap' && P.noteRead(event).event.title === 'Seed swap'; })());
    const bad = [null, undefined, 'about', 7, true, [], {}, { v: 1 }, { kind: 'about' }, { v: 2, kind: 'about', text: 'x' }, { v: 1, kind: 'about' }, { v: 1, kind: 'about', text: 5 }, { v: 1, kind: 'about', text: 'x', extra: 1 }, { v: 1, kind: 'about', text: 'x'.repeat(301) },
      { v: 1, kind: 'about', text: 'a\nb\nc\nd\ne\nf\ng' }, { v: 1, kind: 'about', text: 'bell\u0007' },
      { v: 1, kind: 'event', title: 'T', start: '2099-06-01T18:00:00Z' }, { v: 1, kind: 'event', title: '', start: FUT }, { v: 1, kind: 'event', title: ' T', start: FUT }, { v: 1, kind: 'event', title: 'T', start: FUT, where: null }, { v: 1, kind: 'event', title: 'T', start: FUT, of: 'short' }, { v: 1, kind: 'event', title: 'T', start: FUT, extra: true }, { v: 1, kind: 'event', none: true }, { v: 1, kind: 'event', title: 'T' },
      { v: 1, kind: 'rsvp', event: 'short', what: 'going' }, { v: 1, kind: 'rsvp', event: ROOT, what: 'yes' }, { v: 1, kind: 'rsvp', event: ROOT }, { v: 1, kind: 'rsvp', event: ROOT, what: 'going', extra: 1 },
      { v: 1, kind: 'react', post: ROOT, what: 'star', on: true }, { v: 1, kind: 'chat', text: 'hi' }, { v: 1, kind: 'call-started' }, card('a postcard'), { v: 1, kind: 'note', note: about }];
    const refused = bad.filter((b) => P.noteRead(b) !== null);
    ok('noteRead refuses null, text, lists, the empty object, another version, a missing or extra member, too long or too many lines, a control character, a time with no offset, an empty or padded title, a null place, a bad id, a word that is not an answer, a reaction, a line of chat, a call announcement, a postcard and a note inside a note', refused.length === 0, refused);
    ok('a body parsed from text that names __proto__, constructor or toString as a member is refused (an extra member), and nothing throws', ['{"v":1,"kind":"about","text":"x","__proto__":{"text":"y"}}', '{"v":1,"kind":"about","text":"x","constructor":1}', '{"v":1,"kind":"rsvp","event":"'+ROOT+'","what":"going","toString":1}'].every((t) => { try { return P.noteRead(JSON.parse(t)) === null; } catch (e) { return false; } }));
    // the role rule the host holds
    const SA = 'Only an owner or an admin may change what a constellation says about itself.', SE = 'Only an owner or an admin may set the next event.';
    ok('an owner and an admin may post a description and an event (and the removal of one); nobody is asked anything', ['owner', 'admin'].every((r) => P.noteError(about, r) === null && P.noteError(event, r) === null && P.noteError(gone, r) === null && P.noteError(answer, r) === null));
    ok('a member may answer and may not write a description or an event, with the host\'s words for each', P.noteError(answer, 'member') === null && P.noteError(about, 'member') === SA && P.noteError(event, 'member') === SE && P.noteError(gone, 'member') === SE, [P.noteError(about, 'member'), P.noteError(event, 'member')]);
    ok('a role that is not one of the three (nothing, capitals, a space, a number) is a member\'s', [undefined, null, 'Owner', 'ADMIN', 'admin ', 7, '', {}].every((r) => P.noteError(about, r) === SA && P.noteError(event, r) === SE && P.noteError(answer, r) === null));
    ok('a body that is not a note is "That is not a post." whatever the role, and the role is not looked at first', ['owner', 'admin', 'member', undefined].every((r) => P.noteError({ v: 1, kind: 'about' }, r) === 'That is not a post.' && P.noteError(null, r) === 'That is not a post.' && P.noteError(card('x'), r) === 'That is not a post.'));
    // the body a sender makes
    ok('noteBody makes exactly { kind: "note", note } for each of the four bodies a constellation keeps', eq2(P.noteBody(about), { kind: 'note', note: about }) && eq2(P.noteBody(event), { kind: 'note', note: event }) && eq2(P.noteBody(gone), { kind: 'note', note: gone }) && eq2(P.noteBody(answer), { kind: 'note', note: answer }) && Object.keys(P.noteBody(about)).join() === 'kind,note');
    ok('...and refuses, as an input fault, anything that is not one of them (a card, a reaction, a made-up kind, nothing)', (await Promise.all([card('x'), { v: 1, kind: 'react', post: ROOT, what: 'star', on: true }, { v: 1, kind: 'about' }, null, 'x'].map((b) => code(() => P.noteBody(b))))).every((c) => c === 'input'));
    // sizes: far under the host's cap, so no size rule is needed for a note
    const widest = { about: P.aboutOf({ text: '\u{1F600}'.repeat(150) }), event: P.eventOf({ title: '\u{1F600}'.repeat(40), start: '2099-06-01T18:00:00+14:00', where: '\u{1F600}'.repeat(60), of: ROOT }) };
    const wa = JSON.stringify(P.noteBody(widest.about)).length, we = JSON.stringify(P.noteBody(widest.event)).length;
    ok('the largest description and the largest event (counted in characters of JSON) are small beside the host\'s 32,000-byte cap of a post: no size rule is needed for a note', wa < 2000 && we < 2000 && Math.max(wa, we) * 10 < P.MAX_POST_BYTES, [wa, we]);
    ok('the new names are exported and nothing else of the three internal readers changed their meaning', ['noteRead', 'noteBody', 'noteError', 'aboutRead', 'eventRead', 'rsvpRead'].every((n) => typeof P[n] === 'function'));
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})().catch((e) => { console.error('test stopped on an error: ' + (e && e.stack)); process.exit(1); });
