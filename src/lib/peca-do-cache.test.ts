import { describe, expect, it } from "vitest";

import { pecaVemDoCache } from "./peca-do-cache";

describe("pecaVemDoCache", () => {
  it("peça guardada de antes, leitura de agora a caminho: não pinta", () => {
    expect(
      pecaVemDoCache({ data: { id: "p" }, isFetching: true, isFetchedAfterMount: false }),
    ).toBe(true);
  });
  it("a leitura de agora chegou: pinta, inclusive nas releituras do Realtime", () => {
    expect(
      pecaVemDoCache({ data: { id: "p" }, isFetching: false, isFetchedAfterMount: true }),
    ).toBe(false);
    expect(pecaVemDoCache({ data: { id: "p" }, isFetching: true, isFetchedAfterMount: true })).toBe(
      false,
    );
  });
  it("sem nada guardado: é o carregamento comum (isLoading), não este caso", () => {
    expect(pecaVemDoCache({ data: undefined, isFetching: true, isFetchedAfterMount: false })).toBe(
      false,
    );
  });
  it("sem leitura andando (consulta desligada): mostra o que tem", () => {
    expect(
      pecaVemDoCache({ data: { id: "p" }, isFetching: false, isFetchedAfterMount: false }),
    ).toBe(false);
  });
});
