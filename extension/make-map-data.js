// Makes the start page's offline map data (world/landing/map/*.js) from two public sources, so the page needs no tile server.
//   Natural Earth (public domain): country outlines at 1:50m and 1:10m, and the populated places.
//   OpenStreetMap (ODbL): the coastline and the cities and towns inside the Bay Area box, from one bounded query of the public query service.
// Usage: node extension/make-map-data.js --ne <folder> --osm <folder> --out <folder>
//   <ne folder>  ne_50m_admin_0_countries.geojson, ne_10m_admin_0_countries.geojson, ne_10m_populated_places_simple.geojson
//   <osm folder> coast.json  ( [out:json];way["natural"="coastline"](36.0,-124.5,39.6,-120.0);out geom; )
//                places.json ( [out:json];node["place"~"^(city|town)$"](36.0,-124.5,39.6,-120.0);out; )
// The sources are not kept in this repository (they are big and are other people's data): fetch them again to make the files again.
// Output, one script per tier so a tier is only loaded when the zoom needs it (the world page is sandboxed: a script tag works, a fetch would not):
//   map-a.js world outlines for zoom 3 to 4, map-b.js zoom 5 to 6, map-c.js zoom 7 and up, map-places.js the world's places, map-bay.js the Bay Area's coast and places.
// Format of a tier:   KeoMap.a = { q: 1000, r: [ ring, ring, ... ] }   a ring is [x0, y0, dx, dy, dx, dy, ...], whole numbers of 1/q degree, each step from the one before.
// Format of places:   KeoMap.places = [ [name, lng*1000, lat*1000, population in thousands, min_zoom*10, capital 0|1], ... ]
// Not for: analysis of any kind. The outlines are simplified for drawing at the zooms above and are wrong in detail at any larger zoom.
const fs = require('fs');
const path = require('path');

function arg(name) { const i = process.argv.indexOf('--' + name); if (i < 0 || !process.argv[i + 1]) throw new Error('Missing --' + name); return path.resolve(process.argv[i + 1]); }
const NE = arg('ne'), OSM = arg('osm'), OUT = arg('out');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// The box the OpenStreetMap query asked for: west, south, east, north. The coast is closed along these edges, so it must be the same box.
const BAY_BOX = [-124.5, 36.0, -120.0, 39.6];

// Douglas-Peucker on one ring. Tolerance in degrees (about one screen pixel at the zoom the tier is drawn at).
function simplify(pts, tol) {
  const n = pts.length, keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let md = 0, mi = -1;
    const ax = pts[a][0], ay = pts[a][1], dx = pts[b][0] - ax, dy = pts[b][1] - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0], py = pts[i][1];
      let d;
      if (L === 0) d = Math.hypot(px - ax, py - ay);
      else { const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); d = Math.hypot(px - ax - t * dx, py - ay - t * dy); }
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// Rings -> the tier format. A ring smaller than minSpan (degrees) is dropped: it would be a dot at the tier's zoom.
function encode(rings, tol, minSpan, q) {
  const out = [];
  for (const r of rings) {
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    for (const c of r) { if (c[0] < minx) minx = c[0]; if (c[0] > maxx) maxx = c[0]; if (c[1] < miny) miny = c[1]; if (c[1] > maxy) maxy = c[1]; }
    if (Math.max(maxx - minx, maxy - miny) < minSpan) continue;
    const pts = simplify(r, tol).map((c) => [Math.round(c[0] * q), Math.round(c[1] * q)]);
    const d = [];
    for (const c of pts) { const l = d[d.length - 1]; if (!l || l[0] !== c[0] || l[1] !== c[1]) d.push(c); }
    if (d.length < 4) continue;
    const flat = [d[0][0], d[0][1]];
    for (let k = 1; k < d.length; k++) flat.push(d[k][0] - d[k - 1][0], d[k][1] - d[k - 1][1]);
    out.push(flat);
  }
  return out;
}

function countryRings(file) {
  const rings = [];
  for (const f of readJson(file).features) {
    if (!f.geometry) continue;
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) for (const r of poly) rings.push(r);
  }
  return rings;
}

// OpenStreetMap coastline ways keep the land on their left. Joined end to end, closed ones are islands; open ones run off the box and are
// closed along the box's edge, going the way that keeps the land on the left (counter-clockwise).
function bayLand(coastFile) {
  const [W, S, E, N] = BAY_BOX;
  const ways = readJson(coastFile).elements.filter((e) => e.geometry).map((e) => e.geometry.map((g) => [g.lon, g.lat]));
  const key = (p) => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const byStart = new Map(), ends = new Set();
  ways.forEach((w, i) => { const k = key(w[0]); if (!byStart.has(k)) byStart.set(k, []); byStart.get(k).push(i); ends.add(key(w[w.length - 1])); });
  const used = new Set(), chains = [];
  const follow = (i) => { let pts = ways[i].slice(); used.add(i); for (;;) { const nx = (byStart.get(key(pts[pts.length - 1])) || []).find((j) => !used.has(j)); if (nx === undefined) break; used.add(nx); pts = pts.concat(ways[nx].slice(1)); } return pts; };
  ways.forEach((w, i) => { if (!used.has(i) && !ends.has(key(w[0]))) chains.push(follow(i)); });
  ways.forEach((w, i) => { if (!used.has(i)) chains.push(follow(i)); });
  const inBox = (p) => p[0] >= W && p[0] <= E && p[1] >= S && p[1] <= N;
  const rings = [], pieces = [];
  const clip = (p, q) => {
    let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
    for (const [pp, qq] of [[-dx, p[0] - W], [dx, E - p[0]], [-dy, p[1] - S], [dy, N - p[1]]]) {
      if (pp === 0) { if (qq < 0) return null; } else { const r = qq / pp; if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } }
    }
    return [t0, t1];
  };
  for (const c of chains) {
    if (key(c[0]) === key(c[c.length - 1])) { if (c.some(inBox)) rings.push(c); continue; }
    let cur = null;
    for (let i = 0; i + 1 < c.length; i++) {
      const p = c[i], q = c[i + 1], t = clip(p, q);
      if (!t) { if (cur) { pieces.push(cur); cur = null; } continue; }
      const a = t[0] === 0 ? p : [p[0] + (q[0] - p[0]) * t[0], p[1] + (q[1] - p[1]) * t[0]];
      const b = t[1] === 1 ? q : [p[0] + (q[0] - p[0]) * t[1], p[1] + (q[1] - p[1]) * t[1]];
      if (!cur || t[0] > 0) { if (cur) pieces.push(cur); cur = [a]; }
      cur.push(b);
      if (t[1] < 1) { pieces.push(cur); cur = null; }
    }
    if (cur) pieces.push(cur);
  }
  const PER = 2 * ((E - W) + (N - S)), eps = 1e-9;
  const pos = (p) => {
    if (Math.abs(p[1] - S) < eps) return p[0] - W;
    if (Math.abs(p[0] - E) < eps) return (E - W) + (p[1] - S);
    if (Math.abs(p[1] - N) < eps) return (E - W) + (N - S) + (E - p[0]);
    if (Math.abs(p[0] - W) < eps) return 2 * (E - W) + (N - S) + (N - p[1]);
    return null;
  };
  const corners = [[0, [W, S]], [E - W, [E, S]], [(E - W) + (N - S), [E, N]], [2 * (E - W) + (N - S), [W, N]]];
  const ps = pieces.filter((p) => p.length > 1).map((p) => ({ pts: p, a: pos(p[0]), b: pos(p[p.length - 1]), used: false }));
  if (ps.some((p) => p.a === null || p.b === null)) throw new Error('A coastline piece does not end on the box edge: the query box is not the one in BAY_BOX.');
  const land = [];
  for (const start of ps) {
    if (start.used) continue;
    let poly = start.pts.slice(), cur = start, guard = 0;
    cur.used = true;
    for (;;) {
      const from = cur.b; let best = null, bd = 1e9;
      for (const q of ps) { if (q.used && q !== start) continue; const d = ((q.a - from) % PER + PER) % PER; if (d < bd) { bd = d; best = q; } }
      for (const [s, pt] of corners) { const d = ((s - from) % PER + PER) % PER; if (d > 0 && d < bd) poly.push(pt); }
      if (!best || best === start || ++guard > 50) break;
      best.used = true; poly = poly.concat(best.pts); cur = best;
    }
    land.push(poly);
  }
  return land.concat(rings);
}

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
function write(name, banner, body) {
  const text = '// ' + banner.split('\n').join('\n// ') + '\n(function (g) { var m = g.KeoMap = g.KeoMap || {}; ' + body + ' })(self);\n';
  fs.writeFileSync(path.join(OUT, name), text);
  console.log(name.padEnd(16), kb(text.length).padStart(10));
}

fs.mkdirSync(OUT, { recursive: true });
const NEB = 'Natural Earth (public domain), https://www.naturalearthdata.com/ . Simplified for drawing; made by extension/make-map-data.js.';
// zoom 3 to 4: 1:50m outlines, 1 px about 0.09 degrees at zoom 4; zoom 5 to 6: 1:10m, 0.04; zoom 7 and up: 1:10m, 0.015
const c50 = countryRings(path.join(NE, 'ne_50m_admin_0_countries.geojson')), c10 = countryRings(path.join(NE, 'ne_10m_admin_0_countries.geojson'));
write('map-a.js', NEB + '\nWorld outlines for zoom 3 to 4.', 'm.a = ' + JSON.stringify({ q: 1000, r: encode(c50, 0.09, 0.18, 1000) }) + ';');
write('map-b.js', NEB + '\nWorld outlines for zoom 5 to 6.', 'm.b = ' + JSON.stringify({ q: 1000, r: encode(c10, 0.04, 0.08, 1000) }) + ';');
write('map-c.js', NEB + '\nWorld outlines for zoom 7 and up.', 'm.c = ' + JSON.stringify({ q: 1000, r: encode(c10, 0.015, 0.03, 1000) }) + ';');

// the world's places: every populated place of the Natural Earth list
const places = readJson(path.join(NE, 'ne_10m_populated_places_simple.geojson')).features.map((f) => f.properties).map((p) => [p.name, Math.round(p.longitude * 1000), Math.round(p.latitude * 1000), Math.round(p.pop_max / 1000), Math.round(p.min_zoom * 10), p.adm0cap === 1 ? 1 : 0]);
write('map-places.js', NEB + '\nPopulated places: name, longitude and latitude in 1/1000 degree, population in thousands, min_zoom times ten, capital.', 'm.places = ' + JSON.stringify(places) + ';');

// the Bay Area: the coast and its cities and towns from OpenStreetMap
const OSMB = 'Contains data from OpenStreetMap, (c) OpenStreetMap contributors, available under the Open Database Licence (ODbL) 1.0: https://www.openstreetmap.org/copyright\n'
  + 'This file is a derived database of that data (coastline joined into land polygons inside the box below, simplified; cities and towns) and stays under the ODbL: see NOTICE-OSM.txt.\nMade by extension/make-map-data.js.';
const bayPlaces = readJson(path.join(OSM, 'places.json')).elements.filter((e) => e.tags && e.tags.name && (e.tags.place === 'city' || e.tags.place === 'town'))
  .map((e) => [e.tags.name, Math.round(e.lon * 1000), Math.round(e.lat * 1000), e.tags.place === 'city' ? 1 : 0, Math.round((+e.tags.population || 0) / 100)]);
write('map-bay.js', OSMB, 'm.bay = ' + JSON.stringify({ q: 10000, box: BAY_BOX, r: encode(bayLand(path.join(OSM, 'coast.json')), 0.001, 0.002, 10000), p: bayPlaces }) + ';');
