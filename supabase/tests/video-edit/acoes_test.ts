import { assert, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { acaoDeUsuario } from '../../functions/video-edit/acoes.ts';

Deno.test('acoes: usuário comum pede pela tela', () => {
  for (const acao of ['suggest', 'upload_url', 'external_open', 'apply', 'status', 'revert', 'probe']) {
    assert(acaoDeUsuario(acao, undefined), acao);
  }
});

Deno.test('acoes: entregar e aplicar o trabalho do Claude é de servidor', () => {
  for (const acao of ['external_apply', 'external_render', 'external_deliver', 'external_budget']) {
    assertFalse(acaoDeUsuario(acao, 'e1'), acao);
  }
});

Deno.test('acoes: tick só com a edição (bastão); a varredura da fila é de servidor', () => {
  assert(acaoDeUsuario('tick', '00000000-0000-0000-0000-000000000000'));
  assertFalse(acaoDeUsuario('tick', undefined));
  assertFalse(acaoDeUsuario('tick', 42));
});

Deno.test('acoes: ação ausente ou desconhecida segue para "Ação desconhecida"', () => {
  assert(acaoDeUsuario(undefined, undefined));
  assert(acaoDeUsuario('qualquer', undefined));
});

Deno.test('acoes: o campo da tela (plan sem via) é de todo usuário', () => {
  assert(acaoDeUsuario('plan', undefined));
  assert(acaoDeUsuario('plan', undefined, undefined));
});

Deno.test('acoes: pedir ao Claude pelo conector (plan via connector) é do administrador', () => {
  assertFalse(acaoDeUsuario('plan', undefined, 'connector'));
});
