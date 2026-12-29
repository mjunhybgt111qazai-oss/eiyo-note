export const LOW_RATIO = 0.7; // 「不足」と「あと少し」の区切り。このアプリで決めた値
export const LEVEL_LABEL = { low: '不足', near: 'あと少し', ok: '達成', over: '取りすぎ' };

// 足し算の誤差で境目がずれないように、ごく小さな差は等しいとみなす
const eps = (b) => 1e-9 * Math.max(1, Math.abs(b));
export const lt = (a, b) => a < b - eps(b);
export const gt = (a, b) => a > b + eps(b);

export const goalOf = (req) => (req.type === 'min' ? req.target : req.type === 'max' ? req.limit : req.min);

/** 上限量と比べる値。ビタミンAだけはレチノールで判定する。 */
export const upperValue = (key, nv) => (key === 'vitA' ? nv.v.retinol : nv.v[key]);

export function judge(key, req, nv) {
  const value = nv.v[key];
  const missing = nv.m.includes(key);
  let level;
  if (req.type === 'max') {
    level = lt(value, req.limit) ? 'ok' : 'over';
  } else if (req.type === 'range') {
    level = lt(value, req.min * LOW_RATIO) ? 'low' : lt(value, req.min) ? 'near' : gt(value, req.max) ? 'over' : 'ok';
  } else if (req.upper != null && gt(upperValue(key, nv), req.upper)) {
    level = 'over';
  } else {
    level = lt(value, req.target * LOW_RATIO) ? 'low' : lt(value, req.target) ? 'near' : 'ok';
  }
  // データなしを含むと、合計は実際より少なく出る。「不足」や「達成（上限未満）」を断定しない
  const uncertain = missing && level !== 'over' && !(level === 'ok' && req.type === 'min');
  const label = uncertain && level === 'low' ? '不足かも' : LEVEL_LABEL[level];
  return { level, label, missing, uncertain, ratio: value / goalOf(req) };
}
