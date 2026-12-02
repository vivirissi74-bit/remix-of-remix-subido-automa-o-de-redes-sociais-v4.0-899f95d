// A HeyGen garante só PNG e JPG para foto de apresentador (POST /v3/avatars type photo);
// WebP, HEIC e afins podem ser recusados depois de a pessoa esperar. A foto é convertida
// para JPG no navegador, antes de subir. PNG e JPG passam como estão.

const ACEITOS = new Set(["image/png", "image/jpeg"]);

/** Nome com a extensão trocada para .jpg. */
export function nomeJpg(nome: string): string {
  const base = nome.replace(/\.[^./\\]+$/, "");
  return `${base || "foto"}.jpg`;
}

/** Converte a foto para JPG (qualidade 0,92) quando ela não é PNG nem JPG. */
const NAO_CONVERTEU = "Não deu para ler esta foto. Envie em JPG ou PNG.";

export async function fotoParaJpeg(file: File): Promise<File> {
  if (ACEITOS.has(file.type)) return file;
  // HEIC e afins nem sempre abrem no navegador: a frase diz o que fazer, sem o erro cru
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(NAO_CONVERTEU);
  });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(NAO_CONVERTEU);
    ctx.fillStyle = "#ffffff"; // fundo branco no lugar da transparência
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    if (!blob) throw new Error(NAO_CONVERTEU);
    return new File([blob], nomeJpg(file.name), { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

/** Várias fotos: converte as que precisam, mantendo a ordem. */
export function fotosParaJpeg(files: File[]): Promise<File[]> {
  return Promise.all(files.map(fotoParaJpeg));
}
