/* When does he get tired? (pure). One practice, go by go: the camera and the sound together.

   No camera can see tiredness. What can be measured is what tiredness does: he sits lower, his bow arm sinks, his left
   hand leaves its place more, he fidgets, more notes slip, the sound gets less steady, and he needs longer between goes.
   One of these alone means nothing (a new, harder tune does it too). So a time is told only when two or more of them
   have got worse against his own first goes, from that go to the end, and it is told as "maybe".

   Kept honest (round 8, tried on made up practices with and without a planted decline):
     · "to the end" is meant: a sign must still be there in his last goes. A harder tune in the middle, after which he
       plays as he began, is not tiredness
     · wrong notes and an unsteady sound depend on the tune, so they are compared only between goes of the tunes he
       began with; when every later go is of another tune, they say nothing
     · being out of position more is the same thing as sitting lower or the hand leaving, seen again: it counts as a
       sign of its own only when neither of those is there
     · when the decline begins with a change of tune, `newTune` says so. */

const fin = (x) => typeof x === 'number' && Number.isFinite(x), arr = (x) => (Array.isArray(x) ? x : []);
const med = (a) => { const s = a.filter(fin).slice().sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const at = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t / 1000 : null; };

/** The signs: `get` reads one go, `worse` says how much worse than his first goes counts. */
export const SIGNS = Object.freeze([
  { key: 'seat', text: 'he sat lower', get: (g) => g.ear, worse: (b, x) => b - x >= 0.09 },
  { key: 'back', text: 'his head came further forward', get: (g) => g.fwd, worse: (b, x) => x - b >= 8 },
  { key: 'arm', text: 'his bow arm hung lower', get: (g) => g.bow, worse: (b, x) => b - x >= 9 },
  { key: 'position', text: 'he was out of position more', get: (g) => g.pct, worse: (b, x) => b - x >= 18 },
  { key: 'hand', text: 'his left hand left its place more', get: (g) => (fin(g.off) && g.played > 5 ? (60 * g.off) / g.played : null), worse: (b, x) => x - b >= 3 },
  { key: 'fidget', text: 'he moved about more', get: (g) => g.fidget, worse: (b, x) => b > 0 && x >= 1.6 * b && x - b >= 4 },
  { key: 'notes', text: 'fewer notes were right', get: (g) => g.right, worse: (b, x) => b - x >= 15 },
  { key: 'sound', text: 'the sound was less steady', get: (g) => g.wobble, worse: (b, x) => b > 0 && x >= 1.5 * b && x - b >= 3 },
  { key: 'rest', text: 'he waited longer before starting again', get: (g) => g.wait, worse: (b, x) => x >= 2 * Math.max(b, 12) && x - b >= 15 },
]);

/** What a stored go gives: the posture report (assess or its short form) and the go's own record. Never throws. */
export function goOf(rec, posture) {
  try {
    const f = (rec && rec.facts) || {}, p = posture && posture.seen ? posture : null, th = p ? arr(p.thirds) : [], m = (k) => med(th.map((q) => (q ? q[k] : null)));
    const wob = arr(rec && rec.notes).filter((r) => Array.isArray(r) && r[1] === 1 && fin(r[12]) && r[12] >= 0).map((r) => r[12]);
    return { id: rec && rec.id, at: at(rec && rec.at), secs: fin(rec && rec.secs) ? rec.secs : 0, mode: rec && rec.mode, pieceId: (rec && rec.pieceId) || null,
      ear: p ? m('ear') : null, fwd: p ? m('fwd') : null, bow: p ? m('bow') : null, pct: p && p.pos && fin(p.pos.pct) ? p.pos.pct : null, off: p && p.hand && fin(p.hand.off) ? p.hand.off : null, played: p && fin(p.played) ? p.played : 0, fidget: p && fin(p.fidget) ? p.fidget : null,
      right: rec && rec.mode !== 'learn' && fin(f.ok) && fin(f.n) && f.n >= 4 ? Math.round((100 * f.ok) / f.n) : null, wobble: wob.length >= 4 ? med(wob) : null };
  } catch { return { id: null, at: null, secs: 0, mode: null, pieceId: null, ear: null, fwd: null, bow: null, pct: null, off: null, played: 0, fidget: null, right: null, wobble: null }; }
}

const NONE = () => ({ goes: 0, minutes: 0, playing: 0, waits: null, enough: false, tired: null, signs: [], steady: [] });
const BY_TUNE = new Set(['notes', 'sound']);      // the signs that depend on which tune it is
/**
 * @param {object[]} list from `goOf`, one practice's goes in any order
 * @returns {{goes, minutes, playing, waits, enough: boolean, tired: {minute, go, signs: {key, text}[], newTune: boolean}|null, signs: object[], steady: string[]}}
 *   minutes: from his first go to the end of the last; playing: seconds of bow on string among them. Never throws.
 */
export function tiredness(list) { try { return tiredness0(list); } catch { return NONE(); } }
function tiredness0(list) {
  const G = arr(list).filter((g) => g && fin(g.at)).map((g) => Object.assign({}, g, { secs: fin(g.secs) && g.secs > 0 ? g.secs : 0 })).sort((a, b) => a.at - b.at); if (!G.length) return NONE();
  const t0 = G[0].at, end = Math.max(...G.map((g) => g.at + g.secs));
  G.forEach((g, i) => { g.min = (g.at - t0) / 60; const p = G[i - 1]; g.wait = p ? Math.max(0, g.at - (p.at + p.secs)) : null; if (g.wait != null && g.wait > 600) g.wait = null; });
  const minutes = Math.round((end - t0) / 6) / 10, playing = Math.round(G.reduce((a, g) => a + g.secs, 0)), waits = med(G.map((g) => g.wait));
  const music = G.filter((g) => !['tune', 'hand', 'bow'].includes(g.mode)), out = { goes: G.length, minutes, playing, waits: waits == null ? null : Math.round(waits), enough: false, tired: null, signs: [], steady: [] };
  if (music.length < 5 || (music[music.length - 1].at - music[0].at) / 60 < 4) return out;      // too short to tell
  out.enough = true;
  const nb = Math.max(2, Math.floor(music.length / 3)), tail = Math.max(2, Math.floor(music.length / 4)), first = new Set(music.slice(0, nb).map((g) => g.pieceId || ''));
  // each sign: his first goes against every later stretch. It holds from go `k` when go `k` is worse, the middle of the
  // goes from `k` to the end is worse, and the middle of his last goes is worse too
  const from = (s) => {
    const get = (g) => (BY_TUNE.has(s.key) && !first.has(g.pieceId || '') ? null : s.get(g)), val = (g) => { const x = get(g); return fin(x) ? x : null; };
    const base = med(music.slice(0, nb).map(val)); if (base == null) return null;
    if (music.filter((g) => val(g) != null).length < 4) return null;
    const last = music.slice(-tail).map(val).filter(fin); if (music.slice(nb).map(val).filter(fin).length < 2) return null;
    if (last.length >= 1 && s.worse(base, med(last))) for (let k = nb; k <= music.length - 2; k++) { const rest = music.slice(k).map(val).filter(fin), x = val(music[k]); if (rest.length >= 2 && x != null && s.worse(base, x) && s.worse(base, med(rest))) return { key: s.key, text: s.text, k, was: Math.round(base * 100) / 100, now: Math.round(med(rest) * 100) / 100 }; }
    return { key: s.key, k: -1 };
  };
  const found = SIGNS.map(from).filter(Boolean), hit = found.filter((x) => x.k >= 0).sort((a, b) => a.k - b.k);
  out.signs = hit.map((x) => ({ key: x.key, text: x.text, minute: Math.round(music[x.k].min * 10) / 10, was: x.was, now: x.now }));
  out.steady = found.filter((x) => x.k < 0).map((x) => x.key);
  // which signs are separate things: sitting lower seen by both cameras is one; being out of position more is one of its
  // own only when neither the seat nor the hand is among the signs
  const has = (k) => hit.some((y) => y.key === k), kindOf = (x) => (x.key === 'back' ? 'seat' : x.key === 'position' ? (has('seat') || has('back') ? 'seat' : has('hand') ? 'hand' : 'position') : x.key);
  const kinds = new Set(); let when = null; for (const x of hit) { kinds.add(kindOf(x)); if (kinds.size >= 2) { when = x; break; } }
  if (when) { const g = music[when.k], before = music.slice(0, when.k), newTune = before.length > 0 && !before.some((b) => (b.pieceId || '') === (g.pieceId || '')); out.tired = { minute: Math.round(g.min * 10) / 10, go: when.k + 1, signs: hit.filter((x) => x.k <= when.k).map((x) => ({ key: x.key, text: x.text })), newTune }; }
  return out;
}
