import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { generoDaDescricao } from '../../functions/_shared/genero-da-descricao.ts';

Deno.test('gênero da descrição: o que a pessoa escreveu decide a voz padrão', () => {
  // texto real do teste de 12/11/2026 (saiu com voz masculina)
  assertEquals(generoDaDescricao('mulher de 30 e poucos anos, cabelo castanho preso, camiseta verde'), 'female');
  assertEquals(generoDaDescricao('homem de 40 anos, barba curta, camisa azul'), 'male');
  assertEquals(generoDaDescricao('veterinária sorridente no consultório'), 'female');
  assertEquals(generoDaDescricao('pessoa de óculos num escritório claro'), null);
  assertEquals(generoDaDescricao(''), null);
});
