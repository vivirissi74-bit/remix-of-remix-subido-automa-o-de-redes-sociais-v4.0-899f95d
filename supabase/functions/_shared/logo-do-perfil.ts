// _shared/logo-do-perfil.ts — a foto de perfil de uma conta conectada vira o
// logo da marca (zernio-proxy, ação avatar-para-logo). Funções puras, testadas
// em logo-do-perfil_test.ts.

/** Maior foto de perfil que aceitamos copiar como logo. */
export const LOGO_MAX_BYTES = 3 * 1024 * 1024;

/** A foto passou do teto (lida em pedaços, sem carregar tudo antes). */
export class FotoGrandeError extends Error {
  constructor() {
    super('A foto do perfil é grande demais para virar logo.');
    this.name = 'FotoGrandeError';
  }
}

/**
 * Lê o corpo em pedaços e para no teto: uma resposta sem content-length não
 * chega a ocupar a memória inteira antes de ser recusada.
 */
export async function lerAteOTeto(res: Response, max = LOGO_MAX_BYTES): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) throw new FotoGrandeError();
      partes.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) {
    bytes.set(parte, pos);
    pos += parte.byteLength;
  }
  return bytes;
}

/**
 * O tipo da imagem pelos primeiros bytes (não pelo cabeçalho do servidor):
 * JPEG, PNG ou WebP. null = não é uma dessas imagens.
 */
export function tipoPelosBytes(bytes: Uint8Array): { tipo: string; extensao: string } | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { tipo: 'image/jpeg', extensao: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { tipo: 'image/png', extensao: 'png' };
  }
  const ascii = (inicio: number, fim: number) => String.fromCharCode(...b.subarray(inicio, fim));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { tipo: 'image/webp', extensao: 'webp' };
  return null;
}
