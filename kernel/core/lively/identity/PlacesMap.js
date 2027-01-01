/**
 * lively.identity.PlacesMap
 *
 * The OFFLINE map (LocalMap.js, its vector mode: the land drawn from the files of the package, nothing asked of a tile server) as a morph, for the two places a postcard's PLACE is
 * shown or chosen: the lounge's quick info panel (pins: one marker for every square that has cards) and the postcard editor's place window (pick: the person chooses a square).
 * Same architecture as ConstellationMap.js: a lively.morphic.Box whose shapeNode holds the hand-built DOM, Leaflet mounted from the geo runtime the kernel already ships. It does
 * NOT draw OpenStreetMap tiles, as ConstellationMap does for a hosted constellation: a private constellation read on this device must send nothing to anybody.
 *
 * What it adds to LocalMap: a box of its own (the container fills the morph), the zoom buttons at the top left and "Near me" / "Use my location" at the top right (in the lounge the Back button lies over the top left corner, so the zoom buttons start lower: zoomTop), a status pill at the
 * bottom left ("6 postcards on the map"; raised above the credit when the box is narrow), and a small list that opens by a pin that holds several cards and is pressed.
 *
 * opts: {
 *   pick:           { code, onPick(code, info) },          // the place window: the person chooses a square; info.located says it came from "Use my location"
 *   onPin:          function (code, point),                // the lounge: a pin was pressed (point: pixels from the box's top left)
 *   onLocateFailed: function ('off' | 'failed' | 'missing'),
 *   nearLabel, center, zoom, minZoom, maxZoom, base,
 *   zoomTop:        pixels from the top edge where the zoom buttons start (default 10: the lounge passes more, to clear its Back button)
 * }
 * It never reads a postcard and never fetches anything but the map's own files; what it is told (setPins, showList) it draws.
 */

module("lively.identity.PlacesMap")
  .requires("lively.identity.LocalMap", "lively.identity.PlaceNames")
  .toRun(function () {

    // The day colours of the start page's map, for a lounge that is light. (The night set is the start page's own and is not used here.)
    var DAY = { sea: "#bfe6fb", land: "#c8ecd0", border: "rgba(31,106,66,0.40)", coast: "rgba(14,58,102,0.38)", dot: "#7a2268", label: "#6b1c5c",
      halo: "rgba(255,255,255,0.9)", font: "14px system-ui, sans-serif" };
    var NARROW_W = 470;        // under this the credit (bottom right) wraps and the status pill is raised above it

    lively.morphic.Box.subclass(
      "lively.identity.PlacesMap",

      "initialization",
      {
        initialize: function ($super, bounds, opts) {
          // Set before $super: prepareForNewRenderContext (which starts _setup) can run during the base constructor.
          this._opts = opts || {};
          $super(bounds);
          this.setFill(null);
          this.setBorderWidth(0);
          // All three flags (kernel CLAUDE.md): the map pans by Leaflet's own drag, never as a morph.
          this.draggingEnabled = false;
          this.droppingEnabled = false;
          this.grabbingEnabled = false;
        },

        prepareForNewRenderContext: function ($super, renderCtx) {
          $super(renderCtx);
          this._setup();
        },

        _setup: function () {
          this._destroyed = false;
          this._ctl = null;
          this._statusText = this._statusText || "";
          var shapeNode = this.renderContext().shapeNode, self = this;
          shapeNode.innerHTML = "";
          // isolation + z-index trap Leaflet's panes (200-700) inside this morph, as in ConstellationMap.js
          shapeNode.style.cssText = "position:relative;isolation:isolate;z-index:0;overflow:hidden;background:" + DAY.sea + ";";
          var el = document.createElement("div");
          el.style.cssText = "position:absolute;inset:0;";
          // Leaflet takes the drags and the wheel; a press on the map also closes the list of a pin
          el.addEventListener("mousedown", function (e) { e.stopPropagation(); self.hideList(); });
          shapeNode.appendChild(el);
          this._mapEl = el;
          var st = document.createElement("div");
          st.setAttribute("data-places", "status");
          st.style.cssText = "position:absolute;left:12px;z-index:1000;font:12px/1.3 system-ui,sans-serif;color:#555;background:rgba(255,255,255,0.9);padding:3px 10px;border-radius:12px;" +
            "pointer-events:none;max-width:calc(100% - 24px);";
          shapeNode.appendChild(st);
          this._statusEl = st;
          this._paintStatus();
          this._whenSized(function () { self._openMap(); });
        },

        // Leaflet reads its container's size once, when the map is made: wait until the container is in the document and has one (bounded, so a never-shown morph cannot poll for ever)
        _whenSized: function (callback, tries) {
          if (this._destroyed) return;
          var el = this._mapEl;
          if (el && el.isConnected && el.clientWidth > 0 && el.clientHeight > 0) return callback();
          tries = tries || 0;
          if (tries > 100) return this.setStatus("The map could not be shown");
          var self = this;
          setTimeout(function () { self._whenSized(callback, tries + 1); }, 50);
        },

        _openMap: function () {
          if (this._destroyed || this._ctl) return;
          var o = this._opts, self = this;
          this._ctl = lively.identity.LocalMap.open(this._mapEl, { vector: {
            base: o.base || "landing/map/", center: o.center || [37.7749, -122.4194], zoom: o.zoom == null ? 8 : o.zoom,
            minZoom: o.minZoom == null ? 3 : o.minZoom, maxZoom: o.maxZoom == null ? 9 : o.maxZoom,
            nearLabel: o.nearLabel || "Near me", style: DAY, ownBox: true, zoomPosition: "topleft", zoomTop: o.zoomTop || 0,
            pick: o.pick || null,
            onPin: function (code, point) { self.hideList(); if (o.onPin) o.onPin(code, point); },
            onLocateFailed: o.onLocateFailed || null,
          } });
          if (this._pins) { this._ctl.setPins(this._pins.list); if (this._pins.fit) this._ctl.fitPins(); }
          if (this._selected) this._ctl.setSelectedPin(this._selected);
          if (this._focusLater) { this._ctl.focusOn(this._focusLater); this._focusLater = null; }
          if (this._opts.onReady) this._opts.onReady(this);
        },

        remove: function ($super) {
          this._destroyed = true;
          this.hideList();
          if (this._ctl) { this._ctl.destroy(); this._ctl = null; }
          $super();
        },

        // Resize entry point: Leaflet has to be told its container changed size
        fitTo: function (w, h) {
          this.setExtent(lively.pt(w, h));
          var self = this;
          setTimeout(function () { if (self._ctl) self._ctl.invalidate(); self._paintStatus(); }, 0);
        },
      },

      "what is shown",
      {
        // The pill at the bottom left. In a narrow box it lies above the credit, which wraps onto a second line there.
        setStatus: function (text) {
          this._statusText = text || "";
          this._paintStatus();
        },

        _paintStatus: function () {
          var el = this._statusEl;
          if (!el) return;
          el.textContent = this._statusText;
          el.style.display = this._statusText ? "" : "none";
          el.style.bottom = (this.getExtent().x < NARROW_W ? 36 : 10) + "px";
        },

        // One marker for every square that has cards: pins = [{ code, count, tip }]. fit: the view moves to show them all.
        setPins: function (pins, fit) {
          this._pins = { list: pins || [], fit: !!fit };
          if (this._ctl) { this._ctl.setPins(this._pins.list); if (fit) this._ctl.fitPins(); }
        },

        setSelectedPin: function (code) {
          this._selected = code || null;
          if (this._ctl) this._ctl.setSelectedPin(code);
        },

        fitPins: function () { if (this._ctl) this._ctl.fitPins(); else if (this._pins) this._pins.fit = true; },

        // the chosen square of the place window (pick mode)
        setChosen: function (code, pan) { if (this._ctl) this._ctl.setChosen(code, pan); else if (this._opts.pick) this._opts.pick.code = code; },
        getChosen: function () { return this._ctl ? this._ctl.getChosen() : (this._opts.pick && this._opts.pick.code) || null; },

        pinPoint: function (code) { return this._ctl ? this._ctl.pinPoint(code) : null; },

        // the view goes to a square, as close as the map goes
        focusOn: function (code) {
          if (this._ctl) this._ctl.focusOn(code);
          else this._focusLater = code;
        },

        // The list of a pin that holds several cards: a small white card by the pin (below and to its right, moved inside the box where it would run out), with a heading and a row
        // for each card: rows = [{ id, title, who, picture }], onRow(id). Pressing a row closes it and tells the caller; a press on the map, Escape or another pin closes it too.
        showList: function (heading, rows, point, onRow) {
          var self = this, shapeNode = this.renderContext().shapeNode;
          this.hideList();
          var box = document.createElement("div");
          box.setAttribute("data-places", "list");
          box.setAttribute("role", "listbox");
          box.setAttribute("aria-label", heading);
          box.style.cssText = "position:absolute;z-index:1100;min-width:200px;max-width:280px;background:#fff;border-radius:10px;box-shadow:0 2px 10px rgba(0,0,0,0.28);" +
            "font:12px/1.3 system-ui,sans-serif;color:#333;overflow:hidden;";
          var head = document.createElement("div");
          head.textContent = heading;
          head.style.cssText = "padding:8px 12px;font-weight:600;color:#444;border-bottom:1px solid #eee;";
          box.appendChild(head);
          var list = document.createElement("div");
          list.style.cssText = "max-height:" + Math.max(96, Math.min(240, this.getExtent().y - 90)) + "px;overflow-y:auto;";
          rows.forEach(function (r) {
            var row = document.createElement("div");
            row.setAttribute("data-places", "row");
            row.setAttribute("role", "option");
            row.tabIndex = 0;
            row.style.cssText = "display:flex;align-items:center;gap:8px;padding:7px 12px;cursor:pointer;";
            row.addEventListener("mouseenter", function () { row.style.background = "#f3f4f6"; });
            row.addEventListener("mouseleave", function () { row.style.background = ""; });
            if (r.picture) {
              var img = document.createElement("img");
              img.src = r.picture;
              img.alt = "";
              img.style.cssText = "width:22px;height:22px;border-radius:50%;flex:none;";
              row.appendChild(img);
            }
            var words = document.createElement("div");
            words.style.cssText = "min-width:0;flex:1;";
            var t = document.createElement("div");
            t.textContent = r.title;
            t.style.cssText = "font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            var w = document.createElement("div");
            w.textContent = r.who || "";
            w.style.cssText = "color:#888;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
            words.appendChild(t);
            words.appendChild(w);
            row.appendChild(words);
            function pick(e) { e.stopPropagation(); self.hideList(); if (onRow) onRow(r.id); }
            row.addEventListener("mousedown", function (e) { e.stopPropagation(); });
            row.addEventListener("click", pick);
            row.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } });
            list.appendChild(row);
          });
          box.appendChild(list);
          box.addEventListener("mousedown", function (e) { e.stopPropagation(); });
          shapeNode.appendChild(box);
          // the place: right of and below the pin; where that would run out of the box it is moved back in (the box is measured once it is in the document)
          var W = this.getExtent().x, H = this.getExtent().y, bw = box.offsetWidth, bh = box.offsetHeight;
          var x = (point ? point.x : W / 2) + 16, y = (point ? point.y : H / 2) + 14;
          if (x + bw > W - 8) x = Math.max(8, (point ? point.x : W / 2) - 16 - bw);
          if (x + bw > W - 8) x = Math.max(8, W - 8 - bw);
          if (y + bh > H - 8) y = Math.max(8, H - 8 - bh);
          box.style.left = Math.round(x) + "px";
          box.style.top = Math.round(y) + "px";
          this._listEl = box;
          this._listKey = function (e) { if (e.key === "Escape") self.hideList(); };
          document.addEventListener("keydown", this._listKey, true);
        },

        hideList: function () {
          if (this._listEl && this._listEl.parentNode) this._listEl.parentNode.removeChild(this._listEl);
          this._listEl = null;
          if (this._listKey) { document.removeEventListener("keydown", this._listKey, true); this._listKey = null; }
        },

        isListOpen: function () { return !!this._listEl; },
      }
    );

  }); // end module('lively.identity.PlacesMap')
