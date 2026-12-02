// Lugar de imagem (papel "imagem") não é foto: a peça não pede foto gerada para
// ele e leva na planta a imagem que a pessoa pôs. As funções puras do lugar de
// imagem são testadas no vitest (src/lib/reference-slot.test.ts); aqui fica o
// que passa por reference-carousel.ts, que só carrega no Deno.
import { assertEquals } from 'jsr:@std/assert@1';
import { unidadesSemFoto } from '../../functions/_shared/fotos-automaticas.ts';
import { buildReferenceSlides, referenceSchema } from '../../functions/_shared/reference-carousel.ts';
import { tidyPlan, type SlotImage, type VisualModel } from '../../functions/_shared/reference-plan.ts';
import { setSlotImage } from '../../functions/_shared/reference-slot.ts';

const imagem: SlotImage = { path: 'reference-models/m1/lugar-01-b1-1.png', origem: 'envio' };
const modelo: VisualModel = {
  paleta: [],
  fontes: { titulo: 'Inter', texto: 'Inter', aproximada: true },
  slides: [
    tidyPlan({
      papel: 'capa',
      fundo: '#ffffff',
      blocos: [
        { id: 'b1', papel: 'foto', x: 5, y: 5, l: 10, a: 10, estilo: 'ícone' },
        { id: 'b2', papel: 'manchete', x: 5, y: 30, l: 80, a: 10, max_caracteres: 40 },
      ],
    }),
  ],
};

Deno.test('slide só com lugar de imagem: sem foto gerada, com a imagem da pessoa na planta', () => {
  const comImagem = setSlotImage(modelo, 0, 'b1', imagem);
  const built = buildReferenceSlides({ s1: { b2: 'Título novo' } }, comImagem, false);
  assertEquals(built.issues, []);
  assertEquals(built.slides[0].visual, 'none');
  assertEquals(built.slides[0].image_brief, undefined);
  assertEquals(built.slides[0].reference?.plan.blocos[0], { id: 'b1', papel: 'imagem', x: 5, y: 5, l: 10, a: 10, imagem });
  // quem escreve não recebe campo de foto para esse slide
  assertEquals(referenceSchema(comImagem), {
    type: 'object',
    additionalProperties: false,
    required: ['s1'],
    properties: {
      s1: { type: 'object', additionalProperties: false, required: ['b2'], properties: { b2: { type: 'string' } } },
    },
  });
  // e as fotos automáticas não incluem o slide
  assertEquals(unidadesSemFoto('instagram_carousel', { slides: built.slides }), []);
});

Deno.test('lugar de imagem vazio também não pede foto', () => {
  const built = buildReferenceSlides({ s1: { b2: 'Título novo' } }, modelo, false);
  assertEquals(built.slides[0].visual, 'none');
  assertEquals(built.slides[0].reference?.plan.blocos[0].papel, 'imagem');
});
