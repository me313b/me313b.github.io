/* The eyes: calm guides drawn over the mirror. The canvas is flipped like the video, so everything is drawn in the
   camera's own pixels and lands on him; there is no text here (it would read backwards). Faint white lines show
   where things should be; the star colour marks only what Nova has just asked him to change. */

const WHITE = 'rgba(255,255,255,0.5)';
let STAR = null;

function star(host) {
  if (STAR) return STAR;
  let c = '';
  try { c = getComputedStyle(host).getPropertyValue('--star').trim(); } catch { /* none */ }
  STAR = c || '#f2b632';
  return STAR;
}

function line(x, a, b, colour, width, dash) {
  x.beginPath(); x.setLineDash(dash || []); x.strokeStyle = colour; x.lineWidth = width; x.lineCap = 'round';
  x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.setLineDash([]);
}
function ring(x, p, r, colour) { x.beginPath(); x.setLineDash([]); x.strokeStyle = colour; x.lineWidth = 3; x.arc(p.x, p.y, r, 0, Math.PI * 2); x.stroke(); }

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{W, H, tf?, b, cello, bow, lean, told, host}} s the picture's size, the crop's place in it ({k, ox, oy}), the body (null when not seen), the cello, the
 *   bow, the cello's smoothed lean, the told state of each check
 */
export function drawGuides(canvas, s) {
  if (canvas.width !== s.W || canvas.height !== s.H) { canvas.width = s.W; canvas.height = s.H; }
  const x = canvas.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, s.W, s.H);
  // the body, the cello and the bow are in the crop's pixels (auto framing): place them on the camera's picture
  if (s.tf) x.setTransform(s.tf.k, 0, 0, s.tf.k, s.tf.ox, s.tf.oy);
  const b = s.b; if (!b) return;
  const sw = b.sw, up = b.up, sm = b.shoulderMid, told = s.told || {}, hi = star(s.host);
  const w = Math.max(2, sw / 40);
  // tall like a tree: a faint line up from between his shoulders, to where his head should be
  const tallFix = told.tall === 'fix';
  line(x, [sm.x, sm.y], [sm.x + up.x * 1.1 * sw, sm.y + up.y * 1.1 * sw], tallFix ? hi : WHITE, tallFix ? w * 1.4 : w * 0.8, [w * 2, w * 3]);
  // the train track for the bow: two rails where a straight bow lies, through the place the bow crosses the strings
  if (s.bow && s.bow.ok && s.lean != null && s.cello && s.cello.ok) {
    const A = s.cello.axis, L = s.bow.line, c = Math.cos, sn = Math.sin;
    const ang = ((-s.lean / 2) * Math.PI) / 180;       // half way between a turned and a rolled cello
    const dx = c(ang), dy = -sn(ang);
    // where the bow meets the strings
    const bx = L[2] - L[0], by = L[3] - L[1], den = bx * -A.uy - by * -A.ux;
    if (Math.abs(den) > 1e-6) {
      const q = ((A.x - L[0]) * -A.uy - (A.y - L[1]) * -A.ux) / den, px = L[0] + bx * q, py = L[1] + by * q;
      const fix = told.straight === 'fix', half = 1.5 * sw, gap = 0.07 * sw, nx = -dy, ny = dx;
      for (const sgn of [-1, 1]) line(x, [px - dx * half + nx * gap * sgn, py - dy * half + ny * gap * sgn], [px + dx * half + nx * gap * sgn, py + dy * half + ny * gap * sgn], fix ? hi : WHITE, fix ? w * 1.2 : w * 0.7);
    }
  }
  // the cello: only when asked to change, a dashed line leaning gently towards his left shoulder
  if (told.cello === 'fix' && s.cello && s.cello.ok) {
    const a = (10 * Math.PI) / 180, gx = Math.sin(a), gy = -Math.cos(a);
    const mx = (s.cello.top[0] + s.cello.bottom[0]) / 2, my = (s.cello.top[1] + s.cello.bottom[1]) / 2, len = 1.4 * sw;
    line(x, [mx - gx * len, my - gy * len], [mx + gx * len, my + gy * len], hi, w * 1.3, [w * 3, w * 3]);
  }
  // the elbows: a soft ring, only when asked to change
  if (told.bowarm === 'fix') ring(x, b.rElbow, 0.22 * sw, hi);
  if (told.elbow === 'fix') ring(x, b.lElbow, 0.22 * sw, hi);
}

/**
 * The Cameras set-up page's guides (round 6, for the grown ups placing a camera): a soft frame where he should be,
 * and the box round where he is now, its colour saying whether this camera is placed well for its job. No text on
 * the picture.
 * @param {HTMLCanvasElement} canvas the camera picture's size
 * @param {{W, H, box: {x, y, w, h}|null, ok: boolean, role: 'front'|'side', host}} s box: where he is (camera pixels)
 */
export function drawSetup(canvas, s) {
  if (canvas.width !== s.W || canvas.height !== s.H) { canvas.width = s.W; canvas.height = s.H; }
  const x = canvas.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, s.W, s.H);
  const w = Math.max(2, s.H / 180);
  // where he should be: the middle of the picture, head near the top, seat near the bottom
  const tw = s.role === 'side' ? s.H * 0.75 : s.H * 0.8, th = s.H * 0.9;
  x.beginPath(); x.setLineDash([w * 4, w * 4]); x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = w;
  x.roundRect ? x.roundRect((s.W - tw) / 2, s.H * 0.05, tw, th, w * 8) : x.rect((s.W - tw) / 2, s.H * 0.05, tw, th); x.stroke(); x.setLineDash([]);
  if (!s.box) return;
  x.beginPath(); x.strokeStyle = s.ok ? 'rgba(76,175,120,0.95)' : star(s.host); x.lineWidth = w * 1.5;
  x.rect(s.box.x, s.box.y, s.box.w, s.box.h); x.stroke();
}
