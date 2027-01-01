// The rules of ParaPo in one place. The server runs one engine; the demo runs the same one in the browser.
// Times are seconds. Nothing here knows about HTTP, storage or screens.
import { DEFAULTS } from './config.js';
import { applyEvent, seatsLeft } from './seats.js';
import { checkPosition, makeRoute, toKm } from './route.js';
import { fixedTimes } from './eta.js';
import { chanceLabel, seatForecast } from './forecast.js';
import { linkActive, reportStatus } from './companion.js';

export const REPORTS = ['TRAFFIC', 'FLOOD', 'BREAKDOWN', 'NONE', 'FULL'];
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
const newId = (n = 12) =>
  [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export class Engine {
  constructor({ route, vehicles, cfg = {}, saved }) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.route = makeRoute(route);
    this.vehicles = Object.fromEntries(vehicles.map((v) => [v.id, { capacity: this.cfg.capacity, crewMode: 'DRIVER', exitSignal: 'PAID_EXIT', ...v }]));
    this.trips = {}; // vehicle id -> live trip
    this.signals = [];
    this.reports = [];
    this.links = {};
    this.trust = {}; // stop id -> {kept, n}
    this.past = [0, 1].map((d) => this.emptyPast(d));
    this.log = () => {}; // the server writes the event history here
    if (saved) this.restore(saved);
  }

  emptyPast(d) {
    const n = this.route.dirs[d].ids.length;
    const zero = () => Array.from({ length: n }, () => [0, 0]); // [sum, count]
    return { trips: 0, seg: zero(), dwell: zero(), board: zero(), leave: zero() };
  }

  // ---------- driver ----------
  startTrip(vehicleId, dir, now, tripId = newId()) {
    const v = this.vehicles[vehicleId] || fail('NO_VEHICLE');
    if (dir !== 0 && dir !== 1) fail('BAD_DIRECTION');
    const old = this.trips[vehicleId];
    if (old?.id === tripId) return old; // the same request again
    if (old) this.endTrip(vehicleId, now);
    const n = this.route.dirs[dir].ids.length;
    this.trips[vehicleId] = {
      id: tripId, vehicleId, dir, capacity: v.capacity, state: 'BOARDING', startedAt: now, leftAt: null,
      recordedAt: now, lat: null, lng: null, x: 0, speed: 0, onboard: 0, seen: new Set(),
      off: 0, back: 0, detour: false, wrongWay: false, checkFull: false,
      reach: Array(n).fill(null), leave: Array(n).fill(null), on: Array(n).fill(0), out: Array(n).fill(0), aboard: Array(n).fill(0),
    };
    this.log({ kind: 'START', vehicleId, tripId, dir, t: now });
    return this.trips[vehicleId];
  }

  tripOf(vehicleId, tripId) {
    const t = this.trips[vehicleId];
    return t && (!tripId || t.id === tripId) ? t : null;
  }

  // Readings may arrive late and in groups. Returns how many were accepted.
  positions(vehicleId, tripId, readings) {
    const trip = this.tripOf(vehicleId, tripId) || fail('NO_TRIP');
    let accepted = 0;
    for (const r of [...readings].sort((a, b) => a.t - b.t)) {
      const last = trip.lat === null ? null : { lat: trip.lat, lng: trip.lng, t: trip.recordedAt, x: trip.x };
      const c = checkPosition(this.route, trip.dir, last, r, this.cfg);
      if (!c.ok) {
        if (c.why === 'OFF_ROUTE' && ++trip.off >= 10) {
          Object.assign(trip, { detour: true, lat: r.lat, lng: r.lng, recordedAt: r.t, speed: r.speed ?? null });
        }
        if (c.why === 'BACKWARD' && ++trip.back >= 3) trip.wrongWay = true;
        continue;
      }
      accepted++;
      Object.assign(trip, { off: 0, back: 0, detour: false, wrongWay: false, lat: r.lat, lng: r.lng, recordedAt: r.t, speed: r.speed ?? null });
      this.advance(trip, Math.max(trip.x, c.x), r.t);
    }
    return accepted;
  }

  advance(trip, x, t) {
    const stops = this.route.dirs[trip.dir].x;
    const x0 = trip.x;
    const t0 = trip.lastX ?? trip.startedAt;
    const moving = (trip.speed ?? 0) >= this.cfg.moveKmh;
    if (trip.state === 'BOARDING') {
      if (x < 0.15) return void ((trip.x = x), (trip.lastX = t));
      trip.leftAt = t0;
      trip.leave[0] = t0;
    }
    for (let i = 1; i < stops.length; i++) {
      const near = stops[i] - 0.06; // counts as "at the stop"
      if (trip.reach[i] === null && x >= near) trip.reach[i] = x > x0 ? t0 + ((near - x0) / (x - x0)) * (t - t0) : t;
      if (trip.reach[i] !== null && trip.leave[i] === null && x >= stops[i] + 0.06) {
        trip.leave[i] = Math.max(trip.reach[i], x > x0 ? t0 + ((stops[i] + 0.06 - x0) / (x - x0)) * (t - t0) : t);
      }
    }
    trip.x = x;
    trip.lastX = t;
    trip.state = moving ? 'MOVING' : 'STOPPED';
  }

  // The stop the vehicle is at, or passed last.
  stopIndex(trip) {
    const stops = this.route.dirs[trip.dir].x;
    let i = 0;
    while (i < stops.length - 1 && stops[i + 1] <= trip.x + 0.15) i++;
    return i;
  }

  events(vehicleId, tripId, list, now) {
    const trip = this.tripOf(vehicleId, tripId);
    let applied = 0;
    for (const e of list) {
      if (typeof e.id !== 'string' || e.id.length > 64 || !['BOARD', 'ALIGHT', 'SET'].includes(e.type) || !int(e.qty, 0, 60)) fail('BAD_EVENT');
      if (!trip) {
        this.log({ kind: 'LATE', vehicleId, tripId, ...e });
        continue;
      }
      const before = trip.onboard;
      if (!applyEvent(trip, e)) continue;
      applied++;
      const s = this.stopIndex(trip);
      if (e.type === 'BOARD') trip.on[s] += e.qty;
      if (e.type === 'ALIGHT') {
        if (!trip.out[s]) trip.aboard[s] = before;
        trip.out[s] += e.qty;
      }
      if (e.type === 'SET') trip.checkFull = false;
      this.log({ kind: e.type, vehicleId, tripId: trip.id, id: e.id, qty: e.qty, t: e.t ?? now });
    }
    return { applied, onboard: trip?.onboard ?? null };
  }

  endTrip(vehicleId, now, why = 'DRIVER') {
    const trip = this.trips[vehicleId];
    if (!trip) return;
    delete this.trips[vehicleId];
    this.signals = this.signals.filter((s) => s.kind !== 'EXIT' || s.tripId !== trip.id);
    this.learn(trip);
    this.log({ kind: 'END', vehicleId, tripId: trip.id, why, t: now });
  }

  // Only whole trips teach the averages.
  learn(trip) {
    const p = this.past[trip.dir];
    const n = trip.reach.length;
    if (trip.reach[n - 1] === null || trip.leave[0] === null) return;
    const add = (cell, v) => {
      cell[0] += v;
      cell[1]++;
      if (cell[1] > 60) {
        cell[0] *= 0.5;
        cell[1] *= 0.5; // old months fade
      }
    };
    for (let i = 0; i < n - 1; i++) {
      if (trip.leave[i] !== null && trip.reach[i + 1] !== null) add(p.seg[i], Math.max(1, trip.reach[i + 1] - trip.leave[i]));
      if (i && trip.reach[i] !== null && trip.leave[i] !== null) add(p.dwell[i], trip.leave[i] - trip.reach[i]);
    }
    let aboard = 0;
    for (let i = 0; i < n; i++) {
      add(p.board[i], trip.on[i]);
      if (aboard > 0) {
        p.leave[i][0] += Math.min(trip.out[i], aboard);
        p.leave[i][1] += aboard;
      }
      aboard = Math.max(0, aboard - trip.out[i] + trip.on[i]);
    }
    p.trips++;
  }

  // ---------- times and patterns ----------
  times(dir) {
    const p = this.past[dir];
    const fix = fixedTimes(this.route.dirs[dir].x, this.cfg);
    if (p.trips < this.cfg.historyTrips) return { ...fix, trips: p.trips, noHistory: true };
    return {
      seg: fix.seg.map((v, i) => (p.seg[i][1] ? p.seg[i][0] / p.seg[i][1] : v)),
      dwell: fix.dwell.map((v, i) => (p.dwell[i][1] ? p.dwell[i][0] / p.dwell[i][1] : v)),
      trips: p.trips,
      noHistory: false,
    };
  }

  patterns(dir) {
    const p = this.past[dir];
    const n = p.board.length;
    const w = 4; // weight of the starting guess
    return {
      demand: p.board.map(([s, c], i) => (s + w * (i === 0 ? 10 : i === n - 1 ? 0 : 2.5)) / (c + w)),
      stay: p.leave.map(([s, c], i) => 1 - Math.min(1, (s + 20 * (i ? 1 / (n - i) : 0)) / (c + 20))),
    };
  }

  trustOf(stopId) {
    const t = this.trust[stopId] || { kept: 0, n: 0 };
    return (this.cfg.trustStart * 5 + t.kept) / (5 + t.n);
  }

  // ---------- public view ----------
  publicTrip(trip) {
    return {
      vehicleId: trip.vehicleId, tripId: trip.id, code: this.vehicles[trip.vehicleId].code || trip.vehicleId, dir: trip.dir, state: trip.state,
      lat: trip.lat, lng: trip.lng, x: +trip.x.toFixed(3), capacity: trip.capacity, onboard: trip.onboard, seats: seatsLeft(trip),
      recordedAt: trip.recordedAt, leftAt: trip.leftAt, detour: trip.detour, wrongWay: trip.wrongWay,
    };
  }

  live(now) {
    return {
      now,
      trips: Object.values(this.trips).map((t) => this.publicTrip(t)),
      reports: this.reports
        .map((r) => ({ id: r.id, kind: r.kind, stopId: r.stopId, vehicleId: r.vehicleId, t: r.t, confirms: r.yes.length, denies: r.no.length }))
        .map((r) => ({ ...r, status: reportStatus(r, now, this.cfg) }))
        .filter((r) => r.status === 'CONFIRMED' || r.status === 'UNCONFIRMED'),
      times: [this.times(0), this.times(1)],
    };
  }

  // ---------- Digital Para ----------
  setSignal({ device, kind, dir, stopId, vehicleId }, now) {
    const d = this.route.dirs[dir] || fail('BAD_DIRECTION');
    const i = d.ids.indexOf(stopId);
    if (i < 0) fail('NO_STOP');
    if (kind === 'BOARD') {
      if (i === d.ids.length - 1) fail('NO_STOP');
      this.clearSignal(device, 'BOARD');
      this.signals.push({ kind, device, dir, stop: stopId, t: now });
    } else if (kind === 'EXIT') {
      const trip = this.trips[vehicleId] || fail('NO_TRIP');
      if (trip.dir !== dir) fail('BAD_DIRECTION');
      if (d.x[i] <= trip.x) fail('PASSED');
      this.clearSignal(device, 'EXIT');
      this.clearSignal(device, 'BOARD'); // already aboard
      this.signals.push({ kind, device, dir, stop: stopId, vehicleId, tripId: trip.id, t: now });
    } else fail('BAD_SIGNAL');
  }

  clearSignal(device, kind) {
    this.signals = this.signals.filter((s) => s.device !== device || s.kind !== kind);
  }

  // The rider's own page says whether the rider really got off. Counted once per signal.
  kept(device, vehicleId, kept) {
    const s = this.signals.find((g) => g.kind === 'EXIT' && g.device === device && g.vehicleId === vehicleId) || fail('NO_SIGNAL');
    const t = (this.trust[s.stop] ||= { kept: 0, n: 0 });
    t.n++;
    if (kept) t.kept++;
    if (t.n > 200) {
      t.n *= 0.5;
      t.kept *= 0.5;
    }
    this.clearSignal(device, 'EXIT');
  }

  boarding(dir, stopId, now) {
    return this.signals.filter((s) => s.kind === 'BOARD' && s.dir === dir && s.stop === stopId && now - s.t <= this.cfg.boardSignalSec);
  }

  forecast(vehicleId, stopId, device, now) {
    const trip = this.trips[vehicleId] || fail('NO_TRIP');
    const d = this.route.dirs[trip.dir];
    const q = d.ids.indexOf(stopId);
    if (q < 0) fail('NO_STOP');
    if (d.x[q] <= trip.x) fail('PASSED');
    const { demand, stay } = this.patterns(trip.dir);
    const exits = this.signals.filter((s) => s.kind === 'EXIT' && s.tripId === trip.id).map((s) => d.ids.indexOf(s.stop)).slice(0, trip.onboard);
    const waiting = {};
    let used = exits.length;
    // At the terminal the riders of stop 0 are still getting in, so start from the count we have.
    const stop = this.stopIndex(trip);
    for (let s = stop + 1; s < q; s++) {
      const list = this.boarding(trip.dir, d.ids[s], now);
      waiting[s] = list.map(() => null);
      used += list.length;
    }
    const line = this.boarding(trip.dir, stopId, now).sort((a, b) => a.t - b.t);
    const mine = line.findIndex((s) => s.device === device);
    const ahead = mine < 0 ? line.length : mine;
    used += ahead;
    const p = seatForecast({
      capacity: trip.capacity, onboard: trip.onboard, stop, q, exits, stay, demand, waiting, ahead,
      lineMean: Math.max(0, demand[q] / 2 - ahead), trust: d.ids.map((id) => this.trustOf(id)),
    });
    return { p, label: chanceLabel(p, this.cfg), signals: used, trips: this.past[trip.dir].trips };
  }

  // Only for the driver of an active trip: people waiting at the stops ahead.
  waitingAhead(vehicleId, now, n = 4) {
    const trip = this.trips[vehicleId] || fail('NO_TRIP');
    const d = this.route.dirs[trip.dir];
    const out = [];
    for (let i = 1; i < d.ids.length && out.length < n; i++) {
      if (d.x[i] > trip.x) out.push({ stopId: d.ids[i], km: +(d.x[i] - trip.x).toFixed(3), count: this.boarding(trip.dir, d.ids[i], now).length });
    }
    return { stops: out, checkFull: trip.checkFull };
  }

  // ---------- reports ----------
  report({ device, kind, stopId, vehicleId }, now) {
    if (!REPORTS.includes(kind)) fail('BAD_REPORT');
    if (!this.route.stops.some((s) => s.id === stopId)) fail('NO_STOP');
    const trip = this.trips[vehicleId];
    if ((kind === 'FULL' || kind === 'BREAKDOWN') && !trip) fail('NO_TRIP');
    const veh = kind === 'FULL' || kind === 'BREAKDOWN' ? vehicleId : null;
    const same = this.reports.find((r) => r.kind === kind && r.vehicleId === veh && (veh || r.stopId === stopId) && ['CONFIRMED', 'UNCONFIRMED'].includes(this.statusOf(r, now)));
    if (kind === 'FULL') trip.checkFull = true;
    if (same) {
      if (same.device !== device) this.vote(same.id, device, true);
      return same.id;
    }
    const r = { id: newId(8), kind, stopId, vehicleId: veh, device, t: now, yes: [], no: [] };
    this.reports.push(r);
    return r.id;
  }

  statusOf(r, now) {
    return reportStatus({ t: r.t, confirms: r.yes.length, denies: r.no.length }, now, this.cfg);
  }

  vote(id, device, yes) {
    const r = this.reports.find((x) => x.id === id) || fail('NO_REPORT');
    if (r.device === device) fail('OWN_REPORT');
    r.yes = r.yes.filter((d) => d !== device);
    r.no = r.no.filter((d) => d !== device);
    (yes ? r.yes : r.no).push(device);
  }

  // ---------- shared links ----------
  createLink({ device, vehicleId, stopId }, now) {
    const trip = this.trips[vehicleId] || fail('NO_TRIP');
    if (!this.route.dirs[trip.dir].ids.includes(stopId)) fail('NO_STOP');
    const id = newId(16);
    this.links[id] = { device, vehicleId, tripId: trip.id, stopId, expires: now + this.cfg.linkSec, revoked: false };
    return id;
  }

  viewLink(id, now) {
    const l = Object.hasOwn(this.links, id) ? this.links[id] : null;
    const trip = l && this.tripOf(l.vehicleId, l.tripId);
    if (!l || !linkActive(l, now, !trip)) return { active: false };
    return { active: true, stopId: l.stopId, trip: this.publicTrip(trip) };
  }

  cancelLink(id, device) {
    if (Object.hasOwn(this.links, id) && this.links[id].device === device) this.links[id].revoked = true;
  }

  // ---------- housekeeping ----------
  tick(now) {
    for (const t of Object.values(this.trips)) if (now - t.recordedAt > this.cfg.autoEndSec) this.endTrip(t.vehicleId, now, 'NO_DATA');
    this.signals = this.signals.filter((s) => now - s.t <= (s.kind === 'BOARD' ? this.cfg.boardSignalSec : this.cfg.keepSignalsSec));
    this.reports = this.reports.filter((r) => now - r.t <= this.cfg.reportSec);
    for (const [id, l] of Object.entries(this.links)) if (l.revoked || now >= l.expires || !this.tripOf(l.vehicleId, l.tripId)) delete this.links[id];
  }

  save() {
    const { signals, reports, links, trust, past } = this;
    const trips = Object.values(this.trips).map((t) => ({ ...t, seen: [...t.seen] }));
    return { trips, signals, reports, links, trust, past };
  }

  restore(s) {
    this.trips = Object.fromEntries((s.trips || []).filter((t) => this.vehicles[t.vehicleId]).map((t) => [t.vehicleId, { ...t, seen: new Set(t.seen) }]));
    this.signals = s.signals || [];
    this.reports = s.reports || [];
    this.links = s.links || {};
    this.trust = s.trust || {};
    if (s.past && s.past.every((p, d) => p.seg.length === this.past[d].seg.length)) this.past = s.past;
  }
}
