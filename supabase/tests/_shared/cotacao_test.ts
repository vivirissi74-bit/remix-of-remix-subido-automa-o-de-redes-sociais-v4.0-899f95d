import { assertEquals } from 'jsr:@std/assert';
import { buscarPtax, cotacaoValida, cotacaoVencida, hojeEmBrasilia, lerPtax, urlPtax } from '../../functions/_shared/cotacao.ts';

Deno.test('hoje em Brasília vira o dia às 3h UTC', () => {
  assertEquals(hojeEmBrasilia(new Date('2026-11-20T02:59:00Z')), '2026-11-19');
  assertEquals(hojeEmBrasilia(new Date('2026-11-20T03:00:00Z')), '2026-11-20');
});

Deno.test('url pede os últimos 10 dias no formato do BCB', () => {
  const u = urlPtax(new Date('2026-11-19T18:00:00Z'));
  assertEquals(u.includes("@dataInicial='11-09-2026'"), true);
  assertEquals(u.includes("@dataFinalCotacao='11-19-2026'"), true);
});

Deno.test('lerPtax pega a última venda e ignora linha quebrada', () => {
  const json = {
    value: [
      { cotacaoVenda: 5.584, dataHoraCotacao: '2026-11-10 13:06:01.35' },
      { cotacaoVenda: 5.8102, dataHoraCotacao: '2026-11-18 13:04:00.1' },
      { cotacaoVenda: 'x', dataHoraCotacao: '2026-11-19 13:04:00.1' },
      { cotacaoVenda: 500, dataHoraCotacao: '2026-11-19 13:05:00.1' },
    ],
  };
  assertEquals(lerPtax(json), { valor: 5.8102, data: '2026-11-18' });
  assertEquals(lerPtax({ value: [] }), null);
  assertEquals(lerPtax(null), null);
});

Deno.test('cotação vence só sem a PTAX de hoje e depois de 6 h', () => {
  const agora = new Date('2026-11-19T15:00:00Z');
  assertEquals(cotacaoVencida(null, agora), true);
  const deHoje = { valor: 5.4, data: '2026-11-19', buscado_em: '2026-11-19T00:00:00Z', fonte: 'x' };
  assertEquals(cotacaoVencida(deHoje, agora), false);
  const deOntem = { valor: 5.4, data: '2026-11-18', buscado_em: '2026-11-19T12:00:00Z', fonte: 'x' };
  assertEquals(cotacaoVencida(deOntem, agora), false);
  assertEquals(cotacaoVencida({ ...deOntem, buscado_em: '2026-11-19T08:00:00Z' }, agora), true);
  assertEquals(cotacaoVencida({ ...deOntem, buscado_em: '2026-11-19T08:00:00Z', tentado_em: '2026-11-19T14:00:00Z' }, agora), false);
});

Deno.test('cotacaoValida recusa formato errado', () => {
  assertEquals(cotacaoValida({ valor: 5.4, data: '19/11/2026', buscado_em: '2026-11-19T00:00:00Z' }), null);
  assertEquals(cotacaoValida({ valor: 0, data: '2026-11-19', buscado_em: '2026-11-19T00:00:00Z' }), null);
  assertEquals(cotacaoValida({ valor: '5.4', data: '2026-11-19', buscado_em: '2026-11-19T00:00:00Z' })?.valor, 5.4);
});

Deno.test('buscarPtax devolve null quando o BCB falha', async () => {
  const agora = new Date('2026-11-19T18:00:00Z');
  const falha = (() => Promise.reject(new Error('rede'))) as unknown as typeof fetch;
  assertEquals(await buscarPtax(agora, falha), null);
  const ok = (() =>
    Promise.resolve(new Response(JSON.stringify({ value: [{ cotacaoVenda: 5.42, dataHoraCotacao: '2026-11-19 13:01:00' }] })))) as unknown as typeof fetch;
  assertEquals(await buscarPtax(agora, ok), { valor: 5.42, data: '2026-11-19', buscado_em: agora.toISOString(), fonte: 'PTAX do Banco Central' });
});
