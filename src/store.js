// 端末のブラウザ内（IndexedDB）だけに保存する。外部には送らない。
import { KEYS, FOOD_KEYS } from './nutrients.js';
import { FOOD_BY_ID, ALLERGENS } from './catalog.js';
import { toGrams } from './nutrition.js';
import { COURSES } from './course.js';

const DB = 'eiyo-note';
const LISTS = ['records', 'recipes', 'products'];
export const MEALS = [['breakfast', '朝'], ['lunch', '昼'], ['dinner', '夕'], ['snack', '間食']];
export const defaultSettings = () => ({ overrides: {}, exclude: { foods: [], allergens: [] }, favorites: [], planMax: null, course: 'health', days: 3, eats: MEALS.map(([m]) => m) });
/** 1日の必要量をそろえるため、朝・昼・夕のうち2つ以上を食べる設定だけを使えるようにする。 */
export const eatsOk = (eats) => eats.filter((m) => m !== 'snack').length >= 2;
export const state = { profile: null, settings: defaultSettings(), records: [], recipes: [], products: [], plan: null, week: null, shop: null };

let db;
const done = (tx) => new Promise((ok, ng) => {
  tx.oncomplete = () => ok();
  tx.onabort = tx.onerror = () => ng(tx.error ?? new Error('保存できませんでした'));
});
const req = (r) => new Promise((ok, ng) => { r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });

let changed = () => {};
/** 保存が終わるたびに呼ぶ処理を決める（iPhoneアプリの控え用）。 */
export const onChange = (fn) => { changed = fn; };

export async function open() {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => {
    LISTS.forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
    r.result.createObjectStore('kv');
  };
  db = await req(r);
  db.onversionchange = () => db.close();
  await reload();
}

export async function reload() {
  const tx = db.transaction([...LISTS, 'kv']);
  const [records, recipes, products, profile, settings, plan, week, shop] = await Promise.all([
    ...LISTS.map((s) => req(tx.objectStore(s).getAll())),
    req(tx.objectStore('kv').get('profile')), req(tx.objectStore('kv').get('settings')),
    req(tx.objectStore('kv').get('plan')), req(tx.objectStore('kv').get('week')), req(tx.objectStore('kv').get('shop')),
  ]);
  Object.assign(state, { records, recipes, products, plan: plan ?? null, week: week ?? null, shop: shop ?? null, profile: profile ?? null, settings: { ...defaultSettings(), ...settings } });
  state.records.sort((a, b) => a.at - b.at);
}

export async function put(list, item) {
  const tx = db.transaction(list, 'readwrite');
  tx.objectStore(list).put(item);
  await done(tx);
  const i = state[list].findIndex((x) => x.id === item.id);
  if (i >= 0) state[list][i] = item;
  else state[list].push(item);
  if (list === 'records') state.records.sort((a, b) => a.at - b.at);
  changed();
}
export async function remove(list, id) {
  const tx = db.transaction(list, 'readwrite');
  tx.objectStore(list).delete(id);
  await done(tx);
  state[list] = state[list].filter((x) => x.id !== id);
  changed();
}
export async function saveKv(key, value) {
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(value, key);
  // 続けて保存したとき、先の保存の完了で新しい値を上書きしないよう、先に入れておく
  const old = state[key];
  state[key] = value;
  try { await done(tx); } catch (e) { if (state[key] === value) state[key] = old; throw e; }
  changed();
}

export const exportData = () => ({
  app: 'eiyo-note', version: 1, exportedAt: new Date().toISOString(),
  profile: state.profile, settings: state.settings, records: state.records, recipes: state.recipes, products: state.products,
});

const bad = (why) => { throw new Error(`このファイルは読み込めません（${why}）`); };
const isNum = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isStr = (x, max = 200) => typeof x === 'string' && x.length > 0 && x.length <= max;
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** 読み込むファイルを調べ、知っている項目だけを取り出す。おかしな値があれば全体を断る。 */
export function parseImport(text) {
  let d;
  try { d = JSON.parse(text); } catch { bad('JSON形式ではありません'); }
  if (d?.app !== 'eiyo-note') bad('このアプリの書き出しファイルではありません');
  if (d.version !== 1) bad('新しい版のアプリで書き出されています');
  for (const l of LISTS) if (!Array.isArray(d[l])) bad(`${l} がありません`);
  const nv = (x) => {
    if (!x?.v || !Array.isArray(x.m) || !FOOD_KEYS.every((k) => isNum(x.v[k])) || !x.m.every((k) => FOOD_KEYS.includes(k))) bad('栄養素の値が正しくありません');
    return { v: pick(x.v, FOOD_KEYS), m: [...x.m] };
  };
  const units = (us) => Array.isArray(us) && us.every((u) => Array.isArray(u) && isStr(u[0], 40) && u[1] > 0 && isNum(u[1]));
  const records = d.records.map((r) => {
    if (!isStr(r?.id) || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !MEALS.some(([m]) => m === r.meal) || !['food', 'recipe', 'product'].includes(r.kind)
      || !isStr(r.refId) || !isStr(r.name) || !isNum(r.amount) || !(r.amount > 0) || !isStr(r.unit, 40) || !isNum(r.at) || !units(r.units)
      || !r.units.some(([u]) => u === r.unit)) bad('食事の記録に正しくない項目があります');
    return { ...pick(r, ['id', 'date', 'meal', 'kind', 'refId', 'name', 'amount', 'unit', 'units', 'at']), base: nv(r.base), nv: nv(r.nv) };
  });
  const recipes = d.recipes.map((r) => {
    if (!isStr(r?.id) || r.id.startsWith('std-') || !isStr(r.name) || !isNum(r.servings) || !(r.servings > 0) || !Array.isArray(r.items) || !r.items.length) bad('献立に正しくない項目があります');
    for (const it of r.items) {
      const food = Array.isArray(it) && FOOD_BY_ID.get(it[0]);
      if (!food || !isNum(it[1])) bad('献立の材料が正しくありません');
      try { toGrams(food, it[1], it[2]); } catch { bad('献立の材料の単位が正しくありません'); }
    }
    if (r.minutes !== undefined && !(isNum(r.minutes) && r.minutes > 0 && r.minutes <= 1440)) bad('献立の所要時間が正しくありません');
    if (r.steps !== undefined && !(Array.isArray(r.steps) && r.steps.length <= 30 && r.steps.every((x) => isStr(x, 4000)))) bad('献立の作り方が正しくありません');
    return { id: r.id, name: r.name, servings: r.servings, items: r.items.map((x) => x.slice(0, 3)), ...pick(r, ['minutes', 'steps']) };
  });
  const products = d.products.map((p) => {
    if (!isStr(p?.id) || !isStr(p.name) || !p.values || !KEYS.every((k) => p.values[k] == null || isNum(p.values[k]))) bad('市販品に正しくない項目があります');
    return { id: p.id, name: p.name, values: Object.fromEntries(KEYS.map((k) => [k, p.values[k] ?? null])) };
  });
  for (const l of [records, recipes, products]) if (new Set(l.map((x) => x.id)).size !== l.length) bad('同じ番号のデータが重なっています');
  let profile = null;
  if (d.profile) {
    const p = d.profile;
    if (!Number.isInteger(p.birthYear) || !(p.birthMonth >= 1 && p.birthMonth <= 12) || !['male', 'female'].includes(p.sex)
      || !(p.weight >= 20 && p.weight <= 300) || !['low', 'normal', 'high'].includes(p.activity)) bad('プロフィールが正しくありません');
    if (p.height != null && !(p.height >= 100 && p.height <= 250)) bad('プロフィールの身長が正しくありません');
    profile = { ...pick(p, ['birthYear', 'birthMonth', 'sex', 'weight', 'activity']), menstruating: !!p.menstruating, ...(p.height != null && { height: p.height }) };
  }
  const s = d.settings ?? {};
  const settings = defaultSettings();
  for (const [k, v] of Object.entries(s.overrides ?? {})) {
    if (!KEYS.includes(k)) continue;
    if (k === 'fat' || k === 'carb') {
      if (!isNum(v?.min) || !isNum(v?.max) || !(v.min > 0) || v.min > v.max) bad('必要量の設定が正しくありません');
      settings.overrides[k] = { min: v.min, max: v.max };
    } else {
      if (!isNum(v) || !(v > 0)) bad('必要量の設定が正しくありません');
      settings.overrides[k] = v;
    }
  }
  settings.exclude.foods = (s.exclude?.foods ?? []).filter((id) => FOOD_BY_ID.has(id));
  settings.exclude.allergens = (s.exclude?.allergens ?? []).filter((a) => ALLERGENS[a]);
  settings.planMax = [10, 15, 20, 30, 45].includes(s.planMax) ? s.planMax : null;
  if (Number.isInteger(s.days) && s.days >= 1 && s.days <= 7) settings.days = s.days;
  const eats = MEALS.map(([m]) => m).filter((m) => Array.isArray(s.eats) && s.eats.includes(m));
  if (eatsOk(eats)) settings.eats = eats;
  settings.course = Object.hasOwn(COURSES, s.course ?? '') ? s.course : 'health';
  settings.favorites = (s.favorites ?? []).filter((x) => isStr(x));
  return { profile, settings, records, recipes, products };
}

/** いまの端末のデータをすべて置き換える。途中で失敗したら元のまま残る。 */
export async function replaceAll(data) {
  const tx = db.transaction([...LISTS, 'kv'], 'readwrite');
  for (const l of LISTS) {
    const s = tx.objectStore(l);
    s.clear();
    data[l].forEach((x) => s.put(x));
  }
  const kv = tx.objectStore('kv');
  kv.clear();
  if (data.profile) kv.put(data.profile, 'profile');
  kv.put(data.settings, 'settings');
  await done(tx);
  await reload();
  changed();
}

/** 控え。書き出しファイルの内容に、献立と買い物のチェックも足したもの。 */
export const backupText = () => JSON.stringify({ ...exportData(), plan: state.plan, week: state.week, shop: state.shop });
export const isEmpty = () => !state.profile && LISTS.every((l) => !state[l].length);
export async function restoreBackup(text) {
  await replaceAll(parseImport(text));
  const d = JSON.parse(text);
  for (const k of ['plan', 'week', 'shop']) if (d[k]) await saveKv(k, d[k]);
}
