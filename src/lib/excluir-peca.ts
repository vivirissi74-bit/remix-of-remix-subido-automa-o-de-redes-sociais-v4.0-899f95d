import { quantosSlides } from "@/lib/tirar-slide";

// ---------------------------------------------------------------------------
// O que a tela diz ao excluir a peça inteira, igual no card da Biblioteca e na
// página da peça: o botão, o título e o efeito concreto do ConfirmDialog.
// ---------------------------------------------------------------------------

export interface ExclusaoDaPeca {
  /** botão da página da peça */
  botao: string;
  titulo: string;
  descricao: string;
  /** botão do diálogo, verbo + objeto */
  confirmLabel: string;
}

export function exclusaoDaPeca(
  peca: { channel_type: string; adapted_content: unknown; status: string },
  /**
   * `agendada`: há envio agendado ao Zernio. "talvez": quem chama não lê o envio (o card
   * da Biblioteca, com data no Calendário); a frase não afirma o que não sabe (23/11/2026).
   */
  opcoes: { agendada: boolean | "talvez" },
): ExclusaoDaPeca {
  const n = quantosSlides(peca.channel_type, peca.adapted_content);
  const antes =
    opcoes.agendada === "talvez"
      ? "Se houver envio agendado, ele é cancelado antes. "
      : opcoes.agendada
        ? "O envio agendado é cancelado antes. "
        : "";
  const depois =
    " Não dá para desfazer." + (peca.status === "published" ? " O post continua na rede." : "");
  switch (peca.channel_type) {
    case "instagram_carousel":
      return {
        botao: "Excluir carrossel inteiro",
        titulo: "Excluir este carrossel inteiro?",
        descricao: `${antes}Os ${n} slides e os arquivos saem da Biblioteca.${depois}`,
        confirmLabel: "Excluir carrossel",
      };
    case "instagram_stories":
      return {
        botao: "Excluir stories inteiros",
        titulo: "Excluir estes stories inteiros?",
        descricao: `${antes}As ${n} telas e os arquivos saem da Biblioteca.${depois}`,
        confirmLabel: "Excluir stories",
      };
    case "instagram_post":
      return {
        botao: "Excluir post",
        titulo: "Excluir este post?",
        descricao: `${antes}O post e os arquivos saem da Biblioteca.${depois}`,
        confirmLabel: "Excluir post",
      };
    default:
      return {
        botao: "Excluir peça",
        titulo: "Excluir esta peça?",
        descricao: `${antes}A peça e os arquivos saem da Biblioteca.${depois}`,
        confirmLabel: "Excluir peça",
      };
  }
}
