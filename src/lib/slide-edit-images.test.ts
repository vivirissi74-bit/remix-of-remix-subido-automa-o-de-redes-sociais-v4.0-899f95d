import { describe, expect, it } from "vitest";

import {
  encaixar,
  escolherArquivos,
  LIMITES_DA_IMAGEM,
  LIMITES_DO_SLIDE,
  recusaDoArquivo,
  reduzirCom,
  serveComoEsta,
  tentativasDeReducao,
} from "./slide-edit-images";

describe("redução de imagem", () => {
  it("encaixa no lado maior sem aumentar nem mudar a proporção", () => {
    expect(encaixar({ width: 1080, height: 1350 }, 1568)).toEqual({ width: 1080, height: 1350 });
    expect(encaixar({ width: 4000, height: 3000 }, 1568)).toEqual({ width: 1568, height: 1176 });
    expect(encaixar({ width: 2160, height: 2700 }, 1568)).toEqual({ width: 1254, height: 1568 });
  });

  it("imagem que já serve segue como está; WebP não serve para o slide", () => {
    const medida = { width: 1080, height: 1350 };
    expect(serveComoEsta({ type: "image/png", size: 900_000 }, medida, LIMITES_DO_SLIDE)).toBe(
      true,
    );
    expect(serveComoEsta({ type: "image/png", size: 1_600_000 }, medida, LIMITES_DO_SLIDE)).toBe(
      false,
    );
    expect(serveComoEsta({ type: "image/webp", size: 10 }, medida, LIMITES_DO_SLIDE)).toBe(false);
    expect(serveComoEsta({ type: "image/webp", size: 10 }, medida, LIMITES_DA_IMAGEM)).toBe(true);
    expect(
      serveComoEsta(
        { type: "image/jpeg", size: 10 },
        { width: 2000, height: 100 },
        LIMITES_DA_IMAGEM,
      ),
    ).toBe(false);
  });

  it("tenta PNG primeiro só quando a origem é PNG, depois JPEG, depois menor", () => {
    const png = tentativasDeReducao("image/png", { width: 3136, height: 3136 }, 1568);
    expect(png.slice(0, 4)).toEqual([
      { width: 1568, height: 1568, type: "image/png" },
      { width: 1568, height: 1568, type: "image/jpeg", quality: 0.9 },
      { width: 1568, height: 1568, type: "image/jpeg", quality: 0.8 },
      { width: 1568, height: 1568, type: "image/jpeg", quality: 0.65 },
    ]);
    expect(png[4]).toMatchObject({ width: 1333, type: "image/png" });
    const jpeg = tentativasDeReducao("image/jpeg", { width: 1000, height: 500 }, 1568);
    expect(jpeg[0]).toEqual({ width: 1000, height: 500, type: "image/jpeg", quality: 0.9 });
    expect(jpeg.every((t) => t.type === "image/jpeg")).toBe(true);
    expect(Math.max(...jpeg.map((t) => Math.max(t.width, t.height)))).toBeLessThanOrEqual(1568);
  });

  it("para na primeira tentativa que cabe no peso; null quando nenhuma cabe", async () => {
    const feitas: string[] = [];
    const blob = await reduzirCom(
      async (t) => {
        feitas.push(`${t.type}@${t.quality ?? "-"}`);
        // o PNG pesa demais; o JPEG 0,9 também; o 0,8 cabe
        const size = t.type === "image/png" ? 3_000_000 : t.quality === 0.9 ? 1_700_000 : 1_200_000;
        return new Blob([new Uint8Array(size)], { type: t.type });
      },
      "image/png",
      { width: 1080, height: 1350 },
      LIMITES_DO_SLIDE,
    );
    expect(feitas).toEqual(["image/png@-", "image/jpeg@0.9", "image/jpeg@0.8"]);
    expect(blob?.type).toBe("image/jpeg");
    expect(
      await reduzirCom(
        async () => new Blob([new Uint8Array(2_000_000)]),
        "image/jpeg",
        { width: 100, height: 100 },
        LIMITES_DO_SLIDE,
      ),
    ).toBeNull();
    expect(
      await reduzirCom(
        async () => null,
        "image/jpeg",
        { width: 100, height: 100 },
        LIMITES_DO_SLIDE,
      ),
    ).toBeNull();
  });
});

describe("imagens do pedido", () => {
  const png = { type: "image/png", size: 1000 };
  it("recusa tipo errado e arquivo enorme, com a frase do que fazer", () => {
    expect(recusaDoArquivo(png)).toBeNull();
    expect(recusaDoArquivo({ type: "application/pdf", size: 10 })).toContain("PNG, JPEG ou WebP");
    expect(recusaDoArquivo({ type: "image/heic", size: 10 })).toContain("PNG, JPEG ou WebP");
    expect(recusaDoArquivo({ type: "image/jpeg", size: 40 * 1024 * 1024 })).toContain("até 30 MB");
  });

  it("entram até 3; o que sobra fica de fora com o motivo", () => {
    expect(escolherArquivos([png, png], 0)).toEqual({ aceitos: [png, png], erro: null });
    const cheio = escolherArquivos([png, png], 2);
    expect(cheio.aceitos).toEqual([png]);
    expect(cheio.erro).toContain("até 3 imagens");
    const misto = escolherArquivos([{ type: "text/plain", size: 1 }, png], 0);
    expect(misto.aceitos).toEqual([png]);
    expect(misto.erro).toContain("PNG, JPEG ou WebP");
  });
});
