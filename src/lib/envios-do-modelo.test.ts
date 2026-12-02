import { describe, expect, it } from "vitest";

import type { VideoModelOption } from "@/hooks/use-video-models";
import {
  cenasAlteradas,
  comCenasAlteradas,
  custoDasCenas,
  lerEnvios,
  modeloDoEnvio,
  rotuloDasCenas,
  type EnvioGravado,
} from "@/lib/envios-do-modelo";
import { FICHA_CINEMA_STUDIO_4, FICHA_KLING_4 } from "@/lib/fichas-de-video";
import { optionUsd, type GateOption } from "@/lib/generation-gate";

function gravado(shot: number, extra: Partial<EnvioGravado> = {}): EnvioGravado {
  return {
    shot,
    membros: [shot],
    modelo: "kwaivgi/kling-v4.0",
    dur_s: 5,
    prompt: `Use @image_1 as the first frame.\nScene ${shot}.\nNo subtitles.`,
    parametros: {},
    avisos: [],
    ...extra,
  };
}

describe("o que vai para o modelo (artifacts.envios)", () => {
  it("lê as entradas em ordem de cena, com o texto intacto", () => {
    const lista = lerEnvios({
      envios: [gravado(3), gravado(1, { membros: [1, 2], dur_s: 10, avisos: ["Aviso."] })],
    });
    expect(lista.map((e) => e.shot)).toEqual([1, 3]);
    expect(lista[0]).toEqual({
      shot: 1,
      membros: [1, 2],
      modelo: "kwaivgi/kling-v4.0",
      segundos: 10,
      prompt: "Use @image_1 as the first frame.\nScene 1.\nNo subtitles.",
      avisos: ["Aviso."],
    });
  });

  it("sem envios, ou com envios fora do formato, a lista é vazia", () => {
    for (const artifacts of [
      undefined,
      null,
      "x",
      3,
      {},
      { envios: null },
      { envios: "texto" },
      { envios: {} },
      { envios: [] },
      { envios: [null, 3, "x", [], {}] },
    ]) {
      expect(lerEnvios(artifacts)).toEqual([]);
    }
  });

  it("descarta só a entrada malformada", () => {
    const ruins = [
      { ...gravado(1), shot: "1" },
      { ...gravado(2), shot: 2.5 },
      { ...gravado(3), modelo: "" },
      { ...gravado(4), prompt: "   " },
      { ...gravado(5), prompt: 7 },
      { ...gravado(6), dur_s: 0 },
      { ...gravado(7), dur_s: "5" },
    ];
    expect(lerEnvios({ envios: [...ruins, gravado(8)] }).map((e) => e.shot)).toEqual([8]);
  });

  it("tolera membros e avisos estranhos sem perder a cena", () => {
    const [e] = lerEnvios({
      envios: [{ ...gravado(2), membros: "x", avisos: ["ok", 3, "", null] }],
    });
    expect(e.membros).toEqual([2]);
    expect(e.avisos).toEqual(["ok"]);
    const [f] = lerEnvios({ envios: [{ ...gravado(2), membros: [3, 2, 3] }] });
    expect(f.membros).toEqual([2, 3]);
  });

  it("uma entrada por cena: a última vale", () => {
    const lista = lerEnvios({
      envios: [gravado(1, { prompt: "antigo" }), gravado(1, { prompt: "novo" })],
    });
    expect(lista.map((e) => e.prompt)).toEqual(["novo"]);
  });

  it("rótulo das cenas", () => {
    expect(rotuloDasCenas([1])).toBe("Cena 1");
    expect(rotuloDasCenas([2, 3])).toBe("Cenas 2 e 3");
    expect(rotuloDasCenas([2, 3, 4])).toBe("Cenas 2, 3 e 4");
  });

  it("nome e logo do modelo pela ficha; sem ficha, só o logo pelo id", () => {
    expect(modeloDoEnvio("kwaivgi/kling-v4.0")).toEqual({
      nome: FICHA_KLING_4.nome,
      provedor: "replicate",
    });
    expect(modeloDoEnvio("cinema_studio_4_0")).toEqual({
      nome: FICHA_CINEMA_STUDIO_4.nome,
      provedor: "higgsfield",
    });
    expect(modeloDoEnvio("fornecedor/sem-ficha")).toEqual({ nome: null, provedor: "replicate" });
  });
});

describe("cena alterada depois da primeira geração", () => {
  const clipe = { path: "v.mp4", dur_s: 5 };

  it("a pilha de versões com clipe marca a âncora", () => {
    const artifacts = { video_versions: { "1": [clipe], "3": [], "4": [clipe, clipe] } };
    expect([...cenasAlteradas(artifacts)].sort()).toEqual([1, 4]);
    const envios = comCenasAlteradas(
      lerEnvios({ envios: [gravado(1), gravado(3), gravado(4)] }),
      artifacts,
    );
    expect(envios.map((e) => [e.shot, e.alterada === true])).toEqual([
      [1, true],
      [3, false],
      [4, true],
    ]);
    // a cena sem alteração não ganha a chave
    expect(envios[1]).not.toHaveProperty("alterada");
  });

  it("desfeita até o original (pilha vazia) não é alterada; sem versões, nada", () => {
    for (const artifacts of [
      undefined,
      null,
      {},
      { video_versions: null },
      { video_versions: [] },
      { video_versions: "x" },
      { video_versions: { "1": [] } },
      { video_versions: { "1": "x", dois: [clipe] } },
    ]) {
      expect(cenasAlteradas(artifacts).size).toBe(0);
    }
  });
});

describe("custo das cenas na aprovação dos quadros", () => {
  function opcao(extra: Partial<VideoModelOption> = {}): GateOption {
    return {
      id: "kwaivgi/kling-v4.0",
      label: "Kling 4.0",
      detail: "",
      usdPerSecond: 0.157,
      maxSeconds: 30,
      minSeconds: 3,
      durationMode: "continuous",
      isDefault: false,
      ...extra,
      engine: "replicate",
    };
  }

  it("soma cada cena pelo optionUsd do portão (o mesmo cálculo de Vídeos › Novo)", () => {
    const envios = lerEnvios({
      envios: [gravado(1, { dur_s: 5 }), gravado(2, { membros: [2, 3], dur_s: 10 })],
    });
    const usd = custoDasCenas(envios, opcao());
    expect(usd).toBeCloseTo(0.157 * 15, 10);
    const porCena = [5, 10].map(
      (s) =>
        optionUsd(opcao(), {
          hasPresenter: false,
          durationSeconds: s,
          scenes: 1,
          isDraft: false,
          connected: {},
        }) ?? 0,
    );
    expect(usd).toBe(porCena[0] + porCena[1]);
  });

  it("modelo em blocos: a duração gravada já é o bloco cobrado", () => {
    const blocos = opcao({ durationMode: "discrete", durations: [5, 10], usdPerSecond: 0.1 });
    const envios = lerEnvios({ envios: [gravado(1, { dur_s: 5 }), gravado(2, { dur_s: 10 })] });
    expect(custoDasCenas(envios, blocos)).toBeCloseTo(1.5, 10);
  });

  it("sem envios, sem modelo ou sem preço por segundo: null (a tela diz Sem estimativa)", () => {
    const envios = lerEnvios({ envios: [gravado(1)] });
    expect(custoDasCenas([], opcao())).toBeNull();
    expect(custoDasCenas(envios, null)).toBeNull();
    expect(custoDasCenas(envios, undefined)).toBeNull();
    expect(custoDasCenas(envios, opcao({ usdPerSecond: null }))).toBeNull();
    expect(custoDasCenas(envios, opcao({ usdPerSecond: null, usdPerImage: 0.04 }))).toBeNull();
  });
});
