import { describe, expect, it } from "vitest";

import { findReferenceLink, readCostLine } from "@/lib/reference-link";

describe("findReferenceLink", () => {
  it("acha o link no meio do assunto e diz o custo da leitura", () => {
    const link = findReferenceLink(
      "5 erros no banho do cachorro https://www.instagram.com/p/DAx7kQ2vR9/?igsh=abc",
    );
    expect(link).toMatchObject({
      platform: "instagram",
      url: "https://www.instagram.com/p/DAx7kQ2vR9/",
      supported: true,
      raw: "https://www.instagram.com/p/DAx7kQ2vR9/?igsh=abc",
    });
    expect(readCostLine(link!)).toBe("Treg · sua conta · cerca de US$ 0,001 por leitura (TikHub)");
  });

  it("LinkedIn é pago, site não", () => {
    const linkedin = findReferenceLink(
      "(https://www.linkedin.com/posts/hubspot_hubspot-activity-7520919497038557184-v_9-).",
    );
    expect(linkedin?.platform).toBe("linkedin");
    expect(linkedin?.estimate?.usd).toBe(0.001);
    const site = findReferenceLink("veja www.exemplo.com/artigo, bem escrito");
    expect(site).toMatchObject({ platform: "site", supported: true, estimate: null });
    expect(readCostLine(site!)).toBe("direto do site, sem Treg");
  });

  it("rede sem leitura por aqui aparece, mas pede os prints", () => {
    expect(findReferenceLink("https://www.tiktok.com/@ana/video/1")).toMatchObject({
      platform: "tiktok",
      supported: false,
    });
  });

  it("post digitado sem o https também é reconhecido", () => {
    expect(findReferenceLink("quero igual a instagram.com/p/DAx7kQ2vR9")).toMatchObject({
      platform: "instagram",
      url: "https://www.instagram.com/p/DAx7kQ2vR9/",
    });
    expect(
      findReferenceLink("br.linkedin.com/posts/hubspot_hubspot-activity-7520919497038557184-v_9-")
        ?.platform,
    ).toBe("linkedin");
  });

  it("texto comum não vira link", () => {
    expect(findReferenceLink("crescemos 3.5 vezes, etc. e tal")).toBeNull();
    expect(findReferenceLink("fale de exemplo.com sem o endereço completo")).toBeNull();
    expect(findReferenceLink("http://localhost:3000/admin")).toBeNull();
    expect(findReferenceLink("")).toBeNull();
  });
});
