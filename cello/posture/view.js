/* The posture report on the page, for his grown ups: one go, one tune (its goes together), and one practice (with when he
   may have tired). The same file draws it in the practice room and in Cello Star. It brings its own styles, uses the
   page's colours when they are there, and shows numbers and words only: never a picture of him. */
import { words as W, together, tiredness, goOf } from './index.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x), arr = (x) => (Array.isArray(x) ? x : []);
const NS = 'http://www.w3.org/2000/svg';
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'on') Object.entries(v).forEach(([n, f]) => e.addEventListener(n, f)); else if (k === 'data') Object.entries(v).forEach(([n, x]) => { e.dataset[n] = String(x); }); else e.setAttribute(k, v === true ? '' : String(v)); }
  kids.flat(4).forEach((c) => { if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c))); });
  return e;
}
function s(tag, attrs, ...kids) { const e = document.createElementNS(NS, tag); if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, String(v)); kids.flat(3).forEach((c) => { if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c))); }); return e; }
const safe = (f, d) => { try { return f(); } catch { return d; } };

const CSS = `
.pr{--pr-ok:var(--ok,#2E8B57);--pr-okp:var(--ok-pale,#DDF3E6);--pr-bad:#C8553D;--pr-badp:#F9DED6;--pr-near:var(--near,#D98E04);--pr-nearp:var(--near-pale,#FCEFC9);--pr-look:var(--teal,#0E7C7B);--pr-ink:var(--ink,#17233F);--pr-soft:var(--ink-soft,#5A6785);--pr-line:var(--line,#D7DEEA);--pr-mist:var(--mist,#EEF4FB);display:grid;gap:18px;color:var(--pr-ink);font-size:17px;line-height:1.4;text-align:left}
.pr h3,.pr h4{margin:0;font-family:var(--font-talk,inherit);font-weight:700;line-height:1.2}.pr h3{font-size:21px}.pr h4{font-size:18px}.pr p{margin:0;max-width:70ch}.pr ul,.pr ol{margin:0;padding:0;list-style:none}
.pr-soft{color:var(--pr-soft)}.pr-small{font-size:15px}
.pr-top{display:grid;grid-template-columns:auto 1fr;gap:6px 22px;align-items:center}.pr-big{display:grid;justify-items:center;min-width:120px;padding:10px 14px;border-radius:18px;background:var(--pr-mist)}.pr-big strong{font-size:44px;line-height:1;font-family:var(--font-talk,inherit);font-variant-numeric:tabular-nums}.pr-big span{font-size:14px;color:var(--pr-soft);text-align:center}
.pr-sum{display:grid;gap:6px}
.pr-parts{display:grid;gap:8px}.pr-part{display:grid;grid-template-columns:minmax(120px,170px) minmax(80px,1fr) 52px minmax(0,150px);gap:10px;align-items:center}.pr-track{height:12px;border-radius:99px;background:var(--pr-line);overflow:hidden}.pr-track i{display:block;height:100%;border-radius:inherit;background:var(--pr-ok)}.pr-part[data-low="1"] .pr-track i{background:var(--pr-near)}.pr-part strong{font-variant-numeric:tabular-nums;text-align:right}
.pr-line{display:block;width:100%;height:auto}.pr-line text{font:13px var(--font-body,system-ui),sans-serif;fill:var(--pr-soft)}.pr-line .pr-nm{fill:var(--pr-ink);font-weight:700}
.pr-key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:14px;color:var(--pr-soft)}.pr-key i{display:inline-block;width:14px;height:10px;border-radius:3px;margin-right:6px;vertical-align:baseline}
.pr-moments{display:grid;gap:10px}.pr-moments li{display:grid;grid-template-columns:52px 1fr;gap:10px}.pr-moments time{font-variant-numeric:tabular-nums;color:var(--pr-soft)}.pr-why{display:block;color:var(--pr-soft)}
.pr-chips{display:flex;flex-wrap:wrap;gap:6px}.pr-chip{display:grid;justify-items:center;min-width:44px;padding:3px 6px 4px;border-radius:10px;background:var(--pr-mist);border:2px solid transparent;font-size:14px;line-height:1.15}.pr-chip b{font-size:15px}.pr-chip small{font-size:11px;color:var(--pr-soft)}.pr-chip[data-look="1"]{border-color:var(--pr-look);background:#E2F3F2}.pr-chip[data-look="na"]{opacity:.55}.pr-chip[data-hand="off"]{background:var(--pr-badp)}.pr-chip[data-hand="slip"]{background:var(--pr-nearp)}.pr-chip[data-ok="0"] b{text-decoration:underline wavy var(--pr-bad)}
.pr-table{width:100%;border-collapse:collapse;font-size:16px}.pr-table th,.pr-table td{text-align:left;padding:7px 14px 7px 0;border-bottom:1px solid var(--pr-line);vertical-align:top}.pr-table thead th{font-size:14px;color:var(--pr-soft);font-weight:700}.pr-table td{font-variant-numeric:tabular-nums}
.pr-wrap{overflow-x:auto}.pr details>summary{cursor:pointer;font-weight:700;min-height:34px;color:var(--pr-look);font-family:var(--font-talk,inherit)}.pr details[open]>summary{margin-bottom:10px}.pr-go{padding:14px 16px;border-radius:16px;background:var(--pr-mist)}.pr-go .pr-big{background:var(--paper,#fff)}
.pr-goes{display:grid;gap:10px}.pr-limits{display:grid;gap:4px;font-size:15px;color:var(--pr-soft)}
@media (max-width:640px){.pr-top{grid-template-columns:1fr}.pr-part{grid-template-columns:1fr 52px}.pr-part .pr-track{grid-column:1/-1;order:3}.pr-part .pr-soft{display:none}}
`;
function style() { if (typeof document === 'undefined' || document.getElementById('pr-style')) return; const e = document.createElement('style'); e.id = 'pr-style'; e.textContent = CSS; document.head.append(e); }

const FILL = { o: 'var(--pr-okp)', k: 'var(--pr-nearp)', f: 'var(--pr-bad)', c: 'var(--pr-near)', d: 'var(--pr-bad)', a: 'var(--pr-bad)', u: 'none', m: 'var(--pr-mist)', h: 'var(--pr-look)', b: '#8FA3C4', w: '#5A6785' };
const SAY = { seat: { o: 'tall', k: 'sinking', f: 'low or bent forward' }, cello: { o: 'close', f: 'pushed away' }, hand: { o: 'in place', c: 'slid along the neck', d: 'down, off the neck', a: 'off the neck' }, level: { o: 'level', f: 'one shoulder up' }, head: { m: 'ahead', h: 'at his left hand', b: 'down at the bow', w: 'away' }, all: { o: 'in position', f: 'out of position' } };
const ROWS = [['all', 'Position'], ['seat', 'Sitting'], ['hand', 'Left hand'], ['cello', 'Cello'], ['head', 'Eyes']];

/** The go as lanes over time, with its notes under them. */
function lanesChart(r) {
  const L = r.lanes; if (!L || !L.all) return null;
  const n = L.all.length, secs = n / L.hz, X0 = 96, X1 = 990, RH = 22, GAP = 7, rows = ROWS.filter(([k]) => L[k] && /[^u]/.test(L[k])), H = rows.length * (RH + GAP) + 58;
  const x = (t) => X0 + (Math.max(0, Math.min(secs, t)) / secs) * (X1 - X0), svg = s('svg', { class: 'pr-line', viewBox: '0 0 1000 ' + H, role: 'img', 'aria-label': 'What the cameras saw through this go, second by second' });
  rows.forEach(([k, name], ri) => {
    const y = ri * (RH + GAP) + 2; svg.append(s('text', { x: 0, y: y + 16, class: 'pr-nm' }, name), s('rect', { x: X0, y, width: X1 - X0, height: RH, rx: 5, fill: 'none', stroke: 'var(--pr-line)' }));
    const lane = L[k]; for (let i = 0; i < n;) { let j = i; while (j < n && lane[j] === lane[i]) j++; const c = lane[i]; if (c !== 'u' && FILL[c]) svg.append(s('rect', { x: x(i / L.hz), y: y + 1, width: Math.max(1.5, x(j / L.hz) - x(i / L.hz)), height: RH - 2, fill: FILL[c] }, s('title', null, W.clock(i / L.hz) + ' to ' + W.clock(j / L.hz) + ': ' + ((SAY[k] || {})[c] || '')))); i = j; }
  });
  // the notes, and the seconds
  const y = rows.length * (RH + GAP) + 6, base = L.t0;
  arr(r.rows).forEach((q, i) => { const a = x(q.a - base), b = x(q.b - base); svg.append(s('rect', { x: a, y, width: Math.max(1, b - a - 1), height: 16, rx: 3, fill: q.ok ? 'var(--pr-line)' : 'var(--pr-badp)' }, s('title', null, safe(() => W.noteWord(q), '')))); if (b - a > 13 || arr(r.rows).length < 30) svg.append(s('text', { x: (a + b) / 2, y: y + 12.5, 'text-anchor': 'middle', style: 'font-size:11px;fill:var(--pr-ink)' }, String(q.name || '').replace(' sharp', '♯').replace(' flat', '♭').slice(0, 2))); });
  svg.append(s('text', { x: 0, y: y + 13, class: 'pr-nm' }, 'Notes'));
  const step = secs > 90 ? 20 : secs > 40 ? 10 : 5; for (let t = 0; t <= secs; t += step) svg.append(s('line', { x1: x(t), x2: x(t), y1: y + 20, y2: y + 25, stroke: 'var(--pr-soft)' }), s('text', { x: x(t), y: y + 40, 'text-anchor': t === 0 ? 'start' : 'middle' }, W.clock(t)));
  const key = h('div', { class: 'pr-key' }, [['var(--pr-okp)', 'right'], ['var(--pr-nearp)', 'sinking'], ['var(--pr-bad)', 'out of position'], ['var(--pr-near)', 'hand slid'], ['var(--pr-look)', 'eyes at his left hand'], ['#8FA3C4', 'eyes down at the bow'], ['#5A6785', 'eyes away']].map(([c, t]) => h('span', null, h('i', { style: 'background:' + c }), t)), h('span', null, 'Blank: not seen clearly'));
  return h('div', { class: 'pr-wrap' }, svg, key);
}

function partsList(parts) {
  return h('ul', { class: 'pr-parts' }, Object.keys(W.PART).filter((k) => parts && parts[k]).map((k) => { const p = parts[k]; return p.pct == null
    ? h('li', { class: 'pr-part' }, h('span', null, W.PART[k]), h('span', { class: 'pr-soft pr-small', style: 'grid-column:2/-1' }, k === 'cello' ? 'Needs the side camera' : 'Not seen clearly'))
    : h('li', { class: 'pr-part', data: { low: p.pct < 70 ? 1 : 0, part: k } }, h('span', null, W.PART[k]), h('span', { class: 'pr-track' }, h('i', { style: 'width:' + p.pct + '%' })), h('strong', null, p.pct + '%'), h('span', { class: 'pr-soft pr-small' }, 'of ' + W.secsText(p.judged) + ' seen')); }));
}
function noteTable(byNote, withHand = true) {
  const g = arr(byNote).filter((x) => x.n > 0); if (!g.length) return null;
  return h('div', { class: 'pr-wrap' }, h('table', { class: 'pr-table' }, h('thead', null, h('tr', null, h('th', null, 'Note'), h('th', null, 'Played'), h('th', null, 'Looked at his hand'), withHand ? h('th', null, 'Hand away from its place') : null)),
    h('tbody', null, g.map((x) => h('tr', null, h('th', { scope: 'row' }, safe(() => W.noteWord({ name: x.name, finger: x.finger, string: x.string }), x.name)), h('td', null, W.times(x.n).replace('never', '0')), h('td', null, x.seen ? (x.looked ? x.looked + ' of ' + x.seen : 'never') + (x.seen < x.n ? ' (seen ' + x.seen + ')' : '') : 'not seen'), withHand ? h('td', null, x.handSeen ? (x.off ? x.off + ' of ' + x.handSeen : 'never') : 'not seen') : null)))));
}

/**
 * One go's report.
 * @param {object} r from `assess` (or `unpack`) @param {{name?: string, title?: string, open?: boolean}} [o]
 */
export function goView(r, o = {}) {
  style(); const name = o.name || 'He';
  if (!r || !r.seen) return h('div', { class: 'pr' }, o.title ? h('h3', null, o.title) : null, h('p', { class: 'pr-soft' }, !r ? 'No camera watched this go.' : 'The camera did not see enough of him to judge this go.'));
  const base = r.lanes && fin(r.lanes.t0) ? r.lanes.t0 : r.from, sum = safe(() => W.summary(r, name), []), lim = safe(() => W.limits(r), []);
  const outs = arr(r.outs).map((q) => safe(() => W.outText(q, r.rows, base), null)).filter(Boolean);
  return h('div', { class: 'pr', data: { pct: r.pos.pct, looks: r.head.looks, off: r.hand.off, outs: arr(r.outs).length } },
    o.title ? h('h3', null, o.title) : null,
    h('div', { class: 'pr-top' }, h('div', { class: 'pr-big' }, h('strong', null, r.pos.pct + '%'), h('span', null, 'in position')), h('div', { class: 'pr-sum' }, sum.map((t) => h('p', null, t)))),
    partsList(r.parts),
    lanesChart(r),
    h('div', null, h('h4', null, 'Each time he left his position'), outs.length ? h('ol', { class: 'pr-moments' }, outs.map((q) => h('li', null, h('time', null, q.when), h('span', null, q.what, q.why ? h('span', { class: 'pr-why' }, q.why) : null, q.sure ? h('span', { class: 'pr-why' }, q.sure) : null)))) : h('p', { class: 'pr-soft' }, 'He did not leave it.')),
    arr(r.rows).length ? h('div', { style: 'display:grid;gap:8px' }, h('h4', null, 'Note by note'), h('p', { class: 'pr-soft pr-small' }, 'A ringed note is one he looked at his left hand for. A red one: his hand was off the neck. Yellow: it had slid.'),
      h('div', { class: 'pr-chips' }, r.rows.map((q) => h('span', { class: 'pr-chip', title: safe(() => W.noteWord(q), ''), data: { look: q.look == null ? 'na' : q.look, hand: q.hand || 'na', ok: q.ok ? 1 : 0 } }, h('b', null, String(q.name || '').replace(' sharp', '♯').replace(' flat', '♭')), h('small', null, q.finger === 0 ? 'open' : 'finger ' + q.finger)))), noteTable(r.byNote)) : null,
    lim.length ? h('ul', { class: 'pr-limits' }, lim.map((t) => h('li', null, t))) : null);
}

const KIND = { slump: 'Sitting low', away: 'Cello pushed away', uneven: 'A shoulder up', down: 'Left hand down', rest: 'Left hand resting on the cello', off: 'Left hand off the neck', slip: 'Left hand sliding' };
/**
 * One tune: all its goes together, then each go.
 * @param {{title: string, at?: string, label?: string, report: object}[]} goes oldest first @param {{name?: string, title?: string}} [o]
 */
export function songView(goes, o = {}) {
  style(); const name = o.name || 'He', list = arr(goes).filter((g) => g && g.report), T = together(list.map((g) => g.report));
  if (!T) return h('div', { class: 'pr' }, o.title ? h('h3', null, o.title) : null, h('p', { class: 'pr-soft' }, 'No camera watched these goes.'));
  const whys = Object.entries(T.why).map(([k, n]) => { const [kind, why] = k.split('|'); return { kind, why, n, of: T.kinds[kind] }; }).filter((x) => x.n >= 2 && x.n / x.of >= 0.5).sort((a, b) => b.n - a.n).slice(0, 3);
  return h('div', { class: 'pr', data: { goes: T.goes, pct: T.pct } },
    o.title ? h('h3', null, o.title) : null,
    h('div', { class: 'pr-top' }, h('div', { class: 'pr-big' }, h('strong', null, T.pct + '%'), h('span', null, 'in position')),
      h('div', { class: 'pr-sum' }, h('p', null, W.times(T.goes).replace('once', 'One go').replace('twice', 'Two goes').replace(/^(\d+) times$/, '$1 goes') + ' watched, ' + W.secsText(T.judged) + ' of playing.'),
        h('p', null, T.looks ? name + ' looked at his left hand ' + W.times(T.looks) + '.' : name + ' never looked at his left hand.', ' ', T.off ? 'His left hand left the neck ' + W.times(T.off) + '.' : 'His left hand stayed on the neck.', T.open ? ' On open strings it stayed in place ' + T.openKept + ' of ' + T.open + ' times.' : ''),
        Object.keys(T.kinds).length ? h('p', null, 'What happened: ' + W.listAnd(Object.entries(T.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => (KIND[k] || k).toLowerCase() + ' ' + W.times(n))) + '.') : null,
        whys.map((x) => h('p', { class: 'pr-soft' }, (KIND[x.kind] || x.kind) + ': ' + x.n + ' of ' + x.of + ' times ' + (W.WHY[x.why] || x.why) + '. That may be the reason.')))),
    partsList(T.parts), noteTable(T.byNote),
    h('div', { class: 'pr-goes' }, list.map((g, i) => h('details', { class: 'pr-go', open: list.length === 1 || o.open === i }, h('summary', null, (g.label || 'Go ' + (i + 1)) + (g.report.seen ? ': ' + g.report.pos.pct + '% in position, ' + (g.report.head.looks ? 'looked ' + W.times(g.report.head.looks) : 'no looks') + (g.report.hand.off ? ', hand off ' + W.times(g.report.hand.off) : '') : ': not seen')), goView(g.report, { name })))));
}

/**
 * One practice: when he may have tired, and each tune.
 * @param {{rec: object, report: object, title: string}[]} goes every go of the practice (any order)
 */
export function practiceView(goes, o = {}) {
  style(); const name = o.name || 'He', G = arr(goes).filter((g) => g && g.rec).sort((a, b) => String(a.rec.at).localeCompare(String(b.rec.at)));
  const t = tiredness(G.map((g) => goOf(g.rec, g.report))), seen = G.filter((g) => g.report && g.report.seen), tunes = new Map();
  G.forEach((g) => { if (!g.report) return; const k = g.title || 'Playing'; if (!tunes.has(k)) tunes.set(k, []); tunes.get(k).push({ report: g.report, label: (g.label || '') }); });
  // each go's share in position, by the minute it began
  let chart = null;
  if (seen.length >= 2) {
    const t0 = Date.parse(G[0].rec.at), min = (g) => (Date.parse(g.rec.at) - t0) / 60000, span = Math.max(1, min(seen[seen.length - 1]) + 0.5), X0 = 46, X1 = 985, x = (m) => X0 + (m / span) * (X1 - X0), y = (p) => 14 + (1 - p / 100) * 110, svg = s('svg', { class: 'pr-line', viewBox: '0 0 1000 164', role: 'img', 'aria-label': 'How much of each go he was in position, through the practice' });
    [0, 50, 100].forEach((p) => svg.append(s('line', { x1: X0, x2: X1, y1: y(p), y2: y(p), stroke: 'var(--pr-line)' }), s('text', { x: X0 - 8, y: y(p) + 4, 'text-anchor': 'end' }, p + '%')));
    for (let m = 0; m <= span; m += span > 20 ? 5 : span > 8 ? 2 : 1) svg.append(s('text', { x: x(m), y: 150, 'text-anchor': 'middle' }, m + ' min'));
    if (t.tired) svg.append(s('line', { x1: x(t.tired.minute), x2: x(t.tired.minute), y1: 8, y2: 128, stroke: 'var(--pr-near)', 'stroke-width': 2, 'stroke-dasharray': '5 4' }), s('text', { x: x(t.tired.minute) + 6, y: 20, style: 'fill:var(--pr-ink)' }, 'May have begun to tire'));
    svg.append(s('path', { d: seen.map((g, i) => (i ? 'L' : 'M') + x(min(g)).toFixed(1) + ' ' + y(g.report.pos.pct).toFixed(1)).join(' '), fill: 'none', stroke: 'var(--pr-look)', 'stroke-width': 2 }));
    seen.forEach((g) => svg.append(s('circle', { cx: x(min(g)), cy: y(g.report.pos.pct), r: 5, fill: 'var(--pr-look)', stroke: 'var(--paper,#fff)', 'stroke-width': 2 }, s('title', null, (g.title || '') + ': ' + g.report.pos.pct + '% in position'))));
    chart = h('div', { class: 'pr-wrap' }, svg);
  }
  return h('div', { class: 'pr', data: { goes: t.goes, tired: t.tired ? t.tired.minute : '' } },
    o.title ? h('h3', null, o.title) : null,
    h('div', { class: 'pr-sum' }, h('p', null, name + ' played for ' + (t.minutes < 1 ? 'under a minute' : 'about ' + Math.round(t.minutes) + (Math.round(t.minutes) === 1 ? ' minute' : ' minutes')) + ': ' + t.goes + (t.goes === 1 ? ' go' : ' goes') + ', ' + W.secsText(t.playing) + ' with the bow on the string' + (t.waits != null ? ', and usually ' + W.secsText(t.waits) + ' between goes.' : '.')), h('p', null, safe(() => W.tiredText(t, 'he'), ''))),
    chart,
    [...tunes.entries()].map(([title, list]) => h('details', { class: 'pr-go' }, h('summary', null, title + ' (' + list.length + (list.length === 1 ? ' go)' : ' goes)')), songView(list, { name }))));
}
