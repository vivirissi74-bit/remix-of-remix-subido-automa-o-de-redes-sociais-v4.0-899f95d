import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { IDS_DE_VIDEO } from "../../supabase/functions/_shared/assistant-videos";
import {
  botaoDoVideo,
  IDS_NA_TELA,
  videoDoAssistente,
} from "@/components/assistant/catalogo-videos";

// A lista fechada do servidor (o que o modelo pode mandar em `show_video`) e o
// catálogo da tela falam dos mesmos vídeos, e todos já existem em public/.
describe("vídeos do assistente", () => {
  it("servidor e tela têm os mesmos ids (os 13 vídeos que já existem)", () => {
    expect([...IDS_DE_VIDEO].sort()).toEqual([...IDS_NA_TELA].sort());
    expect(IDS_NA_TELA).toHaveLength(13);
    expect(IDS_NA_TELA).toEqual(
      expect.arrayContaining([
        "video-com-ia",
        "modelo-de-referencia",
        "conectar-o-essencial",
        "editar-peca-claude",
      ]),
    );
  });

  it("todo vídeo tem mp4, capa e passos de verdade em public/", () => {
    for (const id of IDS_NA_TELA) {
      const v = videoDoAssistente(id)!;
      expect(v.passos.length, id).toBeGreaterThan(0);
      for (const arquivo of [v.mp4, v.jpg]) {
        expect(existsSync(resolve("public", `.${arquivo}`)), arquivo).toBe(true);
      }
    }
  });

  it("id desconhecido não vira card", () => {
    expect(videoDoAssistente("toString")).toBeNull();
    expect(videoDoAssistente("../segredo")).toBeNull();
  });

  it("botão de admin só para admin; o de criar, para todos", () => {
    const acao = (video: string, admin: boolean) =>
      ({ type: "show_video", video, label: "x", admin }) as const;
    expect(botaoDoVideo(acao("zernio", false))).toBeNull();
    expect(botaoDoVideo(acao("zernio", true))).toMatchObject({
      type: "open_integration",
      id: "zernio",
    });
    expect(botaoDoVideo(acao("conector-claude", false))).toBeNull();
    expect(botaoDoVideo(acao("conector-claude", true))).toMatchObject({ hash: "conector-claude" });
    expect(botaoDoVideo(acao("conectar-o-essencial", false))).toBeNull();
    expect(botaoDoVideo(acao("video-com-ia", false))).toMatchObject({ to: "/videos/novo" });
    expect(botaoDoVideo(acao("modelo-de-referencia", false))).toMatchObject({ to: "/criar" });
  });
});
