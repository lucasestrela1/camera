import { crop, record, gestures } from './media.js';
import { fov, toWorld, project } from './anchor.js';
import { loadScenery, segment } from './scenery.js';
import { shift, patch, find } from './tracker.js';
import { decide } from './brain.js';
import { improve } from './composer.js';
// Nomes mais específicos, quando o classificador tem confiança no recorte do veículo.
const KINDS = { 'sports car':'carro esportivo', racer:'carro de corrida', convertible:'conversível', jeep:'jipe', pickup:'picape', limousine:'limusine', 'beach wagon':'perua', minivan:'minivan', 'Model T':'carro antigo', cab:'táxi', 'mountain bike':'mountain bike', 'moped':'scooter', speedboat:'lancha', yawl:'veleiro', catamaran:'catamarã', liner:'navio', gondola:'gôndola', airliner:'avião comercial', warplane:'caça', 'fire engine':'caminhão de bombeiros', 'school bus':'ônibus escolar' };

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const M = 'https://storage.googleapis.com/mediapipe-models/';
const PLACES = { seashore:'praia', sandbar:'praia', lakeside:'lago', alp:'montanhas', promontory:'costa', beacon:'farol', lighthouse:'farol', viaduct:'viaduto', 'steel arch bridge':'ponte', dam:'represa', fountain:'fonte', geyser:'gêiser', barn:'fazenda', monastery:'mosteiro', mosque:'mesquita', stupa:'templo', 'triumphal arch':'arco', obelisk:'monumento', greenhouse:'estufa', boathouse:'casa de barcos', volcano:'montanha', 'coral reef':'mar', valley:'vale', cliff:'penhasco', church:'igreja', palace:'palácio', castle:'castelo', 'suspension bridge':'ponte' };
const $ = id => document.getElementById(id), clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const v = $('v'), o = $('o'), g = o.getContext('2d');
const canvas = () => document.createElement('canvas');
const work = canvas(), rc = canvas(), tiny = canvas(), fc = canvas();
tiny.width = tiny.height = 64;
let stream, track, facing = 'environment', z = 1, dz = 1, ultra, onUltra = false, torch = false;
let subj = null, goal = null, subjZ = 1, switching = false, tip = null, ref = null, refZ = 1, refAt = 0, noMap = false, roll = null, mode = 'foto', rec = null, ratio = 3 / 4, ori = null, models;
let ai = 'off', run = 0, start = 0, aim = null, spot = null, name = '', area = null, aligned = false, before = null, flowAt = 0;

async function camera() {
  try { await openCamera(); }
  catch (e) {
    if (!onUltra && facing === 'environment') throw e;
    if (onUltra) { ultra = ''; onUltra = false; z = 1; } else facing = 'environment';
    await openCamera();
  }
  keepAwake();
}
// Não deixa a tela apagar enquanto a câmera está em uso.
const keepAwake = () => navigator.wakeLock?.request('screen').catch(() => {});

async function openCamera() {
  stream?.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
    ...(onUltra ? { deviceId: { exact: ultra } } : { facingMode: facing }), width: { ideal: 4032 }, height: { ideal: 3024 } } });
  v.srcObject = stream; await v.play();
  track = stream.getVideoTracks()[0]; torch = false; $('torch').classList.remove('on');
  document.body.classList.toggle('front', facing === 'user');
  $('torch').hidden = !track.getCapabilities?.().torch;
  ultra ??= (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'videoinput' && /ultra/i.test(d.label) && !/front/i.test(d.label))?.deviceId;
  await setZoom(z);
}

async function setZoom(n) {
  const c = track.getCapabilities?.() || {}, back = facing === 'environment';
  const min = back && (ultra || c.zoom?.min < 1) && !(rec && !onUltra && !(c.zoom?.min < 1)) ? .5 : 1; // gravando, não troca de lente
  z = clamp(n, min, back ? 6 : 3);
  const wide = z < 1 && !(c.zoom?.min < 1);
  if (wide !== onUltra && !rec) {
    if (switching) return;
    switching = true; onUltra = wide;
    try { await camera(); } finally { switching = false; }
    return;
  }
  const rel = z / (onUltra ? .5 : 1);
  let hw = 1;
  if (c.zoom) { hw = clamp(rel, c.zoom.min, c.zoom.max); track.applyConstraints({ advanced: [{ zoom: hw }] }).catch(() => {}); }
  dz = Math.max(1, rel / hw);
  v.style.transform = `scale(${back ? dz : -dz}, ${dz})`;
  const all = [...document.querySelectorAll('[data-z]')];
  all[0].hidden = min > .5;
  const act = all.filter(b => +b.dataset.z <= z + .01).at(-1) || all[0];
  for (const b of all) {
    const val = String(Math.round((b === act ? z : +b.dataset.z) * 10) / 10).replace('.', ',');
    b.textContent = b === act ? val + 'x' : val; b.classList.toggle('on', b === act);
  }
}

const frame = max => crop(v, o, work, max, dz, facing === 'user');

async function loadAI() {
  const lib = await import(MP + '/vision_bundle.mjs');
  const files = await lib.FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = (T, path, extra) => T.createFromOptions(files, { baseOptions: { modelAssetPath: M + path }, runningMode: 'IMAGE', ...extra });
  const det = await make(lib.ObjectDetector, 'object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite', { scoreThreshold: .3, maxResults: 15 });
  const classifier = n => make(lib.ImageClassifier, `image_classifier/efficientnet_lite${n}/float32/1/efficientnet_lite${n}.tflite`, { maxResults: 5 });
  const cls = await classifier(2).catch(() => classifier(0)).catch(() => null); // Lite2 erra menos; Lite0 é a reserva
  await Promise.race([new Promise(ok => setTimeout(ok, 8000)), loadScenery().then(() => noMap = false).catch(() => noMap = true)]); // não trava se demorar ou falhar
  return { det, cls };
}

function reset(state) { run++; ai = state; aim = subj = spot = area = null; name = ''; aligned = false; $('ai').classList.toggle('on', state !== 'off'); $('msg').textContent = ''; }

// Olha a cena por 3 s, decide uma vez e para de analisar (leve e sem pular).
function tiles() {
  const c = canvas(), out = [], w = work.width, h = work.height;
  c.width = Math.round(w * .6); c.height = Math.round(h * .6);
  for (const [ox, oy] of [[0, 0], [.4, 0], [0, .4], [.4, .4]]) {
    c.getContext('2d').drawImage(work, ox * w, oy * h, c.width, c.height, 0, 0, c.width, c.height);
    for (const d of models.det.detect(c).detections) if (d.categories[0].score > .5) out.push({
      label: d.categories[0].categoryName, score: d.categories[0].score,
      x: ox + d.boundingBox.originX / w, y: oy + d.boundingBox.originY / h, w: d.boundingBox.width / w, h: d.boundingBox.height / h });
  }
  return out;
}

async function analyze() {
  try { await look(); }
  catch { reset('off'); $('msg').textContent = 'A análise falhou. Toque na IA de novo'; }
}
async function look() {
  reset('load'); const id = run;
  $('msg').textContent = 'Preparando a IA…';
  try { models = await (loadAI.p ||= loadAI()); }
  catch { loadAI.p = null; reset('off'); $('msg').textContent = 'Sem conexão para baixar a IA'; return; }
  if (id !== run) return;
  ai = 'look'; start = performance.now(); $('msg').textContent = 'Analisando…';
  const frames = [], places = {}; let o1, reads = 0;
  while (performance.now() - start < 3000 || frames.length < 3) {
    o1 = ori && { ...ori };
    frame(640);
    frames.push(models.det.detect(work).detections.map(d => ({ label: d.categories[0].categoryName, score: d.categories[0].score,
      x: d.boundingBox.originX / work.width, y: d.boundingBox.originY / work.height,
      w: d.boundingBox.width / work.width, h: d.boundingBox.height / work.height })));
    if (frames.length > 6) frames.shift();
    // Soma as previsões de lugar ao longo da análise, para o nome não depender de um quadro só.
    reads++;
    for (const c of models.cls?.classify(work).classifications[0].categories || [])
      if (PLACES[c.categoryName]) places[PLACES[c.categoryName]] = (places[PLACES[c.categoryName]] || 0) + c.score;
    await new Promise(ok => setTimeout(ok, 220));
    if (id !== run) return;
  }
  const t = tiny.getContext('2d', { willReadFrequently: true });
  t.drawImage(work, 0, 0, 64, 64);
  const best = Object.entries(places).sort((x, y) => y[1] - x[1])[0];
  const pixels = t.getImageData(0, 0, 64, 64).data;
  const map = await segment(work).catch(() => null);
  if (id !== run) return;
  // Nada encontrado: procura em quatro recortes ampliados (assuntos pequenos ou distantes).
  const seen = frames.some(f => f.length) ? frames : [tiles()];
  const place = best && best[1] / reads > .25 ? best[0] : null;
  let d = improve(decide(seen, pixels, place, map), map);
  if (d?.kind === 'veículo' && d.box && models.cls) {
    const b = d.box, c = canvas(); c.width = c.height = 260;
    c.getContext('2d').drawImage(work, b.x * work.width, b.y * work.height, b.w * work.width, b.h * work.height, 0, 0, 260, 260);
    const k = models.cls.classify(c).classifications[0].categories.find(k => k.score > .35 && KINDS[k.categoryName]);
    if (k) d.name = KINDS[k.categoryName];
  }
  if (d && pixels.reduce((n, v, i) => i % 4 === 1 ? n + v : n, 0) / 4096 < 55) d.tip ||= 'Pouca luz: apoie bem o celular';
  if (!d) { ai = 'ask'; $('msg').textContent = noMap ? 'Mapa de cenário indisponível. Toque no ponto' : 'Toque no que você quer fotografar'; return; }
  lockOn(d, o1);
}

function lockOn(d, at) {
  tip = d.tip; name = d.name; area = d.area ?? null; aligned = false;
  subj = { ...d.from }; goal = d.to; subjZ = z;
  aim = { x: .5 + subj.x - goal.x, y: .5 + subj.y - goal.y };
  spot = at && facing !== 'user' && innerHeight > innerWidth ? toWorld(subj, at, fov(o.clientWidth / o.clientHeight, z)) : null;
  before = ref = null; ai = 'guide';
}

function draw(t) {
  requestAnimationFrame(draw);
  const W = o.clientWidth, H = o.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (!v.videoWidth || document.hidden) return;
  if (rec) crop(v, o, rc, 1280, dz, facing === 'user', true);
  if (o.width !== Math.round(W * r) || o.height !== Math.round(H * r)) { o.width = Math.round(W * r); o.height = Math.round(H * r); }
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
  const line = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
  g.strokeStyle = '#fff5'; g.lineWidth = .7;
  for (const k of [1/3, 2/3]) { line(W * k, 0, W * k, H); line(0, H * k, W, H * k); }
  const cx = W / 2, cy = H / 2;
  if (ai === 'look') {
    g.fillStyle = '#fff'; g.font = '200 72px system-ui'; g.textAlign = 'center';
    g.fillText(Math.max(1, Math.ceil((3000 - (performance.now() - start)) / 1000)), cx, cy + 24);
  }
  // Nivelamento sempre visível, discreto; verde quando está reto.
  if (roll != null) {
    const rad = -roll * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad), flat = Math.abs(roll) < 1.2;
    g.strokeStyle = flat ? '#32d74b' : '#fffc'; g.lineWidth = flat ? 2 : 1;
    for (const k of [-1, 1]) line(cx + k * 22 * c, cy + k * 22 * s, cx + k * 62 * c, cy + k * 62 * s);
  }
  if (ai !== 'guide') return;
  // Mantém o ponto preso ao cenário.
  if (subjZ !== z) { // o zoom afasta o assunto do centro na mesma proporção
    const k = z / subjZ; subj = { x: .5 + (subj.x - .5) * k, y: .5 + (subj.y - .5) * k }; subjZ = z;
  }
  if (spot && ori) subj = project(spot, ori, fov(W / H, z));
  else if (t - flowAt > 66) {
    crop(v, o, fc, 64, dz, facing === 'user');
    const now = fc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fc.width, fc.height);
    const m = before && before.width === now.width ? shift(before.data, now.data, now.width, now.height) : null;
    if (m) { subj.x += m.x; subj.y += m.y; }
    if (!m || m.x || m.y) before = now;
    flowAt = t;
  }
  // Confere pelo conteúdo da imagem se a mira escorregou.
  if (t - refAt > 150) {
    refAt = t;
    crop(v, o, fc, 160, dz, facing === 'user');
    const img = fc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fc.width, fc.height);
    if (!ref || refZ !== z) { ref = patch(img, subj.x, subj.y); refZ = z; before = null; }
    else {
      const m = find(img, ref, subj.x, subj.y);
      if (m) {
        subj.x += (m.x - subj.x) * .5; subj.y += (m.y - subj.y) * .5;
        if (spot && ori) spot = toWorld(subj, ori, fov(W / H, z));
      }
      before = null;
    }
  }
  aim = { x: .5 + subj.x - goal.x, y: .5 + subj.y - goal.y };
  aligned = Math.max(Math.abs(aim.x - .5), Math.abs(aim.y - .5)) < (aligned ? .09 : .05);
  const color = aligned ? '#32d74b' : '#ffd60a';
  g.strokeStyle = color; g.lineWidth = 2;
  line(cx - 12, cy, cx + 12, cy); line(cx, cy - 12, cx, cy + 12);
  let x = cx, y = cy + 70, text = roll != null && Math.abs(roll) > 3 ? 'Agora nivele o celular' : tip || 'Pronto, pode fotografar';
  if (!aligned) {
    const bx = clamp(aim.x, .15, .85) * W, by = clamp(aim.y, .14, .82) * H, bw = W * .26, bh = bw * 1.3;
    g.lineWidth = 3; g.beginPath(); g.roundRect(bx - bw/2, by - bh/2, bw, bh, 12); g.stroke();
    g.setLineDash([6, 7]); line(cx, cy, bx, by); g.setLineDash([]);
    x = bx; y = Math.min(by + bh/2 + 20, H - 62);
    const dx = aim.x - .5, dy = aim.y - .5;
    text = 'Mova o celular para ' + (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'a direita' : 'a esquerda') : (dy > 0 ? 'baixo' : 'cima'));
  } else if (area != null && area < .03 && z < 1.5) text = 'Assunto distante: se quiser, use o zoom';
  g.font = '600 13px system-ui'; g.textAlign = 'center';
  const tw = g.measureText(name).width + 20;
  g.fillStyle = '#0008'; g.beginPath(); g.roundRect(x - tw/2, y - 13, tw, 26, 9); g.fill();
  g.fillStyle = color; g.fillText(name, x, y + 5);
  if ($('msg').textContent !== text) $('msg').textContent = text;
  $('msg').style.color = color;
}

function add(blob, ext, thumb) {
  const file = new File([blob], `foto-${Date.now()}.${ext}`, { type: blob.type });
  const el = document.createElement(ext === 'jpg' ? 'img' : 'video');
  // Fotos: a galeria mostra só uma miniatura; a original fica guardada para salvar.
  el.src = thumb || URL.createObjectURL(blob); el.muted = el.playsInline = true;
  el.onclick = () => navigator.canShare?.({ files: [file] }) ? navigator.share({ files: [file] }).catch(() => {}) : window.open(URL.createObjectURL(blob));
  $('thumbs').prepend(el);
  if (ext === 'jpg') $('open').style.backgroundImage = `url(${el.src})`;
}

let busy = false;
$('shot').onclick = async () => {
  if (!v.videoWidth || busy) return;
  if (mode === 'video') {
    if (rec) {
      const r = rec; rec = null; $('shot').style.background = '#ff3b30';
      const b = await r.stop(); add(b, b.type.includes('mp4') ? 'mp4' : 'webm'); $('msg').textContent = 'Vídeo salvo';
    } else try {
      busy = true;
      crop(v, o, rc, 1280, dz, facing === 'user');
      rec = await record(rc); $('shot').style.background = '#fff'; $('msg').textContent = rec.mudo ? '● Gravando sem áudio' : '● Gravando';
    } catch { $('msg').textContent = 'O Safari não conseguiu gravar'; }
    finally { busy = false; }
    return;
  }
  const photo = canvas(), mini = canvas();
  crop(v, o, photo, 4096, dz, facing === 'user'); // área separada da análise da IA
  mini.width = 240; mini.height = Math.round(240 * photo.height / photo.width);
  mini.getContext('2d').drawImage(photo, 0, 0, mini.width, mini.height);
  const thumb = mini.toDataURL('image/jpeg', .7);
  o.animate([{ background: '#fff' }, { background: '#fff0' }], 200);
  photo.toBlob(b => { add(b, 'jpg', thumb); photo.width = photo.height = 0; }, 'image/jpeg', .92);
};
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = async () => {
  if (rec) return;
  mode = b.dataset.mode; reset('off');
  document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
  $('shot').style.background = mode === 'video' ? '#ff3b30' : '#fff';
  $('ai').style.visibility = mode === 'video' ? 'hidden' : '';
};
function layout() {
  const s = $('stage'), w = Math.min(s.clientWidth, s.clientHeight * ratio);
  $('view').style.width = w + 'px'; $('view').style.height = w / ratio + 'px';
}
new ResizeObserver(layout).observe($('stage'));
$('ratio').onclick = () => {
  if (rec) return;
  const list = [['4:3', 3/4], ['16:9', 9/16], ['3:4', 4/3]];
  const [label, val] = list[(list.findIndex(x => x[0] === $('ratio').textContent) + 1) % 3];
  $('ratio').textContent = label; ratio = val; reset('off'); layout();
};
$('ai').onclick = () => ai === 'off' ? analyze() : reset('off');
$('flip').onclick = () => { if (rec) return; facing = facing === 'user' ? 'environment' : 'user'; z = 1; onUltra = false; reset('off'); camera(); };
$('torch').onclick = () => { torch = !torch; $('torch').classList.toggle('on', torch); track.applyConstraints({ advanced: [{ torch }] }); };
for (const b of document.querySelectorAll('[data-z]')) b.onclick = () => setZoom(+b.dataset.z);
gestures(o, {
  pinch: k => track && setZoom(z * k),
  // Toque: você escolhe o assunto e a IA diz para onde mover.
  tap: e => {
    if (ai === 'off' || ai === 'load') return;
    run++; // cancela a análise em andamento
    const p = { x: e.offsetX / o.clientWidth, y: e.offsetY / o.clientHeight };
    const t = v => v < .42 ? 1/3 : v > .58 ? 2/3 : .5;
    lockOn({ name: 'sua escolha', from: p, to: { x: t(p.x), y: t(p.y) } }, ori && { ...ori });
  }
});
$('open').onclick = () => $('gal').hidden = false;
$('close').onclick = () => $('gal').hidden = true;
$('go').onclick = async () => {
  window.DeviceMotionEvent?.requestPermission?.().catch(() => {});
  addEventListener('devicemotion', e => {
    const a = e.accelerationIncludingGravity; if (a?.x == null) return;
    const sign = /iPhone|iPad/.test(navigator.userAgent) ? 1 : -1;
    let now = Math.atan2(a.x * sign, -a.y * sign) * 180 / Math.PI;
    now -= 90 * Math.round(now / 90);
    roll = Math.abs(a.z) > 8 ? null : roll == null || Math.abs(now - roll) > 30 ? now : roll * .85 + now * .15;
  });
  try {
    if ((await window.DeviceOrientationEvent?.requestPermission?.() ?? 'granted') === 'granted')
      addEventListener('deviceorientation', e => { if (e.beta != null && e.alpha != null) ori = { alpha: e.alpha, beta: e.beta, gamma: e.gamma }; });
  } catch {}
  try { await camera(); $('start').hidden = true; }
  catch (e) { $('err').textContent = 'Libere a câmera nos Ajustes do Safari. ' + e.name; }
};
document.addEventListener('visibilitychange', () => { if (document.hidden || !track) return; if (track.readyState === 'ended') camera(); else keepAwake(); });
// Girou o aparelho: o ponto escolhido deixa de valer.
matchMedia('(orientation: portrait)').addEventListener('change', () => reset('off'));
requestAnimationFrame(draw);
navigator.serviceWorker?.register('sw.js');
