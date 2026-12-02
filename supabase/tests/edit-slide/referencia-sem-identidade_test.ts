import { assert, assertEquals } from 'jsr:@std/assert@1';

import { toBase64 } from '../../functions/_shared/reference-images.ts';
import {
  type Abrir,
  CELULA_DO_SLIDE,
  CELULAS_NO_LADO_MAIOR,
  celulaDoDesfoque,
  desfocarRegioes,
  type ImagemAberta,
  PAPEIS_DE_IMAGEM,
  REFERENCIA_SEM_IDENTIDADE,
  referenciaDaGeracao,
  referenciaSemIdentidade,
  regioesDaReferencia,
  temImagemDoOriginal,
} from '../../functions/edit-slide/referencia-sem-identidade.ts';

const ORIGINAL = { media_type: 'image/jpeg', data: 'AAAA' };
const DESFOCADA = { media_type: 'image/jpeg', data: 'BBBB' };

/** Um PNG com o cabeçalho que `imageSize` lê (o corpo não importa: quem abre é o falso). */
function cabecalhoPng(largura: number, altura: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, largura);
  new DataView(b.buffer).setUint32(20, altura);
  return b;
}

/** Bitmap de xadrez fino (preto e branco a cada ponto): o detalhe que o desfoque tem que apagar. */
function xadrez(largura: number, altura: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(largura * altura * 4);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const v = (x + y) % 2 ? 255 : 0;
      px.set([v, v, v, 200], (y * largura + x) * 4);
    }
  }
  return px;
}

const ponto = (px: Uint8ClampedArray, largura: number, x: number, y: number) => [...px.subarray((y * largura + x) * 4, (y * largura + x) * 4 + 4)];

Deno.test('regioesDaReferencia: a caixa da foto com folga, em pontos e dentro da imagem; textos e ornamentos por cima voltam nítidos', () => {
  const r = regioesDaReferencia(
    [
      { papel: 'texto', x: 15, y: 50, l: 20, a: 4 },
      { papel: 'foto', x: 10, y: 20, l: 50, a: 40 },
      { papel: 'manchete', x: 12, y: 22, l: 30, a: 5 },
      { papel: 'ornamento', x: 50, y: 25, l: 3, a: 3 },
      { papel: 'forma', x: 0, y: 50, l: 100, a: 10 },
      { papel: 'assinatura', x: 12, y: 40, l: 10, a: 3 },
      { papel: 'grafico', x: 30, y: 40, l: 10, a: 10 },
    ],
    1000,
    1250,
  );
  assertEquals(r.fotos.length, 1);
  // 1% de folga: 9% a 61% da largura, 19% a 61% da altura
  assertEquals(r.fotos[0].caixa, { x: 90, y: 237, w: 520, h: 526 });
  // só a manchete e o ornamento, que vêm depois da foto (por cima); 0,5% de folga na manchete:
  // 11,5% a 42,5% da largura, 21,5% a 27,5% da altura. O texto de antes (atrás da foto), a
  // forma, a assinatura de quem publicou e o gráfico ficam desfocados
  assertEquals(r.fotos[0].nitidas, [{ x: 115, y: 268, w: 310, h: 76 }, { x: 495, y: 306, w: 40, h: 51 }]);
  assertEquals(r.forma, 'foto');
});

Deno.test('regioesDaReferencia: figura na frente do texto e bloco que cobre boa parte da foto ficam desfocados', () => {
  // revisão de 24/11: a cabeça na frente do título voltaria nítida com a caixa do título
  const naFrente = regioesDaReferencia(
    [{ papel: 'foto', x: 20, y: 10, l: 60, a: 80, na_frente_do_texto: true }, { papel: 'manchete', x: 5, y: 15, l: 90, a: 12 }, { papel: 'ornamento', x: 70, y: 80, l: 5, a: 5 }],
    1000,
    1000,
  );
  assertEquals(naFrente.fotos[0].nitidas.length, 1);
  assertEquals(naFrente.fotos[0].nitidas[0].x, 695);
  // o título enorme por cima da foto cobre mais de 30% dela: fica desfocado
  const grande = regioesDaReferencia([{ papel: 'foto', x: 0, y: 0, l: 100, a: 50 }, { papel: 'manchete', x: 0, y: 0, l: 100, a: 30 }], 1000, 1000);
  assertEquals(grande.fotos[0].nitidas, []);
});

Deno.test('regioesDaReferencia: foto que cobre o slide é "inteira"; sem caixa de foto que sirva, desfoca a imagem toda', () => {
  assertEquals(regioesDaReferencia([{ papel: 'foto', x: 0, y: 0, l: 100, a: 100 }], 800, 1000), {
    fotos: [{ caixa: { x: 0, y: 0, w: 800, h: 1000 }, nitidas: [] }], forma: 'inteira',
  });
  for (const blocos of [[], null, undefined, [{ papel: 'foto' as const, x: 10, y: 10, l: 0, a: 50 }], [{ papel: 'foto' as const, x: Number.NaN, y: 0, l: 50, a: 50 }]]) {
    const r = regioesDaReferencia(blocos, 800, 1000);
    assertEquals(r.fotos.map((f) => f.caixa), [{ x: 0, y: 0, w: 800, h: 1000 }], JSON.stringify(blocos));
    assertEquals(r.forma, 'inteira');
  }
  // sem caixa de foto, os textos voltam nítidos por cima da imagem toda
  assertEquals(regioesDaReferencia([{ papel: 'manchete', x: 10, y: 10, l: 50, a: 10 }], 1000, 1000).fotos[0].nitidas, [{ x: 95, y: 95, w: 510, h: 110 }]);
});

Deno.test('celulaDoDesfoque: o mais grosso entre 24 células na caixa e 4% do lado maior do slide', () => {
  assertEquals(CELULAS_NO_LADO_MAIOR, 24);
  assertEquals(CELULA_DO_SLIDE, 0.04);
  const slide = { largura: 1080, altura: 1350 };
  // a foto do slide inteiro segue com 24 células (a foto de grupo que passou no Lote 53)
  assertEquals(celulaDoDesfoque({ w: 1080, h: 1350 }, slide), 56);
  // foto grande de meio slide: 54 pontos (20 células na largura)
  assertEquals(celulaDoDesfoque({ w: 1080, h: 700 }, slide), 54);
  // recorte pequeno: a célula do slide manda
  assertEquals(celulaDoDesfoque({ w: 233, h: 216 }, slide), 54);
  // imagem minúscula: nunca menos de 4 pontos
  assertEquals(celulaDoDesfoque({ w: 40, h: 30 }, { largura: 60, altura: 80 }), 4);
});

Deno.test('desfocarRegioes: o detalhe fino da foto some, o que está fora dela e o texto por cima ficam iguais, o alfa não muda', () => {
  const largura = 96, altura = 120;
  const px = xadrez(largura, altura);
  const antes = px.slice();
  const regioes = { fotos: [{ caixa: { x: 0, y: 0, w: 96, h: 60 }, nitidas: [{ x: 10, y: 10, w: 20, h: 5 }] }] };
  desfocarRegioes(px, largura, altura, regioes);
  // dentro da foto, o xadrez vira cinza médio (a média da célula)
  for (const [x, y] of [[40, 30], [41, 30], [70, 50], [0, 0], [95, 59]]) {
    const [r, g, b, a] = ponto(px, largura, x, y);
    assert(Math.abs(r - 127.5) <= 20 && r === g && g === b, `${x},${y}: ${r}`);
    assertEquals(a, 200);
  }
  // o texto por cima da foto volta nítido, e o resto do slide não é tocado
  for (const [x, y] of [[10, 10], [29, 14], [50, 60], [95, 119]]) assertEquals(ponto(px, largura, x, y), ponto(antes, largura, x, y), `${x},${y}`);
});

Deno.test('desfocarRegioes: a grade guarda as massas (metade escura, metade clara) e passa suave entre elas', () => {
  const largura = 240, altura = 240;
  const px = new Uint8ClampedArray(largura * altura * 4);
  for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) px.set(x < 120 ? [0, 0, 0, 255] : [240, 240, 240, 255], (y * largura + x) * 4);
  desfocarRegioes(px, largura, altura, { fotos: [{ caixa: { x: 0, y: 0, w: 240, h: 240 }, nitidas: [] }] });
  // longe da divisa, a cor de cada lado fica
  assertEquals(ponto(px, largura, 5, 100)[0], 0);
  assertEquals(ponto(px, largura, 235, 100)[0], 240);
  // na divisa, uma rampa (sem degrau de um ponto para o outro)
  const linha = Array.from({ length: 40 }, (_, k) => ponto(px, largura, 100 + k, 100)[0]);
  for (let k = 1; k < linha.length; k++) assert(linha[k] >= linha[k - 1] && linha[k] - linha[k - 1] <= 30, linha.join(','));
});

Deno.test('desfocarRegioes: caixa fora da imagem ou bitmap curto não quebram', () => {
  const px = xadrez(10, 10);
  const antes = px.slice();
  desfocarRegioes(px, 10, 10, { fotos: [{ caixa: { x: 20, y: 20, w: 5, h: 5 }, nitidas: [{ x: 8, y: 8, w: 9, h: 9 }] }] });
  assertEquals(px, antes);
  desfocarRegioes(new Uint8ClampedArray(4), 10, 10, { fotos: [{ caixa: { x: 0, y: 0, w: 10, h: 10 }, nitidas: [] }] });
});

/** Um "abrir" falso: devolve o bitmap e guarda o que foi codificado. */
function abrirFalso(largura: number, altura: number, codificados: Uint8ClampedArray[]): () => Promise<Abrir> {
  return () =>
    Promise.resolve((_bytes: Uint8Array) => {
      const imagem: ImagemAberta = {
        width: largura,
        height: altura,
        bitmap: xadrez(largura, altura),
        encodeJPEG: () => {
          codificados.push(imagem.bitmap.slice());
          return Promise.resolve(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
        },
      };
      return Promise.resolve(imagem);
    });
}

Deno.test('referenciaSemIdentidade: abre o original, desfoca a foto da planta e devolve JPEG', async () => {
  const codificados: Uint8ClampedArray[] = [];
  const original = { media_type: 'image/png', data: toBase64(cabecalhoPng(40, 50)) };
  const r = await referenciaSemIdentidade(original, [{ papel: 'foto', x: 0, y: 0, l: 100, a: 50 }], abrirFalso(40, 50, codificados));
  assertEquals(r?.imagem, { media_type: 'image/jpeg', data: toBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])) });
  assertEquals(r?.forma, 'foto');
  // a metade de cima (a foto) saiu desfocada; a de baixo, como estava
  const px = codificados[0];
  assert(Math.abs(ponto(px, 40, 10, 10)[0] - 127.5) <= 20);
  assertEquals(ponto(px, 40, 10, 40), ponto(xadrez(40, 50), 40, 10, 40));
});

Deno.test('referenciaSemIdentidade: o que não dá vira null (segue o original nítido), sem lançar', async () => {
  const nada: Uint8ClampedArray[] = [];
  // não é JPEG nem PNG (WebP, lixo): nem chega a abrir
  let abriu = false;
  const contar = () => {
    abriu = true;
    return abrirFalso(10, 10, nada)();
  };
  const webp = new Uint8Array(30);
  webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  for (const data of [toBase64(webp), 'não é base64', '']) {
    assertEquals(await referenciaSemIdentidade({ media_type: 'image/webp', data }, [], contar), null);
  }
  assertEquals(abriu, false);
  // passa do teto de pontos
  assertEquals(await referenciaSemIdentidade({ media_type: 'image/png', data: toBase64(cabecalhoPng(4000, 4000)) }, [], contar), null);
  assertEquals(abriu, false);
  const png = { media_type: 'image/png', data: toBase64(cabecalhoPng(10, 10)) };
  // a biblioteca não carregou (rede) ou a imagem não abriu
  assertEquals(await referenciaSemIdentidade(png, [], () => Promise.reject(new Error('rede'))), null);
  assertEquals(await referenciaSemIdentidade(png, [], () => Promise.resolve(() => Promise.reject(new Error('corrompida')))), null);
});

Deno.test('referenciaDaGeracao: com foto, o original desfocado; sem foto, desligada ou falha, o original nítido', async () => {
  assertEquals(REFERENCIA_SEM_IDENTIDADE, true);
  const blocos = [{ papel: 'foto' as const, x: 0, y: 0, l: 100, a: 60 }];
  let chamadas = 0;
  const desfoca = (_o: unknown, b: unknown) => {
    chamadas++;
    assertEquals(b, blocos);
    return Promise.resolve({ imagem: DESFOCADA, forma: 'foto' as const });
  };
  assertEquals(await referenciaDaGeracao({ original: ORIGINAL, temFoto: true, blocos, degradar: desfoca }), {
    imagem: DESFOCADA, referencia: 'original_desfocada', desfocada: 'foto',
  });
  assertEquals(
    (await referenciaDaGeracao({ original: ORIGINAL, temFoto: true, blocos, degradar: () => Promise.resolve({ imagem: DESFOCADA, forma: 'inteira' as const }) })).desfocada,
    'inteira',
  );
  chamadas = 0;
  // slide sem foto e a constante desligada: nem tenta
  assertEquals(await referenciaDaGeracao({ original: ORIGINAL, temFoto: false, blocos, degradar: desfoca }), { imagem: ORIGINAL, referencia: 'original' });
  assertEquals(await referenciaDaGeracao({ original: ORIGINAL, temFoto: true, blocos, ligada: false, degradar: desfoca }), {
    imagem: ORIGINAL, referencia: 'original',
  });
  assertEquals(chamadas, 0);
  // a degradação falhou (null ou erro): o original nítido, como antes
  assertEquals(await referenciaDaGeracao({ original: ORIGINAL, temFoto: true, blocos, degradar: () => Promise.resolve(null) }), {
    imagem: ORIGINAL, referencia: 'original',
  });
  assertEquals(await referenciaDaGeracao({ original: ORIGINAL, temFoto: true, blocos, degradar: () => Promise.reject(new Error('x')) }), {
    imagem: ORIGINAL, referencia: 'original',
  });
});

/**
 * A planta do slide 2 do "Carrossel promocional de desconto" (medição do Lote 53,
 * 24/11/2026): oito recortes de produto em blocos "imagem", nenhum "foto", com manchete,
 * texto e rótulo. As caixas da medição: a primeira, a segunda e a última; as outras na
 * mesma grade.
 */
const PLANTA_DOS_RECORTES = {
  fundo: '#f5efe6',
  papel: 'miolo' as const,
  blocos: [
    { id: 'i1', papel: 'imagem' as const, x: 2.4, y: 6.8, l: 21.6, a: 16 },
    { id: 'i2', papel: 'imagem' as const, x: 29.8, y: 7, l: 15.4, a: 15.6 },
    { id: 'i3', papel: 'imagem' as const, x: 54, y: 7, l: 18, a: 15.6 },
    { id: 'i4', papel: 'imagem' as const, x: 76, y: 6.8, l: 21.6, a: 16 },
    { id: 'm', papel: 'manchete' as const, x: 10, y: 38, l: 80, a: 12 },
    { id: 't', papel: 'texto' as const, x: 15, y: 52, l: 70, a: 8 },
    { id: 'i5', papel: 'imagem' as const, x: 2.4, y: 77.8, l: 21.6, a: 16 },
    { id: 'i6', papel: 'imagem' as const, x: 29.8, y: 78, l: 15.4, a: 15.6 },
    { id: 'i7', papel: 'imagem' as const, x: 54, y: 78, l: 18, a: 15.6 },
    { id: 'i8', papel: 'imagem' as const, x: 75.8, y: 77.8, l: 21.6, a: 16 },
    { id: 'r', papel: 'rotulo' as const, x: 35, y: 64, l: 30, a: 5 },
  ],
  grafismos: [],
  nao_reproduzido: '',
};

Deno.test('PAPEIS_DE_IMAGEM: foto e imagem do original; logo, gráfico, forma e ornamento ficam de fora', () => {
  assertEquals([...PAPEIS_DE_IMAGEM].sort(), ['foto', 'imagem']);
  for (const papel of ['assinatura', 'grafico', 'forma', 'ornamento', 'manchete', 'texto', 'rotulo']) {
    assertEquals(temImagemDoOriginal({ blocos: [{ papel: papel as 'forma' }] }), false, papel);
  }
  assertEquals(temImagemDoOriginal({ blocos: [{ papel: 'imagem' }] }), true);
  assertEquals(temImagemDoOriginal({ blocos: [{ papel: 'foto' }] }), true);
  for (const vazia of [null, undefined, {}, { blocos: [] }]) assertEquals(temImagemDoOriginal(vazia), false);
});

Deno.test('regioesDaReferencia: os oito recortes "imagem" do slide de produtos, cada um desfocado com a folga', () => {
  assertEquals(temImagemDoOriginal(PLANTA_DOS_RECORTES), true);
  const r = regioesDaReferencia(PLANTA_DOS_RECORTES.blocos, 1080, 1350);
  assertEquals(r.forma, 'recortes');
  assertEquals(r.fotos.length, 8);
  // a primeira caixa da medição, com 1% de folga: 1,4% a 25% da largura, 5,8% a 23,8% da altura
  assertEquals(r.fotos[0].caixa, { x: 15, y: 78, w: 255, h: 244 });
  // a última: 74,8% a 98,4% da largura, 76,8% a 94,8% da altura
  assertEquals(r.fotos[7].caixa, { x: 807, y: 1036, w: 256, h: 244 });
  // os textos não cruzam nenhum recorte: nada volta nítido dentro deles
  for (const f of r.fotos) assertEquals(f.nitidas, []);
  // Lote 54: com 24 células por caixa, o recorte ficava quase nítido; agora, 3 a 5 células no lado maior
  for (const f of r.fotos) {
    const celula = celulaDoDesfoque(f.caixa, { largura: 1080, altura: 1350 });
    const celulas = Math.ceil(Math.max(f.caixa.w, f.caixa.h) / celula);
    assert(celulas >= 3 && celulas <= 5, `${JSON.stringify(f.caixa)}: ${celulas} células de ${celula} pontos`);
  }
});

Deno.test('referenciaDaGeracao: o slide de produtos sai com os oito recortes desfocados e o resto nítido', async () => {
  const codificados: Uint8ClampedArray[] = [];
  const original = { media_type: 'image/png', data: toBase64(cabecalhoPng(108, 135)) };
  const r = await referenciaDaGeracao({
    original,
    temFoto: temImagemDoOriginal(PLANTA_DOS_RECORTES),
    blocos: PLANTA_DOS_RECORTES.blocos,
    degradar: (o, b) => referenciaSemIdentidade(o, b, abrirFalso(108, 135, codificados)),
  });
  assertEquals(r.referencia, 'original_desfocada');
  assertEquals(r.desfocada, 'recortes');
  const px = codificados[0];
  // dentro do primeiro e do último recorte, o xadrez virou cinza; no meio do slide (manchete), igual
  for (const [x, y] of [[13, 20], [95, 115]]) assert(Math.abs(ponto(px, 108, x, y)[0] - 127.5) <= 25, `${x},${y}`);
  assertEquals(ponto(px, 108, 50, 55), ponto(xadrez(108, 135), 108, 50, 55));
});
