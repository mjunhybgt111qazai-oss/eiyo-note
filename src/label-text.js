// 栄養成分表示の文字（読み取り結果）から、13項目の数字を取り出す。読み取りは間違うことがあるので、怪しい項目は check に入れる。
const NAMES = [
  ['energy', /エネルギ.?|熱量|[カヵ]ロリ[ー一\-]?/],
  ['protein', /[たタ][んン].{0,3}[くク]質?|[んン][ぱばパバ][くク]質|蛋白質?/],
  ['', /飽和脂肪酸|n-?[36]系脂肪酸|コレステロ.?ル|糖質|糖類|カリウム|マグネシウム|リン|亜鉛|葉酸|ナイアシン|パントテン酸|ビタミン(?:E|K|B6|B12)|ポリフェノ.?ル|カフェイン|原材料|内容量|賞味|保存|製造|販売/],
  ['fat', /脂質|脂賃/],
  ['carb', /炭?水化物|炭水化/],
  ['fiber', /食?物繊維|食物繊/],
  ['salt', /食?塩相当量?|食塩/],
  ['sodium', /ナトリウム/],
  ['calcium', /カルシウム/],
  ['iron', /鉄/],
  ['vitA', /ビタミンA/], ['vitB1', /ビタミンB[1lI](?!2)/], ['vitB2', /ビタミンB2/], ['vitC', /ビタミンC/], ['vitD', /ビタミンD/],
];
const UNIT = { protein: 'g', fat: 'g', carb: 'g', fiber: 'g', salt: 'g', sodium: 'mg', calcium: 'mg', iron: 'mg', vitA: 'μg', vitB1: 'mg', vitB2: 'mg', vitC: 'mg', vitD: 'μg' };
const SIZE = { g: 1, mg: 1e-3, 'μg': 1e-6 };
// これより大きい値は、1食分としてありえないので読み取りミスとみなす
const MAX = { energy: 5000, protein: 200, fat: 200, carb: 500, fiber: 100, salt: 50, calcium: 5000, iron: 100, vitA: 5000, vitB1: 100, vitB2: 100, vitC: 5000, vitD: 200 };
const round = (x) => Number(x.toFixed(3));

export const tidy = (s) => s.normalize('NFKC').replace(/µ/g, 'μ')
  .replace(/[ \t\u3000]+/g, '').replace(/(\d)[,、](?=\d{3}(?!\d))/g, '$1').replace(/(\d)[,、。・·:](?=\d)/g, '$1.')
  .replace(/(\d)[oOQ]/g, '$10').replace(/[oOQ](?=\.\d)/g, '0');

function amounts(part) {
  return [...part.matchAll(/(\d+(?:\.\d+)?)(k[co]a[l1i|]|kj|mg|mq|μg|ug|g|q)?/gi)].map((m) => {
    const u = (m[2] ?? '').toLowerCase().replace('q', 'g').replace('ug', 'μg');
    return { raw: m[1], v: Number(m[1]), unit: /^k[co]a/.test(u) ? 'kcal' : u, at: m.index };
  });
}

function basisOf(text) {
  const m = text.match(/([^\n。]{0,30}?)(?:あたり|当[ただ]?り)/);
  if (!m) return null;
  const line = m[1].replace(/^.*(?:表示|成分|推定値)[^\d1-9一]*/, '').replace(/^[^\d一]+(?=\d)/, '');
  const part = [...line.matchAll(/[\d一]+(?:食|個|袋|枚|本|杯|パック|包|切|粒|箱|缶|カップ|人前|膳)/g)].at(-1);
  const s = part ? line.slice(part.index) : line; // 前の行の数字が混ざらないように
  const g = s.match(/(\d+(?:\.\d+)?)(g|ml)/i);
  return { text: `${s}あたり`, grams: g ? Number(g[1]) : null, portion: /食|個|袋|枚|本|杯|パック|包|切|粒|箱|缶|カップ|人前|膳/.test(s) };
}

const kcalOf = (v) => 4 * v.protein + 9 * v.fat + 4 * v.carb;
const near = (a, b, rate) => Math.abs(a - b) <= Math.max(8, b * rate);

export function parseLabel(raw) {
  const text = tidy(raw);
  const hits = NAMES.flatMap(([key, re]) => [...text.matchAll(new RegExp(re, 'g'))].map((m) => ({ key, at: m.index, end: m.index + m[0].length })))
    .sort((a, b) => a.at - b.at || b.end - a.end).filter((h, i, all) => !all.some((x, j) => j < i && x.end > h.at));
  const values = {}, check = new Set(), options = {}, raws = {};
  let sodium = null;
  hits.forEach((h, i) => {
    if (!h.key || values[h.key] !== undefined) return;
    const found = amounts(text.slice(h.end, Math.min(hits[i + 1]?.at ?? text.length, h.end + 40)));
    if (!found.length) return;
    if (h.key === 'energy') {
      const n = found.find((x) => x.unit === 'kcal') ?? found.find((x) => x.unit !== 'kj');
      if (!n) return;
      values.energy = n.v;
      if (n.unit !== 'kcal') check.add('energy');
      return;
    }
    const n = found[0], want = UNIT[h.key];
    const v = SIZE[n.unit] ? round((n.v * SIZE[n.unit]) / SIZE[want]) : n.v;
    if (h.key === 'sodium') { sodium = v; return; }
    // 単位がなく「3.29」のように9で終わるときは、「3.2g」の読み違いとみなす
    const value = !n.unit && want === 'g' && /\.\d9$/.test(n.raw) ? Number(n.raw.slice(0, -1)) : v;
    values[h.key] = value;
    if (want === 'g') raws[h.key] = n.raw;
    // 「g」を「9」と読んだり、小数点が消えたりすることがある。別の読み方も覚えておく
    const others = [];
    if (!n.unit) {
      check.add(h.key);
      if (/\d9$/.test(n.raw)) others.push(Number(n.raw.slice(0, -1)));
      if (/^\d+9$/.test(n.raw) && n.raw.length > 2) others.push(Number(n.raw.slice(0, -1)) / 10);
    }
    if (/^\d{2,}$/.test(n.raw)) others.push(n.v / 10);
    options[h.key] = [...new Set([value, v, ...others])];
  });
  if (values.salt === undefined && sodium !== null) { values.salt = round((sodium * 2.54) / 1000); check.add('salt'); }
  // ほかの項目に小数点があるのに、2けた以上の整数になっているもの（1.0 を 10 と読んだなど）と、多すぎる食塩は確認してもらう
  const dotted = Object.values(raws).some((r) => r.includes('.'));
  for (const [k, r] of Object.entries(raws)) if (dotted && /^\d{2,}$/.test(r)) check.add(k);
  if (values.salt >= 8) check.add('salt');
  for (const k of Object.keys(values)) if (values[k] > MAX[k]) { delete values[k]; check.add(k); }

  // カロリーは たんぱく質×4＋脂質×9＋炭水化物×4 にほぼ一致する。合わないときは別の読み方を試し、直した項目も確認してもらう
  const main = ['protein', 'fat', 'carb'];
  if (['energy', ...main].every((k) => values[k] !== undefined) && !near(kcalOf(values), values.energy, 0.2)) {
    const fits = [];
    for (const protein of options.protein) for (const fat of options.fat) for (const carb of options.carb) {
      const v = { protein, fat, carb };
      if (near(kcalOf(v), values.energy, 0.08)) fits.push({ v, n: main.filter((k) => v[k] !== values[k]).length });
    }
    const least = Math.min(...fits.map((f) => f.n));
    const best = fits.filter((f) => f.n === least);
    if (best.length === 1) {
      main.forEach((k) => { if (best[0].v[k] !== values[k]) { values[k] = best[0].v[k]; check.add(k); } });
    } else ['energy', ...main].forEach((k) => check.add(k));
  }
  return { values, check: [...check], basis: basisOf(text) };
}

export const score = (r) => Object.keys(r.values).length - r.check.length * 0.6;
/** 何度か読んだ結果をまとめる。いちばんよく読めたものに、足りない項目だけをほかから足す（足した項目は確認してもらう）。 */
export function mergeResults(list) {
  const [best, ...rest] = [...list].sort((a, b) => score(b) - score(a));
  const values = { ...best.values }, check = new Set(best.check);
  for (const r of rest) for (const [k, v] of Object.entries(r.values)) if (values[k] === undefined) { values[k] = v; check.add(k); }
  return { values, check: [...check], basis: best.basis ?? rest.find((r) => r.basis)?.basis ?? null };
}
