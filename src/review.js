// ふりかえり: 日ごとの集計と、直近1週間で不足しがちな栄養素。
import { NUTRIENTS } from './nutrients.js';
import { sum } from './nutrition.js';
import { PLAN_MEALS, planTotal } from './plan.js';
import { goalOf, gt, judge, lt, upperValue } from './status.js';

/** 日付ごとの合計。 */
export function totalsByDate(records) {
  const map = new Map();
  for (const r of records) map.set(r.date, [...(map.get(r.date) ?? []), r.nv]);
  return new Map([...map].map(([d, list]) => [d, sum(list)]));
}
export const okCount = (nv, req) => NUTRIENTS.filter((n) => judge(n.key, req[n.key], nv).level === 'ok').length;

const NOTHING = Object.fromEntries(PLAN_MEALS.map((m) => [m, []]));
/** 献立の代わりに別のものを食べたか。果物1つなどの軽い追加と区別するため、献立の半分以上のカロリーを記録したら、そう見なす。 */
export const isReplaced = (records, meals, m) => {
  const eaten = records.filter((r) => r.meal === m).map((r) => r.nv);
  return eaten.length > 0 && sum(eaten).v.energy >= planTotal({ ...NOTHING, [m]: meals[m] }).v.energy / 2;
};
/**
 * 残りの献立も食べたときの、その日の栄養。
 * 「食べた」にした食事と、代わりに別のものを食べた食事は、残りに数えない。残りがなければ null。
 */
export function withPlan(records, meals, isDone) {
  const rest = PLAN_MEALS.filter((m) => meals[m].length && !isDone(m) && !isReplaced(records, meals, m));
  if (!rest.length) return null;
  return { rest, nv: sum([...records.map((r) => r.nv), planTotal({ ...NOTHING, ...Object.fromEntries(rest.map((m) => [m, meals[m]])) })]) };
}

/**
 * 記録がある日だけを見て、半分以上の日で目安に届かなかった栄養素を返す。
 * dates: 見る日付（途中の「今日」は入れない） / reqFor: 日付から必要量を返す関数
 * 並びは、足りない日が多い順、同じなら平均の達成率が低い順。
 */
export function weeklyShortages(records, dates, reqFor) {
  const totals = totalsByDate(records);
  const days = dates.filter((d) => totals.has(d));
  if (!days.length) return { days: 0, items: [] };
  const items = NUTRIENTS.filter((n) => n.key !== 'energy' && n.key !== 'salt').map((n) => {
    let short = 0, ratio = 0, missing = false;
    for (const d of days) {
      const req = reqFor(d)[n.key];
      const nv = totals.get(d);
      if (lt(nv.v[n.key], goalOf(req))) short++;
      ratio += nv.v[n.key] / goalOf(req) / days.length;
      missing ||= nv.m.includes(n.key);
    }
    return { key: n.key, short, ratio, missing };
  }).filter((x) => x.short > 0 && x.short * 2 >= days.length)
    .sort((a, b) => b.short - a.short || a.ratio - b.ratio);
  return { days: days.length, items };
}

/** その栄養素を多くとれる食材を、1回に食べる量で比べて選ぶ。1回で上限を超えるものは出さない。 */
export function richFoods(key, foods, req, count = 3) {
  const out = [];
  const list = foods.filter((c) => c.kind === 'food').map((c) => ({ ...c, share: c.nv.v[key] / goalOf(req[key]) })).sort((a, b) => b.share - a.share);
  for (const c of list) {
    if (out.length >= count || c.share < 0.05) break;
    if (['calcium', 'vitA', 'vitD'].some((k) => gt(upperValue(k, c.nv), req[k].upper))) continue;
    if (c.nv.v.salt >= req.salt.limit / 4 || out.some((o) => o.family === c.family)) continue;
    out.push(c);
  }
  return out;
}
