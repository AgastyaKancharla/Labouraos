// The shapes of the sign-up as real 3D forms. Each one is a distance field; fine points of light are laid evenly on its surface.
const FORMS = (() => {
  const { abs, max, min, sqrt, hypot, cos, sin, PI, atan2 } = Math;
  const W = 0, B = 1, N = 2, O = 3; // white, blue, navy, a little orange
  let D = 9, M = 0;
  const put = (d, m) => { if (d < D) { D = d; M = m; } };
  const cut = (d) => { if (-d > D) D = -d; };
  const sphere = (x, y, z, r) => hypot(x, y, z) - r;
  const oval = (x, y, z, a, b, c) => { const k = hypot(x / a, y / b, z / c), g = hypot(x / (a * a), y / (b * b), z / (c * c)); return g < 1e-6 ? -min(a, b, c) : k * (k - 1) / g; };
  const box = (x, y, z, a, b, c, r) => { const p = abs(x) - a + r, q = abs(y) - b + r, s = abs(z) - c + r; return hypot(max(p, 0), max(q, 0), max(s, 0)) + min(max(p, q, s), 0) - r; };
  const cyl = (x, y, z, r, h, e) => { const p = hypot(x, y) - r + e, q = abs(z) - h + e; return min(max(p, q), 0) + hypot(max(p, 0), max(q, 0)) - e; }; // axis along z
  const ring = (x, y, z, R, r) => hypot(hypot(x, y) - R, z) - r;
  const rod = (x, y, z, ax, ay, az, bx, by, bz, r) => { const px = x - ax, py = y - ay, pz = z - az, vx = bx - ax, vy = by - ay, vz = bz - az, t = max(0, min(1, (px * vx + py * vy + pz * vz) / (vx * vx + vy * vy + vz * vz))); return hypot(px - vx * t, py - vy * t, pz - vz * t) - r; };
  const seg = (x, y, ax, ay, bx, by) => { const px = x - ax, py = y - ay, vx = bx - ax, vy = by - ay, t = max(0, min(1, (px * vx + py * vy) / (vx * vx + vy * vy))); return hypot(px - vx * t, py - vy * t); };
  const rect = (x, y, a, b, r) => { const p = abs(x) - a + r, q = abs(y) - b + r; return hypot(max(p, 0), max(q, 0)) + min(max(p, q), 0) - r; };
  const thick = (d, z, h, e) => { const p = d + e, q = abs(z) - h + e; return min(max(p, q), 0) + hypot(max(p, 0), max(q, 0)) - e; };
  const soft = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k / 4; };
  const poly = (x, y, P) => { let d = 1e9, s = 1; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const ex = P[j] - P[i], ey = P[j + 1] - P[i + 1], wx = x - P[i], wy = y - P[i + 1], t = max(0, min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), bx = wx - ex * t, by = wy - ey * t; d = min(d, bx * bx + by * by); const a = y >= P[i + 1], b = y < P[j + 1], c = ex * wy > ey * wx; if (a && b && c || !a && !b && !c) s = -s; } return s * sqrt(d); };
  // smaller forms put together
  const person = (x, y, z, k, hair, tie) => {
    x /= k; y /= k; z /= k; const was = D, m = M; D = 9;
    let body = soft(oval(x, y + .92, z, .8, .6, .42), oval(x, y + .5, z, .5, .2, .27), .25); body = max(body, -y - .9);
    put(body, B); put(max(oval(x, y + .3, z - .02, .2, .14, .2), -9), W); put(rod(x, y, z, 0, -.34, 0, 0, .05, .02, .145), W); put(max(hypot(abs(x) - .0, (y + .32) * 1.3, z - .05) - .25, y + .24, .08 - z + 0), W);
    if (tie) put(thick(poly(x, y, [-.055, -.4, .055, -.4, .085, -.78, 0, -.88, -.085, -.78]), z - .3 + (y + .42) * .38, .05, .02), N);
    put(oval(x, y - .27, z - .02, .34, .4, .35), W);
    put(hypot(abs(x) - .34, y - .24, z) - .06, W);
    if (hair) { let h = oval(x, y - .38, z + .05, .39, .385, .41); h = max(h, -(oval(x, y - .15, z - .3, .34, .36, .37)) + .0,   .1 - y + z * .55 - (hair === 2 ? .9 : 0)); put(h, N);
      if (hair === 2) put(max(oval(x, y - .02, z + .15, .47, .6, .3), -oval(x, y - .1, z - .3, .36, .62, .42)), N); }
    const d = D * k, mm = M; D = was; M = m; put(d, mm);
  };
  const SH = [0, .98, .3, .84, .62, .76, .82, .72, .82, .1, .7, -.32, .42, -.68, 0, -.96, -.42, -.68, -.7, -.32, -.82, .1, -.82, .72, -.62, .76, -.3, .84];
  const shieldy = (x, y, z) => { const d = poly(x, y, SH); put(thick(d - .02, z + .03, .17, .09), B); put(thick(d + .13, z - .08, .13, .05), W); };
  const pin = (x, y, z, s) => { x /= s; y /= s; z /= s; const was = D, m = M; D = 9; const q = hypot(x, z); let d = hypot(x, y - .36, z) - .5; const c = (y + .82) / 1.02, cone = max((q - max(0, c) * .46) * .9, -y - .84, y - .2); d = soft(d, cone, .22); put(d, B); put(ring(x, y - .36, z, .29, .045) + 9, W); cut(cyl(x, y - .36, z, .25, 1, .02)); put(ring(x, y - .36, z - .43, .27, .05), W); put(ring(x, y - .36, z + .43, .27, .05), W); const r = D * s, mm = M; D = was; M = m; put(r, mm); };
  const wheel = (x, y, z, r) => { put(ring(x, y, z, r, .085), N); put(cyl(x, y, z, r * .62, .05, .03), W); put(cyl(x, y, z, r * .2, .09, .03), B); };
  const F = {
    me: (x, y, z) => person(x, y + .02, z, 1.02, 1, 0),
    her: (x, y, z) => person(x, y + .02, z, 1.02, 2, 0),
    boss: (x, y, z) => person(x, y + .02, z, 1.02, 1, 1),
    t1: (x, y, z) => { person(x + .4, y + .05, z, .8, 1, 0); person(x - .42, y + .1, z + .1, .74, 2, 0); },
    t2: (x, y, z) => { person(x, y + .05, z - .15, .8, 1, 0); person(x + .58, y + .1, z + .2, .66, 2, 0); person(x - .58, y + .1, z + .2, .66, 1, 0); },
    t3: (x, y, z) => { person(x, y + .2, z - .25, .72, 1, 0); person(x + .55, y + .2, z + .05, .6, 2, 0); person(x - .55, y + .2, z + .05, .6, 1, 0); person(x + .27, y - .22, z + .45, .52, 1, 0); person(x - .27, y - .22, z + .45, .52, 2, 0); },
    lock: (x, y, z) => lock(x, y, z, 0), open: (x, y, z) => lock(x, y, z, .26),
    tools: (x, y, z) => { put(box(x, y + .14, z, .86, .56, .26, .14), W); put(box(x, y - .02, z, .875, .05, .275, .03), B); put(box(x, y + .03, z - .24, .12, .13, .07, .04), O); const d = rect(x, y - .5, .3, .24, .12); put(thick(abs(d) - .05, z, .07, .035), B); },
    scooter: (x, y, z) => { wheel(x + .6, y + .58, z, .25); wheel(x - .66, y + .58, z, .25);
      put(box(x - .02, y + .47, z, .42, .07, .17, .06), W); put(soft(oval(x + .5, y + .2, z, .42, .25, .2), box(x + .3, y + .3, z, .2, .16, .15, .1), .15), W); put(box(x + .42, y - .07, z, .36, .065, .15, .06), N);
      put(rod(x, y, z, .66, -.5, 0, .42, .5, 0, .06), W); put(thick(poly(x, y, [.33, -.42, .47, -.42, .6, .1, .46, .36, .36, .3, .44, .05]), z, .2, .06), W); put(rod(x, y, z, .4, .54, -.3, .4, .54, .3, .045), N); put(sphere(x - .52, y - .4, z, .1), O); put(oval(x - .66, y + .36, z, .3, .12, .13), W);
      put(box(x + .62, y - .36, z, .3, .28, .25, .05), B); put(box(x + .62, y - .46, z, .31, .03, .26, .02), W); },
    car: (x, y, z) => { put(box(x, y + .2, z, .96, .22, .4, .17), W); let c = thick(poly(x, y, [-.56, .0, .62, .0, .3, .42, -.34, .42]) - .05, z, .33, .1); put(c, N); put(box(x + .02, y - .43, z, .33, .05, .33, .04), W); put(rod(x, y, abs(z), -.03, .02, .31, -.03, .42, .31, .035), W); for (const a of [-.55, .55]) { const q = cyl(x - a, y + .4, z, .25, .42, .05); put(q, N); put(cyl(x - a, y + .4, z, .13, .45, .03), W); } put(oval(x - .93, y + .14, abs(z) - .27, .06, .07, .09), O); },
    hat: (x, y, z) => { put(cyl(x, z, y + .34, .5, .28, .07), W); put(soft(sphere(x, y - .22, z, .42), soft(sphere(x + .42, y - .1, z, .33), sphere(x - .42, y - .1, z, .33), .1), .12), W); put(sphere(x, y - .14, z - .34, .3), W); put(cyl(x, z, y + .5, .515, .07, .03), B); },
    broom: (x, y, z) => { const c = cos(-.42), s = sin(-.42), X = x * c - y * s, Y = x * s + y * c; put(rod(X, Y, z, 0, -.2, 0, 0, 1, 0, .055), W); put(box(X, Y + .24, z, .2, .09, .13, .05), B); put(thick(poly(X, Y, [-.19, -.32, .19, -.32, .4, -.9, -.4, -.9]), z, .13, .05) + sin(X * 46) * .007, O); },
    guard: (x, y, z) => shieldy(x, y, z), 
    sale: (x, y, z) => { const c = cos(.5), s = sin(.5), X = x * c - y * s, Y = x * s + y * c; let d = poly(X, Y, [-.5, -.86, .5, -.86, .5, .42, .2, .8, -.2, .8, -.5, .42]) - .05; d = max(d, .11 - hypot(X, Y - .5)); put(thick(d, z, .1, .05), W); put(ring(X, Y - .5, z, .14, .045), B); rupee2(X, Y + .24, z - .1, .5, B); rupee2(X, Y + .24, z + .1, .5, B); },
    box: (x, y, z) => { const a = .62, c = cos(a), s = sin(a), X = x * c - z * s, Z = x * s + z * c; put(box(X, y + .05, Z, .68, .6, .68, .05), W); put(box(X, y + .05, Z, .13, .615, .695, .02), B); put(box(X - .36, y + .36, Z - .68, .14, .09, .03, .02), O); },
    tray: (x, y, z) => { put(max(sphere(x, y + .32, z, .74), -y - .3), W); put(cyl(x, z, y + .36, .94, .05, .04), B); put(sphere(x, y - .5, z, .1), B); put(cyl(x, z, y + .24, .76, .03, .02), B); },
    bolt: (x, y, z) => put(thick(poly(x, y, [.18, .98, -.56, -.1, -.06, -.1, -.18, -.98, .56, .16, .06, .16]) - .03, z, .17, .08), W),
    scissors: (x, y, z) => { for (const q of [-1, 1]) { const X = x * q; put(thick(poly(X, y, [-.32, .98, -.2, .98, .18, -.16, .02, -.26]) - .02, z - q * .05, .045, .03), W); put(ring((X - .3) * 1, y + .58, z - q * .05, .25, .075), B); put(rod(X, y, z - q * .05, .1, -.2, 0, .2, -.38, 0, .07), B); } put(cyl(x, y + .02, z, .08, .15, .03), O); },
    laptop: (x, y, z) => { put(box(x, y + .55, z - .1, .95, .05, .5, .04), W); const c = cos(.22), s = sin(.22), Y = (y + .5) * c - (z + .38) * s, Z = (y + .5) * s + (z + .38) * c; put(box(x, Y - .58, Z, .78, .55, .045, .04), W); put(box(x, Y - .58, Z - .035, .7, .47, .03, .02), B); put(box(x, y + .5, z - .1, .7, .025, .24, .02), N); },
    call: (x, y, z) => { put(box(x, y, z, .5, .95, .1, .1), N); put(box(x, y, z - .07, .44, .8, .05, .04), B); rod(0, 0, 0, 0, 0, 0, 1, 1, 1, 1); const q = .16; put(thick(rect(x, y - .12, .3, .22, .1), z - .15, .03, .02), W); put(thick(poly(x, y, [-.18, -.06, -.02, -.06, -.2, -.28]), z - .15, .03, .02), W); put(cyl(x, y + .58, z - .13, .1, .03, .02), W); },
    gear: (x, y, z) => { const r = hypot(x, y), a = atan2(y, x), t = cos(a * 8); let d = r - .7 - .15 * max(-1, min(1, t * 2.2)); d = max(d * .8, .3 - r); put(thick(d, z, .2, .06), W); put(ring(x, y, z, .34, .07), B); },
    heart: (x, y, z) => { const X = abs(x), d = X + (y - .1) > .62 ? 0 : 0; const c = hypot(X - .4, y - .28) - .44, v = poly(X, y, [0, .55, .4, .5, .78, .12, 0, -.82, -.2, -.5, -.2, .4]); put(thick(soft(c, v, .1), z, .26, .2), W); put(thick(min(rect(x, y - .02, .1, .28, .03), rect(x, y - .02, .28, .1, .03)), z - .24, .05, .02), B); },
    shirt: (x, y, z) => { const X = abs(x); let d = poly(X, y, [0, .72, .2, .86, .42, .8, .98, .42, .76, .04, .54, .2, .54, -.86, 0, -.86, -.3, -.86, -.3, .72]) - .03; d = max(d, .24 - hypot(x, y - .96)); put(thick(d, z, .17, .1), W); put(max(abs(hypot(x, y - .96) - .28) - .035, y - .8, abs(z) - .19), B); put(box(x - .26, y - .2, z - .16, .13, .14, .03, .02), B); },
    store: (x, y, z) => { put(box(x, y + .26, z + .08, .8, .56, .4, .04), W); put(box(x - .36, y + .42, z - .33, .2, .39, .03, .02), N); put(box(x + .26, y + .28, z - .33, .33, .24, .03, .02), B); put(box(x, y - .68, z + .06, .78, .16, .3, .05), N); put(rod(x, y, z, -.45, .68, .27, .45, .68, .27, .035), W);
      const a = (y - .34) * .9 + (z - .5) * .44; for (let i = 0; i < 5; i++) { const X = x - (i - 2) * .37; let d = max(abs(X) - .183, rect(y - .31, z - .42, .2, .22, .02), -a * 0 + (y - .5) * .85 + (z - .22) * .5 - .03); d = soft(d, max(oval(X, y - .13, z - .6, .184, .1, .06), 0 - 9), .03); put(d, i % 2 ? W : B); } put(box(x, y + .86, z, 1, .05, .62, .03), N); },
    factory: (x, y, z) => { const d = poly(x, y, [-.95, -.8, .95, -.8, .95, .0, .95, .26, .42, -.02, .42, .26, -.1, -.02, -.1, .26, -.62, -.02, -.95, -.02]); put(thick(d, z, .36, .03), W); put(cyl(x + .74, z, y - .3, .13, .62, .04), W); put(cyl(x + .74, z, y - .76, .14, .07, .03), O); for (const a of [-.35, .2, .68]) put(box(x - a, y + .36, z - .35, .15, .13, .04, .02), B); put(box(x + .78, y + .52, z - .35, .1, .28, .04, .02), N); },
    spot: (x, y, z) => { x *= 1.16; y *= 1.16; z *= 1.16; const a = .98, Y = (y + .66) * cos(a) - z * sin(a), Z = (y + .66) * sin(a) + z * cos(a); put(box(x, Y, Z, .98, .7, .045, .04), W); put(box(x + .2, Y, Z - .035, .05, .6, .025, .01), B); put(box(x, Y + .22, Z - .035, .96, .05, .025, .01), B); put(box(x - .62, Y - .26, Z - .035, .22, .2, .025, .02), B); pin(x - .04, y - .22, z - .12, .84); D /= 1.16; },
    cam: (x, y, z) => { put(box(x, y + .08, z, .95, .6, .26, .16), W); put(box(x, y - .58, z, .36, .14, .2, .07), W); put(box(x, y + .08, z, .965, .2, .27, .1), B); put(cyl(x, y + .08, z - .24, .44, .16, .05), W); put(cyl(x, y + .08, z - .34, .34, .12, .03), N); put(sphere(x, y + .08, z - .2, .29), B); put(cyl(x - .68, y - .32, z - .24, .075, .05, .02), O); },
    paper: (x, y, z) => { put(box(x, y, z, .68, .92, .055, .05), W); for (const [a, w] of [[.52, .42], [.26, .46], [.0, .3]]) put(box(x + .46 - w, y - a, z - .05, w, .055, .03, .025), B); put(ring(x - .32, y + .5, z - .07, .2, .05), O); put(thick(min(seg(x, y, .23, -.5, .3, -.58), seg(x, y, .3, -.58, .43, -.41)) - .035, z - .08, .03, .01), O); put(rod(x, y, z, -.46, -.62, .07, -.08, -.55, .07, .035), N); },
    rupee: (x, y, z) => { put(cyl(x, y, z, .96, .13, .06), B); put(ring(x, y, abs(z) - .13, .84, .055), W); rupee2(x, y, z - .14, 1.16, W); rupee2(x, y, z + .14, 1.16, W); },
    sun: (x, y, z) => { put(sphere(x, y, z, .5), O); for (let i = 0; i < 10; i++) { const a = i * PI / 5, c = cos(a), s = sin(a), X = x * c + y * s, Y = -x * s + y * c; put(rod(X, Y, z, .7, 0, 0, .94, 0, 0, .065), W); } },
    moon: (x, y, z) => { put(max(sphere(x + .05, y, z, .8), .68 - hypot(x - .36, y - .22, z * .55)), W); put(star(x - .5, y - .3, z, .22), O); put(star(x - .72, y + .28, z, .12), W); },
    both: (x, y, z) => { put(max(sphere(x + .42, y, z, .5), .0 + (x + .1) - 9), O); for (let i = 0; i < 8; i++) { const a = i * PI / 4, c = cos(a), s = sin(a), X = (x + .42) * c + y * s, Y = -(x + .42) * s + y * c; if (i && i !== 7) put(rod(X, Y, z, .6, 0, 0, .76, 0, 0, .05), W); } put(max(sphere(x - .5, y, z, .5), .43 - hypot(x - .74, y - .14, z * .55)), W); },
    shield: (x, y, z) => { shieldy(x, y, z); put(thick(min(seg(x, y, -.34, .1, -.08, -.17), seg(x, y, -.08, -.17, .38, .36)) - .085, z - .24, .06, .03), B); },
  };
  F.t4 = F.t3;
  F.guard = (x, y, z) => { shieldy(x, y, z); put(thick(starry(x, y - .08, .44), z - .24, .06, .03), B); };
  const starry = (x, y, r) => { const P = []; for (let i = 0; i < 10; i++) { const a = PI / 2 + i * PI / 5, q = i % 2 ? r * .42 : r; P.push(cos(a) * q, sin(a) * q); } return poly(x, y, P); };
  const star = (x, y, z, r) => thick(starry(x, y, r), z, r * .3, r * .12);
  function rupee2(x, y, z, s, m) { x /= s; y /= s; const arc = x > -.04 ? abs(hypot(x + .04, y - .22) - .24) : 9; const d = min(seg(x, y, -.32, .46, .34, .46), seg(x, y, -.32, .22, .34, .22), arc, seg(x, y, -.32, -.02, -.04, -.02), seg(x, y, -.26, -.02, .2, -.52)) - .052; put(thick(d * s, z, .06, .025), m); }
  function lock(x, y, z, up) { put(box(x, y + .32, z, .66, .52, .27, .15), W); const Y = y - .28 - up, a = Y > 0 ? ring(x, Y, z, .4, .1) : hypot(hypot(abs(x) - .4, z), max(0, -Y - .4 + up * 0)) - .1; put(a, B); put(cyl(x, y + .24, z - .25, .11, .06, .02), B); put(box(x, y + .42, z - .25, .045, .17, .06, .02), B); }

  // Lays n points evenly on the surface of a form: place, which way it looks, how much light reaches it, colour
  const TONE = [[238, 245, 255], [52, 122, 255], [20, 52, 150], [255, 166, 70]];
  const at = (f, x, y, z) => { D = 9; f(x, y, z); return D; };
  function* lay(name, n) {
    const f = F[name] || F.tools, G = 30, S = 2.3 / G, near = [];
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) for (let k = 0; k < G; k++) { const x = -1.15 + (i + .5) * S, y = -1.15 + (j + .5) * S, z = -1.15 + (k + .5) * S; if (abs(at(f, x, y, z)) < S * .9) near.push(x, y, z); if (k === 29 && !(j % 6)) yield; }
    const P = new Int16Array(n * 4), Q = new Int8Array(n * 4), C = new Uint8Array(n * 4), cells = near.length / 3, E = .004;
    let got = 0, tries = 0;
    while (got < n && tries < n * 12) {
      if (!(++tries & 1023)) yield; const c = Math.floor(Math.random() * cells) * 3; let x = near[c] + (Math.random() - .5) * S, y = near[c + 1] + (Math.random() - .5) * S, z = near[c + 2] + (Math.random() - .5) * S;
      let d = at(f, x, y, z); if (abs(d) > .022) continue;
      let nx = 0, ny = 0, nz = 0;
      for (let t = 0; t < 2; t++) { nx = at(f, x + E, y, z) - d; ny = at(f, x, y + E, z) - d; nz = at(f, x, y, z + E) - d; const l = hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; x -= nx * d; y -= ny * d; z -= nz * d; d = at(f, x, y, z); if (abs(d) < .0015) break; }
      if (abs(d) > .012) continue;
      const m = M; let o = at(f, x + nx * .07, y + ny * .07, z + nz * .07) / .07 * .5 + at(f, x + nx * .22, y + ny * .22, z + nz * .22) / .22 * .5; o = max(.12, min(1, o));
      const g = got * 4; P[g] = x * 16000; P[g + 1] = y * 16000; P[g + 2] = z * 16000; P[g + 3] = Math.random() * 32000; Q[g] = nx * 127; Q[g + 1] = ny * 127; Q[g + 2] = nz * 127; Q[g + 3] = o * 127; C.set(TONE[m], g); C[g + 3] = 255; got++;
    }
    return { P, Q, C, n: got, k: max(.92, min(1.4, sqrt(cells / 1700))) };
  }
  // The real logo, laid out point by point in its own colours
  function picture(img, n) {
    const w = 300, h = Math.round(w * img.naturalHeight / img.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, all = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 120) all.push(y * w + x);
    const P = new Int16Array(n * 4), Q = new Int8Array(n * 4), C = new Uint8Array(n * 4), k = all.length / n;
    for (let i = 0; i < n; i++) { const a = all[Math.floor((i + Math.random()) * k) % all.length], x = a % w, y = Math.floor(a / w), g4 = i * 4, X = (x + Math.random() - w / 2) / (w / 2), Y = -(y + Math.random() - h / 2) / (w / 2); P[g4] = X * 16000; P[g4 + 1] = Y * 16000; P[g4 + 2] = (.16 * cos(X * 1.4) * cos(Y * 1.4)) * 16000; P[g4 + 3] = Math.random() * 32000; Q[g4 + 2] = 127; Q[g4 + 3] = 127; for (let q = 0; q < 3; q++) C[g4 + q] = d[a * 4 + q]; C[g4 + 3] = 0; }
    return { P, Q, C, n, k: .95 };
  }
  return { lay, picture, names: Object.keys(F) };
})();
