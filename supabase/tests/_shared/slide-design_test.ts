import { assertEquals } from 'jsr:@std/assert@1';

import { normalizeSlide, sanitizeIconPath, type PlanSlide } from '../../functions/_shared/reference-plan.ts';
import {
  aplicarDesenho, aplicarGrafismos, aplicarSobreposicao, capacidade, limiteDeEdicao, naZonaLivre, schemaDoDesenho,
  type PatchDaPlanta, type PatchDeBloco, type PatchDeGrafismo,
} from '../../functions/_shared/slide-design.ts';

const plano: PlanSlide = {
  papel: 'miolo',
  fundo: '#f4efe6',
  blocos: [
    { id: 'b1', papel: 'foto', x: 50, y: 10, l: 45, a: 80 },
    { id: 'b2', papel: 'manchete', x: 6, y: 20, l: 40, a: 10, tamanho: 6, max_caracteres: 30, cor: '#111111' },
    { id: 'b3', papel: 'texto', x: 6, y: 40, l: 40, a: 30, tamanho: 3.4, max_caracteres: 160 },
  ],
  grafismos: [
    { tipo: 'linha', pontos: [{ x: 6, y: 80 }, { x: 40, y: 80 }], cor: '#111111', espessura: 0.3, tracejado: 'solido' },
  ],
};
const textos = { b2: 'Durma melhor', b3: 'Cães dormem até 14 horas por dia e isso é saúde.' };

const bloco = (extra: Partial<PatchDeBloco>): PatchDeBloco => ({
  acao: 'alterar', id: '', papel: 'manter', texto: '', x: -1, y: -1, l: -1, a: -1, tamanho: -1, peso: -1,
  alinhamento: 'manter', cor: '', fundo: '', raio: -1, caixa_alta: 'manter', sublinhado: 'manter', fonte: 'manter', camada: 'manter',
  ...extra,
});
const grafismo = (extra: Partial<PatchDeGrafismo>): PatchDeGrafismo => ({
  acao: 'acrescentar', indice: -1, tipo: 'manter', pontos: [], x: -1, y: -1, l: -1, a: -1, cor: '', espessura: -1,
  tracejado: 'manter', ponta_inicial: 'manter', ponta_final: 'manter', preenchimento: '', raio: -1, d: '', cheio: 'manter',
  ...extra,
});
const patch = (extra: Partial<PatchDaPlanta>): PatchDaPlanta => ({
  resumo: '', blocos: [], grafismos: [], foto: 'manter', image_brief: '', foto_marca: 0, fora_do_alcance: '', ...extra,
});
const aplicar = (p: Partial<PatchDaPlanta>, extra: { tolerante?: boolean; imagens?: number; temFoto?: boolean } = {}) =>
  aplicarDesenho({ plano, textos, patch: patch(p), ...extra });

// ── Ícone: só caminho SVG puro ───────────────────────────────────────────────

Deno.test('ícone: aceita caminho SVG com comandos e números, inclusive arco e expoente', () => {
  assertEquals(sanitizeIconPath('M12 2 L22 22 H2 Z'), 'M12 2 L22 22 H2 Z');
  assertEquals(sanitizeIconPath('m4,4\n  a8 8 0 1 0 16 0z'), 'm4,4 a8 8 0 1 0 16 0z');
  assertEquals(sanitizeIconPath('M1e1 2L3 4'), 'M1e1 2L3 4');
});

Deno.test('ícone: recusa marcação, url, entidade, letra solta e caminho que não começa com M', () => {
  for (const ruim of [
    'M0 0"/><script>alert(1)</script>',
    'M0 0 url(#x)',
    'M0 0 &lt;',
    'M0 0 e 5',
    'L0 0 L1 1',
    'M0',
    '',
    'M0 0 ' + '1 '.repeat(500),
    'M0 0 L99999 1',
    42,
  ]) {
    assertEquals(sanitizeIconPath(ruim), null, String(ruim).slice(0, 30));
  }
});

Deno.test('ícone: a leitura do post e a planta guardada aceitam ícone desenhado em vetor (13/11/2026)', () => {
  const cru = { papel: 'miolo', fundo: '#fff', blocos: [{ papel: 'forma', x: 0, y: 0, l: 10, a: 10, fundo: '#000' }],
    grafismos: [{ tipo: 'icone', x: 5, y: 5, l: 10, a: 10, cor: '#000', espessura: 0.4, tracejado: 'solido', d: 'M2 2L22 22' }] };
  assertEquals(normalizeSlide(cru, 0, 1, []).grafismos?.[0].tipo, 'icone');
  assertEquals(normalizeSlide(cru, 0, 1, [], { origem: 'guardada' }).grafismos?.[0].tipo, 'icone');
  // desenho que não é caminho SVG puro continua recusado
  const sujo = { ...cru, grafismos: [{ ...cru.grafismos[0], d: '<script>' }] };
  assertEquals(normalizeSlide(sujo, 0, 1, []).grafismos, undefined);
});

// ── Schema compatível com saída estruturada ──────────────────────────────────

Deno.test('schema: estrito, sem minItems nem campos opcionais', () => {
  const texto = JSON.stringify(schemaDoDesenho(['manter', 'trocar']));
  assertEquals(texto.includes('minItems'), false);
  assertEquals(texto.includes('maxItems'), false);
  const visita = (no: unknown) => {
    if (!no || typeof no !== 'object') return;
    const o = no as { type?: string; properties?: Record<string, unknown>; required?: string[]; items?: unknown };
    if (o.type === 'object') {
      assertEquals(Object.keys(o.properties ?? {}).sort(), [...(o.required ?? [])].sort());
      Object.values(o.properties ?? {}).forEach(visita);
    }
    if (o.items) visita(o.items);
  };
  visita(schemaDoDesenho(['manter']));
});

// ── Patch na planta ──────────────────────────────────────────────────────────

Deno.test('patch: o que o pedido não cita fica idêntico', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b2', tamanho: 7 })] });
  assertEquals(r.erro, undefined);
  assertEquals(r.plano!.blocos[0], plano.blocos[0]);
  assertEquals(r.plano!.blocos[2], plano.blocos[2]);
  assertEquals(r.plano!.grafismos, plano.grafismos);
  assertEquals(r.textos, textos);
  assertEquals(r.plano!.blocos[1].tamanho, 7);
  assertEquals(r.mudou, true);
});

Deno.test('patch: caixa fora do slide é trazida para dentro', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b2', x: 90, l: 40 })] });
  assertEquals(r.erro, undefined);
  const b2 = r.plano!.blocos[1];
  assertEquals(b2.x + b2.l <= 100, true);
});

Deno.test('patch: texto que não cabe na caixa nova volta com o motivo', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b3', a: 5 })] });
  assertEquals(r.erro?.includes('não cabe na caixa nova'), true);
});

Deno.test('patch: bloco novo de texto nasce com o limite do que cabe e precisa de texto', () => {
  const r = aplicar({ blocos: [bloco({ acao: 'acrescentar', papel: 'rotulo', x: 6, y: 8, l: 30, a: 6, texto: 'Saúde do pet' })] });
  assertEquals(r.erro, undefined);
  const novo = r.plano!.blocos.find((b) => b.id === 'b4')!;
  assertEquals(novo.papel, 'rotulo');
  assertEquals(novo.max_caracteres, capacidade(novo));
  assertEquals(r.textos!.b4, 'Saúde do pet');
  assertEquals(typeof aplicar({ blocos: [bloco({ acao: 'acrescentar', papel: 'rotulo', x: 6, y: 8, l: 30, a: 6 })] }).erro, 'string');
});

Deno.test('patch: remover bloco tira o texto dele', () => {
  const r = aplicar({ blocos: [bloco({ acao: 'remover', id: 'b3' })] });
  assertEquals(r.plano!.blocos.map((b) => b.id), ['b1', 'b2']);
  assertEquals(r.textos, { b2: 'Durma melhor' });
  assertEquals(aplicar({ blocos: [bloco({ acao: 'remover', id: 'b9' })] }).erro?.includes('não existe'), true);
});

Deno.test('patch: texto em cima de outro texto volta com o motivo', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b2', y: 42 })] });
  assertEquals(r.erro?.includes('um em cima do outro'), true);
});

Deno.test('patch: forma de cor nova vai para trás do texto que encosta nela', () => {
  const r = aplicar({ blocos: [bloco({ acao: 'acrescentar', papel: 'forma', x: 4, y: 18, l: 44, a: 14, fundo: '#ffd400' })] });
  assertEquals(r.erro, undefined);
  const ordem = r.plano!.blocos.map((b) => b.id);
  assertEquals(ordem.indexOf('b4') < ordem.indexOf('b2'), true);
  assertEquals(typeof aplicar({ blocos: [bloco({ acao: 'acrescentar', papel: 'forma', x: 4, y: 18, l: 4, a: 4 })] }).erro, 'string');
});

Deno.test('patch: faixa de cor sobre a foto volta com o motivo', () => {
  const r = aplicar({ blocos: [bloco({ acao: 'acrescentar', papel: 'forma', x: 50, y: 10, l: 45, a: 50, fundo: '#000000' })] });
  assertEquals(r.erro?.includes('cobriria boa parte da foto'), true);
});

Deno.test('patch: seta nova que atravessa o texto volta; a que sai da borda passa', () => {
  const cruza = aplicar({ grafismos: [grafismo({ tipo: 'linha', pontos: [{ x: 2, y: 25 }, { x: 48, y: 25 }], cor: '#111111', espessura: 0.4, ponta_final: 'seta' })] });
  assertEquals(cruza.erro?.includes('por cima de um texto'), true);
  const sai = aplicar({ grafismos: [grafismo({ tipo: 'linha', pontos: [{ x: 46, y: 25 }, { x: 60, y: 30 }], cor: '#111111', espessura: 0.4, ponta_final: 'seta' })] });
  assertEquals(sai.erro, undefined);
  assertEquals(sai.plano!.grafismos?.[1].ponta_final, 'seta');
});

Deno.test('patch: moldura em volta do texto inteiro passa; cortando o texto, volta', () => {
  const volta = aplicar({ grafismos: [grafismo({ tipo: 'retangulo', x: 4, y: 18, l: 44, a: 14, cor: '#111111', espessura: 0.3 })] });
  assertEquals(volta.erro, undefined);
  const corta = aplicar({ grafismos: [grafismo({ tipo: 'retangulo', x: 20, y: 18, l: 40, a: 14, cor: '#111111', espessura: 0.3 })] });
  assertEquals(corta.erro?.includes('cortaria o texto'), true);
});

Deno.test('patch: sublinhado vira estilo do texto; grafismo alterado e removido pelo índice', () => {
  const sub = aplicar({ blocos: [bloco({ id: 'b2', sublinhado: 'sim' })] });
  assertEquals(Boolean(sub.plano!.blocos[1].sublinhado), true);
  const tracejada = aplicar({ grafismos: [grafismo({ acao: 'alterar', indice: 0, tracejado: 'tracejado' })] });
  assertEquals(tracejada.plano!.grafismos?.[0].tracejado, 'tracejado');
  assertEquals(tracejada.plano!.grafismos?.[0].pontos, plano.grafismos![0].pontos);
  const sem = aplicar({ grafismos: [grafismo({ acao: 'remover', indice: 0 })] });
  assertEquals(sem.plano!.grafismos, undefined);
  assertEquals(aplicar({ grafismos: [grafismo({ acao: 'alterar', indice: 4, cor: '#000000' })] }).erro?.includes('não existe'), true);
});

Deno.test('patch: cor inválida volta com o motivo (não vira branco calado)', () => {
  assertEquals(aplicar({ blocos: [bloco({ id: 'b2', cor: 'vermelho' })] }).erro?.includes('Cor inválida'), true);
  assertEquals(aplicar({ grafismos: [grafismo({ acao: 'alterar', indice: 0, cor: 'azul' })] }).erro?.includes('Cor de grafismo'), true);
});

Deno.test('patch: camada frente e trás mudam a ordem', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b2', camada: 'frente' })] });
  assertEquals(r.plano!.blocos.map((b) => b.id), ['b1', 'b3', 'b2']);
});

Deno.test('patch: foto nova num lugar novo exige a cena; lugar pequeno demais é recusado', () => {
  const semFoto: PlanSlide = { ...plano, blocos: plano.blocos.slice(1) };
  const r = aplicarDesenho({ plano: semFoto, textos, patch: patch({ foto: 'trocar', image_brief: 'cão' }) });
  assertEquals(r.erro?.includes('não tem lugar de foto'), true);
  const novo = aplicarDesenho({
    plano: semFoto, textos,
    patch: patch({ blocos: [bloco({ acao: 'acrescentar', papel: 'foto', x: 50, y: 10, l: 45, a: 80 })], foto: 'trocar', image_brief: 'Cão dormindo.' }),
  });
  assertEquals(novo.erro, undefined);
  assertEquals(novo.cena, 'Cão dormindo.');
  const semCena = aplicarDesenho({ plano: semFoto, textos, patch: patch({ blocos: [bloco({ acao: 'acrescentar', papel: 'foto', x: 50, y: 10, l: 45, a: 80 })] }) });
  assertEquals(typeof semCena.erro, 'string');
  const pequeno = aplicarDesenho({ plano: semFoto, textos, patch: patch({ blocos: [bloco({ acao: 'acrescentar', papel: 'foto', x: 50, y: 10, l: 5, a: 5 })], foto: 'trocar', image_brief: 'x' }) });
  assertEquals(pequeno.erro?.includes('pequena demais'), true);
});

Deno.test('patch: nada mudou = mudou false', () => {
  assertEquals(aplicar({ fora_do_alcance: 'texto em curva' }).mudou, false);
});

// ── Grafismos e camada solta do editorial ────────────────────────────────────

Deno.test('grafismos: teto de quantidade', () => {
  const muitos = Array.from({ length: 13 }, () => grafismo({ tipo: 'elipse', x: 1, y: 1, l: 2, a: 2, cor: '#000000' }));
  assertEquals(aplicarGrafismos([], muitos, 12).erro?.includes('máximo'), true);
});

Deno.test('editorial: elementos só nas áreas livres; na capa, só em cima e nas laterais altas', () => {
  const icone = (x: number, y: number) => grafismo({ tipo: 'icone', x, y, l: 8, a: 8, d: 'M2 2L22 22', cheio: 'nao' });
  assertEquals(aplicarSobreposicao([], [icone(44, 3)], false).erro, undefined);
  assertEquals(aplicarSobreposicao([], [icone(44, 88)], false).erro, undefined);
  assertEquals(typeof aplicarSobreposicao([], [icone(44, 88)], true).erro, 'string');
  assertEquals(typeof aplicarSobreposicao([], [icone(44, 45)], false).erro, 'string');
  assertEquals(naZonaLivre({ tipo: 'linha', pontos: [{ x: 10, y: 92 }, { x: 90, y: 92 }], cor: '#000000', espessura: 0.3, tracejado: 'solido' }, false), true);
});

// ── Foto a partir de outra (13/11/2026) ──────────────────────────────────────

Deno.test('foto: "a_partir_de" só é oferecida com as imagens do pedido, e aí o schema ganha foto_base', async () => {
  const { acoesDeFoto, schemaDoDesenho } = await import('../../functions/_shared/slide-design.ts');
  assertEquals(acoesDeFoto({ fotosDaMarca: 1, anexo: true }), ['manter', 'trocar', 'remover', 'marca', 'anexo']);
  assertEquals(acoesDeFoto({ fotosDaMarca: 0, anexo: false, aPartirDe: true }), ['manter', 'trocar', 'remover', 'a_partir_de']);
  const antes = schemaDoDesenho(['manter', 'trocar', 'remover']) as { required: string[]; properties: Record<string, unknown> };
  assertEquals(antes.required, ['resumo', 'blocos', 'grafismos', 'foto', 'image_brief', 'foto_marca', 'fora_do_alcance']);
  assertEquals('foto_base' in antes.properties, false);
  const depois = schemaDoDesenho(['manter', 'a_partir_de']) as typeof antes;
  assertEquals(depois.required.includes('foto_base'), true);
  assertEquals(depois.properties.foto_base, { type: 'number' });
});

Deno.test('foto: a base de "a_partir_de" é a foto atual (0) ou uma imagem do pedido', async () => {
  const { fotoBaseDoPatch } = await import('../../functions/_shared/slide-design.ts');
  assertEquals(fotoBaseDoPatch('a_partir_de', 0, { imagens: 0, temFoto: true }), { numero: 0 });
  assertEquals(fotoBaseDoPatch('a_partir_de', 2, { imagens: 3, temFoto: false }), { numero: 2 });
  assertEquals(typeof fotoBaseDoPatch('a_partir_de', 0, { imagens: 1, temFoto: false }).erro, 'string');
  assertEquals(typeof fotoBaseDoPatch('a_partir_de', 4, { imagens: 3, temFoto: true }).erro, 'string');
  assertEquals(typeof fotoBaseDoPatch('a_partir_de', undefined, { imagens: 0, temFoto: true }).erro, 'string');
  // "anexo": uma imagem só (ou pedido antigo, sem o campo) é a 1
  assertEquals(fotoBaseDoPatch('anexo', undefined, { imagens: 1, temFoto: false }), { numero: 1 });
  assertEquals(fotoBaseDoPatch('anexo', 0, { imagens: 1, temFoto: false }), { numero: 1 });
  assertEquals(fotoBaseDoPatch('anexo', 3, { imagens: 3, temFoto: false }), { numero: 3 });
  assertEquals(typeof fotoBaseDoPatch('anexo', 0, { imagens: 2, temFoto: false }).erro, 'string');
  assertEquals(typeof fotoBaseDoPatch('anexo', 1, { imagens: 0, temFoto: false }).erro, 'string');
});

Deno.test('patch: foto a partir de outra precisa de lugar de foto, da mudança e de uma base que exista', () => {
  const ok = aplicar({ foto: 'a_partir_de', image_brief: 'O mesmo cão, na praia.', foto_base: 0 }, { temFoto: true });
  assertEquals([ok.erro, ok.mudou, ok.foto, ok.fotoBase, ok.cena], [undefined, true, 'a_partir_de', 0, 'O mesmo cão, na praia.']);
  assertEquals(aplicar({ foto: 'a_partir_de', image_brief: 'x', foto_base: 1 }, { imagens: 1 }).fotoBase, 1);
  assertEquals(typeof aplicar({ foto: 'a_partir_de', image_brief: '', foto_base: 0 }, { temFoto: true }).erro, 'string');
  assertEquals(typeof aplicar({ foto: 'a_partir_de', image_brief: 'x', foto_base: 0 }).erro, 'string');
  assertEquals(typeof aplicar({ foto: 'a_partir_de', image_brief: 'x', foto_base: 2 }, { imagens: 1, temFoto: true }).erro, 'string');
});

// ── Cor dos trechos em destaque ([[...]]) ────────────────────────────────────

const planoComDestaque: PlanSlide = {
  ...plano,
  blocos: plano.blocos.map((b) => (b.id === 'b3' ? { ...b, cor: '#111111', destaque: '#1d4ed8' } : { ...b })),
};
const textosComDestaque = { b2: 'Durma melhor', b3: 'Cães dormem até [[14 horas]] por dia e isso é saúde.' };
const aplicarDestaque = (blocos: PatchDeBloco[], coresDaMarca = false) =>
  aplicarDesenho({ plano: planoComDestaque, textos: textosComDestaque, patch: patch({ blocos }), coresDaMarca });

Deno.test('destaque: o schema do bloco leva o campo, e ele troca a cor dos trechos de um bloco que já tem', () => {
  const esquema = schemaDoDesenho(['manter']) as unknown as {
    properties: { blocos: { items: { required: string[]; properties: Record<string, unknown> } } };
  };
  const blocoSchema = esquema.properties.blocos.items;
  assertEquals(blocoSchema.required.includes('destaque'), true);
  assertEquals(blocoSchema.properties.destaque, blocoSchema.properties.cor);
  const r = aplicarDestaque([bloco({ id: 'b3', destaque: '#22C55E' })]);
  assertEquals(r.erro, undefined);
  assertEquals(r.mudou, true);
  const b3 = r.plano!.blocos.find((b) => b.id === 'b3')!;
  assertEquals(b3.destaque, '#22c55e');
  // só a cor de destaque mudou: letra, caixa e texto (com as marcas) ficam
  assertEquals({ ...b3, destaque: '#1d4ed8' }, planoComDestaque.blocos.find((b) => b.id === 'b3'));
  assertEquals(r.textos, textosComDestaque);
});

Deno.test('destaque: bloco sem destaque ganha a cor e as marcas [[...]] do texto novo passam a valer', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b3', destaque: '#22c55e', texto: 'Cães dormem até [[14 horas]] por dia.' })] });
  assertEquals(r.erro, undefined);
  assertEquals(r.plano!.blocos.find((b) => b.id === 'b3')!.destaque, '#22c55e');
  assertEquals(r.textos!.b3, 'Cães dormem até [[14 horas]] por dia.');
  // sem o destaque, as marcas saem do texto, como sempre
  const sem = aplicar({ blocos: [bloco({ id: 'b3', texto: 'Cães dormem até [[14 horas]] por dia.' })] });
  assertEquals(sem.plano!.blocos.find((b) => b.id === 'b3')!.destaque, undefined);
  assertEquals(sem.textos!.b3, 'Cães dormem até 14 horas por dia.');
  // bloco que não leva texto não ganha destaque
  const foto = aplicar({ blocos: [bloco({ id: 'b1', destaque: '#22c55e' })] });
  assertEquals(foto.erro, undefined);
  assertEquals(foto.plano!.blocos.find((b) => b.id === 'b1')!.destaque, undefined);
  assertEquals(foto.mudou, false);
});

Deno.test('destaque: hex inválido volta com o motivo', () => {
  assertEquals(aplicarDestaque([bloco({ id: 'b3', destaque: 'verde' })]).erro?.includes('Cor de destaque inválida'), true);
  assertEquals(aplicar({ blocos: [bloco({ id: 'b3', destaque: '#22c5' })] }).erro?.includes('Cor de destaque inválida'), true);
});

Deno.test('destaque: patch antigo, sem o campo, continua valendo e não mexe no destaque', () => {
  const { destaque: _fora, ...antigo } = bloco({ id: 'b3', texto: 'Cães dormem [[14 horas]] por dia.' });
  assertEquals('destaque' in antigo, false);
  const r = aplicarDestaque([antigo]);
  assertEquals(r.erro, undefined);
  assertEquals(r.plano!.blocos.find((b) => b.id === 'b3')!.destaque, '#1d4ed8');
  assertEquals(r.textos!.b3, 'Cães dormem [[14 horas]] por dia.');
  // "" e "manter" também mantêm
  for (const destaque of ['', 'manter']) {
    const igual = aplicarDestaque([bloco({ id: 'b3', destaque })]);
    assertEquals(igual.erro, undefined);
    assertEquals(igual.mudou, false);
  }
});

Deno.test('destaque: em peça com as cores da marca, a cor de destaque não troca', () => {
  const r = aplicarDestaque([bloco({ id: 'b3', destaque: '#22c55e' })], true);
  assertEquals(r.erro, undefined);
  assertEquals(r.plano!.blocos.find((b) => b.id === 'b3')!.destaque, '#1d4ed8');
  assertEquals(r.mudou, false);
});

Deno.test('destaque: bloco que ganha a cor sem marcar nenhum trecho é recusado com motivo', () => {
  const r = aplicar({ blocos: [bloco({ id: 'b3', destaque: '#22c55e' })] });
  assertEquals(typeof r.erro, 'string');
  assertEquals(r.erro!.includes('[[assim]]'), true);
});

// ── Limite de letras pela largura na edição (bloco de uma linha) ─────────────

const umaLinha: PlanSlide = {
  papel: 'capa',
  fundo: '#ffffff',
  blocos: [
    // 27 letras no original, sem lado livre (o painel começa logo depois): teto 27; limite guardado 35
    { id: 'b1', papel: 'manchete', x: 10, y: 20, l: 40, a: 5, tamanho: 4, medida: 'x', linhas: 1, letras: 27, max_caracteres: 35 },
    { id: 'b2', papel: 'forma', x: 51.5, y: 10, l: 40, a: 40, fundo: '#101010' },
    { id: 'b3', papel: 'texto', x: 10, y: 60, l: 80, a: 12, tamanho: 3, medida: 'x', linhas: 3, max_caracteres: 120 },
  ],
};
/** A planta como a peça nova leva: o limite do bloco de uma linha já é o teto. */
const naPeca: PlanSlide = { ...umaLinha, blocos: [{ ...umaLinha.blocos[0], max_caracteres: 27 }, umaLinha.blocos[1], umaLinha.blocos[2]] };
const editar = (
  mudanca: Partial<PatchDeBloco>,
  atual: string,
  extra: { tolerante?: boolean; coresDaMarca?: boolean; plano?: PlanSlide } = {},
) => {
  const { plano: planta = umaLinha, ...resto } = extra;
  return aplicarDesenho({ plano: planta, textos: { b1: atual, b3: 'Texto de apoio.' }, patch: patch({ blocos: [bloco({ id: 'b1', ...mudanca })] }), ...resto });
};

Deno.test('edição, bloco de uma linha: vale o teto pela largura, o mesmo da geração', () => {
  assertEquals(limiteDeEdicao(umaLinha.blocos[0], umaLinha, false), 27);
  // bloco de várias linhas: o limite guardado
  assertEquals(limiteDeEdicao(umaLinha.blocos[2], umaLinha, false), 120);
  // 27 letras cabem; 30 cabiam no limite guardado (35) e agora são recusadas
  assertEquals(editar({ texto: 'a'.repeat(27) }, 'Antes').textos?.b1, 'a'.repeat(27));
  // a frase não traz o id interno do bloco: diz o texto, as letras e quanto a linha leva
  assertEquals(
    editar({ texto: 'Para quem atende no Instagram.' }, 'Antes').erro,
    'O texto “Para quem atende no Instagram.” tem 30 letras e essa linha leva 27. Encurte o texto ou peça uma caixa mais larga.',
  );
  // segunda tentativa: até 10% acima do teto (29) é cortado para caber; acima disso, recusa
  assertEquals(editar({ texto: 'palavra palavra palavra palav' }, 'Antes', { tolerante: true }).textos?.b1, 'palavra palavra palavra');
  assertEquals(editar({ texto: 'a'.repeat(30) }, 'Antes', { tolerante: true }).erro?.includes('tem 30 letras e essa linha leva 27'), true);
  // bloco de várias linhas: a frase de sempre
  const varias = aplicarDesenho({ plano: umaLinha, textos: { b1: 'Antes', b3: 'Texto.' }, patch: patch({ blocos: [bloco({ id: 'b3', texto: 'a'.repeat(130) })] }) });
  assertEquals(varias.erro, 'Texto longo demais: "b3" tem 130 de 120 caracteres. Encurte.');
});

Deno.test('edição: o texto que já está no bloco nunca vira estouro (peça antiga ou reescrita acima do teto)', () => {
  // peça nova: a reescrita deixou 29 letras num teto de 27
  const atual = 'Para quem atende no Instagram'; // 29 letras
  assertEquals(limiteDeEdicao(naPeca.blocos[0], naPeca, false, atual), 29);
  // pedido só de cor: passa, e o texto não muda
  const soCor = editar({ cor: '#ff0000' }, atual, { plano: naPeca });
  assertEquals(soCor.erro, undefined);
  assertEquals(soCor.plano?.blocos.find((b) => b.id === 'b1')?.cor, '#ff0000');
  assertEquals(soCor.textos?.b1, atual);
  // a IA devolve o mesmo texto junto da cor: passa
  assertEquals(editar({ cor: '#ff0000', texto: atual }, atual, { plano: naPeca }).erro, undefined);
  // texto novo mais comprido que o de agora: recusado, e o limite dito é o tamanho do texto de agora
  assertEquals(editar({ texto: atual + '!!' }, atual, { plano: naPeca }).erro?.includes('tem 31 letras e essa linha leva 29'), true);
  // peça antiga (limite guardado 35, texto de 34): mesma proteção
  const antigo = 'Para quem atende no Instagram hoje';
  assertEquals(limiteDeEdicao(umaLinha.blocos[0], umaLinha, false, antigo), 34);
  assertEquals(editar({ texto: antigo }, antigo).erro, undefined);
});

Deno.test('edição, caixa praticamente igual: o limite não cai para o múltiplo de 5 e o texto continua cabendo', () => {
  const atual = 'a'.repeat(27);
  // largura de 40 para 40,5: a capacidade estimada é a mesma, o limite fica em 27
  const r = editar({ l: 40.5 }, atual, { plano: naPeca });
  assertEquals(r.erro, undefined);
  const b1 = r.plano!.blocos.find((b) => b.id === 'b1')!;
  assertEquals([b1.l, b1.max_caracteres, b1.letras], [40.5, 27, 27]);
});

Deno.test('edição, caixa mais larga ou mais estreita: limite e letras do original acompanham, sem passo de 5', () => {
  const so = { ...naPeca, blocos: [naPeca.blocos[0]] };
  const larga = aplicarDesenho({ plano: so, textos: { b1: 'Antes' }, patch: patch({ blocos: [bloco({ id: 'b1', l: 80 })] }) });
  // a capacidade estimada (em passos de 5) vai de 15 para 35: 27 × 35 ÷ 15 = 63
  const b1 = larga.plano!.blocos[0];
  assertEquals([b1.max_caracteres, b1.letras], [63, 63]);
  // caixa mais estreita e o texto de agora deixa de caber: aí sim é erro, sem id interno
  const estreita = aplicarDesenho({ plano: so, textos: { b1: 'a'.repeat(27) }, patch: patch({ blocos: [bloco({ id: 'b1', l: 20 })] }) });
  assertEquals(estreita.erro?.startsWith('O texto “'), true);
  assertEquals(estreita.erro?.endsWith('Encurte o texto ou peça uma caixa mais larga.'), true);
  // bloco sem a contagem de letras: o passo de 5 de sempre
  const semLetras: PlanSlide = { ...plano, blocos: plano.blocos.map((b) => ({ ...b })) };
  const antes = aplicarDesenho({ plano: semLetras, textos, patch: patch({ blocos: [bloco({ id: 'b3', l: 44 })] }) });
  assertEquals((antes.plano!.blocos.find((b) => b.id === 'b3')!.max_caracteres ?? 0) % 5, 0);
});

Deno.test('edição de texto num slide com gráfico mantém os itens do gráfico', () => {
  const comGrafico: PlanSlide = {
    ...plano,
    blocos: [...plano.blocos, { id: 'b8', papel: 'grafico', x: 6, y: 72, l: 40, a: 20 }],
  };
  const comItens = { ...textos, 'grafico-1-rotulo': 'Procura agora', 'grafico-1-valor': 'Menor' };
  const r = aplicarDesenho({
    plano: comGrafico,
    textos: comItens,
    patch: patch({ blocos: [bloco({ acao: 'alterar', id: 'b2', texto: 'Durma melhor hoje' })] }),
  });
  if ('erro' in r && r.erro) throw new Error(r.erro);
  const ok = r as { textos: Record<string, string> };
  assertEquals(ok.textos['grafico-1-rotulo'], 'Procura agora');
  assertEquals(ok.textos['grafico-1-valor'], 'Menor');
  // sem bloco de gráfico na planta, item solto não fica pendurado
  const semGrafico = aplicarDesenho({
    plano,
    textos: comItens,
    patch: patch({ blocos: [bloco({ acao: 'alterar', id: 'b2', texto: 'Durma melhor hoje' })] }),
  }) as { textos: Record<string, string> };
  assertEquals(semGrafico.textos['grafico-1-rotulo'], undefined);
});
