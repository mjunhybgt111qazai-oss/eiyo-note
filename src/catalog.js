import { FOOD_ROWS } from '../data/foods.js';
import { ROLES, STANDARD_RECIPES as BASE_RECIPES } from '../data/recipes.js';
import { METHODS } from '../data/methods.js';
import { FOOD_KEYS } from './nutrients.js';
import { foodNutrition, fromValues, recipePerServing } from './nutrition.js';

export const GROUPS = {
  '01': '穀類', '02': 'いも・でん粉', '03': '砂糖・甘味', '04': '豆類', '05': '種実', '06': '野菜', '07': '果物', '08': 'きのこ',
  '09': '海藻', '10': '魚介', '11': '肉類', '12': '卵', '13': '乳製品', '14': '油脂', '15': '菓子', '16': '飲み物', '17': '調味料', '18': '調理済み',
};
// 表示義務のあるアレルゲン。foods.txt のフラグに対応する
export const ALLERGENS = { e: '卵', m: '乳', w: '小麦', s: 'そば', p: '落花生', b: 'えび', k: 'かに', n: 'くるみ' };

export const FOODS = FOOD_ROWS.map(([id, name, alias, official, serving, units, flags, vals]) => ({
  id, name, alias, official, serving, units, group: id.slice(0, 2),
  recommendable: flags.includes('R'),
  snack: flags.includes('S'), // 献立の自動作成で間食に使うお菓子
  allergens: [...flags].filter((f) => ALLERGENS[f]),
  per100: fromValues((k) => vals[FOOD_KEYS.indexOf(k)]),
}));
export const FOOD_BY_ID = new Map(FOODS.map((f) => [f.id, f]));
/** 定番の献立。minutes=所要時間（分） / steps=作り方 */
export const STANDARD_RECIPES = BASE_RECIPES.map((r) => ({ ...r, minutes: METHODS[r.id][0], steps: METHODS[r.id].slice(1) }));
export { ROLES };

export const isExcluded = (food, excl) => excl.foods.includes(food.id) || food.allergens.some((a) => excl.allergens.includes(a));
export const recipeExcluded = (recipe, excl) => recipe.items.some(([id]) => isExcluded(FOOD_BY_ID.get(id), excl));

/** おすすめの候補。除外した食材と、それを使う献立は入れない。 */
export function candidates(ownRecipes, excl) {
  const foods = FOODS.filter((f) => f.recommendable && !isExcluded(f, excl)).map((f) => ({
    kind: 'food', id: f.id, name: f.name, group: f.group, family: f.name.replace(/（.*/, ''),
    amount: f.serving, unit: 'g', nv: foodNutrition(f, f.serving),
  }));
  const recipes = [...ownRecipes, ...STANDARD_RECIPES].filter((r) => !recipeExcluded(r, excl)).map((r) => ({
    kind: 'recipe', id: r.id, name: r.name, group: 'recipe', family: r.name,
    amount: 1, unit: '人前', nv: recipePerServing(r, FOOD_BY_ID),
  }));
  return [...foods, ...recipes];
}
