/**
 * lively.identity.PostcardStudio
 *
 * The Studio: where a postcard is made. On the left the card itself on its desk, front or back, with a small bar under it for whatever is selected on it; on the right a sheet with
 * five tabs: Collage (the layout, the spacing, the photos), Theme (the title, the paper, the border), Stickers (the person's own, and keo's), Stamp (the stamp, the postmark) and Send
 * (who it goes to, where it comes from, the note).
 *
 * It is one view of the postcards page (PostcardsPage.js), which owns what is being made and keeps it: `page.draft` (the card, in the shape shell/keo-studio.js keeps), page.pictures,
 * page.stamps and page.limits. This file changes the draft and calls page.changed(), which saves it a moment later. Nothing is sent from here yet: the Send tab says so.
 *
 * ONE CARD, IN THE ORDER IT IS DRAWN: draft.photos and draft.stickers lie in their lists from the bottom to the top, so "bring forward" moves a thing to the end of its list, and what is
 * selected is known by its place in the list. In a layout with frames the photos' order is the order of the frames.
 *
 * DRAGGING. Things on the card, and the photos and stickers in the sheet, are dragged with pointer events listened for on the document: the kernel's own handlers keep the browser's
 * drag and drop, and its pointer events on a nested element, from reaching this DOM. Whatever can be dragged can also be pressed: a press puts a sticker or a photo on the card, and the
 * arrow keys move what is selected.
 *
 * PICTURES. A photo is drawn again, smaller, as soon as it is chosen, and only that copy is kept: what a camera writes into a file (where it was taken, when) never gets further than
 * this window. A sticker of one's own is cut from a picture in a small step of its own. Both are checked again by the shell before they are kept.
 *
 * Everything a person wrote is put in with textContent or as a field's value, never as markup.
 */

module("lively.identity.PostcardStudio")
  .requires("lively.identity.PostcardArt", "lively.identity.PlaceNames")
  .toRun(function () {

    var art = lively.identity.postcardArt, el = art.el, icon = art.icon;

    var TABS = [{ id: "collage", name: "Collage" }, { id: "theme", name: "Theme" }, { id: "stickers", name: "Stickers" }, { id: "stamp", name: "Stamp" }, { id: "send", name: "Send" }];
    var GROUPS = ["All", "Postal", "Travel", "Botanical", "Daily"];
    var SHAPES = [{ id: "whole", name: "As it is" }, { id: "rounded", name: "Soft corners" }, { id: "round", name: "Round" }];
    var OWN_EDGE = 256, PHOTO_SHORT = 1200;                 // points: a sticker's longer edge, and what a photo's shorter edge is made at most
    // where the things lie that a scrapbook begins with
    var ANCHORS = [
      { x: 29, y: 46, width: 42, rotation: -5, print: "polaroid" }, { x: 66, y: 37, width: 38, rotation: 5, print: "taped" }, { x: 64, y: 69, width: 33, rotation: -4, print: "polaroid" },
      { x: 31, y: 68, width: 30, rotation: 6, print: "clean" }, { x: 48, y: 30, width: 31, rotation: -2, print: "taped" }, { x: 50, y: 55, width: 34, rotation: 3, print: "polaroid" },
    ];
    // how far a thing may be moved, turned and sized: the card format's own ranges (shell/keo-postcard.js PHOTO_AT and STICKER_AT)
    var RANGE = {
      photo: { x: [12, 88], y: [14, 86], scale: [0.5, 1.8], turnBy: 6, growBy: 0.12, lift: 1.06 },
      sticker: { x: [6, 94], y: [8, 92], scale: [0.55, 2.1], turnBy: 15, growBy: 0.15, lift: 1.12 },
    };
    var WRITE_TO = /^[a-z0-9][a-z0-9-]*@[a-z0-9][a-z0-9.:-]*$/i;

    // ─── the card's own rules ───────────────────────────────────────────────────

    function within(v, r) { return Math.min(r[1], Math.max(r[0], v)); }
    function round(v, n) { return Number(v.toFixed(n)); }
    // Changes a thing's place, turn or size, kept inside what the card allows
    function move(kind, t, by) {
      var r = RANGE[kind];
      if (by.x !== undefined) t.x = round(within(by.x, r.x), 1);
      if (by.y !== undefined) t.y = round(within(by.y, r.y), 1);
      if (by.scale !== undefined) t.scale = round(within(by.scale, r.scale), 2);
      if (by.rotation !== undefined) t.rotation = Math.round(((((by.rotation + 180) % 360) + 360) % 360) - 180);
    }
    function photo(what, at) {
      var p = { caption: "", x: 50, y: 50, width: 40, scale: 1, rotation: 0, print: "clean" };
      if (what.own) p.own = what.own; else p.art = what.art;
      Object.keys(at || {}).forEach(function (k) { p[k] = at[k]; });
      return p;
    }
    function same(a, b) { return a.own ? a.own === b.own : !b.own && a.art === b.art; }
    // What goes into a frame nobody has chosen for: the person's own photos that are not on the card yet, then the patterns in turn
    function next(used, mine) {
      var left = mine.filter(function (id) { return !used.some(function (u) { return u.own === id; }); });
      if (left.length) return { own: left[0] };
      var patterns = used.filter(function (u) { return u.art; }).length;
      return { art: art.PATTERNS[patterns % art.PATTERNS.length].id };
    }
    // The photos as they lie after the layout changed. `frames`: how many the new one has; 0 for a scrapbook.
    function arrange(photos, frames, mine) {
      var out = [], n = frames || Math.max(2, photos.length), i, p, a;
      for (i = 0; i < n; i++) {
        p = photos[i] ? Object.assign({}, photos[i]) : photo(next(out, mine));
        a = ANCHORS[i % ANCHORS.length];
        if (!frames && p.x === 50 && p.y === 50) Object.assign(p, a);       // it has never lain anywhere: it lay in a frame
        out.push(p);
      }
      return out;
    }
    var FRAMES_IN = { single: 1, "split-2": 2, "stack-2": 2, "trio-left": 3, "trio-right": 3, "strip-3": 3, quad: 4, scrapbook: 0 };

    // ─── pictures ───────────────────────────────────────────────────────────────

    function canvas(w, h) {
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
      return { c: c, g: c.getContext("2d", { willReadFrequently: true }) };
    }
    function blobOf(c, quality) { return new Promise(function (done, fail) { c.toBlob(function (b) { if (b) done(b); else fail(new Error("no picture")); }, "image/webp", quality); }); }
    // The canvas as a file of at most `most` bytes: first written more coarsely, then made smaller
    async function squeeze(c, most, quality) {
      for (;;) {
        for (var q = quality; q > 0.3; q -= 0.12) { var b = await blobOf(c, q); if (b.size <= most) return b; }
        var s = canvas(c.width * 0.8, c.height * 0.8);
        s.g.drawImage(c, 0, 0, s.c.width, s.c.height);
        c = s.c;
      }
    }
    // A chosen file as a photo to keep: upright, smaller, and nothing in it but the picture
    async function photoFrom(file, limits) {
      var im = await createImageBitmap(file, { imageOrientation: "from-image" });
      var k = Math.min(1, PHOTO_SHORT / Math.min(im.width, im.height), limits.photoKept / Math.max(im.width, im.height));
      var o = canvas(im.width * k, im.height * k);
      o.g.fillStyle = "#fff";                                                 // see-through parts are paper on a photo
      o.g.fillRect(0, 0, o.c.width, o.c.height);
      o.g.imageSmoothingQuality = "high";
      o.g.drawImage(im, 0, 0, o.c.width, o.c.height);
      im.close();
      return squeeze(o.c, limits.photoBytes, 0.88);
    }
    // The picture without its empty margin, and whether any of it is see-through. null: there is nothing in it.
    async function trimmed(file) {
      var im = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, 1024 / Math.max(im.width, im.height)), o = canvas(im.width * k, im.height * k);
      o.g.drawImage(im, 0, 0, o.c.width, o.c.height);
      im.close();
      var W = o.c.width, H = o.c.height, d = o.g.getImageData(0, 0, W, H).data, l = W, t = H, r = -1, b = -1, clear = false;
      for (var y = 0, i = 3; y < H; y++) for (var x = 0; x < W; x++, i += 4) {
        if (d[i] < 250) clear = true;
        if (d[i] > 8) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
      }
      if (r < 0) return null;
      var p = canvas(r - l + 1, b - t + 1);
      p.g.drawImage(o.c, -l, -t);
      return { pic: p.c, clear: clear };
    }
    // The sticker cut from it, as a canvas
    function cutSticker(img, shape, edge) {
      var pad = edge ? 11 : 0, side = Math.min(img.width, img.height), sw = shape === "round" ? side : img.width, sh = shape === "round" ? side : img.height;
      var k = (OWN_EDGE - 2 * pad) / Math.max(sw, sh), cut = canvas(sw * k, sh * k), w = cut.c.width, h = cut.c.height;
      if (shape !== "whole") { cut.g.beginPath(); cut.g.roundRect(0, 0, w, h, shape === "round" ? w / 2 : Math.min(w, h) * 0.16); cut.g.clip(); }
      cut.g.imageSmoothingQuality = "high";
      cut.g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
      var out = canvas(w + 2 * pad, h + 2 * pad);
      if (edge) {
        // its own outline in white, laid down all around it
        var white = canvas(w, h);
        white.g.drawImage(cut.c, 0, 0); white.g.globalCompositeOperation = "source-in"; white.g.fillStyle = "#fff"; white.g.fillRect(0, 0, w, h);
        for (var a = 0; a < 32; a++) out.g.drawImage(white.c, pad + Math.cos(a / 16 * Math.PI) * (pad - 1), pad + Math.sin(a / 16 * Math.PI) * (pad - 1));
      }
      out.g.drawImage(cut.c, pad, pad);
      return out.c;
    }

    // ─── the Studio ─────────────────────────────────────────────────────────────

    function Studio(page) {
      this.page = page;
      this.tab = "collage";
      this.over = false;            // the card shows its back
      this.sel = null;              // { kind: "photo" | "sticker", i }: what the bar under the card is for
      this.frame = 0;               // the frame a pressed photo goes into
      this.group = "All";
      this.missing = null;          // what the Send tab says is missing, once the person has asked
      this.notes = { photo: "", sticker: "", card: "" };
      this.making = null;           // { pic, shape, edge, url, seq } while a sticker of the person's is being cut
      this.fresh = null;            // { kind, i } of a thing just put on, for its small entrance
      this.asking = false;          // whether to begin a new card
      this.drag = null;
      this.closed = false;
      this.build();
    }

    Studio.prototype = {
      constructor: Studio,

      // ─── its parts ────────────────────────────────────────────────────────────

      build: function () {
        var self = this;
        this.node = el("section", "kps", null, { "aria-label": "Studio" });
        var head = el("div", "kpp-head"), names = el("div", "kpp-names");
        names.appendChild(el("h1", null, "Studio"));
        this.count = names.appendChild(el("span", "kpp-count"));
        head.appendChild(names);
        this.sides = art.tabs([{ id: "front", name: "Front Canvas" }, { id: "back", name: "Back Message" }], { cls: "kpp-seg", label: "Side of the card", pick: function (id) { self.turn(id === "back"); } });
        head.appendChild(this.sides.node);
        this.node.appendChild(head);

        var bench = el("div", "kps-bench"), left = el("div", "kps-left"), sheet = el("aside", "kpp-sheet", null, { "aria-label": "Studio tools" });
        this.desk = left.appendChild(el("div", "kps-desk", null, { "data-pc": "desk" }));
        this.card = art.sheet(el("div"), el("div"), false);
        this.desk.appendChild(this.card.node);
        this.bar = left.appendChild(el("div", "kps-bar"));
        this.said = left.appendChild(el("div", "kpp-hidden", null, { "aria-live": "polite" }));
        this.tabs = art.tabs(TABS, { cls: "kps-tabs", label: "Studio tools", pick: function (id) { self.show(id); } });
        sheet.appendChild(this.tabs.node);
        this.panel = sheet.appendChild(el("div", "kps-panel", null, { "data-pc": "panel" }));
        this.foot = sheet.appendChild(el("div", "kps-foot"));
        bench.appendChild(left); bench.appendChild(sheet);
        this.node.appendChild(bench);

        this.desk.addEventListener("pointerdown", function (e) { self.press(e); });
        this.desk.addEventListener("click", function (e) {
          var f = e.target.closest("[data-frame]"), t = e.target.closest("[data-sticker], [data-print]");
          if (f) { self.sel = null; self.frame = Number(f.getAttribute("data-frame")); if (self.tab !== "collage") self.show("collage"); else self.drawAll(); self.focusCard(); }
          else if (t && e.detail === 0) self.select(self.known(t));          // Enter on a thing reached with the keyboard
        });
        this._keys = function (e) { self.key(e); };
        document.addEventListener("keydown", this._keys, true);
      },

      // Another part of the page is shown: nothing of this may stay on the document
      close: function () {
        this.closed = true;
        if (this.drag) this.drag.end(true);
        document.removeEventListener("keydown", this._keys, true);
        this.stopMaking();
      },

      // ─── what it shows ────────────────────────────────────────────────────────

      // Opens a tab. The stamp and the address are on the back of the card, so those two turn it over.
      show: function (tab) {
        this.tab = tab;
        this.asking = false;
        if (tab !== "stickers") this.stopMaking();
        this.turn(tab === "stamp" || tab === "send");
        if (tab === "send") this.page.readPlaces();
        this.drawAll();
      },
      turn: function (over) {
        if (this.over !== over) this.sel = null;
        this.over = over;
        this.card.turn(over);
        this.sides.set(over ? "back" : "front");
        this.drawFront();
        this.drawBar();
      },
      drawAll: function () {
        this.tabs.set(this.tab);
        this.sides.set(this.over ? "back" : "front");
        this.drawFront(); this.drawBack(); this.drawBar(); this.drawPanel(); this.drawFoot(); this.drawCount();
      },
      drawCount: function () {
        var d = this.page.draft;
        this.count.textContent = many(d.photos.length, "photo") + " · " + many(d.stickers.length, "sticker");
      },
      src: function (id) { var p = this.page.pictures[id]; return p ? p.url : null; },
      drawFront: function () {
        var d = this.page.draft, self = this, face = art.front(d, { edit: !this.over, src: function (id) { return self.src(id); } }), n;
        if (d.photos.length <= this.frame) this.frame = 0;
        if (this.sel) { n = this.nodeOf(face, this.sel); if (n) n.classList.add("on"); else this.sel = null; }
        if (!this.over && d.layout !== "scrapbook" && !this.sel) { n = face.querySelector('[data-frame="' + this.frame + '"]'); n.classList.add("on"); n.setAttribute("aria-pressed", "true"); }
        if (this.fresh) { n = this.fresh.kind === "layout" ? face.querySelector(".kpc-sheet") : this.nodeOf(face, this.fresh); if (n) n.classList.add(this.fresh.kind === "layout" ? "kpc-snap" : "kpc-new"); this.fresh = null; }
        this.card.setFront(face);
      },
      drawBack: function () {
        var self = this, p = this.page, face = art.back(p.draft, { from: p.from, date: art.dateWords(new Date()), edit: true, maxNote: p.limits.message });
        face.querySelector('[data-pc="note"]').addEventListener("input", function (e) {
          p.draft.message = e.target.value;
          var other = self.panel.querySelector('[data-pc="message"]');
          if (other) other.value = e.target.value;
          self.found("message");
          p.changed();
        });
        this.card.setBack(face);
      },
      // The card was changed in one of the ways that alter only how it looks
      edited: function (what) {
        this.page.changed();
        if (what !== "back") this.drawFront();
        if (what !== "front") this.drawBack();
        this.drawBar(); this.drawCount();
      },

      // ─── on the card: selecting, moving, the keys ─────────────────────────────

      list: function (kind) { return kind === "sticker" ? this.page.draft.stickers : this.page.draft.photos; },
      nodeOf: function (root, s) { return root.querySelector((s.kind === "sticker" ? '[data-sticker="' : '[data-print="') + s.i + '"]'); },
      known: function (n) { return n.hasAttribute("data-sticker") ? { kind: "sticker", i: Number(n.getAttribute("data-sticker")) } : { kind: "photo", i: Number(n.getAttribute("data-print")) }; },
      focusCard: function () {
        var n = this.sel ? this.nodeOf(this.desk, this.sel) : this.desk.querySelector('[data-frame="' + this.frame + '"], [data-print]');
        if (n) n.focus({ preventScroll: true });
      },
      select: function (s) { this.sel = s; this.drawFront(); this.drawBar(); this.focusCard(); },

      press: function (e) {
        if (this.over || e.button !== 0 || this.drag) return;
        var n = e.target.closest("[data-sticker], [data-print]"), self = this;
        if (!n) { if (this.sel && !e.target.closest("[data-frame]")) this.select(null); return; }
        e.preventDefault();
        var s = this.known(n), t = this.list(s.kind)[s.i], box = this.desk.querySelector(".kpc-face").getBoundingClientRect(), x0 = t.x, y0 = t.y, moved = false;
        this.select(s);
        var node = this.nodeOf(this.desk, s);
        this.follow(e, function (ev) {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
          moved = true;
          node.classList.add("lifted");
          move(s.kind, t, { x: x0 + (ev.clientX - e.clientX) / box.width * 100, y: y0 + (ev.clientY - e.clientY) / box.height * 100 });
          art.place(node, t, RANGE[s.kind].lift);
          self.drawWhere();
        }, function () { if (moved) { self.edited("front"); self.focusCard(); } });
      },
      // Follows one pointer from where it was pressed until it is let go of. onEnd(event or null): null when it was taken away.
      follow: function (e, onMove, onEnd) {
        var self = this, id = e.pointerId;
        function moving(ev) {
          if (ev.pointerId !== id) return;
          if (!ev.buttons) return end(true);        // it was let go of outside the window, where nothing is told of it
          ev.preventDefault();
          onMove(ev);
        }
        function up(ev) { if (ev.pointerId === id) end(ev.type === "pointercancel", ev); }
        function end(lost, ev) {
          ["pointermove", "pointerup", "pointercancel"].forEach(function (t) { document.removeEventListener(t, t === "pointermove" ? moving : up, true); });
          self.drag = null;
          onEnd(lost ? null : ev);
        }
        document.addEventListener("pointermove", moving, true);
        document.addEventListener("pointerup", up, true);
        document.addEventListener("pointercancel", up, true);
        this.drag = { end: end };
      },

      key: function (e) {
        var at = document.activeElement, s = this.sel, step = e.shiftKey ? 5 : 1.5, t, by;
        if (!s || this.over || this.drag || !this.desk.contains(at) && !this.bar.contains(at) || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return;
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return this.select(null); }
        if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); return this.takeOff(); }
        by = { ArrowLeft: ["x", -step, "left"], ArrowRight: ["x", step, "right"], ArrowUp: ["y", -step, "up"], ArrowDown: ["y", step, "down"] }[e.key];
        if (!by) return;
        e.preventDefault(); e.stopPropagation();
        t = this.list(s.kind)[s.i];
        var to = {};
        to[by[0]] = t[by[0]] + by[1];
        move(s.kind, t, to);
        art.place(this.nodeOf(this.desk, s), t);
        this.drawWhere();
        this.said.textContent = "Moved " + by[2];
        this.page.changed();
      },

      takeOff: function () {
        var s = this.sel, l = this.list(s.kind);
        if (s.kind === "photo" && l.length < 2) return;       // a card has a photo
        l.splice(s.i, 1);
        this.sel = null;
        this.edited("front");
        this.drawPanel();
        this.focusCard();
      },
      // To the top of its list, or to the bottom
      layer: function (up) {
        var s = this.sel, l = this.list(s.kind), t = l.splice(s.i, 1)[0];
        if (up) l.push(t); else l.unshift(t);
        this.sel = { kind: s.kind, i: up ? l.length - 1 : 0 };
        this.edited("front");
      },

      // ─── the bar under the card ───────────────────────────────────────────────

      drawWhere: function () {
        var n = this.bar.querySelector(".kps-where"), t = this.sel && this.list(this.sel.kind)[this.sel.i];
        if (n && t) n.textContent = "X " + t.x.toFixed(0) + "% · Y " + t.y.toFixed(0) + "% · " + t.rotation + "° · " + t.scale.toFixed(2) + "×";
      },
      drawBar: function () {
        var self = this, s = this.sel, d = this.page.draft, bar = this.bar, had = bar.contains(document.activeElement) && document.activeElement.getAttribute("data-do");
        bar.replaceChildren();
        if (!s) {
          bar.appendChild(el("p", "kps-hint", this.over ? "Write your note on the left side of the card."
            : d.layout === "scrapbook" ? "Press photos to lay them on the card, then drag them where you like."
              : d.photos.length > 1 ? "Press a numbered frame on the card, then pick a photo for it or drop one in." : "Pick a photo for the card, or drop one on it."));
          return;
        }
        var t = this.list(s.kind)[s.i], r = RANGE[s.kind], isPhoto = s.kind === "photo", word = isPhoto ? "photo" : "sticker", dock = el("div", "kps-dock"), row = el("div", "kps-row"), what = el("div", "kps-what"), words = el("div"), tools = el("div", "kps-tools");
        if (!isPhoto) what.appendChild(el("span", "kps-mini")).appendChild(art.sticker(t, t.own ? this.src(t.own) : null));
        words.appendChild(el("div", "kps-name", isPhoto ? (t.own ? "Your photo" : art.find(art.PATTERNS, t.art).name) : t.own ? "Your sticker" : art.find(art.STICKERS, t.art).name));
        words.appendChild(el("div", "kps-where"));
        what.appendChild(words); row.appendChild(what); row.appendChild(tools); dock.appendChild(row);
        function act(glyph, label, fn, cls) {
          var b = el("button", "kps-tool" + (cls ? " " + cls : ""), null, { "aria-label": label, title: label, "data-do": glyph });
          b.appendChild(icon(glyph, 18));
          b.addEventListener("click", fn);
          tools.appendChild(b);
        }
        function change(by) { return function () { move(s.kind, t, by()); self.edited("front"); }; }
        act("rotate_left", "Turn the " + word + " left", change(function () { return { rotation: t.rotation - r.turnBy }; }));
        act("rotate_right", "Turn the " + word + " right", change(function () { return { rotation: t.rotation + r.turnBy }; }));
        act("remove", "Make the " + word + " smaller", change(function () { return { scale: t.scale - r.growBy }; }));
        act("add", "Make the " + word + " larger", change(function () { return { scale: t.scale + r.growBy }; }));
        act("arrow_upward", "Bring the " + word + " to the front", function () { self.layer(true); });
        act("arrow_downward", "Send the " + word + " to the back", function () { self.layer(false); });
        if (!isPhoto) act("library_add", "Add another one like it", function () { self.putSticker(t, t.x + 8, t.y + 8, t); });
        if (!isPhoto || d.photos.length > 1) act("delete", "Take the " + word + " off the card", function () { self.takeOff(); }, "red");

        if (isPhoto) {
          var second = el("div", "kps-row line"), prints = el("div", "kpp-chips");
          art.PRINTS.forEach(function (p) {
            var b = el("button", "kpp-chip" + (t.print === p.id ? " on" : ""), p.name, { "aria-pressed": String(t.print === p.id), "data-do": p.id });
            b.addEventListener("click", function () { t.print = p.id; self.edited("front"); });
            prints.appendChild(b);
          });
          second.appendChild(prints);
          if (t.print === "polaroid") {
            var c = el("input", "kpp-input small", null, { type: "text", placeholder: "Short caption …", "aria-label": "Caption on the print", maxlength: this.page.limits.caption, "data-pc": "caption" });
            c.value = t.caption;
            c.addEventListener("input", function () { t.caption = c.value; self.drawFront(); self.page.changed(); });
            second.appendChild(c);
          }
          dock.appendChild(second);
        }
        bar.appendChild(dock);
        this.drawWhere();
        if (had) { var again = bar.querySelector('[data-do="' + had + '"]'); if (again) again.focus({ preventScroll: true }); }
      },

      // ─── putting things on ────────────────────────────────────────────────────

      // like: a sticker already on the card to take the size and the turn from
      putSticker: function (what, x, y, like) {
        var d = this.page.draft, def = what.own ? { scale: 1, turn: 0 } : art.find(art.STICKERS, what.art), s = { x: 50, y: 50, scale: def.scale, rotation: def.turn };
        if (d.stickers.length >= this.page.limits.stickers) return this.say("sticker", "A card can carry " + this.page.limits.stickers + " stickers. Take one off to add another.");
        if (what.own && !this.roomFor(what.own)) return this.say("sticker", this.fullWords());
        if (what.own) s.own = what.own; else s.art = what.art;
        if (like) { s.scale = like.scale; s.rotation = like.rotation; }
        move("sticker", s, { x: x === undefined ? 24 + (d.stickers.length * 19) % 54 : x, y: y === undefined ? 22 + (d.stickers.length * 15) % 44 : y });
        d.stickers.push(s);
        this.notes.sticker = "";
        this.sel = this.fresh = { kind: "sticker", i: d.stickers.length - 1 };
        this.edited("front");
        this.drawPanel();
      },
      // at: { frame } or { x, y } where it was dropped
      putPhoto: function (what, at) {
        var d = this.page.draft, n = d.photos.length;
        if (d.layout === "scrapbook") {
          if (n >= this.page.limits.scrapbook) return this.say("photo", "A scrapbook holds " + this.page.limits.scrapbook + " photos. Take one off to add another.");
          var p = photo(what, { width: 36, rotation: (n % 2 ? 1 : -1) * (4 + n % 3), print: ["polaroid", "taped", "polaroid", "clean"][n % 4] });
          move("photo", p, at && at.x !== undefined ? at : { x: 30 + (n * 14) % 42, y: 36 + (n * 13) % 34 });
          d.photos.push(p);
          this.sel = this.fresh = { kind: "photo", i: n };
        } else {
          if (at && at.frame !== undefined) this.frame = at.frame;
          var old = d.photos[this.frame];
          d.photos[this.frame] = photo(what, { x: old.x, y: old.y, width: old.width, scale: old.scale, rotation: old.rotation, print: old.print });
          this.sel = null;
          this.fresh = { kind: "layout" };
        }
        this.notes.photo = "";
        this.edited("front");
        this.drawPanel();
      },
      // the person's own stickers that are on the card: a card carries only so many different ones
      ownOn: function () { var on = {}; this.page.draft.stickers.forEach(function (s) { if (s.own) on[s.own] = true; }); return Object.keys(on); },
      roomFor: function (id) { var on = this.ownOn(); return on.indexOf(id) >= 0 || on.length < this.page.limits.ownStickers; },
      fullWords: function () { return "This card already carries " + this.page.limits.ownStickers + " of your own stickers. Take one off the card to use another."; },
      say: function (where, text) { this.notes[where] = text; this.drawPanel(); },

      // A photo or a sticker in the sheet that can be pressed, or dragged onto the card. `show` draws what is under the pointer meanwhile.
      offer: function (button, what, kind, show) {
        var self = this, dragged = false;
        button.addEventListener("click", function (e) { if (dragged && e.detail) return; self.turnFront(); if (kind === "sticker") self.putSticker(what); else self.putPhoto(what); });      // not the click a drag may end with
        button.addEventListener("pointerdown", function (e) {
          dragged = false;
          if (e.button !== 0 || e.pointerType === "touch" || self.drag) return;       // a finger scrolls the sheet; it puts things on with a tap
          var ghost = null, over = null;
          e.preventDefault();
          function mark(n) { if (over === n) return; if (over) over.classList.remove("drop"); over = n; if (n) n.classList.add("drop"); }
          self.follow(e, function (ev) {
            if (!ghost) {
              if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
              dragged = true;
              self.turnFront();
              ghost = el("div", "kps-ghost " + kind);
              ghost.appendChild(show());
              document.body.appendChild(ghost);
            }
            ghost.style.left = ev.clientX + "px";
            ghost.style.top = ev.clientY + "px";
            var under = document.elementFromPoint(ev.clientX, ev.clientY), frame = kind === "photo" && under && under.closest("[data-frame]");
            mark(frame && self.desk.contains(frame) ? frame : self.desk.contains(under) ? self.desk : null);
          }, function (ev) {
            if (!ghost) { button.focus({ preventScroll: true }); return; }
            ghost.remove();
            var to = over, box = self.desk.querySelector(".kpc-face").getBoundingClientRect();
            mark(null);
            if (!ev || !to) return;
            var at = { x: (ev.clientX - box.left) / box.width * 100, y: (ev.clientY - box.top) / box.height * 100 };
            if (kind === "sticker") self.putSticker(what, at.x, at.y);
            else self.putPhoto(what, to.hasAttribute("data-frame") ? { frame: Number(to.getAttribute("data-frame")) } : at);
          });
        });
      },
      turnFront: function () { if (this.over) this.turn(false); },

      // ─── the sheet ────────────────────────────────────────────────────────────

      drawPanel: function () {
        var at = this.panel.contains(document.activeElement) && document.activeElement.getAttribute("data-k"), top = this.panel.scrollTop;
        this.panel.replaceChildren();
        this["draw_" + this.tab](this.panel);
        this.panel.scrollTop = top;
        if (at) { var n = this.panel.querySelector('[data-k="' + at + '"]'); if (n) n.focus({ preventScroll: true }); }
      },
      heading: function (text, right) {
        var h = el("div", "kps-h");
        h.appendChild(el("h2", null, text));
        if (right) h.appendChild(right);
        return h;
      },
      // A row of choices of which one is on. opts: { cls, draw(button, item), k }
      choices: function (items, now, pick, opts) {
        var box = el("div", opts.cls, null, { role: "group", "aria-label": opts.label }), o = opts;
        items.forEach(function (it) {
          var on = it.id === now, b = el("button", o.item + (on ? " on" : ""), null, { "aria-pressed": String(on), "data-k": o.k + it.id });
          if (o.draw) o.draw(b, it); else b.textContent = it.name;
          b.addEventListener("click", function () { pick(it); });
          box.appendChild(b);
        });
        return box;
      },
      // A field of the card's. key: what the draft calls it; opts: { label, k, holder, max, area, after }
      field: function (opts) {
        var self = this, box = el("div", "kps-field"), id = "kps-" + opts.k, n = el(opts.area ? "textarea" : "input", "kpp-input", null, { id: id, placeholder: opts.holder, maxlength: opts.max, type: opts.area ? null : "text", rows: opts.area ? 3 : null, "data-pc": opts.k, autocomplete: "off", spellcheck: opts.plain ? "false" : null });
        box.appendChild(el("label", null, opts.label, { "for": id }));
        n.value = opts.get();
        n.addEventListener("input", function () { opts.set(n.value); self.found(opts.k); self.page.changed(); });
        box.appendChild(n);
        var why = this.missing && this.missing[opts.k];
        if (why) { n.classList.add("bad"); n.setAttribute("aria-invalid", "true"); n.setAttribute("aria-describedby", id + "-why"); box.appendChild(el("p", "kps-why", why, { id: id + "-why", role: "alert" })); }
        return box;
      },
      noteBox: function (where) { return this.notes[where] ? el("p", "kpp-warn", this.notes[where], { role: "alert" }) : null; },

      draw_collage: function (to) {
        var self = this, d = this.page.draft, book = d.layout === "scrapbook", box = to.appendChild(el("div"));
        var right = null;
        if (!book && d.photos.length > 1) {
          right = el("div", "kps-links");
          var swap = el("button", "kps-quiet", null, { title: "Swap the chosen frame with the next one", "data-k": "swap" }), cycle = el("button", "kps-quiet", null, { title: "Move every photo one frame on", "data-k": "cycle" });
          swap.appendChild(icon("swap_horiz", 15)); swap.appendChild(el("span", null, "Swap"));
          cycle.appendChild(icon("shuffle", 15)); cycle.appendChild(el("span", null, "Cycle"));
          swap.addEventListener("click", function () {
            var a = self.frame, b = (a + 1) % d.photos.length, t = d.photos[a];
            d.photos[a] = d.photos[b]; d.photos[b] = t;
            self.frame = b; self.sel = null; self.fresh = { kind: "layout" };
            self.edited("front"); self.drawPanel();
          });
          cycle.addEventListener("click", function () { d.photos.push(d.photos.shift()); self.sel = null; self.fresh = { kind: "layout" }; self.edited("front"); });
          right.appendChild(swap); right.appendChild(cycle);
        }
        box.appendChild(this.heading("Front layout", right));
        box.appendChild(this.choices(art.LAYOUTS, d.layout, function (l) {
          if (l.id === d.layout) return;
          d.photos = arrange(d.photos, FRAMES_IN[l.id], self.page.tray("photo"));
          d.layout = l.id;
          d.gutter = l.id === "single" ? "none" : d.gutter === "none" ? "classic" : d.gutter;
          self.frame = 0;
          self.sel = l.id === "scrapbook" ? { kind: "photo", i: 0 } : null;
          self.fresh = { kind: "layout" };
          self.edited("front"); self.drawPanel();
        }, { cls: "kps-four", item: "kps-layout", k: "l-", label: "Front layout", draw: function (b, l) { b.appendChild(art.drawing(l.svg)); b.appendChild(el("span", null, l.name)); } }));

        if (!book && d.layout !== "single") {
          box = to.appendChild(el("div"));
          box.appendChild(this.heading("Photo spacing"));
          box.appendChild(this.choices(art.GUTTERS, d.gutter, function (g) { d.gutter = g.id; self.edited("front"); self.drawPanel(); }, { cls: "kps-four", item: "kps-word", k: "g-", label: "Photo spacing" }));
        }

        box = to.appendChild(el("div"));
        var file = el("input", "kpp-hidden", null, { type: "file", accept: "image/*", tabindex: "-1", "aria-label": "Choose a photo", "data-pc": "photo-file" }), up = el("button", "kps-link", null, { "data-k": "upload" });
        up.appendChild(icon("upload", 16)); up.appendChild(el("span", null, this.busy === "photo" ? "Adding …" : "Upload"));
        up.disabled = this.busy === "photo";
        up.addEventListener("click", function () { file.click(); });
        file.addEventListener("change", function () { var f = file.files[0]; file.value = ""; if (f) self.addPhoto(f); });
        box.appendChild(this.heading(book ? "Add photos" : d.photos.length > 1 ? "Photo in frame " + (this.frame + 1) : "Photo", up));
        box.appendChild(file);
        var note = this.noteBox("photo");
        if (note) box.appendChild(note);
        var tray = box.appendChild(el("div", "kps-four")), now = book ? null : d.photos[this.frame];
        function tile(what, label, inside) {
          var on = now && same(now, what), b = el("button", "kps-photo" + (on ? " on" : ""), null, { "aria-label": label, title: what.own ? null : label, "aria-pressed": now ? String(!!on) : null, "data-k": "p-" + (what.own || what.art), "data-photo": what.own || what.art });
          b.appendChild(inside());
          self.offer(b, what, "photo", inside);
          return b;
        }
        this.page.tray("photo").forEach(function (id, i) {
          var cell = tray.appendChild(el("div", "kps-cell"));
          cell.appendChild(tile({ own: id }, "Use your photo " + (i + 1), function () { return art.picture(self.src(id)); }));
          cell.appendChild(self.awayButton(id, "photo " + (i + 1), "photo"));
        });
        art.PATTERNS.forEach(function (p) {
          tray.appendChild(tile({ art: p.id }, "Use the pattern " + p.name, function () { var n = el("span", "kps-pattern", p.name.split(" ")[0]); n.style.backgroundColor = p.bg; n.style.color = p.fg; return n; }));
        });
        box.appendChild(el("p", "kps-small", "Your photos are made smaller when you add them, and where they were taken is removed from them."));
      },
      awayButton: function (id, name, role) {
        var self = this, x = el("button", "kps-away", null, { "aria-label": "Take your " + name + " away", title: "Take away. If it is on the card, it stays there." });
        x.appendChild(icon("close", 15));
        x.addEventListener("click", function () {
          self.page.takeAway(id, function (err) { self.notes[role] = err ? "It could not be taken away: " + (err.message || err) : ""; self.drawPanel(); self.drawFront(); });
        });
        return x;
      },
      addPhoto: function (file) {
        var self = this, page = this.page;
        this.busy = "photo"; this.notes.photo = ""; this.drawPanel();
        function done(why) { self.busy = null; self.notes.photo = why || ""; if (!self.closed) self.drawPanel(); }
        photoFrom(file, page.limits).then(function (blob) {
          page.add("photo", blob, function (err, id) {
            if (err) return done(err.message || String(err));
            done();
            if (self.closed) return;
            if (self.tab === "collage") { self.turnFront(); self.putPhoto({ own: id }); }
          });
        }, function () { done("That file can’t be read as a picture here. Choose a JPEG, PNG or WebP."); });
      },

      draw_theme: function (to) {
        var self = this, d = this.page.draft, box;
        to.appendChild(this.field({ k: "title", label: "Title on the front", holder: "A few words printed on the front", max: this.page.limits.title, get: function () { return d.title; }, set: function (v) { d.title = v; self.drawFront(); } }));
        box = to.appendChild(el("div"));
        box.appendChild(this.heading("Paper"));
        box.appendChild(this.choices(art.THEMES, d.theme, function (t) { d.theme = t.id; d.frame = t.frame; d.ink = t.mark; self.edited(); self.drawPanel(); }, { cls: "kps-two", item: "kps-paper", k: "t-", label: "Paper",
          draw: function (b, t) { var s = el("span", "kps-swatch"); s.style.background = "linear-gradient(135deg, " + t.swatch[0] + " 50%, " + t.swatch[1] + " 50%)"; b.appendChild(s); b.appendChild(el("span", null, t.name)); } }));
        box = to.appendChild(el("div"));
        box.appendChild(this.heading("Border"));
        box.appendChild(this.choices(art.FRAMES, d.frame, function (f) { d.frame = f.id; self.edited("front"); self.drawPanel(); }, { cls: "kps-two", item: "kps-word tall", k: "f-", label: "Border" }));
      },

      draw_stickers: function (to) {
        var self = this, d = this.page.draft;
        this.drawOwn(to.appendChild(el("div")));
        var box = to.appendChild(el("div", "kps-line"));
        box.appendChild(this.choices(GROUPS.map(function (g) { return { id: g, name: g }; }), this.group, function (g) { self.group = g.id; self.drawPanel(); }, { cls: "kpp-chips", item: "kpp-chip", k: "c-", label: "Kind of sticker" }));
        var grid = box.appendChild(el("div", "kps-four"));
        art.STICKERS.forEach(function (s) {
          if (self.group !== "All" && s.group !== self.group) return;
          var b = el("button", "kps-stick", null, { "aria-label": "Add the sticker " + s.name, title: s.name, "data-k": "s-" + s.id, "data-art": s.id });
          b.appendChild(art.sticker({ art: s.id }));
          b.appendChild(el("span", null, s.name.split(" ")[0]));
          self.offer(b, { art: s.id }, "sticker", function () { return art.sticker({ art: s.id }); });
          grid.appendChild(b);
        });
        if (d.stickers.length) {
          var row = to.appendChild(el("div", "kps-line kps-between")), clear = el("button", "kps-link red", "Clear stickers", { "data-k": "clear" });
          row.appendChild(el("span", null, d.stickers.length + " on the front"));
          clear.addEventListener("click", function () { d.stickers = []; self.sel = null; self.edited("front"); self.drawPanel(); });
          row.appendChild(clear);
        }
      },

      // ─── the person's own stickers ────────────────────────────────────────────

      drawOwn: function (box) {
        var self = this, page = this.page, mine = page.tray("sticker"), m = this.making;
        box.appendChild(this.heading("Your stickers", el("span", "kps-small", this.ownOn().length + " of " + page.limits.ownStickers + " on this card")));
        if (m) { box.appendChild(this.drawMaking(m)); return; }
        var file = el("input", "kpp-hidden", null, { type: "file", accept: "image/png,image/webp,image/jpeg", tabindex: "-1", "aria-label": "Choose a picture for a sticker", "data-pc": "sticker-file" });
        file.addEventListener("change", function () { var f = file.files[0]; file.value = ""; if (f) self.beginMaking(f); });
        box.appendChild(file);
        var grid = box.appendChild(el("div", "kps-four")), up = grid.appendChild(el("button", "kps-stick up", null, { "data-k": "own-up" }));
        up.appendChild(icon("upload", 20)); up.appendChild(el("span", null, this.busy === "sticker" ? "Adding …" : "Upload"));
        up.disabled = this.busy === "sticker";
        up.addEventListener("click", function () {
          if (mine.length >= page.limits.keepStickers) return self.say("sticker", "You can keep " + page.limits.keepStickers + " stickers of your own. Take one away to add another.");
          file.click();
        });
        mine.forEach(function (id, i) {
          var cell = grid.appendChild(el("div", "kps-cell")), b = el("button", "kps-stick own" + (self.roomFor(id) ? "" : " full"), null, { "aria-label": "Add your sticker " + (i + 1), "data-k": "o-" + id, "data-own": id });
          b.appendChild(art.sticker({ own: id }, self.src(id)));
          self.offer(b, { own: id }, "sticker", function () { return art.sticker({ own: id }, self.src(id)); });
          cell.appendChild(b);
          cell.appendChild(self.awayButton(id, "sticker " + (i + 1), "sticker"));
        });
        var note = this.noteBox("sticker");
        if (note) box.appendChild(note);
        else if (!mine.length) box.appendChild(el("p", "kps-small", "Use any picture of yours. See-through parts stay see-through."));
      },
      beginMaking: function (file) {
        var self = this, no = function () { self.say("sticker", "That file can’t be made into a sticker. Choose a PNG, WebP or JPEG picture."); };
        this.notes.sticker = "";
        trimmed(file).then(function (got) {
          if (!got) return no();
          if (self.tab !== "stickers" || self.closed) return;
          self.stopMaking();
          self.making = { pic: got.pic, shape: got.clear ? "whole" : "rounded", edge: true, blob: null, url: null, seq: 0 };
          self.cut();
        }, no);
      },
      // Draws the sticker as it is now chosen to be, and shows it when it is ready; an answer for an earlier choice is dropped
      cut: function () {
        var self = this, m = this.making, seq = ++m.seq;
        m.blob = null;
        squeeze(cutSticker(m.pic, m.shape, m.edge), this.page.limits.stickerBytes, 0.86).then(function (blob) {
          if (self.making !== m || m.seq !== seq) return;
          if (m.url) URL.revokeObjectURL(m.url);
          m.blob = blob; m.url = URL.createObjectURL(blob);
          self.drawPanel();
        });
      },
      stopMaking: function () { if (this.making && this.making.url) URL.revokeObjectURL(this.making.url); this.making = null; },
      drawMaking: function (m) {
        var self = this, page = this.page, box = el("div", "kps-making"), row = el("div", "kps-makerow"), look = el("div", "kps-checks"), side = el("div");
        if (m.url) look.appendChild(art.picture(m.url)).alt = "Your new sticker";
        row.appendChild(look); row.appendChild(side);
        side.appendChild(this.choices(SHAPES, m.shape, function (s) { m.shape = s.id; self.cut(); self.drawPanel(); }, { cls: "kpp-chips", item: "kpp-chip", k: "m-", label: "Shape of the sticker" }));
        var l = el("label", "kps-tick"), tick = el("input", null, null, { type: "checkbox", "data-k": "m-edge" });
        tick.checked = m.edge;
        tick.addEventListener("change", function () { m.edge = tick.checked; self.cut(); });
        l.appendChild(tick); l.appendChild(el("span", null, "White edge")); side.appendChild(l);
        box.appendChild(row);
        var ends = el("div", "kps-ends"), no = el("button", "kps-quiet strong", "Cancel", { "data-k": "m-no" }), yes = el("button", "kpp-pill", "Add sticker", { "data-k": "m-yes" });
        no.addEventListener("click", function () { self.stopMaking(); self.drawPanel(); });
        yes.disabled = !m.blob;
        yes.addEventListener("click", function () {
          var blob = m.blob;
          self.stopMaking(); self.busy = "sticker"; self.drawPanel();
          page.add("sticker", blob, function (err, id) {
            self.busy = null;
            if (self.closed) return;
            if (err) return self.say("sticker", err.message || String(err));
            if (self.roomFor(id)) { self.turnFront(); self.putSticker({ own: id }); self.drawPanel(); } else self.say("sticker", "Kept with your stickers. " + self.fullWords());
          });
        });
        ends.appendChild(no); ends.appendChild(yes); box.appendChild(ends);
        return box;
      },

      // ─── the stamp and the address ────────────────────────────────────────────

      draw_stamp: function (to) {
        var self = this, d = this.page.draft, mine = this.page.stamps, box = to.appendChild(el("div"));
        box.appendChild(this.heading("Your stamps (" + mine.length + ")"));
        box.appendChild(this.choices(art.STAMPS.filter(function (s) { return mine.indexOf(s.id) >= 0; }), d.stamp, function (s) { d.stamp = s.id; self.edited("back"); self.drawPanel(); }, { cls: "kps-three kps-stamps", item: "kps-stampy", k: "st-", label: "Stamp",
          draw: function (b, s) { b.setAttribute("data-stamp", s.id); var n = art.stamp(s.id, { small: true }); n.style.width = "72px"; b.appendChild(n); b.appendChild(el("span", null, s.name)); } }));
        to.appendChild(this.field({ k: "city", label: "City on the postmark", holder: "e.g. Kyoto Central", max: this.page.limits.city, get: function () { return d.city; }, set: function (v) { d.city = v; self.drawBack(); } })).classList.add("caps");
        box = to.appendChild(el("div"));
        box.appendChild(this.heading("Ink"));
        box.appendChild(this.choices(art.INKS, d.ink, function (i) { d.ink = i.id; self.edited("back"); self.drawPanel(); }, { cls: "kps-four", item: "kps-layout", k: "i-", label: "Ink",
          draw: function (b, i) { var dot = el("span", "kps-dot"); dot.style.backgroundColor = i.color; b.appendChild(dot); b.appendChild(el("span", null, i.name)); } }));
      },

      draw_send: function (to) {
        var self = this, page = this.page, d = page.draft, L = page.limits;
        to.appendChild(this.field({ k: "to", label: "Recipient name *", holder: "e.g. Clara Sato", max: L.name, get: function () { return d.to.name; }, set: function (v) { d.to.name = v; self.drawBack(); } }));
        to.appendChild(this.field({ k: "webid", label: "Their webID *", holder: "clara@kyoto.example", max: 300, plain: true, get: function () { return d.to.webid; }, set: function (v) { d.to.webid = v; self.drawBack(); } }));
        var from = to.appendChild(this.field({ k: "town", label: "Sending from", holder: "Lisbon, PT", max: L.town, get: function () { return d.town; }, set: function (v) { d.town = v; self.findTown(); self.drawFront(); self.drawBack(); self.drawTown(); } }));
        this.townSays = from.appendChild(el("p", "kps-small", null, { "data-pc": "town-says", "aria-live": "polite" }));
        this.drawTown();
        to.appendChild(this.field({ k: "message", label: "Your note *", holder: "Write a few words for the other side …", max: L.message, area: true, get: function () { return d.message; }, set: function (v) { d.message = v; self.drawBack(); } }));
        var send = el("button", "kpp-pill wide", null, { disabled: "", title: "(coming soon)" });
        send.appendChild(icon("send", 17)); send.appendChild(el("span", null, "Send postcard"));
        to.appendChild(send);
        to.appendChild(el("p", "kps-small", "Sending is coming soon. Until then your card is kept here, on this device."));
      },
      // The square on the map that goes with the town, when the offline map knows the town
      findTown: function () {
        var d = this.page.draft, t = lively.identity.placeNames.find(d.town);
        d.place = t ? t.code : null;
        this.town = t;
      },
      drawTown: function () {
        var d = this.page.draft, n = this.townSays;
        if (!n) return;
        if (!this.town || this.town.code !== d.place) this.town = d.place ? lively.identity.placeNames.find(d.town) : null;
        n.textContent = !d.town.trim() ? "No location: the card gets no pin on the map."
          : this.town ? "On the map: a 5 km square near " + this.town.name + ", not a point."
            : this.page.placesRead === null ? "Looking for it on the map …" : "Not on the offline map: the name is on the card, but it gets no pin.";
      },
      // The names of the towns have been read (they are, the first time the Send tab opens)
      placesCame: function () {
        var was = this.page.draft.place;
        if (this.page.placesRead) this.findTown();      // without the names, what the card already says stays
        if (this.page.draft.place !== was) this.page.changed();
        if (this.tab === "send") this.drawTown();
      },

      // ─── is anything missing ──────────────────────────────────────────────────

      // -> { field: a sentence } for what a card needs before it can go
      lacks: function () {
        var d = this.page.draft, out = {};
        if (!d.to.name.trim()) out.to = "Enter a name for who it goes to.";
        if (!WRITE_TO.test(d.to.webid.trim())) out.webid = "Enter their webID, such as clara@kyoto.example.";
        if (d.message.trim().length < 6) out.message = "Write a short note (at least 6 characters).";
        if (d.message.trim().split("\n").length > this.page.limits.messageLines) out.message = "The note has too many lines: a card takes " + this.page.limits.messageLines + ".";
        if (!d.title.trim()) out.title = "Give the card a title, in the Theme tab.";
        return out;
      },
      // A field was written in: what was said about it goes as soon as it is right
      found: function (k) {
        this.sayReady("");                                      // it was so before this was written
        if (!this.missing || !this.missing[k] || this.lacks()[k]) return;
        delete this.missing[k];
        var n = this.panel.querySelector('[data-pc="' + k + '"]'), why = n && this.panel.querySelector("#" + n.id + "-why");
        if (n) { n.classList.remove("bad"); n.removeAttribute("aria-invalid"); n.removeAttribute("aria-describedby"); }
        if (why) why.remove();
        this.drawFoot();
      },
      drawFoot: function () {
        var self = this, f = this.foot, title = this.missing && this.missing.title;
        f.replaceChildren();
        if (this.asking) {
          var ask = el("div", "kps-ask", null, { role: "alertdialog", "aria-label": "Start a new card" }), yes = el("button", "kpp-pill", "Start a new card", { "data-k": "new-yes" }), no = el("button", "kps-quiet strong", "Keep this one", { "data-k": "new-no" });
          ask.appendChild(el("p", null, "This card goes away for good. Your photos and stickers stay."));
          yes.addEventListener("click", function () { self.asking = false; self.startOver(); });
          no.addEventListener("click", function () { self.asking = false; self.drawFoot(); });
          var row = el("div", "kps-ends"); row.appendChild(no); row.appendChild(yes); ask.appendChild(row);
          f.appendChild(ask);
          return;
        }
        if (this.notes.card) f.appendChild(el("p", "kpp-warn", this.notes.card, { role: "alert" }));
        if (title && this.tab === "send") {
          var t = el("button", "kpp-warn kps-go", title, { "data-k": "to-title" });
          t.addEventListener("click", function () { self.show("theme"); });
          f.appendChild(t);
        }
        var line = el("div", "kps-between"), ready = el("button", "kps-link", this.tab === "send" ? "What is missing?" : "Ready to send →", { "data-k": "ready" }), start = el("button", "kps-quiet", "Start a new card", { "data-k": "new" });
        ready.addEventListener("click", function () {
          self.missing = self.lacks();
          if (self.tab !== "send") self.show("send"); else { self.drawPanel(); self.drawFoot(); }
          var first = self.panel.querySelector(".bad");
          if (first) first.focus();
          if (!Object.keys(self.missing).length) { self.notes.card = ""; self.sayReady("Nothing is missing: this card is ready."); }
        });
        start.addEventListener("click", function () { self.asking = true; self.drawFoot(); f.querySelector('[data-k="new-no"]').focus({ preventScroll: true }); });
        line.appendChild(ready); line.appendChild(start);
        f.appendChild(line);
        this.ok = f.appendChild(el("p", "kps-ok", null, { "aria-live": "polite" }));
      },
      sayReady: function (text) { this.ok.textContent = text; },
      startOver: function () {
        this.sel = null; this.frame = 0; this.missing = null; this.notes = { photo: "", sticker: "", card: "" };
        this.page.newCard();
        this.show("collage");
      },
      // The page could not keep the card (or can again)
      keeping: function (why) { if (this.notes.card === why) return; this.notes.card = why; this.drawFoot(); },
    };

    function many(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

    // What is on the desk before anybody has made anything. stamp: one the person has.
    function newCard(stamp) {
      var t = art.THEMES[0];
      return { v: 1, to: { name: "", webid: "" }, title: "", message: "", town: "", place: null, theme: t.id, frame: t.frame, layout: "single", gutter: "none", photos: [photo({ art: art.PATTERNS[0].id })], stickers: [], stamp: stamp, city: "", ink: t.mark };
    }

    var CSS = [
      ".kps-bench { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; margin-top: 16px; align-items: start; }",
      "@container kpp (min-width: 880px) { .kps-bench { grid-template-columns: minmax(0, 1fr) minmax(340px, 400px); } }",
      ".kps-left { display: flex; flex-direction: column; align-items: center; min-width: 0; }",
      ".kps-desk { width: 100%; max-width: 660px; padding: 16px; border-radius: 16px; background: #F7F7F9 radial-gradient(rgba(23,23,27,.06) .8px, transparent .8px) 0 0 / 16px 16px; box-shadow: inset 0 1px 4px rgba(23,23,27,.04), inset 0 0 0 1px rgba(23,23,27,.06); }",
      ".kps-desk.drop { background: rgba(204,0,87,.08); box-shadow: none; outline: 2px dashed var(--berry); }",
      // the things on the card, as they can be taken hold of
      ".kps-desk button:focus-visible { outline: 2px solid var(--berry); outline-offset: 2px; }",
      ".kps-desk .kpc-stk, .kps-desk .kpc-print { pointer-events: auto; cursor: grab; touch-action: none; }",
      ".kps-desk .kpc-stk:hover, .kps-desk .kpc-print:hover { outline: 1px solid rgba(42,36,56,.35); outline-offset: 2px; border-radius: 8px; }",
      ".kps-desk .kpc-stk.on, .kps-desk .kpc-print.on { outline: 2px solid var(--berry); outline-offset: 3px; border-radius: 8px; }",
      ".kps-desk .lifted { cursor: grabbing; z-index: 9; filter: drop-shadow(0 12px 16px rgba(23,25,28,.28)); }",
      ".kps-desk .kpc-frame { cursor: pointer; }",
      ".kps-desk .kpc-frame:hover::after, .kps-desk .kpc-frame.on::after, .kps-desk .kpc-frame.drop::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(255,255,255,.8); pointer-events: none; }",
      ".kps-desk .kpc-frame.on::after { box-shadow: inset 0 0 0 2px var(--berry), inset 0 0 0 3px rgba(255,255,255,.7); } .kps-desk .kpc-frame.drop::after { box-shadow: inset 0 0 0 4px var(--berry); }",
      ".single > .kpc-frame.on::after { display: none; }",
      ".kpc-no { position: absolute; top: 8px; left: 8px; width: 20px; height: 20px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #fff; background: rgba(42,36,56,.65); pointer-events: none; } .on > .kpc-no { background: var(--berry); }",

      ".kps-bar { width: 100%; max-width: 660px; margin-top: 12px; min-height: 48px; }",
      ".kps-hint { margin: 0; padding: 6px 8px; font-size: 13px; color: var(--muted); text-align: center; }",
      ".kps-dock { padding: 8px 14px; border-radius: 12px; background: #fff; border: 1px solid var(--line); box-shadow: 0 1px 2px rgba(23,23,27,.04), 0 6px 18px rgba(23,23,27,.06); }",
      ".kps-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; } .kps-row.line { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }",
      ".kps-what { display: flex; align-items: center; gap: 10px; min-width: 0; } .kps-mini { width: 28px; height: 28px; flex: none; } .kps-mini > * { display: block; width: 28px; height: 28px; object-fit: contain; }",
      ".kps-name { font-size: 13px; font-weight: 700; color: var(--ink); } .kps-where { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }",
      ".kps-tools { display: flex; flex-wrap: wrap; gap: 2px; } .kps-tool { width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 8px; background: none; color: var(--muted); } .kps-tool:hover { background: var(--tint); color: var(--ink); } .kps-tool.red { color: var(--berry); } .kps-tool.red:hover { background: var(--soft); }",

      ".kps-tabs { display: grid; grid-template-columns: repeat(5, 1fr); border-bottom: 1px solid var(--line); background: rgba(250,248,252,.75); border-radius: 16px 16px 0 0; }",
      ".kps-tabs button { padding: 11px 2px; border: none; border-bottom: 2px solid transparent; background: none; font-size: 13px; color: var(--muted); white-space: nowrap; } .kps-tabs button:hover { color: var(--ink); } .kps-tabs button.on { color: var(--ink); font-weight: 700; background: #fff; border-color: var(--berry); } .kps-tabs button:first-child { border-top-left-radius: 16px; } .kps-tabs button:last-child { border-top-right-radius: 16px; }",
      ".kps-panel { padding: 16px; display: flex; flex-direction: column; gap: 18px; }",
      ".kps-foot { margin: 0 16px; padding: 12px 0 14px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); }",
      ".kps-between { display: flex; align-items: center; justify-content: space-between; gap: 10px; }",
      ".kps-line { padding-top: 16px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 12px; font-size: 13px; color: var(--muted); } .kps-line.kps-between { flex-direction: row; }",
      ".kps-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; min-height: 20px; } .kps-h h2 { margin: 0; font-size: 13px; font-weight: 700; color: var(--ink); }",
      ".kps-links { display: flex; gap: 12px; }",
      ".kps-quiet, .kps-link { display: inline-flex; align-items: center; gap: 4px; padding: 2px 0; border: none; background: none; font-size: 13px; color: var(--muted); } .kps-quiet:hover { color: var(--ink); } .kps-quiet.strong { padding: 7px 12px; font-weight: 700; }",
      ".kps-link { color: var(--berryink); font-weight: 700; } .kps-link:hover { text-decoration: underline; }",
      ".kps-small { margin: 8px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--muted); } .kps-h .kps-small { margin: 0; white-space: nowrap; }",
      ".kps-four { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7px; } .kps-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; } .kps-three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }",
      ".kps-layout { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 9px 2px; border: 1px solid var(--line); border-radius: 12px; background: #fff; color: var(--muted); font-size: 12px; line-height: 1; } .kps-layout svg { width: 28px; height: 18px; } .kps-layout:hover { background: var(--tint); color: var(--ink); }",
      ".kps-layout.on { border-color: var(--berry); background: var(--soft); color: var(--berryink); } .kps-dot { width: 16px; height: 16px; border-radius: 50%; }",
      ".kps-word { padding: 7px 4px; border: 1px solid var(--line); border-radius: 8px; background: #fff; font-size: 12.5px; color: var(--ink); } .kps-word.tall { padding: 9px 8px; } .kps-word:hover { background: var(--tint); } .kps-word.on { background: var(--ink); border-color: var(--ink); color: #fff; }",
      ".kps-cell { position: relative; } .kps-away { position: absolute; top: 2px; right: 2px; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border: none; border-radius: 50%; background: rgba(255,255,255,.88); color: var(--muted); } .kps-away:hover { background: #fff; color: var(--ink); }",
      ".kps-photo { position: relative; display: block; width: 100%; aspect-ratio: 3 / 2; padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 8px; background: var(--tint); cursor: grab; } .kps-photo > * { width: 100%; height: 100%; object-fit: cover; pointer-events: none; display: block; } .kps-photo:hover { border-color: var(--berry); } .kps-photo.on { border-color: var(--berry); box-shadow: 0 0 0 1px var(--berry); }",
      ".kps-pattern { display: flex !important; align-items: center; justify-content: center; font-size: 12px; }",
      ".kps-paper { display: flex; align-items: center; gap: 10px; padding: 9px; border: 1px solid var(--line); border-radius: 10px; background: #fff; text-align: left; font-size: 13px; line-height: 1.2; color: var(--ink); } .kps-paper:hover { background: var(--tint); } .kps-paper.on { border-color: var(--berry); background: var(--soft); } .kps-swatch { width: 28px; height: 28px; flex: none; border-radius: 6px; border: 1px solid rgba(0,0,0,.1); }",
      ".kps-stick { width: 100%; height: 76px; padding: 6px 2px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); color: var(--muted); font-size: 12px; cursor: grab; } .kps-stick:hover { background: var(--tint); border-color: rgba(204,0,87,.5); } .kps-stick > svg, .kps-stick > img { width: 42px; height: 42px; object-fit: contain; pointer-events: none; filter: drop-shadow(0 1px 2px rgba(23,25,28,.25)); } .kps-stick > span:not(.kpc-ms) { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }",
      ".kps-stick.up { border-style: dashed; border-color: rgba(204,0,87,.6); background: #fff; color: var(--berryink); font-weight: 700; cursor: pointer; } .kps-stick.up:hover { background: var(--soft); } .kps-stick.own.full > img { opacity: .35; }",
      ".kps-making { padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); } .kps-makerow { display: flex; gap: 12px; } .kps-makerow > :last-child { min-width: 0; flex: 1; } .kps-ends { margin-top: 12px; display: flex; justify-content: flex-end; align-items: center; gap: 8px; }",
      ".kps-checks { width: 96px; height: 96px; flex: none; display: flex; align-items: center; justify-content: center; border: 1px solid var(--line); border-radius: 10px; background: #fff conic-gradient(#ECE9F1 25%, transparent 0 50%, #ECE9F1 0 75%, transparent 0) 0 0 / 14px 14px; } .kps-checks img { max-width: 80px; max-height: 80px; filter: drop-shadow(0 2px 3px rgba(23,25,28,.24)); }",
      ".kps-tick { margin: 10px 0 0 4px; display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink); cursor: pointer; } .kps-tick input { width: 16px; height: 16px; margin: 0; accent-color: var(--berry); }",
      ".kps-stampy { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 9px 4px; border: 1px solid var(--line); border-radius: 10px; background: #fff; font-size: 12px; color: var(--ink); } .kps-stampy > span { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .kps-stampy:hover { background: var(--tint); } .kps-stampy.on { border-color: var(--berry); background: var(--soft); }",
      ".kps-field label { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 700; color: var(--ink); } .kps-field textarea { resize: vertical; min-height: 84px; line-height: 1.45; } .caps input { text-transform: uppercase; letter-spacing: .05em; } .caps input::placeholder { text-transform: none; letter-spacing: normal; }",
      ".kps-why { margin: 5px 0 0; font-size: 12.5px; color: var(--berryink); }",
      ".kps-go { width: 100%; text-align: left; margin-bottom: 10px; cursor: pointer; } .kps-foot > .kpp-warn { margin: 0 0 10px; } .kps-ok { margin: 8px 0 0; color: #2e7d32; } .kps-ok:empty { display: none; }",
      ".kps-ask p { margin: 0; color: var(--ink); line-height: 1.45; }",
      ".kps-ghost { position: fixed; z-index: 2147483000; pointer-events: none; transform: translate(-50%, -50%) scale(1.06); filter: drop-shadow(0 8px 12px rgba(23,25,28,.3)); } .kps-ghost > * { display: block; object-fit: contain; } .kps-ghost.sticker > * { width: 64px; height: 64px; } .kps-ghost.photo > * { width: 120px; height: 80px; object-fit: cover; border-radius: 8px; }",
    ];

    lively.identity.postcardStudio = { create: function (page) { return new Studio(page); }, newCard: newCard, CSS: CSS, arrange: arrange, move: move, FRAMES_IN: FRAMES_IN, RANGE: RANGE };

  }); // end module('lively.identity.PostcardStudio')
