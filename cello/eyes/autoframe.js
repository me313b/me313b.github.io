/* The eyes: auto framing. The camera shows the whole room; this keeps a calm digital crop round him (and his cello
   and bow), so the recording and the analysis see him well wherever the laptop stands. Nobody is asked to move
   anything. Pure, runs in Node.

   The crop has a fixed shape (4 wide by 5 high: a seated cellist with his bow), is as small as will hold him with a
   margin, follows him slowly (it eases to where he is over about a second, and ignores small moves, so the picture
   does not swim), never leaves the camera picture, and when he is lost it stays where he was for a while, then eases
   out to the whole picture. */

const ASPECT = 4 / 5;           // width over height, in pixels

/**
 * Where he is: the box (camera pixels) that should hold his head, shoulders, both arms, the bow and the cello, or
 * null when the body is not seen well enough.
 * @param {object} b the body (body.js), in camera pixels
 */
export function personBox(b) {
  if (!b || !(b.sw > 6) || !(b.lShoulder.v >= 0.5 && b.rShoulder.v >= 0.5)) {
    if (b && b.nose && b.nose.v >= 0.6) {   // only the head: a box round it, as big as a head and shoulders would be
      const ears = Math.max(8, Math.hypot(b.lEar.x - b.rEar.x, b.lEar.y - b.rEar.y)), s = ears * 2.2;
      return { x0: b.nose.x - 2 * s, x1: b.nose.x + 2 * s, y0: b.nose.y - 1.2 * s, y1: b.nose.y + 4 * s, part: true };
    }
    return null;
  }
  const sw = b.sw, sm = b.shoulderMid, pts = [];
  for (const k of ['nose', 'lEar', 'rEar', 'lShoulder', 'rShoulder', 'lElbow', 'rElbow', 'lWrist', 'rWrist', 'lHip', 'rHip', 'lKnee', 'rKnee']) if (b[k] && b[k].v >= 0.5) pts.push(b[k]);
  let x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
  // the top of his head, the bow reaching out past his bow hand, the cello's scroll and the cello's body below
  y0 = Math.min(y0, sm.y - 1.25 * sw);
  x0 = Math.min(x0, sm.x - 1.9 * sw); x1 = Math.max(x1, sm.x + 1.9 * sw);
  y1 = Math.max(y1, sm.y + 2.6 * sw);
  return { x0, x1, y0, y1, part: false };
}

/** Grow a box to the crop's shape, about its middle, with a margin. */
function shaped(box, margin = 0.06) {
  let w = box.x1 - box.x0, h = box.y1 - box.y0; const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  w *= 1 + 2 * margin; h *= 1 + 2 * margin;
  if (w / h > ASPECT) h = w / ASPECT; else w = h * ASPECT;
  return { cx, cy, w, h };
}

/** Keep a crop inside the camera picture (shrinking it to fit if it is bigger), keeping its shape. */
export function inside(c, W, H) {
  let { w, h } = c; if (w > W) { w = W; h = w / ASPECT; } if (h > H) { h = H; w = h * ASPECT; }
  const cx = Math.min(W - w / 2, Math.max(w / 2, c.cx)), cy = Math.min(H - h / 2, Math.max(h / 2, c.cy));
  return { cx, cy, w, h };
}

export class AutoFrame {
  /**
   * @param {number} W camera picture width (pixels)
   * @param {number} H height
   * @param {{ease?: number, hold?: number, still?: number}} [o] ease: seconds to settle on a new place; hold: seconds
   *   to stay put when he is lost; still: a move smaller than this share of the crop is ignored
   */
  constructor(W, H, o = {}) {
    this.W = W; this.H = H; this.o = Object.assign({ ease: 0.9, hold: 3, still: 0.06 }, o);
    this.full = inside({ cx: W / 2, cy: H / 2, w: H * ASPECT, h: H }, W, H);
    this.c = null; this.target = null; this.lastSeen = -Infinity; this.t = null;
  }
  /**
   * One look: where he is now (body or null) at time t (seconds). Returns the crop {x, y, w, h} in camera pixels.
   */
  update(b, t) {
    const dt = this.t == null ? 0 : Math.max(0, Math.min(1, t - this.t)); this.t = t;
    const box = personBox(b);
    if (box) { this.lastSeen = t; const want = inside(shaped(box), this.W, this.H);
      // a new place only when he has really moved (or grown or shrunk): small moves keep the old place
      if (!this.target) this.target = want;
      else { const d = Math.max(Math.abs(want.cx - this.target.cx), Math.abs(want.cy - this.target.cy)) / this.target.w, g = Math.abs(want.w - this.target.w) / this.target.w;
        if (d > this.o.still || g > this.o.still * 1.5) this.target = want; } }
    else if (t - this.lastSeen > this.o.hold) this.target = this.full;
    if (!this.target) this.target = this.full;
    if (!this.c) this.c = Object.assign({}, this.target);
    else { const k = 1 - Math.exp(-dt / (this.o.ease / 3)); for (const p of ['cx', 'cy', 'w', 'h']) this.c[p] += (this.target[p] - this.c[p]) * k; }
    const c = inside(this.c, this.W, this.H); this.c = c;
    return { x: c.cx - c.w / 2, y: c.cy - c.h / 2, w: c.w, h: c.h };
  }
}

export const CROP_ASPECT = ASPECT;

/** Landmarks of the camera picture (0..1 of it) moved into a crop (0..1 of the crop), for the checks in the crop. */
export function toCrop(lm, box, W, H) {
  return lm ? lm.map((p) => [(p[0] * W - box.x) / box.w, (p[1] * H - box.y) / box.h, p[2], p[3]]) : null;
}
