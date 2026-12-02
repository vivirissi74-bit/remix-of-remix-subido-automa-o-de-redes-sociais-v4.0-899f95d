import { useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { ConexaoTrava } from "@/components/conexao-trava";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useConexoes } from "@/hooks/use-conexao";
import { usePrimeiroUso } from "@/hooks/use-primeiro-uso";
import { BRIEF_FIELD_ID } from "@/components/criar/create-search";
import { nomeComArtigo } from "@/lib/conexao";
import { openIntegration } from "@/lib/integration-modal";
import { INTEGRATION_BY_ID } from "@/lib/integrations";
import { duracaoDoTutorial, partesDoPasso } from "@/lib/key-tutorials";
import { OUTROS_LINKS } from "@/lib/links-do-app";
import {
  capaDoPrimeiroUso,
  passoNoTempo,
  ROTEIROS,
  videoDoPrimeiroUso,
  vttDoRoteiro,
  type NecessidadeDoRoteiro,
  type RoteiroDePrimeiroUso,
} from "@/lib/primeiro-uso-roteiros";
import type { MarcaDoTutorial } from "@/lib/tutoriais-primeiro-uso";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Vídeo de primeiro uso (docs/videos-primeiro-uso.md, seções 2 e 3): abre
// sozinho uma vez, só para o admin, no Criar (V1) e em Vídeos (V2). Mesmo
// desenho do modal dos vídeos das chaves (`key-tutorial.tsx`): vídeo à
// esquerda e os passos legendados ao lado, com o passo da vez marcado; o que a
// ferramenta precisa, lido do estado real das conexões; e o próximo passo no
// rodapé. Sem botão para rever (decisão do Samuel, 20/11): fechar de qualquer
// jeito conta como visto.
// ---------------------------------------------------------------------------

/**
 * Montado uma vez no layout da área logada (`routes/_app.tsx`): cada vídeo sabe a
 * própria tela de entrada (`ehRotaDeEntrada`), e o hook só consulta o banco lá.
 */
export function PrimeiroUsoNasTelas() {
  const modelo = usePrimeiroUso("modelo-de-referencia");
  const video = usePrimeiroUso("video-com-ia");
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  // chegou por "Criar com este modelo": já está usando um modelo, o vídeo não cabe
  const comModelo = Boolean((search as Record<string, unknown>).modelo);

  if (modelo.mostrar && !comModelo) {
    return (
      <PrimeiroUsoDialog
        roteiro={ROTEIROS["modelo-de-referencia"]}
        onFechar={(como) => void modelo.marcarVisto(como)}
        // "Começar: cole um link": o cursor vai para o campo do tema
        onProximo={() =>
          window.setTimeout(() => {
            const campo = document.getElementById(BRIEF_FIELD_ID);
            // uma criação aberta toma o lugar do campo: o topo mostra "criar outra"
            if (campo) campo.focus();
            else window.scrollTo({ top: 0, behavior: "smooth" });
          }, 0)
        }
      />
    );
  }
  if (video.mostrar) {
    return (
      <PrimeiroUsoDialog
        roteiro={ROTEIROS["video-com-ia"]}
        onFechar={(como) => void video.marcarVisto(como)}
        // "Criar meu primeiro vídeo": de Vídeos vai ao hub; no hub, só fecha
        onProximo={() => {
          if (!pathname.startsWith("/videos/novo")) void navigate({ to: "/videos/novo" });
        }}
      />
    );
  }
  return null;
}

export interface PrimeiroUsoDialogProps {
  roteiro: RoteiroDePrimeiroUso;
  /** fechou (X, Esc, Pular, rodapé): grava o visto */
  onFechar: (como: MarcaDoTutorial["como"]) => void;
  /** o botão navy do rodapé, depois de fechar */
  onProximo: () => void;
}

export function PrimeiroUsoDialog({ roteiro, onFechar, onProximo }: PrimeiroUsoDialogProps) {
  const janela = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const tocou = useRef(false);
  const fechou = useRef(false);
  const [atual, setAtual] = useState(-1);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const conexoes = useConexoes();

  // faixa de legenda acessível do mesmo texto da legenda queimada (data:, sem nada a revogar)
  const legenda = useMemo(
    () => `data:text/vtt;charset=utf-8,${encodeURIComponent(vttDoRoteiro(roteiro))}`,
    [roteiro],
  );

  // a capa aparece desde o começo; o esqueleto fica atrás no máximo 4 s
  useEffect(() => {
    const capa = new Image();
    const pronto = () => setCarregando(false);
    capa.onload = pronto;
    capa.onerror = pronto;
    capa.src = capaDoPrimeiroUso(roteiro.arquivo);
    const prazo = window.setTimeout(pronto, 4000);
    return () => {
      capa.onload = null;
      capa.onerror = null;
      window.clearTimeout(prazo);
    };
  }, [roteiro.arquivo]);

  // obrigatória desligada: o navy do rodapé vira "Conectar o …" (aprender não depende dela)
  const obrigatorias = roteiro.precisa.filter((n) => !n.semEla);
  const faltando = obrigatorias.find((n) => conexoes.estadoDe(n.integracao) === "off");
  // sem saber ainda, o navy não troca de rótulo debaixo do cursor
  const conferindo = obrigatorias.some((n) => conexoes.estadoDe(n.integracao) === "conferindo");
  const como = (): MarcaDoTutorial["como"] => (tocou.current ? "assistiu" : "pulou");
  // uma vez só, venha de onde vier (X, Esc, Pular, rodapé)
  const fechar = (jeito: MarcaDoTutorial["como"]) => {
    if (fechou.current) return;
    fechou.current = true;
    onFechar(jeito);
  };

  const irAoPasso = (indice: number) => {
    const el = video.current;
    if (!el || erro) return;
    el.currentTime = roteiro.passos[indice].inicio;
    setAtual(indice);
    void el.play().catch(() => undefined);
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && fechar(como())}>
      <DialogContent
        ref={janela}
        tabIndex={-1}
        className="flex max-h-[92dvh] flex-col outline-none sm:max-w-3xl lg:max-w-[min(64rem,calc(100vw-3rem))]"
        // o foco fica na janela, não nos controles do vídeo: eles seguram o Esc no Chrome
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          janela.current?.focus();
        }}
        // o foco fica com quem o rodapé chamou (o campo do tema, o modal da chave)
        onCloseAutoFocus={(event) => event.preventDefault()}
        data-testid={`primeiro-uso-${roteiro.chave}`}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 pr-8">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)]">
              <img src="/brand/simbolo-ai.svg" alt="" className="size-4" />
            </span>
            {roteiro.titulo}
          </DialogTitle>
          <DialogDescription>
            Vídeo de {duracaoDoTutorial(roteiro.segundos)}. {roteiro.descricao}
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1 lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
          <div className="space-y-4">
            <div
              className="relative aspect-video overflow-hidden rounded-[12px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)]"
              aria-busy={carregando && !erro}
            >
              {carregando && !erro ? (
                <>
                  <Skeleton className="pointer-events-none absolute inset-0 rounded-none" />
                  <span role="status" className="sr-only">
                    Carregando o vídeo…
                  </span>
                </>
              ) : null}
              {erro ? (
                <p
                  role="alert"
                  className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[var(--via-text-muted)]"
                >
                  Não deu para carregar o vídeo. Siga os passos escritos.
                </p>
              ) : (
                <video
                  ref={video}
                  src={videoDoPrimeiroUso(roteiro.arquivo)}
                  poster={capaDoPrimeiroUso(roteiro.arquivo)}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={`Vídeo: ${roteiro.titulo}`}
                  onPlay={() => {
                    tocou.current = true;
                  }}
                  onTimeUpdate={(event) =>
                    setAtual(
                      passoNoTempo(
                        roteiro.passos,
                        event.currentTarget.currentTime,
                        roteiro.fimDosPassos,
                      ),
                    )
                  }
                  onLoadedMetadata={() => setCarregando(false)}
                  onError={() => setErro(true)}
                  className="relative size-full object-contain"
                >
                  <track kind="captions" srcLang="pt-BR" label="Português" src={legenda} />
                </video>
              )}
            </div>

            <section aria-labelledby="primeiro-uso-precisa" className="space-y-2">
              <h3 id="primeiro-uso-precisa" className="text-sm font-medium">
                Para fazer isso você precisa
              </h3>
              <ul className="space-y-2">
                {roteiro.precisa.map((n) => (
                  <li key={n.integracao}>
                    <Necessidade necessidade={n} estado={conexoes.estadoDe(n.integracao)} />
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="space-y-4">
            <p id="primeiro-uso-passos" className="via-eyebrow">
              Passo a passo
            </p>
            <ol className="-mt-2 space-y-1" aria-labelledby="primeiro-uso-passos">
              {roteiro.passos.map((passo, i) => (
                <li key={passo.texto}>
                  <button
                    type="button"
                    onClick={() => irAoPasso(i)}
                    aria-current={i === atual ? "step" : undefined}
                    disabled={erro}
                    className={cn(
                      "flex w-full gap-3 rounded-[10px] px-2 py-1.5 text-left text-sm text-[var(--via-text-primary)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
                      i === atual ? "bg-[var(--via-navy-06)]" : "hover:bg-[var(--via-navy-06)]",
                      erro && "cursor-default hover:bg-transparent",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      // selecionado = a tinta da linha; o círculo é o do modal das chaves
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--via-navy)] text-[13px] font-semibold text-[var(--via-navy)] tabular-nums"
                    >
                      {i + 1}
                    </span>
                    <span className="pt-0.5">
                      {partesDoPasso(passo.texto).map((parte, j) =>
                        parte.destaque ? (
                          <span
                            key={j}
                            className="rounded-[6px] bg-[var(--via-navy-06)] px-1.5 py-0.5 font-medium text-[var(--via-navy)] [box-decoration-break:clone] sm:whitespace-nowrap"
                          >
                            {parte.texto}
                          </span>
                        ) : (
                          <span key={j}>{parte.texto}</span>
                        ),
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ol>

            {roteiro.notas.length ? (
              <div className="space-y-1 border-t border-[var(--via-border-soft)] pt-3">
                {roteiro.notas.map((nota) => (
                  <p key={nota} className="text-[13px] text-[var(--via-text-muted)]">
                    {nota}
                  </p>
                ))}
              </div>
            ) : null}

            {roteiro.outrosLinks ? <OutrosLinks /> : null}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:items-center sm:gap-2">
          <p className="text-[13px] text-[var(--via-text-muted)] sm:mr-auto">
            Este vídeo abre só nesta primeira vez. Os passos ficam escritos na Ajuda.
          </p>
          <Button type="button" variant="outline" onClick={() => fechar("pulou")}>
            Pular
          </Button>
          {conferindo ? (
            <Button type="button" disabled>
              <Spinner />
              Conferindo as conexões…
            </Button>
          ) : faltando ? (
            <Button
              type="button"
              onClick={() => {
                fechar(como());
                openIntegration(faltando.integracao);
              }}
            >
              <BrandIcon name={faltando.integracao} className="size-4" />
              Conectar {nomeComArtigo(INTEGRATION_BY_ID[faltando.integracao])}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => {
                fechar(como());
                onProximo();
              }}
            >
              {roteiro.proximo}
              <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Uma linha do "Para fazer isso você precisa": ligada, uma linha; desligada, a trava. */
function Necessidade({
  necessidade,
  estado,
}: {
  necessidade: NecessidadeDoRoteiro;
  estado: ReturnType<ReturnType<typeof useConexoes>["estadoDe"]>;
}) {
  const item = INTEGRATION_BY_ID[necessidade.integracao];
  if (estado === "on") {
    return (
      <p className="flex items-center gap-2 text-sm">
        <BrandIcon name={necessidade.integracao} className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{item.name}</span>{" "}
          <span className="text-[var(--via-text-muted)]">· {necessidade.para}</span>
        </span>
        <span className="inline-flex items-center gap-1 font-medium">
          <Check className="size-4" aria-hidden="true" />
          Conectado
        </span>
      </p>
    );
  }
  // obrigatória desligada: o "Conectar o …" é o navy do rodapé; aqui só a linha
  if (!necessidade.semEla && estado === "off") {
    return (
      <p className="flex items-center gap-2 text-sm">
        <BrandIcon name={necessidade.integracao} className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{item.name}</span>{" "}
          <span className="text-[var(--via-text-muted)]">· {necessidade.para}</span>
        </span>
        <span className="font-medium">Falta conectar</span>
      </p>
    );
  }
  // opcional (ou sem conferir): a trava em outline, porque o navy do modal é o rodapé
  return (
    <ConexaoTrava
      integracao={necessidade.integracao}
      acao={necessidade.acao}
      ganho={necessidade.semEla}
      secundaria
      anunciar={false}
    />
  );
}

/** Os outros lugares que aceitam link, em texto curto (decisão do Samuel, 20/11). */
function OutrosLinks() {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex items-center gap-1.5 rounded-[8px] text-sm font-medium focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]">
        <ChevronRight
          className="size-4 transition-transform group-data-[state=open]:rotate-90"
          aria-hidden="true"
        />
        Outros links: onde colar um link no app
      </CollapsibleTrigger>
      <CollapsibleContent>
        <dl className="mt-2 space-y-2.5">
          {OUTROS_LINKS.map((link) => (
            <div key={link.onde} className="text-[13px]">
              <dt className="font-medium text-[var(--via-text-primary)]">{link.onde}</dt>
              <dd className="text-[var(--via-text-muted)]">
                {link.aceita} {link.custo}
              </dd>
            </div>
          ))}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}
