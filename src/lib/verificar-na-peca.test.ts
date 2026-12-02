import { describe, expect, it } from "vitest";

import {
  confirmarDados,
  dadosMarcados,
  ehRecusaDoVerificar,
  fraseDoSemDado,
  fraseDosTrechos,
  fraseDosTrechosNoAprovar,
  recusaDoVerificar,
  trechosAVerificar,
} from "./verificar-na-peca";

// IA2 (revisão de 23/11): o aviso só aparecia dentro de "Base da peça", recolhido, e a
// peça aprovava com o marcador literal; o publicar passou a recusar (409 verificar_pendente)
describe("trechos com [VERIFICAR] no que vai ao ar", () => {
  it("carrossel: conta por slide, sem contar em dobro o texto corrido que repete os blocos", () => {
    const t = trechosAVerificar("instagram_carousel", {
      slides: [
        { index: 0, text: "Capa" },
        {
          index: 1,
          text: "Cresceu [VERIFICAR: 30%] em [VERIFICAR] meses",
          image_brief: "[VERIFICAR] não sai escrito",
        },
        {
          index: 2,
          blocks: { b2: "[Verificar: nome do cliente]" },
          text: "[Verificar: nome do cliente]",
        },
      ],
      caption: "Veja [VERIFICAR: dado da pesquisa]",
      versoes: [{ conteudo: { caption: "[VERIFICAR] numa versão guardada" } }],
    });
    expect(t?.total).toBe(4);
    expect(t?.semDado).toBe(1);
    expect(t?.onde).toEqual(["slide 2", "slide 3", "legenda"]);
    expect(t?.lugares[0]).toMatchObject({ onde: "slide 2", numero: 2 });
    expect(fraseDosTrechos(t!)).toBe(
      "4 trechos com [VERIFICAR] para confirmar, em: slide 2, slide 3 e legenda. Próximo: confirme ou troque cada dado antes de aprovar.",
    );
    expect(fraseDosTrechos(t!, "publicar")).toContain("antes de publicar.");
  });

  it("LinkedIn: o texto publicado conta uma vez (os blocos de onde ele saiu não somam)", () => {
    const t = trechosAVerificar("linkedin_post", {
      blocks: { hook: "Em [VERIFICAR: 2025] cresceu" },
      text: "Em [VERIFICAR: 2025] cresceu\n\nresto",
    });
    expect(t).toMatchObject({ total: 1, onde: ["texto"] });
    expect(fraseDosTrechosNoAprovar(t!)).toBe(
      "Esta peça ainda tem 1 trecho com [VERIFICAR] para confirmar, em: texto. Confirme ou troque o dado antes de aprovar: com o marcador, ela não publica nem agenda.",
    );
    expect(trechosAVerificar("x_post", { text: "a", thread: ["b [VERIFICAR]"] })?.onde).toEqual([
      "texto",
    ]);
  });

  it("post do Instagram: o card é chamado de slide, como no campo da tela", () => {
    expect(
      trechosAVerificar("instagram_post", { card: { text: "[VERIFICAR: 9 mil]" } })?.onde,
    ).toEqual(["slide"]);
  });

  it("sem marcador, nada", () => {
    expect(
      trechosAVerificar("instagram_carousel", {
        slides: [{ text: "Verificar a conta" }],
        caption: "ok",
      }),
    ).toBeNull();
    expect(trechosAVerificar("instagram_carousel", null)).toBeNull();
  });

  it("marcador sem o dado: o caminho é reescrever (no campo, ou pelo Claude quando não há campo)", () => {
    const t = trechosAVerificar("instagram_carousel", { caption: "[VERIFICAR] e [VERIFICAR]" })!;
    expect(fraseDoSemDado(t, "campo")).toBe(
      "2 trechos estão sem o dado: reescreva no campo do slide ou da legenda.",
    );
    expect(fraseDoSemDado(t, "claude")).toContain("peça ao seu Claude");
    expect(fraseDoSemDado(t, "conectar")).toContain("conecte o Claude no topo");
    expect(fraseDoSemDado(t, "admin")).toContain("a um administrador");
  });
});

// 2ª revisão (R1): o servidor olha só a abertura; o marcador sem "]" também conta
it("marcador aberto, sem o ]: conta como sem dado e a tela para como o servidor", () => {
  const adapted = { slides: [{ index: 0, text: "Cresceu [VERIFICAR: 30% em 2024" }] };
  expect(trechosAVerificar("instagram_carousel", adapted)).toMatchObject({ total: 1, semDado: 1 });
  expect(recusaDoVerificar("instagram_carousel", adapted, "now")).toContain("no slide 1");
  // o aberto não engole o marcador fechado que vem depois
  const dois = { caption: "a [VERIFICAR: x e [VERIFICAR: 9] fim" };
  expect(trechosAVerificar("instagram_reel", dois)).toMatchObject({ total: 2, semDado: 1 });
  expect(confirmarDados(dois, {}).adapted.caption).toBe("a [VERIFICAR: x e 9 fim");
});

describe("a tela para antes de preparar artes, com a frase do servidor", () => {
  it("a mesma frase do verificar-no-ar, pelo primeiro lugar e pela ação", () => {
    expect(
      recusaDoVerificar(
        "instagram_carousel",
        {
          slides: [
            { index: 0, text: "x" },
            { index: 1, title: "[VERIFICAR: 3]" },
          ],
        },
        "schedule",
      ),
    ).toBe(
      "Esta peça ainda tem um dado a confirmar no slide 2. Confirme ou tire o trecho marcado com [VERIFICAR] antes de agendar.",
    );
    expect(recusaDoVerificar("linkedin_post", { text: "[VERIFICAR: x]" }, "now")).toContain(
      "a confirmar no texto. Confirme ou tire o trecho marcado com [VERIFICAR] antes de publicar.",
    );
    expect(recusaDoVerificar("instagram_reel", { caption: "ok" }, "now")).toBeNull();
  });
  it("reconhece a recusa do servidor pela frase (o código não chega à tela)", () => {
    expect(
      ehRecusaDoVerificar(
        "Esta peça ainda tem um dado a confirmar na legenda. Confirme ou tire o trecho marcado com [VERIFICAR] antes de publicar.",
      ),
    ).toBe(true);
    expect(ehRecusaDoVerificar("O Zernio recusou a mídia.")).toBe(false);
  });
});

describe("Confirmei os dados", () => {
  it("troca [VERIFICAR: X] por X em tudo que vai ao ar, no gancho e na ideia; o sem dado fica", () => {
    const adapted = {
      text: "Cresceu [VERIFICAR: 30%]",
      thread: ["e [verificar:  2 mil ]"],
      caption: "Leia [VERIFICAR: o estudo] e [VERIFICAR]",
      blocks: { hook: "Cresceu [VERIFICAR: 30%]" },
      slides: [
        {
          index: 0,
          title: "[VERIFICAR: 9] passos",
          paragraphs: ["a [VERIFICAR: b]"],
          cta: { label: "[VERIFICAR: Fale]" },
          chart: { label: "x", bars: [{ label: "[VERIFICAR: 2024]", value: 1 }] },
          blocks: { b1: "[VERIFICAR: Ana]" },
          image_brief: "[VERIFICAR: não mexe]",
        },
      ],
      edicoes: { "0": [{ text: "[VERIFICAR: pilha fica]" }] },
    };
    const core = {
      hook: { written: "Gancho [VERIFICAR: 40%]", visual: "v" },
      idea: "Ideia [VERIFICAR: 1º]",
      verify_flags: ["[VERIFICAR: 30%]", "Slide 1: confira 9", "[VERIFICAR]"],
    };
    expect(dadosMarcados(adapted, core)).toEqual(
      expect.arrayContaining(["30%", "2 mil", "o estudo", "9", "Ana", "40%", "1º"]),
    );
    const r = confirmarDados(adapted, core);
    expect(r.adapted.text).toBe("Cresceu 30%");
    expect(r.adapted.thread).toEqual(["e 2 mil"]);
    expect(r.adapted.caption).toBe("Leia o estudo e [VERIFICAR]");
    expect(r.adapted.blocks).toEqual({ hook: "Cresceu 30%" });
    const slide = (r.adapted.slides as Record<string, unknown>[])[0];
    expect(slide.title).toBe("9 passos");
    expect(slide.paragraphs).toEqual(["a b"]);
    expect(slide.cta).toEqual({ label: "Fale" });
    expect(slide.chart).toEqual({ label: "x", bars: [{ label: "2024", value: 1 }] });
    expect(slide.blocks).toEqual({ b1: "Ana" });
    // o que não vai ao ar não muda
    expect(slide.image_brief).toBe("[VERIFICAR: não mexe]");
    expect(r.adapted.edicoes).toEqual(adapted.edicoes);
    expect(r.core.hook).toEqual({ written: "Gancho 40%", visual: "v" });
    expect(r.core.idea).toBe("Ideia 1º");
    expect(r.core.verify_flags).toEqual(["Slide 1: confira 9", "[VERIFICAR]"]);
    expect(r.trocados).toBe(11);
    // a entrada não é alterada
    expect(adapted.text).toBe("Cresceu [VERIFICAR: 30%]");
  });

  it("nada com dado para confirmar: zero trocados", () => {
    expect(confirmarDados({ caption: "[VERIFICAR] só" }, {}).trocados).toBe(0);
  });
});
