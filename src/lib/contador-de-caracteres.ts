// ---------------------------------------------------------------------------
// O contador de caracteres dos campos de texto ("1.240 de 2.168"): um padrão só,
// usado pelo PromptField (a ideia do vídeo, o pedido da cena). Conta o texto que
// vai ao servidor, sem espaço nas pontas; no campo que corta no limite, conta como
// o `maxLength` (o texto cru). Perto do limite (90%) ele ganha peso;
// passou do limite, o número aparece como está: nada é cortado calado.
// ---------------------------------------------------------------------------

const NUMERO = new Intl.NumberFormat("pt-BR");

/** 2168 → "2.168" */
export const numeroPtBr = (n: number): string => NUMERO.format(n);

/** Quantos caracteres contam: o texto que vai, sem espaço nas pontas. */
export const caracteres = (texto: string): number => texto.trim().length;

export interface Contador {
  n: number;
  /** "1.240 de 2.168" */
  rotulo: string;
  /** a partir de 90% do limite */
  perto: boolean;
  passou: boolean;
}

/**
 * `cru`: conta o texto como está, com os espaços das pontas, como o `maxLength` do
 * campo conta (campo que corta no limite). Sem `cru`, conta o que vai ao servidor.
 */
export function contadorDeCaracteres(
  texto: string,
  max: number,
  { cru = false }: { cru?: boolean } = {},
): Contador {
  const n = cru ? texto.length : caracteres(texto);
  return {
    n,
    rotulo: `${numeroPtBr(n)} de ${numeroPtBr(max)}`,
    perto: n >= max * 0.9,
    passou: n > max,
  };
}
