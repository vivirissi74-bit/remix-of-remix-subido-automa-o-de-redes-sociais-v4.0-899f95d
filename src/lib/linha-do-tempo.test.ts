import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { fichaDe } from "@/lib/fichas-de-video";
import {
  caminhoDoFinal,
  caminhos,
  custoGasto,
  conteudoMudou,
  voltarParaEmUso,
  idsParaJuntar,
  LIMITES_DA_LINHA,
  limiteDaLinha,
  tamanhoDoVideo,
  cenaDoPedido,
  comCena,
  custoDaCena,
  custoTotal,
  duracaoTotal,
  duracoesPossiveis,
  impedimento,
  modeloDaCena,
  novaLinha,
  passoSeguinte,
  prontas,
  proximoId,
  segundosDaFala,
  type CenaDaLinha,
  type Formato,
  type ModeloDaCena,
  type ModeloDoCatalogo,
  type PedidoDeCena,
} from "@/lib/linha-do-tempo";

// A cobertura completa (cada ramo de `impedimento`, cada formato de limits, cada passo)
// fica no teste Deno do servidor: supabase/tests/_shared/linha-do-tempo_test.ts.
// Aqui: a cópia é a mesma e o front lê o mesmo comportamento.

const VERTICAL: Formato = "9:16";
const HORIZONTAL: Formato = "16:9";

const KLING: ModeloDoCatalogo = {
  model_id: "kwaivgi/kling-v4.0",
  label: "Kling 4.0",
  provider: "replicate",
  cost: { unit: "per_second", usd: 0.157, by_resolution: { "720p": 0.157, "1080p": 0.235 } },
  limits: { duration_min: 3, duration_max: 30 },
};
const montar = (e: ModeloDoCatalogo, resolucao = "720p", conectado = true) =>
  modeloDaCena(e, fichaDe(e.model_id, e.limits), { resolucao, conectado });

const MODELO: ModeloDaCena = {
  id: "fabricante/modelo",
  nome: "Modelo",
  provedor: "replicate",
  duracoes: [4, 6, 8],
  usd_por_segundo: 0.1,
  aceita_imagem: true,
  aceita_so_texto: true,
  aceita_pessoas: true,
  conectado: true,
};
const PEDIDO: PedidoDeCena = {
  modelo_id: "fabricante/modelo",
  pedido: "O tutor encontra a almofada destruída.",
  seg: 6,
  resolucao: "720p",
  inicio: "texto",
  fala: "",
  legenda: true,
  pessoas: true,
};
const palavras = (n: number) => Array.from({ length: n }, () => "palavra").join(" ");

function cena(parcial: Partial<CenaDaLinha> & Pick<CenaDaLinha, "id">): CenaDaLinha {
  return {
    modelo: { id: "kwaivgi/kling-v4.0", provedor: "replicate" },
    pedido: "Cena de teste",
    seg: 5,
    resolucao: "720p",
    inicio: "texto",
    fala: "",
    legenda: true,
    pessoas: true,
    estado: "fila",
    pedida_em: "2026-11-16T12:00:00.000Z",
    ...parcial,
  };
}

describe("linha-do-tempo", () => {
  it("é a mesma cópia do servidor", () => {
    const raiz = resolve(__dirname, "../..");
    const front = readFileSync(resolve(raiz, "src/lib/linha-do-tempo.ts"), "utf8");
    const edge = readFileSync(
      resolve(raiz, "supabase/functions/_shared/linha-do-tempo.ts"),
      "utf8",
    );
    expect(front).toBe(edge);
  });

  it("estima a fala em segundos", () => {
    expect(segundosDaFala("")).toBe(0);
    expect(segundosDaFala("Oi")).toBe(2);
    expect(segundosDaFala(palavras(12))).toBe(6);
  });

  it("lista as durações nos três formatos de limits do catálogo", () => {
    expect(duracoesPossiveis({ durations: [4, 6, 8] }, 8, false)).toEqual([4, 6, 8]);
    // faixa contínua: todo segundo inteiro, até o teto da ficha
    expect(duracoesPossiveis({ duration_min: 4, duration_max: 12 }, 15, false)).toEqual([
      4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(duracoesPossiveis({ duration_min: 3, duration_max: 30 }, 15, false)).toHaveLength(13);
    // sem mínimo no catálogo, o do motor (4 s): a tela não oferece 1 s que sairia com 4
    expect(duracoesPossiveis({}, 10, false)).toEqual([4, 5, 6, 8, 10]);
    expect(duracoesPossiveis({ duration_max: 6 }, 15, false)).toEqual([4, 5, 6]);
  });

  it("diz o máximo da API quando passa do teto do produto (Kling 4.0: 30 s na API, 15 no produto)", () => {
    const m = montar(KLING);
    expect(Math.max(...m.duracoes)).toBe(15);
    expect(m.duracao_max_na_api).toBe(30);
    expect(
      "duracao_max_na_api" in montar({ ...KLING, limits: { duration_min: 3, duration_max: 10 } }),
    ).toBe(false);
  });

  it("monta o modelo da cena pelo catálogo e pela ficha", () => {
    const m = montar(KLING, "1080p");
    expect(m.nome).toBe("Kling 4.0");
    expect(m.duracoes).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(m.usd_por_segundo).toBe(0.235);
    const seedance = montar({ ...KLING, model_id: "bytedance/seedance-2.0", label: null });
    expect(seedance.nome).toBe("Seedance 2.0");
    expect(seedance.aceita_pessoas).toBe(false);
    const cinema = montar({
      ...KLING,
      model_id: "cinema_studio_4_0",
      provider: "higgsfield",
      cost: { unit: "per_run", usd: 0 },
    });
    expect(cinema.aceita_imagem).toBe(false);
    expect(cinema.usd_por_segundo).toBeNull();
  });

  it("trava o pedido maior que o limite do modelo para o começo escolhido", () => {
    const ctx = { formato: VERTICAL, numero: 2 };
    const limite_do_pedido = { texto: 1200, imagem: 1100 };
    const m = modeloDaCena(KLING, fichaDe(KLING.model_id, KLING.limits), {
      resolucao: "720p",
      conectado: true,
      limite_do_pedido,
    });
    expect(m.limite_do_pedido).toEqual({ texto: 1200, imagem: 1100 });
    expect("limite_do_pedido" in montar(KLING)).toBe(false);
    const comLimite = { ...MODELO, limite_do_pedido };
    const de = (n: number) => "a".repeat(n);
    expect(impedimento({ ...PEDIDO, pedido: de(1200) }, comLimite, ctx)).toBeNull();
    expect(impedimento({ ...PEDIDO, pedido: de(1201) }, comLimite, ctx)).toEqual({
      codigo: "pedido_longo",
      motivo: "O pedido tem 1.201 caracteres e o Modelo aceita até 1.200 nesta cena.",
    });
    expect(
      impedimento({ ...PEDIDO, pedido: de(1101), inicio: "anterior" }, comLimite, ctx)?.motivo,
    ).toBe("O pedido tem 1.101 caracteres e o Modelo aceita até 1.100 nesta cena.");
    // depois de "pedido vazio"; sem limite, não confere
    expect(impedimento({ ...PEDIDO, pedido: " ".repeat(5000) }, comLimite, ctx)?.codigo).toBe(
      "pedido_vazio",
    );
    expect(impedimento({ ...PEDIDO, pedido: de(5000) }, MODELO, ctx)).toBeNull();
  });

  it("trava com o mesmo motivo do servidor", () => {
    const ctx = { formato: VERTICAL, numero: 1 };
    expect(impedimento(PEDIDO, MODELO, ctx)).toBeNull();
    // indisponível na linha do tempo vem antes de tudo, sem conserto
    const indisponivel = "Ainda não disponível na linha do tempo.";
    expect(impedimento(PEDIDO, { ...MODELO, conectado: false, indisponivel }, ctx)).toEqual({
      codigo: "indisponivel",
      motivo: indisponivel,
    });
    expect(impedimento(PEDIDO, { ...MODELO, conectado: false }, ctx)?.motivo).toBe(
      "Precisa da sua conta do Replicate.",
    );
    expect(
      impedimento({ ...PEDIDO, inicio: "imagem", imagem_formato: HORIZONTAL }, MODELO, ctx)?.motivo,
    ).toBe(
      "A imagem enviada é horizontal e este vídeo é vertical. A cena sairia no formato errado.",
    );
    expect(impedimento({ ...PEDIDO, seg: 5 }, MODELO, ctx)).toEqual({
      codigo: "duracao_nao_aceita",
      motivo: "Não faz 5 s: 4, 6 ou 8 s.",
      conserto: { rotulo: "Usar com 6 s", muda: { seg: 6 } },
    });
    expect(impedimento({ ...PEDIDO, seg: 4, fala: palavras(11) }, MODELO, ctx)?.conserto).toEqual({
      rotulo: "Aumentar a cena para 6 s",
      muda: { seg: 6 },
    });
  });

  it("calcula custo e monta a linha", () => {
    expect(custoDaCena({ usd_por_segundo: 0.07 }, 5)).toBe(0.35);
    expect(custoDaCena({ usd_por_segundo: null }, 5)).toBeNull();

    const linha = novaLinha();
    expect(proximoId(linha)).toBe("c1");
    const c1 = cenaDoPedido(PEDIDO, montar(KLING), "c1", "2026-11-16T12:00:00.000Z");
    expect(c1.estado).toBe("fila");
    expect(c1.custo_usd).toBe(0.942);
    const com = comCena(linha, c1);
    expect(com.ordem).toEqual(["c1"]);
    expect(linha.ordem).toEqual([]);
    expect(proximoId(com)).toBe("c2");

    const pronta = comCena(com, { ...c1, estado: "pronta" });
    expect(prontas(pronta).map((c) => c.id)).toEqual(["c1"]);
    expect(duracaoTotal(pronta)).toBe(6);
    expect(custoTotal(pronta)).toBe(0.942);
    expect(caminhos("job", "c1").ultimoQuadro).toBe("director/job/linha/c1/fim.png");
  });

  it("diz o passo seguinte da cena, com e sem fala", () => {
    const c = caminhos("job", "c1");
    const comFala = { id: "c1", fala: "Adeus, almofadas destruídas." };
    expect(passoSeguinte(cena({ ...comFala }))).toBe("narrar");
    expect(passoSeguinte(cena({ ...comFala, narracao: c.narracao }))).toBe("gerar");
    expect(
      passoSeguinte(cena({ ...comFala, estado: "gerando", narracao: c.narracao, clipe: c.clipe })),
    ).toBe("juntar_fala");
    // quem separa juntar_fala de legendar é o clipe com a fala, não o estado
    expect(
      passoSeguinte(
        cena({ ...comFala, estado: "finalizando", narracao: c.narracao, clipe: c.clipe }),
      ),
    ).toBe("juntar_fala");
    expect(
      passoSeguinte(
        cena({
          ...comFala,
          estado: "finalizando",
          narracao: c.narracao,
          clipe: c.clipe,
          com_fala: c.comFala,
        }),
      ),
    ).toBe("legendar");
    expect(passoSeguinte(cena({ id: "c1" }))).toBe("gerar");
    // sem fala o som do modelo também sai: a faixa da cena é só silêncio
    expect(passoSeguinte(cena({ id: "c1", estado: "finalizando", clipe: c.clipe }))).toBe(
      "juntar_fala",
    );
    expect(
      passoSeguinte(cena({ id: "c1", estado: "finalizando", clipe: c.clipe, com_fala: c.comFala })),
    ).toBe("legendar");
    expect(passoSeguinte(cena({ id: "c1", clipe: c.clipe, pronta: c.pronta }))).toBe("concluir");
    expect(passoSeguinte(cena({ id: "c1", estado: "pronta" }))).toBeNull();
  });

  it("lote 2: limites, tamanho do vídeo e o que juntar", () => {
    expect(LIMITES_DA_LINHA).toEqual({ cenas: 10, segundos: 90 });
    expect(tamanhoDoVideo(VERTICAL, "720p")).toEqual({ w: 720, h: 1280 });
    expect(tamanhoDoVideo(HORIZONTAL, "1080p")).toEqual({ w: 1920, h: 1080 });
    const c1 = cena({ id: "c1", estado: "pronta", seg: 15 });
    const c2 = cena({ id: "c2", estado: "pronta", seg: 15 });
    const linha = comCena(comCena(novaLinha(), c1), c2);
    expect(limiteDaLinha(linha, 15)).toBeNull();
    expect(limiteDaLinha(linha, 61)).toBe(
      "Com esta cena o vídeo passaria de 1:30. Cabem mais 60 s.",
    );
    expect(idsParaJuntar(linha)).toEqual(["c1", "c2"]);
    expect(
      idsParaJuntar({
        ...linha,
        final: { path: caminhoDoFinal("j", 1), de: ["c1", "c2"], em: "e" },
      }),
    ).toBeNull();
  });

  it("fatia 3: tentativa em pasta própria, versão em uso e arquivo que fica velho", () => {
    expect(caminhos("j", "c2", 2).pronta).toBe("director/j/linha/c2/t2/pronta.mp4");
    expect(caminhos("j", "c2", 1)).toEqual(caminhos("j", "c2"));
    const emUso = { ...cena({ id: "c1", estado: "pronta" }) };
    const volta = voltarParaEmUso(cena({ id: "c1", estado: "gerando", em_uso: emUso }), "Aviso.");
    expect([volta.estado, volta.erro]).toEqual(["pronta", "Aviso."]);
    const linha = {
      ...comCena(novaLinha(), cena({ id: "c1", estado: "pronta" })),
      final: { path: "f", de: ["c1"], em: "e" },
    };
    expect(conteudoMudou(linha).final?.de).toEqual([]);
  });

  it("custoGasto soma também o que foi refeito, sem mudar custoTotal", () => {
    const envio = { prompt: "p", negativo: null, parametros: {}, avisos: [] };
    const velha = cena({ id: "c1", estado: "pronta", custo_usd: 0.5, envio, clipe: "a" });
    const atual = cena({
      id: "c1",
      estado: "pronta",
      custo_usd: 0.3,
      envio,
      clipe: "b",
      versoes: [velha],
    });
    const linha = comCena(novaLinha(), atual);
    expect(custoGasto(linha)).toBe(0.8);
    expect(custoTotal(linha)).toBe(0.3);
  });
});
