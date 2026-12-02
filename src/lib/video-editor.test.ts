import { describe, expect, it } from "vitest";

import {
  alternarAtalho,
  atalhoCabe,
  ATALHOS_DE_EDICAO,
  cenaIndisponivel,
  escolhaDoMotor,
  oQueDesfazer,
  pedidoDaCenaPronto,
  planoPedeConfirmacao,
  temAtalho,
  tipoDaCena,
  trechoDoAtalho,
  ultimaCenaDesfazivel,
} from "@/lib/video-editor";

import {
  ABERTURA_DO_REFAZER,
  manterRefazer,
  pedeRefazer,
} from "../../supabase/functions/_shared/pedido-de-refazer";
import { RENDER_RECIPE } from "../../supabase/functions/_shared/video-receita";

const ambos = {
  edit: { available: true, usd: 0.2 },
  redo: { available: true, usd: 0.4 },
};

describe("tipoDaCena", () => {
  it("corrige quando a pessoa descreve um ajuste", () => {
    expect(tipoDaCena("a pessoa está torta, deixe reto", ambos)).toBe("edit");
  });
  it("refaz quando a pessoa pede para refazer", () => {
    expect(tipoDaCena("refaz a cena com o cachorro dormindo", ambos)).toBe("redo");
    expect(tipoDaCena("Faz de novo, mais devagar", ambos)).toBe("redo");
    expect(tipoDaCena("quero outra cena aqui", ambos)).toBe("redo");
  });
  it("sem correção disponível, refaz; sem nenhum, null", () => {
    expect(tipoDaCena("mais luz", { ...ambos, edit: { available: false, usd: null } })).toBe(
      "redo",
    );
    expect(
      tipoDaCena("mais luz", {
        edit: { available: false, usd: null },
        redo: { available: false, usd: null },
      }),
    ).toBeNull();
    expect(tipoDaCena("refaz", { ...ambos, redo: { available: false, usd: null } })).toBe("edit");
  });
});

describe("pedidoDaCenaPronto", () => {
  it("corrigir pede texto; refazer não", () => {
    expect(pedidoDaCenaPronto("", "edit")).toBe(false);
    expect(pedidoDaCenaPronto("mais luz", "edit")).toBe(true);
    expect(pedidoDaCenaPronto("", "redo")).toBe(true);
    expect(pedidoDaCenaPronto("mais luz", null)).toBe(false);
  });
});

describe("planoPedeConfirmacao", () => {
  it("só a conferência entra direto; motion confirma", () => {
    expect(planoPedeConfirmacao(0.04)).toBe(false);
    expect(planoPedeConfirmacao(0)).toBe(false);
    expect(planoPedeConfirmacao(0.64)).toBe(true);
    expect(planoPedeConfirmacao(undefined)).toBe(false);
  });
});

describe("Desfazer único", () => {
  const cenas = {
    "1": { status: "done" as const, can_undo: true, finished_at: 100 },
    "3": { status: "done" as const, can_undo: true, finished_at: 300 },
    "2": { status: "failed" as const, can_undo: true, finished_at: 400 },
  };
  it("a cena mudada por último", () => {
    expect(ultimaCenaDesfazivel(cenas)).toBe(3);
    expect(ultimaCenaDesfazivel(undefined)).toBeNull();
  });
  it("versão editada atual vem antes das cenas", () => {
    expect(
      oQueDesfazer({ editadaAtual: { edit_id: "e1" }, edicoesDeCena: cenas, ocupado: false }),
    ).toEqual({ tipo: "video", editId: "e1" });
    expect(oQueDesfazer({ editadaAtual: null, edicoesDeCena: cenas, ocupado: false })).toEqual({
      tipo: "cena",
      shot: 3,
    });
    expect(
      oQueDesfazer({ editadaAtual: { edit_id: "e1" }, edicoesDeCena: cenas, ocupado: true }),
    ).toBeNull();
  });
});

describe("atalhos do pedido de edição", () => {
  it("começa com os do Samuel: cortes de respiro, zoom e motion design", () => {
    for (const a of ["Cortes de respiro", "Zoom", "Motion design"]) {
      expect(ATALHOS_DE_EDICAO).toContain(a);
    }
  });

  it("liga escrevendo no campo, sem apagar o que a pessoa escreveu", () => {
    expect(alternarAtalho("", "Cortes de respiro")).toBe("Cortes de respiro");
    expect(alternarAtalho("Cortes de respiro", "Zoom")).toBe("Cortes de respiro, zoom");
    expect(alternarAtalho("música mais baixa.", "Zoom")).toBe("música mais baixa, zoom");
  });

  it("desliga tirando só o trecho do atalho", () => {
    expect(alternarAtalho("Cortes de respiro, zoom, música mais baixa", "Zoom")).toBe(
      "Cortes de respiro, música mais baixa",
    );
    expect(alternarAtalho("Zoom", "Zoom")).toBe("");
  });

  it("desligar preserva as quebras de linha e o ponto e vírgula da pessoa", () => {
    expect(alternarAtalho("tira as pausas\nZoom\nmúsica mais baixa; logo", "Zoom")).toBe(
      "tira as pausas\nmúsica mais baixa; logo",
    );
    expect(alternarAtalho("Zoom, tira as pausas", "Zoom")).toBe("tira as pausas");
  });

  it("chip repetido sai inteiro e não deixa vírgula sobrando", () => {
    expect(alternarAtalho("zoom, legenda, zoom", "Zoom")).toBe("legenda");
    expect(alternarAtalho("tira as pausas,\nZoom", "Zoom")).toBe("tira as pausas");
  });

  it("ponto final não engana o chip", () => {
    expect(temAtalho("tira as pausas, zoom.", "Zoom")).toBe(true);
    expect(alternarAtalho("tira as pausas, zoom.", "Zoom")).toBe("tira as pausas");
  });

  it("reconhece o atalho sem diferença de caixa, só como trecho inteiro", () => {
    expect(temAtalho("cortes de respiro, ZOOM", "Zoom")).toBe(true);
    expect(temAtalho("zoom no rosto", "Zoom")).toBe(false);
  });
});

describe("atalhos de chamada no fim", () => {
  const CHAMADA = "Chamada no fim";
  const WHATS = "Agende no WhatsApp";

  it("entram depois de Logo no fim; nos oito antigos o trecho é o rótulo", () => {
    expect(ATALHOS_DE_EDICAO.slice(-3)).toEqual(["Logo no fim", CHAMADA, WHATS]);
    for (const a of ATALHOS_DE_EDICAO.slice(0, 8)) expect(trechoDoAtalho(a)).toBe(a);
    expect(trechoDoAtalho(CHAMADA)).toBe('chamada no fim: "Clique no botão"');
    expect(trechoDoAtalho(WHATS)).toBe('botão no fim: "Agende no WhatsApp"');
  });

  it("liga com a regra de separador dos antigos, sem mexer na caixa do texto entre aspas", () => {
    expect(alternarAtalho("", CHAMADA)).toBe('Chamada no fim: "Clique no botão"');
    expect(alternarAtalho("", WHATS)).toBe('Botão no fim: "Agende no WhatsApp"');
    expect(alternarAtalho("tira as pausas.", CHAMADA)).toBe(
      'tira as pausas, chamada no fim: "Clique no botão"',
    );
    expect(alternarAtalho("Zoom", WHATS)).toBe('Zoom, botão no fim: "Agende no WhatsApp"');
    expect(temAtalho(alternarAtalho("", CHAMADA), CHAMADA)).toBe(true);
    expect(temAtalho(alternarAtalho("", CHAMADA), WHATS)).toBe(false);
  });

  it("texto trocado entre aspas continua marcado; começo apagado desmarca", () => {
    const editado = 'zoom, chamada no fim: "Chama a gente; é rápido, viu"';
    expect(temAtalho(editado, CHAMADA)).toBe(true);
    expect(temAtalho(editado, "Zoom")).toBe(true);
    expect(temAtalho('CHAMADA NO FIM: "oi"', CHAMADA)).toBe(true);
    expect(temAtalho('BOTÃO NO FIM: "Fale comigo"', WHATS)).toBe(true);
    expect(temAtalho('zoom, "Chama a gente"', CHAMADA)).toBe(false);
    expect(temAtalho('zoom, no fim: "Chama a gente"', CHAMADA)).toBe(false);
    expect(temAtalho('quero uma chamada no fim: "Oi"', CHAMADA)).toBe(false);
  });

  it("desliga tirando o trecho inteiro, com o que a pessoa escreveu entre aspas", () => {
    expect(
      alternarAtalho('tira as pausas, chamada no fim: "Chama a gente, é rápido", zoom', CHAMADA),
    ).toBe("tira as pausas, zoom");
    expect(alternarAtalho('chamada no fim: "Oi; tudo bem", zoom', CHAMADA)).toBe("zoom");
    expect(alternarAtalho('zoom\nbotão no fim: "Agende já, vagas limitadas"', WHATS)).toBe("zoom");
    expect(alternarAtalho('Chamada no fim: "Clique no botão"', CHAMADA)).toBe("");
    // aspa sem fechar: o trecho vai até a próxima vírgula, como os outros
    expect(alternarAtalho('chamada no fim: "Clique, zoom', CHAMADA)).toBe("zoom");
  });

  it("convivem entre si, com os antigos e com texto livre", () => {
    let pedido = "tira as pausas";
    for (const a of ["Zoom", CHAMADA, WHATS, "Logo no fim"]) pedido = alternarAtalho(pedido, a);
    expect(pedido).toBe(
      'tira as pausas, zoom, chamada no fim: "Clique no botão", botão no fim: "Agende no WhatsApp", logo no fim',
    );
    for (const a of ["Zoom", CHAMADA, WHATS, "Logo no fim"])
      expect(temAtalho(pedido, a)).toBe(true);
    expect(alternarAtalho(pedido, CHAMADA)).toBe(
      'tira as pausas, zoom, botão no fim: "Agende no WhatsApp", logo no fim',
    );
    expect(alternarAtalho(pedido, WHATS)).toBe(
      'tira as pausas, zoom, chamada no fim: "Clique no botão", logo no fim',
    );
    expect(alternarAtalho(pedido, "Zoom")).toBe(
      'tira as pausas, chamada no fim: "Clique no botão", botão no fim: "Agende no WhatsApp", logo no fim',
    );
  });

  it("palavra de outro atalho entre aspas não marca nem é cortada", () => {
    for (const [abre, fecha] of [
      ['"', '"'],
      ["“", "”"],
    ]) {
      const pedido = `chamada no fim: ${abre}Veja a legenda, zoom${fecha}`;
      expect(temAtalho(pedido, "Zoom")).toBe(false);
      expect(temAtalho(pedido, "Legenda")).toBe(false);
      expect(alternarAtalho(pedido, "Zoom")).toBe(`${pedido}, zoom`);
      expect(alternarAtalho(`${pedido}, zoom`, "Zoom")).toBe(pedido);
    }
  });

  it("a receita do Claude conhece o começo que cada chip escreve", () => {
    for (const a of [CHAMADA, WHATS]) {
      const comeco = trechoDoAtalho(a).split(":")[0];
      expect(RENDER_RECIPE).toContain(`${comeco}: "…"`);
    }
  });

  it("aspas curvas e retas valem igual", () => {
    const curvas = "zoom, botão no fim: “Agende já, vagas limitadas”, legenda";
    expect(temAtalho(curvas, WHATS)).toBe(true);
    expect(alternarAtalho(curvas, WHATS)).toBe("zoom, legenda");
    const retas = 'zoom, botão no fim: "Agende já, vagas limitadas", legenda';
    expect(alternarAtalho(retas, WHATS)).toBe("zoom, legenda");
  });

  it("aspas simples retas e curvas e « » protegem o texto do mesmo jeito", () => {
    for (const [abre, fecha] of [
      ["'", "'"],
      ["‘", "’"],
      ["«", "»"],
    ]) {
      const pedido = `zoom, chamada no fim: ${abre}Veja a legenda, já${fecha}, logo no fim`;
      expect(temAtalho(pedido, CHAMADA)).toBe(true);
      expect(temAtalho(pedido, "Legenda")).toBe(false);
      expect(alternarAtalho(pedido, CHAMADA)).toBe("zoom, logo no fim");
      expect(alternarAtalho(pedido, "Zoom")).toBe(
        `chamada no fim: ${abre}Veja a legenda, já${fecha}, logo no fim`,
      );
    }
  });

  it("apóstrofo entre aspas duplas é texto, não fecha a citação", () => {
    const pedido = 'chamada no fim: "Copo d\'água, já", zoom';
    expect(alternarAtalho(pedido, CHAMADA)).toBe("zoom");
    expect(alternarAtalho(pedido, "Zoom")).toBe('chamada no fim: "Copo d\'água, já"');
  });

  it("o começo sozinho, sem dois-pontos nem texto, já marca o chip e não duplica", () => {
    expect(temAtalho("zoom, botão no fim", WHATS)).toBe(true);
    expect(temAtalho("Chamada no fim.", CHAMADA)).toBe(true);
    expect(temAtalho("zoom, chamada no fim legal", CHAMADA)).toBe(false);
    expect(alternarAtalho("zoom, botão no fim", WHATS)).toBe("zoom");
    expect(alternarAtalho("chamada no fim, zoom", CHAMADA)).toBe("zoom");
    expect(alternarAtalho("chamada no fim:, zoom", CHAMADA)).toBe("zoom");
  });
});

describe("limite do campo ao ligar um atalho", () => {
  it("só acrescenta quando cabe; desligar sempre cabe", () => {
    const quase = "a".repeat(1990);
    expect(atalhoCabe(quase, "Zoom", 2000)).toBe(true);
    expect(atalhoCabe(quase, "Chamada no fim", 2000)).toBe(false);
    expect(atalhoCabe(quase, "Cortes de respiro", 2000)).toBe(false);
    const cheio = `${"a".repeat(1980)}, zoom`;
    expect(cheio.length).toBeGreaterThan(1980);
    expect(atalhoCabe(cheio, "Zoom", cheio.length - 1)).toBe(true);
  });

  it("vale para os dez atalhos", () => {
    for (const a of ATALHOS_DE_EDICAO) {
      const texto = "a".repeat(2000 - trechoDoAtalho(a).length - 2);
      expect(atalhoCabe(texto, a, 2000), a).toBe(true);
      expect(atalhoCabe(`${texto}b`, a, 2000), a).toBe(false);
    }
  });
});

describe("modelo do Refazer", () => {
  it("lê o motor congelado no job antes do config, como o servidor", () => {
    expect(
      escolhaDoMotor({
        config: { engine: "replicate", model_id: "alibaba/wan-3" },
        artifacts: { engine: { engine: "replicate", model_id: "kwaivgi/kling-v4.0" } },
      }),
    ).toEqual({ engine: "replicate", modelId: "kwaivgi/kling-v4.0" });
  });

  it("sem o congelado, vale o config; depois o brief; sem nenhum, Higgsfield padrão", () => {
    expect(
      escolhaDoMotor({ config: { engine: "replicate", model_id: "alibaba/wan-3" }, artifacts: {} }),
    ).toEqual({ engine: "replicate", modelId: "alibaba/wan-3" });
    expect(
      escolhaDoMotor({
        config: {},
        brief: { engine: "higgsfield", model_id: "cinema_studio_4_0" },
      }),
    ).toEqual({ engine: "higgsfield", modelId: "cinema_studio_4_0" });
    expect(escolhaDoMotor({ config: { model_id: "alibaba/wan-3" }, artifacts: null })).toEqual({
      engine: "higgsfield",
      modelId: null,
    });
  });

  it("id fora do formato vira o padrão do motor", () => {
    expect(
      escolhaDoMotor({ artifacts: { engine: { engine: "replicate", model_id: "a b; rm" } } }),
    ).toEqual({ engine: "replicate", modelId: null });
  });
});

describe("cena indisponível", () => {
  const off = (reason: string) => ({ available: false, usd: null, reason });
  it("disponível: sem aviso", () => {
    expect(cenaIndisponivel({ edit: { available: true, usd: 1 }, redo: off("x") })).toBeNull();
    expect(cenaIndisponivel(null)).toBeNull();
  });
  it("sem Replicate: motivo do Refazer e Conectar o Replicate", () => {
    expect(
      cenaIndisponivel({
        edit: off("Editar com texto precisa do Replicate conectado."),
        redo: off("Refazer esta cena precisa do Replicate conectado."),
      }),
    ).toEqual({
      motivo: "Refazer esta cena precisa do Replicate conectado.",
      conectar: "replicate",
    });
  });
  it("sem conexão que resolva: só o motivo (o caminho é o Vídeo final)", () => {
    expect(
      cenaIndisponivel({
        edit: off("A cena tem 12 s; os modelos de edição aceitam até 10 s."),
        redo: off("O modelo de cena deste vídeo não está mais ativo no catálogo."),
      }),
    ).toEqual({
      motivo: "O modelo de cena deste vídeo não está mais ativo no catálogo.",
      conectar: null,
    });
  });
  it("o botão é o do motivo mostrado, não o do outro", () => {
    expect(
      cenaIndisponivel({
        edit: off("Editar com texto precisa do Replicate conectado."),
        redo: off("Refazer uma cena ainda não funciona em vídeo feito no Higgsfield."),
      }),
    ).toEqual({
      motivo: "Refazer uma cena ainda não funciona em vídeo feito no Higgsfield.",
      conectar: null,
    });
  });
  it("sem motivo do servidor: frase padrão", () => {
    expect(
      cenaIndisponivel({
        edit: { available: false, usd: null },
        redo: { available: false, usd: null },
      })?.motivo,
    ).toBe("Esta cena não aceita mudança agora.");
  });
});

// O "Melhorar prompt" do refazer (servidor) usa a cópia do padrão em
// _shared/pedido-de-refazer.ts: os dois lados têm de decidir igual, senão o pedido
// melhorado de refazer vira correção na tela.
describe("refazer: o servidor e a tela leem o pedido do mesmo jeito", () => {
  const exemplos = [
    "refaz a cena com o cachorro dormindo",
    "Refaça mais devagar",
    "faz de novo, com luz de fim de tarde",
    "gera outra com o gato",
    "quero outra cena na praia",
    "uma cena nova no escritório",
    "recria do zero",
    "a pessoa está torta, deixe reto",
    "tira o logo do canto",
    "mais zoom no rosto",
  ];
  it("pedeRefazer (servidor) = tipoDaCena 'redo' (tela)", () => {
    for (const texto of exemplos) {
      expect(pedeRefazer(texto), texto).toBe(tipoDaCena(texto, ambos) === "redo");
    }
  });
  it("o texto que o servidor devolve no refazer continua sendo refazer na tela", () => {
    const saida = manterRefazer(
      "refaz a cena com o cachorro dormindo",
      "Deixe o cachorro dormindo no sofá.",
    );
    expect(saida.startsWith(ABERTURA_DO_REFAZER)).toBe(true);
    expect(tipoDaCena(saida, ambos)).toBe("redo");
    expect(tipoDaCena(`${ABERTURA_DO_REFAZER}.`, ambos)).toBe("redo");
  });
});
