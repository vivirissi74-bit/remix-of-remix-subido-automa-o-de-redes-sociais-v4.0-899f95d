import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  adminConfirmado,
  chaveDoAdmin,
  contaLiberada,
  esquecerLiberacao,
  ADMIN_VALE_MS,
  LIBERACAO_VALE_MS,
  liberacaoVencida,
  liberarConta,
  revalidarLiberacao,
} from "./guarda-do-app";

afterEach(() => esquecerLiberacao());

describe("guarda da área logada", () => {
  it("sem liberação, confere no banco", () => {
    expect(contaLiberada("a", 0)).toBe(false);
  });

  it("liberada, a troca de tela não lê o banco até o prazo", () => {
    liberarConta("a", 1000);
    expect(contaLiberada("a", 1000 + LIBERACAO_VALE_MS - 1)).toBe(true);
    expect(contaLiberada("a", 1000 + LIBERACAO_VALE_MS)).toBe(false);
  });

  it("vencida: a troca segue e a conferência vai para segundo plano", () => {
    liberarConta("a", 0);
    expect(liberacaoVencida("a", LIBERACAO_VALE_MS - 1)).toBe(false);
    expect(liberacaoVencida("a", LIBERACAO_VALE_MS)).toBe(true);
    expect(liberacaoVencida("b", LIBERACAO_VALE_MS)).toBe(false);
  });

  it("resposta antiga não desfaz um 'recomeçar' feito no meio da releitura", async () => {
    liberarConta("a", 0);
    let responder: (v: { unknown: boolean; liberada: boolean }) => void = () => {};
    const releitura = revalidarLiberacao("a", () => new Promise((r) => (responder = r)));
    esquecerLiberacao(); // recomeçar a configuração
    responder({ unknown: false, liberada: true });
    await releitura;
    expect(contaLiberada("a")).toBe(false);
  });

  it("releitura que diz 'sem o mínimo' esquece a liberação", async () => {
    liberarConta("a", 0);
    await revalidarLiberacao("a", async () => ({ unknown: false, liberada: false }));
    expect(contaLiberada("a", 1)).toBe(false);
  });

  it("vale só para a conta liberada", () => {
    liberarConta("a", 0);
    expect(contaLiberada("b", 1)).toBe(false);
  });

  it("recomeçar a configuração esquece a liberação", () => {
    liberarConta("a", 0);
    esquecerLiberacao();
    expect(contaLiberada("a", 1)).toBe(false);
  });
});

describe("guarda de rota de admin", () => {
  it("papel de admin já lido pelo menu: não lê de novo", async () => {
    const qc = new QueryClient();
    qc.setQueryData(chaveDoAdmin("a"), true);
    const ler = vi.fn(async () => false);
    expect(await adminConfirmado(qc, "a", ler)).toBe(true);
    expect(ler).not.toHaveBeenCalled();
  });

  it("sem cache ou com 'não é admin', lê e guarda", async () => {
    const qc = new QueryClient();
    qc.setQueryData(chaveDoAdmin("a"), false);
    const ler = vi.fn(async () => true);
    expect(await adminConfirmado(qc, "a", ler)).toBe(true);
    expect(ler).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(chaveDoAdmin("a"))).toBe(true);
  });

  it("'é admin' guardado vence no prazo e lê de novo (admin rebaixado)", async () => {
    const qc = new QueryClient();
    qc.setQueryData(chaveDoAdmin("a"), true, { updatedAt: 1000 });
    const ler = vi.fn(async () => false);
    expect(await adminConfirmado(qc, "a", ler, 1000 + ADMIN_VALE_MS - 1)).toBe(true);
    expect(ler).not.toHaveBeenCalled();
    expect(await adminConfirmado(qc, "a", ler, 1000 + ADMIN_VALE_MS)).toBe(false);
    expect(ler).toHaveBeenCalledWith("a");
  });

  it("o papel de uma conta não serve a outra", async () => {
    const qc = new QueryClient();
    qc.setQueryData(chaveDoAdmin("a"), true);
    const ler = vi.fn(async () => false);
    expect(await adminConfirmado(qc, "b", ler)).toBe(false);
    expect(ler).toHaveBeenCalledWith("b");
  });

  it("'não é admin' não vai para o cache do menu", async () => {
    const qc = new QueryClient();
    expect(await adminConfirmado(qc, "a", async () => false)).toBe(false);
    expect(qc.getQueryData(chaveDoAdmin("a"))).toBeUndefined();
  });
});
