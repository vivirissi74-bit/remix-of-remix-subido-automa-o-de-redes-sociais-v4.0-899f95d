import { describe, expect, it } from "vitest";

import {
  mesmoConteudo,
  motivoParaNaoGravar,
  motivoParaNaoTirar,
  PECA_MUDOU,
  podeTirarSlide,
  quantosSlides,
  slidesOcupados,
  tirarSlide,
  VENDO_OUTRA_VERSAO,
} from "./tirar-slide";
import { comCamadasNosSlides } from "./camadas";
import { conteudoParaVer } from "./versoes-da-peca";

const agora = Date.parse("2026-11-21T23:40:00Z");

function carrossel(n: number, extra: Record<string, unknown> = {}) {
  return {
    channel_type: "instagram_carousel",
    caption: "legenda",
    slides: Array.from({ length: n }, (_, i) => ({ index: i, text: `slide ${i}` })),
    ...extra,
  };
}

describe("excluir um slide do carrossel", () => {
  it("tira só o slide pedido, sobe os seguintes e mantém a legenda", () => {
    const r = tirarSlide("instagram_carousel", carrossel(4), 1, agora);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const slides = r.adapted.slides as { index: number; text: string }[];
    expect(slides.map((s) => [s.index, s.text])).toEqual([
      [0, "slide 0"],
      [1, "slide 2"],
      [2, "slide 3"],
    ]);
    expect(r.adapted.caption).toBe("legenda");
    expect(r.restantes).toBe(3);
  });

  it("não mexe no adapted_content de entrada (o Desfazer grava o anterior)", () => {
    const antes = carrossel(3);
    const copia = JSON.parse(JSON.stringify(antes));
    tirarSlide("instagram_carousel", antes, 0, agora);
    expect(antes).toEqual(copia);
  });

  it("renumera tudo que é guardado por número e tira as artes finais", () => {
    const r = tirarSlide(
      "instagram_carousel",
      carrossel(4, {
        slide_renders: [
          { index: 0, path: "p/0.png" },
          { index: 3, path: "p/3.png" },
        ],
        camadas: { "0": "c0", "1": "c1", "3": "c3" },
        inteiros: { "2": "i2" },
        edicoes: { "1": [{ index: 1, text: "e1" }], "2": [{ index: 2, text: "e2" }] },
        camadas_pendentes: { "1": "", "3": "" },
        pedido_claude: { index: 3, instrucao: "x", pedido_em: "y", erro: "venceu" },
        slide_images_job: {
          status: "done",
          total: 4,
          done: 4,
          failed_indexes: [1, 3],
          started_at: "x",
        },
        inteiro_job: {
          status: "done",
          alvos: [0, 1, 2, 3],
          feitos: [0, 2],
          reserva: [3],
          atual: 1,
        },
      }),
      1,
      agora,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adapted.slide_renders).toBeUndefined();
    expect(r.adapted.camadas).toEqual({ "0": "c0", "2": "c3" });
    expect(r.adapted.inteiros).toEqual({ "1": "i2" });
    // o número de dentro da pilha anda junto: o Desfazer troca pelo número de dentro
    expect(r.adapted.edicoes).toEqual({ "1": [{ index: 1, text: "e2" }] });
    expect(r.adapted.camadas_pendentes).toEqual({ "2": "" });
    expect((r.adapted.pedido_claude as { index: number }).index).toBe(2);
    expect((r.adapted.slide_images_job as { failed_indexes: number[] }).failed_indexes).toEqual([
      2,
    ]);
    const job = r.adapted.inteiro_job as Record<string, unknown>;
    expect(job.alvos).toEqual([0, 1, 2]);
    expect(job.feitos).toEqual([0, 1]);
    expect(job.reserva).toEqual([2]);
    expect(job.atual).toBeUndefined();
  });

  it("o pedido vencido do slide que saiu também sai", () => {
    const r = tirarSlide(
      "instagram_carousel",
      carrossel(3, { pedido_claude: { index: 1, instrucao: "x", pedido_em: "y", erro: "venceu" } }),
      1,
      agora,
    );
    expect(r.ok && "pedido_claude" in r.adapted).toBe(false);
  });

  it("pedido antigo que venceu pelo tempo não trava a exclusão", () => {
    const velho = new Date(agora - 25 * 3_600_000).toISOString();
    const r = tirarSlide(
      "instagram_carousel",
      carrossel(4, { pedido_claude: { index: 3, instrucao: "x", pedido_em: velho } }),
      1,
      agora,
    );
    expect(r.ok && (r.adapted.pedido_claude as { index: number }).index).toBe(2);
  });

  it("lote marcado como em andamento há mais de 10 min não trava a exclusão", () => {
    const parado = new Date(agora - 11 * 60_000).toISOString();
    const r = tirarSlide(
      "instagram_carousel",
      carrossel(4, { slide_images_job: { status: "running", started_at: parado } }),
      1,
      agora,
    );
    expect(r.ok).toBe(true);
  });

  it("pendências 'Slide N: confira' andam junto e a do slide tirado sai", () => {
    const core = {
      idea: "x",
      verify_flags: ["Slide 2: confira 10%", "Slide 4: confira 37%", "fonte do dado"],
    };
    const r = tirarSlide("instagram_carousel", carrossel(4), 1, agora, core);
    expect(r.ok && r.core?.verify_flags).toEqual(["Slide 3: confira 37%", "fonte do dado"]);
    const sem = tirarSlide("instagram_carousel", carrossel(4), 1, agora, {
      verify_flags: ["outra"],
    });
    expect(sem.ok && sem.core).toBeNull();
  });

  it("stories: o histórico de edição de cada tela também anda junto", () => {
    const stories = {
      frames: [0, 1, 2].map((i) => ({ index: i, role: "desenvolvimento", text: `q${i}` })),
      edicoes: { "2": [{ index: 2, role: "cta", text: "antes" }] },
    };
    const r = tirarSlide("instagram_stories", stories, 0, agora);
    expect(r.ok && r.adapted.edicoes).toEqual({ "1": [{ index: 1, role: "cta", text: "antes" }] });
  });

  it("mantém a base da numeração quando o carrossel começa em 1", () => {
    const adapted = { slides: [1, 2, 3].map((i) => ({ index: i, text: `s${i}` })) };
    const r = tirarSlide("instagram_carousel", adapted, 1, agora);
    expect(r.ok && (r.adapted.slides as { index: number }[]).map((s) => s.index)).toEqual([1, 2]);
  });

  it("nunca deixa menos de 2 telas", () => {
    expect(podeTirarSlide("instagram_carousel", carrossel(3))).toBe(true);
    expect(podeTirarSlide("instagram_carousel", carrossel(2))).toBe(false);
    const r = tirarSlide("instagram_carousel", carrossel(2), 0, agora);
    expect(r.ok).toBe(false);
  });

  it("recusa slide inexistente e peça sem slides", () => {
    expect(tirarSlide("instagram_carousel", carrossel(3), 9, agora).ok).toBe(false);
    expect(tirarSlide("instagram_post", { card: { index: 0, text: "x" } }, 0, agora).ok).toBe(
      false,
    );
    expect(quantosSlides("instagram_post", { card: {} })).toBe(0);
    expect(podeTirarSlide("instagram_post", { card: {} })).toBe(false);
  });

  it("espera enquanto fotos, slides ou uma mudança estão em andamento", () => {
    const fotos = carrossel(4, { slide_images_job: { status: "running" } });
    expect(slidesOcupados(fotos, agora)).not.toBeNull();
    expect(tirarSlide("instagram_carousel", fotos, 1, agora).ok).toBe(false);
    const camadas = carrossel(4, { camadas_job: { status: "running" } });
    expect(tirarSlide("instagram_carousel", camadas, 1, agora).ok).toBe(false);
    const mudando = carrossel(4, {
      inteiro_avulsos: { "2": { por: "u", desde: new Date(agora - 1000).toISOString() } },
    });
    expect(tirarSlide("instagram_carousel", mudando, 1, agora).ok).toBe(false);
    const pedido = carrossel(4, {
      pedido_claude: {
        index: 2,
        instrucao: "x",
        pedido_em: new Date(agora - 60_000).toISOString(),
      },
    });
    expect(tirarSlide("instagram_carousel", pedido, 1, agora).ok).toBe(false);
    expect(slidesOcupados(carrossel(4), agora)).toBeNull();
  });

  it("stories: tira o quadro e renumera", () => {
    const stories = {
      frames: [0, 1, 2].map((i) => ({ index: i, role: "desenvolvimento", text: `q${i}` })),
    };
    const r = tirarSlide("instagram_stories", stories, 2, agora);
    expect(r.ok && (r.adapted.frames as { text: string }[]).map((f) => f.text)).toEqual([
      "q0",
      "q1",
    ]);
  });
});

describe("quem pode tirar um slide agora", () => {
  const base = {
    channel_type: "instagram_carousel",
    adapted_content: carrossel(3),
    scheduled_at: null,
  };
  it("em revisão, todos; aprovada, só admin", () => {
    expect(motivoParaNaoTirar({ ...base, status: "draft" }, false, agora)).toBeNull();
    expect(motivoParaNaoTirar({ ...base, status: "approved" }, true, agora)).toBeNull();
    expect(motivoParaNaoTirar({ ...base, status: "approved" }, false, agora)).toMatch(
      /administrador/,
    );
  });
  it("agendada, publicada, rejeitada e com 2 slides: diz o motivo", () => {
    // com o envio agendado de verdade (a página da peça sabe)
    expect(
      motivoParaNaoTirar(
        {
          ...base,
          status: "approved",
          scheduled_at: "2026-11-30T10:00:00Z",
          envio_agendado: true,
        },
        true,
        agora,
      ),
    ).toMatch(/agendado para sair/);
    // só a data do Calendário (23/11/2026): não está agendado e não trava
    expect(
      motivoParaNaoTirar(
        {
          ...base,
          status: "approved",
          scheduled_at: "2026-11-30T10:00:00Z",
          envio_agendado: false,
        },
        true,
        agora,
      ),
    ).toBeNull();
    // o card da Biblioteca não sabe do envio: manda abrir a peça, sem dizer "agendado"
    const doCard = motivoParaNaoTirar(
      { ...base, status: "approved", scheduled_at: "2026-11-30T10:00:00Z" },
      true,
      agora,
    );
    expect(doCard).toMatch(/data no Calendário/);
    expect(doCard).not.toMatch(/agendad/);
    expect(motivoParaNaoTirar({ ...base, status: "published" }, true, agora)).toMatch(/publicado/);
    expect(motivoParaNaoTirar({ ...base, status: "rejected" }, true, agora)).toMatch(/rejeitada/);
    expect(
      motivoParaNaoTirar({ ...base, adapted_content: carrossel(2), status: "draft" }, true, agora),
    ).toMatch(/no mínimo 2 slides/);
  });
});

describe("excluir slide só grava a peça viva", () => {
  const slide = (n: number, title: string) => ({ index: n, title, body: "", type: "content" });
  const viva = {
    updated_at: "2026-11-23T20:00:00.000000+00:00",
    adapted_content: {
      slides: [slide(1, "Em uso 1"), slide(2, "Em uso 2"), slide(3, "Em uso 3")],
      versao_em_uso: "v2",
      versoes: [
        {
          id: "original",
          tipo: "original",
          o_que: "Original",
          em: "2026-11-22T10:00:00Z",
          conteudo: { slides: [slide(1, "Antiga 1"), slide(2, "Antiga 2"), slide(3, "Antiga 3")] },
        },
        { id: "v2", tipo: "pessoa", o_que: "Mudanças", em: "2026-11-23T10:00:00Z", conteudo: null },
      ],
    } as Record<string, unknown>,
  };

  it("vendo outra versão (conteúdo dela com o carimbo da viva), recusa em vez de gravar por cima", () => {
    const vista = {
      updated_at: viva.updated_at,
      adapted_content: conteudoParaVer(viva.adapted_content, "original"),
    };
    expect(motivoParaNaoGravar(vista, viva)).toBe(VENDO_OUTRA_VERSAO);
  });

  it("a versão em uso grava; a ordem das chaves do cache não importa", () => {
    const doCache = {
      updated_at: viva.updated_at,
      adapted_content: JSON.parse(
        JSON.stringify({
          versoes: viva.adapted_content.versoes,
          versao_em_uso: "v2",
          slides: viva.adapted_content.slides,
        }),
      ),
    };
    expect(motivoParaNaoGravar(doCache, viva)).toBeNull();
    expect(
      motivoParaNaoGravar(
        { ...viva, adapted_content: conteudoParaVer(viva.adapted_content, "v2") },
        viva,
      ),
    ).toBeNull();
  });

  it("peça com desenho em camadas: a viva é comparada no formato da tela", () => {
    const crua = {
      updated_at: viva.updated_at,
      adapted_content: {
        ...viva.adapted_content,
        camadas: { "1": { v: 1, elementos: [] } },
      } as Record<string, unknown>,
    };
    const naTela = comCamadasNosSlides(crua);
    expect(motivoParaNaoGravar(naTela, comCamadasNosSlides(crua))).toBeNull();
    // sem o desenho posto, a mesma peça pareceria outra versão: o hook decora antes
    expect(motivoParaNaoGravar(naTela, crua)).toBe(VENDO_OUTRA_VERSAO);
  });

  it("a peça mudou depois da leitura: a frase de sempre", () => {
    expect(
      motivoParaNaoGravar({ ...viva, updated_at: "2026-11-23T19:59:00.000000+00:00" }, viva),
    ).toBe(PECA_MUDOU);
  });

  it("mesmoConteudo compara valores JSON", () => {
    expect(mesmoConteudo({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(mesmoConteudo({ a: 1, x: undefined }, { a: 1 })).toBe(true);
    expect(mesmoConteudo({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(mesmoConteudo({ a: null }, { a: {} })).toBe(false);
    expect(mesmoConteudo([], {})).toBe(false);
  });
});
