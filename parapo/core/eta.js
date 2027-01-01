import { DEFAULTS } from './config.js';

const sectionOf = (stops, x) => {
  let i = 0;
  while (i < stops.length - 2 && stops[i + 1] <= x) i++;
  return i;
};

// Time left (s) from x to stop `target`, and the normal time from the start to x.
// stops: km of each stop, seg[i]: seconds from stop i to i+1, dwell[i]: seconds spent at stop i.
export function historical({ x, stops, seg, dwell }, target) {
  if (x >= stops[target]) return { left: 0, past: 0 };
  const i = sectionOf(stops, x);
  const len = stops[i + 1] - stops[i];
  let left = (seg[i] * (stops[i + 1] - x)) / len;
  let past = (seg[i] * (x - stops[i])) / len;
  for (let k = i + 1; k < target; k++) left += seg[k] + dwell[k];
  for (let k = 0; k < i; k++) past += seg[k] + dwell[k + 1];
  return { left, past };
}

// Blended estimate: past travel times, adjusted by how today's trip has gone so far.
export function etaSeconds(trip, target, cfg = DEFAULTS) {
  const { left, past } = historical(trip, target);
  if (past <= 60) return left;
  const ratio = Math.min(cfg.paceMax, Math.max(cfg.paceMin, trip.elapsed / past));
  const w = cfg.paceWeight * Math.min(1, past / 1200);
  return left * (1 + w * (ratio - 1));
}

// A new route has no history yet: use one fixed speed.
export const fixedTimes = (stops, cfg = DEFAULTS) => ({
  seg: stops.slice(1).map((s, i) => ((s - stops[i]) / cfg.fixedKmh) * 3600),
  dwell: stops.map(() => 0),
});

// Minutes until the commuter should leave. Rounded down: leaving early is the safer mistake.
export const leaveInMin = (etaSec, walkMin, cfg = DEFAULTS) =>
  Math.max(0, Math.floor(etaSec / 60 - walkMin - cfg.bufferMin));

// What the page shows for one vehicle and one stop (Algorithm 1).
export function display(t, target, ageSec, cfg = DEFAULTS) {
  if (ageSec > cfg.offlineSec) return { kind: 'OFFLINE' };
  if (t.state === 'BOARDING') return { kind: 'BOARDING' };
  if (t.detour || t.wrongWay) return { kind: 'NO_ETA' };
  if (t.x >= t.stops[target]) return { kind: 'PASSED' };
  const sec = Math.max(0, etaSeconds(t, target, cfg) - ageSec);
  const min = Math.max(1, Math.ceil(sec / 60));
  return { kind: 'ETA', sec, min, soon: sec <= 120, approx: ageSec > cfg.staleSec || !!t.noHistory };
}
