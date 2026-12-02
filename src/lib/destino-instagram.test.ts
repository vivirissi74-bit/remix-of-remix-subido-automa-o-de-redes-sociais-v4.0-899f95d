import { describe, expect, it } from "vitest";

import {
  avisoDoDestino,
  destinoDosDestinos,
  destinosDoPost,
  fraseDoDestino,
  linhasDosDestinos,
  resumoDoQueSaiu,
  rotuloDoDestino,
} from "@/lib/destino-instagram";

const story = (status: string, extra: Record<string, unknown> = {}) => ({
  status,
  platformSpecificData: { contentType: "story" },
  ...extra,
});

describe("escolha de onde sai no Instagram", () => {
  it("chips da peça e do vídeo", () => {
    expect(["principal", "story", "ambos"].map((d) => rotuloDoDestino(d as never, "peca"))).toEqual(
      ["Feed", "Story", "Feed e Story"],
    );
    expect(
      ["principal", "story", "ambos"].map((d) => rotuloDoDestino(d as never, "video")),
    ).toEqual(["Reel", "Story", "Reel e Story"]);
  });

  it("aviso do Story, com a ordem dos slides no carrossel", () => {
    expect(avisoDoDestino("principal", 5)).toBeNull();
    expect(avisoDoDestino("story", 1)).toBe("O Story sai sem legenda e some em 24 horas.");
    expect(avisoDoDestino("ambos", 5)).toBe(
      "O Story sai sem legenda e some em 24 horas. Cada slide vira um story, na ordem.",
    );
  });

  it("frase da confirmação diz onde sai", () => {
    expect(fraseDoDestino("principal", "peca", 5)).toBe("Sai no Feed.");
    expect(fraseDoDestino("ambos", "peca", 5)).toBe(
      "Sai no Feed e em 5 stories, na ordem. O Story sai sem legenda.",
    );
    expect(fraseDoDestino("story", "video", 1)).toBe("Sai no Story, sem legenda.");
    expect(fraseDoDestino("ambos", "video", 1)).toBe(
      "Sai no Reel e no Story. O Story sai sem legenda.",
    );
  });
});

describe("estado de cada destino depois do envio", () => {
  it("tudo no ar: Publicado no Feed e em 5 stories", () => {
    const destinos = destinosDoPost({
      status: "published",
      platforms: [
        { status: "published", platformPostUrl: "https://ig/p/1" },
        ...Array.from({ length: 5 }, () => story("published")),
      ],
    });
    expect(resumoDoQueSaiu(destinos, "peca")).toBe("Publicado no Feed e em 5 stories");
    expect(destinoDosDestinos(destinos)).toEqual({ destino: "ambos", quadros: 5 });
    expect(linhasDosDestinos(destinos, "peca").map((l) => [l.rotulo, l.frase, l.url])).toEqual([
      ["Feed", "Publicado.", "https://ig/p/1"],
      ["Stories", "5 stories publicados.", null],
    ]);
  });

  it("falha de um destino não esconde o outro", () => {
    const destinos = destinosDoPost({
      status: "partial",
      platforms: [
        { status: "published" },
        story("published"),
        story("failed", { errorMessage: "Mídia recusada pelo Instagram." }),
        story("published"),
      ],
    });
    const linhas = linhasDosDestinos(destinos, "peca");
    expect(linhas[0]).toMatchObject({ rotulo: "Feed", estado: "publicado" });
    expect(linhas[1]).toMatchObject({ rotulo: "Stories", estado: "em parte" });
    expect(linhas[1].frase).toMatch(/^2 de 3 publicados; não saiu o story 2: /);
    expect(resumoDoQueSaiu(destinos, "peca")).toBe("Publicado no Feed e em 2 stories");
  });

  it("vídeo: Reel no ar, Story recusado", () => {
    const destinos = destinosDoPost({
      status: "partial",
      platforms: [{ status: "published" }, story("failed")],
    });
    expect(linhasDosDestinos(destinos, "video").map((l) => [l.rotulo, l.estado, l.frase])).toEqual([
      ["Reel", "publicado", "Publicado."],
      ["Story", "falhou", "Não saiu."],
    ]);
  });

  it("um destino só: nada a mais na tela", () => {
    const destinos = destinosDoPost({ status: "published", platforms: [{ status: "published" }] });
    expect(linhasDosDestinos(destinos, "peca")).toEqual([]);
    expect(resumoDoQueSaiu(destinos, "peca")).toBeNull();
    expect(destinoDosDestinos(destinos)).toBeNull();
  });
});
