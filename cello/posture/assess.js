/* The posture assessment (pure: numbers in, numbers out, runs in Node, in the practice room and in Cello Star).

   The eyes (eyes/timeline.js) give what the cameras measured ten times a second, on the sound's own clock. The listening
   gives when each note of the tune sounded. This puts the two together and answers, for one go:
     · how long he stayed in his playing position, and each time he left it: when, on which note, how, and what else was
       happening at that moment (a reason is only ever a "maybe": it is what came together, not what he was thinking)
     · every time his head or eyes went to his left hand, for which notes, and for which notes they did not
     · every time his left hand left its place on the neck, open strings included
     · whether each of these grew as the go went on.

   Lanes, one letter a sample:
     seat   o tall   k sinking   f slumped or bent forward   u not clear
     cello  o close  f pushed away                           u
     hand   o at its place   c slipped along the neck   d down, off the neck   a off the neck, elsewhere   u
     level  o shoulders level   f one shoulder up            u
     head   m ahead (the music)   h at his left hand   b down at the bow or strings   w away from everything   u
     bow    o the bow arm open   f tucked or under           u
   Position ("all") is seat, cello, hand and level together: f out of it in any of them; o in it, which needs both his
   seat and his left hand seen (the cello's and the shoulders' lanes may be unseen); u otherwise.

   How it stays honest (round 8, set on a bench of scripted goes through the real eyes code, see the report):
     · a limit is two limits: one to begin a moment and a gentler one to end it, so a number resting on the line does
       not make three moments of one, and a slump that eases a little is still the same slump
     · a moment must be seen in several separate looks of the camera, not only for long enough: the timeline repeats a
       look to fill its grid, so one wrong look could else fill a quarter of a second
     · a look at his hand is a turn of the head to his left, with the eyes going with it or further (the hand is beside
       his head); a head turned while the eyes stay on the music is not one, and the eyes alone are never enough
     · what the camera did not see is "u" and is never guessed; a moment may run on through up to a second and a half
       of it when it is the same before and after
     · every moment and every look has `sure`, 0 to 1: how clearly it was seen. It orders them; it is not a chance. */

export const ALGO = 'posture 2';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sorted = (a) => a.filter(fin).slice().sort((x, y) => x - y);
export const quant = (a, q) => { const s = sorted(a); if (!s.length) return null; const i = (s.length - 1) * q, k = Math.floor(i); return s[k] + (s[Math.min(s.length - 1, k + 1)] - s[k]) * (i - k); };
const med = (a) => quant(a, 0.5);
const deg = (r) => (r * 180) / Math.PI;

/** The limits, in one place. Lengths are in his own shoulder widths, angles in degrees. `…Stay`: the gentler limit that ends a moment. */
export const LIMITS = Object.freeze({
  seat: { sink: 0.12, slump: 0.22, stay: 0.16, sideSink: 10, sideSlump: 18, sideStay: 13, sideAbs: 38, backSlump: 14 },
  // the left hand from its place: `slip` down the neck; gone when `far` from it any way, or `off` it and not mostly
  // downwards (down the neck is a slip until it is far); `down`: gone downwards
  hand: { slip: 0.32, slipStay: 0.24, off: 0.55, offStay: 0.42, far: 0.75, farStay: 0.6, along: 0.6, down: 0.42 },
  // the head's turn to his left and the gaze's (head and eyes), from where he looks at the music; `small` with `far`: a
  // smaller turn of the head counts when the eyes go far; `rough`: the nose and ears alone, without the face reader
  look: { turn: 15, gaze: 24, small: 10, far: 30, stayTurn: 8, stayGaze: 15, rough: 30, roughStay: 20, down: 20, downHead: 12, side: 22, up: 20, centre: 12 },
  cello: { ok: 0.32, away: 0.45, over: 0.14, stay: 0.05 },
  hold: { lookFast: 0.15, seat: 1, cello: 1, level: 1.5, hand: 0.5, slip: 1.5, look: 0.25, lookElse: 0.4, bow: 1.5 },   // seconds before something counts
  looks: { head: 2, other: 3, headFast: 3, otherFast: 5 },                                                          // and separate looks of the camera
  gapLook: 0.55,                                                                         // (fast reading: two pieces of a look at his hand this close are one look)
  rest: [0.15, 0.62],                                                                    // a hand held on the cello's shoulder: this far down his body (0 shoulders, 1 hips)
  gap: 0.35,                                                                             // a break shorter than this does not end it
  unseen: 1.5,                                                                           // nor does this long with nothing seen
  short: 6,                                                                              // a go shorter than this is not judged
});

/** Is this a timeline we can read? */
export const isPose = (p) => !!p && typeof p === 'object' && p.kind === 'pose' && fin(p.t0) && fin(p.hz) && p.hz > 0 && Array.isArray(p.pts) && Array.isArray(p.points) && p.pts.length > 0;

/** Each sample's body in camera pixels, and what this file measures from it itself. */
export function bodyOf(p, i) {
  const raw = p.pts[i], box = arr(p.box)[i]; if (!Array.isArray(raw) || !Array.isArray(box)) return null;
  const CW = (p.cam && p.cam.w) || 640, CH = (p.cam && p.cam.h) || 360, vis = String(arr(p.vis)[i] || '');
  const q = {};
  p.points.forEach((name, k) => { const x = raw[2 * k], y = raw[2 * k + 1]; if (fin(x) && fin(y)) q[name] = { x: (box[0] / 1000) * CW + (x / 1000) * (box[2] / 1000) * CW, y: (box[1] / 1000) * CH + (y / 1000) * (box[3] / 1000) * CH, v: Number(vis[k] || 0) }; });
  const L = q.lShoulder, R = q.rShoulder; if (!L || !R) return null;
  const sm = { x: (L.x + R.x) / 2, y: (L.y + R.y) / 2 }, sw = Math.hypot(L.x - R.x, L.y - R.y) || 1, ang = Math.atan2(L.y - R.y, L.x - R.x);
  // a point's place from the middle of his shoulders: up and out to his left, along the PICTURE's own up and across (the
  // laptop stands level). Not along the line of his shoulders: when one shoulder goes up, or tips with the bow, that
  // line turns, and a hand that had not moved would seem to
  const place = (pt) => ({ up: (sm.y - pt.y) / sw, out: (pt.x - sm.x) / sw });
  const o = { q, sw, sm, shV: Math.min(L.v, R.v), tilt: deg(ang) };
  if (q.lEar && q.rEar && Math.max(q.lEar.v, q.rEar.v) >= 5) {
    const em = { x: (q.lEar.x + q.rEar.x) / 2, y: (q.lEar.y + q.rEar.y) / 2 }, ex = q.lEar.x - q.rEar.x, ey = q.lEar.y - q.rEar.y, ears = Math.hypot(ex, ey);
    o.ear = place(em).up;
    // the head's turn and tip without the face reader: the nose along the line of his ears (+ to his left) and below it,
    // in head widths (along his ears, not his shoulders, so a raised shoulder or a nod is not read as a turn)
    if (q.nose && q.nose.v >= 5 && Math.min(q.lEar.v, q.rEar.v) >= 4 && ears > 0.12 * sw) { o.ryaw = ((q.nose.x - em.x) * ex + (q.nose.y - em.y) * ey) / (ears * ears); o.rtip = (-(q.nose.x - em.x) * ey + (q.nose.y - em.y) * ex) / (ears * ears); }
  }
  if (q.lWrist) { o.wrist = place(q.lWrist); o.wristV = q.lWrist.v; o.wristOut = q.lWrist.y > CH * 0.995; }
  if (q.lElbow) { o.elbowV = q.lElbow.v; o.elbow = place(q.lElbow); }
  // from the side: his back's lean and the head's place over it
  const lh = q.lHip, rh = q.rHip;
  if (lh && rh && Math.min(lh.v, rh.v) >= 4 && q.nose) {
    const hm = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 }, e = q.lEar && (!q.rEar || q.lEar.v >= q.rEar.v) ? q.lEar : q.rEar;
    if (e) { const face = Math.sign(q.nose.x - e.x) || 1; o.back = deg(Math.atan2((sm.x - hm.x) * face, hm.y - sm.y)); o.fwd = deg(Math.atan2((e.x - sm.x) * face, sm.y - e.y)) - o.back; const torso = Math.hypot(sm.x - hm.x, sm.y - hm.y) || 1; o.sideHand = q.lWrist ? { up: (sm.y - q.lWrist.y) / torso, out: ((q.lWrist.x - sm.x) * face) / torso } : null; }
  }
  return o;
}

/**
 * Runs of the letters in `want` (a string of letters) lasting `hold` seconds or more; breaks shorter than `gap` join.
 * @param {{fresh?: boolean[], looks?: number, unseen?: number, strong?: number[]}} [o] fresh: which samples are a new look
 *   of the camera (a run then needs `looks` of them); unseen: a break of this many seconds of 'u' joins too; strong: 2
 *   where a sample is past the limit that begins a moment (two separate looks must be)
 */
export function runs(lane, want, hz, hold, gap = LIMITS.gap, o = {}) {
  const out = [], G = Math.floor(gap * hz + 1e-6), U = Math.floor((o.unseen || 0) * hz + 1e-6), need = Math.max(1, Math.round(hold * hz - 1e-6)), fresh = o.fresh || null, looks = fresh ? o.looks || 1 : 0;
  for (let i = 0; i < lane.length;) {
    if (!want.includes(lane[i])) { i++; continue; }
    let j = i, end = i + 1, n = 0, k = 0;
    for (; j < lane.length; j++) {
      if (want.includes(lane[j])) { end = j + 1; n++; if (fresh && fresh[j]) k++; continue; }
      // a break: short, or longer with nothing seen in it
      let q = j, allU = true; while (q < lane.length && !want.includes(lane[q])) { if (lane[q] !== 'u') allU = false; q++; }
      if (q >= lane.length || !(q - j <= G || (allU && q - j <= U))) break;
      j = q - 1;
    }
    let strong = 0, peak = 0; if (o.strong) for (let q = i; q < end; q++) if (fresh[q] && o.strong[q] === 2 && want.includes(lane[q])) { strong++; if (o.peak && o.peak[q] > peak) peak = o.peak[q]; }
    // (two looks past the limit; or one well past it among three looks in all)
    if (n >= need && end - i >= need && k >= looks && (!o.strong || strong >= Math.min(2, looks) || (strong >= 1 && peak >= 1.4 && k >= 3))) out.push({ i, j: end, n, looks: fresh ? k : n });
    i = Math.max(end, i + 1);
  }
  return out;
}
/** A lane without its flickers: a letter that stands alone for under `min` samples takes its neighbours' letter. */
export function steady(lane, min = 2) {
  const a = lane.split('');
  for (let i = 0; i < a.length;) { let j = i; while (j < a.length && a[j] === a[i]) j++; if (j - i < min && i > 0 && j < a.length && a[i - 1] === a[j]) for (let k = i; k < j; k++) a[k] = a[i - 1]; i = j; }
  return a.join('');
}
/** Two limits as one: where `lv` is 2 it holds; it holds on through the 1s that touch it, both ways. */
function holds(lv) {
  const n = lv.length, on = new Array(n).fill(false);
  for (let i = 0; i < n; i++) if (lv[i] === 2) on[i] = true;
  for (let i = 1; i < n; i++) if (!on[i] && lv[i] === 1 && on[i - 1]) on[i] = true;
  for (let i = n - 2; i >= 0; i--) if (!on[i] && lv[i] === 1 && on[i + 1]) on[i] = true;
  return on;
}
/** Which samples are a new look of the camera (the timeline repeats a look to fill its grid). */
function freshOf(p) {
  const f = [], n = p.pts.length; let last = null;
  for (let i = 0; i < n; i++) { const x = p.pts[i]; if (!Array.isArray(x)) { f.push(false); last = null; continue; } const key = x.join(','); f.push(key !== last); last = key; }
  return f;
}

/* ---- where he looks ---- */
// the head's turn and tip in degrees (+ to his left, + down): from the face reader when it saw his face, with how far
// the eyes are turned in the head when they could be read; else from the nose and ears, which is rougher
function gazeAt(p, i, b) {
  const m = p.m || {}, at = (k) => (Array.isArray(m[k]) && fin(m[k][i]) ? m[k][i] : null);
  const gy = at('gy'), gp = at('gp'), hy = at('hy'), hp = at('hp');
  // (the nose stands about 0.7 of a head's width in front of the line of the ears)
  const ry = b && fin(b.ryaw) && fin(b.rtip) ? deg(Math.atan(b.ryaw / 0.7)) : null, rt = ry != null ? deg(Math.atan(b.rtip / 0.7)) : null;
  if (hy != null && hp != null) return { yaw: hy, tip: hp, ey: gy != null ? gy - hy : null, ep: gp != null ? gp - hp : null, face: true, ry, rt };
  return ry != null ? { yaw: ry, tip: rt, ey: null, ep: null, face: false, ry, rt } : null;
}
// where he looks when he looks at the music, for one kind of reading (the face reader's, or the rough one): the middle
// of the go. The music is on the laptop, where the camera is, so that middle is near "facing the camera": it is kept
// within a few degrees of it, and so stays put even in a go where he looked at his hand more than half the time.
function aheadOf(list) {
  const yaw = list.map((g) => g.yaw); if (yaw.length < 15) return null;
  // (a go whose turns all lie close together, but to one side, is a camera standing to one side of his music, or a
  // chair at an angle: then its own middle is the resting place. Turns spread wide, with their middle to one side: he
  // may have looked at his hand for most of the go, and the middle is kept near the camera)
  const raw = med(yaw), tight = quant(yaw, 0.85) - quant(yaw, 0.15) <= 20, y = tight ? clamp(raw, -30, 30) : clamp(raw, -LIMITS.look.centre, LIMITS.look.centre), near = list.filter((g) => Math.abs(g.yaw - y) <= 12), use = near.length >= 10 ? near : list;
  // `off`: how far the go's own middle was from that (he looked to one side for most of the go, or the camera is not in front of him)
  return { yaw: y, tip: med(use.map((g) => g.tip)), ey: med(use.map((g) => g.ey)) || 0, ep: med(use.map((g) => g.ep)) || 0, n: yaw.length, off: raw - y };
}

/**
 * His own references for this go: from "his good position" when it was set (`ref`), else from the go itself.
 * The tall seat is where he sat at his best in this go (the top tenth), so a go slumped for most of its length is still
 * seen as slumped; a go slumped from start to end is judged by the fixed limits only.
 */
function references(F, S, playing, fingered, ref) {
  const R = { set: !!ref }, r = ref || {}, of = (list, f) => list.map((x) => (x ? f(x) : null)).filter(fin);
  const act = (list, mask) => list.filter((x, i) => x && mask[i]);
  if (F) {
    const B = act(F.body, playing), ears = of(B, (b) => b.ear);
    R.ear = fin(r.ear) ? r.ear : ears.length >= 20 ? quant(ears, 0.9) : null;
    const H = act(F.body, fingered).filter((b) => b.wrist && b.wristV >= 5 && b.wrist.up > -0.75 && b.wrist.up < 0.9), use = H.length >= 8 ? H : act(F.body, playing).filter((b) => b.wrist && b.wristV >= 5 && b.wrist.up > -0.55);
    R.hand = r.hand && fin(r.hand.up) ? r.hand : use.length >= 8 ? { up: med(use.map((b) => b.wrist.up)), out: med(use.map((b) => b.wrist.out)) } : null;
    const G = act(F.gaze, playing);
    R.ahead = r.ahead && fin(r.ahead.yaw) && fin(r.ahead.tip) && r.face !== false ? { yaw: r.ahead.yaw, tip: r.ahead.tip, ey: fin(r.ahead.ey) ? r.ahead.ey : 0, ep: fin(r.ahead.ep) ? r.ahead.ep : 0 } : aheadOf(G.filter((g) => g.face));
    // the rough reading (nose and ears) has its own resting place: where both readings were made in this go, it is the
    // face reader's resting place moved by the middle difference between the two; else its own middle
    const both = G.filter((g) => g.face && g.ry != null), rOnly = G.filter((g) => g.ry != null).map((g) => ({ yaw: g.ry, tip: g.rt, ey: null, ep: null }));
    R.rough = r.rough && fin(r.rough.yaw) && fin(r.rough.tip) ? { yaw: r.rough.yaw, tip: r.rough.tip, ey: 0, ep: 0, off: 0 } : r.ahead && fin(r.ahead.yaw) && r.face === false ? { yaw: r.ahead.yaw, tip: r.ahead.tip, ey: 0, ep: 0, off: 0 }
      : R.ahead && both.length >= 15 ? { yaw: R.ahead.yaw + med(both.map((g) => g.ry - g.yaw)), tip: R.ahead.tip + med(both.map((g) => g.rt - g.tip)), ey: 0, ep: 0, off: R.ahead.off || 0 } : aheadOf(rOnly);
    // how far he turns to see his hand, when he has shown it: the limits are set at a little under half of it
    const th = r.toHand && fin(r.toHand.turn) ? r.toHand.turn : r.toHand && fin(r.toHand.yaw) && r.ahead && fin(r.ahead.yaw) ? r.toHand.yaw - r.ahead.yaw : null;
    R.turn = th != null && th >= 12 ? clamp(0.45 * th, 11, 20) : null;
  }
  if (S) {
    const B = act(S.body, playing), fw = of(B, (b) => b.fwd), gp = act(S.gap, playing).map((x) => x.v);
    R.fwd = fin(r.fwd) ? r.fwd : fw.length >= 20 ? quant(fw, 0.2) : null; R.back = fin(r.back) ? r.back : fw.length >= 20 ? med(of(B, (b) => b.back)) : null;
    R.gap = fin(r.gap) ? r.gap : gp.length >= 20 ? quant(gp, 0.25) : null;
    const H = act(S.body, fingered).filter((b) => b.sideHand && b.wristV >= 5); R.sideHand = r.sideHand || (H.length >= 8 ? { up: med(H.map((b) => b.sideHand.up)), out: med(H.map((b) => b.sideHand.out)) } : null);
  }
  return R;
}

/** The lanes on one grid: `t0` tape seconds, `hz` a second. */
function lanesOf(front, side, notes, ref) {
  const base = front || side, hz = base.hz, t0 = base.t0, n = base.pts.length, tOf = (i) => t0 + i / hz;
  // a fast camera reading (a grid of twenty a second or more, made only when the looks came that fast): a shorter
  // look at the hand can be told, and every moment needs more separate looks
  const fast = hz >= 20;
  const F = front ? { body: [], gaze: [] } : null, S = side ? { body: [], gap: [] } : null;
  const sideIdx = (i) => Math.round((tOf(i) - side.t0) * side.hz), fF = front ? freshOf(front) : null, fS0 = side ? freshOf(side) : null, fresh = [], fS = side ? [] : null;
  for (let i = 0; i < n; i++) {
    let fr = !!(fF && fF[i]);
    if (F) { const v = String(front.view || '')[i]; const ok = v && v !== 'n' && v !== '?' && v !== 'h'; const bd = ok ? bodyOf(front, i) : null; F.body.push(bd); F.gaze.push(v === 's' || !bd ? null : gazeAt(front, i, bd)); }
    if (S) { const k = sideIdx(i), v = k >= 0 && k < side.pts.length ? String(side.view || '')[k] : 'n'; S.body.push(v === 's' || v === 'a' ? bodyOf(side, k) : null); const g = side.m && Array.isArray(side.m.gap) && k >= 0 ? side.m.gap[k] : null; S.gap.push(fin(g) ? { v: g / 100 } : null); fS.push(!!(k >= 0 && fS0[k])); if (k >= 0 && fS0[k]) fr = true; }
    fresh.push(fr);
  }
  // sitting changes slowly: the ear's height and the head's lean are steadied over half a second (the middle of five)
  const W5 = Math.max(2, Math.round(0.2 * hz));   // (a fifth of a second each side, whatever the grid)
  const mid5 = (list, key) => { const v = list.map((b) => (b && fin(b[key]) ? b[key] : null)); list.forEach((b, i) => { if (!b || v[i] == null) return; const w = []; for (let q = Math.max(0, i - W5); q <= Math.min(n - 1, i + W5); q++) if (v[q] != null) w.push(v[q]); b[key] = med(w); }); };
  if (F) mid5(F.body, 'ear'); if (S) { mid5(S.body, 'fwd'); mid5(S.body, 'back'); }
  const play = new Array(n).fill(false), fing = new Array(n).fill(false), first = notes.length ? notes[0].a - 0.2 : tOf(0), last = notes.length ? Math.max(...notes.map((x) => x.b)) + 0.1 : tOf(n - 1);
  for (let i = 0; i < n; i++) { const t = tOf(i); play[i] = t >= first && t <= last; }
  notes.forEach((x) => { if (x.finger > 0) for (let i = Math.max(0, Math.ceil((x.a - t0) * hz)); i < n && tOf(i) <= x.b; i++) fing[i] = true; });
  const R = references(F, S, play, fing, ref), L = LIMITS, lane = { seat: '', cello: '', hand: '', level: '', head: '', bow: '', all: '' }, checkOf = (p, k, i) => (p && p.checks && typeof p.checks[k] === 'string' ? p.checks[k][i] || '-' : '-');
  // how far over each limit a sample is (1: on the limit that begins a moment), for `sure`
  const sev = { seat: new Array(n).fill(null), cello: new Array(n).fill(null), hand: new Array(n).fill(null), head: new Array(n).fill(null) }, two = new Array(n).fill(0), faceAt = new Array(n).fill(false);
  const lv = { seat: [], sink: [], cello: [], gone: [], slip: [], hand: [], h: [], b: [], w: [] }, downAt = [];
  for (let i = 0; i < n; i++) {
    const b = F && F.body[i], s = S && S.body[i], g = F && F.gaze[i];
    // sitting tall: the side camera sees the back, the front camera the head's height over the shoulders
    // (seen from his left side, a head turned away reads as a head come forward: the side's word is not taken while the
    // front camera sees his head turned, nor alone when the front camera sees him plainly tall)
    let seat = null, sink = false, sv = null, cams = 0;
    const gA = g ? (g.face ? R.ahead : R.rough) : null, turned = g && gA && fin(gA.yaw) ? Math.abs(g.yaw - gA.yaw) >= 20 : false;
    if (turned) { /* the side camera's seat is not read */ }
    else if (s && fin(s.fwd) && fin(R.fwd)) { const d = s.fwd - R.fwd, bk = fin(R.back) && fin(s.back) ? s.back - R.back : 0, x = Math.max(d / L.seat.sideSlump, s.fwd / L.seat.sideAbs, bk / L.seat.backSlump); seat = x >= 1 ? 2 : d >= L.seat.sideStay || bk >= L.seat.backSlump - 4 ? 1 : 0; sink = d >= L.seat.sideSink; sv = x; if (seat === 2) cams++; }
    else if (s && fin(s.fwd)) { seat = s.fwd >= L.seat.sideAbs ? 2 : s.fwd >= L.seat.sideAbs - 8 ? 1 : 0; sv = s.fwd / L.seat.sideAbs; if (seat === 2) cams++; }
    if (b && fin(b.ear)) {
      const hard = checkOf(front, 'tall', i) === 'f', d = fin(R.ear) ? R.ear - b.ear : null, x = d != null ? Math.max(d / L.seat.slump, hard && (d >= 0.08 || !R.set) ? 1 : 0) : hard ? 1 : null;
      if (x != null) { const f2 = x >= 1 ? 2 : d != null && d >= L.seat.stay ? 1 : 0; if (f2 === 2) cams++; if (seat === 2 && d != null && !(d >= L.seat.stay || (sv >= 1.5 && d >= L.seat.sink / 2))) { seat = 1; sv = Math.min(sv, 0.99); cams = 0; } seat = seat == null ? f2 : Math.max(seat, f2); sink = sink || (d != null && d >= L.seat.sink); sv = sv == null ? x : Math.max(sv, x); }
    }
    lv.seat.push(seat); lv.sink.push(sink); sev.seat[i] = sv; two[i] = cams;
    // the cello against his chest (side camera only)
    const gp = S && S.gap[i] ? S.gap[i].v : null, lim = fin(R.gap) ? Math.max(L.cello.ok + 0.04, Math.min(L.cello.away, R.gap + L.cello.over)) : L.cello.away;
    lv.cello.push(gp == null ? null : gp >= lim ? 2 : gp >= lim - L.cello.stay ? 1 : 0); sev.cello[i] = gp == null ? null : gp / lim;
    // the left hand: how far from its place (gone), and how far down the neck (slipped)
    let gone = null, slip = null, down = null, hs = null;
    const judge = (w, h, k) => { down = (h.up - w.up) * k; const dist = Math.hypot(down, (w.out - h.out) * k); const side = down < L.hand.along * dist; gone = dist >= L.hand.far || (side && dist >= L.hand.off) ? 2 : dist >= L.hand.farStay || (side && dist >= L.hand.offStay) ? 1 : 0; slip = down >= L.hand.slip ? 2 : down >= L.hand.slipStay ? 1 : 0; hs = side ? dist / L.hand.off : dist / L.hand.far; };
    if (b && b.wrist && R.hand && b.shV >= 5) {
      if (b.wristV >= 5) judge(b.wrist, R.hand, 1);
      // his hand has gone below the picture while his arm is still seen
      else if (b.wristOut && b.elbowV >= 5 && R.hand.up - b.wrist.up >= L.hand.off) { gone = 2; slip = 0; down = R.hand.up - b.wrist.up; hs = down / L.hand.off; }
    }
    if (gone == null && s && s.sideHand && s.wristV >= 5 && R.sideHand) judge(s.sideHand, R.sideHand, 1.35);
    lv.gone.push(gone); lv.slip.push(slip); downAt.push(down); sev.hand[i] = hs;
    // his head and eyes
    let h = null, bw = null, w = null;
    const A = g ? (g.face ? R.ahead : R.rough) : null;
    if (g && A && fin(A.yaw) && fin(A.tip)) {
      const turn = g.yaw - A.yaw, tip = g.tip - A.tip, gaze = turn + (g.ey != null ? g.ey - A.ey : 0), gtip = tip + (g.ep != null ? g.ep - A.ep : 0);
      faceAt[i] = g.face;
      if (g.face) {
        const T = R.turn || L.look.turn, k = T / L.look.turn;
        h = tip > -14 && ((turn >= T && gaze >= L.look.gaze * k) || (turn >= L.look.small * k && gaze >= L.look.far * k)) ? 2 : tip > -18 && turn >= L.look.stayTurn * k && gaze >= L.look.stayGaze * k ? 1 : 0;
        sev.head[i] = Math.min(turn / T, gaze / (L.look.gaze * k));
        bw = gtip >= L.look.down && tip >= L.look.downHead && Math.abs(gaze) < L.look.side ? 2 : gtip >= L.look.down - 5 && tip >= L.look.downHead - 4 && Math.abs(gaze) < L.look.side + 4 ? 1 : 0;
        w = (turn <= -L.look.side && gaze <= -L.look.side - 4) || tip <= -L.look.up ? 2 : (turn <= -L.look.side + 6 && gaze <= -L.look.side + 2) || tip <= -L.look.up + 5 ? 1 : 0;
      } else if (Math.abs(A.off || 0) > 5) { h = null; bw = null; w = null; }     // (his head's resting place is not known well enough for the rough reading)
      else {
        h = turn >= L.look.rough && tip > -14 ? 2 : turn >= L.look.roughStay && tip > -18 ? 1 : 0; sev.head[i] = turn / L.look.rough;
        bw = tip >= L.look.down + 5 && Math.abs(turn) < L.look.side ? 2 : tip >= L.look.down && Math.abs(turn) < L.look.side + 4 ? 1 : 0;
        w = turn <= -L.look.side - 8 || tip <= -L.look.up - 5 ? 2 : turn <= -L.look.side || tip <= -L.look.up ? 1 : 0;
      }
    }
    lv.h.push(h); lv.b.push(bw); lv.w.push(w);
    lane.level += checkOf(front, 'level', i) === 'f' ? 'f' : checkOf(front, 'level', i) === 'o' ? 'o' : 'u';
    lane.bow += checkOf(front, 'bowarm', i) === 'f' ? 'f' : checkOf(front, 'bowarm', i) === 'o' ? 'o' : 'u';
  }
  const on = { seat: holds(lv.seat), cello: holds(lv.cello), gone: holds(lv.gone), slip: holds(lv.slip), h: holds(lv.h), b: holds(lv.b), w: holds(lv.w) };
  for (let i = 0; i < n; i++) {
    lane.seat += lv.seat[i] == null ? 'u' : on.seat[i] ? 'f' : lv.sink[i] ? 'k' : 'o';
    lane.cello += lv.cello[i] == null ? 'u' : on.cello[i] ? 'f' : 'o';
    lane.hand += lv.gone[i] == null ? 'u' : on.gone[i] ? (downAt[i] >= L.hand.down ? 'd' : 'a') : on.slip[i] ? 'c' : 'o';
    lane.head += lv.h[i] == null ? 'u' : on.h[i] ? 'h' : on.w[i] ? 'w' : on.b[i] ? 'b' : 'm';
  }
  for (const k of Object.keys(lane)) if (k !== 'all') lane[k] = steady(lane[k], Math.round((k === 'head' ? 2 : 3) * hz / 10));
  // what lasts, only: a flick of the hand or a nod is not leaving the position. (His hand going down and his hand going
  // elsewhere are one leaving; a slip along the neck is told only where a finger should have been down for some of it,
  // 0.4 s or more: through open strings alone the hand may rest lower on the neck, so long as it stays on it.)
  // (the finer grid says which reading of his head each sample is: his head may be read between two looks of his body)
  const hk = front && front.m && Array.isArray(front.m.hk) ? front.m.hk : null, fH = hk ? hk.map((v, i) => v != null && (i === 0 || v !== hk[i - 1])) : null;
  let nBody = 0; for (let i = 0; i < n; i++) if (fresh[i]) nBody++;
  const fastBody = fast && nBody / Math.max(1, n / hz) >= 14;
  const fr = { head: fH || fF || fresh, hand: fF || fresh, level: fF || fresh, bow: fF || fresh, cello: fS || fresh, seat: fresh };
  const opt = (k, c) => ({ fresh: fr[k] || fresh, looks: k === 'head' ? (fast ? L.looks.headFast : L.looks.head) : (fastBody ? L.looks.otherFast : L.looks.other), unseen: k === 'head' ? 0 : L.unseen, peak: k === 'head' && (c || 'h') === 'h' ? sev.head : null, strong: k === 'head' ? lv[c || 'h'] : k === 'seat' ? lv.seat : k === 'cello' ? lv.cello : k === 'hand' ? (c === 'c' ? lv.slip : lv.gone) : null });
  const holdOnly = (k, groups, hold, keepIf) => { const keep = new Array(n).fill(false); groups.forEach((want) => runs(lane[k], want, hz, k === 'hand' && want === 'c' ? L.hold.slip : hold, L.gap, opt(k, want[0])).forEach((r) => { if (keepIf && !keepIf(want, r)) return; for (let i = r.i; i < r.j; i++) if (want.includes(lane[k][i])) keep[i] = true; })); const calm = k === 'head' ? 'm' : 'o', all = groups.join(''); lane[k] = lane[k].split('').map((c, i) => (all.includes(c) && !keep[i] ? calm : c)).join(''); };
  const fingSecs = (r) => { let c = 0; for (let i = r.i; i < r.j; i++) if (fing[i]) c++; return c / hz; };
  holdOnly('seat', ['f'], L.hold.seat); holdOnly('cello', ['f'], L.hold.cello); holdOnly('level', ['f'], L.hold.level); holdOnly('hand', ['da', 'c'], L.hold.hand, (want, r) => want !== 'c' || fingSecs(r) >= 0.4); holdOnly('bow', ['f'], L.hold.bow); holdOnly('head', ['h'], fast ? L.hold.lookFast : L.hold.look); holdOnly('head', ['b', 'w'], L.hold.lookElse);
  // (a head tipped down while he is slumped is the slump, not a look at the bow)
  lane.head = lane.head.split('').map((c, i) => (c === 'b' && lane.seat[i] === 'f' ? 'm' : c)).join('');
  for (let i = 0; i < n; i++) { const bad = lane.seat[i] === 'f' || lane.cello[i] === 'f' || 'cda'.includes(lane.hand[i]) || lane.level[i] === 'f'; lane.all += bad ? 'f' : lane.seat[i] === 'u' || lane.hand[i] === 'u' ? 'u' : 'o'; }
  return { lane, R, hz, fast, t0, n, tOf, play, first, last, F, S, fresh, frMain: fF || fS || fresh, sev, two, faceAt, opt };
}

/** The notes as this file reads them: `{i, midi, name, finger, string, bar, beats, a, b, ok}` in tape seconds, in order. */
const cleanNotes = (list) => arr(list).filter((x) => x && fin(x.a) && fin(x.b) && x.b > x.a).map((x) => Object.assign({}, x)).sort((p, q) => p.a - q.a);

/** The note sounding at `t`, else the one about to sound within 0.6 s, else the last one. */
export function noteAt(notes, t) {
  let last = null; for (const x of notes) { if (t >= x.a && t < x.b) return x; if (x.a > t) return x.a - t <= 0.6 || !last ? x : last; last = x; }
  return last;
}

/**
 * One go, assessed.
 * @param {{front?: object, side?: object, notes: {i, midi, name, finger, string, bar, a, b, ok}[], ref?: object}} o
 *   the timelines from the eyes and the notes that sounded, all on the tape's clock; `ref`: his good position when set
 * @returns {object|null} null when no camera saw him
 */
/** The note a look at his hand is for: the first note that begins during the look (he looks to place the finger), else the one sounding as it begins. */
function lookNote(notes, a, b) {
  const x = notes.find((q) => q.a >= a - 0.15 && q.a < b);
  return x || noteAt(notes, a);
}

/**
 * One go, assessed.
 * @param {{front?: object, side?: object, notes: {i, midi, name, finger, string, bar, a, b, ok}[], ref?: object}} o
 *   the timelines from the eyes and the notes that sounded, all on the tape's clock; `ref`: his good position when set
 * @returns {object|null} null when no camera saw him
 */
export function assess(o) { try { return assess0(o || {}); } catch { return null; } }
function assess0({ front = null, side = null, notes = [], ref = null } = {}) {
  const f = isPose(front) ? front : null, s = isPose(side) ? side : null; if (!f && !s) return null;
  const N = cleanNotes(notes), X = lanesOf(f, s, N, ref && typeof ref === 'object' ? ref : null), { lane, hz, tOf, n } = X, L = LIMITS;
  const i0 = Math.max(0, Math.floor((X.first - X.t0) * hz)), i1 = Math.min(n, Math.ceil((X.last - X.t0) * hz) + 1);
  const cut = (k) => lane[k].slice(i0, i1), secs = (k, want) => r1(cut(k).split('').filter((c) => want.includes(c)).length / hz);
  const played = r1(Math.max(0, i1 - i0) / hz), judged = secs('all', 'of'), cams = (f ? 'f' : '') + (s ? 's' : '');
  if (!(judged >= Math.min(2, played * 0.2)) || !(judged > 0)) return { v: 1, algo: ALGO, played, judged, seen: false, cams };
  if (played < L.short) return { v: 1, algo: ALGO, played, judged, seen: false, cams, short: true };
  const inPlay = (r) => r.i < i1 && r.j > i0, clipRun = (r) => Object.assign({}, r, { a: tOf(Math.max(i0, r.i)), b: tOf(Math.min(i1, r.j)), i: Math.max(i0, r.i), j: Math.min(i1, r.j) });
  const share = (k, want, i, j) => { let c = 0; for (let q = Math.max(0, i); q < Math.min(n, j); q++) if (want.includes(lane[k][q])) c++; return c / Math.max(1, j - i); };
  const mean = (a, i, j, ok) => { let c = 0, t = 0; for (let q = i; q < j; q++) if (fin(a[q]) && (!ok || ok(q))) { t += a[q]; c++; } return c ? t / c : null; };
  const fMain = X.frMain; let nFresh = 0; for (let q = i0; q < i1; q++) if (fMain[q]) nFresh++;
  const rate = played > 0 ? r1(nFresh / played) : 0;

  // ---- where he looked ----
  const looks = [];
  for (const [c, to] of [['h', 'hand'], ['b', 'bow'], ['w', 'away']]) runs(lane.head, c, hz, c === 'h' ? (X.fast ? L.hold.lookFast : L.hold.look) : L.hold.lookElse, c === 'h' && X.fast ? L.gapLook : L.gap, X.opt('head', c)).filter(inPlay).map(clipRun).filter((r) => r.b > r.a).forEach((r) => {
    const x = to === 'hand' ? lookNote(N, r.a, r.b) : noteAt(N, r.a + 0.15);
    // how sure: the face reader saw it (not only the nose and ears), how far past the limit, in how many looks
    let fc = 0, k = 0; for (let q = r.i; q < r.j; q++) if (lane.head[q] === c) { k++; if (X.faceAt[q]) fc++; }
    const faceShare = k ? fc / k : 0, over = to === 'hand' ? mean(X.sev.head, r.i, r.j, (q) => lane.head[q] === c) : 1.3;
    const sure = clamp((faceShare >= 0.5 ? 0.5 : 0.3) + 0.25 * clamp(((over || 1) - 1) / 0.8, 0, 1) + 0.2 * clamp((r.looks - 1) / 4, 0, 1), 0.2, faceShare >= 0.5 ? 0.95 : 0.65);
    looks.push({ a: r2(r.a), b: r2(r.b), to, n: x ? x.i : null, sure: r2(sure) });
  });
  looks.sort((p, q) => p.a - q.a);
  const handLooks = looks.filter((x) => x.to === 'hand');

  // ---- each note: did he look at his hand for it, and was the hand there ----
  // a look is "for" a note when it falls while the finger is being placed (from 0.6 s before the note, not before the
  // note before it began) or during its first half
  const rows = N.map((x, k) => {
    const pa = k ? Math.max(N[k - 1].a + 0.15, x.a - 0.6) : x.a - 0.6, pb = x.a + Math.max(0.3, (x.b - x.a) / 2), a = Math.floor((x.a - X.t0) * hz), b = Math.max(a + 1, Math.ceil((x.b - X.t0) * hz));
    const headSeen = 1 - share('head', 'u', Math.floor((pa - X.t0) * hz), Math.ceil((pb - X.t0) * hz)), handSeen = 1 - share('hand', 'u', a, b), look = handLooks.some((q) => q.a < pb && q.b > pa);
    const off = share('hand', 'da', a, b) >= 0.4, slip = !off && share('hand', 'c', a, b) >= 0.5;
    // (a look that was seen is a look, however little else of the head was seen; "did not look" needs most of it seen)
    return { i: x.i, midi: x.midi, name: x.name || '', finger: x.finger, string: x.string || '', bar: x.bar || null, a: r2(x.a), b: r2(x.b), ok: x.ok !== false,
      look: look ? 1 : headSeen >= 0.7 ? 0 : null, hand: handSeen >= 0.4 ? (off ? 'off' : slip ? 'slip' : 'home') : null, seat: share('seat', 'f', a, b) >= 0.4 ? 'low' : share('seat', 'u', a, b) > 0.6 ? null : 'tall', out: share('all', 'f', a, b) >= 0.4 };
  });
  const group = new Map();
  rows.forEach((x) => { const k = x.midi + '|' + x.finger, g = group.get(k) || { name: x.name, midi: x.midi, finger: x.finger, string: x.string, n: 0, looked: 0, seen: 0, off: 0, handSeen: 0, out: 0 }; g.n++; if (x.look != null) { g.seen++; g.looked += x.look; } if (x.hand) { g.handSeen++; if (x.hand !== 'home') g.off++; } if (x.out) g.out++; group.set(k, g); });
  const byNote = [...group.values()].sort((p, q) => p.midi - q.midi);
  const open = rows.filter((x) => x.finger === 0 && x.hand), openKept = open.filter((x) => x.hand === 'home').length;

  // ---- each time he left his position ----
  const outs = [], KIND = { seat: ['f'], cello: ['f'], hand: ['da', 'c'], level: ['f'] }, what = { seat: 'slump', cello: 'away', level: 'uneven' }, third = (X.last - X.first) / 3;
  for (const part of Object.keys(KIND)) for (const c of KIND[part]) runs(lane[part], c, hz, part === 'hand' ? (c === 'c' ? L.hold.slip : L.hold.hand) : L.hold[part], L.gap, X.opt(part, c[0])).filter(inPlay).map(clipRun).filter((r) => r.b - r.a >= 0.3).forEach((r) => {
    // the note: the one sounding a moment after it began (the hand leaves as an open string begins)
    const x = noteAt(N, r.a + (part === 'hand' ? 0.25 : 0)), k = x ? N.indexOf(x) : -1;
    // how it began: the seat may sink over seconds or drop at once (was he already part of the way down a second or so before?)
    let how = 'at once'; if (part === 'seat') { const w = []; for (let q = Math.max(0, r.i - Math.round(1.6 * hz)); q <= r.i - Math.round(0.9 * hz); q++) if (q >= 0 && fin(X.sev.seat[q])) w.push(X.sev.seat[q]); how = w.length >= 3 && med(w) >= 0.3 ? 'slowly' : 'at once'; }
    let kind = what[part]; if (part === 'hand') { if (c === 'c') kind = 'slip'; else { let d = 0, a2 = 0; for (let q = r.i; q < r.j; q++) { if (lane.hand[q] === 'd') d++; else if (lane.hand[q] === 'a') a2++; } kind = d >= a2 ? 'down' : 'off';
      // (round 8) not dropped all the way: his hand off the neck but held at chest height, where the wide top of the
      // cello is, and staying there. Told apart from a hand in his lap by how far down his body the wrist is
      // (0: level with his shoulders, 1: level with his hips; without his hips in the picture, a body is about one and
      // a half shoulder widths long)
      const fs = []; if (X.F) for (let q = r.i; q < r.j; q++) { const bd = X.F.body[q]; if (!bd || !bd.q || !bd.q.lWrist || 'da'.indexOf(lane.hand[q]) < 0) continue; const hp = bd.q.lHip && bd.q.rHip && Math.min(bd.q.lHip.v, bd.q.rHip.v) >= 4 ? (bd.q.lHip.y + bd.q.rHip.y) / 2 : bd.sm.y + 1.5 * bd.sw; if (hp > bd.sm.y + 0.6 * bd.sw) fs.push((bd.q.lWrist.y - bd.sm.y) / (hp - bd.sm.y)); }
      if (fs.length >= 3) { const s2 = fs.slice().sort((x, y) => x - y), mid = s2[s2.length >> 1], spread = s2[Math.floor(s2.length * 0.85)] - s2[Math.floor(s2.length * 0.15)]; if (mid >= L.rest[0] && mid <= L.rest[1] && spread <= 0.3) kind = 'rest'; }
    } }
    // what else was happening
    const why = []; const near = (from, to, list) => list.some((q) => q.a < to && q.b > from);
    if (part !== 'hand' && near(r.a - 0.8, Math.min(r.b, r.a + 1.5), handLooks)) why.push('look');
    if (part !== 'hand' && near(r.a - 0.8, Math.min(r.b, r.a + 1.5), looks.filter((q) => q.to === 'bow'))) why.push('bow');
    if (part === 'hand' && c !== 'c' && x && x.finger === 0 && x.a <= r.a + 0.3 && x.b > r.a) why.push('open');
    const prev = k > 0 ? N[k - 1] : null, lastEnd = Math.max(...N.map((q) => q.b).filter((e) => e <= r.a + 0.1), -1), rest = lastEnd > 0 && (!x || x.a > r.a) && r.a - lastEnd < 4 && (x ? x.a - lastEnd > 0.5 : true);
    if (rest) why.push('rest');
    if ((x && x.ok === false && Math.abs(x.a - r.a) < 2) || (prev && prev.ok === false && r.a - prev.b < 1.2)) why.push('mistake');
    if (part === 'hand' && prev && x && prev.string && x.string && prev.string !== x.string) why.push('crossing');
    if (part === 'seat' && how === 'slowly' && r.a > X.first + 1.5 * third) why.push('sinking');
    if (x && k === N.length - 1 && r.a > x.a) why.push('end');
    // how sure: how far past its limit, in how many looks, and for sitting, whether both cameras said so
    const key = part === 'level' ? null : part, over = key ? mean(X.sev[key], r.i, r.j, (q) => c.includes(lane[part][q])) : 1.25;
    let both = 0, cnt = 0; if (part === 'seat') for (let q = r.i; q < r.j; q++) if (lane.seat[q] === 'f') { cnt++; if (X.two[q] >= 2) both++; }
    const sure = clamp(0.45 + 0.25 * clamp(((over || 1) - 1) / 0.5, 0, 1) + 0.15 * clamp((r.looks - 2) / 8, 0, 1) + (part === 'seat' && cams === 'fs' ? (cnt && both / cnt >= 0.5 ? 0.15 : -0.1) : 0.05), 0.2, 0.97);
    outs.push({ part, kind, a: r2(r.a), b: r2(r.b), n: x ? x.i : null, how, why, open: !!(x && x.finger === 0 && x.a <= r.a + 0.3 && x.b > r.a), sure: r2(sure) });
  });
  outs.sort((p, q) => p.a - q.a);

  // ---- how long he kept it, and how it went as the go went on ----
  const all = cut('all'); let longest = 0, cur = 0; for (const c of all) { if (c === 'f') cur = 0; else { cur++; longest = Math.max(longest, cur); } }
  const firstOut = all.indexOf('f'), parts = {};
  for (const k of ['seat', 'cello', 'hand', 'level', 'bow']) { const j = secs(k, 'okfcda'), bad = secs(k, 'fcda'); parts[k] = { judged: j, ok: r1(j - bad), pct: j >= 1 ? Math.round((100 * (j - bad)) / j) : null }; }
  const span = (a, b) => { const x = i0 + Math.round((i1 - i0) * a), y = i0 + Math.round((i1 - i0) * b), F = X.F, v = (g) => { const l = []; for (let q = x; q < y; q++) { const z = g(q); if (fin(z)) l.push(z); } return med(l); };
    const j = share('all', 'of', x, y); return { pct: j > 0.2 ? Math.round((100 * share('all', 'o', x, y)) / j) : null, ear: F ? v((q) => (F.body[q] ? F.body[q].ear : null)) : null, fwd: X.S ? v((q) => (X.S.body[q] ? X.S.body[q].fwd : null)) : null, bow: f && f.m && Array.isArray(f.m.rUpper) ? v((q) => f.m.rUpper[q]) : null, looks: handLooks.filter((l) => l.a >= tOf(x) && l.a < tOf(y)).length }; };
  const thirds = [span(0, 1 / 3), span(1 / 3, 2 / 3), span(2 / 3, 1)].map((q) => ({ pct: q.pct, ear: fin(q.ear) ? r2(q.ear) : null, fwd: fin(q.fwd) ? r1(q.fwd) : null, bow: fin(q.bow) ? Math.round(q.bow) : null, looks: q.looks }));
  // how much he moved about: his shoulders' middle from one look of the camera to the next, in shoulder widths a second
  // (over a second's steps, so the camera's own tremble counts for little)
  let mv = 0, mc = 0; if (X.F) { const step = Math.round(hz); for (let q = i0 + step; q < i1; q += step) { const p = X.F.body[q - step], c = X.F.body[q]; if (p && c) { mv += Math.hypot(c.sm.x - p.sm.x, c.sm.y - p.sm.y) / c.sw; mc++; } } }
  const okSecs = secs('all', 'o'), headJ = secs('head', 'mhbw'), handSecs = handLooks.reduce((a, q) => a + q.b - q.a, 0), face = f && f.m && Array.isArray(f.m.hy) ? f.m.hy.slice(i0, i1).filter(fin).length / Math.max(1, i1 - i0) : 0;
  return {
    v: 1, algo: ALGO, seen: true, cams, ref: X.R.set ? 'set' : 'own', face: r2(face), rate, turned: Math.round(((face >= 0.5 ? X.R.ahead : X.R.rough) || X.R.ahead || X.R.rough || {}).off || 0), from: r2(X.first), to: r2(X.last), played, judged,
    pos: { ok: okSecs, pct: judged ? Math.round((100 * okSecs) / judged) : null, longest: r1(longest / hz), firstOut: firstOut < 0 ? null : r1(firstOut / hz) }, parts, outs,
    head: { judged: headJ, looks: handLooks.length, secs: r1(handSecs), bow: looks.filter((q) => q.to === 'bow').length, away: looks.filter((q) => q.to === 'away').length, pct: headJ >= 1 ? Math.round((100 * secs('head', 'h')) / headJ) : null }, looks,
    hand: { off: outs.filter((q) => q.part === 'hand' && q.kind !== 'slip').length, offSecs: r1(secs('hand', 'da')), open: open.length, openKept },
    rows, byNote, thirds, fidget: mc >= 5 ? Math.round((mv / mc) * 100) : null, lanes: { hz, t0: r2(X.t0 + i0 / hz), seat: cut('seat'), cello: cut('cello'), hand: cut('hand'), level: cut('level'), head: cut('head'), bow: cut('bow'), all },
  };
}

/**
 * His good position, from a few seconds of him holding it (and a few looking at his hand).
 * @param {{front?: object, side?: object, lookFront?: object}} o timelines: holding it with his eyes ahead, and then
 *   looking at his left hand with everything else still
 * @returns {{ok: boolean, why: string, ref: object}}
 */
export function learnRef(o) { try { return learnRef0(o || {}); } catch { return { ok: false, why: 'unseen', ref: {} }; } }
function learnRef0({ front = null, side = null, lookFront = null } = {}) {
  const f = isPose(front) ? front : null, s = isPose(side) ? side : null, all = (p) => p.pts.map((_, i) => (/[n?h]/.test(String(p.view || '')[i] || 'n') ? null : bodyOf(p, i))).filter(Boolean), ref = {};
  const spread = (a) => { const q = quant(a, 0.85), l = quant(a, 0.15); return q == null ? null : q - l; };
  const gazes = (p) => p.pts.map((_, i) => (/[n?hs]/.test(String(p.view || '')[i] || 'n') ? null : gazeAt(p, i, bodyOf(p, i)))).filter(Boolean);
  if (f) {
    const B = all(f), g = gazes(f), H = B.filter((b) => b.wrist && b.wristV >= 5);
    if (B.length < f.pts.length * 0.4) return { ok: false, why: 'unseen', ref };
    const ears = B.map((b) => b.ear).filter(fin); if (ears.length < 8 || spread(ears) > 0.2) return { ok: false, why: 'moving', ref };
    ref.ear = r2(med(ears)); if (H.length >= 8) ref.hand = { up: r2(med(H.map((b) => b.wrist.up))), out: r2(med(H.map((b) => b.wrist.out))) };
    // where he looks at the music, for each kind of reading (the face reader's, and the rough one from the nose and ears)
    const gf = g.filter((x) => x.face), gr = g.filter((x) => !x.face);
    if (gf.length >= 8 && spread(gf.map((x) => x.yaw)) <= 16) ref.ahead = { yaw: r1(med(gf.map((x) => x.yaw))), tip: r1(med(gf.map((x) => x.tip))), ey: r1(med(gf.map((x) => x.ey)) || 0), ep: r1(med(gf.map((x) => x.ep)) || 0) };
    if (gr.length >= 8 && spread(gr.map((x) => x.yaw)) <= 20) ref.rough = { yaw: r1(med(gr.map((x) => x.yaw))), tip: r1(med(gr.map((x) => x.tip))) };
    ref.face = gf.length > g.length / 2;
    if (!ref.hand) return { ok: false, why: 'hand', ref };
    if (ref.hand.up < -0.8) return { ok: false, why: 'handlow', ref };
  }
  // how far he turns his head to see his left hand (to his left: a turn the other way is not it)
  const lf = isPose(lookFront) ? lookFront : null;
  if (lf && ref.ahead) { const g = gazes(lf).filter((x) => x.face), use = g.slice(-Math.max(6, Math.round(g.length * 0.7))); const turn = use.length >= 6 ? r1(med(use.map((x) => x.yaw)) - ref.ahead.yaw) : null; if (turn != null && turn >= 12) ref.toHand = { turn, yaw: r1(ref.ahead.yaw + turn), tip: r1(med(use.map((x) => x.tip))) }; else ref.lookSame = true; }
  else if (lf) ref.lookSame = true;
  if (s) { const B = all(s), fw = B.map((b) => b.fwd).filter(fin), H = B.filter((b) => b.sideHand && b.wristV >= 5), gp = s.m && Array.isArray(s.m.gap) ? s.m.gap.filter(fin).map((x) => x / 100) : []; if (fw.length >= 8 && spread(fw) <= 14) { ref.fwd = r1(med(fw)); ref.back = r1(med(B.map((b) => b.back).filter(fin))); } if (gp.length >= 8) ref.gap = r2(med(gp)); if (H.length >= 8) ref.sideHand = { up: r2(med(H.map((b) => b.sideHand.up))), out: r2(med(H.map((b) => b.sideHand.out))) }; }
  return { ok: fin(ref.ear) || fin(ref.fwd), why: fin(ref.ear) || fin(ref.fwd) ? '' : 'unseen', ref };
}
