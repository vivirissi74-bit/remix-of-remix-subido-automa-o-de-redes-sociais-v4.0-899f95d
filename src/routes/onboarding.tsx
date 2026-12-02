import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { toast } from "@/lib/toast";

import { IntegrationModalHost } from "@/components/integration-grid";
import { SetupFlow } from "@/components/setup/setup-flow";
import { Skeleton } from "@/components/ui/skeleton";
import {
  clampSetupStep,
  fetchOnboardingProgress,
  onboardingLiberado,
  useOnboardingProgress,
  useUpdateOnboarding,
  SETUP_FLOW_LAST_STEP,
} from "@/hooks/use-onboarding";
import { useConnectionRefresh } from "@/hooks/use-connection-refresh";
import { fetchIsAdmin, requireSession } from "@/lib/auth";
import { AuthPending } from "@/components/auth/auth-shell";

// ---------------------------------------------------------------------------
// /onboarding — layout próprio (sem sidebar): o modal `SetupFlow` por cima de um
// fundo simples. App neutro (F4, 22/11/2026): Conexões → Criar → Publicar, sem
// leitura da marca (estado em app_settings.onboarding.setup_step). O onboarding
// manual de 9 passos saiu da rota: quem parou no meio dele entra no app
// (`onboardingLiberado`), sem renumerar o `current_step`. Fechar o fluxo grava
// `completed`.
// ?preview=1 abre o fluxo em modo visual (nada é gravado; sem redirect de
// onboarding concluído) — serve para conferir a tela numa instância pronta.
// Guard: sessão + admin; onboarding concluído redireciona para o app.
// ---------------------------------------------------------------------------

interface OnboardingSearch {
  /** Legado: "manual" abria os 9 passos. Desde a F4 é aceito e ignorado (links antigos). */
  modo?: "manual" | "auto";
  preview?: boolean;
  /** Só com `preview`: passo do fluxo em que o modal abre (1–6). */
  passo?: number;
}

export const Route = createFileRoute("/onboarding")({
  validateSearch: (search: Record<string, unknown>): OnboardingSearch => ({
    ...(search.modo === "manual" || search.modo === "auto" ? { modo: search.modo } : {}),
    ...(search.preview === true || search.preview === 1 || search.preview === "1"
      ? { preview: true }
      : {}),
    ...(typeof search.passo === "number" && search.passo >= 1 && search.passo <= 5
      ? { passo: search.passo }
      : {}),
  }),
  // sessão só existe no navegador: ver o comentário em routes/_app.tsx
  ssr: false,
  pendingComponent: AuthPending,
  beforeLoad: async ({ location, search }) => {
    await requireSession(location.href);
    const isAdmin = await fetchIsAdmin();
    if (!isAdmin) {
      // Usuário comum não configura a instância — o app segue normal para ele.
      throw redirect({ to: "/" });
    }
    if (search.preview) return;
    const onboarding = await fetchOnboardingProgress();
    // A leitura da marca marca o onboarding como concluído, mas o fluxo ainda
    // tem Criar e Publicar: recarregar no meio não pode jogar a pessoa no Início
    // (revisão de 11/11/2026). Sai daqui só quem terminou o fluxo (passo 5) ou
    // é de instância antiga, sem o ponteiro do fluxo.
    const midFlow = onboarding.setup_step !== null && onboarding.setup_step < SETUP_FLOW_LAST_STEP;
    // instância antiga (mínimo viável) ou no meio do manual: o app abre direto
    if (onboarding.unknown) return;
    if (onboardingLiberado(onboarding) && !(onboarding.completed && midFlow)) {
      throw redirect({ to: "/" });
    }
  },
  component: OnboardingPage,
});

function OnboardingPage() {
  // o onboarding fica fora da área logada (`_app`): sem isto, conectar o Claude ou
  // uma conta em outra aba e voltar deixava o passo Conexões com o estado de antes
  useConnectionRefresh();
  const navigate = useNavigate();
  const { preview, passo } = Route.useSearch();
  const { isLoading } = useOnboardingProgress();
  const updateOnboarding = useUpdateOnboarding();

  if (isLoading) {
    return <OnboardingSkeleton />;
  }

  // Fechar ou "Deixar para depois" conclui a configuração (nada aqui é obrigatório)
  // e leva ao app. Sem gravar, o app mandaria a pessoa de volta para cá.
  const fechar = async () => {
    if (!preview) {
      try {
        await updateOnboarding.mutateAsync({ completed: true, setup_step: SETUP_FLOW_LAST_STEP });
      } catch (error) {
        toast.error("Não foi possível salvar a configuração", {
          description: error instanceof Error ? error.message : undefined,
        });
        return;
      }
    }
    void navigate({ to: "/" });
  };

  return (
    <>
      {/* a janela de conexão aberta por openIntegration (trava do Publicar, Criar
          vídeo) só existe onde há um host: /onboarding fica fora de _app. */}
      <IntegrationModalHost />
      <SetupBackdrop>
        <SetupFlow
          open
          preview={preview}
          initialStep={preview && passo ? clampSetupStep(passo) : undefined}
          dismissible
          onOpenChange={(open) => {
            if (!open) void fechar();
          }}
        />
      </SetupBackdrop>
    </>
  );
}

/** Fundo do fluxo único: logo e uma frase; o modal faz o resto. */
function SetupBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center">
      <img src="/brand/subido-ai-positivo.svg" alt="Subido AI" className="h-7 w-auto dark:hidden" />
      <img
        src="/brand/subido-ai-negativo.svg"
        alt="Subido AI"
        className="hidden h-7 w-auto dark:block"
      />
      <p className="max-w-sm text-sm text-[var(--via-text-muted)]">
        Três passos: as conexões, a primeira peça e a publicação.
      </p>
      {children}
    </div>
  );
}

function OnboardingSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-6 py-16">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
