import { useMutation } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { montarPdfDeJpegs, type PaginaJpeg } from "@/lib/pdf-de-slides";

// ---------------------------------------------------------------------------
// Carrossel no LinkedIn (23/11/2026): o LinkedIn recebe o carrossel como UM
// documento PDF, uma página por slide. O PDF é montado aqui, no navegador, com as
// artes que o publicar acabou de salvar (adapted_content.slide_renders, as mesmas
// que vão ao Instagram), e fica no armazenamento do app, na pasta da peça:
// renders/<peça>/linkedin-documento-<ms>.pdf. O servidor só aceita esse caminho.
// Por que aqui e não na edge function: o navegador já rasteriza os slides, o
// canvas faz o JPEG sem custo e o PDF só embute os bytes (sem pacote novo e sem
// gastar o tempo de CPU da função decodificando PNG).
// ---------------------------------------------------------------------------

/** Qualidade do JPEG de cada página: texto nítido, arquivo bem abaixo dos 100 MB do LinkedIn. */
const QUALIDADE = 0.92;

async function paraJpeg(blob: Blob): Promise<PaginaJpeg> {
  const imagem = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = imagem.width;
    canvas.height = imagem.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("O navegador não deixou montar o documento. Tente de novo.");
    // JPEG não tem transparência: o fundo branco evita borda preta em canto transparente
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imagem, 0, 0);
    const jpeg = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (saida) => (saida ? resolve(saida) : reject(new Error("Não deu para converter um slide."))),
        "image/jpeg",
        QUALIDADE,
      ),
    );
    return {
      jpeg: new Uint8Array(await jpeg.arrayBuffer()),
      largura: canvas.width,
      altura: canvas.height,
    };
  } finally {
    imagem.close();
  }
}

/**
 * Monta o PDF do carrossel com as artes salvas da peça e guarda no armazenamento
 * do app. Devolve o caminho que vai no pedido de publicar (`documento_path`).
 * Chamar depois de `prepareArts` (que salva as artes de agora).
 */
export async function montarDocumentoDoLinkedin(pieceId: string): Promise<string> {
  const { data, error } = await supabase
    .from("content_pieces")
    .select("adapted_content")
    .eq("id", pieceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const adapted = (data?.adapted_content ?? {}) as { slide_renders?: unknown };
  const renders = (Array.isArray(adapted.slide_renders) ? adapted.slide_renders : [])
    .filter(
      (r): r is { index: number; path: string } =>
        Boolean(r) && typeof r.path === "string" && typeof r.index === "number",
    )
    .sort((a, b) => a.index - b.index);
  if (renders.length === 0) {
    throw new Error("As artes dos slides ainda não foram salvas. Publique de novo.");
  }

  const paginas: PaginaJpeg[] = [];
  for (const render of renders) {
    const { data: arte, error: erroDaArte } = await supabase.storage
      .from("renders")
      .download(render.path);
    if (erroDaArte || !arte) {
      throw new Error(`Não deu para ler a arte do slide ${render.index + 1}. Publique de novo.`);
    }
    paginas.push(await paraJpeg(arte));
  }

  const pdf = montarPdfDeJpegs(paginas);
  const path = `${pieceId}/linkedin-documento-${Date.now()}.pdf`;
  const { error: erroDoEnvio } = await supabase.storage
    .from("renders")
    .upload(path, new Blob([pdf as BlobPart], { type: "application/pdf" }), {
      contentType: "application/pdf",
    });
  if (erroDoEnvio)
    throw new Error(`O documento do carrossel não foi salvo: ${erroDoEnvio.message}`);
  return path;
}

/** O mesmo, como mutação (estado de "montando" para o botão). */
export function useMontarDocumentoDoLinkedin() {
  return useMutation({ mutationFn: montarDocumentoDoLinkedin });
}
