// Testes puros do estilo da referência na cena (`estiloNaCena`, em prompt-de-cena.ts).
//   bunx deno test supabase/tests/_shared/estilo-na-cena_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import {
  CAMERAS, ENQUADRAMENTOS, type EstiloDaReferencia, LUZES, NOME_DO_CAMPO, normalizarEstilo, RITMOS,
} from '../../functions/_shared/estilo-da-referencia.ts';
import { FICHA_GENERICA, FICHA_LUMA_RAY_32, FICHA_RUNWAY_GEN_45, FICHAS, fichaDe, type FichaDeVideo } from '../../functions/_shared/fichas-de-video.ts';
import {
  acrescimoDoEnvio, type CampoDoEstilo, type CenaDoEstilo, estiloNaCena, FRASE_DA_CAMERA, FRASE_DA_LUZ, FRASE_DO_ENQUADRAMENTO,
  FRASE_DO_RITMO, MANDA_FALAR, MOTIVO_DO_ESTILO, NEGA, PALAVRAS_DO_CAMPO, pessoaJaEscreveu, pessoaNega, pessoaPedeFala,
  promptDaCena, tetoDoTextoNoEnvio, textoComEstilo,
} from '../../functions/_shared/prompt-de-cena.ts';

const KLING = fichaDe('kwaivgi/kling-v4.0');
const TODAS: FichaDeVideo[] = [...FICHAS, FICHA_GENERICA];

/** Os três estilos do pedido, passados pela lista fechada como chegam do banco. */
function estiloDe(bruto: unknown): EstiloDaReferencia {
  const { estilo, fora } = normalizarEstilo(bruto);
  assertEquals(fora, []);
  return estilo!;
}
const E1 = estiloDe({
  versao: 1, duracao_s: 15, ritmo: 'cortes_secos_rapidos', planos: [
    { inicio_s: 0, fim_s: 3, enquadramento: 'plano_fechado', camera: 'na_mao', luz: 'natural_de_lado' },
    { inicio_s: 3, fim_s: 7, enquadramento: 'plano_medio', camera: 'acompanha_de_lado', luz: 'natural_suave' },
    { inicio_s: 7, fim_s: 11, enquadramento: 'detalhe', camera: 'parada', luz: 'natural_suave' },
    { inicio_s: 11, fim_s: 15, enquadramento: 'plano_aberto', camera: 'sobe', luz: 'contraluz' },
  ],
});
const E2 = estiloDe({
  versao: 1, duracao_s: 12, ritmo: 'tomada_unica',
  planos: [{ inicio_s: 0, fim_s: 12, enquadramento: 'plano_medio', camera: 'gira_em_volta', luz: null }],
});
const E3 = estiloDe({
  versao: 1, duracao_s: 9.5, ritmo: null, planos: [
    { inicio_s: 0, fim_s: 4, enquadramento: 'detalhe', camera: 'avanca', luz: 'estudio' },
    { inicio_s: 4, fim_s: 9.5, enquadramento: null, camera: 'parada', luz: 'dura' },
  ],
});
const ESTILOS = [E1, E2, E3];

/** Texto curto da pessoa, sem palavra de câmera, luz, enquadramento ou corte. */
const CURTO = 'Uma xícara de café sobre a mesa de madeira';

/** Texto da pessoa com exatamente `n` caracteres, sem palavra das listas e sem ponto no fim. */
function textoDe(n: number): string {
  const t = 'o bolo de chocolate gira devagar sobre o prato branco e a calda escorre pelas bordas '
    .repeat(Math.ceil(n / 80) + 1).slice(0, n);
  return t.endsWith(' ') ? `${t.slice(0, -1)}x` : t;
}

type Cena = { calado: boolean; comPessoa: boolean };
/** O envio da linha do tempo (`envioDaCena` no director-advance): o texto como a ação de um plano. */
function envio(ficha: FichaDeVideo, texto: string, comImagem: boolean, formato: '9:16' | '16:9' | undefined, cena: Cena) {
  return promptDaCena(
    ficha,
    [{ idx: 1, dur_s: 5, acao: texto, descricao_completa: '', com_personagem: cena.comPessoa, calado: cena.calado, fala: '' }],
    {
      dur_s: 5, comImagemInicial: comImagem, referencias: 0, elenco: '', look: '', calado: cena.calado,
      textoDaPessoa: true, ...(formato ? { formato } : {}),
    },
  );
}

/** As cenas que as opções admitem (calado só com pessoa; `calado: true` vale como pessoa). */
function cenasDe(calado?: boolean, comPessoa?: boolean): Cena[] {
  const todas = [{ calado: false, comPessoa: false }, { calado: false, comPessoa: true }, { calado: true, comPessoa: true }];
  return todas.filter((c) =>
    (calado === undefined || c.calado === calado) && (calado === true || comPessoa === undefined || c.comPessoa === comPessoa)
  );
}
const OPCOES: { calado?: boolean; comPessoa?: boolean }[] = [
  {},
  { calado: false, comPessoa: false },
  { calado: false, comPessoa: true },
  { calado: true, comPessoa: true },
];

const faixaDe = (ficha: FichaDeVideo, comImagem: boolean) => ficha.faixa_ideal[comImagem ? 'cena_com_imagem' : 'cena_sem_imagem'];
const MAPAS: Record<CampoDoEstilo, [Record<string, string>, Record<string, string>]> = {
  camera: [CAMERAS, FRASE_DA_CAMERA],
  luz: [LUZES, FRASE_DA_LUZ],
  enquadramento: [ENQUADRAMENTOS, FRASE_DO_ENQUADRAMENTO],
  ritmo: [RITMOS, FRASE_DO_RITMO],
};
const TERMO_DE_BASTIDOR = /sem custo|gr[áa]tis|gratuit|adaptador|prompt|max_chars|token|caractere/i;
const motivosVistos = new Set<string>();
const anota = (r: { fora: string[] }) => r.fora.forEach((m) => motivosVistos.add(m));

// ── o vocabulário ────────────────────────────────────────────────────────────

Deno.test('vocabulário: todo valor das quatro listas tem frase em inglês, curta, terminada em ponto', () => {
  let frases = 0;
  for (const [campo, [lista, mapa]] of Object.entries(MAPAS)) {
    assertEquals(Object.keys(mapa).sort(), Object.keys(lista).sort(), campo);
    for (const [id, frase] of Object.entries(mapa)) {
      const nome = `${campo}.${id}: ${frase}`;
      assert(/^[A-Z][A-Za-z -]+\.$/.test(frase), nome);
      assert(frase.length <= 40, nome);
      frases++;
    }
  }
  assertEquals(frases, 9 + 7 + 4 + 4);
});

Deno.test('vocabulário: nenhuma frase nega, pede fala ou usa palavra que alguma ficha manda evitar', () => {
  const evitadas = [...new Set(TODAS.flatMap((f) => f.evitar_palavras))];
  assert(evitadas.includes('cinematic') && evitadas.includes('beautiful'));
  for (const [campo, [, mapa]] of Object.entries(MAPAS)) {
    for (const [id, frase] of Object.entries(mapa)) {
      const nome = `${campo}.${id}: ${frase}`;
      // Luma (sem_negacao): nem "no", "not", "without"
      assertFalse(NEGA.test(frase), nome);
      assertFalse(pessoaNega(frase), nome);
      assertFalse(MANDA_FALAR.test(frase), nome);
      assertFalse(pessoaPedeFala(frase), nome);
      for (const p of evitadas) assertFalse(new RegExp(`\\b${p}\\b`, 'i').test(frase), `${nome} · ${p}`);
    }
  }
});

Deno.test('vocabulário: cada frase que pode ir é lida como já escrita no próprio campo (o estilo não se repete)', () => {
  for (const [campo, [, mapa]] of Object.entries(MAPAS) as [CampoDoEstilo, [unknown, Record<string, string>]][]) {
    for (const [id, frase] of Object.entries(mapa)) {
      if (id === 'tomada_unica') continue; // nunca vai ao modelo
      assert(pessoaJaEscreveu(frase, campo), `${campo}.${id}: ${frase}`);
    }
  }
  // aplicar de novo sobre o texto que já leva o trecho não acrescenta nada
  for (const estilo of ESTILOS) {
    for (let plano = 0; plano < estilo.planos.length; plano++) {
      const cena: CenaDoEstilo = { plano, comImagem: false, planosDaCena: 3 };
      const r = estiloNaCena(KLING, CURTO, estilo, cena);
      assert(r.texto, String(plano));
      assertEquals(estiloNaCena(KLING, textoComEstilo(CURTO, r.texto), estilo, cena).texto, '');
    }
  }
});

// ── o texto da pessoa já diz (regra 5) ──────────────────────────────────────

Deno.test('pessoaJaEscreveu: palavra inteira, sem acento e sem caixa, em português e nos termos de cinema em inglês', () => {
  const sim: [string, CampoDoEstilo][] = [
    ['a câmera se aproxima devagar', 'camera'],
    ['A CAMERA SOBE', 'camera'],
    ['travelling lateral pela sala', 'camera'],
    ['um zoom lento no rosto', 'camera'],
    ['visto de um drone', 'camera'],
    ['panorâmica da praia', 'camera'],
    ['slow push in', 'camera'],
    ['luz suave da janela', 'luz'],
    ['Iluminação de estúdio', 'luz'],
    ['em contraluz', 'luz'],
    ['no pôr-do-sol', 'luz'],
    ['à noite, na rua', 'luz'],
    ['sombras longas na parede', 'luz'],
    ['golden hour', 'luz'],
    ['em plano fechado', 'enquadramento'],
    ['Plano Médio da mesa', 'enquadramento'],
    ['um close-up nas mãos', 'enquadramento'],
    ['detalhe da textura', 'enquadramento'],
    ['foto macro', 'enquadramento'],
    ['wide shot of the street', 'enquadramento'],
    ['cortes rápidos', 'ritmo'],
    ['numa tomada só', 'ritmo'],
    ['transições suaves', 'ritmo'],
  ];
  for (const [texto, campo] of sim) assert(pessoaJaEscreveu(texto, campo), `${campo}: ${texto}`);
  const nao: [string, CampoDoEstilo][] = [
    ['a panela no fogão', 'camera'],
    ['a menina corre na praia', 'camera'],
    ['ela segura o copo na mão', 'camera'],
    ['o solo seco do deserto', 'luz'],
    ['a pedra reluz', 'luz'],
    ['o vidro brilha', 'luz'],
    ['uma planta no canto', 'enquadramento'],
    ['o closet aberto', 'enquadramento'],
    ['a cortina balança', 'ritmo'],
    [CURTO, 'camera'],
    [CURTO, 'luz'],
    [CURTO, 'enquadramento'],
    [CURTO, 'ritmo'],
  ];
  for (const [texto, campo] of nao) assertFalse(pessoaJaEscreveu(texto, campo), `${campo}: ${texto}`);
  // as listas estão documentadas e não têm repetição depois de normalizar
  for (const [campo, lista] of Object.entries(PALAVRAS_DO_CAMPO)) {
    assertEquals(new Set(lista).size, lista.length, campo);
    assert(lista.length >= 10, campo);
  }
});

Deno.test('texto que já diz a câmera: a câmera do estilo não entra, com o motivo; a luz e o enquadramento ainda entram', () => {
  const texto = 'A câmera se aproxima devagar da xícara de café sobre a mesa';
  const r = estiloNaCena(KLING, texto, E1, { plano: 0, comImagem: false });
  assertEquals(r.texto, 'Close-up framing. Natural side light.');
  assertEquals(r.fora, ['Câmera: você já escreveu a câmera no texto.', 'Ritmo: esta cena tem um plano só.']);
  // o mesmo para a luz e para o enquadramento
  const luz = estiloNaCena(KLING, 'Uma xícara na luz suave da janela', E1, { plano: 0, comImagem: false });
  assertEquals(luz.texto, 'Close-up framing. Handheld camera.');
  assertStringIncludes(luz.fora.join(' | '), 'Luz: você já escreveu a luz no texto.');
  const enq = estiloNaCena(KLING, 'Plano fechado de uma xícara', E1, { plano: 0, comImagem: false });
  assertEquals(enq.texto, 'Handheld camera. Natural side light.');
  assertStringIncludes(enq.fora.join(' | '), 'Enquadramento: você já escreveu o enquadramento no texto.');
  // cortes escritos pela pessoa, numa cena de vários planos: o ritmo do estilo fica de fora
  const cortes = estiloNaCena(KLING, 'Uma xícara, depois cortes rápidos para o bule', E1, { plano: 0, comImagem: false, planosDaCena: 3 });
  assertFalse(cortes.texto.includes(FRASE_DO_RITMO.cortes_secos_rapidos));
  assertStringIncludes(cortes.fora.join(' | '), 'Ritmo: você já escreveu o ritmo no texto.');
});

// ── toda ficha, todo começo, todo formato, os três estilos ───────────────────

Deno.test('toda ficha: com texto curto, o prompt final fica na faixa (sem faixa, no máximo), com o texto inteiro e sem aviso novo', () => {
  let casos = 0;
  let envios = 0;
  let comCamera = 0;
  for (const ficha of TODAS) {
    for (const comImagem of [false, true]) {
      const faixa = faixaDe(ficha, comImagem);
      const limite = faixa ? faixa.max : ficha.max_chars;
      for (const formato of ['9:16', '16:9'] as const) {
        for (const estilo of ESTILOS) {
          for (let plano = 0; plano < estilo.planos.length; plano++) {
            for (const opcao of OPCOES) {
              for (const texto of [CURTO, `${CURTO}.`]) {
                const cena: CenaDoEstilo = { plano, comImagem, formato, ...opcao };
                const r = estiloNaCena(ficha, texto, estilo, cena);
                const nome = `${ficha.nome} · imagem ${comImagem} · ${formato} · plano ${plano} · ${JSON.stringify(opcao)} · ${texto.slice(-5)}`;
                // ordem determinística: mesma entrada, mesma saída
                assertEquals(estiloNaCena(ficha, texto, estilo, cena), r, nome);
                anota(r);
                const p = estilo.planos[plano];
                // com imagem, só a câmera; sem imagem e com texto curto, cabe o plano inteiro
                if (comImagem) {
                  if (p.luz) assertFalse(r.texto.includes(FRASE_DA_LUZ[p.luz]), nome);
                  if (p.enquadramento) assertFalse(r.texto.includes(FRASE_DO_ENQUADRAMENTO[p.enquadramento]), nome);
                }
                // com imagem, "gira em volta" não entra (inventaria o lado que a foto não mostra)
                if (p.camera && comImagem && p.camera === 'gira_em_volta') {
                  assertFalse(r.texto.includes(FRASE_DA_CAMERA[p.camera]), nome);
                  assert(r.fora.includes(MOTIVO_DO_ESTILO.giroComImagem()), nome);
                } else if (p.camera) {
                  assertStringIncludes(r.texto, FRASE_DA_CAMERA[p.camera], nome);
                  comCamera++;
                }
                const final = textoComEstilo(texto, r.texto);
                for (const c of cenasDe(opcao.calado, opcao.comPessoa)) {
                  const so = envio(ficha, texto, comImagem, formato, c);
                  const junto = envio(ficha, final, comImagem, formato, c);
                  const onde = `${nome} · cena ${c.calado}/${c.comPessoa}`;
                  assertStringIncludes(junto.prompt, texto.replace(/\.$/, ''), onde);
                  if (r.texto) assertStringIncludes(junto.prompt, r.texto, onde);
                  assert(junto.prompt.length <= limite, `${onde}: ${junto.prompt.length} > ${limite}`);
                  assertEquals(junto.avisos, so.avisos, onde);
                  envios++;
                }
                casos++;
              }
            }
          }
        }
      }
    }
  }
  // 17 fichas (15 + as duas do Grok, 20/11/2026) × 2 começos × 2 formatos × 7 planos × 4 opções × 2 textos
  assertEquals(casos, 17 * 2 * 2 * 7 * 4 * 2);
  assertEquals(envios, 17 * 2 * 2 * 7 * (3 + 1 + 1 + 1) * 2);
  // menos o giro com imagem (E2, plano 0): 17 fichas × 2 formatos × 4 opções × 2 textos
  assertEquals(comCamera, casos - 17 * 2 * 4 * 2);
});

Deno.test('sem imagem e texto curto: o plano entra inteiro, na ordem enquadramento, câmera, luz', () => {
  assertEquals(
    estiloNaCena(KLING, CURTO, E1, { plano: 0, comImagem: false }),
    { texto: 'Close-up framing. Handheld camera. Natural side light.', fora: ['Ritmo: esta cena tem um plano só.'] },
  );
  assertEquals(
    estiloNaCena(KLING, CURTO, E1, { plano: 3, comImagem: false, formato: '16:9' }),
    { texto: 'Wide shot. Camera rises slowly. Backlit.', fora: ['Ritmo: esta cena tem um plano só.'] },
  );
  // juntos pelo separador: ponto e espaço sem pontuação no fim; espaço com ela
  assertEquals(textoComEstilo(CURTO, 'Slow push in.'), `${CURTO}. Slow push in.`);
  assertEquals(textoComEstilo(`${CURTO}.`, 'Slow push in.'), `${CURTO}. Slow push in.`);
  assertEquals(textoComEstilo(`${CURTO}!  `, 'Slow push in.'), `${CURTO}! Slow push in.`);
  assertEquals(textoComEstilo('Ela olha e sorri "uau"', 'Backlit.'), 'Ela olha e sorri "uau". Backlit.');
  assertEquals(textoComEstilo(`${CURTO}  `, ''), `${CURTO}  `);
  assertEquals(textoComEstilo('', 'Backlit.'), 'Backlit.');
});

// ── com imagem (regra 3) ─────────────────────────────────────────────────────

Deno.test('com imagem: luz e enquadramento sempre em fora, com o motivo do quadro, em toda ficha', () => {
  for (const ficha of TODAS) {
    for (const estilo of ESTILOS) {
      for (let plano = 0; plano < estilo.planos.length; plano++) {
        for (const texto of [CURTO, textoDe(900)]) {
          const r = estiloNaCena(ficha, texto, estilo, { plano, comImagem: true });
          anota(r);
          const p = estilo.planos[plano];
          const nome = `${ficha.nome} · plano ${plano} · ${texto.length}`;
          assertEquals(r.fora.includes(MOTIVO_DO_ESTILO.quadro('luz')), p.luz !== null, nome);
          assertEquals(r.fora.includes(MOTIVO_DO_ESTILO.quadro('enquadramento')), p.enquadramento !== null, nome);
          assertFalse(/Luz|Enquadramento/.test(r.fora.filter((m) => !m.includes('quadro inicial')).join(' ')), nome);
        }
      }
    }
  }
});

// ── campo null e ritmo (regra 6) ─────────────────────────────────────────────

Deno.test('campo null não entra e não gera motivo; ritmo null e tomada única numa cena de um plano não geram nada', () => {
  // E2: luz null, tomada única
  assertEquals(
    estiloNaCena(KLING, CURTO, E2, { plano: 0, comImagem: false }),
    { texto: 'Medium shot. Slow orbit around the subject.', fora: [] },
  );
  // E3, plano 2: enquadramento null, ritmo null; com imagem, só o motivo da luz
  assertEquals(
    estiloNaCena(KLING, CURTO, E3, { plano: 1, comImagem: true }),
    { texto: 'Locked-off static camera.', fora: ['Luz: o quadro inicial já define.'] },
  );
  assertEquals(
    estiloNaCena(KLING, CURTO, E3, { plano: 1, comImagem: false }),
    { texto: 'Locked-off static camera. Hard direct light.', fora: [] },
  );
  // estilo sem plano: só o ritmo pode dizer algo
  const semPlano = { versao: 1, duracao_s: 5, ritmo: 'cortes_calmos', planos: [] } as EstiloDaReferencia;
  assertEquals(estiloNaCena(KLING, CURTO, semPlano, { plano: 0, comImagem: false }), {
    texto: '',
    fora: ['Ritmo: esta cena tem um plano só.'],
  });
});

Deno.test('ritmo de corte: numa cena de um plano vai para fora; com 3 planos entra se couber; tomada única com cortes sai', () => {
  const um = estiloNaCena(KLING, CURTO, E1, { plano: 1, comImagem: false });
  assertEquals(um.fora, ['Ritmo: esta cena tem um plano só.']);
  assertEquals(estiloNaCena(KLING, CURTO, E1, { plano: 1, comImagem: false, planosDaCena: 1 }), um);
  const tres = estiloNaCena(KLING, CURTO, E1, { plano: 1, comImagem: false, planosDaCena: 3 });
  assertEquals(tres, {
    texto: 'Medium shot. Camera tracks alongside the subject. Soft natural light. Quick hard cuts between shots.',
    fora: [],
  });
  // com imagem, o ritmo também entra (o quadro não define os cortes)
  assertStringIncludes(
    estiloNaCena(KLING, CURTO, E1, { plano: 1, comImagem: true, planosDaCena: 3 }).texto,
    'Quick hard cuts between shots.',
  );
  // sem espaço para o ritmo: fora, com o motivo
  const faixa = KLING.faixa_ideal.cena_sem_imagem!;
  const teto = tetoDoTextoNoEnvio(KLING, faixa, { comImagem: false });
  const apertado = estiloNaCena(KLING, textoDe(teto - 60), E1, { plano: 1, comImagem: false, planosDaCena: 3 });
  assertStringIncludes(apertado.fora.join(' | '), 'Ritmo: passaria do tamanho ideal para este modelo.');
  // transição suave com vários planos: o adaptador corta seco, então não vai
  const suave = estiloDe({ ...E1, ritmo: 'transicoes_suaves' });
  const r = estiloNaCena(KLING, CURTO, suave, { plano: 1, comImagem: false, planosDaCena: 3 });
  assertFalse(r.texto.includes('transition'), r.texto);
  assertEquals(r.fora, ['Ritmo: este modelo corta seco entre os planos.']);
  // tomada única numa cena de vários planos: não vai, com o motivo
  assertEquals(estiloNaCena(KLING, CURTO, E2, { plano: 0, comImagem: false, planosDaCena: 2 }).fora, [
    'Ritmo: a referência não tem corte, e esta cena tem mais de um plano.',
  ]);
  anota(apertado);
});

// ── perto e acima do teto (regras 2 e 4) ─────────────────────────────────────

Deno.test('Runway Gen-4.5 com imagem (50 a 200): perto do teto o estilo vira só a câmera ou nada, e fora explica', () => {
  const ficha = FICHA_RUNWAY_GEN_45;
  const faixa = ficha.faixa_ideal.cena_com_imagem!;
  assertEquals([faixa.min, faixa.max], [50, 200]);
  const teto = tetoDoTextoNoEnvio(ficha, faixa, { comImagem: true });
  assert(teto > 60, String(teto));
  const quadro = ['Luz: o quadro inicial já define.', 'Enquadramento: o quadro inicial já define.'];
  // texto curto: a câmera cabe na sobra
  assertEquals(estiloNaCena(ficha, CURTO, E1, { plano: 0, comImagem: true }), {
    texto: 'Handheld camera.',
    fora: [...quadro, 'Ritmo: esta cena tem um plano só.'],
  });
  // perto do teto (e acima dele): a câmera não cabe na sobra e entra como o mínimo
  for (const n of [teto - 5, teto, teto + 40]) {
    const texto = textoDe(n);
    const r = estiloNaCena(ficha, texto, E1, { plano: 3, comImagem: true });
    assertEquals(r, { texto: 'Camera rises slowly.', fora: [...quadro, 'Ritmo: esta cena tem um plano só.'] }, String(n));
    // passa da faixa, mas cabe no máximo do modelo, sem corte nem aviso novo
    for (const c of cenasDe()) {
      const junto = envio(ficha, textoComEstilo(texto, r.texto), true, undefined, c);
      assert(junto.prompt.length <= ficha.max_chars);
      assertEquals(junto.avisos, envio(ficha, texto, true, undefined, c).avisos);
    }
  }
  // no limite do modelo: nem a câmera cabe, nada entra
  const cheio = textoDe(ficha.max_chars - acrescimoDoEnvio(ficha, { comImagem: true }) - 5);
  const r = estiloNaCena(ficha, cheio, E1, { plano: 0, comImagem: true });
  assertEquals(r, {
    texto: '',
    fora: ['Câmera: não cabe no limite deste modelo.', ...quadro, 'Ritmo: esta cena tem um plano só.'],
  });
  anota(r);
});

Deno.test('acima do teto, sem imagem: só a câmera mínima; luz e enquadramento não cabem no ideal', () => {
  const faixa = KLING.faixa_ideal.cena_sem_imagem!;
  const teto = tetoDoTextoNoEnvio(KLING, faixa, { comImagem: false });
  const r = estiloNaCena(KLING, textoDe(teto + 50), E3, { plano: 0, comImagem: false });
  assertEquals(r, {
    texto: 'Slow push in.',
    fora: ['Luz: passaria do tamanho ideal para este modelo.', 'Enquadramento: passaria do tamanho ideal para este modelo.'],
  });
  // a pessoa já escreveu a câmera: acima do teto, nada entra
  const escreveu = estiloNaCena(KLING, `${textoDe(teto + 50)} e a câmera sobe`, E3, { plano: 0, comImagem: false });
  assertEquals(escreveu.texto, '');
  assertEquals(escreveu.fora[0], 'Câmera: você já escreveu a câmera no texto.');
  // sem câmera no plano, acima do teto não entra nada
  const semCamera = estiloDe({ versao: 1, duracao_s: 4, ritmo: null, planos: [{ inicio_s: 0, fim_s: 4, enquadramento: 'detalhe', camera: null, luz: 'dura' }] });
  assertEquals(estiloNaCena(KLING, textoDe(teto + 50), semCamera, { plano: 0, comImagem: false }).texto, '');
  // no máximo do modelo: nem a câmera
  const cheio = textoDe(KLING.max_chars - acrescimoDoEnvio(KLING, { comImagem: false }));
  assertEquals(estiloNaCena(KLING, cheio, E3, { plano: 0, comImagem: false }).texto, '');
  anota(r);
  anota(escreveu);
});

Deno.test('prioridade: a câmera primeiro, depois a luz; o que não cabe sai e o seguinte ainda pode entrar', () => {
  const faixa = KLING.faixa_ideal.cena_sem_imagem!;
  const opts = { comImagem: false, calado: false, comPessoa: false };
  const teto = tetoDoTextoNoEnvio(KLING, faixa, opts);
  // sobra = câmera (16) + espaço + 18: a luz (19 + 1) não cabe, o enquadramento (17 + 1) cabe
  const sobra = 'Handheld camera.'.length + 1 + 18;
  const texto = textoDe(teto - 1 - sobra);
  const r = estiloNaCena(KLING, texto, E1, { plano: 0, ...opts });
  assertEquals(r, {
    texto: 'Close-up framing. Handheld camera.',
    fora: ['Luz: passaria do tamanho ideal para este modelo.', 'Ritmo: esta cena tem um plano só.'],
  });
  // sobrou 1 caractere da sobra: o prompt final fica 1 abaixo do máximo da faixa
  const junto = envio(KLING, textoComEstilo(texto, r.texto), false, undefined, opts);
  assertEquals(junto.prompt.length, faixa.max - 1);
});

Deno.test('sem faixa (HappyHorse só texto, genérica): o teto é o máximo do modelo menos o acréscimo', () => {
  const happy = fichaDe('alibaba/happyhorse-1.1');
  for (const ficha of [happy, FICHA_GENERICA]) {
    assertEquals(faixaDe(ficha, false), null);
    const teto = ficha.max_chars - acrescimoDoEnvio(ficha, { comImagem: false });
    // no limite: a câmera não cabe; com folga, o plano inteiro
    const r = estiloNaCena(ficha, textoDe(teto), E1, { plano: 0, comImagem: false });
    assertEquals(r.texto, '', ficha.nome);
    assertEquals(r.fora, [
      'Câmera: não cabe no limite deste modelo.',
      'Luz: não cabe no limite deste modelo.',
      'Enquadramento: não cabe no limite deste modelo.',
      'Ritmo: esta cena tem um plano só.',
    ]);
    const folga = estiloNaCena(ficha, textoDe(teto - 200), E1, { plano: 0, comImagem: false });
    assertEquals(folga.texto, 'Close-up framing. Handheld camera. Natural side light.', ficha.nome);
    anota(r);
  }
});

// ── a ficha que não aceita a frase ───────────────────────────────────────────

Deno.test('frase com palavra que a ficha evita: o campo sai com "não aceita"; o Luma aceita todas as frases', () => {
  const evita: FichaDeVideo = { ...KLING, evitar_palavras: [...KLING.evitar_palavras, 'orbit', 'shot'] };
  const r = estiloNaCena(evita, CURTO, E2, { plano: 0, comImagem: false });
  assertEquals(r, {
    texto: '',
    fora: ['Câmera: este modelo não aceita essa instrução.', 'Enquadramento: este modelo não aceita essa instrução.'],
  });
  anota(r);
  for (const estilo of ESTILOS) {
    for (let plano = 0; plano < estilo.planos.length; plano++) {
      for (const comImagem of [false, true]) {
        const luma = estiloNaCena(FICHA_LUMA_RAY_32, CURTO, estilo, { plano, comImagem, planosDaCena: 2 });
        assertFalse(luma.fora.some((m) => m.includes('não aceita')), `${plano} ${comImagem}`);
        assertFalse(NEGA.test(luma.texto));
      }
    }
  }
});

// ── plano fora do intervalo e motivos ────────────────────────────────────────

Deno.test('plano fora do intervalo vale como o último plano, sem lançar', () => {
  const ultimo = estiloNaCena(KLING, CURTO, E1, { plano: 3, comImagem: false });
  for (const plano of [4, 99, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assertEquals(estiloNaCena(KLING, CURTO, E1, { plano, comImagem: false }), ultimo, String(plano));
  }
  assertEquals(estiloNaCena(KLING, CURTO, E1, { plano: 1.7, comImagem: false }).texto, 'Medium shot. Camera tracks alongside the subject. Soft natural light.');
});

Deno.test('motivos de fora: um por campo, com o nome do campo, sem termo de bastidor nem "sem custo"', () => {
  // garante que os testes acima passaram por todos os tipos de motivo
  const formas = [
    'o quadro inicial já define.', 'no texto.', 'passaria do tamanho ideal para este modelo.',
    'não cabe no limite deste modelo.',
    'esta cena tem um plano só.', 'não aceita essa instrução.', 'mais de um plano.',
  ];
  const todos = [
    ...motivosVistos, MOTIVO_DO_ESTILO.semCorte(), MOTIVO_DO_ESTILO.jaEscreveu('ritmo'), MOTIVO_DO_ESTILO.cortaSeco(),
    MOTIVO_DO_ESTILO.giroComImagem(), MOTIVO_DO_ESTILO.naoCabeNaFaixa('luz', true),
  ];
  for (const forma of formas) assert(todos.some((m) => m.endsWith(forma)), forma);
  const nomes = Object.values(NOME_DO_CAMPO);
  for (const m of todos) {
    assertFalse(TERMO_DE_BASTIDOR.test(m), m);
    assert(nomes.some((n) => m.startsWith(`${n}: `)), m);
    assert(m.length <= 80, m);
  }
});

Deno.test('revisão: expressões comuns de produto não contam como "você já escreveu"', () => {
  for (const texto of [
    'O café cai em câmera lenta na xícara', 'Uma câmera fotográfica antiga sobre a mesa', 'Mesa posta para o café da manhã',
    'Óculos de sol sobre a areia', 'Produto sobre plano de fundo branco', 'Pão sobre a tábua de corte',
  ]) {
    assertFalse(pessoaJaEscreveu(texto, 'camera') || pessoaJaEscreveu(texto, 'luz') ||
      pessoaJaEscreveu(texto, 'enquadramento') || pessoaJaEscreveu(texto, 'ritmo'), texto);
  }
  // o que fala do campo continua contando
  assert(pessoaJaEscreveu('A câmera se aproxima em câmera lenta', 'camera'));
  assert(pessoaJaEscreveu('Plano fixo do produto na bancada', 'camera'));
  assert(pessoaJaEscreveu('Vista de cima da mesa', 'camera'));
  assert(pessoaJaEscreveu('Ambiente luminoso de manhã cedo', 'luz'));
  assert(pessoaJaEscreveu('Modelo de corpo inteiro', 'enquadramento'));
  // "acompanha" no sentido de servir junto não tira a câmera
  assertFalse(pessoaJaEscreveu('O hambúrguer acompanha batatas fritas', 'camera'));
});

Deno.test('revisão: câmera mínima que não cabe no máximo sai na hora e a luz ainda tenta a sobra', () => {
  // ficha sem faixa neste começo: o teto é o máximo do modelo menos o acréscimo
  const semFaixa = TODAS.find((f) => !faixaDe(f, false));
  assert(semFaixa, 'precisa de uma ficha sem faixa sem imagem');
  const opts = { comImagem: false, calado: false, comPessoa: false };
  const teto = semFaixa.max_chars - acrescimoDoEnvio(semFaixa, opts);
  const giroComLuz = estiloDe({ versao: 1, duracao_s: 4, ritmo: null, planos: [{ inicio_s: 0, fim_s: 4, enquadramento: null, camera: 'gira_em_volta', luz: 'contraluz' }] });
  const texto = textoDe(teto - 11);
  const r = estiloNaCena(semFaixa, texto, giroComLuz, { plano: 0, ...opts });
  assertEquals(r, { texto: 'Backlit.', fora: ['Câmera: não cabe no limite deste modelo.'] });
  const junto = envio(semFaixa, textoComEstilo(texto, r.texto), false, undefined, opts);
  assert(junto.prompt.length <= semFaixa.max_chars, String(junto.prompt.length));
});

Deno.test('revisão: valor fora da lista não vira código no prompt; vírgula ou dois-pontos no fim viram ponto', () => {
  const estranho = { versao: 1, duracao_s: 4, ritmo: 'constructor', planos: [{ inicio_s: 0, fim_s: 4, enquadramento: 'valueOf', camera: 'toString', luz: null }] } as unknown as EstiloDaReferencia;
  const r = estiloNaCena(KLING, CURTO, estranho, { plano: 0, comImagem: false, planosDaCena: 3 });
  assertEquals(r, { texto: '', fora: [] });
  assertEquals(textoComEstilo('Ela olha e diz:', 'Slow push in.'), 'Ela olha e diz. Slow push in.');
  assertEquals(textoComEstilo('Ele anda pela rua,', 'Slow push in.'), 'Ele anda pela rua. Slow push in.');
  assertEquals(textoComEstilo('Fim.', 'Slow push in.'), 'Fim. Slow push in.');
});

