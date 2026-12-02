import { describe, expect, it } from "vitest";

import { dicaDaFalaMedida } from "@/components/video/linha/fala-medida";
import { impedimento } from "@/lib/linha-do-tempo";

describe("frase da fala já narrada", () => {
  it("diz o mesmo que a trava com a medida: não cabe quando passa da cena", () => {
    expect(dicaDaFalaMedida(6.2, 5)).toBe("A fala narrada tem 6,2 s: não cabe nos 5 s da cena.");
    expect(dicaDaFalaMedida(4.8, 5)).toBe(
      "A fala narrada tem 4,8 s. Cabe nos 5 s da cena, e a narração já feita é aproveitada.",
    );
    expect(dicaDaFalaMedida(5, 5)).toContain("Cabe nos 5 s");
  });

  it("bate com a trava que recebe a mesma medida", () => {
    const modelo = {
      id: "m",
      nome: "M",
      provedor: "replicate" as const,
      duracoes: [5, 8],
      usd_por_segundo: 0.1,
      aceita_imagem: true,
      aceita_so_texto: true,
      aceita_pessoas: true,
      conectado: true,
    };
    const pedido = {
      modelo_id: "m",
      pedido: "Um cachorro corre na praia.",
      seg: 5,
      resolucao: "720p",
      inicio: "texto" as const,
      fala: "Oi, tudo bem?",
      legenda: true,
      pessoas: false,
    };
    const trava = impedimento(pedido, modelo, { formato: "9:16", numero: 1, fala_s: 6.2 });
    expect(trava?.codigo).toBe("fala_maior_que_a_cena");
    expect(dicaDaFalaMedida(6.2, 5)).toContain("não cabe");
    expect(impedimento(pedido, modelo, { formato: "9:16", numero: 1, fala_s: 4.8 })).toBeNull();
    expect(dicaDaFalaMedida(4.8, 5)).toContain("Cabe");
  });
});
