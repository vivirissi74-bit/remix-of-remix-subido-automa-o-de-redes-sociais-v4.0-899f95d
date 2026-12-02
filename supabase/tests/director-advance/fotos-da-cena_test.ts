// As fotos que guiam a cena no motor (Grok R2V): o input leva as fotos na ordem e o prompt
// cita o papel de cada uma pela ficha. Puro: sem banco e sem rede.
//   bunx deno test --allow-read supabase/tests/director-advance/fotos-da-cena_test.ts
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { inputDaCena } from '../../functions/director-advance/input-da-cena.ts';
import { envioDaCena } from '../../functions/director-advance/linha.ts';

const R2V = {
  model_id: 'xai/grok-imagine-r2v',
  limits: { duration_min: 1, duration_max: 10 },
  input_template: {
    prompt: '{{prompt}}', reference_images: '{{reference_urls}}', duration: '{{duration_int}}',
    resolution: '{{resolution}}', aspect_ratio: '9:16',
  },
};
const GROK = {
  model_id: 'xai/grok-imagine-video',
  limits: { duration_min: 1, duration_max: 15 },
  input_template: {
    prompt: '{{prompt}}', image: '{{keyframe_url}}', duration: '{{duration_int}}', resolution: '{{resolution}}',
    aspect_ratio: '9:16',
  },
};

Deno.test('R2V: as fotos vão em reference_images, na ordem, sem campo de imagem; o formato troca o 9:16', () => {
  const input = inputDaCena(R2V, {
    prompt: 'p', duracao: 8, resolucao: '720p', formato: '16:9', referencias: ['https://a/1.jpg', 'https://a/2.jpg'],
  });
  assertEquals(input.reference_images, ['https://a/1.jpg', 'https://a/2.jpg']);
  assertEquals(input.aspect_ratio, '16:9');
  assertEquals(input.duration, 8);
  assert(!('image' in input));
});

Deno.test('Grok video só do texto: sem image no input; com quadro, image é o quadro', () => {
  assert(!('image' in inputDaCena(GROK, { prompt: 'p', duracao: 5, resolucao: '720p' })));
  assertEquals(inputDaCena(GROK, { prompt: 'p', duracao: 5, resolucao: '720p', quadro: 'https://q.jpg' }).image, 'https://q.jpg');
});

Deno.test('prompt do R2V cita cada foto pelo papel marcado', () => {
  const cena = {
    pedido: 'A apresentadora mostra a garrafa sobre a mesa.', fala: '', pessoas: true,
    referencias: [
      { papel: 'pessoa' as const, avatar_id: 'x' },
      { papel: 'objeto' as const, path: 'director/uploads/g.jpg' },
    ],
  };
  const { prompt } = envioDaCena(cena, R2V, 8, false, '9:16');
  assertStringIncludes(prompt, 'Reference image 1 is the person in the scene');
  assertStringIncludes(prompt, 'Reference image 2 is an object in the scene');
});
