import { describe, expect, it, vi } from "vitest";

import {
  agruparReleitura,
  ehListaDeVideos,
  ehListaDoCriar,
  idDoEvento,
} from "./realtime-invalidate";

function relogioFalso() {
  const timers = new Map<number, () => void>();
  let proximo = 1;
  return {
    timers,
    setTimeout: (fn: () => void) => {
      const id = proximo++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id: unknown) => {
      timers.delete(id as number);
    },
    disparar: () => {
      const fns = [...timers.values()];
      timers.clear();
      fns.forEach((fn) => fn());
    },
  };
}

describe("agruparReleitura", () => {
  it("junta a rajada numa releitura só, no fim da janela", () => {
    const relogio = relogioFalso();
    const reler = vi.fn();
    const r = agruparReleitura(reler, 2000, relogio);
    r.pedir();
    r.pedir();
    r.pedir();
    expect(reler).not.toHaveBeenCalled();
    expect(relogio.timers.size).toBe(1);
    relogio.disparar();
    expect(reler).toHaveBeenCalledTimes(1);
  });

  it("depois da janela, o próximo evento abre outra", () => {
    const relogio = relogioFalso();
    const reler = vi.fn();
    const r = agruparReleitura(reler, 2000, relogio);
    r.pedir();
    relogio.disparar();
    r.pedir();
    relogio.disparar();
    expect(reler).toHaveBeenCalledTimes(2);
  });

  it("descarregar (desmontou) relê na hora o que estava pendente, uma vez só", () => {
    const relogio = relogioFalso();
    const reler = vi.fn();
    const r = agruparReleitura(reler, 2000, relogio);
    r.pedir();
    r.descarregar();
    expect(reler).toHaveBeenCalledTimes(1);
    relogio.disparar();
    expect(reler).toHaveBeenCalledTimes(1);
  });

  it("descarregar sem nada pendente não relê", () => {
    const relogio = relogioFalso();
    const reler = vi.fn();
    agruparReleitura(reler, 2000, relogio).descarregar();
    expect(reler).not.toHaveBeenCalled();
  });
});

describe("ehListaDeVideos", () => {
  it("pega as listas e deixa os itens de fora", () => {
    expect(ehListaDeVideos(["director-jobs"])).toBe(true);
    expect(ehListaDeVideos(["director-jobs", "ate", 60])).toBe(true);
    expect(ehListaDeVideos(["director-jobs", "ativas"])).toBe(true);
    expect(ehListaDeVideos(["director-jobs", "parados"])).toBe(true);
    expect(ehListaDeVideos(["director-jobs", "3f9a-uuid"])).toBe(false);
    expect(ehListaDeVideos(["jobs"])).toBe(false);
  });
});

describe("ehListaDoCriar", () => {
  it("pega jobs e peças, e não o job nem as peças de um job", () => {
    expect(ehListaDoCriar(["jobs"])).toBe(true);
    expect(ehListaDoCriar(["pieces", { status: "draft" }])).toBe(true);
    expect(ehListaDoCriar(["pieces", "status-por-job", ["a"]])).toBe(true);
    expect(ehListaDoCriar(["job", "a"])).toBe(false);
    expect(ehListaDoCriar(["job-pieces", "a"])).toBe(false);
  });
});

describe("idDoEvento", () => {
  it("lê o id (ou outra coluna) da linha nova", () => {
    expect(idDoEvento({ new: { id: "a" } })).toBe("a");
    expect(idDoEvento({ new: { job_id: "j" } }, "job_id")).toBe("j");
    expect(idDoEvento({ new: {} })).toBeNull();
    expect(idDoEvento({})).toBeNull();
    expect(idDoEvento({ new: { id: "" } })).toBeNull();
  });
});
