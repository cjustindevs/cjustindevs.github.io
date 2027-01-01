// Every limit in one place (Appendix D of the paper). Change them here after the ride tests.
export const DEFAULTS = {
  capacity: 22,
  positionSec: 15, // how often the driver's phone sends a position
  fewSeats: 5, // 1..5 seats left is "Few seats"
  fullPrompt: 3, // ask "Full?" when this many seats or fewer remain
  headcountEvery: 3, // suggest a headcount after this many stops
  moveKmh: 5, // buttons lock at this speed
  maxAccuracyM: 50,
  maxOffRouteM: 150,
  maxKmh: 120,
  backM: 300, // progress search window behind the last position
  aheadKm: 3, // and ahead of it
  staleSec: 120,
  offlineSec: 600,
  autoEndSec: 3600,
  paceMin: 0.7,
  paceMax: 1.4,
  paceWeight: 0.8,
  fixedKmh: 30,
  historyTrips: 5, // trips needed before past averages are used
  bufferMin: 3, // commuter safety buffer
  leaveM: 200, // passenger-phone check (optional, not used for the count)
  leaveSec: 120,
  alertSec: 180,
  likely: 0.75,
  uncertain: 0.35,
  boardSignalSec: 1800,
  trustStart: 0.7,
  noticeKm: 0.5,
  reportSec: 3600,
  linkSec: 10800,
  switchSec: 900, // suggest the second vehicle only if it is at most 15 min behind
  keepSignalsSec: 86400,
  keepEventsSec: 90 * 86400,
};
