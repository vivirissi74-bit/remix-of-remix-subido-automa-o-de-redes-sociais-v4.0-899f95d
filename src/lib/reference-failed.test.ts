import { describe, expect, it } from "vitest";

import {
  referenceFailedFrom,
  referenceFailedNotice,
  referenceFailedOf,
  showsReferenceFailed,
} from "./reference-failed";

const guia = "Guia prático numerado · 11 slides";
const aviso = (caso: unknown, onde: "criar" | "peca", name = "Guia") =>
  referenceFailedNotice(referenceFailedFrom({ name, caso, motivo: "ignorado" }), onde)?.texto ?? "";

describe("modelo de referência pedido e não aplicado", () => {
  it("peça sem o campo não tem aviso", () => {
    expect(referenceFailedOf(null)).toBeNull();
    expect(referenceFailedOf({ slides: [] })).toBeNull();
    expect(referenceFailedOf({ reference_model_falhou: null })).toBeNull();
    expect(referenceFailedFrom("texto solto")).toBeNull();
    expect(referenceFailedFrom([])).toBeNull();
    expect(referenceFailedNotice(null, "criar")).toBeNull();
  });

  it("no resultado do Criar: o modelo, o motivo, onde a peça saiu e o próximo passo", () => {
    const failed = referenceFailedOf({
      reference_model_falhou: { id: "m1", name: guia, caso: "tamanho", motivo: "qualquer" },
    });
    const notice = referenceFailedNotice(failed, "criar");
    expect(notice?.texto).toBe(
      `O modelo “${guia}” não foi aplicado: o texto não coube nos espaços do modelo. A peça saiu no Editorial da casa. Próximo: clique em “Criar outra”, escolha o modelo de novo e gere. Se repetir, um administrador troca a IA de Texto em Ajustes › IA.`,
    );
    expect(notice?.titulo).toBe(`O modelo “${guia}” não foi aplicado`);
    expect(notice?.detalhe).toBe(
      "O texto não coube nos espaços do modelo. A peça saiu no Editorial da casa. Próximo: clique em “Criar outra”, escolha o modelo de novo e gere. Se repetir, um administrador troca a IA de Texto em Ajustes › IA.",
    );
  });

  it("na página da peça não existe “Criar outra”: o passo leva ao Criar", () => {
    expect(aviso("tamanho", "peca")).toContain(
      "Próximo: vá ao Criar, escolha o modelo de novo e gere. Se repetir, um administrador troca a IA de Texto em Ajustes › IA.",
    );
    expect(aviso("excluido", "peca")).toContain("Próximo: vá ao Criar e escolha outro modelo.");
    expect(aviso("indisponivel", "peca")).toMatch(
      /Próximo: vá ao Criar, escolha o modelo de novo e gere\.$/,
    );
    for (const caso of ["tamanho", "marca", "escrita", "excluido", "indisponivel", undefined]) {
      expect(aviso(caso, "peca")).not.toContain("Criar outra");
    }
  });

  it("o próximo passo segue o que faltou", () => {
    expect(aviso("marca", "criar")).toContain("ficou fora das regras da marca");
    expect(aviso("escrita", "criar")).toContain("Se repetir, um administrador troca a IA de Texto");
    expect(aviso("indisponivel", "criar")).toMatch(
      /Próximo: clique em “Criar outra”, escolha o modelo de novo e gere\.$/,
    );
    expect(aviso("excluido", "criar")).toMatch(
      /Próximo: clique em “Criar outra” e escolha outro modelo\.$/,
    );
    expect(aviso("em_analise", "criar")).toMatch(
      /Próximo: espere o modelo ficar pronto em Biblioteca › Modelos e crie de novo com ele\.$/,
    );
    expect(aviso("leitura_falhou", "criar")).toMatch(
      /Próximo: abra o modelo em Biblioteca › Modelos e clique em “Tentar de novo”\.$/,
    );
    expect(aviso("sem_slides", "criar")).toContain("o modelo não tem slides lidos");
  });

  it("o motivo gravado no banco nunca vai para a tela; caso ausente ou desconhecido usa a frase padrão", () => {
    const injetado = referenceFailedNotice(
      referenceFailedFrom({ name: "Guia", caso: "tamanho", motivo: "TEXTO DO BANCO" }),
      "criar",
    );
    expect(injetado?.texto).not.toContain("TEXTO DO BANCO");
    for (const caso of [undefined, "outro", 7, "constructor", "toString"]) {
      const texto = aviso(caso, "criar");
      expect(texto).toContain(
        "não foi aplicado: a peça não pôde ser escrita no formato do modelo. A peça saiu no Editorial da casa.",
      );
      expect(texto).toContain("Se repetir, um administrador troca a IA de Texto em Ajustes › IA.");
    }
    // campo de antes do `caso` (só com o motivo): ainda avisa, com a frase padrão
    expect(referenceFailedNotice(referenceFailedFrom({ motivo: "x" }), "peca")?.titulo).toBe(
      "O modelo escolhido não foi aplicado",
    );
  });

  it("o nome vem do banco, limpo e limitado; modelo excluído vem sem nome", () => {
    const longo = referenceFailedFrom({ name: `  ${"a".repeat(200)}  `, caso: "tamanho" });
    expect(longo?.name.length).toBe(80);
    expect(longo?.name.endsWith("…")).toBe(true);
    expect(referenceFailedFrom({ name: "Guia\n  prático", caso: "tamanho" })?.name).toBe(
      "Guia prático",
    );
    expect(aviso("excluido", "criar", "")).toBe(
      "O modelo escolhido não foi aplicado: o modelo não existe mais. A peça saiu no Editorial da casa. Próximo: clique em “Criar outra” e escolha outro modelo.",
    );
  });

  it("peça aprovada, publicada ou arquivada não mostra o aviso", () => {
    expect(showsReferenceFailed("draft")).toBe(true);
    expect(showsReferenceFailed("rejected")).toBe(true);
    expect(showsReferenceFailed("approved")).toBe(false);
    expect(showsReferenceFailed("published")).toBe(false);
    expect(showsReferenceFailed("archived")).toBe(false);
  });
});
