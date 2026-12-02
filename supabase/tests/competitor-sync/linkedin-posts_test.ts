import { assert, assertEquals } from 'jsr:@std/assert@1';
import { lerPostsDoLinkedin, type DepsDoLinkedin } from '../../functions/competitor-sync/linkedin-posts.ts';
import { TregError } from '../../functions/_shared/treg.ts';
import type { LeituraDoLinkedin, LinkedinPost } from '../../functions/_shared/treg-linkedin.ts';

const post = (id: string, posted_at = '2026-11-20T12:00:00.000Z'): LinkedinPost => ({
  id,
  ids: [id],
  url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
  text: 'Um texto',
  posted_at,
  likes: 10,
  comments: 2,
  shares: 1,
  media_type: 'text',
  thumbnail_url: null,
});

const leitura = (posts: LinkedinPost[]): LeituraDoLinkedin => ({ posts, paginas: 1, incompleta: false, custo_usd: 0.0015 });

function deps(over: Partial<DepsDoLinkedin> & { guardado?: unknown } = {}) {
  const gravados: Array<{ key: string; value: unknown }> = [];
  const lidos: string[] = [];
  const d: DepsDoLinkedin = {
    token: () => Promise.resolve('tok'),
    lerGuardado: () => Promise.resolve(over.guardado ?? null),
    guardar: (key, value) => {
      gravados.push({ key, value });
      return Promise.resolve();
    },
    ler: (_t, slug) => {
      lidos.push(slug);
      return Promise.resolve(leitura([post('7508596155145043968')]));
    },
    now: () => new Date('2026-11-30T15:00:00.000Z'),
    ...over,
  };
  return { d, gravados, lidos };
}

Deno.test('lê pelo endereço do perfil e guarda na chave da conta', async () => {
  const { d, gravados, lidos } = deps();
  const r = await lerPostsDoLinkedin(d, {
    account_id: 'conta_123456',
    perfil: 'https://www.linkedin.com/in/maria-s/?utm=x',
  });
  assert(r.ok);
  assertEquals(lidos, ['maria-s']);
  assertEquals(gravados[0].key, 'linkedin_posts:conta_123456');
  assertEquals(r.leitura.perfil, 'maria-s');
  assertEquals(r.leitura.lido_em, '2026-11-30T15:00:00.000Z');
  assertEquals(r.leitura.posts.length, 1);
});

Deno.test('ler de novo sem endereço usa o perfil da leitura anterior', async () => {
  const { d, lidos } = deps({
    guardado: { perfil: 'joao', lido_em: '2026-11-01T00:00:00Z', posts: [] },
  });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456' });
  assert(r.ok);
  assertEquals(lidos, ['joao']);
});

Deno.test('sem endereço e sem leitura anterior: pede o perfil, sem gastar', async () => {
  const { d, lidos } = deps();
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456' });
  assertEquals(r.ok ? null : r.code, 'perfil_necessario');
  assertEquals(lidos, []);
});

Deno.test('endereço de empresa ou de outro site é recusado antes de gastar', async () => {
  for (const perfil of ['https://www.linkedin.com/company/acme/', 'https://evil.com/in/maria', 'linkedin.com/feed/update/1']) {
    const { d, lidos } = deps();
    const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456', perfil });
    assertEquals(r.ok ? null : r.code, 'perfil_invalido', perfil);
    assertEquals(lidos, []);
  }
});

Deno.test('conta inválida não vira chave', async () => {
  const { d } = deps();
  const r = await lerPostsDoLinkedin(d, { account_id: '../x', perfil: 'maria-s' });
  assertEquals(r.ok ? null : r.code, 'invalid_input');
});

Deno.test('sem Treg: diz para conectar e não lê', async () => {
  const { d, lidos } = deps({ token: () => Promise.resolve(null) });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456', perfil: 'maria-s' });
  assertEquals(r.ok ? null : r.code, 'treg_not_configured');
  assertEquals(lidos, []);
});

Deno.test('erro do Treg sobe com o motivo; token recusado não vira 401 da sessão', async () => {
  const { d, gravados } = deps({ ler: () => Promise.reject(new TregError(401, 'invalid_token')) });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456', perfil: 'maria-s' });
  assert(!r.ok);
  assertEquals(r.status, 400);
  assertEquals(r.code, 'treg_invalid_token');
  assertEquals(gravados.length, 0);
  const sem = deps({ ler: () => Promise.reject(new TregError(402, 'no_balance')) });
  const r2 = await lerPostsDoLinkedin(sem.d, { account_id: 'conta_123456', perfil: 'maria-s' });
  assertEquals(r2.ok ? null : [r2.status, r2.code], [402, 'treg_no_balance']);
});

Deno.test('leitura vazia não apaga a anterior', async () => {
  const { d, gravados } = deps({ ler: () => Promise.resolve(leitura([])) });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456', perfil: 'maria-s' });
  assertEquals(r.ok ? null : r.code, 'sem_posts');
  assertEquals(gravados.length, 0);
});

// ── O perfil sem perguntar (relato do Samuel, 30/11/2026) ───────────────────────

Deno.test('sem endereço e sem leitura anterior: lê o perfil da conta no Zernio', async () => {
  const pedidas: string[] = [];
  const { d, lidos, gravados } = deps({
    perfilDaConta: (id) => {
      pedidas.push(id);
      return Promise.resolve('samuel-fadanelli-746703177');
    },
  });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456', perfil: null });
  assert(r.ok);
  assertEquals(pedidas, ['conta_123456']);
  assertEquals(lidos, ['samuel-fadanelli-746703177']);
  assertEquals(r.leitura.perfil, 'samuel-fadanelli-746703177');
  assertEquals(gravados.length, 1);
});

Deno.test('a leitura anterior vem antes do Zernio (nem pergunta a ele)', async () => {
  let perguntou = false;
  const { d, lidos } = deps({
    guardado: { perfil: 'joao', lido_em: '2026-11-01T00:00:00Z', posts: [] },
    perfilDaConta: () => {
      perguntou = true;
      return Promise.resolve('outro');
    },
  });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456' });
  assert(r.ok);
  assertEquals(lidos, ['joao']);
  assertEquals(perguntou, false);
});

Deno.test('o endereço digitado vem antes de tudo', async () => {
  const { d, lidos } = deps({
    guardado: { perfil: 'joao', lido_em: '2026-11-01T00:00:00Z', posts: [] },
    perfilDaConta: () => Promise.resolve('outro'),
  });
  const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456', perfil: 'linkedin.com/in/maria-s' });
  assert(r.ok);
  assertEquals(lidos, ['maria-s']);
});

Deno.test('o Zernio sem o perfil, com perfil estranho ou fora do ar: pede o endereço, sem gastar', async () => {
  for (const perfilDaConta of [
    () => Promise.resolve(null),
    () => Promise.resolve('https://www.linkedin.com/company/acme/'),
    () => Promise.reject(new Error('Zernio respondeu 500')),
  ]) {
    const { d, lidos } = deps({ perfilDaConta });
    const r = await lerPostsDoLinkedin(d, { account_id: 'conta_123456' });
    assertEquals(r.ok ? null : [r.status, r.code], [400, 'perfil_necessario']);
    assertEquals(lidos, []);
  }
});
