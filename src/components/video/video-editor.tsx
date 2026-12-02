import { formatCusto, useCotacao } from "@/lib/custo-em-real";
import { Link } from "@tanstack/react-router";
import { Copy, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useClaudeConnected } from "@/components/ai-role-grid";
import { BrandIcon } from "@/components/brand-icon";
import { PromptField } from "@/components/prompt/prompt-tools";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst, SuccessCheck } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ConversaClaude } from "@/components/video/conversa-claude";
import { CustoLinha } from "@/components/video/custo-linha";
import { editedIsCurrent } from "@/components/video/publish-version";
import type { SceneEditApi } from "@/components/video/scene-edit";
import { ConectarClaude } from "@/components/video/video-code";
import type { DirectorJob } from "@/hooks/use-director-jobs";
import { useFlash } from "@/hooks/use-feedback";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useResponderClaude } from "@/hooks/use-roteiro-pedidos";
import {
  claudeRequestState,
  editErrorCode,
  isEditActive,
  proximaVirada,
  tempoDesde,
  useApplyPlan,
  useLatestVideoEdit,
  useRevertEdit,
  type PlanDraft,
  type VideoEdit,
} from "@/hooks/use-video-edit";
import { humanizeModelId } from "@/hooks/use-video-models";
import { promptDeEdicaoDoVideo } from "@/lib/claude-prompt";
import { openIntegration } from "@/lib/integration-modal";
import { toast } from "@/lib/toast";
import {
  bloqueioDoEditor,
  custoDoAplicar,
  falhaDaEdicao,
  NOME_DA_CONEXAO,
  tempoEsperado,
  type ConexaoDoEditor,
} from "@/lib/video-edit-falha";
import { videoCode } from "@/lib/video-code";
import {
  andamentoDoClaude,
  fraseDaRecusa,
  frasesDoClaude,
  horaLocal,
  lembrarPedido,
  ONDE_LIBERAR,
  pedidoLembrado,
  recusaPedeLiberarEndereco,
} from "@/lib/video-edit-claude";
import {
  alternarAtalho,
  atalhoCabe,
  ATALHOS_DE_EDICAO,
  cenaIndisponivel,
  oQueDesfazer,
  pedidoDaCenaPronto,
  planoPedeConfirmacao,
  temAtalho,
  tipoDaCena,
  type EdicaoDeCena,
  type TipoDaCena,
} from "@/lib/video-editor";

// ---------------------------------------------------------------------------
// Edição do vídeo pronto: UM campo (decisão do Samuel, 12/11/2026, a mesma do
// "O que mudar neste slide"). Sem cena escolhida, o pedido vale para o vídeo
// inteiro e quem edita é o Claude da pessoa (decisão do Samuel, 13/11/2026): a
// tela não envia, copia. Chips ajudam a escrever; "Copiar pedido" leva o código
// do vídeo; a pessoa cola no Claude, que baixa, edita no computador dela e
// devolve; a versão nova aparece aqui. Com uma cena escolhida na lista, o
// pedido corrige ou refaz aquela cena no modelo de vídeo (pago, confirma antes).
// Um "Desfazer" volta a última mudança, de qualquer tipo. O original fica
// guardado; vai ao ar a versão que está na tela.
// ---------------------------------------------------------------------------

const PEDIDO_MAX = 2000;
const CENA_MAX = 500;
/** Falha de edição aparece por este tempo; depois o vídeo de agora é o estado da tela. */
const FALHA_VISIVEL_MS = 2 * 60 * 60_000;

const ETAPA: Partial<Record<VideoEdit["status"], string>> = {
  analyzing: "Lendo o pedido e o vídeo…",
  queued: "Na fila da edição…",
  rendering: "Editando o vídeo…",
  checking: "Conferindo o resultado…",
};

const preco = (usd: number | null) => (usd === null ? "Sem estimativa" : `até ${formatCusto(usd)}`);

type Feito = { tipo: "video" } | { tipo: "cena"; shot: number } | { tipo: "desfeito" };

export function VideoEditor({
  job,
  cena,
  cenas,
  acaoDiscreta = false,
  versaoNaTela,
  dicaDaCena,
  deForaNoPalco = false,
}: {
  job: DirectorJob;
  /** cena escolhida na lista ao lado do vídeo; null = o vídeo inteiro */
  cena: number | null;
  /** troca de cena do vídeo pronto (null quando o vídeo não é de cenas) */
  cenas: SceneEditApi | null;
  /** a tela já tem a ação navy dela (página do vídeo de linha): copiar e conectar em outline */
  acaoDiscreta?: boolean;
  /**
   * A página toca a versão do vídeo inteiro no palco dela e mostra lá o efeito de quando a
   * edição chega (página do vídeo de linha): aqui, o fim da edição só diz onde a versão nova
   * está. Sem isto, o de sempre (o vídeo acima já é a versão nova).
   */
  versaoNaTela?: "edited" | "original" | "sem_versao_nova";
  /**
   * Onde se muda a imagem de uma cena, quando não é a lista ao lado (página do vídeo de
   * linha: no detalhe da cena). Sem isto, a frase de sempre ou nenhuma.
   */
  dicaDaCena?: string;
  /**
   * O palco da página mostra o que ficou de fora com a versão editada tocando (página do
   * vídeo de linha): aqui, o fim da edição não repete. Sem isto, o de sempre.
   */
  deForaNoPalco?: boolean;
}) {
  useCotacao();
  const latest = useLatestVideoEdit(job.id);
  const applyPlan = useApplyPlan(job.id);
  const revert = useRevertEdit(job.id);

  const [texto, setTexto] = useState("");
  const [voiceBusy, setVoiceBusy] = useState(false);
  /** quando o pedido foi copiado: a versão que o Claude devolver depois disso fecha com o efeito */
  const copiadoEm = useRef<number | null>(null);
  const [copiou, setCopiou] = useState(false);
  /** o texto que foi copiado: o "Copiar o pedido de novo" usa ele, não o campo de agora */
  const [textoCopiado, setTextoCopiado] = useState("");
  /** o Claude estava editando e a reserva venceu sem a versão voltar */
  const [parou, setParou] = useState(false);
  /** a edição em que o Claude da pessoa estava trabalhando (para mostrar o fim quando ele devolve) */
  const claudeEditando = useRef<{ id: string; criadaEm: number; venceu?: boolean } | null>(null);
  /** a edição pedida nesta tela: o plano dela entra sozinho e o fim aparece aqui */
  const [aguardando, setAguardando] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<"cena" | "plano" | null>(null);
  const [cenaPedida, setCenaPedida] = useState<number | null>(null);
  const [feito, setFeito] = useState<Feito | null>(null);
  const aplicados = useRef(new Set<string>());

  const edit: VideoEdit | null = latest.data ? latest.data : null;
  const arts = job.artifacts as typeof job.artifacts & {
    scene_edits?: Record<string, EdicaoDeCena>;
    montagem?: { erro?: string };
  };
  const editadaAtual = editedIsCurrent(arts) ? (arts.edited ?? null) : null;
  const modos = cena !== null && cenas ? cenas.modes(cena) : null;
  const modoCena = modos ? cena : null;
  const tipo: TipoDaCena | null = modoCena !== null ? tipoDaCena(texto, modos) : null;
  const indisponivel = modoCena !== null ? cenaIndisponivel(modos) : null;
  // o relógio também acorda na hora em que o pedido muda sozinho (20 min sem notícia, reserva vencida)
  const agora = useAgora(proximaVirada(edit, Date.now()));
  const conectado = useClaudeConnected();
  const { isAdmin, isLoading: adminCarregando } = useIsAdmin();
  const esperandoClaude = claudeRequestState(edit, agora) !== null;
  const editando = isEditActive(edit);
  const cenaRodando = Object.entries(arts.scene_edits ?? {}).find(
    ([, e]) => e.status === "running",
  )?.[0];
  const ocupado =
    editando ||
    Boolean(cenas?.locked) ||
    applyPlan.isPending ||
    revert.isPending ||
    Boolean(cenas?.busy) ||
    voiceBusy;
  const draft: PlanDraft | undefined =
    edit?.status === "suggested" && !esperandoClaude ? edit.analysis.draft : undefined;
  const desfazer = oQueDesfazer({
    editadaAtual,
    edicoesDeCena: arts.scene_edits,
    ocupado: editando || Boolean(cenas?.locked) || esperandoClaude,
  });

  // falta de conexão vira linha fixa com "Conectar", não um toast que some
  const fail = (error: Error) => {
    if (!bloqueioDoEditor(editErrorCode(error), error.message)) toast.error(error.message);
  };
  const bloqueio = applyPlan.error
    ? bloqueioDoEditor(editErrorCode(applyPlan.error), applyPlan.error.message)
    : null;

  const aplicarPlano = (alvo: VideoEdit) => {
    const passos = alvo.analysis.draft?.steps.map((_, i) => i) ?? [];
    if (!passos.length || aplicados.current.has(alvo.id)) return Promise.resolve();
    aplicados.current.add(alvo.id);
    setAguardando(alvo.id);
    return applyPlan.mutateAsync({ editId: alvo.id, steps: passos }).catch((error: Error) => {
      aplicados.current.delete(alvo.id);
      fail(error);
    });
  };

  // o plano pedido aqui chegou: só montagem entra direto; com preço em dólar, confirma
  const draftId = draft && edit?.id === aguardando ? edit.id : null;
  useEffect(() => {
    if (!draftId || !edit?.analysis.draft) return;
    if (!edit.analysis.draft.steps.length) return;
    if (planoPedeConfirmacao(edit.analysis.draft.usd)) setConfirmar("plano");
    else void aplicarPlano(edit);
    // só a chegada do plano dispara
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId]);

  // terminou o que foi pedido aqui: mostra o fim onde a ação aconteceu
  useEffect(() => {
    if (edit && edit.id === aguardando && edit.status === "ready") {
      setFeito({ tipo: "video" });
      setAguardando(null);
    }
  }, [edit, aguardando]);

  // o Claude da pessoa devolveu a versão (pedido colado nele): o fim aparece aqui;
  // se a reserva venceu sem a versão voltar, a tela volta ao normal e diz que não chegou
  useEffect(() => {
    if (!edit) return;
    const estado = claudeRequestState(edit, agora);
    if (estado === "montando") {
      claudeEditando.current = { id: edit.id, criadaEm: Date.parse(edit.created_at) };
      setCopiou(false);
      setParou(false);
      return;
    }
    const seguida = claudeEditando.current;
    const depoisDeCopiar =
      copiadoEm.current !== null && Date.parse(edit.created_at) >= copiadoEm.current - 60_000;
    if (edit.status === "ready" && (seguida?.id === edit.id || depoisDeCopiar)) {
      claudeEditando.current = null;
      copiadoEm.current = null;
      setCopiou(false);
      setParou(false);
      setFeito({ tipo: "video" });
      return;
    }
    if (!seguida) return;
    if (edit.id === seguida.id) {
      if (edit.status !== "suggested") {
        // cancelada ou encerrada: "não chegou" não vale mais
        claudeEditando.current = null;
        setParou(false);
      } else if (!edit.analysis.request && estado === null && !seguida.venceu) {
        // só o pedido colado: a reserva do arquivo venceu sem a versão voltar. Avisa
        // uma vez (copiar de novo tira o aviso) e a edição segue acompanhada: se ele
        // ainda entregar, o fim aparece aqui
        seguida.venceu = true;
        setParou(true);
      }
    } else if (Date.parse(edit.created_at) > seguida.criadaEm) {
      // uma edição mais nova tomou o lugar
      claudeEditando.current = null;
      setParou(false);
    }
    // linha mais antiga: a da reserva vencida saiu da leitura e o aviso fica
  }, [edit, agora]);
  const estadoCenaPedida = cenaPedida !== null ? cenas?.state(cenaPedida) : null;
  useEffect(() => {
    if (cenaPedida === null || !estadoCenaPedida) return;
    if (estadoCenaPedida.status === "done" && !cenas?.rebuilding) {
      setFeito({ tipo: "cena", shot: cenaPedida });
      setCenaPedida(null);
    } else if (estadoCenaPedida.status === "failed") {
      setCenaPedida(null);
    }
  }, [cenaPedida, estadoCenaPedida, cenas?.rebuilding]);

  // a tabela da edição não existe (motor sem a edição) e o vídeo não é de cenas: nada a editar
  if (latest.data === false && !cenas) return null;

  const confirmarCena = async () => {
    if (modoCena === null || !tipo || !cenas) return;
    setFeito(null);
    if (await cenas.submit(modoCena, tipo, texto.trim())) {
      setTexto("");
      setCenaPedida(modoCena);
    }
    setConfirmar(null);
  };

  const fazerDesfazer = () => {
    if (!desfazer) return;
    setFeito(null);
    if (desfazer.tipo === "video") {
      revert.mutate(desfazer.editId, {
        onError: fail,
        onSuccess: () => setFeito({ tipo: "desfeito" }),
      });
    } else if (cenas) {
      void cenas.undo(desfazer.shot).then((ok) => ok && setFeito({ tipo: "desfeito" }));
    }
  };

  const pronto = modoCena !== null ? pedidoDaCenaPronto(texto, tipo) : texto.trim().length >= 3;
  const falhou =
    edit?.status === "failed" &&
    Date.now() - new Date(edit.created_at).getTime() < FALHA_VISIVEL_MS;

  const custo =
    modoCena !== null && modos && tipo ? (
      tipo === "edit" ? (
        <CustoLinha
          marcas={["replicate"]}
          texto={`Corrigir a cena: Replicate · ${
            modos.edit.model_id ? humanizeModelId(modos.edit.model_id) : "modelo de edição padrão"
          } · ${preco(modos.edit.usd)}`}
        />
      ) : (
        <CustoLinha
          marcas={[cenas?.engine.provider === "Replicate" ? "replicate" : "higgsfield"]}
          texto={`Refazer a cena: ${cenas?.engine.provider} · ${
            cenas?.engine.redoModel ?? "o modelo deste vídeo"
          } · ${preco(modos.redo.usd)}`}
        />
      )
    ) : modoCena === null ? (
      <CustoLinha
        marcas={["claude"]}
        texto={
          isAdmin || adminCarregando
            ? "Seu Claude · usa a sua assinatura do Claude"
            : "Claude do administrador · usa a assinatura dele"
        }
      />
    ) : null;

  const grupo = modos?.scope && modos.scope.length > 1 ? modos.scope : null;
  // como escrever para o modelo que vai mexer na cena (o mesmo da linha de custo,
  // que já mostra logo e nome: a dica vai sem eles). Corrigir edita o clipe no
  // modelo de edição; Refazer gera de novo no modelo das cenas, dentro do roteiro.
  // O vídeo inteiro (Claude da pessoa) não tem modelo de vídeo: sem dica.
  const dica =
    modoCena === null || !modos || !tipo
      ? null
      : tipo === "edit"
        ? { modelo: modos.edit.model_id ?? null, contexto: "edicao" as const }
        : { modelo: cenas?.engine.redoModelId ?? null, contexto: "refazer" as const };

  return (
    <section
      className="space-y-3 border-t border-[var(--via-border-soft)] pt-4"
      aria-label="Editar o vídeo"
      aria-busy={ocupado}
      data-testid="video-editor"
    >
      {bloqueio ? <LinhaDeConexao frase={bloqueio.frase} conectar={bloqueio.conectar} /> : null}

      {/* o que está acontecendo agora, e quanto falta */}
      {editando && edit ? (
        <p className="flex items-center gap-2 text-sm text-[var(--via-text-muted)]" role="status">
          <Spinner className="size-4 shrink-0" />
          <span>
            {ETAPA[edit.status]} {tempoEsperado(edit.status, Boolean(edit.plan?.motion))} Pode sair
            desta tela.
          </span>
        </p>
      ) : cenas?.locked ? (
        <p className="flex items-center gap-2 text-sm text-[var(--via-text-muted)]" role="status">
          <Spinner className="size-4 shrink-0" />
          <span>
            {cenaRodando
              ? `Trocando a cena ${cenaRodando}… depois o vídeo é remontado.`
              : "Remontando o vídeo…"}{" "}
            Leva alguns minutos. Pode sair desta tela.
          </span>
        </p>
      ) : null}

      {esperandoClaude && edit ? (
        <PedidoAoClaude
          edit={edit}
          agora={agora}
          jobId={job.id}
          // o texto copiado vale antes do campo (que a pessoa pode ter mudado depois de copiar)
          pedidoCopiado={textoCopiado}
          campo={texto}
          destaque={!acaoDiscreta}
          cancelando={revert.isPending}
          onCancelar={(feito_) =>
            revert.mutate(
              { editId: edit.id, statusLido: edit.status },
              {
                onError: (error) => {
                  // a entrega do Claude chegou antes: a versão nova já está no vídeo, com o fim de sempre
                  if (editErrorCode(error) === "already_delivered") {
                    setFeito({ tipo: "video" });
                    toast(error.message);
                  } else fail(error);
                },
                onSuccess: () => {
                  setFeito(null);
                  toast(
                    edit.analysis.request
                      ? "Pedido cancelado. O vídeo continua como estava."
                      : "Edição cancelada. O vídeo continua como estava.",
                  );
                },
                onSettled: feito_,
              },
            )
          }
          onCopiado={() => {
            copiadoEm.current = Date.now();
          }}
        />
      ) : null}

      {arts.montagem?.erro && !edit ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          <span className="font-medium text-[var(--via-text-primary)]">
            A montagem pelo plano não abriu.
          </span>{" "}
          {arts.montagem.erro} Escreva abaixo o que mudar.
        </p>
      ) : null}

      {falhou && edit && !editando ? (
        <FalhaDaEdicaoLinha
          edit={edit}
          tentando={applyPlan.isPending}
          onTentar={() => {
            aplicados.current.delete(edit.id);
            if (edit.analysis.draft?.steps.length) void aplicarPlano(edit);
            else setTexto(edit.analysis.pedido ?? edit.analysis.request ?? "");
          }}
        />
      ) : null}

      {/* plano que chegou sem a pessoa na tela (ou que ela não confirmou): aplica daqui */}
      {draft && edit && !editando && edit.id !== aguardando && draft.steps.length ? (
        <PlanoPendente
          draft={draft}
          aplicando={applyPlan.isPending}
          descartando={revert.isPending}
          onAplicar={() =>
            planoPedeConfirmacao(draft.usd) ? setConfirmar("plano") : void aplicarPlano(edit)
          }
          onDescartar={() =>
            revert.mutate({ editId: edit.id, statusLido: edit.status }, { onError: fail })
          }
        />
      ) : null}
      {draft && edit && !draft.steps.length ? (
        <p className="text-sm" role="status">
          <span className="font-medium text-[var(--via-text-primary)]">
            Não deu para fazer este pedido.
          </span>{" "}
          <span className="text-[var(--via-text-muted)]">
            {draft.not_possible.join(" ")} Próximo: escreva de outro jeito abaixo.
          </span>
        </p>
      ) : null}

      {feito ? (
        <FimDaEdicao
          feito={feito}
          dropped={deForaNoPalco && versaoNaTela === "edited" ? undefined : edit?.plan?.dropped}
          versaoNaTela={versaoNaTela}
        />
      ) : null}

      {esperandoClaude ? null : (
        <div className="space-y-2">
          <label
            htmlFor="pedido-do-video"
            className="block text-sm font-medium text-[var(--via-text-primary)]"
          >
            {modoCena !== null ? `O que mudar na cena ${modoCena}` : "O que mudar neste vídeo"}
          </label>
          {modoCena === null ? (
            <ul className="flex flex-wrap items-center gap-2" aria-label="Atalhos do pedido">
              {ATALHOS_DE_EDICAO.map((atalho) => (
                <li key={atalho}>
                  <ChoiceChip
                    selected={temAtalho(texto, atalho)}
                    disabled={ocupado}
                    onClick={() => {
                      // passar do limite não corta o trecho no meio (aspa aberta): não acrescenta
                      if (!atalhoCabe(texto, atalho, PEDIDO_MAX)) {
                        toast(
                          "O pedido está no limite de tamanho. Tire um trecho para acrescentar este.",
                        );
                        return;
                      }
                      setCopiou(false);
                      setTexto(alternarAtalho(texto, atalho));
                    }}
                    className="px-3 py-1.5 text-sm"
                  >
                    {atalho}
                  </ChoiceChip>
                </li>
              ))}
            </ul>
          ) : null}
          <PromptField
            id="pedido-do-video"
            kind="scene"
            value={texto}
            onChange={(next) => {
              setCopiou(false);
              setTexto(next);
            }}
            max={modoCena !== null ? CENA_MAX : PEDIDO_MAX}
            rows={3}
            disabled={ocupado && !voiceBusy}
            onBusyChange={setVoiceBusy}
            modelo={dica?.modelo ?? null}
            modeloContexto={dica?.contexto}
            modeloSemNome
            // trocou de cena: o "Voltar ao meu texto" e o "Confira" da cena anterior somem
            campoId={`${job.id}:${cena ?? "video"}`}
            placeholder={
              modoCena !== null
                ? "Ex.: a pessoa está torta, deixe reto · ou: refaz a cena com o cachorro dormindo"
                : "Ex.: tira as pausas, zoom no rosto quando ele fala o preço, música mais baixa"
            }
            data-testid="pedido-do-video"
          />
          {modoCena !== null && !indisponivel ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              A cena muda no modelo de vídeo e o vídeo é remontado. Para mudar o vídeo inteiro,
              toque em Vídeo final na lista.
            </p>
          ) : null}
          {grupo ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              Esta cena sai no mesmo clipe das cenas {grupo[0]}–{grupo[grupo.length - 1]}: as{" "}
              {grupo.length} mudam juntas.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {modoCena !== null ? (
              <Button size="sm" disabled={!pronto || ocupado} onClick={() => setConfirmar("cena")}>
                Aplicar
              </Button>
            ) : (
              <CopiarPedido
                jobId={job.id}
                texto={texto}
                disabled={!pronto || ocupado}
                // sem conector, o próximo passo é conectar: ele fica com o navy
                destaque={!acaoDiscreta && (conectado !== false || !isAdmin)}
                onCopiado={() => {
                  copiadoEm.current = Date.now();
                  // para o "Copiar o pedido de novo" valer depois de recarregar a tela
                  lembrarPedido(job.id, texto.trim());
                  setTextoCopiado(texto.trim());
                  setFeito(null);
                  setParou(false);
                  setCopiou(true);
                }}
              />
            )}
            {desfazer ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={revert.isPending || Boolean(cenas?.busy)}
                onClick={fazerDesfazer}
              >
                {revert.isPending ? <Spinner /> : <Undo2 aria-hidden="true" />}
                {revert.isPending ? "Desfazendo…" : "Desfazer"}
              </Button>
            ) : null}
            {custo}
          </div>
          {indisponivel ? (
            <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <p className="text-[var(--via-text-muted)]">
                {indisponivel.motivo}{" "}
                {indisponivel.conectar
                  ? null
                  : "Para mudar o vídeo agora, toque em Vídeo final na lista e escreva o que mudar."}
              </p>
              {indisponivel.conectar ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openIntegration(indisponivel.conectar!)}
                >
                  <BrandIcon name={indisponivel.conectar} className="size-4" />
                  {indisponivel.conectar === "replicate"
                    ? "Conectar o Replicate"
                    : "Conectar o Higgsfield"}
                </Button>
              ) : null}
            </div>
          ) : null}
          {modoCena === null ? (
            <ComoEditarComClaude
              copiou={copiou}
              parou={parou}
              cenas={Boolean(cenas)}
              dicaDaCena={dicaDaCena}
              conectado={conectado}
              isAdmin={isAdmin}
              carregando={adminCarregando}
              discreta={acaoDiscreta}
            />
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={confirmar === "cena"}
        onOpenChange={(aberto) => !aberto && setConfirmar(null)}
        title={tipo === "redo" ? `Refazer a cena ${modoCena}?` : `Corrigir a cena ${modoCena}?`}
        description={
          <span className="block space-y-2">
            <span className="block">
              {tipo === "redo"
                ? "A cena é gerada de novo com o seu pedido."
                : "O clipe da cena é corrigido com o seu pedido."}{" "}
              Ela entra no lugar da de agora e o vídeo é remontado (alguns minutos). Desfazer volta
              a cena de antes.
            </span>
            <span className="block">{custo}</span>
          </span>
        }
        confirmLabel={tipo === "redo" ? "Refazer a cena" : "Corrigir a cena"}
        busyLabel={tipo === "redo" ? "Refazendo…" : "Corrigindo…"}
        onConfirm={confirmarCena}
      />
      <ConfirmDialog
        open={confirmar === "plano" && Boolean(draft)}
        onOpenChange={(aberto) => {
          if (aberto) return;
          setConfirmar(null);
          // sem confirmar, o plano fica na tela para aplicar depois
          setAguardando(null);
        }}
        title="Aplicar esta edição?"
        description={
          draft ? (
            <span className="block space-y-2">
              {draft.summary ? <span className="block">{draft.summary}</span> : null}
              <span className="block">
                Tem efeito de movimento, que é cobrado à parte. O vídeo de agora fica guardado:
                Desfazer volta a ele.
              </span>
              <CustoLinha marcas={["higgsfield", "modal"]} texto={custoDoAplicar(draft.usd)} />
            </span>
          ) : (
            ""
          )
        }
        confirmLabel="Aplicar edição"
        busyLabel="Aplicando…"
        onConfirm={async () => {
          if (edit) await aplicarPlano(edit);
          setConfirmar(null);
        }}
      />
    </section>
  );
}

/** Terminou: o efeito de conclusão e o próximo passo, onde a ação aconteceu. */
function FimDaEdicao({
  feito,
  dropped,
  versaoNaTela,
}: {
  feito: Feito;
  dropped?: string[];
  versaoNaTela?: "edited" | "original" | "sem_versao_nova";
}) {
  if (feito.tipo === "video" && versaoNaTela) {
    // o efeito de conclusão aparece no palco, onde a versão nova toca: aqui, só onde ela está.
    // "sem_versao_nova": a edição não está em dia com o vídeo (ficou para trás ou ainda chega);
    // o palco já diz o que fazer, e aqui não se fala de "Editado"
    const original = versaoNaTela === "original";
    if (!original && !dropped?.length) return null;
    return (
      <div className="space-y-1 text-sm" role="status">
        {original ? (
          <p className="text-[var(--via-text-muted)]">
            <span className="font-medium text-[var(--via-text-primary)]">Edição pronta.</span> O
            vídeo acima está no original; a versão nova fica em “Editado”, no vídeo inteiro.
          </p>
        ) : null}
        {dropped?.length ? (
          <p className="text-[var(--via-text-muted)]">Ficou de fora: {dropped.join(" ")}</p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="space-y-1 text-sm">
      <SuccessBurst
        title={
          feito.tipo === "video"
            ? "Edição pronta: o vídeo acima já é a versão nova."
            : feito.tipo === "cena"
              ? `Cena ${feito.shot} trocada e vídeo remontado.`
              : "Mudança desfeita: o vídeo voltou como estava."
        }
        detail="Próximo: assista ao vídeo e publique, ou peça outra mudança."
      />
      {feito.tipo === "video" && dropped?.length ? (
        <p className="text-center text-[var(--via-text-muted)]">
          Ficou de fora: {dropped.join(" ")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * "Copiar pedido" (decisão do Samuel, 13/11/2026): no lugar do Enviar. Copia o
 * pedido com o código do vídeo, pronto para colar no Claude.
 */
function CopiarPedido({
  jobId,
  texto,
  disabled,
  destaque,
  onCopiado,
}: {
  jobId: string;
  texto: string;
  disabled: boolean;
  /** navy só quando copiar é o próximo passo (com conector, ou para quem não é admin) */
  destaque: boolean;
  onCopiado: () => void;
}) {
  const [copiado, marcarCopiado] = useFlash(2000);
  const codigo = videoCode(jobId);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(promptDeEdicaoDoVideo(codigo, texto));
      marcarCopiado();
      onCopiado();
    } catch {
      toast.error(
        `Não deu para copiar. No seu Claude, diga “edite o vídeo ${codigo}” e escreva o que mudar.`,
      );
    }
  };
  return (
    <Button
      size="sm"
      variant={destaque ? "default" : "outline"}
      disabled={disabled}
      onClick={() => void copiar()}
      data-testid="copiar-pedido"
    >
      {copiado ? <SuccessCheck /> : <Copy aria-hidden="true" />}
      {copiado ? "Copiado" : "Copiar pedido"}
    </Button>
  );
}

/**
 * Como a edição acontece: o Claude da pessoa abre o vídeo pelo código, baixa,
 * edita no computador dela e devolve. Sem conector, o admin conecta ali mesmo;
 * quem não é admin passa o pedido a quem administra (o Claude que atende é o dele).
 */
function ComoEditarComClaude({
  copiou,
  parou,
  cenas,
  dicaDaCena,
  conectado,
  isAdmin,
  carregando,
  discreta = false,
}: {
  copiou: boolean;
  parou: boolean;
  cenas: boolean;
  dicaDaCena?: string;
  conectado: boolean | null;
  isAdmin: boolean;
  carregando: boolean;
  discreta?: boolean;
}) {
  if (conectado === null || carregando) {
    return <Skeleton className="h-5 w-80 max-w-full" aria-busy="true" />;
  }
  const cena = dicaDaCena
    ? ` ${dicaDaCena}`
    : cenas
      ? " Para mudar a imagem de uma cena, toque nela na lista."
      : "";
  if (copiou || parou) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p
          className="flex min-w-0 items-start gap-2 text-sm text-[var(--via-text-muted)]"
          role="status"
        >
          <BrandIcon name="claude" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">
            <span className="font-medium text-[var(--via-text-primary)]">
              {parou ? "A edição do seu Claude não chegou." : "Pedido copiado."}
            </span>{" "}
            {!isAdmin
              ? "Próximo: mande o pedido a um administrador para ele colar no Claude dele. A versão nova aparece aqui."
              : !conectado
                ? "Próximo: conecte o Claude e cole o pedido nele. A versão nova aparece aqui."
                : parou
                  ? "Próximo: copie o pedido e cole de novo no seu Claude."
                  : "Próximo: cole no seu Claude. Ele baixa o vídeo, edita e devolve; a versão nova aparece aqui."}
          </span>
        </p>
        {!conectado && isAdmin ? (
          <ConectarClaude variant={discreta ? "outline" : "default"} />
        ) : null}
      </div>
    );
  }
  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
      data-testid="como-editar-com-claude"
    >
      <p className="flex min-w-0 items-start gap-2 text-sm text-[var(--via-text-muted)]">
        <BrandIcon name="claude" className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0">
          {!conectado
            ? isAdmin
              ? "Quem edita é o seu Claude. Conecte uma vez; depois copie o pedido e cole nele."
              : "Quem edita é o Claude do administrador. Peça a ele para conectar o Claude e mande o pedido copiado."
            : isAdmin
              ? "Quem edita é o seu Claude, no seu computador: copie o pedido e cole nele. Música ou imagem para usar, mande junto no Claude."
              : "Quem edita é o Claude do administrador: copie o pedido e mande a ele."}
          {cena}
        </span>
      </p>
      {!conectado && isAdmin ? <ConectarClaude variant={discreta ? "outline" : "default"} /> : null}
    </div>
  );
}

/** Plano pronto que espera a pessoa: o resumo, o custo e aplicar ou descartar. */
function PlanoPendente({
  draft,
  aplicando,
  descartando,
  onAplicar,
  onDescartar,
}: {
  draft: PlanDraft;
  aplicando: boolean;
  descartando: boolean;
  onAplicar: () => void;
  onDescartar: () => void;
}) {
  useCotacao();
  return (
    <div className="space-y-2" role="status">
      <p className="text-sm font-medium text-[var(--via-text-primary)]">
        Edição pronta para aplicar
      </p>
      <p className="text-sm text-[var(--via-text-muted)]">
        {draft.summary || draft.steps.map((s) => s.title).join(" · ")}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button size="sm" variant="outline" disabled={aplicando || descartando} onClick={onAplicar}>
          {aplicando ? <Spinner /> : null}
          {aplicando ? "Aplicando…" : "Aplicar edição"}
        </Button>
        <Button size="sm" variant="ghost" disabled={aplicando || descartando} onClick={onDescartar}>
          {descartando ? <Spinner /> : null}
          {descartando ? "Descartando…" : "Descartar"}
        </Button>
        <CustoLinha
          marcas={draft.usd > 0.05 ? ["higgsfield", "modal"] : ["higgsfield"]}
          texto={custoDoAplicar(draft.usd)}
        />
      </div>
    </div>
  );
}

/** Falta conectar um provedor: linha fixa com o botão que abre a conexão ali mesmo. */
function LinhaDeConexao({ frase, conectar }: { frase: string; conectar: ConexaoDoEditor }) {
  return (
    <div className="flex flex-wrap items-center gap-3" role="alert">
      <p className="text-sm text-[var(--via-text-primary)]">{frase}</p>
      <Button size="sm" variant="outline" onClick={() => openIntegration(conectar)}>
        {conectar === "render_worker" ? null : <BrandIcon name={conectar} className="size-4" />}
        Conectar {NOME_DA_CONEXAO[conectar]}
      </Button>
    </div>
  );
}

/** Edição que falhou: uma frase, o próximo passo e a ação. O texto técnico fica no servidor. */
function FalhaDaEdicaoLinha({
  edit,
  tentando,
  onTentar,
}: {
  edit: VideoEdit;
  tentando: boolean;
  onTentar: () => void;
}) {
  const falha = falhaDaEdicao(edit);
  return (
    <div className="space-y-2" role="alert">
      <p className="text-sm">
        <span className="font-medium text-[var(--via-text-primary)]">{falha.frase}</span>
        {falha.proximo ? (
          <span className="text-[var(--via-text-muted)]"> {falha.proximo}</span>
        ) : null}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {falha.conectar ? (
          <Button size="sm" variant="outline" onClick={() => openIntegration(falha.conectar!)}>
            {falha.conectar === "render_worker" ? null : (
              <BrandIcon name={falha.conectar} className="size-4" />
            )}
            Conectar {NOME_DA_CONEXAO[falha.conectar]}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onTentar} disabled={tentando}>
          {tentando ? <Spinner /> : null}
          {tentando ? "Tentando de novo…" : "Tentar de novo"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Relógio da tela: "há quanto tempo" anda sozinho, uma vez por minuto, e acorda
 * também em `marco` (a hora em que o estado muda sozinho), para a tela virar na hora.
 */
function useAgora(marco?: number | null): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAgora(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!marco) return;
    const espera = marco - Date.now();
    // setTimeout não passa de ~24 dias; o intervalo de 1 min cobre o resto
    if (espera <= 0 || espera > 2_147_000_000) return;
    const id = window.setTimeout(() => setAgora(Date.now()), espera + 250);
    return () => window.clearTimeout(id);
  }, [marco]);
  return agora;
}

/**
 * Pedido com o Claude da pessoa (feito pelo conector): esperando ele, com ele,
 * ou com uma pergunta. O estado real (o que o banco sabe das chamadas dele),
 * e o próximo passo. Com ele, o símbolo gira só nos primeiros 20 min depois da
 * última chamada; depois, "Sem notícia" com pedir de novo ou cancelar. O
 * servidor vence o pedido em 24 h.
 */
function PedidoAoClaude({
  edit,
  agora,
  jobId,
  pedidoCopiado,
  campo,
  destaque,
  cancelando,
  onCancelar,
  onCopiado,
}: {
  edit: VideoEdit;
  agora: number;
  jobId: string;
  /** o texto copiado nesta tela (vazio depois de recarregar: aí vale o guardado no navegador) */
  pedidoCopiado: string;
  /** o campo de agora: só quando não há cópia guardada */
  campo: string;
  /** a tela não tem outra ação navy: sem notícia, copiar de novo fica com ela */
  destaque: boolean;
  cancelando: boolean;
  onCancelar: (feito: () => void) => void;
  onCopiado: () => void;
}) {
  const responder = useResponderClaude();
  const [confirmar, setConfirmar] = useState(false);
  const [copiouDeNovo, setCopiouDeNovo] = useState(false);
  const estado = claudeRequestState(edit, agora);
  const desde = tempoDesde(edit.analysis.retomado_em ?? edit.created_at, agora);
  const conversa = edit.analysis.conversa ?? [];
  const comTrabalho = Boolean(edit.analysis.claim);
  const montando = estado === "montando";
  /** sem pedido da tela: a pessoa colou o pedido no Claude e ele abriu o vídeo pelo código */
  const colado = !edit.analysis.request;
  const andamento = montando ? andamentoDoClaude(edit, agora) : null;
  const frases = andamento ? frasesDoClaude(andamento) : null;
  const girando = Boolean(frases?.trabalhando);
  const recusa = fraseDaRecusa(edit.analysis.ultima_recusa);
  const liberarEndereco = recusaPedeLiberarEndereco(edit.analysis.ultima_recusa);
  // com ele trabalhando, a conversa fica fechada: a última fala dele aparece aqui (falha, rede bloqueada)
  const ultimaFala = andamento?.ultimaFala ?? null;

  return (
    <div className="space-y-3" aria-busy={girando}>
      {frases ? (
        <div className="space-y-1 text-sm" role="status" data-testid="claude-com-o-video">
          <p className="flex items-start gap-2">
            {girando ? (
              <Spinner className="mt-0.5 size-4 shrink-0 text-[var(--via-text-muted)]" />
            ) : (
              <BrandIcon name="claude" className="mt-0.5 size-4 shrink-0" />
            )}
            <span className="font-medium text-[var(--via-text-primary)]">{frases.titulo}</span>
          </p>
          <p className="text-[var(--via-text-muted)]">
            {frases.detalhe}
            {girando ? " A versão nova aparece aqui quando ele terminar." : null}
          </p>
        </div>
      ) : (
        <p className="flex flex-wrap items-center gap-x-2 text-sm" role="status">
          <BrandIcon name="claude" className="size-4 shrink-0" />
          <span className="font-medium text-[var(--via-text-primary)]">
            {estado === "pergunta" ? "Esperando a sua resposta" : "Esperando o seu Claude"}
          </span>
          <span className="text-[var(--via-text-muted)]">
            · {colado ? "começou" : "pedido"} {desde}
          </span>
        </p>
      )}
      {ultimaFala ? (
        <div
          className="space-y-1 border-l-2 border-[var(--via-border-soft)] pl-3 text-sm"
          role="status"
          data-testid="ultima-fala-do-claude"
        >
          <p className="text-[var(--via-text-muted)]">
            Seu Claude disse às {horaLocal(ultimaFala.em)}:
          </p>
          <p className="whitespace-pre-line text-[var(--via-text-primary)]">{ultimaFala.texto}</p>
        </div>
      ) : null}
      {recusa ? (
        <div className="space-y-2">
          <p className="text-sm text-[var(--via-text-primary)]" role="alert">
            {recusa}
          </p>
          {liberarEndereco ? (
            <Button size="sm" variant="outline" asChild>
              <Link to={ONDE_LIBERAR.to} search={ONDE_LIBERAR.search} hash={ONDE_LIBERAR.hash}>
                Liberar o endereço em Integrações
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
      {estado === "pergunta" || (conversa.length && !montando) ? (
        <ConversaClaude
          mensagens={conversa}
          aguardando={estado === "pergunta"}
          enviando={responder.isPending}
          onEnviar={(t) =>
            responder.mutate(
              { edit_id: edit.id, texto: t },
              { onError: (err) => toast.error(err.message) },
            )
          }
        />
      ) : null}
      {frases ? null : (
        <p className="text-sm text-[var(--via-text-muted)]">
          {estado === "pergunta"
            ? "Responda acima e ele continua. Sem resposta em 24 h, o pedido vence."
            : "Próximo: abra o seu Claude. A versão nova aparece aqui; sem resposta em 24 h, o pedido vence."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {frases && colado ? (
          <CopiarDeNovo
            jobId={jobId}
            pedido={
              pedidoCopiado.trim() ||
              pedidoLembrado(jobId, Date.parse(edit.created_at)) ||
              campo.trim()
            }
            // trabalhando, esperar é o caminho: copiar de novo fica em outline
            destaque={destaque && !frases.trabalhando}
            onCopiado={() => {
              setCopiouDeNovo(true);
              onCopiado();
            }}
          />
        ) : null}
        <Button
          size="sm"
          variant="ghost"
          disabled={cancelando}
          onClick={() => (comTrabalho ? setConfirmar(true) : onCancelar(() => undefined))}
        >
          {cancelando && !confirmar ? <Spinner /> : null}
          {cancelando && !confirmar
            ? "Cancelando…"
            : colado
              ? "Cancelar esta edição"
              : "Cancelar pedido"}
        </Button>
      </div>
      {copiouDeNovo ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          <span className="font-medium text-[var(--via-text-primary)]">Pedido copiado.</span>{" "}
          Próximo: cole numa conversa nova do seu Claude. A versão nova aparece aqui.
        </p>
      ) : null}
      <ConfirmDialog
        open={confirmar}
        onOpenChange={setConfirmar}
        title={colado ? "Cancelar esta edição?" : "Cancelar este pedido?"}
        description="Se o seu Claude ainda estiver trabalhando, a versão dele não vai entrar."
        confirmLabel={colado ? "Cancelar edição" : "Cancelar pedido"}
        busyLabel="Cancelando…"
        onConfirm={() => new Promise<void>((pronto) => onCancelar(pronto))}
      />
    </div>
  );
}

/** "Copiar o pedido de novo": o mesmo pedido do "Copiar pedido", para colar numa conversa nova. */
function CopiarDeNovo({
  jobId,
  pedido,
  destaque,
  onCopiado,
}: {
  jobId: string;
  pedido: string;
  destaque: boolean;
  onCopiado: () => void;
}) {
  const [copiado, marcarCopiado] = useFlash(2000);
  const codigo = videoCode(jobId);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(promptDeEdicaoDoVideo(codigo, pedido));
      marcarCopiado();
      onCopiado();
    } catch {
      toast.error(
        `Não deu para copiar. No seu Claude, diga “edite o vídeo ${codigo}” e escreva o que mudar.`,
      );
    }
  };
  return (
    <Button
      size="sm"
      variant={destaque ? "default" : "outline"}
      onClick={() => void copiar()}
      data-testid="copiar-pedido-de-novo"
    >
      {copiado ? <SuccessCheck /> : <Copy aria-hidden="true" />}
      {copiado ? "Copiado" : "Copiar o pedido de novo"}
    </Button>
  );
}
