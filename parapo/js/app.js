import { keep, openStore } from './store.js';
import { MESSAGES } from './messages.js';
import { RouteMap, esc, seatPlan } from './map.js';
import { display, leaveInMin } from '../core/eta.js';
import { betterToWait, roundTen } from '../core/forecast.js';
import { freshness, seatLabel } from '../core/seats.js';
import { fare, stopAlert } from '../core/companion.js';
import { DEFAULTS } from '../core/config.js';
import { canInstall, install, onInstallChange } from './install.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const store = await openStore();
const route = store.route;
const me = { lang: navigator.language?.startsWith('fil') ? 'fil' : 'en', dir: 0, stop: null, walk: 5, text: false, board: null, ride: null, ...keep.get('me', {}) };
if (!route.stops.some((s) => s.id === me.stop)) me.stop = route.stops[Math.min(5, route.stops.length - 2)].id;
if (store.mode === 'demo') Object.assign(me, { board: null, ride: null }); // the demo starts fresh
let M = MESSAGES[me.lang];
const save = () => keep.set('me', me);
const name = (id) => route.stops.find((s) => s.id === id)?.name ?? '';
const dirOf = (d) => route.dirs[d];
const near = (t) => { const d = dirOf(t.dir); let i = 0; while (i < d.x.length - 1 && d.x[i + 1] <= t.x + 0.05) i++; return name(d.ids[i + 1] && d.x[i + 1] - t.x < t.x - d.x[i] ? d.ids[i + 1] : d.ids[i]); };
const ago = (s) => (s < 60 ? M.sec(Math.max(0, Math.round(s))) : M.mins(Math.floor(s / 60)));
const shared = /^#t-[a-z0-9]{8,32}$/.test(location.hash) ? location.hash.slice(3) : null;
let link = null; // what a shared link shows
let chances = {}; // vehicle id -> forecast for my stop
let sheet = null; // open dialog

const tell = (t) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tell.t); tell.t = setTimeout(() => e.classList.remove('on'), 3600); };
const safely = async (f) => { try { return await f(); } catch (e) { tell(M.errors[e.code] || M.error); } };

// ---------- what to show for one vehicle ----------
function view(t, stopId) {
  const d = dirOf(t.dir);
  const q = d.ids.indexOf(stopId);
  const age = Math.max(0, store.now() - t.recordedAt);
  const times = store.live.times[t.dir];
  const elapsed = t.recordedAt - (t.leftAt ?? t.recordedAt);
  const show = display({ ...t, stops: d.x, seg: times.seg, dwell: times.dwell, noHistory: times.noHistory, elapsed }, q, age);
  return { t, q, age, fresh: freshness(age), show };
}
const coming = () => store.live.trips.filter((t) => t.dir === me.dir).map((t) => view(t, me.stop))
  .filter((v) => v.show.kind !== 'PASSED')
  .sort((a, b) => rank(a) - rank(b));
const rank = (v) => (v.show.kind === 'ETA' ? v.show.sec : v.show.kind === 'BOARDING' ? 1e6 : 2e6);

async function ask() { // forecasts for the next two rides
  if (!store.live || me.ride || shared) return;
  const list = coming().slice(0, 3).filter((v) => v.show.kind === 'ETA' || v.show.kind === 'BOARDING');
  const next = {};
  for (const v of list) try { next[v.t.vehicleId] = { stop: me.stop, ...(await store.forecast(v.t.vehicleId, me.stop)) }; } catch {}
  chances = next;
  draw();
}

// ---------- pieces ----------
const line = (d, s = 22, w = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  gear: line('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>', 24),
  swap: line('<path d="M8 4v15M8 19l-3.5-3.5M8 19l3.5-3.5M16 20V5M16 5l-3.5 3.5M16 5l3.5 3.5"/>'),
  walk: line('<circle cx="13" cy="4.5" r="1.8"/><path d="M9.5 21l2-6-2.5-2.5 1-5 3-.5 2 3 3 1M14 15l2.5 6M10 8.500l-3 2v3"/>'),
  bell: line('<path d="M6 10a6 6 0 1 1 12 0c0 5 2 6.500 2 6.500H4S6 15 6 10zM10 20.500h4"/>', 24),
  flag: line('<path d="M5 21V4h12l-2.500 4L17 12H5"/>'),
  clock: line('<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>'),
};
const seats = (v) => `<div class="seats">${seatPlan(v.t.capacity, v.t.onboard, { old: v.fresh !== 'LIVE' })}<p>${v.fresh === 'LIVE' ? `<b>${M.seatsLeft(v.t.seats)}</b><span>${M[seatLabel(v.t.seats)]}</span>` : `<b>${M.seatsOld(v.t.seats)}</b>`}</p></div>`;
const pct = (p) => (p >= 0.95 ? '90+' : p < 0.05 ? '&lt;10' : roundTen(p)) + '%';
const mine = (t) => { const c = chances[t.vehicleId]; return c && c.stop === me.stop ? c : null; };
const chance = (t) => {
  const c = mine(t);
  if (!c) return '';
  const why = c.trips < 1 && !c.signals ? M.basisNone : c.signals ? M.basis(c.signals) : M.basisPast;
  const len = 2 * Math.PI * 20;
  return `<div class="chance ${c.label}"><div class="ring"><svg viewBox="0 0 46 46" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" aria-hidden="true"><circle cx="23" cy="23" r="20" opacity=".18"/><circle cx="23" cy="23" r="20" stroke-dasharray="${(len * Math.max(0.03, c.p)).toFixed(1)} ${len.toFixed(1)}"/></svg>${pct(c.p)}</div><div><b>${M[c.label]}</b><small>${M.reach}. ${why}.</small></div></div>`;
};
const eta = (s) => (s.kind === 'ETA' ? (s.soon && !s.approx ? `<p class="eta words">${M.soon}</p>` : `<p class="eta"><span class="sr">${M.about} </span>${s.min}<small>${M.min}</small></p>`)
  : `<p class="eta words">${{ BOARDING: M.boarding, OFFLINE: M.noSignal, NO_ETA: M.noEta, PASSED: M.passed }[s.kind]}</p>`);
const place = (v) => (v.show.kind === 'OFFLINE' ? M.lastSeen(near(v.t)) : v.show.kind === 'NO_ETA' ? (v.t.detour ? M.detour : M.wrongWay) : M.near(near(v.t)));
const fresh = (v) => (v.fresh === 'LIVE' ? M.updated(ago(v.age)) : M.lastUpdate(ago(v.age)));
function hero(v) {
  const { t, show } = v;
  const go = show.kind === 'ETA' && !shared ? leaveInMin(show.sec, me.walk) : null;
  const here = !shared && ((show.kind === 'ETA' && show.sec < 150) || (show.kind === 'BOARDING' && v.q === 0));
  return `<article class="hero${v.fresh === 'LIVE' ? '' : ' old'}"><div class="line1">${eta(show)}<div class="who"><b>${esc(t.code)}</b>${esc(place(v))}<br><i class="dot"></i>${fresh(v)}</div></div>
    ${show.kind === 'OFFLINE' ? '' : seats(v)}${shared ? '' : chance(t)}
    ${go !== null ? `<p class="leave">${I.walk}${M.leaveIn(go)}<small>${M.walkMin(me.walk)} ${M.walkShort}</small></p>` : ''}
    ${here ? `<button class="btn" data-do="aboard" data-v="${esc(t.vehicleId)}">${M.aboard}</button>` : ''}</article>`;
}
function row(v) {
  const c = mine(v.t);
  return `<article class="next${v.fresh === 'LIVE' ? '' : ' old'}">${eta(v.show)}<div><b>${esc(v.t.code)}</b><p>${v.fresh === 'LIVE' ? M.seatsLeft(v.t.seats) : M.seatsOld(v.t.seats)}</p></div>${c ? `<span class="tag ${c.label}">${M[c.label]}</span>` : ''}</article>`;
}
const options = (ids, now) => ids.map((id) => `<option value="${esc(id)}"${id === now ? ' selected' : ''}>${esc(name(id))}</option>`).join('');
const stage = () => `<div class="stage"><div id="map"></div><div class="float"><span class="chip"><img src="img/logo.svg" alt="ParaPo" width="112" height="19"></span>${store.mode === 'demo' ? `<button class="chip push" data-do="settings"><i class="dot" style="background:var(--red);margin:0"></i>${M.demo} ${store.speed}×</button>` : ''}<button class="chip icon${store.mode === 'demo' ? '' : ' push'}" data-do="settings" aria-label="${M.settings}">${I.gear}</button></div></div>`;
const reportName = (r) => { const k = r.kind === 'FULL' ? M.FULL_R : M[r.kind]; return r.vehicleId ? M.onVeh(k, r.vehicleId) : M.nearStop(k, name(r.stopId)); };
const reports = () => (store.live.reports.length ? `<ul class="reports">${store.live.reports.map((r) => `<li><b>${esc(reportName(r))}</b><small>${r.status === 'CONFIRMED' ? M.CONFIRMED(r.confirms) : M.UNCONFIRMED}, ${M.ago(ago(store.now() - r.t))}</small><div><span>${M.still}</span><button data-do="vote" data-id="${r.id}" data-yes="1">${M.yes}</button><button data-do="vote" data-id="${r.id}">${M.no}</button></div></li>`).join('')}</ul>` : '');
const offline = () => (store.online() ? '' : `<p class="off">${M.offline}</p>`);

// ---------- screens ----------
let scene = null; // what the map shows
const show = (stop, list, main) => { scene = { stopId: stop, label: list.map((v) => `${v.t.code}: ${near(v.t)}`).join(', '), cars: list.map((v) => ({ id: v.t.vehicleId, code: v.t.code, x: v.t.x, dir: v.t.dir, old: v.fresh !== 'LIVE', gone: v.show.kind === 'PASSED', main: v === main })) }; };

function home() {
  const d = dirOf(me.dir);
  const all = store.live.trips.filter((t) => t.dir === me.dir).map((t) => view(t, me.stop));
  const list = all.filter((v) => v.show.kind !== 'PASSED').sort((a, b) => rank(a) - rank(b));
  const [a, b] = list;
  show(me.stop, all, a);
  const ca = a && mine(a.t), cb = b && mine(b.t);
  const wait = ca && cb && a.show.kind === 'ETA' && b.show.kind === 'ETA' && betterToWait({ etaSec: a.show.sec, p: ca.p }, { etaSec: b.show.sec, p: cb.p });
  const waiting = me.board && me.board.stop === me.stop && me.board.dir === me.dir;
  return `${stage()}<main class="sheetup">${offline()}
    <div class="trip"><div class="pins" aria-hidden="true"><i></i><u></u><em></em></div><div><label>${M.yourStop}<b>${esc(name(me.stop))}</b><select id="stop" aria-label="${M.yourStop}">${options(d.ids.slice(0, -1), me.stop)}</select></label><p>${M.going}<b>${esc(route.terminals[me.dir ? 0 : 1])}</b></p></div><button class="swap" data-do="dir" aria-label="${M.swap}">${I.swap}</button></div>
    <h1 class="sr">${M.nextRides}</h1>
    <div class="rides">${a ? hero(a) + (wait ? `<p class="tip">${I.clock}${M.better(Math.round((b.show.sec - a.show.sec) / 60), esc(b.t.code))}</p>` : '') + list.slice(1, 4).map(row).join('') : `<article class="hero"><p class="eta words">${all.length ? M.allPassed : M.noTrips}</p><p class="note">${M.noTripsMore}</p></article>`}</div>
    <div class="foot">${reports()}<button class="btn quiet" data-do="report">${I.flag}${M.report}</button><p class="note">${M.boardWhy}</p>${canInstall() ? `<button class="getapp" data-do="install"><img src="img/icon.svg" alt="" width="46" height="46"><span><b>${M.install}</b>${M.installWhy}</span></button>` : ''}</div></main>
    <div class="cta">${waiting ? `<div class="waiting"><div>${M.boardOn}<small>${M.boardEnds}</small></div><button data-do="unboard">${M.cancel}</button></div>` : `<button class="btn red" data-do="board">${M.board}</button>`}</div>`;
}

const peso = (n) => 'PHP ' + n.toFixed(2);
function riding() {
  const r = me.ride;
  const t = store.live.trips.find((x) => x.vehicleId === r.vehicleId && x.tripId === r.tripId);
  if (!t) { show(null, []); return `<div class="ride">${stage()}<main class="sheetup"><p class="eta words">${M.tripEnded}</p><button class="btn" data-do="leave">${M.goHome}</button></main></div>`; }
  const d = dirOf(t.dir);
  const ahead = d.ids.filter((_, i) => d.x[i] > t.x + 0.02);
  const v = view(t, r.exit || d.ids.at(-1));
  show(r.exit, [v], v);
  const q = r.exit ? d.ids.indexOf(r.exit) : -1;
  const km = r.exit ? Math.abs(d.x[q] - d.x[Math.max(0, d.ids.indexOf(r.from))]) : 0;
  const F = route.fare;
  const passed = r.exit && v.show.kind === 'PASSED';
  const left = r.exit ? d.ids.filter((_, i) => d.x[i] > t.x + 0.02 && i <= q) : [];
  const shown = left.length > 4 ? [...left.slice(0, 2), null, left.at(-1)] : left;
  return `<div class="ride">${stage()}<main class="sheetup">${offline()}
    <div class="trip"><div class="pins" aria-hidden="true"><em></em><u></u><i></i></div><div><p>${M.onBoard}<b>${esc(t.code)}</b></p><label>${M.getOff}<b>${r.exit ? esc(name(r.exit)) : M.choose}</b><select id="exit" aria-label="${M.getOff}"><option value=""${r.exit ? '' : ' selected'} disabled>${M.choose}</option>${options(r.exit && !ahead.includes(r.exit) ? [r.exit, ...ahead] : ahead, r.exit)}</select></label></div><span></span></div>
    ${r.exit ? `<div class="count${v.fresh === 'LIVE' ? '' : ' old'}">${passed ? `<p class="eta words">${M.missed}</p>` : eta(v.show)}<div class="who">${passed ? (ahead[0] ? M.nextStop(esc(name(ahead[0]))) : '') : M.stopsLeft(left.length)}<br><i class="dot"></i>${fresh(v)}</div></div>
    ${passed ? '' : `<ol class="steps">${shown.map((id) => `<li>${id ? esc(name(id)) : M.more(left.length - 3)}</li>`).join('')}</ol>`}
    <p class="alerton">${I.bell}<span><b>${M.alertOn}</b><small>${M.alertKeep} ${M.para}</small></span></p>
    ${F ? `<div class="fares"><div><span>${M.regular}</span><b>${peso(fare(km, F))}</b></div><div><span>${M.discounted}<small>${M.discountNote}</small></span><b>${peso(fare(km, F, true))}</b></div><small>${F.example || !F.date ? M.fareExample : M.fareDate(esc(F.date))}</small></div>` : ''}
    ${r.link ? `<div class="foot"><p class="note">${M.sharing}</p><button class="btn quiet" data-do="unshare">${M.stopShare}</button></div>` : `<button class="btn" data-do="share">${M.share}</button>`}` : `<p class="note">${M.chooseWhy}</p>`}
    <div class="two"><button class="btn danger" data-do="emergency">${M.emergency}</button><button class="btn quiet" data-do="off">${M.gotOff}</button></div>
    <div class="foot">${reports()}<button class="btn quiet" data-do="report">${I.flag}${M.report}</button></div></main></div>`;
}

function sharedView() {
  if (!link?.active) { show(null, []); return `${stage()}<main class="sheetup"><p class="eta words">${link ? M.sharedOver : M.loading}</p>${link ? `<a class="btn" href="./">${M.goHome}</a>` : ''}</main>`; }
  const v = view(link.trip, link.stopId);
  show(link.stopId, [v], v);
  return `${stage()}<main class="sheetup"><h1>${M.shared}</h1>${hero(v)}<p>${M.getOff} <b>${esc(name(link.stopId))}</b></p><p class="note">${M.sharedEnds}</p><a class="btn quiet" href="./">${M.goHome}</a></main>`;
}

// ---------- drawing: keep focus and do not disturb an open list ----------
const map = new RouteMap(route);
let last = '';
function draw() {
  if (!store.live) return;
  document.documentElement.lang = me.lang;
  const html = shared ? sharedView() : me.ride ? riding() : home();
  map.set(scene);
  app.classList.toggle('text', me.text);
  if (html === last) return;
  const el = document.activeElement;
  if (el?.tagName === 'SELECT' && app.contains(el) && draw.hold) return;
  const mark = el && app.contains(el) ? (el.id ? '#' + el.id : el.dataset.do && `[data-do="${el.dataset.do}"]${el.dataset.d ? `[data-d="${el.dataset.d}"]` : ''}${el.dataset.s ? `[data-s="${el.dataset.s}"]` : ''}${el.dataset.id ? `[data-id="${el.dataset.id}"]` : ''}`) : null;
  const y = scrollY;
  app.innerHTML = last = html;
  if (!me.text) $('#map')?.replaceWith(map.cv);
  if (mark) $(mark)?.focus({ preventScroll: true });
  if (scrollY !== y) scrollTo(0, y);
}
app.addEventListener('pointerdown', (e) => { if (e.target.tagName === 'SELECT') draw.hold = true; });
app.addEventListener('focusout', () => { draw.hold = false; });

// ---------- dialogs ----------
function open(html, on) {
  close();
  sheet = document.createElement('dialog');
  sheet.innerHTML = `<form method="dialog" class="sheet">${html}</form>`;
  document.body.append(sheet);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); const b = e.target.closest('[data-x]'); if (b) { e.preventDefault(); on?.(b.dataset.x, b); } });
  sheet.addEventListener('close', close);
  sheet.showModal();
}
function close() { const s = sheet; sheet = null; s?.remove(); }

function settings() {
  const seg = (x, list, now) => `<div class="seg" role="group">${list.map(([v, t]) => `<button data-x="${x}" data-y="${v}" aria-pressed="${v === String(now)}">${t}</button>`).join('')}</div>`;
  const html = () => `<h2>${M.settings}</h2>
    ${store.mode === 'demo' ? `<p class="note">${M.demoWhy}</p><div class="field">${M.speed}${seg('speed', [['1', '1×'], ['10', '10×'], ['30', '30×']], store.speed)}</div>` : ''}
    <div class="field">${M.language}${seg('lang', [['en', 'English'], ['fil', 'Filipino']], me.lang)}</div>
    <div class="step"><span>${M.walk}</span><button data-x="less" aria-label="-1">−</button><b aria-live="polite">${M.walkMin(me.walk)}</b><button data-x="more" aria-label="+1">+</button></div>
    <label class="check"><span>${M.textOnly}<small>${M.textOnlyWhy}</small></span><input type="checkbox" data-x="text"${me.text ? ' checked' : ''}></label>
    <button class="btn" data-x="done">${M.done}</button>`;
  open(html(), (x, b) => {
    if (x === 'done') return close();
    if (x === 'less') me.walk = Math.max(0, me.walk - 1);
    if (x === 'more') me.walk = Math.min(60, me.walk + 1);
    if (x === 'text') me.text = !me.text;
    if (x === 'speed') store.speed = +b.dataset.y;
    if (x === 'lang') { me.lang = b.dataset.y; M = MESSAGES[me.lang]; }
    save(); draw();
    $('.sheet').innerHTML = html();
    $(`.sheet [data-x="${x}"]${b.dataset.y ? `[data-y="${b.dataset.y}"]` : ''}`)?.focus();
  });
}

function reportSheet() {
  const cars = store.live.trips;
  const kinds = ['TRAFFIC', 'FLOOD', 'BREAKDOWN', 'NONE', 'FULL'];
  open(`<h2>${M.report}</h2><div class="opts">${kinds.map((k, i) => `<label><input type="radio" name="kind" value="${k}"${i ? '' : ' checked'}>${k === 'FULL' ? M.FULL_R : M[k]}</label>`).join('')}</div>
    <label class="field" id="rs">${M.where}<select name="stop">${options(route.stops.map((s) => s.id), me.stop)}</select></label>
    <label class="field" id="rv" hidden>${M.which}<select name="car">${cars.map((t) => `<option${me.ride?.vehicleId === t.vehicleId ? ' selected' : ''}>${esc(t.vehicleId)}</option>`).join('')}</select></label>
    <button class="btn red" data-x="send">${M.sendReport}</button><button class="btn quiet" data-x="no">${M.close}</button>`, async (x) => {
    if (x === 'no') return close();
    const f = $('.sheet');
    const kind = f.kind.value;
    const veh = kind === 'FULL' || kind === 'BREAKDOWN';
    close();
    if ((await safely(() => store.report({ kind, stopId: f.stop.value, vehicleId: veh ? f.car.value : undefined }))) !== undefined) tell(M.reported);
  });
  const f = $('.sheet');
  f.addEventListener('change', () => { const veh = f.kind.value === 'FULL' || f.kind.value === 'BREAKDOWN'; $('#rs').hidden = veh; $('#rv').hidden = !veh; });
}

// ---------- stop alert ----------
let sound;
const unlock = () => { try { sound ||= new AudioContext(); sound.resume(); } catch {} };
function beep() {
  navigator.vibrate?.([400, 150, 400, 150, 700]);
  if (!sound) return;
  for (let i = 0; i < 4; i++) { const o = sound.createOscillator(); const g = sound.createGain(); o.frequency.value = i % 2 ? 1174 : 880; g.gain.setValueAtTime(0.3, sound.currentTime + i * 0.28); g.gain.exponentialRampToValueAtTime(0.001, sound.currentTime + i * 0.28 + 0.24); o.connect(g).connect(sound.destination); o.start(sound.currentTime + i * 0.28); o.stop(sound.currentTime + i * 0.28 + 0.25); }
}
let awake;
const stayAwake = async (on) => { try { if (on) awake = await navigator.wakeLock.request('screen'); else { await awake?.release(); awake = null; } } catch {} };
document.addEventListener('visibilitychange', () => { if (!document.hidden && me.ride?.exit) stayAwake(true); });
function ring(title, text) {
  $('.big-alert')?.remove();
  const el = document.createElement('div');
  el.className = 'big-alert';
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><button class="btn">${M.ok}</button>`;
  el.querySelector('button').onclick = () => el.remove();
  document.body.append(el);
  el.querySelector('button').focus();
  beep();
  if (document.hidden && window.Notification?.permission === 'granted') navigator.serviceWorker?.ready.then((r) => r.showNotification(title, { body: text, vibrate: [400, 150, 400], tag: 'stop', requireInteraction: true })).catch(() => {});
}
function watchStop() {
  const r = me.ride;
  if (!r?.exit) return;
  const t = store.live.trips.find((x) => x.vehicleId === r.vehicleId && x.tripId === r.tripId);
  if (!t) return;
  const v = view(t, r.exit);
  const d = dirOf(t.dir);
  const passed = t.x > d.x[v.q] + 0.25;
  const state = stopAlert({ etaSec: v.show.kind === 'ETA' ? v.show.sec : v.show.kind === 'PASSED' ? 0 : Infinity, passed });
  const close1 = t.x >= d.x[v.q - 1] - 0.05 && v.show.kind === 'ETA'; // second alert, from the previous stop on
  if (state === 'MISSED' && r.rang !== 'MISSED') {
    r.rang = 'MISSED';
    const nx = d.ids.find((_, i) => d.x[i] > t.x);
    ring(M.missed, nx ? M.nextStop(name(nx)) : M.para);
    safely(() => store.kept(r.vehicleId, false));
    save();
  } else if (state === 'ALERT' && !r.rang) { r.rang = 'FIRST'; ring(M.alertMin(Math.max(1, v.show.min ?? 1)), name(r.exit)); save(); }
  else if (state === 'ALERT' && r.rang === 'FIRST' && close1 && v.show.sec < 75) { r.rang = 'SECOND'; ring(M.alertNow(name(r.exit)), M.para); save(); }
}

// ---------- actions ----------
const actions = {
  install() { canInstall() === 'prompt' ? install() : open(`<h2>${M.install}</h2><ol class="how"><li>${M.ios1}</li><li>${M.ios2}</li><li>${M.ios3}</li></ol><button class="btn" data-x="ok">${M.close}</button>`, close); },
  settings,
  report: reportSheet,
  dir() {
    me.dir = 1 - me.dir;
    if (dirOf(me.dir).ids.indexOf(me.stop) === route.stops.length - 1) me.stop = dirOf(me.dir).ids[0];
    chances = {}; save(); draw(); ask();
  },
  async board() { await safely(async () => { await store.signal({ kind: 'BOARD', dir: me.dir, stopId: me.stop }); me.board = { stop: me.stop, dir: me.dir, t: store.now() }; save(); }); draw(); ask(); },
  async unboard() { await safely(() => store.cancel('BOARD')); me.board = null; save(); draw(); ask(); },
  aboard(b) {
    const t = store.live.trips.find((x) => x.vehicleId === b.dataset.v);
    if (!t) return;
    me.ride = { vehicleId: t.vehicleId, tripId: t.tripId, from: me.stop, exit: null, rang: null, link: null };
    if (me.board) safely(() => store.cancel('BOARD'));
    me.board = null; save(); draw(); scrollTo(0, 0);
  },
  off() {
    const r = me.ride;
    const t = store.live.trips.find((x) => x.vehicleId === r.vehicleId);
    if (!r.exit || !t) return actions.leave();
    const d = dirOf(t.dir);
    const atStop = Math.abs(d.x[d.ids.indexOf(r.exit)] - t.x) < 0.4;
    if (r.rang !== 'MISSED') safely(() => store.kept(r.vehicleId, atStop));
    actions.leave();
  },
  leave() { const r = me.ride; me.ride = null; save(); stayAwake(false); if (r?.link) store.cancelLink(r.link).catch(() => {}); store.cancel('EXIT').catch(() => {}); draw(); scrollTo(0, 0); ask(); },
  async share() {
    const r = me.ride;
    await safely(async () => {
      r.link = await store.link({ vehicleId: r.vehicleId, stopId: r.exit });
      save();
      const url = new URL('./#t-' + r.link, location.href).href;
      if (store.mode === 'demo') { link = await store.viewLink(r.link); return open(`<h2>${M.shared}</h2><p class="note">${M.shareDemo}</p>${seats(view(link.trip, link.stopId))}<p><b>${M.getOff} ${esc(name(link.stopId))}</b></p><button class="btn" data-x="ok">${M.close}</button>`, close); }
      if (navigator.share) await navigator.share({ title: 'ParaPo', text: M.shareText(r.vehicleId), url }).catch(() => {});
      else { await navigator.clipboard.writeText(url); tell(M.copied); }
    });
    draw();
  },
  async unshare() { await safely(() => store.cancelLink(me.ride.link)); me.ride.link = null; save(); draw(); },
  emergency() {
    const t = store.live.trips.find((x) => x.vehicleId === me.ride.vehicleId);
    const body = encodeURIComponent(M.emText(me.ride.vehicleId, t ? near(t) : ''));
    open(`<h2>${M.emergency}</h2><a class="btn red" href="tel:911">${M.call911}</a><a class="btn quiet" href="sms:?&body=${body}">${M.textHelp}</a><p class="note">${M.emNote}</p><button class="btn quiet" data-x="no">${M.close}</button>`, close);
  },
  async vote(b) { if ((await safely(async () => (await store.vote(b.dataset.id, !!b.dataset.yes), true)))) tell(M.thanks); },
};
app.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) actions[b.dataset.do](b); });
app.addEventListener('change', async (e) => {
  draw.hold = false;
  if (e.target.id === 'stop') { me.stop = e.target.value; chances = {}; save(); draw(); ask(); }
  if (e.target.id === 'exit') {
    unlock();
    const r = me.ride;
    const was = r.exit;
    r.exit = e.target.value;
    r.rang = null;
    const ok = await safely(async () => { await store.signal({ kind: 'EXIT', dir: store.live.trips.find((t) => t.vehicleId === r.vehicleId).dir, stopId: r.exit, vehicleId: r.vehicleId }); return true; });
    if (!ok) r.exit = was;
    stayAwake(true);
    if (window.Notification?.permission === 'default' && store.mode === 'live') Notification.requestPermission();
    save(); draw();
  }
});

// ---------- running ----------
const beat = async () => {
  if (!store.live) return;
  if (me.board && store.now() - me.board.t > DEFAULTS.boardSignalSec) { me.board = null; save(); }
  if (shared && (!link || link.active) && Math.floor(Date.now() / 1000) % 5 === 0) link = await store.viewLink(shared).catch(() => link);
  watchStop();
  draw();
};
store.onChange(() => { if (!beat.first) { beat.first = true; beat(); ask(); } });
setInterval(beat, 1000);
setInterval(ask, store.mode === 'demo' ? 2500 : 12000);
if (shared) link = await store.viewLink(shared).catch(() => ({ active: false }));
onInstallChange(() => draw());
window.parapo = { store, me }; // for the tests
