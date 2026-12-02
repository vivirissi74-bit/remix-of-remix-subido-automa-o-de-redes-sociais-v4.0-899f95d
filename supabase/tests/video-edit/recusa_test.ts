import { assert, assertEquals, assertFalse, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { comRecusa } from '../../functions/video-edit/recusa.ts';

const AGORA = new Date('2026-11-17T19:10:00Z');

Deno.test('recusa: grava quando, o código e o motivo; o resto da análise fica', () => {
  const claim = { at: 1, attempts: 0, render_until: 2 };
  const analise = comRecusa({ external: true, origem: 'conector', claim }, 'bad_video', ' O vídeo veio sem áudio. ', AGORA);
  assertEquals(analise, {
    external: true, origem: 'conector', claim,
    ultima_recusa: { em: '2026-11-17T19:10:00.000Z', codigo: 'bad_video', motivo: 'O vídeo veio sem áudio.' },
  });
});

Deno.test('recusa: a nova toma o lugar da anterior e o motivo tem teto', () => {
  const antes = comRecusa({}, 'no_video', 'primeira', new Date('2026-11-17T19:00:00Z'));
  const depois = comRecusa(antes, 'bad_video', 'x'.repeat(1000), AGORA);
  assertEquals(depois.ultima_recusa.codigo, 'bad_video');
  assertEquals(depois.ultima_recusa.em, AGORA.toISOString());
  assertEquals(depois.ultima_recusa.motivo.length, 300);
});

Deno.test('external_deliver: as duas recusas gravam na edição sem mudar o status e só com ela aberta', async () => {
  const codigo = await Deno.readTextFile(new URL('../../functions/video-edit/index.ts', import.meta.url));
  const entregar = codigo.slice(codigo.indexOf('async function externalDeliver('), codigo.indexOf('async function uploadUrl('));
  assertMatch(entregar, /const motivo = 'Não encontrei um MP4 válido no envio\.';\n\s+return await recusarEntrega\(service, edit, 'no_video', motivo,/);
  assertMatch(entregar, /return await recusarEntrega\(service, edit, 'bad_video', issues\.join\(' '\)\);/);
  assertFalse(/errorResponse\(400, '(no_video|bad_video)'/.test(entregar), 'recusa sem registro');
  const inicio = codigo.indexOf('async function recusarEntrega(');
  assert(inicio >= 0, 'falta recusarEntrega');
  const recusar = codigo.slice(inicio, codigo.indexOf('\n}\n', inicio));
  assertMatch(recusar, /\.update\(\{ analysis: comRecusa\(edit\.analysis, codigo, motivo\)/);
  assertMatch(recusar, /\.eq\('status', 'suggested'\)/);
  assertFalse(/status:/.test(recusar), 'a recusa não muda o status');
  // o Claude recebe o motivo (com a frase do acesso à rede, no no_video); a tela guarda só o motivo
  assertMatch(recusar, /paraOClaude = motivo/);
  assertMatch(recusar, /return errorResponse\(400, codigo, paraOClaude\);/);
});

Deno.test('cancelar na tela (revert) fecha a edição: render e entrega do Claude respondem que a pessoa cancelou', async () => {
  const codigo = await Deno.readTextFile(new URL('../../functions/video-edit/index.ts', import.meta.url));
  const revert = codigo.slice(codigo.indexOf('async function revert('), codigo.indexOf('async function status('));
  assertMatch(revert, /\.update\(\{ status: 'reverted' \}\)\.eq\('id', edit\.id\)/);
  const render = codigo.slice(codigo.indexOf('async function externalRender('), codigo.indexOf('async function externalDeliver('));
  assertMatch(render, /edit\.status !== 'suggested'[\s\S]*'A pessoa cancelou esta edição na tela\./);
  const entregar = codigo.slice(codigo.indexOf('async function externalDeliver('), codigo.indexOf('async function uploadUrl('));
  assertMatch(entregar, /\.eq\('id', edit\.id\)\.eq\('status', 'suggested'\)\.select\('id'\)/);
  assertMatch(entregar, /'A pessoa cancelou esta edição na tela\. Não entregue/);
});
