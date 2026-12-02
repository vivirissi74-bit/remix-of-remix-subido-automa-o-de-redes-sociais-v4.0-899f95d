import { describe, expect, it } from "vitest";

import { AVISO_DE_LOGO, AVISO_DE_LOGO_SO_QUADROS, textoPedeLogo } from "./texto-pede-logo";

describe("textoPedeLogo", () => {
  it("avisa quando o texto pede logo ou marca desenhada", () => {
    for (const texto of [
      "Comercial de moto, mostrando a logo, os pneus e o motor",
      "Logotipo da empresa girando no fim",
      "A logomarca aparece no tanque",
      "close no emblema cromado",
      "Mostrando a marca no tanque",
      "Mostra a marca no fim",
      "a marca aparece no final",
      "exibindo a marca na parede",
      "LOGO no canto",
      "Coloque a logo no começo do vídeo",
      "close na logo que fica no tanque",
      "mostre a logo mais de perto",
      "a logo antes da cena final",
    ]) {
      expect(textoPedeLogo(texto), texto).toBe(true);
    }
  });

  it("não avisa em texto comum, nem com logo advérbio", () => {
    for (const texto of [
      "Uma xícara de café sobre a mesa de madeira",
      "logo depois, a câmera se aproxima",
      "Logo em seguida o vapor sobe da xícara",
      "Logo de manhã, a padaria abre",
      "Logo na primeira cena, o pão sai do forno",
      "e logo a câmera sobe",
      "o mar logo atrás da cadeira",
      "Comercial de moto escuro, com fumaça",
      "a marca de café mais vendida",
      "o apresentador diz o nome da marca no fim",
      "com a marca de 1 milhão de seguidores",
      "",
    ]) {
      expect(textoPedeLogo(texto), texto).toBe(false);
    }
  });

  it("o aviso diz o que acontece e o próximo passo, sem promessa de custo", () => {
    expect(AVISO_DE_LOGO).toMatch(/^O vídeo sai sem logo/);
    expect(AVISO_DE_LOGO).toMatch(/“Logo no fim” em “O que mudar neste vídeo”/);
    expect(AVISO_DE_LOGO_SO_QUADROS).toMatch(/^Os quadros saem sem logo/);
    for (const t of [AVISO_DE_LOGO, AVISO_DE_LOGO_SO_QUADROS]) {
      expect(t).not.toMatch(/sem custo|grátis|gratuito/i);
    }
  });
});
