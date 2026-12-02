// O aviso de custo da tela (src/lib/slide-edit.ts, avisoDeChamadas) soma
// CHAMADAS_DE_TEXTO_DA_EDICAO; este teste confere que o código do edit-slide chama
// a IA de Texto exatamente esse número de vezes em cada passo (ES1, revisão de
// 23/11/2026: a tela dizia 3 e o pedido num slide de modelo gastava até 7).
import { assertEquals } from 'jsr:@std/assert@1';

import { CHAMADAS_DE_TEXTO_DA_EDICAO as T, TENTATIVAS_DO_DESENHO } from '../../functions/_shared/slide-camadas.ts';

const fonte = (arquivo: string) => Deno.readTextFileSync(new URL(arquivo, import.meta.url));
const INDEX = fonte('../../functions/edit-slide/index.ts');
const CAMADAS = fonte('../../functions/edit-slide/camadas.ts');

/** O corpo de uma função de topo do arquivo (do cabeçalho até a próxima função de topo). */
function corpo(texto: string, nome: string): string {
  const inicio = texto.search(new RegExp(`\\n(export )?(async )?function ${nome}\\(`));
  if (inicio < 0) throw new Error(`função ${nome} não encontrada`);
  const resto = texto.slice(inicio + 1);
  const fim = resto.slice(1).search(/\n(export )?(async )?function |\n(export )?(const|type|interface) [A-Za-z]/);
  return fim < 0 ? resto : resto.slice(0, fim + 1);
}

const vezes = (texto: string, trecho: string) => texto.split(trecho).length - 1;

Deno.test('a edição chama a IA de Texto até T.edicao vezes (o pedido e uma nova tentativa)', () => {
  for (const nome of ['desenharNaPlanta', 'candidatoNaPlanta', 'editar']) {
    assertEquals(vezes(corpo(INDEX, nome), 'await pedir('), T.edicao, nome);
  }
  // cada `pedir` é uma chamada só
  assertEquals(vezes(corpo(INDEX, 'pedidoDoDesenho'), 'chat({'), 1);
  assertEquals(vezes(corpo(INDEX, 'editar'), 'chat({'), 1);
});

Deno.test('o desenho em camadas de um slide chama a IA de Texto até T.desenho vezes', () => {
  const desenhar = corpo(CAMADAS, 'desenharUm');
  assertEquals(vezes(desenhar, 'await chat('), 1);
  assertEquals(vezes(desenhar, 'tentativa < TENTATIVAS_DO_DESENHO'), 1);
  assertEquals(T.desenho, TENTATIVAS_DO_DESENHO);
});

Deno.test('o pedido pede no máximo um desenho novo; a conferência, uma chamada e no máximo outro desenho', () => {
  assertEquals(vezes(corpo(INDEX, 'desenharNaPlanta'), 'refazerCamadas('), 1);
  const conferir = corpo(INDEX, 'conferir');
  assertEquals(vezes(conferir, 'await chat('), T.conferencia);
  assertEquals(vezes(conferir, 'refazerCamadas('), 1);
});

Deno.test('a conferência da foto é uma chamada por foto (a tela confere a foto e a segunda tentativa)', () => {
  assertEquals(vezes(corpo(INDEX, 'conferirFoto'), 'await chat('), 1);
  assertEquals(T.conferenciaDaFoto, 2);
});
