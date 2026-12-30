import { AGE_BANDS, BMR_PER_EXTRA_KG, BMR_PER_KG, TARGET_BMI, PAL, TARGETS, UPPER, FAT_RATIO, CARB_RATIO } from '../data/dri.js';
import { NUTRIENTS } from './nutrients.js';
import { courseState, courseTargets } from './course.js';

/** 生年月と対象日から満年齢を出す（日は聞かないので、誕生月の1日に年を取る扱い）。 */
export function ageOn(birthYear, birthMonth, dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return y - birthYear - (m < birthMonth ? 1 : 0);
}

export const bandIndex = (age) => AGE_BANDS.findIndex((b) => age >= b.min && age <= b.max);
export const canChooseHigh = (age) => PAL.high[bandIndex(age)] != null;
export const canMenstruate = (age) => TARGETS.iron.femaleMenstruating[bandIndex(age)] != null;

/**
 * 基礎代謝量。体重1kg当たりの基準値は、体重がとても多い人では大きく出すぎる。
 * 身長がわかるときは、目標とするBMIの上限を超えた分の体重だけ、増え方のゆるい係数で計算する。
 */
export function basalEnergy({ sex, weight, height }, i) {
  const top = height > 0 ? TARGET_BMI[i][1] * (height / 100) ** 2 : Infinity;
  return BMR_PER_KG[sex][i] * Math.min(weight, top) + BMR_PER_EXTRA_KG * Math.max(0, weight - top);
}

/**
 * 1日の必要量を返す。course はコース（height がないと健康管理として扱う）。overrides は手動で直した値で、コースより優先する。
 * energy: {type:'range', target, min, max} / 範囲: {type:'range', min, max}
 * 足りているか: {type:'min', target, upper?} / 食塩: {type:'max', limit}
 */
export function requirements({ age, sex, weight, activity, menstruating, height, course }, overrides = {}) {
  const i = bandIndex(age);
  if (i < 0) throw new Error('18歳以上の方だけが対象です');
  if (!(weight > 0)) throw new Error('体重が正しくありません');
  const pal = PAL[activity][i] ?? PAL.normal[i];
  const auto = courseTargets(courseState({ course, weight, height }, i), { keep: basalEnergy({ sex, weight, height }, i) * pal, protein: TARGETS.protein[sex][i], weight });
  const energy = overrides.energy ?? auto.energy;
  const out = {
    energy: { type: 'range', target: energy, min: energy * 0.9, max: energy * 1.1 },
    fat: { type: 'range', min: (energy * FAT_RATIO[0]) / 9, max: (energy * FAT_RATIO[1]) / 9, ...overrides.fat },
    carb: { type: 'range', min: (energy * CARB_RATIO[0]) / 4, max: (energy * CARB_RATIO[1]) / 4, ...overrides.carb },
  };
  for (const { key, type } of NUTRIENTS) {
    if (out[key]) continue;
    let value = key === 'protein' ? auto.protein : TARGETS[key][sex][i];
    if (key === 'iron' && sex === 'female' && menstruating) value = TARGETS.iron.femaleMenstruating[i] ?? value;
    value = overrides[key] ?? value;
    out[key] = type === 'max' ? { type, limit: value } : { type, target: value, upper: UPPER[key] ?? null };
  }
  return out;
}
