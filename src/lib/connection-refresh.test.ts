import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import {
  CONNECTION_QUERY_KEYS,
  CONNECTION_REFRESH_MIN_MS,
  invalidateConnectionQueries,
  shouldRefreshConnections,
} from "@/hooks/use-connection-refresh";
import { desempenhoKeys } from "@/queries/desempenho";
import type { PerfilLinkedin } from "@/lib/zernio-analytics";

describe("releitura das conexões ao voltar para a aba", () => {
  it("cobre chaves, Higgsfield, conector do Claude e contas", () => {
    const keys = CONNECTION_QUERY_KEYS.map((key) => key.join("/"));
    expect(keys).toEqual(
      expect.arrayContaining([
        "secrets/status",
        // chave de IA recusada pelo provedor ("Chave expirada" no lugar de "Conectado")
        "chave-recusada",
        "higgsfield",
        "mcp-tokens",
        "claude-conectado",
        "zernio-accounts",
        "provider-credits",
        "heygen/probe",
        "eleven-clone-check",
        "app-settings/zernio",
        "app-settings/zernio_account_formats",
        // o perfil do LinkedIn no Desempenho: reconectou noutra aba, a tela relê
        "zernio-analytics/linkedin-aggregate",
      ]),
    );
  });

  it("a chave do perfil do LinkedIn é o prefixo da consulta do Desempenho", () => {
    const prefixo = desempenhoKeys.perfilLinkedinTodos().join("/");
    expect(CONNECTION_QUERY_KEYS.map((key) => key.join("/"))).toContain(prefixo);
    const consulta = desempenhoKeys.perfilLinkedin({ fromDate: "a", toDate: "b" }, "li");
    expect(consulta.slice(0, 2).join("/")).toBe(prefixo);
  });

  it("uma ação de conexão relê todas as chaves de uma vez", () => {
    const seen: string[] = [];
    const client = {
      invalidateQueries: ({ queryKey }: { queryKey: readonly string[] }) => {
        seen.push(queryKey.join("/"));
        return Promise.resolve();
      },
    };
    invalidateConnectionQueries(client as never);
    expect(seen).toEqual(CONNECTION_QUERY_KEYS.map((key) => key.join("/")));
  });

  it("voltar à aba relê o perfil do LinkedIn só quando ele ainda não serve", () => {
    const qc = new QueryClient();
    const periodo = { fromDate: "2026-10-01", toDate: "2026-12-01" };
    const comNumeros = desempenhoKeys.perfilLinkedin(periodo, "li_ok");
    const pedeReconectar = desempenhoKeys.perfilLinkedin(periodo, "li_reconnect");
    const semResposta = desempenhoKeys.perfilLinkedin(periodo, "li_vazio");
    const perfil: PerfilLinkedin = { estado: "perfil", daily: [] };
    const reconnect: PerfilLinkedin = { estado: "reconnect" };
    qc.setQueryData(comNumeros, perfil);
    qc.setQueryData(pedeReconectar, reconnect);
    qc.getQueryCache().build(qc, { queryKey: semResposta });
    invalidateConnectionQueries(qc);
    const invalida = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated;
    // com os números na tela, não gasta a cota de leituras
    expect(invalida(comNumeros)).toBe(false);
    expect(invalida(pedeReconectar)).toBe(true);
    expect(invalida(semResposta)).toBe(true);
  });

  it("não relê duas vezes no mesmo instante (foco + visibilidade)", () => {
    expect(shouldRefreshConnections(0, 10_000)).toBe(true);
    expect(shouldRefreshConnections(10_000, 10_000 + CONNECTION_REFRESH_MIN_MS - 1)).toBe(false);
    expect(shouldRefreshConnections(10_000, 10_000 + CONNECTION_REFRESH_MIN_MS)).toBe(true);
  });
});
