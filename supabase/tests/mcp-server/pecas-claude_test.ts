import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { comMovimento, erroDoMp4, motivoParaNaoEditar, PECA_TOOLS, RECEITA_DO_MOVIMENTO } from '../../functions/mcp-server/pecas-claude.ts';

const base = { status: 'draft', agendada: false, adapted_content: {} };

Deno.test('rascunho e aprovada podem; agendada, publicada, rejeitada e arquivada não', () => {
  assertEquals(motivoParaNaoEditar(base), null);
  assertEquals(motivoParaNaoEditar({ ...base, status: 'approved' }), null);
  assertStringIncludes(motivoParaNaoEditar({ ...base, status: 'approved', agendada: true })!, 'agendada');
  assertStringIncludes(motivoParaNaoEditar({ ...base, status: 'published' })!, 'publicada');
  assert(motivoParaNaoEditar({ ...base, status: 'rejected' }));
  assert(motivoParaNaoEditar({ ...base, status: 'archived' }));
});

Deno.test('fotos gerando agora travam a edição', () => {
  const agora = Date.now();
  const job = { status: 'running', updated_at: new Date(agora - 60_000).toISOString(), started_at: new Date(agora - 60_000).toISOString() };
  const motivo = motivoParaNaoEditar({ ...base, adapted_content: { slide_images_job: job } }, agora);
  // o formato do lote é o do generate-image; sem lote, livre
  assertEquals(motivoParaNaoEditar({ ...base, adapted_content: {} }, agora), null);
  if (motivo) assertStringIncludes(motivo, 'fotos');
});

Deno.test('erroDoMp4 confere o ftyp e o tamanho', () => {
  const mp4 = new Uint8Array(32);
  mp4.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70], 0);
  assertEquals(erroDoMp4(mp4), null);
  assertEquals(erroDoMp4(new Uint8Array(32)), 'o arquivo não é MP4');
});

Deno.test('comMovimento: o slide novo troca o de antes e a ordem segue o índice', () => {
  assertEquals(
    comMovimento([{ index: 0, path: 'a' }, { index: 2, path: 'b' }], [{ index: 2, path: 'c' }, { index: 1, path: 'd' }]),
    [{ index: 0, path: 'a' }, { index: 1, path: 'd' }, { index: 2, path: 'c' }],
  );
});

Deno.test('as ferramentas pedem o código e a receita do movimento não inventa conteúdo', () => {
  assertEquals(PECA_TOOLS.map((t) => t.name), ['peca_abrir', 'peca_editar']);
  for (const t of PECA_TOOLS) assert((t.inputSchema.required as string[]).includes('codigo'));
  assertStringIncludes(RECEITA_DO_MOVIMENTO, 'nada de palavra, logo ou foto nova');
  assertStringIncludes(RECEITA_DO_MOVIMENTO, 'peca_editar');
});

Deno.test('slide mudado perde o movimento de antes (o vídeo mostraria o slide velho)', async () => {
  const { comUnidade } = await import('../../functions/_shared/editar-slide.ts');
  const adapted = {
    slides: [{ index: 0, text: 'a' }, { index: 1, text: 'b' }],
    movimento: { slides: [{ index: 0, path: 'p/0.mp4' }, { index: 1, path: 'p/1.mp4' }] },
  };
  // deno-lint-ignore no-explicit-any
  const novo = comUnidade(adapted, 'instagram_carousel', { index: 1, text: 'b2' } as any);
  assertEquals((novo.movimento as { slides: unknown[] }).slides, [{ index: 0, path: 'p/0.mp4' }]);
});

// ── Lote 68: o Claude edita pelo conector o mesmo que a tela, sem gastar ─────

import { abrirPeca, editarPeca, patchCompleto, recusaDaEdicao } from '../../functions/mcp-server/pecas-claude.ts';
import { assinaturaDaArte } from '../../functions/_shared/slide-arte.ts';
import { assinaturaDoInteiro, type SlideDaPlanta } from '../../functions/_shared/slide-inteiro.ts';

const ID = '3f9a0000-0000-4000-8000-000000000001';
type Linha = Record<string, unknown> & { adapted_content: Record<string, unknown>; updated_at: string; status: string };

/** Um Supabase de mentira: content_pieces com uma peça, published_posts, o merge e o armazenamento. */
function servico(peca: Partial<Linha>, opts: { agendada?: boolean } = {}) {
  let n = 0;
  const linha: Linha = {
    id: ID, status: 'draft', channel_type: 'instagram_carousel', core_content: {}, scheduled_at: null, created_at: '2026-11-24',
    reference_model_id: null, job_id: null, updated_at: 't0', adapted_content: {}, ...peca,
  } as Linha;
  const bump = () => { linha.updated_at = `t${++n}`; };
  const from = (tabela: string) => {
    const filtros: Record<string, unknown> = {};
    let campos: Record<string, unknown> | null = null;
    const executar = () => {
      if (tabela === 'published_posts') return { data: opts.agendada ? [{ id: 'x' }] : [] };
      if (!campos) return { data: [] };
      const casa = Object.entries(filtros).every(([k, v]) => linha[k] === v);
      if (!casa) return { data: [] };
      Object.assign(linha, structuredClone(campos));
      bump();
      return { data: [{ id: ID }] };
    };
    const api: Record<string, unknown> = {
      select: () => api, in: () => api, gte: () => api, lte: () => api, order: () => api,
      eq: (k: string, v: unknown) => { filtros[k] = v; return api; },
      limit: () => Promise.resolve(executar()),
      maybeSingle: () => Promise.resolve({ data: filtros.id === ID ? structuredClone(linha) : null }),
      update: (c: Record<string, unknown>) => { campos = c; return api; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(executar()).then(ok),
    };
    return api;
  };
  const service = {
    from,
    rpc: (_nome: string, args: { _patch: Record<string, unknown> }) => {
      linha.adapted_content = { ...linha.adapted_content, ...structuredClone(args._patch) };
      bump();
      return Promise.resolve({ error: null });
    },
    storage: { from: () => ({ createSignedUrl: (p: string) => Promise.resolve({ data: { signedUrl: `https://x/${p}` } }), createSignedUploadUrl: () => Promise.resolve({ data: { signedUrl: 'https://x/up' } }) }) },
  };
  return { service, linha };
}

const deps = { baixarFoto: () => Promise.reject(new Error('sem rede no teste')) };
const resposta = (r: { content: { text: string }[] }) => {
  const t = r.content[0].text;
  try { return JSON.parse(t); } catch { return t; }
};

function slideDeModelo(index: number, blocks: Record<string, string> = { b1: 'O título', b2: 'O corpo' }) {
  return {
    index, text: Object.values(blocks).join('\n'), blocks,
    reference: {
      plan: {
        papel: 'miolo', fundo: '#101010',
        blocos: [
          { id: 'b1', papel: 'manchete', x: 10, y: 20, l: 80, a: 15, tamanho: 6, cor: '#ffffff', fonte: 'titulo' },
          { id: 'b2', papel: 'texto', x: 10, y: 60, l: 80, a: 10, tamanho: 3.5, cor: '#cccccc', fonte: 'texto' },
        ],
      },
      fontes: { titulo: 'Inter', texto: 'Inter' }, usar_marca: false,
    },
  };
}
const capa = { index: 0, text: 'Capa', paragraphs: ['Capa'] };
const HTML =
  '<div data-slide="" style="position:relative;width:1080px;height:1350px">' +
  '<img data-img="fundo" style="position:absolute;left:0;top:0;width:100%;height:100%">' +
  '<div style="position:absolute;left:100px;top:200px;width:880px;height:500px"><img data-img="cartao" style="width:100%"></div>' +
  '<div data-bloco="b1" style="position:absolute;left:108px;top:270px;width:864px;height:200px"></div>' +
  '<div data-bloco="b2" style="position:absolute;left:108px;top:810px;width:864px;height:130px"></div></div>';
const CAMADAS = { versao: 1, html: HTML, fontes: [], largura: 1080, altura: 1350, provider: 'x', model: 'y', gerado_em: 'g' };
function registro(s: unknown, arte = false) {
  const sl = s as SlideDaPlanta;
  return {
    versao: 1, metodo: 'imagem',
    atual: {
      path: 'p/inteiro.png', assinatura: assinaturaDoInteiro(sl), largura: 1024, altura: 1280, provider: 'g', model: 'm',
      tentativas: 1, origem: 'original', conferencia: { copia: 'ok', texto: 'ok' }, gerado_em: 'g',
      ...(arte ? { arte: { path: 'p/arte.png', largura: 1024, altura: 1280, assinatura: assinaturaDaArte(sl), imagens: 1, gerado_em: 'g' } } : {}),
    },
  };
}

/** Um carrossel com um slide de cada desenho: 1 planta, 2 camadas, 3 arte, 4 imagem só. */
function carrosselDeTodos(): Record<string, unknown> {
  const s = [capa, slideDeModelo(1), slideDeModelo(2), slideDeModelo(3), slideDeModelo(4)];
  return { slides: s, camadas: { '2': CAMADAS }, inteiros: { '3': registro(s[3], true), '4': registro(s[4]) }, caption: 'Legenda' };
}

Deno.test('peca_abrir: cada slide diz o desenho, os textos, os elementos e o campo que vale', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  const r = resposta(await abrirPeca(service, { codigo: ID }));
  assertEquals(r.conteudo.slides.map((s: { desenho: string }) => s.desenho), ['editorial', 'planta', 'camadas', 'arte', 'imagem_so']);
  const [ed, planta, cam, arte, img] = r.conteudo.slides;
  assertEquals(Object.keys(ed.textos), ['titulo']);
  assertEquals([planta.elementos, Object.keys(planta.textos)], [[], ['b1', 'b2']]);
  assertEquals(cam.elementos.sort(), ['b1', 'b2', 'fundo', 'img:cartao']);
  assert(arte.elementos.includes('fundo') && arte.elementos.includes('b1'));
  assertEquals([img.textos, img.elementos], [{}, ['fundo']]);
  assertStringIncludes(img.como_editar, 'gasta');
  assertStringIncludes(img.arte_final, 'p/inteiro.png');
  assert(r.limites_do_ajuste.texto_max === 400);
  assertStringIncludes(r.como_editar, 'excluir_slides');
  assert(!('imagem_do_modelo' in arte));
  assert(linha.adapted_content.claude_editando);
});

Deno.test('peca_editar textos: camadas e arte mudam numa versão nova; imagem só recusa com o motivo certo', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  const r = resposta(await editarPeca(service, {
    codigo: ID,
    mudancas: { o_que: 'Textos novos', textos: [{ indice: 2, textos: { b1: 'Camadas novo' } }, { indice: 3, textos: { b2: 'Arte nova' } }, { indice: 4, textos: { b1: 'x' } }] },
  }, deps));
  assertEquals(r.ok, true);
  assertEquals(r.mudou, ['slide 3: texto', 'slide 4: texto']);
  assertStringIncludes(r.falhas[0], 'imagem só');
  assertStringIncludes(r.falhas[0], 'gasta');
  const slides = linha.adapted_content.slides as { blocks: Record<string, string>; text: string }[];
  assertEquals([slides[2].blocks.b1, slides[2].text], ['Camadas novo', 'Camadas novo\nO corpo']);
  assertEquals(slides[3].blocks.b2, 'Arte nova');
  assertEquals((linha.adapted_content.versoes as unknown[]).length, 2);
  assertEquals(linha.adapted_content.claude_editando, null);
});

Deno.test('peca_editar: nada entrou, a lista de versões volta como estava', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'x', textos: [{ indice: 4, textos: { b1: 'x' } }] } }, deps));
  assertEquals([r.ok, r.nada_mudou], [false, true]);
  assertEquals(linha.adapted_content.versoes, null);
});

Deno.test('slides[].edicao num slide de modelo não responde ok sem efeito: indica textos/ajustes/desenho', async () => {
  const { service } = servico({ adapted_content: carrosselDeTodos() });
  const edicao = { title: 'T', paragraphs: ['p'], foto: 'manter', image_brief: '', grafico: 'manter', chart_label: '', chart_bars: [] };
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'x', slides: [{ indice: 2, edicao }] } }, deps));
  assertEquals(r.nada_mudou, true);
  assertStringIncludes(r.falhas[0], 'textos');
  assertStringIncludes(recusaDaEdicao('planta')!, 'desenho');
  assertEquals(recusaDaEdicao('editorial'), null);
});

Deno.test('peca_editar ajustes: o cartão leva o texto de dentro; na planta, recusa', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  const r = resposta(await editarPeca(service, {
    codigo: ID,
    mudancas: { o_que: 'Cartão mais para cima', ajustes: [{ indice: 2, ajuste: { blocos: { 'img:cartao': { dx: 0, dy: -5 } } } }, { indice: 1, ajuste: { ocultos: ['b1'] } }] },
  }, deps));
  assertEquals(r.mudou, ['slide 3: ajuste']);
  assertStringIncludes(r.falhas[0], 'planta');
  const s = (linha.adapted_content.slides as { ajustes?: { manual?: { blocos?: Record<string, unknown> } } }[])[2];
  assertEquals(s.ajustes?.manual?.blocos, { 'img:cartao': { dx: 0, dy: -5 }, b1: { dx: 0, dy: -5 } });
  const fora = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'x', ajustes: [{ indice: 2, ajuste: { blocos: { zz: { dx: 1, dy: 1 } } } }] } }, deps));
  assertStringIncludes(fora.falhas[0], 'zz não existe');
});

Deno.test('peca_editar desenho: cor e fonte entram na planta sem IA; no desenho em camadas, recusa', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  const r = resposta(await editarPeca(service, {
    codigo: ID,
    mudancas: {
      o_que: 'Título em vermelho', desenho: [
        { indice: 1, patch: { blocos: [{ acao: 'alterar', id: 'b1', cor: '#ff0000', fonte: 'texto' }] } },
        { indice: 2, patch: { blocos: [{ acao: 'alterar', id: 'b1', cor: '#ff0000' }] } },
      ],
    },
  }, deps));
  assertEquals(r.mudou, ['desenho do slide 2']);
  assertStringIncludes(r.falhas[0], 'camadas');
  const plano = ((linha.adapted_content.slides as { reference: { plan: { blocos: { id: string; cor?: string; fonte?: string }[] } } }[])[1]).reference.plan;
  const b1 = plano.blocos.find((b) => b.id === 'b1')!;
  assertEquals([b1.cor, b1.fonte], ['#ff0000', 'texto']);
});

Deno.test('patchCompleto: o que falta não muda e a foto fica', () => {
  const p = patchCompleto({ blocos: [{ acao: 'alterar', id: 'b1', cor: '#ff0000', tamanho: 'grande' }] })!;
  assertEquals([p.foto, p.image_brief, p.grafismos], ['manter', '', []]);
  const b = p.blocos[0] as unknown as Record<string, unknown>;
  assertEquals([b.cor, b.tamanho, b.texto, b.alinhamento, b.x], ['#ff0000', -1, '', 'manter', -1]);
  assertEquals(patchCompleto({}), null);
  assertEquals(patchCompleto('x'), null);
});

Deno.test('excluir_slides: a regra da tela (mínimo de slides) e numa chamada sem fotos', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'Sem os slides 4 e 5', excluir_slides: [3, 4] } }, deps));
  assertEquals(r.mudou, ['slide 5 excluído', 'slide 4 excluído']);
  assertEquals((linha.adapted_content.slides as unknown[]).length, 3);
  const misto = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'x', excluir_slides: [1], fotos: [{ indice: 1, url: 'https://a/b.png' }] } }, deps));
  assertStringIncludes(misto, 'chamada própria');
  const doisSlides = servico({ adapted_content: { slides: [capa, slideDeModelo(1)] } });
  const min = resposta(await editarPeca(doisSlides.service, { codigo: ID, mudancas: { o_que: 'x', excluir_slides: [1] } }, deps));
  assertEquals(min.nada_mudou, true);
  assertStringIncludes(min.falhas[0], 'mínimo');
});

Deno.test('usar_versao: a versão escolhida volta a ser a peça, sozinha', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  await editarPeca(service, { codigo: ID, mudancas: { o_que: 'Novo', textos: [{ indice: 2, textos: { b1: 'Novo' } }] } }, deps);
  const misto = resposta(await editarPeca(service, { codigo: ID, mudancas: { usar_versao: 1, legenda: 'x' } }, deps));
  assertStringIncludes(misto, 'sozinho');
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { usar_versao: 1 } }, deps));
  assertEquals(r.ok, true);
  assertEquals((linha.adapted_content.slides as { blocks: Record<string, string> }[])[2].blocks.b1, 'O título');
  assertStringIncludes(resposta(await editarPeca(service, { codigo: ID, mudancas: { usar_versao: 9 } }, deps)), 'Não há versão 9');
});

Deno.test('LinkedIn: o texto novo tira os blocos velhos da prévia (a publicação manda o texto)', async () => {
  const { service, linha } = servico({ channel_type: 'linkedin_post', adapted_content: { text: 'Antes', blocks: { hook: 'Antes' } } });
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'Texto novo', texto: 'Depois, mais claro.' } }, deps));
  assertEquals(r.mudou, ['texto']);
  assertEquals([linha.adapted_content.text, linha.adapted_content.blocks], ['Depois, mais claro.', null]);
});

Deno.test('aprovada: a edição volta a peça para rascunho; slide recebendo imagem nova trava', async () => {
  const { service, linha } = servico({ status: 'approved', adapted_content: carrosselDeTodos() });
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'x', textos: [{ indice: 1, textos: { b1: 'Outro título' } }] } }, deps));
  assertEquals([r.ok, linha.status], [true, 'draft']);
  const agora = Date.now();
  const avulso = { '1': { por: 'u', desde: new Date(agora - 30_000).toISOString(), edicao: true } };
  assertStringIncludes(motivoParaNaoEditar({ ...base, adapted_content: { inteiro_avulsos: avulso } }, agora)!, 'imagem nova');
});

// ── revisão do Lote 68 ───────────────────────────────────────────────────────

Deno.test('cores da marca: cor e fonte na planta são recusadas e peca_abrir avisa', async () => {
  const s = slideDeModelo(1);
  const comMarca = { ...s, reference: { ...s.reference, usar_marca: true } };
  const { service, linha } = servico({ adapted_content: { slides: [capa, comMarca] } });
  const aberto = resposta(await abrirPeca(service, { codigo: ID }));
  assertEquals(aberto.conteudo.slides[1].cores_da_marca, true);
  assertStringIncludes(aberto.conteudo.slides[1].como_editar, 'cores e fontes da marca');
  const r = resposta(await editarPeca(service, {
    codigo: ID, mudancas: { o_que: 'x', desenho: [{ indice: 1, patch: { blocos: [{ acao: 'alterar', id: 'b1', cor: '#ff0000' }] } }] },
  }, deps));
  assertEquals(r.nada_mudou, true);
  assertStringIncludes(r.falhas[0], 'mude a marca, não o slide');
  assertEquals((linha.adapted_content.slides as { reference: { plan: { blocos: { cor?: string }[] } } }[])[1].reference.plan.blocos[0].cor, '#ffffff');
});

Deno.test('usar_versao em peça aprovada: volta a rascunho e avisa', async () => {
  const { service, linha } = servico({ adapted_content: carrosselDeTodos() });
  await editarPeca(service, { codigo: ID, mudancas: { o_que: 'Novo', textos: [{ indice: 2, textos: { b1: 'Novo' } }] } }, deps);
  linha.status = 'approved';
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { usar_versao: 1 } }, deps));
  assertEquals([r.ok, linha.status], [true, 'draft']);
  assertStringIncludes(r.aviso, 'rascunho');
});

Deno.test('desenho da IA sem caixas medidas: o como_editar manda esconder os textos de dentro junto', async () => {
  const semPx = CAMADAS.html.replace('position:absolute;left:100px;top:200px;width:880px;height:500px', 'position:absolute;inset:10%');
  const s = [capa, slideDeModelo(1)];
  const { service } = servico({ adapted_content: { slides: s, camadas: { '1': { ...CAMADAS, html: semPx } } } });
  const r = resposta(await abrirPeca(service, { codigo: ID }));
  assertEquals(r.conteudo.slides[1].desenho, 'camadas');
  assertStringIncludes(r.conteudo.slides[1].como_editar, 'textos de dentro');
  const medido = servico({ adapted_content: carrosselDeTodos() });
  const r2 = resposta(await abrirPeca(medido.service, { codigo: ID }));
  assert(!r2.conteudo.slides[2].como_editar.includes('textos de dentro'));
});

Deno.test('foto por URL tira a arte exportada do slide', async () => {
  const { service, linha } = servico({
    adapted_content: { slides: [capa, { index: 1, text: 'T\np', title: 'T', paragraphs: ['p'] }], slide_renders: [{ index: 0, path: 'r0' }, { index: 1, path: 'r1' }] },
  });
  const r = resposta(await editarPeca(service, { codigo: ID, mudancas: { o_que: 'Foto real', fotos: [{ indice: 1, url: 'https://a/b.png' }] } }, {
    baixarFoto: (_u: string, destino: string) => Promise.resolve(`${destino}.png`),
  }));
  assertEquals(r.ok, true);
  assertEquals(linha.adapted_content.slide_renders, [{ index: 0, path: 'r0' }]);
});
