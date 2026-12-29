import { NUTRIENTS } from './nutrients.js';
import { goalOf, gt, lt, upperValue } from './status.js';

// 達成率が同じとき（まだ何も食べていない日など）に優先する順。日本人の食事で不足しやすいものを先にする
const TIE_ORDER = ['calcium', 'iron', 'fiber', 'vitC', 'vitA', 'vitB1', 'vitB2', 'vitD', 'protein', 'carb', 'fat'];

/** 足りない栄養素を、達成率が低い順に最大3つ。カロリー自体は対象にしない。 */
export function shortages(total, req) {
  return NUTRIENTS.filter((n) => n.type === 'min' || n.key === 'fat' || n.key === 'carb')
    .map((n) => ({ key: n.key, goal: goalOf(req[n.key]), ratio: total.v[n.key] / goalOf(req[n.key]) }))
    .filter((x) => lt(total.v[x.key], x.goal))
    .sort((a, b) => a.ratio - b.ratio || TIE_ORDER.indexOf(a.key) - TIE_ORDER.indexOf(b.key))
    .slice(0, 3);
}

/** 食べると食塩・カロリー・脂質・炭水化物・栄養素の上限を超えないか。値が不明で確かめられないものも外す。 */
export function fitsLimits(total, item, req) {
  for (const key of ['energy', 'salt', 'fat', 'carb', 'calcium', 'vitD', 'vitA']) {
    const r = req[key];
    const limit = r.type === 'range' ? r.max : r.type === 'max' ? r.limit : r.upper;
    if (limit == null) continue;
    if (item.m.includes(key) && key !== 'vitA') return false;
    const now = upperValue(key, total);
    const add = upperValue(key, item);
    if (add === 0) continue;
    // 脂質・炭水化物がもう範囲を超えている日でも、ほとんど含まない野菜などは出せるようにする
    if ((key === 'fat' || key === 'carb') && gt(now, limit) && add <= limit * 0.01) continue;
    const after = now + add;
    if (key === 'salt' ? !lt(after, limit) : gt(after, limit)) return false;
  }
  return true;
}

/**
 * candidates: [{ id, kind, name, family, group, nv, ... }]（nv は1回に食べる量ぶん。除外食材は呼び出し側で外す）
 * 戻り値 state: 'ok' | 'energyReached' | 'allMet' | 'none'
 */
export function recommend({ candidates, total, req }) {
  if (!lt(total.v.energy, req.energy.target)) return { state: 'energyReached', items: [], short: [] };
  const short = shortages(total, req);
  if (!short.length) return { state: 'allMet', items: [], short };

  const scored = [];
  for (const c of candidates) {
    if (!fitsLimits(total, c.nv, req)) continue;
    let score = 0;
    let best = 0;
    const covers = [];
    short.forEach((s, i) => {
      const add = c.nv.v[s.key];
      const share = add / s.goal; // 1日の必要量に対する割合
      const gapFill = Math.min(1, add / (s.goal - total.v[s.key]));
      score += gapFill * (1 - i * 0.1);
      best = Math.max(best, share);
      if (share >= 0.05) covers.push({ key: s.key, share });
    });
    if (covers.length) scored.push({ ...c, covers, best, score: score * (1 + 0.15 * (covers.length - 1)) });
  }
  scored.sort((a, b) => b.score - a.score || a.nv.v.energy - b.nv.v.energy);

  // 似たものばかりにならないように選ぶ（同じ食材は1つ、同じ分類は2つまで）
  const picks = [];
  const take = (list, max, minShare) => {
    for (const c of list) {
      if (picks.length >= max) return;
      if (c.best < minShare || picks.includes(c)) continue;
      if (picks.some((p) => p.family === c.family)) continue;
      if (picks.filter((p) => p.group === c.group).length >= 2) continue;
      picks.push(c);
    }
  };
  take(scored.filter((c) => c.kind === 'food'), 3, 0.1);
  take(scored.filter((c) => c.kind === 'recipe'), 5, 0.1);
  take(scored, 5, 0.1);
  if (picks.length < 3) take(scored, 3, 0.05);
  picks.sort((a, b) => b.score - a.score);
  return { state: picks.length ? 'ok' : 'none', items: picks, short };
}
