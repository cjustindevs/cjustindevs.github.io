import { DEFAULTS } from './config.js';

export function stopAlert({ etaSec, passed }, leadSec = DEFAULTS.alertSec) {
  if (passed) return 'MISSED';
  return etaSec <= leadSec ? 'ALERT' : 'WAIT';
}

// rule: {base, baseKm, perKm, discount}
export function fare(km, rule, discounted) {
  const extra = Math.max(0, Math.ceil(+(km - rule.baseKm).toFixed(6)));
  const full = rule.base + extra * rule.perKm;
  return Math.round(full * (discounted ? 1 - (rule.discount ?? 0.2) : 1) * 100) / 100;
}

// Phones waiting at one stop: one per phone, without cancelled or old signals.
export function waitingAt(signals, stop, now, maxAge = DEFAULTS.boardSignalSec) {
  const ids = signals.filter((s) => s.stop === stop && !s.cancelled && now - s.t <= maxAge).map((s) => s.device);
  return new Set(ids).size;
}

export function reportStatus(r, now, cfg = DEFAULTS) {
  if (now - r.t > cfg.reportSec) return 'EXPIRED';
  if (r.denies >= 2 && r.denies > r.confirms) return 'HIDDEN';
  return r.confirms >= 2 ? 'CONFIRMED' : 'UNCONFIRMED';
}

export const linkActive = (link, now, tripEnded) => !link.revoked && !tripEnded && now < link.expires;

// Optional check, off by default: two phones far apart for long enough. samples: {t, distM}
export function hasLeft(samples, cfg = DEFAULTS) {
  let since = null;
  for (const s of samples) {
    if (s.distM <= cfg.leaveM) {
      since = null;
      continue;
    }
    if (since === null) since = s.t;
    if (s.t - since >= cfg.leaveSec) return true;
  }
  return false;
}
