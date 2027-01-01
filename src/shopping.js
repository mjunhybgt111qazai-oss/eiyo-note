// 買い物リスト。献立の材料を、売っている形にそろえて売り場ごとにまとめる。
import { FOOD_BY_ID } from './catalog.js';
import { toGrams } from './nutrition.js';
import { amountText } from './records.js';
import { SELL } from '../data/sell.js';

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
// 重さの基準が元の食品と変わるので、調味料などの数え方を付け直す
const UNITS = { '01085': [['1合', 150]], '01089': [['1合', 150]], '01170': [], '17021': [] };
// 袋やパックで買って1つずつ使うもの。使う量は重さではなく個数で出す
const PIECES = { '12004': '1個', '01026': null, '12002': '1個', '04046': '1パック', '04047': '1パック', '11176': '1枚', '11183': '1枚', '11186': '1本', '11227': '1本', '01117': '1個', '01074': '1枚', '07107': '1本', '10381': '1本', '10376': '1本', '06245': '1個', '06095': '1枚', '08039': '1個', '02010': '1個', '06183': '1個', '06032': '1本', '06007': '1本' };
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
const COUNT = /^1(個|合|切れ)$/;
const SPOON = /^(大さじ|小さじ)1$/;
/** 家にあるか確かめるもの（調味料・米）の使う量。0.5刻みに切り上げる。数えにくいものは null。 */
function spoonText(id, grams) {
  const units = (UNITS[id] ?? FOOD_BY_ID.get(id).units).filter(([u]) => COUNT.test(u) || SPOON.test(u)).sort((a, b) => b[1] - a[1]);
  const unit = units.find(([, g]) => grams / g >= 0.4);
  return unit ? amountText(Math.max(0.5, Math.ceil((grams / unit[1] - 0.05) * 2) / 2), unit[0]) : null;
}
/** 1袋・1/4個など、売っている形の数。端数がわずか（5%以内）なら切り上げない。 */
function packsOf(sizes, grams) {
  const enough = (g, need) => need <= g * 1.05;
  const one = sizes.find(([, g]) => enough(g, grams));
  if (one) return [[1, one]];
  const top = sizes.at(-1);
  // 切って売る野菜は「1個と1/4個」のように足す。ほかは大きい方だけで数える
  const cut = sizes[0][0].includes('/');
  const n = cut ? Math.floor(grams / top[1]) : Math.ceil(grams / top[1] - 0.05);
  const rest = grams - n * top[1];
  if (!cut || rest <= top[1] * 0.05) return [[n, top]];
  const last = sizes.find(([, g]) => enough(g, rest));
  return last === top ? [[n + 1, top]] : [[n, top], [1, last]];
}
const packText = (n, label) => (label.includes('/') ? label : label.replace(/^1/, n));
const byWeight = (id) => (id.startsWith('11') && id <= '11166') || ['11202', '11230', '11232'].includes(id); // 切り落としやひき肉
/** お店で買う量 { text, grams }。調味料など、家にある前提のものは null。 */
function buyOf(id, grams, section, cut) {
  if (section === 'pantry') return null;
  if (byWeight(id)) { const g = Math.max(100, Math.ceil((grams - 0.05) / 50) * 50); return { text: `${g.toLocaleString('ja-JP')}g`, grams: g }; }
  const packs = packsOf(SELL[id], grams);
  const text = packs.map(([n, [label]]) => packText(n, label)).join('と');
  return { text: cut ? `${text}（${cut.replace('1枚', '')}）` : text, grams: packs.reduce((a, [n, [, g]]) => a + n * g, 0) };
}
/** 料理に使う量。 */
function useOf(id, grams, section, cut) {
  if (section === 'pantry') return spoonText(id, grams) ?? gramText({ grams });
  const unit = cut ?? PIECES[id];
  if (!unit) return gramText({ grams });
  const g = id === '12004' ? 50 : FOOD_BY_ID.get(id).units.find(([u]) => u === unit)[1];
  const n = Math.max(1, Math.ceil(grams / g - 0.05));
  return cut ? `${cut.replace('1枚', '')}${n}枚` : amountText(n, unit);
}
export const roundGrams = (g) => (g < 10 ? Math.max(1, Math.ceil(g - 0.05)) : Math.ceil((g - 0.05) / 5) * 5);

/**
 * items: 献立の品 [{ kind, id, amount, unit, day }]（day は曜日。料理名に添える） / recipeOf: 番号から献立を返す関数 / people: 何人分か
 * 戻り値: [{ key, name, items: [{ id, name, grams, buy, use, uses }] }]（空の売り場は入らない）
 * grams は使う重さ、buy はお店で買う量（家にある前提のものは null）、use は使う量の文字
 */
export function shoppingList(items, recipeOf, people = 1) {
  const need = new Map();
  const add = (id, grams, use, unit) => {
    const [buy, rate] = BUY[id] ?? [id, 1];
    const x = need.get(buy) ?? { id: buy, grams: 0, uses: new Set(), units: new Set() };
    x.grams += grams * rate * people;
    x.units.add(unit);
    if (use) x.uses.add(use);
    need.set(buy, x);
  };
  for (const x of items) {
    if (x.kind === 'food') add(x.id, toGrams(FOOD_BY_ID.get(x.id), x.amount, x.unit), null, x.unit);
    else {
      const r = recipeOf(x.id);
      for (const [id, amount, unit] of r.items) add(id, (toGrams(FOOD_BY_ID.get(id), amount, unit) * x.amount) / r.servings, x.day ? `${r.name}（${x.day}）` : r.name, unit);
    }
  }
  const all = [...need.values()].map((x) => {
    const name = NAMES[x.id] ?? FOOD_BY_ID.get(x.id).name.replace(/（([^（）]*・)?生）$/, '');
    const section = sectionOf(x.id, name);
    // 食パンは、献立がどれも同じ厚さのときだけ「6枚切り」などを添える
    const cut = x.id === '01026' && x.units.size === 1 && [...x.units][0].includes('枚切り') ? [...x.units][0] : null;
    return { id: x.id, name, section, grams: x.grams, buy: buyOf(x.id, x.grams, section, cut), use: useOf(x.id, x.grams, section, cut), uses: [...x.uses] };
  });
  return SECTIONS.map(([key, name]) => ({ key, name, items: all.filter((x) => x.section === key).sort((a, b) => (a.id < b.id ? -1 : 1)) })).filter((s) => s.items.length);
}
/** チェックしたときの量で足りていれば、買った扱いにする。献立や人数を変えて量が増えたら外れる。 */
export const isBought = (x, bought) => (bought[x.id] ?? 0) >= x.grams - 0.01;

const gramText = (x) => `${roundGrams(x.grams).toLocaleString('ja-JP')}g`;
/** メモアプリなどに貼れる文章。まだチェックしていないものだけを入れる。全部そろっていれば空文字。 */
export function memoText(sections, bought, title) {
  const parts = sections.map((s) => ({ name: s.name, items: s.items.filter((x) => !isBought(x, bought)) })).filter((s) => s.items.length);
  if (!parts.length) return '';
  const line = (x) => (x.buy ? `・${x.name} ${x.buy.text}（${x.use}使う）` : `・${x.name}（${x.use}使う）`);
  return [title, ...parts.map((s) => `■${s.name}\n${s.items.map(line).join('\n')}`)].join('\n\n');
}
