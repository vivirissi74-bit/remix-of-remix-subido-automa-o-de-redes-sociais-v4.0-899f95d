import { describe, expect, it } from "vitest";

import type { SceneEditModes } from "@/components/video/scene-edit";
import { pickEditModes } from "@/components/video/scene-edit-modes";

const mode = (available: boolean): Record<string, SceneEditModes> => ({
  "1": { edit: { available, usd: 1 }, redo: { available: true, usd: 2 } },
});

describe("pickEditModes", () => {
  const velho = { edit_modes: mode(false), edit_modes_at: "2026-11-07T10:00:00Z" };
  const novo = { edit_modes: mode(true), edit_modes_at: "2026-11-07T12:00:00Z" };

  it("mostra o que o job já tem enquanto a resposta não chega", () => {
    expect(pickEditModes(velho, undefined)).toBe(velho.edit_modes);
  });

  it("usa a resposta nova (ex.: depois de conectar um provedor)", () => {
    expect(pickEditModes(velho, novo)).toBe(novo.edit_modes);
    expect(pickEditModes({ edit_modes: mode(false) }, novo)).toBe(novo.edit_modes);
  });

  it("o job regravado depois da resposta (edição feita) vale mais", () => {
    expect(pickEditModes(novo, velho)).toBe(novo.edit_modes);
  });

  it("sem nada no job, usa a resposta; sem nada, null", () => {
    expect(pickEditModes({}, novo)).toBe(novo.edit_modes);
    expect(pickEditModes(null, null)).toBeNull();
  });
});
