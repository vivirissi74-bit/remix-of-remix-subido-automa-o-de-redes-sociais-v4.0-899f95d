import { assertEquals } from 'jsr:@std/assert@1';
import {
  comTetoPadrao,
  esquecerTetosConferidos,
  garantirTetoPadrao,
  type DepsDoTeto,
} from '../../functions/_shared/teto-padrao.ts';

const padrao = { max: 600, window_minutes: 60 };

Deno.test('acrescenta o teto da ação nova sem mexer nos outros', () => {
  const atual = { 'zernio-read': { max: 120, window_minutes: 60 }, 'assistant-chat': { max: 60, window_minutes: 60 } };
  assertEquals(comTetoPadrao(atual, 'zernio-analytics', padrao), {
    ...atual,
    'zernio-analytics': { max: 600, window_minutes: 60 },
  });
  // linha ausente ou estranha: só o teto novo
  assertEquals(comTetoPadrao(null, 'zernio-analytics', padrao), { 'zernio-analytics': padrao });
  assertEquals(comTetoPadrao([], 'zernio-analytics', padrao), { 'zernio-analytics': padrao });
});

Deno.test('o teto que o administrador gravou fica, seja qual for', () => {
  assertEquals(comTetoPadrao({ 'zernio-analytics': { max: 50, window_minutes: 10 } }, 'zernio-analytics', padrao), null);
});

function deps(inicial: unknown) {
  let valor = inicial;
  let leituras = 0;
  const gravacoes: unknown[] = [];
  const d: DepsDoTeto = {
    ler: () => {
      leituras++;
      return Promise.resolve(valor);
    },
    gravar: (v) => {
      gravacoes.push(v);
      valor = v;
      return Promise.resolve();
    },
  };
  return { d, gravacoes, leituras: () => leituras };
}

Deno.test('grava uma vez por instância da função e depois nem lê', async () => {
  esquecerTetosConferidos();
  const { d, gravacoes, leituras } = deps({ 'zernio-read': { max: 120, window_minutes: 60 } });
  await garantirTetoPadrao(d, 'zernio-analytics', padrao);
  await garantirTetoPadrao(d, 'zernio-analytics', padrao);
  assertEquals(gravacoes.length, 1);
  assertEquals(leituras(), 1);
});

Deno.test('já cadastrado: não grava', async () => {
  esquecerTetosConferidos();
  const { d, gravacoes } = deps({ 'zernio-analytics': { max: 50, window_minutes: 10 } });
  await garantirTetoPadrao(d, 'zernio-analytics', padrao);
  assertEquals(gravacoes.length, 0);
});

Deno.test('falha ao ler ou gravar não derruba o pedido e tenta de novo no próximo', async () => {
  esquecerTetosConferidos();
  let falhar = true;
  const gravacoes: unknown[] = [];
  const d: DepsDoTeto = {
    ler: () => (falhar ? Promise.reject(new Error('banco fora')) : Promise.resolve({})),
    gravar: (v) => {
      gravacoes.push(v);
      return Promise.resolve();
    },
  };
  await garantirTetoPadrao(d, 'zernio-analytics', padrao);
  assertEquals(gravacoes.length, 0);
  falhar = false;
  await garantirTetoPadrao(d, 'zernio-analytics', padrao);
  assertEquals(gravacoes, [{ 'zernio-analytics': padrao }]);
});
