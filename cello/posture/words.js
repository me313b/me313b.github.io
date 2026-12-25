/* The posture report in plain words, for his grown ups (pure). A reason is always a "maybe": it is what came together
   with the moment, never what he was thinking. No dashes, UK English.

   What is said is what was seen: "no look was seen" and not "he never looked", since a quick glance can be missed. */

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s), arr = (x) => (Array.isArray(x) ? x : []), fin = (x) => typeof x === 'number' && Number.isFinite(x);
export const listAnd = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
export const times = (n) => (n === 0 ? 'never' : n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');
const FINGER = ['no finger', 'first finger', 'second finger', 'third finger', 'fourth finger'];
export const noteWord = (x) => (x ? (x.finger === 0 ? 'the open ' + (x.string || x.name) : x.name + ', ' + (FINGER[x.finger] || 'finger ' + x.finger)) + (x.bar ? ', bar ' + x.bar : '') : '');
export const shortNote = (x) => (x ? (x.finger === 0 ? 'open ' + (x.string || x.name) : x.name) : '');

export const WHAT = Object.freeze({ slump: 'sat low or bent forward', away: 'the cello was pushed away from his chest', uneven: 'one shoulder went up', down: 'his left hand came down off the neck', rest: 'his left hand left the neck and rested on the wide top of the cello', off: 'his left hand left the neck', slip: 'his left hand slid along the neck' });
export const PART = Object.freeze({ seat: 'Sitting tall', cello: 'Cello close', hand: 'Left hand in place', level: 'Shoulders level', bow: 'Bow arm open' });
export const WHY = Object.freeze({
  look: 'he was looking at his left hand', bow: 'he was looking down at the bow', open: 'the note was an open string, so he had no finger to put down', rest: 'the music had stopped for a moment', mistake: 'a note had just gone wrong',
  crossing: 'he was moving to another string', sinking: 'he had been sinking slowly, which can be tiredness', end: 'the tune was ending',
});
export const whyText = (o) => { const w = arr(o.why).map((k) => WHY[k]).filter(Boolean); return w.length ? 'Maybe because ' + listAnd(w) + '.' : ''; };
export const clock = (s) => { const t = Math.max(0, Math.round(s)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
export const secsText = (s) => { const x = fin(s) ? (s < 10 ? Math.round(s * 10) / 10 : Math.round(s)) : 0; return x + (x === 1 ? ' second' : ' seconds'); };
/** How clearly a moment or a look was seen, in a word ('' when it was clear). */
export const sureText = (sure) => (!fin(sure) || sure >= 0.6 ? '' : sure >= 0.45 ? 'This one is less certain.' : 'This one is not certain.');

/** One moment as a sentence. */
export function outText(o, rows, from = 0) {
  const x = o.n == null ? null : arr(rows).find((r) => r.i === o.n);
  return { when: clock(o.a - from), what: cap(WHAT[o.kind] || String(o.kind || '')) + (o.part === 'seat' && o.how === 'slowly' ? ', sinking slowly' : '') + ' for ' + secsText(Math.max(0.1, o.b - o.a)) + (x ? ', at ' + noteWord(x) : '') + '.', why: whyText(o), sure: sureText(o.sure) };
}

/** The few sentences at the top of a go's report. */
export function summary(r, name = 'He') {
  if (!r) return ['No camera watched this go.'];
  if (!r.seen) return [r.short ? 'This go was too short to judge. It takes at least six seconds of playing.' : 'The camera did not see enough of him to judge this go.'];
  const out = [], P = r.pos || {};
  if (fin(P.pct)) out.push(name + ' was in position for ' + P.pct + '% of the playing that could be judged (' + secsText(P.ok) + ' of ' + secsText(r.judged) + ')' + (P.firstOut == null ? ' and was not seen to leave it.' : '. His longest stretch was ' + secsText(P.longest) + ', and he first left it after ' + secsText(P.firstOut) + '.'));
  if (r.head && r.head.judged >= 2) out.push(r.head.looks ? 'He looked at his left hand ' + times(r.head.looks) + ', ' + secsText(r.head.secs) + ' in all.' : 'No look at his left hand was seen.');
  const L = lookedNotes(r); if (L.often.length) out.push('Most often for ' + listAnd(L.often.map((g) => shortNote(g) + ' (' + g.looked + ' of ' + g.seen + ')')) + '.' + (L.never.length ? ' None seen for ' + listAnd(L.never.map(shortNote)) + '.' : '')); else if (r.head && r.head.looks && L.never.length) out.push('None seen for ' + listAnd(L.never.map(shortNote)) + '.');
  if (r.hand) { const d = arr(r.outs).filter((o) => o.kind === 'down' || o.kind === 'off' || o.kind === 'rest'); const op = d.filter((o) => o.open), rs = d.filter((o) => o.kind === 'rest'); if (d.length) out.push('His left hand left the neck ' + times(d.length) + (op.length ? ', ' + (op.length === d.length ? (d.length === 1 ? 'on an open string' : 'always on an open string') : times(op.length) + ' on an open string') : '') + '. It should stay in place even when no finger is needed.'); else if (r.parts && r.parts.hand && r.parts.hand.judged >= 2) out.push('His left hand stayed on the neck whenever it was seen' + (r.hand.open ? ', open strings too.' : '.')); }
  { const d2 = arr(r.outs).filter((o) => o.kind === 'down' || o.kind === 'off' || o.kind === 'rest'), rs = d2.filter((o) => o.kind === 'rest'), d = d2; if (rs.length) out.push(rs.length === d.length ? (d.length === 1 ? 'That time' : 'Each time') + ' his hand did not drop: it rested on the wide top of the cello.' : times(rs.length)[0].toUpperCase() + times(rs.length).slice(1) + ' of those, his hand rested on the wide top of the cello.'); }
  const t = arr(r.thirds).map((q) => q && q.pct); if (t.length === 3 && fin(t[0]) && fin(t[2]) && t[0] - t[2] >= 20) out.push('He held it better at the start (' + t[0] + '%) than at the end (' + t[2] + '%).');
  return out;
}
/** The notes he looked for most, and those he never looked for (each met twice or more, or the only ones there are). */
export function lookedNotes(r) {
  const g = arr(r && r.byNote).filter((x) => x.seen >= 1), min = g.some((x) => x.seen >= 2) ? 2 : 1, k = g.filter((x) => x.seen >= min);
  return { often: k.filter((x) => x.looked > 0).sort((a, b) => b.looked / b.seen - a.looked / a.seen || b.looked - a.looked).slice(0, 3), never: k.filter((x) => x.looked === 0) };
}
/** What the cameras could not tell, honestly. */
export function limits(r) {
  if (!r || !r.seen) return [];
  const out = [], cams = String(r.cams || '');
  if (!cams.includes('s')) out.push('Only the front camera was used, so the cello being pushed away could not be measured, and bending forward is less certain.');
  if (cams.includes('f') && !(r.face >= 0.5)) out.push('His face could not be read for much of this go, so only a clear turn of his head counts as a look, and some looks will have been missed.');
  if (fin(r.turned) && Math.abs(r.turned) > 5) out.push('His head was turned to one side for most of this go. Either he looked that way most of the time or the camera is not in front of him, so the looks at his hand are less certain.');
  if (r.ref !== 'set') out.push('His own good position has not been set, so he is judged against his best moments in this go.');
  if (r.head && r.played > 0 && r.head.judged < 0.6 * r.played) out.push('Where he looked could be judged for ' + secsText(r.head.judged) + ' of ' + secsText(r.played) + '.');
  if (r.parts && r.parts.hand && r.played > 0 && r.parts.hand.judged < 0.8 * r.played) out.push('His left hand was hidden for part of this go (' + secsText(Math.max(0, r.played - r.parts.hand.judged)) + '). While it is hidden it is not judged.');
  if (r.head && r.head.judged >= 2) out.push(fin(r.rate) && r.rate >= 14 ? 'The camera read him about ' + Math.round(r.rate) + ' times a second in this go, so a glance as short as a fifth of a second can be told, though about half of the very short ones are still missed.' : 'A glance shorter than about a third of a second is usually missed' + (fin(r.rate) && r.rate > 0 && r.rate < 6 ? ', and the camera was slow in this go (' + Math.round(r.rate) + ' looks a second), so a glance under half a second may be missed too.' : '.'));
  if (r.cut) out.push('This go was long, so its last notes are not all listed.');
  return out;
}
export function tiredText(t, name = 'he') {
  if (!t || !t.goes) return '';
  if (!t.enough) return 'This practice was too short to tell whether he got tired. It takes at least five goes over four minutes.';
  if (!t.tired) return 'No clear signs of tiredness: he finished much as he began.' + (arr(t.signs).length ? ' One thing did change: ' + t.signs[0].text + ' from about minute ' + Math.max(1, Math.round(t.signs[0].minute)) + '.' : '');
  return cap(name) + ' may have begun to tire about ' + Math.max(1, Math.round(t.tired.minute)) + ' minutes in. From then on ' + listAnd(arr(t.tired.signs).map((s) => s.text)) + '. ' + (t.tired.newTune ? 'It began with a new tune, so it may be the tune and not tiredness.' : 'A new or harder tune can do the same.');
}
