// Mapa do cenário: DeepLab (MobileNetV2) treinado no ADE20K, via TensorFlow.js.
let model;
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = no; document.head.append(s); });
export async function loadScenery() {
  if (model) return model;
  await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@3.21.0/dist/tf.min.js');
  await script('https://cdn.jsdelivr.net/npm/@tensorflow-models/deeplab@0.2.2/dist/deeplab.min.js');
  return model = await window.deeplab.load({ base: 'ade20k', quantizationBytes: 2 });
}
// Para cada classe: fração da tela e centro.
export function regions({ legend, segmentationMap: map, width, height }) {
  const names = new Map(Object.entries(legend).map(([n, c]) => [c.join(), n])), out = {};
  for (let i = 0; i < width * height; i++) {
    const n = names.get(map[i*4] + ',' + map[i*4+1] + ',' + map[i*4+2]); if (!n) continue;
    const r = out[n] ||= { frac: 0, x: 0, y: 0 };
    r.frac++; r.x += i % width; r.y += i / width | 0;
  }
  for (const r of Object.values(out)) { r.x /= r.frac * width; r.y /= r.frac * height; r.frac /= width * height; }
  // Maior mancha contínua de cada classe (duas casas não viram um ponto no vazio entre elas).
  const at = i => map[i*4] + ',' + map[i*4+1] + ',' + map[i*4+2], seen = new Uint8Array(width * height);
  for (let s = 0; s < seen.length; s++) {
    if (seen[s]) continue;
    const key = at(s), queue = [s]; seen[s] = 1; let x = 0, y = 0;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], cx = i % width; x += cx; y += i / width | 0;
      for (const n of [cx && i - 1, cx < width - 1 && i + 1, i - width, i + width])
        if (n !== false && n !== 0 && n > 0 && n < seen.length && !seen[n] && at(n) === key) { seen[n] = 1; queue.push(n); }
    }
    const r = out[names.get(key)], frac = queue.length / seen.length;
    if (r && frac > .01) (r.parts ||= []).push({ frac, x: x / queue.length / width, y: y / queue.length / height });
  }
  // Linha onde o céu termina (média das colunas que começam com céu).
  const sky = legend.sky?.join(); let sum = 0, cols = 0;
  if (sky) for (let x = 0; x < width; x++) {
    let y = 0; while (y < height && map.slice((y*width+x)*4, (y*width+x)*4+3).join() === sky) y++;
    if (y > 0) { sum += y / height; cols++; }
  }
  out.skyline = cols > width * .6 ? sum / cols : null;
  return out;
}
export const segment = async canvas => model ? regions(await model.segment(canvas)) : null;
