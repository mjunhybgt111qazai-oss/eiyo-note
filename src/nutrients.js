// 13項目の定義。type: range=範囲 / min=足りているか / max=取りすぎていないか
export const NUTRIENTS = [
  { key: 'energy', label: 'カロリー', unit: 'kcal', digits: 0, type: 'range' },
  { key: 'protein', label: 'たんぱく質', unit: 'g', digits: 1, type: 'min' },
  { key: 'fat', label: '脂質', unit: 'g', digits: 1, type: 'range' },
  { key: 'carb', label: '炭水化物', unit: 'g', digits: 1, type: 'range' },
  { key: 'fiber', label: '食物繊維', unit: 'g', digits: 1, type: 'min' },
  { key: 'salt', label: '食塩相当量', unit: 'g', digits: 1, type: 'max' },
  { key: 'calcium', label: 'カルシウム', unit: 'mg', digits: 1, type: 'min' },
  { key: 'iron', label: '鉄', unit: 'mg', digits: 1, type: 'min' },
  { key: 'vitA', label: 'ビタミンA', unit: 'µg', digits: 1, type: 'min' },
  { key: 'vitB1', label: 'ビタミンB1', unit: 'mg', digits: 2, type: 'min' },
  { key: 'vitB2', label: 'ビタミンB2', unit: 'mg', digits: 2, type: 'min' },
  { key: 'vitC', label: 'ビタミンC', unit: 'mg', digits: 1, type: 'min' },
  { key: 'vitD', label: 'ビタミンD', unit: 'µg', digits: 1, type: 'min' },
];
export const KEYS = NUTRIENTS.map((n) => n.key);
export const NUTRIENT = Object.fromEntries(NUTRIENTS.map((n) => [n.key, n]));
// retinol はビタミンAの上限判定だけに使う内部項目
export const FOOD_KEYS = [...KEYS, 'retinol'];

/** 丸めるのは表示のときだけ。 */
export function fmt(key, value) {
  const { digits } = NUTRIENT[key];
  // 1.005 のような2進小数の誤差で切り捨てられないよう、ごくわずかに補正する
  const fixed = (value + Math.sign(value) * 1e-9).toFixed(digits);
  return Number(fixed).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
