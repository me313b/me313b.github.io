/* A report in its short form, for the go's own record in Cello Star (pure). The full report has a lane of letters ten a
   second; this keeps every moment, every note and the lanes at the same detail, but packed into a few lines of text, so
   it fits the go's record. Numbers and letters only, never a picture.

   The record's rules, kept here and not left to the caller:
     · no text longer than 390 characters (longer lists are cut into pieces)
     · never deeper than: the record, a list, a list, a plain value
     · never more than BUDGET values in all, counting every number, text, list and the record itself. Over that, the
       lanes are left out first; then the notes, looks and moments are cut to the first so many, and `cut` is true
     · no empty value is ever null: a number that is not known is the empty text ''. */
import { ALGO } from './assess.js';

const PARTS = ['seat', 'cello', 'hand', 'level', 'bow'], LANES = ['seat', 'cello', 'hand', 'level', 'head', 'bow', 'all'], KINDS = ['slump', 'away', 'uneven', 'down', 'off', 'slip', 'rest'], WHYS = ['look', 'bow', 'open', 'rest', 'mistake', 'crossing', 'sinking', 'end'], TO = ['hand', 'bow', 'away'];
const PART_OF = { slump: 'seat', away: 'cello', uneven: 'level', down: 'hand', rest: 'hand', off: 'hand', slip: 'hand' };
export const MAX = 390, BUDGET = 220;
const fin = (x) => typeof x === 'number' && Number.isFinite(x), arr = (x) => (Array.isArray(x) ? x : []);
const n0 = (x) => (fin(x) ? String(Math.round(x * 100) / 100) : ''), num = (x) => (x === '' || x == null ? null : Number.isFinite(+x) ? +x : null);
const v = (x) => (fin(x) ? x : ''), pc = (x) => (fin(x) ? String(Math.round(100 * Math.max(0, Math.min(1, x)))) : '');
const split = (s) => { const o = []; for (let i = 0; i < s.length; i += MAX) o.push(s.slice(i, i + MAX)); return o; }, join = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string').join('') : typeof a === 'string' ? a : '');
const clean = (s) => String(s == null ? '' : s).replace(/[,;]/g, ' ').slice(0, 24);
/** Runs of letters as text: 'ooofff' is 'o3f3'. */
export const rle = (s) => String(s || '').replace(/(.)\1*/g, (m, c) => c + m.length);
export const unrle = (s) => String(s || '').replace(/([a-z?])(\d+)/g, (m, c, k) => c.repeat(Math.min(6000, +k)));
/** How many values a record holds: every number, text, list and record. */
export function count(x) { if (Array.isArray(x)) return 1 + x.reduce((a, y) => a + count(y), 0); if (x && typeof x === 'object') return 1 + Object.values(x).reduce((a, y) => a + count(y), 0); return 1; }

const outLine = (o, base) => [KINDS.indexOf(o.kind), n0(o.a - base), n0(o.b - base), o.n == null ? '' : o.n, o.how === 'slowly' ? 1 : 0, arr(o.why).map((w) => WHYS.indexOf(w)).filter((k) => k >= 0).join(''), o.open ? 1 : 0, pc(o.sure)].join(',');
const lookLine = (q, base) => [n0(q.a - base), n0(q.b - base), Math.max(0, TO.indexOf(q.to)), q.n == null ? '' : q.n, pc(q.sure)].join(',');
const rowLine = (x, base) => [x.i, x.midi, x.finger, clean(x.string), clean(x.name).replace(/ sharp/, '+').replace(/ flat/, '-'), x.bar || '', n0(x.a - base), n0(x.b - base), x.ok ? 1 : 0, x.look == null ? '' : x.look, x.hand ? x.hand[0] : '', x.seat ? x.seat[0] : '', x.out ? 1 : 0].join(',');

/** The short form of a report from `assess`. Null for none. Never throws. */
export function pack(r, budget = BUDGET) {
  try {
    if (!r || typeof r !== 'object') return null;
    if (!r.seen) { const o = { v: 1, seen: false, cams: String(r.cams || ''), played: v(r.played), judged: v(r.judged) }; if (r.short) o.short = true; return o; }
    const base = fin(r.from) ? r.from : 0, P = r.pos || {}, H = r.head || {}, D = r.hand || {}, L = r.lanes || null;
    const p = { v: 1, seen: true, algo: String(r.algo || ALGO), cams: String(r.cams || ''), ref: String(r.ref || 'own'), face: v(r.face), rate: v(r.rate), turned: v(r.turned), from: base, to: v(r.to), played: v(r.played), judged: v(r.judged), fidget: v(r.fidget),
      pos: [v(P.ok), v(P.pct), v(P.longest), v(P.firstOut)], parts: PARTS.map((k) => { const q = (r.parts || {})[k] || {}; return [v(q.judged), v(q.ok)]; }), head: [v(H.judged), v(H.looks), v(H.secs), v(H.bow), v(H.away), v(H.pct)], hand: [v(D.off), v(D.offSecs), v(D.open), v(D.openKept)],
      thirds: arr(r.thirds).slice(0, 3).map((q) => [v(q && q.pct), v(q && q.ear), v(q && q.fwd), v(q && q.bow), v(q && q.looks)]) };
    const lists = { outs: arr(r.outs).slice(0, 120).map((o) => outLine(o, base)), looks: arr(r.looks).slice(0, 200).map((q) => lookLine(q, base)), rows: arr(r.rows).slice(0, 400).map((x) => rowLine(x, base)) };
    const put = () => { for (const k of ['outs', 'looks', 'rows']) p[k] = split(lists[k].join(';')); };
    put(); if (arr(r.outs).length > 120 || arr(r.looks).length > 200 || arr(r.rows).length > 400) p.cut = true;
    if (L) { p.hz = v(L.hz); p.lt0 = v(L.t0); p.lanes = LANES.map((k) => split(rle(L[k]))); }
    if (count(p) > budget && p.lanes) { delete p.lanes; delete p.hz; delete p.lt0; }
    // still too much: the first so many of each list (the longest list gives way first), a quarter at a time
    for (let guard = 0; count(p) > budget && guard < 60; guard++) {
      const k = ['rows', 'looks', 'outs'].sort((a, b) => lists[b].join(';').length - lists[a].join(';').length)[0];
      if (!lists[k].length) break;
      lists[k] = lists[k].slice(0, Math.floor(lists[k].length * 0.75)); p.cut = true; put();
    }
    return p;
  } catch { return null; }
}
/** The report again from its short form. `lanes` is null when they were left out. Null for what cannot be read. Never throws. */
export function unpack(p) {
  try {
    if (!p || typeof p !== 'object') return null;
    if (!p.seen) { const o = { v: 1, algo: ALGO, seen: false, cams: String(p.cams || ''), played: num(p.played) || 0, judged: num(p.judged) || 0 }; if (p.short) o.short = true; return o; }
    const base = num(p.from) || 0, list = (a) => join(a).split(';').filter(Boolean).map((s) => s.split(',')), sure = (c) => { const x = num(c); return x == null ? null : x / 100; }, A = (a, k) => arr(a).concat(new Array(k).fill('')).slice(0, k).map(num);
    const outs = list(p.outs).map((c) => ({ kind: KINDS[+c[0]] || 'slump', part: PART_OF[KINDS[+c[0]]] || 'seat', a: base + (num(c[1]) || 0), b: base + (num(c[2]) || 0), n: num(c[3]), how: c[4] === '1' ? 'slowly' : 'at once', why: String(c[5] || '').split('').map((k) => WHYS[+k]).filter(Boolean), open: c[6] === '1', sure: sure(c[7]) }));
    const looks = list(p.looks).map((c) => ({ a: base + (num(c[0]) || 0), b: base + (num(c[1]) || 0), to: TO[+c[2]] || 'hand', n: num(c[3]), sure: sure(c[4]) }));
    const rows = list(p.rows).map((c) => ({ i: +c[0], midi: +c[1], finger: +c[2], string: c[3] || '', name: String(c[4] || '').replace('+', ' sharp').replace('-', ' flat'), bar: num(c[5]), a: base + (num(c[6]) || 0), b: base + (num(c[7]) || 0), ok: c[8] === '1', look: num(c[9]), hand: { h: 'home', o: 'off', s: 'slip' }[c[10]] || null, seat: { l: 'low', t: 'tall' }[c[11]] || null, out: c[12] === '1' }));
    const group = new Map(); rows.forEach((x) => { const k = x.midi + '|' + x.finger, g = group.get(k) || { name: x.name, midi: x.midi, finger: x.finger, string: x.string, n: 0, looked: 0, seen: 0, off: 0, handSeen: 0, out: 0 }; g.n++; if (x.look != null) { g.seen++; g.looked += x.look; } if (x.hand) { g.handSeen++; if (x.hand !== 'home') g.off++; } if (x.out) g.out++; group.set(k, g); });
    let lanes = null; if (Array.isArray(p.lanes)) { lanes = { hz: num(p.hz) || 10, t0: num(p.lt0) || 0 }; LANES.forEach((k, i) => { lanes[k] = unrle(join(p.lanes[i])); }); }
    const parts = {}; PARTS.forEach((k, i) => { const [j, ok] = A(arr(p.parts)[i], 2); parts[k] = { judged: j || 0, ok: ok || 0, pct: j >= 1 ? Math.round((100 * (ok || 0)) / j) : null }; });
    const [ok, pct, longest, firstOut] = A(p.pos, 4), [hj, hl, hs, hb, ha, hp] = A(p.head, 6), [off, offSecs, open, openKept] = A(p.hand, 4);
    const out = { v: 1, algo: p.algo || ALGO, seen: true, cams: String(p.cams || ''), ref: p.ref || 'own', face: num(p.face) || 0, rate: num(p.rate), turned: num(p.turned) || 0, from: base, to: num(p.to), played: num(p.played) || 0, judged: num(p.judged) || 0, fidget: num(p.fidget), pos: { ok: ok || 0, pct, longest: longest || 0, firstOut }, parts, outs, looks, rows, byNote: [...group.values()].sort((a, b) => a.midi - b.midi),
      head: { judged: hj || 0, looks: hl || 0, secs: hs || 0, bow: hb || 0, away: ha || 0, pct: hp }, hand: { off: off || 0, offSecs: offSecs || 0, open: open || 0, openKept: openKept || 0 }, thirds: arr(p.thirds).map((q) => { const [a, b, c, d, e] = A(q, 5); return { pct: a, ear: b, fwd: c, bow: d, looks: e || 0 }; }), lanes };
    if (p.cut) out.cut = true;
    return out;
  } catch { return null; }
}
/** Several goes of one tune, as one: every note and every moment counted together. Null when none was seen. Never throws. */
export function together(list) {
  try {
    const R = arr(list).filter((r) => r && r.seen && r.pos && r.head && r.hand); if (!R.length) return null;
    const add = (f) => Math.round(R.reduce((a, r) => a + (f(r) || 0), 0) * 10) / 10, group = new Map(), judged = add((r) => r.judged), ok = add((r) => r.pos.ok);
    R.forEach((r) => arr(r.byNote).forEach((x) => { const k = x.midi + '|' + x.finger, g = group.get(k); if (!g) group.set(k, Object.assign({}, x)); else ['n', 'looked', 'seen', 'off', 'handSeen', 'out'].forEach((q) => { g[q] += x[q] || 0; }); }));
    const whyN = {}, kinds = {}; R.forEach((r) => arr(r.outs).forEach((o) => { kinds[o.kind] = (kinds[o.kind] || 0) + 1; arr(o.why).forEach((w) => { whyN[o.kind + '|' + w] = (whyN[o.kind + '|' + w] || 0) + 1; }); }));
    const parts = {}; PARTS.forEach((k) => { const j = add((r) => ((r.parts || {})[k] || {}).judged), g = add((r) => ((r.parts || {})[k] || {}).ok); parts[k] = { judged: j, ok: g, pct: j >= 1 ? Math.round((100 * g) / j) : null }; });
    return { goes: R.length, played: add((r) => r.played), judged, ok, pct: judged ? Math.round((100 * ok) / judged) : null, looks: add((r) => r.head.looks), lookSecs: add((r) => r.head.secs), off: add((r) => r.hand.off), open: add((r) => r.hand.open), openKept: add((r) => r.hand.openKept), outs: add((r) => arr(r.outs).length), kinds, why: whyN, parts, byNote: [...group.values()].sort((a, b) => a.midi - b.midi) };
  } catch { return null; }
}
