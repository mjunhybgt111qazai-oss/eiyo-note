import { AGE_BANDS, BMR_PER_KG, PAL, TARGETS, UPPER, FAT_RATIO, CARB_RATIO } from '../data/dri.js';
import { NUTRIENTS } from './nutrients.js';

/** 生年月と対象日から満年齢を出す（日は聞かないので、誕生月の1日に年を取る扱い）。 */
export function ageOn(birthYear, birthMonth, dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return y - birthYear - (m < birthMonth ? 1 : 0);
}

export const bandIndex = (age) => AGE_BANDS.findIndex((b) => age >= b.min && age <= b.max);
export const canChooseHigh = (age) => PAL.high[bandIndex(age)] != null;
export const canMenstruate = (age) => TARGETS.iron.femaleMenstruating[bandIndex(age)] != null;

/**
 * 1日の必要量を返す。overrides は手動で直した値。
 * energy: {type:'range', target, min, max} / 範囲: {type:'range', min, max}
 * 足りているか: {type:'min', target, upper?} / 食塩: {type:'max', limit}
 */
export function requirements({ age, sex, weight, activity, menstruating }, overrides = {}) {
  const i = bandIndex(age);
  if (i < 0) throw new Error('18歳以上の方だけが対象です');
  if (!(weight > 0)) throw new Error('体重が正しくありません');
  const pal = PAL[activity][i] ?? PAL.normal[i];
  const auto = BMR_PER_KG[sex][i] * weight * pal;
  const energy = overrides.energy ?? auto;
  const out = {
    energy: { type: 'range', target: energy, min: energy * 0.9, max: energy * 1.1 },
    fat: { type: 'range', min: (energy * FAT_RATIO[0]) / 9, max: (energy * FAT_RATIO[1]) / 9, ...overrides.fat },
    carb: { type: 'range', min: (energy * CARB_RATIO[0]) / 4, max: (energy * CARB_RATIO[1]) / 4, ...overrides.carb },
  };
  for (const { key, type } of NUTRIENTS) {
    if (out[key]) continue;
    let value = TARGETS[key][sex][i];
    if (key === 'iron' && sex === 'female' && menstruating) value = TARGETS.iron.femaleMenstruating[i] ?? value;
    value = overrides[key] ?? value;
    out[key] = type === 'max' ? { type, limit: value } : { type, target: value, upper: UPPER[key] ?? null };
  }
  return out;
}
