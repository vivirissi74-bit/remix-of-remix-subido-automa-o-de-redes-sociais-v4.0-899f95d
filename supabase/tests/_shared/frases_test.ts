// IA3 (revisão de 23/11/2026): a quebra em frases cortava número, preço e
// endereço ("Em 2024, 1.200 empresas" virava "1." + "200 empresas"). Frase só
// termina em pontuação seguida de espaço (ou do fim) e de algo que não seja
// letra minúscula; nunca dentro de [VERIFICAR: …] nem depois de abreviação.

import { assertEquals } from 'jsr:@std/assert@1';

import { clampToSentence, packIntoUnits, splitInHalf, splitSentences } from '../../functions/_shared/adapters/base.ts';
import { linkedinPostAdapter } from '../../functions/_shared/adapters/linkedin-post.ts';
import type { CoreContent } from '../../functions/_shared/types.ts';

Deno.test('número com ponto de milhar, preço e endereço ficam inteiros', () => {
  assertEquals(splitSentences('Em 2024, 1.200 empresas cresceram. Depois veio a queda.'), [
    'Em 2024, 1.200 empresas cresceram.',
    'Depois veio a queda.',
  ]);
  assertEquals(splitSentences('O plano custa R$ 2.900 por mês. Cancele quando quiser.'), [
    'O plano custa R$ 2.900 por mês.',
    'Cancele quando quiser.',
  ]);
  assertEquals(splitSentences('Acesse www.exemplo.com.br para saber mais. Depois volte aqui.'), [
    'Acesse www.exemplo.com.br para saber mais.',
    'Depois volte aqui.',
  ]);
  // endereço no fim da frase: o ponto final é fim de frase
  assertEquals(splitSentences('Tudo em exemplo.com.br. Leia hoje.'), ['Tudo em exemplo.com.br.', 'Leia hoje.']);
  // decimal com ponto e hora também
  assertEquals(splitSentences('A nota subiu de 4.5 para 4.8 em um mês.'), ['A nota subiu de 4.5 para 4.8 em um mês.']);
});

Deno.test('abreviações comuns em português não terminam a frase', () => {
  assertEquals(splitSentences('O Dr. Silva atende às 9h. A Sra. Ana confirma.'), [
    'O Dr. Silva atende às 9h.',
    'A Sra. Ana confirma.',
  ]);
  assertEquals(splitSentences('Fica na Av. Paulista, nº 1.000. Chegue cedo.'), [
    'Fica na Av. Paulista, nº 1.000.',
    'Chegue cedo.',
  ]);
  assertEquals(splitSentences('Veja o art. 5 da lei e a pág. 12 do guia. Depois decida.'), [
    'Veja o art. 5 da lei e a pág. 12 do guia.',
    'Depois decida.',
  ]);
  assertEquals(splitSentences('O Prof. Carlos e a Profa. Lia, p. ex., ensinam isso. Fim.'), [
    'O Prof. Carlos e a Profa. Lia, p. ex., ensinam isso.',
    'Fim.',
  ]);
  // depois de ponto vem minúscula: não é começo de frase
  assertEquals(splitSentences('Pensei... talvez não. Mas fui.'), ['Pensei... talvez não.', 'Mas fui.']);
});

Deno.test('[VERIFICAR: …] é uma peça só, mesmo com ponto dentro', () => {
  assertEquals(splitSentences('Cresceu [VERIFICAR: 30%. Fonte?] no ano. Depois caiu.'), [
    'Cresceu [VERIFICAR: 30%. Fonte?] no ano.',
    'Depois caiu.',
  ]);
});

Deno.test('o que já saía certo continua igual', () => {
  assertEquals(splitSentences('Primeira. Segunda! Terceira? Quarta'), ['Primeira.', 'Segunda!', 'Terceira?', 'Quarta']);
  assertEquals(splitSentences('Linha um\nLinha dois'), ['Linha um', 'Linha dois']);
  assertEquals(splitSentences('Uau!!! Que coisa.'), ['Uau!!!', 'Que coisa.']);
  // frase que começa com número, aspas ou emoji continua sendo frase nova
  assertEquals(splitSentences('O mercado mudou. 7 em cada 10 empresas sentiram.'), [
    'O mercado mudou.',
    '7 em cada 10 empresas sentiram.',
  ]);
  assertEquals(splitSentences('Pare. 🚀 Comece já.'), ['Pare.', '🚀 Comece já.']);
  assertEquals(splitSentences('Vamos lá!🚀 Agora comece.'), ['Vamos lá!', '🚀 Agora comece.']);
  // número no fim de uma frase e no começo da outra, com espaço: duas frases
  assertEquals(splitSentences('O mercado cresceu 12% em 2024. 7 em cada 10 empresas sentiram.'), [
    'O mercado cresceu 12% em 2024.',
    '7 em cada 10 empresas sentiram.',
  ]);
  assertEquals(splitSentences('O ticket subiu para R$ 480. 3 em cada 4 clientes voltaram.'), [
    'O ticket subiu para R$ 480.',
    '3 em cada 4 clientes voltaram.',
  ]);
  // abreviação que costuma fechar a frase fecha
  assertEquals(splitSentences('Voltei com meu ex. Ele mudou.'), ['Voltei com meu ex.', 'Ele mudou.']);
  assertEquals(splitSentences('Quem joga é Neymar Jr. Ele decide.'), ['Quem joga é Neymar Jr.', 'Ele decide.']);
  assertEquals(splitSentences(''), []);
  assertEquals(splitSentences('   '), []);
});

Deno.test('aspas e parênteses que fecham a frase ficam com ela', () => {
  // antes: 'Ele disse "vai.' + '" Depois foi.' (a aspa ia para a frase seguinte)
  assertEquals(splitSentences('Ele disse "vai." Depois foi.'), ['Ele disse "vai."', 'Depois foi.']);
  assertEquals(splitSentences('Faça o teste (leva 1 min.) Depois conte.'), ['Faça o teste (leva 1 min.)', 'Depois conte.']);
});

Deno.test('carrossel de reserva e stories: o número não se parte entre slides', () => {
  assertEquals(packIntoUnits('Em 2024, 1.200 empresas cresceram. O plano custa R$ 2.900 por mês.', 40), [
    'Em 2024, 1.200 empresas cresceram.',
    'O plano custa R$ 2.900 por mês.',
  ]);
  // uma frase só, com número: divide por palavra, nunca no ponto do milhar
  assertEquals(splitInHalf('Em 2024, 1.200 empresas cresceram.'), ['Em 2024, 1.200', 'empresas cresceram.']);
  assertEquals(splitInHalf('Custa R$ 2.900. Vale a pena.'), ['Custa R$ 2.900.', 'Vale a pena.']);
});

Deno.test('corte por frase não para no ponto de um número', () => {
  // antes: "Em 2024, 1." (o ponto do milhar parecia fim de frase); sem frase inteira
  // no limite, corta por palavra com reticência
  assertEquals(clampToSentence('Em 2024, 1.200 empresas cresceram muito rápido no Brasil inteiro', 14), 'Em 2024,…');
  // antes: "Acesse exemplo.com."
  assertEquals(clampToSentence('Primeira frase curta. Segunda frase bem mais comprida que o limite.', 30), 'Primeira frase curta.');
  assertEquals(clampToSentence('Crescemos 12% em 2024. 7 em cada 10 clientes renovaram o contrato.', 30), 'Crescemos 12% em 2024.');
  assertEquals(clampToSentence('Acesse exemplo.com.br e veja tudo o que mudou hoje', 30), 'Acesse exemplo.com.br e veja…');
});

Deno.test('LinkedIn: a lista e o texto saem com o número inteiro', () => {
  const blocos = ['Gancho', 'Gancho', 'Gancho', 'Contexto.', 'Virada.', 'Em 2024, 1.200 empresas cresceram. O plano custa R$ 2.900. Veja www.exemplo.com.br hoje.', 'Moral.', 'CTA.'];
  const core = {
    idea: 'Ideia',
    hook: { visual: '', written: 'Gancho forte.' },
    funnel_blocks: blocos.map((content, i) => ({ layer: i + 1, name: `Camada ${i + 1}`, content })),
    proof: { claim: '', context_item_id: null },
    verify_flags: [],
    cta: '',
    image_brief: null,
  } as unknown as CoreContent;
  const adaptado = linkedinPostAdapter.structure(core) as { blocks: { lista: string[] }; text: string };
  assertEquals(adaptado.blocks.lista, [
    'Em 2024, 1.200 empresas cresceram.',
    'O plano custa R$ 2.900.',
    'Veja www.exemplo.com.br hoje.',
  ]);
  assertEquals(adaptado.text.includes('• Em 2024, 1.200 empresas cresceram.\n• O plano custa R$ 2.900.\n• Veja www.exemplo.com.br hoje.'), true);
});
