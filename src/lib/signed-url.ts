import { supabase } from "@/integrations/supabase/client";

/** Link assinado de um arquivo de bucket privado (`renders`, `brand-assets`, `context-files`). */
export async function signedUrl(bucket: string, path: string, expiresIn = 3600): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  if (data?.signedUrl) return data.signedUrl;
  throw new Error(error?.message ?? "Não foi possível abrir o arquivo. Recarregue a página.");
}
