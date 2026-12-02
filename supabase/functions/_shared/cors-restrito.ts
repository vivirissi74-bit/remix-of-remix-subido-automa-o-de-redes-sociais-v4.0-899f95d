// _shared/cors-restrito.ts — CORS só para os endereços do próprio app.
//
// As funções respondem com Allow-Origin "*" (cors.ts). Para a que publica nas
// redes (zernio-proxy) a resposta só libera a origem do app: o site publicado
// (app_settings.public_app), o preview e o editor do Lovable e o servidor local.
// Pedido de outra origem continua chegando (CORS não é autenticação: a sessão é
// conferida em getUser), mas o navegador de outro site não lê a resposta.

const SUFIXOS_DO_LOVABLE = ['.lovable.app', '.lovableproject.com', '.lovable.dev'];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** A origem pode ler a resposta? `publicado` é o site do app gravado em public_app. */
export function origemPermitida(origem: string | null, publicado?: string | null): boolean {
  if (!origem) return false;
  if (LOCAL.test(origem)) return true;
  let url: URL;
  try {
    url = new URL(origem);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (SUFIXOS_DO_LOVABLE.some((s) => url.hostname.endsWith(s))) return true;
  if (publicado) {
    try {
      return new URL(publicado).origin === url.origin;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Troca o Allow-Origin "*" pela origem do pedido quando ela é do app; senão
 * remove o cabeçalho (o navegador bloqueia a leitura). Vary: Origin para cache.
 */
export function restringirOrigem(req: Request, res: Response, publicado?: string | null): Response {
  const origem = req.headers.get('origin');
  const headers = new Headers(res.headers);
  if (origemPermitida(origem, publicado)) headers.set('Access-Control-Allow-Origin', origem!);
  else headers.delete('Access-Control-Allow-Origin');
  headers.append('Vary', 'Origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
