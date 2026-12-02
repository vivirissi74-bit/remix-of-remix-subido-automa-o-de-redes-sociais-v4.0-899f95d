import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getFunctionError } from "@/lib/edge-functions";
import { ErroDaLeituraDoLinkedin } from "@/lib/posts-lidos-do-linkedin";
import { desempenhoKeys, postsDoLinkedinOpcoes } from "@/queries/desempenho";
import type { PostsDoLinkedinGuardados } from "../../supabase/functions/_shared/treg-linkedin";

/** Os posts do perfil do LinkedIn lidos pelo Treg (null enquanto não houve leitura). */
export function usePostsDoLinkedin(accountId: string | null, enabled = true) {
  return useQuery(postsDoLinkedinOpcoes(accountId, enabled));
}

/**
 * "Ler meus posts" (só administrador): competitor-sync lê todas as páginas pelo Treg
 * e grava; a tela passa a mostrar o resultado na hora, sem reler o banco. Só a consulta
 * dos posts lidos muda: as do Zernio (números da conta, posts, horário) ficam como estão,
 * sem gastar a cota de leituras. `perfil` só quando a pessoa digitou o endereço: sem ele,
 * o servidor usa o da leitura anterior ou o da conta no Zernio.
 */
export function useLerPostsDoLinkedin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      accountId: string;
      perfil: string | null;
    }): Promise<PostsDoLinkedinGuardados> => {
      const { data, error } = await supabase.functions.invoke("competitor-sync", {
        body: { action: "linkedin-posts", account_id: input.accountId, perfil: input.perfil },
      });
      if (error) {
        const falha = await getFunctionError(error, "Não deu para ler os posts do LinkedIn agora.");
        throw new ErroDaLeituraDoLinkedin(falha.message, falha.code);
      }
      return (data as { leitura: PostsDoLinkedinGuardados }).leitura;
    },
    onSuccess: (leitura, input) => {
      queryClient.setQueryData(desempenhoKeys.postsDoLinkedin(input.accountId), leitura);
    },
  });
}
