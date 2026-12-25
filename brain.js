// Decide UMA composição a partir de vários quadros. Sem certeza, não inventa.
const NAMES = { person:'pessoa', dog:'cachorro', cat:'gato', bird:'pássaro', horse:'cavalo', car:'carro', motorcycle:'moto', bicycle:'bicicleta', boat:'barco', cup:'xícara', bottle:'garrafa', chair:'cadeira', couch:'sofá', 'potted plant':'planta', vase:'vaso', 'cell phone':'celular', laptop:'notebook', tv:'tela', keyboard:'teclado', book:'livro', clock:'relógio', pizza:'pizza', cake:'bolo' };
const third = v => v < .42 ? 1/3 : v > .58 ? 2/3 : .5;
const mid = a => a.sort((x, y) => x - y)[a.length >> 1];

function subject(frames) {
  const groups = [];
  for (const dets of frames) {
    const people = dets.filter(d => d.label === 'person' && d.w * d.h > .02);
    let list = dets.filter(d => NAMES[d.label] && d.w * d.h > .015);
    if (people.length > 1) {
      const x = Math.min(...people.map(d => d.x)), y = Math.min(...people.map(d => d.y));
      list = [...list.filter(d => d.label !== 'person'), { label: 'group', x, y, score: Math.max(...people.map(d => d.score)),
        w: Math.max(...people.map(d => d.x + d.w)) - x, h: Math.max(...people.map(d => d.y + d.h)) - y }];
    }
    for (const d of list) {
      const g = groups.find(g => g[0].label === d.label && Math.hypot(g[0].x + g[0].w/2 - d.x - d.w/2, g[0].y + g[0].h/2 - d.y - d.h/2) < .2);
      g ? g.push(d) : groups.push([d]);
    }
  }
  let best = null, top = 0;
  for (const g of groups) {
    const d = {}; for (const k of ['x', 'y', 'w', 'h', 'score']) d[k] = mid(g.map(e => e[k]));
    // Só vale o que apareceu na maioria dos quadros, com boa confiança.
    if (g.length < frames.length * .6 || d.score < .5) continue;
    const s = d.score * Math.sqrt(d.w * d.h) * (1 - Math.hypot(d.x + d.w/2 - .5, d.y + d.h/2 - .5)) * (/person|group/.test(g[0].label) ? 1.8 : 1);
    if (s > top) { top = s; best = { ...d, label: g[0].label }; }
  }
  return best;
}

// Pôr do sol: centro dos pixels alaranjados. Horizonte: linha horizontal que cruza o quadro.
function scenery(px, N = 64) {
  let x = 0, y = 0, n = 0, row = null, best = 0;
  for (let i = 0; i < N * N * .75; i++) {
    const r = px[i*4], g = px[i*4+1], b = px[i*4+2];
    if (r > 150 && r > g * 1.25 && g > b * 1.05) { x += i % N; y += i / N | 0; n++; }
  }
  if (n > N * N * .06) return { name: 'pôr do sol', from: { x: x / n / N, y: y / n / N }, to: { x: .5, y: .4 } };
  const lum = i => .299 * px[i*4] + .587 * px[i*4+1] + .114 * px[i*4+2];
  for (let r = 12; r < N - 12; r++) {
    let hits = 0, sum = 0;
    for (let c = 0; c < N; c++) { const d = Math.abs(lum((r+1)*N+c) - lum((r-1)*N+c)); if (d > 25) hits++; sum += d; }
    if (hits > N * .75 && sum > best) { best = sum; row = r / N; }
  }
  return row == null ? null : { name: 'horizonte', from: { x: .5, y: row }, to: { x: .5, y: row < .5 ? 1/3 : 2/3 } };
}

export function decide(frames, px, place) {
  const s = subject(frames);
  if (!s) { const c = scenery(px); return c && { ...c, name: place || c.name }; }
  const person = /person|group/.test(s.label), area = s.w * s.h;
  const from = { x: s.x + s.w/2, y: person ? s.y + Math.min(s.h * .18, .12) : s.y + s.h/2 };
  const center = s.label === 'group' || area > .2;
  return { name: s.label === 'group' ? 'grupo' : NAMES[s.label], area, from,
    to: { x: center ? .5 : third(from.x), y: person ? .34 : area > .12 ? .5 : third(from.y) } };
}
