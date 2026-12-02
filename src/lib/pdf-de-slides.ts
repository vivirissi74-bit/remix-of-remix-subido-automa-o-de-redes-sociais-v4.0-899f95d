// ---------------------------------------------------------------------------
// PDF do carrossel para o LinkedIn (23/11/2026): uma página por slide, na
// proporção do slide. Escritor mínimo, sem pacote: cada página leva uma imagem
// JPEG embutida como está (filtro DCTDecode), então não há decodificação nem
// recompressão. O navegador já rasteriza os slides para publicar; aqui só junta.
// Puro (bytes entram, bytes saem) para o teste conferir páginas e proporção.
// ---------------------------------------------------------------------------

export interface PaginaJpeg {
  /** Bytes do JPEG (o canvas do navegador sempre sai em 3 componentes, RGB). */
  jpeg: Uint8Array;
  /** Tamanho da imagem em pixels. */
  largura: number;
  altura: number;
}

/** 1 px de CSS = 0,75 pt: um slide de 1080 × 1350 vira uma página de 810 × 1012,5 pt. */
export const PONTOS_POR_PIXEL = 0.75;

const numero = (n: number) => String(Math.round(n * 100) / 100);

/** Tamanho da página em pontos, na proporção da imagem. */
export function tamanhoDaPagina(pagina: Pick<PaginaJpeg, "largura" | "altura">): {
  largura: number;
  altura: number;
} {
  return {
    largura: Math.round(pagina.largura * PONTOS_POR_PIXEL * 100) / 100,
    altura: Math.round(pagina.altura * PONTOS_POR_PIXEL * 100) / 100,
  };
}

/** Monta o PDF (uma página por imagem, na ordem). Lança sem páginas ou com tamanho inválido. */
export function montarPdfDeJpegs(paginas: readonly PaginaJpeg[]): Uint8Array {
  if (paginas.length === 0) throw new Error("O carrossel não tem slides para o documento.");
  for (const p of paginas) {
    if (!(p.largura > 0 && p.altura > 0) || !Number.isFinite(p.largura + p.altura)) {
      throw new Error("Um slide saiu sem tamanho. Publique de novo.");
    }
  }

  const encoder = new TextEncoder();
  const partes: Uint8Array[] = [];
  const offsets: number[] = [];
  let tamanho = 0;
  const escrever = (dado: string | Uint8Array) => {
    const bytes = typeof dado === "string" ? encoder.encode(dado) : dado;
    partes.push(bytes);
    tamanho += bytes.length;
  };
  /** Começa o objeto `id` (os offsets vão para a tabela xref). */
  const objeto = (id: number, corpo: string) => {
    offsets[id] = tamanho;
    escrever(`${id} 0 obj\n${corpo}\nendobj\n`);
  };

  // cabeçalho + linha binária (diz aos leitores que o arquivo tem bytes não ASCII)
  escrever("%PDF-1.4\n%âãÏÓ\n");

  // ids: 1 catálogo, 2 árvore de páginas, depois 3 por página (página, imagem, conteúdo)
  const idDaPagina = (i: number) => 3 + i * 3;
  const kids = paginas.map((_, i) => `${idDaPagina(i)} 0 R`).join(" ");
  objeto(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objeto(2, `<< /Type /Pages /Kids [${kids}] /Count ${paginas.length} >>`);

  paginas.forEach((p, i) => {
    const idPagina = idDaPagina(i);
    const idImagem = idPagina + 1;
    const idConteudo = idPagina + 2;
    const { largura, altura } = tamanhoDaPagina(p);
    objeto(
      idPagina,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${numero(largura)} ${numero(altura)}] ` +
        `/Resources << /XObject << /Im${i} ${idImagem} 0 R >> >> /Contents ${idConteudo} 0 R >>`,
    );

    offsets[idImagem] = tamanho;
    escrever(
      `${idImagem} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.round(p.largura)} ` +
        `/Height ${Math.round(p.altura)} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
    );
    escrever(p.jpeg);
    escrever("\nendstream\nendobj\n");

    // a imagem ocupa a página inteira
    const desenho = `q\n${numero(largura)} 0 0 ${numero(altura)} 0 0 cm\n/Im${i} Do\nQ\n`;
    objeto(
      idConteudo,
      `<< /Length ${encoder.encode(desenho).length} >>\nstream\n${desenho}endstream`,
    );
  });

  const total = 3 + paginas.length * 3;
  const inicioXref = tamanho;
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let id = 1; id < total; id++) {
    xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  escrever(xref);
  escrever(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`);

  const saida = new Uint8Array(tamanho);
  let pos = 0;
  for (const parte of partes) {
    saida.set(parte, pos);
    pos += parte.length;
  }
  return saida;
}
