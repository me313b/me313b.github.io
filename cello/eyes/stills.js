/* The eyes: snapshots instead of video (round 6). After a take, the moments worth one still each, from the pose
   timeline: a fault that lasted (a moment in summary.checks) or something done well for a good while, each with the
   time to take the still from the take's own clip and the place to circle on it. Pure; numbers only. The still itself
   is cut from the clip on the laptop (clip.js frameAt, or the bridge's decodeVideo); nothing is stored or sent.

   Places are in the clip's picture (the crop round him), 0 to 1000 across and down, the same as the timeline's points.
   A9's snapshot draws the pencil circle round `region.box` (or a tick beside it for something good). */
import { HOLD } from './checks.js';

/** The body points each check is about, and how much room round them the circle needs (in shoulder widths). */
const PLACE = Object.freeze({
  tall: { front: ['nose', 'lShoulder', 'rShoulder'], side: ['lEar', 'rEar', 'lShoulder', 'rShoulder', 'lHip', 'rHip'], pad: 0.25 },
  level: { front: ['lShoulder', 'rShoulder'], pad: 0.25 },
  cello: { front: ['lEar', 'lShoulder'], pad: 0.45 },           // where the C peg should be: by his left ear
  away: { side: ['lShoulder', 'rShoulder', 'lHip', 'rHip'], pad: 0.3, forward: 0.8 },   // his chest and the gap in front of it
  look: { front: ['nose', 'lEar', 'rEar'], pad: 0.3 },
  home: { front: ['lWrist'], pad: 0.4 },
  hand: { front: ['lWrist'], pad: 0.4 },
  elbow: { front: ['lElbow'], pad: 0.25 },
  bowarm: { front: ['rElbow', 'rWrist'], pad: 0.25 },
  straight: { front: ['rWrist'], pad: 0.6 },
  path: { front: ['rElbow'], pad: 0.3 },
});
/** What a snapshot may show him at all: posture and the left hand (the bow, the feet and the path are for the grown ups). */
export const SNAP_CHECKS = Object.freeze(['tall', 'cello', 'away', 'look', 'home', 'hand']);

/**
 * The place to circle for a check at sample i of a timeline: {points, box: [x, y, w, h], centre: [x, y], r} (0..1000
 * of the clip's picture), or null when those points were not seen then.
 */
export function regionAt(pose, check, i) {
  const p = pose.pts && pose.pts[i], vis = pose.vis && pose.vis[i], place = PLACE[check];
  if (!p || !vis || !place) return null;
  const side = pose.view && pose.view[i] === 's', names = (side ? place.side : place.front) || place.front || place.side;
  if (!names) return null;
  const at = (name) => { const k = pose.points.indexOf(name); return k >= 0 && +vis[k] >= 5 ? [p[2 * k], p[2 * k + 1]] : null; };
  const pts = names.map(at).filter(Boolean); if (!pts.length) return null;
  const ls = at('lShoulder'), rs = at('rShoulder'), lh = at('lHip'), rh = at('rHip');
  // a body length to size the circle by: the shoulders' width from the front, the back's length from the side
  const unit = side && ls && lh ? Math.hypot(ls[0] - lh[0], ls[1] - lh[1]) * 0.75 : ls && rs ? Math.hypot(ls[0] - rs[0], ls[1] - rs[1]) : 200;
  let x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0])), y0 = Math.min(...pts.map((q) => q[1])), y1 = Math.max(...pts.map((q) => q[1]));
  const pad = place.pad * unit; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  if (place.forward && side) {   // the gap is in front of his chest, the way his nose points
    const nose = at('nose'), ear = at('lEar') || at('rEar'), facing = nose && ear ? Math.sign(nose[0] - ear[0]) || 1 : 1;
    if (facing > 0) x1 += place.forward * unit; else x0 -= place.forward * unit;
  }
  const c = (v) => Math.round(Math.max(0, Math.min(1000, v)));
  x0 = c(x0); x1 = c(x1); y0 = c(y0); y1 = c(y1);
  return { points: names.filter((n) => at(n)), box: [x0, y0, x1 - x0, y1 - y0], centre: [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)], r: Math.round(Math.max(x1 - x0, y1 - y0) / 2) };
}

/**
 * The moments worth a snapshot in one take's timeline: each fault that lasted (from summary.checks' moments, the
 * look where its measure was worst) and, for praise, a check right for a good while with no fault. Sorted by how sure,
 * at most `max`.
 * @param {object} pose the timeline (timeline.js), with `camera` ('front' or 'side')
 * @param {{max?: number, checks?: string[], praise?: boolean}} [o]
 * @returns {{check, kind: 'fix'|'good', t, i, sure, view, camera, why, region}[]}
 */
export function snapshots(pose, o = {}) {
  const max = o.max || 3, want = o.checks || SNAP_CHECKS, out = [];
  if (!pose || !pose.summary) return out;
  const idxOf = (t) => Math.max(0, Math.min(pose.n - 1, Math.round((t - pose.t0) * pose.hz)));
  for (const c of pose.summary.checks) {
    if (!want.includes(c.key)) continue;
    for (const m of c.moments) {
      // the middle of the run, moved to a sample where the place can be seen
      const a = idxOf(m.from), z = idxOf(m.to); let best = null;
      for (let i = Math.round((a + z) / 2), d = 0; d <= z - a; d++) { for (const j of [i + d, i - d]) { if (j < a || j > z || best != null) continue; if (pose.checks[c.key][j] === 'f' && regionAt(pose, c.key, j)) best = j; } if (best != null) break; }
      if (best == null) continue;
      out.push({ check: c.key, kind: 'fix', t: Math.round((pose.t0 + best / pose.hz) * 100) / 100, i: best, sure: m.sure, view: m.view, camera: pose.camera || 'front', why: whyAt(pose, c.key, best), region: regionAt(pose, c.key, best) });
    }
    // praise: right for at least twice its hold, no moment of fault, judged for 3 s or more
    if (o.praise !== false && !c.moments.length && c.judged >= 3 && c.ok != null && c.ok >= 0.9) {
      const code = pose.checks[c.key], hold = (HOLD[c.key] || 3) * pose.hz; let run = 0, at = null;
      for (let j = 0; j < code.length; j++) { if (code[j] === 'o') { run++; if (run >= 2 * hold && at == null) at = j - hold; } else if (code[j] !== '-') run = 0; }
      if (at != null && regionAt(pose, c.key, at)) out.push({ check: c.key, kind: 'good', t: Math.round((pose.t0 + at / pose.hz) * 100) / 100, i: at, sure: Math.round(c.ok * 0.9 * 100) / 100, view: viewName(pose.view[at]), camera: pose.camera || 'front', why: '', region: regionAt(pose, c.key, at) });
    }
  }
  // faults first, then the surest
  out.sort((x, y) => (x.kind === y.kind ? y.sure - x.sure : x.kind === 'fix' ? -1 : 1));
  return out.slice(0, max);
}
const VIEWS = { f: 'front', a: 'angled', s: 'side', p: 'partly', h: 'head', n: 'nobody', '?': '' };
const viewName = (c) => VIEWS[c] || '';
function whyAt(pose, key, i) {
  const m = pose.m || {}, v = (k) => (m[k] ? m[k][i] : null);
  return { tall: pose.view[i] === 's' ? 'head forward ' + v('fwd') + ' degrees' : 'head up ' + v('headUp'), away: 'gap ' + v('gap'), look: 'turn ' + v('yaw'), home: 'hand height ' + v('lHandUp'), hand: 'round ' + v('round') + ', flat ' + v('flat'), cello: 'lean ' + v('cello') }[key] || '';
}
