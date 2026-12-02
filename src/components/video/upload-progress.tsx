import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { tamanhoDoArquivo } from "@/lib/video-edit-falha";

// ---------------------------------------------------------------------------
// Envio de anexos do editor (até 200 MB): barra com porcentagem, o tamanho e o
// aviso de não fechar a tela (regra "Carregamento e confirmação"). Sem total
// conhecido, a espera aparece sem número e diz que pode levar alguns minutos.
// ---------------------------------------------------------------------------

export interface EnvioEmAndamento {
  id: string;
  name: string;
  size: number;
  /** 0–100; null = o navegador não informou o total */
  percent: number | null;
}

export function UploadProgress({ envios }: { envios: EnvioEmAndamento[] }) {
  if (!envios.length) return null;
  return (
    <div className="w-full space-y-2" aria-busy="true">
      {envios.map((envio) => (
        <div key={envio.id} className="space-y-1" role="status" aria-live="polite">
          <p className="flex min-w-0 items-center gap-2 text-sm text-[var(--via-text-primary)]">
            <Spinner className="size-4 shrink-0 text-[var(--via-text-muted)]" />
            <span className="min-w-0 truncate">
              Enviando {envio.name} ({tamanhoDoArquivo(envio.size)})…
            </span>
            {envio.percent === null ? null : (
              <span className="shrink-0 tabular-nums text-[var(--via-text-muted)]">
                {envio.percent}%
              </span>
            )}
          </p>
          {envio.percent === null ? null : (
            <Progress
              value={envio.percent}
              className="h-1.5"
              aria-label={`Envio de ${envio.name}`}
            />
          )}
        </div>
      ))}
      <p className="text-xs text-[var(--via-text-muted)]">
        {envios.some((e) => e.percent === null)
          ? "Arquivos grandes podem levar alguns minutos. Não feche esta tela."
          : "Não feche esta tela até o envio terminar."}
      </p>
    </div>
  );
}
