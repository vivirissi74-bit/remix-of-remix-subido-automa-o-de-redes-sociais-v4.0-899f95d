// Testes puros do adaptador entre o roteirista e o modelo de vídeo.
//   bunx deno test supabase/tests/_shared/prompt-de-cena_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import { FICHA_GENERICA, FICHAS, fichaDe, linhasFixasDe } from '../../functions/_shared/fichas-de-video.ts';
import {
  citaPessoaEmIngles,
  acrescimoDoEnvio, AVISO_AJUSTE, AVISO_CORTE, AVISO_FALA, AVISO_NEGACAO, AVISO_PEDE_FALA, AVISO_PLANOS,
  type ContextoDaCena, cortar, fundirParametros, limitesDosPlanos, NEGA, pessoaNega, pessoaPedeFala,
  pisoDoTextoNoEnvio, planoDeCena, promptDaCena, promptDeEdicao, referenciasCitadas, semTrechos, type ShotDoRoteiro,
  tetoDoTextoNoEnvio,
} from '../../functions/_shared/prompt-de-cena.ts';
// só no teste: o limite do pedido mede a mesma reserva (o adaptador não importa de lá)
import { reservaDoPedido } from '../../functions/_shared/limites-de-texto.ts';

const FALA = 'Bem-vindos ao nosso consultório de nutrição.';

function shot(idx: number, extra: Partial<ShotDoRoteiro> = {}): ShotDoRoteiro {
  return {
    idx,
    role: 'hook',
    speech: FALA,
    scale: 'CLOSE',
    angle: 'eye level',
    with_character: true,
    keyframe_prompt: 'A woman in a white coat in a bright clinic.',
    motion_prompt: 'She smiles at the camera, slow push in.',
    ...extra,
  };
}

function ctx(dur_s: number, extra: Partial<ContextoDaCena> = {}): ContextoDaCena {
  return {
    dur_s,
    comImagemInicial: true,
    referencias: 0,
    elenco: 'a woman in her 30s, short dark hair, white coat',
    look: 'Soft daylight, natural colors.',
    calado: false,
    ...extra,
  };
}

const KLING = fichaDe('kwaivgi/kling-v4.0');
const WAN = fichaDe('alibaba/wan-3');
const VEO = fichaDe('google/veo-3.1');
const SEEDANCE = fichaDe('bytedance/seedance-2.0');
const LUMA = fichaDe('luma/ray-3.2');
const VIDU = fichaDe('vidu/q3-pro');

// ── Kling 4.0 ────────────────────────────────────────────────────────────────

Deno.test('Kling 4.0, plano único com imagem: âncora, sem cortes, sem fala e sem legenda, sem a narração', () => {
  const motions = [
    `She smiles and says "${FALA}" while waving, slow push in.`, // entre aspas
    'She smiles and says Bem-vindos ao nosso consultório de nutrição while waving, slow push in.', // sem aspas
    'She smiles and says bem-vindos ao nosso consultório de nutrição. Slow push in.', // sem aspas, minúscula
  ];
  for (const motion_prompt of motions) {
    for (const calado of [false, true]) {
      const e = promptDaCena(
        KLING,
        [planoDeCena(shot(1, { motion_prompt, with_character: calado }), 5, { escalaFiel: true })],
        ctx(5, { calado }),
      );
      const p = e.prompt;
      assertStringIncludes(p, '@image_1');
      assert(p.startsWith('Use @image_1 as the first frame'), p);
      assertStringIncludes(p, 'One continuous shot. No cuts.');
      assert(p.endsWith('No dialogue. No subtitles.'), p);
      // duração e proporção vão como parâmetro; o som do clipe é descartado na montagem
      assertFalse(/\d+-second|vertical shot|background music|ambient sound|voice-over|Audio:/i.test(p), p);
      assertFalse(/consult[oó]rio/i.test(p), `${calado} ${motion_prompt}\n${p}`);
      assertFalse(/bem-vindos/i.test(p), p);
      assertEquals(e.negativo, undefined); // a ficha do Kling não traz negativo: o motor usa o fixo
      assert(e.avisos.some((a) => a.includes('narração')), e.avisos.join(' | '));
    }
  }
});

Deno.test('Kling 4.0, personagem calado: a frase de silêncio entra e o "fala" sai', () => {
  const e = promptDaCena(
    KLING,
    [planoDeCena(shot(1, {
      motion_prompt: 'She looks at the camera, talking to camera with a warm smile. She says the offer is valid today. Slow push in.',
    }), 5, { escalaFiel: true })],
    ctx(5, { calado: true }),
  );
  assertStringIncludes(e.prompt, KLING.silencio);
  assertFalse(/\b(says|talking)\b/i.test(e.prompt), e.prompt);
  assertStringIncludes(e.prompt, 'She looks at the camera');
  assertStringIncludes(e.prompt, 'Slow push in.');
});

Deno.test('personagem calado: a ação antes do "and says" fica, e a frase que sobra começa em maiúscula', () => {
  const corpo = (motion_prompt: string) =>
    promptDaCena(KLING, [planoDeCena(shot(1, { motion_prompt }), 5, { escalaFiel: true })], ctx(5, { calado: true }))
      .prompt.split('\n')[2];
  assertEquals(
    corpo(`She looks up from her notes and says "${FALA}", then raises an eyebrow, slow push in.`),
    'Close-up, eye level. She looks up from her notes, then raises an eyebrow, slow push in.',
  );
  assertEquals(
    corpo('She talks to camera, gesturing with her hands. Slow push in.'),
    'Close-up, eye level. Gesturing with her hands. Slow push in.',
  );
  // "as she says": o pedaço antes não é ação completa ligada ao verbo; o trecho sai inteiro
  assertEquals(corpo('She smiles as she says hello, slow push in.'), 'Close-up, eye level. Slow push in.');
  // plano sem apresentador (não calado), nada muda
  const falando = promptDaCena(
    KLING,
    [planoDeCena(shot(1, { motion_prompt: 'She talks to camera, slow push in.', speech: '', with_character: false }), 5, {
      escalaFiel: true,
    })],
    ctx(5),
  ).prompt;
  assertStringIncludes(falando, 'She talks to camera, slow push in.');
});

Deno.test('Kling 4.0 com 3 planos: tempos que somam a duração, sem "No cuts"', () => {
  for (const durs of [[4, 4, 4], [3, 3, 3], [5, 5, 5], [2, 8, 2]]) {
    const planos = durs.map((d, i) =>
      planoDeCena(shot(i + 1, { motion_prompt: `Action number ${i + 1}, the camera pans.`, speech: '' }), d, { escalaFiel: true })
    );
    const p = promptDaCena(KLING, planos, ctx(12)).prompt;
    assertFalse(p.includes('No cuts'), p);
    const linhas = p.split('\n');
    const tempos = linhas.filter((l) => /^\d+(–\d+)?s(–end)?:/.test(l));
    assertEquals(tempos.length, 3, p);
    const m0 = tempos[0].match(/^0–(\d+)s: /);
    const m1 = tempos[1].match(/^(\d+)–(\d+)s: /);
    const m2 = tempos[2].match(/^(\d+)s–end: /);
    assert(m0 && m1 && m2, p);
    assertEquals(Number(m0[1]), Number(m1[1])); // contíguos
    assertEquals(Number(m1[2]), Number(m2[1]));
    const fim = 12;
    assert(Number(m0[1]) >= 2 && Number(m1[2]) - Number(m1[1]) >= 2 && fim - Number(m2[1]) >= 2, p); // plano_min_s
    assertStringIncludes(p, `3 shots with hard cuts at ${m0[1]}s and ${m1[2]}s.`);
  }
});

Deno.test('limites dos planos: sempre de 0 ao total, sem plano abaixo do mínimo', () => {
  assertEquals(limitesDosPlanos([4, 4, 4], 12, 2), [0, 4, 8, 12]);
  assertEquals(limitesDosPlanos([3, 3, 3], 12, 2), [0, 3, 6, 12]); // sobra vai para o último
  assertEquals(limitesDosPlanos([1, 10, 1], 12, 2), [0, 2, 10, 12]);
  assertEquals(limitesDosPlanos([6, 6], 8, 2), [0, 4, 8]); // excesso dividido na proporção
});

// ── Seedance, Veo, Wan, Luma ─────────────────────────────────────────────────

Deno.test('Seedance com cortes: "Shot N", sem segundos', () => {
  const planos = [3, 4, 5].map((d, i) =>
    planoDeCena(shot(i + 1, { motion_prompt: `The woman picks up the cup, slow dolly in.`, speech: '' }), d, { escalaFiel: true })
  );
  // elenco sem idade ("her 30s" não é tempo, mas confundiria a conferência)
  const p = promptDaCena(SEEDANCE, planos, ctx(12, { elenco: 'a woman with short dark hair' })).prompt;
  assertStringIncludes(p, 'Shot 1: ');
  assertStringIncludes(p, 'Shot 2: cut to ');
  assertStringIncludes(p, 'Shot 3: cut to ');
  assertFalse(/\d+(?:[.,]\d+)?\s?s\b/.test(p), p);
  assertFalse(/\d{2}:\d{2}/.test(p), p);
  // o shot de teste tem pessoa: as linhas fixas e a de rosto e corpo
  for (const linha of linhasFixasDe(SEEDANCE, { comImagem: true, comPessoa: true })) assertStringIncludes(p, linha);
});

Deno.test('linhas do fim por contexto: Wan 3 só mantém o visual com imagem; Seedance só fala de rosto com pessoa', () => {
  const MANTER = 'Maintain the look of the image throughout.';
  const ROSTO = 'Faces and body proportions remain stable without deformation.';
  assertEquals(WAN.linhas_fixas_com_imagem, [MANTER]);
  assertFalse(WAN.linhas_fixas.includes(MANTER));
  assertEquals(SEEDANCE.linhas_fixas_com_pessoa, [ROSTO]);
  assertFalse(SEEDANCE.linhas_fixas.includes(ROSTO));
  const plano = (pessoa: boolean, idx = 1) => ({
    idx, dur_s: 5, acao: 'Uma rua de pedra ao entardecer', descricao_completa: '', com_personagem: pessoa, fala: '',
  });
  for (const comImagemInicial of [false, true]) {
    for (const pessoa of [false, true]) {
      const c = { dur_s: 5, comImagemInicial, referencias: 0, elenco: '', look: '', calado: false, textoDaPessoa: true };
      const wan = promptDaCena(WAN, [plano(pessoa)], c).prompt;
      assertEquals(wan.includes(MANTER), comImagemInicial, `Wan ${comImagemInicial} ${pessoa}`);
      assert(wan.endsWith(linhasFixasDe(WAN, { comImagem: comImagemInicial, comPessoa: pessoa }).join('\n')), wan);
      const seedance = promptDaCena(SEEDANCE, [plano(pessoa)], c).prompt;
      assertEquals(seedance.includes(ROSTO), pessoa, `Seedance ${comImagemInicial} ${pessoa}`);
      assert(seedance.endsWith(linhasFixasDe(SEEDANCE, { comImagem: comImagemInicial, comPessoa: pessoa }).join('\n')), seedance);
    }
  }
  // na unidade de vários planos do texto da pessoa, basta um plano com pessoa; cena calada conta como pessoa
  const c = { dur_s: 6, comImagemInicial: true, referencias: 0, elenco: '', look: '', calado: false, textoDaPessoa: true };
  assertStringIncludes(promptDaCena(SEEDANCE, [plano(false, 1), plano(true, 2)], c).prompt, ROSTO);
  assertFalse(promptDaCena(SEEDANCE, [plano(false, 1), plano(false, 2)], c).prompt.includes(ROSTO));
  assertStringIncludes(promptDaCena(SEEDANCE, [plano(false)], { ...c, dur_s: 5, calado: true }).prompt, ROSTO);
  // no plano do roteirista, `with_character` marca só o personagem principal: o texto em inglês
  // também conta (figurante leva a linha), e cena sem ninguém fica sem ela (a moto do df637df7)
  const roteirista = { dur_s: 5, comImagemInicial: true, referencias: 0, elenco: '', look: '', calado: false };
  const doRoteirista = (acao: string, descricao = '') => ({
    idx: 1, dur_s: 5, acao, descricao_completa: descricao, com_personagem: false, fala: '',
  });
  assertFalse(promptDaCena(SEEDANCE, [plano(false)], roteirista).prompt.includes(ROSTO));
  assertStringIncludes(promptDaCena(SEEDANCE, [plano(false)], { ...roteirista, calado: true }).prompt, ROSTO);
  assertStringIncludes(promptDaCena(SEEDANCE, [doRoteirista('A barista pours coffee behind the counter.')], roteirista).prompt, ROSTO);
  assertStringIncludes(promptDaCena(SEEDANCE, [doRoteirista('Steam rises.', 'Customers chat at the tables.')], roteirista).prompt, ROSTO);
  assertStringIncludes(promptDaCena(SEEDANCE, [doRoteirista('Hands fold the cloth slowly.')], roteirista).prompt, ROSTO);
  const moto = [
    doRoteirista('Thin smoke curls around the tire as camera creeps forward slowly.', 'Close-up on the massive rear tire and dual matte black exhaust pipes of the cruiser motorcycle, no emblems or logos visible.'),
    { ...doRoteirista('Light shifts across the metallic engine block as camera tracks laterally.', 'Side view of the exposed twin engine of the cruiser motorcycle.'), idx: 2 },
  ];
  const elencoDaMoto = 'A matte black heavy cruiser motorcycle with chrome engine accents, and aggressive low-slung frame.';
  const envioDaMoto = promptDaCena(SEEDANCE, moto, { ...roteirista, dur_s: 4, elenco: elencoDaMoto }).prompt;
  assertFalse(envioDaMoto.includes(ROSTO), envioDaMoto);
  // o elenco que já termina em ponto não ganha outro
  assertStringIncludes(envioDaMoto, 'low-slung frame.\n');
  assertFalse(envioDaMoto.includes('..'), envioDaMoto);
  assert(citaPessoaEmIngles('A woman smiles at the camera.'));
  // figurante comum do roteirista: plural, grupos, ofícios, partes do corpo e o bicho do elenco
  for (const t of [
    'Patrons chat quietly at the tables in the background.', 'Guests mingle out of focus near the bar.',
    'Colleagues walk past out of focus.', 'An employee restocks the shelves.', 'Doctors confer in the hallway.',
    'Their eyes meet.', 'A barber trims a beard.', 'A bride walks down the aisle.', 'A dog sleeps by the door.',
  ]) assert(citaPessoaEmIngles(t), t);
  assertFalse(citaPessoaEmIngles('Dense fog pooling around the bike silhouette, aggressive wide handlebars.'));
  // o pedido de refazer também conta: pediu uma pessoa numa cena de produto, a linha vai
  assertStringIncludes(
    promptDaCena(SEEDANCE, [doRoteirista('Steam rises.')], { ...roteirista, ajuste: 'Add a woman holding the cup.' }).prompt,
    ROSTO,
  );
  assertFalse(citaPessoaEmIngles('A chrome headlight glows through the smoke.'));
  // a ordem: fixas, imagem, pessoa
  const ficha = { ...WAN, linhas_fixas: ['A.'], linhas_fixas_com_imagem: ['B.'], linhas_fixas_com_pessoa: ['C.'] };
  assertEquals(linhasFixasDe(ficha, { comImagem: true, comPessoa: true }), ['A.', 'B.', 'C.']);
  assertEquals(linhasFixasDe(ficha, { comImagem: false, comPessoa: true }), ['A.', 'C.']);
  assertEquals(linhasFixasDe(ficha, { comImagem: true, comPessoa: false }), ['A.', 'B.']);
  assertEquals(linhasFixasDe(KLING, { comImagem: true, comPessoa: true }), KLING.linhas_fixas);
});

Deno.test('Veo: blocos [00:00-00:0X] contíguos que terminam na duração', () => {
  for (const [total, n] of [[4, 2], [6, 3], [8, 4], [8, 2]] as const) {
    const planos = Array.from({ length: n }, (_, i) =>
      planoDeCena(shot(i + 1, { motion_prompt: 'She walks to the desk, slow pan.', speech: '' }), 2, { escalaFiel: true })
    );
    const p = promptDaCena(VEO, planos, ctx(total)).prompt;
    const blocos = [...p.matchAll(/^\[00:(\d{2})-00:(\d{2})\] /gm)].map((m) => [Number(m[1]), Number(m[2])]);
    assertEquals(blocos.length, n, p);
    assertEquals(blocos[0][0], 0);
    for (let i = 1; i < n; i++) assertEquals(blocos[i][0], blocos[i - 1][1], p);
    assertEquals(blocos[n - 1][1], total, p);
    for (const [a, b] of blocos) assert(b > a, p);
  }
});

Deno.test('Veo: negativo em lista de substantivos', () => {
  const e = promptDaCena(VEO, [planoDeCena(shot(1), 4, { escalaFiel: true })], ctx(4));
  assertEquals(e.negativo, 'subtitles, captions, on-screen text, watermark, logo');
  assert(e.prompt.startsWith('Single continuous shot.'), e.prompt);
});

Deno.test('Wan 3: reescrita automática no padrão do Replicate; plano único começa com "One continuous shot."', () => {
  const e = promptDaCena(WAN, [planoDeCena(shot(1), 5, { escalaFiel: true })], ctx(5, { calado: true }));
  // medido em 16/11/2026: desligar não se provou; a chave não vai
  assertFalse('enable_prompt_expansion' in e.parametros);
  assertEquals(e.parametros, {});
  assert(e.prompt.startsWith('One continuous shot.\n'), e.prompt);
  assertStringIncludes(e.prompt, 'No dialogue.');
  assertStringIncludes(e.negativo ?? '', 'shot cuts'); // plano único: evita corte
  // a ficha é a fonte: o envio leva uma cópia
  e.parametros.enable_prompt_expansion = true;
  assertFalse('enable_prompt_expansion' in WAN.parametros);
});

Deno.test('Wan 3 com cortes: "Shot N (a–b s)" e o negativo sem "shot cuts"', () => {
  const planos = [3, 3].map((d, i) =>
    planoDeCena(shot(i + 1, { motion_prompt: 'The woman turns, slow push in.', speech: '' }), d, { escalaFiel: true })
  );
  const e = promptDaCena(WAN, planos, ctx(6));
  assertStringIncludes(e.prompt, 'Shot 1 (0–3s): ');
  assertStringIncludes(e.prompt, ' Hard cut.');
  assertStringIncludes(e.prompt, 'Shot 2 (3–6s): ');
  assertFalse(/\bcuts?\b/i.test(e.negativo ?? ''), e.negativo);
  assertStringIncludes(e.negativo ?? '', 'subtitles');
  assertFalse(e.prompt.includes('One continuous shot.'), e.prompt);
});

Deno.test('Luma: nenhuma negação no prompt, mesmo com negação no roteiro', () => {
  const sem = /\b(no|not|without)\b/i;
  const umPlano = promptDaCena(
    LUMA,
    [planoDeCena(shot(1, {
      motion_prompt: 'She walks forward without looking at the camera, no sudden moves. Slow dolly in. The light does not change.',
    }), 5, { escalaFiel: true })],
    ctx(5, { calado: true, look: 'Warm light, no harsh shadows.' }),
  );
  assertFalse(sem.test(umPlano.prompt), umPlano.prompt);
  assertStringIncludes(umPlano.prompt, 'Slow dolly in.');
  assertStringIncludes(umPlano.prompt, LUMA.silencio);
  const doisPlanos = promptDaCena(
    LUMA,
    [1, 2].map((i) =>
      planoDeCena(shot(i, { motion_prompt: 'He stands still, not moving, camera orbits.', speech: '' }), 2.5, { escalaFiel: true })
    ),
    ctx(5, { look: 'No filters.' }),
  );
  assertFalse(sem.test(doisPlanos.prompt), doisPlanos.prompt);
});

// ── corte e fim protegido ────────────────────────────────────────────────────

Deno.test('linhas fixas, silêncio e ajuste sobrevivem ao corte do prompt longo', () => {
  const longo = 'The camera slowly pushes in on the wooden desk with papers. '.repeat(170); // > 10.000
  assert(longo.length >= 10_000);
  // os tetos de 16/11/2026 (Kling 4.0, Wan 3 e Vidu 4.000; Seedance 3.900; Luma 3.000) ficam abaixo do texto
  assert(longo.length > Math.max(KLING.max_chars, WAN.max_chars, SEEDANCE.max_chars, LUMA.max_chars, VIDU.max_chars));
  for (const ficha of [KLING, WAN, SEEDANCE, VEO, LUMA, VIDU, FICHA_GENERICA]) {
    const ajuste = 'Make the lamp on the desk brighter.';
    const e = promptDaCena(ficha, [planoDeCena(shot(1, { motion_prompt: longo }), 5, { escalaFiel: true })], ctx(5, {
      calado: true,
      ajuste,
    }));
    assert(e.prompt.length <= ficha.max_chars, `${ficha.nome}: ${e.prompt.length}`);
    // o shot de teste parte de imagem e tem pessoa: todas as linhas do fim
    const fim = [ficha.silencio, ajuste, ...linhasFixasDe(ficha, { comImagem: true, comPessoa: true })].filter(Boolean).join('\n');
    assert(e.prompt.endsWith(fim), `${ficha.nome}\n${e.prompt.slice(-400)}`);
    assert(e.avisos.includes(AVISO_CORTE), ficha.nome);
  }
});

// ── plano antigo, enquadramento, referências ────────────────────────────────

Deno.test('plano antigo (sem escala_fiel) funciona e não manda enquadramento', () => {
  const antigo: ShotDoRoteiro = {
    idx: 2,
    keyframe_prompt: 'A cup of coffee on a wooden table.',
    motion_prompt: 'Steam rises from the cup, slow push in.',
    scale: 'DETALHE',
  };
  for (const plano of [planoDeCena(antigo, 4), planoDeCena(antigo, 4, { escalaFiel: false })]) {
    assertEquals(plano.enquadramento, undefined);
    assertEquals(plano.acao, 'Steam rises from the cup, slow push in.');
    const p = promptDaCena(KLING, [plano], ctx(4)).prompt;
    assertFalse(/extreme close-up/i.test(p), p);
    assertStringIncludes(p, 'Steam rises from the cup');
  }
  const fiel = planoDeCena(antigo, 4, { escalaFiel: true });
  assertEquals(fiel.enquadramento, 'Extreme close-up');
  assertStringIncludes(promptDaCena(KLING, [fiel], ctx(4)).prompt, 'Extreme close-up');
});

Deno.test('ângulo em português não vai ao modelo; em inglês vai', () => {
  assertEquals(planoDeCena(shot(1, { angle: 'câmera baixa' }), 4, { escalaFiel: true }).angulo, undefined);
  assertEquals(planoDeCena(shot(1, { angle: 'de cima' }), 4, { escalaFiel: true }).angulo, undefined);
  assertEquals(planoDeCena(shot(1, { angle: 'low angle' }), 4, { escalaFiel: true }).angulo, 'low angle');
});

Deno.test('Kling 4.0: referências não são citadas até a medição aprovar', () => {
  assertEquals(referenciasCitadas(KLING, 2), 0);
  assertEquals(referenciasCitadas(WAN, 2), 0); // sem referências na ficha
  const p = promptDaCena(KLING, [planoDeCena(shot(1), 5, { escalaFiel: true })], ctx(5, { referencias: 0 })).prompt;
  assertFalse(p.includes('@image_2'), p);
  // quando citar, a primeira referência é @image_2 (a @image_1 é o quadro)
  const citando = promptDaCena(KLING, [planoDeCena(shot(1), 5, { escalaFiel: true })], ctx(5, { referencias: 2 })).prompt;
  assertStringIncludes(citando, '@image_2 is a reference photo');
  assertStringIncludes(citando, '@image_3 is a reference photo');
});

// ── a marca nunca entra ──────────────────────────────────────────────────────

Deno.test('a marca não entra: só elenco, look e ajuste vêm do contexto', () => {
  const base = ctx(5, { elenco: 'ELENCO_X', look: 'LOOK_Y.', ajuste: 'AJUSTE_Z.' });
  const comMarca = { ...base, marca: 'BRANDCOLOR #FF0000', cor: '#00FF00', brand_kit: 'KIT' } as unknown as ContextoDaCena;
  const planos = [1, 2].map((i) => planoDeCena(shot(i), 2.5, { escalaFiel: true }));
  const p = promptDaCena(KLING, planos, comMarca).prompt;
  for (const marca of ['BRANDCOLOR', '#FF0000', '#00FF00', 'KIT']) assertFalse(p.includes(marca), marca);
  for (const vem of ['ELENCO_X', 'LOOK_Y', 'AJUSTE_Z']) assertStringIncludes(p, vem);
  // @ts-expect-error: o contexto do adaptador não tem campo de marca
  const _tipo: ContextoDaCena = { ...base, cor_da_marca: '#FF0000' };
  assert(_tipo);
});

// ── genérica e edição ────────────────────────────────────────────────────────

Deno.test('genérica com 2 planos: o formato de antes (HARD CUTS) e o aviso', () => {
  const planos = [3, 3].map((d, i) =>
    planoDeCena(shot(i + 1, { motion_prompt: 'The man opens the door, handheld follow.', speech: '' }), d, { escalaFiel: true })
  );
  const e = promptDaCena(FICHA_GENERICA, planos, ctx(6, { modelo: 'fornecedor/novo' }));
  assert(e.prompt.startsWith('One continuous 6s vertical video composed of 2 distinct scenes separated by HARD CUTS'), e.prompt);
  assertStringIncludes(e.prompt, 'Scene 1 (0.0s to 3.0s), starting exactly from the provided start image: ');
  assertStringIncludes(e.prompt, 'Scene 2 (hard cut at 3.0s, until 6.0s): ');
  assert(e.avisos.includes(AVISO_PLANOS(FICHA_GENERICA)), e.avisos.join(' | '));
  // a genérica não tem nome de tela: "O modelo", nunca "O Genérica"
  assertStringIncludes(AVISO_PLANOS(FICHA_GENERICA), 'O modelo não faz vários planos numa geração');
  assertEquals(e.modelo, 'fornecedor/novo');
  assertEquals(e.membros, [1, 2]);
});

Deno.test('genérica, plano único: sem linha de plano e com o silêncio de antes', () => {
  const e = promptDaCena(FICHA_GENERICA, [planoDeCena(shot(1), 4, { escalaFiel: true })], ctx(4, { calado: true }));
  assertStringIncludes(e.prompt, 'lips stay closed');
  assertEquals(e.parametros, {});
  assertEquals(e.negativo, undefined);
});

Deno.test('promptDeEdicao: no molde de cada modelo de edição', () => {
  const pedido = 'Make the sky orange.';
  assertEquals(
    promptDeEdicao(fichaDe('runwayml/aleph-2'), pedido),
    'Make the sky orange. Keep everything else the same.',
  );
  assertEquals(
    promptDeEdicao(fichaDe('wan-video/wan-2.7-videoedit'), pedido),
    'Keep the actions, camera motion and timing the same, but make the sky orange. Keep everything else the same.',
  );
  assertEquals(
    promptDeEdicao(fichaDe('kwaivgi/kling-v4.0'), pedido),
    'Edit the input video: make the sky orange. Keep everything else unchanged.',
  );
  assertEquals(
    promptDeEdicao(fichaDe('fornecedor/v2v-sem-ficha'), pedido),
    'Change only this: make the sky orange. Keep everything else identical: same camera motion, framing, timing, ' +
      'people and gestures.',
  );
  // sem molde de edição na ficha (Veo): o de sempre
  assert(promptDeEdicao(fichaDe('google/veo-3.1'), pedido).startsWith('Change only this: '));
  // sigla no começo não vira minúscula
  assertStringIncludes(promptDeEdicao(fichaDe('kwaivgi/kling-v4.0'), 'TV screen shows a chart'), ': TV screen');
  assert(promptDeEdicao(FICHA_GENERICA, 'x'.repeat(5000)).length <= 1000);
});

Deno.test('fundirParametros não sobrescreve campo que o motor preenche', () => {
  const input = { prompt: 'a', duration: 5, image: 'u', resolution: '720p', negative_prompt: 'n' };
  const out = fundirParametros(input, {
    prompt: 'x', duration: 9, image: 'y', resolution: '4k', negative_prompt: 'z', reference_images: ['r'],
    enable_prompt_expansion: false, seed: undefined,
  });
  assertEquals(out, { prompt: 'a', duration: 5, image: 'u', resolution: '720p', negative_prompt: 'n', enable_prompt_expansion: false });
  assertEquals(input.prompt, 'a'); // não muta a entrada
  assertEquals(fundirParametros(input, undefined), input);
});

Deno.test('unidade sem plano é erro de programação', () => {
  let lancou = false;
  try {
    promptDaCena(KLING, [], ctx(5));
  } catch {
    lancou = true;
  }
  assert(lancou);
});

// ── correções da revisão independente do lote 1 ─────────────────────────────

const RUNWAY = fichaDe('runwayml/gen-4.5');

Deno.test('revisão 1: a fala com palavra evitada ("premium") sai inteira, com e sem aspas', () => {
  const fala = 'Nosso plano premium é o melhor da cidade.';
  for (const motion_prompt of [
    `A sign on the wall reads "${fala}", slow push in.`,
    'She smiles and says Nosso plano premium é o melhor da cidade while pointing, slow push in.',
  ]) {
    const e = promptDaCena(
      KLING,
      [planoDeCena(shot(1, { motion_prompt, speech: fala, with_character: false, role: 'solucao' }), 5, { escalaFiel: true })],
      ctx(5),
    );
    assertFalse(/melhor da cidade|nosso plano/i.test(e.prompt), e.prompt);
    assertStringIncludes(e.prompt, 'slow push in.');
  }
});

Deno.test('revisão 2: mais planos que o modelo faz → formato de antes (HARD CUTS), não a sintaxe dele', () => {
  const planosDe = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      planoDeCena(shot(i + 1, { motion_prompt: 'The man opens the door, handheld follow.', speech: '' }), 3, { escalaFiel: true })
    );
  for (const [ficha, n] of [[RUNWAY, 2], [RUNWAY, 3], [SEEDANCE, 4]] as const) {
    const e = promptDaCena(ficha, planosDe(n), ctx(n * 3));
    assertStringIncludes(e.prompt, 'HARD CUTS');
    assertStringIncludes(e.prompt, 'Scene 2 (hard cut at');
    assertFalse(/^Shot \d|^Then, |^Finally, /m.test(e.prompt), e.prompt);
    // um aviso só, o mesmo da sintaxe 'nenhuma'
    assertEquals(e.avisos.filter((a) => a === AVISO_PLANOS(ficha)).length, 1, e.avisos.join(' | '));
  }
  const tres = promptDaCena(SEEDANCE, planosDe(3), ctx(9)).prompt;
  assertStringIncludes(tres, 'Shot 1: ');
  assertStringIncludes(tres, 'Shot 3: cut to ');
  assertFalse(tres.includes('HARD CUTS'), tres);
});

Deno.test('revisão 3 (medido em 16/11/2026): a âncora vai sempre; papel de referência só com fotos citadas', () => {
  const plano = [planoDeCena(shot(1), 5, { escalaFiel: true })];
  const semFotos = promptDaCena(KLING, plano, ctx(5)).prompt;
  assert(semFotos.startsWith('Use @image_1 as the first frame'), semFotos);
  // 2 fotos no input do Kling 4.0: o motor não as cita (CITAR_REFERENCIAS_KLING), e a âncora vai
  const naoCitadas = promptDaCena(KLING, plano, ctx(5, { referencias: referenciasCitadas(KLING, 2) })).prompt;
  assert(naoCitadas.startsWith('Use @image_1 as the first frame'), naoCitadas);
  assertFalse(/@image_[2-9]|reference photo/.test(naoCitadas), naoCitadas);
  assertEquals(naoCitadas, semFotos);
  const citadas = promptDaCena(KLING, plano, ctx(5, { referencias: 2 })).prompt;
  assert(citadas.startsWith('Use @image_1 as the first frame'), citadas);
  assertStringIncludes(citadas, '@image_2 is a reference photo');
  assertStringIncludes(citadas, '@image_3 is a reference photo');
});

Deno.test('revisão 4: frase curta da fala entre aspas também sai ("Bom dia!")', () => {
  const fala = 'Bom dia! Hoje vamos falar de implantes dentários.';
  const e = promptDaCena(
    KLING,
    [planoDeCena(shot(1, { speech: fala, with_character: false, motion_prompt: 'A caption "Bom dia!" appears, slow push in.' }), 5, {
      escalaFiel: true,
    })],
    ctx(5),
  );
  assertFalse(/bom dia/i.test(e.prompt), e.prompt);
  assertStringIncludes(e.prompt, 'A caption appears, slow push in.');
  // aspas com outro texto curto ficam
  const outro = promptDaCena(
    KLING,
    [planoDeCena(shot(1, { speech: fala, with_character: false, motion_prompt: 'A neon sign reads "OPEN", slow push in.' }), 5, {
      escalaFiel: true,
    })],
    ctx(5),
  );
  assertStringIncludes(outro.prompt, '"OPEN"');
});

Deno.test('revisão 5: pedido do refazer longo é cortado na metade do teto e a ação fica', () => {
  const ajuste = 'Make the lamp on the desk brighter and warmer. '.repeat(47).trim(); // ~2.200
  assert(ajuste.length >= 2100, String(ajuste.length));
  const e = promptDaCena(
    RUNWAY,
    [planoDeCena(shot(1, { motion_prompt: 'The woman turns to the window, slow push in.', speech: '' }), 5, { escalaFiel: true })],
    ctx(5, { ajuste }),
  );
  assert(e.prompt.length <= RUNWAY.max_chars, String(e.prompt.length));
  assertStringIncludes(e.prompt, 'The woman turns to the window');
  assert(e.prompt.endsWith('brighter and warmer.'), e.prompt.slice(-80)); // corte em fim de frase
  assert(e.avisos.includes(AVISO_AJUSTE), e.avisos.join(' | '));
});

Deno.test('revisão 6: com o pedido do refazer, o plano 1 não diz enquadramento nem ângulo', () => {
  const s = shot(1, { scale: 'CLOSE', angle: 'low angle', motion_prompt: 'She turns to the window.', speech: '' });
  const sem = promptDaCena(KLING, [planoDeCena(s, 5, { escalaFiel: true })], ctx(5)).prompt;
  assertStringIncludes(sem, 'Close-up, low angle.');
  const com = promptDaCena(KLING, [planoDeCena(s, 5, { escalaFiel: true })], ctx(5, { ajuste: 'Show her whole body.' }))
    .prompt;
  assertFalse(/close-up|low angle/i.test(com), com);
  assertStringIncludes(com, 'She turns to the window.');
  assertStringIncludes(com, 'Show her whole body.');
  // os outros planos da unidade continuam com o enquadramento deles
  const grupo = promptDaCena(
    KLING,
    [planoDeCena(s, 3, { escalaFiel: true }), planoDeCena({ ...s, idx: 2, scale: 'AMPLO' }, 3, { escalaFiel: true })],
    ctx(6, { ajuste: 'Show her whole body.' }),
  ).prompt;
  assertStringIncludes(grupo, 'Wide shot, low angle.');
  assertFalse(grupo.includes('Close-up'), grupo);
});

Deno.test('revisão 7: limites sempre de 0 ao total, estritamente crescentes, nunca plano de 0 s', () => {
  const crescente = (l: number[], total: number) => {
    assertEquals(l[0], 0);
    assertEquals(l[l.length - 1], total);
    for (let i = 1; i < l.length; i++) assert(l[i] > l[i - 1], JSON.stringify(l));
  };
  const a = limitesDosPlanos([1, 1, 1, 1], 3, 2);
  assertEquals(a.length, 5);
  crescente(a, 3);
  const b = limitesDosPlanos([1, 1, 1, 1, 1, 1], 4, 2);
  assertEquals(b.length, 7);
  crescente(b, 4);
  for (const v of [...a, ...b]) assertEquals(Math.round(v * 10) / 10, v); // uma casa decimal
  // mínimo que não cabe n vezes: o maior que cabe
  crescente(limitesDosPlanos([3, 3, 3], 5, 2), 5);
  crescente(limitesDosPlanos([0, -1, NaN], 6, 2), 6);
  // Kling: 4 planos em 3 s sai com décimos, sem plano de 0 s
  const p = promptDaCena(
    KLING,
    [1, 2, 3, 4].map((i) => planoDeCena(shot(i, { speech: '', motion_prompt: 'A step.' }), 1, { escalaFiel: true })),
    ctx(3),
  ).prompt;
  assertFalse(/\b(\d+(?:\.\d)?)–\1s:/.test(p), p);
});

Deno.test('revisão 8: "$&" e "$\'" do pedido não viram padrão de substituição', () => {
  assertEquals(
    promptDeEdicao(fichaDe('kwaivgi/kling-v4.0'), "Change the price tag to US$& and $' signs"),
    "Edit the input video: change the price tag to US$& and $' signs. Keep everything else unchanged.",
  );
  assertEquals(
    promptDeEdicao(fichaDe('runwayml/aleph-2'), 'Write $$ on the sign'),
    'Write $$ on the sign. Keep everything else the same.',
  );
});

Deno.test('revisão 9: o verbo de fala sai só do plano do apresentador; b-roll e elenco ficam inteiros', () => {
  const apresentador = shot(1, { motion_prompt: 'She talks to camera, smiling, slow push in.', speech: '' });
  const broll = shot(2, {
    with_character: false,
    role: 'problema',
    speech: '',
    keyframe_prompt: 'A clinic reception desk.',
    motion_prompt: 'The receptionist talks to a patient, camera pans right.',
  });
  const e = promptDaCena(
    KLING,
    [planoDeCena(apresentador, 3, { escalaFiel: true }), planoDeCena(broll, 3, { escalaFiel: true })],
    ctx(6, { calado: true, elenco: 'a friendly receptionist who talks with patients' }),
  );
  assertStringIncludes(e.prompt, 'The receptionist talks to a patient, camera pans right.');
  assertStringIncludes(e.prompt, 'a friendly receptionist who talks with patients');
  assertFalse(e.prompt.includes('She talks to camera'), e.prompt);
  assertStringIncludes(e.prompt, KLING.silencio); // a linha de silêncio é da unidade
  assertEquals(planoDeCena(broll, 3).calado, false);
  assertEquals(planoDeCena(apresentador, 3).calado, true);
  assertEquals(planoDeCena({ ...broll, role: 'cta' }, 3).calado, true);
  // cena final sem pessoa: a instrução de fala sai do texto, e a linha de boca fechada não entra
  // (a unidade só é calada com pessoa em cena: pedido sem pessoa não ganha pessoa)
  const fim = planoDeCena({ ...broll, role: 'cta', motion_prompt: 'A man talks to camera, slow push in.' }, 3);
  const semPessoa = promptDaCena(KLING, [fim], ctx(3, { calado: false })).prompt;
  assertFalse(/talks/.test(semPessoa), semPessoa);
  assertFalse(semPessoa.includes(KLING.silencio), semPessoa);
  // plano montado à mão, sem `calado`: vale o da unidade
  const aMao = { ...planoDeCena(broll, 3), calado: undefined };
  const p = promptDaCena(KLING, [aMao], ctx(3, { calado: true })).prompt;
  assertFalse(p.includes('talks'), p);
});

Deno.test('revisão 10: reserva de caracteres sai do espaço do corte', () => {
  const longo = 'The camera slowly pushes in on the wooden desk with papers. '.repeat(170);
  for (const ficha of [KLING, RUNWAY, VEO]) {
    const e = promptDaCena(ficha, [planoDeCena(shot(1, { motion_prompt: longo }), 5, { escalaFiel: true })], ctx(5, {
      calado: true,
      reserva_chars: 140,
    }));
    assert(e.prompt.length <= ficha.max_chars - 140, `${ficha.nome}: ${e.prompt.length}`);
    assert(e.prompt.endsWith([ficha.silencio, ...ficha.linhas_fixas].filter(Boolean).join('\n')), ficha.nome);
  }
  const sem = promptDaCena(KLING, [planoDeCena(shot(1, { motion_prompt: longo }), 5, { escalaFiel: true })], ctx(5));
  assert(sem.prompt.length > KLING.max_chars - 140, String(sem.prompt.length));
});

Deno.test('avisos em linguagem de tela: sem "prompt", sem contagem de caracteres', () => {
  const textos = [
    AVISO_PLANOS(KLING), AVISO_PLANOS(FICHA_GENERICA), AVISO_FALA, AVISO_CORTE, AVISO_AJUSTE, AVISO_NEGACAO(LUMA),
  ];
  for (const t of textos) {
    assertFalse(/prompt|caracter/i.test(t), t);
    assert(/^[A-ZÁÉÍÓÚ].*[.]$/.test(t), t);
  }
  // nenhum número (contagem) nos avisos que não levam nome de modelo
  for (const t of [AVISO_FALA, AVISO_CORTE, AVISO_AJUSTE]) assertFalse(/\d/.test(t), t);
  assertEquals(
    AVISO_PLANOS(KLING),
    'O Kling 4.0 não faz vários planos numa geração: as cenas foram descritas uma a uma, com corte entre elas.',
  );
  assertEquals(AVISO_FALA, 'Um trecho igual à narração saiu do texto: a fala entra pela narração.');
  assertEquals(AVISO_CORTE, 'O texto foi encurtado para caber no limite do modelo.');
});

Deno.test('Luma: pedido do refazer com negação traz o aviso de tela', () => {
  const e = promptDaCena(
    LUMA,
    [planoDeCena(shot(1, { motion_prompt: 'The woman turns to the window.', speech: '' }), 5, { escalaFiel: true })],
    ctx(5, { ajuste: 'No people in the background.' }),
  );
  assert(e.avisos.includes(AVISO_NEGACAO(LUMA)), e.avisos.join(' | '));
  assertStringIncludes(AVISO_NEGACAO(LUMA), 'o Luma Ray 3.2 entende negação ao contrário');
});

Deno.test('fala igual à narração tirada: o aviso de tela', () => {
  const e = promptDaCena(KLING, [planoDeCena(shot(1, { motion_prompt: `She says "${FALA}" and smiles.` }), 5)], ctx(5));
  assert(e.avisos.includes(AVISO_FALA), e.avisos.join(' | '));
});

// ── texto do roteirista × texto da pessoa (16/11/2026) ──────────────────────

const PEDALA = 'A mulher pedala no parque, com o capacete no guidão, sorrindo no fim da tarde, a câmera segue no mesmo ritmo.';
const daPessoa = (acao: string, calado = false) => ({
  idx: 1, dur_s: 5, acao, descricao_completa: '', com_personagem: calado, calado, fala: '',
});
const ctxPessoa = (extra: Partial<ContextoDaCena> = {}) =>
  ctx(5, { comImagemInicial: false, elenco: '', look: '', textoDaPessoa: true, ...extra });

Deno.test('roteirista (sem textoDaPessoa): Luma igual ao 2443551; Kling 4.0 com as linhas de 17/11/2026', () => {
  // saídas do adaptador no commit 2443551, com os mesmos planos e contexto; no Kling 4.0, o
  // plano único e o fim enxutos de 17/11/2026 (a limpeza do texto não mudou)
  const fim = 'No dialogue. No subtitles.';
  const esperado: Record<string, string> = {
    'luma/ray-3.2|No people.': '',
    'luma/ray-3.2|No text, no logos.': '',
    'luma/ray-3.2|João has no hat': '',
    'luma/ray-3.2|São Paulo skyline, no people': 'São Paulo skyline.',
    'luma/ray-3.2|João says olá': 'The person listens quietly, lips closed, calm expression.',
    'luma/ray-3.2|Dona Conceição said hello': 'The person listens quietly, lips closed, calm expression.',
    'kwaivgi/kling-v4.0|No people.': `One continuous shot. No cuts.\nNo people.\n${fim}`,
    'kwaivgi/kling-v4.0|No text, no logos.': `One continuous shot. No cuts.\nNo text, no logos.\n${fim}`,
    'kwaivgi/kling-v4.0|João has no hat': `One continuous shot. No cuts.\nJoão has no hat.\n${fim}`,
    'kwaivgi/kling-v4.0|São Paulo skyline, no people': `One continuous shot. No cuts.\nSão Paulo skyline, no people.\n${fim}`,
    'kwaivgi/kling-v4.0|João says olá':
      `One continuous shot. No cuts.\nThe person listens with lips closed, warm natural expression.\n${fim}`,
    'kwaivgi/kling-v4.0|Dona Conceição said hello':
      `One continuous shot. No cuts.\nThe person listens with lips closed, warm natural expression.\n${fim}`,
  };
  const casos: [string, boolean][] = [
    ['No people.', false], ['No text, no logos.', false], ['João has no hat', false], ['São Paulo skyline, no people', false],
    ['João says olá', true], ['Dona Conceição said hello', true],
  ];
  for (const id of ['luma/ray-3.2', 'kwaivgi/kling-v4.0']) {
    for (const [t, calado] of casos) {
      const p = planoDeCena({ idx: 1, motion_prompt: t, with_character: calado, speech: '' }, 5);
      const contexto = { dur_s: 5, comImagemInicial: false, referencias: 0, elenco: '', look: '', calado };
      assertEquals(promptDaCena(fichaDe(id), [p], contexto).prompt, esperado[`${id}|${t}`], `${id} · ${t}`);
      // textoDaPessoa: false é o mesmo que ausente
      assertEquals(promptDaCena(fichaDe(id), [p], { ...contexto, textoDaPessoa: false }).prompt, esperado[`${id}|${t}`]);
    }
  }
});

Deno.test('texto da pessoa no Luma: nada sai por "no" do português; o de 105 caracteres sai inteiro e sem aviso', () => {
  assertEquals(PEDALA.length, 109); // o pedido do relato ("105 caracteres"), contado pelo JavaScript
  for (const acao of [PEDALA, 'Show no palco', 'Pessoa anda no shopping center', 'Skate no half-pipe', 'Ana no Starbucks com MacBook']) {
    for (const comImagemInicial of [true, false]) {
      const e = promptDaCena(LUMA, [daPessoa(acao)], ctxPessoa({ comImagemInicial }));
      assertStringIncludes(e.prompt, acao);
      assertEquals(e.avisos, [], `${acao}: ${e.avisos.join(' | ')}`);
    }
  }
  // sem a origem, o texto passaria pela limpeza do roteirista (o defeito do relato)
  assertEquals(semTrechos(PEDALA, NEGA), '');
});

Deno.test('texto da pessoa no Luma: negação fica no texto e a tela avisa ("no" sozinho não avisa)', () => {
  for (const acao of [
    'Rua sem pessoas',
    'Mulher caminha no parque, no people around',
    'O cachorro corre, não late e nunca para.',
    'The dog runs without a leash.',
    "The baker doesn't smile.",
  ]) {
    const e = promptDaCena(LUMA, [daPessoa(acao)], ctxPessoa());
    assertStringIncludes(e.prompt, acao.replace(/\.$/, ''));
    assertEquals(e.avisos.filter((a) => a === AVISO_NEGACAO(LUMA)).length, 1, `${acao}: ${e.avisos.join(' | ')}`);
  }
  assert(pessoaNega('Rua sem pessoas'));
  assert(pessoaNega('no people around'));
  assertFalse(pessoaNega('Show no palco'));
  assertFalse(pessoaNega(PEDALA));
  // fora do Luma (não é sem_negacao), nada avisa
  assertEquals(promptDaCena(KLING, [daPessoa('Rua sem pessoas')], ctxPessoa()).avisos, []);
});

Deno.test('texto da pessoa com personagem calado: verbo de fala fica, com aviso; a linha de silêncio entra', () => {
  for (const acao of [
    'Ela fala com a câmera e sorri',
    'As mulheres conversam no balcão',
    'Ele DIZ bom dia ao entrar',
    'She talks to the camera',
  ]) {
    const e = promptDaCena(KLING, [daPessoa(acao, true)], ctxPessoa({ calado: true }));
    assertStringIncludes(e.prompt, acao);
    assertStringIncludes(e.prompt, KLING.silencio);
    assertEquals(e.avisos.filter((a) => a === AVISO_PEDE_FALA).length, 1, `${acao}: ${e.avisos.join(' | ')}`);
  }
  // sem verbo de fala, ou sem personagem calado: sem aviso
  assertEquals(promptDaCena(KLING, [daPessoa('Ela sorri para a câmera', true)], ctxPessoa({ calado: true })).avisos, []);
  assertEquals(promptDaCena(KLING, [daPessoa('Ela fala com a câmera')], ctxPessoa()).avisos, []);
  // palavra inteira: "falante", "dizeres" e "conversão" não contam
  assertFalse(pessoaPedeFala('O alto-falante toca e a placa tem dizeres; conversão de cor.'));
  assert(pessoaPedeFala('ela está FALANDO'));
  assertEquals(
    AVISO_PEDE_FALA,
    'O texto pede que alguém fale: nesta cena a fala entra pela narração, e o modelo pode mexer a boca.',
  );
});

Deno.test('texto da pessoa: a fala igual à narração e as palavras evitadas continuam saindo', () => {
  const fala = 'Bom dia, vizinhança! Hoje tem pão quentinho.';
  const plano = { ...daPessoa(`A placa diz "${fala}" e o padeiro sorri, plano premium`), fala };
  const e = promptDaCena(KLING, [plano], ctxPessoa());
  assertFalse(/vizinhan|premium/i.test(e.prompt), e.prompt);
  assert(e.avisos.includes(AVISO_FALA), e.avisos.join(' | '));
});

// ── corte: fim de frase ou de palavra quando há espaço; seco quando não há ───

Deno.test('cortar: termina em palavra inteira quando há espaço antes do teto; senão, seco no teto', () => {
  const semPontuacao = 'a mulher pedala no parque com o capacete no guidão sorrindo no fim da tarde e a câmera segue';
  const quebras = 'linha um\nlinha dois\nlinha tres\nlinha quatro';
  for (const texto of [semPontuacao, quebras, PEDALA]) {
    for (let max = 8; max < texto.length; max += 3) {
      const c = cortar(texto, max);
      assert(c.length <= max && c.length > 0, `${max}: ${c}`);
      assert(texto.startsWith(c), `${max}: ${c}`);
      // há espaço antes do teto: o corte cai no fim de uma palavra
      assert(!/[\p{L}\p{N}]/u.test(texto[c.length] ?? ' ') || !/[\p{L}\p{N}]$/u.test(c), `${max}: "${c}"`);
    }
  }
  assertEquals(cortar('palavra palavra', 3), 'pal');
  assertEquals(cortar("don't stop", 5), "don't");
  assertEquals(cortar('x'.repeat(50), 10), 'x'.repeat(10)); // nunca vazio quando havia texto
  assertEquals(cortar('東京の夜景をゆっくり撮影する', 4), '東京の夜');
  assertEquals(cortar('😀😀😀', 3), '😀'); // não parte o emoji ao meio
  assertEquals(cortar(`Uma palavra ${'x'.repeat(300)} fim`, 100), 'Uma palavra');
  assertEquals(cortar(quebras, 20), 'linha um\nlinha dois');
  assertEquals(cortar('   xxxxxxxxxx', 6), '   xxx'); // só espaço antes: seco
  // NFC antes de cortar: "ã" decomposto conta como um caractere
  assertEquals(cortar('Mamãe chegou cedo'.normalize('NFD'), 12), 'Mamãe chegou');
  // o de sempre continua: frase inteira na segunda metade
  assertEquals(cortar('Uma frase. Outra frase longa aqui sem fim', 15), 'Uma frase.');
  assertEquals(cortar('a b c d e f g h i j k l m n o p', 10), 'a b c d e');
});

Deno.test('promptDeEdicao: acima de 1.000 corta no fim de palavra, sem mudar o teto', () => {
  const pedido = 'deixe o céu laranja e a luz quente sobre a mesa de madeira da cozinha '.repeat(30);
  const p = promptDeEdicao(FICHA_GENERICA, pedido);
  assert(p.length <= 1000, String(p.length));
  assert(p.length > 900, String(p.length));
  const molde = `Change only this: ${pedido.trim()}`;
  assert(molde.startsWith(p), p.slice(-40));
  assert(!/[\p{L}\p{N}]/u.test(molde[p.length] ?? ' '), p.slice(-40));
});

// ── o texto da pessoa na faixa ideal (17/11/2026) ────────────────────────────

/** Texto da pessoa com exatamente `n` caracteres, sem ponto no fim (o pior caso: o adaptador põe o ponto). */
function textoDe(n: number): string {
  const t = 'a menina corre na praia ao sol e o cachorro pula na areia molhada '.repeat(Math.ceil(n / 60) + 1).slice(0, n);
  return t.endsWith(' ') ? `${t.slice(0, -1)}x` : t;
}

/** O envio da linha do tempo com o texto da pessoa como ação de um plano só (sem `comPessoa`: a pessoa do `calado`). */
function envioDaPessoa(
  ficha: ReturnType<typeof fichaDe>,
  texto: string,
  o: { comImagem: boolean; formato?: '9:16' | '16:9'; calado: boolean; comPessoa?: boolean; dur_s: number },
) {
  return promptDaCena(
    ficha,
    [{ idx: 1, dur_s: o.dur_s, acao: texto, descricao_completa: '', com_personagem: o.comPessoa ?? o.calado, calado: o.calado, fala: '' }],
    {
      dur_s: o.dur_s, comImagemInicial: o.comImagem, referencias: 0, elenco: '', look: '', calado: o.calado,
      textoDaPessoa: true, ...(o.formato ? { formato: o.formato } : {}),
    },
  );
}

type Opcao = boolean | undefined;
const OPCOES: Opcao[] = [undefined, false, true];

/**
 * As cenas que cabem nas opções, contadas à parte do adaptador: calado só com pessoa;
 * `calado: true` vale como pessoa; `comPessoa: false` sem `calado` = ninguém calado.
 */
function cenasDe(calado: Opcao, comPessoa: Opcao): { calado: boolean; comPessoa: boolean }[] {
  const todas = [{ calado: false, comPessoa: false }, { calado: false, comPessoa: true }, { calado: true, comPessoa: true }];
  return todas.filter((c) =>
    (calado === undefined || c.calado === calado) && (calado === true || comPessoa === undefined || c.comPessoa === comPessoa)
  );
}

Deno.test('tetoDoTextoNoEnvio: em toda ficha com faixa, calado e comPessoa, texto do tamanho do teto cabe no max; no caso exato, chega nele', () => {
  let casos = 0;
  let exatos = 0;
  for (const ficha of FICHAS) {
    for (const contexto of ['cena_sem_imagem', 'cena_com_imagem'] as const) {
      const faixa = ficha.faixa_ideal[contexto];
      if (!faixa) continue;
      const comImagem = contexto === 'cena_com_imagem';
      for (const formato of ['9:16', '16:9'] as const) {
        for (const calado of OPCOES) {
          for (const comPessoa of OPCOES) {
            const teto = tetoDoTextoNoEnvio(ficha, faixa, { comImagem, formato, calado, comPessoa });
            if (teto <= 0) continue;
            const texto = textoDe(teto);
            assertEquals(texto.length, teto);
            const cenas = cenasDe(calado, comPessoa);
            assert(cenas.length > 0);
            for (const cena of cenas) {
              for (const dur_s of [1, 5, 15, 30]) {
                const { prompt } = envioDaPessoa(ficha, texto, { comImagem, formato, ...cena, dur_s });
                const nome = `${ficha.nome} · ${contexto} · ${formato} · opções ${calado}/${comPessoa} · cena ${cena.calado}/${cena.comPessoa} · ${dur_s} s`;
                assert(prompt.length <= faixa.max, `${nome}: ${prompt.length} > ${faixa.max}`);
                // o texto entrou inteiro (nada foi cortado para caber)
                assertStringIncludes(prompt, texto.slice(1), nome);
                // uma cena só cabe nas opções: a conta é exata, o prompt final fica no max
                if (cenas.length === 1) {
                  assertEquals(prompt.length, faixa.max, nome);
                  exatos++;
                }
                casos++;
              }
            }
          }
        }
      }
    }
  }
  assert(casos >= 23 * 2 * 9 * 4, String(casos));
  assert(exatos >= 23 * 2 * 4 * 4, String(exatos));
});

Deno.test('acrescimoDoEnvio: calado e comPessoa exatos, o pior caso sem eles, e calado implica pessoa', () => {
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    for (const comImagem of [false, true]) {
      for (const formato of [undefined, '9:16', '16:9'] as const) {
        const a = (calado: Opcao, comPessoa: Opcao) => acrescimoDoEnvio(ficha, { comImagem, formato, calado, comPessoa });
        const nome = `${ficha.nome} ${comImagem} ${formato}`;
        const semPessoa = a(false, false);
        const pessoaSemFala = a(false, true);
        const pessoaCalada = a(true, true);
        // sem opções: o maior dos casos possíveis
        assertEquals(a(undefined, undefined), Math.max(semPessoa, pessoaSemFala, pessoaCalada), nome);
        // calado: true com comPessoa: false vale como pessoa em cena
        assertEquals(a(true, false), pessoaCalada, nome);
        assertEquals(a(true, undefined), pessoaCalada, nome);
        // sem pessoa, ninguém fica de boca fechada
        assertEquals(a(undefined, false), semPessoa, nome);
        assertEquals(a(undefined, true), Math.max(pessoaSemFala, pessoaCalada), nome);
        assertEquals(a(false, undefined), Math.max(semPessoa, pessoaSemFala), nome);
        // a linha de silêncio é a única diferença entre a pessoa calada e a que não está
        assertEquals(pessoaCalada - pessoaSemFala, ficha.silencio ? ficha.silencio.length + 1 : 0, nome);
        // as linhas de pessoa são a única diferença entre sem pessoa e pessoa sem fala
        const dePessoa = (ficha.linhas_fixas_com_pessoa ?? []).reduce((n, l) => n + l.length + 1, 0);
        assertEquals(pessoaSemFala - semPessoa, dePessoa, nome);
      }
    }
  }
});

Deno.test('tetoDoTextoNoEnvio: Kling 4.0, com números (plano único e fim enxutos em 17/11/2026)', () => {
  const kling = KLING;
  const faixa = kling.faixa_ideal.cena_sem_imagem!;
  assertEquals([faixa.min, faixa.max], [130, 530]);
  // plano único (29 + 1) + ponto (1) + silêncio (61 + 1) + "No dialogue. No subtitles." (26 + 1) = 120
  assertEquals(acrescimoDoEnvio(kling, { comImagem: false, formato: '9:16' }), 120);
  assertEquals(tetoDoTextoNoEnvio(kling, faixa, { comImagem: false, formato: '9:16' }), 410);
  assertEquals(tetoDoTextoNoEnvio(kling, faixa, { comImagem: false }), 410); // sem formato = vertical
  // só texto, nada diz a proporção: o 16:9 é igual
  assertEquals(acrescimoDoEnvio(kling, { comImagem: false, formato: '16:9' }), 120);
  // a cena sem pessoa não leva a linha de silêncio: 58, teto 472
  assertEquals(acrescimoDoEnvio(kling, { comImagem: false, formato: '9:16', calado: false, comPessoa: false }), 58);
  assertEquals(tetoDoTextoNoEnvio(kling, faixa, { comImagem: false, formato: '9:16', calado: false, comPessoa: false }), 472);
  assertEquals(tetoDoTextoNoEnvio(kling, faixa, { comImagem: false, formato: '9:16', calado: true, comPessoa: true }), 410);
  // com imagem: + a âncora (99 + 1); no 16:9, "horizontal" tem duas letras a mais
  const comImagem = kling.faixa_ideal.cena_com_imagem!;
  assertEquals(acrescimoDoEnvio(kling, { comImagem: true, formato: '9:16' }), 220);
  assertEquals(tetoDoTextoNoEnvio(kling, comImagem, { comImagem: true, formato: '9:16' }), 370);
  assertEquals(acrescimoDoEnvio(kling, { comImagem: true, formato: '16:9' }), 222);
  assertEquals(tetoDoTextoNoEnvio(kling, comImagem, { comImagem: true, formato: '16:9' }), 368);
  assertEquals(tetoDoTextoNoEnvio(kling, comImagem, { comImagem: true, formato: '9:16', calado: false, comPessoa: false }), 432);
  // o piso: 130 − 120 = 10 no pior caso; 130 − 58 = 72 sem pessoa
  assertEquals(pisoDoTextoNoEnvio(kling, faixa, { comImagem: false, formato: '9:16' }), 10);
  assertEquals(pisoDoTextoNoEnvio(kling, faixa, { comImagem: false, formato: '9:16', calado: false, comPessoa: false }), 72);
  // 410 caracteres: no pior caso, o prompt final fica exatamente no max
  const pior = envioDaPessoa(kling, textoDe(410), { comImagem: false, formato: '9:16', calado: true, dur_s: 30 });
  assertEquals(pior.prompt.length, 530);
  // a conta antiga (503, removida em 17/11/2026) passava do max: 503 caracteres viram 561 sem silêncio
  const antigo = envioDaPessoa(kling, textoDe(503), { comImagem: false, formato: '9:16', calado: false, dur_s: 5 });
  assertEquals(antigo.prompt.length, 561);
  assert(antigo.prompt.length > faixa.max);
});

Deno.test('acrescimoDoEnvio: no pior caso, a mesma medida da reserva do pedido, e não depende do teto da ficha', () => {
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    for (const comImagem of [false, true]) {
      for (const formato of [undefined, '9:16', '16:9'] as const) {
        const acrescimo = acrescimoDoEnvio(ficha, { comImagem, formato });
        const reserva = reservaDoPedido(ficha, { comImagem, formato });
        // a reserva mede a cena sem pessoa e a de pessoa calada: o caso equivalente é calado
        if (reserva !== null) {
          assertEquals(acrescimo, reserva, `${ficha.nome} ${comImagem} ${formato}`);
          assertEquals(acrescimoDoEnvio(ficha, { comImagem, formato, calado: true }), reserva, ficha.nome);
        }
        // medido sem teto: a ficha apertada dá o mesmo acréscimo
        assertEquals(acrescimoDoEnvio({ ...ficha, max_chars: 50 }, { comImagem, formato }), acrescimo, ficha.nome);
        assert(acrescimo > 0, ficha.nome);
      }
    }
  }
});

Deno.test('tetoDoTextoNoEnvio e pisoDoTextoNoEnvio: nunca sobem para o mínimo; o acréscimo que come a faixa dá 0', () => {
  // Kling 4.0 com imagem acrescenta 220 no pior caso: faixa de 150 a 220 não deixa nada
  assertEquals(tetoDoTextoNoEnvio(KLING, { min: 150, max: 220 }, { comImagem: true }), 0);
  assertEquals(pisoDoTextoNoEnvio(KLING, { min: 150, max: 220 }, { comImagem: true }), 0);
  // o que sobra, sem arredondar para o mínimo
  assertEquals(tetoDoTextoNoEnvio(KLING, { min: 200, max: 227 }, { comImagem: true }), 7);
  // Kling 3.0 só texto (340 a 820, acréscimo 106): piso 234, teto 714
  const kling3 = fichaDe('kwaivgi/kling-v3-video');
  const faixa = kling3.faixa_ideal.cena_sem_imagem!;
  assertEquals(acrescimoDoEnvio(kling3, { comImagem: false }), 106);
  assertEquals(pisoDoTextoNoEnvio(kling3, faixa, { comImagem: false }), 234);
  assertEquals(tetoDoTextoNoEnvio(kling3, faixa, { comImagem: false }), 714);
  // texto do tamanho do piso chega ao mínimo da faixa no caso de maior acréscimo
  const noPiso = envioDaPessoa(kling3, textoDe(234), { comImagem: false, calado: true, dur_s: 30 });
  assertEquals(noPiso.prompt.length, faixa.min);
});

Deno.test('Seedance 2.0 e Wan 3: a conta segue a cena (linhas de pessoa e de imagem)', () => {
  // Seedance com imagem (200 a 400): sem pessoa 84, pessoa sem fala 146, pessoa calada 208
  const faixa = SEEDANCE.faixa_ideal.cena_com_imagem!;
  const teto = (calado: Opcao, comPessoa: Opcao) => tetoDoTextoNoEnvio(SEEDANCE, faixa, { comImagem: true, calado, comPessoa });
  assertEquals(teto(false, false), 316);
  assertEquals(teto(false, true), 254);
  assertEquals(teto(true, true), 192);
  assertEquals(teto(undefined, undefined), 192);
  // Wan 3: "Maintain the look of the image throughout." (42 + 1) só com imagem
  assertEquals(
    acrescimoDoEnvio(WAN, { comImagem: true, calado: false, comPessoa: false }) -
      acrescimoDoEnvio(WAN, { comImagem: false, calado: false, comPessoa: false }),
    43,
  );
});

// ── o exemplo pronto de cada ficha ("Ver exemplo", 17/11/2026) ──────────────

Deno.test('exemplos de cena: pelo adaptador, o texto entra inteiro, o prompt fica na faixa (sem faixa, no teto) e sem aviso', () => {
  let cenas = 0;
  let envios = 0;
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    for (const contexto of ['cena_sem_imagem', 'cena_com_imagem'] as const) {
      const texto = ficha.exemplos[contexto];
      if (texto === null) continue;
      cenas++;
      const comImagem = contexto === 'cena_com_imagem';
      const faixa = ficha.faixa_ideal[contexto];
      // negação e verbo de fala ficariam no texto da pessoa (com aviso no Luma e no calado)
      assertFalse(pessoaNega(texto), `${ficha.nome} · ${contexto}`);
      assertFalse(pessoaPedeFala(texto), `${ficha.nome} · ${contexto}`);
      for (const formato of ['9:16', '16:9'] as const) {
        if (faixa) {
          // entre o piso da cena sem pessoa (o maior) e o teto do pior caso (o menor)
          const semPessoa = { comImagem, formato, calado: false, comPessoa: false };
          const piso = pisoDoTextoNoEnvio(ficha, faixa, semPessoa);
          const teto = tetoDoTextoNoEnvio(ficha, faixa, { comImagem, formato });
          const nome = `${ficha.nome} · ${contexto} · ${formato}`;
          assert(texto.length >= piso, `${nome}: ${texto.length} < piso ${piso}`);
          assert(texto.length <= teto, `${nome}: ${texto.length} > teto ${teto}`);
        }
        for (const calado of [false, true]) {
          for (const comPessoa of [false, true]) {
            const envio = envioDaPessoa(ficha, texto, { comImagem, formato, calado, comPessoa, dur_s: 5 });
            const nome = `${ficha.nome} · ${contexto} · ${formato} · calado ${calado} · pessoa ${comPessoa}`;
            assertStringIncludes(envio.prompt, texto, nome);
            if (faixa) {
              assert(envio.prompt.length >= faixa.min, `${nome}: ${envio.prompt.length} < ${faixa.min}`);
              assert(envio.prompt.length <= faixa.max, `${nome}: ${envio.prompt.length} > ${faixa.max}`);
            } else {
              assert(envio.prompt.length <= ficha.max_chars, `${nome}: ${envio.prompt.length} > ${ficha.max_chars}`);
            }
            assertEquals(envio.avisos, [], nome);
            envios++;
          }
        }
      }
    }
  }
  // 12 fichas de geração e a genérica, os dois começos de cena; o Grok (2) e o Grok R2V (só do texto)
  assertEquals(cenas, 29);
  assertEquals(envios, 29 * 2 * 4);
});

Deno.test('exemplos de cena sem faixa (HappyHorse só texto e genérica): no tamanho combinado', () => {
  const semFaixa: string[] = [];
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    for (const contexto of ['cena_sem_imagem', 'cena_com_imagem'] as const) {
      const texto = ficha.exemplos[contexto];
      if (texto === null || ficha.faixa_ideal[contexto]) continue;
      semFaixa.push(`${ficha.nome} · ${contexto}`);
      const [min, max] = contexto === 'cena_sem_imagem' ? [150, 400] : [80, 250];
      assert(texto.length >= min && texto.length <= max, `${ficha.nome} · ${contexto}: ${texto.length}`);
    }
  }
  assertEquals(semFaixa, [
    'HappyHorse 1.1 · cena_sem_imagem',
    // Grok (20/11/2026): sem guia oficial de prompt, sem faixa
    'Grok Imagine Video · cena_sem_imagem',
    'Grok Imagine Video · cena_com_imagem',
    'Grok Imagine R2V · cena_sem_imagem',
    'Genérica · cena_sem_imagem',
    'Genérica · cena_com_imagem',
  ]);
});

Deno.test('exemplos de edição: no molde do modelo, inteiros e dentro da faixa de edição', () => {
  const comEdicao = [...FICHAS, FICHA_GENERICA].filter((f) => f.exemplos.edicao !== null);
  assertEquals(comEdicao.map((f) => f.nome), ['Runway Aleph 2', 'Wan 2.7 Edit']);
  for (const ficha of comEdicao) {
    const texto = ficha.exemplos.edicao!;
    const faixa = ficha.faixa_ideal.edicao!;
    assertFalse(pessoaNega(texto), ficha.nome);
    assertFalse(pessoaPedeFala(texto), ficha.nome);
    const prompt = promptDeEdicao(ficha, texto);
    // o molde tira a pontuação do fim e, com o pedido no meio da frase, a maiúscula inicial
    const pedido = texto.replace(/[.!?]+$/, '');
    assert(
      prompt.includes(pedido) || prompt.includes(pedido[0].toLowerCase() + pedido.slice(1)),
      `${ficha.nome}: ${prompt}`,
    );
    assert(prompt.length >= faixa.min && prompt.length <= faixa.max, `${ficha.nome}: ${prompt.length}`);
  }
});
