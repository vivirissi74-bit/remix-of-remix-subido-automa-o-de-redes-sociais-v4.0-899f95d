// F1 de docs/plano-multicontas.md (22/11/2026): o Criar não lê a marca. Estes testes
// seguram os caminhos de texto sem marca: regras do produto, entrega do slide,
// `marca_ler` neutro e `carrossel_criar` sem exigir persona, bandeira nem regras.

import { assert, assertEquals } from 'jsr:@std/assert@1';

import { lerMarca, MARCA_NEUTRA } from '../../functions/_shared/assistant-tools.ts';
import { pecaSegueMarca, regrasDaEntrega, vozDaMarca } from '../../functions/_shared/editar-slide.ts';
import { lintText } from '../../functions/_shared/linter.ts';
import { carrosselCriar } from '../../functions/_shared/mcp-carrossel.ts';
import { pedidoPedeEmoji, regrasDoProduto } from '../../functions/_shared/seguir-marca.ts';
import { readFileSync } from 'node:fs';

/** Cliente que falha se alguém tocar numa tabela da marca. */
function clienteSemMarca(registro: string[] = [], linha: unknown = null) {
  const MARCA = ['brand_persona', 'brand_strategy', 'guardrails', 'brand_kit', 'editorial_state', 'piece_feedback'];
  const fim = { data: linha, error: null };
  // deno-lint-ignore no-explicit-any
  const cadeia: any = new Proxy(() => {}, {
    get: (_alvo, nome) => (nome === 'then' ? undefined : nome === 'maybeSingle' || nome === 'single' ? () => Promise.resolve(fim) : () => cadeia),
    apply: () => cadeia,
  });
  return {
    from(tabela: string) {
      registro.push(tabela);
      if (MARCA.includes(tabela)) throw new Error(`leu a tabela da marca: ${tabela}`);
      return cadeia;
    },
    rpc() {
      return Promise.resolve(fim);
    },
  };
}

Deno.test('regras do produto: nenhuma lista da marca, hashtag só em metadado, nota do adapter', () => {
  const r = regrasDoProduto('Escreva sobre juros compostos');
  assertEquals(r.banned_words, []);
  assertEquals(r.banned_ctas, []);
  assertEquals(r.allowed_ctas, []);
  assertEquals(r.banned_punctuation, []);
  assertEquals(r.channel_scope_overrides, {});
  assertEquals(r.approval_threshold.default, undefined);
  assertEquals(r.dosage_rules.hashtag_policy, 'metadata_only');
  assertEquals(r.dosage_rules.emoji_max, 0);
});

Deno.test('regras do produto: emoji conforme o pedido', () => {
  assertEquals(pedidoPedeEmoji('Post leve, use emojis'), true);
  assertEquals(pedidoPedeEmoji('com EMOJI no gancho'), true);
  assertEquals(pedidoPedeEmoji('sem emoji, por favor'), false);
  assertEquals(pedidoPedeEmoji('três erros de quem investe'), false);
  assertEquals(pedidoPedeEmoji(null), false);
  assert((regrasDoProduto('use emojis').dosage_rules.emoji_max ?? 0) > 0);
});

Deno.test('regras do produto: palavra que a marca proibia passa; hashtag no corpo não', () => {
  const regras = regrasDoProduto();
  const livre = lintText({ text: 'Resultado garantido em 30 dias, compre já.', guardrails: regras, channel_type: 'instagram_carousel' });
  assertEquals(livre.violations.filter((v) => v.rule === 'banned_words' || v.rule === 'banned_ctas'), []);
  const tag = lintText({ text: 'Veja isto #investimentos', guardrails: regras, channel_type: 'instagram_carousel' });
  assert(tag.violations.some((v) => v.rule === 'hashtag'));
  const emoji = lintText({ text: 'Bom dia 🚀', guardrails: regras, channel_type: 'instagram_carousel' });
  assert(emoji.violations.some((v) => v.rule === 'emoji'));
});

Deno.test('entrega do slide: regras do produto, sem voz e sem tocar nas tabelas da marca', async () => {
  const lidas: string[] = [];
  const service = clienteSemMarca(lidas);
  const { guardrails, lexico } = await regrasDaEntrega(service, true);
  assertEquals(guardrails, regrasDoProduto());
  assertEquals(lexico, undefined);
  assertEquals(await vozDaMarca(service), '');
  assertEquals(await pecaSegueMarca(service, { job_id: 'qualquer' }), false);
  assertEquals(lidas, []);
});

Deno.test('marca_ler: responde neutro, sem ler o banco', async () => {
  const resposta = await lerMarca(clienteSemMarca() as never);
  assertEquals(resposta, { marca: null, aviso: MARCA_NEUTRA });
  assert(MARCA_NEUTRA.includes('não usa marca'));
});

Deno.test('carrossel_criar: não exige persona, bandeira nem regras da marca', async () => {
  const lidas: string[] = [];
  // passa da conferência de marca de antes (e, desde a F3, sem olhar o canal) e para nos
  // problemas do texto (slides vazios), sem ler tabela da marca
  const resposta = await carrosselCriar(clienteSemMarca(lidas, { type: 'instagram_carousel' }) as never, {
    tema: 'Tema', legenda: 'Legenda curta.', cover: { headline: 'a **b**' }, slides: [],
  });
  assert(typeof resposta === 'object' && (resposta as { gravado?: boolean }).gravado === false, JSON.stringify(resposta));
  assert(!JSON.stringify(resposta).includes('persona'));
  assertEquals(lidas, []);
});

Deno.test('a saga não carrega a marca nem grava anti-repetição', () => {
  const saga = readFileSync(new URL('../../functions/_shared/saga.ts', import.meta.url), 'utf8');
  for (const proibido of ["'brand_persona'", "'brand_strategy'", "'brand_kit'", "from('guardrails')", 'editorial_state', 'append_editorial_use', 'piece_feedback']) {
    assert(!saga.includes(proibido), `saga.ts ainda cita ${proibido}`);
  }
  assert(saga.includes('regrasDoProduto([job.prompt'));
});

Deno.test('regras do produto: até 3 hashtags onde o canal libera', () => {
  const regras = regrasDoProduto();
  const tres = lintText({ text: 'Legenda #a1 #b2 #c3', guardrails: regras, channel_type: 'instagram_carousel', lint_overrides: { allow_hashtags: true } });
  assertEquals(tres.violations.filter((v) => v.rule === 'hashtag'), []);
  const quatro = lintText({ text: 'Legenda #a1 #b2 #c3 #d4', guardrails: regras, channel_type: 'instagram_carousel', lint_overrides: { allow_hashtags: true } });
  assertEquals(quatro.violations.filter((v) => v.rule === 'hashtag').map((v) => v.match), ['#d4']);
});

Deno.test('entrega: emoji conforme o pedido da edição', async () => {
  const { guardrails } = await regrasDaEntrega(clienteSemMarca(), false, 'coloque emojis na legenda');
  assert((guardrails.dosage_rules.emoji_max ?? 0) > 0);
});
