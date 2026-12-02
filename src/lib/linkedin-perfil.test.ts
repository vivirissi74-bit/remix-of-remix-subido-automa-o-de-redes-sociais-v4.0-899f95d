import { describe, expect, it } from "vitest";

import {
  linkedinSlug,
  perfilDoLinkedinDaConta,
} from "../../supabase/functions/_shared/linkedin-perfil";
import { linkedinSlug as reexportado } from "../../supabase/functions/_shared/treg-linkedin";

describe("perfil do LinkedIn pela conta do Zernio", () => {
  it("o vanityName do profileData vem primeiro", () => {
    expect(
      perfilDoLinkedinDaConta({
        _id: "acc_li",
        platform: "linkedin",
        username: "Samuel Fadanelli",
        profileUrl: "https://www.linkedin.com/in/outro/",
        metadata: { profileData: { extraData: { vanityName: "samuel-fadanelli-746703177" } } },
      }),
    ).toBe("samuel-fadanelli-746703177");
  });

  it("sem vanityName, o profileUrl (também na resposta de GET /v1/accounts/{id})", () => {
    expect(
      perfilDoLinkedinDaConta({
        account: { platform: "linkedin", profileUrl: "https://www.linkedin.com/in/maria-s/" },
      }),
    ).toBe("maria-s");
  });

  it("página de empresa, outra rede ou nada: null (a tela pergunta)", () => {
    expect(
      perfilDoLinkedinDaConta({
        platform: "linkedin",
        profileUrl: "https://www.linkedin.com/company/acme/",
      }),
    ).toBeNull();
    expect(
      perfilDoLinkedinDaConta({ platform: "instagram", profileUrl: "https://instagram.com/x" }),
    ).toBeNull();
    // o username e o platformUserId não servem: não são o endereço público
    expect(
      perfilDoLinkedinDaConta({
        platform: "linkedin",
        username: "maria-s",
        platformUserId: "abc123",
      }),
    ).toBeNull();
    expect(perfilDoLinkedinDaConta(null)).toBeNull();
  });

  it("o treg-linkedin segue exportando o mesmo linkedinSlug", () => {
    expect(reexportado).toBe(linkedinSlug);
  });
});
