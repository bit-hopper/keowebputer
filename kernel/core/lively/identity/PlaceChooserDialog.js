/**
 * lively.identity.PlaceChooserDialog
 *
 * The window in which a person says where a postcard is from (slice c of the quick info panel; the mock is research/constellation-panel/places.html in the keo repository), opened by
 * the "Add location" pill of the postcard editor when a card is written on this device for a private constellation. It shows the OFFLINE map (PlacesMap: the land drawn from the files
 * of the package, nothing asked of a tile server) and lets the person press the square the card is from: the square under the pointer is outlined, a press chooses it (a dashed
 * outline and a pin at its middle). The map's own button, labelled "Use my location", asks the browser where the device is ONLY when it is pressed, and then chooses the square the
 * position lies in and nothing else: no dot at the position is drawn, and the position itself goes nowhere and is not kept.
 *
 * Only a SQUARE of 0.05 degrees (about 5.6 km tall, a little under that wide) is ever chosen: the code of six digits, such as 849VQH00+ (PlaceNames.js). There is no finer choice and no
 * coarser one. The window says so, and says that the place is sealed with the card, so only the people in the constellation can see it, and that it stays with the card once the card
 * is posted (the shell can take no post back). It asks nothing of the shell and sends nothing: it hands the code to `onChosen` and closes; the editor puts it into the card, and the
 * shell's own question when the card is posted names the square.
 *
 * Look: a morphic Window like ConstellationAboutDialog (Arial 12 px, a white body, a white title), its frame in the pink of the constellation windows, a grey Cancel and a green
 * "Use this location" that takes no press until a square is chosen.
 *
 * Opened with lively.identity.PlaceChooserDialog.open({ code, onChosen }): `code` the square the card has now (the map opens on it and it is chosen), `onChosen(code)` is told the
 * square when "Use this location" is pressed (the window is closed by then). A second call brings the open window forward.
 *
 * Dependencies: lively.identity.PlacesMap, lively.identity.PlaceNames
 */

module("lively.identity.PlaceChooserDialog")
  .requires(
    "lively.identity.PlacesMap",
    "lively.identity.PlaceNames",
    "lively.persistence.BuildSpec",
    "lively.morphic.Complete",
  )
  .toRun(function () {
    var GREEN = Color.rgb(46, 160, 90);
    var SAVE_CSS = "#2f9e5b", SAVE_HOVER_CSS = "#278a4d";
    var BODY_W = 560, PAD = 16, ROW_GAP = 12, BTN_H = 30, MAP_H = 250;
    var INNER_W = BODY_W - PAD * 2;
    var INK = Color.rgb(60, 60, 66), DARK = Color.rgb(30, 30, 30), SOFT = Color.rgb(106, 106, 114), WARN_INK = Color.rgb(138, 86, 10), SEAL_INK = Color.rgb(39, 74, 128);
    var PINK = Color.rgb(232, 73, 126);
    var FONT = "Arial, sans-serif";

    // the square the card had, or the last one chosen in this page: where the map opens next time
    var lastCode = null;

    // Plain Box/Text morphs default to draggable/droppable/grabbable (kernel CLAUDE.md: three flags, and every visible child)
    function noDrag(m) { m.draggingEnabled = false; m.droppingEnabled = false; m.grabbingEnabled = false; return m; }

    // Width of a short label in the window's font, measured on a canvas (a span's width read in the turn it was added can be 0: kernel CLAUDE.md)
    function textWidth(str, px, bold) {
      var ctx = document.createElement("canvas").getContext("2d");
      ctx.font = (bold ? "bold " : "") + px + "px " + FONT;
      return ctx.measureText(str).width;
    }

    // One piece of text at (x, y), w wide. o: { pt (points, 9 is 12 px), color, bold, italic, oneLine, lineH, gap, align }. -> the y below it, with the gap.
    function text(owner, str, x, y, w, o) {
      o = o || {};
      var pt = o.pt || 9, lineH = o.lineH || 18;
      var lines = o.oneLine ? 1 : Math.max(1, Math.ceil(textWidth(str, pt * 4 / 3, o.bold) * 1.06 / Math.max(40, w - 8)));
      var t = new lively.morphic.Text(lively.rect(x - 4, y, w + 8, lines * lineH + 4), str);
      t.applyStyle({ allowInput: false, selectable: false, fontFamily: FONT, fontSize: pt, textColor: o.color || INK, fontWeight: o.bold ? "bold" : "normal",
        fontStyle: o.italic ? "italic" : "normal", align: o.align || "left", fill: Color.rgba(0, 0, 0, 0), borderWidth: 0 });
      t.eventsAreIgnored = true;
      noDrag(t);
      owner.addMorph(t);
      if (o.oneLine) {
        var inner = t.renderContext().shapeNode.querySelector("div");
        if (inner) { inner.style.whiteSpace = "nowrap"; inner.style.overflow = "hidden"; inner.style.textOverflow = "ellipsis"; }
      }
      o.morph = t;
      return y + lines * lineH + (o.gap === undefined ? 0 : o.gap);
    }

    // The window itself: a classic Window like ConstellationAboutDialog, in the pink of the hosted constellation settings window.
    lively.BuildSpec("lively.identity.PlaceChooserWindow", {
      _BorderRadius: 14,
      _Extent: lively.pt(566, 520),
      _Fill: Color.rgb(251, 86, 213),   // a BuildSpec is rebuilt from its own text: it takes no module variable
      _ZIndex: 1000,   // above every other morph, the editor's window included (see LoginDialog)
      className: "lively.morphic.Window",
      contentOffset: lively.pt(3, 22),
      draggingEnabled: true,
      droppingEnabled: false,
      layout: { adjustForNewBounds: true },
      name: "IdentityPlaceChooserDialog",
      titleBar: "Location for this card",
      submorphs: [
        {
          _BorderColor: Color.rgb(95, 94, 95),
          _BorderRadius: 11,
          _BorderWidth: 1,
          _Extent: lively.pt(560, 492),
          _Fill: Color.white,
          _Position: lively.pt(3, 22),
          className: "lively.morphic.Box",
          layout: { adjustForNewBounds: true, resizeHeight: true, resizeWidth: true },
          name: "placeChooserContent",
          submorphs: [],
        },
      ],

      onFromBuildSpecCreated: function onFromBuildSpecCreated() {
        // see LoginDialog: skipping $super() leaves the window without a title bar
        $super();
        var STYLE_ID = "identity-accent-chrome-style";
        if (!document.getElementById(STYLE_ID)) {
          var styleEl = document.createElement("style");
          styleEl.id = STYLE_ID;
          styleEl.textContent = [
            ".Window.identity-accent-chrome .Text.window-title { color: #fff; }",
            ".Window.identity-accent-chrome.highlighted .Text.window-title { color: #fff; font-weight: bold; }",
          ].join("\n");
          document.head.appendChild(styleEl);
        }
        this.addStyleClassName("identity-accent-chrome");
      },
    });

    Object.subclass("lively.identity.PlaceChooserController",
      {
        initialize: function (o) {
          this._o = o || {};
          this._code = lively.identity.placeNames.cellOf(o && o.code) ? o.code : null;   // the square chosen now (the card's own to begin with)
          this._win = null;
          this._map = null;
          this._note = "";
          this._lower = [];           // the morphs under the map, drawn again whenever what they say changes
          this._mapBottom = 0;
          this._built = false;
        },

        open: function () {
          var self = this, pn = lively.identity.placeNames;
          var win = this._win = lively.BuildSpec("lively.identity.PlaceChooserWindow").createMorph();
          win._placeChooser = this;
          win.openInWorldCenter();
          this._build();
          this._built = true;
          // the towns' names come from files of the package, loaded once: the words under the map are drawn again when they have come
          pn.ready(null, function () { if (self._built && self._win && self._win.world()) self._renderLower(); });
        },

        close: function () {
          if (this._map && this._map.owner) this._map.remove();
          if (this._win && this._win.world()) this._win.remove();
        },

        _content: function () { return this._win && this._win.get("placeChooserContent"); },

        // the words for the square chosen: its name ("Near San Francisco", or "Location 849VQH00+" where the names are not there) and how big it is
        _words: function () {
          var pn = lively.identity.placeNames, code = this._code;
          if (!code) return { head: "No location chosen yet", detail: "Press the map, or press \u201cUse my location\u201d." };
          return { head: pn.nameOf(code) || pn.plainName(code), detail: pn.sizeWords(code).replace(/^a /, "A ") + " \u00b7 code " + code };
        },

        _button: function (label, onClick, primary, disabled) {
          var W = Math.ceil(textWidth(label, 12, !!primary)) + (primary ? 40 : 36);
          var box = noDrag(new lively.morphic.Box(lively.rect(0, 0, W, BTN_H)));
          box.setFill(disabled ? Color.rgb(190, 198, 193) : primary ? GREEN : Color.white);
          box.applyStyle({ borderWidth: 0, borderRadius: BTN_H / 2 });
          var t = new lively.morphic.Text(lively.rect(0, 6, W, 18), label);
          t.applyStyle({ allowInput: false, selectable: false, fontFamily: FONT, fontSize: 9, fontWeight: primary ? "bold" : "normal", align: "center",
            textColor: primary ? Color.white : Color.rgb(70, 70, 70), fill: Color.rgba(0, 0, 0, 0), borderWidth: 0 });
          t.eventsAreIgnored = true;
          noDrag(t);
          box.addMorph(t);
          if (!disabled) box.onMouseDown = function () { onClick(); };
          return box;
        },

        // The ring, the pointer and the colour under the pointer go on the real node once the box is in its owner (a border from the model comes out short at a fractional
        // pixel ratio and one written before addMorph is lost: kernel CLAUDE.md)
        _finishButton: function (box, primary, disabled) {
          var node = box.renderContext().shapeNode;
          if (disabled) { node.style.background = "#bec6c1"; node.style.cursor = "default"; node.setAttribute("aria-disabled", "true"); return; }
          node.style.cursor = "pointer";
          if (primary) {
            node.style.background = SAVE_CSS;
            node.addEventListener("mouseenter", function () { node.style.background = SAVE_HOVER_CSS; });
            node.addEventListener("mouseleave", function () { node.style.background = SAVE_CSS; });
            return;
          }
          node.style.boxShadow = "inset 0 0 0 1px #cbcbcb";
          node.addEventListener("mouseenter", function () { node.style.background = "#f3f4f6"; });
          node.addEventListener("mouseleave", function () { node.style.background = "#fff"; });
        },

        // The top of the window, drawn once: the sentence and the map. Only what is under the map is drawn again.
        _build: function () {
          var self = this, content = this._content(), pn = lively.identity.placeNames;
          if (!content) return;
          content.addStyleClassName("place-chooser-dialog");
          var y = PAD;
          y = text(content, "Choose where this card is from. Only a square about 5 km across is kept, never the spot inside it.", PAD, y, INNER_W, { color: INK, gap: 8 });
          var cell = this._code && pn.cellOf(this._code), remembered = !cell && lastCode && pn.cellOf(lastCode);
          var center = cell ? [cell.latC, cell.lngC] : remembered ? [remembered.latC, remembered.lngC] : [20, 0];
          var map = this._map = new lively.identity.PlacesMap(lively.rect(PAD, y, INNER_W, MAP_H), {
            center: center, zoom: cell || remembered ? 9 : 3, minZoom: 3, maxZoom: 9, nearLabel: "Use my location",
            pick: { code: this._code, onPick: function (code) { self._code = code; lastCode = code; self._note = ""; self._renderLower(); } },
            onLocateFailed: function (kind) {
              self._note = kind === "off" ? "Your browser did not share a location. You can still press the map."
                : kind === "missing" ? "This browser cannot tell where you are. You can still press the map."
                : "Your location could not be found just now. You can still press the map.";
              self._renderLower();
            },
          });
          content.addMorph(map);
          var mnode = map.renderContext().shapeNode;
          mnode.style.borderRadius = "6px";
          mnode.style.boxShadow = "inset 0 0 0 1px #cfcfd6";
          mnode.setAttribute("data-place", "map");
          this._mapBottom = y + MAP_H;
          this._renderLower();
        },

        // What lies under the map: what the browser said about the position (amber, if it said anything), the square and its name, the note that it is sealed, and the buttons.
        _renderLower: function () {
          var self = this, content = this._content();
          if (!content || !this._win || !this._win.world()) return;
          this._lower.forEach(function (m) { if (m.owner) m.remove(); });
          this._lower = [];
          var before = content.submorphs.slice();
          var y = this._mapBottom + 8;

          if (this._note) {
            var nl = Math.max(1, Math.ceil(textWidth(this._note, 12, false) * 1.06 / (INNER_W - 4)));
            var noteO = { color: WARN_INK };
            text(content, this._note, PAD, y, INNER_W, noteO);
            noteO.morph.renderContext().shapeNode.setAttribute("data-place", "note");
            noteO.morph.renderContext().shapeNode.setAttribute("role", "alert");
            y += nl * 18 + 8;
          }

          // the square chosen: a pink pin (the glyph of the place line on a card), the name in bold and what the square is in grey
          var w = this._words();
          var pin = new lively.morphic.Text(lively.rect(PAD, y, 22, 22));
          pin.textString = this._code ? "location_on" : "location_off";
          pin.applyStyle({ fontFamily: "'Material Symbols Rounded'", fontSize: 13.5, textColor: this._code ? PINK : Color.rgb(170, 170, 176), fill: Color.rgba(0, 0, 0, 0), borderWidth: 0,
            allowInput: false, selectable: false, align: "left", whiteSpaceHandling: "pre" });
          pin.eventsAreIgnored = true;
          noDrag(pin);
          content.addMorph(pin);
          var headO = { bold: true, color: DARK, oneLine: true };
          text(content, w.head, PAD + 24, y + 1, INNER_W - 24, headO);
          headO.morph.renderContext().shapeNode.setAttribute("data-place", "name");
          var detO = { pt: 8.25, color: SOFT, gap: 10 };
          y = text(content, w.detail, PAD + 24, y + 21, INNER_W - 24, detO);
          detO.morph.renderContext().shapeNode.setAttribute("data-place", "detail");

          // that it is sealed, in a soft blue box
          var sealWords = "Sealed with the card. Only people in this constellation can see the location. Once the card is posted, its location stays with it.";
          var sl = Math.max(1, Math.ceil(textWidth(sealWords, 12, false) * 1.06 / (INNER_W - 32)));
          var sh = sl * 18 + 16;
          var seal = noDrag(new lively.morphic.Box(lively.rect(PAD, y, INNER_W, sh)));
          seal.setFill(Color.rgb(238, 245, 255));
          seal.applyStyle({ borderWidth: 0, borderRadius: 10 });
          content.addMorph(seal);
          seal.renderContext().shapeNode.style.boxShadow = "inset 0 0 0 1px #c9dcf7";
          seal.renderContext().shapeNode.setAttribute("data-place", "seal");
          text(seal, sealWords, 16, 8, INNER_W - 32, { color: SEAL_INK });
          y += sh + ROW_GAP;

          // Footer: a line and the two buttons
          var rule = noDrag(new lively.morphic.Box(lively.rect(PAD, y, INNER_W, 1)));
          rule.setFill(Color.rgb(222, 222, 222));
          rule.applyStyle({ borderWidth: 0 });
          rule.eventsAreIgnored = true;
          content.addMorph(rule);
          y += 13;
          var canUse = !!this._code;
          var use = this._button("Use this location", function () { self._use(); }, true, !canUse);
          var cancel = this._button("Cancel", function () { self.close(); }, false, false);
          var uw = use.getExtent().x, cw = cancel.getExtent().x;
          use.setPosition(lively.pt(BODY_W - PAD - uw, y));
          content.addMorph(use);
          this._finishButton(use, true, !canUse);
          use.renderContext().shapeNode.setAttribute("data-place", "use");
          cancel.setPosition(lively.pt(BODY_W - PAD - uw - 8 - cw, y));
          content.addMorph(cancel);
          this._finishButton(cancel, false, false);
          cancel.renderContext().shapeNode.setAttribute("data-place", "cancel");
          y += BTN_H + PAD - 2;

          // everything added in this call is what the next call takes away again
          content.submorphs.forEach(function (m) { if (before.indexOf(m) < 0) self._lower.push(m); });
          this._height = y;
          this._fit();
        },

        // The window as high as its content needs; the first time it is put in the middle of the screen
        _fit: function () {
          var win = this._win, content = this._content();
          if (!win || !content || !this._height) return;
          win.setExtent(lively.pt(BODY_W + 6, this._height + 25));
          content.setExtent(lively.pt(BODY_W, this._height));
          var b = $world.visibleBounds ? $world.visibleBounds() : $world.getExtent().extentAsRectangle();
          if (!this._placed) {
            this._placed = true;
            win.setPosition(lively.pt(Math.max(8, b.x + (b.width - (BODY_W + 6)) / 2), Math.max(8, b.y + (b.height - this._height - 25) / 2)));
          }
        },

        // "Use this location": the square goes back to the editor, and the window closes. Nothing is sent anywhere: the shell asks the person about the card when it is posted.
        _use: function () {
          var code = this._code, o = this._o;
          if (!code) return;
          lastCode = code;
          this.close();
          if (typeof o.onChosen === "function") o.onChosen(code);
        },
      });

    lively.identity.PlaceChooserDialog = {
      open: function (o) {
        var open = $world.submorphs.filter(function (m) { return m.name === "IdentityPlaceChooserDialog"; })[0];
        if (open) return open.comeForward();
        new lively.identity.PlaceChooserController(o).open();
      },
    };
  });
