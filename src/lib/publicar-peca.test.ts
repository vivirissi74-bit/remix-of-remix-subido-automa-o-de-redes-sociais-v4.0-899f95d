import { describe, expect, it } from "vitest";

import {
  acaoPrincipal,
  envioAberto,
  envioAceito,
  estadoDaData,
  fraseSendoPublicada,
  fraseDaData,
  rotuloDoAgendar,
  textoDoEnvio,
} from "@/lib/publicar-peca";
import { dataEHora } from "@/lib/publicar-video";

// Defeito de 23/11/2026: a data do Calendário não agenda o envio. A tela só diz
// "agendada" quando o envio existe, e com a data à frente a ação principal agenda.

const agora = Date.parse("2026-11-23T18:00:00Z");
const daqui = (min: number) => new Date(agora + min * 60_000).toISOString();

describe("data do Calendário × envio agendado", () => {
  it("sem data: Publicar agora é a ação principal e não há frase", () => {
    const estado = estadoDaData({ scheduledAt: null, envio: null, agora });
    expect(estado).toEqual({ tipo: "sem-data" });
    expect(fraseDaData(estado)).toBeNull();
    expect(acaoPrincipal(estado, agora)).toBe("publicar");
    expect(rotuloDoAgendar(estado, agora)).toBe("Agendar envio");
  });

  it("só a data do Calendário: diz que ainda não está agendada e a ação principal agenda nessa data", () => {
    const quando = daqui(3 * 60);
    const estado = estadoDaData({ scheduledAt: quando, envio: null, agora });
    expect(estado.tipo).toBe("so-calendario");
    expect(fraseDaData(estado)).toBe(
      `No Calendário em ${dataEHora(quando)}. Ainda não está agendada para sair.`,
    );
    expect(fraseDaData(estado)).not.toMatch(/agendada para (?!sair)/);
    expect(acaoPrincipal(estado, agora)).toBe("agendar");
    expect(rotuloDoAgendar(estado, agora)).toBe(`Agendar envio para ${dataEHora(quando)}`);
  });

  it("data do Calendário em cima da hora (menos de 10 min): publicar agora é a principal", () => {
    const estado = estadoDaData({ scheduledAt: daqui(5), envio: null, agora });
    expect(estado.tipo).toBe("so-calendario");
    expect(acaoPrincipal(estado, agora)).toBe("publicar");
    expect(rotuloDoAgendar(estado, agora)).toBe("Agendar envio");
  });

  it("data passada sem envio: diz que a peça não saiu e o que fazer", () => {
    // o caso da peça 8b08ed60: aprovada, com data no Calendário, sem published_posts
    const estado = estadoDaData({ scheduledAt: daqui(-30), envio: null, agora });
    expect(estado.tipo).toBe("passou");
    expect(fraseDaData(estado)).toBe(
      "A data passou e a peça não saiu. Escolha outra data ou publique agora.",
    );
    expect(acaoPrincipal(estado, agora)).toBe("publicar");
  });

  it("com o envio agendado de verdade: só então diz agendado", () => {
    const quando = daqui(120);
    const estado = estadoDaData({
      scheduledAt: quando,
      envio: { status: "scheduled", scheduled_for: quando },
      agora,
    });
    expect(estado.tipo).toBe("envio-agendado");
    expect(fraseDaData(estado)).toBe(`Envio agendado para ${dataEHora(quando)}.`);
    expect(acaoPrincipal(estado, agora)).toBe("publicar");
  });

  it("envio saindo ou que falhou: a frase segue o envio, não a data", () => {
    const passou = daqui(-30);
    const saindo = estadoDaData({ scheduledAt: passou, envio: { status: "publishing" }, agora });
    expect(saindo.tipo).toBe("enviando");
    expect(fraseDaData(saindo)).toMatch(/Saindo agora/);
    expect(estadoDaData({ scheduledAt: daqui(60), envio: { status: "pending" }, agora }).tipo).toBe(
      "enviando",
    );
    const falhou = estadoDaData({ scheduledAt: passou, envio: { status: "failed" }, agora });
    expect(fraseDaData(falhou)).toMatch(/Tentar de novo/);
    expect(fraseDaData(falhou, { admin: false })).toMatch(/Peça a um administrador/);
    // envio cancelado: volta a valer a data do Calendário
    expect(estadoDaData({ scheduledAt: passou, envio: { status: "cancelled" }, agora }).tipo).toBe(
      "passou",
    );
  });

  it("quem não é admin não lê uma ação que não pode fazer", () => {
    const estado = estadoDaData({ scheduledAt: daqui(-30), envio: null, agora });
    expect(fraseDaData(estado, { admin: false })).toBe(
      "A data passou e a peça não saiu. Peça a um administrador para escolher outra data ou publicar.",
    );
  });

  it("data a mais de 180 dias: o botão não promete a data", () => {
    const estado = estadoDaData({ scheduledAt: daqui(200 * 24 * 60), envio: null, agora });
    expect(acaoPrincipal(estado, agora)).toBe("publicar");
  });

  it("data inválida conta como sem data", () => {
    expect(estadoDaData({ scheduledAt: "lixo", envio: null, agora })).toEqual({
      tipo: "sem-data",
    });
  });
});

describe("confirmação do envio diz a rede e a conta", () => {
  it("publicar agora no LinkedIn, como documento", () => {
    const texto = textoDoEnvio({
      rede: "LinkedIn",
      conta: "@marca",
      comoDocumento: true,
      quando: "agora",
    });
    expect(texto).toContain("no LinkedIn, em @marca");
    expect(texto).toContain("documento PDF, uma página por slide");
  });
  it("agendar no Instagram, sem documento", () => {
    const texto = textoDoEnvio({
      rede: "Instagram",
      conta: "@loja",
      comoDocumento: false,
      quando: "agendado",
    });
    expect(texto).toContain("O Zernio publica sozinho no Instagram, em @loja na hora marcada");
    expect(texto).not.toContain("PDF");
  });
});

// Defeito de 30/11/2026: no "Publicar agora" o Zernio avisa post.scheduled antes de
// publicar; a linha fica uns segundos em 'scheduled' sem data e a tela dizia "Agendada".
describe("publicar agora × agendado", () => {
  it("agendado só com a data à frente; sem data (ou vencida) está publicando", () => {
    expect(envioAberto({ status: "scheduled", scheduled_for: daqui(60) }, agora)).toBe("agendado");
    expect(envioAberto({ status: "pending", scheduled_for: daqui(60) }, agora)).toBe("agendado");
    expect(envioAberto({ status: "scheduled", scheduled_for: null }, agora)).toBe("publicando");
    expect(envioAberto({ status: "scheduled", scheduled_for: daqui(-1) }, agora)).toBe(
      "publicando",
    );
    expect(envioAberto({ status: "pending", scheduled_for: null }, agora)).toBe("publicando");
    expect(envioAberto({ status: "publishing", scheduled_for: daqui(60) }, agora)).toBe(
      "publicando",
    );
    expect(envioAberto({ status: "published" }, agora)).toBeNull();
    expect(envioAberto({ status: "failed" }, agora)).toBeNull();
    expect(envioAberto(null, agora)).toBeNull();
  });
  it("a data da peça não vira 'envio agendado' no publicar agora", () => {
    const estado = estadoDaData({
      scheduledAt: daqui(60),
      envio: { status: "scheduled", scheduled_for: null },
      agora,
    });
    expect(estado).toEqual({ tipo: "enviando" });
    expect(fraseDaData(estado)).not.toMatch(/agendad/i);
  });
  it("a frase dos slides diz que está sendo publicado", () => {
    expect(fraseSendoPublicada("instagram_carousel")).toBe(
      "O carrossel está sendo publicado: os slides não mudam mais.",
    );
    expect(fraseSendoPublicada("instagram_stories")).toMatch(/stories estão sendo publicados/);
    expect(fraseSendoPublicada("instagram_carousel")).not.toMatch(/agendad/i);
  });
});

describe("o diálogo do publicar agora fecha quando o envio foi aceito", () => {
  const antes = { id: "a", updated_at: "2026-11-30T10:00:00Z" };
  it("linha nova ou renovada com o envio em curso fecha", () => {
    expect(envioAceito(null, { id: "b", status: "pending", updated_at: "x" })).toBe(true);
    expect(envioAceito(antes, { id: "b", status: "scheduled", updated_at: "x" })).toBe(true);
    // tentativa que falhou antes do Zernio é reaproveitada: mesmo id, updated_at novo
    expect(
      envioAceito(antes, { id: "a", status: "pending", updated_at: "2026-11-30T10:01:00Z" }),
    ).toBe(true);
    expect(envioAceito(antes, { id: "b", status: "published", updated_at: "x" })).toBe(true);
  });
  it("a linha de antes, nenhuma linha ou falha não fecham", () => {
    expect(envioAceito(antes, { id: "a", status: "failed", updated_at: antes.updated_at })).toBe(
      false,
    );
    expect(envioAceito(null, null)).toBe(false);
    expect(envioAceito(antes, { id: "a", status: "failed", updated_at: "depois" })).toBe(false);
  });
});
