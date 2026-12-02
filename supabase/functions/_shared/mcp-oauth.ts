// mcp-oauth — regras do "Conectar" pelo Claude (spec MCP 2025-06-18, OAuth 2.1 com
// PKCE e registro dinâmico). Só cliente público, só S256, e o retorno só vai para o
// próprio Claude: quem autoriza é um administrador, então redirecionar para
// qualquer site entregaria o acesso da marca.

export const CODE_MINUTES = 5;
/** Endereços exatos: um redirecionamento aberto em subdomínio entregaria o código. */
const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export const validVerifier = (value: unknown): value is string => typeof value === 'string' && VERIFIER.test(value);
export const validChallenge = (value: unknown): value is string => typeof value === 'string' && CHALLENGE.test(value);

export const isClaudeCallback = (uri: unknown) => typeof uri === 'string' && CLAUDE_CALLBACKS.includes(uri);

/** Prévia do Lovable não vale como endereço do app. */
export const isPreviewOrigin = (origin: string) => /lovableproject\.com$|id-preview--/.test(origin);

export function validRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string') return false;
  try {
    const url = new URL(uri);
    if (url.hash || url.username || url.password) return false;
    if (LOCAL_HOSTS.includes(url.hostname)) return url.protocol === 'http:' || url.protocol === 'https:';
    return CLAUDE_CALLBACKS.includes(uri);
  } catch {
    return false;
  }
}

export const resourceMetadata = (base: string) => ({
  resource: base,
  authorization_servers: [base],
  bearer_methods_supported: ['header'],
});

export const serverMetadata = (base: string) => ({
  issuer: base,
  authorization_endpoint: `${base}/authorize`,
  token_endpoint: `${base}/token`,
  registration_endpoint: `${base}/register`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: ['content-engine'],
  // campos exigidos por quem descobre pelo caminho do openid-configuration, o único
  // que este host permite servir; o conector não emite id_token
  jwks_uri: `${base}/jwks`,
  subject_types_supported: ['public'],
  id_token_signing_alg_values_supported: ['RS256'],
});

export const wwwAuthenticate = (base: string) =>
  `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`;

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** code_challenge = BASE64URL(SHA256(verifier)), sem preenchimento. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function validAppOrigin(origin: unknown): origin is string {
  if (typeof origin !== 'string') return false;
  try {
    const url = new URL(origin);
    return url.origin === origin && (url.protocol === 'https:' || LOCAL_HOSTS.includes(url.hostname));
  } catch {
    return false;
  }
}

// ── Erros do GET /authorize (Lote 67, 24/11/2026) ──────────────────────────
// O navegador da pessoa abre o /authorize: erro em JSON virava uma tela preta com
// texto técnico. Cada erro tem um código fixo e um texto fixo; nada que veio no
// pedido é refletido, e o erro nunca vai para o redirect_uri (não confirmado).

export type ErroDaAutorizacao = 'cliente' | 'pedido' | 'app';

export const TEXTO_DO_ERRO_DA_AUTORIZACAO: Record<ErroDaAutorizacao, { titulo: string; texto: string }> = {
  cliente: {
    titulo: 'Este conector é de outra instância',
    texto: 'Remova-o no seu Claude (Plugins › ⋯ › Remover) e conecte de novo daqui.',
  },
  pedido: {
    titulo: 'O pedido chegou incompleto',
    texto: 'Comece de novo no Claude.',
  },
  app: {
    titulo: 'O app ainda não está pronto para conectar',
    texto: 'Abra o app e tente de novo pelo Claude.',
  },
};

/** O código que as telas aceitam em ?erro= (qualquer outro vale como nenhum). */
export const ehErroDaAutorizacao = (valor: unknown): valor is ErroDaAutorizacao =>
  typeof valor === 'string' && Object.prototype.hasOwnProperty.call(TEXTO_DO_ERRO_DA_AUTORIZACAO, valor);

/**
 * Com o endereço do app: 302 para a página pública /conectar-claude (sem exigir
 * login), que mostra o texto do código e os passos.
 * Sem ele: uma página mínima em HTML (fundo claro, a frase e o próximo passo).
 */
export function respostaDeErroDaAutorizacao(codigo: ErroDaAutorizacao, app: string | null): Response {
  if (app && codigo !== 'app') {
    const destino = new URL('/conectar-claude', app);
    destino.searchParams.set('erro', codigo);
    return new Response(null, { status: 302, headers: { Location: destino.toString(), 'Cache-Control': 'no-store' } });
  }
  const { titulo, texto } = TEXTO_DO_ERRO_DA_AUTORIZACAO[codigo];
  const proximo = codigo === 'app' ? '' : `<p>${TEXTO_DO_ERRO_DA_AUTORIZACAO.app.texto}</p>`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title>` +
    `<style>body{margin:0;background:#fff;color:#0b1a33;font:16px/1.5 system-ui,sans-serif}` +
    `main{max-width:28rem;margin:15vh auto;padding:0 16px}h1{font-size:24px;font-weight:500;margin:0 0 8px}` +
    `p{margin:0 0 8px;color:#4f596b}</style></head><body><main><h1>${titulo}</h1><p>${texto}</p>${proximo}</main></body></html>`;
  return new Response(html, {
    status: codigo === 'app' ? 503 : 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Frame-Options': 'DENY',
    },
  });
}

// ── Diagnóstico depois da volta (POST /status) ─────────────────────────────
// O claude.ai não avisa o app quando a conexão falha ("Authorization with the MCP
// server failed"): quase sempre é outra conta do Claude aberta, e o código emitido
// nunca é trocado. O último código do admin diz o que aconteceu, sem o código em si.

export type EstadoDaVolta = 'nenhum' | 'esperando' | 'conectado' | 'nao_terminou';

/** Depois disto sem troca, o Claude não terminou a conexão. */
export const VOLTA_PRAZO_MS = 60_000;
/** Código mais velho que isto não diz mais nada sobre a conexão de agora. */
export const VOLTA_VALIDADE_MS = 24 * 3_600_000;

/** O acesso criado depois do código: vivo, revogado depois ou nenhum. */
export type TokenDaVolta = 'vivo' | 'revogado' | 'nenhum';

export function estadoDaVolta(
  codigo: { created_at: string; used_at: string | null } | null,
  token: TokenDaVolta,
  agora: number = Date.now(),
): EstadoDaVolta {
  if (!codigo) return 'nenhum';
  const idade = agora - Date.parse(codigo.created_at);
  if (codigo.used_at) {
    // trocado com acesso vivo = conectado; acesso revogado depois = desconectou, não falha
    if (token === 'vivo') return 'conectado';
    if (token === 'revogado') return 'nenhum';
    // o /token marca o código antes de conferir cliente, retorno e PKCE: usado sem
    // acesso criado = a troca falhou
    return Number.isFinite(idade) && idade <= VOLTA_VALIDADE_MS ? 'nao_terminou' : 'nenhum';
  }
  if (!Number.isFinite(idade) || idade > VOLTA_VALIDADE_MS) return 'nenhum';
  return idade < VOLTA_PRAZO_MS ? 'esperando' : 'nao_terminou';
}
