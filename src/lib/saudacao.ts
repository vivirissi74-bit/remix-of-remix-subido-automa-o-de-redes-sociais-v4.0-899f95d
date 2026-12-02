/** Saudação do Início pela hora do dia (usada na tela e no carregamento dela). */
export function saudacao(now = new Date()): string {
  const h = now.getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
