// Nome curto da cena, só com o que os modelos ou as cores mostram.
const OBJ = { person:'pessoa', dog:'cachorro', cat:'gato', bird:'pássaro', horse:'cavalo', car:'carro', motorcycle:'moto', bicycle:'bicicleta', boat:'barco', cup:'xícara', bottle:'garrafa', chair:'cadeira', 'potted plant':'planta', 'cell phone':'celular', laptop:'notebook', pizza:'pizza', cake:'bolo', 'dining table':'mesa', tv:'tela', book:'livro' };
const TAGS = { seashore:'praia', sandbar:'praia', lakeside:'lago', alp:'montanhas', valley:'vale', cliff:'penhasco', promontory:'costa', volcano:'vulcão', church:'igreja', palace:'palácio', monastery:'mosteiro', castle:'castelo', library:'biblioteca', restaurant:'restaurante', 'suspension bridge':'ponte', pier:'píer' };

// Muitos pixels alaranjados na parte de cima e do meio indicam pôr ou nascer do sol.
export function isSunset(px) {
  let n = 0; const total = 64 * 44;
  for (let i = 0; i < total; i++) { const r = px[i*4], g = px[i*4+1], b = px[i*4+2]; if (r > 150 && r > g * 1.25 && g > b * 1.05) n++; }
  return n / total > .08;
}

export function label(sub, type, tags, px) {
  if (sub?.group && sub.label === 'person') return 'grupo de pessoas';
  if (sub && OBJ[sub.label]) return OBJ[sub.label];
  const outdoor = !sub || sub.label === 'destaque';
  if (outdoor && isSunset(px)) return 'luz de pôr do sol';
  const tag = tags.find(t => t.score > .2 && TAGS[t.name]);
  return tag ? TAGS[tag.name] : ({ 'Destaque': 'ponto de destaque', 'Arquitetura': 'fachada', 'Sem assunto evidente': 'cena' })[type] || type.toLowerCase();
}
