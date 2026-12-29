/** ひらがな・カタカナ・全角半角・大文字小文字の違いをなくす。 */
export const normalize = (s) =>
  s.normalize('NFKC').toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・()（）「」]/g, '');

export const buildIndex = (entries) =>
  entries.map((entry, order) => ({
    entry, order,
    names: [entry.name, entry.name.replace(/（.*/, '')].map(normalize),
    keys: [entry.name, ...(entry.alias ?? [])].map(normalize),
  }));

/** 名前の完全一致 → 別名の完全一致 → 前方一致 → 部分一致の順。空白区切りはすべてを含むもの。 */
export function search(index, query, limit = 40) {
  const terms = query.split(/[\s\u3000]+/).map(normalize).filter(Boolean);
  if (!terms.length) return [];
  const hits = [];
  for (const x of index) {
    let rank = 0;
    const ok = terms.every((t) => {
      if (x.names.includes(t)) return true;
      let best = 9;
      for (const k of x.keys) {
        const r = k === t ? 0.5 : k.startsWith(t) ? 1 : k.includes(t) ? 2 : 9;
        if (r < best) best = r;
      }
      rank += best;
      return best < 9;
    });
    if (ok) hits.push([rank, x.order, x.entry]);
  }
  return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map((h) => h[2]);
}
