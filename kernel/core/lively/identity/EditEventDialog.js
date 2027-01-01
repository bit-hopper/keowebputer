/**
 * lively.identity.EditEventDialog
 *
 * Create/edit dialog for a constellation's upcoming-event card
 * (ConstellationLounge.js's Quick Info panel, _renderEventCard /
 * _renderEmptyEventCard) — opened from the pencil icon on a populated card
 * or the "add" icon on the empty-state card, both controller-only (this
 * dialog is only ever reached by one, but the PUT/POST routes it calls
 * re-check isController server-side regardless, same division of
 * responsibility as ConstellationSettingsDialog.js).
 *
 * Only title/startsAt/location are editable here — attendeeCount/attendees
 * are derived from constellation members' own RSVP responses (see the
 * Going/Maybe/Not-going row on the card itself, ConstellationLounge.js's
 * _renderEventCard) and are never set manually. "Starts at" is a mini
 * month-calendar date picker (ported from core/lively/calendar/
 * CalendarApp.js's own _renderMiniCalendar) plus a plain HH:MM time field,
 * rather than a raw ISO-with-offset text field — the picker always works
 * in whoever is editing's own local wall-clock time (see _toIsoWithOffset).
 *
 * Open: lively.identity.EditEventDialog.open(name, event, onSaved)
 *   event: null (create mode) or { id, title, startsAt, location } (edit mode)
 *
 * LOCAL MODE (a constellation read on this device, ConstellationLounge local mode; the same window, the same fields and the same calendar):
 *   lively.identity.EditEventDialog.openLocal({ address, name, event, onSaved, isPrivate })
 *   Nothing here talks to a host. Save sends the event with LocalIdentity.cxEventSet (the shell's cx.eventset): the shell puts its own question to the person first and seals the event
 *   with the constellation's key; `event.id` is what an edit names, so the answers already given stay with it. Everything the shell refuses (a time that has passed, a person who is
 *   not an owner or an admin, an event that changed since it was opened, ...) comes back in words and is shown in an amber box inside the window, where the hosted window uses a
 *   browser alert. A blue note says the event is sealed; for a constellation that is NOT private (`isPrivate: false`) an amber note says it is public instead. When editing, a Remove event button takes the event away (the same question). Typed words are kept when the calendar is
 *   pressed (the hosted window forgets them). `onSaved(result)` is called with the shell's answer when the change was sent (the window is closed by then).
 */

module("lively.identity.EditEventDialog")
  .requires(
    "lively.identity.DID",
    "lively.persistence.BuildSpec",
    "lively.morphic.Complete",
  )
  .toRun(function () {

    lively.BuildSpec("lively.identity.EditEventDialog", {
      _BorderRadius: 7,
      _Extent: lively.pt(480, 330),
      _Fill: Color.rgb(251, 86, 213),
      className: "lively.morphic.Window",
      contentOffset: lively.pt(3, 22),
      draggingEnabled: true,
      droppingEnabled: false,
      layout: { adjustForNewBounds: true },
      name: "EditEventDialog",
      titleBar: "Event",
      _ZIndex: 1000,   // above every other morph (see ConstellationAboutDialog)
      submorphs: [
        {
          _BorderColor: Color.rgb(95, 94, 95),
          _BorderRadius: 4,
          _BorderWidth: 1,
          _Extent: lively.pt(474, 305),
          _Fill: Color.rgb(243, 243, 243),
          _Position: lively.pt(3, 22),
          className: "lively.morphic.Box",
          clipMode: "auto",
          layout: { adjustForNewBounds: true, resizeWidth: true, resizeHeight: true },
          name: "eventContent",
          submorphs: [],
        },
      ],

      connectionRebuilder: function connectionRebuilder() {
        lively.bindings.connect(this, "remove", this, "onRemove", {});
      },

      // ─── lifecycle ────────────────────────────────────────────────────────

      onFromBuildSpecCreated: function onFromBuildSpecCreated() {
        $super();
        this._constellationName = null;
        this._eventId = null;
        this._onSaved = null;
        this._local = false;     // read on this device: see loadLocal
        this._address = null;
        this._busy = false;      // the shell has been asked and has not answered
        this._note = "";         // what the shell, or this window, said about the last Save or Remove that did not happen
      },

      onRemove: function onRemove() {},

      // Builds an ISO 8601 string with the LOCAL UTC offset baked in (e.g.
      // "2026-12-03T18:00:00-06:00") from a plain JS Date holding the
      // desired wall-clock time in the current browser's own timezone —
      // matches the format ConstellationLounge.js's _formatEventDateTime
      // parses back out for display. getTimezoneOffset() returns minutes
      // WEST of UTC (positive when behind UTC, e.g. 360 for "-06:00") —
      // the opposite sign convention from the offset string itself, hence
      // the leading negation. No outer closure dependency (own inline
      // pad2, only real globals otherwise) — safe as a spec-level method
      // per CLAUDE.md's BuildSpec-closure-loss gotcha.
      _toIsoWithOffset: function _toIsoWithOffset(date) {
        function pad2(n) { return (n < 10 ? "0" : "") + n; }
        var offMin = -date.getTimezoneOffset();
        var sign = offMin >= 0 ? "+" : "-";
        var absMin = Math.abs(offMin);
        var offStr = sign + pad2(Math.floor(absMin / 60)) + ":" + pad2(absMin % 60);
        return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate()) +
          "T" + pad2(date.getHours()) + ":" + pad2(date.getMinutes()) + ":00" + offStr;
      },

      // Called by the static open() below. event is null for create mode.
      // _pickerSelectedDate/_pickerMonthView/_timeStr seed the mini
      // calendar + time field — in edit mode, event.startsAt (an ISO
      // string with its OWN embedded offset) is reinterpreted via
      // `new Date(...)` into whichever timezone the editing browser is
      // currently in (an intentional behavior change from the old raw-text
      // field, which preserved the original offset verbatim — this matches
      // how every ordinary calendar UI displays times, and nothing else in
      // this codebase depends on the literal offset substring surviving an
      // edit unchanged).
      load: function load(name, event, onSaved) {
        this._constellationName = name;
        this._eventId = (event && event.id) || null;
        this._title = (event && event.title) || "";
        this._location = (event && event.location) || "";
        var initialDate = (event && event.startsAt) ? new Date(event.startsAt) : new Date();
        if (isNaN(initialDate.getTime())) initialDate = new Date();
        this._pickerSelectedDate = new Date(initialDate.getFullYear(), initialDate.getMonth(), initialDate.getDate());
        this._pickerMonthView = new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);
        function pad2(n) { return (n < 10 ? "0" : "") + n; }
        this._timeStr = pad2(initialDate.getHours()) + ":" + pad2(initialDate.getMinutes());
        this._onSaved = onSaved || function () {};
        this.setTitle(this._eventId ? "Edit Event" : "New Event");
        this._render();
      },

      // The same as load, for a constellation read on this device: `o` is { address, name, event, onSaved } (see the header). Seeds the fields the same way (an edit shows the time
      // in the zone of whoever edits, as the hosted window does) and draws the window.
      loadLocal: function loadLocal(o) {
        this._local = true;
        this._address = o.address;
        this._busy = false;
        this._note = "";
        this._public = o.isPrivate === false;     // a constellation that is not private keeps the event in the clear: the window says so instead of "Sealed"
        this.load(o.name, o.event || null, o.onSaved);
      },

      // What is typed in the three fields now (the content is drawn again after a calendar press and after a sentence, and the fields with it)
      _readFields: function _readFields() {
        var content = this.get("eventContent");
        if (!content) return;
        var t = content.get("eedTitle"), l = content.get("eedLocation"), tm = content.get("eedTime");
        if (t) this._title = t.textString || "";
        if (l) this._location = l.textString || "";
        if (tm) this._timeStr = tm.textString || "";
      },

      // ─── render ─────────────────────────────────────────────────────────────

      _render: function _render() {
        var self = this;
        var content = this.get("eventContent");
        if (this._local) this._readFields();
        content.removeAllMorphs();
        var MARGIN = 18;
        var ew = 438;
        var y = 18;

        function sectionLabel(str) {
          var lbl = new lively.morphic.Text(lively.rect(MARGIN, y, ew, 16), str);
          lbl.applyStyle({ allowInput: false, fontSize: 12, fontWeight: "bold",
            textColor: Color.rgb(80, 80, 80),
            fill: null, borderWidth: 0 });
          content.addMorph(lbl);
          y += 22;
        }

        function fieldLabel(str) {
          var lbl = new lively.morphic.Text(lively.rect(MARGIN, y, ew, 14), str);
          lbl.applyStyle({ allowInput: false, fontSize: 10,
            textColor: Color.rgb(140, 140, 140),
            fill: null, borderWidth: 0 });
          content.addMorph(lbl);
          y += 17;
        }

        // Same idiom as ConstellationSettingsDialog.js's styledButton — one
        // local copy per dialog, no shared module exports these helpers.
        function styledButton(rect, label, variant) {
          var palette = {
            "default": { fill: Color.rgb(247, 247, 250), hoverFill: Color.rgb(236, 236, 243),
              border: Color.rgb(223, 223, 233), text: Color.rgb(70, 70, 80) },
            "success": { fill: Color.rgb(233, 250, 237), hoverFill: Color.rgb(217, 245, 223),
              border: Color.rgb(179, 224, 191), text: Color.rgb(20, 120, 60) },
          }[variant || "default"];
          var btn = new lively.morphic.Button(rect, label);
          btn.applyStyle({ fill: palette.fill,
            borderColor: palette.border, borderRadius: 8,
            fontSize: 11, textColor: palette.text, borderWidth: 1 });
          btn.setAppearanceStylingMode(false);
          btn.setBorderStylingMode(false);
          btn.onMouseOver = function () { btn.applyStyle({ fill: palette.hoverFill }); };
          btn.onMouseOut = function () { btn.applyStyle({ fill: palette.fill }); };
          return btn;
        }

        // Single-line editable field — same two-step fix as
        // ConstellationSettingsDialog.js's textField: applyStyle AFTER
        // beInputLine() (which can reset style properties), extent
        // re-asserted after both since beInputLine()/hug-content can grow
        // the box past its constructor rect otherwise.
        function textField(name, value) {
          var inp = new lively.morphic.Text(lively.rect(MARGIN, y, ew, 28), value || "");
          inp.name = name;
          inp.beInputLine();
          inp.applyStyle({ allowInput: true, fontSize: 12, clipMode: "hidden",
            fixedWidth: true, fixedHeight: true, whiteSpaceHandling: "pre",
            fill: Color.rgb(252, 252, 252),
            borderColor: Color.rgb(200, 200, 200), borderWidth: 1, borderRadius: 4 });
          inp.setExtent(lively.pt(ew, 28));
          content.addMorph(inp);
          y += 28 + 6;
          return inp;
        }

        function divider() {
          y += 6;
          var line = new lively.morphic.Box(lively.rect(MARGIN, y, ew, 1));
          line.applyStyle({ fill: Color.rgb(228, 228, 228), borderWidth: 0 });
          content.addMorph(line);
          y += 16;
        }

        // ── Title ───────────────────────────────────────────────────────────
        sectionLabel("Title");
        textField("eedTitle", this._title);

        // ── Starts At: mini month-calendar date picker + time field ──────────
        // Grid-building logic ported from CalendarApp.js's own
        // _renderMiniCalendar (same 7-col layout, prev/next month header,
        // click-to-select day), but every date-math helper it needs is
        // declared INSIDE this method body rather than as module-scope
        // `toRun` closures — a lively.BuildSpec method is reconstructed
        // from its own source text at runtime and can only see `this.*`,
        // real globals, or identifiers textually declared in that same
        // method body (CLAUDE.md's BuildSpec-closure-loss gotcha). Day-cell
        // and month-nav clicks mutate self._pickerSelectedDate/
        // _pickerMonthView and call self._render() for a full redraw —
        // the same "mutate state, re-render everything" idiom
        // ConstellationSettingsDialog.js's _addDomain/_removeDomain use.
        sectionLabel("Starts at");
        (function renderDatePicker() {
          function pad2(n) { return (n < 10 ? "0" : "") + n; }
          function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
          function addDays(d, n) { var r = new Date(d.getTime()); r.setDate(r.getDate() + n); return r; }
          function startOfWeek(d) { return addDays(startOfDay(d), -d.getDay()); }
          function isSameDay(a, b) {
            return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
          }
          function isToday(d) { return isSameDay(d, new Date()); }
          var MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
            "July", "August", "September", "October", "November", "December"];
          var DOW_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

          var calY = y;
          var CAL_W = 220, CAL_H = 176, CAL_GAP = 18;
          var focusMonth = self._pickerMonthView;
          var selectedDay = self._pickerSelectedDate;

          var calBox = new lively.morphic.Box(lively.rect(MARGIN, calY, CAL_W, CAL_H));
          calBox.applyStyle({ fill: Color.rgb(252, 252, 252), borderWidth: 1,
            borderColor: Color.rgb(200, 200, 200), borderRadius: 4, clipMode: "hidden" });
          content.addMorph(calBox);

          var CELL_W = CAL_W / 7, HEADER_H = 22, DOW_H = 16, CELL_H = 22;

          function navBtn(x, glyph, dir) {
            var b = new lively.morphic.Text(lively.rect(x, 0, 22, HEADER_H), glyph);
            b.applyStyle({ fontFamily: "'Material Symbols Rounded'", fontSize: 12,
              textColor: Color.rgb(90, 90, 90), fill: null, borderWidth: 0, align: "center",
              allowInput: false, selectable: false, clipMode: "hidden", whiteSpaceHandling: "pre",
              handStyle: "pointer" });
            b.draggingEnabled = false; b.droppingEnabled = false; b.grabbingEnabled = false;
            b.onMouseUp = function (evt) {
              self._pickerMonthView = new Date(focusMonth.getFullYear(), focusMonth.getMonth() + dir, 1);
              self._render();
              evt.stop();
              return true;
            };
            return b;
          }
          calBox.addMorph(navBtn(0, "chevron_left", -1));
          var monthLbl = new lively.morphic.Text(lively.rect(22, 0, CAL_W - 44, HEADER_H),
            MONTH_NAMES[focusMonth.getMonth()] + " " + focusMonth.getFullYear());
          monthLbl.applyStyle({ fontSize: 11, fontWeight: "bold", textColor: Color.rgb(60, 60, 60),
            fill: null, borderWidth: 0, align: "center", allowInput: false, selectable: false,
            clipMode: "hidden", whiteSpaceHandling: "pre" });
          calBox.addMorph(monthLbl);
          calBox.addMorph(navBtn(CAL_W - 22, "chevron_right", 1));

          DOW_SHORT.forEach(function (d, i) {
            var dl = new lively.morphic.Text(lively.rect(i * CELL_W, HEADER_H, CELL_W, DOW_H), d);
            dl.applyStyle({ fontSize: 9, textColor: Color.rgb(150, 150, 150), fill: null, borderWidth: 0,
              align: "center", allowInput: false, selectable: false, clipMode: "hidden", whiteSpaceHandling: "pre" });
            calBox.addMorph(dl);
          });

          var monthStart = new Date(focusMonth.getFullYear(), focusMonth.getMonth(), 1);
          var gridStart = startOfWeek(monthStart);
          var monthEnd = new Date(focusMonth.getFullYear(), focusMonth.getMonth() + 1, 0);
          var gridEnd = addDays(startOfWeek(monthEnd), 6);
          var numDays = Math.round((gridEnd - gridStart) / 86400000) + 1;
          for (var i = 0; i < numDays; i++) {
            var d = addDays(gridStart, i);
            var col = i % 7, row = Math.floor(i / 7);
            var inMonth = d.getMonth() === focusMonth.getMonth();
            var isSel = isSameDay(d, selectedDay);
            var isTod = isToday(d);
            var cell = new lively.morphic.Box(lively.rect(col * CELL_W, HEADER_H + DOW_H + row * CELL_H, CELL_W, CELL_H));
            cell.applyStyle({ fill: isSel ? Color.rgb(232, 73, 126) : null, borderWidth: 0,
              borderRadius: CELL_H / 2, clipMode: "hidden" });
            cell.draggingEnabled = false; cell.droppingEnabled = false; cell.grabbingEnabled = false;
            var dayLbl = new lively.morphic.Text(lively.rect(0, 3, CELL_W, CELL_H - 6), String(d.getDate()));
            dayLbl.applyStyle({ fontSize: 10, fontWeight: (isTod || isSel) ? "bold" : "normal",
              textColor: isSel ? Color.white : (isTod ? Color.rgb(232, 73, 126) : (inMonth ? Color.rgb(40, 40, 40) : Color.rgb(180, 180, 180))),
              fill: null, borderWidth: 0, align: "center", allowInput: false, selectable: false,
              clipMode: "hidden", whiteSpaceHandling: "pre" });
            dayLbl.eventsAreIgnored = true;
            cell.addMorph(dayLbl);
            cell.onMouseUp = (function (day) {
              return function (evt) {
                self._pickerSelectedDate = day;
                self._pickerMonthView = new Date(day.getFullYear(), day.getMonth(), 1);
                self._render();
                evt.stop();
                return true;
              };
            })(d);
            calBox.addMorph(cell);
          }

          // Selected-date readout + time field, to the right of the grid.
          var timeX = MARGIN + CAL_W + CAL_GAP;
          var timeW = ew - CAL_W - CAL_GAP;
          var selReadout = new lively.morphic.Text(lively.rect(timeX, calY, timeW, 16),
            MONTH_NAMES[selectedDay.getMonth()] + " " + selectedDay.getDate() + ", " + selectedDay.getFullYear());
          selReadout.applyStyle({ allowInput: false, fontSize: 11, fontWeight: "bold",
            textColor: Color.rgb(60, 60, 60), fill: null, borderWidth: 0 });
          content.addMorph(selReadout);

          var timeLblY = calY + 26;
          var timeLbl = new lively.morphic.Text(lively.rect(timeX, timeLblY, timeW, 14), "Time (24h HH:MM)");
          timeLbl.applyStyle({ allowInput: false, fontSize: 10, textColor: Color.rgb(140, 140, 140),
            fill: null, borderWidth: 0 });
          content.addMorph(timeLbl);

          var timeInp = new lively.morphic.Text(lively.rect(timeX, timeLblY + 17, timeW, 28), self._timeStr);
          timeInp.name = "eedTime";
          timeInp.beInputLine();
          timeInp.applyStyle({ allowInput: true, fontSize: 12, clipMode: "hidden",
            fixedWidth: true, fixedHeight: true, whiteSpaceHandling: "pre",
            fill: Color.rgb(252, 252, 252), borderColor: Color.rgb(200, 200, 200), borderWidth: 1, borderRadius: 4 });
          timeInp.setExtent(lively.pt(timeW, 28));
          content.addMorph(timeInp);

          y = calY + CAL_H + 10;
        })();

        // ── Location ────────────────────────────────────────────────────────
        sectionLabel("Location (optional)");
        textField("eedLocation", this._location);

        // Local mode: that the event is sealed (a soft blue box) and what the shell, or this window, said about the last try (a soft amber box), drawn inside the window
        // where the hosted one uses a browser alert (the world's frame may not). Measured on a canvas in the window's font; the Text morph wraps inside the box.
        function noteBox(str, fillRgb, ringCss, inkRgb, role) {
          var ctx = document.createElement("canvas").getContext("2d");
          ctx.font = "12px Arial, sans-serif";
          var lines = Math.max(1, Math.ceil(ctx.measureText(str).width * 1.06 / (ew - 24)));
          var bh = lines * 16 + 14;
          var b = new lively.morphic.Box(lively.rect(MARGIN, y, ew, bh));
          b.applyStyle({ fill: fillRgb, borderWidth: 0, borderRadius: 8 });
          b.draggingEnabled = false; b.droppingEnabled = false; b.grabbingEnabled = false;
          content.addMorph(b);
          var node = b.renderContext().shapeNode;
          node.style.boxShadow = "inset 0 0 0 1px " + ringCss;
          node.setAttribute("data-event", role);
          var t = new lively.morphic.Text(lively.rect(10, 6, ew - 20, lines * 16 + 6), str);
          t.applyStyle({ allowInput: false, selectable: false, fontFamily: "Arial, sans-serif", fontSize: 9, textColor: inkRgb, fill: null, borderWidth: 0 });
          t.eventsAreIgnored = true;
          t.draggingEnabled = false; t.droppingEnabled = false; t.grabbingEnabled = false;
          b.addMorph(t);
          y += bh + 8;
          return b;
        }
        if (this._local) {
          if (this._public) noteBox("Public. Anybody who can reach this host can read this event and who answered, and it cannot be taken back: an older version stays in the log.",
            Color.rgb(255, 244, 222), "#f0dcae", Color.rgb(138, 86, 10), "seal");
          else noteBox("Sealed. Only people in this constellation can read this event and who answered. The host sees that something changed, not what.",
            Color.rgb(238, 245, 255), "#c9dcf7", Color.rgb(39, 74, 128), "seal");
          if (this._note) noteBox(this._note, Color.rgb(255, 244, 222), "#f0dcae", Color.rgb(138, 86, 10), "note");
        }

        divider();

        // ── Save ─────────────────────────────────────────────────────────────
        // No separate Cancel button — the window's own title-bar close (X)
        // already discards unsaved changes, same as ConstellationSettingsDialog.js.
        var BTN_W = 96;
        if (this._local && this._eventId) {
          // taking the event away (the same question as Save, in red): only when there is an event to take away
          var rmBtn = new lively.morphic.Button(lively.rect(MARGIN, y, 120, 30), this._busy ? "Working…" : "Remove event");
          rmBtn.applyStyle({ fill: Color.rgb(253, 236, 238), borderColor: Color.rgb(240, 190, 196), borderRadius: 8,
            fontSize: 11, textColor: Color.rgb(176, 42, 55), borderWidth: 1 });
          rmBtn.setAppearanceStylingMode(false);
          rmBtn.setBorderStylingMode(false);
          rmBtn.onMouseOver = function () { rmBtn.applyStyle({ fill: Color.rgb(250, 222, 226) }); };
          rmBtn.onMouseOut = function () { rmBtn.applyStyle({ fill: Color.rgb(253, 236, 238) }); };
          rmBtn.addScript(function doAction() {
            var win = this.owner && this.owner.owner;
            if (win) win._removeLocal(this);
          });
          lively.bindings.connect(rmBtn, "fire", rmBtn, "doAction");
          if (this._busy) rmBtn.setActive(false);
          content.addMorph(rmBtn);
          rmBtn.renderContext().shapeNode.setAttribute("data-event", "remove");
        }
        var saveBtn = styledButton(lively.rect(MARGIN + ew - BTN_W, y, BTN_W, 30), this._local && this._busy ? "Saving…" : "Save", "success");
        if (this._local && this._busy) saveBtn.setActive(false);
        saveBtn.addScript(function doAction() {
          var win = this.owner && this.owner.owner;
          if (!win) return;
          win._save(this);
        });
        lively.bindings.connect(saveBtn, "fire", saveBtn, "doAction");
        content.addMorph(saveBtn);
        saveBtn.renderContext().shapeNode.setAttribute("data-event", "save");
        y += 30 + 18;

        // Grow the window (never shrink it) if content needs more room than
        // it currently has, same idiom as ConstellationSettingsDialog.js.
        var neededHeight = y + (this.contentOffset ? this.contentOffset.y : 22) + 6;
        if (neededHeight > this.getExtent().y) {
          this.setExtent(lively.pt(this.getExtent().x, neededHeight));
        }
      },

      // ─── actions ────────────────────────────────────────────────────────────

      // Local mode: the event goes to the shell (cx.eventset), which asks the person and seals it. A form fault, and whatever the shell refuses, is said in the amber box and the
      // window stays as it was; a Save that was sent closes the window and tells whoever opened it.
      _saveLocal: function _saveLocal(btn) {
        var self = this;
        if (this._busy) return;
        this._readFields();
        var title = (this._title || "").trim(), timeStr = (this._timeStr || "").trim(), location = (this._location || "").trim();
        var m = /^(\d{1,2}):(\d{2})$/.exec(timeStr);
        if (!title) this._note = "Title is required.";
        else if (!m || +m[1] > 23 || +m[2] > 59) this._note = "Time must be in 24-hour HH:MM format, for example 18:00.";
        else this._note = "";
        if (this._note) return this._render();
        var d = this._pickerSelectedDate;
        var ev = { title: title, start: this._toIsoWithOffset(new Date(d.getFullYear(), d.getMonth(), d.getDate(), +m[1], +m[2], 0, 0)) };
        if (location) ev.where = location;
        if (this._eventId) ev.of = this._eventId;
        this._send(ev);
      },

      // Local mode: take the event away (it needs an event: the button is drawn only when editing)
      _removeLocal: function _removeLocal(btn) {
        if (this._busy || !this._eventId) return;
        this._readFields();
        this._send({ remove: true, of: this._eventId });
      },

      _send: function _send(ev) {
        var self = this;
        this._busy = true;
        this._note = "";
        this._render();
        lively.identity.localIdentity.cxEventSet(this._address, ev, function (err, r) {
          self._busy = false;
          if (err || !r) {
            self._note = (err && err.message) || "The event was not changed.";
            if (self.world()) self._render();      // closed meanwhile: the sentence is not wanted anywhere
            return;
          }
          if (self.world()) self.remove();
          if (typeof self._onSaved === "function") self._onSaved(r);
        });
      },

      _save: function _save(btn) {
        if (this._local) return this._saveLocal(btn);
        var self = this;
        var content = this.get("eventContent");
        var title = (content.get("eedTitle") && content.get("eedTitle").textString || "").trim();
        var timeStr = (content.get("eedTime") && content.get("eedTime").textString || "").trim();
        var location = (content.get("eedLocation") && content.get("eedLocation").textString || "").trim();

        if (!title) { alert("Title is required."); return; }
        var m = /^(\d{1,2}):(\d{2})$/.exec(timeStr);
        if (!m || +m[1] > 23 || +m[2] > 59) {
          alert("Time must be in 24-hour HH:MM format, e.g. 18:00.");
          return;
        }
        var d = this._pickerSelectedDate;
        var startsAtDate = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +m[1], +m[2], 0, 0);
        var startsAt = this._toIsoWithOffset(startsAtDate);

        btn.setLabel("Saving…");
        btn.setActive(false);
        var base = lively.identity.did.baseUrl();
        var body = { title: title, startsAt: startsAt, location: location };
        var url, method;
        if (this._eventId) {
          url = base + "/c/" + encodeURIComponent(this._constellationName) + "/events/" + encodeURIComponent(this._eventId);
          method = "PUT";
        } else {
          url = base + "/c/" + encodeURIComponent(this._constellationName) + "/events";
          method = "POST";
        }
        fetch(url, {
          method: method,
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
          .then(function (res) {
            return res.json().then(function (respBody) {
              if (!res.ok) throw new Error(respBody.error || ("HTTP " + res.status));
              self._onSaved();
              self.remove();
            });
          })
          .catch(function (err) {
            alert("Could not save event: " + err.message);
            btn.setLabel("Save");
            btn.setActive(true);
          });
      },
    });

    lively.identity.EditEventDialog = {
      open: function (name, event, onSaved) {
        var win = lively.BuildSpec("lively.identity.EditEventDialog").createMorph();
        win.openInWorldCenter();
        win.load(name, event, onSaved);
        return win;
      },
      // See the header: the same window for a constellation read on this device. A second call for the same constellation brings the open window forward.
      openLocal: function (o) {
        var open = $world.submorphs.filter(function (m) { return m.name === "EditEventDialog"; })[0];
        if (open) {
          if (open._local && open._address === o.address) return open.comeForward();
          open.remove();
        }
        var win = lively.BuildSpec("lively.identity.EditEventDialog").createMorph();
        win.openInWorldCenter();
        win.loadLocal(o);
        return win;
      },
    };

  });
