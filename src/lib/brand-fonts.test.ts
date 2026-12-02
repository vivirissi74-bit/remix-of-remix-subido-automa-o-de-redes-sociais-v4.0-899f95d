// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import { loadBrandFonts } from "./brand-fonts";

// TESTE 2, 23/11/2026: o Google recusa "Open Sans 900" (a família vai até 800) sem
// CORS; a folha ficava ilegível na página e cada exportação do html-to-image
// tropeçava nela (4 erros no console por slide).
describe("folha de fonte recusada", () => {
  it("sai da página; a que carregou fica", () => {
    // os <link> vão para um contêiner fora do documento: o happy-dom não baixa nada
    const cabeca = document.createElement("div");
    const espiao = vi
      .spyOn(document.head, "appendChild")
      .mockImplementation(<T extends Node>(no: T) => cabeca.appendChild(no));
    loadBrandFonts("Open Sans, sans-serif");
    espiao.mockRestore();
    const links = () => [...cabeca.querySelectorAll<HTMLLinkElement>("link")];
    expect(links()).toHaveLength(4);
    const recusada = links().find((l) => l.href.includes("wght@900"));
    const aceita = links().find((l) => l.href.includes("wght@800"));
    recusada?.onerror?.(new Event("error"));
    aceita?.onload?.(new Event("load"));
    expect(links()).toHaveLength(3);
    expect(links().some((l) => l.href.includes("wght@900"))).toBe(false);
    expect(links()).toContain(aceita);
  });
});
