import { describe, expect, it } from "vitest";

import type { GenerationJob } from "@/hooks/use-generation-jobs";
import {
  eraSoReel,
  isSomeoneElses,
  requestFromJob,
  retryLine,
  retryPlan,
  savedChannels,
} from "@/lib/create-retry";

function job(patch: Partial<GenerationJob> & Record<string, unknown> = {}): GenerationJob {
  return {
    id: "job-1",
    prompt: "5 erros de quem começa a vender online",
    status: "failed",
    classification: null,
    selected_angle: null,
    context_ids: [],
    attempt: 0,
    error: "Faltam créditos de IA para continuar.",
    timings: {},
    web_research: null,
    created_by: "user-1",
    created_at: "2026-11-12T10:00:00Z",
    updated_at: "2026-11-12T10:01:00Z",
    ...patch,
  } as GenerationJob;
}

const classification = {
  format: null,
  channel_types: ["instagram_carousel" as const],
  thesis: null,
  angles: [],
  context_query: "tema",
  needs_angle_choice: false,
};

describe("retryPlan", () => {
  it("com modelo de referência, falha depois do planejamento retoma a mesma geração", () => {
    const failed = job({
      reference_model_id: "modelo-1",
      reference_brand_colors: true,
      classification,
    });
    expect(retryPlan(failed, null)).toEqual({ kind: "resume", jobId: "job-1" });
  });

  it("com modelo de referência, falha ANTES do planejamento refaz o pedido com o modelo", () => {
    const failed = job({ reference_model_id: "modelo-1", reference_brand_colors: true });
    expect(retryPlan(failed, null)).toEqual({
      kind: "recreate",
      input: {
        prompt: "5 erros de quem começa a vender online",
        reference_model_id: "modelo-1",
        reference_brand_colors: true,
      },
    });
  });

  it("geração que se perdeu no meio refaz do começo em vez de retomar para sempre", () => {
    const lost = job({ classification, error: "Job sem briefing completo para escrever." });
    expect(retryPlan(lost, null).kind).toBe("recreate");
  });

  it("geração que falhou depois do planejamento retoma (os formatos já estão nela)", () => {
    const stored = {
      jobId: "job-1",
      input: { prompt: "tema", channel_types: ["instagram_carousel" as const] },
    };
    expect(retryPlan(job({ classification }), stored)).toEqual({ kind: "resume", jobId: "job-1" });
  });

  it("falhou antes do planejamento com formatos marcados: refaz o pedido original, sem pesquisa web", () => {
    const input = {
      prompt: "5 erros de quem começa a vender online",
      channel_types: ["linkedin_post" as const],
    };
    expect(retryPlan(job(), { jobId: "job-1", input: { ...input, web_search: true } })).toEqual({
      kind: "recreate",
      input,
    });
  });

  it("pedido guardado de outra geração não vale", () => {
    const stored = {
      jobId: "outra",
      input: { prompt: "outro tema", channel_types: ["linkedin_post" as const] },
    };
    expect(retryPlan(job(), stored)).toEqual({ kind: "resume", jobId: "job-1" });
  });

  it("pedido ao Claude que falhou volta para a fila pela mesma geração", () => {
    const claude = job({
      timings: { pedido_claude: { origem: "criar" } } as unknown as GenerationJob["timings"],
    });
    const stored = { jobId: "job-1", input: { prompt: "tema", pedir_ao_claude: true } };
    expect(retryPlan(claude, stored)).toEqual({ kind: "resume", jobId: "job-1" });
  });

  it("geração cancelada não retoma: refaz o mesmo pedido lido dela, sem pesquisa web", () => {
    const cancelled = job({
      status: "cancelled",
      reference_model_id: "modelo-1",
      reference_brand_colors: true,
      web_research: { requested: true },
    });
    expect(retryPlan(cancelled, null)).toEqual({
      kind: "recreate",
      input: {
        prompt: "5 erros de quem começa a vender online",
        reference_model_id: "modelo-1",
        reference_brand_colors: true,
      },
    });
  });
});

describe("requestFromJob", () => {
  it("sem modelo, usa os formatos do planejamento", () => {
    expect(requestFromJob(job({ classification }))).toEqual({
      prompt: "5 erros de quem começa a vender online",
      channel_types: ["instagram_carousel"],
    });
  });

  it("formatos guardados na geração pelo servidor valem mesmo antes do planejamento", () => {
    const early = job({
      status: "cancelled",
      timings: {
        requested_channel_types: ["linkedin_post", "x_post"],
      } as unknown as GenerationJob["timings"],
    });
    expect(savedChannels(early)).toEqual(["linkedin_post", "x_post"]);
    expect(requestFromJob(early)).toEqual({
      prompt: "5 erros de quem começa a vender online",
      channel_types: ["linkedin_post", "x_post"],
    });
    // e valem mais que os escolhidos pelo planejamento
    expect(
      requestFromJob(
        job({
          classification,
          timings: {
            requested_channel_types: ["linkedin_post"],
          } as unknown as GenerationJob["timings"],
        }),
      ).channel_types,
    ).toEqual(["linkedin_post"]);
  });

  it("formatos guardados com lixo são ignorados", () => {
    expect(
      savedChannels(
        job({ timings: { requested_channel_types: "x" } as unknown as GenerationJob["timings"] }),
      ),
    ).toEqual([]);
    expect(savedChannels(job({ timings: null as unknown as GenerationJob["timings"] }))).toEqual(
      [],
    );
  });

  it("sem nada além do tema, o sistema escolhe os formatos", () => {
    expect(requestFromJob(job())).toEqual({ prompt: "5 erros de quem começa a vender online" });
  });

  it('refaz com a mesma escolha de "Seguir a voz da marca"', () => {
    expect(requestFromJob(job({ timings: { seguir_marca: false } }))).toEqual({
      prompt: "5 erros de quem começa a vender online",
      seguir_marca: false,
    });
    expect(requestFromJob(job({ timings: { seguir_marca: true } })).seguir_marca).toBe(true);
    // geração antiga (sem a escolha gravada) não manda nada: o servidor segue a marca
    expect(requestFromJob(job()).seguir_marca).toBeUndefined();
  });

  it("geração cancelada com a voz desligada refaz com a voz desligada", () => {
    const cancelled = job({ status: "cancelled", error: null, timings: { seguir_marca: false } });
    expect(retryPlan(cancelled, null)).toEqual({
      kind: "recreate",
      input: { prompt: "5 erros de quem começa a vender online", seguir_marca: false },
    });
  });

  it("pedido ao Claude continua sendo pedido ao Claude", () => {
    const claude = job({
      timings: { pedido_claude: { origem: "criar" } } as unknown as GenerationJob["timings"],
    });
    expect(requestFromJob(claude)).toEqual({
      prompt: "5 erros de quem começa a vender online",
      pedir_ao_claude: true,
    });
  });
});

describe("isSomeoneElses", () => {
  it("geração de outra pessoa neste navegador não entra em cena", () => {
    expect(isSomeoneElses({ created_by: "user-1" }, "user-2")).toBe(true);
  });

  it("a própria geração, sessão ainda carregando ou geração sem dono: segue", () => {
    expect(isSomeoneElses({ created_by: "user-1" }, "user-1")).toBe(false);
    expect(isSomeoneElses({ created_by: "user-1" }, null)).toBe(false);
    expect(isSomeoneElses({ created_by: null }, "user-2")).toBe(false);
  });
});

describe("retryLine", () => {
  const claude = { pedido_claude: { origem: "criar" } } as unknown as GenerationJob["timings"];

  it("pedido ao Claude que falhou volta para o seu Claude, sem falar em modelos", () => {
    const failed = job({ timings: claude });
    const plan = retryPlan(failed, null);
    expect(plan.kind).toBe("resume");
    const line = retryLine(plan, failed);
    expect(line).toMatch(/seu Claude/);
    expect(line).not.toMatch(/mesmos modelos/);
  });

  it("geração comum retomada continua com os mesmos modelos", () => {
    const failed = job({ classification });
    expect(retryLine(retryPlan(failed, null), failed)).toMatch(
      /de onde parou, com os mesmos modelos/,
    );
  });

  it("geração perdida refaz do começo (nunca 'continuar de onde parou')", () => {
    const lost = job({ classification, error: "Job sem classificação — reinicie a geração." });
    const plan = retryPlan(lost, null);
    expect(plan.kind).toBe("recreate");
    const line = retryLine(plan, lost);
    expect(line).toMatch(/do começo/);
    expect(line).not.toMatch(/de onde parou/);
  });
});

describe("geração antiga com Reel (o Reel saiu do Criar em 13/11/2026)", () => {
  const soReel = { ...classification, channel_types: ["instagram_reel" as const] };

  it("só Reel, falhou ou cancelada: o plano leva a Vídeos, sem refazer aqui", () => {
    const falhou = job({ classification: soReel });
    const cancelada = job({ status: "cancelled", classification: soReel });
    const gravada = job({
      status: "cancelled",
      timings: {
        requested_channel_types: ["instagram_reel"],
      } as unknown as GenerationJob["timings"],
    });
    for (const j of [falhou, cancelada, gravada]) {
      expect(eraSoReel(j)).toBe(true);
      expect(retryPlan(j, null)).toEqual({ kind: "video" });
    }
    expect(retryLine({ kind: "video" }, falhou)).toMatch(/Vídeos/);
  });

  it("pedido misto segue como antes: o servidor tira o Reel", () => {
    const misto = job({
      status: "cancelled",
      timings: {
        requested_channel_types: ["instagram_reel", "instagram_post"],
      } as unknown as GenerationJob["timings"],
    });
    expect(eraSoReel(misto)).toBe(false);
    expect(retryPlan(misto, null)).toEqual({
      kind: "recreate",
      input: {
        prompt: "5 erros de quem começa a vender online",
        channel_types: ["instagram_post"],
      },
    });
  });

  it("pedido guardado no navegador só de Reel também leva a Vídeos", () => {
    const cancelada = job({ status: "cancelled" });
    const stored = {
      jobId: "job-1",
      input: { prompt: "tema", channel_types: ["instagram_reel" as const] },
    };
    expect(retryPlan(cancelada, stored)).toEqual({ kind: "video" });
  });

  it("sem formato nenhum não é Reel", () => {
    expect(eraSoReel(job())).toBe(false);
  });
});
