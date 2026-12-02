// _shared/chave-recusada.ts — chave de IA do cliente recusada pelo provedor
// (OpenAI, Claude pela chave de API, Grok). Puro, sem imports: o servidor
// (_shared/llm.ts, _shared/web-search.ts, store-secret) e a tela
// (src/lib/humanize-error.ts, Ajustes › IA e Integrações) leem daqui.
//
// Relato de 24/11/2026 (homologação): Ajustes mostrava a OpenAI "Conectado", a
// geração respondia 401 `expired_secret_key` e a tela dizia só "A IA do texto
// recusou a chave de API". Duas coisas mudam:
// 1. O servidor classifica a recusa e manda um CÓDIGO estável no erro, sem o
//    texto cru do provedor (que pode trazer o fim da chave):
//      Erro do provider de IA (openai, HTTP 401): chave_expirada
//      Erro do provider de IA (openai, HTTP 404): sem_acesso_ao_modelo (modelo: gpt-x)
//    O código vai na própria mensagem porque é ela que chega à tela por todos os
//    caminhos (envelope das funções, erro gravado na geração, detalhe do lote de
//    fotos). A tela traduz pelo código (fraseDaChaveRecusada).
// 2. Chave expirada ou inválida deixa um carimbo em `app_settings`
//    (`chave_recusada:<provedor>` = {motivo, em}). Ajustes mostra "Chave expirada"
//    no lugar de "Conectado". O carimbo sai quando uma chamada com a chave dá
//    certo e quando a pessoa salva ou apaga a chave (store-secret).

export type ProvedorDaChave = 'openai' | 'anthropic' | 'xai';

export const PROVEDORES_DA_CHAVE: readonly ProvedorDaChave[] = ['openai', 'anthropic', 'xai'];

export type MotivoDaChave =
  /** a chave existiu e venceu (OpenAI `expired_secret_key`) */
  | 'chave_expirada'
  /** a chave não existe, foi digitada errada, revogada ou desativada */
  | 'chave_invalida'
  /** a chave vale, mas é restrita e não pode gerar */
  | 'sem_permissao'
  /** a chave vale, mas não alcança o modelo escolhido (modelo ou projeto) */
  | 'sem_acesso_ao_modelo';

const MOTIVOS: readonly MotivoDaChave[] = ['chave_expirada', 'chave_invalida', 'sem_permissao', 'sem_acesso_ao_modelo'];

export interface ChaveRecusada {
  provedor: ProvedorDaChave;
  motivo: MotivoDaChave;
  /** o modelo escolhido, só em `sem_acesso_ao_modelo` */
  modelo?: string;
}

/** Segredo do cofre de cada provedor (a mesma lista de store-secret). */
export const SEGREDO_DO_PROVEDOR: Readonly<Record<ProvedorDaChave, string>> = {
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  xai: 'XAI_API_KEY',
};

export function provedorDoSegredo(segredo: string | null | undefined): ProvedorDaChave | null {
  return PROVEDORES_DA_CHAVE.find((p) => SEGREDO_DO_PROVEDOR[p] === segredo) ?? null;
}

/** O rótulo do provedor em _shared/llm.ts que usa a chave do cliente. */
export function provedorDoRotulo(rotulo: string): ProvedorDaChave | null {
  return (PROVEDORES_DA_CHAVE as readonly string[]).includes(rotulo) ? (rotulo as ProvedorDaChave) : null;
}

// ── Classificação (no servidor) ──────────────────────────────────────────────

const SALDO = /insufficient_quota|billing|credit balance|\bcredits?\b|spending limit|payment/i;
const EXPIRADA = /expired_secret_key|\bexpired\b|expirou/i;
const CHAVE_ERRADA = /incorrect api key|invalid[_ ]api[_ ]key|invalid x-api-key|authentication_error|revoked|deactivated|disabled/i;
const PERMISSAO = /missing scopes?|insufficient permissions?|missing[_ ]permission|permission_error|restricted/i;
const MODELO = /model_not_found|not_found_error|does not have access to (the )?model|does not exist or you do not have access|model[:` ]/i;

/**
 * Por que o provedor recusou: status e corpo da resposta (o corpo só serve para
 * escolher o motivo e nunca sai daqui). null quando não é recusa da chave nem do
 * modelo (sem saldo, limite, instabilidade, pedido inválido): o erro segue como é.
 */
export function motivoDaRecusa(status: number, corpo: string): MotivoDaChave | null {
  const texto = corpo ?? '';
  if (SALDO.test(texto)) return null;
  if (status === 401) {
    if (EXPIRADA.test(texto)) return 'chave_expirada';
    if (PERMISSAO.test(texto)) return 'sem_permissao';
    return 'chave_invalida';
  }
  if (status === 403) {
    if (MODELO.test(texto)) return 'sem_acesso_ao_modelo';
    if (EXPIRADA.test(texto)) return 'chave_expirada';
    if (CHAVE_ERRADA.test(texto)) return 'chave_invalida';
    if (PERMISSAO.test(texto)) return 'sem_permissao';
    // país não atendido e outros 403 que não falam da chave: segue como é
    return null;
  }
  if (status === 404) return MODELO.test(texto) ? 'sem_acesso_ao_modelo' : null;
  if (status === 400) {
    // a xAI responde 400 para chave errada; a OpenAI, para modelo inexistente
    if (/incorrect api key|invalid[_ ]api[_ ]key/i.test(texto)) return 'chave_invalida';
    if (/model_not_found/i.test(texto)) return 'sem_acesso_ao_modelo';
  }
  return null;
}

/** Só chave vencida ou inválida marca a conexão: sem permissão e modelo são da escolha, não da chave. */
export function carimbaAChave(motivo: MotivoDaChave): motivo is 'chave_expirada' | 'chave_invalida' {
  return motivo === 'chave_expirada' || motivo === 'chave_invalida';
}

/** O modelo na mensagem: curto e sem parênteses (é o id escolhido, nunca texto do provedor). */
function modeloLimpo(modelo: string | undefined): string | undefined {
  const m = (modelo ?? '').replace(/[()\s]+/g, ' ').trim().slice(0, 80);
  return m || undefined;
}

/** A mensagem do erro, no formato estável que a tela lê (lerChaveRecusada). */
export function mensagemDaRecusa(recusa: ChaveRecusada, status: number): string {
  const base = `Erro do provider de IA (${recusa.provedor}, HTTP ${status}): ${recusa.motivo}`;
  const modelo = recusa.motivo === 'sem_acesso_ao_modelo' ? modeloLimpo(recusa.modelo) : undefined;
  return modelo ? `${base} (modelo: ${modelo})` : base;
}

/**
 * Tira da frase o que parece chave (a OpenAI devolve `sk-proj-****abcd` no 401).
 * Vale para o registro (log) e o detalhe gravado do erro.
 */
export function semChave(texto: string): string {
  return texto
    .replace(/\b(sk-ant-|sk-proj-|sk-|xai-)[A-Za-z0-9*_.\-…]+/g, '$1…')
    // a xAI mascara a chave do jeito dela ("xa***yz"): o que vem depois de "provided:" sai
    .replace(/(API key provided:\s*)[^\s"',]+/gi, '$1…');
}

// ── Leitura e frase (na tela) ────────────────────────────────────────────────

const FORMATO =
  /^Erro do provider de IA \((openai|anthropic|xai), HTTP \d{3}\): (chave_expirada|chave_invalida|sem_permissao|sem_acesso_ao_modelo)\b(?: \(modelo: ([^)]{1,80})\))?/;
const FORMATO_ANTIGO = /^Erro do provider de IA \((openai|anthropic|xai), HTTP (\d{3})\):\s*([\s\S]*)$/;

/**
 * A recusa dentro de uma mensagem de erro: o formato estável ou, de um servidor
 * anterior, o texto cru do provedor (só classificado, nunca mostrado). null
 * quando a mensagem é outra coisa.
 */
export function lerChaveRecusada(mensagem: string | null | undefined): ChaveRecusada | null {
  const texto = (mensagem ?? '').trim();
  const novo = FORMATO.exec(texto);
  if (novo) {
    const modelo = novo[3]?.trim();
    return { provedor: novo[1] as ProvedorDaChave, motivo: novo[2] as MotivoDaChave, ...(modelo ? { modelo } : {}) };
  }
  const antigo = FORMATO_ANTIGO.exec(texto);
  if (!antigo) return null;
  const motivo = motivoDaRecusa(Number(antigo[2]), antigo[3]);
  return motivo ? { provedor: antigo[1] as ProvedorDaChave, motivo } : null;
}

const NOMES: Readonly<Record<ProvedorDaChave, { da: string; painel: string }>> = {
  openai: { da: 'da OpenAI', painel: 'no painel da OpenAI' },
  anthropic: { da: 'de API do Claude', painel: 'na Claude Platform' },
  xai: { da: 'da xAI', painel: 'no console da xAI' },
};

/** Onde a chave se troca: em Ajustes › IA, "Suas chaves de IA" (também em Integrações). */
export const ONDE_TROCAR = 'Ajustes › IA';

/** A frase da tela: o provedor, a causa e o próximo passo. */
export function fraseDaChaveRecusada(recusa: ChaveRecusada): string {
  const { da, painel } = NOMES[recusa.provedor];
  switch (recusa.motivo) {
    case 'chave_expirada':
      return `A sua chave ${da} expirou. Crie uma chave nova ${painel} e cole em ${ONDE_TROCAR}.`;
    case 'chave_invalida':
      return `A sua chave ${da} foi recusada: ela é inválida ou foi revogada. Crie uma chave nova ${painel} e cole em ${ONDE_TROCAR}.`;
    case 'sem_permissao':
      return `A sua chave ${da} não tem permissão para gerar: é uma chave restrita. Crie uma chave com acesso completo ${painel} e cole em ${ONDE_TROCAR}.`;
    case 'sem_acesso_ao_modelo': {
      const modelo = recusa.modelo ? `ao modelo ${recusa.modelo}` : 'ao modelo escolhido';
      return `A sua chave ${da} não tem acesso ${modelo}. Escolha outro em ${ONDE_TROCAR} ou libere o modelo ${painel}.`;
    }
  }
}

const FRASE =
  /^A sua chave (da OpenAI|de API do Claude|da xAI) (expirou|foi recusada|não tem permissão|não tem acesso (?:ao modelo (\S+?)\.?\s|ao modelo escolhido))/;
const PROVEDOR_DA_FRASE: Readonly<Record<string, ProvedorDaChave>> = {
  'da OpenAI': 'openai',
  'de API do Claude': 'anthropic',
  'da xAI': 'xai',
};
const MOTIVO_DA_FRASE: Readonly<Record<string, MotivoDaChave>> = {
  expirou: 'chave_expirada',
  'foi recusada': 'chave_invalida',
  'não tem permissão': 'sem_permissao',
};

/**
 * A recusa numa mensagem crua OU já traduzida (a frase de fraseDaChaveRecusada):
 * muitas telas recebem o erro já em português e ainda precisam saber qual chave
 * trocar (botão "Trocar a chave", releitura do estado).
 */
export function chaveRecusadaNoTexto(texto: string | null | undefined): ChaveRecusada | null {
  const lida = lerChaveRecusada(texto);
  if (lida) return lida;
  const frase = FRASE.exec((texto ?? '').trim());
  if (!frase) return null;
  const provedor = PROVEDOR_DA_FRASE[frase[1]];
  const motivo = MOTIVO_DA_FRASE[frase[2]] ?? 'sem_acesso_ao_modelo';
  return { provedor, motivo, ...(frase[3] ? { modelo: frase[3] } : {}) };
}

// ── Carimbo em app_settings ──────────────────────────────────────────────────

export interface Carimbo {
  motivo: 'chave_expirada' | 'chave_invalida';
  /** ISO 8601 de quando o provedor recusou */
  em: string;
}

export function chaveDoCarimbo(provedor: ProvedorDaChave): string {
  return `chave_recusada:${provedor}`;
}

export function valorDoCarimbo(motivo: Carimbo['motivo'], agora: Date = new Date()): Carimbo {
  return { motivo, em: agora.toISOString() };
}

/** O carimbo lido de app_settings (valor desconhecido vira null). */
export function lerCarimbo(valor: unknown): Carimbo | null {
  if (!valor || typeof valor !== 'object') return null;
  const { motivo, em } = valor as { motivo?: unknown; em?: unknown };
  if ((motivo !== 'chave_expirada' && motivo !== 'chave_invalida') || typeof em !== 'string') return null;
  return { motivo, em };
}

/** O rótulo curto do estado, no lugar de "Conectado". */
export function rotuloDoCarimbo(carimbo: Carimbo): 'Chave expirada' | 'Chave recusada' {
  return carimbo.motivo === 'chave_expirada' ? 'Chave expirada' : 'Chave recusada';
}

/** A frase do modal da integração: o que houve com a chave salva e o que fazer ali. */
export function fraseDoCarimbo(provedor: ProvedorDaChave, carimbo: Carimbo): string {
  const { painel } = NOMES[provedor];
  return carimbo.motivo === 'chave_expirada'
    ? `A chave salva expirou e não gera mais nada. Crie uma chave nova ${painel} e cole aqui.`
    : `A chave salva foi recusada: ela é inválida ou foi revogada. Crie uma chave nova ${painel} e cole aqui.`;
}

/**
 * Salvou ou apagou a chave de um provedor de IA: o carimbo de antes deixa de
 * valer (store-secret). `apagar` recebe a key de app_settings. Devolve false
 * quando o segredo não é de provedor de IA (nada a apagar). Nunca lança.
 */
export async function esquecerCarimboDoSegredo(
  segredo: string,
  apagar: (key: string) => PromiseLike<{ error: unknown }>,
): Promise<boolean> {
  const provedor = provedorDoSegredo(segredo);
  if (!provedor) return false;
  try {
    const { error } = await apagar(chaveDoCarimbo(provedor));
    if (error) console.warn(`[chave-recusada] carimbo de ${provedor} não saiu`);
  } catch {
    console.warn(`[chave-recusada] carimbo de ${provedor} não saiu`);
  }
  return true;
}

/** Lista para o teste conferir que o formato cobre todos os motivos. */
export const MOTIVOS_DA_CHAVE = MOTIVOS;
