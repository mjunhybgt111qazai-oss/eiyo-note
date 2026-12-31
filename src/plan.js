// 1日の献立の自動作成。ランダムに組んだ献立を、必要量に近づくまで少しずつ入れ替える。
import { FOODS, FOOD_BY_ID, STANDARD_RECIPES, isExcluded, recipeExcluded } from './catalog.js';
import { FOOD_KEYS, KEYS } from './nutrients.js';
import { recipePerServing, scale, sum, toGrams } from './nutrition.js';
import { buyIdOf } from './shopping.js';
import { gt, judge, lt } from './status.js';

export const PLAN_MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
// 1日のカロリーのうち、それぞれの食事が受け持つ割合。食べない食事があるときに、残りの食事を増やす目安に使う
const SHARE = { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 };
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
    out.role = r.role;
    out.meat = [...new Set(r.items.map(([id]) => id).filter((id) => /^1[01]/.test(id) && id !== '10092').map(buyIdOf).filter(Boolean))]; // 肉・魚（削り節は除く）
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
export function planPools(excl, energy, maxMinutes = null, { snackMax = SNACK_MAX, bigMain = energy > 2800, riceMax = energy > 2800 ? 350 : 250 } = {}) {
  const okFood = (x) => !isExcluded(FOOD_BY_ID.get(x.id), excl);
  const recipes = STANDARD_RECIPES.filter((r) => !recipeExcluded(r, excl) && (maxMinutes == null || r.minutes <= maxMinutes));
  // 必要量が多い人は、丼やめん、主菜を1.5人前まで増やせるようにする
  // 必要量がとくに多い人や、食べない食事の分を補う人は、2人前まで
  const two = energy > 3800 ? [2] : [];
  const sizes = { dish: energy > 2300 ? [1, 1.5, ...two] : [1], main: bigMain ? [1, 1.5, ...two] : [1], side: two.length ? [1, 1.5] : [1] };
  const rec = (role, meal) => recipes.filter((r) => r.role === role && r.meals.includes(meal))
    .flatMap((r) => (sizes[role] ?? [1]).map((amount) => describe({ kind: 'recipe', id: r.id, amount, unit: '人前' })));
  const foods = (list) => list.filter(okFood).map(describe);
  const single = (ids) => foods(ids.map((id) => ({ kind: 'food', id, amount: FOOD_BY_ID.get(id).serving, unit: 'g' })));
  return {
    rice: foods(RICE.filter((x) => x.amount <= riceMax)), bread: foods(BREAD),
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

const energyFor = (req, eats) => (eats.length === PLAN_MEALS.length ? req.energy.target : req.energy.target / eats.reduce((a, m) => a + SHARE[m], 0));
const poolsFor = (req, excl, maxMinutes, snackMax, eats) => planPools(excl, energyFor(req, eats), maxMinutes, {
  // たんぱく質が多く必要な人（筋トレコースなど）も、主菜を1.5人前まで選べるようにする
  // ごはん350gは、もともと必要量が多い人だけ。食べない食事を補うときは300gまで
  riceMax: req.energy.target > 2800 ? 350 : energyFor(req, eats) > 2800 ? 300 : 250,
  snackMax, bigMain: energyFor(req, eats) > 2800 || (req.protein.target * 4) / req.energy.target > 0.16,
});
/** 食事ごとに、候補が残っている組み立て方だけにする。 */
const shapesFor = (pools, open) => Object.fromEntries(open.map((m) => {
  const main = (s) => /^(main|dish|sweet)/.test(s);
  const usable = SHAPES[m].filter((shape) => shape.every((s) => pools[s].length || !(main(s) || s === 'rice' || s === 'bread')));
  return [m, usable.map((shape) => shape.filter((s) => pools[s].length))];
}));
const buildMeal = (pools, shapes, pick) => (shapes.length ? pick(shapes).map((slot) => ({ ...pick(pools[slot]), slot })) : []);
const skipped = (eats) => Object.fromEntries(PLAN_MEALS.filter((m) => !eats.includes(m)).map((m) => [m, []]));
const fixedMeals = (keep) => Object.fromEntries(PLAN_MEALS.filter((m) => keep[m]).map((m) => [m, keep[m].map(describe)]));
const totals = (items) => FOOD_KEYS.map((_, i) => items.reduce((s, x) => s + x.vec[i], 0));
/** 食事の1品だけを、同じ役割の別の品に替える。 */
function swapOne(meal, pools, pick, rng) {
  const j = Math.floor(rng() * meal.length);
  return meal.map((x, n) => (n === j ? { ...pick(pools[x.slot]), slot: x.slot } : x));
}
const plain = (day) => Object.fromEntries(PLAN_MEALS.map((m) => [m, day[m].map(({ kind, id, amount, unit }) => ({ kind, id, amount, unit }))]));

/**
 * 1日分の献立を作る。戻り値 { meals: { breakfast: [{ kind, id, amount, unit }], ... } }。作れないときは null。
 * maxMinutes: 1品の所要時間の上限（分）。null なら上限なし
 * snackMax: 間食のお菓子1つの上限（kcal）
 * eats: 食べる食事。ほかの食事は空にして、1日の必要量を残りの食事でそろえる
 * keep: 変えずに残す食事 / avoid: なるべく避けたい品の番号 / rng: 0以上1未満の乱数
 */
export function makePlan({ req, excl, maxMinutes = null, snackMax, eats = PLAN_MEALS, keep: kept = {}, avoid = [], rng = Math.random }) {
  const keep = { ...skipped(eats), ...kept };
  const pools = poolsFor(req, excl, maxMinutes, snackMax, eats);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const open = PLAN_MEALS.filter((m) => !keep[m]);
  const shapes = shapesFor(pools, open);
  if (open.some((m) => m !== 'snack' && !shapes[m].length)) return null;
  const build = (m) => buildMeal(pools, shapes[m], pick);
  const fixed = fixedMeals(keep);
  const avoidSet = new Set(avoid);
  const score = (day) => {
    const items = PLAN_MEALS.flatMap((m) => day[m]);
    const t = totals(items);
    return shortfall(t, req) + repeats(items, avoidSet);
  };
  let best = null;
  for (let round = 0; round < 6 && !(best?.p < 1e-9); round++) {
    let day = { ...fixed, ...Object.fromEntries(open.map((m) => [m, build(m)])) };
    let p = score(day);
    for (let i = 0; i < 900 && p > 1e-9; i++) {
      const m = pick(open);
      const next = rng() < 0.12 || !day[m].length ? build(m) : swapOne(day[m], pools, pick, rng);
      const q = score({ ...day, [m]: next });
      if (q <= p) { day = { ...day, [m]: next }; p = q; }
    }
    if (!best || p < best.p) best = { p, day };
  }
  return { meals: plain(best.day) };
}

// 1週間をまとめて作るときの重み。栄養（short 倍）を最優先し、買う種類の少なさ、料理の重なり、肉や魚の偏りも見る
const WEEK = { short: 36, buy: 3, again: { main: 2.5, side: 0.5 }, next: 0.5, food: 0.15, avoid: 3, meat: 3, moves: 90000, hot: 0.8, cold: 0.03 };
// 同じ肉や魚は週3品まで。こえるほど強く避ける。さば缶は栄養の面で選ばれやすいので、1品目から避けて週1品くらいにする
const MEAT_FREE = { '10164': 0 };
const often = (id, n) => WEEK.meat * Math.max(0, n - (MEAT_FREE[id] ?? 3)) ** 2;
function agains(x, n) {
  if (x.kind !== 'recipe') return x.id.startsWith('01') || n < 4 ? 0 : WEEK.food * (n - 3) ** 2; // 単品は週3回までは気にしない
  return n < 2 ? 0 : WEEK.again[/^(main|dish)/.test(x.role) ? 'main' : 'side'] * (n - 1) ** 2; // 3回、4回と続くほど強く避ける
}

/**
 * 何日分かの献立を同時に作る。買う材料の種類が少なくなるように、日をまたいで使い回す。作れないときは null。
 * days: [{ req, keep, avoid }]（1日ずつの必要量・変えずに残す食事・なるべく避けたい品の番号）
 */
export function makeWeek({ days, excl, maxMinutes = null, snackMax, eats = PLAN_MEALS, rng = Math.random }) {
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const cache = new Map();
  const plans = days.map(({ req, keep: kept = {}, avoid = [] }) => {
    const keep = { ...skipped(eats), ...kept };
    const key = `${req.energy.target}/${req.protein.target}`;
    if (!cache.has(key)) cache.set(key, poolsFor(req, excl, maxMinutes, snackMax, eats));
    const pools = cache.get(key);
    const open = PLAN_MEALS.filter((m) => !keep[m]);
    return { req, pools, open, shapes: shapesFor(pools, open), fixed: fixedMeals(keep), avoid: new Set(avoid) };
  });
  if (plans.some((d) => d.open.some((m) => m !== 'snack' && !d.shapes[m].length))) return null;
  const build = (d, m) => buildMeal(d.pools, d.shapes[m], pick);
  const week = plans.map((d) => ({ ...d.fixed, ...Object.fromEntries(d.open.map((m) => [m, build(d, m)])) }));
  const dayScore = (d, day) => {
    const items = PLAN_MEALS.flatMap((m) => day[m]);
    const t = totals(items);
    const again = items.filter((x) => x.kind === 'recipe' && d.avoid.has(x.id)).length; // 作り直したのに同じ料理、を防ぐ
    return WEEK.short * shortfall(t, d.req) + repeats(items, d.avoid) + again * WEEK.avoid;
  };
  const scores = plans.map((d, i) => dayScore(d, week[i]));
  // 材料と料理を、週に何回使うか数えておく
  const buys = new Map(); const dishes = new Map(); const meats = new Map();
  const count = (map, k, n) => { const was = map.get(k) ?? 0; map.set(k, was + n); return was; };
  /** 品を足す（n=1）・外す（n=-1）。戻り値は重みの増減。 */
  const move = (items, n) => {
    let p = 0;
    for (const x of items) {
      for (const id of x.buys) { const was = count(buys, id, n); if (was + (n < 0 ? n : 0) === 0) p += n * WEEK.buy; }
      for (const id of x.meat ?? []) { const was = count(meats, id, n); p += often(id, was + n) - often(id, was); }
      const was = count(dishes, x.id, n);
      p += agains(x, was + n) - agains(x, was);
    }
    return p;
  };
  const near = (i, meal) => { // 前後の日と同じ料理
    let p = 0;
    for (const j of [i - 1, i + 1]) if (week[j]) for (const m of PLAN_MEALS) for (const y of week[j][m]) if (y.kind === 'recipe' && meal.some((x) => x.id === y.id)) p += WEEK.next;
    return p;
  };
  for (const day of week) for (const m of PLAN_MEALS) move(day[m], 1);
  const free = plans.map((d, i) => i).filter((i) => plans[i].open.length);
  // 一部だけ作り直すときは、入れ替える食事の数に合わせて試す回数を減らす
  const MOVES = Math.min(WEEK.moves, free.reduce((a, i) => a + plans[i].open.length, 0) * 4000);
  for (let k = 0; k < MOVES; k++) {
    const heat = WEEK.hot * (WEEK.cold / WEEK.hot) ** (k / MOVES);
    const i = pick(free); const d = plans[i]; const m = pick(d.open); const old = week[i][m];
    const next = rng() < 0.12 || !old.length ? build(d, m) : swapOne(old, d.pools, pick, rng);
    const day = { ...week[i], [m]: next };
    const s = dayScore(d, day);
    const diff = s - scores[i] + move(old, -1) + move(next, 1) + near(i, next) - near(i, old);
    if (diff <= 0 || rng() < Math.exp(-diff / heat)) { week[i] = day; scores[i] = s; } else { move(next, -1); move(old, 1); }
  }
  return week.map(plain);
}

export const planTotal = (meals) => sum(PLAN_MEALS.flatMap((m) => meals[m].map(nutritionOf)));
/** 目安の範囲から外れている項目。 */
export const planMisses = (nv, req) => KEYS.map((key) => ({ key, ...judge(key, req[key], nv) })).filter((j) => j.level !== 'ok');
