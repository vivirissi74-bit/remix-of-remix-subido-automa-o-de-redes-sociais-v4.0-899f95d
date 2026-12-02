import { isRedirect } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { Route as ContextoIndex } from "@/routes/_app/contexto/index";
import { Route as ContextoItem } from "@/routes/_app/contexto/$itemId";

// (d) O Contexto saiu (23/11/2026): as rotas antigas levam à Marca, sem página quebrada.

function destino(route: { options: { beforeLoad?: unknown } }): string | undefined {
  const beforeLoad = route.options.beforeLoad as (() => unknown) | undefined;
  try {
    beforeLoad?.();
  } catch (erro) {
    if (isRedirect(erro)) return (erro as { options: { to?: string } }).options.to;
    throw erro;
  }
  return undefined;
}

describe("rotas do Contexto", () => {
  it("/contexto e /contexto/$itemId redirecionam para /marca", () => {
    expect(destino(ContextoIndex)).toBe("/marca");
    expect(destino(ContextoItem)).toBe("/marca");
  });
});
