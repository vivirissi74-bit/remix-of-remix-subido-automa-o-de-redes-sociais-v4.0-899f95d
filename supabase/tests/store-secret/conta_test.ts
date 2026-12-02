import { assertEquals } from 'jsr:@std/assert@1';
import { avisoDaConta, conferir, type Item } from '../../functions/store-secret/conta.ts';

const item = (id: string, ref: string, marcado = false): Item => ({ id, nome: `n${id}`, ref, marcado });

Deno.test('separa o que sumiu do que voltou; dúvida não marca nada', async () => {
  const respostas: Record<string, boolean | null> = { a: true, b: false, c: null };
  const { sumiram, voltaram } = await conferir(
    [item('1', 'a'), item('2', 'b'), item('3', 'c'), item('4', 'a', true), item('5', 'c', true)],
    async (ref) => respostas[ref],
  );
  assertEquals(sumiram.map((s) => s.id), ['2']);
  assertEquals(voltaram.map((s) => s.id), ['4']);
});

Deno.test('a mesma voz em dois lugares é consultada uma vez', async () => {
  let chamadas = 0;
  await conferir([item('1', 'x'), item('2', 'x')], async () => {
    chamadas++;
    return false;
  });
  assertEquals(chamadas, 1);
});

Deno.test('aviso: nada sumiu é null; mais de 3 nomes resume', () => {
  assertEquals(avisoDaConta('HeyGen', 'Faça X.', []), null);
  assertEquals(
    avisoDaConta('HeyGen', 'Faça X.', ['Ana', 'Bia', 'Ana']),
    'Chave salva, mas não estão nesta conta da HeyGen: Ana, Bia. Faça X.',
  );
  assertEquals(
    avisoDaConta('ElevenLabs', 'Faça X.', ['a', 'b', 'c', 'd', 'e']),
    'Chave salva, mas não estão nesta conta da ElevenLabs: a, b, c e mais 2. Faça X.',
  );
});
