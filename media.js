// Recorte com zoom, modo retrato, gravação e gestos.
let seg, loading;
const tmp = () => document.createElement('canvas');
const small = tmp(), mid = tmp(), mask = tmp(), person = tmp();

export function crop(v, view, out, maxSide, dz, mirror) {
  const vw = v.videoWidth, vh = v.videoHeight, ar = view.clientWidth / view.clientHeight;
  const cw = Math.min(vw, vh * ar) / dz, ch = Math.min(vh, vw / ar) / dz, k = Math.min(1, maxSide / Math.max(cw, ch));
  const w = Math.round(cw * k / 2) * 2, h = Math.round(ch * k / 2) * 2;
  if (out.width !== w || out.height !== h) { out.width = w; out.height = h; }
  const g = out.getContext('2d');
  g.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? w : 0, 0);
  g.drawImage(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, w, h);
}

export const loadPortrait = MP => loading ||= (async () => {
  const lib = await import(MP + '/vision_bundle.mjs');
  const files = await lib.FilesetResolver.forVisionTasks(MP + '/wasm');
  seg = await lib.ImageSegmenter.createFromOptions(files, { runningMode: 'IMAGE', outputConfidenceMasks: true,
    baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite' } });
})().catch(e => { loading = null; throw e; });

function draw(c, src, w, h, mode) {
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  g.globalCompositeOperation = mode || 'copy'; g.drawImage(src, 0, 0, w, h);
  return g;
}

// Fundo desfocado por redução (o Safari não tem ctx.filter) e pessoa nítida por cima.
export function portrait(src, out) {
  if (!seg) return false;
  const w = src.width, h = src.height;
  seg.segment(src, r => {
    const m = r.confidenceMasks.at(-1), a = m.getAsFloat32Array();
    mask.width = m.width; mask.height = m.height;
    const img = new ImageData(m.width, m.height);
    for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = Math.max(0, Math.min(1, (a[i] - .25) * 2)) * 255;
    mask.getContext('2d').putImageData(img, 0, 0);
  });
  draw(mid, src, Math.ceil(w / 6), Math.ceil(h / 6));
  draw(small, mid, Math.ceil(w / 18), Math.ceil(h / 18));
  draw(mid, small, Math.ceil(w / 6), Math.ceil(h / 6));
  draw(person, src, w, h); draw(person, mask, w, h, 'destination-in');
  draw(out, mid, w, h); draw(out, person, w, h, 'source-over');
  return true;
}

export async function record(canvas) {
  const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
  const stream = canvas.captureStream(30);
  mic?.getAudioTracks().forEach(t => stream.addTrack(t));
  const type = ['video/mp4', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 6e6 } : {}), parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const done = new Promise(ok => rec.onstop = () => {
    stream.getTracks().forEach(t => t.stop()); ok(new Blob(parts, { type: rec.mimeType }));
  });
  rec.start();
  return { mudo: !mic, stop: () => { rec.stop(); return done; } };
}

export function gestures(el, { tap, pinch }) {
  const p = new Map(); let dist = 0, moved = false;
  const d = () => { const [a, b] = [...p.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  el.onpointerdown = e => {
    el.setPointerCapture(e.pointerId);
    if (!p.size) moved = false;
    p.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (p.size === 2) { dist = d(); moved = true; }
  };
  el.onpointermove = e => {
    const q = p.get(e.pointerId); if (!q) return;
    if (Math.hypot(e.clientX - q.x, e.clientY - q.y) > 10) moved = true;
    if (p.size < 2) return;
    p.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const n = d(); if (dist) pinch(n / dist); dist = n;
  };
  el.onpointerup = el.onpointercancel = e => {
    p.delete(e.pointerId); dist = 0;
    if (!p.size && !moved && e.type === 'pointerup') tap(e);
  };
}
