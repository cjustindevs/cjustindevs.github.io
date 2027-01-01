// The driver's side of the count. It works without a connection: every tap is saved first and sent later.
import { applyEvent, askFull, buttonsEnabled, seatsLeft } from '../core/seats.js';
import { DEFAULTS } from '../core/config.js';

const uid = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(36).padStart(2, '0')).join('');

export class DriverTrip {
  constructor({ tripId, dir, capacity, onboard = 0, saved = null }, store = { get: () => null, set() {} }) {
    this.disk = store;
    this.tripId = tripId;
    this.dir = dir;
    this.count = { capacity, onboard, seen: new Set() };
    this.events = []; // not yet confirmed by the server
    this.positions = [];
    this.done = []; // for Undo
    this.speed = null;
    this.stopsSince = 0;
    this.dismissed = -1; // seats left when the driver said "not full"
    this.checkFull = false;
    if (saved?.tripId === tripId) Object.assign(this, { events: saved.events, positions: saved.positions, done: saved.done, stopsSince: saved.stopsSince, count: { capacity, onboard: saved.onboard, seen: new Set() } });
  }
  keep() { this.disk.set({ tripId: this.tripId, dir: this.dir, onboard: this.count.onboard, events: this.events, positions: this.positions, done: this.done.slice(-20), stopsSince: this.stopsSince }); }
  get seats() { return seatsLeft(this.count); }
  get unlocked() { return this.always || buttonsEnabled(this.speed); }

  #add(type, qty, t, undo) {
    const before = this.count.onboard;
    const e = { id: uid(), type, qty, t };
    applyEvent(this.count, e);
    this.events.push(e);
    if (!undo) this.done.push({ type, qty, before });
    if (type === 'SET') { this.stopsSince = 0; this.checkFull = false; }
    this.keep();
    return true;
  }
  board(t) { return this.unlocked && this.#add('BOARD', 1, t); }
  exit(t) { return this.unlocked && this.count.onboard > 0 && this.#add('ALIGHT', 1, t); }
  set(n, t) { return this.unlocked && Number.isInteger(n) && n >= 0 && n <= 60 && this.#add('SET', n, t); }
  full(t) { return this.set(this.count.capacity, t); }
  notFull() { this.dismissed = this.seats; this.checkFull = false; }
  // A correction is a new event, so the history stays complete.
  undo(t) {
    if (!this.unlocked || !this.done.length) return false;
    const d = this.done.pop();
    return d.type === 'SET' ? this.#add('SET', d.before, t, true) : this.#add(d.type === 'BOARD' ? 'ALIGHT' : 'BOARD', d.qty, t, true);
  }
  get askFull() { return this.unlocked && this.seats > 0 && (this.checkFull || (askFull(this.count, 0) && this.dismissed !== this.seats)); }
  get askCount() { return this.unlocked && this.stopsSince >= DEFAULTS.headcountEvery; }
  passedStop() { this.stopsSince++; this.dismissed = -1; this.keep(); }

  position(p) { this.speed = p.speed; this.positions.push(p); if (this.positions.length > 2000) this.positions.splice(0, this.positions.length - 2000); this.keep(); }
  batch() { return { tripId: this.tripId, events: this.events.slice(0, 300), positions: this.positions.slice(0, 300) }; }
  sent(b) { const ids = new Set(b.events.map((e) => e.id)); this.events = this.events.filter((e) => !ids.has(e.id)); this.positions = this.positions.slice(b.positions.length); this.keep(); }
}

// Spoken once per stop, about 500 m before it. It never says that nobody is waiting.
export class Notice {
  said = new Set();
  next(stops) {
    const s = stops?.[0];
    if (!s || s.count < 1 || s.km > DEFAULTS.noticeKm || this.said.has(s.stopId)) return null;
    this.said.add(s.stopId);
    return s;
  }
}
