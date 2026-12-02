import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { jobTitle } from "@/components/video/job-cover";
import { kickDirector } from "@/hooks/use-director-jobs";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useVideosParados } from "@/hooks/use-rotinas";
import { haQuanto, VIDEO_PARADO_MS } from "@/lib/rotinas";
import { ultimoSinalDoMotor } from "@/lib/video-elapsed";
import { toast } from "@/lib/toast";

/**
 * Vídeo em produção parado há mais de 15 min mesmo com o app aberto: é defeito
 * real, e só o admin vê (Início e Ajustes › Instância). Fala do vídeo, nunca de
 * como o app funciona por dentro, e oferece "Tentar agora".
 */
export function VideoParadoAviso({ compacto = false }: { compacto?: boolean }) {
  const { isAdmin } = useIsAdmin();
  const parados = useVideosParados(isAdmin);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (!isAdmin || parados.length === 0) return null;

  const primeiro = parados[0];
  const sinal = ultimoSinalDoMotor(primeiro) ?? Date.now() - VIDEO_PARADO_MS;
  const titulo =
    parados.length === 1
      ? `O vídeo “${jobTitle(primeiro)}” está parado ${haQuanto(sinal, Date.now())}`
      : `${parados.length} vídeos estão parados há mais de 15 min`;

  const tentar = async () => {
    setBusy(true);
    const ok = await kickDirector();
    if (ok) {
      toast.info("Produção acionada. O vídeo deve andar em instantes.");
      // o aviso lê ["director-jobs", "parados"]: relê para sumir quando o vídeo andou
      await queryClient.invalidateQueries({ queryKey: ["director-jobs"] });
    } else toast.error("Não deu para acionar a produção agora. Tente de novo em um minuto.");
    setBusy(false);
  };

  const botao = (
    <Button
      size="sm"
      variant="outline"
      onClick={() => void tentar()}
      disabled={busy}
      aria-busy={busy}
    >
      {busy ? <Spinner /> : <RefreshCw aria-hidden="true" />}
      {busy ? "Acionando…" : "Tentar agora"}
    </Button>
  );

  if (compacto) {
    return (
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-[var(--via-text-muted)]"
        role="status"
        data-testid="instancia-video-parado"
      >
        <span>{titulo}.</span>
        {botao}
      </div>
    );
  }

  return (
    <Alert data-testid="inicio-video-parado">
      <AlertTitle>{titulo}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          Tente de novo agora. Se continuar parado,{" "}
          <Link to="/videos" className="font-medium text-foreground underline underline-offset-4">
            abra Vídeos
          </Link>{" "}
          para ver em que etapa ele está.
        </p>
        {botao}
      </AlertDescription>
    </Alert>
  );
}
