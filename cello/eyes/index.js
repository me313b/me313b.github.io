/* The eyes: the practice room's camera. Two ways in:

   eyes.film(opts)          we simply record (round 4): opens the camera once, quietly, never shows the picture and
                            never says a word about the camera; finds him wherever he is (auto framing), works out the
                            view, and for every judged take gives a pose timeline on the sound's clock and a small
                            video of the crop round him, for Nova. take() / stop() per take.
   eyes.mirror(host, opts)  the camera mirror (round 2): he sees himself, with calm guides, and gentle checks.

   The pose model (MediaPipe Pose) loads only when the camera opens, from the room's own address. Nothing is stored
   here and nothing is sent anywhere: the picture goes from the camera to this page's model and encoder, and the take's
   results go only into the hub page on this laptop. Nothing here throws to the caller, and no promise rejects.
   See docs/api/eyes.md. */
import { bodyFrom, framing, measures } from './body.js';
import { findCello, findBow, grey, sideGap } from './vision.js';
import { openHands, handBox, handFrame, HAND_CROP, HandCarry } from './hands.js';
import { openFace, faceBox, headFrom, FACE_CROP } from './face.js';
import { viewVerdicts, Coach, KEYS } from './checks.js';
import { viewOf } from './view.js';
import { AutoFrame, CROP_ASPECT, toCrop } from './autoframe.js';
import { Timeline } from './timeline.js';
import { ClipRecorder, ClipWorker, workerClipPossible, CLIP, decodeClip, fullConfig } from './clip.js';
import { wordsFor, setupWords } from './words.js';
import { openPose, openPoseClose, canRun } from './model.js';
import { drawGuides, drawSetup } from './guides.js';
import { personBox } from './autoframe.js';
import { DRILLS, drillOf, HandRest } from './drill.js';

export { KEYS } from './checks.js';
export { decodeClip, clipSupported, CLIP } from './clip.js';
export { CHECKS_VERSION, DRILL_VERSION } from './timeline.js';
export { DRILLS } from './drill.js';
export { cameraSaw, setupWords } from './words.js';
export { snapshots, regionAt, SNAP_CHECKS } from './stills.js';
export { frameAt } from './clip.js';

const WORK_H = 480, WORK_W = Math.round(WORK_H * CROP_ASPECT);   // the crop round him, as the cello and bow finders see it
const MIN_GAP_MS = 110;      // at most about nine looks a second
// round 8: while a take is filmed from the front, as many looks as the computer can give without holding the page for
// more than about three fifths of the time, up to every picture the camera takes: a short glance at his left hand then falls
// in several looks, not one
const FAST_GAP_MS = 30, FAST_SHARE = 1.6, FINE_HZ = 20, FINE_RATE = 14;
const STYLE_ID = 'cs-eyes-style';
const MESSAGES = Object.freeze({
  unsupported: 'The camera works in Chrome when the practice room is opened from its web address.',
  denied: 'The camera is not allowed for this page. Allow it in the browser\u2019s address bar, then try again.',
  'no-camera': 'No camera was found on this computer.',
  busy: 'The camera is busy in another app or tab.',
  failed: 'The camera did not start.',
  model: 'The camera works, but the checks could not start on this computer.',
});

/** Can the camera be offered here? (Chrome, the room served from a web address.) */
export function supported() { return canRun(); }

function el(tag, cls) { const e = document.createElement(tag); if (cls) e.className = cls; return e; }
const safe = (fn, ...a) => { try { return fn && fn(...a); } catch (err) { try { console.warn('eyes', err); } catch { /* none */ } return undefined; } };
const med = (a) => { const c = a.slice().sort((x, y) => x - y); return c[c.length >> 1]; };
/** The cello's lean, steadied: the middle of the last few readings (two seconds of them, or the last three on a slow
    computer), and none when the latest is more than two seconds old. */
export function leanOf(leans, t) {
  if (!leans.length || t - leans[leans.length - 1][0] > 2) return null;
  const recent = leans.filter((x) => x[0] >= t - 2), use = recent.length >= 3 ? recent : leans.slice(-3);
  return use.length >= 2 ? med(use.map((x) => x[1])) : null;
}

function errorCode(err) {
  const n = err && err.name;
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'denied';
  if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError') return 'no-camera';
  if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'busy';
  return 'failed';
}
const fail = (code) => ({ ok: false, code, message: MESSAGES[code] || MESSAGES.failed });

async function openCamera(extra) {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: false, video: Object.assign({ facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, extra || {}) }) };
  } catch (err) { return { code: errorCode(err) }; }
}

/**
 * The watcher both ways share: the model on the whole camera picture, auto framing, the view, the cello and bow in
 * the crop, and every check's verdict for this look. Each look goes to onLook(look).
 */
const OPEN_STRINGS = [36, 43, 50, 57];   // C2, G2, D3, A3
function watcher(video, { complexity, onLook, onModel, key = 'front', hands = false, face = false, faceWhen = null, fastWhen = null, onGlimpse = null }) {
  const S = { stopped: false, pose: null, busy: false, last: 0, handle: 0, raf: 0, frames: 0, ms: 0, lastMs: 0, leans: [], frame: null, sounding: null, fingered: null, rvfc: false, hands: null, handsLoading: false, handLooks: 0, glBox: null, glAt: 0, glMs: 0, lastG: 0, drill: null, rest: new HandRest(), carry: new HandCarry(), face: null, faceLoading: false };
  const hcan = hands ? (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(HAND_CROP, HAND_CROP) : Object.assign(el('canvas'), { width: HAND_CROP, height: HAND_CROP })) : null;
  const hctx = hcan ? hcan.getContext('2d') : null;
  const fcan = face ? (typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(FACE_CROP, FACE_CROP) : Object.assign(el('canvas'), { width: FACE_CROP, height: FACE_CROP })) : null, fctx = fcan ? fcan.getContext('2d') : null;
  const work = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(WORK_W, WORK_H) : Object.assign(el('canvas'), { width: WORK_W, height: WORK_H });
  const wctx = work.getContext('2d', { willReadFrequently: true }), g = new Float32Array(WORK_W * WORK_H);
  let auto = null;

  openPose({ complexity, key }).then((p) => { if (S.stopped) { p.close(); return; } S.pose = p; safe(onModel, true); schedule(); },
    (err) => { safe(() => console.warn('eyes: the pose model did not load', err)); if (!S.stopped) safe(onModel, false); });

  // every camera frame, with the time it was taken (Chrome gives capture times for a camera)
  // (a browser that does not give frames of a picture it is not showing: after 0.6 s without one, every animation
  // frame instead, timed by the clock)
  S.useRvfc = typeof video.requestVideoFrameCallback === 'function'; S.lastCb = performance.now();
  function schedule() {
    if (S.stopped) return;
    if (S.useRvfc) { S.handle = video.requestVideoFrameCallback(onFrame); if (!S.rvfc && !S.dog) S.dog = setTimeout(() => { if (!S.stopped && !S.rvfc) { S.useRvfc = false; safe(() => video.cancelVideoFrameCallback(S.handle)); schedule(); } }, 1500); }
    else S.raf = requestAnimationFrame((now) => onFrame(now, null));
  }
  function onFrame(now, meta) {
    if (S.stopped) return;
    S.lastCb = performance.now(); if (meta) S.rvfc = true;
    schedule();
    const cap = meta && Number.isFinite(meta.captureTime) ? meta.captureTime : meta && Number.isFinite(meta.expectedDisplayTime) ? meta.expectedDisplayTime - 33 : performance.now() - 33;
    S.frame = { perf: cap, sure: !!(meta && Number.isFinite(meta.captureTime)) };
    safe(api.onFrame, S.frame);
    const t = performance.now();
    // a look takes the page for a while (the model runs here): on a slow computer look less often, so the video's
    // frames still get their turn
    const during = !!fastWhen && safe(fastWhen) === true;
    // round 8: between two looks of his body, his head alone (the face reader on the place his face was last found): a
    // small, quick job, so a short glance at his left hand falls in several readings even when the body model is slow
    const glimpsing = during && !!S.face && !!S.glBox && t - S.glAt < 450 && (S.glMs || 0) <= 30;
    if (glimpsing && !S.busy && t - S.lastG >= 30 && t - S.last >= 25 && t - S.last < Math.max(MIN_GAP_MS, Math.min(1500, 2 * S.lastMs)) && video.readyState >= 2 && !document.hidden) {
      S.busy = true; S.lastG = t;
      glimpse(S.frame).catch(() => {}).finally(() => { S.busy = false; });
      return;
    }
    const quick = during && !glimpsing && S.lastMs > 0 && S.lastMs <= 45;   // (no face to read between looks: whole looks faster; a slow computer keeps the old, gentler pace)
    if (S.busy || t - S.last < (quick ? Math.max(FAST_GAP_MS, Math.min(1500, FAST_SHARE * S.lastMs)) : Math.max(MIN_GAP_MS, Math.min(1500, 2 * S.lastMs))) || video.readyState < 2 || !video.videoWidth || document.hidden) return;
    S.last = t; S.busy = true;
    look(S.frame).catch((err) => safe(() => console.warn('eyes', err))).finally(() => { S.busy = false; });
  }

  async function glimpse(fr) {
    const t0 = performance.now(), fb = S.glBox, f = S.face; if (!fb || !f || S.stopped) return;
    fctx.fillStyle = '#000'; fctx.fillRect(0, 0, FACE_CROP, FACE_CROP); fctx.drawImage(video, fb.x, fb.y, fb.w, fb.h, 0, 0, FACE_CROP, FACE_CROP);
    const fl = await f.send(fcan); if (S.stopped) return;
    const head = fl ? headFrom(fl) : null; if (head) head.box = fb;
    S.glMs = performance.now() - t0; S.lastG = performance.now();
    safe(onGlimpse, { perf: fr.perf, head });
  }

  async function look(fr) {
    const tStart = performance.now();
    const lm = await S.pose.send(video);
    if (S.stopped) return;
    const t0 = performance.now(), CW = video.videoWidth, CH = video.videoHeight;
    if (!auto || auto.W !== CW || auto.H !== CH) auto = new AutoFrame(CW, CH);
    const bCam = lm ? bodyFrom(lm, CW, CH) : null, box = auto.update(bCam, fr.perf / 1000);
    // the crop round him, at the finders' size; the landmarks moved into it
    wctx.drawImage(video, box.x, box.y, box.w, box.h, 0, 0, WORK_W, WORK_H);
    const img = wctx.getImageData(0, 0, WORK_W, WORK_H);
    const lmCrop = toCrop(lm, box, CW, CH);
    // the view from the camera's own picture (what its edges cut off), the measures in the crop
    const b = lmCrop ? bodyFrom(lmCrop, WORK_W, WORK_H) : null, frame = framing(b), vw = viewOf(bCam);
    let light = 0; for (let i = 0; i < img.data.length; i += 4 * 97) light += img.data[i] + img.data[i + 1] + img.data[i + 2]; light /= (img.data.length / (4 * 97)) * 3;
    const dark = light < 38;
    let cello = null, bow = null, m = null;
    if (b && !dark && (vw.can.cello || vw.can.straight)) {
      grey(img, g); cello = findCello(img, b, g);
      if (cello.ok && (!S.leans.length || fr.perf / 1000 - S.leans[S.leans.length - 1][0] >= 0.09)) S.leans.push([fr.perf / 1000, cello.angle]);   // (its lean is steadied over the same span however fast the looks come)
      bow = findBow(img, b, cello, g);
    }
    while (S.leans.length && (S.leans[0][0] < fr.perf / 1000 - 6 || S.leans.length > 7)) S.leans.shift();
    if (frame.ok && !dark) m = measures(b);
    // round 6: from the side, how far the cello's back is from his chest
    const gap = b && !dark && vw.can.away ? sideGap(img, b) : null;
    // a warm up drill: where his left hand is (at its place on the neck, and resting there?)
    const drill = S.drill, D = drill ? DRILLS[drill] : null;
    const rest = D ? S.rest.add(fr.perf / 1000, m ? b : null) : null;
    // round 6: the left hand's frame, while a fingered note sounds or a hand drill has the hand at its place (the hand
    // model loads the first time either happens); every other look, so the page is not held twice as long
    let hand = null, handRan = false;
    if (hands && b && !dark && vw.can.hand && (S.fingered === true || (D && D.checks.includes('hand') && rest && rest.at))) {
      if (!S.hands && !S.handsLoading) { S.handsLoading = true; openHands({ key: 'film:' + key }).then((h) => { if (S.stopped) h.close(); else S.hands = h; }, (err) => safe(() => console.warn('eyes: the hand model did not load', err))); }
      const hb = S.hands && (S.handLooks++ % 2 === 0) ? handBox(bCam) : null;
      if (hb) {
        hctx.fillStyle = '#000'; hctx.fillRect(0, 0, HAND_CROP, HAND_CROP);
        hctx.drawImage(video, hb.x, hb.y, hb.w, hb.h, 0, 0, HAND_CROP, HAND_CROP);
        const hl = await S.hands.send(hcan); handRan = true;
        if (S.stopped) return;
        hand = hl ? handFrame(hl.map((q) => [q[0] * HAND_CROP, q[1] * HAND_CROP, q[2] * HAND_CROP])) : null;
        if (hand) { hand.box = hb; hand.points = hl; }
        S.carry.seen(S.frames, hand, bCam);
      } else if (S.hands) hand = S.carry.carry(S.frames, bCam);   // (the look the model sits out: the frame one look ago, if the hand has not moved)
    }
    // round 7: his face, for where his head and eyes point, while he is seen from the front. Only while a take is being
    // filmed (`faceWhen`): between takes nothing reads it, and a third model in every look would hold the page for
    // nothing. On a computer where a look is already slow, the face model sits out the looks in which the hand model
    // ran, so no look carries all three (the assessment reads the nose and ears for those looks)
    let head = null;
    const slowLook = S.lastMs > 160;
    if (face && (!faceWhen || safe(faceWhen) === true) && !(slowLook && handRan) && b && !dark && (vw.view === 'front' || vw.view === 'partly' || vw.view === 'angled')) {
      if (!S.face && !S.faceLoading) { S.faceLoading = true; openFace({ key: 'film:' + key }).then((h) => { if (S.stopped) h.close(); else S.face = h; }, (err) => safe(() => console.warn('eyes: the face model did not load', err))); }
      const fb = S.face ? faceBox(bCam) : null;
      if (fb) {
        fctx.fillStyle = '#000'; fctx.fillRect(0, 0, FACE_CROP, FACE_CROP); fctx.drawImage(video, fb.x, fb.y, fb.w, fb.h, 0, 0, FACE_CROP, FACE_CROP);
        const fl = await S.face.send(fcan); if (S.stopped) return;
        head = fl ? headFrom(fl) : null; if (head) { head.box = fb; S.glBox = fb; S.glAt = performance.now(); }
      }
    }
    const lean = leanOf(S.leans, fr.perf / 1000);
    const v = viewVerdicts({ frame: dark ? { ok: false, why: 'dark' } : frame, m, b, bow, lean, sounding: S.sounding, fingered: S.fingered, gap: gap && gap.ok ? gap.gap : null, hand, drill, rest }, dark ? { view: 'nobody', can: {} } : vw);
    S.frames++; S.ms += performance.now() - t0; S.lastMs = performance.now() - tStart;
    safe(onLook, { perf: fr.perf, timeSure: fr.sure, lm, box, cam: { w: CW, h: CH }, b, bCam, frame, view: dark ? 'nobody' : vw.view, can: vw.can, dark, cello, bow, lean, gap: gap && gap.ok ? gap.gap : null, hand, head, verdicts: v, sounding: S.sounding, fingered: S.fingered, drill, rest, work: { w: WORK_W, h: WORK_H } });
  }

  const api = {
    S,
    onFrame: null,
    // from the room's live listening: a bowed note sounding, and which (a fingered note, not an open string, lets the
    // left hand be judged); and, when given, the warm up drill being done (`drill`: a key of DRILLS, or null for none)
    hear(s) {
      if (!s) return;
      if ('drill' in s) { api.drill(s.drill); if (!('sounding' in s)) return; }
      if (typeof s.sounding === 'boolean') S.sounding = s.sounding;
      S.fingered = s.sounding === true && typeof s.midi === 'number' && Number.isFinite(s.midi) ? !OPEN_STRINGS.some((o) => Math.abs(s.midi - o) < 0.5) : s.sounding === false ? false : null;
    },
    drill(k) { const d = drillOf(k); if (d !== S.drill) { S.drill = d; S.rest.reset(); } },
    stop() { if (S.stopped) return; S.stopped = true; clearTimeout(S.dog); if (S.hands) safe(() => S.hands.close()); S.hands = null; if (S.face) safe(() => S.face.close()); S.face = null; safe(() => video.cancelVideoFrameCallback && video.cancelVideoFrameCallback(S.handle)); cancelAnimationFrame(S.raf); if (S.pose) safe(() => S.pose.close()); S.pose = null; },
  };
  return api;
}

/* ---------- we simply record ---------- */

/**
 * Open the camera quietly to film every judged take (round 4). Never shows the picture and never says anything.
 * @param {{onState?: (s: {phase: 'loading'|'watching'|'no-model'|'closed', view: string}) => void, complexity?: 0|1, video?: object}} [opts]
 * @returns {Promise<{ok: true, take(o: {clock: () => number}), close(), state(), hear(s)} | {ok: false, code, message}>}
 */
export async function film(opts = {}) {
  if (!supported()) return fail('unsupported');
  const role = opts.role === 'side' ? 'side' : 'front';
  const cam = await openCamera(Object.assign({}, opts.deviceId ? { deviceId: { exact: opts.deviceId }, facingMode: undefined } : {}, opts.video || {}));
  if (!cam.stream) return fail(cam.code);
  const stream = cam.stream, video = el('video');
  // round 8: the front camera at its sharpest, if it keeps its speed: his face and left hand are small in the picture, and
  // the face and hand readers are given their part of it at the camera's own sharpness. A camera that slows down for
  // the sharper picture goes back to the usual one
  if (role === 'front' && !opts.video) {
    const tr0 = stream.getVideoTracks()[0];
    if (tr0 && typeof tr0.applyConstraints === 'function') {
      try {
        const caps = typeof tr0.getCapabilities === 'function' ? tr0.getCapabilities() : null;
        if (!caps || !caps.width || caps.width.max >= 1920) {
          await tr0.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
          const st = tr0.getSettings ? tr0.getSettings() : {};
          if (Number.isFinite(st.frameRate) && st.frameRate < 24) await tr0.applyConstraints({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } });
        }
      } catch { safe(() => tr0.applyConstraints({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } })); }
    }
  }
  video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('aria-hidden', 'true');
  // in the page but not seen (a camera picture must be in the page for its frames to come)
  // (all but invisible, yet drawn, so Chrome hands over each camera frame with the time it was taken)
  video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.append(video); video.srcObject = stream;
  try { await video.play(); } catch { /* it starts when it can */ }
  const takes = new Set(); let closed = false, phase = 'loading', lastView = 'nobody';
  // the clips: one worker for the whole time the camera is open, fed straight by the camera (so the model on the page
  // cannot starve it); a browser without that films on the page instead
  const track = stream.getVideoTracks()[0], clipper = workerClipPossible() && track ? new ClipWorker(track) : null;
  const clipperReady = clipper ? clipper.open() : Promise.resolve(false);
  // round 9, the close look: the whole picture of every take from the front is filmed too (a second worker, fed by the
  // camera like the first), and kept in memory until the take has been gone through again, slowly, once he has stopped
  let full = null;
  const fullReady = role === 'front' && opts.close !== false && closeWanted() && clipper && track ? clipperReady.then(async (ok) => {
    if (!ok || closed) return false;
    const st = track.getSettings ? track.getSettings() : {}, o = await fullConfig(st.width || video.videoWidth, st.height || video.videoHeight);
    if (!o || closed) return false;
    const w = new ClipWorker(track, o); if (!(await w.open()) || closed) { w.close(); return false; }
    full = w; return true;
  }).catch(() => false) : Promise.resolve(false);
  const setPhase = (p) => { if (p === phase) return; phase = p; safe(opts.onState, { phase, view: lastView, role }); };
  safe(opts.onState, { phase, view: lastView, role });
  const W = watcher(video, {
    complexity: opts.complexity, key: role + ':' + (opts.deviceId || ''), hands: role === 'front' && opts.hands !== false, face: role === 'front' && opts.face !== false, faceWhen: () => takes.size > 0, fastWhen: role === 'front' ? () => takes.size > 0 : null,
    onModel: (ok) => setPhase(ok ? 'watching' : 'no-model'),
    onGlimpse: (g) => { for (const t of takes) t._glimpse(g); },
    onLook: (look) => { lastView = look.view; if (clipper) clipper.box(look.box, look.cam.w, look.cam.h); for (const t of takes) t._look(look); },
  });
  W.onFrame = (fr) => { for (const t of takes) t._frame(fr); };
  // the video's own beat, twelve a second, for when the frames' callbacks are late (a busy computer)
  const tick = setInterval(() => { if (!takes.size || (W.S.useRvfc && W.S.rvfc && performance.now() - W.S.lastCb < 150)) return; const fr = { perf: performance.now() - 33, sure: false }; for (const t of takes) t._frame(fr); }, Math.round(1000 / CLIP.fps));

  function take({ clock, drill = null } = {}) {
    // the audio clock at a camera frame: the clock now, less how long ago the frame was taken
    const toClock = (perf) => (typeof clock === 'function' ? clock() : performance.now() / 1000) - (performance.now() - perf) / 1000;
    // a warm up drill (drill.js): its checks are judged from the pose alone while this take runs
    const myDrill = drillOf(drill); if (myDrill) W.drill(myDrill);
    const endDrill = () => { if (myDrill && W.S.drill === myDrill) W.drill(null); };
    const tl = new Timeline({ cam: { w: video.videoWidth || 640, h: video.videoHeight || 360 }, crop: { w: CLIP.width, h: CLIP.height }, camera: role, drill: myDrill });
    const coach = new Coach(), startedAt = toClock(performance.now()); let done = false, lastBox = null, sure = 0, looks = 0, recOk = false, lastS = null, glimpses = 0;
    const inWorker = !!clipper, clipId = inWorker ? clipper.take() : null, rec = inWorker ? null : new ClipRecorder();
    const opening = inWorker ? clipperReady : rec.open().then((ok) => { recOk = ok; return ok; });
    // (the whole picture, for the close look; and what the live looks knew that the film does not hold: what was heard,
    // and where the crop round him was)
    let fullId = null; const heardLog = [], boxLog = [];
    // (not on a computer where a look already takes long: there the film's making would take from the listening)
    fullReady.then((ok) => { if (ok && full && !done && (!(W.S.lastMs > 160) || opts.close === 'always' || globalThis.__CS_CLOSE__ === 'always')) fullId = full.take(); });
    const t = {
      _look(look) {
        if (done) return; const at = toClock(look.perf); if (at < startedAt - 0.15) return;   // a picture taken before the take began
        looks++; if (look.timeSure) sure++;
        tl.cam = look.cam; lastBox = look.box; if (inWorker) clipper.box(look.box, look.cam.w, look.cam.h);
        heardLog.push([at, look.sounding, look.fingered]); boxLog.push([at, look.box.x, look.box.y, look.box.w, look.box.h]);
        tl.add(lastS = { t: at, lm: look.lm, box: look.box, verdicts: look.verdicts, bow: look.bow && look.bow.ok ? look.bow.angle : null, cello: look.cello && look.cello.ok ? look.cello.angle : null, sounding: look.sounding, gap: look.gap, hand: look.hand ? { round: look.hand.round, flat: look.hand.flat } : null, head: look.head, drill: look.drill });
        coach.step(look.verdicts, at, look.view !== 'nobody' && look.view !== 'head');
      },
      // (his head read between two looks: the body as it was last seen, the head as it is now)
      _glimpse(g) { if (done || !lastS) return; const at = toClock(g.perf); if (!(at > lastS.t + 0.01) || at - lastS.t > 0.45) return; glimpses++; tl.add(Object.assign({}, lastS, { t: at, head: g.head })); },
      _frame(fr) { if (done || inWorker || !recOk || !lastBox) return; rec.add(video, lastBox, toClock(fr.perf)); },
      /**
       * The take's pose and video. `t0` (the tape's t0 on the same clock) puts both on the tape's clock.
       * @returns {Promise<{pose, video, facts} | null>}
       */
      async stop({ t0 = null, takeId = null } = {}) {
        if (done) return null; done = true; takes.delete(t); endDrill(); const endAt = toClock(performance.now());
        const clip = !(await opening) ? (rec && rec.cancel(), null) : inWorker ? await clipper.stop(clipId) : await rec.stop();
        if (clip && clip.t0Epoch != null) { clip.t0 = toClock(clip.t0Epoch - performance.timeOrigin); delete clip.t0Epoch; }
        if (!tl.size) return null;
        const shift = Number.isFinite(t0) ? t0 : 0;
        tl.looks.forEach((s) => { s.t -= shift; });
        // the whole take, from its start to its end, with '?' where there was no look
        const pose = tl.toJSON({ takeId, from: startedAt - shift, to: endAt - shift, clockSd: looks && sure / looks > 0.8 ? 0.03 : 0.06 });
        pose.clock = Number.isFinite(t0) ? 'tape' : 'audio';
        // round 8: when the looks came fast, the same looks on a finer grid, for the posture assessment alone. It rides on
        // the pose without being part of it (not kept, not sent): everything else reads the ten a second grid as before
        const secs = Math.max(0.5, endAt - startedAt);
        if (role === 'front' && (looks + glimpses) / secs >= FINE_RATE) safe(() => { const was = tl.hz; tl.hz = FINE_HZ; let fine = null; try { fine = tl.toJSON({ fine: true, takeId, from: startedAt - shift, to: endAt - shift, clockSd: looks && sure / looks > 0.8 ? 0.03 : 0.06 }); } finally { tl.hz = was; } if (fine) { fine.clock = pose.clock; Object.defineProperty(pose, 'fine', { value: fine, enumerable: false, writable: true, configurable: true }); } });
        if (clip) { clip.t0 = Math.round((clip.t0 - shift) * 1000) / 1000; clip.clock = pose.clock; clip.keys = clip.chunks.filter((c) => c.key).length; clip.made = inWorker ? 'worker' : 'page'; }
        // round 9: pose.close() goes through the whole picture of this take again and gives a surer pose in its place.
        // It rides on the pose like `fine` (not kept, not sent). The film is let go as soon as it has been used
        if (full && fullId) safe(() => {
          const K = toClock(0), hold = holdFull(full.stop(fullId)), ctx = { role, cam: tl.cam, crop: { w: CLIP.width, h: CLIP.height }, takeId, from: startedAt - shift, to: endAt - shift, clock: pose.clock, drill: myDrill,
            heard: heardLog.map((x) => [x[0] - shift, x[1], x[2]]), boxes: boxLog.map((x) => [x[0] - shift, x[1], x[2], x[3], x[4]]) };
          let run = null;
          const close = (o = {}) => (run = run || (async () => {
            const fc = await hold.take(); if (!fc) return null;
            fc.t0 = K + (fc.t0Epoch - performance.timeOrigin) / 1000 - shift;
            try { return await closeLook(fc, Object.assign({}, ctx, o)); } catch (err) { safe(() => console.warn('eyes: the close look', err)); return null; }
          })());
          Object.defineProperty(pose, 'close', { value: close, enumerable: false, writable: true, configurable: true });
        });
        return { pose, video: clip, facts: coach.facts() };
      },
      cancel() { if (done) return; done = true; takes.delete(t); endDrill(); if (inWorker) clipper.cancel(clipId); else rec.cancel(); if (full && fullId) full.cancel(fullId); },
      /** The clip's progress (for tests). */
      clipStats: () => (inWorker ? clipper.stats() : Promise.resolve({ chunks: rec.chunks ? rec.chunks.length : 0 })),
    };
    takes.add(t);
    return t;
  }

  function close() {
    if (closed) return; closed = true;
    for (const t of [...takes]) t.cancel();
    clearInterval(tick); if (clipper) clipper.close(); fullReady.then(() => { if (full) { const f = full; full = null; setTimeout(() => f.close(), 6000); } }); W.stop(); safe(() => stream.getTracks().forEach((tr) => tr.stop())); safe(() => { video.srcObject = null; video.remove(); });
    setPhase('closed');
  }
  return { ok: true, role, take, close, hear: W.hear, state: () => ({ role, phase, view: lastView, full: !!full, frames: W.S.frames, ms: W.S.frames ? Math.round(W.S.ms / W.S.frames) : 0, model: !!W.S.pose, hands: !!W.S.hands, face: !!W.S.face, drill: W.S.drill, closed, takes: takes.size, capture: W.S.rvfc }) };
}

/* ---------- warming the model before any camera opens ---------- */

let warmth = null;
/**
 * Load the pose model now, with no camera (A8b's request 32): on a slow computer its start holds the page for many
 * seconds, so the room can do it on a page where nothing is listening. The model is then kept for the whole visit,
 * so a camera that opens later (and opens again for the next task) does not load it again. `hands: true` loads the
 * hand model too. Safe to call more than once; never throws.
 * @param {{hands?: boolean}} [o]
 * @returns {Promise<{ok: true, ms: number, hands: boolean} | {ok: false, code: string, message: string}>} ms: how long it took
 */
let faceWarm = null;
export function warm(o = {}) {
  if (o && o.face && supported() && !faceWarm) faceWarm = new Promise((r) => setTimeout(r, 50)).then(() => (warmth ? warmth.pose : null)).then(() => openFace({ key: 'warm' })).catch(() => { faceWarm = null; return null; });
  if (!supported()) return Promise.resolve(fail('unsupported'));
  const t0 = performance.now(), wantHands = !!(o && o.hands);
  if (!warmth) { const W0 = { pose: null, hands: null }; W0.pose = openPose({ key: 'warm' }).catch((err) => { if (warmth === W0) warmth = null; throw err; }); warmth = W0; }
  const W = warmth;
  // the hand model after the pose model (the two load their own files; one at a time)
  if (wantHands && !W.hands) W.hands = W.pose.then(() => openHands({ key: 'warm' })).catch(() => { if (warmth === W) W.hands = null; return null; });
  return W.pose.then(() => (wantHands ? W.hands : null)).then(
    (h) => ({ ok: true, ms: Math.round(performance.now() - t0), hands: !!h }),
    (err) => { safe(() => console.warn('eyes: the model did not load', err)); return fail('model'); });
}
/** Let the warmed models go (the room is closing); a camera still open keeps its own. */
export function cool() {
  const W = warmth; warmth = null; if (!W) return;
  W.pose.then((p) => p.close(), () => {}); if (W.hands) W.hands.then((h) => h && h.close(), () => {});
  if (faceWarm) { faceWarm.then((h) => h && h.close(), () => {}); faceWarm = null; }
}

/* ---------- the mirror (round 2) ---------- */

function addStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style'); s.id = STYLE_ID;
  s.textContent = [
    '.cs-eyes{position:relative;width:100%;height:100%;overflow:hidden;border-radius:var(--r-l,20px);background:#1d2733}',
    '.cs-eyes video,.cs-eyes canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}',
    '.cs-eyes canvas{pointer-events:none}',
    '.cs-eyes--plain video,.cs-eyes--plain canvas{transform:none}',
  ].join('');
  document.head.append(s);
}

/**
 * Open the camera mirror in `host` (an empty element the room sizes; 16:9 suits a laptop camera).
 * @param {HTMLElement} host
 * @param {{onCheck?: (c: {key: string, state: 'ok'|'fix'|'unsure', text: string}) => void,
 *          onStatus?: (s: {phase: 'loading'|'watching'|'cannot-see'|'mirror'|'stopped', text: string, view?: string}) => void,
 *          complexity?: 0|1, video?: MediaTrackConstraints}} [opts]
 * @returns {Promise<{ok: true, stop(), hear(s), facts(o?: {reset?: boolean}), state(): object} | {ok: false, code: string, message: string}>}
 */
export async function mirror(host, opts = {}) {
  if (!host || typeof host.append !== 'function') return fail('failed');
  if (!supported()) return fail('unsupported');
  const cam = await openCamera(opts.video);
  if (!cam.stream) return fail(cam.code);
  const stream = cam.stream;
  addStyle();
  const box = el('div', 'cs-eyes'), video = el('video'), canvas = el('canvas');
  video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('aria-label', 'You, in the mirror');
  canvas.setAttribute('aria-hidden', 'true');
  box.append(video, canvas); host.append(box); video.srcObject = stream;
  try { await video.play(); } catch { /* it starts when it can */ }
  const coach = new Coach();
  const S = { stopped: false, phase: '', told: {}, seen: {}, view: 'nobody' };
  for (const k of KEYS) S.told[k] = 'unsure';
  // never a word about the camera to him: the status says only what the room may show quietly (no instructions)
  const setStatus = (phase) => { if (phase === S.phase) return; S.phase = phase; safe(opts.onStatus, { phase, text: '', view: S.view }); };
  setStatus('loading');
  const W = watcher(video, {
    complexity: opts.complexity,
    onModel: (ok) => setStatus(ok ? 'watching' : 'mirror'),
    onLook: (look) => {
      S.view = look.view;
      S.seen = { view: look.view, cello: look.cello ? (look.cello.ok ? 'ok' : look.cello.why) : '', bow: look.bow ? (look.bow.ok ? 'ok' : look.bow.why) : '', lean: look.lean, sw: look.b ? Math.round(look.b.sw) : 0, box: look.box };
      for (const c of coach.step(look.verdicts, look.perf / 1000, look.frame.ok)) { S.told[c.key] = c.state; safe(opts.onCheck, { key: c.key, state: c.state, text: c.state === 'unsure' ? '' : wordsFor(c) }); }
      setStatus(look.view === 'nobody' || look.view === 'head' ? 'cannot-see' : 'watching');
      // the guides, drawn in the crop's pixels onto a canvas the camera's size
      const k = look.box.w / look.work.w;
      safe(drawGuides, canvas, { W: look.cam.w, H: look.cam.h, tf: { k, ox: look.box.x, oy: look.box.y }, b: look.frame.ok ? look.b : null, cello: look.cello, bow: look.bow, lean: look.lean, told: S.told, host: box });
    },
  });
  function stop() {
    if (S.stopped) return; S.stopped = true;
    W.stop(); safe(() => stream.getTracks().forEach((tr) => tr.stop())); safe(() => { video.srcObject = null; }); safe(() => box.remove());
    safe(opts.onStatus, { phase: 'stopped', text: '', view: S.view });
  }
  return {
    ok: true, stop, hear: W.hear,
    /** For the take's facts (bridge facts.eyes, and cam:<check> evidence keys). {reset: true} starts a new count. */
    facts(o = {}) { const f = coach.facts(); if (o && o.reset) coach.lapStart(); return f; },
    state() { return { phase: S.phase, told: Object.assign({}, S.told), frames: W.S.frames, ms: W.S.frames ? Math.round(W.S.ms / W.S.frames) : 0, model: !!W.S.pose, stopped: S.stopped, seen: Object.assign({}, S.seen), view: S.view }; },
  };
}


/* ---------- the Cameras set-up page (round 6, for the grown ups) ---------- */

/**
 * The cameras on this laptop, for the grown ups to choose each one's job once (the room keeps the choice). Labels
 * come only after the camera has been allowed once.
 * @returns {Promise<{deviceId: string, label: string}[]>}
 */
export async function cameras() {
  try { const all = await navigator.mediaDevices.enumerateDevices(); return all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || 'Camera ' + (i + 1) })); } catch { return []; }
}

/**
 * One camera's picture with simple framing guides, for a grown up placing it. This page is the only place he is
 * shown live; it never says anything to him. onView gets what the camera sees and plain words for the grown up.
 * @param {HTMLElement} host an empty element the page sizes
 * @param {{deviceId?: string, role?: 'front'|'side', onView?: (v: {view, ok, text, whole}) => void}} [opts]
 * @returns {Promise<{ok: true, stop(), state()} | {ok: false, code, message}>}
 */
export async function preview(host, opts = {}) {
  if (!host || typeof host.append !== 'function') return fail('failed');
  if (!supported()) return fail('unsupported');
  const role = opts.role === 'side' ? 'side' : 'front';
  const cam = await openCamera(opts.deviceId ? { deviceId: { exact: opts.deviceId }, facingMode: undefined } : {});
  if (!cam.stream) return fail(cam.code);
  addStyle();
  const stream = cam.stream, box = el('div', 'cs-eyes' + (role === 'side' ? ' cs-eyes--plain' : '')), video = el('video'), canvas = el('canvas');
  video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('aria-label', role === 'side' ? 'The side camera' : 'The laptop camera');
  canvas.setAttribute('aria-hidden', 'true'); box.append(video, canvas); host.append(box); video.srcObject = stream;
  try { await video.play(); } catch { /* it starts when it can */ }
  const S = { stopped: false, view: 'nobody', ok: false, text: '', frames: 0 };
  let lastWords = '';
  const W = watcher(video, {
    key: 'setup:' + role + ':' + (opts.deviceId || ''),
    onLook: (look) => {
      const b = look.bCam, pb = personBox(b), whole = !!(b && b.nose.v >= 0.6 && b.lHip.v >= 0.5 && b.rHip.v >= 0.5 && b.lHip.iy < 0.98 && b.rHip.iy < 0.98);
      const w = setupWords({ role, view: look.view, whole }); S.view = look.view; S.ok = w.ok; S.text = w.text; S.frames++;
      const pbox = pb ? { x: pb.x0, y: pb.y0, w: pb.x1 - pb.x0, h: pb.y1 - pb.y0 } : null;
      safe(drawSetup, canvas, { W: look.cam.w, H: look.cam.h, box: pbox, ok: w.ok, role, host: box });
      if (w.text !== lastWords) { lastWords = w.text; safe(opts.onView, { view: look.view, ok: w.ok, text: w.text, whole }); }
    },
  });
  function stop() { if (S.stopped) return; S.stopped = true; W.stop(); safe(() => stream.getTracks().forEach((t) => t.stop())); safe(() => { video.srcObject = null; }); safe(() => box.remove()); }
  return { ok: true, stop, state: () => Object.assign({ role, model: !!W.S.pose, looks: W.S.frames }, S) };
}

/* ---------- the close look (round 9): a take's whole film gone through again, slowly ---------- */

// the whole pictures of takes not yet gone through, in memory: at most forty of them and 500 MB in all (a film of half
// a minute is 20 to 30 MB at the camera's own sharpness); beyond that the oldest are let go, and keep their live pose
const fulls = [], FULL_KEEP = { takes: 40, bytes: 500e6 };
function trimFulls() {
  const size = () => fulls.reduce((a, h) => a + (h.clip && h.clip.bytes ? h.clip.bytes : 0), 0);
  while (fulls.length > FULL_KEEP.takes || (fulls.length > 1 && size() > FULL_KEEP.bytes)) { const old = fulls.shift(); old.clip = null; old.p = Promise.resolve(null); }
}
function holdFull(promise) {
  const h = { p: promise, clip: undefined, take: async () => { if (h.clip === undefined) h.clip = await h.p.catch(() => null); const c = h.clip; h.clip = null; h.p = Promise.resolve(null); const i = fulls.indexOf(h); if (i >= 0) fulls.splice(i, 1); return c; } };
  promise.then((c) => { if (h.clip === undefined) h.clip = c || null; trimFulls(); }, () => { h.clip = null; });
  fulls.push(h); trimFulls();
  return h;
}
/** Is the close look wanted on this computer? (`?close=off` in the room's address switches it off and is remembered; `?close=on` brings it back.) */
export function closeWanted() {
  try { const q = new URLSearchParams(globalThis.location.search).get('close'); if (q === 'off' || q === 'on') globalThis.localStorage.setItem('cs.close', q); return globalThis.localStorage.getItem('cs.close') !== 'off'; } catch { return true; }
}
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// every frame of a film, one at a time and in order: `fn(frame, seconds from its start)` is waited for before the next
async function eachFrame(clip, fn) {
  const q = []; let wake = null, bad = false, ended = false, i = 0, n = 0, flushing = false;
  const poke = () => { if (wake) { const w = wake; wake = null; w(); } };
  const dec = new VideoDecoder({ output: (f) => { q.push(f); poke(); }, error: () => { bad = true; poke(); } });
  try {
    dec.configure(clip.decoderConfig);
    for (;;) {
      while (!bad && i < clip.chunks.length && dec.decodeQueueSize < 3 && q.length < 3) { const c = clip.chunks[i++]; dec.decode(new EncodedVideoChunk({ type: c.key ? 'key' : 'delta', timestamp: Math.round(c.t * 1e6), data: c.data })); }
      if (!bad && i >= clip.chunks.length && !flushing) { flushing = true; dec.flush().then(() => { ended = true; poke(); }, () => { bad = true; poke(); }); }
      if (!q.length) { if (ended || bad) break; await new Promise((r) => { wake = r; setTimeout(r, 4000); }); if (!q.length && !ended && !bad && dec.decodeQueueSize === 0 && i >= clip.chunks.length && flushing) continue; continue; }
      const f = q.shift();
      try { await fn(f, f.timestamp / 1e6); n++; } finally { try { f.close(); } catch { /* gone */ } }
    }
  } catch { bad = true; }
  for (const f of q) { try { f.close(); } catch { /* gone */ } }
  try { if (dec.state !== 'closed') dec.close(); } catch { /* gone */ }
  return { ok: n > 0, frames: n, bad };
}

/**
 * The landmarks of a whole film, steadied from both sides (a recording can be: nothing lags): a point that jumps for
 * one frame and comes back is put between its neighbours, then each point is averaged with the frames just before
 * and after it, the nearer and the clearer counting more. Quick enough moves (a glance) keep their shape.
 * @param {{t: number, lm: number[][]|null}[]} frames changed in place
 */
export function steady(frames) {
  const n = frames.length; if (n < 3) return frames;
  const P = frames[0].lm ? frames[0].lm.length : (frames.find((f) => f.lm) || { lm: [] }).lm.length;
  const raw = frames.map((f) => (f.lm ? f.lm.map((p) => p.slice()) : null)), med3 = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  for (let k = 0; k < P; k++) for (let c = 0; c < 3; c++) {
    for (let i = 1; i < n - 1; i++) { const a = raw[i - 1], b = raw[i], d = raw[i + 1]; if (!a || !b || !d || frames[i + 1].t - frames[i - 1].t > 0.25) continue; const m = med3(a[k][c], b[k][c], d[k][c]); if (Math.abs(b[k][c] - m) > 0.025) frames[i].lm[k][c] = m; }
  }
  const src = frames.map((f) => (f.lm ? f.lm.map((p) => p.slice()) : null)), SD = 0.04;
  for (let i = 0; i < n; i++) {
    if (!src[i]) continue;
    for (let k = 0; k < P; k++) {
      let sx = 0, sy = 0, sz = 0, sw = 0;
      for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) { const q = src[j], dt = frames[j].t - frames[i].t; if (!q || Math.abs(dt) > 0.11) continue; const w = Math.exp(-0.5 * (dt / SD) ** 2) * (q[k][3] >= 0.5 ? 1 : 0.3); sx += w * q[k][0]; sy += w * q[k][1]; sz += w * q[k][2]; sw += w; }
      if (sw > 0) { frames[i].lm[k][0] = sx / sw; frames[i].lm[k][1] = sy / sw; frames[i].lm[k][2] = sz / sw; }
    }
  }
  return frames;
}

/**
 * Go through the whole film of one take again, with nothing to keep pace with: every frame the camera took goes
 * through the heaviest pose model; the landmarks are steadied over the whole take; then every frame is judged with
 * the hand and face readers on all of them (live, they take turns), the cello and bow finders, the view and the
 * checks, as live. Gives a pose timeline in place of the live one, on the same clock and with the same crop.
 * It stands aside while a take is being filmed (`idle`), and lets the page breathe between frames.
 * @param {object} clip the whole picture, as ClipWorker gave it, with `t0` on the take's clock
 * @param {{role, cam: {w, h}, crop, takeId, from, to, clock, drill, heard: [t, sounding, fingered][], boxes: [t, x, y, w, h][],
 *   idle?: () => boolean, onProgress?: (done: number, all: number) => void}} c
 * @returns {Promise<{pose: object, stats: object}|null>}
 */
export async function closeLook(clip, c = {}) {
  if (!clip || !Array.isArray(clip.chunks) || !clip.chunks.length || !clip.decoderConfig || typeof VideoDecoder !== 'function') return null;
  const t00 = performance.now(), role = c.role === 'side' ? 'side' : 'front', CW = (c.cam && c.cam.w) || clip.width, CH = (c.cam && c.cam.h) || clip.height, RW = clip.width, RH = clip.height, kx = RW / CW, ky = RH / CH;
  const drill = drillOf(c.drill), D = drill ? DRILLS[drill] : null, rest = new HandRest(), total = clip.chunks.length * 2;
  // (it waits while a take is being filmed, and after each frame gives the page a quarter of the time the frame took)
  let lastMs = 0;
  const aside = async () => { let waited = 0; while (typeof c.idle === 'function' && safe(c.idle) === false && waited < 72e5) { await nap(500); waited += 500; } await nap(Math.min(60, Math.max(0, Math.round(lastMs / 4)))); };
  const mk = (w, h, o) => { const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(el('canvas'), { width: w, height: h }); return [cv, cv.getContext('2d', o)]; };
  let pose = null, heavy = false;
  try { pose = await openPoseClose(); heavy = true; } catch { try { pose = await openPose({ key: 'close:' + role }); } catch { return null; } }
  const [src, sctx] = mk(RW, RH, { alpha: false });
  let done = 0;
  try {
    // once through for his body alone
    safe(() => pose.reset());
    // (how many of the frames: all of them where a look at one takes under a twentieth of a second, every second or
    // third one on a slower computer, so a take is gone through in a few times its own length at most)
    const all = []; let stride = 1, timed = 0, spent = 0, idx = 0;
    const a = await eachFrame(clip, async (f, t) => {
      if (idx++ % stride !== 0) { all.push({ t, lm: null, skip: true }); safe(c.onProgress, ++done, total); return; }
      await aside(); sctx.drawImage(f, 0, 0, RW, RH);
      const t1 = performance.now(), lm = await pose.send(src); lastMs = performance.now() - t1; spent += lastMs;
      const every = c.every > 0 ? c.every : globalThis.__CS_CLOSE_EVERY__ > 0 ? globalThis.__CS_CLOSE_EVERY__ : 0;   // (asked for outright, by a test)
      if (every) stride = Math.round(every); else if (++timed === 10) { const per = spent / 10; stride = per <= 50 ? 1 : per <= 100 ? 2 : 3; }
      all.push({ t, lm }); safe(c.onProgress, ++done, total);
    });
    const frames = all.filter((f) => !f.skip);
    if (!a.ok || !frames.some((f) => f.lm)) return null;
    steady(frames);
    // and again, with his body known: the view, the cello, the bow, his hand, his face, the checks
    const [work, wctx] = mk(WORK_W, WORK_H, { willReadFrequently: true }), g = new Float32Array(WORK_W * WORK_H);
    const [hcan, hctx] = mk(HAND_CROP, HAND_CROP), [fcan, fctx] = mk(FACE_CROP, FACE_CROP);
    let hands = null, face = null, auto = new AutoFrame(CW, CH), k = 0, looks = 0, handN = 0, faceN = 0;
    const tl = new Timeline({ cam: { w: CW, h: CH }, crop: c.crop || { w: CLIP.width, h: CLIP.height }, camera: role, drill }), leans = [];
    const boxes = Array.isArray(c.boxes) ? c.boxes : [], heardL = Array.isArray(c.heard) ? c.heard : [];
    let bi = 0, hi = 0;
    const boxAt = (T) => { while (bi + 1 < boxes.length && boxes[bi + 1][0] <= T) bi++; const b = boxes[bi]; return b && Math.abs(b[0] - T) < 2.5 ? { x: b[1], y: b[2], w: b[3], h: b[4] } : null; };
    const heardAt = (T) => { while (hi + 1 < heardL.length && heardL[hi + 1][0] <= T) hi++; const h = heardL[hi]; return h && Math.abs(h[0] - T) < 0.7 ? { sounding: h[1], fingered: h[2] } : { sounding: null, fingered: null }; };
    try {
      const b2 = await eachFrame(clip, async (f, t) => {
        const F = all[k++]; if (!F || F.skip) { safe(c.onProgress, ++done, total); return; }
        await aside(); const t1 = performance.now();
        sctx.drawImage(f, 0, 0, RW, RH);
        const T = clip.t0 + t, lm = F.lm, bCam = lm ? bodyFrom(lm, CW, CH) : null, found = auto.update(bCam, T), box = boxAt(T) || found, snd = heardAt(T);
        wctx.drawImage(src, box.x * kx, box.y * ky, box.w * kx, box.h * ky, 0, 0, WORK_W, WORK_H);
        const img = wctx.getImageData(0, 0, WORK_W, WORK_H), lmCrop = toCrop(lm, box, CW, CH);
        const b = lmCrop ? bodyFrom(lmCrop, WORK_W, WORK_H) : null, frame = framing(b), vw = viewOf(bCam);
        let light = 0; for (let i = 0; i < img.data.length; i += 4 * 97) light += img.data[i] + img.data[i + 1] + img.data[i + 2]; light /= (img.data.length / (4 * 97)) * 3;
        const dark = light < 38;
        let cello = null, bow = null, m = null;
        if (b && !dark && (vw.can.cello || vw.can.straight)) { grey(img, g); cello = findCello(img, b, g); if (cello.ok && (!leans.length || T - leans[leans.length - 1][0] >= 0.09)) leans.push([T, cello.angle]); bow = findBow(img, b, cello, g); }
        while (leans.length && (leans[0][0] < T - 6 || leans.length > 7)) leans.shift();
        if (frame.ok && !dark) m = measures(b);
        const gap = b && !dark && vw.can.away ? sideGap(img, b) : null;
        const r = D ? rest.add(T, m ? b : null) : null;
        // his left hand, in every frame it can be seen in
        let hand = null;
        if (role === 'front' && b && !dark && vw.can.hand) {
          if (hands === null) { try { hands = await openHands({ key: 'close' }); } catch { hands = false; } }
          const hb = hands ? handBox(bCam) : null;
          if (hb) {
            hctx.fillStyle = '#000'; hctx.fillRect(0, 0, HAND_CROP, HAND_CROP); hctx.drawImage(src, hb.x * kx, hb.y * ky, hb.w * kx, hb.h * ky, 0, 0, HAND_CROP, HAND_CROP);
            const hl = await hands.send(hcan);
            hand = hl ? handFrame(hl.map((q) => [q[0] * HAND_CROP, q[1] * HAND_CROP, q[2] * HAND_CROP])) : null; if (hand) handN++;
          }
        }
        // his face, in every frame he is seen from the front in
        let head = null;
        if (role === 'front' && b && !dark && (vw.view === 'front' || vw.view === 'partly' || vw.view === 'angled')) {
          if (face === null) { try { face = await openFace({ key: 'close' }); } catch { face = false; } }
          const fb = face ? faceBox(bCam) : null;
          if (fb) {
            fctx.fillStyle = '#000'; fctx.fillRect(0, 0, FACE_CROP, FACE_CROP); fctx.drawImage(src, fb.x * kx, fb.y * ky, fb.w * kx, fb.h * ky, 0, 0, FACE_CROP, FACE_CROP);
            const fl = await face.send(fcan);
            head = fl ? headFrom(fl) : null; if (head) { head.box = fb; faceN++; }
          }
        }
        const v = viewVerdicts({ frame: dark ? { ok: false, why: 'dark' } : frame, m, b, bow, lean: leanOf(leans, T), sounding: snd.sounding, fingered: snd.fingered, gap: gap && gap.ok ? gap.gap : null, hand, drill, rest: r }, dark ? { view: 'nobody', can: {} } : vw);
        tl.add({ t: T, lm, box, verdicts: v, bow: bow && bow.ok ? bow.angle : null, cello: cello && cello.ok ? cello.angle : null, sounding: snd.sounding, gap: gap && gap.ok ? gap.gap : null, hand: hand ? { round: hand.round, flat: hand.flat } : null, head, drill });
        if (lm) looks++;
        lastMs = performance.now() - t1; safe(c.onProgress, ++done, total);
      });
      if (!b2.ok || !tl.size) return null;
    } finally { if (hands) safe(() => hands.close()); if (face) safe(() => face.close()); }
    const from = Number.isFinite(c.from) ? c.from : clip.t0, to = Number.isFinite(c.to) ? c.to : clip.t0 + (clip.secs || 0);
    const out = tl.toJSON({ takeId: c.takeId || null, from, to, clockSd: 0.02 });
    if (c.clock) out.clock = c.clock;
    out.close = 1;   // (this pose is from the close look)
    if (role === 'front') safe(() => { const was = tl.hz; tl.hz = FINE_HZ; let fine = null; try { fine = tl.toJSON({ fine: true, takeId: c.takeId || null, from, to, clockSd: 0.02 }); } finally { tl.hz = was; } if (fine) { fine.clock = out.clock; fine.close = 1; Object.defineProperty(out, 'fine', { value: fine, enumerable: false, writable: true, configurable: true }); } });
    return { pose: out, stats: { frames: frames.length, of: all.length, stride, looks, hands: handN, faces: faceN, heavy, size: [RW, RH], codec: clip.codec, secs: Math.round((performance.now() - t00) / 100) / 10, film: clip.secs } };
  } finally { safe(() => pose.close && pose.close()); }
}

/* ---------- judging a kept clip again (round 6, for A10's labelled clips) ---------- */

/**
 * Run today's checks again on a clip kept on the laptop (the clip-check protocol, docs/CLIPS.md), so every new
 * version of the checks is tried on the same films. The clip is the crop round him (256 x 320): each of its frames
 * goes through the pose model (and the hand model, front only), the view, the checks and the timeline, as live.
 * @param {object} video a clip as take().stop() gave it
 * @param {{role?: 'front'|'side', hear?: {t, sounding, midi}[] | null, every?: number, onProgress?: (k, n) => void, drill?: string}} [o]
 *   hear: the take's listening on the clip's clock (seconds from the clip's start); without it every moment counts
 *   as a fingered note sounding (the clip protocol has him playing throughout), or, for a drill, as no note at all.
 *   every: judge one frame in this many. drill: the clip is of a warm up drill (drill.js), judged as in one.
 * @returns {Promise<{ok: true, pose, summary} | {ok: false, problem}>} summary: version, camera, seen, checks
 */
export async function rejudge(video, o = {}) {
  if (!video || !Array.isArray(video.chunks) || !video.chunks.length) return { ok: false, problem: 'damaged' };
  const role = o.role === 'side' ? 'side' : 'front', every = Math.max(1, o.every || 2), drill = drillOf(o.drill), D = drill ? DRILLS[drill] : null, rest = new HandRest();
  const frames = []; let k = 0;
  const dec = await decodeClip(video, (f, t) => { if (k++ % every === 0) { frames.push(createImageBitmap(f).then((b) => ({ b, t }))); } f.close(); });
  if (!dec.ok) return dec;
  const pics = await Promise.all(frames);
  const W = video.width || 256, H = video.height || 320;
  const can = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(W, H) : Object.assign(el('canvas'), { width: W, height: H });
  const ctx = can.getContext('2d', { willReadFrequently: true }), g = new Float32Array(W * H);
  const hcan = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(HAND_CROP, HAND_CROP) : Object.assign(el('canvas'), { width: HAND_CROP, height: HAND_CROP }), hctx = hcan.getContext('2d');
  let pose, hands = null;
  try { pose = await openPose({ key: 'rejudge:' + role }); } catch { pics.forEach((p) => p.b.close()); return { ok: false, problem: 'no-model' }; }
  const tl = new Timeline({ cam: { w: W, h: H }, crop: { w: W, h: H }, camera: role, drill }), leans = [], full = { x: 0, y: 0, w: W, h: H };
  const heard = (t) => { if (!Array.isArray(o.hear)) return drill ? { sounding: false, fingered: false } : { sounding: true, fingered: true }; let h = null; for (const x of o.hear) { if (x.t <= t) h = x; else break; } const s = !!(h && h.sounding); return { sounding: s, fingered: s && typeof h.midi === 'number' ? !OPEN_STRINGS.some((q) => Math.abs(h.midi - q) < 0.5) : s ? null : false }; };
  try {
    for (let i = 0; i < pics.length; i++) {
      const { b: bmp, t } = pics[i];
      ctx.drawImage(bmp, 0, 0, W, H); bmp.close();
      const lm = await pose.send(can), b = lm ? bodyFrom(lm, W, H) : null, vw = viewOf(b), fr = framing(b), snd = heard(t);
      const img = ctx.getImageData(0, 0, W, H), r = D ? rest.add(t, fr.ok ? b : null) : null;
      let cello = null, bow = null, gap = null, hand = null;
      if (b && (vw.can.cello || vw.can.straight)) { grey(img, g); cello = findCello(img, b, g); if (cello.ok) leans.push([t, cello.angle]); bow = findBow(img, b, cello, g); }
      if (b && vw.can.away) { const sg = sideGap(img, b); gap = sg.ok ? sg.gap : null; }
      if (role === 'front' && b && vw.can.hand && (snd.fingered === true || (D && D.checks.includes('hand') && r && r.at))) {
        if (!hands) { try { hands = await openHands({ key: 'rejudge' }); } catch { hands = false; } }
        const hb = hands ? handBox(b) : null;
        if (hb) { hctx.fillStyle = '#000'; hctx.fillRect(0, 0, HAND_CROP, HAND_CROP); hctx.drawImage(can, hb.x, hb.y, hb.w, hb.h, 0, 0, HAND_CROP, HAND_CROP); const hl = await hands.send(hcan); hand = hl ? handFrame(hl.map((q) => [q[0] * HAND_CROP, q[1] * HAND_CROP, q[2] * HAND_CROP])) : null; }
      }
      while (leans.length && (leans[0][0] < t - 6 || leans.length > 7)) leans.shift();
      const v = viewVerdicts({ frame: fr, m: fr.ok ? measures(b) : null, b, bow, lean: leanOf(leans, t), sounding: snd.sounding, fingered: snd.fingered, gap, hand, drill, rest: r }, vw);
      tl.add({ t, lm, box: full, verdicts: v, bow: bow && bow.ok ? bow.angle : null, cello: cello && cello.ok ? cello.angle : null, sounding: snd.sounding, gap, hand: hand ? { round: hand.round, flat: hand.flat } : null });
      safe(o.onProgress, i + 1, pics.length);
    }
  } finally { pose.close(); if (hands) hands.close(); }
  const out = tl.toJSON({ takeId: o.takeId || null, from: 0, to: video.secs || (pics.length ? pics[pics.length - 1].t : 0) });
  out.clock = 'clip';
  return { ok: true, pose: out, summary: out.summary };
}
