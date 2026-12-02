import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

// ---------------------------------------------------------------------------
// Miniaturas dos posts. O CDN do Instagram bloqueia <img> de outra origem
// (Cross-Origin-Resource-Policy: same-origin), então a URL que o Zernio e o
// Apify devolvem NUNCA carrega no navegador. O servidor (metrics-sync,
// competitor-sync) guarda a imagem no bucket privado `renders`, em
// thumbs/posts/<id>.jpg (seus) e thumbs/market/<id>.jpg (concorrentes); aqui
// se assinam as URLs em lote. Quem renderiza trata onError com placeholder.
// ---------------------------------------------------------------------------

const BUCKET = "renders";
const MARKER = "storage:";
const SIGN_SECONDS = 60 * 60;

/** URL do CDN do Instagram/Facebook? Nunca carrega no navegador. */
export function isBlockedCdn(url: string | null | undefined): boolean {
  return Boolean(url && /cdninstagram\.com|fbcdn\.net/.test(url));
}

/** Caminho no bucket da miniatura de um post seu (pelo id do Zernio). */
export function ownPostThumbPath(zernioPostId: string): string {
  return `thumbs/posts/${zernioPostId}.jpg`;
}

/**
 * De uma thumbnail_url guardada, o que fazer: assinar um caminho do bucket,
 * usar a URL como está (host servível) ou nada (CDN bloqueado).
 */
export function thumbSource(
  url: string | null | undefined,
): { path: string } | { url: string } | null {
  if (!url) return null;
  if (url.startsWith(MARKER)) return { path: url.slice(MARKER.length) };
  if (isBlockedCdn(url)) return null;
  return { url };
}

/** Frase da falha ao assinar as miniaturas (rede, sessão ou permissão), com o próximo passo. */
export const THUMBS_FALHOU =
  "Não deu para carregar a miniatura deste post. Feche o painel e abra de novo.";

/**
 * Assina vários caminhos de uma vez; devolve caminho → URL. Miniatura que não existe
 * fica de fora (o post ainda não tem a imagem guardada); falha do pedido inteiro vira
 * erro da consulta, com THUMBS_FALHOU, para a tela dizer o que houve.
 */
export function useSignedThumbs(paths: string[]) {
  const key = [...new Set(paths)].sort();
  return useQuery({
    queryKey: ["thumbs", key],
    enabled: key.length > 0,
    staleTime: (SIGN_SECONDS - 300) * 1000,
    queryFn: () => assinarMiniaturas(key),
  });
}

type ItemAssinado = { path: string | null; signedUrl: string | null; error: string | null };
type Assinar = (
  paths: string[],
) => Promise<{ data: ItemAssinado[] | null; error: { message: string } | null }>;

/** Caminho → URL assinada; miniatura ausente fica de fora; falha do pedido vira erro. */
export async function assinarMiniaturas(
  key: string[],
  assinar: Assinar = (paths) => supabase.storage.from(BUCKET).createSignedUrls(paths, SIGN_SECONDS),
): Promise<Record<string, string>> {
  const { data, error } = await assinar(key);
  if (error) throw new Error(THUMBS_FALHOU);
  const out: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) out[item.path] = item.signedUrl;
  }
  return out;
}
