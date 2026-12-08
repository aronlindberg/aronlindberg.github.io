// Usage (from this folder): npm install d3-geo topojson-client topojson-simplify@3.0.3 us-atlas world-atlas
//   node build-maps.mjs ../assets/maps ../maps.js   (keep node_modules out of git)
// Builds static SVG maps for the civics game, plus maps.js (titles, captions, legends, question links).
// Data: us-atlas (U.S. Census Bureau cartographic boundaries) and world-atlas (Natural Earth). Both public domain.
import fs from 'fs';
import path from 'path';
import {geoPath, geoConicEqualArea, geoAlbersUsa, geoEqualEarth, geoInterpolate} from 'd3-geo';
import {feature, merge} from 'topojson-client';
import {presimplify, simplify} from 'topojson-simplify';

const [, , OUT_DIR, JS_OUT] = process.argv;
fs.mkdirSync(OUT_DIR, {recursive: true});
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
// Light simplification keeps files small; thresholds are planar areas in square degrees.
const usRaw = read('node_modules/us-atlas/states-10m.json');
const us = simplify(presimplify(read('node_modules/us-atlas/states-10m.json')), 1e-4);
const w50 = simplify(presimplify(read('node_modules/world-atlas/countries-50m.json')), 2e-3);
const w110 = read('node_modules/world-atlas/countries-110m.json');

const STATES = feature(us, us.objects.states).features.filter(f => +f.id <= 56);
const STATES_FINE = feature(usRaw, usRaw.objects.states).features.filter(f => +f.id <= 56); // for zoomed-in maps
const C50 = feature(w50, w50.objects.countries).features;
const C110 = feature(w110, w110.objects.countries).features;
const st = n => { const f = STATES.find(s => s.properties.name === n); if (!f) throw new Error('state ' + n); return f; };
const ctry = (n, set = C50) => { const f = set.find(c => c.properties.name === n); if (!f) throw new Error('country ' + n); return f; };
const mergeC = (names, topo = w50) => {
  const g = topo.objects.countries.geometries.filter(x => names.includes(x.properties.name));
  if (g.length !== names.length) throw new Error('merge missing: ' + names.filter(n => !g.some(x => x.properties.name === n)));
  return {type: 'Feature', properties: {}, geometry: merge(topo, g)};
};
const ABBR = {Alabama:'AL',Alaska:'AK',Arizona:'AZ',Arkansas:'AR',California:'CA',Colorado:'CO',Connecticut:'CT',Delaware:'DE','District of Columbia':'DC',Florida:'FL',Georgia:'GA',Hawaii:'HI',Idaho:'ID',Illinois:'IL',Indiana:'IN',Iowa:'IA',Kansas:'KS',Kentucky:'KY',Louisiana:'LA',Maine:'ME',Maryland:'MD',Massachusetts:'MA',Michigan:'MI',Minnesota:'MN',Mississippi:'MS',Missouri:'MO',Montana:'MT',Nebraska:'NE',Nevada:'NV','New Hampshire':'NH','New Jersey':'NJ','New Mexico':'NM','New York':'NY','North Carolina':'NC','North Dakota':'ND',Ohio:'OH',Oklahoma:'OK',Oregon:'OR',Pennsylvania:'PA','Rhode Island':'RI','South Carolina':'SC','South Dakota':'SD',Tennessee:'TN',Texas:'TX',Utah:'UT',Vermont:'VT',Virginia:'VA',Washington:'WA','West Virginia':'WV',Wisconsin:'WI',Wyoming:'WY'};

// Palette (matches the game's notebook theme)
const SEA = '#E6ECF4', PAPER = '#FAFAF8', LAND = '#E2DFD8', LAND_OUT = '#EDEBE6', BORDER = '#FFFFFF';
const BLUE = '#2B4B8A', BLUE_L = '#A9BADB', RUST = '#A85037', RUST_L = '#DDB2A3', GOLD = '#C0A168', GOLD_L = '#E8DCBE', INK = '#1A1A1A', WATER_INK = '#56709A';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r1 = v => Math.round(v * 10) / 10;
const grid = (lon0, lat0, lon1, lat1) => { const c = []; for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) c.push([lon0 + (lon1 - lon0) * i / 12, lat0 + (lat1 - lat0) * j / 12]); return {type: 'MultiPoint', coordinates: c}; };

function frame(proj, focus, {W = 600, pad = 12, maxH = 600, minH = 330, clip = true} = {}) {
  proj.fitWidth(W - 2 * pad, focus);
  const b = geoPath(proj).bounds(focus);
  const H = Math.round(Math.max(minH, Math.min(maxH, b[1][1] - b[0][1] + 2 * pad)));
  proj.fitExtent([[pad, pad], [W - pad, H - pad]], focus);
  if (clip && proj.clipExtent) proj.clipExtent([[-2, -2], [W + 2, H + 2]]);
  return {proj, W, H, path: compactPath(proj), p: ll => proj(ll)};
}
// Path writer: drops vertices closer than `tol` px to the last kept one and writes relative
// commands in tenths of a pixel. Keeps files small at 600px without visible change.
function compactPath(proj, tol = 0.6, minRing = 1.2) {
  const gp = geoPath(proj);
  const fn = obj => {
    const out = []; let ring = [], LX = 0, LY = 0, lx, ly, pend = null, open = false, x0, x1, y0, y1;
    const emit = (x, y) => { const X = Math.round(x * 10), Y = Math.round(y * 10); ring.push(open ? ' ' : 'l', (X - LX) / 10, ',', (Y - LY) / 10); open = true; LX = X; LY = Y; lx = x; ly = y; pend = null; };
    const grow = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    const flush = closed => { if (pend) emit(...pend); if (!closed || x1 - x0 >= minRing || y1 - y0 >= minRing) out.push(...ring, closed ? 'z' : ''); ring = []; };
    const ctx = {
      moveTo(x, y) { if (ring.length) flush(false); const X = Math.round(x * 10), Y = Math.round(y * 10); ring.push('M', X / 10, ',', Y / 10); LX = X; LY = Y; lx = x; ly = y; x0 = x1 = x; y0 = y1 = y; open = false; pend = null; },
      lineTo(x, y) { grow(x, y); if (Math.hypot(x - lx, y - ly) >= tol) emit(x, y); else pend = [x, y]; },
      closePath() { pend = null; flush(true); },
      arc() {}
    };
    gp.context(ctx)(obj); gp.context(null);
    if (ring.length) flush(false);
    return out.length ? out.join('').replace(/ -/g, '-') : null;
  };
  fn.centroid = o => gp.centroid(o); fn.bounds = o => gp.bounds(o);
  return fn;
}
const shape = (fr, f, fill, stroke = BORDER, sw = 0.8) => { const d = fr.path(f); return d ? `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>` : ''; };
const text = (x, y, s, o = {}) => {
  const {size = 13, weight = 600, fill = INK, anchor = 'middle', halo = 'rgba(250,250,248,.92)', italic = false, spacing = 0} = o;
  return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central"${spacing ? ` letter-spacing="${spacing}"` : ''}${italic ? ' font-style="italic"' : ''}${halo ? ` stroke="${halo}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke"` : ''}>${esc(s)}</text>`;
};
const at = (fr, ll, s, o = {}) => { const [x, y] = fr.p(ll); return text(x + (o.dx || 0), y + (o.dy || 0), s, o); };
// Numbered badge with optional leader line from the true point.
function badge(fr, ll, n, dx = 0, dy = 0) {
  const [x, y] = fr.p(ll), bx = x + dx, by = y + dy;
  let s = '';
  if (dx || dy) s += `<line x1="${r1(x)}" y1="${r1(y)}" x2="${r1(bx)}" y2="${r1(by)}" stroke="${INK}" stroke-width="1.2"/><circle cx="${r1(x)}" cy="${r1(y)}" r="3.2" fill="${INK}" stroke="#fff" stroke-width="1.2"/>`;
  return s + `<circle cx="${r1(bx)}" cy="${r1(by)}" r="10.5" fill="${GOLD}" stroke="${INK}" stroke-width="1.4"/>` + text(bx, by + 0.5, n, {size: 12, weight: 700, halo: null});
}
function dot(fr, ll, {r = 4.5, fill = GOLD} = {}) { const [x, y] = fr.p(ll); return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="1.4"/>`; }
function star(fr, ll, {r = 9, fill = GOLD} = {}) {
  const [cx, cy] = fr.p(ll); const pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; pts.push(`${r1(cx + rr * Math.cos(a))},${r1(cy + rr * Math.sin(a))}`); }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"/>`;
}
function leader(fr, ll, dx, dy) { const [x, y] = fr.p(ll); return `<line x1="${r1(x)}" y1="${r1(y)}" x2="${r1(x + dx)}" y2="${r1(y + dy)}" stroke="${INK}" stroke-width="1"/>`; }
const markerDefs = keys => `<defs>${keys.map(([hex, w]) => { const sz = r1(7 + w * 1.6); return `<marker id="ah${hex}_${w * 10}" viewBox="0 0 10 10" refX="7" refY="5" markerUnits="userSpaceOnUse" markerWidth="${sz}" markerHeight="${sz}" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#${hex}"/></marker>`; }).join('')}</defs>`;
function arrow(fr, a, b, {color = RUST, width = 2.5, dash = '', bend = 0} = {}) {
  const ip = geoInterpolate(a, b), coords = [];
  for (let i = 0; i <= 48; i++) coords.push(ip(i / 48));
  let d;
  if (bend) { // quadratic bend in screen space for short arrows
    const [x0, y0] = fr.p(a), [x1, y1] = fr.p(b), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, nx = -(y1 - y0), ny = x1 - x0, L = Math.hypot(nx, ny);
    d = `M${r1(x0)},${r1(y0)}Q${r1(mx + nx / L * bend)},${r1(my + ny / L * bend)} ${r1(x1)},${r1(y1)}`;
  } else d = fr.path({type: 'LineString', coordinates: coords});
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''} marker-end="url(#ah${color.slice(1)}_${Math.round(width * 10)})"/>`;
}
function svg(fr, body, {bg = SEA, defs = ''} = {}) {
  const used = [...new Set([...body.matchAll(/url\(#ah([0-9A-Fa-f]{6}_\d+)\)/g)].map(m => m[1]))].map(k => { const [hex, w] = k.split('_'); return [hex, w / 10]; });
  if (used.length) defs += markerDefs(used);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fr.W} ${fr.H}" width="${fr.W}" height="${fr.H}" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">${defs}<rect width="${fr.W}" height="${fr.H}" fill="${bg}"/>${body}<rect x=".5" y=".5" width="${fr.W - 1}" height="${fr.H - 1}" fill="none" stroke="#E2E0DC"/></svg>`;
}
const worldBackdrop = (fr, set = C50, except = []) => set.filter(c => !except.includes(c.properties.name)).map(c => shape(fr, c, LAND_OUT, '#FFFFFF', 0.6)).join('');
const statesLayer = (fr, fillFor, sw = 0.8, set = STATES) => set.map(f => shape(fr, f, fillFor(f.properties.name) || LAND, BORDER, sw)).join('');
const stateLabel = (fr, name, o = {}) => { const [x, y] = fr.path.centroid(st(name)); return text(x + (o.dx || 0), y + (o.dy || 0), o.label || ABBR[name], {size: 11, weight: 700, ...o}); };

const THIRTEEN = ['New Hampshire', 'Massachusetts', 'Rhode Island', 'Connecticut', 'New York', 'New Jersey', 'Pennsylvania', 'Delaware', 'Maryland', 'Virginia', 'North Carolina', 'South Carolina', 'Georgia'];
const MAPS = [];
const add = (key, fr, body, meta, opts) => { fs.writeFileSync(path.join(OUT_DIR, key + '.svg'), svg(fr, body, opts)); MAPS.push({key, img: `assets/maps/${key}.svg`, w: fr.W, h: fr.H, ...meta}); };

// 1. The 13 original states
{
  const fr = frame(geoConicEqualArea().parallels([30, 44]).rotate([77, 0]), grid(-85.5, 30.2, -66.8, 47.3), {maxH: 640});
  let b = worldBackdrop(fr, C50, ['United States of America']) + statesLayer(fr, n => THIRTEEN.includes(n) ? BLUE : LAND);
  const off = {Delaware: [30, 10], 'Rhode Island': [26, 16], 'New Jersey': [30, 4], Maryland: [0, -2], Connecticut: [0, 2], 'New Hampshire': [0, 6], Massachusetts: [-6, -2]};
  for (const n of THIRTEEN) {
    const [dx, dy] = off[n] || [0, 0], [x, y] = fr.path.centroid(st(n));
    if (['Delaware', 'Rhode Island', 'New Jersey'].includes(n)) b += `<line x1="${r1(x)}" y1="${r1(y)}" x2="${r1(x + dx - 10)}" y2="${r1(y + dy)}" stroke="${INK}" stroke-width="1"/>` + text(x + dx, y + dy, ABBR[n], {size: 12, weight: 700, anchor: 'start'});
    else b += text(x + dx, y + dy, ABBR[n], {size: 12, weight: 700, fill: '#fff', halo: null});
  }
  b += at(fr, [-69.5, 36.5], 'Atlantic Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 14});
  add('thirteen', fr, b, {
    title: 'The 13 original states', qs: [81, 121],
    alt: 'Map of the eastern United States with the 13 original states highlighted along the Atlantic coast, from New Hampshire to Georgia.',
    legend: [[BLUE, 'The 13 original states (shown with today’s borders)']],
    points: ['NH New Hampshire', 'MA Massachusetts', 'RI Rhode Island', 'CT Connecticut', 'NY New York', 'NJ New Jersey', 'PA Pennsylvania', 'DE Delaware', 'MD Maryland', 'VA Virginia', 'NC North Carolina', 'SC South Carolina', 'GA Georgia'],
    pointsStyle: 'columns',
    caption: 'The 13 British colonies stretched along the Atlantic coast. After independence they became the first 13 states, remembered by the 13 stripes on the flag. Borders changed over time: Maine, for example, was part of Massachusetts until 1820.',
  });
}

// 2. Revolutionary War places
{
  const fr = frame(geoConicEqualArea().parallels([34, 44]).rotate([75, 0]), grid(-79.8, 36.6, -69.6, 44.2), {maxH: 600});
  let b = worldBackdrop(fr, C50, ['United States of America']) + statesLayer(fr, n => THIRTEEN.includes(n) ? BLUE_L : LAND);
  for (const n of ['New York', 'Pennsylvania', 'Virginia', 'Massachusetts', 'New Hampshire', 'Maryland']) b += stateLabel(fr, n, {fill: '#3c4f73', halo: null, size: 11, dx: n === 'Maryland' ? -40 : n === 'New York' ? 10 : 0, dy: n === 'Maryland' ? 6 : n === 'Virginia' ? -10 : 0});
  const P = [[[-71.0608, 42.3763], 22, 4], [[-75.1500, 39.9489], 22, 20], [[-74.7429, 40.2171], 20, -18], [[-73.6370, 43.0], 0, 0], [[-75.4438, 40.0967], -24, 10], [[-76.5097, 37.2388], 22, 6]];
  P.forEach(([ll, dx, dy], i) => { b += badge(fr, ll, i + 1, dx, dy); });
  b += at(fr, [-70.6, 38.6], 'Atlantic Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 14});
  add('revolution', fr, b, {
    title: 'Where the Revolution happened', qs: [76, 80],
    alt: 'Map of the northeastern original states with six numbered places from the American Revolution: Bunker Hill, Philadelphia, Trenton, Saratoga, Valley Forge, and Yorktown.',
    legend: [[BLUE_L, 'Original states'], ['badge', 'Places named in the guide’s answers']],
    points: ['Battle of Bunker Hill · Boston, Massachusetts · June 1775', 'Declaration of Independence adopted · Philadelphia, Pennsylvania · July 1776', 'Washington crosses the Delaware to attack Trenton, New Jersey · December 1776', 'Battle of Saratoga, New York · fall 1777 · a turning point that brought France in as an ally', 'Valley Forge encampment · Pennsylvania · winter 1777–78', 'British surrender at Yorktown, Virginia · October 1781'],
    caption: 'The fighting began in Massachusetts in 1775 and effectively ended with the British surrender at Yorktown in 1781. Britain recognized American independence in the Treaty of Paris (1783).',
  });
}

// 3. Louisiana Purchase
{
  const LOWER = {type: 'FeatureCollection', features: STATES.filter(f => !['Alaska', 'Hawaii'].includes(f.properties.name))};
  const fr = frame(geoConicEqualArea().parallels([29.5, 45.5]).rotate([96, 0]), LOWER, {maxH: 420});
  const ALL = ['Arkansas', 'Missouri', 'Iowa', 'Oklahoma', 'Kansas', 'Nebraska'];
  const PART = ['Minnesota', 'North Dakota', 'South Dakota', 'Montana', 'Wyoming', 'Colorado', 'New Mexico', 'Texas', 'Louisiana'];
  let b = worldBackdrop(fr, C50, ['United States of America']) + statesLayer(fr, n => ALL.includes(n) ? BLUE : PART.includes(n) ? BLUE_L : LAND);
  for (const n of ALL) b += stateLabel(fr, n, {fill: '#fff', halo: null});
  for (const n of PART) b += stateLabel(fr, n, {fill: '#1f3563', halo: null, dx: n === 'Louisiana' ? -6 : n === 'Minnesota' ? 6 : 0, dy: n === 'Minnesota' ? 6 : n === 'Texas' ? 10 : 0});
  b += star(fr, [-90.0715, 29.9511], {r: 8}) + at(fr, [-90.0715, 29.9511], 'New Orleans', {dx: 10, dy: 12, anchor: 'start', size: 12});
  b += at(fr, [-91, 26.6], 'Gulf of Mexico', {italic: true, fill: WATER_INK, weight: 500, size: 12});
  add('louisiana', fr, b, {
    title: 'The Louisiana Purchase, 1803', qs: [90, 87],
    alt: 'Map of the lower 48 states. Six states lie entirely inside the Louisiana Purchase and nine partly, stretching from Louisiana north to Montana and Minnesota.',
    legend: [[BLUE, 'Entirely inside the purchase (6 of today’s states)'], [BLUE_L, 'Partly inside (9 of today’s states)'], ['star', 'New Orleans']],
    caption: 'In 1803 the United States bought the Louisiana Territory from France for $15 million, roughly doubling the country’s size. The land ran from the Mississippi River west toward the Rocky Mountains and became all or part of 15 states. Native nations already lived across this land.',
  });
}

// 4. The Civil War
{
  const fr = frame(geoConicEqualArea().parallels([29.5, 45.5]).rotate([88, 0]), grid(-104.5, 25, -67, 47.5), {maxH: 460});
  const CSA = ['South Carolina', 'Mississippi', 'Florida', 'Alabama', 'Georgia', 'Louisiana', 'Texas', 'Virginia', 'Arkansas', 'North Carolina', 'Tennessee'];
  const BORDERS = ['Delaware', 'Maryland', 'Kentucky', 'Missouri', 'West Virginia'];
  const UNION = ['Maine', 'New Hampshire', 'Vermont', 'Massachusetts', 'Rhode Island', 'Connecticut', 'New York', 'New Jersey', 'Pennsylvania', 'Ohio', 'Indiana', 'Illinois', 'Michigan', 'Wisconsin', 'Minnesota', 'Iowa', 'Kansas', 'California', 'Oregon', 'Nevada'];
  let b = worldBackdrop(fr, C50, ['United States of America']) + statesLayer(fr, n => CSA.includes(n) ? RUST : BORDERS.includes(n) ? BLUE_L : UNION.includes(n) ? BLUE : '#D3CFC6');
  b += text(...fr.p([-86.2, 40.3]), 'UNION', {size: 15, weight: 700, fill: '#fff', halo: null, spacing: 2});
  b += text(...fr.p([-98.8, 31.4]), 'CONFEDERACY', {size: 15, weight: 700, fill: '#fff', halo: null, spacing: 2});
  b += arrow(fr, [-84.388, 33.749], [-81.0912, 32.0809], {color: INK, width: 2.4, dash: '5 4'});
  const P = [[[-79.8747, 32.7523], 24, 10], [[-77.7447, 39.4737], -26, 4], [[-77.2258, 39.8112], 10, -24], [[-90.8779, 32.3525], -24, 0], [[-82.8, 32.95], 0, -18], [[-78.7964, 37.3770], -26, 10]];
  P.forEach(([ll, dx, dy], i) => { b += badge(fr, ll, i + 1, dx, dy); });
  b += at(fr, [-72, 34.5], 'Atlantic Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 13});
  add('civilwar', fr, b, {
    title: 'The Civil War, 1861–1865', qs: [92, 93, 94, 95, 96],
    alt: 'Map of the eastern and central United States during the Civil War. Northern states are blue for the Union, eleven southern states are rust for the Confederacy, border states are light blue, and six numbered markers show major events.',
    legend: [[BLUE, 'Union states'], [BLUE_L, 'Border states: allowed slavery but stayed in the Union'], [RUST, 'Confederate states (11)'], ['#D3CFC6', 'Territories, not yet states'], ['badge', 'Events named in the guide’s answers']],
    points: ['Fort Sumter, South Carolina · April 1861 · the war begins', 'Battle of Antietam (Sharpsburg), Maryland · September 1862', 'Battle of Gettysburg, Pennsylvania · July 1863', 'Siege of Vicksburg, Mississippi · surrendered July 1863', 'Sherman’s March from Atlanta to Savannah, Georgia · late 1864 (dashed arrow)', 'Surrender at Appomattox Court House, Virginia · April 1865'],
    caption: 'Eleven southern states left the Union and formed the Confederacy; slavery was at the center of the conflict. Lincoln’s Emancipation Proclamation (1863) applied to the Confederate states. The Union won in 1865, and the 13th Amendment abolished slavery nationwide. West Virginia split from Virginia and joined the Union in 1863. Today’s borders are shown.',
  });
}

// 5. Fifty states and Washington, D.C.
{
  const ALLST = {type: 'FeatureCollection', features: STATES};
  const fr = frame(geoAlbersUsa(), ALLST, {maxH: 400, clip: false});
  let b = statesLayer(fr, n => n === 'District of Columbia' ? BLUE : BLUE, 0.9);
  b += leader(fr, [-77.0369, 38.9072], 40, 34) + star(fr, [-77.0369, 38.9072], {r: 8.5}) + at(fr, [-77.0369, 38.9072], 'Washington, D.C.', {dx: 62, dy: 46, anchor: 'end', size: 12});
  b += at(fr, [-152, 64], 'Alaska', {size: 11, fill: '#fff', halo: null}) + at(fr, [-156.3, 20.8], 'Hawaii', {size: 11, dx: 30, dy: -16});
  add('fifty', fr, b, {
    title: '50 states and the nation’s capital', qs: [21, 27, 119, 122],
    alt: 'Map of all 50 U.S. states, including Alaska and Hawaii shown in boxes, with a star marking Washington, D.C., on the East Coast.',
    legend: [[BLUE, '50 states: one star each on the flag, two U.S. senators each'], ['star', 'Washington, D.C.: the nation’s capital, not a state']],
    caption: 'There are 50 states, so the flag has 50 stars and the Senate has 100 senators (50 × 2). Washington, D.C., is the capital of the United States; it is a federal district, not a state. Alaska and Hawaii are moved and resized here to fit.',
  }, {bg: PAPER});
}

// 6. Statue of Liberty
{
  const fr = frame(geoConicEqualArea().parallels([39, 42]).rotate([74, 0]), grid(-75.25, 40.05, -73.05, 41.25), {maxH: 420});
  let b = worldBackdrop(fr, C50, ['United States of America']) + statesLayer(fr, n => n === 'New York' ? BLUE_L : n === 'New Jersey' ? GOLD_L : LAND, 1.2, STATES_FINE);
  b += at(fr, [-74.5, 40.42], 'NEW JERSEY', {size: 13, weight: 700, fill: '#6f5a2c', halo: null, spacing: 1.5});
  b += at(fr, [-73.85, 41.05], 'NEW YORK', {dx: 22, size: 13, weight: 700, fill: '#1f3563', halo: null, spacing: 1.5});
  b += at(fr, [-73.55, 40.82], 'Long Island', {size: 11, weight: 500, fill: '#1f3563', halo: null});
  b += leader(fr, [-74.0445, 40.6892], 22, 52) + star(fr, [-74.0445, 40.6892], {r: 9}) + at(fr, [-74.0445, 40.6892], 'Statue of Liberty', {dx: 26, dy: 60, anchor: 'start', size: 13, weight: 700}) + at(fr, [-74.0445, 40.6892], 'on Liberty Island, New York Harbor', {dx: 26, dy: 77, anchor: 'start', size: 11, weight: 500});
  b += dot(fr, [-73.9857, 40.7484], {r: 4, fill: INK}) + at(fr, [-73.9857, 40.7484], 'New York City', {dx: 8, dy: -10, anchor: 'start', size: 12});
  b += at(fr, [-73.5, 40.18], 'Atlantic Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 13});
  add('liberty', fr, b, {
    title: 'Where is the Statue of Liberty?', qs: [120],
    alt: 'Map of the New York City area. A star marks the Statue of Liberty on Liberty Island in New York Harbor, between New York and New Jersey.',
    legend: [[BLUE_L, 'New York'], [GOLD_L, 'New Jersey'], ['star', 'Statue of Liberty, on Liberty Island']],
    caption: 'The Statue of Liberty stands on Liberty Island in New York Harbor, very close to the New Jersey shore. That is why “New York Harbor,” “Liberty Island,” “New Jersey,” “near New York City,” and “on the Hudson” are all accepted answers. France gave the statue to the United States; it was dedicated in 1886.',
  });
}

// 7. September 11, 2001
{
  const fr = frame(geoConicEqualArea().parallels([38, 42]).rotate([76, 0]), grid(-80.6, 38.2, -70.6, 41.9), {maxH: 420});
  let b = worldBackdrop(fr, C50, ['United States of America']) + statesLayer(fr, n => ['New York', 'Pennsylvania', 'Virginia'].includes(n) ? BLUE_L : LAND, 1, STATES_FINE);
  for (const [n, dx, dy] of [['Pennsylvania', 0, -30], ['New York', 10, 0], ['Virginia', -20, -10], ['New Jersey', 4, 10], ['Maryland', -30, 10], ['Connecticut', 0, 0], ['West Virginia', 0, 0]]) b += stateLabel(fr, n, {dx, dy, fill: '#3c4f73', halo: null, size: 11});
  b += badge(fr, [-74.0134, 40.7115], 1, 20, 12) + at(fr, [-74.0134, 40.7115], 'World Trade Center', {dx: 34, dy: 5, anchor: 'start', size: 12}) + at(fr, [-74.0134, 40.7115], 'New York City', {dx: 34, dy: 21, anchor: 'start', size: 11, weight: 500});
  b += badge(fr, [-77.0563, 38.8719], 2, 18, 8) + at(fr, [-77.0563, 38.8719], 'The Pentagon', {dx: 32, dy: 1, anchor: 'start', size: 12}) + at(fr, [-77.0563, 38.8719], 'Arlington, Virginia', {dx: 32, dy: 17, anchor: 'start', size: 11, weight: 500});
  b += badge(fr, [-78.9064, 40.0515], 3, 0, 22) + at(fr, [-78.9064, 40.0515], 'Field near Shanksville, Pennsylvania', {dx: 0, dy: 42, size: 12});
  add('nine11', fr, b, {
    title: 'September 11, 2001', qs: [115],
    alt: 'Map of the northeastern United States with three numbered places: the World Trade Center in New York City, the Pentagon in Arlington, Virginia, and a field near Shanksville, Pennsylvania.',
    legend: [['badge', 'The three places where hijacked planes crashed']],
    points: ['Two planes crashed into the World Trade Center towers in New York City.', 'A plane crashed into the Pentagon, the headquarters of the U.S. Department of Defense, in Arlington, Virginia.', 'Passengers fought back against the hijackers of a fourth plane, which was aimed at Washington, D.C. It crashed in a field in Pennsylvania.'],
    caption: 'On September 11, 2001, terrorists hijacked four airplanes and attacked the United States. Nearly 3,000 people were killed.',
  });
}

// 8. American Indian nations
{
  const ALLST = {type: 'FeatureCollection', features: STATES};
  const fr = frame(geoAlbersUsa(), ALLST, {maxH: 400, clip: false});
  let b = statesLayer(fr, () => LAND, 0.9);
  b += arrow(fr, [-84.9083, 34.5401], [-94.85, 35.86], {color: RUST, width: 2.6, dash: '6 4', bend: 30});
  b += at(fr, [-89.2, 33.6], 'Trail of Tears, 1838–39', {size: 11, fill: '#7a3523', weight: 700});
  const P = [
    [[-94.9700, 35.9154], 'Cherokee Nation · Tahlequah, Oklahoma', 14, -18],
    [[-83.3149, 35.4743], 'Eastern Band of Cherokee Indians · Cherokee, North Carolina', 20, -16],
    [[-96.3708, 33.9940], 'Choctaw Nation · Durant, Oklahoma', -16, 18],
    [[-80.2120, 26.0460], 'Seminole Tribe of Florida · Hollywood, Florida', 22, 0],
    [[-109.0526, 35.6807], 'Navajo Nation · Window Rock, Arizona', 18, 14],
    [[-110.6248, 35.8722], 'Hopi Tribe · Kykotsmovi Village, Arizona', -14, -18],
    [[-105.5452, 36.4392], 'Taos Pueblo · New Mexico', 16, -14],
    [[-102.5563, 43.0255], 'Oglala Lakota (Sioux) · Pine Ridge, South Dakota', 0, 20],
    [[-107.4609, 45.6016], 'Crow Nation · Crow Agency, Montana', 0, 20],
    [[-113.0134, 48.5569], 'Blackfeet Nation · Browning, Montana', -16, 14],
    [[-74.6700, 44.9800], 'Mohawk (Akwesasne) · New York', 0, -20],
    [[-75.6500, 43.0800], 'Oneida Indian Nation · New York', -20, 10],
    [[-156.7886, 71.2906], 'Iñupiat · Utqiaġvik, Alaska', 0, 18],
  ];
  P.forEach(([ll, , dx, dy], i) => { b += badge(fr, ll, i + 1, dx, dy); });
  add('tribes', fr, b, {
    title: 'Some American Indian nations today', qs: [74, 117],
    alt: 'Map of the United States with 13 numbered markers for present-day tribal nations named in the guide, and a dashed arrow for the Trail of Tears from Georgia to Oklahoma.',
    legend: [['badge', 'Seat of the tribal government today'], ['arrow', 'Trail of Tears: forced removal of the Cherokee, 1838–39']],
    points: P.map(x => x[1]),
    caption: 'Native peoples lived across North America long before Europeans arrived. Today there are 574 federally recognized tribal nations. Many were forced off their homelands: in 1838–39 the U.S. government removed the Cherokee from the Southeast to Indian Territory, now Oklahoma, on the Trail of Tears. The Eastern Band of Cherokee descends from Cherokee who remained in North Carolina.',
  }, {bg: PAPER});
}

// 9. Colonists cross the Atlantic
{
  const fr = frame(geoConicEqualArea().parallels([35, 55]).rotate([40, 0]), grid(-90, 26, 8, 58), {maxH: 380});
  let b = C50.map(c => shape(fr, c, c.properties.name === 'United Kingdom' ? GOLD_L : LAND_OUT, '#FFFFFF', 0.6)).join('');
  b += STATES.filter(f => THIRTEEN.includes(f.properties.name)).map(f => shape(fr, f, BLUE, BLUE, 0.5)).join('');
  b += arrow(fr, [-4.14, 50.37], [-70.2, 42.1], {color: BLUE, width: 2.4, bend: 46}) + arrow(fr, [-0.128, 51.2], [-76.2, 37.0], {color: RUST, width: 2.4, bend: -46});
  b += at(fr, [-2.5, 53.2], 'England', {size: 12, dx: 24, anchor: 'start'});
  b += at(fr, [-70.667, 41.958], 'Plymouth, 1620', {dx: -6, dy: -14, anchor: 'end', size: 12});
  b += at(fr, [-76.7774, 37.2096], 'Jamestown, 1607', {dx: -6, dy: 16, anchor: 'end', size: 12});
  b += at(fr, [-37, 53.6], 'Mayflower, 1620', {size: 11, fill: BLUE, weight: 700});
  b += at(fr, [-40, 36.4], 'Virginia Company ships, 1607', {size: 11, fill: '#7a3523', weight: 700});
  b += at(fr, [-46, 30], 'Atlantic Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 14});
  add('colonists', fr, b, {
    title: 'Colonists cross the Atlantic', qs: [73],
    alt: 'Map of the North Atlantic with arrows from England to Jamestown, Virginia, in 1607 and to Plymouth, Massachusetts, in 1620. The 13 original colonies are highlighted.',
    legend: [[GOLD_L, 'England (today’s United Kingdom)'], [BLUE, 'Area of the 13 colonies'], ['arrow', 'Two famous voyages']],
    caption: 'Jamestown, Virginia (1607), was the first lasting English settlement in North America. The Pilgrims sailed on the Mayflower and founded Plymouth (1620), seeking religious freedom. Over time colonists also came from Scotland, Ireland, the Netherlands, Germany, France, and elsewhere, for freedom, land, and economic opportunity.',
  });
}

// 10. Forced voyages of enslaved Africans
{
  const fr = frame(geoEqualEarth().rotate([30, 0]), grid(-96, -36, 33, 40), {maxH: 460});
  const ORIGIN = ['Senegal', 'Gambia', 'Guinea-Bissau', 'Guinea', 'Sierra Leone', 'Liberia', "Côte d'Ivoire", 'Ghana', 'Togo', 'Benin', 'Nigeria', 'Cameroon', 'Eq. Guinea', 'Gabon', 'Congo', 'Dem. Rep. Congo', 'Angola'];
  let b = C50.map(c => shape(fr, c, ORIGIN.includes(c.properties.name) ? RUST_L : LAND_OUT, '#FFFFFF', 0.5)).join('');
  b += arrow(fr, [2.3, 5.5], [-38.5, -12.97], {color: RUST, width: 6}) + arrow(fr, [12.5, -8.8], [-43.2, -22.9], {color: RUST, width: 6});
  b += arrow(fr, [-1.5, 4.6], [-72, 18.6], {color: RUST, width: 5.5}) + arrow(fr, [-17.4, 14.7], [-79.93, 32.78], {color: RUST, width: 2});
  b += at(fr, [8, 14], 'West Africa', {size: 12}) + at(fr, [22, -4], 'West-Central Africa', {size: 12}) + at(fr, [-52, -9], 'Brazil', {size: 12}) + at(fr, [-75, 23.4], 'Caribbean', {size: 12}) + at(fr, [-89, 37], 'North America', {size: 12});
  b += at(fr, [-26, -28], 'Atlantic Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 14});
  add('slavetrade', fr, b, {
    title: 'The forced voyages of enslaved Africans', qs: [75],
    alt: 'Map of the Atlantic Ocean with thick arrows from the west coast of Africa to Brazil and the Caribbean, and a thinner arrow to North America.',
    legend: [[RUST_L, 'Coastal regions where most captives were taken (today’s countries)'], ['arrow', 'Main routes; wider arrows carried more people']],
    caption: 'From the 1500s to the 1860s, about 12.5 million Africans were forced onto slave ships, and about 10.7 million survived the crossing. Most were taken to Brazil and the Caribbean; about 400,000 were brought directly to mainland North America. Enslaved people did not choose to come; they were kidnapped, sold, and transported by force.',
  });
}

// 11. World War I at sea
{
  const fr = frame(geoConicEqualArea().parallels([40, 60]).rotate([28, 0]), grid(-80, 32, 34, 62), {maxH: 380});
  const ALLIES = ['United Kingdom', 'France', 'Italy', 'Russia'], CENTRAL = ['Austria', 'Hungary', 'Turkey', 'Bulgaria'];
  let b = C50.map(c => { const n = c.properties.name; return shape(fr, c, n === 'United States of America' ? BLUE : n === 'Germany' ? RUST : ALLIES.includes(n) ? BLUE_L : CENTRAL.includes(n) ? RUST_L : LAND_OUT, '#FFFFFF', 0.5); }).join('');
  b += arrow(fr, [-72.5, 40.4], [-14, 49.5], {color: BLUE, width: 2, dash: '6 5'}) + at(fr, [-42, 42.2], 'Atlantic shipping lanes', {dy: -24, size: 11, fill: BLUE});
  b += star(fr, [-8.55, 51.42], {r: 8}) + at(fr, [-8.55, 51.42], 'Lusitania sunk, May 1915', {dx: -12, dy: -16, anchor: 'end', size: 12});
  b += at(fr, [9.5, 55.9], 'Germany', {size: 11, fill: '#7a3523'}) + at(fr, [2.5, 46.6], 'France', {size: 11, fill: '#1f3563', halo: null}) + at(fr, [-2, 54], 'UK', {size: 11, fill: '#1f3563', halo: null}) + at(fr, [12.6, 42.9], 'Italy', {size: 10, fill: '#1f3563', halo: null}) + at(fr, [36, 57], 'Russia', {size: 11, fill: '#1f3563', halo: null}) + at(fr, [-76, 35.6], 'United States', {dx: 22, dy: 4, size: 12, fill: BLUE, weight: 700});
  add('wwi', fr, b, {
    title: 'World War I: attacks at sea', qs: [101],
    alt: 'Map of the North Atlantic and Europe. The United States is blue, Germany is rust, and a star marks where the Lusitania was sunk off the coast of Ireland in 1915.',
    legend: [[BLUE, 'United States'], [BLUE_L, 'Allied Powers named in the guide: UK, France, Italy, Russia'], [RUST, 'Germany'], [RUST_L, 'Other Central Powers (shown with today’s borders)'], ['star', 'Where the Lusitania was sunk']],
    caption: 'German submarines, called U-boats, attacked ships in the Atlantic. In 1915 a U-boat sank the British passenger ship Lusitania off Ireland, killing 128 Americans. When Germany restarted unlimited submarine attacks in 1917, the United States entered the war on the side of the Allies.',
  });
}

// 12. Pearl Harbor
{
  const fr = frame(geoConicEqualArea().parallels([20, 50]).rotate([172, 0]), grid(126, 12, 246, 58), {maxH: 380});
  let b = C50.map(c => { const n = c.properties.name; return shape(fr, c, n === 'Japan' ? RUST : n === 'United States of America' ? BLUE : LAND_OUT, '#FFFFFF', 0.5); }).join('');
  b += arrow(fr, [147.6, 45.2], [-158.2, 22.2], {color: RUST, width: 2.4, dash: '6 5'});
  b += star(fr, [-157.9507, 21.3649], {r: 9}) + at(fr, [-157.9507, 21.3649], 'Pearl Harbor, Hawaii', {dy: 20, size: 12}) + at(fr, [-157.9507, 21.3649], 'December 7, 1941', {dy: 36, size: 11, weight: 500});
  b += at(fr, [138.5, 36.5], 'Japan', {size: 12, dx: -26, dy: -20}) + at(fr, [-119.5, 44], 'United States', {size: 11, fill: '#fff', halo: null, dx: 46, dy: -4}) + at(fr, [-152, 64], 'Alaska', {size: 11, fill: '#fff', halo: null});
  b += at(fr, [178, 40], 'Japanese fleet', {size: 11, fill: '#7a3523', weight: 700});
  b += at(fr, [-170, 28], 'Pacific Ocean', {italic: true, fill: WATER_INK, weight: 500, size: 14});
  add('pearl', fr, b, {
    title: 'Pearl Harbor, 1941', qs: [106],
    alt: 'Map of the North Pacific with Japan in rust and the United States in blue. A dashed arrow runs from northern Japan to a star at Pearl Harbor, Hawaii.',
    legend: [[RUST, 'Japan'], [BLUE, 'United States (Hawaii was a U.S. territory in 1941)'], ['arrow', 'Route of the Japanese attack fleet'], ['star', 'Pearl Harbor naval base']],
    caption: 'On December 7, 1941, Japanese planes attacked the U.S. naval base at Pearl Harbor, Hawaii, killing more than 2,400 Americans. The next day, the United States declared war on Japan and entered World War II. Hawaii did not become a state until 1959.',
  });
}

// 13. The Cold War
{
  const proj = geoEqualEarth().rotate([-10, 0]);
  const W = 600, pad = 8;
  proj.fitWidth(W - 2 * pad, {type: 'Sphere'});
  const top = proj([10, 83])[1], bot = proj([10, -57])[1];
  const H = Math.round(bot - top + 2 * pad);
  proj.translate([proj.translate()[0], proj.translate()[1] - top + pad]);
  proj.clipExtent([[-2, -2], [W + 2, H + 2]]);
  const fr = {proj, W, H, path: compactPath(proj), p: ll => proj(ll)};
  const USSR = ['Russia', 'Ukraine', 'Belarus', 'Moldova', 'Estonia', 'Latvia', 'Lithuania', 'Georgia', 'Armenia', 'Azerbaijan', 'Kazakhstan', 'Uzbekistan', 'Turkmenistan', 'Kyrgyzstan', 'Tajikistan'];
  let b = `<path d="${fr.path({type: 'Sphere'})}" fill="${SEA}"/>`;
  b += C110.filter(c => c.properties.name !== 'Antarctica').map(c => { const n = c.properties.name; return shape(fr, c, n === 'United States of America' ? BLUE : ['North Korea', 'South Korea', 'Vietnam'].includes(n) ? GOLD : USSR.includes(n) ? RUST : LAND_OUT, '#FFFFFF', 0.4); }).join('');
  b += shape(fr, mergeC(USSR, w110), 'none', '#5a2414', 1.1);
  b += at(fr, [-124.6, 41], 'United States', {anchor: 'end', dx: -5, size: 12, fill: BLUE, weight: 700});
  b += at(fr, [90, 61], 'Soviet Union (USSR)', {size: 12, fill: '#fff', halo: null});
  b += leader(fr, [127.5, 38.5], 46, 6) + at(fr, [127.5, 38.5], 'Korea', {dx: 50, dy: 6, anchor: 'start', size: 12});
  b += leader(fr, [106.5, 15.5], 40, 22) + at(fr, [106.5, 15.5], 'Vietnam', {dx: 44, dy: 24, anchor: 'start', size: 12});
  add('coldwar', fr, b, {
    title: 'The Cold War', qs: [108, 109, 110, 111],
    alt: 'World map with the United States in blue, the Soviet Union in rust across northern Europe and Asia, and Korea and Vietnam highlighted in gold.',
    legend: [[BLUE, 'United States'], [RUST, 'Soviet Union (USSR), shown as the 15 countries it later split into'], [GOLD, 'Korea and Vietnam, where the U.S. fought to stop communism from spreading']],
    caption: 'After World War II, the United States and the Soviet Union became rival superpowers. They never fought each other directly, but the U.S. feared the spread of communism and nuclear war. That fear led the U.S. into the Korean War (1950–1953) and the Vietnam War. The Soviet Union broke apart in 1991.',
  }, {bg: PAPER});
}

// 14 & 15. Middle East: Gulf War, and conflicts after 9/11
function middleEast(key, bbox, fills, labels, extra, meta) {
  const fr = frame(geoConicEqualArea().parallels([20, 40]).rotate([-(bbox[0] + bbox[2]) / 2, 0]), grid(...bbox), {maxH: 420});
  let b = C50.map(c => shape(fr, c, fills[c.properties.name] || LAND_OUT, '#FFFFFF', 0.6)).join('');
  for (const [ll, s, o] of labels) b += at(fr, ll, s, {size: 12, ...o});
  b += extra(fr);
  add(key, fr, b, meta);
}
middleEast('gulf', [34, 21.5, 59, 38.5], {Iraq: RUST, Kuwait: BLUE, 'Saudi Arabia': BLUE_L},
  [[[43.6, 33.2], 'Iraq', {fill: '#fff', halo: null}], [[44.5, 24.2], 'Saudi Arabia', {fill: '#1f3563', halo: null}], [[53.5, 32.5], 'Iran', {fill: '#6B6860', halo: null}], [[51, 27.4], 'Persian Gulf', {italic: true, fill: WATER_INK, weight: 500}]],
  fr => arrow(fr, [45.4, 31.7], [47.75, 29.45], {color: INK, width: 2.6}) + leader(fr, [47.6, 29.3], 40, 14) + at(fr, [47.6, 29.3], 'Kuwait', {dx: 44, dy: 14, anchor: 'start', size: 12}),
  {title: 'The Persian Gulf War, 1990–1991', qs: [114],
    alt: 'Map of the Middle East with Iraq in rust, its small southern neighbor Kuwait in blue, Saudi Arabia in light blue, and an arrow from Iraq into Kuwait.',
    legend: [[RUST, 'Iraq'], [BLUE, 'Kuwait'], [BLUE_L, 'Saudi Arabia, where coalition forces gathered'], ['arrow', 'Iraq invades Kuwait, August 1990']],
    caption: 'In August 1990, Iraq invaded its small neighbor Kuwait. In early 1991, a U.S.-led coalition of many countries forced the Iraqi military out of Kuwait.'});
middleEast('afghanistan', [36, 24, 74, 41], {Afghanistan: RUST, Iraq: RUST_L},
  [[[66, 33.8], 'Afghanistan', {fill: '#fff', halo: null}], [[66, 32.3], '2001–2021', {fill: '#fff', halo: null, size: 11, weight: 500}], [[43.6, 33.4], 'Iraq', {fill: '#5a2414', halo: null}], [[43.6, 31.9], '2003–2011', {fill: '#5a2414', halo: null, size: 11, weight: 500}], [[54, 32.5], 'Iran', {fill: '#6B6860', halo: null}], [[69.5, 28.6], 'Pakistan', {fill: '#6B6860', halo: null}]],
  () => '',
  {title: 'U.S. wars after September 11', qs: [116],
    alt: 'Map of the Middle East and Central Asia with Afghanistan in rust and Iraq in light rust.',
    legend: [[RUST, 'Afghanistan: war began in 2001'], [RUST_L, 'Iraq: war began in 2003']],
    caption: 'After the September 11 attacks, the United States went to war in Afghanistan, where the al-Qaeda terrorist group was based. The war lasted until 2021. The United States also fought a war in Iraq from 2003 to 2011. Both are part of what was called the Global War on Terror.'});

// Write maps.js
const order = ['tribes', 'colonists', 'slavetrade', 'thirteen', 'revolution', 'louisiana', 'civilwar', 'wwi', 'pearl', 'coldwar', 'gulf', 'nine11', 'afghanistan', 'fifty', 'liberty'];
const out = order.map(k => MAPS.find(m => m.key === k));
fs.writeFileSync(JS_OUT, '// Maps for geography questions. Generated from U.S. Census Bureau (us-atlas) and Natural Earth (world-atlas) data, both public domain.\nconst MAPS=' + JSON.stringify(out) + ';\n');
for (const m of out) console.log(m.key.padEnd(12), `${m.w}x${m.h}`, (fs.statSync(path.join(OUT_DIR, m.key + '.svg')).size / 1024).toFixed(0) + 'KB', 'Q' + m.qs.join(','));
