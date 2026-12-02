// Testes puros das ações da linha do tempo no video-remake (video-remake/linha.ts):
// o corpo do pedido, quando refazer e o que cancelar. Sem banco e sem rede.
//   bunx deno test --allow-read --allow-env supabase/tests/video-remake/linha_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import {
  caminhos, type CenaDaLinha, cenaDoPedido, comCena, CONTEXTO_DO_CASO, impedimento, type LinhaDoTempo, type ModeloDaCena,
  novaLinha, type PedidoDeCena, passoSeguinte,
} from '../../functions/_shared/linha-do-tempo.ts';
import { faixaIdealDe, FICHA_GENERICA, fichaDe, FICHAS } from '../../functions/_shared/fichas-de-video.ts';
import {
  CASOS_DA_CENA, faixasDoPedido, LARGURA_DA_FAIXA, limitesDoPedido, MINIMO_QUE_INFORMA, PISO_DA_FAIXA,
} from '../../functions/_shared/limites-de-texto.ts';
import { pisoDoTextoNoEnvio, tetoDoTextoNoEnvio, textoComEstilo } from '../../functions/_shared/prompt-de-cena.ts';
import type { VideoModelEntry } from '../../functions/_shared/video-catalog.ts';
import { CINEMA_STUDIO_INDISPONIVEL, modelosDoCatalogo, SEM_ESPACO_PARA_O_PEDIDO } from '../../functions/video-remake/linha.ts';
import {
  ganhaBarras, MSG_SEM_DURACAO, proporcaoDaOrigem,
} from '../../functions/video-remake/linha.ts';
import {
  duracaoDaOrigem, formatoDaOrigem, type JobDeOrigem, MSG_ORIGINAL_BLOQUEADA, planoDeTentarOriginal, planoDoContinuar,
  tituloDaOrigem,
} from '../../functions/video-remake/linha.ts';
import {
  aposMudarCenas, cenaNaTentativaNova, decidirOrdem, planoDaOrdem, planoDaVersao, planoDoApagar, planoDoRestaurar,
  REFEITA_CANCELADA,
} from '../../functions/video-remake/linha.ts';
import {
  clipeParaCorrigir, decidirCorrecao, fraseDoQuePreserva, lerPedidoDeCorrecao, MAX_CORRECAO, MSG_ORIGINAL_SEM_CORRECAO,
  MSG_SEM_REPLICATE, MUDANCA_CANCELADA, opcoesDaCorrecao, planoDaCorrecao,
} from '../../functions/video-remake/linha.ts';
import {
  aoReviver, artifactsDoRefazer, caminhoDeImagemValido, cenaACancelar, cenaRefeita, decidirAcrescentar, decidirJuntar,
  falaMedida, planoDoAcrescentar, planoDoRefazer, reaproveitado,
  decidirRefazer, depoisDeCancelar, excluido, idDaPredicao, lerFormato, lerLegenda, lerPedidoDeCena, lerVoz,
  limiteAoRefazer, linhaDe, MSG_SEM_ELEVENLABS, precisaDaElevenLabs, statusAoReceberCena, tituloDoPedido,
} from '../../functions/video-remake/linha.ts';
import {
  comPlanoDaReferencia, handleLinha, lerReferencia, MAX_AUTOR, MAX_LINK, MSG_CANCELAR_NAO_PAROU, MSG_CANCELAR_SEM_REPLICATE, MSG_LINK_INVALIDO, MSG_REFERENCIA_INVALIDA,
  MSG_REFERENCIA_SEM_PLANO, planoDoVideoNovo,
} from '../../functions/video-remake/linha.ts';
import { lerCenaDaPrevia, previaDoEstilo } from '../../functions/video-remake/linha.ts';
import {
  clipesDoClassico, faixaDoGrupo, faixasDeGrupoDoClassico, type JobDoClassico, MSG_CLASSICO_NAO_PRONTO, MSG_CLASSICO_SEM_CENAS,
  MSG_MONTAGEM_ANTIGA, planoDaLinhaDoClassico, planoDeTentarAcabamento, veioDoClassico,
} from '../../functions/video-remake/linha.ts';
import { comAsVersoesDe, montagemDoArquivo, MSG_VERSAO_ESPERE, planoDeUsarVersao } from '../../functions/video-remake/linha.ts';
import { comMontagem, MAX_MONTAGENS, montagemDasProntas, proximoFinal } from '../../functions/_shared/linha-do-tempo.ts';
// o motor da linha do tempo: a prévia tem que bater com o que ele grava
import { envioDaCena, estiloDaCena } from '../../functions/director-advance/linha.ts';
import { normalizarEstilo, type ReferenciaDoVideo } from '../../functions/_shared/estilo-da-referencia.ts';
import { estiloDoVideo, planoDaReferencia } from '../../functions/_shared/linha-do-tempo.ts';

const MODELO: ModeloDaCena = {
  id: 'kwaivgi/kling-v4.0', nome: 'Kling 4.0', provedor: 'replicate', duracoes: [3, 4, 5, 6, 8, 10, 12, 15],
  usd_por_segundo: 0.157, aceita_imagem: true, aceita_so_texto: true, aceita_pessoas: true, conectado: true,
};

const CORPO = {
  modelo_id: 'kwaivgi/kling-v4.0', pedido: 'Um cachorro corre na praia.', seg: 5, resolucao: '720p', inicio: 'texto',
  inicio_path: null, imagem_formato: null, fala: '', legenda: true, pessoas: false,
};

function cena(extra: Partial<CenaDaLinha> = {}): CenaDaLinha {
  return { ...cenaDoPedido(CORPO as PedidoDeCena, MODELO, 'c1', '2026-11-16T12:00:00.000Z'), ...extra };
}
const linhaCom = (...cenas: CenaDaLinha[]): LinhaDoTempo => cenas.reduce((l, c) => comCena(l, c), novaLinha());

// ── corpo ────────────────────────────────────────────────────────────────────

Deno.test('lerFormato: vertical e horizontal (fatia 3b) passam; outro valor pede o formato', () => {
  assertEquals(lerFormato('9:16'), '9:16');
  assertEquals(lerFormato('16:9'), '16:9');
  assertEquals(lerFormato('1:1'), { erro: 'Escolha o formato do vídeo.' });
  assertEquals(lerFormato(undefined), { erro: 'Escolha o formato do vídeo.' });
});

Deno.test('lerPedidoDeCena: o corpo da tela vira PedidoDeCena; cena só do texto nunca leva imagem', () => {
  assertEquals(lerPedidoDeCena(CORPO), { ...CORPO, inicio: 'texto', inicio_path: null } as PedidoDeCena);
  const comImagemSobrando = lerPedidoDeCena({ ...CORPO, inicio_path: 'director/uploads/a.jpg' }) as PedidoDeCena;
  assertEquals(comImagemSobrando.inicio_path, null);
  const deImagem = lerPedidoDeCena({ ...CORPO, inicio: 'imagem', inicio_path: 'director/uploads/a.jpg', imagem_formato: '9:16' });
  assertEquals((deImagem as PedidoDeCena).inicio_path, 'director/uploads/a.jpg');
  assertEquals((lerPedidoDeCena({ ...CORPO, fala: undefined }) as PedidoDeCena).fala, ''); // sem fala = ''
});

Deno.test('lerPedidoDeCena: cada campo errado tem a sua frase', () => {
  const casos: [Record<string, unknown>, string][] = [
    [{ modelo_id: '' }, 'Escolha o modelo da cena.'],
    [{ modelo_id: 'a b/c' }, 'Escolha o modelo da cena.'],
    [{ pedido: 3 }, 'Descreva o que acontece nesta cena.'],
    [{ pedido: 'x'.repeat(6001) }, 'O pedido da cena passou de 6.000 caracteres. Encurte o texto.'],
    [{ seg: 0 }, 'Escolha a duração da cena.'],
    [{ seg: Number.NaN }, 'Escolha a duração da cena.'],
    [{ resolucao: '' }, 'Escolha a resolução da cena.'],
    [{ inicio: 'video' }, 'Escolha como a cena começa.'],
    [{ inicio: 'imagem' }, 'Envie a imagem de começo da cena ou use só do texto.'],
    [{ imagem_formato: '4:3' }, 'O formato da imagem enviada não é válido. Envie de novo.'],
    [{ fala: 7 }, 'A fala da cena não é válida.'],
    [{ fala: 'x'.repeat(601) }, 'A fala passou de 600 caracteres. Encurte o texto.'],
    [{ legenda: 'sim' }, 'Diga se a cena tem legenda.'],
    [{ pessoas: undefined }, 'Diga se aparece gente nesta cena.'],
  ];
  for (const [muda, frase] of casos) assertEquals(lerPedidoDeCena({ ...CORPO, ...muda }), frase, JSON.stringify(muda));
  assertEquals(lerPedidoDeCena(null), 'Descreva a cena.');
});

Deno.test('lerPedidoDeCena: 6.000 no pedido e 600 na fala ainda passam (o teto é só de segurança)', () => {
  const lido = lerPedidoDeCena({ ...CORPO, pedido: 'x'.repeat(6000), fala: 'x'.repeat(600) });
  assertEquals(typeof lido, 'object');
  // o teto de segurança fica acima do limite de todo modelo: quem recusa é o `pedido_longo`
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    for (const formato of ['9:16', '16:9'] as const) {
      const { texto, imagem } = limitesDoPedido(ficha, formato)!;
      assert(texto <= 6000 && imagem <= 6000, ficha.nome);
    }
  }
});

// ── modelos da cena ──────────────────────────────────────────────────────────

function entrada(parcial: Partial<VideoModelEntry> & Pick<VideoModelEntry, 'model_id'>): VideoModelEntry {
  return {
    id: parcial.model_id, capability: 'scene_i2v', kind: 'official', version_hash: null,
    cost: { unit: 'per_second', usd: 0.1 }, limits: {}, input_template: {}, fallback_model_id: null, is_primary: false,
    active: true, required_inputs: ['prompt'], provider: 'replicate', label: null, ...parcial,
  };
}
const ATIVOS = [
  entrada({ model_id: 'google/veo-3.1', label: 'Veo 3.1', limits: { durations: [4, 6, 8] } }),
  entrada({ model_id: 'kwaivgi/kling-v4.0', label: 'Kling 4.0', limits: { duration_min: 3, duration_max: 30 }, is_primary: true }),
  entrada({ model_id: 'fabricante/sem-ficha', label: 'Sem Ficha' }),
  entrada({ model_id: 'black-forest-labs/flux', capability: 'keyframe' }),
];

Deno.test('modelosDoCatalogo: cada modelo leva limite_do_pedido medido no adaptador, no formato pedido', () => {
  for (const formato of ['9:16', '16:9'] as const) {
    const { modelos, primario } = modelosDoCatalogo(ATIVOS, { replicate: true, higgsfield: false }, '720p', formato);
    assertEquals(primario, 'kwaivgi/kling-v4.0');
    assertEquals(modelos.map((m) => m.id), ['kwaivgi/kling-v4.0', 'google/veo-3.1', 'fabricante/sem-ficha', 'cinema_studio_4_0']);
    for (const m of modelos) {
      const e = ATIVOS.find((a) => a.model_id === m.id);
      const ficha = e ? fichaDe(e.model_id, e.limits) : fichaDe('cinema_studio_4_0', { duration_min: 4, duration_max: 15 });
      assertEquals(m.limite_do_pedido, limitesDoPedido(ficha, formato), `${m.id} ${formato}`);
    }
    assertEquals(modelos.at(-1)?.indisponivel, CINEMA_STUDIO_INDISPONIVEL);
  }
});

Deno.test('modelosDoCatalogo: ficha cujas linhas fixas não deixam espaço ao pedido → indisponível, sem limite inventado', () => {
  // ficha de mentira: as linhas fixas comem quase todo o teto
  const apertada: typeof fichaDe = (id, limits) => {
    const f = fichaDe(id, limits);
    return id === 'fabricante/sem-ficha' ? { ...f, linhas_fixas: ['x'.repeat(f.max_chars - 150)] } : f;
  };
  const { modelos } = modelosDoCatalogo(ATIVOS, { replicate: true, higgsfield: false }, '720p', '9:16', apertada);
  const sem = modelos.find((m) => m.id === 'fabricante/sem-ficha')!;
  assertEquals(sem.indisponivel, SEM_ESPACO_PARA_O_PEDIDO);
  assertEquals(SEM_ESPACO_PARA_O_PEDIDO, 'Ainda não disponível na linha do tempo.');
  assertFalse('limite_do_pedido' in sem);
  // e a trava da tela diz isso antes de tudo
  assertEquals(impedimento({ ...(CORPO as PedidoDeCena), modelo_id: sem.id }, sem, { formato: '9:16', numero: 1 })?.codigo, 'indisponivel');
  // os outros seguem com o limite medido
  assert(modelos.find((m) => m.id === 'kwaivgi/kling-v4.0')?.limite_do_pedido);
});

Deno.test('modelosDoCatalogo + impedimento: o pedido que não cabe é recusado (pedido_longo), o do limite passa', () => {
  const { modelos } = modelosDoCatalogo(ATIVOS, { replicate: true, higgsfield: false }, '720p', '9:16');
  const kling = modelos[0];
  const limite = kling.limite_do_pedido!;
  const pedido = (n: number, inicio: 'texto' | 'imagem'): PedidoDeCena => ({
    ...(CORPO as PedidoDeCena), pedido: 'x'.repeat(n), inicio, inicio_path: inicio === 'texto' ? null : 'director/uploads/a.jpg',
  });
  const ctx = { formato: '9:16' as const, numero: 1 };
  assertEquals(impedimento(pedido(limite.texto, 'texto'), kling, ctx), null);
  assertEquals(impedimento(pedido(limite.imagem, 'imagem'), kling, ctx), null);
  assertEquals(impedimento(pedido(limite.imagem + 1, 'imagem'), kling, ctx), {
    codigo: 'pedido_longo',
    motivo: `O pedido tem ${(limite.imagem + 1).toLocaleString('pt-BR')} caracteres e o Kling 4.0 aceita até ` +
      `${limite.imagem.toLocaleString('pt-BR')} nesta cena.`,
  });
});

Deno.test('modelosDoCatalogo: a faixa ideal convertida vai junto do limite; sem faixa nos dois começos, omitida; nunca a fonte', () => {
  for (const formato of ['9:16', '16:9'] as const) {
    const { modelos } = modelosDoCatalogo(ATIVOS, { replicate: true, higgsfield: false }, '720p', formato);
    for (const m of modelos) {
      const e = ATIVOS.find((a) => a.model_id === m.id);
      const ficha = e ? fichaDe(e.model_id, e.limits) : fichaDe('cinema_studio_4_0', { duration_min: 4, duration_max: 15 });
      const faixa = faixasDoPedido(ficha, formato);
      if (faixa.texto || faixa.imagem) assertEquals(m.faixa_ideal, faixa, `${m.id} ${formato}`);
      else assertFalse('faixa_ideal' in m, `${m.id} ${formato}`);
    }
    // o Kling e o Veo têm faixa (por começo, nos três casos da cena); o modelo sem ficha (genérica) não
    const kling = modelos.find((m) => m.id === 'kwaivgi/kling-v4.0')?.faixa_ideal?.texto;
    assert(kling?.sem_pessoa && kling.pessoa && kling.calado);
    assert(modelos.find((m) => m.id === 'google/veo-3.1')?.faixa_ideal);
    assertFalse('faixa_ideal' in modelos.find((m) => m.id === 'fabricante/sem-ficha')!);
    // a fonte é registro interno: não sai na resposta
    const json = JSON.stringify(modelos);
    assertFalse(json.includes('fonte_texto'));
    assertFalse(json.includes('"fonte"'));
  }
});

Deno.test('modelosDoCatalogo: em todo modelo com faixa, começo, formato e caso, o máximo da tela é o teto do envio da cena no limite', () => {
  // um modelo de cena por ficha: a resposta que a tela recebe
  const todos = FICHAS.filter((f) => f.ids[0]).map((f) => entrada({ model_id: f.ids[0], label: f.nome }));
  let conferidas = 0;
  for (const formato of ['9:16', '16:9'] as const) {
    const { modelos } = modelosDoCatalogo(todos, { replicate: true, higgsfield: false }, '720p', formato);
    for (const m of modelos) {
      // o Cinema Studio entra com a ficha dele (a duração do catálogo não mexe na faixa)
      const ficha = fichaDe(m.id, {});
      for (const [comeco, comImagem] of [['texto', false], ['imagem', true]] as const) {
        const faixa = faixaIdealDe(ficha, comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');
        const variantes = m.faixa_ideal?.[comeco] ?? null;
        if (!faixa || !m.limite_do_pedido) {
          assertEquals(variantes, null, `${m.id} ${comeco}`);
          continue;
        }
        const limite = m.limite_do_pedido[comeco];
        for (const caso of CASOS_DA_CENA) {
          const rotulo = `${m.id} ${formato} ${comeco} ${caso}`;
          const opts = { comImagem, formato, ...CONTEXTO_DO_CASO[caso] };
          const max = Math.min(tetoDoTextoNoEnvio(ficha, faixa, opts), limite);
          const piso = pisoDoTextoNoEnvio(ficha, faixa, opts);
          const min = piso >= MINIMO_QUE_INFORMA ? piso : 0;
          const fx = variantes?.[caso] ?? null;
          if (max < PISO_DA_FAIXA || max - min < LARGURA_DA_FAIXA) assertEquals(fx, null, rotulo);
          else {
            assertEquals(fx, { min, max }, rotulo);
            conferidas++;
          }
        }
      }
    }
  }
  assert(conferidas > 50, `só ${conferidas} conferidas`);
});

Deno.test('modelosDoCatalogo: o modelo sem espaço ao pedido não leva faixa (nem limite)', () => {
  const apertada: typeof fichaDe = (id, limits) => {
    const f = fichaDe(id, limits);
    return id === 'kwaivgi/kling-v4.0' ? { ...f, linhas_fixas: ['x'.repeat(f.max_chars - 150)] } : f;
  };
  const { modelos } = modelosDoCatalogo(ATIVOS, { replicate: true, higgsfield: false }, '720p', '9:16', apertada);
  const kling = modelos.find((m) => m.id === 'kwaivgi/kling-v4.0')!;
  assertEquals(kling.indisponivel, SEM_ESPACO_PARA_O_PEDIDO);
  assertFalse('faixa_ideal' in kling);
});

Deno.test('modelosDoCatalogo + impedimento: passar da faixa não trava; só o limite trava (pedido_longo)', () => {
  const { modelos } = modelosDoCatalogo(ATIVOS, { replicate: true, higgsfield: false }, '720p', '9:16');
  const kling = modelos[0];
  // o CORPO é cena sem gente: o caso sem_pessoa
  const faixa = kling.faixa_ideal!.texto!.sem_pessoa!;
  const limite = kling.limite_do_pedido!.texto;
  assert(faixa.max < limite);
  const pedido = (n: number): PedidoDeCena => ({ ...(CORPO as PedidoDeCena), pedido: 'x'.repeat(n), inicio: 'texto', inicio_path: null });
  const ctx = { formato: '9:16' as const, numero: 1 };
  assertEquals(impedimento(pedido(faixa.max + 1), kling, ctx), null);
  assertEquals(impedimento(pedido(limite), kling, ctx), null);
  assertEquals(impedimento(pedido(limite + 1), kling, ctx)?.codigo, 'pedido_longo');
});

Deno.test('caminho da imagem de começo: só no bucket do motor, sem subir de pasta nem URL', () => {
  assert(caminhoDeImagemValido('director/uploads/0b8c.jpg'));
  assert(caminhoDeImagemValido('director/11111111-2222-3333-4444-555555555555/linha/c1/fim.png'));
  for (const ruim of [
    'https://exemplo.com/a.jpg', '/director/uploads/a.jpg', 'director/uploads/../segredo.jpg', 'director/uploads/a.mp4',
    'brand-assets/a.jpg', 'director/outra/a.jpg', 7,
  ]) {
    assertFalse(caminhoDeImagemValido(ruim), String(ruim));
  }
  assertEquals(
    lerPedidoDeCena({ ...CORPO, inicio: 'imagem', inicio_path: 'director/uploads/../x.jpg' }),
    'A imagem de começo não é válida. Envie de novo.',
  );
});

Deno.test('voz, legenda, título e a chave da ElevenLabs', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  assertEquals(lerVoz(undefined), null);
  assertEquals(lerVoz({ provedor: 'elevenlabs', brand_voice_id: id, id: 'abc' }), id);
  assertEquals(lerVoz(id), id);
  assertEquals(lerVoz({ brand_voice_id: 'nao-e-uuid' }), false);

  assertEquals(lerLegenda(undefined), { erro: 'Diga se o vídeo tem legenda.' });
  assertEquals(lerLegenda({ ligada: true, estilo: 'caps', posicao: 'bottom', cor: '#ab12cd' }), {
    captions: true, captions_style: 'caps', captions_position: 'bottom', captions_accent: '#AB12CD',
  });
  assertEquals(lerLegenda({ ligada: false, estilo: 'x; drop', cor: 'vermelho' }), { captions: false });

  assertEquals(tituloDoPedido('  Um   cachorro  '), 'Um cachorro');
  const longo = tituloDoPedido('Um cachorro corre na praia ao pôr do sol enquanto a câmera acompanha de lado devagar');
  assert(longo.endsWith('…') && longo.length <= 61, longo);

  assert(precisaDaElevenLabs('Oi, tudo bem?', null));
  assert(precisaDaElevenLabs('Oi, tudo bem?', 'elevenlabs'));
  assertFalse(precisaDaElevenLabs('Oi, tudo bem?', 'heygen'));
  assertFalse(precisaDaElevenLabs('   ', null));
  // a recusa sem a ElevenLabs diz a saída com o nome da escolha da tela
  assertEquals(MSG_SEM_ELEVENLABS, 'Conecte a ElevenLabs em Ajustes › Integrações ou marque Sem narração.');
});

// ── refazer ──────────────────────────────────────────────────────────────────

Deno.test('decidirRefazer: falhou e cancelada sempre; ativa só com o vídeo parado, cancelando a predição', () => {
  assertEquals(decidirRefazer('failed', cena({ estado: 'falhou' })), { cancelar: null });
  assertEquals(decidirRefazer('canceled', cena({ estado: 'cancelada' })), { cancelar: null });
  const presa = cena({ estado: 'gerando', pendente: { passo: 'clipe', id: 'p1', desde: 'x', rp_id: 'p1' } as CenaDaLinha['pendente'] });
  for (const status of ['failed', 'canceled', 'cancelled', 'done']) {
    assertEquals(decidirRefazer(status, presa), { cancelar: 'p1' }, status);
  }
  // vídeo andando: a cena ativa não se refaz
  for (const status of ['videos', 'queued']) {
    const r = decidirRefazer(status, presa);
    assertEquals((r as { status: number }).status, 409, status);
  }
  // fatia 3: a pronta também se refaz (tentativa nova; a de agora fica até a nova chegar)
  assertEquals(decidirRefazer('done', cena({ estado: 'pronta' })), { cancelar: null });
  assertEquals((decidirRefazer('done', cena({ estado: 'sugestao' })) as { status: number }).status, 409);
  assertEquals((decidirRefazer('publishing', cena({ estado: 'falhou' })) as { message: string }).message, 'O vídeo está sendo publicado. Espere terminar.');
  // a cancelada que ainda guarda o rp_id (o cancelamento falhou antes) cancela de novo
  assertEquals(decidirRefazer('canceled', cena({ estado: 'cancelada', pendente: { passo: 'clipe', id: 'p9', desde: 'x' } })), { cancelar: 'p9' });
});

Deno.test('idDaPredicao: rp_id, senão id; a marca do passo (id vazio) não é predição', () => {
  assertEquals(idDaPredicao(cena()), null);
  assertEquals(idDaPredicao(cena({ pendente: { passo: 'fala', id: '', desde: 'x' } })), null);
  assertEquals(idDaPredicao(cena({ pendente: { passo: 'fala', id: 'm1', desde: 'x' } })), 'm1');
  assertEquals(idDaPredicao(cena({ pendente: { passo: 'clipe', id: 'p1', desde: 'x', rp_id: 'p2' } as CenaDaLinha['pendente'] })), 'p2');
});

Deno.test('cenaRefeita: a nova no lugar; a antiga vai para versoes (a que andava fica cancelada, sem pendência)', () => {
  const antiga = cena({
    estado: 'gerando', clipe: caminhos('j', 'c1').clipe, pendente: { passo: 'clipe', id: 'p1', desde: 'x' },
    versoes: [cena({ estado: 'falhou', erro: 'antes' })],
  });
  const nova = cena({ pedido: 'Outro pedido.', pedida_em: '2026-11-16T13:00:00.000Z' });
  const r = cenaRefeita(antiga, nova);
  assertEquals(r.pedido, 'Outro pedido.');
  assertEquals(r.estado, 'fila');
  assertEquals(r.versoes?.length, 2);
  assertEquals(r.versoes?.[1].estado, 'cancelada');
  assertEquals(r.versoes?.[1].pendente, null);
  assertEquals(r.versoes?.[1].versoes, undefined); // sem versões dentro de versões
  assertEquals(cenaRefeita(cena({ estado: 'falhou', erro: 'x' }), nova).versoes?.[0].estado, 'falhou');
});

Deno.test('artifactsDoRefazer: tira o carimbo do vigia de vídeo cancelado e guarda o resto', () => {
  const linha = linhaCom(cena());
  const r = artifactsDoRefazer({ linha: novaLinha(), provedor_cancelado: '2026-11-16T12:00:00Z', outra: 1 }, linha);
  assertFalse('provedor_cancelado' in r);
  assertEquals(r.outra, 1);
  assertEquals(r.linha, linha);
  assertEquals(artifactsDoRefazer(null, linha), { linha });
});

// ── cancelar ─────────────────────────────────────────────────────────────────

Deno.test('cenaACancelar: só cena que anda; diz a predição a cancelar', () => {
  const linha = linhaCom(cena({ estado: 'gerando', pendente: { passo: 'clipe', id: 'p1', desde: 'x' } }));
  assertEquals((cenaACancelar(linha, 'c1') as { cancelar: string }).cancelar, 'p1');
  assertEquals((cenaACancelar(linha, 'c9') as { status: number }).status, 404);
  assertEquals((cenaACancelar(null, 'c1') as { status: number }).status, 404);
  assertEquals((cenaACancelar(linhaCom(cena({ estado: 'pronta' })), 'c1') as { status: number }).status, 409);
});

Deno.test('depoisDeCancelar: sem outra cena andando, cancelado (ou pronto com cena pronta); pendência sai só se cancelou lá', () => {
  const gerando = cena({ estado: 'gerando', pendente: { passo: 'clipe', id: 'p1', desde: 'x' } });
  const so = depoisDeCancelar(linhaCom(gerando), gerando, 'videos', true);
  assertEquals([so.status, so.parou, so.linha.cenas.c1.estado, so.linha.cenas.c1.pendente], ['canceled', true, 'cancelada', null]);
  const naoCancelou = depoisDeCancelar(linhaCom(gerando), gerando, 'videos', false);
  assertEquals(naoCancelou.linha.cenas.c1.pendente?.id, 'p1'); // o vigia de vídeo cancelado tenta de novo
  const pronta = { ...cena({ estado: 'pronta' }), id: 'c0' };
  const comPronta = depoisDeCancelar(linhaCom(pronta, gerando), gerando, 'videos', true);
  assertEquals(comPronta.status, 'done');
  const outra = { ...cena({ estado: 'fila' }), id: 'c2' };
  const comOutra = depoisDeCancelar(linhaCom(gerando, outra), gerando, 'videos', true);
  assertEquals([comOutra.status, comOutra.parou], ['videos', false]);
});

Deno.test('linhaDe: só a linha v1 bem formada', () => {
  assertEquals(linhaDe({ linha: novaLinha() }), novaLinha());
  assertEquals(linhaDe({ linha: { v: 2, ordem: [], cenas: {} } }), null);
  assertEquals(linhaDe({}), null);
  assertEquals(linhaDe(null), null);
});

// ── lote 2: acrescentar, limites, fila e "Juntar de novo" ───────────────────

const comId = (id: string, extra: Partial<CenaDaLinha> = {}) => ({ ...cena(extra), id });

Deno.test('decidirAcrescentar: com outra cena andando pode (vai para a fila); publicação e limites recusam', () => {
  const andando = linhaCom(comId('c1', { estado: 'gerando' }));
  assertEquals(decidirAcrescentar(andando, 'videos', 5), null);
  assertEquals(decidirAcrescentar(linhaCom(comId('c1', { estado: 'pronta' })), 'done', 5), null);
  assertEquals((decidirAcrescentar(andando, 'publishing', 5) as { status: number }).status, 409);
  const dez = linhaCom(...Array.from({ length: 10 }, (_, i) => comId(`c${i + 1}`, { estado: 'pronta', seg: 3 })));
  assertEquals(decidirAcrescentar(dez, 'done', 3), { status: 400, code: 'limite_da_linha', message: 'Este vídeo já tem 10 cenas.' });
  const quase = linhaCom(comId('c1', { estado: 'pronta', seg: 80 }));
  assertEquals(
    (decidirAcrescentar(quase, 'done', 15) as { message: string }).message,
    'Com esta cena o vídeo passaria de 1:30. Cabem mais 10 s.',
  );
});

Deno.test('limiteAoRefazer: conta o vídeo sem a cena refeita e com a duração nova', () => {
  const dez = linhaCom(...Array.from({ length: 10 }, (_, i) => comId(`c${i + 1}`, { estado: i === 9 ? 'falhou' : 'pronta', seg: 8 })));
  assertEquals(limiteAoRefazer(dez, 'c10', 8), null); // a décima cena é refeita: continua com 10
  assertEquals((limiteAoRefazer(dez, 'c10', 20) as { message: string }).message, 'Com esta cena o vídeo passaria de 1:30. Cabem mais 18 s.');
});

Deno.test('statusAoReceberCena: vídeo parado volta a andar; andando, igual', () => {
  for (const s of ['done', 'failed', 'canceled', 'cancelled']) assertEquals(statusAoReceberCena(s), 'videos');
  assertEquals(statusAoReceberCena('videos'), 'videos');
  assertEquals(statusAoReceberCena('queued'), 'queued');
});

Deno.test('cancelar a cena na fila: sai sem predição, e a anterior segue andando', () => {
  const linha = linhaCom(comId('c1', { estado: 'gerando', pendente: { passo: 'clipe', id: 'p1', desde: 'x' } }), comId('c2'));
  const alvo = cenaACancelar(linha, 'c2') as { cena: CenaDaLinha; cancelar: string | null };
  assertEquals(alvo.cancelar, null); // não toca no provedor
  const depois = depoisDeCancelar(linha, alvo.cena, 'videos', true);
  assertEquals([depois.status, depois.parou, depois.linha.cenas.c2.estado], ['videos', false, 'cancelada']);
  assertEquals(depois.linha.cenas.c1.estado, 'gerando');
});

Deno.test('cancelar a última que anda com prontas a juntar: o vídeo segue em videos para o motor juntar', () => {
  const p1 = comId('c1', { estado: 'pronta' });
  const p2 = comId('c2', { estado: 'pronta' });
  const fila = comId('c3');
  const linha = { ...linhaCom(p1, p2, fila), final: { path: 'director/j/linha/c1/pronta.mp4', de: ['c1'], em: 'e' } };
  const depois = depoisDeCancelar(linha, fila, 'videos', true);
  assertEquals([depois.status, depois.parou], ['videos', false]);
  // já em dia: pronto
  const emDia = { ...linha, final: { path: 'director/j/linha/final-1.mp4', de: ['c1', 'c2'], em: 'e' } };
  assertEquals(depoisDeCancelar(emDia, fila, 'videos', true).status, 'done');
});

Deno.test('decidirJuntar: só depois de junção que falhou, com 2+ prontas fora de dia e nada andando', () => {
  const p1 = comId('c1', { estado: 'pronta' });
  const p2 = comId('c2', { estado: 'pronta' });
  const falhou = { ...linhaCom(p1, p2), juncao: { pendente: null, de: ['c1', 'c2'], desde: 'd', n: 1, erro: 'Não deu.' } };
  assertEquals(decidirJuntar(falhou, 'done'), null);
  assertEquals((decidirJuntar({ ...falhou, juncao: { ...falhou.juncao, pendente: { id: 'p1', desde: 'd' } } }, 'videos') as { message: string }).message, 'As cenas já estão sendo juntadas.');
  assertEquals((decidirJuntar(linhaCom(p1, p2, comId('c3', { estado: 'gerando' })), 'videos') as { status: number }).status, 409);
  assertEquals((decidirJuntar(linhaCom(p1), 'done') as { status: number }).status, 409);
  assertEquals(
    (decidirJuntar({ ...linhaCom(p1, p2), final: { path: 'f', de: ['c1', 'c2'], em: 'e' } }, 'done') as { message: string }).message,
    'O arquivo do vídeo já está em dia com as cenas.',
  );
  assertEquals((decidirJuntar(falhou, 'publishing') as { status: number }).status, 409);
});

Deno.test('excluido: vídeo excluído não recebe cena nem junção', () => {
  assert(excluido({ excluido_em: '2026-11-16T12:00:00Z' }));
  assertFalse(excluido({ mode: 'linha' }));
  assertFalse(excluido(null));
});

// ── revisão do lote 2: vídeo parado, reaproveitar o que já foi pago ──────────

const gerandoC2 = () => comId('c2', { estado: 'gerando', pendente: { passo: 'clipe', id: 'p2', desde: 'x', rp_id: 'p2' } as CenaDaLinha['pendente'] });

Deno.test('aoReviver: as cenas que ficaram andando saem (canceladas), com as predições; a junção rodando também', () => {
  const linha = {
    ...linhaCom(comId('c1', { estado: 'pronta' }), gerandoC2(), comId('c3')),
    juncao: { pendente: { id: 'j1', desde: 'd' }, de: ['c1'], desde: 'd', n: 1 },
  };
  const r = aoReviver(linha);
  assertEquals(r.cancelar, ['p2', 'j1']);
  assertEquals([r.linha.cenas.c1.estado, r.linha.cenas.c2.estado, r.linha.cenas.c3.estado], ['pronta', 'cancelada', 'cancelada']);
  assertEquals(r.linha.cenas.c2.pendente, null);
  assertEquals(r.linha.juncao, null);
  // a que a pessoa acabou de pedir fica
  assertEquals(aoReviver(linha, 'c3').linha.cenas.c3.estado, 'fila');
});

Deno.test('acrescentar num vídeo parado: a fila velha não volta a gerar; só a cena nova anda', () => {
  const linha = linhaCom(comId('c1', { estado: 'pronta' }), gerandoC2(), comId('c3'));
  const plano = planoDoAcrescentar(linha, 'canceled', CORPO as PedidoDeCena, MODELO, '2026-11-16T13:00:00.000Z') as {
    linha: LinhaDoTempo; cancelar: string[]; status: string; cenaId: string;
  };
  assertEquals(plano.cenaId, 'c4');
  assertEquals(plano.status, 'videos');
  assertEquals(plano.cancelar, ['p2']);
  assertEquals(['c2', 'c3', 'c4'].map((id) => plano.linha.cenas[id].estado), ['cancelada', 'cancelada', 'fila']);
  // vídeo andando: a nova entra na fila, nada é cancelado
  const andando = planoDoAcrescentar(linha, 'videos', CORPO as PedidoDeCena, MODELO, 'x') as { cancelar: string[]; linha: LinhaDoTempo };
  assertEquals(andando.cancelar, []);
  assertEquals(andando.linha.cenas.c3.estado, 'fila');
});

Deno.test('refazer num vídeo parado: cancela a própria predição e a das outras que andavam', () => {
  const linha = linhaCom(comId('c1', { estado: 'gerando', pendente: { passo: 'clipe', id: 'p1', desde: 'x' } }), gerandoC2());
  const plano = planoDoRefazer(linha, 'failed', 'c1', CORPO as PedidoDeCena, MODELO, '2026-11-16T13:00:00.000Z') as {
    linha: LinhaDoTempo; cancelar: string[]; status: string;
  };
  assertEquals(plano.cancelar.sort(), ['p1', 'p2']);
  assertEquals([plano.linha.cenas.c1.estado, plano.linha.cenas.c2.estado], ['fila', 'cancelada']);
  assertEquals(plano.status, 'videos');
});

Deno.test('Juntar de novo com o vídeo parado e a junção presa: aceita depois de reviver', () => {
  const presa = {
    ...linhaCom(comId('c1', { estado: 'pronta' }), comId('c2', { estado: 'pronta' })),
    juncao: { pendente: { id: 'j1', desde: 'd' }, de: ['c1', 'c2'], desde: 'd', n: 1 },
  };
  assertEquals((decidirJuntar(presa, 'canceled') as { status: number }).status, 409); // sem reviver, presa
  const r = aoReviver(presa);
  assertEquals(r.cancelar, ['j1']);
  assertEquals(decidirJuntar(r.linha, 'canceled'), null);
});

Deno.test('reaproveitado: mesmo pedido reaproveita clipe, fala e faixa; mudou a imagem, gera de novo; mudou a fala, narra de novo', () => {
  const c = caminhos('j', 'c1');
  const falhou = comId('c1', {
    estado: 'falhou', erro: 'A cena foi gerada, mas o acabamento falhou.', fala: 'Oi, tudo bem?', narracao: c.narracao, fala_s: 1.2,
    clipe: c.clipe, com_fala: c.comFala, envio: { prompt: 'p', negativo: null, parametros: {}, avisos: [] },
  });
  const pedidoIgual = comId('c1', { fala: 'Oi, tudo bem?', pedida_em: '2026-11-16T13:00:00.000Z' });
  const igual = reaproveitado(falhou, pedidoIgual);
  assertEquals([igual.clipe, igual.narracao, igual.com_fala, igual.fala_s], [c.clipe, c.narracao, c.comFala, 1.2]);
  assertEquals(igual.estado, 'fila');
  assertEquals(igual.envio?.prompt, 'p');
  // a legenda pode mudar sem gerar de novo
  assertEquals(reaproveitado(falhou, { ...pedidoIgual, legenda: false }).clipe, c.clipe);
  // outro pedido de imagem: gera de novo (a narração da mesma fala fica)
  const outraImagem = reaproveitado(falhou, { ...pedidoIgual, pedido: 'Outra cena.' });
  assertEquals([outraImagem.clipe, outraImagem.com_fala, outraImagem.narracao], [undefined, undefined, c.narracao]);
  // outra fala: o clipe fica, a fala e a faixa não
  const outraFala = reaproveitado(falhou, { ...pedidoIgual, fala: 'Tchau.' });
  assertEquals([outraFala.clipe, outraFala.narracao, outraFala.com_fala], [c.clipe, undefined, undefined]);
  // outra duração ou modelo: gera de novo
  assertEquals(reaproveitado(falhou, { ...pedidoIgual, seg: 6 }).clipe, undefined);
  assertEquals(reaproveitado(falhou, { ...pedidoIgual, modelo: { id: 'alibaba/wan-3', provedor: 'replicate' } }).clipe, undefined);
  // cenaRefeita aplica o reaproveitamento
  assertEquals(cenaRefeita(falhou, pedidoIgual).com_fala, c.comFala);
});

Deno.test('reaproveitado: a cena que tinha fala e passou a Sem narração não leva a faixa com a voz antiga', () => {
  const c = caminhos('j', 'c1');
  const falhou = comId('c1', {
    estado: 'falhou', erro: 'A cena foi gerada, mas o acabamento falhou.', fala: 'Oi, tudo bem?', narracao: c.narracao, fala_s: 1.2,
    clipe: c.clipe, com_fala: c.comFala, envio: { prompt: 'p', negativo: null, parametros: {}, avisos: [] },
  });
  const semNarracao = reaproveitado(falhou, comId('c1', { fala: '' }));
  // o clipe pago fica (mesma imagem: sem gente em cena, a fala não muda o prompt); a voz e a faixa não
  assertEquals([semNarracao.clipe, semNarracao.narracao, semNarracao.com_fala, semNarracao.fala_s], [
    c.clipe, undefined, undefined, undefined,
  ]);
  // o motor parte do clipe sem voz: junta a faixa de silêncio (sem narrar) e o acabamento sai sem legenda de fala
  assertEquals(passoSeguinte(semNarracao), 'juntar_fala');
  // já sem fala antes e sem fala agora: a faixa (só silêncio) é reaproveitada
  const muda = comId('c1', {
    estado: 'falhou', erro: 'A cena foi gerada, mas o acabamento falhou.', fala: '', clipe: c.clipe, com_fala: c.comFala,
  });
  const deNovo = reaproveitado(muda, comId('c1', { fala: '  ' }));
  assertEquals([deNovo.clipe, deNovo.com_fala], [c.clipe, c.comFala]);
  assertEquals(passoSeguinte(deNovo), 'legendar');
});

Deno.test('reaproveitado: a narração da mesma fala só volta se cabe na duração nova (o motor não narra de novo)', () => {
  const c = caminhos('j', 'c1');
  // a cena que falhou porque a fala (5,6 s) não cabia nos 5 s
  const falhou = comId('c1', {
    estado: 'falhou', erro: 'A fala tem 5,6 s e a cena tem 5 s. Aumente a duração ou encurte a fala.',
    fala: 'Oi, tudo bem?', narracao: c.narracao, fala_s: 5.6,
  });
  const mesmaDuracao = reaproveitado(falhou, comId('c1', { fala: 'Oi, tudo bem?' }));
  assertEquals([mesmaDuracao.narracao, mesmaDuracao.fala_s], [undefined, undefined]);
  assertEquals(passoSeguinte(mesmaDuracao), 'narrar');
  // aumentou a duração: a narração paga cabe e volta
  const maior = reaproveitado(falhou, comId('c1', { fala: 'Oi, tudo bem?', seg: 6 }));
  assertEquals([maior.narracao, maior.fala_s], [c.narracao, 5.6]);
  // a pronta encurtada para menos que a fala medida: narra de novo, não corta
  const pronta = comId('c1', { estado: 'pronta', fala: 'Oi, tudo bem?', narracao: c.narracao, fala_s: 4.4, seg: 5 });
  assertEquals(reaproveitado(pronta, comId('c1', { fala: 'Oi, tudo bem?', seg: 4 })).narracao, undefined);
  // sem a medida, não reaproveita (não dá para conferir)
  const semMedida = comId('c1', { ...falhou, fala_s: undefined });
  assertEquals(reaproveitado(semMedida, comId('c1', { fala: 'Oi, tudo bem?', seg: 8 })).narracao, undefined);
});

Deno.test('falaMedida: a medida da cena refeita com a mesma fala vai à conferência da duração', () => {
  const c = caminhos('j', 'c1');
  const atual = comId('c1', { estado: 'pronta', fala: 'Oi, tudo bem?', narracao: c.narracao, fala_s: 5.6 });
  assertEquals(falaMedida(atual, { fala: '  Oi, tudo bem? ' }), 5.6);
  assertEquals(falaMedida(atual, { fala: 'Tchau.' }), undefined);
  assertEquals(falaMedida(atual, { fala: '' }), undefined);
  assertEquals(falaMedida({ ...atual, narracao: undefined }, { fala: 'Oi, tudo bem?' }), undefined);
  assertEquals(falaMedida(undefined, { fala: 'Oi, tudo bem?' }), undefined);
  // a conferência com a medida trava o que a estimativa deixaria passar
  const pedido = { ...CORPO, fala: 'Oi, tudo bem?', seg: 5 } as PedidoDeCena;
  assertEquals(impedimento(pedido, MODELO, { formato: '9:16', numero: 1 }), null);
  const trava = impedimento(pedido, MODELO, { formato: '9:16', numero: 1, fala_s: falaMedida(atual, pedido) });
  assertEquals(trava?.codigo, 'fala_maior_que_a_cena');
  assertEquals(trava?.conserto?.muda, { seg: 6 });
});

// ── fatia 3: mexer nas cenas ─────────────────────────────────────────────────

const AGORA = '2026-11-16T14:00:00.000Z';
const prontaCom = (id: string, extra: Partial<CenaDaLinha> = {}) => {
  const c = caminhos('j', id);
  return comId(id, { estado: 'pronta', pronta: c.pronta, ultimo_quadro: c.ultimoQuadro, ...extra });
};
const emDia = (l: LinhaDoTempo, de: string[]) => ({ ...l, final: { path: 'director/j/linha/final-1.mp4', de, em: 'e' } });

Deno.test('decidirOrdem: permutação exata da ordem atual', () => {
  const l = linhaCom(prontaCom('c1'), prontaCom('c2'), prontaCom('c3'));
  assertEquals(decidirOrdem(l, ['c3', 'c1', 'c2']), ['c3', 'c1', 'c2']);
  for (const ruim of [['c1', 'c2'], ['c1', 'c1', 'c2'], ['c1', 'c2', 'c9'], 'c1,c2,c3', null]) {
    assertEquals((decidirOrdem(l, ruim) as { status: number }).status, 400, JSON.stringify(ruim));
  }
});

Deno.test('ordenar: vídeo pronto vai a videos para juntar; com cena gerando, o motor junta depois', () => {
  const l = emDia(linhaCom(prontaCom('c1'), prontaCom('c2')), ['c1', 'c2']);
  const m = planoDaOrdem(l, 'done', ['c2', 'c1'], AGORA) as { linha: LinhaDoTempo; status: string };
  assertEquals([m.status, m.linha.ordem], ['videos', ['c2', 'c1']]);
  const comGerando = linhaCom(prontaCom('c1'), prontaCom('c2'), gerandoC2Com('c3'));
  const m2 = planoDaOrdem(comGerando, 'videos', ['c2', 'c1', 'c3'], AGORA) as { status: string; cancelar: string[] };
  assertEquals([m2.status, m2.cancelar], ['videos', []]); // reordenar com cena gerando é permitido
});

Deno.test('apagar: sai da ordem, vai para apagadas com a posição; a única pronta deixa o vídeo sem arquivo', () => {
  const l = emDia(linhaCom(prontaCom('c1'), prontaCom('c2')), ['c1', 'c2']);
  const m = planoDoApagar(l, 'done', 'c1', AGORA) as MudancaTipo;
  assertEquals(m.linha.ordem, ['c2']);
  assertEquals(m.linha.apagadas, ['c1']);
  assertEquals(m.linha.apagadas_em?.c1, { posicao: 0, em: AGORA });
  assertEquals(m.final, { path: caminhos('j', 'c2').pronta, de: ['c2'], em: AGORA }); // uma pronta: o arquivo é ela
  assertEquals(m.status, 'done');
  const so = planoDoApagar({ ...linhaCom(prontaCom('c1')), final: { path: caminhos('j', 'c1').pronta, de: ['c1'], em: 'e' } }, 'done', 'c1', AGORA) as MudancaTipo;
  assertEquals([so.final, so.status, so.linha.ordem], [null, 'done', []]);
  assertEquals((planoDoApagar(l, 'done', 'c9', AGORA) as { status: number }).status, 404);
});

Deno.test('apagar a cena que está gerando: cancela antes; a sendo refeita volta à versão em uso antes de sair', () => {
  const l = linhaCom(prontaCom('c1'), gerandoC2Com('c2'));
  const m = planoDoApagar(l, 'videos', 'c2', AGORA) as MudancaTipo;
  assertEquals(m.cancelar, ['p2']);
  assertEquals(m.linha.cenas.c2.estado, 'cancelada');
  const refazendo = linhaCom(comId('c1', { estado: 'gerando', em_uso: prontaCom('c1'), pendente: { passo: 'clipe', id: 'p7', desde: 'x' } }));
  const m2 = planoDoApagar(refazendo, 'videos', 'c1', AGORA) as MudancaTipo;
  assertEquals([m2.cancelar, m2.linha.cenas.c1.estado, m2.linha.cenas.c1.erro], [['p7'], 'pronta', null]);
});

Deno.test('restaurar: volta onde estava (ou na posição dada, limitada), dentro dos limites', () => {
  const l = emDia(linhaCom(prontaCom('c1'), prontaCom('c2'), prontaCom('c3')), ['c1', 'c2', 'c3']);
  const apagado = (planoDoApagar(l, 'done', 'c2', AGORA) as MudancaTipo).linha;
  const volta = planoDoRestaurar(apagado, 'videos', 'c2', undefined, AGORA) as MudancaTipo;
  assertEquals(volta.linha.ordem, ['c1', 'c2', 'c3']);
  assertEquals([volta.linha.apagadas, volta.linha.apagadas_em], [[], {}]);
  assertEquals((planoDoRestaurar(apagado, 'videos', 'c2', 99, AGORA) as MudancaTipo).linha.ordem, ['c1', 'c3', 'c2']);
  assertEquals((planoDoRestaurar(apagado, 'videos', 'c2', -3, AGORA) as MudancaTipo).linha.ordem, ['c2', 'c1', 'c3']);
  assertEquals((planoDoRestaurar(l, 'done', 'c1', undefined, AGORA) as { status: number }).status, 404);
  // cheio: não volta
  const dez = linhaCom(...Array.from({ length: 10 }, (_, i) => prontaCom(`c${i + 1}`, { seg: 3 })));
  const cheio = { ...dez, cenas: { ...dez.cenas, c11: prontaCom('c11') }, apagadas: ['c11'] };
  assertEquals((planoDoRestaurar(cheio, 'done', 'c11', undefined, AGORA) as { code: string }).code, 'limite_da_linha');
});

Deno.test('refazer cena pronta: tentativa nova em pasta própria; a de agora fica em uso; a sendo refeita mantém a mesma em uso', () => {
  const atual = prontaCom('c2', { tentativa: 2, tentativas: 2, versoes: [prontaCom('c2', { pedido: 'A primeira' })] });
  const nova = cenaNaTentativaNova(atual, comId('c2', { pedido: 'A nova', pedida_em: AGORA }));
  assertEquals([nova.tentativa, nova.tentativas, nova.estado, nova.pedido], [3, 3, 'fila', 'A nova']);
  assertEquals(nova.em_uso?.pronta, atual.pronta);
  assertEquals(nova.versoes?.length, 1); // a de agora só vai para versoes quando a nova ficar pronta
  assertEquals(nova.clipe, undefined); // nunca reaproveita a pronta: gera de novo
  const deNovo = cenaNaTentativaNova({ ...nova, estado: 'gerando' }, comId('c2', { pedido: 'Outra' }));
  assertEquals([deNovo.tentativa, deNovo.em_uso?.pronta, deNovo.versoes?.length], [4, atual.pronta, 1]);
});

Deno.test('cancelar a nova de uma cena refeita: a de antes continua no vídeo, pronta, com o aviso', () => {
  const refazendo = comId('c1', { estado: 'gerando', em_uso: prontaCom('c1'), pendente: { passo: 'clipe', id: 'p7', desde: 'x' } });
  const l = emDia(linhaCom(refazendo), ['c1']);
  const d = depoisDeCancelar(l, refazendo, 'videos', true);
  assertEquals([d.linha.cenas.c1.estado, d.linha.cenas.c1.erro, d.status], ['pronta', REFEITA_CANCELADA, 'done']);
});

Deno.test('voltar a uma versão: troca pela guardada (pronta), a de agora vai para versoes, e o arquivo fica velho', () => {
  const v1 = prontaCom('c1', { pedido: 'A primeira', pronta: 'director/j/linha/c1/pronta.mp4' });
  const atual = prontaCom('c1', { pedido: 'A segunda', tentativa: 2, tentativas: 2, pronta: 'director/j/linha/c1/t2/pronta.mp4', versoes: [v1] });
  const l = emDia(linhaCom(atual, prontaCom('c2')), ['c1', 'c2']);
  const m = planoDaVersao(l, 'done', 'c1', 0, AGORA) as MudancaTipo;
  assertEquals(m.linha.cenas.c1.pedido, 'A primeira');
  assertEquals(m.linha.cenas.c1.versoes?.map((v) => v.pedido), ['A segunda']);
  assertEquals(m.linha.final?.de, []); // o arquivo do vídeo ficou velho
  assertEquals(m.status, 'videos'); // o motor junta de novo
  assertEquals((planoDaVersao(l, 'done', 'c1', 5, AGORA) as { status: number }).status, 404);
  const falha = prontaCom('c1', { versoes: [comId('c1', { estado: 'falhou' })] });
  assertEquals((planoDaVersao(linhaCom(falha), 'done', 'c1', 0, AGORA) as { status: number }).status, 409);
  // uma cena só: o arquivo do vídeo passa a ser a versão escolhida
  const so = planoDaVersao({ ...linhaCom(atual), final: { path: atual.pronta!, de: ['c1'], em: 'e' } }, 'done', 'c1', 0, AGORA) as MudancaTipo;
  assertEquals(so.final?.path, v1.pronta);
});

Deno.test('aposMudarCenas: parado com prontas a juntar revive cancelando as presas; parado sem nada a juntar fica parado', () => {
  const l = linhaCom(prontaCom('c1'), prontaCom('c2'), gerandoC2Com('c3'));
  const m = aposMudarCenas(l, 'canceled', AGORA);
  assertEquals([m.status, m.cancelar, m.linha.cenas.c3.estado], ['videos', ['p2'], 'cancelada']);
  const presa = emDia(linhaCom(prontaCom('c1'), prontaCom('c2'), gerandoC2Com('c3')), ['c1', 'c2']);
  assertEquals(aposMudarCenas(presa, 'canceled', AGORA).status, 'canceled');
});

type MudancaTipo = { linha: LinhaDoTempo; status: string; final?: { path: string; de: string[]; em: string } | null; cancelar: string[] };
function gerandoC2Com(id: string) {
  return comId(id, { estado: 'gerando', pendente: { passo: 'clipe', id: 'p2', desde: 'x', rp_id: 'p2' } as CenaDaLinha['pendente'] });
}

// ── fatia 2b: continuar um vídeo pronto do fluxo de hoje ─────────────────────

const ORIGEM_ID = '22222222-3333-4444-5555-666666666666';
function origem(extra: Partial<JobDeOrigem> = {}): JobDeOrigem {
  return {
    id: ORIGEM_ID, status: 'done', created_by: 'u1', plan: { concept: 'Bike elétrica no centro' },
    brief: { objetivo: 'Vender' },
    config: { brand_voice_id: '11111111-2222-3333-4444-555555555555', captions: true, captions_style: 'pop', resolution: '1080p' },
    artifacts: { final: `director/${ORIGEM_ID}/final.mp4`, videos: [{ shot: 1, path: 'a', dur_s: 4.2 }, { shot: 2, path: 'b', dur_s: 6 }] },
    ...extra,
  };
}

Deno.test('planoDoContinuar: vídeo novo com a origem em config e a cena 1 original, bloqueada, esperando o preparo', () => {
  const p = planoDoContinuar(origem(), AGORA) as { brief: Record<string, unknown>; config: Record<string, unknown>; linha: LinhaDoTempo };
  assertEquals(p.config.origem, { job_id: ORIGEM_ID, path: `director/${ORIGEM_ID}/final.mp4`, codigo: 'V-2222' });
  assertEquals([p.config.mode, p.config.formato, p.config.resolucao], ['linha', '9:16', '1080p']);
  assertEquals([p.config.brand_voice_id, p.config.captions, p.config.captions_style], ['11111111-2222-3333-4444-555555555555', true, 'pop']);
  const c1 = p.linha.cenas.c1;
  assertEquals([c1.tipo, c1.bloqueada, c1.estado, c1.pendente?.passo, c1.custo_usd, c1.seg, c1.pedido],
    ['original', true, 'finalizando', 'adotar', 0, 10.2, 'Bike elétrica no centro']);
  assertEquals(p.linha.ordem, ['c1']);
  assertEquals(p.brief.title, 'Bike elétrica no centro');
});

Deno.test('planoDoContinuar: a versão que a pessoa vê (a editada em dia); recusas', () => {
  const editada = origem({
    artifacts: {
      final: `director/${ORIGEM_ID}/final.mp4`,
      edited: { edit_id: 'e1', path: `director/${ORIGEM_ID}/editado.mp4`, source_final: `director/${ORIGEM_ID}/final.mp4` },
      videos: [{ dur_s: 8 }],
    },
  });
  assertEquals(((planoDoContinuar(editada, AGORA) as { config: Record<string, unknown> }).config.origem as { path: string }).path,
    `director/${ORIGEM_ID}/editado.mp4`);
  assertEquals((planoDoContinuar(origem({ status: 'videos' }), AGORA) as { status: number }).status, 409);
  assertEquals((planoDoContinuar(origem({ artifacts: {} }), AGORA) as { status: number }).status, 409);
  assertEquals((planoDoContinuar(origem({ config: { mode: 'linha' } }), AGORA) as { status: number }).status, 409);
  assertEquals((planoDoContinuar(origem({ config: { excluido_em: 'x' } }), AGORA) as { status: number }).status, 404);
  const longo = origem({ artifacts: { final: 'f', videos: [{ dur_s: 95 }] } });
  assertEquals((planoDoContinuar(longo, AGORA) as { code: string }).code, 'limite_da_linha');
});

Deno.test('duracaoDaOrigem, formatoDaOrigem e tituloDaOrigem: onde cada tipo de vídeo guarda', () => {
  assertEquals(duracaoDaOrigem(origem({ config: { mode: 'avatar_video' }, artifacts: { avatar: { duration_s: 31.5 } } })), 31.5);
  assertEquals(duracaoDaOrigem(origem({ config: { mode: 'video_agent' }, artifacts: { agent: { duration_s: 42 } } })), 42);
  assertEquals(duracaoDaOrigem(origem({ config: { mode: 'remake', remake: { duration_s: 18 } }, artifacts: {} })), 18);
  assertEquals(duracaoDaOrigem(origem({ artifacts: {} })), null); // o passo adotar mede
  assertEquals(formatoDaOrigem(origem()), '9:16');
  assertEquals(formatoDaOrigem(origem({ config: { mode: 'avatar_video', avatar_video: { aspect_ratio: '16:9' } } })), '16:9');
  assertEquals(formatoDaOrigem(origem({ config: { mode: 'video_agent', video_agent: { orientation: 'landscape' } } })), '16:9');
  assertEquals(formatoDaOrigem(origem({ config: { mode: 'avatar_video', avatar_video: { aspect_ratio: '1:1' } } })), '9:16');
  assertEquals(tituloDaOrigem(origem({ plan: null })), 'Vender');
  assertEquals(tituloDaOrigem(origem({ plan: null, brief: {}, artifacts: { agent: { titulo: 'Agente' } } })), 'Agente');
  assertEquals(tituloDaOrigem(origem({ plan: null, brief: {} })), 'Vídeo sem título');
});

Deno.test('cena original: não refaz nem troca de versão; "Tentar de novo" volta o preparo que falhou', () => {
  const original = comId('c1', { tipo: 'original', bloqueada: true, estado: 'pronta', pronta: 'p' });
  assertEquals((decidirRefazer('done', original) as { message: string }).message, MSG_ORIGINAL_BLOQUEADA);
  assertEquals((planoDaVersao(linhaCom(original), 'done', 'c1', 0, AGORA) as { message: string }).message, MSG_ORIGINAL_BLOQUEADA);
  const falhou = linhaCom(comId('c1', { tipo: 'original', bloqueada: true, estado: 'falhou', erro: 'x' }));
  const m = planoDeTentarOriginal(falhou, 'failed', 'c1', AGORA) as MudancaTipo;
  assertEquals([m.status, m.linha.cenas.c1.estado, m.linha.cenas.c1.pendente?.passo, m.linha.cenas.c1.erro], ['videos', 'finalizando', 'adotar', null]);
  assertEquals((planoDeTentarOriginal(linhaCom(original), 'done', 'c1', AGORA) as { status: number }).status, 409);
  // mover e apagar a original pode
  const comNova = linhaCom(original, prontaCom('c2'));
  assertEquals((planoDaOrdem(comNova, 'done', ['c2', 'c1'], AGORA) as MudancaTipo).linha.ordem, ['c2', 'c1']);
  assertEquals((planoDoApagar(comNova, 'done', 'c1', AGORA) as MudancaTipo).linha.ordem, ['c2']);
});

Deno.test('cena apagada não se refaz (nem o "Tentar de novo" da original): 404, sem voltar ao vídeo', () => {
  const comApagada = planoDoApagar(linhaCom(prontaCom('c1'), comId('c2', { estado: 'falhou', erro: 'x' })), 'done', 'c2', AGORA) as MudancaTipo;
  const r = planoDoRefazer(comApagada.linha, 'done', 'c2', CORPO as PedidoDeCena, MODELO, AGORA) as { status: number };
  assertEquals(r.status, 404);
  const original = comId('c1', { tipo: 'original', bloqueada: true, estado: 'falhou', erro: 'x' });
  const semOriginal = planoDoApagar(linhaCom(original, prontaCom('c2')), 'done', 'c1', AGORA) as MudancaTipo;
  assertEquals((planoDeTentarOriginal(semOriginal.linha, 'done', 'c1', AGORA) as { status: number }).status, 404);
});

Deno.test('fatia 3b: continuar uma origem horizontal cria vídeo horizontal', () => {
  const horizontal = origem({ config: { mode: 'video_agent', video_agent: { orientation: 'landscape' } }, artifacts: { final: 'f', agent: { duration_s: 20 } } });
  const p = planoDoContinuar(horizontal, AGORA) as { config: Record<string, unknown> };
  assertEquals(p.config.formato, '16:9');
});

// ── revisão das fatias: duração lida do arquivo, barras, tentar de novo ──────

Deno.test('origem sem duração guardada: usa a lida do começo do arquivo; sem ela, recusa; passou do limite, recusa', () => {
  const semDuracao = origem({ artifacts: { final: 'director/x/final.mp4' } });
  const lida = planoDoContinuar(semDuracao, AGORA, { duracao: 20.04, largura: 1080, altura: 1920 }) as { linha: LinhaDoTempo };
  assertEquals(lida.linha.cenas.c1.seg, 20);
  assertEquals(planoDoContinuar(semDuracao, AGORA, null), { status: 422, code: 'sem_duracao', message: MSG_SEM_DURACAO });
  assertEquals((planoDoContinuar(semDuracao, AGORA, { duracao: 95, largura: null, altura: null }) as { code: string }).code, 'limite_da_linha');
});

Deno.test('barras: avatar 1:1 ou 4:5 no vertical, e o vídeo enviado (remake) pelo tamanho lido do arquivo', () => {
  const avatar = (ar: string) => origem({ config: { mode: 'avatar_video', avatar_video: { aspect_ratio: ar } }, artifacts: { final: 'f', avatar: { duration_s: 10 } } });
  const barras = (o: JobDeOrigem, m?: { duracao: number; largura: number; altura: number }) =>
    ((planoDoContinuar(o, AGORA, m ?? null) as unknown as { config: { origem: { barras?: boolean } } }).config.origem.barras ?? false);
  assertEquals(barras(avatar('1:1')), true);
  assertEquals(barras(avatar('4:5')), true);
  assertEquals(barras(avatar('9:16')), false);
  assertEquals(barras(avatar('16:9')), false);
  assertEquals(barras(origem()), false); // vídeo de cenas já é vertical
  const remake = origem({ config: { mode: 'remake', remake: { duration_s: 12 } }, artifacts: { final: 'f' } });
  // deitado em 16:9: vídeo novo horizontal, sem barras; 4:3 deitado: horizontal com barras; em pé: vertical
  assertEquals((planoDoContinuar(remake, AGORA, { duracao: 12, largura: 1920, altura: 1080 }) as { config: Record<string, unknown> }).config.formato, '16:9');
  assertEquals(barras(remake, { duracao: 12, largura: 1920, altura: 1080 }), false);
  assertEquals(barras(remake, { duracao: 12, largura: 1440, altura: 1080 }), true);
  assertEquals((planoDoContinuar(remake, AGORA, { duracao: 12, largura: 1080, altura: 1920 }) as { config: Record<string, unknown> }).config.formato, '9:16');
  assertEquals(proporcaoDaOrigem(remake, null), null); // sem leitura, não promete barras
  assertEquals(ganhaBarras(null, '9:16'), false);
});

Deno.test('original cancelado durante o preparo também aceita "Tentar de novo"', () => {
  const cancelado = linhaCom(comId('c1', { tipo: 'original', bloqueada: true, estado: 'cancelada' }));
  const m = planoDeTentarOriginal(cancelado, 'canceled', 'c1', AGORA) as MudancaTipo;
  assertEquals([m.status, m.linha.cenas.c1.estado, m.linha.cenas.c1.pendente?.passo], ['videos', 'finalizando', 'adotar']);
});

// ── "Mudar um detalhe" (linha_corrigir e linha_correcao_opcoes) ─────────────

const V2V = [
  entrada({
    model_id: 'runwayml/aleph-2', capability: 'scene_v2v', label: 'Runway Aleph 2', is_primary: true,
    cost: { unit: 'per_second', usd: 0.336 }, limits: { duration_min: 2, duration_max: 30, max_bytes: 16777216 },
  }),
  entrada({
    model_id: 'kwaivgi/kling-v4.0', capability: 'scene_v2v', label: 'Kling 4.0',
    cost: { unit: 'per_second', usd: 0.141, by_resolution: { '720p': 0.094, '1080p': 0.141 } },
    limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'] },
  }),
  entrada({
    model_id: 'wan-video/wan-2.7-videoedit', capability: 'scene_v2v', label: 'Wan 2.7 Edit',
    limits: { duration_min: 2, duration_max: 10 },
  }),
  entrada({ model_id: 'outro/de-cena', label: 'De cena' }), // scene_i2v: não edita
];
const NOTAS = {
  'runwayml/aleph-2': 'Melhorar um vídeo meu: estilo, cena e personagem preservando fala e movimento. Vídeo de 2 a 30 s e menor que 16 MB.',
  'kwaivgi/kling-v4.0': 'Vídeo de 3 a 30 s, até 300 MB. Mantém a duração.',
};

/** Pronta com os três arquivos (clipe cru, com a fala, pronta) e a narração. */
const prontaInteira = (id: string, extra: Partial<CenaDaLinha> = {}) => {
  const c = caminhos('j', id);
  return prontaCom(id, {
    clipe: c.clipe, com_fala: c.comFala, narracao: c.narracao, fala: 'Adeus, almofadas.', fala_s: 1.8, envio: {
      prompt: 'Um gato na cozinha', negativo: null, parametros: {}, avisos: [],
    }, ...extra,
  });
};
const PEDIDO = { texto: 'Deixe o gato mais realista, com pelo de verdade; o resto igual', model_id: 'kwaivgi/kling-v4.0', nome: 'Kling 4.0' };

Deno.test('lerPedidoDeCorrecao: texto e modelo, cada um com a sua frase', () => {
  assertEquals(lerPedidoDeCorrecao({ texto: '  Deixe o gato mais realista  ', model_id: 'runwayml/aleph-2' }), {
    texto: 'Deixe o gato mais realista', model_id: 'runwayml/aleph-2',
  });
  assertEquals(lerPedidoDeCorrecao({ texto: ' . ', model_id: 'runwayml/aleph-2' }), 'Escreva o que mudar nesta cena.');
  assertEquals(lerPedidoDeCorrecao({ model_id: 'runwayml/aleph-2' }), 'Escreva o que mudar nesta cena.');
  assertEquals(
    lerPedidoDeCorrecao({ texto: 'a'.repeat(MAX_CORRECAO + 1), model_id: 'runwayml/aleph-2' }),
    'O pedido passou de 1.000 caracteres. Encurte o texto.',
  );
  assertEquals((lerPedidoDeCorrecao({ texto: 'a'.repeat(MAX_CORRECAO), model_id: 'runwayml/aleph-2' }) as { texto: string }).texto.length, 1000);
  for (const ruim of [undefined, '', 'aleph', 'a b/c', 3]) {
    assertEquals(lerPedidoDeCorrecao({ texto: 'Deixe o gato mais realista', model_id: ruim }), 'Escolha o modelo da mudança.');
  }
});

Deno.test('clipeParaCorrigir: o clipe cru do modelo de cena, nunca o com a fala nem o pronto (legenda queimada)', () => {
  const c = prontaInteira('c1');
  assertEquals(clipeParaCorrigir(c), caminhos('j', 'c1').clipe);
  assertEquals(clipeParaCorrigir(prontaCom('c1')), null); // sem clipe guardado: não corrige
});

Deno.test('decidirCorrecao: só cena pronta com clipe; o original, a que já está sendo refeita e a publicação recusam', () => {
  assertEquals(decidirCorrecao('done', prontaInteira('c1')), null);
  assertEquals(decidirCorrecao('videos', prontaInteira('c1')), null); // outra cena andando: entra na fila
  assertEquals((decidirCorrecao('done', undefined) as { status: number }).status, 404);
  assertEquals((decidirCorrecao('publishing', prontaInteira('c1')) as { status: number }).status, 409);
  const original = prontaInteira('c1', { tipo: 'original', bloqueada: true });
  assertEquals((decidirCorrecao('done', original) as { message: string }).message, MSG_ORIGINAL_SEM_CORRECAO);
  const refazendo = comId('c1', { estado: 'gerando', em_uso: prontaInteira('c1') });
  assertEquals((decidirCorrecao('videos', refazendo) as { message: string }).message, 'Só dá para mudar um detalhe de uma cena pronta.');
  assertEquals((decidirCorrecao('done', comId('c1', { estado: 'falhou' })) as { status: number }).status, 409);
  assertEquals(
    (decidirCorrecao('done', prontaCom('c1')) as { message: string }).message,
    'O clipe desta cena não foi guardado. Use "Gerar de novo".',
  );
});

Deno.test('planoDaCorrecao: tentativa nova em pasta própria, a de agora em uso, a narração junto, e o motor corrige', () => {
  const atual = prontaInteira('c2', { tentativa: 2, tentativas: 2, versoes: [prontaInteira('c2', { pedido: 'A primeira' })] });
  const l = emDia(linhaCom(prontaInteira('c1'), atual), ['c1', 'c2']);
  const p = planoDaCorrecao(l, 'done', 'c2', PEDIDO, 0.47, AGORA) as { linha: LinhaDoTempo; status: string; cancelar: string[] };
  const nova = p.linha.cenas.c2;
  assertEquals([p.status, p.cancelar], ['videos', []]);
  assertEquals([nova.tentativa, nova.tentativas, nova.estado, nova.pendente, nova.erro], [3, 3, 'fila', null, null]);
  assertEquals(nova.correcao, { ...PEDIDO, de: atual.clipe! });
  assertEquals([nova.custo_usd, nova.pedida_em], [0.47, AGORA]);
  // a de agora fica no vídeo até a mudada chegar; só vai para versoes quando ela chegar
  assertEquals(nova.em_uso?.pronta, atual.pronta);
  assertEquals(nova.versoes?.length, 1);
  // a narração da de agora vai junto (sem TTS novo); clipe, fala no clipe e pronta saem
  assertEquals([nova.narracao, nova.fala_s, nova.fala, nova.legenda], [atual.narracao, 1.8, atual.fala, atual.legenda]);
  assertEquals([nova.clipe, nova.com_fala, nova.pronta, nova.pronta_em, nova.ultimo_quadro, nova.envio], [
    undefined, undefined, undefined, undefined, undefined, undefined,
  ]);
  // o arquivo do vídeo segue o de antes enquanto isso, e o motor começa pela correção
  assertEquals(p.linha.final?.de, ['c1', 'c2']);
  assertEquals(passoSeguinte(nova), 'corrigir');
  assertEquals(passoSeguinte({ ...nova, clipe: caminhos('j', 'c2', 3).clipe }), 'juntar_fala');
  // as recusas
  assertEquals((planoDaCorrecao(l, 'done', 'c9', PEDIDO, null, AGORA) as { status: number }).status, 404);
  assertEquals((planoDaCorrecao(linhaCom(nova), 'videos', 'c2', PEDIDO, null, AGORA) as { status: number }).status, 409);
});

Deno.test('planoDaCorrecao num vídeo parado: as cenas presas saem (canceladas) e só a mudança anda', () => {
  const l = linhaCom(prontaInteira('c1'), gerandoC2());
  const p = planoDaCorrecao(l, 'canceled', 'c1', PEDIDO, null, AGORA) as { linha: LinhaDoTempo; status: string; cancelar: string[] };
  assertEquals([p.status, p.cancelar, p.linha.cenas.c2.estado, p.linha.cenas.c1.estado], ['videos', ['p2'], 'cancelada', 'fila']);
});

Deno.test('cancelar a mudança: a cena de antes continua no vídeo, pronta, com o aviso da mudança', () => {
  const l = emDia(linhaCom(prontaInteira('c1')), ['c1']);
  const mudando = (planoDaCorrecao(l, 'done', 'c1', PEDIDO, 0.47, AGORA) as { linha: LinhaDoTempo }).linha.cenas.c1;
  const andando = { ...mudando, estado: 'gerando' as const, pendente: { passo: 'corrigir' as const, id: 'e1', desde: AGORA } };
  assertEquals(idDaPredicao(andando), 'e1');
  const d = depoisDeCancelar(linhaCom(andando), andando, 'videos', true);
  const c1 = d.linha.cenas.c1;
  assertEquals([c1.estado, c1.erro, c1.correcao, c1.pronta, d.status], ['pronta', MUDANCA_CANCELADA, undefined, caminhos('j', 'c1').pronta, 'done']);
});

Deno.test('opcoesDaCorrecao: os três modelos de edição, primário primeiro, custo nesta cena, motivo de quem não serve', () => {
  const cena5 = prontaInteira('c1');
  const op = opcoesDaCorrecao(V2V, cena5, { conectado: true, bytes: 4 * 1024 * 1024, recusa: null, notas: NOTAS });
  assertEquals(op.map((o) => o.model_id), ['runwayml/aleph-2', 'kwaivgi/kling-v4.0', 'wan-video/wan-2.7-videoedit']);
  assertEquals(op.map((o) => o.usd), [1.68, 0.47, 0.5]);
  assert(op.every((o) => o.disponivel && !o.motivo));
  assertEquals(op.map((o) => o.preserva), ['Estilo, cena e personagem preservando fala e movimento.', 'Mantém a duração.', null]);
  assertEquals(op[0].nome, 'Runway Aleph 2');
  // cena longa: o Wan não aceita; clipe grande: o Aleph não aceita; os dois com a frase
  const longa = opcoesDaCorrecao(V2V, { ...cena5, seg: 12 }, { conectado: true, bytes: 20 * 1024 * 1024, recusa: null });
  assertEquals(longa.map((o) => o.disponivel), [false, true, false]);
  assertEquals(longa[0].motivo, 'Esta cena tem 20 MB e o Runway Aleph 2 aceita até 16 MB.');
  assertEquals(longa[2].motivo, 'A cena tem 12 s; o Wan 2.7 Edit aceita até 10 s.');
  // cena curta: o Kling 4.0 (de 3 a 30 s) diz o mínimo, não o máximo
  const curta = opcoesDaCorrecao(V2V, { ...cena5, seg: 2 }, { conectado: true, bytes: null, recusa: null });
  assertEquals(curta.map((o) => o.disponivel), [true, false, true]);
  assertEquals(curta[1].motivo, 'A cena tem 2 s; o Kling 4.0 aceita a partir de 3 s.');
  // sem a conta do Replicate, ou a cena que não aceita: todos indisponíveis com o motivo
  const semConta = opcoesDaCorrecao(V2V, cena5, { conectado: false, bytes: null, recusa: null });
  assert(semConta.every((o) => !o.disponivel && o.motivo === MSG_SEM_REPLICATE));
  const original = opcoesDaCorrecao(V2V, cena5, { conectado: true, bytes: null, recusa: MSG_ORIGINAL_SEM_CORRECAO });
  assert(original.every((o) => !o.disponivel && o.motivo === MSG_ORIGINAL_SEM_CORRECAO));
  // sem preço: sem estimativa, nunca US$ 0
  const semPreco = opcoesDaCorrecao([{ ...V2V[1], cost: { unit: 'per_second', usd: 0 } }], cena5, { conectado: true, bytes: null, recusa: null });
  assertEquals(semPreco[0].usd, null);
});

Deno.test('fraseDoQuePreserva: a frase com "mantém" ou "preserv", sem o rótulo do fluxo; sem ela, null', () => {
  assertEquals(fraseDoQuePreserva('Barato, para vídeos de até 10 s. Mantém o áudio.'), 'Mantém o áudio.');
  assertEquals(fraseDoQuePreserva(NOTAS['runwayml/aleph-2']), 'Estilo, cena e personagem preservando fala e movimento.');
  assertEquals(fraseDoQuePreserva('Vídeo de 3 a 30 s.'), null);
  assertEquals(fraseDoQuePreserva(null), null);
});

Deno.test('reviver o vídeo parado: a cena pronta sendo mudada volta à versão de antes, não sai do vídeo', async () => {
  const { aoReviver, MUDANCA_PAROU } = await import('../../functions/video-remake/linha.ts');
  const pronta = { id: 'c1', estado: 'pronta', pronta: 'a.mp4', clipe: 'a-cru.mp4', seg: 5, versoes: [], em_uso: null } as never;
  const mudando = {
    id: 'c1', estado: 'gerando', clipe: null, pronta: null, seg: 5, versoes: [],
    em_uso: pronta, correcao: { texto: 'gato realista', model_id: 'x', nome: 'X', de: 'a-cru.mp4' },
    pendente: { passo: 'corrigir', id: 'rp1', rp_id: 'rp1', desde: '2026-11-17T00:00:00Z' },
  } as never;
  const linha = { v: 1, ordem: ['c1'], cenas: { c1: mudando } } as never;
  const r = aoReviver(linha);
  const c = (r.linha as { cenas: Record<string, { estado: string; pronta: string | null; erro: string | null }> }).cenas.c1;
  assertEquals(c.estado, 'pronta');
  assertEquals(c.pronta, 'a.mp4');
  assertEquals(c.erro, MUDANCA_PAROU);
  assertEquals(r.cancelar, ['rp1']);
});

// ── a referência de estilo do vídeo ──────────────────────────────────────────

/** A referência como a tela manda (o painel da leitura do link). */
const REF_DA_TELA = {
  url: 'https://www.instagram.com/reel/ABC123/',
  plataforma: 'instagram',
  autor: '@perfil',
  estilo: {
    versao: 1, duracao_s: 15, ritmo: 'cortes_secos_rapidos', planos: [
      { inicio_s: 0, fim_s: 3, enquadramento: 'plano_fechado', camera: 'na_mao', luz: 'natural_de_lado' },
      { inicio_s: 3, fim_s: 7, enquadramento: 'plano_medio', camera: 'avanca', luz: 'natural_suave' },
      { inicio_s: 7, fim_s: 11, enquadramento: 'detalhe', camera: 'parada', luz: 'estudio' },
    ],
  },
  leitura: { por: 'Treg · TikHub', usd: 0.02, modelo: 'gemini-3.8-flash', lido_em: '2026-11-17T10:00:00.000Z' },
};
const ESTILO = normalizarEstilo(REF_DA_TELA.estilo).estilo!;
const REF: ReferenciaDoVideo = { ...(REF_DA_TELA as Omit<ReferenciaDoVideo, 'estilo'>), estilo: ESTILO };

const lida = (v: unknown) => {
  const r = lerReferencia(v);
  if ('erro' in r) throw new Error(r.erro);
  return r;
};
const erroDe = (v: unknown) => {
  const r = lerReferencia(v);
  return 'erro' in r ? r.erro : null;
};

Deno.test('lerReferencia: monta de novo só os campos do contrato e passa o estilo pela lista fechada', () => {
  assertEquals(lida(REF_DA_TELA), { referencia: REF, fora: [] });
  // campo desconhecido some (na raiz, no plano e na leitura); valor fora da lista vira null e vai para `fora`
  const suja = {
    ...REF_DA_TELA,
    segredo: 'x',
    autor: '  @perfil  ',
    estilo: { ...REF_DA_TELA.estilo, planos: [{ ...REF_DA_TELA.estilo.planos[0], camera: 'voa', rosto: 'Fulano' }] },
    leitura: { ...REF_DA_TELA.leitura, extra: 1, lido_em: '2026-11-17T07:00:00-03:00' },
  };
  const r = lida(suja);
  assertEquals(Object.keys(r.referencia!).sort(), ['autor', 'estilo', 'leitura', 'plataforma', 'url']);
  assertEquals(Object.keys(r.referencia!.leitura).sort(), ['lido_em', 'modelo', 'por', 'usd']);
  assertEquals(r.referencia!.autor, '@perfil');
  assertEquals(r.referencia!.leitura.lido_em, '2026-11-17T10:00:00.000Z');
  assertEquals(r.referencia!.estilo.planos, [
    { inicio_s: 0, fim_s: 3, enquadramento: 'plano_fechado', camera: null, luz: 'natural_de_lado' },
  ]);
  assertEquals(r.fora, ['plano 1, câmera: voa']);
  // autor vazio e leitura sem custo (arquivo enviado, sem link)
  const arquivo = lida({ ...REF_DA_TELA, url: null, plataforma: 'arquivo', autor: '', leitura: { ...REF_DA_TELA.leitura, por: null, usd: 0 } });
  assertEquals([arquivo.referencia!.url, arquivo.referencia!.autor, arquivo.referencia!.leitura.por], [null, null, null]);
  // sem referência
  assertEquals(lida(null), { referencia: null, fora: [] });
  assertEquals(lida(undefined), { referencia: null, fora: [] });
});

Deno.test('lerReferencia: recusa com frase o que não fecha (formato, link, autor, leitura, estilo sem plano)', () => {
  for (const lixo of ['texto', 42, true, [REF_DA_TELA]]) assertEquals(erroDe(lixo), MSG_REFERENCIA_INVALIDA);
  assertEquals(erroDe({ ...REF_DA_TELA, plataforma: 'facebook' }), MSG_REFERENCIA_INVALIDA);
  for (const url of ['javascript:alert(1)', 'ftp://x.com/v.mp4', 'não é link', 42, `https://x.com/${'a'.repeat(MAX_LINK)}`]) {
    assertEquals(erroDe({ ...REF_DA_TELA, url }), MSG_LINK_INVALIDO, String(url).slice(0, 30));
  }
  // só o arquivo enviado vem sem link
  assertEquals(erroDe({ ...REF_DA_TELA, url: null }), MSG_LINK_INVALIDO);
  assertEquals(erroDe({ ...REF_DA_TELA, autor: 'a'.repeat(MAX_AUTOR + 1) }), MSG_REFERENCIA_INVALIDA);
  assertEquals(erroDe({ ...REF_DA_TELA, autor: 7 }), MSG_REFERENCIA_INVALIDA);
  assertEquals(erroDe({ ...REF_DA_TELA, autor: 'a'.repeat(MAX_AUTOR) }), null);
  const { leitura: _l, ...semLeitura } = REF_DA_TELA;
  assertEquals(erroDe(semLeitura), MSG_REFERENCIA_INVALIDA);
  for (const leitura of [
    { ...REF_DA_TELA.leitura, usd: -1 }, { ...REF_DA_TELA.leitura, usd: '0.02' }, { ...REF_DA_TELA.leitura, usd: 1e9 },
    { ...REF_DA_TELA.leitura, modelo: '' }, { ...REF_DA_TELA.leitura, lido_em: 'ontem' }, { ...REF_DA_TELA.leitura, por: 5 },
  ]) assertEquals(erroDe({ ...REF_DA_TELA, leitura }), MSG_REFERENCIA_INVALIDA, JSON.stringify(leitura));
  // o estilo que não traz plano aproveitável
  for (const estilo of [null, 'x', { planos: [] }, { planos: [{ inicio_s: 0, fim_s: 3, enquadramento: 'x', camera: null, luz: null }] }]) {
    assertEquals(erroDe({ ...REF_DA_TELA, estilo }), MSG_REFERENCIA_SEM_PLANO, JSON.stringify(estilo));
  }
});

Deno.test('estiloDoVideo: o estilo de config.referencia pela lista fechada; sem referência ou sem plano, null', () => {
  assertEquals(estiloDoVideo({ referencia: REF }), ESTILO);
  for (const config of [null, undefined, {}, { referencia: null }, { referencia: 'x' }, { referencia: { estilo: { planos: [] } } }]) {
    assertEquals(estiloDoVideo(config as Record<string, unknown> | null), null);
  }
});

Deno.test('planoDaReferencia: a primeira escolha que é um plano do estilo, senão o padrão pela posição; sem estilo, nada', () => {
  assertEquals(planoDaReferencia(ESTILO, 1), 0);
  assertEquals(planoDaReferencia(ESTILO, 2), 1);
  assertEquals(planoDaReferencia(ESTILO, 4), 0); // volta ao começo
  assertEquals(planoDaReferencia(ESTILO, 1, 2), 2);
  assertEquals(planoDaReferencia(ESTILO, 2, undefined, 2), 2); // o herdado
  assertEquals(planoDaReferencia(ESTILO, 2, 0, 2), 0); // o pedido vale mais que o herdado
  for (const fora of [3, -1, 1.5, '1', null, NaN]) assertEquals(planoDaReferencia(ESTILO, 2, fora), 1, String(fora));
  assertEquals(planoDaReferencia(null, 1, 0), undefined);
});

Deno.test('lerPedidoDeCena: plano_da_referencia inteiro passa; o resto não recusa (vale o padrão)', () => {
  assertEquals((lerPedidoDeCena({ ...CORPO, plano_da_referencia: 2 }) as PedidoDeCena).plano_da_referencia, 2);
  for (const plano of ['2', 1.5, -1, null]) {
    const p = lerPedidoDeCena({ ...CORPO, plano_da_referencia: plano });
    assert(typeof p !== 'string');
    assertFalse('plano_da_referencia' in p, String(plano));
  }
  // sem o campo: o pedido de sempre, igual
  assertEquals(lerPedidoDeCena(CORPO), { ...CORPO, inicio_path: null } as PedidoDeCena);
});

Deno.test('acrescentar com referência: a cena guarda o plano pedido, ou o padrão pela posição; sem referência, nenhum', () => {
  const linha = linhaCom(cena({ estado: 'pronta' }));
  const c2 = (p: Partial<PedidoDeCena>, estilo = ESTILO) => {
    const r = planoDoAcrescentar(linha, 'done', { ...(CORPO as PedidoDeCena), ...p }, MODELO, AGORA, estilo);
    assert(!('message' in r));
    return r.linha.cenas.c2;
  };
  assertEquals(c2({}).plano_da_referencia, 1); // posição 2
  assertEquals(c2({ plano_da_referencia: 2 }).plano_da_referencia, 2);
  assertEquals(c2({ plano_da_referencia: 3 }).plano_da_referencia, 1); // não é plano do estilo: o padrão
  assertFalse('plano_da_referencia' in c2({ plano_da_referencia: 2 }, null as never));
  // sem o estilo (o parâmetro de sempre), a cena de sempre
  const sem = planoDoAcrescentar(linha, 'done', CORPO as PedidoDeCena, MODELO, AGORA);
  assert(!('message' in sem));
  assertFalse('plano_da_referencia' in sem.linha.cenas.c2);
});

Deno.test('refazer com referência: herda o plano da cena; o pedido muda; plano que não é mais do estilo volta ao padrão', () => {
  const falhou = (plano?: number) =>
    linhaCom(comId('c1', { estado: 'pronta' }), comId('c2', { estado: 'falhou', ...(plano != null ? { plano_da_referencia: plano } : {}) }));
  const refeita = (l: LinhaDoTempo, p: Partial<PedidoDeCena> = {}, estilo: typeof ESTILO | null = ESTILO) => {
    const r = planoDoRefazer(l, 'done', 'c2', { ...(CORPO as PedidoDeCena), ...p }, MODELO, AGORA, estilo);
    assert(!('message' in r));
    return r.linha.cenas.c2;
  };
  assertEquals(refeita(falhou(2)).plano_da_referencia, 2);
  assertEquals(refeita(falhou(2), { plano_da_referencia: 0 }).plano_da_referencia, 0);
  assertEquals(refeita(falhou(7)).plano_da_referencia, 1); // posição 2
  assertEquals(refeita(falhou()).plano_da_referencia, 1); // pedida antes da referência
  assertFalse('plano_da_referencia' in refeita(falhou(2), {}, null)); // a referência saiu
  // a pronta refeita: a nova herda, a de agora fica em uso com o plano dela
  const pronta = linhaCom(comId('c1', { estado: 'pronta' }), comId('c2', { estado: 'pronta', pronta: 'b.mp4', plano_da_referencia: 2 }));
  const nova = refeita(pronta);
  assertEquals([nova.plano_da_referencia, nova.em_uso?.plano_da_referencia], [2, 2]);
});

Deno.test('reaproveitado: outro plano da referência muda a imagem (gera de novo); o mesmo reaproveita o clipe', () => {
  const atual = cena({ estado: 'falhou', clipe: 'c.mp4', plano_da_referencia: 1 });
  assertEquals(reaproveitado(atual, comPlanoDaReferencia(cena(), 1)).clipe, 'c.mp4');
  assertFalse('clipe' in reaproveitado(atual, comPlanoDaReferencia(cena(), 2)));
  assertFalse('clipe' in reaproveitado(atual, comPlanoDaReferencia(cena(), undefined)));
});

Deno.test('planoDoVideoNovo (linha_criar): a referência vai no config e a cena 1 guarda o plano; sem ela, como sempre', () => {
  const ctx = { formato: '9:16' as const, voz: null, legenda: { captions: true }, referencia: REF };
  const com = planoDoVideoNovo(CORPO as PedidoDeCena, MODELO, ctx, AGORA);
  assertEquals(com.config.referencia, REF);
  assertEquals(com.linha.cenas.c1.plano_da_referencia, 0);
  const escolhido = planoDoVideoNovo({ ...(CORPO as PedidoDeCena), plano_da_referencia: 2 }, MODELO, ctx, AGORA);
  assertEquals(escolhido.linha.cenas.c1.plano_da_referencia, 2);
  const sem = planoDoVideoNovo(CORPO as PedidoDeCena, MODELO, { ...ctx, referencia: null }, AGORA);
  assertEquals(sem.config, { mode: 'linha', formato: '9:16', resolucao: '720p', voz: null, brand_voice_id: null, captions: true });
  assertEquals(sem.linha, linhaCom(cenaDoPedido(CORPO as PedidoDeCena, MODELO, 'c1', AGORA)));
});

// banco de mentira das ações (carregar, has_role, gravar com guarda)
const DONO = '33333333-4444-5555-6666-777777777777';
const OUTRO = '44444444-5555-6666-7777-888888888888';
const ADMIN = '55555555-6666-7777-8888-999999999999';
const VIDEO = '66666666-7777-8888-9999-aaaaaaaaaaaa';

class BancoDasAcoes {
  row: Record<string, unknown>;
  gravacoes = 0;
  /** roda uma vez entre a leitura e a gravação (o motor escrevendo no meio) */
  noMeio?: () => void;
  private n = 0;
  constructor(config: Record<string, unknown>) {
    this.row = {
      id: VIDEO, status: 'done', created_by: DONO, updated_at: this.carimbo(),
      config: { mode: 'linha', formato: '9:16', resolucao: '720p', captions: true, ...config },
      artifacts: { linha: linhaCom(cena({ estado: 'pronta', plano_da_referencia: 1 })), outra: 'fica' },
    };
  }
  carimbo() {
    return `2026-11-17T12:00:00.${String(++this.n).padStart(3, '0')}Z`;
  }
  rpc(nome: string, args: { _user_id: string }) {
    return Promise.resolve({ data: nome === 'has_role' && args._user_id === ADMIN, error: null });
  }
  from(_t: string) {
    return {
      select: (_c: string) => ({
        eq: (_col: string, id: string) => ({
          maybeSingle: () => Promise.resolve({ data: id === this.row.id ? structuredClone(this.row) : null, error: null }),
        }),
      }),
      update: (valores: Record<string, unknown>) => ({
        eq: (_c: string, id: string) => ({
          eq: (_c2: string, carimbo: string) => ({
            select: (_c3: string) => {
              const meio = this.noMeio;
              this.noMeio = undefined;
              if (meio) { meio(); this.row.updated_at = this.carimbo(); }
              if (id !== this.row.id || carimbo !== this.row.updated_at) return Promise.resolve({ data: [], error: null });
              Object.assign(this.row, structuredClone(valores));
              this.row.updated_at = this.carimbo();
              this.gravacoes++;
              return Promise.resolve({ data: [{ id }], error: null });
            },
          }),
        }),
      }),
    };
  }
  get config() {
    return this.row.config as Record<string, unknown>;
  }
}

/** O banco de mentira com o token do Replicate no cofre (o padrão não tem). */
class BancoComReplicate extends BancoDasAcoes {
  override rpc(nome: string, args: { _user_id: string }) {
    if (nome === 'get_vault_secret') return Promise.resolve({ data: 'r8_teste' as unknown as boolean, error: null });
    return super.rpc(nome, args);
  }
}

/** O Replicate de mentira: cada POST de cancelar responde com este status. */
async function comReplicate<T>(status: number, fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response(JSON.stringify({ detail: 'x' }), { status }))) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test('linha_cancelar: sem parar a geração no Replicate, a cena não é dada como cancelada e a frase diz o que fazer', async () => {
  const gerando = cena({
    estado: 'gerando', pendente: { passo: 'clipe', id: 'p1', desde: 'd', rp_id: 'p1' } as CenaDaLinha['pendente'],
  });
  const cancelar = async (banco: BancoDasAcoes) => {
    banco.row.status = 'videos';
    banco.row.artifacts = { linha: linhaCom(gerando) };
    const antes = structuredClone(banco.row);
    const r = await handleLinha(banco as never, { id: DONO }, { action: 'linha_cancelar', job_id: VIDEO, cena_id: 'c1' });
    const json = await r.json();
    assertEquals(banco.gravacoes, 0);
    assertEquals(banco.row, antes);
    return { status: r.status, code: json.error.code, message: json.error.message, details: json.error.details };
  };
  // sem o token no cofre: tentar de novo não resolve, a tela leva a conectar
  const semConta = await cancelar(new BancoDasAcoes({}));
  assertEquals([semConta.status, semConta.code, semConta.message], [412, 'not_connected', MSG_CANCELAR_SEM_REPLICATE]);
  assertEquals(semConta.details, { integration: 'replicate' });
  // chave recusada (401): o mesmo
  const recusada = await comReplicate(401, () => cancelar(new BancoComReplicate({})));
  assertEquals([recusada.status, recusada.code], [412, 'not_connected']);
  // queda passageira (5xx): 503, tentar de novo
  const caiu = await comReplicate(500, () => cancelar(new BancoComReplicate({})));
  assertEquals([caiu.status, caiu.code, caiu.message], [503, 'unavailable', MSG_CANCELAR_NAO_PAROU]);
  // a cena na fila (sem nada no provedor) sai sem tocar no Replicate
  const naFila = new BancoDasAcoes({});
  naFila.row.status = 'videos';
  naFila.row.artifacts = { linha: linhaCom(cena({ estado: 'fila' })) };
  const ok = await handleLinha(naFila as never, { id: DONO }, { action: 'linha_cancelar', job_id: VIDEO, cena_id: 'c1' });
  assertEquals(ok.status, 200);
  assertEquals(linhaDe(naFila.row.artifacts as Record<string, unknown>)?.cenas.c1.estado, 'cancelada');
});

async function referencia(banco: BancoDasAcoes, usuario: string, corpo: Record<string, unknown>) {
  const r = await handleLinha(banco as never, { id: usuario }, { action: 'linha_referencia', job_id: VIDEO, ...corpo });
  return { status: r.status, json: await r.json() };
}

Deno.test('linha_referencia: o dono grava a referência conferida no config, sem mexer em cena nenhuma', async () => {
  const banco = new BancoDasAcoes({});
  const artifacts = structuredClone(banco.row.artifacts);
  const suja = { ...REF_DA_TELA, estilo: { ...REF_DA_TELA.estilo, ritmo: 'frenetico' }, segredo: 'x' };
  const r = await referencia(banco, DONO, { referencia: suja });
  assertEquals(r.status, 200);
  const gravada = { ...REF, estilo: { ...ESTILO, ritmo: null } };
  assertEquals(r.json, { ok: true, referencia: gravada, fora: ['ritmo: frenetico'] });
  assertEquals(banco.config.referencia, gravada);
  assertEquals([banco.config.mode, banco.config.captions], ['linha', true]); // o resto do config fica
  assertEquals(banco.row.artifacts, artifacts); // nenhuma cena muda
  assertEquals(banco.row.status, 'done'); // nem o status: vale para as próximas cenas
  // não trava depois da primeira cena: troca de novo, e null tira
  assertEquals((await referencia(banco, DONO, { referencia: { ...REF_DA_TELA, autor: '@outro' } })).status, 200);
  assertEquals((banco.config.referencia as ReferenciaDoVideo).autor, '@outro');
  const tirou = await referencia(banco, DONO, { referencia: null });
  assertEquals([tirou.status, tirou.json], [200, { ok: true, referencia: null, fora: [] }]);
  assertEquals(banco.config.referencia, null);
  assertEquals(estiloDoVideo(banco.config), null);
  assertEquals(banco.row.artifacts, artifacts);
});

Deno.test('linha_referencia: só o dono ou um admin; lixo e vídeo que não existe recusam sem gravar', async () => {
  const banco = new BancoDasAcoes({ referencia: REF });
  const outro = await referencia(banco, OUTRO, { referencia: null });
  assertEquals([outro.status, outro.json.error.code], [403, 'forbidden']);
  assertEquals(banco.config.referencia, REF);
  assertEquals((await referencia(banco, ADMIN, { referencia: null })).status, 200);
  assertEquals(banco.config.referencia, null);
  const gravacoes = banco.gravacoes;
  for (const corpo of [{}, { referencia: 'lixo' }, { referencia: { ...REF_DA_TELA, url: 'javascript:x' } }]) {
    const r = await referencia(banco, DONO, corpo);
    assertEquals([r.status, r.json.error.code], [400, 'invalid_input'], JSON.stringify(corpo));
  }
  for (const job_id of ['nao-e-uuid', '77777777-8888-9999-aaaa-bbbbbbbbbbbb']) {
    assertEquals((await referencia(banco, DONO, { job_id, referencia: null })).status, 404);
  }
  // vídeo excluído e vídeo que não é de cenas também não
  banco.row.config = { ...banco.config, excluido_em: AGORA };
  assertEquals((await referencia(banco, DONO, { referencia: null })).status, 404);
  banco.row.config = { mode: 'remake' };
  assertEquals((await referencia(banco, DONO, { referencia: null })).status, 404);
  assertEquals(banco.gravacoes, gravacoes);
});

Deno.test('linha_referencia: o motor escrevendo no meio não perde nada (relê e grava de novo)', async () => {
  const banco = new BancoDasAcoes({});
  banco.noMeio = () => {
    banco.row.artifacts = { ...(banco.row.artifacts as Record<string, unknown>), retomado_em: AGORA };
  };
  const r = await referencia(banco, DONO, { referencia: REF_DA_TELA });
  assertEquals(r.status, 200);
  assertEquals(banco.config.referencia, REF);
  assertEquals((banco.row.artifacts as Record<string, unknown>).retomado_em, AGORA);
});

// ── a prévia do estilo na cena (linha_previa_estilo) ─────────────────────────

/** Texto da pessoa sem palavra de câmera, luz, enquadramento ou corte. */
const XICARA = 'Uma xícara de café sobre a mesa de madeira';
/** A linha do catálogo do Kling 4.0, com os limites de duração (como o motor monta a ficha). */
const KLING_DO_CATALOGO = { model_id: 'kwaivgi/kling-v4.0', limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'] } };

const CENA_DA_PREVIA = {
  pedido: XICARA, modelo_id: KLING_DO_CATALOGO.model_id, inicio: 'texto', formato: '9:16', pessoas: false, fala: '',
};
const lerPrevia = (v: unknown) => {
  const c = lerCenaDaPrevia(v);
  if (typeof c === 'string') throw new Error(c);
  return c;
};

Deno.test('lerCenaDaPrevia: confere o corpo como o pedido de cena; plano e ordem fora do lugar valem o padrão', () => {
  assertEquals(lerPrevia(CENA_DA_PREVIA), { ...CENA_DA_PREVIA, ordem: 1 } as never);
  assertEquals(lerPrevia({ ...CENA_DA_PREVIA, plano: 2, ordem: 3 }).plano, 2);
  assertEquals(lerPrevia({ ...CENA_DA_PREVIA, plano: 2, ordem: 3 }).ordem, 3);
  for (const plano of ['2', 1.5, -1, null]) assertFalse('plano' in lerPrevia({ ...CENA_DA_PREVIA, plano }), String(plano));
  for (const ordem of [0, -2, 1.5, '2', null]) assertEquals(lerPrevia({ ...CENA_DA_PREVIA, ordem }).ordem, 1, String(ordem));
  assertEquals(lerPrevia({ ...CENA_DA_PREVIA, fala: null }).fala, '');
  for (const lixo of [
    null, 'x', [CENA_DA_PREVIA], { ...CENA_DA_PREVIA, modelo_id: 'a b' }, { ...CENA_DA_PREVIA, pedido: 7 },
    { ...CENA_DA_PREVIA, pedido: 'a'.repeat(6001) }, { ...CENA_DA_PREVIA, inicio: 'video' }, { ...CENA_DA_PREVIA, formato: '1:1' },
    { ...CENA_DA_PREVIA, fala: 3 }, { ...CENA_DA_PREVIA, fala: 'a'.repeat(601) }, { ...CENA_DA_PREVIA, pessoas: 'sim' },
  ]) assertEquals(typeof lerCenaDaPrevia(lixo), 'string', JSON.stringify(lixo)?.slice(0, 60));
});

Deno.test('previaDoEstilo: bate com o que o motor grava (estiloDaCena + envioDaCena) em toda ficha, começo, gente e plano', () => {
  const pedidos = [XICARA, 'Close da xícara, câmera parada, luz da janela', '', 'Uma mulher anda pela praia. '.repeat(30).trim()];
  let comparadas = 0;
  let comTrecho = 0;
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    const entry = ficha.ids.includes(KLING_DO_CATALOGO.model_id) ? KLING_DO_CATALOGO : { model_id: ficha.ids[0] ?? 'fabricante/sem-ficha', limits: {} };
    // a ficha como o motor monta: com os limites de duração do catálogo
    const doMotor = fichaDe(entry.model_id, entry.limits);
    for (const formato of ['9:16', '16:9'] as const) {
      for (const inicio of ['texto', 'imagem', 'anterior'] as const) {
        for (const { pessoas, fala } of [{ pessoas: false, fala: '' }, { pessoas: true, fala: '' }, { pessoas: true, fala: 'Oi, tudo bem?' }]) {
          for (const pedido of pedidos) {
            for (const [plano, ordem] of [[undefined, 1], [undefined, 2], [2, 1], [7, 2]] as const) {
              const cena = lerPrevia({ pedido, modelo_id: entry.model_id, inicio, formato, pessoas, fala, plano, ordem });
              const previa = previaDoEstilo(cena, ESTILO);
              const estilo = estiloDaCena({ pedido, fala, pessoas, plano_da_referencia: plano }, ESTILO, {
                ficha: doMotor, comImagem: inicio !== 'texto', formato, ordem,
              });
              assert(estilo, 'com referência o motor sempre decide o estilo');
              const envio = envioDaCena({ pedido, fala, pessoas }, entry, 5, inicio !== 'texto', formato, doMotor, estilo);
              const caso = `${entry.model_id} ${formato} ${inicio} ${pessoas}/${Boolean(fala)} plano ${plano} ordem ${ordem} «${pedido.slice(0, 20)}»`;
              assertEquals(previa.fora, envio.estilo?.fora, caso);
              assertEquals(previa.texto, textoComEstilo(pedido, envio.estilo?.trecho ?? ''), caso);
              if (envio.estilo?.trecho) {
                comTrecho++;
                assertStringIncludes(envio.prompt, envio.estilo.trecho, caso);
              }
              comparadas++;
            }
          }
        }
      }
    }
  }
  // a conferência não é vazia: muitas cenas levam trecho
  assert(comparadas > 1000 && comTrecho > comparadas / 4, `${comparadas} / ${comTrecho}`);
});

Deno.test('previaDoEstilo: o texto da pessoa e o trecho do estilo depois; o plano escolhido vale; sem referência, nada', () => {
  const cena = lerPrevia(CENA_DA_PREVIA);
  assertEquals(previaDoEstilo(cena, ESTILO).texto, `${XICARA}. Close-up framing. Handheld camera. Natural side light.`);
  assertEquals(previaDoEstilo({ ...cena, plano: 2 }, ESTILO).texto, `${XICARA}. Extreme close-up. Locked-off static camera. Studio lighting.`);
  // ordem 2 sem plano: o padrão pela posição
  assertEquals(previaDoEstilo({ ...cena, ordem: 2 }, ESTILO).texto, `${XICARA}. Medium shot. Slow push in. Soft natural light.`);
  assertEquals(previaDoEstilo(cena, null), { texto: '', fora: [] });
});

async function previa(banco: BancoDasAcoes | null, usuario: string, corpo: Record<string, unknown>) {
  const r = await handleLinha((banco ?? new BancoDasAcoes({})) as never, { id: usuario }, { action: 'linha_previa_estilo', ...corpo });
  return { status: r.status, json: await r.json() };
}

Deno.test('linha_previa_estilo sem vídeo (primeira cena): a referência do corpo, conferida; sem ela, nada', async () => {
  const r = await previa(null, OUTRO, { referencia: REF_DA_TELA, cena: CENA_DA_PREVIA });
  assertEquals(r.status, 200);
  assertEquals(r.json, previaDoEstilo(lerPrevia(CENA_DA_PREVIA), ESTILO));
  assertEquals(Object.keys(r.json).sort(), ['fora', 'texto']);
  assertEquals((await previa(null, OUTRO, { cena: CENA_DA_PREVIA })).json, { texto: '', fora: [] });
  assertEquals((await previa(null, OUTRO, { referencia: null, cena: CENA_DA_PREVIA })).json, { texto: '', fora: [] });
  for (const corpo of [
    { referencia: 'lixo', cena: CENA_DA_PREVIA }, { referencia: { ...REF_DA_TELA, url: 'javascript:x' }, cena: CENA_DA_PREVIA },
    { referencia: REF_DA_TELA }, { referencia: REF_DA_TELA, cena: { ...CENA_DA_PREVIA, inicio: 'x' } },
  ]) {
    const e = await previa(null, OUTRO, corpo);
    assertEquals([e.status, e.json.error.code], [400, 'invalid_input'], JSON.stringify(corpo).slice(0, 60));
  }
});

Deno.test('linha_previa_estilo com vídeo: a referência e o formato do vídeo (a do corpo não vale); só o dono ou um admin', async () => {
  const banco = new BancoDasAcoes({ referencia: REF, formato: '16:9' });
  const gravacoes = banco.gravacoes;
  const outraRef = { ...REF_DA_TELA, estilo: { ...REF_DA_TELA.estilo, planos: [REF_DA_TELA.estilo.planos[2]] } };
  const r = await previa(banco, DONO, { job_id: VIDEO, referencia: outraRef, cena: CENA_DA_PREVIA });
  assertEquals(r.status, 200);
  assertEquals(r.json, previaDoEstilo(lerPrevia(CENA_DA_PREVIA), ESTILO, '16:9'));
  assertEquals((await previa(banco, ADMIN, { job_id: VIDEO, cena: CENA_DA_PREVIA })).status, 200);
  const outro = await previa(banco, OUTRO, { job_id: VIDEO, cena: CENA_DA_PREVIA });
  assertEquals([outro.status, outro.json.error.code], [403, 'forbidden']);
  for (const job_id of ['nao-e-uuid', '77777777-8888-9999-aaaa-bbbbbbbbbbbb']) {
    assertEquals((await previa(banco, DONO, { job_id, cena: CENA_DA_PREVIA })).status, 404);
  }
  // o vídeo sem referência: nada vai do estilo
  banco.row.config = { ...banco.config, referencia: null };
  assertEquals((await previa(banco, DONO, { job_id: VIDEO, referencia: REF_DA_TELA, cena: CENA_DA_PREVIA })).json, { texto: '', fora: [] });
  banco.row.config = { ...banco.config, excluido_em: AGORA };
  assertEquals((await previa(banco, DONO, { job_id: VIDEO, cena: CENA_DA_PREVIA })).status, 404);
  // só leitura
  assertEquals(banco.gravacoes, gravacoes);
});

Deno.test('reaproveitado com o trecho de estilo: compara o texto que foi ao modelo, não o número do plano', () => {
  const atual = cena({
    estado: 'falhou', clipe: 'c.mp4', plano_da_referencia: 1,
    envio: { prompt: 'p', negativo: null, parametros: {}, avisos: [], estilo: { plano: 1, trecho: 'Slow push in.', fora: [] } },
  } as never);
  // mesmo plano, mesmo trecho: reaproveita (não paga de novo)
  assertEquals(reaproveitado(atual, comPlanoDaReferencia(cena(), 1), 'Slow push in.').clipe, 'c.mp4');
  // mesmo número de plano, referência trocada (trecho diferente): gera de novo, com o estilo novo
  assertFalse('clipe' in reaproveitado(atual, comPlanoDaReferencia(cena(), 1), 'Handheld, fast cuts.'));
  // outro plano com o mesmo trecho: reaproveita
  assertEquals(reaproveitado(atual, comPlanoDaReferencia(cena(), 2), 'Slow push in.').clipe, 'c.mp4');
  // clipe sem estilo e referência posta depois que não entra no texto (trecho vazio): reaproveita
  const semEstilo = cena({ estado: 'falhou', clipe: 'c.mp4' });
  assertEquals(reaproveitado(semEstilo, comPlanoDaReferencia(cena(), 0), '').clipe, 'c.mp4');
});

Deno.test('reaproveitado com gente em cena: pôr ou tirar a fala gera de novo (o motor põe ou tira a boca fechada)', () => {
  const calada = cena({ estado: 'falhou', clipe: 'c.mp4', pessoas: true, fala: '' });
  // a fala entrou: o clipe antigo não tem a linha de boca fechada
  assertFalse('clipe' in reaproveitado(calada, cena({ pessoas: true, fala: 'Bom dia.' }), ''));
  // outra fala, ainda com fala: a imagem é a mesma
  const falando = cena({ estado: 'falhou', clipe: 'c.mp4', pessoas: true, fala: 'Bom dia.' });
  assertEquals(reaproveitado(falando, cena({ pessoas: true, fala: 'Boa tarde.' }), '').clipe, 'c.mp4');
  // sem gente em cena, a fala não muda a imagem
  const semGente = cena({ estado: 'falhou', clipe: 'c.mp4', pessoas: false, fala: '' });
  assertEquals(reaproveitado(semGente, cena({ pessoas: false, fala: 'Bom dia.' }), '').clipe, 'c.mp4');
});

// ── versões do vídeo (20/11/2026) ────────────────────────────────────────────

const F3 = 'director/j/linha/final-3.mp4';
const F4 = 'director/j/linha/final-4.mp4';
const comFinal = (l: LinhaDoTempo, path: string, de: string[]) => {
  const final = { path, de, em: 'e' };
  return comMontagem({ ...l, final }, final);
};

Deno.test('comMontagem: guarda cada arquivo uma vez, com o arquivo de cada cena, até o máximo', () => {
  const l = comFinal(linhaCom(prontaCom('c1'), prontaCom('c2')), F3, ['c1', 'c2']);
  assertEquals(l.montagens, [{ path: F3, de: ['c1', 'c2'], prontas: [caminhos('j', 'c1').pronta, caminhos('j', 'c2').pronta], em: 'e' }]);
  assertEquals(comFinal(l, F3, ['c1', 'c2']).montagens?.length, 1); // o mesmo arquivo não repete
  assertEquals(comMontagem(l, { path: F4, de: [], em: 'e' }).montagens?.length, 1); // arquivo velho (de = []) não entra
  let cheia = l;
  for (let n = 0; n < MAX_MONTAGENS + 5; n++) cheia = comFinal(cheia, `director/j/linha/final-${n + 10}.mp4`, ['c1', 'c2']);
  assertEquals(cheia.montagens?.length, MAX_MONTAGENS);
  assertEquals(cheia.montagens?.at(-1)?.path, `director/j/linha/final-${MAX_MONTAGENS + 14}.mp4`);
});

Deno.test('Desfazer o mover: as cenas voltam a ser as de um arquivo guardado, que volta sem juntar de novo', () => {
  const l = comFinal(linhaCom(prontaCom('c1'), prontaCom('c2'), prontaCom('c3')), F3, ['c1', 'c2', 'c3']);
  const movida = planoDaOrdem(l, 'done', ['c2', 'c1', 'c3'], AGORA) as MudancaTipo;
  assertEquals(movida.status, 'videos'); // ordem nova: junta
  const juntada = comFinal(movida.linha, F4, ['c2', 'c1', 'c3']);
  assertEquals(montagemDasProntas(juntada)?.path, F4);
  const desfeita = planoDaOrdem(juntada, 'done', ['c1', 'c2', 'c3'], AGORA) as MudancaTipo;
  assertEquals([desfeita.status, desfeita.final?.path, desfeita.final?.de], ['done', F3, ['c1', 'c2', 'c3']]);
  // a mesma ordem com outro arquivo numa cena (refeita) não é a mesma montagem
  const refeita = { ...juntada, cenas: { ...juntada.cenas, c1: { ...juntada.cenas.c1, pronta: 'director/j/linha/c1/t2/pronta.mp4' } } };
  assertEquals((planoDaOrdem(refeita, 'done', ['c1', 'c2', 'c3'], AGORA) as MudancaTipo).status, 'videos');
});

Deno.test('usar versão: as cenas voltam à ordem e às versões da montagem; as que não estavam vão para as apagadas', () => {
  const v1 = prontaCom('c2', { pronta: 'director/j/linha/c2/pronta.mp4' });
  const base = comFinal(linhaCom(prontaCom('c1'), v1, prontaCom('c3')), F3, ['c1', 'c2']);
  // depois: c2 refeita, ordem c3·c2·c1, com o arquivo F4
  const c2t2 = prontaCom('c2', { pronta: 'director/j/linha/c2/t2/pronta.mp4', tentativa: 2, tentativas: 2, versoes: [v1] });
  const agora = comFinal({ ...base, ordem: ['c3', 'c2', 'c1'], cenas: { ...base.cenas, c2: c2t2 } }, F4, ['c3', 'c2', 'c1']);
  const r = planoDeUsarVersao(agora, 'done', montagemDoArquivo(agora, F3), AGORA) as { linha: LinhaDoTempo; restaurou: boolean };
  assert(r.restaurou);
  assertEquals(r.linha.ordem, ['c1', 'c2']);
  assertEquals(r.linha.cenas.c2.pronta, 'director/j/linha/c2/pronta.mp4');
  assertEquals(r.linha.cenas.c2.versoes?.map((v) => v.pronta), ['director/j/linha/c2/t2/pronta.mp4']);
  assertEquals(r.linha.apagadas, ['c3']);
  assertEquals(r.linha.apagadas_em?.c3?.posicao, 0);
  assertEquals([r.linha.final?.path, r.linha.final?.de], [F3, ['c1', 'c2']]);
  // e voltar ao F4 traz tudo de novo
  const volta = planoDeUsarVersao(r.linha, 'done', montagemDoArquivo(r.linha, F4), AGORA) as { linha: LinhaDoTempo; restaurou: boolean };
  assertEquals([volta.restaurou, volta.linha.ordem, volta.linha.apagadas], [true, ['c3', 'c2', 'c1'], []]);
  assertEquals(volta.linha.cenas.c2.pronta, 'director/j/linha/c2/t2/pronta.mp4');
});

Deno.test('usar versão sem as cenas guardadas: a linha fica como está; com cena andando, espera', () => {
  const l = comFinal(linhaCom(prontaCom('c1'), prontaCom('c2')), F4, ['c1', 'c2']);
  const antiga = planoDeUsarVersao(l, 'done', montagemDoArquivo(l, F3), AGORA) as { linha: LinhaDoTempo; restaurou: boolean };
  assertEquals([antiga.restaurou, antiga.linha], [false, l]);
  // o arquivo de uma cena que não existe mais nas versões dela: também só troca a versão em uso
  const sumiu = { ...l, montagens: [{ path: F3, de: ['c1'], prontas: ['director/j/linha/c1/t9/pronta.mp4'], em: 'e' }] };
  assertFalse((planoDeUsarVersao(sumiu, 'done', montagemDoArquivo(sumiu, F3), AGORA) as { restaurou: boolean }).restaurou);
  const andando = linhaCom(prontaCom('c1'), gerandoC2Com('c2'));
  assertEquals((planoDeUsarVersao(andando, 'videos', null, AGORA) as { message: string }).message, MSG_VERSAO_ESPERE);
  assertEquals((planoDeUsarVersao(l, 'publishing', null, AGORA) as { status: number }).status, 409);
});

Deno.test('proximoFinal: voltar a uma versão antiga não faz a junção nova gravar por cima de outra versão', () => {
  const l = comFinal(linhaCom(prontaCom('c1'), prontaCom('c2')), F3, ['c1', 'c2']);
  const movida = comFinal({ ...l, ordem: ['c2', 'c1'] }, F4, ['c2', 'c1']);
  const desfeita = planoDaOrdem(movida, 'done', ['c1', 'c2'], AGORA) as MudancaTipo;
  assertEquals(desfeita.final?.path, F3);
  const depois = { ...desfeita.linha, final: desfeita.final };
  assertEquals(proximoFinal(depois), 5); // nunca 4: o final-4 é a versão guardada
  // mesmo cortada a lista, o contador fica
  assertEquals(proximoFinal({ ...depois, montagens: [] }), 5);
  // cena só (o arquivo é a própria cena): conta o maior já usado
  assertEquals(proximoFinal({ ...depois, final: { path: caminhos('j', 'c1').pronta, de: ['c1'], em: 'e' } }), 5);
});

Deno.test('comAsVersoesDe: o arquivo de agora entra na lista com as cenas de antes da mudança', () => {
  const antes = { ...linhaCom(prontaCom('c1'), prontaCom('c2')), final: { path: F3, de: ['c1', 'c2'], em: 'e' } };
  const trocada = { ...antes, cenas: { ...antes.cenas, c1: prontaCom('c1', { pronta: 'director/j/linha/c1/t2/pronta.mp4' }) } };
  const nova = comAsVersoesDe(antes, trocada);
  assertEquals(nova.montagens?.[0].prontas[0], caminhos('j', 'c1').pronta);
  assertEquals(nova.ultimo_final, 3);
  assertEquals(nova.cenas.c1.pronta, 'director/j/linha/c1/t2/pronta.mp4');
});

Deno.test('usar a versão que já é o arquivo: só diz que voltou quando as cenas de agora são as dela', () => {
  const l = comFinal(linhaCom(prontaCom('c1'), prontaCom('c2')), F3, ['c1', 'c2']);
  assert((planoDeUsarVersao(l, 'done', montagemDoArquivo(l, F3), AGORA) as { restaurou: boolean }).restaurou);
  // c3 pronta, a junção falhou: a linha volta de verdade (c3 vai para as apagadas, a junção sai)
  const comC3 = { ...l, ordem: ['c1', 'c2', 'c3'], cenas: { ...l.cenas, c3: prontaCom('c3') }, juncao: { pendente: null, de: ['c1', 'c2', 'c3'], desde: 'x', n: 4, erro: 'falhou' } };
  const r = planoDeUsarVersao(comC3, 'done', montagemDoArquivo(comC3, F3), AGORA) as { linha: LinhaDoTempo; restaurou: boolean };
  assertEquals([r.restaurou, r.linha.ordem, r.linha.apagadas, r.linha.juncao], [true, ['c1', 'c2'], ['c3'], null]);
});

Deno.test('comMontagem: o arquivo velho (de = []) não entra na lista, mas o número dele conta', () => {
  const l = comFinal(linhaCom(prontaCom('c1'), prontaCom('c2')), F3, ['c1', 'c2']);
  const velho = comMontagem(l, { path: 'director/j/linha/final-5.mp4', de: [], em: 'e' });
  assertEquals([velho.montagens?.length, velho.ultimo_final, proximoFinal({ ...velho, final: l.final })], [1, 5, 6]);
});

// ── editar na linha do tempo um vídeo pronto do Diretor ──────────────────────

const CLASSICO_ID = '33333333-4444-5555-6666-777777777777';
const pasta = `director/${CLASSICO_ID}`;
function classico(extra: Partial<JobDoClassico> = {}): JobDoClassico {
  return {
    id: CLASSICO_ID, status: 'done', created_by: 'u1', brief: { smp: 'Bike elétrica' },
    config: { engine: 'higgsfield', model_id: 'cinema_studio_4_0', brand_voice_id: 'v1', captions_style: 'pop', resolution: '720p' },
    plan: {
      concept: 'Bike elétrica no centro',
      shots: [
        { idx: 1, speech: 'Cansado do trânsito?', motion_prompt: 'Homem parado no trânsito.', with_character: true },
        { idx: 2, speech: 'Conheça a bike.', motion_prompt: 'Ele sobe na bike.', with_character: true },
        { idx: 3, speech: 'Chega antes.', motion_prompt: 'Ele chega ao trabalho.', with_character: true },
        { idx: 4, speech: '', motion_prompt: 'Logo da loja na vitrine.', with_character: false },
      ],
    },
    artifacts: {
      final: `${pasta}/final.mp4`,
      bed: `${pasta}/bed.mp3`,
      engine: { engine: 'higgsfield', model_id: 'cinema_studio_4_0', ab_model_id: null },
      keyframes: [{ shot: 1, path: `${pasta}/kf1.png` }, { shot: 2, path: `${pasta}/kf2.png` }, { shot: 4, path: `${pasta}/kf4.png` }],
      tts: [
        { shot: 1, path: `${pasta}/tts/b1.mp3`, dur_s: 2.6, fala_s: 1.9 },
        { shot: 2, path: `${pasta}/tts/b2.mp3`, dur_s: 2.1, fala_s: 1.4 },
        { shot: 3, path: `${pasta}/tts/b3.mp3`, dur_s: 1.8 },
        { shot: 4, path: `${pasta}/tts/b4.mp3`, dur_s: 1, fala_obs: 'cena sem fala' },
      ],
      videos: [
        { shot: 1, path: `${pasta}/v1.mp4`, dur_s: 4 },
        { shot: 2, path: `${pasta}/v2.mp4`, dur_s: 8, members: [2, 3] },
        { shot: 3, path: `${pasta}/v3-solto.mp4`, dur_s: 4 }, // entrada solta de uma cena do grupo: sai
        { shot: 4, path: `${pasta}/v4.mp4`, dur_s: 5 },
      ],
      srv: {
        fase: 'trilha',
        clips: [
          { shot: 1, path: `${pasta}/montagem/cena-1.mp4`, src: `${pasta}/v1.mp4` },
          { shot: 2, path: `${pasta}/montagem/cena-2.mp4`, src: `${pasta}/v2.mp4` },
          { shot: 4, path: `${pasta}/montagem/cena-4.mp4`, src: `${pasta}/v4.mp4` },
        ],
      },
    },
    ...extra,
  };
}
type PlanoDoClassico = { brief: Record<string, unknown>; config: Record<string, unknown>; linha: LinhaDoTempo };
const FAIXAS = new Set([`${pasta}/montagem/fala-2.mp3`]);

Deno.test('planoDaLinhaDoClassico: uma cena por clipe, na ordem, com clipe, faixa, narração, fala e duração de lá', () => {
  const p = planoDaLinhaDoClassico(classico(), AGORA, FAIXAS) as PlanoDoClassico;
  assertEquals(p.linha.ordem, ['c1', 'c2', 'c3']);
  const [c1, c2, c3] = p.linha.ordem.map((id) => p.linha.cenas[id]);
  assertEquals([c1.veio_de, c2.veio_de, c3.veio_de],
    [{ job_id: CLASSICO_ID, cena: 1 }, { job_id: CLASSICO_ID, cena: 2 }, { job_id: CLASSICO_ID, cena: 4 }]);
  assertEquals([c1.clipe, c2.clipe, c3.clipe], [`${pasta}/v1.mp4`, `${pasta}/v2.mp4`, `${pasta}/v4.mp4`]);
  assertEquals([c1.com_fala, c2.com_fala, c3.com_fala],
    [`${pasta}/montagem/cena-1.mp4`, `${pasta}/montagem/cena-2.mp4`, `${pasta}/montagem/cena-4.mp4`]);
  // uma fala: a narração dela; o grupo: a faixa que a montagem gravou; sem fala: nada
  assertEquals([c1.narracao, c2.narracao, c3.narracao], [`${pasta}/tts/b1.mp3`, `${pasta}/montagem/fala-2.mp3`, undefined]);
  assertEquals([c1.fala, c2.fala, c3.fala], ['Cansado do trânsito?', 'Conheça a bike. Chega antes.', '']);
  assertEquals([c1.fala_s, c2.fala_s, c3.fala_s], [1.9, 3.2, undefined]);
  assertEquals([c1.seg, c2.seg, c3.seg], [4, 8, 5]);
  assertEquals([c1.pedido, c2.pedido], ['Homem parado no trânsito.', 'Ele sobe na bike. Ele chega ao trabalho.']);
  assertEquals([c1.inicio, c1.inicio_path, c3.inicio_path], ['imagem', `${pasta}/kf1.png`, `${pasta}/kf4.png`]);
  assertEquals([c1.pessoas, c3.pessoas], [true, false]);
  assertEquals(c1.modelo, { id: 'cinema_studio_4_0', provedor: 'higgsfield' });
  for (const c of [c1, c2, c3]) {
    // nada roda ainda e nada é gerado de novo: o motor vai direto ao acabamento
    assertEquals([c.estado, c.pendente, c.custo_usd, c.legenda, c.tipo, c.bloqueada], ['finalizando', null, 0, true, undefined, undefined]);
    assertEquals(passoSeguinte(c), 'legendar');
  }
  assertEquals(p.config.origem, {
    job_id: CLASSICO_ID, path: `${pasta}/final.mp4`, codigo: 'V-3333', cenas: true, trilha: true,
  });
  assertEquals([p.config.mode, p.config.formato, p.config.resolucao, p.config.captions, p.config.captions_style, p.config.brand_voice_id],
    ['linha', '9:16', '720p', true, 'pop', 'v1']);
  assertEquals(p.brief, { title: 'Bike elétrica no centro', duracao_alvo_s: 17 });
});

Deno.test('planoDaLinhaDoClassico: não muda o original e dá o mesmo plano duas vezes', () => {
  const job = classico();
  const antes = JSON.stringify(job);
  const a = planoDaLinhaDoClassico(job, AGORA, FAIXAS);
  const b = planoDaLinhaDoClassico(job, AGORA, FAIXAS);
  assertEquals(JSON.stringify(job), antes);
  assertEquals(a, b);
});

Deno.test('planoDaLinhaDoClassico: motor do Replicate, legenda desligada e clipe montado de antes de 16/11 (sem src)', () => {
  const job = classico({
    config: { engine: 'replicate', model_id: 'kwaivgi/kling-v4.0', captions: false },
    artifacts: {
      ...classico().artifacts,
      engine: { engine: 'replicate', model_id: 'kwaivgi/kling-v4.0', ab_model_id: null },
      srv: { fase: 'trilha', clips: [
        { shot: 1, path: `${pasta}/montagem/cena-1.mp4` },
        { shot: 2, path: `${pasta}/montagem/cena-2-norm.mp4` },
        { shot: 4, path: `${pasta}/montagem/cena-4.mp4` },
      ] },
    },
  });
  const p = planoDaLinhaDoClassico(job, AGORA, FAIXAS) as PlanoDoClassico;
  assertEquals(p.linha.cenas.c1.modelo, { id: 'kwaivgi/kling-v4.0', provedor: 'replicate' });
  assertEquals([p.linha.cenas.c1.legenda, p.config.captions], [false, false]);
  // o clipe normalizado tem a faixa na mesma pasta, com o número da cena
  assertEquals(p.linha.cenas.c2.narracao, `${pasta}/montagem/fala-2.mp3`);
  assertEquals(faixaDoGrupo(`${pasta}/montagem/e3/cena-5-norm.mp4`), `${pasta}/montagem/e3/fala-5.mp3`);
  assertEquals(faixaDoGrupo(`${pasta}/v1.mp4`), null);
});

Deno.test('planoDaLinhaDoClassico: recusas com a frase e o próximo passo', () => {
  const codigo = (j: JobDoClassico, faixas: ReadonlySet<string> | null = FAIXAS) =>
    (planoDaLinhaDoClassico(j, AGORA, faixas) as { status: number; code: string; message: string });
  // em produção não converte: as cenas ficam editáveis quando o vídeo terminar
  for (const status of ['videos', 'muxing', 'awaiting_audio_approval', 'failed']) {
    const r = codigo(classico({ status }));
    assertEquals([r.status, r.message], [409, MSG_CLASSICO_NAO_PRONTO]);
  }
  assertEquals(codigo(classico({ artifacts: { ...classico().artifacts, final: undefined } })).message, MSG_CLASSICO_NAO_PRONTO);
  assertEquals(codigo(classico({ config: { mode: 'linha' } })).status, 409);
  assertEquals(codigo(classico({ config: { mode: 'avatar_video' } })).message, MSG_CLASSICO_SEM_CENAS);
  assertEquals(codigo(classico({ config: { excluido_em: 'x' } })).status, 404);
  // montado no sandbox (login antigo): sem o clipe de cada cena com a fala
  const semMontagem = { ...classico().artifacts, srv: undefined };
  assertEquals(codigo(classico({ artifacts: semMontagem })).code, 'montagem_antiga');
  // a faixa do grupo não está no armazenamento
  assertEquals(codigo(classico(), new Set()).message, MSG_MONTAGEM_ANTIGA);
  // sem conferir o armazenamento (a recusa barata antes da rede), passa
  assert(!('status' in (planoDaLinhaDoClassico(classico(), AGORA, null) as object)));
  // a cena trocada depois (Corrigir/Refazer do Diretor) sem clipe montado do clipe novo
  const trocada = {
    ...classico().artifacts,
    video_versions: { '1': [{ path: `${pasta}/v1-antes.mp4` }] },
    srv: { fase: 'trilha', clips: [{ shot: 1, path: `${pasta}/montagem/cena-1.mp4` }, ...(classico().artifacts!.srv as { clips: unknown[] }).clips.slice(1)] },
  };
  assertEquals(codigo(classico({ artifacts: trocada })).code, 'montagem_antiga');
  // limites da linha do tempo
  const muitos = Array.from({ length: 11 }, (_, i) => ({ shot: i + 1, path: `${pasta}/v${i + 1}.mp4`, dur_s: 4 }));
  assertEquals(codigo(classico({ artifacts: { ...classico().artifacts, videos: muitos } })).code, 'limite_da_linha');
  const longo = [{ shot: 1, path: `${pasta}/v1.mp4`, dur_s: 50 }, { shot: 2, path: `${pasta}/v2.mp4`, dur_s: 45, members: [2, 3] }];
  assertEquals(codigo(classico({ artifacts: { ...classico().artifacts, videos: longo } })).code, 'limite_da_linha');
  assertEquals(codigo(classico({ artifacts: { ...classico().artifacts, videos: [] } })).message, MSG_CLASSICO_SEM_CENAS);
});

Deno.test('faixasDeGrupoDoClassico e clipesDoClassico: só os clipes de âncora; faixa só do grupo com duas falas', () => {
  assertEquals(clipesDoClassico(classico().artifacts).map((v) => v.shot), [1, 2, 4]);
  assertEquals(faixasDeGrupoDoClassico(classico()), [`${pasta}/montagem/fala-2.mp3`]);
});

Deno.test('planoDeTentarAcabamento: a cena da conversão volta só ao acabamento, sem gerar de novo', () => {
  const p = planoDaLinhaDoClassico(classico(), AGORA, FAIXAS) as PlanoDoClassico;
  const c2 = p.linha.cenas.c2;
  const falhou = comCena(p.linha, { ...c2, estado: 'falhou', erro: 'A cena foi gerada, mas o acabamento falhou.' });
  const m = planoDeTentarAcabamento(falhou, 'done', 'c2', '2026-11-24T10:00:00.000Z') as MudancaTipo;
  const nova = m.linha.cenas.c2;
  assertEquals([m.status, nova.estado, nova.erro, nova.pendente, nova.pedida_em],
    ['videos', 'finalizando', null, null, '2026-11-24T10:00:00.000Z']);
  assertEquals([nova.clipe, nova.com_fala, nova.narracao], [c2.clipe, c2.com_fala, c2.narracao]);
  assertEquals(passoSeguinte(nova), 'legendar');
  const cancelada = comCena(p.linha, { ...c2, estado: 'cancelada' });
  assertEquals((planoDeTentarAcabamento(cancelada, 'canceled', 'c2', AGORA) as MudancaTipo).linha.cenas.c2.estado, 'finalizando');
  // andando com o vídeo andando: nada a tentar
  assertEquals((planoDeTentarAcabamento(p.linha, 'videos', 'c2', AGORA) as { status: number }).status, 409);
  // "andando" num vídeo parado (o vigia marcou falha): tenta, cancelando a predição que ficou
  const presa = comCena(p.linha, { ...c2, pendente: { passo: 'legenda', id: 'p9', desde: 'x' } });
  const destravada = planoDeTentarAcabamento(presa, 'failed', 'c2', AGORA) as MudancaTipo;
  assertEquals([destravada.status, destravada.linha.cenas.c2.estado, destravada.linha.cenas.c2.pendente], ['videos', 'finalizando', null]);
  assert(destravada.cancelar.includes('p9'));
  // já refeita (tentativa 2) ou mudada: o caminho de sempre (formulário), não este
  const refeita = comCena(p.linha, { ...c2, estado: 'falhou', tentativa: 2 });
  assertEquals((planoDeTentarAcabamento(refeita, 'done', 'c2', AGORA) as { status: number }).status, 404);
  assertFalse(veioDoClassico({ ...c2, correcao: { texto: 'x', model_id: 'm', de: 'y' } }));
  // cena que não veio da conversão
  assertEquals((planoDeTentarAcabamento(linhaCom(comId('c1', { estado: 'falhou' })), 'done', 'c1', AGORA) as { status: number }).status, 404);
});
