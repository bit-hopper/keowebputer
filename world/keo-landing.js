// keo landing page, WORLD side: what a signed-out person sees. A plain HTML layer (landing/landing.css, a fixed 1920 x 1168 composition
// scaled to fit the window) laid over the blank world, on a moving water background (landing/water.js, night or day, switched by a button
// and remembered on this device), a pixel-block title the pointer breaks up (landing/title.js) and a sparkle trail behind the pointer
// (landing/trail.js). All three are optional: if a file does not load, the page is drawn without it. It is not a saved world and holds no morphs of its own, but it cannot do without
// the world: the sign-in and create dialogs are the kernel's morphic dialogs (they ask the shell for the identity ceremonies, never this
// page), and three things on it are the kernel's own and are only given a place here:
//   the map (lively.identity.LocalMap) and the sky widget (lively.identity.SkyWidget): plain elements the kernel fills; they are mounted in
//     this layer, which sits in the world's originNode like the old page's, so a dialog opened later draws over them;
//   the Musicpod (lively.media.Musicpod): a morph, added to the world and given the place and size the layer's scale asks for.
//   the cartridge: a click loads femtoBoy (landing/femtoboy/, the package's own copy of the emulator) into a panel over the page, and
//     "Take it out" removes it again. It is plain DOM like the rest of the layer; the emulator is not loaded until the cartridge is clicked.
// Not on the page yet, on purpose, because what it would promise does not exist in this package: the line that opens the Spellbook
// (the manual is a private document).
// Started by world/keo-boot.js when the shell says nobody is signed in. If it throws, the boot code falls back to the blank world with the
// sign-in dialog open, so a package can always be entered.
(function () {
  'use strict';

  var W = 1920, H = 1168;   // 1168: the map band is 380 high (it was 292)
  // Where the Musicpod sits on the stage, and the size it is drawn at (the design's 0.62 of the player's 320 x 600), in stage pixels.
  var POD = { x: 1667, y: 590, scale: 0.62 };

  // The Webputer mark's tape: a torn strip of pink paper with two creases (a picture only; the name is printed over it as text)
  var TAPE =
    '<svg viewBox="0 0 360 114" preserveAspectRatio="none" aria-hidden="true">' +
      '<defs>' +
        '<linearGradient id="kl-tape-fill" x1="0%" y1="15%" x2="100%" y2="85%"><stop offset="0%" stop-color="#FCDCEB" stop-opacity="0.95"/><stop offset="28%" stop-color="#F8C8DF" stop-opacity="0.93"/><stop offset="56%" stop-color="#FBD7E8" stop-opacity="0.94"/><stop offset="84%" stop-color="#F5BFD9" stop-opacity="0.92"/><stop offset="100%" stop-color="#FAD2E5" stop-opacity="0.94"/></linearGradient>' +
        '<linearGradient id="kl-tape-crease-l" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="rgba(182,82,132,0)"/><stop offset="40%" stop-color="rgba(182,82,132,0.4)"/><stop offset="56%" stop-color="rgba(255,246,251,0.78)"/><stop offset="100%" stop-color="rgba(255,246,251,0)"/></linearGradient>' +
        '<linearGradient id="kl-tape-crease-r" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="rgba(255,246,251,0)"/><stop offset="38%" stop-color="rgba(255,246,251,0.72)"/><stop offset="58%" stop-color="rgba(176,76,126,0.42)"/><stop offset="100%" stop-color="rgba(176,76,126,0)"/></linearGradient>' +
        '<filter id="kl-tape-grain" x="0%" y="0%" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="3" seed="14" result="noise"/><feColorMatrix type="matrix" values="0 0 0 0 0.85  0 0 0 0 0.45  0 0 0 0 0.65  0 0 0 0.14 0" in="noise" result="pinkNoise"/><feComposite in="pinkNoise" in2="SourceGraphic" operator="atop"/></filter>' +
        '<clipPath id="kl-tape-clip"><path d="M 16 14 C 48 13, 76 15, 102 18 C 142 16, 224 14, 276 14 C 304 12, 328 9, 344 10 L 342 15 L 347 19 L 343 24 L 349 30 L 344 36 L 351 42 L 345 48 L 352 54 L 346 61 L 350 67 L 344 74 L 348 80 L 343 87 L 346 94 L 341 98 C 324 99, 314 98, 304 102 C 292 104, 240 100, 192 102 C 160 103, 140 106, 126 105 C 112 103, 92 100, 62 99 C 38 99, 22 98, 12 97 L 15 91 L 10 85 L 16 79 L 9 73 L 15 66 L 11 59 L 17 53 L 12 46 L 18 40 L 13 33 L 19 27 L 13 21 Z"/></clipPath>' +
      '</defs>' +
      '<g clip-path="url(#kl-tape-clip)">' +
        '<path d="M 0 0 H 360 V 114 H 0 Z" fill="url(#kl-tape-fill)" filter="url(#kl-tape-grain)"/>' +
        '<path d="M 12 15 Q 180 18 346 11" fill="none" stroke="rgba(255,248,252,0.55)" stroke-width="2"/>' +
        '<path d="M 12 96 Q 134 105 344 97" fill="none" stroke="rgba(196,102,148,0.35)" stroke-width="1.8"/>' +
        '<path d="M 96 14 C 104 38, 112 68, 128 106" fill="none" stroke="url(#kl-tape-crease-l)" stroke-width="12" stroke-linecap="round"/>' +
        '<path d="M 98 15 C 106 39, 114 69, 129 105" fill="none" stroke="rgba(164,64,114,0.44)" stroke-width="1.7"/>' +
        '<path d="M 101 15 C 109 39, 117 69, 132 105" fill="none" stroke="rgba(255,247,252,0.72)" stroke-width="1.4"/>' +
        '<path d="M 278 13 C 286 41, 294 70, 305 102" fill="none" stroke="url(#kl-tape-crease-r)" stroke-width="12" stroke-linecap="round"/>' +
        '<path d="M 276 13 C 284 41, 292 70, 303 101" fill="none" stroke="rgba(255,247,252,0.74)" stroke-width="1.5"/>' +
        '<path d="M 279 13 C 287 41, 295 70, 306 102" fill="none" stroke="rgba(164,64,114,0.42)" stroke-width="1.7"/>' +
        '<path d="M 38 64 Q 145 60 250 66" fill="none" stroke="rgba(255,245,250,0.3)" stroke-width="1"/>' +
      '</g>' +
    '</svg>';
  // The golden star over the last letter of the title: a fat five-pointed star whose points and dips are rounded off by a wide stroke with round
  // joins (the soft look of the design's star), a light middle and an amber rim.
  function starPath() {
    var pts = [];
    for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 5.7 : 9.8; pts.push((12 + Math.cos(a) * r).toFixed(2) + ' ' + (12.7 + Math.sin(a) * r).toFixed(2)); }
    return 'M' + pts.join('L') + 'Z';
  }
  var STAR = '<svg class="kl-star" viewBox="0 0 24 24" aria-hidden="true"><defs><radialGradient id="kl-star-fill" cx="42%" cy="38%" r="68%"><stop offset="0%" stop-color="#ffe98a"/><stop offset="50%" stop-color="#fbc93a"/><stop offset="100%" stop-color="#f1a21c"/></radialGradient></defs>' +
    '<path d="' + starPath() + '" fill="url(#kl-star-fill)" stroke="#f2a71f" stroke-width="3" stroke-linejoin="round"/></svg>';
  var SUN = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.6" fill="currentColor" stroke="none"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></svg>';
  var MOON = '<svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.6 14.6A8.8 8.8 0 0 1 9.4 3.4a9 9 0 1 0 11.2 11.2z"/></svg>';
  var DOOR = '<svg width="22" height="28" viewBox="0 0 22 28" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M 7.5 21.0 H 4.55 A 3.1 3.1 0 0 1 1.45 17.9 V 4.75 A 3.1 3.1 0 0 1 4.55 1.65 H 18.2 A 1.45 1.45 0 0 1 19.65 3.1"/><path d="M 9.08 6.88 L 18.02 2.62 Q 19.65 1.85 19.65 3.65 L 19.65 19.2 Q 19.65 21.0 18.02 21.77 L 9.08 26.03 Q 7.45 26.8 7.45 25.0 L 7.45 9.45 Q 7.45 7.65 9.08 6.88 Z"/><path d="M 11.4 13.85 V 16.15" stroke-width="2.35"/></svg>';

  var TITLE_TEXT = 'travel back to the future';
  var THEME_KEY = 'keo-landing-theme';

  var TEMPLATE =
    '<div class="kl-stage">' +
      '<header class="kl-top">' +
        '<div class="kl-tape" role="img" aria-label="keo Webputer">' + TAPE + '<span class="kl-tape-kicker" aria-hidden="true">keo <span class="kl-ribbon">\uD83C\uDF80</span></span><span class="kl-tape-name" aria-hidden="true">Webputer</span></div>' +
        '<div class="kl-tools">' +
          '<button class="kl-tool kl-theme" type="button" data-kl-act="theme" aria-pressed="false"></button>' +
          '<button class="kl-tool kl-door" type="button" data-kl="login">' + DOOR + '<span>Get started</span></button>' +
        '</div>' +
      '</header>' +
      '<div class="kl-titlerow"><div class="kl-title-wrap"><canvas class="kl-title-canvas" aria-hidden="true" data-total-blocks="0"></canvas>' +
        '<h1 class="kl-title" data-text="' + TITLE_TEXT + '">' + TITLE_TEXT.slice(0, -1) + '<span class="kl-last">' + TITLE_TEXT.slice(-1) + STAR + '</span></h1></div></div>' +
      '<div class="kl-map-slot"></div>' +
      '<main class="kl-main">' +
        '<section class="kl-left">' +
          '<div class="kl-postcard"><img src="landing/img/postcard.png" alt="A postcard from @pika: a collage of Y2K outfits under a flea market sign"></div>' +
          '<div class="kl-block kl-panel"><h2 class="kl-h-small">Leave a postcard</h2><p class="kl-body">Pin one to the map for people nearby, and find the ones they left.</p></div>' +
        '</section>' +
        '<section class="kl-centre">' +
          '<div class="kl-welcome kl-panel">' +
            '<h2 class="kl-headline">A tiny computer, inside your browser.</h2>' +
            '<p class="kl-sub">Build your own tiny lil worlds, connect with friends, create communities, and keep your favorite media collections all in one place. Your data stays on your device, secured by a passkey.</p>' +
            '<div class="kl-actions">' +
              '<button class="kl-go" type="button" data-kl="login">Sign in</button>' +
              '<button class="kl-quiet kl-create" type="button" data-kl="register">New here? Create a passkey</button>' +
            '</div>' +
          '</div>' +
          '<div class="kl-row">' +
            '<article class="kl-card"><img src="landing/img/collectibles.png" alt="A fan of poster and book cover art"><div class="kl-cap kl-panel"><h3 class="kl-h-card">Curate a library</h3><p class="kl-body-s">Books, films, games and albums, kept in lists and worlds.</p></div></article>' +
            '<article class="kl-cart-card" data-stage="idle">' +
              '<button class="kl-cart" type="button" data-kl-act="cart" aria-pressed="false" aria-label="Cartridge. Click to load femtoBoy."><img src="landing/img/cartridge.png" alt=""></button>' +
              '<div class="kl-cart-idle kl-cap kl-panel"><h3 class="kl-h-card">Load a cartridge</h3><p class="kl-body-s">Click it to play in femtoBoy, a tiny emulator.</p></div>' +
              '<div class="kl-cart-busy kl-cap kl-panel" hidden><h3 class="kl-h-card kl-cart-title" role="status">Loading femtoBoy</h3><div class="kl-bar"><div></div></div>' +
                '<button class="kl-quiet kl-eject" type="button" data-kl-act="eject">Take it out</button></div>' +
            '</article>' +
            '<img class="kl-polaroid" src="landing/img/polaroid.webp" alt="A polaroid">' +
            '<article class="kl-note kl-panel"><p class="kl-body-s">modify and customize your webputer to your hearts desire</p></article>' +
          '</div>' +
        '</section>' +
        '<section class="kl-right"></section>' +
      '</main>' +
      '<div class="kl-console" hidden></div>' +
    '</div>';

  var state = { root: null, stage: null, scale: 1, left: 0, top: 0, pod: null, sky: null, map: null, fb: null, fbLoading: null,
    theme: 'night', water: null, title: null, trail: null, titleTimer: 0 };

  // ---- night or day: the water's colouring and the page's colours (data-theme), remembered on this device
  function readTheme() {
    try { var t = window.localStorage.getItem(THEME_KEY); if (t === 'day' || t === 'night') return t; } catch (e) { /* no storage: the default */ }
    return 'night';
  }
  function showTheme() {
    var day = state.theme === 'day', b = state.root.querySelector('.kl-theme');
    state.root.setAttribute('data-theme', state.theme);
    b.innerHTML = (day ? SUN : MOON) + '<span>' + (day ? 'Day' : 'Night') + '</span>';
    b.setAttribute('aria-pressed', day ? 'true' : 'false');
    b.setAttribute('aria-label', day ? 'Switch to night' : 'Switch to day');
  }
  function toggleTheme() {
    state.theme = state.theme === 'day' ? 'night' : 'day';
    try { window.localStorage.setItem(THEME_KEY, state.theme); } catch (e) { /* the choice is not kept */ }
    showTheme();
    if (state.water) { state.water.setTheme(state.theme); state.water.pulse(0.85, 0.08); }
    if (state.title) state.title.redraw();
    if (state.map) state.map.setStyle(MAP_STYLE[state.theme]);
  }

  // The game the cartridge holds, a file of the package beside the emulator (relative to landing/femtoboy/).
  var CARTRIDGE = { name: 'HimesQuest', file: 'games/HimesQuest.gb' };

  // The dialogs the old page opened from its door: the kernel's, in their local mode (the identities on this device).
  function openDialog(name) {
    lively.require('lively.identity.' + name).toRun(function () {
      lively.BuildSpec('lively.identity.' + name).createMorph().openInWorldCenter();
    });
  }

  // One scale for the whole composition, so it is the same picture at any window size; the rest of the window is the background. It is
  // centred sideways but kept to the TOP edge: centring it up and down put half of the window's spare height above the header (the sky
  // pill, the night/day switch, the door) in a window taller than the design's shape, so the buttons floated well clear of the top. The
  // spare height now lies below the last row, where it is only water. (A window wider than the design has none above or below.)
  function layout() {
    var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var s = Math.min(vw / W, vh / H);
    state.scale = s;
    state.left = (vw - W * s) / 2;
    state.top = 0;
    state.root.style.width = vw + 'px';
    state.root.style.height = vh + 'px';
    state.stage.style.left = state.left + 'px';
    state.stage.style.top = state.top + 'px';
    state.stage.style.transform = 'scale(' + s + ')';
    placePod();
    if (state.map) state.map.invalidate();   // the map draws at the size the stage shows it at, so it is drawn again for a new scale
    // the title's blocks are made for one scale: once the window has stopped changing, they are made again for the new one
    if (state.title) { clearTimeout(state.titleTimer); state.titleTimer = setTimeout(function () { if (state.title) state.title.rebuild(); }, 150); }
  }

  // The player is a morph, so it is placed in page pixels: the stage's corner plus the stage's pixels times the scale. Its own drawing is
  // already scaled by its SCALE (0.6 of 320 x 600); the morph's scale makes up the difference to the design's size.
  function placePod() {
    var m = state.pod;
    if (!m) return;
    m.setPosition(lively.pt(state.left + POD.x * state.scale, state.top + POD.y * state.scale));
    m.setScale(state.scale * POD.scale / m.SCALE);
  }

  // ---- the cartridge: femtoBoy is loaded on the first click, so a person who never touches it pays nothing for it
  function loadScript(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { ok(); };
      s.onerror = function () { no(new Error(src + ' did not load')); };
      document.head.appendChild(s);
    });
  }
  function loadEmulator() {
    if (!state.fbLoading) {
      state.fbLoading = loadScript('landing/femtoboy/wasm/gambatte.js').then(function () { return loadScript('landing/femtoboy/femtoBoy.js'); });
      state.fbLoading.catch(function () { state.fbLoading = null; });   // a failed load can be tried again
    }
    return state.fbLoading;
  }
  // idle | loading | playing | failed: which caption the card shows and whether the panel is open
  function cartStage(name) {
    var q = function (c) { return state.root.querySelector(c); };
    var busy = name !== 'idle';
    q('.kl-cart-idle').hidden = busy;
    q('.kl-cart-busy').hidden = !busy;
    q('.kl-cart').setAttribute('aria-pressed', busy ? 'true' : 'false');
    q('.kl-cart-card').setAttribute('data-stage', name);
    q('.kl-cart-title').textContent = name === 'playing' ? 'femtoBoy is running' : name === 'failed' ? 'femtoBoy could not start' : 'Loading femtoBoy';
    q('.kl-console').hidden = !(name === 'loading' || name === 'playing');
  }
  function insertCartridge() {
    if (state.fb) return;
    var panel = state.root.querySelector('.kl-console');
    var fb = state.fb = { destroy: function () {} };
    cartStage('loading');
    loadEmulator().then(function () {
      if (state.fb !== fb) return;   // taken out again while it loaded
      var m = keoFemtoBoy.mount(panel, { game: CARTRIDGE });
      fb.destroy = m.destroy;
      return m.ready;
    }).then(function () { if (state.fb === fb) cartStage('playing'); }).catch(function (e) {
      if (state.fb !== fb) return;
      console.error('the cartridge did not start', e);
      fb.destroy();
      cartStage('failed');
    });
  }
  function ejectCartridge() {
    var fb = state.fb;
    state.fb = null;
    if (fb) fb.destroy();
    state.root.querySelector('.kl-console').textContent = '';
    cartStage('idle');
  }

  function mountPod() {
    lively.require('lively.media.Musicpod').toRun(function () {
      state.pod = lively.media.Musicpod.open(lively.pt(0, 0));
      placePod();
    });
  }

  function mountSky() {
    lively.require('lively.identity.SkyWidget').toRun(function () {
      var el = document.createElement('div');
      state.root.querySelector('.kl-top').appendChild(el);
      // Places itself at 33, 10, which is where the design has it. It does not ask for a location of its own (it reckons from the clock's time zone):
      // the world frame may ask the browser for one, and that question belongs to the map's "Near me" button alone.
      state.sky = lively.identity.SkyWidget.open(el, { locate: false });
    });
  }

  // The map's colours for each colouring of the page (land, sea, borders, places); the sea is the map's own background.
  var MAP_STYLE = {
    night: { sea: '#0a1a38', land: '#18305e', border: 'rgba(150,190,255,0.40)', coast: 'rgba(170,205,255,0.55)', dot: '#e6eeff', label: '#dde7ff', halo: 'rgba(6,14,31,0.85)' },
    day: { sea: '#bfe6fb', land: '#c8ecd0', border: 'rgba(31,106,66,0.40)', coast: 'rgba(14,58,102,0.38)', dot: '#7a2268', label: '#6b1c5c', halo: 'rgba(255,255,255,0.9)' },
  };

  // The map sets its own position, width, height and margin from the window (a full-width band, 360 px high); here the band is the slot, so those are put back.
  // It is drawn from the files in landing/map/ (no tile server, nothing asked of the network) and opens on San Francisco. The location is asked
  // for only when the person presses "Near me". Postcards are not fed to it yet: when something reads them (a mailbox, a constellation), it
  // calls state.map.setPostcards(list).
  function mountMap() {
    lively.require('lively.identity.LocalMap').toRun(function () {
      var el = document.createElement('div');
      state.root.querySelector('.kl-map-slot').appendChild(el);
      state.map = lively.identity.LocalMap.open(el, { vector: {
        base: 'landing/map/', center: [37.7749, -122.4194], zoom: 9, minZoom: 3, maxZoom: 9, nearLabel: 'Near me', style: MAP_STYLE[state.theme],
      } });
      el.style.top = '0px'; el.style.margin = '0px'; el.style.width = '100%'; el.style.height = '100%';
      state.map.invalidate();   // the map may have been built before the box had its size
    });
  }

  // The stylesheet is waited for, so the page is not drawn once in the wrong type and then again.
  function loadStyle() {
    return new Promise(function (ok, no) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'landing/landing.css';
      link.onload = function () { ok(); };
      link.onerror = function () { no(new Error('landing/landing.css did not load')); };
      document.head.appendChild(link);
    });
  }

  // The kernel's menu bar (windows, open, search, the connection light) is for a world a person works in; it would sit across the
  // banner and the sky widget. The old landing page was a saved world with this flag set, and the bar's open step honours it, so it is
  // set here as well and any bar that already opened is taken away (the bar opens a moment after the world is loaded, so either order).
  // The bar is opened by MenuBar.addEntries when the last of its entries has loaded, and it does not look at the flag. That can be after
  // the removal above, and a call already waiting cannot be replaced (measured: 3 starts in 14 had the bar come back this way), so
  // open() itself answers a stand-in that takes entries and shows nothing while the flag is set. This patches the kernel's object for the
  // life of this world only: signing in starts a new world frame, which has the kernel's own.
  function hideMenuBar() {
    $world._MenuBarHidden = true;
    lively.require('lively.morphic.tools.MenuBar').toRun(function () {
      var M = lively.morphic.tools.MenuBar, open = M.open;
      M.open = function () {
        if (!$world._MenuBarHidden) return open.apply(this, arguments);
        return { add: function () {}, relayout: function () {}, submorphs: [] };
      };
      M.remove();
    });
  }

  function mount() {
    if (state.root) return Promise.resolve(state);
    hideMenuBar();
    // The water and the title are extras: a script that does not load is a page without it, never a page that cannot be entered.
    var extras = Promise.all([loadScript('landing/water.js'), loadScript('landing/title.js'), loadScript('landing/trail.js')]).catch(function (e) { console.warn('keo: the start page is drawn without its water, title or trail (' + (e && e.message || e) + ')'); });
    return Promise.all([loadStyle(), extras]).then(function () {
      var root = document.createElement('div');
      root.className = 'kl-root';
      root.innerHTML = '<canvas class="kl-water" aria-hidden="true"></canvas>' + TEMPLATE + '<canvas class="kl-trail" aria-hidden="true" data-active-sparkles="0"></canvas>';
      root.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('[data-kl-act]');
        if (a) {
          var act = a.getAttribute('data-kl-act');
          if (act === 'theme') toggleTheme(); else if (act === 'eject') ejectCartridge(); else if (!state.fb) insertCartridge(); else ejectCartridge();
          return;
        }
        var b = e.target.closest && e.target.closest('[data-kl]');
        if (!b) return;
        openDialog(b.getAttribute('data-kl') === 'register' ? 'RegisterDialog' : 'LoginDialog');
      });
      // The world's own key handling cancels Enter on its way up the page, which cancels the click a focused button would make (Space still
      // works). A button of this page is answered here, before the world sees the key; this is only for these buttons.
      root.addEventListener('keydown', function (e) {
        var b = e.key === 'Enter' && e.target.closest && e.target.closest('button[data-kl], button[data-kl-act]');
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        b.click();
      });
      state.root = root;
      state.stage = root.querySelector('.kl-stage');
      state.theme = readTheme();
      showTheme();
      $world.renderContext().originNode.appendChild(root);
      layout();
      window.addEventListener('resize', layout);
      if (window.keoLandingWater) state.water = keoLandingWater.create(root.querySelector('.kl-water'), { theme: state.theme });
      if (window.keoLandingTitle) state.title = keoLandingTitle.create(root.querySelector('.kl-title'), root.querySelector('.kl-title-canvas'), { theme: function () { return state.theme; }, scale: function () { return state.scale; } });
      if (window.keoLandingTrail) state.trail = keoLandingTrail.create(root.querySelector('.kl-trail'), { theme: function () { return state.theme; } });
      mountSky();
      mountMap();
      mountPod();
      return state;
    });
  }

  window.keoLanding = { mount: mount, state: state };
})();
