/* The eyes: the practice room's camera mirror, with the few checks a laptop camera can make reliably.

   eyes.supported() says whether the camera can be offered here; eyes.mirror(host, opts) opens the camera, shows him
   as in a mirror with calm guides, loads the pose model (only now, from the room's own address), and tells the room
   rarely and gently what it sees (onCheck). Nothing leaves the laptop and nothing is stored: the picture goes from
   the camera to the screen and to the model on this page, and is gone. See docs/api/eyes.md.

   Nothing here throws to the caller, and no promise rejects. */
import { bodyFrom, framing, measures } from './body.js';
import { findCello, findBow, grey } from './vision.js';
import { verdicts, Coach, KEYS } from './checks.js';
import { wordsFor, VIEW_WORDS } from './words.js';
import { openPose, canRun } from './model.js';
import { drawGuides } from './guides.js';

export { KEYS } from './checks.js';

const WORK_W = 480;          // the picture the cello and the bow are looked for in (pixels across)
const MIN_GAP_MS = 110;      // at most about nine looks a second
const STYLE_ID = 'cs-eyes-style';
const MESSAGES = Object.freeze({
  unsupported: 'The camera mirror works in Chrome when the practice room is opened from its web address.',
  denied: 'The camera is not allowed for this page. Allow it in the browser\u2019s address bar, then try again.',
  'no-camera': 'No camera was found on this computer.',
  busy: 'The camera is busy in another app or tab. Close that, then try again.',
  failed: 'The camera did not start. Try again.',
  model: 'The mirror works, but the checks could not start on this computer.',
});

/** Can the camera mirror be offered here? (Chrome or another modern browser, the room served from a web address.) */
export function supported() { return canRun(); }

function addStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style'); s.id = STYLE_ID;
  s.textContent = [
    '.cs-eyes{position:relative;width:100%;height:100%;overflow:hidden;border-radius:var(--r-l,20px);background:#1d2733}',
    '.cs-eyes video,.cs-eyes canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}',
    '.cs-eyes canvas{pointer-events:none}',
    '.cs-eyes__status{position:absolute;left:50%;bottom:var(--s4,16px);transform:translateX(-50%);max-width:80%;padding:8px 16px;border-radius:var(--r-pill,999px);',
    'background:rgba(255,255,255,.86);color:var(--ink,#1d2733);font:500 var(--t-small,15px)/1.3 var(--font-read,system-ui);text-align:center;transition:opacity .4s}',
    '.cs-eyes__status:empty{opacity:0}',
  ].join('');
  document.head.append(s);
}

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

/**
 * Open the camera mirror in `host` (an empty element the room sizes; 16:9 suits a laptop camera).
 * @param {HTMLElement} host
 * @param {{onCheck?: (c: {key: string, state: 'ok'|'fix'|'unsure', text: string}) => void,
 *          onStatus?: (s: {phase: 'loading'|'watching'|'cannot-see'|'mirror'|'stopped', text: string}) => void,
 *          complexity?: 0|1, video?: MediaTrackConstraints}} [opts]
 * @returns {Promise<{ok: true, stop(), hear(s: {sounding: boolean, midi?: number}), facts(o?: {reset?: boolean}), state(): object}
 *                   | {ok: false, code: string, message: string}>}
 */
export async function mirror(host, opts = {}) {
  const fail = (code) => ({ ok: false, code, message: MESSAGES[code] || MESSAGES.failed });
  if (!host || typeof host.append !== 'function') return fail('failed');
  if (!supported()) return fail('unsupported');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: Object.assign({ facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, opts.video || {}) });
  } catch (err) { return fail(errorCode(err)); }

  addStyle();
  const box = el('div', 'cs-eyes'), video = el('video'), canvas = el('canvas'), status = el('div', 'cs-eyes__status');
  video.muted = true; video.playsInline = true; video.autoplay = true; video.setAttribute('aria-label', 'You, in the mirror');
  canvas.setAttribute('aria-hidden', 'true'); status.setAttribute('role', 'status');
  box.append(video, canvas, status);
  host.append(box);
  video.srcObject = stream;
  try { await video.play(); } catch { /* it starts when it can */ }

  const work = el('canvas'), wctx = work.getContext('2d', { willReadFrequently: true });
  const coach = new Coach();
  const S = { stopped: false, pose: null, raf: 0, busy: false, last: 0, sounding: null, phase: '', leans: [], view: { ok: false, why: 'nobody', since: 0 }, told: {}, frames: 0, ms: 0 };
  for (const k of KEYS) S.told[k] = 'unsure';
  let g = null;
  const setStatus = (phase, text) => {
    if (!opts.onStatus && status.textContent !== text) status.textContent = text;   // a room with its own status line shows it there
    if (phase === S.phase) return; S.phase = phase;
    safe(opts.onStatus, { phase, text });
  };

  // the model loads while he already sees himself
  setStatus('loading', 'Getting ready\u2026');
  openPose({ complexity: opts.complexity }).then((p) => {
    if (S.stopped) { p.close(); return; }
    S.pose = p; setStatus('watching', ''); loop();
  }, (err) => { safe(() => console.warn('eyes: the pose model did not load', err)); if (!S.stopped) setStatus('mirror', MESSAGES.model); });

  function loop() {
    if (S.stopped) return;
    S.raf = requestAnimationFrame(loop);
    const now = performance.now();
    if (S.busy || now - S.last < MIN_GAP_MS || video.readyState < 2 || !video.videoWidth || document.hidden) return;
    S.last = now; S.busy = true;
    look(now).catch((err) => safe(() => console.warn('eyes', err))).finally(() => { S.busy = false; });
  }

  async function look(now) {
    const lm = await S.pose.send(video);
    if (S.stopped) return;
    const t0 = performance.now();
    const W = WORK_W, H = Math.round((W * video.videoHeight) / video.videoWidth);
    if (work.width !== W || work.height !== H) { work.width = W; work.height = H; g = new Float32Array(W * H); }
    wctx.drawImage(video, 0, 0, W, H);
    const img = wctx.getImageData(0, 0, W, H);
    const b = lm ? bodyFrom(lm, W, H) : null, frame = framing(b);
    let light = 0; for (let i = 0; i < img.data.length; i += 4 * 97) light += img.data[i] + img.data[i + 1] + img.data[i + 2]; light /= (img.data.length / (4 * 97)) * 3;
    if (frame.ok && light < 38) { frame.ok = false; frame.why = 'dark'; }
    let cello = null, bow = null, m = null;
    if (frame.ok) {
      m = measures(b); grey(img, g);
      cello = findCello(img, b, g);
      const t = now / 1000;
      if (cello.ok) S.leans.push([t, cello.angle]);
      while (S.leans.length && (S.leans[0][0] < t - 6 || S.leans.length > 7)) S.leans.shift();
      bow = findBow(img, b, cello, g);
    }
    const lean = leanOf(S.leans, now / 1000);
    S.seen = { view: frame.why || 'ok', cello: cello ? (cello.ok ? 'ok' : cello.why) : '', bow: bow ? (bow.ok ? 'ok' : bow.why) : '', lean, sw: b ? Math.round(b.sw) : 0 };
    const v = verdicts({ frame, m, b, bow, lean, sounding: S.sounding });
    const changes = coach.step(v, now / 1000, frame.ok);
    for (const c of changes) {
      S.told[c.key] = c.state;
      safe(opts.onCheck, { key: c.key, state: c.state, text: c.state === 'unsure' ? '' : wordsFor(c) });
    }
    // what he sees: the view status, and the guides
    if (frame.ok) { S.view = { ok: true, why: '', since: now }; setStatus('watching', ''); }
    else {
      if (S.view.ok || S.view.why !== frame.why) S.view = { ok: false, why: frame.why, since: now };
      if (now - S.view.since > 1500) setStatus('cannot-see', VIEW_WORDS[frame.why] || VIEW_WORDS.nobody);
    }
    safe(drawGuides, canvas, { W, H, b: frame.ok ? b : null, cello, bow, lean, told: S.told, verdicts: v, host: box });
    S.frames++; S.ms += performance.now() - t0;
  }

  function stop() {
    if (S.stopped) return; S.stopped = true;
    cancelAnimationFrame(S.raf);
    safe(() => stream.getTracks().forEach((tr) => tr.stop()));
    safe(() => { video.srcObject = null; });
    if (S.pose) safe(() => S.pose.close()); S.pose = null;
    safe(() => box.remove());
    safe(opts.onStatus, { phase: 'stopped', text: '' });
  }

  return {
    ok: true,
    stop,
    /** From the room's live listening: is a bowed note sounding now? Call it on every change (or every frame). */
    hear(s) { if (s && typeof s.sounding === 'boolean') S.sounding = s.sounding; },
    /** For the take's facts (bridge facts.eyes, and cam:<check> evidence keys). {reset: true} starts a new count. */
    facts(o = {}) { const f = coach.facts(); if (o && o.reset) coach.lapStart(); return f; },
    /** What it is doing now (for tests and the grown ups' view): told states, frames looked at, mean ms per look. */
    state() { return { phase: S.phase, told: Object.assign({}, S.told), frames: S.frames, ms: S.frames ? Math.round(S.ms / S.frames) : 0, model: !!S.pose, stopped: S.stopped, seen: Object.assign({}, S.seen) }; },
  };
}
