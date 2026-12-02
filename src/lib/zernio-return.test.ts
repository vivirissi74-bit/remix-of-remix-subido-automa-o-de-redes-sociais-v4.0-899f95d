import { afterEach, describe, expect, it, vi } from "vitest";

import {
  accountArrived,
  desfechoDaReconexao,
  desfechoDaVolta,
  releituras,
  trataAVolta,
  voltaDeOutraRede,
  type ZernioConnected,
} from "./zernio-return";

const wa = { accountId: "w1", platform: "whatsapp", username: "+55 48" };
const ig = { accountId: "i1", platform: "instagram", username: "meuqueridopetshop" };

describe("accountArrived", () => {
  it("com @: confere o @ na rede, sem diferenciar caixa nem o @ inicial", () => {
    expect(
      accountArrived([wa, ig], { platform: "instagram", username: "@MeuQueridoPetshop" }, [
        "w1",
        "i1",
      ]),
    ).toBe(true);
    expect(
      accountArrived([wa], { platform: "instagram", username: "meuqueridopetshop" }, ["w1"]),
    ).toBe(false);
  });

  it("sem @: precisa de uma conta nova daquela rede", () => {
    expect(accountArrived([wa, ig], { platform: "instagram", username: null }, ["w1"])).toBe(true);
    // a mesma conta de antes não conta como chegada
    expect(accountArrived([wa, ig], { platform: "instagram", username: null }, ["w1", "i1"])).toBe(
      false,
    );
  });

  it("outra rede com o mesmo @ não vale", () => {
    expect(
      accountArrived(
        [{ ...ig, platform: "threads" }],
        { platform: "instagram", username: "meuqueridopetshop" },
        [],
      ),
    ).toBe(false);
  });
});

describe("desfechoDaVolta (F6b)", () => {
  const A = { accountId: "a1", platform: "instagram", username: "lojaa" };
  const B = { accountId: "b1", platform: "instagram", username: "lojab" };

  it("conta nova: id novo e @ novo", () => {
    expect(desfechoDaVolta([A, B], { platform: "instagram", username: "lojab" }, [A])).toEqual({
      tipo: "nova",
      conta: B,
    });
    expect(desfechoDaVolta([A, B], { platform: "instagram", username: null }, [A])).toEqual({
      tipo: "nova",
      conta: B,
    });
  });

  it("mesmo @ de novo, com id igual ou novo", () => {
    expect(desfechoDaVolta([A], { platform: "instagram", username: "@LojaA" }, [A]).tipo).toBe(
      "mesmo",
    );
    const a2 = { ...A, accountId: "a2" };
    expect(desfechoDaVolta([A, a2], { platform: "instagram", username: null }, [A])).toEqual({
      tipo: "mesmo",
      conta: a2,
    });
  });

  it("sem @ e nada novo na lista: ainda esperando (vira 'nada chegou' depois das tentativas)", () => {
    expect(desfechoDaVolta([A], { platform: "instagram", username: null }, [A])).toEqual({
      tipo: "esperando",
    });
    expect(desfechoDaVolta([A], { platform: "instagram", username: "outra" }, [A])).toEqual({
      tipo: "esperando",
    });
  });

  it("acima do plano", () => {
    const C = { ...B, accountId: "c1", username: "lojac", status: "over_limit" };
    expect(desfechoDaVolta([A, C], { platform: "instagram", username: "lojac" }, [A]).tipo).toBe(
      "fora_do_plano",
    );
  });
});

describe("desfechoDaReconexao: a mesma conta voltar é o sucesso", () => {
  const L = { accountId: "l1", platform: "linkedin", username: "fulano" };
  const IG = { accountId: "i1", platform: "instagram", username: "loja" };

  it("a mesma conta, com o @ na volta: reconectada (não 'você autorizou de novo')", () => {
    expect(
      desfechoDaReconexao([IG, L], { platform: "linkedin", username: "fulano" }, [IG, L], L),
    ).toEqual({ tipo: "reconectada", conta: L, porPermanencia: false });
  });

  it("o Zernio recriou a conta com outro id: reconectada, com a conta de agora", () => {
    const l2 = { ...L, accountId: "l2" };
    // com o @ na volta
    expect(
      desfechoDaReconexao([IG, l2], { platform: "linkedin", username: "fulano" }, [IG, L], L),
    ).toEqual({ tipo: "reconectada", conta: l2, porPermanencia: false });
    // sem o @ na volta: o id novo da mesma rede, com o mesmo @
    expect(
      desfechoDaReconexao([IG, l2], { platform: "linkedin", username: null }, [IG, L], L),
    ).toEqual({ tipo: "reconectada", conta: l2, porPermanencia: false });
    // sem @ em lugar nenhum: o id novo da rede é a conta recriada
    const semArroba = { ...L, username: null };
    const novoSemArroba = { ...semArroba, accountId: "l3" };
    expect(
      desfechoDaReconexao(
        [IG, novoSemArroba],
        { platform: "linkedin", username: null },
        [IG, semArroba],
        semArroba,
      ),
    ).toEqual({ tipo: "reconectada", conta: novoSemArroba, porPermanencia: false });
  });

  it("sem @ na volta e nada novo: a conta continua na lista (renovada no lugar)", () => {
    expect(
      desfechoDaReconexao([IG, L], { platform: "linkedin", username: null }, [IG, L], L),
    ).toEqual({ tipo: "reconectada", conta: L, porPermanencia: true });
  });

  it("autorizou outra conta: já conectada é 'outra'; nova é conta nova", () => {
    const L2 = { accountId: "l9", platform: "linkedin", username: "ciclano" };
    expect(
      desfechoDaReconexao([L, L2], { platform: "linkedin", username: "ciclano" }, [L, L2], L),
    ).toEqual({ tipo: "outra", conta: L2 });
    expect(
      desfechoDaReconexao([L, L2], { platform: "linkedin", username: "ciclano" }, [L], L),
    ).toEqual({ tipo: "nova", conta: L2 });
  });

  it("a conta sumiu e nada chegou, ou a volta trouxe outro @ que não está na lista: esperando", () => {
    expect(desfechoDaReconexao([IG], { platform: "linkedin", username: null }, [IG, L], L)).toEqual(
      { tipo: "esperando" },
    );
    expect(
      desfechoDaReconexao([IG, L], { platform: "linkedin", username: "ciclano" }, [IG, L], L),
    ).toEqual({ tipo: "esperando" });
  });

  it("só a permanência, com a lista ainda pedindo reconexão: esperando, nunca sucesso", () => {
    const semAcesso = { ...L, status: "reconnect" };
    expect(
      desfechoDaReconexao(
        [IG, semAcesso],
        { platform: "linkedin", username: null },
        [IG, semAcesso],
        semAcesso,
      ),
    ).toEqual({ tipo: "esperando", pedeReconexao: true });
    // a lista relida já com o acesso de volta: reconectada
    const emDia = { ...L, status: "ok" };
    expect(
      desfechoDaReconexao(
        [IG, emDia],
        { platform: "linkedin", username: null },
        [IG, semAcesso],
        semAcesso,
      ),
    ).toEqual({ tipo: "reconectada", conta: emDia, porPermanencia: true });
    // sem status na lista (o Zernio não mandou): a permanência vale
    expect(
      desfechoDaReconexao(
        [IG, L],
        { platform: "linkedin", username: null },
        [IG, semAcesso],
        semAcesso,
      ),
    ).toEqual({ tipo: "reconectada", conta: L, porPermanencia: true });
  });

  it("volta de outra rede: não é esta reconexão (esperando)", () => {
    const IG2 = { accountId: "i2", platform: "instagram", username: "outraloja" };
    // a volta diz Instagram; o alvo é o LinkedIn
    expect(voltaDeOutraRede({ platform: "instagram", username: "outraloja" }, L)).toBe(true);
    expect(
      desfechoDaReconexao(
        [IG, IG2, L],
        { platform: "instagram", username: "outraloja" },
        [IG, L],
        L,
      ),
    ).toEqual({ tipo: "esperando" });
    // a mesma rede, em outra caixa, e a volta sem rede: é desta reconexão
    expect(voltaDeOutraRede({ platform: "LinkedIn", username: null }, L)).toBe(false);
    expect(voltaDeOutraRede({ platform: null, username: null }, L)).toBe(false);
  });

  it("volta sem rede: a conta nova de outra rede não vira a reconectada", () => {
    const IG2 = { accountId: "i2", platform: "instagram", username: null };
    const l2 = { ...L, accountId: "l2" };
    // só chegou um Instagram novo: o LinkedIn continua na lista (permanência)
    expect(
      desfechoDaReconexao([IG, L, IG2], { platform: null, username: null }, [IG, L], L),
    ).toEqual({ tipo: "reconectada", conta: L, porPermanencia: true });
    // o LinkedIn sumiu e só chegou o Instagram: esperando
    expect(desfechoDaReconexao([IG, IG2], { platform: null, username: null }, [IG, L], L)).toEqual({
      tipo: "esperando",
    });
    // o LinkedIn recriado depois de um Instagram novo na lista: é ele
    expect(
      desfechoDaReconexao([IG, IG2, l2], { platform: null, username: null }, [IG, L], L),
    ).toEqual({ tipo: "reconectada", conta: l2, porPermanencia: false });
  });
});

describe("trataAVolta: só a aba armada, uma volta por vez", () => {
  const L = { accountId: "l1", platform: "linkedin", username: "fulano" };
  const doLinkedin = { platform: "linkedin", username: null };
  const doInstagram = { platform: "instagram", username: "loja" };

  it("sem armar, nada; conectar conta nova trata a volta de qualquer rede", () => {
    expect(trataAVolta(false, null, doInstagram)).toBe(false);
    expect(trataAVolta(true, null, doInstagram)).toBe(true);
    expect(trataAVolta(true, null, { platform: null, username: null })).toBe(true);
  });

  it("reconectar: ignora a volta de outra rede e segue armada para a certa", () => {
    expect(trataAVolta(true, L, doInstagram)).toBe(false);
    expect(trataAVolta(true, L, doLinkedin)).toBe(true);
    expect(trataAVolta(true, L, { platform: null, username: null })).toBe(true);
  });

  it("tratou, desarma: um segundo aviso não é tratado; Tentar de novo arma outra vez", () => {
    // o hook: tratou → armado = false; iniciar (conectar ou Tentar de novo) → armado = true
    let armado = true;
    const aviso = (alvo: typeof L | null, volta: ZernioConnected) => {
      if (!trataAVolta(armado, alvo, volta)) return false;
      armado = false;
      return true;
    };
    expect(aviso(null, doInstagram)).toBe(true);
    expect(aviso(null, doInstagram)).toBe(false);
    armado = true; // Tentar de novo (conta nova)
    expect(aviso(null, doInstagram)).toBe(true);
    armado = true; // Reconectar
    expect(aviso(L, doInstagram)).toBe(false);
    expect(aviso(L, doLinkedin)).toBe(true);
    expect(aviso(L, doLinkedin)).toBe(false);
  });
});

describe("releituras", () => {
  afterEach(() => vi.useRealTimers());

  it("para no primeiro pronto, com a espera entre as leituras", async () => {
    vi.useFakeTimers();
    const lidas: number[] = [];
    const fim = releituras(
      async (t) => {
        lidas.push(t);
        return t;
      },
      (r) => r === 2,
      4,
      2500,
    );
    await vi.advanceTimersByTimeAsync(2500);
    expect(lidas).toEqual([0, 1]);
    await vi.advanceTimersByTimeAsync(2500);
    await expect(fim).resolves.toBe(2);
    expect(lidas).toEqual([0, 1, 2]);
  });

  it("sem pronto, devolve a última leitura depois das tentativas", async () => {
    vi.useFakeTimers();
    const fim = releituras(
      async (t) => `leitura ${t}`,
      () => false,
      4,
      2500,
    );
    await vi.advanceTimersByTimeAsync(3 * 2500);
    await expect(fim).resolves.toBe("leitura 3");
  });
});
