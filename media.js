// Recorte com zoom, gravação e gestos.
export function crop(v, view, out, maxSide, dz, mirror, keep) {
  const vw = v.videoWidth, vh = v.videoHeight, ar = view.clientWidth / view.clientHeight;
  const cw = Math.min(vw, vh * ar) / dz, ch = Math.min(vh, vw / ar) / dz, k = Math.min(1, maxSide / Math.max(cw, ch));
  const w = keep ? out.width : Math.round(cw * k / 2) * 2, h = keep ? out.height : Math.round(ch * k / 2) * 2;
  if (out.width !== w || out.height !== h) { out.width = w; out.height = h; }
  const g = out.getContext('2d');
  g.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? w : 0, 0);
  g.drawImage(v, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, w, h);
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
