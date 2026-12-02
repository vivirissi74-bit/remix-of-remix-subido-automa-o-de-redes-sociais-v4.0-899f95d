// Antes de gravar uma chave, uma chamada de teste ao provedor. A chave só era
// conferida pelo formato: uma errada e bem formada ganhava "conectado" e a
// falha só aparecia ao gerar ou publicar.
//
// Só entram aqui endpoints de LEITURA DE CONTA OU LISTAGEM, que não gastam
// crédito. Os que o app já chamava sem custo (ElevenLabs, HeyGen, Replicate,
// Zernio) e a listagem de modelos da OpenAI. Provedor sem um
// endpoint assim conhecido NÃO é chamado: a chave é gravada sem conferência
// (Higgsfield, Treg, Tavily, Firecrawl, Grok, Apify, Modal).
//
// Desfechos (decisão do Samuel, 12/11/2026: recusada não grava, e a tela diz o porquê):
//   ok             o provedor aceitou a chave
//   invalida       a chave não existe ou foi digitada errada: NÃO grava
//   revogada       a chave existiu, mas foi revogada, desativada ou expirou: NÃO grava
//   sem_permissao  a chave vale, mas não pode ler a conta (chave restrita): NÃO grava
//   sem_saldo      a chave está certa, a conta está sem saldo ou sem plano: GRAVA e avisa
//   sem_resposta   fora do ar, lento ou resposta que não diz nada sobre a chave:
//                  GRAVA e avisa que não deu para conferir
//   sem_teste      provedor sem chamada gratuita conhecida: grava como antes
// O texto cru do provedor nunca sai daqui: só serve para escolher o desfecho.

export type TesteDaChave =
  | 'ok' | 'invalida' | 'revogada' | 'sem_permissao' | 'sem_saldo' | 'sem_resposta' | 'sem_teste';

/** Desfechos em que nada é gravado. */
export const chaveRecusada = (t: TesteDaChave) =>
  t === 'invalida' || t === 'revogada' || t === 'sem_permissao';

/** Tempo limite curto: salvar a chave não pode ficar preso num provedor lento. */
export const TESTE_TIMEOUT_MS = 6_000;

interface Sonda {
  provedor: string;
  /** onde a pessoa copia ou cria a chave, para a frase do próximo passo */
  onde: string;
  url: string;
  headers: (key: string) => Record<string, string>;
}

const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

const SONDAS: Record<string, Sonda> = {
  // listagem de modelos: não gera nada
  OPENAI_API_KEY: {
    provedor: 'A OpenAI', onde: 'platform.openai.com, na página de chaves de API',
    url: 'https://api.openai.com/v1/models', headers: bearer,
  },
  // A chave da Anthropic é conferida por uma sonda que vem de fora (o index passa
  // `conferirChaveAnthropic`, de _shared/llm.ts): só o cliente de IA fala com a
  // API dela (regra guardada por claude-rotina_test.ts).
  // conta do Replicate (a mesma leitura de provider-credits)
  REPLICATE_API_TOKEN: {
    provedor: 'O Replicate', onde: 'replicate.com, nas configurações da conta',
    url: 'https://api.replicate.com/v1/account', headers: bearer,
  },
  // plano da ElevenLabs (a mesma leitura de provider-credits)
  ELEVEN_API_KEY: {
    provedor: 'A ElevenLabs', onde: 'elevenlabs.io, no perfil, na página de chaves de API',
    url: 'https://api.elevenlabs.io/v1/user/subscription',
    headers: (key) => ({ 'xi-api-key': key }),
  },
  // conta da HeyGen (a mesma leitura de provider-credits)
  HEYGEN_API_KEY: {
    provedor: 'A HeyGen', onde: 'platform.heygen.com, na página de chaves de API',
    url: 'https://api.heygen.com/v3/users/me',
    headers: (key) => ({ 'x-api-key': key }),
  },
  // perfis do Zernio (a listagem que a tela Contas já faz)
  ZERNIO_API_KEY: {
    provedor: 'O Zernio', onde: 'zernio.com, na página de chaves de API',
    url: 'https://zernio.com/api/v1/profiles', headers: bearer,
  },
};

/** Sonda que não é um GET simples: devolve status e corpo, ou null sem resposta. */
export type SondaExterna = (key: string) => Promise<{ status: number; corpo: string } | null>;

/** Nome e lugar da chave dos provedores conferidos por sonda externa. */
const ROTULOS_EXTERNOS: Record<string, { provedor: string; onde: string }> = {
  ANTHROPIC_API_KEY: { provedor: 'A Anthropic', onde: 'console.anthropic.com, na página de chaves de API' },
};

/** Nomes com chamada de teste (para a tela e os testes saberem o que é conferido). */
export const CHAVES_COM_TESTE = Object.keys(SONDAS);

const SALDO = /insufficient[_ ]?(quota|credit|fund|balance)|quota[_ ]exceeded|payment[_ ]?(method|required)|billing|no[_ ]?(credit|balance)|out of credit|credit balance|subscription (required|expired|inactive)|plan (required|expired)|upgrade your plan/i;
const REVOGADA = /revoked|expired|deactivated|disabled|deleted|no longer (valid|active)|inactive (api )?key/i;
const PERMISSAO = /missing[_ ]permission|insufficient[_ ]permission|permission|not allowed|forbidden|scope|restricted/i;

/** Lê status e corpo do provedor e escolhe o desfecho (puro; o corpo não sai daqui). */
export function classificarResposta(status: number, corpo: string): TesteDaChave {
  if (status >= 200 && status < 300) return 'ok';
  // sem saldo ou sem plano: a chave está certa, quem falta é o pagamento
  if (status === 402 || SALDO.test(corpo)) return 'sem_saldo';
  if (status === 401) {
    if (REVOGADA.test(corpo)) return 'revogada';
    // chave válida e restrita também volta 401 em alguns provedores (ElevenLabs)
    if (/missing[_ ]permission|insufficient[_ ]permission/i.test(corpo)) return 'sem_permissao';
    return 'invalida';
  }
  if (status === 403) return REVOGADA.test(corpo) && !PERMISSAO.test(corpo) ? 'revogada' : 'sem_permissao';
  // 429 (limite), 5xx e o resto: nada disso diz se a chave vale
  return 'sem_resposta';
}

export async function testarChave(
  name: string,
  value: string,
  fetchFn: typeof fetch = fetch,
  externas: Record<string, SondaExterna> = {},
): Promise<TesteDaChave> {
  const externa = externas[name];
  if (externa && ROTULOS_EXTERNOS[name]) {
    try {
      const r = await externa(value);
      return r ? classificarResposta(r.status, r.corpo) : 'sem_resposta';
    } catch {
      return 'sem_resposta';
    }
  }
  const sonda = SONDAS[name];
  if (!sonda) return 'sem_teste';
  try {
    const res = await fetchFn(sonda.url, {
      method: 'GET',
      headers: sonda.headers(value),
      signal: AbortSignal.timeout(TESTE_TIMEOUT_MS),
    });
    if (res.ok) {
      await res.body?.cancel();
      return 'ok';
    }
    const corpo = (await res.text().catch(() => '')).slice(0, 2_000);
    return classificarResposta(res.status, corpo);
  } catch {
    return 'sem_resposta';
  }
}

/**
 * Frase para a tela, junto do campo da chave: o que aconteceu e o que fazer.
 * null quando não há o que dizer (ok, sem_teste).
 */
export function avisoDoTeste(name: string, teste: TesteDaChave): string | null {
  const sonda = SONDAS[name] ?? ROTULOS_EXTERNOS[name];
  if (!sonda) return null;
  const { provedor, onde } = sonda;
  switch (teste) {
    case 'invalida':
      return `${provedor} recusou esta chave: ela não existe ou foi digitada errada. Nada foi salvo. Copie de novo em ${onde} (inteira, sem espaço) e cole aqui.`;
    case 'revogada':
      return `${provedor} recusou esta chave: ela foi revogada ou expirou. Nada foi salvo. Crie uma chave nova em ${onde} e cole aqui.`;
    case 'sem_permissao':
      return `${provedor} recusou esta chave: ela não tem permissão para ler a conta, e o app precisa disso. Nada foi salvo. Crie uma chave com acesso completo em ${onde} e cole aqui.`;
    case 'sem_saldo':
      return `Chave salva. Ela está certa, mas a conta está sem saldo ou sem plano ativo: coloque créditos em ${onde.split(',')[0]} antes de gerar.`;
    case 'sem_resposta':
      return `Chave salva, mas não deu para conferir agora: ${provedor.replace(/^[AO] /, (a) => a.toLowerCase())} não respondeu. Se a primeira geração falhar, cole a chave de novo.`;
    default:
      return null;
  }
}
