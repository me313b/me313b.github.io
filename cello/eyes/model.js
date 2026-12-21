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

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(); s.onerror = () => reject(new Error('could not load ' + src));
    document.head.append(s);
  });
}

/**
 * A pose model, ready. send(source) gives the landmarks of the one person it sees, or null.
 * @param {{complexity?: 0|1}} [opt] 1 (full, the default) is surer about arms; 0 (lite) is lighter
 * @returns {Promise<{send(source): Promise<number[][]|null>, close(): void}>}
 */
export async function openPose(opt = {}) {
  const base = modelBase();
  if (!globalThis.Pose) { loading = loading || loadScript(base + FILES + 'pose.js'); try { await loading; } catch (err) { loading = null; throw err; } }
  const Pose = globalThis.Pose;
  if (typeof Pose !== 'function') throw new Error('pose model missing');
  const pose = new Pose({ locateFile: (f) => base + FILES + f });
  pose.setOptions({ modelComplexity: opt.complexity === 0 ? 0 : 1, smoothLandmarks: true, enableSegmentation: false, smoothSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
  let last = null;
  pose.onResults((r) => { last = r && r.poseLandmarks ? r.poseLandmarks.map((p) => [p.x, p.y, p.z, p.visibility == null ? 1 : p.visibility]) : null; });
  await pose.initialize();
  let closed = false;
  return {
    async send(source) { if (closed) return null; last = null; await pose.send({ image: source }); return last; },
    reset() { try { pose.reset(); } catch { /* fine */ } },
    close() { if (closed) return; closed = true; try { const p = pose.close(); if (p && p.catch) p.catch(() => {}); } catch { /* gone */ } },
  };
}
