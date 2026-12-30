// コース（健康管理・ダイエット・筋トレ）ごとに、カロリーとたんぱく質の目標を変える。ほかの栄養素はどのコースも同じ。
import { TARGET_BMI } from '../data/dri.js';

export const COURSES = {
  health: { name: '健康管理', lead: 'いまの体重を保ちながら、バランスよく食べる' },
  diet: { name: 'ダイエット', lead: 'カロリーをひかえめにして、筋肉のもとになるたんぱく質はしっかりとる' },
  muscle: { name: '筋トレ', lead: 'カロリーを少し増やして、たんぱく質を多めにとる' },
};
// 次の割合と下限は、このアプリで決めた値
export const DIET_CUT = 0.15; // 体重を保つカロリーから減らす割合（最大）
export const DIET_FLOOR = 1200; // ダイエットの目標をこれより下げない（kcal）
export const MUSCLE_ADD = 0.1; // 体重を保つカロリーに足す割合
// 1.6g/kg: 報告書 p.93「1.6 g/kg体重/日以上摂取しても除脂肪量の増大への効果は得られない可能性が高い」
const PROTEIN_PER_KG = { diet: 1.2, muscle: 1.6 };
const PROTEIN_MAX_RATIO = 0.2; // たんぱく質の目標量の上限（%エネルギー）報告書 p.95

export const bmiOf = (weight, height) => weight / (height / 100) ** 2;

/**
 * 実際に使うコースと、体格からの判断を返す。
 * band: 年齢区分の番号 / reason: 選んだコースを使えない理由（'height' = 身長が未入力, 'thin' = これ以上やせないほうがよい）
 */
export function courseState({ course = 'health', weight, height }, band) {
  if (!COURSES[course] || course === 'health') return { course: 'health', reason: null };
  if (!(height > 0)) return { course: 'health', reason: 'height' };
  const [low, high] = TARGET_BMI[band];
  const bmi = bmiOf(weight, height);
  if (course === 'diet' && bmi <= low) return { course: 'health', reason: 'thin', bmi, low, high };
  return { course, reason: null, bmi, low, high };
}

/** コースの目標。keep: いまの体重を保つカロリー / protein: 食事摂取基準の推奨量 */
export function courseTargets({ course, bmi, low, high }, { keep, protein, weight }) {
  if (course === 'health') return { energy: keep, protein };
  let energy;
  if (course === 'diet') {
    // 目標とするBMIの下限の体重を保てるカロリーより減らさない。下限に近い人ほど、減らす量が小さくなる
    energy = Math.min(keep, Math.max(keep * (1 - DIET_CUT), (keep * low) / bmi, DIET_FLOOR));
  } else energy = bmi > high ? keep : keep * (1 + MUSCLE_ADD); // 目標とする範囲より重い人は、カロリーを増やさない
  // 体重が多い人のたんぱく質が増えすぎないよう、目標とするBMIの上限の体重で計算する
  const w = weight * Math.min(1, high / bmi);
  return { energy, protein: Math.max(protein, Math.min(w * PROTEIN_PER_KG[course], (energy * PROTEIN_MAX_RATIO) / 4)) };
}
