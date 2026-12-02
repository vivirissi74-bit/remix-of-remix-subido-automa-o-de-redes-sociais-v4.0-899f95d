import { describe, expect, it } from "vitest";

import {
  avisoDaVersaoEmUso,
  baixarDaVersao,
  edicaoEmUsoFora,
  quandoDaVersao,
  RELATO_MAX,
  relatoDaEdicao,
  segundosDoVideo,
  tituloDaVersao,
  versoesDoVideo,
  type EdicaoPronta,
} from "@/lib/linha-da-tela";
import type { CenaDaLinha, LinhaDoTempo } from "@/lib/linha-do-tempo";

// Versões do vídeo de linha do tempo (20/11/2026): cada montagem das cenas e cada edição do
// Claude da pessoa é uma versão; uma fica em uso (a que baixa e publica).

function cena(id: string, parcial: Partial<CenaDaLinha> = {}): CenaDaLinha {
  return {
    id,
    modelo: { id: "kling", provedor: "replicate" },
    pedido: "O cão olha para a câmera.",
    seg: 5,
    resolucao: "720p",
    inicio: "texto",
    inicio_path: null,
    fala: "",
    legenda: true,
    pessoas: true,
    estado: "pronta",
    pronta: `director/j/linha/${id}.mp4`,
    erro: null,
    pendente: null,
    custo_usd: 0.785,
    pedida_em: "2026-11-16T12:00:00.000Z",
    ...parcial,
  };
}

const FINAL_2 = "director/j/linha/final-2.mp4";
const FINAL_3 = "director/j/linha/final-3.mp4";
const EDITADO = "edits/e1/entregue.mp4";

/** Duas cenas prontas, juntas no arquivo `final` (`de` = as cenas que ele tem). */
function linhaCom(final: { path: string; de: string[] }, ...cenas: CenaDaLinha[]): LinhaDoTempo {
  return {
    v: 1,
    ordem: cenas.map((c) => c.id),
    cenas: Object.fromEntries(cenas.map((c) => [c.id, c])),
    final: { ...final, em: "2026-11-17T12:00:00.000Z" },
  };
}

const duas = [cena("c1"), cena("c2", { seg: 10 })];

const F2 = FINAL_2;
const F3 = FINAL_3;
const prontaDe = (id: string) => `director/j/linha/${id}.mp4`;
const edicao = (
  id: string,
  base: string,
  em: string,
  extra: Partial<EdicaoPronta> = {},
): EdicaoPronta => ({
  id,
  output_path: `edits/${id}/entregue.mp4`,
  source_path: base,
  created_at: em,
  ...extra,
});

describe("versoesDoVideo", () => {
  it("o caso do V-0751: edição sobre a montagem antiga, depois a ordem mudou", () => {
    // final-2 é de antes da lista de versões (sem montagem guardada); o Claude editou ele
    const linha: LinhaDoTempo = {
      ...linhaCom({ path: F3, de: ["c2", "c1"] }, duas[1], duas[0]),
      montagens: [
        {
          path: F3,
          de: ["c2", "c1"],
          prontas: [prontaDe("c2"), prontaDe("c1")],
          em: "2026-11-19T21:37:00.000Z",
        },
      ],
    };
    const artifacts = {
      final: F3,
      edited: { edit_id: "e1", path: "edits/e1/entregue.mp4", source_final: F2 },
    };
    const v = versoesDoVideo(linha, artifacts, [edicao("e1", F2, "2026-11-19T18:05:00.000Z")]);
    expect(v.map((x) => [x.numero, x.tipo, x.path, x.emUso])).toEqual([
      [1, "montagem", F2, false],
      [2, "claude", "edits/e1/entregue.mp4", false],
      [3, "montagem", F3, true],
    ]);
    expect(v[0].cenas).toBeNull(); // a montagem antiga não tem as cenas guardadas
    expect(v[1].base).toBe(F2);
    expect(v[2].oQue).toBe("Montagem das cenas");
  });

  it("a edição do Claude em dia é a em uso; duas edições da mesma montagem são duas versões", () => {
    const linha: LinhaDoTempo = {
      ...linhaCom({ path: F2, de: ["c1", "c2"] }, ...duas),
      montagens: [
        {
          path: F2,
          de: ["c1", "c2"],
          prontas: [prontaDe("c1"), prontaDe("c2")],
          em: "2026-11-19T14:00:00.000Z",
        },
      ],
    };
    const artifacts = {
      final: F2,
      edited: { edit_id: "e2", path: "edits/e2/entregue.mp4", source_final: F2 },
    };
    const v = versoesDoVideo(linha, artifacts, [
      edicao("e1", F2, "2026-11-19T15:00:00.000Z", { relato: "Cortei os respiros. Pus legenda." }),
      edicao("e2", F2, "2026-11-19T16:00:00.000Z", { pedido_da_tela: "Zoom no fim" }),
    ]);
    expect(v.map((x) => [x.numero, x.chave, x.emUso])).toEqual([
      [1, `m:${F2}`, false],
      [2, "e:e1", false],
      [3, "e:e2", true],
    ]);
    expect(v[0].oQue).toBe("Primeira montagem das cenas");
    expect(v[1].oQue).toBe("Cortei os respiros.");
    expect(v[2].oQue).toBe("Zoom no fim");
    expect(v[1].cenas).toEqual(["c1", "c2"]);
  });

  it("o que cada montagem mudou: ordem, cena apagada, acrescentada ou refeita", () => {
    const m = (path: string, de: string[], prontas: string[], h: number) => ({
      path,
      de,
      prontas,
      em: `2026-11-19T1${h}:00:00.000Z`,
    });
    const linha: LinhaDoTempo = {
      ...linhaCom({ path: "f5", de: ["c1"] }, duas[0]),
      montagens: [
        m("f1", ["c1", "c2"], ["a", "b"], 0),
        m("f2", ["c2", "c1"], ["b", "a"], 1),
        m("f3", ["c2"], ["b"], 2),
        m("f4", ["c2", "c3"], ["b", "c"], 3),
        m("f5", ["c2", "c3"], ["b2", "c"], 4),
      ],
    };
    const v = versoesDoVideo(linha, { final: "f5" }, []);
    expect(v.map((x) => x.oQue)).toEqual([
      "Primeira montagem das cenas",
      "Cenas em outra ordem",
      "Cena apagada",
      "Cena acrescentada",
      "Cena refeita ou corrigida",
    ]);
    expect(v.at(-1)?.emUso).toBe(true);
  });

  it("sem edição e sem montagens guardadas: uma versão só (a tela não mostra a lista)", () => {
    const v = versoesDoVideo(linhaCom({ path: F2, de: ["c1", "c2"] }, ...duas), { final: F2 }, []);
    expect(v).toHaveLength(1);
    expect(v[0].emUso).toBe(true);
  });

  it("edição em uso que ainda não chegou na lista: a tela relê as edições", () => {
    const artifacts = {
      final: F2,
      edited: { edit_id: "e9", path: "edits/e9/entregue.mp4", source_final: F2 },
    };
    const linha = linhaCom({ path: F2, de: ["c1", "c2"] }, ...duas);
    expect(edicaoEmUsoFora(artifacts, versoesDoVideo(linha, artifacts, []))).toBe(true);
    expect(
      edicaoEmUsoFora(
        artifacts,
        versoesDoVideo(linha, artifacts, [edicao("e9", F2, "2026-11-19T15:00:00.000Z")]),
      ),
    ).toBe(false);
    // edição de outra montagem não está em uso
    expect(edicaoEmUsoFora({ ...artifacts, final: F3 }, [])).toBe(false);
  });
});

describe("textos das versões", () => {
  it("título, quando e baixar com o número da versão", () => {
    expect(tituloDaVersao({ numero: 3, tipo: "claude" })).toBe("Versão 3 · Edição do seu Claude");
    expect(tituloDaVersao({ numero: 1, tipo: "montagem" })).toBe("Versão 1 · Montagem das cenas");
    expect(quandoDaVersao(null)).toBeNull();
    expect(quandoDaVersao("2026-11-19T21:37:00")).toBe("19/11 às 21:37");
    const v = versoesDoVideo(
      linhaCom({ path: F2, de: ["c1", "c2"] }, ...duas),
      { final: F2 },
      [],
    )[0];
    expect(baixarDaVersao(v, true, { estado: "em_dia", path: F2 }, "V-1")).toEqual({
      path: F2,
      nome: "V-1-versao-1.mp4",
      rotulo: "Baixar a versão 1",
    });
    expect(baixarDaVersao(v, false, { estado: "juntando", path: null }, "V-1").path).toBeNull();
  });

  it("o aviso antes de mexer nas cenas diz que a edição fica na lista e o custo", () => {
    const aviso = avisoDaVersaoEmUso({ numero: 2 });
    expect(aviso).toContain("versão 2");
    expect(aviso).toContain("fica na lista de versões");
    expect(aviso).toContain("menos de 1 centavo");
    expect(segundosDoVideo(linhaCom({ path: F2, de: ["c1", "c2"] }, ...duas))).toBe(15);
  });
});

describe("relatoDaEdicao", () => {
  // o caso V-AB9A (17/11/2026): o Claude cortou a cena final e só o relato dizia
  const RELATO_DO_GATO =
    "Cortes de respiro e legenda aplicados; o vídeo ficou com 23,4 s. O trecho final com o gato (a partir de 25,5 s do original) ficou de fora.";

  it("o que o Claude fez: a primeira frase, e o relato inteiro para o “Ver tudo”", () => {
    expect(
      relatoDaEdicao({ relato: RELATO_DO_GATO, ficou_de_fora: ["A legenda não saiu na cena 2"] }),
    ).toEqual({
      resumo: "Cortes de respiro e legenda aplicados; o vídeo ficou com 23,4 s.",
      inteiro: RELATO_DO_GATO,
      deFora: ["A legenda não saiu na cena 2."],
    });
  });

  it("relato de uma frase só: sem “Ver tudo”", () => {
    expect(relatoDaEdicao({ relato: "  Zoom e legenda aplicados.  " })).toEqual({
      resumo: "Zoom e legenda aplicados.",
      inteiro: null,
      deFora: [],
    });
    // marcador de lista na frente não entra no resumo
    expect(relatoDaEdicao({ relato: "- Zoom aplicado." })?.inteiro).toBeNull();
  });

  it("número com ponto e quebra de linha: a frase acaba na pontuação seguida de espaço ou na linha", () => {
    expect(relatoDaEdicao({ relato: "Vídeo com 23.4 s e zoom\nLegenda em branco." })?.resumo).toBe(
      "Vídeo com 23.4 s e zoom",
    );
  });

  it("o pedido feito pela tela não é relato do Claude: fica só o que ficou de fora", () => {
    expect(
      relatoDaEdicao({
        relato: "corta as pausas",
        pedido_da_tela: "corta as pausas",
        ficou_de_fora: ["Música"],
      }),
    ).toEqual({ resumo: null, inteiro: null, deFora: ["Música."] });
    expect(relatoDaEdicao({ relato: "corta as pausas", pedido_da_tela: "corta" })).toBeNull();
  });

  it("nada a dizer: sem relato e sem nada de fora", () => {
    expect(relatoDaEdicao(null)).toBeNull();
    expect(relatoDaEdicao(undefined)).toBeNull();
    expect(relatoDaEdicao({})).toBeNull();
    expect(relatoDaEdicao({ relato: "   ", ficou_de_fora: [] })).toBeNull();
    expect(relatoDaEdicao({ relato: 3, ficou_de_fora: "texto solto" })).toBeNull();
  });

  it("texto do Claude limitado: relato, resumo e itens de fora", () => {
    const longo = `${"palavra ".repeat(400)}fim.`;
    const r = relatoDaEdicao({
      relato: longo,
      ficou_de_fora: [
        ...Array.from({ length: 12 }, (_, i) => `Item ${i}`),
        "Item 0",
        "",
        null,
        "x".repeat(500),
      ],
    });
    expect(r?.inteiro?.length).toBeLessThanOrEqual(RELATO_MAX);
    expect(r?.inteiro?.endsWith("…")).toBe(true);
    expect(r?.resumo?.length).toBeLessThanOrEqual(180);
    expect(r?.deFora).toHaveLength(8);
    expect(r?.deFora[0]).toBe("Item 0.");
  });

  it("caractere de controle sai do texto", () => {
    expect(relatoDaEdicao({ relato: "Zoom\u0007 aplicado." })?.resumo).toBe("Zoom aplicado.");
  });
});
