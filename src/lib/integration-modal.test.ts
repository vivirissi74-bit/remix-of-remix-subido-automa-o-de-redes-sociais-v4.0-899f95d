import { describe, expect, it, vi } from "vitest";

import {
  notificarConexaoConcluida,
  openIntegration,
  subscribeConexaoConcluida,
  subscribeIntegrationModal,
} from "./integration-modal";

describe("conexão concluída", () => {
  it("avisa quem assina, com o id conectado", () => {
    const fn = vi.fn();
    const sair = subscribeConexaoConcluida(fn);
    notificarConexaoConcluida("zernio");
    expect(fn).toHaveBeenCalledWith("zernio");
    sair();
  });

  it("quem saiu não é mais avisado", () => {
    const fn = vi.fn();
    const sair = subscribeConexaoConcluida(fn);
    sair();
    notificarConexaoConcluida("zernio");
    expect(fn).not.toHaveBeenCalled();
  });

  it("é um canal à parte do abrir o modal", () => {
    const abrir = vi.fn();
    const concluiu = vi.fn();
    const sairAbrir = subscribeIntegrationModal(abrir);
    const sairConcluiu = subscribeConexaoConcluida(concluiu);
    openIntegration("treg");
    expect(abrir).toHaveBeenCalledWith("treg");
    expect(concluiu).not.toHaveBeenCalled();
    notificarConexaoConcluida("treg");
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(concluiu).toHaveBeenCalledWith("treg");
    sairAbrir();
    sairConcluiu();
  });

  it("um ouvinte que lança não aborta o aviso nem os outros", () => {
    const silencio = vi.spyOn(console, "error").mockImplementation(() => {});
    const depois = vi.fn();
    const sairQuebrado = subscribeConexaoConcluida(() => {
      throw new Error("quebrou");
    });
    const sairDepois = subscribeConexaoConcluida(depois);
    expect(() => notificarConexaoConcluida("zernio")).not.toThrow();
    expect(depois).toHaveBeenCalledWith("zernio");
    expect(silencio).toHaveBeenCalled();
    sairQuebrado();
    sairDepois();
    silencio.mockRestore();
  });

  it("quem sai no meio do aviso não atrapalha os outros", () => {
    const segundo = vi.fn();
    const sairPrimeiro = subscribeConexaoConcluida(() => sairPrimeiro());
    const sairSegundo = subscribeConexaoConcluida(segundo);
    notificarConexaoConcluida("heygen");
    expect(segundo).toHaveBeenCalledWith("heygen");
    sairSegundo();
  });
});
