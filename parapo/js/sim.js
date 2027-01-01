// Simulated vehicles, drivers and riders for the demo. They use the same engine as the real server.
import { Engine } from '../core/engine.js';
import { askFull, seatsLeft } from '../core/seats.js';
import { pointAt, toKm } from '../core/route.js';

const DEAD = [23.0, 24.7]; // a stretch of road without signal
const FLEET = ['PUV-01', 'PUV-02', 'PUV-03', 'PUV-04', 'PUV-05', 'PUV-06', 'PUV-07', 'PUV-08'];

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  constructor(route, startAt, seed = 7) {
    this.rnd = random(seed);
    this.now = startAt - 5 * 3600;
    this.engine = new Engine({ route, vehicles: FLEET.map((id) => ({ id, capacity: 22 })) });
    this.route = this.engine.route;
    this.stops = this.route.dirs.map((d) => d.x);
    this.queue = [0, 1].map(() => this.stops[0].map(() => [])); // people at each stop
    this.ids = 0;
    this.manual = null; // vehicle driven by the visitor
    this.task = null;
    this.cars = FLEET.map((id, i) => ({ id, dir: i % 2, x: 0, v: 0, wait: 60 + Math.floor(i / 2) * 1180 + (i % 2) * 560, riders: [], stop: 0, at: true, trip: null, sendAt: 0, held: [] }));
    while (this.now < startAt) this.step(5); // five hours of history, so the averages are ready
  }

  gauss() {
    return Math.sqrt(-2 * Math.log(1 - this.rnd())) * Math.cos(6.2832 * this.rnd());
  }

  step(dt) {
    this.now += dt;
    const n = this.stops[0].length;
    for (const dir of [0, 1])
      for (let s = 0; s < n - 1; s++) {
        const busy = s === 0 ? 0.0088 : s === 1 || s === 6 ? 0.003 : 0.0017;
        if (this.rnd() < busy * dt && this.queue[dir][s].length < 16) {
          const p = { id: `sim${this.ids++}`, to: s + 1 + Math.floor(this.rnd() * (n - 1 - s)), shares: this.rnd() < 0.5 };
          this.queue[dir][s].push(p);
          if (p.shares) this.engine.setSignal({ device: p.id, kind: 'BOARD', dir, stopId: this.route.dirs[dir].ids[s] }, this.now);
        }
      }
    for (const c of this.cars) this.move(c, dt);
    if (Math.floor(this.now / 60) !== Math.floor((this.now - dt) / 60)) this.engine.tick(this.now);
  }

  tap(c, type, qty = 1) {
    if (c.id === this.manual) return;
    this.engine.events(c.id, c.trip, [{ id: `sim${this.ids++}`, type, qty, t: this.now }], this.now);
  }

  // People get off and on. The simulated driver misses 1 tap in 20, like the driver in the paper.
  serve(c) {
    const ids = this.route.dirs[c.dir].ids;
    const last = ids.length - 1;
    const off = c.riders.filter((p) => p.to === c.stop);
    c.riders = c.riders.filter((p) => p.to !== c.stop);
    for (const p of off) {
      if (this.rnd() > 0.05) this.tap(c, 'ALIGHT');
      if (p.shares) try { this.engine.kept(p.id, c.id, true); } catch {}
    }
    const line = this.queue[c.dir][c.stop];
    const on = c.stop === last ? [] : line.splice(0, 22 - c.riders.length);
    for (const p of on) {
      c.riders.push(p);
      if (this.rnd() > 0.05) this.tap(c, 'BOARD');
      if (p.shares) try { this.engine.setSignal({ device: p.id, kind: 'EXIT', dir: c.dir, stopId: ids[p.to], vehicleId: c.id }, this.now); } catch {}
    }
    const t = this.engine.trips[c.id];
    if (t && c.id !== this.manual) {
      if (c.stop && c.stop % 3 === 0) this.tap(c, 'SET', c.riders.length);
      else if (askFull(t, 0) && c.riders.length === 22 && this.rnd() < 0.8) this.tap(c, 'SET', 22);
    }
    if (c.id === this.manual) this.task = { stop: ids[c.stop], off: off.length, on: on.length, truth: c.riders.length, since: performance.now() };
    return off.length * 7 + on.length * 4 + 12;
  }

  move(c, dt) {
    if (c.at) {
      c.v = 0;
      if (!c.trip) {
        c.trip = this.engine.startTrip(c.id, c.dir, this.now).id;
        c.x = 0;
        c.stop = 0;
        c.riders = [];
        c.pace = Math.max(0.75, 1 + 0.1 * this.gauss());
      }
      c.wait -= dt;
      const driving = c.id === this.manual;
      // the visitor gets time to tap before the vehicle leaves
      if (driving && this.task && performance.now() - this.task.since < 25000 && this.engine.trips[c.id]?.onboard !== this.task.truth) c.wait = Math.max(c.wait, 1);
      if (c.stop === 0 && c.wait <= 30 && !c.served) {
        c.served = true;
        this.serve(c);
      }
      if (c.wait <= 0) {
        if (c.stop === this.stops[c.dir].length - 1) {
          this.send(c, true);
          this.engine.endTrip(c.id, this.now);
          Object.assign(c, { trip: null, dir: 1 - c.dir, wait: 240 + this.rnd() * 420, stop: 0, x: 0, served: false });
          if (driving) this.task = null;
          return;
        }
        if (c.stop === 0) {
          const late = this.queue[c.dir][0].splice(0, 22 - c.riders.length); // last-second passengers
          for (const p of late) {
            c.riders.push(p);
            this.tap(c, 'BOARD');
          }
          if (driving) { this.task = null; if (late.length) this.engine.events(c.id, c.trip, [{ id: `sim${this.ids++}`, type: 'SET', qty: c.riders.length, t: this.now }], this.now); }
        }
        c.at = false;
        if (driving) this.task = null;
        c.speed = Math.min(60, Math.max(14, 34 * c.pace * (1 + 0.16 * this.gauss())));
      }
    } else {
      const next = this.stops[c.dir][c.stop + 1];
      c.v = Math.min(c.speed, c.v + 4 * dt, 12 + (next - c.x) * 90);
      c.x = Math.min(next, c.x + (c.v / 3600) * dt);
      if (next - c.x < 0.004) {
        c.x = next;
        c.stop++;
        c.at = true;
        c.v = 0;
        c.wait = this.serve(c);
        c.sendAt = 0;
      }
    }
    if (this.now >= c.sendAt) this.send(c);
  }

  send(c, force) {
    c.sendAt = this.now + 15;
    const [lat, lng] = pointAt(this.route, toKm(this.route, c.x, c.dir));
    c.held.push({ lat: lat + this.gauss() * 4e-5, lng: lng + this.gauss() * 4e-5, acc: 6, speed: Math.round(c.v), t: this.now });
    const km = toKm(this.route, c.x, c.dir);
    if (km > DEAD[0] && km < DEAD[1] && !force) return; // saved until the signal is back
    this.engine.positions(c.id, c.trip, c.held.splice(0));
  }

  // The visitor takes over the taps of one vehicle, starting from a correct count.
  drive(id) {
    const c = this.cars.find((v) => v.id === id);
    if (c?.trip) this.tap(c, 'SET', c.riders.length);
    this.manual = id;
    this.task = null;
  }

  seats(id) {
    const t = this.engine.trips[id];
    return t ? seatsLeft(t) : null;
  }
}
