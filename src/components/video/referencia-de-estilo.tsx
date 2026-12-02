import {
  ArrowLeftRight,
  FileVideoCamera,
  Info,
  Link2,
  ListTree,
  PenLine,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  ReferenciaDeVideoError,
  useLerReferencia,
  useTregConectado,
  type LeituraDaReferencia,
} from "@/hooks/use-referencia-de-video";
import { humanizeModelId } from "@/hooks/use-video-models";
import {
  LISTA_DO_CAMPO,
  NOME_DO_CAMPO,
  planoDaCena as planoDaCenaNaOrdem,
  REFERENCIA_MAX_S,
  resumoDoEstilo,
  type CampoDoPlano,
  type EstiloDaReferencia,
  type PlanoDaReferencia,
  type ReferenciaDoVideo,
} from "@/lib/estilo-da-referencia";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import {
  apagarPlano,
  foraDoEnvio,
  frasesDoFora,
  lerLinkDaReferencia,
  linhaDaTroca,
  linhaDeUso,
  linkCurto,
  mensagemDoErro,
  MODELO_DA_LEITURA,
  mudarPlano,
  opcaoDoCampo,
  planoDepoisDeApagar,
  podeLimpar,
  precoDaLeitura,
  proximoDepoisDeLer,
  rotuloDoCampo,
  TEMPO_DA_LEITURA,
  tempoDoPlano,
  textoDaConfirmacao,
  type LinkDaReferencia,
} from "@/lib/referencia-de-video";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// "Referência de estilo" no campo da cena (protótipo em
// docs/prototipos/video-referencia.html). A pessoa cola o link de um vídeo; a
// IA inclusa assiste e devolve só o estilo (por plano: enquadramento, câmera,
// luz; no geral: ritmo), em listas fechadas. A referência vale para o vídeo
// inteiro e cada cena usa um plano dela. Pessoas, falas, textos e logo do
// original nunca entram.
//
// Fácil de achar e discreta: a entrada é um botão de texto (`botao`) e o painel e
// o selo vêm à parte (`acima`), separados do texto do prompt; quem encaixa decide
// onde (na linha do tempo, o passo 1 da cena, "Referência"). A ação navy da tela
// continua sendo o Gerar: aqui tudo é contorno ou texto.
//
// A leitura leva até 2 minutos e é trabalho em segundo plano: a confirmação
// fecha na hora e o andamento fica no painel (não prende a tela). `lendo` volta
// para a página poder segurar o Gerar enquanto isso.
//
// Enquanto `envio` não vier (o adaptador que monta o que vai ao modelo é de um
// lote futuro), o estilo fica guardado no vídeo e a tela não promete que ele já
// muda o prompt.
//
// Quem encaixa usa só o hook `useReferenciaDeEstilo`: a referência e o plano da
// cena moram no estado de quem chama.
// ---------------------------------------------------------------------------

export interface ReferenciaDeEstiloProps {
  referencia: ReferenciaDoVideo | null;
  onChange: (referencia: ReferenciaDoVideo | null) => void;
  /** nome do modelo de vídeo escolhido na cena, para o texto do selo */
  modelo: string;
  /** índice do plano da referência usado nesta cena, e a troca */
  plano: number;
  onPlano: (indice: number) => void;
  /** ordem da cena no vídeo (1 = primeira): a referência nova começa no plano dela */
  ordem?: number;
  /** o que vai ao modelo nesta cena, quando o adaptador souber dizer (opcional) */
  envio?: { texto: string; fora: string[]; estado?: "montando" | "falhou" } | null;
  desabilitado?: boolean;
  /** o nome do botão que abre o painel (padrão: "Referência") */
  rotulo?: string;
}

const TEXTO_PEQUENO = "text-[13px]";
/** Botão de texto da barra do campo e do selo: o mesmo do "Melhorar prompt". */
const BOTAO_DE_TEXTO = "h-7 px-2 text-[13px]";
/**
 * Pílula sem a classe `rounded-full`: o revenue.css (sem camada) pega todo
 * `<button>` com `rounded-full` e `border` e o apaga para chip de 11 px. O
 * `ds-btn` já escapa da regra; aqui nenhum botão nosso fica com as duas classes.
 */
const PILULA = "rounded-[999px]";
const ORDEM_DOS_CAMPOS: CampoDoPlano[] = ["enquadramento", "camera", "luz"];
const NAO_DEFINIR = "__nao_definir__";
/** O efeito de conclusão fica à vista um tempo e sai sozinho (ou no primeiro clique no selo). */
const CONCLUSAO_MS = 12_000;

const NOME_DA_IA_DA_LEITURA = humanizeModelId(MODELO_DA_LEITURA);

type LinkLido = Extract<LinkDaReferencia, { ok: true }>;

/**
 * O foco está livre para a tela mover? Só quando ele se perdeu (no body) ou
 * está dentro da própria referência: quem está escrevendo a cena não perde o
 * cursor quando a leitura termina.
 */
function focoLivre(area: HTMLElement | null): boolean {
  if (typeof document === "undefined") return false;
  const ativo = document.activeElement;
  return !ativo || ativo === document.body || Boolean(area?.contains(ativo));
}

export function useReferenciaDeEstilo({
  referencia,
  onChange,
  modelo,
  plano,
  onPlano,
  ordem,
  envio = null,
  desabilitado = false,
  rotulo = "Referência",
}: ReferenciaDeEstiloProps): { botao: ReactNode; acima: ReactNode; lendo: boolean } {
  const painelId = useId();
  const estiloId = useId();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [verEstilo, setVerEstilo] = useState(false);
  const [recemLida, setRecemLida] = useState(false);
  const [fora, setFora] = useState<string[]>([]);
  const [troca, setTroca] = useState<{ de: string; para: string } | null>(null);
  const [modeloVisto, setModeloVisto] = useState(modelo);
  const comEnvio = Boolean(envio);

  // As props de agora para o que roda depois (fim da leitura, Desfazer do
  // toast): a pessoa segue escrevendo a cena durante a leitura, e um onChange
  // velho, guardado no clique, gravaria por cima do que ela fez.
  const atuais = useRef({ referencia, onChange, onPlano, ordem });
  useEffect(() => {
    atuais.current = { referencia, onChange, onPlano, ordem };
  });

  // Foco: volta ao "Referência" quando o painel fecha e vai ao "Ver estilo"
  // quando a leitura termina (se ninguém estiver escrevendo em outro lugar).
  const abrirRef = useRef<HTMLButtonElement>(null);
  const verEstiloRef = useRef<HTMLButtonElement>(null);
  const areaRef = useRef<HTMLElement>(null);
  const focoPendente = useRef<"abrir" | "ver-estilo" | null>(null);
  useEffect(() => {
    const alvo = focoPendente.current;
    if (!alvo) return;
    focoPendente.current = null;
    (alvo === "abrir" ? abrirRef.current : verEstiloRef.current)?.focus();
  });

  const ler = useLerReferencia();
  const treg = useTregConectado();
  const { isAdmin } = useIsAdmin();
  const lendo = ler.isPending;
  const link = useMemo(() => lerLinkDaReferencia(texto), [texto]);

  // Trocou o modelo da cena com a referência posta: o selo diz que nada foi lido
  // de novo (estado de agora depois da ação). Derivado do prop durante a render.
  if (modelo !== modeloVisto) {
    setModeloVisto(modelo);
    setTroca(
      referencia && modeloVisto.trim() && modelo.trim() ? { de: modeloVisto, para: modelo } : null,
    );
  }

  // o plano da cena sempre dentro da referência de agora
  const total = referencia?.estilo.planos.length ?? 0;
  useEffect(() => {
    if (total > 0 && (plano < 0 || plano >= total))
      onPlano(Math.min(Math.max(plano, 0), total - 1));
  }, [total, plano, onPlano]);

  useEffect(() => {
    if (!recemLida) return;
    const id = window.setTimeout(() => setRecemLida(false), CONCLUSAO_MS);
    return () => window.clearTimeout(id);
  }, [recemLida]);

  const erro = ler.error;
  const erroDoTreg = erro instanceof ReferenciaDeVideoError && erro.conectar === "treg";
  const instagram = link.ok && link.plataforma === "instagram";
  // sem token do Treg no cofre: no lugar do botão, o caminho para conectar
  const precisaDoTreg = instagram && treg.conhecido && !treg.conectado;
  // Treg recusado: a consulta de chaves é relida antes de o erro aparecer
  // (useLerReferencia). Qualquer releitura depois disso (o admin conectou ou
  // trocou o token, a pessoa voltou para a aba) tira o aviso e o botão volta:
  // estado de agora depois da ação, sem recarregar.
  const relidaNoErro = useRef<number | null>(null);
  const limparErro = ler.reset;
  useEffect(() => {
    if (!erroDoTreg) {
      relidaNoErro.current = null;
      return;
    }
    if (relidaNoErro.current === null) {
      relidaNoErro.current = treg.relidaEm;
      return;
    }
    if (treg.relidaEm !== relidaNoErro.current) limparErro();
  }, [erroDoTreg, treg.relidaEm, limparErro]);
  const podeLer =
    link.ok && !lendo && !desabilitado && !precisaDoTreg && !(instagram && treg.carregando);

  // Ler gasta (Treg e créditos de IA): o clique abre a confirmação, como no Criar.
  // guarda o link confirmado: o diálogo segue com ele até fechar
  const [confirmando, setConfirmando] = useState<LinkLido | null>(null);
  const pedirLeitura = () => {
    if (podeLer && link.ok) setConfirmando(link);
  };

  /** Chegou a leitura: a referência nova entra e a cena começa no plano da ordem dela. */
  const aplicarLeitura = (lida: LeituraDaReferencia) => {
    const agora = atuais.current;
    focoPendente.current = focoLivre(areaRef.current) ? "ver-estilo" : null;
    agora.onChange(lida.referencia);
    agora.onPlano(planoDaCenaNaOrdem(lida.referencia.estilo, agora.ordem ?? 1));
    setFora(lida.fora);
    setAberto(false);
    setTexto("");
    setVerEstilo(false);
    setTroca(null);
    setRecemLida(true);
  };

  /**
   * A leitura leva até 2 minutos: a confirmação só dispara e fecha na hora. O
   * andamento fica no painel (status no próprio item) e o erro também, com o
   * próximo passo (role="alert").
   */
  const lerConfirmado = async () => {
    if (!confirmando) return;
    ler.mutate({ url: confirmando.url }, { onSuccess: aplicarLeitura });
  };

  const mudarTexto = (valor: string) => {
    setTexto(valor);
    if (ler.isError) ler.reset();
  };

  const fechar = () => {
    setAberto(false);
    focoPendente.current = "abrir";
    if (ler.isError) ler.reset();
  };

  // Desfazer seguro: só volta se a referência de agora ainda for a que a ação
  // deixou (a mesma, por identidade). Editou depois ou leu outra (paga)? Não faz nada.
  const remover = () => {
    if (!referencia) return;
    const anterior = { referencia, plano, fora };
    onChange(null);
    setVerEstilo(false);
    setRecemLida(false);
    setTroca(null);
    setFora([]);
    focoPendente.current = "abrir";
    toast("Referência removida", {
      action: {
        label: "Desfazer",
        onClick: () => {
          const agora = atuais.current;
          if (agora.referencia != null) return;
          agora.onChange(anterior.referencia);
          agora.onPlano(anterior.plano);
          setFora(anterior.fora);
        },
      },
    });
  };

  const mudarCampo = (indice: number, campo: CampoDoPlano, valor: string | null) => {
    if (!referencia) return;
    const estilo = mudarPlano(referencia.estilo, indice, campo, valor);
    if (estilo !== referencia.estilo) onChange({ ...referencia, estilo });
  };

  const apagar = (indice: number) => {
    if (!referencia) return;
    const estilo = apagarPlano(referencia.estilo, indice);
    if (estilo === referencia.estilo) return;
    const anterior = { referencia, plano };
    const deixada: ReferenciaDoVideo = { ...referencia, estilo };
    onChange(deixada);
    const novo = planoDepoisDeApagar(plano, indice, estilo.planos.length);
    if (novo !== plano) onPlano(novo);
    toast("Plano apagado", {
      action: {
        label: "Desfazer",
        onClick: () => {
          const agora = atuais.current;
          if (agora.referencia !== deixada) return;
          agora.onChange(anterior.referencia);
          agora.onPlano(anterior.plano);
        },
      },
    });
  };

  const botao =
    referencia || lendo ? null : (
      <Button
        ref={abrirRef}
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          BOTAO_DE_TEXTO,
          aberto && "bg-[var(--via-navy-06)] text-[var(--via-text-primary)]",
        )}
        aria-expanded={aberto}
        aria-controls={aberto ? painelId : undefined}
        disabled={desabilitado}
        onClick={() => (aberto ? fechar() : setAberto(true))}
        data-testid="referencia-abrir"
      >
        <Link2 aria-hidden="true" />
        {rotulo}
      </Button>
    );

  let acima: ReactNode = null;
  if (referencia) {
    const planoDaCena = Math.min(Math.max(plano, 0), Math.max(total - 1, 0));
    acima = (
      <section
        ref={areaRef}
        aria-label="Referência de estilo"
        className="mb-2 overflow-hidden rounded-[var(--via-radius-md)] border border-[var(--via-navy-16)] bg-[var(--via-navy-03)]"
        data-testid="referencia-selo"
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-2">
          <IconeDaPlataforma plataforma={referencia.plataforma} />
          <div className="min-w-0 flex-1">
            <p className={cn("flex min-w-0 flex-wrap items-baseline gap-x-1.5", TEXTO_PEQUENO)}>
              <span
                className="max-w-full truncate font-medium text-[var(--via-text-primary)]"
                title={referencia.url ?? undefined}
              >
                {linkCurto(referencia.url)}
              </span>
              <span className="text-[var(--via-text-muted)]">
                {referencia.autor ? `· @${referencia.autor.replace(/^@/, "")} ` : ""}·{" "}
                {resumoDoEstilo(referencia.estilo)}
              </span>
            </p>
            <p className={cn("text-[var(--via-text-body)]", TEXTO_PEQUENO)}>
              Copiamos só câmera, luz e ritmo. Pessoas, falas, textos e logo do original não entram.
            </p>
          </div>
          {/* em tela estreita as ações descem para a linha de baixo e o texto fica inteiro */}
          <div className="flex w-full items-center gap-0.5 sm:w-auto">
            <Button
              ref={verEstiloRef}
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                BOTAO_DE_TEXTO,
                verEstilo && "bg-[var(--via-navy-06)] text-[var(--via-text-primary)]",
              )}
              aria-expanded={verEstilo}
              aria-controls={verEstilo ? estiloId : undefined}
              onClick={() => {
                setVerEstilo((v) => !v);
                setRecemLida(false);
              }}
              data-testid="referencia-ver-estilo"
            >
              <ListTree aria-hidden="true" />
              {verEstilo ? "Fechar" : "Ver estilo"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={BOTAO_DE_TEXTO}
              disabled={desabilitado}
              onClick={remover}
              data-testid="referencia-remover"
            >
              <X aria-hidden="true" />
              Remover
            </Button>
          </div>
        </div>

        {troca ? (
          <p
            role="status"
            className={cn(
              "flex gap-2 border-t border-[var(--via-navy-10)] bg-[var(--via-navy-06)] px-3 py-2 text-[var(--via-text-primary)]",
              TEXTO_PEQUENO,
            )}
          >
            <ArrowLeftRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {linhaDaTroca(troca.de, troca.para)}
          </p>
        ) : null}

        <p
          className={cn(
            "flex gap-2 border-t border-[var(--via-navy-10)] bg-[var(--via-surface)] px-3 py-2 text-[var(--via-text-body)]",
            TEXTO_PEQUENO,
          )}
          data-testid="referencia-uso"
        >
          <PenLine
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-[var(--via-text-primary)]"
          />
          {linhaDeUso(modelo, comEnvio)}
        </p>

        {recemLida ? (
          <div className="border-t border-[var(--via-navy-10)] bg-[var(--via-surface)] px-3 py-2.5">
            <SuccessBurst compacto title="Referência lida" detail={proximoDepoisDeLer(comEnvio)} />
          </div>
        ) : null}

        {verEstilo ? (
          <EstiloLido
            id={estiloId}
            estilo={referencia.estilo}
            planoDaCena={planoDaCena}
            modelo={modelo}
            envio={envio}
            foraDaLeitura={fora}
            desabilitado={desabilitado}
            onPlano={onPlano}
            onMudar={mudarCampo}
            onApagar={apagar}
          />
        ) : null}
      </section>
    );
  } else if (aberto || lendo) {
    acima = (
      <section
        ref={areaRef}
        id={painelId}
        aria-label="Referência de estilo"
        aria-busy={lendo}
        className="mb-2 space-y-2.5 rounded-[var(--via-radius-md)] border border-[var(--via-navy-30)] bg-[var(--via-surface)] p-3.5"
        data-testid="referencia-painel"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-[var(--via-text-primary)]">Referência de estilo</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={BOTAO_DE_TEXTO}
            disabled={lendo}
            onClick={fechar}
          >
            <X aria-hidden="true" />
            Fechar
          </Button>
        </div>

        <Input
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          aria-label="Link do vídeo de referência"
          placeholder="Cole o link do vídeo"
          value={texto}
          disabled={lendo || desabilitado}
          onChange={(event) => mudarTexto(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            pedirLeitura();
          }}
          data-testid="referencia-link"
        />

        {/* sem aria-live: o motivo do link não é anunciado a cada tecla; o anúncio é o status da leitura */}
        <div className="space-y-2.5">
          {link.ok ? (
            <>
              <p className={cn("flex gap-2 text-[var(--via-text-body)]", TEXTO_PEQUENO)}>
                <IconeDaPlataforma plataforma={link.plataforma} className="mt-0.5" />
                <span>
                  <span className="font-medium text-[var(--via-text-primary)]">
                    {link.rotulo}
                    {link.autor ? ` de @${link.autor}` : ""}.
                  </span>{" "}
                  Copiamos só o estilo: planos, câmera, luz e ritmo. Pessoas, falas, textos e logo
                  do vídeo original não entram, e o vídeo não fica guardado.
                </span>
              </p>
              <dl className="border-t border-[var(--via-navy-10)]" data-testid="referencia-custo">
                <LinhaDeCusto
                  rotulo="Leitura"
                  marca={
                    link.custo.leitura ? (
                      <BrandIcon name="treg" className="size-4" />
                    ) : (
                      <Link2 aria-hidden="true" className="size-4 shrink-0" />
                    )
                  }
                  quem={link.custo.leitura ? link.custo.leitura.por : "Direto do arquivo"}
                  preco={precoDaLeitura(link.custo.leitura)}
                />
                <LinhaDeCusto
                  rotulo="Análise"
                  marca={<BrandIcon name="gemini" className="size-4" />}
                  quem={`IA inclusa · ${NOME_DA_IA_DA_LEITURA}`}
                  preco="Sem estimativa · créditos de IA do Lovable"
                />
              </dl>
              <p className={cn("text-[var(--via-text-muted)]", TEXTO_PEQUENO)}>
                A leitura do vídeo é sempre pela IA inclusa, a única que assiste vídeo. Referência
                de até {REFERENCIA_MAX_S} s: o que passar disso não é lido.
              </p>
            </>
          ) : (
            <p
              className={cn(
                TEXTO_PEQUENO,
                texto.trim() ? "text-[var(--via-text-primary)]" : "text-[var(--via-text-muted)]",
              )}
              data-testid="referencia-motivo"
            >
              {link.motivo}
            </p>
          )}
        </div>

        {/* o logo do Treg fica só na linha "Leitura" (logo uma vez por componente) */}
        {precisaDoTreg ? (
          <div className="space-y-2" role={erroDoTreg ? "alert" : undefined}>
            <p className="text-sm text-[var(--via-text-primary)]">
              {isAdmin
                ? "Conecte o Treg para ler vídeos do Instagram."
                : "Um administrador conecta o Treg em Ajustes › Integrações. Enquanto isso, cole o link direto do arquivo de vídeo."}
            </p>
            {isAdmin ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={PILULA}
                  disabled={desabilitado}
                  onClick={() => openIntegration("treg")}
                  data-testid="referencia-conectar-treg"
                >
                  Conectar o Treg
                </Button>
                <span className={cn("text-[var(--via-text-muted)]", TEXTO_PEQUENO)}>
                  ou cole o link direto do arquivo de vídeo
                </span>
              </div>
            ) : null}
          </div>
        ) : erro && !lendo ? (
          <div className="space-y-2" role="alert" data-testid="referencia-erro">
            <p className="text-sm text-[var(--via-text-primary)]">
              {mensagemDoErro(
                humanizeError(erro.message),
                erro instanceof ReferenciaDeVideoError ? erro.code : null,
                isAdmin,
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {erroDoTreg && isAdmin ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={PILULA}
                  disabled={desabilitado}
                  onClick={() => openIntegration("treg")}
                >
                  Conectar o Treg
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={PILULA}
                disabled={!podeLer}
                onClick={pedirLeitura}
                data-testid="referencia-tentar-de-novo"
              >
                <RotateCcw aria-hidden="true" />
                Tentar de novo
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <p
              role="status"
              className={cn("text-[var(--via-text-body)]", TEXTO_PEQUENO, !lendo && "sr-only")}
            >
              {lendo
                ? `Lendo o link e assistindo o vídeo. Leva até ${TEMPO_DA_LEITURA}. Pode continuar escrevendo a cena; não saia desta tela.`
                : ""}
            </p>
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={PILULA}
                disabled={!podeLer}
                onClick={pedirLeitura}
                data-testid="referencia-ler"
              >
                {lendo ? <Spinner /> : null}
                {lendo ? "Lendo a referência…" : "Ler referência"}
              </Button>
            </div>
          </div>
        )}
      </section>
    );
  }

  // Montado à parte do painel. O onConfirm só dispara a leitura e volta, então
  // o diálogo fecha na hora; o andamento segue no painel.
  const confirmacao = confirmando ? (
    <ConfirmDialog
      open
      onOpenChange={(aberta) => {
        if (!aberta) setConfirmando(null);
      }}
      title="Ler esta referência?"
      description={textoDaConfirmacao(confirmando, NOME_DA_IA_DA_LEITURA, comEnvio)}
      confirmLabel="Ler referência"
      busyLabel="Lendo a referência…"
      onConfirm={lerConfirmado}
    />
  ) : null;

  return {
    botao,
    acima:
      acima || confirmacao ? (
        <>
          {acima}
          {confirmacao}
        </>
      ) : null,
    lendo,
  };
}

function IconeDaPlataforma({
  plataforma,
  className,
}: {
  plataforma: ReferenciaDoVideo["plataforma"];
  className?: string;
}) {
  if (plataforma === "instagram")
    return <BrandIcon name="instagram" className={cn("size-4", className)} />;
  if (plataforma === "tiktok")
    return <BrandIcon name="tiktok" className={cn("size-4", className)} />;
  return (
    <FileVideoCamera
      aria-hidden="true"
      className={cn("size-4 shrink-0 text-[var(--via-text-muted)]", className)}
    />
  );
}

/** Uma linha de custo, sempre à vista antes de ler: quem faz e quanto custa. */
function LinhaDeCusto({
  rotulo,
  marca,
  quem,
  preco,
}: {
  rotulo: string;
  marca: ReactNode;
  quem: string;
  preco: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-[var(--via-navy-10)] py-2",
        TEXTO_PEQUENO,
      )}
    >
      <dt className="w-16 shrink-0 text-[var(--via-text-muted)]">{rotulo}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-1.5 text-[var(--via-text-primary)]">
        {marca}
        <span>{quem}</span>
      </dd>
      <dd className="font-medium text-[var(--via-text-primary)]">{preco}</dd>
    </div>
  );
}

/** "Ver estilo": cada plano com as três listas fechadas, o plano da cena e a lixeira. */
function EstiloLido({
  id,
  estilo,
  planoDaCena,
  modelo,
  envio,
  foraDaLeitura,
  desabilitado,
  onPlano,
  onMudar,
  onApagar,
}: {
  id: string;
  estilo: EstiloDaReferencia;
  planoDaCena: number;
  modelo: string;
  envio: { texto: string; fora: string[]; estado?: "montando" | "falhou" } | null;
  foraDaLeitura: string[];
  desabilitado: boolean;
  onPlano: (indice: number) => void;
  onMudar: (indice: number, campo: CampoDoPlano, valor: string | null) => void;
  onApagar: (indice: number) => void;
}) {
  const nomeDoModelo = modelo.trim() || "modelo";
  const unico = estilo.planos.length <= 1;
  const motivoDaLixeiraId = useId();
  const frasesDeFora = frasesDoFora(foraDaLeitura);
  const doEnvio = envio ? foraDoEnvio(envio.fora) : null;
  return (
    <div
      id={id}
      className="space-y-3 border-t border-[var(--via-navy-10)] bg-[var(--via-surface)] p-3"
      data-testid="referencia-estilo"
    >
      <p className={cn("font-medium text-[var(--via-text-primary)]", TEXTO_PEQUENO)}>
        Estilo lido da referência · {resumoDoEstilo(estilo)}
      </p>
      {doEnvio?.ritmoSoComVariosPlanos ? (
        <p className={cn("text-[var(--via-text-muted)]", TEXTO_PEQUENO)}>
          O ritmo de corte só entra em cena com mais de um plano; aqui cada cena é um plano.
        </p>
      ) : null}
      <ul className="border-t border-[var(--via-navy-10)]">
        {estilo.planos.map((plano, indice) => {
          const nesta = indice === planoDaCena;
          const tempo = tempoDoPlano(plano);
          return (
            <li
              key={`${indice}-${plano.inicio_s}`}
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--via-navy-10)] py-2",
                nesta && "-mx-3 bg-[var(--via-navy-04)] px-3",
              )}
              data-testid="referencia-plano"
            >
              <span
                className={cn(
                  "w-[4.75rem] shrink-0 font-medium text-[var(--via-text-primary)] tabular-nums",
                  TEXTO_PEQUENO,
                )}
              >
                {tempo}
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {ORDEM_DOS_CAMPOS.map((campo) => (
                  <ListaDoCampo
                    key={campo}
                    campo={campo}
                    plano={plano}
                    indice={indice}
                    desabilitado={desabilitado}
                    onMudar={onMudar}
                  />
                ))}
              </div>
              {/* em tela estreita as ações descem para a linha de baixo e as listas ficam inteiras */}
              <div className="flex w-full items-center gap-1 sm:w-auto">
                {/* opção, não ação: outline com aria-pressed é o chip da casa (styles.css),
                    selecionado = fio navy + tinta leve. O rótulo não muda; o estado é o aria-pressed. */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={PILULA}
                  aria-pressed={nesta}
                  disabled={desabilitado}
                  onClick={() => (nesta ? undefined : onPlano(indice))}
                  data-testid="referencia-usar-plano"
                >
                  Usar nesta cena
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={`Apagar este plano (${tempo})`}
                  aria-describedby={unico ? motivoDaLixeiraId : undefined}
                  title={unico ? "O vídeo precisa de pelo menos um plano." : "Apagar este plano"}
                  disabled={desabilitado || unico}
                  onClick={() => onApagar(indice)}
                  data-testid="referencia-apagar-plano"
                >
                  <Trash2 aria-hidden="true" />
                </Button>
                {unico ? (
                  <span id={motivoDaLixeiraId} className="sr-only">
                    O vídeo precisa de pelo menos um plano.
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <p className={cn("flex gap-1.5 text-[var(--via-text-muted)]", TEXTO_PEQUENO)}>
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {envio
          ? "Corrija escolhendo na lista. O que a lista não cobre, escreva no texto da cena."
          : "Corrija escolhendo na lista. Por enquanto, para a cena seguir este estilo, escreva câmera e luz no texto da cena."}
      </p>
      {frasesDeFora.map((frase) => (
        <p
          key={frase}
          className={cn("text-[var(--via-text-muted)]", TEXTO_PEQUENO)}
          data-testid="referencia-fora"
        >
          {frase}
        </p>
      ))}
      {envio ? (
        <div
          className="space-y-1.5"
          data-testid="referencia-envio"
          aria-busy={envio.estado === "montando" || undefined}
        >
          <p className={cn("font-medium text-[var(--via-text-primary)]", TEXTO_PEQUENO)}>
            O que vai ao {nomeDoModelo}
          </p>
          {envio.estado === "montando" ? (
            <>
              <Skeleton className="h-16 w-full" aria-hidden="true" />
              <p className="sr-only" role="status">
                Montando o texto que vai ao {nomeDoModelo}…
              </p>
            </>
          ) : envio.estado === "falhou" ? (
            <p className={cn("text-[var(--via-text-muted)]", TEXTO_PEQUENO)} role="status">
              Não deu para mostrar o texto agora. No Gerar, o estilo vai ao {nomeDoModelo} do mesmo
              jeito.
            </p>
          ) : (
            <pre
              className={cn(
                "select-text whitespace-pre-wrap break-words rounded-[var(--via-radius-md)] border border-[var(--via-navy-10)] bg-[var(--via-gray-50)] px-3 py-2.5 font-mono leading-relaxed text-[var(--via-text-body)]",
                TEXTO_PEQUENO,
              )}
            >
              {envio.texto}
            </pre>
          )}
          {doEnvio?.frases.length ? (
            <div className={cn("text-[var(--via-text-muted)]", TEXTO_PEQUENO)}>
              <p>Não entrou nesta cena:</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {doEnvio.frases.map((frase) => (
                  <li key={frase}>{frase}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Uma lista fechada do plano. O valor aparece inteiro: a largura segue o texto e quebra se faltar espaço. */
function ListaDoCampo({
  campo,
  plano,
  indice,
  desabilitado,
  onMudar,
}: {
  campo: CampoDoPlano;
  plano: PlanoDaReferencia;
  indice: number;
  desabilitado: boolean;
  onMudar: (indice: number, campo: CampoDoPlano, valor: string | null) => void;
}) {
  const valor = plano[campo];
  // tirar o único valor do plano deixaria o plano vazio: "Não definir" trava, com o motivo
  const travado = valor !== null && !podeLimpar(plano, campo);
  const motivoId = useId();
  return (
    <>
      <Select
        value={valor ?? NAO_DEFINIR}
        disabled={desabilitado}
        onValueChange={(novo) => onMudar(indice, campo, novo === NAO_DEFINIR ? null : novo)}
      >
        <SelectTrigger
          aria-label={`${NOME_DO_CAMPO[campo]} do plano ${indice + 1}`}
          className={cn(
            "h-auto min-h-8 w-auto max-w-full gap-1.5 whitespace-normal px-3 py-1 text-left text-[var(--via-text-primary)] hover:bg-[var(--via-navy-06)] [&>span]:line-clamp-none",
            PILULA,
            TEXTO_PEQUENO,
          )}
          data-testid={`referencia-lista-${campo}`}
        >
          <SelectValue>{rotuloDoCampo(campo, valor)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            value={NAO_DEFINIR}
            disabled={travado}
            aria-describedby={travado ? motivoId : undefined}
          >
            Não definir
          </SelectItem>
          {Object.keys(LISTA_DO_CAMPO[campo]).map((id) => (
            <SelectItem key={id} value={id}>
              {opcaoDoCampo(campo, id)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {travado ? (
        <span id={motivoId} className="sr-only">
          O plano precisa de pelo menos um valor.
        </span>
      ) : null}
    </>
  );
}
