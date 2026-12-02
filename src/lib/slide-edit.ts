// ---------------------------------------------------------------------------
// Regras de tela da edição por slide e do bloco Fotos da peça (lógica pura).
// Quem edita o slide é a IA de Texto de Ajustes › IA, pelo servidor, na hora
// (edge edit-slide): texto, foto, layout e elementos de design, tudo pelo campo
// "O que mudar neste slide" (decisão de 12/11/2026). O bloco Fotos ficou só com
// a primeira geração (slides com lugar de foto e ainda sem foto) e o "Tentar de
// novo". Peça aprovada ou publicada só muda com administrador: a mesma regra do
// servidor (papel.ts › STATUS_SO_ADMIN) e do gatilho do banco.
// ---------------------------------------------------------------------------

import { FIQUE_ATE_O_FIM, imagensEmTodos } from "@/lib/inteiro";

import { CHAMADAS_DE_TEXTO_DA_EDICAO } from "../../supabase/functions/_shared/slide-camadas";

/** Status em que só administrador altera a peça (igual a STATUS_SO_ADMIN no servidor). */
export const STATUS_SO_ADMIN: readonly string[] = ["approved", "published"];

export type AcessoAoSlide = "editar" | "so-admin";

export function acessoAoSlide(status: string, isAdmin: boolean): AcessoAoSlide {
  return STATUS_SO_ADMIN.includes(status) && !isAdmin ? "so-admin" : "editar";
}

export function avisoSoAdmin(status: string): string {
  return status === "published"
    ? "Peça publicada: só um administrador altera."
    : "Peça aprovada: só um administrador altera.";
}

/** O slide saiu de um modelo de referência (guarda a planta)? */
export function slideDeModelo(slide: unknown): boolean {
  const ref = (slide as { reference?: { plan?: { blocos?: unknown } } } | null)?.reference;
  return Array.isArray(ref?.plan?.blocos);
}

export interface EstadoDoLote {
  status?: "running" | "done" | "error";
}

/**
 * O lote de fotos acabou de terminar? Só a passagem de "running" para "done" ou
 * "error" conta: abrir a tela com o lote já pronto não dispara o aviso de fim.
 */
export function fimDoLote(
  antes: EstadoDoLote | undefined | null,
  agora: EstadoDoLote | undefined | null,
): "ok" | "com-falha" | null {
  if (antes?.status !== "running") return null;
  if (agora?.status === "done") return "ok";
  if (agora?.status === "error") return "com-falha";
  return null;
}

/**
 * Lote de fotos parado: ainda "running" depois do prazo em que o servidor deixa outro
 * lote assumir (claim_slide_images_batch, 10 minutos desde o começo; o mesmo de
 * LOTE_PARADO_MS em _shared/fotos-automaticas.ts). A função cai sem gravar falha
 * (limite de CPU, 15/11/2026) e a tela ficava em "Criando fotos (4/6)" para sempre.
 */
export const LOTE_PARADO_MS = 10 * 60_000;

export function loteParado(
  job: { status?: string; started_at?: string } | null | undefined,
  agora: number,
): boolean {
  if (job?.status !== "running" || !job.started_at) return false;
  const inicio = Date.parse(job.started_at);
  return Number.isFinite(inicio) && agora - inicio > LOTE_PARADO_MS;
}

export interface BotaoDoLote {
  /** carrossel no layout editorial */
  editorial: boolean;
  isCarousel: boolean;
  /** peça feita de modelo de referência */
  deModelo: boolean;
  /** quantos slides com lugar de foto ainda estão sem foto (o que o lote vai gerar) */
  faltam: number;
  gerando: boolean;
}

/**
 * Rótulo do botão do bloco Fotos, no gerúndio enquanto o lote roda. Só a
 * primeira geração: trocar a foto de um slide é pedido em "O que mudar neste slide".
 */
export function rotuloDoLote(b: BotaoDoLote): string {
  const soCapa = b.isCarousel && !b.editorial && !b.deModelo;
  if (b.gerando) return soCapa ? "Gerando capa…" : "Gerando fotos…";
  if (soCapa) return "Gerar arte da capa";
  return b.faltam === 1 ? "Gerar a foto que falta" : `Gerar fotos (${b.faltam})`;
}

/** Dos slides que levam foto, os que ainda não têm (a primeira geração do lote). */
export function slidesSemFoto(
  slides: Array<{ index: number; image_path?: string | null }>,
  alvo: number[] | null,
): number[] {
  return slides
    .filter((s) => (alvo ? alvo.includes(s.index) : true) && !s.image_path)
    .map((s) => s.index)
    .sort((a, b) => a - b);
}

const FALA_DE_FOTO = /\b(fotos?|image[mn]s?|fotografias?|retratos?|cena)\b/i;

/**
 * O pedido fala de foto? Então a linha de custo da imagem aparece junto da de
 * texto antes do clique (a foto nova sai pela IA de Imagem de Ajustes › IA).
 */
export function pedeFoto(pedido: string): boolean {
  return FALA_DE_FOTO.test(pedido);
}

export interface ExplicacaoDasFotos {
  isCarousel: boolean;
  editorial: boolean;
  deModelo: boolean;
}

/** O que o bloco Fotos explica, conforme o tipo da peça. */
export function explicacaoDasFotos(e: ExplicacaoDasFotos): string {
  if (e.deModelo) {
    return "Cada foto é criada para o seu slide, a partir do pedido da peça, no lugar de foto do modelo. O layout e os textos vêm do modelo. Para trocar a foto ou mudar o desenho de um slide, peça em “O que mudar neste slide”.";
  }
  if (e.isCarousel && e.editorial) {
    return "A capa e os slides marcados com foto recebem uma foto criada para eles; a manchete e o texto vêm do layout da marca. Para trocar ou pôr foto num slide, peça em “O que mudar neste slide”.";
  }
  if (e.isCarousel) {
    return "A capa é gerada como arte completa, com a manchete dentro da imagem. Para trocar ou pôr foto num slide, peça em “O que mudar neste slide”.";
  }
  return "Fundo de marca: cores da marca e a foto abaixo do texto. Foto de fundo: a foto ocupa o card inteiro. Para trocar a foto de um card, peça em “O que mudar neste slide”.";
}

/**
 * Slides de peça de modelo que têm lugar de foto na planta (só neles a foto
 * aparece). Os outros slides do modelo não levam foto: gerar ali é gastar com
 * uma imagem que o slide não mostra.
 */
export function indicesComLugarDeFoto(
  slides: Array<{ index: number; visual?: string; reference?: unknown }>,
): number[] {
  return slides
    .filter((s) => slideDeModelo(s) && s.visual === "photo")
    .map((s) => s.index)
    .sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// A IA enxerga, conferência antes/depois e "Todos os slides" (13/11/2026).
// ---------------------------------------------------------------------------

/** O que a IA recebeu para ver neste pedido (resposta `viu` do edit-slide). */
export interface OQueAIaViu {
  slide: boolean;
  original: boolean;
  imagens: number;
}

/** Uma linha dizendo o que a IA viu; null quando ela não viu imagem nenhuma. */
export function fraseDoQueAIaViu(viu: OQueAIaViu | null | undefined): string | null {
  if (!viu) return null;
  const partes = [
    viu.slide ? "o slide" : "",
    viu.original ? "o modelo original" : "",
    viu.imagens === 1 ? "1 imagem sua" : viu.imagens > 1 ? `${viu.imagens} imagens suas` : "",
  ].filter(Boolean);
  if (!partes.length) return null;
  const lista =
    partes.length === 1
      ? partes[0]
      : `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
  return `A IA viu ${lista}.`;
}

export interface ErroDoSlide {
  /** a frase do que houve, já na língua da tela */
  texto: string;
  /** o que fazer agora */
  proximo: string;
  /** leva a Ajustes › IA (modelo que não lê imagem, modelo de imagem que não parte de foto) */
  ajustesIa: boolean;
}

/**
 * Erro do edit-slide com o próximo passo. `mensagem` já vem em português (do
 * servidor, por humanizeError); aqui entra só o que fazer, pelo código.
 */
export function erroDoSlide(mensagem: string, code: string | null | undefined): ErroDoSlide {
  const texto = mensagem.trim() || "Não deu para editar o slide.";
  switch (code) {
    case "invalid_config":
      return { texto, proximo: "Troque a IA em Ajustes › IA e aplique de novo.", ajustesIa: true };
    case "too_large":
      return {
        texto,
        proximo: "Tire a imagem do pedido ou use uma menor e aplique de novo.",
        ajustesIa: false,
      };
    case "invalid_input":
      return {
        texto,
        proximo: "Confira o pedido e as imagens e aplique de novo.",
        ajustesIa: false,
      };
    case "fora_do_alcance":
      return {
        texto,
        proximo: /modelo de imagem/i.test(texto)
          ? "Troque a IA de Imagem em Ajustes › IA ou peça outra mudança."
          : "Peça de outro jeito ou mude outra coisa neste slide.",
        ajustesIa: /modelo de imagem/i.test(texto),
      };
    case "invalid_edit": {
      // texto que não cabe numa linha: a frase do servidor já termina com o próximo
      // passo (slide-design.ts, PROXIMO_DA_LINHA); aqui ele sai do texto e vira o
      // próximo passo da tela, para não aparecerem dois
      const linha = / ?Encurte o texto ou peça uma caixa mais larga\.$/;
      if (linha.test(texto)) {
        return {
          texto: texto.replace(linha, ""),
          proximo: "Encurte o texto ou peça uma caixa mais larga.",
          ajustesIa: false,
        };
      }
      return {
        texto,
        proximo: "Escreva o pedido de outro jeito e aplique de novo.",
        ajustesIa: false,
      };
    }
    case "busy":
    case "rate_limited":
    case "rate_limit_unavailable":
      return { texto, proximo: "Espere um pouco e aplique de novo.", ajustesIa: false };
    default:
      return { texto, proximo: "Tente aplicar de novo.", ajustesIa: false };
  }
}

/** O desfecho da conferência antes/depois, como a tela mostra. */
export type Conferencia =
  | { estado: "feito" }
  | { estado: "corrigido" }
  | { estado: "faltou"; falta: string }
  /** a conferência não rodou (rede, modelo sem visão, limite): o resultado aplicado fica */
  | { estado: "sem-conferencia" };

export function lerConferencia(
  resposta: { atendido?: boolean; corrigiu?: boolean; falta?: string } | null | undefined,
): Conferencia {
  if (!resposta) return { estado: "sem-conferencia" };
  if (resposta.corrigiu) return { estado: "corrigido" };
  const falta = (resposta.falta ?? "").trim();
  if (resposta.atendido === false && falta) return { estado: "faltou", falta };
  return { estado: "feito" };
}

/** A frase final do pedido: "Feito: …" ou "Ficou faltando: …". */
export function fraseFinal(
  conferencia: Conferencia | null,
  resumo: string | undefined,
  Unidade: string,
): string {
  if (conferencia?.estado === "faltou") {
    return `Ficou faltando: ${conferencia.falta.replace(/[.\s]+$/, "")}.`;
  }
  const oQue = (resumo ?? "").trim();
  return oQue ? `Feito: ${oQue.replace(/[.\s]+$/, "")}.` : `${Unidade} atualizado.`;
}

// ── "Todos os slides": o mesmo pedido, slide a slide ────────────────────────

export interface ResultadoNoSlide {
  index: number;
  estado: "mudou" | "de-fora" | "falhou";
  /** por que ficou de fora ou falhou (frase de tela) */
  motivo?: string;
  resumo?: string;
  gerarFoto?: boolean;
  conferir?: string[];
}

/** Erros que param a rodada: o próximo slide falharia igual. */
const PARA_A_RODADA = new Set([
  "rate_limited",
  "rate_limit_unavailable",
  "credits_exhausted",
  "invalid_config",
  "forbidden",
  "unauthorized",
  "needs_confirm",
  "busy",
  "too_large",
  "invalid_input",
]);
/**
 * O pedido não cabe neste slide: fica de fora e a rodada segue. `inteiro_nao_entrou`
 * é da tela: o slide é imagem e a imagem nova não entrou (o slide ficou como estava).
 */
const DE_FORA = new Set([
  "fora_do_alcance",
  "invalid_edit",
  "foto_indisponivel",
  "not_found",
  "inteiro_nao_entrou",
]);

export interface RodadaEmTodos {
  resultados: ResultadoNoSlide[];
  /** a pessoa cancelou o restante */
  cancelada: boolean;
  /** a rodada parou num erro que valeria para os próximos (frase de tela) */
  parouPor: string | null;
}

/**
 * Aplica o pedido em cada slide, em sequência. `editar` lança um erro com
 * `code` quando o servidor recusa; `cancelado` é lido antes de cada slide.
 */
export async function rodarEmTodos(entrada: {
  indices: number[];
  editar: (
    index: number,
  ) => Promise<{ resumo?: string; gerar_foto?: boolean; conferir?: string[] }>;
  cancelado: () => boolean;
  aoAndar?: (feitos: number, resultados: ResultadoNoSlide[]) => void;
}): Promise<RodadaEmTodos> {
  const resultados: ResultadoNoSlide[] = [];
  for (const [posicao, index] of entrada.indices.entries()) {
    if (entrada.cancelado()) return { resultados, cancelada: true, parouPor: null };
    entrada.aoAndar?.(posicao, resultados);
    try {
      const r = await entrada.editar(index);
      resultados.push({
        index,
        estado: "mudou",
        resumo: r.resumo,
        gerarFoto: r.gerar_foto === true,
        conferir: r.conferir ?? [],
      });
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      const code = (e as { code?: string | null } | null)?.code ?? null;
      if (code && DE_FORA.has(code)) {
        resultados.push({ index, estado: "de-fora", motivo });
        continue;
      }
      resultados.push({ index, estado: "falhou", motivo });
      if (!code || PARA_A_RODADA.has(code))
        return { resultados, cancelada: false, parouPor: motivo };
    }
  }
  entrada.aoAndar?.(entrada.indices.length, resultados);
  return { resultados, cancelada: false, parouPor: null };
}

const lista = (indices: number[]) => {
  const n = indices.map((i) => String(i + 1));
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} e ${n[n.length - 1]}`;
};

export interface ResumoDaRodada {
  /** "7 de 11 slides mudaram." */
  titulo: string;
  /** uma linha por motivo: "Slides 2 e 5 ficaram de fora: …" */
  linhas: string[];
  mudaram: number[];
  fotos: number[];
  conferir: string[];
}

/** O que a rodada fez, em frases: quantos mudaram, quais ficaram de fora e por quê. */
export function resumoDaRodada(
  rodada: RodadaEmTodos,
  total: number,
  unidade: string,
): ResumoDaRodada {
  const mudaram = rodada.resultados.filter((r) => r.estado === "mudou").map((r) => r.index);
  const plural = unidade === "quadro" ? "quadros" : "slides";
  const titulo =
    mudaram.length === 0
      ? `Nenhum ${unidade} mudou.`
      : mudaram.length === total
        ? `Os ${total} ${plural} mudaram.`
        : `${mudaram.length} de ${total} ${plural} ${mudaram.length === 1 ? "mudou" : "mudaram"}.`;
  // agrupa pelo motivo: o mesmo "não cabe" em vários slides vira uma linha só
  const porMotivo = new Map<string, number[]>();
  for (const r of rodada.resultados) {
    if (r.estado === "mudou") continue;
    const motivo = (r.motivo ?? "não deu para aplicar").replace(/[.\s]+$/, "");
    porMotivo.set(motivo, [...(porMotivo.get(motivo) ?? []), r.index]);
  }
  const Nome = unidade === "quadro" ? "Quadro" : "Slide";
  const linhas = [...porMotivo.entries()].map(([motivo, indices]) =>
    indices.length === 1
      ? `${Nome} ${lista(indices)} ficou de fora: ${motivo}.`
      : `${Nome}s ${lista(indices)} ficaram de fora: ${motivo}.`,
  );
  const vistos = new Set(rodada.resultados.map((r) => r.index));
  const restantes = total - vistos.size;
  if (rodada.cancelada && restantes > 0) {
    linhas.push(
      `Você cancelou: ${restantes === 1 ? `1 ${unidade} não foi pedido` : `${restantes} ${plural} não foram pedidos`}.`,
    );
  } else if (rodada.parouPor && restantes > 0) {
    linhas.push(
      `A rodada parou aí: ${restantes === 1 ? `1 ${unidade} não foi pedido` : `${restantes} ${plural} não foram pedidos`}.`,
    );
  }
  return {
    titulo,
    linhas,
    mudaram,
    fotos: rodada.resultados.filter((r) => r.gerarFoto).map((r) => r.index),
    conferir: [...new Set(rodada.resultados.flatMap((r) => r.conferir ?? []))],
  };
}

/** Quem cobra quando a IA é pela chave da pessoa. */
const CONTA_DO_PROVEDOR: Record<string, string> = {
  openai: "a sua conta da OpenAI",
  anthropic: "a sua conta da Anthropic",
  xai: "a sua conta da xAI",
};

/** A IA é paga pela chave da pessoa (e não a inclusa)? */
export const iaPelaChave = (driver: string | undefined) =>
  Boolean(driver && driver in CONTA_DO_PROVEDOR);

/**
 * Por onde o pedido de texto passa, para contar as chamadas:
 * - "editorial": slide sem desenho em camadas (a edição e a conferência);
 * - "desenho": slide de modelo com desenho em camadas (a edição e a correção da
 *   conferência pedem o desenho de novo, cada um com até 2 tentativas);
 * - "imagem": slide que é uma imagem só e a IA de Imagem que muda imagem (só a
 *   edição na IA de Texto; a imagem nova é conferida pela visão inclusa).
 */
export type CaminhoDoTexto = "editorial" | "desenho" | "imagem";

/**
 * O caminho de um slide (a mesma regra do servidor): imagem que vale com a IA de
 * Imagem que muda imagem vai para a imagem; com desenho em camadas guardado
 * (`adapted_content.camadas[índice]`), a edição pede o desenho de novo.
 */
export function caminhoDoTexto(p: {
  temDesenho: boolean;
  imagemVale: boolean;
  imagemCria: boolean;
}): CaminhoDoTexto {
  if (p.imagemVale && p.imagemCria) return "imagem";
  return p.temDesenho ? "desenho" : "editorial";
}

const T = CHAMADAS_DE_TEXTO_DA_EDICAO;

/**
 * Teto de chamadas à IA de Texto, somado dos passos do servidor
 * (CHAMADAS_DE_TEXTO_DA_EDICAO, conferido no código por edit-slide/chamadas_test.ts):
 * - um slide: a edição (2: o pedido e a nova tentativa) + a conferência (1); com
 *   desenho, o desenho novo (2) e, se a conferência corrigir, outro desenho (2);
 * - todos os slides, por slide: a edição (2) e, com desenho, o desenho novo (2),
 *   sem conferência;
 * - foto nova: o preparo (1 por lote) OU a conferência da foto (até 2); não somam.
 */
export const tetoDeTexto = {
  umSlide: (caminho: CaminhoDoTexto) =>
    caminho === "imagem"
      ? T.edicao
      : T.edicao + T.conferencia + (caminho === "desenho" ? 2 * T.desenho : 0),
  porSlideEmTodos: (caminho: CaminhoDoTexto) => T.edicao + (caminho === "desenho" ? T.desenho : 0),
  fotoNova: Math.max(T.conferenciaDaFoto, T.preparoDasFotos),
  fotosEmTodos: T.preparoDasFotos,
  desenhoPorSlide: T.desenho,
} as const;

/**
 * Dito antes do clique quando alguma IA é pela chave da pessoa: quantas chamadas
 * um pedido pode usar, no pior caso. Nunca menos do que gasta (tetoDeTexto).
 *
 * IA de Imagem, por foto: até 4. Peça de modelo: a foto (1), outra se vier com
 * tarja (1), outra se não mostrar a cena (1) e a tarja dela (1). Foto criada a
 * partir de outra: a foto e a tarja (2) e a segunda tentativa pedida pela tela,
 * com a tarja dela (2). Layout editorial: 1, ou 2 a partir de outra. Peça de
 * modelo que ainda não tem a arte de fundo cria a arte junto com as fotos: até 4
 * a cada lote (duas tentativas, cada uma com a tarja).
 *
 * null com as duas IAs inclusas.
 */
export function avisoDeChamadas(
  driver: string | undefined,
  alcance: "este" | "todos",
  imagemDriver?: string,
  caminho: CaminhoDoTexto = "editorial",
): string | null {
  const texto = iaPelaChave(driver);
  const imagem = iaPelaChave(imagemDriver);
  if (!texto && !imagem) return null;
  const fundo =
    "Peça de modelo ainda sem arte de fundo: até mais 4 cada vez que as fotos são criadas.";
  if (alcance === "todos") {
    const porSlide = tetoDeTexto.porSlideEmTodos(caminho);
    return [
      texto
        ? caminho === "desenho"
          ? `Com a sua chave, o pedido usa até ${porSlide} chamadas à IA de Texto por slide: a edição e uma nova tentativa se preciso, e o desenho novo do slide (até ${tetoDeTexto.desenhoPorSlide}). Se houver foto nova, mais ${tetoDeTexto.fotosEmTodos} para preparar as fotos.`
          : `Com a sua chave, o pedido usa até ${porSlide} chamadas à IA de Texto por slide: a edição e, se preciso, uma nova tentativa. Se houver foto nova, mais ${tetoDeTexto.fotosEmTodos} para preparar as fotos.`
        : "",
      imagem
        ? `Cada foto nova usa até 4 chamadas à IA de Imagem, na sua chave: a foto e novas tentativas quando ela vem com faixas ou não mostra o pedido. ${fundo}`
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const total = tetoDeTexto.umSlide(caminho);
  const foto = `Se o pedido criar foto nova, até mais ${tetoDeTexto.fotoNova}: o preparo ou a conferência da foto.`;
  return [
    texto
      ? caminho === "imagem"
        ? `Com a sua chave, cada pedido usa até ${total} chamadas à IA de Texto: a edição e uma nova tentativa se preciso.`
        : caminho === "desenho"
          ? `Com a sua chave, cada pedido usa até ${total} chamadas à IA de Texto: a edição e uma nova tentativa, o desenho novo do slide (até ${tetoDeTexto.desenhoPorSlide}), a conferência e, se ela corrigir, outro desenho (até ${tetoDeTexto.desenhoPorSlide}). ${foto}`
          : `Com a sua chave, cada pedido usa até ${total} chamadas à IA de Texto: a edição, uma nova tentativa se preciso e a conferência. ${foto}`
      : "",
    imagem
      ? `Foto nova: até 4 chamadas à IA de Imagem, na sua chave: a foto e novas tentativas quando ela vem com faixas ou não fica como pedido. ${fundo}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * "Desenhar de novo" (o desenho em camadas dos slides de modelo): até
 * tetoDeTexto.desenhoPorSlide chamadas à IA de Texto por slide. `slides` = quantos
 * vão ser desenhados (null = não se sabe ainda: a frase diz por slide). null com a
 * IA de Texto inclusa.
 */
export function avisoDoDesenhoDeNovo(
  driver: string | undefined,
  slides: number | null,
): string | null {
  if (!iaPelaChave(driver)) return null;
  const por = tetoDeTexto.desenhoPorSlide;
  if (slides === 1) return `Com a sua chave, até ${por} chamadas à IA de Texto.`;
  return slides && slides > 1
    ? `Com a sua chave, até ${por * slides} chamadas à IA de Texto: até ${por} por slide.`
    : `Com a sua chave, até ${por} chamadas à IA de Texto por slide.`;
}

// ── Conferência da foto nova (14/11/2026) ────────────────────────────────────
// A foto criada a partir de outra ("centralize o rosto") saía igual à de antes e
// a tela dizia "Feito". Agora, quando a foto pedida por uma edição avulsa termina,
// a IA de Texto olha o slide e diz se a foto atendeu; se não, a tela pede a foto
// mais uma vez (com reforço) e confere de novo. Só uma segunda tentativa.

/** A foto que uma edição pediu: o lote que havia antes e qual tentativa é esta. */
export interface FotoPedida {
  /** `started_at` do lote que existia quando a foto foi pedida (o lote novo tem outro) */
  antes: string | null;
  /** 1 = a foto do pedido; 2 = a segunda tentativa, com reforço */
  tentativa: 1 | 2;
  /** o que a conferência disse que faltou na tentativa 1 */
  falta?: string;
}

export interface LoteDeFotos {
  status?: "running" | "done" | "error";
  started_at?: string;
  failed_indexes?: number[];
  error?: string;
}

export type EstadoDaFotoPedida = "sem-pedido" | "criando" | "pronta" | "falhou";

/**
 * Como está a foto que este slide pediu. O lote de antes pode estar "pronto"
 * desde a criação da peça: só conta o lote que começou depois do pedido.
 */
export function estadoDaFotoPedida(
  pedida: Pick<FotoPedida, "antes"> | null | undefined,
  lote: LoteDeFotos | null | undefined,
  index: number,
): EstadoDaFotoPedida {
  if (!pedida) return "sem-pedido";
  if (!lote || (lote.started_at ?? null) === pedida.antes) return "criando";
  if (lote.status === "done") return "pronta";
  if (lote.status === "error") {
    // lote com falha em OUTRO slide: a foto deste saiu
    return (lote.failed_indexes ?? [index]).includes(index) ? "falhou" : "pronta";
  }
  return "criando";
}

/** A conferência da foto nova, como a tela mostra. */
export type ConferenciaDaFoto =
  | { estado: "conferindo" }
  /** a foto não atendeu e a segunda está sendo criada */
  | { estado: "tentando"; falta: string }
  | { estado: "atendida" }
  /**
   * A foto não atendeu. `segunda`: a segunda tentativa foi pedida e não saiu (não
   * começou ou falhou), com o motivo já em frase de tela; o slide ficou com a
   * primeira foto nova.
   */
  | { estado: "nao-atendeu"; falta: string; segunda?: { motivo?: string } }
  /** a segunda foto passou do prazo: estado final, o slide segue com a primeira foto nova */
  | { estado: "demorou"; falta: string }
  /** a conferência não rodou (captura, rede, IA, prazo): a foto aplicada fica */
  | { estado: "sem-conferencia" };

/** A frase de reserva do servidor quando a IA diz "não atendido" sem dizer o quê (igual a FALTA_DA_FOTO de lá). */
export const FALTA_DA_FOTO = "A foto nova não mostra o que foi pedido.";

/**
 * A tela confere a foto nova deste resultado? Só edição avulsa de um slide cuja
 * resposta trouxe `confere_foto` (a função publicada conhece a ação e a foto
 * nasce de outra). Na rodada "Todos os slides" não há conferência de foto.
 */
export function confereFotoNova(resultado: {
  gerar_foto?: boolean;
  confere_foto?: boolean;
}): boolean {
  return resultado.gerar_foto === true && resultado.confere_foto === true;
}

/** O que a conferência da foto precisa saber de um resultado. */
export interface FotoDoResultado {
  confereFoto?: boolean;
  desfeito?: boolean;
  fotoPedida?: FotoPedida | null;
  foto?: ConferenciaDaFoto | null;
}

/**
 * A foto deste resultado está em conferência ou na segunda tentativa? Nesse
 * intervalo o campo conta como ocupado e o Desfazer espera: um pedido novo no
 * meio cruzaria com a segunda foto. "conferindo" vale desde que o lote fica
 * pronto, antes mesmo de a conferência começar (a tela não pisca "já está na
 * prévia").
 */
export function fotoEmConferencia(
  resultado: FotoDoResultado | null | undefined,
  estado: EstadoDaFotoPedida,
): "conferindo" | "tentando" | null {
  if (!resultado?.confereFoto || resultado.desfeito) return null;
  if (resultado.foto?.estado === "conferindo") return "conferindo";
  if (resultado.foto?.estado === "tentando") return "tentando";
  const primeira = resultado.fotoPedida?.tentativa === 1 && !resultado.foto;
  return primeira && estado === "pronta" ? "conferindo" : null;
}

/**
 * O que fazer quando o lote de fotos muda:
 * - "conferir": a foto pedida ficou pronta (a 1ª, ou a 2ª dentro do prazo);
 * - "segunda-nao-saiu": a segunda tentativa falhou, antes ou depois do prazo (o
 *   slide está com a primeira foto nova, não com a de antes);
 * - "segunda-sem-conferencia": a segunda entrou depois do prazo; fica sem conferência;
 * - null: nada a fazer (ainda criando, já conferida, ou falha da 1ª, que a tela já mostra).
 */
export function acaoDaFotoPedida(
  resultado: FotoDoResultado | null | undefined,
  estado: EstadoDaFotoPedida,
): "conferir" | "segunda-nao-saiu" | "segunda-sem-conferencia" | null {
  const pedida = resultado?.fotoPedida;
  if (!resultado?.confereFoto || !pedida || resultado.desfeito) return null;
  if (pedida.tentativa === 1) return !resultado.foto && estado === "pronta" ? "conferir" : null;
  if (resultado.foto?.estado === "tentando") {
    return estado === "pronta" ? "conferir" : estado === "falhou" ? "segunda-nao-saiu" : null;
  }
  if (resultado.foto?.estado === "demorou") {
    return estado === "pronta"
      ? "segunda-sem-conferencia"
      : estado === "falhou"
        ? "segunda-nao-saiu"
        : null;
  }
  return null;
}

export type PassoDaFoto =
  | { passo: "atendida" }
  | { passo: "tentar-de-novo"; falta: string }
  | { passo: "nao-atendeu"; falta: string }
  | { passo: "sem-conferencia" };

/**
 * O que fazer com a resposta da conferência da foto (`conferir_foto`).
 * - sem resposta, `sem_conferencia` ou resposta sem `atendido`: sem conferência
 *   (nunca se gasta outra foto por isso);
 * - atendida: segue como hoje;
 * - não atendida na 1ª tentativa: pede a foto de novo, com reforço, só se a tela
 *   estiver `livre` (nenhum pedido, rodada ou desfazer em curso); senão não gera
 *   e diz que a foto não atendeu;
 * - não atendida na 2ª: diz que a foto não atendeu, com o que faltou.
 */
export function passoDaFoto(
  resposta: { atendido?: unknown; falta?: unknown; sem_conferencia?: unknown } | null | undefined,
  tentativa: 1 | 2,
  livre = true,
): PassoDaFoto {
  if (!resposta || resposta.sem_conferencia === true || typeof resposta.atendido !== "boolean") {
    return { passo: "sem-conferencia" };
  }
  if (resposta.atendido) return { passo: "atendida" };
  const falta = (typeof resposta.falta === "string" ? resposta.falta : "")
    .replace(/\s+/g, " ")
    .trim();
  return tentativa === 1 && livre
    ? { passo: "tentar-de-novo", falta }
    : { passo: "nao-atendeu", falta };
}

/**
 * A segunda foto foi pedida e não saiu (não começou ou falhou): vale o que a 1ª
 * conferência disse, e a tela conta que a segunda não saiu. `motivo` já vem em
 * frase de tela (humanizeError).
 */
export function fotoSemSegundaTentativa(
  pedida: Pick<FotoPedida, "falta"> | null | undefined,
  motivo?: string,
): ConferenciaDaFoto {
  const porque = (motivo ?? "").trim();
  return {
    estado: "nao-atendeu",
    falta: (pedida?.falta ?? "").trim(),
    segunda: porque ? { motivo: porque } : {},
  };
}

/**
 * A frase de que a foto nova não atendeu. Sem frase da IA (ou só a de reserva):
 * "A foto nova não ficou como pedido." Com frase: depois dos dois-pontos, em
 * minúscula (sigla no começo fica como veio).
 */
export function fraseDaFotoQueNaoAtendeu(falta: string): string {
  const oQue = falta.trim().replace(/[.\s]+$/, "");
  if (!oQue || oQue === FALTA_DA_FOTO.replace(/\.$/, ""))
    return "A foto nova não ficou como pedido.";
  const sigla = /^\p{Lu}{2}/u.test(oQue);
  return `A foto nova não ficou como pedido: ${sigla ? oQue : oQue[0].toLowerCase() + oQue.slice(1)}.`;
}

/** O próximo passo quando a foto nova não atendeu. */
export const PROXIMO_DA_FOTO_QUE_NAO_ATENDEU =
  "Próximo: peça a foto de outro jeito, troque a IA de Imagem em Ajustes › IA ou clique em “Desfazer”.";

/**
 * O que houve com a segunda tentativa, quando ela não terminou bem. null quando
 * não há o que dizer.
 */
export function fraseDaSegundaFoto(
  foto: ConferenciaDaFoto | null | undefined,
  unidade: string,
): string | null {
  if (foto?.estado === "demorou") {
    return `A segunda tentativa está demorando mais que o normal. O ${unidade} ficou com a primeira foto nova. Próximo: espere a foto entrar na prévia ou peça de novo em instantes.`;
  }
  if (foto?.estado === "nao-atendeu" && foto.segunda) {
    const motivo = (foto.segunda.motivo ?? "").trim();
    return `A segunda tentativa não saiu; o ${unidade} ficou com a primeira foto nova.${motivo ? ` ${motivo}` : ""}`;
  }
  return null;
}

/** A primeira foto passou do prazo da tela e o lote ainda não terminou. */
export const FOTO_DEMORANDO =
  "A foto nova está demorando mais que o normal. Próximo: espere ela entrar na prévia ou peça a foto de novo em instantes.";

/**
 * Como a pilha do "Desfazer" de um slide está na peça: a altura e o topo. Muda
 * quando o slide muda (toda edição empilha o slide de antes) ou é desfeito.
 */
export function marcaDaPilha(adapted: unknown, index: number): string {
  const edicoes = (adapted as { edicoes?: Record<string, unknown> } | null | undefined)?.edicoes;
  const valor = edicoes && typeof edicoes === "object" ? edicoes[String(index)] : undefined;
  const pilha = Array.isArray(valor) ? valor : [];
  return `${pilha.length}:${JSON.stringify(pilha[pilha.length - 1] ?? null)}`;
}

/** A foto de um slide na peça (slides, quadros ou o card), pelo índice. */
export function fotoDoSlideNaPeca(adapted: unknown, index: number): string | null {
  const a = (adapted ?? {}) as {
    slides?: Array<{ index: number; image_path?: string | null }>;
    frames?: Array<{ index: number; image_path?: string | null }>;
    card?: { index?: number; image_path?: string | null };
  };
  const unidade =
    (a.slides ?? a.frames)?.find((u) => u.index === index) ??
    (a.card && (a.card.index ?? 0) === index ? a.card : undefined);
  return unidade?.image_path || null;
}

/**
 * Os slides do alcance que são imagem (registro em `inteiros`, com a IA de
 * imagem que cria): cada um sai numa imagem nova. `imagem` é a IA de imagem de
 * Ajustes › IA (o nome de verdade e quem cobra).
 */
export interface ImagensDoAlcance {
  slides: number;
  modelo: string;
  driver: string | undefined;
}

/** O que "Todos os slides" gasta e demora com os slides que são imagem, numa frase. */
export function fraseDasImagensDoAlcance(imagens: ImagensDoAlcance): string {
  const n = imagens.slides;
  const { teto, tempo } = imagensEmTodos(n);
  const custo =
    (imagens.driver ?? "lovable-gateway") === "lovable-gateway"
      ? "que usam os créditos de IA do Lovable"
      : "sem estimativa: é cobrado na sua conta do provedor";
  const quem = n === 1 ? "1 slide é imagem e sai" : `${n} slides são imagem e cada um sai`;
  return `${quem} numa imagem nova pela IA de imagem (${imagens.modelo}): até ${teto} imagens da cota, ${custo}, ${tempo} no total. ${FIQUE_ATE_O_FIM}`;
}

/**
 * O que a confirmação de "Todos os slides" diz antes de começar: quantos
 * pedidos vão para a IA e quem cobra (o texto e, se o pedido fala de foto, a
 * imagem). Com slides que são imagem: quantos, o teto de imagens, o tempo e que
 * a rodada para se a pessoa sair. Sem preço: o produto não o conhece.
 */
export function confirmacaoDeTodos(entrada: {
  total: number;
  unidade: string;
  driver: string | undefined;
  modelo: string;
  foraDaRevisao: boolean;
  /** o pedido, para saber se fala de foto */
  pedido?: string;
  /** a IA de Imagem escolhida (só entra quando o pedido fala de foto e ela é pela chave) */
  imagem?: { driver: string | undefined; modelo: string };
  /** os slides do alcance que são imagem (só entra com 1 ou mais) */
  imagens?: ImagensDoAlcance;
}): { titulo: string; descricao: string; confirmar: string } {
  const plural = entrada.unidade === "quadro" ? "quadros" : "slides";
  const conta = entrada.driver ? CONTA_DO_PROVEDOR[entrada.driver] : undefined;
  const contaDaImagem =
    entrada.imagem?.driver && pedeFoto(entrada.pedido ?? "")
      ? CONTA_DO_PROVEDOR[entrada.imagem.driver]
      : undefined;
  const partes = [
    `O pedido vai para a IA de texto (${entrada.modelo}) uma vez por ${entrada.unidade}: ${entrada.total} pedidos, um depois do outro.`,
    conta ? `Quem cobra é ${conta}, pelo uso de cada pedido; o valor aparece no painel dela.` : "",
    entrada.imagens && entrada.imagens.slides > 0 ? fraseDasImagensDoAlcance(entrada.imagens) : "",
    contaDaImagem
      ? `O pedido fala de foto: cada foto nova sai pela IA de imagem (${entrada.imagem!.modelo}), até ${entrada.total} fotos, cobradas por ${contaDaImagem}.`
      : "",
    entrada.foraDaRevisao
      ? `Esta peça já saiu da revisão: a arte final dos ${plural} que mudarem será feita de novo.`
      : "",
    "Você pode cancelar o restante no meio, e “Desfazer em todos” volta todos de uma vez.",
  ];
  return {
    titulo: `Aplicar o pedido nos ${entrada.total} ${plural}?`,
    descricao: partes.filter(Boolean).join(" "),
    confirmar: `Aplicar nos ${entrada.total} ${plural}`,
  };
}

/**
 * A confirmação de "Todos" aparece quando algo é cobrado na chave da pessoa, a
 * peça saiu da revisão ou algum slide do alcance é imagem (gasta imagens da cota,
 * leva minutos e para se a pessoa sair da tela).
 */
export function pedeConfirmacaoDeTodos(entrada: {
  driver: string | undefined;
  imagemDriver: string | undefined;
  pedido: string;
  foraDaRevisao: boolean;
  /** quantos slides do alcance são imagem */
  slidesImagem?: number;
}): boolean {
  return (
    entrada.foraDaRevisao ||
    (entrada.slidesImagem ?? 0) > 0 ||
    iaPelaChave(entrada.driver) ||
    (pedeFoto(entrada.pedido) && iaPelaChave(entrada.imagemDriver))
  );
}

/** O que fazer depois da rodada, conforme o que houve. */
export function proximoDaRodada(
  resumo: ResumoDaRodada,
  rodada: Pick<RodadaEmTodos, "cancelada" | "parouPor">,
  unidade: string,
): string {
  const plural = unidade === "quadro" ? "quadros" : "slides";
  if (rodada.parouPor) {
    return resumo.mudaram.length
      ? `Próximo: confira os ${plural} que mudaram; para os que faltaram, espere um pouco e aplique de novo.`
      : "Próximo: resolva o aviso acima e aplique de novo.";
  }
  if (!resumo.mudaram.length) {
    return rodada.cancelada
      ? "Próximo: aplique de novo quando quiser."
      : "Próximo: escreva o pedido de outro jeito e aplique de novo.";
  }
  return `Próximo: passe pelos ${plural} na prévia e confira cada um.`;
}

/**
 * Espera `tarefa` até `ms`; passou disso (ou falhou), devolve `reserva`. Captura
 * e conferência nunca seguram a tela: o pedido segue sem imagem, o resultado
 * fica sem conferência.
 */
export function comPrazo<T, R>(tarefa: Promise<T>, ms: number, reserva: R): Promise<T | R> {
  return new Promise<T | R>((resolve) => {
    const relogio = setTimeout(() => resolve(reserva), ms);
    tarefa.then(
      (valor) => {
        clearTimeout(relogio);
        resolve(valor);
      },
      () => {
        clearTimeout(relogio);
        resolve(reserva);
      },
    );
  });
}

const PEDIDO_MAX = 1000;

/**
 * O pedido do "Tentar de novo" depois de "Ficou faltando": só o que faltou, com
 * o pedido original de contexto. Reaplicar o pedido inteiro sobre o slide já
 * mudado faria de novo o que já ficou certo ("aumente a manchete" duas vezes).
 */
export function pedidoDoQueFaltou(falta: string, original: string): string {
  const oQueFalta = falta.trim().replace(/[.\s]+$/, "");
  const cabeca = `Ficou faltando: ${oQueFalta}. Faça só isso; o resto do pedido já foi feito e não muda.`;
  const sobra = PEDIDO_MAX - cabeca.length - 22;
  const contexto = original.trim().replace(/\s+/g, " ");
  return sobra > 20 && contexto
    ? `${cabeca} Pedido original: “${contexto.slice(0, sobra)}”`
    : cabeca.slice(0, PEDIDO_MAX);
}

export interface DesfeitoEmTodos {
  /** voltaram agora (ou já tinham voltado) */
  voltaram: number[];
  /** mudaram depois da rodada: não são desfeitos por aqui */
  mudaramDepois: number[];
  /** não deu para voltar (com o motivo do primeiro) */
  falharam: number[];
  motivo: string | null;
}

/**
 * Volta os slides mudados na rodada, um a um, SEM parar no primeiro erro.
 * "Não há edição para desfazer" (invalid_state) conta como já voltou. Slide que
 * recebeu outra edição ou um desfazer depois da rodada fica como está: o
 * desfazer do servidor só tira o topo, e o topo já não é o da rodada.
 */
export async function desfazerEmTodos(entrada: {
  indices: number[];
  /** o slide ainda está como a rodada deixou? */
  intacto: (index: number) => boolean;
  desfazer: (index: number) => Promise<unknown>;
}): Promise<DesfeitoEmTodos> {
  const saida: DesfeitoEmTodos = { voltaram: [], mudaramDepois: [], falharam: [], motivo: null };
  for (const index of entrada.indices) {
    if (!entrada.intacto(index)) {
      saida.mudaramDepois.push(index);
      continue;
    }
    try {
      await entrada.desfazer(index);
      saida.voltaram.push(index);
    } catch (e) {
      if ((e as { code?: string | null } | null)?.code === "invalid_state") {
        saida.voltaram.push(index);
        continue;
      }
      saida.falharam.push(index);
      saida.motivo ??= e instanceof Error ? e.message : String(e);
    }
  }
  return saida;
}

/**
 * O que o "Desfazer em todos" fez, em frases. `semDesfazer`: slides que a rodada
 * criou de novo como imagem sem empilhar nada (não têm o que voltar por aqui).
 */
export function resumoDoDesfazer(
  d: DesfeitoEmTodos,
  unidade: string,
  semDesfazer: number[] = [],
): { titulo: string; linhas: string[] } {
  const plural = unidade === "quadro" ? "quadros" : "slides";
  const Nome = unidade === "quadro" ? "Quadro" : "Slide";
  const linhas: string[] = [];
  if (semDesfazer.length) {
    linhas.push(
      semDesfazer.length === 1
        ? `${Nome} ${lista(semDesfazer)} foi criado de novo como imagem, sem edição para desfazer, e ficou como está.`
        : `${Nome}s ${lista(semDesfazer)} foram criados de novo como imagem, sem edição para desfazer, e ficaram como estão.`,
    );
  }
  if (d.mudaramDepois.length) {
    linhas.push(
      d.mudaramDepois.length === 1
        ? `${Nome} ${lista(d.mudaramDepois)} mudou depois da rodada e ficou como está. Para voltar, use o “Desfazer” dele.`
        : `${Nome}s ${lista(d.mudaramDepois)} mudaram depois da rodada e ficaram como estão. Para voltar, use o “Desfazer” de cada um.`,
    );
  }
  if (d.falharam.length) {
    linhas.push(
      `${d.falharam.length === 1 ? `${Nome} ${lista(d.falharam)} não voltou` : `${Nome}s ${lista(d.falharam)} não voltaram`}: ${(d.motivo ?? "não deu para desfazer").replace(/[.\s]+$/, "")}. Espere um pouco e clique em “Desfazer em todos” de novo.`,
    );
  }
  const titulo =
    d.voltaram.length === 0
      ? `Nenhum ${unidade} voltou.`
      : !d.falharam.length && !d.mudaramDepois.length && !semDesfazer.length
        ? `Edição desfeita: os ${plural} voltaram como estavam.`
        : `${d.voltaram.length === 1 ? `1 ${unidade} voltou` : `${d.voltaram.length} ${plural} voltaram`} como ${d.voltaram.length === 1 ? "estava" : "estavam"}.`;
  return { titulo, linhas };
}
