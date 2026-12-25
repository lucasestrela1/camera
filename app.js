import { pickSubject, group, compose, analyze, clamp, sceneType, unite, vote } from './compose.js';
import { loadExtras, sceneTags, addFace, resetTags } from './scene.js';

import { crop, loadPortrait, portrait, record, gestures } from './media.js';
import { shift, salient } from './tracker.js';
import { label } from './label.js';
import { fov, toWorld, project } from './anchor.js';
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite';
const $ = id => document.getElementById(id);
const v = $('v'), o = $('o'), g = o.getContext('2d');
const work = document.createElement('canvas'), wg = work.getContext('2d');
const tiny = document.createElement('canvas'), tg = tiny.getContext('2d', { willReadFrequently: true });
tiny.width = tiny.height = 64;
let stream, track, facing = 'environment', detector, on = false, timer, result, sub, roll = null, mark = null, torch = false;
let z = 1, dz = 1, ultra = null, onUltra = false, mode = 'foto', rec = null, recAt = 0, slow = 0, far = 0, asked = false, hintT, zoomT;
const pv = $('p'), rc = document.createElement('canvas');
let ori = null, spot = null, style = 'ball', readyAt = 0, ratio = 3 / 4, say = 'Procurando sua foto…', tag = '', grid = true, zoomed = false, aim = null, aimed = false, last = null, pass = 0, before = null, flowAt = 0;
const near = document.createElement('canvas'), fc = document.createElement('canvas');
let lock = null, lost = 0, smooth = null, ideal = false, since = 0, auto = false, armed = true, said = 0, count = 0, prevBox = null, miss = 0, types = [], note = '';

async function camera() {
  stream?.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({ audio: false,
    video: { ...(onUltra ? { deviceId: { exact: ultra } } : { facingMode: facing }), width: { ideal: 4032 }, height: { ideal: 3024 } } });
  v.srcObject = stream; await v.play();
  track = stream.getVideoTracks()[0]; torch = false; sub = mark = result = lock = smooth = prevBox = null; ideal = false; types = []; resetTags();
  document.body.classList.toggle('front', facing === 'user');
  const c = track.getCapabilities?.() || {};
  $('torch').hidden = !c.torch;
  // Lente ultra-angular (0,5x), quando o Safari a lista.
  ultra ??= (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'videoinput' && /ultra/i.test(d.label) && !/front/i.test(d.label))?.deviceId;
  await setZoom(z);
  const auto = ['focusMode', 'exposureMode'].filter(k => c[k]?.includes('continuous')).map(k => ({ [k]: 'continuous' }));
  if (auto.length) track.applyConstraints({ advanced: auto }).catch(() => {});
}

function frame(maxSide) { crop(v, o, work, maxSide, dz, facing === 'user'); }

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
  $('zlabel').textContent = z.toFixed(1).replace('.', ',') + 'x';
  const marks = [...document.querySelectorAll('[data-z]')];
  marks[0].hidden = min > .5;
  const act = marks.filter(b => +b.dataset.z <= z + .01).at(-1) || marks[0];
  for (const b of marks) {
    const n = b === act ? z : +b.dataset.z;
    b.textContent = String(Math.round(n * 10) / 10).replace('.', ',') + 'x';
    b.classList.toggle('on', b === act);
  }
}

function hint(text, ms) {
  clearTimeout(hintT); $('hint').textContent = text; $('hint').hidden = !text;
  if (ms) hintT = setTimeout(() => hint(''), ms);
}

// Só sugere zoom com assunto confiável, muito pequeno e visto em 3 análises seguidas.
function zoomAdvice(s) {
  const area = s && !s.group && s.label !== 'destaque' ? s.w * s.h : null;
  if (area != null && area < .04 && s.score > .55) {
    // Como na referência: depois de alinhar, aproxima sozinho uma única vez, no máximo até 2x.
    if (++far > 2 && style === 'box' && aimed && !zoomed && z < 1.5 && !rec) {
      zoomed = true; hint('Assunto distante: ajustei o zoom', 2500);
      setZoom(Math.min(2, z * Math.sqrt(.09 / area)));
    } else if (far > 2 && zoomed) hint('Se quiser, aproxime mais com dois dedos', 2500);
  } else far = 0;
}

async function loadAI() {
  const { FilesetResolver, ObjectDetector } = await import(MP + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = delegate => ObjectDetector.createFromOptions(files,
    { baseOptions: { modelAssetPath: MODEL, delegate }, scoreThreshold: .4, maxResults: 8, runningMode: 'IMAGE' });
  detector = await make('GPU').catch(() => make('CPU'));
  // Se o Lite2 ficar lento neste aparelho, cai para o Lite0.
  loadAI.lite = () => ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL.replaceAll('lite2', 'lite0') },
    scoreThreshold: .4, maxResults: 8, runningMode: 'IMAGE' }).then(d => detector = d).catch(() => {});
  loadExtras(MP).then(m => note = m.cena && m.rosto ? '' : `Sem o modelo de ${m.cena ? 'rosto' : 'cena'}. `)
    .catch(() => note = 'Sem os modelos de cena e rosto. ');
}

function stopCount() { clearInterval(count); count = 0; $('count').hidden = true; }

function tick() {
  if (!on) return;
  const t0 = performance.now();
  if (!document.hidden && v.videoWidth) try {
    const oriAt = ori && { ...ori };
    frame(640);
    const t1 = performance.now();
    const dets = detector.detect(work).detections.map(d => ({
      label: d.categories[0].categoryName, score: d.categories[0].score,
      x: d.boundingBox.originX / work.width, y: d.boundingBox.originY / work.height,
      w: d.boundingBox.width / work.width, h: d.boundingBox.height / work.height }));
    if (performance.now() - t1 > 250 && ++slow === 4) loadAI.lite();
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
    // Nada encontrado: procura de novo no centro ampliado (assuntos pequenos ou distantes).
    if (!sub && !lock && ++pass % 3 === 0) {
      crop(v, o, near, 640, dz * 2, facing === 'user');
      sub = pickSubject(detector.detect(near).detections.map(d => ({
        label: d.categories[0].categoryName, score: d.categories[0].score,
        x: .25 + d.boundingBox.originX / near.width / 2, y: .25 + d.boundingBox.originY / near.height / 2,
        w: d.boundingBox.width / near.width / 2, h: d.boundingBox.height / near.height / 2 })));
    }
    // Suaviza a caixa do mesmo assunto.
    if (sub && last?.label === sub.label && Math.hypot(sub.x - last.x, sub.y - last.y) < .12)
      for (const k of ['x', 'y', 'w', 'h']) sub[k] = sub[k] * .6 + last[k] * .4;
    last = sub;
    sub = addFace(work, sub);
    tg.drawImage(work, 0, 0, 64, 64);
    const info = analyze(tg.getImageData(0, 0, 64, 64).data, sub);
    let type = vote(types, sceneType(sub, dets, sceneTags(work), info));
    if (lock && sub) type = sub.label === 'person' ? 'Retrato' : sceneType(sub);
    else if (type === 'Vários elementos' && dets.length > 1) sub = unite(dets);
    result = compose(sub, { ...info, type, roll }, result);
    if (!result.from) {
      const p = salient(tg.getImageData(0, 0, 64, 64).data);
      if (p) {
        type = 'Destaque'; sub = { label: 'destaque', score: .6, x: p.x - .08, y: p.y - .08, w: .16, h: .16 };
        result = compose(sub, { ...info, type, roll }, result);
      }
    }
    // Escolhe o ponto UMA vez (depois dos 3 s) e não troca mais.
    if (!aim && result.from && performance.now() >= readyAt) {
      aim = { x: clamp(.5 + result.from.x - result.to.x, .12, .88), y: clamp(.5 + result.from.y - result.to.y, .18, .7) };
      spot = ori && facing !== 'user' && innerHeight > innerWidth ? toWorld(aim, oriAt, fov(o.clientWidth / o.clientHeight, z)) : null;
    }
    if (aim) {
      result.tips = result.tips.filter(t => !/^(Mova|Incline para (cima|baixo)$)/.test(t));
      if (!aimed) result.ideal = false;
    }
    zoomAdvice(sub);
    // Estável = o assunto quase não se mexeu desde a última análise.
    const moved = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) + Math.abs((p.w ?? 0) - (q.w ?? 0));
    const cur = sub || result.from;
    // Só há captura automática com assunto confiável (ou referência na cena) e parado.
    const still = !!cur && !!prevBox && moved(cur, prevBox) < .05 && (!sub || sub.score > .5) && !miss && !(lock && !sub);
    prevBox = cur;
    // Suaviza a nota e usa margens diferentes para entrar e sair do "ideal".
    smooth = smooth == null ? result.score : smooth * .6 + result.score * .4;
    const was = ideal;
    ideal = !result.tips.length && (aim ? aimed : smooth >= (ideal ? 80 : 86));
    result.ideal = ideal;
    const now = performance.now();
    $('score').textContent = Math.round(smooth) + '/100';
    $('fill').style.width = smooth + '%';
    $('fill').style.background = ideal ? 'var(--ok)' : 'var(--g)';
    if (ideal !== was || now - said > 700) {
      said = now;
      tag = label(sub, type, sceneTags(work), tg.getImageData(0, 0, 64, 64).data);
      say = note + (ideal ? 'Pode fotografar!' : result.tips[0] || 'Enquadrando sua foto…');
    }
    if (performance.now() < readyAt || mode === 'video' || !ideal || !still || !auto || !$('gal').hidden) { stopCount(); if (!ideal) armed = true; }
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
  if (roll != null) {
    const a = -roll * Math.PI / 180, dx = Math.cos(a) * 55, dy = Math.sin(a) * 55, flat = Math.abs(roll) < 1.5;
    g.strokeStyle = g.fillStyle = flat ? '#5ee6a8' : '#fff'; g.lineWidth = flat ? 3 : 1.5;
    g.beginPath(); g.moveTo(W/2 - dx, H/2 - dy); g.lineTo(W/2 + dx, H/2 + dy);
    g.moveTo(W/2 - 80, H/2); g.lineTo(W/2 - 62, H/2); g.moveTo(W/2 + 62, H/2); g.lineTo(W/2 + 80, H/2); g.stroke();
    g.textAlign = 'center'; g.fillText(flat ? 'nivelado' : `${Math.round(Math.abs(roll))}°`, W/2, H/2 + 28);
  }
  if (!on || !result) return;
  if (aim && spot && ori) Object.assign(aim, project(spot, ori, fov(W / H, z)));
  const line = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
  const wait = readyAt - performance.now();
  if (wait > 0) {
    if (wait < 3001) { g.fillStyle = '#fff'; g.font = '200 80px system-ui'; g.textAlign = 'center'; g.fillText(Math.ceil(wait / 1000), W / 2, H / 2 - 30); }
    return;
  }
  if (grid) {
    g.lineWidth = 1; g.strokeStyle = '#fff5';
    for (const k of [1/3, 2/3]) { line(W * k, 0, W * k, H); line(0, H * k, W, H * k); }
  }
  if (lock && sub) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(sub.x * W, sub.y * H, sub.w * W, sub.h * H); }
  if (aim) aimed = Math.max(Math.abs(aim.x - .5), Math.abs(aim.y - .5)) < (aimed ? .08 : .05);
  const ok = aim ? aimed : result.ideal, color = ok ? '#32d74b' : '#ffd60a';
  const cx = W / 2, cy = H / 2;
  if (style === 'ball') {
    let text = say;
    g.strokeStyle = aim && !aimed ? '#fff' : color; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, 24, 0, 7); g.stroke();
    if (aim && !aimed) {
      const x = clamp(aim.x, .08, .92) * W, y = clamp(aim.y, .1, .9) * H;
      g.fillStyle = '#ffd60a'; g.beginPath(); g.arc(x, y, 17, 0, 7); g.fill();
      g.setLineDash([4, 6]); line(cx, cy, x, y); g.setLineDash([]);
      text = direction(aim);
    }
    if ($('msg').textContent !== text) $('msg').textContent = text;
    $('msg').style.color = color;
    return;
  }
  g.strokeStyle = color; g.lineWidth = 2.5;
  line(cx - 13, cy, cx + 13, cy); line(cx, cy - 13, cx, cy + 13);
  let ly = cy + H * .13, text = say;
  if (aim && !aimed) {
    // Quadro a ser levado até a cruz.
    const x = clamp(aim.x, .16, .84) * W, y = clamp(aim.y, .15, .82) * H, bw = W * .28, bh = H * .26;
    g.lineWidth = 4; g.shadowColor = color; g.shadowBlur = 12;
    g.beginPath(); g.roundRect ? g.roundRect(x - bw/2, y - bh/2, bw, bh, 14) : g.rect(x - bw/2, y - bh/2, bw, bh); g.stroke();
    g.shadowBlur = 0; g.lineWidth = 3; g.setLineDash([7, 7]); line(cx, cy, x, y); g.setLineDash([]);
    ly = y + bh / 2 + 20;
    text = direction(aim);
  }
  if (tag) {
    const s = (ok ? '● ' : '') + tag; g.font = '600 14px system-ui'; g.textAlign = 'center';
    const tw = g.measureText(s).width + 22, lx = aim && !aimed ? clamp(aim.x, .16, .84) * W : cx;
    g.fillStyle = '#0009'; g.fillRect(lx - tw / 2, ly - 14, tw, 28);
    g.fillStyle = color; g.fillText(s, lx, ly + 5);
  }
  if ($('msg').textContent !== text) $('msg').textContent = text;
  $('msg').style.color = color;
}

function direction(p) {
  const dx = p.x - .5, dy = p.y - .5;
  return 'Mova o celular para ' + (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'a direita' : 'a esquerda') : (dy > 0 ? 'baixo' : 'cima'));
}

const fail = e => { $('start').hidden = false; $('err').textContent =
  e.name === 'NotAllowedError' ? 'Câmera bloqueada. Libere em Ajustes > Safari > Câmera e tente de novo.' : 'Não foi possível abrir a câmera: ' + e.message; };

$('go').onclick = async () => {
  // Nível: o iOS exige pedir permissão durante um toque.
  try {
    if ((await DeviceMotionEvent.requestPermission?.() ?? 'granted') === 'granted' && /iPhone|iPad/.test(navigator.userAgent))
      addEventListener('devicemotion', e => {
        const a = e.accelerationIncludingGravity; if (a?.x == null) return;
        let now = Math.atan2(a.x, -a.y) * 180 / Math.PI;
        now -= 90 * Math.round(now / 90); // vale em pé e deitado
        roll = Math.abs(a.z) > 8 ? null : roll == null || Math.abs(now - roll) > 30 ? now : roll * .85 + now * .15;
      });
  } catch {}
  try {
    if ((await DeviceOrientationEvent.requestPermission?.() ?? 'granted') === 'granted')
      addEventListener('deviceorientation', e => { if (e.beta != null && e.alpha != null) ori = { alpha: e.alpha, beta: e.beta, gamma: e.gamma }; });
  } catch {}
  try { await camera(); $('start').hidden = true; } catch (e) { fail(e); }
};
// 'ball' = botão IA (bolinha); 'box' = botão Analisar cena (cruz e quadro).
async function setAI(kind) {
  on = !(on && style === kind); style = kind;
  clearTimeout(timer); stopCount();
  result = mark = lock = smooth = sub = prevBox = aim = null; ideal = zoomed = aimed = false; since = 0; types = []; tag = '';
  resetTags();
  $('ai').textContent = on && kind === 'ball' ? '✕' : 'IA';
  $('ai').classList.toggle('on', on && kind === 'ball');
  $('scan').textContent = on && kind === 'box' ? '✕ Fechar análise' : '✛ Analisar cena';
  $('scan').classList.toggle('on', on && kind === 'box');
  $('score').textContent = ''; say = 'Analisando a cena…';
  $('msg').textContent = on ? say : 'Toque em IA ou em Analisar cena';
  if (!on) return;
  readyAt = Infinity;
  if (!detector) {
    $('msg').textContent = 'Baixando a IA (só na primeira vez)…';
    try { await (loadAI.p ||= loadAI()); }
    catch (e) { loadAI.p = null; on = false; $('msg').textContent = 'Não carregou a IA. Verifique a internet e toque de novo.'; return; }
  }
  if (!on) return;
  readyAt = performance.now() + 3000; // 3 s para a IA olhar a cena antes de orientar
  clearTimeout(timer); tick();
}
$('ai').onclick = () => setAI('ball');
$('scan').onclick = () => setAI('box');

// Proporção: a foto e o vídeo saem exatamente como o visor.
function layout() {
  const s = $('stage'), w = Math.min(s.clientWidth, s.clientHeight * ratio);
  $('view').style.width = w + 'px'; $('view').style.height = w / ratio + 'px';
}
$('ratio').onclick = () => {
  if (rec) return;
  const list = [['4:3', 3/4], ['16:9', 9/16], ['3:4', 4/3]];
  const [name, r] = list[(list.findIndex(x => x[0] === $('ratio').textContent) + 1) % 3];
  $('ratio').textContent = name; ratio = r; stopCount(); aim = result = prevBox = null; layout();
};
new ResizeObserver(layout).observe($('stage'));
$('flip').onclick = () => { if (rec) return; z = 1; onUltra = false; stopCount(); facing = facing === 'user' ? 'environment' : 'user'; camera().catch(fail); };
$('torch').onclick = () => track.applyConstraints({ advanced: [{ torch: torch = !torch }] });
function addMedia(blob, ext) {
  const file = new File([blob], `smartcam-${Date.now()}.${ext}`, { type: blob.type });
  const el = document.createElement(ext === 'jpg' ? 'img' : 'video');
  el.src = URL.createObjectURL(blob);
  if (ext !== 'jpg') Object.assign(el, { muted: true, playsInline: true, controls: false, preload: 'metadata' });
  el.style.cssText = 'width:100%;aspect-ratio:3/4;object-fit:cover';
  el.onclick = () => navigator.canShare?.({ files: [file] }) ? navigator.share({ files: [file] }).catch(() => {}) : window.open(el.src);
  $('thumbs').prepend(el);
  if (ext === 'jpg') $('open').style.backgroundImage = `url(${el.src})`;
  else $('open').textContent = '▶';
}

$('shot').onclick = async () => {
  if (!v.videoWidth) return;
  if (mode === 'video') {
    if (rec) {
      const r = rec; rec = null; $('shot').style.background = '#f33';
      const blob = await r.stop();
      addMedia(blob, blob.type.includes('mp4') ? 'mp4' : 'webm'); hint('Vídeo salvo na galeria', 2000);
      $('zlabel').textContent = z.toFixed(1).replace('.', ',') + 'x';
    } else try {
      crop(v, o, rc, 1280, dz, facing === 'user');
      rec = await record(rc); recAt = Date.now(); $('shot').style.background = '#fff';
      if (rec.mudo) hint('Gravando sem áudio (microfone não liberado)', 3000);
    } catch (e) { hint('Este Safari não conseguiu gravar: ' + e.message, 4000); }
    return;
  }
  frame(4096);
  const out = document.createElement('canvas');
  const blur = mode === 'retrato' && portrait(work, out);
  o.animate([{ background: '#fff' }, { background: '#fff0' }], 250);
  (blur ? out : work).toBlob(b => addMedia(b, 'jpg'), 'image/jpeg', .92);
};

// Prévia do retrato e quadros do vídeo.
let lastP = 0;
function live(t) {
  requestAnimationFrame(live);
  if (!v.videoWidth || document.hidden) return;
  // A bolinha acompanha a cena entre uma análise e outra.
  if (on && aim && !spot && t - flowAt > 66) {
    crop(v, o, fc, 64, dz, facing === 'user');
    const now = fc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fc.width, fc.height);
    if (before && before.width === now.width && t - flowAt < 250) {
      const m = shift(before.data, now.data, now.width, now.height);
      aim.x += m.x; aim.y += m.y;
      if (m.x || m.y || t - (before.at || 0) > 600) { before = now; before.at = t; }
    } else { before = now; before.at = t; }
    flowAt = t;
  }
  if (rec) {
    crop(v, o, rc, 1280, dz, facing === 'user');
    const s = Math.floor((Date.now() - recAt) / 1000);
    $('zlabel').textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}  ${z.toFixed(1)}x`;
  }
  if (mode === 'retrato' && t - lastP > 80) {
    lastP = t; frame(720);
    if (portrait(work, pv)) pv.hidden = false;
  }
}
requestAnimationFrame(live);

for (const b of document.querySelectorAll('[data-mode]')) b.onclick = async () => {
  if (rec) return;
  mode = b.dataset.mode; pv.hidden = true; stopCount();
  document.querySelectorAll('[data-mode]').forEach(x => x.style.color = x === b ? 'var(--g)' : '#fff');
  $('shot').style.background = mode === 'video' ? '#f33' : '#fff';
  $('auto').style.visibility = mode === 'video' ? 'hidden' : '';
  if (mode === 'retrato') {
    hint('Carregando modo retrato…');
    try { await loadPortrait(MP); hint('Retrato: funciona melhor com pessoas', 2500); }
    catch { hint('Modo retrato não carregou. Verifique a internet.', 3000); }
  }
};

$('auto').onclick = () => { auto = !auto; stopCount(); armed = true; $('auto').textContent = auto ? 'Auto: ligado' : 'Auto: desligado'; };

gestures(o, {
  pinch: k => { if (!track) return; clearTimeout(zoomT); setZoom(z * k); prevBox = null; stopCount(); },
  tap: e => {
    if (!on) return;
    if (count) { stopCount(); armed = false; return; }
    lock = lock ? null : { x: e.offsetX / o.clientWidth, y: e.offsetY / o.clientHeight };
    lost = 0; result = mark = smooth = aim = null; ideal = aimed = false; // toque = escolher outro ponto
  }
});
for (const b of document.querySelectorAll('[data-z]')) b.onclick = () => { if (!track) return; prevBox = null; stopCount(); setZoom(+b.dataset.z); };
$('gridb').onclick = () => { grid = !grid; $('gridb').style.color = grid ? 'var(--g)' : '#fff'; };
$('open').onclick = () => $('gal').hidden = false;
$('close').onclick = () => $('gal').hidden = true;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && stream && track.readyState === 'ended') camera().catch(fail);
});
draw();
navigator.serviceWorker?.register('sw.js');
