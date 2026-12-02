// Testes puros das fichas de vídeo: cobertura do catálogo do seed e parâmetros.
//   bunx deno test --allow-read supabase/tests/_shared/fichas-de-video_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import {
  exemploDe, faixaIdealDe, faixaPorPlanos, FICHA_GENERICA, FICHAS, fichaDe, GENERICA_CENA_COM_IMAGEM,
  GENERICA_CENA_SEM_IMAGEM, GENERICA_EDICAO, GENERICA_VIDEO_INTEIRO, PENDENTE_BOCA, todasAsLinhasFixas,
} from '../../functions/_shared/fichas-de-video.ts';
import { CAMPOS_DO_MOTOR, planoDeCena, promptDaCena } from '../../functions/_shared/prompt-de-cena.ts';

const SEED = new URL('../../seed-instancia.sql', import.meta.url);

/** Todo model_id de cena imagem → vídeo citado no seed (ativo ou não). */
function cenasDoSeed(): string[] {
  const sql = Deno.readTextFileSync(SEED);
  const ids = new Set<string>();
  for (const m of sql.matchAll(/\(\s*'scene_i2v'\s*,\s*'([^']+)'/g)) ids.add(m[1]);
  return [...ids].sort();
}

Deno.test('o seed tem as cenas que o lote 1 conhece', () => {
  const ids = cenasDoSeed();
  for (const id of ['kwaivgi/kling-v4.0', 'alibaba/wan-3', 'google/veo-3.1', 'bytedance/seedance-2.0', 'luma/ray-3.2']) {
    assert(ids.includes(id), id);
  }
});

Deno.test('todo modelo de cena do seed tem ficha ou cai na genérica, e monta o prompt sem lançar', () => {
  const plano = (idx: number) =>
    planoDeCena({ idx, speech: 'Uma fala de teste da narração.', motion_prompt: 'She turns to the window, slow push in.' }, 4);
  for (const id of cenasDoSeed()) {
    const ficha = fichaDe(id);
    assert(ficha === FICHA_GENERICA || ficha.ids.includes(id), id);
    const ctx = { dur_s: 8, comImagemInicial: true, referencias: 0, elenco: 'a woman', look: 'Soft daylight.', calado: true, modelo: id };
    const um = promptDaCena(ficha, [plano(1)], ctx);
    const dois = promptDaCena(ficha, [plano(1), plano(2)], ctx);
    assert(um.prompt.length > 0 && um.prompt.length <= ficha.max_chars, id);
    assert(dois.prompt.length > 0 && dois.prompt.length <= ficha.max_chars, id);
    assertEquals(um.modelo, id);
  }
});

Deno.test('genérica: modelos fora do catálogo das fichas (aposentados) não quebram', () => {
  for (const id of ['bytedance/seedance-1-lite', 'kwaivgi/kling-v2.5-turbo-pro', 'minimax/hailuo-2.3']) {
    assertEquals(fichaDe(id), FICHA_GENERICA, id);
  }
  assertEquals(fichaDe(null).cortes.sintaxe, 'nenhuma');
  assertEquals(fichaDe('fornecedor/desconhecido').cortes.sintaxe, 'nenhuma');
});

Deno.test('parâmetros de ficha nunca usam campo que o motor preenche', () => {
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const chave of Object.keys(f.parametros)) {
      assert(!CAMPOS_DO_MOTOR.has(chave), `${f.nome}: ${chave}`);
    }
  }
});

Deno.test('parâmetros de ficha: só os conferidos (acrescentar um exige mudar este teste)', () => {
  // hoje nenhum: o Wan 3 sem reescrita automática não se provou na medição de 16/11/2026
  const esperados: Record<string, Record<string, unknown>> = {};
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    if (!Object.keys(f.parametros).length) continue;
    assertEquals(f.parametros, esperados[f.nome], f.nome);
  }
  assertFalse('enable_prompt_expansion' in fichaDe('alibaba/wan-3').parametros);
  assertEquals(
    [...FICHAS, FICHA_GENERICA].filter((f) => Object.keys(f.parametros).length).map((f) => f.nome),
    Object.keys(esperados),
  );
});

Deno.test('medições de 16/11/2026 registradas nas fichas', () => {
  const wan = fichaDe('alibaba/wan-3');
  assertFalse(wan.evitar.some((e) => /reescrita/i.test(e)), wan.evitar.join(' | '));
  assert(wan.pendente.some((p) => p.startsWith('Reescrita automática (enable_prompt_expansion): medida em 16/11/2026')));
  assert(wan.pendente.includes('Medido em 16/11/2026: a saída do Replicate vem com faixa de som.'));
  assert(wan.pendente.includes('Qual variante o Replicate roda (wan3.0-video ou -prime).'));
  assertFalse(wan.pendente.some((p) => p.includes('Se desligar a reescrita')));
  const kling = fichaDe('kwaivgi/kling-v4.0');
  assertEquals(kling.pendente.slice(0, 5), [
    PENDENTE_BOCA,
    'Medido em 16/11/2026: @image_1 é o quadro inicial mesmo com reference_images; citar as fotos com @image_N puxou a câmera para o enquadramento da foto (uma amostra): seguem sem citação.',
    'Medido em 16/11/2026: a saída do Replicate vem com faixa de som (não há parâmetro para desligar); com as linhas de áudio de antes o som saiu mais baixo. O som do clipe é descartado na montagem, e desde 17/11/2026 a ficha não fala de voz, ambiente nem música.',
    'Em 5 s, "No cuts" e "No subtitles" não mudaram a imagem em relação ao prompt de antes (que também não cortou nem legendou): o efeito aparece, se aparecer, em cenas mais longas; não medido.',
    'Desde 17/11/2026 o plano único é "One continuous shot. No cuts." (sem duração nem proporção, que vão como parâmetro) e o fim é "No dialogue. No subtitles.": não medido se a imagem muda.',
  ]);
  // o adaptador enxuto (17/11/2026): sem duração, proporção nem som no plano único e no fim
  assertEquals(kling.cortes.plano_unico, 'One continuous shot. No cuts.');
  assertEquals(kling.linhas_fixas, ['No dialogue. No subtitles.']);
  assertFalse(/ambient sound|voice-over|background music|Audio:/i.test(JSON.stringify(kling.molde)), JSON.stringify(kling.molde));
  assertFalse(/uninterrupted|\{N\}/.test(`${kling.como_escrever} ${JSON.stringify(kling.molde)}`));
  assert(kling.pendente.includes(
    'Medido em 16/11/2026: 3 planos em 12 s numa geração cortaram em 4,0 s e 8,2 s (pedido: 4 s e 8 s), com personagem e cenário iguais nos três. 4 planos e 15 s ainda não medidos.',
  ));
  assert(kling.pendente.some((p) => p.startsWith('Precisão dos tempos com decimal')));
  assertFalse(kling.pendente.some((p) => p.startsWith('Teto confiável de planos')));
  assertFalse(kling.pendente.some((p) => p.includes('espera a medição')));
});

Deno.test('dicas curtas e ids únicos', () => {
  const vistos = new Set<string>();
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const [contexto, texto] of Object.entries(f.dicas)) {
      assert(typeof texto === 'string' && texto.trim().length > 0, `${f.nome} · ${contexto}`);
      assert(texto.length <= 160, `${f.nome} · ${contexto}: ${texto.length}`);
    }
    if (f.aviso) assert(f.aviso.length <= 160, `${f.nome} · aviso`);
    for (const id of f.ids) {
      assert(!vistos.has(id), id);
      vistos.add(id);
    }
  }
});

Deno.test('limites do catálogo baixam o teto por geração, nunca sobem', () => {
  const luma = fichaDe('luma/ray-3.2', { durations: [5] });
  assertEquals(luma.cortes.geracao_max_s, 5);
  const kling = fichaDe('kwaivgi/kling-v4.0', { duration_min: 3, duration_max: 30 });
  assertEquals(kling.cortes.geracao_max_s, 15); // o teto do produto até medir
  const veoCurto = fichaDe('google/veo-3.1', { durations: [4, 6] });
  assertEquals(veoCurto.cortes.geracao_max_s, 6);
  assert(veoCurto.cortes.plano_max_s <= 6);
  // a ficha original não muda
  assertEquals(fichaDe('google/veo-3.1').cortes.geracao_max_s, 8);
});

// ── teto do prompt pelo limite oficial (16/11/2026) ─────────────────────────

/**
 * Limite oficial do prompt de cada modelo, lido na fonte. Com Replicate e API nativa,
 * vale o menor (a chamada passa pelo Replicate); o Replicate sem limite declarado deixa
 * o da API nativa.
 */
const LIMITE_OFICIAL: Record<string, { chars: number; fonte: string }> = {
  'kwaivgi/kling-v4.0': {
    chars: 11_000,
    fonte: 'replicate.com/kwaivgi/kling-v4.0/api/schema: "Up to 26,000 English characters or 11,000 non-English characters" (16/11/2026)',
  },
  'kwaivgi/kling-v3-video': { chars: 2_500, fonte: 'replicate.com/kwaivgi/kling-v3-video/api/schema: "Max 2500 characters" (16/11/2026)' },
  'alibaba/wan-3': {
    chars: 20_000,
    fonte: 'Replicate sem limite no schema; alibabacloud.com wan3-video-generation-api-reference: "maximum of 20,000 characters" (16/11/2026)',
  },
  'bytedance/seedance-2.0': { chars: 4_000, fonte: 'replicate.com/bytedance/seedance-2.0/api/schema: maxLength 4000 (16/11/2026)' },
  'runwayml/gen-4.5': { chars: 1_000, fonte: 'Replicate sem limite no schema; API da Runway: 1.000 (pesquisa de 16/11/2026)' },
  'luma/ray-3.2': {
    chars: 6_000,
    fonte: 'Replicate sem limite no schema; docs.agents.lumalabs.ai: "prompt Required, 1–6,000 characters" (16/11/2026)',
  },
  'pixverse/pixverse-v6-max': { chars: 2_048, fonte: 'replicate.com/pixverse/pixverse-v6-max/api/schema: "2048 for image-to-video" (16/11/2026)' },
  'vidu/q3-pro': { chars: 5_000, fonte: 'replicate.com/vidu/q3-pro/api/schema: "Maximum 5000 characters" (16/11/2026)' },
  'alibaba/happyhorse-1.1': {
    chars: 2_500,
    fonte: 'README do Replicate: 2.500 caracteres; o schema segue sem maxLength (17/11/2026)',
  },
  'runwayml/aleph-2': { chars: 1_000, fonte: 'docs.dev.runwayml.com: prompt do aleph2 até 1.000 caracteres (17/11/2026)' },
  'wan-video/wan-2.7-videoedit': { chars: 5_000, fonte: 'Replicate sem limite no schema (16/11/2026); API da Alibaba: 5.000 (pesquisa)' },
  'xai/grok-imagine-r2v': { chars: 4_096, fonte: 'README do Grok R2V no Replicate: prompt até 4.096 caracteres (20/11/2026)' },
};

Deno.test('teto do prompt: os cinco que subiram pelo limite oficial e os que ficam', () => {
  const esperado: Record<string, number> = {
    'kwaivgi/kling-v4.0': 4000,
    'alibaba/wan-3': 4000,
    'bytedance/seedance-2.0': 3900,
    'vidu/q3-pro': 4000,
    'luma/ray-3.2': 3000,
    // não mudam
    'kwaivgi/kling-v3-video': 2500,
    'alibaba/happyhorse-1.1': 2500,
    'runwayml/gen-4.5': 1000,
    'pixverse/pixverse-v6-max': 2000,
    'google/veo-3.1': 1500,
    'lightricks/ltx-2.3-pro': 4000,
    'cinema_studio_4_0': 3000,
    'runwayml/aleph-2': 1000,
    'wan-video/wan-2.7-videoedit': 1000,
    // Grok (20/11/2026): o schema não declara limite; o README do R2V diz 4.096
    'xai/grok-imagine-video': 4000,
    'xai/grok-imagine-r2v': 4000,
  };
  for (const [id, n] of Object.entries(esperado)) assertEquals(fichaDe(id).max_chars, n, id);
  assertEquals(FICHA_GENERICA.max_chars, 2500);
  assertEquals(Object.keys(esperado).length, FICHAS.length);
});

Deno.test('teto do prompt: nunca acima do limite oficial conhecido', () => {
  for (const [id, { chars, fonte }] of Object.entries(LIMITE_OFICIAL)) {
    const ficha = fichaDe(id);
    assert(ficha.ids.includes(id), id);
    assert(ficha.max_chars <= chars, `${id}: ${ficha.max_chars} > ${chars} (${fonte})`);
  }
  // o Seedance deixa espaço para a frase da moderação (safePrompt, ~140) dentro dos 4.000
  assert(fichaDe('bytedance/seedance-2.0').max_chars + 100 <= LIMITE_OFICIAL['bytedance/seedance-2.0'].chars);
});

Deno.test('teto do prompt: toda ficha diz de onde vem o limite; quem subiu registra que não foi medido', () => {
  const subiram: Record<string, string> = {
    'kwaivgi/kling-v4.0': '4.000',
    'alibaba/wan-3': '4.000',
    'bytedance/seedance-2.0': '3.900',
    'vidu/q3-pro': '4.000',
    'luma/ray-3.2': '3.000',
  };
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    assert(f.limite_fonte.trim().length > 0 && f.limite_fonte.length <= 200, `${f.nome}: ${f.limite_fonte}`);
    assert(f.limite_fonte.endsWith('.'), f.nome);
    assert(/16\/11\/2026|20\/11\/2026|teto escolhido por nós/.test(f.limite_fonte), f.nome);
    const n = subiram[f.ids[0] ?? ''];
    const registro = f.pendente.filter((p) => p.startsWith('Teto do prompt subiu'));
    if (n) {
      assertEquals(registro, [
        `Teto do prompt subiu para ${n} em 16/11/2026 pelo limite oficial; não foi medido se texto mais longo melhora o vídeo.`,
      ], f.nome);
      assert(/conferido em 16\/11\/2026/.test(f.limite_fonte), f.nome);
    } else {
      assertEquals(registro, [], f.nome);
    }
  }
  assertStringIncludes(fichaDe('alibaba/wan-3').limite_fonte, 'O Replicate não declara limite');
  assertStringIncludes(fichaDe('luma/ray-3.2').limite_fonte, 'a API da Luma aceita de 1 a 6.000');
});

Deno.test('teto do prompt: mais espaço não muda a dica nem o tamanho recomendado', () => {
  const kling = fichaDe('kwaivgi/kling-v4.0');
  assertEquals(kling.dicas.cena_sem_imagem, 'Diga a cena, o que acontece na ordem e onde quer corte ou cena sem corte.');
  assertEquals(kling.tamanho, 'medio');
  const wan = fichaDe('alibaba/wan-3');
  // a fonte diz que, no Wan 3, mais completo fica mais perto do esperado (faixa de 500 a 2.500):
  // a dica não diz que uma frase basta
  assertEquals(wan.dicas.cena_sem_imagem, 'Diga a cena, quem aparece, o movimento, a câmera e o estilo.');
  assertEquals(wan.dicas.cena_com_imagem, 'Continue a cena do quadro: diga o movimento e a câmera.');
  assert(!/uma frase/i.test(`${wan.dicas.cena_sem_imagem} ${wan.dicas.cena_com_imagem}`));
  assertEquals(wan.tamanho, 'medio');
  const seedance = fichaDe('bytedance/seedance-2.0');
  assertEquals(seedance.dicas.cena_sem_imagem, 'Diga quem, fazendo o quê, onde e com que luz, com um movimento de câmera só.');
  assertEquals(seedance.tamanho, 'medio');
  const vidu = fichaDe('vidu/q3-pro');
  assertEquals(vidu.dicas.cena_com_imagem, 'Diga a ação com detalhe e, por último, o movimento da câmera.');
  assertEquals(vidu.tamanho, 'curto');
  const luma = fichaDe('luma/ray-3.2');
  assertEquals(luma.dicas.cena_com_imagem, 'Diga o que se move e como a câmera anda. Escreva o que quer ver, nunca o que não quer.');
  assertEquals(luma.tamanho, 'curto');
});

Deno.test('teto do prompt: âncora, plano único, silêncio e linhas fixas cabem com folga', () => {
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    const fixo = [
      f.ancora_imagem ?? '',
      f.cortes.plano_unico,
      f.silencio,
      ...todasAsLinhasFixas(f),
    ].filter(Boolean).join('\n');
    // com a reserva da moderação (140), o fixo ocupa no máximo um terço do teto
    assert(fixo.length + 140 <= f.max_chars / 3, `${f.nome}: ${fixo.length}`);
  }
});

// ── correções da revisão independente do lote 1 ─────────────────────────────

Deno.test('revisão 14: Wan 3 com planos de 2 a 5 s', () => {
  const wan = fichaDe('alibaba/wan-3');
  assertEquals(wan.cortes.plano_min_s, 2);
  assertEquals(wan.cortes.plano_max_s, 5);
  assert(wan.como_escrever.includes('de 2 a 5 s cada'), wan.como_escrever);
});

Deno.test('revisão 15: toda ficha com frase de silêncio diz que ela é inferência', () => {
  let com = 0;
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    if (!f.silencio) continue;
    com++;
    assert(f.pendente.includes(PENDENTE_BOCA), f.nome);
  }
  assert(com >= 12, String(com));
  assertEquals(PENDENTE_BOCA, 'A frase de boca fechada é inferência: nenhum fabricante documenta controle de boca.');
});

Deno.test('revisão 16 e 17: pendência do Aleph e dica do HappyHorse', () => {
  assert(
    fichaDe('runwayml/aleph-2').pendente.includes(
      'A frase "Keep everything else the same." vem do guia do Wan 2.7; o guia do Aleph diz que o modelo já preserva o resto.',
    ),
  );
  assertEquals(fichaDe('alibaba/happyhorse-1.1').dicas.cena_com_imagem, 'Diga só a ação e o movimento de câmera, em uma frase.');
});

// ── revisão independente do lote 2: dica por contexto do campo ──────────────

Deno.test('lote 2: o vídeo inteiro vai ao roteirista, sem regra de cena a partir de foto', () => {
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    const texto = f.dicas.video_inteiro.toLowerCase();
    for (const proibido of ['quadro', 'foto', 'imagem', 'uma frase']) {
      assertFalse(texto.includes(proibido), `${f.nome}: "${proibido}" em ${f.dicas.video_inteiro}`);
    }
    assert(f.dicas.video_inteiro !== f.dicas.cena_com_imagem, f.nome);
  }
});

Deno.test('lote 2: a genérica tem as quatro dicas; quem não orienta um contexto usa a dela', () => {
  assertEquals(FICHA_GENERICA.dicas, {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem: GENERICA_CENA_SEM_IMAGEM,
    cena_com_imagem: GENERICA_CENA_COM_IMAGEM,
    edicao: GENERICA_EDICAO,
  });
  assertEquals(fichaDe('cinema_studio_4_0').dicas.video_inteiro, GENERICA_VIDEO_INTEIRO);
  assertEquals(fichaDe('cinema_studio_4_0').dicas.cena_com_imagem, GENERICA_CENA_COM_IMAGEM);
  assertEquals(fichaDe('alibaba/happyhorse-1.1').dicas.cena_sem_imagem, GENERICA_CENA_SEM_IMAGEM);
  for (const id of ['runwayml/aleph-2', 'wan-video/wan-2.7-videoedit']) {
    const { dicas } = fichaDe(id);
    assertEquals(dicas.video_inteiro, GENERICA_VIDEO_INTEIRO, id);
    assertEquals(dicas.cena_sem_imagem, GENERICA_CENA_SEM_IMAGEM, id);
    assertEquals(dicas.cena_com_imagem, GENERICA_CENA_COM_IMAGEM, id);
    assert(dicas.edicao, id);
  }
});

Deno.test('lote 2: só quem edita vídeo tem dica de edição', () => {
  const comEdicao = [...FICHAS, FICHA_GENERICA].filter((f) => f.dicas.edicao).map((f) => f.nome);
  assertEquals(comEdicao, ['Kling 4.0', 'Runway Aleph 2', 'Wan 2.7 Edit', 'Genérica']);
});

Deno.test('lote 2: textos de tela sem jargão de prompt e sem promessa de custo', () => {
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    const tela = [...Object.values(f.dicas), f.aviso ?? ''].join(' ').toLowerCase();
    assertFalse(/sem custo|gr[aá]tis|gratuit/.test(tela), f.nome);
    assertFalse(tela.includes('entre aspas'), f.nome);
    assertFalse(tela.includes('no vertical'), f.nome);
  }
  const kling = fichaDe('kwaivgi/kling-v4.0');
  assertEquals(kling.aviso, 'Ele divide a cena em cortes sozinho. Se quiser sem corte, escreva "sem cortes".');
  assertFalse(kling.como_escrever.includes('entre aspas'));
  assertEquals(fichaDe('luma/ray-3.2').aviso, undefined); // a duração vem do catálogo, não da ficha
});

// ── faixa ideal do tamanho do prompt (17/11/2026) ───────────────────────────

const CONTEXTOS_DA_FAIXA = ['cena_sem_imagem', 'cena_com_imagem', 'edicao'] as const;

Deno.test('faixa ideal: 0 < min < max <= max_chars, fonte e certeza válidas, texto da fonte com a data', () => {
  let com = 0;
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const contexto of CONTEXTOS_DA_FAIXA) {
      const faixa = f.faixa_ideal[contexto];
      if (!faixa) continue;
      com++;
      const nome = `${f.nome} · ${contexto}`;
      assert(faixa.min > 0 && faixa.min < faixa.max, nome);
      assert(faixa.max <= f.max_chars, `${nome}: ${faixa.max} > ${f.max_chars}`);
      assert(Number.isInteger(faixa.min) && Number.isInteger(faixa.max), nome);
      assert(['fabricante', 'exemplos', 'indireta'].includes(faixa.fonte), nome);
      assert(['alta', 'media', 'baixa'].includes(faixa.certeza), nome);
      assert(faixa.fonte_texto.includes('17/11/2026') && faixa.fonte_texto.endsWith('.'), nome);
      assert(faixa.fonte_texto.length <= 240, `${nome}: ${faixa.fonte_texto.length}`);
      if (faixa.aviso_acima) {
        assert(faixa.aviso_acima.length <= 160, nome);
        assertFalse(/sem custo|gr[aá]tis|gratuit/i.test(faixa.aviso_acima), nome);
      }
    }
  }
  assertEquals(com, 25); // 11 fichas × 2 cenas + HappyHorse (imagem) + Aleph e Wan 2.7 (edição)
});

Deno.test('faixa ideal: os números da tabela aprovada, e null onde não há fonte', () => {
  const f = (id: string) => fichaDe(id).faixa_ideal;
  const par = (x: { min: number; max: number } | null) => (x ? [x.min, x.max] : null);
  const tabela: Record<string, [number[] | null, number[] | null, number[] | null]> = {
    'kwaivgi/kling-v4.0': [[130, 530], [190, 590], null],
    'kwaivgi/kling-v3-video': [[340, 820], [115, 820], null],
    'alibaba/wan-3': [[500, 2500], [250, 1600], null],
    'google/veo-3.1': [[150, 550], [60, 300], null],
    'google/veo-3.1-fast': [[150, 550], [60, 300], null],
    'bytedance/seedance-2.0': [[250, 1700], [200, 400], null],
    'cinema_studio_4_0': [[75, 250], [100, 250], null],
    'runwayml/gen-4.5': [[150, 450], [50, 200], null],
    'luma/ray-3.2': [[150, 300], [70, 160], null],
    'lightricks/ltx-2.3-pro': [[250, 1200], [120, 500], null],
    'pixverse/pixverse-v6-max': [[300, 480], [150, 380], null],
    'vidu/q3-pro': [[115, 270], [45, 480], null],
    'alibaba/happyhorse-1.1': [null, [110, 720], null],
    'runwayml/aleph-2': [null, null, [20, 100]],
    'wan-video/wan-2.7-videoedit': [null, null, [50, 180]],
  };
  for (const [id, [texto, imagem, edicao]] of Object.entries(tabela)) {
    assertEquals(par(f(id).cena_sem_imagem), texto, `${id} texto`);
    assertEquals(par(f(id).cena_com_imagem), imagem, `${id} imagem`);
    assertEquals(par(f(id).edicao), edicao, `${id} edição`);
  }
  assertEquals(FICHA_GENERICA.faixa_ideal, { cena_sem_imagem: null, cena_com_imagem: null, edicao: null });
});

Deno.test('faixa ideal: "fabricante" só no LTX e no PixVerse (texto); "indireta" só no HappyHorse; aviso acima só no Seedance', () => {
  const fabricante: string[] = [];
  const indireta: string[] = [];
  const aviso: string[] = [];
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const contexto of CONTEXTOS_DA_FAIXA) {
      const faixa = f.faixa_ideal[contexto];
      if (faixa?.fonte === 'fabricante') fabricante.push(`${f.nome} · ${contexto}`);
      if (faixa?.fonte === 'indireta') indireta.push(`${f.nome} · ${contexto}`);
      if (faixa?.aviso_acima) aviso.push(`${f.nome} · ${contexto}`);
    }
  }
  assertEquals(fabricante, ['LTX 2.3 Pro · cena_sem_imagem', 'PixVerse 6 Max · cena_sem_imagem']);
  assertEquals(indireta, ['HappyHorse 1.1 · cena_com_imagem']);
  assertEquals(aviso, ['Seedance 2.0 · cena_sem_imagem', 'Seedance 2.0 · cena_com_imagem']);
  const seedance = fichaDe('bytedance/seedance-2.0').faixa_ideal;
  for (const faixa of [seedance.cena_sem_imagem, seedance.cena_com_imagem]) {
    assertEquals(
      faixa?.aviso_acima,
      'Passou do tamanho dos exemplos oficiais. O fabricante avisa que texto muito longo pode fazer detalhes serem ignorados.',
    );
    // o fabricante não diz a partir de quanto: a frase não pode atribuir o max a ele
    assertFalse(/sugerido|neste modelo/i.test(faixa!.aviso_acima!));
    assertStringIncludes(faixa!.fonte_texto, 'BytePlus');
    assertStringIncludes(faixa!.fonte_texto, 'content.text');
  }
  assertEquals(fichaDe('lightricks/ltx-2.3-pro').faixa_ideal.cena_sem_imagem?.certeza, 'alta');
  assertStringIncludes(fichaDe('luma/ray-3.2').faixa_ideal.cena_sem_imagem!.fonte_texto, 'abaixo de 1.000');
});

Deno.test('faixaIdealDe: cena e edição devolvem o campo; ideia do vídeo e refazer, null', () => {
  const kling = fichaDe('kwaivgi/kling-v4.0');
  assertEquals(faixaIdealDe(kling, 'cena_sem_imagem'), kling.faixa_ideal.cena_sem_imagem);
  assertEquals(faixaIdealDe(kling, 'cena_com_imagem'), kling.faixa_ideal.cena_com_imagem);
  assertEquals(faixaIdealDe(kling, 'edicao'), null);
  assertEquals(faixaIdealDe(kling, 'video_inteiro'), null);
  assertEquals(faixaIdealDe(kling, 'refazer'), null);
  const aleph = fichaDe('runwayml/aleph-2');
  assertEquals(faixaIdealDe(aleph, 'edicao'), aleph.faixa_ideal.edicao);
  assertEquals(faixaIdealDe(aleph, 'cena_com_imagem'), null);
  assertEquals(faixaIdealDe(fichaDe('alibaba/happyhorse-1.1'), 'cena_sem_imagem'), null);
  for (const c of ['video_inteiro', 'cena_sem_imagem', 'cena_com_imagem', 'edicao', 'refazer'] as const) {
    assertEquals(faixaIdealDe(FICHA_GENERICA, c), null, c);
  }
  // os limites do catálogo não mudam a faixa
  assertEquals(fichaDe('google/veo-3.1', { durations: [4, 6] }).faixa_ideal, fichaDe('google/veo-3.1').faixa_ideal);
});

Deno.test('faixaPorPlanos: N × a faixa, teto do modelo, mínimo nunca acima do máximo, planos inválidos = 1', () => {
  const faixa = { min: 130, max: 530 };
  assertEquals(faixaPorPlanos(faixa, 1, 4000), { min: 130, max: 530, por_plano: { min: 130, max: 530 } });
  assertEquals(faixaPorPlanos(faixa, 3, 4000), { min: 390, max: 1590, por_plano: { min: 130, max: 530 } });
  // teto do modelo
  assertEquals(faixaPorPlanos(faixa, 8, 4000), { min: 1040, max: 4000, por_plano: { min: 130, max: 530 } });
  // o teto abaixo do mínimo: o mínimo desce até o máximo
  assertEquals(faixaPorPlanos({ min: 500, max: 2500 }, 4, 1500), { min: 1500, max: 1500, por_plano: { min: 500, max: 2500 } });
  for (const invalido of [0, -2, 1.5, NaN, Infinity]) {
    assertEquals(faixaPorPlanos(faixa, invalido, 4000), faixaPorPlanos(faixa, 1, 4000), String(invalido));
  }
  // teto inválido: sem teto, nunca NaN
  for (const teto of [NaN, Infinity, -Infinity, 0, -5]) {
    assertEquals(faixaPorPlanos(faixa, 3, teto), { min: 390, max: 1590, por_plano: { min: 130, max: 530 } }, String(teto));
  }
  // toda ficha: com o máximo de planos dela, nunca passa do teto
  for (const f of FICHAS) {
    for (const contexto of CONTEXTOS_DA_FAIXA) {
      const fx = f.faixa_ideal[contexto];
      if (!fx) continue;
      const r = faixaPorPlanos(fx, f.cortes.max_planos, f.max_chars);
      assert(r.max <= f.max_chars && r.min <= r.max, `${f.nome} · ${contexto}`);
    }
  }
});

// ── o exemplo pronto de cada ficha ("Ver exemplo", 17/11/2026) ──────────────

const CONTEXTOS_DO_EXEMPLO = ['cena_sem_imagem', 'cena_com_imagem', 'edicao'] as const;
const EDICAO = ['Runway Aleph 2', 'Wan 2.7 Edit'];
/** Referência → vídeo: não começa de imagem, só do texto guiado pelas fotos. */
const SO_DO_TEXTO = ['Grok Imagine R2V'];

/** A palavra (ou expressão) inteira no texto, sem diferenciar maiúsculas. */
const temPalavra = (texto: string, palavra: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${palavra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'iu')
    .test(texto);

Deno.test('exemplos: texto de tela de uma linha, sem aspas, dígito, palavra evitada, enfeite nem promessa de custo', () => {
  let com = 0;
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const contexto of CONTEXTOS_DO_EXEMPLO) {
      const texto = f.exemplos[contexto];
      if (texto === null) continue;
      com++;
      const nome = `${f.nome} · ${contexto}`;
      assertEquals(texto, texto.trim(), nome);
      assert(texto.length >= 40, `${nome}: ${texto.length}`);
      assert(/[.!?]$/.test(texto), `${nome}: termina em frase completa`);
      assertFalse(/\n\s*\n/.test(texto), `${nome}: quebra de linha dupla`);
      assertFalse(/\n/.test(texto), `${nome}: quebra de linha`);
      assertFalse(/["'“”‘’«»]/.test(texto), `${nome}: aspas`);
      assertFalse(/\d/.test(texto), `${nome}: dígito`);
      assertFalse(/ {2,}/.test(texto), `${nome}: espaço duplo`);
      for (const palavra of f.evitar_palavras) assertFalse(temPalavra(texto, palavra), `${nome}: "${palavra}"`);
      assertFalse(/sem custo|gr[aá]tis|gratuit/i.test(texto), nome);
      assertFalse(/cinematogr|premium|perfeit|\b8k\b|masterpiece/i.test(texto), `${nome}: enfeite`);
      // duração, proporção e resolução vão como parâmetro da chamada
      assertFalse(/segundo|vertical|horizontal|\b(?:720|1080)p\b|resolu[cç][aã]o/i.test(texto), `${nome}: parâmetro no texto`);
    }
  }
  assertEquals(com, 31); // 13 × 2 começos de cena + 2 de edição + Grok (2) + Grok R2V (só do texto)
});

Deno.test('exemplos: geração tem os dois começos de cena; edição tem só a instrução de mudança', () => {
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    const { cena_sem_imagem, cena_com_imagem, edicao } = f.exemplos;
    if (EDICAO.includes(f.nome)) {
      assertEquals(cena_sem_imagem, null, f.nome);
      assertEquals(cena_com_imagem, null, f.nome);
      assert(edicao, f.nome);
      continue;
    }
    if (SO_DO_TEXTO.includes(f.nome)) {
      assert(cena_sem_imagem, f.nome);
      assertEquals(cena_com_imagem, null, f.nome);
      assertEquals(edicao, null, f.nome);
      continue;
    }
    assert(cena_sem_imagem, f.nome);
    assert(cena_com_imagem, f.nome);
    assertEquals(edicao, null, f.nome);
    // com imagem, só o que acontece a partir do quadro: mais curto e sem nomear o objeto
    assert(cena_com_imagem.length < cena_sem_imagem.length, `${f.nome}: ${cena_com_imagem.length} ≥ ${cena_sem_imagem.length}`);
    // a forma neutra ("o produto"), que serve para o quadro de qualquer pessoa
    assert(temPalavra(cena_com_imagem, 'produto'), `${f.nome}: ${cena_com_imagem}`);
  }
  assertEquals(
    [...FICHAS, FICHA_GENERICA].filter((f) => f.exemplos.edicao !== null).map((f) => f.nome),
    EDICAO,
  );
});

Deno.test('exemplos com imagem: no máximo 3 pedem giro do produto, e nenhum hoje', () => {
  // girar obriga o modelo a inventar o lado que a foto não mostra (e rótulo deforma): o
  // exemplo com imagem mexe a câmera, a luz e o ambiente, com o produto firme no lugar.
  // Nenhuma fonte da pesquisa mostra giro de produto funcionando bem a partir de uma foto
  const GIRO = /(?<![\p{L}\p{N}])gir(?:a|ar|o|am|ando)(?![\p{L}\p{N}])/iu;
  const comGiro = [...FICHAS, FICHA_GENERICA]
    .filter((f) => f.exemplos.cena_com_imagem !== null && GIRO.test(f.exemplos.cena_com_imagem))
    .map((f) => f.nome);
  assert(comGiro.length <= 3, comGiro.join(', '));
  assertEquals(comGiro, []);
  // a regra pega as formas do verbo
  for (const t of ['O produto gira.', 'Girar o produto.', 'Num giro curto.', 'Eles giram.', 'Girando devagar.']) {
    assert(GIRO.test(t), t);
  }
  assertFalse(GIRO.test('Um disco giratório.'));
});

Deno.test('exemploDe: cena e edição devolvem o exemplo; ideia do vídeo e refazer, null', () => {
  const kling = fichaDe('kwaivgi/kling-v4.0');
  assertEquals(exemploDe(kling, 'cena_sem_imagem'), kling.exemplos.cena_sem_imagem);
  assertEquals(exemploDe(kling, 'cena_com_imagem'), kling.exemplos.cena_com_imagem);
  assertEquals(exemploDe(kling, 'edicao'), null);
  assertEquals(exemploDe(kling, 'video_inteiro'), null);
  assertEquals(exemploDe(kling, 'refazer'), null);
  const aleph = fichaDe('runwayml/aleph-2');
  assertEquals(exemploDe(aleph, 'edicao'), aleph.exemplos.edicao);
  assert(exemploDe(aleph, 'edicao'));
  assertEquals(exemploDe(aleph, 'cena_sem_imagem'), null);
  assertEquals(exemploDe(aleph, 'cena_com_imagem'), null);
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const c of ['video_inteiro', 'refazer'] as const) assertEquals(exemploDe(f, c), null, `${f.nome} · ${c}`);
    for (const c of CONTEXTOS_DO_EXEMPLO) assertEquals(exemploDe(f, c), f.exemplos[c], `${f.nome} · ${c}`);
  }
  // o mesmo modelo pelos dois ids do Veo, e os limites do catálogo não mudam o exemplo
  assertEquals(fichaDe('google/veo-3.1-fast').exemplos, fichaDe('google/veo-3.1').exemplos);
  assertEquals(fichaDe('google/veo-3.1', { durations: [4, 6] }).exemplos, fichaDe('google/veo-3.1').exemplos);
});

Deno.test('as duas cópias da ficha são iguais, byte a byte', () => {
  const servidor = Deno.readFileSync(new URL('../../functions/_shared/fichas-de-video.ts', import.meta.url));
  const tela = Deno.readFileSync(new URL('../../../src/lib/fichas-de-video.ts', import.meta.url));
  assertEquals(tela, servidor);
});
