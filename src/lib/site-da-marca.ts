/** Endereço digitado → https://… válido, ou null. Sem protocolo, entra https://. */
export function siteNormalizado(texto: string): string | null {
  const t = texto.trim();
  if (!t) return null;
  const comProtocolo = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const url = new URL(comProtocolo);
    if (!url.hostname.includes(".")) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}
