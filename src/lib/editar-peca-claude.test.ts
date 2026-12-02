import { describe, expect, it } from "vitest";

import {
  CONECTOR_PARADO_MS,
  mostrarConectarDeNovo,
  oQuePedir,
  travaDoClaude,
} from "@/lib/editar-peca-claude";
import { pecaCode, parsePecaCode } from "@/lib/peca-code";

describe("editar a peça com o Claude", () => {
  it("o código da peça é o P- com os 4 primeiros hex do id", () => {
    expect(pecaCode("3f9a1c2e-0000-4000-8000-000000000000")).toBe("P-3F9A");
    expect(parsePecaCode("edite a peça P-3F9A")).toBe("3f9a");
  });

  it("a frase diz o que pedir pelo formato", () => {
    expect(oQuePedir("instagram_carousel")).toBe("troque as imagens ou adicione movimento");
    expect(oQuePedir("instagram_stories")).toContain("movimento");
    expect(oQuePedir("instagram_post")).not.toContain("movimento");
    expect(oQuePedir("linkedin_post")).toBe("mude o texto ou a legenda");
  });

  it("a trava é a mesma do conector: agendada, publicada, rejeitada e arquivada", () => {
    expect(travaDoClaude("draft", false)).toBeNull();
    expect(travaDoClaude("approved", false)).toBeNull();
    expect(travaDoClaude("approved", true)).toBe("Agendada");
    // publicar agora em curso (30/11/2026): o selo diz que está publicando
    expect(travaDoClaude("approved", false, true)).toBe("Publicando");
    expect(travaDoClaude("published", false, true)).toBe("Publicada");
    expect(travaDoClaude("published", false)).toBe("Publicada");
    expect(travaDoClaude("archived", false)).toBe("Rejeitada ou arquivada");
  });
});

// relato do Samuel (24/11): o Claude acabou de entregar a versão 8 e a faixa mostrava
// "Conectar o Claude de novo" ao lado
describe("O Claude não respondeu? Conectar de novo", () => {
  const AGORA = Date.parse("2026-11-24T12:00:00Z");
  const haMin = (min: number) => new Date(AGORA - min * 60_000).toISOString();
  it("com o conector em uso (versão entregue agora, uso recente ou editando), não aparece", () => {
    expect(mostrarConectarDeNovo({ ultimoUso: haMin(2), editando: false, agora: AGORA })).toBe(
      false,
    );
    expect(
      mostrarConectarDeNovo({
        ultimoUso: haMin(60 * 24 * 10),
        ultimaVersaoDoClaude: haMin(1),
        editando: false,
        agora: AGORA,
      }),
    ).toBe(false);
    expect(mostrarConectarDeNovo({ ultimoUso: null, editando: true, agora: AGORA })).toBe(false);
    // usado ontem: ainda conta como em dia
    expect(
      mostrarConectarDeNovo({ ultimoUso: haMin(60 * 24), editando: false, agora: AGORA }),
    ).toBe(false);
  });
  it("sem saber o último uso (leitura carregando ou falhou), não aparece", () => {
    expect(mostrarConectarDeNovo({ ultimoUso: undefined, editando: false, agora: AGORA })).toBe(
      false,
    );
  });
  it("conector nunca usado ou parado há mais de 3 dias: aparece", () => {
    expect(mostrarConectarDeNovo({ ultimoUso: null, editando: false, agora: AGORA })).toBe(true);
    expect(
      mostrarConectarDeNovo({
        ultimoUso: new Date(AGORA - CONECTOR_PARADO_MS - 60_000).toISOString(),
        editando: false,
        agora: AGORA,
      }),
    ).toBe(true);
  });
  it("pedido ao Claude desta peça esperando há mais de 10 min sem uso do conector desde ele: aparece", () => {
    const base = { ultimoUso: haMin(60), editando: false, agora: AGORA };
    expect(mostrarConectarDeNovo({ ...base, pedido: { em: haMin(15), pego: false } })).toBe(true);
    // pego pelo Claude, recente ou com o conector usado depois dele: não
    expect(mostrarConectarDeNovo({ ...base, pedido: { em: haMin(15), pego: true } })).toBe(false);
    expect(mostrarConectarDeNovo({ ...base, pedido: { em: haMin(5), pego: false } })).toBe(false);
    expect(
      mostrarConectarDeNovo({
        ...base,
        ultimoUso: haMin(12),
        pedido: { em: haMin(15), pego: false },
      }),
    ).toBe(false);
  });
});
