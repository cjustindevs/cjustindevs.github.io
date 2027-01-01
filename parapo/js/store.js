// One interface, two sources: the demo in this browser, or a ParaPo server.
import { World } from './sim.js';
import { makeRoute } from '../core/route.js';

const keep = {
  get: (k, d = null) => { try { return JSON.parse(localStorage.getItem('parapo.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('parapo.' + k, JSON.stringify(v)); } catch {} },
};
export { keep };

class Demo {
  mode = 'demo';
  speed = 10;
  #list = new Set();
  constructor(route) {
    this.world = new World(route, Date.now() / 1000);
    this.engine = this.world.engine;
    this.route = this.engine.route;
    // start with PUV-01 on its way, so there is something to see and to drive
    const c = this.world.cars[0];
    for (let i = 0; i < 20000 && !(c.trip && c.dir === 0 && c.x > 3.6 && c.x < 5 && !c.at); i++) this.world.step(1);
    let last = performance.now();
    let debt = 0;
    setInterval(() => {
      const t = performance.now();
      debt += Math.min(2, (t - last) / 1000) * this.speed;
      last = t;
      while (debt >= 1) { this.world.step(1); debt--; }
      this.#tell();
    }, 250);
  }
  #tell() { this.live = this.engine.live(this.world.now); this.#list.forEach((f) => f()); }
  onChange(f) { this.#list.add(f); return () => this.#list.delete(f); }
  now() { return this.world.now; }
  online() { return true; }
  async #run(f) { const r = f(); this.#tell(); return r; }
  forecast(vehicleId, stopId) { return this.#run(() => this.engine.forecast(vehicleId, stopId, 'me', this.now())); }
  signal(s) { return this.#run(() => this.engine.setSignal({ ...s, device: 'me' }, this.now())); }
  cancel(kind) { return this.#run(() => this.engine.clearSignal('me', kind)); }
  kept(v, k) { return this.#run(() => this.engine.kept('me', v, k)); }
  report(r) { return this.#run(() => this.engine.report({ ...r, device: 'me' }, this.now())); }
  vote(id, yes) { return this.#run(() => this.engine.vote(id, 'me', yes)); }
  link(l) { return this.#run(() => this.engine.createLink({ ...l, device: 'me' }, this.now())); }
  viewLink(id) { return this.#run(() => this.engine.viewLink(id, this.now())); }
  cancelLink(id) { return this.#run(() => this.engine.cancelLink(id, 'me')); }
  // driver side
  async drive(on) { this.world.drive(on ? 'PUV-01' : null); }
  async state() {
    const t = this.engine.trips['PUV-01'];
    const c = this.world.cars[0];
    return { now: this.now(), vehicle: this.engine.vehicles['PUV-01'], trip: t ? this.engine.publicTrip(t) : null, speed: c.v, task: this.world.task, ...(t ? this.engine.waitingAhead('PUV-01', this.now()) : { stops: [], checkFull: false }) };
  }
  sync({ tripId, events }) { return this.#run(() => this.engine.events('PUV-01', tripId, events, this.now())); }
}

class Live {
  mode = 'live';
  live = null;
  #list = new Set();
  #skew = 0;
  #ok = false;
  constructor(base, route) {
    this.base = base;
    this.route = makeRoute(route);
    this.#open();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.es?.readyState === 2) this.#open(); });
  }
  #open() {
    this.es?.close();
    this.es = new EventSource(this.base + '/api/stream');
    this.es.onmessage = (e) => {
      this.live = JSON.parse(e.data);
      this.#skew = this.live.now - Date.now() / 1000;
      this.#ok = true;
      this.#list.forEach((f) => f());
    };
    this.es.onerror = () => { this.#ok = false; this.#list.forEach((f) => f()); };
  }
  onChange(f) { this.#list.add(f); return () => this.#list.delete(f); }
  now() { return Date.now() / 1000 + this.#skew; }
  online() { return this.#ok; }
  async call(path, body, token) {
    const r = await fetch(this.base + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw Object.assign(new Error(d.error), { code: d.error });
    return d;
  }
  async #phone(path, body) {
    let t = keep.get('phone');
    if (!t) { t = (await this.call('/api/phone', {})).token; keep.set('phone', t); }
    try { return await this.call(path, body, t); } catch (e) {
      if (e.code !== 'SIGN_IN') throw e;
      t = (await this.call('/api/phone', {})).token;
      keep.set('phone', t);
      return this.call(path, body, t);
    }
  }
  forecast(vehicleId, stopId) { return this.#phone('/api/forecast', { vehicleId, stopId }); }
  signal(s) { return this.#phone('/api/signal', s); }
  cancel(kind) { return this.#phone('/api/signal', { kind, cancel: true }); }
  kept(vehicleId, kept) { return this.#phone('/api/kept', { vehicleId, kept }); }
  report(r) { return this.#phone('/api/report', r); }
  vote(id, yes) { return this.#phone('/api/vote', { id, yes }); }
  async link(l) { return (await this.#phone('/api/link', l)).id; }
  viewLink(id) { return this.call('/api/link/view', { id }); }
  cancelLink(id) { return this.#phone('/api/link/cancel', { id }); }
}

async function make() {
  const base = window.PARAPO_SERVER;
  if (base !== undefined) return new Live(base, await (await fetch(base + '/api/route')).json());
  return new Demo(await (await fetch(new URL('../routes/model.json', import.meta.url))).json());
}

// On the two-phone page both screens share the store of the page around them.
export async function openStore() {
  try { if (window.parent !== window && window.parent.parapoStore) return await window.parent.parapoStore; } catch {}
  return make();
}
export { make as makeStore };
