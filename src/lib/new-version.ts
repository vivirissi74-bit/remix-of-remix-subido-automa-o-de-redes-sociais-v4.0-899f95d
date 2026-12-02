// Versão nova no ar com a aba aberta: o site publicado troca o arquivo principal
// (assets/index-<hash>.js) a cada publicação, mas a aba aberta continua com o
// antigo e a pessoa vê uma tela que já mudou (visto em 11/11/2026: o Samuel não
// achava o cartão novo porque a aba dele era de antes da publicação).
// Estas funções são puras; quem consulta e avisa é `useNewVersionNotice`.

const MAIN_SCRIPT = /assets\/index-[A-Za-z0-9_-]+\.js/;

/** O arquivo principal citado num HTML (ou numa lista de endereços de script). */
export function mainScriptOf(html: string): string | null {
  return html.match(MAIN_SCRIPT)?.[0] ?? null;
}

/**
 * Há versão nova? Só afirma quando os dois lados são conhecidos e diferentes:
 * em desenvolvimento não há arquivo com hash, e uma resposta sem ele (erro,
 * página de manutenção) não é motivo para pedir recarga.
 */
export function isNewVersion(loaded: string | null, served: string | null): boolean {
  return Boolean(loaded && served && loaded !== served);
}
