import { describe, expect, it } from "vitest";

import { formatosEmOrdem } from "@/components/criar/formats";
import { formatosDaRede, formatosDoPadrao } from "@/lib/formatos-das-contas";

// F5: o padrão do Criar vem das contas que publicam (espelho do servidor).

describe("formatos das contas", () => {
  it("união das contas que publicam; acima do plano, reconectar e removida ficam fora", () => {
    const contas = [
      { accountId: "ig", platform: "instagram", status: "ok" },
      { accountId: "li", platform: "linkedin", status: "reconnect" },
      { accountId: "x", platform: "twitter", status: "over_limit" },
    ];
    const mapa = {
      ig: { formats: ["instagram_post"] },
      li: { formats: ["linkedin_post"] },
      x: { formats: ["x_post"] },
      removida: { formats: ["facebook_post"] },
    };
    expect(formatosDoPadrao(contas, mapa)).toEqual(["instagram_post"]);
  });

  it("conta nova sem formato marcado usa os da rede; desmarcada não entra", () => {
    // LinkedIn (23/11/2026): post e carrossel, que sai lá como documento PDF
    expect(formatosDoPadrao([{ accountId: "l", platform: "linkedin" }], {})).toEqual([
      "instagram_carousel",
      "linkedin_post",
    ]);
    // mapa velho com formato que a rede não publica (post do Instagram numa conta do LinkedIn)
    expect(
      formatosDoPadrao([{ accountId: "l", platform: "linkedin" }], {
        l: { formats: ["instagram_carousel", "instagram_post"] },
      }),
    ).toEqual(["instagram_carousel"]);
    // rede que saiu do app (23/11/2026): conta antiga não dá formato de peça nova
    expect(formatosDoPadrao([{ accountId: "t", platform: "threads" }], {})).toEqual([]);
    expect(
      formatosDoPadrao([{ accountId: "x", platform: "twitter" }], { x: { formats: ["x_post"] } }),
    ).toEqual([]);
    expect(
      formatosDoPadrao([{ accountId: "i", platform: "instagram" }], { i: { formats: [] } }),
    ).toEqual([]);
  });

  it("formatos de cada rede: Instagram como hoje, LinkedIn com post e carrossel, TikTok sem peça", () => {
    expect([...formatosDaRede("instagram")].sort()).toEqual(
      ["instagram_carousel", "instagram_post", "instagram_stories"].sort(),
    );
    expect([...formatosDaRede("linkedin")].sort()).toEqual(["instagram_carousel", "linkedin_post"]);
    expect(formatosDaRede("tiktok")).toEqual([]);
  });

  it("no Criar, os formatos das contas vêm primeiro", () => {
    const ordem = formatosEmOrdem(["linkedin_post"]);
    expect(ordem[0]).toBe("linkedin_post");
    expect(ordem).toContain("instagram_carousel");
    expect(ordem).not.toContain("instagram_reel");
  });
});
