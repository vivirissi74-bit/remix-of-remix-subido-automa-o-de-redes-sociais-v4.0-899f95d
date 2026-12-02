import { describe, expect, it } from "vitest";

import { FORMAT_LABELS, STATIC_FORMATS, formatosEmOrdem } from "@/components/criar/formats";
import { formatsOfPlatform } from "@/hooks/use-account-formats";
import {
  CANAIS_DE_PECA,
  CANAIS_OCULTOS,
  CHANNEL_TYPES,
  REDES_ATIVAS,
  REDES_COM_VIDEO_SEMPRE,
  canalOculto,
  formatoSaiNaRede,
  redeAtiva,
  redesDoFormato,
  saiComoDocumento,
} from "@/hooks/use-channels";
import { CHANNEL_TO_ZERNIO_PLATFORM, REDES_PARA_CONECTAR } from "@/hooks/use-zernio";

// 23/11/2026 (decisão do Samuel): o app começa com Instagram, LinkedIn e TikTok.
// X, Threads e Facebook saem da tela, mas a peça antiga continua abrindo e publicando.

describe("redes do app", () => {
  it("as três redes aparecem para conectar, e só elas", () => {
    expect([...REDES_ATIVAS]).toEqual(["instagram", "linkedin", "tiktok"]);
    expect([...REDES_PARA_CONECTAR]).toEqual(["instagram", "linkedin", "tiktok"]);
    for (const fora of ["twitter", "threads", "facebook"]) {
      expect(REDES_PARA_CONECTAR).not.toContain(fora);
      expect(redeAtiva(fora)).toBe(false);
    }
  });

  it("o Criar não oferece X, Threads nem Facebook", () => {
    for (const oculto of ["x_post", "threads_post", "facebook_post"] as const) {
      expect(canalOculto(oculto)).toBe(true);
      expect(CANAIS_DE_PECA).not.toContain(oculto);
      expect(STATIC_FORMATS).not.toContain(oculto);
      expect(formatosEmOrdem([oculto])).not.toContain(oculto);
    }
    expect([...STATIC_FORMATS].sort()).toEqual(
      ["instagram_carousel", "instagram_post", "instagram_stories", "linkedin_post"].sort(),
    );
  });

  it("a peça antiga dessas redes ainda resolve a plataforma e o rótulo", () => {
    // o tipo segue no enum e no mapa de publicação: a peça antiga abre e publica
    for (const oculto of CANAIS_OCULTOS) expect(CHANNEL_TYPES).toContain(oculto);
    expect(CHANNEL_TO_ZERNIO_PLATFORM.x_post).toBe("twitter");
    expect(CHANNEL_TO_ZERNIO_PLATFORM.threads_post).toBe("threads");
    expect(CHANNEL_TO_ZERNIO_PLATFORM.facebook_post).toBe("facebook");
    expect(FORMAT_LABELS.x_post).toBe("X");
  });
});

describe("formatos por rede (23/11/2026)", () => {
  it("o carrossel sai no Instagram e no LinkedIn; o resto, só na rede de origem", () => {
    expect(formatoSaiNaRede("instagram_carousel", "instagram")).toBe(true);
    expect(formatoSaiNaRede("instagram_carousel", "linkedin")).toBe(true);
    expect(formatoSaiNaRede("instagram_post", "linkedin")).toBe(false);
    expect(formatoSaiNaRede("instagram_carousel", null)).toBe(false);
    expect(saiComoDocumento("instagram_carousel", "linkedin")).toBe(true);
    expect(saiComoDocumento("instagram_carousel", "instagram")).toBe(false);
    // a rede de origem (a do mapa de publicação) é a primeira de cada formato
    for (const type of CHANNEL_TYPES) {
      expect(redesDoFormato(type)[0]).toBe(CHANNEL_TO_ZERNIO_PLATFORM[type]);
    }
  });

  it("Contas: Instagram como hoje, LinkedIn com post e carrossel, TikTok só com vídeo", () => {
    expect([...formatsOfPlatform("instagram")].sort()).toEqual(
      ["instagram_carousel", "instagram_post", "instagram_reel", "instagram_stories"].sort(),
    );
    expect([...formatsOfPlatform("linkedin")].sort()).toEqual([
      "instagram_carousel",
      "linkedin_post",
    ]);
    expect(formatsOfPlatform("tiktok")).toEqual([]);
    expect(formatsOfPlatform("twitter")).toEqual([]);
    expect([...REDES_COM_VIDEO_SEMPRE]).toEqual(["linkedin", "tiktok"]);
  });
});
