import { describe, expect, it } from "vitest";

import { exclusaoDaPeca } from "./excluir-peca";

const carrossel = { slides: [0, 1, 2].map((index) => ({ index, text: "t" })) };

describe("o que a tela diz ao excluir a peça inteira", () => {
  it("carrossel: diz quantos slides saem e que não volta", () => {
    const e = exclusaoDaPeca(
      { channel_type: "instagram_carousel", adapted_content: carrossel, status: "draft" },
      { agendada: false },
    );
    expect(e.titulo).toBe("Excluir este carrossel inteiro?");
    expect(e.descricao).toBe("Os 3 slides e os arquivos saem da Biblioteca. Não dá para desfazer.");
    expect(e.confirmLabel).toBe("Excluir carrossel");
  });

  it("só fala da rede quando a peça foi publicada, e do envio quando está agendada", () => {
    const post = { channel_type: "instagram_post", adapted_content: {}, status: "approved" };
    expect(exclusaoDaPeca(post, { agendada: true }).descricao).toBe(
      "O envio agendado é cancelado antes. O post e os arquivos saem da Biblioteca. Não dá para desfazer.",
    );
    expect(
      exclusaoDaPeca({ ...post, status: "published" }, { agendada: false }).descricao,
    ).toContain("O post continua na rede.");
  });

  it("sem saber do envio (card com data no Calendário), não afirma que há agendamento", () => {
    const post = { channel_type: "instagram_post", adapted_content: {}, status: "approved" };
    const texto = exclusaoDaPeca(post, { agendada: "talvez" }).descricao;
    expect(texto.startsWith("Se houver envio agendado, ele é cancelado antes.")).toBe(true);
  });
});
