// Testes puros da ação admin `medir_prompt`: validação do pedido, catálogo, custo e input.
//   bunx deno test --allow-read --allow-env supabase/tests/director-advance/medir-prompt_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import type { VideoModelEntry } from '../../functions/_shared/video-catalog.ts';
import { NEGATIVO_FIXO } from '../../functions/director-advance/input-da-cena.ts';
import {
  caminhoValido, duracoesAceitas, lerConsulta, lerPedido, planejarMedicao, type PedidoDeMedicao, resumoDoErro, videoDe,
  videoGuardado,
  TETO_USD,
} from '../../functions/director-advance/medir-prompt.ts';

/** Linhas do catálogo como no seed (supabase/seed-instancia.sql, hub-catalogo). */
function entrada(model_id: string, extra: Partial<VideoModelEntry> = {}): VideoModelEntry {
  const base: Record<string, Partial<VideoModelEntry>> = {
    'kwaivgi/kling-v4.0': {
      label: 'Kling 4.0',
      cost: { unit: 'per_second', usd: 0.157, by_resolution: { '720p': 0.157, '1080p': 0.235 } },
      limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'], max_refs: 4 },
      input_template: {
        prompt: '{{prompt}}', start_image: '{{keyframe_url}}', reference_images: '{{reference_urls}}',
        duration: '{{duration_int}}', resolution: '{{resolution}}',
      },
    },
    'alibaba/wan-3': {
      label: 'Wan 3',
      cost: { unit: 'per_second', usd: 0.07, by_resolution: { '480p': 0.035, '720p': 0.07, '1080p': 0.14 } },
      limits: { duration_min: 2, duration_max: 30, resolutions: ['480p', '720p', '1080p'] },
      input_template: {
        prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}', resolution: '{{resolution}}',
        negative_prompt: '{{negative_prompt}}',
      },
    },
    'google/veo-3.1': {
      label: 'Veo 3.1',
      cost: { unit: 'per_second', usd: 0.20 },
      limits: { durations: [4, 6, 8], resolutions: ['720p', '1080p'], aspect_ratios: ['9:16'] },
      input_template: {
        prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}', resolution: '{{resolution}}',
        aspect_ratio: '9:16', negative_prompt: '{{negative_prompt}}', generate_audio: false,
      },
    },
    'lightricks/ltx-2.3-pro': {
      label: 'LTX 2.3 Pro',
      cost: { unit: 'per_second', usd: 0.08, by_resolution: { '1080p': 0.08, '2k': 0.16, '4k': 0.32 } },
      limits: { durations: [6, 8, 10], resolutions: ['1080p', '2k', '4k'] },
      input_template: {
        task: 'image_to_video', prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}',
        resolution: '{{resolution}}', aspect_ratio: '9:16', generate_audio: false,
      },
    },
  };
  return {
    id: `id-${model_id}`,
    capability: 'scene_i2v',
    model_id,
    kind: 'official',
    version_hash: null,
    cost: { unit: 'per_second', usd: 0.1 },
    limits: {},
    input_template: { prompt: '{{prompt}}', image: '{{keyframe_url}}' },
    fallback_model_id: null,
    is_primary: false,
    active: true,
    required_inputs: ['prompt'],
    provider: 'replicate',
    label: null,
    ...base[model_id],
    ...extra,
  };
}

function corpo(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    acao: 'medir_prompt',
    model_id: 'kwaivgi/kling-v4.0',
    prompt: 'Use @image_1 as the first frame. One uninterrupted 5-second vertical shot. No cuts.',
    segundos: 5,
    imagem_path: 'director/00000000-0000-0000-0000-000000000000/kf_1.png',
    ...extra,
  };
}

function pedido(extra: Record<string, unknown> = {}): PedidoDeMedicao {
  const lido = lerPedido(corpo(extra));
  if ('recusa' in lido) throw new Error(`pedido recusado: ${lido.recusa}`);
  return lido.ok;
}

function recusaDoPedido(extra: Record<string, unknown>): string {
  const lido = lerPedido(corpo(extra));
  assert('recusa' in lido, `devia recusar: ${JSON.stringify(extra)}`);
  return lido.recusa;
}

function recusaDoPlano(p: PedidoDeMedicao, entry: VideoModelEntry | null): string {
  const plano = planejarMedicao(p, entry);
  assert('recusa' in plano, `devia recusar: ${JSON.stringify(p)}`);
  return plano.recusa;
}

function plano(p: PedidoDeMedicao, entry: VideoModelEntry) {
  const r = planejarMedicao(p, entry);
  if ('recusa' in r) throw new Error(`plano recusado: ${r.recusa}`);
  return r.ok;
}

// ── formato do pedido ────────────────────────────────────────────────────────

Deno.test('pedido válido: padrões (sem ficha, sem parâmetros, envia)', () => {
  const p = pedido();
  assertEquals(p.usar_ficha, false);
  assertEquals(p.so_mostrar, false);
  assertEquals(p.parametros, {});
  assertEquals(p.referencias_paths, []);
});

Deno.test('recusa: model_id ausente ou fora do formato', () => {
  for (const model_id of [undefined, '', 'kling', 'a/b/c', 'https://replicate.com/x/y', 42]) {
    assertStringIncludes(recusaDoPedido({ model_id }), 'model_id');
  }
});

Deno.test('recusa: prompt vazio ou acima de 4.000 caracteres', () => {
  for (const prompt of [undefined, '', '   ', 'x'.repeat(4001), 7]) {
    assertStringIncludes(recusaDoPedido({ prompt }), 'prompt');
  }
  assertEquals(pedido({ prompt: 'x'.repeat(4000) }).prompt.length, 4000);
});

Deno.test('recusa: segundos que não são inteiros positivos', () => {
  for (const segundos of [undefined, 0, -5, 5.5, '5', NaN]) {
    assertStringIncludes(recusaDoPedido({ segundos }), 'segundos');
  }
});

Deno.test('recusa: caminho com "..", URL, barra no começo, caractere fora da lista ou longo demais', () => {
  const ruins = [
    '../segredo.png', 'director/../../x.png', 'http://x.com/a.png', 'https://x.com/a.png', 'director/http/a.png',
    '/director/a.png', 'director/a b.png', 'director/a?x=1.png', 'director/á.png', 'a'.repeat(301), '', 42, null,
  ];
  for (const imagem_path of ruins) {
    assertFalse(caminhoValido(imagem_path), String(imagem_path));
    assertStringIncludes(recusaDoPedido({ imagem_path }), 'imagem_path');
  }
  assert(caminhoValido('director/00000000-0000-0000-0000-000000000000/kf_1.png'));
  assert(caminhoValido('medicoes/base-9x16.jpg'));
});

Deno.test('recusa: referências inválidas ou mais de 4', () => {
  assertStringIncludes(recusaDoPedido({ referencias_paths: ['ok/a.png', '../b.png'] }), 'referencias_paths');
  assertStringIncludes(recusaDoPedido({ referencias_paths: ['https://x.com/a.png'] }), 'referencias_paths');
  assertStringIncludes(recusaDoPedido({ referencias_paths: 'ok/a.png' }), 'referencias_paths');
  assertStringIncludes(
    recusaDoPedido({ referencias_paths: ['a/1.png', 'a/2.png', 'a/3.png', 'a/4.png', 'a/5.png'] }),
    'referencias_paths',
  );
  assertEquals(pedido({ referencias_paths: ['a/1.png', 'a/2.png'] }).referencias_paths, ['a/1.png', 'a/2.png']);
});

Deno.test('recusa: usar_ficha que não é booleano', () => {
  assertStringIncludes(recusaDoPedido({ usar_ficha: 'sim' }), 'usar_ficha');
});

Deno.test('recusa: chave de parâmetro fora da lista fechada, ou valor que não é booleano', () => {
  const wan = { model_id: 'alibaba/wan-3' };
  for (const parametros of [{ seed: 1 }, { duration: 10 }, { negative_prompt: 'x' }, { enable_prompt_expansion: 'false' }]) {
    assertStringIncludes(recusaDoPedido({ ...wan, parametros }), 'parametros');
  }
  assertStringIncludes(recusaDoPedido({ ...wan, parametros: [true] }), 'parametros');
  assertStringIncludes(recusaDoPedido({ ...wan, parametros: 'x' }), 'parametros');
});

Deno.test('recusa: enable_prompt_expansion em modelo que não é o Wan 3', () => {
  const r = recusaDoPedido({ model_id: 'kwaivgi/kling-v4.0', parametros: { enable_prompt_expansion: false } });
  assertStringIncludes(r, 'alibaba/wan-3');
});

Deno.test('recusa: prediction_id malformado; sem o campo, é um pedido', () => {
  for (const prediction_id of ['', 'abc', 'ABCDEFGHIJKL', 'abc-def-ghi-jkl', 'a'.repeat(41), '../medicoes/x', 42, null]) {
    const r = lerConsulta({ prediction_id });
    assert(r && 'recusa' in r, String(prediction_id));
  }
  assertEquals(lerConsulta({ prediction_id: 'rrr4z55ocvzr0cwsxjb3s4ztpm' }), { ok: 'rrr4z55ocvzr0cwsxjb3s4ztpm' });
  assertEquals(lerConsulta(corpo()), null);
});

// ── catálogo, duração, custo ─────────────────────────────────────────────────

Deno.test('recusa: modelo fora do catálogo de cenas ativas do Replicate', () => {
  const p = pedido();
  assertStringIncludes(recusaDoPlano(p, null), 'não é um modelo de cena');
  assertStringIncludes(recusaDoPlano(p, entrada('kwaivgi/kling-v4.0', { active: false })), 'não é um modelo de cena');
  assertStringIncludes(recusaDoPlano(p, entrada('kwaivgi/kling-v4.0', { capability: 'scene_v2v' })), 'não é um modelo');
  assertStringIncludes(recusaDoPlano(p, entrada('kwaivgi/kling-v4.0', { provider: 'heygen' })), 'não é um modelo');
  assertStringIncludes(recusaDoPlano(p, entrada('alibaba/wan-3')), 'não é um modelo'); // outra linha
});

Deno.test('recusa: segundos que o modelo não aceita exatamente, dizendo os aceitos', () => {
  const veo = recusaDoPlano(pedido({ model_id: 'google/veo-3.1', segundos: 5 }), entrada('google/veo-3.1'));
  assertStringIncludes(veo, '4, 6 ou 8 s');
  const kling = entrada('kwaivgi/kling-v4.0');
  assertStringIncludes(recusaDoPlano(pedido({ segundos: 2 }), kling), 'de 3 a 30 s');
  assertStringIncludes(recusaDoPlano(pedido({ segundos: 31 }), kling), 'de 3 a 30 s');
  assertEquals(plano(pedido({ segundos: 3 }), kling).segundos, 3);
  assertEquals(duracoesAceitas({ durations: [5] }), '5 s');
  assertEquals(duracoesAceitas({ duration_from: 'audio' }), 'a duração sai do áudio, sem parâmetro');
  assertStringIncludes(
    recusaDoPlano(pedido(), entrada('kwaivgi/kling-v4.0', { limits: { duration_from: 'audio' } })),
    'áudio',
  );
});

Deno.test('recusa: custo acima do teto de US$ 2', () => {
  assertEquals(TETO_USD, 2);
  const kling = entrada('kwaivgi/kling-v4.0');
  const doze = plano(pedido({ segundos: 12 }), kling); // 12 × 0,157 = 1,884
  assertEquals(doze.custo_usd, 1.884);
  const r = recusaDoPlano(pedido({ segundos: 13 }), kling); // 13 × 0,157 = 2,041
  assertStringIncludes(r, 'US$ 2,04');
  assertStringIncludes(r, 'teto de US$ 2,00');
});

Deno.test('recusa: modelo sem preço cadastrado', () => {
  const semPreco = entrada('kwaivgi/kling-v4.0', { cost: { unit: 'per_run', usd: 0 } });
  assertStringIncludes(recusaDoPlano(pedido(), semPreco), 'sem preço');
  const zeroPorSegundo = entrada('kwaivgi/kling-v4.0', { cost: { unit: 'per_second', usd: 0 } });
  assertStringIncludes(recusaDoPlano(pedido(), zeroPorSegundo), 'sem preço');
});

Deno.test('recusa: referência em modelo sem reference_images', () => {
  const p = pedido({ model_id: 'alibaba/wan-3', referencias_paths: ['brand/presenter/a.png'] });
  assertStringIncludes(recusaDoPlano(p, entrada('alibaba/wan-3')), 'referência');
});

Deno.test('recusa: campo obrigatório que o catálogo não preenche', () => {
  const exige = entrada('kwaivgi/kling-v4.0', { required_inputs: ['prompt', 'end_image'] });
  assertStringIncludes(recusaDoPlano(pedido(), exige), 'end_image');
});

// ── input mostrado e enviado ─────────────────────────────────────────────────

Deno.test('so_mostrar: input com os caminhos, sem URL; resolução de 720p; referências do Kling', () => {
  const p = pedido({ so_mostrar: true, referencias_paths: ['a/1.png', 'a/2.png'] });
  assert(p.so_mostrar);
  const pl = plano(p, entrada('kwaivgi/kling-v4.0'));
  assertEquals(pl.resolucao, '720p');
  assertEquals(pl.custo_usd, 0.785);
  assertEquals(pl.modelo, 'kwaivgi/kling-v4.0');
  const input = pl.montar(p.imagem_path, p.referencias_paths);
  assertEquals(input, {
    prompt: p.prompt,
    start_image: p.imagem_path,
    reference_images: ['a/1.png', 'a/2.png'],
    duration: 5,
    resolution: '720p',
  });
  assertFalse(JSON.stringify(input).includes('http'));
  // o envio troca só os valores de mídia
  const enviado = pl.montar('https://assinada/quadro', ['https://assinada/1']);
  assertEquals(enviado.start_image, 'https://assinada/quadro');
  assertEquals(enviado.reference_images, ['https://assinada/1']);
});

Deno.test('resolução: a mais próxima de 720p que o modelo aceita (LTX só faz de 1080p para cima)', () => {
  const pl = plano(pedido({ model_id: 'lightricks/ltx-2.3-pro', segundos: 6 }), entrada('lightricks/ltx-2.3-pro'));
  assertEquals(pl.resolucao, '1080p');
  assertEquals(pl.custo_usd, 0.48);
});

Deno.test('usar_ficha: o Wan 3 vai com o negativo da ficha e a reescrita no padrão do Replicate', () => {
  const wan = entrada('alibaba/wan-3');
  const hoje = plano(pedido({ model_id: 'alibaba/wan-3' }), wan).montar('q.png', []);
  assertEquals(hoje.negative_prompt, NEGATIVO_FIXO);
  assertFalse('enable_prompt_expansion' in hoje);

  // medido em 16/11/2026: a ficha não manda mais enable_prompt_expansion
  const ficha = plano(pedido({ model_id: 'alibaba/wan-3', usar_ficha: true }), wan).montar('q.png', []);
  assertFalse('enable_prompt_expansion' in ficha);
  assertStringIncludes(String(ficha.negative_prompt), 'frequent shot cuts');

  // o parâmetro manual do pedido continua aceito e vai por cima de tudo
  const ligado = plano(
    pedido({ model_id: 'alibaba/wan-3', usar_ficha: true, parametros: { enable_prompt_expansion: true } }),
    wan,
  ).montar('q.png', []);
  assertEquals(ligado.enable_prompt_expansion, true);
  const soParametro = plano(
    pedido({ model_id: 'alibaba/wan-3', parametros: { enable_prompt_expansion: false } }),
    wan,
  ).montar('q.png', []);
  assertEquals(soParametro.enable_prompt_expansion, false);
  assertEquals(soParametro.negative_prompt, NEGATIVO_FIXO);
});

Deno.test('usar_ficha no Kling 4.0: a ficha não traz negativo nem parâmetro, o input é o de hoje', () => {
  const kling = entrada('kwaivgi/kling-v4.0');
  const hoje = plano(pedido(), kling).montar('q.png', []);
  const ficha = plano(pedido({ usar_ficha: true }), kling).montar('q.png', []);
  assertEquals(ficha, hoje);
  assertFalse('negative_prompt' in hoje); // o template do Kling 4.0 não tem o campo
});

Deno.test('o prompt vai como veio, sem passar pelo adaptador', () => {
  const prompt = 'Texto livre da medição, com "aspas" e No cuts.';
  assertEquals(plano(pedido({ prompt }), entrada('kwaivgi/kling-v4.0')).montar('q.png', []).prompt, prompt);
});

Deno.test('erro do provedor resumido, sem token nem cabeçalho', () => {
  const r = resumoDoErro('Authorization: Bearer r8_AbC123segredo failed\n\n  with token=r8_xyz and   CUDA out of memory');
  assertFalse(r.includes('r8_'), r);
  assertFalse(r.includes('AbC123'), r);
  assertStringIncludes(r, 'O modelo ficou sem memória para esta cena.');
  assert(r.length < 420, String(r.length));
  assertEquals(resumoDoErro(null), 'O modelo não conseguiu gerar esta cena.');
});

Deno.test('revisão 12: a consulta só assina o vídeo da própria medição', () => {
  const id = 'rrr4z55ocvzr0cwsxjb3s4ztpm';
  assertEquals(videoDe(id), `medicoes/${id}.mp4`);
  assertEquals(videoGuardado({ status: 'succeeded', video_path: `medicoes/${id}.mp4` }, id), `medicoes/${id}.mp4`);
  for (const video_path of ['director/outro-job/final.mp4', `medicoes/outro${id}.mp4`, '../segredo.mp4', 42, undefined]) {
    assertEquals(videoGuardado({ status: 'succeeded', video_path }, id), null, String(video_path));
  }
  assertEquals(videoGuardado({ status: 'processing', video_path: `medicoes/${id}.mp4` }, id), null);
});
