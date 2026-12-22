/* The eyes during a warm up hand drill (round 6, the drills of A6's content/handdrills.js and A8b's room/js/tasks/hand.js).

   A drill has no notes to listen for (hand frame, thumb buddy, finger taps, cello hug) or only a few (eyes on the
   star, slide home), so the checks that wait for a note (the left hand's frame and its place, the cello kept close,
   the eyes off the hand) would never be judged. Told it is a drill, the eyes judge those checks from the pose alone,
   but only when the pose shows the hand where the drill puts it:

     frame, thumb, taps, slide   hand and home, while his left hand rests at its place on the neck (in front of his
                                 left shoulder, at about its height, the forearm up, still for a second): not while it
                                 is on his right shoulder (the first half of the hand frame), in his lap, or sliding
     star                        look, while his left hand is at its place on the neck (no note needed)
     hug                         away (the side camera), with no note

   In a drill nothing is taken for bowing unless a note is heard and the drill bows (slide home): a plucked note or a
   bow seen lying across the cello judges no bow check. The other checks are judged as in any take. Which string and
   which note are never claimed. A take filmed in a drill carries the drill and its own checks version
   (`DRILL_VERSION`), so its moments and the grown ups' taps on them are kept apart from a played take's. Pure; runs
   in Node. */

/** The checks each drill makes from the pose alone, and whether its notes are bowed. */
export const DRILLS = Object.freeze({
  frame: Object.freeze({ checks: Object.freeze(['hand', 'home']), bow: false }),
  thumb: Object.freeze({ checks: Object.freeze(['hand', 'home']), bow: false }),
  taps: Object.freeze({ checks: Object.freeze(['hand', 'home']), bow: false }),
  slide: Object.freeze({ checks: Object.freeze(['hand', 'home']), bow: true }),
  star: Object.freeze({ checks: Object.freeze(['look']), bow: false }),
  hug: Object.freeze({ checks: Object.freeze(['away']), bow: false }),
});

/** A drill's key made safe: one of DRILLS, or null (a played take). */
export const drillOf = (k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(DRILLS, k) ? k : null);

/**
 * Where his left hand rests while he plays, in his own frame (shoulder widths from the middle of his shoulders):
 * `out` along his shoulders towards his left (his left shoulder is 0.5), `up` above the shoulders' line, and the
 * forearm's rise (`fore`, degrees: the elbow below the hand). The family's playing films and stills: out 0.46 to 0.62,
 * up -0.16 to 0.09, forearm 51 to 75; the hand on his right shoulder is about -0.5 out, in his lap about -1.4 up (the
 * lower edge, -0.7, is the elbow check's, so a hand crept down the neck is still at its place for `home` to judge).
 * `still`: how far the hand may wander in `win` seconds and still be resting (playing films at most 0.11 in 1 s;
 * bringing the hand from his lap to the neck 1.2 to 1.6).
 */
export const PLACE = Object.freeze({ out: [0.2, 1.0], up: [-0.7, 0.4], fore: 20, still: 0.25, win: 1 });

/** The left hand in his own frame (see PLACE), or null when the wrist is not seen clearly. */
export function handPlace(b) {
  if (!b || !b.lWrist || !(b.lWrist.v >= 0.75) || !(b.lElbow && b.lElbow.v >= 0.5) || !(b.sw > 0)) return null;
  const up = b.up, sm = b.shoulderMid, across = { x: -up.y, y: up.x }, p = b.lHand;
  const along = (q) => ((q.x - sm.x) * up.x + (q.y - sm.y) * up.y) / b.sw;
  // the forearm's rise, as body.js measures it (+ when the elbow is below the hand)
  const dx = b.lElbow.x - b.lWrist.x, dy = b.lElbow.y - b.lWrist.y, a = dx * across.x + dy * across.y, u = dx * up.x + dy * up.y;
  return { out: ((p.x - sm.x) * across.x + (p.y - sm.y) * across.y) / b.sw, up: along(p), fore: (Math.atan2(-u, Math.abs(a)) * 180) / Math.PI };
}

/**
 * Follows his left hand through a drill, look by look: is it at its place on the neck, and resting there?
 *   const rest = new HandRest(); ... const r = rest.add(t, body);   // {at, still, place}
 * `at`: the hand is where it rests while he plays (PLACE); `still`: and it has stayed within PLACE.still for the last
 * PLACE.win seconds (on a slow computer, its last two looks however far apart). Both null when the hand
 * is not seen.
 */
export class HandRest {
  constructor(place = PLACE) { this.P = place; this.hist = []; }
  reset() { this.hist.length = 0; }
  add(t, b) {
    const P = this.P, q = handPlace(b);
    if (!q || !Number.isFinite(t)) { this.hist.length = 0; return { at: null, still: null, place: null }; }
    const at = q.out >= P.out[0] && q.out <= P.out[1] && q.up >= P.up[0] && q.up <= P.up[1] && q.fore > P.fore;
    const h = this.hist; if (h.length && t - h[h.length - 1].t > 2) h.length = 0;   // (a long gap: start again)
    h.push({ t, out: q.out, up: q.up, at });
    while (h.length > 2 && h[1].t <= t - P.win) h.shift();
    const span = t - h[0].t, all = h.every((x) => x.at);
    const wander = Math.hypot(Math.max(...h.map((x) => x.out)) - Math.min(...h.map((x) => x.out)), Math.max(...h.map((x) => x.up)) - Math.min(...h.map((x) => x.up)));
    return { at, still: at && all && span >= P.win * 0.9 && wander <= P.still, place: q };
  }
}
