/**
 * lively.identity.ConstellationAboutDialog
 *
 * The window that changes what a PRIVATE constellation says about itself (its description, drawn in the quick info panel of the lounge), opened by the gear at the bottom right
 * of that panel when the lounge is read on this device (ConstellationLounge local mode) and the person is an owner or an admin of the constellation. It asks the person NOTHING
 * of its own: it sends the words with LocalIdentity.cxAboutSet, the shell's cx.aboutset, and the shell's question is part of that act. Everything the shell can refuse it refuses
 * in words before the question, which this window shows above its buttons.
 *
 * One tab, About: a Description box of at most 300 characters and six lines, with a counter. What is written is SEALED with the constellation's key, which the window says in a
 * note under the box (the host sees that something changed, not what). A constellation that is not private (`isPrivate: false`) keeps it in the clear, and the note says that in amber. Empty words take the description away. Not here yet: a picture, a banner, the people.
 *
 * Look: a morphic Window like ClusterSettingsDialog (Arial 12 px, a light body, a white title), its frame in the pink of the constellation settings window of a hosted
 * constellation.
 *
 * Opened with lively.identity.ConstellationAboutDialog.open({ address, name, text, onSaved, isPrivate }): `address` is the constellation's address as the shell knows it, `name` its name for
 * the title, `text` the description it has now (what the box starts with), `onSaved(result)` is called with the shell's answer when the change was sent (the window is closed by
 * then; the answer is { address, id, seq }). A second call for the same constellation brings the window forward.
 *
 * Dependencies: lively.identity.LocalIdentity (cxAboutSet)
 */

module("lively.identity.ConstellationAboutDialog")
  .requires(
    "lively.identity.LocalIdentity",
    "lively.persistence.BuildSpec",
    "lively.morphic.Complete",
  )
  .toRun(function () {
    var GREEN = Color.rgb(46, 160, 90), GREEN_CSS = "#2ea05a";
    var SAVE_CSS = "#2f9e5b", SAVE_HOVER_CSS = "#278a4d";
    var BODY_W = 540, PAD = 18, ROW_GAP = 14, PILL_H = 28, BTN_H = 30, TAB_W = 124;
    var INNER_W = BODY_W - PAD * 2;
    var MAX_CHARS = 300, MAX_LINES = 6, FIELD_H = 124;
    var INK = Color.rgb(80, 80, 80), DARK = Color.rgb(30, 30, 30), SOFT = Color.rgb(106, 106, 114), WARN_INK = Color.rgb(138, 86, 10), SEAL_INK = Color.rgb(39, 74, 128);
    var FONT = "Arial, sans-serif";

    // Plain Box/Text morphs default to draggable/droppable/grabbable (kernel CLAUDE.md: three flags, and every visible child)
    function noDrag(m) { m.draggingEnabled = false; m.droppingEnabled = false; m.grabbingEnabled = false; return m; }

    // Width of a short label in the window's font, measured on a canvas (a span's width read in the turn it was added can be 0: kernel CLAUDE.md)
    function textWidth(str, px, bold) {
      var ctx = document.createElement("canvas").getContext("2d");
      ctx.font = (bold ? "bold " : "") + px + "px " + FONT;
      return ctx.measureText(str).width;
    }

    // One piece of text at (x, y), w wide, its glyphs starting at x. o: { pt (points, 9 is 12 px), color, bold, italic, oneLine, lineH, gap, align }.
    // -> the y below it, with the gap.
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
        if (inner) { inner.style.whiteSpace = "nowrap"; inner.style.overflow = "hidden"; }
      }
      o.morph = t;
      return y + lines * lineH + (o.gap === undefined ? 0 : o.gap);
    }

    // The words as the shell will keep them: CRLF as a line break, the ends trimmed (keo-cxwrite.js aboutWords does the same, and says the sentence for what is too long)
    function normal(s) { return String(s || "").replace(/\r\n?/g, "\n").replace(/^\s+|\s+$/g, ""); }
    function lineCount(s) { return s === "" ? 0 : s.split("\n").length; }

    // The window itself: a classic Window like ClusterSettingsDialog, in the pink of the hosted constellation settings window.
    lively.BuildSpec("lively.identity.ConstellationAboutWindow", {
      _BorderRadius: 14,
      _Extent: lively.pt(546, 420),
      _Fill: Color.rgb(251, 86, 213),   // a BuildSpec is rebuilt from its own text: it takes no module variable
      _ZIndex: 1000,   // above every other morph (see LoginDialog)
      className: "lively.morphic.Window",
      contentOffset: lively.pt(3, 22),
      draggingEnabled: true,
      droppingEnabled: false,
      layout: { adjustForNewBounds: true },
      name: "IdentityConstellationAboutDialog",
      titleBar: "Constellation settings",
      submorphs: [
        {
          _BorderColor: Color.rgb(95, 94, 95),
          _BorderRadius: 11,
          _BorderWidth: 1,
          _Extent: lively.pt(540, 392),
          _Fill: Color.rgb(243, 243, 243),
          _Position: lively.pt(3, 22),
          className: "lively.morphic.Box",
          layout: { adjustForNewBounds: true, resizeHeight: true, resizeWidth: true },
          name: "constellationAboutContent",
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

    Object.subclass("lively.identity.ConstellationAboutController",
      {
        initialize: function (o) {
          this._o = o || {};
          this._was = normal(o && o.text);       // what the constellation says now: Save with these words has nothing to send
          this._text = this._was;                // what is in the box
          this._field = null;
          this._counter = null;
          this._busy = false;
          this._note = "";
          this._noteMorph = null;
          this._win = null;
          this._focus = true;
        },

        open: function () {
          var win = this._win = lively.BuildSpec("lively.identity.ConstellationAboutWindow").createMorph();
          win._constellationAbout = this;
          win.openInWorldCenter();
          win.setTitle("Constellation settings \u2014 " + (this._o.name || ""));
          this._render();
        },

        close: function () { if (this._win && this._win.world()) this._win.remove(); },

        _content: function () { return this._win && this._win.get("constellationAboutContent"); },

        // What is typed in the box now (the content is drawn again after a sentence from the shell, and the box with it)
        _readField: function () {
          if (this._field && this._field.owner) this._text = this._field.textString || "";
        },

        // The counter at the right of the label: characters of the words as they will be kept, and it turns amber when they are too many or too long
        _paintCounter: function () {
          if (!this._counter) return;
          var n = normal(this._text), over = n.length > MAX_CHARS || lineCount(n) > MAX_LINES;
          this._counter.textString = n.length + " / " + MAX_CHARS;
          this._counter.applyStyle({ textColor: over ? WARN_INK : SOFT });
        },

        // A tab: a pill 124 wide, filled green (the only one, so it is the one shown)
        _tabPill: function (content, x, y, label, key) {
          var b = noDrag(new lively.morphic.Box(lively.rect(x, y, TAB_W, PILL_H)));
          b.setFill(GREEN);
          b.applyStyle({ borderWidth: 0, borderRadius: PILL_H / 2 });
          var t = new lively.morphic.Text(lively.rect(0, 5, TAB_W, 18), label);
          t.applyStyle({ allowInput: false, selectable: false, fontFamily: FONT, fontSize: 9, fontWeight: "bold", align: "center",
            textColor: Color.white, fill: Color.rgba(0, 0, 0, 0), borderWidth: 0 });
          t.eventsAreIgnored = true;
          noDrag(t);
          b.addMorph(t);
          content.addMorph(b);
          var node = b.renderContext().shapeNode;
          node.style.background = GREEN_CSS;
          node.setAttribute("data-about", "tab-" + key);
          node.setAttribute("role", "tab");
          node.setAttribute("aria-selected", "true");
          node.setAttribute("aria-label", label);
          return b;
        },

        // A round button: white with an inset grey ring, or (primary) green with white words, or (disabled) a flat grey that takes no press.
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

        // The Description label with its counter, the box with its words (several lines, Enter makes a new line) and what the box takes. -> the y below.
        _drawDescription: function (content, y) {
          var self = this;
          text(content, "Description", PAD, y, INNER_W - 100, { bold: true, oneLine: true });
          var cm = new lively.morphic.Text(lively.rect(PAD + INNER_W - 104, y, 108, 18), "");
          cm.applyStyle({ allowInput: false, selectable: false, fontFamily: FONT, fontSize: 7.875, textColor: SOFT, align: "right", fill: Color.rgba(0, 0, 0, 0), borderWidth: 0 });
          cm.eventsAreIgnored = true;
          noDrag(cm);
          content.addMorph(cm);
          cm.renderContext().shapeNode.setAttribute("data-about", "counter");
          this._counter = cm;
          y += 22;
          var nb = noDrag(new lively.morphic.Box(lively.rect(PAD, y, INNER_W, FIELD_H)));
          nb.setFill(Color.white);
          nb.applyStyle({ borderWidth: 0, borderRadius: 10 });
          content.addMorph(nb);
          nb.renderContext().shapeNode.style.boxShadow = "inset 0 0 0 1px #cbcbcb";
          var field = new lively.morphic.Text(lively.rect(12, 8, INNER_W - 24, FIELD_H - 16), this._text);
          field.applyStyle({ allowInput: true, fixedWidth: true, fixedHeight: true, fontFamily: FONT, fontSize: 9, textColor: DARK, fill: null, borderWidth: 0, clipMode: "auto" });
          var superKeyDown = field.onKeyDown;
          field.onKeyDown = function (evt) {
            if (evt.isCommandKey && evt.isCommandKey() && (evt.getKeyChar() || "").toLowerCase() === "a") field.charsTyped = "";
            var result = superKeyDown.call(this, evt);
            // every key is an edit, so the sentence about the last try goes
            if (self._noteMorph) { self._noteMorph.remove(); self._noteMorph = null; self._note = ""; self._fit(); }
            self._afterEdit(field);
            return result;
          };
          nb.addMorph(field);
          var fnode = field.renderContext().shapeNode, nbNode = nb.renderContext().shapeNode;
          fnode.setAttribute("data-about", "text");
          fnode.setAttribute("aria-label", "Description");
          // the browser's own outline would be drawn square inside the round box: the box's own border goes green instead (the same 1 px, so nothing moves)
          fnode.style.outline = "none";
          // (the node that really takes the focus is the editable one inside the text morph, and the browser draws its own square outline round it: that goes too)
          fnode.addEventListener("focusin", function (e) { nbNode.style.boxShadow = "inset 0 0 0 1px " + GREEN_CSS; if (e.target && e.target.style) e.target.style.outline = "none"; });
          fnode.addEventListener("focusout", function () { nbNode.style.boxShadow = "inset 0 0 0 1px #cbcbcb"; });
          // a paste, a cut or a drop changes the words with no key of ours
          fnode.addEventListener("input", function () { self._afterEdit(field); });
          this._field = field;
          this._paintCounter();
          y += FIELD_H + 6;
          return text(content, "Up to " + MAX_CHARS + " characters and " + MAX_LINES + " lines. It is shown in the constellation's info panel. Leave it empty to take the description away.",
            PAD, y, INNER_W, { pt: 7.875, color: SOFT, lineH: 14, gap: ROW_GAP });
        },

        // The typed character is in the model a moment after its key, so the words are read again a frame later
        _afterEdit: function (field) {
          var self = this;
          setTimeout(function () { if (self._field !== field || !field.owner) return; self._text = field.textString || ""; self._paintCounter(); }, 16);
        },

        // The whole content is drawn again after a sentence from the shell; the window is sized to it.
        _render: function () {
          var self = this, content = this._content();
          if (!content) return;
          this._readField();
          content.removeAllMorphs();
          this._field = null;
          this._counter = null;
          this._noteMorph = null;
          content.addStyleClassName("constellation-about-dialog");
          var y = PAD;

          this._tabPill(content, PAD, y, "About", "about");
          y += PILL_H + ROW_GAP;

          y = this._drawDescription(content, y);

          // that it is sealed, in a soft blue box; in a constellation that is not private, that it is public, in a soft amber one
          var isPublic = this._o.isPrivate === false;
          var sealWords = isPublic ? "Public. Anybody who can reach this host can read this, and it cannot be taken back: an older version stays in the log."
            : "Sealed. Only people in this constellation can read this. The host sees that something changed, not what.";
          var sl = Math.max(1, Math.ceil(textWidth(sealWords, 12, false) * 1.06 / (INNER_W - 32)));
          var sh = sl * 18 + 16;
          var seal = noDrag(new lively.morphic.Box(lively.rect(PAD, y, INNER_W, sh)));
          seal.setFill(isPublic ? Color.rgb(255, 244, 222) : Color.rgb(238, 245, 255));
          seal.applyStyle({ borderWidth: 0, borderRadius: 10 });
          content.addMorph(seal);
          seal.renderContext().shapeNode.style.boxShadow = "inset 0 0 0 1px " + (isPublic ? "#f0dcae" : "#c9dcf7");
          seal.renderContext().shapeNode.setAttribute("data-about", "seal");
          text(seal, sealWords, 16, 8, INNER_W - 32, { color: isPublic ? WARN_INK : SEAL_INK });
          y += sh + ROW_GAP;

          // what the shell (or this window) said, in a soft amber box
          if (this._note) {
            var lines = Math.max(1, Math.ceil(textWidth(this._note, 12, false) * 1.06 / (INNER_W - 32)));
            var nh = lines * 18 + 16;
            var nbx = noDrag(new lively.morphic.Box(lively.rect(PAD, y, INNER_W, nh)));
            nbx.setFill(Color.rgb(255, 244, 222));
            nbx.applyStyle({ borderWidth: 0, borderRadius: 10 });
            content.addMorph(nbx);
            text(nbx, this._note, 16, 8, INNER_W - 32, { color: WARN_INK });
            nbx.renderContext().shapeNode.setAttribute("data-about", "note");
            nbx.renderContext().shapeNode.setAttribute("role", "alert");
            this._noteMorph = nbx;
            y += nh + ROW_GAP;
          }

          // Footer: a line, what will happen, and the two buttons
          var rule = noDrag(new lively.morphic.Box(lively.rect(PAD, y, INNER_W, 1)));
          rule.setFill(Color.rgb(222, 222, 222));
          rule.applyStyle({ borderWidth: 0 });
          rule.eventsAreIgnored = true;
          content.addMorph(rule);
          y += 13;
          var save = this._button(this._busy ? "Saving\u2026" : "Save", function () { self._save(); }, true, this._busy);
          var cancel = this._button("Cancel", function () { self.close(); }, false, false);
          var sw = save.getExtent().x, cw = cancel.getExtent().x, btnsW = sw + cw + 8;
          save.setPosition(lively.pt(BODY_W - PAD - sw, y));
          content.addMorph(save);
          this._finishButton(save, true, this._busy);
          save.renderContext().shapeNode.setAttribute("data-about", "save");
          cancel.setPosition(lively.pt(BODY_W - PAD - sw - 8 - cw, y));
          content.addMorph(cancel);
          this._finishButton(cancel, false, false);
          cancel.renderContext().shapeNode.setAttribute("data-about", "cancel");
          text(content, "You will be asked once before anything is sent.", PAD, y + 1, BODY_W - PAD * 2 - btnsW - 12, { pt: 7.875, italic: true, color: SOFT, lineH: 14 });
          y += BTN_H + PAD - 2;

          this._height = y;
          this._fit();
          // the first time the caret goes into the box (at its end); after a sentence from the shell the box gets it back (the redraw took it)
          if (this._field && (this._focus || this._refocus)) {
            this._focus = false; this._refocus = false; this._field.focus();
            var n = String(this._field.textString || "").length;
            try { this._field.setSelectionRange(n, n); } catch (e) { /* a box that cannot take a range keeps the caret where focus put it */ }
          }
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

        // Send the words; the shell asks the person first and sends one signed, sealed event. The window closes on success and `onSaved` is told, so the lounge reads again;
        // whatever the shell says about a refusal is shown in the box above the buttons, and the words stay as they were typed.
        _save: function () {
          var self = this, o = this._o;
          if (this._busy) return;
          this._readField();
          var words = normal(this._text);
          if (words === this._was) {
            this._note = this._was ? "Nothing has changed: these are the words it says about itself now." : "Nothing to save: it says nothing about itself now.";
            this._refocus = true;
            return this._render();
          }
          this._busy = true;
          this._note = "";
          this._render();
          lively.identity.localIdentity.cxAboutSet(o.address, this._text, function (err, r) {
            self._busy = false;
            if (err || !r) {
              self._note = (err && err.message) || "It was not changed.";
              self._refocus = true;
              if (self._win && self._win.world()) self._render();      // closed meanwhile: the sentence is not wanted anywhere
              return;
            }
            self.close();
            if (typeof o.onSaved === "function") o.onSaved(r);
          });
        },
      });

    lively.identity.ConstellationAboutDialog = {
      open: function (o) {
        var open = $world.submorphs.filter(function (m) { return m.name === "IdentityConstellationAboutDialog"; })[0];
        if (open) {
          if (open._constellationAbout && open._constellationAbout._o.address === o.address) return open.comeForward();
          open.remove();
        }
        new lively.identity.ConstellationAboutController(o).open();
      },
    };
  });
