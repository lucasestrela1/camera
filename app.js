import { crop, loadPortrait, portrait, record, gestures } from './media.js';
import { fov, toWorld, project } from './anchor.js';
import { shift } from './tracker.js';
import { decide } from './brain.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const M = 'https://storage.googleapis.com/mediapipe-models/';
const PLACES = { seashore:'praia', sandbar:'praia', lakeside:'lago', alp:'montanhas', valley:'vale', cliff:'penhasco', church:'igreja', palace:'palácio', castle:'castelo', 'suspension bridge':'ponte' };
const $ = id => document.getElementById(id), clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const v = $('v'), o = $('o'), g = o.getContext('2d'), pv = $('p');
const canvas = () => document.createElement('canvas');
const work = canvas(), rc = canvas(), tiny = canvas(), fc = canvas();
tiny.width = tiny.height = 64;
let stream, track, facing = 'environment', z = 1, dz = 1, ultra, onUltra = false, torch = false;
let mode = 'foto', rec = null, ratio = 3 / 4, ori = null, models;
let ai = 'off', run = 0, start = 0, aim = null, spot = null, name = '', area = null, aligned = false, before = null, flowAt = 0, lastP = 0;

async function camera() {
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
  const min = back && (ultra || c.zoom?.min < 1) ? .5 : 1;
  z = clamp(n, min, back ? 6 : 3);
  const wide = z < 1 && !(c.zoom?.min < 1);
  if (wide !== onUltra && !rec) { onUltra = wide; return camera(); }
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
  const det = await make(lib.ObjectDetector, 'object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite', { scoreThreshold: .4, maxResults: 10 });
  const cls = await make(lib.ImageClassifier, 'image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite', { maxResults: 3 }).catch(() => null);
  return { det, cls };
}

function reset(state) { run++; ai = state; aim = spot = area = null; name = ''; aligned = false; $('ai').classList.toggle('on', state !== 'off'); $('msg').textContent = ''; }

// Olha a cena por 3 s, decide uma vez e para de analisar (leve e sem pular).
async function analyze() {
  reset('load'); const id = run;
  $('msg').textContent = 'Preparando a IA…';
  try { models = await (loadAI.p ||= loadAI()); }
  catch { loadAI.p = null; reset('off'); $('msg').textContent = 'Sem conexão para baixar a IA'; return; }
  if (id !== run) return;
  ai = 'look'; start = performance.now(); $('msg').textContent = 'Analisando…';
  const frames = []; let o1;
  while (performance.now() - start < 3000 || frames.length < 3) {
    o1 = ori && { ...ori };
    frame(640);
    frames.push(models.det.detect(work).detections.map(d => ({ label: d.categories[0].categoryName, score: d.categories[0].score,
      x: d.boundingBox.originX / work.width, y: d.boundingBox.originY / work.height,
      w: d.boundingBox.width / work.width, h: d.boundingBox.height / work.height })));
    if (frames.length > 6) frames.shift();
    await new Promise(ok => setTimeout(ok, 220));
    if (id !== run) return;
  }
  const t = tiny.getContext('2d', { willReadFrequently: true });
  t.drawImage(work, 0, 0, 64, 64);
  const tag = models.cls?.classify(work).classifications[0].categories.find(c => c.score > .35 && PLACES[c.categoryName]);
  const d = decide(frames, t.getImageData(0, 0, 64, 64).data, tag && PLACES[tag.categoryName]);
  if (!d) { ai = 'ask'; $('msg').textContent = 'Toque no que você quer fotografar'; return; }
  lockOn(d, o1);
}

function lockOn(d, at) {
  name = d.name; area = d.area ?? null; aligned = false;
  aim = { x: clamp(.5 + d.from.x - d.to.x, .14, .86), y: clamp(.5 + d.from.y - d.to.y, .16, .8) };
  spot = at && facing === 'user' ? null : at && innerHeight > innerWidth ? toWorld(aim, at, fov(o.clientWidth / o.clientHeight, z)) : null;
  before = null; ai = 'guide';
}

function draw(t) {
  requestAnimationFrame(draw);
  const W = o.clientWidth, H = o.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (!v.videoWidth || document.hidden) return;
  if (rec) crop(v, o, rc, 1280, dz, facing === 'user');
  if (mode === 'retrato' && t - lastP > 80) { lastP = t; frame(720); if (portrait(work, pv)) pv.hidden = false; }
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
  if (ai !== 'guide') return;
  // Mantém o ponto preso ao cenário.
  if (spot && ori) Object.assign(aim, project(spot, ori, fov(W / H, z)));
  else if (t - flowAt > 66) {
    crop(v, o, fc, 64, dz, facing === 'user');
    const now = fc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fc.width, fc.height);
    const m = before && before.width === now.width ? shift(before.data, now.data, now.width, now.height) : null;
    if (m) { aim.x += m.x; aim.y += m.y; }
    if (!m || m.x || m.y) before = now;
    flowAt = t;
  }
  aligned = Math.max(Math.abs(aim.x - .5), Math.abs(aim.y - .5)) < (aligned ? .09 : .05);
  const color = aligned ? '#32d74b' : '#ffd60a';
  g.strokeStyle = color; g.lineWidth = 2;
  line(cx - 12, cy, cx + 12, cy); line(cx, cy - 12, cx, cy + 12);
  let x = cx, y = cy + 70, text = 'Pronto, pode fotografar';
  if (!aligned) {
    const bx = clamp(aim.x, .15, .85) * W, by = clamp(aim.y, .14, .82) * H, bw = W * .26, bh = bw * 1.3;
    g.lineWidth = 3; g.beginPath(); g.roundRect(bx - bw/2, by - bh/2, bw, bh, 12); g.stroke();
    g.setLineDash([6, 7]); line(cx, cy, bx, by); g.setLineDash([]);
    x = bx; y = Math.min(by + bh/2 + 20, H - 62);
    const dx = aim.x - .5, dy = aim.y - .5;
    text = 'Mova o celular para ' + (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'a direita' : 'a esquerda') : (dy > 0 ? 'baixo' : 'cima'));
  } else if (area != null && area < .03 && z < 1.5 && !rec) {
    setZoom(2); area = null; spot = null; aim = { x: .5, y: .5 }; // assunto distante: aproxima uma vez
  }
  g.font = '600 13px system-ui'; g.textAlign = 'center';
  const tw = g.measureText(name).width + 20;
  g.fillStyle = '#0008'; g.beginPath(); g.roundRect(x - tw/2, y - 13, tw, 26, 9); g.fill();
  g.fillStyle = color; g.fillText(name, x, y + 5);
  if ($('msg').textContent !== text) $('msg').textContent = text;
  $('msg').style.color = color;
}

function add(blob, ext) {
  const file = new File([blob], `foto-${Date.now()}.${ext}`, { type: blob.type });
  const el = document.createElement(ext === 'jpg' ? 'img' : 'video');
  el.src = URL.createObjectURL(blob); el.muted = el.playsInline = true;
  el.onclick = () => navigator.canShare?.({ files: [file] }) ? navigator.share({ files: [file] }).catch(() => {}) : window.open(el.src);
  $('thumbs').prepend(el);
  if (ext === 'jpg') $('open').style.backgroundImage = `url(${el.src})`;
}

$('shot').onclick = async () => {
  if (!v.videoWidth) return;
  if (mode === 'video') {
    if (rec) {
      const r = rec; rec = null; $('shot').style.background = '#ff3b30';
      const b = await r.stop(); add(b, b.type.includes('mp4') ? 'mp4' : 'webm'); $('msg').textContent = 'Vídeo salvo';
    } else try {
      crop(v, o, rc, 1280, dz, facing === 'user');
      rec = await record(rc); $('shot').style.background = '#fff'; $('msg').textContent = rec.mudo ? '● Gravando sem áudio' : '● Gravando';
    } catch { $('msg').textContent = 'O Safari não conseguiu gravar'; }
    return;
  }
  frame(4096);
  const out = canvas(), blur = mode === 'retrato' && portrait(work, out);
  o.animate([{ background: '#fff' }, { background: '#fff0' }], 200);
  (blur ? out : work).toBlob(b => add(b, 'jpg'), 'image/jpeg', .92);
};
for (const b of document.querySelectorAll('[data-mode]')) b.onclick = async () => {
  if (rec) return;
  mode = b.dataset.mode; pv.hidden = true; reset('off');
  document.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
  $('shot').style.background = mode === 'video' ? '#ff3b30' : '#fff';
  $('ai').style.visibility = mode === 'video' ? 'hidden' : '';
  if (mode === 'retrato') loadPortrait(MP).catch(() => $('msg').textContent = 'Retrato não carregou');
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
    if (ai !== 'ask' && ai !== 'guide') return;
    const p = { x: e.offsetX / o.clientWidth, y: e.offsetY / o.clientHeight };
    const t = v => v < .42 ? 1/3 : v > .58 ? 2/3 : .5;
    lockOn({ name: 'sua escolha', from: p, to: { x: t(p.x), y: t(p.y) } }, ori && { ...ori });
  }
});
$('open').onclick = () => $('gal').hidden = false;
$('close').onclick = () => $('gal').hidden = true;
$('go').onclick = async () => {
  try {
    if ((await window.DeviceOrientationEvent?.requestPermission?.() ?? 'granted') === 'granted')
      addEventListener('deviceorientation', e => { if (e.beta != null && e.alpha != null) ori = { alpha: e.alpha, beta: e.beta, gamma: e.gamma }; });
  } catch {}
  try { await camera(); $('start').hidden = true; }
  catch (e) { $('err').textContent = 'Libere a câmera nos Ajustes do Safari. ' + e.name; }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && track?.readyState === 'ended') camera(); });
requestAnimationFrame(draw);
navigator.serviceWorker?.register('sw.js');
