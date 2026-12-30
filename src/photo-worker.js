// 料理の写真の判定。画面を止めないように別のスレッドで動かす。写真はこの端末の外に出さない。
import * as ort from '../vendor/ort.wasm.min.mjs';
import { DIM, REFS, SCALE, VECS } from '../data/photo-labels.js';

const at = (f) => new URL(`../vendor/${f}`, import.meta.url).href;
const SIZE = 224, MEAN = [0.48145466, 0.4578275, 0.40821073], STD = [0.26862954, 0.26130258, 0.27577711];

/** 分けて置いたファイルをつなげて読む。大きさが違えば、途中で切れたものとして断る。 */
async function join(name, count, total, onBytes) {
  const out = new Uint8Array(total);
  let pos = 0;
  for (let i = 0; i < count; i++) {
    const r = await fetch(at(`${name}-${i}.bin`));
    if (!r.ok) throw new Error('download');
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (pos + value.length > total) throw new Error('download');
      out.set(value, pos); pos += value.length; onBytes(value.length);
    }
  }
  if (pos !== total) throw new Error('download');
  return out;
}

self.onmessage = async ({ data: { images, parts } }) => {
  try {
    const all = parts.ort[1] + parts.vision[1];
    let got = 0;
    const onBytes = (n) => { got += n; postMessage({ progress: got / all }); };
    const wasm = await join('ort', ...parts.ort, onBytes);
    const model = await join('vision', ...parts.vision, onBytes);
    postMessage({ progress: 1 });
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { mjs: at('ort-wasm-simd-threaded.mjs') };
    ort.env.wasm.wasmBinary = wasm.buffer;
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    const mean = new Float32Array(DIM);
    for (const rgba of images) {
      const x = new Float32Array(3 * SIZE * SIZE);
      for (let i = 0; i < SIZE * SIZE; i++) for (let c = 0; c < 3; c++) x[c * SIZE * SIZE + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
      const v = (await session.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]) })).image_embeds.data;
      const len = Math.hypot(...v);
      for (let i = 0; i < DIM; i++) mean[i] += v[i] / len / images.length;
    }
    const q = Int8Array.from(atob(VECS), (c) => c.charCodeAt(0));
    const scored = REFS.map((refs, r) => {
      let s = 0;
      for (let i = 0; i < DIM; i++) s += q[r * DIM + i] * SCALE * mean[i];
      return { refs, s };
    }).sort((a, b) => b.s - a.s);
    postMessage({ scored });
  } catch (e) { postMessage({ error: String(e?.message ?? e) }); }
};
