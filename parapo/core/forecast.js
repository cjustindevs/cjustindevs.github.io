import { DEFAULTS } from './config.js';

function binom(n, p) {
  let d = [1];
  for (let i = 0; i < n; i++) {
    const e = Array(d.length + 1).fill(0);
    d.forEach((v, k) => {
      e[k] += v * (1 - p);
      e[k + 1] += v * p;
    });
    d = e;
  }
  return d; // d[k] = chance that k of n happen
}

function poisson(m, max) {
  const p = [Math.exp(-m)];
  for (let k = 1; k <= max; k++) p.push((p[k - 1] * m) / k);
  const s = p.reduce((a, b) => a + b);
  return p.map((v) => v / s);
}

// Chance of a free seat for a commuter waiting at stop q (Section VII-B).
//   capacity, onboard   now
//   stop, q             index of the last stop served, and of the commuter's stop
//   exits               stop index for each rider who shared where they get off
//   stay[s]             chance that a rider we know nothing about is still aboard after stop s
//   demand[s]           usual number of people who board at stop s
//   waiting[s]          people who said they will board at s: their exit stop, or null if unknown
//   ahead, lineMean     known and usual unknown people in front of the commuter
//   trust[s]            share of riders who really got off where they said (1 if not given)
export function seatForecast(f) {
  const { capacity: C, onboard, stop, q, stay, demand } = f;
  const trust = (s) => f.trust?.[s] ?? 1;
  const top = C; // one slot per seat; standing riders are not modelled
  let known = f.exits.slice();
  let v = Array(top + 1).fill(0);
  v[Math.max(0, Math.min(top, onboard - known.length))] = 1;
  const addTo = (arr, dist) => {
    const out = Array(top + 1).fill(0);
    arr.forEach((p, n) => p && dist.forEach((b, k) => (out[Math.min(top, n + k)] += p * b)));
    return out;
  };

  for (let s = stop + 1; s <= q; s++) {
    // riders nobody told us about
    const u = Array(top + 1).fill(0);
    v.forEach((p, n) => {
      if (p) binom(n, stay[s]).forEach((b, k) => (u[k] += p * b));
    });
    v = u;
    // riders who said "I get off here": each one does so with the learned trust
    const here = known.filter((d) => d === s).length;
    known = known.filter((d) => d !== s);
    if (here && trust(s) < 1) v = addTo(v, binom(here, 1 - trust(s)));
    if (s === q) break;
    // people who board on the way
    const w = f.waiting[s] || [];
    known = known.concat(w.filter((d) => d !== null));
    const unnamed = w.filter((d) => d === null).length;
    const room = Math.max(0, C - known.length);
    const more = poisson(Math.max(demand[s] - w.length, 0.25), C);
    const z = Array(top + 1).fill(0);
    v.forEach((p, n) => p && more.forEach((b, k) => (z[Math.min(Math.max(room, 0), n + unnamed + k)] += p * b)));
    v = z;
  }

  const line = poisson(Math.max(f.lineMean, 0.05), C);
  let chance = 0;
  line.forEach((b, x) =>
    v.forEach((p, n) => {
      if (known.length + n + f.ahead + x < C) chance += p * b;
    }),
  );
  return Math.min(1, chance);
}

export function chanceLabel(p, cfg = DEFAULTS) {
  if (p >= cfg.likely) return 'LIKELY';
  return p >= cfg.uncertain ? 'UNCERTAIN' : 'UNLIKELY';
}

export const roundTen = (p) => Math.round(p * 10) * 10;

// Suggest the second vehicle only when it clearly helps. a, b: {etaSec, p}
export const betterToWait = (a, b, cfg = DEFAULTS) =>
  !!a && !!b && a.p < cfg.uncertain && b.p >= cfg.likely && b.etaSec - a.etaSec <= cfg.switchSec;
