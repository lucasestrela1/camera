// Compara vários enquadramentos e escolhe o melhor. d = {from, to, box?, kind?, name}
export function improve(d, map) {
  if (!d || d.name === 'reflexo') return d;
  const h = map?.skyline ?? null, horizon = !d.kind && !d.box && d.from.x === .5 && d.to.x === .5;
  const xs = horizon ? [.5] : [1/3, .5, 2/3];
  const ys = horizon ? [1/3, 2/3] : d.kind === 'pessoa' ? [.3, 1/3, .4] : d.kind === 'veículo' ? [.5, .58, 2/3] : [1/3, .5, 2/3];
  let best = d.to, top = -Infinity;
  for (const x of xs) for (const y of ys) {
    const dx = x - d.from.x, dy = y - d.from.y;
    let s = -.9 * Math.hypot(dx, dy) - .6 * Math.hypot(x - d.to.x, y - d.to.y); // pouco movimento e perto da regra
    const b = d.box;
    if (b && b.w < .95 && b.h < .95) // não cortar o assunto
      s -= 4 * [-(b.x + dx), b.x + b.w + dx - 1, -(b.y + dy), b.y + b.h + dy - 1].reduce((n, v) => n + Math.max(0, v), 0);
    if (h != null && !horizon) { // horizonte num terço, nunca no meio
      const h2 = h + dy;
      if (h2 > 0 && h2 < 1) s += .25 - Math.min(.25, 1.2 * Math.min(Math.abs(h2 - 1/3), Math.abs(h2 - 2/3))) - (Math.abs(h2 - .5) < .06 ? .2 : 0);
    }
    if (b && b.w < .3 && ((d.from.x < .45 && x < .5) || (d.from.x > .55 && x > .5))) s += .1; // respiro do lado vazio
    if (s > top) { top = s; best = { x, y }; }
  }
  // Se já está quase lá, não manda mexer à toa.
  return { ...d, to: Math.hypot(best.x - d.from.x, best.y - d.from.y) < .1 ? { ...d.from } : best };
}
