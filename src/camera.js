// カメラの写真の解析。すべて端末の中で行い、写真は送らず、保存もしない。
// 部品（app/vendor/）は大きいので、初めて使うときだけ取りに行く。
import { mergeResults, parseLabel, score } from './label-text.js';

const vendor = (f) => new URL(`../vendor/${f}`, import.meta.url).href;
export const PARTS = { ort: [2, 11246032], vision: [5, 40659901] }; // tools/build_camera.py の出力 [個数, 合計の大きさ]
export const DOWNLOAD = { label: 6, photo: 52 }; // 初回の大きさの目安（MB）
export class CameraError extends Error {}
const offline = () => new CameraError('読み取りに必要なデータを取得できませんでした。通信できる場所で、もう一度お試しください。');

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

/** 写真を読み込み、長い辺を2400px までに縮める。向きは写真の情報に合わせる。 */
export async function loadPhoto(file) {
  let img;
  try { img = await createImageBitmap(file); } catch { throw new CameraError('この写真は開けませんでした。別の写真でお試しください。'); }
  const s = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = canvasOf(img.width * s, img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c;
}

/** まわりの明るさと比べて、文字らしい点（暗い文字なら暗い点、白抜き文字なら明るい点）を1にする。影や包装の色に強い。 */
export function findInk(gray, w, h, light) {
  const W = w + 1, sum = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += gray[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row; }
  const r = Math.max(8, Math.round(Math.max(w, h) / 40)), ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      const d = gray[y * w + x] - mean;
      ink[y * w + x] = light ? d > mean * 0.12 + 8 : d < -(mean * 0.12 + 4);
    }
  }
  return ink;
}

/** つながった点のかたまりのうち、枠線や背景の境目（とても長いもの）とごみ（とても小さいもの）を消す。 */
export function dropLines(ink, w, h) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h), long = Math.max(w, h) * 0.12;
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || seen[i]) continue;
    let n = 0, top = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = i; seen[i] = 1;
    // stack の先頭側に、調べ終えた点も残しておく
    while (n < top) {
      const p = stack[n++], x = p % w, y = (p - x) / w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, q = Y * w + X;
        if (X >= 0 && X < w && Y >= 0 && Y < h && ink[q] && !seen[q]) { seen[q] = 1; stack[top++] = q; }
      }
    }
    if (x1 - x0 > long || y1 - y0 > long || n < 6) for (let k = 0; k < top; k++) ink[stack[k]] = 0;
  }
  return ink;
}

/** 行がいちばんはっきり分かれる角度（度）を探す。 */
export function skewOf(ink, w, h) {
  const pts = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (ink[y * w + x]) pts.push(x, y);
  if (pts.length < 200) return 0;
  let best = 0, bestScore = -1;
  for (let a = -10; a <= 10; a += 0.5) {
    const t = Math.tan((a * Math.PI) / 180), rows = new Float64Array(h * 2);
    for (let i = 0; i < pts.length; i += 2) rows[Math.round((pts[i + 1] - pts[i] * t + h / 2) / 2)]++;
    let s = 0;
    for (const r of rows) s += r * r;
    if (s > bestScore * 1.0001) { bestScore = s; best = a; }
  }
  return best;
}

function prepare(photo, box) {
  const s = Math.min(3, 1800 / Math.max(box.w, box.h));
  const c = canvasOf(box.w * s, box.h * s), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  return c;
}
/** 文字だけを黒く残した画像にする。傾きも直す。 */
function toMono(photo, box, light) {
  let src = prepare(photo, box);
  const inkOf = (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, gray = new Uint8Array(c.width * c.height);
    for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return dropLines(findInk(gray, c.width, c.height, light), c.width, c.height);
  };
  let ink = inkOf(src);
  const skew = skewOf(ink, src.width, src.height);
  if (Math.abs(skew) >= 0.5) {
    const c = canvasOf(src.width, src.height), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#888'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate((-skew * Math.PI) / 180); g.drawImage(src, -c.width / 2, -c.height / 2);
    src = c; ink = inkOf(src);
  }
  const g = src.getContext('2d'), out = g.createImageData(src.width, src.height);
  for (let i = 0; i < ink.length; i++) { out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = ink[i] ? 0 : 255; out.data[i * 4 + 3] = 255; }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.putImageData(out, 0, 0);
  return src;
}

/** 栄養成分表示を読み取る。signal で途中でやめられる。 */
export async function readLabel(photo, box, { onProgress, signal }) {
  let worker, stop;
  const stopped = new Promise((_, ng) => { stop = () => ng(new DOMException('やめました', 'AbortError')); signal.addEventListener('abort', stop); });
  const work = (async () => {
    let lib;
    try { lib = await import('../vendor/tesseract.esm.min.js'); } catch { throw offline(); }
    const { createWorker } = lib.default ?? lib;
    try {
      worker = await createWorker('jpn', 1, {
        workerPath: vendor('worker.min.js'), corePath: vendor('tesseract-core-simd-lstm.js'), langPath: vendor('').replace(/\/$/, ''),
        workerBlobURL: false, gzip: false, cacheMethod: 'none', errorHandler: () => {},
        logger: (m) => { if (m.status === 'recognizing text') onProgress('read', m.progress); },
      });
    } catch (e) { console.warn(e); throw offline(); }
    if (signal.aborted) { worker.terminate(); return null; }
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    // ふつうの文字 → 白抜き文字 → 写真のまま の順に試し、十分に読めたらそこで終える。最後はいちばんよく読めたものを使う
    const results = [];
    for (const way of [false, true, null]) {
      const { data } = await worker.recognize(way === null ? prepare(photo, box) : toMono(photo, box, way));

      const r = parseLabel(data.text);
      results.push(r);
      if (score(r) >= 5 && !r.check.length) break;
    }
    return mergeResults(results);
  })();
  try { return await Promise.race([work, stopped]); } finally { signal.removeEventListener('abort', stop); worker?.terminate(); }
}

/** 料理の写真を判定し、近いものを順に返す。{ refs: ['recipe:…'], food: 料理らしいか } */
export function judgePhoto(photo, { onProgress, signal }) {
  const S = 224, images = [];
  // 中央を切り取ったものと、全体を収めたものの両方で見る
  for (const fit of [Math.min, Math.max]) {
    const side = fit(photo.width, photo.height), c = canvasOf(S, S), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#7a7468'; g.fillRect(0, 0, S, S); g.imageSmoothingQuality = 'high';
    const k = S / side;
    g.drawImage(photo, (S - photo.width * k) / 2, (S - photo.height * k) / 2, photo.width * k, photo.height * k);
    images.push(g.getImageData(0, 0, S, S).data);
  }
  return new Promise((ok, ng) => {
    const w = new Worker(new URL('./photo-worker.js', import.meta.url), { type: 'module' });
    const end = (fn, x) => { w.terminate(); signal.removeEventListener('abort', abort); fn(x); };
    const abort = () => end(ng, new DOMException('やめました', 'AbortError'));
    signal.addEventListener('abort', abort);
    w.onerror = (e) => { console.warn(e.message); end(ng, offline()); };
    w.onmessage = ({ data }) => {
      if (data.progress !== undefined) onProgress('load', data.progress);
      else if (data.error) { console.warn(data.error); end(ng, /download|fetch|load/i.test(data.error) ? offline() : new CameraError('写真を判定できませんでした。ほかのアプリを閉じて、もう一度お試しください。')); }
      else end(ok, pickCandidates(data.scored));
    };
    w.postMessage({ images, parts: PARTS });
  });
}

/** 上位から重ならないように候補を選ぶ。先に代表を並べ、上位3つの仲間を後ろに足す。 */
export function pickCandidates(scored, limit = 8) {
  const hits = scored.filter((x) => x.refs.length);
  // 料理の写真26枚と風景など8枚で比べ、料理は0.10以上、料理以外は0.04以下の差だったので、その間で分ける
  const other = scored.find((x) => !x.refs.length);
  const food = !other || hits[0].s - other.s >= 0.07;
  const refs = [...new Set([...hits.slice(0, limit).map((x) => x.refs[0]), ...hits.slice(0, 3).flatMap((x) => x.refs.slice(1))])];
  return { food, refs };
}
