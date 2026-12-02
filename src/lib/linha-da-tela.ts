// ---------------------------------------------------------------------------
// A tela do vídeo em linha do tempo (lote 1, Parte C): o que o palco, o
// formulário da cena e o trilho decidem a partir de `artifacts.linha` e da lista
// de modelos. Lógica pura, com teste (linha-da-tela.test.ts). As regras da cena
// (travas, durações, custo, passo seguinte) são as de lib/linha-do-tempo.ts,
// a mesma cópia que o servidor usa: aqui só o que é de tela.
//
// O formato do vídeo chega sempre de fora (`Formato`). As classes de proporção
// e as larguras ficam numa tabela só (TELA_DO_FORMATO): nenhum componente
// escreve a proporção à mão.
// ---------------------------------------------------------------------------

import { editedIsCurrent } from "@/components/video/publish-version";
import { caracteres, numeroPtBr } from "@/lib/contador-de-caracteres";
import { MELHORAR_MAX } from "@/lib/prompt-assist";
import { FICHA_GENERICA, fichaDe } from "@/lib/fichas-de-video";
import { haQuanto, videosParados } from "@/lib/rotinas";
import { ultimoSinalDoMotor, type VideoEmProducao } from "@/lib/video-elapsed";
import { formatCusto } from "@/lib/custo-em-real";
import { normalizarEstilo, type ReferenciaDoVideo } from "@/lib/estilo-da-referencia";
import {
  casoDaCena,
  custoDaCena,
  custoGasto,
  duracaoTotal,
  impedimento,
  passoSeguinte,
  prontas,
  segundosDaFala,
  type CenaDaLinha,
  type FaixaDaTela,
  type Formato,
  type Impedimento,
  type LinhaDoTempo,
  type ModeloDaCena,
  type PedidoDeCena,
} from "@/lib/linha-do-tempo";

/** O formato que a tela oferece no lote 1 (o servidor recusa o outro com frase clara). */
export const FORMATO_DO_LOTE: Formato = "9:16";

/** Resolução pedida para a cena; o servidor ajusta ao modelo. */
export const RESOLUCAO_PADRAO = "720p";

/** Duração com que o formulário abre, se o modelo fizer (senão a mais próxima). */
export const SEGUNDOS_INICIAIS = 5;

/**
 * Reserva do limite do pedido: vale quando o modelo não traz o dele
 * (`limite_do_pedido`). O limite de verdade é por modelo (limiteDoPedido).
 */
export const PEDIDO_MAX = 2000;
export const FALA_MAX = 600;

/** Tempo medido em 16/11 (plano, seção 6): de 1 min 40 s a 14 min por cena com acabamento. */
export const TEMPO_TIPICO = "Costuma levar de 6 a 14 minutos.";

export interface TelaDoFormato {
  /** "Vertical 9:16" */
  nome: string;
  /** "vertical", para frases */
  palavra: string;
  /** "verticais", para frases no plural */
  plural: string;
  /** classe de proporção (Tailwind) */
  aspecto: string;
  /** largura da prévia no palco */
  moldura: string;
  /** largura da prévia no formulário da cena (protótipo, estado horizontal-vazio) */
  molduraNoFormulario: string;
  /** largura do cartão no trilho */
  cartao: string;
  /** prévia em cima e campos embaixo (o horizontal não cabe ao lado) */
  empilhado: boolean;
}

export const TELA_DO_FORMATO: Record<Formato, TelaDoFormato> = {
  "9:16": {
    nome: "Vertical 9:16",
    palavra: "vertical",
    plural: "verticais",
    aspecto: "aspect-[9/16]",
    moldura: "w-[222px]",
    molduraNoFormulario: "w-[222px]",
    cartao: "w-[156px]",
    empilhado: false,
  },
  "16:9": {
    nome: "Horizontal 16:9",
    palavra: "horizontal",
    plural: "horizontais",
    aspecto: "aspect-[16/9]",
    moldura: "w-[560px]",
    molduraNoFormulario: "w-[440px]",
    cartao: "w-[204px]",
    empilhado: true,
  },
};

const ehFormato = (v: unknown): v is Formato =>
  typeof v === "string" && Object.hasOwn(TELA_DO_FORMATO, v);

type ComConfig = { config?: unknown } | null | undefined;
type ComArtifacts = { artifacts?: unknown } | null | undefined;

const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** O vídeo é de linha do tempo (abre na página própria, não no painel lateral). */
export function ehVideoDeLinha(job: ComConfig): boolean {
  return objeto(job?.config).mode === "linha";
}

/** A linha do tempo gravada no vídeo; null quando não há (ou veio torta). */
export function linhaDoVideo(job: ComArtifacts): LinhaDoTempo | null {
  const linha = objeto(objeto(job?.artifacts).linha);
  if (!Array.isArray(linha.ordem) || !linha.cenas || typeof linha.cenas !== "object") return null;
  return linha as unknown as LinhaDoTempo;
}

/** O formato do vídeo; sem formato gravado, o do lote. */
export function formatoDoVideo(job: ComConfig): Formato {
  const formato = objeto(job?.config).formato;
  return ehFormato(formato) ? formato : FORMATO_DO_LOTE;
}

/**
 * A legenda do vídeo. O servidor grava as chaves que `captionsFor` lê
 * (`captions`, `captions_style`, `captions_position`); `legenda` fica de reserva.
 */
export function legendaDoVideo(job: ComConfig): {
  ligada: boolean;
  estilo: string | null;
  posicao: string | null;
} {
  const c = objeto(job?.config);
  const l = objeto(c.legenda);
  const ligada =
    typeof c.captions === "boolean" ? c.captions : typeof l.ligada === "boolean" ? l.ligada : true;
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    ligada,
    estilo: texto(c.captions_style) ?? texto(l.estilo),
    posicao: texto(c.captions_position) ?? texto(l.posicao),
  };
}

/** A voz salva escolhida para o vídeo (id em brand_voices); null = a voz da marca. */
export function vozDoVideo(job: ComConfig): string | null {
  const c = objeto(job?.config);
  const voz = objeto(c.voz);
  const id = voz.brand_voice_id ?? c.brand_voice_id;
  return typeof id === "string" && id ? id : null;
}

const PLATAFORMAS_DA_REFERENCIA: readonly ReferenciaDoVideo["plataforma"][] = [
  "instagram",
  "tiktok",
  "youtube",
  "arquivo",
  "link",
];

/**
 * A referência de estilo guardada no vídeo (`config.referencia`, gravada pelo
 * `linha_referencia` ou pelo `linha_criar`). O banco não é de confiança: o estilo
 * passa de novo pela lista fechada e o resto é montado só com os campos do
 * contrato. null = sem referência, ou ela não tem plano que dê para usar.
 */
export function referenciaDoVideo(job: ComConfig): ReferenciaDoVideo | null {
  const r = objeto(objeto(job?.config).referencia);
  const estilo = normalizarEstilo(r.estilo).estilo;
  if (!estilo) return null;
  const plataforma = PLATAFORMAS_DA_REFERENCIA.find((p) => p === r.plataforma) ?? "link";
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  const l = objeto(r.leitura);
  return {
    url: texto(r.url),
    plataforma,
    autor: texto(r.autor),
    estilo,
    leitura: {
      por: texto(l.por),
      usd: typeof l.usd === "number" && Number.isFinite(l.usd) ? l.usd : 0,
      modelo: texto(l.modelo) ?? "",
      lido_em: texto(l.lido_em) ?? "",
    },
  };
}

/**
 * O nome do modelo para a tela: o da lista do servidor; sem ela, o da ficha;
 * sem ficha, o fim do id ("dono/modelo" → "modelo").
 */
export function nomeDoModelo(id: string, modelos: readonly ModeloDaCena[] = []): string {
  const daLista = modelos.find((m) => m.id === id)?.nome;
  if (daLista) return daLista;
  const ficha = fichaDe(id);
  if (ficha !== FICHA_GENERICA) return ficha.nome;
  return id.split("/").pop() || id;
}

// ── palco ───────────────────────────────────────────────────────────────────

const ATIVAS: ReadonlySet<string> = new Set(["fila", "narrando", "gerando", "finalizando"]);
const VIDEO_PARADO: ReadonlySet<string> = new Set(["done", "failed", "canceled"]);

/**
 * A cena que o palco mostra: a escolhida no trilho, senão a que está andando,
 * senão a última da ordem. null = linha sem cenas (o palco mostra o formulário).
 */
export function cenaDoPalco(
  linha: LinhaDoTempo | null,
  escolhida?: string | null,
): CenaDaLinha | null {
  if (!linha) return null;
  const cenas = linha.ordem.map((id) => linha.cenas[id]).filter((c): c is CenaDaLinha => !!c);
  if (escolhida) {
    const achada = cenas.find((c) => c.id === escolhida);
    if (achada) return achada;
  }
  return cenas.find((c) => ATIVAS.has(c.estado)) ?? cenas[cenas.length - 1] ?? null;
}

export type EstadoDoPalco = "formulario" | "gerando" | "falhou" | "pronta";

/**
 * O que o palco mostra para a cena. Cena que ainda anda num vídeo já parado
 * (o motor caiu no meio) é mostrada como falha, com o motivo do vídeo: nunca um
 * "gerando" sem fim.
 */
export function estadoDoPalco(
  cena: CenaDaLinha | null,
  statusDoVideo?: string | null,
): EstadoDoPalco {
  if (!cena || cena.estado === "sugestao") return "formulario";
  if (cena.estado === "pronta") return "pronta";
  if (cena.estado === "falhou" || cena.estado === "cancelada") return "falhou";
  if (statusDoVideo && VIDEO_PARADO.has(statusDoVideo)) return "falhou";
  return "gerando";
}

/**
 * A cena no cartão do trilho: o mesmo estado do palco (uma decisão só: cena
 * ativa num vídeo parado é falha, nunca "Gerando" para sempre) e o rótulo curto.
 */
export function situacaoNoTrilho(
  cena: CenaDaLinha,
  statusDoVideo?: string | null,
): { estado: EstadoDoPalco; rotulo: string } {
  const estado = estadoDoPalco(cena, statusDoVideo);
  // a cena sendo refeita mostra a versão em uso; o vídeo original sendo preparado, o preparo
  if (estado === "gerando" && estaRefazendo(cena)) {
    return { estado, rotulo: estaMudando(cena) ? "Mudando" : "Refazendo" };
  }
  if (estado === "gerando" && (preparandoOriginal(cena) || preparandoParaEdicao(cena))) {
    return { estado, rotulo: "Preparando" };
  }
  if (estado === "pronta") {
    // o vídeo original não é uma geração: o custo do preparo está no detalhe da cena
    if (cena.tipo === "original") return { estado, rotulo: "Pronto" };
    const usd = cena.custo_usd;
    return {
      estado,
      rotulo: usd != null && Number.isFinite(usd) && usd > 0 ? formatCusto(usd) : "sem estimativa",
    };
  }
  if (estado === "falhou") {
    return { estado, rotulo: cena.estado === "cancelada" ? "Cancelada" : "Não saiu" };
  }
  return { estado, rotulo: saiuDaFila(cena) ? "Gerando" : "Na fila" };
}

/** O efeito de cancelar, com o teto da cena quando há preço. */
export function fraseDoCancelar(custoUsd: number | null | undefined): string {
  const custo =
    custoUsd != null && Number.isFinite(custoUsd) && custoUsd > 0
      ? `Esta cena pode custar até ${formatCusto(custoUsd)}; o que o provedor já cobrou pode não voltar.`
      : "O que o provedor já cobrou pode não voltar.";
  return `A geração para agora e a cena não entra no vídeo. ${custo} O seu pedido e a fala ficam guardados para refazer.`;
}

/** O motivo da falha em uma frase (a frase do servidor já vem humana). */
export function motivoDaFalha(cena: CenaDaLinha, erroDoVideo?: string | null): string {
  if (cena.estado === "cancelada") return "Você cancelou esta cena.";
  const erro = cena.erro?.trim() || erroDoVideo?.trim();
  return erro || "O modelo não devolveu a cena.";
}

export type EstadoDoPasso = "feito" | "agora" | "depois";

export interface PassoNaTela {
  chave: "narracao" | "cena" | "acabamento";
  rotulo: string;
  detalhe: string;
  estado: EstadoDoPasso;
  /** desde quando o passo de agora roda no provedor (ISO); null = não sabe */
  desde: string | null;
}

/** A cena tem fala (texto além de espaços), como o servidor confere. */
export const temFala = (cena: Pick<CenaDaLinha, "fala">) => (cena.fala ?? "").trim().length > 0;

/**
 * Os passos da cena gerando: Narração (só com fala) → Cena → Legenda (ou o
 * acabamento sem legenda). O passo de agora vem de `passoSeguinte`; juntar a
 * fala e legendar são o mesmo passo na tela (o acabamento), então a tela não
 * depende de como o motor separa os dois. `comeco` é quando a cena saiu da fila
 * (`comecoDaCena`): o primeiro passo sem marca do motor conta dali, nunca do pedido.
 */
export function passosNaTela(
  cena: CenaDaLinha,
  nomeDoModelo: string,
  vozNome: string,
  comeco: string | null,
): PassoNaTela[] {
  const fala = temFala(cena);
  const seguinte = passoSeguinte(cena);
  // "Mudar um detalhe": a narração é a da versão de antes (não roda de novo) e o passo do
  // modelo é a mudança no modelo de edição
  const correcao = correcaoDaCena(cena);
  const atual: PassoNaTela["chave"] | null =
    seguinte === "narrar"
      ? "narracao"
      : seguinte === "gerar" || seguinte === "corrigir"
        ? "cena"
        : seguinte
          ? "acabamento"
          : null;
  // a cena que veio de outro vídeo: a fala e o clipe são os de lá, só o acabamento roda
  const daConversao = preparandoParaEdicao(cena);
  const ordem: PassoNaTela["chave"][] = daConversao
    ? ["acabamento"]
    : fala && !correcao
      ? ["narracao", "cena", "acabamento"]
      : ["cena", "acabamento"];
  const indiceAtual = atual ? ordem.indexOf(atual) : ordem.length;
  const comLegenda = fala && cena.legenda;
  const custo = rotuloDoPreco(cena.custo_usd ?? null);
  const texto: Record<PassoNaTela["chave"], { rotulo: string; detalhe: string }> = {
    narracao: { rotulo: "Narração", detalhe: `"${cena.fala.trim()}" · ${vozNome}` },
    cena: correcao
      ? {
          rotulo: `Mudança no ${correcao.nome ?? nomeDoModelo}`,
          detalhe: `${cena.seg} s · ${custo}`,
        }
      : { rotulo: `Cena no ${nomeDoModelo}`, detalhe: `${cena.seg} s · ${custo}` },
    acabamento: daConversao
      ? comLegenda
        ? { rotulo: "Legenda", detalhe: "Legenda e tamanho do vídeo" }
        : { rotulo: "Acabamento", detalhe: "Tamanho do vídeo" }
      : comLegenda
        ? { rotulo: "Legenda", detalhe: "Fala no clipe, legenda e volume" }
        : {
            rotulo: "Acabamento",
            detalhe: fala ? "Fala no clipe e volume, sem legenda" : "Volume da cena",
          },
  };
  return ordem.map((chave, i) => {
    const estado: EstadoDoPasso =
      i < indiceAtual ? "feito" : i === indiceAtual ? "agora" : "depois";
    const desde =
      estado === "agora" && cena.pendente?.desde
        ? cena.pendente.desde
        : estado === "agora" && chave === ordem[0]
          ? comeco
          : null;
    return { chave, ...texto[chave], estado, desde };
  });
}

/** "3 min", "1 h 5 min", "menos de 1 min"; null sem data. */
export function tempoDesde(iso: string | null | undefined, agoraMs: number): string | null {
  const desde = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(desde)) return null;
  const min = Math.floor(Math.max(0, agoraMs - desde) / 60_000);
  if (min < 1) return "menos de 1 min";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

/** Custo para a tela, em real pela cotação: "até R$ 4,27" ou "sem estimativa" (nunca some, nunca zero). */
export function rotuloDoPreco(usd: number | null | undefined): string {
  return usd == null || !Number.isFinite(usd) || usd <= 0
    ? "sem estimativa"
    : `até ${formatCusto(usd)}`;
}

/** "0:05", "1:12". */
export function relogio(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Onde a cena fica no vídeo (segundos), pela ordem das cenas que estão no vídeo
 * (as prontas e a versão em uso das que estão sendo refeitas); null fora dele.
 */
export function trechoNoVideo(
  linha: LinhaDoTempo,
  cenaId: string,
): { de: number; ate: number } | null {
  let t = 0;
  for (const cena of cenasNoVideo(linha)) {
    if (cena.id === cenaId) return { de: t, ate: t + cena.seg };
    t += cena.seg;
  }
  return null;
}

/**
 * As chaves em dólar que o motor soma em `director_jobs.costs` a cada execução paga
 * (a cena, o quadro, a fala no clipe, a legenda, a junção): as mesmas que o centro de
 * custos lê (`_shared/video-costs.ts`).
 */
const CUSTOS_DO_MOTOR = ["replicate_usd_est", "heygen_usd_est"] as const;

/**
 * O que o vídeo já gastou ("R$ X até aqui"): o total que o motor grava em `job.costs`
 * (inclui as etapas de fala, legenda e junção, que a cena não guarda); sem ele, a soma
 * das cenas (`custoGasto`). 0 = nada a mostrar.
 */
export function gastoDoVideo(linha: LinhaDoTempo | null, costs?: unknown): number {
  const c = objeto(costs);
  let total = 0;
  let achou = false;
  for (const chave of CUSTOS_DO_MOTOR) {
    const v = c[chave];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      total += v;
      achou = true;
    }
  }
  if (achou) return Math.round(total * 10000) / 10000;
  return linha ? custoGasto(linha) : 0;
}

/**
 * O resumo do vídeo no topo; null sem cena no vídeo (sem número zerado na tela). Com
 * cena andando, diz quantas das cenas pedidas já estão prontas ("Cenas prontas: 1 de 5").
 * `costs`: o `job.costs` do vídeo (gastoDoVideo).
 */
export function resumoDoVideo(
  linha: LinhaDoTempo | null,
  costs?: unknown,
  statusDoVideo?: string | null,
): string | null {
  if (!linha) return null;
  const noVideo = cenasNoVideo(linha);
  const n = noVideo.length;
  if (!n) return null;
  // o que já foi gasto: as prontas e também o refeito, o que falhou, o que saiu do vídeo e
  // as etapas de acabamento (o total do motor)
  const gasto = gastoDoVideo(linha, costs);
  const segundos = noVideo.reduce((t, c) => t + c.seg, 0);
  // as que andam e ainda não estão no vídeo (a refeita já está, pela versão em uso)
  const parado = Boolean(statusDoVideo && VIDEO_PARADO.has(statusDoVideo));
  const aCaminho = parado
    ? 0
    : filaDeGeracao(linha).filter((c) => !noVideo.some((v) => v.id === c.id)).length;
  const cenas = aCaminho
    ? `Cenas prontas: ${n} de ${n + aCaminho}`
    : `${n} ${n === 1 ? "cena" : "cenas"}`;
  return `${cenas} · ${relogio(segundos)}` + (gasto > 0 ? ` · ${formatCusto(gasto)} até aqui` : "");
}

/**
 * O próximo passo sob a cena pronta, com o rótulo da única ação navy (null = sem botão).
 * Com cena sendo feita (`andamento`), o vídeo ainda não está pronto para usar: a próxima
 * é escrever a cena seguinte enquanto isso, nunca "use o vídeo como está".
 */
export function proximoDaPronta(
  andamento: string | null,
  proxima: number | null,
  travaDoMais: string | null,
): { frase: string; botao: string | null } {
  if (proxima != null) {
    return andamento
      ? { frase: `escreva a cena ${proxima} enquanto isso.`, botao: `Escrever a cena ${proxima}` }
      : {
          frase: `adicione a cena ${proxima} ou use o vídeo como está.`,
          botao: `Adicionar cena ${proxima}`,
        };
  }
  const trava = travaDoMais ? `${travaDoMais} ` : "";
  return {
    frase: andamento
      ? `${trava}Quando as cenas ficarem prontas, baixe o vídeo no topo da página.`
      : `${trava}Baixe o vídeo no topo da página para usar.`,
    botao: null,
  };
}

// ── formulário da cena ──────────────────────────────────────────────────────

/**
 * A duração que vale ao trocar de modelo: a escolhida, se o modelo faz e a fala
 * cabe; senão a mais próxima dela entre as que cabem a fala (empate: a maior);
 * sem nenhuma que caiba, a maior do modelo.
 */
export function duracaoQueCabe(duracoes: readonly number[], seg: number, falaS: number): number {
  const lista = [...duracoes].sort((a, b) => a - b);
  if (!lista.length) return seg;
  if (lista.includes(seg) && seg >= falaS) return seg;
  const cabem = lista.filter((d) => d >= falaS);
  if (!cabem.length) return lista[lista.length - 1];
  return cabem.reduce((melhor, d) =>
    Math.abs(d - seg) < Math.abs(melhor - seg) ||
    (Math.abs(d - seg) === Math.abs(melhor - seg) && d > melhor)
      ? d
      : melhor,
  );
}

/**
 * O pedido com o modelo trocado e a duração acertada para ele. As fotos que guiam a cena ficam
 * só as que o modelo novo recebe (papel e quantidade): o modelo sem fotos fica sem elas, em vez
 * de uma trava que aponta para fotos que a tela nem mostra.
 */
export function pedidoParaModelo(pedido: PedidoDeCena, modelo: ModeloDaCena): PedidoDeCena {
  const { referencias: fotos, ...resto } = pedido;
  const aceita = modelo.referencias;
  const ficam = aceita
    ? (fotos ?? []).filter((r) => aceita.papeis.includes(r.papel)).slice(0, aceita.max)
    : [];
  return {
    ...resto,
    modelo_id: modelo.id,
    seg: duracaoQueCabe(modelo.duracoes, pedido.seg, segundosDaFala(pedido.fala)),
    ...(ficam.length ? { referencias: ficam } : {}),
  };
}

/** Pedido em branco da primeira cena. */
export function pedidoEmBranco(base: { legenda: boolean; resolucao: string }): PedidoDeCena {
  return {
    modelo_id: "",
    pedido: "",
    seg: SEGUNDOS_INICIAIS,
    resolucao: base.resolucao,
    inicio: "texto",
    inicio_path: null,
    imagem_formato: null,
    fala: "",
    legenda: base.legenda,
    pessoas: true,
  };
}

/**
 * O pedido guardado de uma cena (para refazer): o mesmo texto, fala, modelo,
 * duração e começo. A imagem de começo já passou pela trava do formato quando
 * a cena foi pedida: volta como do formato do vídeo.
 */
export function pedidoDaCena(cena: CenaDaLinha, formato: Formato): PedidoDeCena {
  return {
    modelo_id: cena.modelo.id,
    pedido: cena.pedido ?? "",
    seg: cena.seg,
    resolucao: cena.resolucao || RESOLUCAO_PADRAO,
    inicio: cena.inicio,
    inicio_path: cena.inicio_path ?? null,
    imagem_formato: cena.inicio === "imagem" && cena.inicio_path ? formato : null,
    fala: cena.fala ?? "",
    legenda: cena.legenda,
    pessoas: cena.pessoas,
    // refazer herda as fotos que guiaram a cena
    ...(cena.referencias?.length ? { referencias: cena.referencias.map((r) => ({ ...r })) } : {}),
    // refazer herda o plano do estilo da referência que a cena usou
    ...(typeof cena.plano_da_referencia === "number"
      ? { plano_da_referencia: cena.plano_da_referencia }
      : {}),
  };
}

export interface ContextoDaCena {
  formato: Formato;
  numero: number;
}

/**
 * A trava do modelo para esta cena, sem olhar o texto do pedido (o modelo serve
 * ou não serve antes de a pessoa escrever). null = serve. As fotos contam como
 * ficariam ao escolher o modelo (`pedidoParaModelo`), e a foto que ainda falta
 * (`sem_fotos`) não tira o modelo da lista: as fotos se escolhem depois dele.
 */
export function impedimentoDoModelo(
  pedido: PedidoDeCena,
  modelo: ModeloDaCena,
  ctx: ContextoDaCena,
): Impedimento | null {
  const aceita = modelo.referencias;
  const fotos = aceita
    ? (pedido.referencias ?? []).filter((r) => aceita.papeis.includes(r.papel)).slice(0, aceita.max)
    : [];
  const trava = impedimento(
    { ...pedido, pedido: "cena da linha do tempo", referencias: fotos },
    modelo,
    ctx,
  );
  return trava?.codigo === "sem_fotos" ? null : trava;
}

/**
 * O modelo marcado de início: o primário do catálogo, se servir à cena; senão o
 * primeiro que serve, na ordem da lista; sem nenhum, o primário (a trava diz por quê).
 */
export function modeloInicial(
  modelos: readonly ModeloDaCena[],
  primarioId: string | null | undefined,
  pedido: PedidoDeCena,
  ctx: ContextoDaCena,
): ModeloDaCena | null {
  if (!modelos.length) return null;
  const primario = modelos.find((m) => m.id === primarioId) ?? null;
  const ordem = primario ? [primario, ...modelos.filter((m) => m !== primario)] : [...modelos];
  const serve = ordem.find(
    (m) => !impedimentoDoModelo(pedidoParaModelo(pedido, m), m, ctx) && !faltamFotos(pedido, m),
  );
  return serve ?? primario ?? modelos[0];
}

/**
 * A janela de modelos: os que servem a esta cena como ela está, e os que não
 * servem agora, cada um com o motivo e o conserto. O primário vem primeiro.
 */
export function separarModelos(
  modelos: readonly ModeloDaCena[],
  pedido: PedidoDeCena,
  ctx: ContextoDaCena,
  primarioId?: string | null,
): { servem: ModeloDaCena[]; naoServem: { modelo: ModeloDaCena; motivo: Impedimento }[] } {
  const ordem = [...modelos].sort(
    (a, b) => Number(b.id === primarioId) - Number(a.id === primarioId),
  );
  const servem: ModeloDaCena[] = [];
  const naoServem: { modelo: ModeloDaCena; motivo: Impedimento }[] = [];
  for (const modelo of ordem) {
    const motivo = impedimentoDoModelo({ ...pedido, modelo_id: modelo.id }, modelo, ctx);
    if (motivo) naoServem.push({ modelo, motivo });
    else servem.push(modelo);
  }
  return { servem, naoServem };
}

// ── o tamanho do pedido (limite por modelo) ──────────────────────────────────

/**
 * Quantos caracteres o modelo aceita no pedido desta cena: `limite_do_pedido.texto`
 * quando a cena começa só do texto, `.imagem` quando começa de um quadro (do fim da
 * anterior ou de uma imagem). Sem o campo (ou sem modelo), vale a reserva PEDIDO_MAX.
 */
export function limiteDoPedido(
  modelo: ModeloDaCena | null | undefined,
  inicio: PedidoDeCena["inicio"],
): number {
  const limite = objeto(objeto(modelo).limite_do_pedido);
  const v = inicio === "texto" ? limite.texto : limite.imagem;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : PEDIDO_MAX;
}

/**
 * O pedido maior que o modelo aceita, como motivo de "Não servem a esta cena agora"
 * na janela de modelos. Sem conserto de um clique: encurtar é com a pessoa.
 */
export function travaDoTamanho(pedido: PedidoDeCena, modelo: ModeloDaCena): Impedimento | null {
  const n = caracteres(pedido.pedido);
  const limite = limiteDoPedido(modelo, pedido.inicio);
  if (n <= limite) return null;
  return {
    codigo: "pedido_longo",
    motivo: `O seu pedido tem ${numeroPtBr(n)} caracteres; este modelo aceita até ${numeroPtBr(limite)}. Encurte o pedido para usar.`,
  };
}

export interface TravaDoPedidoLongo {
  /** "O pedido tem 2.310 caracteres e o Kling 4.0 aceita até 2.168 nesta cena." */
  motivo: string;
  limite: number;
  /** o "Melhorar prompt" aceita o texto (até MELHORAR_MAX); acima disso, a trava não oferece encurtar */
  podeEncurtar: boolean;
  /** o modelo que serve à cena e cabe o texto, o de maior limite */
  troca: { modelo: ModeloDaCena; rotulo: string } | null;
  /** a pessoa acabou de trocar de modelo e o de antes cabe o texto */
  voltar: { modelo: ModeloDaCena; rotulo: string } | null;
}

/**
 * O pedido passou do limite do modelo escolhido: o motivo e as saídas. Nada é
 * cortado; o Gerar trava até o texto caber. null = cabe.
 */
export function travaDoPedidoLongo(
  pedido: PedidoDeCena,
  modelo: ModeloDaCena | null,
  modelos: readonly ModeloDaCena[],
  ctx: ContextoDaCena,
  anteriorId: string | null = null,
): TravaDoPedidoLongo | null {
  if (!modelo) return null;
  const n = caracteres(pedido.pedido);
  const limite = limiteDoPedido(modelo, pedido.inicio);
  if (n <= limite) return null;
  const cabe = (m: ModeloDaCena) => limiteDoPedido(m, pedido.inicio) >= n;
  const anterior =
    anteriorId && anteriorId !== modelo.id ? modelos.find((m) => m.id === anteriorId) : undefined;
  const voltar =
    anterior && cabe(anterior)
      ? { modelo: anterior, rotulo: `Voltar para ${anterior.nome}` }
      : null;
  let maior: ModeloDaCena | null = null;
  for (const m of modelos) {
    if (m.id === modelo.id || travaNaLista(pedido, m, ctx)) continue;
    if (!maior || limiteDoPedido(m, pedido.inicio) > limiteDoPedido(maior, pedido.inicio)) {
      maior = m;
    }
  }
  const troca =
    maior && cabe(maior) && maior.id !== voltar?.modelo.id
      ? {
          modelo: maior,
          rotulo: `Trocar para ${maior.nome} (cabe ${numeroPtBr(limiteDoPedido(maior, pedido.inicio))})`,
        }
      : null;
  // acima do que o Melhorar aceita, ele recusa: a trava pede para encurtar à mão ou trocar
  const podeEncurtar = n <= MELHORAR_MAX;
  return {
    motivo: podeEncurtar
      ? `O pedido tem ${numeroPtBr(n)} caracteres e o ${modelo.nome} aceita até ${numeroPtBr(limite)} nesta cena.`
      : `O pedido tem ${numeroPtBr(n)} caracteres. Encurte o texto ou troque para um modelo que aceite mais.`,
    limite,
    podeEncurtar,
    troca,
    voltar,
  };
}

/** Os blocos do pedido e a parte de cada um no limite (guia, não trava), em milésimos. */
const BLOCOS_DO_PEDIDO: readonly { rotulo: string; parte: number }[] = [
  { rotulo: "Quem ou o quê", parte: 150 },
  { rotulo: "Ação e posição do corpo", parte: 300 },
  { rotulo: "Câmera e lente", parte: 200 },
  { rotulo: "Luz", parte: 150 },
  { rotulo: "Efeito e atmosfera", parte: 100 },
  { rotulo: "Fecho", parte: 100 },
];

/** Abaixo disto, o modelo é de texto curto: um plano, um movimento. */
export const LIMITE_CURTO = 1200;

/**
 * Como dividir o texto no limite do modelo: caracteres por bloco, em múltiplos de
 * 10 (para baixo, a soma cabe no limite). Para modelo de texto curto, a frase que
 * lembra de pedir um plano e um movimento. É guia, não trava.
 *
 * `base`: o que é dividido. Com faixa ideal, o máximo da faixa (a divisão cabe no
 * ideal); sem faixa, o próprio limite. "Texto curto" segue sendo do limite do modelo.
 */
export function orcamentoDoPedido(
  limite: number,
  base: number = limite,
): {
  curto: string | null;
  blocos: { rotulo: string; caracteres: number }[];
  /** "Quem ou o quê ~320 · Ação e posição do corpo ~650 · …" */
  linha: string;
} {
  const blocos = BLOCOS_DO_PEDIDO.map((b) => ({
    rotulo: b.rotulo,
    caracteres: Math.floor((base * b.parte) / 10000) * 10,
  }));
  return {
    curto: limite < LIMITE_CURTO ? "Modelo de texto curto: um plano, um movimento." : null,
    blocos,
    linha: blocos.map((b) => `${b.rotulo} ~${numeroPtBr(b.caracteres)}`).join(" · "),
  };
}

// ── a faixa ideal do pedido (só informa, não trava) ──────────────────────────

const CERTEZAS: ReadonlySet<unknown> = new Set(["alta", "media", "baixa"]);

/**
 * A faixa em que o modelo rende melhor para esta cena, em caracteres do pedido. O
 * servidor já converteu a faixa da ficha por começo (`faixa_ideal.texto` ou `.imagem`,
 * como o limite) e por quem está em cena (`casoDaCena`: sem gente, gente sem fala,
 * gente calada sob a fala), porque o adaptador acrescenta linhas diferentes em cada
 * caso. null sem faixa, com o campo torto, no formato antigo do servidor (`{ min, max,
 * certeza }` direto no começo, de uma função ainda não atualizada) ou sem modelo: a
 * tela fica como sem faixa. O máximo nunca passa do limite do pedido.
 */
export function faixaDoPedido(
  modelo: ModeloDaCena | null | undefined,
  inicio: PedidoDeCena["inicio"],
  cena: { pessoas: boolean; temFala: boolean },
): FaixaDaTela | null {
  const faixas = objeto(objeto(modelo).faixa_ideal);
  const variantes = objeto(inicio === "texto" ? faixas.texto : faixas.imagem);
  const { certeza, aviso_acima } = variantes;
  const { min, max } = objeto(variantes[casoDaCena(cena)]);
  if (typeof min !== "number" || typeof max !== "number") return null;
  if (!Number.isFinite(min) || !Number.isFinite(max) || !CERTEZAS.has(certeza)) return null;
  const piso = Math.max(0, Math.floor(min));
  const teto = Math.min(Math.floor(max), limiteDoPedido(modelo, inicio));
  if (teto <= piso) return null;
  const aviso = typeof aviso_acima === "string" ? aviso_acima.trim() : "";
  return {
    min: piso,
    max: teto,
    certeza: certeza as FaixaDaTela["certeza"],
    ...(aviso ? { aviso_acima: aviso } : {}),
  };
}

export type SituacaoNaFaixa = "vazio" | "abaixo" | "dentro" | "acima" | "longo";

/**
 * Onde o tamanho do pedido está: vazio; abaixo do mínimo da faixa; dentro dela;
 * acima do máximo, ainda no limite; ou longo (passou do limite: a trava que já existe).
 */
export function situacaoNaFaixa(
  tamanho: number,
  faixa: Pick<FaixaDaTela, "min" | "max">,
  limite: number,
): SituacaoNaFaixa {
  if (tamanho <= 0) return "vazio";
  if (tamanho > limite) return "longo";
  if (tamanho < faixa.min) return "abaixo";
  if (tamanho <= faixa.max) return "dentro";
  return "acima";
}

/** "ideal" com certeza alta ou média; "sugerido" com certeza baixa. */
const palavraDaFaixa = (faixa: Pick<FaixaDaTela, "certeza">) =>
  faixa.certeza === "baixa" ? "sugerido" : "ideal";

/**
 * A linha junto do contador: "Ideal para o Veo 3.1: 150 a 550 caracteres · máximo
 * 1.393" (certeza baixa: "Sugerido para o …"). Com mínimo 0 (o servidor zera o mínimo
 * pequeno), "até 550 caracteres".
 */
export function linhaDaFaixa(nome: string, faixa: FaixaDaTela, limite: number): string {
  const rotulo = faixa.certeza === "baixa" ? "Sugerido" : "Ideal";
  const quanto =
    faixa.min > 0
      ? `${numeroPtBr(faixa.min)} a ${numeroPtBr(faixa.max)}`
      : `até ${numeroPtBr(faixa.max)}`;
  return `${rotulo} para o ${nome}: ${quanto} caracteres · máximo ${numeroPtBr(limite)}`;
}

/**
 * A frase do estado, dita em texto (a régua é só desenho). Vazio e abaixo: nada
 * (a dica do modelo já diz como escrever). Longo: nada aqui, a trava do pedido longo diz.
 */
export function fraseDaFaixa(situacao: SituacaoNaFaixa, faixa: FaixaDaTela): string | null {
  const palavra = palavraDaFaixa(faixa);
  if (situacao === "dentro") return `Dentro do ${palavra} para este modelo`;
  if (situacao === "acima") return faixa.aviso_acima ?? `Passou do ${palavra} para este modelo`;
  return null;
}

/** O título do guia "Como dividir o texto": com faixa, a divisão cabe no ideal. */
export function baseDoGuia(faixa: FaixaDaTela | null, limite: number): string {
  return faixa
    ? `Para ficar no ${palavraDaFaixa(faixa)}, até ${numeroPtBr(faixa.max)} caracteres`
    : `Para caber em ${numeroPtBr(limite)} caracteres`;
}

/** As posições da régua, em % do trilho (0 ao limite): a faixa e o ponto do tamanho atual. */
export function reguaDoPedido(
  tamanho: number,
  faixa: Pick<FaixaDaTela, "min" | "max">,
  limite: number,
): { inicio: number; fim: number; ponto: number } {
  const total = limite > 0 ? limite : 1;
  const pct = (n: number) => Math.round(Math.min(100, Math.max(0, (n / total) * 100)) * 10) / 10;
  return { inicio: pct(faixa.min), fim: pct(faixa.max), ponto: pct(tamanho) };
}

/** Travas da fala que outro modelo pode resolver (ele faz a duração que cabe a fala). */
const TRAVAS_DA_FALA: ReadonlySet<string> = new Set([
  "fala_maior_que_o_modelo",
  "fala_maior_que_a_cena",
]);

/**
 * A troca de modelo que resolve a fala maior que a cena: outro modelo da lista
 * que serve à cena com a menor duração que cabe a fala. Vale o primário, se
 * servir; senão o mais barato (sem preço fica por último). null = nenhum serve,
 * ou a trava não é da fala.
 */
export function trocaParaAFala(
  pedido: PedidoDeCena,
  modelos: readonly ModeloDaCena[],
  atual: ModeloDaCena,
  ctx: ContextoDaCena,
  primarioId?: string | null,
): { modelo: ModeloDaCena; seg: number; rotulo: string } | null {
  const trava = impedimentoDoModelo(pedido, atual, ctx);
  if (!trava || !TRAVAS_DA_FALA.has(trava.codigo)) return null;
  const falaS = segundosDaFala(pedido.fala);
  const servem: { modelo: ModeloDaCena; seg: number; usd: number | null }[] = [];
  for (const modelo of modelos) {
    if (modelo.id === atual.id) continue;
    const seg = [...modelo.duracoes].sort((a, b) => a - b).find((d) => d >= falaS);
    if (seg == null) continue;
    const outro = { ...pedido, modelo_id: modelo.id, seg };
    if (impedimentoDoModelo(outro, modelo, ctx)) continue;
    servem.push({ modelo, seg, usd: custoDaCena(modelo, seg) });
  }
  if (!servem.length) return null;
  const escolhido =
    servem.find((s) => s.modelo.id === primarioId) ??
    [...servem].sort((a, b) => (a.usd ?? Infinity) - (b.usd ?? Infinity))[0];
  return {
    modelo: escolhido.modelo,
    seg: escolhido.seg,
    rotulo: `Trocar para ${escolhido.modelo.nome} com ${escolhido.seg} s`,
  };
}

/** "vertical 9:16 · começa só do texto · 5 s · com gente · sem narração" */
export function resumoDaCena(pedido: PedidoDeCena, formato: Formato, numero: number): string {
  const comeco =
    pedido.inicio === "anterior"
      ? `começa do fim da cena ${numero - 1}`
      : pedido.inicio === "imagem"
        ? "começa de uma imagem"
        : "começa só do texto";
  return [
    `${TELA_DO_FORMATO[formato].palavra} ${formato}`,
    comeco,
    `${pedido.seg} s`,
    pedido.pessoas ? "com gente" : "sem gente",
    pedido.fala.trim() ? "com narração" : "sem narração",
  ].join(" · ");
}

/**
 * A fala estimada ocupa até 60% da cena: sobra muito tempo sem voz. Conta em inteiros
 * (s × 10 ≤ seg × 6) para a borda de 60% não depender de arredondamento.
 */
export function falaCurta(falaS: number, seg: number): boolean {
  return falaS > 0 && falaS <= seg && falaS * 10 <= seg * 6;
}

const segundosNaTela = (s: number) =>
  Number.isInteger(s) ? String(s) : s.toFixed(1).replace(".", ",");

/**
 * A frase sob a fala: quanto ela dura e se cabe na cena, com a mesma estimativa da trava
 * "fala maior que a cena" (`segundosDaFala`). Fala de até 60% da cena: diz quanto sobra
 * sem voz (só informa, não trava o Gerar). Fala maior que a cena: a trava diz o resto.
 */
export function dicaDaFala(fala: string, seg: number, duracoes?: readonly number[]): string {
  const s = segundosDaFala(fala);
  if (!s)
    return "Escreva o que a voz diz: a tela mostra quanto tempo a fala tem e se cabe na cena.";
  if (s > seg) return `Cerca de ${s} s de fala: não cabe nos ${seg} s da cena.`;
  if (falaCurta(s, seg)) {
    // só sugere cena mais curta quando o modelo tem uma duração menor em que a fala cabe
    const haMenor = (duracoes ?? []).some((d) => d < seg && d >= s);
    return (
      `A fala dura cerca de ${s} s e a cena tem ${seg} s: sobram ${segundosNaTela(seg - s)} s ` +
      (haMenor
        ? "sem voz. Escreva mais ou escolha uma cena mais curta."
        : "sem voz. Escreva mais para preencher a cena.")
    );
  }
  return `Cerca de ${s} s de fala. Cabe nos ${seg} s da cena.`;
}

// ── duração da cena: segundos abertos dentro do limite do modelo (Samuel, 18/11) ──

const emOrdem = (duracoes: readonly number[]) =>
  [...new Set(duracoes)].filter((d) => Number.isFinite(d)).sort((a, b) => a - b);

/**
 * A lista é uma faixa contínua: todo segundo inteiro entre a menor e a maior (o modelo de
 * faixa do catálogo). Lista de durações fixas (Veo 4, 6 ou 8 s) ou de um valor só: não.
 */
export function ehFaixaContinua(duracoes: readonly number[]): boolean {
  const lista = emOrdem(duracoes);
  if (lista.length < 2) return false;
  return lista.every((d, i) => Number.isInteger(d) && (i === 0 || d - lista[i - 1] === 1));
}

/** A duração aceita mais perto da pedida (empate: a maior, onde a fala cabe melhor). */
export function duracaoMaisPerto(duracoes: readonly number[], seg: number): number {
  const lista = emOrdem(duracoes);
  if (!lista.length) return seg;
  return lista.reduce((melhor, d) =>
    Math.abs(d - seg) < Math.abs(melhor - seg) ||
    (Math.abs(d - seg) === Math.abs(melhor - seg) && d > melhor)
      ? d
      : melhor,
  );
}

/**
 * O − e o + do campo de segundos: a próxima duração aceita abaixo ou acima da de agora (de
 * 1 em 1 na faixa contínua; nas fixas, a próxima que o modelo faz). Na ponta, fica na ponta.
 */
export function passoDaDuracao(duracoes: readonly number[], seg: number, direcao: -1 | 1): number {
  const lista = emOrdem(duracoes);
  if (!lista.length) return seg;
  if (direcao > 0) return lista.find((d) => d > seg) ?? lista[lista.length - 1];
  return [...lista].reverse().find((d) => d < seg) ?? lista[0];
}

/** As durações dentro da frase: "de 3 a 15 s" · "só de 5 s" · "só de 4, 6 ou 8 s". */
export function faixaNaFrase(duracoes: readonly number[]): string {
  const lista = emOrdem(duracoes);
  if (!lista.length) return "";
  if (ehFaixaContinua(lista)) return `de ${lista[0]} a ${lista[lista.length - 1]} s`;
  if (lista.length === 1) return `só de ${lista[0]} s`;
  return `só de ${lista.slice(0, -1).join(", ")} ou ${lista[lista.length - 1]} s`;
}

/**
 * A frase sob o campo de segundos: a faixa do modelo; nas fixas, como ter outra duração.
 * `maxNaApi` (`duracao_max_na_api` do servidor): a API aceita mais do que o produto usa, e a
 * frase diz os dois números ("A API dele aceita até 30 s; hoje o produto usa até 15 s por
 * cena."), para a pessoa que leu 30 s no fabricante não achar que a tela errou.
 */
export function fraseDaDuracao(
  nome: string,
  duracoes: readonly number[],
  maxNaApi?: number | null,
): string {
  const faixa = faixaNaFrase(duracoes);
  if (!faixa) return "";
  const lista = emOrdem(duracoes);
  const teto = lista[lista.length - 1];
  const daApi =
    maxNaApi != null && Number.isFinite(maxNaApi) && maxNaApi > teto
      ? ` A API dele aceita até ${segundosNaTela(maxNaApi)} s; hoje o produto usa até ${segundosNaTela(teto)} s por cena.`
      : "";
  return ehFaixaContinua(duracoes)
    ? `O ${nome} faz cenas ${faixa}, segundo a segundo.${daApi} O vídeo é a soma das cenas.`
    : `O ${nome} faz cenas ${faixa}.${daApi} Para outra duração, troque o modelo.`;
}

/**
 * O valor pedido (digitado, ou o de antes da troca de modelo) ajustado à duração aceita
 * mais perto, com a frase que diz o ajuste ("O Kling 4.0 faz cenas de 3 a 15 s: 40 s virou
 * 15 s."). `aviso` null = o modelo faz o valor como está.
 */
export function ajusteDaDuracao(
  nome: string,
  duracoes: readonly number[],
  pedido: number,
): { seg: number; aviso: string | null } {
  const seg = duracaoMaisPerto(duracoes, pedido);
  if (seg === pedido) return { seg, aviso: null };
  return {
    seg,
    aviso: `O ${nome} faz cenas ${faixaNaFrase(duracoes)}: ${segundosNaTela(pedido)} s virou ${seg} s.`,
  };
}

/**
 * A dica sob "Começo da cena" quando a cena 2 em diante começa só do texto: sem um quadro
 * de partida, cada cena inventa o produto de novo (teste de 17/11: cinco cenas só do texto
 * com a mesma cafeteira deram três cafeteiras). null na cena 1 e nos outros começos.
 */
export function dicaDoProduto(inicio: PedidoDeCena["inicio"], numero: number): string | null {
  if (inicio !== "texto" || numero <= 1) return null;
  return (
    "Mesmo produto em todas as cenas? Comece da foto dele ou do fim da cena anterior. " +
    "Só do texto, cada cena cria um produto diferente."
  );
}

/**
 * Do que a estimativa depende, em uma linha: o modelo, a duração, a resolução e quem cobra.
 * A narração não tem preço no catálogo (a voz da marca é cobrada no plano da ElevenLabs):
 * a linha diz "sem estimativa" em vez de sumir com ela.
 */
export function linhaDaEstimativa(
  pedido: Pick<PedidoDeCena, "seg" | "resolucao" | "fala">,
  modelo: { nome: string },
  quemCobra: string,
  narracaoNa: string,
): string {
  return (
    `${modelo.nome} · ${pedido.seg} s · ${pedido.resolucao} · cobrado na sua conta do ${quemCobra}` +
    (pedido.fala.trim() ? `; a narração, na sua ${narracaoNa} (sem estimativa)` : "")
  );
}

// ── narração da cena: com ou sem, sem meio-termo (Samuel, 18/11) ─────────────

/** A frase da cena "Sem narração": a fala vai vazia e o servidor não gera voz nem legenda. */
export const SEM_NARRACAO =
  "A cena sai sem voz, sem o som do modelo e sem legenda. Quer trilha? Peça ao seu Claude na edição do vídeo pronto.";

/** "Com narração" marcado e a fala vazia: o Gerar espera a fala (ou a troca para Sem). */
export const FALTA_A_NARRACAO = "Escreva o que a narração diz, ou marque Sem narração.";

/**
 * A narração marcada ao abrir o formulário:
 * - a cena que já existe (refazer, gerar de novo) abre como ela é: sem fala, "Sem narração";
 * - a cena nova abre "Sem narração" quando se sabe que a conta da narração não está
 *   conectada (`semConexao`); senão herda a escolha da cena anterior (com fala = "Com
 *   narração", como no protótipo: `narracao: anterior ? anterior.narracao : true`), e a
 *   primeira abre "Com narração". O vídeo original enviado não é escolha de narração:
 *   depois dele, "Com narração".
 */
export function narracaoInicial(
  modo: "nova" | "refazer" | "melhorar",
  inicial: Pick<PedidoDeCena, "fala"> | null | undefined,
  extra: { semConexao?: boolean; anterior?: Pick<CenaDaLinha, "fala" | "tipo"> | null } = {},
): boolean {
  if (modo !== "nova" && inicial) return (inicial.fala ?? "").trim().length > 0;
  if (modo !== "nova") return true;
  if (extra.semConexao) return false;
  if (extra.anterior && extra.anterior.tipo !== "original") return temFala(extra.anterior);
  return true;
}

/** Quem faz a narração e a chave dela no cofre (`narracaoNa` é o nome que a tela mostra). */
export interface ContaDaNarracao {
  id: "elevenlabs" | "heygen";
  nome: string;
  chave: "ELEVEN_API_KEY" | "HEYGEN_API_KEY";
}

/**
 * A conta que narra a cena: a voz da marca na HeyGen, pela HeyGen; o resto (a voz padrão
 * incluída), pela ElevenLabs. A mesma divisão do servidor (`precisaDaElevenLabs`).
 */
export function contaDaNarracao(narracaoNa: string): ContaDaNarracao {
  return narracaoNa === "HeyGen"
    ? { id: "heygen", nome: "HeyGen", chave: "HEYGEN_API_KEY" }
    : { id: "elevenlabs", nome: "ElevenLabs", chave: "ELEVEN_API_KEY" };
}

/**
 * A conta da narração sem chave no cofre: a conta, quando a lista de chaves chegou e não tem
 * a dela; null quando está conectada ou quando não dá para saber (a lista não carregou ou
 * falhou): nesse caso a tela não afirma nada nem trava.
 */
export function narracaoSemConexao(
  narracaoNa: string,
  chaves: readonly string[] | null | undefined,
): ContaDaNarracao | null {
  if (!chaves) return null;
  const conta = contaDaNarracao(narracaoNa);
  return chaves.includes(conta.chave) ? null : conta;
}

/** O aviso do passo Narração com "Com narração" marcado e a conta sem conectar. */
export function avisoDaNarracaoSemConexao(conta: Pick<ContaDaNarracao, "nome">): string {
  return `A narração usa a ${conta.nome}, que ainda não está conectada.`;
}

/** A linha do que falta sob o Gerar, no mesmo caso: conectar (admin) ou pedir, ou marcar Sem. */
export function faltaDaNarracaoSemConexao(
  conta: Pick<ContaDaNarracao, "nome">,
  isAdmin: boolean,
): string {
  return isAdmin
    ? `Conecte a ${conta.nome} ou marque Sem narração.`
    : `Peça a um administrador para conectar a ${conta.nome}, ou marque Sem narração.`;
}

/**
 * O que falta para o Gerar ligar (além das travas do modelo); null = nada. `narracao`:
 * "Com narração" marcado (a fala passa a ser obrigatória); sem ele, a fala é livre.
 * `semConexao`: a frase de quando a conta da narração não está conectada (só vale com
 * "Com narração"; vem antes da fala vazia, que escrever não resolve).
 */
export function faltaParaGerar(
  pedido: PedidoDeCena,
  modelo: ModeloDaCena | null,
  extra: { enviandoImagem: boolean; narracao?: boolean; semConexao?: string | null },
): string | null {
  if (!modelo) return "Escolha o modelo da cena.";
  if (extra.enviandoImagem) return "Espere a imagem terminar de subir.";
  if (pedido.inicio === "imagem" && !pedido.inicio_path)
    return "Escolha a imagem do começo da cena.";
  if (!pedido.pedido.trim() || (pedido.pedido.match(/\p{L}/gu) ?? []).length < 3) {
    return "Escreva o que a cena conta.";
  }
  if (extra.narracao && extra.semConexao) return extra.semConexao;
  if (extra.narracao && !pedido.fala.trim()) return FALTA_A_NARRACAO;
  return null;
}

/**
 * A proporção da imagem enviada: no formato vertical, no horizontal, ou fora dos
 * dois (quadrada, 3:4 de celular…). Margem de 12% em volta da proporção exata.
 */
export function formatoDaImagem(largura: number, altura: number): Formato | "outro" | null {
  if (!(largura > 0) || !(altura > 0)) return null;
  const r = largura / altura;
  for (const formato of Object.keys(TELA_DO_FORMATO) as Formato[]) {
    const [w, h] = formato.split(":").map(Number);
    if (Math.abs(r - w / h) / (w / h) <= 0.12) return formato;
  }
  return "outro";
}

/** Trava da imagem fora dos dois formatos (a de formato trocado é do `impedimento`). */
export function travaDaImagemFora(formato: Formato): string {
  return (
    `A imagem enviada não está no formato ${TELA_DO_FORMATO[formato].palavra} ${formato}. ` +
    "A cena sairia no formato errado."
  );
}

// ── lote 2: a escolha do modelo (plano, seção 10; protótipo, tabela MODELOS) ──

/** Os dois modelos que geramos e conferimos (medições de 16/11/2026). */
export const KLING_4 = "kwaivgi/kling-v4.0";
export const WAN_3 = "alibaba/wan-3";

/** De onde vem o que a tela diz do modelo. */
export type ProvaDoModelo = "medimos" | "fabricante" | "sem_guia";

export const PROVA_NA_TELA: Record<ProvaDoModelo, string> = {
  medimos: "testado por nós",
  fabricante: "segundo o fabricante",
  sem_guia: "sem guia do fabricante",
};

export interface TextoDoModelo {
  /** "Serve para: …" */
  serve: string;
  /** "Evite: …" */
  evite: string;
  prova: ProvaDoModelo;
  /** quantos cortes cabem numa cena (1 = uma tomada só) */
  cortes: number;
  /** tempo medido por nós; só nos modelos que geramos */
  tempo?: string;
}

/**
 * Os textos de tela por modelo, do desenho aprovado (protótipo, tabela MODELOS).
 * "Testado por nós" e tempo medido só no Kling 4.0 e no Wan 3; o resto vem da
 * documentação do fabricante ou do que a API aceita. Modelo fora da tabela
 * mostra só a dica da ficha.
 */
export const TEXTOS_DOS_MODELOS: Readonly<Record<string, TextoDoModelo>> = {
  [KLING_4]: {
    serve:
      "Cena com gente e produto que precisa continuar igual de um corte para o outro. Parte do quadro e mantém pessoa e lugar.",
    evite: 'Se quer uma tomada só, escreva "sem cortes": ele corta sozinho.',
    prova: "medimos",
    cortes: 4,
    tempo: "leva de 2 a 6 min em 5 s (medimos)",
  },
  [WAN_3]: {
    serve:
      "Ação simples e direta gastando pouco. No nosso teste fez a ação pedida, com a câmera quase parada.",
    evite: "Ação muito rápida e repetida.",
    prova: "medimos",
    cortes: 4,
    tempo: "leva cerca de 2 min em 5 s (medimos)",
  },
  "google/veo-3.1": {
    serve: "Cena curta com o enquadramento descrito em detalhe: quem, o que faz, onde e o estilo.",
    evite: "Cena acima de 8 s e mais de uma ação por cena.",
    prova: "fabricante",
    cortes: 4,
  },
  "google/veo-3.1-fast": {
    serve: "O mesmo jeito de escrever do Veo 3.1 pela metade do preço.",
    evite: "Cena acima de 8 s e mais de uma ação por cena.",
    prova: "fabricante",
    cortes: 4,
  },
  "bytedance/seedance-2.0": {
    serve: "Produto ou cenário em movimento lento e detalhado, com um movimento de câmera só.",
    evite: "Cena com gente (recusa rosto de pessoa real), corrida e salto.",
    prova: "fabricante",
    cortes: 3,
  },
  "kwaivgi/kling-v3-video": {
    serve: "Uma tomada contínua com ação simples, em linguagem simples.",
    evite: "Movimento complicado e física complexa.",
    prova: "fabricante",
    cortes: 1,
  },
  "vidu/q3-pro": {
    serve: "Um enquadramento só, com a ação descrita em detalhe.",
    evite: "Gesto rápido de mão, texto na cena e mais de um ângulo.",
    prova: "sem_guia",
    cortes: 1,
  },
  "pixverse/pixverse-v6-max": {
    serve: "Uma ação por cena, contada em até três frases.",
    evite: "Ação rápida: o personagem deforma.",
    prova: "fabricante",
    cortes: 1,
  },
  "alibaba/happyhorse-1.1": {
    serve: "Ação simples dita em uma frase. Aceita o pedido em português.",
    evite: "Imagem de começo pequena ou borrada.",
    prova: "sem_guia",
    cortes: 1,
  },
  "runwayml/gen-4.5": {
    serve: "Dar movimento a uma imagem que já está boa: o quadro define o visual.",
    evite: "Imagem borrada ou de baixa qualidade: piora no vídeo.",
    prova: "fabricante",
    cortes: 1,
  },
  "lightricks/ltx-2.3-pro": {
    serve: "Quem escreve a cena com muito detalhe, em sequência, como um roteiro.",
    evite: "Texto e logo legíveis na cena e números exatos.",
    prova: "fabricante",
    cortes: 1,
  },
  "luma/ray-3.2": {
    serve: "Cena de 5 s pelo menor preço.",
    evite: 'Escrever o que não quer ("sem", "não"): ele faz justamente isso.',
    prova: "fabricante",
    cortes: 1,
  },
  cinema_studio_4_0: {
    serve: "Cena contada em frases curtas, na ordem em que acontece, com vários cortes.",
    evite: "Quando a cena precisa começar exatamente de uma imagem.",
    prova: "fabricante",
    cortes: 4,
  },
};

/** O texto de tela do modelo; null = fora da tabela (a tela mostra só a dica da ficha). */
export function textoDoModelo(id: string): TextoDoModelo | null {
  return TEXTOS_DOS_MODELOS[id] ?? null;
}

/** "até 4 cortes na cena" · "uma tomada, sem corte"; null fora da tabela. */
export function cortesNaTela(id: string): string | null {
  const t = textoDoModelo(id);
  if (!t) return null;
  return t.cortes > 1 ? `até ${t.cortes} cortes na cena` : "uma tomada, sem corte";
}

/** O que importa mais nesta cena (a resposta muda o recomendado e a ordem). */
export type Intencao = "igual" | "barato" | "cortes" | "tomada";

export const INTENCOES: readonly { valor: Intencao; rotulo: string }[] = [
  { valor: "igual", rotulo: "Continuar igual à cena anterior" },
  { valor: "barato", rotulo: "Gastar menos" },
  { valor: "cortes", rotulo: "Vários cortes na cena" },
  { valor: "tomada", rotulo: "Uma tomada só, sem corte" },
];

/** A primeira cena não tem anterior para continuar igual. */
export function intencoesDaCena(numero: number): readonly { valor: Intencao; rotulo: string }[] {
  return numero > 1 ? INTENCOES : INTENCOES.filter((i) => i.valor !== "igual");
}

/**
 * A duração em que o modelo é avaliado na lista: a da cena, se a fala cabe nela;
 * senão a menor dele que cabe a fala (a trava "fala maior que a cena" é do
 * formulário, não da lista). Sem nenhuma que caiba, a da cena (e o modelo fica
 * fora por "fala maior que o modelo").
 */
export function segParaAvaliar(pedido: PedidoDeCena, modelo: ModeloDaCena): number {
  const falaS = segundosDaFala(pedido.fala);
  if (falaS <= pedido.seg) return pedido.seg;
  const cabe = [...modelo.duracoes].sort((a, b) => a - b).find((d) => d >= falaS);
  return cabe ?? pedido.seg;
}

/** A trava do modelo na lista, avaliado na duração que cabe a fala. */
const travaNaLista = (pedido: PedidoDeCena, modelo: ModeloDaCena, ctx: ContextoDaCena) =>
  impedimentoDoModelo(
    { ...pedido, modelo_id: modelo.id, seg: segParaAvaliar(pedido, modelo) },
    modelo,
    ctx,
  );

const servemACena = (
  modelos: readonly ModeloDaCena[],
  pedido: PedidoDeCena,
  ctx: ContextoDaCena,
): ModeloDaCena[] =>
  modelos.filter((m) => !travaNaLista(pedido, m, ctx) && !faltamFotos(pedido, m));

/**
 * O modelo exige fotos que guiam a cena e a cena ainda não tem: fica na lista (as fotos se
 * escolhem depois dele), mas nunca vem marcado sozinho (recomendado ou de início).
 */
const faltamFotos = (pedido: PedidoDeCena, m: ModeloDaCena) =>
  Boolean(m.referencias?.obrigatoria) && !(pedido.referencias?.length ?? 0);

/**
 * O modelo recomendado para a cena como ela está, com o motivo em uma linha
 * (regras da seção 10 do plano). Só concorre quem serve: provedor conectado,
 * começo aceito, duração possível, fala que cabe e gente aceita. Cada modelo é
 * avaliado na menor duração dele que cabe a fala (`segParaAvaliar`): o modelo
 * cuja maior duração não cabe a fala nunca é o recomendado. null = nenhum serve.
 */
export function recomendar(
  modelos: readonly ModeloDaCena[],
  pedido: PedidoDeCena,
  ctx: ContextoDaCena,
  intencao: Intencao,
): { modelo: ModeloDaCena; motivo: string } | null {
  const ok = servemACena(modelos, pedido, ctx);
  const tem = (id: string) => ok.find((m) => m.id === id);
  const cortes = (m: ModeloDaCena) => textoDoModelo(m.id)?.cortes;
  if (intencao === "barato") {
    // o preço da cena na duração em que cada um faz a cena (não o preço por segundo)
    const usd = (m: ModeloDaCena) => custoDaCena(m, segParaAvaliar(pedido, m)) ?? 0;
    const barato = ok.filter((m) => m.usd_por_segundo != null).sort((a, b) => usd(a) - usd(b))[0];
    if (barato) {
      const seg = segParaAvaliar(pedido, barato);
      const wan = tem(WAN_3);
      const usdWan = wan ? custoDaCena(wan, segParaAvaliar(pedido, wan)) : null;
      const extra =
        textoDoModelo(barato.id)?.prova === "medimos"
          ? " No nosso teste fez a ação pedida."
          : wan && usdWan != null
            ? ` Ainda não testamos este modelo; o ${wan.nome}, que testamos, sai por ${formatCusto(usdWan)}.`
            : " Ainda não testamos este modelo.";
      return { modelo: barato, motivo: `Menor preço para ${seg} s.${extra}` };
    }
  }
  if (intencao === "cortes") {
    const kling = tem(KLING_4);
    if (kling) {
      return {
        modelo: kling,
        motivo: "No nosso teste fez 3 cortes numa cena de 12 s com a mesma pessoa e o mesmo lugar.",
      };
    }
    const varios = ok.find((m) => (cortes(m) ?? 1) > 1);
    if (varios) {
      return { modelo: varios, motivo: "Aceita vários cortes numa cena, segundo o fabricante." };
    }
  }
  if (intencao === "tomada") {
    const wan = tem(WAN_3);
    if (wan) {
      return {
        modelo: wan,
        motivo: "No nosso teste de 5 s fez a cena sem corte, com a câmera quase parada.",
      };
    }
    const uma = ok.find((m) => cortes(m) === 1);
    if (uma) {
      return { modelo: uma, motivo: "Faz uma tomada contínua por cena, segundo o fabricante." };
    }
  }
  const kling = tem(KLING_4);
  if (kling) {
    return {
      modelo: kling,
      motivo:
        pedido.inicio === "texto"
          ? "No nosso teste manteve a mesma pessoa e o mesmo lugar de um corte para o outro."
          : `Parte do quadro${pedido.pessoas ? " e mantém a mesma pessoa e o mesmo lugar" : ""}: foi o que vimos no nosso teste.`,
    };
  }
  const wan = tem(WAN_3);
  if (wan) return { modelo: wan, motivo: "No nosso teste fez a ação pedida." };
  const primeiro = ok[0];
  if (!primeiro) return null;
  return {
    modelo: primeiro,
    motivo:
      textoDoModelo(primeiro.id)?.prova === "fabricante"
        ? "Serve a esta cena, segundo o fabricante."
        : "Serve a esta cena.",
  };
}

/** Sem preço no catálogo: vai para o fim quando a ordem é por preço. */
const SEM_PRECO = 1e9;

/**
 * A janela de modelos na ordem do que importa: os que servem (o recomendado
 * primeiro, depois pela intenção, como no protótipo) e os que não servem agora,
 * cada um com o motivo e o conserto, na ordem do catálogo.
 */
export function ordenar(
  modelos: readonly ModeloDaCena[],
  pedido: PedidoDeCena,
  ctx: ContextoDaCena,
  intencao: Intencao,
  recomendadoId?: string | null,
): { servem: ModeloDaCena[]; naoServem: { modelo: ModeloDaCena; motivo: Impedimento }[] } {
  const servem: ModeloDaCena[] = [];
  const naoServem: { modelo: ModeloDaCena; motivo: Impedimento }[] = [];
  for (const modelo of modelos) {
    // o pedido maior que o limite do modelo também tira ele da lista (sem conserto)
    const motivo = travaNaLista(pedido, modelo, ctx) ?? travaDoTamanho(pedido, modelo);
    if (motivo) naoServem.push({ modelo, motivo });
    else servem.push(modelo);
  }
  const preco = (m: ModeloDaCena) =>
    m.usd_por_segundo == null
      ? SEM_PRECO
      : (custoDaCena(m, segParaAvaliar(pedido, m)) ?? SEM_PRECO);
  const medido = (m: ModeloDaCena) => (textoDoModelo(m.id)?.prova === "medimos" ? 0 : 1);
  const cortes = (m: ModeloDaCena) => textoDoModelo(m.id)?.cortes ?? 1;
  const por: Record<Intencao, (a: ModeloDaCena, b: ModeloDaCena) => number> = {
    barato: (a, b) => preco(a) - preco(b),
    cortes: (a, b) => cortes(b) - cortes(a) || medido(a) - medido(b),
    tomada: (a, b) => cortes(a) - cortes(b) || medido(a) - medido(b) || preco(a) - preco(b),
    igual: (a, b) => medido(a) - medido(b) || preco(a) - preco(b),
  };
  const ordem = [...servem].sort(por[intencao]);
  const rec = ordem.findIndex((m) => m.id === recomendadoId);
  if (rec > 0) ordem.unshift(...ordem.splice(rec, 1));
  return { servem: ordem, naoServem };
}

// ── lote 2: a fila, a junção e os limites ────────────────────────────────────

/** A posição da cena no vídeo (1, 2, 3…); 0 se não está na ordem. */
export function numeroDaCena(linha: LinhaDoTempo, cenaId: string): number {
  return linha.ordem.indexOf(cenaId) + 1;
}

/** As cenas na ordem do vídeo. */
export function cenasNaOrdem(linha: LinhaDoTempo | null): CenaDaLinha[] {
  if (!linha) return [];
  return linha.ordem.map((id) => linha.cenas[id]).filter((c): c is CenaDaLinha => !!c);
}

/**
 * A cena saiu da fila: o motor já está trabalhando nela (narrando, gerando, finalizando,
 * ou com algo no provedor, como o quadro do fim da anterior). A mesma regra do motor
 * (`cenaAtiva`, director-advance/linha.ts).
 */
export function saiuDaFila(cena: CenaDaLinha): boolean {
  return ATIVAS.has(cena.estado) && (cena.estado !== "fila" || Boolean(cena.pendente));
}

/**
 * A fila de geração, na vez de cada uma: a cena que o motor está fazendo (a que saiu da
 * fila; senão a primeira da ordem) e depois as que esperam, na ordem do vídeo. Uma por vez.
 */
export function filaDeGeracao(linha: LinhaDoTempo | null): CenaDaLinha[] {
  const ativas = cenasNaOrdem(linha).filter((c) => ATIVAS.has(c.estado));
  const anda = ativas.find(saiuDaFila) ?? ativas[0];
  return anda ? [anda, ...ativas.filter((c) => c !== anda)] : [];
}

/** A cena que o motor gera agora (uma por vez). */
export function cenaQueAnda(linha: LinhaDoTempo | null): CenaDaLinha | null {
  return filaDeGeracao(linha)[0] ?? null;
}

/**
 * A cena em `fila` esperando a vez: o número da cena que vem logo antes dela na fila de
 * geração (a cena 3 espera a 2, a 4 espera a 3); null quando ela é a próxima a andar (ou
 * não está na fila).
 */
export function esperaPor(linha: LinhaDoTempo, cenaId: string): number | null {
  const cena = linha.cenas[cenaId];
  if (!cena || cena.estado !== "fila" || saiuDaFila(cena)) return null;
  const fila = filaDeGeracao(linha);
  const i = fila.findIndex((c) => c.id === cenaId);
  return i > 0 ? numeroDaCena(linha, fila[i - 1].id) : null;
}

/** A última cena da fila de geração (a cena nova entra depois dela); null sem fila. */
export function fimDaFila(linha: LinhaDoTempo | null): CenaDaLinha | null {
  const fila = filaDeGeracao(linha);
  return fila[fila.length - 1] ?? null;
}

/** "3", "3 e 4", "3 a 5", "3, 5 e 7" (em ordem crescente). */
function listaDeCenas(numeros: readonly number[]): string {
  const n = [...numeros].sort((a, b) => a - b);
  if (n.length <= 1) return String(n[0] ?? "");
  if (n.length === 2) return `${n[0]} e ${n[1]}`;
  const seguidas = n.every((v, i) => i === 0 || v === n[i - 1] + 1);
  if (seguidas) return `${n[0]} a ${n[n.length - 1]}`;
  return `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`;
}

/**
 * O andamento do vídeo em uma frase, quando há cena sendo feita: "A cena 2 está sendo
 * gerada; as cenas 3 a 5 estão na fila." Vale para o palco de qualquer cena (mesmo a
 * pronta). null sem cena andando ou com o vídeo parado.
 */
export function andamentoDoVideo(
  linha: LinhaDoTempo | null,
  statusDoVideo?: string | null,
): string | null {
  if (!linha || (statusDoVideo && VIDEO_PARADO.has(statusDoVideo))) return null;
  const [anda, ...esperam] = filaDeGeracao(linha);
  if (!anda) return null;
  const n = numeroDaCena(linha, anda.id);
  const agora = preparandoOriginal(anda)
    ? "O vídeo original está sendo preparado"
    : !saiuDaFila(anda)
      ? `A cena ${n} começa em instantes`
      : estaMudando(anda)
        ? `Um detalhe da cena ${n} está sendo mudado`
        : estaRefazendo(anda)
          ? `A cena ${n} está sendo refeita`
          : preparandoParaEdicao(anda)
            ? `A cena ${n} está sendo preparada para edição`
            : `A cena ${n} está sendo gerada`;
  if (!esperam.length) return `${agora}.`;
  const numeros = esperam.map((c) => numeroDaCena(linha, c.id));
  const fila =
    numeros.length === 1
      ? `a cena ${numeros[0]} está na fila`
      : `as cenas ${listaDeCenas(numeros)} estão na fila`;
  return `${agora}; ${fila}.`;
}

const emMs = (iso: string | null | undefined) => Date.parse(iso ?? "");

/**
 * Desde quando a cena está sendo feita (ISO); null na fila (esperar a vez não é gerar).
 * O servidor não grava o momento em que a cena sai da fila; a tela deduz:
 *  1. o pedido (a cena sem nada na frente sai da fila na hora);
 *  2. a última cena que ficou pronta depois do pedido (`pronta_em`): só uma anda por vez,
 *     então esta saiu da fila quando aquela terminou;
 *  3. no primeiro passo no provedor (o quadro, o clipe ou o preparo do original), o começo
 *     dele, se for depois: cobre a anterior que falhou ou foi cancelada (sem carimbo).
 * Nunca o começo do vídeo nem `artifacts.retomado_em` (o carimbo do motor ao voltar).
 */
export function comecoDaCena(
  linha: LinhaDoTempo | null,
  cena: CenaDaLinha,
  agoraMs: number = Date.now(),
): string | null {
  if (!saiuDaFila(cena)) return null;
  let inicio = emMs(cena.pedida_em);
  const depois = (t: number) =>
    Number.isFinite(t) && t <= agoraMs && (!Number.isFinite(inicio) || t > inicio);
  for (const outra of Object.values(linha?.cenas ?? {})) {
    if (!outra || outra.id === cena.id) continue;
    for (const v of [outra, outra.em_uso, ...(Array.isArray(outra.versoes) ? outra.versoes : [])]) {
      const t = emMs(v?.pronta_em);
      if (depois(t)) inicio = t;
    }
  }
  const passo = (cena.pendente as { passo?: unknown } | null | undefined)?.passo;
  if (passo === "quadro" || passo === "clipe" || passo === "adotar" || passo === "corrigir") {
    const t = emMs(cena.pendente?.desde);
    if (depois(t)) inicio = t;
  }
  return Number.isFinite(inicio) ? new Date(inicio).toISOString() : null;
}

/** A junção do arquivo, lida num lugar só (os nomes podem variar no servidor). */
export interface JuncaoNaTela {
  pendente: boolean;
  de: string[];
  desde: string | null;
  erro: string | null;
}

export function juncaoDaLinha(linha: LinhaDoTempo | null): JuncaoNaTela | null {
  const j = objeto((linha as unknown as Record<string, unknown> | null)?.juncao);
  if (!Object.keys(j).length) return null;
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    pendente: Boolean(j.pendente),
    de: Array.isArray(j.de) ? j.de.filter((x): x is string => typeof x === "string") : [],
    desde: texto(j.desde),
    erro: texto(j.erro),
  };
}

const mesmasCenas = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);

export type EstadoDoArquivo = "sem_cenas" | "em_dia" | "esperando" | "juntando" | "falhou";

/**
 * O arquivo do vídeo inteiro. "em_dia": `linha.final.de` são as cenas prontas na
 * ordem (com uma pronta, o arquivo é ela); "esperando": há cena na fila e a
 * junção roda quando ela terminar; "juntando": o servidor está juntando;
 * "falhou": a junção falhou (ou o vídeo parou sem juntar) e "Juntar de novo" resolve.
 */
export function arquivoDoVideo(
  linha: LinhaDoTempo | null,
  statusDoVideo?: string | null,
): {
  estado: EstadoDoArquivo;
  /** o arquivo em dia (só em "em_dia") */
  path: string | null;
  erro: string | null;
  /** a cena que a junção espera (em "esperando") */
  esperaCena: number | null;
} {
  const sem = { path: null, erro: null, esperaCena: null };
  // as cenas que estão no vídeo: as prontas e a versão em uso das que estão sendo refeitas
  const feitas = linha ? cenasNoVideo(linha) : [];
  if (!linha || !feitas.length) return { estado: "sem_cenas", ...sem };
  const ids = feitas.map((c) => c.id);
  const final = linha.final;
  if (final?.path && Array.isArray(final.de) && mesmasCenas(final.de, ids)) {
    return { estado: "em_dia", ...sem, path: final.path };
  }
  // com uma cena no vídeo, o arquivo do vídeo é a própria cena
  if (feitas.length === 1 && feitas[0].path) {
    return { estado: "em_dia", ...sem, path: feitas[0].path };
  }
  const juncao = juncaoDaLinha(linha);
  if (juncao?.pendente) return { estado: "juntando", ...sem };
  const parado = Boolean(statusDoVideo && VIDEO_PARADO.has(statusDoVideo));
  // a junção só roda quando nenhuma cena anda: espera a última da fila, não a que gera agora
  const ultima = parado ? null : fimDaFila(linha);
  if (ultima) return { estado: "esperando", ...sem, esperaCena: numeroDaCena(linha, ultima.id) };
  if (juncao?.erro || parado) {
    return {
      estado: "falhou",
      ...sem,
      erro: juncao?.erro ?? "As cenas novas ainda não entraram no arquivo do vídeo.",
    };
  }
  return { estado: "juntando", ...sem };
}

// ── a junção no palco ───────────────────────────────────────────────────────

/** Quanto a junção costuma levar (medida duas vezes num vídeo real: cerca de 2 min). */
export const TEMPO_DA_JUNCAO = "cerca de 2 min";

/**
 * Sob o vídeo inteiro enquanto o arquivo junta (as cenas tocam uma a uma). `cenas`: as
 * cenas que entram no arquivo (com o arquivo juntando, sempre duas ou mais).
 */
export function fraseDaJuncao(cenas: number, umaAUma = true): string {
  const base = `Juntando as ${cenas} cenas no vídeo inteiro… ${TEMPO_DA_JUNCAO}.`;
  // em "Só esta cena" o palco toca a cena, não as cenas uma a uma
  return umaAUma ? `${base} Enquanto isso, elas tocam uma a uma.` : base;
}

/** O arquivo do vídeo inteiro em dia, como a página viu: o caminho, as cenas e os segundos. */
export interface ArquivoVisto {
  path: string;
  cenas: number;
  segundos: number;
}

/**
 * O que a página lembra do arquivo do vídeo inteiro: o último em dia que ela viu e se,
 * depois dele, o arquivo saiu de dia (esperando a fila, juntando, junção que falhou).
 */
export interface MemoriaDoArquivo {
  ultimo: ArquivoVisto | null;
  foraDeDia: boolean;
}

/** O efeito de conclusão do vídeo inteiro montado com a página aberta. */
export interface MontagemNaTela {
  /** o arquivo novo: a chave do efeito */
  path: string;
  titulo: string;
  detalhe: string;
}

/**
 * O título e o detalhe do vídeo inteiro montado. Com um arquivo montado antes (duas ou
 * mais cenas), "de novo" e a duração de antes; sem ele (vídeo novo, ou o vídeo era uma
 * cena só, que é o próprio arquivo), "está pronto".
 */
export function textoDaMontagem(
  agora: ArquivoVisto,
  antes: ArquivoVisto | null,
): { titulo: string; detalhe: string } {
  const proximo = " Próximo: assista e baixe no topo da página.";
  const cenas = `Agora com ${agora.cenas} cenas · ${relogio(agora.segundos)}`;
  if (antes && antes.cenas >= 2) {
    return {
      titulo: "O vídeo inteiro foi montado de novo",
      detalhe: `${cenas} (era ${relogio(antes.segundos)}).${proximo}`,
    };
  }
  return { titulo: "O vídeo inteiro está pronto", detalhe: `${cenas}.${proximo}` };
}

/**
 * A junção terminou com a página aberta? Dispara quando o arquivo volta a ficar em dia
 * depois de sair de dia, com um caminho diferente do último em dia que a página viu e com
 * duas ou mais cenas (uma cena só é o próprio arquivo: o efeito é o da cena). `memoria`
 * null = a página acabou de abrir: o arquivo que já estava em dia não é chegada. Devolve a
 * memória nova (a página guarda) e o efeito, quando há.
 */
export function montagemQueChegou(
  memoria: MemoriaDoArquivo | null,
  arquivo: { estado: EstadoDoArquivo; path: string | null; cenas: number; segundos: number },
): { memoria: MemoriaDoArquivo; chegou: MontagemNaTela | null } {
  const emDia: ArquivoVisto | null =
    arquivo.estado === "em_dia" && arquivo.path
      ? { path: arquivo.path, cenas: arquivo.cenas, segundos: arquivo.segundos }
      : null;
  if (!emDia)
    return { memoria: { ultimo: memoria?.ultimo ?? null, foraDeDia: true }, chegou: null };
  const depois = { ultimo: emDia, foraDeDia: false };
  if (!memoria) return { memoria: depois, chegou: null };
  const novo = memoria.foraDeDia && emDia.path !== memoria.ultimo?.path && emDia.cenas >= 2;
  return {
    memoria: depois,
    chegou: novo ? { path: emDia.path, ...textoDaMontagem(emDia, memoria.ultimo) } : null,
  };
}

export interface LimitesDaLinha {
  cenas: number;
  segundos: number;
}

/**
 * Cenas que contam no limite: todas as da linha, menos sugestão (a mesma conta do
 * servidor, LIMITES_DA_LINHA; a que falhou ocupa o lugar até ser refeita).
 */
const cenasQueContam = (linha: LinhaDoTempo | null) =>
  cenasNaOrdem(linha).filter((c) => c.estado !== "sugestao");

/** Segundos do vídeo contando as cenas prontas e as que estão andando. */
export function segundosUsados(linha: LinhaDoTempo | null): number {
  return cenasNaOrdem(linha)
    .filter((c) => c.estado === "pronta" || ATIVAS.has(c.estado))
    .reduce((t, c) => t + (Number.isFinite(c.seg) ? c.seg : 0), 0);
}

/** Por que o "+" está desabilitado; null = dá para acrescentar. */
export function travaDoMais(linha: LinhaDoTempo | null, limites: LimitesDaLinha): string | null {
  if (cenasQueContam(linha).length >= limites.cenas) {
    return `Este vídeo já tem ${limites.cenas} cenas.`;
  }
  const usados = segundosUsados(linha);
  if (usados >= limites.segundos) return `Este vídeo já tem ${relogio(usados)}.`;
  return null;
}

/** Quantos segundos ainda cabem no vídeo. */
export function segundosLivres(linha: LinhaDoTempo | null, limites: LimitesDaLinha): number {
  return Math.max(0, limites.segundos - segundosUsados(linha));
}

/**
 * Quantos segundos cabem na cena refeita: os livres mais os da própria cena, se
 * ela ainda conta (a que parou andando num vídeo parado conta; a que falhou não).
 */
export function segundosLivresParaRefazer(
  linha: LinhaDoTempo | null,
  cenaId: string,
  limites: LimitesDaLinha,
): number {
  const cena = linha?.cenas[cenaId];
  const conta = cena && (cena.estado === "pronta" || ATIVAS.has(cena.estado)) ? cena.seg : 0;
  return Math.max(0, limites.segundos - segundosUsados(linha) + conta);
}

/** A cena nova passaria do tempo máximo do vídeo: o motivo e a maior duração que cabe. */
export function travaDoTempoTotal(
  seg: number,
  livres: number,
  duracoes: readonly number[],
  limites: LimitesDaLinha,
): Impedimento | null {
  if (seg <= livres) return null;
  const cabe = [...duracoes].sort((a, b) => b - a).find((d) => d <= livres);
  return {
    codigo: "passa_do_tempo_do_video",
    motivo: `Com esta cena o vídeo passaria de ${relogio(limites.segundos)}. Cabem mais ${livres} s.`,
    ...(cabe != null ? { conserto: { rotulo: `Usar com ${cabe} s`, muda: { seg: cabe } } } : {}),
  };
}

/**
 * Começar do fim da anterior que não saiu: o servidor recusaria na hora de
 * gerar (sem gastar); a tela avisa antes. null = o começo serve.
 */
export function travaDoComeco(
  pedido: Pick<PedidoDeCena, "inicio">,
  anterior: CenaDaLinha | null,
  numeroDaAnterior: number,
): Impedimento | null {
  if (pedido.inicio !== "anterior" || !anterior) return null;
  if (anterior.estado !== "falhou" && anterior.estado !== "cancelada") return null;
  return {
    codigo: "anterior_nao_saiu",
    motivo: `A cena ${numeroDaAnterior} não ficou pronta: esta cena não tem de onde começar. Refaça a cena ${numeroDaAnterior} ou comece esta só do texto.`,
    conserto: { rotulo: "Usar só do texto", muda: { inicio: "texto" } },
  };
}

/** O pedido em branco da cena N: a partir da cena 2, começa do fim da anterior. */
export function pedidoDaProxima(
  numero: number,
  base: { legenda: boolean; resolucao: string },
  /** a ideia que veio de outra tela (`?brief=`): o texto inicial da cena, inteiro */
  ideia?: string | null,
): PedidoDeCena {
  return {
    ...pedidoEmBranco(base),
    inicio: numero > 1 ? "anterior" : "texto",
    ...(ideia?.trim() ? { pedido: ideia } : {}),
  };
}

// ── lote 3: mexer nas cenas (refazer pronta, versões, ordem, apagar) ────────
// Os campos novos do servidor são lidos aqui, um a um (os nomes podem mudar um
// pouco: o ajuste é de uma linha).

const textoOuNull = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

/** A versão em uso de uma cena que está sendo refeita (o servidor guarda em `em_uso`). */
export interface VersaoEmUso {
  pronta: string | null;
  ultimo_quadro: string | null;
  seg: number | null;
  modelo: string | null;
  pedido: string | null;
  fala: string | null;
}

export function emUsoDaCena(cena: CenaDaLinha | null | undefined): VersaoEmUso | null {
  const e = objeto((cena as unknown as Record<string, unknown> | null)?.em_uso);
  if (!Object.keys(e).length) return null;
  const modelo = typeof e.modelo === "string" ? e.modelo : textoOuNull(objeto(e.modelo).id);
  return {
    pronta: textoOuNull(e.pronta),
    ultimo_quadro: textoOuNull(e.ultimo_quadro),
    seg: typeof e.seg === "number" && Number.isFinite(e.seg) ? e.seg : null,
    modelo,
    pedido: textoOuNull(e.pedido),
    fala: typeof e.fala === "string" ? e.fala : null,
  };
}

/**
 * A cena está sendo refeita: há uma versão em uso (pronta) e a tentativa nova
 * anda. O card mostra a versão em uso com "Refazendo"; o palco toca a versão em
 * uso e o andamento da nova ao lado.
 */
export function estaRefazendo(cena: CenaDaLinha | null | undefined): boolean {
  return Boolean(cena && emUsoDaCena(cena)?.pronta && ATIVAS.has(cena.estado));
}

/** A cena "Vídeo original" de um vídeo que começa com um vídeo do fluxo de hoje. */
export function ehCenaOriginal(cena: CenaDaLinha | null | undefined): boolean {
  return (cena as unknown as { tipo?: unknown } | null)?.tipo === "original";
}

/** A cena não aceita refazer nem versão (a original veio pronta, sem cenas separadas). */
export function cenaBloqueada(cena: CenaDaLinha | null | undefined): boolean {
  return (
    (cena as unknown as { bloqueada?: unknown } | null)?.bloqueada === true || ehCenaOriginal(cena)
  );
}

/** O vídeo original está sendo preparado (copiado no tamanho do vídeo): passo `adotar`. */
export function preparandoOriginal(cena: CenaDaLinha | null | undefined): boolean {
  if (!cena || !ehCenaOriginal(cena) || !ATIVAS.has(cena.estado)) return false;
  const passo = (cena.pendente as { passo?: unknown } | null | undefined)?.passo;
  return passo === "adotar" || !cena.pronta;
}

/**
 * A cena veio de outro vídeo ("Editar na linha do tempo") e anda só no acabamento: o clipe, a
 * fala e a narração são os de lá, nada é gerado; o motor faz a legenda e o tamanho (a mesma
 * regra de `cenaDaConversao` e de `veioDoClassico` no servidor).
 */
export function preparandoParaEdicao(cena: CenaDaLinha | null | undefined): boolean {
  if (!cena || !ATIVAS.has(cena.estado)) return false;
  return Boolean(
    cena.veio_de && cena.clipe && cena.com_fala && !cena.correcao && (cena.tentativa ?? 1) <= 1,
  );
}

/**
 * A cena da conversão esperando a vez (todas nascem em `finalizando` e o motor prepara uma
 * por vez): o número da que vem logo antes na fila; null quando é a vez dela.
 */
export function esperaNaConversao(linha: LinhaDoTempo, cenaId: string): number | null {
  if (!preparandoParaEdicao(linha.cenas[cenaId])) return null;
  const fila = filaDeGeracao(linha);
  const i = fila.findIndex((c) => c.id === cenaId);
  return i > 0 ? numeroDaCena(linha, fila[i - 1].id) : null;
}

/** As cenas que estão no vídeo, na ordem, com o arquivo e a duração de cada uma. */
export function cenasNoVideo(
  linha: LinhaDoTempo | null,
): { id: string; numero: number; path: string | null; seg: number }[] {
  const lista: { id: string; numero: number; path: string | null; seg: number }[] = [];
  cenasNaOrdem(linha).forEach((c, i) => {
    if (c.estado === "pronta") {
      lista.push({ id: c.id, numero: i + 1, path: c.pronta ?? null, seg: c.seg });
      return;
    }
    const emUso = estaRefazendo(c) ? emUsoDaCena(c) : null;
    if (emUso?.pronta) {
      lista.push({ id: c.id, numero: i + 1, path: emUso.pronta, seg: emUso.seg ?? c.seg });
    }
  });
  return lista;
}

/** As versões anteriores que dá para voltar (prontas), com a posição delas em `versoes`. */
export function versoesProntas(
  cena: CenaDaLinha | null | undefined,
): { indice: number; versao: CenaDaLinha }[] {
  const versoes = Array.isArray(cena?.versoes) ? (cena?.versoes ?? []) : [];
  return versoes
    .map((versao, indice) => ({ indice, versao }))
    .filter((x) => x?.versao?.estado === "pronta" && Boolean(x.versao.pronta));
}

/** Pode refazer esta cena agora? O motivo quando não pode (a tela mostra ao lado). */
export function podeRefazer(cena: CenaDaLinha): { pode: true } | { pode: false; motivo: string } {
  if (cenaBloqueada(cena)) {
    return {
      pode: false,
      motivo: "O vídeo original veio pronto e não tem cenas separadas: não dá para refazer.",
    };
  }
  if (estaRefazendo(cena)) return { pode: false, motivo: "A cena já está sendo refeita." };
  return { pode: true };
}

// ── "Mudar um detalhe" da cena pronta ───────────────────────────────────────
// Mais um jeito de criar uma versão nova da mesma cena: o modelo de edição de vídeo
// (scene_v2v) muda só o que a pessoa pede no clipe pronto. O ciclo é o do refazer da
// pronta (a de agora fica até a nova chegar; dá para voltar a ela). Ações no servidor:
// `linha_correcao_opcoes` (os modelos, sem custo) e `linha_corrigir`.

/** O mesmo teto do servidor (MAX_CORRECAO em video-remake/linha.ts). */
export const MUDANCA_MAX = 1000;

/** O motivo que o servidor manda quando falta a conta do Replicate (MSG_SEM_REPLICATE). */
const SEM_CONTA_DO_REPLICATE = "Precisa da sua conta do Replicate.";

/** Nenhum modelo serve só porque falta a conta do Replicate (a tela oferece conectar). */
export function faltaContaDoReplicate(opcoes: readonly OpcaoDeCorrecao[]): boolean {
  return opcoes.length > 0 && opcoes.every((o) => o.motivo === SEM_CONTA_DO_REPLICATE);
}

/** Um modelo de edição para esta cena, como o servidor manda (`linha_correcao_opcoes`). */
export interface OpcaoDeCorrecao {
  model_id: string;
  nome: string;
  /** custo estimado nesta cena; null = sem estimativa */
  usd: number | null;
  disponivel: boolean;
  motivo?: string;
  /** o que o modelo preserva; null sem nota */
  preserva: string | null;
}

/** O pedido de "Mudar um detalhe" gravado na versão (`correcao`); null sem ele. */
export function correcaoDaCena(
  cena: CenaDaLinha | null | undefined,
): { texto: string; model_id: string; nome: string | null } | null {
  const c = objeto((cena as unknown as Record<string, unknown> | null)?.correcao);
  const modelo = textoOuNull(c.model_id);
  if (!modelo) return null;
  return { texto: textoOuNull(c.texto) ?? "", model_id: modelo, nome: textoOuNull(c.nome) };
}

/** Um detalhe da cena pronta está sendo mudado (a refeita em curso veio do "Mudar um detalhe"). */
export function estaMudando(cena: CenaDaLinha | null | undefined): boolean {
  return estaRefazendo(cena) && correcaoDaCena(cena) != null;
}

/** "Detalhe mudado com Kling 4.0" (a versão que veio do "Mudar um detalhe"); null nas outras. */
export function rotuloDaMudanca(
  cena: CenaDaLinha | null | undefined,
  nomeDoModelo: (id: string) => string,
): string | null {
  const c = correcaoDaCena(cena);
  return c ? `Detalhe mudado com ${c.nome ?? nomeDoModelo(c.model_id)}` : null;
}

/**
 * O botão "Mudar um detalhe" aparece? Só na cena pronta que não está sendo refeita. Na
 * cena do vídeo original, só quando o servidor diz que algum modelo serve (`opcoes`).
 */
export function podeMudarDetalhe(
  cena: CenaDaLinha,
  estadoNoPalco: EstadoDoPalco,
  opcoes?: readonly OpcaoDeCorrecao[] | null,
): boolean {
  if (estadoNoPalco !== "pronta" || estaRefazendo(cena)) return false;
  if (cenaBloqueada(cena)) return Boolean(opcoes?.some((o) => o.disponivel));
  return true;
}

/** "R$ 2,70 nesta cena de 5 s" ou "Sem estimativa" (nunca some, nunca zero). */
export function custoDaOpcao(opcao: Pick<OpcaoDeCorrecao, "usd">, seg: number): string {
  return opcao.usd != null && Number.isFinite(opcao.usd) && opcao.usd > 0
    ? `${formatCusto(opcao.usd)} nesta cena de ${seg} s`
    : "Sem estimativa";
}

/** A estimativa antes do botão: do que o valor depende e o teto (sem preço: "sem estimativa"). */
export function estimativaDaMudanca(
  opcao: Pick<OpcaoDeCorrecao, "nome" | "usd"> | null,
  seg: number,
): { depende: string; usd: number | null } | null {
  if (!opcao) return null;
  const usd = opcao.usd != null && Number.isFinite(opcao.usd) && opcao.usd > 0 ? opcao.usd : null;
  return { depende: `${opcao.nome} · ${seg} s · cobrado na sua conta do Replicate`, usd };
}

/** Por que o "Mudar a cena N" não sai ainda; null = pode. */
export function faltaParaMudar(
  texto: string,
  opcao: Pick<OpcaoDeCorrecao, "disponivel" | "motivo"> | null,
): string | null {
  const n = caracteres(texto);
  if ((texto.match(/\p{L}/gu) ?? []).length < 3) return "Escreva o que mudar nesta cena.";
  if (n > MUDANCA_MAX) {
    return `O pedido passou de ${numeroPtBr(MUDANCA_MAX)} caracteres. Encurte o texto.`;
  }
  if (!opcao) return "Escolha o modelo da mudança.";
  if (!opcao.disponivel) return opcao.motivo ?? "Este modelo não serve a esta cena agora.";
  return null;
}

/** O efeito de cancelar a mudança em curso (o diálogo de confirmação). */
export function fraseDoCancelarMudanca(
  numero: number,
  custoUsd: number | null | undefined,
): string {
  const custo =
    custoUsd != null && Number.isFinite(custoUsd) && custoUsd > 0
      ? `A mudança pode custar até ${formatCusto(custoUsd)}; o que o provedor já cobrou pode não voltar.`
      : "O que o provedor já cobrou pode não voltar.";
  return `A mudança para agora e a cena ${numero} continua com a versão de agora. ${custo}`;
}

/** A ordem com a cena um lugar antes (-1) ou depois (+1); null nas pontas. */
export function moverNaOrdem(ordem: readonly string[], id: string, passo: -1 | 1): string[] | null {
  const i = ordem.indexOf(id);
  const j = i + passo;
  if (i < 0 || j < 0 || j >= ordem.length) return null;
  const nova = [...ordem];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
}

/** A ordem com a cena arrastada no lugar da cena onde ela foi solta; null sem mudança. */
export function soltarNaOrdem(
  ordem: readonly string[],
  arrastada: string,
  alvo: string,
): string[] | null {
  const de = ordem.indexOf(arrastada);
  const para = ordem.indexOf(alvo);
  if (de < 0 || para < 0 || de === para) return null;
  const nova = [...ordem];
  const [cena] = nova.splice(de, 1);
  nova.splice(para, 0, cena);
  return nova;
}

/**
 * A cena foi feita para começar no fim de outra (`inicio_de`) que não está mais
 * logo antes dela (depois de mover ou apagar): a frase do aviso; null sem aviso.
 */
export function avisoDoComeco(linha: LinhaDoTempo, cenaId: string): string | null {
  const cena = linha.cenas[cenaId];
  const de = textoOuNull((cena as unknown as { inicio_de?: unknown } | undefined)?.inicio_de);
  if (!cena || cena.inicio !== "anterior" || !de) return null;
  const i = linha.ordem.indexOf(cenaId);
  const antes = i > 0 ? linha.ordem[i - 1] : null;
  if (antes === de) return null;
  const numeroDe = numeroDaCena(linha, de);
  const feitaPara = numeroDe
    ? `Esta cena foi feita para começar no fim da cena ${numeroDe}.`
    : "Esta cena foi feita para começar no fim de uma cena que saiu do vídeo.";
  const agora = antes
    ? ` Agora ela vem depois da cena ${numeroDaCena(linha, antes)}.`
    : " Agora ela é a primeira.";
  return feitaPara + agora;
}

/**
 * O vídeo do fluxo de hoje com que este começa (`config.origem`); null sem origem.
 * `barras`: o original tem outra proporção e entra com faixas para caber no formato.
 */
export function origemDoVideo(job: ComConfig): {
  jobId: string;
  path: string | null;
  codigo: string | null;
  trilha: boolean;
  barras: boolean;
} | null {
  const o = objeto(objeto(job?.config).origem);
  const jobId = textoOuNull(o.job_id);
  if (!jobId) return null;
  return {
    jobId,
    path: textoOuNull(o.path),
    codigo: textoOuNull(o.codigo),
    trilha: o.trilha === true,
    barras: o.barras === true,
  };
}

// ── o app é o relógio (AGENTS.md, "Cron: o app é o relógio") ────────────────
// O trabalho só anda com o app aberto numa aba visível: o batimento
// mora no layout da área logada (src/routes/_app.tsx, useBatimentoDoMotor) e só
// bate com a aba visível (podeBater em src/lib/rotinas.ts). Trocar de tela dentro
// do app mantém o batimento; fechar ou trocar de aba, não.

/** O que a tela diz enquanto espera, sem prometer que anda com o app fechado. */
export function fraseDaEspera(
  oQue: "cena" | "fila" | "juncao" | "original",
  podeEscrever = false,
): string {
  const aberto = "Deixe a Automação de Redes Sociais aberta nesta aba.";
  const usar = podeEscrever
    ? " Você pode usar as outras telas dela e escrever a próxima cena."
    : " Você pode usar as outras telas dela.";
  const espera: Record<typeof oQue, string> = {
    cena: "a cena espera e continua quando você voltar.",
    fila: "a fila espera e continua quando você voltar.",
    juncao: "a junção das cenas espera e continua quando você voltar.",
    original: "o preparo espera e continua quando você voltar.",
  };
  return `${aberto}${usar} Se fechar ou trocar de aba, ${espera[oQue]}`;
}

/**
 * Há quanto tempo o vídeo está sem toque do motor, quando passou de 15 min com
 * a página aberta (a mesma regra do aviso de vídeo parado do Início:
 * `videosParados`, que lê `claimed_at`/`updated_at`); null = não está parado.
 * `andando` = o vídeo tem cena gerando ou junção (a página sabe pelo status).
 */
export function paradaDoVideo(
  job: VideoEmProducao | null | undefined,
  andando: boolean,
  agoraMs: number,
  appAbertoDesdeMs: number,
): string | null {
  if (!job || !andando) return null;
  if (!videosParados([job], agoraMs, appAbertoDesdeMs).length) return null;
  const sinal = ultimoSinalDoMotor(job);
  return sinal == null ? null : haQuanto(sinal, agoraMs);
}

// ── o vídeo inteiro ─────────────────────────────────────────────────────────

/** Segundos do vídeo das cenas: a soma das cenas que estão nele. */
export function segundosDoVideo(linha: LinhaDoTempo | null): number {
  return cenasNoVideo(linha).reduce((t, c) => t + (Number.isFinite(c.seg) ? c.seg : 0), 0);
}

/** "17/11"; null sem data. */
function diaEMes(iso: string | null): string | null {
  const data = iso ? new Date(iso) : null;
  if (!data || Number.isNaN(data.getTime())) return null;
  return `${String(data.getDate()).padStart(2, "0")}/${String(data.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * O relato da edição sob o palco, com a versão editada tocando: a primeira frase do que
 * o Claude da pessoa disse que fez ("Ver tudo" abre o resto) e o que ficou de fora, que
 * fica sempre à vista (V-AB9A, 17/11/2026: o Claude tirou a cena final e só o relato
 * dizia; a pessoa achou que o produto mandou o vídeo errado).
 */
export interface RelatoDaEdicao {
  /** a primeira frase do relato; null sem relato */
  resumo: string | null;
  /** o relato inteiro, só quando passa da primeira frase ("Ver tudo") */
  inteiro: string | null;
  /** o que ficou de fora, uma frase por item */
  deFora: string[];
}

/** O que a tela lê de uma edição pronta (useVideoEditVersions). */
export interface EdicaoComRelato {
  /** `analysis.pedido`: no pedido colado no Claude, é o relato que ele mandou na entrega */
  relato?: unknown;
  /** `analysis.request`: com pedido da tela, `analysis.pedido` é o texto da pessoa, não do Claude */
  pedido_da_tela?: unknown;
  /** `plan.dropped` */
  ficou_de_fora?: unknown;
}

/** Tamanho máximo do relato na tela (o servidor guarda até 2000). */
export const RELATO_MAX = 1500;
const RESUMO_MAX = 180;
const DE_FORA_MAX = 8;
const ITEM_DE_FORA_MAX = 200;

/** Texto do Claude, limpo: sem caractere de controle, espaços simples, linhas preservadas. */
function textoLimpo(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  const limpo = v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ")
    .split("\n")
    .map((linha) => linha.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return cortaNaPalavra(limpo, max);
}

function cortaNaPalavra(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  const corte = texto.slice(0, max - 1);
  const espaco = corte.lastIndexOf(" ");
  return `${(espaco > max / 2 ? corte.slice(0, espaco) : corte).trimEnd()}…`;
}

/** A primeira frase da primeira linha, sem marcador de lista na frente. */
function primeiraFrase(texto: string): string {
  const linha = (texto.split("\n")[0] ?? "").replace(/^[-•*–]\s+/, "");
  const frase = /^(.+?[.!?…])(?=\s|$)/.exec(linha)?.[1] ?? linha;
  return cortaNaPalavra(frase, RESUMO_MAX);
}

const comPonto = (frase: string) => (/[.!?…]$/.test(frase) ? frase : `${frase}.`);

/** null = nada a mostrar (sem relato do Claude e nada de fora). */
export function relatoDaEdicao(edicao: EdicaoComRelato | null | undefined): RelatoDaEdicao | null {
  if (!edicao) return null;
  const doClaude = textoOuNull(edicao.pedido_da_tela) ? "" : textoLimpo(edicao.relato, RELATO_MAX);
  const resumo = doClaude ? primeiraFrase(doClaude) : null;
  const deFora = [
    ...new Set(
      (Array.isArray(edicao.ficou_de_fora) ? edicao.ficou_de_fora : [])
        .map((item) => textoLimpo(item, ITEM_DE_FORA_MAX).replace(/\n/g, " "))
        .filter(Boolean)
        .map(comPonto),
    ),
  ].slice(0, DE_FORA_MAX);
  if (!resumo && !deFora.length) return null;
  const inteiro = doClaude && doClaude.replace(/^[-•*–]\s+/, "") !== resumo ? doClaude : null;
  return { resumo, inteiro, deFora };
}

// ── versões do vídeo (20/11/2026, pedido do Samuel: "tem que ser por versões") ─
// Todo arquivo do vídeo inteiro que já existiu é uma versão: cada montagem das cenas
// (`linha.montagens`, e o arquivo de antes dessa lista) e cada edição pronta do Claude da
// pessoa (`video_edits`, que parte de uma montagem: `source_path`). Uma fica em uso: é a que
// baixa e publica (`artifacts.final`, ou a edição em dia sobre ele). Tocar numa versão só a
// mostra; "Usar a versão N" a põe em uso (`linha_usar_versao`, sem custo).

export interface VersaoDoVideo {
  /** "m:<arquivo>" ou "e:<edição>" */
  chave: string;
  tipo: "montagem" | "claude";
  /** 1 = a mais antiga */
  numero: number;
  /** o arquivo que toca */
  path: string;
  editId: string | null;
  /** na edição: a montagem de onde ela partiu */
  base: string | null;
  /** quando ficou pronta (ISO); null = não se sabe */
  em: string | null;
  /** o que esta versão tem de diferente, numa frase */
  oQue: string;
  /** as cenas desta montagem (ou da montagem da edição), na ordem; null = não guardadas */
  cenas: string[] | null;
  relato: RelatoDaEdicao | null;
  emUso: boolean;
}

/** Uma edição pronta como a tela lê (useVideoEditVersions). */
export interface EdicaoPronta extends EdicaoComRelato {
  id: string;
  output_path: string;
  source_path?: string | null;
  created_at: string;
  /** a entrega (a edição pronta não muda depois): ordena a versão pela hora em que chegou */
  updated_at?: string | null;
}

type MontagemLida = {
  path: string;
  de: string[] | null;
  prontas: string[] | null;
  em: string | null;
};

const tempoDe = (iso: string | null) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};

function quantas(n: number, uma: string, varias: string): string {
  return n === 1 ? uma : `${n} ${varias}`;
}

/** O que a montagem mudou frente à anterior com as cenas guardadas. */
function oQueMudou(atual: MontagemLida, anterior: MontagemLida | null): string {
  if (!atual.de) return "Montagem das cenas";
  if (!anterior?.de) return anterior ? "Montagem das cenas" : "Primeira montagem das cenas";
  const antes = new Set(anterior.de);
  const agora = new Set(atual.de);
  const entraram = atual.de.filter((id) => !antes.has(id)).length;
  const sairam = anterior.de.filter((id) => !agora.has(id)).length;
  if (entraram && sairam) return "Cenas trocadas";
  if (entraram) return quantas(entraram, "Cena acrescentada", "cenas acrescentadas");
  if (sairam) return quantas(sairam, "Cena apagada", "cenas apagadas");
  if (atual.de.some((id, i) => id !== anterior.de?.[i])) return "Cenas em outra ordem";
  const refeitas = atual.de.filter(
    (id, i) => atual.prontas?.[i] !== anterior.prontas?.[anterior.de?.indexOf(id) ?? -1],
  ).length;
  return refeitas
    ? quantas(refeitas, "Cena refeita ou corrigida", "cenas refeitas ou corrigidas")
    : "Montagem das cenas";
}

/**
 * As versões do vídeo inteiro, da mais antiga (1) para a mais nova, com a em uso marcada.
 * Montagem sem data (a de antes da lista de versões) fica logo antes da primeira edição feita
 * sobre ela; sem nenhuma, no começo.
 */
export function versoesDoVideo(
  linha: LinhaDoTempo | null,
  artifacts: unknown,
  edicoes: readonly EdicaoPronta[] | null | undefined,
): VersaoDoVideo[] {
  const a = objeto(artifacts);
  const montagens = new Map<string, MontagemLida>();
  for (const m of linha?.montagens ?? []) {
    if (m?.path) montagens.set(m.path, { path: m.path, de: m.de, prontas: m.prontas, em: m.em });
  }
  const somar = (path: string | null, de: string[] | null, em: string | null) => {
    if (path && !montagens.has(path)) montagens.set(path, { path, de, prontas: null, em });
  };
  const finalDaLinha = linha?.final ?? null;
  somar(
    finalDaLinha?.path ?? null,
    finalDaLinha?.de.length ? [...finalDaLinha.de] : null,
    finalDaLinha?.em ?? null,
  );
  somar(textoOuNull(a.final), null, null);
  const prontasDoClaude = (edicoes ?? []).filter((e) => e?.id && e.output_path);
  for (const e of prontasDoClaude) somar(textoOuNull(e.source_path), null, null);

  // montagem sem data: logo antes da primeira edição feita sobre ela
  const quando = new Map<string, number>();
  for (const m of montagens.values()) {
    const t =
      tempoDe(m.em) ??
      Math.min(
        ...prontasDoClaude
          .filter((e) => e.source_path === m.path)
          .map((e) => (tempoDe(e.created_at) ?? Infinity) - 1),
      );
    quando.set(m.path, Number.isFinite(t) ? t : 0);
  }

  type Item = { t: number; ordem: number; v: Omit<VersaoDoVideo, "numero" | "emUso"> };
  const itens: Item[] = [];
  const emOrdem = [...montagens.values()].sort(
    (x, y) => (quando.get(x.path) ?? 0) - (quando.get(y.path) ?? 0),
  );
  emOrdem.forEach((m, i) => {
    itens.push({
      t: quando.get(m.path) ?? 0,
      ordem: 0,
      v: {
        chave: `m:${m.path}`,
        tipo: "montagem",
        path: m.path,
        editId: null,
        base: null,
        em: m.em,
        oQue: oQueMudou(m, i > 0 ? emOrdem[i - 1] : null),
        cenas: m.de,
        relato: null,
      },
    });
  });
  for (const e of prontasDoClaude) {
    const relato = relatoDaEdicao(e);
    const base = textoOuNull(e.source_path);
    const pedido = textoOuNull(e.pedido_da_tela);
    const chegou = e.updated_at ?? e.created_at;
    itens.push({
      t: tempoDe(chegou) ?? 0,
      ordem: 1,
      v: {
        chave: `e:${e.id}`,
        tipo: "claude",
        path: e.output_path,
        editId: e.id,
        base,
        em: chegou,
        oQue:
          relato?.resumo ?? (pedido ? cortaNaPalavra(pedido, RESUMO_MAX) : "Edição do seu Claude"),
        cenas: base ? (montagens.get(base)?.de ?? null) : null,
        relato,
      },
    });
  }
  itens.sort((x, y) => x.t - y.t || x.ordem - y.ordem);

  const editado = objeto(a.edited);
  const editadaEmUso = editedIsCurrent({
    final: textoOuNull(a.final) ?? undefined,
    edited: {
      path: textoOuNull(editado.path) ?? undefined,
      source_final: textoOuNull(editado.source_final) ?? undefined,
    },
    final_rebuilding: a.final_rebuilding,
  })
    ? textoOuNull(editado.edit_id)
    : null;
  const emUso = editadaEmUso ? `e:${editadaEmUso}` : `m:${textoOuNull(a.final) ?? ""}`;
  return itens.map((item, i) => ({ ...item.v, numero: i + 1, emUso: item.v.chave === emUso }));
}

/** A edição que está em uso agora e ainda não chegou na lista (a tela relê as edições). */
export function edicaoEmUsoFora(artifacts: unknown, versoes: readonly VersaoDoVideo[]): boolean {
  const a = objeto(artifacts);
  const editado = objeto(a.edited);
  const id = textoOuNull(editado.edit_id);
  return Boolean(id && editado.source_final === a.final && !versoes.some((v) => v.editId === id));
}

/** "19/11 às 21:37"; null sem data. */
export function quandoDaVersao(iso: string | null): string | null {
  const t = tempoDe(iso);
  if (t == null) return null;
  const d = new Date(t);
  const hora = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${diaEMes(iso)} às ${hora}`;
}

/** O título da versão: "Versão 3 · Edição do seu Claude". */
export function tituloDaVersao(v: Pick<VersaoDoVideo, "numero" | "tipo">): string {
  return `Versão ${v.numero} · ${v.tipo === "claude" ? "Edição do seu Claude" : "Montagem das cenas"}`;
}

/** Antes de mexer nas cenas com a edição do Claude em uso: o que acontece com ela. */
export function avisoDaVersaoEmUso(emUso: Pick<VersaoDoVideo, "numero"> | null): string {
  const qual = emUso
    ? `A versão ${emUso.numero}, a edição do seu Claude,`
    : "A edição do seu Claude";
  return `O vídeo é montado de novo com as cenas como ficarem, numa versão nova sem a edição do Claude (cerca de 2 min, menos de 1 centavo de dólar). ${qual} fica na lista de versões: você pode voltar a ela quando quiser.`;
}

/**
 * O "Baixar" do topo: a versão que está na tela (a tocada na lista, ou a em uso com o arquivo
 * em dia), com o número dela no nome; sem versões (uma só), o arquivo de sempre.
 */
export function baixarDaVersao(
  naTela: VersaoDoVideo | null,
  mostraVersoes: boolean,
  arquivo: { estado: EstadoDoArquivo; path: string | null },
  codigo: string,
): { path: string | null; nome: string; rotulo: string } {
  if (naTela && mostraVersoes) {
    return {
      path: naTela.path,
      nome: `${codigo}-versao-${naTela.numero}.mp4`,
      rotulo: `Baixar a versão ${naTela.numero}`,
    };
  }
  return {
    path: arquivo.estado === "em_dia" ? arquivo.path : null,
    nome: `${codigo}.mp4`,
    rotulo: "Baixar",
  };
}
