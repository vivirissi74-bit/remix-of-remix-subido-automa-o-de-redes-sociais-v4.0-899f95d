import { assertEquals } from 'jsr:@std/assert';

import { saidaIncertaComBase, saidaSegueABase } from '../../functions/_shared/foto-base.ts';
import { comModeloVigente } from '../../functions/_shared/llm.ts';
import {
  atendidoPeloProprioNome,
  INCLUSO_IMAGEM,
  INCLUSO_IMAGEM_DETALHE,
  INCLUSO_TEXTO,
  modeloVigente,
} from '../../functions/_shared/modelos-inclusos.ts';

Deno.test('nome aposentado do incluso vira o vigente; os outros voltam como vieram', () => {
  assertEquals(modeloVigente('google/gemini-2.5-pro'), INCLUSO_TEXTO);
  assertEquals(modeloVigente('google/gemini-2.5-flash'), INCLUSO_TEXTO);
  assertEquals(modeloVigente(' Google/Gemini-2.5-Pro '), INCLUSO_TEXTO);
  assertEquals(modeloVigente('google/gemini-3-pro-image-preview'), INCLUSO_IMAGEM_DETALHE);
  // o de imagem padrão segue com o próprio nome até 15/03/2027, e o de busca não muda
  assertEquals(modeloVigente(INCLUSO_IMAGEM), INCLUSO_IMAGEM);
  assertEquals(modeloVigente('google/gemini-embedding-001'), 'google/gemini-embedding-001');
  assertEquals(modeloVigente('gpt-6.1-sol'), 'gpt-6.1-sol');
});

Deno.test('só a IA inclusa troca de nome: a chave da pessoa segue com o modelo que ela escolheu', () => {
  assertEquals(comModeloVigente({ driver: 'lovable-gateway', model: 'google/gemini-2.5-pro' }), {
    driver: 'lovable-gateway',
    model: INCLUSO_TEXTO,
  });
  const openai = { driver: 'openai' as const, model: 'google/gemini-2.5-pro' };
  assertEquals(comModeloVigente(openai), openai);
  const vigente = { driver: 'lovable-gateway' as const, model: INCLUSO_TEXTO };
  assertEquals(comModeloVigente(vigente), vigente);
});

Deno.test('foto pela imagem inclusa: segue a base até 14/03/2027; do dia 15 em diante a saída é incerta', () => {
  const flash = { driver: 'lovable-gateway', model: INCLUSO_IMAGEM };
  const antes = new Date('2027-03-14T23:59:59Z');
  const depois = new Date('2027-03-15T00:00:00Z');
  assertEquals(atendidoPeloProprioNome(INCLUSO_IMAGEM, antes), true);
  assertEquals(atendidoPeloProprioNome(INCLUSO_IMAGEM, depois), false);
  assertEquals(atendidoPeloProprioNome(INCLUSO_TEXTO, depois), true);
  assertEquals(saidaSegueABase(flash, antes), true);
  assertEquals(saidaIncertaComBase(flash, antes), false);
  assertEquals(saidaSegueABase(flash, depois), false);
  assertEquals(saidaIncertaComBase(flash, depois), true);
  // o 3 Pro Image nunca seguiu a base (medido em 14/11/2026), com o nome antigo ou o vigente
  for (const model of ['google/gemini-3-pro-image-preview', INCLUSO_IMAGEM_DETALHE]) {
    assertEquals(saidaSegueABase({ driver: 'lovable-gateway', model }, antes), false);
    assertEquals(saidaIncertaComBase({ driver: 'lovable-gateway', model }, antes), true);
  }
  // pela chave da pessoa (GPT Image) nada disso vale: o modelo obedece ao tamanho pedido
  assertEquals(saidaIncertaComBase({ driver: 'openai', model: 'gpt-image-2.6-flare' }, depois), false);
});
