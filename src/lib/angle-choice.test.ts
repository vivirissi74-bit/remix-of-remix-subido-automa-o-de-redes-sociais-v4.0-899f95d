import { describe, expect, it } from "vitest";

import { isAlreadyResumed, isAngleAlreadyChosen } from "./angle-choice";

describe("isAlreadyResumed", () => {
  const e = (status: number | undefined, message: string) =>
    Object.assign(new Error(message), { status });
  it("409 de geração já retomada é sucesso silencioso", () => {
    expect(isAlreadyResumed(e(409, "Esta geração já foi retomada. Acompanhe o andamento."))).toBe(
      true,
    );
  });
  it("outros erros continuam sendo erro", () => {
    expect(isAlreadyResumed(e(409, "Este ângulo já foi escolhido."))).toBe(false);
    expect(isAlreadyResumed(e(500, "Esta geração já foi retomada."))).toBe(false);
    expect(isAlreadyResumed(null)).toBe(false);
  });
});

const erro = (status: number | undefined, message: string) =>
  Object.assign(new Error(message), { status });

describe("isAngleAlreadyChosen", () => {
  it("409 de ângulo já reservado é sucesso silencioso", () => {
    expect(
      isAngleAlreadyChosen(erro(409, "Este ângulo já foi escolhido. Acompanhe o andamento.")),
    ).toBe(true);
  });
  it("outros 409 e outros erros continuam sendo erro", () => {
    expect(
      isAngleAlreadyChosen(erro(409, "Esta geração já terminou e não pode ser retomada.")),
    ).toBe(false);
    expect(isAngleAlreadyChosen(erro(500, "Este ângulo já foi escolhido."))).toBe(false);
    expect(isAngleAlreadyChosen(erro(undefined, "Falha"))).toBe(false);
    expect(isAngleAlreadyChosen(null)).toBe(false);
  });
});
