// Testes puros do roteirista do Diretor: contexto do brief e prompt da trilha.
//   npx -y deno@2.1.4 test --no-lock supabase/tests/_shared/director-core_test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { LlmError } from '../../functions/_shared/llm.ts';
import { faixaIdealDe, FICHAS } from '../../functions/_shared/fichas-de-video.ts';
import { tetoDoTextoNoEnvio } from '../../functions/_shared/prompt-de-cena.ts';

import {
  bedPrompt, cenasPassamDoTempo, clipTtsText, falaPassouDoTempo, faltaOApresentador, instrucaoDaFaixaNoPlano, keyframeEngine, maiorFalaDoPlano, mensagensDoPlano, palavrasDaFala, palavrasNoPlano, palavrasPorCena, plannerContext, PLAN_SCHEMA, PLANO_MAX_TOKENS, respostaCortadaErro,
} from '../../functions/_shared/director-core.ts';

Deno.test('contexto do planner: objetivo, público e tom reais, sem os ausentes', () => {
  assertEquals(
    plannerContext({ objetivo: 'Vender o curso', publico: 'nutricionistas', tom: 'leve' }),
    'CONTEXTO DO VÍDEO (oriente mundo, pessoas e linguagem por isto):\n' +
      '- Objetivo: Vender o curso\n- Público: nutricionistas\n- Tom: leve\n\n',
  );
  const soTom = plannerContext({ objetivo: '  ', publico: '', tom: 'sóbrio,\n direto' });
  assertEquals(soTom, 'CONTEXTO DO VÍDEO (oriente mundo, pessoas e linguagem por isto):\n- Tom: sóbrio, direto\n\n');
  assertEquals(plannerContext({}), '');
  assertEquals(plannerContext({ objetivo: 42 }), '');
});

Deno.test('trilha: neutra, do tema e do tom; sem nada, genérica', () => {
  const p = bedPrompt('Consultório de nutrição', 'acolhedor');
  assert(p.startsWith('Subtle background ambience for a short video about: Consultório de nutrição. Mood: acolhedor.'));
  assert(!/industrial|machinery|factory/i.test(p));
  assert(p.includes('No music, no voices'));
  assertEquals(
    bedPrompt(undefined, ''),
    'Subtle neutral room tone ambience. Soft, steady and unobtrusive, matching the setting. ' +
      'No music, no voices, no sudden loud sounds, loopable.',
  );
});

Deno.test('TTS: texto acima de 5.000 é cortado no fim de frase abaixo do limite', () => {
  assertEquals(clipTtsText('Curto. Fica igual.'), 'Curto. Fica igual.');
  const frase = 'Uma frase de teste. '; // 20 caracteres
  const longo = frase.repeat(300); // 6.000
  const out = clipTtsText(longo);
  assertEquals(out.length, 4999); // 250 frases, sem o espaço final
  assert(out.endsWith('teste.'));
  assertEquals(clipTtsText('Ola mundo. Tudo bem? Sim', 15), 'Ola mundo.');
  assertEquals(clipTtsText('Ola mundo. Tudo bem? Sim', 20), 'Ola mundo. Tudo bem?');
  assertEquals(clipTtsText('palavra palavra palavra', 12), 'palavra');
  assertEquals(clipTtsText('x'.repeat(30), 10), 'x'.repeat(10));
});

Deno.test('keyframeEngine: o quadro segue o motor das cenas', () => {
  // vídeo do Replicate nunca gasta crédito do Higgsfield, conectado ou não
  assertEquals(keyframeEngine('replicate', true), 'replicate');
  assertEquals(keyframeEngine('replicate', false), 'replicate');
  // cenas do Higgsfield: quadro nele com o login; sem o login, no Replicate
  assertEquals(keyframeEngine('higgsfield', true), 'higgsfield');
  assertEquals(keyframeEngine('higgsfield', false), 'replicate');
});

Deno.test('palavrasDaFala: teto de palavras pela duração pedida', () => {
  // 12 s com 3 cenas: 12 − 3 × 1 = 9 s de fala × 2,2 palavras/s
  assertEquals(palavrasDaFala(12, 3), 19);
  // alvo curto demais: nunca menos de 3 palavras por cena
  assertEquals(palavrasDaFala(4, 3), 9);
  assertEquals(palavrasDaFala(undefined, 3), null);
  assertEquals(palavrasDaFala(0, 3), null);
});

Deno.test('palavrasNoPlano: soma a fala de todos os shots', () => {
  const shots = [{ speech: 'um dois três' }, { speech: ' quatro  cinco ' }, { speech: '' }] as never;
  assertEquals(palavrasNoPlano({ shots }), 5);
});

Deno.test('tempo: a fala que passa mais de 15% do pedido para antes das cenas', () => {
  assertEquals(falaPassouDoTempo(27, 24), null); // 12,5% a mais: cabe na folga
  assertEquals(falaPassouDoTempo(24, 24), null);
  const msg = falaPassouDoTempo(31, 24);
  assert(msg?.startsWith('A fala ficou com 31 s e você pediu 24 s (29% a mais).'));
  assert(msg?.includes('Retomar produção'));
  assertEquals(falaPassouDoTempo(18, 8)?.startsWith('A fala ficou com 18 s e você pediu 8 s'), true);
  assertEquals(falaPassouDoTempo(31, undefined), null); // sem tempo pedido: não há o que comparar
});

Deno.test('cenasPassamDoTempo: blocos do modelo que estouram o pedido param antes de pagar', () => {
  // 5 cenas de 5 s (Runway) para 15 s pedidos: 25 s
  const frase = cenasPassamDoTempo(25, 15);
  assert(frase?.includes('25 s') && frase.includes('15 s'));
  assertEquals(cenasPassamDoTempo(17, 15), null); // dentro da folga de 15%
  assertEquals(cenasPassamDoTempo(15, 15), null);
  assertEquals(cenasPassamDoTempo(25, undefined), null); // sem tempo pedido, nada a conferir
});

Deno.test('cenasPassamDoTempo: quando a fala é que passou, a frase culpa a fala (caso real de 12/11)', () => {
  // 12 s pedidos, 3 cenas, fala de 12,78 s: cenas de 5 + 6 + 6 = 17 s
  const frase = cenasPassamDoTempo(17, 12, { falaS: 12.78, cenas: 3 });
  assert(frase?.includes('a narração ficou com 13 s'));
  assert(!frase?.includes('tempo mínimo por cena'));
  // fala curta e modelo de blocos fixos: a culpa segue sendo do modelo
  assert(cenasPassamDoTempo(25, 15, { falaS: 8, cenas: 5 })?.includes('tempo mínimo por cena'));
});

Deno.test('palavrasPorCena: a fala de um shot cabe na parte dele do tempo', () => {
  // 15 s em 3 cenas de 5 s (Luma): 4 s de fala por cena → 8 palavras
  assertEquals(palavrasPorCena(15, 3), 8);
  assertEquals(palavrasPorCena(4, 4), 3);
  assertEquals(palavrasPorCena(null, 3), null);
  assertEquals(palavrasPorCena(15, 0), null);
});

Deno.test('maiorFalaDoPlano: palavras do shot mais falado', () => {
  const plan = { shots: [{ speech: 'um dois' }, { speech: 'um dois três quatro' }, {}] } as never;
  assertEquals(maiorFalaDoPlano(plan), 4);
});

Deno.test('respostaCortadaErro: só a resposta cortada no teto pede nova tentativa', () => {
  assertEquals(
    respostaCortadaErro(new LlmError('provider_error', 502, 'A IA parou antes de terminar a resposta (limite de tamanho). Tente de novo.')),
    true,
  );
  assertEquals(respostaCortadaErro(new LlmError('provider_error', 502, 'Erro do provider')), false);
  assertEquals(respostaCortadaErro(new Error('limite de tamanho')), false);
  assertEquals(PLANO_MAX_TOKENS >= 16000, true);
});

// ── o roteirista mira a faixa ideal do modelo das cenas (17/11/2026) ─────────

const BRIEFS: Record<string, unknown>[] = [
  {},
  { objetivo: 'Vender o curso', publico: 'nutricionistas', tom: 'leve', ideia: 'banho de cachorro', duracao_alvo_s: 30, engine: 'replicate', model_id: 'kwaivgi/kling-v4.0' },
  { ideia: 'padaria', duracao_alvo_s: 12, roteiro: '0-4s: "Bom dia"' },
];

Deno.test('roteirista sem faixa: o pedido é o mesmo de quando não se passa o modelo das cenas', () => {
  // a igualdade com o pedido de antes do lote (fc20a95) foi conferida por SHA-256 no commit 90e383c;
  // aqui fica a regra que não depende do texto do pedido: sem faixa, a linha não entra
  const semFaixa = [
    undefined,
    { modelo: null, comImagem: true },
    { modelo: 'minimax/hailuo-2.3', comImagem: true }, // sem ficha: a genérica, sem faixa
    { modelo: 'cinematic_studio_3_0', comImagem: true }, // padrão do Higgsfield, sem ficha
    { modelo: 'runwayml/aleph-2', comImagem: true }, // só edição tem faixa
    { modelo: 'alibaba/happyhorse-1.1', comImagem: false }, // só texto: sem fonte
  ];
  for (const cena of semFaixa) {
    for (const b of BRIEFS) {
      for (const n of [3, 5, 8]) {
        assertEquals(mensagensDoPlano(b, n, { cena }), mensagensDoPlano(b, n), JSON.stringify(cena));
      }
    }
    assertEquals(instrucaoDaFaixaNoPlano(cena), '', JSON.stringify(cena));
  }
});

Deno.test('roteirista com faixa: uma linha a mais, só com o teto medido no adaptador, antes do número de shots', () => {
  const brief = BRIEFS[1];
  const base = mensagensDoPlano(brief, 5);
  const kling = mensagensDoPlano(brief, 5, { cena: { modelo: 'kwaivgi/kling-v4.0', comImagem: true } });
  const linha = instrucaoDaFaixaNoPlano({ modelo: 'kwaivgi/kling-v4.0', comImagem: true });
  // 590 − tudo o que o adaptador acrescenta no pior caso (âncora, plano único, ponto, silêncio e linhas fixas =
  // 220, desde 17/11/2026) = 370: só o teto, sem mínimo
  assertEquals(
    linha,
    'TAMANHO DO TEXTO PARA O MODELO DAS CENAS (Kling 4.0): cada cena parte de um quadro, e o motion_prompt de ' +
      'cada shot fica até cerca de 370 caracteres, o tamanho em que este modelo rende melhor. É referência, não ' +
      'meta: escreva só o que o plano pede, sem encher.\n',
  );
  assert(!linha.includes('190') && !linha.includes('mínimo'), linha);
  assertEquals(kling[0], base[0]); // o sistema não muda
  assertEquals(kling[1].content, base[1].content.replace('Número de shots:', `${linha}Número de shots:`));
  assertEquals(kling[1].content.split('TAMANHO DO TEXTO').length, 2); // uma linha só
  // sem quadro, a faixa do texto puro, sem a âncora: 530 − 120 = 410; sem a âncora nada diz a proporção, e o
  // 16:9 é igual; com quadro, no 16:9 a âncora diz "horizontal" (duas letras a mais): 368
  const semQuadro = instrucaoDaFaixaNoPlano({ modelo: 'kwaivgi/kling-v4.0', comImagem: false });
  assert(semQuadro.includes('até cerca de 410 caracteres') && semQuadro.includes('keyframe_prompt e motion_prompt'), semQuadro);
  assertEquals(instrucaoDaFaixaNoPlano({ modelo: 'kwaivgi/kling-v4.0', comImagem: false, formato: '9:16' }), semQuadro);
  assertEquals(instrucaoDaFaixaNoPlano({ modelo: 'kwaivgi/kling-v4.0', comImagem: false, formato: '16:9' }), semQuadro);
  assert(instrucaoDaFaixaNoPlano({ modelo: 'kwaivgi/kling-v4.0', comImagem: true, formato: '16:9' }).includes('até cerca de 368 caracteres'));
  // o mesmo número que o "Melhorar prompt" mira, em toda ficha com faixa
  for (const ficha of FICHAS) {
    for (const comImagem of [false, true]) {
      const faixa = faixaIdealDe(ficha, comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');
      const linhaDoPlano = instrucaoDaFaixaNoPlano({ modelo: ficha.ids[0], comImagem });
      if (!faixa) {
        assertEquals(linhaDoPlano, '', ficha.nome);
        continue;
      }
      assert(linhaDoPlano.includes(`até cerca de ${tetoDoTextoNoEnvio(ficha, faixa, { comImagem })} caracteres`), ficha.nome);
    }
  }
  // Cinema Studio 4.0: 250 − 68 = 182; HappyHorse com imagem: 720 − 55 = 665
  assert(instrucaoDaFaixaNoPlano({ modelo: 'cinema_studio_4_0', comImagem: true }).includes('até cerca de 182 caracteres'));
  assert(instrucaoDaFaixaNoPlano({ modelo: 'alibaba/happyhorse-1.1', comImagem: true }).includes('até cerca de 665 caracteres'));
  // a correção da segunda tentativa continua antes da faixa, e as duas chamadas levam a faixa
  const curto = mensagensDoPlano(brief, 5, { extra: 'Reescreva mais curto.\n', cena: { modelo: 'google/veo-3.1', comImagem: true } });
  assert(curto[1].content.includes('Reescreva mais curto.\nTAMANHO DO TEXTO PARA O MODELO DAS CENAS (Veo 3.1)'));
  assert(curto[1].content.includes('até cerca de 213 caracteres'));
  assert(!/sem custo|gr[aá]tis|gratuit/i.test(linha));
});

Deno.test('roteirista: não manda pôr pessoas ao fundo em todo shot nem fala com lipsync no CTA', () => {
  const sistema = mensagensDoPlano(BRIEFS[1], 5)[0].content;
  assert(!/HUMANIDADE|presença humana|1-3 pessoas|cenário vazio é erro/i.test(sistema), sistema);
  // o que não era dessa regra fica
  assert(sistema.includes('B-roll nunca'));
  const movimento = PLAN_SCHEMA.properties.shots.items.properties.motion_prompt.description;
  assert(!/lip.?sync|olho no olho/i.test(movimento), movimento);
  assert(movimento.includes('SÓ movimento/câmera'));
});

Deno.test('roteirista: as regras fixas de anúncio saíram (número-herói, CTA verbal, paleta 60-30-10)', () => {
  const sistema = mensagensDoPlano(BRIEFS[1], 5)[0].content;
  assert(!/número-herói|results-first|CTA verbal|claim central|60-30-10|cor de acento/i.test(sistema), sistema);
  assert(!/fala a última linha/i.test(sistema), sistema);
  // o brief manda, e o que o motor usa continua: rótulos, tamanho da fala, look sem paleta fixa
  assert(sistema.includes('a ordem, o conteúdo e as falas vêm do brief'));
  // os campos que a pessoa preenche (onboarding, conector) continuam com dono: entram na fala
  const corrido = sistema.replace(/\s+/g, ' ');
  assert(corrido.includes('smp é a ideia do vídeo (ou o roteiro que a pessoa colou)'));
  assert(corrido.includes('numero_heroi e cta, quando preenchidos, são texto da pessoa e entram na fala como ela escreveu'));
  assert(corrido.includes('o cta é a última fala'));
  assert(sistema.replace(/\s+/g, ' ').includes('o primeiro é hook, o último é cta'));
  assert(sistema.includes('cada fala ≤ ~14 palavras'));
  assert(sistema.includes('luz com fonte diegética NOMEADA'));
  assert(!/60-30-10|acento/i.test(PLAN_SCHEMA.properties.look_lock.description));
  // os papéis que o motor lê não mudam
  assertEquals(PLAN_SCHEMA.properties.shots.items.properties.role.enum, ['hook', 'problema', 'solucao', 'resultado', 'cta']);
});

Deno.test('roteirista: o texto fixo e o schema não falam de paleta nem de marca', () => {
  // o brief do vídeo não carrega identidade visual (DirectorBrief); o que o roteirista recebe
  // de fixo também não pode pedir cor: a marca só entra por cima (logo, legenda)
  const sistema = mensagensDoPlano(BRIEFS[1], 5)[0].content;
  const schema = JSON.stringify(PLAN_SCHEMA);
  for (const texto of [sistema, schema]) {
    assert(!/paleta|palette|brand|cor da marca|cores da marca|identidade visual/i.test(texto), texto);
  }
});

Deno.test('roteirista: pedido sem pessoa não ganha pessoa, e a criação é vídeo, não Reel', () => {
  const [sistema, usuario] = mensagensDoPlano({ ...BRIEFS[1], formato: 'reels_conversion' }, 5).map((m) => m.content);
  const corrido = sistema.replace(/\s+/g, ' ');
  assert(!/reels?\b|de conversão/i.test(sistema), sistema);
  assert(!/~40%|FIO HUMANO|olho no olho|close mais fechado|NUNCA em shots consecutivos/i.test(sistema), sistema);
  assert(corrido.includes('O vídeo é vertical, 9:16.'));
  assert(corrido.includes('só aparece quem o brief pede'));
  assert(corrido.includes('Pedido sem pessoa: with_character=false em todos os shots e ninguém é acrescentado, nem no último'));
  assert(corrido.includes('identity_id ou identity_ref preenchido'));
  // o rótulo antigo de formato não chega ao roteirista; um formato de verdade chegaria
  assert(!usuario.includes('reels_conversion'), usuario);
  assert(!/fala do personagem/i.test(PLAN_SCHEMA.properties.shots.items.properties.speech.description));
  assert(mensagensDoPlano({ ...BRIEFS[1], formato: '9:16' }, 5)[1].content.includes('"formato":"9:16"'));
});

Deno.test('faltaOApresentador: só quando o brief traz apresentador e nenhum shot o mostra', () => {
  const sem = { shots: [{ with_character: false }, { with_character: false }] } as never;
  const com = { shots: [{ with_character: false }, { with_character: true }] } as never;
  assertEquals(faltaOApresentador({ identity_id: 'a1b2' }, sem), true);
  assertEquals(faltaOApresentador({ identity_ref: 'renders/x.jpg' }, sem), true);
  assertEquals(faltaOApresentador({ identity_id: 'a1b2' }, com), false);
  // pedido sem apresentador: plano sem pessoa é o certo
  assertEquals(faltaOApresentador({}, sem), false);
  assertEquals(faltaOApresentador({ identity_id: null, identity_ref: '  ' }, sem), false);
});
