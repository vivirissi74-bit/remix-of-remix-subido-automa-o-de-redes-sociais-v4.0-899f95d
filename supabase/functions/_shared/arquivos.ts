// _shared/arquivos.ts — ler arquivos do armazenamento do app (Supabase Storage).
//
// Substitui o antigo helper de volta do Drive: o Google Drive saiu do produto (09/11/2026), então
// todo arquivo está no armazenamento do app e não há volta de outro lugar. Os nomes dos
// erros seguem os de antes ("sign …", "download …") para quem já lê essas frases.

interface StorageClient {
  storage: {
    from(bucket: string): {
      createSignedUrl(path: string, expiresIn: number): PromiseLike<{
        data: { signedUrl: string } | null;
        error: { message: string } | null;
      }>;
      download(path: string): PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
    };
  };
}

/** Link assinado de um arquivo do armazenamento; erra se o arquivo não existe. */
export async function assinarArquivo(service: unknown, bucket: string, path: string, expiresIn: number): Promise<string> {
  const r = await (service as StorageClient).storage.from(bucket).createSignedUrl(path, expiresIn);
  if (r.data?.signedUrl) return r.data.signedUrl;
  throw new Error(`sign ${path}: ${r.error?.message ?? 'sem link'}`);
}

/** Baixa um arquivo do armazenamento; erra se não existe. */
export async function baixarArquivo(service: unknown, bucket: string, path: string): Promise<Blob> {
  const r = await (service as StorageClient).storage.from(bucket).download(path);
  if (r.data) return r.data;
  throw new Error(`download ${path}: ${r.error?.message ?? 'vazio'}`);
}

/**
 * Confere que o arquivo existe ANTES de um `copy` que apaga o destino primeiro: sem a
 * origem, o vídeo final não pode ser apagado.
 */
export async function garantirArquivo(service: unknown, bucket: string, path: string): Promise<void> {
  await assinarArquivo(service, bucket, path, 60);
}
