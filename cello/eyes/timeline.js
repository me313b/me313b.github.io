/* The eyes: the pose timeline of a take (pure, runs in Node). Numbers and one-letter codes only; never a picture.

   While a take is played the eyes add a sample at every look; at the end the timeline is put on a steady 10 a
   second grid on the sound's own clock: t in seconds from the tape's sample 0, which is the CSR2 sound's sample 0,
   so a moment in the pose lines up with the same moment in A3's analysis of the sound (firstBeat is on that clock
   too). Shape: docs/api/eyes.md section 5. */
import { bodyFrom, measures, LM } from './body.js';
import { viewOf, headForward, VIEW_CODE, MEASURABLE } from './view.js';
import { NEUTRAL } from './checks.js';
import { DRILLS, drillOf } from './drill.js';

export const TIMELINE_VERSION = 1;
/** Which version of the checks judged a timeline (in every summary), so an audit can tell. 6.1: live, the look the
    hand model sits out keeps the hand's frame from one look before (hands.js HandCarry), so `hand` can be told in a
    played take; the rules themselves are 6.0's. */
export const CHECKS_VERSION = 'eyes 6.1';
/** The version for a take filmed in a warm up hand drill (drill.js): its checks were judged from the pose alone, so its
    moments and the grown ups' taps on them are kept apart from a played take's. */
export const DRILL_VERSION = 'eyesdrill 6.1';
/** The landmarks kept, in this order (BlazePose names; his right arm is the bow arm). */
// (the first eleven are what the checks and the lines use; the rest are kept so a picture of him can be posed more
// naturally afterwards: which way each hand points, where his knees and feet are)
export const POINTS = Object.freeze(['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist', 'lHip', 'rHip',
  'lPinky', 'rPinky', 'lIndex', 'rIndex', 'lKnee', 'rKnee', 'lAnkle', 'rAnkle']);
/** The checks in a timeline: posture (tall, cello, straight, bowarm, elbow, level, feet) and the bow arm's path. */
export const CHECKS = Object.freeze(['tall', 'cello', 'straight', 'bowarm', 'elbow', 'level', 'feet', 'away', 'look', 'home', 'hand', 'path']);
const SURE = { high: 0.9, medium: 0.7, low: 0.5 };
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const r0 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x));

/**
 * Collects a take's looks and makes its timeline.
 *   const tl = new Timeline({cam: {w, h}, crop: {w: 256, h: 320}});
 *   tl.add({t, lm, box, verdicts, bow, cello, sounding});   // every look; t on the tape's clock (seconds)
 *   const json = tl.toJSON({takeId, from, to});
 */
export class Timeline {
  constructor({ cam = { w: 640, h: 360 }, crop = { w: 256, h: 320 }, hz = 10, camera = 'front', drill = null } = {}) {
    this.cam = cam; this.crop = crop; this.hz = hz; this.looks = []; this.camera = camera; this.drill = drillOf(drill);
  }
  /**
   * @param {{t: number, lm: number[][]|null, box?: {x, y, w, h}, verdicts?: object, bow?: number|null, cello?: number|null,
   *          sounding?: boolean|null, tSure?: number}} s one look: landmarks as the model gives them (0..1 of the camera
   *   picture), the crop in camera pixels, this look's verdicts (checks.verdicts), the bow's and the cello's angles
   */
  add(s) { if (s && Number.isFinite(s.t)) this.looks.push(s); }
  get size() { return this.looks.length; }

  /**
   * The timeline, on a 10 a second grid from `from` to `to` (tape seconds; default the first and last look).
   * @returns {object} docs/api/eyes.md section 5
   */
  toJSON({ takeId = null, from, to, clockSd = null, fine = false } = {}) {
    const L = this.looks.slice().sort((a, b) => a.t - b.t), hz = this.hz, step = 1 / hz;
    const t0 = from != null ? from : L.length ? L[0].t : 0, t1 = to != null ? to : L.length ? L[L.length - 1].t : t0;
    const n = Math.max(0, Math.floor((t1 - t0) * hz + 1e-6) + 1), { w: CW, h: CH } = this.cam;
    const out = {
      v: TIMELINE_VERSION, kind: 'pose', takeId, camera: this.camera, clock: 'tape', hz, t0: Math.round(t0 * 1000) / 1000, n,
      clockSd, cam: { w: CW, h: CH }, crop: { w: this.crop.w, h: this.crop.h }, points: POINTS.slice(),
      pts: [], vis: [], box: [], view: '', sound: '',
      m: { headUp: [], fwd: [], rUpper: [], rFore: [], lUpper: [], lFore: [], bow: [], cello: [], tilt: [], headTilt: [], neck: [], noseEar: [], sway: [], feetGap: [], yaw: [], lHandUp: [], gap: [], round: [], flat: [], hy: [], hp: [], gy: [], gp: [] },
      checks: {}, summary: null,
    };
    for (const k of CHECKS) out.checks[k] = '';
    // a take filmed in a warm up drill (told at take(), or by hear() while it ran) says which
    const drill = this.drill || drillOf((L.find((x) => x.drill) || {}).drill);
    if (drill) out.drill = drill;
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * step;
      while (j + 1 < L.length && Math.abs(L[j + 1].t - t) <= Math.abs(L[j].t - t)) j++;
      const s = L[j] && Math.abs(L[j].t - t) <= step * 1.25 ? L[j] : null;
      const lm = s && s.lm, b = lm ? bodyFrom(lm, CW, CH) : null, vw = s ? viewOf(b) : { view: 'nobody', can: {} };
      const box = s && s.box ? s.box : { x: 0, y: 0, w: CW, h: CH };
      out.box.push(s ? [r0((box.x / CW) * 1000), r0((box.y / CH) * 1000), r0((box.w / CW) * 1000), r0((box.h / CH) * 1000)] : null);
      out.view += s ? VIEW_CODE[vw.view] : '?';   // '?': no look near this moment (the eyes were busy), which is not 'nobody'
      out.sound += !s || s.sounding == null ? '?' : s.sounding ? 's' : 'q';
      if (b) {
        const p = []; let v = '';
        for (const name of POINTS) { const q = lm[LM[name]] || [NaN, NaN, 0, 0]; p.push(r0(((q[0] * CW - box.x) / box.w) * 1000), r0(((q[1] * CH - box.y) / box.h) * 1000)); v += String(Math.max(0, Math.min(9, Math.round((q[3] == null ? 1 : q[3]) * 9)))); }
        out.pts.push(p); out.vis.push(v);
      } else { out.pts.push(null); out.vis.push(null); }
      const m = b && vw.view !== 'nobody' && vw.view !== 'head' ? measures(b) : null, fwd = b && vw.view === 'side' ? headForward(b) : null;
      out.m.headUp.push(m && vw.can.tall && vw.view !== 'side' ? r0(m.headUp * 100) : null);
      out.m.fwd.push(r0(fwd));
      out.m.rUpper.push(m && vw.can.bowarm ? r0(m.rUpper) : null); out.m.rFore.push(m && vw.can.bowarm ? r0(m.rFore) : null);
      out.m.lUpper.push(m && vw.can.elbow ? r0(m.lUpper) : null); out.m.lFore.push(m && vw.can.elbow ? r0(m.lFore) : null);
      out.m.bow.push(s && vw.can.straight && s.bow != null ? r1(s.bow) : null); out.m.cello.push(s && vw.can.cello && s.cello != null ? r1(s.cello) : null);
      const front = vw.view === 'front' || vw.view === 'partly';
      out.m.tilt.push(m && vw.can.level ? r1(m.shoulderTilt) : null); out.m.headTilt.push(m && front ? r0(m.headTilt) : null);
      out.m.neck.push(m && front ? r0(m.neck * 100) : null); out.m.noseEar.push(m && front ? r0(m.noseEar * 100) : null);
      // the shoulders' middle across the camera picture, in units of three quarters of his back's length (about a
      // shoulder width from the front, and still a sound size from the side), ×100; made relative to the take below
      const torso = b ? Math.hypot((b.lHip.x + b.rHip.x) / 2 - b.shoulderMid.x, (b.lHip.y + b.rHip.y) / 2 - b.shoulderMid.y) : 0;
      out.m.sway.push(m && torso > 0 && b.lHip.v >= 0.5 && b.rHip.v >= 0.5 ? r0((b.shoulderMid.x / (0.75 * torso)) * 100) : null);
      out.m.feetGap.push(m && vw.can.feet && m.feetGap != null ? r0(m.feetGap * 100) : null);
      out.m.yaw.push(m && vw.can.look ? r0(m.yaw * 100) : null); out.m.lHandUp.push(m && vw.can.home ? r0(m.lHandUp * 100) : null);
      out.m.gap.push(s && vw.can.away && typeof s.gap === 'number' ? r0(s.gap * 100) : null);
      out.m.round.push(s && vw.can.hand && s.hand && typeof s.hand.round === 'number' ? r0(s.hand.round) : null); out.m.flat.push(s && vw.can.hand && s.hand && typeof s.hand.flat === 'number' ? r0(s.hand.flat) : null);
      // round 7: the head's turn and tip and, with the eyes in it, where he looks (degrees; + his left, + down)
      // (round 8, the finer grid only: which look of his head this sample is, so a head read between two looks of his
      // body counts as a look of its own)
      if (fine) (out.m.hk = out.m.hk || []).push(s ? j % 100 : null);
      for (const k of ['hy', 'hp', 'gy', 'gp']) out.m[k].push(s && s.head && Number.isFinite(s.head[k]) ? r0(s.head[k]) : null);
      for (const k of CHECKS) {
        if (k === 'path') { out.checks.path += vw.can.path ? (s && s.sounding !== false ? 'u' : '-') : '-'; continue; }   // filled in below from the whole take
        const ver = s && s.verdicts && s.verdicts[k];
        out.checks[k] += !vw.can[k] ? '-' : !ver ? 'u' : ver.state === 'ok' ? 'o' : ver.state === 'fix' ? 'f' : NEUTRAL.has(ver.why) ? '-' : 'u';
      }
    }
    pathCheck(out);
    relSway(out);
    out.summary = summarise(out);
    out.summary.moves = moves(out);
    return out;
  }
}

// the bow arm's path through the take: does the bow elbow sink as the take goes on? (the first and the last third of
// the bowing, compared; told only for a clear drop, 15 degrees or more, to under 35 degrees out from his side)
function pathCheck(out) {
  const idx = []; for (let i = 0; i < out.n; i++) if (out.m.rUpper[i] != null && out.sound[i] !== 'q') idx.push(i);
  let codes = out.checks.path.split('').map((c) => (c === 'u' ? 'u' : '-'));
  if (idx.length >= 30) {
    const third = Math.floor(idx.length / 3), med = (a) => { const c = a.slice().sort((x, y) => x - y); return c[c.length >> 1]; };
    const first = med(idx.slice(0, third).map((i) => out.m.rUpper[i])), last = med(idx.slice(-third).map((i) => out.m.rUpper[i]));
    const drop = first - last;
    out.pathDrop = { first, last, drop };
    for (const i of idx) codes[i] = 'o';
    if (drop >= 15 && last < 35) {
      // from where the sinking arm first stays under (first - drop / 2) to the end
      const line = first - drop / 2; let k = idx.length - 1;
      while (k > 0 && out.m.rUpper[idx[k - 1]] < line + 3) k--;
      for (let q = k; q < idx.length; q++) codes[idx[q]] = 'f';
    } else if (drop >= 8) for (const i of idx.slice(-third)) codes[i] = 'u';
  }
  out.checks.path = codes.join('');
}

// per check: how long it could be judged, how much of that was right, and the moments to tell (runs of 'f' that
// last), each with how sure; per view, how long the camera saw him so
function summarise(out) {
  const secs = (c) => Math.round((c / out.hz) * 10) / 10, sum = { version: out.drill ? DRILL_VERSION : CHECKS_VERSION, camera: out.camera || 'front', seen: {}, checks: [] };
  if (out.drill) { sum.drill = out.drill; sum.focus = DRILLS[out.drill].checks.slice(); }   // (the checks the drill is about)
  for (const [name, code] of Object.entries(VIEW_CODE)) sum.seen[name] = secs(out.view.split('').filter((c) => c === code).length);
  sum.unlooked = secs(out.view.split('').filter((c) => c === '?').length);   // moments with no look (the eyes were busy)
  const HOLDS = { tall: 5, cello: 4, straight: 2, bowarm: 3, elbow: 4, level: 5, feet: 5, away: 4, look: 3, home: 3, hand: 3, path: 3 };
  for (const k of CHECKS) {
    const c = out.checks[k], judged = c.split('').filter((x) => x === 'o' || x === 'f').length, ok = c.split('').filter((x) => x === 'o').length;
    const moments = [], hold = HOLDS[k] * out.hz;
    for (let i = 0; i < c.length;) {
      if (c[i] !== 'f') { i++; continue; }
      // a moment runs on through rests and open strings ('-', not judged) and a little unsure; an 'ok', over 4 s with
      // nothing to judge, or too much unsure ends it
      let j = i, f = 0, u = 0, dash = 0, end = i;
      while (j < c.length && c[j] !== 'o') {
        // (a long open string or a rest has nothing to judge: up to 4 s of it)
        if (c[j] === '-') { if (++dash > 4 * out.hz) break; } else { dash = 0; if (c[j] === 'f') { f++; end = j + 1; } else if (++u > (f + u) * 0.25 + 2) break; }
        j++;
      }
      j = Math.max(end, i + 1);
      if (f >= hold) {
        // how sure: the view's best, the share of fix in the run, how clearly the points were seen
        const views = {}; for (let q = i; q < j; q++) views[out.view[q]] = (views[out.view[q]] || 0) + 1;
        const vName = Object.keys(VIEW_CODE).find((v) => VIEW_CODE[v] === Object.entries(views).sort((a, b) => b[1] - a[1])[0][0]);
        const best = SURE[(MEASURABLE[vName] || {})[k]] || 0.5, visAvg = meanVis(out, i, j);
        moments.push({ from: Math.round((out.t0 + i / out.hz) * 100) / 100, to: Math.round((out.t0 + (j - 1) / out.hz) * 100) / 100, sure: Math.round(best * (f / (f + u)) * visAvg * 100) / 100, view: vName });
      }
      i = j;
    }
    sum.checks.push({ key: k, judged: secs(judged), ok: judged ? Math.round((ok / judged) * 100) / 100 : null, moments });
  }
  return sum;
}
function meanVis(out, i, j) {
  let s = 0, n = 0; for (let q = i; q < j; q++) { const v = out.vis[q]; if (!v) continue; for (const d of v) { s += +d / 9; n++; } }
  return n ? Math.min(1, s / n + 0.05) : 0.5;
}

// sway as his shoulders' distance from their own middle place in this take (so it does not depend on where he sits)
function relSway(out) {
  const v = out.m.sway.filter((x) => x != null); if (!v.length) return;
  const mid = v.slice().sort((a, b) => a - b)[v.length >> 1];
  out.m.sway = out.m.sway.map((x) => (x == null ? null : x - mid));
}

/**
 * Movement through the take, each from the first and the last third of the samples where it was measured:
 *   slump    the head sinking over the take (headUp, front; fwd, side): told when it falls by 25 or more to under 30
 *   height   the bow arm's height (rUpper: the elbow out from his side): told when it falls by 15 degrees or more
 *   elbow    the left elbow (lUpper) sinking over the take
 *   tension  the neck shortening (shoulders creeping up) while the head does not tip forward; sure only 'low'
 *   rock     rocking: how far his shoulders sway from side to side (spread, ×100 of three quarters of his back's length,
 *            about a shoulder width) and how often (swings a second)
 * Each: {first, last, change, flagged, sure, views, n}. Nothing here is a fix said to him: A6 decides with `sure`.
 */
function moves(out) {
  const res = {}, idx = (arr) => arr.map((x, i) => (x == null ? -1 : i)).filter((i) => i >= 0), med = (a) => { const c = a.slice().sort((x, y) => x - y); return c[c.length >> 1]; };
  const views = (I) => [...new Set(I.map((i) => out.view[i]))].join('');
  const trend = (key, arr, opt) => {
    const I = idx(arr); if (I.length < 30) { res[key] = { n: I.length, flagged: false, sure: null }; return; }
    const third = Math.floor(I.length / 3), first = med(I.slice(0, third).map((i) => arr[i])), last = med(I.slice(-third).map((i) => arr[i])), change = last - first;
    res[key] = { first, last, change, flagged: opt.flag(first, last, change), sure: opt.sure, views: views(I), n: I.length, from: Math.round((out.t0 + I[0] / out.hz) * 10) / 10, to: Math.round((out.t0 + I[I.length - 1] / out.hz) * 10) / 10 };
  };
  const sideOnly = out.view.split('').filter((c) => c === 's').length > out.n / 2;
  if (sideOnly) trend('slump', out.m.fwd, { flag: (f, l, c) => c >= 15 && l > 25, sure: 'medium' });
  else trend('slump', out.m.headUp, { flag: (f, l, c) => c <= -25 && l < 30, sure: 'high' });
  trend('height', out.m.rUpper, { flag: (f, l, c) => c <= -15 && l < 35, sure: 'medium' });
  trend('elbow', out.m.lUpper, { flag: (f, l, c) => c <= -15 && l < 10, sure: 'low' });
  trend('tension', out.m.neck, { flag: (f, l, c) => c <= -0.25 * f, sure: 'low' });
  if (res.tension && res.tension.flagged) {   // a head tipping forward shortens the neck too: that is slumping, not tension
    const ne = out.m.noseEar, I = idx(ne), third = Math.floor(I.length / 3);
    if (I.length >= 30 && Math.abs(med(I.slice(-third).map((i) => ne[i])) - med(I.slice(0, third).map((i) => ne[i]))) > 15) res.tension.flagged = false;
  }
  const sw = idx(out.m.sway);
  if (sw.length >= 30) {
    const v = sw.map((i) => out.m.sway[i]), mean = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
    let cross = 0; for (let k = 1; k < v.length; k++) if ((v[k - 1] - mean) * (v[k] - mean) < 0) cross++;
    const secs = (sw[sw.length - 1] - sw[0]) / out.hz;
    res.rock = { spread: Math.round(sd), perSecond: secs > 0 ? Math.round((cross / 2 / secs) * 100) / 100 : null, flagged: sd >= 15 && cross / 2 / Math.max(1, secs) >= 0.3, sure: 'low', views: views(sw), n: sw.length };
  } else res.rock = { n: sw.length, flagged: false, sure: null };
  return res;
}
