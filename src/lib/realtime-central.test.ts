import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const canais: { nome: string; tabelas: string[]; removido: boolean }[] = [];

vi.mock("@/integrations/supabase/client", () => {
  return {
    supabase: {
      channel: (nome: string) => {
        const registro = { nome, tabelas: [] as string[], removido: false };
        canais.push(registro);
        const canal = {
          registro,
          on: (_tipo: string, filtro: { table: string }) => {
            registro.tabelas.push(filtro.table);
            return canal;
          },
          subscribe: () => canal,
        };
        return canal;
      },
      removeChannel: (canal: { registro: { removido: boolean } }) => {
        canal.registro.removido = true;
        return Promise.resolve();
      },
    },
  };
});

const { ouvirTabela, tabelasAgora } = await import("./realtime-central");
const { definirFonte, zerarTrabalho } = await import("./trabalho-ativo");

const vivos = () => canais.filter((c) => !c.removido);
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  zerarTrabalho();
  canais.length = 0;
});
afterEach(() => zerarTrabalho());

describe("canal único do Realtime", () => {
  it("sem trabalho, nenhuma assinatura mesmo com telas ouvindo", async () => {
    const parar = ouvirTabela("generation_jobs", "*", () => {});
    await flush();
    expect(tabelasAgora()).toEqual([]);
    expect(vivos()).toHaveLength(0);
    parar();
  });

  it("com trabalho, um canal só, uma assinatura por tabela (sem repetir)", async () => {
    const a = ouvirTabela("generation_jobs", "*", () => {});
    const b = ouvirTabela("generation_jobs", "UPDATE", () => {});
    const c = ouvirTabela("director_jobs", "*", () => {});
    definirFonte("teste", true);
    await flush();
    expect(vivos()).toHaveLength(1);
    expect(vivos()[0].tabelas).toEqual(["director_jobs", "generation_jobs"]);
    a();
    b();
    c();
    await flush();
    expect(vivos()).toHaveLength(0);
  });

  it("ouvinte 'sempre' (item aberto) liga só a tabela dele sem trabalho", async () => {
    const parar = ouvirTabela("content_pieces", "UPDATE", () => {}, { sempre: true });
    const outro = ouvirTabela("director_jobs", "*", () => {});
    await flush();
    expect(vivos()).toHaveLength(1);
    expect(vivos()[0].tabelas).toEqual(["content_pieces"]);
    parar();
    outro();
  });
});
