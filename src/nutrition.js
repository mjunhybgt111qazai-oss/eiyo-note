import { FOOD_KEYS, KEYS } from './nutrients.js';

// 栄養値は { v: {項目: 数値}, m: [データなしの項目] } で扱う。0 と「データなし」を混同しない。
export const zero = () => ({ v: Object.fromEntries(FOOD_KEYS.map((k) => [k, 0])), m: [] });

export function fromValues(get) {
  const out = zero();
  for (const k of FOOD_KEYS) {
    const x = get(k);
    if (x === null || x === undefined) out.m.push(k);
    else out.v[k] = x;
  }
  return out;
}

export const scale = (nv, f) => ({
  v: Object.fromEntries(FOOD_KEYS.map((k) => [k, (nv.v[k] ?? 0) * f])),
  m: [...nv.m],
});

export function sum(list) {
  const out = zero();
  const missing = new Set();
  for (const nv of list) {
    for (const k of FOOD_KEYS) out.v[k] += nv.v[k] ?? 0;
    nv.m.forEach((k) => missing.add(k));
  }
  out.m = FOOD_KEYS.filter((k) => missing.has(k));
  return out;
}

/** 量と単位をグラムに直す。単位が見つからなければ例外。 */
export function toGrams(food, amount, unit) {
  if (!(amount >= 0)) throw new Error(`量が正しくありません: ${amount}`);
  if (unit === 'g') return amount;
  const hit = food.units.find(([name]) => name === unit);
  if (!hit) throw new Error(`${food.name}に単位「${unit}」はありません`);
  return amount * hit[1];
}

/** 100gあたりの値 × 食べる部分の重さ ÷ 100 */
export const foodNutrition = (food, grams) => scale(food.per100, grams / 100);

/** 材料ごとの値の合計 ÷ 人数 */
export function recipePerServing(recipe, foodById) {
  const parts = recipe.items.map(([id, amount, unit]) => {
    const food = foodById.get(id);
    if (!food) throw new Error(`食品番号 ${id} が見つかりません`);
    return foodNutrition(food, toGrams(food, amount, unit));
  });
  return scale(sum(parts), 1 / recipe.servings);
}

/** 市販品（1食あたり）。空欄はデータなし。レチノールの内訳は表示にないので、安全側にビタミンA全量とみなす。 */
export const productNutrition = (product) =>
  fromValues((k) => (k === 'retinol' ? product.values.vitA : product.values[k]));

/** 記録がある日だけで平均する。 */
export function averageOfDays(records, dates) {
  const wanted = new Set(dates);
  const inRange = records.filter((r) => wanted.has(r.date));
  const days = new Set(inRange.map((r) => r.date)).size;
  return { days, total: days ? scale(sum(inRange.map((r) => r.nv)), 1 / days) : zero() };
}

export const isMissing = (nv, key) => nv.m.includes(key);
export { KEYS };
