import { keep, openStore } from './store.js';
import { esc, seatPlan } from './map.js';
import { DriverTrip, Notice } from './drive.js';
import { DEFAULTS } from '../core/config.js';
import { distKm } from '../core/route.js';
import { canInstall, install, onInstallChange } from './install.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const store = await openStore();
const demo = store.mode === 'demo';
const route = store.route;
const name = (id) => route.stops.find((s) => s.id === id)?.name ?? '';
const to = (dir) => route.terminals[dir ? 0 : 1];
const from = (dir) => route.terminals[dir ? 1 : 0];
const disk = { get: () => keep.get('trip'), set: (v) => !demo && keep.set('trip', v) };
const ROLE = { ALONE: 'Driver, alone', DRIVER: 'Driver, position only', CONDUCTOR: 'Conductor, count only' };

const S = { session: demo ? { vehicle: { id: 'PUV-01', capacity: 22, exitSignal: 'PAID_EXIT' } } : keep.get('driver'), dir: 0, role: keep.get('role', 'ALONE'), trip: null, pub: null, stops: [], task: null, gps: 'Looking for GPS', err: null, sheet: null };
let notice = new Notice();
let msg = '';
const now = () => store.now();
const tell = (t) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tell.t); tell.t = setTimeout(() => e.classList.remove('on'), 3000); };
const say = (t) => { try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; speechSynthesis.speak(u); } catch {} msg = t; clearTimeout(say.t); say.t = setTimeout(() => { msg = ''; draw(); }, 7000); };
const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

// ---------- screens ----------
const art = (d, n, w = 2.2) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const PLUS = art('M12 6v12M6 12h12', 52, 2.6), MINUS = art('M6 12h12', 52, 2.6), LOCK = art('M6.500 11h11a1 1 0 0 1 1 1v7.500a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V12a1 1 0 0 1 1-1zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', 54, 1.9);
function login() {
  return `<form class="login" data-form="login"><img src="img/logo.svg" alt="ParaPo" width="170"><h1>Sign in to your vehicle</h1>
    <label class="field">Vehicle code<input name="id" autocomplete="username" autocapitalize="characters" placeholder="PUV-01" required></label>
    <label class="field">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
    ${S.err ? `<p class="off">${S.err}</p>` : ''}<button class="btn">Sign in</button><p class="note">Commuters never see your name or number. Your position is shared only between Start trip and End trip.</p></form>`;
}
function start() {
  const two = S.session.vehicle.crewMode === 'CONDUCTOR';
  return `<div class="login"><img src="img/logo.svg" alt="ParaPo" width="170"><h1>${esc(S.session.vehicle.id)}, where to?</h1>
    <div class="ways">${[0, 1].map((d) => `<button data-do="dir" data-d="${d}" aria-pressed="${S.dir === d}"><small>From ${esc(from(d))} to</small>${esc(to(d))}</button>`).join('')}</div>
    ${two ? `<div class="opts">${['DRIVER', 'CONDUCTOR'].map((r) => `<label><input type="radio" name="role" value="${r}"${S.role === r ? ' checked' : ''}>${ROLE[r]}</label>`).join('')}</div>` : ''}
    <button class="btn red" data-do="start">${two && S.role === 'CONDUCTOR' ? 'Join the trip' : 'Start trip'}</button><p class="note">Put the phone in a holder that does not block your view, and connect the charger. Keep this page open and the screen on.</p>${canInstall() === 'prompt' ? '<button class="btn quiet" data-do="install">Install the driver app</button>' : ''}<button class="back" data-do="signout">Sign out</button></div>`;
}
function driving() {
  const t = S.trip;
  const open = t.unlocked && S.role !== 'DRIVER';
  const pending = t.events.length + t.positions.length;
  const head = `<div class="dhead"><div><b>${esc(S.session.vehicle.id)}</b><small>${esc(from(t.dir))} to ${esc(to(t.dir))}</small></div><span class="pillst">${t.speed === null ? 'Speed unknown' : t.unlocked ? 'Stopped' : 'Moving'}</span></div>`;
  const foot = `<p class="state"><span class="${/OK/.test(S.gps) ? '' : 'bad'}">GPS: ${S.gps}</span><span>${pending ? `${pending} waiting to send` : 'All sent'}</span></p>`;
  const nx = S.stops[0];
  if (!open) return `${head}<div class="lock">${LOCK}<h1>${S.role === 'DRIVER' ? 'Sharing your position' : 'Eyes on the road'}</h1><p>${S.role === 'DRIVER' ? 'The conductor keeps the count.' : 'The buttons come back when you pull over.'}</p></div>
    ${nx ? `<div class="nextup"><small>Next stop</small><b>${esc(name(nx.stopId))}</b><p><span>${nx.km < 0.1 ? 'Here' : `${nx.km.toFixed(1)} km`}</span><span>${t.seats} ${t.seats === 1 ? 'seat' : 'seats'} left</span></p></div>` : ''}<div class="dfoot">${msg ? `<p class="sr" role="status">${esc(msg)}</p>` : ''}${foot}</div>`;
  const out = S.session.vehicle.exitSignal === 'EXIT' ? 'Exit' : 'Paid / Exit';
  const waiting = S.stops.filter((s) => s.count);
  return `${head}${demo ? road() : ''}<div class="board"><div class="big"><b>${t.seats}</b><span>${t.seats === 1 ? 'seat left' : 'seats left'}<small>${t.count.onboard} aboard</small></span></div>${seatPlan(t.count.capacity, t.count.onboard)}</div>
    ${waiting.length ? `<section class="wait"><h2>Waiting ahead</h2><ul>${waiting.slice(0, 3).map((s) => `<li>${esc(name(s.stopId))}<span><span class="sr">${s.count}</span><i aria-hidden="true">${'<u></u>'.repeat(Math.min(10, s.count))}</i></span></li>`).join('')}</ul></section>` : ''}
    ${!demo ? '<button class="btn danger endtrip" data-do="end">End trip</button>' : ''}
    <div class="dock">${t.askFull ? '<div class="ask"><b>Is it full?</b><button data-do="full">Full</button><button data-do="notfull">No</button></div>' : t.askCount ? '<div class="ask"><b>Time for a headcount</b><button data-do="count">Count</button></div>' : ''}
    <div class="taps"><button class="on" data-tap="board">${PLUS}Board</button><button class="out" data-tap="exit">${MINUS}${out}</button></div>
    <div class="tools"><button class="btn quiet" data-do="undo"${t.done.length ? '' : ' disabled'}>Undo last</button><button class="btn quiet" data-do="count">Correct count</button></div>
    <div class="dfoot">${foot}</div></div>`;
}
function road() {
  const k = S.task;
  if (!k) return '';
  const parts = [k.off && `${k.off} paid and got off`, k.on && `${k.on} got on`].filter(Boolean);
  return `<div class="road"><b>${esc(name(k.stop))}</b><span>${parts.length ? `${parts.join(', ')}. Tap once for each.` : 'Nobody here. Driving on.'}</span></div>`;
}

let last = '';
function draw() {
  const html = !S.session ? login() : S.trip ? driving() : start();
  if (html === last) return;
  if (!S.session && last && !S.err) return;
  app.classList.toggle('dark', html.includes('class="lock"'));
  app.innerHTML = last = html;
}

// ---------- taps ----------
app.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-tap]');
  if (!b) return;
  e.preventDefault();
  if (S.trip[b.dataset.tap](now())) { navigator.vibrate?.(40); draw(); sync(); }
});
app.addEventListener('keydown', (e) => { const b = e.target.closest('[data-tap]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); S.trip[b.dataset.tap](now()); draw(); sync(); } });
app.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const r = await store.call('/api/driver/login', { vehicleId: f.id.value ?? f.elements.id.value, pin: f.pin.value });
    S.session = { token: r.token, vehicle: r.vehicle };
    S.err = null;
    keep.set('driver', S.session);
    await resume();
  } catch (x) { S.err = x.code === 'SLOW_DOWN' ? 'Too many tries. Wait ten minutes.' : x.code === 'SIGN_IN' ? 'The code or PIN is not right.' : 'No connection. Try again.'; }
  draw();
});
const act = {
  install,
  dir(b) { S.dir = +b.dataset.d; },
  signout() { S.session = null; S.trip = null; keep.set('driver', null); last = ''; },
  async start() {
    if (S.role === 'CONDUCTOR' && S.session.vehicle.crewMode === 'CONDUCTOR') { await resume(); if (!S.trip) tell('The driver has not started the trip yet.'); return; }
    const tripId = crypto.randomUUID();
    try { await store.call('/api/driver/start', { dir: S.dir, tripId }, S.session.token); begin({ tripId, dir: S.dir }); } catch (e) { tell(e.code === 'SIGN_IN' ? 'Please sign in again.' : 'A connection is needed to start a trip.'); }
  },
  undo() { S.trip.undo(now()); sync(); },
  full() { S.trip.full(now()); sync(); },
  notfull() { S.trip.notFull(); },
  count() {
    let n = S.trip.count.onboard;
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog" class="sheet"><h2>How many people are aboard?</h2><div class="num"><button type="button" data-n="-1" aria-label="One less">−</button><b aria-live="polite">${n}</b><button type="button" data-n="1" aria-label="One more">+</button></div><button class="btn" value="ok">Use this count</button><button class="btn quiet" value="no">Cancel</button></form>`;
    document.body.append(d);
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) { n = Math.min(60, Math.max(0, n + +b.dataset.n)); d.querySelector('b').textContent = n; } });
    d.addEventListener('close', () => { if (d.returnValue === 'ok' && !S.trip?.set(n, now())) tell('Pull over first.'); d.remove(); draw(); sync(); });
    d.showModal();
  },
  async end() {
    if (!act.sure) { act.sure = true; tell('Tap End trip again to finish.'); setTimeout(() => (act.sure = false), 4000); return; }
    act.sure = false;
    await sync(true);
    try { await store.call('/api/driver/end', { tripId: S.trip.tripId }, S.session.token); } catch { return tell('No connection. The trip ends by itself after 60 minutes without data.'); }
    S.trip = null; S.pub = null; keep.set('trip', null); stopGps();
  },
};
app.addEventListener('click', async (e) => { const b = e.target.closest('[data-do]'); if (b) { await act[b.dataset.do](b); draw(); } });
app.addEventListener('change', (e) => { if (e.target.name === 'role') { S.role = e.target.value; keep.set('role', S.role); draw(); } });

// ---------- trip ----------
function begin(info) {
  S.trip = new DriverTrip({ capacity: S.session.vehicle.capacity, ...info, saved: demo ? null : disk.get() }, disk);
  if (S.session.vehicle.crewMode !== 'CONDUCTOR') S.role = 'ALONE';
  S.trip.always = S.role === 'CONDUCTOR';
  notice = new Notice();
  if (!demo && S.role !== 'CONDUCTOR') startGps(); else if (!demo) S.gps = 'OK, sent by the driver';
}
async function resume() {
  const r = await store.call('/api/driver/state', null, S.session.token);
  if (r.trip) { S.pub = r.trip; begin({ tripId: r.trip.tripId, dir: r.trip.dir, onboard: r.trip.onboard }); }
}
let busy = false;
async function sync(force) {
  const t = S.trip;
  if (!t || (busy && !force)) return;
  busy = true;
  try {
    const b = t.batch();
    if (demo) { if (b.events.length) await store.sync(b); t.sent(b); } else {
      const r = await store.call('/api/driver/sync', b, S.session.token);
      t.sent(b);
      if (!r.active) { S.trip = null; keep.set('trip', null); stopGps(); tell('This trip has ended.'); } else update(r);
    }
  } catch (e) { if (e.code === 'SIGN_IN') { S.session = null; S.err = 'Please sign in again.'; } }
  busy = false;
  draw();
}
function update(r) {
  const x = route.dirs[r.trip.dir].x;
  const at = (v) => x.filter((s) => s <= v + 0.05).length;
  if (S.pub && S.pub.tripId === r.trip.tripId) for (let i = at(S.pub.x); i < at(r.trip.x); i++) S.trip.passedStop();
  if (S.role === 'CONDUCTOR' || S.role === 'DRIVER') if (!S.trip.events.length) S.trip.count.onboard = r.trip.onboard;
  S.pub = r.trip;
  S.stops = r.stops || [];
  if (r.checkFull) S.trip.checkFull = true;
  const n = S.role !== 'CONDUCTOR' && notice.next(S.stops);
  if (n) say(`${WORDS[n.count] || n.count} waiting at the next stop.`);
}

// ---------- GPS in the browser ----------
let watch, lock, prev, sentAt = 0;
const stopGps = () => { navigator.geolocation?.clearWatch(watch); watch = undefined; lock?.release().catch(() => {}); };
async function startGps() {
  try { lock = await navigator.wakeLock.request('screen'); } catch {}
  if (watch !== undefined || !navigator.geolocation) return;
  watch = navigator.geolocation.watchPosition((p) => {
    const t = p.timestamp / 1000;
    const c = p.coords;
    let speed = c.speed === null || Number.isNaN(c.speed) ? null : c.speed * 3.6;
    if (speed === null && prev && t - prev.t >= 2 && t - prev.t < 12 && c.accuracy < 25) speed = (distKm([prev.lat, prev.lng], [c.latitude, c.longitude]) / (t - prev.t)) * 3600;
    prev = { lat: c.latitude, lng: c.longitude, t };
    S.gps = c.accuracy <= DEFAULTS.maxAccuracyM ? 'OK' : 'Weak';
    if (!S.trip) return;
    S.trip.speed = speed;
    if (t - sentAt >= DEFAULTS.positionSec) { sentAt = t; S.trip.position({ lat: c.latitude, lng: c.longitude, acc: c.accuracy, speed, t }); sync(); }
    draw();
  }, (e) => { S.gps = e.code === 1 ? 'Not allowed' : 'No signal'; if (S.trip) S.trip.speed = null; draw(); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
document.addEventListener('visibilitychange', async () => { if (!document.hidden && S.trip && !demo) { try { lock = await navigator.wakeLock.request('screen'); } catch {} sync(); } });

// ---------- running ----------
if (demo) {
  await store.drive(true);
  setInterval(async () => {
    const r = await store.state();
    if (!r.trip) { S.trip = null; S.pub = null; last = ''; app.classList.add('dark'); app.innerHTML = `<div class="dhead"><div><b>PUV-01</b><small>At the terminal</small></div></div><div class="lock">${LOCK}<h1>Next trip soon</h1><p>The driver is resting for a few minutes.</p></div>`; return; }
    if (!S.trip || S.trip.tripId !== r.trip.tripId) begin({ tripId: r.trip.tripId, dir: r.trip.dir, onboard: r.trip.onboard });
    S.task = r.task;
    S.gps = 'OK';
    S.trip.speed = Math.round(r.speed);
    update(r);
    draw();
  }, 250);
} else {
  if (S.session) try { await resume(); } catch (e) { if (e.code === 'SIGN_IN') S.session = null; else if (disk.get()) { const d = disk.get(); begin({ tripId: d.tripId, dir: d.dir }); } }
  setInterval(() => sync(), 5000);
}
onInstallChange(draw);
draw();
window.parapoDriver = S;
