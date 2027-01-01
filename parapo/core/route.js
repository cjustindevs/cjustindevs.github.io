import { DEFAULTS } from './config.js';

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export function distKm(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Turn a route file into something the rest of the code can use.
// Stops may give `km`, or `lat` and `lng` to be placed on the line.
export function makeRoute(json) {
  const line = json.line;
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + distKm(line[i - 1], line[i]));
  const route = { ...json, line, at, lengthKm: at[at.length - 1] };
  const stops = json.stops
    .map((s) => ({ ...s, km: s.km ?? project(route, s.lat, s.lng).km }))
    .sort((a, b) => a.km - b.km);
  route.stops = stops;
  route.dirs = [0, 1].map((dir) => {
    const list = dir ? [...stops].reverse() : stops;
    return { dir, ids: list.map((s) => s.id), x: list.map((s) => toX(route, s.km, dir)) };
  });
  return route;
}

export const toX = (route, km, dir) => (dir ? route.lengthKm - km : km); // progress in the travel direction
export const toKm = (route, x, dir) => (dir ? route.lengthKm - x : x);

// Nearest point of the route line, as km from the first terminal. Optional window [fromKm, toKm].
export function project(route, lat, lng, from = -Infinity, to = Infinity) {
  const kLat = 111.195;
  const kLng = kLat * Math.cos(rad(lat));
  let best = { km: 0, offM: Infinity };
  for (let i = 0; i < route.line.length - 1; i++) {
    if (route.at[i + 1] < from || route.at[i] > to) continue;
    const [a, b] = [route.line[i], route.line[i + 1]];
    const bx = (b[1] - a[1]) * kLng;
    const by = (b[0] - a[0]) * kLat;
    const px = (lng - a[1]) * kLng;
    const py = (lat - a[0]) * kLat;
    const len2 = bx * bx + by * by || 1e-12;
    const seg = route.at[i + 1] - route.at[i] || 1e-9;
    const lo = Math.max(0, (from - route.at[i]) / seg);
    const hi = Math.min(1, (to - route.at[i]) / seg);
    const t = Math.min(hi, Math.max(lo, (px * bx + py * by) / len2));
    const off = Math.hypot(px - t * bx, py - t * by) * 1000;
    if (off < best.offM) best = { km: route.at[i] + t * seg, offM: off };
  }
  return best;
}

export function pointAt(route, km) {
  const k = Math.min(route.lengthKm, Math.max(0, km));
  let i = 0;
  while (i < route.at.length - 2 && route.at[i + 1] < k) i++;
  const t = (k - route.at[i]) / (route.at[i + 1] - route.at[i] || 1);
  const [a, b] = [route.line[i], route.line[i + 1]];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// The four checks of Section VI-C. last: {lat,lng,t,x} or null. r: {lat,lng,acc,t}
export function checkPosition(route, dir, last, r, cfg = DEFAULTS) {
  if (![r.lat, r.lng, r.t].every(Number.isFinite)) return { ok: false, why: 'BAD' };
  if (!(r.acc <= cfg.maxAccuracyM)) return { ok: false, why: 'ACCURACY' };
  if (last && r.t <= last.t) return { ok: false, why: 'OLD' };
  let from = -Infinity;
  let to = Infinity;
  if (last) {
    const hours = (r.t - last.t) / 3600;
    if (distKm([last.lat, last.lng], [r.lat, r.lng]) > hours * cfg.maxKmh + 0.05) return { ok: false, why: 'SPEED' };
    const reach = Math.max(cfg.aheadKm, hours * cfg.maxKmh); // a long signal gap can cover more road
    const a = toKm(route, last.x - cfg.backM / 1000, dir);
    const b = toKm(route, last.x + reach, dir);
    from = Math.min(a, b);
    to = Math.max(a, b);
  }
  const p = project(route, r.lat, r.lng, from, to);
  if (p.offM > cfg.maxOffRouteM) {
    const any = project(route, r.lat, r.lng);
    const back = last && any.offM <= cfg.maxOffRouteM && toX(route, any.km, dir) < last.x;
    return { ok: false, why: back ? 'BACKWARD' : 'OFF_ROUTE' };
  }
  return { ok: true, x: toX(route, p.km, dir), offM: p.offM };
}
