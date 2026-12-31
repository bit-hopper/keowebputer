// The STAGE of a call that has pictures (a cluster whose owner switched video on), SHELL side: the compact stage, the big stage and the floating circles. Drawn by this page as plain
// elements above the world, the same way keo-cxcall.js draws its card; the world is never handed a picture, a track or a stream, and it cannot touch anything here.
//
// What it is given: the call object `c` that keo-cxcall.js keeps (the people, the pictures held for them, the person's own camera, who is speaking and who is pinned). What it does:
// draws them, and turns the person's REAL clicks (event.isTrusted) into the same few acts the card already has (mute, camera, camera-yes, camera-no, camera-off, pin, hang, renew,
// approve). A click made by script does nothing. The size (compact, big, circles), the layout (gallery, speaker) and where each circle was dragged to are kept here, in this page,
// and the world is told none of them.
//
// A picture that is flowing is shown in a <video> element given a MediaStream of that one track (muted: the sound is played by keo-cxcall.js on its own). A person whose picture is
// not flowing, or who has no camera, is drawn as their identicon on their own pastel colour. The elements are kept between redraws, so a change of speaker moves a ring and
// nothing else (a redraw that rebuilt the elements would make the pictures flicker and would swallow a click that was half made). The buttons are made once and only changed.
//
// Pure helpers that need no page (`fillOf`, `colsFor`, `limitFor`, `leadOf`, `clampSpot`) are exported for the tests in Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else factory(root);
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  // The name pills' colours: the room window's own six pastels (kernel RoomView.js), chosen by a stable hash of the person's identity so a person keeps their colour.
  var FILLS = ['#ddd6fe', '#bbf7d0', '#fef08a', '#fbcfe8', '#bae6fd', '#fed7aa'];
  var COMPACT_TILES = 4, GALLERY_TILES = 9, SPEAKER_TILES = 6;
  var DISC = 96;                                   // the circles are the kernel's: 96 px, 16 px apart
  var KEEP_VISIBLE = 40;                           // a circle can be dragged anywhere that leaves at least this much of it on the screen

  function hashOf(s) { var h = 5381, i; s = String(s == null ? '' : s); for (i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) | 0; return h >>> 0; }
  function fillOf(did) { return FILLS[hashOf(did) % FILLS.length]; }
  // Columns of the gallery: one picture alone, two across up to four, three across after that.
  function colsFor(n, big) { return !big ? (n <= 1 ? 1 : 2) : n <= 1 ? 1 : n <= 4 ? 2 : 3; }
  // How many people the stage draws at once: nothing is cut in the circles (the kernel draws one for everybody).
  function limitFor(mode, layout) { return mode === 'compact' ? COMPACT_TILES : mode === 'circles' ? 0 : layout === 'speaker' ? SPEAKER_TILES : GALLERY_TILES; }
  // The person shown big in the speaker layout: the one pinned, else the one speaking, else the first person who is not you (you alone: you).
  function leadOf(list, pinned, speaking) {
    var i;
    for (i = 0; i < list.length; i++) if (pinned && list[i].peer === pinned) return list[i];
    for (i = 0; i < list.length; i++) if (speaking && list[i].peer === speaking) return list[i];
    for (i = 0; i < list.length; i++) if (!list[i].you) return list[i];
    return list[0] || null;
  }
  // Where a dragged circle may go: `base` is where it sits with no offset ({ left, top }), `off` the offset asked for ({ x, y }), `view` the window ({ w, h }). At least KEEP_VISIBLE
  // pixels of the circle stay inside the window on every side.
  function clampSpot(base, off, view) {
    var x = off.x, y = off.y;
    var minX = KEEP_VISIBLE - DISC - base.left, maxX = view.w - KEEP_VISIBLE - base.left, minY = KEEP_VISIBLE - DISC - base.top, maxY = view.h - KEEP_VISIBLE - base.top;
    return { x: Math.min(maxX, Math.max(minX, x)), y: Math.min(maxY, Math.max(minY, y)) };
  }
  var api = { FILLS: FILLS, fillOf: fillOf, colsFor: colsFor, limitFor: limitFor, leadOf: leadOf, clampSpot: clampSpot, DISC: DISC, KEEP_VISIBLE: KEEP_VISIBLE };
  if (typeof module === 'object' && module.exports) return api;
  if (!root.document) return api;

  // ---- the page -----------------------------------------------------------------------------------------------------------------------------------------
  var D = root.document, NS = 'http://www.w3.org/2000/svg';
  function el(tag, cls, text) { var e = D.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function sv(tag, attrs) { var e = D.createElementNS(NS, tag), k; for (k in attrs) e.setAttribute(k, attrs[k]); return e; }
  var PATH = {
    mic: 'M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z',
    video: 'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
    pin: 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z',
    info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z'
  };
  // Small pictures drawn as shapes (this page has no icon font). Constants only.
  function icon(name) {
    var s = sv('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    if (name === 'mic-off' || name === 'video-off') { s.appendChild(sv('path', { d: PATH[name === 'mic-off' ? 'mic' : 'video'] })); s.appendChild(sv('path', { d: 'M3.5 2.5 21 20', stroke: 'currentColor', 'stroke-width': '2.4', fill: 'none' })); }
    else if (PATH[name]) s.appendChild(sv('path', { d: PATH[name] }));
    else if (name === 'grid') [[3, 4], [13, 4], [3, 13], [13, 13]].forEach(function (p) { s.appendChild(sv('rect', { x: p[0], y: p[1], width: 8, height: 7, rx: 1 })); });
    else if (name === 'speaker') { s.appendChild(sv('rect', { x: 3, y: 3, width: 18, height: 11, rx: 1.5 })); [3, 9.5, 16].forEach(function (x) { s.appendChild(sv('rect', { x: x, y: 16, width: 5, height: 5, rx: 1 })); }); }
    else if (name === 'small') s.appendChild(sv('path', { d: 'M4 14h6v6M20 10h-6V4M10 14l-6 6M14 10l6-6', stroke: 'currentColor', 'stroke-width': '2', fill: 'none' }));
    else if (name === 'big') s.appendChild(sv('path', { d: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7', stroke: 'currentColor', 'stroke-width': '2', fill: 'none' }));
    else if (name === 'dots') { s.appendChild(sv('circle', { cx: 12, cy: 12, r: 9, stroke: 'currentColor', 'stroke-width': '2', fill: 'none' })); s.appendChild(sv('circle', { cx: 12, cy: 12, r: 3.5 })); }
    return s;
  }
  // Every button: an optional picture, then words. `act` is what a real click on it does (data-act); `size` and `layout` switch how the stage is drawn.
  function button(cls, act, label, ic) {
    var b = el('button', cls); b.type = 'button'; if (act) b.setAttribute('data-act', act);
    if (ic) b.appendChild(icon(ic));
    var t = el('span', 'lb', label); b.appendChild(t);
    return b;
  }
  function setLabel(b, text, ic) {
    b.lastChild.textContent = text;
    if (ic !== undefined) { var s = b.querySelector('svg'); if (s) b.replaceChild(icon(ic), s); else if (ic) b.insertBefore(icon(ic), b.firstChild); }
  }

  var idUrls = {};
  function identicon(did) {
    var k = did || '?';
    if (idUrls[k] === undefined) { var i = root.keoIdenticon; idUrls[k] = i ? i.dataUrl(k, 160) : ''; }
    return idUrls[k];
  }

  var ui = null, mode = 'compact', layout = 'gallery', spots = {}, last = null, panelTiles = {}, discTiles = {}, confirmShown = false;

  // The camera question: "Turn on your camera?", with what the person's camera sees, shown to the person alone. Nothing is sent until the green button.
  function makeConfirm(cls) {
    var box = el('div', cls), cb = el('div', 'cb'), pv = el('div', 'vt mine pv');
    var vid = el('video', 'pic'); vid.muted = true; vid.autoplay = true; vid.playsInline = true; vid.setAttribute('playsinline', '');
    pv.appendChild(vid); cb.appendChild(pv);
    var p1 = el('p'), b1 = el('b', null, 'Turn on your camera?'); p1.appendChild(b1);
    var p2 = el('p', 'q2'), who = el('b', 'who');
    cb.appendChild(p1); p2.appendChild(D.createTextNode('This is what the others in ')); p2.appendChild(who); p2.appendChild(D.createTextNode(' will see. Nothing is shown to them until you press the green button.')); cb.appendChild(p2);
    var btns = el('div', 'btns'), yes = button('go flex', 'camera-yes', 'Turn on camera', 'video'), no = button('', 'camera-no', 'Not now');
    btns.appendChild(yes); btns.appendChild(no); cb.appendChild(btns); box.appendChild(cb); box.hidden = true;
    return { box: box, vid: vid, who: who, yes: yes, no: no, track: null };
  }

  function build() {
    if (ui) return ui;
    var root0 = el('div'); root0.id = 'keo-cxstage'; root0.hidden = true; root0.setAttribute('role', 'dialog'); root0.setAttribute('aria-label', 'Call');
    // --- the panel (compact and big)
    var panel = el('div', 'panel');
    var hd = el('div', 'hd'), dot = el('span', 'dot'), ht = el('div', 'sp'), t = el('div', 't'), s = el('div', 's');
    ht.appendChild(t); ht.appendChild(s);
    var bCompact = button('sm', 'size-compact', 'Compact', 'small'), bCircles = button('sm', 'size-circles', 'Circles', 'dots'), bExpand = button('sm', 'size-big', 'Expand', 'big');
    bCircles.title = 'Keep only round pictures'; bCompact.title = 'Make the call small again'; bExpand.title = 'A bigger view of everybody';
    [dot, ht, bCompact, bCircles, bExpand].forEach(function (x) { hd.appendChild(x); });
    var area = el('div', 'area'), grid = el('div', 'grid'), more = el('span', 'more'); more.hidden = true;
    area.appendChild(grid); area.appendChild(more);
    var confirm = makeConfirm('confirm'); area.appendChild(confirm.box);
    var banner = el('div', 'banner'), bannerText = el('div'); banner.appendChild(icon('info')); banner.appendChild(bannerText); banner.hidden = true;
    var fine = el('div', 'fine'); fine.hidden = true;
    var bar = el('div', 'bar');
    var mic = button('', 'mute', 'Mute', 'mic'), cam = button('', 'camera', 'Camera on', 'video-off'), renew = button('go', 'renew', 'Renew key'), approve = button('go', 'approve', 'Approve new key');
    var grow = el('span', 'grow'), seg = el('span', 'seg'), gal = button('', 'layout-gallery', 'Gallery', 'grid'), spk = button('', 'layout-speaker', 'Speaker', 'speaker'), hang = button('hang', 'hang', 'Leave');
    seg.appendChild(gal); seg.appendChild(spk);
    [mic, cam, renew, approve, grow, seg, hang].forEach(function (x) { bar.appendChild(x); });
    [hd, area, banner, fine, bar].forEach(function (x) { panel.appendChild(x); });
    // --- the circles
    var dock = el('div', 'dock'), row = el('div', 'cds'), pill = el('div', 'ctlpill');
    var rMic = button('rb', 'mute', 'Mute', 'mic'), rCam = button('rb', 'camera', 'Camera on', 'video-off'), rOpen = button('rb', 'size-big', 'Open the stage', 'big'), rHang = button('rb hang', 'hang', 'Leave');
    [rMic, rCam, rOpen, rHang].forEach(function (b) { b.title = b.lastChild.textContent; if (!b.classList.contains('hang')) { b.setAttribute('aria-label', b.lastChild.textContent); } pill.appendChild(b); });
    var dconfirm = makeConfirm('dconfirm');
    dock.appendChild(row); dock.appendChild(pill); dock.appendChild(dconfirm.box);
    root0.appendChild(panel); root0.appendChild(dock);
    D.body.appendChild(root0);

    // Only a real click counts, and nothing here is reachable by the world (it lives in the shell's own document).
    root0.addEventListener('click', function (ev) {
      if (!ev.isTrusted) return;
      var b = ev.target && ev.target.closest && ev.target.closest('button[data-act], button[data-pin]');
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-act');
      if (b.hasAttribute('data-pin')) { act('pin', b.getAttribute('data-pin')); return; }
      if (a === 'size-compact' || a === 'size-big' || a === 'size-circles') { setMode(a.slice(5)); return; }
      if (a === 'layout-gallery' || a === 'layout-speaker') { layout = a.slice(7); if (last) paint(last); return; }
      act(a);
    });
    wireDrag(dock);
    ui = { root: root0, panel: panel, hd: hd, t: t, s: s, bCompact: bCompact, bCircles: bCircles, bExpand: bExpand, area: area, grid: grid, more: more, confirm: confirm, banner: banner, bannerText: bannerText, fine: fine,
      bar: bar, mic: mic, cam: cam, renew: renew, approve: approve, seg: seg, gal: gal, spk: spk, hang: hang,
      dock: dock, row: row, pill: pill, rMic: rMic, rCam: rCam, rOpen: rOpen, rHang: rHang, dconfirm: dconfirm };
    return ui;
  }
  function act(what, arg) { var c = root.keoCxCall; if (c && typeof c.act === 'function') return c.act(what, arg); }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    // what is not drawn any more lets go of its pictures at once (a hidden <video> would keep decoding)
    if (m === 'circles') releaseAll(panelTiles); else releaseAll(discTiles);
    if (last) paint(last);
  }

  // ---- the pictures ------------------------------------------------------------------------------------------------------------------------------------
  function setVideo(node, track, mirror) {
    if (node._track === track) { node.classList.toggle('mine', !!mirror); return; }
    node._track = track || null;
    if (track) {
      if (!node._vid) { var v = el('video', 'pic'); v.muted = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', ''); node._vid = v; node.insertBefore(v, node.firstChild); }
      node._vid.srcObject = new root.MediaStream([track]);
      var pl = node._vid.play(); if (pl && pl.catch) pl.catch(function () { /* the page may not play yet */ });
    } else if (node._vid) { node._vid.srcObject = null; if (node._vid.parentNode) node._vid.parentNode.removeChild(node._vid); node._vid = null; }
    node.classList.toggle('mine', !!mirror);
  }
  function release(node) { if (node._vid) { node._vid.srcObject = null; } node._track = null; if (node.parentNode) node.parentNode.removeChild(node); }
  function releaseAll(cache) { Object.keys(cache).forEach(function (k) { release(cache[k]); delete cache[k]; }); }
  function sync(cont, cache, entries, make, update) {
    var seen = {};
    entries.forEach(function (e, i) {
      var n = cache[e.peer]; if (!n) { n = cache[e.peer] = make(); cont.appendChild(n); }
      seen[e.peer] = 1; update(n, e); n.style.order = String(i);
    });
    Object.keys(cache).forEach(function (k) { if (!seen[k]) { release(cache[k]); delete cache[k]; } });
  }
  function trackOf(c, e) {
    if (e.you) { var s = c.cam === 'on' && c.camStream, v = s && s.getVideoTracks ? s.getVideoTracks()[0] : null; return v || null; }
    return e.tile && e.tile.track ? e.tile.track : null;
  }
  function nameOf(e) { return e.you ? 'You' : (e.name || 'Someone'); }

  function makeTile() {
    var n = el('div', 'vt noimg'), av = el('div', 'av'), im = el('img'), nm = el('span', 'nm'), pin = el('button', 'pin'), st = el('span', 'st');
    im.alt = ''; im.draggable = false; av.appendChild(im); pin.type = 'button'; pin.appendChild(icon('pin'));
    n.appendChild(av); n.appendChild(pin); n.appendChild(nm); n.appendChild(st);
    n._av = im; n._nm = nm; n._pin = pin; n._st = st;
    return n;
  }
  function fillTile(n, e, c, st, big) {
    var track = trackOf(c, e), nm = nameOf(e), f = fillOf(e.did || e.peer);
    setVideo(n, track, e.you);
    n.classList.toggle('noimg', !track);
    n.classList.toggle('sp', st.speaking === e.peer);
    n.style.background = track ? '' : f;
    n.setAttribute('data-peer', e.peer);
    var src = identicon(e.did || e.peer); if (n._av.getAttribute('src') !== src) n._av.setAttribute('src', src);
    n._nm.textContent = nm; n._nm.style.background = f; n.title = nm;
    // "pin" only for somebody else, only on the big stage; the same button lets go
    var pinnable = big && !e.you; n._pin.hidden = !pinnable;
    if (pinnable) { n._pin.setAttribute('data-pin', e.peer); n._pin.classList.toggle('pinned', st.pinned === e.peer); n._pin.title = st.pinned === e.peer ? 'Unpin' : 'Pin this person'; n._pin.setAttribute('aria-label', n._pin.title); }
    n._st.textContent = big && e.you && !track ? 'your camera is off' : ''; n._st.hidden = !n._st.textContent;
  }
  function makeDisc() {
    var n = el('div', 'cd'), disc = el('div', 'disc'), av = el('div', 'av'), im = el('img'), tg = el('span', 'tg');
    im.alt = ''; im.draggable = false; av.appendChild(im); disc.appendChild(av); n.appendChild(disc); n.appendChild(tg);
    n._av = im; n._nm = tg; n._disc = disc;
    return n;
  }
  function fillDisc(n, e, c, st) {
    var track = trackOf(c, e), f = fillOf(e.did || e.peer);
    // the video goes inside the round disc, under the identicon's place
    var holder = n._disc;
    if (track !== n._track) {
      if (track) { if (!n._vid) { var v = el('video', 'pic'); v.muted = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', ''); n._vid = v; holder.insertBefore(v, holder.firstChild); } n._vid.srcObject = new root.MediaStream([track]); var pl = n._vid.play(); if (pl && pl.catch) pl.catch(function () { /* later */ }); }
      else if (n._vid) { n._vid.srcObject = null; holder.removeChild(n._vid); n._vid = null; }
      n._track = track || null;
    }
    n.classList.toggle('mine', !!e.you); n.classList.toggle('noimg', !track); n.classList.toggle('sp', st.speaking === e.peer);
    n.setAttribute('data-peer', e.peer); n.setAttribute('data-did', e.did || e.peer);
    var src = identicon(e.did || e.peer); if (n._av.getAttribute('src') !== src) n._av.setAttribute('src', src);
    n._nm.textContent = nameOf(e); n._nm.style.background = f; n.title = nameOf(e);
    var sp = spots[e.did || e.peer]; n.style.transform = sp ? 'translate(' + sp.x + 'px,' + sp.y + 'px)' : '';
  }

  // ---- drawing -----------------------------------------------------------------------------------------------------------------------------------------
  function paintConfirm(cf, c, shown) {
    cf.box.hidden = !shown;
    if (!shown) { if (cf.track) { cf.vid.srcObject = null; cf.track = null; } return; }
    var v = c.camStream && c.camStream.getVideoTracks ? c.camStream.getVideoTracks()[0] : null;
    if (v !== cf.track) { cf.track = v || null; cf.vid.srcObject = v ? new root.MediaStream([v]) : null; if (v) { var pl = cf.vid.play(); if (pl && pl.catch) pl.catch(function () { /* later */ }); } }
    cf.who.textContent = c.prime && c.prime.title ? c.prime.title : c.name;
    cf.yes.disabled = !!c.camBusy; setLabel(cf.yes, c.camBusy ? 'Turning on…' : 'Turn on camera'); cf.no.disabled = false;
  }
  // The words under the picture area: what happened to the camera and what the call itself has to say (shared with the card, see keo-cxcall.js noteLines).
  function lines(c) { var L = root.keoCxCallLogic, out = []; if (c.camNote) out.push(c.camNote); return out.concat(L && L.noteLines ? L.noteLines(c, false) : []); }
  function camButton(b, c, ic) {
    var on = c.cam === 'on', preview = c.cam === 'preview';
    b.disabled = !!c.camBusy;
    var label = on ? 'Camera off' : 'Camera on';
    setLabel(b, label, on ? 'video' : 'video-off');
    b.setAttribute('data-act', on ? 'camera-off' : 'camera');
    b.title = c.cam === 'none' ? 'No camera was found. Press to look again.' : c.cam === 'denied' ? 'The browser did not allow the camera. Press to ask again.' : preview ? 'The question is open' : label;
    b.setAttribute('aria-label', b.title);
    if (ic) b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function paintPanel(c, st) {
    var u = ui, big = mode === 'big', n = c.people.size, pr = c.prime || null;
    u.root.classList.toggle('big', big);
    u.t.textContent = pr && pr.title ? pr.title : c.name;
    u.s.textContent = (big && pr && pr.where ? pr.where + ' \u00b7 ' : '') + 'In the call \u00b7 ' + n + (n === 1 ? ' person' : ' people') + (big ? ' \u00b7 sealed' : '');
    u.bCompact.hidden = !big; u.bCircles.hidden = !big; u.bExpand.hidden = big;
    // the grid
    var entries = st.list.slice(), lead = null;
    if (big && layout === 'speaker' && entries.length > 1) {
      lead = leadOf(entries, st.pinned, st.speaking);
      entries = [lead].concat(entries.filter(function (e) { return e !== lead; }));
    }
    sync(u.grid, panelTiles, entries, makeTile, function (node, e) { fillTile(node, e, c, st, big); node.classList.toggle('lead', !!lead && e === lead); node.classList.toggle('strip', !!lead && e !== lead); });
    u.area.setAttribute('data-lay', lead ? 'speaker' : 'gallery');
    if (lead) u.grid.style.gridTemplateColumns = 'repeat(' + Math.max(1, entries.length - 1) + ', 128px)';
    else { var cols = colsFor(entries.length, big); u.grid.style.gridTemplateColumns = big ? 'repeat(' + cols + ', ' + (entries.length > 4 ? 232 : 340) + 'px)' : 'repeat(' + cols + ', minmax(0, 1fr))'; }
    u.more.hidden = !st.more; u.more.textContent = '+' + st.more;
    paintConfirm(u.confirm, c, c.cam === 'preview'); u.area.classList.toggle('asking', c.cam === 'preview');
    // the sentence line
    var L = lines(c); u.banner.hidden = !L.length; u.bannerText.textContent = L.join(' ');
    var told = c.state === 'active' && c.told === true && root.keoCxCallLogic.TOLD || ''; u.fine.hidden = !told; u.fine.textContent = told;
    // the bar
    u.mic.classList.toggle('muted', !c.mic); setLabel(u.mic, c.mic ? 'Mute' : 'Unmute', c.mic ? 'mic' : 'mic-off');
    u.cam.hidden = !c.video; camButton(u.cam, c, true);
    u.renew.hidden = !(c.keyDue && c.keyDue.mine); u.renew.disabled = c.busyKey === 'renew';
    u.approve.hidden = !c.needsKey; u.approve.disabled = c.busyKey === 'approve';
    u.seg.hidden = !(big && n > 1); u.gal.classList.toggle('on', layout === 'gallery'); u.spk.classList.toggle('on', layout === 'speaker');
  }
  function paintDock(c, st) {
    var u = ui;
    var inJoinOrder = st.list.slice().sort(function (a, b) { return a.at - b.at; });
    sync(u.row, discTiles, inJoinOrder, makeDisc, function (node, e) { fillDisc(node, e, c, st); });
    u.rMic.classList.toggle('muted', !c.mic); setLabel(u.rMic, c.mic ? 'Mute' : 'Unmute', c.mic ? 'mic' : 'mic-off'); u.rMic.title = c.mic ? 'Mute' : 'Unmute'; u.rMic.setAttribute('aria-label', u.rMic.title);
    u.rCam.hidden = !c.video; camButton(u.rCam, c, false);
    paintConfirm(u.dconfirm, c, c.cam === 'preview');
  }
  // Focus goes to the green button when the question appears, so a keyboard user can answer it; the world never sees it.
  function focusQuestion(c) {
    var shown = c.cam === 'preview';
    if (shown && !confirmShown) { var b = mode === 'circles' ? ui.dconfirm.yes : ui.confirm.yes; try { b.focus(); } catch (e) { /* not focusable yet */ } }
    confirmShown = shown;
  }
  function paint(c) {
    var u = build(), L = root.keoCxCallLogic;
    last = c;
    var st = L.stageList(c, limitFor(mode, layout));
    u.root.hidden = false; u.root.setAttribute('data-mode', mode);
    u.panel.hidden = mode === 'circles'; u.dock.hidden = mode !== 'circles';
    if (mode === 'circles') paintDock(c, st); else paintPanel(c, st);
    focusQuestion(c);
  }
  function hide() {
    if (!ui) return;
    releaseAll(panelTiles); releaseAll(discTiles);
    paintConfirm(ui.confirm, { camStream: null, camBusy: false, name: '' }, false); paintConfirm(ui.dconfirm, { camStream: null, camBusy: false, name: '' }, false);
    ui.root.hidden = true; mode = 'compact'; layout = 'gallery'; spots = {}; last = null; confirmShown = false;
  }

  // ---- dragging a circle -------------------------------------------------------------------------------------------------------------------------------
  // The shell's own pointer events (the world never sees them). Where a circle was left is kept for that person until the call ends.
  function wireDrag(dock) {
    var cur = null;
    dock.addEventListener('pointerdown', function (e) {
      var d = e.target && e.target.closest && e.target.closest('.cd'); if (!d || e.button > 0) return;
      var key = d.getAttribute('data-did'), o = spots[key] || { x: 0, y: 0 }, r = d.getBoundingClientRect();
      cur = { key: key, el: d, x: e.clientX, y: e.clientY, ox: o.x, oy: o.y, base: { left: r.left - o.x, top: r.top - o.y }, id: e.pointerId };
      try { d.setPointerCapture(e.pointerId); } catch (x) { /* a synthetic pointer */ }
      d.classList.add('drag');
    });
    dock.addEventListener('pointermove', function (e) {
      if (!cur || e.pointerId !== cur.id) return;
      var p = clampSpot(cur.base, { x: cur.ox + e.clientX - cur.x, y: cur.oy + e.clientY - cur.y }, { w: root.innerWidth, h: root.innerHeight });
      spots[cur.key] = p; cur.el.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
    });
    function end(e) { if (cur && e.pointerId === cur.id) { cur.el.classList.remove('drag'); cur = null; } }
    dock.addEventListener('pointerup', end); dock.addEventListener('pointercancel', end);
  }

  api.paint = paint; api.hide = hide;
  api.mode = function () { return mode; }; api.layout = function () { return layout; };
  root.keoCxStage = api;
  return api;
});
