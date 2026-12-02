// Números do perfil pessoal do LinkedIn: GET /v1/accounts/{accountId}/linkedin-aggregate-analytics
// (docs.zernio.com, lida em 23/11/2026). Cobre toda publicação do membro, feita pelo
// Zernio ou não; o daily-metrics por conta só traz as feitas pelo Zernio, e o perfil
// pessoal ficava quase vazio no Desempenho. Página de empresa usa /v1/analytics.
//
// Testado em linkedin-aggregate_test.ts (com o fetch simulado): o index.ts só delega a
// atenderPerfilDoLinkedin, que monta o pedido, registra a forma da resposta e traduz as
// recusas que a tela trata como estado, não como erro.

import { errorResponse, jsonResponse } from '../_shared/cors.ts';
import { ZernioError, zernioFetch } from '../_shared/zernio.ts';

export const LINKEDIN_AGGREGATE_REPORT = 'linkedin-aggregate';

/** O mesmo formato de account_id aceito nas outras ações desta função. */
const ACCOUNT_ID = /^[A-Za-z0-9_-]{6,64}$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const AGREGACOES = new Set(['TOTAL', 'DAILY']);

export type PedidoDoPerfil =
  | { path: string; query: Record<string, string> }
  | { erro: string };

/**
 * O pedido ao Zernio a partir dos params da tela: só a conta (no caminho), a agregação
 * e o período. Valor presente e fora do formato é recusado (nunca vira outro período
 * em silêncio); ausente, o Zernio usa o padrão dele (TOTAL, até hoje).
 */
export function pedidoDoPerfil(params: unknown): PedidoDoPerfil {
  const p = (typeof params === 'object' && params !== null && !Array.isArray(params)
    ? params
    : {}) as Record<string, unknown>;
  const accountId = typeof p.accountId === 'string' ? p.accountId.trim() : '';
  if (!ACCOUNT_ID.test(accountId)) return { erro: 'Conta inválida.' };

  const query: Record<string, string> = {};
  if (p.aggregation !== undefined) {
    const aggregation = typeof p.aggregation === 'string' ? p.aggregation.trim().toUpperCase() : '';
    if (!AGREGACOES.has(aggregation)) return { erro: 'Agregação inválida. Use TOTAL ou DAILY.' };
    query.aggregation = aggregation;
  }
  for (const key of ['fromDate', 'toDate'] as const) {
    if (p[key] === undefined) continue;
    const value = typeof p[key] === 'string' ? (p[key] as string).trim() : '';
    if (!DIA.test(value)) return { erro: 'Período inválido. Use AAAA-MM-DD.' };
    query[key] = value;
  }
  return { path: `/v1/accounts/${accountId}/linkedin-aggregate-analytics`, query };
}

/** A recusa que a tela mostra como estado: reconectar, plano, ou conta que não é perfil pessoal. */
export type BloqueioDoPerfil = 'reconnect' | 'plan' | 'unsupported';

/**
 * Por que o Zernio recusou, em palavras fixas nossas (nunca a mensagem crua dele). Os
 * cinco primeiros vão na resposta `{ blocked, motivo }`; os outros só no log, porque a
 * recusa segue como erro.
 */
export type MotivoDoPerfil =
  | 'missing_scope'
  | 'payment'
  | 'plan'
  | 'not_personal'
  | 'not_found'
  | 'invalid_request'
  | 'forbidden'
  | 'rate_limited'
  | 'upstream'
  | 'other';

export interface RecusaDoPerfil {
  /** null: a recusa segue como erro (a tela cai na leitura de sempre pelo caminho de erro) */
  blocked: BloqueioDoPerfil | null;
  motivo: MotivoDoPerfil;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Code, mensagem e os textos do corpo (do topo e de `error`): onde a causa pode estar. */
function textoDoErro(code: string, message: string, details: unknown): string {
  const partes = [code, message];
  const d = isRecord(details) ? details : {};
  for (const fonte of [d, isRecord(d.error) ? d.error : {}]) {
    for (const valor of Object.values(fonte)) if (typeof valor === 'string') partes.push(valor);
  }
  return partes.join(' ');
}

const FALTA_PERMISSAO = /missing_scope|scope|reconnect|r_member_postanalytics|permission/i;
const PAGAMENTO = /payment|billing|card|invoice|pagamento/i;
const NAO_E_PERFIL = /\b(organi[sz]ations?|orgs?|company|companies|pages?|personal)\b|\/v1\/analytics\b/i;

/**
 * Traduz o erro do Zernio (status, code, message e details do ZernioError) num estado da
 * tela, com o motivo:
 * - 403 por falta de `r_member_postAnalytics` → reconnect (`missing_scope`). O zernioFetch
 *   só fica com o code do corpo quando `error` é objeto, e só guarda o corpo inteiro em
 *   `details` quando ele não tem um campo `details`: por isso também vale a mensagem que
 *   cita scope, reconnect, a permissão ou `r_member_postAnalytics`;
 * - 402 → plan: `payment` quando fala de pagamento (cobrança, cartão), senão `plan`;
 * - 400 que diz que a conta não é perfil pessoal (organização, empresa, página) →
 *   unsupported (`not_personal`); 404 → unsupported (`not_found`). A tela fica com a
 *   leitura de sempre;
 * - 400 de validação (data, intervalo, parâmetro), outro 403, 429 e 5xx seguem como erro.
 */
export function recusaDoPerfil(status: number, code: string, message: string, details: unknown): RecusaDoPerfil {
  const texto = textoDoErro(code, message, details);
  if (status === 403) {
    return FALTA_PERMISSAO.test(texto)
      ? { blocked: 'reconnect', motivo: 'missing_scope' }
      : { blocked: null, motivo: 'forbidden' };
  }
  if (status === 402) return { blocked: 'plan', motivo: PAGAMENTO.test(texto) ? 'payment' : 'plan' };
  if (status === 404) return { blocked: 'unsupported', motivo: 'not_found' };
  if (status === 400) {
    return NAO_E_PERFIL.test(texto)
      ? { blocked: 'unsupported', motivo: 'not_personal' }
      : { blocked: null, motivo: 'invalid_request' };
  }
  if (status === 429) return { blocked: null, motivo: 'rate_limited' };
  if (status >= 500) return { blocked: null, motivo: 'upstream' };
  return { blocked: null, motivo: 'other' };
}

/** Texto do Zernio para o log: sem e-mail, @, id ou data, e curto. */
export function semDadoPessoal(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/@[\w.]{2,}/g, '<@>')
    .replace(/\d{4}-\d{2}-\d{2}[\dT:.Z+-]*/g, '<data>')
    // id: 16+ caracteres com algum dígito (o nome da permissão, sem dígito, fica)
    .replace(/\b(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{16,}\b/g, '<id>')
    .slice(0, 200);
}

// ── A forma da resposta 200, para o log ──────────────────────────────────────
// A documentação diz só "date/count pairs" por métrica: o primeiro teste real precisa
// mostrar como a resposta veio. Só nomes de chaves e tipos, nunca valores, @, ids ou datas.

const tipo = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/** Nome de chave que pode ir ao log: data e número viram <data>; o que não é nome viraria dado. */
const nomeSeguro = (k: string): string =>
  /^\d{4}-\d{2}-\d{2}/.test(k) || /^\d+$/.test(k)
    ? '<data>'
    : /^[A-Za-z_][A-Za-z0-9_]{0,48}$/.test(k)
      ? k
      : '<chave>';

function chavesETipos(o: Record<string, unknown>, nivel: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    const nome = nomeSeguro(k);
    if (nome in out) continue; // um mapa de datas vira uma linha só
    out[nome] = nivel > 0 && isRecord(v) ? chavesETipos(v, nivel - 1) : tipo(v);
  }
  return out;
}

function formaDoItem(item: unknown): unknown {
  if (Array.isArray(item)) return item.slice(0, 4).map(tipo); // tupla: os tipos de cada posição
  return isRecord(item) ? chavesETipos(item, 1) : tipo(item);
}

function formaDaSerie(serie: unknown): Record<string, unknown> {
  if (Array.isArray(serie)) return { tipo: 'array', primeiro: serie.length ? formaDoItem(serie[0]) : null };
  if (isRecord(serie)) return { tipo: 'object', chaves: chavesETipos(serie, 1) };
  return { tipo: tipo(serie) };
}

/**
 * A forma da resposta: as chaves do topo e seus tipos; as chaves de `analytics`; e, para
 * cada série, o tipo e as chaves e tipos do primeiro item (`primeiro: null` = vazia).
 */
export function formaDaResposta(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return { tipo: tipo(raw) };
  const analytics = raw.analytics;
  let series: unknown;
  if (isRecord(analytics)) {
    const porNome: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(analytics)) {
      const nome = nomeSeguro(k);
      if (!(nome in porNome)) porNome[nome] = formaDaSerie(v);
    }
    series = porNome;
  } else {
    series = formaDaSerie(analytics);
  }
  return { topo: chavesETipos(raw, 0), analytics: series };
}

/**
 * O relatório do perfil inteiro: pede ao Zernio, registra a forma da resposta 200 e
 * traduz as recusas. Falta de permissão, plano ou pagamento e conta que não é perfil
 * pessoal voltam 200 com `{ blocked, motivo }`; os demais erros seguem lançados (o
 * index.ts os devolve como erro, e a tela fica com a leitura de sempre). Toda recusa vai
 * ao log com status, code, motivo e a mensagem sem dado pessoal.
 */
export async function atenderPerfilDoLinkedin(
  apiKey: string,
  params: unknown,
  buscar: typeof zernioFetch = zernioFetch,
): Promise<Response> {
  const pedido = pedidoDoPerfil(params);
  if ('erro' in pedido) return errorResponse(400, 'invalid_input', pedido.erro);
  try {
    const resposta = await buscar(apiKey, pedido.path, { query: pedido.query });
    console.info('[zernio-proxy] linkedin-aggregate forma:', JSON.stringify(formaDaResposta(resposta)));
    return jsonResponse(resposta);
  } catch (err) {
    if (!(err instanceof ZernioError)) throw err;
    const recusa = recusaDoPerfil(err.status, err.code, err.message, err.details);
    console.warn(
      '[zernio-proxy] linkedin-aggregate recusado:',
      JSON.stringify({
        status: err.status,
        code: semDadoPessoal(err.code),
        motivo: recusa.motivo,
        blocked: recusa.blocked,
        mensagem: semDadoPessoal(err.message),
      }),
    );
    if (recusa.blocked) return jsonResponse({ blocked: recusa.blocked, motivo: recusa.motivo });
    throw err;
  }
}
