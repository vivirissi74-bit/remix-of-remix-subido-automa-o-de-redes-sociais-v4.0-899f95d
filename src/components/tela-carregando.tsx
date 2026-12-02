import { useLocation } from "@tanstack/react-router";

import { PageEyebrow, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cabecalhoDaRota, estaNaAreaLogada } from "@/lib/cabecalhos-das-telas";
import { saudacao } from "@/lib/saudacao";
import { cn } from "@/lib/utils";

/**
 * Tela de destino enquanto ela carrega (lentidão L3, 21/11/2026, decisão do
 * Samuel). Ao clicar no menu, a área do conteúdo troca na hora: o cabeçalho REAL
 * da tela (eyebrow, título, descrição) e o conteúdo em skeleton no formato dela.
 * A moldura (menu, cabeçalho do celular) nunca some, e não há spinner na troca;
 * o símbolo da marca fica só na abertura do app.
 *
 * É o `defaultPendingComponent` do router: vale para toda rota sem um próprio
 * (o layout `_app` e o `/onboarding` têm o deles). O cabeçalho vem do mapa
 * estático em lib/cabecalhos-das-telas.ts, o mesmo texto da tela; rota fora do mapa mostra o cabeçalho em
 * skeleton e uma lista.
 */

const LARGURA = { "3xl": "max-w-3xl", "5xl": "max-w-5xl", "6xl": "max-w-6xl" } as const;

export function TelaCarregando() {
  const { pathname } = useLocation();
  if (!estaNaAreaLogada(pathname)) return null;
  const caminho = pathname.replace(/\/+$/, "") || "/";

  return (
    <div
      className={cn("mx-auto space-y-6", LARGURA[cabecalhoDaRota(caminho)?.largura ?? "6xl"])}
      aria-busy="true"
      data-slot="tela-carregando"
    >
      {caminho === "/" ? <CabecalhoDoInicio /> : <CabecalhoDaTela pathname={caminho} />}
      <p role="status" className="sr-only">
        Abrindo a tela…
      </p>
      <Esqueleto caminho={caminho} />
    </div>
  );
}

function CabecalhoDoInicio() {
  const hoje = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return (
    <header>
      <p className="via-eyebrow first-letter:uppercase">{hoje}</p>
      <h1 className="mt-1 text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
        {saudacao()}
      </h1>
    </header>
  );
}

function CabecalhoDaTela({ pathname }: { pathname: string }) {
  const cab = cabecalhoDaRota(pathname);
  if (!cab) {
    return (
      <header className="space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </header>
    );
  }
  // o mesmo componente da tela: o cabeçalho não anda quando ela entra
  if (cab.estilo === "page-header") {
    return <PageHeader title={cab.titulo} description={cab.descricao} />;
  }
  if (cab.estilo === "ajuda") {
    return (
      <header>
        <PageEyebrow />
        <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
          {cab.titulo}
        </h1>
        {cab.descricao ? (
          <p className="mt-1 text-sm text-[var(--via-text-muted)]">{cab.descricao}</p>
        ) : null}
      </header>
    );
  }
  return (
    <header className="space-y-2">
      <PageEyebrow />
      <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
        {cab.titulo}
      </h1>
      {cab.descricao ? (
        <p className="text-sm text-[var(--via-text-muted)]">{cab.descricao}</p>
      ) : null}
    </header>
  );
}

function Esqueleto({ caminho }: { caminho: string }) {
  if (caminho === "/") return <EsqueletoInicio />;
  const formato = cabecalhoDaRota(caminho)?.formato;
  if (formato === "videos") return <EsqueletoVideos />;
  if (formato === "grade") return <EsqueletoGrade />;
  return <EsqueletoLista />;
}

/** Início: módulos em duas colunas, como a tela. */
function EsqueletoInicio() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Skeleton className="h-64 w-full rounded-lg" />
      <Skeleton className="h-64 w-full rounded-lg" />
      <Skeleton className="h-48 w-full rounded-lg" />
      <Skeleton className="h-48 w-full rounded-lg" />
    </div>
  );
}

/** Vídeos: capas 9:16, na mesma grade da lista. */
function EsqueletoVideos() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="aspect-[9/16] rounded-[18px]" />
      ))}
    </div>
  );
}

function EsqueletoLista() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-lg" />
      ))}
    </div>
  );
}

function EsqueletoGrade() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-40 w-full rounded-lg" />
      ))}
    </div>
  );
}
