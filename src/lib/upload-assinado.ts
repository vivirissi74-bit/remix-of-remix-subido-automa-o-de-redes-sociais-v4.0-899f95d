// ---------------------------------------------------------------------------
// Envio para uma URL assinada do Storage com progresso. Reproduz o pedido do
// `uploadToSignedUrl` do @supabase/storage-js 2.x (conferido em
// node_modules/@supabase/storage-js/dist/index.mjs):
//   PUT {url}/storage/v1/object/upload/sign/{bucket}/{path}?token={token}
//   cabeçalhos: apikey, Authorization (sessão), x-upsert: "false"
//   corpo: FormData com cacheControl "3600" e o arquivo no campo ""
// O fetch não dá progresso do envio; o XMLHttpRequest dá (upload.onprogress).
// ---------------------------------------------------------------------------

export interface PedidoDeEnvio {
  url: string;
  headers: Record<string, string>;
}

/** Chave nova do Supabase é opaca, não é JWT: não vai como Bearer (igual ao client gerado). */
const chaveNova = (key: string) =>
  key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");

/** URL e cabeçalhos do envio, iguais aos do storage-js. */
export function pedidoDeEnvio(entrada: {
  supabaseUrl: string;
  apiKey: string;
  accessToken?: string | null;
  bucket: string;
  path: string;
  token: string;
}): PedidoDeEnvio {
  const base = entrada.supabaseUrl.replace(/\/+$/, "");
  // _removeEmptyFolders + _getFinalPath do storage-js
  const limpo = entrada.path.replace(/^\/|\/$/g, "").replace(/\/+/g, "/");
  const url = new URL(`${base}/storage/v1/object/upload/sign/${entrada.bucket}/${limpo}`);
  url.searchParams.set("token", entrada.token);
  const headers: Record<string, string> = { apikey: entrada.apiKey, "x-upsert": "false" };
  const bearer = entrada.accessToken || (chaveNova(entrada.apiKey) ? null : entrada.apiKey);
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  return { url: url.toString(), headers };
}

/** 0 a 100, inteiro; sem total conhecido, null (a tela mostra a espera sem número). */
export function porcentagem(enviado: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.floor((enviado / total) * 100)));
}

/** O corpo que o storage-js monta para um File/Blob. */
export function corpoDoEnvio(file: Blob): FormData {
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", file);
  return body;
}

/** Mensagem do Storage numa resposta de erro ({ message } ou { error }). */
export function mensagemDoStorage(status: number, texto: string): string {
  try {
    const json = JSON.parse(texto) as { message?: unknown; error?: unknown };
    const msg = json.message ?? json.error;
    if (typeof msg === "string" && msg) return msg;
  } catch {
    // corpo não-JSON
  }
  return `HTTP ${status}`;
}

/** Envia com XMLHttpRequest e avisa o progresso; rejeita com a mensagem do Storage. */
export function enviarComProgresso(
  pedido: PedidoDeEnvio,
  file: Blob,
  onProgress?: (percent: number | null) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", pedido.url);
    for (const [name, value] of Object.entries(pedido.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) =>
      onProgress?.(event.lengthComputable ? porcentagem(event.loaded, event.total) : null);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(mensagemDoStorage(xhr.status, xhr.responseText)));
      }
    };
    xhr.onerror = () => reject(new Error("network error"));
    xhr.onabort = () => reject(new Error("upload aborted"));
    xhr.send(corpoDoEnvio(file));
  });
}
