import { assertEquals } from 'jsr:@std/assert@1';

import { aguardaSenha, destinoDaConta, precisaAtivar, senhaAleatoria } from '../../functions/invite-user/conta.ts';

const AGORA = Date.parse('2026-11-30T12:00:00Z');
const ID = '99999999-2222-3333-4444-555555555555';

Deno.test('sem conta: cria já ativa', () => {
  assertEquals(destinoDaConta(null, AGORA), { acao: 'criar' });
});

Deno.test('convidada que nunca entrou recebe o link de novo', () => {
  assertEquals(
    destinoDaConta({ id: ID, email_confirmed_at: '2026-11-30T10:00:00Z', last_sign_in_at: null }, AGORA),
    { acao: 'reenviar' },
  );
  // convite antigo, ainda sem confirmar
  assertEquals(destinoDaConta({ id: ID, email_confirmed_at: null }, AGORA), { acao: 'reenviar' });
});

Deno.test('conta em uso não é convidada de novo', () => {
  assertEquals(
    destinoDaConta({ id: ID, email_confirmed_at: '2026-11-01T10:00:00Z', last_sign_in_at: '2026-11-02T10:00:00Z' }, AGORA),
    { acao: 'ja_existe' },
  );
});

Deno.test('acesso removido volta; o link só vai para quem nunca entrou', () => {
  const banida = '2126-11-30T12:00:00Z';
  assertEquals(
    destinoDaConta({ id: ID, banned_until: banida, last_sign_in_at: '2026-11-02T10:00:00Z' }, AGORA),
    { acao: 'devolver', link: false },
  );
  assertEquals(destinoDaConta({ id: ID, banned_until: banida, last_sign_in_at: null }, AGORA), {
    acao: 'devolver',
    link: true,
  });
  // ban vencido conta como conta ativa
  assertEquals(
    destinoDaConta({ id: ID, banned_until: '2026-11-01T00:00:00Z', last_sign_in_at: '2026-11-02T10:00:00Z' }, AGORA),
    { acao: 'ja_existe' },
  );
});

Deno.test('só a conta sem confirmar precisa ficar ativa antes do link', () => {
  assertEquals(precisaAtivar({ id: ID, email_confirmed_at: null }), true);
  assertEquals(precisaAtivar({ id: ID }), true);
  assertEquals(precisaAtivar({ id: ID, email_confirmed_at: '2026-11-30T10:00:00Z' }), false);
});

Deno.test('quem abriu o link e saiu sem criar a senha recebe o link de novo', () => {
  const abriuOLink = {
    id: ID,
    email_confirmed_at: '2026-11-30T10:00:00Z',
    last_sign_in_at: '2026-11-30T10:05:00Z',
    user_metadata: { convite: true },
  };
  assertEquals(aguardaSenha(abriuOLink), true);
  assertEquals(destinoDaConta(abriuOLink, AGORA), { acao: 'reenviar' });
  assertEquals(destinoDaConta({ ...abriuOLink, banned_until: '2126-11-30T12:00:00Z' }, AGORA), {
    acao: 'devolver',
    link: true,
  });
  // criou a senha: a marca saiu
  assertEquals(aguardaSenha({ ...abriuOLink, user_metadata: {} }), false);
  assertEquals(aguardaSenha({ ...abriuOLink, user_metadata: { convite: 'true' } }), false);
});

Deno.test('senha da ativação é longa, diferente a cada vez e cobre as classes exigidas', () => {
  const a = senhaAleatoria();
  const b = senhaAleatoria();
  assertEquals(a === b, false);
  assertEquals(a.length >= 40 && a.length <= 72, true);
  assertEquals(/[a-z]/.test(a) && /[A-Z]/.test(a) && /[0-9]/.test(a) && /[^A-Za-z0-9]/.test(a), true);
});
