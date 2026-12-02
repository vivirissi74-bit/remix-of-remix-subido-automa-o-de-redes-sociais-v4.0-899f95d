import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';

import {
  alvosDoInteiro,
  assinaturaDoInteiro,
  comDesfazer,
  comEdicaoFalha,
  comImagemNova,
  comReserva,
  medidaDe,
  compararTextos,
  DETALHE_MAX,
  HISTORICO_MAX,
  inteiroValeParaOSlide,
  limpo,
  logoPedido,
  normalizarTexto,
  pedidoDeRefazer,
  resumoDasDivergencias,
  slideAtendido,
  temFotoNaPlanta,
  temRegistroDeInteiro,
  VERSAO_INTEIRO,
  type ComparacaoDeTexto,
  type ImagemInteira,
  type Leitura,
  type TextoEsperado,
} from '../../functions/_shared/slide-inteiro.ts';
import type { TweetCardSlide } from '../../functions/_shared/types.ts';

function slide(opcoes: { blocks?: Record<string, string>; foto?: boolean; marca?: boolean } = {}): TweetCardSlide {
  return {
    index: 0,
    text: 'x',
    blocks: opcoes.blocks ?? { b1: 'O título', b2: 'O corpo do slide' },
    reference: {
      plan: {
        papel: 'capa',
        fundo: '#000000',
        blocos: [
          { id: 'b1', papel: 'manchete', x: 0, y: 0, l: 100, a: 20 },
          { id: 'b2', papel: 'texto', x: 0, y: 30, l: 100, a: 20 },
          ...(opcoes.foto ? [{ id: 'f1', papel: 'foto' as const, x: 0, y: 60, l: 100, a: 40 }] : []),
        ],
      },
      fontes: { titulo: 'Inter', texto: 'Inter' },
      usar_marca: opcoes.marca === true,
    },
  } as TweetCardSlide;
}

function imagem(path: string, extra: Partial<ImagemInteira> = {}): ImagemInteira {
  return {
    path,
    assinatura: 'a',
    largura: 1024,
    altura: 1280,
    provider: 'lovable-gateway',
    model: 'google/gemini-3-pro-image',
    tentativas: 1,
    origem: 'original',
    conferencia: { copia: 'ok', texto: 'nao_conferido' },
    gerado_em: '2026-11-16T12:00:00.000Z',
    ...extra,
  };
}

Deno.test('assinaturaDoInteiro: textos (id e texto), foto e logotipo pedido', () => {
  assertEquals(
    assinaturaDoInteiro(slide()),
    JSON.stringify([[['b1', 'O título'], ['b2', 'O corpo do slide']], false, 'generico']),
  );
  assertEquals(
    assinaturaDoInteiro(slide({ foto: true, marca: true })),
    JSON.stringify([[['b1', 'O título'], ['b2', 'O corpo do slide']], true, 'marca']),
  );
  assertEquals(assinaturaDoInteiro(undefined), '');
  assertEquals(assinaturaDoInteiro(null), '');
});

Deno.test('assinaturaDoInteiro: texto editado, foto e marca mudam a assinatura', () => {
  const base = assinaturaDoInteiro(slide());
  assertEquals(assinaturaDoInteiro(slide()), base);
  assertNotEquals(assinaturaDoInteiro(slide({ blocks: { b1: 'Outro título', b2: 'O corpo do slide' } })), base);
  // até um acento muda: o texto está desenhado na imagem
  assertNotEquals(assinaturaDoInteiro(slide({ blocks: { b1: 'O titulo', b2: 'O corpo do slide' } })), base);
  assertNotEquals(assinaturaDoInteiro(slide({ foto: true })), base);
  assertNotEquals(assinaturaDoInteiro(slide({ marca: true })), base);
});

Deno.test('assinaturaDoInteiro: bloco vazio e texto fora da planta não contam', () => {
  const base = assinaturaDoInteiro(slide());
  assertEquals(assinaturaDoInteiro(slide({ blocks: { b1: 'O título', b2: 'O corpo do slide', b9: 'solto' } })), base);
  assertEquals(
    assinaturaDoInteiro(slide({ blocks: { b1: 'O título', b2: '   ' } })),
    JSON.stringify([[['b1', 'O título']], false, 'generico']),
  );
});

Deno.test('temFotoNaPlanta e logoPedido leem a planta', () => {
  assertEquals(temFotoNaPlanta(slide()), false);
  assertEquals(temFotoNaPlanta(slide({ foto: true })), true);
  assertEquals(temFotoNaPlanta(undefined), false);
  assertEquals(logoPedido(slide()), 'generico');
  assertEquals(logoPedido(slide({ marca: true })), 'marca');
  assertEquals(logoPedido(null), 'generico');
});

Deno.test('comImagemNova: o primeiro registro tem só a imagem atual', () => {
  const nova = imagem('p/inteiro-0-1.png');
  const r = comImagemNova(undefined, nova);
  assertEquals(r, { versao: VERSAO_INTEIRO, metodo: 'imagem', atual: nova });
  assertEquals(VERSAO_INTEIRO, 1);
  // o registro vira JSON e volta igual (vai para o jsonb da peça)
  assertEquals(JSON.parse(JSON.stringify(r)), r);
});

Deno.test('comImagemNova: a atual de antes vai para o começo das anteriores, e a reserva sai', () => {
  const velha = imagem('p/inteiro-0-1.png');
  const outra = imagem('p/inteiro-0-0.png');
  const nova = imagem('p/inteiro-0-2.png', { tentativas: 2 });
  const r = comImagemNova(
    { versao: 1, metodo: 'camadas', atual: velha, anteriores: [outra], reserva: { motivo: 'copia', detalhe: 'x', em: 'y' } },
    nova,
  );
  assertEquals(r.metodo, 'imagem');
  assertEquals(r.atual, nova);
  assertEquals(r.anteriores, [velha, outra]);
  assert(!('reserva' in r));
});

Deno.test('comImagemNova: histórico limitado e sem lixo', () => {
  const antigas = Array.from({ length: 8 }, (_, k) => imagem(`p/inteiro-0-${k}.png`));
  const r = comImagemNova({ atual: imagem('p/a.png'), anteriores: [...antigas, null, 42, { path: '' }, { assinatura: 'x' }] }, imagem('p/nova.png'));
  assertEquals(r.anteriores?.length, HISTORICO_MAX);
  assertEquals(r.anteriores?.[0].path, 'p/a.png');
  assertEquals(r.anteriores?.[HISTORICO_MAX - 1].path, 'p/inteiro-0-3.png');
  // registro estragado ou de outro tipo não derruba
  for (const lixo of [null, 'x', 42, [], { atual: 'x', anteriores: 'y' }]) {
    const n = comImagemNova(lixo, imagem('p/n.png'));
    assertEquals(n.atual?.path, 'p/n.png');
    assert(!('anteriores' in n), JSON.stringify(lixo));
  }
  // a mesma imagem não aparece duas vezes
  const mesma = imagem('p/n.png');
  assert(!('anteriores' in comImagemNova({ atual: mesma }, mesma)));
});

// ── Lote 2: reserva e conferência de texto ────────────────────────────────────

Deno.test('inteiroValeParaOSlide: a regra da tela, sem a proporção', () => {
  const s = slide();
  const vale = { versao: 1, metodo: 'imagem', atual: imagem('p/a.png', { assinatura: assinaturaDoInteiro(s) }) };
  assertEquals(inteiroValeParaOSlide(vale, s), true);
  // texto editado depois da imagem
  assertEquals(inteiroValeParaOSlide(vale, slide({ blocks: { b1: 'Outro', b2: 'O corpo do slide' } })), false);
  // reserva, versão desconhecida, sem arquivo, lixo ou sem slide
  assertEquals(inteiroValeParaOSlide({ ...vale, metodo: 'camadas' }, s), false);
  assertEquals(inteiroValeParaOSlide({ ...vale, versao: 2 }, s), false);
  assertEquals(inteiroValeParaOSlide({ ...vale, atual: { ...vale.atual, path: '' } }, s), false);
  for (const lixo of [null, undefined, 'x', 42, [], {}]) assertEquals(inteiroValeParaOSlide(lixo, s), false, JSON.stringify(lixo));
  assertEquals(inteiroValeParaOSlide(vale, null), false);
  assertEquals(inteiroValeParaOSlide(vale, { ...s, reference: undefined }), false);
});

Deno.test('comReserva: o desenho de antes com o motivo; a imagem de antes vai para as anteriores', () => {
  const reserva = { motivo: 'texto' as const, detalhe: 'o texto da imagem saiu diferente: “X” aparece 3 vezes', em: '2026-11-16T15:00:00.000Z' };
  const r = comReserva(undefined, reserva);
  assertEquals(r, { versao: VERSAO_INTEIRO, metodo: 'camadas', reserva });
  assertEquals(JSON.parse(JSON.stringify(r)), r);
  const velha = imagem('p/inteiro-0-1.png');
  const outra = imagem('p/inteiro-0-0.png');
  const comHistorico = comReserva({ versao: 1, metodo: 'imagem', atual: velha, anteriores: [outra] }, reserva);
  assertEquals(comHistorico, { versao: 1, metodo: 'camadas', anteriores: [velha, outra], reserva });
  assert(!('atual' in comHistorico));
  // reserva por cima de reserva: troca o motivo, guarda o histórico
  const nova = { ...reserva, motivo: 'copia' as const, detalhe: 'x' };
  assertEquals(comReserva(comHistorico, nova), { versao: 1, metodo: 'camadas', anteriores: [velha, outra], reserva: nova });
  // histórico no teto e lixo fora
  const muitas = Array.from({ length: 8 }, (_, k) => imagem(`p/${k}.png`));
  assertEquals(comReserva({ atual: imagem('p/a.png'), anteriores: [...muitas, null, 'x'] }, reserva).anteriores?.length, HISTORICO_MAX);
  // depois da reserva, uma imagem nova volta ao método imagem e a reserva sai
  const deNovo = comImagemNova(comHistorico, imagem('p/nova.png'));
  assertEquals(deNovo.metodo, 'imagem');
  assert(!('reserva' in deNovo));
  assertEquals(deNovo.anteriores, [velha, outra]);
});

Deno.test('comReserva e comEdicaoFalha: guardam quantas imagens a rodada gastou e o que saiu de cada uma', () => {
  const rodada = [
    { passada: 'original' as const, copia: 'ok', texto: 'divergente' as const, detalhe: 'sobra a palavra “X”' },
    { passada: 'texto' as const, copia: 'ok', texto: 'divergente' as const, detalhe: 'sobra a palavra “X”' },
  ];
  const reserva = { motivo: 'texto' as const, detalhe: 'o texto da imagem saiu diferente', em: '2026-11-24T15:00:00.000Z', imagens: 2, rodada };
  const r = comReserva(undefined, reserva);
  assertEquals(r.reserva, reserva);
  // a edição que falha depois mantém a medida da reserva e grava a dela
  const falha = comEdicaoFalha(r, { detalhe: 'não deu para conferir', em: '2026-11-24T16:00:00.000Z', imagens: 3 });
  assertEquals(falha.reserva, reserva);
  assertEquals(falha.edicao_falhou, { detalhe: 'não deu para conferir', em: '2026-11-24T16:00:00.000Z', imagens: 3 });
  // sem medida, como antes
  assertEquals(comEdicaoFalha(undefined, { detalhe: 'x', em: 'y' }).edicao_falhou, { detalhe: 'x', em: 'y' });
});

Deno.test('medidaDe: só número inteiro de imagens e lista de objetos; lixo fica de fora', () => {
  assertEquals<unknown>(medidaDe({ imagens: 2, rodada: [{ passada: 'original' }] }), { imagens: 2, rodada: [{ passada: 'original' }] });
  assertEquals(medidaDe({ imagens: 0 }), { imagens: 0 });
  for (const lixo of [null, undefined, 'x', 42, [], {}, { imagens: -1 }, { imagens: 1.5 }, { imagens: '2' }, { rodada: 'x' }, { rodada: [null, 'x', 3, []] }]) {
    assertEquals(medidaDe(lixo), {}, JSON.stringify(lixo));
  }
  // reserva gravada com medida estragada perde só a medida
  const estragada = comEdicaoFalha({ versao: 1, metodo: 'camadas', reserva: { motivo: 'copia', detalhe: 'd', em: 'e', imagens: 'três' } }, { detalhe: 'x', em: 'y' });
  assertEquals(estragada.reserva, { motivo: 'copia', detalhe: 'd', em: 'e' });
});

Deno.test('limpo: sem marcas, sem aspas duplas, numa linha só', () => {
  assertEquals(limpo('  o **"carro"**\n[[novo]]  “já” '), 'o carro novo já');
});

Deno.test('normalizarTexto: NFC, minúsculas, aspas, travessões, reticências e espaços', () => {
  // "prática" com o acento decomposto (a + acento combinante) vira a forma composta
  assertEquals(normalizarTexto('PRÁTICA'), 'prática');
  assertEquals(normalizarTexto('“Olá” — ‘mundo’…\n\n  fim'), '"olá" - \'mundo\'... fim');
  assertEquals(normalizarTexto('O [[método]] **novo**'), 'o método novo');
  // ordinal e grau: a IA desenha e lê um pelo outro
  assertEquals(normalizarTexto('1º lugar'), normalizarTexto('1° lugar'));
  assertEquals(normalizarTexto('1ª vez'), normalizarTexto('1º vez'));
  // acento fica
  assert(normalizarTexto('prática') !== normalizarTexto('pratica'));
});

const ESPERADOS: TextoEsperado[] = [
  { texto: 'Vendas que [[crescem]]', rotulo: 'manchete' },
  { texto: 'Daniel Vieira / Vendas na prática', rotulo: 'nome e cargo' },
];

function leitura(textos: string[], extra: Partial<Leitura> = {}): Leitura {
  return { textos, repetido: false, sobreposto: false, cortado: false, motivo: '', ...extra };
}

Deno.test('compararTextos: tudo certo, em qualquer caixa, quebra de linha ou divisão', () => {
  const ok: ComparacaoDeTexto = { resultado: 'ok', divergencias: [], detalhe: '' };
  assertEquals(compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira / Vendas na prática'])), ok);
  // caixa alta no desenho não reprova
  assertEquals(compararTextos(ESPERADOS, leitura(['VENDAS QUE CRESCEM', 'DANIEL VIEIRA / VENDAS NA PRÁTICA'])), ok);
  // quebra de linha, texto dividido em dois itens e hífen de separar sílaba
  assertEquals(compararTextos(ESPERADOS, leitura(['Vendas que\ncrescem', 'Daniel Vieira', 'Vendas na prá-\ntica'])), ok);
  // pontuação diferente não reprova
  assertEquals(compararTextos(ESPERADOS, leitura(['Vendas que crescem!', 'Daniel Vieira | Vendas na prática.'])), ok);
});

Deno.test('compararTextos: o nome repetido em cada pessoa (teste de 16/11/2026)', () => {
  const r = compararTextos(ESPERADOS, leitura([
    'Vendas que crescem', 'Daniel Vieira / Vendas na prática', 'Daniel Vieira / Vendas na prática', 'Daniel Vieira / Vendas na prática',
  ]));
  assertEquals(r.resultado, 'divergente');
  assertEquals(r.divergencias, [{ tipo: 'repetido', texto: 'Daniel Vieira / Vendas na prática', rotulo: 'nome e cargo', vezes: 3 }]);
  assertEquals(r.detalhe, '“Daniel Vieira / Vendas na prática” aparece 3 vezes');
  // a mesma repetição com o nome e o cargo em itens separados: cada linha conta
  const separados = compararTextos(ESPERADOS, leitura([
    'Vendas que crescem', 'Daniel Vieira', 'Vendas na prática', 'Daniel Vieira', 'Vendas na prática',
  ]));
  assertEquals(separados.divergencias.map((d) => d.tipo), ['repetido', 'repetido']);
  // as cópias sem acento também contam
  const semAcento = compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira / Vendas na prática', 'Daniel Vieira / Vendas na pratica']));
  assertEquals(semAcento.divergencias.map((d) => d.tipo), ['repetido']);
});

Deno.test('compararTextos: texto que mora dentro de outro não conta como repetido', () => {
  const esperados = [{ texto: 'Vendas', rotulo: 'manchete' }, { texto: 'Vendas na prática', rotulo: 'texto' }];
  assertEquals(compararTextos(esperados, leitura(['Vendas', 'Vendas na prática'])).resultado, 'ok');
  assertEquals(compararTextos(esperados, leitura(['Vendas', 'Vendas na prática', 'Vendas'])).divergencias.map((d) => d.tipo), ['repetido']);
  // texto curto ("IA") aparece dentro de outras palavras: a repetição não é contada
  assertEquals(compararTextos([{ texto: 'IA', rotulo: 'rotulo' }], leitura(['IA', 'IA'])).resultado, 'ok');
});

Deno.test('compararTextos: acento faltando e texto que faltou', () => {
  const acento = compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira / Vendas na pratica']));
  assertEquals(acento.divergencias, [{ tipo: 'acento', texto: 'Daniel Vieira / Vendas na prática', rotulo: 'nome e cargo' }]);
  assertEquals(acento.detalhe, '“Daniel Vieira / Vendas na prática” saiu sem acento');
  const cedilha = compararTextos([{ texto: 'Ação', rotulo: 'manchete' }], leitura(['Acao']));
  assertEquals(cedilha.divergencias.map((d) => d.tipo), ['acento']);
  const faltou = compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira']));
  assertEquals(faltou.divergencias, [{ tipo: 'faltou', texto: 'Daniel Vieira / Vendas na prática', rotulo: 'nome e cargo' }]);
  assertEquals(faltou.detalhe, 'faltou “Daniel Vieira / Vendas na prática”');
  // nada lido: tudo faltou
  assertEquals(compararTextos(ESPERADOS, leitura([])).divergencias.map((d) => d.tipo), ['faltou', 'faltou']);
});

Deno.test('compararTextos: palavra a mais (4 letras ou mais), número e paginação não contam', () => {
  const r = compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira / Vendas na prática', 'Fulano Beltrano']));
  assertEquals(r.divergencias, [{ tipo: 'a_mais', palavras: ['Fulano', 'Beltrano'] }]);
  assertEquals(r.detalhe, 'sobram as palavras “Fulano”, “Beltrano”');
  assertEquals(compararTextos([], leitura(['Fulano'])).detalhe, 'sobra a palavra “Fulano”');
  // paginação, número e palavra curta
  assertEquals(compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira / Vendas na prática', '1/8', '2026', 'de', 'R$ 10'])).resultado, 'ok');
  // até 3 palavras citadas, sem repetir
  const muitas = compararTextos([], leitura(['alfa beta gama delta alfa']));
  assertEquals(muitas.divergencias, [{ tipo: 'a_mais', palavras: ['alfa', 'beta', 'gama'] }]);
});

Deno.test('compararTextos: o nome e o @ da marca são permitidos quando o logo é dela', () => {
  const base = ['Vendas que crescem', 'Daniel Vieira / Vendas na prática'];
  assertEquals(compararTextos(ESPERADOS, leitura([...base, '@viverdeia'])).divergencias, [{ tipo: 'a_mais', palavras: ['@viverdeia'] }]);
  assertEquals(compararTextos(ESPERADOS, leitura([...base, '@viverdeia', 'VIVER DE IA']), ['Viver de IA']).resultado, 'ok');
  // @ com o nome dentro (o @ tem letras a mais que o nome)
  assertEquals(compararTextos(ESPERADOS, leitura([...base, '@joaosilva.vendas']), ['João Silva']).resultado, 'ok');
  // palavra que não é nem da peça nem da marca continua reprovando
  assertEquals(compararTextos(ESPERADOS, leitura([...base, 'Fulano']), ['Viver de IA']).divergencias.map((d) => d.tipo), ['a_mais']);
});

Deno.test('compararTextos: o que a IA de visão viu (cobre outro, cortado, repetido)', () => {
  const base = ['Vendas que crescem', 'Daniel Vieira / Vendas na prática'];
  const r = compararTextos(ESPERADOS, leitura(base, { sobreposto: true, cortado: true, motivo: 'o título\n"cobre" o nome' }));
  assertEquals(r.divergencias, [
    { tipo: 'sobreposto', onde: 'o título cobre o nome' },
    { tipo: 'cortado', onde: 'o título cobre o nome' },
  ]);
  assertEquals(r.detalhe, 'um texto cobre outro; um texto ficou cortado na borda');
  // a peça repete uma frase de propósito: nem a conta nem o "repetido" da IA reprovam
  const deProposito = [{ texto: 'Faça agora', rotulo: 'manchete' }, { texto: 'Faça agora', rotulo: 'botao' }];
  assertEquals(compararTextos(deProposito, leitura(['Faça agora', 'Faça agora'], { repetido: true })).resultado, 'ok');
  // mais vezes do que a peça tem: reprova, e a correção sabe quantas vezes ficam
  assertEquals(
    compararTextos(deProposito, leitura(['Faça agora', 'Faça agora', 'Faça agora'])).divergencias,
    [
      { tipo: 'repetido', texto: 'Faça agora', rotulo: 'manchete', vezes: 3, esperadas: 2 },
    ],
  );
});

Deno.test('compararTextos: o "repetido" da IA sozinho não reprova (a conta dos itens lidos decide)', () => {
  // a mesma expressão em dois textos diferentes da peça, lida certinha
  const esperados = [
    { texto: 'O segredo das vendas na prática', rotulo: 'manchete' },
    { texto: 'Como dominar vendas na prática em 30 dias', rotulo: 'texto' },
  ];
  const r = compararTextos(esperados, leitura(['O segredo das vendas na prática', 'Como dominar vendas na prática em 30 dias'], { repetido: true }));
  assertEquals(r, { resultado: 'ok', divergencias: [], detalhe: '' });
});

Deno.test('compararTextos: bloco de duas linhas lido linha a linha, repetido em cada pessoa', () => {
  // a peça tem UM bloco "nome\ncargo"; a IA leu cada linha num item, agrupadas
  const umBloco = [{ texto: 'Daniel Vieira\nVendas na prática', rotulo: 'nome e cargo' }];
  const agrupadas = leitura(['Daniel Vieira', 'Daniel Vieira', 'Daniel Vieira', 'Vendas na prática', 'Vendas na prática', 'Vendas na prática']);
  const r = compararTextos(umBloco, agrupadas);
  assertEquals(r.resultado, 'divergente');
  assertEquals(r.divergencias, [
    { tipo: 'repetido', texto: 'Daniel Vieira', rotulo: 'nome e cargo', vezes: 3 },
    { tipo: 'repetido', texto: 'Vendas na prática', rotulo: 'nome e cargo', vezes: 3 },
  ]);
  assertEquals(r.detalhe, '“Daniel Vieira” aparece 3 vezes; “Vendas na prática” aparece 3 vezes');
  // pessoa a pessoa: o mesmo resultado, em qualquer ordem
  const porPessoa = compararTextos(umBloco, leitura(['Daniel Vieira', 'Vendas na prática', 'Daniel Vieira', 'Vendas na prática', 'Daniel Vieira', 'Vendas na prática']));
  assertEquals(porPessoa.divergencias, r.divergencias);
  // o bloco lido inteiro num item, 3 vezes: uma divergência só
  const inteiro = compararTextos(umBloco, leitura(['Daniel Vieira Vendas na prática', 'Daniel Vieira Vendas na prática', 'Daniel Vieira Vendas na prática']));
  assertEquals(inteiro.divergencias, [{ tipo: 'repetido', texto: 'Daniel Vieira Vendas na prática', rotulo: 'nome e cargo', vezes: 3 }]);
  // lido uma vez, em duas linhas: certo
  assertEquals(compararTextos(umBloco, leitura(['Daniel Vieira', 'Vendas na prática'])).resultado, 'ok');
  // a cópia sem acento usa a grafia da peça na correção
  const semAcento = compararTextos(umBloco, leitura(['Daniel Vieira', 'Vendas na pratica', 'Vendas na pratica']));
  assert(semAcento.divergencias.some((d) => d.tipo === 'repetido' && d.texto === 'Daniel Vieira Vendas na prática'), JSON.stringify(semAcento.divergencias));
});

Deno.test('compararTextos: a emenda de dois itens lidos não cria repetição', () => {
  // colados, "Mais" + "vendas hoje" formariam um segundo "Mais vendas"
  const esperados = [
    { texto: 'Mais vendas', rotulo: 'manchete' },
    { texto: 'Mais', rotulo: 'rotulo' },
    { texto: 'vendas hoje', rotulo: 'texto' },
  ];
  assertEquals(compararTextos(esperados, leitura(['Mais vendas', 'Mais', 'vendas hoje'])).resultado, 'ok');
});

// teste de 24/11/2026: o pavilhão de feira com monitores reprovou por "EFICIÊNCIA", "OPERACIONAL", "PROCESSOS"
Deno.test('compararTextos: texto legível da cena não reprova e volta como aviso', () => {
  const base = ['Vendas que crescem', 'Daniel Vieira / Vendas na prática'];
  const r = compararTextos(ESPERADOS, leitura(base, { cena: ['EFICIÊNCIA OPERACIONAL', 'PROCESSOS', 'PROCESSOS', 'Sala 3', 'Saída'] }));
  assertEquals(r.resultado, 'ok');
  assertEquals(r.divergencias, []);
  assertEquals(r.detalhe, '');
  // até 3 itens, sem repetir, citados curtos
  assertEquals(r.cena, ['EFICIÊNCIA OPERACIONAL', 'PROCESSOS', 'Sala 3']);
  assertEquals(compararTextos(ESPERADOS, leitura(base, { cena: ['x'.repeat(80)] })).cena, [`${'x'.repeat(39)}…`]);
  // sem cena (ou vazia), nada de aviso
  assert(!('cena' in compararTextos(ESPERADOS, leitura(base))));
  assert(!('cena' in compararTextos(ESPERADOS, leitura(base, { cena: [' '] }))));
});

Deno.test('compararTextos: palavra a mais no letreiro continua reprovando, com ou sem cena', () => {
  const base = ['Vendas que crescem', 'Daniel Vieira / Vendas na prática'];
  // a palavra do post original no letreiro: reprova
  const r = compararTextos(ESPERADOS, leitura([...base, 'Prepare-se'], { cena: ['EFICIÊNCIA'] }));
  assertEquals(r.divergencias, [{ tipo: 'a_mais', palavras: ['Prepare-se'] }]);
  assertEquals(r.resultado, 'divergente');
  assertEquals(r.cena, ['EFICIÊNCIA']);
  // o texto certo só na cena não vale: faltou no letreiro
  const soNaCena = compararTextos(ESPERADOS, leitura(['Vendas que crescem'], { cena: ['Daniel Vieira / Vendas na prática'] }));
  assertEquals(soNaCena.divergencias, [{ tipo: 'faltou', texto: 'Daniel Vieira / Vendas na prática', rotulo: 'nome e cargo' }]);
  // acento errado no letreiro: reprova mesmo com o texto certo na cena
  assertEquals(
    compararTextos(ESPERADOS, leitura(['Vendas que crescem', 'Daniel Vieira / Vendas na pratica'], { cena: ['Vendas na prática'] })).divergencias.map((d) => d.tipo),
    ['acento'],
  );
});

Deno.test('compararTextos: o texto da peça inteiro escrito de novo na cena é repetição; uma palavra solta dele não', () => {
  const base = ['Vendas que crescem', 'Daniel Vieira / Vendas na prática'];
  // o nome e o cargo também num crachá: aparece 2 vezes
  const cracha = compararTextos(ESPERADOS, leitura(base, { cena: ['Daniel Vieira / Vendas na prática'] }));
  assertEquals(cracha.divergencias, [{ tipo: 'repetido', texto: 'Daniel Vieira / Vendas na prática', rotulo: 'nome e cargo', vezes: 2 }]);
  // a faixa "VENDAS" do lugar: palavra solta de um texto da peça, só aviso
  assertEquals(compararTextos(ESPERADOS, leitura(base, { cena: ['VENDAS'] })).resultado, 'ok');
  // texto da peça de uma palavra só: a faixa do lugar com a mesma palavra não repete
  const umaPalavra = [{ texto: 'Networking', rotulo: 'rotulo' }];
  assertEquals(compararTextos(umaPalavra, leitura(['Networking'], { cena: ['NETWORKING'] })).resultado, 'ok');
  // no letreiro, a mesma palavra duas vezes continua sendo repetição
  assertEquals(compararTextos(umaPalavra, leitura(['Networking', 'Networking'])).divergencias.map((d) => d.tipo), ['repetido']);
  // na cena só conta o item igual ao texto inteiro: o rótulo "Dia 1" não casa com a faixa "DIA 10" (revisão de 24/11)
  const dia = [{ texto: 'Dia 1', rotulo: 'rotulo' }];
  assertEquals(compararTextos(dia, leitura(['Dia 1'], { cena: ['DIA 10', 'Dia 1 de 3'] })).resultado, 'ok');
  assertEquals(compararTextos(dia, leitura(['Dia 1'], { cena: ['DIA 1'] })).divergencias.map((d) => d.tipo), ['repetido']);
});

Deno.test('compararTextos: 1º e 1° são o mesmo texto', () => {
  assertEquals(compararTextos([{ texto: 'O 1º passo', rotulo: 'manchete' }], leitura(['O 1° PASSO'])).resultado, 'ok');
});

Deno.test('compararTextos: marcas de destaque e texto vazio da peça', () => {
  assertEquals(compararTextos([{ texto: '**O** [[método]]', rotulo: 'manchete' }, { texto: '   ', rotulo: 'texto' }], leitura(['O método'])).resultado, 'ok');
});

Deno.test('resumoDasDivergencias: curto, com reticências no teto', () => {
  const longo = 'x'.repeat(100);
  const r = resumoDasDivergencias([
    { tipo: 'faltou', texto: longo, rotulo: 'a' },
    { tipo: 'acento', texto: longo, rotulo: 'b' },
    { tipo: 'repetido', texto: longo, rotulo: 'c', vezes: 2 },
    { tipo: 'a_mais', palavras: ['Fulano'] },
    { tipo: 'cortado', onde: '' },
  ]);
  assert(r.length <= DETALHE_MAX, String(r.length));
  assert(r.endsWith('…'), r);
  // cada texto citado fica em até 40 letras
  assertEquals(resumoDasDivergencias([{ tipo: 'faltou', texto: longo, rotulo: 'a' }]), `faltou “${'x'.repeat(39)}…”`);
  assertEquals(resumoDasDivergencias([]), '');
});

Deno.test('slideAtendido: slide de modelo com planta e blocos', () => {
  assert(slideAtendido(slide()));
  assert(!slideAtendido({ ...slide(), blocks: undefined }));
  assert(!slideAtendido({ ...slide(), reference: undefined }));
  assert(!slideAtendido(null));
});

Deno.test('alvosDoInteiro (lote 3): os slides de modelo sem imagem que vale, pela posição', () => {
  const vale = (s: TweetCardSlide) => comImagemNova(undefined, imagem('renders/p/inteiro-1.png', { assinatura: assinaturaDoInteiro(s) }));
  const slides = [slide(), slide({ foto: true }), { index: 2, text: 'editorial' } as TweetCardSlide, slide({ blocks: { b1: 'Outro', b2: 'Corpo' } })];
  // o 1 já virou imagem para o texto de agora; o 2 não veio de modelo
  const inteiros = { '1': vale(slides[1]), '3': vale(slide()) };
  assertEquals(alvosDoInteiro(slides, inteiros), [0, 3]);
  // o slide em reserva (desenho de antes) entra de novo
  const reserva = { '0': comReserva(undefined, { motivo: 'texto', detalhe: 'x', em: 'agora' }) };
  assertEquals(alvosDoInteiro(slides, reserva), [0, 1, 3]);
  // `pedidos` limita
  assertEquals(alvosDoInteiro(slides, inteiros, [3, 1]), [3]);
  assertEquals(alvosDoInteiro(undefined, inteiros), []);
  assertEquals(alvosDoInteiro(slides, 'lixo'), [0, 1, 3]);
});

// ── O campo "O que mudar neste slide" num slide que é imagem (16/11/2026) ──────

Deno.test('temRegistroDeInteiro: só objeto com a versão conhecida', () => {
  assert(temRegistroDeInteiro({ versao: VERSAO_INTEIRO, metodo: 'imagem' }));
  assert(temRegistroDeInteiro(comReserva(undefined, { motivo: 'texto', detalhe: 'x', em: 'agora' })));
  for (const lixo of [undefined, null, 'x', 1, [], {}, { versao: 2 }, { versao: '1' }, [{ versao: VERSAO_INTEIRO }]]) {
    assert(!temRegistroDeInteiro(lixo), JSON.stringify(lixo));
  }
});

Deno.test('comEdicaoFalha: mantém o registro inteiro e acrescenta o porquê', () => {
  const a = imagem('p/a.png', { assinatura: 'A' });
  const b = imagem('p/b.png', { assinatura: 'B' });
  const registro = comImagemNova(comImagemNova(undefined, a), b);
  const falha = { detalhe: 'o slide mudou enquanto a imagem nova saía', em: '2026-11-16T13:00:00.000Z' };
  assertEquals(comEdicaoFalha(registro, falha), { ...registro, edicao_falhou: falha });
  // a reserva também fica
  const reserva = comReserva(registro, { motivo: 'copia', detalhe: 'x', em: 'agora' });
  assertEquals(comEdicaoFalha(reserva, falha), { ...reserva, edicao_falhou: falha });
  // a falha de antes é trocada pela nova; espaços do detalhe colapsam
  const duas = comEdicaoFalha(comEdicaoFalha(registro, falha), { detalhe: '  a IA de Imagem   falhou ', em: 'depois' });
  assertEquals(duas.edicao_falhou, { detalhe: 'a IA de Imagem falhou', em: 'depois' });
  // lixo no registro: imagens ruins saem; sem nada, só a falha em 'camadas'
  assertEquals(comEdicaoFalha({ versao: VERSAO_INTEIRO, metodo: 'imagem', atual: { path: '' }, anteriores: [a, 'x'] }, falha), {
    versao: VERSAO_INTEIRO, metodo: 'camadas', anteriores: [a], edicao_falhou: falha,
  });
  assertEquals(comEdicaoFalha('lixo', falha), { versao: VERSAO_INTEIRO, metodo: 'camadas', edicao_falhou: falha });
  assertEquals(comEdicaoFalha({ ...registro, reserva: { motivo: 'inventado', detalhe: 'x', em: 'y' } }, falha).reserva, undefined);
});

Deno.test('comImagemNova, comReserva e comDesfazer não carregam a falha da edição', () => {
  const a = imagem('p/a.png', { assinatura: 'A' });
  const b = imagem('p/b.png', { assinatura: 'B' });
  const falhou = comEdicaoFalha(comImagemNova(comImagemNova(undefined, a), b), { detalhe: 'x', em: 'y' });
  assertEquals(comImagemNova(falhou, imagem('p/c.png')).edicao_falhou, undefined);
  assertEquals(comReserva(falhou, { motivo: 'texto', detalhe: 'x', em: 'agora' }).edicao_falhou, undefined);
  assertEquals(comDesfazer(falhou, 'A')?.edicao_falhou, undefined);
});

Deno.test('comDesfazer: a imagem do slide restaurado volta a ser a atual, sem gerar', () => {
  const a = imagem('p/a.png', { assinatura: 'A' });
  const b = imagem('p/b.png', { assinatura: 'B' });
  const c = imagem('p/c.png', { assinatura: 'C' });
  // c é a atual; anteriores, a mais recente primeiro: b, a
  const registro = comImagemNova(comImagemNova(comImagemNova(undefined, a), b), c);
  assertEquals(registro.anteriores?.map((i) => i.path), ['p/b.png', 'p/a.png']);
  // desfazer para B: b vira a atual; c sai do registro (o arquivo fica); a segue nas anteriores
  assertEquals(comDesfazer(registro, 'B'), { versao: VERSAO_INTEIRO, metodo: 'imagem', atual: b, anteriores: [a] });
  // desfazer para A: as mais novas que a promovida (b) também saem
  assertEquals(comDesfazer(registro, 'A'), { versao: VERSAO_INTEIRO, metodo: 'imagem', atual: a });
  // a reserva sai: o slide volta a ser a imagem
  const emReserva = comReserva(registro, { motivo: 'texto', detalhe: 'x', em: 'agora' });
  assertEquals(comDesfazer(emReserva, 'C'), { versao: VERSAO_INTEIRO, metodo: 'imagem', atual: c, anteriores: [b, a] });
});

Deno.test('comDesfazer: a primeira com a assinatura (a mais recente) é a promovida', () => {
  const velha = imagem('p/velha.png', { assinatura: 'A' });
  const nova = imagem('p/nova.png', { assinatura: 'A' });
  const atual = imagem('p/atual.png', { assinatura: 'A' });
  // pedido só visual: a imagem nova tem a mesma assinatura das de antes
  const registro = comImagemNova(comImagemNova(comImagemNova(undefined, velha), nova), atual);
  assertEquals(comDesfazer(registro, 'A'), { versao: VERSAO_INTEIRO, metodo: 'imagem', atual: nova, anteriores: [velha] });
});

Deno.test('comDesfazer: sem imagem com a assinatura nas anteriores, null (nada muda)', () => {
  const a = imagem('p/a.png', { assinatura: 'A' });
  const b = imagem('p/b.png', { assinatura: 'B' });
  const registro = comImagemNova(comImagemNova(undefined, a), b);
  assertEquals(comDesfazer(registro, 'Z'), null);
  // a atual já tem a assinatura restaurada, mas as anteriores não: null
  assertEquals(comDesfazer(registro, 'B'), null);
  // registro sem anteriores
  assertEquals(comDesfazer(comImagemNova(undefined, a), 'A'), null);
  assertEquals(comDesfazer(comReserva(undefined, { motivo: 'texto', detalhe: 'x', em: 'agora' }), 'A'), null);
  // lixo e versão desconhecida
  for (const lixo of [undefined, null, 'x', {}, { versao: 2, anteriores: [a] }, { versao: VERSAO_INTEIRO, anteriores: 'x' }]) {
    assertEquals(comDesfazer(lixo, 'A'), null, JSON.stringify(lixo));
  }
  // imagem sem caminho nas anteriores não é promovida
  assertEquals(comDesfazer({ versao: VERSAO_INTEIRO, metodo: 'imagem', atual: b, anteriores: [{ assinatura: 'A' }, a] }, 'A'), {
    versao: VERSAO_INTEIRO, metodo: 'imagem', atual: a,
  });
});

Deno.test('pedidoDeRefazer: o pedido que é só refazer, em qualquer caixa, acento e cortesia', () => {
  for (const pedido of [
    'refazer', 'Refaça', 'REFAZ', 'refaz este slide', 'Refaça este slide, por favor.', 'refazer o slide do zero',
    'faça de novo', 'Faz de novo!', 'crie de novo', 'Gere de novo', 'gerar de novo', 'gerar outra versão', 'outra versão',
    'nova versão', 'Do zero.', 'recomeçar', 'Recomece', 'tente de novo', 'tenta novamente', 'pode refazer?', 'quero outra versão',
    'gere uma nova imagem', 'refaça a imagem', 'recriar', 'de novo', 'tudo de novo', 'me dá outra opção', 'refazer slide',
  ]) {
    assert(pedidoDeRefazer(pedido), pedido);
  }
});

Deno.test('pedidoDeRefazer: pedido com mudança concreta não é refazer', () => {
  for (const pedido of [
    'Troque o título por X de novo', 'refazer com fundo azul', 'faça de novo com o título maior', 'outra versão com a foto de um cachorro',
    'deixe o fundo azul', 'troque a foto', 'refazer o título', 'mude a cor', '', '   ', '!!!', 'por favor', 'este slide',
    'de novo o mesmo erro aqui', 'não refazer',
  ]) {
    assert(!pedidoDeRefazer(pedido), pedido);
  }
  assert(!pedidoDeRefazer(undefined as unknown as string));
  assert(!pedidoDeRefazer(42 as unknown as string));
});
