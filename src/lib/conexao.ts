import { DRIVER_INTEGRATION } from "@/components/ai-role-grid";
import { INTEGRATION_BY_ID, type Integration, type IntegrationId } from "@/lib/integrations";

// ---------------------------------------------------------------------------
// Estado de uma conexão, numa regra só para todo o app (docs/jornada-conexoes.md
// §5.2). Quatro estados, e a leitura que falha nunca vira "faltando" nem
// "liberado": vira "sem verificação", com "Conferir de novo" na tela.
// ---------------------------------------------------------------------------

export type EstadoDaConexao = "conferindo" | "on" | "off" | "sem_verificacao";

/**
 * Regra única de qualquer consulta de "conectado ou não" (a fórmula das leituras
 * do React Query). Carregando, ou buscando de novo depois de uma falha
 * ("Conferir de novo"), é conferindo; falhou é sem verificação; sem resposta
 * ainda (consulta parada esperando a sessão) é conferindo; com resposta, `data`
 * diz se está ligado.
 */
export function estadoDaConsulta({
  isLoading,
  isError,
  isFetching,
  data,
}: {
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  data: boolean | undefined;
}): EstadoDaConexao {
  if (isLoading || (isError && isFetching)) return "conferindo";
  if (isError) return "sem_verificacao";
  if (data === undefined) return "conferindo";
  return data ? "on" : "off";
}

/**
 * Estado de uma integração pelas chaves salvas (consulta `["secrets","status"]`).
 * Inclusa (`builtin`) está sempre ligada e não depende da leitura das chaves. Com
 * chave: ligada quando todos os campos obrigatórios estão salvos. Integração sem
 * campo obrigatório não tem o que conferir pelas chaves: fica "sem verificação",
 * nunca "ligada" por engano.
 */
export function estadoDaConexao({
  item,
  secrets,
  isLoading,
  isError,
  isFetching,
}: {
  item: Integration;
  secrets: readonly string[] | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
}): EstadoDaConexao {
  if (item.kind === "builtin") return "on";
  const obrigatorios = (item.fields ?? []).filter((field) => !field.optional);
  if (obrigatorios.length === 0) return "sem_verificacao";
  return estadoDaConsulta({
    isLoading,
    isError,
    isFetching,
    data:
      secrets === undefined
        ? undefined
        : obrigatorios.every((field) => secrets.includes(field.name)),
  });
}

/**
 * Integração que guarda a chave de um driver de IA de Ajustes › IA (a mesma
 * tabela do modal de Ajustes › IA, DRIVER_INTEGRATION). A IA inclusa
 * (`lovable-gateway`), driver ausente (papel no padrão) ou desconhecido não
 * dependem de chave: null.
 */
export function integracaoDoDriver(driver: string | undefined): IntegrationId | null {
  if (!driver || !Object.hasOwn(DRIVER_INTEGRATION, driver)) return null;
  return DRIVER_INTEGRATION[driver as keyof typeof DRIVER_INTEGRATION] ?? null;
}

/**
 * Estado da IA escolhida para um papel (Imagem, Texto). Lendo a escolha, é
 * conferindo; a escolha não veio (leitura falhou sem resposta anterior) é sem
 * verificação; IA inclusa (sem integração) está sempre ligada; por chave, vale o
 * estado da chave.
 *
 * Com a leitura de `ai_providers` falhando, `integracao` chega null de
 * propósito (useConexaoDaIa cai no padrão): sem saber qual provedor está
 * escolhido, não há quem nomear numa trava. As telas só travam com integração.
 */
export function estadoDaIa({
  lendoEscolha,
  escolhaFalhou,
  integracao,
  estadoDaChave,
}: {
  lendoEscolha: boolean;
  escolhaFalhou: boolean;
  integracao: IntegrationId | null;
  estadoDaChave: EstadoDaConexao;
}): EstadoDaConexao {
  if (lendoEscolha) return "conferindo";
  if (escolhaFalhou) return "sem_verificacao";
  if (integracao === null) return "on";
  return estadoDaChave;
}

/**
 * O que falta para uma ação que depende de várias conexões (vídeo: cenas,
 * narração), na ordem pedida e sem repetir. `conferindo`: alguma ainda está
 * sendo lida (a tela espera, com skeleton). `semVerificacao`: alguma leitura
 * falhou (a tela mostra "Conferir de novo"). Em nenhum dos dois casos a ação
 * fica liberada: só com tudo "on".
 */
export function faltas(
  ids: readonly IntegrationId[],
  estadoDe: (id: IntegrationId) => EstadoDaConexao,
): { faltam: IntegrationId[]; conferindo: boolean; semVerificacao: boolean } {
  const unicos = [...new Set(ids)];
  const estados = unicos.map((id) => [id, estadoDe(id)] as const);
  return {
    faltam: estados.filter(([, estado]) => estado === "off").map(([id]) => id),
    conferindo: estados.some(([, estado]) => estado === "conferindo"),
    semVerificacao: estados.some(([, estado]) => estado === "sem_verificacao"),
  };
}

/**
 * A montagem do vídeo de cenas pode sair? Regra provisória até a decisão 2 de
 * docs/jornada-conexoes.md §7. Com o login antigo do Higgsfield, ele monta. Sem o
 * login (só a chave da API, ou sem Higgsfield), o app monta pelo Replicate e o
 * Claude da pessoa termina se a montagem falhar; o servidor recusa o vídeo, já no
 * planejamento, sem o conector do Claude (director-advance, stepPlanning).
 * `claude` é o estado do conector (useEstadoDoClaude). Leitura falhando nunca vira
 * "faltando": vira "sem verificação". Lendo o conector (ou o Higgsfield, que pode
 * ser o login) é conferindo.
 *
 * Limite conhecido: com a chave E o login do Higgsfield juntos, o status responde
 * `via: "key"` (a chave tem precedência) e a tela exige o Claude mesmo com o login.
 */
export function estadoDaMontagem({
  higgsfieldVia,
  higgsfield,
  claude,
}: {
  higgsfieldVia: "key" | "login" | null;
  higgsfield: EstadoDaConexao;
  claude: EstadoDaConexao;
}): EstadoDaConexao {
  if (higgsfieldVia === "login") return "on";
  if (claude === "on") return "on";
  // ainda lendo: espera antes de dizer que não deu para conferir (sem piscar a trava)
  if (claude === "conferindo" || higgsfield === "conferindo") return "conferindo";
  if (claude === "sem_verificacao" || higgsfield === "sem_verificacao") return "sem_verificacao";
  return "off";
}

/**
 * Conexões críticas: as do passo Conexões do onboarding (src/components/setup/
 * step-connections.tsx, com step-networks.tsx e step-media.tsx). Mantenha igual
 * ao passo Conexões. O conector do Claude também é crítico, mas não é
 * IntegrationId: entra como `claudeFalta` em decidirTrava. As outras (xai,
 * apify, render_worker) ficam fora da regra.
 */
export const CRITICAS: readonly IntegrationId[] = [
  "openai",
  "anthropic",
  "zernio",
  "treg",
  "higgsfield",
  "elevenlabs",
  "replicate",
  "heygen",
];

export type ModoDaTrava = "nenhum" | "modal" | "conector" | "ajustes";

/**
 * Uma ou várias conexões (regra do Samuel, 20/11): faltando UMA crítica, a trava
 * de hoje (modal ali mesmo; se for o Claude, o bloco do conector). Faltando DUAS
 * ou mais, uma faixa só que leva a Ajustes › Integrações. As não críticas
 * (`outras`) seguem com uma trava cada, em qualquer modo. A ordem de `faltam`
 * (a do fluxo) é mantida.
 */
export function decidirTrava({
  faltam,
  claudeFalta,
}: {
  faltam: readonly IntegrationId[];
  claudeFalta: boolean;
}): { modo: ModoDaTrava; criticas: IntegrationId[]; outras: IntegrationId[] } {
  const criticas = faltam.filter((id) => CRITICAS.includes(id));
  const outras = faltam.filter((id) => !CRITICAS.includes(id));
  const contagem = criticas.length + (claudeFalta ? 1 : 0);
  const modo: ModoDaTrava =
    contagem >= 2 ? "ajustes" : contagem === 1 ? (claudeFalta ? "conector" : "modal") : "nenhum";
  return { modo, criticas, outras };
}

/**
 * "o Replicate, a ElevenLabs e o seu Claude": nomes com artigo, "e" antes do último.
 * `nomeDoClaude` muda como o conector é chamado (para quem não é administrador, o
 * Claude é o do administrador).
 */
export function listaDeNomes(
  ids: readonly IntegrationId[],
  comClaude: boolean,
  nomeDoClaude = "o seu Claude",
): string {
  const nomes = ids.map((id) => nomeComArtigo(INTEGRATION_BY_ID[id]));
  if (comClaude) nomes.push(nomeDoClaude);
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/** Pedido pronto ao administrador quando faltam várias conexões (sem nome nem e-mail). */
export function textoDoPedidoDeVarias({
  acao,
  criticas,
  comClaude,
}: {
  acao: string;
  criticas: readonly IntegrationId[];
  comClaude: boolean;
}): string {
  return `Para eu ${acao.trim()}, conecte ${listaDeNomes(criticas, comClaude)} na Automação de Redes Sociais, em Ajustes › Integrações.`;
}

export type DecisaoUmaDas = "liberado" | "conferindo" | "sem_verificacao" | "falta";

/**
 * Ação que sai com UMA de várias conexões (voz: a ElevenLabs ou a HeyGen). Não é
 * "faltam 2": basta uma ligada. Alguma "on" libera, mesmo com outra ainda lendo
 * ou falhando. Sem nenhuma "on": alguma lendo é conferindo (a tela espera);
 * alguma leitura falhando é sem verificação ("Conferir de novo"); todas "off" é
 * falta (a tela oferece conectar qualquer uma delas).
 */
export function decidirUmaDas(estados: readonly EstadoDaConexao[]): DecisaoUmaDas {
  if (estados.some((estado) => estado === "on")) return "liberado";
  if (estados.some((estado) => estado === "conferindo")) return "conferindo";
  if (estados.some((estado) => estado === "sem_verificacao")) return "sem_verificacao";
  return "falta";
}

/** "a ElevenLabs ou a HeyGen": nomes com artigo, "ou" antes do último. */
export function listaDeAlternativas(ids: readonly IntegrationId[]): string {
  const nomes = ids.map((id) => nomeComArtigo(INTEGRATION_BY_ID[id]));
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} ou ${nomes[nomes.length - 1]}`;
}

/** Pedido pronto ao administrador quando basta uma de várias conexões. */
export function textoDoPedidoUmaDas({
  acao,
  ids,
}: {
  acao: string;
  ids: readonly IntegrationId[];
}): string {
  return `Para eu ${acao.trim()}, conecte ${listaDeAlternativas(ids)} na Automação de Redes Sociais, em Ajustes › Integrações.`;
}

/** O conector do Claude no parâmetro `faltam` de Ajustes (não é IntegrationId). */
export const CLAUDE_NA_LISTA = "claude";

/**
 * O que a faixa de várias conexões manda para Ajustes › Integrações em `?faltam=`:
 * as críticas que faltam e "claude", separados por vírgula.
 */
export function faltamParaUrl(criticas: readonly IntegrationId[], comClaude: boolean): string {
  return [...criticas, ...(comClaude ? [CLAUDE_NA_LISTA] : [])].join(",");
}

/**
 * `?faltam=` de Ajustes, validado: só críticas e "claude", sem repetir, na ordem
 * recebida. Qualquer outra coisa é descartada; nada sobrando, undefined.
 */
export function validarFaltam(valor: unknown): string | undefined {
  if (typeof valor !== "string") return undefined;
  const aceitos = new Set<string>([...CRITICAS, CLAUDE_NA_LISTA]);
  const ids = [...new Set(valor.split(",").map((parte) => parte.trim()))].filter((parte) =>
    aceitos.has(parte),
  );
  return ids.length ? ids.join(",") : undefined;
}

/** `?faltam=` já validado, separado em críticas e conector do Claude. */
export function lerFaltam(valor: string | undefined): {
  criticas: IntegrationId[];
  claude: boolean;
} | null {
  const validado = validarFaltam(valor);
  if (!validado) return null;
  const partes = validado.split(",");
  return {
    criticas: partes.filter((parte): parte is IntegrationId =>
      CRITICAS.includes(parte as IntegrationId),
    ),
    claude: partes.includes(CLAUDE_NA_LISTA),
  };
}

/** O que cada ação precisa ligado. Começa pequeno; cresce junto com cada trava nova. */
export const REQUISITOS: Record<string, IntegrationId[]> = {
  publicar: ["zernio"],
};

/** Artigo do nome na frase ("conecte a ElevenLabs"); o padrão é "o". */
const ARTIGO: Partial<Record<IntegrationId, "o" | "a">> = {
  elevenlabs: "a",
  heygen: "a",
  openai: "a",
  anthropic: "a",
};

/** Nome curto na frase, quando o do catálogo não cabe nela ("Treg AI" → "Treg"). */
const NOME_NA_FRASE: Partial<Record<IntegrationId, string>> = {
  treg: "Treg",
  anthropic: "chave do Claude",
  xai: "Grok",
};

/** Nome com artigo, para frases: "o Zernio", "a ElevenLabs", "o Treg". */
export function nomeComArtigo(item: Integration): string {
  return `${ARTIGO[item.id] ?? "o"} ${NOME_NA_FRASE[item.id] ?? item.name}`;
}

/** Primeira palavra da ação: o verbo no infinitivo ("publicar esta peça" → "publicar"). */
function verboDe(acao: string): string {
  return acao.trim().split(/\s+/)[0] ?? "";
}

/**
 * Pedido pronto que quem não é administrador copia e manda a um administrador.
 * `acao` é o verbo no infinitivo, com ou sem o objeto ("publicar" ou "publicar
 * esta peça"); com `objeto`, vale só o verbo dela, seguido do objeto. O caminho
 * "Ajustes › Integrações" é para o administrador, que é quem lê. Sem nome nem
 * e-mail de ninguém.
 */
export function textoDoPedidoAoAdmin({
  integracao,
  acao,
  objeto,
}: {
  integracao: Integration;
  acao: string;
  objeto?: string;
}): string {
  const alvo = objeto?.trim();
  const oQue = alvo ? `${verboDe(acao)} ${alvo}` : acao.trim();
  return `Para eu ${oQue}, conecte ${nomeComArtigo(integracao)} na Automação de Redes Sociais, em Ajustes › Integrações › ${integracao.name}.`;
}
