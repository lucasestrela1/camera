const gray = (p, i) => .299 * p[i*4] + .587 * p[i*4+1] + .114 * p[i*4+2];

// Quanto a imagem se deslocou entre dois quadros pequenos (fração do quadro).
export function shift(a, b, w, h) {
  const R = 6; let best = Infinity, zero = 0, bx = 0, by = 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    let e = 0;
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++)
      e += Math.abs(gray(b, (y+dy)*w + x+dx) - gray(a, y*w + x));
    if (!dx && !dy) zero = e;
    if (e < best) { best = e; bx = dx; by = dy; }
  }
  return best < zero * .8 ? { x: bx / w, y: by / h } : { x: 0, y: 0 }; // sem certeza, não mexe
}

// Ponto que mais se destaca pela cor, para cenas sem objeto reconhecido.
export function salient(px, N = 64) {
  const mean = [0, 0, 0], v = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) mean[k] += px[i*4+k] / (N * N);
  let max = 0, avg = 0;
  for (let i = 0; i < N * N; i++) {
    v[i] = Math.hypot(px[i*4] - mean[0], px[i*4+1] - mean[1], px[i*4+2] - mean[2]);
    max = Math.max(max, v[i]); avg += v[i] / (N * N);
  }
  if (max < 60 || max < avg * 2.5) return null;
  let sx = 0, sy = 0, s = 0, n = 0;
  for (let i = 0; i < N * N; i++) if (v[i] > max * .6) { sx += i % N; sy += i / N | 0; s++; }
  const x = sx / s, y = sy / s;
  for (let i = 0; i < N * N; i++) if (v[i] > max * .6 && Math.hypot(i % N - x, (i / N | 0) - y) < N * .2) n++;
  return n / s > .7 ? { x: (x + .5) / N, y: (y + .5) / N } : null; // espalhado não vale
}
