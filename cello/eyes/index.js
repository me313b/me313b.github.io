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
import { findCello, findBow, grey } from './vision.js';
import { viewVerdicts, Coach, KEYS } from './checks.js';
import { viewOf } from './view.js';
import { AutoFrame, CROP_ASPECT, toCrop } from './autoframe.js';
import { Timeline } from './timeline.js';
import { ClipRecorder, ClipWorker, workerClipPossible, CLIP } from './clip.js';
import { wordsFor } from './words.js';
import { openPose, canRun } from './model.js';
import { drawGuides } from './guides.js';

export { KEYS } from './checks.js';
export { decodeClip, clipSupported, CLIP } from './clip.js';
export { cameraSaw } from './words.js';

const WORK_H = 480, WORK_W = Math.round(WORK_H * CROP_ASPECT);   // the crop round him, as the cello and bow finders see it
const MIN_GAP_MS = 110;      // at most about nine looks a second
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
function watcher(video, { complexity, onLook, onModel }) {
  const S = { stopped: false, pose: null, busy: false, last: 0, handle: 0, raf: 0, frames: 0, ms: 0, lastMs: 0, leans: [], frame: null, sounding: null, rvfc: false };
  const work = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(WORK_W, WORK_H) : Object.assign(el('canvas'), { width: WORK_W, height: WORK_H });
  const wctx = work.getContext('2d', { willReadFrequently: true }), g = new Float32Array(WORK_W * WORK_H);
  let auto = null;

  openPose({ complexity }).then((p) => { if (S.stopped) { p.close(); return; } S.pose = p; safe(onModel, true); schedule(); },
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
    if (S.busy || t - S.last < Math.max(MIN_GAP_MS, Math.min(1500, 2 * S.lastMs)) || video.readyState < 2 || !video.videoWidth || document.hidden) return;
    S.last = t; S.busy = true;
    look(S.frame).catch((err) => safe(() => console.warn('eyes', err))).finally(() => { S.busy = false; });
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
      if (cello.ok) S.leans.push([fr.perf / 1000, cello.angle]);
      bow = findBow(img, b, cello, g);
    }
    while (S.leans.length && (S.leans[0][0] < fr.perf / 1000 - 6 || S.leans.length > 7)) S.leans.shift();
    if (frame.ok && !dark) m = measures(b);
    const lean = leanOf(S.leans, fr.perf / 1000);
    const v = viewVerdicts({ frame: dark ? { ok: false, why: 'dark' } : frame, m, b, bow, lean, sounding: S.sounding }, dark ? { view: 'nobody', can: {} } : vw);
    S.frames++; S.ms += performance.now() - t0; S.lastMs = performance.now() - tStart;
    safe(onLook, { perf: fr.perf, timeSure: fr.sure, lm, box, cam: { w: CW, h: CH }, b, bCam, frame, view: dark ? 'nobody' : vw.view, can: vw.can, dark, cello, bow, lean, verdicts: v, sounding: S.sounding, work: { w: WORK_W, h: WORK_H } });
  }

  const api = {
    S,
    onFrame: null,
    hear(s) { if (s && typeof s.sounding === 'boolean') S.sounding = s.sounding; },
    stop() { if (S.stopped) return; S.stopped = true; clearTimeout(S.dog); safe(() => video.cancelVideoFrameCallback && video.cancelVideoFrameCallback(S.handle)); cancelAnimationFrame(S.raf); if (S.pose) safe(() => S.pose.close()); S.pose = null; },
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
  const cam = await openCamera(opts.video);
  if (!cam.stream) return fail(cam.code);
  const stream = cam.stream, video = el('video');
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
  const setPhase = (p) => { if (p === phase) return; phase = p; safe(opts.onState, { phase, view: lastView }); };
  safe(opts.onState, { phase, view: lastView });
  const W = watcher(video, {
    complexity: opts.complexity,
    onModel: (ok) => setPhase(ok ? 'watching' : 'no-model'),
    onLook: (look) => { lastView = look.view; if (clipper) clipper.box(look.box, look.cam.w, look.cam.h); for (const t of takes) t._look(look); },
  });
  W.onFrame = (fr) => { for (const t of takes) t._frame(fr); };
  // the video's own beat, twelve a second, for when the frames' callbacks are late (a busy computer)
  const tick = setInterval(() => { if (!takes.size || (W.S.useRvfc && W.S.rvfc && performance.now() - W.S.lastCb < 150)) return; const fr = { perf: performance.now() - 33, sure: false }; for (const t of takes) t._frame(fr); }, Math.round(1000 / CLIP.fps));

  function take({ clock } = {}) {
    // the audio clock at a camera frame: the clock now, less how long ago the frame was taken
    const toClock = (perf) => (typeof clock === 'function' ? clock() : performance.now() / 1000) - (performance.now() - perf) / 1000;
    const tl = new Timeline({ cam: { w: video.videoWidth || 640, h: video.videoHeight || 360 }, crop: { w: CLIP.width, h: CLIP.height } });
    const coach = new Coach(), startedAt = toClock(performance.now()); let done = false, lastBox = null, sure = 0, looks = 0, recOk = false;
    const inWorker = !!clipper, clipId = inWorker ? clipper.take() : null, rec = inWorker ? null : new ClipRecorder();
    const opening = inWorker ? clipperReady : rec.open().then((ok) => { recOk = ok; return ok; });
    const t = {
      _look(look) {
        if (done) return; const at = toClock(look.perf); if (at < startedAt - 0.15) return;   // a picture taken before the take began
        looks++; if (look.timeSure) sure++;
        tl.cam = look.cam; lastBox = look.box; if (inWorker) clipper.box(look.box, look.cam.w, look.cam.h);
        tl.add({ t: at, lm: look.lm, box: look.box, verdicts: look.verdicts, bow: look.bow && look.bow.ok ? look.bow.angle : null, cello: look.cello && look.cello.ok ? look.cello.angle : null, sounding: look.sounding });
        coach.step(look.verdicts, at, look.view !== 'nobody' && look.view !== 'head');
      },
      _frame(fr) { if (done || inWorker || !recOk || !lastBox) return; rec.add(video, lastBox, toClock(fr.perf)); },
      /**
       * The take's pose and video. `t0` (the tape's t0 on the same clock) puts both on the tape's clock.
       * @returns {Promise<{pose, video, facts} | null>}
       */
      async stop({ t0 = null, takeId = null } = {}) {
        if (done) return null; done = true; takes.delete(t); const endAt = toClock(performance.now());
        const clip = !(await opening) ? (rec && rec.cancel(), null) : inWorker ? await clipper.stop(clipId) : await rec.stop();
        if (clip && clip.t0Epoch != null) { clip.t0 = toClock(clip.t0Epoch - performance.timeOrigin); delete clip.t0Epoch; }
        if (!tl.size) return null;
        const shift = Number.isFinite(t0) ? t0 : 0;
        tl.looks.forEach((s) => { s.t -= shift; });
        // the whole take, from its start to its end, with '?' where there was no look
        const pose = tl.toJSON({ takeId, from: startedAt - shift, to: endAt - shift, clockSd: looks && sure / looks > 0.8 ? 0.03 : 0.06 });
        pose.clock = Number.isFinite(t0) ? 'tape' : 'audio';
        if (clip) { clip.t0 = Math.round((clip.t0 - shift) * 1000) / 1000; clip.clock = pose.clock; clip.keys = clip.chunks.filter((c) => c.key).length; clip.made = inWorker ? 'worker' : 'page'; }
        return { pose, video: clip, facts: coach.facts() };
      },
      cancel() { done = true; takes.delete(t); if (inWorker) clipper.cancel(clipId); else rec.cancel(); },
      /** The clip's progress (for tests). */
      clipStats: () => (inWorker ? clipper.stats() : Promise.resolve({ chunks: rec.chunks ? rec.chunks.length : 0 })),
    };
    takes.add(t);
    return t;
  }

  function close() {
    if (closed) return; closed = true;
    for (const t of [...takes]) t.cancel();
    clearInterval(tick); if (clipper) clipper.close(); W.stop(); safe(() => stream.getTracks().forEach((tr) => tr.stop())); safe(() => { video.srcObject = null; video.remove(); });
    setPhase('closed');
  }
  return { ok: true, take, close, hear: W.hear, state: () => ({ phase, view: lastView, frames: W.S.frames, ms: W.S.frames ? Math.round(W.S.ms / W.S.frames) : 0, model: !!W.S.pose, closed, takes: takes.size, capture: W.S.rvfc }) };
}

/* ---------- the mirror (round 2) ---------- */

function addStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style'); s.id = STYLE_ID;
  s.textContent = [
    '.cs-eyes{position:relative;width:100%;height:100%;overflow:hidden;border-radius:var(--r-l,20px);background:#1d2733}',
    '.cs-eyes video,.cs-eyes canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}',
    '.cs-eyes canvas{pointer-events:none}',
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

