/**
 * Chaves de cache dos arquivos do Storage (URL assinada por bucket e caminho),
 * num lugar só (camada de dados, passo 3; L6).
 */
export const arquivosKeys = {
  urlAssinada: (bucket: string, caminho: string | null | undefined) =>
    ["signed-url", bucket, caminho] as const,
};
