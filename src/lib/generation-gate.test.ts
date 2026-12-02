import { describe, expect, it } from "vitest";

import {
  DIRECTOR_UNITS,
  ENGINE_REASON,
  NO_PRICE,
  allBlockedReason,
  basisLabel,
  creditProblem,
  billableSeconds,
  directorDurationPlan,
  estimateFromCatalog,
  fitDirectorDuration,
  motorDoDiretor,
  noPriceShort,
  optionUsd,
  rankOptions,
  recommendEngine,
  resolveRanked,
  sceneSeconds,
  selectionFallbackReason,
  sourceProblem,
  unitBillableSeconds,
  type GateOption,
  type GateSignals,
} from "./generation-gate";
import { bestFor, modelNote } from "./model-notes";
import { HUB_ROUTES } from "./video-hub";

// Catálogo de hoje (supabase/seed-instancia.sql) — ids, preços e `limits` reais.
const lite: GateOption = {
  engine: "replicate",
  id: "bytedance/seedance-1-lite",
  label: "Seedance 1 Lite",
  detail: "US$ 0,036/s · 4–12 s",
  usdPerSecond: 0.036,
  maxSeconds: 12,
  durationMode: "continuous",
  capability: "scene_i2v",
  isDefault: false,
};
const seedance2: GateOption = {
  engine: "replicate",
  id: "bytedance/seedance-2.0",
  label: "Seedance 2.0",
  detail: "US$ 0,140/s · 4–15 s",
  usdPerSecond: 0.14,
  maxSeconds: 15,
  durationMode: "continuous",
  capability: "scene_i2v",
  isDefault: true,
};
const kling: GateOption = {
  engine: "replicate",
  id: "kwaivgi/kling-v2.5-turbo-pro",
  label: "Kling v2.5 Turbo Pro",
  detail: "US$ 0,070/s · 5 ou 10 s",
  usdPerSecond: 0.07,
  maxSeconds: 10,
  durationMode: "discrete",
  durations: [5, 10],
  capability: "scene_i2v",
  isDefault: false,
};
const hailuo: GateOption = {
  engine: "replicate",
  id: "minimax/hailuo-2.3",
  label: "Hailuo 2.3",
  detail: "US$ 0,060/s · 6 ou 10 s",
  usdPerSecond: 0.06,
  maxSeconds: 10,
  durationMode: "discrete",
  durations: [6, 10],
  capability: "scene_i2v",
  isDefault: false,
};
// sem `limits` no catálogo: modo de duração desconhecido — sem nota de bloco, sem bônus de contínuo
const unknownMode: GateOption = {
  engine: "replicate",
  id: "acme/mystery",
  label: "Mystery",
  detail: "US$ 0,090/s",
  usdPerSecond: 0.09,
  maxSeconds: null,
  isDefault: false,
};
const hfStudio: GateOption = {
  engine: "higgsfield",
  id: "cinematic_studio_3_0",
  label: "Cinema Studio 3.0",
  detail: "até 15 s por cena",
  usdPerSecond: null,
  maxSeconds: 15,
  isDefault: true,
};
const hfVideo2: GateOption = {
  engine: "higgsfield",
  id: "cinematic_studio_video_v2",
  label: "Cinema Studio Video 2",
  detail: "até 12 s por cena",
  usdPerSecond: null,
  maxSeconds: 12,
  isDefault: false,
};
const premium: GateOption = {
  engine: "replicate",
  id: "acme/premium-v1",
  label: "Premium V1",
  detail: "US$ 0,300/s · 4–20 s",
  usdPerSecond: 0.3,
  maxSeconds: 20,
  durationMode: "continuous",
  isDefault: false,
};
// voz (cobra por letra) + ElevenLabs sem preço no catálogo
const minimax: GateOption = {
  engine: "replicate",
  id: "minimax/speech-02-hd",
  label: "Speech 02 HD",
  detail: "US$ 0,10/1k letras",
  usdPerSecond: null,
  usdPer1kChars: 0.1,
  maxSeconds: null,
  capability: "tts",
  isDefault: true,
};
const eleven: GateOption = {
  engine: "elevenlabs",
  id: "elevenlabs",
  label: "Voz da marca",
  detail: "",
  usdPerSecond: null,
  maxSeconds: null,
  isDefault: false,
};
// quadro (cobra por imagem)
const banana: GateOption = {
  engine: "replicate",
  id: "google/nano-banana-2",
  label: "Nano Banana 2",
  detail: "US$ 0,08/imagem",
  usdPerSecond: null,
  usdPerImage: 0.08,
  maxSeconds: null,
  capability: "keyframe",
  isDefault: true,
};

const seven = [lite, seedance2, kling, hailuo, unknownMode, hfStudio, hfVideo2];

const base: GateSignals = {
  hasPresenter: false,
  durationSeconds: 24,
  scenes: 5,
  isDraft: false,
  connected: { higgsfield: "on", replicate: "on" },
};

const order = (rows: ReturnType<typeof rankOptions>) => rows.map((r) => r.option.id);
const badges = (rows: ReturnType<typeof rankOptions>) =>
  Object.fromEntries(rows.filter((r) => r.badge).map((r) => [r.option.id, r.badge]));

describe("recommendEngine (motor)", () => {
  it("sem apresentador → Replicate; com apresentador e Higgsfield não desconectado → Higgsfield", () => {
    expect(recommendEngine(seven, base)).toEqual({
      engine: "replicate",
      reason: ENGINE_REASON.replicate,
    });
    expect(recommendEngine(seven, { ...base, hasPresenter: true })?.engine).toBe("higgsfield");
    expect(
      recommendEngine(seven, {
        ...base,
        hasPresenter: true,
        connected: { higgsfield: "off", replicate: "on" },
      })?.engine,
    ).toBe("replicate");
  });

  it("desconectado nunca; sem verificação não bloqueia; nada conectado → null", () => {
    expect(
      recommendEngine(seven, { ...base, connected: { higgsfield: "on", replicate: "off" } })
        ?.engine,
    ).toBe("higgsfield");
    expect(
      recommendEngine(seven, {
        ...base,
        connected: { higgsfield: "loading", replicate: "unknown" },
      })?.engine,
    ).toBe("replicate");
    expect(
      recommendEngine(seven, { ...base, connected: { higgsfield: "off", replicate: "off" } }),
    ).toBeNull();
  });
});

describe("rankOptions (a lista única)", () => {
  it("Recomendada no topo, com preço por preço crescente, sem preço depois", () => {
    const rows = rankOptions(seven, base);
    expect(order(rows)).toEqual([
      seedance2.id, // Recomendada
      lite.id, // 0,036
      hailuo.id, // 0,06
      kling.id, // 0,07
      unknownMode.id, // 0,09
      hfStudio.id, // sem preço
      hfVideo2.id,
    ]);
    // melhor qualidade = Seedance 2.0 = Recomendada → sem segundo selo; blocos e modo
    // desconhecido nunca levam selo
    expect(badges(rows)).toEqual({ [seedance2.id]: "recommended", [lite.id]: "cheapest" });
  });

  it("rascunho (só quadros): a Recomendada vira a contínua mais barata; sem selo de 'Melhor qualidade'", () => {
    const rows = rankOptions([lite, seedance2, premium], { ...base, isDraft: true });
    expect(badges(rows)).toEqual({ [lite.id]: "recommended" });
    expect(order(rows)[0]).toBe(lite.id);
  });

  it("três contínuas com preço: Mais barato · Recomendado (padrão); o mais caro não vira 'Melhor qualidade'", () => {
    const rows = rankOptions([lite, seedance2, premium], base);
    expect(badges(rows)).toEqual({
      [lite.id]: "cheapest",
      [seedance2.id]: "recommended",
    });
  });

  it("modelo escolhido no hub (preferredId) é o Recomendado", () => {
    const rows = rankOptions([lite, seedance2, premium], base, { preferredId: premium.id });
    expect(rows.find((r) => r.badge === "recommended")?.option.id).toBe(premium.id);
  });

  it("cada linha tem sublinha, teto e status", () => {
    const rows = rankOptions(seven, base);
    const rec = rows[0];
    expect(rec.note).toBe("Sem segundos mudos no fim. Até 15 s por cena.");
    expect(rec.estimate).toEqual({
      kind: "catalog",
      maxUsd: 0.14 * 24,
      dependsOn: "depende de 24 s de cena · 5 cenas",
    });
    expect(rec.status).toBe("on");
    const hf = rows.find((r) => r.option.id === hfStudio.id)!;
    expect(hf.estimate).toEqual({
      kind: "none",
      reason: "cobrado do saldo da API na sua conta Higgsfield",
    });
    expect(noPriceShort("higgsfield")).toBe("sem estimativa · saldo da API do Higgsfield");
    expect(noPriceShort("replicate")).toBe("sem preço no catálogo");
  });

  it("blocos: cada cena paga o bloco seguinte (5 cenas de 5 s no Kling = 5 × 5 s; 6 s → 10 s)", () => {
    const rows = rankOptions(seven, base);
    const k = rows.find((r) => r.option.id === kling.id)!;
    // 24 s / 5 = 5 s por cena → bloco 5 → 5 × 5 × 0,07
    expect(k.estimate).toEqual({
      kind: "catalog",
      maxUsd: 0.07 * 5 * 5,
      dependsOn: "depende de 24 s de cena · 5 cenas",
    });
    expect(k.note).toBe("Cobra em blocos de 5 ou 10 s: uma fala de 6 s paga 10.");
    // 30 s / 5 = 6 s por cena → bloco 10
    expect(billableSeconds(kling, 6)).toBe(10);
    expect(optionUsd(kling, { ...base, durationSeconds: 30 })).toBeCloseTo(0.07 * 10 * 5, 10);
    // Hailuo 6/10: 5 s por cena → 6; 7 → 10; 12 → 10 (maior bloco)
    expect(billableSeconds(hailuo, 5)).toBe(6);
    expect(billableSeconds(hailuo, 7)).toBe(10);
    expect(billableSeconds(hailuo, 12)).toBe(10);
    // contínuo não arredonda
    expect(billableSeconds(lite, 6)).toBe(6);
  });

  it("sem base (0 s / 0 letras / 0 imagens) a linha fica sem valor", () => {
    const rows = rankOptions(seven, { ...base, durationSeconds: 0 });
    expect(rows.find((r) => r.option.id === seedance2.id)?.estimate).toBeNull();
    // sem preço continua avisando quem cobra
    expect(rows.find((r) => r.option.id === hfStudio.id)?.estimate?.kind).toBe("none");
    expect(rankOptions([minimax], { ...base, chars: 0 })[0].estimate).toBeNull();
    expect(rankOptions([banana], { ...base, scenes: undefined, images: 0 })[0].estimate).toBeNull();
  });

  it("quadros cobram por imagem (uma por cena)", () => {
    const rows = rankOptions([banana], base);
    expect(rows[0].estimate).toEqual({
      kind: "catalog",
      maxUsd: 0.08 * 5,
      dependsOn: "depende de 5 imagens",
    });
    expect(rows[0].badge).toBe("recommended");
  });

  it("apresentador fixo: Higgsfield recomendado no topo, mesmo sem preço; o mais barato ganha selo", () => {
    const rows = rankOptions(seven, { ...base, hasPresenter: true });
    expect(rows[0].option.id).toBe(hfStudio.id);
    expect(badges(rows)).toEqual({
      [hfStudio.id]: "recommended",
      [lite.id]: "cheapest",
    });
  });

  it("desconectado vai para o fim, sem selo", () => {
    const rows = rankOptions(seven, { ...base, connected: { higgsfield: "off", replicate: "on" } });
    expect(order(rows).slice(-2)).toEqual([hfStudio.id, hfVideo2.id]);
    expect(rows.at(-1)?.status).toBe("off");
    expect(rows.find((r) => r.option.engine === "higgsfield")?.badge).toBeNull();
  });

  it("duração: quem não aguenta a cena fica desabilitado, depois das válidas do grupo", () => {
    // 70 s / 5 = 14 s por cena: Lite (12), Kling (10), Hailuo (10), Cinema 2 (12) caem
    const rows = rankOptions(seven, { ...base, durationSeconds: 70 });
    const blocked = rows.filter((r) => r.blocked).map((r) => r.option.id);
    expect(blocked).toEqual(expect.arrayContaining([lite.id, kling.id, hailuo.id, hfVideo2.id]));
    expect(rows.find((r) => r.option.id === lite.id)?.blocked).toBe(
      "faz até 12 s; a cena pede 14 s",
    );
    const priced = rows.filter((r) => r.option.usdPerSecond != null).map((r) => r.option.id);
    expect(priced.slice(0, 2)).toEqual([seedance2.id, unknownMode.id]);
  });

  it("1 opção: só ela, Recomendada", () => {
    const rows = rankOptions([lite], base);
    expect(rows).toHaveLength(1);
    expect(rows[0].badge).toBe("recommended");
  });

  it("regra da tarefa: voz da marca (ElevenLabs) recomendada quando conectada; MiniMax é o Mais barato", () => {
    const signals: GateSignals = {
      ...base,
      chars: 320,
      connected: { replicate: "on", elevenlabs: "on" },
    };
    const rows = rankOptions([minimax, eleven], signals, { preferredId: "elevenlabs" });
    expect(order(rows)).toEqual([eleven.id, minimax.id]);
    expect(badges(rows)).toEqual({ [eleven.id]: "recommended", [minimax.id]: "cheapest" });
    expect(rows[0].estimate).toEqual({ kind: "none", reason: "cobrado na sua conta ElevenLabs" });
    expect(rows[1].estimate).toEqual({
      kind: "catalog",
      maxUsd: 0.1 * 0.32,
      dependsOn: "depende de 320 letras",
    });
    expect(noPriceShort("elevenlabs")).toBe("sem estimativa · conta ElevenLabs");
  });

  it("regra da tarefa: ElevenLabs desconectada → MiniMax recomendada e ElevenLabs no fim", () => {
    const rows = rankOptions(
      [minimax, eleven],
      { ...base, chars: 320, connected: { replicate: "on", elevenlabs: "off" } },
      { preferredId: "elevenlabs" },
    );
    expect(order(rows)).toEqual([minimax.id, eleven.id]);
    expect(badges(rows)).toEqual({ [minimax.id]: "recommended" });
  });
});

describe("resolveRanked / selectionFallbackReason", () => {
  it("sem escolha, A é a Recomendada; com Comparar duas, B é a próxima válida", () => {
    const rows = rankOptions(seven, base);
    expect(resolveRanked(rows, { a: null, b: null }, false).a?.option.id).toBe(seedance2.id);
    const both = resolveRanked(rows, { a: null, b: null }, true);
    expect(both.a?.option.id).toBe(seedance2.id);
    expect(both.b?.option.id).toBe(lite.id);
  });

  it("escolhas explícitas valem; B nunca repete A", () => {
    const rows = rankOptions(seven, base);
    const r = resolveRanked(rows, { a: kling.id, b: kling.id }, true);
    expect(r.a?.option.id).toBe(kling.id);
    expect(r.b?.option.id).toBe(seedance2.id);
  });

  it("escolha explícita que deixou de aguentar a duração cai na Recomendada e explica", () => {
    const signals = { ...base, durationSeconds: 70 };
    const rows = rankOptions(seven, signals);
    const selection = { a: lite.id, b: null };
    expect(resolveRanked(rows, selection, false).a?.option.id).toBe(seedance2.id);
    expect(selectionFallbackReason(rows, selection, sceneSeconds(signals))).toBe(
      "Seedance 1 Lite faz até 12 s; a cena pede 14 s. Por isso vai Seedance 2.0.",
    );
    expect(selectionFallbackReason(rows, { a: seedance2.id, b: null }, 14)).toBeNull();
  });

  it("todas bloqueadas por duração: A nulo e motivo com o que fazer", () => {
    // 90 s em 3 cenas = 30 s por cena: nenhum modelo aguenta
    const signals = { ...base, durationSeconds: 90, scenes: 3 };
    const rows = rankOptions([lite, seedance2, kling, hfStudio], signals);
    expect(rows.every((r) => r.blocked)).toBe(true);
    expect(resolveRanked(rows, { a: lite.id, b: null }, true)).toEqual({ a: null, b: null });
    expect(allBlockedReason(rows, sceneSeconds(signals))).toBe(
      "Nenhum modelo faz cenas de 30 s. Reduza a duração ou aumente o nº de cenas.",
    );
    expect(allBlockedReason(rankOptions(seven, base), 5)).toBeNull();
    expect(allBlockedReason([], 5)).toBeNull();
  });

  it("NO_PRICE: uma tabela, frase longa para a base e curta para a lista", () => {
    expect(NO_PRICE.higgsfield.long).toBe("cobrado do saldo da API na sua conta Higgsfield");
    expect(noPriceShort("heygen")).toBe(NO_PRICE.heygen.short);
  });

  it("desconectado pode ser escolhido (o CTA vira Conectar)", () => {
    const rows = rankOptions(seven, { ...base, connected: { higgsfield: "off", replicate: "on" } });
    expect(resolveRanked(rows, { a: hfStudio.id, b: null }, false).a?.status).toBe("off");
  });
});

describe("sceneSeconds / basisLabel", () => {
  it("arredonda para cima e nunca fica abaixo de 1", () => {
    expect(sceneSeconds({ durationSeconds: 24, scenes: 5 })).toBe(5);
    expect(sceneSeconds({ durationSeconds: 70, scenes: 5 })).toBe(14);
    expect(sceneSeconds({ durationSeconds: 0, scenes: 3 })).toBe(1);
  });

  it("base por segundos, letras ou imagens", () => {
    expect(basisLabel(base)).toBe("depende de 24 s de cena · 5 cenas");
    expect(basisLabel({ ...base, chars: 120 }, minimax)).toBe("depende de 120 letras");
    expect(basisLabel({ ...base, images: 1 }, banana)).toBe("depende de 1 imagem");
  });
});

describe("estimateFromCatalog", () => {
  it("teto = preço por segundo × segundos de cena", () => {
    expect(estimateFromCatalog(lite, null, base)).toEqual({
      kind: "catalog",
      maxUsd: 0.036 * 24,
      dependsOn: "depende de 24 s de cena · 5 cenas",
    });
  });

  it("Comparar duas: A + B = Total, B = primeiro trecho, teto = min(máximo do B, total) no bloco", () => {
    const estimate = estimateFromCatalog(seedance2, kling, { ...base, durationSeconds: 60 });
    if (!estimate || estimate.kind !== "catalog") throw new Error("esperava catálogo");
    // B: Kling faz até 10 s → bloco 10
    expect(estimate.parts).toEqual({ a: 0.14 * 60, b: 0.07 * 10 });
    expect(estimate.dependsOn).toBe(
      "depende de 60 s de cena · 5 cenas · gera o primeiro trecho nos dois modelos",
    );
  });

  it("sem preço: avisa em quem cobra, nunca inventa número; sem base: null", () => {
    expect(estimateFromCatalog(hfStudio, null, base)).toEqual({
      kind: "none",
      reason: "cobrado do saldo da API na sua conta Higgsfield",
    });
    expect(estimateFromCatalog(lite, hfStudio, base)?.kind).toBe("none");
    expect(estimateFromCatalog(null, null, base)?.kind).toBe("none");
    expect(estimateFromCatalog(lite, null, { ...base, durationSeconds: 0 })).toBeNull();
  });

  it("voz: por 1k letras", () => {
    expect(estimateFromCatalog(minimax, null, { ...base, chars: 500 })).toEqual({
      kind: "catalog",
      maxUsd: 0.05,
      dependsOn: "depende de 500 letras",
    });
  });
});

describe("modelNote", () => {
  it("frase do modelo + limite; genérico por capacidade quando não há frase", () => {
    expect(modelNote(lite, "scene_i2v")).toBe("Movimento mais simples. Até 12 s por cena.");
    expect(modelNote({ id: "x/novo", maxSeconds: null }, "scene_v2v")).toBe(
      "Refaz o vídeo mantendo o movimento.",
    );
    expect(modelNote({ id: "x/novo", maxSeconds: 8, durationMode: "discrete" }, "scene_i2v")).toBe(
      "Gera a cena em vídeo a partir do quadro.",
    );
  });
});

describe("cobrança por unidade (Diretor)", () => {
  const units = { ...base, units: DIRECTOR_UNITS };

  it("cada cena paga fala + 1 s, com piso de 4 s", () => {
    // 24 s / 5 cenas = 4,8 s → ceil(5,8) = 6 s por clipe
    expect(unitBillableSeconds(seedance2, units)).toBe(6);
    expect(optionUsd(seedance2, units)).toBeCloseTo(0.14 * 6 * 5);
    // 8 s / 5 cenas = 1,6 s → 3 s, sobe para o piso de 4 s
    expect(unitBillableSeconds(lite, { ...units, durationSeconds: 8 })).toBe(4);
  });

  it("blocos: o total já é bloco × cenas, sem somar o respiro de novo", () => {
    // 25 s em 5 cenas de 5 s: cada clipe é o bloco de 5 s (antes subia para 10 s)
    expect(unitBillableSeconds(kling, { ...units, durationSeconds: 25 })).toBe(5);
    expect(unitBillableSeconds(kling, { ...units, durationSeconds: 50 })).toBe(10);
    expect(unitBillableSeconds(kling, units)).toBe(5);
  });

  it("a base diz o que é cobrado", () => {
    expect(basisLabel(units, seedance2)).toBe("depende de 24 s de cena · 5 cenas · cobra 5 × 6 s");
  });

  it("sem `units` o cálculo antigo continua (Reel, Remake)", () => {
    expect(optionUsd(seedance2, base)).toBeCloseTo(0.14 * 24);
  });
});

describe("duração do Diretor pelo modelo", () => {
  it("blocos: o total é o tempo real do vídeo (bloco × cenas), o que a trava do servidor aceita", () => {
    const plan = directorDurationPlan(kling, 5);
    expect(plan).toEqual({
      kind: "blocks",
      blocks: [
        { seconds: 5, total: 25 },
        { seconds: 10, total: 50 },
      ],
    });
    expect(fitDirectorDuration(plan, 24)).toBe(25);
    expect(fitDirectorDuration(plan, 40)).toBe(50);
  });

  it("faixa: de 4 s por cena (o clipe mínimo) até o máximo do modelo, dentro de 8–90 s", () => {
    const plan = directorDurationPlan(lite, 3);
    expect(plan).toEqual({ kind: "range", min: 12, max: 36, perSceneMax: 12 });
    expect(fitDirectorDuration(plan, 60)).toBe(36);
    expect(fitDirectorDuration(plan, 2)).toBe(12);
    expect(fitDirectorDuration(plan, Number.NaN)).toBe(24);
    expect(directorDurationPlan(null, 5)).toEqual({
      kind: "range",
      min: 20,
      max: 90,
      perSceneMax: null,
    });
    // 1 cena: o piso geral de 8 s vale
    expect(directorDurationPlan(null, 1)).toMatchObject({ min: 8 });
  });
});

describe("motor do vídeo do Diretor", () => {
  it("grava o motor e o modelo da linha em uso no recibo", () => {
    expect(motorDoDiretor(lite)).toEqual({
      engine: "replicate",
      model_id: "bytedance/seedance-1-lite",
    });
    expect(motorDoDiretor({ id: "cinema_studio_4_0", engine: "higgsfield" })).toEqual({
      engine: "higgsfield",
      model_id: "cinema_studio_4_0",
    });
  });

  it("sem modelo em uso (lista vazia ou carregando) não grava motor nenhum", () => {
    expect(motorDoDiretor(null)).toBeNull();
    expect(motorDoDiretor(undefined)).toBeNull();
  });
});

describe("Melhor para e motivo da Recomendada", () => {
  it("cada modelo do hub tem a frase de benefício, na tarefa certa", () => {
    for (const route of Object.values(HUB_ROUTES).flat()) {
      for (const choice of [route.models.default, ...(route.models.top ?? [])]) {
        expect(bestFor(choice.id, choice.catalog), `${route.want} · ${choice.id}`).toMatch(
          /^Melhor para /,
        );
      }
    }
    expect(bestFor("kwaivgi/kling-v4.0", "scene_v2v")).not.toBe(bestFor("kwaivgi/kling-v4.0"));
    expect(bestFor("x/novo")).toBeNull();
  });

  it("a Recomendada pelo motor diz por quê; as outras não", () => {
    const rows = rankOptions(seven, base);
    const rec = rows.find((r) => r.badge === "recommended");
    expect(rec?.reason).toBe(ENGINE_REASON.replicate);
    expect(rows.filter((r) => r.badge !== "recommended").every((r) => r.reason === null)).toBe(
      true,
    );
    const withPresenter = rankOptions(seven, { ...base, hasPresenter: true });
    expect(withPresenter.find((r) => r.badge === "recommended")?.reason).toBe(
      ENGINE_REASON.higgsfield,
    );
  });

  it("regra da tarefa (preferredId) não inventa motivo de motor", () => {
    const pick = seven.find((o) => o.engine === "replicate")!;
    const rows = rankOptions(seven, base, { preferredId: pick.id });
    expect(rows.find((r) => r.badge === "recommended")?.reason).toBeNull();
  });
});

describe("sourceProblem (vídeo → vídeo)", () => {
  const kling = { id: "kwaivgi/kling-v4.0", capability: "scene_v2v", minSeconds: 3 };
  it("barra vídeo curto ou pequeno demais para o modelo de edição", () => {
    expect(sourceProblem(kling, { seconds: 2.4, minSide: 1080 })).toMatch(
      /pelo menos 3 s; o seu tem 2,4 s/,
    );
    expect(sourceProblem(kling, { seconds: 10, minSide: 480 })).toMatch(/700 px/);
    expect(sourceProblem(kling, { seconds: 10, minSide: 1080 })).toBeNull();
  });
  it("não vale para cenas nem sem o vídeo lido", () => {
    expect(
      sourceProblem({ ...kling, capability: "scene_i2v" }, { seconds: 1, minSide: 100 }),
    ).toBeNull();
    expect(sourceProblem(kling, undefined)).toBeNull();
    expect(sourceProblem(kling, { seconds: null, minSide: null })).toBeNull();
  });
});

describe("saldo da conta antes do Gerar", () => {
  const heygenAvatar: GateOption = {
    engine: "heygen",
    id: "heygen/avatar-iv",
    label: "Avatar IV",
    detail: "",
    usdPerSecond: 0.05,
    maxSeconds: null,
    isDefault: true,
  };
  const avatar30: GateSignals = {
    ...base,
    durationSeconds: 30,
    scenes: 1,
    connected: { heygen: "on" },
  };

  it("sem leitura de saldo, nada muda", () => {
    expect(creditProblem(hfStudio, base)).toBeNull();
    expect(creditProblem(heygenAvatar, avatar30)).toBeNull();
  });

  it("Higgsfield com 0,5 crédito: a linha fica bloqueada e a recomendação vai para o Replicate", () => {
    const signals: GateSignals = {
      ...base,
      credits: { higgsfield: { remaining: 0.5, unit: "credits" } },
    };
    expect(creditProblem(hfStudio, signals)).toBe(
      "sem crédito: a conta Higgsfield tem 0,5 crédito, menos do que uma cena custa; recarregue em higgsfield.ai",
    );
    const rows = rankOptions([hfStudio, lite], signals);
    expect(rows.find((r) => r.option.id === hfStudio.id)?.blocked).toContain("sem crédito");
    expect(rows.find((r) => r.badge === "recommended")?.option.id).toBe(lite.id);
  });

  it("HeyGen com US$ 0,20 para um vídeo de até US$ 1,50: bloqueia com os dois valores", () => {
    const signals: GateSignals = {
      ...avatar30,
      credits: { heygen: { remaining: 0.2, unit: "usd" } },
    };
    expect(creditProblem(heygenAvatar, signals)).toBe(
      "sem crédito: a conta HeyGen tem US$ 0,20 e este vídeo custa até US$ 1,50; recarregue em app.heygen.com",
    );
  });

  it("saldo que cobre o vídeo libera a linha", () => {
    const signals: GateSignals = {
      ...avatar30,
      credits: { heygen: { remaining: 5, unit: "usd" } },
    };
    expect(creditProblem(heygenAvatar, signals)).toBeNull();
    const hf: GateSignals = {
      ...base,
      credits: { higgsfield: { remaining: 400, unit: "credits" } },
    };
    expect(creditProblem(hfStudio, hf)).toBeNull();
  });

  it("modelo sem preço: bloqueia só abaixo do mínimo de um vídeo curto", () => {
    const semPreco = { ...heygenAvatar, usdPerSecond: null };
    const pouco: GateSignals = {
      ...avatar30,
      credits: { heygen: { remaining: 0.2, unit: "usd" } },
    };
    expect(creditProblem(semPreco, pouco)).toContain("menos do que um vídeo curto custa");
    const bastante: GateSignals = {
      ...avatar30,
      credits: { heygen: { remaining: 3, unit: "usd" } },
    };
    expect(creditProblem(semPreco, bastante)).toBeNull();
  });

  it("ElevenLabs: letras que faltam para o texto", () => {
    const signals: GateSignals = {
      ...base,
      chars: 1200,
      credits: { elevenlabs: { remaining: 300, unit: "chars" } },
    };
    expect(creditProblem(eleven, signals)).toBe(
      "sem crédito: a conta ElevenLabs tem 300 letras e o texto tem 1.200; aumente o plano em elevenlabs.io",
    );
  });

  it("tudo bloqueado por saldo: o motivo é o do saldo, não o da duração", () => {
    const signals: GateSignals = {
      ...base,
      credits: { higgsfield: { remaining: 0, unit: "credits" } },
    };
    const rows = rankOptions([hfStudio, hfVideo2], signals);
    expect(allBlockedReason(rows, sceneSeconds(signals))).toBe(
      "Sem crédito: a conta Higgsfield está sem saldo; recarregue em higgsfield.ai.",
    );
  });
});
