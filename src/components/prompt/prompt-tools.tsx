import { Mic, Square, Undo2, Wand2 } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type HTMLAttributes,
  type MutableRefObject,
  type ReactNode,
} from "react";

import { DEFAULT_PROVIDER, DRIVER_SECRET } from "@/components/ai-role-grid";
import { DicaDoModelo } from "@/components/prompt/dica-do-modelo";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAppSetting, useSecretStatus, type AiProviders } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useEscreverComClaude, type EscritaConfig } from "@/components/prompt/escrever-com-claude";
import {
  PromptAssistError,
  useImprovePrompt,
  useTranscribePrompt,
  type PromptMelhorado,
} from "@/hooks/use-prompt-assist";
import { contadorDeCaracteres } from "@/lib/contador-de-caracteres";
import { openIntegration } from "@/lib/integration-modal";
import type { IntegrationId } from "@/lib/integrations";
import { MIC_MAX_S, MicCapture, micSupported } from "@/lib/mic-capture";
import type { ContextoDaDica } from "@/lib/dica-do-modelo";
import type { LimitesDeDuracao } from "@/lib/fichas-de-video";
import {
  appendSpoken,
  cenaEscritaDepois,
  contextoDoMelhorar,
  contextoDoPedido,
  linhasDaCenaEscrita,
  linhasDepoisDeMelhorar,
  linhasNaTela,
  SEM_LINHAS,
  voltaDepoisDeMelhorar,
  voltaVisivel,
  type CenaEscrita,
  type ContextoDoMelhorar,
  type LinhasDoCampo,
  type PromptKind,
  type VoltaDoTexto,
} from "@/lib/prompt-assist";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/voice-recording";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Falar em vez de digitar e "Melhorar prompt": os mesmos controles em todo
// campo de prompt. A fala cai no campo; o prompt melhorado também, editável
// (para voltar, a pessoa apaga ou edita o texto). Sem chave, o botão leva à integração.
// PromptField é o campo pronto; PromptTools é só a linha, para campos próprios.
//
// Campos de vídeo passam `claude` (o nome ficou do desenho antigo): no lugar de
// "Melhorar prompt" entra "Escrever", pela IA de Texto escolhida em Ajustes,
// com a receita do tipo do campo. Nada aqui pede ao Claude pelo conector.
//
// Um botão por campo (lote 4, 16/11/2026): campo de PROMPT (descreve a imagem, a
// cena ou o vídeo) mostra "Melhorar prompt"; campo de FALA (o que alguém fala)
// mostra "Escrever". Com `modelo` e `modeloContexto`, o "Melhorar prompt" escreve
// pela ficha do modelo de vídeo e volta com a conferência: o que saiu do pedido e o
// que apareceu sem a pessoa pedir aparecem sob o campo. Todo Melhorar que muda o texto
// deixa "Voltar ao meu texto" sob o campo, com o primeiro texto da pessoa. Na cena, se
// o servidor encurtou o texto para caber no limite do modelo, entra mais uma linha de
// apoio ("O texto foi encurtado…"), no mesmo tom das linhas "Confira".
//
// O "Encurtar" (17/11/2026): com alvo, o servidor pode tirar detalhe (adjetivos, efeitos,
// gestos secundários, luz, câmera), então o alvo só vai no clique explícito de encurtar:
// `melhorarRef.current({ alvo })`, chamado pela tela. O botão "Melhorar prompt" do campo e
// `melhorarRef.current()` sem argumento nunca mandam alvo. `modeloAlvo` é só o alvo de agora
// do campo: as linhas do alvo valem enquanto ele é o mesmo com que o Encurtar foi pedido (a
// pessoa mexeu na cena e o alvo mudou ou sumiu, elas somem). Linhas do alvo: "Para encurtar,
// saíram adjetivos e enfeites." ou "…saíram detalhes como…" (ou, sem o que saiu, "O texto foi encurtado. Confira…"); "Não deu para encurtar
// mais…" ou "Não deu tempo de encurtar mais…" quando voltou acima do alvo, mesmo com o texto
// igual; e "Não deu para encurtar sem tirar algo que você escreveu…" no lugar delas quando
// voltou o texto da pessoa por segurança (ou, quando o servidor diz o tamanho mínimo, "Sem tirar
// nenhuma ação, o mais curto fica com N caracteres…"). Sem alvo (o pedido longo), essas duas
// linhas valem só enquanto o `max` do campo é o do pedido: trocou de modelo, elas somem.
// `modeloCalado` e `modeloComPessoa` dizem quem está
// em cena: o Melhorar mira o teto desta cena, não o do pior caso.
//
// "Escrever a cena" (Lote 2, 18/11/2026), só na cena da linha do tempo (`escreverACena`): o mesmo
// botão vira "Escrever a cena" e monta a cena a partir da ideia, pelo guia do modelo, no próprio
// campo. Depois, a linha "Sugestão da IA…" (o que a IA acrescentou), as linhas "Confira" de sempre
// e "Voltar à minha ideia". A cena escrita para um modelo, com o modelo trocado depois, ganha a
// linha de escrever de novo. Tudo some quando a pessoa edita o texto ou troca de cena.
// ---------------------------------------------------------------------------

/** O "Melhorar prompt" do campo, para outro botão acionar: com `alvo`, é o "Encurtar". */
export type AcionarMelhorar = (opcoes?: { alvo?: number }) => boolean;

export function PromptTools({
  value,
  onChange,
  kind,
  max,
  disabled = false,
  onBusyChange,
  className,
  claude = null,
  seguirMarca,
  antes,
  contextoModelo = null,
  onMelhoria,
  onMelhorando,
  cortar = true,
  melhorarRef,
  rotulos,
}: {
  value: string;
  onChange: (next: string) => void;
  kind: PromptKind;
  /** O nome do botão e o gerúndio (padrão: "Melhorar prompt" / "Melhorando…"). */
  rotulos?: { acao: string; andando: string };
  /**
   * Modelo de vídeo e contexto do campo: o "Melhorar prompt" escreve pela ficha dele. Um `alvo`
   * aqui é ignorado: o alvo só vai pelo `melhorarRef.current({ alvo })`.
   */
  contextoModelo?: ContextoDoMelhorar | null;
  /** O "Melhorar prompt" voltou: o texto de antes, o novo e a conferência (quem chama mostra). */
  onMelhoria?: (melhoria: PromptMelhorado & { antes: string }) => void;
  /** O "Melhorar prompt" está esperando a resposta (o campo fica só leitura). */
  onMelhorando?: (pendente: boolean) => void;
  /** Controle a mais no começo da linha (ex.: pôr imagem no pedido). */
  antes?: ReactNode;
  /** Limite de caracteres do campo. */
  max?: number;
  disabled?: boolean;
  /** Gravando, transcrevendo ou melhorando: o texto ainda vai mudar. */
  onBusyChange?: (busy: boolean) => void;
  className?: string;
  /** O botão "Escrever" já montado: substitui "Melhorar prompt". */
  claude?: ReactNode;
  /** Voz da marca no "Melhorar prompt" (vai como `seguir_marca`); ausente = o servidor segue a marca. */
  seguirMarca?: boolean;
  /** false: a fala transcrita entra inteira, mesmo passando do limite (o contador mostra). */
  cortar?: boolean;
  /**
   * Recebe o "Melhorar prompt" do campo (true = pediu; false = saiu antes), para outro botão
   * acionar. Sem argumento, o Melhorar comum; com `{ alvo }`, o "Encurtar" (o único que manda alvo).
   */
  melhorarRef?: MutableRefObject<AcionarMelhorar | null>;
}) {
  const providers = useAppSetting<AiProviders>("ai_providers");
  const secrets = useSecretStatus();
  const { isAdmin } = useIsAdmin();
  const transcribe = useTranscribePrompt();
  const improve = useImprovePrompt();
  const capture = useRef<MicCapture | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  // a resposta chega depois: a fala entra no texto de agora, não no do clique
  const latest = useRef(value);
  latest.current = value;

  const recording = seconds !== null;
  const working = recording || transcribe.isPending || improve.isPending;
  useEffect(() => onBusyChange?.(working), [working, onBusyChange]);
  useEffect(() => onMelhorando?.(improve.isPending), [improve.isPending, onMelhorando]);
  // só existe no navegador: decide depois de montar
  const [micReady, setMicReady] = useState(false);
  useEffect(() => {
    setMicReady(micSupported());
    return () => capture.current?.cancel();
  }, []);

  const config = providers.data?.generator ?? DEFAULT_PROVIDER;
  const aiSecret = DRIVER_SECRET[config.driver];
  // lista desconhecida (quem não é admin não a lê): quem responde é o motor
  const missing = (name: string | undefined) =>
    !name || !secrets.data ? false : !secrets.data.includes(name);

  const failed = (error: Error) => {
    if (error instanceof PromptAssistError && error.connect) {
      if (isAdmin) openIntegration(error.connect);
      else toast.error("Peça a um administrador para conectar esta integração.");
      return;
    }
    toast.error(error.message);
  };

  const finish = async () => {
    const mic = capture.current;
    capture.current = null;
    setSeconds(null);
    const audio = await mic?.stop();
    if (!audio?.size) return;
    transcribe.mutate(audio, {
      onSuccess: (text) => onChange(appendSpoken(latest.current, text, cortar ? max : undefined)),
      onError: failed,
    });
  };

  // relógio da gravação; para sozinho no teto
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds((s) => (s === null ? s : s + 1)), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if (seconds !== null && seconds >= MIC_MAX_S) void finish();
    // `finish` muda a cada render; só o relógio dispara
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds]);

  const clickMic = async () => {
    if (recording) return void finish();
    if (missing("ELEVEN_API_KEY")) return openIntegration("elevenlabs");
    const mic = new MicCapture();
    try {
      await mic.start();
      capture.current = mic;
      setSeconds(0);
    } catch {
      mic.cancel();
      toast.error("Libere o microfone no navegador para falar.");
    }
  };

  // true: o Melhorar foi pedido; false: saiu antes (abriu a integração por falta de chave).
  // O alvo só vai quando quem chama passa `{ alvo }` (o "Encurtar"); o contexto do campo vai sem ele
  const clickImprove: AcionarMelhorar = (opcoes) => {
    if (missing(aiSecret)) {
      openIntegration(config.driver as IntegrationId);
      return false;
    }
    const antesDeMelhorar = value;
    improve.mutate(
      {
        text: value,
        kind,
        max,
        seguirMarca,
        contexto: contextoDoPedido(contextoModelo, opcoes?.alvo, max),
      },
      {
        onSuccess: (melhoria) => {
          onChange(melhoria.text);
          if (melhoria.mantido) toast("Seu pedido já estava completo: mantive como você escreveu.");
          onMelhoria?.({ ...melhoria, antes: antesDeMelhorar });
        },
        onError: failed,
      },
    );
    return true;
  };

  // outro botão da tela aciona este mesmo; o "Encurtar" chama com `{ alvo }`
  useEffect(() => {
    if (melhorarRef) melhorarRef.current = clickImprove;
  });

  const busy = disabled || transcribe.isPending || improve.isPending;
  return (
    <div
      className={cn("flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1", className)}
      data-testid="prompt-tools"
    >
      {antes}
      {micReady ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[13px] tabular-nums"
          disabled={busy}
          aria-label={recording ? "Parar e transcrever" : "Falar em vez de digitar"}
          aria-pressed={recording}
          onClick={() => void clickMic()}
          data-testid="prompt-mic"
        >
          {transcribe.isPending ? (
            <Spinner />
          ) : recording ? (
            <Square aria-hidden="true" />
          ) : (
            <Mic aria-hidden="true" />
          )}
          {recording ? formatClock(seconds) : null}
        </Button>
      ) : null}
      {claude ?? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[13px]"
          disabled={busy || recording || !value.trim()}
          // o botão do campo é sempre o Melhorar comum: nunca manda alvo
          onClick={() => clickImprove()}
          aria-busy={improve.isPending}
          data-testid="prompt-melhorar"
        >
          {improve.isPending ? <Spinner /> : <Wand2 aria-hidden="true" />}
          {improve.isPending
            ? (rotulos?.andando ?? "Melhorando…")
            : (rotulos?.acao ?? "Melhorar prompt")}
        </Button>
      )}
    </div>
  );
}

/** Campo de prompt pronto: a caixa de texto com os controles dentro dela. */
export function PromptField({
  value,
  onChange,
  kind,
  max,
  disabled,
  onBusyChange,
  className,
  claude = null,
  seguirMarca,
  anexos,
  ferramenta,
  caixa,
  modelo,
  modeloContexto,
  modeloRotulo,
  modeloLimites,
  modeloSemNome,
  modeloSegundos,
  modeloCenas,
  modeloFormato,
  modeloAlvo,
  modeloCalado,
  modeloComPessoa,
  onPromptEn,
  onMelhoria: avisarMelhoria,
  campoId,
  contador = false,
  cortar = true,
  melhorarRef,
  escreverACena = false,
  statusAoMelhorar = null,
  ...textarea
}: Omit<ComponentProps<typeof Textarea>, "value" | "onChange"> & {
  value: string;
  onChange: (next: string) => void;
  kind: PromptKind;
  /**
   * Campo que descreve a imagem que um modelo de vídeo gera ou edita: o model_id
   * dele. Sob a caixa entra como escrever para esse modelo (DicaDoModelo).
   */
  modelo?: string | null;
  /** O que o texto do campo é; sem contexto, a dica não aparece. */
  modeloContexto?: ContextoDaDica;
  /** Nome que a tela já mostra para o modelo (vale quando ele não tem ficha). */
  modeloRotulo?: string | null;
  /** `video_models.limits` do modelo: blocos fixos viram a frase de duração da dica. */
  modeloLimites?: LimitesDeDuracao | null;
  /** Sem logo e sem nome: a linha ao lado do campo já mostra o modelo. */
  modeloSemNome?: boolean;
  /** Duração do vídeo (ou da cena), em segundos: vai ao "Melhorar prompt" como dado. */
  modeloSegundos?: number | null;
  /** Número de cenas do vídeo: vai ao "Melhorar prompt" como dado. */
  modeloCenas?: number | null;
  /** 9:16, 16:9 ou 1:1. */
  modeloFormato?: string | null;
  /**
   * Só na cena: o alvo de agora do campo (o tamanho que o "Encurtar" da tela pediria). Não vai
   * no pedido (o alvo só vai por `melhorarRef.current({ alvo })`): serve para as linhas do alvo
   * sumirem quando ele muda ou some. Sem ele, nada muda.
   */
  modeloAlvo?: number;
  /**
   * Só na cena: pessoa em cena com fala narrada por cima. Com ele e `modeloComPessoa`, o
   * "Melhorar prompt" mira o teto desta cena; sem eles, o do pior caso.
   */
  modeloCalado?: boolean;
  /** Só na cena: há pessoa em cena, com ou sem fala. */
  modeloComPessoa?: boolean;
  /**
   * Cena (contexto cena_sem_imagem ou cena_com_imagem): o "Melhorar prompt" devolve
   * também o texto no formato do modelo, com as linhas fixas dele. Não tem tela aqui:
   * é para a linha do tempo mostrar em "O que vai para o modelo".
   */
  onPromptEn?: (texto: string) => void;
  /**
   * O "Melhorar prompt" voltou: a resposta inteira, com o texto de antes. Na cena, traz
   * também `coube`, `cortado`, `finalChars` e `cabeNoModelo` (a linha do tempo usa).
   */
  onMelhoria?: (melhoria: PromptMelhorado & { antes: string }) => void;
  /**
   * O assunto do campo (ex.: o vídeo ou a cena escolhida): mudou, as linhas "Confira" e o
   * "Voltar ao meu texto" do assunto anterior somem. O texto do campo não é tocado.
   */
  campoId?: string;
  /** O que fica DENTRO do campo, entre o texto e os controles (ex.: miniaturas das imagens do pedido). */
  anexos?: ReactNode;
  /** Controle a mais na linha de controles do campo (ex.: o ícone de pôr imagem). */
  ferramenta?: ReactNode;
  /** Eventos da caixa inteira do campo (arrastar e soltar um arquivo nele). */
  caixa?: Pick<
    HTMLAttributes<HTMLDivElement>,
    "onDrop" | "onDragOver" | "onDragEnter" | "onDragLeave"
  > & { destacada?: boolean };
  max?: number;
  /** "1.240 de 2.168" sob o campo, à direita (precisa de `max`). */
  contador?: boolean;
  /**
   * true (padrão): o campo não deixa passar de `max`. false: nada é cortado; o
   * texto pode passar do limite e o contador mostra quanto (quem usa trava o envio).
   */
  cortar?: boolean;
  /**
   * Recebe o "Melhorar prompt" do campo (true = pediu; false = saiu antes), para outro botão
   * acionar. Sem argumento, o Melhorar comum; com `{ alvo }`, o "Encurtar" (o único que manda alvo).
   */
  melhorarRef?: MutableRefObject<AcionarMelhorar | null>;
  onBusyChange?: (busy: boolean) => void;
  /** Campo de vídeo: "Escrever" pela IA de Texto de Ajustes, com a receita do tipo. */
  claude?: EscritaConfig | null;
  /** Voz da marca no "Melhorar prompt"; no "Escrever", vale `claude.seguirMarca`. */
  seguirMarca?: boolean;
  /**
   * Só na cena da linha do tempo (Lote 2): o botão é "Escrever a cena", e depois vêm a linha da
   * sugestão da IA, "Voltar à minha ideia" e, com o modelo trocado, a linha de escrever de novo.
   */
  escreverACena?: boolean;
  /**
   * A frase enquanto o botão do campo espera a resposta (role="status"). null: nenhuma (ex.: o
   * "Encurtar" da tela tem a dele).
   */
  statusAoMelhorar?: string | null;
}) {
  const escrita = useEscreverComClaude(claude, value, onChange, disabled);
  const { destacada, ...eventosDaCaixa } = caixa ?? {};
  const contadorId = useId();
  // o campo que corta no limite conta como o maxLength (texto cru)
  const conta = contador && max ? contadorDeCaracteres(value, max, { cru: cortar }) : null;
  // o contexto do pedido vai sem alvo: o alvo só vai no clique do "Encurtar" (melhorarRef)
  const contextoModelo = contextoDoMelhorar({
    modelo,
    contexto: modeloContexto,
    segundos: modeloSegundos,
    cenas: modeloCenas,
    formato: modeloFormato,
    max,
    calado: modeloCalado,
    comPessoa: modeloComPessoa,
  });
  // o alvo de agora do campo, validado como o pedido o mandaria: só para as linhas do alvo
  const alvoAgora = contextoDoPedido(contextoModelo, modeloAlvo, max)?.alvo;
  // Depois do "Melhorar prompt": o PRIMEIRO texto da pessoa (para "Voltar ao meu texto")
  // e o que saiu do pedido ou apareceu sem pedir. Vale enquanto o campo tem o texto que
  // a IA devolveu, no mesmo assunto: a pessoa editou ou trocou de cena, some. As linhas do
  // alvo também somem quando o alvo de agora não é o do pedido (a pessoa mexeu na cena)
  const [melhoria, setMelhoria] = useState<{ volta: VoltaDoTexto | null } & LinhasDoCampo>({
    volta: null,
    ...SEM_LINHAS,
  });
  const volta = voltaVisivel(melhoria.volta, value, campoId) ? melhoria.volta : null;
  // sem alvo, a trava do pedido longo ("Não deu para encurtar…", "…Corte uma ação à mão…") só
  // vale com o limite de agora igual ao do pedido: trocou de modelo e o limite mudou, ela some
  const linhas = linhasNaTela(melhoria, value, campoId, volta !== null, alvoAgora, max);
  // a resposta sobrescreve o campo: enquanto ela não chega, a pessoa não digita por cima
  const [melhorando, setMelhorando] = useState(false);
  // "Escrever a cena": o texto devolvido, o que a IA acrescentou e para qual modelo
  const [cenaEscrita, setCenaEscrita] = useState<CenaEscrita | null>(null);
  const daCena = escreverACena
    ? linhasDaCenaEscrita(cenaEscrita, value, campoId, modelo ?? null)
    : { sugestao: null, modeloTrocado: null };
  const onMelhoria = (m: PromptMelhorado & { antes: string }) => {
    const mudou = m.text !== m.antes;
    // o `max` do campo com que a melhoria foi pedida: esta função é a do render do clique (o
    // onSuccess do mutate guarda a de quando foi chamado), o mesmo `max` que foi no corpo
    const pedida = { ...m, max };
    // cena encurtada para caber no modelo, o que o Encurtar tirou (a pessoa confere), o Encurtar
    // acima do alvo ou o texto dela de volta por segurança: as linhas de apoio junto das "Confira"
    const depois = linhasDepoisDeMelhorar(melhoria, pedida, campoId);
    setMelhoria((atual) => ({
      volta: voltaDepoisDeMelhorar(atual.volta, m.antes, m.text, campoId),
      ...linhasDepoisDeMelhorar(atual, pedida, campoId),
    }));
    if (escreverACena) {
      const escrita = cenaEscritaDepois(
        m,
        { id: modelo ?? null, nome: modeloRotulo ?? null },
        campoId,
      );
      setCenaEscrita(escrita);
      if (escrita) toast.success("Cena escrita. Confira e gere.");
    } else if (mudou && !m.mantido && !depois.linhas.length) toast.success("Pedido organizado.");
    if (m.promptEn) onPromptEn?.(m.promptEn);
    avisarMelhoria?.(m);
  };
  return (
    <div className="space-y-2">
      <div
        {...eventosDaCaixa}
        className={cn(
          "rounded-[10px] border border-input bg-white transition-[box-shadow,border-color] duration-200 focus-within:border-[var(--via-navy-30)] focus-within:shadow-[var(--via-shadow-focus)]",
          // arquivo sendo arrastado por cima: borda fina e tinta leve, como um item selecionado
          destacada && "border-[var(--via-navy-30)] bg-[var(--via-navy-06)]",
          className,
        )}
      >
        <Textarea
          {...textarea}
          value={value}
          disabled={disabled}
          // a resposta sobrescreve o campo (Melhorar ou Escrever): enquanto ela não chega, só leitura
          readOnly={melhorando || escrita.ocupado || textarea.readOnly}
          aria-busy={melhorando || escrita.ocupado || undefined}
          aria-describedby={
            conta
              ? [textarea["aria-describedby"], contadorId].filter(Boolean).join(" ")
              : textarea["aria-describedby"]
          }
          maxLength={cortar ? max : undefined}
          onChange={(event) => onChange(event.target.value)}
          className="border-0 bg-transparent focus-visible:shadow-none"
        />
        {anexos}
        <PromptTools
          antes={ferramenta}
          value={value}
          onChange={onChange}
          kind={kind}
          max={max}
          disabled={disabled}
          onBusyChange={onBusyChange}
          className="px-2 pb-1.5"
          claude={escrita.botao}
          seguirMarca={seguirMarca ?? escrita.seguirMarca}
          contextoModelo={contextoModelo}
          onMelhoria={onMelhoria}
          onMelhorando={setMelhorando}
          cortar={cortar}
          melhorarRef={melhorarRef}
          rotulos={
            escreverACena ? { acao: "Escrever a cena", andando: "Escrevendo a cena…" } : undefined
          }
        />
      </div>
      {melhorando && statusAoMelhorar ? (
        // a espera passa de 2 s: diz o que acontece e quanto leva
        <p
          className="text-sm text-[var(--via-text-muted)]"
          role="status"
          data-testid="prompt-escrevendo"
        >
          {statusAoMelhorar}
        </p>
      ) : null}
      {daCena.modeloTrocado ? (
        <p
          className="text-sm text-[var(--via-text-primary)]"
          role="status"
          data-testid="prompt-modelo-trocado"
        >
          {daCena.modeloTrocado}
        </p>
      ) : null}
      {volta || linhas.length || daCena.sugestao ? (
        // texto de apoio, sem cor de alerta: a pessoa confere e decide; voltar é barato.
        // "Voltar ao meu texto", não "Desfazer": no editor de vídeo, Desfazer desfaz o vídeo
        <div className="space-y-0.5" role="status" data-testid="prompt-confira">
          {daCena.sugestao ? (
            <p className="text-sm text-[var(--via-text-muted)]" data-testid="prompt-sugestao">
              {daCena.sugestao}
            </p>
          ) : null}
          {linhas.map((linha) => (
            <p key={linha} className="text-sm text-[var(--via-text-muted)]">
              {linha}
            </p>
          ))}
          {volta ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 h-7 px-2 text-sm"
              disabled={disabled || melhorando}
              onClick={() => {
                onChange(volta.original);
                setMelhoria({ volta: null, ...SEM_LINHAS });
                setCenaEscrita(null);
              }}
              data-testid="prompt-voltar"
            >
              <Undo2 aria-hidden="true" />
              {escreverACena ? "Voltar à minha ideia" : "Voltar ao meu texto"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {/* sem modelo ou sem contexto, a linha não existe: Criar, slide, onboarding e fala ficam iguais */}
      {conta ? (
        // o contador à direita, na linha da dica do modelo
        <div className="flex items-start justify-end gap-3">
          {modeloContexto ? (
            <DicaDoModelo
              modelo={modelo}
              contexto={modeloContexto}
              rotulo={modeloRotulo}
              limites={modeloLimites}
              semNome={modeloSemNome}
              className="min-w-0 flex-1"
            />
          ) : null}
          <p
            id={contadorId}
            className={cn(
              "shrink-0 text-[13px] tabular-nums",
              conta.perto
                ? "font-medium text-[var(--via-text-primary)]"
                : "text-[var(--via-text-muted)]",
            )}
            data-testid="prompt-contador"
          >
            {conta.rotulo}
          </p>
        </div>
      ) : modeloContexto ? (
        <DicaDoModelo
          modelo={modelo}
          contexto={modeloContexto}
          rotulo={modeloRotulo}
          limites={modeloLimites}
          semNome={modeloSemNome}
        />
      ) : null}
      {escrita.faixa}
    </div>
  );
}
