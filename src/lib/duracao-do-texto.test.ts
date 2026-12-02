import { describe, expect, it } from "vitest";

import { duracaoDoTexto, tempoDoVideoNoTexto } from "./duracao-do-texto";

describe("duracaoDoTexto", () => {
  it("lê segundos escritos de vários jeitos", () => {
    expect(duracaoDoTexto("um Reel de 30 s mostrando o banho")).toBe(30);
    expect(duracaoDoTexto("Reel de 45s sobre adaptação")).toBe(45);
    expect(duracaoDoTexto("vídeo de 20 segundos")).toBe(20);
    expect(duracaoDoTexto("vídeo de 12 seg")).toBe(12);
  });

  it("lê minutos e minuto com segundos", () => {
    expect(duracaoDoTexto("um vídeo de 1 minuto")).toBe(60);
    expect(duracaoDoTexto("2 minutos explicando")).toBe(120);
    expect(duracaoDoTexto("1min30 de vídeo")).toBe(90);
    expect(duracaoDoTexto("1 minuto e 30 segundos")).toBe(90);
    expect(duracaoDoTexto("1,5 min")).toBe(90);
  });

  it("sem tempo escrito: null (vale a sugestão)", () => {
    expect(duracaoDoTexto("mostre o banho sem estresse para cães ansiosos")).toBeNull();
    expect(duracaoDoTexto("")).toBeNull();
    // número que não é tempo não vira duração
    expect(duracaoDoTexto("92% dos tutores voltam")).toBeNull();
    expect(duracaoDoTexto("3 sinais de medo")).toBeNull();
  });

  it("o primeiro tempo do texto manda", () => {
    expect(duracaoDoTexto("Reel de 30 s com 3 cenas de 10 s")).toBe(30);
  });
});

describe("tempoDoVideoNoTexto", () => {
  it("lê o tempo do vídeo", () => {
    expect(tempoDoVideoNoTexto("Comercial de EXATOS 10 segundos para Reels")).toBe(10);
    expect(tempoDoVideoNoTexto("um vídeo de 15 s")).toBe(15);
    expect(tempoDoVideoNoTexto("vídeo de 1 minuto")).toBe(60);
    expect(tempoDoVideoNoTexto("cenas de 5 s, comercial de 12 segundos")).toBe(12);
    expect(tempoDoVideoNoTexto("Reels de 30s")).toBe(30);
    expect(tempoDoVideoNoTexto("vídeo de 15s")).toBe(15);
    expect(tempoDoVideoNoTexto("Reels de 30s com 3 cenas de 10 s")).toBe(30);
    expect(tempoDoVideoNoTexto("Comercial de 1 minuto e 30 segundos")).toBe(90);
    expect(tempoDoVideoNoTexto("vídeo de 1min30")).toBe(90);
    expect(tempoDoVideoNoTexto("gancho de 10 s, vídeo de 30 s")).toBe(30);
    expect(tempoDoVideoNoTexto("vídeo de 15 segundos com 3 cenas de 5 s")).toBe(15);
  });
  it("ignora tempo de cena, faixa de roteiro, m:ss e década", () => {
    expect(tempoDoVideoNoTexto("3 cenas de 10 s cada")).toBeNull();
    expect(tempoDoVideoNoTexto("10 s por cena")).toBeNull();
    expect(tempoDoVideoNoTexto("0–8s — GANCHO")).toBeNull();
    expect(tempoDoVideoNoTexto("1:30 min de vídeo")).toBeNull();
    expect(tempoDoVideoNoTexto("estética anos 80s")).toBeNull();
    expect(tempoDoVideoNoTexto("formato 9:16, R$ 15,90")).toBeNull();
    expect(tempoDoVideoNoTexto("de 0 a 3 s gancho, de 8 a 15 s oferta")).toBeNull();
    expect(tempoDoVideoNoTexto("nos primeiros 10 segundos mostre o produto")).toBeNull();
    expect(tempoDoVideoNoTexto("cena 1 (10 s): gancho")).toBeNull();
    expect(tempoDoVideoNoTexto("cena final de 10 s")).toBeNull();
    expect(tempoDoVideoNoTexto("3 takes de 10 s")).toBeNull();
    expect(tempoDoVideoNoTexto("cada cena com 10 s")).toBeNull();
    expect(tempoDoVideoNoTexto("promoção válida por 48 horas, frete acima de R$ 99")).toBeNull();
    expect(tempoDoVideoNoTexto("década de 90s")).toBeNull();
  });
});
