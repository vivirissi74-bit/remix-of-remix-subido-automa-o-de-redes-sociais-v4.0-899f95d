// Referência de estilo no campo da cena do vídeo: as regras da tela, sem React
// (testadas em referencia-de-video.test.ts). A pessoa cola o link de um vídeo,
// a IA inclusa assiste e devolve só o estilo, em listas fechadas
// (estilo-da-referencia.ts); a leitura é da edge `reference-model`, ação
// `video_ler`. Aqui: qual link dá para ler e quanto custa, e as correções que a
// pessoa faz no estilo lido (trocar um valor da lista, apagar um plano).

import { formatUsd } from "../../supabase/functions/_shared/reference-costs";
import { formatCusto } from "@/lib/custo-em-real";
import {
  CAMERAS,
  ENQUADRAMENTOS,
  LISTA_DO_CAMPO,
  LUZES,
  normalizarEstilo,
  PLANOS_MAX,
  REFERENCIA_MAX_S,
  type CampoDoPlano,
  type EstiloDaReferencia,
  type PlanoDaReferencia,
  type ReferenciaDoVideo,
} from "@/lib/estilo-da-referencia";
import { findReferenceLink } from "@/lib/reference-link";
import { INCLUSO_TEXTO } from "../../supabase/functions/_shared/modelos-inclusos";

/**
 * O modelo da IA inclusa que assiste o vídeo (o nome vai na linha "Análise",
 * antes de ler). Tem de ser o mesmo que a `reference-model` usa no `video_ler`.
 */
export const MODELO_DA_LEITURA = INCLUSO_TEXTO;

export const MOTIVO_SEM_LINK = "Cole o link de um vídeo.";
export const MOTIVO_TIKTOK_YOUTUBE =
  "TikTok e YouTube ainda não são lidos. Cole o link de um Reel do Instagram ou o link direto do arquivo de vídeo.";
export const MOTIVO_NAO_E_VIDEO =
  "Este link não é de um vídeo que dá para ler. Cole o link de um Reel do Instagram ou o link direto do arquivo de vídeo (.mp4, .mov ou .webm).";
export const MOTIVO_SEM_HTTPS =
  "O link direto do arquivo precisa começar com https://. Copie o endereço seguro do vídeo e cole de novo.";
export const MOTIVO_ARMAZENAMENTO_DO_APP =
  "Vídeos guardados no app ainda não servem de referência. Cole o link de um Reel do Instagram ou de um arquivo de vídeo público.";

/** Quanto tempo a leitura pode levar (o servidor tem prazo de 135 s). */
export const TEMPO_DA_LEITURA = "2 minutos";

export interface CustoDaLeitura {
  /** "Treg · TikHub" */
  por: string;
  /** o que a leitura custa quando o primeiro provedor responde */
  usd: number;
  /** o máximo, se o primeiro provedor falhar e a leitura for ao reserva */
  ate_usd: number;
}

export type LinkDaReferencia =
  | {
      ok: true;
      /** o endereço que vai para a leitura (o do Instagram, já sem o rastreio) */
      url: string;
      plataforma: Extract<ReferenciaDoVideo["plataforma"], "instagram" | "link">;
      /** "Reel do Instagram", "Arquivo de vídeo" */
      rotulo: string;
      /** @perfil quando o próprio link diz */
      autor: string | null;
      /** leitura null = sem custo de leitura (link direto do arquivo) */
      custo: { leitura: CustoDaLeitura | null };
    }
  | { ok: false; motivo: string };

const ARQUIVO_DE_VIDEO = /\.(mp4|mov|webm)$/i;
const TIKTOK_OU_YOUTUBE = /(^|\.)(tiktok\.com|youtube\.com|youtu\.be)$/i;
/** o armazenamento do próprio app (https://<ref>.supabase.co/...) */
const ARMAZENAMENTO_DO_APP = /\.supabase\.co\.?$/i;

function endereco(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function rotuloDoInstagram(url: URL): string {
  const tipo = url.pathname.split("/").filter(Boolean)[0];
  if (tipo === "reel" || tipo === "reels") return "Reel do Instagram";
  if (tipo === "tv") return "Vídeo do Instagram";
  return "Post do Instagram";
}

/**
 * O texto tem um link do armazenamento do app? O `classifyLink` (o mesmo do
 * servidor) recusa esses endereços como se não fossem link; aqui a tela diz o
 * motivo de verdade.
 */
function temLinkDoArmazenamento(texto: string): boolean {
  return texto.split(/\s+/).some((pedaco) => {
    const url = endereco(pedaco.replace(/^[("'“]+|[)"'”,.;!?]+$/g, ""));
    return Boolean(
      url && /^https?:$/.test(url.protocol) && ARMAZENAMENTO_DO_APP.test(url.hostname),
    );
  });
}

/** Post do Instagram (/p/): pode ser só foto, e a leitura pelo Treg é cobrada mesmo assim. */
export function ehPostDoInstagram(url: string): boolean {
  const lido = endereco(url);
  return Boolean(
    lido && /(^|\.)instagram\.com$/i.test(lido.hostname) && /^\/p\//.test(lido.pathname),
  );
}

/**
 * O que a tela faz com o texto do campo do link: lê (Reel do Instagram pelo
 * Treg, ou link direto do arquivo de vídeo, sem custo de leitura) ou diz por
 * que não dá. TikTok e YouTube ainda não são lidos, nem vídeo guardado no app.
 */
export function lerLinkDaReferencia(texto: string): LinkDaReferencia {
  const link = findReferenceLink(texto.trim());
  if (!link) {
    return {
      ok: false,
      motivo: temLinkDoArmazenamento(texto) ? MOTIVO_ARMAZENAMENTO_DO_APP : MOTIVO_SEM_LINK,
    };
  }
  const url = endereco(link.url);
  if (!url) return { ok: false, motivo: MOTIVO_SEM_LINK };

  if (link.platform === "tiktok" || link.platform === "youtube") {
    return { ok: false, motivo: MOTIVO_TIKTOK_YOUTUBE };
  }
  if (link.platform === "instagram") {
    return {
      ok: true,
      url: link.url,
      plataforma: "instagram",
      rotulo: rotuloDoInstagram(url),
      autor: link.owner,
      custo: {
        leitura: link.estimate
          ? {
              por: `Treg · ${link.estimate.provider}`,
              usd: link.estimate.usd,
              ate_usd: link.estimate.max_usd,
            }
          : null,
      },
    };
  }
  if (TIKTOK_OU_YOUTUBE.test(url.hostname)) return { ok: false, motivo: MOTIVO_TIKTOK_YOUTUBE };
  if (link.platform === "site" && ARQUIVO_DE_VIDEO.test(url.pathname)) {
    if (url.protocol !== "https:") return { ok: false, motivo: MOTIVO_SEM_HTTPS };
    return {
      ok: true,
      url: link.url,
      plataforma: "link",
      rotulo: "Arquivo de vídeo",
      autor: null,
      custo: { leitura: null },
    };
  }
  return { ok: false, motivo: MOTIVO_NAO_E_VIDEO };
}

/**
 * "US$ 0,001 (até US$ 0,003 se o primeiro provedor falhar)": o custo potencial,
 * como a faixa de link do Criar mostra (mesma tabela, `estimateRead`).
 */
export function custoComReserva(custo: CustoDaLeitura): string {
  const reserva =
    custo.ate_usd > custo.usd
      ? ` (até ${formatCusto(custo.ate_usd, undefined, formatUsd)} se o primeiro provedor falhar)`
      : "";
  return `${formatCusto(custo.usd, undefined, formatUsd)}${reserva}`;
}

/**
 * O efeito concreto na confirmação antes de ler: o que é lido, quanto custa a
 * leitura (com o reserva), que a análise consome créditos de IA do Lovable (sem
 * estimativa), quanto tempo leva e que sair da tela perde a leitura.
 */
export function textoDaConfirmacao(
  link: Extract<LinkDaReferencia, { ok: true }>,
  nomeDaIa: string,
  /** o estilo já vai ao prompt das cenas (a tela recebeu `envio`) */
  comEnvio = true,
): string {
  const rotulo = link.rotulo.charAt(0).toLowerCase() + link.rotulo.slice(1);
  const oQue = `o ${rotulo}${link.autor ? ` de @${link.autor}` : ""}`;
  const leitura = link.custo.leitura
    ? `A leitura custa ${custoComReserva(link.custo.leitura)}, descontados da sua conta Treg`
    : "Sem custo de leitura";
  const foto = ehPostDoInstagram(link.url)
    ? " Se o post não tiver vídeo, a leitura é cobrada e não serve."
    : "";
  const guardado = comEnvio
    ? ""
    : " Por enquanto, o estilo lido fica guardado no vídeo e ainda não muda o prompt das cenas.";
  return (
    `Lemos ${oQue} e a IA inclusa (${nomeDaIa}) assiste o vídeo para copiar só o estilo. ` +
    `${leitura}; a análise consome créditos de IA do Lovable, sem estimativa.${foto}${guardado} ` +
    `Leva até ${TEMPO_DA_LEITURA}. Fique nesta tela até terminar: se sair, a leitura se perde.`
  );
}

/** "US$ 0,001 (até US$ 0,003 …) · sua conta Treg" ou "Sem custo de leitura": o preço da linha "Leitura". */
export function precoDaLeitura(custo: CustoDaLeitura | null): string {
  return custo ? `${custoComReserva(custo)} · sua conta Treg` : "Sem custo de leitura";
}

/**
 * O erro da leitura com o próximo passo de quem não é admin: sem crédito de IA
 * ou com o token do Treg recusado, só um administrador resolve.
 */
export function mensagemDoErro(mensagem: string, codigo: string | null, admin: boolean): string {
  if (admin) return mensagem;
  // o que a mensagem do servidor manda fazer é de admin: troca pelo pedido ao administrador
  if (codigo === "credits_exhausted") {
    return "A IA inclusa está sem créditos. Peça a um administrador para colocar créditos de IA no workspace.";
  }
  if (codigo === "not_connected") {
    return "O Treg não está conectado ou recusou o token. Peça a um administrador para conferir em Ajustes › Integrações. Enquanto isso, cole o link direto do arquivo de vídeo.";
  }
  return mensagem;
}

/** "instagram.com/reel/DQx7kPzj2Lm" curto para o selo: sem https, www e barra final. */
export function linkCurto(url: string | null, max = 34): string {
  if (!url) return "Arquivo de vídeo";
  const limpo = url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
  return limpo.length > max ? `${limpo.slice(0, max - 1)}…` : limpo;
}

// ── Correções no estilo lido ──

const temValor = (campo: CampoDoPlano, valor: string) =>
  Object.prototype.hasOwnProperty.call(LISTA_DO_CAMPO[campo], valor);

/**
 * Dá para tirar este campo do plano? Não quando ele é o único definido: um plano
 * sem nada não diz estilo nenhum e a lista fechada o descarta, o que mudaria a
 * contagem e o plano escolhido para a cena.
 */
export function podeLimpar(plano: PlanoDaReferencia, campo: CampoDoPlano): boolean {
  return (["enquadramento", "camera", "luz"] as const).some(
    (outro) => outro !== campo && plano[outro],
  );
}

/**
 * Troca um valor de um plano (null = "Não definir"). Imutável; o resultado passa
 * pela lista fechada. Valor fora da lista, plano que não existe ou um plano que
 * ficaria vazio devolvem o mesmo estilo.
 */
export function mudarPlano(
  estilo: EstiloDaReferencia,
  indice: number,
  campo: CampoDoPlano,
  valor: string | null,
): EstiloDaReferencia {
  const plano = estilo.planos[indice];
  if (!plano) return estilo;
  if (valor !== null && !temValor(campo, valor)) return estilo;
  if (valor === null && !podeLimpar(plano, campo)) return estilo;
  if (plano[campo] === valor) return estilo;
  const planos = estilo.planos.map((p, i) => (i === indice ? { ...p, [campo]: valor } : p));
  return normalizarEstilo({ ...estilo, planos }).estilo ?? estilo;
}

/** Apaga um plano. O último que sobra não sai: a referência sempre tem um plano. */
export function apagarPlano(estilo: EstiloDaReferencia, indice: number): EstiloDaReferencia {
  if (estilo.planos.length <= 1 || !estilo.planos[indice]) return estilo;
  const planos = estilo.planos.filter((_, i) => i !== indice);
  return normalizarEstilo({ ...estilo, planos }).estilo ?? estilo;
}

/**
 * O plano da cena depois de apagar um: quem vinha depois sobe uma posição; se
 * o apagado era o da cena, vale o que ficou no lugar dele (ou o último).
 */
export function planoDepoisDeApagar(atual: number, apagado: number, totalDepois: number): number {
  if (totalDepois <= 0) return 0;
  if (atual > apagado) return atual - 1;
  if (atual === apagado) return Math.min(apagado, totalDepois - 1);
  return Math.min(atual, totalDepois - 1);
}

// ── Textos da tela ──

/**
 * O que a referência faz nesta cena. Com `envio` (o adaptador já monta o que vai
 * ao modelo): "A IA assistiu a referência e escreve câmera, luz e ritmo no
 * prompt, no formato do Kling 4.0." Sem `envio`, o estilo só fica guardado e a
 * tela não promete o que ainda não acontece.
 */
export function linhaDeUso(nomeDoModelo: string, comEnvio: boolean): string {
  if (!comEnvio)
    return "Estilo guardado neste vídeo. Por enquanto ele ainda não muda o prompt das cenas.";
  const nome = nomeDoModelo.trim() || "modelo escolhido";
  return `A IA assistiu a referência e escreve câmera, luz e ritmo no prompt, no formato do ${nome}.`;
}

/** O próximo passo depois de ler: gerar só quando o estilo já vai ao modelo. */
export function proximoDepoisDeLer(comEnvio: boolean): string {
  return comEnvio ? "Próximo: escreva a cena e gere." : "Próximo: confira os planos em Ver estilo.";
}

/**
 * O que ficou de fora da leitura, em frases da tela, uma por tipo e sem
 * repetir. As entradas de `fora` são do `normalizarEstilo` (servidor e tela):
 * "plano 9: depois de 60 s", "2 plano(s) além dos 8 primeiros", "plano 2, luz: neon".
 */
export function frasesDoFora(fora: readonly string[]): string[] {
  let depois = false;
  let alem = false;
  let tempos = false;
  let resto = false;
  for (const item of fora) {
    if (item.includes(`depois de ${REFERENCIA_MAX_S}`)) depois = true;
    else if (item.includes("além dos")) alem = true;
    else if (item.includes("fim antes do começo") || item.includes("por cima de outro"))
      tempos = true;
    else resto = true;
  }
  const frases: string[] = [];
  if (depois) frases.push(`A parte depois de ${REFERENCIA_MAX_S} s não foi lida.`);
  if (alem) frases.push(`Só os ${PLANOS_MAX} primeiros planos foram usados.`);
  if (tempos) frases.push("Alguns planos tinham tempos trocados ou repetidos e ficaram de fora.");
  if (resto) frases.push("Parte da leitura não coube nas listas e ficou de fora.");
  return frases;
}

export interface ForaDoEnvio {
  /** um motivo por linha, cada um uma frase com ponto final */
  frases: string[];
  /** o ritmo de corte ficou de fora porque a cena tem um plano só: a tela diz isso uma vez, não como motivo */
  ritmoSoComVariosPlanos: boolean;
}

/**
 * Os motivos do que não entrou no envio desta cena (frases prontas do
 * adaptador, como "Luz: o quadro inicial já define."). O ritmo que fica de fora
 * por a cena ter um plano só não é motivo da cena: na linha do tempo toda cena
 * é um plano, então ele sai da lista e vira uma nota única.
 */
export function foraDoEnvio(fora: readonly string[]): ForaDoEnvio {
  const frases: string[] = [];
  let ritmoSoComVariosPlanos = false;
  for (const bruto of fora) {
    const item = bruto.trim();
    if (!item) continue;
    if (/^ritmo:/i.test(item) && /um plano/i.test(item)) {
      ritmoSoComVariosPlanos = true;
      continue;
    }
    const frase = /[.!?…]$/.test(item) ? item : `${item}.`;
    if (!frases.includes(frase)) frases.push(frase);
  }
  return { frases, ritmoSoComVariosPlanos };
}

/** Depois de trocar o modelo da cena com a referência posta: nada foi lido de novo. */
export function linhaDaTroca(de: string, para: string): string {
  return `Você trocou o ${de} pelo ${para}. A referência não foi lida de novo e nada foi cobrado.`;
}

const segundos = (s: number) => String(Math.round(s * 10) / 10).replace(".", ",");

/** "0 a 3 s", "2,5 a 7 s": o trecho do plano no vídeo de referência. */
export function tempoDoPlano(plano: Pick<PlanoDaReferencia, "inicio_s" | "fim_s">): string {
  return `${segundos(plano.inicio_s)} a ${segundos(plano.fim_s)} s`;
}

const NAO_DEFINIDO: Record<CampoDoPlano, string> = {
  enquadramento: "Enquadramento: não definido",
  camera: "Câmera: não definida",
  luz: "Luz: não definida",
};

/** O que a lista fechada mostra quando está fechada ("Plano fechado", "Câmera: na mão"). */
export function rotuloDoCampo(campo: CampoDoPlano, valor: string | null): string {
  if (!valor || !temValor(campo, valor)) return NAO_DEFINIDO[campo];
  if (campo === "enquadramento") return ENQUADRAMENTOS[valor as keyof typeof ENQUADRAMENTOS];
  if (campo === "camera") return `Câmera: ${CAMERAS[valor as keyof typeof CAMERAS]}`;
  return `Luz: ${LUZES[valor as keyof typeof LUZES]}`;
}

/** Uma opção da lista aberta, com a primeira letra maiúscula ("Na mão", "Natural de lado"). */
export function opcaoDoCampo(campo: CampoDoPlano, valor: string): string {
  const texto = temValor(campo, valor) ? LISTA_DO_CAMPO[campo][valor] : valor;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
