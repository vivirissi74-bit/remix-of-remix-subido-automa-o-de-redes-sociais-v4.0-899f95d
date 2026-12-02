// _shared/treg.ts — chamada ao Treg (treg.to) com a chave do cliente.
//
// O Treg é um endereço só para vários provedores de dados: a gente manda o
// token da conta do cliente e o id do endpoint, ele põe a credencial do
// provedor do lado dele e cobra do saldo pré-pago do cliente.
//
// Regras:
// - O token (TREG_API_TOKEN) vem SEMPRE do Vault via get_vault_secret pelo
//   caller; este módulo só recebe o valor já resolvido e nunca o loga.
// - Toda chamada leva teto de gasto (X-Treg-Route-Max-Cost). O padrão do Treg
//   é US$ 1,00 por chamada; aqui o caller diz o teto (reference-costs.ts).
// - Sem saldo, sem chave ou teto estourado NÃO se contorna por outro caminho:
//   o erro sobe com o motivo e a tela oferece a saída sem custo.
//
// Contrato HTTP (treg.to/docs e treg.to/skill.md, lidos em 10/11/2026):
//   <método do provedor> https://treg.to/call/<endpoint_id>?<consulta>
//   (roteada, treg.<rede>.<capacidade>: POST com o corpo JSON; resposta
//   {output, raw, _treg})
//   cabeçalho X-Treg-Token; resposta = corpo do provedor;
//   X-Treg-Cost-Micro = micro-dólares cobrados; X-Treg-Call-Id = id da chamada;
//   X-Treg-Upstream-Failed = o provedor falhou num corpo 2xx (sem resultado).
//   402 insufficient_balance / route_max_cost · 403 funds_required ·
//   429 com retry_after_s · 502 route_failed · 401 token inválido.

const TREG_BASE = 'https://treg.to';
const TIMEOUT_MS = 45_000;

export type TregErrorCode =
  | 'invalid_token'
  | 'no_balance'
  | 'ceiling'
  | 'rate_limited'
  | 'upstream'
  | 'timeout'
  | 'failed';

/** Mensagem pronta para a tela: diz o motivo e o próximo passo. */
const MESSAGES: Record<TregErrorCode, string> = {
  invalid_token: 'O Treg recusou o token. Confira o token em Ajustes › Integrações.',
  no_balance: 'Sua conta Treg está sem saldo. Recarregue no Treg ou envie os prints dos slides.',
  ceiling: 'Essa leitura passou do teto de custo. Envie os prints dos slides.',
  rate_limited: 'O Treg pediu para esperar um pouco. Tente de novo em um minuto.',
  upstream: 'O provedor não conseguiu ler esse post agora. Tente de novo ou envie os prints dos slides.',
  timeout: 'A leitura demorou demais. Tente de novo ou envie os prints dos slides.',
  failed: 'Não deu para ler esse post pelo Treg. Tente de novo ou envie os prints dos slides.',
};

export class TregError extends Error {
  status: number;
  code: TregErrorCode;
  constructor(status: number, code: TregErrorCode) {
    super(MESSAGES[code]);
    this.name = 'TregError';
    this.status = status;
    this.code = code;
  }
}

/** Erro que outro provedor não resolve: a conta é a mesma. */
export function isFatalTregError(error: unknown): boolean {
  return (
    error instanceof TregError &&
    (error.code === 'invalid_token' || error.code === 'no_balance' || error.code === 'rate_limited')
  );
}

export interface TregCallInput {
  endpoint: string;
  query: Record<string, string>;
  /**
   * corpo JSON: as ferramentas roteadas do Treg (treg.<rede>.<capacidade>) são POST
   * com o corpo; sem ele, GET com a consulta (as dos provedores)
   */
  body?: Record<string, unknown>;
  /** teto desta chamada, em dólar */
  maxUsd: number;
  /** repetir com a MESMA chave não cobra de novo (vale 24 h no Treg) */
  idempotencyKey?: string;
}

export interface TregCallResult {
  body: unknown;
  cost_usd: number | null;
  call_id: string | null;
}

export interface TregOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

function errorCode(status: number, detail: string): TregErrorCode {
  if (status === 401) return 'invalid_token';
  if (status === 402 && detail.includes('route_max_cost')) return 'ceiling';
  if (status === 402 || (status === 403 && /funds_required|own_key_required/.test(detail))) return 'no_balance';
  if (status === 403) return 'invalid_token';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'upstream';
  return 'failed';
}

export async function tregCall(token: string, input: TregCallInput, options: TregOptions = {}): Promise<TregCallResult> {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(input.endpoint)) throw new TregError(400, 'failed');
  const url = new URL(`${TREG_BASE}/call/${input.endpoint}`);
  for (const [key, value] of Object.entries(input.query)) url.searchParams.set(key, value);

  const headers: Record<string, string> = {
    'X-Treg-Token': token,
    'X-Treg-Route-Max-Cost': String(input.maxUsd),
    Accept: 'application/json',
  };
  if (input.idempotencyKey) headers['Idempotency-Key'] = input.idempotencyKey;
  if (input.body) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS);
  let response: Response;
  try {
    // endereço fixo do Treg (não vem do usuário), sem seguir redirecionamento
    response = await (options.fetch ?? fetch)(url, {
      method: input.body ? 'POST' : 'GET',
      headers,
      body: input.body ? JSON.stringify(input.body) : undefined,
      redirect: 'error',
      signal: controller.signal,
    });
  } catch (error) {
    throw new TregError(504, error instanceof DOMException && error.name === 'AbortError' ? 'timeout' : 'failed');
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  if (!response.ok) throw new TregError(response.status, errorCode(response.status, text.slice(0, 2000)));
  if (response.headers.get('x-treg-upstream-failed')) throw new TregError(502, 'upstream');

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new TregError(502, 'upstream');
  }
  const micro = Number(response.headers.get('x-treg-cost-micro'));
  return {
    body,
    cost_usd: response.headers.has('x-treg-cost-micro') && Number.isFinite(micro) && micro >= 0 ? micro / 1e6 : null,
    call_id: response.headers.get('x-treg-call-id'),
  };
}
