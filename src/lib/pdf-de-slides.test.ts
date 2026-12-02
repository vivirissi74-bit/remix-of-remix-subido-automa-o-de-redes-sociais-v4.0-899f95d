import { describe, expect, it } from "vitest";

import { montarPdfDeJpegs, tamanhoDaPagina } from "@/lib/pdf-de-slides";

// JPEG mínimo de mentira: o escritor não decodifica, só embute os bytes.
const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, n, n, 0xff, 0xd9]);
const texto = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

describe("PDF do carrossel para o LinkedIn", () => {
  it("N slides viram N páginas, na ordem", () => {
    const pdf = texto(
      montarPdfDeJpegs([1, 2, 3].map((n) => ({ jpeg: jpeg(n), largura: 1080, altura: 1350 }))),
    );
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("/Count 3");
    expect(pdf.match(/\/Type \/Page /g)).toHaveLength(3);
    expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(3);
    expect(pdf).toContain("/Kids [3 0 R 6 0 R 9 0 R]");
  });

  it("cada página tem a proporção do slide", () => {
    const pdf = texto(
      montarPdfDeJpegs([
        { jpeg: jpeg(1), largura: 1080, altura: 1350 },
        { jpeg: jpeg(2), largura: 1080, altura: 1080 },
      ]),
    );
    const caixas = [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [
      Number(m[1]),
      Number(m[2]),
    ]);
    expect(caixas).toHaveLength(2);
    expect(caixas[0][1] / caixas[0][0]).toBeCloseTo(1350 / 1080, 5);
    expect(caixas[1][1] / caixas[1][0]).toBeCloseTo(1, 5);
    expect(tamanhoDaPagina({ largura: 1080, altura: 1350 })).toEqual({
      largura: 810,
      altura: 1012.5,
    });
  });

  it("a tabela xref aponta para cada objeto", () => {
    const bytes = montarPdfDeJpegs([{ jpeg: jpeg(7), largura: 100, altura: 125 }]);
    const pdf = texto(bytes);
    const inicio = Number(pdf.match(/startxref\n(\d+)/)![1]);
    expect(pdf.slice(inicio, inicio + 4)).toBe("xref");
    const offsets = [...pdf.slice(inicio).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    offsets.forEach((offset, i) => {
      expect(pdf.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    // o JPEG entra como está, com o tamanho certo no /Length
    expect(pdf).toContain("/Filter /DCTDecode /Length 9");
  });

  it("sem slides ou slide sem tamanho não monta", () => {
    expect(() => montarPdfDeJpegs([])).toThrow();
    expect(() => montarPdfDeJpegs([{ jpeg: jpeg(1), largura: 0, altura: 10 }])).toThrow();
  });
});
