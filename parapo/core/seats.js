import { DEFAULTS } from './config.js';

// trip: {capacity, onboard, seen:Set}. Returns true if the event was applied.
export function applyEvent(trip, ev) {
  if (trip.seen.has(ev.id)) return false; // the phone sent it twice
  trip.seen.add(ev.id);
  if (ev.type === 'BOARD') trip.onboard += ev.qty;
  if (ev.type === 'ALIGHT') trip.onboard -= ev.qty;
  if (ev.type === 'SET') trip.onboard = ev.qty;
  trip.onboard = Math.max(0, trip.onboard);
  return true;
}

export const seatsLeft = (trip) => Math.max(0, trip.capacity - trip.onboard);

export function seatLabel(seats, cfg = DEFAULTS) {
  if (seats === 0) return 'FULL';
  return seats <= cfg.fewSeats ? 'FEW' : 'MANY';
}

export function freshness(ageSec, cfg = DEFAULTS) {
  if (ageSec <= cfg.staleSec) return 'LIVE';
  return ageSec <= cfg.offlineSec ? 'STALE' : 'OFFLINE';
}

// Unknown speed keeps the buttons locked.
export const buttonsEnabled = (speedKmh, cfg = DEFAULTS) =>
  speedKmh !== null && speedKmh !== undefined && speedKmh < cfg.moveKmh;

// "Full?" is asked only while stopped, when the count is close to full but not full.
export const askFull = (trip, speedKmh, cfg = DEFAULTS) => {
  const s = seatsLeft(trip);
  return buttonsEnabled(speedKmh, cfg) && s > 0 && s <= cfg.fullPrompt;
};
