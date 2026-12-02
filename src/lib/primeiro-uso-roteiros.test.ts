import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { rotuloDoGerarCena } from "@/lib/confirmar-gasto";

import { HELP } from "../../supabase/functions/_shared/help-content";
import { OUTROS_LINKS } from "@/lib/links-do-app";
import {
  passoNoTempo,
  ROTEIRO_EDITAR_PECA,
  ROTEIROS,
  rotulosDoPasso,
  vttDoRoteiro,
} from "@/lib/primeiro-uso-roteiros";
import { CHAVES_DOS_TUTORIAIS } from "@/lib/tutoriais-primeiro-uso";

const roteiros = Object.values(ROTEIROS);

describe("roteiros de primeiro uso", () => {
  it("há um roteiro por vídeo, com a chave certa", () => {
    expect(Object.keys(ROTEIROS).sort()).toEqual([...CHAVES_DOS_TUTORIAIS].sort());
    for (const [chave, r] of Object.entries(ROTEIROS)) expect(r.chave).toBe(chave);
  });

  it("os passos andam no tempo e cabem no vídeo", () => {
    for (const r of roteiros) {
      // o passo 1 entra depois da abertura do vídeo
      expect(r.passos[0].inicio).toBeGreaterThanOrEqual(0);
      r.passos.forEach((p, i) => {
        if (i > 0) expect(p.inicio).toBeGreaterThan(r.passos[i - 1].inicio);
        expect(p.inicio).toBeLessThan(r.segundos);
      });
    }
  });

  it("os vídeos não citam número de preço, nem nome de modelo de IA", () => {
    for (const r of roteiros) {
      const tudo = r.passos.map((p) => p.texto).join(" ");
      expect(tudo).not.toMatch(/R\$|US\$|Gemini|Kling|Veo|Seedance|GPT/);
    }
  });

  it("o passo da vez segue o tempo do vídeo", () => {
    const passos = ROTEIROS["video-com-ia"].passos;
    expect(passoNoTempo(passos, 0)).toBe(-1);
    expect(passoNoTempo(passos, 2.4)).toBe(0);
    expect(passoNoTempo(passos, 7.5)).toBe(1);
    expect(passoNoTempo(passos, 47.9, 48)).toBe(passos.length - 1);
    // a tela final não marca passo
    expect(passoNoTempo(passos, 49, 48)).toBe(-1);
    expect(passoNoTempo(passos, -1)).toBe(-1);
  });

  it("a faixa de legenda tem um trecho por passo, sem os colchetes", () => {
    const vtt = vttDoRoteiro(ROTEIROS["modelo-de-referencia"]);
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).toContain("00:00:07.200 --> 00:00:12.000");
    expect(vtt).toContain("No Criar, cole o link no campo do tema");
    expect(vtt).not.toContain("[");
  });

  it("os rótulos da tela saem dos colchetes", () => {
    expect(rotulosDoPasso("Escolha [Só a ideia] e [Vídeo de cenas]")).toEqual([
      "Só a ideia",
      "Vídeo de cenas",
    ]);
  });

  it("o guia de links nunca chama a IA inclusa de grátis", () => {
    const tudo = OUTROS_LINKS.map((l) => `${l.onde} ${l.aceita} ${l.custo}`).join(" ");
    expect(tudo).not.toMatch(/grátis|gratuit|sem custo nenhum/i);
  });

  it("a Ajuda tem os mesmos passos, na tela de cada vídeo", () => {
    const telas: Record<string, string> = {
      "modelo-de-referencia": "/criar",
      "video-com-ia": "/videos/novo",
      "editar-peca-claude": "/biblioteca",
    };
    for (const r of [...roteiros, ROTEIRO_EDITAR_PECA]) {
      const entrada = HELP.find((h) => h.rota === telas[r.chave]);
      const texto = entrada?.passos.join("\n") ?? "";
      for (const p of r.passos) {
        expect(texto, p.texto).toContain(p.texto.replace(/\[([^\]]+)\]/g, "“$1”"));
      }
    }
  });

  it("a legenda queimada no vídeo é o mesmo texto e o mesmo tempo dos passos escritos", async () => {
    // mesmo jeito do teste das chaves: o roteiro do render é .mjs, fora do tsconfig
    const caminho = join(process.cwd(), "scripts", "tutoriais", "primeiro-uso.mjs");
    const { PRIMEIRO_USO } = (await import(/* @vite-ignore */ caminho)) as {
      PRIMEIRO_USO: Record<
        string,
        { passos: string[]; inicios: number[]; fim?: number; duracao?: number }
      >;
    };
    const { FIM_PRIMEIRO_USO } = (await import(
      /* @vite-ignore */ join(process.cwd(), "scripts", "tutoriais", "linha.mjs")
    )) as { FIM_PRIMEIRO_USO: number };
    for (const r of roteiros) {
      expect(r.fimDosPassos).toBe(FIM_PRIMEIRO_USO);
      const render = PRIMEIRO_USO[r.chave];
      expect(render, r.chave).toBeDefined();
      expect(render.passos).toEqual(r.passos.map((p) => p.texto));
      expect(render.inicios).toEqual(r.passos.map((p) => p.inicio));
    }
    // o vídeo de editar a peça é mais curto: fim e duração vêm do próprio render
    const r = ROTEIRO_EDITAR_PECA;
    const render = PRIMEIRO_USO[r.chave];
    expect(render, r.chave).toBeDefined();
    expect(render.passos).toEqual(r.passos.map((p) => p.texto));
    expect(render.inicios).toEqual(r.passos.map((p) => p.inicio));
    expect(render.fim).toBe(r.fimDosPassos);
    expect(render.duracao).toBe(r.segundos);
  });

  it("todo rótulo entre colchetes existe na tela de verdade", () => {
    const raiz = resolve(__dirname, "../..");
    const fora = new Set([
      resolve(raiz, "src/lib/primeiro-uso-roteiros.ts"),
      resolve(raiz, "src/lib/primeiro-uso-roteiros.test.ts"),
    ]);
    const arquivos: string[] = [];
    const andar = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const caminho = join(dir, nome);
        if (statSync(caminho).isDirectory()) andar(caminho);
        else if (/\.(tsx?|mjs)$/.test(nome) && !/\.test\./.test(nome) && !fora.has(caminho)) {
          arquivos.push(caminho);
        }
      }
    };
    andar(resolve(raiz, "src"));
    // sem comentários: o rótulo tem de estar na tela, não numa nota do código
    const codigo = arquivos
      .map((a) => readFileSync(a, "utf8"))
      .join("\n")
      .replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // o texto inteiro, entre aspas ou entre tags: "Gerar" não vale por "Gerar novo vídeo"
    const naTela = (t: string) =>
      new RegExp(`(["'\`>]\\s*)${escapar(t)}(\\s*[<"'\`])`).test(codigo);
    // o botão da cena é montado pela função (Gerar cena 1, Refazer cena 2…)
    const montados = new Set([rotuloDoGerarCena("nova", 1)]);
    for (const r of roteiros) {
      for (const p of r.passos) {
        for (const rotulo of rotulosDoPasso(p.texto)) {
          if (montados.has(rotulo)) continue;
          // caminho de menu: cada parte é um item ("Biblioteca › Modelos")
          for (const parte of rotulo.split(" › ")) {
            expect(naTela(parte), `${r.chave}: "${parte}"`).toBe(true);
          }
        }
      }
    }
  });
});
