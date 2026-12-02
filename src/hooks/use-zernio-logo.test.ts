import { describe, expect, it } from "vitest";

import { contaParaLogo, logoEhDaConta, type ZernioAccount } from "./use-zernio";

const conta = (over: Partial<ZernioAccount>): ZernioAccount => ({
  accountId: "acc_123456",
  platform: "instagram",
  name: "Meu Querido Petshop",
  username: "meuqueridopetshop",
  avatar: "https://scontent.cdninstagram.com/foto.jpg",
  status: "ok",
  ...over,
});

describe("contaParaLogo", () => {
  it("escolhe o Instagram conectado que tem foto", () => {
    expect(
      contaParaLogo([conta({ platform: "linkedin" }), conta({ accountId: "acc_ig" })])?.accountId,
    ).toBe("acc_ig");
  });
  it("sem foto, sem Instagram ou com a conta precisando reconectar, não oferece", () => {
    expect(contaParaLogo([conta({ avatar: null })])).toBeNull();
    expect(contaParaLogo([conta({ platform: "facebook" })])).toBeNull();
    expect(contaParaLogo([conta({ status: "reconnect" })])).toBeNull();
    expect(contaParaLogo(undefined)).toBeNull();
  });
});

describe("logoEhDaConta", () => {
  it("reconhece o logo copiado desta conta", () => {
    expect(logoEhDaConta("logo/instagram-acc_ig-1794530000000.jpg", "acc_ig")).toBe(true);
  });
  it("logo enviado, de outra conta ou nenhum não é", () => {
    expect(logoEhDaConta("logo/1794530000000-marca.png", "acc_ig")).toBe(false);
    expect(logoEhDaConta("logo/instagram-outra-1794530000000.jpg", "acc_ig")).toBe(false);
    expect(logoEhDaConta(null, "acc_ig")).toBe(false);
  });
});
