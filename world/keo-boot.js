// keo boot: load the Lively bootstrap only after the shell has answered the bridge handshake, so
// everything the bootstrap and the first modules read at start (localStorage, the IndexedDB-backed identity record, ...)
// is already in place. The bootstrap is added as a script element: it finds its own URL among the page's scripts to work
// out the code base, which a dynamically added script satisfies just like the static tag it replaces.
//
// The handshake also says how to start (init.startup, decided by the shell, see shell/keo-gate.js):
//   gate      nobody signed in: the blank world with the landing page (world/keo-landing.js) laid over it, or, if that cannot be drawn,
//             with the sign-in dialog open
//   guest     the document as it is: the blank world
//   world     a saved world: its serialized data replaces the blank world's in this document, before the bootstrap reads it
//   homestar  a new identity (nothing saved yet): the blank world, then the identity's home page opened on it
//   wiki      a page kept on this device: the blank world, with the page filling it (the shell has checked which page it is): its reading view
//             when the device holds it (startup.held), the editor for a new name that nothing has written yet
//   lounge    a private constellation on the person's list, read on this device: the blank world with its lounge filling it; startup.address names it
//   wikiindex the person's wiki on this device: the blank world, with the index of their pages filling it (cards, lists, a page opened inside
//             it), as the host's own page for a wiki does; startup.open names a page to show open, startup.newPage asks for the new-page dialog
// and, once the world is up, what a save and a move between pages do here. Saved worlds live in the shell, encrypted under
// the signed-in identity (shell/keo-worlds.js); this file only asks for them and never sees a key.
(function () {
  'use strict';
  var keo = window.keo;

  // The bootstrap decides whether the page has finished loading when it RUNS: readyState "complete" or "loaded", else it waits for
  // the DOMContentLoaded event. Added from here (after the handshake) it can run after that event has fired but before the
  // state is "complete": it then waits for an event that already happened and the world never starts, with no error (seen as
  // about one restart in five). So it is added only once the page is complete.
  function go() {
    function add() {
      var s = document.createElement('script');
      s.type = 'text/javascript';
      s.src = 'core/lively/bootstrap.js';
      document.body.appendChild(s);
    }
    if (document.readyState === 'complete') add();
    else window.addEventListener('load', add, { once: true });
  }

  // A saved page is a whole document; the world is the text of its x-lively-world script. Copying that text (and the
  // migration level next to it) into this page's own script element makes the runtime load the saved world as if this page
  // had been saved. Stops, and leaves the blank world, if the saved page has no such element.
  function applySavedWorld(doc) {
    var saved = new DOMParser().parseFromString(String(doc), 'text/html').querySelector('script[type="text/x-lively-world"]');
    var mine = document.querySelector('script[type="text/x-lively-world"]');
    if (!saved) throw new Error('the saved page holds no world');
    if (!mine) throw new Error('this page has no world script yet (readyState ' + document.readyState + ')');
    mine.textContent = saved.textContent;
    var level = saved.getAttribute('data-migrationlevel');
    if (level !== null) mine.setAttribute('data-migrationlevel', level);
  }

  // ---- once the world is running ----
  // The package's own page is world.html, which is called "world"; saving "the world" from a world that was opened by name
  // keeps that name. `worlds` is a copy of the shell's list for the menu (a menu cannot wait for an answer).
  var local = { current: null, worlds: [], page: null };
  // What a page here is called when it is saved: the file name the runtime asks for, without its extension.
  // A name is put into the address percent-encoded (fileFor), so a "/", "?" or "#" in it cannot be taken for part of the address.
  function nameFromUrl(url) {
    var m = /([^/?#]+?)(.[A-Za-z]*html)?(?:[?#].*)?$/.exec(String(url));
    var n = (m && m[1]) || 'world';
    try { n = decodeURIComponent(n); } catch (e) { /* not encoded by us: use it as it is */ }
    return n === 'world' && local.current ? local.current : n;
  }
  function fileFor(name) { return URL.root.withFilename(encodeURIComponent(name) + '.html'); }
  function refreshList() {
    return window.keo.call('world.list').then(function (l) { local.worlds = l; }, function () { local.worlds = []; });
  }
  function navigate(args) { window.keo.call('world.go', args, 120000).catch(function (e) { $world.inform(String(e && e.message || e)); }); }
  // "My worlds" (kernel: lively.identity.WorldsBrowser), the one place the library is worked with: search, open, create (blank or from
  // a template), rename, copy, tag, delete. The menu above only copies the library's names. A change made there tells the page, so the
  // copy is read again.
  function openLibrary() {
    lively.require('lively.identity.WorldsBrowser').toRun(function () {
      // looked for once the module has loaded: a second request made while it was loading would otherwise open another window
      var open = $world.submorphs.filter(function (m) { return m.name === 'WorldsBrowser'; })[0];
      if (open) return open.comeForward();
      lively.BuildSpec('lively.identity.WorldsBrowser').createMorph().openInWorldCenter();
    });
  }
  window.addEventListener('keo-worlds-changed', function () { refreshList(); });
  // Fills a new world from a preset. The preset's own launcher saves the world only on a host, so here the world is saved once the
  // preset's morph is in it (the launcher says nothing when it is done, so what is waited for is that effect, not a time).
  function launchTemplate(key, name) {
    lively.require('lively.identity.WorldTemplateLauncher').toRun(function () {
      var before = $world.submorphs.length, tries = 0;
      lively.identity.WorldTemplateLauncher._launchTemplate(key);
      (function wait() {
        if ($world.submorphs.length > before) return $world.saveWorldAs(fileFor(name), false);
        if (++tries < 100) setTimeout(wait, 100);
        else console.warn('keo: the "' + key + '" template added nothing to the world, so it was not saved with it');
      })();
    });
  }

  // Replaces how the runtime stores a saved page: instead of a PUT to a server it asks the shell, which encrypts it under the
  // signed-in identity. Without a session the shell refuses and the person is told so. Everything the original did after a
  // good save that needs a server (reading the revision back, offering to visit the new address) is left out on purpose.
  function installSave() {
    var W = lively.morphic.World.prototype, saveAs = W.saveWorldAs;
    // The home page is built fresh on every visit, so a saved copy of it would be frozen morphs with nothing behind them. This
    // has to be refused BEFORE the runtime serializes the page: serializing the home page took the whole tab down in testing.
    // The completion callback is the last function among the arguments (the runtime lets some be left out).
    // The same for a wiki page: it keeps itself as it is written (the shell holds its edits), and a saved copy of the world around its
    // editor would be a frozen editor with nothing behind it.
    W.saveWorldAs = function () {
      if (local.page !== 'homestar' && local.page !== 'wiki' && local.page !== 'wikiindex' && local.page !== 'lounge') return saveAs.apply(this, arguments);
      var args = Array.prototype.slice.call(arguments), cb = args.filter(function (a) { return typeof a === 'function'; }).pop();
      var e = new Error(local.page === 'lounge'
        ? 'This is a constellation, which is kept by its host. Start a new blank world (keo > New blank world) to save one.'
        : local.page === 'wikiindex'
        ? 'This is your wiki, which keeps itself as you write. Start a new blank world (keo > New blank world) to save one.'
        : local.page === 'wiki'
        ? 'This is a wiki page, which keeps itself as you write. Start a new blank world (keo > New blank world) to save one.'
        : 'This is your home page, which is rebuilt each time. Start a new blank world (keo > New blank world) to save one.');
      this.inform(e.message);
      if (cb) cb(e);
    };
    // Saving under another name asks the server whether the folder exists and offers to create it; there is no folder here.
    W.checkIfPathExistsAndStoreDoc = function (doc, url, checkForOverwrites, thenDo) { this.storeDoc(doc, url, checkForOverwrites, thenDo); };
    W.storeDoc = function (doc, url, checkForOverwrites, thenDo) {
      var world = this, name = nameFromUrl(url);
      // the preset a world was started from is kept with it, for that world only (not for one it is later saved as)
      var args = { name: name, doc: doc };
      if (local.template && local.templateFor === name) args.template = local.template;
      window.keo.call('world.save', args, 120000).then(function (r) {
        local.current = r.name;
        refreshList();
        lively.bindings.signal(world, 'savingDone', url);
        if (lively.Config.get('showWorldSave')) world.alertOK('World saved: ' + r.name);
        if (thenDo) thenDo(null);
      }, function (err) {
        world.inform('Could not save "' + name + '": ' + (err && err.message || err));
        if (thenDo) thenDo(err);
      });
    };
  }

  // A keo entry at the top of the world's context menu: the places a signed-in person can go and a way to name a save. The list
  // of saved worlds is a copy refreshed after load and after each save (a menu cannot wait for an answer).
  function installMenu() {
    var W = lively.morphic.World.prototype, orig = W.morphMenuItems;
    W.morphMenuItems = function () {
      var items = orig.apply(this, arguments);
      var opens = local.worlds.map(function (w) { return [w.name + (w.last ? '  (last)' : ''), function () { navigate({ kind: 'world', name: w.name }); }]; });
      var keoItems = [
        ['Home page', function () { navigate({ kind: 'homestar' }); }],
        ['My worlds', openLibrary],
        ['New blank world', function () { navigate({ kind: 'blank' }); }],
        ['Save world as ...', function () {
          $world.prompt('Save this world on this device as:', function (name) {
            if (name && name.trim()) $world.saveWorldAs(fileFor(name.trim()), false);
          }, local.current || '');
        }],
        ['Open', opens.length ? opens : [['(nothing saved yet)', function () {}]]]
      ];
      return [['keo', keoItems]].concat(items);
    };
  }

  // The shell holds the session; the runtime's identity module (menu bar, ambient panel, ...) only knows its own server
  // sessions, so show it the shell's. Both modules are needed first: the menu entry calls LocalIdentity.
  // `then` (optional) runs once the runtime knows the session: what needs the signed-in identity (a wiki page's editor) waits for it.
  function syncSession(session, then) {
    lively.require('lively.identity.LocalIdentity').toRun(function () {
      lively.require('lively.identity.DID').toRun(function () {
        if (lively.identity.did.setLocalSession) lively.identity.did.setLocalSession(session);
        if (then) then();
      });
    });
  }

  // The identity's home page. The runtime's page takes a handle, which only a host grants; a local identity has none, so the
  // DID stands in for it in addresses and the person's own label is what is shown.
  // A theme applied to the home page is kept with the identity's settings and applied again on the next visit; the home page
  // is never saved as a world, so this is the only way it persists. Themes of saved worlds stay with the world (the runtime
  // keeps them in the page it saves).
  function rememberHomeTheme() {
    lively.require('lively.morphic.Themes').toRun(function () {
      var T = lively.morphic.Themes, apply = T.apply, clear = T.clear;
      T.apply = function (name) { apply.apply(T, arguments); if (local.page === 'homestar') window.keo.call('prefs.set', { key: 'homeTheme', value: String(name) }).catch(function () {}); };
      T.clear = function () { clear.apply(T, arguments); if (local.page === 'homestar') window.keo.call('prefs.set', { key: 'homeTheme', value: null }).catch(function () {}); };
    });
  }
  function applyHomeTheme(name) {
    if (!name) return;
    lively.require('lively.morphic.Themes').toRun(function () {
      var w = $world, ok = w.alertOK;
      w.alertOK = function () {};           // the runtime's "applied, save the world to keep it" does not apply here
      try { if (lively.morphic.Themes.registry[name]) lively.morphic.Themes.apply(name, w); } finally { w.alertOK = ok; }
    });
  }

  function openHomestar(session, warning) {
    lively.require('lively.identity.Homestar').toRun(function () {
      // The page shows the profile the person saved on this device (shell/keo-profile.js: name, picture, banner, bio, links, signs). If it
      // cannot be read, the page still opens, with the webName alone as the name.
      window.keo.call('profile.get').then(function (r) { return r && r.payload ? r.payload : null; }, function () { return null; }).then(function (saved) {
        lively.identity.Homestar.open({
          handle: session.did, displayHandle: session.label, did: session.did,
          viewer: { handle: session.did, did: session.did }, isOwner: true, profile: saved || { displayName: session.label }
        });
        if (warning) $world.inform(warning);
      });
      window.keo.call('prefs.get').then(function (p) { applyHomeTheme(p && p.homeTheme); }, function () {});
    });
  }

  // A wiki page kept on this device, as the world: this world is blank and the page fills it, the way the host's own page for a wiki page
  // does (the page is not a window to open and close, it is where the person is; leaving is moving to another world, from the menu bar or My
  // worlds). A page the device holds shows its reading view (Edit swaps the editor in, and a Save swaps the view back); a new name that
  // nothing has written yet starts in the editor. The shell says which (startup.held). What was typed in the last moments is saved before the
  // shell replaces this world with another page: a move that cannot do that stops, with the reason on screen and the text still there.
  function openWiki(startup) {
    lively.require('lively.identity.WikiView').toRun(function () {
      var E = lively.identity.WikiEditor;
      if (!lively.identity.WikiView.openLocalWorld({ id: startup.id }, startup.held === true)) return;
      window.keo.beforeLeave(function () {
        return new Promise(function (ok, no) { E.leaveLocal(function (err) { if (err) no(err); else ok(); }); });
      });
    });
  }

  // The person's wiki on this device, as the world: the index of their pages (the host's own page for a wiki is the same: its home is an
  // index, and a page is opened inside it). A page open in it keeps itself as it is written, and what was typed in the last moments is saved
  // before the shell replaces this world (a move that cannot do that stops, with the reason on screen). Pages are opened, left and made
  // inside the index, which tells the shell which one is open (a refresh comes back to it).
  function openWikiIndex(startup) {
    lively.require('lively.identity.WikiEditor').toRun(function () {
      lively.require('lively.identity.WikiIndex').toRun(function () {
        var E = lively.identity.WikiEditor;
        lively.identity.WikiIndex.openLocal({ open: startup.open || null, newPage: startup.newPage === true });
        window.keo.beforeLeave(function () {
          return new Promise(function (ok, no) { E.leaveLocal(function (err) { if (err) no(err); else ok(); }); });
        });
      });
    });
  }

  // A private constellation on the person's list, as the world: the blank world with its lounge filling it (the host's own page for a constellation is the
  // same), read from this device: the shell opens the posts with the keys it holds and hands over cards to draw. Read only for now. The shell has
  // already checked that the address is on the list.
  function openLounge(startup) {
    lively.require('lively.identity.ConstellationLounge').toRun(function () {
      lively.identity.ConstellationLounge.openLocal({ address: startup.address });
    });
  }

  // The postcards page (the Studio and the stamp album) as the world: the blank world with the page filling it. The card being made is kept as it changes; the last moments are kept
  // before the world is left, and a move that cannot keep them stops with the reason.
  function openPostcards(startup) {
    lively.require('lively.identity.PostcardsPage').toRun(function () {
      lively.identity.PostcardsPage.openLocal({ view: startup.view });
      window.keo.beforeLeave(function () { return lively.identity.PostcardsPage.keepNow(); });
    });
  }

  // The same dialog the landing page's own link opens, in its local mode (the identities on this device, by label).
  function openSignIn() {
    lively.require('lively.identity.LoginDialog').toRun(function () {
      lively.BuildSpec('lively.identity.LoginDialog').createMorph().openInWorldCenter();
    });
  }

  // The landing page (world/keo-landing.js) over the blank world. If it cannot be drawn (its files missing, a kernel module that will
  // not load) the person still gets in: the blank world with the sign-in dialog open, as a package without a landing page always did.
  function openLanding() {
    var landing = window.keoLanding;
    if (!landing) { console.warn('keo: no landing page, opening the sign-in dialog on the blank world'); return openSignIn(); }
    landing.mount().catch(function (e) {
      console.warn('keo: the landing page could not be drawn (' + (e && e.message || e) + '), opening the sign-in dialog on the blank world');
      openSignIn();
    });
  }

  // The runtime's own "world is loaded" queue (lively.whenLoaded) exists before its configuration does, and a callback queued
  // that early fails. So poll for the loaded world itself, the way the tests do, and install once it is there.
  function afterLoad(startup) {
    var tries = 0;
    (function wait() {
      if (window.$world && window.$world.submorphs && window.lively && lively.morphic && lively.morphic.World) {
        local.page = startup && startup.kind;
        installSave();
        installMenu();
        rememberHomeTheme();
        if (startup && startup.session) syncSession(startup.session, startup.kind === 'wiki' ? function () { openWiki(startup); } : startup.kind === 'wikiindex' ? function () { openWikiIndex(startup); } : startup.kind === 'lounge' ? function () { openLounge(startup); } : startup.kind === 'postcards' ? function () { openPostcards(startup); } : null);
        if (startup && startup.kind === 'world') local.current = startup.name;
        // A new world that was named when it was asked for: it takes that name and is saved once, so it is in the library now
        // and not only after the person remembers to save. The shell has already checked that the name is free.
        if (startup && startup.kind === 'blank' && startup.name) {
          local.current = startup.name;
          if (startup.template) { local.template = startup.template; local.templateFor = startup.name; }
          $world.saveWorldAs(fileFor(startup.name), false);
          if (startup.template) launchTemplate(startup.template, startup.name);
        }
        refreshList();
        if (startup && startup.kind === 'homestar') openHomestar(startup.session, startup.warning);
        if (startup && startup.kind === 'gate') openLanding();
        return;
      }
      if (++tries < 1200) setTimeout(wait, 100);
    })();
  }

  // This script runs while the page is still being parsed, and the page's own world script (the element a saved world is
  // copied into) comes AFTER it. The shell's answer can be handled before the parser has made that element (seen as about one
  // start in two on the saved-world path: the copy found no element, and the person landed on the home page instead of
  // their world). So the saved world is applied once the document is parsed, which is also before the bootstrap is added
  // (go() waits for the load event). A timer would only make the race rarer.
  function whenParsed(fn) {
    if (document.readyState !== 'loading') fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  if (!keo) return go();
  keo.ready.then(function (init) { whenParsed(function () { start(init); }); }, function (e) {
    console.warn('keo: starting without the shell\'s storage (' + e.message + ')');
    go();
  });

  function start(init) {
    var startup = init && init.startup;
    // (A gate start needs nothing done to the document: the landing page is laid over the blank world once it is up, see openLanding.)
    if (startup && startup.kind === 'world') {
      try { applySavedWorld(startup.doc); }
      catch (e) { console.warn('keo: starting the blank world (' + e.message + ')'); startup = { kind: 'homestar', session: startup.session, warning: 'Your saved world could not be opened.' }; }
    }
    go();
    afterLoad(startup);
  }
})();
