import { assert, assertEquals } from 'jsr:@std/assert@1';
import { blocosAcima, limitesGuardados, escreverNoModelo, referenceCarousel, type ReferenceCarouselParams, semSinalDobrado, seriesDoSlide, signsAround, applyShortened, buildReferenceSlides, cutAtSentence, shortenRequest, focusHint, missingAccents, missingSubject, photoAspect, plantPhotoPrompt, cutoutPhotoPrompt, subjectTerms, quietHint, referenceSchema, referenceSystem, styleHint, techniqueOnly } from '../../functions/_shared/reference-carousel.ts';
import type { VisualModel } from '../../functions/_shared/reference-plan.ts';
import { unidadesSemFoto } from '../../functions/_shared/fotos-automaticas.ts';

// planta no formato real do modelo "Embalagem de fantasia com lista de itens" (10/11/2026), encurtada
const visual: VisualModel = {
  paleta: [{ hex: '#d4773a', parte: 0.23 }],
  fontes: { titulo: 'Montserrat', texto: 'Open Sans', aproximada: true },
  slides: [
    {
      papel: 'capa',
      fundo: '#d4773a',
      blocos: [
        { id: 'b1', papel: 'foto', x: 40, y: 12, l: 55, a: 77, estilo: 'Foto de estúdio, corpo inteiro.' },
        { id: 'b2', papel: 'assinatura', x: 3, y: 3, l: 32, a: 19 },
        { id: 'b3', papel: 'manchete', x: 6, y: 26, l: 36, a: 7, tamanho: 5.2, peso: 800, alinhamento: 'centro', cor: '#fbfcf9', max_caracteres: 35 },
        { id: 'b4', papel: 'texto', x: 6, y: 41, l: 36, a: 33, tamanho: 3.4, peso: 500, alinhamento: 'centro', cor: '#fdfcf6', max_caracteres: 80 },
      ],
    },
    {
      papel: 'fecho',
      fundo: '#b72628',
      blocos: [{ id: 'b1', papel: 'manchete', x: 10, y: 40, l: 80, a: 20, tamanho: 6, peso: 800, alinhamento: 'centro', cor: '#ffffff', caixa_alta: true, max_caracteres: 40 }],
    },
  ],
};

Deno.test('schema: um campo por bloco de texto e "foto" onde a planta tem foto', () => {
  const schema = referenceSchema(visual) as { required: string[]; properties: Record<string, { required: string[] }> };
  assertEquals(schema.required, ['s1', 's2']);
  assertEquals(schema.properties.s1.required, ['b3', 'b4', 'foto']);
  assertEquals(schema.properties.s2.required, ['b1']);
});

Deno.test('pedido: descreve cada bloco com o limite e põe o conteúdo acima da forma', () => {
  const system = referenceSystem(visual, 'Um item por slide, com lista bem-humorada.');
  // o alvo é o tamanho do original (limite ÷ 1,15); o limite fica como teto
  assert(system.includes('"b3": manchete, a frase principal do slide, cerca de 30 caracteres (nunca mais que 32; frase inteira).'));
  assert(system.includes('"b1": manchete, a frase principal do slide, cerca de 35 caracteres (nunca mais que 40; frase inteira), sai em maiúsculas.'));
  assert(system.includes('se conflitar com o conteúdo aprovado, o conteúdo manda'));
  // o estilo do modelo não vai para quem escreve: ele descreve a foto do post original
  assert(!system.includes('Foto de estúdio'));
});

Deno.test('monta os slides com o texto por bloco, a cópia da planta e a foto na proporção da caixa', () => {
  const { slides, issues } = buildReferenceSlides(
    {
      s1: { b3: 'Seu cão odeia o secador?', b4: 'Três sinais de medo que **passam batido** no banho.', foto: 'Cachorro pequeno enrolado numa toalha' },
      s2: { b1: 'Agende o banho sem estresse' },
    },
    visual,
    false,
  );
  assertEquals(issues, []);
  assertEquals(slides.length, 2);
  assertEquals(slides[0].blocks, { b3: 'Seu cão odeia o secador?', b4: 'Três sinais de medo que passam batido no banho.' });
  assertEquals(slides[0].text, 'Seu cão odeia o secador?\nTrês sinais de medo que passam batido no banho.');
  assertEquals(slides[0].visual, 'photo');
  assertEquals(slides[0].photo_promoted, true);
  assertEquals(slides[0].photo_aspect, '9:16');
  assert(slides[0].image_brief?.startsWith('Cachorro pequeno enrolado numa toalha Técnica fotográfica a seguir (use só o plano, o ângulo, a luz e o fundo; ignore qualquer objeto citado, o assunto é o descrito antes; se a cena acima citar outro fundo ou outra luz, vale esta técnica): Foto de estúdio, corpo inteiro.'));
  assert(slides[0].image_brief?.endsWith('sem margem ou borda desfocada em volta da foto.'));
  // a cópia da planta vai coerente: os textos (6 a 42) param antes da foto, que começa em 40
  const plantaDaPeca = {
    ...visual.slides[0],
    // caixa mais estreita (36 → 33), limite de letras na mesma proporção
    blocos: visual.slides[0].blocos.map((b) =>
      b.id === 'b3' ? { ...b, l: 33, max_caracteres: 32 } : b.id === 'b4' ? { ...b, l: 33, max_caracteres: 73 } : b,
    ),
  };
  assertEquals(slides[0].reference, { plan: plantaDaPeca, fontes: { titulo: 'Montserrat', texto: 'Open Sans' }, usar_marca: false, versao: 4 });
  // o modelo não muda
  assertEquals(visual.slides[0].blocos[2].l, 36);
  assertEquals(slides[1].visual, 'none');
  assertEquals(slides[1].image_brief, undefined);
});

Deno.test('texto um pouco acima do limite nunca é cortado no meio da frase; muito acima, vazio ou sem foto recusa', () => {
  // sem fim de frase que caiba: o texto fica inteiro e o bloco é marcado como longo
  const pouco = buildReferenceSlides(
    { s1: { b3: 'Seu cachorro tem medo do secador hoje', b4: 'ok', foto: 'x' }, s2: { b1: 'Fim' } },
    visual,
    true,
  );
  assertEquals(pouco.issues, []);
  assertEquals(pouco.long, ['slide 1, bloco b3']);
  assertEquals(pouco.slides[0].blocks?.b3, 'Seu cachorro tem medo do secador hoje');
  assertEquals(pouco.slides[0].reference?.usar_marca, true);

  // com fim de frase dentro do limite: encerra na frase inteira
  const frase = buildReferenceSlides(
    { s1: { b3: 'Seu cão tem medo do secador. E agora?', b4: 'ok', foto: 'x' }, s2: { b1: 'Fim' } },
    visual,
    false,
  );
  assertEquals(frase.long, []);
  assertEquals(frase.slides[0].blocks?.b3, 'Seu cão tem medo do secador.');

  const ruim = buildReferenceSlides(
    { s1: { b3: 'x'.repeat(60), b4: '', foto: '' }, s2: {} },
    visual,
    false,
  );
  assertEquals(ruim.issues.length, 4);
});

Deno.test('proporção da foto pela caixa do bloco', () => {
  assertEquals(photoAspect({ l: 100, a: 100 }), '4:5');
  assertEquals(photoAspect({ l: 100, a: 45 }), '16:9');
  assertEquals(photoAspect({ l: 84, a: 50 }), '4:3');
  assertEquals(photoAspect({ l: 55, a: 77 }), '9:16');
});

Deno.test('fotos automáticas: peça de modelo só pede foto onde a planta tem bloco de foto', () => {
  const { slides } = buildReferenceSlides({ s1: { b3: 'a', b4: 'b', foto: 'c' }, s2: { b1: 'd' } }, visual, false);
  assertEquals(unidadesSemFoto('instagram_carousel', { slides }), [0]);
  // capa sem foto na planta não ganha foto, ao contrário do editorial
  const semFotoNaCapa = [{ ...slides[1], index: 0 }, { ...slides[1], index: 1 }];
  assertEquals(unidadesSemFoto('instagram_carousel', { slides: semFotoNaCapa }), [0].slice(1));
});

Deno.test('foto com ponto de foco: o pedido diz onde fica o detalhe, dentro da caixa da foto', () => {
  assertEquals(focusHint({ x: 0, y: 0, l: 100, a: 100, foco: { x: 62, y: 55 } }), ' O detalhe principal fica à meia altura, no centro do quadro.');
  assertEquals(focusHint({ x: 40, y: 10, l: 60, a: 80, foco: { x: 92, y: 20 } }), ' O detalhe principal fica no alto, à direita do quadro.');
  assertEquals(focusHint({ x: 0, y: 0, l: 100, a: 100 }), '');
  const comFoco: VisualModel = {
    ...visual,
    slides: [{ ...visual.slides[0], blocos: [{ ...visual.slides[0].blocos[0], foco: { x: 90, y: 80 } }, ...visual.slides[0].blocos.slice(1)] }],
  };
  const { slides } = buildReferenceSlides({ s1: { b3: 'a', b4: 'b', foto: 'Lanterna traseira acesa' } }, comFoco, false);
  assert(slides[0].image_brief?.includes('O detalhe principal fica embaixo, à direita do quadro.'));
});

Deno.test('texto por cima da foto: o pedido manda deixar a área do texto calma', () => {
  // slide do modelo da BYD: foto no quadro inteiro e título no alto à esquerda
  const sobreFoto = {
    papel: 'miolo' as const,
    fundo: '#000206',
    blocos: [
      { id: 'b1', papel: 'foto' as const, x: 0, y: 0, l: 100, a: 100 },
      { id: 'b2', papel: 'manchete' as const, x: 6.2, y: 15.2, l: 32, a: 3.6, max_caracteres: 20 },
      { id: 'b3', papel: 'manchete' as const, x: 6.2, y: 19.8, l: 46, a: 8.5, max_caracteres: 30 },
    ],
  };
  const dica = quietHint(sobreFoto);
  assert(dica.includes('fica no alto, à esquerda do quadro é calma e pouco detalhada'));
  // a IA de imagem escreve na foto o que lê como "texto": a instrução não usa a palavra
  assert(!/texto|slide|letra/i.test(dica));
  assert(dica.includes('nunca uma faixa, tarja ou bloco de cor chapada'));
  // foto numa caixa ao lado do texto (embalagem): o texto não está sobre a foto
  assertEquals(quietHint(visual.slides[0]), '');
  assertEquals(quietHint(visual.slides[1]), '');
  const { slides } = buildReferenceSlides({ s1: { b2: 'PISO FIRME', b3: 'ESTABILIDADE NAS PATAS', foto: 'Patas de um cão sobre tapete' } }, { ...visual, slides: [sobreFoto] }, false);
  assert(slides[0].image_brief?.includes('é calma e pouco detalhada'));
  assert(slides[0].image_brief?.endsWith('sem margem ou borda desfocada em volta da foto.'));
});

Deno.test('estilo: objeto luminoso do post original não vai para a foto nova (caso real de 10/11/2026)', () => {
  assertEquals(
    techniqueOnly('Plano médio traseiro centralizado, iluminação de estúdio fria e sutil com elemento luminoso linear central vermelho em destaque, fundo escuro'),
    'Plano médio traseiro centralizado, iluminação de estúdio fria e sutil, fundo escuro',
  );
  assertEquals(
    techniqueOnly('Plano detalhe traseiro em ângulo 3/4, luz de estúdio rasante fria com textura luminosa geométrica em vermelho, fundo escuro'),
    'Plano detalhe traseiro em ângulo 3/4, luz de estúdio rasante fria, fundo escuro',
  );
  assertEquals(techniqueOnly('Close em ângulo 3/4, luz dura, faixa de LED azul, fundo liso'), 'Close em ângulo 3/4, luz dura, fundo liso');
  // slide 5 do mesmo modelo: a lataria e a lanterna vieram com outras palavras
  assertEquals(
    techniqueOnly('Close-up em ângulo 3/4 lateral, luz de estúdio rasante com reflexos metálicos azulados e elemento linear aceso em vermelho, fundo escuro'),
    'Close-up em ângulo 3/4 lateral, luz de estúdio rasante, fundo escuro',
  );
  // técnica comum passa inteira, inclusive "iluminação"
  assertEquals(techniqueOnly('Close, iluminação natural e suave, fundo desfocado'), 'Close, iluminação natural e suave, fundo desfocado');
  assert(!styleHint({ estilo: 'luz fria com elemento luminoso vermelho' }).includes('vermelho'));
});

Deno.test('pedido da foto de peça de modelo: só o brief e as regras de quadro, sem direção do editorial', () => {
  const pedido = plantPhotoPrompt(' Cão relaxado no banho morno. ', ['pessoas de jaleco']);
  assert(pedido.includes('Cão relaxado no banho morno.'));
  assert(pedido.includes('QUADRADO'));
  assert(pedido.includes('NUNCA inclua: pessoas de jaleco.'));
  assert(pedido.includes('sem códigos de cor'));
  // nada de paleta, lente ou "metade inferior lisa" (vinham da direção de arte do editorial)
  assert(!/#[0-9a-f]{6}/i.test(pedido));
  assert(!/metade inferior|Direção de arte|Linguagem fotográfica/i.test(pedido));
});

Deno.test('pedido da foto no tamanho da caixa (GPT Image pela chave): sem "quadrado" e sem avisar corte', () => {
  const emPe = plantPhotoPrompt('Cão relaxado no banho morno.', [], { proporcao: 0.8 });
  assert(emPe.startsWith('Fotografia em formato VERTICAL (mais alta que larga), UMA única cena contínua.'));
  assert(!emPe.includes('QUADRADO'));
  assert(!emPe.includes('O slide corta'));
  assert(emPe.includes('FORMATO FINAL: a fotografia preenche o quadro inteiro, encostando nas quatro bordas'));
  assert(emPe.includes('NUNCA colagem'));
  assert(plantPhotoPrompt('Cão.', [], { proporcao: 1.78 }).startsWith('Fotografia em formato HORIZONTAL (mais larga que alta)'));
  // caixa quadrada pedida no tamanho dela: quadrado, sem falar em corte
  const quadrada = plantPhotoPrompt('Cão.', [], { proporcao: 1 });
  assert(quadrada.startsWith('Fotografia em enquadramento QUADRADO (1:1)'));
  assert(!quadrada.includes('O slide corta'));
  // sem proporção (os outros modelos, ou tamanho recusado): o pedido de sempre
  assertEquals(plantPhotoPrompt('Cão.', [], { proporcao: null }), plantPhotoPrompt('Cão.'));
  assert(plantPhotoPrompt('Cão.').includes('O slide corta um pouco das laterais'));
});

Deno.test('acentuação: texto sem acento é recusado (caso real de 11/11/2026)', () => {
  assert(missingAccents([
    'A pelagem dupla do Golden transforma o ar quente em uma armadilha termica.',
    'Atendemos com ventilacao livre e suporte calmo. Fale conosco e agende a adaptacao gratuita.',
  ]));
  assert(!missingAccents([
    'A pelagem dupla do Golden transforma o ar quente em uma armadilha térmica.',
    'Atendemos com ventilação livre e suporte calmo. Fale conosco e agende a adaptação gratuita.',
  ]));
  // texto curto ou sem palavra que pede acento não é recusado
  assert(!missingAccents(['Banho canino', 'Chame no WhatsApp']));
  assert(!missingAccents(['O comportamento mudou com contato visual constante e pausas para carinho durante o processo todo.']));
});

Deno.test('sujeito do pedido: nomes próprios fora do começo da frase (caso real de 11/11/2026)', () => {
  assertEquals(subjectTerms('Por que o Shih Tzu precisa de escovação diária e como evitamos os nós sem estresse no banho'), ['Shih Tzu']);
  assertEquals(subjectTerms('Tudo sobre o Golden Retriever: origem, temperamento e cuidados'), ['Golden Retriever']);
  assertEquals(subjectTerms('Três cuidados com o piso, a água e o som que deixam o banho tranquilo'), []);
  assertEquals(subjectTerms('Lançamento do BYD Dolphin em São Paulo'), ['BYD Dolphin', 'São Paulo']);
});

Deno.test('sujeito do pedido: foto que não nomeia o sujeito é apontada', () => {
  const briefs = ['Tutor escovando a pelagem de um cão relaxado. Técnica fotográfica a seguir: close'];
  assertEquals(missingSubject(['Shih Tzu'], briefs), ['Shih Tzu']);
  assertEquals(missingSubject(['Shih Tzu'], ['Tutor escovando um shih tzu relaxado']), []);
  assertEquals(missingSubject(['São Paulo'], ['Rua de Sao Paulo ao entardecer']), []);
  assertEquals(missingSubject([], briefs), []);
});

Deno.test('estilo único: todas as fotos da peça seguem o estilo da primeira foto do modelo', async () => {
  const { estiloUnico } = await import('../../functions/_shared/reference-carousel.ts');
  const foto = (estilo?: string) => ({ id: 'f', papel: 'foto', x: 0, y: 0, l: 100, a: 50, ...(estilo ? { estilo } : {}) });
  const visual = {
    slides: [
      { fundo: '#fff', blocos: [foto('fotografia natural, luz de janela')] },
      { fundo: '#fff', blocos: [foto('Ilustração vetorial 2D recortada')] },
    ],
  } as unknown as Parameters<typeof estiloUnico>[0];
  if (estiloUnico(visual) !== 'fotografia natural, luz de janela') throw new Error('estilo da capa');
  const semEstilo = { slides: [{ fundo: '#fff', blocos: [foto()] }] } as unknown as Parameters<typeof estiloUnico>[0];
  if (estiloUnico(semEstilo) !== null) throw new Error('sem estilo = null');
});

Deno.test('recorte: caixa "recortada, sem fundo" vira recorte; o estilo da peça vem de uma foto comum', async () => {
  const { ehRecorte, estiloUnico } = await import('../../functions/_shared/reference-carousel.ts');
  if (!ehRecorte({ estilo: 'Ilustração vetorial 2D recortada, sem fundo' })) throw new Error('recorte');
  if (ehRecorte({ estilo: 'fotografia natural, luz de janela' })) throw new Error('foto comum');
  // "recorte" como termo de luz não é figura recortada (slide 8 do modelo da Riachuelo, 13/11/2026)
  if (ehRecorte({ estilo: 'Plano médio conjunto, luz de estúdio dramática com recorte lateral, degradê escuro na base' })) throw new Error('recorte lateral é luz');
  if (ehRecorte({ estilo: 'Retrato com luz de recorte e fundo escuro' })) throw new Error('luz de recorte é luz');
  if (!ehRecorte({ estilo: 'Pessoa em recorte, sem o fundo da foto, luz de estúdio com recorte lateral' })) throw new Error('recorte de verdade com luz de recorte');
  if (!ehRecorte({ estilo: 'Produto recortado sobre o slide' })) throw new Error('recortado');
  if (ehRecorte({ estilo: 'Retrato, contraluz forte criando recorte no cabelo' })) throw new Error('contraluz com recorte é luz');
  if (ehRecorte({ estilo: 'Close, luz recortada e dura, fundo liso' })) throw new Error('luz recortada é luz');
  if (!ehRecorte({ estilo: 'Produto em recorte lateral, pousado sobre o slide' })) throw new Error('recorte sem falar de luz é figura');
  if (!ehRecorte({ estilo: 'Fotografia com luz de estúdio, pessoa em recorte' })) throw new Error('luz num trecho, figura recortada no outro');
  if (ehRecorte({ estilo: 'Retrato, sujeito isolado por luz de recorte' })) throw new Error('isolado pela luz não é figura sem fundo');
  if (!ehRecorte({ estilo: 'Sujeito isolado sobre fundo branco, luz de estúdio' })) throw new Error('isolado sobre branco é recorte');
  const foto = (estilo: string) => ({ id: 'f', papel: 'foto', x: 0, y: 0, l: 50, a: 50, estilo });
  const visual = {
    slides: [
      { fundo: '#fff', blocos: [foto('Ilustração vetorial 2D recortada, sem fundo')] },
      { fundo: '#fff', blocos: [foto('fotografia natural ao ar livre')] },
    ],
  } as unknown as Parameters<typeof estiloUnico>[0];
  if (estiloUnico(visual) !== 'fotografia natural ao ar livre') throw new Error('estilo da peça pula o recorte');
});

// Capa de 15/11/2026: mulher recortada por cima do título gigante, lida como foto comum.
// Agora a leitura marca recortada / na_frente_do_texto, e o campo vale antes do texto do estilo.
Deno.test('recorte: o campo explícito da leitura vale; o texto do estilo continua valendo sem ele', async () => {
  const { ehRecorte } = await import('../../functions/_shared/reference-carousel.ts');
  assert(ehRecorte({ estilo: 'Plano médio frontal, luz de estúdio suave', recortada: true }));
  assert(ehRecorte({ estilo: 'Plano médio frontal, luz de estúdio suave', na_frente_do_texto: true }));
  assert(ehRecorte({ na_frente_do_texto: true }));
  // planta antiga, sem os campos: o texto do estilo ainda decide
  assert(ehRecorte({ estilo: 'Produto recortado sobre o slide' }));
  // nada disso: foto comum, inclusive com "recorte" como palavra de luz
  assert(!ehRecorte({ estilo: 'Plano médio frontal, luz de estúdio suave' }));
  assert(!ehRecorte({ estilo: 'Retrato, luz com recorte lateral' }));
  assert(!ehRecorte({}));
});

Deno.test('recorte: foto da planta na frente do título sai do slide com photo_cutout e o pedido do sujeito isolado', () => {
  const capa: VisualModel = {
    ...visual,
    slides: [
      {
        papel: 'capa',
        fundo: '#1a1a1a',
        blocos: [
          { id: 'b1', papel: 'manchete', x: 6, y: 8, l: 88, a: 30, tamanho: 14, peso: 900, alinhamento: 'centro', cor: '#ffffff', caixa_alta: true, max_caracteres: 30 },
          // o estilo não fala de recorte: só o campo da leitura diz que a figura é sem fundo
          { id: 'b2', papel: 'foto', x: 25, y: 22, l: 50, a: 78, estilo: 'Plano médio frontal, luz de estúdio suave', na_frente_do_texto: true },
        ],
      },
    ],
  };
  const { slides, issues } = buildReferenceSlides({ s1: { b1: 'Seu cão odeia o banho', foto: 'Mulher sorrindo com um cachorro no colo' } }, capa, false);
  assertEquals(issues, []);
  assertEquals(slides[0].photo_cutout, true);
  assertEquals(slides[0].photo_slot, 'b2');
  assert(slides[0].image_brief?.includes('isolado, recortado sobre um fundo branco liso'), slides[0].image_brief);
  // a mesma planta sem o campo: foto comum, como antes
  const semCampo: VisualModel = {
    ...capa,
    slides: [{ ...capa.slides[0], blocos: capa.slides[0].blocos.map(({ na_frente_do_texto: _n, ...b }) => b) }],
  };
  const comum = buildReferenceSlides({ s1: { b1: 'Seu cão odeia o banho', foto: 'Mulher sorrindo com um cachorro no colo' } }, semCampo, false);
  assertEquals(comum.slides[0].photo_cutout, undefined);
});

Deno.test('cutAtSentence: encerra em frase inteira ou devolve null, nunca corta no meio', () => {
  assertEquals(cutAtSentence('Curto.', 20), 'Curto.');
  assertEquals(cutAtSentence('Aplique bálsamo após o passeio. Proteja as almofadas contra o calor do asfalto.', 50), 'Aplique bálsamo após o passeio.');
  assertEquals(cutAtSentence('Aplique bálsamo próprio após o passeio para proteger a pele das almofadas contra o calor', 70), null);
  // fim de frase cedo demais (menos de 60% do limite) não serve
  assertEquals(cutAtSentence('Oi. Aplique bálsamo próprio após o passeio para proteger a pele', 40), null);
  // ponto de número no limite não é fim de frase
  assertEquals(cutAtSentence('O plano básico custa R$ 1.500 por mês', 26), null);
});

Deno.test('estilo por trecho e lista: marcas só onde o bloco tem o estilo, e não contam no limite', () => {
  const plano: VisualModel = {
    ...visual,
    slides: [
      {
        papel: 'miolo',
        fundo: '#ffffff',
        blocos: [
          { id: 'b1', papel: 'texto', x: 10, y: 10, l: 80, a: 20, tamanho: 3.6, peso: 500, max_caracteres: 40, destaque: '#2563eb' },
          { id: 'b2', papel: 'texto', x: 10, y: 40, l: 80, a: 40, tamanho: 3.6, peso: 500, max_caracteres: 60, marcador: '→', itens: 3, negrito_parcial: true },
          { id: 'b3', papel: 'texto', x: 10, y: 85, l: 80, a: 5, tamanho: 3, peso: 400, max_caracteres: 30 },
        ],
      },
    ],
  };
  const { slides, long } = buildReferenceSlides(
    {
      s1: {
        // 40 letras + marcas: as marcas não contam
        b1: 'Banho com [[hidratação]] e tosa à mão.',
        b2: '→ **Banho:** pelo macio\n\n**Tosa:** sem pressa\n- **Fotos:** no WhatsApp',
        // bloco sem estilo: marcas saem
        b3: 'Agende **já** pelo [[WhatsApp]]',
      },
    },
    plano,
    false,
  );
  assertEquals(long, []);
  assertEquals(slides[0].blocks?.b1, 'Banho com [[hidratação]] e tosa à mão.');
  assertEquals(slides[0].blocks?.b2, '**Banho:** pelo macio\n**Tosa:** sem pressa\n**Fotos:** no WhatsApp');
  assertEquals(slides[0].blocks?.b3, 'Agende já pelo WhatsApp');
  // o texto corrido da peça sai sem marcas
  assert(!slides[0].text?.includes('[['));
  assert(!slides[0].text?.includes('**'));
});

Deno.test('lista acima do limite perde itens do fim, nunca corta um item no meio', () => {
  const plano: VisualModel = {
    ...visual,
    slides: [{ papel: 'miolo', fundo: '#ffffff', blocos: [
      { id: 'b1', papel: 'texto', x: 10, y: 10, l: 80, a: 60, tamanho: 3.6, peso: 500, max_caracteres: 32, marcador: '•', itens: 3 },
    ] }],
  };
  const { slides } = buildReferenceSlides({ s1: { b1: 'Primeiro item aqui\nSegundo item\nTerceiro item longo' } }, plano, false);
  assertEquals(slides[0].blocks?.b1, 'Primeiro item aqui\nSegundo item');
});

Deno.test('fecharMarcas: fecha por linha e na ordem inversa da abertura', async () => {
  const { fecharMarcas } = await import('../../functions/_shared/reference-plan.ts');
  assertEquals(fecharMarcas('**a [[b'), '**a [[b]]**');
  assertEquals(fecharMarcas('**Banho:** ok\n**Tosa: sem pressa'), '**Banho:** ok\n**Tosa: sem pressa**');
  assertEquals(fecharMarcas('texto sem marca'), 'texto sem marca');
});

// modelo com a tipografia medida (13/11/2026): função de cada texto, linhas, legenda da foto e crédito
const medido: VisualModel = {
  paleta: [],
  fontes: { titulo: 'Inter', texto: 'Inter', aproximada: true },
  tipografia: { fator: 1.42, proporcao: 1.25 },
  slides: [
    {
      papel: 'miolo',
      fundo: '#ffffff',
      blocos: [
        { id: 'b1', papel: 'foto', x: 0, y: 0, l: 100, a: 45 },
        { id: 'b2', papel: 'manchete', x: 7, y: 50, l: 30, a: 4.5, tamanho: 5.28, medida: 'x', linhas: 1, max_caracteres: 12, funcao: 'título da seção' },
        { id: 'b3', papel: 'texto', x: 7, y: 58, l: 86, a: 9.5, tamanho: 2.69, medida: 'x', linhas: 3, entrelinha: 1.45, max_caracteres: 60, funcao: 'explica o "fato" principal' },
        { id: 'b4', papel: 'texto', x: 20, y: 30, l: 20, a: 2.4, tamanho: 1.43, medida: 'x', linhas: 2, max_caracteres: 30, conteudo: 'legenda', funcao: 'nome e cargo de cada pessoa da foto' },
        { id: 'b5', papel: 'texto', x: 7, y: 92, l: 40, a: 2, tamanho: 1.4, max_caracteres: 30, conteudo: 'credito' },
      ],
    },
  ],
};

Deno.test('pedido de modelo medido: função entre aspas, linhas, legenda da foto e crédito', () => {
  const system = referenceSystem(medido, '');
  assert(system.includes('"b2": manchete, a frase principal do slide; função no formato: "título da seção", cerca de 8 caracteres, numa linha só (nunca mais que 12; frase inteira).'));
  // aspas dentro da função saem: ela vai entre aspas, como dado
  assert(system.includes('"b3": texto, texto de apoio; função no formato: "explica o fato principal", cerca de 50 caracteres, em 3 linhas (nunca mais que 60; frase inteira).'));
  assert(system.includes('"b4": LEGENDA DA FOTO (pode ficar vazio); função no formato: "nome e cargo de cada pessoa da foto", cerca de 25 caracteres, em 2 linhas'));
  assert(system.includes('"b5": CRÉDITO (pode ficar vazio), cerca de 25 caracteres (nunca mais que 30; frase inteira).'));
  assert(system.includes('Só esses dois tipos de bloco podem ficar vazios.'));
});

Deno.test('legenda da foto e crédito podem vir vazios; texto do assunto, não. Peça nova de modelo é versão 4', () => {
  const ok = buildReferenceSlides({ s1: { b2: 'O alerta', b3: 'O mau hálito do cão é sinal de doença na gengiva.', b4: '', b5: '', foto: 'Shih Tzu no veterinário' } }, medido, false);
  assertEquals(ok.issues, []);
  assertEquals(ok.slides[0].blocks, { b2: 'O alerta', b3: 'O mau hálito do cão é sinal de doença na gengiva.', b4: '', b5: '' });
  assertEquals(ok.slides[0].text, 'O alerta\nO mau hálito do cão é sinal de doença na gengiva.');
  assertEquals(ok.slides[0].reference?.versao, 4);
  const vazio = buildReferenceSlides({ s1: { b2: '', b3: 'Texto.', b4: '', b5: '', foto: 'Shih Tzu' } }, medido, false);
  assertEquals(vazio.issues, ['slide 1, bloco b2: veio vazio']);
});

Deno.test('bloco acima do limite: o pedido de reescrita leva só ele, e a resposta só entra se couber', () => {
  const longo = 'O mau hálito do cão quase nunca é normal e costuma indicar doença periodontal';
  const built = buildReferenceSlides({ s1: { b2: 'O alerta', b3: longo, b4: '', b5: '', foto: 'Shih Tzu no veterinário' } }, medido, false);
  assertEquals(built.long, ['slide 1, bloco b3']);
  const { campos, schema, pedido } = shortenRequest(built.slides, built.long);
  assertEquals(campos.map((c) => c.chave), ['s1_b3']);
  assertEquals((schema as { required: string[] }).required, ['s1_b3']);
  assert(pedido.includes('"s1_b3" (até 50 caracteres):'));
  assert(pedido.includes(longo));
  const curto = applyShortened(built.slides, campos, { s1_b3: 'Mau hálito no cão indica doença na gengiva.' });
  assertEquals(curto[0].blocks?.b3, 'Mau hálito no cão indica doença na gengiva.');
  assertEquals(curto[0].text, 'O alerta\nMau hálito no cão indica doença na gengiva.');
  // resposta ainda longa, vazia ou ausente: fica o texto de antes
  assertEquals(applyShortened(built.slides, campos, { s1_b3: longo + ' em quase todos os casos' })[0].blocks?.b3, longo);
  assertEquals(applyShortened(built.slides, campos, {})[0].blocks?.b3, longo);
  // não mexe nos slides de entrada
  assertEquals(built.slides[0].blocks?.b3, longo);
});

// planta real do modelo bcdb78ee (13/11/2026), slide 7: três caixas de uma conta com os sinais entre elas
const conta = {
  papel: 'miolo' as const,
  fundo: '#0b0b0b',
  blocos: [
    { id: 'b6', papel: 'forma' as const, x: 9.2, y: 80.5, l: 81.6, a: 11 },
    { id: 'b7', papel: 'texto' as const, x: 13.5, y: 83.5, l: 21.5, a: 5, tamanho: 3.1, alinhamento: 'centro' as const, max_caracteres: 30 },
    { id: 'b8', papel: 'ornamento' as const, x: 38.8, y: 84.6, l: 2.5, a: 2.8, glifo: '+' },
    { id: 'b9', papel: 'texto' as const, x: 45.5, y: 83.5, l: 11, a: 5, tamanho: 3.1, alinhamento: 'centro' as const, max_caracteres: 20 },
    { id: 'b10', papel: 'ornamento' as const, x: 59.5, y: 84.6, l: 2.5, a: 2.8, glifo: '═' },
    { id: 'b11', papel: 'texto' as const, x: 66.5, y: 83.5, l: 20, a: 5, tamanho: 3.1, alinhamento: 'centro' as const, max_caracteres: 30 },
  ],
};

Deno.test('sinal de conta: quem escreve sabe do sinal desenhado, e o sinal dobrado sai do texto (13/11/2026)', () => {
  assertEquals(signsAround(conta, conta.blocos[1]), { depois: '+' });
  // "═" guardado em modelo lido antes de 14/11 vale "="
  assertEquals(signsAround(conta, conta.blocos[3]), { antes: '+', depois: '=' });
  assertEquals(signsAround(conta, conta.blocos[5]), { antes: '=' });
  const modelo = { ...visual, slides: [conta] };
  const system = referenceSystem(modelo, '');
  assert(system.includes('o slide já desenha "+" antes e "=" depois deste bloco: escreva só o termo, sem sinal'));
  assert(system.includes('formam uma conta lida da esquerda para a direita ("b7" + "b9" = "b11")'));
  const { slides, issues } = buildReferenceSlides({ s1: { b7: 'Tarefa repetida', b9: '+ custo real', b11: '= proposta certa' } }, modelo, false);
  assertEquals(issues, []);
  assertEquals(slides[0].blocks, { b7: 'Tarefa repetida', b9: 'custo real', b11: 'proposta certa' });
  // bloco sem sinal ao lado não perde nada: "+ de 30 clientes" numa manchete fica
  const { slides: livre } = buildReferenceSlides({ s1: { b3: '+ de 30 clientes', b4: 'Texto de apoio.', foto: 'Um cão' }, s2: { b1: 'Fim' } }, visual, false);
  assertEquals(livre[0].blocks?.b3, '+ de 30 clientes');
});

Deno.test('série de itens: o pedido diz quantos são e a regra proíbe prometer mais (as "4 perguntas" em 3 caixas)', () => {
  const lista = {
    papel: 'miolo' as const,
    fundo: '#0b0b0b',
    blocos: [
      { id: 'b1', papel: 'manchete' as const, x: 10.8, y: 9.9, l: 48, a: 5.9, tamanho: 6.17, max_caracteres: 20 },
      { id: 'b3', papel: 'texto' as const, x: 15.19, y: 35.9, l: 66, a: 10.9, tamanho: 3.72, alinhamento: 'esquerda' as const, max_caracteres: 90 },
      { id: 'b4', papel: 'texto' as const, x: 15.19, y: 58.1, l: 65, a: 7.3, tamanho: 3.72, alinhamento: 'esquerda' as const, max_caracteres: 70 },
      { id: 'b5', papel: 'texto' as const, x: 15.19, y: 78.5, l: 66, a: 7.3, tamanho: 3.72, alinhamento: 'centro' as const, max_caracteres: 70 },
    ],
  };
  assertEquals(seriesDoSlide(lista), ['- Os blocos "b3", "b4" e "b5" são uma série de 3 itens irmãos: se o slide citar quantos são, o número é 3.']);
  const system = referenceSystem({ ...visual, slides: [lista] }, '');
  assert(system.includes('Quantidade prometida é quantidade entregue'));
  // a cópia da planta na peça sai com os três itens no mesmo alinhamento; o modelo não muda
  const { slides } = buildReferenceSlides({ s1: { b1: 'As 3 perguntas', b3: 'Um.', b4: 'Dois.', b5: 'Três.' } }, { ...visual, slides: [lista] }, false);
  assertEquals(slides[0].reference?.plan.blocos.map((b) => b.alinhamento), [undefined, 'esquerda', 'esquerda', 'esquerda']);
  assertEquals(lista.blocos[3].alinhamento, 'centro');
});

Deno.test('capa: letras claras sobre a foto pedem a área escura; nas cores da marca o tom não é dito', () => {
  const capa = {
    papel: 'capa' as const,
    fundo: '#000000',
    blocos: [
      { id: 'b1', papel: 'foto' as const, x: 0, y: 0, l: 100, a: 100, estilo: 'Plano médio frontal, luz fria de estúdio, fundo escuro desfocado' },
      { id: 'b2', papel: 'manchete' as const, x: 24, y: 7, l: 52, a: 9, cor: '#ffffff', max_caracteres: 20 },
    ],
  };
  assert(quietHint(capa, { tom: true }).endsWith('Essa parte da cena é escura, em tons fechados e de baixa luminosidade.'));
  assert(!quietHint(capa).includes('escura'));
  const modelo = { ...visual, slides: [capa] };
  const brief = buildReferenceSlides({ s1: { b2: 'Vender IA', foto: 'Empresário de camisa azul' } }, modelo, false).slides[0].image_brief ?? '';
  assert(brief.includes('fundo escuro desfocado.'));
  assert(brief.includes('em tons fechados'));
  // o fecho do pedido não desmente mais a técnica ("sem fundo desfocado em volta")
  assert(!brief.includes('sem fundo desfocado'));
  assert(!/texto|letra/i.test(brief.split('Composição:')[1] ?? ''));
  const daMarca = buildReferenceSlides({ s1: { b2: 'Vender IA', foto: 'Empresário de camisa azul' } }, modelo, true).slides[0].image_brief ?? '';
  assert(!daMarca.includes('em tons fechados'));
  // quem escreve é avisado de que fundo e luz vêm do formato
  assert(referenceSystem(modelo, '').includes('Não descreva a cor nem o tipo do fundo, a luz, o enquadramento'));
});

Deno.test('sinal dobrado: só sai o sinal igual ao desenhado; o menos do número e o hífen ficam', () => {
  assertEquals(semSinalDobrado('= −5 kg', { antes: '=' }), '−5 kg');
  assertEquals(semSinalDobrado('−5 kg', { antes: '=' }), '−5 kg');
  assertEquals(semSinalDobrado('– menos retrabalho', { antes: '+' }), '– menos retrabalho');
  assertEquals(semSinalDobrado('+ de 30 clientes', { antes: '=' }), '+ de 30 clientes');
  assertEquals(semSinalDobrado('+ custo real', { antes: '+' }), 'custo real');
  assertEquals(semSinalDobrado('custo real =', { depois: '=' }), 'custo real');
  assertEquals(semSinalDobrado('➔ resultado', { antes: '→' }), 'resultado');
  // texto que é só o sinal não fica vazio
  assertEquals(semSinalDobrado('+', { antes: '+' }), '+');
  // traço desenhado ao lado do bloco não é sinal: quem escreve não é avisado de nada
  const comTraco = {
    papel: 'miolo' as const,
    fundo: '#000000',
    blocos: [
      { id: 'b1', papel: 'ornamento' as const, x: 10, y: 41, l: 2, a: 1.5, glifo: '–' },
      { id: 'b2', papel: 'texto' as const, x: 14, y: 40, l: 40, a: 4, tamanho: 3.2, max_caracteres: 40 },
    ],
  };
  assertEquals(signsAround(comTraco, comTraco.blocos[1]), {});
});

// --- a peça não perde o modelo por causa de um bloco comprido (14/11/2026) ---
// Caso real: GPT devolveu "slide 8, bloco b3: 46 de 35 caracteres" na 2ª
// tentativa e a peça inteira caiu no layout da casa.

const guardrailsVazios: ReferenceCarouselParams['guardrails'] = {
  banned_punctuation: [],
  banned_words: ['milagroso'],
  banned_metaphors: [],
  banned_ctas: [],
  allowed_ctas: [],
  channel_scope_overrides: {},
  qa_rubric: {},
  approval_threshold: { default: 7 },
  dosage_rules: { signature_lexicon_max_per_piece: 2 },
};

/** Uma IA de mentira: devolve as respostas na ordem e guarda o que foi pedido. */
function iaDeMentira(respostas: unknown[]) {
  const pedidos: string[] = [];
  const fila = [...respostas];
  const chat = ((params: { messages: { role: string; content: string }[] }) => {
    pedidos.push(params.messages.map((m) => m.content).join('\n'));
    if (!fila.length) throw new Error('a IA foi chamada mais vezes que o esperado');
    const parsed = fila.shift();
    if (parsed instanceof Error) return Promise.reject(parsed);
    return Promise.resolve({ content: '', parsed, usage: {}, provider: 'openai', model: 'teste' });
  }) as unknown as NonNullable<ReferenceCarouselParams['chat']>;
  return { chat, pedidos, sobraram: () => fila.length };
}

const paramsDoTeste = (chat: ReferenceCarouselParams['chat']): ReferenceCarouselParams => ({
  core: {
    idea: 'Banho sem estresse',
    hook: { visual: '', written: 'Seu cão odeia o secador?' },
    funnel_blocks: [],
    proof: { claim: '', context_item_id: null },
    verify_flags: [],
    cta: 'Agende o banho',
    image_brief: null,
  },
  blocks: [],
  guardrails: guardrailsVazios,
  visual,
  instrucoes: '',
  useBrand: false,
  chat,
});

// limites reais da planta do teste (a planta coerente pode apertar o da capa)
const limite = (slide: number, id: string) =>
  buildReferenceSlides({}, visual, false).slides[slide].reference!.plan.blocos.find((b) => b.id === id)!.max_caracteres!;
const frase = (letras: number) => 'a'.repeat(letras - 1) + '.';
const boa = { s1: { b3: 'Seu cão odeia o secador?', b4: 'Três sinais de medo no banho.', foto: 'Cachorro pequeno numa toalha' }, s2: { b1: 'Agende o banho sem estresse' } };
// manchete da capa 60% acima do limite e sem fim de frase que caiba: defeito duro de comprimento
const estourada = () => ({ ...boa, s1: { ...boa.s1, b3: 'x'.repeat(Math.ceil(limite(0, 'b3') * 1.6)) } });

Deno.test('caminho feliz: resposta dentro dos limites sai na primeira chamada', async () => {
  const ia = iaDeMentira([boa]);
  const slides = await referenceCarousel(paramsDoTeste(ia.chat));
  assertEquals(slides?.[0].blocks?.b3, 'Seu cão odeia o secador?');
  assertEquals(ia.pedidos.length, 1);
});

Deno.test('bloco acima do limite duro: a nova tentativa diz qual bloco e quanto passou', async () => {
  const ia = iaDeMentira([estourada(), boa]);
  const slides = await referenceCarousel(paramsDoTeste(ia.chat));
  assertEquals(slides?.[0].blocks?.b3, 'Seu cão odeia o secador?');
  assert(ia.pedidos[1].includes(`slide 1, bloco b3: ${Math.ceil(limite(0, 'b3') * 1.6)} de ${limite(0, 'b3')} caracteres`));
});

Deno.test('última tentativa só com bloco acima do limite duro: reescreve só ele e a peça fica no modelo', async () => {
  const ia = iaDeMentira([estourada(), estourada(), { s1_b3: 'Seu cão teme o secador?' }]);
  const result = await escreverNoModelo(paramsDoTeste(ia.chat));
  assertEquals(result.slides?.[0].blocks?.b3, 'Seu cão teme o secador?');
  assertEquals(result.slides?.[0].blocks?.b4, 'Três sinais de medo no banho.');
  assertEquals(result.slides?.[0].text, 'Seu cão teme o secador?\nTrês sinais de medo no banho.');
  assertEquals(ia.pedidos.length, 3);
  // a reescrita leva só o bloco comprido
  assert(ia.pedidos[2].includes('"s1_b3"'));
  assert(!ia.pedidos[2].includes('s1_b4'));
});

Deno.test('primeira reescrita não fecha: mais uma só dos blocos ainda acima do limite duro', async () => {
  const max = limite(0, 'b3');
  const ia = iaDeMentira([estourada(), estourada(), { s1_b3: 'y'.repeat(Math.ceil(max * 1.5)) }, { s1_b3: 'Seu cão teme o secador?' }]);
  const result = await escreverNoModelo(paramsDoTeste(ia.chat));
  assertEquals(result.slides?.[0].blocks?.b3, 'Seu cão teme o secador?');
  assertEquals(ia.pedidos.length, 4);
});

Deno.test('reescrita mais curta mas ainda acima do limite: entra se ficou dentro do limite duro', async () => {
  const max = limite(0, 'b3');
  const quase = 'z'.repeat(max + 2);
  const ia = iaDeMentira([estourada(), estourada(), { s1_b3: quase }]);
  const result = await escreverNoModelo(paramsDoTeste(ia.chat));
  assertEquals(result.slides?.[0].blocks?.b3, quase);
  assertEquals(blocosAcima(result.slides!, 1.3), []);
  assertEquals(ia.pedidos.length, 3);
});

Deno.test('duas reescritas não fecham: devolve null com o motivo de tamanho, e para aí', async () => {
  const max = limite(0, 'b3');
  const ia = iaDeMentira([estourada(), estourada(), { s1_b3: 'y'.repeat(max * 2) }, { s1_b3: 'y'.repeat(max * 2) }]);
  const result = await escreverNoModelo(paramsDoTeste(ia.chat));
  assertEquals(result, { slides: null, falha: 'tamanho' });
  assertEquals(ia.sobraram(), 0);
  // a reescrita que falha (erro da IA) também não fecha
  const quebrada = iaDeMentira([estourada(), estourada(), new Error('fora do ar'), new Error('fora do ar')]);
  assertEquals(await referenceCarousel(paramsDoTeste(quebrada.chat)), null);
});

Deno.test('reescrita que quebra regra da marca volta atrás: o bloco comprido não vai para a tela', async () => {
  const ia = iaDeMentira([estourada(), estourada(), { s1_b3: 'Banho milagroso' }, { s1_b3: 'Banho milagroso' }]);
  assertEquals(await escreverNoModelo(paramsDoTeste(ia.chat)), { slides: null, falha: 'tamanho' });
});

Deno.test('defeito de marca na última tentativa derruba como antes, sem reescrita', async () => {
  const comMarca = { ...boa, s2: { b1: 'Um banho milagroso' } };
  const ia = iaDeMentira([comMarca, { ...estourada(), s2: comMarca.s2 }]);
  assertEquals(await escreverNoModelo(paramsDoTeste(ia.chat)), { slides: null, falha: 'marca' });
  assertEquals(ia.pedidos.length, 2);
});

Deno.test('outro defeito duro junto do comprimento (bloco vazio) derruba como antes', async () => {
  const vazio = { ...estourada(), s2: { b1: '' } };
  const ia = iaDeMentira([vazio, vazio]);
  assertEquals(await escreverNoModelo(paramsDoTeste(ia.chat)), { slides: null, falha: 'escrita' });
  assertEquals(ia.pedidos.length, 2);
});

Deno.test('defeito leve de comprimento na última tentativa: uma reescrita só, como antes', async () => {
  const max = limite(1, 'b1');
  const longa = { ...boa, s2: { b1: 'w'.repeat(max + 3) } };
  const ia = iaDeMentira([longa, longa, { s2_b1: frase(max - 2) }]);
  const slides = await referenceCarousel(paramsDoTeste(ia.chat));
  assertEquals(slides?.[1].blocks?.b1, frase(max - 2));
  assertEquals(ia.pedidos.length, 3);
  // a reescrita falhou: segue com o bloco longo dentro do limite duro (comportamento de antes)
  const semReescrita = iaDeMentira([longa, longa, new Error('fora do ar')]);
  const segue = await referenceCarousel(paramsDoTeste(semReescrita.chat));
  assertEquals(segue?.[1].blocks?.b1, 'w'.repeat(max + 3));
});

Deno.test('pedido de escrita: critério de sucesso explícito e conferência final sem raciocínio no JSON', () => {
  const system = referenceSystem(visual, '');
  assert(system.includes('CRITÉRIO DE SUCESSO: cada bloco fica dentro do limite de caracteres DELE'));
  assert(system.includes('as marcas ** e [[ ]] não contam'));
  assert(system.trimEnd().endsWith('Responda só com os textos finais, sem a contagem e sem comentários.'));
  // o schema continua só com os textos: nenhum campo de raciocínio ou contagem
  const schema = referenceSchema(visual) as { properties: Record<string, { required: string[] }> };
  assertEquals(schema.properties.s1.required, ['b3', 'b4', 'foto']);
});

// --- bloco muito acima do limite que "cabia" por corte (revisão de 14/11/2026) ---

const planoComLista: VisualModel = {
  ...visual,
  slides: [{ papel: 'miolo', fundo: '#ffffff', blocos: [
    { id: 'b1', papel: 'texto', x: 10, y: 10, l: 80, a: 60, tamanho: 3.6, peso: 500, max_caracteres: 40, marcador: '•', itens: 5 },
  ] }],
};
// 5 itens, 124 letras: o triplo do limite de 40
const listaLonga = [
  'Escove os dentes do cão', 'Leve ao veterinário cedo', 'Troque a ração aos poucos', 'Ofereça água sempre fresca', 'Passeie duas vezes ao dia',
].join('\n');
const listaCurta = 'Escove\nVeterinário\nRação\nÁgua\nPasseio';

Deno.test('lista de 5 itens com o triplo do limite: o corte guarda o texto inteiro para a reescrita', () => {
  const built = buildReferenceSlides({ s1: { b1: listaLonga } }, planoComLista, false);
  // cortada para caber: sobrou um item de cinco
  assertEquals(built.slides[0].blocks?.b1, 'Escove os dentes do cão');
  assertEquals(built.overflow, ['slide 1, bloco b1']);
  assertEquals(built.long, []);
  assertEquals(built.cortados, { 'slide 1, bloco b1': listaLonga });
  // bloco que cabe, ou que passou pouco do limite, não entra em `cortados`
  assertEquals(buildReferenceSlides({ s1: { b1: listaCurta } }, planoComLista, false).cortados, {});
});

Deno.test('última tentativa: a lista cortada é reescrita a partir do texto inteiro e fica com os 5 itens', async () => {
  const ia = iaDeMentira([{ s1: { b1: listaLonga } }, { s1: { b1: listaLonga } }, { s1_b1: listaCurta }]);
  const result = await escreverNoModelo({ ...paramsDoTeste(ia.chat), visual: planoComLista });
  assertEquals(result.slides?.[0].blocks?.b1, listaCurta);
  assertEquals(result.slides?.[0].text, listaCurta);
  // a reescrita recebeu os cinco itens, não o item que sobrou do corte
  assert(ia.pedidos[2].includes('Passeie duas vezes ao dia'));
  assert(ia.pedidos[2].includes('lista de 5 itens'));
  assertEquals(ia.pedidos.length, 3);
});

Deno.test('reescrita da lista cortada não fecha: vale a regra de antes, o texto cortado', async () => {
  const ia = iaDeMentira([{ s1: { b1: listaLonga } }, { s1: { b1: listaLonga } }, { s1_b1: listaLonga }, new Error('fora do ar')]);
  const result = await escreverNoModelo({ ...paramsDoTeste(ia.chat), visual: planoComLista });
  assertEquals(result.slides?.[0].blocks?.b1, 'Escove os dentes do cão');
  assertEquals(result.slides?.[0].text, 'Escove os dentes do cão');
  assertEquals(ia.sobraram(), 0);
});

Deno.test('texto muito acima do limite cortado numa frase: a reescrita parte do texto inteiro', async () => {
  const max = limite(1, 'b1');
  const inteiro = `${frase(max - 4)} ${'e mais uma frase que não cabe '.repeat(3)}fim.`;
  const built = buildReferenceSlides({ ...boa, s2: { b1: inteiro } }, visual, false);
  assertEquals(built.slides[1].blocks?.b1, frase(max - 4));
  assertEquals(Object.keys(built.cortados), ['slide 2, bloco b1']);
  const ia = iaDeMentira([{ ...boa, s2: { b1: inteiro } }, { ...boa, s2: { b1: inteiro } }, { s2_b1: 'Agende o banho sem estresse.' }]);
  const slides = await referenceCarousel(paramsDoTeste(ia.chat));
  assertEquals(slides?.[1].blocks?.b1, 'Agende o banho sem estresse.');
  assert(ia.pedidos[2].includes('e mais uma frase que não cabe'));
});

Deno.test('nova tentativa: cada bloco acima do limite é citado uma vez só, com a contagem quando passou do limite duro', async () => {
  const ia = iaDeMentira([estourada(), boa]);
  await referenceCarousel(paramsDoTeste(ia.chat));
  const citacoes = ia.pedidos[1].split('slide 1, bloco b3').length - 1;
  assertEquals(citacoes, 1);
  assert(ia.pedidos[1].includes(`slide 1, bloco b3: ${Math.ceil(limite(0, 'b3') * 1.6)} de ${limite(0, 'b3')} caracteres`));
});

Deno.test('nova versão da peça: herda o modelo da peça ou, se ele não foi aplicado, o do aviso com as cores do job', async () => {
  const { modeloParaRegenerar } = await import('../../functions/_shared/reference-carousel.ts');
  const id = '11111111-2222-4333-8444-555555555555';
  const outro = '99999999-2222-4333-8444-555555555555';
  // peça que saiu na planta: o modelo e as cores dela (o job não entra)
  assertEquals(
    modeloParaRegenerar({ reference_model_id: id, reference_brand_colors: true, adapted_content: {} }, { reference_brand_colors: false }),
    { reference_model_id: id, reference_brand_colors: true },
  );
  // modelo pedido e não aplicado: o id do aviso, com as cores do job de origem
  const falhou = { reference_model_id: null, reference_brand_colors: null, adapted_content: { reference_model_falhou: { id: outro, name: 'Guia', caso: 'tamanho', motivo: 'x' } } };
  assertEquals(modeloParaRegenerar(falhou, { reference_brand_colors: true }), { reference_model_id: outro, reference_brand_colors: true });
  assertEquals(modeloParaRegenerar(falhou, null), { reference_model_id: outro, reference_brand_colors: false });
  // sem modelo, ou com id que não é uuid: nada a herdar
  assertEquals(modeloParaRegenerar({ reference_model_id: null, adapted_content: { slides: [] } }), null);
  assertEquals(modeloParaRegenerar({ reference_model_id: null, adapted_content: null }), null);
  assertEquals(modeloParaRegenerar({ reference_model_id: null, adapted_content: { reference_model_falhou: { id: "x'; drop table" } } }), null);
  assertEquals(modeloParaRegenerar({ reference_model_id: null, adapted_content: { reference_model_falhou: { id: 7 } } }), null);
});

// ── Lote B (14/11/2026): o pedido na redação que cada provedor recomenda ──────

Deno.test('foto de peça de modelo, por provedor: GPT Image em seções, Gemini sem a lista de "sem texto"', () => {
  const brief = 'Cão relaxado no banho morno.';
  // sem família (ou "outro"): o pedido de sempre
  assertEquals(plantPhotoPrompt(brief, ['jaleco'], { familia: 'outro' }), plantPhotoPrompt(brief, ['jaleco']));

  const gpt = plantPhotoPrompt(brief, ['jaleco'], { proporcao: 0.8, familia: 'gpt-image' });
  assert(gpt.startsWith('CENA\nFotografia em formato VERTICAL (mais alta que larga), UMA única cena contínua.\nCão relaxado no banho morno.'));
  assert(gpt.includes('\n\nENQUADRAMENTO\nFORMATO FINAL: a fotografia preenche o quadro inteiro'));
  assert(gpt.includes('\n\nRESTRIÇÕES\nUma única cena fotográfica contínua'));
  assert(gpt.includes('NUNCA colagem'));
  assert(gpt.endsWith("Não adicione texto, letras, números, códigos de cor, logotipos nem marca d'água.\nNUNCA inclua: jaleco."));
  assert(plantPhotoPrompt(brief, [], { familia: 'gpt-image' }).includes('O slide corta um pouco das laterais'));

  const gemini = plantPhotoPrompt(brief, ['jaleco'], { familia: 'gemini' });
  assert(gemini.startsWith('Fotografia em enquadramento QUADRADO (1:1), UMA única cena contínua.\n\nCão relaxado no banho morno.'));
  assert(gemini.includes('NUNCA inclua: jaleco.'));
  assert(gemini.includes('NUNCA colagem'));
  assert(gemini.includes("NUNCA colagem, painéis, duas fotos empilhadas, grade, moldura, cartaz, tela dividida, faixa ou bloco de cor. Nada na cena traz texto legível: telas, placas, embalagens e estampas aparecem sem letras, números nem logotipos. A imagem não tem marca d'água nem códigos de cor."));
  assert(!/Sem texto, sem letras|Não adicione texto|fundo é limpo|superfícies são lisas|em branco/.test(gemini));
  assert(gemini.includes('O slide corta um pouco das laterais'));

  // a marca não entra em nenhum: nada de paleta, cor em hex ou direção de arte
  for (const pedido of [gpt, gemini]) {
    assert(!/#[0-9a-f]{6}/i.test(pedido));
    assert(!/paleta|metade inferior|Direção de arte|Linguagem fotográfica/i.test(pedido));
  }
});

Deno.test('recorte, por provedor: branco para o servidor tirar; transparente no GPT Image pela chave', () => {
  const brief = 'Um Shih Tzu de pelo claro, sentado.';
  const branco = cutoutPhotoPrompt(brief, ['coleira']);
  assert(branco.includes('isolado sobre fundo branco puro e liso (#FFFFFF)'));
  assert(branco.includes('NUNCA inclua: coleira.'));
  assert(branco.endsWith("Sem texto, sem letras, sem números, sem marca d'água e sem logotipo na imagem."));
  assertEquals(cutoutPhotoPrompt(brief, ['coleira'], { familia: 'gpt-image' }), branco);
  assertEquals(cutoutPhotoPrompt(brief, ['coleira'], { familia: 'outro' }), branco);

  const gemini = cutoutPhotoPrompt(brief, ['coleira'], { familia: 'gemini' });
  assert(gemini.includes('fundo 100% branco liso em volta do sujeito'));
  assert(gemini.endsWith("sem outros objetos; o sujeito não encosta nas bordas (margem branca em volta). A imagem não tem letras, números, logotipos nem marca d'água."));
  assert(gemini.includes('NUNCA inclua: coleira.'));

  const transparente = cutoutPhotoPrompt(brief, ['coleira'], { familia: 'gpt-image', transparente: true });
  assert(transparente.startsWith('SUJEITO\nImagem em enquadramento QUADRADO (1:1) do sujeito descrito abaixo, inteiro e centralizado, isolado sobre fundo transparente,'));
  assert(transparente.includes(brief));
  assert(transparente.includes('\n\nRECORTE\nSilhueta nítida, sem halo nem franja de cor na borda. Não adicione fundo liso, xadrez, cenário, chão nem sombra.'));
  assert(transparente.endsWith("RESTRIÇÕES\nNão adicione acessórios, texto, letras, números, logotipos nem marca d'água.\nNUNCA inclua: coleira."));
  assert(!/branco/i.test(transparente));
});

// Teste de 15/11/2026 (Sebrae): quatro pessoas em ilustração dentro de engrenagens. O
// pedido dizia "o pet do pedido" e "sem outras pessoas": saiu um gato em cima do grupo.
Deno.test('recorte: o sujeito é o da descrição (grupo, ilustração), sem pet nem "uma pessoa só"', () => {
  const brief = 'Quatro lojistas adultos em ilustração vetorial 2D, dentro de engrenagens.';
  for (const familia of [undefined, 'gemini', 'gpt-image'] as const) {
    for (const transparente of [false, true]) {
      const pedido = cutoutPhotoPrompt(brief, [], { familia, transparente });
      assert(pedido.includes(brief));
      assert(!/\bpet\b/i.test(pedido), pedido);
      assert(!/outras pessoas|UM único sujeito|Fotografia de estúdio/i.test(pedido), pedido);
      assert(pedido.includes('na técnica que a descrição pede (foto ou ilustração)'));
      assert(pedido.includes('nenhuma pessoa, animal ou objeto a mais'));
    }
  }
});

// --- limite de letras pela largura nos blocos de uma linha (14/11/2026) ---
// Caso real: "Para quem atende no Instagram" (uma linha no original) saiu em duas
// na peça: o texto respeitava o limite guardado, mas não cabia na largura.
const umaLinha = (letras: number | undefined = 28, comPainel = true): VisualModel => ({
  paleta: [],
  fontes: { titulo: 'Inter', texto: 'Inter', aproximada: true },
  tipografia: { fator: 1, proporcao: 1.25 },
  slides: [
    {
      papel: 'capa',
      fundo: '#ffffff',
      blocos: [
        // limite guardado 35; o painel começa logo depois do fim da caixa: não abre, o teto são as letras do original
        { id: 'b1', papel: 'manchete', x: 10, y: 20, l: 40, a: 5, tamanho: 4, medida: 'x', linhas: 1, ...(letras ? { letras } : {}), max_caracteres: 35 },
        ...(comPainel ? [{ id: 'b2', papel: 'forma' as const, x: 51.5, y: 10, l: 40, a: 40, fundo: '#101010' }] : []),
        { id: 'b3', papel: 'texto', x: 10, y: 60, l: 80, a: 12, tamanho: 3, medida: 'x', linhas: 3, entrelinha: 1.3, max_caracteres: 120 },
      ],
    },
  ],
});
const corpo = 'Texto de apoio que explica o ponto do slide.';

Deno.test('uma linha: alvo abaixo do teto pela largura; várias linhas pedem o mesmo de antes', () => {
  const system = referenceSystem(umaLinha(), '');
  // sem lado livre o teto são as 28 letras do original; o alvo é 90% do teto (25), nunca o mesmo número
  assert(system.includes('"b1": manchete, a frase principal do slide, cerca de 25 caracteres, numa linha só (nunca mais que 28; frase inteira).'));
  // várias linhas: o alvo de sempre (limite ÷ 1,15, de 5 em 5)
  assert(system.includes('"b3": texto, texto de apoio, cerca de 105 caracteres, em 3 linhas (nunca mais que 120; frase inteira).'));
  // com lado livre o teto para no limite guardado, e o alvo são as letras do original
  assert(referenceSystem(umaLinha(28, false), '').includes('cerca de 28 caracteres, numa linha só (nunca mais que 35; frase inteira)'));
  // modelo já gravado, sem `letras`: o meio do intervalo de (30 a 35) ÷ 1,15 → 28 letras
  assert(referenceSystem(umaLinha(undefined), '').includes('cerca de 25 caracteres, numa linha só (nunca mais que 28; frase inteira)'));
});

Deno.test('uma linha: a peça leva o teto na planta; acima dele pede reescrita, e o defeito duro mede sobre o limite guardado', () => {
  const modelo = umaLinha();
  const cabe = buildReferenceSlides({ s1: { b1: 'x'.repeat(28), b3: corpo } }, modelo, false);
  assertEquals(cabe.issues, []);
  assertEquals(cabe.long, []);
  const b1 = cabe.slides[0].reference!.plan.blocos.find((b) => b.id === 'b1')!;
  assertEquals([b1.max_caracteres, b1.letras], [28, 28]);
  // o modelo não muda
  assertEquals(modelo.slides[0].blocos[0].max_caracteres, 35);
  // 31 letras: cabia no limite guardado (35), não cabe na linha (28) → reescrita, sem defeito duro
  const longo = buildReferenceSlides({ s1: { b1: 'x'.repeat(31), b3: corpo } }, modelo, false);
  assertEquals(longo.issues, []);
  assertEquals(longo.long, ['slide 1, bloco b1']);
  // até 1,3 × o limite guardado (45) não derruba; 46 é defeito duro, como antes do teto
  assertEquals(buildReferenceSlides({ s1: { b1: 'x'.repeat(45), b3: corpo } }, modelo, false).issues, []);
  const duro = buildReferenceSlides({ s1: { b1: 'x'.repeat(46), b3: corpo } }, modelo, false);
  assertEquals(duro.issues, ['slide 1, bloco b1: 46 de 28 caracteres']);
  assertEquals(duro.overflow, ['slide 1, bloco b1']);
  const guardados = limitesGuardados(modelo);
  assertEquals(guardados.get('slide 1, bloco b1'), 35);
  assertEquals(blocosAcima(duro.slides, 1.3, guardados), ['slide 1, bloco b1']);
  assertEquals(blocosAcima(longo.slides, 1.3, guardados), []);
  // bloco de várias linhas: como antes
  const varias = buildReferenceSlides({ s1: { b1: 'x'.repeat(28), b3: 'y'.repeat(150) } }, modelo, false);
  assertEquals(varias.issues, []);
  assertEquals(varias.slides[0].reference!.plan.blocos.find((b) => b.id === 'b3')!.max_caracteres, 120);
});

Deno.test('uma linha: a reescrita pede o alvo e aceita texto mais curto até o limite duro guardado', () => {
  const modelo = umaLinha();
  const built = buildReferenceSlides({ s1: { b1: 'x'.repeat(34), b3: corpo } }, modelo, false);
  const { campos, pedido } = shortenRequest(built.slides, ['slide 1, bloco b1'], limitesGuardados(modelo));
  assert(pedido.includes('"s1_b1" (até 25 caracteres):'));
  // coube: entra
  assertEquals(applyShortened(built.slides, campos, { s1_b1: 'z'.repeat(27) })[0].blocks?.b1, 'z'.repeat(27));
  // acima do teto, mas mais curta que a de antes: entra (nunca troca por pior)
  assertEquals(applyShortened(built.slides, campos, { s1_b1: 'z'.repeat(31) })[0].blocks?.b1, 'z'.repeat(31));
  // mais comprida que a de antes: fica a de antes
  assertEquals(applyShortened(built.slides, campos, { s1_b1: 'z'.repeat(36) })[0].blocks?.b1, 'x'.repeat(34));
});

Deno.test('uma linha: título de 31 letras em teto 28 e limite guardado 35 pede reescrita; se ela não fecha, a peça segue no modelo', async () => {
  const comprida = { s1: { b1: 'Para quem atende no Instagram e', b3: corpo } };
  assertEquals([...comprida.s1.b1].length, 31);
  // a reescrita fecha: texto dentro do teto
  const ia = iaDeMentira([comprida, comprida, { s1_b1: 'Para quem vende no WhatsApp' }]);
  const result = await escreverNoModelo({ ...paramsDoTeste(ia.chat), visual: umaLinha() });
  assertEquals(result.slides?.[0].blocks?.b1, 'Para quem vende no WhatsApp');
  assertEquals(ia.pedidos.length, 3);
  // a nova tentativa diz qual bloco passou do limite; a reescrita leva só ele
  assert(ia.pedidos[1].includes('slide 1, bloco b1'));
  assert(ia.pedidos[2].includes('"s1_b1" (até 25 caracteres)'));
  // a reescrita NÃO fecha (devolve o mesmo tamanho): a peça segue no modelo com o texto que tem
  const teimosa = iaDeMentira([comprida, comprida, { s1_b1: 'z'.repeat(31) }]);
  const segue = await escreverNoModelo({ ...paramsDoTeste(teimosa.chat), visual: umaLinha() });
  assertEquals(segue.falha, undefined);
  assertEquals(segue.slides?.[0].blocks?.b1, 'Para quem atende no Instagram e');
  assertEquals(segue.slides?.[0].reference?.plan.blocos[0].max_caracteres, 28);
  assertEquals(teimosa.sobraram(), 0);
  // a reescrita falha (erro da IA): também segue
  const quebrada = iaDeMentira([comprida, comprida, new Error('fora do ar')]);
  assertEquals((await escreverNoModelo({ ...paramsDoTeste(quebrada.chat), visual: umaLinha() })).slides?.[0].blocks?.b1, comprida.s1.b1);
  // só acima de 1,3 × o limite guardado (45) a peça perde o modelo, como antes do teto
  const enorme = { s1: { b1: 'w'.repeat(50), b3: corpo } };
  const perde = iaDeMentira([enorme, enorme, { s1_b1: 'w'.repeat(48) }, { s1_b1: 'w'.repeat(47) }]);
  assertEquals(await escreverNoModelo({ ...paramsDoTeste(perde.chat), visual: umaLinha() }), { slides: null, falha: 'tamanho' });
});
