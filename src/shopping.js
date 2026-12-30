// 買い物リスト。献立の材料を、売っている形にそろえて売り場ごとにまとめる。
import { FOOD_BY_ID } from './catalog.js';
import { toGrams } from './nutrition.js';
import { amountText } from './records.js';

export const SECTIONS = [['veg', '野菜・果物・きのこ'], ['meat', '肉・魚'], ['daily', '卵・乳製品・豆腐など'], ['staple', 'パン・めん・もち'], ['other', '缶詰・乾物・お菓子など'], ['pantry', '家にあるか確かめるもの']];
// 調理後の重さで登録してある材料 → [買う食品, 重さの倍率]。倍率は目安（例: ほうれん草1束 生200g → ゆで140g）
const BUY = {
  '01088': ['01083', 1 / 2.1], '01064': ['01064', 1 / 2.2], '06268': ['06267', 200 / 140], '06264': ['06263', 165 / 180], '06049': ['06048', 1], '06033': ['06032', 1],
  '06132': ['06134', 27 / 30], '06367': ['06134', 1.5], // 大根おろしは水気を切る分を多めに見る
  '07148': ['07176', 275 / 255], '09058': ['09044', 1 / 12], '10136': ['10134', 80 / 60], '11229': ['11227', 45 / 35],
  '11224': ['11221', 250 / 200], '11220': ['11219', 250 / 220], '12005': ['12004', 1],
  '01085': ['01085', 1 / 2.1], '01089': ['01089', 1 / 2.1], '01170': ['01170', 1 / 2.1],
};
const NAMES = {
  '01083': '米', '01085': '玄米', '01089': '胚芽米', '01170': '米と押麦', '01064': 'スパゲッティ（乾）', '01039': 'うどん（ゆでめん）', '01128': 'そば（ゆでめん）',
  '11221': '鶏もも肉', '11219': '鶏むね肉', '04024': '大豆（水煮）', '04066': 'ひよこ豆（水煮）', '06024': 'グリンピース（冷凍か水煮）', '06150': 'たけのこ（水煮）', '10253': 'まぐろ赤身（刺身用）', '17021': 'だし（かつお・昆布）', '07176': 'りんご',
};
// 重さの基準が元の食品と変わるので、個数の単位を付け直す
const UNITS = { '01064': [], '01085': [['1合', 150]], '01089': [['1合', 150]], '01170': [], '17021': [], '12004': [['1個', 50]] };
const PANTRY = new Set(['01083', '01085', '01089', '01170', '01015', '01079', '02034', '05018', '16025']);
const DAILY = new Set(['02003', '02005', '06236', '01074']);
const DRY = /缶|乾|水煮|のり|干し|はちみつ|きな粉|ココア|削り節|オートミール|コーンフレーク|ミックス/;

function sectionOf(id, name) {
  const g = id.slice(0, 2);
  if (PANTRY.has(id) || g === '17' || g === '14' || g === '03' && id !== '03022') return 'pantry';
  if (DAILY.has(id)) return 'daily';
  if (id === '01064') return 'staple';
  if (id === '10055') return 'meat'; // しらす干しは魚売り場
  if (DRY.test(name)) return 'other';
  return { '01': 'staple', '02': 'veg', '04': 'daily', '06': 'veg', '07': 'veg', '08': 'veg', '10': 'meat', '11': 'meat', '12': 'daily', '13': 'daily' }[g] ?? 'other';
}
/** 買う形にそろえた食品番号。家にある前提の調味料・米などは null。 */
export const buyIdOf = (id) => { const [b] = BUY[id] ?? [id]; return sectionOf(b, NAMES[b] ?? FOOD_BY_ID.get(b).name) === 'pantry' ? null : b; };
const COUNT = /^(中|M|葉|全形|コップ|\d枚切り)?1(個|本|袋|パック|玉|枚|束|株|丁|缶|尾|切れ|節|かけ|合|杯|cm)$/;
const SPOON = /^(大さじ|小さじ)1$/;
// 半分では買えない・数えないもの。卵、1枚・1切れ・1パックなど
const WHOLE = /(枚|切れ|尾|パック|缶|かけ|cm)$/;
/** 買うときの数え方。1個または0.5個刻みに切り上げる。数えにくいもの（切り落とし肉など）は null。 */
function countOf(id, grams, section) {
  if (id.startsWith('11') && id <= '11166') return null; // 生の牛肉・豚肉は重さで買う
  const units = (UNITS[id] ?? FOOD_BY_ID.get(id).units).filter(([u]) => COUNT.test(u) || (section === 'pantry' && SPOON.test(u))).sort((a, b) => b[1] - a[1]);
  // ちょうど1〜3になる単位があれば優先する（8枚切り2枚を「6枚切り1.5枚」にしない）
  const exact = ([, g]) => { const n = Math.round(grams / g); return n >= 1 && n <= 3 && Math.abs(grams / g - n) < 0.01; };
  const unit = units.find(exact) ?? units.find(([, g]) => grams / g >= 0.4);
  if (!unit) return null;
  const step = WHOLE.test(unit[0]) || id.startsWith('12') ? 1 : 0.5;
  // 端数がわずか（単位の5%以内）なら切り上げない
  return { amount: Math.max(step, Math.ceil((grams / unit[1] - 0.05) / step) * step), unit: unit[0] };
}
export const roundGrams = (g) => (g < 10 ? Math.max(1, Math.ceil(g - 0.05)) : Math.ceil((g - 0.05) / 5) * 5);

/**
 * items: 献立の品 [{ kind, id, amount, unit, day }]（day は曜日。料理名に添える） / recipeOf: 番号から献立を返す関数 / people: 何人分か
 * 戻り値: [{ key, name, items: [{ id, name, grams, count, uses }] }]（空の売り場は入らない）
 */
export function shoppingList(items, recipeOf, people = 1) {
  const need = new Map();
  const add = (id, grams, use) => {
    const [buy, rate] = BUY[id] ?? [id, 1];
    const x = need.get(buy) ?? { id: buy, grams: 0, uses: new Set() };
    x.grams += grams * rate * people;
    if (use) x.uses.add(use);
    need.set(buy, x);
  };
  for (const x of items) {
    if (x.kind === 'food') add(x.id, toGrams(FOOD_BY_ID.get(x.id), x.amount, x.unit), null);
    else {
      const r = recipeOf(x.id);
      for (const [id, amount, unit] of r.items) add(id, (toGrams(FOOD_BY_ID.get(id), amount, unit) * x.amount) / r.servings, x.day ? `${r.name}（${x.day}）` : r.name);
    }
  }
  const all = [...need.values()].map((x) => {
    const name = NAMES[x.id] ?? FOOD_BY_ID.get(x.id).name.replace(/（([^（）]*・)?生）$/, '');
    const section = sectionOf(x.id, name);
    return { id: x.id, name, section, grams: x.grams, count: countOf(x.id, x.grams, section), uses: [...x.uses] };
  });
  return SECTIONS.map(([key, name]) => ({ key, name, items: all.filter((x) => x.section === key).sort((a, b) => (a.id < b.id ? -1 : 1)) })).filter((s) => s.items.length);
}
/** チェックしたときの量で足りていれば、買った扱いにする。献立や人数を変えて量が増えたら外れる。 */
export const isBought = (x, bought) => (bought[x.id] ?? 0) >= x.grams - 0.01;

export const gramText = (x) => `${roundGrams(x.grams).toLocaleString('ja-JP')}g`;
/** メモアプリなどに貼れる文章。まだチェックしていないものだけを入れる。全部そろっていれば空文字。 */
export function memoText(sections, bought, title) {
  const parts = sections.map((s) => ({ name: s.name, items: s.items.filter((x) => !isBought(x, bought)) })).filter((s) => s.items.length);
  if (!parts.length) return '';
  const line = (x) => `・${x.name} ${x.count ? `${amountText(x.count.amount, x.count.unit)}（${gramText(x)}）` : gramText(x)}`;
  return [title, ...parts.map((s) => `■${s.name}\n${s.items.map(line).join('\n')}`)].join('\n\n');
}
