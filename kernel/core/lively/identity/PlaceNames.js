/**
 * lively.identity.PlaceNames
 *
 * What a postcard's place is made of, for every screen that draws one (the place line on a card, the place window of the postcard editor, the lounge's map):
 * the SQUARE a six-digit Plus Code names, and the words "Near <town>" for it.
 *
 * A place is a square of 0.05 degrees (about 5.6 km tall, a little under that wide), never a point. The code is a Plus Code of six digits, such as 849VQH00+; a finer one is not
 * kept anywhere. codeOf(lat, lng) uses the SAME ARITHMETIC as the shell's keo-cxpost.js placeOf and as the geo library the kernel ships (core/lib/geo/geo-runtime.js, encodePairs), so that
 * a point never falls into one square here and into another there (the keo repository's tests/keo-cxpost-test.js compares the shell's with the library's on about 20,000 points). It
 * needs no library, so a screen may use it before the map is loaded.
 *
 * The name is worked out from the places the offline map already ships (KeoMap.places, the world's populated places, and KeoMap.bay, the finer towns of the San Francisco
 * box, which replace the world's inside that box; both are plain scripts of landing/map/, see LocalMap.js makeVectorBase). The rule: of the listed places within 6 km of the
 * middle of the square, the most populous one; when there is none that close, the nearest one. Nothing is asked of the network: the files are the package's own. When they cannot be
 * loaded, or hold no place at all, nameOf gives null and a screen says "Location <code>" instead.
 *
 * Not for: anything that must be exact. The names are a way to say roughly where, for a person; the code is what is kept.
 */

module("lively.identity.PlaceNames")
  .requires()
  .toRun(function () {

    var ALPHABET = "23456789CFGHJMPQRVWX", STEP = 0.05;
    var RE = /^[23456789CFGHJMPQRVWX]{6}00\+$/;
    var NEAR_KM = 6;
    var KM_PER_DEG = 111.32;

    // -> { lat0, lng0, latC, lngC, size } of the square a code names, or null for anything that is not exactly the code of one (the same tests as the shell's placeCell)
    function cellOf(code) {
      if (typeof code !== "string" || !RE.test(code)) return null;
      var i = [], k;
      for (k = 0; k < 6; k++) i.push(ALPHABET.indexOf(code.charAt(k)));
      if (i[0] > 8 || i[1] > 17) return null;
      var lat0 = -90 + i[0] * 20 + i[2] + i[4] * STEP, lng0 = -180 + i[1] * 20 + i[3] + i[5] * STEP;
      var cell = { lat0: lat0, lng0: lng0, latC: lat0 + STEP / 2, lngC: lng0 + STEP / 2, size: STEP };
      return codeOf(cell.latC, cell.lngC) === code ? cell : null;
    }

    // -> the six-digit code of the square a point lies in, or null for anything that is not a point
    function codeOf(lat, lng) {
      if (typeof lat !== "number" || typeof lng !== "number" || !isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90) return null;
      if (lat === 90) lat = 90 - STEP;
      while (lng < -180) lng += 360;
      while (lng >= 180) lng -= 360;
      var adjLat = lat + 90, adjLng = lng + 180, worth = [20, 1, STEP], code = "", k, d;
      for (k = 0; k < 3; k++) {
        d = Math.floor(adjLat / worth[k]); adjLat -= d * worth[k]; code += ALPHABET.charAt(d);
        d = Math.floor(adjLng / worth[k]); adjLng -= d * worth[k]; code += ALPHABET.charAt(d);
      }
      return code + "00+";
    }

    // How big the square is where it lies, in words: "a square about 5.6 km tall and 4.4 km wide" (a degree of longitude is shorter away from the equator)
    function sizeWords(code) {
      var c = cellOf(code);
      if (!c) return "";
      var tall = STEP * KM_PER_DEG, wide = tall * Math.cos(c.latC * Math.PI / 180);
      function km(x) { return (Math.round(x * 10) / 10).toFixed(1); }
      return "a square about " + km(tall) + " km tall and " + km(wide) + " km wide";
    }

    // ─── the names ──────────────────────────────────────────────────────────────

    var state = "idle";       // idle | loading | done | failed
    var waiting = [];
    var list = null;          // [{ n, lat, lng, pop }]

    function loadScript(src, done) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = function () { done(true); };
      s.onerror = function () { done(false); };
      document.head.appendChild(s);
    }

    // The world's places, with the finer box's own towns in place of the world list's inside that box (the same rule, and the same numbers, as LocalMap.js's places())
    function build() {
      var km = window.KeoMap || {}, rows = km.places || [], bay = km.bay || null, out = [], i, r;
      for (i = 0; i < rows.length; i++) {
        r = rows[i];
        if (bay && r[1] / 1000 >= bay.box[0] && r[1] / 1000 <= bay.box[2] && r[2] / 1000 >= bay.box[1] && r[2] / 1000 <= bay.box[3]) continue;
        out.push({ n: r[0], lat: r[2] / 1000, lng: r[1] / 1000, pop: r[3] * 1000 });
      }
      if (bay && bay.p) for (i = 0; i < bay.p.length; i++) {
        r = bay.p[i];
        out.push({ n: r[0], lat: r[2] / 1000, lng: r[1] / 1000, pop: r[4] * 100 || (r[3] ? 150000 : 20000) });
      }
      return out;
    }

    // The places are loaded once, from `base` (the folder of the map's data files, landing/map/ unless the page says another), then every waiting caller is told. `done` gets true when
    // there is a list of places to name by.
    function ready(base, done) {
      if (state === "done" || state === "failed") return done(state === "done");
      waiting.push(done);
      if (state === "loading") return;
      state = "loading";
      var folder = base || "landing/map/", left = 2;
      function one() {
        if (--left > 0) return;
        list = build();
        state = list.length ? "done" : "failed";
        var ws = waiting; waiting = [];
        ws.forEach(function (w) { w(state === "done"); });
      }
      // a file that is already there (the map loaded it) is not fetched again
      if (window.KeoMap && window.KeoMap.places) left--; else loadScript(folder + "map-places.js", one);
      if (window.KeoMap && window.KeoMap.bay) left--; else loadScript(folder + "map-bay.js", one);
      if (left <= 0) { left = 1; one(); }
    }

    function distKm(lat1, lng1, lat2, lng2) {
      var dy = (lat2 - lat1) * KM_PER_DEG, dx = (lng2 - lng1) * KM_PER_DEG * Math.cos((lat1 + lat2) / 2 * Math.PI / 180);
      return Math.sqrt(dx * dx + dy * dy);
    }

    // -> "Near <name>" for a square, or null when the places are not loaded (yet) or none is listed. Sync: call ready() first.
    function nameOf(code) {
      var c = cellOf(code);
      if (!c || !list || !list.length) return null;
      var best = null, bestPop = -1, nearest = null, nearestD = Infinity, i, p, d;
      for (i = 0; i < list.length; i++) {
        p = list[i];
        d = distKm(c.latC, c.lngC, p.lat, p.lng);
        if (d <= NEAR_KM && p.pop > bestPop) { best = p; bestPop = p.pop; }
        if (d < nearestD) { nearestD = d; nearest = p; }
      }
      var p2 = best || nearest;
      return p2 ? "Near " + p2.n : null;
    }

    function plainWord(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase(); }

    // The other way round: the square a town lies in, from its name as somebody wrote it ("Lisbon, PT": what follows the comma is for people and is not read; capitals and accents do not
    // matter). Of several towns of one name, the most populous. -> { name, code }, or null when none is listed or the places are not loaded (yet). Sync: call ready() first.
    function find(text) {
      var want = plainWord(String(text || "").split(",")[0]), best = null, i;
      if (!want || !list) return null;
      for (i = 0; i < list.length; i++) if ((!best || list[i].pop > best.pop) && plainWord(list[i].n) === want) best = list[i];
      return best ? { name: best.n, code: codeOf(best.lat, best.lng) } : null;
    }

    // What a screen writes for a square when it has no name: the code in words
    function plainName(code) { return "Location " + code; }

    // For a screen that wants the words now and again when the names have loaded: gives the fallback at once and the name, if there is one, in a moment.
    function label(code, base, thenDo) {
      var now = nameOf(code);
      if (now) return thenDo(now);
      thenDo(plainName(code));
      if (state === "done" || state === "failed") return;
      ready(base, function (ok) { var n = ok && nameOf(code); if (n) thenDo(n); });
    }

    lively.identity.placeNames = {
      RE: RE, STEP: STEP, NEAR_KM: NEAR_KM,
      cellOf: cellOf, codeOf: codeOf, sizeWords: sizeWords,
      ready: ready, nameOf: nameOf, find: find, plainName: plainName, label: label,
    };

  }); // end module('lively.identity.PlaceNames')
