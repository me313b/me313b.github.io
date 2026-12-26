/* The eyes: the pose model (MediaPipe Pose, @mediapipe/pose 0.5, Apache 2.0), loaded only when the camera opens.

   Its files sit beside the practice room: in the web build in eyes/pose/ next to index.html (dev/build-room.mjs
   --web copies them, see files.mjs); in development straight from node_modules. They load from the page's own
   address, so nothing goes anywhere else, and the camera picture never leaves the laptop. */

const FILES = 'pose/';
let loading = null;

/** Where the model files are: the web build's eyes/ folder, or node_modules in development. */
export function modelBase() {
  const g = globalThis;
  if (typeof g.__CS_EYES_BASE__ === 'string') return g.__CS_EYES_BASE__;
  const built = g.__CS_BUILT__;
  if (built && built.room) return new URL('eyes/', g.location.href).href;
  return new URL('/node_modules/@mediapipe/', g.location.href).href;
}

/** Can this browser run the model here? (WebAssembly with SIMD, a page served over http or https, a camera API.) */
export function canRun() {
  const g = globalThis;
  try {
    if (!g.location || !/^https?:$/.test(g.location.protocol)) return false;
    if (g.isSecureContext === false) return false;
    if (!g.navigator || !g.navigator.mediaDevices || typeof g.navigator.mediaDevices.getUserMedia !== 'function') return false;
    if (typeof g.WebAssembly !== 'object') return false;
    // a tiny module that uses one SIMD instruction (i8x16.splat)
    const simd = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
    if (!g.WebAssembly.validate(simd)) return false;
    const c = g.document && g.document.createElement('canvas');
    if (!c || !(c.getContext('webgl2') || c.getContext('webgl'))) return false;
    return true;
  } catch { return false; }
}

/* The models start strictly one after another, whoever asks (the pose model, the hand model, the face model; a warm
   and a camera's own first need of one). The MediaPipe solutions share names on the page while they start, so two
   starting at once take each other's files ("File not found: eyes/face/hands_solution_packed_assets.data"). */
let starting = Promise.resolve();
/** Run `fn` (a model's whole start) when every start asked for before it has ended, well or badly. */
export function oneStart(fn) {
  const p = starting.then(fn, fn);
  starting = p.then(() => null, () => null);
  return p;
}
/** A model's first look, on an empty picture, inside its start: the files it fetches only then are fetched in its turn. */
export async function firstLook(solution) {
  try {
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(64, 64) : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 64, 64);
    await solution.send({ image: c });
  } catch { /* the real looks will tell */ }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(); s.onerror = () => reject(new Error('could not load ' + src));
    document.head.append(s);
  });
}

/* One pose model for the page, shared by every camera (round 6: a second camera on his left side). The cameras take
   turns: one look at a time, the next camera's look waits for the one before (so the page is never held by two at
   once), and the model forgets its tracking when the picture comes from another camera. */
let shared = null, users = 0, queue = Promise.resolve(), lastKey = null;

/**
 * A pose model, ready. send(source) gives the landmarks of the one person it sees, or null.
 * @param {{complexity?: 0|1, key?: string}} [opt] complexity 1 (full, the default) is surer about arms; 0 (lite) is
 *   lighter. `key` names the camera (looks from different keys take turns and do not share tracking)
 * @returns {Promise<{send(source): Promise<number[][]|null>, reset(): void, close(): void}>}
 */
export async function openPose(opt = {}) {
  const base = modelBase();
  if (!shared) shared = oneStart(async () => {
    if (!globalThis.Pose) { loading = loading || loadScript(base + FILES + 'pose.js'); try { await loading; } catch (err) { loading = null; throw err; } }
    const Pose = globalThis.Pose;
    if (typeof Pose !== 'function') throw new Error('pose model missing');
    const pose = new Pose({ locateFile: (f) => base + FILES + f });
    pose.setOptions({ modelComplexity: opt.complexity === 0 ? 0 : 1, smoothLandmarks: true, enableSegmentation: false, smoothSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
    const box = { pose, last: null };
    pose.onResults((r) => { box.last = r && r.poseLandmarks ? r.poseLandmarks.map((p) => [p.x, p.y, p.z, p.visibility == null ? 1 : p.visibility]) : null; });
    await pose.initialize(); await firstLook(pose); box.last = null;
    return box;
  }).catch((err) => { shared = null; throw err; });
  const box = await shared; users++;
  const key = opt.key || 'camera' + users;
  let closed = false;
  return {
    send(source) {
      if (closed) return Promise.resolve(null);
      const turn = queue.then(async () => {
        if (closed) return null;
        if (lastKey !== key) { try { box.pose.reset(); } catch { /* fine */ } lastKey = key; }
        box.last = null; await box.pose.send({ image: source }); return box.last;
      });
      queue = turn.catch(() => null);
      return turn;
    },
    reset() { if (lastKey === key) lastKey = null; },
    close() {
      if (closed) return; closed = true; users--;
      if (users <= 0) { users = 0; const s = shared; shared = null; lastKey = null; if (s) s.then((b) => { try { const p = b.pose.close(); if (p && p.catch) p.catch(() => {}); } catch { /* gone */ } }, () => {}); }
    },
  };
}


/* The close look's own pose model (round 9): the heaviest one, for going through a take's film again once he has
   stopped playing, when nothing has to keep pace. It is a second model beside the live one (which keeps its
   tracking), loaded the first time a take is gone through again, and it does no smoothing of its own: the film is
   smoothed afterwards from both sides. */
let heavy = null, heavyQueue = Promise.resolve();
/**
 * @returns {Promise<{send(source): Promise<number[][]|null>, reset(): void, close(): void, heavy: true}>} rejects when it cannot load
 */
export async function openPoseClose() {
  const base = modelBase();
  if (!heavy) heavy = oneStart(async () => {
    if (!globalThis.Pose) { loading = loading || loadScript(base + FILES + 'pose.js'); try { await loading; } catch (err) { loading = null; throw err; } }
    const Pose = globalThis.Pose;
    if (typeof Pose !== 'function') throw new Error('pose model missing');
    const pose = new Pose({ locateFile: (f) => base + FILES + f });
    pose.setOptions({ modelComplexity: 2, smoothLandmarks: false, enableSegmentation: false, smoothSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
    const box = { pose, last: null };
    pose.onResults((r) => { box.last = r && r.poseLandmarks ? r.poseLandmarks.map((p) => [p.x, p.y, p.z, p.visibility == null ? 1 : p.visibility]) : null; });
    await pose.initialize(); await firstLook(pose); box.last = null;
    return box;
  }).catch((err) => { heavy = null; throw err; });
  const box = await heavy;
  return {
    heavy: true,
    send(source) {
      const turn = heavyQueue.then(async () => { box.last = null; await box.pose.send({ image: source }); return box.last; });
      heavyQueue = turn.catch(() => null);
      return turn;
    },
    reset() { try { box.pose.reset(); } catch { /* fine */ } },
    close() { /* kept for the visit: the next take is gone through with it too */ },
  };
}
