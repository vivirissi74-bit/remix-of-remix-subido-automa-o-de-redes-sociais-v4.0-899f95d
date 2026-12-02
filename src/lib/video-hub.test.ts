import { describe, expect, it } from "vitest";

import {
  abreALinhaDoTempo,
  buscaDaLinha,
  ESCOLHAS_DA_LINHA,
  HUB_HAVE,
  HUB_ROUTES,
  IDEIA_DA_LINHA_MAX,
  ideiaParaALinha,
  routeForWant,
  wantOpensByUrl,
} from "./video-hub";

describe("wantOpensByUrl", () => {
  it("rota com tela pronta abre pela URL", () => {
    expect(wantOpensByUrl("scenes")).toBe(true);
    expect(wantOpensByUrl("avatar")).toBe(true);
  });
  it("rota em preparação (reenquadrar) não abre pela URL", () => {
    expect(wantOpensByUrl("reframe")).toBe(false);
  });
  it("valor desconhecido não abre", () => {
    expect(wantOpensByUrl("qualquer")).toBe(false);
    expect(wantOpensByUrl(undefined)).toBe(false);
  });
});

describe("textos do hub", () => {
  it("'Mudar o estilo' não oferece o estilo da marca (a marca não muda a imagem do vídeo)", () => {
    const estilo = Object.values(HUB_ROUTES)
      .flat()
      .find((r) => r.want === "style");
    expect(estilo?.line.toLowerCase()).not.toContain("marca");
  });
  it("o limite de 'Um vídeo meu' diz os dois caminhos", () => {
    const video = HUB_HAVE.find((h) => h.id === "video");
    expect(video?.line).toMatch(/30 s/);
    expect(video?.line).toMatch(/2 min/);
  });
});

describe("Vídeo de cenas, cena a cena (18/11)", () => {
  it("abre a linha do tempo; o vídeo comigo nas cenas segue no formulário", () => {
    expect(abreALinhaDoTempo("scenes")).toBe(true);
    expect(abreALinhaDoTempo("presenter")).toBe(false);
    expect(abreALinhaDoTempo(undefined)).toBe(false);
  });
  it("diz 'Vídeo de cenas', com a narração opcional e sem exigir o ElevenLabs", () => {
    const cenas = routeForWant("scenes")!;
    expect(cenas.label).toBe("Vídeo de cenas");
    expect(cenas.line).toMatch(/com ou sem narração/);
    expect(cenas.via).toMatch(/narração opcional/);
    expect(cenas.providers).not.toContain("elevenlabs");
    // a mesma rota em "Minha foto" (mais opções) herda os textos
    const naFoto = HUB_ROUTES.photo.find((r) => r.want === "scenes")!;
    expect(naFoto.label).toBe("Vídeo de cenas");
    expect(routeForWant("presenter")?.label).toBe("Vídeo comigo nas cenas");
  });
  it("no hub, a rota diz que modelo, duração e narração são escolhidos em cada cena", () => {
    expect(routeForWant("scenes")?.options).toBe(ESCOLHAS_DA_LINHA);
    expect(ESCOLHAS_DA_LINHA).toBe(
      "Você escolhe o modelo, a duração e a narração de cada cena no próximo passo.",
    );
  });
});

describe("a ideia segue para a linha do tempo (?brief=)", () => {
  it("leva o texto inteiro, até o teto do pedido da cena; vazio não vai", () => {
    expect(ideiaParaALinha("Banho sem pressa")).toEqual({ brief: "Banho sem pressa" });
    // espaço nas pontas fica: o campo mostra o texto como veio
    expect(ideiaParaALinha("  Banho  ")).toEqual({ brief: "  Banho  " });
    expect(ideiaParaALinha("   ")).toEqual({});
    expect(ideiaParaALinha(undefined)).toEqual({});
    expect(ideiaParaALinha(42)).toEqual({});
    const longa = "a".repeat(IDEIA_DA_LINHA_MAX + 50);
    expect(ideiaParaALinha(longa).brief).toHaveLength(IDEIA_DA_LINHA_MAX);
    expect(IDEIA_DA_LINHA_MAX).toBe(6000);
  });
  it("a busca de /videos/linha aceita o formato e a ideia, e nada mais", () => {
    expect(buscaDaLinha({ formato: "16:9", brief: "Um gato no sofá." })).toEqual({
      formato: "16:9",
      brief: "Um gato no sofá.",
    });
    expect(buscaDaLinha({ formato: "4:3", brief: "" })).toEqual({});
    expect(buscaDaLinha({ brief: "Ideia", outro: "x" })).toEqual({ brief: "Ideia" });
  });
});
