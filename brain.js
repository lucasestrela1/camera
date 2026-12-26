// Decide UMA composição a partir de vários quadros. Sem certeza, não inventa.
// Só o que rende foto bonita: pessoas, veículos e animais.
const NAMES = { person:'pessoa', bicycle:'bicicleta', car:'carro', motorcycle:'moto', airplane:'avião', bus:'ônibus', train:'trem', truck:'caminhão', boat:'barco', bird:'pássaro', cat:'gato', dog:'cachorro', horse:'cavalo', sheep:'ovelha', cow:'vaca', elephant:'elefante', bear:'urso', zebra:'zebra', giraffe:'girafa' };
const VEHICLE = /^(car|bus|truck|motorcycle|bicycle|train|airplane|boat)$/;
const third = v => v < .42 ? 1/3 : v > .58 ? 2/3 : .5;
const mid = a => a.sort((x, y) => x - y)[a.length >> 1];

function subject(frames) {
  const groups = [];
  for (const dets of frames) {
    const people = dets.filter(d => d.label === 'person' && d.w * d.h > .02);
    let list = dets.filter(d => NAMES[d.label] && d.w * d.h > .006);
    if (people.length > 1) {
      const x = Math.min(...people.map(d => d.x)), y = Math.min(...people.map(d => d.y));
      list = [...list.filter(d => d.label !== 'person'), { label: 'group', x, y, score: Math.max(...people.map(d => d.score)),
        w: Math.max(...people.map(d => d.x + d.w)) - x, h: Math.max(...people.map(d => d.y + d.h)) - y }];
    }
    for (const d of list) {
      const g = groups.find(g => (g[0].label === 'group') === (d.label === 'group') && Math.hypot(g[0].x + g[0].w/2 - d.x - d.w/2, g[0].y + g[0].h/2 - d.y - d.h/2) < .2);
      g ? g.push(d) : groups.push([d]);
    }
  }
  let best = null, top = 0;
  for (const g of groups) {
    const d = {}; for (const k of ['x', 'y', 'w', 'h', 'score']) d[k] = mid(g.map(e => e[k]));
    // Só vale o que apareceu na maioria dos quadros, com boa confiança.
    if (g.length < frames.length * .5 || d.score < .4) continue;
    const labels = g.map(e => e.label), label = labels.sort((a, b) => labels.filter(l => l === b).length - labels.filter(l => l === a).length)[0];
    const s = d.score * Math.sqrt(d.w * d.h) * (1 - Math.hypot(d.x + d.w/2 - .5, d.y + d.h/2 - .5)) * (/person|group/.test(label) ? 1.8 : 1);
    if (s > top) { top = s; best = { ...d, label }; }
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
  const lum = i => .299 * px[i*4] + .587 * px[i*4+1] + .114 * px[i*4+2];
  for (let r = 12; r < N - 12; r++) for (let slope = -6; slope <= 6; slope += 2) {
    let hits = 0, sum = 0;
    for (let c = 0; c < N; c++) {
      const y = r + Math.round(slope * (c / N - .5)), d = Math.abs(lum((y+1)*N+c) - lum((y-1)*N+c));
      if (d > 25) hits++; sum += d;
    }
    if (hits > N * .7 && sum > best) { best = sum; row = r / N; }
  }
  // Cor alaranjada só é pôr do sol se também houver horizonte abaixo dela (parede e madeira não contam).
  if (row != null && n > N * N * .06 && y / n / N < row) return { name: 'pôr do sol', from: { x: x / n / N, y: y / n / N }, to: { x: .5, y: .4 } };
  return row == null ? null : { name: 'horizonte', from: { x: .5, y: row }, to: { x: .5, y: row < .5 ? 1/3 : 2/3 } };
}

import { salient } from './tracker.js';

// Elementos que merecem destaque: nome e peso de importância.
const FOCAL = { waterfall:['cachoeira',3], fountain:['fonte',2.4], sculpture:['escultura',2.4], boat:['barco',2.2], ship:['navio',2.2], airplane:['avião',2.2], bridge:['ponte',2.2], tower:['torre',2], house:['casa',1.6], skyscraper:['arranha-céu',1.5], palm:['palmeira',1.4], building:['prédio',1.2], flower:['flores',1.2], rock:['rochas',1] };

// FILTRO DE COERÊNCIA: o que é pequeno e não combina com a cena é descartado; o que é grande e claro fica.
const WATER = ['sea', 'water', 'lake', 'river'];
const total = (m, keys) => keys.reduce((n, k) => n + (m[k]?.frac || 0), 0);
export function context(m, place) {
  if (total(m, ['wall', 'floor', 'ceiling', 'door', 'cabinet', 'wardrobe', 'curtain', 'bed']) > .45) return 'interno';
  const water = total(m, WATER);
  const ctx = water > .08 && water + total(m, ['sand']) / 2 > .2 ? 'agua'
    : total(m, ['building', 'skyscraper']) > .2 ? 'cidade'
    : total(m, ['road']) > .2 ? 'estrada'
    : total(m, ['tree', 'grass', 'field', 'mountain', 'plant', 'palm']) > .35 ? 'natureza' : 'duvida';
  // O classificador diz que há água, mas o mapa vê estrada ou cidade: não arriscar.
  return /praia|mar|lago|costa/.test(place || '') && (ctx === 'estrada' || ctx === 'cidade') ? 'duvida' : ctx;
}
// Tamanho mínimo que uma classe suspeita precisa ter em cada contexto.
const water = n => Object.fromEntries(WATER.map(k => [k, n]));
const NEEDS = {
  agua: { road: .2, sidewalk: .2, building: .12, skyscraper: .15, house: .08, tower: .05 },
  estrada: { ...water(.15) },
  cidade: { ...water(.12), mountain: .08 },
  natureza: { building: .12, skyscraper: .15, house: .06, road: .12 },
  interno: { sky: .25, road: .25, mountain: .25, building: .25, tree: .25, ...water(.25) },
  duvida: { road: .3, skyscraper: .12, building: .1 }
};
export function coherent(m, ctx) {
  const out = { ...m, ctx };
  for (const [k, min] of Object.entries(NEEDS[ctx])) if (out[k] && out[k].frac < min) delete out[k];
  // Sem céu confiável dentro de casa, não há horizonte.
  if (ctx === 'interno' && !out.sky) out.skyline = null;
  return out;
}

// Cada região disputa por importância, tamanho e proximidade do centro (não vence só a maior).
function focal(r) {
  let best = null, top = 0;
  for (const [k, [name, weight]] of Object.entries(FOCAL)) for (const e of r[k]?.parts || (r[k] ? [r[k]] : [])) {
    if (e.frac < (/building|skyscraper/.test(k) ? .06 : .015) || e.frac > .5) continue;
    const beach = r.ctx === 'agua' && /palm|boat|ship/.test(k) ? 1.8 : 1;
    const s = beach * weight * Math.sqrt(Math.min(e.frac, .2)) * (1 - Math.hypot(e.x - .5, e.y - .5));
    if (s > top) { top = s; best = { name, e }; }
  }
  if (!best) return null;
  const { name, e } = best;
  return { name, frac: e.frac, from: { x: e.x, y: e.y }, to: { x: e.frac > .2 ? .5 : third(e.x), y: third(e.y) } };
}

// Duas linhas diagonais que se encontram (estrada, ponte, rio): o ponto de encontro conduz o olhar.
export function leading(px, N = 64) {
  const lum = i => .299 * px[i*4] + .587 * px[i*4+1] + .114 * px[i*4+2], votes = new Map();
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y*N+x, gx = lum(i+1) - lum(i-1), gy = lum(i+N) - lum(i-N);
    if (Math.hypot(gx, gy) < 50) continue;
    const t = (Math.round(Math.atan2(gy, gx) * 36 / Math.PI) + 36) % 36, deg = t * 5;
    if (!((deg >= 20 && deg <= 70) || (deg >= 110 && deg <= 160))) continue;
    const rho = x * Math.cos(deg * Math.PI / 180) + y * Math.sin(deg * Math.PI / 180), key = t + ',' + Math.round(rho / 3);
    votes.set(key, (votes.get(key) || 0) + 1);
  }
  const best = [null, null];
  for (const [key, n] of votes) {
    const [t, rho] = key.split(',').map(Number), side = t * 5 < 90 ? 0 : 1;
    if (n >= 16 && !(best[side]?.n >= n)) best[side] = { n, a: t * 5 * Math.PI / 180, r: rho * 3 };
  }
  const [p, q] = best;
  if (!p || !q) return null;
  const d = Math.sin(q.a - p.a), x = (p.r * Math.sin(q.a) - q.r * Math.sin(p.a)) / d / N, y = (q.r * Math.cos(p.a) - p.r * Math.cos(q.a)) / d / N;
  return x > .2 && x < .8 && y > .2 && y < .8 ? { name: 'linhas', from: { x, y }, to: { x: third(x), y: third(y) } } : null;
}

function sceneName(r) {
  const f = (...n) => n.reduce((s, k) => s + (r[k]?.frac || 0), 0);
  if (f('sea') > .08) return f('sand') > .08 ? 'praia' : 'mar';
  for (const [k, n, min] of [['waterfall','cachoeira',.03], ['lake','lago',.08], ['river','rio',.08], ['mountain','montanhas',.1], ['hill','colinas',.12]]) if (f(k) > min) return n;
  if (f('building', 'skyscraper', 'house') > .25) return 'cidade';
  if (f('tree', 'palm') > .35) return f('sky') < .15 ? 'floresta' : 'árvores';
  for (const [k, n, min] of [['road','estrada',.15], ['sand','areia',.3], ['field','campo',.2], ['grass','campo',.25], ['water','água',.15], ['sky','céu',.6]]) if (f(k) > min) return n;
  return null;
}

export function landscape(r, px) {
  const main = focal(r) || (px && leading(px));
  // Na dúvida, elemento pequeno não ganha nome específico.
  if (main) return r.ctx === 'duvida' && (main.frac ?? 0) < .1 ? { ...main, name: 'paisagem' } : main;
  const name = r.ctx === 'duvida' ? 'paisagem' : sceneName(r), h = r.skyline;
  if (!name || h == null || h < .08 || h > .92) return null;
  return { name, from: { x: .5, y: h }, to: { x: .5, y: h < .5 ? 1/3 : 2/3 } };
}

// Reflexo: o que está acima da linha se repete espelhado na água abaixo dela.
function reflection(px, map) {
  if (['water', 'lake', 'river', 'sea'].reduce((s, k) => s + (map[k]?.frac || 0), 0) < .15) return null;
  const lum = (x, y) => .299 * px[(y*64+x)*4] + .587 * px[(y*64+x)*4+1] + .114 * px[(y*64+x)*4+2];
  let best = 16, row = null;
  for (let h = 20; h <= 44; h++) {
    let diff = 0, sum = 0, sq = 0, n = 0;
    for (let k = 2; k <= 16; k++) for (let x = 0; x < 64; x++) {
      const a = lum(x, h - k); diff += Math.abs(a - lum(x, h + k)); sum += a; sq += a * a; n++;
    }
    if (sq / n - (sum / n) ** 2 > 300 && diff / n < best) { best = diff / n; row = h / 64; }
  }
  return row == null ? null : { name: 'reflexo', from: { x: .5, y: row }, to: { x: .5, y: .5 } };
}

// Composição pelo cenário. 'last' libera o último recurso (ponto de cor), só quando não há assunto.
function fromScenery(px, place, map, last) {
    // Dentro de casa (parede, piso, armário), linhas retas não são horizonte: melhor perguntar.
    const indoor = ['wall', 'floor', 'ceiling', 'door', 'cabinet', 'wardrobe', 'curtain', 'bed'].reduce((n, k) => n + (map?.[k]?.frac || 0), 0);
    if (indoor > .45) return null;
    const c = scenery(px);
    if (c?.name === 'pôr do sol') return c;
    const l = map && (reflection(px, map) || landscape(map, px));
    if (l) return l;
    const lines = !map && leading(px); // sem o mapa, as linhas ainda valem
    if (lines) return lines;
    if (c) return { ...c, name: place || c.name };
    const p = last && salient(px); // algo que se destaca pela cor, antes de pedir o toque
    return last && p && { name: 'destaque', from: p, to: { x: third(p.x), y: third(p.y) } };
}

export function decide(frames, px, place, map) {
  if (map) {
    const ctx = context(map, place);
    map = coherent(map, ctx);
    if (ctx === 'duvida') place = 'paisagem';
  }
  const s = subject(frames);
  // Um assunto minúsculo não vence uma paisagem com horizonte.
  if (!s || s.w * s.h < .03) {
    const wide = fromScenery(px, place, map, !s);
    if (wide || !s) return wide;
  }
  const person = /person|group/.test(s.label), area = s.w * s.h;
  const from = { x: s.x + s.w/2, y: person ? s.y + Math.min(s.h * .18, .12) : s.y + s.h/2 };
  const center = s.label === 'group' || area > .2;
  const kind = VEHICLE.test(s.label) ? 'veículo' : person ? 'pessoa' : 'animal';
  // Carro e outros veículos: um pouco abaixo do meio; de lado (caixa larga) ficam centralizados.
  if (kind === 'veículo') {
    var box = { x: s.x, y: s.y, w: s.w, h: s.h };
    const left = s.x < .02, right = s.x + s.w > .98, big = s.w > .85 || (left && right);
    // Cortado de um lado só: traz o veículo inteiro para dentro. Grande demais: pede para afastar.
    if (!big && (left || right)) from.x += left ? -.1 : .1;
    return { name: s.score < .55 ? kind : NAMES[s.label], area, from, kind, box: big ? null : box, tip: big ? 'Afaste um pouco para não cortar' : null,
      to: { x: center || left || right || s.w > s.h * 1.2 ? .5 : third(from.x), y: .58 } };
  }
  return { name: s.label === 'group' ? 'grupo' : s.score < .55 ? kind : NAMES[s.label], area, from, kind, box: { x: s.x, y: s.y, w: s.w, h: s.h },
    to: { x: center ? .5 : third(from.x), y: person ? .34 : area > .12 ? .5 : third(from.y) } };
}
