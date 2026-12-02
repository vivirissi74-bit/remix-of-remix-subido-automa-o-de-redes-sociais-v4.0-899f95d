import { describe, expect, it } from "vitest";

import {
  loteParado,
  marcaDaPilha,
  acessoAoSlide,
  avisoDeChamadas,
  comPrazo,
  desfazerEmTodos,
  pedeConfirmacaoDeTodos,
  pedidoDoQueFaltou,
  proximoDaRodada,
  resumoDoDesfazer,
  confirmacaoDeTodos,
  erroDoSlide,
  fraseDasImagensDoAlcance,
  fraseDoQueAIaViu,
  fraseFinal,
  iaPelaChave,
  lerConferencia,
  resumoDaRodada,
  rodarEmTodos,
  avisoSoAdmin,
  explicacaoDasFotos,
  fimDoLote,
  indicesComLugarDeFoto,
  pedeFoto,
  rotuloDoLote,
  slideDeModelo,
  slidesSemFoto,
  confereFotoNova,
  estadoDaFotoPedida,
  FALTA_DA_FOTO,
  fotoDoSlideNaPeca,
  fotoSemSegundaTentativa,
  fraseDaFotoQueNaoAtendeu,
  passoDaFoto,
  acaoDaFotoPedida,
  FOTO_DEMORANDO,
  fotoEmConferencia,
  fraseDaSegundaFoto,
  PROXIMO_DA_FOTO_QUE_NAO_ATENDEU,
  avisoDoDesenhoDeNovo,
  caminhoDoTexto,
  tetoDeTexto,
} from "./slide-edit";
import { CHAMADAS_DE_TEXTO_DA_EDICAO } from "../../supabase/functions/_shared/slide-camadas";

const planta = { plan: { papel: "miolo", fundo: "#fff", blocos: [] } };

describe("acesso ao slide", () => {
  it("peça em revisão: qualquer usuário edita", () => {
    expect(acessoAoSlide("draft", false)).toBe("editar");
  });
  it("aprovada ou publicada: só admin", () => {
    expect(acessoAoSlide("approved", false)).toBe("so-admin");
    expect(acessoAoSlide("published", false)).toBe("so-admin");
    expect(acessoAoSlide("approved", true)).toBe("editar");
    expect(avisoSoAdmin("approved")).toBe("Peça aprovada: só um administrador altera.");
    expect(avisoSoAdmin("published")).toBe("Peça publicada: só um administrador altera.");
  });
});

describe("fim do lote de fotos", () => {
  it("só a passagem de running para done ou error conta", () => {
    expect(fimDoLote({ status: "running" }, { status: "done" })).toBe("ok");
    expect(fimDoLote({ status: "running" }, { status: "error" })).toBe("com-falha");
    expect(fimDoLote({ status: "done" }, { status: "done" })).toBeNull();
    expect(fimDoLote(undefined, { status: "done" })).toBeNull();
    expect(fimDoLote({ status: "running" }, { status: "running" })).toBeNull();
  });
});

describe("botão do lote", () => {
  const base = {
    editorial: false,
    isCarousel: true,
    deModelo: false,
    faltam: 3,
    gerando: false,
  };
  it("mostra o gerúndio enquanto roda", () => {
    expect(rotuloDoLote({ ...base, gerando: true })).toBe("Gerando capa…");
    expect(rotuloDoLote({ ...base, deModelo: true, gerando: true })).toBe("Gerando fotos…");
    expect(rotuloDoLote({ ...base, isCarousel: false, gerando: true })).toBe("Gerando fotos…");
  });
  it("parado, diz quantas fotos faltam (só a primeira geração)", () => {
    expect(rotuloDoLote({ ...base, deModelo: true })).toBe("Gerar fotos (3)");
    expect(rotuloDoLote({ ...base, deModelo: true, faltam: 1 })).toBe("Gerar a foto que falta");
    expect(rotuloDoLote(base)).toBe("Gerar arte da capa");
    expect(rotuloDoLote({ ...base, isCarousel: false, faltam: 6 })).toBe("Gerar fotos (6)");
  });
  it("conta só os slides que levam foto e ainda não têm", () => {
    const slides = [
      { index: 0, image_path: "a.png" },
      { index: 1 },
      { index: 2, image_path: null },
      { index: 3 },
    ];
    expect(slidesSemFoto(slides, [0, 1, 2])).toEqual([1, 2]);
    expect(slidesSemFoto(slides, null)).toEqual([1, 2, 3]);
  });
});

describe("pedido que fala de foto", () => {
  it("mostra o custo da imagem quando o pedido cita foto ou imagem", () => {
    expect(pedeFoto("troque a foto por um cão dormindo")).toBe(true);
    expect(pedeFoto("Nova imagem de fundo")).toBe(true);
    expect(pedeFoto("aumente a manchete e ponha um ícone")).toBe(false);
  });
});

describe("explicação das fotos", () => {
  it("peça de modelo não fala em manchete dentro da imagem", () => {
    const texto = explicacaoDasFotos({ isCarousel: true, editorial: true, deModelo: true });
    expect(texto).toContain("O layout e os textos vêm do modelo.");
    expect(texto).toContain("O que mudar neste slide");
    expect(texto).not.toContain("manchete dentro da imagem");
  });
  it("carrossel clássico mantém a capa como arte completa", () => {
    expect(explicacaoDasFotos({ isCarousel: true, editorial: false, deModelo: false })).toContain(
      "arte completa",
    );
  });
  it("editorial não diz que a manchete vai dentro da imagem", () => {
    expect(
      explicacaoDasFotos({ isCarousel: true, editorial: true, deModelo: false }),
    ).not.toContain("dentro da imagem");
  });
});

describe("slides de modelo", () => {
  it("reconhece a planta e só conta os lugares de foto", () => {
    expect(slideDeModelo({ reference: planta })).toBe(true);
    expect(slideDeModelo({ index: 0 })).toBe(false);
    expect(
      indicesComLugarDeFoto([
        { index: 2, visual: "photo", reference: planta },
        { index: 0, visual: "none", reference: planta },
        { index: 1, visual: "photo", reference: planta },
        { index: 3, visual: "photo" },
      ]),
    ).toEqual([1, 2]);
  });
});

describe("o que a IA viu", () => {
  it("lista o slide, o modelo original e as imagens da pessoa", () => {
    expect(fraseDoQueAIaViu({ slide: true, original: true, imagens: 2 })).toBe(
      "A IA viu o slide, o modelo original e 2 imagens suas.",
    );
    expect(fraseDoQueAIaViu({ slide: true, original: false, imagens: 0 })).toBe(
      "A IA viu o slide.",
    );
    expect(fraseDoQueAIaViu({ slide: true, original: false, imagens: 1 })).toBe(
      "A IA viu o slide e 1 imagem sua.",
    );
  });
  it("sem imagem nenhuma não diz nada", () => {
    expect(fraseDoQueAIaViu(undefined)).toBeNull();
    expect(fraseDoQueAIaViu({ slide: false, original: false, imagens: 0 })).toBeNull();
  });
});

describe("erros do campo do slide", () => {
  it("cada código traz o próximo passo", () => {
    expect(
      erroDoSlide("A IA de texto escolhida não leu as imagens.", "invalid_config"),
    ).toMatchObject({
      ajustesIa: true,
      proximo: "Troque a IA em Ajustes › IA e aplique de novo.",
    });
    expect(
      erroDoSlide("A imagem 2 precisa ter até 1568 px no lado maior.", "too_large").ajustesIa,
    ).toBe(false);
    expect(
      erroDoSlide("Não deu para fazer isso neste slide: texto em curva.", "fora_do_alcance")
        .proximo,
    ).toBe("Peça de outro jeito ou mude outra coisa neste slide.");
    const semFoto = erroDoSlide(
      "O modelo de imagem escolhido não edita a partir de foto; use GPT Image ou Gemini Image em Ajustes › IA.",
      "fora_do_alcance",
    );
    expect(semFoto.ajustesIa).toBe(true);
    expect(erroDoSlide("", null)).toEqual({
      texto: "Não deu para editar o slide.",
      proximo: "Tente aplicar de novo.",
      ajustesIa: false,
    });
  });

  it("texto que não cabe numa linha: o próximo passo da frase do servidor aparece uma vez só", () => {
    expect(
      erroDoSlide(
        "O texto “Para quem atende no Instagram.” tem 30 letras e essa linha leva 27. Encurte o texto ou peça uma caixa mais larga.",
        "invalid_edit",
      ),
    ).toEqual({
      texto: "O texto “Para quem atende no Instagram.” tem 30 letras e essa linha leva 27.",
      proximo: "Encurte o texto ou peça uma caixa mais larga.",
      ajustesIa: false,
    });
    // os outros pedidos recusados seguem com o próximo passo de sempre
    expect(erroDoSlide("Cor inválida.", "invalid_edit").proximo).toBe(
      "Escreva o pedido de outro jeito e aplique de novo.",
    );
  });
});

describe("conferência antes/depois", () => {
  it("lê o desfecho e monta a frase final", () => {
    expect(lerConferencia({ atendido: true, corrigiu: false, falta: "" })).toEqual({
      estado: "feito",
    });
    expect(lerConferencia({ atendido: false, corrigiu: true, falta: "x" })).toEqual({
      estado: "corrigido",
    });
    expect(
      lerConferencia({ atendido: false, corrigiu: false, falta: "A manchete segue igual." }),
    ).toEqual({
      estado: "faltou",
      falta: "A manchete segue igual.",
    });
    expect(lerConferencia(null)).toEqual({ estado: "sem-conferencia" });
    expect(fraseFinal({ estado: "feito" }, "Manchete maior.", "Slide")).toBe(
      "Feito: Manchete maior.",
    );
    expect(fraseFinal({ estado: "faltou", falta: "A manchete segue igual." }, "x", "Slide")).toBe(
      "Ficou faltando: A manchete segue igual.",
    );
    expect(fraseFinal({ estado: "sem-conferencia" }, undefined, "Quadro")).toBe(
      "Quadro atualizado.",
    );
  });
});

const erro = (message: string, code: string) => Object.assign(new Error(message), { code });

describe("todos os slides", () => {
  it("aplica em sequência, deixa de fora o que não cabe e junta o resumo", async () => {
    const pedidos: number[] = [];
    const andou: number[] = [];
    const rodada = await rodarEmTodos({
      indices: [0, 1, 2, 3],
      cancelado: () => false,
      aoAndar: (feitos) => andou.push(feitos),
      editar: async (index) => {
        pedidos.push(index);
        if (index === 1)
          throw erro("Não deu para fazer isso neste slide: sem lugar de foto.", "fora_do_alcance");
        if (index === 3)
          throw erro("Não deu para fazer isso neste slide: sem lugar de foto.", "invalid_edit");
        return { resumo: "Feito.", gerar_foto: index === 2, conferir: index === 0 ? ["32%"] : [] };
      },
    });
    expect(pedidos).toEqual([0, 1, 2, 3]);
    expect(andou).toEqual([0, 1, 2, 3, 4]);
    expect(rodada).toMatchObject({ cancelada: false, parouPor: null });
    const resumo = resumoDaRodada(rodada, 4, "slide");
    expect(resumo.titulo).toBe("2 de 4 slides mudaram.");
    expect(resumo.linhas).toEqual([
      "Slides 2 e 4 ficaram de fora: Não deu para fazer isso neste slide: sem lugar de foto.",
    ]);
    expect(resumo.mudaram).toEqual([0, 2]);
    expect(resumo.fotos).toEqual([2]);
    expect(resumo.conferir).toEqual(["32%"]);
  });

  it("erro que valeria para todos para a rodada", async () => {
    const pedidos: number[] = [];
    const rodada = await rodarEmTodos({
      indices: [0, 1, 2],
      cancelado: () => false,
      editar: async (index) => {
        pedidos.push(index);
        if (index === 1) throw erro("Você atingiu o limite de uso desta operação.", "rate_limited");
        return {};
      },
    });
    expect(pedidos).toEqual([0, 1]);
    expect(rodada.parouPor).toBe("Você atingiu o limite de uso desta operação.");
    const resumo = resumoDaRodada(rodada, 3, "slide");
    expect(resumo.titulo).toBe("1 de 3 slides mudou.");
    expect(resumo.linhas).toEqual([
      "Slide 2 ficou de fora: Você atingiu o limite de uso desta operação.",
      "A rodada parou aí: 1 slide não foi pedido.",
    ]);
  });

  it("cancelar deixa o restante sem pedir", async () => {
    let cancelar = false;
    const rodada = await rodarEmTodos({
      indices: [0, 1, 2],
      cancelado: () => cancelar,
      editar: async () => {
        cancelar = true;
        return { resumo: "ok" };
      },
    });
    expect(rodada.cancelada).toBe(true);
    expect(rodada.resultados.map((r) => r.index)).toEqual([0]);
    const resumo = resumoDaRodada(rodada, 3, "quadro");
    expect(resumo.titulo).toBe("1 de 3 quadros mudou.");
    expect(resumo.linhas).toEqual(["Você cancelou: 2 quadros não foram pedidos."]);
    expect(
      resumoDaRodada({ resultados: [], cancelada: false, parouPor: null }, 2, "slide").titulo,
    ).toBe("Nenhum slide mudou.");
  });

  it("a confirmação diz quantos pedidos e quem cobra, sem preço", () => {
    expect(iaPelaChave("anthropic")).toBe(true);
    expect(iaPelaChave("lovable-gateway")).toBe(false);
    const paga = confirmacaoDeTodos({
      total: 11,
      unidade: "slide",
      driver: "anthropic",
      modelo: "Claude Opus 5.5",
      foraDaRevisao: false,
    });
    expect(paga.titulo).toBe("Aplicar o pedido nos 11 slides?");
    expect(paga.confirmar).toBe("Aplicar nos 11 slides");
    expect(paga.descricao).toContain("11 pedidos");
    expect(paga.descricao).toContain("a sua conta da Anthropic");
    expect(paga.descricao).not.toMatch(/R\$|US\$|\$\s?\d/);
    const inclusa = confirmacaoDeTodos({
      total: 5,
      unidade: "slide",
      driver: "lovable-gateway",
      modelo: "Gemini 2.5 Pro",
      foraDaRevisao: true,
    });
    expect(inclusa.descricao).not.toContain("Quem cobra");
    expect(inclusa.descricao).toContain("já saiu da revisão");
  });
});

describe("correções da revisão", () => {
  it("prazo: tarefa lenta ou que falha devolve a reserva, sem prender a tela", async () => {
    expect(await comPrazo(Promise.resolve("ok"), 50, null)).toBe("ok");
    expect(await comPrazo(new Promise(() => {}), 10, null)).toBeNull();
    expect(await comPrazo(Promise.reject(new Error("x")), 50, "reserva")).toBe("reserva");
  });

  it("tentar de novo manda só o que faltou, com o pedido original de contexto", () => {
    const pedido = pedidoDoQueFaltou(
      "A manchete continua do mesmo tamanho.",
      "aumente a manchete e troque a cor do fundo",
    );
    expect(
      pedido.startsWith("Ficou faltando: A manchete continua do mesmo tamanho. Faça só isso"),
    ).toBe(true);
    expect(pedido).toContain("Pedido original: “aumente a manchete e troque a cor do fundo”");
    expect(pedidoDoQueFaltou("Falta o ícone.", "x".repeat(2000)).length).toBeLessThanOrEqual(1000);
  });

  it("desfazer em todos segue nos demais quando um falha e não toca no que mudou depois", async () => {
    const pedidos: number[] = [];
    const r = await desfazerEmTodos({
      indices: [0, 1, 2, 3, 4],
      intacto: (index) => index !== 3,
      desfazer: async (index) => {
        pedidos.push(index);
        if (index === 1) throw erro("Espere as fotos terminarem de gerar.", "busy");
        if (index === 2) throw erro("Não há edição para desfazer neste slide.", "invalid_state");
      },
    });
    expect(pedidos).toEqual([0, 1, 2, 4]);
    expect(r).toEqual({
      voltaram: [0, 2, 4],
      mudaramDepois: [3],
      falharam: [1],
      motivo: "Espere as fotos terminarem de gerar.",
    });
    const texto = resumoDoDesfazer(r, "slide");
    expect(texto.titulo).toBe("3 slides voltaram como estavam.");
    expect(texto.linhas[0]).toContain("Slide 4 mudou depois da rodada e ficou como está");
    expect(texto.linhas[1]).toContain("Slide 2 não voltou: Espere as fotos terminarem de gerar.");
    expect(
      resumoDoDesfazer({ voltaram: [0, 1], mudaramDepois: [], falharam: [], motivo: null }, "slide")
        .titulo,
    ).toBe("Edição desfeita: os slides voltaram como estavam.");
  });

  it("a confirmação de todos conta a IA de imagem paga quando o pedido fala de foto", () => {
    const base = {
      total: 4,
      unidade: "slide",
      driver: "lovable-gateway",
      modelo: "Gemini 2.5 Pro",
      foraDaRevisao: false,
    };
    const imagem = { driver: "openai", modelo: "GPT Image 2.6 Flare" };
    const comFoto = confirmacaoDeTodos({ ...base, pedido: "troque a foto por um cão", imagem });
    expect(comFoto.descricao).toContain("GPT Image 2.6 Flare");
    expect(comFoto.descricao).toContain("a sua conta da OpenAI");
    expect(comFoto.descricao).toContain("“Desfazer em todos”");
    expect(
      confirmacaoDeTodos({ ...base, pedido: "aumente a manchete", imagem }).descricao,
    ).not.toContain("GPT Image");
    expect(
      pedeConfirmacaoDeTodos({
        driver: "lovable-gateway",
        imagemDriver: "openai",
        pedido: "troque a foto",
        foraDaRevisao: false,
      }),
    ).toBe(true);
    expect(
      pedeConfirmacaoDeTodos({
        driver: "lovable-gateway",
        imagemDriver: "openai",
        pedido: "aumente a manchete",
        foraDaRevisao: false,
      }),
    ).toBe(false);
    expect(
      pedeConfirmacaoDeTodos({
        driver: "anthropic",
        imagemDriver: undefined,
        pedido: "x",
        foraDaRevisao: false,
      }),
    ).toBe(true);
  });

  it("“Todos os slides” com slides que são imagem: confirma sempre, com quantos, o teto, o tempo e ficar na tela", () => {
    const incluso = {
      driver: "lovable-gateway",
      imagemDriver: "lovable-gateway",
      pedido: "aumente a manchete",
      foraDaRevisao: false,
    };
    expect(pedeConfirmacaoDeTodos({ ...incluso, slidesImagem: 2 })).toBe(true);
    expect(pedeConfirmacaoDeTodos({ ...incluso, slidesImagem: 0 })).toBe(false);
    expect(pedeConfirmacaoDeTodos(incluso)).toBe(false);

    const base = {
      total: 6,
      unidade: "slide",
      driver: "lovable-gateway",
      modelo: "Gemini 2.5 Pro",
      foraDaRevisao: false,
      pedido: "aumente a manchete",
    };
    const imagens = { slides: 4, modelo: "Gemini 3 Pro Image", driver: "lovable-gateway" };
    expect(fraseDasImagensDoAlcance(imagens)).toBe(
      "4 slides são imagem e cada um sai numa imagem nova pela IA de imagem (Gemini 3 Pro Image): até 24 imagens da cota, que usam os créditos de IA do Lovable, de 8 a 16 minutos no total. Fique nesta tela até o fim: se sair, a rodada para.",
    );
    expect(fraseDasImagensDoAlcance({ ...imagens, slides: 1, driver: "google" })).toBe(
      "1 slide é imagem e sai numa imagem nova pela IA de imagem (Gemini 3 Pro Image): até 6 imagens da cota, sem estimativa: é cobrado na sua conta do provedor, de 2 a 4 minutos no total. Fique nesta tela até o fim: se sair, a rodada para.",
    );
    const comImagem = confirmacaoDeTodos({ ...base, imagens });
    expect(comImagem.descricao).toContain(fraseDasImagensDoAlcance(imagens));
    expect(comImagem.titulo).toBe("Aplicar o pedido nos 6 slides?");
    // sem slide que é imagem: a confirmação de antes
    expect(confirmacaoDeTodos({ ...base, imagens: { ...imagens, slides: 0 } }).descricao).toBe(
      confirmacaoDeTodos(base).descricao,
    );
    expect(confirmacaoDeTodos(base).descricao).not.toContain("imagem nova");
  });

  it("“Desfazer em todos” não volta o slide refeito como imagem (não empilhou nada)", () => {
    const texto = resumoDoDesfazer(
      { voltaram: [0], mudaramDepois: [], falharam: [], motivo: null },
      "slide",
      [2, 4],
    );
    expect(texto.titulo).toBe("1 slide voltou como estava.");
    expect(texto.linhas).toEqual([
      "Slides 3 e 5 foram criados de novo como imagem, sem edição para desfazer, e ficaram como estão.",
    ]);
    expect(
      resumoDoDesfazer(
        { voltaram: [], mudaramDepois: [], falharam: [], motivo: null },
        "slide",
        [1],
      ).linhas,
    ).toEqual([
      "Slide 2 foi criado de novo como imagem, sem edição para desfazer, e ficou como está.",
    ]);
  });

  it("com chave própria, a tela diz antes do clique quantas chamadas o pedido usa, sem prometer menos", () => {
    expect(avisoDeChamadas("lovable-gateway", "este")).toBeNull();
    expect(avisoDeChamadas("lovable-gateway", "este", "lovable-gateway")).toBeNull();
    expect(avisoDeChamadas("lovable-gateway", "todos", "lovable-gateway")).toBeNull();
    // texto pela chave, um slide: edição + nova tentativa + conferência; com foto, o preparo OU a conferência da foto (até 2)
    const texto = avisoDeChamadas("anthropic", "este")!;
    expect(texto).toBe(
      "Com a sua chave, cada pedido usa até 3 chamadas à IA de Texto: a edição, uma nova tentativa se preciso e a conferência. Se o pedido criar foto nova, até mais 2: o preparo ou a conferência da foto.",
    );
    // imagem pela chave (texto incluso): a linha da foto aparece sozinha, com a arte de fundo da peça de modelo
    const imagem = avisoDeChamadas("lovable-gateway", "este", "openai")!;
    expect(imagem).toContain("até 4 chamadas à IA de Imagem");
    expect(imagem).toContain("Peça de modelo ainda sem arte de fundo: até mais 4");
    expect(imagem).not.toContain("IA de Texto");
    // as duas pela chave: as duas frases
    const duas = avisoDeChamadas("openai", "este", "openai")!;
    expect(duas).toContain("até 3 chamadas à IA de Texto");
    expect(duas).toContain("até 4 chamadas à IA de Imagem");
    // todos os slides: sem conferência; a edição pode tentar de novo e as fotos têm um preparo
    expect(avisoDeChamadas("openai", "todos")).toBe(
      "Com a sua chave, o pedido usa até 2 chamadas à IA de Texto por slide: a edição e, se preciso, uma nova tentativa. Se houver foto nova, mais 1 para preparar as fotos.",
    );
    expect(avisoDeChamadas("lovable-gateway", "todos", "openai")).toContain(
      "Cada foto nova usa até 4 chamadas à IA de Imagem",
    );
    // a grafia é uma só
    for (const frase of [texto, imagem, duas]) expect(frase).not.toMatch(/IA de (texto|imagem)/);
  });

  // ES1 (revisão de 23/11): num slide com desenho em camadas, a edição e a correção da
  // conferência pedem o desenho de novo (até 2 tentativas cada): a tela dizia 3 e o pedido
  // gastava até 7. O número sai dos tetos do código (edit-slide/chamadas_test.ts os confere).
  it("o aviso soma os tetos do código: desenho em camadas, slide que é imagem e Desenhar de novo", () => {
    const T = CHAMADAS_DE_TEXTO_DA_EDICAO;
    expect(tetoDeTexto.umSlide("editorial")).toBe(T.edicao + T.conferencia);
    expect(tetoDeTexto.umSlide("desenho")).toBe(T.edicao + T.conferencia + 2 * T.desenho);
    expect(tetoDeTexto.umSlide("desenho")).toBe(7);
    expect(tetoDeTexto.umSlide("imagem")).toBe(T.edicao);
    expect(tetoDeTexto.porSlideEmTodos("desenho")).toBe(T.edicao + T.desenho);
    expect(tetoDeTexto.fotoNova).toBe(2);

    const desenho = avisoDeChamadas("openai", "este", undefined, "desenho")!;
    expect(desenho).toContain(`até ${tetoDeTexto.umSlide("desenho")} chamadas à IA de Texto`);
    expect(desenho).toContain("Se o pedido criar foto nova, até mais 2");
    expect(avisoDeChamadas("openai", "este", undefined, "imagem")).toBe(
      "Com a sua chave, cada pedido usa até 2 chamadas à IA de Texto: a edição e uma nova tentativa se preciso.",
    );
    expect(avisoDeChamadas("openai", "todos", undefined, "desenho")).toContain(
      "até 4 chamadas à IA de Texto por slide",
    );
    // a frase de cada caminho diz o número que o teto dá
    for (const caminho of ["editorial", "desenho", "imagem"] as const) {
      expect(avisoDeChamadas("anthropic", "este", undefined, caminho)).toContain(
        `até ${tetoDeTexto.umSlide(caminho)} chamadas`,
      );
      expect(avisoDeChamadas("anthropic", "todos", undefined, caminho)).toContain(
        `até ${tetoDeTexto.porSlideEmTodos(caminho)} chamadas`,
      );
    }
    // a foto: a segunda tentativa nunca pede uma terceira (por isso a conferência da foto é até 2)
    expect(passoDaFoto({ atendido: false, falta: "x" }, 2).passo).toBe("nao-atendeu");

    expect(caminhoDoTexto({ temDesenho: true, imagemVale: true, imagemCria: true })).toBe("imagem");
    expect(caminhoDoTexto({ temDesenho: true, imagemVale: true, imagemCria: false })).toBe(
      "desenho",
    );
    expect(caminhoDoTexto({ temDesenho: false, imagemVale: false, imagemCria: true })).toBe(
      "editorial",
    );

    // Desenhar de novo: até 2 por slide, só com a chave
    expect(avisoDoDesenhoDeNovo("lovable-gateway", 3)).toBeNull();
    expect(avisoDoDesenhoDeNovo("openai", 1)).toBe(
      `Com a sua chave, até ${T.desenho} chamadas à IA de Texto.`,
    );
    expect(avisoDoDesenhoDeNovo("openai", 3)).toBe(
      "Com a sua chave, até 6 chamadas à IA de Texto: até 2 por slide.",
    );
    expect(avisoDoDesenhoDeNovo("openai", null)).toBe(
      "Com a sua chave, até 2 chamadas à IA de Texto por slide.",
    );
  });

  it("o próximo passo da rodada depende do que houve", () => {
    const resumo = (mudaram: number[]) => ({
      titulo: "",
      linhas: [],
      mudaram,
      fotos: [],
      conferir: [],
    });
    expect(
      proximoDaRodada(resumo([0, 1]), { cancelada: false, parouPor: null }, "slide"),
    ).toContain("confira cada um");
    expect(proximoDaRodada(resumo([]), { cancelada: false, parouPor: null }, "slide")).toContain(
      "de outro jeito",
    );
    expect(
      proximoDaRodada(resumo([]), { cancelada: false, parouPor: "Limite." }, "slide"),
    ).toContain("resolva o aviso");
    expect(
      proximoDaRodada(resumo([0]), { cancelada: false, parouPor: "Limite." }, "slide"),
    ).toContain("os que faltaram");
  });
});

describe("conferência da foto nova (14/11/2026)", () => {
  it("só confere a foto de edição que pediu foto e veio com confere_foto", () => {
    expect(confereFotoNova({ gerar_foto: true, confere_foto: true })).toBe(true);
    // função publicada antiga (sem o sinal) ou foto que não nasce de outra: não confere
    expect(confereFotoNova({ gerar_foto: true })).toBe(false);
    expect(confereFotoNova({ gerar_foto: false, confere_foto: true })).toBe(false);
    expect(confereFotoNova({})).toBe(false);
  });

  it("a foto pedida só conta no lote que começou depois do pedido", () => {
    const pedida = { antes: "2026-11-14T10:00:00Z" };
    expect(estadoDaFotoPedida(null, { status: "done", started_at: "x" }, 0)).toBe("sem-pedido");
    // o lote de antes, pronto desde a criação da peça: a foto ainda está sendo criada
    expect(
      estadoDaFotoPedida(pedida, { status: "done", started_at: "2026-11-14T10:00:00Z" }, 0),
    ).toBe("criando");
    expect(estadoDaFotoPedida(pedida, undefined, 0)).toBe("criando");
    expect(estadoDaFotoPedida({ antes: null }, undefined, 0)).toBe("criando");
    const novo = "2026-11-14T10:05:00Z";
    expect(estadoDaFotoPedida(pedida, { status: "running", started_at: novo }, 0)).toBe("criando");
    expect(estadoDaFotoPedida(pedida, { status: "done", started_at: novo }, 0)).toBe("pronta");
    expect(estadoDaFotoPedida({ antes: null }, { status: "done", started_at: novo }, 0)).toBe(
      "pronta",
    );
    // falha sem lista vale para este slide; com lista, só se ele estiver nela
    expect(estadoDaFotoPedida(pedida, { status: "error", started_at: novo }, 0)).toBe("falhou");
    expect(
      estadoDaFotoPedida(pedida, { status: "error", started_at: novo, failed_indexes: [0] }, 0),
    ).toBe("falhou");
    expect(
      estadoDaFotoPedida(pedida, { status: "error", started_at: novo, failed_indexes: [3] }, 0),
    ).toBe("pronta");
  });

  it("atendida segue; não atendida tenta de novo uma vez; na segunda, diz que não atendeu", () => {
    expect(passoDaFoto({ atendido: true, falta: "" }, 1)).toEqual({ passo: "atendida" });
    expect(passoDaFoto({ atendido: true, falta: "" }, 2)).toEqual({ passo: "atendida" });
    expect(passoDaFoto({ atendido: false, falta: " O rosto continua à direita. " }, 1)).toEqual({
      passo: "tentar-de-novo",
      falta: "O rosto continua à direita.",
    });
    expect(passoDaFoto({ atendido: false, falta: "O rosto continua à direita." }, 2)).toEqual({
      passo: "nao-atendeu",
      falta: "O rosto continua à direita.",
    });
    // "não atendido" sem frase: a falta fica vazia (a frase da tela não repete a reserva)
    expect(passoDaFoto({ atendido: false }, 2)).toEqual({ passo: "nao-atendeu", falta: "" });
  });

  it("a segunda foto só é pedida com a tela livre: pedido, rodada ou desfazer em curso não geram foto", () => {
    const resposta = { atendido: false, falta: "O rosto continua à direita." };
    expect(passoDaFoto(resposta, 1, true).passo).toBe("tentar-de-novo");
    expect(passoDaFoto(resposta, 1, false)).toEqual({
      passo: "nao-atendeu",
      falta: "O rosto continua à direita.",
    });
    // atendida ou sem conferência não dependem disso
    expect(passoDaFoto({ atendido: true }, 1, false)).toEqual({ passo: "atendida" });
    expect(passoDaFoto(null, 1, false)).toEqual({ passo: "sem-conferencia" });
  });

  it("sem resposta, sem_conferencia ou resposta ilegível: sem conferência, nunca outra foto", () => {
    for (const tentativa of [1, 2] as const) {
      expect(passoDaFoto(null, tentativa)).toEqual({ passo: "sem-conferencia" });
      expect(passoDaFoto(undefined, tentativa)).toEqual({ passo: "sem-conferencia" });
      expect(passoDaFoto({}, tentativa)).toEqual({ passo: "sem-conferencia" });
      expect(passoDaFoto({ atendido: "false", falta: "x" }, tentativa)).toEqual({
        passo: "sem-conferencia",
      });
      expect(passoDaFoto({ atendido: true, falta: "", sem_conferencia: true }, tentativa)).toEqual({
        passo: "sem-conferencia",
      });
      expect(
        passoDaFoto({ atendido: false, falta: "x", sem_conferencia: true }, tentativa),
      ).toEqual({ passo: "sem-conferencia" });
    }
  });

  it("durante a conferência da foto e a segunda tentativa o campo conta como ocupado", () => {
    const pedida = { antes: null, tentativa: 1 as const };
    const base = { confereFoto: true, fotoPedida: pedida };
    // o lote ficou pronto e a conferência ainda não começou: já é "conferindo" (a tela não pisca)
    expect(fotoEmConferencia(base, "pronta")).toBe("conferindo");
    expect(fotoEmConferencia(base, "criando")).toBeNull();
    expect(fotoEmConferencia(base, "falhou")).toBeNull();
    expect(fotoEmConferencia({ ...base, foto: { estado: "conferindo" } }, "pronta")).toBe(
      "conferindo",
    );
    expect(
      fotoEmConferencia({ ...base, foto: { estado: "tentando", falta: "x" } }, "criando"),
    ).toBe("tentando");
    // estados finais liberam o campo
    for (const foto of [
      { estado: "atendida" },
      { estado: "nao-atendeu", falta: "x" },
      { estado: "demorou", falta: "x" },
      { estado: "sem-conferencia" },
    ] as const) {
      expect(fotoEmConferencia({ ...base, foto }, "pronta")).toBeNull();
      expect(fotoEmConferencia({ ...base, foto }, "criando")).toBeNull();
    }
    // foto que não é conferida (função antiga, "Todos os slides") e edição desfeita não ocupam
    expect(fotoEmConferencia({ fotoPedida: pedida }, "pronta")).toBeNull();
    expect(fotoEmConferencia({ ...base, desfeito: true }, "pronta")).toBeNull();
    expect(fotoEmConferencia(null, "pronta")).toBeNull();
  });

  it("quando o lote muda: confere a foto pronta; a segunda que falha ou atrasa tem estado próprio", () => {
    const primeira = { confereFoto: true, fotoPedida: { antes: null, tentativa: 1 as const } };
    expect(acaoDaFotoPedida(primeira, "pronta")).toBe("conferir");
    expect(acaoDaFotoPedida(primeira, "criando")).toBeNull();
    // a falha da 1ª foto a tela já mostra ("a foto nova não saiu")
    expect(acaoDaFotoPedida(primeira, "falhou")).toBeNull();
    // já conferida: nada de novo
    expect(acaoDaFotoPedida({ ...primeira, foto: { estado: "atendida" } }, "pronta")).toBeNull();
    expect(acaoDaFotoPedida({ ...primeira, confereFoto: false }, "pronta")).toBeNull();
    expect(acaoDaFotoPedida({ ...primeira, desfeito: true }, "pronta")).toBeNull();

    const segunda = {
      confereFoto: true,
      fotoPedida: { antes: "a", tentativa: 2 as const, falta: "O rosto continua à direita." },
    };
    const tentando = { ...segunda, foto: { estado: "tentando" as const, falta: "x" } };
    expect(acaoDaFotoPedida(tentando, "criando")).toBeNull();
    expect(acaoDaFotoPedida(tentando, "pronta")).toBe("conferir");
    expect(acaoDaFotoPedida(tentando, "falhou")).toBe("segunda-nao-saiu");
    // passou do prazo: a que entra depois fica sem conferência; a que falha depois não vira "foto de antes"
    const demorou = { ...segunda, foto: { estado: "demorou" as const, falta: "x" } };
    expect(acaoDaFotoPedida(demorou, "criando")).toBeNull();
    expect(acaoDaFotoPedida(demorou, "pronta")).toBe("segunda-sem-conferencia");
    expect(acaoDaFotoPedida(demorou, "falhou")).toBe("segunda-nao-saiu");
    // estado final não anda mais
    expect(
      acaoDaFotoPedida({ ...segunda, foto: { estado: "nao-atendeu", falta: "x" } }, "falhou"),
    ).toBeNull();
  });

  it("a segunda foto não saiu: vale a falta da primeira conferência, com o motivo", () => {
    expect(fotoSemSegundaTentativa({ falta: "O rosto continua à direita." })).toEqual({
      estado: "nao-atendeu",
      falta: "O rosto continua à direita.",
      segunda: {},
    });
    const comMotivo = fotoSemSegundaTentativa({ falta: "" }, " A IA de imagem está ocupada. ");
    expect(comMotivo).toEqual({
      estado: "nao-atendeu",
      falta: "",
      segunda: { motivo: "A IA de imagem está ocupada." },
    });
    expect(fraseDaSegundaFoto(comMotivo, "slide")).toBe(
      "A segunda tentativa não saiu; o slide ficou com a primeira foto nova. A IA de imagem está ocupada.",
    );
    expect(fraseDaSegundaFoto(fotoSemSegundaTentativa({ falta: "x" }), "quadro")).toBe(
      "A segunda tentativa não saiu; o quadro ficou com a primeira foto nova.",
    );
    // nunca "continua com a foto de antes": o slide está com a primeira foto nova
    expect(fraseDaSegundaFoto(comMotivo, "slide")).not.toContain("foto de antes");
  });

  it("a segunda foto passou do prazo: estado final com o que ficou e o próximo passo", () => {
    expect(fraseDaSegundaFoto({ estado: "demorou", falta: "x" }, "slide")).toBe(
      "A segunda tentativa está demorando mais que o normal. O slide ficou com a primeira foto nova. Próximo: espere a foto entrar na prévia ou peça de novo em instantes.",
    );
    // sem segunda tentativa, nada a dizer
    expect(fraseDaSegundaFoto({ estado: "nao-atendeu", falta: "x" }, "slide")).toBeNull();
    expect(fraseDaSegundaFoto({ estado: "atendida" }, "slide")).toBeNull();
    expect(fraseDaSegundaFoto(null, "slide")).toBeNull();
    expect(FOTO_DEMORANDO).toContain("Próximo:");
  });

  it("a frase da foto que não atendeu: minúscula depois dos dois-pontos e sem repetir a reserva", () => {
    expect(fraseDaFotoQueNaoAtendeu("O rosto continua à direita do slide.")).toBe(
      "A foto nova não ficou como pedido: o rosto continua à direita do slide.",
    );
    // sem frase da IA, ou só a frase de reserva do servidor: uma frase só
    expect(fraseDaFotoQueNaoAtendeu("")).toBe("A foto nova não ficou como pedido.");
    expect(fraseDaFotoQueNaoAtendeu(FALTA_DA_FOTO)).toBe("A foto nova não ficou como pedido.");
    // sigla no começo fica como veio
    expect(fraseDaFotoQueNaoAtendeu("CTA continua fora da foto")).toBe(
      "A foto nova não ficou como pedido: CTA continua fora da foto.",
    );
    expect(PROXIMO_DA_FOTO_QUE_NAO_ATENDEU).toBe(
      "Próximo: peça a foto de outro jeito, troque a IA de Imagem em Ajustes › IA ou clique em “Desfazer”.",
    );
  });

  it("a foto do slide na peça: slides, quadros ou o card", () => {
    expect(
      fotoDoSlideNaPeca({ slides: [{ index: 0, image_path: "p/a.jpg" }, { index: 1 }] }, 0),
    ).toBe("p/a.jpg");
    expect(
      fotoDoSlideNaPeca({ slides: [{ index: 0, image_path: "p/a.jpg" }, { index: 1 }] }, 1),
    ).toBeNull();
    expect(fotoDoSlideNaPeca({ frames: [{ index: 2, image_path: "p/f.jpg" }] }, 2)).toBe("p/f.jpg");
    expect(fotoDoSlideNaPeca({ card: { index: 0, image_path: "p/c.jpg" } }, 0)).toBe("p/c.jpg");
    expect(fotoDoSlideNaPeca({ card: { image_path: "p/c.jpg" } }, 0)).toBe("p/c.jpg");
    expect(fotoDoSlideNaPeca(null, 0)).toBeNull();
  });
});

describe("loteParado", () => {
  const agora = Date.parse("2026-11-15T20:10:00Z");
  it("running depois de 10 minutos do começo é parado (a função caiu sem gravar falha)", () => {
    expect(loteParado({ status: "running", started_at: "2026-11-15T19:52:25Z" }, agora)).toBe(true);
  });
  it("recente, pronto, com falha ou sem começo não é parado", () => {
    expect(loteParado({ status: "running", started_at: "2026-11-15T20:05:00Z" }, agora)).toBe(
      false,
    );
    expect(loteParado({ status: "done", started_at: "2026-11-15T19:00:00Z" }, agora)).toBe(false);
    expect(loteParado({ status: "error", started_at: "2026-11-15T19:00:00Z" }, agora)).toBe(false);
    expect(loteParado({ status: "running" }, agora)).toBe(false);
    expect(loteParado(undefined, agora)).toBe(false);
  });
});

describe("marcaDaPilha", () => {
  it("a altura e o topo da pilha do Desfazer do slide; muda quando o slide muda", () => {
    const antes = { edicoes: { "2": [{ text: "a" }] } };
    const depois = { edicoes: { "2": [{ text: "a" }, { text: "b" }] } };
    expect(marcaDaPilha(antes, 2)).toBe('1:{"text":"a"}');
    expect(marcaDaPilha(depois, 2)).not.toBe(marcaDaPilha(antes, 2));
    expect(marcaDaPilha(antes, 0)).toBe("0:null");
    expect(marcaDaPilha(null, 0)).toBe("0:null");
    expect(marcaDaPilha({ edicoes: { "0": "lixo" } }, 0)).toBe("0:null");
  });
});

describe("rodarEmTodos com slide que é imagem", () => {
  it("a imagem nova que não entrou deixa o slide de fora, e a rodada segue", async () => {
    const r = await rodarEmTodos({
      indices: [0, 1, 2],
      cancelado: () => false,
      editar: async (index) => {
        if (index === 1) {
          throw Object.assign(new Error("a mudança não entrou (o texto saiu diferente)"), {
            code: "inteiro_nao_entrou",
          });
        }
        return { resumo: "ok" };
      },
    });
    expect(r.parouPor).toBeNull();
    expect(r.resultados.map((x) => x.estado)).toEqual(["mudou", "de-fora", "mudou"]);
    expect(resumoDaRodada(r, 3, "slide").linhas).toEqual([
      "Slide 2 ficou de fora: a mudança não entrou (o texto saiu diferente).",
    ]);
  });
});
