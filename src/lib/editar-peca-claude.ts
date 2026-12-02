// Editar a peça com o Claude da pessoa (22/11/2026): as frases da faixa do topo
// da peça (src/components/biblioteca/editar-com-claude.tsx). Puro, com teste.

const COM_SLIDES = ["instagram_carousel", "instagram_stories"];

/** O que pedir ao Claude, pelo formato da peça. */
export function oQuePedir(canal: string): string {
  if (COM_SLIDES.includes(canal)) return "troque as imagens ou adicione movimento";
  if (canal === "instagram_post") return "troque a imagem ou mude o texto";
  return "mude o texto ou a legenda";
}

/**
 * Por que o Claude não muda a peça agora (null = muda). Mesma regra do conector.
 * `publicando`: o envio está saindo agora (publicar agora), não agendado.
 */
export function travaDoClaude(
  status: string,
  agendada: boolean,
  publicando = false,
): string | null {
  if (status === "published") return "Publicada";
  if (status === "rejected" || status === "archived") return "Rejeitada ou arquivada";
  if (publicando) return "Publicando";
  if (agendada) return "Agendada";
  return null;
}

// ── "O Claude não respondeu? Conectar de novo" (24/11/2026) ─────────────────
// O claude.ai não avisa o app quando a pessoa remove o conector. O botão de
// conectar de novo ficava sempre à vista e aparecia logo depois de o Claude
// entregar uma versão (relato do Samuel: "claude conectado e mesmo assim aparece
// o botão de conectar"). Agora ele só aparece com sinal de que o conector caiu.

/** Sem nenhum uso do conector há mais que isto, a faixa oferece conectar de novo (3 dias). */
export const CONECTOR_PARADO_MS = 3 * 24 * 3600_000;
/** Uso há menos que isto: o conector está em uso, e o botão nunca aparece (10 min). */
export const CONECTOR_EM_USO_MS = 10 * 60_000;
/** Pedido ao Claude desta peça sem ser atendido há mais que isto (10 min). */
export const PEDIDO_SEM_RESPOSTA_MS = 10 * 60_000;

const quando = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/**
 * A faixa da peça mostra "Conectar de novo"? Sinais (sem tabela nova): o último
 * uso do conector (`mcp_tokens.last_used_at`, gravado pelo mcp-server a cada
 * chamada), a última versão que o Claude entregou nesta peça, o Claude editando
 * agora e o pedido ao Claude desta peça (`pedido_claude`). Aparece só se: o pedido
 * espera há mais de PEDIDO_SEM_RESPOSTA_MS sem ser pego e o conector não foi usado
 * desde ele; ou o conector nunca foi usado; ou não é usado há mais de
 * CONECTOR_PARADO_MS. Nunca com o Claude editando ou com uso há pouco; sem saber
 * o último uso (leitura carregando ou falhou), não aparece.
 */
export function mostrarConectarDeNovo(p: {
  /** o último uso do conector: ISO; null = nunca usado; undefined = não se sabe */
  ultimoUso: string | null | undefined;
  editando: boolean;
  /** a última versão que o Claude entregou nesta peça (ISO) */
  ultimaVersaoDoClaude?: string | null;
  /** o pedido ao Claude desta peça: quando foi feito e se o Claude já pegou */
  pedido?: { em: string | null; pego: boolean } | null;
  agora?: number;
}): boolean {
  const agora = p.agora ?? Date.now();
  if (p.editando || p.ultimoUso === undefined) return false;
  const usos = [quando(p.ultimoUso), quando(p.ultimaVersaoDoClaude)].filter(Number.isFinite);
  const ultimo = usos.length ? Math.max(...usos) : null;
  if (ultimo !== null && agora - ultimo < CONECTOR_EM_USO_MS) return false;
  const pedidoEm = quando(p.pedido?.em);
  if (
    p.pedido &&
    !p.pedido.pego &&
    Number.isFinite(pedidoEm) &&
    agora - pedidoEm > PEDIDO_SEM_RESPOSTA_MS &&
    (ultimo === null || ultimo < pedidoEm)
  ) {
    return true;
  }
  if (ultimo === null) return true;
  return agora - ultimo > CONECTOR_PARADO_MS;
}
