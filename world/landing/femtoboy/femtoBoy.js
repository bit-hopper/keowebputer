// femtoBoy for the start page: browser glue around the gambatte-core WebAssembly build (wasm/gambatte.js). Based on femtoBoy's own
// glue (the kernel repository's apps/femtoBoy/femtoBoy.js), available under GPLv2 like the core (LICENSE-GPL-2.0 beside this file;
// the core's source is https://github.com/EmulationOnline/gambatte-core). What is changed from it, and why:
//   - It is mounted into an element it is given and taken out again (keoFemtoBoy.mount(root, options) returns { ready, destroy }),
//     instead of owning a whole page: the start page is a world, not a page of its own, and a world's own keys, ids and styles must
//     not meet this code's. Nothing here reads or writes anything outside `root` except the one audio context it owns.
//   - Keys are taken on `root` only (it has the focus once it is mounted), never on the document, so a dialog opened over the start
//     page keeps its own typing.
//   - Save states are kept in memory until the cartridge is taken out. The original keeps them in a browser database; a world frame
//     has none of its own (its storage is the shell's), and a half-working one printed errors on every start.
//   - The game to start with is an option; the original waits for a menu choice.
// The page that mounts this loads wasm/gambatte.js first (it defines FemtoBoyModule, and finds its .wasm beside itself).
(function () {
  'use strict';

  var SCREEN_W = 160, SCREEN_H = 144;
  var SAMPLE_RATE = 44100;
  var SAMPLES_PER_FRAME = Math.round(SAMPLE_RATE / 60);
  var SAVE_DIR = '/saves';
  var BASE = (document.currentScript && document.currentScript.src) ? new URL('.', document.currentScript.src).href : 'landing/femtoboy/';

  var KEY_MAP = {
    'ArrowUp': 4,    // BTN_Up
    'ArrowDown': 5,  // BTN_Down
    'ArrowLeft': 6,  // BTN_Left
    'ArrowRight': 7, // BTN_Right
    'KeyX': 0,       // BTN_A
    'KeyZ': 1,       // BTN_B
    'Tab': 2,        // BTN_Sel
    'Enter': 3       // BTN_Start
  };

  function el(tag, cls, parent, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  // options: { game: { name, file } to start with (file is relative to this folder), onStatus: function (text) }
  function mount(root, options) {
    options = options || {};
    var Module = null, fn = {}, alive = true, running = false, romLoaded = false, saveKey = null;
    var audioCtx = null, audioNode = null, audioSamplesPtr = null, muted = false;
    var drawBuf = new ArrayBuffer(SCREEN_W * SCREEN_H * 4);
    var drawClamped = new Uint8ClampedArray(drawBuf);
    var drawU32 = new Uint32Array(drawBuf);

    root.textContent = '';
    root.classList.add('kl-fb');
    root.tabIndex = -1;
    var screenWrap = el('div', 'kl-fb-screen', root);
    var canvas = el('canvas', '', screenWrap);
    canvas.width = SCREEN_W; canvas.height = SCREEN_H;
    var ctx = canvas.getContext('2d');
    var dropHint = el('div', 'kl-fb-drop', screenWrap, 'Starting…');
    var controls = el('div', 'kl-fb-controls', root);
    var romLabel = el('label', 'kl-fb-btn', controls, 'Load ROM');
    var romInput = el('input', '', romLabel);
    romInput.type = 'file'; romInput.accept = '.gb,.gbc';
    var saveBtn = el('button', 'kl-fb-btn', controls, 'Save state'); saveBtn.type = 'button'; saveBtn.disabled = true;
    var loadBtn = el('button', 'kl-fb-btn', controls, 'Load state'); loadBtn.type = 'button'; loadBtn.disabled = true;
    var muteBtn = el('button', 'kl-fb-btn kl-fb-mute', controls, 'Mute'); muteBtn.type = 'button';
    var statusEl = el('div', 'kl-fb-status', root);
    el('div', 'kl-fb-help', root, 'Arrows move, X is A, Z is B, Enter is Start, Tab is Select. Esc lets go of the keys.');

    function setStatus(msg) { statusEl.textContent = msg || ''; if (options.onStatus) options.onStatus(msg || ''); }

    function bindNativeFns() {
      fn.init = Module.cwrap('init', null, ['number', 'number']);
      fn.frame = Module.cwrap('frame', null, []);
      fn.framebuffer = Module.cwrap('framebuffer', 'number', []);
      fn.setKey = Module.cwrap('set_key', null, ['number', 'number']);
      fn.dumpState = Module.cwrap('dump_state', null, ['string']);
      fn.loadState = Module.cwrap('load_state', null, ['string']);
      fn.apuSampleVariable = Module.cwrap('apu_sample_variable', 'number', ['number', 'number']);
    }

    function loadRom(bytes, name) {
      if (!alive || !Module) return;
      var ptr = Module._malloc(bytes.length);
      Module.HEAPU8.set(bytes, ptr);
      fn.init(ptr, bytes.length);
      Module._free(ptr);
      saveKey = name.replace(/[^a-zA-Z0-9_.-]/g, '_');
      romLoaded = true;
      dropHint.style.display = 'none';
      saveBtn.disabled = false; loadBtn.disabled = false;
      setStatus('Playing ' + name);
      if (!running) { running = true; requestAnimationFrame(tick); }
    }

    function handleFile(file) {
      if (!file) return;
      file.arrayBuffer().then(function (buf) { loadRom(new Uint8Array(buf), file.name); });
    }

    function drawFrame() {
      // The core's framebuffer packs pixels as R,G,B,<unused> (unused byte is always 0), so a direct ImageData view renders fully
      // transparent. Force alpha to opaque while copying into our own stable output buffer.
      var src = new Uint32Array(Module.HEAPU8.buffer, fn.framebuffer(), SCREEN_W * SCREEN_H);
      for (var i = 0; i < drawU32.length; i++) drawU32[i] = src[i] | 0xff000000;
      ctx.putImageData(new ImageData(drawClamped, SCREEN_W, SCREEN_H), 0, 0);
    }

    function pumpAudio() {
      if (!audioNode) return;
      var count = fn.apuSampleVariable(audioSamplesPtr, SAMPLES_PER_FRAME);
      if (count <= 0) return;
      var copy = new Int16Array(count);
      copy.set(new Int16Array(Module.HEAP16.buffer, audioSamplesPtr, count));
      audioNode.port.postMessage({ type: 'samples', samples: copy }, [copy.buffer]);
    }

    function tick() {
      if (!running || !alive) return;
      fn.frame();
      drawFrame();
      pumpAudio();
      requestAnimationFrame(tick);
    }

    function initAudio() {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioSamplesPtr = Module._malloc(SAMPLES_PER_FRAME * 2 * 4);   // headroom
      return audioCtx.audioWorklet.addModule(BASE + 'audio-worklet.js').then(function () {
        audioNode = new AudioWorkletNode(audioCtx, 'femtoboy-audio-processor');
        audioNode.connect(audioCtx.destination);
      }).catch(function (err) {
        console.error('femtoBoy: audio worklet failed to load, continuing without audio', err);
      });
    }

    function resumeAudio() { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); }

    function onKey(down) {
      return function (e) {
        if (down && e.code === 'Escape') { root.blur(); return; }
        var key = KEY_MAP[e.code];
        if (key === undefined || !fn.setKey) return;
        e.preventDefault(); e.stopPropagation();
        fn.setKey(key, down ? 1 : 0);
        if (down) resumeAudio();
      };
    }
    var onDown = onKey(true), onUp = onKey(false);
    root.addEventListener('keydown', onDown);
    root.addEventListener('keyup', onUp);
    root.addEventListener('click', function (e) { resumeAudio(); if (!(e.target.closest && e.target.closest('button, label'))) root.focus(); });
    romInput.addEventListener('change', function () { handleFile(romInput.files[0]); romInput.value = ''; });
    ['dragenter', 'dragover'].forEach(function (evt) { screenWrap.addEventListener(evt, function (e) { e.preventDefault(); e.stopPropagation(); }); });
    screenWrap.addEventListener('drop', function (e) { e.preventDefault(); e.stopPropagation(); handleFile(e.dataTransfer.files && e.dataTransfer.files[0]); });
    saveBtn.addEventListener('click', function () { if (!romLoaded) return; fn.dumpState(SAVE_DIR + '/' + saveKey + '.state'); setStatus('State saved.'); });
    loadBtn.addEventListener('click', function () { if (!romLoaded) return; fn.loadState(SAVE_DIR + '/' + saveKey + '.state'); setStatus('State loaded.'); });
    muteBtn.addEventListener('click', function () {
      muted = !muted;
      muteBtn.textContent = muted ? 'Unmute' : 'Mute';
      if (audioNode) audioNode.port.postMessage({ type: 'mute', value: muted });
      resumeAudio();
    });

    var ready = FemtoBoyModule().then(function (mod) {
      if (!alive) return;
      Module = mod;
      bindNativeFns();
      Module.FS.mkdir(SAVE_DIR);
      return initAudio();
    }).then(function () {
      if (!alive) return;
      if (options.game) {
        return fetch(BASE + options.game.file).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.arrayBuffer();
        }).then(function (buf) { loadRom(new Uint8Array(buf), options.game.name + '.gb'); });
      }
      dropHint.textContent = 'Drop a ROM here, or use “Load ROM” below';
    }).then(function () { if (alive) root.focus(); }).catch(function (err) {
      console.error('femtoBoy: init failed', err);
      setStatus('femtoBoy could not start.');
      throw err;
    });

    function destroy() {
      alive = false; running = false;
      root.removeEventListener('keydown', onDown);
      root.removeEventListener('keyup', onUp);
      try { if (audioNode) audioNode.disconnect(); } catch (e) { /* already gone */ }
      try { if (audioCtx) audioCtx.close(); } catch (e) { /* already closed */ }
      audioNode = audioCtx = Module = null;
      root.textContent = '';
    }
    return { ready: ready, destroy: destroy };
  }

  window.keoFemtoBoy = { mount: mount, base: BASE };
})();
