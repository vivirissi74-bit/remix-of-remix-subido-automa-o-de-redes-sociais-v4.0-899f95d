import { describe, expect, it } from "vitest";

import {
  bloqueioDoEditor,
  custoDeAbrir,
  custoDoAplicar,
  custoDoPedido,
  ETAPA_DA_EDICAO,
  falhaDaEdicao,
  motivosDaConferencia,
  tamanhoDoArquivo,
  tempoEsperado,
} from "@/lib/video-edit-falha";

const EDIT_FAILED = "A edição não deu certo. O vídeo original continua igual.";
const QA_FAILED = "A edição não passou na conferência. O vídeo original continua igual.";

describe("falhaDaEdicao", () => {
  it("conferência reprovada diz o que falhou em palavras simples", () => {
    const f = falhaDaEdicao({
      error: QA_FAILED,
      qa: { ok: false, checks: ["loudness -20.3 LUFS"], notes: ["loudness -20.3 LUFS"] },
    });
    expect(f.frase).toBe(
      "A versão nova não passou na conferência: o volume da fala ficou fora do padrão.",
    );
    expect(f.proximo).toContain("Tente de novo");
    expect(f.frase).not.toMatch(/LUFS|loudness/);
  });

  it("junta mais de um motivo e não repete", () => {
    expect(
      motivosDaConferencia({
        checks: ["duração 9s, esperado 12s", "sem áudio"],
        notes: ["duração 9s, esperado 12s", "sem áudio", "texto cortado no topo"],
      }),
    ).toEqual([
      "a duração saiu diferente do esperado",
      "o vídeo saiu sem som",
      "a imagem final teve um defeito",
    ]);
  });

  it("falha ao salvar o resultado (upload do sandbox)", () => {
    const f = falhaDaEdicao({
      error: EDIT_FAILED,
      artifacts: { last_error: "[editar] sandbox falhou (exit 1): ... upload:400" },
    });
    expect(f.frase).toBe("Não deu para salvar o vídeo editado.");
    expect(f.frase).not.toMatch(/sandbox/);
  });

  it("provedor sem crédito diz quem e o próximo passo", () => {
    const f = falhaDaEdicao({
      error: EDIT_FAILED,
      artifacts: { last_error: 'stt 401: {"detail":{"status":"quota_exceeded"}}' },
    });
    expect(f.frase).toBe("O ElevenLabs ficou sem crédito no meio da edição.");
    expect(f.proximo).toContain("Recarregue");
  });

  it("erro do caminho antigo (API) vira o genérico, sem citar o provedor", () => {
    const f = falhaDaEdicao({
      error: EDIT_FAILED,
      artifacts: { last_error: "anthropic 400: Your credit balance is too low" },
    });
    expect(f.frase).toBe("A edição não deu certo.");
    expect(f.proximo).toBe("Tente de novo. O original não mudou.");
  });

  it("provedor sem conexão pede para conectar", () => {
    const f = falhaDaEdicao({
      error: "Conecte o ElevenLabs em Integrações para o Claude ouvir o vídeo.",
    });
    expect(f.conectar).toBe("elevenlabs");
    expect(f.proximo).toContain("Conecte o ElevenLabs");
  });

  it("frase já humana do motor fica, sem repetir o próximo passo", () => {
    const vigia =
      "A edição parou enquanto aplicava os efeitos. O vídeo original continua igual. Tente de novo.";
    expect(falhaDaEdicao({ error: vigia })).toEqual({ frase: vigia, proximo: "" });
  });

  it("genérico usa a etapa gravada pelo motor", () => {
    const f = falhaDaEdicao({
      error: EDIT_FAILED,
      artifacts: { last_error: "[transcrever] timeout", step: { name: "transcrever" } },
    });
    expect(f.frase).toBe("A edição não deu certo ao transcrever a fala.");
  });

  it("genérico sem nada", () => {
    expect(falhaDaEdicao({ error: null })).toEqual({
      frase: "A edição não deu certo.",
      proximo: "Tente de novo. O original não mudou.",
    });
  });

  it("as etapas são as mesmas do motor (EditStep)", () => {
    expect(Object.keys(ETAPA_DA_EDICAO)).toEqual([
      "preparar",
      "transcrever",
      "pesquisar",
      "planejar",
      "sugerir",
      "editar",
      "motion",
      "conferir",
    ]);
  });
});

describe("bloqueioDoEditor", () => {
  it("códigos de conexão viram linha fixa com o provedor", () => {
    expect(bloqueioDoEditor("higgsfield_not_connected")?.conectar).toBe("higgsfield");
    expect(bloqueioDoEditor("elevenlabs_not_connected")?.conectar).toBe("elevenlabs");
    expect(bloqueioDoEditor("render_not_connected")?.conectar).toBe("render_worker");
    expect(
      bloqueioDoEditor("not_connected", "Conecte o ElevenLabs em Integrações.")?.conectar,
    ).toBe("elevenlabs");
  });

  it("outros erros não bloqueiam", () => {
    expect(bloqueioDoEditor("edit_running")).toBeNull();
    expect(bloqueioDoEditor(null)).toBeNull();
    expect(bloqueioDoEditor("not_connected", "outra coisa")).toBeNull();
  });
});

describe("custo antes do clique", () => {
  it("abrir: ElevenLabs Scribe + créditos do Higgsfield", () => {
    expect(custoDeAbrir()).toBe(
      "ElevenLabs Scribe · menos de US$ 0,01 por minuto + créditos do Higgsfield",
    );
    // 60 s × US$ 0,0000611/s
    expect(custoDeAbrir(60)).toBe(
      "ElevenLabs Scribe · cerca de US$ 0,0037 + créditos do Higgsfield",
    );
  });

  it("pedir a edição: Gemini incluso; a transcrição entra quando falta", () => {
    expect(custoDoPedido(false)).toBe(
      "Gemini 3.8 Flash incluso · usa os créditos de IA do Lovable",
    );
    expect(custoDoPedido(true)).toContain("ElevenLabs");
  });

  it("aplicar: a estimativa quando há, senão Sem estimativa (a linha nunca some)", () => {
    expect(custoDoAplicar(0.05)).toBe("Higgsfield (créditos) + até US$ 0,05");
    expect(custoDoAplicar(0)).toBe("Higgsfield (créditos) · Sem estimativa");
    expect(custoDoAplicar(undefined)).toBe("Higgsfield (créditos) · Sem estimativa");
    expect(custoDoAplicar(Number.NaN)).toBe("Higgsfield (créditos) · Sem estimativa");
  });
});

describe("espera e tamanho", () => {
  it("preparar diz o tempo esperado", () => {
    expect(tempoEsperado("analyzing")).toBe("Leva cerca de 30 s a 2 min.");
    expect(tempoEsperado("rendering", true)).toContain("motion");
    expect(tempoEsperado("ready")).toBe("");
  });

  it("tamanho em KB e MB", () => {
    expect(tamanhoDoArquivo(500)).toBe("1 KB");
    expect(tamanhoDoArquivo(1.5 * 1024 * 1024)).toBe("1,5 MB");
    expect(tamanhoDoArquivo(180 * 1024 * 1024)).toBe("180 MB");
  });
});
