import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CarouselSlideRender } from "@/components/carousel-slide-render";

import { SLIDES_DE_MODELO, type SlideDeModelo } from "./__fixtures__/peca-de-modelo";
import {
  VERSAO_INTEIRO,
  assinaturaDoInteiro,
} from "../../supabase/functions/_shared/slide-inteiro";

// O desenho da peça de modelo, como o React o entrega (sem o ajuste de letra, que
// só roda no navegador e só lê o que este HTML traz).
function desenhar(slide: SlideDeModelo, versao: number, usarMarca = false): string {
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(CarouselSlideRender, {
        text: "",
        aspect: "4:5",
        index: slide.index,
        total: 11,
        brand: { name: "Marca Teste", palette: {}, typography: {} },
        imageUrl: slide.photo_slot ? "https://exemplo.test/foto.png" : null,
        slide: {
          blocks: slide.blocks,
          photo_slot: slide.photo_slot,
          reference: {
            plan: slide.plan,
            fontes: { titulo: "Plus Jakarta Sans", texto: "Inter" },
            versao,
            proporcao: 1.25,
            usar_marca: usarMarca,
          },
        },
      } as never),
    ),
  );
}

describe("peça de modelo antiga (versão 2 e 3) sai como sempre saiu", () => {
  // Os arquivos `__fixtures__/desenho-v*.html` foram gerados com o desenho da
  // origin/main (2d7a1a2), antes de qualquer correção da versão 4. Se este teste
  // falhar, uma peça antiga (inclusive aprovada) mudou de desenho.
  //
  // PROIBIDO rodar `vitest -u` (ou apagar os .html) para "consertar" este teste.
  // Peça de versão 2 ou 3 não muda de desenho. Se a mudança for mesmo desejada e
  // combinada com o Samuel, atualize e leia o diff de CADA .html antes do commit:
  // todo trecho diferente é uma peça antiga desenhada de outro jeito.
  for (const versao of [2, 3]) {
    for (const slide of SLIDES_DE_MODELO) {
      it(`versão ${versao}, slide ${slide.index}`, async () => {
        await expect(desenhar(slide, versao)).toMatchFileSnapshot(
          `./__fixtures__/desenho-v${versao}-slide-${slide.index}.html`,
        );
      });
    }
  }
  it("versão 3 com as cores da marca", async () => {
    await expect(desenhar(SLIDES_DE_MODELO[4], 3, true)).toMatchFileSnapshot(
      "./__fixtures__/desenho-v3-marca-slide-6.html",
    );
  });
});

describe("peça de modelo de versão 4: correções de desenho ativas", () => {
  const slide = (index: number) => SLIDES_DE_MODELO.find((s) => s.index === index)!;
  const bloco = (html: string, id: string) =>
    html.match(new RegExp(`<div[^>]*data-ref-block="${id}"[^>]*>`))?.[0] ?? "";

  it("a pontuação colada na palavra vai num trecho próprio (na versão 3, não)", () => {
    const v4 = desenhar(slide(1), 4);
    expect(v4).toContain('silêncio</span><span data-ref-punct="">.</span>');
    expect(desenhar(slide(1), 3)).not.toContain("data-ref-punct");
    const v4s10 = desenhar(slide(10), 4);
    expect(v4s10).toContain('E se<span data-ref-punct="">,</span> na próxima reunião');
  });

  it("o selo do número fica numa linha e encolhe sozinho (na versão 3, não)", () => {
    const v4 = bloco(desenhar(slide(6), 4), "b1");
    expect(v4).toContain('data-selo=""');
    expect(v4).toContain('data-style="selo|b1"');
    expect(v4).toContain("white-space:nowrap");
    expect(bloco(desenhar(slide(6), 3), "b1")).not.toContain("data-selo");
    // manchete sem fundo não é selo
    expect(bloco(desenhar(slide(6), 4), "b2")).not.toContain("data-selo");
  });

  it("o desenho não troca o alinhamento nem a caixa que a planta traz (a edição da pessoa vale)", () => {
    // a leitura gravou o terceiro item à direita; alinhar irmãos é da criação da planta, não do desenho
    const v3 = desenhar(slide(1), 3);
    const v4 = desenhar(slide(1), 4);
    for (const id of ["b3", "b4", "b5"]) {
      const alinhamento = (html: string) => /text-align:(\w+)/.exec(bloco(html, id))?.[1];
      const esquerda = (html: string) => /[;"]left:([\d.]+)%/.exec(bloco(html, id))?.[1];
      expect(alinhamento(v4)).toBe(alinhamento(v3));
      expect(esquerda(v4)).toBe(esquerda(v3));
    }
    expect(bloco(v4, "b5")).toContain("text-align:right");
    // pedido explícito na edição: "centralize o terceiro"
    const editado = {
      ...slide(1),
      plan: {
        ...slide(1).plan,
        blocos: slide(1).plan.blocos.map((b) =>
          b.id === "b5" ? { ...b, alinhamento: "centro" as const } : b,
        ),
      },
    };
    expect(bloco(desenhar(editado, 4), "b5")).toContain("text-align:center");
  });

  it("botão curto com fundo é selo, com a largura medida e a folga para abrir", () => {
    const base = slide(6);
    const comBotao = {
      ...base,
      blocks: { ...base.blocks, b1: "Saiba +" },
      plan: {
        ...base.plan,
        blocos: base.plan.blocos.map((b) =>
          b.id === "b1" ? { ...b, papel: "botao" as const, alinhamento: "esquerda" as const } : b,
        ),
      },
    };
    const v4 = bloco(desenhar(comBotao, 4), "b1");
    expect(v4).toContain('data-selo=""');
    expect(v4).toContain('data-w="11"');
    // o título vem logo à direita, na mesma linha: a caixa encosta nele e só abre
    // para a esquerda, até a margem (8% do slide)
    expect(v4).toContain('data-selo-room="1.2"');
    expect(bloco(desenhar(comBotao, 3), "b1")).not.toContain("data-selo");
  });

  it("fundo quase da cor do painel não é pintado; o do selo continua", () => {
    const v3 = desenhar(slide(6), 3);
    const v4 = desenhar(slide(6), 4);
    expect(bloco(v3, "b7")).toContain("background-color:#fdfefd");
    expect(bloco(v4, "b7")).not.toContain("background-color");
    expect(bloco(v4, "b1")).toContain("background-color:#0295fb");
  });

  it("a manchete que já entra na foto não abre mais por cima dela", () => {
    const largura = (html: string) => /width:([\d.]+)%/.exec(bloco(html, "b2"))?.[1];
    expect(Number(largura(desenhar(slide(10), 3)))).toBeGreaterThan(57.13);
    expect(Number(largura(desenhar(slide(10), 4)))).toBe(57.13);
  });

  it("os chips da fórmula (texto com fundo, duas linhas) não são selo: mesma letra e mesma caixa da versão 3", () => {
    const v3 = desenhar(slide(6), 3);
    const v4 = desenhar(slide(6), 4);
    const numero = (html: string, id: string, nome: string) =>
      Number(new RegExp(`${nome}[=:]"?([\\d.]+)`).exec(bloco(html, id))?.[1]);
    for (const id of ["b7", "b9", "b11"]) {
      expect(bloco(v4, id)).not.toContain("data-selo");
      expect(bloco(v4, id)).not.toContain("white-space:nowrap");
      // o ajuste de letra parte destes números e agrupa por este estilo: iguais nas duas versões
      for (const nome of ["data-size", "data-pitch", "data-h", "data-room", "font-size"]) {
        expect(numero(v4, id, nome)).toBe(numero(v3, id, nome));
        expect(numero(v4, id, nome)).toBeGreaterThan(0 - 1);
      }
      expect(numero(v4, id, "data-size")).toBeGreaterThanOrEqual(numero(v3, id, "data-size"));
      expect(/data-style="([^"]+)"/.exec(bloco(v4, id))?.[1]).toBe(
        /data-style="([^"]+)"/.exec(bloco(v3, id))?.[1],
      );
      for (const lado of ["left", "top", "width", "height"]) {
        expect(numero(v4, id, `(?:^|;|")${lado}`)).toBe(numero(v3, id, `(?:^|;|")${lado}`));
      }
    }
  });

  it("sinal que o texto vizinho já traz não é desenhado de novo", () => {
    const base = slide(6);
    const comSinal = {
      ...base,
      blocks: { ...base.blocks, b9: "+ [[custo]] real", b11: "= proposta no [[ponto certo]]" },
    };
    const icones = (html: string) => (html.match(/<path /g) ?? []).length;
    expect(icones(desenhar(comSinal, 3))).toBe(2);
    expect(icones(desenhar(comSinal, 4))).toBe(0);
    // o texto da peça real não traz o sinal: os dois ficam
    expect(icones(desenhar(base, 4))).toBe(2);
  });
});

describe("slide que é imagem: nunca a planta à mostra enquanto a imagem carrega", () => {
  const base = SLIDES_DE_MODELO[0];
  const slideDaPlanta = {
    blocks: base.blocks,
    photo_slot: base.photo_slot,
    reference: {
      plan: base.plan,
      fontes: { titulo: "Plus Jakarta Sans", texto: "Inter" },
      versao: 4,
      proporcao: 1.25,
      usar_marca: false,
    },
  };
  const desenharComImagem = (inteiro: unknown) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(CarouselSlideRender, {
          text: "",
          aspect: "4:5",
          index: base.index,
          total: 11,
          brand: { name: "Marca Teste", palette: {}, typography: {} },
          imageUrl: null,
          slide: { ...slideDaPlanta, inteiro },
        } as never),
      ),
    );

  it("com imagem que vale e ainda sem carregar: capa de carregamento por cima, fora do PNG", () => {
    const html = desenharComImagem({
      versao: VERSAO_INTEIRO,
      metodo: "imagem",
      atual: {
        path: "p/slide-1.png",
        assinatura: assinaturaDoInteiro(slideDaPlanta as never),
        em: "2026-11-17T00:00:00Z",
      },
      anteriores: [],
    });
    const capa = html.match(/<div[^>]*data-inteiro-carregando=""[^>]*>/)?.[0] ?? "";
    expect(capa).toContain("data-export-exclude");
    expect(capa).toContain('aria-busy="true"');
    expect(capa).toContain("z-index:4");
    // o skeleton é um véu leve: sem fundo opaco, a planta aparece por baixo
    expect(capa).toContain("background:var(--via-surface)");
    // primeira vez: só o skeleton, sem o símbolo girando
    expect(html).not.toContain('data-slot="spinner"');
    expect(html).toContain("ce-skeleton");
    expect(html).toContain('data-inteiro=""');
  });

  it("sem imagem que vale: a planta é o desenho do slide, sem capa", () => {
    const html = desenharComImagem(undefined);
    expect(html).not.toContain("data-inteiro-carregando");
    expect(html).not.toContain('data-inteiro=""');
  });
});
