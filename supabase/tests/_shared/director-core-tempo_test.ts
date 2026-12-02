// Testes puros do tempo do vídeo de cenas (17/11/2026): as unidades esticam até o tempo pedido,
// o aviso quando o modelo não chega lá e o piso da fala que o roteirista recebe.
//   npx -y deno@2.1.4 test --no-lock supabase/tests/_shared/director-core-tempo_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';

import {
  briefTrazFala, cenasFaltamDoTempo, type DirectorPlanShot, duracoesNoTempo, faixaDaFala, mensagensDoPlano,
  palavrasDaFala, palavrasMinimasDaFala, pedidoDeNovaVersao, PISO_DA_FALA, versaoMaisFiel,
} from '../../functions/_shared/director-core.ts';

const SEEDANCE = { min: 4, max: 15 };
const soma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ── duracoesNoTempo ──────────────────────────────────────────────────────────

Deno.test('duracoesNoTempo: o caso real do remix (20 s pedidos, unidades de 4 + 5 + 4 s) sai com 20 s', () => {
  const antes = [4, 5, 4];
  const depois = duracoesNoTempo(antes, 20, SEEDANCE);
  assertEquals(depois, [7, 7, 6]);
  assertEquals(soma(depois), 20);
  depois.forEach((d, i) => {
    assert(d >= antes[i], `a unidade ${i} encolheu`);
    assert(d <= SEEDANCE.max, `a unidade ${i} passou do teto`);
  });
  // equilibrado: a diferença entre a mais longa e a mais curta é de no máximo 1 s
  assert(Math.max(...depois) - Math.min(...depois) <= 1);
  assertEquals(antes, [4, 5, 4]); // a entrada não muda
});

Deno.test('duracoesNoTempo: soma no alvo, acima dele ou a 1 s dele fica igual', () => {
  assertEquals(duracoesNoTempo([7, 7, 6], 20, SEEDANCE), [7, 7, 6]);
  assertEquals(duracoesNoTempo([10, 12], 15, SEEDANCE), [10, 12]);
  assertEquals(duracoesNoTempo([6, 6, 7], 20, SEEDANCE), [6, 6, 7]); // 19 s: dentro de 1 s
  assertEquals(duracoesNoTempo([6, 6, 7], 19.9, SEEDANCE), [6, 6, 7]);
  // 19 s para 20,4 pedidos passa de 1 s: estica até o alvo arredondado (20)
  assertEquals(duracoesNoTempo([6, 6, 7], 20.4, SEEDANCE), [7, 6, 7]);
});

Deno.test('duracoesNoTempo: sem alvo válido fica igual', () => {
  for (const alvo of [undefined, null, 0, -5, NaN, Infinity, 'abc', '']) {
    assertEquals(duracoesNoTempo([4, 5, 4], alvo, SEEDANCE), [4, 5, 4], String(alvo));
  }
  assertEquals(duracoesNoTempo([], 20, SEEDANCE), []);
  // alvo em texto numérico (vem do brief em JSON) vale como número
  assertEquals(soma(duracoesNoTempo([4, 5, 4], '20', SEEDANCE)), 20);
});

Deno.test('duracoesNoTempo: nunca passa do teto do modelo; todas no teto, para ali', () => {
  assertEquals(duracoesNoTempo([5, 5, 5], 20, { min: 5, max: 5 }), [5, 5, 5]);
  // parte no teto: o resto recebe o que falta, sem passar dele
  assertEquals(duracoesNoTempo([4, 5, 4], 20, { min: 4, max: 6 }), [6, 6, 6]);
  // unidade que já vem acima do teto (não acontece no motor) não encolhe nem cresce
  assertEquals(duracoesNoTempo([4, 8, 4], 20, { min: 4, max: 6 }), [6, 8, 6]);
});

Deno.test('duracoesNoTempo: empate vai para a de menor índice; modelo de blocos fecha no bloco', () => {
  assertEquals(duracoesNoTempo([4, 4, 4], 14, SEEDANCE), [5, 5, 4]);
  // Veo (4/6/8): 3 cenas = 18 s na tela; falas curtas chegam a 6 + 6 + 6
  assertEquals(duracoesNoTempo([4, 5, 4], 18, { min: 4, max: 8 }), [6, 6, 6]);
});

Deno.test('duracoesNoTempo: modelo de blocos anda de bloco em bloco e nunca cobra mais que o pedido', () => {
  const RUNWAY = { min: 5, max: 10, durations: [5, 10] };
  const VEO = { min: 4, max: 8, durations: [4, 6, 8] };
  const cobrado = (durs: number[], caps: { durations: number[] }) =>
    soma(durs.map((d) => caps.durations.find((v) => v >= d) ?? Math.max(...caps.durations)));
  // Runway, 4 cenas de 5 s pedidas (20 s), o roteiro juntou duas: 3 trechos
  const r = duracoesNoTempo([4, 4, 4], 20, RUNWAY);
  assertEquals(r, [10, 5, 5]);
  assertEquals(cobrado(r, RUNWAY), 20);
  // 18 s no Runway com 3 trechos: 10 + 5 + 5 passaria; fica em 15 e a trava avisa
  assertEquals(duracoesNoTempo([4, 4, 4], 18, RUNWAY), [5, 5, 5]);
  // Veo, 18 s em 3 trechos de fala curta: 6 + 6 + 6, nunca 8 + 6 + 6
  assertEquals(duracoesNoTempo([4, 5, 4], 18, VEO), [6, 6, 6]);
  assertEquals(duracoesNoTempo([7, 4, 4], 18, VEO), [8, 6, 4]);
  // todo valor devolvido é um bloco aceito, e o cobrado nunca passa do pedido quando estica
  let semente = 11;
  const aleatorio = (n: number) => ((semente = (semente * 48271) % 2147483647) % n);
  for (let caso = 0; caso < 300; caso++) {
    const caps = [RUNWAY, VEO][aleatorio(2)];
    const durs = Array.from({ length: 1 + aleatorio(5) }, () => caps.min + aleatorio(caps.max - caps.min + 1));
    const alvo = 4 + aleatorio(60);
    const antes = cobrado(durs, caps);
    const depois = duracoesNoTempo(durs, alvo, caps);
    if (antes >= alvo - 1) {
      assertEquals(depois, durs);
      continue;
    }
    for (const d of depois) assert(caps.durations.includes(d), `${d} fora de ${caps.durations}`);
    assert(cobrado(depois, caps) <= Math.max(antes, Math.round(alvo)), `${durs} → ${depois} (${alvo} s)`);
    depois.forEach((d, i) => assert(d >= durs[i]));
  }
});

Deno.test('duracoesNoTempo: determinística, sem encolher nem passar do teto em nenhuma entrada', () => {
  let semente = 7;
  const aleatorio = (n: number) => {
    semente = (semente * 48271) % 2147483647;
    return semente % n;
  };
  for (let caso = 0; caso < 500; caso++) {
    const caps = { min: 3 + aleatorio(3), max: 6 + aleatorio(25) };
    const durs = Array.from({ length: 1 + aleatorio(8) }, () => caps.min + aleatorio(caps.max - caps.min + 1));
    const alvo = aleatorio(120);
    const a = duracoesNoTempo(durs, alvo, caps);
    const b = duracoesNoTempo(durs, alvo, caps);
    assertEquals(a, b);
    assertEquals(a.length, durs.length);
    a.forEach((d, i) => {
      assert(d >= durs[i] && d <= caps.max && Number.isInteger(d), JSON.stringify({ durs, alvo, caps, a }));
    });
    const s = soma(durs);
    if (alvo <= 0 || s >= alvo - 1) assertEquals(a, durs);
    else assertEquals(soma(a), Math.min(Math.round(alvo), caps.max * durs.length));
  }
});

// ── cenasFaltamDoTempo ───────────────────────────────────────────────────────

Deno.test('cenasFaltamDoTempo: o modelo não chega ao tempo pedido, para antes de pagar e explica', () => {
  assertEquals(
    cenasFaltamDoTempo(15, 20, 5),
    'O vídeo vai sair com 15 s e você pediu 20 s: este modelo faz trechos de até 5 s. Nada das cenas foi gerado ' +
      'ainda. Para seguir com o vídeo mais curto, clique em "Retomar produção"; para chegar ao tempo, crie de ' +
      'novo com outra duração, mais cenas ou outro modelo.',
  );
  // modelo de blocos e roteiro que juntou cenas: a frase diz os dois
  assertStringIncludes(
    cenasFaltamDoTempo(15, 18, 10, { duracoes: [10, 5], juntou: true })!,
    'este modelo só faz trechos de 5 ou 10 s, e o roteiro juntou cenas num mesmo trecho.',
  );
  // a 1 s do pedido ou acima dele: sem aviso
  assertEquals(cenasFaltamDoTempo(19, 20, 15), null);
  assertEquals(cenasFaltamDoTempo(20, 20, 15), null);
  assertEquals(cenasFaltamDoTempo(25, 20, 15), null);
  assert(cenasFaltamDoTempo(18.9, 20, 15)?.startsWith('O vídeo vai sair com 19 s e você pediu 20 s'));
  // sem tempo pedido, nada a conferir
  assertEquals(cenasFaltamDoTempo(15, undefined, 5), null);
  assertEquals(cenasFaltamDoTempo(15, 0, 5), null);
  assertEquals(cenasFaltamDoTempo(0, 20, 5), null);
});

Deno.test('tempo: as unidades no teto e a frase de faltar contam a mesma história', () => {
  const durs = duracoesNoTempo([5, 5, 5], 20, { min: 5, max: 5 });
  assert(cenasFaltamDoTempo(soma(durs), 20, 5)?.includes('15 s e você pediu 20 s'));
  // esticada até o alvo: nada a avisar
  assertEquals(cenasFaltamDoTempo(soma(duracoesNoTempo([4, 5, 4], 20, SEEDANCE)), 20, SEEDANCE.max), null);
});

// ── piso da fala ─────────────────────────────────────────────────────────────

Deno.test('palavrasMinimasDaFala: 80% do teto, null sem alvo', () => {
  assertEquals(PISO_DA_FALA, 0.8);
  assertEquals(palavrasDaFala(20, 5), 33);
  assertEquals(palavrasMinimasDaFala(20, 5), 26);
  assertEquals(palavrasMinimasDaFala(12, 3), 15); // teto 19
  assertEquals(palavrasMinimasDaFala(undefined, 5), null);
  assertEquals(palavrasMinimasDaFala(0, 5), null);
});

Deno.test('briefTrazFala: aspas com 2 palavras ou mais, ou rótulo de fala', () => {
  const sim: Record<string, unknown>[] = [
    { smp: 'Abra com "Seu cachorro merece um banho" e mostre o resultado' },
    { roteiro: '0-4s: "Bom dia"' },
    { smp: 'A frase “Promoção de verão chegou” no começo' },
    { smp: 'Termine com «Chama no direct»' },
    { smp: 'Narração: o banho deixa o pelo macio' },
    { smp: 'NARRACAO: banho em casa' },
    { smp: 'locução: chegou o verão' },
    { smp: 'Cena 1. Fala 2: venha conhecer' },
    { smp: 'O tutor diz: agora sim' },
    { mandatorios: ['dizer "frete grátis hoje"'] },
    { cta: 'Fala: chama no direct' },
    { smp: 'No fim, diga: chama no direct' },
    { smp: 'Locutor: o verão chegou' },
    { smp: 'VO: banho em casa' },
  ];
  for (const b of sim) assertEquals(briefTrazFala(b), true, JSON.stringify(b));
  const nao: Record<string, unknown>[] = [
    {},
    { smp: 'banho de cachorro, tom leve', duracao_alvo_s: 20 },
    { smp: 'Vídeo do curso "Lumi" para nutricionistas' },
    { smp: 'Use a marca “Zeta” e o produto «Lumi»' },
    { smp: 'a fala é curta e o tom é leve' },
    { smp: 'quero falar: banho' },
    { smp: 'Ele disse: oi' },
    { smp: 'viagem para Cádiz: praia' },
    { smp: 'aspas vazias "" e " "' },
    { duracao_alvo_s: 20, identity_id: 'a1b2', engine: 'replicate', model_id: 'bytedance/seedance-2.0' },
  ];
  for (const b of nao) assertEquals(briefTrazFala(b), false, JSON.stringify(b));
});

const linhaDaDuracao = (brief: Record<string, unknown>, n: number) =>
  mensagensDoPlano(brief, n)[1].content.split('\n').find((l) => l.startsWith('DURAÇÃO:'));

Deno.test('mensagensDoPlano: sem fala da pessoa, a linha da duração traz o mínimo e o teto', () => {
  assertEquals(
    linhaDaDuracao({ smp: 'banho de cachorro', duracao_alvo_s: 20 }, 5),
    'DURAÇÃO: o vídeo tem 20 s no total. A fala de TODOS os shots somada fica entre 26 e 33 palavras (cerca ' +
      'de 2,2 palavras por segundo de fala): fala curta demais deixa a cena em silêncio. NENHUM shot passa de 6 ' +
      'palavras: cada cena dura a parte dela do tempo, e a fala longa numa cena só estica o vídeo. É a fala que ' +
      'define o tamanho do vídeo: passe disso e o vídeo fica mais longo e mais caro.',
  );
});

Deno.test('mensagensDoPlano: com fala da pessoa, só o teto, e a fala dela entra como está', () => {
  assertEquals(
    linhaDaDuracao({ ideia: 'padaria', duracao_alvo_s: 12, roteiro: '0-4s: "Bom dia"' }, 3),
    'DURAÇÃO: o vídeo tem 12 s no total. A fala de TODOS os shots somada cabe em no máximo 19 palavras, e ' +
      'NENHUM shot passa de 6 palavras: cada cena dura a parte dela do tempo, e a fala longa numa cena só ' +
      'estica o vídeo. É a fala que define o tamanho do vídeo: passe disso e o vídeo fica mais longo e mais ' +
      'caro. As falas escritas no brief entram como estão, mesmo que fiquem abaixo disso.',
  );
  // sem tempo pedido, sem linha da duração
  assertEquals(linhaDaDuracao({ smp: 'banho' }, 5), undefined);
});

// ── a segunda tentativa do roteirista e a escolha entre as versões ───────────

/** Plano de teste: um shot por item, com N palavras de fala; `pessoa` marca with_character. */
function plano(falas: number[], pessoa: boolean[] = []): { shots: DirectorPlanShot[] } {
  return {
    shots: falas.map((n, i) => ({
      idx: i + 1, role: 'hook' as const, speech: Array.from({ length: n }, () => 'pa').join(' '), scale: 'MEDIO', angle: 'eye level',
      with_character: pessoa[i] === true, keyframe_prompt: 'k', motion_prompt: 'm', sequence_group: 0,
    })),
  };
}

const SEM_FALA = { smp: 'banho de cachorro', duracao_alvo_s: 20 };
const COM_FALA = { smp: 'Abra com "Seu cachorro merece um banho"', duracao_alvo_s: 20 };

Deno.test('faixaDaFala: piso só sem fala da pessoa', () => {
  assertEquals(faixaDaFala(SEM_FALA, 5), { piso: 26, teto: 33, porCena: 6 });
  assertEquals(faixaDaFala(COM_FALA, 5), { piso: null, teto: 33, porCena: 6 });
  assertEquals(faixaDaFala({ smp: 'x' }, 5), { piso: null, teto: null, porCena: null });
});

Deno.test('pedidoDeNovaVersao: fala curta demais para o tempo pede outra versão (caso real, 16 palavras em 20 s)', () => {
  const curta = plano([4, 3, 3, 3, 3]); // 16 palavras: abaixo de 75% do piso (19,5)
  assertEquals(
    pedidoDeNovaVersao(SEM_FALA, 5, curta),
    'A versão anterior teve 16 palavras de fala; o vídeo tem 20 s e ficaria em silêncio. Reescreva com entre 26 e ' +
      '33 palavras no total, no máximo 6 por shot.\n',
  );
  // a partir de 75% do piso, serve
  assertEquals(pedidoDeNovaVersao(SEM_FALA, 5, plano([4, 4, 4, 4, 4])), '');
  // fala da pessoa no brief: curta não pede outra versão
  assertEquals(pedidoDeNovaVersao(COM_FALA, 5, curta), '');
  // sem tempo pedido: nada a medir
  assertEquals(pedidoDeNovaVersao({ smp: 'x' }, 5, curta), '');
});

Deno.test('pedidoDeNovaVersao: passou do teto e apresentador ausente seguem como antes', () => {
  assertEquals(
    pedidoDeNovaVersao(SEM_FALA, 5, plano([8, 8, 8, 8, 8])), // 40 > 33 × 1,1
    'A versão anterior teve 40 palavras de fala, 8 no shot mais longo. Reescreva com no máximo 33 no total e 6 por shot.\n',
  );
  // um shot muito falado: limite max(6 + 3, 9) = 9
  assert(pedidoDeNovaVersao(SEM_FALA, 5, plano([10, 5, 5, 5, 5])).startsWith('A versão anterior teve 30 palavras de fala, 10 no'));
  assertEquals(pedidoDeNovaVersao(SEM_FALA, 5, plano([9, 5, 5, 5, 5])), '');
  const apresentador = { ...SEM_FALA, identity_id: 'a1b2' };
  const semEle = pedidoDeNovaVersao(apresentador, 5, plano([4, 3, 3, 3, 3]));
  assert(semEle.startsWith('A versão anterior teve 16 palavras de fala; o vídeo tem 20 s'));
  assert(semEle.endsWith('Ele precisa aparecer em pelo menos um (with_character=true), onde o pedido fizer mais sentido.\n'));
  assertEquals(pedidoDeNovaVersao(apresentador, 5, plano([6, 6, 6, 6, 6], [true])), '');
});

Deno.test('versaoMaisFiel: com piso, a mais perto da faixa; sem piso, a menos falada', () => {
  const p16 = plano([4, 3, 3, 3, 3]);
  const p30 = plano([6, 6, 6, 6, 6]);
  const p36 = plano([8, 7, 7, 7, 7]);
  const p40 = plano([8, 8, 8, 8, 8]);
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p16, p30), p30); // 10 abaixo × dentro
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p30, p40), p30); // dentro × 7 acima
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p16, p36), p36); // 10 abaixo × 3 acima
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p30, plano([7, 6, 6, 6, 5])), p30); // empate: fica o plano
  // o shot muito falado também pesa: 27 palavras com um shot de 15 (6 acima do limite 9) perde de 22 (4 abaixo)
  const p22 = plano([5, 5, 4, 4, 4]);
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p22, plano([15, 3, 3, 3, 3])), p22);
  // fala da pessoa ou sem tempo: o critério de antes, a menos falada
  assertEquals(versaoMaisFiel(COM_FALA, 5, p16, p30), p16);
  assertEquals(versaoMaisFiel({ smp: 'x' }, 5, p30, p16), p16);
  // menos shots ou nada: fica o plano
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p16, plano([7, 7, 7, 7])), p16);
  assertEquals(versaoMaisFiel(SEM_FALA, 5, p16, undefined), p16);
  // sem o apresentador prometido é a pior de todas, mesmo dentro da faixa
  const apresentador = { ...SEM_FALA, identity_id: 'a1b2' };
  const comEle = plano([4, 3, 3, 3, 3], [true]);
  assertEquals(versaoMaisFiel(apresentador, 5, comEle, p30), comEle);
  assertEquals(versaoMaisFiel(apresentador, 5, p30, comEle), comEle);
});

Deno.test('roteirista: o "sem logo no plano 1" fixo das telas não chega a ele; o resto dos mandatórios sim', () => {
  const brief = { smp: 'Comercial de moto mostrando a logo', duracao_alvo_s: 20, mandatorios: ['sem logo no plano 1', 'sem texto legível em cena'] };
  const pedido = mensagensDoPlano(brief, 5)[1].content;
  assertFalse(/sem logo no plano 1/i.test(pedido), pedido);
  assertStringIncludes(pedido, 'sem texto legível em cena');
  // só o item fixo: a lista some do pedido
  assertFalse(mensagensDoPlano({ ...brief, mandatorios: ['sem logo no plano 1'] }, 5)[1].content.includes('mandatorios'));
  // o que a pessoa pediu fica
  assertStringIncludes(mensagensDoPlano(brief, 5)[1].content, 'mostrando a logo');
});

