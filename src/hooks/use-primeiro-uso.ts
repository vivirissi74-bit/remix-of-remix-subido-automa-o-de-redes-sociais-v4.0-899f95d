// Estado do vídeo de primeiro uso de uma ferramenta (docs/videos-primeiro-uso.md,
// seção 2). Junta os sinais e pergunta à regra pura (`lib/tutoriais-primeiro-uso`):
// - papel: `useIsAdmin` (o mesmo que esconde Ajustes);
// - "já usou": contagem por `created_by` em `reference_models` (V1) ou
//   `director_jobs` (V2), sem tabela nova;
// - "já viu": `user_metadata.tutorial_<chave>` do Supabase Auth, por usuário, sem
//   migration (o remix do zero nasce sem usuários e sem marca). Lido do servidor
//   (`getUser`) junto com a contagem: a sessão guardada em outro aparelho pode
//   trazer o metadado de antes, e o vídeo abriria de novo.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useCallback, useState } from "react";

import { useIsAdmin } from "@/hooks/use-is-admin";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import {
  dadoDoVisto,
  ehRotaDeEntrada,
  lerVisto,
  mostrarSozinho,
  type ChaveDoTutorial,
  type MarcaDoTutorial,
} from "@/lib/tutoriais-primeiro-uso";
import { ROTEIROS, videoDoPrimeiroUso } from "@/lib/primeiro-uso-roteiros";

const TABELA_DO_USO: Record<ChaveDoTutorial, "reference_models" | "director_jobs"> = {
  "modelo-de-referencia": "reference_models",
  "video-com-ia": "director_jobs",
};

/**
 * Fechados nesta aba. Se a gravação do metadado falhar, o vídeo não volta a
 * abrir enquanto a aba estiver aberta (um modal que reaparece é pior que um que
 * não abre).
 */
const fechadosNestaAba = new Set<string>();

/** Os dois sinais do servidor. Erro em qualquer um: a consulta falha e o vídeo não abre. */
/**
 * O MP4 está no ar? Sem ele, o modal abriria com erro e, ao fechar, gravaria o
 * visto: o admin perderia o vídeo para sempre (ex.: código no ar antes do render).
 */
async function videoNoAr(chave: ChaveDoTutorial): Promise<boolean> {
  try {
    const resposta = await fetch(videoDoPrimeiroUso(ROTEIROS[chave].arquivo), { method: "HEAD" });
    // a hospedagem devolve o index.html no lugar de arquivo que não existe
    return resposta.ok && (resposta.headers.get("content-type") ?? "").startsWith("video/");
  } catch {
    return false;
  }
}

async function lerSinais(
  chave: ChaveDoTutorial,
  userId: string,
): Promise<{ usou: boolean; visto: boolean }> {
  const [contagem, usuario, noAr] = await Promise.all([
    supabase
      .from(TABELA_DO_USO[chave])
      .select("id", { count: "exact", head: true })
      .eq("created_by", userId),
    supabase.auth.getUser(),
    videoNoAr(chave),
  ]);
  if (contagem.error) throw contagem.error;
  if (usuario.error || !usuario.data.user) throw usuario.error ?? new Error("sem usuário");
  if (!noAr) throw new Error("o vídeo de primeiro uso ainda não está no ar");
  return {
    usou: (contagem.count ?? 0) > 0,
    visto: lerVisto(usuario.data.user.user_metadata, chave) !== null,
  };
}

export interface PrimeiroUso {
  /** o vídeo abre sozinho agora */
  mostrar: boolean;
  /** fechar de qualquer jeito (X, Esc, Pular, ação do rodapé) grava `visto_em` */
  marcarVisto: (como: MarcaDoTutorial["como"]) => Promise<void>;
}

export function usePrimeiroUso(chave: ChaveDoTutorial): PrimeiroUso {
  const { user } = useSession();
  const { isAdmin, isLoading: papelCarregando } = useIsAdmin();
  const { pathname } = useLocation();
  const [, setFechouAgora] = useState(0);
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;

  const sinais = useQuery({
    queryKey: ["primeiro-uso", chave, userId],
    queryFn: () => lerSinais(chave, userId!),
    // só o admin vê o vídeo, e só na tela de entrada: fora dela, nem a contagem
    enabled: Boolean(userId) && isAdmin && ehRotaDeEntrada(chave, pathname),
    // relida a cada montagem: quem acabou de criar um modelo ou vídeo já "usou"
    staleTime: 0,
    refetchOnMount: "always",
    retry: 1,
  });

  // enquanto relê, o que está em cache pode estar velho: não abre até a resposta nova
  const pronto = sinais.isSuccess && !sinais.isFetching;
  const fechado = userId ? fechadosNestaAba.has(`${userId}:${chave}`) : false;

  const mostrar =
    !fechado &&
    mostrarSozinho(chave, {
      logado: Boolean(userId),
      admin: papelCarregando ? undefined : isAdmin,
      usou: pronto ? sinais.data.usou : undefined,
      visto: pronto ? sinais.data.visto : undefined,
      caminho: pathname,
    });

  const marcarVisto = useCallback(
    async (como: MarcaDoTutorial["como"]) => {
      if (!userId) return;
      fechadosNestaAba.add(`${userId}:${chave}`);
      setFechouAgora((n) => n + 1);
      // só a chave deste vídeo: o Auth mescla as chaves de primeiro nível
      const { error } = await supabase.auth.updateUser({ data: dadoDoVisto(chave, como) });
      // a sessão nova chega pelo onAuthStateChange (USER_UPDATED); sem gravar,
      // o vídeo fica fechado nesta aba e não incomoda com erro
      if (error) console.warn("Não deu para guardar o vídeo de primeiro uso como visto", error);
      else void queryClient.invalidateQueries({ queryKey: ["primeiro-uso", chave, userId] });
    },
    [chave, userId, queryClient],
  );

  return { mostrar, marcarVisto };
}
