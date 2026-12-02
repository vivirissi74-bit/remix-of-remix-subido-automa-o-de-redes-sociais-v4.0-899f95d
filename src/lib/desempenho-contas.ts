// Desempenho com várias contas (decisão 4 do Samuel, revista em 23/11/2026): uma
// conta por vez, escolhida num seletor suspenso. Abre na primeira conta da lista (a
// ordem de Contas: naOrdemDeContas); não há visão somada de todas as contas.
// Função pura: a tela lê uma vez e filtra no cliente ("uma leitura por tabela").

import type {
  AccountRef,
  DailyPoint,
  FonteDoDiario,
  PerfilLinkedin,
  ZernioPost,
} from "@/lib/zernio-analytics";

/**
 * A ordem da tela Contas (accounts-page.tsx), sem o "chegou agora" daquela visita:
 * primeiro as contas de redes que publicam peças, depois as outras, mantendo a ordem
 * do Zernio dentro de cada grupo.
 */
export function naOrdemDeContas<T extends AccountRef>(
  contas: readonly T[],
  redesQuePublicam: readonly string[],
): T[] {
  const rank = (c: T) => (redesQuePublicam.includes(c.platform) ? 0 : 1);
  return [...contas].sort((a, b) => rank(a) - rank(b));
}

/**
 * A conta que a tela mede: a escolhida, se ela ainda é uma das contas medidas;
 * senão (sem escolha, ou a escolhida saiu), a primeira da lista. Sem conta medida, null.
 */
export function contaDoEscopo<T extends AccountRef>(
  contas: readonly T[],
  escolhida: string | null,
): T | null {
  if (contas.length === 0) return null;
  return contas.find((c) => c.accountId === escolhida) ?? contas[0];
}

// ---------------------------------------------------------------------------
// O que cada rede informa ao Zernio (docs.zernio.com, platforms/compare e
// platforms/<rede>/analytics, lidas em 23/11/2026). Vale para toda conta, de
// qualquer rede: o BI mede "alcance", e várias redes não têm essa métrica. Sem
// esta tabela, uma conta do Facebook ou do X nunca tinha "publicação com alcance
// medido" e o BI ficava "se formando" para sempre, com os posts na mão.
// ---------------------------------------------------------------------------

type Publico = "reach" | "impressions" | "views";

interface Rede {
  nome: string;
  /** artigo da frase ("O Facebook", "O Perfil da Empresa no Google") */
  artigo?: string;
  /** a métrica que faz o papel de alcance; null = a rede não tem público medido */
  publico: Publico | null;
  /**
   * na leitura por conta, só as publicações feitas pelo Zernio têm números (perfil
   * pessoal do LinkedIn); o perfil inteiro vem de outra leitura (useDiarioDaConta)
   */
  soPublicadasPorAqui?: boolean;
  /** a rede não mede publicação por publicação */
  semPorPublicacao?: boolean;
}

const REDES: Record<string, Rede> = {
  instagram: { nome: "Instagram", publico: "reach" },
  tiktok: { nome: "TikTok", publico: "reach" },
  linkedin: { nome: "LinkedIn", publico: "reach", soPublicadasPorAqui: true },
  snapchat: { nome: "Snapchat", publico: "reach" },
  // sem alcance: impressões (Facebook, X, Pinterest) ou visualizações (Threads, YouTube)
  facebook: { nome: "Facebook", publico: "impressions" },
  twitter: { nome: "X", publico: "impressions" },
  x: { nome: "X", publico: "impressions" },
  pinterest: { nome: "Pinterest", publico: "impressions" },
  threads: { nome: "Threads", publico: "views" },
  youtube: { nome: "YouTube", publico: "views" },
  // sem alcance, impressões nem visualizações
  bluesky: { nome: "Bluesky", publico: null },
  reddit: { nome: "Reddit", publico: null },
  googlebusiness: { nome: "Perfil da Empresa no Google", publico: null, semPorPublicacao: true },
};

const chaveDaRede = (platform: string | null | undefined) =>
  (platform ?? "").toLowerCase().replace(/[^a-z]/g, "");

/** A rede da conta; rede que a tabela não conhece segue como o Instagram (alcance). */
export function redeDaConta(platform: string | null | undefined): Rede {
  return REDES[chaveDaRede(platform)] ?? { nome: platform ?? "", publico: "reach" };
}

const NOME_DO_PUBLICO: Record<Exclude<Publico, "reach">, string> = {
  impressions: "impressões",
  views: "visualizações",
};

/**
 * Publicações da conta com o "alcance" que a rede tem: nas redes sem alcance, a
 * métrica que faz o papel dele (impressões ou visualizações). O aviso da conta diz
 * qual é, para o número nunca passar por outro.
 */
export function publicacoesComPublico(posts: ZernioPost[], platform: string | null): ZernioPost[] {
  const metrica = redeDaConta(platform).publico;
  if (metrica === null || metrica === "reach") return posts;
  // se a rede um dia mandar alcance e não a métrica dela, fica o alcance
  return posts.map((p) => ({
    ...p,
    analytics: { ...p.analytics, reach: p.analytics[metrica] ?? p.analytics.reach },
  }));
}

/** O diário da conta com o mesmo "alcance" das publicações. */
export function diarioComPublico(daily: DailyPoint[], platform: string | null): DailyPoint[] {
  const metrica = redeDaConta(platform).publico;
  if (metrica === null || metrica === "reach") return daily;
  return daily.map((d) => ({ ...d, reach: d[metrica] ?? d.reach }));
}

/**
 * Aviso do limite da rede da conta escolhida, quando a rede não informa algo que o
 * BI usa. Diz o que a rede não mede, para a pessoa não achar que o app quebrou.
 * Rede que mede tudo (Instagram, TikTok): sem aviso.
 *
 * `fonte` (só o LinkedIn): "perfil" = os totais do dia são do perfil inteiro, em
 * impressões; "reconnect" e "plan" = o aviso do perfil (avisoDoPerfil, com a ação)
 * toma o lugar deste; null = a leitura de sempre.
 */
export function avisoDaConta(
  conta: Pick<AccountRef, "platform"> | null,
  publicacoes: number,
  temSeguidores: boolean,
  fonte: FonteDoDiario | null = null,
): string | null {
  if (!conta) return null;
  const rede = redeDaConta(conta.platform);
  const nome = `${rede.artigo ?? "O"} ${rede.nome}`;
  const seguidores = temSeguidores ? " Os seguidores já aparecem." : "";
  if (rede.soPublicadasPorAqui && fonte === "perfil") {
    // o aviso fala só dos totais do dia; os quadros por publicação são as publicações
    // da conta que o Zernio devolve
    return `No ${rede.nome}, os totais são do perfil inteiro, com todas as publicações (feitas por aqui ou não), e contam impressões por dia; as pessoas alcançadas vêm só no total do período.`;
  }
  if (rede.soPublicadasPorAqui && fonte !== null) return null;
  if (rede.semPorPublicacao) {
    return `${nome} não informa números por publicação: os quadros de publicação ficam vazios nesta conta.${seguidores}`;
  }
  if (rede.publico === null) {
    return `${nome} não informa quantas pessoas viram as publicações: os quadros de alcance ficam vazios nesta conta.${seguidores}`;
  }
  if (rede.soPublicadasPorAqui && publicacoes === 0) {
    // O Zernio não diz se a conta é perfil ou página de empresa (a página informa todas)
    return `Se esta conta for um perfil pessoal, o ${rede.nome} só informa os números das publicações feitas por aqui.${seguidores}`;
  }
  if (rede.publico !== "reach") {
    // o diário também usa a métrica da rede, com ou sem publicação no período
    return `No ${rede.nome}, onde os quadros dizem alcance, o número é de ${NOME_DO_PUBLICO[rede.publico]}: a rede não informa alcance.`;
  }
  return null;
}

/** O diário com o público certo: no perfil do LinkedIn inteiro, as impressões (sem alcance por dia). */
export function diarioDaFonte(
  daily: DailyPoint[],
  platform: string | null,
  fonte: FonteDoDiario | null,
): DailyPoint[] {
  if (fonte !== "perfil") return diarioComPublico(daily, platform);
  return daily.map((d) => ({ ...d, reach: d.impressions ?? d.reach }));
}

/**
 * O diário do perfil do LinkedIn inteiro conta impressões por dia: os cards do diário
 * dizem isso. Os quadros por publicação não levam rótulo: são as publicações da conta
 * que o Zernio devolve (decisão do Samuel, 30/11: nada de "só as feitas por aqui").
 * Fora do perfil inteiro, null: a origem é uma só e nenhum card precisa dizer.
 */
export interface EscopoDosNumeros {
  /** totais do dia (impressões, interações): funil e qualidade */
  diario: string;
}

export function escopoDosNumeros(fonte: FonteDoDiario | null): EscopoDosNumeros | null {
  if (fonte !== "perfil") return null;
  return { diario: "Do perfil inteiro: todas as publicações, feitas por aqui ou não." };
}

/**
 * LinkedIn sem os números do perfil inteiro: o que falta e o próximo passo. Enquanto
 * isso, a tela mostra a leitura de sempre e diz: alcance e interações só das publicações
 * feitas por aqui (os seguidores já são do perfil). Reconectar é do administrador, com o
 * botão no próprio aviso. O 402 do Zernio é o plano sem as métricas ou a forma de
 * pagamento: um texto só, verdadeiro para os dois.
 */
export function avisoDoPerfil(
  fonte: "reconnect" | "plan",
  isAdmin: boolean,
): { titulo: string; texto: string } {
  const porEnquanto = "Por enquanto, alcance e interações são só das publicações feitas por aqui.";
  if (fonte === "reconnect") {
    return {
      titulo: "Para ver os números do perfil inteiro, o LinkedIn precisa ser reconectado.",
      texto: isAdmin
        ? porEnquanto
        : `${porEnquanto} Peça a um administrador para reconectar o LinkedIn.`,
    };
  }
  return {
    titulo: "A conta do Zernio não libera os números do perfil inteiro do LinkedIn.",
    texto: isAdmin
      ? `${porEnquanto} Próximo: confira o plano e a forma de pagamento no Zernio (as métricas, Analytics, precisam estar incluídas) e volte a esta tela.`
      : `${porEnquanto} Peça a um administrador para conferir o plano e a forma de pagamento no Zernio.`,
  };
}

// ── Reconectar o LinkedIn no Desempenho: a releitura do perfil depois da volta ──

/**
 * Depois de reconectar, a releitura do perfil (no ritmo da lista de contas: releituras,
 * em zernio-return.ts) para quando o estado é definitivo: os
 * números chegaram ("perfil"), o plano barra ("plan", o aviso do plano assume) ou a
 * conta não é perfil pessoal ("sem-perfil", a leitura de sempre). Falta de permissão e
 * erro podem ser só o Zernio ainda gravando: lê de novo.
 */
export function releituraTerminou(estado: PerfilLinkedin["estado"] | "erro"): boolean {
  return estado === "perfil" || estado === "plan" || estado === "sem-perfil";
}

/**
 * O fim que a tela mostra no lugar do aviso, quando os números do perfil chegaram. A
 * conta que não é perfil pessoal também foi reconectada: o aviso diz o que a tela mostra.
 */
export const LINKEDIN_RECONECTADO = {
  titulo: "LinkedIn reconectado",
  detalhe: "Os números do perfil inteiro já aparecem nos cards.",
  semPerfilInteiro:
    "Esta conta não informa os números do perfil inteiro; a tela segue com as publicações feitas por aqui.",
} as const;

/**
 * Enquanto relê o perfil (até 4 leituras de até 8 s, com 2,5 s entre elas: ~45 s): o
 * tempo e que a pessoa não precisa esperar parada.
 */
export const CONFERINDO_O_PERFIL =
  "Conferindo os números do perfil… Leva até um minuto; você pode continuar usando a tela.";

/** O botão que só relê o perfil, sem autorizar de novo. */
export const CONFERIR_DE_NOVO = { rotulo: "Conferir de novo", ocupado: "Conferindo…" } as const;

/**
 * Reconectou, mas depois das releituras os números do perfil não vieram: a verdade e o
 * próximo passo (o "Conferir de novo" ao lado), nunca um falso sucesso.
 */
export function reconexaoSemNumeros(ultimo: "reconnect" | "erro"): string {
  return ultimo === "reconnect"
    ? "O LinkedIn foi autorizado, mas a permissão dos números do perfil ainda não chegou. Clique em Conferir de novo em alguns minutos; se continuar, desconecte a conta em Contas e adicione de novo."
    : "O LinkedIn foi autorizado, mas os números do perfil não responderam agora. Clique em Conferir de novo em alguns minutos.";
}

/**
 * O fim da reconexão do LinkedIn, com as contas a que ele pertence: o id de antes e,
 * se o Zernio recriou a conta, o novo. `deNovo`: veio do "Conferir de novo" (o botão
 * fica na tela, ocupado), não da volta da autorização.
 */
export type FimDaReconexao =
  | { tipo: "conferindo"; contas: readonly string[]; deNovo: boolean }
  | { tipo: "ok"; contas: readonly string[] }
  | { tipo: "sem-numeros"; contas: readonly string[]; ultimo: "reconnect" | "erro" };

/**
 * O fim que a conta da tela mostra: só o da própria conta (com duas contas do LinkedIn,
 * o fim de uma não aparece na outra), qualquer que seja a fonte do diário (com id novo e
 * a leitura do perfil dando erro, a fonte é null e o fim tem de aparecer mesmo assim).
 * "Sem números" sai quando os números chegam por outro caminho: a tela diz o de agora.
 */
export function fimNaConta(
  fim: FimDaReconexao | null,
  accountId: string | null | undefined,
  fonte: FonteDoDiario | null,
): FimDaReconexao | null {
  if (!fim || !accountId || !fim.contas.includes(accountId)) return null;
  if (fim.tipo === "sem-numeros" && fonte === "perfil") return null;
  return fim;
}

// ── De onde vem o diário (useDiarioDaConta) ─────────────────────────────────

export interface DecisaoDoDiario {
  /** os dias do perfil inteiro, quando servem */
  doPerfil: DailyPoint[] | null;
  /** ainda esperando a resposta do perfil: a leitura de sempre fica para depois */
  esperandoPerfil: boolean;
  /** pede a leitura de sempre agora */
  pedirDeSempre: boolean;
  /** "perfil", o que falta ("reconnect", "plan") ou null (a leitura de sempre) */
  fonte: FonteDoDiario | null;
}

/**
 * Conta do LinkedIn: o perfil inteiro primeiro; a leitura de sempre só depois da resposta
 * dele e só quando ele não serve (falta permissão ou plano, não é perfil pessoal, resposta
 * ilegível, erro ou teto de tempo: a consulta falhou e não está mais carregando). Outra
 * rede: a leitura de sempre direto.
 */
export function decisaoDoDiario(input: {
  habilitado: boolean;
  linkedin: boolean;
  perfil: PerfilLinkedin | undefined;
  perfilCarregando: boolean;
}): DecisaoDoDiario {
  const { habilitado, linkedin, perfil, perfilCarregando } = input;
  const doPerfil = linkedin && perfil?.estado === "perfil" ? perfil.daily : null;
  const esperandoPerfil = linkedin && perfilCarregando;
  const estado = linkedin ? perfil?.estado : undefined;
  return {
    doPerfil,
    esperandoPerfil,
    pedirDeSempre: habilitado && doPerfil === null && !esperandoPerfil,
    fonte:
      doPerfil !== null ? "perfil" : estado === "reconnect" || estado === "plan" ? estado : null,
  };
}
