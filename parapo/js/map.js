// The map. It draws the route file itself, so it needs no map tiles and almost no data.
// Around the invented demo road it also draws an invented town.
import { toKm } from '../core/route.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const INK = '#0b1530', NAVY = '#04256b', RED = '#e0111f';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

export class RouteMap {
  constructor(route) {
    this.route = route;
    this.cv = document.createElement('canvas');
    this.cv.className = 'mapcv';
    this.cv.setAttribute('role', 'img');
    this.x = this.cv.getContext('2d');
    const k = Math.cos((route.line[0][0] * Math.PI) / 180) * 111.195;
    const [la0, ln0] = route.line[0];
    this.line = route.line.map(([la, ln]) => [(ln - ln0) * k, -(la - la0) * 111.195]); // km on a flat sheet
    this.at = route.at;
    this.cars = new Map();
    this.cam = null;
    this.pad = { top: 156, bottom: 84, side: 58 };
    if (route.model) this.town();
    new ResizeObserver(() => this.fit()).observe(this.cv);
    const loop = () => { if (this.cv.isConnected && !document.hidden) this.paint(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  fit() { const r = this.cv.getBoundingClientRect(); if (!r.width) return; const d = Math.min(2.5, devicePixelRatio || 1); this.W = r.width; this.H = r.height; this.cv.width = r.width * d; this.cv.height = r.height * d; this.d = d; }

  // point and direction at a distance along the road
  p(km, side = 0) {
    const v = Math.min(this.route.lengthKm, Math.max(0, km));
    let lo = 0, hi = this.at.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.at[m] <= v) lo = m; else hi = m - 1; }
    const a = this.line[lo], b = this.line[lo + 1];
    const t = (v - this.at[lo]) / (this.at[lo + 1] - this.at[lo] || 1);
    // look a little behind and ahead so that curves turn smoothly
    const c = this.line[Math.max(0, lo - 1)], e = this.line[Math.min(this.line.length - 1, lo + 2)];
    const h = Math.atan2(e[1] - c[1], e[0] - c[0]);
    return [a[0] + (b[0] - a[0]) * t - Math.sin(h) * side, a[1] + (b[1] - a[1]) * t + Math.cos(h) * side, h];
  }

  town() {
    const L = this.route.lengthKm;
    const roads = new Path2D(), lanes = new Path2D(), blocks = new Path2D(), parks = new Path2D(), water = new Path2D(), river = new Path2D();
    const run = (path, from, to, side, step = 0.15) => { let first = true; for (let k = from; k <= to; k += step) { const [x, y] = this.p(k, side); first ? path.moveTo(x, y) : path.lineTo(x, y); first = false; } };
    // streets that follow the main road, denser near stops
    const dense = (k) => { const d = Math.min(...this.route.stops.map((s) => Math.abs(s.km - k))); return d < 0.9; };
    for (const side of [-1.05, -0.7, -0.35, 0.35, 0.7, 1.05]) for (let k = 0; k < L; k += 0.9) if (rnd(k * 3.1 + side * 7) < (dense(k + 0.45) ? 0.95 : 0.45)) run(Math.abs(side) > 1 ? roads : lanes, k, Math.min(L, k + 0.9), side);
    // streets across
    let n = 0;
    for (let k = 0.15; k < L; k += 0.3) {
      n++;
      const big = n % 7 === 0;
      if (!big && rnd(n) > (dense(k) ? 0.9 : 0.35)) continue;
      const a = big ? 3.2 : 0.35 * Math.ceil(rnd(n + 50) * 3), b = big ? 3.2 : 0.35 * Math.ceil(rnd(n + 90) * 3);
      const [x1, y1] = this.p(k, -a), [x2, y2] = this.p(k, b), [x0, y0] = this.p(k);
      const path = big ? roads : lanes;
      path.moveTo(x1, y1); path.lineTo(x0, y0); path.lineTo(x2, y2);
    }
    // buildings
    for (let k = 0.22; k < L; k += 0.1) for (const side of [-0.85, -0.53, -0.18, 0.18, 0.53, 0.85]) {
      const r = rnd(k * 17.3 + side * 31);
      if (r > (dense(k) ? 0.72 : 0.16)) continue;
      const [x, y, h] = this.p(k, side);
      const w = 0.05 + r * 0.04, d = 0.05 + rnd(k * 5 + side) * 0.08;
      const q = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => [x + a * 0.5 * Math.cos(h) - b * 0.9 * Math.sin(h), y + a * 0.5 * Math.sin(h) + b * 0.9 * Math.cos(h)]);
      blocks.moveTo(...q[0]); q.slice(1).forEach((c) => blocks.lineTo(...c)); blocks.closePath();
    }
    // parks and fields
    for (let i = 0; i < 46; i++) { const [x, y] = this.p(rnd(i) * L, (rnd(i + 200) - 0.5) * 7); const R = 0.16 + rnd(i + 300) * 0.5; for (let a = 0; a <= 12; a++) { const t = (a / 12) * 6.2832, q = R * (0.78 + 0.3 * rnd(i * 13 + (a % 12))); const X = x + Math.cos(t) * q * 1.3, Y = y + Math.sin(t) * q; a ? parks.lineTo(X, Y) : parks.moveTo(X, Y); } parks.closePath(); }
    // a coast on one side, and a river under Old Bridge
    for (let k = -2; k <= L + 2; k += 0.4) { const [x, y] = this.p(k, 2.6 + 0.5 * Math.sin(k * 0.8) + 0.25 * Math.sin(k * 2.3)); k <= -2 ? water.moveTo(x - 6, y) : water.lineTo(x, y); }
    { const [x, y] = this.p(L, 40), [u, v] = this.p(0, 40); water.lineTo(x + 20, y); water.lineTo(u - 20, v); water.closePath(); }
    const bridge = this.route.stops.find((s) => /bridge/i.test(s.name));
    if (bridge) { const at = bridge.km + 0.45; for (let s = -9; s <= 4; s += 0.25) { const [x, y] = this.p(at + 0.5 * Math.sin(s * 0.9) * Math.min(1, Math.abs(s)), s); s <= -9 ? river.moveTo(x, y) : river.lineTo(x, y); } }
    this.land = { roads, lanes, blocks, parks, water, river };
  }

  // what: {cars: [{id, code, x, dir, old, gone, main}], stopId, label}
  set(what) { this.what = what; this.cv.setAttribute('aria-label', what.label || ''); }

  camera() {
    const w = this.what;
    const pts = [];
    const stop = this.route.stops.find((s) => s.id === w.stopId);
    if (stop) pts.push(this.p(stop.km));
    const main = w.cars.find((c) => c.main);
    if (main) pts.push(this.p(toKm(this.route, this.cars.get(main.id)?.x ?? main.x, main.dir)));
    if (!pts.length) pts.push(this.p(0), this.p(this.route.lengthKm));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const small = this.H < 300;
    const top = small ? 112 : this.pad.top, bottom = small ? 56 : this.pad.bottom, side = this.pad.side;
    const bw = Math.max(0.01, Math.max(...xs) - Math.min(...xs)), bh = Math.max(0.01, Math.max(...ys) - Math.min(...ys));
    const z = Math.min(150, Math.max(9, Math.min((this.W - side * 2) / bw, (this.H - top - bottom) / bh)));
    return { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 - (top - bottom) / 2 / z, z };
  }

  paint() {
    if (!this.W || !this.what) return;
    const { x: c, what: w, route } = this;
    for (const car of w.cars) { const o = this.cars.get(car.id); const jump = !o || o.dir !== car.dir || Math.abs(o.x - car.x) > 2.5; this.cars.set(car.id, { dir: car.dir, x: jump || still ? car.x : o.x + (car.x - o.x) * 0.045 }); }
    const want = this.camera();
    const f = !this.cam || still ? 1 : 0.06;
    this.cam ||= want;
    for (const k of ['x', 'y', 'z']) this.cam[k] += (want[k] - this.cam[k]) * f;
    const { x: cx, y: cy, z } = this.cam;
    const S = ([x, y]) => [(x - cx) * z + this.W / 2, (y - cy) * z + this.H / 2];
    c.setTransform(this.d, 0, 0, this.d, 0, 0);
    c.fillStyle = '#eceff4';
    c.fillRect(0, 0, this.W, this.H);
    c.lineJoin = c.lineCap = 'round';

    if (this.land) {
      const g = this.land;
      c.save();
      c.translate(this.W / 2 - cx * z, this.H / 2 - cy * z);
      c.scale(z, z);
      const px = 1 / z;
      const wide = (v) => Math.max(1.2, Math.min(v * z, v * 130)) * px;
      c.fillStyle = '#d3ead6'; c.fill(g.parks);
      c.fillStyle = '#bcdcf5'; c.fill(g.water);
      c.strokeStyle = '#bcdcf5'; c.lineWidth = Math.max(0.16, 7 * px); c.stroke(g.river);
      if (z > 34) { c.fillStyle = '#dfe3eb'; c.globalAlpha = Math.min(1, (z - 34) / 18); c.fill(g.blocks); c.globalAlpha = 1; }
      c.strokeStyle = '#fff';
      if (z > 20) { c.globalAlpha = Math.min(1, (z - 20) / 14); c.lineWidth = wide(0.055); c.stroke(g.lanes); c.globalAlpha = 1; }
      c.lineWidth = Math.max(3 * px, wide(0.08)); c.stroke(g.roads);
      c.restore();
    }

    // the road
    const road = (from, to) => { c.beginPath(); const step = Math.max(0.03, 4 / z); let first = true; for (let k = from; ; k += step) { const q = S(this.p(Math.min(k, to))); first ? c.moveTo(...q) : c.lineTo(...q); first = false; if (k >= to) break; } };
    road(0, route.lengthKm);
    c.strokeStyle = '#c5cddd'; c.lineWidth = 13; c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 10; c.stroke();
    const stop = route.stops.find((s) => s.id === w.stopId);
    const main = w.cars.find((v) => v.main);
    if (main && stop) {
      const at = toKm(route, this.cars.get(main.id).x, main.dir);
      road(Math.min(at, stop.km), Math.max(at, stop.km));
      c.strokeStyle = main.old ? '#8b96ad' : NAVY; c.lineWidth = 7; c.stroke();
    }
    c.font = '500 12px Geist, system-ui, sans-serif';
    c.textAlign = 'center';
    for (const s of route.stops) {
      const [x, y] = S(this.p(s.km));
      if (x < -60 || y < -40 || x > this.W + 60 || y > this.H + 40) continue;
      c.beginPath(); c.arc(x, y, 4.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#7d8aa5'; c.stroke();
      if (z > 26 && s !== stop) { c.lineWidth = 4; c.strokeStyle = '#eceff4'; c.strokeText(s.name, x, y + 21); c.fillStyle = '#5d6780'; c.fillText(s.name, x, y + 21); }
    }
    // my stop
    if (stop) {
      const [x, y] = S(this.p(stop.km));
      c.beginPath(); c.ellipse(x, y + 1, 9, 4, 0, 0, 7); c.fillStyle = '#0b153033'; c.fill();
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x - 5, y - 11, x - 15, y - 17, x - 15, y - 28); c.arc(x, y - 28, 15, Math.PI, 0); c.bezierCurveTo(x + 15, y - 17, x + 5, y - 11, x, y); c.fillStyle = RED; c.fill();
      c.beginPath(); c.arc(x, y - 28, 5.5, 0, 7); c.fillStyle = '#fff'; c.fill();
      if (this.H >= 300) this.pill(stop.name, x, y - 62, '#fff', INK); // on small phones the name is already right below the map
    }
    for (const car of [...w.cars].sort((a, b) => !!a.main - !!b.main)) {
      const at = this.cars.get(car.id);
      const [wx, wy, h] = this.p(toKm(route, at.x, car.dir));
      const [x, y] = S([wx, wy]);
      if (x < -60 || y < -60 || x > this.W + 60 || y > this.H + 60) continue;
      if (car.gone) { c.globalAlpha = 0.45; this.jeep(x, y, h + (car.dir ? Math.PI : 0), 0.62, '#5d6780'); c.globalAlpha = 1; continue; }
      if (car.main && !car.old && !still) { const t = (performance.now() % 2200) / 2200; c.beginPath(); c.arc(x, y, 16 + t * 24, 0, 7); c.fillStyle = `rgba(4,37,107,${0.18 * (1 - t)})`; c.fill(); }
      this.jeep(x, y, h + (car.dir ? Math.PI : 0), car.main ? 1 : 0.78, car.old ? '#6b768e' : NAVY);
      if (car.main || z > 20) this.pill(car.code, x, y - (car.main ? 44 : 36), car.old ? '#6b768e' : NAVY, '#fff');
    }
  }

  pill(text, x, y, bg, fg) {
    const c = this.x;
    c.font = '600 13px Geist, system-ui, sans-serif';
    const w = c.measureText(text).width + 20;
    const px = Math.min(this.W - w / 2 - 8, Math.max(w / 2 + 8, x));
    c.save(); c.shadowColor = '#0b153033'; c.shadowBlur = 10; c.shadowOffsetY = 3; c.beginPath(); c.roundRect(px - w / 2, y - 13, w, 26, 13); c.fillStyle = bg; c.fill(); c.restore();
    c.fillStyle = fg; c.textAlign = 'center'; c.fillText(text, px, y + 4.5);
  }

  // a jeepney seen from above
  jeep(x, y, h, k, body) {
    const c = this.x;
    c.save();
    c.translate(x, y); c.rotate(h); c.scale(k, k);
    c.save(); c.shadowColor = '#0b153055'; c.shadowBlur = 9; c.shadowOffsetY = 4; c.beginPath(); c.roundRect(-25, -11, 38, 22, [5, 3, 3, 5]); c.fillStyle = body; c.fill(); c.restore();
    c.beginPath(); c.moveTo(12, -9); c.lineTo(22, -8); c.quadraticCurveTo(27, -7, 27, 0); c.quadraticCurveTo(27, 7, 22, 8); c.lineTo(12, 9); c.closePath(); c.fillStyle = body; c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 1.2; c.beginPath(); c.roundRect(-25, -11, 38, 22, [5, 3, 3, 5]); c.stroke();
    c.fillStyle = '#cfe2ff'; c.beginPath(); c.moveTo(9, -8.5); c.lineTo(14, -7.5); c.lineTo(14, 7.5); c.lineTo(9, 8.5); c.closePath(); c.fill();
    c.fillStyle = RED; c.fillRect(-21, -7.5, 27, 3.4); c.fillStyle = '#fff'; c.fillRect(-21, -2, 27, 4); c.fillStyle = RED; c.fillRect(-21, 4.1, 27, 3.4);
    c.fillStyle = '#ffd54a'; for (const s of [-1, 1]) { c.beginPath(); c.arc(25, s * 5.4, 1.9, 0, 7); c.fill(); }
    c.restore();
  }
}

// The same jeepney as a seat plan: two benches that face each other. Filled seats are taken.
export function seatPlan(capacity, onboard, { tall = false, old = false } = {}) {
  const half = Math.ceil(capacity / 2);
  const taken = Math.min(capacity, onboard);
  const body = old ? '#8b96ad' : NAVY;
  const gap = 244 / half;
  const r = Math.min(8.6, gap * 0.4);
  let seats = '';
  for (let i = 0; i < capacity; i++) {
    const row = i % 2, n = Math.floor(i / 2);
    const on = i < taken;
    seats += `<rect x="${(262 - gap * (n + 0.5) - r).toFixed(1)}" y="${(row ? 62 : 22) - r + 0}" width="${2 * r}" height="${2 * r}" rx="${r * 0.62}" fill="${on ? body : '#fff'}" stroke="${on ? body : '#b9c3d6'}" stroke-width="2"/>`;
  }
  const art = `<path d="M26 6h242q8 0 8 8v56q0 8-8 8H26Q12 78 12 64V20Q12 6 26 6z" fill="#fff" stroke="#d5dbe7" stroke-width="2"/><path d="M276 12l40 5q22 4 22 25t-22 25l-40 5z" fill="${body}"/><path d="M276 12l13 2v56l-13 2z" fill="#cfe2ff"/><path d="M298 27h26M298 57h26" stroke="#fff" stroke-opacity=".35" stroke-width="2.5" stroke-linecap="round"/><circle cx="331" cy="28" r="3.6" fill="#ffd54a"/><circle cx="331" cy="56" r="3.6" fill="#ffd54a"/><path d="M20 42h246" stroke="#eef1f6" stroke-width="6" stroke-linecap="round"/>${seats}`;
  return tall
    ? `<svg class="plan tall" viewBox="0 0 84 344" aria-hidden="true"><g transform="translate(0 344) rotate(-90)">${art}</g></svg>`
    : `<svg class="plan" viewBox="6 0 338 84" aria-hidden="true">${art}</svg>`;
}
