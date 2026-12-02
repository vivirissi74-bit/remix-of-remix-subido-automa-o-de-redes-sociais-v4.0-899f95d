import { textoEmReal, useCotacao } from "@/lib/custo-em-real";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Film, Lightbulb, type LucideIcon, ScanFace } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { ConexaoTravas, ConferindoConexoes } from "@/components/conexao-trava";
import { HubRouteTile } from "@/components/video/hub-route-tile";
import { Button } from "@/components/ui/button";
import { ChoiceTile } from "@/components/ui/choice-tile";
import { useAvatars } from "@/hooks/use-avatars";
import { useConexoes, useFocoAoConectar } from "@/hooks/use-conexao";
import { useHubModels, type ResolvedChoice } from "@/hooks/use-hub-models";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { faltas } from "@/lib/conexao";
import { exampleFor } from "@/lib/hub-examples";
import { bestFor } from "@/lib/model-notes";
import { cn } from "@/lib/utils";
import {
  abreALinhaDoTempo,
  ESCOLHAS_DA_LINHA,
  HUB_HAVE,
  HUB_PROVIDER_INTEGRATION,
  HUB_ROUTES,
  presenterHasFace,
  routeReady,
  type HubHave,
  type HubProvider,
  type HubRoute,
  type ModelChoice,
} from "@/lib/video-hub";

// ---------------------------------------------------------------------------
// Hub de vídeo: duas perguntas (o que você tem? o que você quer?) e a
// resposta: o modelo padrão e, ao lado, o top — custo e tempo de cada, um
// toque para trocar. O escolhido segue para o fluxo de destino.
// ---------------------------------------------------------------------------

const HAVE_ICON: Record<HubHave, LucideIcon> = {
  idea: Lightbulb,
  photo: ScanFace,
  video: Film,
};

export function VideoHub({
  onRoute,
  initialHave = null,
  compact = false,
}: {
  /** A pessoa confirmou a rota: quem chama abre o fluxo certo (com o modelo escolhido, se houver). */
  onRoute: (route: HubRoute, have: HubHave, model: ModelChoice | null) => void;
  initialHave?: HubHave | null;
  /** Dentro do modal: sem o título grande. */
  compact?: boolean;
}) {
  const [have, setHave] = useState<HubHave | null>(initialHave);
  const [route, setRoute] = useState<HubRoute | null>(null);
  // null = o sugerido (o primeiro disponível); a pessoa troca com um toque
  const [modelId, setModelId] = useState<string | null>(null);
  const { choices, suggested } = useHubModels(route);
  // a grade de exemplos é alta: escolhida a rota, o passo seguinte vem para a tela
  const detailRef = useRef<HTMLDivElement | null>(null);
  const routeWant = route?.want ?? null;
  useEffect(() => {
    if (!routeWant || !detailRef.current) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    detailRef.current.scrollIntoView?.({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [routeWant]);
  // "Vídeo de cenas" abre a linha do tempo: cada cena escolhe o modelo, a duração e a
  // narração dela, então o hub não oferece modelo (seria descartado) nem trava por ele
  const linha = abreALinhaDoTempo(route?.want);
  const picked = linha
    ? null
    : (choices.find((c) => c.choice.id === modelId && c.state === "ready") ?? suggested ?? null);
  const ready = route ? routeReady(route) : false;
  const { estadoDe } = useConexoes({ precisaHiggsfield: true });
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const presenters = useAvatars("active");
  // "Vídeo comigo nas cenas" exige rosto: sem nenhum pronto, a nota leva ao cadastro
  const noPresenter =
    route?.want === "presenter" &&
    presenters.isSuccess &&
    !(presenters.data ?? []).some(presenterHasFace);

  // provedores da rota + o do modelo escolhido, na regra única das conexões: lendo é
  // skeleton, leitura falhando é "Conferir de novo", faltando é a trava no lugar do
  // Continuar (nunca "faltando" nem "liberado" por engano)
  const needed: HubProvider[] = route
    ? [...new Set([...route.providers, ...(picked ? [picked.choice.provider] : [])])]
    : [];
  const idsDaRota = needed.map((p) => HUB_PROVIDER_INTEGRATION[p]);
  const conexoes = faltas(idsDaRota, estadoDe);
  // a rota pede modelo (todas, menos a linha do tempo) e nenhum está pronto: ainda
  // conferindo o catálogo (estado "checking" de useHubModels), espera; conferido, o
  // Continuar fica desligado com o motivo
  const modelosConferindo = !linha && !picked && choices.some((c) => c.state === "checking");
  const semModelo = ready && !linha && !picked && !modelosConferindo;
  // o motivo só aparece sem trava de conexão (a trava vem primeiro); o atalho para conferir
  // os modelos só quando o padrão da rota é do Replicate (o único catálogo que se ativa)
  const mostrarSemModelo =
    semModelo && !conexoes.conferindo && !conexoes.semVerificacao && conexoes.faltam.length === 0;
  const modeloPadraoNoReplicate = route
    ? HUB_PROVIDER_INTEGRATION[route.models.default.provider] === "replicate"
    : false;
  // conectou no modal: o foco vai para o Continuar quando ele volta (nada segue sozinho)
  const continuarRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar("higgsfield", continuarRef);
  useFocoAoConectar("replicate", continuarRef);
  useFocoAoConectar("heygen", continuarRef);
  useFocoAoConectar("elevenlabs", continuarRef);

  const pickHave = (id: HubHave) => {
    setHave(id);
    setRoute(null);
  };
  const pickRoute = (next: HubRoute) => {
    setRoute(next);
    setModelId(null);
  };
  // todas as rotas de uma vez: cabem na tela, e esconder atrás de "Mais opções" só
  // escondia escolha; o que ainda não tem motor não aparece em vez de prometer deploy
  const visible = have ? HUB_ROUTES[have].filter(routeReady) : [];

  return (
    <div className={cn("space-y-5", !compact && "space-y-6")} data-testid="video-hub">
      <div className="space-y-2.5">
        <p className="text-xs font-medium uppercase tracking-wide text-[var(--via-text-muted)]">
          O que você tem?
        </p>
        <div
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3"
          role="group"
          aria-label="O que você tem"
        >
          {HUB_HAVE.map((item) => (
            <ChoiceTile
              key={item.id}
              icon={HAVE_ICON[item.id]}
              label={item.label}
              line={item.line}
              selected={have === item.id}
              onPick={() => pickHave(item.id)}
              testId={`hub-tenho-${item.id}`}
            />
          ))}
        </div>
      </div>

      {have ? (
        <div className="space-y-3">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--via-text-muted)]">
            O que você quer?
          </p>
          <ul
            className={cn(
              // colunas iguais e ladrilhos de altura fixa: nada cresce com o texto
              "grid grid-cols-2 items-start gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4",
              !compact && "lg:grid-cols-4",
            )}
            role="group"
            aria-label="O que você quer"
          >
            {visible.map((item) => (
              <li key={item.want} className="min-w-0">
                <HubRouteTile
                  route={item}
                  example={exampleFor(item.experience)}
                  selected={route?.want === item.want}
                  onPick={() => pickRoute(item)}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {route && have ? (
        <div
          ref={detailRef}
          className="scroll-mb-6 space-y-3 border-t border-[var(--via-border-soft)] pt-4"
          data-testid="hub-rota"
          aria-live="polite"
        >
          {linha ? (
            <p
              className="text-sm text-[var(--via-text-primary)]"
              data-testid="hub-escolhas-da-linha"
            >
              {ESCOLHAS_DA_LINHA}
            </p>
          ) : (
            <ModelRail
              choices={choices}
              picked={picked?.choice.id ?? null}
              onPick={(id) => setModelId(id)}
            />
          )}
          <p className="text-xs text-[var(--via-text-muted)]">{route.via}</p>
          {route.options && route.options !== ESCOLHAS_DA_LINHA ? (
            <p className="text-xs text-[var(--via-text-muted)]">{route.options}</p>
          ) : null}
          {route.note ? (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--via-text-muted)]">
              {route.note}
              {noPresenter ? (
                <Link
                  to="/marca/avatares"
                  className="font-medium text-[var(--via-accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
                  data-testid="hub-cadastrar-apresentador"
                >
                  Cadastrar um apresentador
                </Link>
              ) : null}
            </p>
          ) : null}
          {mostrarSemModelo ? (
            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-2"
              data-testid="hub-sem-modelo"
            >
              <p className="text-sm text-[var(--via-text-primary)]">
                Nenhum modelo disponível para este caminho agora.
              </p>
              {!modeloPadraoNoReplicate || adminLoading ? null : isAdmin ? (
                // abre em outra aba: a escolha do hub não se perde; a volta relê as conexões
                <Button asChild variant="outline" size="sm" data-testid="hub-ativar-modelo">
                  <Link
                    to="/config"
                    search={{ integracao: "replicate" }}
                    target="_blank"
                    rel="noopener"
                  >
                    Conferir os modelos do Replicate
                    <span className="sr-only"> (abre em outra aba)</span>
                  </Link>
                </Button>
              ) : (
                <p className="text-sm text-[var(--via-text-muted)]">
                  Peça a um administrador para ativar um modelo.
                </p>
              )}
            </div>
          ) : null}
          {ready ? null : (
            <p className="text-xs font-medium text-[var(--via-text-primary)]">Em preparação.</p>
          )}
          {conexoes.conferindo || modelosConferindo ? (
            <ConferindoConexoes />
          ) : conexoes.semVerificacao || conexoes.faltam.length > 0 ? (
            <ConexaoTravas ids={idsDaRota} acao="gerar este vídeo" testId="hub-trava" />
          ) : (
            <Button
              ref={continuarRef}
              onClick={() => onRoute(route, have, picked?.choice ?? null)}
              disabled={!ready || semModelo}
              data-testid="hub-continuar"
            >
              Continuar
              <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Trilho de modelos: o padrão primeiro, os outros ao lado. Cada opção diz para
// que serve ("Melhor para…"), depois custo e tempo; o que ainda não existe
// aparece "em breve", desligado.
// ---------------------------------------------------------------------------

export function ModelRail({
  choices,
  picked,
  onPick,
}: {
  choices: ResolvedChoice[];
  picked: string | null;
  onPick: (id: string) => void;
}) {
  useCotacao();
  if (!choices.length) return null;
  return (
    <div
      className="flex flex-wrap gap-2"
      role="radiogroup"
      aria-label="Modelo"
      data-testid="hub-modelos"
    >
      {choices.map((item, index) => {
        const selected = picked === item.choice.id;
        const off = item.state !== "ready";
        const benefit = bestFor(item.choice.id, item.choice.catalog);
        return (
          <button
            key={`${item.choice.provider}:${item.choice.id}`}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={off}
            onClick={() => onPick(item.choice.id)}
            className={cn(
              "min-w-0 max-w-full rounded-[var(--via-radius-lg)] border px-3 py-2 text-left sm:max-w-[17rem] transition-colors focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:cursor-not-allowed",
              selected
                ? "border-[var(--via-navy)] bg-[var(--via-navy-04)]"
                : "border-[var(--via-border-soft)] hover:border-[var(--via-navy-30)] disabled:hover:border-[var(--via-border-soft)]",
            )}
            data-testid={`hub-modelo-${item.choice.id}`}
          >
            <span className="flex items-center gap-2 text-sm font-medium text-[var(--via-text-primary)]">
              <BrandIcon name={item.choice.provider} className="size-4" />
              {item.choice.label}
              {index === 0 ? (
                <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--via-text-muted)]">
                  Padrão
                </span>
              ) : null}
            </span>
            {benefit ? (
              <span
                className={cn(
                  "mt-0.5 block text-sm",
                  off ? "text-[var(--via-text-disabled)]" : "text-[var(--via-text-primary)]",
                )}
                data-testid={`hub-modelo-beneficio-${item.choice.id}`}
              >
                {benefit}
              </span>
            ) : null}
            <span
              className={cn(
                "block text-xs",
                off ? "text-[var(--via-text-disabled)]" : "text-[var(--via-text-muted)]",
              )}
            >
              {item.state === "soon"
                ? "em breve"
                : item.state === "checking"
                  ? "conferindo…"
                  : [item.cost && textoEmReal(item.cost), item.time].filter(Boolean).join(" · ")}
            </span>
          </button>
        );
      })}
    </div>
  );
}
