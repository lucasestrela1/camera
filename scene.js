// Modelos extras, independentes: se um falhar, o resto continua.
const M = 'https://storage.googleapis.com/mediapipe-models/';
let cls, face, tags = [], last = 0;

export async function loadExtras(MP) {
  const lib = await import(MP + '/vision_bundle.mjs');
  const files = await lib.FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = (T, path, extra) => T.createFromOptions(files,
    { baseOptions: { modelAssetPath: M + path }, runningMode: 'IMAGE', ...extra }).catch(() => null);
  [cls, face] = await Promise.all([
    make(lib.ImageClassifier, 'image_classifier/efficientnet_lite0/float32/1/efficientnet_lite0.tflite', { maxResults: 5 }),
    make(lib.FaceDetector, 'face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite')]);
  return { cena: !!cls, rosto: !!face };
}

export function resetTags() { tags = []; last = 0; }

export function sceneTags(img) {
  if (cls && performance.now() - last > 1500) {
    last = performance.now();
    try { tags = cls.classify(img).classifications[0].categories.map(c => ({ name: c.categoryName, score: c.score })); } catch { tags = []; }
  }
  return tags;
}

// Acrescenta olhos e topo do rosto à pessoa escolhida.
export function addFace(img, sub) {
  if (!face || sub?.label !== 'person' || sub.group) return sub;
  try {
    for (const f of face.detect(img).detections) {
      const [a, b, nose] = f.keypoints, x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      if (x > sub.x && x < sub.x + sub.w && y > sub.y && y < sub.y + sub.h)
        {
        const turn = (nose.x - x) / (Math.abs(a.x - b.x) || 1); // cabeça virada de lado
        return { ...sub, eyes: { x, y }, gaze: Math.abs(turn) > .4 ? Math.sign(turn) : 0, faceTop: f.boundingBox.originY / img.height };
      }
    }
  } catch {}
  return sub;
}
