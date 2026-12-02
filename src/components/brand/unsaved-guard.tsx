import { useBlocker } from "@tanstack/react-router";
import { useEffect } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { marcarNaoSalvo } from "@/lib/unsaved";

// ---------------------------------------------------------------------------
// Alterações não salvas na Marca (Persona, Bandeira, Regras, Identidade
// visual): sair pelo menu ou recarregar apagava tudo sem aviso. Com alteração
// pendente, a navegação para e a pessoa escolhe: continuar editando ou sair e
// perder. Fechar ou recarregar a aba usa o aviso do próprio navegador.
// ---------------------------------------------------------------------------

export function UnsavedGuard({
  dirty,
  what,
}: {
  /** há alteração que ainda não foi salva */
  dirty: boolean;
  /** o que está sendo editado, com artigo: "da Persona", "das Regras da marca" */
  what: string;
}) {
  // o "Sair" do menu pergunta antes de encerrar a sessão (app-sidebar)
  useEffect(() => (dirty ? marcarNaoSalvo(what) : undefined), [dirty, what]);

  const blocker = useBlocker({
    // Sem sessão (expirou, ou a pessoa já confirmou o "Sair") o guard não barra a
    // ida ao login: barrar deixava a pessoa na área logada sem sessão.
    shouldBlockFn: async () => {
      if (!dirty) return false;
      const { data } = await supabase.auth.getSession();
      return Boolean(data.session);
    },
    enableBeforeUnload: () => dirty,
    disabled: !dirty,
    withResolver: true,
  });

  return (
    <AlertDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <AlertDialogContent data-testid="sair-sem-salvar">
        <AlertDialogHeader>
          <AlertDialogTitle>Sair sem salvar?</AlertDialogTitle>
          <AlertDialogDescription>
            As alterações {what} ainda não foram salvas e se perdem se você sair agora. Para
            guardar, continue editando e clique em “Salvar rascunho”.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => blocker.reset?.()}>
            Continuar editando
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => blocker.proceed?.()}>
            Sair e perder as alterações
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
