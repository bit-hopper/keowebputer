// A POSTCARD sent from one person to another: what one is, the one strict checker of it, how a draft becomes one, how its photos are made small enough, and which
// four stamps a person starts with. This file is only the FORMAT: it signs nothing, seals nothing, sends nothing and reads no disk and no session. The Studio's
// store (keo-studio.js) uses its lists and limits; no card is made or sent with it yet. Pure logic, tested in Node (tests/keo-postcard-test.js). It is not the card of a constellation (keo-cxpost.js, kind
// 'postcard'), which is a document with no pictures; neither checker takes the other's.
//
// WHAT A CARD IS. One JSON object:
//   { v: 1, kind: 'mail-card', from, to, title, message, town, place?, theme, frame, layout, gutter, photos, stickers, stamp, mark, day, pictures }
//     from, to    { name, webid }: a name as the sender typed it and a name@host. `from` is what the card SAYS, not who sent it (see below)
//     title       one line, 1 to 80 characters, drawn on the front; message: plain text of 1 to 1,000 characters in at most 30 lines, drawn on the back as text
//     town        what the person typed for where it is from, or ''; place: that town or point as an open location code of exactly six digits (a square about 5 km
//                 across), never finer, by the same rule as a constellation card's (keo-cxpost.js placeCell); left out when there is none
//     theme, frame, layout, gutter, stamp, and the built-in patterns and stickers: names out of the lists below, never a colour, a style or an address
//     photos      one for each frame of the layout, in the layout's order: { pic | art, caption }. On a scrapbook, 1 to 6, the last on top, each also with
//                 { x, y, width, zoom, turn, print }
//     stickers    at most 24, the last on top: { pic | art, x, y, zoom, turn }
//                 `art` is a built-in one by name, `pic` the number of a picture of the person's own in `pictures`. x, y and width are TENTHS of a percent of the card's
//                 front (x and y are the middle), zoom is HUNDREDTHS (100 is as drawn), turn is whole degrees from -180 to 179: whole numbers only, so that a card has
//                 one written form whatever wrote it
//     mark        { city, ink }: the cancellation over the stamp
//     day         the day on the card, YYYY-MM-DD. Only the day: the exact moment is in the signed statement, for the person it is sent to, and not on a card that may be shown
//     pictures    [{ mime, data }], the photos and uploaded stickers themselves in base64, each once however often it is used, in the order they are first used
//
// KIND 'gallery-card' is the same card made to be SHOWN to anybody on the sender's homestar: it has no `to` and no `place` (publicCopy). The words of the message stay, and may
// name the person they were written to; whoever asks the person whether to show a card has to say so. The two kinds are told apart so that a card somebody shows can never
// be taken for mail, and mail never published as it is.
//
// WHAT IS REFUSED, and why. A card can come from anybody, also somebody who is not a friend, and is drawn on the reader's device. So `check` rebuilds the card from its own rules
// and never copies what it was given; a member it does not know is refused; nothing in a card is an address of anything, so drawing one asks nothing of any network (a
// picture on a server would tell its owner who looked, and when); a picture is read by keo-picture.js (kind, size in points, nothing besides the picture: no camera data);
// every picture in the card is used, so nothing rides along unseen; and the characters that turn the direction of writing around or do not show are refused, because they can
// make a name read as another. A name out of a list that this version does not know is refused with the code 'newer', not 'bad': the card was made by a newer keo, and a mailbox should
// keep it and say so instead of calling it broken. New art, stamps and themes may therefore be added without a new `v`.
//
// WHAT THIS FILE CANNOT TELL, and the caller must check:
//   - who sent it. `from` is a claim. The identity is the one that signed the statement the card came in, and the webID shown has to be one that identity holds;
//   - that it was meant for the person reading it. The statement has to name the one it is for, or a card could be sent on as if it had been written to somebody else;
//   - that the sender owns the stamp. Nobody issues stamps, so a changed program can put any of them on a card: a stamp is a keepsake, never proof of anything.
//
// SIZE. MAX_BYTES is the card as written. It is set by the host's limit on one request (512 KB, keo-server lib/server.js MAX_BODY): the card, with the sender's statement and identity log
// beside it, is sealed and then written in base64, which makes it a third larger. PICTURES_MAX is what its pictures may weigh before they are written in base64 for the card itself.
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./keo-did.js') : root.keoDid, node ? require('./keo-sha256.js') : root.keoSha256,
    node ? require('./keo-cxpost.js') : root.keoCxPost, node ? require('./keo-picture.js') : root.keoPicture);
  if (node) module.exports = api; else root.keoPostcard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (kd, sha, cx, pic) {
  'use strict';
  var enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

  var VERSION = 1, MAIL = 'mail-card', GALLERY = 'gallery-card';
  var MAX_BYTES = 300000, PICTURES_MAX = 210000;
  var STICKER_BYTES = 24000, STICKER_EDGE = 320, OWN_STICKERS = 4;       // an uploaded sticker: its weight, its longer edge in points, how many different ones
  var PHOTO_EDGE = 1600;
  var NAME_MAX = 64, TITLE_MAX = 80, MESSAGE_MAX = 1000, MESSAGE_LINES = 30, TOWN_MAX = 60, CITY_MAX = 40, CAPTION_MAX = 80;
  var STICKERS_MAX = 24, SCRAPBOOK_MAX = 6;

  // ---- what can be chosen ---------------------------------------------------------------------------------------------------------------------------
  // Names only; what each looks like belongs to whatever draws the card. A name is never taken away or given to something else: cards that were sent carry it.
  var THEMES = ['cotton', 'starlight', 'midnight', 'botanical', 'kyoto', 'riviera'];
  var FRAMES = ['gallery', 'stars', 'full', 'ledger'];
  var GUTTERS = ['none', 'tight', 'classic', 'wide'];
  var PRINTS = ['clean', 'polaroid', 'taped'];
  var INKS = ['cobalt', 'crimson', 'charcoal', 'forest'];
  var PATTERNS = ['pattern-cobalt', 'pattern-stone'];
  var STICKERS = ['airmail-plane', 'wax-seal', 'priority-label', 'postage-star', 'compass-rose', 'vintage-camera', 'paper-boat', 'lighthouse', 'fern-leaf', 'cherry-blossom',
    'mountain-peak', 'sunburst', 'espresso-cup', 'crescent-moon', 'fountain-pen', 'heart-seal'];
  // Each layout's frames as [width, height], parts of the front. A scrapbook has no frames: its photos lie where they were put.
  var LAYOUTS = {
    'single': [[1, 1]],
    'split-2': [[1 / 2, 1], [1 / 2, 1]],
    'stack-2': [[1, 1 / 2], [1, 1 / 2]],
    'trio-left': [[7 / 12, 1], [5 / 12, 1 / 2], [5 / 12, 1 / 2]],
    'trio-right': [[5 / 12, 1 / 2], [5 / 12, 1 / 2], [7 / 12, 1]],
    'strip-3': [[1 / 3, 1], [1 / 3, 1], [1 / 3, 1]],
    'quad': [[1 / 2, 1 / 2], [1 / 2, 1 / 2], [1 / 2, 1 / 2], [1 / 2, 1 / 2]],
    'scrapbook': null
  };
  var STAMPS = [
    { id: 'st-kyoto-lantern', rarity: 'common' }, { id: 'st-lisbon-tram', rarity: 'rare' }, { id: 'st-nordic-beacon', rarity: 'rare' },
    { id: 'st-paris-espresso', rarity: 'common' }, { id: 'st-med-olive', rarity: 'common' }, { id: 'st-alpine-summit', rarity: 'rare' },
    { id: 'st-compass-air', rarity: 'common' }, { id: 'st-swift-swallow', rarity: 'rare' }, { id: 'st-crescent-nocturne', rarity: 'rare' },
    { id: 'st-forest-fern', rarity: 'common' }, { id: 'st-pacific-wave', rarity: 'legendary' }, { id: 'st-archive-press', rarity: 'legendary' }
  ];
  // Where things may lie, in the units above: [least, most]. The Studio's own ranges.
  var PHOTO_AT = { x: [120, 880], y: [140, 860], width: [200, 680], zoom: [50, 180], turn: [-180, 179] };
  var STICKER_AT = { x: [60, 940], y: [80, 920], zoom: [55, 210], turn: [-180, 179] };

  function fail(code, msg) { var e = new Error(msg); e.name = 'PostcardError'; e.code = code; return e; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // ---- one value at a time --------------------------------------------------------------------------------------------------------------------------
  function plain(v, what) {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw fail('bad', what + ' is not what it should be.');
    return v;
  }
  // Exactly these members: none missing and none that is not known (so nothing rides along, and a new member cannot be overlooked by an old reader).
  function exactly(o, keys, what) {
    plain(o, what);
    Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) throw fail('bad', what + ' carries something a card does not have.'); });
    keys.forEach(function (k) { if (!has(o, k)) throw fail('bad', what + ' is missing its ' + k + '.'); });
    return o;
  }
  // Control characters; line and paragraph separators; the marks that turn the direction of writing around; and the ones that take no room (but not the two joiners and the two
  // direction hints, which some scripts and many emoji need).
  var UNSEEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u2028-\u202e\u2060\u2066-\u2069\ufeff]/g;
  var LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
  var SEEN = /[\p{L}\p{N}\p{P}\p{S}]/u;
  // lines: how many it may have. `least` is 0 where it may be empty. A text is refused and never mended here: mending is `make`'s, on the sender's own device.
  function text(v, least, most, lines, what) {
    if (typeof v !== 'string') throw fail('bad', what + ' has to be text.');
    if (v.length > most) throw fail('long', what + ' can be at most ' + most + ' characters.');
    if (v.search(UNSEEN) >= 0 || LONE.test(v) || v !== v.trim()) throw fail('bad', what + ' has a character that cannot be on a card.');
    if (v.split('\n').length > lines) throw fail('long', lines === 1 ? what + ' has to be one line.' : what + ' can be at most ' + lines + ' lines.');
    if ((least > 0 || v !== '') && !SEEN.test(v)) throw fail('empty', what + ' has nothing in it.');
    return v;
  }
  function pick(v, list, what) {
    if (typeof v === 'string' && list.indexOf(v) >= 0) return v;
    if (typeof v === 'string' && /^[a-z][a-z0-9-]{1,39}$/.test(v)) throw fail('newer', 'This card was made with a newer keo: ' + what + ' "' + v + '" is not known here.');
    throw fail('bad', 'That is not ' + what + '.');
  }
  function whole(v, range, what) {
    if (!Number.isSafeInteger(v) || v < range[0] || v > range[1] || Object.is(v, -0)) throw fail('bad', what + ' is not where it can be.');
    return v;
  }
  function list(v, least, most, what) {
    if (!Array.isArray(v) || v.length < least || v.length > most) throw fail('bad', least === most ? what + ' have to be ' + most + ' for this layout.' : what + ' can be ' + least + ' to ' + most + '.');
    return v;
  }
  // A webID as it is written on a card: the SHAPE the name and host rules of keo-hostclient.js have (a test compares the two). Whether the name is held, and by whom, is the caller's.
  var NAME = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/, LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  function webidOk(v) {
    var m = typeof v === 'string' && v.length <= 300 ? /^([^@]+)@([a-z0-9.-]{1,253})(?::([1-9]\d{0,4}))?$/.exec(v) : null;
    if (!m || !NAME.test(m[1]) || m[1].indexOf('--') >= 0) return false;
    var labels = m[2].split('.');
    if (!labels.every(function (l) { return LABEL.test(l); })) return false;
    if (m[2] === 'localhost' || /\.localhost$/.test(m[2]) || /^127(\.\d{1,3}){3}$/.test(m[2])) return (m[3] === undefined || +m[3] <= 65535) && (labels[0] !== '127' || labels.length !== 4 || labels.every(function (l) { return !/^\d+$/.test(l) || +l <= 255; }));
    return m[3] === undefined && labels.length >= 2 && !/^\d+$/.test(labels[labels.length - 1]);
  }
  function person(v, what) {
    exactly(v, ['name', 'webid'], what);
    if (!webidOk(v.webid)) throw fail('bad', what + ' has to have a webID, such as clara@example.org.');
    return { name: text(v.name, 1, NAME_MAX, 1, what + '\'s name'), webid: v.webid };
  }
  function dayOk(v) {
    if (typeof v !== 'string' || !/^2[01]\d\d-\d\d-\d\d$/.test(v)) return false;
    var d = new Date(v + 'T00:00:00.000Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;             // 30 February comes back as a day in March
  }

  // ---- pictures inside a card: base64 with exactly one way to write the same bytes ------------------------------------------------------------------
  function toBase64(u8) {
    var s = '';
    for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(s) {
    var t;
    try { t = atob(s); } catch (e) { return null; }
    if (btoa(t) !== s) return null;                                               // spaces, a missing end or bits left over: another spelling of the same bytes
    var u = new Uint8Array(t.length);
    for (var i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
    return u;
  }
  // The rules for a picture in each of the two places it can be used.
  function photoError(p) {
    if (p.mime === 'image/png') return 'A photo on a card has to be a webp or a jpeg.';
    return p.w > PHOTO_EDGE || p.h > PHOTO_EDGE ? 'A photo on the card is too large.' : null;        // its weight is held by what all of them may weigh
  }
  function stickerError(p, bytes) {
    if (p.mime === 'image/jpeg') return 'A sticker of your own has to be a webp or a png.';
    return p.w > STICKER_EDGE || p.h > STICKER_EDGE || bytes > STICKER_BYTES ? 'A sticker on the card is too large.' : null;
  }
  function readPicture(bytes) {
    try { return pic.read(bytes); } catch (e) { if (e && e.name === 'PictureError') throw fail('picture', e.message); throw e; }
  }
  // Every picture of the card, read; `use(n, ruleFor)` is then called for each place one is used, in the order of the card.
  function pictureTable(raw) {
    var seen = Object.create(null), total = 0, used = 0, own = Object.create(null);
    var table = list(raw, 0, SCRAPBOOK_MAX + OWN_STICKERS, 'The pictures').map(function (p) {
      exactly(p, ['mime', 'data'], 'A picture');
      var bytes = typeof p.data === 'string' && p.data.length <= Math.ceil(PICTURES_MAX / 3) * 4 ? fromBase64(p.data) : null;
      if (!bytes) throw fail('picture', 'A picture is damaged or is not all there.');
      var r = readPicture(bytes);
      if (r.mime !== p.mime) throw fail('picture', 'A picture is not of the kind it says it is.');
      if (seen[p.data]) throw fail('bad', 'The card holds the same picture twice.');
      seen[p.data] = true;
      if ((total += bytes.length) > PICTURES_MAX) throw fail('big', 'The pictures on the card are too large.');
      return { mime: r.mime, w: r.w, h: r.h, size: bytes.length, out: { mime: r.mime, data: p.data } };
    });
    return {
      use: function (n, role) {
        if (!Number.isSafeInteger(n) || n < 0 || n > used || n >= table.length) throw fail('bad', 'The card names a picture it does not hold, or holds them out of order.');
        if (n === used) used++;
        var e = (role === 'photo' ? photoError : stickerError)(table[n], table[n].size);
        if (e) throw fail('picture', e);
        if (role === 'sticker') { own[n] = true; if (Object.keys(own).length > OWN_STICKERS) throw fail('bad', 'A card can carry ' + OWN_STICKERS + ' different stickers of your own.'); }
        return n;
      },
      done: function () {
        if (used !== table.length) throw fail('bad', 'The card holds a picture that is not on it.');
        return table.map(function (p) { return p.out; });
      }
    };
  }
  // { pic: n } or { art: name } at the start of a photo or a sticker, and the other members it has.
  function thing(v, rest, builtIn, role, pictures, what) {
    plain(v, what);
    var own = has(v, 'pic');
    exactly(v, [own ? 'pic' : 'art'].concat(rest), what);
    return own ? { pic: pictures.use(v.pic, role) } : { art: pick(v.art, builtIn, role === 'photo' ? 'the pattern' : 'the sticker') };
  }
  function placed(v, at, out, what) { Object.keys(at).forEach(function (k) { out[k] = whole(v[k], at[k], what); }); return out; }

  // ---- the whole card -------------------------------------------------------------------------------------------------------------------------------
  var ALL = ['v', 'kind', 'from', 'title', 'message', 'town', 'theme', 'frame', 'layout', 'gutter', 'photos', 'stickers', 'stamp', 'mark', 'day', 'pictures'];
  // Judges a card (an object, as JSON.parse gives it): the card as it is written, a fresh object with nothing of the caller's in it, or throws a PostcardError whose message is a
  // sentence for the person and whose code says what sort of refusal it is (bad, newer, empty, long, picture, big).
  function check(raw) {
    plain(raw, 'The card');
    if (Number.isSafeInteger(raw.v) && raw.v > VERSION) throw fail('newer', 'This card was made with a newer keo.');
    if (raw.v !== VERSION) throw fail('bad', 'That is not a card.');
    if (raw.kind !== MAIL && raw.kind !== GALLERY) throw fail('bad', 'That is not a postcard.');
    var mail = raw.kind === MAIL, located = mail && has(raw, 'place');
    exactly(raw, ALL.concat(mail ? ['to'] : [], located ? ['place'] : []), 'The card');
    var out = { v: VERSION, kind: raw.kind, from: person(raw.from, 'The sender') };
    if (mail) out.to = person(raw.to, 'The person it is for');
    out.title = text(raw.title, 1, TITLE_MAX, 1, 'The title');
    out.message = text(raw.message, 1, MESSAGE_MAX, MESSAGE_LINES, 'The message');
    out.town = text(raw.town, 0, TOWN_MAX, 1, 'The town');
    if (located) {
      if (!cx.placeCell(raw.place)) throw fail('bad', 'A location has to be a code of six digits such as 849VQH00+, a square about 5 km across. A finer one is not accepted.');
      out.place = raw.place;
    }
    out.theme = pick(raw.theme, THEMES, 'the paper');
    out.frame = pick(raw.frame, FRAMES, 'the border');
    out.layout = pick(raw.layout, Object.keys(LAYOUTS), 'the layout');
    out.gutter = pick(raw.gutter, GUTTERS, 'the spacing');
    var pictures = pictureTable(raw.pictures), frames = LAYOUTS[out.layout], free = frames === null;
    out.photos = list(raw.photos, free ? 1 : frames.length, free ? SCRAPBOOK_MAX : frames.length, 'The photos').map(function (p) {
      var o = thing(p, free ? ['caption', 'print'].concat(Object.keys(PHOTO_AT)) : ['caption'], PATTERNS, 'photo', pictures, 'A photo');
      o.caption = text(p.caption, 0, CAPTION_MAX, 1, 'A caption');
      if (free) { o.print = pick(p.print, PRINTS, 'the print'); placed(p, PHOTO_AT, o, 'A photo'); }
      return o;
    });
    out.stickers = list(raw.stickers, 0, STICKERS_MAX, 'The stickers').map(function (s) {
      return placed(s, STICKER_AT, thing(s, Object.keys(STICKER_AT), STICKERS, 'sticker', pictures, 'A sticker'), 'A sticker');
    });
    out.stamp = pick(raw.stamp, STAMPS.map(function (s) { return s.id; }), 'the stamp');
    exactly(raw.mark, ['city', 'ink'], 'The postmark');
    out.mark = { city: text(raw.mark.city, 0, CITY_MAX, 1, 'The postmark\'s city'), ink: pick(raw.mark.ink, INKS, 'the ink') };
    if (!dayOk(raw.day)) throw fail('bad', 'The card has no day on it that is a day.');
    out.day = raw.day;
    out.pictures = pictures.done();
    return out;
  }
  // The card's one written form (keys sorted, no spaces), as bytes. Checks it first, so nothing that would be refused on the other side can be written.
  // The limits above leave no card that `check` takes larger than MAX_BYTES (the test writes the largest one there can be).
  function write(card) { return enc.encode(kd.canonicalJson(check(card))); }
  // The card in some bytes, which have to be its one written form: the same card never has two, so its bytes can be named by a hash and compared.
  function read(bytes) {
    if (Object.prototype.toString.call(bytes) !== '[object Uint8Array]') throw fail('bad', 'That is not a card.');
    if (bytes.length > MAX_BYTES) throw fail('big', 'That card is too large.');
    var s, raw;
    try { s = dec.decode(bytes); raw = JSON.parse(s); } catch (e) { throw fail('bad', 'That is not a card.'); }
    var card = check(raw);
    if (kd.canonicalJson(card) !== s) throw fail('bad', 'That card is not written the way a card is.');
    return card;
  }
  // The copy of a card to SHOW: without the person it was for and without the square it was sent from (the town, which is on the front, stays).
  function publicCopy(card) {
    var c = check(card);
    if (c.kind !== MAIL) throw fail('bad', 'That is already a copy to show.');
    delete c.to; delete c.place;
    c.kind = GALLERY;
    return c;
  }

  // ---- from a draft ---------------------------------------------------------------------------------------------------------------------------------
  // What a person typed or pasted, as it can be written: line ends made the same, a tab a space, the characters that do not show taken out (a contact's name copied
  // from a phone often has some around it), the ends trimmed. Length is NOT mended: cutting somebody's words is theirs to do.
  function tidy(v, lines) {
    if (typeof v !== 'string') return v;
    var s = v.replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/\t/g, ' ').replace(UNSEEN, '');
    return (lines ? s : s.replace(/ *\n[\n ]*/g, ' ')).trim();
  }
  function within(v, unit, range) {
    if (typeof v !== 'number' || !isFinite(v)) throw fail('bad', 'Something on the card has no place on it.');
    return Math.min(range[1], Math.max(range[0], Math.round(v * unit)));
  }
  function degrees(v) {
    if (typeof v !== 'number' || !isFinite(v)) throw fail('bad', 'Something on the card has no place on it.');
    var d = Math.round(v) % 360;
    return (d >= 180 ? d - 360 : d < -180 ? d + 360 : d) + 0;                      // + 0: never a minus zero, which a card does not have
  }
  var DRAFT = ['from', 'to', 'title', 'message', 'town', 'place', 'theme', 'frame', 'layout', 'gutter', 'photos', 'stickers', 'stamp', 'city', 'ink', 'day'];
  // Makes the card out of what the Studio holds, in the Studio's own units (percent, times, degrees), or throws. Positions are rounded and held to their ranges.
  //   photos     [{ art } or { picture: { bytes } }, and caption; on a scrapbook also x, y, width, scale, rotation, print]
  //   stickers   [{ art } or { picture: { bytes } }, and x, y, scale, rotation]
  // The pictures have to be ready (shrinkPhotos, shrinkSticker). `place` may be left out, null or ''. Anything that is not named here is refused, in the draft and in each photo and
  // sticker, so that nothing a screen adds is lost without a word. A photo's place on a layout that has frames is let through and not kept.
  var DRAFT_PHOTO = ['art', 'picture', 'caption', 'x', 'y', 'width', 'scale', 'rotation', 'print'], DRAFT_STICKER = ['art', 'picture', 'x', 'y', 'scale', 'rotation'];
  function known(o, keys, what) { Object.keys(plain(o, what)).forEach(function (k) { if (keys.indexOf(k) < 0) throw fail('bad', '"' + k.slice(0, 40) + '" is not something a card is made from.'); }); }
  function make(draft) {
    known(draft, DRAFT, 'The draft');
    var pictures = [], at = Object.create(null);
    function start(v, keys, what) {
      known(v, keys, what);
      if (!has(v, 'picture')) return { art: v.art };
      var bytes = plain(v.picture, what).bytes, r = readPicture(bytes), data = toBase64(bytes);
      if (!(data in at)) { at[data] = pictures.length; pictures.push({ mime: r.mime, data: data }); }
      return { pic: at[data] };
    }
    var free = draft.layout === 'scrapbook';
    function who(p) { plain(p, 'A person on the card'); return { name: tidy(p.name), webid: typeof p.webid === 'string' ? p.webid.trim().toLowerCase() : p.webid }; }
    var card = {
      v: VERSION, kind: MAIL, from: who(draft.from), to: who(draft.to), title: tidy(draft.title), message: tidy(draft.message, true),
      town: tidy(draft.town === undefined || draft.town === null ? '' : draft.town),
      theme: draft.theme, frame: draft.frame, layout: draft.layout, gutter: draft.gutter,
      photos: (Array.isArray(draft.photos) ? draft.photos : []).map(function (p) {
        var o = start(p, DRAFT_PHOTO, 'A photo');
        o.caption = tidy(p.caption === undefined || p.caption === null ? '' : p.caption);
        if (free) {
          o.x = within(p.x, 10, PHOTO_AT.x); o.y = within(p.y, 10, PHOTO_AT.y); o.width = within(p.width, 10, PHOTO_AT.width);
          o.zoom = within(p.scale, 100, PHOTO_AT.zoom); o.turn = degrees(p.rotation); o.print = p.print;
        }
        return o;
      }),
      stickers: (draft.stickers === undefined ? [] : list(draft.stickers, 0, STICKERS_MAX, 'The stickers')).map(function (s) {
        var o = start(s, DRAFT_STICKER, 'A sticker');
        o.x = within(s.x, 10, STICKER_AT.x); o.y = within(s.y, 10, STICKER_AT.y); o.zoom = within(s.scale, 100, STICKER_AT.zoom); o.turn = degrees(s.rotation);
        return o;
      }),
      stamp: draft.stamp, mark: { city: tidy(draft.city === undefined || draft.city === null ? '' : draft.city), ink: draft.ink }, day: draft.day, pictures: pictures
    };
    if (draft.place !== undefined && draft.place !== null && draft.place !== '') card.place = draft.place;
    return check(card);
  }

  // ---- photos made small enough ---------------------------------------------------------------------------------------------------------------------
  // The front as it is drawn at its largest, in points. A photo is cut to the shape of its frame (a layout's frames; 4 by 3 on a scrapbook) and made no larger than it is shown.
  var FRONT = { w: 1200, h: 800 }, SCRAP_RATIO = 4 / 3;
  // photos: as in a draft, but a photo of the person's own is { source: { key, w, h } }, the original, kept by whoever calls. -> the drawings to make, smallest first:
  // [{ key, crop: { x, y, w, h }, w, h, uses: [which photos] }]. The same original in two frames of one shape is drawn once, at the larger size.
  function planPhotos(layout, photos) {
    if (!has(LAYOUTS, layout)) throw fail('bad', 'That is not a layout.');
    var frames = LAYOUTS[layout], jobs = [], byShape = Object.create(null);
    if (frames && photos.length !== frames.length) throw fail('bad', 'The photos have to be ' + frames.length + ' for this layout.');
    photos.forEach(function (p, i) {
      if (!p.source) return;
      var s = p.source;
      if (!(s.w >= 1 && s.h >= 1)) throw fail('picture', 'That photo cannot be read.');
      var w = frames ? frames[i][0] * FRONT.w : Math.min(FRONT.w, within(p.width, 10, PHOTO_AT.width) / 1000 * within(p.scale, 100, PHOTO_AT.zoom) / 100 * FRONT.w);
      var ratio = frames ? w / (frames[i][1] * FRONT.h) : SCRAP_RATIO;
      var crop = pic.cut(s.w, s.h, ratio), size = Math.min(1, w / crop.w), id = ratio.toFixed(4) + ' ' + s.key, job = byShape[id];
      if (!job) { job = byShape[id] = { key: s.key, crop: crop, w: 0, h: 0, uses: [] }; jobs.push(job); }
      job.w = Math.max(job.w, Math.max(1, Math.round(crop.w * size))); job.h = Math.max(job.h, Math.max(1, Math.round(crop.h * size)));
      job.uses.push(i);
    });
    return jobs.sort(function (a, b) { return a.w * a.h - b.w * b.h; });
  }
  // Draws them, each within its share of the room that is left: shares go by size on the card, and what a small one does not need is there for the larger ones.
  // encode(job, w, h, mime, quality) is the canvas work (keo-picture.js squeeze). `stickers`: the draft's, whose own pictures take their room first.
  // -> one { bytes } per photo, null for a built-in one.
  async function shrinkPhotos(layout, photos, stickers, encode) {
    var jobs = planPhotos(layout, photos), room = PICTURES_MAX, held = Object.create(null), out = photos.map(function () { return null; });
    stickers.forEach(function (s) { var d = s.picture && toBase64(s.picture.bytes); if (d && !held[d]) { held[d] = true; room -= s.picture.bytes.length; } });
    var area = jobs.reduce(function (n, j) { return n + j.w * j.h; }, 0);
    for (var i = 0; i < jobs.length; i++) {
      var j = jobs[i], got = await shrink(encode, j, Math.floor(room * (j.w * j.h) / area), ['image/webp', 'image/jpeg']);
      room -= got.bytes.length; area -= j.w * j.h;
      j.uses.forEach(function (n) { out[n] = { bytes: got.bytes }; });
    }
    return out;
  }
  // A picture of the person's own made into a sticker, whole and with what is see-through kept. Done once, when it is added.
  async function shrinkSticker(source, encode) {
    if (!(source && source.w >= 1 && source.h >= 1)) throw fail('picture', 'That picture cannot be read.');
    var s = Math.min(1, STICKER_EDGE * 0.8 / Math.max(source.w, source.h));      // 256 points: twice what the largest sticker is drawn at, near enough
    var job = { key: source.key, crop: { x: 0, y: 0, w: source.w, h: source.h }, w: Math.max(1, Math.round(source.w * s)), h: Math.max(1, Math.round(source.h * s)) };
    return { bytes: (await shrink(encode, job, STICKER_BYTES, ['image/webp', 'image/png'])).bytes };
  }
  async function shrink(encode, job, max, mimes) {
    try { return await pic.squeeze(encode, job, max, mimes); } catch (e) { if (e && e.name === 'PictureError') throw fail('picture', e.message); throw e; }
  }

  // ---- the stamps a person starts with --------------------------------------------------------------------------------------------------------------
  // Four of the first twelve, drawn from the identity's own DID: always the same four for one person, and different from one person to the next, so that every stamp is in somebody's hands
  // from the start and can go round. (With the same four for all, no other stamp could ever be sent.) Rarer ones are drawn less often. A stamp added to STAMPS later is NOT part of this
  // draw, or adding one would change what people already have.
  var STARTERS = 4, POOL = 12, WEIGHT = { common: 6, rare: 3, legendary: 1 };
  function starterStamps(did) {
    if (!kd.parseDid(did)) throw fail('bad', 'That is not an identity.');
    var h = sha.hash(enc.encode('keo/postcard/starters/v1\u0000' + did)), left = STAMPS.slice(0, POOL), got = [];
    for (var i = 0; i < STARTERS; i++) {
      var total = left.reduce(function (n, s) { return n + WEIGHT[s.rarity]; }, 0);
      var n = (((h[4 * i] << 24) | (h[4 * i + 1] << 16) | (h[4 * i + 2] << 8) | h[4 * i + 3]) >>> 0) % total, k = 0;
      while (n >= WEIGHT[left[k].rarity]) n -= WEIGHT[left[k++].rarity];
      got.push(left.splice(k, 1)[0].id);
    }
    return STAMPS.map(function (s) { return s.id; }).filter(function (id) { return got.indexOf(id) >= 0; });
  }

  return {
    VERSION: VERSION, MAIL: MAIL, GALLERY: GALLERY, MAX_BYTES: MAX_BYTES, PICTURES_MAX: PICTURES_MAX,
    LIMITS: { name: NAME_MAX, title: TITLE_MAX, message: MESSAGE_MAX, messageLines: MESSAGE_LINES, town: TOWN_MAX, city: CITY_MAX, caption: CAPTION_MAX, stickers: STICKERS_MAX,
      scrapbook: SCRAPBOOK_MAX, ownStickers: OWN_STICKERS, stickerBytes: STICKER_BYTES, stickerEdge: STICKER_EDGE, photoEdge: PHOTO_EDGE },
    THEMES: THEMES, FRAMES: FRAMES, LAYOUTS: Object.keys(LAYOUTS),
    // how many photos a layout takes; 0 for a scrapbook, which takes 1 to 6
    framesIn: function (layout) { return LAYOUTS[layout] ? LAYOUTS[layout].length : 0; },
    GUTTERS: GUTTERS, PRINTS: PRINTS, INKS: INKS, PATTERNS: PATTERNS, STICKERS: STICKERS, STAMPS: STAMPS,
    check: check, write: write, read: read, publicCopy: publicCopy, make: make, webidOk: webidOk,
    planPhotos: planPhotos, shrinkPhotos: shrinkPhotos, shrinkSticker: shrinkSticker, starterStamps: starterStamps
  };
});
