// For the maintainer: ride once, get a route file (task 1.2 of the work breakdown).
import { buildRoute } from './route-file.js';
import { esc } from './map.js';
const $ = (s) => document.querySelector(s);
const key = 'parapo.record';
let R = JSON.parse(localStorage.getItem(key) || 'null') || { points: [], stops: [] };
let here = null, watch;
const keepIt = () => localStorage.setItem(key, JSON.stringify(R));
const draw = () => {
  $('#state').textContent = here ? `${R.points.length} points. GPS within ${Math.round(here.acc)} m.` : R.points.length ? `${R.points.length} points saved` : 'Not recording';
  $('#stop').disabled = !here || here.acc > 50;
  $('#save').disabled = R.points.length < 2 || R.stops.length < 2;
  $('#list').innerHTML = R.stops.map((s, i) => `<li><b>${i + 1}. ${esc(s.name)}</b><div><span></span><button data-i="${i}">Remove</button></div></li>`).join('');
};
$('#go').onclick = async () => {
  if (watch !== undefined) { navigator.geolocation.clearWatch(watch); watch = undefined; here = null; $('#go').textContent = 'Continue recording'; return draw(); }
  try { await navigator.wakeLock.request('screen'); } catch {}
  watch = navigator.geolocation.watchPosition((p) => { here = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp }; if (here.acc <= 30) { R.points.push([here.lat, here.lng]); keepIt(); } draw(); }, () => { $('#state').textContent = 'Location is off or not allowed.'; }, { enableHighAccuracy: true, maximumAge: 0 });
  $('#go').textContent = 'Pause';
};
$('#stop').onclick = () => { const name = prompt('Name of this stop'); if (!name?.trim()) return; R.stops.push({ name: name.trim().slice(0, 40), lat: here.lat, lng: here.lng }); keepIt(); draw(); };
$('#list').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { R.stops.splice(+b.dataset.i, 1); keepIt(); draw(); } };
$('#save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(buildRoute(R), null, 1)], { type: 'application/json' })); a.download = 'route.json'; a.click(); };
draw();
