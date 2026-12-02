import { afterEach, describe, expect, it } from "vitest";

import {
  cotacaoUsavel,
  definirCotacao,
  formatBrl,
  formatCusto,
  formatCustoRate,
  linhaDaCotacao,
  notaDaCotacao,
  textoEmReal,
} from "./custo-em-real";

const agora = new Date("2026-11-19T18:00:00Z");
const cot = { valor: 5.42, data: "2026-11-19" };

afterEach(() => definirCotacao(null));

describe("cotacaoUsavel", () => {
  it("aceita a PTAX de até 7 dias e recusa a velha ou quebrada", () => {
    expect(cotacaoUsavel(cot, agora)).toEqual(cot);
    expect(cotacaoUsavel({ valor: 5.4, data: "2026-11-10" }, agora)).toBeNull();
    expect(cotacaoUsavel({ valor: 0, data: "2026-11-19" }, agora)).toBeNull();
    expect(cotacaoUsavel({ valor: 5.4, data: "19/11" }, agora)).toBeNull();
    expect(cotacaoUsavel(null, agora)).toBeNull();
  });
});

describe("formatBrl", () => {
  it("reais em pt-BR, com milhar", () => {
    expect(formatBrl(6.05)).toBe("R$ 6,05");
    expect(formatBrl(1084)).toBe("R$ 1.084,00");
  });
  it("fração de centavo e zero", () => {
    expect(formatBrl(0.004)).toBe("R$ 0,004");
    expect(formatBrl(0.0001)).toBe("R$ 0,001");
    expect(formatBrl(0)).toBe("R$ 0,00");
    expect(formatBrl(null)).toBe("R$ 0,00");
    expect(formatBrl(-2.5)).toBe("-R$ 2,50");
  });
});

describe("formatCusto", () => {
  it("converte pela cotação e cai no dólar sem ela", () => {
    expect(formatCusto(1, cot)).toBe("R$ 5,42");
    expect(formatCusto(1, null)).toBe("US$ 1,00");
  });
  it("usa a cotação do app quando não recebe uma", () => {
    expect(formatCusto(2)).toBe("US$ 2,00");
    definirCotacao({ valor: 5.42, data: new Date().toISOString().slice(0, 10) });
    expect(formatCusto(2)).toBe("R$ 10,84");
  });
  it("preço por segundo", () => {
    expect(formatCustoRate(0.036, cot)).toBe("R$ 0,195/s");
    expect(formatCustoRate(0.036, null)).toBe("US$ 0,036/s");
  });
});

describe("nota e linha da cotação", () => {
  it("diz de quando é, ou que está em dólar", () => {
    expect(notaDaCotacao(cot)).toBe("cotação de 19/11");
    expect(notaDaCotacao(null)).toBe("sem a cotação do dólar de hoje, valor em dólar");
    expect(linhaDaCotacao(cot)).toBe("Dólar a R$ 5,42, cotação do Banco Central de 19/11");
  });
});

describe("textoEmReal", () => {
  it("troca o preço em dólar do texto fixo", () => {
    expect(textoEmReal("US$ 0,157/s em 720p", cot)).toBe("R$ 0,851/s em 720p");
    expect(textoEmReal("cerca de US$ 0,003 do seu saldo", cot)).toBe(
      "cerca de R$ 0,02 do seu saldo",
    );
    expect(textoEmReal("US$ 1.200,50 no mês", cot)).toBe("R$ 6.506,71 no mês");
    expect(textoEmReal("US$ 1200,00 no mês", cot)).toBe("R$ 6.504,00 no mês");
  });
  it("sem cotação, o texto volta igual", () => {
    expect(textoEmReal("US$ 0,157/s", null)).toBe("US$ 0,157/s");
  });
});
