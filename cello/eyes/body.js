/* The eyes: the body from the pose model's landmarks (pure, runs in Node).

   The pose model gives 33 points, each [x, y, z, visibility] with x and y from 0 to 1 across the camera picture as the
   camera sees it (not mirrored). Here they become pixel points, and the few measures the checks use, all in units of
   his own shoulder width, so the distance from the camera does not matter.

   His right arm is the bow arm. In the camera's own picture (not mirrored) his right side is on the left. */

/** Landmark numbers (BlazePose). */
export const LM = Object.freeze({
  nose: 0, lEar: 7, rEar: 8, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lPinky: 17, rPinky: 18, lIndex: 19, rIndex: 20, lThumb: 21, rThumb: 22, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26,
  lAnkle: 27, rAnkle: 28,
});

export const deg = (r) => (r * 180) / Math.PI;
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** An angle in degrees folded into (-180, 180]. */
export function wrap(a) { let x = a % 360; if (x > 180) x -= 360; if (x <= -180) x += 360; return x; }

/**
 * The body in pixels from one frame's landmarks.
 * @param {number[][]} lm 33 landmarks [x, y, z, visibility] (0..1), as the model gives them
 * @param {number} W picture width in pixels
 * @param {number} H picture height in pixels
 * @returns {object|null} null when there are no landmarks
 */
export function bodyFrom(lm, W, H) {
  if (!Array.isArray(lm) || lm.length < 25) return null;
  const P = (i) => { const p = lm[i] || [NaN, NaN, 0, 0]; return { x: p[0] * W, y: p[1] * H, z: (p[2] || 0) * W, v: p[3] == null ? 1 : p[3], ix: p[0], iy: p[1] }; };
  const b = { W, H };
  for (const [k, i] of Object.entries(LM)) b[k] = P(i);
  b.sw = dist(b.lShoulder, b.rShoulder);
  b.shoulderMid = mid(b.lShoulder, b.rShoulder);
  // his up: square to the shoulder line, towards the head (shoulders tilt a little when he bows, so this is smoothed by the caller)
  const ang = Math.atan2(b.lShoulder.y - b.rShoulder.y, b.lShoulder.x - b.rShoulder.x); // right shoulder to left shoulder
  b.up = { x: Math.sin(ang), y: -Math.cos(ang) };
  b.shoulderTilt = deg(ang);
  const hand = (w, i, p) => { const pts = [b[w], b[i], b[p]].filter((q) => q.v > 0.3); if (!pts.length) return { x: b[w].x, y: b[w].y, v: 0 }; return { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length, v: Math.max(...pts.map((q) => q.v)) }; };
  b.rHand = hand('rWrist', 'rIndex', 'rPinky');
  b.lHand = hand('lWrist', 'lIndex', 'lPinky');
  return b;
}

/** Is this point well inside the picture and seen? */
export function seen(b, p, minVis = 0.6, edge = 0.02) {
  return !!p && p.v >= minVis && p.ix > edge && p.ix < 1 - edge && p.iy > edge && p.iy < 1 - edge;
}

/**
 * Where he is in the picture, and whether the picture is good enough to judge anything.
 * @returns {{ok: boolean, why: string}} why: 'nobody' | 'far' | 'near' | 'cut' | ''
 */
export function framing(b) {
  if (!b) return { ok: false, why: 'nobody' };
  const core = [b.nose, b.lShoulder, b.rShoulder];
  if (!core.every((p) => p.v >= 0.5)) return { ok: false, why: 'nobody' };
  if (!seen(b, b.lShoulder, 0.6) || !seen(b, b.rShoulder, 0.6) || !seen(b, b.nose, 0.6)) return { ok: false, why: 'cut' };
  // his whole head in the picture: room above the nose for the top of his head
  if (b.nose.y < 0.25 * b.sw) return { ok: false, why: 'cut' };
  // his size: the shoulders' width from the front, three quarters of his back's length from the side (where the
  // shoulders look narrow)
  const torso = b.lHip.v >= 0.5 && b.rHip.v >= 0.5 ? dist(b.shoulderMid, mid(b.lHip, b.rHip)) : 0, rel = Math.max(b.sw, 0.75 * torso) / b.W;
  if (rel < 0.1) return { ok: false, why: 'far' };
  if (rel > 0.55) return { ok: false, why: 'near' };
  // (side on is a view of its own since round 6: view.js decides which checks it can make)
  return { ok: true, why: '' };
}

/**
 * The measures the checks use, for one frame. Angles in degrees; lengths in shoulder widths.
 *  headUp   how far his nose is above the line of his shoulders, square to it (about 0.7 sitting tall, under 0.2 slumped)
 *  rUpper   his bow arm's upper arm, out from his side (0 hanging down by his side)
 *  rFore    his bow arm's forearm: how far the elbow is below the hand (negative: the elbow is higher than the hand)
 *  lUpper, lFore  the same for his left arm
 *  lHandUp  how high his left hand is, above his shoulders (negative: below)
 */
export function measures(b) {
  if (!b) return null;
  const up = b.up, sm = b.shoulderMid, sw = b.sw || 1;
  const along = (p) => ((p.x - sm.x) * up.x + (p.y - sm.y) * up.y) / sw; // height above the shoulder line, in shoulder widths
  // arm angles in his own frame (up = square to the shoulders)
  const across = { x: -up.y, y: up.x };
  const local = (from, to) => { const dx = to.x - from.x, dy = to.y - from.y; return { a: dx * across.x + dy * across.y, u: dx * up.x + dy * up.y }; }; // a: across, u: towards his head
  const upper = (s, e) => { const l = local(s, e); return deg(Math.atan2(Math.abs(l.a), -l.u)); }; // 0 when the elbow hangs straight below the shoulder
  const fore = (e, w) => { const l = local(w, e); return deg(Math.atan2(-l.u, Math.abs(l.a))); };  // + when the elbow is below the hand
  return {
    headUp: along(b.nose),
    earUp: along(mid(b.lEar, b.rEar)),
    rUpper: upper(b.rShoulder, b.rElbow), rFore: fore(b.rElbow, b.rWrist),
    lUpper: upper(b.lShoulder, b.lElbow), lFore: fore(b.lElbow, b.lWrist),
    lHandUp: along(b.lHand), rHandUp: along(b.rHand),
    shoulderTilt: b.shoulderTilt,
    ...posture(b),
  };
}

/**
 * The rest of his posture from the front: the head's tilt, the neck's length, and his feet.
 *  headTilt  the line between his ears against the line of his shoulders (degrees; 0 level)
 *  neck      how far his ears are above his shoulders, in head widths (ear to ear): it shortens when the shoulders
 *            creep up (tension) and when he slumps
 *  noseEar   how far his nose is below his ears, in head widths (it grows when his head tips forward, not when his
 *            shoulders rise)
 *  feetGap   his ankles apart, in hip widths (null when his feet are not seen); feetCrossed: true when the ankles have
 *            changed sides against the knees (legs crossed)
 *  yaw       the head turned towards his left (+) or right (-), in head widths (round 6, `look`)
 */
export function posture(b) {
  const ears = Math.hypot(b.lEar.x - b.rEar.x, b.lEar.y - b.rEar.y) || 1, earMid = { x: (b.lEar.x + b.rEar.x) / 2, y: (b.lEar.y + b.rEar.y) / 2 };
  const up = b.up, sm = b.shoulderMid;
  const neck = ((earMid.x - sm.x) * up.x + (earMid.y - sm.y) * up.y) / ears, noseEar = ((earMid.x - b.nose.x) * up.x + (earMid.y - b.nose.y) * up.y) / ears;
  const headTilt = wrap(deg(Math.atan2(b.lEar.y - b.rEar.y, b.lEar.x - b.rEar.x)) - b.shoulderTilt);
  let feetGap = null, feetCrossed = null;
  if (seen(b, b.lAnkle, 0.7) && seen(b, b.rAnkle, 0.7) && seen(b, b.lKnee, 0.7) && seen(b, b.rKnee, 0.7) && b.lHip.v >= 0.5 && b.rHip.v >= 0.5) {
    const hipW = Math.hypot(b.lHip.x - b.rHip.x, b.lHip.y - b.rHip.y) || 1;
    feetGap = Math.abs(b.lAnkle.x - b.rAnkle.x) / hipW;
    feetCrossed = Math.sign(b.lAnkle.x - b.rAnkle.x) !== Math.sign(b.lKnee.x - b.rKnee.x);
  }
  // the head turned (nose off the middle of the ears, along his shoulders, in head widths): + towards his left, where
  // his left hand is (the camera's picture is not mirrored: his left is on the picture's right, seen from the front)
  const yaw = ((b.nose.x - earMid.x) * -up.y + (b.nose.y - earMid.y) * up.x) / ears;
  return { headTilt, neck, noseEar, feetGap, feetCrossed, yaw };
}
