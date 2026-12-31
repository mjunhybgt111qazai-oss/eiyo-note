// 13項目のレーダーチャート。項目ごとに単位も目安も違うので、「目安に届く線」と「取りすぎの線」が
// 全項目で同じ円になるように目盛りをそろえる。円と円の間（帯）に点があれば、ちょうどよい。
import { html } from './html.js';
import { NUTRIENTS, NUTRIENT, fmt } from './nutrients.js';
import { LOW_RATIO, goalOf, judge, upperValue } from './status.js';

export const GOAL = 0.62; // 目安に届く線
export const LIMIT = 0.86; // 取りすぎの線
const clamp = (x) => Math.max(0, Math.min(1, x));

/** 中心0〜外側1の位置。判定（judge）と必ず同じ帯に入る。 */
export function position(key, req, nv) {
  const v = nv.v[key];
  const level = judge(key, req, nv).level;
  if (req.type === 'max') {
    // 食塩は少ないほどよいので、0でも帯の内側の端に置く
    return level === 'over' ? LIMIT + (1 - LIMIT) * clamp(0.25 + (v - req.limit) / req.limit) : GOAL + (LIMIT - GOAL) * 0.92 * clamp(v / req.limit);
  }
  const goal = goalOf(req);
  if (level === 'low' || level === 'near') return GOAL * clamp(v / goal);
  if (level === 'over') {
    const max = req.type === 'range' ? req.max : req.upper;
    return LIMIT + (1 - LIMIT) * clamp(0.25 + (upperValue(key, nv) - max) / max);
  }
  // 帯の中。上限がない項目は、目安の3倍で外側の端の手前に着く
  const top = req.type === 'range' ? req.max : goal * 3;
  return GOAL + (LIMIT - GOAL) * 0.92 * clamp((v - goal) / (top - goal));
}
/** 1品のとき: 1食分の目安（1日の1/3）を線にした位置。取りすぎは判定しない。 */
export const dishPosition = (key, req, nv) => GOAL * Math.min(1 / GOAL, nv.v[key] / (dishGoal(req) / 3));
const dishGoal = (req) => (req.type === 'range' ? req.target ?? (req.min + req.max) / 2 : goalOf(req));

const SHORT = { salt: '食塩' };
export const shortName = (key) => SHORT[key] ?? NUTRIENT[key].label;
const MARK = { low: '▼', near: '▽', ok: '', over: '▲' };
const CX = 180, CY = 166, R = 118;
const point = (i, r) => { const a = (i / NUTRIENTS.length) * 2 * Math.PI - Math.PI / 2; return [CX + Math.cos(a) * r * R, CY + Math.sin(a) * r * R]; };
const n1 = (x) => x.toFixed(1);
const path = (rs) => `${rs.map((r, i) => `${i ? 'L' : 'M'}${point(i, r).map(n1).join(' ')}`).join('')}Z`;

function valueText(n, req, nv, dish) {
  const v = nv.v[n.key];
  if (nv.m.includes(n.key) && v === 0) return 'データなし';
  if (dish || req.type !== 'min') return `${fmt(n.key, v)}${n.unit}`;
  return `${Math.floor((v / req.target) * 100 + 1e-6)}%`;
}

/** dish: 1品の栄養（1食分の目安と比べる）。empty: まだ記録がない日（目安の線だけ描く）。plan: 残りの献立も食べたときの栄養（点線で重ねる）。 */
export function radar(nv, req, { dish = false, empty = false, plan = null } = {}) {
  const pts = NUTRIENTS.map((n) => (dish ? dishPosition(n.key, req[n.key], nv) : position(n.key, req[n.key], nv)));
  const js = NUTRIENTS.map((n) => judge(n.key, req[n.key], nv));
  const misses = NUTRIENTS.filter((_, i) => js[i].level !== 'ok');
  const label = empty ? '栄養のレーダーチャート。まだ記録がありません。'
    : dish ? `栄養のレーダーチャート。${NUTRIENTS.map((n) => `${n.label} ${valueText(n, req[n.key], nv, true)}`).join('、')}`
      : `栄養のレーダーチャート。目安に入っているのは${13 - misses.length}項目。${misses.map((n) => `${n.label}は${judge(n.key, req[n.key], nv).label}`).join('、')}`;
  const planLabel = plan ? `。残りの献立も食べると${NUTRIENTS.filter((n) => judge(n.key, req[n.key], plan).level === 'ok').length}項目が目安に入ります` : '';
  return html`<svg class="radar ${dish && 'is-dish'}" viewBox="-17 0 394 330" role="img" aria-label="${label}${planLabel}">
    ${!dish && html`<path class="r-band" fill-rule="evenodd" d="M${CX - LIMIT * R} ${CY}a${LIMIT * R} ${LIMIT * R} 0 1 0 ${2 * LIMIT * R} 0a${LIMIT * R} ${LIMIT * R} 0 1 0 ${-2 * LIMIT * R} 0ZM${CX - GOAL * R} ${CY}a${GOAL * R} ${GOAL * R} 0 1 0 ${2 * GOAL * R} 0a${GOAL * R} ${GOAL * R} 0 1 0 ${-2 * GOAL * R} 0Z"/>`}
    ${NUTRIENTS.map((_, i) => { const [x, y] = point(i, 1); return html`<line class="r-axis" x1="${CX}" y1="${CY}" x2="${n1(x)}" y2="${n1(y)}"/>`; })}
    ${!empty && html`<path class="r-area" d="${path(pts)}"/>`}
    ${!dish && html`<circle class="r-low" cx="${CX}" cy="${CY}" r="${n1(GOAL * LOW_RATIO * R)}"/>`}
    <circle class="r-halo" cx="${CX}" cy="${CY}" r="${n1(GOAL * R)}"/><circle class="r-goal" cx="${CX}" cy="${CY}" r="${n1(GOAL * R)}"/>
    ${!dish && html`<circle class="r-halo" cx="${CX}" cy="${CY}" r="${n1(LIMIT * R)}"/><circle class="r-limit" cx="${CX}" cy="${CY}" r="${n1(LIMIT * R)}"/>`}
    ${plan && html`<path class="r-plan" d="${path(NUTRIENTS.map((n) => position(n.key, req[n.key], plan)))}"/>`}
    ${!empty && html`<path class="r-line" d="${path(pts)}"/>`}
    ${NUTRIENTS.map((n, i) => {
      const [x, y] = point(i, 1.06);
      const cos = Math.cos((i / 13) * 2 * Math.PI - Math.PI / 2);
      const anchor = Math.abs(cos) < 0.05 ? 'middle' : cos > 0 ? 'start' : 'end';
      const ty = i === 0 ? y - 16 : y + (y - CY) * 0.05 + 1;
      const level = dish ? 'dish' : js[i].level;
      const [px, py] = point(i, pts[i]);
      return html`<g class="r-item ${level}" data-act="radar-pick" data-key="${n.key}">
        <rect class="r-hit" x="${n1(anchor === 'middle' ? x - 36 : cos > 0 ? x - 6 : x - 66)}" y="${n1(ty - 16)}" width="72" height="38"/>
        ${!empty && html`<circle class="r-dot" cx="${n1(px)}" cy="${n1(py)}" r="4.5"/>`}
        <text x="${n1(x)}" y="${n1(ty)}" text-anchor="${anchor}">${shortName(n.key)}</text>
        ${!empty && html`<text class="r-val" x="${n1(x)}" y="${n1(ty + 14)}" text-anchor="${anchor}">${!dish && MARK[level] && html`<tspan class="r-mark">${MARK[level]}</tspan>`}${valueText(n, req[n.key], nv, dish)}</text>`}</g>`;
    })}</svg>`;
}
export const radarLegend = (dish, plan) => (dish
  ? html`<ul class="legend"><li><i class="lg-goal"></i>1食分の目安（1日の3分の1）</li></ul>`
  : html`<ul class="legend">${plan && html`<li><i class="lg-data"></i>食べた分</li><li><i class="lg-plan"></i>献立どおりなら</li>`}<li><i class="lg-goal"></i>達成ライン</li><li><i class="lg-band"></i>ちょうどよい</li><li><i class="lg-limit"></i>取りすぎライン</li></ul>`);
