// _shared/pedido-de-refazer.ts — o pedido de uma cena pronta é para REFAZER (gerar a
// cena de novo) e não para corrigir o clipe? A MESMA regra de `tipoDaCena`
// (src/lib/video-editor.ts): a tela decide Corrigir × Refazer pelo texto do campo, e
// o "Melhorar prompt" do refazer não pode tirar a palavra que a tela procura, senão o
// pedido de refazer vira correção. Um teste vitest (src/lib/video-editor.test.ts)
// trava os dois lados.
//
// Sem imports: puro.

/** "refaz", "faz de novo", "outra cena", "gera de novo", "recria", "do zero". */
export const QUER_REFAZER =
  /\b(refa(z|ça|zer|ca)|recri(a|ar|e)|(faz|faça|gera|gere|gerar|fazer)\s+(de\s+novo|outra)|outra\s+cena|cena\s+nova|nova\s+cena|do\s+zero)\b/i;

/** Como o texto do refazer começa (a instrução pede; o código garante). */
export const ABERTURA_DO_REFAZER = 'Refaz a cena';

export function pedeRefazer(texto: string): boolean {
  return QUER_REFAZER.test(texto);
}

/**
 * O pedido da pessoa era de refazer e o texto melhorado deixou de ser: volta a abertura
 * "Refaz a cena: ", com a maiúscula seguinte ajustada (sigla e nome ficam como estão).
 */
export function manterRefazer(original: string, melhorado: string): string {
  const texto = melhorado.trim();
  if (!pedeRefazer(original) || pedeRefazer(texto)) return texto;
  if (!texto) return `${ABERTURA_DO_REFAZER}.`;
  const resto = /^\p{Lu}\p{Ll}/u.test(texto) ? texto[0].toLowerCase() + texto.slice(1) : texto;
  return `${ABERTURA_DO_REFAZER}: ${resto}`;
}
