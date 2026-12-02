import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";

import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import {
  comDesenhoNosSlides,
  invalidatePieces,
  type ContentPiece,
} from "@/hooks/use-content-pieces";
import { motivoParaNaoGravar, PECA_MUDOU, tirarSlide } from "@/lib/tirar-slide";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// Excluir um slide (X sobre o slide na capa da Biblioteca). Ação barata e
// reversível: sem confirmação, com "Desfazer" no toast. Grava o adapted_content
// inteiro só se a peça não mudou desde a leitura (updated_at igual): uma escrita
// do servidor no meio (foto, edição de slide) não é atropelada; a tela pede para
// tentar de novo. O banco já barra quem não é admin em peça aprovada.
// ---------------------------------------------------------------------------

export interface SlideTirado {
  pieceId: string;
  /** adapted_content de antes, para o Desfazer */
  anterior: unknown;
  /** core_content de antes, quando as pendências "Slide N" mudaram (null: não mudou) */
  coreAnterior: unknown;
  /** carimbo da peça depois da exclusão: o Desfazer só vale sobre ela */
  depois: string;
  restantes: number;
}

const MUDOU = PECA_MUDOU;

const ENVIO_ABERTO =
  "O envio desta peça para a rede está em andamento. Espere terminar para mudar os slides.";

async function gravarSeIgual(
  pieceId: string,
  adapted: unknown,
  carimbo: string,
  core: unknown = null,
): Promise<string> {
  const { data, error } = await supabase
    .from("content_pieces")
    .update(
      core
        ? { adapted_content: adapted as Json, core_content: core as Json }
        : { adapted_content: adapted as Json },
    )
    .eq("id", pieceId)
    .eq("updated_at", carimbo)
    .select("updated_at");
  if (error) throw new Error(error.message);
  const linha = (data ?? [])[0] as { updated_at?: string } | undefined;
  if (!linha?.updated_at) throw new Error(MUDOU);
  return linha.updated_at;
}

export function useTirarSlide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      piece,
      index,
    }: {
      piece: Pick<
        ContentPiece,
        "id" | "channel_type" | "adapted_content" | "core_content" | "updated_at"
      >;
      index: number;
    }): Promise<SlideTirado> => {
      const r = tirarSlide(
        piece.channel_type,
        piece.adapted_content,
        index,
        Date.now(),
        piece.core_content,
      );
      if (!r.ok) throw new Error(r.motivo);
      // "Publicar agora" deixa a peça aprovada sem data enquanto envia: a mídia
      // já está indo para a rede, então os slides não mudam nesse meio tempo.
      // A peça viva vem junto: o conteúdo recebido tem de ser o dela (vendo outra
      // versão, a tela tem o conteúdo da versão vista com o carimbo da viva).
      const [envioLido, vivaLida] = await Promise.all([
        supabase
          .from("published_posts")
          .select("id")
          .eq("piece_id", piece.id)
          .in("status", ["pending", "scheduled", "publishing"])
          .limit(1),
        supabase
          .from("content_pieces")
          .select("adapted_content, updated_at")
          .eq("id", piece.id)
          .maybeSingle(),
      ]);
      if (envioLido.error) throw new Error(envioLido.error.message);
      if ((envioLido.data ?? []).length > 0) throw new Error(ENVIO_ABERTO);
      if (vivaLida.error) throw new Error(vivaLida.error.message);
      if (!vivaLida.data) throw new Error("Esta peça não existe mais. Volte para a Biblioteca.");
      // a peça da tela tem camadas e slide-imagem postos nos slides: a viva, também
      const motivo = motivoParaNaoGravar(piece, comDesenhoNosSlides(vivaLida.data));
      if (motivo) throw new Error(motivo);
      const depois = await gravarSeIgual(piece.id, r.adapted, piece.updated_at, r.core);
      return {
        pieceId: piece.id,
        anterior: piece.adapted_content,
        coreAnterior: r.core ? piece.core_content : null,
        depois,
        restantes: r.restantes,
      };
    },
    // espera a lista reler: a capa já aparece sem o slide quando o toast sai
    onSettled: (_r, _e, { piece }) => {
      invalidatePieces(queryClient, piece.id);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pieces"] }),
        queryClient.invalidateQueries({ queryKey: ["piece", piece.id] }),
      ]);
    },
  });
}

export function useDesfazerSlide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (tirado: SlideTirado): Promise<void> => {
      try {
        await gravarSeIgual(tirado.pieceId, tirado.anterior, tirado.depois, tirado.coreAnterior);
      } catch (error) {
        if (error instanceof Error && error.message === MUDOU) {
          throw new Error(
            "Não dá mais para desfazer: a peça mudou depois. Abra a peça para refazer o slide.",
          );
        }
        throw error;
      }
    },
    onSettled: (_r, _e, tirado) => {
      invalidatePieces(queryClient, tirado.pieceId);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pieces"] }),
        queryClient.invalidateQueries({ queryKey: ["piece", tirado.pieceId] }),
      ]);
    },
  });
}

/**
 * Tirar um slide com o aviso e o "Desfazer" (o mesmo no X do card e no botão da
 * página da peça). O aviso de antes fecha ao tirar outro: o Desfazer dele já não
 * vale sobre a peça nova.
 */
export function useExcluirSlide() {
  const tirar = useTirarSlide();
  const desfazer = useDesfazerSlide();
  const ultimoToast = useRef<string | number | null>(null);

  const desfazerSlide = async (tirado: SlideTirado, nome: string) => {
    try {
      await desfazer.mutateAsync(tirado);
      ultimoToast.current = null;
      toast.success(nome === "tela" ? "A tela voltou" : "O slide voltou");
    } catch (cause) {
      toast.error("Não foi possível desfazer", {
        description: cause instanceof Error ? cause.message : undefined,
      });
    }
  };

  const excluirSlide = async (
    piece: Parameters<typeof tirar.mutateAsync>[0]["piece"],
    index: number,
    numero: number,
  ): Promise<boolean> => {
    const nome = piece.channel_type === "instagram_stories" ? "tela" : "slide";
    try {
      const tirado = await tirar.mutateAsync({ piece, index });
      if (ultimoToast.current !== null) toast.dismiss(ultimoToast.current);
      ultimoToast.current = toast.success(
        nome === "tela" ? `Tela ${numero} excluída` : `Slide ${numero} excluído`,
        {
          description: `Ficaram ${tirado.restantes}. As artes finais são refeitas ao publicar.`,
          action: { label: "Desfazer", onClick: () => void desfazerSlide(tirado, nome) },
        },
      );
      return true;
    } catch (cause) {
      toast.error(`Não foi possível excluir o ${nome}`, {
        description: cause instanceof Error ? cause.message : undefined,
      });
      return false;
    }
  };

  return { excluirSlide, pendente: tirar.isPending || desfazer.isPending };
}
