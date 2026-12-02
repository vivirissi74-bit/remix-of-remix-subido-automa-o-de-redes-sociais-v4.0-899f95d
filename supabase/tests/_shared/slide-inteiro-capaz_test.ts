import { assert, assertEquals } from 'jsr:@std/assert@1';

import { imagemAceitaReferencia, type ProviderConfig } from '../../functions/_shared/llm.ts';
import { INCLUSO_IMAGEM, INCLUSO_IMAGEM_DETALHE } from '../../functions/_shared/modelos-inclusos.ts';
import { motivoSemSlideInteiro, slideInteiroCapaz } from '../../functions/_shared/slide-inteiro-capaz.ts';

const HOJE = new Date('2026-11-24T12:00:00Z');

// 24/11/2026 (exigência do Samuel): com modelo de referência, toda IA de imagem que cria a
// partir de uma imagem de referência cria o slide como imagem; o portão é a capacidade.

Deno.test('slideInteiroCapaz: todo Gemini de imagem pelo gateway incluso faz (3 Pro e 2.5 Flash)', () => {
  for (const model of [INCLUSO_IMAGEM_DETALHE, INCLUSO_IMAGEM, 'google/gemini-3-pro-image-preview', ' Google/Gemini-3-Pro-Image ', 'gemini-2.5-flash-image']) {
    assert(slideInteiroCapaz({ driver: 'lovable-gateway', model }, HOJE), model);
  }
});

Deno.test('slideInteiroCapaz: GPT Image pela chave da OpenAI faz', () => {
  assert(slideInteiroCapaz({ driver: 'openai', model: 'gpt-image-2' }, HOJE));
  assert(slideInteiroCapaz({ driver: 'openai', model: 'gpt-image-1.5' }, HOJE));
});

Deno.test('slideInteiroCapaz: sem configuração vale o padrão do servidor (um Gemini de imagem)', () => {
  for (const cfg of [null, undefined, { driver: 'lovable-gateway', model: '' }, { driver: 'lovable-gateway', model: '   ' }]) {
    assertEquals(slideInteiroCapaz(cfg, HOJE), true, JSON.stringify(cfg));
  }
});

Deno.test('slideInteiroCapaz: modelo que não cria a partir de outra imagem não faz', () => {
  for (const cfg of [
    { driver: 'openai', model: 'dall-e-3' },
    { driver: 'openai', model: 'google/gemini-3-pro-image' },
    { driver: 'xai', model: 'grok-imagine-image' },
    { driver: 'anthropic', model: 'claude-opus-5-5' },
    { driver: 'lovable-gateway', model: 'openai/gpt-image-1' },
  ]) {
    assertEquals(slideInteiroCapaz(cfg, HOJE), false, JSON.stringify(cfg));
  }
});

Deno.test('slideInteiroCapaz é a mesma regra de imagemAceitaReferencia (o servidor exige as duas)', () => {
  const casos: ProviderConfig[] = [
    { driver: 'lovable-gateway', model: INCLUSO_IMAGEM },
    { driver: 'lovable-gateway', model: INCLUSO_IMAGEM_DETALHE },
    { driver: 'lovable-gateway', model: 'openai/gpt-image-1' },
    { driver: 'openai', model: 'gpt-image-2' },
    { driver: 'openai', model: 'dall-e-3' },
    { driver: 'xai', model: 'grok-imagine-image' },
  ] as ProviderConfig[];
  for (const cfg of casos) assertEquals(slideInteiroCapaz(cfg, HOJE), imagemAceitaReferencia(cfg), JSON.stringify(cfg));
});

Deno.test('motivoSemSlideInteiro: frase só quando não faz, sem um modelo como condição, e leva a Ajustes › IA', () => {
  assertEquals(motivoSemSlideInteiro({ driver: 'lovable-gateway', model: INCLUSO_IMAGEM }, HOJE), null);
  assertEquals(motivoSemSlideInteiro({ driver: 'openai', model: 'gpt-image-2' }, HOJE), null);
  const frase = motivoSemSlideInteiro({ driver: 'xai', model: 'grok-imagine-image' }, HOJE);
  assert(frase?.includes('Ajustes › IA'), String(frase));
  assert(frase?.includes('GPT Image') && frase.includes('Gemini'), String(frase));
  assert(!frase?.includes('3 Pro'), String(frase));
});
