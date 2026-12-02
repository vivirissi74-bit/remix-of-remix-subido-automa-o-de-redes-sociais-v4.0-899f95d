import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
  ARTE_NA_CADEIA_MAX,
  comVagaSolta,
  donoDaVaga,
  entradaDoResultado,
  pegarVaga,
  slidesEmCurso,
  SLIDES_AO_MESMO_TEMPO,
  VAGA_VENCIDA_MS,
} from '../../functions/_shared/slide-inteiro-job.ts';
import {
  AVULSO_VALIDO_MS,
  avulsoEmCurso,
  avulsosValidos,
  chaveDaParada,
  comBatida,
  comExecucaoNova,
  comFim,
  comParada,
  comSlideFeito,
  decidirPasso,
  FRASE_DA_PARADA,
  FRASES_ANTIGAS_DA_PARADA,
  FRASES_DA_PARADA,
  INTEIRO_PARADO_MS,
  inteiroParado,
  inteiroRodando,
  jobNovo,
  lerInteiroJob,
  restantesDoInteiro,
  retomadaDoInteiro,
  type InteiroJob,
} from '../../functions/_shared/slide-inteiro-job.ts';

const AGORA = new Date('2026-11-16T12:00:00.000Z');
const T = AGORA.getTime();
const EXEC = '11111111-1111-4111-8111-111111111111';
const OUTRA = '22222222-2222-4222-8222-222222222222';
const POR = '33333333-3333-4333-8333-333333333333';

function job(extra: Partial<InteiroJob> = {}): InteiroJob {
  return {
    ...jobNovo([0, 1, 2, 3], {
      execucao: EXEC, por: POR, agora: AGORA, provider: 'lovable-gateway', model: 'google/gemini-3-pro-image-preview', statusDaPeca: 'draft',
    }),
    ...extra,
  };
}

Deno.test('lerInteiroJob: lixo e campo essencial faltando viram null; índices repetidos ou inválidos saem', () => {
  assertEquals(lerInteiroJob(null), null);
  assertEquals(lerInteiroJob('x'), null);
  assertEquals(lerInteiroJob([]), null);
  assertEquals(lerInteiroJob({ ...job(), status: 'rodando' }), null);
  assertEquals(lerInteiroJob({ ...job(), execucao: '' }), null);
  assertEquals(lerInteiroJob({ ...job(), batida_em: undefined }), null);
  const lido = lerInteiroJob({ ...job(), alvos: [0, 0, 1, -1, 2.5, '3', 3], tentativa: 7, parada: 'outra', falhas_seguidas: 0 });
  assertEquals(lido?.alvos, [0, 1, 3]);
  assertEquals(lido?.tentativa, undefined);
  assertEquals(lido?.parada, undefined);
  assertEquals(lido?.falhas_seguidas, undefined);
});

Deno.test('jobNovo: começa andando, sem feitos, com o modelo e o estado da peça', () => {
  const j = job();
  assertEquals(j.status, 'running');
  assertEquals(j.feitos, []);
  assertEquals(j.reserva, []);
  assertEquals(j.batida_em, AGORA.toISOString());
  assertEquals(j.status_da_peca, 'draft');
  assertEquals(j.model, 'google/gemini-3-pro-image-preview');
});

Deno.test('parado: running sem batida há mais de 4 min; done e error nunca param', () => {
  const j = job();
  assert(!inteiroParado(j, T + INTEIRO_PARADO_MS));
  assert(inteiroParado(j, T + INTEIRO_PARADO_MS + 1));
  assert(inteiroRodando(j, T + 60_000));
  assert(!inteiroRodando(j, T + INTEIRO_PARADO_MS + 1));
  assert(!inteiroParado(comFim(j, AGORA), T + 60 * 60_000));
  assert(!inteiroParado(comParada(j, 'cota', 'x', AGORA), T + 60 * 60_000));
  assert(!inteiroRodando(comFim(j, AGORA), T));
  // batida ilegível: parado (a tela retoma em vez de esperar para sempre)
  assert(inteiroParado({ ...j, batida_em: 'ontem' }, T));
  // batida no futuro além da folga (relógio adiantado ou campo regravado): parado
  assert(inteiroParado({ ...j, batida_em: new Date(T + INTEIRO_PARADO_MS + 1).toISOString() }, T));
  // um pouco no futuro (relógio da tela atrasado): ainda andando
  assert(inteiroRodando({ ...j, batida_em: new Date(T + 60_000).toISOString() }, T));
  assert(!inteiroRodando(undefined, T));
});

Deno.test('decidirPasso: cria o próximo que falta, na ordem dos alvos', () => {
  const j = comSlideFeito(comSlideFeito(job(), 0, 'feito', AGORA), 1, 'reserva', AGORA);
  assertEquals(decidirPasso(j, EXEC, POR), { acao: 'gerar', index: 2 });
  assertEquals(restantesDoInteiro(j), [2, 3]);
});

Deno.test('decidirPasso: execução alheia, dono trocado ou cadeia terminada param', () => {
  assertEquals(decidirPasso(job(), OUTRA, POR), { acao: 'parar', motivo: 'alheia' });
  // alguém trocou o `por` no meio (patch de topo aberto à sessão): o passo não gasta a cota de outro
  assertEquals(decidirPasso({ ...job(), por: OUTRA }, EXEC, POR), { acao: 'parar', motivo: 'alheia' });
  assertEquals(decidirPasso(comParada(job(), 'cota', 'x', AGORA), EXEC, POR), { acao: 'parar', motivo: 'terminada' });
  assertEquals(decidirPasso(undefined, EXEC, POR), { acao: 'parar', motivo: 'sem_job' });
});

Deno.test('decidirPasso: nada falta → fim', () => {
  let j = job({ alvos: [0, 1] });
  j = comSlideFeito(j, 0, 'feito', AGORA);
  j = comSlideFeito(j, 1, 'reserva', AGORA);
  assertEquals(decidirPasso(j, EXEC, POR), { acao: 'fim' });
});

Deno.test('comBatida e comSlideFeito: o slide atual entra e sai; a batida anda', () => {
  const depois = new Date(T + 30_000);
  const batido = comBatida(job(), 2, 2, depois);
  assertEquals(batido.atual, 2);
  assertEquals(batido.tentativa, 2);
  assertEquals(batido.batida_em, depois.toISOString());
  const feito = comSlideFeito(batido, 2, 'feito', depois);
  assertEquals(feito.atual, undefined);
  assertEquals(feito.tentativa, undefined);
  assertEquals(feito.feitos, [2]);
  // o mesmo slide duas vezes não duplica
  assertEquals(comSlideFeito(feito, 2, 'feito', depois).feitos, [2]);
});

Deno.test('comSlideFeito: falhas de geração somam; qualquer outro desfecho zera', () => {
  const uma = comSlideFeito(job(), 0, 'reserva', AGORA, true);
  assertEquals(uma.falhas_seguidas, 1);
  const duas = comSlideFeito(uma, 1, 'reserva', AGORA, true);
  assertEquals(duas.falhas_seguidas, 2);
  assertEquals(comSlideFeito(uma, 1, 'feito', AGORA).falhas_seguidas, undefined);
  assertEquals(comSlideFeito(uma, 1, 'reserva', AGORA).falhas_seguidas, undefined);
});

Deno.test('comParada por cota guarda volta_em; outra parada e o fim não; lerInteiroJob confere a data', () => {
  const volta = new Date(T + 25 * 60_000).toISOString();
  const cota = comParada(job(), 'cota', FRASE_DA_PARADA.cota, AGORA, volta);
  assertEquals(cota.volta_em, volta);
  assertEquals(lerInteiroJob(cota)?.volta_em, volta);
  assertEquals(comParada(job(), 'interna', FRASE_DA_PARADA.interna, AGORA, volta).volta_em, undefined);
  assertEquals(comFim(cota, AGORA).volta_em, undefined);
  assertEquals(lerInteiroJob({ ...cota, volta_em: 'amanhã' })?.volta_em, undefined);
  // retomada: a volta da cota não passa para a execução nova
  const novo = comExecucaoNova(cota, { execucao: OUTRA, por: POR, agora: AGORA, provider: 'p', model: 'm', statusDaPeca: 'draft' });
  assertEquals(novo.volta_em, undefined);
});

Deno.test('comFim e comParada: o que saiu fica; a parada leva motivo e frase', () => {
  const j = comBatida(comSlideFeito(job(), 0, 'feito', AGORA), 1, 1, AGORA);
  const parada = comParada(j, 'cota', 'O limite acabou.', AGORA);
  assertEquals(parada.status, 'error');
  assertEquals(parada.parada, 'cota');
  assertEquals(parada.erro, 'O limite acabou.');
  assertEquals(parada.feitos, [0]);
  assertEquals(parada.atual, undefined);
  assertEquals(parada.ended_at, AGORA.toISOString());
  const fim = comFim({ ...j, erro: 'x', parada: 'interna' }, AGORA);
  assertEquals(fim.status, 'done');
  assertEquals(fim.erro, undefined);
  assertEquals(fim.parada, undefined);
});

Deno.test('retomada: só a parada (função caiu ou motivo que volta) e com o que falta', () => {
  const j = comSlideFeito(job(), 0, 'feito', AGORA);
  // andando de verdade: nada
  assertEquals(retomadaDoInteiro(j, T + 60_000), { acao: 'nada', motivo: 'andando' });
  // caiu (sem batida): retoma o que falta
  assertEquals(retomadaDoInteiro(j, T + INTEIRO_PARADO_MS + 1), { acao: 'retomar', restantes: [1, 2, 3] });
  for (const motivo of ['cota', 'provedor', 'interna', 'modelo'] as const) {
    assertEquals(retomadaDoInteiro(comParada(j, motivo, 'x', AGORA), T).acao, 'retomar');
  }
  // a peça saiu da revisão: não continua
  assertEquals(retomadaDoInteiro(comParada(j, 'peca', 'x', AGORA), T), { acao: 'nada', motivo: 'peca' });
  assertEquals(retomadaDoInteiro(comFim(j, AGORA), T), { acao: 'nada', motivo: 'completa' });
  assertEquals(retomadaDoInteiro(undefined, T), { acao: 'nada', motivo: 'sem_job' });
  // caiu depois do último slide, antes de fechar: completa (quem retoma fecha)
  const tudo = [0, 1, 2, 3].reduce((acc, k) => comSlideFeito(acc, k, 'feito', AGORA), job());
  assertEquals(retomadaDoInteiro(tudo, T + INTEIRO_PARADO_MS + 1), { acao: 'nada', motivo: 'completa' });
});

Deno.test('comExecucaoNova: as listas ficam, execução, dono e batida mudam', () => {
  const j = comParada(comSlideFeito(comSlideFeito(job(), 0, 'feito', AGORA), 1, 'reserva', AGORA, true), 'cota', 'x', AGORA);
  const depois = new Date(T + 3_600_000);
  const novo = comExecucaoNova(j, {
    execucao: OUTRA, por: POR, agora: depois, provider: 'lovable-gateway', model: 'm', statusDaPeca: 'draft',
  });
  assertEquals(novo.status, 'running');
  assertEquals(novo.execucao, OUTRA);
  assertEquals(novo.alvos, [0, 1, 2, 3]);
  assertEquals(novo.feitos, [0]);
  assertEquals(novo.reserva, [1]);
  assertEquals(novo.erro, undefined);
  assertEquals(novo.parada, undefined);
  assertEquals(novo.falhas_seguidas, undefined);
  assertEquals(novo.batida_em, depois.toISOString());
  assertEquals(decidirPasso(novo, OUTRA, POR), { acao: 'gerar', index: 2 });
  // a execução velha, se ainda viva, para
  assertEquals(decidirPasso(novo, EXEC, POR), { acao: 'parar', motivo: 'alheia' });
});

Deno.test('avulsos: só valem os recentes; chave que não é índice sai', () => {
  const recente = new Date(T - 30_000).toISOString();
  const velho = new Date(T - AVULSO_VALIDO_MS - 1).toISOString();
  const guardado = { '2': { por: POR, desde: recente }, '3': { por: POR, desde: velho }, x: { por: POR, desde: recente }, '4': { desde: recente } };
  assertEquals(Object.keys(avulsosValidos(guardado, T)), ['2']);
  assert(avulsoEmCurso(guardado, undefined, T));
  assert(avulsoEmCurso(guardado, 2, T));
  assert(!avulsoEmCurso(guardado, 3, T));
  assert(!avulsoEmCurso(null, undefined, T));
  assertEquals(avulsosValidos([], T), {});
});

Deno.test('avulsos: a marca da edição (`edicao: true`) é preservada; outro valor sai', () => {
  const recente = new Date(T - 10_000).toISOString();
  const guardado = {
    '0': { por: POR, desde: recente, edicao: true },
    '1': { por: POR, desde: recente },
    '2': { por: POR, desde: recente, edicao: 'sim' },
    '3': { por: POR, desde: recente, edicao: false, extra: 'x' },
  };
  assertEquals(avulsosValidos(guardado, T), {
    '0': { por: POR, desde: recente, edicao: true },
    '1': { por: POR, desde: recente },
    '2': { por: POR, desde: recente },
    '3': { por: POR, desde: recente },
  });
  assert(avulsoEmCurso(guardado, 0, T));
  // a marca da edição também vence
  const velha = { '0': { por: POR, desde: new Date(T - AVULSO_VALIDO_MS - 1).toISOString(), edicao: true } };
  assert(!avulsoEmCurso(velha, 0, T));
});

Deno.test('FRASE_DA_PARADA: só o que aconteceu, sem "Continuar"; as da peça seguem com o próximo passo', () => {
  assertEquals(FRASE_DA_PARADA.cota, 'O limite de imagens desta hora acabou.');
  assertEquals(FRASE_DA_PARADA.contador, 'Não deu para conferir o limite de imagens agora.');
  assertEquals(FRASE_DA_PARADA.ocupada, 'A IA está ocupada agora.');
  assertEquals(FRASE_DA_PARADA.credito, 'Faltam créditos na IA de Imagem.');
  assertEquals(FRASE_DA_PARADA.modelo, 'A IA de imagem escolhida em Ajustes › IA não cria slides como imagem.');
  assertEquals(FRASE_DA_PARADA.ia_fora, 'A IA de Imagem falhou em dois slides seguidos.');
  assertEquals(FRASE_DA_PARADA.interna, 'A criação foi interrompida.');
  for (const frase of FRASES_DA_PARADA) assert(!frase.includes('Continuar'), frase);
  assertEquals(FRASES_DA_PARADA.size, Object.keys(FRASE_DA_PARADA).length);
});

Deno.test('chaveDaParada: reconhece a frase de agora e a de antes de cada chave', () => {
  for (const chave of Object.keys(FRASE_DA_PARADA) as (keyof typeof FRASE_DA_PARADA)[]) {
    assertEquals(chaveDaParada(FRASE_DA_PARADA[chave]), chave);
  }
  // jobs já gravados no remix, com "clique em “Continuar”"
  assertEquals(chaveDaParada('Próximo: clique em “Continuar”.'), 'interna');
  assertEquals(chaveDaParada('A IA está ocupada agora. Próximo: clique em “Continuar” em alguns minutos.'), 'ocupada');
  assertEquals(
    chaveDaParada('O modelo de imagem mudou. Próximo: escolha Gemini 3 Pro Image em Ajustes › IA e clique em “Continuar”.'),
    'modelo',
  );
  for (const [chave, frase] of Object.entries(FRASES_ANTIGAS_DA_PARADA)) {
    assertEquals(chaveDaParada(frase), chave);
    // a antiga mudou de verdade e não se confunde com nenhuma frase de agora
    assert(!FRASES_DA_PARADA.has(frase!), chave);
  }
  // fora da lista, vazia ou lixo: null
  for (const fora of [undefined, '', 'Error: 500 Internal', 'O limite de imagens desta hora acabou', 42 as unknown as string]) {
    assertEquals(chaveDaParada(fora), null, String(fora));
  }
});

// achado 6 do Lote 64 (24/11/2026): a renovação troca o `desde`; o começo e a imagem de antes ficam
Deno.test('avulsos: o começo (`inicio`) e a imagem de antes (`antes`) da mudança são preservados', () => {
  const recente = new Date(T - 10_000).toISOString();
  const inicio = new Date(T - 200_000).toISOString();
  const guardado = {
    '0': { por: POR, desde: recente, edicao: true, inicio, antes: 'p/inteiro-0-1.png' },
    '1': { por: POR, desde: recente, inicio, antes: null },
    '2': { por: POR, desde: recente, inicio: 'ontem', antes: 7 },
  };
  assertEquals(avulsosValidos(guardado, T), {
    '0': { por: POR, desde: recente, edicao: true, inicio, antes: 'p/inteiro-0-1.png' },
    '1': { por: POR, desde: recente, inicio, antes: null },
    '2': { por: POR, desde: recente },
  });
});

// ── Vários slides ao mesmo tempo (24/11/2026, teste do Lote 64: 7 slides em 21 min) ──

Deno.test('pegarVaga: até SLIDES_AO_MESMO_TEMPO passos pegam slides diferentes, na ordem', () => {
  const j0 = jobNovo([0, 1, 2, 3, 4, 5, 6], { execucao: EXEC, por: POR, agora: AGORA, provider: 'p', model: 'm', statusDaPeca: 'draft' });
  const nada = () => false;
  const a = pegarVaga(j0, 'va', AGORA, nada);
  assert(a.acao === 'gerar');
  assertEquals(a.index, 0);
  const b = pegarVaga(a.job, 'vb', AGORA, nada);
  assert(b.acao === 'gerar');
  assertEquals(b.index, 1);
  const c = pegarVaga(b.job, 'vc', AGORA, nada);
  assert(c.acao === 'gerar');
  assertEquals(c.index, 2);
  assertEquals(SLIDES_AO_MESMO_TEMPO, 3);
  // as vagas cheias: o quarto passo sai sem pegar nada
  assertEquals(pegarVaga(c.job, 'vd', AGORA, nada).acao, 'sair');
  assertEquals(slidesEmCurso(c.job, T), [0, 1, 2]);
  assert(donoDaVaga(c.job, 1, 'vb'));
  assert(!donoDaVaga(c.job, 1, 'va'));
  // o job guardado volta com as vagas (lerInteiroJob)
  assertEquals(lerInteiroJob(JSON.parse(JSON.stringify(c.job)))?.em_curso, c.job.em_curso);
  // o slide 1 termina: a vaga solta e o próximo passo pega o 3
  const feito = comVagaSolta(comSlideFeito(c.job, 1, 'feito', AGORA), 1, 'vb');
  assertEquals(slidesEmCurso(feito, T), [0, 2]);
  const d = pegarVaga(feito, 'vd', AGORA, nada);
  assert(d.acao === 'gerar');
  assertEquals(d.index, 3);
  // a vaga de outro processo não solta
  assertEquals(comVagaSolta(d.job, 0, 'outra'), d.job);
});

Deno.test('pegarVaga: vaga sem batida há VAGA_VENCIDA_MS volta a ser livre; a batida renova só a do slide', () => {
  const j0 = jobNovo([0, 1], { execucao: EXEC, por: POR, agora: AGORA, provider: 'p', model: 'm', statusDaPeca: 'draft' });
  const a = pegarVaga(j0, 'va', AGORA, () => false);
  assert(a.acao === 'gerar');
  const depois = new Date(T + VAGA_VENCIDA_MS + 1);
  const b = pegarVaga(a.job, 'vb', depois, () => false);
  assert(b.acao === 'gerar');
  assertEquals(b.index, 0, 'o processo do slide 0 caiu: outro pega o slide');
  assert(!donoDaVaga(b.job, 0, 'va'));
  // a batida do dono renova a vaga dele
  const batido = comBatida(a.job, 0, 2, new Date(T + 60_000));
  assertEquals(batido.em_curso?.['0'], { vaga: 'va', batida_em: new Date(T + 60_000).toISOString() });
});

Deno.test('pegarVaga: sem slide a criar, a arte que ficou faltando (até ARTE_NA_CADEIA_MAX vezes); sem nada e sem ninguém, fim', () => {
  const j0 = { ...jobNovo([0, 1], { execucao: EXEC, por: POR, agora: AGORA, provider: 'p', model: 'm', statusDaPeca: 'draft' }), feitos: [0, 1] };
  const semArte = (k: number) => k === 1;
  let j = j0;
  for (let vez = 1; vez <= ARTE_NA_CADEIA_MAX; vez++) {
    const p = pegarVaga(j, `v${vez}`, AGORA, semArte);
    assert(p.acao === 'arte');
    assertEquals(p.index, 1);
    assertEquals(p.job.artes?.['1'], vez);
    j = comVagaSolta(p.job, 1, `v${vez}`);
  }
  assertEquals(pegarVaga(j, 'vx', AGORA, semArte).acao, 'fim');
  assertEquals(pegarVaga(j0, 'vx', AGORA, () => false).acao, 'fim');
  // com outro passo criando, nada a pegar: sai (quem terminar por último fecha)
  const outro = { ...j0, em_curso: { '0': { vaga: 'vo', batida_em: AGORA.toISOString() } } };
  assertEquals(pegarVaga(outro, 'vx', AGORA, () => false).acao, 'sair');
  // o fim e a parada tiram as vagas
  assertEquals(comFim(outro, AGORA).em_curso, undefined);
  // a parada guarda as vagas (o resultado pago entra); o fim as tira
  assertEquals(comParada(outro, 'interna', 'x', AGORA).em_curso, outro.em_curso);
  assertEquals(comExecucaoNova(outro, { execucao: OUTRA, por: POR, agora: AGORA, provider: 'p', model: 'm', statusDaPeca: 'draft' }).em_curso, outro.em_curso);
});

// ── Revisão do Lote 65: a parada de um passo não joga fora a imagem paga dos outros ──

Deno.test('parada de um passo: as vagas ficam e o resultado já pago dos outros entra, sem seguir', () => {
  const j0 = jobNovo([0, 1, 2, 3, 4], { execucao: EXEC, por: POR, agora: AGORA, provider: 'p', model: 'm', statusDaPeca: 'draft' });
  const a = pegarVaga(j0, 'vA', AGORA, () => false);
  assert(a.acao === 'gerar');
  const b = pegarVaga(a.job, 'vB', AGORA, () => false);
  assert(b.acao === 'gerar');
  const c = pegarVaga(b.job, 'vC', AGORA, () => false);
  assert(c.acao === 'gerar');
  assertEquals(entradaDoResultado(c.job, EXEC, 1, 'vB'), 'segue');
  // A leva 429 (ou cota, ou erro) e para a cadeia
  const parada = comParada(c.job, 'provedor', FRASE_DA_PARADA.ocupada, AGORA);
  assertEquals(slidesEmCurso(parada, T), [0, 1, 2], 'as vagas ficam na parada');
  // B e C, com a imagem já gerada, gravam o resultado (sem seguir); vaga alheia, não
  assertEquals(entradaDoResultado(parada, EXEC, 1, 'vB'), 'so_grava');
  assertEquals(entradaDoResultado(parada, EXEC, 2, 'vC'), 'so_grava');
  assertEquals(entradaDoResultado(parada, EXEC, 1, 'vC'), null);
  const gravado = comVagaSolta(comSlideFeito(parada, 1, 'feito', AGORA), 1, 'vB');
  assertEquals(gravado.status, 'error');
  assertEquals(gravado.feitos, [1]);
  // a retomada não refaz o slide que ainda está saindo noutro processo, e o resultado dele entra
  const retomada = comExecucaoNova(gravado, { execucao: OUTRA, por: POR, agora: new Date(T + 60_000), provider: 'p', model: 'm', statusDaPeca: 'draft' });
  assertEquals(slidesEmCurso(retomada, T + 60_000), [0, 2]);
  assertEquals(entradaDoResultado(retomada, EXEC, 2, 'vC'), 'so_grava');
  const novo = pegarVaga(retomada, 'vN', new Date(T + 60_000), () => false);
  assert(novo.acao === 'gerar');
  assertEquals(novo.index, 3, 'pula os slides 0 e 2, que ainda saem na execução de antes');
  assertEquals(entradaDoResultado(novo.job, OUTRA, 3, 'vN'), 'segue');
  // vaga vencida (o processo caiu) não fica na retomada
  const tarde = comExecucaoNova(gravado, { execucao: OUTRA, por: POR, agora: new Date(T + VAGA_VENCIDA_MS + 1), provider: 'p', model: 'm', statusDaPeca: 'draft' });
  assertEquals(tarde.em_curso, undefined);
});
