// ---------------------------------------------------------------------------
// Imagens do campo "O que mudar neste slide" (13/11/2026: a IA enxerga).
// A tela manda o slide como está (`slide_png`) e as imagens que a pessoa pôs no
// pedido (`imagens`), já reduzidas: o servidor confere e recusa, não reduz.
// Aqui fica a conta da redução (pura, testada) e o trabalho no navegador
// (canvas). Os limites são os de supabase/functions/_shared/foto-base.ts.
// ---------------------------------------------------------------------------

/** Lado maior de qualquer imagem enviada à IA. */
export const IMAGEM_MAX_LADO = 1568;
/** O slide como está na tela (e o antes/depois da conferência). */
export const SLIDE_MAX_BYTES = 1_500_000;
/** Cada imagem que a pessoa coloca no pedido: o mesmo teto de toda imagem que segue à IA. */
export const IMAGEM_MAX_BYTES = 1_500_000;
export const IMAGENS_MAX = 3;
/** Arquivo maior que isto nem é aberto no navegador. */
export const ARQUIVO_MAX_BYTES = 30 * 1024 * 1024;
export const TIPOS_DE_IMAGEM = ["image/png", "image/jpeg", "image/webp"] as const;

export interface Limites {
  maxLado: number;
  maxBytes: number;
  /** tipos que o servidor aceita neste campo (o slide não aceita WebP) */
  tipos: readonly string[];
}

export const LIMITES_DO_SLIDE: Limites = {
  maxLado: IMAGEM_MAX_LADO,
  maxBytes: SLIDE_MAX_BYTES,
  tipos: ["image/png", "image/jpeg"],
};
export const LIMITES_DA_IMAGEM: Limites = {
  maxLado: IMAGEM_MAX_LADO,
  maxBytes: IMAGEM_MAX_BYTES,
  tipos: TIPOS_DE_IMAGEM,
};

export interface Medida {
  width: number;
  height: number;
}

/** A medida que cabe no lado maior, sem aumentar e sem mudar a proporção. */
export function encaixar(medida: Medida, maxLado: number): Medida {
  const maior = Math.max(medida.width, medida.height);
  if (maior <= maxLado) return { width: medida.width, height: medida.height };
  const fator = maxLado / maior;
  return {
    width: Math.max(1, Math.round(medida.width * fator)),
    height: Math.max(1, Math.round(medida.height * fator)),
  };
}

/** A imagem já serve como está (tipo aceito, lado e peso dentro do limite)? */
export function serveComoEsta(
  arquivo: { type: string; size: number },
  medida: Medida,
  limites: Limites,
): boolean {
  return (
    limites.tipos.includes(arquivo.type) &&
    arquivo.size <= limites.maxBytes &&
    Math.max(medida.width, medida.height) <= limites.maxLado
  );
}

export interface Tentativa extends Medida {
  type: "image/png" | "image/jpeg";
  /** só no JPEG */
  quality?: number;
}

const ESCALAS = [1, 0.85, 0.7, 0.55, 0.4];
const QUALIDADES = [0.9, 0.8, 0.65];

/**
 * A ordem em que a redução tenta: primeiro no maior tamanho que cabe no lado,
 * PNG quando a origem é PNG (guarda a transparência), depois JPEG em qualidade
 * decrescente; se ainda pesar, um tamanho menor.
 */
export function tentativasDeReducao(tipo: string, medida: Medida, maxLado: number): Tentativa[] {
  const base = encaixar(medida, maxLado);
  return ESCALAS.flatMap((escala) => {
    const tamanho = {
      width: Math.max(1, Math.round(base.width * escala)),
      height: Math.max(1, Math.round(base.height * escala)),
    };
    return [
      ...(tipo === "image/png" ? [{ ...tamanho, type: "image/png" as const }] : []),
      ...QUALIDADES.map((quality) => ({ ...tamanho, type: "image/jpeg" as const, quality })),
    ];
  });
}

/**
 * Roda as tentativas até uma caber no peso. `codificar` desenha e devolve o
 * arquivo (no navegador, canvas). null = nem a menor coube.
 */
export async function reduzirCom(
  codificar: (tentativa: Tentativa) => Promise<Blob | null>,
  tipo: string,
  medida: Medida,
  limites: Limites,
): Promise<Blob | null> {
  for (const tentativa of tentativasDeReducao(tipo, medida, limites.maxLado)) {
    const blob = await codificar(tentativa);
    if (blob && blob.size > 0 && blob.size <= limites.maxBytes) return blob;
  }
  return null;
}

/** Por que este arquivo não entra no pedido; null = pode entrar. */
export function recusaDoArquivo(arquivo: { type: string; size: number }): string | null {
  if (!(TIPOS_DE_IMAGEM as readonly string[]).includes(arquivo.type)) {
    return "Só entra imagem PNG, JPEG ou WebP. Salve nesse formato e coloque de novo.";
  }
  if (arquivo.size > ARQUIVO_MAX_BYTES) {
    return "Imagem grande demais para abrir aqui. Use uma de até 30 MB.";
  }
  return null;
}

/**
 * Quais arquivos entram, dado o que já está no campo: até 3 imagens. Devolve os
 * que cabem e a frase do que ficou de fora (tipo errado, grande demais, sobra).
 */
export function escolherArquivos<T extends { type: string; size: number }>(
  novos: T[],
  jaNoCampo: number,
): { aceitos: T[]; erro: string | null } {
  const aceitos: T[] = [];
  let erro: string | null = null;
  for (const arquivo of novos) {
    const recusa = recusaDoArquivo(arquivo);
    if (recusa) {
      erro ??= recusa;
      continue;
    }
    if (jaNoCampo + aceitos.length >= IMAGENS_MAX) {
      erro ??= `Cabem até ${IMAGENS_MAX} imagens no pedido. Tire uma para colocar outra.`;
      continue;
    }
    aceitos.push(arquivo);
  }
  return { aceitos, erro };
}

// ── No navegador ────────────────────────────────────────────────────────────

export function blobParaBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result ?? "").replace(/^data:[^,]+,/, ""));
    leitor.onerror = () => reject(new Error("Não deu para ler essa imagem."));
    leitor.readAsDataURL(blob);
  });
}

/**
 * Deixa a imagem dentro dos limites: como está, se já serve; senão redesenhada
 * menor (canvas). Erra com frase de tela quando não abre ou não cabe.
 */
export async function reduzirImagem(arquivo: Blob, limites: Limites): Promise<Blob> {
  const bitmap = await createImageBitmap(arquivo).catch(() => null);
  if (!bitmap) throw new Error("Não deu para abrir essa imagem. Use PNG, JPEG ou WebP.");
  try {
    const medida = { width: bitmap.width, height: bitmap.height };
    if (serveComoEsta(arquivo, medida, limites)) return arquivo;
    const reduzida = await reduzirCom(
      (tentativa) =>
        new Promise<Blob | null>((resolve) => {
          const canvas = document.createElement("canvas");
          canvas.width = tentativa.width;
          canvas.height = tentativa.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          if (tentativa.type === "image/jpeg") {
            // JPEG não tem transparência: o fundo vira branco, não preto
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(resolve, tentativa.type, tentativa.quality);
        }),
      arquivo.type,
      medida,
      limites,
    );
    if (!reduzida) throw new Error("Não deu para reduzir essa imagem. Use uma menor.");
    return reduzida;
  } finally {
    bitmap.close();
  }
}

/** O slide capturado, pronto para `slide_png`; null quando não deu (o pedido segue sem imagem). */
export async function slideParaEnvio(captura: Blob | null | undefined): Promise<string | null> {
  if (!captura) return null;
  try {
    return await blobParaBase64(await reduzirImagem(captura, LIMITES_DO_SLIDE));
  } catch {
    return null;
  }
}
