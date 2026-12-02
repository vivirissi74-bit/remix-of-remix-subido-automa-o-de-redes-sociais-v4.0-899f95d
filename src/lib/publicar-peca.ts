// ---------------------------------------------------------------------------
// Textos e regras puras do bloco Publicação da peça (components/publish-block.tsx).
// ---------------------------------------------------------------------------

import { AGENDAR_MAX_MS, AGENDAR_MIN_MS, dataEHora } from "@/lib/publicar-video";

/**
 * O efeito do envio, na confirmação: a rede e a conta certas (o carrossel numa conta do
 * LinkedIn sai como documento PDF) e o que não volta atrás.
 */
export function textoDoEnvio({
  rede,
  conta,
  comoDocumento,
  quando,
  destino = null,
}: {
  rede: string | null;
  conta: string | null;
  comoDocumento: boolean;
  quando: "agora" | "agendado";
  /** Instagram: onde sai ("Sai no Feed e em 5 stories…", lib/destino-instagram.ts) */
  destino?: string | null;
}): string {
  const onde = rede ? `no ${rede}${conta ? `, em ${conta}` : ""}` : "na conta escolhida";
  const formato = comoDocumento
    ? " O carrossel sai como documento PDF, uma página por slide."
    : destino
      ? ` ${destino}`
      : "";
  return quando === "agora"
    ? `A peça vai ao ar na hora ${onde}.${formato} Depois de publicada, só dá para apagar direto na rede.`
    : `O Zernio publica sozinho ${onde} na hora marcada, mesmo com o app fechado, e a peça aparece no Calendário nesse dia.${formato} Até lá, você pode mudar a data ou cancelar.`;
}

// ── A data do Calendário não é o envio (defeito relatado em 23/11/2026) ─────
// "Dia e hora no Calendário" grava só content_pieces.scheduled_at: a peça aparece
// no Calendário, mas nada vai ao Zernio. O envio agendado de verdade nasce no
// "Agendar envio" (published_posts com status 'scheduled' e scheduled_for, e o
// post no Zernio com scheduledFor). "Agendado/agendada" só aparece com o envio.

/**
 * Onde a data da peça está: sem data, só no Calendário, passada sem envio, com o envio
 * agendado, com o envio saindo agora ou com o envio que falhou.
 */
export type EstadoDaData =
  | { tipo: "sem-data" }
  | { tipo: "so-calendario"; quando: string }
  | { tipo: "passou"; quando: string }
  | { tipo: "envio-agendado"; quando: string }
  | { tipo: "enviando" }
  | { tipo: "envio-falhou" };

/** O último envio da peça (published_posts), o que importa aqui. */
export interface EnvioDaPeca {
  status: string;
  scheduled_for?: string | null;
}

// ── Publicar agora não é agendar (defeito de 30/11/2026) ─────────────────────
// No "Publicar agora" o Zernio manda o aviso post.scheduled antes de publicar, e a
// linha passa uns segundos em 'scheduled' (sem data). A tela dizia "Agendada" e
// oferecia "Cancelar agendamento". O envio agendado de verdade grava scheduled_for
// com a data marcada (à frente); o imediato vai sem ela (scheduled_for null).

/**
 * O envio vivo da peça: "agendado" (sai numa data à frente), "publicando" (saindo
 * agora: publicar agora, ou a data marcada chegou) ou null (sem envio vivo).
 */
export function envioAberto(
  envio: EnvioDaPeca | null | undefined,
  agora: number = Date.now(),
): "agendado" | "publicando" | null {
  if (!envio) return null;
  if (envio.status === "publishing") return "publicando";
  if (envio.status !== "scheduled" && envio.status !== "pending") return null;
  const ms = envio.scheduled_for ? new Date(envio.scheduled_for).getTime() : Number.NaN;
  return Number.isFinite(ms) && ms > agora ? "agendado" : "publicando";
}

/** Por que os slides não saem com a peça indo ao ar agora. */
export function fraseSendoPublicada(canal: string): string {
  return canal === "instagram_stories"
    ? "Os stories estão sendo publicados: as telas não mudam mais."
    : "O carrossel está sendo publicado: os slides não mudam mais.";
}

/**
 * O "Publicar agora" foi aceito? O diálogo fecha quando a linha desta tentativa
 * (published_posts, que a tela relê pelo Realtime) aparece com o envio em curso,
 * sem esperar a rede confirmar: o Zernio só responde ao pedido quando a rede
 * termina, o que leva minutos. `antes`: a linha da peça no clique (null sem linha).
 */
export function envioAceito(
  antes: { id: string; updated_at: string } | null,
  agora: { id: string; status: string; updated_at: string } | null | undefined,
): boolean {
  if (!agora) return false;
  if (antes && agora.id === antes.id && agora.updated_at === antes.updated_at) return false;
  return ["pending", "scheduled", "publishing", "published", "partial"].includes(agora.status);
}

export function estadoDaData({
  scheduledAt,
  envio,
  agora,
}: {
  /** content_pieces.scheduled_at (a data do Calendário) */
  scheduledAt: string | null | undefined;
  /** o último envio da peça; null/undefined sem envio */
  envio: EnvioDaPeca | null | undefined;
  agora: number;
}): EstadoDaData {
  // 'scheduled' sem data à frente é o publicar agora saindo (aviso do Zernio)
  const aberto = envioAberto(envio, agora);
  if (envio?.status === "scheduled" && aberto === "agendado" && envio.scheduled_for) {
    return { tipo: "envio-agendado", quando: envio.scheduled_for };
  }
  if (aberto) return { tipo: "enviando" };
  if (envio?.status === "failed" || envio?.status === "partial") return { tipo: "envio-falhou" };
  const ms = scheduledAt ? new Date(scheduledAt).getTime() : Number.NaN;
  if (!scheduledAt || !Number.isFinite(ms)) return { tipo: "sem-data" };
  return ms > agora
    ? { tipo: "so-calendario", quando: scheduledAt }
    : { tipo: "passou", quando: scheduledAt };
}

/** "23/11 às 17:28", na hora deste computador. */
const diaEHora = (iso: string) => dataEHora(iso);

/**
 * A frase da data, abaixo do campo do Calendário (null sem data). `admin`: só ele
 * escolhe data, agenda e publica; para os outros, a frase diz a quem pedir.
 */
export function fraseDaData(
  estado: EstadoDaData,
  { admin = true }: { admin?: boolean } = {},
): string | null {
  switch (estado.tipo) {
    case "sem-data":
      return null;
    case "envio-agendado":
      return `Envio agendado para ${diaEHora(estado.quando)}.`;
    case "enviando":
      return "Saindo agora: a rede está recebendo a peça.";
    case "envio-falhou":
      return admin
        ? "O envio falhou e a peça não saiu. Clique em Tentar de novo, logo abaixo."
        : "O envio falhou e a peça não saiu. Peça a um administrador para tentar de novo.";
    case "so-calendario":
      return `No Calendário em ${diaEHora(estado.quando)}. Ainda não está agendada para sair.`;
    case "passou":
      return admin
        ? "A data passou e a peça não saiu. Escolha outra data ou publique agora."
        : "A data passou e a peça não saiu. Peça a um administrador para escolher outra data ou publicar.";
  }
}

/**
 * A ação principal (navy) do bloco Publicação, sem envio vivo: com a data do Calendário
 * à frente (de 10 minutos a 180 dias), "Agendar envio para DD/MM às HH:MM"; sem data,
 * com a data passada, em cima da hora ou longe demais, "Publicar agora".
 */
export function acaoPrincipal(estado: EstadoDaData, agora: number): "agendar" | "publicar" {
  if (estado.tipo !== "so-calendario") return "publicar";
  const ms = new Date(estado.quando).getTime();
  // a mesma janela do agendar (10 min a 180 dias): fora dela, o botão não promete a data
  return ms >= agora + AGENDAR_MIN_MS && ms <= agora + AGENDAR_MAX_MS ? "agendar" : "publicar";
}

/** O rótulo do botão de agendar: com a data do Calendário, ela vai no nome. */
export function rotuloDoAgendar(estado: EstadoDaData, agora: number): string {
  return acaoPrincipal(estado, agora) === "agendar" && estado.tipo === "so-calendario"
    ? `Agendar envio para ${diaEHora(estado.quando)}`
    : "Agendar envio";
}
