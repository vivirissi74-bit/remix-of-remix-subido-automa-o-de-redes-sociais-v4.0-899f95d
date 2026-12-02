import { Link } from "@tanstack/react-router";
import { format, formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowRight, Film } from "lucide-react";
import { useCallback, useState } from "react";

import { PieceCover } from "@/components/biblioteca/piece-cover";
import { ChannelIcon } from "@/components/criar/channel-tiles";
import { ExcluirNaCapa } from "@/components/excluir-na-capa";
import { FORMAT_LABELS } from "@/components/criar/formats";
import type { TweetCardBrand } from "@/components/tweet-card-render";
import { pieceHeadline, type ContentPiece } from "@/hooks/use-content-pieces";
import { useDeletePiece } from "@/hooks/use-delete-content";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useArquivosDaPeca } from "@/hooks/use-editar-peca-claude";
import { slidesComMovimento } from "@/lib/versoes-da-peca";
import { useExcluirSlide } from "@/hooks/use-tirar-slide";
import { useCancelPublish } from "@/hooks/use-zernio";
import { supabase } from "@/integrations/supabase/client";
import type { CarouselArt } from "@/lib/carousel-art";
import { toast } from "@/lib/toast";
import { exclusaoDaPeca } from "@/lib/excluir-peca";
import { chaveDasUnidades, motivoParaNaoTirar, slidesOcupados } from "@/lib/tirar-slide";

// ---------------------------------------------------------------------------
// Peça na galeria: a arte é o card, e quase nada fica por cima dela. Marca do
// canal no canto, gancho e formato abaixo, soltos, e o próximo passo surge ao
// passar o mouse. O estado não se repete aqui: já é o filtro da tela. O toque
// inteiro abre o detalhe.
// ---------------------------------------------------------------------------

/** O próximo passo daquele estado. */
function acaoDaPeca(peca: ContentPiece): string {
  switch (peca.status) {
    case "draft":
      return "Revisar";
    case "approved":
      return peca.scheduled_at ? "Abrir" : "Agendar";
    case "published":
      return "Ver resultado";
    case "rejected":
      return "Ver motivo";
    default:
      return "Abrir";
  }
}

function quandoDaPeca(peca: ContentPiece): string {
  if (peca.status !== "published" && peca.scheduled_at) {
    return format(new Date(peca.scheduled_at), "dd/MM 'às' HH:mm");
  }
  return formatDistanceToNow(new Date(peca.created_at), { addSuffix: true, locale: ptBR });
}

export function PieceTile({
  piece,
  brand,
  art,
}: {
  piece: ContentPiece;
  brand: TweetCardBrand;
  art: CarouselArt;
}) {
  const [active, setActive] = useState(false);
  // o X tira o slide que está à vista na capa: ela conta qual é, e para enquanto o
  // mouse está sobre o X
  const [visivel, setVisivel] = useState<number | null>(null);
  const [sobreOX, setSobreOX] = useState(false);
  const aoMudarSlide = useCallback((index: number | null) => setVisivel(index), []);
  const nota = typeof piece.audit?.judge?.score === "number" ? piece.audit.judge.score : null;
  // slide com movimento (motion design do Claude): selo na capa e, com o mouse ou o
  // foco no card, o vídeo da capa toca (o link só é pedido nessa hora)
  const movimento = slidesComMovimento(piece.adapted_content ?? {});
  const capaAnimada = movimento[0] ?? null;
  const linkDaCapa = useArquivosDaPeca(active && capaAnimada ? [capaAnimada.path] : []).data;
  const videoDaCapa = capaAnimada ? (linkDaCapa?.[capaAnimada.path] ?? null) : null;
  const { isAdmin } = useIsAdmin();
  const excluir = useDeletePiece();
  const { excluirSlide, pendente: tirando } = useExcluirSlide();
  const unidadesOrdenadas = (() => {
    const chave = chaveDasUnidades(piece.channel_type);
    const lista = chave ? (piece.adapted_content as Record<string, unknown> | null)?.[chave] : null;
    return Array.isArray(lista)
      ? (lista as { index: number }[]).map((u) => u.index).sort((a, b) => a - b)
      : [];
  })();
  const numeroVisivel = visivel === null ? 0 : unidadesOrdenadas.indexOf(visivel) + 1;
  const nomeDaTela = piece.channel_type === "instagram_stories" ? "tela" : "slide";
  // A regra de quem tira slide é a da página da peça (motivoParaNaoTirar). Aqui, só
  // com o mouse no card (a capa passa os slides e o X sabe qual está à vista): no
  // toque a capa fica parada no primeiro, e o X exclui a peça inteira, perguntando
  // antes. Com trabalho em andamento, o X tira e o aviso diz por que esperar.
  const motivo = motivoParaNaoTirar(piece, isAdmin);
  const podeEditar = motivo === null || slidesOcupados(piece.adapted_content) === motivo;
  const tiraSlide = podeEditar && (active || sobreOX) && numeroVisivel > 0;
  const mostraX = tiraSlide || isAdmin;

  const tirarSlideVisivel = async () => {
    if (visivel === null) return;
    await excluirSlide(piece, visivel, numeroVisivel);
  };
  const cancelarEnvio = useCancelPublish();
  const [cancelando, setCancelando] = useState(false);

  // Peça com envio agendado: o servidor recusa excluir enquanto o envio existe.
  // Igual à página da peça, a capa cancela o envio antes e só então exclui.
  const excluirComEnvio = async () => {
    setCancelando(true);
    try {
      const { data, error } = await supabase
        .from("published_posts")
        .select("id, status")
        .eq("piece_id", piece.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (data && ["pending", "scheduled", "publishing"].includes(data.status)) {
        try {
          await cancelarEnvio.mutateAsync({ publishedPostId: data.id, pieceId: piece.id });
        } catch (cause) {
          toast.error("Não foi possível cancelar o envio agendado", {
            description: `${cause instanceof Error ? cause.message : ""} A peça não foi excluída. Tente de novo.`,
          });
          return;
        }
      }
      await excluir.mutateAsync(piece.id);
      toast.success("Peça excluída");
    } catch (cause) {
      toast.error("Não foi possível excluir", {
        description: cause instanceof Error ? cause.message : undefined,
      });
    } finally {
      setCancelando(false);
    }
  };

  return (
    <div
      className="group/capa relative"
      onPointerEnter={(event) => event.pointerType === "mouse" && setActive(true)}
      onPointerLeave={() => setActive(false)}
    >
      <Link
        to="/biblioteca/$pieceId"
        params={{ pieceId: piece.id }}
        // preserva o segmento e a visão: sem isto, abrir uma peça derruba a fila
        // de volta para "Em revisão" sem o usuário ter pedido
        search={(prev) => prev}
        onFocus={() => setActive(true)}
        onBlur={() => setActive(false)}
        className="group block rounded-[18px] no-underline hover:no-underline focus-visible:outline-none"
        data-testid="peca-card"
      >
        <span className="relative block aspect-[4/5] overflow-hidden rounded-[18px] bg-[var(--via-navy-04)] transition-transform after:pointer-events-none after:absolute after:inset-0 after:rounded-[18px] after:shadow-[inset_0_0_0_0.5px_var(--via-navy-12)] after:content-[''] duration-[var(--via-dur)] group-focus-visible:shadow-[var(--via-shadow-focus)] motion-safe:group-hover:-translate-y-0.5">
          <PieceCover
            piece={piece}
            brand={brand}
            art={art}
            active={active || sobreOX}
            pausado={sobreOX}
            onSlideVisivel={aoMudarSlide}
          />
          {videoDaCapa ? (
            <video
              src={videoDaCapa}
              autoPlay
              muted
              loop
              playsInline
              aria-hidden="true"
              className="absolute inset-0 size-full object-cover"
            />
          ) : null}
          <span className="absolute left-2 top-2 inline-flex items-center gap-1.5">
            <span className="inline-flex rounded-full bg-white p-1.5 shadow-[var(--via-shadow-sm)]">
              <ChannelIcon type={piece.channel_type} className="size-3.5" />
            </span>
            {movimento.length ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] font-medium tracking-[0.08em] text-[var(--via-text-primary)] uppercase shadow-[var(--via-shadow-sm)]"
                data-testid="peca-com-movimento"
              >
                <Film className="size-3" aria-hidden="true" />
                Com movimento
              </span>
            ) : null}
          </span>
          <span
            className="via-pill-link via-pill-link--solid absolute bottom-2 right-2 opacity-0 transition-opacity duration-[var(--via-dur)] group-hover:opacity-100 group-focus-visible:opacity-100"
            aria-hidden="true"
          >
            {acaoDaPeca(piece)}
            <ArrowRight className="size-3.5" />
          </span>
        </span>
        <span className="mt-2.5 line-clamp-2 text-sm font-medium leading-snug text-[var(--via-text-primary)] [overflow-wrap:anywhere]">
          {pieceHeadline(piece)}
        </span>
        <span className="mt-0.5 block truncate text-xs text-[var(--via-text-muted)]">
          {FORMAT_LABELS[piece.channel_type] ?? piece.channel_type} · {quandoDaPeca(piece)}
          {nota !== null ? ` · Nota ${nota}/10` : ""}
        </span>
      </Link>
      {mostraX ? (
        tiraSlide ? (
          <ExcluirNaCapa
            rotulo={`Excluir o ${nomeDaTela} ${numeroVisivel}`}
            pendente={tirando}
            onApontar={setSobreOX}
            onExcluir={tirarSlideVisivel}
          />
        ) : (
          <ExcluirNaCapa
            rotulo={`Excluir ${pieceHeadline(piece)}`}
            confirmar={exclusaoDaPeca(piece, {
              // o card não lê o envio: com data no Calendário, pode haver envio ou não
              agendada: piece.status !== "published" && piece.scheduled_at ? "talvez" : false,
            })}
            pendente={excluir.isPending || cancelando}
            onExcluir={excluirComEnvio}
          />
        )
      ) : null}
    </div>
  );
}
