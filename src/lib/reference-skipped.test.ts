import { describe, expect, it } from "vitest";

import { isSkippedNote, skippedNotice, skippedSlides } from "./reference-skipped";

describe("slides do post que ficaram de fora do modelo", () => {
  it("modelo com todos os slides não tem aviso", () => {
    expect(skippedSlides({ videos_fora: 0, imagens_fora: 0 })).toEqual({ videos: 0, imagens: 0 });
    expect(skippedNotice({ videos_fora: 0, imagens_fora: 0 })).toBeNull();
    expect(skippedNotice(null)).toBeNull();
    expect(skippedNotice({ problemas: ["Slide 2 não foi lido; ficou só com a foto."] })).toBeNull();
  });

  it("diz quantos vídeos ficaram de fora, por quê e o que fazer", () => {
    const text = skippedNotice({ videos_fora: 2 }, 5);
    expect(text).toContain("2 slides em vídeo ficaram de fora");
    expect(text).toContain("só de imagens");
    expect(text).toContain("O modelo ficou com 5 slides.");
    expect(text).toContain("envie um print");
  });

  it("singular", () => {
    const text = skippedNotice({ videos_fora: 1 }, 1);
    expect(text).toContain("1 slide em vídeo ficou de fora");
    expect(text).toContain("O modelo ficou com 1 slide.");
  });

  it("slides além do limite têm motivo próprio", () => {
    const text = skippedNotice({ videos_fora: 0, imagens_fora: 3 }, 20);
    expect(text).toContain("3 slides ficaram de fora porque passam do limite");
    expect(text).not.toContain("vídeo");
  });

  it("modelo antigo: lê o número da frase guardada pelo servidor", () => {
    const analysis = { problemas: ["x", "3 slide(s) em vídeo ficaram de fora."] };
    expect(skippedSlides(analysis)).toEqual({ videos: 3, imagens: 0 });
    expect(skippedNotice(analysis)).toContain("3 slides em vídeo ficaram de fora");
  });

  it("reconhece as frases do servidor para não repetir o aviso na lista", () => {
    expect(isSkippedNote("2 slide(s) em vídeo ficaram de fora.")).toBe(true);
    expect(isSkippedNote("4 slide(s) ficaram de fora: o modelo guarda até 20 slides.")).toBe(true);
    expect(isSkippedNote("Slide 2 não foi lido; ficou só com a foto.")).toBe(false);
  });
});
