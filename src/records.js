// 食事の記録。記録した時点の計算結果を持つので、あとで献立を直しても過去の数値は変わらない。
import { FOOD_BY_ID, STANDARD_RECIPES } from './catalog.js';
import { productNutrition, recipePerServing, scale } from './nutrition.js';
import { state } from './store.js';

export const newId = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
export const refKey = (kind, id) => `${kind}:${id}`;

/** 食材・献立・市販品を同じ形で扱う。units は [単位名, baseの何倍か]。食材は1g、ほかは1食が基準。 */
export function resolve(kind, id) {
  if (kind === 'food') {
    const f = FOOD_BY_ID.get(id);
    return f && { kind, id, name: f.name, alias: f.alias, units: [...f.units, ['g', 1]], base: scale(f.per100, 1 / 100),
      amount: defaultAmount(f)[0], unit: defaultAmount(f)[1], food: f };
  }
  if (kind === 'recipe') {
    const r = state.recipes.find((x) => x.id === id) ?? STANDARD_RECIPES.find((x) => x.id === id);
    return r && { kind, id, name: r.name, alias: r.alias, units: [['人前', 1]], base: recipePerServing(r, FOOD_BY_ID), amount: 1, unit: '人前' };
  }
  const p = state.products.find((x) => x.id === id);
  return p && { kind, id, name: p.name, units: [['食', 1]], base: productNutrition(p), amount: 1, unit: '食', product: p };
}
/** 1回量がちょうど「1個」などで表せるときは、その単位で始める。 */
function defaultAmount(f) {
  for (const [name, g] of f.units) {
    const n = f.serving / g;
    if (n >= 0.5 && n <= 20 && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9) return [n, name];
  }
  return [f.serving, 'g'];
}

export const factor = (units, amount, unit) => amount * units.find(([u]) => u === unit)[1];
export const compute = (x, amount, unit) => scale(x.base, factor(x.units, amount, unit));

export function makeRecord(target, { date, meal, amount, unit }) {
  const { kind, id: refId, name, units, base } = target;
  return { id: newId(), at: Date.now(), date, meal, kind, refId, name, units, base, amount, unit, nv: compute(target, amount, unit) };
}
/** 記録の量を直す。いまの献立ではなく、記録時の値から計算する。 */
export const editRecord = (rec, { meal, amount, unit }) => ({ ...rec, meal, amount, unit, nv: compute(rec, amount, unit) });

/** 最近使ったもの（新しい順・重複なし）。前回の量をそのまま使える。 */
export function history(limit = 20) {
  const seen = new Map();
  for (let i = state.records.length - 1; i >= 0 && seen.size < limit; i--) {
    const r = state.records[i];
    const key = refKey(r.kind, r.refId);
    if (!seen.has(key) && resolve(r.kind, r.refId)) seen.set(key, r);
  }
  return [...seen.values()];
}
export const amountText = (amount, unit) => {
  const n = Number(amount.toFixed(2)).toLocaleString('ja-JP');
  const m = unit.match(/^(\D*)1(\D+)$/); // 「中1個」×2 → 「中2個」
  if (unit === 'g' || unit === '人前' || unit === '食') return `${n}${unit}`;
  if (m) return `${m[1]}${n}${m[2]}`;
  const spoon = unit.match(/^(大さじ|小さじ|カップ)1$/);
  if (spoon) return `${spoon[1]}${n}`;
  return amount === 1 ? unit : `${unit}×${n}`;
};
