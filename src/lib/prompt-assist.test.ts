import { describe, expect, it } from "vitest";

import {
  ACRESCENTADO_MAX,
  ALVO_MINIMO,
  appendSpoken,
  CATEGORIAS_DO_ENCURTAR,
  cenaEscritaDepois,
  lerAcrescentado,
  LINHA_SUGESTAO_SEM_ITENS,
  linhaDaSugestao,
  linhaDoModeloTrocado,
  linhasDaCenaEscrita,
  statusDoEscreverACena,
  contextoDoMelhorar,
  contextoDoPedido,
  corpoDoMelhorar,
  integrationToConnect,
  itemCurto,
  LINHA_ENCURTADO,
  LINHA_ENCURTADO_PELO_ALVO,
  LINHA_NAO_ENCURTOU,
  LINHA_MELHORAR_SEM_PERDER,
  LINHA_NAO_ENCURTOU_SEGURO,
  LINHA_SAIRAM_ADJETIVOS,
  LINHA_SAIRAM_DETALHES,
  LINHA_SEM_TEMPO,
  lerConferencia,
  lerLimiteDaCena,
  linhasDaConferencia,
  linhasDaMelhoria,
  linhaDoAlvoNaoAlcancado,
  linhasDepoisDeMelhorar,
  linhasNaTela,
  linhaDoMinimo,
  linhaDoQueSaiu,
  linhaDoTextoDeVolta,
  lerSaiu,
  listaCurta,
  SEM_LINHAS,
  voltaDepoisDeMelhorar,
  voltaVisivel,
} from "@/lib/prompt-assist";

describe("appendSpoken", () => {
  it("cai no campo vazio", () => {
    expect(appendSpoken("  ", " oi ")).toBe("oi");
  });

  it("continua o que já estava escrito", () => {
    expect(appendSpoken("tema: ", "retrabalho")).toBe("tema: retrabalho");
  });

  it("respeita o limite do campo", () => {
    expect(appendSpoken("abc", "defgh", 6)).toBe("abc de");
  });
});

describe("integrationToConnect", () => {
  it("lê a integração do erro do motor", () => {
    expect(integrationToConnect({ integration: "elevenlabs" })).toBe("elevenlabs");
  });

  it("ignora o que não se conecta por aqui", () => {
    expect(integrationToConnect({ integration: "lovable-gateway" })).toBeNull();
    expect(integrationToConnect(null)).toBeNull();
  });
});

describe("corpoDoMelhorar", () => {
  it("sem contexto do modelo, é o corpo de antes", () => {
    expect(corpoDoMelhorar({ text: "tema", kind: "content" })).toEqual({
      text: "tema",
      kind: "content",
    });
    expect(corpoDoMelhorar({ text: "t", kind: "video", max: 4000, seguirMarca: false })).toEqual({
      text: "t",
      kind: "video",
      max: 4000,
      seguir_marca: false,
    });
    expect(corpoDoMelhorar({ text: "t", kind: "scene", contexto: null })).toEqual({
      text: "t",
      kind: "scene",
    });
  });

  it("com o modelo e o contexto do campo, leva contexto_modelo", () => {
    const contexto = contextoDoMelhorar({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "video_inteiro",
      segundos: 24,
      cenas: 5,
      formato: "9:16",
    });
    expect(
      corpoDoMelhorar({ text: "t", kind: "video", max: 4000, seguirMarca: true, contexto }),
    ).toEqual({
      text: "t",
      kind: "video",
      max: 4000,
      seguir_marca: true,
      contexto_modelo: {
        modelo: "kwaivgi/kling-v4.0",
        contexto: "video_inteiro",
        segundos: 24,
        cenas: 5,
        formato: "9:16",
      },
    });
  });
});

describe("contextoDoMelhorar", () => {
  it("sem contexto do campo, não manda nada", () => {
    expect(contextoDoMelhorar({ modelo: "kwaivgi/kling-v4.0" })).toBeNull();
    expect(contextoDoMelhorar({ modelo: "kwaivgi/kling-v4.0", contexto: null })).toBeNull();
  });

  it("sem modelo (ou com id fora do formato), o contexto vai sem modelo", () => {
    // "Só os quadros", modelo ainda sem resposta, Corrigir sem model_id: nunca a regra antiga
    expect(contextoDoMelhorar({ modelo: null, contexto: "video_inteiro", cenas: 4 })).toEqual({
      contexto: "video_inteiro",
      cenas: 4,
    });
    expect(contextoDoMelhorar({ modelo: "  ", contexto: "edicao" })).toEqual({
      contexto: "edicao",
    });
    expect(contextoDoMelhorar({ modelo: "kling v4", contexto: "edicao" })).toEqual({
      contexto: "edicao",
    });
    expect(contextoDoMelhorar({ modelo: "a".repeat(121), contexto: "refazer" })).toEqual({
      contexto: "refazer",
    });
  });

  it("só leva o que o servidor aceita", () => {
    expect(
      contextoDoMelhorar({
        modelo: " cinema_studio_4_0 ",
        contexto: "cena_com_imagem",
        segundos: 7.6,
        cenas: 13,
        formato: "4:3",
      }),
    ).toEqual({ modelo: "cinema_studio_4_0", contexto: "cena_com_imagem", segundos: 8 });
    expect(
      contextoDoMelhorar({
        modelo: "google/veo-3.1",
        contexto: "refazer",
        segundos: 0,
        cenas: 2.5,
      }),
    ).toEqual({ modelo: "google/veo-3.1", contexto: "refazer" });
    expect(
      contextoDoMelhorar({
        modelo: "google/veo-3.1",
        contexto: "edicao",
        segundos: 601,
        formato: "1:1",
      }),
    ).toEqual({ modelo: "google/veo-3.1", contexto: "edicao", formato: "1:1" });
  });
});

describe("conferência da melhoria na tela", () => {
  it("conferência limpa ou ausente: nenhuma linha", () => {
    expect(linhasDaConferencia(null)).toEqual([]);
    expect(
      linhasDaConferencia({
        tem_que_aparecer: ["3"],
        sumiram: [],
        numeros_faltando: [],
        inventados: [],
      }),
    ).toEqual([]);
  });

  it("uma linha por tipo, até 3 itens e depois “e mais N”", () => {
    expect(
      linhasDaConferencia({
        tem_que_aparecer: [],
        sumiram: ["“Bom dia”"],
        numeros_faltando: ["30 s", "R$ 49,90"],
        inventados: ["“Compre já”"],
      }),
    ).toEqual([
      "Confira: saiu do seu pedido “Bom dia”, 30 s e R$ 49,90.",
      "Confira: apareceu sem você pedir “Compre já”.",
    ]);
    expect(
      linhasDaConferencia({
        tem_que_aparecer: [],
        sumiram: [],
        numeros_faltando: [],
        inventados: ["1", "2", "3", "4", "5"],
      }),
    ).toEqual(["Confira: apareceu sem você pedir 1, 2, 3 e mais 2."]);
    // nunca dois "dois-pontos" seguidos
    for (const linha of linhasDaConferencia({
      tem_que_aparecer: [],
      sumiram: ["“a”"],
      numeros_faltando: [],
      inventados: ["2"],
    })) {
      expect(linha.split(":").length).toBe(2);
    }
  });

  it("cada item em até ~60 caracteres, com reticências dentro das aspas", () => {
    const longo = `“${"palavra ".repeat(20).trim()}”`;
    const curto = itemCurto(longo);
    expect(curto.length).toBeLessThanOrEqual(60);
    expect(curto.startsWith("“")).toBe(true);
    expect(curto.endsWith("…”")).toBe(true);
    expect(itemCurto("x".repeat(80))).toBe(`${"x".repeat(59)}…`);
    expect(itemCurto("R$ 49,90")).toBe("R$ 49,90");
    const [linha] = linhasDaConferencia({
      tem_que_aparecer: [],
      sumiram: [longo],
      numeros_faltando: [],
      inventados: [],
    });
    expect(linha).toBe(`Confira: saiu do seu pedido ${curto}.`);
  });

  it("lista curta em português", () => {
    expect(listaCurta([])).toBe("");
    expect(listaCurta(["a"])).toBe("a");
    expect(listaCurta(["a", "b"])).toBe("a e b");
    expect(listaCurta(["a", "b", "c"])).toBe("a, b e c");
    expect(listaCurta(["a", "b", "c", "d"])).toBe("a, b, c e mais 1");
  });

  it("lê a conferência da resposta sem confiar no formato", () => {
    expect(lerConferencia(undefined)).toBeNull();
    expect(lerConferencia("x")).toBeNull();
    expect(lerConferencia({ sumiram: ["“oi”", 3, " "], inventados: "x" })).toEqual({
      tem_que_aparecer: [],
      sumiram: ["“oi”"],
      numeros_faltando: [],
      inventados: [],
    });
  });
});

describe("Voltar ao meu texto", () => {
  it("aparece depois de um Melhorar que mudou o texto, enquanto o campo tem o devolvido", () => {
    const volta = voltaDepoisDeMelhorar(null, "meu texto", "texto organizado", "job:3");
    expect(volta).toEqual({
      original: "meu texto",
      devolvido: "texto organizado",
      campoId: "job:3",
    });
    expect(voltaVisivel(volta, "texto organizado", "job:3")).toBe(true);
    // a pessoa editou: some
    expect(voltaVisivel(volta, "texto organizado e editado", "job:3")).toBe(false);
    // trocou de cena: some (o texto do campo não é tocado)
    expect(voltaVisivel(volta, "texto organizado", "job:4")).toBe(false);
  });

  it("guarda o PRIMEIRO texto da pessoa: um segundo Melhorar sem edição não troca o ponto de volta", () => {
    const primeira = voltaDepoisDeMelhorar(null, "meu texto", "versão 1");
    const segunda = voltaDepoisDeMelhorar(primeira, "versão 1", "versão 2");
    expect(segunda?.original).toBe("meu texto");
    expect(voltaVisivel(segunda, "versão 2")).toBe(true);
    // com edição no meio, o ponto de volta passa a ser o texto editado
    const editada = voltaDepoisDeMelhorar(segunda, "versão 2 editada", "versão 3");
    expect(editada?.original).toBe("versão 2 editada");
  });

  it("Melhorar que não mudou o texto: fica o ponto de volta que ainda vale, ou nenhum", () => {
    expect(voltaDepoisDeMelhorar(null, "igual", "igual")).toBeNull();
    const volta = voltaDepoisDeMelhorar(null, "meu texto", "organizado");
    expect(voltaDepoisDeMelhorar(volta, "organizado", "organizado")).toBe(volta);
  });
});

describe("limite da cena (16/11/2026)", () => {
  it("lê coube, cortado, final_chars, cabe_no_modelo e avisos da resposta da cena", () => {
    expect(
      lerLimiteDaCena({
        text: "t",
        coube: false,
        cortado: true,
        final_chars: 812,
        cabe_no_modelo: true,
        avisos: ["Aviso de tela.", 3, " "],
      }),
    ).toEqual({
      coube: false,
      cortado: true,
      finalChars: 812,
      cabeNoModelo: true,
      avisos: ["Aviso de tela."],
      faixa: null,
      naFaixa: null,
      noAlvo: null,
      encurtadoPeloAlvo: null,
      semTempo: null,
      encurtadoParaCaber: null,
      saiu: [],
      naoEncurtouSeguro: null,
      minimoSemTirarAcao: null,
    });
  });

  it("fora da cena (ou fora do formato), vazio e sem corte", () => {
    const vazio = {
      coube: null,
      cortado: false,
      finalChars: null,
      cabeNoModelo: null,
      avisos: [],
      faixa: null,
      naFaixa: null,
      noAlvo: null,
      encurtadoPeloAlvo: null,
      semTempo: null,
      encurtadoParaCaber: null,
      saiu: [],
      naoEncurtouSeguro: null,
      minimoSemTirarAcao: null,
    };
    expect(lerLimiteDaCena({ text: "t" })).toEqual(vazio);
    expect(lerLimiteDaCena(null)).toEqual(vazio);
    expect(
      lerLimiteDaCena({
        coube: "sim",
        cortado: "true",
        final_chars: "9",
        cabe_no_modelo: 1,
        faixa: "130-530",
        na_faixa: "true",
        no_alvo: "false",
        encurtado_pelo_alvo: "true",
        sem_tempo: "true",
        saiu: "luz",
        nao_encurtou_seguro: "true",
        encurtado_para_caber: 1,
        minimo_sem_tirar_acao: "318",
        tempos_ms: [1200, 40000],
      }),
    ).toEqual(vazio);
    expect(lerLimiteDaCena({ final_chars: Number.NaN }).finalChars).toBeNull();
  });

  it("faixa ideal (17/11/2026): lê faixa e na_faixa; faixa fora do formato vira null", () => {
    const dentro = lerLimiteDaCena({
      final_chars: 320,
      faixa: { min: 130, max: 530 },
      na_faixa: true,
    });
    expect(dentro.faixa).toEqual({ min: 130, max: 530 });
    expect(dentro.naFaixa).toBe(true);
    expect(lerLimiteDaCena({ faixa: { min: 130, max: 530 }, na_faixa: false }).naFaixa).toBe(false);
    // sem fonte: null nos dois
    expect(lerLimiteDaCena({ faixa: null, na_faixa: null })).toMatchObject({
      faixa: null,
      naFaixa: null,
    });
    for (const ruim of [
      { min: 530, max: 130 },
      { min: 200, max: 200 },
      { min: "130", max: 530 },
      { min: 130 },
      { min: Number.NaN, max: 530 },
      { min: 130, max: Number.POSITIVE_INFINITY },
      [130, 530],
      "130 a 530",
    ]) {
      expect(lerLimiteDaCena({ faixa: ruim }).faixa, JSON.stringify(ruim)).toBeNull();
    }
    // só min e max: campo a mais não passa adiante
    expect(lerLimiteDaCena({ faixa: { min: 50, max: 200, fonte: "exemplos" } }).faixa).toEqual({
      min: 50,
      max: 200,
    });
  });

  it("cortado: a linha de apoio entra depois das linhas Confira, sem número e sem alerta", () => {
    const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
    expect(linhasDaMelhoria(c, true)).toEqual([...linhasDaConferencia(c), LINHA_ENCURTADO]);
    expect(linhasDaMelhoria(null, true)).toEqual([LINHA_ENCURTADO]);
    expect(linhasDaMelhoria(c, false)).toEqual(linhasDaConferencia(c));
    expect(linhasDaMelhoria(null, false)).toEqual([]);
    expect(LINHA_ENCURTADO).toBe("O texto foi encurtado para caber no limite deste modelo.");
    expect(LINHA_ENCURTADO).not.toMatch(/\d|prompt|caracter/i);
  });
});

describe("Encurtar com alvo (17/11/2026)", () => {
  it("o alvo vai no contexto só na cena, inteiro de 20 até o limite do campo", () => {
    expect(ALVO_MINIMO).toBe(20);
    for (const contexto of ["cena_sem_imagem", "cena_com_imagem"] as const) {
      expect(contextoDoMelhorar({ contexto, alvo: 180, max: 600 })).toEqual({
        contexto,
        alvo: 180,
      });
      expect(contextoDoMelhorar({ contexto, alvo: 600, max: 600 })).toEqual({
        contexto,
        alvo: 600,
      });
      expect(contextoDoMelhorar({ contexto, alvo: 20 })).toEqual({ contexto, alvo: 20 });
      for (const alvo of [19, 601, 180.5, Number.NaN, null, undefined]) {
        expect(contextoDoMelhorar({ contexto, alvo, max: 600 }), String(alvo)).toEqual({
          contexto,
        });
      }
    }
    for (const contexto of ["video_inteiro", "edicao", "refazer"] as const) {
      expect(contextoDoMelhorar({ contexto, alvo: 180, max: 600 })).toEqual({ contexto });
    }
  });

  it("o alvo chega ao corpo em contexto_modelo.alvo; sem ele, o corpo de antes", () => {
    const contexto = contextoDoMelhorar({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
      alvo: 300,
      max: 900,
    });
    expect(corpoDoMelhorar({ text: "t", kind: "scene", max: 900, contexto })).toEqual({
      text: "t",
      kind: "scene",
      max: 900,
      contexto_modelo: {
        modelo: "kwaivgi/kling-v4.0",
        contexto: "cena_sem_imagem",
        formato: "9:16",
        alvo: 300,
      },
    });
    const sem = contextoDoMelhorar({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
      max: 900,
    });
    expect(sem).toEqual({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
    });
  });

  it("lê no_alvo da resposta (boolean ou null)", () => {
    expect(lerLimiteDaCena({ no_alvo: false }).noAlvo).toBe(false);
    expect(lerLimiteDaCena({ no_alvo: true }).noAlvo).toBe(true);
    expect(lerLimiteDaCena({ no_alvo: null }).noAlvo).toBeNull();
    expect(lerLimiteDaCena({}).noAlvo).toBeNull();
    expect(lerLimiteDaCena({ no_alvo: 0 }).noAlvo).toBeNull();
  });

  it("a linha do alvo: só com noAlvo false, depois das outras", () => {
    const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
    expect(LINHA_NAO_ENCURTOU).toBe("Não deu para encurtar mais sem perder o que você pediu.");
    expect(linhasDaMelhoria(c, true, false)).toEqual([
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO,
      LINHA_NAO_ENCURTOU,
    ]);
    expect(linhasDaMelhoria(null, false, false)).toEqual([LINHA_NAO_ENCURTOU]);
    expect(linhasDaMelhoria(null, false, true)).toEqual([]);
    expect(linhasDaMelhoria(c, false, null)).toEqual(linhasDaMelhoria(c, false));
  });

  it("lê encurtado_pelo_alvo da resposta (boolean ou null)", () => {
    expect(lerLimiteDaCena({ encurtado_pelo_alvo: true }).encurtadoPeloAlvo).toBe(true);
    expect(lerLimiteDaCena({ encurtado_pelo_alvo: false }).encurtadoPeloAlvo).toBe(false);
    expect(lerLimiteDaCena({}).encurtadoPeloAlvo).toBeNull();
    expect(lerLimiteDaCena({ encurtado_pelo_alvo: 1 }).encurtadoPeloAlvo).toBeNull();
  });

  it("texto que veio do Encurtar: a linha que pede para conferir, só com encurtadoPeloAlvo true", () => {
    const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
    expect(LINHA_ENCURTADO_PELO_ALVO).toBe(
      "O texto foi encurtado. Confira se ficou tudo o que você pediu.",
    );
    expect(LINHA_ENCURTADO_PELO_ALVO).not.toMatch(
      /\d|prompt|caracter|sem custo|gr[aá]tis|gratuit/i,
    );
    // depois da conferência e do corte, antes da linha de que não deu para encurtar mais
    expect(linhasDaMelhoria(c, true, false, true)).toEqual([
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO,
      LINHA_ENCURTADO_PELO_ALVO,
      LINHA_NAO_ENCURTOU,
    ]);
    expect(linhasDaMelhoria(null, false, true, true)).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    expect(linhasDaMelhoria(null, false, true, false)).toEqual([]);
    expect(linhasDaMelhoria(null, false, null, null)).toEqual([]);
    // na resposta que mudou o texto, a linha entra; sem o campo (sem alvo), nada muda
    const mudou = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        mantido: false,
        conferencia: null,
        cortado: false,
        noAlvo: true,
        encurtadoPeloAlvo: true,
        text: "B",
        antes: "A",
      },
      "x",
    );
    expect(mudou.linhas).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    expect(linhasNaTela(mudou, "B", "x", true)).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    const semCampo = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { mantido: false, conferencia: null, cortado: false, noAlvo: null, text: "B", antes: "A" },
      "x",
    );
    expect(semCampo.linhas).toEqual([]);
    // ficou o texto da pessoa (mantido): nenhuma linha
    const mantido = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        mantido: true,
        conferencia: null,
        cortado: false,
        noAlvo: true,
        encurtadoPeloAlvo: true,
        text: "B",
        antes: "A",
      },
      "x",
    );
    expect(mantido.linhas).toEqual([]);
  });

  const resposta = {
    mantido: false,
    conferencia: null,
    cortado: false,
    noAlvo: null as boolean | null,
  };

  it("texto igual e acima do alvo: a linha aparece, sem Voltar (o campo não fica mudo)", () => {
    const depois = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...resposta, text: "A cena.", antes: "A cena.", noAlvo: false },
      "cena-1",
    );
    expect(depois).toEqual({
      linhas: [LINHA_NAO_ENCURTOU],
      devolvido: "A cena.",
      campoId: "cena-1",
    });
    expect(linhasNaTela(depois, "A cena.", "cena-1", false)).toEqual([LINHA_NAO_ENCURTOU]);
    // a pessoa editou ou trocou de cena: some
    expect(linhasNaTela(depois, "A cena editada.", "cena-1", false)).toEqual([]);
    expect(linhasNaTela(depois, "A cena.", "cena-2", false)).toEqual([]);
    // o Encurtar seguinte chegou ao alvo: a linha sai
    const chegou = linhasDepoisDeMelhorar(
      depois,
      { ...resposta, text: "A cena.", antes: "A cena.", noAlvo: true },
      "cena-1",
    );
    expect(chegou.linhas).toEqual([]);
  });

  it("texto mudou: as linhas da resposta; texto igual: ficam as de antes que ainda valem, mais a do alvo", () => {
    const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
    const primeira = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...resposta, conferencia: c, text: "B", antes: "A", noAlvo: false },
      "x",
    );
    expect(primeira.linhas).toEqual([...linhasDaConferencia(c), LINHA_NAO_ENCURTOU]);
    // com Voltar na tela, todas as linhas
    expect(linhasNaTela(primeira, "B", "x", true)).toEqual(primeira.linhas);
    const igual = linhasDepoisDeMelhorar(
      primeira,
      { ...resposta, text: "B", antes: "B", noAlvo: false },
      "x",
    );
    expect(igual.linhas).toEqual([...linhasDaConferencia(c), LINHA_NAO_ENCURTOU]);
    // as de antes eram de outro texto: não valem
    const outro = linhasDepoisDeMelhorar(
      primeira,
      { ...resposta, text: "C", antes: "C", noAlvo: false },
      "x",
    );
    expect(outro.linhas).toEqual([LINHA_NAO_ENCURTOU]);
  });

  it("sem alvo (noAlvo null), as linhas de sempre e nada novo na tela sem Voltar", () => {
    const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
    const mudou = linhasDepoisDeMelhorar(SEM_LINHAS, {
      ...resposta,
      conferencia: c,
      cortado: true,
      text: "B",
      antes: "A",
    });
    expect(mudou.linhas).toEqual(linhasDaMelhoria(c, true));
    const igual = linhasDepoisDeMelhorar(mudou, { ...resposta, text: "B", antes: "B" });
    expect(igual.linhas).toEqual(mudou.linhas);
    // sem Voltar, nenhuma linha (como antes: as linhas só apareciam com o Voltar)
    expect(linhasNaTela(igual, "B", undefined, false)).toEqual([]);
    expect(linhasNaTela(igual, "B", undefined, true)).toEqual(mudou.linhas);
    // ficou o texto da pessoa (mantido): nenhuma linha
    expect(
      linhasDepoisDeMelhorar(SEM_LINHAS, {
        ...resposta,
        mantido: true,
        conferencia: c,
        text: "A",
        antes: "Z",
      }).linhas,
    ).toEqual([]);
  });
});

describe("linhas do alvo seguem o alvo de agora (17/11/2026)", () => {
  const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
  const base = { mantido: false, conferencia: null, cortado: false };

  it("a melhoria guarda o alvo com que foi pedida e se chegou nele; sem alvo, nada a mais", () => {
    const comAlvo = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, text: "B", antes: "A", noAlvo: false, encurtadoPeloAlvo: true, alvo: 300 },
      "cena-1",
    );
    expect(comAlvo).toEqual({
      linhas: [LINHA_ENCURTADO_PELO_ALVO, LINHA_NAO_ENCURTOU],
      devolvido: "B",
      campoId: "cena-1",
      alvo: 300,
      noAlvo: false,
    });
    const semAlvo = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, conferencia: c, text: "B", antes: "A", noAlvo: null, alvo: null },
      "cena-1",
    );
    expect(Object.keys(semAlvo).sort()).toEqual(["campoId", "devolvido", "linhas"]);
  });

  it("Encurtar acima do alvo: as duas linhas do alvo só com o mesmo alvo; mudou ou sumiu, somem", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        conferencia: c,
        cortado: true,
        text: "B",
        antes: "A",
        noAlvo: false,
        encurtadoPeloAlvo: true,
        alvo: 300,
      },
      "cena-1",
    );
    const todas = [
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO,
      LINHA_ENCURTADO_PELO_ALVO,
      LINHA_NAO_ENCURTOU,
    ];
    expect(estado.linhas).toEqual(todas);
    expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual(todas);
    // a pessoa mexeu na cena: o alvo mudou ou sumiu; ficam a conferência e o encurtado para caber
    const semAsDoAlvo = [...linhasDaConferencia(c), LINHA_ENCURTADO];
    expect(linhasNaTela(estado, "B", "cena-1", true, 280)).toEqual(semAsDoAlvo);
    expect(linhasNaTela(estado, "B", "cena-1", true, undefined)).toEqual(semAsDoAlvo);
    expect(linhasNaTela(estado, "B", "cena-1", true, null)).toEqual(semAsDoAlvo);
    // voltou ao mesmo alvo: voltam
    expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual(todas);
  });

  it("texto igual acima do alvo (sem Voltar): a linha de que não deu some quando o alvo muda ou some", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, text: "A cena.", antes: "A cena.", noAlvo: false, alvo: 300 },
      "cena-1",
    );
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 300)).toEqual([LINHA_NAO_ENCURTOU]);
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 250)).toEqual([]);
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, undefined)).toEqual([]);
  });

  it("Encurtar que chegou ao alvo: a tela tira o alvo e a linha de conferir o texto encurtado fica", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, text: "B", antes: "A", noAlvo: true, encurtadoPeloAlvo: true, alvo: 300 },
      "cena-1",
    );
    expect(estado.linhas).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    // o texto saiu de "acima": sem alvo na tela, a linha fica
    expect(linhasNaTela(estado, "B", "cena-1", true, undefined)).toEqual([
      LINHA_ENCURTADO_PELO_ALVO,
    ]);
    expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    // a cena mudou e deu outro alvo: some
    expect(linhasNaTela(estado, "B", "cena-1", true, 280)).toEqual([]);
    // editou o texto ou trocou de cena: some, como sempre
    expect(linhasNaTela(estado, "B editado", "cena-1", true, undefined)).toEqual([]);
    expect(linhasNaTela(estado, "B", "cena-2", true, undefined)).toEqual([]);
    // Melhorar de novo, sem alvo, e o texto voltou igual: a linha não some sem a pessoa editar
    const depois = linhasDepoisDeMelhorar(
      estado,
      { ...base, text: "B", antes: "B", noAlvo: null },
      "cena-1",
    );
    expect(depois.linhas).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    expect(linhasNaTela(depois, "B", "cena-1", true, undefined)).toEqual([
      LINHA_ENCURTADO_PELO_ALVO,
    ]);
  });

  it("novo Melhorar com o texto igual e outro alvo: a linha do encurtado pelo alvo antigo não passa", () => {
    const primeira = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        conferencia: c,
        text: "B",
        antes: "A",
        noAlvo: false,
        encurtadoPeloAlvo: true,
        alvo: 300,
      },
      "cena-1",
    );
    const mesmoAlvo = linhasDepoisDeMelhorar(
      primeira,
      { ...base, text: "B", antes: "B", noAlvo: false, alvo: 300 },
      "cena-1",
    );
    expect(mesmoAlvo.linhas).toEqual([
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO_PELO_ALVO,
      LINHA_NAO_ENCURTOU,
    ]);
    const outroAlvo = linhasDepoisDeMelhorar(
      primeira,
      { ...base, text: "B", antes: "B", noAlvo: false, alvo: 280 },
      "cena-1",
    );
    expect(outroAlvo.linhas).toEqual([...linhasDaConferencia(c), LINHA_NAO_ENCURTOU]);
    expect(outroAlvo.alvo).toBe(280);
    expect(linhasNaTela(outroAlvo, "B", "cena-1", true, 280)).toEqual(outroAlvo.linhas);
  });

  it("sem modeloAlvo nenhuma tela muda: sem alvo no pedido nem agora, as linhas de sempre", () => {
    const estado = linhasDepoisDeMelhorar(SEM_LINHAS, {
      ...base,
      conferencia: c,
      cortado: true,
      text: "B",
      antes: "A",
      noAlvo: null,
      alvo: null,
    });
    expect(linhasNaTela(estado, "B", undefined, true)).toEqual(linhasDaMelhoria(c, true));
    expect(linhasNaTela(estado, "B", undefined, true, undefined)).toEqual(
      linhasNaTela(estado, "B", undefined, true),
    );
    expect(linhasNaTela(estado, "B", undefined, false)).toEqual([]);
  });
});

describe("quem está em cena no Melhorar (17/11/2026)", () => {
  it("calado e comPessoa vão no contexto só na cena e só quando são boolean", () => {
    for (const contexto of ["cena_sem_imagem", "cena_com_imagem"] as const) {
      expect(contextoDoMelhorar({ contexto, calado: false, comPessoa: true })).toEqual({
        contexto,
        calado: false,
        comPessoa: true,
      });
      expect(contextoDoMelhorar({ contexto, calado: true })).toEqual({ contexto, calado: true });
      expect(contextoDoMelhorar({ contexto, calado: null, comPessoa: undefined })).toEqual({
        contexto,
      });
    }
    for (const contexto of ["video_inteiro", "edicao", "refazer"] as const) {
      expect(contextoDoMelhorar({ contexto, calado: true, comPessoa: true })).toEqual({ contexto });
    }
  });

  it("chegam ao corpo em contexto_modelo; sem eles, o corpo de antes", () => {
    const contexto = contextoDoMelhorar({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
      calado: false,
      comPessoa: false,
    });
    expect(corpoDoMelhorar({ text: "t", kind: "scene", max: 900, contexto })).toEqual({
      text: "t",
      kind: "scene",
      max: 900,
      contexto_modelo: {
        modelo: "kwaivgi/kling-v4.0",
        contexto: "cena_sem_imagem",
        formato: "9:16",
        calado: false,
        comPessoa: false,
      },
    });
    const sem = contextoDoMelhorar({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
    });
    expect(sem).toEqual({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
    });
  });
});

describe("Encurtar sem tempo (17/11/2026)", () => {
  const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
  const base = { mantido: false, conferencia: null, cortado: false };

  it("lê sem_tempo da resposta (boolean ou null); tempos_ms não entra no limite da cena", () => {
    expect(lerLimiteDaCena({ sem_tempo: true }).semTempo).toBe(true);
    expect(lerLimiteDaCena({ sem_tempo: false }).semTempo).toBe(false);
    expect(lerLimiteDaCena({}).semTempo).toBeNull();
    expect(lerLimiteDaCena({ sem_tempo: "true" }).semTempo).toBeNull();
    expect(lerLimiteDaCena({ sem_tempo: 1 }).semTempo).toBeNull();
    expect(Object.keys(lerLimiteDaCena({ tempos_ms: [1200, 40000] }))).not.toContain("temposMs");
    expect(lerLimiteDaCena({ tempos_ms: [1200] })).toEqual(lerLimiteDaCena({}));
  });

  it("a linha: sem jargão, e no lugar da de que não deu sem perder só com semTempo true", () => {
    expect(LINHA_SEM_TEMPO).toBe(
      "Não deu tempo de encurtar mais. Tente de novo ou encurte um trecho à mão.",
    );
    expect(LINHA_SEM_TEMPO).not.toMatch(/\d|prompt|caracter|servidor|orçamento|IA/i);
    expect(linhaDoAlvoNaoAlcancado(true)).toBe(LINHA_SEM_TEMPO);
    for (const v of [false, null, undefined]) {
      expect(linhaDoAlvoNaoAlcancado(v)).toBe(LINHA_NAO_ENCURTOU);
    }
    expect(linhasDaMelhoria(c, true, false, false, true)).toEqual([
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO,
      LINHA_SEM_TEMPO,
    ]);
    expect(linhasDaMelhoria(null, false, false, null, true)).toEqual([LINHA_SEM_TEMPO]);
    // chegou ao alvo (ou sem alvo): nenhuma das duas, mesmo com semTempo
    expect(linhasDaMelhoria(null, false, true, null, true)).toEqual([]);
    expect(linhasDaMelhoria(null, false, null, null, true)).toEqual([]);
    // sem semTempo, a de sempre
    expect(linhasDaMelhoria(null, false, false, null, null)).toEqual([LINHA_NAO_ENCURTOU]);
    expect(linhasDaMelhoria(null, false, false)).toEqual([LINHA_NAO_ENCURTOU]);
  });

  it("texto mudou e sem tempo: a linha de falta de tempo, com o alvo guardado", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, conferencia: c, text: "B", antes: "A", noAlvo: false, semTempo: true, alvo: 300 },
      "cena-1",
    );
    expect(estado).toEqual({
      linhas: [...linhasDaConferencia(c), LINHA_SEM_TEMPO],
      devolvido: "B",
      campoId: "cena-1",
      alvo: 300,
      noAlvo: false,
    });
    expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual(estado.linhas);
    // mantido: nenhuma linha
    expect(
      linhasDepoisDeMelhorar(
        SEM_LINHAS,
        { ...base, mantido: true, text: "B", antes: "A", noAlvo: false, semTempo: true, alvo: 300 },
        "cena-1",
      ).linhas,
    ).toEqual([]);
  });

  it("segue as regras de sumiço das linhas do alvo", () => {
    // texto igual acima do alvo, sem Voltar: a linha aparece (o campo não fica mudo)
    const igual = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, text: "A cena.", antes: "A cena.", noAlvo: false, semTempo: true, alvo: 300 },
      "cena-1",
    );
    expect(igual.linhas).toEqual([LINHA_SEM_TEMPO]);
    expect(linhasNaTela(igual, "A cena.", "cena-1", false, 300)).toEqual([LINHA_SEM_TEMPO]);
    // o alvo mudou ou sumiu, a pessoa editou ou trocou de cena: some
    expect(linhasNaTela(igual, "A cena.", "cena-1", false, 250)).toEqual([]);
    expect(linhasNaTela(igual, "A cena.", "cena-1", false, undefined)).toEqual([]);
    expect(linhasNaTela(igual, "A cena editada.", "cena-1", false, 300)).toEqual([]);
    expect(linhasNaTela(igual, "A cena.", "cena-2", false, 300)).toEqual([]);
    // com o Voltar, a pessoa mexeu na cena: some, e a conferência fica
    const mudou = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, conferencia: c, text: "B", antes: "A", noAlvo: false, semTempo: true, alvo: 300 },
      "cena-1",
    );
    expect(linhasNaTela(mudou, "B", "cena-1", true, 280)).toEqual(linhasDaConferencia(c));
    // tentou de novo, teve tempo e não chegou: a de falta de tempo dá lugar à de sempre (uma só)
    const deNovo = linhasDepoisDeMelhorar(
      mudou,
      { ...base, text: "B", antes: "B", noAlvo: false, semTempo: null, alvo: 300 },
      "cena-1",
    );
    expect(deNovo.linhas).toEqual([...linhasDaConferencia(c), LINHA_NAO_ENCURTOU]);
    // e o contrário: a de sempre dá lugar à de falta de tempo
    const semTempoDepois = linhasDepoisDeMelhorar(
      deNovo,
      { ...base, text: "B", antes: "B", noAlvo: false, semTempo: true, alvo: 300 },
      "cena-1",
    );
    expect(semTempoDepois.linhas).toEqual([...linhasDaConferencia(c), LINHA_SEM_TEMPO]);
    // tentou de novo e chegou ao alvo: a linha sai
    const chegou = linhasDepoisDeMelhorar(
      igual,
      { ...base, text: "A cena.", antes: "A cena.", noAlvo: true, alvo: 300 },
      "cena-1",
    );
    expect(chegou.linhas).toEqual([]);
  });
});

describe("Encurtar: o que saiu e o texto de volta por segurança (17/11/2026)", () => {
  const c = { tem_que_aparecer: [], sumiram: ["“Aberto”"], numeros_faltando: [], inventados: [] };
  const base = { mantido: false, conferencia: null, cortado: false };
  /** As 31 combinações não vazias das categorias, na ordem fixa. */
  const combinacoes = Array.from({ length: 2 ** CATEGORIAS_DO_ENCURTAR.length - 1 }, (_, i) =>
    CATEGORIAS_DO_ENCURTAR.filter((_, j) => (i + 1) & (1 << j)),
  );

  it("as três saídas: só adjetivos (versão 1), outra combinação (versões 2 e 3), vazio", () => {
    expect([...CATEGORIAS_DO_ENCURTAR]).toEqual(["adjetivos", "efeitos", "gesto", "luz", "camera"]);
    expect(LINHA_SAIRAM_ADJETIVOS).toBe("Para encurtar, saíram adjetivos e enfeites.");
    expect(LINHA_SAIRAM_DETALHES).toBe(
      "Para encurtar, saíram detalhes como adjetivos, efeitos, luz ou câmera. Confira se ficou o que importa.",
    );
    // versão 1 do servidor (NIVEIS_DO_ENCURTAR); repetido e desconhecido saem antes (lerSaiu)
    expect(linhaDoQueSaiu(["adjetivos"])).toBe(LINHA_SAIRAM_ADJETIVOS);
    expect(linhaDoQueSaiu(["adjetivos", "adjetivos", "foo", 3])).toBe(LINHA_SAIRAM_ADJETIVOS);
    // versões 2 e 3, e passos soltos da cadeia
    expect(linhaDoQueSaiu(["adjetivos", "efeitos", "gesto"])).toBe(LINHA_SAIRAM_DETALHES);
    expect(linhaDoQueSaiu([...CATEGORIAS_DO_ENCURTAR])).toBe(LINHA_SAIRAM_DETALHES);
    expect(linhaDoQueSaiu(["efeitos", "gesto"])).toBe(LINHA_SAIRAM_DETALHES);
    expect(linhaDoQueSaiu(["luz", "luz", "foo", 3])).toBe(LINHA_SAIRAM_DETALHES);
    // vazio, ou só valores desconhecidos: a de conferir
    for (const vazio of [[], null, undefined, ["xyz"], ["câmera"]]) {
      expect(linhaDoQueSaiu(vazio), JSON.stringify(vazio)).toBe(LINHA_ENCURTADO_PELO_ALVO);
    }
    for (const linha of [LINHA_SAIRAM_ADJETIVOS, LINHA_SAIRAM_DETALHES]) {
      expect(linha).not.toMatch(/para caber|\d|prompt|caracter/i);
    }
  });

  it("versões 2 e 3: a frase fixa, sem afirmar categoria por categoria", () => {
    expect(combinacoes).toHaveLength(31);
    for (const combinacao of combinacoes) {
      const soAdjetivos = combinacao.length === 1 && combinacao[0] === "adjetivos";
      expect(linhaDoQueSaiu(combinacao), combinacao.join(",")).toBe(
        soAdjetivos ? LINHA_SAIRAM_ADJETIVOS : LINHA_SAIRAM_DETALHES,
      );
    }
    // duas frases para as 31 combinações: a linha não muda com o que o servidor diz que saiu
    expect(new Set(combinacoes.map((s) => linhaDoQueSaiu(s)))).toEqual(
      new Set([LINHA_SAIRAM_ADJETIVOS, LINHA_SAIRAM_DETALHES]),
    );
    // texto sem câmera (versão 2) e com tudo (versão 3): a mesma frase, com "como"
    expect(linhaDoQueSaiu(["adjetivos", "efeitos", "gesto"])).toBe(
      linhaDoQueSaiu([...CATEGORIAS_DO_ENCURTAR]),
    );
    expect(LINHA_SAIRAM_DETALHES).toContain("saíram detalhes como ");
    // nem a lista antiga ("saíram: X e Y"), nem a frase que atribuía o corte à IA
    for (const linha of [LINHA_SAIRAM_ADJETIVOS, LINHA_SAIRAM_DETALHES]) {
      expect(linha).not.toMatch(/saíram:|gestos secundários|a IA tirou/);
    }
    // na tela: a linha aparece depois do Encurtar que encurtou, nas três versões
    for (const [saiu, linha] of [
      [["adjetivos"], LINHA_SAIRAM_ADJETIVOS],
      [["adjetivos", "efeitos", "gesto"], LINHA_SAIRAM_DETALHES],
      [[...CATEGORIAS_DO_ENCURTAR], LINHA_SAIRAM_DETALHES],
    ] as const) {
      const estado = linhasDepoisDeMelhorar(
        SEM_LINHAS,
        { ...base, text: "B", antes: "A", noAlvo: true, encurtadoPeloAlvo: true, saiu, alvo: 300 },
        "cena-1",
      );
      expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual([linha]);
    }
  });

  it("encurtou sem o servidor poder afirmar o que saiu (saiu vazio): a linha de conferir", () => {
    // uma versão anterior à escolhida veio vazia, perdeu algo ou escreveu palavra nova: saiu []
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "B",
        antes: "A",
        noAlvo: true,
        encurtadoPeloAlvo: true,
        saiu: [],
        alvo: 300,
      },
      "cena-1",
    );
    expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    expect(LINHA_ENCURTADO_PELO_ALVO).toBe(
      "O texto foi encurtado. Confira se ficou tudo o que você pediu.",
    );
    // o mesmo no texto acima do limite, sem alvo
    const semAlvo = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "B",
        antes: "A",
        noAlvo: null,
        encurtadoParaCaber: true,
        saiu: [],
        alvo: null,
      },
      "cena-1",
    );
    expect(semAlvo.linhas).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
  });

  it("lê saiu e nao_encurtou_seguro da resposta, sem confiar no formato", () => {
    expect(lerLimiteDaCena({ saiu: ["luz", "foo", "adjetivos", "luz"] }).saiu).toEqual([
      "adjetivos",
      "luz",
    ]);
    expect(lerLimiteDaCena({}).saiu).toEqual([]);
    expect(lerLimiteDaCena({ saiu: "luz" }).saiu).toEqual([]);
    expect(lerSaiu(["gesto", "efeitos"])).toEqual(["efeitos", "gesto"]);
    expect(lerLimiteDaCena({ nao_encurtou_seguro: true }).naoEncurtouSeguro).toBe(true);
    expect(lerLimiteDaCena({ nao_encurtou_seguro: false }).naoEncurtouSeguro).toBe(false);
    expect(lerLimiteDaCena({}).naoEncurtouSeguro).toBeNull();
    expect(lerLimiteDaCena({ nao_encurtou_seguro: "true" }).naoEncurtouSeguro).toBeNull();
  });

  it("nomes que sumiram entram na linha “saiu do seu pedido”; sem o campo, a conferência de antes", () => {
    const comNomes = lerConferencia({ ...c, nomes_faltando: ["Nike Air", 3, " "] });
    expect(comNomes?.nomes_faltando).toEqual(["Nike Air"]);
    expect(linhasDaConferencia(comNomes)).toEqual([
      "Confira: saiu do seu pedido “Aberto” e Nike Air.",
    ]);
    expect(Object.keys(lerConferencia(c) ?? {})).not.toContain("nomes_faltando");
  });

  it("encurtou: a linha do que saiu no lugar da de conferir; sem o que saiu, a de conferir", () => {
    expect(linhasDaMelhoria(null, false, true, true, null, ["luz"])).toEqual([
      LINHA_SAIRAM_DETALHES,
    ]);
    expect(linhasDaMelhoria(null, false, true, true, null, ["adjetivos"])).toEqual([
      LINHA_SAIRAM_ADJETIVOS,
    ]);
    expect(linhasDaMelhoria(null, false, true, true, null, [])).toEqual([
      LINHA_ENCURTADO_PELO_ALVO,
    ]);
    expect(linhasDaMelhoria(null, false, true, true)).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
    // não chegou ao alvo: depois da do que saiu
    expect(linhasDaMelhoria(c, true, false, true, null, ["adjetivos", "luz"])).toEqual([
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO,
      LINHA_SAIRAM_DETALHES,
      LINHA_NAO_ENCURTOU,
    ]);
    // não encurtou: o que a IA disse que tirou não aparece
    expect(linhasDaMelhoria(null, false, true, false, null, ["luz"])).toEqual([]);
    // na resposta que mudou o texto
    const mudou = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "B",
        antes: "A",
        noAlvo: true,
        encurtadoPeloAlvo: true,
        saiu: ["luz"],
        alvo: 300,
      },
      "cena-1",
    );
    expect(mudou.linhas).toEqual([LINHA_SAIRAM_DETALHES]);
  });

  it("voltou o texto da pessoa por segurança: só a linha dela, no lugar das do alvo", () => {
    expect(LINHA_NAO_ENCURTOU_SEGURO).toBe(
      "Não deu para encurtar sem tirar algo que você escreveu. Corte um trecho à mão.",
    );
    expect(LINHA_NAO_ENCURTOU_SEGURO).not.toMatch(/para caber|\d|prompt|caracter|servidor|IA/i);
    expect(linhasDaMelhoria(c, true, false, true, true, ["luz"], true)).toEqual([
      ...linhasDaConferencia(c),
      LINHA_ENCURTADO,
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
    // o texto voltou igual: a linha aparece sem o Voltar (o campo não fica mudo)
    const igual = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        noAlvo: false,
        naoEncurtouSeguro: true,
        alvo: 300,
      },
      "cena-1",
    );
    expect(igual.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
    expect(linhasNaTela(igual, "A cena.", "cena-1", false, 300)).toEqual([
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
    // mesmo dentro do alvo (o texto da pessoa já cabia), a linha diz o que houve
    const dentro = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        noAlvo: true,
        naoEncurtouSeguro: true,
        alvo: 300,
      },
      "cena-1",
    );
    expect(dentro.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
    // as regras de sumiço: alvo mudou ou sumiu, editou, trocou de cena
    expect(linhasNaTela(igual, "A cena.", "cena-1", false, 250)).toEqual([]);
    expect(linhasNaTela(igual, "A cena.", "cena-1", false, undefined)).toEqual([]);
    expect(linhasNaTela(igual, "A cena editada.", "cena-1", false, 300)).toEqual([]);
    expect(linhasNaTela(igual, "A cena.", "cena-2", false, 300)).toEqual([]);
    // depois de um Encurtar que tirou algo, outro que voltou o texto por segurança: fica a
    // conferência, e as linhas do alvo dão lugar à dele
    const antes = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        conferencia: c,
        text: "B",
        antes: "A",
        noAlvo: false,
        encurtadoPeloAlvo: true,
        saiu: ["luz"],
        alvo: 300,
      },
      "cena-1",
    );
    expect(antes.linhas).toEqual([
      ...linhasDaConferencia(c),
      LINHA_SAIRAM_DETALHES,
      LINHA_NAO_ENCURTOU,
    ]);
    const seguro = linhasDepoisDeMelhorar(
      antes,
      { ...base, text: "B", antes: "B", noAlvo: false, naoEncurtouSeguro: true, alvo: 300 },
      "cena-1",
    );
    expect(seguro.linhas).toEqual([...linhasDaConferencia(c), LINHA_NAO_ENCURTOU_SEGURO]);
    // o Encurtar seguinte encurtou de verdade: a linha de segurança sai
    const deNovo = linhasDepoisDeMelhorar(
      seguro,
      {
        ...base,
        text: "C",
        antes: "B",
        noAlvo: true,
        encurtadoPeloAlvo: true,
        saiu: ["efeitos"],
        alvo: 300,
      },
      "cena-1",
    );
    expect(deNovo.linhas).toEqual([LINHA_SAIRAM_DETALHES]);
    // mantido: nenhuma linha
    expect(
      linhasDepoisDeMelhorar(
        SEM_LINHAS,
        {
          ...base,
          mantido: true,
          text: "A",
          antes: "A",
          noAlvo: false,
          naoEncurtouSeguro: true,
          alvo: 300,
        },
        "cena-1",
      ).linhas,
    ).toEqual([]);
  });

  it.each([
    { versao: "versão 1", saiu: ["adjetivos"], linha: LINHA_SAIRAM_ADJETIVOS },
    { versao: "versões 2 e 3", saiu: ["adjetivos", "luz"], linha: LINHA_SAIRAM_DETALHES },
  ])(
    "a linha do que saiu ($versao) segue as regras de sumiço das linhas do alvo",
    ({ saiu, linha }) => {
      const estado = linhasDepoisDeMelhorar(
        SEM_LINHAS,
        {
          ...base,
          conferencia: c,
          text: "B",
          antes: "A",
          noAlvo: false,
          encurtadoPeloAlvo: true,
          saiu,
          alvo: 300,
        },
        "cena-1",
      );
      const doAlvo = [linha, LINHA_NAO_ENCURTOU];
      expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual([
        ...linhasDaConferencia(c),
        ...doAlvo,
      ]);
      // o alvo mudou ou sumiu: as do alvo somem, a conferência fica
      expect(linhasNaTela(estado, "B", "cena-1", true, 280)).toEqual(linhasDaConferencia(c));
      expect(linhasNaTela(estado, "B", "cena-1", true, undefined)).toEqual(linhasDaConferencia(c));
      // editou ou trocou de cena: tudo some
      expect(linhasNaTela(estado, "B editado", "cena-1", true, 300)).toEqual([]);
      expect(linhasNaTela(estado, "B", "cena-2", true, 300)).toEqual([]);
      // chegou ao alvo e a tela tirou o alvo: a do que saiu fica
      const chegou = linhasDepoisDeMelhorar(
        SEM_LINHAS,
        {
          ...base,
          text: "B",
          antes: "A",
          noAlvo: true,
          encurtadoPeloAlvo: true,
          saiu,
          alvo: 300,
        },
        "cena-1",
      );
      expect(linhasNaTela(chegou, "B", "cena-1", true, undefined)).toEqual([linha]);
      expect(linhasNaTela(chegou, "B", "cena-1", true, 280)).toEqual([]);
      // Melhorar comum depois, texto igual: a do que saiu continua
      const comum = linhasDepoisDeMelhorar(
        chegou,
        { ...base, text: "B", antes: "B", noAlvo: null },
        "cena-1",
      );
      expect(linhasNaTela(comum, "B", "cena-1", true, undefined)).toEqual([linha]);
      // outro Encurtar com o texto igual e outro alvo: a do alvo antigo não passa
      const outroAlvo = linhasDepoisDeMelhorar(
        estado,
        { ...base, text: "B", antes: "B", noAlvo: false, alvo: 280 },
        "cena-1",
      );
      expect(outroAlvo.linhas).toEqual([...linhasDaConferencia(c), LINHA_NAO_ENCURTOU]);
    },
  );

  it("o Melhorar comum nunca manda alvo; só o clique do Encurtar, com o alvo validado", () => {
    const campo = contextoDoMelhorar({
      modelo: "kwaivgi/kling-v4.0",
      contexto: "cena_sem_imagem",
      formato: "9:16",
      alvo: 300,
      max: 900,
    });
    expect(campo?.alvo).toBe(300);
    const semAlvo = { modelo: "kwaivgi/kling-v4.0", contexto: "cena_sem_imagem", formato: "9:16" };
    // sem argumento (o botão do campo, ou melhorarRef.current()): sem alvo, mesmo que o campo tenha
    expect(contextoDoPedido(campo)).toEqual(semAlvo);
    expect(contextoDoPedido(campo, undefined, 900)).toEqual(semAlvo);
    expect(
      corpoDoMelhorar({ text: "t", kind: "scene", max: 900, contexto: contextoDoPedido(campo) }),
    ).toEqual({ text: "t", kind: "scene", max: 900, contexto_modelo: semAlvo });
    // com alvo (melhorarRef.current({ alvo })): o alvo do clique, validado
    expect(contextoDoPedido(campo, 250, 900)).toEqual({ ...semAlvo, alvo: 250 });
    expect(contextoDoPedido(campo, 20)).toEqual({ ...semAlvo, alvo: 20 });
    for (const alvo of [19, 901, 250.5, Number.NaN, null]) {
      expect(contextoDoPedido(campo, alvo, 900), String(alvo)).toEqual(semAlvo);
    }
    // fora da cena, nunca; sem contexto, nada
    const ideia = contextoDoMelhorar({ contexto: "video_inteiro" });
    expect(contextoDoPedido(ideia, 250, 900)).toEqual({ contexto: "video_inteiro" });
    expect(contextoDoPedido(null, 250, 900)).toBeNull();
    // não muda o contexto do campo
    expect(campo?.alvo).toBe(300);
  });
});

describe("sem alvo, acima do limite: o corte declarado e protegido (17/11/2026)", () => {
  const base = { mantido: false, conferencia: null, cortado: false, noAlvo: null };

  it("lê encurtado_para_caber da resposta (boolean ou null)", () => {
    expect(lerLimiteDaCena({ encurtado_para_caber: true }).encurtadoParaCaber).toBe(true);
    expect(lerLimiteDaCena({ encurtado_para_caber: false }).encurtadoParaCaber).toBe(false);
    expect(lerLimiteDaCena({}).encurtadoParaCaber).toBeNull();
    expect(lerLimiteDaCena({ encurtado_para_caber: "true" }).encurtadoParaCaber).toBeNull();
  });

  it.each([
    { versao: "versão 1", saiu: ["adjetivos"], linha: LINHA_SAIRAM_ADJETIVOS },
    { versao: "versões 2 e 3", saiu: ["luz", "efeitos"], linha: LINHA_SAIRAM_DETALHES },
  ])(
    "a IA encurtou para caber: a linha do que saiu ($versao), com as regras das linhas comuns",
    ({ saiu, linha }) => {
      const estado = linhasDepoisDeMelhorar(
        SEM_LINHAS,
        {
          ...base,
          text: "B",
          antes: "A",
          encurtadoParaCaber: true,
          saiu,
          alvo: null,
        },
        "cena-1",
      );
      expect(estado.linhas).toEqual([linha]);
      expect(Object.keys(estado).sort()).toEqual(["campoId", "devolvido", "linhas"]);
      // aparece com o Voltar, com ou sem alvo de agora no campo (não é do alvo)
      expect(linhasNaTela(estado, "B", "cena-1", true)).toEqual([linha]);
      expect(linhasNaTela(estado, "B", "cena-1", true, 300)).toEqual([linha]);
      // some ao editar e ao trocar de cena
      expect(linhasNaTela(estado, "B editado", "cena-1", true)).toEqual([]);
      expect(linhasNaTela(estado, "B", "cena-2", true)).toEqual([]);
      // sem o que saiu, a de conferir
      expect(
        linhasDepoisDeMelhorar(
          SEM_LINHAS,
          { ...base, text: "B", antes: "A", encurtadoParaCaber: true, saiu: [] },
          "cena-1",
        ).linhas,
      ).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
      // não encurtou: nada
      expect(
        linhasDepoisDeMelhorar(
          SEM_LINHAS,
          { ...base, text: "B", antes: "A", encurtadoParaCaber: false, saiu: ["luz"] },
          "cena-1",
        ).linhas,
      ).toEqual([]);
      // Melhorar de novo sem alvo, texto igual: a linha continua
      const deNovo = linhasDepoisDeMelhorar(estado, { ...base, text: "B", antes: "B" }, "cena-1");
      expect(linhasNaTela(deNovo, "B", "cena-1", true, 300)).toEqual([linha]);
    },
  );

  it("voltou o texto da pessoa: a linha de segurança, sem o Voltar e com as regras comuns", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena longa.",
        antes: "A cena longa.",
        naoEncurtouSeguro: true,
        encurtadoParaCaber: false,
        saiu: [],
      },
      "cena-1",
    );
    expect(estado.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
    // o texto voltou igual (sem Voltar): a linha aparece, com ou sem alvo de agora
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false)).toEqual([
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false, 300)).toEqual([
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
    // some ao editar e ao trocar de cena
    expect(linhasNaTela(estado, "A cena longa editada.", "cena-1", false)).toEqual([]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-2", false)).toEqual([]);
    // o Melhorar seguinte encurtou: a linha de segurança dá lugar à do que saiu
    const depois = linhasDepoisDeMelhorar(
      estado,
      { ...base, text: "A cena.", antes: "A cena longa.", encurtadoParaCaber: true, saiu: ["luz"] },
      "cena-1",
    );
    expect(depois.linhas).toEqual([LINHA_SAIRAM_DETALHES]);
  });
});

describe("caso comum: o corte que tiraria algo devolve o texto da pessoa (17/11/2026)", () => {
  const base = { mantido: false, conferencia: null, cortado: false, noAlvo: null };

  it("a linha própria, sem jargão; a do Encurtar só com encurtamento pedido", () => {
    expect(LINHA_MELHORAR_SEM_PERDER).toBe(
      // o "Escrever a cena" (Lote 2, 18/11/2026): a cena montada que perderia algo também volta assim
      "Não deu para montar a cena sem perder algo que você escreveu. O seu texto ficou como estava.",
    );
    expect(LINHA_MELHORAR_SEM_PERDER).not.toMatch(/para caber|\d|prompt|caracter|servidor|IA/i);
    expect(linhaDoTextoDeVolta(false)).toBe(LINHA_MELHORAR_SEM_PERDER);
    expect(linhaDoTextoDeVolta(true)).toBe(LINHA_NAO_ENCURTOU_SEGURO);
    expect(linhasDaMelhoria(null, false, null, null, null, null, true, false)).toEqual([
      LINHA_MELHORAR_SEM_PERDER,
    ]);
    // o padrão continua o do Encurtar
    expect(linhasDaMelhoria(null, false, null, null, null, null, true)).toEqual([
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
  });

  it("sem alvo e sem encurtado_para_caber: a linha do caso comum, que segue as regras comuns", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, text: "A cena.", antes: "A cena.", naoEncurtouSeguro: true },
      "cena-1",
    );
    expect(estado.linhas).toEqual([LINHA_MELHORAR_SEM_PERDER]);
    // o texto voltou igual (sem Voltar): aparece, com ou sem alvo de agora no campo
    expect(linhasNaTela(estado, "A cena.", "cena-1", false)).toEqual([LINHA_MELHORAR_SEM_PERDER]);
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 300)).toEqual([
      LINHA_MELHORAR_SEM_PERDER,
    ]);
    // some ao editar e ao trocar de cena
    expect(linhasNaTela(estado, "A cena editada.", "cena-1", false)).toEqual([]);
    expect(linhasNaTela(estado, "A cena.", "cena-2", false)).toEqual([]);
    // o Melhorar seguinte deu certo: a linha sai
    const depois = linhasDepoisDeMelhorar(
      estado,
      { ...base, text: "A cena organizada.", antes: "A cena." },
      "cena-1",
    );
    expect(depois.linhas).toEqual([]);
  });

  it("com alvo, ou com encurtado_para_caber na resposta: a linha do Encurtar", () => {
    const comAlvo = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        noAlvo: false,
        naoEncurtouSeguro: true,
        alvo: 300,
      },
      "cena-1",
    );
    expect(comAlvo.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
    const paraCaber = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        naoEncurtouSeguro: true,
        encurtadoParaCaber: false,
      },
      "cena-1",
    );
    expect(paraCaber.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
  });
});

describe("Encurtar: o mínimo sem tirar ação (17/11/2026)", () => {
  const base = { mantido: false, conferencia: null, cortado: false, noAlvo: null };
  const COM_ALVO =
    "Sem tirar nenhuma ação, o mais curto fica com 318 caracteres. Para chegar a 300, corte uma ação à mão.";
  const SEM_ALVO =
    "Sem tirar nenhuma ação, o mais curto fica com 318 caracteres. Corte uma ação à mão para caber no limite.";

  it("lê minimo_sem_tirar_acao: só inteiro positivo", () => {
    expect(lerLimiteDaCena({ minimo_sem_tirar_acao: 318 }).minimoSemTirarAcao).toBe(318);
    for (const ruim of [0, -5, 318.5, Number.NaN, "318", null, undefined, true]) {
      expect(
        lerLimiteDaCena({ minimo_sem_tirar_acao: ruim }).minimoSemTirarAcao,
        String(ruim),
      ).toBeNull();
    }
  });

  it("a linha: com o alvo do Encurtar e sem alvo; milhar no pt-BR; sem jargão", () => {
    expect(linhaDoMinimo(318, 300)).toBe(COM_ALVO);
    expect(linhaDoMinimo(318)).toBe(SEM_ALVO);
    expect(linhaDoMinimo(318, null)).toBe(SEM_ALVO);
    expect(linhaDoMinimo(1318, 1200)).toBe(
      "Sem tirar nenhuma ação, o mais curto fica com 1.318 caracteres. Para chegar a 1.200, corte uma ação à mão.",
    );
    // o mínimo já dentro do alvo (não coube no modelo): a frase sem alvo
    expect(linhaDoMinimo(290, 300)).toBe(
      "Sem tirar nenhuma ação, o mais curto fica com 290 caracteres. Corte uma ação à mão para caber no limite.",
    );
    expect(COM_ALVO).not.toMatch(/prompt|servidor|IA|versão|modelo/i);
    // no lugar da linha de segurança do Encurtar; o caso comum e o mínimo inválido não mudam
    expect(linhaDoTextoDeVolta(true, 318, 300)).toBe(COM_ALVO);
    expect(linhaDoTextoDeVolta(true, 318)).toBe(SEM_ALVO);
    expect(linhaDoTextoDeVolta(true, null, 300)).toBe(LINHA_NAO_ENCURTOU_SEGURO);
    expect(linhaDoTextoDeVolta(true, 0, 300)).toBe(LINHA_NAO_ENCURTOU_SEGURO);
    expect(linhaDoTextoDeVolta(false, 318, 300)).toBe(LINHA_MELHORAR_SEM_PERDER);
    expect(linhasDaMelhoria(null, false, false, null, null, null, true, true, 318, 300)).toEqual([
      COM_ALVO,
    ]);
    // sem nao_encurtou_seguro, o mínimo não aparece
    expect(linhasDaMelhoria(null, false, false, null, null, null, null, true, 318, 300)).toEqual([
      LINHA_NAO_ENCURTOU,
    ]);
  });

  it("com alvo: no lugar da de segurança, sem o Voltar, e com as regras de sumiço das linhas do alvo", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        noAlvo: false,
        naoEncurtouSeguro: true,
        minimoSemTirarAcao: 318,
        alvo: 300,
      },
      "cena-1",
    );
    expect(estado.linhas).toEqual([COM_ALVO]);
    // o texto voltou igual (sem Voltar): a linha aparece
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 300)).toEqual([COM_ALVO]);
    // alvo mudou ou sumiu, editou, trocou de cena: some
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 250)).toEqual([]);
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, undefined)).toEqual([]);
    expect(linhasNaTela(estado, "A cena editada.", "cena-1", false, 300)).toEqual([]);
    expect(linhasNaTela(estado, "A cena.", "cena-2", false, 300)).toEqual([]);
    // o texto veio diferente (espaço das pontas): o mesmo, pelo caminho do texto que mudou
    const mudou = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena. ",
        noAlvo: false,
        naoEncurtouSeguro: true,
        minimoSemTirarAcao: 318,
        alvo: 300,
      },
      "cena-1",
    );
    expect(mudou.linhas).toEqual([COM_ALVO]);
    // outro Encurtar com o texto igual: a linha do mínimo antiga dá lugar à nova
    const outro = linhasDepoisDeMelhorar(
      estado,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        noAlvo: false,
        naoEncurtouSeguro: true,
        alvo: 280,
      },
      "cena-1",
    );
    expect(outro.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
    // o Encurtar seguinte encurtou: a linha do mínimo sai
    const encurtou = linhasDepoisDeMelhorar(
      estado,
      {
        ...base,
        text: "Cena.",
        antes: "A cena.",
        noAlvo: true,
        encurtadoPeloAlvo: true,
        saiu: [],
        alvo: 300,
      },
      "cena-1",
    );
    expect(encurtou.linhas).toEqual([LINHA_ENCURTADO_PELO_ALVO]);
  });

  it("sem alvo (acima do limite): a frase de caber no limite, com as regras das linhas comuns", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena longa.",
        antes: "A cena longa.",
        naoEncurtouSeguro: true,
        encurtadoParaCaber: false,
        saiu: [],
        minimoSemTirarAcao: 318,
      },
      "cena-1",
    );
    expect(estado.linhas).toEqual([SEM_ALVO]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false)).toEqual([SEM_ALVO]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false, 300)).toEqual([SEM_ALVO]);
    expect(linhasNaTela(estado, "A cena longa editada.", "cena-1", false)).toEqual([]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-2", false)).toEqual([]);
    // no caso comum (sem encurtamento pedido) o mínimo não muda a linha
    const comum = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        naoEncurtouSeguro: true,
        minimoSemTirarAcao: 318,
      },
      "cena-1",
    );
    expect(comum.linhas).toEqual([LINHA_MELHORAR_SEM_PERDER]);
  });
});

describe("sem alvo: a trava do pedido longo vale só com o limite do pedido (17/11/2026)", () => {
  const base = { mantido: false, conferencia: null, cortado: false, noAlvo: null };
  const SEM_ALVO =
    "Sem tirar nenhuma ação, o mais curto fica com 318 caracteres. Corte uma ação à mão para caber no limite.";
  const COM_ALVO =
    "Sem tirar nenhuma ação, o mais curto fica com 318 caracteres. Para chegar a 300, corte uma ação à mão.";
  const trava = (extra: { minimoSemTirarAcao?: number; max?: number | null }) =>
    linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena longa.",
        antes: "A cena longa.",
        naoEncurtouSeguro: true,
        encurtadoParaCaber: false,
        saiu: [],
        ...extra,
      },
      "cena-1",
    );

  it("a linha do mínimo: aparece; o limite muda, some; volta ao mesmo, reaparece", () => {
    const estado = trava({ minimoSemTirarAcao: 318, max: 500 });
    expect(estado.linhas).toEqual([SEM_ALVO]);
    expect(estado.max).toBe(500);
    const naTela = (max?: number | null, alvo?: number) =>
      linhasNaTela(estado, "A cena longa.", "cena-1", false, alvo, max);
    expect(naTela(500)).toEqual([SEM_ALVO]);
    // o alvo de agora não decide (a melhoria foi pedida sem alvo)
    expect(naTela(500, 300)).toEqual([SEM_ALVO]);
    // trocou de modelo: o limite mudou (ou sumiu) e o texto passa a caber; a linha some
    expect(naTela(800)).toEqual([]);
    expect(naTela(undefined)).toEqual([]);
    expect(naTela(null)).toEqual([]);
    // voltou ao mesmo limite: reaparece (como com o alvo)
    expect(naTela(500)).toEqual([SEM_ALVO]);
  });

  it("a linha de não deu para encurtar sem tirar algo: as mesmas regras", () => {
    const estado = trava({ max: 500 });
    expect(estado.linhas).toEqual([LINHA_NAO_ENCURTOU_SEGURO]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false, undefined, 500)).toEqual([
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false, undefined, 800)).toEqual([]);
    expect(linhasNaTela(estado, "A cena longa.", "cena-1", false, undefined, 500)).toEqual([
      LINHA_NAO_ENCURTOU_SEGURO,
    ]);
    // editar e trocar de cena continuam valendo
    expect(linhasNaTela(estado, "A cena longa editada.", "cena-1", false, undefined, 500)).toEqual(
      [],
    );
    expect(linhasNaTela(estado, "A cena longa.", "cena-2", false, undefined, 500)).toEqual([]);
  });

  it("sem o limite do pedido (não veio, ou inválido): como antes, a linha fica", () => {
    for (const max of [undefined, null, 0, 500.5]) {
      const estado = trava({ minimoSemTirarAcao: 318, max });
      expect("max" in estado, String(max)).toBe(false);
      expect(linhasNaTela(estado, "A cena longa.", "cena-1", false, undefined, 800)).toEqual([
        SEM_ALVO,
      ]);
    }
  });

  it("com alvo, nada muda: o limite não é guardado e a regra é a do alvo", () => {
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        text: "A cena.",
        antes: "A cena.",
        noAlvo: false,
        naoEncurtouSeguro: true,
        minimoSemTirarAcao: 318,
        alvo: 300,
        max: 500,
      },
      "cena-1",
    );
    expect(estado.linhas).toEqual([COM_ALVO]);
    expect("max" in estado).toBe(false);
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 300, 800)).toEqual([COM_ALVO]);
    expect(linhasNaTela(estado, "A cena.", "cena-1", false, 250, 500)).toEqual([]);
  });

  it("as outras linhas não dependem do limite: conferência, encurtado para caber e o que saiu", () => {
    const c = {
      tem_que_aparecer: ["3"],
      sumiram: [],
      numeros_faltando: [],
      inventados: ["“oi”"],
    };
    const estado = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      {
        ...base,
        conferencia: c,
        cortado: true,
        text: "B",
        antes: "A",
        encurtadoParaCaber: true,
        saiu: ["luz"],
        max: 500,
      },
      "cena-1",
    );
    const esperado = [...linhasDaConferencia(c), LINHA_ENCURTADO, LINHA_SAIRAM_DETALHES];
    expect(estado.linhas).toEqual(esperado);
    expect(linhasNaTela(estado, "B", "cena-1", true, undefined, 500)).toEqual(esperado);
    expect(linhasNaTela(estado, "B", "cena-1", true, undefined, 800)).toEqual(esperado);
    // a do caso comum ("Não deu para melhorar…") também não: não fala do limite
    const comum = linhasDepoisDeMelhorar(
      SEM_LINHAS,
      { ...base, text: "A cena.", antes: "A cena.", naoEncurtouSeguro: true, max: 500 },
      "cena-1",
    );
    expect(linhasNaTela(comum, "A cena.", "cena-1", false, undefined, 800)).toEqual([
      LINHA_MELHORAR_SEM_PERDER,
    ]);
  });
});

describe("Escrever a cena (Lote 2, 18/11/2026)", () => {
  it("lê o acrescentado: só textos, até 6; ausente = null", () => {
    expect(lerAcrescentado(undefined)).toBeNull();
    expect(lerAcrescentado("câmera")).toBeNull();
    expect(lerAcrescentado([])).toEqual([]);
    expect(lerAcrescentado([" câmera aproximando ", 3, "", "luz quente"])).toEqual([
      "câmera aproximando",
      "luz quente",
    ]);
    expect(lerAcrescentado(["a", "b", "c", "d", "e", "f", "g"])).toHaveLength(ACRESCENTADO_MAX);
  });

  it("a linha da sugestão diz o que a IA acrescentou; sem itens, a curta", () => {
    expect(linhaDaSugestao(["câmera aproximando devagar", "luz quente da manhã"])).toBe(
      "Sugestão da IA, para você conferir e mudar aqui mesmo: câmera aproximando devagar e luz quente da manhã.",
    );
    expect(linhaDaSugestao([])).toBe(LINHA_SUGESTAO_SEM_ITENS);
    expect(linhaDaSugestao(null)).toBe("Sugestão da IA: confira e mude aqui mesmo.");
    // os seis itens aparecem, sem "e mais"
    expect(linhaDaSugestao(["a", "b", "c", "d", "e", "f"])).not.toMatch(/e mais/);
  });

  it("modelo trocado e o status de quando escreve", () => {
    expect(linhaDoModeloTrocado("Kling 4.0")).toBe(
      "A cena foi escrita para o Kling 4.0. Clique em Escrever a cena para escrever de novo.",
    );
    expect(linhaDoModeloTrocado(null)).toMatch(/^A cena foi escrita para outro modelo\./);
    expect(statusDoEscreverACena("Veo 3.1")).toBe(
      "Montando a cena a partir da sua ideia, pelo guia do Veo 3.1. Leva alguns segundos.",
    );
  });

  it("a cena escrita vale enquanto o campo tem o texto devolvido, no mesmo assunto", () => {
    const m = {
      text: "Cena montada.",
      antes: "ideia",
      acrescentado: ["luz"],
      naoEncurtouSeguro: null,
    };
    const escrita = cenaEscritaDepois(m, { id: "kling", nome: "Kling 4.0" }, "cena-1");
    expect(escrita).not.toBeNull();
    expect(linhasDaCenaEscrita(escrita, "Cena montada.", "cena-1", "kling")).toEqual({
      sugestao: "Sugestão da IA, para você conferir e mudar aqui mesmo: luz.",
      modeloTrocado: null,
    });
    // trocou o modelo: a linha de escrever de novo
    expect(linhasDaCenaEscrita(escrita, "Cena montada.", "cena-1", "veo").modeloTrocado).toBe(
      linhaDoModeloTrocado("Kling 4.0"),
    );
    // editou o texto ou trocou de cena: somem
    expect(linhasDaCenaEscrita(escrita, "Cena montada!", "cena-1", "veo")).toEqual({
      sugestao: null,
      modeloTrocado: null,
    });
    expect(linhasDaCenaEscrita(escrita, "Cena montada.", "cena-2", "kling").sugestao).toBeNull();
    // o texto não mudou, ou voltou o texto da pessoa por segurança: nada
    expect(
      cenaEscritaDepois({ ...m, text: "ideia" }, { id: "kling", nome: null }, "cena-1"),
    ).toBeNull();
    expect(
      cenaEscritaDepois({ ...m, naoEncurtouSeguro: true }, { id: "kling", nome: null }, "cena-1"),
    ).toBeNull();
    // a IA montou a cena sem acrescentar nada: a cena escrita vale, com a lista vazia
    expect(
      cenaEscritaDepois({ ...m, acrescentado: [] }, { id: null, nome: null }, undefined)
        ?.acrescentado,
    ).toEqual([]);
  });

  it("encurtar não é escrever: sem 'Cena escrita' depois do Encurtar a cena", () => {
    const m = {
      text: "Cena curta.",
      antes: "Cena longa demais.",
      acrescentado: null as string[] | null,
      naoEncurtouSeguro: null,
    };
    const modelo = { id: "kling", nome: "Kling 4.0" };
    // o Encurtar da faixa (com alvo) e o da trava (acima do limite) voltam sem `acrescentado`
    expect(cenaEscritaDepois({ ...m, alvo: 300 }, modelo, "cena-1")).toBeNull();
    expect(cenaEscritaDepois({ ...m, encurtadoParaCaber: true }, modelo, "cena-1")).toBeNull();
    // a função antiga (sem `acrescentado`) também não vira "cena escrita"
    expect(cenaEscritaDepois(m, modelo, "cena-1")).toBeNull();
    // mesmo que viesse `acrescentado`, alvo ou corte para caber dizem que foi encurtamento
    expect(
      cenaEscritaDepois({ ...m, acrescentado: ["luz"], alvo: 300 }, modelo, "cena-1"),
    ).toBeNull();
  });
});
