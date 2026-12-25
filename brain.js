// Decide UMA composição a partir de vários quadros. Sem certeza, não inventa.
const PT = 'pessoa,bicicleta,carro,moto,avião,ônibus,trem,caminhão,barco,semáforo,hidrante,placa,parquímetro,banco,pássaro,gato,cachorro,cavalo,ovelha,vaca,elefante,urso,zebra,girafa,mochila,guarda-chuva,bolsa,gravata,mala,frisbee,esquis,snowboard,bola,pipa,taco,luva,skate,prancha,raquete,garrafa,taça,copo,garfo,faca,colher,tigela,banana,maçã,sanduíche,laranja,brócolis,cenoura,cachorro-quente,pizza,rosquinha,bolo,cadeira,sofá,planta,cama,mesa,vaso sanitário,tv,notebook,mouse,controle,teclado,celular,micro-ondas,forno,torradeira,pia,geladeira,livro,relógio,vaso,tesoura,pelúcia,secador,escova de dentes'.split(',');
const NAMES = Object.fromEntries('person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,dining table,toilet,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,hair drier,toothbrush'.split(',').map((n, i) => [n, PT[i]]));
const third = v => v < .42 ? 1/3 : v > .58 ? 2/3 : .5;
const mid = a => a.sort((x, y) => x - y)[a.length >> 1];

function subject(frames) {
  const groups = [];
  for (const dets of frames) {
    const people = dets.filter(d => d.label === 'person' && d.w * d.h > .02);
    let list = dets.filter(d => NAMES[d.label] && d.w * d.h > .006);
    if (people.length > 1) {
      const x = Math.min(...people.map(d => d.x)), y = Math.min(...people.map(d => d.y));
      list = [...list.filter(d => d.label !== 'person'), { label: 'group', x, y, score: Math.max(...people.map(d => d.score)),
        w: Math.max(...people.map(d => d.x + d.w)) - x, h: Math.max(...people.map(d => d.y + d.h)) - y }];
    }
    for (const d of list) {
      const g = groups.find(g => (g[0].label === 'group') === (d.label === 'group') && Math.hypot(g[0].x + g[0].w/2 - d.x - d.w/2, g[0].y + g[0].h/2 - d.y - d.h/2) < .2);
      g ? g.push(d) : groups.push([d]);
    }
  }
  let best = null, top = 0;
  for (const g of groups) {
    const d = {}; for (const k of ['x', 'y', 'w', 'h', 'score']) d[k] = mid(g.map(e => e[k]));
    // Só vale o que apareceu na maioria dos quadros, com boa confiança.
    if (g.length < frames.length * .5 || d.score < .4) continue;
    const labels = g.map(e => e.label), label = labels.sort((a, b) => labels.filter(l => l === b).length - labels.filter(l => l === a).length)[0];
    const s = d.score * Math.sqrt(d.w * d.h) * (1 - Math.hypot(d.x + d.w/2 - .5, d.y + d.h/2 - .5)) * (/person|group/.test(label) ? 1.8 : 1);
    if (s > top) { top = s; best = { ...d, label }; }
  }
  return best;
}

// Pôr do sol: centro dos pixels alaranjados. Horizonte: linha horizontal que cruza o quadro.
function scenery(px, N = 64) {
  let x = 0, y = 0, n = 0, row = null, best = 0;
  for (let i = 0; i < N * N * .75; i++) {
    const r = px[i*4], g = px[i*4+1], b = px[i*4+2];
    if (r > 150 && r > g * 1.25 && g > b * 1.05) { x += i % N; y += i / N | 0; n++; }
  }
  const lum = i => .299 * px[i*4] + .587 * px[i*4+1] + .114 * px[i*4+2];
  for (let r = 12; r < N - 12; r++) {
    let hits = 0, sum = 0;
    for (let c = 0; c < N; c++) { const d = Math.abs(lum((r+1)*N+c) - lum((r-1)*N+c)); if (d > 25) hits++; sum += d; }
    if (hits > N * .75 && sum > best) { best = sum; row = r / N; }
  }
  // Cor alaranjada só é pôr do sol se também houver horizonte abaixo dela (parede e madeira não contam).
  if (row != null && n > N * N * .06 && y / n / N < row) return { name: 'pôr do sol', from: { x: x / n / N, y: y / n / N }, to: { x: .5, y: .4 } };
  return row == null ? null : { name: 'horizonte', from: { x: .5, y: row }, to: { x: .5, y: row < .5 ? 1/3 : 2/3 } };
}

import { salient } from './tracker.js';

export function decide(frames, px, place) {
  const s = subject(frames);
  if (!s) {
    const c = scenery(px);
    if (c) return { ...c, name: place || c.name };
    const p = salient(px); // algo que se destaca pela cor, antes de pedir o toque
    return p && { name: 'destaque', from: p, to: { x: third(p.x), y: third(p.y) } };
  }
  const person = /person|group/.test(s.label), area = s.w * s.h;
  const from = { x: s.x + s.w/2, y: person ? s.y + Math.min(s.h * .18, .12) : s.y + s.h/2 };
  const center = s.label === 'group' || area > .2;
  return { name: s.label === 'group' ? 'grupo' : s.score < .55 ? 'objeto' : NAMES[s.label], area, from,
    to: { x: center ? .5 : third(from.x), y: person ? .34 : area > .12 ? .5 : third(from.y) } };
}
