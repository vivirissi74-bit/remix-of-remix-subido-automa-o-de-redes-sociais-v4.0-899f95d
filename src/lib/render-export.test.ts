// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const toBlob = vi.fn();
vi.mock("html-to-image", () => ({ toBlob: (...args: unknown[]) => toBlob(...args) }));

import { exportNodeToPng, falhaDeImagem } from "./render-export";

/** O que o html-to-image rejeita quando um <img> do nó não carrega: o Event dele. */
function erroDeImagem(src: string): Event {
  const img = document.createElement("img");
  img.setAttribute("src", src);
  const evento = new Event("error");
  Object.defineProperty(evento, "target", { value: img });
  return evento;
}

// TESTE 1, 18/11/2026: o <img> sem src virou o HTML da página e a arte falhou
const HTML_DA_PAGINA = "data:text/html; charset=utf-8;base64,PCFET0NUWVBFIGh0bWw+";

describe("falhaDeImagem", () => {
  it("imagem que não carregou: diz que foi a imagem, de qual slide, e o próximo passo", () => {
    expect(falhaDeImagem(erroDeImagem(HTML_DA_PAGINA), 4)).toBe(
      "Uma imagem do slide 4 não carregou. Tente de novo; se repetir, recarregue a página.",
    );
  });

  it("o SVG que o html-to-image monta com o slide tem frase própria", () => {
    expect(falhaDeImagem(erroDeImagem("data:image/svg+xml;charset=utf-8,%3Csvg"), 2)).toBe(
      "O navegador não conseguiu desenhar o slide 2. Tente de novo; se repetir, recarregue a página.",
    );
  });

  it("Error comum, Event sem imagem ou outro valor não é falha de imagem", () => {
    expect(falhaDeImagem(new Error("x"))).toBeNull();
    expect(falhaDeImagem(new Event("error"))).toBeNull();
    expect(falhaDeImagem("texto")).toBeNull();
  });
});

describe("exportNodeToPng", () => {
  beforeEach(() => toBlob.mockReset());
  const node = () => document.createElement("div");

  it("com tipografia própria, imagem que falhou sai com a frase da imagem, nunca a da fonte", async () => {
    toBlob.mockRejectedValueOnce(erroDeImagem(HTML_DA_PAGINA));
    await expect(
      exportNodeToPng(node(), { aspect: "4:5", allowFontFallback: false, slide: 4 }),
    ).rejects.toThrow(
      "Uma imagem do slide 4 não carregou. Tente de novo; se repetir, recarregue a página.",
    );
    // a trava continua: nada de segunda tentativa sem as fontes
    expect(toBlob).toHaveBeenCalledTimes(1);
  });

  it("a trava de fonte continua igual para erro de verdade", async () => {
    toBlob.mockRejectedValueOnce(new Error("SecurityError: cssRules"));
    await expect(
      exportNodeToPng(node(), { aspect: "4:5", allowFontFallback: false }),
    ).rejects.toThrow(
      "A arte usa tipografia própria e as fontes não puderam ser embutidas no PNG: SecurityError: cssRules",
    );
    expect(toBlob).toHaveBeenCalledTimes(1);
  });

  it("motivo desconhecido não vira mais 'falha no embed de fontes'", async () => {
    toBlob.mockRejectedValueOnce({ qualquer: true });
    const erro = await exportNodeToPng(node(), { aspect: "4:5", allowFontFallback: false }).catch(
      (e: Error) => e,
    );
    expect((erro as Error).message).not.toContain("falha no embed de fontes");
    expect((erro as Error).message).toContain("o navegador não informou o motivo");
  });

  it("sem a trava, o fluxo segue o de antes: segunda tentativa sem as fontes", async () => {
    const png = new Blob(["png"], { type: "image/png" });
    toBlob.mockRejectedValueOnce(erroDeImagem(HTML_DA_PAGINA)).mockResolvedValueOnce(png);
    await expect(exportNodeToPng(node(), { aspect: "4:5" })).resolves.toBe(png);
    expect(toBlob).toHaveBeenCalledTimes(2);
    expect(toBlob.mock.calls[1][1]).toMatchObject({ skipFonts: true });
  });

  it("deu certo: devolve o PNG", async () => {
    const png = new Blob(["png"], { type: "image/png" });
    toBlob.mockResolvedValueOnce(png);
    await expect(
      exportNodeToPng(node(), { aspect: "4:5", allowFontFallback: false }),
    ).resolves.toBe(png);
  });
});
