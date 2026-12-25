/* The eyes: his left hand's frame (round 6, `hand`). MediaPipe Hands (@mediapipe/hands 0.4, Apache 2.0) runs on a
   crop round his left hand, found by the pose model, made bigger so the small hand of a laptop camera fills it. It
   loads when a fingered note first sounds (the sound says so), or a hand drill first brings the hand to the neck, or
   eyes.warm({hands: true}) asks; from the room's own address, like the pose model.

   What is judged is only the frame: round fingers, not flat along the neck. Which string, which finger and which
   note stay with the sound. The thumb behind the neck and a straight wrist are not judged: from the front the thumb is
   hidden behind the neck, and there is no family picture of a bent wrist to set a limit on (docs/api/eyes.md 6). */
import { modelBase, oneStart, firstLook } from './model.js';

export const HAND_CROP = 224;   // the crop's size in pixels, square

let loading = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(); s.onerror = () => reject(new Error('could not load ' + src)); document.head.append(s);
  });
}

/* One hand model for the page, like the pose model (model.js): shared by whoever needs it (the front camera, a clip
   judged again, eyes.warm()), one look at a time, its tracking forgotten when the picture comes from somewhere else. */
let shared = null, users = 0, queue = Promise.resolve(), lastKey = null;

/**
 * The hand model, ready: send(source) gives one hand's 21 landmarks [x, y, z] (0..1 of the source; z in the same
 * units as x), or null.
 * @param {{key?: string}} [opt] `key` names who looks (looks from different keys do not share tracking)
 * @returns {Promise<{send(source): Promise<number[][]|null>, close(): void}>}
 */
export async function openHands(opt = {}) {
  const base = modelBase();
  if (!shared) shared = oneStart(async () => {
    if (!globalThis.Hands) { loading = loading || loadScript(base + 'hands/hands.js'); try { await loading; } catch (err) { loading = null; throw err; } }
    const Hands = globalThis.Hands; if (typeof Hands !== 'function') throw new Error('hand model missing');
    const hands = new Hands({ locateFile: (f) => base + 'hands/' + f });
    hands.setOptions({ maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
    const box = { hands, last: null };
    hands.onResults((r) => { box.last = r && r.multiHandLandmarks && r.multiHandLandmarks[0] ? r.multiHandLandmarks[0].map((p) => [p.x, p.y, p.z]) : null; });
    await hands.initialize(); await firstLook(hands); box.last = null;
    return box;
  }).catch((err) => { shared = null; throw err; });
  const box = await shared; users++;
  const key = opt.key || 'hands' + users;
  let closed = false;
  return {
    send(source) {
      if (closed) return Promise.resolve(null);
      const turn = queue.then(async () => {
        if (closed) return null;
        if (lastKey !== key) { try { box.hands.reset(); } catch { /* fine */ } lastKey = key; }
        box.last = null; await box.hands.send({ image: source }); return box.last;
      });
      queue = turn.catch(() => null);
      return turn;
    },
    close() {
      if (closed) return; closed = true; users--;
      if (users <= 0) { users = 0; const s = shared; shared = null; lastKey = null; if (s) s.then((b) => { try { const p = b.hands.close(); if (p && p.catch) p.catch(() => {}); } catch { /* gone */ } }, () => {}); }
    },
  };
}

/**
 * The hand model runs on every other look (so the page is not held twice as long). The look it sits out keeps the
 * frame it saw one look before, as long as his wrist has not moved more than `CARRY.move` shoulder widths since:
 * otherwise every other look would be unsure, and a held flat hand could never fill the check's hold.
 *   const c = new HandCarry(); c.seen(look, hand, body);   // a look the model ran on (hand: handFrame() or null)
 *   const hand = c.carry(look, body);                      // the next look: the frame carried over, or null
 */
export const CARRY = Object.freeze({ move: 0.25 });
export class HandCarry {
  constructor() { this.last = null; }
  seen(look, hand, b) { this.last = hand && b && b.sw > 0 ? { hand, look, x: b.lWrist.x / b.sw, y: b.lWrist.y / b.sw } : null; }
  carry(look, b) {
    const L = this.last; if (!L || !b || !(b.sw > 0) || look - L.look !== 1) return null;
    if (Math.hypot(b.lWrist.x / b.sw - L.x, b.lWrist.y / b.sw - L.y) >= CARRY.move) return null;
    return Object.assign({}, L.hand, { carried: true });
  }
}

/**
 * The square round his left hand in a picture (pixels), from the pose (body.js): the hand's points, with room for the
 * fingers beyond them. Null when his left wrist is not seen.
 */
export function handBox(b) {
  if (!b || !(b.lWrist.v >= 0.5)) return null;
  const pts = [b.lWrist, b.lIndex, b.lPinky, b.lThumb].filter((p) => p && p.v >= 0.3);
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const span = Math.max(...pts.map((p) => Math.hypot(p.x - b.lWrist.x, p.y - b.lWrist.y)), 0.18 * b.sw);
  const side = Math.max(24, 3.2 * span);
  return { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
}

const bend = (a, b, c) => {   // degrees away from straight at b (0 straight)
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], n = Math.hypot(...u) * Math.hypot(...v) || 1;
  return 180 - (Math.acos(Math.max(-1, Math.min(1, d / n))) * 180) / Math.PI;
};

/**
 * The hand's frame from its 21 landmarks: `round` the middle joints' bend of the first, second and third fingers
 * (degrees; round fingers bend more), `flat` the knuckles' bend (a hand gripping the neck flat bends there instead).
 * @param {number[][]} lm 21 landmarks [x, y, z] in units of the picture's width (or x, y in pixels with z scaled alike)
 * @returns {{round: number, flat: number, pinky: number}|null}
 */
export function handFrame(lm) {
  if (!Array.isArray(lm) || lm.length < 21) return null;
  const P = (i) => lm[i];
  const round = (bend(P(5), P(6), P(7)) + bend(P(9), P(10), P(11)) + bend(P(13), P(14), P(15))) / 3;
  const flat = (bend(P(0), P(5), P(6)) + bend(P(0), P(9), P(10)) + bend(P(0), P(13), P(14))) / 3;
  return { round, flat, pinky: bend(P(17), P(18), P(19)) };
}
