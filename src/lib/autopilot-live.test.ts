import { describe, expect, it } from "vitest";

import { AUTOPILOT_STEP_IDS } from "@/hooks/use-brand-autopilot";
import { CREATION_LINES, LIVE_LINES, creationLineAt, liveLineAt } from "./autopilot-live";

describe("frases da espera da leitura da marca", () => {
  it("toda etapa tem ao menos uma frase, sem reticências nem ponto no fim", () => {
    for (const id of AUTOPILOT_STEP_IDS) {
      expect(LIVE_LINES[id].length).toBeGreaterThan(0);
      for (const line of LIVE_LINES[id]) expect(line).not.toMatch(/[.…]$/);
    }
  });

  it("anda uma frase por vez e para na última", () => {
    expect(liveLineAt("ler_instagram", 0)).toBe("Abrindo o seu perfil no Instagram");
    expect(liveLineAt("ler_instagram", 1)).toBe("Coletando os posts mais recentes");
    expect(liveLineAt("ler_instagram", 99)).toBe(LIVE_LINES.ler_instagram.at(-1));
  });
});

describe("frases da espera da criação de uma peça", () => {
  it("anda uma frase por vez, para na última e cala em status sem frase", () => {
    expect(creationLineAt("generating", 0)).toBe("Escrevendo na voz da marca");
    expect(creationLineAt("generating", 99)).toBe(CREATION_LINES.generating.at(-1));
    expect(creationLineAt("awaiting_review", 0)).toBeNull();
    expect(creationLineAt("failed", 0)).toBeNull();
  });
});
