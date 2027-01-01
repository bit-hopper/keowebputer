// A small picture that travels INSIDE something a person sends (a photo or an uploaded sticker on a postcard, keo-postcard.js): what its bytes say it is, and how
// one is made small enough. Pure logic, no page and no canvas of its own; loaded as a plain script (window.keoPicture) and require()d by the tests. Nothing in the
// build or the start page loads it yet.
//
// `read(bytes)` walks the file part by part and gives { mime, w, h }, or throws a sentence. It is stricter than a decoder, because the bytes come from somebody else
// and are drawn on this device:
//   - the width and height are read from the file itself, so a file of a few kilobytes that unfolds into a picture of a billion points is refused by its size in
//     points and never handed to a decoder;
//   - only a still picture: no animation, no second picture or thumbnail inside it;
//   - nothing besides the picture: no camera data, place, time, comment or editing history, and nothing after the end of the file. What IS let through is what a
//     browser's canvas writes (measured 2027-01-01 in one headless browser: a 16-byte header and a colour profile of about 500 bytes in a jpeg, a colour profile and
//     a layer of transparency in a webp, a colour profile in a png). So a picture that was not redrawn on the sender's device is refused on the reader's, and a
//     fault in the sender's code cannot give away where a photo was taken.
// It does NOT decode: a file that passes may still be damaged inside and draw as nothing. It does not judge what the picture shows.
//
// `squeeze(encode, want, max, mimes)` makes one picture that fits `max` bytes by lowering the quality and then the size. The canvas work is the caller's `encode`, so
// this file runs and is tested with no browser; whatever `encode` gives back is read again here and refused if it is not what was asked for.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.keoPicture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PROFILE_MAX = 4096;                       // a colour profile, in bytes; the ones a canvas writes are about 500
  var MIN_EDGE = 80;                            // squeeze gives up before the longer edge is under this many points
  var QUALITIES = [0.82, 0.74, 0.66, 0.58, 0.5];
  var SHRINK = 0.85;

  function fail(code, msg) { var e = new Error(msg); e.name = 'PictureError'; e.code = code; return e; }
  function damaged() { return fail('damaged', 'A picture is damaged or is not all there.'); }
  function extra() { return fail('extra', 'A picture carries something besides the picture, such as where or when it was taken.'); }
  function moving() { return fail('moving', 'A picture has to be a still one.'); }
  function be16(b, i) { return (b[i] << 8) | b[i + 1]; }
  function be32(b, i) { return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; }
  function le24(b, i) { return b[i] | (b[i + 1] << 8) | (b[i + 2] << 16); }
  function le32(b, i) { return (le24(b, i) | (b[i + 3] << 24)) >>> 0; }
  function tag(b, i, n) { var s = ''; for (var k = 0; k < n; k++) s += String.fromCharCode(b[i + k]); return s; }
  function starts(b, i, text) { return i + text.length <= b.length && tag(b, i, text.length) === text; }

  // ---- png: an 8-byte beginning, then parts of [length, name, content, checksum] -----------------------------------------------------------------
  var PNG_PARTS = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'cHRM', 'iCCP', 'pHYs', 'sBIT', 'bKGD', 'cICP'];
  function readPng(b) {
    var i = 8, size = null, data = false;
    while (true) {
      if (i + 12 > b.length) throw damaged();                                       // also where the part before this one says it is longer than the file
      var n = be32(b, i), name = tag(b, i + 4, 4), at = i + 8;
      if ((size === null) !== (name === 'IHDR')) throw damaged();                     // the sizes come first, and once
      if (name === 'acTL' || name === 'fcTL' || name === 'fdAT') throw moving();
      if (PNG_PARTS.indexOf(name) < 0 || (name === 'iCCP' && n > PROFILE_MAX)) throw extra();
      if (name === 'IHDR') { if (n !== 13) throw damaged(); size = { w: be32(b, at), h: be32(b, at + 4) }; }
      if (name === 'IDAT') data = true;
      i = at + n + 4;
      if (name === 'IEND') { if (!data || n !== 0) throw damaged(); if (i !== b.length) throw extra(); return size; }
    }
  }

  // ---- webp: 'RIFF', the length of the rest, 'WEBP', then parts of [name, length, content, a zero if the length is odd] ----------------------------
  function readWebp(b) {
    var rest = le32(b, 4) + 8;
    if (rest > b.length) throw damaged();
    if (rest < b.length) throw extra();
    var i = 12, canvas = null, size = null;
    while (i < b.length) {
      if (i + 8 > b.length) throw damaged();
      var name = tag(b, i, 4), n = le32(b, i + 4), at = i + 8;
      if (name === 'VP8X') {
        if (i !== 12 || n !== 10) throw damaged();
        if (b[at] & 2) throw moving();
        canvas = { w: le24(b, at + 4) + 1, h: le24(b, at + 7) + 1 };
      } else if (name === 'VP8 ' || name === 'VP8L') {
        if (size) throw extra();
        if (name === 'VP8 ') {
          if (n < 10 || b[at + 3] !== 0x9d || b[at + 4] !== 0x01 || b[at + 5] !== 0x2a) throw damaged();
          size = { w: (b[at + 6] | (b[at + 7] << 8)) & 0x3fff, h: (b[at + 8] | (b[at + 9] << 8)) & 0x3fff };
        } else {
          if (n < 5 || b[at] !== 0x2f) throw damaged();
          var bits = le32(b, at + 1);
          size = { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
        }
      } else if (name === 'ANIM' || name === 'ANMF') throw moving();
      else if (name !== 'ALPH' && !(name === 'ICCP' && n <= PROFILE_MAX)) throw extra();
      i = at + n + (n & 1);
    }
    if (i !== b.length || !size) throw damaged();                                     // past the end: the last part says it is longer than the file
    if (canvas && (canvas.w !== size.w || canvas.h !== size.h)) throw damaged();      // the size it says at the top and the size of what is in it
    return size;
  }

  // ---- jpeg: markers (ff xx), each but the first and the last with its own length; after a scan marker the picture's data runs on to the next marker ----
  function readJpeg(b) {
    var i = 2, size = null, scans = 0;
    while (true) {
      if (i + 2 > b.length || b[i] !== 0xff) throw damaged();
      var m = b[i + 1];
      if (m === 0xd9) { if (!scans) throw damaged(); if (i + 2 !== b.length) throw extra(); return size; }
      if (i + 4 > b.length) throw damaged();
      var n = be16(b, i + 2), at = i + 4;
      if (i + 2 + n > b.length) throw damaged();
      if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
        if (size || n < 8) throw damaged();
        size = { w: be16(b, at + 3), h: be16(b, at + 1) };
      } else if (m === 0xe0) { if (n !== 16 || !starts(b, at, 'JFIF\u0000')) throw extra(); }       // 16 bytes: no thumbnail
      else if (m === 0xe2) { if (n > PROFILE_MAX || !starts(b, at, 'ICC_PROFILE\u0000')) throw extra(); }
      else if (m === 0xee) { if (n !== 14 || !starts(b, at, 'Adobe')) throw extra(); }                // says how the colours are written
      else if (m >= 0xe0 && m <= 0xef || m === 0xfe) throw extra();
      else if (m !== 0xdb && m !== 0xc4 && m !== 0xdd && m !== 0xda) throw damaged();
      i += 2 + n;
      if (m === 0xda) {
        if (!size) throw damaged();
        scans++;
        // ff 00 is a byte of the data, ff d0 to ff d7 are marks inside it; any other ff ends the scan
        while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
      }
    }
  }

  // -> { mime, w, h } of a whole, still picture with nothing else in it, or throws.
  function read(bytes) {
    if (Object.prototype.toString.call(bytes) !== '[object Uint8Array]') throw fail('bytes', 'A picture has to be bytes.');
    var b = bytes, mime, size;
    if (b.length >= 8 && be32(b, 0) === 0x89504e47 && be32(b, 4) === 0x0d0a1a0a) { mime = 'image/png'; size = readPng(b); }
    else if (starts(b, 0, 'RIFF') && starts(b, 8, 'WEBP')) { mime = 'image/webp'; size = readWebp(b); }
    else if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) { mime = 'image/jpeg'; size = readJpeg(b); }
    else throw fail('kind', 'A picture has to be a jpeg, png or webp.');
    if (size.w < 1 || size.h < 1) throw damaged();
    return { mime: mime, w: size.w, h: size.h };
  }

  // ---- making one fit ------------------------------------------------------------------------------------------------------------------------------
  // The largest part of a picture of w x h that has the shape of `ratio` (width / height), taken from its middle, which is how a frame shows a picture that fills it.
  function cut(w, h, ratio) {
    var cw = Math.min(w, h * ratio), ch = cw / ratio;
    cw = Math.max(1, Math.round(cw)); ch = Math.max(1, Math.round(ch));
    return { x: Math.floor((w - cw) / 2), y: Math.floor((h - ch) / 2), w: cw, h: ch };
  }
  // encode(want, w, h, mime, quality) -> a promise of the bytes of the wanted part drawn at w x h. A browser that cannot write a kind of picture quietly writes a
  // png instead; that is seen by reading the bytes, and the next kind in `mimes` is tried. want: { w, h }, never made larger than asked.
  // -> { mime, bytes, w, h, quality }, or throws: 'small' when it does not fit at any size worth looking at, 'encoder' when the drawing did not give what was asked.
  async function squeeze(encode, want, max, mimes) {
    var kind = 0, side, q, w, h, bytes, got, steps;
    for (side = 1; side === 1 || Math.max(w, h) * SHRINK >= MIN_EDGE; side *= SHRINK) {
      w = Math.max(1, Math.round(want.w * side)); h = Math.max(1, Math.round(want.h * side));
      steps = side === 1 ? QUALITIES : QUALITIES.slice(2);        // once it has to be smaller, the two finest qualities are not worth trying again
      for (q = 0; q < steps.length; q++) {
        bytes = await encode(want, w, h, mimes[kind], steps[q]);
        got = read(bytes);
        if (got.mime !== mimes[kind]) {
          if (++kind >= mimes.length) throw fail('encoder', 'This browser cannot make a picture of a kind a card takes.');
          q = -1; continue;
        }
        if (got.w !== w || got.h !== h) throw fail('encoder', 'The picture did not come out at the size that was asked for.');
        if (bytes.length <= max) return { mime: got.mime, bytes: bytes, w: w, h: h, quality: steps[q] };
        if (got.mime === 'image/png') break;                       // a png has no quality to lower
      }
    }
    throw fail('small', 'That picture cannot be made small enough for a card.');
  }

  return { read: read, cut: cut, squeeze: squeeze, MIN_EDGE: MIN_EDGE, PROFILE_MAX: PROFILE_MAX };
});
