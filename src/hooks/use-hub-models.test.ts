import { describe, expect, it } from "vitest";

import { withHiggsfieldLogin, type ResolvedChoice } from "@/hooks/use-hub-models";
import { HUB_ROUTES, routeModels, type ModelChoice } from "@/lib/video-hub";

const scenes = HUB_ROUTES.idea.find((r) => r.want === "scenes")!;
const presenter = HUB_ROUTES.idea.find((r) => r.want === "presenter")!;
const ready = (choice: ModelChoice): ResolvedChoice => ({
  choice,
  state: "ready",
  cost: choice.cost,
  time: choice.time,
});
const ids = (list: ResolvedChoice[]) => list.map((c) => c.choice.id);
const NUNCA = ["seedance_2_5", "cinematic_studio_video_4_0"];

describe("Higgsfield no hub (D1)", () => {
  it("o plano só traz o Cinema Studio que o motor roda", () => {
    for (const route of [scenes, presenter]) {
      const hf = routeModels(route).filter((m) => m.provider === "higgsfield");
      expect(hf.map((m) => m.id)).toEqual(["cinema_studio_4_0"]);
    }
  });

  it("com o login válido, aparecem; sem ele, somem", () => {
    const plan = routeModels(scenes).map(ready);
    expect(ids(withHiggsfieldLogin(scenes, plan, "on"))).toContain("cinema_studio_4_0");
    for (const login of ["off", "unknown"] as const) {
      const sem = withHiggsfieldLogin(scenes, plan, login);
      expect(sem.some((c) => c.choice.provider === "higgsfield")).toBe(false);
      expect(sem.length).toBeGreaterThan(0);
    }
  });

  it("enquanto o login é conferido, fica em conferindo", () => {
    const plan = routeModels(presenter).map(ready);
    const hf = withHiggsfieldLogin(presenter, plan, "loading").filter(
      (c) => c.choice.provider === "higgsfield",
    );
    expect(hf.every((c) => c.state === "checking")).toBe(true);
  });

  it("modelo que nunca roda some, mesmo vindo do catálogo e com login", () => {
    const doCatalogo = NUNCA.map((id) =>
      ready({ provider: "higgsfield", id, label: id, cost: "", time: "" }),
    );
    expect(ids(withHiggsfieldLogin(scenes, doCatalogo, "on"))).toEqual(["cinema_studio_4_0"]);
    expect(withHiggsfieldLogin(scenes, doCatalogo, "off")).toEqual([]);
  });

  it("catálogo sem Higgsfield: com o login, o Cinema Studio entra depois das linhas dele", () => {
    const catalogo = routeModels(scenes)
      .filter((m) => m.provider === "replicate")
      .map(ready);
    const com = withHiggsfieldLogin(scenes, catalogo, "on");
    expect(ids(com).slice(0, catalogo.length)).toEqual(ids(catalogo));
    expect(ids(com).slice(catalogo.length)).toEqual(["cinema_studio_4_0"]);
    expect(com.every((c) => c.state === "ready")).toBe(true);
  });
});
