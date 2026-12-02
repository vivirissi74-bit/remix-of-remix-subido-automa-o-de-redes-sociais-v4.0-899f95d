// A frase sob a fala quando a cena refeita tem a mesma fala já narrada: vale a medida
// (a mesma que a trava "fala maior que a cena" e o servidor usam), não a estimativa. Sem
// isso a frase dizia "cabe" e a trava dizia "não cabe" (ou o contrário). Puro.

const segundosNaTela = (s: number) =>
  Number.isInteger(s) ? String(s) : s.toFixed(1).replace(".", ",");

/** "A fala narrada tem 4,8 s. Cabe nos 5 s da cena…" ou "…: não cabe nos 5 s da cena." */
export function dicaDaFalaMedida(falaS: number, seg: number): string {
  const s = segundosNaTela(falaS);
  if (falaS > seg) return `A fala narrada tem ${s} s: não cabe nos ${seg} s da cena.`;
  return `A fala narrada tem ${s} s. Cabe nos ${seg} s da cena, e a narração já feita é aproveitada.`;
}
