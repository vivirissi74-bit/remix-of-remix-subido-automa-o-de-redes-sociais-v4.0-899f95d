import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { Panel, PANEL_ITEM } from "@/components/dashboard/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useDbDisk } from "@/hooks/use-db-disk";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useStorageOverview } from "@/hooks/use-storage-overview";
import {
  fatiasDosArquivos,
  formatarBytes,
  formatarLimite,
  formatarUsado,
  fraseDoBanco,
  ritmoPorDia,
  usoDoBanco,
  type DiscoDoBanco,
} from "@/lib/espaco";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Espaço (só admin, no Início). No Lovable Cloud são duas coisas, e o card as
// separa para responder "quanto uso e quanto sobra":
// - Banco de dados: o disco do banco lido pela edge function espaco-disco (o mesmo
//   número do painel do Lovable). Barra de uso e quanto sobra. Se a leitura do
//   disco falhar, mostra só o que os dados ocupam, sem barra nem limite inventado.
// - Vídeos e imagens: sem teto, entram no uso da Cloud. Quanto ocupam, quanto
//   crescem por dia e o que mais pesa.
// Sem semáforo: tons de navy (DS SUBIDO). Casos de uso: docs/23-card-espaco.md.
// ---------------------------------------------------------------------------

/** Um tom de navy por fatia, do mais forte para o mais leve. */
const TONS = [
  "var(--via-navy)",
  "var(--via-navy-60)",
  "var(--via-navy-40)",
  "var(--via-navy-25)",
  "var(--via-navy-16)",
  "var(--via-navy-12)",
];

export function SpaceSection() {
  const { isAdmin } = useIsAdmin();
  const query = useStorageOverview(isAdmin);
  const disco = useDbDisk(isAdmin);
  if (!isAdmin) return null;

  const dado = query.data;
  const lidoAs = dado
    ? new Date(dado.lido_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <Panel
      label="Espaço"
      testId="espaco"
      aside={
        lidoAs ? (
          <span className="text-[13px] text-[var(--via-text-muted)]">lido às {lidoAs}</span>
        ) : null
      }
    >
      {query.isLoading || disco.isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-2 w-full rounded-full" />
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-16 w-full rounded-[var(--via-radius-md)]" />
        </div>
      ) : query.isError || !dado ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          Não deu para ler o espaço agora.{" "}
          <button
            type="button"
            className="font-medium text-[var(--via-text-primary)] underline underline-offset-4"
            onClick={() => void query.refetch()}
          >
            Tentar de novo
          </button>
        </p>
      ) : (
        <Conteudo dado={dado} disco={disco.data ?? null} />
      )}
    </Panel>
  );
}

function Conteudo({
  dado,
  disco,
}: {
  dado: NonNullable<ReturnType<typeof useStorageOverview>["data"]>;
  disco: DiscoDoBanco | null;
}) {
  const partes = fatiasDosArquivos(dado);
  const ritmo = ritmoPorDia(dado);
  const falhos = dado.videos_falhos;

  return (
    <div className="flex h-full flex-col gap-5">
      {disco ? (
        <BancoComDisco disco={disco} />
      ) : (
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="text-sm font-medium text-[var(--via-text-primary)]">Banco de dados</span>
          <span className="text-sm tabular-nums text-[var(--via-text-muted)]">
            <span className="font-medium text-[var(--via-text-primary)]">
              {formatarBytes(dado.banco_bytes)}
            </span>{" "}
            de dados
          </span>
        </p>
      )}

      {/* Arquivos: sem teto, então mostra quanto ocupam, quanto crescem e o que pesa */}
      <div className="space-y-2">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="text-sm font-medium text-[var(--via-text-primary)]">
            Vídeos e imagens
          </span>
          <span className="text-sm tabular-nums text-[var(--via-text-muted)]">
            <span className="font-medium text-[var(--via-text-primary)]">
              {formatarBytes(dado.arquivos_bytes)}
            </span>
            {ritmo > 0 ? ` · +${formatarBytes(ritmo)}/dia` : ""}
          </span>
        </p>
        {partes.length ? (
          <ul className="space-y-1 pt-1 text-sm">
            {partes.map((p, i) => (
              <li key={p.id} className="flex min-w-0 items-center gap-2">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: TONS[i] ?? TONS.at(-1) }}
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate text-[var(--via-text-muted)]">{p.rotulo}</span>
                <span className="ml-auto whitespace-nowrap tabular-nums text-[var(--via-text-primary)]">
                  {formatarBytes(p.bytes)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* o próximo passo, com o efeito explicado antes (prevenção de erro) */}
      <div className={cn(PANEL_ITEM, "mt-auto space-y-1.5 text-sm")}>
        <p className="font-medium text-[var(--via-text-primary)]">Para liberar espaço</p>
        <p className="text-[var(--via-text-muted)]">
          Exclua em Vídeos os que falharam ou que você não vai usar.
        </p>
        {falhos.quantos > 0 ? (
          <Link
            to="/videos"
            className="inline-flex items-center gap-1 font-medium text-[var(--via-text-primary)] transition-[gap] duration-[var(--via-dur)] hover:gap-1.5"
          >
            {falhos.quantos === 1 ? "1 vídeo falhou" : `${falhos.quantos} vídeos falharam`}
            {falhos.bytes > 0 ? ` · ${formatarBytes(falhos.bytes)}` : ""}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** Banco: usado × limite do disco, barra e quanto sobra. */
function BancoComDisco({ disco }: { disco: DiscoDoBanco }) {
  const banco = usoDoBanco(disco);
  const pct = Math.round(banco.parte * 100);
  const perto = banco.parte >= 0.8;
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-sm font-medium text-[var(--via-text-primary)]">Banco de dados</span>
        <span className="text-sm tabular-nums text-[var(--via-text-muted)]">
          <span className="font-medium text-[var(--via-text-primary)]">
            {formatarUsado(banco.usado, banco.limite)}
          </span>{" "}
          de {formatarLimite(banco.limite)}
        </span>
      </p>
      <span
        className="block h-2 overflow-hidden rounded-full bg-[var(--via-navy-06)]"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label="Banco de dados usado"
      >
        <span
          className="block h-full rounded-full bg-[var(--via-navy)] transition-[width] duration-500 ease-[var(--via-ease-out)]"
          style={{ width: `${Math.max(1, banco.parte * 100)}%` }}
        />
      </span>
      <p
        className={cn(
          "text-sm",
          perto ? "font-medium text-[var(--via-text-primary)]" : "text-[var(--via-text-muted)]",
        )}
        role={perto ? "status" : undefined}
      >
        {fraseDoBanco(banco)}
      </p>
    </div>
  );
}
