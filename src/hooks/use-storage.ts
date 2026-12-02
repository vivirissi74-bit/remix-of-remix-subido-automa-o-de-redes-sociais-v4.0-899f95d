import { useQuery } from "@tanstack/react-query";

import { signedUrl } from "@/lib/signed-url";

/**
 * Signed URL de um objeto em bucket privado (`brand-assets`, `renders`,
 * `context-files`). Cache um pouco menor que a validade para nunca servir
 * URL expirada.
 */
export function useSignedUrl(bucket: string, path: string | null | undefined, expiresIn = 3600) {
  return useQuery({
    queryKey: ["signed-url", bucket, path],
    enabled: Boolean(path),
    staleTime: (expiresIn - 300) * 1000,
    gcTime: (expiresIn - 300) * 1000,
    retry: (count) => count < 2,
    queryFn: (): Promise<string> => signedUrl(bucket, path as string, expiresIn),
  });
}
