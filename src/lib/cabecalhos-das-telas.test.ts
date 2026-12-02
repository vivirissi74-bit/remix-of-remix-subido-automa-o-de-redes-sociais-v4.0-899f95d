import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CABECALHOS, cabecalhoDaRota, estaNaAreaLogada } from "@/lib/cabecalhos-das-telas";

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return /\.tsx$/.test(nome) && !caminho.endsWith("cabecalhos-das-telas.ts") ? [caminho] : [];
  });
}

describe("cabeçalho da tela no carregamento", () => {
  it("acha pelo caminho exato, com ou sem barra no fim", () => {
    expect(cabecalhoDaRota("/videos")?.titulo).toBe("Vídeos");
    expect(cabecalhoDaRota("/videos/")?.titulo).toBe("Vídeos");
    expect(cabecalhoDaRota("/biblioteca/abc")).toBeNull();
  });

  it("não vale fora da área logada", () => {
    expect(estaNaAreaLogada("/login")).toBe(false);
    expect(estaNaAreaLogada("/onboarding")).toBe(false);
    expect(estaNaAreaLogada("/api/public/jobs/x")).toBe(false);
    expect(estaNaAreaLogada("/videos")).toBe(true);
    expect(estaNaAreaLogada("/")).toBe(true);
  });

  // o carregamento mostra o cabeçalho REAL: texto mudou na tela, muda no mapa
  it("título e descrição do mapa são os que as telas desenham", () => {
    const fonte = arquivos(join(process.cwd(), "src")).map((f) => readFileSync(f, "utf8"));
    const existe = (texto: string) => fonte.some((codigo) => codigo.includes(texto));
    for (const [rota, cab] of Object.entries(CABECALHOS)) {
      expect(existe(cab.titulo), `${rota}: título`).toBe(true);
      if (cab.descricao) expect(existe(cab.descricao), `${rota}: descrição`).toBe(true);
    }
  });
});
