/* The eyes: which way his head is turned and where his eyes point (round 7, the posture assessment). MediaPipe Face Mesh
   (@mediapipe/face_mesh 0.4, Apache 2.0) runs on a crop round his head, found by the pose model and made bigger, so the
   small face of a laptop camera fills it. It gives 478 points with both irises. It loads from the room's own address like
   the other models, and nothing it sees is kept: only four angles a look go into the timeline.

   The nose and ears of the pose model could only tell a clear turn of the head. A glance down at the left hand is mostly
   the eyes, so the eyes are read here. */
import { modelBase, oneStart, firstLook } from './model.js';

export const FACE_CROP = 256;   // the crop's size in pixels, square

let loading = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(); s.onerror = () => reject(new Error('could not load ' + src)); document.head.append(s);
  });
}

/* One face model for the page, shared and used one look at a time, like the hand model (hands.js). */
let shared = null, users = 0, queue = Promise.resolve(), lastKey = null;

/** The face model, ready: send(source) gives the 478 landmarks [x, y, z] (0..1 of the source), or null. */
export async function openFace(opt = {}) {
  const base = modelBase();
  if (!shared) shared = oneStart(async () => {
    if (!globalThis.FaceMesh) { loading = loading || loadScript(base + 'face/face_mesh.js'); try { await loading; } catch (err) { loading = null; throw err; } }
    const FaceMesh = globalThis.FaceMesh; if (typeof FaceMesh !== 'function') throw new Error('face model missing');
    const mesh = new FaceMesh({ locateFile: (f) => base + 'face/' + f });
    mesh.setOptions({ maxNumFaces: 1, refineLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
    const box = { mesh, last: null };
    mesh.onResults((r) => { box.last = r && r.multiFaceLandmarks && r.multiFaceLandmarks[0] ? r.multiFaceLandmarks[0].map((p) => [p.x, p.y, p.z]) : null; });
    await mesh.initialize(); await firstLook(mesh); box.last = null;
    return box;
  }).catch((err) => { shared = null; throw err; });
  const box = await shared; users++;
  const key = opt.key || 'face' + users;
  let closed = false;
  return {
    send(source) {
      if (closed) return Promise.resolve(null);
      const turn = queue.then(async () => {
        if (closed) return null;
        if (lastKey !== key) { try { box.mesh.reset(); } catch { /* fine */ } lastKey = key; }
        box.last = null; await box.mesh.send({ image: source }); return box.last;
      });
      queue = turn.catch(() => null);
      return turn;
    },
    close() {
      if (closed) return; closed = true; users--;
      if (users <= 0) { users = 0; const s = shared; shared = null; lastKey = null; if (s) s.then((b) => { try { const p = b.mesh.close(); if (p && p.catch) p.catch(() => {}); } catch { /* gone */ } }, () => {}); }
    },
  };
}

/** The square round his head in a picture (pixels), from the pose (body.js). Null when his head is not seen. */
export function faceBox(b) {
  if (!b || !(b.nose.v >= 0.5) || !(b.lEar.v >= 0.3 || b.rEar.v >= 0.3)) return null;
  const pts = [b.nose, b.lEar, b.rEar].filter((p) => p.v >= 0.3), cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const ears = Math.hypot(b.lEar.x - b.rEar.x, b.lEar.y - b.rEar.y), side = Math.max(32, 2.3 * ears, 1.05 * Math.min(b.sw, 3.2 * Math.max(ears, 1)));
  return { x: cx - side / 2, y: cy - side * 0.48, w: side, h: side };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]) || 1, unit = (a) => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const deg = (r) => (r * 180) / Math.PI, clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/* What the numbers rest on (tests: real pictures through the real model, and real meshes turned by known angles):
     the head's turn and tip follow a rigid turn of the mesh to within a degree, and read the same to 3 degrees on a
     picture and its mirror image; a level face reads about 8 degrees "down" (the forehead sits back of the chin), which
     is taken off here;
     the eyes are rougher: about 5 degrees between a picture and its mirror, and wild when the lids are lowered or the
     eye is small, so they are given only while both lids are open enough, and nobody should rest on them alone. */
const PITCH0 = 8;          // a level face's reading, degrees
const IRIS_FWD = 0.09;     // the iris sits this far forward of the line between the eye's corners, in eye widths (the model's own meshes: 0.08 to 0.10 facing the camera)
const IRIS_UP = 0.07;      // and this far above it, looking level
const EYE_R = 0.36;        // the iris's turning radius in eye widths (two faces turned 23 and 33 degrees with their eyes on the camera read right with 0.30 to 0.36; an eyeball's own measure is 0.36 to 0.43)
const LIDS_OPEN = 0.2;     // the lids apart over the eye's width: under this the iris is mostly hidden (looking at the camera 0.28 to 0.45; eyes cast down 0.07 to 0.18)

/**
 * The head's and the eyes' direction, in degrees from facing the camera: `hy`, `gy` + to his left (the picture's right);
 * `hp`, `gp` + down. `g…` is the head with the eyes in it; null when the eyes cannot be read (lids lowered, the head
 * turned too far, no irises). `open`: how open his eyes are (lids apart over the eye's width). Null when the points do
 * not make a face.
 * @param {number[][]} lm 478 landmarks (468 without irises), x, y, z in one unit
 * @returns {{hy: number, hp: number, gy: number|null, gp: number|null, roll: number, open: number|null}|null}
 */
export function headFrom(lm) {
  try {
    if (!Array.isArray(lm) || lm.length < 468) return null;
    for (const i of [10, 152, 234, 454]) if (!Array.isArray(lm[i]) || !lm[i].slice(0, 3).every(Number.isFinite)) return null;
    // his right cheek to his left cheek, and chin to forehead; what is square to both points out of his face
    const across = unit(sub(lm[454], lm[234])), upRaw = sub(lm[10], lm[152]), up = unit(sub(upRaw, across.map((x) => x * dot(upRaw, across))));
    const f = unit(cross(across, up));     // (x to the picture's right, y down, z away from the camera: a face on the camera points to minus z)
    if (!(f[2] < 0)) return null;          // the back of a head
    const hy = deg(Math.atan2(f[0], -f[2])), hp = deg(Math.atan2(f[1], Math.hypot(f[0], f[2]))) - PITCH0, roll = deg(Math.atan2(across[1], across[0]));
    if (![hy, hp].every(Number.isFinite) || Math.abs(hy) > 85) return null;
    let gy = null, gp = null, open = null;
    if (lm.length >= 478 && [33, 133, 159, 145, 362, 263, 386, 374, 468, 473].every((i) => Array.isArray(lm[i]) && lm[i].slice(0, 3).every(Number.isFinite))) {
      // each iris's place between its eye's corners, in the head's own axes. Only the picture's x and y of the iris are
      // used (its depth is the model's guess): the part of them that is the iris standing forward of the corners is
      // taken off, and the rest is solved for across and up
      const det = across[0] * up[1] - across[1] * up[0];
      const eye = (iris, a, b, top, low) => {
        const w = len(sub(lm[a], lm[b])), dx = (lm[iris][0] - (lm[a][0] + lm[b][0]) / 2) - IRIS_FWD * w * f[0], dy = (lm[iris][1] - (lm[a][1] + lm[b][1]) / 2) - IRIS_FWD * w * f[1];
        return { x: (dx * up[1] - dy * up[0]) / det / w, y: (across[0] * dy - across[1] * dx) / det / w - IRIS_UP, open: len(sub(lm[top], lm[low])) / w };
      };
      const R = eye(468, 33, 133, 159, 145), L = eye(473, 362, 263, 386, 374), wR = clamp(1 - hy / 60, 0.1, 1), wL = clamp(1 + hy / 60, 0.1, 1);     // (the eye nearer the camera counts for more)
      open = (R.open * wR + L.open * wL) / (wR + wL);
      if (Math.abs(det) >= 0.45 && Math.abs(hy) <= 50 && open >= LIDS_OPEN && Math.min(R.open, L.open) >= 0.6 * LIDS_OPEN) {
        const x = (R.x * wR + L.x * wL) / (wR + wL), y = -(R.y * wR + L.y * wL) / (wR + wL);
        gy = hy + clamp(deg(Math.asin(clamp(x / EYE_R, -0.7, 0.7))), -40, 40); gp = hp + clamp(deg(Math.asin(clamp(y / EYE_R, -0.6, 0.6))), -30, 30);
        if (![gy, gp].every(Number.isFinite)) { gy = null; gp = null; }
      }
    }
    return { hy, hp, gy, gp, roll, open };
  } catch { return null; }
}
