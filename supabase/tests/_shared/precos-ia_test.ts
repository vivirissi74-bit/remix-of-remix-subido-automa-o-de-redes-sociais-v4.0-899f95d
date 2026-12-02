import { assertEquals } from 'jsr:@std/assert';
import { custoDosTokens, precoImagem, precoTexto } from '../../functions/_shared/precos-ia.ts';

Deno.test('custo dos tokens pelo preço conferido', () => {
  // Sonnet 5.5: US$ 2 / US$ 10 por 1M
  assertEquals(custoDosTokens({ driver: 'anthropic', model: 'claude-sonnet-5-5' }, 1_000_000, 100_000), 3);
  assertEquals(custoDosTokens({ driver: 'lovable-gateway', model: 'x' }, 1000, 1000), null);
  assertEquals(custoDosTokens({ driver: 'openai', model: 'gpt-7-preview' }, 1000, 1000), null);
  assertEquals(precoTexto({ driver: 'openai', model: ' gpt-6-luna ' })?.saida, 0.5);
  assertEquals(precoTexto({ driver: 'anthropic', model: 'claude-sonnet-5-5-20261101' })?.entrada, 2);
  assertEquals(precoImagem({ driver: 'xai', model: 'grok-imagine-image-2.0' }), 0.04);
  assertEquals(precoImagem({ driver: 'openai', model: 'gpt-image-2.6-flare' }), null);
});
