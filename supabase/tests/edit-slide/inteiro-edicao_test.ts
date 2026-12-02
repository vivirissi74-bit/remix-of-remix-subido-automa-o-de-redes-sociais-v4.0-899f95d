import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { aplicarDesenhoNaPlanta, type UnidadeEditavel } from '../../functions/_shared/editar-slide.ts';
import type { PlanSlide } from '../../functions/_shared/reference-plan.ts';
import type { PatchDaPlanta, PatchDeBloco } from '../../functions/_shared/slide-design.ts';
import { assinaturaDoInteiro, comImagemNova, DETALHE_MAX, VERSAO_INTEIRO, type ImagemInteira } from '../../functions/_shared/slide-inteiro.ts';
import type { TweetCardSlide } from '../../functions/_shared/types.ts';

import {
  comEdicaoFalhaERecusada,
  DETALHE_DA_EDICAO,
  detalheDoDesfecho,
  estadoDoInteiro,
  fotoDaImagem2,
  MSG_IMAGEM_ATUAL_SUMIU,
  MSG_MODELO_NAO_MUDA_IMAGEM,
  mudancaDaEntrega,
  pendenciasDoSlide,
  refazerDoPedido,
  respostaDoInteiro,
  slideDaImagemNova,
  rotaDaEdicao,
  soTextoMudou,
} from '../../functions/edit-slide/inteiro-edicao.ts';
import { DETALHE_DA_COTA, DETALHE_DA_RESERVA, desfechoDaRodada, detalheDaRecusa, detalheDoTexto, detalheSemConferencia } from '../../functions/edit-slide/slide-inteiro.ts';

Deno.test('rotaDaEdicao: sem registro, o caminho de hoje; com registro, pela IA de imagem e pela imagem que vale', () => {
  for (const imagemVale of [true, false]) {
    for (const capaz of [true, false]) {
      for (const refazer of [true, false]) {
        assertEquals(rotaDaEdicao({ temRegistro: false, imagemVale, capaz, refazer }), 'hoje', JSON.stringify({ imagemVale, capaz, refazer }));
      }
    }
  }
  for (const refazer of [true, false]) {
    // a IA de imagem não cria: a imagem não muda (400); sem imagem que vale, o caminho de hoje
    assertEquals(rotaDaEdicao({ temRegistro: true, imagemVale: true, capaz: false, refazer }), 'recusa_modelo');
    assertEquals(rotaDaEdicao({ temRegistro: true, imagemVale: false, capaz: false, refazer }), 'hoje');
    // capaz: edita a imagem que vale, ou cria do original o slide que segue com o desenho de antes
    assertEquals(rotaDaEdicao({ temRegistro: true, imagemVale: true, capaz: true, refazer }), 'imagem');
    assertEquals(rotaDaEdicao({ temRegistro: true, imagemVale: false, capaz: true, refazer }), 'recriar');
  }
});

function plano() {
  return {
    papel: 'capa',
    fundo: '#000000',
    blocos: [
      { id: 'b1', papel: 'manchete', x: 0, y: 0, l: 100, a: 20 },
      { id: 'b2', papel: 'texto', x: 0, y: 30, l: 100, a: 20 },
    ],
  };
}

function slide(index: number, blocks: Record<string, string> = { b1: 'Título', b2: 'Corpo' }): TweetCardSlide {
  return { index, text: 'x', blocks, reference: { plan: plano(), fontes: { titulo: 'Inter', texto: 'Inter' }, usar_marca: false } } as TweetCardSlide;
}

function imagem(path: string, assinatura: string): ImagemInteira {
  return {
    path, assinatura, largura: 928, altura: 1152, provider: 'lovable-gateway', model: 'google/gemini-3-pro-image', tentativas: 1,
    origem: 'original', conferencia: { copia: 'ok', texto: 'ok' }, gerado_em: '2026-11-16T12:00:00.000Z',
  };
}

Deno.test('estadoDoInteiro: registro só em carrossel, slide de modelo e versão conhecida; imagem que vale pela assinatura', () => {
  const s0 = slide(0);
  const s1 = slide(1);
  const comImagem = comImagemNova(undefined, imagem('p/inteiro-0-1.png', assinaturaDoInteiro(s0)));
  const velha = comImagemNova(undefined, imagem('p/inteiro-1-1.png', 'outra'));
  const adapted = { slides: [s0, s1, { index: 2, text: 'editorial' }], inteiros: { '0': comImagem, '1': velha, '2': { versao: VERSAO_INTEIRO, metodo: 'camadas' } } };

  const e0 = estadoDoInteiro('instagram_carousel', adapted, 0);
  assertEquals([e0.temRegistro, e0.imagemVale], [true, true]);
  assertEquals(e0.slide?.index, 0);
  // texto mudou depois da imagem: tem registro, a imagem não vale
  const e1 = estadoDoInteiro('instagram_carousel', adapted, 1);
  assertEquals([e1.temRegistro, e1.imagemVale], [true, false]);
  // slide sem planta: sem registro, mesmo com o mapa preenchido
  assertEquals(estadoDoInteiro('instagram_carousel', adapted, 2).temRegistro, false);
  // slide que não existe
  assertEquals(estadoDoInteiro('instagram_carousel', adapted, 7), { slide: null, registro: undefined, temRegistro: false, imagemVale: false });
  // outro formato não tem registro
  assertEquals(estadoDoInteiro('instagram_stories', adapted, 0).temRegistro, false);
  // peça antiga sem `inteiros`, versão desconhecida ou lixo: sem registro
  assertEquals(estadoDoInteiro('instagram_carousel', { slides: [s0] }, 0).temRegistro, false);
  assertEquals(estadoDoInteiro('instagram_carousel', { slides: [s0], inteiros: { '0': { versao: 99, metodo: 'imagem' } } }, 0).temRegistro, false);
  assertEquals(estadoDoInteiro('instagram_carousel', { slides: [s0], inteiros: 'lixo' }, 0).temRegistro, false);
  assertEquals(estadoDoInteiro('instagram_carousel', { slides: 'lixo', inteiros: { '0': comImagem } }, 0).temRegistro, false);
  // o slide é achado pelo `index` dele, a mesma chave de `inteiros`
  const fora = { slides: [s1, s0], inteiros: { '0': comImagem } };
  assertEquals(estadoDoInteiro('instagram_carousel', fora, 0).imagemVale, true);
});

Deno.test('detalheDoDesfecho: grava sem detalhe; reserva com o motivo; recusa pela cota ou pelo porquê', () => {
  const ok = { formato: 'ok' as const, copia: { copiou: false, conferida: true }, texto: { resultado: 'ok' as const, detalhe: '' }, imagemDaCopia: 1 };
  assertEquals(detalheDoDesfecho(desfechoDaRodada(ok)), null);
  // reservas: o mesmo detalhe que a criação grava
  assertEquals(detalheDoDesfecho(desfechoDaRodada({ ...ok, formato: 'fora' })), DETALHE_DA_RESERVA.proporcao);
  assertEquals(detalheDoDesfecho(desfechoDaRodada({ ...ok, copia: { copiou: true, conferida: true }, imagemDaCopia: 2 })), DETALHE_DA_RESERVA.copia);
  const divergente = { ...ok, texto: { resultado: 'divergente' as const, detalhe: 'faltou “x”' } };
  assertEquals(detalheDoDesfecho(desfechoDaRodada(divergente)), detalheDoTexto('faltou “x”'));
  // a passada seguinte barrada pela cota ou com falha: nada muda, com o porquê
  assertEquals(detalheDoDesfecho(desfechoDaRodada({ ...divergente, interrompida: 'cota' })), DETALHE_DA_COTA);
  assertEquals(detalheDoDesfecho(desfechoDaRodada({ ...divergente, interrompida: 'erro' })), detalheDaRecusa('erro'));
  // nova tentativa sem conferência da cópia: com a causa, quando se sabe
  assertEquals(detalheDoDesfecho(desfechoDaRodada({ ...ok, copia: { copiou: false, conferida: false }, imagemDaCopia: 2 })), detalheDaRecusa(undefined));
  assertEquals(
    detalheDoDesfecho(desfechoDaRodada({ ...ok, copia: { copiou: false, conferida: false, falha: 'prazo' }, imagemDaCopia: 2 })),
    detalheSemConferencia('copia', 'prazo'),
  );
  // a edição sem o original para comparar
  assertEquals(
    detalheDoDesfecho(desfechoDaRodada({ ...ok, copia: { copiou: false, conferida: false, falha: 'sem_original' }, imagemDaCopia: 2 })),
    'não deu para conferir se a imagem nova repetia o post original (o modelo não tem mais a imagem original deste slide)',
  );
});

Deno.test('detalhes da mudança que não entrou: minúsculos, sem ponto final, curtos e sem bastidor', () => {
  const todos = [
    ...Object.values(DETALHE_DA_EDICAO), ...Object.values(DETALHE_DA_RESERVA), DETALHE_DA_COTA,
    detalheDaRecusa('erro'), detalheDaRecusa(undefined), detalheDoTexto(''),
    ...(['erro', 'prazo', 'vazia', 'fora_do_formato', 'sem_original'] as const).flatMap((f) => [detalheSemConferencia('copia', f), detalheSemConferencia('texto', f)]),
  ];
  for (const d of todos) {
    assertEquals(d[0], d[0].toLowerCase(), d);
    assert(!d.endsWith('.'), d);
    assert(d.length <= DETALHE_MAX, d);
    assert(!/conector|edge|vault|job|provider|lovable|upload|bucket/i.test(d), d);
  }
  assertEquals(DETALHE_DA_COTA, 'o limite de imagens desta hora acabou');
  assertEquals(DETALHE_DA_EDICAO.falhou, 'a IA de Imagem falhou ao criar a imagem nova');
  assertEquals(DETALHE_DA_EDICAO.slide_mudou, 'o slide mudou enquanto a imagem nova saía');
  assertEquals(DETALHE_DA_EDICAO.sem_guardar, 'a imagem nova saiu, mas não deu para guardar');
});

Deno.test('respostaDoInteiro: a tela não pede foto nem conferência; provider e model da IA de Imagem', () => {
  const modelo = { driver: 'lovable-gateway' as const, model: 'google/gemini-3-pro-image' };
  assertEquals(respostaDoInteiro(modelo), {
    inteiro_gerando: true, gerar_foto: false, conferir: [], provider: 'lovable-gateway', model: 'google/gemini-3-pro-image',
  });
  assertEquals(respostaDoInteiro(modelo, 'Fundo azul.').resumo, 'Fundo azul.');
  const r = respostaDoInteiro(modelo, '');
  assert(!('resumo' in r));
  assert(!('confere' in r) && !('confere_foto' in r));
});

Deno.test('pendenciasDoSlide: a do slide é trocada pelos números novos; as outras ficam', () => {
  const flags = ['Slide 1: confira 10', 'Slide 3: confira 5, 7', 'Legenda: confira 2'];
  assertEquals(pendenciasDoSlide(flags, 2, ['40%']), ['Slide 1: confira 10', 'Legenda: confira 2', 'Slide 3: confira 40%']);
  // sem número novo, a pendência do slide sai (a mesma regra da edição de hoje)
  assertEquals(pendenciasDoSlide(flags, 2, []), ['Slide 1: confira 10', 'Legenda: confira 2']);
  assertEquals(pendenciasDoSlide(undefined, 0, ['3']), ['Slide 1: confira 3']);
  assertEquals(pendenciasDoSlide(['x', 42, null], 0, []), ['x']);
});

Deno.test('frases da edição do slide que é imagem: com o próximo passo e sem jargão', () => {
  assertEquals(
    MSG_MODELO_NAO_MUDA_IMAGEM,
    'Este slide é uma imagem, e a IA de imagem escolhida não muda imagem. Próximo: escolha em Ajustes › IA uma IA de imagem que crie a partir de outra imagem, como as do Gemini (inclusas) ou o GPT Image (pela chave da OpenAI).',
  );
  assertStringIncludes(MSG_IMAGEM_ATUAL_SUMIU, 'Próximo:');
  assertStringIncludes(MSG_IMAGEM_ATUAL_SUMIU, '“O que mudar neste slide”');
});

Deno.test('refazerDoPedido: a frase de refazer só vale sem foto anexada; com foto, o pedido é edição normal', () => {
  for (const frase of ['refazer', 'Refaça este slide', 'faça de novo']) {
    assertEquals(refazerDoPedido(frase, 0), true, frase);
    // a foto anexada não é jogada fora: segue pela IA de texto, como qualquer pedido
    assertEquals(refazerDoPedido(frase, 1), false, frase);
    assertEquals(refazerDoPedido(frase, 3), false, frase);
  }
  assertEquals(refazerDoPedido('Deixe o fundo azul', 0), false);
  assertEquals(refazerDoPedido('Use a foto que anexei', 1), false);
});

// ── A decisão da rota 'recriar' e a Imagem 2 da rota 'imagem', com a aplicação real do patch ──

const PLANTA: PlanSlide = {
  papel: 'miolo',
  fundo: '#d4773a',
  blocos: [
    { id: 'b1', papel: 'foto', x: 40, y: 12, l: 55, a: 77, estilo: 'Foto de estúdio, luz suave.' },
    { id: 'b2', papel: 'manchete', x: 6, y: 26, l: 36, a: 7, max_caracteres: 20 },
    { id: 'b3', papel: 'texto', x: 6, y: 41, l: 36, a: 33, max_caracteres: 40 },
  ],
};
const SLIDE_DE_PLANTA: UnidadeEditavel = {
  index: 2,
  text: 'Sono é saúde\nCães dormem até 14 horas por dia.',
  blocks: { b2: 'Sono é saúde', b3: 'Cães dormem até 14 horas por dia.' },
  reference: { plan: PLANTA, fontes: { titulo: 'Montserrat', texto: 'Open Sans' }, usar_marca: false },
  visual: 'photo',
  image_brief: 'Cachorro dormindo no sofá.',
  image_path: 'p/velha.png',
  photo_promoted: true,
};
const blocoDoPatch = (extra: Partial<PatchDeBloco>): PatchDeBloco => ({
  acao: 'alterar', id: '', papel: 'manter', texto: '', x: -1, y: -1, l: -1, a: -1, tamanho: -1, peso: -1,
  alinhamento: 'manter', cor: '', fundo: '', raio: -1, caixa_alta: 'manter', sublinhado: 'manter', fonte: 'manter', camada: 'manter',
  ...extra,
});
const patchDe = (extra: Partial<PatchDaPlanta> = {}): PatchDaPlanta => ({
  resumo: 'Texto mais curto.', blocos: [blocoDoPatch({ id: 'b3', texto: 'Cães dormem até 14 horas.' })], grafismos: [],
  foto: 'manter', image_brief: '', foto_marca: 0, fora_do_alcance: '', ...extra,
});
const OPCOES = { fotosDaMarca: 3, anexo: true, imagens: 2 };

/** A mudança como o index.ts monta depois de gravar: a entrega e a aplicação do mesmo patch. */
function mudancaDo(patch: PatchDaPlanta, refazer_camadas?: boolean) {
  const aplicado = aplicarDesenhoNaPlanta(SLIDE_DE_PLANTA, patch, OPCOES);
  assertEquals(aplicado.erro, undefined, JSON.stringify(patch));
  return mudancaDaEntrega(SLIDE_DE_PLANTA, aplicado, { gerar_foto: aplicado.gerarFoto, ...(refazer_camadas ? { refazer_camadas } : {}) });
}

Deno.test('soTextoMudou: só texto cria do original; foto nova, foto de fora, foto de base ou planta nova não', () => {
  // só o texto de um bloco: a imagem pode sair do original com os textos de agora
  assertEquals(soTextoMudou(mudancaDo(patchDe())), true);
  // o desenho mudou: mover, aumentar ou pintar um bloco, tirar a foto
  assertEquals(soTextoMudou(mudancaDo(patchDe({ blocos: [blocoDoPatch({ id: 'b3', x: 10 })] }))), false);
  assertEquals(soTextoMudou(mudancaDo(patchDe({ blocos: [blocoDoPatch({ id: 'b2', cor: '#112233', texto: 'Sono é vida' })] }))), false);
  assertEquals(soTextoMudou(mudancaDo(patchDe({ blocos: [], foto: 'remover' }))), false);
  // foto nova (generate-image), da marca, anexada, ou a partir de outra (do slide ou anexada)
  assertEquals(soTextoMudou(mudancaDo(patchDe({ foto: 'trocar', image_brief: 'Gato no tapete.' }))), false);
  assertEquals(soTextoMudou(mudancaDo(patchDe({ foto: 'marca', foto_marca: 2 }))), false);
  assertEquals(soTextoMudou(mudancaDo(patchDe({ foto: 'anexo', foto_base: 1 }))), false);
  assertEquals(soTextoMudou(mudancaDo(patchDe({ foto: 'a_partir_de', image_brief: 'À noite.', foto_base: 0 }))), false);
  assertEquals(soTextoMudou(mudancaDo(patchDe({ foto: 'a_partir_de', image_brief: 'À noite.', foto_base: 2 }))), false);
  // o desenho em camadas pediu para ser refeito (bloco com texto que passou a existir ou sumiu)
  assertEquals(soTextoMudou(mudancaDo(patchDe(), true)), false);
});

Deno.test('soTextoMudou: cada sinal sozinho barra; planta que não dá para ler não é só texto', () => {
  const igual = { gerar_foto: false, plantaAntes: PLANTA, plantaDepois: structuredClone(PLANTA) };
  assertEquals(soTextoMudou(igual), true);
  assertEquals(soTextoMudou({ ...igual, gerar_foto: true }), false);
  assertEquals(soTextoMudou({ ...igual, fotoDeFora: { origem: 'marca', numero: 1 } }), false);
  assertEquals(soTextoMudou({ ...igual, fotoDeFora: { origem: 'anexo', numero: 1 } }), false);
  // a foto do próprio slide como base também é foto mudando
  assertEquals(soTextoMudou({ ...igual, fotoBase: { numero: 0 } }), false);
  assertEquals(soTextoMudou({ ...igual, refazer_camadas: true }), false);
  assertEquals(soTextoMudou({ ...igual, plantaAntes: null }), false);
  assertEquals(soTextoMudou({ ...igual, plantaDepois: null }), false);
  assertEquals(soTextoMudou({ ...igual, plantaAntes: 'lixo', plantaDepois: 'lixo' }), false);
  assertEquals(soTextoMudou({ ...igual, plantaDepois: { ...PLANTA, fundo: '#000000' } }), false);
});

Deno.test('fotoDaImagem2: só a foto de fora que o patch escolheu, com o uso dela', () => {
  assertEquals(fotoDaImagem2({}), null);
  assertEquals(fotoDaImagem2({ fotoDeFora: { origem: 'marca', numero: 2 } }), { origem: 'marca', numero: 2, uso: 'marca' });
  assertEquals(fotoDaImagem2({ fotoDeFora: { origem: 'anexo', numero: 3 } }), { origem: 'anexo', numero: 3, uso: 'anexo' });
  // pedido antigo, com um anexo só: a 1 (a regra de trazerFotoDeFora)
  assertEquals(fotoDaImagem2({ fotoDeFora: { origem: 'anexo', numero: 0 } }), { origem: 'anexo', numero: 1, uso: 'anexo' });
  // base da foto nova: a imagem do pedido vai como base; a foto do próprio slide já é a Imagem 1
  assertEquals(fotoDaImagem2({ fotoBase: { numero: 2 } }), { origem: 'anexo', numero: 2, uso: 'base' });
  assertEquals(fotoDaImagem2({ fotoBase: { numero: 0 } }), null);
});

Deno.test('fotoDaImagem2 com a aplicação real: anexo só de referência não vira Imagem 2', () => {
  const escolha = (patch: PatchDaPlanta) => fotoDaImagem2(aplicarDesenhoNaPlanta(SLIDE_DE_PLANTA, patch, OPCOES));
  // a foto 2 da marca, não o primeiro anexo
  assertEquals(escolha(patchDe({ foto: 'marca', foto_marca: 2 })), { origem: 'marca', numero: 2, uso: 'marca' });
  // a segunda imagem do pedido, não a primeira
  assertEquals(escolha(patchDe({ foto: 'anexo', foto_base: 2 })), { origem: 'anexo', numero: 2, uso: 'anexo' });
  assertEquals(escolha(patchDe({ foto: 'a_partir_de', image_brief: 'À noite.', foto_base: 1 })), { origem: 'anexo', numero: 1, uso: 'base' });
  // patch que não usa foto de fora (o anexo era referência): sem Imagem 2
  assertEquals(escolha(patchDe()), null);
  assertEquals(escolha(patchDe({ foto: 'trocar', image_brief: 'Gato no tapete.' })), null);
  assertEquals(escolha(patchDe({ foto: 'a_partir_de', image_brief: 'À noite.', foto_base: 0 })), null);
});

// Lote 54 (24/11/2026): a última imagem reprovada da edição fica guardada para julgar a conferência
Deno.test('comEdicaoFalhaERecusada: o caminho da imagem reprovada vai em edicao_falhou; sem ele, o registro de sempre', () => {
  const falha = { detalhe: 'a imagem nova repetia o post original', em: '2026-11-24T12:00:00.000Z', imagens: 3 };
  const com = comEdicaoFalhaERecusada({ versao: VERSAO_INTEIRO, metodo: 'camadas' }, falha, 'p1/recusada-1.png');
  assertEquals(com.edicao_falhou, { detalhe: falha.detalhe, em: falha.em, imagens: 3, recusada_path: 'p1/recusada-1.png' } as typeof com.edicao_falhou);
  for (const sem of [null, undefined, '']) {
    const r = comEdicaoFalhaERecusada({ versao: VERSAO_INTEIRO, metodo: 'camadas' }, falha, sem);
    assert(!('recusada_path' in (r.edicao_falhou ?? {})), String(sem));
  }
  // cabe no registro como JSON
  assertEquals(JSON.parse(JSON.stringify(com)), com);
});

// ── R6 (revisão dos Lotes 60/61): o ajuste à mão da imagem de antes não vai para a imagem nova ──

Deno.test('slideDaImagemNova: o ajuste à mão sai do slide que entra com a imagem nova; os outros ajustes ficam', () => {
  const manual = { blocos: { b1: { dx: 12, dy: -30 } }, tamanhos: { b1: { x: 1.4, y: 1.4 } }, ordem: { b1: 9 }, ocultos: ['b2'] };
  const slide = { index: 2, text: 'x', blocks: { b1: 'Título' }, ajustes: { manual, alinhamento: 'centro' } };
  const novo = slideDaImagemNova(slide as never) as unknown as Record<string, unknown>;
  // com a arte nova, as caixas dos textos são outras: o texto deslocado cairia em outro lugar
  assertEquals(novo.ajustes, { alinhamento: 'centro' });
  assertEquals(novo.blocks, { b1: 'Título' });
  // sem outro ajuste, o campo sai
  assertEquals('ajustes' in (slideDaImagemNova({ index: 0, text: 'x', ajustes: { manual } } as never) as object), false);
  // sem ajuste à mão: o mesmo slide
  const limpo = { index: 0, text: 'x' };
  assertEquals(slideDaImagemNova(limpo as never), limpo as never);
});
