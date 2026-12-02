import { describe, expect, it } from "vitest";

import {
  arquivoDoVideo,
  cenasNoVideo,
  fraseDaJuncao,
  montagemQueChegou,
  segundosDoVideo,
  textoDaMontagem,
  type MemoriaDoArquivo,
} from "@/lib/linha-da-tela";
import type { CenaDaLinha, LinhaDoTempo } from "@/lib/linha-do-tempo";

// A junção do vídeo inteiro no palco: enquanto junta, a frase com o tempo; quando termina
// com a página aberta, o efeito de conclusão com as cenas e a duração de agora. O caso
// real: 5 cenas (0:25), a cena 6 ficou pronta e a junção das 6 terminou dois minutos
// depois (linha/final-2.mp4, 0:30).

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
    pedida_em: "2026-11-17T12:00:00.000Z",
    ...parcial,
  };
}

const FINAL_1 = "director/j/linha/final-1.mp4";
const FINAL_2 = "director/j/linha/final-2.mp4";

function linhaDe(cenas: CenaDaLinha[], extra: Partial<LinhaDoTempo> = {}): LinhaDoTempo {
  return {
    v: 1,
    ordem: cenas.map((c) => c.id),
    cenas: Object.fromEntries(cenas.map((c) => [c.id, c])),
    ...extra,
  };
}

/** O que a página passa a montagemQueChegou a cada leitura do vídeo. */
function lido(linha: LinhaDoTempo, status = "done") {
  const arquivo = arquivoDoVideo(linha, status);
  return {
    estado: arquivo.estado,
    path: arquivo.path,
    cenas: cenasNoVideo(linha).length,
    segundos: segundosDoVideo(linha),
  };
}

/** Lê uma sequência de estados como a página leria, devolvendo os efeitos de cada leitura. */
function leituras(...estados: ReturnType<typeof lido>[]) {
  let memoria: MemoriaDoArquivo | null = null;
  return estados.map((agora) => {
    const r = montagemQueChegou(memoria, agora);
    memoria = r.memoria;
    return r.chegou;
  });
}

const cinco = ["c1", "c2", "c3", "c4", "c5"].map((id) => cena(id));
const ids5 = cinco.map((c) => c.id);
const ids6 = [...ids5, "c6"];
const emDia5 = linhaDe(cinco, { final: { path: FINAL_1, de: ids5, em: "2026-11-17T15:30:00Z" } });
const seisGerando = linhaDe([...cinco, cena("c6", { estado: "gerando", pronta: undefined })], {
  final: emDia5.final,
});
const seisJuntando = linhaDe([...cinco, cena("c6")], {
  final: emDia5.final,
  juncao: {
    pendente: { id: "p1", desde: "2026-11-17T15:41:00Z" },
    de: ids6,
    desde: "2026-11-17T15:41:00Z",
    n: 2,
    erro: null,
  },
});
const seisEmDia = linhaDe([...cinco, cena("c6")], {
  final: { path: FINAL_2, de: ids6, em: "2026-11-17T15:43:00Z" },
});

describe("fraseDaJuncao", () => {
  it("diz quantas cenas, quanto falta e que elas tocam uma a uma", () => {
    expect(fraseDaJuncao(6)).toBe(
      "Juntando as 6 cenas no vídeo inteiro… cerca de 2 min. Enquanto isso, elas tocam uma a uma.",
    );
  });

  it("as 6 cenas do caso real estão juntando", () => {
    expect(arquivoDoVideo(seisJuntando, "videos").estado).toBe("juntando");
    expect(cenasNoVideo(seisJuntando)).toHaveLength(6);
  });
});

describe("textoDaMontagem", () => {
  it("com um arquivo montado antes: de novo, com a duração de antes", () => {
    expect(
      textoDaMontagem(
        { path: FINAL_2, cenas: 6, segundos: 30 },
        { path: FINAL_1, cenas: 5, segundos: 25 },
      ),
    ).toEqual({
      titulo: "O vídeo inteiro foi montado de novo",
      detalhe: "Agora com 6 cenas · 0:30 (era 0:25). Próximo: assista e baixe no topo da página.",
    });
  });

  it("sem arquivo antes (ou com uma cena só, que é o próprio arquivo): está pronto", () => {
    const pronto = {
      titulo: "O vídeo inteiro está pronto",
      detalhe: "Agora com 2 cenas · 0:10. Próximo: assista e baixe no topo da página.",
    };
    expect(textoDaMontagem({ path: FINAL_1, cenas: 2, segundos: 10 }, null)).toEqual(pronto);
    expect(
      textoDaMontagem(
        { path: FINAL_1, cenas: 2, segundos: 10 },
        { path: "director/j/linha/c1.mp4", cenas: 1, segundos: 5 },
      ),
    ).toEqual(pronto);
  });
});

describe("montagemQueChegou", () => {
  it("o caso real: a junção das 6 cenas termina com a página aberta", () => {
    const [abriu, gerando, juntando, montou, depois] = leituras(
      lido(emDia5),
      lido(seisGerando, "videos"),
      lido(seisJuntando, "videos"),
      lido(seisEmDia),
      lido(seisEmDia),
    );
    expect(abriu).toBeNull();
    expect(gerando).toBeNull();
    expect(juntando).toBeNull();
    expect(montou).toEqual({
      path: FINAL_2,
      titulo: "O vídeo inteiro foi montado de novo",
      detalhe: "Agora com 6 cenas · 0:30 (era 0:25). Próximo: assista e baixe no topo da página.",
    });
    // a mesma leitura de novo (o Realtime, outra coluna do vídeo) não repete o efeito
    expect(depois).toBeNull();
  });

  it("ao abrir a página com o arquivo já em dia, não dispara", () => {
    expect(leituras(lido(seisEmDia))).toEqual([null]);
  });

  it("abriu juntando e a junção terminou: está pronto (a página não viu arquivo antes)", () => {
    const [, montou] = leituras(lido(seisJuntando, "videos"), lido(seisEmDia));
    expect(montou?.titulo).toBe("O vídeo inteiro está pronto");
    expect(montou?.detalhe).toBe(
      "Agora com 6 cenas · 0:30. Próximo: assista e baixe no topo da página.",
    );
  });

  it("vídeo novo: a cena 1 pronta (o próprio arquivo) não dispara; a primeira junção, sim", () => {
    const uma = linhaDe([cena("c1"), cena("c2", { estado: "gerando", pronta: undefined })]);
    const duasJuntando = linhaDe([cena("c1"), cena("c2")]);
    const duasEmDia = linhaDe([cena("c1"), cena("c2")], {
      final: { path: FINAL_1, de: ["c1", "c2"], em: "2026-11-17T15:43:00Z" },
    });
    const vazia = linhaDe([
      cena("c1", { estado: "gerando", pronta: undefined }),
      cena("c2", { estado: "fila", pronta: undefined }),
    ]);
    const [abriu, cena1, juntando, montou] = leituras(
      lido(vazia, "videos"),
      lido(uma, "videos"),
      lido(duasJuntando, "videos"),
      lido(duasEmDia),
    );
    expect([abriu, cena1, juntando]).toEqual([null, null, null]);
    expect(montou).toEqual({
      path: FINAL_1,
      titulo: "O vídeo inteiro está pronto",
      detalhe: "Agora com 2 cenas · 0:10. Próximo: assista e baixe no topo da página.",
    });
  });

  it("o arquivo volta ao mesmo caminho (a ordem que o servidor recusou): não dispara", () => {
    const trocada = { ...emDia5, ordem: ["c2", "c1", "c3", "c4", "c5"] };
    expect(leituras(lido(emDia5), lido(trocada, "videos"), lido(emDia5))).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("o caminho muda sem o arquivo sair de dia (apagar até sobrar uma cena): não dispara", () => {
    const duas = linhaDe([cena("c1"), cena("c2")], {
      final: { path: FINAL_1, de: ["c1", "c2"], em: "2026-11-17T15:43:00Z" },
    });
    const uma = linhaDe([cena("c1")], { final: duas.final });
    expect(lido(uma).estado).toBe("em_dia");
    expect(leituras(lido(duas), lido(uma))).toEqual([null, null]);
  });

  it("a cena refeita (o arquivo fica velho e junta de novo): montado de novo", () => {
    const velho = { ...emDia5, final: { ...emDia5.final!, de: [] } };
    const novo = { ...emDia5, final: { path: FINAL_2, de: ids5, em: "2026-11-17T16:00:00Z" } };
    const [, , montou] = leituras(lido(emDia5), lido(velho, "videos"), lido(novo));
    expect(montou?.titulo).toBe("O vídeo inteiro foi montado de novo");
    expect(montou?.detalhe).toBe(
      "Agora com 5 cenas · 0:25 (era 0:25). Próximo: assista e baixe no topo da página.",
    );
  });
});

describe('frase da junção em "Só esta cena"', () => {
  it("não diz que as cenas tocam uma a uma quando o palco toca só a cena", () => {
    expect(fraseDaJuncao(6, false)).toBe("Juntando as 6 cenas no vídeo inteiro… cerca de 2 min.");
    expect(fraseDaJuncao(6)).toContain("Enquanto isso, elas tocam uma a uma.");
  });
});
