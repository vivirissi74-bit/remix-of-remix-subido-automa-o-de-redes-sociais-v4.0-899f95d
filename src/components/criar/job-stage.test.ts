import { describe, expect, it } from "vitest";

import type { GenerationJob } from "@/hooks/use-generation-jobs";

import {
  emAjuste,
  paraDeAcompanhar,
  pipelineFraction,
  stageLabel,
  stageDetail,
  stageTitle,
  stageViews,
} from "./job-stage";

const job = (status: GenerationJob["status"], attempt = 0, avaliou = false) =>
  ({ status, attempt, timings: avaliou ? { judging: { ms: 1 } } : {} }) as unknown as GenerationJob;

describe("barra da criação no ajuste pedido pela revisão", () => {
  it("não volta para trás depois da primeira avaliação", () => {
    const avaliando = pipelineFraction(job("judging", 0, true));
    const reescrevendo = pipelineFraction(job("generating", 1, true));
    expect(reescrevendo).toBeGreaterThanOrEqual(avaliando);
    expect(stageViews(job("generating", 1, true)).find((v) => v.state === "running")?.stage).toBe(
      "judge",
    );
  });

  it("a porcentagem nunca regride ao longo de um job com dois ajustes", () => {
    // ordem real da esteira: avalia, pede ajuste, reescreve e confere de novo
    const passos: GenerationJob[] = [
      job("created"),
      job("classifying"),
      job("retrieving"),
      job("generating"),
      job("linting"),
      job("grounding"),
      job("judging"),
      job("rewriting", 1, true),
      job("generating", 1, true),
      job("linting", 1, true),
      job("grounding", 1, true),
      job("judging", 1, true),
      job("rewriting", 2, true),
      job("generating", 2, true),
      job("linting", 2, true),
      job("judging", 2, true),
      job("adapting", 2, true),
      job("awaiting_review", 2, true),
    ];
    const fracoes = passos.map(pipelineFraction);
    for (let i = 1; i < fracoes.length; i++) {
      expect(fracoes[i], `${passos[i - 1].status} → ${passos[i].status}`).toBeGreaterThanOrEqual(
        fracoes[i - 1],
      );
    }
    expect(fracoes.at(-1)).toBe(1);
  });

  it("diz que a revisão pediu ajuste", () => {
    expect(emAjuste(job("generating", 1, true))).toBe(true);
    expect(stageTitle(job("generating", 1, true))).toBe("Ajustando");
    expect(stageDetail(job("generating", 1, true))).toMatch(/revisão pediu ajustes.*ajuste 1 de 2/);
    expect(stageDetail(job("judging", 2, true))).toMatch(/depois do ajuste 2 de 2/);
  });

  it("primeira escrita segue como antes", () => {
    expect(emAjuste(job("generating"))).toBe(false);
    expect(stageTitle(job("generating"))).toBe("Escrevendo");
  });
});

describe("título e detalhe falam da mesma etapa", () => {
  // teste real de 13/11: status `adapting` mostrava "Avaliando" em cima de
  // "adaptando aos canais · Pedindo as imagens…"
  it("adaptando aos canais é o fecho, não a avaliação", () => {
    const adaptando = job("adapting", 0, true);
    expect(stageTitle(adaptando)).toBe("Finalizando");
    expect(stageDetail(adaptando)).toBe("adaptando aos canais");
    const atual = stageViews(adaptando).find((v) => v.state === "running");
    expect(atual?.stage).toBe("ready");
    expect(stageLabel(atual!)).toBe("Finalizar");
    // a avaliação aparece concluída, não em andamento
    expect(stageViews(adaptando).find((v) => v.stage === "judge")?.state).toBe("done");
  });

  it("depois de um ajuste, adaptar também não volta a dizer que avalia", () => {
    const adaptando = job("adapting", 2, true);
    expect(emAjuste(adaptando)).toBe(false);
    expect(stageTitle(adaptando)).toBe("Finalizando");
  });

  it("a barra segue andando para a frente ao adaptar", () => {
    expect(pipelineFraction(job("adapting", 0, true))).toBeGreaterThan(
      pipelineFraction(job("judging", 0, true)),
    );
    expect(pipelineFraction(job("adapting", 0, true))).toBeLessThan(1);
  });

  it("cada status em andamento tem o título da etapa que o segmento marca", () => {
    const esperado = {
      classifying: ["Planejando", "Planejar"],
      retrieving: ["Planejando", "Planejar"],
      generating: ["Escrevendo", "Escrever"],
      linting: ["Avaliando", "Avaliar"],
      grounding: ["Avaliando", "Avaliar"],
      judging: ["Avaliando", "Avaliar"],
      adapting: ["Finalizando", "Finalizar"],
    } as const;
    for (const [status, [titulo, segmento]] of Object.entries(esperado)) {
      const j = job(status as GenerationJob["status"]);
      expect(stageTitle(j)).toBe(titulo);
      expect(stageLabel(stageViews(j).find((v) => v.state === "running")!)).toBe(segmento);
    }
  });

  it("a última etapa só se chama Pronto quando a peça está pronta", () => {
    const pronta = stageViews(job("awaiting_review")).find((v) => v.stage === "ready")!;
    expect(pronta.state).toBe("waiting");
    expect(stageLabel(pronta)).toBe("Pronto");
    expect(stageLabel({ stage: "ready", state: "pending" })).toBe("Pronto");
    expect(stageLabel({ stage: "ready", state: "done" })).toBe("Pronto");
  });
});

describe("acompanhamento da geração na tela", () => {
  it("para de perguntar ao servidor nos estados finais", () => {
    for (const status of ["awaiting_review", "done", "failed", "cancelled"] as const) {
      expect(paraDeAcompanhar(status)).toBe(true);
    }
  });
  it("segue acompanhando enquanto anda ou espera o ângulo", () => {
    for (const status of ["created", "generating", "awaiting_angle", "judging"] as const) {
      expect(paraDeAcompanhar(status)).toBe(false);
    }
    expect(paraDeAcompanhar(undefined)).toBe(false);
  });
});
