import { describe, expect, it } from "vitest";

import {
  leituraDoInstagram,
  leituraDoLinkedin,
  leituraDoTiktok,
  lerMetricas,
  periodoDaConta,
  redeDaLeitura,
  seguidoresDoTiktok,
  tipoDoErro,
} from "@/lib/insights-da-conta";

const NOW = new Date(2026, 10, 30, 12, 0, 0);

describe("período da leitura da conta", () => {
  it("os últimos n dias com hoje; acima do teto, os mais recentes", () => {
    expect(periodoDaConta(30, 90, NOW)).toEqual({
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
      dias: 30,
    });
    expect(periodoDaConta(365, 90, NOW)).toEqual({
      fromDate: "2026-09-02",
      toDate: "2026-11-30",
      dias: 90,
    });
    expect(periodoDaConta(90, 89, NOW).dias).toBe(89);
  });

  it("só Instagram, TikTok e LinkedIn têm leitura da conta", () => {
    expect(redeDaLeitura("Instagram")).toBe("instagram");
    expect(redeDaLeitura("tiktok")).toBe("tiktok");
    expect(redeDaLeitura("linkedin")).toBe("linkedin");
    expect(redeDaLeitura("facebook")).toBeNull();
    expect(redeDaLeitura(null)).toBeNull();
  });
});

describe("resposta dos números da conta", () => {
  it("totais, série por dia e o que a rede não liberou", () => {
    const m = lerMetricas(
      {
        success: true,
        metricType: "time_series",
        metrics: {
          reach: {
            total: 12,
            values: [
              { date: "2026-11-27", value: 4 },
              { date: "2026-11-26", value: 3 },
            ],
          },
          views: { total: 40 },
        },
        unavailableMetrics: [{ metric: "profile_views", reason: "scope" }],
      },
      NOW,
    );
    expect(m.totais).toEqual({ reach: 12, views: 40 });
    expect(m.porDia.reach).toEqual([
      { date: "2026-11-26", value: 3 },
      { date: "2026-11-27", value: 4 },
    ]);
    expect(m.indisponiveis).toEqual(["profile_views"]);
  });

  it("0 de hoje ou de ontem é número que ainda não chegou, não zero", () => {
    const m = lerMetricas(
      {
        metrics: {
          reach: {
            values: [
              { date: "2026-11-28", value: 0 },
              { date: "2026-11-29", value: 0 },
              { date: "2026-11-30", value: 0 },
            ],
          },
        },
      },
      NOW,
    );
    expect(m.porDia.reach).toEqual([{ date: "2026-11-28", value: 0 }]);
  });

  it("Instagram: contas alcançadas do total, não a soma dos dias", () => {
    const periodo = periodoDaConta(30, 90, NOW);
    const l = leituraDoInstagram(
      {
        metrics: {
          reach: {
            values: [
              { date: "2026-10-31", value: 9 },
              { date: "2026-11-20", value: 7 },
              { date: "2026-11-21", value: 8 },
            ],
          },
        },
      },
      { metrics: { reach: { total: 12 }, accounts_engaged: { total: 3 } } },
      periodo,
      false,
      NOW,
    );
    expect(l).toEqual({
      rede: "instagram",
      estado: "ok",
      alcance: 12,
      engajadas: 3,
      interacoes: null,
      // o dia fora do período fica de fora
      alcancePorDia: [
        { date: "2026-11-20", value: 7 },
        { date: "2026-11-21", value: 8 },
      ],
      dias: 30,
      encurtado: false,
    });
  });

  it("TikTok: visualizações somadas por dia e seguidores por dia", () => {
    const periodo = periodoDaConta(7, 89, NOW);
    const l = leituraDoTiktok(
      {
        metrics: {
          video_views: {
            values: [
              { date: "2026-11-25", value: 10 },
              { date: "2026-11-26", value: 5 },
            ],
          },
          follower_count: { values: [{ date: "2026-11-26", value: 80 }] },
        },
      },
      periodo,
      NOW,
    );
    expect(l).toMatchObject({ rede: "tiktok", estado: "ok", visualizacoes: 15, dias: 7 });
    if (l.rede === "tiktok" && l.estado === "ok") {
      expect(seguidoresDoTiktok(l.seguidoresPorDia)).toEqual([
        { date: "2026-11-26", followers: 80 },
      ]);
    }
  });

  it("TikTok sem a permissão de estatísticas vira estado, não erro", () => {
    const periodo = periodoDaConta(30, 89, NOW);
    expect(
      leituraDoTiktok(
        { metrics: {}, unavailableMetrics: [{ metric: "video_views", reason: "missing_scope" }] },
        periodo,
        NOW,
      ),
    ).toEqual({ rede: "tiktok", estado: "sem-permissao" });
    expect(tipoDoErro(412, "Precondition failed")).toBe("sem-permissao");
  });

  it("LinkedIn: pessoas alcançadas no total do período", () => {
    expect(
      leituraDoLinkedin({
        aggregation: "TOTAL",
        analytics: { impressions: 1200, reach: 445, reactions: 30 },
      }),
    ).toEqual({ rede: "linkedin", estado: "ok", alcance: 445, impressoes: 1200 });
    expect(leituraDoLinkedin({ blocked: "reconnect" })).toBeNull();
    expect(leituraDoLinkedin({ analytics: [] })).toBeNull();
  });

  it("recusa do período: tenta com 30 dias; outro erro segue como erro", () => {
    expect(tipoDoErro(400, "Date range cannot exceed 30 days for this account")).toBe("limite");
    expect(tipoDoErro(400, "Invalid metric")).toBe("erro");
    expect(tipoDoErro(500, "cannot exceed")).toBe("erro");
    expect(tipoDoErro(null, "")).toBe("erro");
  });
});
