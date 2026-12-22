/* The eyes: what the checks say, frame by frame and over time (pure, runs in Node).

   verdicts(frame) turns one frame (the body's measures, the cello, the bow, the sound) into a verdict per check:
   'ok', 'fix' or 'unsure', with the number it rests on. A Coach keeps the last few seconds of verdicts and says
   something only when a verdict has held: a 'fix' must fill most of several seconds, it is said at most once in a
   while, and anything unclear is 'unsure' (nothing is said about it). The thresholds were set on the family's own
   pictures and films (tests/unit/eyes), with a margin, so that good playing is never told to change.

   Checks (keys, lower case words as the bridge's facts.eyes and its cam:<check> evidence keys want them):
     tall      sitting tall: his head up over his shoulders, not slumped over the cello
     cello     the cello's lean while he plays: its neck towards his left shoulder, not over to his right, not lying over
     straight  a straight bow: parallel to the bridge as far as a camera in front can tell
     bowarm    the bow arm's level: the elbow off his side and not under the hand
     elbow     the left elbow up, not hanging at his side while the hand is on the neck
     level     his shoulders down and level (one not hunched up)
     feet      both feet on the floor, apart, not crossed (only when his feet are in view)
   Round 6 (his teacher's point: he pushes the cello away to look at his left hand):
     away      the cello kept close, its back against his chest (the side camera)
     look      eyes off the left hand: the head not turned and bent towards it while he plays (front)
     home      the left hand at home in first position, not crept down the neck, while a fingered note sounds (front)
     hand      the left hand's frame: round fingers, not flat on the neck (MediaPipe hands on a crop of the hand)
   Which string or which note is never claimed: the sound knows those.
   In a warm up hand drill (drill.js) the checks that wait for a note are judged from the pose alone, where the pose
   shows the hand where the drill puts it; a played take (no drill) is judged exactly as before. */
import { wrap } from './body.js';
import { headForward, backLean } from './view.js';
import { DRILLS, drillOf } from './drill.js';

export const KEYS = Object.freeze(['tall', 'cello', 'straight', 'bowarm', 'elbow', 'level', 'feet', 'away', 'look', 'home', 'hand']);

/** The numbers each verdict rests on (docs/api/eyes.md says where they come from). */
export const LIMITS = Object.freeze({
  tall: { fix: 0.2, ok: 0.3 },                 // headUp, shoulder widths: tall 0.6 to 0.75, looking at the bow 0.34, slumped -0.16 to 0.15
  cello: { right: -12, over: 40, okLo: -6, okHi: 32 }, // degrees from straight up in the picture, + towards his left; family -3 to 17
  straight: { margin: 12, okMargin: 8 },       // degrees beyond what a straight bow can look like (see bowOff)
  bowarm: { tucked: 20, under: 25, okTucked: 28, okUnder: 12 }, // upper arm out from his side (good 37 to 68); elbow below the hand (good -62 to 11)
  elbow: { fix: 7, ok: 12 },                   // left upper arm out from his side while the hand is up (good 15 to 40; hanging 8)
  level: { fix: 15, ok: 10 },                  // the shoulder line's tilt, degrees (films -2 to 3, good stills -11 to -6, a bow arm hunched up -21)
  feet: { together: 0.6, ok: 1 },              // ankles apart in hip widths (films 2 to 2.8); crossed legs always a fix
  away: { fix: 0.45, ok: 0.32 },               // side: chest to the cello's back in lengths of his back (family 0.22 and 0.23; pushed away, made, 0.69)
  look: { yaw: 0.35, down: 0.15, okYaw: 0.25 }, // head turned to his left (playing films 0.04 to 0.19; looking at his hand in the close ups 0.16 to 0.26) and bent down
  home: { fix: -0.45, ok: -0.25 },             // the left hand's height over his shoulders, shoulder widths (playing films -0.05 to 0.09)
  hand: { round: 22, okRound: 30, flat: 38, okFlat: 30 }, // finger bends, degrees. The knuckles tell: flat hand (close up) over 35 in 83% of looks; good hands under 35 always, close up and at laptop distance (max 34). Round fingers at a laptop's distance read 26 to 42, so roundness alone tells little
});

const V = (state, value, why = '') => ({ state, value, why });
const UNSURE = (why) => V('unsure', null, why);

/**
 * A straight bow, from the bow's angle and the cello's lean in the picture. A cello that leans in the picture may be
 * rolled over (then a straight bow tilts with it) or turned (then a straight bow stays level), and a camera in front
 * cannot tell which: so a bow is only called crooked when it is crooked either way.
 * @param {number} bowAngle degrees, + rising to the picture's right (towards the tip, for a bow seen from the front)
 * @param {number} lean the strings' lean, degrees from straight up, + to the picture's right
 * @param {number} margin degrees
 * @returns {{dev: number, side: 'up'|'down'|''}} dev: degrees outside the range a straight bow can take (0 inside);
 *   side 'up': the tip is higher than a straight bow (towards the fingerboard), 'down': lower (towards the bridge)
 */
export function bowOff(bowAngle, lean, margin) {
  const lo = Math.min(0, -lean) - margin, hi = Math.max(0, -lean) + margin, a = wrap(bowAngle);
  if (a > hi) return { dev: a - hi, side: 'up' };
  if (a < lo) return { dev: lo - a, side: 'down' };
  return { dev: 0, side: '' };
}

/**
 * Verdicts for one frame.
 * @param {object} f {frame: framing(), m: measures(), b: body, bow: findBow() (with .cross when it crossed the strings), lean: the cello's lean (smoothed) or null,
 *                    sounding: true | false | null (null: not known), fingered: true when the note sounding is not an
 *                    open string, gap: vision.sideGap's gap (side camera), hand: hands.handFrame() of his left hand,
 *                    drill: a warm up drill's key (drill.js DRILLS) or none, rest: drill.js HandRest's {at, still}}
 * @returns {Object<string, {state: 'ok'|'fix'|'unsure', value: number|null, why: string}>}
 */
export function verdicts(f) {
  const out = {}; for (const k of KEYS) out[k] = UNSURE('view');
  if (!f || !f.frame || !f.frame.ok || !f.m || !f.b) return out;
  const { m, b } = f, vis = (...ps) => ps.every((p) => p && p.v >= 0.75), L = LIMITS;
  // a warm up drill (drill.js): its own checks from the pose alone, while the hand is where the drill puts it
  const D = f.drill ? DRILLS[drillOf(f.drill)] || null : null, wants = (k) => !!(D && D.checks.includes(k));
  const atPlace = !!(D && f.rest && f.rest.at), resting = !!(atPlace && f.rest.still);
  // sitting tall
  if (vis(b.nose, b.lShoulder, b.rShoulder)) {
    const h = m.headUp;
    out.tall = h < L.tall.fix ? V('fix', h, 'slump') : h >= L.tall.ok ? V('ok', h) : UNSURE('between');
  }
  // the cello's lean, while he plays (a cello put down or being lifted into place is not wrong)
  const lean = typeof f.lean === 'number' ? f.lean : null;
  // without the room's listening, he counts as playing only while the bow is seen crossing the cello's strings; in a
  // drill only while a note is heard and the drill bows it (a pluck, or a bow held still across the cello, is not)
  const bowing = D ? D.bow && f.sounding === true : f.sounding === true || (f.sounding == null && !!(f.bow && f.bow.ok && f.bow.cross));
  if (!bowing) out.cello = UNSURE('quiet');
  else if (lean != null) {
    out.cello = lean < L.cello.right ? V('fix', lean, 'right') : lean > L.cello.over ? V('fix', lean, 'over')
      : lean >= L.cello.okLo && lean <= L.cello.okHi ? V('ok', lean) : UNSURE('between');
  } else out.cello = UNSURE('cello');
  // the bow and the bow arm: only while he bows (a note sounds; or, when the sound is not known, the bow is seen)
  if (!bowing) { out.straight = UNSURE('quiet'); out.bowarm = UNSURE('quiet'); }
  else {
    if (f.bow && f.bow.ok && lean != null) {
      const off = bowOff(f.bow.angle, lean, L.straight.margin), near = bowOff(f.bow.angle, lean, L.straight.okMargin);
      out.straight = off.dev > 0 ? V('fix', off.dev, off.side) : near.dev === 0 ? V('ok', 0) : UNSURE('between');
    } else out.straight = UNSURE(f.bow && f.bow.ok ? 'cello' : 'bow');
    if (vis(b.rShoulder, b.rElbow, b.rWrist)) {
      const tucked = m.rUpper < L.bowarm.tucked, under = m.rFore > L.bowarm.under;
      out.bowarm = tucked || under ? V('fix', tucked ? m.rUpper : m.rFore, tucked ? 'tucked' : 'under')
        : m.rUpper >= L.bowarm.okTucked && m.rFore <= L.bowarm.okUnder ? V('ok', m.rUpper) : UNSURE('between');
    }
  }
  // shoulders level (the laptop stands level on its table, so the picture's level is the room's)
  if (vis(b.lShoulder, b.rShoulder)) {
    const a = Math.abs(m.shoulderTilt);
    out.level = a > L.level.fix ? V('fix', m.shoulderTilt, 'tilt') : a < L.level.ok ? V('ok', m.shoulderTilt) : UNSURE('between');
  }
  // feet, only when they are in view
  if (m.feetGap == null) out.feet = UNSURE('feet');
  else out.feet = m.feetCrossed ? V('fix', m.feetGap, 'crossed') : m.feetGap < L.feet.together ? V('fix', m.feetGap, 'together') : m.feetGap >= L.feet.ok ? V('ok', m.feetGap) : UNSURE('between');
  // round 6. The cello kept close (the side camera; f.gap from vision.sideGap), while he plays (or hugs it, in a drill)
  if (typeof f.gap === 'number' && (f.sounding !== false || wants('away'))) out.away = f.gap > L.away.fix ? V('fix', f.gap, 'away') : f.gap < L.away.ok ? V('ok', f.gap) : UNSURE('between');
  else out.away = UNSURE(typeof f.gap === 'number' ? 'quiet' : 'side');
  // eyes off the left hand, while he plays (or, in eyes on the star, while his hand is at its place on the neck): the
  // head turned towards his left hand and bent down
  const looking = f.sounding === true || (wants('look') && atPlace);
  if (looking && vis(b.nose, b.lEar, b.rEar) && typeof m.yaw === 'number') {
    out.look = m.yaw >= L.look.yaw && m.noseEar >= L.look.down ? V('fix', m.yaw, 'hand') : m.yaw < L.look.okYaw ? V('ok', m.yaw) : UNSURE('between');
  } else out.look = UNSURE(looking ? 'head' : wants('look') ? 'rest' : 'quiet');
  // the left hand at home and its frame: only while a fingered note sounds (the sound says so; an open string leaves
  // the hand free), or, in a hand drill, while the hand rests at its place on the neck
  const homeNow = f.fingered === true || (wants('home') && resting), handNow = f.fingered === true || (wants('hand') && resting);
  if (homeNow && vis(b.lShoulder, b.lWrist)) out.home = m.lHandUp < L.home.fix ? V('fix', m.lHandUp, 'crept') : m.lHandUp > L.home.ok ? V('ok', m.lHandUp) : UNSURE('between');
  else out.home = UNSURE(homeNow ? 'hand' : wants('home') ? 'rest' : 'open');
  if (handNow && f.hand && typeof f.hand.round === 'number') {
    const h = f.hand; out.hand = h.round < L.hand.round || h.flat > L.hand.flat ? V('fix', h.round, 'flat') : h.round >= L.hand.okRound && h.flat <= L.hand.okFlat ? V('ok', h.round) : UNSURE('between');
  } else out.hand = UNSURE(handNow ? 'hand' : wants('hand') ? 'rest' : 'open');
  // the left elbow, while his left hand is up on the neck (in a drill, only while it is at its place there: the hand
  // frame starts on his right shoulder)
  if (D && !atPlace) out.elbow = UNSURE('rest');
  else if (vis(b.lShoulder, b.lElbow, b.lWrist)) {
    const up = m.lHandUp > -0.7 && m.lFore > 20;
    out.elbow = !up ? UNSURE('hand') : m.lUpper < L.elbow.fix ? V('fix', m.lUpper, 'low') : m.lUpper >= L.elbow.ok ? V('ok', m.lUpper) : UNSURE('between');
  }
  return out;
}

/** Sitting tall from the side ("proud chest"): degrees his head has gone forward of his back's line, and his back's lean forward. */
export const SIDE_TALL = Object.freeze({ fix: 25, ok: 12, lean: 20, okLean: 10 });   // the family's side stills: tall -5 and 0, slumped 40 and 12

/**
 * Verdicts for one look, made only where the view can measure them (view.js): a check its view cannot measure is
 * 'unsure' with why 'view:<name>'. Seen from the side, sitting tall is judged from how far his head is forward of
 * his back instead.
 * @param {object} f as verdicts()
 * @param {{view: string, can: object}} vw viewOf(f.b)
 */
export function viewVerdicts(f, vw) {
  const v = verdicts(f);
  for (const k of KEYS) if (!vw || !vw.can[k]) v[k] = { state: 'unsure', value: null, why: 'view:' + (vw ? vw.view : 'nobody') };
  if (vw && vw.view === 'side' && vw.can.tall) {
    // "proud chest" from the side: the head not forward of his back, and the back not leaning over the cello
    const fwd = headForward(f.b), lean = backLean(f.b);
    v.tall = fwd == null ? { state: 'unsure', value: null, why: 'hips' }
      : fwd > SIDE_TALL.fix || (lean != null && lean > SIDE_TALL.lean) ? { state: 'fix', value: fwd, why: 'slump' }
      : fwd < SIDE_TALL.ok && (lean == null || lean < SIDE_TALL.okLean) ? { state: 'ok', value: fwd, why: '' } : { state: 'unsure', value: fwd, why: 'between' };
  }
  return v;
}

/** The reasons a check had nothing to judge at a look (not unclear: nothing was there to see). */
export const NEUTRAL = Object.freeze(new Set(['quiet', 'open', 'rest']));

/** How long a verdict must hold before it is told (seconds), per check. */
export const HOLD = Object.freeze({ tall: 5, cello: 4, straight: 2, bowarm: 3, elbow: 4, level: 5, feet: 5, away: 4, look: 3, home: 3, hand: 3 });

/**
 * Tells things rarely: a check's state changes only when its verdicts have held, a remark to change something
 * ('fix') comes at most once every `gap` seconds (any check), the same one not again for `again` seconds, and
 * nothing in the first `settle` seconds. Feed it every frame; it returns the changes to tell. It also counts, for
 * the take's facts, how long each check could be judged and how much of that time it was right.
 */
export class Coach {
  constructor({ gap = 20, again = 90, settle = 3, hold = HOLD, window = 1.5 } = {}) {
    this.o = { gap, again, settle, hold, window };
    this.t0 = null; this.tLast = null; this.lastFix = -Infinity;
    this.hist = {}; this.state = {}; this.saidFix = {};
    for (const k of KEYS) { this.hist[k] = []; this.state[k] = 'unsure'; this.saidFix[k] = -Infinity; }
    this.lapStart();
  }
  /** Start counting afresh for a take (the told states and the quiet times carry on). */
  lapStart(t = null) { this.lap = { t0: t, t1: t, view: 0, checks: {} }; for (const k of KEYS) this.lap.checks[k] = { ok: 0, fix: 0, judged: 0, n: 0, said: [] }; }
  /**
   * @param {Object<string, {state, value, why}>} v this frame's verdicts
   * @param {number} t seconds, on a clock that only goes forward
   * @param {boolean} [viewOk] the picture was good enough this frame (for the facts)
   * @returns {{key, state, why, value, from}[]} the checks whose told state changed now
   */
  step(v, t, viewOk = true) {
    if (this.t0 == null) this.t0 = t;
    const dt = this.tLast == null ? 0 : Math.max(0, Math.min(3, t - this.tLast)); this.tLast = t;   // a longer gap (a hidden page) counts as 3 s
    const lap = this.lap; if (lap.t0 == null) lap.t0 = t; lap.t1 = t; if (viewOk) lap.view += dt;
    const changes = [];
    for (const k of KEYS) {
      const h = this.hist[k], hold = this.o.hold[k] || 3, x = v[k] || { state: 'unsure' };
      const c = lap.checks[k]; if (x.state !== 'unsure') { c.judged += dt; c.n++; if (x.state === 'ok') c.ok += dt; else c.fix += dt; }
      // a moment with nothing to judge (no note, an open string for the left hand, or in a drill the hand not yet at
      // its place) neither helps nor breaks a run
      if (x.state === 'unsure' && NEUTRAL.has(x.why) && h.length) continue;
      if (h.length && t - h[h.length - 1].t > 10) h.length = 0;   // a long gap (the page was hidden): start again
      h.push({ t, s: x.state, why: x.why, value: x.value });
      // the last `hold` seconds, and the one look before them; on a slow computer at least the last three looks
      while (h.length > 3 && h[1].t <= t - hold) h.shift();
      const span = h.length ? t - h[0].t : 0, n = h.length, cnt = (s) => h.filter((e) => e.s === s).length;
      let recent = h.filter((e) => e.t >= t - this.o.window); if (recent.length < 3) recent = h.slice(-3);
      const okRecent = recent.filter((e) => e.s === 'ok').length / recent.length;
      let next = this.state[k];
      if (n >= 3 && span >= hold * 0.9 && cnt('fix') / n >= 0.8) next = 'fix';
      else if (recent.length >= 3 && okRecent >= 0.8 && t - recent[0].t <= Math.max(this.o.window, 8)) next = 'ok';
      else if (n >= 2 && span >= Math.min(hold, 2) && cnt('unsure') / n >= 0.6) next = 'unsure';
      if (next === this.state[k]) continue;
      if (next === 'fix') {
        if (t - this.t0 < this.o.settle || t - this.lastFix < this.o.gap || t - this.saidFix[k] < this.o.again) continue; // not now; it is looked at again next frame
        this.lastFix = t; this.saidFix[k] = t;
      }
      const whys = h.filter((e) => e.s === next).map((e) => e.why), why = whys.length ? mode(whys) : '';
      const vals = h.filter((e) => e.s === next && typeof e.value === 'number').map((e) => e.value).sort((a, b) => a - b);
      if (next === 'fix' && why && !c.said.includes(why)) c.said.push(why);
      changes.push({ key: k, state: next, why, value: vals.length ? vals[vals.length >> 1] : null, from: this.state[k] });
      this.state[k] = next;
    }
    return changes;
  }
  /**
   * The facts for the bridge (docs/api/bridge.md, facts.eyes) since lapStart: numbers only.
   * @returns {{secs: number, seen: number, checks: {key, ok, seen, n}[], evidence: string[]}}
   */
  facts() {
    const lap = this.lap, total = lap.t0 == null ? 0 : Math.max(0, lap.t1 - lap.t0), r2 = (x) => Math.round(x * 100) / 100;
    const checks = [], evidence = [];
    for (const k of KEYS) {
      const c = lap.checks[k];
      checks.push({ key: k, ok: c.judged > 0 ? r2(c.ok / c.judged) : null, seen: total > 0 ? r2(Math.min(1, c.judged / total)) : 0, n: c.n });
      // a key means it was seen clearly: right for most of a good while, or told to change
      if (c.judged >= 3 && c.ok / c.judged >= 0.8) evidence.push('cam:' + k);
      for (const w of c.said) evidence.push('cam:' + k + ':' + w);
    }
    return { secs: Math.round(lap.view * 10) / 10, seen: total > 0 ? r2(Math.min(1, lap.view / total)) : 0, checks, evidence };
  }
}
function mode(a) { const c = new Map(); let best = a[0], bn = 0; for (const x of a) { const n = (c.get(x) || 0) + 1; c.set(x, n); if (n > bn) { bn = n; best = x; } } return best; }
