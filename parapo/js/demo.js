import { makeStore } from './store.js';
window.PARAPO_SERVER = undefined; // this page is always the demo
window.parapoStore = makeStore();
document.querySelectorAll('iframe').forEach((f) => (f.src = f.dataset.src));
const tabs = [...document.querySelectorAll('[role=tab]')];
tabs.forEach((t) => t.addEventListener('click', () => tabs.forEach((o) => { const on = o === t; o.setAttribute('aria-selected', on); document.getElementById(o.getAttribute('aria-controls')).classList.toggle('show', on); })));
