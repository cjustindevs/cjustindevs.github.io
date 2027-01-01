// Turns a recorded ride into a route file: fewer points, same shape.
const M = 111195;
function off(p, a, b) {
  const k = Math.cos((a[0] * Math.PI) / 180);
  const [x, y, bx, by] = [(p[1] - a[1]) * k * M, (p[0] - a[0]) * M, (b[1] - a[1]) * k * M, (b[0] - a[0]) * M];
  const t = Math.min(1, Math.max(0, (x * bx + y * by) / (bx * bx + by * by || 1)));
  return Math.hypot(x - t * bx, y - t * by);
}
export function simplify(pts, tol = 8) {
  const keep = new Set([0, pts.length - 1]);
  const todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const d = off(pts[i], pts[a], pts[b]); if (d > far) { far = d; at = i; } }
    if (far > tol) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep.has(i));
}
export function buildRoute({ points, stops }, name = 'New route') {
  const line = simplify(points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1])).map((p) => p.map((v) => +v.toFixed(6)));
  return { id: 'route-1', name, terminals: [stops[0].name, stops.at(-1).name], fare: null, stops: stops.map((s, i) => ({ id: `s${i + 1}`, name: s.name, lat: +s.lat.toFixed(6), lng: +s.lng.toFixed(6) })), line };
}
