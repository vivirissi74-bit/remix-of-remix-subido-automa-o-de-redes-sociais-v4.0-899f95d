import { describe, expect, it } from "vitest";

import {
  ASSISTANT_HISTORY_PREFIX,
  CHAVE_ESCONDIDA,
  mascararChaves,
  assistantHistoryKey,
  clearAssistantHistory,
  readAssistantHistory,
  requestAssistant,
  writeAssistantHistory,
} from "./assistant-request";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

describe("histórico do assistente por pessoa", () => {
  it("cada pessoa lê só a própria conversa", () => {
    const storage = memoryStorage();
    writeAssistantHistory(storage, "admin-1", [{ content: "chaves e custos" }], 40);
    expect(readAssistantHistory(storage, "admin-1")).toEqual([{ content: "chaves e custos" }]);
    expect(readAssistantHistory(storage, "usuario-2")).toEqual([]);
  });

  it("sem pessoa logada não lê nem grava", () => {
    const storage = memoryStorage();
    writeAssistantHistory(storage, null, [{ content: "x" }], 40);
    expect(storage.data.size).toBe(0);
    expect(readAssistantHistory(storage, null)).toEqual([]);
  });

  it("a chave antiga, sem pessoa, nunca é lida", () => {
    const storage = memoryStorage({
      [ASSISTANT_HISTORY_PREFIX]: JSON.stringify([{ content: "conversa de outra pessoa" }]),
    });
    expect(readAssistantHistory(storage, "usuario-2")).toEqual([]);
  });

  it("guarda só as últimas mensagens e ignora lixo", () => {
    const storage = memoryStorage();
    writeAssistantHistory(storage, "u", [1, 2, 3, 4, 5], 2);
    expect(readAssistantHistory(storage, "u")).toEqual([4, 5]);
    storage.setItem(assistantHistoryKey("u"), "{quebrado");
    expect(readAssistantHistory(storage, "u")).toEqual([]);
  });

  it("o Sair apaga a conversa de todos e a chave antiga, e mais nada", () => {
    const storage = memoryStorage({
      [ASSISTANT_HISTORY_PREFIX]: "[]",
      [assistantHistoryKey("admin-1")]: "[]",
      [assistantHistoryKey("usuario-2")]: "[]",
      "ce-outra-coisa": "fica",
    });
    clearAssistantHistory(storage);
    expect([...storage.data.keys()]).toEqual(["ce-outra-coisa"]);
  });
});

describe("assistant session boundary", () => {
  it("does not request protected account state without a session", async () => {
    let requests = 0;

    const result = await requestAssistant(
      { action: "estado" },
      {
        getAccessToken: async () => null,
        invoke: async () => {
          requests += 1;
          return { data: {}, error: null };
        },
      },
    );

    expect(result).toEqual({ status: "signed_out" });
    expect(requests).toBe(0);
  });

  it("sends the current session bearer with authenticated requests", async () => {
    const result = await requestAssistant(
      { action: "estado" },
      {
        getAccessToken: async () => "test-session-token",
        invoke: async ({ headers }) => ({ data: headers.Authorization, error: null }),
      },
    );

    expect(result).toEqual({ status: "completed", data: "Bearer test-session-token", error: null });
  });
});

describe("mascararChaves", () => {
  it("esconde chaves dos provedores do app", () => {
    for (const chave of [
      "sk-proj-abcdefghijklmnop1234",
      "sk-ant-api03-abcdefghijklmnopqrst",
      "r8_abcdefghijklmnopqrstuvwx",
      "xai-abcdefghijklmnopqrstuvwx",
      "AIzaSyA1234567890abcdefghijklmnopqrstu",
      "0123456789abcdef0123456789abcdef",
      "sk_0123456789abcdef0123456789abcdef0123456789abcdef",
      "sk_V2_hgu_abcdefghijklmnopqrstuv",
      "tvly-abcdefghijklmnopqrstuv",
      "fc-abcdefghijklmnopqrstuv",
      "apify_api_abcdefghijklmnopqrstuv",
    ]) {
      expect(mascararChaves(`minha chave é ${chave}, ok?`)).toBe(
        `minha chave é ${CHAVE_ESCONDIDA}, ok?`,
      );
    }
  });

  it("não mexe em texto comum", () => {
    const texto = "Como conecto a OpenAI? Quero um carrossel de 7 slides sobre sk-ills.";
    expect(mascararChaves(texto)).toBe(texto);
  });
});
