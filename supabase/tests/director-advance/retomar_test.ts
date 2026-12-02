// Testes do "Retomar" do vídeo de cenas antes da primeira fala (director-advance/retomar.ts).
//   bunx deno test --allow-read supabase/tests/director-advance/retomar_test.ts
import { assert, assertEquals, assertFalse } from 'jsr:@std/assert@1';
import { falhaQueNaoRetoma, FRASE_VOZ_APAGADA, roteiroJaPago, VOZ_APAGADA, VozDoVideoApagada } from '../../functions/director-advance/retomar.ts';

Deno.test('roteiroJaPago: com cenas no plano o passo do roteiro não paga outro; sem plano, escreve', () => {
  assert(roteiroJaPago({ shots: [{ idx: 1 }] }));
  assertFalse(roteiroJaPago({ shots: [] }));
  assertFalse(roteiroJaPago({}));
  assertFalse(roteiroJaPago(null));
  assertFalse(roteiroJaPago(undefined));
});

Deno.test('voz do vídeo apagada: o job fica não retomável, com a frase do "Criar de novo"', () => {
  const artifacts: Record<string, unknown> = { tts: [] };
  const err = falhaQueNaoRetoma(new VozDoVideoApagada('A voz escolhida não existe mais.'), artifacts);
  assertEquals(err?.message, FRASE_VOZ_APAGADA);
  assertEquals(artifacts.nao_retomavel, { codigo: VOZ_APAGADA });
  assertEquals(artifacts.tts, []);
  // a tela troca "Retomar" por "Criar de novo" com o código (erroPedeVideoNovo) e com a frase
  assert(/crie o v[ií]deo de novo/i.test(FRASE_VOZ_APAGADA));
  // outro erro (voz ainda não pronta, rede) segue retomável
  const outro: Record<string, unknown> = {};
  assertEquals(falhaQueNaoRetoma(new Error('A voz "Ana" ainda não está pronta.'), outro), null);
  assertFalse('nao_retomavel' in outro);
});
