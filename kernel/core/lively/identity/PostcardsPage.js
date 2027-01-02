/**
 * lively.identity.PostcardsPage
 *
 * A person's postcards, kept on this device: a page that fills its world, as the wiki's index fills its own. Two parts so far, the Studio, where a card is made (PostcardStudio.js), and
 * Stamps, the album of the stamps keo issues and which of them the person has. The way in is the Postcards card of the homestar (Homestar.js); at the head of the page the emblem and the
 * word "Postcards" lead back to the homestar, and the row of Mailbox, Map, Stamps and Studio is the card's own (Mailbox and Map are drawn grey: they are not built), with "+ Postcard" at the right.
 *
 * The page owns what is being made and keeps it: the card (`draft`), the person's own photos and stickers (`pictures`), the stamps they have and the limits a card is held to. All of it
 * comes from the shell's sealed store (shell/keo-studio.js, over studio.* in LocalIdentity), and every change goes back there a moment after it was made. There is no Save button, so when
 * something can't be kept the page says so and tries again; leaving the page waits for the last change (keepNow, which keo-boot.js asks before the world is replaced).
 *
 * It is DOM inside one Box that covers the window under the menu bar, and lies behind every other morph, so windows, menus and the presence panel stay on top. It is an epi morph: it
 * is never written into a saved world (nothing a person makes here may end up in one).
 *
 * Open: lively.identity.PostcardsPage.openLocal({ view: "studio" | "stamps" })
 */

module("lively.identity.PostcardsPage")
  .requires("lively.identity.PostcardArt", "lively.identity.PostcardStudio", "lively.identity.PlaceNames", "lively.identity.LocalIdentity", "lively.identity.DID")
  .toRun(function () {

    var art = lively.identity.postcardArt, el = art.el, icon = art.icon;
    var VIEWS = [{ id: "mailbox", name: "Mailbox", soon: true }, { id: "map", name: "Map", soon: true }, { id: "stamps", name: "Stamps" }, { id: "studio", name: "Studio" }];
    var KEEP_AFTER = 400, AGAIN_AFTER = 5000;          // ms: from the last change to keeping it, and from a failure to the next try

    function ensureStyle() {
      if (document.getElementById("postcards-page-style")) return;
      var s = el("style", null, [
        ".kpp { --paper: #FAF8FC; --tint: #F4F1F8; --line: #E8E6EC; --ink: #2A2438; --muted: #6C6582; --berry: #CC0057; --berrydark: #A80048; --soft: #FDEBF3; --berryink: #B3004C;",
        "  position: absolute; inset: 0; overflow-x: hidden; overflow-y: auto; scrollbar-width: thin; background: var(--paper); color: var(--ink); font-family: 'Atkinson Hyperlegible', Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.35; text-align: left; cursor: default; }",
        ".kpp, .kpp * { box-sizing: border-box; }",
        ".kpp button { font-family: inherit; cursor: pointer; transition: transform 150ms cubic-bezier(.22,1.35,.36,1), background-color 140ms, border-color 140ms, color 140ms; } .kpp button:active:not(:disabled) { transform: scale(.97); } .kpp button:disabled { cursor: default; opacity: .5; }",
        ".kpp button:focus-visible, .kpp select:focus-visible, .kpp input[type=checkbox]:focus-visible { outline: 2px solid var(--berry); outline-offset: 2px; }",
        // the menu bar is above the page, the presence panel lies over its lower right corner
        ".kpp-in { container: kpp / inline-size; max-width: 1280px; margin: 0 auto; padding: 68px 24px 96px; } .kpp-in.stamps { max-width: 1160px; }",
        ".kpp-top { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; padding: 13px 20px; border: 1px solid var(--line); border-radius: 14px; background: #fff; } .kpp-top > .kpp-home { display: inline-flex; align-items: center; gap: 8px; padding: 0 6px 0 0; border: none; border-radius: 99px; background: none; color: inherit; font-size: 16px; font-weight: 700; text-align: left; } .kpp-top > .kpp-home svg { width: 40px; height: 28px; }",
        // each entry is an outline of its own colour (--pc) with its words in --pt, white inside; under the pointer it takes 6% of its colour: the homestar's Postcards card draws the same four (Homestar.js POSTCARDS_ENTRIES)
        ".kpp-views { display: flex; flex-wrap: wrap; gap: 8px; } .kpp-views button { --pc: var(--berry); --pt: var(--berry); padding: 6px 15px; border: 1px solid var(--pc); border-radius: 99px; background: #fff; color: var(--pt); font-size: 13px; font-weight: 700; } .kpp-views button:hover { background: color-mix(in srgb, var(--pc) 6%, #fff); }",
        ".kpp-views button[data-tab=mailbox] { --pc: #1D4ED8; --pt: #1D4ED8; } .kpp-views button[data-tab=map] { --pc: #2F9E5B; --pt: #1F7A45; } .kpp-views button[data-tab=stamps] { --pc: #CC0057; --pt: #CC0057; } .kpp-views button[data-tab=studio] { --pc: #673AB7; --pt: #673AB7; }",
        // the open one alone is marked: 10% of its colour inside and a 2 px outline (the padding gives up the px the outline gains, so no pill changes size); no ring
        ".kpp-views button.on, .kpp-views button.on:hover { padding: 5px 14px; border-width: 2px; background: color-mix(in srgb, var(--pc) 10%, #fff); }",
        // an entry that is not built yet: its outline, drawn pale, white inside whatever the pointer does, and a press does nothing
        ".kpp-views button.soon, .kpp-views button.soon:hover { background: #fff; opacity: .45; cursor: default; } .kpp-views button.soon:active { transform: none; }",
        ".kpp-new { margin-left: auto; padding: 6px 16px; font-size: 13px; }",
        ".kpp-view { padding: 22px 0; animation: kpp-in 190ms ease-out both; } @keyframes kpp-in { from { opacity: 0; translate: 0 6px; } }",
        ".kpp-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 13px; border-bottom: 1px solid var(--line); } .kpp-names { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; } .kpp-head h1 { margin: 0; font-size: 24px; line-height: 1.1; font-weight: 700; } .kpp-count { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }",
        ".kpp-seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 9px; background: var(--tint); } .kpp-seg button { padding: 6px 13px; border: none; border-radius: 7px; background: none; color: var(--muted); font-size: 13px; white-space: nowrap; } .kpp-seg button:hover { color: var(--ink); } .kpp-seg button.on { background: #fff; color: var(--ink); font-weight: 700; box-shadow: 0 1px 2px rgba(23,23,27,.1); }",
        ".kpp-sheet { border: 1px solid var(--line); border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(23,23,27,.04), 0 8px 24px rgba(23,23,27,.05); }",
        ".kpp-pill { display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 8px 17px; border: none; border-radius: 99px; background: var(--berry); color: #fff; font-size: 13.5px; font-weight: 700; } .kpp-pill:hover:not(:disabled) { background: var(--berrydark); } .kpp-pill.wide { width: 100%; padding: 11px 17px; font-size: 14px; }",
        ".kpp-chips { display: flex; flex-wrap: wrap; gap: 6px; } .kpp-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border: 1px solid var(--line); border-radius: 99px; background: #fff; color: var(--muted); font-size: 12.5px; white-space: nowrap; } .kpp-chip:hover { color: var(--ink); border-color: rgba(42,36,56,.28); } .kpp-chip.on { border-color: var(--berry); background: var(--soft); color: var(--berryink); font-weight: 700; }",
        ".kpp-input { width: 100%; padding: 9px 12px; border: 1px solid var(--line); border-radius: 10px; background: #fff; color: var(--ink); font: inherit; font-size: 14px; outline: none; user-select: text; -webkit-user-select: text; } .kpp-input::placeholder { color: #8d87a0; } .kpp-input:focus { border-color: var(--berry); box-shadow: 0 0 0 1px var(--berry); } .kpp-input.bad { border-color: var(--berry); } .kpp-input.small { width: 190px; padding: 5px 10px; font-size: 13px; }",
        ".kpp-warn { display: block; margin: 0 0 10px; padding: 9px 12px; border: 1px solid #f0d9a8; border-radius: 10px; background: #fff7e6; color: #5e3f08; font-family: inherit; font-size: 13px; line-height: 1.4; }",
        ".kpp-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); border: 0; }",
        ".kpp-wait { padding: 60px 0; text-align: center; color: var(--muted); } .kpp-wait .kpp-warn { display: inline-block; text-align: left; }",

        // the album
        ".kpa-bar { width: 150px; height: 6px; border-radius: 9px; overflow: hidden; background: #ECE8F2; align-self: center; } .kpa-bar i { display: block; height: 100%; border-radius: 9px; background: var(--berry); }",
        ".kpa-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 14px; }",
        ".kpa-tier i { width: 8px; height: 8px; border-radius: 50%; } .kpa-tier small { font-size: 12px; font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }",
        ".kpa-tier.Common i { background: #6B7280; } .kpa-tier.Rare i { background: #1D4ED8; } .kpa-tier.Legendary i { background: #D97706; }",
        ".kpa-tier.Common.on { background: #F3F4F6; border-color: #9CA3AF; color: var(--ink); } .kpa-tier.Rare.on { background: #EFF6FF; border-color: #3B82F6; color: #1E40AF; } .kpa-tier.Legendary.on { background: #FEF3C7; border-color: #D97706; color: #92400E; }",
        ".kpa-sel { padding: 5px 10px; border: 1px solid var(--line); border-radius: 99px; background: #fff; color: var(--muted); font-family: inherit; font-size: 12.5px; }",
        ".kpa-split { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; margin-top: 16px; align-items: start; } @container kpp (min-width: 860px) { .kpa-split { grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); } .kpa-sheet { position: sticky; top: 64px; } }",
        ".kpa-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; } @container kpp (min-width: 520px) { .kpa-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } } @container kpp (min-width: 720px) { .kpa-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }",
        ".kpa-one { display: flex; flex-direction: column; align-items: center; min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: #fff; color: var(--ink); text-align: center; } .kpa-one.Rare { background: linear-gradient(#F8FBFF, #fff); border-color: #BFDBFE; } .kpa-one.Legendary { background: linear-gradient(#FFFBF0, #fff); border-color: #F5C877; } .kpa-one:hover { border-color: rgba(42,36,56,.35); } .kpa-one.on { border-color: var(--berry); box-shadow: 0 0 0 1px rgba(204,0,87,.25); }",
        ".kpa-one > b { width: 100%; margin-top: 10px; font-size: 14px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .kpa-one > small { margin: 2px 0 7px; font-size: 12px; color: var(--muted); }",
        ".kpa-rare { display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px; border-radius: 99px; border: 1px solid; font-size: 12px; font-weight: 700; } .kpa-rare.Common { background: #F3F4F6; color: #4B5563; border-color: #E5E7EB; } .kpa-rare.Rare { background: #EFF6FF; color: #1D4ED8; border-color: #BFDBFE; } .kpa-rare.Legendary { background: #FEF3C7; color: #92400E; border-color: #FCD34D; }",
        ".kpa-sheet { overflow: hidden; } .kpa-strip { height: 6px; } .kpa-strip.Common { background: #9CA3AF; } .kpa-strip.Rare { background: #1D4ED8; } .kpa-strip.Legendary { background: linear-gradient(90deg, #D97706, #F59E0B, #B45309); }",
        ".kpa-in { padding: 18px 16px 16px; } .kpa-face { display: flex; flex-direction: column; align-items: center; padding-bottom: 16px; border-bottom: 1px solid var(--line); text-align: center; } .kpa-face > small { margin-top: 12px; font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--muted); } .kpa-face h2 { margin: 3px 0 8px; font-size: 20px; line-height: 1.2; }",
        ".kpa-in dl { margin: 0; } .kpa-in dl div { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--line); } .kpa-in dt { color: var(--muted); } .kpa-in dd { margin: 0; text-align: right; display: inline-flex; align-items: center; gap: 5px; } .kpa-in dd.yes { color: var(--berryink); font-weight: 700; }",
        ".kpa-story { margin: 12px 0 16px; font-size: 13px; line-height: 1.5; color: var(--muted); } .kpa-none { padding: 48px 16px; border: 1px dashed #d5d0de; border-radius: 12px; text-align: center; } .kpa-none p { margin: 0 0 8px; }",
      ].concat(lively.identity.postcardStudio.CSS, [
        "@media (prefers-reduced-motion: reduce) { .kpp-view { animation: none; } .kpp button { transition: none; } }",
      ]).join("\n"));
      s.id = "postcards-page-style";
      document.head.appendChild(s);
    }

    // ─── the album ──────────────────────────────────────────────────────────────

    var RARITY = ["Common", "Rare", "Legendary"];
    var SORTS = [{ id: "high", name: "Rarity: High–Low" }, { id: "low", name: "Rarity: Low–High" }, { id: "no", name: "Catalog Order" }];
    var HAVE = [{ id: "all", name: "All" }, { id: "got", name: "Collected" }, { id: "missing", name: "Missing" }];

    function Album(page) {
      this.page = page;
      this.rarity = "all"; this.have = "all"; this.series = "all"; this.sort = 0;
      this.at = null;                // the stamp the sheet shows
      this.node = el("section", "kpa", null, { "aria-label": "Stamps" });
      this.draw();
    }
    Album.prototype = {
      constructor: Album,
      close: function () {},
      got: function (s) { return this.page.stamps.indexOf(s.id) >= 0; },
      // what the filters leave, in the order that was asked for (stamps of one rarity stay in the catalogue's order)
      shown: function () {
        var self = this, way = SORTS[this.sort].id;
        var l = art.STAMPS.filter(function (s) {
          return (self.rarity === "all" || s.rarity === self.rarity) && (self.series === "all" || s.series === self.series) && (self.have === "all" || self.got(s) === (self.have === "got"));
        });
        if (way !== "no") l.sort(function (a, b) { return (way === "high" ? -1 : 1) * (RARITY.indexOf(a.rarity) - RARITY.indexOf(b.rarity)); });
        return l;
      },
      draw: function () {
        var self = this, root = this.node, had = root.contains(document.activeElement) && document.activeElement.getAttribute("data-k"), all = art.STAMPS, mine = all.filter(function (s) { return self.got(s); }).length;
        var l = this.shown(), at = l.filter(function (s) { return s.id === self.at; })[0] || l[0] || (this.at ? art.find(all, this.at) : all[0]);
        root.replaceChildren();
        function set(key, to) { return function () { self[key] = to; self.draw(); }; }

        var head = el("div", "kpp-head"), names = el("div", "kpp-names"), part = Math.round(mine / all.length * 100), bar = el("div", "kpa-bar", null, { "aria-hidden": "true" });
        names.appendChild(el("h1", null, "Stamps"));
        names.appendChild(el("span", "kpp-count", mine + "/" + all.length + " · " + part + "%"));
        bar.appendChild(el("i")).style.width = part + "%";
        names.appendChild(bar);
        head.appendChild(names);
        head.appendChild(el("span", "kpp-count", mine < all.length ? "New stamps come on postcards people send you" : "You have them all"));
        root.appendChild(head);

        var row = el("div", "kpa-row"), chips = el("div", "kpp-chips", null, { role: "group", "aria-label": "Rarity" });
        ["all"].concat(RARITY).forEach(function (r) {
          var of = all.filter(function (s) { return r === "all" || s.rarity === r; }), on = self.rarity === r, b = el("button", "kpp-chip kpa-tier " + r + (on ? " on" : ""), null, { "aria-pressed": String(on), "data-k": "r-" + r });
          if (r !== "all") b.appendChild(el("i"));
          b.appendChild(el("span", null, r === "all" ? "All Tiers" : r));
          b.appendChild(el("small", null, of.filter(function (s) { return self.got(s); }).length + "/" + of.length));
          b.addEventListener("click", set("rarity", r));
          chips.appendChild(b);
        });
        row.appendChild(chips);
        var way = SORTS[this.sort], sort = el("button", "kpp-chip", null, { "data-k": "sort", "aria-label": "Sort stamps (now " + way.name + ")" });
        sort.appendChild(icon("sort", 16)); sort.appendChild(el("span", null, way.name));
        sort.addEventListener("click", set("sort", (this.sort + 1) % SORTS.length));
        row.appendChild(sort);
        root.appendChild(row);

        row = el("div", "kpa-row");
        var seg = el("div", "kpp-seg", null, { role: "group", "aria-label": "Which stamps" });
        HAVE.forEach(function (h) {
          var on = self.have === h.id, b = el("button", on ? "on" : null, h.name, { "aria-pressed": String(on), "data-k": "h-" + h.id });
          b.addEventListener("click", set("have", h.id));
          seg.appendChild(b);
        });
        row.appendChild(seg);
        var pick = el("select", "kpa-sel", null, { "aria-label": "Series", "data-k": "series" }), series = [];
        all.forEach(function (s) { if (series.indexOf(s.series) < 0) series.push(s.series); });
        ["all"].concat(series).forEach(function (x) { pick.appendChild(el("option", null, x === "all" ? "All Series" : x + " Series", { value: x })); });
        pick.value = this.series;
        pick.addEventListener("change", function () { self.series = pick.value; self.draw(); });
        row.appendChild(pick);
        root.appendChild(row);

        var split = el("div", "kpa-split"), left = el("div");
        if (!l.length) {
          var none = el("div", "kpa-none"), again = el("button", "kps-link", "Show all stamps", { "data-k": "again" });
          none.appendChild(el("p", null, "No stamps match these filters."));
          again.addEventListener("click", function () { self.rarity = self.have = self.series = "all"; self.draw(); });
          none.appendChild(again);
          left.appendChild(none);
        } else {
          var grid = left.appendChild(el("div", "kpa-grid"));
          l.forEach(function (s) {
            var on = s === at, b = el("button", "kpa-one " + s.rarity + (on ? " on" : ""), null, { "aria-pressed": String(on), "aria-label": s.name + ", " + s.rarity + ", " + (self.got(s) ? "collected" : "not collected"), "data-k": "s-" + s.id, "data-stamp": s.id });
            b.appendChild(art.stamp(s.id, { got: self.got(s) }));
            b.appendChild(el("b", null, s.name));
            b.appendChild(el("small", null, s.no));
            b.appendChild(rare(s));
            b.addEventListener("click", function () {
              self.at = s.id;
              self.draw();
              // in a narrow window the sheet is below all the stamps: what was asked for is brought into view
              var about = root.querySelector(".kpa-sheet");
              if (about.getBoundingClientRect().top >= about.previousSibling.getBoundingClientRect().bottom) about.scrollIntoView({ block: "center" });
            });
            grid.appendChild(b);
          });
        }
        split.appendChild(left);
        split.appendChild(this.sheet(at));
        root.appendChild(split);
        if (had) { var n = root.querySelector('[data-k="' + had + '"]'); if (n) n.focus({ preventScroll: true }); }
      },
      // One stamp, looked at closely
      sheet: function (s) {
        var page = this.page, got = this.got(s), box = el("aside", "kpp-sheet kpa-sheet", null, { "aria-label": "About " + s.name, "data-pc": "stamp" }), into = el("div", "kpa-in"), face = el("div", "kpa-face"), dl = el("dl");
        box.appendChild(el("div", "kpa-strip " + s.rarity));
        face.appendChild(art.stamp(s.id, { got: got })).style.width = "150px";
        face.appendChild(el("small", null, s.no + " · " + s.series));
        face.appendChild(el("h2", null, s.name));
        face.appendChild(rare(s));
        into.appendChild(face);
        function line(k, v, mark) { var d = el("div"), dd = el("dd", mark ? "yes" : null); if (mark) dd.appendChild(icon(mark, 15)); dd.appendChild(el("span", null, v)); d.appendChild(el("dt", null, k)); d.appendChild(dd); dl.appendChild(d); }
        line("Region", s.region);
        line("Denomination", s.value);
        line("Issue year", String(s.year));
        line("Status", got ? "In your album" : "Not collected", got ? "check" : null);
        if (got) line("From", "Your starter set");
        into.appendChild(dl);
        into.appendChild(el("p", "kpa-story", s.story));
        if (got) {
          var use = el("button", "kpp-pill wide", "Use on a Postcard", { "data-k": "use" });
          use.addEventListener("click", function () { page.draft.stamp = s.id; page.changed(); page.show("studio", "stamp"); });
          into.appendChild(use);
        } else into.appendChild(el("p", "kpa-story", "You get it when somebody sends you a postcard that carries it."));
        box.appendChild(into);
        return box;
      },
    };
    function rare(s) { return el("span", "kpa-rare " + s.rarity, s.rarity); }

    // ─── the page ───────────────────────────────────────────────────────────────

    // into: the element it fills. The page is an element of its own in there, because the kernel writes the overflow and the padding of a morph's own element itself.
    function Page(into, view) {
      this.root = into.appendChild(el("div", "kpp"));
      this.view = view === "stamps" ? "stamps" : "studio";
      this.draft = null;             // the card being made; null until the shell has answered
      this.pictures = {};            // id -> { id, role, tray, w, h, url }
      this.order = [];               // the ids, in the order they were added
      this.stamps = [];
      this.limits = null;
      this.from = { name: "", webid: "" };
      this.placesRead = null;        // null until the map's towns were asked for and answered, then whether there are any
      this.trouble = "";             // why the card could not be kept, while it could not
      this.dirty = false;
      this.part = null;              // the Studio or the album that is drawn
      this.build();
      this.read();
    }
    Page.prototype = {
      constructor: Page,

      build: function () {
        var self = this, root = this.root;
        ensureStyle();
        this.inside = root.appendChild(el("div", "kpp-in"));
        var top = this.inside.appendChild(el("header", "kpp-top")), home = top.appendChild(el("button", "kpp-home", null, { "data-k": "home", "aria-label": "Postcards, back to your homestar", title: "Back to your homestar" }));
        home.appendChild(art.wave()); home.appendChild(el("span", null, "Postcards"));
        home.addEventListener("click", function () { self.leave(); });
        this.tabs = art.tabs(VIEWS, { cls: "kpp-views", label: "Postcards", pick: function (id) { self.show(id); } });
        top.appendChild(this.tabs.node);
        this.tabs.set(this.view);
        // the card that is being made, at its first tab
        top.appendChild(el("button", "kpp-pill kpp-new", "+ Postcard", { "data-k": "plus" })).addEventListener("click", function () { self.show("studio", "collage"); });
        this.body = this.inside.appendChild(el("div", "kpp-view"));
        this.body.appendChild(el("p", "kpp-wait", "Opening your postcards …"));
      },

      // Back to the homestar: a world of its own. What was changed in the last moments is kept first (the shell waits for it, keo-boot.js), and a move that cannot be made stops here and says why.
      // A second press while the move is on does nothing.
      leave: function () {
        var local = lively.identity.localIdentity, self = this;
        if (this.leaving) return;
        this.leaving = true;
        local.go("homestar", undefined, function (err) {
          self.leaving = false;
          if (err) $world.setStatusMessage(err.message || String(err), Color.red, 5);
        });
      },

      // Asks the shell for what this identity has here, then draws
      read: function () {
        var self = this, local = lively.identity.localIdentity;
        local.studioOpen(function (err, s) {
          if (err) {
            var box = el("div", "kpp-wait"), again = el("button", "kpp-pill", "Try again");
            box.appendChild(el("p", "kpp-warn", "Your postcards could not be opened: " + (err.message || err), { role: "alert" }));
            again.addEventListener("click", function () { self.body.replaceChildren(el("p", "kpp-wait", "Opening your postcards …")); self.read(); });
            box.appendChild(el("div")).appendChild(again);
            self.body.replaceChildren(box);
            return;
          }
          self.stamps = s.stamps;
          self.limits = s.limits;
          s.pictures.forEach(function (p) { self.hold(p, new Blob([p.bytes], { type: p.mime })); });
          self.draft = s.draft || lively.identity.postcardStudio.newCard(s.stamps[0]);
          self.from = { name: lively.identity.did.displayHandle() || "", webid: "" };
          self.show(self.view, null, s.note);
          // the webID a card says it came from: the first one the person holds
          local.hostRecords(function (e, list) {
            var mine = (!e && list || []).filter(function (r) { return r.status === "active"; })[0];
            if (!mine) return;
            self.from.webid = mine.address;
            if (self.part && self.part.drawBack) self.part.drawBack();
          });
        });
      },

      // Shows the Studio (with one of its tabs open) or the album
      show: function (view, tab, note) {
        if (!this.draft) return;
        this.view = view;
        if (this.part) this.part.close();
        this.part = view === "stamps" ? new Album(this) : lively.identity.postcardStudio.create(this);
        this.inside.classList.toggle("stamps", view === "stamps");
        this.tabs.set(view);
        this.body.replaceChildren(this.part.node);
        if (view === "studio") {
          if (note) this.part.notes.card = note;
          this.part.show(tab || "collage");
          if (this.trouble) this.part.keeping(this.trouble);
        }
        this.root.scrollTop = 0;
        lively.identity.localIdentity.studioHere(view, function () { /* only where a refresh comes back to */ });
      },

      // ─── the person's pictures ────────────────────────────────────────────────

      hold: function (p, blob) {
        this.pictures[p.id] = { id: p.id, role: p.role, tray: p.tray, w: p.w, h: p.h, url: URL.createObjectURL(blob) };
        this.order.push(p.id);
      },
      // the ids of the photos or of the stickers the person keeps to choose from
      tray: function (role) { var self = this; return this.order.filter(function (id) { var p = self.pictures[id]; return p.role === role && p.tray; }); },
      add: function (role, blob, thenDo) {
        var self = this;
        blob.arrayBuffer().then(function (buf) {
          lively.identity.localIdentity.studioAdd(role, new Uint8Array(buf), function (err, p) {
            if (err) return thenDo(err);
            self.hold(p, blob);
            thenDo(null, p.id);
          });
        }, thenDo);
      },
      // Out of the tray. What is on the card stays on it, so the card has to be kept first: the shell goes by the one it has.
      takeAway: function (id, thenDo) {
        var self = this;
        this.keepNow().then(function () {
          lively.identity.localIdentity.studioRemove(id, function (err, stillOn) {
            if (err) return thenDo(err);
            if (!self.pictures[id]) return thenDo(null);       // pressed twice: it is gone already
            if (stillOn) self.pictures[id].tray = false;
            else {
              URL.revokeObjectURL(self.pictures[id].url);
              delete self.pictures[id];
              self.order.splice(self.order.indexOf(id), 1);
            }
            thenDo(null);
          });
        }, thenDo);
      },

      // ─── keeping the card ─────────────────────────────────────────────────────

      // The card was changed: it is kept when nothing more has changed for a moment
      changed: function () {
        var self = this;
        this.dirty = true;
        if (!this.trouble && this.part && this.part.keeping) this.part.keeping("");       // what was said when the page opened has been read by now
        clearTimeout(this.timer);
        this.timer = setTimeout(function () { self.keepNow().catch(function () { /* said on the page, and tried again */ }); }, KEEP_AFTER);
      },
      newCard: function () {
        this.draft = lively.identity.postcardStudio.newCard(this.stamps[0]);
        this.changed();
      },
      // -> a promise of the card being kept as it is now; it fails with the reason when it can't be
      keepNow: function () {
        var self = this;
        clearTimeout(this.timer);
        if (this.keeping) return this.keeping.then(function () { return self.keepNow(); }, function () { return self.keepNow(); });
        if (!this.dirty) return Promise.resolve();
        this.dirty = false;
        this.keeping = new Promise(function (ok, no) {
          lively.identity.localIdentity.studioSave(JSON.parse(JSON.stringify(self.draft)), function (err) { if (err) no(err); else ok(); });
        }).then(function () { self.keeping = null; self.tell(""); }, function (err) {
          self.keeping = null;
          self.dirty = true;
          clearTimeout(self.timer);
          self.timer = setTimeout(function () { self.keepNow().catch(function () {}); }, AGAIN_AFTER);
          self.tell("Your card could not be kept: " + (err.message || err));
          throw err;
        });
        return this.keeping;
      },
      tell: function (why) {
        if (this.trouble === why) return;
        this.trouble = why;
        if (this.part && this.part.keeping) this.part.keeping(why);
      },

      // The towns of the offline map, for where a card is sent from: read when they are first wanted
      readPlaces: function () {
        var self = this;
        if (this.placesRead !== null || this.readingPlaces) return;
        this.readingPlaces = true;
        lively.identity.placeNames.ready(null, function (ok) {
          self.placesRead = ok;
          if (self.part && self.part.placesCame) self.part.placesCame();
        });
      },
    };

    // ─── the morph that holds it ────────────────────────────────────────────────

    lively.morphic.Box.subclass("lively.identity.PostcardsPageMorph",

    "settings", {
      isEpiMorph: true,
      doNotSerialize: ["page"],
    },

    "initialization", {
      initialize: function ($super, view) {
        $super(lively.rect(0, 0, 100, 100));
        this.setName("PostcardsPage");
        this.setFill(Color.rgb(250, 248, 252));
        this.setBorderWidth(0);
        this.disableDragging();
        this.disableGrabbing();
        this.disableDropping();
        this.page = new Page(this.renderContext().shapeNode, view);
      },
      // As large as what can be seen of the world, and under everything else in it
      fill: function () {
        var self = this;
        function fit() { var b = $world.visibleBounds(); self.setPosition(b.topLeft()); self.setExtent(b.extent()); }
        this.openInWorld(lively.pt(0, 0));
        fit();
        this.sendToBack();
        window.addEventListener("resize", fit);      // for as long as this world: the page is never taken out of it, leaving is another world
      },
    });

    // The menu bar names the world: here it says what this page is
    function nameWorld() {
      var left = 25;
      (function tryIt() {
        var bar = typeof $world !== "undefined" && $world && $world.get(/^MenuBar/), entry = bar && (bar.submorphs || []).find(function (m) { return m.name === "WorldNameMenuBarEntry"; });
        if (!entry) { if (left-- > 0) setTimeout(tryIt, 200); return; }
        entry.currentWorldDisplayName = function () { return "Postcards"; };
        entry.update();
      })();
    }

    lively.identity.PostcardsPage = {
      current: null,            // the page's morph, one per world
      openLocal: function (opts) {
        var m = this.current = new lively.identity.PostcardsPageMorph((opts || {}).view);
        m.fill();
        nameWorld();
        return m;
      },
      // What was changed in the last moments, kept before the world is left. A promise; it fails with the reason when it can't be.
      keepNow: function () { return this.current ? this.current.page.keepNow() : Promise.resolve(); },
    };

  }); // end module('lively.identity.PostcardsPage')
