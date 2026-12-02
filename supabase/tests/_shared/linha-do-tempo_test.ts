// Testes puros da linha do tempo (lote 1, Parte A): modelo da cena, travas, linha e passos.
//   bunx deno test --allow-all supabase/tests/_shared/linha-do-tempo_test.ts
import { assert, assertEquals, assertFalse, assertNotStrictEquals } from 'jsr:@std/assert@1';

import { fichaDe } from '../../functions/_shared/fichas-de-video.ts';
import { resolveDuration, type VideoModelEntry } from '../../functions/_shared/video-catalog.ts';
import {
  caminhoDoFinal, caminhos, casoDaCena, cenaAnterior, type CenaDaLinha, cenaDoPedido, comCena, comMilhar, comoVersao,
  CONTEXTO_DO_CASO, conteudoMudou, custoDaCena, custoGasto, custoTotal, duracaoTotal, proximaTentativa, voltarParaEmUso,
  DURACAO_MIN_SEM_CATALOGO, duracaoMaxDoCatalogo, DURACOES_PADRAO, duracoesPossiveis, EXCECOES_DOS_MODELOS,
  faixaDeDuracoes, type Formato, idsParaJuntar, impedimento,
  LIMITES_DA_LINHA, limiteDaLinha, type LinhaDoTempo, type ModeloDaCena, modeloDaCena, novaLinha, numeroDaCena,
  passoSeguinte, type PedidoDeCena, prontas, proximoFinal, proximoId, segundosDaFala, TAMANHO_DO_VIDEO, tamanhoDoVideo,
} from '../../functions/_shared/linha-do-tempo.ts';

// ── apoio ────────────────────────────────────────────────────────────────────

/** Linha do catálogo no tipo real do motor: se `VideoModelEntry` mudar e deixar de casar, o teste nem compila. */
function entrada(parcial: Partial<VideoModelEntry> & Pick<VideoModelEntry, 'model_id'>): VideoModelEntry {
  return {
    id: 'linha',
    capability: 'scene_i2v',
    kind: 'official',
    version_hash: null,
    cost: { unit: 'per_second', usd: 0.1 },
    limits: {},
    input_template: {},
    fallback_model_id: null,
    is_primary: false,
    active: true,
    required_inputs: ['prompt'],
    provider: 'replicate',
    label: null,
    ...parcial,
  };
}

// valores do catálogo (supabase/seed-instancia.sql)
const KLING = entrada({
  model_id: 'kwaivgi/kling-v4.0',
  label: 'Kling 4.0',
  cost: { unit: 'per_second', usd: 0.157, by_resolution: { '720p': 0.157, '1080p': 0.235 } },
  limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'], max_refs: 4 },
});
const VEO = entrada({
  model_id: 'google/veo-3.1',
  label: 'Veo 3.1',
  cost: { unit: 'per_second', usd: 0.2 },
  limits: { durations: [4, 6, 8], resolutions: ['720p', '1080p'] },
});
const SEEDANCE = entrada({
  model_id: 'bytedance/seedance-2.0',
  label: null,
  cost: { unit: 'per_second', usd: 0.14 },
  limits: { duration_min: 4, duration_max: 15 },
});
const LUMA = entrada({
  model_id: 'luma/ray-3.2',
  label: 'Luma Ray 3.2',
  cost: { unit: 'per_second', usd: 0.06, by_resolution: { '540p': 0.03, '720p': 0.06, '1080p': 0.24 } },
  limits: { durations: [5], resolutions: ['540p', '720p', '1080p'] },
});
const CINEMA = entrada({
  model_id: 'cinema_studio_4_0',
  provider: 'higgsfield',
  label: 'Cinema Studio 4.0',
  cost: { unit: 'per_run', usd: 0 },
  limits: {},
});

const montar = (e: VideoModelEntry, resolucao = '720p', conectado = true) =>
  modeloDaCena(e, fichaDe(e.model_id, e.limits), { resolucao, conectado });

const palavras = (n: number) => Array.from({ length: n }, () => 'palavra').join(' ');

const MODELO: ModeloDaCena = {
  id: 'fabricante/modelo',
  nome: 'Modelo',
  provedor: 'replicate',
  duracoes: [4, 6, 8],
  usd_por_segundo: 0.1,
  aceita_imagem: true,
  aceita_so_texto: true,
  aceita_pessoas: true,
  conectado: true,
};
const PEDIDO: PedidoDeCena = {
  modelo_id: 'fabricante/modelo',
  pedido: 'O tutor encontra a almofada destruída e o labrador olha para ele, culpado.',
  seg: 6,
  resolucao: '720p',
  inicio: 'texto',
  inicio_path: null,
  imagem_formato: null,
  fala: '',
  legenda: true,
  pessoas: true,
};
const VERTICAL: Formato = '9:16';
const HORIZONTAL: Formato = '16:9';
type Contexto = { formato: Formato; numero: number; fala_s?: number };
const CTX: Contexto = { formato: VERTICAL, numero: 1 };

const imp = (p: Partial<PedidoDeCena> = {}, m: Partial<ModeloDaCena> = {}, ctx: Partial<Contexto> = {}) =>
  impedimento({ ...PEDIDO, ...p }, { ...MODELO, ...m }, { ...CTX, ...ctx });

function cena(parcial: Partial<CenaDaLinha> & Pick<CenaDaLinha, 'id'>): CenaDaLinha {
  return {
    modelo: { id: 'kwaivgi/kling-v4.0', provedor: 'replicate' },
    pedido: 'Cena de teste',
    seg: 5,
    resolucao: '720p',
    inicio: 'texto',
    fala: '',
    legenda: true,
    pessoas: true,
    estado: 'fila',
    pedida_em: '2026-11-16T12:00:00.000Z',
    ...parcial,
  };
}

// ── cópia ────────────────────────────────────────────────────────────────────

Deno.test('a cópia do front é idêntica à do servidor', () => {
  const edge = Deno.readTextFileSync(new URL('../../functions/_shared/linha-do-tempo.ts', import.meta.url));
  const front = Deno.readTextFileSync(new URL('../../../src/lib/linha-do-tempo.ts', import.meta.url));
  assertEquals(front, edge);
});

// ── segundosDaFala ───────────────────────────────────────────────────────────

Deno.test('segundosDaFala: palavras ÷ 2,2 para cima, mínimo 2; 0 sem texto', () => {
  assertEquals(segundosDaFala(''), 0);
  assertEquals(segundosDaFala('   \n '), 0);
  assertEquals(segundosDaFala('Oi'), 2); // 1 palavra → 1, sobe para o mínimo
  assertEquals(segundosDaFala(palavras(4)), 2);
  assertEquals(segundosDaFala(palavras(5)), 3);
  assertEquals(segundosDaFala(palavras(11)), 5); // 11 ÷ 2,2 = 5 exato
  assertEquals(segundosDaFala(palavras(12)), 6);
  assertEquals(segundosDaFala('  Adeus,   almofadas\tdestruídas.  '), 2); // espaços repetidos não contam palavra
  // a fala longa das travas do protótipo: 17 palavras
  assertEquals(
    segundosDaFala('Garanta o seu na nossa loja, com frete para todo o Brasil e troca em trinta dias.'),
    8,
  );
});

// ── duracoesPossiveis ────────────────────────────────────────────────────────

Deno.test('duracoesPossiveis: lista fechada do catálogo (durations), cortada no teto da ficha', () => {
  assertEquals(duracoesPossiveis({ durations: [4, 6, 8] }, 8, false), [4, 6, 8]);
  assertEquals(duracoesPossiveis({ durations: [4, 6, 8] }, 15, false), [4, 6, 8]);
  assertEquals(duracoesPossiveis({ durations: [4, 6, 8] }, 6, false), [4, 6]);
  assertEquals(duracoesPossiveis({ durations: [8, 4, 6, 6] }, 15, false), [4, 6, 8]); // ordena e tira repetida
  assertEquals(duracoesPossiveis({ durations: [5] }, 5, true), [5]);
  // a lista fechada vence a faixa e não usa as padrões
  assertEquals(duracoesPossiveis({ durations: [5, 10], duration_min: 2, duration_max: 30 }, 15, false), [5, 10]);
});

const seguidos = (de: number, ate: number) => Array.from({ length: ate - de + 1 }, (_, i) => de + i);

Deno.test('duracoesPossiveis: faixa duration_min..duration_max = todo segundo inteiro, até o teto da ficha', () => {
  assertEquals(duracoesPossiveis({ duration_min: 3, duration_max: 30 }, 15, false), seguidos(3, 15));
  assertEquals(duracoesPossiveis({ duration_min: 4, duration_max: 12 }, 15, false), seguidos(4, 12));
  assertEquals(duracoesPossiveis({ duration_min: 1, duration_max: 16 }, 15, false), seguidos(1, 15));
  assertEquals(duracoesPossiveis({ duration_min: 3, duration_max: 15 }, 10, false), seguidos(3, 10));
  assertEquals(duracoesPossiveis({ duration_min: 2, duration_max: 15 }, 15, false), seguidos(2, 15));
  // sem duration_max, o max_duration_s; sem duration_min, de 4 s (o mínimo do motor, resolveDuration)
  assertEquals(duracoesPossiveis({ max_duration_s: 8 }, 15, false), seguidos(4, 8));
  assertEquals(duracoesPossiveis({ duration_max: 6 }, 15, false), seguidos(4, 6));
  assertEquals(DURACAO_MIN_SEM_CATALOGO, 4);
  // mínimo e máximo quebrados: o inteiro de dentro (para cima no mínimo, para baixo no máximo)
  assertEquals(duracoesPossiveis({ duration_min: 2.5, duration_max: 7.8 }, 15, false), seguidos(3, 7));
  assertEquals(duracoesPossiveis({ duration_min: 3, duration_max: 30 }, 12.5, false), seguidos(3, 12));
});

Deno.test('duracoesPossiveis: só o mínimo, sem máximo conhecido = as padrões a partir dele, no teto', () => {
  assertEquals(duracoesPossiveis({ duration_min: 4 }, 15, false), [4, 5, 6, 8, 10, 12, 15]);
  assertEquals(duracoesPossiveis({ duration_min: 4 }, 0, false), [4, 5, 6, 8, 10, 12, 15]);
});

Deno.test('duracoesPossiveis: limites vazios = as padrões a partir do mínimo do motor (4 s), no teto', () => {
  const doMotor = DURACOES_PADRAO.filter((s) => s >= DURACAO_MIN_SEM_CATALOGO);
  assertEquals(doMotor, [4, 5, 6, 8, 10, 12, 15]);
  assertEquals(duracoesPossiveis({}, 15, false), doMotor);
  assertEquals(duracoesPossiveis(null, 15, false), doMotor);
  assertEquals(duracoesPossiveis(undefined, 10, false), [4, 5, 6, 8, 10]);
  assertEquals(duracoesPossiveis({}, 5, false), [4, 5]);
  // teto inválido não corta
  assertEquals(duracoesPossiveis({}, 0, false), doMotor);
  assertEquals(duracoesPossiveis({}, Number.NaN, false), doMotor);
});

Deno.test('duracoesPossiveis sem duration_min: a tela não oferece o que o motor sobe para 4 s', () => {
  // o motor prende a duração entre o mínimo e o máximo (resolveDuration: sem mínimo, 4 s)
  for (const limits of [{ duration_max: 10 }, { max_duration_s: 8 }, {}]) {
    const lista = duracoesPossiveis(limits, 15, false);
    assertEquals(lista[0], DURACAO_MIN_SEM_CATALOGO, JSON.stringify(limits));
    assertEquals(resolveDuration(limits, 1), lista[0], JSON.stringify(limits));
    assertEquals(resolveDuration(limits, lista[0]), lista[0], JSON.stringify(limits));
  }
  // com máximo no catálogo, a lista inteira é o que o motor manda
  for (const limits of [{ duration_max: 10 }, { max_duration_s: 8 }]) {
    for (const s of duracoesPossiveis(limits, 15, false)) assertEquals(resolveDuration(limits, s), s);
  }
});

Deno.test('modeloDaCena: o máximo da API vai junto só quando passa do teto do produto', () => {
  assertEquals(duracaoMaxDoCatalogo({ duration_min: 3, duration_max: 30 }), 30);
  assertEquals(duracaoMaxDoCatalogo({ max_duration_s: 12 }), 12);
  assertEquals(duracaoMaxDoCatalogo({ durations: [4, 8, 6] }), 8);
  assertEquals(duracaoMaxDoCatalogo({}), null);
  assertEquals(duracaoMaxDoCatalogo(null), null);
  const m = modeloDaCena(KLING, fichaDe(KLING.model_id, KLING.limits), { resolucao: '720p', conectado: true });
  assertEquals(Math.max(...m.duracoes), 15);
  assertEquals(m.duracao_max_na_api, 30);
  // o catálogo dentro do teto do produto: o campo não vai
  const curto = { ...KLING, limits: { ...KLING.limits, duration_min: 3, duration_max: 10 } };
  const doCurto = modeloDaCena(curto, fichaDe(curto.model_id, curto.limits), { resolucao: '720p', conectado: true });
  assertFalse('duracao_max_na_api' in doCurto);
});

Deno.test('duracoesPossiveis: nunca vazia (a mais próxima do teto que o modelo aceita)', () => {
  assertEquals(duracoesPossiveis({ durations: [10] }, 5, false), [10]); // o modelo não faz menos
  assertEquals(duracoesPossiveis({ duration_min: 7, duration_max: 7 }, 15, false), [7]); // nenhuma padrão é 7
  assertEquals(duracoesPossiveis({ duration_min: 11, duration_max: 11 }, 15, false), [11]);
  // abaixo do mínimo do motor: o mínimo (o motor sobe para ele)
  assertEquals(duracoesPossiveis({}, 2, false), [4]);
});

Deno.test('duracoesPossiveis: o começo da cena não muda a lista no lote 1', () => {
  for (const limits of [{ durations: [4, 6, 8] }, { duration_min: 3, duration_max: 30 }, {}]) {
    assertEquals(duracoesPossiveis(limits, 15, true), duracoesPossiveis(limits, 15, false));
  }
});

Deno.test('duracoesPossiveis com a ficha real: Veo 4/6/8, Kling 4.0 até 15 (ficha), Luma só 5', () => {
  assertEquals(duracoesPossiveis(VEO.limits, fichaDe(VEO.model_id, VEO.limits).cortes.geracao_max_s, false), [4, 6, 8]);
  assertEquals(
    duracoesPossiveis(KLING.limits, fichaDe(KLING.model_id, KLING.limits).cortes.geracao_max_s, false),
    seguidos(3, 15),
  );
  assertEquals(duracoesPossiveis(LUMA.limits, fichaDe(LUMA.model_id, LUMA.limits).cortes.geracao_max_s, true), [5]);
});

// ── modeloDaCena ─────────────────────────────────────────────────────────────

Deno.test('modeloDaCena: Kling 4.0 do catálogo, preço na resolução da cena', () => {
  assertEquals(montar(KLING), {
    id: 'kwaivgi/kling-v4.0',
    nome: 'Kling 4.0',
    provedor: 'replicate',
    duracoes: seguidos(3, 15),
    // a API aceita até 30 s; o produto usa até 15 (a ficha)
    duracao_max_na_api: 30,
    usd_por_segundo: 0.157,
    aceita_imagem: true,
    aceita_so_texto: true,
    aceita_pessoas: true,
    conectado: true,
  });
  assertEquals(montar(KLING, '1080p').usd_por_segundo, 0.235);
  assertEquals(montar(KLING, '4k').usd_por_segundo, 0.157); // resolução sem preço próprio: o padrão
  assertEquals(montar(KLING, '720p', false).conectado, false);
});

Deno.test('modeloDaCena: sem by_resolution, o usd; outro jeito de cobrar ou preço zero = sem estimativa', () => {
  assertEquals(montar(VEO, '1080p').usd_por_segundo, 0.2);
  assertEquals(montar(VEO).duracoes, [4, 6, 8]);
  assertEquals(montar(entrada({ model_id: 'a/por-execucao', cost: { unit: 'per_run', usd: 0.5 } })).usd_por_segundo, null);
  assertEquals(montar(entrada({ model_id: 'a/por-imagem', cost: { unit: 'per_image', usd: 0.04 } })).usd_por_segundo, null);
  assertEquals(montar(entrada({ model_id: 'a/zero', cost: { unit: 'per_second', usd: 0 } })).usd_por_segundo, null);
});

Deno.test('modeloDaCena: nome do catálogo, senão da ficha, senão o model_id', () => {
  assertEquals(montar(SEEDANCE).nome, 'Seedance 2.0');
  assertEquals(montar(entrada({ model_id: 'google/veo-3.1-fast', label: 'Veo 3.1 Fast' })).nome, 'Veo 3.1 Fast');
  assertEquals(montar(entrada({ model_id: 'bytedance/seedance-2.0', label: '   ' })).nome, 'Seedance 2.0');
  const semFicha = montar(entrada({ model_id: 'fornecedor/sem-ficha' }));
  assertEquals(semFicha.nome, 'fornecedor/sem-ficha');
  // ficha genérica: teto 15; sem mínimo no catálogo, o do motor (4 s)
  assertEquals(semFicha.duracoes, DURACOES_PADRAO.filter((s) => s >= DURACAO_MIN_SEM_CATALOGO));
});

Deno.test('modeloDaCena: as duas exceções do lote 1 (Seedance sem gente; Higgsfield sem primeiro quadro)', () => {
  const seedance = montar(SEEDANCE);
  assertFalse(seedance.aceita_pessoas);
  assert(seedance.aceita_imagem);
  assert(seedance.aceita_so_texto);

  const cinema = montar(CINEMA, '720p', false);
  assertEquals(cinema.provedor, 'higgsfield');
  assertFalse(cinema.aceita_imagem);
  assert(cinema.aceita_so_texto);
  assert(cinema.aceita_pessoas);
  assertEquals(cinema.usd_por_segundo, null);
  assertFalse(cinema.conectado);

  for (const e of [KLING, VEO, LUMA]) {
    const m = montar(e);
    assert(m.aceita_imagem && m.aceita_so_texto && m.aceita_pessoas, e.model_id);
  }

  assertEquals(Object.keys(EXCECOES_DOS_MODELOS.recusam_pessoas), ['bytedance/seedance-2.0']);
  assertEquals(Object.keys(EXCECOES_DOS_MODELOS.sem_primeiro_quadro), ['higgsfield']);
  for (const motivo of [
    ...Object.values(EXCECOES_DOS_MODELOS.recusam_pessoas),
    ...Object.values(EXCECOES_DOS_MODELOS.sem_primeiro_quadro),
  ]) {
    assert(motivo.trim().length > 10);
  }
});

// ── impedimento (cada ramo, na ordem) ────────────────────────────────────────

Deno.test('impedimento: tudo certo = null', () => {
  assertEquals(imp(), null);
  assertEquals(imp({ fala: palavras(8), seg: 4 }), null); // 8 palavras ≈ 4 s: cabe nos 4 s
  assertEquals(imp({ inicio: 'anterior' }, {}, { numero: 2 }), null);
  assertEquals(imp({ inicio: 'imagem', imagem_formato: VERTICAL, inicio_path: 'x.png' }), null);
  assertEquals(imp({ inicio: 'imagem', imagem_formato: null }), null); // formato desconhecido não trava
  assertEquals(imp({ fala: '', seg: 4 }, {}, { fala_s: 20 }), null); // sem fala, a medida não conta
});

Deno.test('impedimento 0: modelo indisponível na linha do tempo vem antes de tudo, sem conserto', () => {
  const motivo = 'Ainda não disponível na linha do tempo.';
  assertEquals(imp({}, { indisponivel: motivo }), { codigo: 'indisponivel', motivo });
  // nem a conexão nem o pedido contam antes dele
  assertEquals(imp({ pedido: '' }, { indisponivel: motivo, conectado: false, provedor: 'higgsfield' }), {
    codigo: 'indisponivel',
    motivo,
  });
  // texto vazio não trava
  assertEquals(imp({}, { indisponivel: '' }), null);
});

Deno.test('modeloDaCena: indisponivel só vai quando o servidor manda', () => {
  assertFalse('indisponivel' in montar(KLING));
  const cinema = modeloDaCena(
    { model_id: 'cinema_studio_4_0', label: 'Cinema Studio 4.0', provider: 'higgsfield', cost: { unit: 'per_second', usd: 0 }, limits: { duration_min: 4, duration_max: 15 } },
    fichaDe('cinema_studio_4_0'),
    { resolucao: '720p', conectado: true, indisponivel: 'Ainda não disponível na linha do tempo.' },
  );
  assertEquals(cinema.indisponivel, 'Ainda não disponível na linha do tempo.');
  assertEquals(cinema.conectado, true);
  assertEquals(cinema.usd_por_segundo, null);
});

Deno.test('impedimento 1: provedor não conectado (antes de tudo), sem conserto', () => {
  assertEquals(imp({}, { conectado: false }), { codigo: 'sem_conexao', motivo: 'Precisa da sua conta do Replicate.' });
  assertEquals(imp({ pedido: '' }, { conectado: false, provedor: 'higgsfield' }), {
    codigo: 'sem_conexao',
    motivo: 'Precisa da sua conta do Higgsfield.',
  });
});

Deno.test('impedimento 2: pedido com menos de 3 letras', () => {
  for (const pedido of ['', '   ', 'ab', ' 1 2 3 a ', '!!! ...']) {
    assertEquals(imp({ pedido }), { codigo: 'pedido_vazio', motivo: 'Descreva o que acontece nesta cena.' }, pedido);
  }
  assertEquals(imp({ pedido: 'Céu' }), null);
  // vem antes do começo
  assertEquals(imp({ pedido: 'a', inicio: 'imagem' }, { aceita_imagem: false })?.codigo, 'pedido_vazio');
});

Deno.test('modeloDaCena: limite_do_pedido só vai quando o servidor manda, por começo', () => {
  assertFalse('limite_do_pedido' in montar(KLING));
  const limite = { texto: 2300, imagem: 2200 };
  const m = modeloDaCena(KLING, fichaDe(KLING.model_id, KLING.limits), { resolucao: '720p', conectado: true, limite_do_pedido: limite });
  assertEquals(m.limite_do_pedido, { texto: 2300, imagem: 2200 });
  // cópia: mexer no objeto de quem chamou não muda o modelo
  limite.texto = 1;
  assertEquals(m.limite_do_pedido?.texto, 2300);
});

Deno.test('modeloDaCena: faixa_ideal só com uma das duas; copia só os campos de tela (nunca a fonte)', () => {
  const ficha = fichaDe(KLING.model_id, KLING.limits);
  const base = { resolucao: '720p', conectado: true };
  assertFalse('faixa_ideal' in montar(KLING));
  assertFalse('faixa_ideal' in modeloDaCena(KLING, ficha, { ...base, faixa_ideal: { texto: null, imagem: null } }));
  // um objeto maior (com a fonte da ficha, em cima e em cada caso) não leva a fonte junto
  const caso = { min: 10, max: 300, fonte: 'exemplos', fonte_texto: 'registro interno' };
  const daFicha = {
    certeza: 'baixa' as const, fonte: 'exemplos', fonte_texto: 'registro interno', aviso_acima: 'Passou.',
    sem_pessoa: caso, pessoa: { ...caso, max: 280 }, calado: null,
  };
  const m = modeloDaCena(KLING, ficha, { ...base, faixa_ideal: { texto: daFicha, imagem: null } });
  assertEquals(m.faixa_ideal, {
    texto: {
      certeza: 'baixa', aviso_acima: 'Passou.',
      sem_pessoa: { min: 10, max: 300 }, pessoa: { min: 10, max: 280 }, calado: null,
    },
    imagem: null,
  });
  assertFalse(JSON.stringify(m).includes('fonte'));
  // cópia: mexer no objeto de quem chamou não muda o modelo
  caso.max = 1;
  assertEquals(m.faixa_ideal?.texto?.sem_pessoa?.max, 300);
});

Deno.test('casoDaCena: sem gente, gente sem fala e gente calada sob a fala; o contexto de cada um no adaptador', () => {
  assertEquals(casoDaCena({ pessoas: false, temFala: false }), 'sem_pessoa');
  // sem gente, a fala é narração por cima: ninguém fica de boca fechada
  assertEquals(casoDaCena({ pessoas: false, temFala: true }), 'sem_pessoa');
  assertEquals(casoDaCena({ pessoas: true, temFala: false }), 'pessoa');
  assertEquals(casoDaCena({ pessoas: true, temFala: true }), 'calado');
  assertEquals(CONTEXTO_DO_CASO, {
    sem_pessoa: { calado: false, comPessoa: false },
    pessoa: { calado: false, comPessoa: true },
    calado: { calado: true, comPessoa: true },
  });
});

Deno.test('impedimento 2b: pedido maior que o limite do modelo para o começo escolhido', () => {
  const limite = { texto: 1200, imagem: 1100 };
  const de = (n: number) => 'a'.repeat(n);
  // no limite passa; um a mais, não (só do texto: o limite do texto)
  assertEquals(imp({ pedido: de(1200), inicio: 'texto' }, { limite_do_pedido: limite }), null);
  // conta como o contador da tela: espaço nas pontas não conta
  assertEquals(imp({ pedido: `  ${de(1200)}\n `, inicio: 'texto' }, { limite_do_pedido: limite }), null);
  assertEquals(imp({ pedido: de(1201), inicio: 'texto' }, { limite_do_pedido: limite }), {
    codigo: 'pedido_longo',
    motivo: 'O pedido tem 1.201 caracteres e o Modelo aceita até 1.200 nesta cena.',
  });
  // de um quadro ou do fim da anterior: o limite da imagem
  assertEquals(imp({ pedido: de(1100), inicio: 'imagem', inicio_path: 'x.png' }, { limite_do_pedido: limite }), null);
  assertEquals(imp({ pedido: de(1101), inicio: 'imagem', inicio_path: 'x.png' }, { limite_do_pedido: limite })?.motivo,
    'O pedido tem 1.101 caracteres e o Modelo aceita até 1.100 nesta cena.');
  assertEquals(imp({ pedido: de(1101), inicio: 'anterior' }, { limite_do_pedido: limite }, { numero: 2 })?.codigo, 'pedido_longo');
  // sem conserto automático: a tela oferece os dela
  assertFalse('conserto' in (imp({ pedido: de(5000) }, { limite_do_pedido: limite }) ?? {}));
  // sem limite (servidor antigo): não confere
  assertEquals(imp({ pedido: de(5000) }), null);
  // depois de "pedido vazio" (só espaço não tem letra) e antes do começo que o modelo não aceita
  assertEquals(imp({ pedido: ' '.repeat(5000) }, { limite_do_pedido: limite })?.codigo, 'pedido_vazio');
  assertEquals(imp({ pedido: de(5000), inicio: 'imagem' }, { limite_do_pedido: limite, aceita_imagem: false })?.codigo, 'pedido_longo');
  assertEquals(imp({ pedido: de(5000) }, { limite_do_pedido: limite, conectado: false })?.codigo, 'sem_conexao');
});

Deno.test('comMilhar: ponto no milhar', () => {
  assertEquals(['0', '200', '999', '1.000', '6.000', '12.345', '1.234.567'],
    [0, 200, 999, 1000, 6000, 12345, 1234567].map(comMilhar));
});

Deno.test('impedimento 3: começo que o modelo não aceita', () => {
  const conserto = { rotulo: 'Usar só do texto', muda: { inicio: 'texto' as const } };
  assertEquals(imp({ inicio: 'imagem' }, { aceita_imagem: false }), {
    codigo: 'nao_comeca_de_quadro',
    motivo: 'Não começa de um quadro: faz a cena só do texto.',
    conserto,
  });
  assertEquals(imp({ inicio: 'anterior' }, { aceita_imagem: false }, { numero: 3 })?.conserto, conserto);
  // vem antes de "anterior na cena 1"
  assertEquals(imp({ inicio: 'anterior' }, { aceita_imagem: false }, { numero: 1 })?.codigo, 'nao_comeca_de_quadro');

  // só do texto num modelo que precisa de quadro: na cena 1, começar de uma imagem; depois, da anterior
  assertEquals(imp({ inicio: 'texto' }, { aceita_so_texto: false }, { numero: 1 }), {
    codigo: 'precisa_de_quadro',
    motivo: 'Precisa de um quadro para começar.',
    conserto: { rotulo: 'Começar de uma imagem', muda: { inicio: 'imagem' } },
  });
  assertEquals(imp({ inicio: 'texto' }, { aceita_so_texto: false }, { numero: 3 }), {
    codigo: 'precisa_de_quadro',
    motivo: 'Precisa de um quadro para começar.',
    conserto: { rotulo: 'Começar do fim da cena 2', muda: { inicio: 'anterior' } },
  });
  // vem antes da gente
  assertEquals(imp({ inicio: 'imagem' }, { aceita_imagem: false, aceita_pessoas: false })?.codigo, 'nao_comeca_de_quadro');
});

Deno.test('impedimento 4: começar da anterior na cena 1', () => {
  assertEquals(imp({ inicio: 'anterior' }, {}, { numero: 1 }), {
    codigo: 'sem_cena_anterior',
    motivo: 'A primeira cena não tem cena anterior para continuar.',
    conserto: { rotulo: 'Usar só do texto', muda: { inicio: 'texto' } },
  });
  assertEquals(imp({ inicio: 'anterior' }, {}, { numero: 0 })?.codigo, 'sem_cena_anterior');
  assertEquals(imp({ inicio: 'anterior' }, {}, { numero: 2 }), null);
  // vem antes da gente e da fala
  assertEquals(
    imp({ inicio: 'anterior', fala: palavras(40) }, { aceita_pessoas: false }, { numero: 1 })?.codigo,
    'sem_cena_anterior',
  );
});

Deno.test('impedimento 5: imagem em formato diferente do vídeo', () => {
  assertEquals(imp({ inicio: 'imagem', imagem_formato: HORIZONTAL }, {}, { formato: VERTICAL }), {
    codigo: 'imagem_no_formato_errado',
    motivo: 'A imagem enviada é horizontal e este vídeo é vertical. A cena sairia no formato errado.',
    conserto: { rotulo: 'Usar só do texto', muda: { inicio: 'texto' } },
  });
  assertEquals(
    imp({ inicio: 'imagem', imagem_formato: VERTICAL }, {}, { formato: HORIZONTAL })?.motivo,
    'A imagem enviada é vertical e este vídeo é horizontal. A cena sairia no formato errado.',
  );
  assertEquals(imp({ inicio: 'imagem', imagem_formato: HORIZONTAL }, {}, { formato: HORIZONTAL }), null);
  // só vale para imagem enviada: o fim da anterior já está no formato do vídeo
  assertEquals(imp({ inicio: 'anterior', imagem_formato: HORIZONTAL }, {}, { numero: 2 }), null);
  // vem antes da gente
  assertEquals(
    imp({ inicio: 'imagem', imagem_formato: HORIZONTAL }, { aceita_pessoas: false })?.codigo,
    'imagem_no_formato_errado',
  );
});

Deno.test('impedimento 6: gente em modelo que recusa, sem conserto', () => {
  assertEquals(imp({ pessoas: true }, { aceita_pessoas: false }), {
    codigo: 'recusa_pessoas',
    motivo: 'Recusa cena com rosto de pessoa. Serve para cena só de produto ou cenário.',
  });
  assertEquals(imp({ pessoas: false }, { aceita_pessoas: false }), null);
  // com o modelo montado do catálogo
  assertEquals(impedimento({ ...PEDIDO, seg: 6 }, montar(SEEDANCE), CTX)?.codigo, 'recusa_pessoas');
  // vem antes da fala longa
  assertEquals(imp({ pessoas: true, fala: palavras(40) }, { aceita_pessoas: false })?.codigo, 'recusa_pessoas');
});

Deno.test('impedimento 7: fala maior que a maior duração do modelo, sem conserto', () => {
  const longa = 'Garanta o seu na nossa loja, com frete para todo o Brasil e troca em trinta dias.';
  assertEquals(imp({ fala: longa, seg: 5 }, { duracoes: [5] }), {
    codigo: 'fala_maior_que_o_modelo',
    motivo: 'A fala tem cerca de 8 s e ele faz no máximo 5 s por cena.',
  });
  // vem antes da duração que o modelo não faz
  assertEquals(imp({ fala: longa, seg: 7 }, { duracoes: [5] })?.codigo, 'fala_maior_que_o_modelo');
  // a fala medida manda sobre a estimativa (uma casa, com vírgula)
  assertEquals(
    imp({ fala: 'Curta.', seg: 8 }, {}, { fala_s: 9.34 })?.motivo,
    'A fala tem cerca de 9,3 s e ele faz no máximo 8 s por cena.',
  );
  // com o Luma do catálogo
  assertEquals(impedimento({ ...PEDIDO, fala: longa, seg: 5 }, montar(LUMA), CTX)?.codigo, 'fala_maior_que_o_modelo');
});

Deno.test('impedimento 8: duração que o modelo não faz, com a mais próxima que cabe a fala', () => {
  assertEquals(imp({ seg: 5 }), {
    codigo: 'duracao_nao_aceita',
    motivo: 'Não faz 5 s: 4, 6 ou 8 s.',
    conserto: { rotulo: 'Usar com 6 s', muda: { seg: 6 } },
  });
  assertEquals(imp({ seg: 10 })?.conserto, { rotulo: 'Usar com 8 s', muda: { seg: 8 } }); // acima de todas: a maior
  assertEquals(imp({ seg: 3 })?.conserto, { rotulo: 'Usar com 4 s', muda: { seg: 4 } });
  // fala de 7 s numa cena de 5 s: a próxima que cabe a fala é 8, não 6 (e vem antes da trava da fala)
  assertEquals(imp({ seg: 5, fala: palavras(14) }), {
    codigo: 'duracao_nao_aceita',
    motivo: 'Não faz 5 s: 4, 6 ou 8 s.',
    conserto: { rotulo: 'Usar com 8 s', muda: { seg: 8 } },
  });
  assertEquals(imp({ seg: 10 }, { duracoes: [5] }), {
    codigo: 'duracao_nao_aceita',
    motivo: 'Não faz 10 s: só 5 s.',
    conserto: { rotulo: 'Usar com 5 s', muda: { seg: 5 } },
  });
  // lista fora de ordem vinda de fora
  assertEquals(imp({ seg: 5 }, { duracoes: [8, 4, 6] })?.motivo, 'Não faz 5 s: 4, 6 ou 8 s.');
});

Deno.test('impedimento 9: fala maior que a cena, com o conserto de aumentar', () => {
  assertEquals(imp({ seg: 4, fala: palavras(11) }), {
    codigo: 'fala_maior_que_a_cena',
    motivo: 'A fala tem cerca de 5 s e a cena tem 4 s.',
    conserto: { rotulo: 'Aumentar a cena para 6 s', muda: { seg: 6 } },
  });
  assertEquals(imp({ seg: 4, fala: 'Curta.' }, {}, { fala_s: 4.2 }), {
    codigo: 'fala_maior_que_a_cena',
    motivo: 'A fala tem cerca de 4,2 s e a cena tem 4 s.',
    conserto: { rotulo: 'Aumentar a cena para 6 s', muda: { seg: 6 } },
  });
  assertEquals(imp({ seg: 6, fala: palavras(11) }), null);
});

Deno.test('faixaDeDuracoes: como a pessoa lê', () => {
  assertEquals(faixaDeDuracoes([5]), 'só 5 s');
  assertEquals(faixaDeDuracoes([5, 10]), '5 ou 10 s');
  assertEquals(faixaDeDuracoes([8, 4, 6]), '4, 6 ou 8 s');
  assertEquals(faixaDeDuracoes([]), '');
});

// ── custo ────────────────────────────────────────────────────────────────────

Deno.test('custoDaCena: preço por segundo × segundos, 4 casas; null sem preço', () => {
  assertEquals(custoDaCena({ usd_por_segundo: 0.157 }, 5), 0.785);
  assertEquals(custoDaCena({ usd_por_segundo: 0.07 }, 5), 0.35); // 0.35000000000000003 sem o arredondamento
  assertEquals(custoDaCena({ usd_por_segundo: 0.0611 }, 3), 0.1833);
  assertEquals(custoDaCena(montar(KLING, '1080p'), 7), 1.645);
  assertEquals(custoDaCena({ usd_por_segundo: null }, 5), null);
  assertEquals(custoDaCena(montar(CINEMA), 8), null);
});

// ── a linha ──────────────────────────────────────────────────────────────────

Deno.test('novaLinha: vazia e nova a cada chamada', () => {
  assertEquals(novaLinha(), { v: 1, ordem: [], cenas: {} });
  const a = novaLinha();
  a.ordem.push('c1');
  assertEquals(novaLinha().ordem, []);
});

Deno.test('proximoId: c + (maior número + 1), contando ordem, cenas e apagadas', () => {
  assertEquals(proximoId(novaLinha()), 'c1');
  const linha: LinhaDoTempo = {
    v: 1,
    ordem: ['c1', 'c3'],
    cenas: { c1: cena({ id: 'c1' }), c3: cena({ id: 'c3' }) },
  };
  assertEquals(proximoId(linha), 'c4');
  assertEquals(proximoId({ ...linha, apagadas: ['c7'] }), 'c8'); // id apagado não volta: os arquivos ficam
  assertEquals(proximoId({ ...linha, ordem: ['c9', 'c1'] }), 'c10'); // número, não texto
  assertEquals(proximoId({ v: 1, ordem: ['x5', 'c2a', 'c'], cenas: {} }), 'c1');
});

Deno.test('cenaDoPedido: na fila, com custo, sem caminhos', () => {
  const kling = montar(KLING);
  const c = cenaDoPedido(
    { ...PEDIDO, modelo_id: kling.id, seg: 5, fala: '  Adeus, almofadas destruídas.  ', inicio_path: undefined },
    kling,
    'c1',
    '2026-11-16T12:00:00.000Z',
  );
  assertEquals(c, {
    id: 'c1',
    modelo: { id: 'kwaivgi/kling-v4.0', provedor: 'replicate' },
    pedido: PEDIDO.pedido,
    seg: 5,
    resolucao: '720p',
    inicio: 'texto',
    inicio_path: null,
    fala: 'Adeus, almofadas destruídas.',
    legenda: true,
    pessoas: true,
    estado: 'fila',
    erro: null,
    pendente: null,
    custo_usd: 0.785,
    pedida_em: '2026-11-16T12:00:00.000Z',
  });
  for (const campo of ['envio', 'narracao', 'clipe', 'pronta', 'ultimo_quadro', 'pronta_em', 'versoes', 'fala_s']) {
    assertFalse(campo in c, campo);
  }
  assertEquals(cenaDoPedido({ ...PEDIDO, inicio: 'imagem', inicio_path: 'a/b.png' }, MODELO, 'c2', 'agora').inicio_path, 'a/b.png');
  assertEquals(cenaDoPedido(PEDIDO, montar(CINEMA), 'c3', 'agora').custo_usd, null);
  assertEquals(cenaDoPedido({ ...PEDIDO, fala: '   ' }, MODELO, 'c4', 'agora').fala, '');
});

Deno.test('comCena: cena nova entra no fim da ordem; a mesma é trocada no lugar; a linha recebida não muda', () => {
  const vazia = novaLinha();
  const c1 = cena({ id: 'c1' });
  const um = comCena(vazia, c1);
  assertEquals(um, { v: 1, ordem: ['c1'], cenas: { c1 } });
  assertEquals(vazia, { v: 1, ordem: [], cenas: {} });

  const c2 = cena({ id: 'c2' });
  const dois = comCena({ ...um, apagadas: ['c9'], final: null }, c2);
  assertEquals(dois.ordem, ['c1', 'c2']);
  assertEquals(dois.apagadas, ['c9']);
  assertEquals(dois.final, null);

  const c1pronta = cena({ id: 'c1', estado: 'pronta' });
  const trocada = comCena(dois, c1pronta);
  assertEquals(trocada.ordem, ['c1', 'c2']);
  assertEquals(trocada.cenas.c1.estado, 'pronta');
  assertEquals(dois.cenas.c1.estado, 'fila');
  assertNotStrictEquals(trocada.ordem, dois.ordem);
});

Deno.test('prontas, duracaoTotal e custoTotal: só cenas prontas, na ordem', () => {
  const linha: LinhaDoTempo = {
    v: 1,
    ordem: ['c2', 'c1', 'c3', 'c5'],
    cenas: {
      c1: cena({ id: 'c1', estado: 'pronta', seg: 5, custo_usd: 0.785 }),
      c2: cena({ id: 'c2', estado: 'pronta', seg: 6, custo_usd: 0.35 }),
      c3: cena({ id: 'c3', estado: 'falhou', seg: 4, custo_usd: 0.4 }),
      c4: cena({ id: 'c4', estado: 'pronta', seg: 8, custo_usd: 1 }), // fora da ordem (apagada)
      c6: cena({ id: 'c6', estado: 'gerando', seg: 8, custo_usd: 1 }),
    },
    apagadas: ['c4'],
  };
  assertEquals(prontas(linha).map((c) => c.id), ['c2', 'c1']); // c5 na ordem sem cena: ignorada
  assertEquals(duracaoTotal(linha), 11);
  assertEquals(custoTotal(linha), 1.135); // 1.1350000000000002 sem o arredondamento

  // cena pronta sem estimativa não soma
  const semPreco = comCena(linha, cena({ id: 'c2', estado: 'pronta', seg: 6, custo_usd: null }));
  assertEquals(custoTotal(semPreco), 0.785);
  assertEquals(duracaoTotal(semPreco), 11);

  assertEquals(prontas(novaLinha()), []);
  assertEquals(duracaoTotal(novaLinha()), 0);
  assertEquals(custoTotal(novaLinha()), 0);
});

Deno.test('caminhos: director/<jobId>/linha/<cenaId>/…', () => {
  const id = '3f9a1c2e-0000-4000-8000-000000000001';
  assertEquals(caminhos(id, 'c2'), {
    narracao: `director/${id}/linha/c2/narracao.mp3`,
    clipe: `director/${id}/linha/c2/clipe.mp4`,
    comFala: `director/${id}/linha/c2/com-fala.mp4`,
    legenda: `director/${id}/linha/c2/legenda.ass`,
    pronta: `director/${id}/linha/c2/pronta.mp4`,
    ultimoQuadro: `director/${id}/linha/c2/fim.png`,
  });
});

// ── passoSeguinte ────────────────────────────────────────────────────────────

Deno.test('passoSeguinte com fala: narrar → gerar → juntar_fala → legendar → concluir', () => {
  const base = { id: 'c1', fala: 'Adeus, almofadas destruídas.' };
  const c = caminhos('job', 'c1');
  assertEquals(passoSeguinte(cena({ ...base, estado: 'fila' })), 'narrar');
  assertEquals(passoSeguinte(cena({ ...base, estado: 'narrando' })), 'narrar'); // TTS ainda sem arquivo
  assertEquals(passoSeguinte(cena({ ...base, estado: 'narrando', narracao: c.narracao })), 'gerar');
  assertEquals(passoSeguinte(cena({ ...base, estado: 'gerando', narracao: c.narracao })), 'gerar');
  assertEquals(
    passoSeguinte(cena({ ...base, estado: 'gerando', narracao: c.narracao, clipe: c.clipe })),
    'juntar_fala',
  );
  // quem decide é o clipe com a fala gravado, não o estado da tela
  assertEquals(
    passoSeguinte(cena({ ...base, estado: 'finalizando', narracao: c.narracao, clipe: c.clipe })),
    'juntar_fala',
  );
  assertEquals(
    passoSeguinte(cena({ ...base, estado: 'gerando', narracao: c.narracao, clipe: c.clipe, com_fala: c.comFala })),
    'legendar',
  );
  assertEquals(
    passoSeguinte(cena({ ...base, estado: 'finalizando', narracao: c.narracao, clipe: c.clipe, com_fala: c.comFala })),
    'legendar',
  );
  assertEquals(
    passoSeguinte(
      cena({ ...base, estado: 'finalizando', narracao: c.narracao, clipe: c.clipe, com_fala: c.comFala, pronta: c.pronta }),
    ),
    'concluir',
  );
  assertEquals(
    passoSeguinte(cena({ ...base, estado: 'pronta', narracao: c.narracao, clipe: c.clipe, pronta: c.pronta })),
    null,
  );
});

Deno.test('passoSeguinte sem fala: gerar → juntar_fala (silêncio) → legendar → concluir (pula só narrar)', () => {
  const c = caminhos('job', 'c1');
  for (const fala of ['', '   ']) {
    const base = { id: 'c1', fala };
    assertEquals(passoSeguinte(cena({ ...base, estado: 'fila' })), 'gerar');
    assertEquals(passoSeguinte(cena({ ...base, estado: 'gerando' })), 'gerar');
    // o som do modelo sai e entra o silêncio: o arquivo da cena sempre tem faixa de áudio
    assertEquals(passoSeguinte(cena({ ...base, estado: 'finalizando', clipe: c.clipe })), 'juntar_fala');
    assertEquals(passoSeguinte(cena({ ...base, estado: 'finalizando', clipe: c.clipe, com_fala: c.comFala })), 'legendar');
    assertEquals(
      passoSeguinte(cena({ ...base, estado: 'finalizando', clipe: c.clipe, com_fala: c.comFala, pronta: c.pronta })),
      'concluir',
    );
    assertEquals(passoSeguinte(cena({ ...base, estado: 'pronta', clipe: c.clipe, pronta: c.pronta })), null);
  }
  // legenda desligada não muda o passo: legendar nivela o volume e tira o último quadro
  assertEquals(
    passoSeguinte(cena({ id: 'c1', legenda: false, estado: 'finalizando', clipe: c.clipe, com_fala: c.comFala })),
    'legendar',
  );
});

Deno.test('passoSeguinte: falhou, cancelada e sugestão não andam', () => {
  const c = caminhos('job', 'c1');
  for (const estado of ['falhou', 'cancelada', 'sugestao'] as const) {
    assertEquals(passoSeguinte(cena({ id: 'c1', estado })), null, estado);
    assertEquals(passoSeguinte(cena({ id: 'c1', estado, fala: 'Oi, tudo bem?', clipe: c.clipe })), null, estado);
  }
});

// ── lote 2: limites, tamanho, anterior e junção ─────────────────────────────

const linhaDe = (...cs: CenaDaLinha[]): LinhaDoTempo => cs.reduce((l, c) => comCena(l, c), novaLinha());

Deno.test('LIMITES_DA_LINHA: 10 cenas e 90 s', () => {
  assertEquals(LIMITES_DA_LINHA, { cenas: 10, segundos: 90 });
});

Deno.test('limiteDaLinha: cenas da linha (menos sugestão); segundos só das prontas e das que andam', () => {
  assertEquals(limiteDaLinha(novaLinha(), 15), null);
  const dez = linhaDe(...Array.from({ length: 10 }, (_, i) => cena({ id: `c${i + 1}`, seg: 3, estado: 'falhou' })));
  assertEquals(limiteDaLinha(dez), 'Este vídeo já tem 10 cenas.');
  const comSugestao = linhaDe(...Array.from({ length: 9 }, (_, i) => cena({ id: `c${i + 1}`, seg: 3 })), cena({ id: 'c10', estado: 'sugestao' }));
  assertEquals(limiteDaLinha(comSugestao, 3), null);
  // 6 × 15 s = 1:30: cheio
  const cheio = linhaDe(...Array.from({ length: 6 }, (_, i) => cena({ id: `c${i + 1}`, seg: 15, estado: i < 3 ? 'pronta' : 'fila' })));
  assertEquals(limiteDaLinha(cheio), 'Este vídeo já tem 1:30.');
  // a que falhou não conta nos segundos
  const comFalha = linhaDe(cena({ id: 'c1', seg: 15, estado: 'falhou' }), cena({ id: 'c2', seg: 80, estado: 'pronta' }));
  assertEquals(limiteDaLinha(comFalha, 10), null);
  assertEquals(limiteDaLinha(comFalha, 11), 'Com esta cena o vídeo passaria de 1:30. Cabem mais 10 s.');
});

Deno.test('tamanhoDoVideo: tabela única por formato e resolução; 2k e 4k ficam em 1080p', () => {
  assertEquals(tamanhoDoVideo('9:16', '720p'), { w: 720, h: 1280 });
  assertEquals(tamanhoDoVideo('9:16', '1080p'), { w: 1080, h: 1920 });
  assertEquals(tamanhoDoVideo('16:9', '720p'), { w: 1280, h: 720 });
  assertEquals(tamanhoDoVideo('16:9', '4k'), TAMANHO_DO_VIDEO['16:9']['1080p']);
  assertEquals(tamanhoDoVideo('9:16', '480p'), TAMANHO_DO_VIDEO['9:16']['720p']);
  assertEquals(tamanhoDoVideo('9:16', undefined), TAMANHO_DO_VIDEO['9:16']['720p']);
});

Deno.test('cenaAnterior e numeroDaCena: pela ordem', () => {
  const l = linhaDe(cena({ id: 'c1', estado: 'pronta' }), cena({ id: 'c3' }), cena({ id: 'c2' }));
  assertEquals(cenaAnterior(l, 'c1'), null);
  assertEquals(cenaAnterior(l, 'c3')?.cena.id, 'c1');
  assertEquals(cenaAnterior(l, 'c3')?.numero, 1);
  assertEquals(cenaAnterior(l, 'c2')?.cena.id, 'c3');
  assertEquals(cenaAnterior(l, 'c9'), null);
  assertEquals([numeroDaCena(l, 'c1'), numeroDaCena(l, 'c2'), numeroDaCena(l, 'c9')], [1, 3, 0]);
});

Deno.test('idsParaJuntar: 2+ prontas fora de dia com o arquivo; junção que falhou espera o "Juntar de novo"', () => {
  const uma = linhaDe(cena({ id: 'c1', estado: 'pronta' }), cena({ id: 'c2', estado: 'gerando' }));
  assertEquals(idsParaJuntar(uma), null); // uma cena só é o próprio arquivo
  const duas = linhaDe(cena({ id: 'c1', estado: 'pronta' }), cena({ id: 'c2', estado: 'falhou' }), cena({ id: 'c3', estado: 'pronta' }));
  assertEquals(idsParaJuntar(duas), ['c1', 'c3']);
  assertEquals(idsParaJuntar({ ...duas, final: { path: 'x', de: ['c1', 'c3'], em: 'e' } }), null);
  assertEquals(idsParaJuntar({ ...duas, final: { path: 'x', de: ['c1'], em: 'e' } }), ['c1', 'c3']);
  const falhou = { ...duas, juncao: { pendente: null, de: ['c1', 'c3'], desde: 'd', n: 2, erro: 'Não deu.' } };
  assertEquals(idsParaJuntar(falhou), null);
  // a lista mudou depois da falha: junta de novo sozinho
  const mudou = comCena(falhou, cena({ id: 'c4', estado: 'pronta' }));
  assertEquals(idsParaJuntar(mudou), ['c1', 'c3', 'c4']);
});

Deno.test('caminhoDoFinal e proximoFinal: o número cresce e não sobrescreve', () => {
  assertEquals(caminhoDoFinal('job', 3), 'director/job/linha/final-3.mp4');
  assertEquals(proximoFinal(novaLinha()), 1);
  const comFinal = { ...novaLinha(), final: { path: caminhoDoFinal('job', 2), de: ['c1', 'c2'], em: 'e' } };
  assertEquals(proximoFinal(comFinal), 3);
  // final de uma cena só (o arquivo da cena) não tem número
  assertEquals(proximoFinal({ ...novaLinha(), final: { path: caminhos('job', 'c1').pronta, de: ['c1'], em: 'e' } }), 1);
  assertEquals(proximoFinal({ ...comFinal, juncao: { pendente: null, de: [], desde: 'd', n: 5, erro: 'x' } }), 6);
});

// ── fatia 3: tentativas, versão em uso, conteúdo que muda ───────────────────

Deno.test('caminhos com tentativa: a 1 é a pasta de sempre; a partir da 2, t<n>', () => {
  assertEquals(caminhos('j', 'c2', 1), caminhos('j', 'c2'));
  assertEquals(caminhos('j', 'c2', undefined).pronta, 'director/j/linha/c2/pronta.mp4');
  assertEquals(caminhos('j', 'c2', 3).pronta, 'director/j/linha/c2/t3/pronta.mp4');
  assertEquals(caminhos('j', 'c2', 2).ultimoQuadro, 'director/j/linha/c2/t2/fim.png');
});

Deno.test('proximaTentativa: uma a mais que a maior já usada', () => {
  assertEquals(proximaTentativa({}), 2);
  assertEquals(proximaTentativa({ tentativa: 2 }), 3);
  assertEquals(proximaTentativa({ tentativa: 2, tentativas: 4 }), 5);
});

Deno.test('voltarParaEmUso: a refeita que não saiu volta a ser a versão em uso, pronta, com o aviso', () => {
  const c = caminhos('j', 'c1');
  const emUso = comoVersao(cena({ id: 'c1', estado: 'pronta', pronta: c.pronta, ultimo_quadro: c.ultimoQuadro, pedido: 'A de agora' }));
  const refazendo = cena({
    id: 'c1', estado: 'gerando', tentativa: 3, tentativas: 3, pedido: 'A nova', em_uso: emUso,
    versoes: [cena({ id: 'c1', estado: 'pronta', pedido: 'A primeira' })],
    pendente: { passo: 'clipe', id: 'p1', desde: 'x' },
  });
  const volta = voltarParaEmUso(refazendo, 'A cena refeita não saiu: x.');
  assertEquals([volta.estado, volta.pedido, volta.pronta, volta.erro], ['pronta', 'A de agora', c.pronta, 'A cena refeita não saiu: x.']);
  assertEquals(volta.em_uso, null);
  assertEquals(volta.pendente, null);
  assertEquals(volta.versoes?.length, 1);
  assertEquals(proximaTentativa(volta), 4); // a pasta da que falhou não é reusada
  // sem versão em uso, nada muda
  const comum = cena({ id: 'c1', estado: 'gerando' });
  assertEquals(voltarParaEmUso(comum, 'x'), comum);
  assertFalse('versoes' in comoVersao(refazendo) || 'em_uso' in comoVersao(refazendo));
});

Deno.test('conteudoMudou: o arquivo do vídeo e a junção rodando deixam de estar em dia', () => {
  const l = {
    ...comCena(comCena(novaLinha(), cena({ id: 'c1', estado: 'pronta' })), cena({ id: 'c2', estado: 'pronta' })),
    final: { path: caminhoDoFinal('j', 1), de: ['c1', 'c2'], em: 'e' },
  };
  assertEquals(idsParaJuntar(l), null);
  const mudou = conteudoMudou(l);
  assertEquals(mudou.final?.path, caminhoDoFinal('j', 1)); // o arquivo velho segue tocando até o novo
  assertEquals(idsParaJuntar(mudou), ['c1', 'c2']);
  const juntando = conteudoMudou({ ...l, juncao: { pendente: { id: 'j1', desde: 'd' }, de: ['c1', 'c2'], desde: 'd', n: 2 } });
  assertEquals(juntando.juncao?.de, []);
  assertEquals(conteudoMudou(novaLinha()), novaLinha());
});

Deno.test('passoSeguinte da cena original: adotar até ter o arquivo; depois concluir; nunca gera', () => {
  const original = cena({ id: 'c1', tipo: 'original', bloqueada: true, estado: 'finalizando', fala: '' });
  assertEquals(passoSeguinte(original), 'adotar');
  assertEquals(passoSeguinte({ ...original, pronta: caminhos('j', 'c1').pronta }), 'concluir');
  assertEquals(passoSeguinte({ ...original, estado: 'pronta', pronta: 'x' }), null);
  assertEquals(passoSeguinte({ ...original, estado: 'falhou' }), null);
});

Deno.test('custoGasto: prontas, versões, em uso, tentativas que chegaram ao modelo e apagadas; reaproveitado conta uma vez', () => {
  const envio = { prompt: 'p', negativo: null, parametros: {}, avisos: [] };
  const c = (id: string) => caminhos('j', id);
  const v1 = cena({ id: 'c1', estado: 'pronta', custo_usd: 0.5, envio, clipe: c('c1').clipe });
  const falhou = cena({ id: 'c1', estado: 'falhou', custo_usd: 0.4, envio, clipe: caminhos('j', 'c1', 2).clipe, tentativa: 2 });
  const semEnvio = cena({ id: 'c1', estado: 'falhou', custo_usd: 9, tentativa: 3 }); // falhou antes de ir ao modelo
  const atual = cena({ id: 'c1', estado: 'pronta', custo_usd: 0.3, envio, clipe: caminhos('j', 'c1', 4).clipe, tentativa: 4, versoes: [v1, falhou, semEnvio] });
  const refazendo = cena({
    id: 'c2', estado: 'gerando', custo_usd: 0.2, envio, tentativa: 2,
    em_uso: cena({ id: 'c2', estado: 'pronta', custo_usd: 0.25, envio, clipe: c('c2').clipe }),
  });
  // c3 falhou no acabamento e foi refeita reaproveitando o mesmo clipe: conta uma vez
  const c3velha = cena({ id: 'c3', estado: 'falhou', custo_usd: 0.6, envio, clipe: c('c3').clipe });
  const c3 = cena({ id: 'c3', estado: 'finalizando', custo_usd: 0.6, envio, clipe: c('c3').clipe, tentativa: 2, versoes: [c3velha] });
  const apagada = cena({ id: 'c4', estado: 'pronta', custo_usd: 0.1, envio, clipe: c('c4').clipe });
  const original = cena({ id: 'c5', tipo: 'original', estado: 'pronta', custo_usd: 0, pronta: 'x' });
  const linha = { ...[atual, refazendo, c3, original].reduce((l, x) => comCena(l, x), novaLinha()), cenas: {} as Record<string, CenaDaLinha> };
  for (const x of [atual, refazendo, c3, apagada, original]) linha.cenas[x.id] = x;
  linha.apagadas = ['c4'];
  // 0,3 + 0,5 + 0,4 + 0,2 + 0,25 + 0,6 + 0,1
  assertEquals(custoGasto(linha), 2.35);
  assertEquals(custoTotal(linha), 0.3); // custoTotal não muda: só as prontas da ordem
});
