import { useAutorizacoesDosApresentadores, useAvatars } from "@/hooks/use-avatars";
import { useIsAdmin } from "@/hooks/use-is-admin";
import type { Impedimento, ReferenciaDaCena } from "@/lib/linha-do-tempo";

/**
 * A foto de pessoa que não pode ir ao modelo agora: o apresentador saiu da lista ou não tem a
 * autorização registrada. Trava o Gerar na tela, com "Remover esta foto" (o servidor e o motor
 * conferem de novo). null = nada a travar, ou as listas ainda chegando.
 */
export function usePendenciaDasFotos(
  fotos: readonly ReferenciaDaCena[],
  ativo: boolean,
): Impedimento | null {
  const avatares = useAvatars("active");
  const autorizacoes = useAutorizacoesDosApresentadores();
  const { isAdmin } = useIsAdmin();
  if (!ativo || !avatares.data || !autorizacoes.data) return null;
  const i = fotos.findIndex(
    (f) =>
      f.papel === "pessoa" &&
      (!f.avatar_id ||
        !avatares.data.some((a) => a.id === f.avatar_id) ||
        !autorizacoes.data[f.avatar_id]),
  );
  if (i < 0) return null;
  const avatar = avatares.data.find((a) => a.id === fotos[i].avatar_id);
  return {
    codigo: "foto_sem_autorizacao",
    motivo: avatar
      ? isAdmin
        ? `A foto de ${avatar.name} precisa da autorização da pessoa: use “Registrar autorização”, logo abaixo das fotos.`
        : `A foto de ${avatar.name} precisa da autorização da pessoa, que só um administrador registra.`
      : "A foto de pessoa é de um apresentador que saiu da lista.",
    conserto: {
      rotulo: "Remover esta foto",
      muda: { referencias: fotos.filter((_, j) => j !== i) },
    },
  };
}
