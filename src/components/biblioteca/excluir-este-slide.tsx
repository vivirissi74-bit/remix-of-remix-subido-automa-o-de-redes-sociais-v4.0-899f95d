import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ContentPiece } from "@/hooks/use-content-pieces";
import { usePublishedPost } from "@/hooks/use-published-posts";
import { useExcluirSlide } from "@/hooks/use-tirar-slide";
import { envioAberto, fraseSendoPublicada } from "@/lib/publicar-peca";
import { motivoParaNaoTirar } from "@/lib/tirar-slide";

// ---------------------------------------------------------------------------
// "Excluir este slide", logo abaixo da prévia da peça aberta (pedido do Samuel,
// 21/11/2026: ação é botão de verdade, à vista, com nome que diz o resultado).
// Tira o slide que está na prévia, sem confirmação, com "Desfazer" no aviso.
// Quando não pode, fica desabilitado com o motivo ao lado; não some.
// ---------------------------------------------------------------------------

export function ExcluirEsteSlide({
  piece,
  index,
  numero,
  admin,
  pausadoPor,
}: {
  piece: ContentPiece;
  /** número do slide na peça (adapted_content) */
  index: number;
  /** posição que a pessoa vê (1, 2, 3…) */
  numero: number;
  admin: boolean;
  /** trabalho da tela que o servidor ainda não marcou (mudança do slide, criação) */
  pausadoPor?: string;
}) {
  const { excluirSlide, pendente } = useExcluirSlide();
  const nome = piece.channel_type === "instagram_stories" ? "tela" : "slide";
  // a trava é do envio agendado de verdade, não da data do Calendário (mesma leitura da página)
  const envioQuery = usePublishedPost(piece.id);
  // agendado, enviando ou saindo agora: a mídia já foi (ou vai) ao Zernio. Publicar
  // agora em curso diz que está sendo publicado, não agendado (30/11/2026)
  const envioVivo = envioAberto(envioQuery.data);
  const pelaRegra =
    envioVivo === "publicando" && piece.status !== "published"
      ? fraseSendoPublicada(piece.channel_type)
      : motivoParaNaoTirar({ ...piece, envio_agendado: envioVivo === "agendado" }, admin);
  // sem saber do envio, não libera: lendo, espera; leitura falhou, diz o que fazer
  const motivo =
    pausadoPor ??
    pelaRegra ??
    (envioQuery.isSuccess
      ? null
      : envioQuery.isError
        ? "Não deu para conferir o envio desta peça. Recarregue a página e tente de novo."
        : "Conferindo o envio desta peça…");
  const bloqueado = Boolean(motivo) || pendente;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-busy={pendente}>
      <Button
        variant="outline"
        size="sm"
        disabled={bloqueado}
        onClick={() => void excluirSlide(piece, index, numero)}
        aria-describedby={motivo ? `motivo-excluir-${piece.id}` : undefined}
        data-testid="excluir-este-slide"
      >
        {pendente ? <Spinner /> : <Trash2 aria-hidden="true" />}
        {pendente ? "Excluindo…" : nome === "tela" ? "Excluir esta tela" : "Excluir este slide"}
      </Button>
      {motivo ? (
        <span id={`motivo-excluir-${piece.id}`} className="text-sm text-[var(--via-text-muted)]">
          {motivo}
        </span>
      ) : null}
    </div>
  );
}
