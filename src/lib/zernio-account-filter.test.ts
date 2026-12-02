import { describe, expect, it } from "vitest";

import {
  hasAnalytics,
  isOfAccount,
  postsOfAccount,
  seriesOfAccount,
  type FollowerSeries,
  type ZernioPost,
} from "./zernio-analytics";

const pet = { accountId: "ig1", platform: "instagram", username: "meuqueridopetshop" };

describe("desempenho por conta", () => {
  it("reconhece a conta pelo id ou pelo @ na mesma rede", () => {
    expect(isOfAccount(pet, { accountId: "ig1", platform: null, username: null })).toBe(true);
    // segunda autorização do mesmo @: outro id, mesma conta
    expect(
      isOfAccount(pet, { accountId: "ig9", platform: "instagram", username: "@MeuQueridoPetshop" }),
    ).toBe(true);
    expect(
      isOfAccount(pet, { accountId: "ig9", platform: "tiktok", username: "meuqueridopetshop" }),
    ).toBe(false);
    expect(
      isOfAccount(pet, { accountId: "ig2", platform: "instagram", username: "outraloja" }),
    ).toBe(false);
  });

  it("filtra séries e posts da conta escolhida", () => {
    const series = [
      { accountId: "ig1", platform: "instagram", username: "meuqueridopetshop", points: [] },
      { accountId: "ig2", platform: "instagram", username: "outraloja", points: [] },
    ] as FollowerSeries[];
    expect(seriesOfAccount(series, pet).map((s) => s.accountId)).toEqual(["ig1"]);
    const posts = [
      { id: "a", accountId: "ig1", platform: "instagram", accountUsername: null },
      { id: "b", accountId: null, platform: "instagram", accountUsername: "outraloja" },
    ] as unknown as ZernioPost[];
    expect(postsOfAccount(posts, pet).map((p) => p.id)).toEqual(["a"]);
  });

  it("WhatsApp não entra no seletor", () => {
    expect(hasAnalytics("whatsapp")).toBe(false);
    expect(hasAnalytics("instagram")).toBe(true);
    // conta de anúncios não tem perfil orgânico: fora do seletor do Desempenho
    expect(hasAnalytics("metaads")).toBe(false);
    expect(hasAnalytics("googleads")).toBe(false);
    // "threads" termina em "ads", mas é rede orgânica
    expect(hasAnalytics("threads")).toBe(true);
  });
});

import { onlyConnectedAccounts } from "./zernio-analytics";

describe("onlyConnectedAccounts", () => {
  const pt = (date: string, followers: number) => ({ date, followers });

  it("junta o histórico da autorização antiga (mesmo @) na conta de agora, sem somar", () => {
    const series = [
      {
        accountId: "old",
        platform: "instagram",
        username: "meuqueridopetshop",
        points: [pt("2026-10-28", 34), pt("2026-11-05", 34)],
      },
      {
        accountId: "new",
        platform: "instagram",
        username: "meuqueridopetshop",
        points: [pt("2026-11-06", 35)],
      },
      {
        accountId: "x",
        platform: "instagram",
        username: "outraloja",
        points: [pt("2026-11-06", 9)],
      },
    ] as FollowerSeries[];
    const out = onlyConnectedAccounts(series, [
      { accountId: "new", platform: "instagram", username: "meuqueridopetshop" },
    ])!;
    expect(out).toHaveLength(1);
    expect(out[0].accountId).toBe("new");
    expect(out[0].points.map((p) => p.date)).toEqual(["2026-10-28", "2026-11-05", "2026-11-06"]);
  });

  it("no mesmo dia vale a leitura da conta de agora", () => {
    const series = [
      { accountId: "old", platform: "instagram", username: "pet", points: [pt("2026-11-06", 30)] },
      { accountId: "new", platform: "instagram", username: "pet", points: [pt("2026-11-06", 35)] },
    ] as FollowerSeries[];
    const out = onlyConnectedAccounts(series, [
      { accountId: "new", platform: "instagram", username: "pet" },
    ])!;
    expect(out[0].points).toEqual([pt("2026-11-06", 35)]);
  });

  it("sem rede/@ na conta, segue só pelo id (como antes)", () => {
    const series = [
      { accountId: "a", platform: null, username: null, points: [pt("2026-11-06", 1)] },
      { accountId: "b", platform: null, username: null, points: [pt("2026-11-06", 2)] },
    ] as FollowerSeries[];
    expect(onlyConnectedAccounts(series, [{ accountId: "a" }])!.map((s) => s.accountId)).toEqual([
      "a",
    ]);
  });
});

import { carryOverFormats } from "./zernio-analytics";

describe("carryOverFormats", () => {
  const novo = { accountId: "new", platform: "instagram", username: "meuqueridopetshop" };
  it("a conta reautorizada herda os formatos do id antigo com o mesmo @", () => {
    const map = { old: { formats: ["instagram_post", "instagram_reel"] } };
    const old = [{ accountId: "old", platform: "instagram", username: "meuqueridopetshop" }];
    expect(carryOverFormats(map, [novo], old)).toEqual({
      new: { formats: ["instagram_post", "instagram_reel"] },
    });
  });
  it("não mexe em conta que já tem formato nem copia de conta ainda conectada", () => {
    const map = { new: { formats: ["instagram_post"] }, old: { formats: ["instagram_reel"] } };
    const old = [{ accountId: "old", platform: "instagram", username: "meuqueridopetshop" }];
    expect(carryOverFormats(map, [novo], old)).toEqual({});
    const outra = { accountId: "old", platform: "instagram", username: "meuqueridopetshop" };
    expect(carryOverFormats({ old: { formats: ["instagram_reel"] } }, [novo, outra], old)).toEqual(
      {},
    );
  });
  it("@ diferente não herda", () => {
    const old = [{ accountId: "old", platform: "instagram", username: "outraloja" }];
    expect(carryOverFormats({ old: { formats: ["instagram_post"] } }, [novo], old)).toEqual({});
  });
});

import { defaultFormats } from "./zernio-analytics";

describe("defaultFormats", () => {
  const formatsOf = (platform: string) =>
    platform === "instagram" ? ["instagram_post", "instagram_carousel"] : [];
  const conta = { accountId: "novo", platform: "instagram", username: "marca" };

  it("conta nova, sem chave no mapa, nasce com os formatos da rede", () => {
    expect(defaultFormats({}, [conta], formatsOf)).toEqual({
      novo: { formats: ["instagram_post", "instagram_carousel"] },
    });
  });

  it("conta que a pessoa desmarcou (lista vazia) e conta já marcada ficam como estão", () => {
    expect(defaultFormats({ novo: { formats: [] } }, [conta], formatsOf)).toEqual({});
    expect(defaultFormats({ novo: { formats: ["instagram_post"] } }, [conta], formatsOf)).toEqual(
      {},
    );
  });

  it("rede sem formato de peça (TikTok) não ganha chave", () => {
    expect(
      defaultFormats({}, [{ accountId: "t", platform: "tiktok", username: "x" }], formatsOf),
    ).toEqual({});
  });
});
