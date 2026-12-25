import { pickSubject, group, compose, analyze, clamp, sceneType, unite, vote } from './compose.js';
import { loadExtras, sceneTags, addFace, resetTags } from './scene.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
const $ = id => document.getElementById(id);
const v = $('v'), o = $('o'), g = o.getContext('2d');
const work = document.createElement('canvas'), wg = work.getContext('2d');
const tiny = document.createElement('canvas'), tg = tiny.getContext('2d', { willReadFrequently: true });
tiny.width = tiny.height = 64;
let stream, track, facing = 'environment', detector, on = false, timer, result, sub, roll = null, mark = null, torch = false;
let lock = null, lost = 0, smooth = null, ideal = false, since = 0, auto = false, armed = true, said = 0, count = 0, prevBox = null, miss = 0, types = [], note = '';

async function camera() {
  stream?.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({ audio: false,
    video: { facingMode: facing, width: { ideal: 4032 }, height: { ideal: 3024 } } });
  v.srcObject = stream; await v.play();
  track = stream.getVideoTracks()[0]; torch = false; sub = mark = result = lock = smooth = prevBox = null; ideal = false; types = []; resetTags();
  document.body.classList.toggle('front', facing === 'user');
  const c = track.getCapabilities?.() || {};
  $('zoom').hidden = !c.zoom; $('torch').hidden = !c.torch;
  if (c.zoom) Object.assign($('zoom'), { min: c.zoom.min, max: Math.min(c.zoom.max, 8), step: .1, value: track.getSettings().zoom || 1 });
  const auto = ['focusMode', 'exposureMode'].filter(k => c[k]?.includes('continuous')).map(k => ({ [k]: 'continuous' }));
  if (auto.length) track.applyConstraints({ advanced: auto }).catch(() => {});
}

// Desenha em `work` exatamente a parte do vídeo que aparece na tela.
function frame(maxSide) {
  const vw = v.videoWidth, vh = v.videoHeight, ar = o.clientWidth / o.clientHeight;
  const cw = Math.min(vw, vh * ar), ch = Math.min(vh, vw / ar), k = Math.min(1, maxSide / Math.max(cw, ch));
  work.width = Math.round(cw * k); work.height = Math.round(ch * k);
  if (facing === 'user') { wg.translate(work.width, 0); wg.scale(-1, 1); }
  wg.drawImage(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, work.width, work.height);
}

async function loadAI() {
  const { FilesetResolver, ObjectDetector } = await import(MP + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = delegate => ObjectDetector.createFromOptions(files,
    { baseOptions: { modelAssetPath: MODEL, delegate }, scoreThreshold: .4, maxResults: 8, runningMode: 'IMAGE' });
  detector = await make('GPU').catch(() => make('CPU'));
  loadExtras(MP).then(m => note = m.cena && m.rosto ? '' : `Sem o modelo de ${m.cena ? 'rosto' : 'cena'}. `)
    .catch(() => note = 'Sem os modelos de cena e rosto. ');
}

function stopCount() { clearInterval(count); count = 0; $('count').hidden = true; }

function tick() {
  if (!on) return;
  const t0 = performance.now();
  if (!document.hidden && v.videoWidth) try {
    frame(480);
    const dets = detector.detect(work).detections.map(d => ({
      label: d.categories[0].categoryName, score: d.categories[0].score,
      x: d.boundingBox.originX / work.width, y: d.boundingBox.originY / work.height,
      w: d.boundingBox.width / work.width, h: d.boundingBox.height / work.height }));
    if (lock) {
      // Entre as caixas sob o toque, fica a menor (a mais específica).
      const hit = dets.filter(d => lock.x > d.x && lock.x < d.x + d.w && lock.y > d.y && lock.y < d.y + d.h)
        .sort((p, q) => p.w * p.h - q.w * q.h)[0];
      if (hit) { sub = hit; lock = { x: hit.x + hit.w / 2, y: hit.y + hit.h / 2 }; lost = 0; }
      else { sub = null; if (++lost > 6) lock = null; }
    } else {
      const next = pickSubject(group(dets), sub);
      if (next) { sub = next; miss = 0; } else if (++miss > 2) sub = null; // tolera falhas curtas
    }
    sub = addFace(work, sub);
    tg.drawImage(work, 0, 0, 64, 64);
    const info = analyze(tg.getImageData(0, 0, 64, 64).data, sub);
    let type = vote(types, sceneType(sub, dets, sceneTags(work), info));
    if (lock && sub) type = sub.label === 'person' ? 'Retrato' : sceneType(sub);
    else if (type === 'Vários elementos' && dets.length > 1) sub = unite(dets);
    result = compose(sub, { ...info, type, roll }, result);
    if (!result.from || !['Retrato', 'Grupo', 'Animal', 'Objeto', 'Vários elementos'].includes(type)) sub = null;
    // Estável = o assunto quase não se mexeu desde a última análise.
    const moved = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) + Math.abs((p.w ?? 0) - (q.w ?? 0));
    const cur = sub || result.from;
    // Só há captura automática com assunto confiável (ou referência na cena) e parado.
    const still = !!cur && !!prevBox && moved(cur, prevBox) < .05 && (!sub || sub.score > .5) && !miss && !(lock && !sub);
    prevBox = cur;
    // Suaviza a nota e usa margens diferentes para entrar e sair do "ideal".
    smooth = smooth == null ? result.score : smooth * .6 + result.score * .4;
    const was = ideal;
    ideal = !result.tips.length && smooth >= (ideal ? 80 : 86);
    result.ideal = ideal;
    const now = performance.now();
    $('score').textContent = Math.round(smooth);
    $('fill').style.width = smooth + '%';
    $('fill').style.background = ideal ? 'var(--ok)' : 'var(--g)';
    if (ideal !== was || now - said > 700) {
      said = now;
      $('msg').textContent = ideal ? 'ENQUADRAMENTO IDEAL — PODE FOTOGRAFAR!'
        : `${note}${result.type} · ${result.strategy}. ${result.tips.slice(0, 2).join('. ') || 'ajuste levemente até o ponto alinhar'}`;
    }
    if (!ideal || !still || !auto || !$('gal').hidden) { stopCount(); if (!ideal) armed = true; }
    else if (armed && !count) {
      let n = 3;
      $('count').textContent = n; $('count').hidden = false;
      count = setInterval(() => {
        if (--n) $('count').textContent = n;
        else { stopCount(); armed = false; $('shot').click(); }
      }, 700);
    }
  } catch (e) { $('msg').textContent = 'Falha na análise: ' + e.message; }
  timer = setTimeout(tick, clamp((performance.now() - t0) * 3, 180, 700));
}

function draw() {
  requestAnimationFrame(draw);
  const W = o.clientWidth, H = o.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (o.width !== Math.round(W * r)) o.width = Math.round(W * r);
  if (o.height !== Math.round(H * r)) o.height = Math.round(H * r);
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
  if (!on || !result) return;
  const line = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
  const color = result.ideal ? '#5ee6a8' : '#ffcc4d';
  g.lineWidth = 1; g.strokeStyle = '#fff4';
  for (const k of ['Centralizado', 'Simetria'].includes(result.strategy) ? [.5] : [1/3, 2/3]) { line(W * k, 0, W * k, H); line(0, H * k, W, H * k); }
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2.5;
  const { from, to } = result;
  if (from) {
    const n = { x: from.x, y: from.y, tx: to.x, ty: to.y, l: sub?.x ?? 0, t: sub?.y ?? 0, w: sub?.w ?? 0, h: sub?.h ?? 0, b: sub };
    if (!mark || !mark.b !== !sub) mark = n;
    for (const k of ['x', 'y', 'tx', 'ty', 'l', 't', 'w', 'h']) mark[k] += (n[k] - mark[k]) * .2;
    const x = mark.x * W, y = mark.y * H, tx = mark.tx * W, ty = mark.ty * H;
    if (sub) {
      const bx = mark.l * W, by = mark.t * H, bw = mark.w * W, bh = mark.h * H, c = 18;
      for (const [px, py, sx, sy] of [[bx, by, 1, 1], [bx+bw, by, -1, 1], [bx, by+bh, 1, -1], [bx+bw, by+bh, -1, -1]]) {
        line(px, py, px + sx * c, py); line(px, py, px, py + sy * c); }
    } else line(0, y, W, y);
    g.beginPath(); g.arc(tx, ty, 30, 0, 7); g.stroke();
    g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill();
    const d = Math.hypot(tx - x, ty - y), a = Math.atan2(ty - y, tx - x);
    if (d > 40) {
      const ex = tx - Math.cos(a) * 32, ey = ty - Math.sin(a) * 32;
      line(x, y, ex, ey);
      for (const s of [-.5, .5]) line(ex, ey, ex - 12 * Math.cos(a + s), ey - 12 * Math.sin(a + s));
    }
  }
  if (roll != null && Math.abs(roll) > 2) {
    const a = -roll * Math.PI / 180, dx = Math.cos(a) * 60, dy = Math.sin(a) * 60;
    line(W/2 - dx, H/2 - dy, W/2 + dx, H/2 + dy);
  }
}

const fail = e => { $('start').hidden = false; $('err').textContent =
  e.name === 'NotAllowedError' ? 'Câmera bloqueada. Libere em Ajustes > Safari > Câmera e tente de novo.' : 'Não foi possível abrir a câmera: ' + e.message; };

$('go').onclick = async () => {
  // Nível: o iOS exige pedir permissão durante um toque.
  try {
    if ((await DeviceMotionEvent.requestPermission?.() ?? 'granted') === 'granted' && /iPhone|iPad/.test(navigator.userAgent))
      addEventListener('devicemotion', e => {
        const a = e.accelerationIncludingGravity; if (a?.x == null) return;
        const now = Math.atan2(a.x, -a.y) * 180 / Math.PI;
        roll = Math.abs(a.z) > 8 || Math.abs(now) > 45 ? null : (roll ?? now) * .85 + now * .15;
      });
  } catch {}
  try { await camera(); $('start').hidden = true; } catch (e) { fail(e); }
};
$('ai').onclick = async () => {
  on = !on; clearTimeout(timer); stopCount(); result = mark = lock = smooth = sub = prevBox = null; ideal = false; since = 0; types = []; resetTags();
  $('ai').classList.toggle('on', on); $('panel').hidden = !on;
  if (!on) return;
  if (!detector) {
    $('msg').textContent = 'Baixando a IA (só na primeira vez)…';
    try { await (loadAI.p ||= loadAI()); }
    catch (e) { loadAI.p = null; $('msg').textContent = 'Não carregou a IA. Verifique a internet e toque de novo.'; return; }
  }
  clearTimeout(timer); tick();
};
$('flip').onclick = () => { stopCount(); facing = facing === 'user' ? 'environment' : 'user'; camera().catch(fail); };
$('zoom').oninput = e => track.applyConstraints({ advanced: [{ zoom: +e.target.value }] });
$('torch').onclick = () => track.applyConstraints({ advanced: [{ torch: torch = !torch }] });
$('shot').onclick = () => {
  if (!v.videoWidth) return;
  frame(4096);
  o.animate([{ background: '#fff' }, { background: '#fff0' }], 250);
  work.toBlob(b => {
    const img = new Image(), file = new File([b], `foto-${Date.now()}.jpg`, { type: 'image/jpeg' });
    img.src = URL.createObjectURL(b);
    img.onclick = () => navigator.canShare?.({ files: [file] }) ? navigator.share({ files: [file] }).catch(() => {}) : window.open(img.src);
    $('thumbs').prepend(img);
    $('open').textContent = `Fotos (${$('thumbs').children.length})`;
  }, 'image/jpeg', .92);
};
$('auto').onclick = () => { auto = !auto; stopCount(); armed = true; $('auto').textContent = auto ? 'Auto: ligado' : 'Auto: desligado'; };
o.onpointerdown = e => {
  if (!on) return;
  if (count) { stopCount(); armed = false; return; } // toque cancela a contagem
  lock = lock ? null : { x: e.offsetX / o.clientWidth, y: e.offsetY / o.clientHeight };
  lost = 0; result = mark = smooth = null; ideal = false;
};
$('open').onclick = () => $('gal').hidden = false;
$('close').onclick = () => $('gal').hidden = true;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && stream && track.readyState === 'ended') camera().catch(fail);
});
draw();
navigator.serviceWorker?.register('sw.js');
