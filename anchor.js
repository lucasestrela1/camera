// Prende o ponto escolhido ao mundo real usando a orientação do iPhone (fórmulas W3C).
function matrix({ alpha, beta, gamma }) {
  const r = Math.PI / 180, a = alpha * r, b = beta * r, g = gamma * r;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  return [[cA*cG - sA*sB*sG, -cB*sA, cA*sG + cG*sA*sB],
          [cG*sA + cA*sB*sG,  cA*cB, sA*sG - cA*cG*sB],
          [-cB*sG, sB, cB*cG]];
}
// Metade do campo de visão (tangente), aproximado para a câmera principal do iPhone.
export function fov(aspect, zoom) {
  const v = aspect <= .75 ? .67 : .5 / aspect;
  return { h: v * aspect / zoom, v: v / zoom };
}
export function toWorld(p, o, f) {
  const d = [(p.x - .5) * 2 * f.h, (.5 - p.y) * 2 * f.v, -1];
  return matrix(o).map(row => row[0]*d[0] + row[1]*d[1] + row[2]*d[2]);
}
export function project(w, o, f) {
  const m = matrix(o), [x, y, z] = [0, 1, 2].map(i => m[0][i]*w[0] + m[1][i]*w[1] + m[2][i]*w[2]);
  const k = Math.max(-z, .1); // ponto atrás da câmera: fica preso na borda
  return { x: .5 + x / k / (2 * f.h), y: .5 - y / k / (2 * f.v) };
}
