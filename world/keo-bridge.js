// keo bridge, WORLD side. Runs in the sandboxed world page before the Lively bootstrap.
//
// The world realm has an opaque origin: no IndexedDB, cookies, localStorage or passkeys. The shell page (start.html,
// the extension's own origin) has all of them. This file gives the world the APIs it expects, backed by the shell
// over postMessage:
//   - window.keo.call(op, args[, timeoutMs[, transfer]]) -> Promise: one request/response RPC to the shell (transfer: buffers to
//                                  hand over instead of copy, see call());
//   - window.keo.ready          -> Promise: resolves once the shell has answered the handshake (keo-boot.js waits
//                                  for it before it loads the bootstrap, so boot-time code finds its storage filled);
//   - localStorage / sessionStorage: synchronous APIs, filled from a snapshot the shell sends in the handshake
//                                  (localStorage only), writes forwarded to the shell afterwards (write-behind);
//   - document.cookie: always empty (the runtime only reads it for a user-name cookie that does not exist here);
//   - navigator.credentials.create/get and the static PublicKeyCredential helpers: run in the shell, results come
//                                  back as plain objects shaped like the real ones.
// IndexedDB is in keo-idb.js. The identity vault protocol (IdentityVaultBridge) does not use this RPC: it posts its
// own {id, op, args} messages to the parent, and the shell forwards them to the vault page (see shell.js).
//
// Message shapes (every message carries keo:1 so it can be told apart from the vault protocol):
//   world -> shell   { keo: 1, id, op, args }
//   shell -> world   { keo: 1, id, ok: true, result }  |  { keo: 1, id, ok: false, error: { name, message } }
// The world only accepts messages whose source is window.parent and whose origin is the shell's.
(function () {
  'use strict';
  if (window.keo) return;

  var SHELL_ORIGIN = new URL(location.href).origin;     // chrome-extension://<id>; location.origin is not trustworthy here
  var parentWin = window.parent;
  if (!parentWin || parentWin === window) {
    // Opened on its own, not inside the shell: there is nobody to ask. Give the runtime throwaway in-memory storage so
    // its boot does not die on a SecurityError, and no IndexedDB (it checks for it and copes), and do nothing else.
    var mem = function () {
      var d = {};
      return new Proxy(Object.create(null), {
        get: function (t, p) { if (p === 'getItem') return function (k) { return k in d ? d[k] : null; }; if (p === 'setItem') return function (k, v) { d[k] = String(v); };
          if (p === 'removeItem') return function (k) { delete d[k]; }; if (p === 'clear') return function () { d = {}; }; if (p === 'key') return function (i) { return Object.keys(d)[i] || null; };
          if (p === 'length') return Object.keys(d).length; return typeof p === 'string' ? d[p] : undefined; },
        set: function (t, p, v) { d[p] = String(v); return true; },
        ownKeys: function () { return Object.keys(d); },
        getOwnPropertyDescriptor: function (t, p) { return p in d ? { value: d[p], writable: true, enumerable: true, configurable: true } : undefined; }
      });
    };
    ['localStorage', 'sessionStorage'].forEach(function (n) { var s = mem(); try { Object.defineProperty(window, n, { configurable: true, get: function () { return s; } }); } catch (e) {} });
    try { Object.defineProperty(Document.prototype, 'cookie', { configurable: true, get: function () { return ''; }, set: function () {} }); } catch (e) {}
    try { Object.defineProperty(window, 'indexedDB', { configurable: true, get: function () { return undefined; } }); } catch (e) {}
    window.keo = { standalone: true, ready: Promise.resolve({}) };
    return;
  }

  var nextId = 1, pending = {};

  // Calls that END by replacing this world frame or reloading the whole page: signing out, removing the identity that is signed in,
  // the sign-in landing ('enter') and the moves between the homestar and the postcards page. The runtime's exit warning (Config.askBeforeQuit, which makes the browser ask "Leave site?")
  // would stop each of them on a prompt the person did not cause. It is lifted only around such a call and put back two seconds
  // after the call settles (a reload or a new world frame ends this page before then, so the new page starts with it on). Closing
  // the tab, a reload by the person and every other move between pages keep the warning, and so does everything else the runtime
  // does with it: the kernel switches it off the same way before its own redirects. While a removal waits for the person's
  // confirmation the warning is lifted too: the world cannot tell whether it is the signed-in identity being removed.
  function leavesPage(op, args) {
    return op === 'session.signOut' || op === 'identity.remove' || (op === 'world.go' && !!args && (args.kind === 'enter' || betweenHomestarAndPostcards(args)));
  }
  // The buttons of the homestar's Postcards card take the person to the postcards page, and the emblem on that page brings them back: a move
  // the person asked for, from a page that holds nothing the warning could save (the postcards page keeps what is typed, see beforeLeave below).
  // Only these two moves, judged by the page this world is now: a move home from a blank world with unsaved edits, or to a wiki page or a
  // lounge, keeps the warning.
  function betweenHomestarAndPostcards(args) {
    var here = window.keo && window.keo.init && window.keo.init.startup && window.keo.init.startup.kind;
    return (args.kind === 'postcards' && (here === 'homestar' || here === 'postcards')) || (args.kind === 'homestar' && here === 'postcards');
  }
  // The calls after which this world is no longer there: another page replaces the world frame, and signing out or removing an identity
  // reloads the page. (leavesPage above is narrower: only the ones that must not raise the browser's own warning.)
  function endsWorld(op) { return op === 'world.go' || op === 'session.signOut' || op === 'identity.remove'; }
  // beforeLeave(fn): fn(op) runs before such a call is sent and may return a promise; the call waits for it. A rejection stops a move to
  // another page (the call rejects with it) and is ignored for the others. Returns a function that takes the hook away again.
  var beforeLeave = [];
  function addBeforeLeave(fn) {
    beforeLeave.push(fn);
    return function () { beforeLeave = beforeLeave.filter(function (f) { return f !== fn; }); };
  }
  var lifts = 0, warningWas;
  function liftExitWarning() {
    try { var C = window.lively && window.lively.Config; if (C && lifts === 0) warningWas = C.askBeforeQuit; if (C) C.askBeforeQuit = false; } catch (e) {}
    lifts++;
  }
  function restoreExitWarning() {
    if (--lifts > 0) return;
    try { var C = window.lively && window.lively.Config; if (C) C.askBeforeQuit = warningWas; } catch (e) {}
  }

  // `transfer` (optional): an array of ArrayBuffers that sit inside `args` and are GIVEN to the shell instead of copied. A copy of a 4 MiB
  // chunk costs the world's thread tens of milliseconds and the shell another copy's worth of memory; a hand-over costs next to nothing.
  // The price is that the caller's buffer is detached (its byteLength reads 0, it cannot be read or sent again), so the CALLER names the
  // buffers it is done with: this never picks them out of `args` by itself, because the same call shape is used by callers that keep and
  // reuse what they pass (stored values, key material, passkey options). Only whole ArrayBuffers can be given (not a view over one) and a
  // buffer that is already detached is refused by the browser; both reject the call here instead of leaving it waiting for its timeout.
  function call(op, args, timeoutMs, transfer) {
    // Something in this world may need a moment before it goes (a wiki page's last typing, see beforeLeave below); the call is sent once
    // that has answered. With nothing registered the call is sent at once, as before.
    if (beforeLeave.length && endsWorld(op)) {
      // Moving to another page stops when a hook says it could not do its part: what the person typed is still on screen, with the reason.
      // Signing out and removing an identity never stop: they have to work, and the hook has only had its chance.
      var mustHold = op === 'world.go';
      return Promise.all(beforeLeave.slice().map(function (h) {
        try { return Promise.resolve(h(op)); } catch (e) { return Promise.reject(e); }
      })).then(null, function (e) { if (mustHold) throw e; }).then(function () { return send(op, args, timeoutMs, transfer); });
    }
    return send(op, args, timeoutMs, transfer);
  }
  function send(op, args, timeoutMs, transfer) {
    var leaving = leavesPage(op, args);
    if (leaving) liftExitWarning();
    var sent = new Promise(function (resolve, reject) {
      var id = nextId++;
      var timer = setTimeout(function () {
        delete pending[id];
        reject(new Error('keo bridge: ' + op + ' timed out'));
      }, timeoutMs || 30000);
      pending[id] = { resolve: resolve, reject: reject, timer: timer };
      try { parentWin.postMessage({ keo: 1, id: id, op: op, args: args || {} }, SHELL_ORIGIN, Array.isArray(transfer) ? transfer : []); }
      catch (e) { delete pending[id]; clearTimeout(timer); reject(e); }
    });
    if (leaving) { var back = function () { setTimeout(restoreExitWarning, 2000); }; sent.then(back, back); }
    return sent;
  }

  // Events the shell pushes without being asked ({keo:1, event, data}): window.keo.on(name, fn) -> a function that stops listening.
  // Not queued: one sent before a listener exists is lost, so a listener asks for the current state when it registers.
  var listeners = {};
  function on(name, fn) {
    (listeners[name] = listeners[name] || []).push(fn);
    return function () { listeners[name] = (listeners[name] || []).filter(function (f) { return f !== fn; }); };
  }

  window.addEventListener('message', function (ev) {
    if (ev.source !== parentWin || ev.origin !== SHELL_ORIGIN) return;
    var m = ev.data;
    if (m && m.keo === 1 && typeof m.event === 'string') {
      // The SHELL is about to reload the page on its own (the person closed the dialog that linked this webputer to an identity), so the
      // exit warning is lifted as for the calls above, and the shell is told it is, because it waits for that before reloading: the
      // reload is the person's click in the shell page, not a call from here, so nothing else would lift it. The shell asks for nothing
      // else with this and the world gains nothing from sending it: it only lowers the world's own warning.
      if (m.event === 'leaving') {
        liftExitWarning(); setTimeout(restoreExitWarning, 2000);
        call('exit.ready', {}, 3000).then(null, function () {});
        return;
      }
      (listeners[m.event] || []).slice().forEach(function (f) { try { f(m.data); } catch (e) { console.warn('keo bridge: a ' + m.event + ' listener threw: ' + e.message); } });
      return;
    }
    if (!m || m.keo !== 1 || m.id === undefined) return;
    var p = pending[m.id];
    if (!p) return;
    delete pending[m.id];
    clearTimeout(p.timer);
    if (m.ok) return p.resolve(m.result);
    var e = new Error((m.error && m.error.message) || 'keo bridge error');
    e.name = (m.error && m.error.name) || 'Error';
    p.reject(e);
  });

  // ---- Storage objects ------------------------------------------------------------------------------------------
  // A Storage look-alike: named items as own enumerable properties (lively.LocalStorage lists keys with
  // Object.getOwnPropertyNames(localStorage)), the usual methods, string coercion of values. `onChange(op, key, value)`
  // is told about every mutation, which is how localStorage reaches the shell.
  function makeStorage(initial, onChange) {
    var data = new Map(Object.keys(initial || {}).map(function (k) { return [k, String(initial[k])]; }));
    var methods = {
      getItem: function (k) { k = String(k); return data.has(k) ? data.get(k) : null; },
      setItem: function (k, v) { k = String(k); v = String(v); data.set(k, v); onChange && onChange('set', k, v); },
      removeItem: function (k) { k = String(k); if (data.delete(k)) onChange && onChange('remove', k); },
      clear: function () { data.clear(); onChange && onChange('clear'); },
      key: function (i) { var ks = Array.from(data.keys()); return i >= 0 && i < ks.length ? ks[i] : null; }
    };
    return new Proxy(Object.create(null), {
      get: function (t, p) {
        if (p === 'length') return data.size;
        if (typeof p === 'symbol') return undefined;
        if (Object.prototype.hasOwnProperty.call(methods, p)) return methods[p];
        return data.has(p) ? data.get(p) : undefined;
      },
      set: function (t, p, v) { if (typeof p === 'string') methods.setItem(p, v); return true; },
      deleteProperty: function (t, p) { if (typeof p === 'string') methods.removeItem(p); return true; },
      has: function (t, p) { return typeof p === 'string' && (data.has(p) || Object.prototype.hasOwnProperty.call(methods, p)); },
      ownKeys: function () { return Array.from(data.keys()); },
      getOwnPropertyDescriptor: function (t, p) {
        return typeof p === 'string' && data.has(p) ? { value: data.get(p), writable: true, enumerable: true, configurable: true } : undefined;
      }
    });
  }

  function install(name, value) {
    try { Object.defineProperty(window, name, { configurable: true, get: function () { return value; } }); } catch (e) {}
  }

  // ---- WebAuthn in the shell ------------------------------------------------------------------------------------
  // The real navigator.credentials in this document refuses ("publickey-credentials-* is not enabled": a sandboxed
  // page is not allowed the feature). The shell can run the ceremony, so create/get are forwarded there. Options go
  // over as structured clones (ArrayBuffers and typed arrays survive); the result comes back as plain data and is
  // rebuilt into an object with the properties and methods the identity code reads.
  function ceremony(kind, options) {
    options = options || {};
    if (!options.publicKey) return Promise.reject(new TypeError("keo bridge: only {publicKey} credential requests are supported"));
    return call('webauthn.' + kind, { publicKey: options.publicKey }, 180000).then(function (r) {
      var resp = r.response || {};
      var response = {};
      ['clientDataJSON', 'attestationObject', 'authenticatorData', 'signature', 'userHandle'].forEach(function (k) {
        if (resp[k] !== undefined) response[k] = resp[k];
      });
      if (resp.transports) response.getTransports = function () { return resp.transports.slice(); };
      if (resp.publicKey !== undefined) response.getPublicKey = function () { return resp.publicKey; };
      if (resp.publicKeyAlgorithm !== undefined) response.getPublicKeyAlgorithm = function () { return resp.publicKeyAlgorithm; };
      if (resp.authenticatorDataGetter !== undefined) response.getAuthenticatorData = function () { return resp.authenticatorDataGetter; };
      var ext = r.clientExtensionResults || {};
      return {
        id: r.id, rawId: r.rawId, type: r.type, authenticatorAttachment: r.authenticatorAttachment || null,
        response: response,
        getClientExtensionResults: function () { return ext; }
      };
    });
  }
  var credentialsFacade = {
    create: function (options) { return ceremony('create', options); },
    get: function (options) { return ceremony('get', options); },
    store: function () { return Promise.reject(new DOMException('not supported', 'NotSupportedError')); },
    preventSilentAccess: function () { return Promise.resolve(); }
  };

  // PublicKeyCredential's static feature probes also need the shell (they consult the authenticator).
  function patchPublicKeyCredential() {
    if (typeof window.PublicKeyCredential === 'undefined') {
      window.PublicKeyCredential = function PublicKeyCredential() {};
    }
    var P = window.PublicKeyCredential;
    P.isUserVerifyingPlatformAuthenticatorAvailable = function () { return call('webauthn.uvpaa').catch(function () { return false; }); };
    P.isConditionalMediationAvailable = function () { return Promise.resolve(false); };
    P.getClientCapabilities = function () { return call('webauthn.capabilities').catch(function () { return {}; }); };
  }

  // ---- handshake and stand-ins ----------------------------------------------------------------------------------
  var ready = (function handshake() {
    // The shell sets the iframe's src after its listener exists, so the first request should arrive, but retry anyway:
    // 'init' is idempotent.
    return new Promise(function (resolve, reject) {
      var tries = 0, done = false;
      function attempt() {
        if (done) return;
        if (++tries > 100) return reject(new Error('keo bridge: the shell did not answer the handshake'));
        call('init', {}, 400).then(function (r) { done = true; resolve(r); }, function () { attempt(); });
      }
      attempt();
    });
  })().then(function (init) {
    var ls = makeStorage(init.localStorage, function (op, k, v) {
      var args = { op: op, key: k, value: v };
      call('ls.apply', args).catch(function (e) { console.warn('keo bridge: could not persist localStorage change: ' + e.message); });
    });
    install('localStorage', ls);
    install('sessionStorage', makeStorage({}, null));      // per world instance, like a tab; never persisted
    try { Object.defineProperty(Document.prototype, 'cookie', { configurable: true, get: function () { return ''; }, set: function () {} }); } catch (e) {}
    try { Object.defineProperty(navigator, 'credentials', { configurable: true, get: function () { return credentialsFacade; } }); } catch (e) {}
    patchPublicKeyCredential();
    if (window.__keoSetOverlay) window.__keoSetOverlay(init.overlay);   // before keo-boot loads the bootstrap
    window.keo.init = init;
    return init;
  });

  window.keo = { call: call, on: on, beforeLeave: addBeforeLeave, ready: ready, shellOrigin: SHELL_ORIGIN, makeStorage: makeStorage };
})();
