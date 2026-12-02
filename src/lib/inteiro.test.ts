import { describe, expect, it } from "vitest";

import type { TweetCardSlide } from "@/hooks/use-content-pieces";
import {
  assinaturaDoInteiro,
  pedidoDeRefazer,
} from "../../supabase/functions/_shared/slide-inteiro";
import { assinaturaDaArte } from "../../supabase/functions/_shared/slide-arte";
import {
  FRASE_DA_PARADA,
  FRASES_ANTIGAS_DA_PARADA,
} from "../../supabase/functions/_shared/slide-inteiro-job";

import {
  AVISO_DA_PROPORCAO,
  COMO_CRIAR_A_IMAGEM_DE_NOVO,
  andamentoDosInteiros,
  arteDoSlide,
  arteSaindo,
  arteServe,
  avisoDaEdicaoQueNaoEntrou,
  avisoDaImagemVelha,
  avisoDaProporcaoDoSlide,
  avisoDaReserva,
  avisoDoSlide,
  avisosDoInteiro,
  caminhoDaImagem,
  comecoSozinho,
  comInteirosNosSlides,
  custoDoInteiro,
  desenhoDeAntesAgora,
  desfechoDaMudanca,
  edicaoQueNaoEntrou,
  ehRecorteDaArte,
  esperarMudancaDoSlide,
  faseDosSlidesComoImagem,
  fraseDaParada,
  fraseDoNaoComecouNaTela,
  imagemVelha,
  imagensEmTodos,
  indicesComoImagem,
  inteiroJobDaPeca,
  inteiroServe,
  inteirosTerminaramAgora,
  lugaresDaArte,
  mudancaDoSlide,
  mudancaNaRodada,
  NAO_CONTINUOU,
  naoComecouDaPeca,
  naoEntrouForaDaTela,
  proporcaoServeAoInteiro,
  proximoDoSlideAtualizado,
  reservaDoInteiro,
  retomadaSozinha,
  slideComoImagem,
  slideNaCadeia,
  slidesComArteAFazer,
  slidesMudando,
  temRegistroDoInteiro,
  tempoDasImagensEmTodos,
  vistaDaMarca,
  type InteiroJob,
  type SlideInteiro,
} from "./inteiro";

function slideDeModelo(blocks: Record<string, string> = { b1: "O título", b2: "O corpo" }) {
  return {
    index: 0,
    text: "x",
    blocks,
    reference: {
      plan: {
        papel: "capa",
        fundo: "#000000",
        blocos: [
          { id: "b1", papel: "manchete", x: 0, y: 0, l: 100, a: 20 },
          { id: "b2", papel: "texto", x: 0, y: 30, l: 100, a: 20 },
        ],
      },
      fontes: { titulo: "Inter", texto: "Inter" },
      usar_marca: false,
    },
  } as TweetCardSlide;
}

function registro(assinatura: string, extra: Partial<SlideInteiro> = {}): SlideInteiro {
  return {
    versao: 1,
    metodo: "imagem",
    atual: {
      path: "peca/inteiro-0-1.png",
      assinatura,
      largura: 1024,
      altura: 1280,
      provider: "lovable-gateway",
      model: "google/gemini-3-pro-image",
      tentativas: 1,
      origem: "original",
      conferencia: { copia: "ok", texto: "nao_conferido" },
      gerado_em: "2026-11-16T12:00:00.000Z",
    },
    ...extra,
  };
}

describe("slide criado como imagem com a arte sem os textos (24/11/2026)", () => {
  const comArte = (slide: TweetCardSlide, assinatura: string) => {
    const r = registro(assinatura);
    return {
      ...r,
      atual: {
        ...r.atual!,
        arte: {
          path: "peca/arte-0-1.png",
          largura: 1024,
          altura: 1280,
          assinatura: assinaturaDaArte(slide),
          imagens: 1,
          gerado_em: "2026-11-24T12:00:00.000Z",
        },
      },
    } as SlideInteiro;
  };

  it("abre em camadas sobre a arte, não como a imagem inteira, mesmo com o texto escrito depois", () => {
    const antes = slideDeModelo();
    const depois = slideDeModelo({ b1: "Escrito à mão", b2: "O corpo" });
    const inteiro = comArte(antes, assinaturaDoInteiro(antes));
    for (const slide of [antes, depois]) {
      const com = { ...slide, inteiro };
      expect(arteServe(com)).toBe(true);
      expect(inteiroServe(com)).toBe(false);
      expect(slideComoImagem(com)).toBe(true);
      expect(imagemVelha(com)).toBe(false);
      expect(avisoDoSlide(com)).toBeNull();
      expect(arteDoSlide(com)?.path).toBe("peca/arte-0-1.png");
      expect(indicesComoImagem([com])).toEqual([0]);
    }
  });

  it("a leitura da peça põe no slide as camadas da arte: um lugar por texto e a arte de fundo", () => {
    const slide = slideDeModelo();
    const peca = comInteirosNosSlides({
      adapted_content: {
        slides: [slide],
        camadas: {
          "0": {
            versao: 1,
            html: "<div data-slide></div>",
            fontes: [],
            largura: 1080,
            altura: 1350,
          },
        },
        inteiros: { "0": comArte(slide, assinaturaDoInteiro(slide)) },
      },
    });
    const lido = (
      peca.adapted_content as { slides: { camadas?: { html: string; largura: number } }[] }
    ).slides[0];
    expect(lido.camadas?.largura).toBe(1080);
    expect(lido.camadas?.html).toContain('<img data-img="fundo"');
    expect(lido.camadas?.html).toContain('data-bloco="b1"');
    expect(lido.camadas?.html).toContain('data-bloco="b2"');
  });

  it("com o fundo limpo, cada elemento vira uma camada de imagem recortada da arte (Lote 62)", () => {
    const slide = slideDeModelo();
    const base = comArte(slide, assinaturaDoInteiro(slide)) as SlideInteiro & {
      atual: { arte: Record<string, unknown> };
    };
    const inteiro = {
      ...base,
      atual: {
        ...base.atual!,
        arte: { ...base.atual.arte, fundo_limpo: "peca/fundo-0-1.png" },
        elementos: [
          { tipo: "cartao", x: 10, y: 40, l: 80, a: 40, frente: false },
          { tipo: "icone", x: 70, y: 5, l: 10, a: 8, frente: false },
        ],
        elementos_estado: "feitos",
      },
    } as SlideInteiro;
    const com = { ...slide, inteiro };
    const arte = arteDoSlide(com);
    expect(arte?.fundo_limpo).toBe("peca/fundo-0-1.png");
    expect(arte?.elementos).toHaveLength(2);
    // cada recorte mostra o arquivo da arte; o fundo é o fundo limpo (carousel-slide-render)
    const lugares = lugaresDaArte(arte);
    expect(Object.values(lugares)).toEqual(["peca/arte-0-1.png", "peca/arte-0-1.png"]);
    expect(Object.keys(lugares).every((id) => ehRecorteDaArte(`lugar-${id}`))).toBe(true);
    const peca = comInteirosNosSlides({
      adapted_content: { slides: [slide], inteiros: { "0": inteiro } },
    });
    const html = (peca.adapted_content as { slides: { camadas?: { html: string } }[] }).slides[0]
      .camadas!.html;
    for (const id of Object.keys(lugares)) expect(html).toContain(`data-img="lugar-${id}"`);
    // atrás dos textos: o cartão e o ícone na camada 1, os textos da 2 em diante
    expect(html.match(/z-index:1;/g)).toHaveLength(2);
    // sem o fundo limpo (falhou ou arte antiga): só os textos em camadas sobre a arte
    const semFundo = {
      ...inteiro,
      atual: { ...inteiro.atual!, arte: base.atual.arte, elementos_estado: "falhou" },
    } as SlideInteiro;
    expect(lugaresDaArte(arteDoSlide({ ...slide, inteiro: semFundo }))).toEqual({});
  });

  it("prévia em 1:1: o slide com a arte diz que a imagem é 4:5, como a imagem inteira (R4)", () => {
    const slide = slideDeModelo();
    const comArteNoSlide = { ...slide, inteiro: comArte(slide, assinaturaDoInteiro(slide)) };
    expect(inteiroServe(comArteNoSlide)).toBe(false);
    expect(avisoDaProporcaoDoSlide(comArteNoSlide, 1)).toBe(AVISO_DA_PROPORCAO);
    expect(avisoDaProporcaoDoSlide(comArteNoSlide, 1.25)).toBeNull();
    const inteira = { ...slide, inteiro: registro(assinaturaDoInteiro(slide)) };
    expect(avisoDaProporcaoDoSlide(inteira, 1)).toBe(AVISO_DA_PROPORCAO);
    expect(avisoDaProporcaoDoSlide(slide, 1)).toBeNull();
  });

  it("sem arte (peça antiga ou limpeza que não passou): segue a imagem inteira, como antes", () => {
    const slide = slideDeModelo();
    const com = { ...slide, inteiro: registro(assinaturaDoInteiro(slide)) };
    expect(arteServe(com)).toBe(false);
    expect(inteiroServe(com)).toBe(true);
    const peca = comInteirosNosSlides({
      adapted_content: { slides: [slide], inteiros: { "0": com.inteiro } },
    });
    expect(
      (peca.adapted_content as { slides: { camadas?: unknown }[] }).slides[0].camadas,
    ).toBeUndefined();
  });
});

describe("a arte que ficou faltando fora da cadeia (revisão dos Lotes 60/61, R3)", () => {
  const AGORA = Date.parse("2026-11-24T12:30:00.000Z");
  const comEstado = (slide: TweetCardSlide, extra: Record<string, unknown>) => {
    const r = registro(assinaturaDoInteiro(slide));
    return { ...r, atual: { ...r.atual!, ...extra } } as SlideInteiro;
  };
  const peca = (inteiros: Record<string, SlideInteiro>, extra: Record<string, unknown> = {}) => ({
    adapted_content: {
      slides: [slideDeModelo(), { ...slideDeModelo(), index: 1 }],
      inteiros,
      ...extra,
    },
  });

  it("a tela pede a arte que ficou sem tempo ou caiu, uma por slide, e não a que está saindo", () => {
    const slide = slideDeModelo();
    const semTempo = comEstado(slide, { arte_estado: "sem_tempo", arte_vezes: 1, arte_imagens: 0 });
    expect(slidesComArteAFazer(peca({ "0": semTempo }), AGORA)).toEqual([
      { index: 0, chave: "0:peca/inteiro-0-1.png:" },
    ]);
    // a imagem acabou de entrar (12:00 + 7 min ainda não passou): a arte está saindo no mesmo processo
    const pendente = comEstado(slide, {
      arte_estado: "pendente",
      gerado_em: "2026-11-24T12:27:00.000Z",
    });
    expect(slidesComArteAFazer(peca({ "0": pendente }), AGORA)).toEqual([]);
    // o processo caiu (pendente há 30 min): pede
    const caiu = comEstado(slide, { arte_estado: "pendente" });
    expect(slidesComArteAFazer(peca({ "0": caiu }), AGORA)).toHaveLength(1);
    // a cadeia andando faz a arte no fim dela; a mudança do slide em curso também
    const cadeia = {
      inteiro_job: {
        status: "running",
        alvos: [0, 1],
        feitos: [0],
        reserva: [],
        execucao: "e",
        por: "p",
        started_at: "2026-11-24T12:29:00.000Z",
        batida_em: "2026-11-24T12:29:30.000Z",
        provider: "lovable-gateway",
        model: "google/gemini-3-pro-image",
      },
    };
    expect(slidesComArteAFazer(peca({ "0": semTempo }, cadeia), AGORA)).toEqual([]);
    const mudando = {
      inteiro_avulsos: { "0": { por: "p", desde: "2026-11-24T12:29:00.000Z", edicao: true } },
    };
    expect(slidesComArteAFazer(peca({ "0": semTempo }, mudando), AGORA)).toEqual([]);
    // texto que sobrou, teto gasto ou imagem antiga: nada a pedir
    expect(
      slidesComArteAFazer(peca({ "0": comEstado(slide, { arte_estado: "texto_sobrou" }) }), AGORA),
    ).toEqual([]);
    expect(
      slidesComArteAFazer(
        peca({ "0": comEstado(slide, { arte_estado: "falhou", arte_imagens: 2 }) }),
        AGORA,
      ),
    ).toEqual([]);
    expect(slidesComArteAFazer(peca({ "0": registro(assinaturaDoInteiro(slide)) }), AGORA)).toEqual(
      [],
    );
  });

  it("enquanto a arte sai, o slide diz que está preparando; se não sair mais, diz por quê e o próximo passo", () => {
    const slide = slideDeModelo();
    const saindo = {
      ...slide,
      inteiro: comEstado(slide, { arte_estado: "pendente", gerado_em: "2026-11-24T12:28:00.000Z" }),
    };
    expect(arteSaindo(saindo, AGORA)).toBe(true);
    expect(avisoDoSlide(saindo, { agora: AGORA })).toBeNull();
    const sobrou = { ...slide, inteiro: comEstado(slide, { arte_estado: "texto_sobrou" }) };
    expect(arteSaindo(sobrou, AGORA)).toBe(false);
    expect(avisoDoSlide(sobrou, { agora: AGORA })).toEqual({
      tipo: "arte",
      texto:
        "Os textos deste slide ficaram na imagem: a IA de Imagem não conseguiu separá-los, e eles não se ajustam à mão. Próximo: para mudar um texto, use “O que mudar neste slide”.",
      ajustes: false,
    });
    // que ainda vai tentar de novo (sem tempo): sem aviso (a tela pede)
    const semTempo = { ...slide, inteiro: comEstado(slide, { arte_estado: "sem_tempo" }) };
    expect(avisoDoSlide(semTempo, { agora: AGORA })).toBeNull();
    // imagem antiga, sem arte_estado: como antes
    expect(
      avisoDoSlide({ ...slide, inteiro: registro(assinaturaDoInteiro(slide)) }, { agora: AGORA }),
    ).toBeNull();
  });
});

describe("inteiroServe", () => {
  it("serve quando a assinatura é a do slide de agora", () => {
    const slide = slideDeModelo();
    expect(inteiroServe({ ...slide, inteiro: registro(assinaturaDoInteiro(slide)) })).toBe(true);
  });

  it("assinatura diferente não serve: texto editado deixa a imagem velha", () => {
    const antes = slideDeModelo();
    const depois = slideDeModelo({ b1: "Outro título", b2: "O corpo" });
    expect(inteiroServe({ ...depois, inteiro: registro(assinaturaDoInteiro(antes)) })).toBe(false);
    expect(inteiroServe({ ...antes, inteiro: registro("qualquer") })).toBe(false);
  });

  it("trocar para as cores da marca também invalida a imagem", () => {
    const slide = slideDeModelo();
    const comMarca = { ...slide, reference: { ...slide.reference!, usar_marca: true } };
    expect(inteiroServe({ ...comMarca, inteiro: registro(assinaturaDoInteiro(slide)) })).toBe(
      false,
    );
  });

  it("sem registro, versão desconhecida, reserva ou sem arquivo não serve", () => {
    const slide = slideDeModelo();
    const assinatura = assinaturaDoInteiro(slide);
    expect(inteiroServe(slide)).toBe(false);
    expect(inteiroServe(null)).toBe(false);
    expect(
      inteiroServe({ ...slide, inteiro: { ...registro(assinatura), versao: 2 as unknown as 1 } }),
    ).toBe(false);
    expect(inteiroServe({ ...slide, inteiro: registro(assinatura, { metodo: "camadas" }) })).toBe(
      false,
    );
    expect(
      inteiroServe({ ...slide, inteiro: { versao: 1, metodo: "imagem" } as SlideInteiro }),
    ).toBe(false);
    const semArquivo = registro(assinatura);
    semArquivo.atual!.path = "";
    expect(inteiroServe({ ...slide, inteiro: semArquivo })).toBe(false);
  });

  it("slide sem planta (layout editorial) não serve", () => {
    const slide = slideDeModelo();
    const inteiro = registro(assinaturaDoInteiro(slide));
    expect(inteiroServe({ ...slide, reference: undefined, inteiro })).toBe(false);
    expect(inteiroServe({ ...slide, blocks: undefined, inteiro })).toBe(false);
  });

  it("na tela, só em 4:5: no 1:1 o slide fica no desenho de antes", () => {
    const slide = slideDeModelo();
    const comImagem = { ...slide, inteiro: registro(assinaturaDoInteiro(slide)) };
    expect(inteiroServe(comImagem, 675 / 540)).toBe(true);
    expect(inteiroServe(comImagem, 1350 / 1080)).toBe(true);
    expect(inteiroServe(comImagem, 1)).toBe(false);
    expect(inteiroServe(comImagem, 960 / 540)).toBe(false);
  });
});

describe("comInteirosNosSlides", () => {
  it("põe o registro de cada slide no próprio slide", () => {
    const um = registro("a");
    const tres = registro("c");
    const peca = {
      id: "p",
      adapted_content: {
        slides: [{ index: 0 }, { index: 1 }, { index: 2 }],
        inteiros: { "0": um, "2": tres },
        caption: "legenda",
      },
    };
    const lida = comInteirosNosSlides(peca);
    const slides = (lida.adapted_content as { slides: { index: number; inteiro?: SlideInteiro }[] })
      .slides;
    expect(slides[0].inteiro).toBe(um);
    expect("inteiro" in slides[1]).toBe(false);
    expect(slides[2].inteiro).toBe(tres);
    expect((lida.adapted_content as { caption: string }).caption).toBe("legenda");
    // não muda a peça de origem
    expect("inteiro" in peca.adapted_content.slides[0]).toBe(false);
  });

  it("peça antiga (sem inteiros) ou estranha volta como veio", () => {
    const antiga = { adapted_content: { slides: [{ index: 0 }] } };
    expect(comInteirosNosSlides(antiga)).toBe(antiga);
    const semSlides = { adapted_content: { inteiros: { "0": registro("a") } } };
    expect(comInteirosNosSlides(semSlides)).toBe(semSlides);
    const lixo = { adapted_content: { slides: [{ index: 0 }], inteiros: [registro("a")] } };
    expect(comInteirosNosSlides(lixo)).toBe(lixo);
    const vazia = { adapted_content: null };
    expect(comInteirosNosSlides(vazia)).toBe(vazia);
  });
});

describe("proporcaoServeAoInteiro", () => {
  it("só 4:5", () => {
    expect(proporcaoServeAoInteiro(675 / 540)).toBe(true);
    expect(proporcaoServeAoInteiro(1)).toBe(false);
    expect(proporcaoServeAoInteiro(960 / 540)).toBe(false);
  });
});

describe("avisosDoInteiro", () => {
  it("texto não conferido e cópia não conferida ficam como linhas fixas", () => {
    const slide = slideDeModelo();
    const r = registro(assinaturaDoInteiro(slide));
    r.atual!.conferencia = { copia: "nao_conferida", texto: "nao_conferido" };
    expect(avisosDoInteiro({ ...slide, inteiro: r })).toEqual([
      "Texto não conferido: leia este slide antes de aprovar.",
      "Não deu para conferir a cópia: veja se o slide não repete pessoa ou logo do original.",
    ]);
  });

  it("conferência ok não avisa; imagem que não vale também não", () => {
    const slide = slideDeModelo();
    const ok = registro(assinaturaDoInteiro(slide));
    ok.atual!.conferencia = { copia: "ok", texto: "ok" };
    expect(avisosDoInteiro({ ...slide, inteiro: ok })).toEqual([]);
    expect(avisosDoInteiro({ ...slide, inteiro: registro("outra") })).toEqual([]);
    expect(avisosDoInteiro(slide)).toEqual([]);
  });

  it("só o texto pendente (cópia ok)", () => {
    const slide = slideDeModelo();
    const r = registro(assinaturaDoInteiro(slide));
    expect(avisosDoInteiro({ ...slide, inteiro: r })).toEqual([
      "Texto não conferido: leia este slide antes de aprovar.",
    ]);
  });
});

describe("custoDoInteiro", () => {
  it("modelo de verdade, teto de 6 imagens (3 do slide + 2 da arte + 1 do fundo limpo) e o custo", () => {
    expect(custoDoInteiro({ driver: "lovable-gateway" }, "Gemini 3 Pro Image")).toBe(
      "Gemini 3 Pro Image incluso · até 6 imagens da cota · usa os créditos de IA do Lovable",
    );
    expect(custoDoInteiro(null, "Gemini 3 Pro Image")).toBe(
      "Gemini 3 Pro Image incluso · até 6 imagens da cota · usa os créditos de IA do Lovable",
    );
    expect(custoDoInteiro({ driver: "openai" }, "gpt-image-2")).toBe(
      "gpt-image-2 · até 6 imagens da cota · Sem estimativa: é cobrado na sua conta do provedor",
    );
  });
});

describe("reservaDoInteiro", () => {
  const reserva = {
    motivo: "texto" as const,
    detalhe: "o texto da imagem saiu diferente: “Daniel Vieira” aparece 3 vezes",
    em: "2026-11-16T15:00:00.000Z",
  };

  it("lê o motivo e o detalhe do slide que seguiu com o desenho de antes", () => {
    const slide = slideDeModelo();
    expect(
      reservaDoInteiro({ ...slide, inteiro: { versao: 1, metodo: "camadas", reserva } }),
    ).toEqual({ motivo: "texto", detalhe: reserva.detalhe, em: reserva.em });
  });

  it("sem reserva, com imagem, versão desconhecida ou detalhe vazio: null", () => {
    const slide = slideDeModelo();
    expect(reservaDoInteiro(slide)).toBeNull();
    expect(reservaDoInteiro(null)).toBeNull();
    expect(
      reservaDoInteiro({ ...slide, inteiro: registro(assinaturaDoInteiro(slide)) }),
    ).toBeNull();
    expect(
      reservaDoInteiro({
        ...slide,
        inteiro: { versao: 2 as unknown as 1, metodo: "camadas", reserva },
      }),
    ).toBeNull();
    expect(
      reservaDoInteiro({
        ...slide,
        inteiro: { versao: 1, metodo: "camadas", reserva: { ...reserva, detalhe: "  " } },
      }),
    ).toBeNull();
    expect(reservaDoInteiro({ ...slide, inteiro: { versao: 1, metodo: "camadas" } })).toBeNull();
  });

  it("o slide na reserva não serve como imagem", () => {
    const slide = slideDeModelo();
    const antes = registro(assinaturaDoInteiro(slide));
    const naReserva: SlideInteiro = {
      versao: 1,
      metodo: "camadas",
      anteriores: [antes.atual!],
      reserva,
    };
    expect(inteiroServe({ ...slide, inteiro: naReserva })).toBe(false);
    expect(avisosDoInteiro({ ...slide, inteiro: naReserva })).toEqual([]);
  });
});

// ── Os avisos fixos abaixo da prévia (sem botão) ─────────────────────────────

const RESERVA = {
  motivo: "texto" as const,
  detalhe: "o texto da imagem saiu diferente: “Daniel Vieira” aparece 3 vezes",
  em: "2026-11-16T12:00:00.000Z",
};

describe("avisos do slide", () => {
  it("reserva: o que aconteceu e o próximo passo no campo de edição", () => {
    expect(avisoDaReserva({ detalhe: "a imagem nova não saiu no formato 4:5" })).toBe(
      "A imagem nova não foi usada e o slide segue com o desenho de antes: a imagem nova não saiu no formato 4:5. Próximo: escreva “refazer este slide” em “O que mudar neste slide” para criar a imagem de novo. Mudança só no texto também cria; mudança na foto ou no desenho fica no desenho de antes.",
    );
  });

  it("a pontuação do detalhe não dobra", () => {
    expect(avisoDaReserva({ detalhe: "faltou “Um texto…”; sobra a palavra “X”." })).toContain(
      "faltou “Um texto…”; sobra a palavra “X”. Próximo:",
    );
    expect(avisoDaReserva({ detalhe: "sobram as palavras “A”, “B”…" })).toContain("“B”… Próximo:");
  });

  // ES5 (revisão de 23/11): o aviso prometia imagem nova para qualquer pedido; no slide sem
  // imagem que vale, o servidor só cria a imagem com o refazer ou com mudança só de texto
  it("o próximo passo da reserva cita a frase que o servidor reconhece como refazer", () => {
    const citada = /“([^”]+)”/.exec(COMO_CRIAR_A_IMAGEM_DE_NOVO)?.[1] ?? "";
    expect(citada).toBe("refazer este slide");
    expect(pedidoDeRefazer(citada)).toBe(true);
    expect(COMO_CRIAR_A_IMAGEM_DE_NOVO).not.toContain("o que ajustar");
  });

  it("imagem velha: pedir no campo, por exemplo “refazer este slide”", () => {
    expect(avisoDaImagemVelha()).toBe(
      "O texto deste slide mudou depois da imagem, e ele voltou ao desenho de antes. Próximo: escreva “refazer este slide” em “O que mudar neste slide” para criar a imagem de novo. Mudança só no texto também cria; mudança na foto ou no desenho fica no desenho de antes.",
    );
  });

  it("com a IA de imagem que não cria: Ajustes › IA (admin) ou pedir a um administrador", () => {
    expect(avisoDaReserva({ detalhe: "x" }, { capaz: false, admin: true })).toBe(
      "A imagem nova não foi usada e o slide segue com o desenho de antes: x. Próximo: escolha em Ajustes › IA uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI).",
    );
    expect(avisoDaImagemVelha({ capaz: false, admin: false })).toBe(
      "O texto deste slide mudou depois da imagem, e ele voltou ao desenho de antes. Próximo: peça a um administrador para escolher em Ajustes › IA uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI).",
    );
  });

  it("mudança que não entrou: com o detalhe do servidor ou sem nada gravado", () => {
    expect(avisoDaEdicaoQueNaoEntrou("o limite de imagens desta hora acabou")).toBe(
      "A mudança não entrou: o limite de imagens desta hora acabou. O slide continua como estava. Próximo: peça de novo em “O que mudar neste slide”.",
    );
    expect(avisoDaEdicaoQueNaoEntrou()).toBe(
      "A mudança não entrou. O slide continua como estava. Próximo: peça de novo em “O que mudar neste slide”.",
    );
    expect(avisoDaEdicaoQueNaoEntrou("  ")).toBe(avisoDaEdicaoQueNaoEntrou());
  });

  it("avisoDoSlide escolhe o aviso pelo estado do slide", () => {
    const slide = slideDeModelo();
    const assinatura = assinaturaDoInteiro(slide);
    // imagem que vale, sem falha: nada
    expect(avisoDoSlide({ ...slide, inteiro: registro(assinatura) })).toBeNull();
    // a última mudança não entrou (só enquanto a imagem vale)
    const comFalha = registro(assinatura, {
      edicao_falhou: { detalhe: "a imagem nova saiu, mas não deu para guardar", em: RESERVA.em },
    });
    expect(avisoDoSlide({ ...slide, inteiro: comFalha })).toEqual({
      tipo: "edicao",
      texto:
        "A mudança não entrou: a imagem nova saiu, mas não deu para guardar. O slide continua como estava. Próximo: peça de novo em “O que mudar neste slide”.",
      ajustes: false,
    });
    // reserva
    const naReserva = { ...slide, inteiro: { versao: 1, metodo: "camadas", reserva: RESERVA } };
    expect(avisoDoSlide(naReserva as never)?.tipo).toBe("reserva");
    expect(avisoDoSlide(naReserva as never, { capaz: false })?.ajustes).toBe(true);
    // imagem velha (o texto mudou): o aviso da imagem velha, não o da falha antiga
    const depois = slideDeModelo({ b1: "Outro", b2: "O corpo" });
    expect(avisoDoSlide({ ...depois, inteiro: comFalha })?.tipo).toBe("velha");
    // slide sem registro: nada
    expect(avisoDoSlide(slide)).toBeNull();
  });

  it("edicaoQueNaoEntrou, temRegistroDoInteiro e caminhoDaImagem", () => {
    const slide = slideDeModelo();
    const assinatura = assinaturaDoInteiro(slide);
    const falha = { detalhe: " a IA de Imagem falhou ao criar a imagem nova ", em: RESERVA.em };
    expect(
      edicaoQueNaoEntrou({ ...slide, inteiro: registro(assinatura, { edicao_falhou: falha }) }),
    ).toEqual({ detalhe: "a IA de Imagem falhou ao criar a imagem nova", em: RESERVA.em });
    expect(edicaoQueNaoEntrou({ ...slide, inteiro: registro(assinatura) })).toBeNull();
    expect(temRegistroDoInteiro({ ...slide, inteiro: registro("x") })).toBe(true);
    expect(
      temRegistroDoInteiro({ ...slide, inteiro: { versao: 1, metodo: "camadas" } as SlideInteiro }),
    ).toBe(true);
    expect(temRegistroDoInteiro(slide)).toBe(false);
    expect(caminhoDaImagem({ ...slide, inteiro: registro("x") })).toBe("peca/inteiro-0-1.png");
    expect(
      caminhoDaImagem({ ...slide, inteiro: { versao: 1, metodo: "camadas" } as SlideInteiro }),
    ).toBeNull();
  });
});

describe("indicesComoImagem", () => {
  it("só os slides que já são a imagem inteira", () => {
    const base = slideDeModelo();
    const imagem = { ...base, index: 0, inteiro: registro(assinaturaDoInteiro(base)) };
    const velha = {
      ...slideDeModelo({ b1: "Outro", b2: "O corpo" }),
      index: 2,
      inteiro: registro(assinaturaDoInteiro(base)),
    };
    const nunca = { ...base, index: 3 };
    expect(indicesComoImagem([imagem, velha, nunca])).toEqual([0]);
  });
});

// ── A mudança de um slide que é imagem (marca em inteiro_avulsos) ────────────

const AGORA_DA_MARCA = Date.parse("2026-11-16T12:02:00.000Z");
const DESDE = "2026-11-16T12:00:00.000Z";

describe("a marca da mudança do slide", () => {
  const peca = {
    adapted_content: {
      inteiro_avulsos: {
        "2": { por: "u", desde: DESDE, edicao: true },
        "4": { por: "u", desde: "2026-11-16T11:50:00.000Z", edicao: true },
        lixo: { por: "u", desde: DESDE },
      },
    },
  };

  it("lê a marca que vale; a de mais de 4 minutos venceu (a função caiu)", () => {
    expect(mudancaDoSlide(peca, 2, AGORA_DA_MARCA)).toEqual({
      por: "u",
      desde: DESDE,
      edicao: true,
    });
    expect(mudancaDoSlide(peca, 4, AGORA_DA_MARCA)).toBeNull();
    expect(mudancaDoSlide(peca, 0, AGORA_DA_MARCA)).toBeNull();
    expect(slidesMudando(peca, AGORA_DA_MARCA)).toEqual([2]);
    // a marca de 2 também vence sozinha
    expect(slidesMudando(peca, AGORA_DA_MARCA + 3 * 60_000)).toEqual([]);
    expect(slidesMudando(null)).toEqual([]);
    expect(slidesMudando({ adapted_content: { inteiro_avulsos: [1] } })).toEqual([]);
  });
});

describe("desfechoDaMudanca", () => {
  const slide = slideDeModelo();
  const assinatura = assinaturaDoInteiro(slide);
  const antes = { path: "peca/inteiro-0-1.png", desde: DESDE };

  it("a imagem nova entrou e vale: atualizado", () => {
    const nova = registro(assinatura);
    nova.atual!.path = "peca/inteiro-0-2.png";
    expect(desfechoDaMudanca(antes, { ...slide, inteiro: nova })).toBe("atualizado");
    // reserva antes (sem imagem) e imagem depois
    expect(desfechoDaMudanca({ path: null, desde: DESDE }, { ...slide, inteiro: nova })).toBe(
      "atualizado",
    );
  });

  it("o servidor gravou o porquê depois do pedido: o aviso do slide diz", () => {
    const falha = registro(assinatura, {
      edicao_falhou: { detalhe: "x", em: "2026-11-16T12:01:30.000Z" },
    });
    expect(desfechoDaMudanca(antes, { ...slide, inteiro: falha })).toBe("aviso");
    const reserva = {
      versao: 1,
      metodo: "camadas",
      reserva: { ...RESERVA, em: "2026-11-16T12:01:00.000Z" },
    } as SlideInteiro;
    expect(desfechoDaMudanca({ path: null, desde: DESDE }, { ...slide, inteiro: reserva })).toBe(
      "aviso",
    );
  });

  it("nada gravado (ou só uma falha de antes do pedido): não entrou", () => {
    expect(desfechoDaMudanca(antes, { ...slide, inteiro: registro(assinatura) })).toBe(
      "nao_entrou",
    );
    const velhaFalha = registro(assinatura, {
      edicao_falhou: { detalhe: "x", em: "2026-11-16T11:00:00.000Z" },
    });
    expect(desfechoDaMudanca(antes, { ...slide, inteiro: velhaFalha })).toBe("nao_entrou");
  });

  it("imagem nova gravada, mas o texto mudou no meio: o aviso da imagem velha diz", () => {
    const nova = registro("outra assinatura");
    nova.atual!.path = "peca/inteiro-0-2.png";
    expect(desfechoDaMudanca(antes, { ...slide, inteiro: nova })).toBe("aviso");
  });
});

describe("“Todos os slides” espera a imagem nova do slide (parte pura)", () => {
  function relogio() {
    let t = 0;
    return {
      agora: () => t,
      esperar: async (ms: number) => {
        t += ms;
      },
    };
  }

  it("espera a marca sumir, relendo a peça a cada 15 s", async () => {
    const r = relogio();
    let invalidacoes = 0;
    const fim = await esperarMudancaDoSlide({
      // a marca dura 50 s
      emCurso: () => r.agora() < 50_000,
      invalidar: () => {
        invalidacoes += 1;
      },
      ...r,
    });
    expect(fim).toBe("terminou");
    expect(r.agora()).toBe(50_000);
    expect(invalidacoes).toBe(3);
  });

  it("sem ver a marca nenhuma vez, espera 20 s antes de concluir", async () => {
    const r = relogio();
    const fim = await esperarMudancaDoSlide({ emCurso: () => false, invalidar: () => {}, ...r });
    expect(fim).toBe("terminou");
    expect(r.agora()).toBe(20_000);
  });

  it("a marca aparece depois da releitura: conta a partir dela", async () => {
    const r = relogio();
    const fim = await esperarMudancaDoSlide({
      emCurso: () => r.agora() >= 4_000 && r.agora() < 90_000,
      invalidar: () => {},
      ...r,
    });
    expect(fim).toBe("terminou");
    expect(r.agora()).toBe(90_000);
  });

  it("até 7 minutos (o processo da imagem, da arte e do fundo limpo): depois disso, demorou", async () => {
    const r = relogio();
    const fim = await esperarMudancaDoSlide({ emCurso: () => true, invalidar: () => {}, ...r });
    expect(fim).toBe("demorou");
    expect(r.agora()).toBe(7 * 60_000);
  });

  it("o resultado na rodada: mudou se a pilha do Desfazer andou; senão, o porquê", () => {
    const slide = slideDeModelo();
    const assinatura = assinaturaDoInteiro(slide);
    expect(mudancaNaRodada({ pilhaAntes: "1:a", pilhaDepois: "2:b", slide })).toBeNull();
    const comFalha = {
      ...slide,
      inteiro: registro(assinatura, {
        edicao_falhou: { detalhe: "o texto da imagem saiu diferente.", em: "2026-11-16T12:01:00Z" },
      }),
    };
    expect(
      mudancaNaRodada({ pilhaAntes: "1:a", pilhaDepois: "1:a", slide: comFalha, desde: DESDE }),
    ).toBe("a mudança não entrou (o texto da imagem saiu diferente)");
    // falha gravada antes do pedido não conta
    expect(
      mudancaNaRodada({
        pilhaAntes: "1:a",
        pilhaDepois: "1:a",
        slide: comFalha,
        desde: "2026-11-16T12:05:00Z",
      }),
    ).toBe("a mudança não entrou");
    expect(mudancaNaRodada({ pilhaAntes: "1:a", pilhaDepois: "1:a", slide, demorou: true })).toBe(
      "a imagem nova está demorando; confira o slide daqui a pouco",
    );
  });

  it("slide sem imagem que vale refeito do original: mudou pela imagem nova, sem a pilha andar", () => {
    const slide = slideDeModelo();
    const assinatura = assinaturaDoInteiro(slide);
    const nova = registro(assinatura);
    nova.atual!.path = "peca/inteiro-0-2.png";
    const pilha = { pilhaAntes: "0:null", pilhaDepois: "0:null" };
    // reserva antes (sem imagem) e imagem nova que vale depois
    expect(
      mudancaNaRodada({ ...pilha, caminhoAntes: null, slide: { ...slide, inteiro: nova } }),
    ).toBeNull();
    // imagem velha antes e imagem nova que vale depois
    expect(
      mudancaNaRodada({
        ...pilha,
        caminhoAntes: "peca/inteiro-0-1.png",
        slide: { ...slide, inteiro: nova },
      }),
    ).toBeNull();
    // a mesma imagem de antes: não mudou
    expect(
      mudancaNaRodada({
        ...pilha,
        caminhoAntes: "peca/inteiro-0-2.png",
        slide: { ...slide, inteiro: nova },
      }),
    ).toBe("a mudança não entrou");
    // imagem nova que não vale (o texto mudou no meio): não conta como mudado
    const velha = registro("outra assinatura");
    velha.atual!.path = "peca/inteiro-0-3.png";
    expect(
      mudancaNaRodada({ ...pilha, caminhoAntes: null, slide: { ...slide, inteiro: velha } }),
    ).toBe("a mudança não entrou");
    // sem o caminho de antes, só a pilha conta (o jeito de antes)
    expect(mudancaNaRodada({ ...pilha, slide: { ...slide, inteiro: nova } })).toBe(
      "a mudança não entrou",
    );
  });
});

describe("o fim da mudança de um slide que é imagem", () => {
  it("só cita o “Desfazer” quando a pilha do slide andou", () => {
    expect(proximoDoSlideAtualizado(true)).toBe(
      "Próximo: confira o slide antes de aprovar. “Desfazer” volta ao de antes.",
    );
    expect(proximoDoSlideAtualizado(false)).toBe("Próximo: confira o slide antes de aprovar.");
  });

  it("slide fora da tela que não mudou: o aviso curto com o próximo passo", () => {
    expect(naoEntrouForaDaTela(3)).toEqual({
      titulo: "Slide 3: a mudança não entrou",
      descricao: "Abra o slide 3 e peça de novo em “O que mudar neste slide”.",
    });
  });
});

describe("“Todos os slides” com slides que são imagem", () => {
  it("o teto da cota e o tempo crescem com o número de slides que são imagem", () => {
    expect(imagensEmTodos(4)).toEqual({ teto: 24, tempo: "de 8 a 16 minutos" });
    expect(imagensEmTodos(1)).toEqual({ teto: 6, tempo: "de 2 a 4 minutos" });
  });

  it("a linha de custo diz quantos slides são imagem e o teto de todos", () => {
    expect(custoDoInteiro({ driver: "lovable-gateway" }, "Gemini 3 Pro Image", 4)).toBe(
      "Gemini 3 Pro Image incluso · 4 slides são imagem · até 24 imagens da cota · usa os créditos de IA do Lovable",
    );
    expect(custoDoInteiro({ driver: "google" }, "Gemini 3 Pro Image", 1)).toBe(
      "Gemini 3 Pro Image · 1 slide é imagem · até 6 imagens da cota · Sem estimativa: é cobrado na sua conta do provedor",
    );
    // um slide só: a linha de sempre
    expect(custoDoInteiro({ driver: "lovable-gateway" }, "Gemini 3 Pro Image")).toBe(
      "Gemini 3 Pro Image incluso · até 6 imagens da cota · usa os créditos de IA do Lovable",
    );
  });

  it("a linha de tempo diz o total e que a rodada para se sair da tela", () => {
    expect(tempoDasImagensEmTodos(4)).toBe(
      "Os 4 slides que são imagem levam de 8 a 16 minutos no total, um depois do outro. Fique nesta tela até o fim: se sair, a rodada para.",
    );
    expect(tempoDasImagensEmTodos(1)).toBe(
      "O slide que é imagem leva de 2 a 4 minutos no total, um depois do outro. Fique nesta tela até o fim: se sair, a rodada para.",
    );
  });
});

// ── Lote 3: a peça inteira em cadeia ─────────────────────────────────────────

const AGORA = Date.parse("2026-11-16T12:00:00.000Z");

function cadeia(extra: Partial<InteiroJob> = {}): InteiroJob {
  return {
    status: "running",
    execucao: "11111111-1111-4111-8111-111111111111",
    por: "33333333-3333-4333-8333-333333333333",
    alvos: [0, 1, 2, 3, 4, 5, 6, 7],
    feitos: [0, 1],
    reserva: [2],
    atual: 3,
    tentativa: 1,
    started_at: "2026-11-16T11:55:00.000Z",
    batida_em: "2026-11-16T11:59:30.000Z",
    provider: "lovable-gateway",
    model: "google/gemini-3-pro-image-preview",
    ...extra,
  };
}

const parou = (extra: Partial<InteiroJob> = {}) =>
  cadeia({
    status: "error",
    atual: undefined,
    ended_at: "2026-11-16T11:59:40.000Z",
    batida_em: "2026-11-16T11:59:40.000Z",
    ...extra,
  });
const FIM = Date.parse("2026-11-16T11:59:40.000Z");

describe("retomadaSozinha", () => {
  it("parada sem batida (a função caiu): agora, pela posição da cadeia", () => {
    const j = cadeia();
    expect(retomadaSozinha(j, AGORA, { capaz: true })).toBeNull();
    const depois = AGORA + 5 * 60_000;
    expect(retomadaSozinha(j, depois, { capaz: true })).toEqual({
      chave: "3:parado",
      quando: depois,
    });
    // andou e caiu de novo: chave nova (tenta de novo)
    expect(retomadaSozinha({ ...j, feitos: [0, 1, 3] }, depois, { capaz: true })?.chave).toBe(
      "4:parado",
    );
  });

  it("cota: quando o limite volta; sem a hora, 15 minutos depois", () => {
    const volta = "2026-11-16T12:25:00.000Z";
    expect(
      retomadaSozinha(parou({ parada: "cota", volta_em: volta }), AGORA, { capaz: true }),
    ).toEqual({
      chave: `3:cota:${volta}`,
      quando: Date.parse(volta),
    });
    expect(retomadaSozinha(parou({ parada: "cota" }), AGORA, { capaz: true })).toEqual({
      chave: "3:cota:",
      quando: FIM + 15 * 60_000,
    });
  });

  it("interna (e contador): 1 minuto; provedor (ocupada, fora, crédito): 5 minutos", () => {
    expect(retomadaSozinha(parou({ parada: "interna" }), AGORA, { capaz: true })).toEqual({
      chave: "3:interna",
      quando: FIM + 60_000,
    });
    expect(
      retomadaSozinha(parou({ parada: "interna", erro: FRASE_DA_PARADA.contador }), AGORA, {
        capaz: true,
      })?.chave,
    ).toBe("3:interna");
    expect(retomadaSozinha(parou({ parada: "provedor" }), AGORA, { capaz: true })).toEqual({
      chave: "3:provedor",
      quando: FIM + 5 * 60_000,
    });
  });

  it("modelo: só com a IA de imagem de agora que cria", () => {
    expect(retomadaSozinha(parou({ parada: "modelo" }), AGORA, { capaz: false })).toBeNull();
    expect(retomadaSozinha(parou({ parada: "modelo" }), AGORA, { capaz: true })).toEqual({
      chave: "3:modelo",
      quando: FIM,
    });
  });

  it("peça fora da revisão, terminada ou sem nada faltando: nada", () => {
    expect(retomadaSozinha(parou({ parada: "peca" }), AGORA, { capaz: true })).toBeNull();
    expect(retomadaSozinha(cadeia({ status: "done" }), AGORA, { capaz: true })).toBeNull();
    const completa = parou({ parada: "interna", feitos: [0, 1, 3, 4, 5, 6, 7] });
    expect(retomadaSozinha(completa, AGORA, { capaz: true })).toBeNull();
    expect(retomadaSozinha(null, AGORA, { capaz: true })).toBeNull();
  });
});

describe("fraseDaParada", () => {
  it("cota: a hora em que continua sozinha; depois, “continuando”", () => {
    const volta = new Date(AGORA + 25 * 60_000).toISOString();
    const job = parou({ parada: "cota", erro: FRASE_DA_PARADA.cota, volta_em: volta });
    expect(fraseDaParada(job, { agora: AGORA })).toMatch(
      /^O limite de imagens desta hora acabou\. A criação continua sozinha a partir das \d{2}:\d{2}, com a peça aberta\.$/,
    );
    expect(fraseDaParada(job, { agora: AGORA + 26 * 60_000 })).toBe(
      "O limite já voltou: continuando…",
    );
  });

  it("interna e contador: em instantes; ocupada e IA fora: em alguns minutos", () => {
    expect(fraseDaParada(parou({ parada: "interna", erro: FRASE_DA_PARADA.interna }))).toBe(
      "A criação foi interrompida. A criação continua sozinha em instantes, com a peça aberta.",
    );
    expect(fraseDaParada(parou({ parada: "interna", erro: FRASE_DA_PARADA.contador }))).toBe(
      "Não deu para conferir o limite de imagens agora. A criação continua sozinha em instantes, com a peça aberta.",
    );
    expect(fraseDaParada(parou({ parada: "provedor", erro: FRASE_DA_PARADA.ocupada }))).toBe(
      "A IA está ocupada agora. A criação continua sozinha em alguns minutos, com a peça aberta.",
    );
    expect(fraseDaParada(parou({ parada: "provedor", erro: FRASE_DA_PARADA.ia_fora }))).toContain(
      "em alguns minutos, com a peça aberta.",
    );
  });

  it("crédito: colocar créditos e abrir a peça de novo", () => {
    expect(fraseDaParada(parou({ parada: "provedor", erro: FRASE_DA_PARADA.credito }))).toBe(
      "Faltam créditos na IA de Imagem. Próximo: coloque créditos na conta do provedor e abra a peça de novo; a criação continua de onde parou.",
    );
  });

  it("modelo: Ajustes › IA para admin; pedir a um administrador para os outros", () => {
    const job = parou({ parada: "modelo", erro: FRASE_DA_PARADA.modelo });
    expect(fraseDaParada(job, { capaz: false, admin: true })).toBe(
      "A IA de imagem escolhida em Ajustes › IA não cria slides como imagem. Próximo: escolha em Ajustes › IA uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI); a criação continua sozinha com a peça aberta.",
    );
    expect(fraseDaParada(job, { capaz: false, admin: false })).toBe(
      "A IA de imagem escolhida em Ajustes › IA não cria slides como imagem. Próximo: peça a um administrador para escolher em Ajustes › IA uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI).",
    );
    // a IA de imagem já foi trocada: continua sozinha
    expect(fraseDaParada(job, { capaz: true })).toContain("continua sozinha em instantes");
  });

  it("depois da tentativa desta abertura: abrir a peça de novo mais tarde", () => {
    const job = parou({ parada: "provedor", erro: FRASE_DA_PARADA.ocupada });
    expect(fraseDaParada(job, { jaTentou: true })).toBe(
      `A IA está ocupada agora. ${NAO_CONTINUOU}`,
    );
    expect(NAO_CONTINUOU).toBe(
      "Não continuou agora. Próximo: abra a peça de novo mais tarde; a criação continua de onde parou.",
    );
    // em curso: continuando
    expect(fraseDaParada(job, { retomando: true })).toBe("A IA está ocupada agora. Continuando…");
  });

  it("peça fora da revisão: a frase gravada, com o próximo passo dela", () => {
    expect(fraseDaParada(parou({ parada: "peca", erro: FRASE_DA_PARADA.peca_mudou }))).toBe(
      FRASE_DA_PARADA.peca_mudou,
    );
  });

  it("frase antiga (com “Continuar”) vira a de agora; texto cru do provedor nunca aparece", () => {
    const antiga = parou({ parada: "provedor", erro: FRASES_ANTIGAS_DA_PARADA.ocupada });
    expect(fraseDaParada(antiga)).not.toContain("Continuar");
    expect(fraseDaParada(antiga)).toContain("A IA está ocupada agora.");
    const cru = parou({
      parada: "provedor",
      erro: "Rate limit do provider de IA (lovable-gateway). Tente novamente em instantes.",
    });
    expect(fraseDaParada(cru)).not.toContain("lovable-gateway");
    expect(fraseDaParada(cru)).not.toContain("provider");
    expect(fraseDaParada(parou({}))).toBe(
      "A criação foi interrompida. A criação continua sozinha em instantes, com a peça aberta.",
    );
  });
});

describe("andamentoDosInteiros", () => {
  it("andando: quantos de quantos, pode sair da tela e o que espera o fim", () => {
    const a = andamentoDosInteiros(cadeia(), AGORA);
    expect(a?.estado).toBe("andando");
    expect(a?.trabalhando).toBe(true);
    expect(a?.texto).toBe(
      "Criando os slides como imagem · 3 de 8. Cada slide aparece quando fica pronto; pode sair desta tela. Aprovar, exportar, publicar e as fotos esperam o fim.",
    );
  });

  it("parado: continuando sozinha; depois da tentativa, abrir a peça de novo mais tarde", () => {
    const a = andamentoDosInteiros(cadeia(), AGORA + 5 * 60_000);
    expect(a?.estado).toBe("parado");
    expect(a?.trabalhando).toBe(true);
    expect(a?.texto).toBe("A criação parou no meio · 3 de 8 prontos. Continuando…");
    const tentou = andamentoDosInteiros(cadeia(), AGORA + 5 * 60_000, { jaTentou: true });
    expect(tentou?.trabalhando).toBe(false);
    expect(tentou?.texto).toBe(`A criação parou no meio · 3 de 8 prontos. ${NAO_CONTINUOU}`);
  });

  it("parou: o que aconteceu e o próximo passo; trabalhando só quando continua agora", () => {
    const volta = new Date(AGORA + 25 * 60_000).toISOString();
    const cota = parou({ parada: "cota", erro: FRASE_DA_PARADA.cota, volta_em: volta });
    const antes = andamentoDosInteiros(cota, AGORA);
    expect(antes?.estado).toBe("parou");
    expect(antes?.trabalhando).toBe(false);
    expect(antes?.texto).toMatch(/^A criação parou · 3 de 8 prontos\. O limite de imagens/);
    const depois = andamentoDosInteiros(cota, AGORA + 26 * 60_000);
    expect(depois?.texto).toBe(
      "A criação parou · 3 de 8 prontos. O limite já voltou: continuando…",
    );
    expect(depois?.trabalhando).toBe(true);
    expect(andamentoDosInteiros(cota, AGORA, { retomando: true })?.trabalhando).toBe(true);
  });

  it("parou pelo modelo com a IA de imagem que não cria: leva a Ajustes › IA", () => {
    const job = parou({ parada: "modelo", erro: FRASE_DA_PARADA.modelo });
    expect(andamentoDosInteiros(job, AGORA, { capaz: false })?.ajustes).toBe(true);
    expect(andamentoDosInteiros(job, AGORA, { capaz: true })?.ajustes).toBe(false);
  });

  it("parou pela peça: a frase com o próximo passo; some depois de 10 minutos", () => {
    const peca = parou({ parada: "peca", erro: FRASE_DA_PARADA.peca_mudou });
    expect(andamentoDosInteiros(peca, AGORA)?.texto).toContain("Próximo:");
    expect(andamentoDosInteiros(peca, AGORA + 11 * 60_000)).toBeNull();
  });

  it("pronto, com o efeito; depois, o resumo fica enquanto algum slide segue com o desenho de antes", () => {
    const fim = cadeia({
      status: "done",
      feitos: [0, 1, 3, 4, 5, 6, 7],
      reserva: [2],
      atual: undefined,
      ended_at: "2026-11-16T11:59:50.000Z",
    });
    const a = andamentoDosInteiros(fim, AGORA);
    expect(a?.estado).toBe("pronto");
    expect(a?.efeito).toBe(true);
    expect(a?.texto).toBe(
      "7 de 8 viraram imagem; 1 segue com o desenho de antes (o motivo está no slide). Próximo: confira cada slide antes de aprovar.",
    );
    expect(inteirosTerminaramAgora(fim, AGORA)).toBe(true);
    const depois = andamentoDosInteiros(fim, AGORA + 5 * 60_000, { desenhoDeAntes: 1 });
    expect(depois?.estado).toBe("resumo");
    // o slide do desenho de antes virou imagem pelo campo de edição: o resumo some
    expect(andamentoDosInteiros(fim, AGORA + 5 * 60_000, { desenhoDeAntes: 0 })).toBeNull();
    const todos = { ...fim, feitos: [0, 1, 2, 3, 4, 5, 6, 7], reserva: [] };
    expect(andamentoDosInteiros(todos, AGORA)?.texto).toBe(
      "Os 8 slides viraram imagem. Próximo: confira cada slide antes de aprovar.",
    );
    expect(andamentoDosInteiros(fim, AGORA, { onde: "peca" })?.texto).toContain(
      "o motivo está na peça",
    );
  });

  it("sem job ou sem alvos: nada", () => {
    expect(andamentoDosInteiros(null, AGORA)).toBeNull();
    expect(andamentoDosInteiros(cadeia({ alvos: [] }), AGORA)).toBeNull();
  });
});

describe("cadeia na tela", () => {
  it("inteiroJobDaPeca lê e confere o job da peça", () => {
    expect(inteiroJobDaPeca({ adapted_content: { inteiro_job: cadeia() } })?.alvos).toHaveLength(8);
    expect(
      inteiroJobDaPeca({ adapted_content: { inteiro_job: { status: "running" } } }),
    ).toBeNull();
    expect(inteiroJobDaPeca(null)).toBeNull();
  });

  it("slideNaCadeia: sendo criado, na fila ou fora (e nada quando a cadeia não anda)", () => {
    const j = cadeia();
    expect(slideNaCadeia(j, 3, AGORA)).toBe("criando");
    expect(slideNaCadeia(j, 6, AGORA)).toBe("na_fila");
    expect(slideNaCadeia(j, 0, AGORA)).toBeNull();
    expect(slideNaCadeia(j, 3, AGORA + 5 * 60_000)).toBeNull();
  });

  it("slideNaCadeia: com 3 slides criados ao mesmo tempo, os 3 estão sendo criados", () => {
    const batida = new Date(AGORA - 10_000).toISOString();
    const j = cadeia({
      em_curso: {
        "3": { vaga: "a", batida_em: batida },
        "4": { vaga: "b", batida_em: batida },
        // vaga sem batida há mais de 7 min: o processo caiu, o slide volta à fila
        "6": { vaga: "c", batida_em: new Date(AGORA - 8 * 60_000).toISOString() },
      },
    });
    expect(slideNaCadeia(j, 3, AGORA)).toBe("criando");
    expect(slideNaCadeia(j, 4, AGORA)).toBe("criando");
    expect(slideNaCadeia(j, 6, AGORA)).toBe("na_fila");
  });

  it("desenhoDeAntesAgora conta só os slides da reserva que ainda não são imagem", () => {
    const vale = {
      ...slideDeModelo(),
      index: 2,
      inteiro: registro(assinaturaDoInteiro(slideDeModelo())),
    };
    const deAntes = { ...slideDeModelo(), index: 5 };
    const job = cadeia({ status: "done", reserva: [2, 5] });
    expect(desenhoDeAntesAgora(job, [vale, deAntes])).toBe(1);
    expect(desenhoDeAntesAgora(job)).toBe(2);
  });
});

describe("o começo que não aconteceu no Criar", () => {
  it("começa sozinho só com motivo que passa e a IA de imagem que cria", () => {
    expect(comecoSozinho({ motivo: "ocupada" }, { capaz: true })).toBe(true);
    expect(comecoSozinho({ motivo: "falha" }, { capaz: true })).toBe(true);
    expect(comecoSozinho({ motivo: "sem_originais" }, { capaz: true })).toBe(false);
    expect(comecoSozinho({ motivo: "ocupada" }, { capaz: false })).toBe(false);
    expect(comecoSozinho(null, { capaz: true })).toBe(false);
  });

  it("a frase: a do servidor; sem a IA que cria, Ajustes › IA; depois da tentativa, mais tarde", () => {
    expect(fraseDoNaoComecouNaTela({ motivo: "ocupada" }, { onde: "peca", capaz: true })).toBe(
      "Os slides não começaram como imagem no Criar. A criação começa sozinha com a peça aberta.",
    );
    expect(fraseDoNaoComecouNaTela({ motivo: "falha" }, { onde: "criar", capaz: true })).toBe(
      "Os slides não começaram como imagem. Próximo: abra a peça; a criação começa sozinha.",
    );
    expect(
      fraseDoNaoComecouNaTela({ motivo: "modelo" }, { onde: "peca", capaz: false, admin: true }),
    ).toBe(
      "Os slides não começaram como imagem: a IA de imagem escolhida em Ajustes › IA não cria slides como imagem. Próximo: escolha em Ajustes › IA uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI); a criação começa sozinha com a peça aberta.",
    );
    expect(
      fraseDoNaoComecouNaTela({ motivo: "modelo" }, { onde: "peca", capaz: false, admin: false }),
    ).toContain("peça a um administrador");
    expect(
      fraseDoNaoComecouNaTela({ motivo: "ocupada" }, { onde: "peca", capaz: true, jaTentou: true }),
    ).toContain("Próximo: abra a peça de novo mais tarde");
    // sem os originais, começar de novo não adianta: a frase do servidor, sempre
    expect(
      fraseDoNaoComecouNaTela({ motivo: "sem_originais" }, { onde: "peca", capaz: false }),
    ).toContain("salve o modelo de novo em Biblioteca › Modelos");
  });
});

describe("a criação dos slides no Criar (lote 4)", () => {
  const AGORA_CRIAR = Date.parse("2026-11-16T12:00:30.000Z");
  const nova = {
    created_at: "2026-11-16T12:00:10.000Z",
    reference_model_id: "modelo",
    adapted_content: { slides: [] },
  };
  const andando = cadeia({
    alvos: [0, 1],
    feitos: [],
    reserva: [],
    atual: undefined,
    started_at: "2026-11-16T12:00:20.000Z",
    batida_em: "2026-11-16T12:00:20.000Z",
  });

  it("logo depois do Gerar, com a IA de imagem que cria e sem andamento: começando (até 30 s)", () => {
    expect(faseDosSlidesComoImagem(nova, { capaz: true, agora: AGORA_CRIAR })).toBe("comecando");
    expect(
      faseDosSlidesComoImagem(nova, { capaz: true, agora: Date.parse("2026-11-16T12:00:41.000Z") }),
    ).toBeNull();
    expect(faseDosSlidesComoImagem(nova, { capaz: false, agora: AGORA_CRIAR })).toBeNull();
    expect(
      faseDosSlidesComoImagem(
        { ...nova, reference_model_id: null },
        { capaz: true, agora: AGORA_CRIAR },
      ),
    ).toBeNull();
  });

  it("com o andamento gravado: criando enquanto anda; terminou, nada", () => {
    const comJob = { ...nova, adapted_content: { inteiro_job: andando } };
    expect(faseDosSlidesComoImagem(comJob, { capaz: true, agora: AGORA_CRIAR })).toBe("criando");
    const fim = { ...nova, adapted_content: { inteiro_job: { ...andando, status: "done" } } };
    expect(faseDosSlidesComoImagem(fim, { capaz: true, agora: AGORA_CRIAR })).toBeNull();
  });

  it("não começou (motivo gravado): sem 'começando'; com a criação andando, o motivo some", () => {
    const naoComecou = {
      ...nova,
      adapted_content: {
        inteiro_nao_comecou: { motivo: "ocupada", em: "2026-11-16T12:00:12.000Z" },
      },
    };
    expect(faseDosSlidesComoImagem(naoComecou, { capaz: true, agora: AGORA_CRIAR })).toBeNull();
    expect(naoComecouDaPeca(naoComecou)).toEqual({
      motivo: "ocupada",
      em: "2026-11-16T12:00:12.000Z",
    });
    expect(
      naoComecouDaPeca({
        adapted_content: { ...naoComecou.adapted_content, inteiro_job: andando },
      }),
    ).toBeNull();
  });
});

describe("vistaDaMarca (achado 6 do Lote 64: a marca renovada depois da imagem nova)", () => {
  const slide = slideDeModelo();
  const assinatura = assinaturaDoInteiro(slide);
  const antiga = registro(assinatura);
  const nova = registro(assinatura);
  nova.atual!.path = "peca/inteiro-0-2.png";
  const INICIO = "2026-11-16T12:00:00.000Z";
  const marca = (desde: string) => ({
    por: "u1",
    desde,
    edicao: true as const,
    inicio: INICIO,
    antes: antiga.atual!.path,
  });

  it("a renovação da marca (desde novo, mesmo começo) não vira pedido novo, e o fim diz atualizado", () => {
    const vista = vistaDaMarca(undefined, marca(INICIO), { ...slide, inteiro: antiga }, () => "p0");
    expect(vista).toEqual({ path: antiga.atual!.path, desde: INICIO, pilha: "p0" });
    // a imagem nova já foi gravada e a arte renova a marca: a mesma mudança
    expect(
      vistaDaMarca(
        vista!,
        marca("2026-11-16T12:02:00.000Z"),
        { ...slide, inteiro: nova },
        () => "p1",
      ),
    ).toBeNull();
    expect(desfechoDaMudanca(vista!, { ...slide, inteiro: nova })).toBe("atualizado");
  });

  it("a tela aberta no meio do pedido compara com a imagem de antes gravada na marca", () => {
    const vista = vistaDaMarca(
      undefined,
      marca("2026-11-16T12:02:00.000Z"),
      { ...slide, inteiro: nova },
      () => "p1",
    );
    expect(vista?.path).toBe(antiga.atual!.path);
    expect(desfechoDaMudanca(vista!, { ...slide, inteiro: nova })).toBe("atualizado");
  });

  it("marca antiga (sem o começo): enquanto ela não some, é a mesma mudança", () => {
    const vista = { path: antiga.atual!.path, desde: INICIO, pilha: "p0" };
    expect(
      vistaDaMarca(
        vista,
        { por: "u1", desde: "2026-11-16T12:02:00.000Z" },
        { ...slide, inteiro: nova },
        () => "p1",
      ),
    ).toBeNull();
  });

  it("outro pedido (outro começo) é uma mudança nova", () => {
    const vista = { path: antiga.atual!.path, desde: INICIO, pilha: "p0" };
    const outro = {
      ...marca("2026-11-16T12:10:00.000Z"),
      inicio: "2026-11-16T12:10:00.000Z",
      antes: nova.atual!.path,
    };
    expect(vistaDaMarca(vista, outro, { ...slide, inteiro: nova }, () => "p2")).toEqual({
      path: nova.atual!.path,
      desde: "2026-11-16T12:10:00.000Z",
      pilha: "p2",
    });
  });
});
