// ---------------------------------------------------------------------------
// Decisões do botão Gerar do Criar, sem JSX (testadas em gerar-gate.test.ts):
// quando o Claude pelo conector está disponível, quando o Gerar libera e qual
// linha de custo aparece antes de gastar.
// ---------------------------------------------------------------------------

import { formatCusto, linhaDaCotacao, notaDaCotacao, type CotacaoDolar } from "@/lib/custo-em-real";
import { IA_QUE_CRIA_O_SLIDE, IMAGENS_POR_SLIDE_MAX } from "@/lib/inteiro";
import {
  custoDosTokens,
  incluso,
  precoImagem,
} from "../../../supabase/functions/_shared/precos-ia";
import {
  slideInteiroCapaz,
  type ModeloDeImagem,
} from "../../../supabase/functions/_shared/slide-inteiro-capaz";

/** Pedir ao Claude é só do admin (07/11/2026): a opção aparece, mas bloqueada. */
export const SO_ADMIN_CONECTOR = "Só administradores pedem ao seu Claude.";

/** Por que o Claude pelo conector não dá agora; null = disponível. */
export function conectorBloqueio({
  isAdmin,
  comModelo,
  soCarrossel,
}: {
  isAdmin: boolean;
  comModelo: boolean;
  soCarrossel: boolean;
}): string | null {
  if (!isAdmin) return SO_ADMIN_CONECTOR;
  // Com modelo, a saga escreve na planta com a IA de Texto do papel (a inclusa
  // ou a da chave, conforme Ajustes › IA): dizer "IA inclusa" era falso para quem
  // escolheu GPT ou Claude pela chave.
  if (comModelo) {
    return "Com um modelo escolhido, quem escreve é a IA de Texto de Ajustes › IA, não o seu Claude.";
  }
  return soCarrossel ? null : "Por enquanto o seu Claude entrega só carrossel.";
}

export interface GerarGateInput {
  ready: boolean;
  theme: string;
  pending: boolean;
  /** Claude escolhido e o estado do conector (ou o papel) ainda não chegou. */
  esperandoConector: boolean;
  viaConector: boolean;
  promptLength: number;
  maxChars: number;
  /**
   * Chave que a IA do Texto precisa: null = nenhuma (Gemini incluso);
   * undefined = a escolha de IA ainda está carregando.
   */
  requiredSecret: string | null | undefined;
  secretsLoading: boolean;
  /** Falha ao ler as chaves: o servidor decide (e devolve a frase humana). */
  secretsError: boolean;
  secrets: readonly string[] | undefined;
}

export interface GerarGate {
  canSubmit: boolean;
  /** Tema acima do teto do servidor. */
  tooLong: boolean;
  /** Ainda conferindo a IA escolhida e a chave dela: o Gerar espera. */
  checkingKey: boolean;
  /** A chave que falta conectar (nome no cofre), ou null. */
  missingSecret: string | null;
}

export function gerarGate(input: GerarGateInput): GerarGate {
  const tooLong = input.promptLength > input.maxChars;
  let checkingKey = false;
  let missingSecret: string | null = null;
  if (!input.viaConector) {
    if (input.requiredSecret === undefined) {
      checkingKey = true;
    } else if (input.requiredSecret) {
      if (input.secretsLoading) checkingKey = true;
      else if (!input.secretsError && !(input.secrets ?? []).includes(input.requiredSecret)) {
        missingSecret = input.requiredSecret;
      }
    }
  }
  const canSubmit =
    input.ready &&
    Boolean(input.theme) &&
    !input.pending &&
    !input.esperandoConector &&
    !tooLong &&
    !checkingKey &&
    !missingSecret;
  return { canSubmit, tooLong, checkingKey, missingSecret };
}

/** Linha de custo antes do Gerar (nunca some; sem preço = "Sem estimativa"). */
export function custoDoCriar({
  viaConector,
  textIncluded,
  imageIncluded,
  texto,
  imagem,
  desenhaModelo = false,
  redesenhaReservas = false,
}: {
  viaConector: boolean;
  textIncluded: boolean;
  imageIncluded: boolean;
  /** nome curto da IA de Texto (ex.: "Claude Opus 5.5"), para dizer quem cobra */
  texto?: string;
  /** nome curto da IA de Imagem (ex.: "GPT Image 1") */
  imagem?: string;
  /** peça com modelo: a IA de Texto também redesenha cada slide no estilo dele */
  desenhaModelo?: boolean;
  /**
   * peça com modelo e slides como imagem (lote 4): a IA de Texto só redesenha os
   * slides que não virarem imagem (o custo potencial existe)
   */
  redesenhaReservas?: boolean;
}): string {
  if (viaConector) return "O seu Claude escreve pela sua assinatura, sem chave de API";
  if (textIncluded && imageIncluded) return "Gemini incluso · usa os créditos de IA do Lovable";
  // A primeira leva de fotos sai sempre pela IA inclusa; a IA de Imagem escolhida
  // (pela chave) só entra na troca de uma foto. A linha não promete o modelo pago
  // para as fotos da criação (decisão de 14/11/2026).
  const fotos = imageIncluded ? "" : ` ${fraseDasPrimeirasFotos(imagem)}`;
  if (textIncluded) return `Gemini incluso · usa os créditos de IA do Lovable.${fotos}`;
  // o que é pago, por quem: a IA de Texto também planeja e revisa (trocarIa)
  const faz = desenhaModelo
    ? "planeja, escreve, revisa e redesenha cada slide no estilo do modelo"
    : redesenhaReservas
      ? "planeja, escreve, revisa e redesenha no estilo do modelo os slides que não virarem imagem"
      : "planeja, escreve e revisa";
  const base = texto
    ? `Sem estimativa: ${texto} ${faz}, cobrado na sua chave do provedor`
    : "Sem estimativa: é cobrado na sua conta do provedor";
  return fotos ? `${base}.${fotos}` : base;
}

/** Quando a IA de Imagem é pela chave: quem faz as primeiras fotos e quando o modelo pago entra. */
export function fraseDasPrimeirasFotos(imagem?: string): string {
  return `As primeiras fotos saem pela IA inclusa; ${imagem || "a IA de imagem escolhida"} entra quando você troca uma foto.`;
}

/** O modelo de imagem de Ajustes › IA cria os slides da peça de modelo como imagem? */
export function slidesSaemComoImagem(
  cfg: ModeloDeImagem | null | undefined,
  agora: Date = new Date(),
): boolean {
  return slideInteiroCapaz(cfg ?? { driver: "lovable-gateway", model: "" }, agora);
}

/**
 * A linha de custo dos slides como imagem antes do Gerar (lote 4 de
 * docs/slide-inteiro-plano.md): a peça de modelo com o modelo de imagem capaz
 * sai com cada slide criado como imagem, até 3 imagens por slide (a primeira, a
 * nova tentativa e a correção do texto), 1 unidade da cota de imagem cada.
 * `slides`: quantos o modelo tem (sem o número, a linha diz só o teto por
 * slide). null = o modelo de imagem não cria (a tela mostra o aviso). Pela
 * chave, sem preço cadastrado: "Sem estimativa", sem sumir a linha.
 */
export function custoDosSlidesInteiros({
  cfg,
  nome,
  slides,
  agora = new Date(),
}: {
  cfg: ModeloDeImagem | null | undefined;
  /** o nome do modelo de imagem como Ajustes › IA mostra ("Gemini 3 Pro Image") */
  nome: string;
  slides?: number;
  agora?: Date;
}): string | null {
  if (!slidesSaemComoImagem(cfg, agora)) return null;
  const n = slides && slides > 0 ? Math.round(slides) : 0;
  const quanto = n
    ? `${n} ${n === 1 ? "slide" : "slides"}, até ${IMAGENS_POR_SLIDE_MAX} imagens por slide (até ${n * IMAGENS_POR_SLIDE_MAX} da cota)`
    : `até ${IMAGENS_POR_SLIDE_MAX} imagens por slide`;
  return (cfg?.driver ?? "lovable-gateway") === "lovable-gateway"
    ? `Slides como imagem: ${nome} incluso · ${quanto} · usa os créditos de IA do Lovable`
    : `Slides como imagem: ${nome} · ${quanto} · Sem estimativa: é cobrado na sua conta do provedor`;
}

/**
 * A linha de cada modelo do papel Imagem em Ajustes › IA: se ele cria os slides
 * de um modelo de referência como imagem (a lista medida de slide-inteiro-capaz.ts).
 */
export function slidesDoModeloDeImagem(cfg: ModeloDeImagem, agora: Date = new Date()): string {
  return slidesSaemComoImagem(cfg, agora)
    ? "Cria cada slide de um post salvo como imagem, no estilo do original."
    : "Com um post salvo, os slides saem pelo desenho simples, não como imagem.";
}

/**
 * O aviso antes do Gerar quando a peça tem um post salvo (modelo de referência)
 * e a IA de imagem não cria o slide inteiro: a peça sai pelo desenho simples,
 * como antes. Sem "modelo" em dois sentidos: o post salvo e a IA de imagem. O
 * administrador troca ali mesmo, em "IA desta peça"; os outros pedem a ele.
 */
export function avisoSemSlidesInteiros(admin: boolean): string {
  const proximo = admin
    ? `Próximo: troque em “IA desta peça” para ${IA_QUE_CRIA_O_SLIDE}.`
    : `Próximo: peça a um administrador para trocar para ${IA_QUE_CRIA_O_SLIDE}.`;
  return `A IA de imagem escolhida não cria o slide inteiro no estilo do post salvo, e a peça sai pelo desenho simples. ${proximo}`;
}

/**
 * O modelo de referência escolhido, só se ainda existir e estiver pronto. É
 * dele que sai o "com modelo" do pedido: modelo que sumiu ou voltou a ser
 * analisado não vai para o servidor.
 */
export function modeloPronto<M extends { id: string; status: string }>(
  models: readonly M[] | undefined,
  modelId: string | null,
): M | null {
  if (!modelId) return null;
  return (models ?? []).find((model) => model.id === modelId && model.status === "ready") ?? null;
}

/**
 * Erro ao salvar a IA de um papel, sem texto de bastidor: a gravação que não
 * pegou nenhuma linha fala em "instância" e em "quem a mantém"; para a tela,
 * vale o que a pessoa pode fazer.
 */
export function erroAoSalvarIa(message: string, humanize: (raw: string) => string): string {
  if (/Confira se seu usuário é administrador/i.test(message)) {
    return "Só um administrador troca a IA. Se você é administrador, recarregue a página e tente de novo.";
  }
  return humanize(message);
}

// ---------------------------------------------------------------------------
// Custo total da peça antes do Gerar, em real (19/11/2026, pedido do Samuel).
// Texto: os tokens medidos por etapa (20 peças no TESTE 1, 19/11/2026), cada
// etapa no modelo do papel dela (Planejador, Gerador, Avaliador), pelo preço
// conferido em _shared/precos-ia.ts; de 1× a 1,6× a média (nova tentativa,
// tema longo). Imagem: slides como imagem = N slides × preço por imagem, de 1 a
// IMAGENS_POR_SLIDE_MAX por slide; sem slides como imagem, as primeiras fotos
// saem pela IA inclusa e o modelo pago só entra na troca de uma foto. IA
// inclusa: "usa os créditos de IA do Lovable", fora da soma. Modelo pago sem
// preço conferido: "Sem estimativa", sem sumir a linha.
// ---------------------------------------------------------------------------

/** Tokens médios por etapa da criação (entrada, saída), medidos em 19/11/2026. */
export const TOKENS_POR_ETAPA = {
  router: { entrada: 1200, saida: 500 },
  generator: { entrada: 9700, saida: 3800 },
  judge: { entrada: 7200, saida: 2200 },
} as const;
/** Teto da faixa de texto sobre a média. */
export const MARGEM_DO_TEXTO = 1.6;

const PROVEDOR: Record<string, string> = {
  openai: "da OpenAI",
  anthropic: "da Anthropic",
  xai: "da xAI",
};

export interface LinhaDeCusto {
  rotulo: string;
  valor: string;
}

export interface EstimativaDoCriar {
  /** a frase ao lado do Gerar (nunca vazia) */
  resumo: string;
  /** o detalhe que abre ao passar o mouse; vazio = sem detalhe */
  linhas: LinhaDeCusto[];
}

type CfgIa = { driver: string; model: string };

export function estimativaDoCriar({
  viaConector,
  papeis,
  imagem,
  nomes,
  slides,
  comModelo,
  slidesComoImagem,
  cotacao,
}: {
  viaConector: boolean;
  papeis: { router: CfgIa; generator: CfgIa; judge: CfgIa };
  imagem: CfgIa;
  /** nome curto da IA de Imagem como Ajustes › IA mostra */
  nomes: { imagem: string; texto: (cfg: CfgIa) => string };
  /** slides do modelo escolhido (0 = sem modelo ou sem a contagem) */
  slides: number;
  comModelo: boolean;
  slidesComoImagem: boolean;
  cotacao: CotacaoDolar | null;
}): EstimativaDoCriar {
  if (viaConector) {
    return { resumo: "O seu Claude escreve pela sua assinatura, sem chave de API", linhas: [] };
  }
  const brl = (usd: number) => formatCusto(usd, cotacao);
  const faixa = (min: number, max: number) =>
    brl(min) === brl(max) ? brl(min) : `${brl(min)} a ${brl(max)}`;
  const CREDITOS = "créditos de IA do Lovable";
  const n = slides > 0 ? Math.round(slides) : 0;
  const nSlides = (k: number) => `${k} ${k === 1 ? "slide" : "slides"}`;
  const linhas: LinhaDeCusto[] = [];
  let temValor = false;

  // texto: cada etapa no modelo do seu papel
  let textoUsd = 0;
  let textoSemPreco: string | null = null;
  const pagos: CfgIa[] = [];
  for (const papel of ["router", "generator", "judge"] as const) {
    const cfg = papeis[papel];
    if (incluso(cfg)) continue;
    if (!pagos.some((c) => c.driver === cfg.driver && c.model === cfg.model)) pagos.push(cfg);
    const t = TOKENS_POR_ETAPA[papel];
    const usd = custoDosTokens(cfg, t.entrada, t.saida);
    if (usd === null) textoSemPreco ||= cfg.model;
    else textoUsd += usd;
  }
  const textoPago = pagos.length > 0;
  // com modelo, a IA de Texto também redesenha cada slide no estilo dele (uma
  // chamada por slide, ainda não medida): sem slides como imagem, todos; com
  // slides como imagem, só os que não virarem imagem
  const redesenha = comModelo && !incluso(papeis.generator);
  if (textoPago) {
    const nomesPagos = pagos.map(nomes.texto).join(" + ");
    linhas.push({
      rotulo: `Texto · ${nomesPagos} · planeja, escreve e revisa`,
      valor: textoSemPreco ? "Sem estimativa" : faixa(textoUsd, textoUsd * MARGEM_DO_TEXTO),
    });
    if (!textoSemPreco) temValor = true;
  } else {
    linhas.push({ rotulo: `Texto · ${nomes.texto(papeis.generator)} incluso`, valor: CREDITOS });
  }
  if (redesenha) {
    linhas.push({
      rotulo: slidesComoImagem
        ? `Redesenho no estilo do modelo dos slides que não virarem imagem · ${nomes.texto(papeis.generator)}`
        : `Redesenho de ${n ? nSlides(n) : "cada slide"} no estilo do modelo · ${nomes.texto(papeis.generator)}, uma chamada por slide`,
      valor: "Sem estimativa",
    });
  }

  // imagem
  const imagemPaga = !incluso(imagem);
  const porImagem = precoImagem(imagem);
  let imagemMin = 0;
  let imagemMax = 0;
  let imagemSemPreco = false;
  let porSlide: string | null = null;
  if (slidesComoImagem) {
    const quanto = n
      ? `${nSlides(n)}, até ${IMAGENS_POR_SLIDE_MAX} imagens por slide (até ${n * IMAGENS_POR_SLIDE_MAX} da cota)`
      : `até ${IMAGENS_POR_SLIDE_MAX} imagens por slide`;
    if (!imagemPaga) {
      linhas.push({ rotulo: `Slides como imagem · ${nomes.imagem} · ${quanto}`, valor: CREDITOS });
    } else if (porImagem === null || !n) {
      imagemSemPreco = true;
      linhas.push({
        rotulo: `Slides como imagem · ${nomes.imagem} · ${quanto}`,
        valor: "Sem estimativa",
      });
    } else {
      imagemMin = n * porImagem;
      imagemMax = n * IMAGENS_POR_SLIDE_MAX * porImagem;
      porSlide = brl(porImagem);
      temValor = true;
      linhas.push({
        rotulo: `Slides · ${nomes.imagem} · ${porSlide} por slide × ${n}`,
        valor: brl(imagemMin),
      });
      linhas.push({
        rotulo: `Se algum slide precisar refazer (até ${IMAGENS_POR_SLIDE_MAX} por slide)`,
        valor: `até ${brl(imagemMax)}`,
      });
    }
  } else {
    linhas.push({ rotulo: "Fotos · IA inclusa", valor: CREDITOS });
  }

  const pago = textoPago || (slidesComoImagem && imagemPaga);
  const semPreco = textoSemPreco ?? (imagemSemPreco ? nomes.imagem : null);
  const min = textoUsd + imagemMin;
  const max = textoUsd * MARGEM_DO_TEXTO + imagemMax;
  if (pago && !semPreco) linhas.push({ rotulo: "Total", valor: faixa(min, max) });
  // trocar uma foto no modelo pago: fora do total, só quando a pessoa pedir
  if (!slidesComoImagem && imagemPaga) {
    linhas.push({
      rotulo: `Trocar uma foto · ${nomes.imagem} (fora do total, só quando você trocar)`,
      valor: porImagem === null ? "Sem estimativa" : `${brl(porImagem)} cada`,
    });
    if (porImagem !== null) temValor = true;
  }
  if (temValor) linhas.push({ rotulo: linhaDaCotacao(cotacao), valor: "" });

  const maisRedesenho = redesenha ? " + redesenho dos slides sem estimativa" : "";
  if (!pago) {
    const fotosPagas = imagemPaga && !slidesComoImagem;
    const base = "Gemini incluso · usa os créditos de IA do Lovable";
    return {
      resumo: fotosPagas ? `${base}. ${fraseDasPrimeirasFotos(nomes.imagem)}` : base,
      linhas: fotosPagas || slidesComoImagem ? linhas : [],
    };
  }
  if (semPreco) {
    return {
      resumo: `Sem estimativa: ${semPreco} ainda não tem preço conferido; é cobrado na sua chave do provedor`,
      linhas,
    };
  }
  const nota = notaDaCotacao(cotacao);
  const inclusoAinda = !textoPago
    ? " · texto pelos créditos de IA do Lovable"
    : !slidesComoImagem
      ? " · fotos pelos créditos de IA do Lovable"
      : !imagemPaga
        ? " · slides como imagem pelos créditos de IA do Lovable"
        : "";
  const chave =
    PROVEDOR[
      (textoPago ? (incluso(papeis.generator) ? pagos[0] : papeis.generator) : imagem).driver
    ] ?? "do provedor";
  const resumo = porSlide
    ? `Total ≈ ${brl(min)} · ${nSlides(n)} × ${porSlide}${textoPago ? ` + texto ≈ ${brl(textoUsd)}` : ""}${maisRedesenho}${inclusoAinda} · ${nota}`
    : `≈ ${faixa(min, max)} na sua chave ${chave}${maisRedesenho}${inclusoAinda} · ${nota}`;
  return { resumo, linhas };
}
