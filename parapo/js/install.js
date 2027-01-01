// Installing ParaPo like an app. Android and desktop browsers offer a prompt; iPhones need two taps by hand.
let offer = null;
const told = new Set();
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; told.forEach((f) => f()); });
addEventListener('appinstalled', () => { offer = null; told.forEach((f) => f()); });
const framed = window.parent !== window;
const iPhone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// 'prompt', 'iphone', or null when there is nothing to offer
export const canInstall = () => (framed || installed() ? null : offer ? 'prompt' : iPhone ? 'iphone' : null);
export const onInstallChange = (f) => told.add(f);
export async function install() { const o = offer; offer = null; await o?.prompt(); told.forEach((f) => f()); }
if ('serviceWorker' in navigator && !framed) navigator.serviceWorker.register('sw.js').catch(() => {});
