// Testes puros de inputDaCena: o input de uma cena no Replicate, com e sem quadro,
// com e sem formato (linha do tempo, docs/video-linha-do-tempo-lote1.md, Parte B).
//   bunx deno test --allow-read --allow-env supabase/tests/director-advance/input-da-cena_test.ts
import { assertEquals, assertFalse } from 'jsr:@std/assert@1';
import { fundirParametros } from '../../functions/_shared/prompt-de-cena.ts';
import { renderInputTemplate } from '../../functions/_shared/video-catalog.ts';
import { acceptsSceneReferences, type InputDaCena, inputDaCena, NEGATIVO_FIXO } from '../../functions/director-advance/input-da-cena.ts';

/** Templates como no seed (supabase/seed-instancia.sql, cenas scene_i2v). */
const TEMPLATES: Record<string, Record<string, unknown>> = {
  'bytedance/seedance-2.0': {
    prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}',
    resolution: '{{resolution}}', aspect_ratio: '9:16', generate_audio: false,
  },
  'kwaivgi/kling-v4.0': {
    prompt: '{{prompt}}', start_image: '{{keyframe_url}}', reference_images: '{{reference_urls}}',
    duration: '{{duration_int}}', resolution: '{{resolution}}',
  },
  'google/veo-3.1': {
    prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}', resolution: '{{resolution}}',
    aspect_ratio: '9:16', negative_prompt: '{{negative_prompt}}', generate_audio: false,
  },
  'alibaba/wan-3': {
    prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}', resolution: '{{resolution}}',
    negative_prompt: '{{negative_prompt}}',
  },
  'lightricks/ltx-2.3-pro': {
    task: 'image_to_video', prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}',
    resolution: '{{resolution}}', aspect_ratio: '9:16', generate_audio: false,
  },
  'luma/ray-3.2': {
    prompt: '{{prompt}}', start_image: '{{keyframe_url}}', duration: 5, resolution: '{{resolution}}',
  },
  'alibaba/happyhorse-1.1': {
    prompt: '{{prompt}}', images: { $list: ['keyframe_url', 'reference_urls'] }, duration: '{{duration_int}}',
    resolution: '{{resolution}}',
  },
};

const entrada = (id: string) => ({ input_template: TEMPLATES[id] });

const BASE: InputDaCena = {
  prompt: 'A dog runs on the beach.',
  quadro: 'https://exemplo/quadro.png',
  duracao: 5,
  resolucao: '720p',
};

/** A função como era antes do formato e do quadro opcional (commit 4024715). */
function inputDeAntes(template: Record<string, unknown>, e: InputDaCena & { quadro: string }) {
  return fundirParametros(
    renderInputTemplate(template, {
      prompt: e.prompt,
      negative_prompt: e.negativo ?? NEGATIVO_FIXO,
      keyframe_url: e.quadro,
      duration_int: e.duracao ?? undefined,
      duration_ms: e.duracao != null ? e.duracao * 1000 : undefined,
      resolution: e.resolucao,
      reference_urls: e.referencias?.length && acceptsSceneReferences({ input_template: template }) ? e.referencias : undefined,
    }),
    e.parametros,
  );
}

Deno.test('chamada de hoje (com quadro, sem formato): o input é o mesmo de antes em todos os templates', () => {
  const variantes: (InputDaCena & { quadro: string })[] = [
    { ...BASE, quadro: BASE.quadro! },
    { ...BASE, quadro: BASE.quadro!, negativo: 'blur', referencias: ['https://exemplo/foto1.png'] },
    { ...BASE, quadro: BASE.quadro!, duracao: null, parametros: { enable_prompt_expansion: false, aspect_ratio: '1:1' } },
  ];
  for (const [id, template] of Object.entries(TEMPLATES)) {
    for (const v of variantes) {
      assertEquals(inputDaCena({ input_template: template }, v), inputDeAntes(template, v), id);
    }
  }
});

Deno.test('chamada de hoje: o 9:16 fixo do template continua, e o LTX segue image_to_video', () => {
  const ltx = inputDaCena(entrada('lightricks/ltx-2.3-pro'), BASE);
  assertEquals(ltx.task, 'image_to_video');
  assertEquals(ltx.aspect_ratio, '9:16');
  assertEquals(ltx.image, BASE.quadro);
  assertFalse('aspect_ratio' in inputDaCena(entrada('kwaivgi/kling-v4.0'), BASE));
});

Deno.test('sem quadro: o campo de imagem some (nunca vai texto vazio)', () => {
  for (const quadro of [undefined, '']) {
    const semQuadro = { ...BASE, quadro };
    assertFalse('image' in inputDaCena(entrada('bytedance/seedance-2.0'), semQuadro));
    assertFalse('start_image' in inputDaCena(entrada('kwaivgi/kling-v4.0'), semQuadro));
    assertFalse('start_image' in inputDaCena(entrada('luma/ray-3.2'), semQuadro));
    assertFalse('images' in inputDaCena(entrada('alibaba/happyhorse-1.1'), semQuadro));
    // o resto do input não muda
    assertEquals(inputDaCena(entrada('alibaba/wan-3'), semQuadro), {
      prompt: BASE.prompt, duration: 5, resolution: '720p', negative_prompt: NEGATIVO_FIXO,
    });
  }
});

Deno.test('formato com quadro: troca o valor fixo do template; sem o campo no template, a cena segue a imagem', () => {
  const comFormato = { ...BASE, formato: '16:9' as const };
  assertEquals(inputDaCena(entrada('bytedance/seedance-2.0'), comFormato).aspect_ratio, '16:9');
  assertEquals(inputDaCena(entrada('google/veo-3.1'), comFormato).aspect_ratio, '16:9');
  assertEquals(inputDaCena(entrada('lightricks/ltx-2.3-pro'), comFormato).aspect_ratio, '16:9');
  // Kling 4.0, Wan 3, Luma e HappyHorse não têm o campo: com imagem, o formato é o dela
  for (const id of ['kwaivgi/kling-v4.0', 'alibaba/wan-3', 'luma/ray-3.2', 'alibaba/happyhorse-1.1']) {
    assertFalse('aspect_ratio' in inputDaCena(entrada(id), comFormato), id);
  }
  // vertical num template que já é vertical: o mesmo valor
  assertEquals(inputDaCena(entrada('bytedance/seedance-2.0'), { ...BASE, formato: '9:16' }).aspect_ratio, '9:16');
});

Deno.test('formato sem quadro: vai em todo modelo (sem imagem, o padrão deles é horizontal)', () => {
  for (const formato of ['9:16', '16:9'] as const) {
    for (const id of Object.keys(TEMPLATES)) {
      const input = inputDaCena(entrada(id), { ...BASE, quadro: undefined, formato });
      assertEquals(input.aspect_ratio, formato, `${id} ${formato}`);
    }
  }
});

Deno.test('LTX sem quadro: a tarefa vira text_to_video (com e sem formato)', () => {
  const semFormato = inputDaCena(entrada('lightricks/ltx-2.3-pro'), { ...BASE, quadro: undefined });
  assertEquals(semFormato.task, 'text_to_video');
  assertFalse('image' in semFormato);
  const comFormato = inputDaCena(entrada('lightricks/ltx-2.3-pro'), { ...BASE, quadro: undefined, formato: '9:16' });
  assertEquals(comFormato.task, 'text_to_video');
  assertEquals(comFormato.aspect_ratio, '9:16');
  // template sem tarefa não ganha uma
  assertFalse('task' in inputDaCena(entrada('alibaba/wan-3'), { ...BASE, quadro: undefined }));
});

Deno.test('parâmetro da ficha não troca formato nem tarefa, nem com formato do vídeo', () => {
  const parametros = { aspect_ratio: '1:1', task: 'image_to_video', enable_prompt_expansion: false };
  const ltx = inputDaCena(entrada('lightricks/ltx-2.3-pro'), { ...BASE, quadro: undefined, formato: '9:16', parametros });
  assertEquals(ltx.aspect_ratio, '9:16');
  assertEquals(ltx.task, 'text_to_video');
  assertEquals(ltx.enable_prompt_expansion, false);
});
