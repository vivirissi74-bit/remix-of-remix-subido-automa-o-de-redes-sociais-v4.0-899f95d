import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AlertCircle, Clapperboard, Plus, RotateCcw } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { AndamentoDoRoteiro } from "@/components/video/roteiro-brief";
import { VideoGallery } from "@/components/video/video-gallery";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { DIRECTOR_JOBS_PAGE, useDirectorJobs } from "@/hooks/use-director-jobs";
import { useCancelarRoteiro, useUltimoPedidoDeRoteiro } from "@/hooks/use-roteiro-pedidos";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";
import { listaDeVideosOpcoes } from "@/hooks/use-director-jobs";

export const Route = createFileRoute("/_app/videos/")({
  // ?painel=1: o toque no vídeo abre o painel ao lado (o de antes), para quem ainda
  // testa por ele; sem o parâmetro, abre a página do vídeo. Opcional: /videos puro
  // e os links de sempre seguem iguais.
  validateSearch: (search: Record<string, unknown>): { painel?: 1 } =>
    search.painel === 1 || search.painel === "1" || search.painel === true ? { painel: 1 } : {},
  // pré-carrega pelas mesmas opções do hook, sem esperar (L6): com o mouse no menu
  // (defaultPreload intent) a tela abre com o dado; a troca nunca espera o banco
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(listaDeVideosOpcoes());
  },
  component: VideosPage,
});

// ---------------------------------------------------------------------------
// Biblioteca de vídeos: lista as produções geradas e leva pra experiência
// dedicada de criação (/videos/novo). A geração NÃO acontece aqui. Todo usuário
// logado vê e cria vídeos (decisão D3, 07/11/2026); excluir e publicar seguem
// só de admin, conferidos no próprio componente e no servidor.
// ---------------------------------------------------------------------------

function VideosPage() {
  const { painel } = Route.useSearch();
  // a lista traz uma leva por vez; "Carregar mais" soma a próxima
  const [limit, setLimit] = useState(DIRECTOR_JOBS_PAGE);
  const {
    data: jobs,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    isPlaceholderData,
  } = useDirectorJobs(true, limit);
  // veio cheia: pode haver vídeo mais antigo fora dela
  const hasMore = (jobs?.length ?? 0) >= limit || isPlaceholderData;
  const roteiro = useUltimoPedidoDeRoteiro();
  const cancelarRoteiro = useCancelarRoteiro();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader
          title="Vídeos"
          description="Acompanhe, aprove e publique seus vídeos curtos. Para começar um, clique em “Gerar novo vídeo”."
        />
        <Button asChild size="lg" data-testid="cta-novo-video">
          <Link to="/videos/novo">
            <Plus aria-hidden="true" /> Gerar novo vídeo
          </Link>
        </Button>
      </div>
      {/* pedido antigo ao Claude ainda aberto (a tela não abre mais pedido novo): estado e saída */}
      {roteiro.data?.status === "aberto" ? (
        <AndamentoDoRoteiro
          pedido={roteiro.data}
          compact
          cancelando={cancelarRoteiro.isPending}
          onCancelar={() =>
            cancelarRoteiro.mutate(roteiro.data!.id, {
              onSuccess: () => toast.success("Pedido cancelado."),
              onError: (err) => toast.error(humanizeError(err.message)),
            })
          }
        />
      ) : null}
      {isLoading ? (
        <div
          aria-busy="true"
          aria-label="Carregando os vídeos"
          className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]"
        >
          <Skeleton className="aspect-[9/16] rounded-[18px]" />
          <Skeleton className="aspect-[9/16] rounded-[18px]" />
          <Skeleton className="aspect-[9/16] rounded-[18px]" />
        </div>
      ) : jobs && jobs.length > 0 ? (
        <VideoGallery
          jobs={jobs}
          painel={painel === 1}
          more={
            hasMore
              ? {
                  loading: isPlaceholderData && isFetching,
                  onLoad: () => setLimit((n) => n + DIRECTOR_JOBS_PAGE),
                }
              : null
          }
        />
      ) : isError ? (
        // erro ao ler a lista não é lista vazia: "Nenhum vídeo ainda" enganaria
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3"
          data-testid="videos-erro"
        >
          <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-[var(--via-text-body)]">
            Não deu para carregar seus vídeos.{" "}
            {humanizeError(error instanceof Error ? error.message : null)}
          </p>
          <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? <Spinner /> : <RotateCcw aria-hidden="true" />}
            {isFetching ? "Tentando…" : "Tentar de novo"}
          </Button>
        </div>
      ) : (
        <EmptyState
          icon={Clapperboard}
          title="Nenhum vídeo ainda"
          description="Clique em “Gerar novo vídeo” e conte a sua ideia. O vídeo aparece aqui enquanto é produzido."
        />
      )}
    </div>
  );
}
