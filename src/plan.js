// 1日の献立の自動作成。ランダムに組んだ献立を、必要量に近づくまで少しずつ入れ替える。
import { FOODS, FOOD_BY_ID, STANDARD_RECIPES, isExcluded, recipeExcluded } from './catalog.js';
import { FOOD_KEYS, KEYS } from './nutrients.js';
import { recipePerServing, scale, sum, toGrams } from './nutrition.js';
import { buyIdOf } from './shopping.js';
import { gt, judge, lt } from './status.js';

export const PLAN_MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const SNACK_MAX = 200; // 間食のお菓子は1日200kcalくらいまで
export const DIET_SNACK_MAX = 120; // ダイエットコースのお菓子
const food = (id, ...amounts) => amounts.map((a) => ({ kind: 'food', id, amount: a, unit: 'g' }));
const RICE = [...food('01088', 100, 120, 150, 180, 200, 220, 250, 300, 350), ...food('01085', 120, 150, 180, 200, 220, 250), ...food('01089', 150, 180, 200, 220)];
const BREAD = [['01026', 1, '6枚切り1枚'], ['01026', 2, '8枚切り1枚'], ['01208', 1, '1枚'], ['01208', 2, '1枚'], ['01032', 2, '1枚'], ['01034', 2, '1個']]
  .map(([id, amount, unit]) => ({ kind: 'food', id, amount, unit }));
const MORNING = [{ kind: 'food', id: '04046', amount: 1, unit: '1パック' }, { kind: 'food', id: '04047', amount: 1, unit: '1パック' }];
const FRUIT = ['07107', '07176', '07027', '07040', '07062', '07054', '07168', '07012', '07049', '07088', '07116', '07097', '07124'];
const DAIRY = ['13003', '13005', '13025', '13054', '04052'];
const LIGHT = [...FRUIT, ...DAIRY, '05040', '05014', '02009', '05013', '13040'];

const OF = { food: (x) => FOOD_BY_ID.get(x.id), recipe: (x) => STANDARD_RECIPES.find((r) => r.id === x.id) };
function nutritionOf(x) {
  if (x.kind === 'recipe') return scale(recipePerServing(OF.recipe(x), FOOD_BY_ID), x.amount);
  const f = OF.food(x);
  return scale(f.per100, toGrams(f, x.amount, x.unit) / 100);
}
// 主菜の種類。1日の中で魚・牛・豚・鶏などが重ならないようにする
function kindOf(id) {
  const g = id.slice(0, 2);
  if (g === '11') return id <= '11108' ? 'beef' : id <= '11198' ? 'pork' : id >= '11212' && id <= '11300' ? 'chicken' : 'meat';
  return { '10': 'fish', '12': 'egg', '04': 'soy' }[g];
}
function describe(x) {
  const nv = nutritionOf(x);
  const buys = [...new Set((x.kind === 'recipe' ? OF.recipe(x).items.map(([id]) => id) : [x.id]).map(buyIdOf).filter(Boolean))];
  const out = { ...x, nv, buys, vec: FOOD_KEYS.map((k) => nv.v[k]), leads: [`${x.kind}:${x.id}`] };
  if (x.kind === 'recipe') {
    const r = OF.recipe(x);
    const ids = r.items.map(([id]) => id);
    const lead = ids.find((id) => id.slice(0, 2) !== '01' && id.slice(0, 2) !== '17');
    if (lead) out.leads.push(FOOD_BY_ID.get(lead).name.replace(/（.*/, ''));
    if (r.role === 'main' || r.role === 'dish') {
      const p = ids.map(kindOf).find(Boolean);
      if (p) out.leads.push(`p:${p}`);
      if (r.role === 'dish') out.leads.push(`style:${ids.find((id) => id.startsWith('01'))}`);
    }
  } else out.leads.push(OF.food(x).name.replace(/（.*/, ''));
  return out;
}

/** 除外する食材を使わず、所要時間が上限（分）以内の候補を、役割ごとに分ける。 */
export function planPools(excl, energy, maxMinutes = null, { snackMax = SNACK_MAX, bigMain = energy > 2800 } = {}) {
  const okFood = (x) => !isExcluded(FOOD_BY_ID.get(x.id), excl);
  const recipes = STANDARD_RECIPES.filter((r) => !recipeExcluded(r, excl) && (maxMinutes == null || r.minutes <= maxMinutes));
  // 必要量が多い人は、丼やめん、主菜を1.5人前まで増やせるようにする
  const sizes = { dish: energy > 2300 ? [1, 1.5] : [1], main: bigMain ? [1, 1.5] : [1] };
  const rec = (role, meal) => recipes.filter((r) => r.role === role && r.meals.includes(meal))
    .flatMap((r) => (sizes[role] ?? [1]).map((amount) => describe({ kind: 'recipe', id: r.id, amount, unit: '人前' })));
  const foods = (list) => list.filter(okFood).map(describe);
  const single = (ids) => foods(ids.map((id) => ({ kind: 'food', id, amount: FOOD_BY_ID.get(id).serving, unit: 'g' })));
  return {
    rice: foods(RICE.filter((x) => energy > 2800 || x.amount <= 250)), bread: foods(BREAD),
    fruit: single(FRUIT), dairy: single(DAIRY), light: single(LIGHT),
    dishB: rec('dish', 'b'), dishW: rec('dish', 'w'), dishL: rec('dish', 'l'), dishD: rec('dish', 'd'),
    mainB: [...rec('main', 'b'), ...foods(MORNING)], mainW: rec('main', 'w'), mainL: rec('main', 'l'), mainD: rec('main', 'd'),
    sideB: rec('side', 'b'), sideW: rec('side', 'w'), sideL: rec('side', 'l'), sideD: rec('side', 'd'),
    soupB: rec('soup', 'b'), soupW: rec('soup', 'w'), soupL: rec('soup', 'l'), soupD: rec('soup', 'd'),
    sweet: [...single(FOODS.filter((f) => f.snack).map((f) => f.id)), ...rec('sweet', 's')].filter((x) => x.nv.v.energy <= snackMax),
  };
}

// 食事の組み立て方。候補がなくなった枠（除外が多いとき）は飛ばす
const SHAPES = {
  breakfast: [['rice', 'mainB', 'soupB'], ['rice', 'mainB', 'soupB', 'sideB'], ['rice', 'mainB', 'soupB', 'fruit'], ['dishB', 'soupB', 'sideB'],
    ['bread', 'mainW', 'sideW', 'dairy'], ['bread', 'mainW', 'soupW', 'fruit'], ['dishW', 'sideW', 'dairy'], ['dishW', 'soupW', 'fruit']],
  lunch: [['dishL', 'sideL'], ['dishL', 'soupL'], ['dishL', 'sideL', 'fruit'], ['rice', 'mainL', 'sideL'], ['rice', 'mainL', 'sideL', 'soupL']],
  dinner: [['rice', 'mainD', 'sideD', 'soupD'], ['rice', 'mainD', 'sideD', 'soupD'], ['rice', 'mainD', 'sideD', 'sideD'], ['rice', 'mainD', 'sideD', 'sideD', 'soupD'], ['dishD', 'sideD', 'soupD']],
  snack: [['sweet'], ['sweet', 'light'], ['sweet', 'light']],
};

// 材料を1つ増やす重み。1項目が目安から外れる重み（0.3〜）より十分小さくし、栄養を優先する
const NEW_BUY = 0.07;
const ix = Object.fromEntries(FOOD_KEYS.map((k, i) => [k, i]));
/** 必要量からの外れ具合。0なら、すべての項目が目安の範囲に入っている。 */
function shortfall(t, req) {
  let p = 0;
  for (const k of KEYS) {
    const r = req[k];
    const v = t[ix[k]];
    if (r.type === 'min') {
      if (lt(v, r.target)) p += 0.3 + (3 * (r.target - v)) / r.target;
      const u = k === 'vitA' ? t[ix.retinol] : v;
      if (r.upper != null && gt(u, r.upper)) p += 5 + u / r.upper;
    } else if (r.type === 'max') {
      if (!lt(v, r.limit)) p += 1 + (6 * (v - r.limit)) / r.limit;
    } else {
      const w = k === 'energy' ? 10 : 5;
      if (lt(v, r.min)) p += 0.3 + (w * (r.min - v)) / r.min;
      if (gt(v, r.max)) p += 0.5 + (w * (v - r.max)) / r.max;
    }
  }
  return p;
}
/** 同じ料理・主な材料・主菜の種類の重なりと、前回と同じものを避ける。 */
function repeats(items, avoid) {
  const seen = new Map();
  let p = 0;
  for (const x of items) {
    if (x.slot === 'rice') { if (x.id !== '01088') p += 0.2; continue; } // 白米で足りるなら白米だけにする
    if (avoid.has(x.id)) p += 0.4;
    for (const l of x.leads) {
      const n = seen.get(l) ?? 0;
      if (n) p += l === x.leads[0] ? 3 : 0.35;
      seen.set(l, n + 1);
    }
  }
  return p;
}

/**
 * 1日分の献立を作る。戻り値 { meals: { breakfast: [{ kind, id, amount, unit }], ... } }。作れないときは null。
 * maxMinutes: 1品の所要時間の上限（分）。null なら上限なし
 * snackMax: 間食のお菓子1つの上限（kcal）
 * stock: 続けて何日分か作るとき、ほかの日に買う材料の番号（Set）。渡すと、新しく買う材料が増えにくい品を選ぶ
 * keep: 変えずに残す食事 / avoid: なるべく避けたい品の番号 / rng: 0以上1未満の乱数
 */
export function makePlan({ req, excl, maxMinutes = null, snackMax, stock = null, keep = {}, avoid = [], rng = Math.random }) {
  const pools = planPools(excl, req.energy.target, maxMinutes, {
    // たんぱく質が多く必要な人（筋トレコースなど）も、主菜を1.5人前まで選べるようにする
    snackMax, bigMain: req.energy.target > 2800 || (req.protein.target * 4) / req.energy.target > 0.16,
  });
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const open = PLAN_MEALS.filter((m) => !keep[m]);
  const shapes = Object.fromEntries(open.map((m) => {
    const main = (s) => /^(main|dish|sweet)/.test(s);
    const usable = SHAPES[m].filter((shape) => shape.every((s) => pools[s].length || !(main(s) || s === 'rice' || s === 'bread')));
    return [m, usable.map((shape) => shape.filter((s) => pools[s].length))];
  }));
  if (open.some((m) => m !== 'snack' && !shapes[m].length)) return null;
  const build = (m) => (shapes[m].length ? pick(shapes[m]).map((slot) => ({ ...pick(pools[slot]), slot })) : []);
  const fixed = Object.fromEntries(PLAN_MEALS.filter((m) => keep[m]).map((m) => [m, keep[m].map(describe)]));
  const avoidSet = new Set(avoid);
  const score = (day) => {
    const items = PLAN_MEALS.flatMap((m) => day[m]);
    const t = FOOD_KEYS.map((_, i) => items.reduce((s, x) => s + x.vec[i], 0));
    const extra = stock ? new Set(items.flatMap((x) => x.buys).filter((id) => !stock.has(id))).size : 0;
    return shortfall(t, req) + repeats(items, avoidSet) + extra * NEW_BUY;
  };
  let best = null;
  for (let round = 0; round < 6 && !(best?.p < 1e-9); round++) {
    let day = { ...fixed, ...Object.fromEntries(open.map((m) => [m, build(m)])) };
    let p = score(day);
    for (let i = 0; i < 900 && p > 1e-9; i++) {
      const m = pick(open);
      let next;
      if (rng() < 0.12 || !day[m].length) next = build(m);
      else {
        const j = Math.floor(rng() * day[m].length);
        next = day[m].map((x, n) => (n === j ? { ...pick(pools[x.slot]), slot: x.slot } : x));
      }
      const q = score({ ...day, [m]: next });
      if (q <= p) { day = { ...day, [m]: next }; p = q; }
    }
    if (!best || p < best.p) best = { p, day };
  }
  return { meals: Object.fromEntries(PLAN_MEALS.map((m) => [m, best.day[m].map(({ kind, id, amount, unit }) => ({ kind, id, amount, unit }))])) };
}

/**
 * 続けて何日分か作るときに避ける品。料理はその期間ずっと、単品（果物・ヨーグルトなど）は前後の日だけ避ける。
 * others: [{ gap: 何日離れているか, meals }]
 */
export const avoidFor = (others) => others.flatMap(({ gap, meals }) => PLAN_MEALS.flatMap((m) => meals[m]).filter((x) => x.kind === 'recipe' || gap <= 1).map((x) => x.id));

/** 献立で買う材料の番号。 */
export const stockOf = (list) => new Set(list.flatMap((meals) => PLAN_MEALS.flatMap((m) => meals[m]).flatMap((x) => describe(x).buys)));

export const planTotal = (meals) => sum(PLAN_MEALS.flatMap((m) => meals[m].map(nutritionOf)));
/** 目安の範囲から外れている項目。 */
export const planMisses = (nv, req) => KEYS.map((key) => ({ key, ...judge(key, req[key], nv) })).filter((j) => j.level !== 'ok');
