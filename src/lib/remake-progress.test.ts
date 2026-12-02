import { describe, expect, it } from "vitest";

import { remakeProgress } from "./remake-progress";

const job = (status: string, remake?: unknown, mode = "remake") => ({
  status,
  config: { mode },
  artifacts: remake === undefined ? {} : { remake },
});

describe("remakeProgress", () => {
  it("só fala de remake ativo", () => {
    expect(remakeProgress(job("videos", {}, "avatar_video"))).toBeNull();
    expect(remakeProgress(job("failed", { done: [] }))).toBeNull();
    expect(remakeProgress(job("done", { done: ["visual"] }))).toBeNull();
  });

  it("mostra a normalização da rotação", () => {
    expect(remakeProgress(job("videos", { done: [], normalizando: { id: "x" } }))).toMatch(
      /rotação/,
    );
  });

  it("mostra a etapa em voo e as prontas", () => {
    const s = remakeProgress(job("videos", { done: ["person"], pending: { stage: "visual" } }));
    expect(s).toMatch(/^Editando a cena\. 1 etapa pronta\./);
    expect(s).toMatch(/pode sair da tela/);
  });

  it("montagem e fila", () => {
    expect(remakeProgress(job("muxing", { done: ["visual", "speech"] }))).toBe(
      "Juntando o som e a legenda. 2 etapas prontas.",
    );
    expect(remakeProgress(job("queued"))).toBe("Na fila para começar.");
  });
});
