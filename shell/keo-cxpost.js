// A postcard in a private constellation: what one is, what may be sent as one, how it is sealed under the group key and how one that somebody else sent is
// opened and checked. Loaded as a plain script in the shell page (window.keoCxPost) and require()d by the tests that run without a browser. Called by
// keo-cxwrite.js `post` (the bridge op cx.post), `signal` (the call announcements keo-cxcall.js makes) and `react` (the bridge op cx.react); opened by keo-cxfeed.js.
//
// WHAT IS SEALED. The host's `post` event of a private constellation is { kind: 'sealed', sealed } (keo-cxstate.js, keo-server lib/clog.js). `sealed` is
// keo-epoch.js sealBody: AES-256-GCM under a key made from the group key of the post's epoch, with the constellation, the epoch and the AUTHOR in the
// authenticated header, so a post cannot be moved to another group or put under another person's name. The group key reaches each member in a copy sealed to
// their mail key (X-Wing, a hybrid with ML-KEM-768), which is where the post-quantum part is; this file adds no cryptography of its own.
// The plaintext is ONE JSON object, the card:
//   { v: 1, kind: 'postcard', title, doc, replyTo?, place? }
//     title    the author's own title, or '' (at most 200 characters; never taken out of the text)
//     doc      a ProseMirror document, the shape the kernel's postcard renderer (PostCardUtils snapshotToHtml) draws, cut down to what is listed below
//     replyTo  { id }: the 43-character id of the post this one answers; the host never sees it, a reader builds the thread from the opened cards
//     place    where the card is from, as an open location code of exactly six digits and its padding, such as '849VQH00+': a square 0.05 degrees on a side (5.6 km tall, 4.4 km wide at San
//              Francisco), never a finer one. Only a SEALED card (a private constellation) may carry one, and a reply never does. `check` works the square out again from the code
//              (placeCell) and refuses anything that is not exactly the code of one, so a finer or odd code is refused, never trimmed. It is sealed with the rest of the card, so
//              the host does not see it. `cardError` (the host's own check of a card in the clear) refuses it unless it is told a sealed card is being checked.
// The host sees the author, the epoch, the size and the time it received the event, and nothing else.
//
// WHAT IS REFUSED, and why it is stricter than the kernel's own envelope. A card is read by people who did not write it, from a body that anybody in the group
// may put there, so what comes out of `openPost` is rebuilt from scratch by `cardError`'s own rules and never a copy of what was parsed (an unknown member, a
// prototype key or a node type that is not listed cannot ride along). The renderer escapes text but writes some values into a style or a link; those are held
// to a narrow shape here so that a card cannot point a style at a picture on somebody's server (a request that tells them who looked) or open a link that is
// not a web or mail address. Nothing that fetches from outside the card is allowed in this first slice: no image, video, audio, embedded part, link preview,
// code cell or maths node, and no attachment. A card with one is refused in plain words.
//   nodes: paragraph, heading (1-6), bullet_list, ordered_list, check_list, list_item, blockquote, code_block, hard_break, text
//   marks: bold, italic, code, underline, strike, superscript, subscript, link (http, https or mailto), textColor, backgroundColor (a hex colour or rgb()),
//          fontFamily (one to four names, each letters, digits, spaces and hyphens, bare or in a pair of quotes; see familyOk), fontSize (a number with px, pt,
//          em, rem or %)
// The list is taken from what the RENDERER handles (the kernel's PostCardUtils.js), not from the editor's own schema. What the real editor writes was measured
// with tests/keo-cxpost-editor-probe.js (2026-12-05, 36 scenarios, one headless run: all pass but an empty editor, which has no words). Three things it writes
// mean nothing to a card and are let through and NOT kept: a numbered list's starting number (1), a link's title and a link's object id (null for a typed link).
// The size is the host's: at most MAX_POST_BYTES of JSON, because the host refuses a sealed post larger than that.
//
// A CALL ANNOUNCEMENT is the other thing a sealed post may hold: { v: 1, kind: 'call-started' } or { v: 1, kind: 'call-ended' }, nothing else (no title, no words, no
// address of a relay or a ticket). It is sealed exactly as a card is, so the host sees only that a post was made; the author is in the sealed header and the log's own
// signed statement. keo-cxfeed.js reads them apart from the cards (a call announcement is never drawn as a card and never counted as a broken post); keo-cxcall.js makes them
// when a person joins and leaves a call. `openPost` still gives cards only: an announcement or a reaction is refused there in words, `openAny` tells the three apart.
//
// A REACTION is the third thing a sealed post may hold: { v: 1, kind: 'react', post, what, on }, nothing else. `post` is the 43-character id of the post reacted to, `what` is
// 'star' or 'goose', `on` says whether the person now holds that reaction (true) or has taken it back (false). It is sealed as a card is, so the host sees only that a post was
// made. Nothing in it says who: the author is in the sealed header and the log's own signed statement. A person holds ONE reaction to a post, the latest they put on, and `on`
// of the other kind replaces it (keo-cxfeed.js reactionsOf), which is also how a reaction is taken back without anything being deleted from a log that only grows. A reaction is never drawn as a card and never counted as a
// broken post; `openPost` refuses it in words as it refuses an announcement.
//
// A DESCRIPTION is the fourth: { v: 1, kind: 'about', text }, nothing else. It is what the quick info panel of a private constellation's lounge says about it (at most ABOUT_MAX_CHARS
// characters in at most ABOUT_MAX_LINES lines; empty text takes the description away). Sealed as a card is, so the host sees only that a post was made. THE HOST CANNOT TELL IT FROM A
// CARD, so it cannot hold it to who may write one: any member can put one in the log. Whose counts is the READER's rule (keo-cxfeed.js aboutOf): only one whose author was an owner or an
// admin at the moment the host took it, the latest of those deciding. It is never drawn as a card and never counted as a broken post; `openPost` refuses it in words.
//
// THE NEXT EVENT is the fifth and the sixth kind: { v: 1, kind: 'event', title, start, where?, of? } (or, with nothing but v and kind, "no event"), and the answers to it,
// { v: 1, kind: 'rsvp', event, what } with what 'going', 'maybe' or 'not_going' (the kernel's own three). Sealed as a card is, so the host sees only that a post was made, and never drawn as
// a card or counted as a broken post. THE HOST CANNOT TELL THEM FROM A CARD, so it cannot hold anybody to who may write an event: any member can put one in the log. Whose counts is the
// READER's rule (keo-cxfeed.js eventState): an event counts only if its author was an owner or an admin when the host took it, the latest of those is THE event, an edit that names the
// event it edits (`of`, the id of the entry that began it) keeps the answers and anything else begins a new event; an answer counts only from somebody who is in the constellation
// now and only if it names the event as it began (`event`), the latest of each person deciding. `openPost` refuses both in words.
//
// `viewEnvelope` makes the object the kernel's PostCardView draws from. It is NOT an envelope anybody signed and says it is public only because that is the
// kind the view draws without asking for a passkey; it is for drawing, must never be stored, sent on or given to a check of signatures.
//
// Keys and the bytes of a card are plain Uint8Arrays that this file overwrites when it is finished with them; the JSON text cannot be overwritten (a limit
// of the engine). The CALLER must still overwrite its own copy of the key.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-epoch.js') : root.keoEpoch);
  if (node) module.exports = api; else root.keoCxPost = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ke) {
  'use strict';

  var MAX_POST_BYTES = 32000;                                 // the host's MAX_SEALED_BYTES (keo-server lib/clog.js: MAX_TEXT * 4)
  var MAX_TITLE = 200, MAX_TEXT_RUN = 20000, MAX_NODES = 3000, MAX_DEPTH = 16, MAX_MARKS = 8, MAX_HREF = 2000;
  var EVENT_ID_RE = /^[A-Za-z0-9_-]{43}$/;
  var enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });
  var hasOwn = Object.prototype.hasOwnProperty;

  function fail(code, msg) { var e = new Error(msg); e.name = 'PostError'; e.code = code; return e; }
  function isObj(o) { return o !== null && typeof o === 'object' && !Array.isArray(o); }
  function only(o, keys) { var k = Object.keys(o); for (var i = 0; i < k.length; i++) if (keys.indexOf(k[i]) < 0) return false; return true; }
  function wipe(b) { if (b && b.fill) b.fill(0); }
  function article(w) { return (/^[aeiou]/i.test(w) ? 'An ' : 'A ') + w; }
  // text with no control characters other than a line break or a tab, and no lone surrogate (which would not survive being written as UTF-8)
  function cleanText(s) { return typeof s === 'string' && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s) && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/.test(s); }

  // ---- the document -------------------------------------------------------------------------------------------------------------------
  var BLOCK_ATTRS = { align: ['left', 'center', 'right', 'justify'] };
  // Returns the cleaned attrs, or a sentence. `allowed` says which of align, indent, lineHeight, level, checked, language this node may carry.
  function attrsOf(a, allowed, what) {
    if (a === undefined || a === null) return {};
    if (!isObj(a) || !only(a, allowed)) return article(what) + ' carries something a card does not allow.';
    var out = {};
    // a numbered list: the editor writes the number it starts at (1). The card is drawn as a plain numbered list that always starts at one and never reads the
    // number, so a start of one is let through and NOT kept, and any other start is refused (it would be shown wrongly) instead of silently changed
    if (a.order !== undefined && a.order !== null) { if (a.order !== 1) return 'A numbered list must start at one.'; }
    // a null is "not set" (a schema writes its defaults as null); only a value that is set is held to the rules
    if (a.align !== undefined && a.align !== null) { if (BLOCK_ATTRS.align.indexOf(a.align) < 0) return 'That is not a way to align text.'; out.align = a.align; }
    if (a.indent !== undefined && a.indent !== null) { if (typeof a.indent !== 'number' || a.indent % 1 !== 0 || a.indent < 0 || a.indent > 8) return 'That is not an indent.'; out.indent = a.indent; }
    if (a.lineHeight !== undefined && a.lineHeight !== null) { var lh = typeof a.lineHeight === 'string' ? (/^\d(\.\d{1,2})?$/.test(a.lineHeight) ? parseFloat(a.lineHeight) : NaN) : a.lineHeight; if (typeof lh !== 'number' || !(lh >= 0.8 && lh <= 4)) return 'That is not a line height.'; out.lineHeight = lh; }
    if (a.level !== undefined && a.level !== null) { if (typeof a.level !== 'number' || a.level % 1 !== 0 || a.level < 1 || a.level > 6) return 'That is not a heading level.'; out.level = a.level; }
    if (a.checked !== undefined && a.checked !== null) { if (typeof a.checked !== 'boolean') return 'That is not a checked box.'; out.checked = a.checked; }
    if (a.language !== undefined && a.language !== null) { if (typeof a.language !== 'string' || !/^[a-z0-9+#.-]{1,24}$/i.test(a.language)) return 'That is not a language for code.'; out.language = a.language; }
    return out;
  }
  var COLOR_RE = /^(#[0-9a-fA-F]{3,4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d{1,3})\s*)?\))$/;
  // A font family is one to four names joined by commas. A name is letters, digits, spaces and hyphens, written bare (sans-serif) or in a matching pair of
  // quotes ('Some Name'), which is how the editor writes the fonts it offers. The renderer puts the family into a style attribute and only turns the two
  // quote characters into entities, so what is allowed inside a pair of quotes must never be able to end the value or start another: no `;`, `:`, `(`, `)`,
  // `\`, `/`, `&` and no second kind of quote. Spaces are allowed only beside a name.
  var FAMILY_NAME_RE = /^[A-Za-z0-9 -]{1,40}$/, MAX_FAMILY = 120, MAX_FAMILY_NAMES = 4;
  function familyOk(f) {
    if (typeof f !== 'string' || f.length < 1 || f.length > MAX_FAMILY) return false;
    var names = f.split(','), i, n, q;
    if (names.length > MAX_FAMILY_NAMES) return false;
    for (i = 0; i < names.length; i++) {
      n = names[i].replace(/^ +| +$/g, '');
      q = n.charAt(0);
      if (q === "'" || q === '"') { if (n.charAt(n.length - 1) !== q) return false; n = n.slice(1, -1); }
      if (!FAMILY_NAME_RE.test(n) || !/\S/.test(n)) return false;
    }
    return true;
  }
  var SIZE_RE = /^\d{1,3}(\.\d{1,2})?(px|pt|em|rem|%)$/;
  var PLAIN_MARKS = ['bold', 'italic', 'code', 'underline', 'strike', 'superscript', 'subscript'];
  function markOf(m) {
    if (!isObj(m) || typeof m.type !== 'string' || !only(m, ['type', 'attrs'])) return 'A piece of text carries a mark that is not understood.';
    if (PLAIN_MARKS.indexOf(m.type) >= 0) return m.attrs === undefined || m.attrs === null || (isObj(m.attrs) && Object.keys(m.attrs).length === 0) ? { type: m.type } : article(m.type) + ' mark carries something it should not.';
    var a = m.attrs;
    if (!isObj(a)) return article(m.type) + ' mark has nothing to say.';
    if (m.type === 'link') {
      // the editor also writes a `title` and an `objId` (what a link to a thing kept on a host points at), both null for a link typed in; a link is drawn from
      // its address alone, so a null of either is let through and NOT kept. A title that is text is dropped too; an object id that is set means a link to an
      // attachment, which a card cannot carry.
      if (a.objId !== undefined && a.objId !== null) return 'A card cannot carry attachments yet.';
      if (a.title !== undefined && a.title !== null && (typeof a.title !== 'string' || a.title.length > MAX_TITLE || !cleanText(a.title) || /[\n\t]/.test(a.title))) return 'A link carries something a card does not allow.';
      if (!only(a, ['href', 'title', 'objId']) || typeof a.href !== 'string' || a.href.length > MAX_HREF || /[\s\u0000-\u001F\u007F]/.test(a.href) || !/^(https?:\/\/[^\s]+|mailto:[^\s]+)$/i.test(a.href)) return 'A link must be a web or mail address.';
      return { type: 'link', attrs: { href: a.href } };
    }
    if (m.type === 'textColor' || m.type === 'backgroundColor') { if (!only(a, ['color']) || typeof a.color !== 'string' || !COLOR_RE.test(a.color)) return 'That is not a colour a card may use.'; return { type: m.type, attrs: { color: a.color } }; }
    if (m.type === 'fontFamily') { if (!only(a, ['family']) || !familyOk(a.family)) return 'That is not a font a card may use.'; return { type: m.type, attrs: { family: a.family } }; }
    if (m.type === 'fontSize') { if (!only(a, ['size']) || typeof a.size !== 'string' || !SIZE_RE.test(a.size)) return 'That is not a text size a card may use.'; return { type: m.type, attrs: { size: a.size } }; }
    return 'A piece of text carries a mark that is not understood.';
  }

  var BLOCK_NODES = ['paragraph', 'heading', 'bullet_list', 'ordered_list', 'check_list', 'blockquote', 'code_block'];
  var REFUSED_WORDS = { image: 'a picture', video: 'a video', audio: 'a sound', embeddedPart: 'an embedded part', link_preview_card: 'a link preview', code_cell: 'a code cell', math_inline: 'a formula', math_display: 'a formula' };
  // Returns the cleaned node or a sentence. `budget.n` counts nodes over the whole document.
  function nodeOf(n, depth, budget, parent) {
    if (!isObj(n) || typeof n.type !== 'string') return 'The card holds something that is not a part of a document.';
    if (hasOwn.call(REFUSED_WORDS, n.type)) return 'A card cannot hold ' + REFUSED_WORDS[n.type] + ' yet.';
    if (depth > MAX_DEPTH) return 'The card is nested too deeply.';
    if (++budget.n > MAX_NODES) return 'The card has too many parts.';
    var out = { type: n.type }, i, c, kids;
    if (n.type === 'text') {
      if (!only(n, ['type', 'text', 'marks']) || typeof n.text !== 'string' || n.text.length < 1 || n.text.length > MAX_TEXT_RUN || !cleanText(n.text)) return 'The card holds text that is not valid.';
      if (parent !== 'inline' && parent !== 'code') return 'Text is in a place a card does not allow.';
      out.text = n.text;
      if (n.marks !== undefined) {
        if (!Array.isArray(n.marks) || n.marks.length > MAX_MARKS) return 'A piece of text carries too many marks.';
        if (parent === 'code' && n.marks.length) return 'Code carries no marks.';
        var marks = [];
        for (i = 0; i < n.marks.length; i++) { c = markOf(n.marks[i]); if (typeof c === 'string') return c; marks.push(c); }
        if (marks.length) out.marks = marks;
      }
      return out;
    }
    var allowedAttrs = { paragraph: ['align', 'indent', 'lineHeight'], heading: ['level', 'align', 'indent', 'lineHeight'], list_item: ['checked', 'align', 'indent', 'lineHeight'], code_block: ['language'], bullet_list: [], ordered_list: ['order'], check_list: [], blockquote: [], hard_break: [] };
    if (!hasOwn.call(allowedAttrs, n.type)) return 'The card holds a kind of part that is not understood.';
    if (!only(n, ['type', 'attrs', 'content'])) return 'A part of the card carries something a card does not allow.';
    if (n.attrs !== undefined && n.attrs !== null) {
      c = attrsOf(n.attrs, allowedAttrs[n.type], n.type.replace(/_/g, ' '));
      if (typeof c === 'string') return c;
      if (Object.keys(c).length) out.attrs = c;
    }
    if (n.type === 'hard_break') { if (parent !== 'inline') return 'A line break is in a place a card does not allow.'; if (n.content !== undefined && !(Array.isArray(n.content) && n.content.length === 0)) return 'A line break holds nothing.'; return out; }
    if (n.content === undefined) { if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'code_block') return out; return 'A part of the card is empty that may not be.'; }
    if (!Array.isArray(n.content)) return 'A part of the card has contents that are not a list.';
    var childParent = n.type === 'paragraph' || n.type === 'heading' ? 'inline' : n.type === 'code_block' ? 'code' : n.type === 'list_item' ? 'block' : n.type === 'blockquote' ? 'block' : 'list';
    // where each kind may stand
    if (n.type === 'list_item' && parent !== 'list') return 'A list item is outside a list.';
    if (BLOCK_NODES.indexOf(n.type) >= 0 && parent !== 'doc' && parent !== 'block') return article(n.type.replace(/_/g, ' ')) + ' is in a place a card does not allow.';
    kids = [];
    for (i = 0; i < n.content.length; i++) {
      c = nodeOf(n.content[i], depth + 1, budget, childParent);
      if (typeof c === 'string') return c;
      kids.push(c);
    }
    if (childParent === 'list' && kids.length === 0) return 'A list has nothing in it.';
    if (childParent === 'block' && kids.length === 0) return 'A part of the card is empty that may not be.';
    if (kids.length) out.content = kids;
    return out;
  }
  // The text of a document, to see whether it says anything.
  function hasText(n) { if (n.type === 'text') return /\S/.test(n.text); return !!n.content && n.content.some(hasText); }

  // ---- a place -------------------------------------------------------------------------------------------------------------------------
  // The card's member and this code are named `place`; the person is shown the word "location" everywhere (the sentences below, the shell's question, the windows), so keep it that way in any new text.
  // An open location code of six digits: three pairs of a letter or digit from PLACE_ALPHABET, then '00+'. The pairs are latitude then longitude; the first pair counts in
  // twenty degrees, the second in one, the third in 0.05. Worked out here from the written format and not with a library, so that the same file runs in the shell page, in the host
  // and in a test that has no browser; tests/keo-cxpost-test.js compares it with the library the kernel ships (core/lib/geo/geo-runtime.js) on the points it is given.
  var PLACE_ALPHABET = '23456789CFGHJMPQRVWX', PLACE_RE = /^[23456789CFGHJMPQRVWX]{6}00\+$/, PLACE_STEP = 0.05;
  function placeIdx(c) { return PLACE_ALPHABET.indexOf(c); }
  // -> { lat0, lng0, latC, lngC, size } of the square a code names, or null for anything that is not exactly the code of one.
  function placeCell(code) {
    if (typeof code !== 'string' || !PLACE_RE.test(code)) return null;
    var i = [], k;
    for (k = 0; k < 6; k++) i.push(placeIdx(code.charAt(k)));
    if (i[0] > 8 || i[1] > 17) return null;          // past the pole, or past the date line
    var lat0 = -90 + i[0] * 20 + i[2] + i[4] * PLACE_STEP, lng0 = -180 + i[1] * 20 + i[3] + i[5] * PLACE_STEP;
    var cell = { lat0: lat0, lng0: lng0, latC: lat0 + PLACE_STEP / 2, lngC: lng0 + PLACE_STEP / 2, size: PLACE_STEP };
    return placeOf(cell.latC, cell.lngC) === code ? cell : null;    // worked out again from the middle of the square: it must come back as the same code
  }
  // -> the six-digit code of the square a point lies in, or null for anything that is not a point. The SAME ARITHMETIC as the library the kernel ships (core/lib/geo/geo-runtime.js
  // encodePairs: the digit of each pair is the floor of what is left divided by 20, 1 and 0.05 degree, the digit's worth taken off as it goes), so that the shell and the kernel never put
  // one point in two squares: a point within a float's width of a square's edge would otherwise fall on different sides. tests/keo-cxpost-test.js compares the two on about 20,000 points.
  function placeOf(lat, lng) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90) return null;
    if (lat === 90) lat = 90 - PLACE_STEP;                    // the pole belongs to the last square, as in the library
    while (lng < -180) lng += 360;
    while (lng >= 180) lng -= 360;
    var adjLat = lat + 90, adjLng = lng + 180, worth = [20, 1, PLACE_STEP], code = '', k, d;
    for (k = 0; k < 3; k++) {
      d = Math.floor(adjLat / worth[k]); adjLat -= d * worth[k]; code += PLACE_ALPHABET.charAt(d);
      d = Math.floor(adjLng / worth[k]); adjLng -= d * worth[k]; code += PLACE_ALPHABET.charAt(d);
    }
    return code + '00+';
  }
  var PLACE_BAD = 'A location has to be a code of six digits such as 849VQH00+, a square about 5 km across. A finer one is not accepted.';
  var PLACE_PUBLIC = 'A location can only be put on a card in a private constellation for now.';
  var PLACE_REPLY = 'A reply does not carry a location.';

  // ---- the card -----------------------------------------------------------------------------------------------------------------------
  // -> { card } (rebuilt from scratch, in the order it is written) or { error } (a sentence for the person).
  // allowPlace: true only where the card is going into, or came out of, a sealed post (a private constellation). A card in the clear (a public constellation, and the host's own check of
  // one) is refused if it names a place, so the host needs no change to keep places out of the clear.
  function check(card, allowPlace) {
    if (!isObj(card)) return { error: 'That is not a card.' };
    // an empty list of attachments is what an editor writes for none: it is dropped, never copied. Anything in it is refused by name.
    if (card.attachments !== undefined && !(Array.isArray(card.attachments) && card.attachments.length === 0)) return { error: 'A card cannot carry attachments yet.' };
    var hasPlace = card.place !== undefined && card.place !== null;
    if (hasPlace && allowPlace !== true) return { error: PLACE_PUBLIC };
    if (!only(card, ['v', 'kind', 'title', 'doc', 'replyTo', 'attachments', 'place'])) return { error: 'A card carries something a card does not allow.' };
    if (card.v !== 1) return { error: 'This card is of a version this device does not know.' };
    if (card.kind !== 'postcard') return { error: 'That is not a postcard.' };
    var title = card.title === undefined ? '' : card.title;
    if (typeof title !== 'string' || title.length > MAX_TITLE || !cleanText(title) || /[\n\t]/.test(title)) return { error: 'A title is a line of at most ' + MAX_TITLE + ' characters.' };
    var doc = card.doc;
    if (!isObj(doc) || doc.type !== 'doc' || !only(doc, ['type', 'content']) || !Array.isArray(doc.content) || doc.content.length === 0) return { error: 'A card needs a document with something in it.' };
    var budget = { n: 0 }, blocks = [], i, c;
    for (i = 0; i < doc.content.length; i++) {
      c = nodeOf(doc.content[i], 1, budget, 'doc');
      if (typeof c === 'string') return { error: c };
      blocks.push(c);
    }
    if (!blocks.some(hasText)) return { error: 'A card needs some words.' };
    var out = { v: 1, kind: 'postcard', title: title, doc: { type: 'doc', content: blocks } };
    if (card.replyTo !== undefined && card.replyTo !== null) {
      if (!isObj(card.replyTo) || !only(card.replyTo, ['id']) || typeof card.replyTo.id !== 'string' || !EVENT_ID_RE.test(card.replyTo.id)) return { error: 'That does not say which post this answers.' };
      out.replyTo = { id: card.replyTo.id };
    }
    if (hasPlace) {
      if (out.replyTo) return { error: PLACE_REPLY };
      if (!placeCell(card.place)) return { error: PLACE_BAD };
      out.place = card.place;
    }
    return { card: out };
  }
  // allowPlace: see check. The host calls this with the card alone.
  function cardError(card, allowPlace) { return check(card, allowPlace === true).error || null; }

  // The first words of a card as one line of plain text, cut to `max` characters with an ellipsis, for a question that names what is about to be sent.
  // Takes the card through the same check as sealing, so what is shown is what would be sent. Throws 'card' like toBytes.
  function excerpt(card, max) {
    var r = check(card, true);
    if (r.error) throw fail('card', r.error);
    var parts = [];
    (function walk(n) { if (n.type === 'text') parts.push(n.text); else if (n.type === 'hard_break') parts.push(' '); else if (n.content) { n.content.forEach(walk); parts.push(' '); } })(r.card.doc);
    var line = parts.join('').replace(/\s+/g, ' ').trim(), cap = Math.max(2, max | 0);
    return line.length <= cap ? line : line.slice(0, cap - 1).replace(/[\uD800-\uDBFF]$/, '') + String.fromCharCode(0x2026);
  }

  // The card as bytes, ready to seal. Throws 'card' (the sentence is the message) or 'too-big'.
  // Only a sealed post's body is made from these bytes, so a place is allowed here; the caller that sends a card in the clear (keo-cxwrite.js post) checks it with cardError first.
  function toBytes(card) {
    var r = check(card, true);
    if (r.error) throw fail('card', r.error);
    var bytes = enc.encode(JSON.stringify(r.card));
    if (bytes.length > MAX_POST_BYTES) { wipe(bytes); throw fail('too-big', 'That card is too long to send. A card may be about ' + Math.floor(MAX_POST_BYTES / 1000) + ' thousand characters of writing and layout.'); }
    return bytes;
  }

  // ---- a call announcement ------------------------------------------------------------------------------------------------------------
  var SIGNAL_KINDS = { started: 'call-started', ended: 'call-ended' };
  // -> the body object for 'started' or 'ended', or null for anything else
  function signalOf(what) { return Object.prototype.hasOwnProperty.call(SIGNAL_KINDS, what) ? { v: 1, kind: SIGNAL_KINDS[what] } : null; }
  // -> 'started' | 'ended' for a parsed object that is exactly a call announcement, else null
  function signalWhat(o) {
    if (!isObj(o) || !only(o, ['v', 'kind']) || o.v !== 1 || typeof o.kind !== 'string') return null;
    return o.kind === SIGNAL_KINDS.started ? 'started' : o.kind === SIGNAL_KINDS.ended ? 'ended' : null;
  }

  // ---- a reaction ---------------------------------------------------------------------------------------------------------------------
  var REACTIONS = ['star', 'goose'];
  // -> the body object for a reaction { post, what, on }, or null for anything that is not exactly one. Used both to make one and to read one, so the two can never differ.
  function reactionOf(r) {
    if (!isObj(r) || typeof r.post !== 'string' || !EVENT_ID_RE.test(r.post) || REACTIONS.indexOf(r.what) < 0 || typeof r.on !== 'boolean') return null;
    return { v: 1, kind: 'react', post: r.post, what: r.what, on: r.on };
  }
  // -> { post, what, on } for a parsed object that is exactly a reaction, else null
  function reactionRead(o) {
    if (!isObj(o) || !only(o, ['v', 'kind', 'post', 'what', 'on']) || o.v !== 1 || o.kind !== 'react') return null;
    var b = reactionOf(o);
    return b ? { post: b.post, what: b.what, on: b.on } : null;
  }

  // ---- a line of chat -----------------------------------------------------------------------------------------------------------------
  // A line of chat is NOT a postcard: it is its own thing a sealed post may hold, { v: 1, kind: 'chat', text, replyTo? }, so that a reader can tell the two apart (a postcard is drawn
  // in the lounge's reel, a line of chat only in a room's chat window). It exists ONLY sealed: a constellation that is not private has no place for one, because whatever is put in
  // its log can be read by anybody who can reach the host (keo-cxwrite.js `speak` refuses it there in words, as `react` refuses a reaction).
  var CHAT_MAX_CHARS = 2000, CHAT_MAX_LINES = 40;
  function chatLines(text) { return text.split(/\r\n?|\n/); }
  // -> the body object for a line { text, replyTo? ({ id } of the 43-character id of the post answered) }, or null for anything that is not exactly one: text that is not clean text,
  // has nothing but blanks, is over CHAT_MAX_CHARS characters or CHAT_MAX_LINES lines, or a reply that does not name a post by its id. Used both to make one and to read one, so the two
  // can never differ. Never a copy of what was given: a member that is not listed does not ride along.
  function chatOf(c) {
    if (!isObj(c) || typeof c.text !== 'string') return null;
    var t = c.text;
    if (t.length < 1 || t.length > CHAT_MAX_CHARS || !cleanText(t) || !/\S/.test(t) || chatLines(t).length > CHAT_MAX_LINES) return null;
    var out = { v: 1, kind: 'chat', text: t };
    if (c.replyTo !== undefined && c.replyTo !== null) {
      if (!isObj(c.replyTo) || !only(c.replyTo, ['id']) || typeof c.replyTo.id !== 'string' || !EVENT_ID_RE.test(c.replyTo.id)) return null;
      out.replyTo = { id: c.replyTo.id };
    }
    return out;
  }
  // -> { text, replyTo? } for a parsed object that is exactly a line of chat, else null
  function chatRead(o) {
    if (!isObj(o) || !only(o, ['v', 'kind', 'text', 'replyTo']) || o.v !== 1 || o.kind !== 'chat') return null;
    var b = chatOf(o);
    if (!b) return null;
    var out = { text: b.text };
    if (b.replyTo) out.replyTo = b.replyTo;
    return out;
  }
  // The card a chat window DRAWS a line from (the kernel's room window reads the same shape for a postcard from the lounge): no title, a paragraph for each line of the words (an empty
  // line is an empty paragraph), the post answered named by its id. It is made here, from a line that passed `chatOf`, and is for drawing only: it is never sent and never what a line is
  // sealed as. Throws 'input' for a line that is not one.
  function chatCard(line) {
    var b = chatOf(line);
    if (!b) throw fail('input', 'That is not a line of chat.');
    var card = { v: 1, kind: 'postcard', title: '', doc: { type: 'doc', content: chatLines(b.text).map(function (l) { return l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph' }; }) } };
    if (b.replyTo) card.replyTo = { id: b.replyTo.id };
    return card;
  }

  // ---- a description ------------------------------------------------------------------------------------------------------------------
  // What a private constellation says about itself in the quick info panel of its lounge: { v: 1, kind: 'about', text }. The kernel's hosted panel holds 300 characters and draws at most six
  // lines, so both are the limit here: what is kept is what can be shown. An empty text is allowed and means "no description" (it is how one is taken away, in a log that only grows). Whose
  // entry counts is the reader's rule (keo-cxfeed.js aboutOf), not this file's: a member who is not an owner or an admin can seal a well-formed one too, and the host cannot tell.
  var ABOUT_MAX_CHARS = 300, ABOUT_MAX_LINES = 6;
  // -> the body object for { text }, or null for anything that is not exactly one: text that is not clean text, over ABOUT_MAX_CHARS characters or ABOUT_MAX_LINES lines. Used both to make
  // one and to read one, so the two can never differ. Never a copy of what was given: a member that is not listed does not ride along.
  function aboutOf(a) {
    if (!isObj(a) || typeof a.text !== 'string') return null;
    var t = a.text;
    if (t.length > ABOUT_MAX_CHARS || !cleanText(t) || chatLines(t).length > ABOUT_MAX_LINES) return null;
    return { v: 1, kind: 'about', text: t };
  }
  // -> { text } for a parsed object that is exactly a description, else null
  function aboutRead(o) {
    if (!isObj(o) || !only(o, ['v', 'kind', 'text']) || o.v !== 1 || o.kind !== 'about') return null;
    var b = aboutOf(o);
    return b ? { text: b.text } : null;
  }

  // ---- the next event and the answers to it -------------------------------------------------------------------------------------------
  // The kernel's event card holds a title, a start (an ISO 8601 text with the UTC offset of whoever set it, which is how the card shows it: in the event's own offset, not the viewer's) and a
  // place; its dialog writes the start as YYYY-MM-DDTHH:MM:00+HH:MM, and that is the ONE form accepted here, with a real date, an hour under 24, a minute under 60 and an offset of a real
  // zone (up to 14 hours, a quarter-hour step). The title is one line of at most EVENT_TITLE_MAX characters and the place one line of at most EVENT_WHERE_MAX (the card cuts a line at its
  // edge, so what is kept is what can be shown). Nothing is trimmed or changed here: a text with spaces at its ends or a line break is refused, and the shell trims before it asks.
  var EVENT_TITLE_MAX = 80, EVENT_WHERE_MAX = 120, ANSWERS = ['going', 'maybe', 'not_going'];
  function lineOk(t, max) { return typeof t === 'string' && t.length >= 1 && t.length <= max && cleanText(t) && !/[\n\r\t\u2028\u2029]/.test(t) && t === t.trim(); }
  var START_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):00([+-])(\d{2}):(\d{2})$/;
  // -> the moment a start text names, in milliseconds since 1970, or null when it is not exactly the one form above
  function eventStartMs(t) {
    var m = typeof t === 'string' ? START_RE.exec(t) : null;
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], oh = +m[7], om = +m[8];
    if (y < 2000 || y > 2999 || mo < 1 || mo > 12 || h > 23 || mi > 59 || oh > 14 || [0, 15, 30, 45].indexOf(om) < 0 || (oh === 14 && om !== 0)) return null;
    var day = Date.UTC(y, mo - 1, d, h, mi);
    var back = new Date(day);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1) return null;      // the 31st of April, the 30th of February (a day past the end of its month rolls the month over, so the month is all that has to be compared)
    return day - (m[6] === '+' ? 1 : -1) * (oh * 60 + om) * 60000;
  }
  // -> the body object for an event { title, start, where?, of? } (of: the 43-character id of the entry that began the event this one edits) or for { none: true } (the next event taken
  // away), or null for anything that is not exactly one. Used both to make one and to read one, so the two can never differ. Never a copy of what was given.
  function eventOf(e) {
    if (!isObj(e)) return null;
    if (e.none === true) return only(e, ['none']) ? { v: 1, kind: 'event' } : null;
    if (!only(e, ['title', 'start', 'where', 'of']) || !lineOk(e.title, EVENT_TITLE_MAX) || eventStartMs(e.start) === null) return null;
    var out = { v: 1, kind: 'event', title: e.title, start: e.start };
    if (e.where !== undefined && e.where !== null) { if (!lineOk(e.where, EVENT_WHERE_MAX)) return null; out.where = e.where; }
    if (e.of !== undefined && e.of !== null) { if (typeof e.of !== 'string' || !EVENT_ID_RE.test(e.of)) return null; out.of = e.of; }
    return out;
  }
  // -> { none: true } or { title, start, where?, of? } for a parsed object that is exactly an event, else null
  function eventRead(o) {
    if (!isObj(o) || !only(o, ['v', 'kind', 'title', 'start', 'where', 'of']) || o.v !== 1 || o.kind !== 'event') return null;
    var rest = {};
    Object.keys(o).forEach(function (k) { if (k !== 'v' && k !== 'kind') rest[k] = o[k]; });
    // a sender may hand in null for "none" (eventOf leaves it out), but a body that carries one was not made by this code
    if (Object.keys(rest).some(function (k) { return rest[k] === null; })) return null;
    var b = Object.keys(rest).length === 0 ? { v: 1, kind: 'event', none: true } : eventOf(rest);
    if (!b) return null;
    if (b.none) return { none: true };
    var out = { title: b.title, start: b.start };
    if (b.where !== undefined) out.where = b.where;
    if (b.of !== undefined) out.of = b.of;
    return out;
  }
  // -> the body object for an answer { event (the id of the entry that began the event), what }, or null. Same two uses as above.
  function rsvpOf(r) {
    if (!isObj(r) || !only(r, ['event', 'what']) || typeof r.event !== 'string' || !EVENT_ID_RE.test(r.event) || ANSWERS.indexOf(r.what) < 0) return null;
    return { v: 1, kind: 'rsvp', event: r.event, what: r.what };
  }
  function rsvpRead(o) {
    if (!isObj(o) || !only(o, ['v', 'kind', 'event', 'what']) || o.v !== 1 || o.kind !== 'rsvp') return null;
    var b = rsvpOf({ event: o.event, what: o.what });
    return b ? { event: b.event, what: b.what } : null;
  }

  // ---- a note in the clear --------------------------------------------------------------------------------------------------------------
  // A constellation that is NOT private keeps what it says about itself, its next event and the answers to it as posts in the clear: { kind: 'note', note } where `note` is exactly the
  // body a sealed post holds for the same thing ({ v: 1, kind: 'about' | 'event' | 'rsvp', ... }), so one set of rules reads both and a change to them cannot reach one and miss
  // the other. The host takes it from a member by these rules (lib/clog.js, copied in keo-cxstate.js), and the ROLE rule is the host's as well as the reader's: a description or an
  // event from somebody who is not an owner or an admin when the host takes it is refused, not merely ignored, because anybody who can reach the host can see the log.
  // -> { about: { text } } | { event: { none: true } | { title, start, where?, of? } } | { rsvp: { event, what } } (rebuilt field by field), or null for anything that is not exactly one
  function noteRead(n) {
    var a = aboutRead(n);
    if (a) return { about: a };
    var e = eventRead(n);
    if (e) return { event: e };
    var r = rsvpRead(n);
    if (r) return { rsvp: r };
    return null;
  }
  // The body of a `post` event that carries `o` (what aboutOf, eventOf or rsvpOf made) in the clear. Throws 'input' for anything else, so the writer cannot send a note this file's own
  // reader would refuse.
  function noteBody(o) {
    if (!noteRead(o)) throw fail('input', 'That is not something a constellation keeps in the clear.');
    return { kind: 'note', note: o };
  }
  // -> null when `n` is a note a member whose role is `role` ('owner', 'admin' or 'member') may post, else the sentence for why not. The host's own words for a refusal.
  function noteError(n, role) {
    var r = noteRead(n);
    if (!r) return 'That is not a post.';
    var manager = role === 'owner' || role === 'admin';
    if (r.about && !manager) return 'Only an owner or an admin may change what a constellation says about itself.';
    if (r.event && !manager) return 'Only an owner or an admin may set the next event.';
    return null;
  }

  // ---- sealing and opening -------------------------------------------------------------------------------------------------------------
  // ctx: { space (the constellation's id), epoch, author (the DID of whoever posts) }; key: the group key of that epoch. -> the body of the `post` event.
  async function sealPost(key, ctx, card) {
    var bytes = toBytes(card), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That card is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }

  // A call announcement as the body of a `post` event. what: 'started' | 'ended'. ctx and key as for sealPost. Throws 'input' for any other `what`.
  async function sealSignal(key, ctx, what) {
    var o = signalOf(what);
    if (!o) throw fail('input', 'That is not a call announcement.');
    var bytes = enc.encode(JSON.stringify(o)), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That announcement is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }

  // A reaction as the body of a `post` event. r: { post, what: 'star' | 'goose', on: true | false }. ctx and key as for sealPost. Throws 'input' for anything else.
  async function sealReaction(key, ctx, r) {
    var o = reactionOf(r);
    if (!o) throw fail('input', 'That is not a reaction.');
    var bytes = enc.encode(JSON.stringify(o)), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That reaction is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }

  // A line of chat as the body of a `post` event. line: { text, replyTo? }. ctx and key as for sealPost. Throws 'input' for anything that is not a line of chat.
  async function sealChat(key, ctx, line) {
    var o = chatOf(line);
    if (!o) throw fail('input', 'That is not a line of chat.');
    var bytes = enc.encode(JSON.stringify(o)), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That message is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }

  // A description as the body of a `post` event. about: { text }. ctx and key as for sealPost. Throws 'input' for anything that is not a description.
  async function sealAbout(key, ctx, about) {
    var o = aboutOf(about);
    if (!o) throw fail('input', 'That is not a description.');
    var bytes = enc.encode(JSON.stringify(o)), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That description is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }

  // The next event (or its removal) as the body of a `post` event. ev: { title, start, where?, of? } or { none: true }. ctx and key as for sealPost. Throws 'input' for anything else.
  async function sealEvent(key, ctx, ev) {
    var o = eventOf(ev);
    if (!o) throw fail('input', 'That is not an event.');
    var bytes = enc.encode(JSON.stringify(o)), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That event is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }
  // An answer to the event as the body of a `post` event. r: { event, what }.
  async function sealRsvp(key, ctx, r) {
    var o = rsvpOf(r);
    if (!o) throw fail('input', 'That is not an answer to an event.');
    var bytes = enc.encode(JSON.stringify(o)), sealed;
    try { sealed = await ke.sealBody(key, ctx, bytes); } finally { wipe(bytes); }
    var why = ke.bodyError(sealed, MAX_POST_BYTES);
    if (why) throw fail('too-big', 'That answer is too long to send.');
    return { kind: 'sealed', sealed: sealed };
  }

  // Opens a sealed post and says which of the seven it is. -> { card } (rebuilt, never what was parsed), { signal: 'started' | 'ended' }, { reaction: { post, what, on } },
  // { chat: { text, replyTo? } }, { about: { text } }, { event: { none: true } | { title, start, where?, of? } } or { rsvp: { event, what } } (the last five rebuilt field by field). Throws as openPost does.
  async function openAny(body, key, ctx) {
    if (!isObj(body) || !only(body, ['kind', 'sealed']) || body.kind !== 'sealed' || !isObj(body.sealed)) throw fail('shape', 'That is not a sealed post.');
    var bytes, text, parsed;
    try { bytes = await ke.openBody(body.sealed, key, ctx); }
    catch (e) { if (e && e.name === 'EpochError') throw fail(e.code, e.message); throw e; }
    try {
      if (bytes.length > MAX_POST_BYTES) throw fail('card', 'That card is too long.');
      try { text = dec.decode(bytes); parsed = JSON.parse(text); } catch (e) { throw fail('card', 'This post opened, but it is not a card.'); }
    } finally { wipe(bytes); }
    var what = signalWhat(parsed);
    if (what) return { signal: what };
    var react = reactionRead(parsed);
    if (react) return { reaction: react };
    var said = chatRead(parsed);
    if (said) return { chat: said };
    var told = aboutRead(parsed);
    if (told) return { about: told };
    var nextEvent = eventRead(parsed);
    if (nextEvent) return { event: nextEvent };
    var answered = rsvpRead(parsed);
    if (answered) return { rsvp: answered };
    var r = check(parsed, true);
    if (r.error) throw fail('card', r.error);
    return { card: r.card };
  }

  // body: the body of a `post` event as the host holds it; ctx: { space, author }, and epoch when the key given is known to be of that epoch.
  // -> the card, rebuilt (never what was parsed), or throws: 'shape' (not a sealed post), 'wrong-epoch', 'damaged' (does not open: another key, another
  // group or another author), 'card' (opens, but is not a card this device will draw: the message says why; a call announcement, a reaction, a line of chat, a description, an event and an answer to one are such posts), 'input'.
  async function openPost(body, key, ctx) {
    var r = await openAny(body, key, ctx);
    if (r.signal) throw fail('card', 'This post is a call announcement, not a card.');
    if (r.reaction) throw fail('card', 'This post is a reaction, not a card.');
    if (r.chat) throw fail('card', 'This post is a line of chat, not a card.');
    if (r.about) throw fail('card', 'This post is a description, not a card.');
    if (r.event) throw fail('card', 'This post is an event, not a card.');
    if (r.rsvp) throw fail('card', 'This post is an answer to an event, not a card.');
    return r.card;
  }

  // ---- for drawing --------------------------------------------------------------------------------------------------------------------
  // meta: { id (the post's event id), author (DID), at (when the host received it, ms), constellation (its name) } -> what PostCardView.open draws from.
  // See the header: not signed, not for keeping or sending.
  function viewEnvelope(card, meta) {
    var r = check(card, true);
    if (r.error) throw fail('card', r.error);
    if (!isObj(meta) || typeof meta.id !== 'string' || !EVENT_ID_RE.test(meta.id) || typeof meta.author !== 'string' || typeof meta.at !== 'number' || !isFinite(meta.at)) throw fail('input', 'There is not enough to draw this card.');
    var env = {
      objId: meta.id, did: meta.author, type: 'postcard', visibility: 'public', created: new Date(meta.at).toISOString(),
      record: { cid: null, prevCid: null, payload: { format: 'prosemirror-doc-v1', doc: r.card.doc, partState: {}, attachments: [] } },
      state: r.card.title ? { title: r.card.title, titleExplicit: true } : { title: '' },
      local: true
    };
    // the card viewer prints this on the back (its postmark) and the lounge's map reads it: the code as written, never anything finer
    if (r.card.place) env.state.location = r.card.place;
    if (typeof meta.constellation === 'string') env.constellation = meta.constellation;
    if (r.card.replyTo) env.replyTo = { objId: r.card.replyTo.id, anchor: null };
    return env;
  }

  return { MAX_POST_BYTES: MAX_POST_BYTES, MAX_TITLE: MAX_TITLE, CHAT_MAX_CHARS: CHAT_MAX_CHARS, CHAT_MAX_LINES: CHAT_MAX_LINES, ABOUT_MAX_CHARS: ABOUT_MAX_CHARS, ABOUT_MAX_LINES: ABOUT_MAX_LINES, cardError: cardError, excerpt: excerpt, toBytes: toBytes, sealPost: sealPost, openPost: openPost, sealSignal: sealSignal, sealReaction: sealReaction, sealChat: sealChat, chatOf: chatOf, chatCard: chatCard, sealAbout: sealAbout, aboutOf: aboutOf, EVENT_TITLE_MAX: EVENT_TITLE_MAX, EVENT_WHERE_MAX: EVENT_WHERE_MAX, ANSWERS: ANSWERS.slice(), PLACE_STEP: PLACE_STEP, placeCell: placeCell, placeOf: placeOf, eventStartMs: eventStartMs, eventOf: eventOf, rsvpOf: rsvpOf, aboutRead: aboutRead, eventRead: eventRead, rsvpRead: rsvpRead, noteRead: noteRead, noteBody: noteBody, noteError: noteError, sealEvent: sealEvent, sealRsvp: sealRsvp, REACTIONS: REACTIONS.slice(), openAny: openAny, viewEnvelope: viewEnvelope };
});
