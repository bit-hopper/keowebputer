/**
 * lively.identity.HomestarUI
 *
 * Morph-building helpers and colour tokens shared by the homestar page
 * (Homestar.js), its postcard reel (PostcardReel.js) and its shelves
 * (HomestarShelves.js). Plain functions on a
 * namespace object, so callers can alias them without depending on a closure.
 */

module("lively.identity.HomestarUI")
  .requires("lively.morphic.Complete")
  .toRun(function () {

    var PINK = Color.rgb(0xCC, 0x00, 0x57);              // frame / button color shared with ProfileCard
    var PINK_SOFT = Color.rgb(253, 235, 243);
    var CARD_BORDER = Color.rgb(232, 230, 236);
    var INK = Color.rgb(42, 36, 56);
    var MUTED = Color.rgb(122, 115, 144);
    var PALE_PILL = 0.45;      // how much of itself an outlined coloured pill keeps while it is not built yet (the postcards page's CSS says the same in PostcardsPage.js: tests/keo-postcardart-test.js compares them)

    // The postmark emblem of the Postcards card (the star in its rings, and three waves): the same drawing as the page where postcards are made shows at its head (PostcardArt.js, WAVE). It is a copy,
    // because loading that file (stamps and stickers as well) for one small drawing would weigh on every homestar; tests/keo-postcardart-test.js checks that the two are the same text.
    var EMBLEM = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 40" fill="none"><circle cx="20" cy="20" r="16.5" stroke="#CC0057" stroke-width="1.5"/><circle cx="20" cy="20" r="12" stroke="#CC0057" stroke-width="0.9" stroke-opacity="0.6"/><path d="M20 11.5L21.9 16.5L27 17.1L23 20.4L24.2 25.5L20 22.6L15.8 25.5L17 20.4L13 17.1L18.1 16.5L20 11.5Z" stroke="#CC0057" stroke-width="1.25" stroke-linejoin="round" fill="#FDEBF3"/><circle cx="20" cy="20" r="1.4" fill="#CC0057"/><circle cx="11.5" cy="14" r="0.9" fill="#CC0057"/><circle cx="28.5" cy="26.5" r="0.9" fill="#CC0057"/><path d="M39 12.5C43 9.5 47 15.5 51 12.5C54.5 9.8 58 12.8 61 12" stroke="#CC0057" stroke-width="1.5" stroke-linecap="round"/><path d="M40 20C44 17 48 23 52 20C55.5 17.3 59 20.3 62 19.5" stroke="#CC0057" stroke-width="1.5" stroke-linecap="round"/><path d="M39 27.5C43 24.5 47 30.5 51 27.5C54.5 24.8 58 27.8 61 27" stroke="#CC0057" stroke-width="1.5" stroke-linecap="round"/></svg>';

    // The three signs are drawn as the page a host publishes draws them (keo-server lib/page.js,
    // `.chip.sign`): a light grey pill with a hairline, the Sun, Moon or Rising mark in the page
    // pink, and the sign itself in bold in the colour of its element. The signs run fire, earth,
    // air, water round the zodiac, so the sign's index modulo four picks the element; the four
    // colours are ProfileCard's ELEMENT_RGB, copied (as MiniProfileCard does) so that the
    // homestar does not load ProfileCard.js for a colour table.
    var SIGN_ELEMENT_RGB = [[196, 56, 24], [38, 120, 66], [0, 118, 148], [95, 74, 196]];
    var SIGN_CHIP_FILL = Color.rgb(247, 246, 249);
    var SIGN_CHIP_H = 24, SIGN_PAD_L = 9, SIGN_PAD_R = 12, SIGN_GAP = 6;
    var SIGN_FONT = "'Atkinson Hyperlegible', Helvetica, Arial, sans-serif";   // the page's own font, for measuring
    var signCanvas = null;

    // Width in px of one line of text, measured, so that the pill hugs it as the published one does.
    function signTextW(str, px, bold) {
      signCanvas = signCanvas || document.createElement("canvas").getContext("2d");
      signCanvas.font = (bold ? "bold " : "") + px + "px " + SIGN_FONT;
      return signCanvas.measureText(str).width;
    }

    // The Sun's glyph is a small circled dot beside the moon and the arrow, so it is drawn larger.
    function signMarkPx(kind) { return kind === "sun" ? 17 : 12; }

    // kind: "sun" | "moon" | "rising"; mark: its glyph; signStr: the sign's glyph, a space and its name.
    function signChipW(kind, mark, signStr) {
      return SIGN_PAD_L + signTextW(mark, signMarkPx(kind), false) + SIGN_GAP + signTextW(signStr, 12, true) + SIGN_PAD_R;
    }

    // Returns { morph, w, h }, the shape the homestar's other chips have. idx: the sign's place in the
    // zodiac (0 Aries), for its element's colour.
    function signChip(x, y, kind, mark, signStr, idx) {
      var UI = lively.identity.HomestarUI;
      // A label's text starts 4 px to the right of its rectangle (the box's 1 px border and the text's own inset)
      // and, at 12 px, its line sits 2 px above the box's middle (the 17 px mark sits 1.5 px below it). Both were
      // measured against the published page's pills; the rectangles below cancel them so the ink lands where that
      // page puts it.
      var INSET_X = 4, Y12 = 3, Y17 = -0.5;
      var h = SIGN_CHIP_H, markPx = signMarkPx(kind);
      var markW = signTextW(mark, markPx, false), signW = signTextW(signStr, 12, true);
      var w = SIGN_PAD_L + markW + SIGN_GAP + signW + SIGN_PAD_R;
      var box = new lively.morphic.Box(lively.rect(x, y, w, h));
      box.applyStyle({ fill: SIGN_CHIP_FILL, borderRadius: h / 2, borderWidth: 1, borderColor: CARD_BORDER, clipMode: "hidden" });
      UI.noDrag(box);
      // Each label clips to its own rectangle, so it is given the text's width plus the inset on both sides and a little over.
      var SLACK = 2 * INSET_X + 2;
      var markLabel = UI.label(lively.rect(SIGN_PAD_L - INSET_X, markPx === 17 ? Y17 : Y12, markW + SLACK, 24), mark, { px: markPx, color: PINK });
      // The moon and the arrow are thin at this size; the published page thickens them with a stroke.
      if (kind !== "sun") markLabel.renderContext().shapeNode.style.webkitTextStroke = "0.6px " + PINK.toString();
      box.addMorph(markLabel);
      var rgb = SIGN_ELEMENT_RGB[idx % 4];
      box.addMorph(UI.label(lively.rect(SIGN_PAD_L - INSET_X + markW + SIGN_GAP, Y12, signW + SLACK, 20), signStr,
        { px: 12, bold: true, color: Color.rgb(rgb[0], rgb[1], rgb[2]) }));
      return { morph: box, w: w, h: h };
    }

    lively.identity.HomestarUI = {
      signChip: signChip,
      signChipW: signChipW,
      SIGN_CHIP_H: SIGN_CHIP_H,

      PINK: PINK,
      PINK_SOFT: PINK_SOFT,
      PAGE_FILL: Color.rgb(250, 248, 252),
      // The emblem as an address an Image morph can show (64 x 40 units: draw it 1.6 times as wide as it is high).
      emblemUrl: function () { return "data:image/svg+xml;utf8," + encodeURIComponent(EMBLEM); },
      CARD_BORDER: CARD_BORDER,
      INK: INK,
      MUTED: MUTED,

      // Plain Box/Text/Image morphs default to draggable, droppable and
      // grabbable; all three flags have to go, on every child (CLAUDE.md
      // "Disabling drag/drop/grab").
      noDrag: function (m) {
        m.draggingEnabled = false;
        m.droppingEnabled = false;
        m.grabbingEnabled = false;
        return m;
      },

      // The dim layer behind a modal dialog: a box over the whole viewport that is
      // FIXED to it. A plain world child sized to the viewport at the moment of
      // opening scrolls away with the page (leaving a bright band where the page has
      // since moved), and anything sticking out past the world's bottom grows the
      // document and brings a scrollbar in. A fixed morph is outside the document
      // flow altogether. It follows window resizes (onResize is where the dialog
      // re-centres its panel); pair with closeScrim. Dialog panels are children of
      // it, positioned in viewport coordinates.
      viewportScrim: function (onResize) {
        var UI = lively.identity.HomestarUI;
        var scrim = new lively.morphic.Box(lively.rect(0, 0, 10, 10));
        scrim.applyStyle({ fill: Color.rgba(30, 24, 44, 0.45), borderWidth: 0 });
        UI.noDrag(scrim);
        $world.addMorph(scrim);
        scrim.enableFixedPositioning();
        var place = function () {
          $world.cachedWindowBounds = null;     // the fixed morph's position reads the scroll offset from this
          scrim.setExtent(lively.pt(document.documentElement.clientWidth - 1, window.innerHeight));
          scrim.setPosition(lively.pt(0, window.pageYOffset || 0));   // page coordinates: this is the top of the viewport
        };
        place();
        scrim._onWindowResize = function () { place(); if (onResize) onResize(); };
        window.addEventListener("resize", scrim._onWindowResize);
        return scrim;
      },

      closeScrim: function (scrim) {
        if (!scrim) return;
        window.removeEventListener("resize", scrim._onWindowResize);
        scrim.remove();
      },

      // Is the click on the panel? Judged on the real node (page coordinates), so it
      // stays right however far the page has scrolled since the dialog opened.
      pointOnPanel: function (panel, evt) {
        var r = panel.renderContext().shapeNode.getBoundingClientRect();
        var p = evt.getPosition();
        var x = p.x - (window.pageXOffset || 0), y = p.y - (window.pageYOffset || 0);
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      },

      // A scrolling list's scrollbar: thin and in the page's colours instead of the
      // browser's classic one with arrow buttons, and its space reserved from the start
      // so the rows do not shift sideways when the list loads and starts to overflow.
      // Call it once the morph exists (it styles the real node).
      scroller: function (m) {
        var s = m.renderContext().shapeNode.style;
        s.scrollbarWidth = "thin";
        s.scrollbarColor = "rgb(206, 200, 222) transparent";
        s.scrollbarGutter = "stable";
        return m;
      },

      trunc: function (s, max) {
        s = String(s == null ? "" : s);
        return s.length > max ? s.slice(0, max - 1).replace(/\s+$/, "") + "…" : s;
      },

      // A glyph's run width is ~0.6em for the sans fonts used here; used only to
      // size hug-fit pills/chips from their text, with generous padding so a
      // mis-estimate shows as extra air rather than a clipped word.
      textW: function (s, px, bold) {
        return Math.ceil(String(s).length * px * (bold ? 0.64 : 0.58));
      },

      label: function (rect, text, opts) {
        opts = opts || {};
        var t = new lively.morphic.Text(rect);
        t.textString = text;
        t.applyStyle({
          fontSize: (opts.px || 13) * 0.75,
          fontWeight: opts.bold ? "bold" : "normal",
          textColor: opts.color || INK,
          fill: null, borderWidth: 0,
          align: opts.align || "left",
          allowInput: false, selectable: false,
          clipMode: "hidden",
          whiteSpaceHandling: opts.wrap ? "normal" : "pre",
        });
        lively.identity.HomestarUI.noDrag(t);
        t.eventsAreIgnored = true;
        return t;
      },

      // Material Symbols glyph; the box is sized from the glyph's designed px
      // size rather than measured (CLAUDE.md "Icons").
      icon: function (rect, ligature, px, color) {
        var t = new lively.morphic.Text(rect, ligature);
        t.applyStyle({
          fontFamily: "'Material Symbols Rounded'", fontSize: px * 0.75,
          textColor: color || MUTED, fill: null, borderWidth: 0, align: "center",
          allowInput: false, selectable: false, clipMode: "hidden", whiteSpaceHandling: "pre",
        });
        lively.identity.HomestarUI.noDrag(t);
        t.eventsAreIgnored = true;
        return t;
      },

      panel: function (rect) {
        var b = new lively.morphic.Box(rect);
        b.applyStyle({ fill: Color.white, borderWidth: 1, borderColor: CARD_BORDER, borderRadius: 14, clipMode: "hidden" });
        lively.identity.HomestarUI.noDrag(b);
        return b;
      },

      // A rounded pill button: a Box that owns the click, with a non-interactive
      // label centered inside. opts: { primary, color, hover, onClick, w, h, disabled }.
      // `color` (a Color) makes an OUTLINED pill: white inside, a 1 px outline of that colour and the words in `textColor` (default: the colour; a colour too light for words on white is given a darker `textColor`).
      // `tint` (a Color) is the faint shade of the colour that the pill takes under the pointer. There is no solid fill: `primary` alone stays a solid pink pill.
      // A `disabled` pill that has a `color` keeps it but is drawn pale (PALE_PILL), white inside with no change under the pointer, and takes no press: an entry that is there and not built yet. Without a `color`, a disabled pill is grey.
      pill: function (x, y, text, opts) {
        var UI = lively.identity.HomestarUI;
        var px = 12;
        var h = opts.h || 30;
        var w = opts.w || (UI.textW(text, px, true) + 36);
        var tinted = !!opts.color;
        var fill = tinted ? Color.white : (opts.primary ? PINK : Color.white);
        var hover = tinted ? (opts.tint || Color.white) : (opts.primary ? Color.rgb(0xA8, 0x00, 0x48) : PINK_SOFT);
        var box = new lively.morphic.Box(lively.rect(x, y, w, h));
        box.applyStyle({ fill: fill, borderRadius: h / 2, borderWidth: 1, borderColor: tinted ? opts.color : (opts.disabled ? CARD_BORDER : PINK), clipMode: "hidden" });
        UI.noDrag(box);
        if (tinted && opts.disabled) box.setOpacity(PALE_PILL);
        var lineH = 18;
        var t = UI.label(lively.rect(0, Math.round((h - lineH) / 2) - 2, w, lineH + 4), text, {
          px: px, bold: true, align: "center",
          color: tinted ? (opts.textColor || opts.color) : (opts.disabled ? MUTED : (opts.primary ? Color.white : PINK)),
        });
        box.addMorph(t);
        if (!opts.disabled) {
          box.applyStyle({ handStyle: "pointer" });
          box.onMouseOver = function () { box.applyStyle({ fill: hover }); };
          box.onMouseOut  = function () { box.applyStyle({ fill: fill }); };
          box.onMouseUp = function (evt) { evt.stop(); if (opts.onClick) opts.onClick(box); return true; };
        }
        return box;
      },

      getJSON: function (path, thenDo) {
        // A local identity (the keo app) has no host: its handle is its DID, and nothing serves /@did:... (written %3A once the handle is URL-encoded), so asking would only
        // log a failed request. Answer the way a missing page would (no body, no error), without leaving the page.
        if (/^\/@did(:|%3A)/i.test(path)) return void setTimeout(function () { thenDo(null, null); }, 0);
        fetch(path, { credentials: "include", headers: { Accept: "application/json" } })
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (body) { thenDo(null, body); })
          .catch(function (err) { thenDo(err, null); });
      },
    };

  });
