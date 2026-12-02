import { describe, expect, it } from "vitest";

import {
  claudeRequestState,
  editErrorCode,
  isConnectorOnlyOpen,
  tempoDesde,
  VideoEditError,
  type VideoEdit,
} from "@/hooks/use-video-edit";

const row = (status: VideoEdit["status"], analysis: VideoEdit["analysis"]) => ({
  status,
  analysis,
});
const NOW = Date.parse("2026-11-06T12:00:00Z");

describe("isConnectorOnlyOpen", () => {
  it("esconde só o que o Claude abriu pelo conector, sem pedido nem plano", () => {
    expect(isConnectorOnlyOpen(row("suggested", { external: true, origem: "conector" }))).toBe(
      true,
    );
  });

  it("mostra o que a pessoa abriu pela tela (Abrir editor)", () => {
    expect(isConnectorOnlyOpen(row("suggested", { external: true, origem: "tela" }))).toBe(false);
  });

  it("mostra linha antiga sem origem: a tela nunca trava em Abrir editor", () => {
    expect(isConnectorOnlyOpen(row("suggested", { external: true }))).toBe(false);
  });

  it("mostra o do conector enquanto o Claude edita (pedido colado) ou pergunta", () => {
    const editando = {
      external: true,
      origem: "conector" as const,
      claim: { at: NOW, attempts: 0, render_until: NOW + 60_000 },
    };
    expect(isConnectorOnlyOpen(row("suggested", editando), NOW)).toBe(false);
    expect(isConnectorOnlyOpen(row("suggested", editando), NOW + 120_000)).toBe(true);
    expect(
      isConnectorOnlyOpen(
        row("suggested", { external: true, origem: "conector", aguardando_pessoa: true }),
        NOW,
      ),
    ).toBe(false);
  });

  it("mostra o do conector quando vira pedido, plano ou sai de suggested", () => {
    expect(
      isConnectorOnlyOpen(row("suggested", { external: true, origem: "conector", request: "x" })),
    ).toBe(false);
    expect(isConnectorOnlyOpen(row("analyzing", { external: true, origem: "conector" }))).toBe(
      false,
    );
  });
});

describe("claudeRequestState", () => {
  const pedido = { external: true, request: "cortar respiros" };

  it("pedido sem reserva espera o Claude", () => {
    expect(claudeRequestState(row("suggested", pedido), NOW)).toBe("esperando");
  });

  it("reserva viva é o Claude montando; vencida volta a esperar", () => {
    const vivo = { ...pedido, claim: { at: NOW - 60_000, attempts: 1 } };
    expect(claudeRequestState(row("suggested", vivo), NOW)).toBe("montando");
    const velho = { ...pedido, claim: { at: NOW - 30 * 60_000, attempts: 1 } };
    expect(claudeRequestState(row("suggested", velho), NOW)).toBe("esperando");
    const render = { ...velho, claim: { ...velho.claim, render_until: NOW + 60_000 } };
    expect(claudeRequestState(row("suggested", render), NOW)).toBe("montando");
  });

  it("pedido colado no Claude: editando enquanto o render está reservado", () => {
    const aberto = { external: true, origem: "conector" as const };
    expect(claudeRequestState(row("suggested", aberto), NOW)).toBeNull();
    const editando = { ...aberto, claim: { at: NOW, attempts: 0, render_until: NOW + 60_000 } };
    expect(claudeRequestState(row("suggested", editando), NOW)).toBe("montando");
    expect(claudeRequestState(row("suggested", editando), NOW + 120_000)).toBeNull();
    expect(claudeRequestState(row("suggested", { ...aberto, aguardando_pessoa: true }), NOW)).toBe(
      "pergunta",
    );
  });

  it("pergunta do Claude pede a pessoa", () => {
    expect(claudeRequestState(row("suggested", { ...pedido, aguardando_pessoa: true }), NOW)).toBe(
      "pergunta",
    );
  });

  it("não é pedido aberto: sem texto, com plano, fora de suggested ou sem conector", () => {
    expect(claudeRequestState(row("suggested", { external: true }), NOW)).toBeNull();
    expect(claudeRequestState(row("failed", pedido), NOW)).toBeNull();
    expect(claudeRequestState(row("suggested", { request: "x" }), NOW)).toBeNull();
    expect(claudeRequestState(null, NOW)).toBeNull();
    const comPlano = {
      ...pedido,
      draft: { summary: "", steps: [], not_possible: [], usd: 0, duration_after: 10 },
    };
    expect(claudeRequestState(row("suggested", comPlano), NOW)).toBeNull();
  });
});

describe("tempoDesde", () => {
  const antes = (ms: number) => new Date(NOW - ms).toISOString();
  it("conta em minutos, horas e dias", () => {
    expect(tempoDesde(antes(10_000), NOW)).toBe("agora");
    expect(tempoDesde(antes(5 * 60_000), NOW)).toBe("há 5 min");
    expect(tempoDesde(antes(3 * 3_600_000), NOW)).toBe("há 3 h");
    expect(tempoDesde(antes(26 * 3_600_000), NOW)).toBe("há 1 dia");
    expect(tempoDesde(antes(50 * 3_600_000), NOW)).toBe("há 2 dias");
    expect(tempoDesde("inválido", NOW)).toBe("agora");
  });
});

describe("editErrorCode", () => {
  it("lê o código do servidor só do erro do editor", () => {
    expect(
      editErrorCode(new VideoEditError("Conecte o Higgsfield.", "higgsfield_not_connected")),
    ).toBe("higgsfield_not_connected");
    expect(editErrorCode(new Error("x"))).toBeNull();
    expect(editErrorCode(null)).toBeNull();
  });
});
