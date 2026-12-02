// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useUmaVezPorMudanca } from "./use-uma-vez-por-mudanca";

// A página da peça piscava (23/11/2026): cada cópia do código P-XXXX rasterizava
// os 8 slides de novo. Aqui a contagem de chamadas prova que não há repetição.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let chamar: () => void = () => undefined;

function Sonda({ tarefa, assinatura }: { tarefa: () => Promise<unknown>; assinatura: string }) {
  chamar = useUmaVezPorMudanca(tarefa, assinatura);
  return null;
}

function SondaComValidade({
  tarefa,
  assinatura,
  vale,
}: {
  tarefa: () => Promise<unknown>;
  assinatura: string;
  vale: boolean;
}) {
  chamar = useUmaVezPorMudanca(tarefa, assinatura, vale);
  return null;
}

async function montar(tarefa: () => Promise<unknown>, assinatura: string) {
  await act(async () => root.render(createElement(Sonda, { tarefa, assinatura })));
}

const esvaziar = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

beforeEach(() => {
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
});

describe("useUmaVezPorMudanca", () => {
  it("cópias repetidas com a arte igual: uma rasterização só", async () => {
    const tarefa = vi.fn(() => Promise.resolve());
    await montar(tarefa, "deck-a");
    for (let i = 0; i < 5; i++) {
      chamar();
      await esvaziar();
    }
    // re-render com uma função nova (como a página faz a cada render) não conta como mudança
    await montar(() => tarefa(), "deck-a");
    chamar();
    await esvaziar();
    expect(tarefa).toHaveBeenCalledTimes(1);
  });

  it("cliques enquanto a primeira ainda corre não empilham", async () => {
    let terminar: () => void = () => undefined;
    const tarefa = vi.fn(() => new Promise<void>((r) => (terminar = r)));
    await montar(tarefa, "deck-a");
    chamar();
    chamar();
    chamar();
    expect(tarefa).toHaveBeenCalledTimes(1);
    await act(async () => terminar());
    await esvaziar();
    chamar();
    expect(tarefa).toHaveBeenCalledTimes(1);
  });

  it("o deck mudou durante a rodada e a pessoa copiou: roda uma vez no fim, com o deck novo", async () => {
    const terminar: Array<() => void> = [];
    const vistas: string[] = [];
    const tarefaDe = (deck: string) => () => {
      vistas.push(deck);
      return new Promise<void>((r) => terminar.push(r));
    };
    await montar(tarefaDe("a"), "deck-a");
    chamar();
    await montar(tarefaDe("b"), "deck-b");
    chamar();
    chamar();
    expect(vistas).toEqual(["a"]);
    await act(async () => terminar[0]());
    await esvaziar();
    expect(vistas).toEqual(["a", "b"]);
    await act(async () => terminar[1]());
    await esvaziar();
    chamar();
    await esvaziar();
    expect(vistas).toEqual(["a", "b"]);
  });

  it("o resultado salvo sumiu (servidor apagou as artes): a próxima cópia salva de novo", async () => {
    const tarefa = vi.fn(() => Promise.resolve());
    const com = (vale: boolean) =>
      act(async () =>
        root.render(createElement(SondaComValidade, { tarefa, assinatura: "deck-a", vale })),
      );
    await com(false);
    chamar();
    await esvaziar();
    await com(true);
    // a releitura traz as artes: copiar de novo não refaz
    chamar();
    await esvaziar();
    expect(tarefa).toHaveBeenCalledTimes(1);
    // Desfazer devolveu o deck ao mesmo estado, mas a arte do slide saiu
    await com(false);
    chamar();
    await esvaziar();
    expect(tarefa).toHaveBeenCalledTimes(2);
  });

  it("cliques durante a rodada sem arte salva ainda: uma rasterização só", async () => {
    let terminar: () => void = () => undefined;
    const tarefa = vi.fn(() => new Promise<void>((r) => (terminar = r)));
    await act(async () =>
      root.render(createElement(SondaComValidade, { tarefa, assinatura: "deck-a", vale: false })),
    );
    chamar();
    chamar();
    await act(async () => terminar());
    await esvaziar();
    expect(tarefa).toHaveBeenCalledTimes(1);
  });

  it("o deck mudou de verdade: roda de novo, uma vez", async () => {
    const tarefa = vi.fn(() => Promise.resolve());
    await montar(tarefa, "deck-a");
    chamar();
    await esvaziar();
    await montar(tarefa, "deck-b");
    chamar();
    await esvaziar();
    chamar();
    await esvaziar();
    expect(tarefa).toHaveBeenCalledTimes(2);
  });

  it("falhou: a próxima cópia tenta de novo", async () => {
    const tarefa = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("fotos rodando"))
      .mockResolvedValue(undefined);
    await montar(tarefa, "deck-a");
    chamar();
    await esvaziar();
    chamar();
    await esvaziar();
    chamar();
    await esvaziar();
    expect(tarefa).toHaveBeenCalledTimes(2);
  });
});
