import { describe, expect, it } from "vitest";

import {
  GANCHO_MAX,
  assinaturaDoVideo,
  comoSaiNoInstagram,
  conclusaoDoEnvio,
  destinoDoVideo,
  contagemDasHashtags,
  contaDoEnvio,
  contasDaRede,
  publicaReel,
  estadoDaRede,
  fraseDoAgendamentoLiberado,
  fraseDoGancho,
  horaDoAgendamento,
  horaSugerida,
  legendaInicial,
  linhaDoGancho,
  motivoParaNaoPublicar,
  oQueFazerAoAbrir,
  pendenciasNoTexto,
  nomeDaConta,
  precisaConferir,
  redeLivre,
  tituloDaConfirmacao,
  versaoParaPublicar,
} from "./publicar-video";

const conta = (platform: string, id: string, status?: "ok" | "reconnect" | "over_limit") => ({
  accountId: id,
  platform,
  name: `Conta ${id}`,
  username: id,
  status,
});

describe("contasDaRede", () => {
  it("só as contas da rede que publicam agora", () => {
    const contas = [
      conta("instagram", "a"),
      conta("instagram", "b", "reconnect"),
      conta("tiktok", "c"),
      conta("linkedin", "d", "ok"),
    ];
    expect(contasDaRede(contas, "instagram").map((c) => c.accountId)).toEqual(["a"]);
    expect(contasDaRede(contas, "tiktok").map((c) => c.accountId)).toEqual(["c"]);
    expect(contasDaRede(contas, "linkedin").map((c) => c.accountId)).toEqual(["d"]);
  });

  it("F10: no Instagram todas as contas aparecem, as marcadas para Reel primeiro", () => {
    const contas = [conta("instagram", "a"), conta("instagram", "b"), conta("instagram", "c")];
    const formatos = { b: { formats: ["instagram_reel"] }, c: { formats: ["instagram_post"] } };
    expect(contasDaRede(contas, "instagram", formatos).map((c) => c.accountId)).toEqual([
      "b",
      "a",
      "c",
    ]);
    // sem o mapa, a ordem do Zernio; fora do Instagram, o mapa não muda nada
    expect(contasDaRede(contas, "instagram").map((c) => c.accountId)).toEqual(["a", "b", "c"]);
    expect(publicaReel(conta("instagram", "b"), formatos)).toBe(true);
    expect(publicaReel(conta("instagram", "c"), formatos)).toBe(false);
    expect(publicaReel(conta("instagram", "c"), null)).toBe(false);
  });

  it("F10: a conta do envio vem de artifacts.<rede>.account_id", () => {
    const artifacts = { instagram: { status: "published", account_id: "ig_b" }, tiktok: {} };
    expect(contaDoEnvio(artifacts, "instagram")).toBe("ig_b");
    expect(contaDoEnvio(artifacts, "tiktok")).toBeNull();
    expect(contaDoEnvio(null, "linkedin")).toBeNull();
  });

  it("nome da conta: @ quando há, senão o nome", () => {
    expect(nomeDaConta(conta("instagram", "@marca"))).toBe("@marca");
    expect(nomeDaConta({ ...conta("linkedin", "x"), username: null })).toBe("Conta x");
    expect(nomeDaConta(null)).toBe("a conta escolhida");
  });
});

describe("versaoParaPublicar", () => {
  it("vai a versão que está na tela", () => {
    expect(versaoParaPublicar("em_dia", "editado")).toMatchObject({ version: "edited" });
    expect(versaoParaPublicar("em_dia", "original")).toMatchObject({ version: "original" });
    expect(versaoParaPublicar("sem_edicao", "original")).toMatchObject({ version: "original" });
    expect(versaoParaPublicar("desatualizada", "original")).toMatchObject({ version: "original" });
  });

  it("a edição antiga não vai: a tela diz como voltar ao vídeo de agora", () => {
    expect(versaoParaPublicar("desatualizada", "edicao_antiga")).toHaveProperty("bloqueio");
  });
});

describe("motivoParaNaoPublicar", () => {
  it("só admin publica", () => {
    expect(motivoParaNaoPublicar({ isAdmin: false, status: "done", arquivoEmDia: true })).toMatch(
      /administra/,
    );
  });
  it("só com o vídeo inteiro pronto", () => {
    expect(
      motivoParaNaoPublicar({ isAdmin: true, status: "scenes", arquivoEmDia: true }),
    ).toBeTruthy();
    expect(
      motivoParaNaoPublicar({ isAdmin: true, status: "done", arquivoEmDia: false }),
    ).toBeTruthy();
    expect(motivoParaNaoPublicar({ isAdmin: true, status: "done", arquivoEmDia: true })).toBeNull();
  });
});

describe("legendaInicial", () => {
  it("as falas das cenas na ordem, sem vazias", () => {
    expect(legendaInicial([" Oi. ", "", null, "Tchau."])).toBe("Oi. Tchau.");
    expect(legendaInicial(["x".repeat(3000)])).toHaveLength(2200);
  });
});

describe("agendamento", () => {
  const agora = new Date(2026, 10, 17, 12, 0).getTime();

  it("sugere amanhã às 9h", () => {
    expect(horaSugerida(agora)).toBe("2026-11-18T09:00");
  });

  it("aceita do futuro (10 min) até 180 dias", () => {
    const ok = horaDoAgendamento("2026-11-18T09:00", agora);
    expect(ok).toHaveProperty("iso");
    expect(horaDoAgendamento("", agora)).toHaveProperty("erro");
    expect(horaDoAgendamento("2026-11-17T12:05", agora)).toHaveProperty("erro");
    expect(horaDoAgendamento("2027-06-01T12:00", agora)).toHaveProperty("erro");
  });
});

describe("estadoDaRede", () => {
  const agora = Date.parse("2026-11-17T12:00:00Z");
  it("lê o estado de cada rede do vídeo", () => {
    const artifacts = {
      instagram: { status: "published", url: "https://ig/p/1" },
      tiktok: { status: "scheduled", scheduled_for: "2026-11-18T12:00:00Z" },
      linkedin: { status: "failed", error: "recusado" },
    };
    expect(estadoDaRede(artifacts, "instagram", "", agora)).toEqual({
      tipo: "publicado",
      url: "https://ig/p/1",
    });
    expect(estadoDaRede(artifacts, "tiktok", "", agora)).toEqual({
      tipo: "agendado",
      quando: "2026-11-18T12:00:00Z",
    });
    expect(estadoDaRede(artifacts, "linkedin", "", agora)).toEqual({
      tipo: "falhou",
      erro: "recusado",
    });
    expect(estadoDaRede({}, "linkedin", "", agora)).toEqual({ tipo: "livre" });
  });

  it("reserva sem post vencida parou; recente está enviando", () => {
    const recente = { linkedin: { status: "pending", started_at: agora - 60_000 } };
    const vencida = { linkedin: { status: "pending", started_at: agora - 20 * 60_000 } };
    expect(estadoDaRede(recente, "linkedin", "", agora)).toEqual({ tipo: "enviando" });
    expect(estadoDaRede(vencida, "linkedin", "", agora)).toEqual({ tipo: "parou" });
  });

  it("publicado, agendado ou saindo não aceita outro envio", () => {
    expect(redeLivre({ tipo: "livre" })).toBe(true);
    expect(redeLivre({ tipo: "falhou", erro: null })).toBe(true);
    expect(redeLivre({ tipo: "parou" })).toBe(true);
    expect(redeLivre({ tipo: "agendado", quando: null })).toBe(false);
    expect(redeLivre({ tipo: "publicado", url: null })).toBe(false);
    expect(redeLivre({ tipo: "enviando" })).toBe(false);
  });

  it("o agendado nunca trava a rede: cancelado no Zernio ou hora passada liberam", () => {
    const passado = { tiktok: { status: "scheduled", scheduled_for: "2026-11-17T11:30:00Z" } };
    const naFolga = { tiktok: { status: "scheduled", scheduled_for: "2026-11-17T11:50:00Z" } };
    expect(estadoDaRede(passado, "tiktok", "", agora)).toEqual({
      tipo: "passou",
      quando: "2026-11-17T11:30:00Z",
    });
    expect(estadoDaRede(naFolga, "tiktok", "", agora).tipo).toBe("agendado");
    expect(estadoDaRede({ tiktok: { status: "expired" } }, "tiktok", "", agora).tipo).toBe(
      "passou",
    );
    expect(estadoDaRede({ tiktok: { status: "cancelled" } }, "tiktok", "", agora)).toEqual({
      tipo: "cancelado",
    });
    expect(redeLivre({ tipo: "cancelado" })).toBe(true);
    expect(redeLivre({ tipo: "passou", quando: null })).toBe(true);
    expect(fraseDoAgendamentoLiberado({ tipo: "cancelado" }, "linkedin")).toBe(
      "O agendamento do LinkedIn foi cancelado no Zernio.",
    );
    expect(fraseDoAgendamentoLiberado({ tipo: "passou", quando: null }, "tiktok")).toBe(
      "Passou da hora e o Zernio não confirmou: confira e envie de novo.",
    );
    expect(fraseDoAgendamentoLiberado({ tipo: "falhou", erro: null }, "tiktok")).toBeNull();
  });

  it("confere no Zernio o que ainda espera: agendado, saindo e hora passada", () => {
    expect(precisaConferir({ tipo: "agendado", quando: null })).toBe(true);
    expect(precisaConferir({ tipo: "enviando" })).toBe(true);
    expect(precisaConferir({ tipo: "passou", quando: null })).toBe(true);
    expect(precisaConferir({ tipo: "cancelado" })).toBe(false);
    expect(precisaConferir({ tipo: "publicado", url: null })).toBe(false);
  });
});

describe("textos", () => {
  it("título com verbo e a rede; conclusão com o próximo passo", () => {
    expect(tituloDaConfirmacao("agora", "instagram")).toBe("Publicar este vídeo no Instagram?");
    expect(tituloDaConfirmacao("agendar", "linkedin")).toBe("Agendar este vídeo no LinkedIn?");
    expect(conclusaoDoEnvio("agora", "tiktok", null).detalhe).toMatch(/^.*Próximo:/);
    expect(conclusaoDoEnvio("agendar", "instagram", "2026-11-18T12:00:00Z").titulo).toMatch(
      /Agendado no Instagram para/,
    );
  });
});

describe("legenda sugerida: gancho e hashtags", () => {
  it("lê a primeira linha não vazia, com emoji contando 1", () => {
    expect(linhaDoGancho("\n  Carro elétrico compensa?  \n\nResto")).toEqual({
      texto: "Carro elétrico compensa?",
      tamanho: 24,
      limite: GANCHO_MAX,
      cabe: true,
    });
    expect(linhaDoGancho("🚗 carro").tamanho).toBe(7);
    expect(linhaDoGancho("").tamanho).toBe(0);
  });

  it("125 cabe; 126 o feed corta", () => {
    expect(linhaDoGancho("x".repeat(125)).cabe).toBe(true);
    expect(linhaDoGancho("x".repeat(126)).cabe).toBe(false);
  });

  it("diz se aparece inteira no feed", () => {
    expect(fraseDoGancho(linhaDoGancho("x".repeat(98)))).toBe(
      "Primeira linha: 98 de 125 · aparece inteira no feed",
    );
    expect(fraseDoGancho(linhaDoGancho("x".repeat(140)))).toBe(
      "Primeira linha: 140 de 125 · o feed corta no “mais”",
    );
  });

  it("conta só hashtag com letra e fora de palavra", () => {
    expect(contagemDasHashtags("Texto.\n\n#carroeletrico #bydseal")).toBe(2);
    expect(contagemDasHashtags("o #1 do ranking em C# com #café")).toBe(1);
    expect(contagemDasHashtags("sem nada")).toBe(0);
  });
});

describe("legenda sugerida: pendências e o vídeo que mudou", () => {
  it("compara o número inteiro, não um pedaço", () => {
    expect(pendenciasNoTexto(["3", "1.500"], "São 30 dias e 3,5 kWh.")).toEqual([]);
    expect(pendenciasNoTexto(["3", "1.500"], "Em 3 meses, R$ 1.500.")).toEqual(["3", "1.500"]);
    expect(pendenciasNoTexto(["13"], "Top 3.")).toEqual([]);
    expect(pendenciasNoTexto([], "9")).toEqual([]);
  });

  const guardada = {
    texto: "Legenda sugerida.",
    inicial: "Legenda sugerida.",
    assinatura: "c1|Fala antiga.|Pedido",
    connect: null,
  };

  it("nada guardado: pede", () => {
    expect(oQueFazerAoAbrir(undefined, "c1|Fala.|")).toBe("pedir");
    expect(oQueFazerAoAbrir(null, "c1|Fala.|")).toBe("pedir");
  });

  it("mesmo vídeo: nada", () => {
    expect(oQueFazerAoAbrir(guardada, "c1|Fala antiga.|Pedido")).toBe("nada");
    expect(oQueFazerAoAbrir({ ...guardada, texto: "Editada." }, "c1|Fala antiga.|Pedido")).toBe(
      "nada",
    );
  });

  it("o vídeo mudou e o campo não foi editado: pede de novo", () => {
    expect(oQueFazerAoAbrir(guardada, "c1|Fala nova.|Pedido")).toBe("pedir");
    // falhou antes e o campo ficou com as falas de antes
    const falhou = {
      texto: "Fala antiga.",
      inicial: "Fala antiga.",
      assinatura: "c1|Fala antiga.|",
    };
    expect(oQueFazerAoAbrir(falhou, "c2|Outra.|")).toBe("pedir");
  });

  it("o vídeo mudou e a pessoa editou: avisa", () => {
    expect(oQueFazerAoAbrir({ ...guardada, texto: "Editada." }, "c1|Fala nova.|Pedido")).toBe(
      "avisar",
    );
  });

  it("faltava conectar a IA: pede de novo só com o campo como a tela deixou", () => {
    const semIa = { texto: "Fala.", inicial: "Fala.", assinatura: "c1|Fala.|", connect: "openai" };
    expect(oQueFazerAoAbrir(semIa, "c1|Fala.|")).toBe("pedir");
    // na reescrita, com sugestão: o campo ainda é a sugestão
    expect(oQueFazerAoAbrir({ ...guardada, connect: "openai" }, guardada.assinatura)).toBe("pedir");
    // editado: nada (a tela mostra o botão de conectar)
    expect(oQueFazerAoAbrir({ ...semIa, texto: "Minha legenda." }, "c1|Fala.|")).toBe("nada");
  });

  it("a assinatura do vídeo junta id, fala e pedido de cada cena, na ordem", () => {
    expect(
      assinaturaDoVideo([
        { id: "c2", fala: "Oi.", pedido: "Praia" },
        { id: "c1", fala: null, pedido: undefined },
      ]),
    ).toBe("c2|Oi.|Praia\nc1||");
    expect(assinaturaDoVideo([])).toBe("");
  });
});

describe("Reel e Story no Instagram", () => {
  const artifacts = {
    instagram: {
      status: "partial",
      url: "https://ig/reel/1",
      destino: "ambos",
      destinos: [
        {
          tipo: "principal",
          quadro: null,
          status: "publicado",
          url: "https://ig/reel/1",
          erro: null,
        },
        { tipo: "story", quadro: null, status: "falhou", url: null, erro: "recusado" },
      ],
    },
  };

  it("em parte: um destino no ar, a rede não aceita outro envio", () => {
    const estado = estadoDaRede(artifacts, "instagram", "", Date.now());
    expect(estado).toEqual({ tipo: "em_parte", url: "https://ig/reel/1" });
    expect(redeLivre(estado)).toBe(false);
  });

  it("lê o destino e o estado de cada um; sem o campo, Reel", () => {
    expect(destinoDoVideo(artifacts).destino).toBe("ambos");
    expect(destinoDoVideo(artifacts).destinos).toHaveLength(2);
    expect(destinoDoVideo({ instagram: { status: "published" } })).toEqual({
      destino: "principal",
      destinos: [],
    });
  });

  it("confirmação e conclusão dizem onde sai", () => {
    expect(comoSaiNoInstagram("principal")).toBe("Sai como Reel, marcado como feito com IA.");
    expect(comoSaiNoInstagram("story")).toBe("Sai no Story, sem legenda.");
    expect(conclusaoDoEnvio("agora", "instagram", null, "ambos").titulo).toBe(
      "Enviado ao Instagram (Reel e Story)",
    );
  });
});
