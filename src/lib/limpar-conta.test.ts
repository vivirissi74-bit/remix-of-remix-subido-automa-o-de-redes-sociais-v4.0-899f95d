import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { CREATE_JOB_STORAGE_KEY } from "@/components/criar/create-job-storage";
import { ASSISTANT_HISTORY_PREFIX } from "@/lib/assistant-request";
import { CREATE_REQUEST_STORAGE_KEY } from "@/lib/create-retry";
import { chaveDoAdmin, contaLiberada, liberarConta } from "@/lib/guarda-do-app";

import { conferirContaDoNavegador, limparDadosDaConta, ULTIMA_CONTA_KEY } from "./limpar-conta";

function memoria(inicial: Record<string, string>) {
  const dados = new Map(Object.entries(inicial));
  return {
    dados,
    get length() {
      return dados.size;
    },
    key: (i: number) => [...dados.keys()][i] ?? null,
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => void dados.set(k, v),
    removeItem: (k: string) => void dados.delete(k),
  };
}

describe("limpar os dados da conta ao sair ou trocar de conta", () => {
  it("apaga o que é da pessoa e mantém o que é da aba ou da instância", () => {
    const qc = new QueryClient();
    qc.setQueryData(chaveDoAdmin("a"), true);
    qc.setQueryData(["members"], [{ userId: "a" }]);
    liberarConta("a");
    const local = memoria({
      [CREATE_JOB_STORAGE_KEY]: "job-de-a",
      [CREATE_REQUEST_STORAGE_KEY]: "{}",
      "ce-setup-job": "onboarding",
      "ce-browser-notify": "1",
    });
    const sessao = memoria({ [`${ASSISTANT_HISTORY_PREFIX}.a`]: "[]", outro: "x" });

    limparDadosDaConta(qc, { local, sessao });

    expect(qc.getQueryData(chaveDoAdmin("a"))).toBeUndefined();
    expect(qc.getQueryData(["members"])).toBeUndefined();
    expect(contaLiberada("a")).toBe(false);
    expect(local.dados.has(CREATE_JOB_STORAGE_KEY)).toBe(false);
    expect(local.dados.has(CREATE_REQUEST_STORAGE_KEY)).toBe(false);
    expect(local.dados.get("ce-setup-job")).toBe("onboarding");
    expect(local.dados.get("ce-browser-notify")).toBe("1");
    expect(sessao.dados.has(`${ASSISTANT_HISTORY_PREFIX}.a`)).toBe(false);
    expect(sessao.dados.get("outro")).toBe("x");
  });
});

describe("outra conta entra depois de a aba fechar sem Sair", () => {
  it("apaga o que a anterior deixou e guarda a nova", () => {
    const local = memoria({
      [ULTIMA_CONTA_KEY]: "a",
      [CREATE_JOB_STORAGE_KEY]: "job-de-a",
      "ce-setup-job": "x",
    });
    conferirContaDoNavegador("b", local);
    expect(local.dados.has(CREATE_JOB_STORAGE_KEY)).toBe(false);
    expect(local.dados.get("ce-setup-job")).toBe("x");
    expect(local.dados.get(ULTIMA_CONTA_KEY)).toBe("b");
  });

  it("a mesma conta mantém a criação em andamento", () => {
    const local = memoria({ [ULTIMA_CONTA_KEY]: "a", [CREATE_JOB_STORAGE_KEY]: "job-de-a" });
    conferirContaDoNavegador("a", local);
    expect(local.dados.get(CREATE_JOB_STORAGE_KEY)).toBe("job-de-a");
  });
});
