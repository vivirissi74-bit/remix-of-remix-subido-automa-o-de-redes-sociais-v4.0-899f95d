import {
  ChevronDown,
  ImagePlus,
  Lightbulb,
  Lock,
  Mic,
  Minus,
  Plus,
  RotateCcw,
  VolumeX,
  Wand2,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import {
  GateEstimateLine,
  type GateEstimateState,
} from "@/components/generation/gate-estimate-line";
import { PromptField, type AcionarMelhorar } from "@/components/prompt/prompt-tools";
import { CartaoDoModelo, JanelaDeModelos } from "@/components/video/linha/modelo-da-cena";
import { ExemploDoModelo } from "@/components/video/linha/exemplo-do-modelo";
import { dicaDaFalaMedida } from "@/components/video/linha/fala-medida";
import { FotosDaCena } from "@/components/video/linha/fotos-da-cena";
import { Moldura, Palco, SeloDaMoldura } from "@/components/video/linha/palco";
import { ReguaDoPedido } from "@/components/video/linha/regua-do-pedido";
import { useReferenciaDeEstilo } from "@/components/video/referencia-de-estilo";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingOverlay } from "@/components/ui/loading-overlay";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { usePendenciaDasFotos } from "@/hooks/use-pendencia-das-fotos";
import {
  useEnviarImagemDaCena,
  useGuardandoReferencia,
  useModelosDaCena,
  usePreviaDoEstilo,
} from "@/hooks/use-linha-do-tempo";
import { BRAND_LABEL } from "@/lib/brands";
import { confirmacaoDaCena, rotuloDoGerarCena } from "@/lib/confirmar-gasto";
import { caracteres } from "@/lib/contador-de-caracteres";
import type { ContextoDaDica } from "@/lib/dica-do-modelo";
import type { ReferenciaDoVideo } from "@/lib/estilo-da-referencia";
import { openIntegration } from "@/lib/integration-modal";
import {
  ajusteDaDuracao,
  avisoDaNarracaoSemConexao,
  baseDoGuia,
  dicaDaFala,
  dicaDoProduto,
  ehFaixaContinua,
  FALA_MAX,
  faixaDoPedido,
  faltaDaNarracaoSemConexao,
  faltaParaGerar,
  fraseDaDuracao,
  fraseDaFaixa,
  limiteDoPedido,
  linhaDaEstimativa,
  linhaDaFaixa,
  modeloInicial,
  narracaoInicial,
  narracaoSemConexao,
  orcamentoDoPedido,
  pedidoDaProxima,
  passoDaDuracao,
  pedidoParaModelo,
  recomendar,
  RESOLUCAO_PADRAO,
  SEM_NARRACAO,
  situacaoNaFaixa,
  TELA_DO_FORMATO,
  temFala,
  TEMPO_TIPICO,
  travaDaImagemFora,
  travaDoComeco,
  travaDoPedidoLongo,
  travaDoTempoTotal,
  trocaParaAFala,
  type ContaDaNarracao,
  type Intencao,
  type LimitesDaLinha,
  type TravaDoPedidoLongo,
} from "@/lib/linha-da-tela";
import {
  custoDaCena,
  impedimento,
  planoDaReferencia,
  type CenaDaLinha,
  type Formato,
  type Impedimento,
  type ModeloDaCena,
  type PedidoDeCena,
} from "@/lib/linha-do-tempo";
import { statusDoEscreverACena } from "@/lib/prompt-assist";
import { CENA_NO_CONTEXTO_MAX } from "@/lib/receitas-de-video";
import { textoCitaPessoa } from "@/lib/texto-cita-pessoa";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// O formulário de uma cena, no palco, em passos numerados (protótipo de 18/11,
// docs/prototipos/campo-video.html): 1 Referência, 2 O que a cena conta (o pedido
// com a dica do modelo, o começo e se aparece gente), 3 Narração (com ou sem), 4
// Duração (segundos abertos no limite do modelo), 5 Modelo desta cena; depois a
// trava com o conserto de um clique e a linha de custo com UMA ação navy. O modelo
// vem por último, já marcado: o recomendado para a cena como ela está (seção 10 do
// plano), até a pessoa escolher outro. As travas são as de `impedimento`, a mesma
// regra que o servidor confere antes de gastar, mais as do vídeo (começo do fim de
// uma anterior que não saiu, tempo máximo do vídeo). Da cena 2 em diante, o começo
// padrão é o fim da anterior.
//
// A referência de estilo (useReferenciaDeEstilo) tem o passo próprio no topo: o
// botão, o painel e o selo. Ela vale para o vídeo inteiro (mora em quem monta o
// formulário); a cena usa um plano dela (`plano_da_referencia`). O que vai ao modelo
// vem do servidor (`linha_previa_estilo`), com a regra do motor. Enquanto a leitura
// do link anda, o Gerar e o Cancelar travam e a página trava a troca de cena
// (`onTravarTroca`): desmontar o formulário perderia a leitura paga.
// ---------------------------------------------------------------------------

/** O Gerar travado durante a leitura da referência diz por quê. */
const ESPERE_A_LEITURA = "Espere a leitura da referência terminar.";
/** O Gerar travado enquanto a referência trocada é guardada no vídeo (segundos). */
const GUARDANDO_A_REFERENCIA = "Guardando a referência no vídeo. O Gerar volta em instantes.";

/** Travas que são do modelo escolhido: a frase leva o nome dele e a saída é trocar de modelo. */
const DO_MODELO = new Set([
  "sem_conexao",
  "nao_comeca_de_quadro",
  "precisa_de_quadro",
  "recusa_pessoas",
  "fala_maior_que_o_modelo",
  "duracao_nao_aceita",
]);

/** Modelo que não entra neste lote: a frase leva o nome dele e não há botão (nem conectar). */
const INDISPONIVEL = "indisponivel";

export function CenaForm({
  formato,
  numero,
  modo,
  inicial = null,
  falaMedida = null,
  ideia = null,
  legenda,
  narracaoNa,
  vozNome,
  imagemSalvaUrl = null,
  anterior = null,
  quadroAnteriorUrl = null,
  limites = null,
  segundosLivres = null,
  enviando,
  bloqueio = null,
  motivoDoBloqueio = null,
  aviso = null,
  referencia,
  onReferencia,
  jobId = null,
  onTravarTroca,
  onGerar,
  onCancelar,
}: {
  /** a referência de estilo do vídeo (`config.referencia`; antes de o vídeo existir, a da tela) */
  referencia: ReferenciaDoVideo | null;
  /**
   * a troca da referência: quem monta guarda o MESMO objeto (o Desfazer do painel confere por
   * identidade) e, com o vídeo criado, grava no servidor
   */
  onReferencia: (referencia: ReferenciaDoVideo | null) => void;
  /** o vídeo já existe: a prévia do que vai ao modelo usa a referência e o formato dele */
  jobId?: string | null;
  /** a leitura da referência começou (true) ou acabou (false): a página trava a troca de cena */
  onTravarTroca?: (travar: boolean) => void;
  /** frase sob o título (ex.: "A cena de agora fica até a nova chegar.") */
  aviso?: string | null;
  formato: Formato;
  numero: number;
  /** "melhorar": "Gerar de novo" uma cena pronta (a de agora fica até a nova chegar) */
  modo: "nova" | "refazer" | "melhorar";
  /** pedido guardado (refazer); null = em branco */
  inicial?: PedidoDeCena | null;
  /**
   * a fala já narrada da cena refeita e quanto ela mediu: com a mesma fala, a conferência
   * da duração usa a medida (a narração é reaproveitada), igual ao servidor
   */
  falaMedida?: { fala: string; segundos: number } | null;
  /**
   * a ideia que veio de outra tela (`?brief=`): o texto inicial de "O que a cena conta" na cena
   * nova, inteiro (passou do limite do modelo, o contador mostra e o Gerar trava)
   */
  ideia?: string | null;
  /** a legenda do vídeo (ou a da cena, ao refazer) */
  legenda: boolean;
  /** quem cobra a narração ("ElevenLabs"; "HeyGen" com a voz da marca na HeyGen) */
  narracaoNa: string;
  /** "Voz padrão da marca", "Voz Marina" */
  vozNome: string;
  /** link da imagem de começo guardada (refazer) */
  imagemSalvaUrl?: string | null;
  /** a cena antes desta na ordem (da cena 2 em diante), com o número dela */
  anterior?: { cena: CenaDaLinha; numero: number } | null;
  /** link do último quadro da anterior (a moldura "A cena N começa daqui") */
  quadroAnteriorUrl?: string | null;
  /** limites do vídeo e quantos segundos ainda cabem (cena nova) */
  limites?: LimitesDaLinha | null;
  segundosLivres?: number | null;
  /** o pedido está indo ao servidor */
  enviando: boolean;
  /** trava que não é da cena (ex.: teto de vídeos em produção) */
  bloqueio?: string | null;
  /** a frase do bloqueio sob o Gerar, quando ela não aparece em outro lugar da tela */
  motivoDoBloqueio?: string | null;
  /** A confirmação com o custo espera a promessa: fecha quando o servidor responde. */
  onGerar: (pedido: PedidoDeCena) => void | Promise<unknown>;
  onCancelar?: () => void;
}) {
  const { isAdmin } = useIsAdmin();
  const { query, modelos, primarioId, pronto } = useModelosDaCena(formato, RESOLUCAO_PADRAO);
  // a conta que narra (ElevenLabs, ou a HeyGen com a voz da marca nela) está conectada? Sem a
  // lista de chaves (carregando ou falhou), não afirma nada nem trava. A consulta é relida ao
  // salvar a chave e ao voltar para a aba (CONNECTION_QUERY_KEYS): conectou, a tela atualiza.
  const segredos = useSecretStatus();
  const semConexao = narracaoSemConexao(narracaoNa, segredos.isSuccess ? segredos.data : null);
  const [pedido, setPedido] = useState<PedidoDeCena>(
    () => inicial ?? pedidoDaProxima(numero, { legenda, resolucao: RESOLUCAO_PADRAO }, ideia),
  );
  const [janela, setJanela] = useState(false);
  // gerar gasta no modelo de vídeo: confirma com o custo antes (L0, 20/11)
  const [confirmando, setConfirmando] = useState(false);
  // refazer guarda o modelo da tentativa anterior; cena nova segue o recomendado
  const [manual, setManual] = useState(modo !== "nova");
  const [intencao, setIntencao] = useState<Intencao>("igual");
  const [promptOcupado, setPromptOcupado] = useState(false);
  const [falaOcupada, setFalaOcupada] = useState(false);
  // "Com narração" ou "Sem narração": com Sem, a fala vai vazia (sem voz, sem o som do modelo
  // e sem legenda) e o texto escrito fica guardado para voltar se a pessoa remarcar Com
  // sem a conta da narração conectada, a cena nova abre em "Sem narração"; com ela, herda a
  // escolha da cena anterior (a primeira abre "Com narração")
  const [narracao, setNarracao] = useState(() =>
    narracaoInicial(modo, inicial, {
      semConexao: Boolean(semConexao),
      anterior: anterior?.cena ?? null,
    }),
  );
  const falaGuardada = useRef("");
  // a pessoa já escolheu a narração: a lista de chaves que chega depois não muda a escolha
  const narracaoEscolhida = useRef(false);
  const narracaoId = useId();
  // o modelo de antes da última troca feita pela pessoa ("Voltar para…" do pedido longo)
  const [anteriorId, setAnteriorId] = useState<string | null>(null);
  // o "Melhorar prompt" do campo, acionado pelo "Encurtar" da trava do pedido longo
  const melhorar = useRef<AcionarMelhorar | null>(null);
  // a pessoa já disse que ninguém aparece nesta cena, apesar do texto: não pergunta de novo
  const [genteDispensada, setGenteDispensada] = useState(false);
  // o texto depois de uma pausa na digitação: a pergunta não pisca a cada tecla ("pai" a
  // caminho de "paisagem") e vale também quando a palavra é a última do texto
  const [pedidoParado, setPedidoParado] = useState(pedido.pedido);
  useEffect(() => {
    const timer = window.setTimeout(() => setPedidoParado(pedido.pedido), 700);
    return () => window.clearTimeout(timer);
  }, [pedido.pedido]);
  // qual dos dois "Encurtar" está rodando: o da faixa (com alvo) ou o da trava do pedido longo
  const [encurtando, setEncurtando] = useState<"faixa" | "trava" | null>(null);
  useEffect(() => {
    if (!promptOcupado) setEncurtando(null);
  }, [promptOcupado]);
  const [imagemLocal, setImagemLocal] = useState<{ url: string; fora: boolean } | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  // o começo de agora: o envio da imagem termina depois e não pode desfazer "Só do texto"
  const inicioAgora = useRef(pedido.inicio);
  inicioAgora.current = pedido.inicio;
  const enviarImagem = useEnviarImagemDaCena();
  // foto que guia a cena subindo (FotosDaCena): o Gerar espera
  const [enviandoFotos, setEnviandoFotos] = useState(false);
  const falaS =
    falaMedida && pedido.fala.trim() && pedido.fala.trim() === falaMedida.fala
      ? falaMedida.segundos
      : undefined;
  const ctx = { formato, numero, ...(falaS != null ? { fala_s: falaS } : {}) };
  const tela = TELA_DO_FORMATO[formato];

  // o recomendado para a cena como ela está: marcado enquanto a pessoa não escolher outro
  const rec = pronto ? recomendar(modelos, pedido, ctx, intencao) : null;
  const recId = rec?.modelo.id ?? null;
  useEffect(() => {
    if (!pronto || !modelos.length) return;
    const guardado = modelos.some((m) => m.id === pedido.modelo_id);
    if (manual && guardado) return;
    if (rec && rec.modelo.id !== pedido.modelo_id) {
      setPedido((p) => pedidoParaModelo(p, rec.modelo));
      return;
    }
    // ninguém serve como está: fica o que já estava (a trava diz o que mudar), ou o primário
    if (!guardado) {
      const m = modeloInicial(modelos, primarioId, pedido, ctx);
      if (m) setPedido((p) => pedidoParaModelo(p, m));
    }
    // o recomendado muda com o pedido; o pedido entra pelo setPedido
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, modelos, primarioId, manual, recId, pedido.modelo_id]);

  // o link local da imagem enviada sai da memória ao trocar e ao sair
  const urlLocal = imagemLocal?.url;
  useEffect(() => () => (urlLocal ? URL.revokeObjectURL(urlLocal) : undefined), [urlLocal]);

  const modelo = modelos.find((m) => m.id === pedido.modelo_id) ?? null;
  const pendenciaDasFotos = usePendenciaDasFotos(
    pedido.referencias ?? [],
    Boolean(modelo?.referencias),
  );

  // o valor de segundos fora do limite do modelo (digitado, ou o de antes de trocar de
  // modelo) vira o aceito mais perto, e a tela diz ("40 s virou 15 s")
  // o aviso vale para a duração que ele diz: outra mudança de segundos o apaga
  const [ajuste, setAjuste] = useState<{ texto: string; seg: number } | null>(null);
  const avisoDaDuracao = ajuste?.seg === pedido.seg ? ajuste.texto : null;
  const duracaoVista = useRef<{ id: string; seg: number } | null>(null);
  useEffect(() => {
    if (!modelo) return;
    const antes = duracaoVista.current;
    duracaoVista.current = { id: modelo.id, seg: pedido.seg };
    if (!antes || antes.id === modelo.id) return;
    // trocou o modelo: só avisa quando o novo não faz a duração de antes
    const texto =
      antes.seg !== pedido.seg && !modelo.duracoes.includes(antes.seg)
        ? ajusteDaDuracao(modelo.nome, modelo.duracoes, antes.seg).aviso
        : null;
    setAjuste(texto ? { texto, seg: pedido.seg } : null);
  }, [modelo, pedido.seg]);

  // a referência de estilo: o plano da cena (o escolhido, senão o padrão pela posição; refazer
  // herda o da cena), a prévia do que vai ao modelo e o painel
  const plano = planoDaReferencia(referencia?.estilo, numero, pedido.plano_da_referencia) ?? 0;
  const mudarPlano = useCallback(
    (indice: number) => setPedido((p) => ({ ...p, plano_da_referencia: indice })),
    [],
  );
  const envio = usePreviaDoEstilo({
    jobId,
    referencia,
    // o pedido e a fala como vão no Gerar
    cena: modelo
      ? {
          pedido: pedido.pedido.trim(),
          modelo_id: modelo.id,
          inicio: pedido.inicio,
          formato,
          pessoas: pedido.pessoas,
          fala: pedido.fala.trim(),
          plano,
          ordem: numero,
        }
      : null,
  });
  const ref = useReferenciaDeEstilo({
    referencia,
    onChange: onReferencia,
    modelo: modelo?.nome ?? "",
    plano,
    onPlano: mudarPlano,
    ordem: numero,
    envio,
    desabilitado: enviando,
    rotulo: "Pôr uma referência",
  });
  const lendo = ref.lendo;
  const guardandoReferencia = useGuardandoReferencia(jobId);
  // a leitura andando: nada pode desmontar este formulário (a leitura paga se perderia)
  useEffect(() => {
    if (!onTravarTroca) return;
    onTravarTroca(lendo);
    return () => onTravarTroca(false);
  }, [lendo, onTravarTroca]);

  const comImagem = pedido.inicio === "imagem";
  const doFimDaAnterior = pedido.inicio === "anterior";
  const imagemUrl =
    imagemLocal?.url ??
    (comImagem && inicial?.inicio_path && pedido.inicio_path === inicial.inicio_path
      ? imagemSalvaUrl
      : null);
  const imagemFora = comImagem && Boolean(imagemLocal?.fora);
  const imp = modelo ? impedimento(pedido, modelo, ctx) : null;
  // o limite do pedido é do modelo e do começo da cena; passou, nada é cortado: o Gerar trava
  const limite = limiteDoPedido(modelo, pedido.inicio);
  const longo = travaDoPedidoLongo(pedido, modelo, modelos, ctx, anteriorId);
  // a faixa em que o modelo rende melhor, para este começo e quem está em cena (gente,
  // fala): só informa, não trava o Gerar. O limite acima segue o pior caso
  const faixa = modelo
    ? faixaDoPedido(modelo, pedido.inicio, { pessoas: pedido.pessoas, temFala: temFala(pedido) })
    : null;
  const tamanho = caracteres(pedido.pedido);
  const naFaixa = faixa ? situacaoNaFaixa(tamanho, faixa, limite) : null;
  const fraseDoTamanho = faixa && naFaixa ? fraseDaFaixa(naFaixa, faixa) : null;
  // com faixa, o guia divide a faixa; sem faixa, o limite
  const orcamento = orcamentoDoPedido(limite, faixa?.max ?? limite);
  // o "Encurtar" (da faixa e da trava do pedido longo) aciona o "Melhorar prompt" do campo
  // o texto cita uma pessoa e o seletor diz "sem gente": a tela pergunta uma vez por cena
  const citada = !pedido.pessoas && !genteDispensada ? textoCitaPessoa(pedidoParado) : null;
  const genteNoTexto = citada?.cita ? (citada.termo ?? null) : null;
  // o alvo de agora do campo: o máximo da faixa, só quando o texto passou dela
  const alvo = naFaixa === "acima" ? faixa?.max : undefined;
  // Só o "Encurtar" da faixa manda o alvo. Dentro do limite e sem alvo, o Melhorar não tira
  // nada; acima do limite (a trava do pedido longo), o servidor tira detalhe para caber e
  // diz o que tirou. Nos dois casos, o que perderia fala, número ou nome volta como estava
  const encurtandoAFaixa = encurtando === "faixa" && promptOcupado;
  const encurtar = (comAlvo: boolean) => {
    // o Melhorar que sai antes (ex.: abriu a integração) não deixa "Encurtando…" preso
    const opcoes = comAlvo && alvo != null ? { alvo } : undefined;
    setEncurtando(melhorar.current?.(opcoes) === true ? (comAlvo ? "faixa" : "trava") : null);
  };
  // as travas do vídeo, depois das do modelo: começo sem de onde partir, foto de pessoa sem a
  // autorização registrada (ou de apresentador que saiu da lista), tempo do vídeo
  const travaDoVideo =
    travaDoComeco(pedido, anterior?.cena ?? null, anterior?.numero ?? numero - 1) ??
    pendenciaDasFotos ??
    (modelo && limites && segundosLivres != null
      ? travaDoTempoTotal(pedido.seg, segundosLivres, modelo.duracoes, limites)
      : null);
  // o pedido longo tem a trava própria (com as saídas); a do servidor só aparece se ela faltar
  const trava =
    imp && imp.codigo !== "pedido_vazio" && !(imp.codigo === "pedido_longo" && longo)
      ? imp
      : travaDoVideo;
  const trocaDaFala = modelo ? trocaParaAFala(pedido, modelos, modelo, ctx, primarioId) : null;
  const falta = faltaParaGerar(pedido, modelo, {
    enviandoImagem: enviarImagem.isPending || enviandoFotos,
    narracao,
    semConexao: semConexao ? faltaDaNarracaoSemConexao(semConexao, isAdmin) : null,
  });
  const pode =
    !falta &&
    !imp &&
    !longo &&
    !travaDoVideo &&
    !imagemFora &&
    !bloqueio &&
    !enviando &&
    !promptOcupado &&
    !falaOcupada &&
    !lendo &&
    !guardandoReferencia;
  // o Gerar desabilitado sempre diz por quê; a leitura da referência primeiro (passa sozinha)
  const motivoDoGerar = lendo
    ? ESPERE_A_LEITURA
    : guardandoReferencia
      ? GUARDANDO_A_REFERENCIA
      : (falta ?? motivoDoBloqueio);
  const contexto: ContextoDaDica =
    pedido.inicio === "texto" ? "cena_sem_imagem" : "cena_com_imagem";
  // da cena 2 em diante, só do texto: cada cena inventa o produto de novo
  const dicaProduto = dicaDoProduto(pedido.inicio, numero);
  const muda = (parcial: Partial<PedidoDeCena>) => setPedido((p) => ({ ...p, ...parcial }));
  const escolherNarracao = (com: boolean) => {
    narracaoEscolhida.current = true;
    if (com === narracao) return;
    if (com) {
      muda({ fala: falaGuardada.current });
    } else {
      falaGuardada.current = pedido.fala;
      muda({ fala: "" });
    }
    setNarracao(com);
  };
  // a lista de chaves chegou depois de abrir e a conta da narração não está conectada: a cena
  // nova passa a "Sem narração", se a pessoa ainda não escolheu nem escreveu a fala
  const semConexaoId = semConexao?.id ?? null;
  useEffect(() => {
    if (modo !== "nova" || !semConexaoId || narracaoEscolhida.current) return;
    if (!narracao || pedido.fala.trim()) return;
    falaGuardada.current = pedido.fala;
    muda({ fala: "" });
    setNarracao(false);
    // só quando a conta passa a ser conhecida como desconectada
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semConexaoId]);
  // troca de modelo feita pela pessoa: guarda o de antes para o "Voltar para…"
  const trocouDe = (novoId: string) => {
    if (modelo && modelo.id !== novoId) setAnteriorId(modelo.id);
  };

  const escolherArquivo = () => arquivo.current?.click();
  const aoEscolherArquivo = (file: File | undefined) => {
    if (!file) return;
    const local = URL.createObjectURL(file);
    enviarImagem.mutate(file, {
      onSuccess: ({ path, formato: daImagem }) => {
        // a pessoa voltou para "Só do texto" enquanto a imagem subia: nada muda
        if (inicioAgora.current !== "imagem") {
          URL.revokeObjectURL(local);
          return;
        }
        setImagemLocal({ url: local, fora: daImagem === "outro" || daImagem == null });
        setPedido((p) =>
          p.inicio === "imagem"
            ? {
                ...p,
                inicio_path: path,
                imagem_formato: daImagem && daImagem !== "outro" ? daImagem : null,
              }
            : p,
        );
      },
      onError: (err) => {
        URL.revokeObjectURL(local);
        toast.error("Não deu para enviar a imagem", { description: err.message });
      },
    });
  };

  const gerar = () => {
    if (!pode) return;
    const { plano_da_referencia: _plano, ...semPlano } = pedido;
    return onGerar({
      ...semPlano,
      pedido: pedido.pedido.trim(),
      // "Sem narração": a fala vai vazia (o servidor não gera voz nem legenda)
      fala: narracao ? pedido.fala.trim() : "",
      legenda,
      inicio_path: comImagem ? pedido.inicio_path : null,
      imagem_formato: comImagem ? pedido.imagem_formato : null,
      // o plano só vai com a referência posta (o servidor confere se é um plano do estilo)
      ...(referencia ? { plano_da_referencia: plano } : {}),
    });
  };

  const usd = modelo ? custoDaCena(modelo, pedido.seg) : null;
  const quemCobra = modelo ? BRAND_LABEL[modelo.provedor] : "";
  // a narração não tem preço no catálogo: a linha diz "sem estimativa" para ela
  const base = modelo ? linhaDaEstimativa(pedido, modelo, quemCobra, narracaoNa) : "";
  const estimativa: GateEstimateState = query.isLoading
    ? { kind: "loading" }
    : query.isError
      ? { kind: "error", error: query.error as Error, onRetry: () => void query.refetch() }
      : !modelo
        ? { kind: "pending", reason: "Escolha o modelo da cena." }
        : usd != null
          ? { kind: "catalog", maxUsd: usd, dependsOn: base }
          : { kind: "none", reason: base };

  const anteriorPronta = anterior?.cena.estado === "pronta";
  const comQuadro = doFimDaAnterior && anteriorPronta && Boolean(quadroAnteriorUrl);
  const moldura = (
    <Moldura formato={formato} tracejada={!(comImagem && imagemUrl) && !comQuadro}>
      {comImagem && imagemUrl ? (
        <>
          <img src={imagemUrl} alt="" className="absolute inset-0 size-full object-contain" />
          <SeloDaMoldura>
            {imagemFora ? "Imagem fora do formato" : `Imagem enviada · ${tela.palavra}`}
          </SeloDaMoldura>
        </>
      ) : comQuadro ? (
        <>
          <img
            src={quadroAnteriorUrl!}
            alt={`Último quadro da cena ${anterior?.numero}`}
            className="absolute inset-0 size-full object-cover"
          />
          <SeloDaMoldura>A cena {numero} começa daqui</SeloDaMoldura>
        </>
      ) : doFimDaAnterior && anterior ? (
        anteriorPronta ? (
          `A cena ${numero} começa do último quadro da cena ${anterior.numero}.`
        ) : (
          `A cena ${numero} começa do fim da cena ${anterior.numero}, quando ela ficar pronta.`
        )
      ) : modo !== "nova" ? (
        "A cena refeita aparece aqui."
      ) : (
        `A cena ${numero} aparece aqui quando ficar pronta.`
      )}
      <LoadingOverlay
        active={enviarImagem.isPending}
        label="Enviando a imagem…"
        hint="Leva alguns segundos."
      />
    </Moldura>
  );

  return (
    <Palco
      formato={formato}
      moldura={moldura}
      ocupado={enviando}
      formulario
      testId="linha-palco-formulario"
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (pode) setConfirmando(true);
        }}
        data-testid="linha-cena-form"
      >
        <div className="space-y-1">
          <h2 className="text-lg font-medium text-[var(--via-text-primary)]">
            {modo === "melhorar"
              ? `Gerar de novo a cena ${numero}`
              : modo !== "nova"
                ? `Refazer a cena ${numero}`
                : numero === 1
                  ? "Comece pela primeira cena"
                  : `Cena ${numero}`}
          </h2>
          {modo !== "nova" ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              {aviso ?? "Mude o que quiser: vale o que estiver escrito aqui."}
            </p>
          ) : aviso ? (
            <p className="text-sm text-[var(--via-text-muted)]">{aviso}</p>
          ) : null}
        </div>

        <Passo n={1} titulo="Referência" nota="opcional, vale para o vídeo inteiro">
          {ref.acima ? null : (
            <p className="text-sm text-[var(--via-text-muted)]">
              Copie o enquadramento, a câmera e a luz de um vídeo que você gosta.
            </p>
          )}
          {ref.botao ? <div>{ref.botao}</div> : null}
          {ref.acima}
        </Passo>

        <Passo n={2} titulo="O que a cena conta" htmlFor="linha-pedido">
          <div className="space-y-1.5">
            <PromptField
              id="linha-pedido"
              rows={3}
              kind="scene"
              max={limite}
              contador
              // nunca corta calado: passou do limite, o contador mostra e o Gerar trava
              cortar={false}
              melhorarRef={melhorar}
              placeholder="Escreva só a ideia, do seu jeito. Ex.: café gelado no balcão, clima de verão. O Escrever a cena monta a cena aqui mesmo."
              value={pedido.pedido}
              onChange={(texto) => muda({ pedido: texto })}
              onBusyChange={setPromptOcupado}
              // "Escrever a cena" (Lote 2): monta a cena a partir da ideia, pelo guia do modelo da
              // cena, na duração e no formato dela; o texto entra aqui mesmo
              escreverACena
              // o Encurtar da faixa tem a frase dele; o da trava e o Escrever, a daqui
              statusAoMelhorar={
                encurtando === "faixa"
                  ? null
                  : encurtando === "trava"
                    ? "Encurtando a cena para caber no limite: sai detalhe (adjetivos, efeitos, luz, câmera); a ação, as falas, os números e os nomes ficam. Leva alguns segundos."
                    : statusDoEscreverACena(modelo?.nome)
              }
              // o cartão da IA de Texto (quem escreve, com Trocar), uma vez só no formulário; a
              // voz da marca fica na narração (a marca nunca muda a imagem)
              claude={{ tipo: "cena", alvo: "pedido-da-cena", semBotao: true, semVozDaMarca: true }}
              modelo={modelo?.id ?? null}
              modeloContexto={contexto}
              modeloRotulo={modelo?.nome}
              modeloSegundos={pedido.seg}
              modeloFormato={formato}
              // o alvo de agora (só acima do ideal), para as linhas do alvo aparecerem e sumirem;
              // quem manda o alvo no pedido é só o clique do "Encurtar" da faixa
              modeloAlvo={alvo}
              // quem está em cena, como o motor envia: o Melhorar mira a faixa desta cena
              modeloComPessoa={pedido.pessoas}
              modeloCalado={pedido.pessoas && temFala(pedido)}
              data-testid="linha-pedido"
            />
            {faixa && modelo ? (
              // a faixa ideal do modelo: régua (só desenho) e o estado dito em texto; não trava
              <div className="space-y-1.5" data-testid="linha-faixa">
                <ReguaDoPedido tamanho={tamanho} faixa={faixa} limite={limite} />
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm text-[var(--via-text-muted)] tabular-nums">
                    {linhaDaFaixa(modelo.nome, faixa, limite)}
                  </p>
                  <p
                    className="text-sm font-medium text-[var(--via-text-primary)]"
                    role="status"
                    aria-live="polite"
                    data-testid="linha-faixa-estado"
                  >
                    {fraseDoTamanho}
                  </p>
                </div>
                {naFaixa === "acima" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={promptOcupado}
                    aria-busy={encurtandoAFaixa || undefined}
                    onClick={() => encurtar(true)}
                    data-testid="linha-encurtar-faixa"
                  >
                    {encurtandoAFaixa ? <Spinner /> : <Wand2 aria-hidden="true" />}
                    {encurtandoAFaixa ? "Encurtando a cena…" : "Encurtar a cena"}
                  </Button>
                ) : null}
                {encurtandoAFaixa ? (
                  // a espera passa de 2 s: diz o que acontece e quanto pode levar
                  <p
                    className="text-sm text-[var(--via-text-muted)]"
                    role="status"
                    data-testid="linha-encurtando"
                  >
                    Encurtando a cena: sai detalhe (adjetivos, efeitos, gestos secundários, luz,
                    câmera); a ação, as falas, os números e os nomes ficam. Costuma levar alguns
                    segundos; o texto fica como está até a resposta chegar.
                  </p>
                ) : null}
              </div>
            ) : null}
            {/* a divisão sugerida do texto na faixa do modelo (ou no limite, sem faixa): guia, não trava */}
            {/* um texto pronto do modelo, para quem não sabe por onde começar */}
            <ExemploDoModelo
              modeloId={modelo?.id}
              nome={modelo?.nome}
              contexto={contexto}
              atual={pedido.pedido}
              onUsar={(texto) => muda({ pedido: texto })}
              desabilitado={promptOcupado || enviando}
            />
            <Collapsible>
              <CollapsibleTrigger
                className="group inline-flex cursor-pointer items-center gap-1 text-sm font-medium text-[var(--via-text-primary)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
                data-testid="linha-orcamento"
              >
                Como dividir o texto
                <ChevronDown
                  aria-hidden="true"
                  className="size-3.5 transition-transform group-data-[state=open]:rotate-180"
                />
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-1 pt-1.5 text-sm text-[var(--via-text-muted)]">
                {orcamento.curto ? (
                  <p className="font-medium text-[var(--via-text-primary)]">{orcamento.curto}</p>
                ) : null}
                <p>
                  {baseDoGuia(faixa, limite)}: {orcamento.linha}.
                </p>
              </CollapsibleContent>
            </Collapsible>
          </div>

          <Campo rotulo="Começo da cena">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Começo da cena">
              {numero > 1 ? (
                <ChoiceChip
                  selected={doFimDaAnterior}
                  disabled={Boolean(modelo && !modelo.aceita_imagem)}
                  onClick={() => muda({ inicio: "anterior" })}
                  data-testid="linha-inicio-anterior"
                >
                  Do fim da cena {numero - 1}
                </ChoiceChip>
              ) : null}
              <ChoiceChip
                selected={pedido.inicio === "texto"}
                disabled={Boolean(modelo && !modelo.aceita_so_texto)}
                onClick={() => muda({ inicio: "texto" })}
                data-testid="linha-inicio-texto"
              >
                Só do texto
              </ChoiceChip>
              <ChoiceChip
                selected={comImagem}
                icon={<ImagePlus aria-hidden="true" />}
                disabled={Boolean(modelo && !modelo.aceita_imagem)}
                onClick={() => {
                  muda({ inicio: "imagem" });
                  if (!pedido.inicio_path) escolherArquivo();
                }}
                data-testid="linha-inicio-imagem"
              >
                De imagem
              </ChoiceChip>
            </div>
            <input
              ref={arquivo}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                aoEscolherArquivo(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            {comImagem ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={enviarImagem.isPending}
                  onClick={escolherArquivo}
                  data-testid="linha-escolher-imagem"
                >
                  {enviarImagem.isPending ? <Spinner /> : <ImagePlus aria-hidden="true" />}
                  {enviarImagem.isPending
                    ? "Enviando…"
                    : pedido.inicio_path
                      ? "Trocar a imagem"
                      : "Escolher imagem"}
                </Button>
                <span className="text-[13px] text-[var(--via-text-muted)]">
                  Imagem {tela.palavra}, em {formato}.
                </span>
              </div>
            ) : null}
            {dicaProduto ? (
              <p className="text-sm text-[var(--via-text-muted)]" data-testid="linha-dica-produto">
                {dicaProduto}
              </p>
            ) : null}
            {modelo && !modelo.aceita_imagem ? (
              <Dica icone={<Lock aria-hidden="true" />}>
                O {modelo.nome} não começa de um quadro.{" "}
                {modelo.referencias
                  ? "As fotos abaixo guiam a cena."
                  : numero > 1
                    ? "Para continuar a cena anterior ou começar de uma imagem, troque o modelo."
                    : "Para começar de uma imagem, troque o modelo."}
              </Dica>
            ) : null}
            {modelo && !modelo.aceita_so_texto ? (
              <Dica icone={<Lock aria-hidden="true" />}>
                O {modelo.nome} sempre começa de uma imagem:{" "}
                {numero > 1 ? "escolha a imagem ou continue a cena anterior." : "escolha a imagem."}
              </Dica>
            ) : null}
          </Campo>

          {modelo?.referencias ? (
            <FotosDaCena
              aceita={modelo.referencias}
              fotos={pedido.referencias ?? []}
              nomeDoModelo={modelo.nome}
              desabilitado={enviando}
              onEnviando={setEnviandoFotos}
              onChange={(atualizar) =>
                setPedido((p) => {
                  const fotos = atualizar(p.referencias ?? []);
                  // foto de pessoa é gente em cena (a boca fechada sob a narração vale para ela)
                  return {
                    ...p,
                    referencias: fotos,
                    ...(fotos.some((f) => f.papel === "pessoa") ? { pessoas: true } : {}),
                  };
                })
              }
            />
          ) : null}

          <Campo rotulo="Aparece gente nesta cena?">
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Aparece gente nesta cena?"
            >
              <ChoiceChip selected={pedido.pessoas} onClick={() => muda({ pessoas: true })}>
                Sim
              </ChoiceChip>
              <ChoiceChip
                selected={!pedido.pessoas}
                onClick={() => muda({ pessoas: false })}
                data-testid="linha-sem-gente"
              >
                Não, só produto ou cenário
              </ChoiceChip>
            </div>
            {genteNoTexto ? (
              // o texto cita uma pessoa e o seletor diz que não há gente: só pergunta, não trava
              <div
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
                role="status"
                data-testid="linha-gente-no-texto"
              >
                <p className="text-sm text-[var(--via-text-muted)]">
                  O texto fala de «{genteNoTexto}». Aparece gente nesta cena?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => muda({ pessoas: true })}
                  >
                    Sim, aparece
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setGenteDispensada(true)}
                  >
                    Não aparece
                  </Button>
                </div>
              </div>
            ) : null}
          </Campo>
        </Passo>

        <Passo n={3} titulo="Narração" id={narracaoId} testId="linha-narracao">
          <RadioGroup
            value={narracao ? "com" : "sem"}
            onValueChange={(valor) => escolherNarracao(valor === "com")}
            aria-labelledby={narracaoId}
            className="gap-2 sm:grid-cols-2"
            // enquanto o "Escrever" da fala roda, a escolha espera: a fala escrita não cai
            // numa cena "Sem narração"
            disabled={enviando || falaOcupada}
          >
            <OpcaoDeNarracao
              id={`${narracaoId}-com`}
              valor="com"
              titulo="Com narração"
              linha="Uma voz fala por cima da cena."
              marcada={narracao}
            />
            <OpcaoDeNarracao
              id={`${narracaoId}-sem`}
              valor="sem"
              titulo="Sem narração"
              linha="Só imagem, sem voz e sem o som do modelo."
              marcada={!narracao}
            />
          </RadioGroup>
          {narracao && semConexao ? (
            <NarracaoSemConexao
              conta={semConexao}
              isAdmin={isAdmin}
              onUsarSem={() => escolherNarracao(false)}
            />
          ) : null}
          {narracao ? (
            <div className="space-y-1.5">
              <Label htmlFor="linha-fala">O que a narração diz</Label>
              {/* "Escrever a fala" (Lote 2): a narração em off desta cena (receita
                  "narracao_da_cena", IA de Texto de Ajustes), com o texto da cena e a duração
                  dela, para a fala caber com folga; com a fala vazia, escreve a partir da cena */}
              <PromptField
                id="linha-fala"
                rows={2}
                kind="script"
                max={FALA_MAX}
                placeholder="O que a voz diz nesta cena. Ou deixe vazio e clique em Escrever a fala: ela sai do que a cena mostra."
                value={pedido.fala}
                onChange={(texto) => muda({ fala: texto })}
                onBusyChange={setFalaOcupada}
                claude={{
                  tipo: "narracao_da_cena",
                  alvo: "fala-da-cena",
                  rotulo: { acao: "Escrever a fala", andando: "Escrevendo a fala…" },
                  toastAoEscrever: "Fala escrita. Confira e gere.",
                  vazioVale: Boolean(pedido.pedido.trim()),
                  // o cartão de IA já está no campo da cena
                  semCartao: true,
                  contexto: {
                    ferramenta: "scenes",
                    max: FALA_MAX,
                    segundos: pedido.seg,
                    formato,
                    ...(modelo ? { modelo: modelo.id } : {}),
                    ...(pedido.pedido.trim()
                      ? { cena: pedido.pedido.trim().slice(0, CENA_NO_CONTEXTO_MAX) }
                      : {}),
                  },
                }}
                data-testid="linha-fala"
              />
              <Dica icone={<Mic aria-hidden="true" />}>
                {/* a mesma fala já narrada: a frase usa a medida, como a trava */}
                {falaS != null
                  ? dicaDaFalaMedida(falaS, pedido.seg)
                  : dicaDaFala(pedido.fala, pedido.seg, modelo?.duracoes)}
                {pedido.fala.trim() ? ` ${vozNome}, a mesma em todas as cenas.` : ""}
              </Dica>
            </div>
          ) : (
            <Dica icone={<VolumeX aria-hidden="true" />}>
              <span data-testid="linha-sem-narracao">{SEM_NARRACAO}</span>
            </Dica>
          )}
        </Passo>

        <Passo n={4} titulo="Duração da cena" htmlFor="linha-seg-campo">
          {modelo ? (
            <SegundosDaCena
              modelo={modelo}
              seg={pedido.seg}
              aviso={avisoDaDuracao}
              onMudar={(seg, aviso) => {
                muda({ seg });
                setAjuste(aviso ? { texto: aviso, seg } : null);
              }}
            />
          ) : (
            <Skeleton className="h-9 w-40" />
          )}
        </Passo>

        <Passo n={5} titulo="Modelo desta cena">
          {query.isLoading ? (
            <Skeleton className="h-[68px] w-full rounded-[14px]" aria-busy="true" />
          ) : query.isError ? (
            <div className="flex flex-wrap items-center gap-3" role="alert">
              <p className="text-sm text-[var(--via-text-body)]">
                Não deu para carregar os modelos.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
              >
                <RotateCcw aria-hidden="true" />
                Tentar de novo
              </Button>
            </div>
          ) : modelo ? (
            <div className="space-y-1.5">
              <CartaoDoModelo
                modelo={modelo}
                // "Escolhido por você" só com escolha de verdade; sem ela, o recomendado (ou nada)
                selo={manual ? "escolhido" : recId === modelo.id ? "recomendado" : null}
                motivo={recId === modelo.id ? (rec?.motivo ?? null) : null}
                seg={pedido.seg}
                total={modelos.length}
                onTrocar={() => setJanela(true)}
              />
              {rec && rec.modelo.id !== modelo.id ? (
                <Dica icone={<Lightbulb aria-hidden="true" />}>
                  Para esta cena o recomendado é o {rec.modelo.nome}.{" "}
                  <button
                    type="button"
                    className="cursor-pointer font-medium text-[var(--via-text-primary)] underline underline-offset-2"
                    onClick={() => {
                      trocouDe(rec.modelo.id);
                      setManual(false);
                    }}
                    data-testid="linha-usar-recomendado"
                  >
                    Usar o recomendado
                  </button>
                </Dica>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-[var(--via-text-muted)]">
              Nenhum modelo de cena está disponível agora.
            </p>
          )}
        </Passo>

        {longo ? (
          <TravaDoPedido
            trava={longo}
            encurtando={encurtando === "trava" && promptOcupado}
            ocupado={promptOcupado}
            onEncurtar={() => encurtar(false)}
            onUsar={(m) => {
              // "Voltar para…" não oferece voltar de novo; a troca guarda o de antes
              if (m.id === longo.voltar?.modelo.id) setAnteriorId(null);
              else trocouDe(m.id);
              setPedido((p) => pedidoParaModelo(p, m));
              setManual(m.id !== recId);
            }}
          />
        ) : null}
        {trava || imagemFora ? (
          <Trava
            impedimento={trava}
            imagemFora={imagemFora ? travaDaImagemFora(formato) : null}
            modelo={modelo}
            isAdmin={isAdmin}
            troca={trocaDaFala}
            onConserto={(parcial) => muda(parcial)}
            onTrocar={(m, seg) => {
              trocouDe(m.id);
              setPedido((p) => ({ ...p, modelo_id: m.id, seg }));
              setManual(m.id !== recId);
            }}
            onTrocarModelo={() => setJanela(true)}
            onTrocarImagem={escolherArquivo}
            onEncurtarFala={() => document.getElementById("linha-fala")?.focus()}
          />
        ) : null}

        <div className="space-y-2 border-t border-[var(--via-border-soft)] pt-4">
          <GateEstimateLine
            estimate={estimativa}
            note={TEMPO_TIPICO}
            action={
              <div className="flex items-center gap-1">
                {onCancelar ? (
                  // durante a leitura da referência, sair perderia a leitura já paga
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={onCancelar}
                    disabled={enviando || lendo}
                  >
                    Cancelar
                  </Button>
                ) : null}
                <Button type="submit" disabled={!pode} data-testid="linha-gerar">
                  {enviando ? <Spinner /> : null}
                  {enviando ? "Enviando…" : rotuloDoGerarCena(modo, numero)}
                </Button>
              </div>
            }
          />
          {motivoDoGerar && !enviando ? (
            // o Gerar desabilitado sempre diz por quê (o teto de vídeos ativos já tem aviso acima)
            <p className="text-[13px] text-[var(--via-text-muted)]" role="status">
              {motivoDoGerar}
            </p>
          ) : null}
        </div>
      </form>

      {confirmando ? (
        <ConfirmDialog
          open
          onOpenChange={setConfirmando}
          {...confirmacaoDaCena({ modo, numero, usd, base })}
          onConfirm={async () => {
            await gerar();
          }}
        />
      ) : null}

      {modelo || modelos.length ? (
        <JanelaDeModelos
          open={janela}
          onOpenChange={setJanela}
          modelos={modelos}
          pedido={pedido}
          ctx={ctx}
          intencao={intencao}
          onIntencao={(i) => {
            setIntencao(i);
            // a resposta muda o recomendado: o formulário volta a segui-lo
            setManual(false);
          }}
          recomendado={rec}
          emUso={modelo?.id ?? null}
          onEscolher={(m, conserto) => {
            trocouDe(m.id);
            setPedido((p) => pedidoParaModelo({ ...p, ...conserto }, m));
            // o recomendado escolhido na janela segue sendo o recomendado
            setManual(m.id !== recId);
            setJanela(false);
          }}
        />
      ) : null}
    </Palco>
  );
}

/**
 * Um passo da cena, numerado como os da página de criação (protótipo: 1 Referência, 2 O que
 * a cena conta, 3 Narração, 4 Duração, 5 Modelo). Com `htmlFor`, o título é o rótulo do
 * campo; com `id`, um grupo (a narração) aponta para ele.
 */
function Passo({
  n,
  titulo,
  nota,
  htmlFor,
  id,
  testId,
  children,
}: {
  n: number;
  titulo: string;
  /** depois do título, em tom mais leve ("opcional, vale para o vídeo inteiro") */
  nota?: string;
  htmlFor?: string;
  id?: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3" data-testid={testId}>
      <h3
        id={id}
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base font-medium text-[var(--via-text-primary)]"
      >
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--via-border)] text-[13px] text-[var(--via-text-muted)] tabular-nums"
          aria-hidden="true"
        >
          {n}
        </span>
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-base leading-normal font-medium">
            {titulo}
          </Label>
        ) : (
          titulo
        )}
        {nota ? (
          <span className="text-sm font-normal text-[var(--via-text-muted)]">· {nota}</span>
        ) : null}
      </h3>
      {children}
    </section>
  );
}

/**
 * "Com narração" marcado e a conta que narra sem conectar: o aviso (borda fina e tinta leve,
 * sem cor de alerta) com a saída de um clique: conectar ali mesmo (admin) ou pedir a um
 * administrador, ou usar "Sem narração". O Gerar fica desligado com o motivo na linha do que
 * falta.
 */
function NarracaoSemConexao({
  conta,
  isAdmin,
  onUsarSem,
}: {
  conta: ContaDaNarracao;
  isAdmin: boolean;
  onUsarSem: () => void;
}) {
  return (
    <div
      className="space-y-2 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] px-3.5 py-3"
      role="status"
      data-testid="linha-narracao-sem-conexao"
    >
      <p className="text-sm font-medium text-[var(--via-text-primary)]">
        {avisoDaNarracaoSemConexao(conta)}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {isAdmin ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openIntegration(conta.id)}
            data-testid="linha-narracao-conectar"
          >
            <BrandIcon name={conta.id} />
            Conectar a {conta.nome}
          </Button>
        ) : (
          <span className="text-sm text-[var(--via-text-muted)]">
            Peça a um administrador para conectar a {conta.nome}.
          </span>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onUsarSem}
          data-testid="linha-narracao-usar-sem"
        >
          Usar Sem narração
        </Button>
      </div>
    </div>
  );
}

/** Uma das duas escolhas da narração: borda fina e tinta leve na marcada. */
function OpcaoDeNarracao({
  id,
  valor,
  titulo,
  linha,
  marcada,
}: {
  id: string;
  valor: "com" | "sem";
  titulo: string;
  linha: string;
  marcada: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        // o cartão inteiro mostra o foco do teclado (o foco está no rádio, dentro dele)
        "flex cursor-pointer items-start gap-3 rounded-[14px] border px-3.5 py-3 transition-colors hover:bg-[var(--via-navy-06)] has-[:focus-visible]:shadow-[var(--via-shadow-focus)]",
        marcada
          ? "border-[var(--via-navy)] bg-[var(--via-navy-04)]"
          : "border-[var(--via-border-soft)]",
      )}
      data-testid={`linha-narracao-${valor}`}
    >
      <RadioGroupItem id={id} value={valor} className="mt-0.5" />
      <span className="min-w-0 space-y-0.5">
        <span className="block text-sm font-medium text-[var(--via-text-primary)]">{titulo}</span>
        <span className="block text-sm text-[var(--via-text-muted)]">{linha}</span>
      </span>
    </label>
  );
}

function Campo({
  rotulo,
  htmlFor,
  children,
}: {
  rotulo: string;
  /** o campo que o rótulo nomeia (sem ele, o rótulo é só texto) */
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      {htmlFor ? (
        <Label htmlFor={htmlFor} className="text-[var(--via-text-primary)]">
          {rotulo}
        </Label>
      ) : (
        <p className="text-sm font-medium text-[var(--via-text-primary)]">{rotulo}</p>
      )}
      {children}
    </div>
  );
}

/**
 * Os segundos da cena, abertos dentro do limite do modelo (protótipo, passo 4): − e +
 * andam pelas durações que o modelo faz; o campo aceita o número digitado e, ao sair dele
 * (ou com Enter), ajusta ao aceito mais perto e diz o ajuste; na faixa contínua, também a
 * régua. Nas durações fixas, o cadeado e como ter outra duração.
 */
function SegundosDaCena({
  modelo,
  seg,
  aviso,
  onMudar,
}: {
  modelo: ModeloDaCena;
  seg: number;
  /** "O Kling 4.0 faz cenas de 3 a 15 s: 40 s virou 15 s." */
  aviso: string | null;
  onMudar: (seg: number, aviso: string | null) => void;
}) {
  const lista = [...new Set(modelo.duracoes)].sort((a, b) => a - b);
  const menor = lista[0] ?? seg;
  const maior = lista[lista.length - 1] ?? seg;
  const continua = ehFaixaContinua(lista);
  const soUma = lista.length <= 1;
  const fraseId = useId();
  const [texto, setTexto] = useState(String(seg));
  // a duração que chega de fora (−, +, régua, troca de modelo, conserto da trava) vai ao campo
  const [vista, setVista] = useState(seg);
  if (seg !== vista) {
    setVista(seg);
    setTexto(String(seg));
  }
  const confirmar = () => {
    const numero = Number(texto.replace(",", "."));
    // vazio, inválido ou o mesmo número: nada muda (sair do campo não apaga o aviso do ajuste)
    if (!texto.trim() || !Number.isFinite(numero) || numero <= 0 || numero === seg) {
      setTexto(String(seg));
      return;
    }
    const ajuste = ajusteDaDuracao(modelo.nome, lista, numero);
    setTexto(String(ajuste.seg));
    onMudar(ajuste.seg, ajuste.aviso);
  };
  const passo = (direcao: -1 | 1) => onMudar(passoDaDuracao(lista, seg, direcao), null);
  const frase = fraseDaDuracao(modelo.nome, lista, modelo.duracao_max_na_api);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Duração da cena">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Menos tempo"
          disabled={soUma || seg <= menor}
          onClick={() => passo(-1)}
          data-testid="linha-seg-menos"
        >
          <Minus aria-hidden="true" />
        </Button>
        <span className="inline-flex items-center gap-1.5">
          <Input
            id="linha-seg-campo"
            type="number"
            inputMode="numeric"
            min={menor}
            max={maior}
            step={1}
            value={texto}
            readOnly={soUma}
            aria-describedby={fraseId}
            onChange={(event) => setTexto(event.target.value)}
            onBlur={confirmar}
            onKeyDown={(event) => {
              // Enter confirma o número (não envia o formulário); as setas andam pela lista
              if (event.key === "Enter") {
                event.preventDefault();
                confirmar();
              } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                if (!soUma) passo(event.key === "ArrowUp" ? 1 : -1);
              }
            }}
            className="w-16 text-right font-medium tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            data-testid="linha-seg-campo"
          />
          <span className="text-sm text-[var(--via-text-muted)]" aria-hidden="true">
            s
          </span>
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label="Mais tempo"
          disabled={soUma || seg >= maior}
          onClick={() => passo(1)}
          data-testid="linha-seg-mais"
        >
          <Plus aria-hidden="true" />
        </Button>
        {continua ? (
          <input
            type="range"
            min={menor}
            max={maior}
            step={1}
            value={Math.min(maior, Math.max(menor, seg))}
            onChange={(event) => onMudar(Number(event.target.value), null)}
            aria-label={`Duração da cena, de ${menor} a ${maior} segundos`}
            aria-valuetext={`${seg} segundos`}
            className="h-9 min-w-40 flex-1 cursor-pointer accent-[var(--via-navy)]"
            data-testid="linha-seg-regua"
          />
        ) : null}
      </div>
      {continua ? (
        <p id={fraseId} className="text-sm text-[var(--via-text-muted)]">
          {frase}
        </p>
      ) : (
        <p
          id={fraseId}
          className="flex gap-1.5 text-sm text-[var(--via-text-muted)] [&>svg]:mt-0.5 [&>svg]:size-3.5 [&>svg]:shrink-0"
        >
          <Lock aria-hidden="true" />
          <span className="min-w-0">{frase}</span>
        </p>
      )}
      {/* sempre na árvore (vazio quando não há ajuste): a região viva anuncia o aviso novo */}
      <p
        className="text-sm font-medium text-[var(--via-text-primary)]"
        role="status"
        aria-live="polite"
        data-testid="linha-seg-aviso"
      >
        {aviso ?? ""}
      </p>
    </div>
  );
}

function Dica({ icone, children }: { icone: ReactNode; children: ReactNode }) {
  return (
    <p className="flex gap-1.5 text-sm text-[var(--via-text-muted)] [&>svg]:mt-0.5 [&>svg]:size-3.5 [&>svg]:shrink-0">
      {icone}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * O pedido maior que o limite do modelo: o motivo e as saídas. "Encurtar a cena" aciona o
 * botão do campo (com o limite como máximo); trocar leva a um modelo
 * que serve à cena e cabe o texto; voltar desfaz a troca que a pessoa acabou de fazer.
 */
function TravaDoPedido({
  trava,
  encurtando,
  ocupado,
  onEncurtar,
  onUsar,
}: {
  trava: TravaDoPedidoLongo;
  /** o botão do campo está encurtando o texto ("Encurtar a cena") */
  encurtando: boolean;
  /** o campo está ocupado (gravando, transcrevendo ou melhorando) */
  ocupado: boolean;
  onEncurtar: () => void;
  onUsar: (modelo: ModeloDaCena) => void;
}) {
  return (
    <div
      className="flex gap-2.5 rounded-[14px] border border-[var(--via-navy-30)] bg-white px-3.5 py-3"
      aria-live="polite"
      data-testid="linha-trava-pedido"
    >
      <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]" />
      <div className="min-w-0 space-y-2">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">{trava.motivo}</p>
        <div className="flex flex-wrap gap-1.5">
          {/* acima do que o Melhorar aceita, ele recusaria: sem o botão */}
          {trava.podeEncurtar ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={ocupado}
              aria-busy={encurtando || undefined}
              onClick={onEncurtar}
              data-testid="linha-encurtar"
            >
              {encurtando ? <Spinner /> : <Wand2 aria-hidden="true" />}
              {encurtando ? "Encurtando a cena…" : "Encurtar a cena"}
            </Button>
          ) : null}
          {trava.voltar ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={ocupado}
              onClick={() => onUsar(trava.voltar!.modelo)}
              data-testid="linha-voltar-modelo"
            >
              {trava.voltar.rotulo}
            </Button>
          ) : null}
          {trava.troca ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={ocupado}
              onClick={() => onUsar(trava.troca!.modelo)}
              data-testid="linha-trocar-modelo"
            >
              {trava.troca.rotulo}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** O que impede gerar, com o conserto de um clique. */
function Trava({
  impedimento: imp,
  imagemFora,
  modelo,
  isAdmin,
  troca,
  onConserto,
  onTrocar,
  onTrocarModelo,
  onTrocarImagem,
  onEncurtarFala,
}: {
  impedimento: Impedimento | null;
  imagemFora: string | null;
  modelo: ModeloDaCena | null;
  isAdmin: boolean;
  /** outro modelo que faz a cena com a fala inteira (trava da fala) */
  troca: { modelo: ModeloDaCena; seg: number; rotulo: string } | null;
  onConserto: (muda: Partial<PedidoDeCena>) => void;
  onTrocar: (modelo: ModeloDaCena, seg: number) => void;
  onTrocarModelo: () => void;
  onTrocarImagem: () => void;
  onEncurtarFala: () => void;
}) {
  const doModelo = imp ? DO_MODELO.has(imp.codigo) : false;
  const comNome = doModelo || imp?.codigo === INDISPONIVEL;
  const texto = imp
    ? comNome && modelo
      ? `${modelo.nome}: ${imp.motivo}`
      : imp.motivo
    : (imagemFora ?? "");
  // a imagem fora dos dois formatos só aparece depois das travas do `impedimento`
  const foraSozinha = imagemFora !== null && !imp;
  const daImagem = foraSozinha || imp?.codigo === "imagem_no_formato_errado";
  const daFala =
    imp?.codigo === "fala_maior_que_o_modelo" || imp?.codigo === "fala_maior_que_a_cena";
  return (
    <div
      className="flex gap-2.5 rounded-[14px] border border-[var(--via-navy-30)] bg-white px-3.5 py-3"
      aria-live="polite"
      data-testid="linha-trava"
    >
      <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]" />
      <div className="min-w-0 space-y-2">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">{texto}</p>
        <div className="flex flex-wrap gap-1.5">
          {imp?.conserto ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onConserto(imp.conserto!.muda)}
              data-testid="linha-trava-conserto"
            >
              {imp.conserto.rotulo}
            </Button>
          ) : null}
          {foraSozinha ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onConserto({ inicio: "texto" })}
            >
              Usar só do texto
            </Button>
          ) : null}
          {daImagem ? (
            <Button type="button" variant="outline" size="sm" onClick={onTrocarImagem}>
              Trocar a imagem
            </Button>
          ) : null}
          {imp?.codigo === "sem_conexao" && modelo ? (
            isAdmin ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openIntegration(modelo.provedor)}
              >
                <BrandIcon name={modelo.provedor} />
                Conectar o {BRAND_LABEL[modelo.provedor]}
              </Button>
            ) : (
              <span className="self-center text-[13px] text-[var(--via-text-muted)]">
                Peça a um administrador para conectar.
              </span>
            )
          ) : null}
          {daFala && troca ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onTrocar(troca.modelo, troca.seg)}
              data-testid="linha-trava-troca"
            >
              {troca.rotulo}
            </Button>
          ) : null}
          {doModelo && !(daFala && troca) ? (
            <Button type="button" variant="outline" size="sm" onClick={onTrocarModelo}>
              Ver outros modelos
            </Button>
          ) : null}
          {daFala ? (
            <Button type="button" variant="outline" size="sm" onClick={onEncurtarFala}>
              Encurtar a fala
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
