// A aba da autorização (conectar uma conta no Zernio, T5 da revisão de 23/11/2026).
//
// `window.open(url, "_blank", "noopener")` devolve null pela especificação do HTML
// (com noopener, os passos de abrir janela terminam em "return null"), mesmo com a
// aba aberta: a tela dizia sempre "O navegador bloqueou a aba". E o endereço só
// chega depois de uma ida ao servidor, fora do gesto do clique, quando o bloqueador
// de pop-up pode barrar de verdade. Aqui a aba abre no próprio clique, em branco,
// sem ligação com esta (opener = null, o mesmo efeito do noopener) e, quando o
// endereço chega, vai para ele. A volta (/conectado) avisa esta aba pelo
// BroadcastChannel, sem precisar do opener.

type Abrir = (url?: string, alvo?: string, recursos?: string) => Window | null;

/**
 * Abre a aba no clique, em branco, sem ligação com esta. null = o navegador
 * bloqueou. A aba diz que está abrindo (a ida ao servidor leva um instante).
 */
export function abrirAbaEmBranco(abrir: Abrir = (...a) => window.open(...a)): Window | null {
  const aba = abrir("about:blank", "_blank");
  if (!aba) return null;
  try {
    aba.opener = null;
  } catch {
    // navegador que não deixa trocar: a aba segue, e a volta não usa o opener
  }
  try {
    aba.document.title = "Abrindo a autorização…";
    aba.document.body.textContent = "Abrindo a autorização…";
  } catch {
    // sem acesso à página em branco: ela só fica sem a frase
  }
  return aba;
}

export type AbaDaAutorizacao = "aberta" | "bloqueada" | "fechada";

/**
 * Leva a aba aberta no clique ao endereço da autorização, sem deixar a página em
 * branco no histórico. "bloqueada" = o navegador não abriu a aba; "fechada" = a
 * pessoa fechou antes de o endereço chegar.
 */
export function levarAbaPara(aba: Window | null, url: string): AbaDaAutorizacao {
  if (!aba) return "bloqueada";
  if (aba.closed) return "fechada";
  try {
    aba.location.replace(url);
    return "aberta";
  } catch {
    // não deu para levar a aba ao endereço: ela não fica órfã em "Abrindo…"
    try {
      aba.close();
    } catch {
      // segue: o toast oferece o Abrir
    }
    return "fechada";
  }
}
