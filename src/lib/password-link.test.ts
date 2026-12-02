import { describe, expect, it } from "vitest";

import {
  PASSWORD_LINK_KEY,
  PASSWORD_LINK_MAX_AGE_MS,
  capturePasswordLink,
  contaDeConvite,
  forgetLinkType,
  linkHasError,
  readLinkType,
  recallLinkType,
  resolvePasswordLink,
} from "@/lib/password-link";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

describe("link de senha (recuperação e convite)", () => {
  it("lê o tipo no hash e na query", () => {
    expect(readLinkType("#access_token=abc&type=invite", "")).toBe("invite");
    expect(readLinkType("#access_token=abc&type=recovery", "")).toBe("recovery");
    expect(readLinkType("", "?type=invite")).toBe("invite");
    expect(readLinkType("#access_token=abc&type=signup", "")).toBeNull();
    expect(readLinkType("", "")).toBeNull();
  });

  it("reconhece link vencido ou já usado", () => {
    expect(linkHasError("#error=access_denied&error_code=otp_expired", "")).toBe(true);
    expect(linkHasError("", "?error_code=otp_expired")).toBe(true);
    expect(linkHasError("#access_token=abc&type=invite", "")).toBe(false);
  });

  it("guarda o tipo e ainda o acha depois de o hash ser apagado", () => {
    const storage = memory();
    expect(
      capturePasswordLink({ hash: "#access_token=a&type=invite", search: "" }, storage, 1000),
    ).toBe("invite");
    // o cliente do Auth limpou o endereço: a segunda leitura vem do que ficou guardado
    expect(capturePasswordLink({ hash: "", search: "" }, storage, 5000)).toBe("invite");
  });

  it("o tipo guardado vence", () => {
    const storage = memory();
    capturePasswordLink({ hash: "#type=recovery", search: "" }, storage, 1000);
    expect(recallLinkType(storage, 1000 + PASSWORD_LINK_MAX_AGE_MS)).toBe("recovery");
    expect(recallLinkType(storage, 1001 + PASSWORD_LINK_MAX_AGE_MS)).toBeNull();
  });

  it("link recusado apaga o que estava guardado", () => {
    const storage = memory();
    capturePasswordLink({ hash: "#type=invite", search: "" }, storage, 1000);
    expect(
      capturePasswordLink(
        { hash: "#error=access_denied&error_code=otp_expired", search: "" },
        storage,
        2000,
      ),
    ).toBeNull();
    expect(storage.data.has(PASSWORD_LINK_KEY)).toBe(false);
  });

  it("ignora lixo no armazenamento e esquece quando pedido", () => {
    const storage = memory();
    storage.setItem(PASSWORD_LINK_KEY, "{nao é json");
    expect(recallLinkType(storage, 1)).toBeNull();
    storage.setItem(PASSWORD_LINK_KEY, JSON.stringify({ type: "admin", at: 1 }));
    expect(recallLinkType(storage, 1)).toBeNull();
    storage.setItem(PASSWORD_LINK_KEY, JSON.stringify({ type: "invite", at: 1 }));
    forgetLinkType(storage);
    expect(recallLinkType(storage, 1)).toBeNull();
  });

  it("convite com sessão abre 'Crie sua senha'", () => {
    expect(
      resolvePasswordLink({ hasSession: true, linkType: "invite", recoveryEvent: false }),
    ).toEqual({
      state: "ready",
      mode: "invite",
    });
  });

  it("recuperação vale pelo tipo ou pelo evento do Auth", () => {
    expect(
      resolvePasswordLink({ hasSession: true, linkType: "recovery", recoveryEvent: false }),
    ).toEqual({
      state: "ready",
      mode: "recovery",
    });
    expect(resolvePasswordLink({ hasSession: true, linkType: null, recoveryEvent: true })).toEqual({
      state: "ready",
      mode: "recovery",
    });
  });

  it("sem sessão, ou sessão comum sem link, não abre o formulário", () => {
    expect(
      resolvePasswordLink({ hasSession: false, linkType: "invite", recoveryEvent: false }).state,
    ).toBe("invalid");
    expect(
      resolvePasswordLink({ hasSession: true, linkType: null, recoveryEvent: false }).state,
    ).toBe("invalid");
  });

  it("convite que chega como recuperação abre 'Crie sua senha' pela marca da conta", () => {
    expect(
      resolvePasswordLink({
        hasSession: true,
        linkType: "recovery",
        recoveryEvent: true,
        conviteNaConta: true,
      }),
    ).toEqual({ state: "ready", mode: "invite" });
  });

  it("a marca da conta não abre o formulário sem link", () => {
    expect(
      resolvePasswordLink({
        hasSession: true,
        linkType: null,
        recoveryEvent: false,
        conviteNaConta: true,
      }).state,
    ).toBe("invalid");
  });
});

describe("contaDeConvite", () => {
  it("só a marca true do convite conta", () => {
    expect(contaDeConvite({ convite: true })).toBe(true);
    expect(contaDeConvite({ convite: "true" })).toBe(false);
    expect(contaDeConvite({})).toBe(false);
    expect(contaDeConvite(null)).toBe(false);
    expect(contaDeConvite(undefined)).toBe(false);
  });
});
