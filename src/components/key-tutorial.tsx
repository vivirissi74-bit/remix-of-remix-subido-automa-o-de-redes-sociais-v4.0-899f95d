import { ArrowUpRight, Info, Play } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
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
import { CONECTOR_SEM_ENDERECO } from "@/lib/endereco-da-instancia";
import type { BrandName } from "@/lib/brands";
import type { Integration } from "@/lib/integrations";
import {
  CONECTOR_TUTORIAL,
  duracaoDoTutorial,
  KEY_TUTORIALS,
  partesDoPasso,
  tutorialPoster,
  tutorialVideo,
} from "@/lib/key-tutorials";

// ---------------------------------------------------------------------------
// Vídeos de "como fazer" (feitos com a skill /brag, 19/11/2026). Um botão abre
// um segundo popup com o vídeo, os mesmos passos por escrito e a ação seguinte:
// - no modal da chave (onboarding e Ajustes › Integrações): "Ver como pegar a
//   chave" e "Abrir <site do provedor>";
// - no cartão do conector do Claude: "Ver como conectar" e o próprio
//   "Conectar ao Claude" (copia o endereço e abre o Claude).
// Desenho escolhido pelo Samuel: o modal fica como era e o vídeo abre por cima.
// ---------------------------------------------------------------------------

type Acao =
  | { rotulo: string; href: string }
  | {
      rotulo: string;
      onClick: () => void | Promise<void>;
      /** Para leitor de tela: o que o clique faz além do rótulo. */
      efeito: string;
      /** Sem como agir agora: o motivo e o próximo passo aparecem no lugar do botão. */
      motivo?: ReactNode;
    };

interface Tutorial {
  /** Nome do arquivo em public/tutoriais/chaves/ (sem extensão). */
  arquivo: string;
  titulo: string;
  /** O que fazer depois do vídeo (fica na descrição). */
  depois: string;
  marca: BrandName;
  segundos: number;
  passos: readonly string[];
  antes?: string;
  acao?: Acao;
  /** Rótulo do botão que fecha o tutorial (diz para onde volta). */
  voltar: string;
}

/**
 * Botão do modal da chave. Sem vídeo gravado para o provedor, não aparece.
 * `abrirSozinho`: o modal decide (abreTutorialSozinho) e o vídeo abre uma vez
 * por cima ao montar; fechado, o foco vai para o campo (`focoAoFechar`).
 */
export function KeyTutorialButton({
  item,
  abrirSozinho = false,
  focoAoFechar,
}: {
  item: Integration;
  abrirSozinho?: boolean | null;
  focoAoFechar?: () => void;
}) {
  const tutorial = KEY_TUTORIALS[item.id];
  if (!tutorial) return null;
  return (
    <TutorialVideoButton
      rotulo="Ver como pegar a chave"
      abrirSozinho={abrirSozinho}
      focoAoFechar={focoAoFechar}
      tutorial={{
        arquivo: item.id,
        titulo: `Como pegar a chave ${tutorial.titulo}`,
        depois: "Depois, volte, cole a chave no campo e clique em Conectar.",
        marca: item.brand,
        segundos: tutorial.segundos,
        passos: tutorial.passos,
        antes: tutorial.antes,
        acao: item.keyUrl ? { rotulo: `Abrir ${tutorial.site}`, href: item.keyUrl } : undefined,
        voltar: "Voltar para a chave",
      }}
    />
  );
}

/** Botão do cartão do conector: o "Conectar ao Claude" do vídeo é o mesmo do cartão. */
export function ConnectorTutorialButton({
  conectar,
  podeConectar,
  conferindo,
  abrirSozinho = false,
}: {
  conectar: () => void | Promise<void>;
  podeConectar: boolean;
  /** O endereço do conector ainda está sendo conferido. */
  conferindo: boolean;
  /** Abre o vídeo uma vez ao montar, como no modal da chave (modal "Conectar o Claude"). */
  abrirSozinho?: boolean | null;
}) {
  // sem endereço não há o que copiar: diz por quê, como o cartão
  const motivo = conferindo ? (
    <span className="inline-flex items-center gap-2">
      <Spinner />
      Conferindo o endereço do conector…
    </span>
  ) : !podeConectar ? (
    CONECTOR_SEM_ENDERECO
  ) : undefined;
  return (
    <TutorialVideoButton
      rotulo="Ver como conectar"
      abrirSozinho={abrirSozinho}
      tutorial={{
        arquivo: CONECTOR_TUTORIAL.arquivo,
        titulo: "Como conectar o seu Claude",
        depois: "Depois, clique em Conectar ao Claude e siga os passos.",
        marca: "claude",
        segundos: CONECTOR_TUTORIAL.segundos,
        passos: CONECTOR_TUTORIAL.passos,
        antes: CONECTOR_TUTORIAL.antes,
        acao: {
          rotulo: "Conectar ao Claude",
          onClick: conectar,
          efeito: "(copia o endereço e abre o Claude em nova aba)",
          motivo,
        },
        voltar: "Voltar ao conector",
      }}
    />
  );
}

function TutorialVideoButton({
  rotulo,
  tutorial,
  abrirSozinho = false,
  focoAoFechar,
}: {
  rotulo: string;
  tutorial: Tutorial;
  /** true abre uma vez ao montar; null espera a decisão; false não abre. */
  abrirSozinho?: boolean | null;
  focoAoFechar?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // aberto sem clique: ao fechar, o foco vai para onde a pessoa continua (o campo)
  const [sozinho, setSozinho] = useState(false);
  const decidido = useRef(false);
  useEffect(() => {
    if (decidido.current || abrirSozinho === null) return;
    decidido.current = true;
    if (abrirSozinho) {
      setSozinho(true);
      setOpen(true);
    }
  }, [abrirSozinho]);
  // o diálogo do tutorial não tem DialogTrigger: o foco volta à mão
  const botao = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={botao}
        type="button"
        variant="outline"
        aria-haspopup="dialog"
        onClick={() => {
          // abriu à mão: a abertura sozinha não acontece mais neste modal
          decidido.current = true;
          setSozinho(false);
          setOpen(true);
        }}
      >
        <Play aria-hidden="true" />
        {rotulo}
      </Button>
      {open ? (
        <TutorialDialog
          tutorial={tutorial}
          onClose={() => setOpen(false)}
          voltarFoco={() => (sozinho && focoAoFechar ? focoAoFechar() : botao.current?.focus())}
        />
      ) : null}
    </>
  );
}

function TutorialDialog({
  tutorial,
  onClose,
  voltarFoco,
}: {
  tutorial: Tutorial;
  onClose: () => void;
  voltarFoco: () => void;
}) {
  // A capa e os controles aparecem desde o começo; o esqueleto fica ATRÁS do
  // vídeo até a capa chegar (ou por no máximo 4 s). Assim, navegador que adia
  // o carregamento até o toque (iPhone, economia de dados) nunca prende a tela.
  const janela = useRef<HTMLDivElement>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    const capa = new Image();
    const pronto = () => setCarregando(false);
    capa.onload = pronto;
    capa.onerror = pronto;
    capa.src = tutorialPoster(tutorial.arquivo);
    const prazo = window.setTimeout(pronto, 4000);
    return () => {
      capa.onload = null;
      capa.onerror = null;
      window.clearTimeout(prazo);
    };
  }, [tutorial.arquivo]);

  const acao = tutorial.acao;

  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      {/* título e rodapé fixos; vídeo e passos rolam no meio (notebook de 768 px) */}
      <DialogContent
        ref={janela}
        tabIndex={-1}
        className="flex max-h-[92dvh] flex-col outline-none sm:max-w-3xl lg:max-w-[min(64rem,calc(100vw-3rem))]"
        // o foco fica na janela, não nos controles do vídeo: eles seguram o Esc no Chrome
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          janela.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          voltarFoco();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 pr-8">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)]">
              <BrandIcon name={tutorial.marca} className="size-4" />
            </span>
            {tutorial.titulo}
          </DialogTitle>
          <DialogDescription>
            Vídeo de {duracaoDoTutorial(tutorial.segundos)}. {tutorial.depois}
          </DialogDescription>
        </DialogHeader>

        {/* tela larga: vídeo e passos lado a lado, os dois visíveis sem rolar;
            tela estreita: um embaixo do outro */}
        <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1 lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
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
                Não deu para carregar o vídeo. Siga os passos abaixo.
              </p>
            ) : (
              <video
                key={tutorial.arquivo}
                src={tutorialVideo(tutorial.arquivo)}
                poster={tutorialPoster(tutorial.arquivo)}
                controls
                playsInline
                preload="metadata"
                aria-label={`Vídeo: ${tutorial.titulo}`}
                onLoadedMetadata={() => setCarregando(false)}
                onError={() => setErro(true)}
                className="relative size-full object-contain"
              />
            )}
          </div>

          {/* a instrução é crítica (pedido do Samuel, 20/11/2026): passos com número
              em navy, o que a pessoa procura na tela em destaque, e o "antes" à parte */}
          <div className="space-y-4">
            {tutorial.antes ? (
              <div className="flex gap-3 rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] px-4 py-3">
                <Info
                  className="mt-0.5 size-[18px] shrink-0 text-[var(--via-navy)]"
                  aria-hidden="true"
                />
                <p className="text-sm leading-6 text-[var(--via-text-body)]">
                  <span className="font-medium text-[var(--via-text-primary)]">
                    Antes de começar:{" "}
                  </span>
                  {tutorial.antes}
                </p>
              </div>
            ) : null}

            <div className="space-y-3">
              <p id="passo-a-passo" className="via-eyebrow">
                Passo a passo
              </p>
              <ol className="space-y-3" aria-labelledby="passo-a-passo">
                {tutorial.passos.map((passo, index) => (
                  <li key={passo} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--via-navy)] text-[13px] font-semibold text-[var(--via-navy)] tabular-nums"
                    >
                      {index + 1}
                    </span>
                    <span className="pt-0.5 text-[15px] leading-6 text-[var(--via-text-primary)]">
                      <span className="sr-only">Passo {index + 1}: </span>
                      {partesDoPasso(passo).map((parte, i) =>
                        parte.destaque ? (
                          <span
                            key={i}
                            className="rounded-[6px] bg-[var(--via-navy-06)] px-1.5 py-0.5 font-medium text-[var(--via-navy)] [box-decoration-break:clone] sm:whitespace-nowrap"
                          >
                            {parte.texto}
                          </span>
                        ) : (
                          <span key={i}>{parte.texto}</span>
                        ),
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose}>
            {tutorial.voltar}
          </Button>
          {acao && "href" in acao ? (
            <Button asChild>
              {/* abre o site em outra aba e fecha o tutorial: na volta, a pessoa cai no campo */}
              <a href={acao.href} target="_blank" rel="noreferrer" onClick={onClose}>
                {acao.rotulo}
                <ArrowUpRight aria-hidden="true" />
                <span className="sr-only">(abre em nova aba)</span>
              </a>
            </Button>
          ) : acao?.motivo ? (
            <p role="status" className="text-sm text-[var(--via-text-muted)] sm:max-w-sm">
              {acao.motivo}
            </p>
          ) : acao ? (
            <Button
              type="button"
              onClick={() => {
                onClose();
                void acao.onClick();
              }}
            >
              {acao.rotulo}
              <ArrowUpRight aria-hidden="true" />
              <span className="sr-only">{acao.efeito}</span>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
