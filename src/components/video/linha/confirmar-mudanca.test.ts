import { describe, expect, it } from "vitest";

import { confirmacaoDaMudanca } from "@/components/video/linha/confirmar-mudanca";
import { estimativaDaMudanca } from "@/lib/linha-da-tela";

describe("confirmação do Mudar um detalhe", () => {
  it("confirma com o teto do modelo de edição e de que ele depende, no rótulo do botão", () => {
    const est = estimativaDaMudanca({ nome: "Kling 4.0", usd: 0.47 }, 5)!;
    const t = confirmacaoDaMudanca({ numero: 2, usd: est.usd, depende: est.depende });
    expect(t.title).toBe("Mudar um detalhe da cena 2?");
    expect(t.confirmLabel).toBe("Mudar a cena 2");
    expect(t.busyLabel).toBe("Enviando…");
    expect(t.description.startsWith("Custa até ")).toBe(true);
    expect(t.description).toContain("Kling 4.0 · 5 s · cobrado na sua conta do Replicate");
    expect(t.description).toContain("A cena de agora fica no vídeo até a mudada chegar");
  });

  it("sem preço no catálogo, diz que não há estimativa em vez de sumir", () => {
    const est = estimativaDaMudanca({ nome: "Runway Aleph", usd: null }, 5)!;
    const t = confirmacaoDaMudanca({ numero: 1, usd: est.usd, depende: est.depende });
    expect(t.description.startsWith("Sem estimativa de custo: Runway Aleph · 5 s")).toBe(true);
  });
});
