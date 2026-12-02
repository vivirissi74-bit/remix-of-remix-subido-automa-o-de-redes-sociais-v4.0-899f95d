// promptDaCena com o formato do vídeo (linha do tempo horizontal, fatia 3b): sem o campo, a saída
// é a de antes (conferido byte a byte no commit 1eccfbc); no '16:9', o "vertical" que a
// ficha e o adaptador escrevem vira "horizontal", e o texto da pessoa não muda. Arquivo de teste
// próprio para não mexer no prompt-de-cena_test.ts.
//   bunx deno test --allow-all supabase/tests/_shared/prompt-de-cena-formato_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import * as F from '../../functions/_shared/fichas-de-video.ts';
import { type ContextoDaCena, type PlanoDeCena, promptDaCena } from '../../functions/_shared/prompt-de-cena.ts';

const fichas = Object.entries(F).filter(([k]) => k.startsWith('FICHA_')) as [string, F.FichaDeVideo][];

const plano = (idx: number, acao: string): PlanoDeCena => ({
  idx, dur_s: 3, acao, sujeito: 'a woman', cenario: 'a vertical garden',
  descricao_completa: idx === 1 ? '' : 'A woman in a kitchen.', com_personagem: idx === 2, fala: 'Oi, tudo bem?',
});

function casos(): { chave: string; ficha: F.FichaDeVideo; planos: PlanoDeCena[]; ctx: ContextoDaCena }[] {
  const lista = [];
  for (const [nome, ficha] of fichas) {
    for (const n of [1, 3]) for (const comImagem of [true, false]) for (const calado of [true, false]) {
      const planos = Array.from({ length: n }, (_, i) =>
        plano(i + 1, i === 0 ? 'Um cachorro corre num jardim vertical, câmera sobe.' : 'Ela sorri e diz oi, tudo bem?'));
      lista.push({
        chave: `${nome}/${n}/${comImagem}/${calado}`, ficha, planos,
        ctx: { dur_s: 3 * n, comImagemInicial: comImagem, referencias: 1, elenco: 'one woman', look: 'warm light', calado, modelo: ficha.ids[0] },
      });
    }
  }
  return lista;
}

Deno.test('sem formato e com o vertical: o envio é o mesmo, em toda ficha', () => {
  // A igualdade com o envio de antes do campo `formato` foi conferida byte a byte no commit
  // 1eccfbc (120 envios). Não fica impressão congelada aqui: as fichas mudam com a pesquisa
  // de cada modelo, e a impressão quebraria a cada ajuste delas.
  const lista = casos();
  assert(lista.length >= 100);
  for (const { chave, ficha, planos, ctx } of lista) {
    const envio = promptDaCena(ficha, planos, ctx);
    assertEquals(promptDaCena(ficha, planos, { ...ctx, formato: '9:16' }), envio, chave);
    assertFalse(/\bhorizontal (?:shot|composition|video)\b/.test(envio.prompt), chave);
  }
});

Deno.test('horizontal: o "vertical" da ficha (Kling 4.0) e do cabeçalho de cortes vira "horizontal"; o da pessoa fica', () => {
  const kling = promptDaCena(F.FICHA_KLING_4, [plano(1, 'Um cachorro corre num jardim vertical.')], {
    dur_s: 5, comImagemInicial: true, referencias: 0, elenco: '', look: '', calado: false, formato: '16:9',
  });
  assertStringIncludes(kling.prompt, 'horizontal composition');
  // a linha de plano único não diz a proporção nem a duração (17/11/2026)
  assertStringIncludes(kling.prompt, 'One continuous shot. No cuts.');
  assertStringIncludes(kling.prompt, 'jardim vertical'); // o texto da pessoa não muda
  assertFalse(/\bvertical (?:shot|composition)\b/.test(kling.prompt));
  const cortes = promptDaCena(F.FICHA_GENERICA, [plano(1, 'Abre.'), plano(2, 'Fecha.')], {
    dur_s: 6, comImagemInicial: false, referencias: 0, elenco: '', look: '', calado: false, formato: '16:9',
  });
  assert(cortes.prompt.includes('horizontal video composed of 2 distinct scenes'), cortes.prompt);
});

// ── a proporção no texto do produto (17/11/2026) ─────────────────────────────

const PROPORCAO_EM_TEXTO = /\b(?:portrait|landscape)\b|9:16|16:9/i;

Deno.test('toda ficha: o prompt 16:9 nunca diz "vertical", o 9:16 nunca diz "horizontal"; nenhum diz retrato, paisagem ou a razão', () => {
  // texto neutro (sem palavra de proporção), em todo envio: linha do tempo e roteirista
  const neutro = (idx: number, pessoa: boolean): PlanoDeCena => ({
    idx, dur_s: 3, acao: idx === 1 ? 'A dog runs across the garden, the camera follows' : 'She opens the door and smiles',
    sujeito: 'a woman', cenario: 'a small garden', descricao_completa: idx === 1 ? '' : 'A woman in a kitchen.',
    com_personagem: pessoa, fala: '',
  });
  let envios = 0;
  for (const [nome, ficha] of fichas) {
    for (const n of [1, 3, 5]) for (const comImagem of [true, false]) for (const calado of [true, false]) {
      for (const pessoa of [true, false]) for (const textoDaPessoa of [true, false]) {
        const planos = Array.from({ length: n }, (_, i) => neutro(i + 1, pessoa));
        const ctx: ContextoDaCena = {
          dur_s: 3 * n, comImagemInicial: comImagem, referencias: 1, elenco: 'one woman', look: 'warm light', calado,
          textoDaPessoa,
        };
        const chave = `${nome}/${n}/${comImagem}/${calado}/${pessoa}/${textoDaPessoa}`;
        const vertical = promptDaCena(ficha, planos, { ...ctx, formato: '9:16' }).prompt;
        const horizontal = promptDaCena(ficha, planos, { ...ctx, formato: '16:9' }).prompt;
        assertFalse(/\bhorizontal\b/i.test(vertical), `${chave} · 9:16\n${vertical}`);
        assertFalse(/\bvertical\b/i.test(horizontal), `${chave} · 16:9\n${horizontal}`);
        assertFalse(PROPORCAO_EM_TEXTO.test(vertical) || PROPORCAO_EM_TEXTO.test(horizontal), chave);
        // sem formato, o envio é o do vertical
        assertEquals(promptDaCena(ficha, planos, ctx).prompt, vertical, chave);
        envios += 2;
      }
    }
  }
  assert(envios >= fichas.length * 3 * 2 * 2 * 2 * 2 * 2, String(envios));
});

Deno.test('toda ficha: o texto fixo que vai ao modelo não tem lacuna nem duração; só a âncora do Kling 4.0 diz a proporção', () => {
  for (const [nome, ficha] of fichas) {
    const fixos = [
      ficha.ancora_imagem ?? '', ficha.cortes.plano_unico, ficha.silencio, ...F.todasAsLinhasFixas(ficha),
      ficha.referencias?.papel.replaceAll('{n}', '2') ?? '',
    ];
    for (const texto of fixos) {
      assertFalse(/[{}]/.test(texto), `${nome}: lacuna em "${texto}"`);
      assertFalse(/\d+[- ]?(?:second|sec)s?\b/i.test(texto), `${nome}: duração em "${texto}"`);
      assertFalse(PROPORCAO_EM_TEXTO.test(texto) || /\bhorizontal\b/i.test(texto), `${nome}: "${texto}"`);
      if (/\bvertical\b/i.test(texto)) assertEquals(texto, F.FICHA_KLING_4.ancora_imagem, nome);
    }
  }
});
