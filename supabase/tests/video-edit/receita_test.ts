import { assert, assertFalse, assertMatch, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { FRASE_DO_ACESSO_A_REDE, MARCA_DO_DOMINIO, ONDE_FICA_O_ACESSO_A_REDE } from '../../functions/_shared/help-content.ts';
import { receitaDoRender } from '../../functions/video-edit/receita.ts';

const URL_DA_INSTANCIA = 'https://abcdefghij.supabase.co';
const COM_DOMINIO = `"${FRASE_DO_ACESSO_A_REDE} abcdefghij.supabase.co. Fica ${ONDE_FICA_O_ACESSO_A_REDE}. Depois de liberar, peça de novo."`;

Deno.test('receita do render: a frase do acesso à rede vai com o domínio da instância, e nenhuma marca sobra', () => {
  for (const montagem of [false, true]) {
    const receita = receitaDoRender(montagem, URL_DA_INSTANCIA);
    assertStringIncludes(receita, COM_DOMINIO);
    assertFalse(receita.includes(MARCA_DO_DOMINIO), 'marca do domínio sem trocar');
    assertMatch(receita, /Depois pare: não tente outro caminho/);
  }
});

Deno.test('receita do render: cada instância leva o próprio domínio', () => {
  assertStringIncludes(receitaDoRender(false, 'https://outro123.supabase.co/'), `${FRASE_DO_ACESSO_A_REDE} outro123.supabase.co. Fica`);
  // sem SUPABASE_URL a frase não fica com a marca crua
  const sem = receitaDoRender(false, undefined);
  assertStringIncludes(sem, `${FRASE_DO_ACESSO_A_REDE} o endereço da sua instância. Fica`);
  assertFalse(sem.includes(MARCA_DO_DOMINIO));
});

Deno.test('video-edit: o video_render e a entrega sem vídeo mandam a frase com o domínio do SUPABASE_URL', async () => {
  const codigo = await Deno.readTextFile(new URL('../../functions/video-edit/index.ts', import.meta.url));
  const render = codigo.slice(codigo.indexOf('async function externalRender('), codigo.indexOf('async function recusarEntrega('));
  assertMatch(render, /receita: receitaDoRender\(Boolean\(plano\), Deno\.env\.get\('SUPABASE_URL'\)\),/);
  assertFalse(/receita: [^\n]*RENDER_RECIPE/.test(render), 'receita sem o domínio');
  const entregar = codigo.slice(codigo.indexOf('async function externalDeliver('), codigo.indexOf('async function uploadUrl('));
  assertMatch(entregar, /recusarEntrega\(service, edit, 'no_video', motivo,\s+`\$\{motivo\} \$\{comDominio\(REGRA_DO_ACESSO_A_REDE, Deno\.env\.get\('SUPABASE_URL'\)\)\}`\)/);
  // a tela guarda só o motivo; a frase com o domínio vai para o Claude
  const recusar = codigo.slice(codigo.indexOf('async function recusarEntrega('), codigo.indexOf('async function externalDeliver('));
  assertMatch(recusar, /comRecusa\(edit\.analysis, codigo, motivo\)/);
  assertMatch(recusar, /return errorResponse\(400, codigo, paraOClaude\);/);
  assert(codigo.includes("import { receitaDoRender } from './receita.ts';"));
});
