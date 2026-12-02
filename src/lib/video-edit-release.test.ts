import { describe, expect, it } from "vitest";

import {
  INTEGRATION_BY_ID,
  INTEGRATION_IDS_NA_TELA,
  VIDEO_EDIT_AUTO_LIVE,
} from "@/lib/integrations";

describe("liberação do editor de vídeo", () => {
  it("o editor de vídeo não é cartão de integração: o Claude edita pelo conector", () => {
    // saiu em 24/11/2026: selo "Ativo" fixo, sem ação, repetia o bloco do conector
    expect(INTEGRATION_IDS_NA_TELA as string[]).not.toContain("claude_editor");
    expect(Object.keys(INTEGRATION_BY_ID)).not.toContain("claude_editor");
  });

  it("a chave automática continua escondida enquanto nada dispara a edição", () => {
    expect(VIDEO_EDIT_AUTO_LIVE).toBe(false);
  });
});
