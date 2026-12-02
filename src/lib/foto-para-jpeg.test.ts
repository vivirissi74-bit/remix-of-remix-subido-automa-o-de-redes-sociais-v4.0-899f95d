import { describe, expect, it } from "vitest";

import { fotoParaJpeg, nomeJpg } from "@/lib/foto-para-jpeg";

describe("foto para JPG", () => {
  it("troca a extensão do nome", () => {
    expect(nomeJpg("rosto.webp")).toBe("rosto.jpg");
    expect(nomeJpg("minha.foto.heic")).toBe("minha.foto.jpg");
    expect(nomeJpg("semextensao")).toBe("semextensao.jpg");
  });

  it("PNG e JPG passam sem conversão", async () => {
    const png = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    const jpg = new File([new Uint8Array([1])], "a.jpg", { type: "image/jpeg" });
    expect(await fotoParaJpeg(png)).toBe(png);
    expect(await fotoParaJpeg(jpg)).toBe(jpg);
  });
});
