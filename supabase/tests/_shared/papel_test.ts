import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { ehAdmin, MSG_PECA_SO_ADMIN, pecaSoAdmin, recusaPecaAprovada, temPapel } from '../../functions/_shared/papel.ts';

function cliente(opts: { admin?: boolean; papeis?: unknown[]; erro?: boolean }) {
  const chamadas: string[] = [];
  return {
    chamadas,
    rpc(nome: string, _args: Record<string, unknown>) {
      chamadas.push(nome);
      return Promise.resolve({ data: opts.admin === true });
    },
    from(_t: string) {
      const q = {
        select: () => q,
        eq: () => q,
        limit: () => Promise.resolve(opts.erro ? { data: null, error: { message: 'x' } } : { data: opts.papeis ?? [], error: null }),
      };
      return q;
    },
  };
}

Deno.test('pecaSoAdmin: só aprovada e publicada', () => {
  assertEquals(pecaSoAdmin('approved'), true);
  assertEquals(pecaSoAdmin('published'), true);
  assertEquals(pecaSoAdmin('draft'), false);
  assertEquals(pecaSoAdmin('rejected'), false);
  assertEquals(pecaSoAdmin(null), false);
});

Deno.test('recusaPecaAprovada: rascunho passa sem consultar o papel', async () => {
  const c = cliente({ admin: false });
  assertEquals(await recusaPecaAprovada(c, 'u', 'draft'), null);
  assertEquals(c.chamadas.length, 0);
});

Deno.test('recusaPecaAprovada: aprovada recusa quem não é admin e libera admin', async () => {
  assertEquals(await recusaPecaAprovada(cliente({ admin: false }), 'u', 'approved'), MSG_PECA_SO_ADMIN);
  assertEquals(await recusaPecaAprovada(cliente({ admin: false }), 'u', 'published'), MSG_PECA_SO_ADMIN);
  assertEquals(await recusaPecaAprovada(cliente({ admin: true }), 'u', 'approved'), null);
});

Deno.test('ehAdmin e temPapel', async () => {
  assertEquals(await ehAdmin(cliente({ admin: true }), 'u'), true);
  assertEquals(await ehAdmin(cliente({}), 'u'), false);
  assertEquals(await temPapel(cliente({ papeis: [{ role: 'editor' }] }), 'u'), true);
  assertEquals(await temPapel(cliente({ papeis: [] }), 'u'), false);
  await assertRejects(() => temPapel(cliente({ erro: true }), 'u'));
});
