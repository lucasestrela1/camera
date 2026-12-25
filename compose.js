// Regras de composição. Coordenadas normalizadas (0..1) da área visível na tela.
export const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const nearest = (v, list) => list.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
const ANIMALS = ['bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe'];

// Duas ou mais pessoas de tamanho parecido viram um grupo.
export function group(dets) {
  const p = dets.filter(d => d.label === 'person');
  const big = Math.max(0, ...p.map(d => d.w * d.h));
  const g = p.filter(d => d.w * d.h > big * .35);
  if (g.length < 2) return dets;
  const x = Math.min(...g.map(d => d.x)), y = Math.min(...g.map(d => d.y));
  return [...dets.filter(d => !g.includes(d)), { label: 'person', group: true, x, y,
    w: Math.max(...g.map(d => d.x + d.w)) - x, h: Math.max(...g.map(d => d.y + d.h)) - y,
    score: Math.max(...g.map(d => d.score)) }];
}

export function pickSubject(dets, prev) {
  let best = null, top = 0;
  for (const d of dets) {
    const w = d.label === 'person' ? 1.8 : ANIMALS.includes(d.label) ? 1.5 : 1;
    const c = 1 - Math.hypot(d.x + d.w / 2 - .5, d.y + d.h / 2 - .5);
    const same = prev && prev.label === d.label && Math.hypot(d.x - prev.x, d.y - prev.y) < .15 ? 1.3 : 1;
    const s = d.score * Math.sqrt(d.w * d.h) * c * w * same;
    if (s > top) { top = s; best = d; }
  }
  return best;
}

const KINDS = [
  ['Paisagem natural', ['alp','valley','lakeside','seashore','promontory','cliff','volcano','sandbar','coral reef','geyser','dam']],
  ['Arquitetura', ['church','palace','monastery','castle','mosque','dome','triumphal arch','bell cote','boathouse','barn','library','stupa']],
  ['Paisagem urbana', ['streetcar','traffic light','cab','trolleybus','suspension bridge','pier','street sign','parking meter']],
  ['Ambiente interno', ['restaurant','home theater','desk','dining table','studio couch','bookcase','wardrobe','shoji','window shade']]];
const SCENIC = KINDS.map(k => k[0]);

// Só classifica com evidência: detector de objetos ou classificador com confiança mínima.
export function sceneType(sub, dets = [], tags = [], s = {}) {
  if (sub?.group) return 'Grupo';
  if (sub?.label === 'person') return 'Retrato';
  if (sub && ANIMALS.includes(sub.label)) return 'Animal';
  const area = sub ? sub.w * sub.h : 0;
  const hit = KINDS.find(([, l]) => tags.some(t => t.score > .2 && l.includes(t.name)));
  if (hit && area < .25) return hit[0];
  if (dets.length >= 4 && area < .2) return 'Vários elementos';
  if (sub) return 'Objeto';
  if (s.aligned > .7 && s.edges > .12) return 'Arquitetura';
  return 'Sem assunto evidente';
}

// scene: {type, luma, subjectLuma, symmetry, axis, horizon, skyDetail, groundDetail, aligned, edges, balance, roll}
export function compose(sub, scene, prev) {
  const type = scene.type || sceneType(sub, [], [], scene);
  if (SCENIC.includes(type) || type === 'Sem assunto evidente') sub = null;
  const tips = [], dir = (dx, dy) => {
    if (Math.abs(dx) > .05) tips.push(dx > 0 ? 'Mova um pouco para a direita' : 'Mova um pouco para a esquerda');
    if (Math.abs(dy) > .05) tips.push(dy > 0 ? 'Incline para baixo' : 'Incline para cima');
  };
  let pos = 1, frame = 1, level = 1, light = 1, from = null, to = null, strategy = 'Equilíbrio';
  if (sub) {
    const area = sub.w * sub.h, person = sub.label === 'person';
    from = sub.eyes || { x: sub.x + sub.w / 2, y: sub.y + sub.h * (person ? .15 : .5) };
    const center = sub.group || area > .3 || scene.symmetry > .9;
    to = { x: center ? .5 : (sub.gaze ? (sub.gaze > 0 ? 1/3 : 2/3) : nearest(from.x, [1/3, .5, 2/3])),
           y: person ? 1/3 : area < .15 ? nearest(from.y, [1/3, 2/3]) : .5 };
    const dist = p => Math.hypot(from.x - p.x, from.y - p.y);
    if (!center && !sub.gaze && prev?.type === type && prev.to && dist(prev.to) < dist(to) + .08) to = prev.to;
    strategy = to.x === .5 ? 'Centralizado' : 'Terços';
    pos = clamp(1 - dist(to) / .35);
    const tight = person && (sub.faceTop ?? sub.y) < .04;
    dir(from.x - to.x, tight ? 0 : from.y - to.y);
    if (tight) tips.push('Incline para cima: falta espaço acima da cabeça');
    const cut = [sub.x < .01, sub.x + sub.w > .99, !person && sub.y < .01, !person && sub.y + sub.h > .99].filter(Boolean).length;
    if (area < .04 && sub.label !== 'destaque') { frame = clamp(area / .07); tips.push('Use o zoom ou aproxime-se'); }
    else if (area > .75 || cut > 1) { frame = .4; tips.push('Afaste um pouco a câmera'); }
    else if (cut) { frame = .4; tips.push(sub.group ? 'Afaste: há gente ou itens cortados' : 'O assunto está cortado na borda'); }
    if (tight) frame = Math.min(frame, .4);
  } else if (type === 'Arquitetura' && scene.symmetry > .75 && scene.edges > .05) {
    strategy = 'Simetria';
    from = { x: scene.axis, y: .5 }; to = { x: .5, y: .5 };
    pos = clamp(1 - Math.abs(scene.axis - .5) / .2);
    frame = clamp((scene.aligned - .4) / .35);
    dir(scene.axis - .5, 0);
    if (frame < .5) tips.push('Fique de frente e mantenha o celular reto');
  } else if (type === 'Arquitetura') {
    strategy = 'Linhas retas';
    frame = clamp((scene.aligned - .3) / .4);
    if (frame < .6) tips.push('Fique de frente para a fachada e mantenha o celular reto');
  } else if (scene.horizon != null) {
    // O lado com mais detalhe ganha dois terços do quadro.
    const y = scene.skyDetail > scene.groundDetail * 1.2 ? 2/3 : 1/3;
    strategy = y > .5 ? 'Destaque para o céu' : 'Destaque para o primeiro plano';
    from = { x: .5, y: scene.horizon }; to = { x: .5, y };
    pos = clamp(1 - Math.abs(scene.horizon - y) / .25);
    frame = clamp(1 - Math.abs(scene.balance) * 2);
    dir(0, scene.horizon - y);
  } else {
    pos = .5; frame = clamp(1 - Math.abs(scene.balance ?? 0) * 2);
    tips.push('Procure um ponto de interesse');
  }
  if (scene.roll != null) {
    level = clamp(1 - Math.abs(scene.roll) / 12);
    if (Math.abs(scene.roll) > 2) tips.unshift('Endireite o celular');
  }
  if (scene.luma < 55) { light = .3; tips.push('Pouca luz'); }
  else if (scene.luma > 205) { light = .5; tips.push('Luz forte demais'); }
  else if (sub && scene.subjectLuma < scene.luma * .6) { light = .4; tips.push('Contraluz: mude de ângulo'); }
  // Pesos: posição, enquadramento, nível, luz.
  const W = type === 'Retrato' || type === 'Grupo' ? [40, 25, 15, 20] : type === 'Arquitetura' ? [35, 20, 35, 10]
    : SCENIC.includes(type) ? [40, 20, 25, 15] : [45, 25, 15, 15];
  let score = Math.round(W[0] * pos + W[1] * frame + W[2] * level + W[3] * light);
  if (tips.length) score = Math.min(score, 84);
  if (frame <= .4 || level < .5) score = Math.min(score, 60); // problema grave
  return { score, tips, from, to, type, strategy, ideal: score >= 85 && !tips.length };
}

// Analisa luz, simetria e horizonte numa miniatura 64x64 em RGBA.
export function analyze(px, box) {
  const N = 64, L = [];
  for (let i = 0; i < N * N; i++) L.push(.299 * px[i*4] + .587 * px[i*4+1] + .114 * px[i*4+2]);
  let sum = 0, diff = 0, s = 0, n = 0, best = 0, row = null, total = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = L[y*N+x]; sum += v; diff += Math.abs(v - L[y*N+N-1-x]);
    if (box && x >= box.x*N && x < (box.x+box.w)*N && y >= box.y*N && y < (box.y+box.h)*N) { s += v; n++; }
  }
  for (let y = 8; y < N - 8; y++) {
    let g = 0, hits = 0;
    for (let x = 0; x < N; x++) { const d = Math.abs(L[(y+1)*N+x] - L[(y-1)*N+x]); g += d; if (d > 20) hits++; }
    total += g;
    if (hits > N * .6 && g > best) { best = g; row = y / N; }
  }
  const luma = sum / (N * N);
  return { luma, subjectLuma: n ? s / n : luma, symmetry: 1 - diff / (N * N) / 80,
           horizon: best > total / (N - 16) * 2 ? row : null, ...structure(L, N, row ?? .5) };
}

// Eixo de simetria, linhas retas, detalhe acima/abaixo do horizonte e equilíbrio lateral.
function structure(L, N, h) {
  let axis = .5, symmetry = 0, strong = 0, straight = 0, up = 0, down = 0, left = 0, right = 0;
  for (let c = 20; c <= 44; c++) {
    let d = 0, n = 0;
    for (let y = 0; y < N; y++) for (let k = 0; k < 20; k++) { d += Math.abs(L[y*N+c-1-k] - L[y*N+c+k]); n++; }
    const s = 1 - d / n / 80;
    if (s > symmetry) { symmetry = s; axis = c / N; }
  }
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y*N+x, gx = Math.abs(L[i+1] - L[i-1]), gy = Math.abs(L[i+N] - L[i-N]), m = gx + gy;
    if (y < h * N) up += m; else down += m;
    if (x < N / 2) left += m; else right += m;
    if (m > 30) { strong++; if (Math.min(gx, gy) < Math.max(gx, gy) * .2) straight++; }
  }
  return { axis, symmetry, edges: strong / (N * N), aligned: strong ? straight / strong : 0,
    skyDetail: up / Math.max(h, .1), groundDetail: down / Math.max(1 - h, .1), balance: (right - left) / (right + left || 1) };
}

export function unite(dets) {
  const x = Math.min(...dets.map(d => d.x)), y = Math.min(...dets.map(d => d.y));
  return { label: 'multi', group: true, x, y, score: Math.max(...dets.map(d => d.score)),
    w: Math.max(...dets.map(d => d.x + d.w)) - x, h: Math.max(...dets.map(d => d.y + d.h)) - y };
}
// Voto da maioria, para o tipo de cena não piscar.
export function vote(history, type) {
  history.push(type); if (history.length > 5) history.shift();
  const n = t => history.filter(h => h === t).length;
  return history.reduce((a, b) => n(b) >= n(a) ? b : a);
}
