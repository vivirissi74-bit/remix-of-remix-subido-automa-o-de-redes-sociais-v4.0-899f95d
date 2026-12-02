import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  exemploDe,
  faixaIdealDe,
  faixaPorPlanos,
  FICHA_GENERICA,
  FICHAS,
  fichaDe,
  linhasFixasDe,
  todasAsLinhasFixas,
} from "@/lib/fichas-de-video";
import { textoCitaPessoa } from "@/lib/texto-cita-pessoa";

const CONTEXTOS_DO_EXEMPLO = ["cena_sem_imagem", "cena_com_imagem", "edicao"] as const;

/** Todo exemplo não nulo, com o nome da ficha e o contexto. */
function exemplos(): { nome: string; texto: string; evitar: string[] }[] {
  const lista: { nome: string; texto: string; evitar: string[] }[] = [];
  for (const f of [...FICHAS, FICHA_GENERICA]) {
    for (const contexto of CONTEXTOS_DO_EXEMPLO) {
      const texto = f.exemplos[contexto];
      if (texto !== null)
        lista.push({ nome: `${f.nome} · ${contexto}`, texto, evitar: f.evitar_palavras });
    }
  }
  return lista;
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const temPalavra = (texto: string, palavra: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${escapar(palavra)}(?=$|[^\\p{L}\\p{N}])`, "iu").test(texto);

describe("fichas-de-video", () => {
  it("é a mesma cópia do servidor", () => {
    const raiz = resolve(__dirname, "../..");
    const front = readFileSync(resolve(raiz, "src/lib/fichas-de-video.ts"), "utf8");
    const edge = readFileSync(
      resolve(raiz, "supabase/functions/_shared/fichas-de-video.ts"),
      "utf8",
    );
    expect(front).toBe(edge);
  });

  it("toda dica cabe sob o campo (até 160 caracteres), em cada contexto", () => {
    for (const f of [...FICHAS, FICHA_GENERICA]) {
      for (const [contexto, texto] of Object.entries(f.dicas)) {
        expect(texto.length, `${f.nome} · ${contexto}`).toBeLessThanOrEqual(160);
        expect(texto.trim().length, `${f.nome} · ${contexto}`).toBeGreaterThan(0);
      }
    }
  });

  it("nenhum id aparece em duas fichas", () => {
    const vistos = new Map<string, string>();
    for (const f of FICHAS) {
      for (const id of f.ids) {
        expect(vistos.get(id), `${id} em ${f.nome}`).toBeUndefined();
        vistos.set(id, f.nome);
      }
    }
    expect(vistos.size).toBeGreaterThan(0);
  });

  it("sem modelo ou com modelo desconhecido, a genérica, que nunca agrupa planos", () => {
    for (const id of [null, undefined, "", "fornecedor/modelo-que-nao-existe"]) {
      const f = fichaDe(id);
      expect(f).toBe(FICHA_GENERICA);
      expect(f.cortes.sintaxe).toBe("nenhuma");
    }
  });

  it("com ficha, devolve a do modelo", () => {
    expect(fichaDe("kwaivgi/kling-v4.0").nome).toBe("Kling 4.0");
    expect(fichaDe("google/veo-3.1-fast").nome).toBe("Veo 3.1");
  });

  it("faixa ideal: 0 < min < max <= max_chars em toda ficha e contexto com fonte", () => {
    let com = 0;
    for (const f of [...FICHAS, FICHA_GENERICA]) {
      for (const contexto of ["cena_sem_imagem", "cena_com_imagem", "edicao"] as const) {
        const faixa = f.faixa_ideal[contexto];
        if (!faixa) continue;
        com++;
        const nome = `${f.nome} · ${contexto}`;
        expect(faixa.min, nome).toBeGreaterThan(0);
        expect(faixa.min, nome).toBeLessThan(faixa.max);
        expect(faixa.max, nome).toBeLessThanOrEqual(f.max_chars);
        expect(["fabricante", "exemplos", "indireta"], nome).toContain(faixa.fonte);
        expect(["alta", "media", "baixa"], nome).toContain(faixa.certeza);
        expect(faixa.fonte_texto, nome).toContain("17/11/2026");
        if (faixa.fonte === "fabricante") {
          expect(["LTX 2.3 Pro · cena_sem_imagem", "PixVerse 6 Max · cena_sem_imagem"]).toContain(
            nome,
          );
        }
        if (faixa.fonte === "indireta") expect(nome).toBe("HappyHorse 1.1 · cena_com_imagem");
        if (faixa.aviso_acima) expect(f.nome).toBe("Seedance 2.0");
      }
    }
    expect(com).toBe(25);
    expect(FICHA_GENERICA.faixa_ideal).toEqual({
      cena_sem_imagem: null,
      cena_com_imagem: null,
      edicao: null,
    });
  });

  it("faixaIdealDe: ideia do vídeo e refazer ficam sem faixa", () => {
    const kling = fichaDe("kwaivgi/kling-v4.0");
    expect(faixaIdealDe(kling, "cena_sem_imagem")).toEqual(
      expect.objectContaining({ min: 130, max: 530 }),
    );
    expect(faixaIdealDe(kling, "cena_com_imagem")).toEqual(
      expect.objectContaining({ min: 190, max: 590 }),
    );
    expect(faixaIdealDe(kling, "video_inteiro")).toBeNull();
    expect(faixaIdealDe(kling, "refazer")).toBeNull();
    expect(faixaIdealDe(kling, "edicao")).toBeNull();
    expect(faixaIdealDe(fichaDe("runwayml/aleph-2"), "edicao")).toEqual(
      expect.objectContaining({ min: 20, max: 100 }),
    );
    expect(faixaIdealDe(fichaDe("alibaba/happyhorse-1.1"), "cena_sem_imagem")).toBeNull();
  });

  it("faixaPorPlanos: N × a faixa, sem passar do teto; planos inválidos contam 1", () => {
    const faixa = { min: 130, max: 530 };
    expect(faixaPorPlanos(faixa, 2, 4000)).toEqual({
      min: 260,
      max: 1060,
      por_plano: { min: 130, max: 530 },
    });
    expect(faixaPorPlanos(faixa, 10, 4000).max).toBe(4000);
    expect(faixaPorPlanos({ min: 500, max: 2500 }, 4, 1500)).toEqual({
      min: 1500,
      max: 1500,
      por_plano: { min: 500, max: 2500 },
    });
    for (const invalido of [0, -1, 2.5, Number.NaN]) {
      expect(faixaPorPlanos(faixa, invalido, 4000)).toEqual(faixaPorPlanos(faixa, 1, 4000));
    }
    // teto inválido: sem teto, nunca NaN
    for (const teto of [Number.NaN, Number.POSITIVE_INFINITY, 0, -5]) {
      expect(faixaPorPlanos(faixa, 2, teto)).toEqual({
        min: 260,
        max: 1060,
        por_plano: { min: 130, max: 530 },
      });
    }
  });

  it("linhas do fim por contexto: imagem e pessoa só quando a cena tem", () => {
    const wan = fichaDe("alibaba/wan-3");
    const seedance = fichaDe("bytedance/seedance-2.0");
    const manter = "Maintain the look of the image throughout.";
    const rosto = "Faces and body proportions remain stable without deformation.";
    expect(linhasFixasDe(wan, { comImagem: false, comPessoa: true })).not.toContain(manter);
    expect(linhasFixasDe(wan, { comImagem: true, comPessoa: false })).toContain(manter);
    expect(linhasFixasDe(seedance, { comImagem: true, comPessoa: false })).not.toContain(rosto);
    expect(linhasFixasDe(seedance, { comImagem: false, comPessoa: true })).toContain(rosto);
    expect(todasAsLinhasFixas(wan)).toEqual(["No dialogue.", "No background music.", manter]);
    expect(todasAsLinhasFixas(fichaDe("kwaivgi/kling-v4.0"))).toEqual([
      "No dialogue. No subtitles.",
    ]);
  });

  it("exemplos: texto de tela de uma linha, sem aspas, dígito, palavra evitada nem promessa de custo", () => {
    const lista = exemplos();
    // 13 fichas × 2 começos de cena + 2 de edição + Grok (2) + Grok R2V (só do texto)
    expect(lista).toHaveLength(31);
    for (const { nome, texto, evitar } of lista) {
      expect(texto, nome).toBe(texto.trim());
      expect(texto.length, nome).toBeGreaterThanOrEqual(40);
      expect(texto, nome).not.toMatch(/\n\s*\n/);
      expect(texto, nome).not.toMatch(/["'“”‘’«»]/);
      expect(texto, nome).not.toMatch(/\d/);
      expect(texto, nome).not.toMatch(/sem custo|gr[aá]tis|gratuit/i);
      for (const palavra of evitar)
        expect(temPalavra(texto, palavra), `${nome}: ${palavra}`).toBe(false);
    }
  });

  it("exemplos: nenhum cita pessoa (a tela perguntaria se ela aparece na cena)", () => {
    for (const { nome, texto } of exemplos()) {
      expect(textoCitaPessoa(texto), nome).toEqual({ cita: false });
    }
  });

  it("exemplos: geração tem os dois começos de cena; edição, só a instrução de mudança", () => {
    const edicao = ["Runway Aleph 2", "Wan 2.7 Edit"];
    // referência → vídeo: não começa de imagem, só do texto guiado pelas fotos
    const soDoTexto = ["Grok Imagine R2V"];
    for (const f of [...FICHAS, FICHA_GENERICA]) {
      if (soDoTexto.includes(f.nome)) {
        expect(f.exemplos.cena_sem_imagem, f.nome).toBeTruthy();
        expect(f.exemplos.cena_com_imagem, f.nome).toBeNull();
        expect(f.exemplos.edicao, f.nome).toBeNull();
      } else if (edicao.includes(f.nome)) {
        expect(f.exemplos.cena_sem_imagem, f.nome).toBeNull();
        expect(f.exemplos.cena_com_imagem, f.nome).toBeNull();
        expect(f.exemplos.edicao, f.nome).toBeTruthy();
      } else {
        expect(f.exemplos.cena_sem_imagem, f.nome).toBeTruthy();
        expect(f.exemplos.cena_com_imagem, f.nome).toBeTruthy();
        expect(f.exemplos.edicao, f.nome).toBeNull();
      }
    }
  });

  it("exemplos com imagem: no máximo 3 pedem giro do produto", () => {
    // girar obriga o modelo a inventar o lado que a foto não mostra
    const giro = /(?<![\p{L}\p{N}])gir(?:a|ar|o|am|ando)(?![\p{L}\p{N}])/iu;
    const comGiro = [...FICHAS, FICHA_GENERICA].filter(
      (f) => f.exemplos.cena_com_imagem !== null && giro.test(f.exemplos.cena_com_imagem),
    );
    expect(comGiro.map((f) => f.nome).length).toBeLessThanOrEqual(3);
    expect(comGiro.map((f) => f.nome)).toEqual([]);
  });

  it("exemploDe: cena e edição devolvem o exemplo; ideia do vídeo e refazer, null", () => {
    const kling = fichaDe("kwaivgi/kling-v4.0");
    expect(exemploDe(kling, "cena_sem_imagem")).toBe(kling.exemplos.cena_sem_imagem);
    expect(exemploDe(kling, "cena_com_imagem")).toBe(kling.exemplos.cena_com_imagem);
    expect(exemploDe(kling, "edicao")).toBeNull();
    expect(exemploDe(kling, "video_inteiro")).toBeNull();
    expect(exemploDe(kling, "refazer")).toBeNull();
    const aleph = fichaDe("runwayml/aleph-2");
    expect(exemploDe(aleph, "edicao")).toBe(aleph.exemplos.edicao);
    expect(exemploDe(aleph, "edicao")).toBeTruthy();
    expect(exemploDe(aleph, "cena_sem_imagem")).toBeNull();
    for (const f of [...FICHAS, FICHA_GENERICA]) {
      expect(exemploDe(f, "video_inteiro"), f.nome).toBeNull();
      expect(exemploDe(f, "refazer"), f.nome).toBeNull();
    }
  });
});
