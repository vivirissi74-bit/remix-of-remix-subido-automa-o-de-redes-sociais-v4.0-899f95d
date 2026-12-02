import { describe, expect, it } from "vitest";

import { HIGGSFIELD_VIDEO_MODELS } from "@/hooks/use-video-models";
import {
  DICA_REFAZER,
  dicaDoModelo,
  fraseDeDuracao,
  type ContextoDaDica,
} from "@/lib/dica-do-modelo";
import {
  FICHA_CINEMA_STUDIO_4,
  FICHA_GENERICA,
  FICHA_KLING_4,
  FICHAS,
  GENERICA_CENA_COM_IMAGEM,
  GENERICA_CENA_SEM_IMAGEM,
  GENERICA_EDICAO,
  GENERICA_VIDEO_INTEIRO,
} from "@/lib/fichas-de-video";
import { HUB_ROUTES, routeModels } from "@/lib/video-hub";

const DE_GERAR = ["video_inteiro", "cena_sem_imagem", "cena_com_imagem"] as const;
const TODOS: ContextoDaDica[] = [...DE_GERAR, "edicao", "refazer"];

describe("dica do modelo sob o campo de vídeo", () => {
  it("cada id das fichas devolve nome, provedor, aviso e a dica do contexto", () => {
    for (const ficha of FICHAS) {
      for (const id of ficha.ids) {
        for (const contexto of DE_GERAR) {
          const dica = dicaDoModelo(id, { contexto });
          expect(dica, `${id} · ${contexto}`).not.toBeNull();
          expect(dica!.nome).toBe(ficha.nome);
          expect(dica!.provedor).toBe(ficha.provedor);
          expect(dica!.dica).toBe(ficha.dicas[contexto]);
          expect(dica!.aviso).toBe(ficha.aviso ?? null);
          expect(dica!.generica).toBe(false);
        }
      }
    }
  });

  it("vídeo inteiro nunca devolve a regra de cena a partir do quadro", () => {
    for (const ficha of [...FICHAS, FICHA_GENERICA]) {
      for (const id of ficha.ids.length ? ficha.ids : ["fornecedor/sem-ficha"]) {
        const dica = dicaDoModelo(id, { contexto: "video_inteiro" });
        expect(dica?.dica, id).not.toBe(ficha.dicas.cena_com_imagem);
        expect(dica?.dica.toLowerCase(), id).not.toMatch(/quadro|foto|imagem|uma frase/);
      }
    }
  });

  it("sem modelo, nada aparece", () => {
    for (const modelo of [null, undefined, "", "   "]) {
      for (const contexto of TODOS) {
        expect(dicaDoModelo(modelo, { contexto, rotulo: "Kling 4.0" })).toBeNull();
      }
    }
  });

  it("modelo sem ficha: a genérica do contexto, com o nome da tela quando ele vem", () => {
    const esperado: Record<(typeof DE_GERAR)[number] | "edicao", string> = {
      video_inteiro: GENERICA_VIDEO_INTEIRO,
      cena_sem_imagem: GENERICA_CENA_SEM_IMAGEM,
      cena_com_imagem: GENERICA_CENA_COM_IMAGEM,
      edicao: GENERICA_EDICAO,
    };
    for (const [contexto, texto] of Object.entries(esperado)) {
      expect(
        dicaDoModelo("fornecedor/sem-ficha", { contexto: contexto as ContextoDaDica }),
      ).toEqual({ nome: null, provedor: null, dica: texto, aviso: null, generica: true });
    }
    const com = dicaDoModelo("fornecedor/sem-ficha", {
      contexto: "video_inteiro",
      rotulo: " Modelo Novo ",
    });
    expect(com?.nome).toBe("Modelo Novo");
    expect(com?.provedor).toBe("replicate");
    // id do Higgsfield (sem barra) e sem ficha: o logo é o do Higgsfield
    expect(
      dicaDoModelo("cinematic_studio_3_0", { contexto: "video_inteiro", rotulo: "Studio 3.0" })
        ?.provedor,
    ).toBe("higgsfield");
  });

  it("Kling 4.0 traz o aviso nos contextos de gerar e no refazer, nunca na edição", () => {
    for (const contexto of [...DE_GERAR, "refazer"] as const) {
      expect(dicaDoModelo("kwaivgi/kling-v4.0", { contexto })?.aviso).toBe(FICHA_KLING_4.aviso);
    }
    const edicao = dicaDoModelo("kwaivgi/kling-v4.0", { contexto: "edicao" });
    expect(edicao?.dica).toBe(FICHA_KLING_4.dicas.edicao);
    expect(edicao?.aviso).toBeNull();
  });

  it("edição: só quem edita tem dica; o resto não aparece", () => {
    expect(dicaDoModelo("runwayml/aleph-2", { contexto: "edicao" })?.nome).toBe("Runway Aleph 2");
    expect(dicaDoModelo("wan-video/wan-2.7-videoedit", { contexto: "edicao" })?.dica).toContain(
      "Cenas de até 5 s editam melhor",
    );
    expect(dicaDoModelo("google/veo-3.1", { contexto: "edicao" })).toBeNull();
  });

  it("refazer: a frase fixa e o aviso do modelo", () => {
    const seedance = dicaDoModelo("bytedance/seedance-2.0", { contexto: "refazer" });
    expect(seedance?.dica).toBe(DICA_REFAZER);
    expect(seedance?.aviso).toBe("Recusa rosto de pessoa real e às vezes põe legenda sozinho.");
    expect(dicaDoModelo("fornecedor/sem-ficha", { contexto: "refazer" })?.dica).toBe(DICA_REFAZER);
  });

  it("modelo com ficha usa o nome da ficha, não o rótulo da tela", () => {
    expect(
      dicaDoModelo("google/veo-3.1-fast", { contexto: "video_inteiro", rotulo: "Veo 3.1 Fast" })
        ?.nome,
    ).toBe("Veo 3.1");
  });

  it("o Cinema Studio da tela é o mesmo id da ficha: sem mapeamento", () => {
    const daTela = [
      ...HIGGSFIELD_VIDEO_MODELS.map((m) => m.id),
      // só as rotas de cena: o "reframe" do Higgsfield não é modelo de cena
      ...[...HUB_ROUTES.idea, ...HUB_ROUTES.photo, ...HUB_ROUTES.video]
        .filter((route) => ["scenes", "presenter_in_scenes"].includes(route.experience))
        .flatMap((route) =>
          routeModels(route)
            .filter((m) => m.provider === "higgsfield")
            .map((m) => m.id),
        ),
    ];
    expect(daTela.length).toBeGreaterThan(0);
    for (const id of daTela) {
      const dica = dicaDoModelo(id, { contexto: "video_inteiro" });
      expect(dica?.nome, id).toBe(FICHA_CINEMA_STUDIO_4.nome);
      expect(dica?.provedor, id).toBe("higgsfield");
    }
  });

  it("nenhum texto de tela fala em custo zero", () => {
    for (const ficha of [...FICHAS, FICHA_GENERICA]) {
      const texto = [...Object.values(ficha.dicas), ficha.aviso ?? "", DICA_REFAZER]
        .join(" ")
        .toLowerCase();
      expect(texto, ficha.nome).not.toMatch(/sem custo|gr[aá]tis|gratuit/);
    }
  });
});

describe("frase de duração pelos limites do catálogo", () => {
  it("blocos fixos viram uma frase, em ordem e sem repetir", () => {
    expect(fraseDeDuracao({ durations: [5] })).toBe("Cenas de 5 s.");
    expect(fraseDeDuracao({ durations: [10, 5] })).toBe("Cenas de 5 ou 10 s.");
    expect(fraseDeDuracao({ durations: [8, 4, 6, 4] })).toBe("Cenas de 4, 6 ou 8 s.");
    expect(fraseDeDuracao({ durations: [2.5, 5] })).toBe("Cenas de 2,5 ou 5 s.");
  });

  it("sem blocos (vazio, faixa contínua, lixo): nada", () => {
    expect(fraseDeDuracao(undefined)).toBeNull();
    expect(fraseDeDuracao(null)).toBeNull();
    expect(fraseDeDuracao({})).toBeNull();
    expect(fraseDeDuracao({ durations: [] })).toBeNull();
    expect(fraseDeDuracao({ duration_min: 3, duration_max: 30 })).toBeNull();
    expect(fraseDeDuracao({ max_duration_s: 15 })).toBeNull();
    expect(
      fraseDeDuracao({ durations: [0, -5, Number.NaN] as number[], duration_max: 10 }),
    ).toBeNull();
  });

  it("entra no fim da dica só nos contextos de gerar e no refazer, nunca na edição", () => {
    const limites = { durations: [4, 6, 8] };
    for (const contexto of [...DE_GERAR, "refazer"] as const) {
      expect(dicaDoModelo("google/veo-3.1", { contexto, limites })?.duracao, contexto).toBe(
        "Cenas de 4, 6 ou 8 s.",
      );
      // modelo sem ficha também ganha a frase
      expect(dicaDoModelo("fornecedor/sem-ficha", { contexto, limites })?.duracao).toBe(
        "Cenas de 4, 6 ou 8 s.",
      );
    }
    const edicao = dicaDoModelo("runwayml/aleph-2", { contexto: "edicao", limites });
    expect(edicao).not.toBeNull();
    expect(edicao).not.toHaveProperty("duracao");
    // faixa contínua: a dica fica como está
    expect(
      dicaDoModelo("kwaivgi/kling-v4.0", {
        contexto: "video_inteiro",
        limites: { duration_min: 3, duration_max: 30 },
      }),
    ).not.toHaveProperty("duracao");
    // a dica da ficha não muda: a frase vem à parte
    expect(dicaDoModelo("google/veo-3.1", { contexto: "video_inteiro", limites })?.dica).toBe(
      dicaDoModelo("google/veo-3.1", { contexto: "video_inteiro" })?.dica,
    );
  });
});
