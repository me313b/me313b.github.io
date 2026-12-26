/* The eyes: a small video of a take, for Nova (WebCodecs, Chrome). The crop round him (auto framing) is drawn at
   256 x 320, 12 frames a second, and encoded as VP8 at about 100 kbit/s: 30 s of playing is about 300 to 400 KB.
   ClipWorker makes it in a worker (the usual way); ClipRecorder on the page is kept for a browser without
   MediaStreamTrackProcessor.
   The frames go from the camera to the encoder on this page and into the take's results, which go only into the hub
   page on this laptop (CSR3, A1). Nothing is stored here.

   decodeClip() is the other half, for the hub: it gives the frames back as VideoFrames (the caller draws and closes
   them). Both never throw and never reject. */

export const CLIP = Object.freeze({ codec: 'vp8', width: 256, height: 320, fps: 12, bitrate: 100_000, keyEvery: 2, maxSecs: 150 });

/* The whole picture of a take (round 9), for the close look after he has stopped playing: every frame the camera
   took, at the camera's own sharpness where the computer has a chip for it (H.264 made by the graphics hardware), or
   smaller and lighter where the page would have to make it itself. It is kept in memory only until the take has been
   gone through again, never stored and never sent. Made by the same worker code as the small clip, with no crop. */
export const FULL = Object.freeze({ fps: 30, keyEvery: 1, maxSecs: 150 });
/**
 * How this computer can film the whole picture of a camera `w` by `h`, or null when it cannot.
 * @returns {Promise<object|null>} options for a ClipWorker
 */
export async function fullConfig(w, h) {
  if (!(w > 0) || !(h > 0) || typeof VideoEncoder !== 'function') return null;
  const even = (x) => Math.max(2, Math.round(x / 2) * 2), fit = (maxW) => { const k = Math.min(1, maxW / w); return [even(w * k), even(h * k)]; };
  const tries = [];
  for (const maxW of [1920, 1280]) { const [W, H] = fit(maxW); if (maxW === 1280 && w <= 1280 && tries.length) break; tries.push({ codec: W * H > 1280 * 720 ? 'avc1.640028' : 'avc1.42E01F', width: W, height: H, bitrate: W * H > 1280 * 720 ? 8_000_000 : 4_500_000, extra: { hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } }, made: 'chip' }); }
  { const [W, H] = fit(960); tries.push({ codec: 'vp8', width: W, height: H, bitrate: 2_200_000, fps: 24, made: 'page' }); }
  for (const t of tries) {
    const o = Object.assign({}, FULL, t);
    try {
      const r = await VideoEncoder.isConfigSupported(Object.assign({ codec: o.codec, width: o.width, height: o.height, bitrate: o.bitrate, framerate: o.fps }, o.extra || {}));
      if (!r || !r.supported) continue;
      if (typeof VideoDecoder === 'function') { const d = await VideoDecoder.isConfigSupported({ codec: o.codec, codedWidth: o.width, codedHeight: o.height }); if (!d || !d.supported) continue; }
      return o;
    } catch { /* the next one */ }
  }
  return null;
}

/** Can this browser make a clip? */
export async function clipSupported(o = CLIP) {
  try {
    if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return false;
    const r = await VideoEncoder.isConfigSupported(Object.assign({ codec: o.codec, width: o.width, height: o.height, bitrate: o.bitrate, framerate: o.fps }, o.extra || {}));
    return !!(r && r.supported);
  } catch { return false; }
}

/**
 * Records one take's clip. add() is called for camera frames (it keeps 12 a second); stop() gives the clip.
 *   const rec = new ClipRecorder(); await rec.open();
 *   rec.add(video, box, t)     // the camera's <video>, the crop {x, y, w, h} in its pixels, the frame's time (seconds, any one clock)
 *   const clip = await rec.stop();
 */
export class ClipRecorder {
  constructor(o = {}) {
    this.o = Object.assign({}, CLIP, o);
    this.chunks = []; this.t0 = null; this.tLast = null; this.next = 0; this.n = 0; this.bytes = 0; this.config = null; this.failed = false; this.closed = false;
    this.canvas = null; this.ctx = null; this.enc = null;
  }
  async open() {
    const o = this.o;
    if (!(await clipSupported(o))) { this.failed = true; return false; }
    try {
      this.canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(o.width, o.height) : Object.assign(document.createElement('canvas'), { width: o.width, height: o.height });
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.enc = new VideoEncoder({
        output: (chunk, meta) => {
          if (meta && meta.decoderConfig && !this.config) { const c = meta.decoderConfig; this.config = { codec: c.codec, codedWidth: c.codedWidth || o.width, codedHeight: c.codedHeight || o.height }; if (c.description) this.config.description = new Uint8Array(c.description instanceof ArrayBuffer ? c.description : c.description.buffer || c.description); }
          const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
          this.chunks.push({ t: chunk.timestamp / 1e6, key: chunk.type === 'key', data }); this.bytes += data.length;
        },
        error: () => { this.failed = true; },
      });
      this.enc.configure({ codec: o.codec, width: o.width, height: o.height, bitrate: o.bitrate, framerate: o.fps, latencyMode: 'realtime' });
      return true;
    } catch { this.failed = true; return false; }
  }
  /** One camera frame, if it is time for the next one (12 a second); `t` in seconds. Returns true when it was used. */
  add(source, box, t) {
    if (this.failed || this.closed || !this.enc || !Number.isFinite(t)) return false;
    if (this.t0 == null) this.t0 = t;
    const rel = t - this.t0;
    if (rel < this.next - 0.5 / this.o.fps || rel > this.o.maxSecs) return false;
    try {
      const o = this.o, c = this.ctx;
      c.fillStyle = '#000'; c.fillRect(0, 0, o.width, o.height);
      c.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, o.width, o.height);
      const frame = new VideoFrame(this.canvas, { timestamp: Math.round(rel * 1e6), duration: Math.round(1e6 / o.fps) });
      const key = this.n === 0 || Math.floor(rel / o.keyEvery) > Math.floor((this.tLast == null ? -1 : this.tLast) / o.keyEvery);
      if (this.enc.encodeQueueSize > 6) { frame.close(); return false; }   // the encoder is behind: skip rather than pile up
      this.enc.encode(frame, { keyFrame: key }); frame.close();
      this.n++; this.tLast = rel; this.next = Math.max(this.next + 1 / o.fps, rel + 0.5 / o.fps);
      return true;
    } catch { this.failed = true; return false; }
  }
  /** The clip: {codec, width, height, fps, t0, secs, frames, bytes, chunks: [{t, key, data}], decoderConfig}, or null. */
  async stop() {
    if (this.closed) return null; this.closed = true;
    try { if (this.enc && this.enc.state === 'configured') await this.enc.flush(); } catch { this.failed = true; }
    try { if (this.enc && this.enc.state !== 'closed') this.enc.close(); } catch { /* gone */ }
    if (this.failed || !this.chunks.length || !this.config) return null;
    const o = this.o, last = this.chunks[this.chunks.length - 1];
    return { codec: o.codec, width: o.width, height: o.height, fps: o.fps, t0: this.t0, secs: Math.round((last.t + 1 / o.fps) * 1000) / 1000, frames: this.chunks.length, bytes: this.bytes, chunks: this.chunks, decoderConfig: this.config };
  }
  cancel() { this.closed = true; this.chunks = []; try { if (this.enc && this.enc.state !== 'closed') this.enc.close(); } catch { /* gone */ } }
}

/* ---------- the camera's frames in a worker (the usual way) ----------
   The pose model runs on the page and can hold it for a long moment on a slow computer. So the clip is made in a
   worker: the camera's frames go to it straight (a MediaStreamTrackProcessor's stream, handed over; Chrome then feeds
   the worker without the page), and the worker crops, draws and encodes them. The page only sends the crop's place
   after each look. Each frame keeps the time the camera took it. */

// the worker's whole code (it is started from this function's text, so it needs no file of its own). It reads the
// camera's frames all the time the camera is open and lets them go at once, except during a take
function clipWorkerMain() {
  let reader = null, offset = Infinity, take = null, target = null, seen = 0;
  const ease = (T, dtMs) => { if (!T.cur) { T.cur = Object.assign({}, target); return; } const k = 1 - Math.exp(-Math.max(0, dtMs) / 250); for (const p of ['x', 'y', 'w', 'h']) T.cur[p] += (target[p] - T.cur[p]) * k; };
  function begin(m) {
    const o = m.o, T = { id: m.id, o, from: m.from, chunks: [], config: null, firstTs: null, lastTs: null, lastRel: null, next: 0, n: 0, used: 0, bytes: 0, failed: false, cur: null };
    try {
      T.canvas = new OffscreenCanvas(o.width, o.height); T.ctx = T.canvas.getContext('2d', { alpha: false });
      T.enc = new VideoEncoder({
        output: (chunk, meta) => {
          if (meta && meta.decoderConfig && !T.config) { const c = meta.decoderConfig; T.config = { codec: c.codec, codedWidth: c.codedWidth || o.width, codedHeight: c.codedHeight || o.height }; }
          const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); T.chunks.push({ t: chunk.timestamp / 1e6, key: chunk.type === 'key', data }); T.bytes += data.length;
        },
        error: () => { T.failed = true; },
      });
      T.enc.configure(Object.assign({ codec: o.codec, width: o.width, height: o.height, bitrate: o.bitrate, framerate: o.fps, latencyMode: 'realtime' }, o.extra || {}));
    } catch { T.failed = true; }
    return T;
  }
  async function finish(T, send) {
    try { if (T.enc && T.enc.state === 'configured') await T.enc.flush(); } catch { T.failed = true; }
    try { if (T.enc && T.enc.state !== 'closed') T.enc.close(); } catch { /* gone */ }
    if (!send) return;
    if (T.failed || !T.chunks.length || !T.config || T.firstTs == null) { self.postMessage({ type: 'clip', id: T.id, clip: null, seen, used: T.used }); return; }
    // each frame's time on the shared clock: its capture time plus the smallest gap seen between a frame's capture and
    // its arrival (the camera's clock to this one). A busy computer learns that gap late, so frames from just before
    // the take may have come in: start at the last key frame at or before the take's start
    const t0Epoch = T.firstTs + offset;
    let k = 0; for (let i = 0; i < T.chunks.length; i++) { if (t0Epoch + T.chunks[i].t * 1000 > T.from + 1) break; if (T.chunks[i].key) k = i; }
    let chunks = T.chunks, base = 0;
    if (k > 0) { base = chunks[k].t; chunks = chunks.slice(k).map((c) => ({ t: Math.round((c.t - base) * 1e6) / 1e6, key: c.key, data: c.data })); }
    const last = chunks[chunks.length - 1], bytes = chunks.reduce((a, c) => a + c.data.length, 0);
    const clip = { codec: T.o.codec, width: T.o.width, height: T.o.height, fps: T.o.fps, t0Epoch: t0Epoch + base * 1000, secs: Math.round((last.t + 1 / T.o.fps) * 1000) / 1000, frames: chunks.length, bytes, chunks, decoderConfig: T.config };
    T.chunks = chunks;
    self.postMessage({ type: 'clip', id: T.id, clip, seen, used: T.used }, T.chunks.map((c) => c.data.buffer));
  }
  self.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'open') { reader = m.readable.getReader(); pump(); self.postMessage({ type: 'opened' }); }
    else if (m.type === 'box') target = m.box;
    else if (m.type === 'take') { if (take) finish(take, false); take = begin(m); }
    else if (m.type === 'cancel') { if (take && take.id === m.id) { const T = take; take = null; finish(T, false); } }
    else if (m.type === 'stop') {
      const T = take && take.id === m.id ? take : null;
      if (!T) { self.postMessage({ type: 'clip', id: m.id, clip: null, seen, used: 0 }); return; }
      // the frames taken up to the moment of the stop may still be on their way (a busy computer): keep taking them
      // until one taken after the stop comes, or none comes for 4 s
      T.until = m.until; const end = () => { if (take === T) { take = null; finish(T, true); } };
      T.endTimer = setTimeout(end, 4000); T.end = end;
    }
    else if (m.type === 'stats') self.postMessage({ type: 'stats', seen, take: take ? { used: take.used, chunks: take.chunks.length, queue: take.enc ? take.enc.encodeQueueSize : null, failed: take.failed } : null });
  };
  async function pump() {
    for (;;) {
      let r; try { r = await reader.read(); } catch { break; }
      if (r.done) break;
      const f = r.value, arrive = performance.timeOrigin + performance.now(), ts = f.timestamp / 1000; seen++;
      offset = Math.min(offset, arrive - ts);
      const T = take;
      if (T && T.until != null) { clearTimeout(T.endTimer); if (ts + offset >= T.until) { f.close(); T.end(); continue; } T.endTimer = setTimeout(T.end, 4000); }
      if (!T || T.failed || ts + offset < T.from) { f.close(); continue; }
      // before the first look: the middle of the picture, at the crop's shape, until the page says where he is
      if (!target) { const h = f.displayHeight, w = Math.min(f.displayWidth, (h * T.o.width) / T.o.height); target = { x: (f.displayWidth - w) / 2, y: 0, w, h, camW: f.displayWidth, camH: f.displayHeight }; }
      if (T.firstTs == null) T.firstTs = ts;
      const rel = (ts - T.firstTs) / 1000;
      if (rel > T.o.maxSecs || rel < T.next - 0.5 / T.o.fps || T.enc.encodeQueueSize > 6) { f.close(); continue; }
      try {
        const kx = f.displayWidth / (target.camW || f.displayWidth), ky = f.displayHeight / (target.camH || f.displayHeight);
        ease(T, T.lastTs == null ? 0 : ts - T.lastTs); T.lastTs = ts;
        const c = T.cur, sx = Math.max(0, c.x * kx), sy = Math.max(0, c.y * ky), sw = Math.min(f.displayWidth - sx, c.w * kx), sh = Math.min(f.displayHeight - sy, c.h * ky);
        T.ctx.fillStyle = '#000'; T.ctx.fillRect(0, 0, T.o.width, T.o.height);
        T.ctx.drawImage(f, sx, sy, sw, sh, 0, 0, T.o.width, T.o.height); f.close();
        const vf = new VideoFrame(T.canvas, { timestamp: Math.round(rel * 1e6), duration: Math.round(1e6 / T.o.fps) });
        const key = T.n === 0 || Math.floor(rel / T.o.keyEvery) > Math.floor((T.lastRel == null ? -1 : T.lastRel) / T.o.keyEvery);
        T.enc.encode(vf, { keyFrame: key }); vf.close();
        T.n++; T.used++; T.lastRel = rel; T.next = Math.max(T.next + 1 / T.o.fps, rel + 0.5 / T.o.fps);
      } catch { try { f.close(); } catch { /* gone */ } T.failed = true; }
    }
  }
}

/** Can the clip be made in a worker here (Chrome: MediaStreamTrackProcessor, OffscreenCanvas, VideoEncoder in workers)? */
export function workerClipPossible() {
  return typeof MediaStreamTrackProcessor === 'function' && typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof Blob === 'function';
}

/**
 * The clips of every take while the camera is open, made in one worker fed by its own copy of the camera's track.
 *   const cw = new ClipWorker(track); await cw.open();
 *   cw.take(id)                          // a take begins now (frames taken from this moment on)
 *   cw.box({x, y, w, h}, camW, camH)     // after each look: where he is, in the camera's pixels
 *   const clip = await cw.stop(id);      // {…, t0Epoch: ms since 1970 on the page's clock (timeOrigin + now), camera: {seen, used}} or null
 *   cw.cancel(id); cw.close();
 */
export class ClipWorker {
  constructor(track, o = {}) { this.o = Object.assign({}, CLIP, o); this.src = track; this.track = null; this.worker = null; this.url = null; this.closed = false; this.waiting = new Map(); this.pending = null; this.n = 0; this.queue = []; }
  // messages before the worker is there wait for it, in order
  post(m) { if (this.closed) return; if (this.worker && !this.queue) this.worker.postMessage(m); else (this.queue || (this.queue = [])).push(m); }
  async open() {
    try {
      if (!workerClipPossible() || !(await clipSupported(this.o))) return false;
      this.track = this.src.clone();
      const proc = new MediaStreamTrackProcessor({ track: this.track });
      this.url = URL.createObjectURL(new Blob(['(' + clipWorkerMain.toString() + ')();'], { type: 'text/javascript' }));
      this.worker = new Worker(this.url);
      this.worker.onmessage = (e) => { const m = e.data || {}; const w = this.waiting.get(m.type + ':' + (m.id || '')); if (w) { this.waiting.delete(m.type + ':' + (m.id || '')); w(m); } };
      this.worker.onerror = () => { for (const w of this.waiting.values()) w(null); this.waiting.clear(); };
      const opened = this.wait('opened', '', 0);
      this.worker.postMessage({ type: 'open', readable: proc.readable }, [proc.readable]);
      if (this.pending) this.worker.postMessage({ type: 'box', box: this.pending });
      const q = this.queue || []; this.queue = null; for (const m of q) this.worker.postMessage(m);
      // (no time limit: on a busy computer the answer can be late; takes are already being filmed by then)
      return !!(await opened);
    } catch { this.close(); return false; }
  }
  wait(type, id, ms) { return new Promise((res) => { this.waiting.set(type + ':' + id, res); if (ms) setTimeout(() => { if (this.waiting.delete(type + ':' + id)) res(null); }, ms); }); }
  take(id = 'take' + ++this.n) { this.post({ type: 'take', id, o: this.o, from: performance.timeOrigin + performance.now() }); return id; }
  box(b, camW, camH) { if (!b || this.closed) return; this.pending = { x: b.x, y: b.y, w: b.w, h: b.h, camW, camH }; if (this.worker && !this.queue) this.worker.postMessage({ type: 'box', box: this.pending }); }
  /** Progress, for tests: {seen, take: {used, chunks, queue, failed} | null} or null. */
  async stats() { if (this.closed) return null; const p = this.wait('stats', '', 60000); this.post({ type: 'stats' }); return p; }
  async stop(id) {
    if (this.closed) return null;
    const p = this.wait('clip', id, 60000);   // (a very busy computer can take this long to answer)
    this.post({ type: 'stop', id, until: performance.timeOrigin + performance.now() });
    const out = await p;
    if (!out || !out.clip) return null;
    out.clip.camera = { seen: out.seen, used: out.used };   // frames the camera gave the worker, and how many went in
    return out.clip;
  }
  cancel(id) { this.post({ type: 'cancel', id }); }
  close() {
    if (this.closed) return; this.closed = true;
    for (const w of this.waiting.values()) w(null); this.waiting.clear();
    try { this.worker && this.worker.terminate(); } catch { /* gone */ } try { this.track && this.track.stop(); } catch { /* gone */ } try { this.url && URL.revokeObjectURL(this.url); } catch { /* gone */ }
    this.worker = null; this.track = null;
  }
}

/**
 * The hub's half: decode a clip. `onFrame(frame, t)` gets each VideoFrame (t: seconds from the clip's start) and must
 * close it. Resolves {ok: true, frames} or {ok: false, problem: 'no-decoder' | 'damaged'}.
 */
export async function decodeClip(clip, onFrame) {
  if (typeof VideoDecoder !== 'function') return { ok: false, problem: 'no-decoder' };
  if (!clip || !Array.isArray(clip.chunks) || !clip.chunks.length || !clip.decoderConfig) return { ok: false, problem: 'damaged' };
  let n = 0, bad = false;
  try {
    const dec = new VideoDecoder({ output: (f) => { n++; try { onFrame(f, f.timestamp / 1e6); } catch { try { f.close(); } catch { /* gone */ } } }, error: () => { bad = true; } });
    dec.configure(clip.decoderConfig);
    for (const c of clip.chunks) dec.decode(new EncodedVideoChunk({ type: c.key ? 'key' : 'delta', timestamp: Math.round(c.t * 1e6), data: c.data }));
    await dec.flush(); dec.close();
  } catch { bad = true; }
  return bad && !n ? { ok: false, problem: 'damaged' } : { ok: true, frames: n };
}

/**
 * One still from a clip (round 6 snapshots): the frame shown at clip time `t` (seconds from the clip's start; for a
 * tape time T, t = T - clip.t0), as an ImageBitmap the caller draws and closes. Decodes from the key frame before it.
 * Resolves {ok: true, bitmap, t} or {ok: false, problem: 'no-decoder' | 'damaged' | 'none'}.
 */
export async function frameAt(clip, t) {
  if (!clip || !Array.isArray(clip.chunks) || !clip.chunks.length) return { ok: false, problem: 'damaged' };
  let k = 0; for (let i = 0; i < clip.chunks.length; i++) { if (clip.chunks[i].t > t + 1e-6) break; if (clip.chunks[i].key) k = i; }
  let j = k; while (j + 1 < clip.chunks.length && clip.chunks[j + 1].t <= t + 1e-6) j++;
  const part = Object.assign({}, clip, { chunks: clip.chunks.slice(k, j + 1) });
  let got = null, gotT = null;
  const r = await decodeClip(part, (f, ft) => { if (got) got.close(); got = f; gotT = ft; });
  if (!r.ok) { if (got) got.close(); return r; }
  if (!got) return { ok: false, problem: 'none' };
  try { const bitmap = await createImageBitmap(got); got.close(); return { ok: true, bitmap, t: gotT }; } catch { try { got.close(); } catch { /* gone */ } return { ok: false, problem: 'damaged' }; }
}
