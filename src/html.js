// 差し込む値を必ずエスケープするテンプレート。利用者の入力や読み込んだファイルの文字列を安全に表示する。
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const put = (x) => {
  if (x === null || x === undefined || x === false) return '';
  if (x instanceof Raw) return x.s;
  if (Array.isArray(x)) return x.map(put).join('');
  return String(x).replace(/[&<>"']/g, (c) => ESC[c]);
};
export const html = (parts, ...xs) => new Raw(parts.reduce((a, p, i) => a + p + (i < xs.length ? put(xs[i]) : ''), ''));
