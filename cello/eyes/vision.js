/* The eyes: the cello and the bow in the camera picture (pure, runs in Node).

   The pose model knows the body but not the cello or the bow, so these two are found in the picture itself, guided by
   the body: the cello's varnish is sampled where the cello must be (in front of his tummy, below his shoulders), its
   outline gives its middle line (the strings' line), and the bow is the long straight thin edge that runs from his bow
   hand across the strings. Every answer comes with a confidence; anything unclear is "not seen", never a guess.

   Pictures are {data: RGBA bytes, width, height} (canvas ImageData or the same shape). Body points are in the same
   pixels (see body.js). Working buffers are kept between frames. At 480 x 270 a look (both searches and the guides)
   took 14 to 40 ms in headless Chrome on a busy two-core test machine; it has not been timed on a Mac yet. */
import { deg, wrap } from './body.js';

const D2R = Math.PI / 180;

/** Hue (0..360), saturation and value (0..1) of one RGB pixel. */
export function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0, mx / 255];
}

// working buffers, kept between frames (the same size every frame)
const bufs = new Map();
function buf(name, n) { let b = bufs.get(name); if (!b || b.length !== n) { b = new Float32Array(n); bufs.set(name, b); } return b; }

/** Grey picture (Float32Array) from RGBA. */
export function grey(img, into) {
  const { data, width: W, height: H } = img, g = into || new Float32Array(W * H);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  return g;
}

const warm = (h, s, v) => (h <= 48 || h >= 345) && s >= 0.38 && v >= 0.14 && v <= 0.97;

/**
 * The varnish colour of the cello, sampled where the cello must be: in front of him, between his shoulders and his
 * knees, along the middle of his body. Null when that place is not mostly one warm colour (no cello, or not in view).
 */
export function celloColour(img, b) {
  const { data, width: W, height: H } = img, sw = b.sw, up = b.up, sm = b.shoulderMid;
  const hs = [], ss = [], vs = [];
  let n = 0;
  for (let k = 0; k <= 24; k++) {
    const t = 0.7 + (k / 24) * 1.5;            // 0.7 to 2.2 shoulder widths below the shoulders
    for (const off of [-0.25, -0.12, 0, 0.12, 0.25]) {
      const x = Math.round(sm.x - up.x * t * sw + -up.y * off * sw), y = Math.round(sm.y - up.y * t * sw + up.x * off * sw);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      n++;
      const i = (y * W + x) * 4, [h, s, v] = hsv(data[i], data[i + 1], data[i + 2]);
      if (warm(h, s, v)) { hs.push(h >= 345 ? h - 360 : h); ss.push(s); vs.push(v); }
    }
  }
  if (n < 40 || hs.length < n * 0.35) return null;
  const med = (a) => { const c = a.slice().sort((x, y) => x - y); return c[c.length >> 1]; };
  const h = med(hs), sat = med(ss), v = med(vs);
  return { h, s: sat, v, share: hs.length / n, sMin: Math.max(0.33, sat * 0.62), vMin: Math.max(0.08, v * 0.3), vMax: Math.min(1, v * 1.9 + 0.1) };
}

// is this pixel the cello's varnish?
function varnish(data, W, x, y, col) {
  const i = (y * W + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
  const mx = r > g ? (r > b ? r : b) : (g > b ? g : b), mn = r < g ? (r < b ? r : b) : (g < b ? g : b), d = mx - mn;
  if (!mx || d === 0) return false;
  const v = mx / 255, s = d / mx;
  if (s < col.sMin || v < col.vMin || v > col.vMax) return false;
  let h; if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
  return Math.abs((h >= 345 ? h - 360 : h) - col.h) <= 16;
}

// a straight line through weighted points, refitted with Tukey weights so a few wrong points do not pull it
function robustLine(pts, iters = 6) {
  let w = pts.map((p) => p[2]), line = null;
  for (let it = 0; it < iters; it++) {
    let sw = 0, sx = 0, sy = 0; pts.forEach((p, i) => { sw += w[i]; sx += w[i] * p[0]; sy += w[i] * p[1]; });
    if (sw <= 0) return null;
    const mx = sx / sw, my = sy / sw; let cxx = 0, cyy = 0, cxy = 0;
    pts.forEach((p, i) => { const dx = p[0] - mx, dy = p[1] - my; cxx += w[i] * dx * dx; cyy += w[i] * dy * dy; cxy += w[i] * dx * dy; });
    const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy), ux = Math.cos(th), uy = Math.sin(th);
    line = { mx, my, ux, uy };
    const res = pts.map((p) => Math.abs(-(p[0] - mx) * uy + (p[1] - my) * ux)), s = Math.max(1, median(res) * 1.4826), c = 3.5 * s;
    w = pts.map((p, i) => (res[i] >= c ? 0 : p[2] * (1 - (res[i] / c) ** 2) ** 2));
    line.inliers = w.reduce((a, x, i) => a + (x > 0 ? pts[i][2] : 0), 0) / pts.reduce((a, p) => a + p[2], 0); line.res = s;
  }
  return line;
}
function median(a) { if (!a.length) return 0; const c = Array.from(a).sort((x, y) => x - y); return c[c.length >> 1]; }

/**
 * The cello's middle line (the line of the strings), from the outline of its body: scans square to the line found so
 * far, the middle of the varnish on each scan, a line through those middles; three times, starting from his own up.
 * @param {{data, width, height}} img
 * @param {object} b the body (body.js), in the same pixels
 * @returns {{ok: boolean, why?: string, angle?: number, tilt?: number, axis?: {x, y, ux, uy}, top?, bottom?, width?: number, conf?: number}}
 *   angle: the strings' direction in the picture, degrees from straight up (+ leaning to the picture's right);
 *   tilt: the same, measured from his own up (square to his shoulders)
 */
export function findCello(img, b, g) {
  if (!b || !(b.sw > 8)) return { ok: false, why: 'body' };
  const col = celloColour(img, b);
  if (!col) return { ok: false, why: 'colour' };
  const { data, width: W, height: H } = img, sw = b.sw;
  let axis = { x: b.shoulderMid.x - b.up.x * 1.5 * sw, y: b.shoulderMid.y - b.up.y * 1.5 * sw, ux: b.up.x, uy: b.up.y };
  const step = Math.max(1, sw / 30), half = 1.05 * sw, gapMax = 0.16 * sw, ds = Math.max(1, sw / 80);
  let rows = [], fit = null;
  for (let pass = 0; pass < 3; pass++) {
    rows = [];
    const nx = -axis.uy, ny = axis.ux;
    for (let t = -1.8 * sw; t <= 1.4 * sw; t += step) {
      // only the body below his shoulders: the scroll is beside his face, and a face is the same colour as a cello
      const below = ((axis.x + axis.ux * t - b.shoulderMid.x) * -b.up.x + (axis.y + axis.uy * t - b.shoulderMid.y) * -b.up.y) / sw;
      if (below < 0.3) continue;
      const px = axis.x + axis.ux * t, py = axis.y + axis.uy * t;
      // varnish runs along the scan, joined across small gaps (strings, f holes, the bow, the tailpiece)
      const runs = []; let cur = null, gap = 0;
      for (let s = -half; s <= half; s += ds) {
        const x = Math.round(px + nx * s), y = Math.round(py + ny * s);
        const on = x >= 0 && y >= 0 && x < W && y < H && varnish(data, W, x, y, col);
        if (on) { if (cur && gap <= gapMax) { cur[1] = s; cur[2] += ds; } else { cur = [s, s, ds]; runs.push(cur); } gap = 0; } else gap += ds;
      }
      if (!runs.length) continue;
      // the run nearest the line found so far
      let best = null, bd = Infinity; for (const r of runs) { const d = r[0] <= 0 && r[1] >= 0 ? 0 : Math.min(Math.abs(r[0]), Math.abs(r[1])); if (d < bd || (d === bd && r[1] - r[0] > best[1] - best[0])) { bd = d; best = r; } }
      const wd = best[1] - best[0];
      if (bd > 0.3 * sw || wd < 0.2 * sw || best[2] < wd * 0.45) continue;
      const c = (best[0] + best[1]) / 2;
      rows.push([px + nx * c, py + ny * c, wd, t, Math.abs(best[0]) >= half - 2 || Math.abs(best[1]) >= half - 2]);
    }
    if (rows.length < 10) return { ok: false, why: 'rows' };
    // the body: the wide part; a scan cut short by an arm is narrower than its neighbours, and one that runs to the end
    // of the scan has run into something else (an arm, his trousers), so both count for little
    const wmax = median(rows.map((r) => r[2]).sort((x, y) => y - x).slice(0, Math.max(3, rows.length >> 3)));
    const pts = rows.map((r) => [r[0], r[1], r[4] ? 0.05 : r[2] >= wmax * 0.55 ? 1 : 0.2]);
    if (globalThis.__DBG) globalThis.__DBG.splice(0, Infinity, ...pts);
    fit = robustLine(pts);
    if (!fit) return { ok: false, why: 'fit' };
    let fx = fit.ux, fy = fit.uy; if (fy > 0) { fx = -fx; fy = -fy; }
    if (fx * b.up.x + fy * b.up.y < Math.cos(60 * D2R)) return { ok: false, why: 'across' };
    axis = { x: fit.mx, y: fit.my, ux: fx, uy: fy };
  }
  // the strings: the long straight lines down the middle of the body (the fingerboard's edges, the strings, the
  // tailpiece) give the line far more exactly than the outline, which arms and the bow cut into
  const str = darkMiddle(img, b, axis, rows, col);
  if (str) axis = str.axis;
  const body = rows.filter((r) => !r[4]);
  const ts = body.map((r) => (r[0] - axis.x) * axis.ux + (r[1] - axis.y) * axis.uy);
  if (!ts.length) return { ok: false, why: 'rows' };
  const tTop = Math.max(...ts), tBot = Math.min(...ts), len = tTop - tBot;
  const width = median(body.map((r) => r[2]).sort((x, y) => y - x).slice(0, Math.max(3, body.length >> 2)));
  const X = (t) => [axis.x + axis.ux * t, axis.y + axis.uy * t];
  const angle = deg(Math.atan2(axis.ux, -axis.uy));           // from straight up, + to the picture's right
  const bodyUp = deg(Math.atan2(b.up.x, -b.up.y));
  const conf = str ? Math.max(0, Math.min(1, Math.min(str.support / 0.9, (width / sw) / 0.75, col.share / 0.5, str.agree))) : 0;
  const ok = conf >= 0.6 && width > 0.55 * sw && width < 2.1 * sw && len > 1.0 * sw;
  return { ok, why: ok ? '' : str ? 'unclear' : 'strings', angle, tilt: wrap(angle - bodyUp), axis, top: X(tTop), bottom: X(tBot), width, length: len, conf, colour: col, outline: fit.res, strings: str ? { support: str.support, rows: str.rows, res: str.res } : null };
}

// the fingerboard and the tailpiece: the black wood down the middle of the cello, with varnish on both sides. The
// middle of that dark band on scans across the cello, and a line through those middles, is the line of the strings
function darkMiddle(img, b, rough, rows, col) {
  const { data, width: W, height: H } = img, sw = b.sw;
  const ts = rows.filter((r) => !r[4]).map((r) => (r[0] - rough.x) * rough.ux + (r[1] - rough.y) * rough.uy);
  if (ts.length < 6) return null;
  const tTop = Math.max(...ts) + 0.6 * sw, tBot = Math.min(...ts), half = 0.5 * sw, ds = Math.max(0.75, sw / 120), side = 0.2 * sw;
  const vDark = Math.max(0.2, Math.min(0.42, col.v * 0.5)), nx = -rough.uy, ny = rough.ux, cand = [];
  const n = Math.ceil((2 * half) / ds) + 1, kind = new Int8Array(n);   // 2 dark, 1 varnish, 0 other
  let row = 0;
  for (let t = tBot; t <= tTop; t += Math.max(1, sw / 40), row++) {
    const px = rough.x + rough.ux * t, py = rough.y + rough.uy * t;
    // above his shoulders his face and hair are beside the neck: stop a little above the shoulder line
    const below = ((px - b.shoulderMid.x) * -b.up.x + (py - b.shoulderMid.y) * -b.up.y) / sw;
    if (below < -0.1) continue;
    for (let j = 0; j < n; j++) {
      const s = -half + j * ds, x = Math.round(px + nx * s), y = Math.round(py + ny * s);
      if (x < 0 || y < 0 || x >= W || y >= H) { kind[j] = 0; continue; }
      const i = (y * W + x) * 4, mx = Math.max(data[i], data[i + 1], data[i + 2]);
      kind[j] = mx / 255 < vDark ? 2 : varnish(data, W, x, y, col) ? 1 : 0;
    }
    // every dark run (small gaps for a string's shine allowed), 0.04 to 0.26 shoulder widths wide, varnish on both sides
    for (let j = 0; j < n; j++) {
      if (kind[j] !== 2) continue;
      let k = j, gap = 0, last = j; while (k + 1 < n && (kind[k + 1] === 2 || gap < 2)) { k++; if (kind[k] === 2) { last = k; gap = 0; } else gap++; }
      const a = -half + j * ds, z = -half + last * ds, wd = z - a; j = k;
      if (wd < 0.04 * sw || wd > 0.26 * sw) continue;
      let lv = 0, rv = 0, lt = 0, rt = 0;
      for (let q = 1; q * ds <= side; q++) { const jl = Math.round((a - q * ds + half) / ds), jr = Math.round((z + q * ds + half) / ds); if (jl >= 0) { lt++; if (kind[jl] === 1) lv++; } if (jr < n) { rt++; if (kind[jr] === 1) rv++; } }
      if (!lt || !rt || lv / lt < 0.35 || rv / rt < 0.35) continue;
      const c = (a + z) / 2; cand.push([px + nx * c, py + ny * c, row, wd]);
    }
  }
  if (cand.length < 8) return null;
  // the line through the most rows (the fingerboard and the tailpiece run the whole length; the f holes and the
  // bridge's shadow are short), by trying the line through every pair of a spread of the candidates
  const pick = cand.length > 70 ? cand.filter((_, i) => i % Math.ceil(cand.length / 70) === 0) : cand;
  const tol = Math.max(1.5, 0.035 * sw), upA = Math.atan2(b.up.y, b.up.x);
  let best = null, stamp = 0; const seenAt = new Int32Array(row + 1);
  for (let i = 0; i < pick.length; i++) for (let j = i + 1; j < pick.length; j++) {
    const p = pick[i], q = pick[j], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy);
    if (L < 0.4 * sw) continue;
    let ux = dx / L, uy = dy / L; if (uy > 0) { ux = -ux; uy = -uy; }
    if (ux * b.up.x + uy * b.up.y < Math.cos(35 * D2R)) continue;
    stamp++; let nRows = 0;
    for (const c of cand) if (Math.abs(-(c[0] - p[0]) * uy + (c[1] - p[1]) * ux) <= tol && seenAt[c[2]] !== stamp) { seenAt[c[2]] = stamp; nRows++; }
    if (!best || nRows > best.n) best = { n: nRows, p, ux, uy };
  }
  if (!best || best.n < 8) return null;
  const inl = cand.filter((c) => Math.abs(-(c[0] - best.p[0]) * best.uy + (c[1] - best.p[1]) * best.ux) <= tol).map((c) => [c[0], c[1], 1]);
  const fit = robustLine(inl, 4);
  if (!fit) return null;
  let ux = fit.ux, uy = fit.uy; if (uy > 0) { ux = -ux; uy = -uy; }
  const tt = inl.map((p) => (p[0] - fit.mx) * ux + (p[1] - fit.my) * uy), span = (Math.max(...tt) - Math.min(...tt)) / sw;
  const rowsAll = new Set(cand.map((c) => c[2])).size;
  const agree = Math.max(0, Math.min(1, (best.n / rowsAll - 0.35) / 0.3));
  return { axis: { x: fit.mx, y: fit.my, ux, uy }, support: span, rows: best.n, res: fit.res, agree };
}

// the K strongest cells of an accumulator, strongest first, as [value, angle index, offset index]
function topCells(acc, nA, NR, K, min) {
  const out = [];
  for (let k = 0; k < nA; k++) for (let r = 0; r < NR; r++) {
    const v = acc[k * NR + r]; if (v < min || (out.length === K && v <= out[K - 1][0])) continue;
    // a peak: no neighbour is stronger
    let peak = true;
    for (let dk = -1; dk <= 1 && peak; dk++) for (let dr = -1; dr <= 1; dr++) { if (!dk && !dr) continue; const kk = k + dk, rr = r + dr; if (kk < 0 || rr < 0 || kk >= nA || rr >= NR) continue; const u = acc[kk * NR + rr]; if (u > v || (u === v && (dk < 0 || (dk === 0 && dr < 0)))) { peak = false; break; } }
    if (!peak) continue;
    let i = out.length; if (i === K) { out.pop(); i--; } while (i > 0 && out[i - 1][0] < v) i--; out.splice(i, 0, [v, k, r]);
  }
  return out;
}

// a quantile of the edge strengths in a box, from a histogram of every other pixel (null when the box is tiny)
const HIST = new Uint32Array(512);
function quantile(mag, W, box, q) {
  HIST.fill(0); let n = 0;
  for (let y = box[1]; y < box[3]; y += 2) for (let x = box[0]; x < box[2]; x += 2) { const v = mag[y * W + x] >> 2; HIST[v > 511 ? 511 : v]++; n++; }
  if (n < 50) return null;
  let acc = 0; const want = n * q; for (let k = 0; k < 512; k++) { acc += HIST[k]; if (acc >= want) return k * 4 + 2; }
  return 2046;
}

/** Sobel gradients of a grey picture inside a box. */
export function gradients(g, W, H, box, reuse = false) {
  const [x0, y0, x1, y1] = box, n = W * H, gx = reuse ? buf('gx', n) : new Float32Array(n), gy = reuse ? buf('gy', n) : new Float32Array(n), mag = reuse ? buf('mag', n) : new Float32Array(n);
  if (reuse) for (let y = Math.max(0, y0 - 1); y < Math.min(H, y1 + 1); y++) { const a = y * W + Math.max(0, x0 - 1), b = y * W + Math.min(W, x1 + 1); gx.fill(0, a, b); gy.fill(0, a, b); mag.fill(0, a, b); }
  for (let y = Math.max(1, y0); y < Math.min(H - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(W - 1, x1); x++) {
    const i = y * W + x, a = g[i - W - 1], bb = g[i - W], c = g[i - W + 1], d = g[i - 1], f = g[i + 1], p = g[i + W - 1], q = g[i + W], r = g[i + W + 1];
    const sx = c + 2 * f + r - a - 2 * d - p, sy = p + 2 * q + r - a - 2 * bb - c; gx[i] = sx; gy[i] = sy; mag[i] = Math.sqrt(sx * sx + sy * sy);
  }
  return { gx, gy, mag };
}

/**
 * The bow: the long, straight, thin line that runs from his bow hand across the strings.
 * @param {{data, width, height}} img
 * @param {object} b the body (body.js)
 * @param {object|null} cello findCello's answer (its line gives the direction to look in); without it, across the picture
 * @param {Float32Array} [g] the grey picture, if already made
 * @returns {{ok: boolean, why?: string, angle?: number, dev?: number, line?: number[], conf?: number, length?: number}}
 *   angle: the bow's direction, degrees from the picture's horizontal; dev: degrees from square to the strings
 *   (+ when the far end, the tip, is higher than square: towards the fingerboard)
 */
export function findBow(img, b, cello, g) {
  if (!b || !(b.sw > 8) || !(b.rHand.v > 0.3)) return { ok: false, why: 'hand' };
  const { width: W, height: H } = img, sw = b.sw, hx = b.rHand.x, hy = b.rHand.y;
  g = g || grey(img);
  // square to the strings, pointing from the hand across the cello (to the picture's right)
  // picture angles: 0 to the right, + upwards. The strings lean `lean` degrees from straight up (+ to the right), so a
  // bow square to them points at -lean.
  const lean = cello && cello.ok ? cello.angle : deg(Math.atan2(b.up.x, -b.up.y)), ref = -lean;
  const span = 40, reach = 3.2 * sw, back = 0.35 * sw, near = 0.3 * sw;
  const box = [Math.max(1, Math.floor(hx - back - sw * 0.5)), Math.max(1, Math.floor(hy - 1.3 * sw)), Math.min(W - 1, Math.ceil(hx + reach)), Math.min(H - 1, Math.ceil(hy + 1.3 * sw))];
  const { gx, gy, mag } = gradients(g, W, H, box, true);
  // edge threshold: the strongest fifth of the box
  const ms = quantile(mag, W, box, 0.8);
  if (ms == null) return { ok: false, why: 'view' };
  const thr = Math.max(40, ms);
  // a small Hough: directions near square to the strings, lines through a disc round the hand
  const step = 1, nA = Math.round((2 * span) / step) + 1, R = Math.ceil(near) + 1, NR = 2 * R + 1, acc = new Float32Array(nA * NR);
  const cs = new Float32Array(nA), sn = new Float32Array(nA), sub = sw > 70 ? 2 : 1;
  for (let k = 0; k < nA; k++) { const a = (ref - span + k * step) * D2R; cs[k] = Math.cos(a); sn[k] = Math.sin(a); }   // direction (cos a, -sin a) in pixels
  // each edge votes only for the directions square to its own gradient (give or take 5 degrees)
  for (let y = box[1]; y < box[3]; y += sub) for (let x = box[0]; x < box[2]; x += sub) {
    const i = y * W + x, mm = mag[i]; if (mm < thr) continue;
    const dx = x - hx, dy = y - hy, wgt = Math.min(mm / thr, 3);
    // the line's picture angle is the gradient's turned by 90 degrees (pictures run y down, angles count up)
    let a = deg(Math.atan2(-gy[i], gx[i])) + 90; a = ((a - (ref - span)) % 180 + 180) % 180;   // degrees above the first direction tried
    const k0 = Math.round(a / step);
    for (let dk = -5; dk <= 5; dk++) {
      const k = k0 + dk; if (k < 0 || k >= nA) continue;
      const c = cs[k], s = sn[k], along = dx * c - dy * s;
      if (along < -back || along > reach) continue;
      const off = dx * s + dy * c;
      if (off < -R || off > R) continue;
      acc[k * NR + Math.round(off) + R] += wgt;
    }
  }
  // check the strongest few: walk along each, count support on the far side of the hand, and ask for a thin line
  const peaks = topCells(acc, nA, NR, 8, 8 / sub).map(([v, k, r]) => ({ v, k, r }));
  let best = null;
  for (const p of peaks) {
    const c = cs[p.k], s = sn[p.k], off = p.r - R, ox = hx + s * off, oy = hy + c * off;
    let on = 0, total = 0, run = 0, longest = 0, gap = 0, far = 0, thin = 0, tried = 0;
    for (let q = -back; q <= reach; q += 1) {
      const x = ox + c * q, y = oy - s * q; if (x < 2 || y < 2 || x > W - 3 || y > H - 3) { run = 0; continue; }
      total++; let hit = false, hi = -1;
      for (let e = -1.5; e <= 1.5 && !hit; e += 0.75) { const xx = Math.round(x + s * e), yy = Math.round(y + c * e), i = yy * W + xx; if (mag[i] > thr * 0.6 && Math.abs((gx[i] * c - gy[i] * s) / mag[i]) < 0.34) { hit = true; hi = i; } }
      if (hit) { on++; run++; gap = 0; longest = Math.max(longest, run); if (q > 0) far = Math.max(far, q);
        // thin: an edge of the other sign close by, across the line (the other side of the stick or the hair)
        if ((q | 0) % 3 === 0) { tried++; const pol = gx[hi] * s + gy[hi] * c;
          for (const sg of [-1, 1]) { let found = false; for (let e = 1.5; e <= Math.max(3, 0.06 * sw); e += 0.75) { const xx = Math.round(x + s * e * sg), yy = Math.round(y + c * e * sg); if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) break; const i = yy * W + xx; if (mag[i] > thr * 0.5 && (gx[i] * s + gy[i] * c) * pol < 0) { found = true; break; } } if (found) { thin++; break; } } } }
      else if (++gap > 4) run = 0;
    }
    const score = on / sw, thinR = tried ? thin / tried : 0;
    if (longest < 0.9 * sw || far < 1.3 * sw || thinR < 0.45) continue;
    if (!best || score + longest / sw > best.score + best.longest / sw) best = { p, c, s, ox, oy, score, longest, far, thin: thinR };
  }
  if (!best) return { ok: false, why: 'unseen' };
  // refine the direction with the edge points along it
  const pts = [];
  for (let q = -back; q <= best.far; q += 1) { const x0 = best.ox + best.c * q, y0 = best.oy - best.s * q;
    for (let e = -2; e <= 2; e += 0.5) { const xx = Math.round(x0 + best.s * e), yy = Math.round(y0 + best.c * e); if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue; const i = yy * W + xx; if (mag[i] > thr * 0.6 && Math.abs((gx[i] * best.c - gy[i] * best.s) / mag[i]) < 0.3) pts.push([xx, yy, Math.min(mag[i] / thr, 3)]); } }
  const fit = pts.length >= 12 ? robustLine(pts, 4) : null;
  let c = best.c, s = best.s;
  if (fit) { let fx = fit.ux, fy = fit.uy; if (fx < 0) { fx = -fx; fy = -fy; } if (fx * c - fy * s > Math.cos(3 * D2R)) { c = fx; s = -fy; } }
  const angle = deg(Math.atan2(s, c));       // + when the line rises to the picture's right
  const dev = wrap(angle - ref);
  let conf = Math.max(0, Math.min(1, Math.min(best.score / 1.6, best.longest / (1.4 * sw), best.thin / 0.6)));
  const line = [best.ox - best.c * back, best.oy + best.s * back, best.ox + c * best.far, best.oy - s * best.far];
  // with the cello found, the bow must cross its strings (between the bottom of the body and a little above it) and
  // reach past them: a straight edge that does not is something else (the chair, his trousers, the bow at rest)
  let cross = null;
  if (cello && cello.ok) {
    const A = cello.axis, den = c * -A.uy - -s * A.ux;
    if (Math.abs(den) > 1e-6) {
      const q = ((A.x - best.ox) * -A.uy - (A.y - best.oy) * -A.ux) / den, px = best.ox + c * q, py = best.oy - s * q;
      const tAx = (px - A.x) * A.ux + (py - A.y) * A.uy, tTop = (cello.top[0] - A.x) * A.ux + (cello.top[1] - A.y) * A.uy, tBot = (cello.bottom[0] - A.x) * A.ux + (cello.bottom[1] - A.y) * A.uy;
      cross = { q: q / sw, along: (tAx - tBot) / Math.max(1, tTop - tBot) };
      if (q < 0.1 * sw || q > best.far - 0.15 * sw || tAx < tBot || tAx > tTop + 0.3 * sw) conf = Math.min(conf, 0.3);
    }
  }
  return { ok: conf >= 0.6, why: conf >= 0.6 ? '' : 'unclear', angle, dev, line, conf, length: best.far / sw, cross };
}

/**
 * Seen from the side: how far the cello's back is from his chest (round 6, `away`). At a few heights across his chest
 * (from a quarter to three fifths of the way from his shoulders to his hips), the distance from his shoulder joint,
 * forwards (the way his nose points), to the first of the cello's varnish; the middle of those, in lengths of his back
 * (hips to shoulders). Null when the cello is not found in front of him.
 * @returns {{ok: boolean, gap?: number, rows?: number, why?: string}}
 */
export function sideGap(img, b) {
  if (!b || !(b.lHip.v >= 0.5 && b.rHip.v >= 0.5)) return { ok: false, why: 'hips' };
  const { data, width: W, height: H } = img, sm = b.shoulderMid, hm = { x: (b.lHip.x + b.rHip.x) / 2, y: (b.lHip.y + b.rHip.y) / 2 };
  const torso = Math.hypot(hm.x - sm.x, hm.y - sm.y); if (!(torso > 15)) return { ok: false, why: 'small' };
  const ear = b.lEar.v >= b.rEar.v ? b.lEar : b.rEar, facing = Math.sign(b.nose.x - ear.x) || 1;
  const ds = [];
  for (let k = 0; k <= 8; k++) {
    const f = 0.25 + (k / 8) * 0.35, y0 = Math.round(sm.y + (hm.y - sm.y) * f), x0 = sm.x + (hm.x - sm.x) * f;
    if (y0 < 0 || y0 >= H) continue;
    let run = 0;
    for (let d = 0; d <= 1.2 * torso; d += 1) {
      const x = Math.round(x0 + facing * d); if (x < 0 || x >= W) break;
      const i = (y0 * W + x) * 4, [h, s, v] = hsv(data[i], data[i + 1], data[i + 2]);
      if ((h <= 40 || h >= 345) && s >= 0.5 && v >= 0.15 && v <= 0.95) { if (++run >= 3) { ds.push((d - 2) / torso); break; } } else run = 0;
    }
  }
  if (ds.length < 5) return { ok: false, why: 'cello', rows: ds.length };
  ds.sort((p, q) => p - q);
  return { ok: true, gap: ds[ds.length >> 1], rows: ds.length };
}
