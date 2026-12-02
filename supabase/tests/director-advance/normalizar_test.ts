// Testes das cenas normalizadas da montagem (director-advance/normalizar.ts).
//   bunx deno test --allow-read supabase/tests/director-advance/normalizar_test.ts
import { assertEquals } from 'jsr:@std/assert@1';
import { foraDepoisDeNormalizar, marcarNormalizada, type NormalizadasDaMontagem } from '../../functions/director-advance/normalizar.ts';

const cena = (n: number) => `director/j/montagem/cena-${n}.mp4`;
const norm = (n: number) => `director/j/montagem/cena-${n}-norm.mp4`;

Deno.test('normalização que falhou: a cena não fica marcada e a junção normaliza de novo, não para', () => {
  // o envio não marca; a normalização falhou: nada guardado, o clipe é o montado
  const srv: NormalizadasDaMontagem = {};
  assertEquals(foraDepoisDeNormalizar(srv, [2], () => cena(2)), []);
  // guardou o clipe normalizado: agora conta, e se ainda sair fora a montagem para
  marcarNormalizada(srv, 2);
  marcarNormalizada(srv, 2);
  assertEquals(srv.normalizadas, [2]);
  assertEquals(foraDepoisDeNormalizar(srv, [2], () => norm(2)), [2]);
});

Deno.test('lista gravada no envio por job de antes (normalização falhou): não trava a junção', () => {
  const srv: NormalizadasDaMontagem = { normalizadas: [2, 4] };
  const clipes: Record<number, string> = { 2: cena(2), 4: norm(4) };
  assertEquals(foraDepoisDeNormalizar(srv, [2, 4], (s) => clipes[s]), [4]);
  assertEquals(foraDepoisDeNormalizar(srv, [3], (s) => clipes[s]), []);
});
