// Editar a peça pelo Claude da pessoa (22/11/2026, desenho em
// docs/prototipos/editar-peca-claude.html): as ações da tela.
// - "Usar a versão N": ação `versao` do edit-slide (a regra das versões é a
//   mesma do conector: supabase/functions/_shared/versoes-da-peca.ts).
// - Links dos slides com movimento (MP4 no bucket renders).
// - O vídeo "Como pedir ao seu Claude para editar uma peça": aparece uma vez,
//   na primeira conexão feita pela peça. O "já viu" fica no user_metadata do
//   Supabase Auth, por usuário, como os vídeos de primeiro uso (sem migration).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { supabase } from "@/integrations/supabase/client";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import { pecasKeys } from "@/queries/pecas";

export function useUsarVersao(pieceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (versaoId: string) => {
      const { error } = await supabase.functions.invoke("edit-slide", {
        body: { action: "versao", piece_id: pieceId, versao_id: versaoId },
      });
      if (error)
        throw new Error(await getFunctionErrorMessage(error, "Não deu para trocar a versão."));
      // a troca só termina com a peça nova já lida: senão a prévia sai da versão escolhida,
      // mostra a antiga em uso por um segundo e só depois a nova (o "pisca" do TESTE 2, 23/11)
      // O Realtime da peça também relê e pode cancelar esta leitura: a espera só acaba
      // quando a peça na tela já está na versão escolhida (ou no prazo, sem travar o botão).
      const chave = pecasKeys.item(pieceId);
      const emUsoNaTela = () =>
        (
          queryClient.getQueryData<{ adapted_content?: { versao_em_uso?: unknown } } | null>(chave)
            ?.adapted_content as { versao_em_uso?: unknown } | undefined
        )?.versao_em_uso;
      const limite = Date.now() + 8_000;
      while (emUsoNaTela() !== versaoId && Date.now() < limite) {
        await queryClient.refetchQueries({ queryKey: chave }, { cancelRefetch: false });
        if (emUsoNaTela() !== versaoId) await new Promise((r) => setTimeout(r, 300));
      }
      // passou do prazo (ou outra troca chegou no meio): a peça é relida de novo por trás
      if (emUsoNaTela() !== versaoId) void queryClient.invalidateQueries({ queryKey: chave });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.todas() });
    },
    // a troca falhou: a tela relê a peça para mostrar a versão em uso de agora
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: pecasKeys.item(pieceId) });
    },
  });
}

/** Links assinados (1 h) dos arquivos da peça, na ordem pedida; caminho sem link fica null. */
export function useArquivosDaPeca(paths: readonly string[]) {
  return useQuery({
    queryKey: pecasKeys.arquivos(paths),
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async (): Promise<Record<string, string>> => {
      const { data, error } = await supabase.storage
        .from("renders")
        .createSignedUrls([...paths], 3600);
      if (error) throw error;
      const out: Record<string, string> = {};
      for (const item of data ?? [])
        if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
      return out;
    },
  });
}

const CHAVE_DO_VIDEO = "tutorial_editar-peca-claude";

/**
 * O vídeo de como pedir a edição: `jaViu()` lê do servidor (sessão de outro
 * aparelho pode trazer o metadado velho); qualquer erro conta como visto
 * (um modal que reaparece é pior que um que não abre). `marcarVisto` grava.
 */
export function useVideoEditarPeca() {
  const jaViu = useCallback(async (): Promise<boolean> => {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return true;
      const marca = (data.user.user_metadata as Record<string, unknown> | null)?.[CHAVE_DO_VIDEO];
      return Boolean(
        marca && typeof marca === "object" && (marca as { visto_em?: unknown }).visto_em,
      );
    } catch {
      return true;
    }
  }, []);
  const marcarVisto = useCallback(async (como: "assistiu" | "pulou") => {
    try {
      await supabase.auth.updateUser({
        data: { [CHAVE_DO_VIDEO]: { visto_em: new Date().toISOString(), como } },
      });
    } catch {
      // sem gravar, o vídeo pode voltar uma vez em outra conexão: não trava a tela
    }
  }, []);
  return { jaViu, marcarVisto };
}
