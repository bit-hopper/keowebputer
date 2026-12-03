// keo landing page, WORLD side: what a signed-out person sees. A plain HTML layer (landing/landing.css, a fixed 1920 x 1080 composition
// scaled to fit the window) laid over the blank world. It is not a saved world and holds no morphs of its own, but it cannot do without
// the world: the sign-in and create dialogs are the kernel's morphic dialogs (they ask the shell for the identity ceremonies, never this
// page), and three things on it are the kernel's own and are only given a place here:
//   the map (lively.identity.LocalMap) and the sky widget (lively.identity.SkyWidget): plain elements the kernel fills; they are mounted in
//     this layer, which sits in the world's originNode like the old page's, so a dialog opened later draws over them;
//   the Musicpod (lively.media.Musicpod): a morph, added to the world and given the place and size the layer's scale asks for.
// Not on the page yet, on purpose, because what they would promise does not exist in this package: the cartridge that loads the emulator
// (the emulator is not in the kernel snapshot) and the line that opens the Spellbook (the manual is a private document).
// Started by world/keo-boot.js when the shell says nobody is signed in. If it throws, the boot code falls back to the blank world with the
// sign-in dialog open, so a package can always be entered.
(function () {
  'use strict';

  var W = 1920, H = 1080;
  // Where the Musicpod sits on the stage, and the size it is drawn at (the design's 0.62 of the player's 320 x 600), in stage pixels.
  var POD = { x: 1667, y: 502, scale: 0.62 };

  var TEMPLATE =
    '<div class="kl-stage">' +
      '<header class="kl-top">' +
        '<div class="kl-banner-wrap"><h1 class="kl-banner">Travel back to the future again</h1></div>' +
        '<button class="kl-door" type="button" data-kl="login"><span>Get started</span><img src="landing/img/door.png" alt=""></button>' +
      '</header>' +
      '<div class="kl-map-slot"></div>' +
      '<main class="kl-main">' +
        '<section class="kl-left">' +
          '<div class="kl-postcard"><img src="landing/img/postcard.png" alt="A postcard from @pika: a collage of Y2K outfits under a flea market sign"></div>' +
          '<div class="kl-block"><h2 class="kl-h-small">Leave a postcard</h2><p class="kl-body">Pin one to the map for people nearby, and find the ones they left.</p></div>' +
        '</section>' +
        '<section class="kl-centre">' +
          '<div class="kl-welcome">' +
            '<h2 class="kl-headline">Your own tiny computer, inside the browser.</h2>' +
            '<p class="kl-sub">Build tiny lil worlds, keep up with friends, start a niche social club, collect and keep your media libraries in one place; playlists, watchlists, gamelists. Your data stays locally on your device protected by a passkey.</p>' +
            '<div class="kl-actions">' +
              '<button class="kl-go" type="button" data-kl="login">Sign in</button>' +
              '<button class="kl-quiet kl-create" type="button" data-kl="register">New here? Create a passkey</button>' +
            '</div>' +
          '</div>' +
          '<div class="kl-row">' +
            '<article class="kl-card"><img src="landing/img/collectibles.png" alt="A fan of poster and book cover art"><h3 class="kl-h-card">Curate a library</h3><p class="kl-body-s">Books, films, games and albums, kept in lists and worlds.</p></article>' +
            '<img class="kl-album" src="landing/img/album.webp" alt="Album art">' +
            '<article class="kl-mark-card"><div class="kl-mark" role="img" aria-label="Webputer"><span aria-hidden="true">Webputer</span></div><p class="kl-body-s">modify and customize your webputer to your hearts desire</p></article>' +
          '</div>' +
        '</section>' +
        '<section class="kl-right"></section>' +
      '</main>' +
    '</div>';

  var state = { root: null, stage: null, scale: 1, left: 0, top: 0, pod: null, sky: null, map: null };

  // The dialogs the old page opened from its door: the kernel's, in their local mode (the identities on this device).
  function openDialog(name) {
    lively.require('lively.identity.' + name).toRun(function () {
      lively.BuildSpec('lively.identity.' + name).createMorph().openInWorldCenter();
    });
  }

  // One scale for the whole composition, so it is the same picture at any window size, centred; the rest of the window is the background.
  function layout() {
    var vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    var s = Math.min(vw / W, vh / H);
    state.scale = s;
    state.left = (vw - W * s) / 2;
    state.top = (vh - H * s) / 2;
    state.root.style.width = vw + 'px';
    state.root.style.height = vh + 'px';
    state.stage.style.left = state.left + 'px';
    state.stage.style.top = state.top + 'px';
    state.stage.style.transform = 'scale(' + s + ')';
    placePod();
  }

  // The player is a morph, so it is placed in page pixels: the stage's corner plus the stage's pixels times the scale. Its own drawing is
  // already scaled by its SCALE (0.6 of 320 x 600); the morph's scale makes up the difference to the design's size.
  function placePod() {
    var m = state.pod;
    if (!m) return;
    m.setPosition(lively.pt(state.left + POD.x * state.scale, state.top + POD.y * state.scale));
    m.setScale(state.scale * POD.scale / m.SCALE);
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
      state.sky = lively.identity.SkyWidget.open(el);   // places itself at 33, 10, which is where the design has it
    });
  }

  // The map sets its own position, width and margin from the window (a full-width band); here the band is the slot, so those are put back.
  function mountMap() {
    lively.require('lively.identity.LocalMap').toRun(function () {
      var el = document.createElement('div');
      state.root.querySelector('.kl-map-slot').appendChild(el);
      state.map = lively.identity.LocalMap.open(el);
      el.style.top = '0px'; el.style.margin = '0px'; el.style.width = '100%';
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
  function hideMenuBar() {
    $world._MenuBarHidden = true;
    lively.require('lively.morphic.tools.MenuBar').toRun(function () { lively.morphic.tools.MenuBar.remove(); });
  }

  function mount() {
    if (state.root) return Promise.resolve(state);
    hideMenuBar();
    return loadStyle().then(function () {
      var root = document.createElement('div');
      root.className = 'kl-root';
      root.innerHTML = TEMPLATE;
      root.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-kl]');
        if (!b) return;
        openDialog(b.getAttribute('data-kl') === 'register' ? 'RegisterDialog' : 'LoginDialog');
      });
      // The world's own key handling cancels Enter on its way up the page, which cancels the click a focused button would make (Space still
      // works). A button of this page is answered here, before the world sees the key; this is only for these buttons.
      root.addEventListener('keydown', function (e) {
        var b = e.key === 'Enter' && e.target.closest && e.target.closest('button[data-kl]');
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        b.click();
      });
      state.root = root;
      state.stage = root.firstChild;
      $world.renderContext().originNode.appendChild(root);
      layout();
      window.addEventListener('resize', layout);
      mountSky();
      mountMap();
      mountPod();
      return state;
    });
  }

  window.keoLanding = { mount: mount, state: state };
})();
