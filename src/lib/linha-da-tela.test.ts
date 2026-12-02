import { afterEach, describe, expect, it } from "vitest";

import {
  arquivoDoVideo,
  avisoDoComeco,
  cenaBloqueada,
  cenasNoVideo,
  ehCenaOriginal,
  emUsoDaCena,
  estaRefazendo,
  fraseDaEspera,
  moverNaOrdem,
  paradaDoVideo,
  origemDoVideo,
  podeRefazer,
  preparandoOriginal,
  preparandoParaEdicao,
  esperaNaConversao,
  soltarNaOrdem,
  versoesProntas,
  cenaDoPalco,
  cenaQueAnda,
  cenasNaOrdem,
  cortesNaTela,
  esperaPor,
  intencoesDaCena,
  juncaoDaLinha,
  KLING_4,
  numeroDaCena,
  ordenar,
  pedidoDaProxima,
  recomendar,
  segParaAvaliar,
  segundosLivres,
  segundosLivresParaRefazer,
  segundosUsados,
  TEXTOS_DOS_MODELOS,
  textoDoModelo,
  travaDoComeco,
  travaDoMais,
  travaDoTempoTotal,
  WAN_3,
  dicaDaFala,
  duracaoQueCabe,
  ehVideoDeLinha,
  estadoDoPalco,
  faltaParaGerar,
  FORMATO_DO_LOTE,
  formatoDaImagem,
  formatoDoVideo,
  fraseDoCancelar,
  impedimentoDoModelo,
  legendaDoVideo,
  linhaDoVideo,
  modeloInicial,
  motivoDaFalha,
  nomeDoModelo,
  passosNaTela,
  pedidoDaCena,
  referenciaDoVideo,
  pedidoEmBranco,
  pedidoParaModelo,
  relogio,
  resumoDaCena,
  resumoDoVideo,
  rotuloDoPreco,
  separarModelos,
  situacaoNoTrilho,
  TELA_DO_FORMATO,
  tempoDesde,
  trechoNoVideo,
  trocaParaAFala,
  vozDoVideo,
} from "@/lib/linha-da-tela";
import {
  baseDoGuia,
  faixaDoPedido,
  fraseDaFaixa,
  limiteDoPedido,
  linhaDaFaixa,
  orcamentoDoPedido,
  PEDIDO_MAX,
  reguaDoPedido,
  situacaoNaFaixa,
  travaDoPedidoLongo,
  travaDoTamanho,
} from "@/lib/linha-da-tela";
import {
  correcaoDaCena,
  custoDaOpcao,
  estaMudando,
  estimativaDaMudanca,
  faltaContaDoReplicate,
  faltaParaMudar,
  fraseDoCancelarMudanca,
  MUDANCA_MAX,
  podeMudarDetalhe,
  rotuloDaMudanca,
  type OpcaoDeCorrecao,
} from "@/lib/linha-da-tela";
import {
  andamentoDoVideo,
  comecoDaCena,
  dicaDoProduto,
  falaCurta,
  filaDeGeracao,
  fimDaFila,
  gastoDoVideo,
  linhaDaEstimativa,
  proximoDaPronta,
  saiuDaFila,
} from "@/lib/linha-da-tela";
import {
  FALTA_A_NARRACAO,
  avisoDaNarracaoSemConexao,
  contaDaNarracao,
  faltaDaNarracaoSemConexao,
  narracaoInicial,
  narracaoSemConexao,
  SEM_NARRACAO,
  ajusteDaDuracao,
  duracaoMaisPerto,
  ehFaixaContinua,
  faixaNaFrase,
  fraseDaDuracao,
  passoDaDuracao,
} from "@/lib/linha-da-tela";
import { definirCotacao } from "@/lib/custo-em-real";
import { impedimento, segundosDaFala } from "@/lib/linha-do-tempo";
import type {
  CenaDaLinha,
  FaixaDaTela,
  Formato,
  LinhaDoTempo,
  ModeloDaCena,
  PedidoDeCena,
  VariantesDaFaixa,
} from "@/lib/linha-do-tempo";

const V: Formato = "9:16";
const H: Formato = "16:9";

function modelo(parcial: Partial<ModeloDaCena> & { id: string }): ModeloDaCena {
  return {
    nome: parcial.id,
    provedor: "replicate",
    duracoes: [3, 4, 5, 6, 8, 10, 12, 15],
    usd_por_segundo: 0.1,
    aceita_imagem: true,
    aceita_so_texto: true,
    aceita_pessoas: true,
    conectado: true,
    ...parcial,
  };
}

function cena(parcial: Partial<CenaDaLinha> = {}): CenaDaLinha {
  return {
    id: "c1",
    modelo: { id: "kling", provedor: "replicate" },
    pedido: "O tutor recolhe o enchimento do chão.",
    seg: 5,
    resolucao: "720p",
    inicio: "texto",
    inicio_path: null,
    fala: "",
    legenda: true,
    pessoas: true,
    estado: "fila",
    erro: null,
    pendente: null,
    custo_usd: 0.785,
    pedida_em: "2026-11-16T12:00:00.000Z",
    ...parcial,
  };
}

function linha(...cenas: CenaDaLinha[]): LinhaDoTempo {
  return {
    v: 1,
    ordem: cenas.map((c) => c.id),
    cenas: Object.fromEntries(cenas.map((c) => [c.id, c])),
  };
}

const pedido = (parcial: Partial<PedidoDeCena> = {}): PedidoDeCena => ({
  ...pedidoEmBranco({ legenda: true, resolucao: "720p" }),
  modelo_id: "kling",
  pedido: "O cão olha para a câmera.",
  ...parcial,
});

describe("leitura do vídeo", () => {
  it("reconhece o vídeo de linha do tempo pelo modo", () => {
    expect(ehVideoDeLinha({ config: { mode: "linha" } })).toBe(true);
    expect(ehVideoDeLinha({ config: { mode: "remake" } })).toBe(false);
    expect(ehVideoDeLinha({ config: {} })).toBe(false);
    expect(ehVideoDeLinha(null)).toBe(false);
  });

  it("lê a linha só quando ela tem ordem e cenas", () => {
    const l = linha(cena());
    expect(linhaDoVideo({ artifacts: { linha: l } })).toBe(l);
    expect(linhaDoVideo({ artifacts: {} })).toBeNull();
    expect(linhaDoVideo({ artifacts: { linha: { v: 1 } } })).toBeNull();
    expect(linhaDoVideo(undefined)).toBeNull();
  });

  it("usa o formato gravado e cai no do lote quando falta", () => {
    expect(formatoDoVideo({ config: { formato: H } })).toBe(H);
    expect(formatoDoVideo({ config: { formato: "4:5" } })).toBe(FORMATO_DO_LOTE);
    expect(formatoDoVideo({ config: {} })).toBe(FORMATO_DO_LOTE);
  });

  it("lê a legenda pelas chaves que o motor usa", () => {
    expect(legendaDoVideo({ config: { captions: false } }).ligada).toBe(false);
    expect(
      legendaDoVideo({
        config: { captions: true, captions_style: "pop", captions_position: "top" },
      }),
    ).toEqual({ ligada: true, estilo: "pop", posicao: "top" });
    expect(legendaDoVideo({ config: { legenda: { ligada: false } } }).ligada).toBe(false);
    expect(legendaDoVideo({ config: {} }).ligada).toBe(true);
  });

  it("lê a voz salva do vídeo (no objeto voz ou solta)", () => {
    expect(vozDoVideo({ config: { voz: { brand_voice_id: "v1" } } })).toBe("v1");
    expect(vozDoVideo({ config: { brand_voice_id: "v2" } })).toBe("v2");
    expect(vozDoVideo({ config: {} })).toBeNull();
  });

  it("dá nome ao modelo pela lista, pela ficha ou pelo fim do id", () => {
    expect(nomeDoModelo("kling", [modelo({ id: "kling", nome: "Kling da lista" })])).toBe(
      "Kling da lista",
    );
    expect(nomeDoModelo("kwaivgi/kling-v4.0")).toBe("Kling 4.0");
    expect(nomeDoModelo("dono/modelo-novo")).toBe("modelo-novo");
  });

  it("tem uma linha de tela para cada formato, sem proporção escrita fora da tabela", () => {
    expect(TELA_DO_FORMATO[V].aspecto).toBe("aspect-[9/16]");
    expect(TELA_DO_FORMATO[H].aspecto).toBe("aspect-[16/9]");
    expect(TELA_DO_FORMATO[H].empilhado).toBe(true);
    expect(TELA_DO_FORMATO[V].plural).toBe("verticais");
    expect(TELA_DO_FORMATO[H].plural).toBe("horizontais");
    // protótipo, horizontal-vazio: 560px no palco, 440px no formulário
    expect(TELA_DO_FORMATO[H].moldura).toBe("w-[560px]");
    expect(TELA_DO_FORMATO[H].molduraNoFormulario).toBe("w-[440px]");
  });
});

describe("palco", () => {
  it("mostra a escolhida, senão a que anda, senão a última", () => {
    const a = cena({ id: "c1", estado: "pronta" });
    const b = cena({ id: "c2", estado: "gerando" });
    const l = linha(a, b);
    expect(cenaDoPalco(l, "c1")?.id).toBe("c1");
    expect(cenaDoPalco(l, "c9")?.id).toBe("c2");
    expect(cenaDoPalco(l)?.id).toBe("c2");
    expect(cenaDoPalco(linha(a))?.id).toBe("c1");
    expect(cenaDoPalco(null)).toBeNull();
    expect(cenaDoPalco(linha())).toBeNull();
  });

  it("decide o estado pela cena e não deixa gerando sem fim com o vídeo parado", () => {
    expect(estadoDoPalco(null)).toBe("formulario");
    expect(estadoDoPalco(cena({ estado: "sugestao" }))).toBe("formulario");
    expect(estadoDoPalco(cena({ estado: "fila" }), "videos")).toBe("gerando");
    expect(estadoDoPalco(cena({ estado: "narrando" }), "videos")).toBe("gerando");
    expect(estadoDoPalco(cena({ estado: "finalizando" }), "videos")).toBe("gerando");
    expect(estadoDoPalco(cena({ estado: "pronta" }), "done")).toBe("pronta");
    expect(estadoDoPalco(cena({ estado: "falhou" }), "done")).toBe("falhou");
    expect(estadoDoPalco(cena({ estado: "cancelada" }), "canceled")).toBe("falhou");
    expect(estadoDoPalco(cena({ estado: "gerando" }), "failed")).toBe("falhou");
  });

  it("o trilho usa a mesma decisão do palco: cena ativa num vídeo parado não fica gerando", () => {
    expect(situacaoNoTrilho(cena({ estado: "gerando" }), "videos")).toEqual({
      estado: "gerando",
      rotulo: "Gerando",
    });
    expect(situacaoNoTrilho(cena({ estado: "fila" }), "videos").rotulo).toBe("Na fila");
    expect(situacaoNoTrilho(cena({ estado: "gerando" }), "failed")).toEqual({
      estado: "falhou",
      rotulo: "Não saiu",
    });
    expect(situacaoNoTrilho(cena({ estado: "finalizando" }), "done").estado).toBe("falhou");
    expect(situacaoNoTrilho(cena({ estado: "cancelada" }), "canceled").rotulo).toBe("Cancelada");
    expect(situacaoNoTrilho(cena({ estado: "pronta" }), "done")).toEqual({
      estado: "pronta",
      rotulo: "US$ 0,79",
    });
    expect(situacaoNoTrilho(cena({ estado: "pronta", custo_usd: null }), "done").rotulo).toBe(
      "sem estimativa",
    );
  });

  it("diz quanto a cena pode custar ao cancelar, e sem valor quando não há preço", () => {
    expect(fraseDoCancelar(0.785)).toBe(
      "A geração para agora e a cena não entra no vídeo. Esta cena pode custar até US$ 0,79; " +
        "o que o provedor já cobrou pode não voltar. O seu pedido e a fala ficam guardados para refazer.",
    );
    expect(fraseDoCancelar(null)).toBe(
      "A geração para agora e a cena não entra no vídeo. O que o provedor já cobrou pode não voltar. " +
        "O seu pedido e a fala ficam guardados para refazer.",
    );
  });

  it("diz o motivo da falha: cancelada, frase da cena, frase do vídeo ou a genérica", () => {
    expect(motivoDaFalha(cena({ estado: "cancelada" }))).toBe("Você cancelou esta cena.");
    expect(motivoDaFalha(cena({ estado: "falhou", erro: "Recusou o rosto." }))).toBe(
      "Recusou o rosto.",
    );
    expect(motivoDaFalha(cena({ estado: "gerando" }), "O motor parou.")).toBe("O motor parou.");
    expect(motivoDaFalha(cena({ estado: "falhou" }))).toBe("O modelo não devolveu a cena.");
  });

  it("monta os passos com fala: narração, cena e legenda, pelo que a cena já tem", () => {
    const fila = passosNaTela(
      cena({ fala: "Adeus, almofadas.", estado: "narrando" }),
      "Kling 4.0",
      "Voz da marca",
      "2026-11-16T12:09:00.000Z",
    );
    expect(fila.map((p) => [p.chave, p.estado])).toEqual([
      ["narracao", "agora"],
      ["cena", "depois"],
      ["acabamento", "depois"],
    ]);
    // o primeiro passo conta de quando a cena saiu da fila, não do pedido
    expect(fila[0].desde).toBe("2026-11-16T12:09:00.000Z");
    expect(fila[2].rotulo).toBe("Legenda");
    // ainda na fila: nenhum tempo
    expect(
      passosNaTela(cena({ fala: "Adeus, almofadas." }), "Kling 4.0", "Voz da marca", null)[0].desde,
    ).toBeNull();

    const gerando = passosNaTela(
      cena({
        fala: "Adeus, almofadas.",
        narracao: "n.mp3",
        estado: "gerando",
        pendente: { passo: "clipe", id: "p1", desde: "2026-11-16T12:02:00.000Z" },
      }),
      "Kling 4.0",
      "Voz da marca",
      "2026-11-16T12:01:00.000Z",
    );
    expect(gerando.map((p) => p.estado)).toEqual(["feito", "agora", "depois"]);
    expect(gerando[1].rotulo).toBe("Cena no Kling 4.0");
    expect(gerando[1].detalhe).toBe("5 s · até US$ 0,79");
    expect(gerando[1].desde).toBe("2026-11-16T12:02:00.000Z");

    const acabando = passosNaTela(
      cena({ fala: "Adeus.", narracao: "n.mp3", clipe: "c.mp4", estado: "finalizando" }),
      "Kling 4.0",
      "Voz da marca",
      "2026-11-16T12:01:00.000Z",
    );
    expect(acabando.map((p) => p.estado)).toEqual(["feito", "feito", "agora"]);
    // o acabamento sem marca do motor não herda o começo da cena
    expect(acabando[2].desde).toBeNull();
  });

  it("sem fala não tem narração, e o último passo é o acabamento sem legenda", () => {
    const passos = passosNaTela(cena({ estado: "gerando" }), "Wan 3", "Voz da marca", null);
    expect(passos.map((p) => p.chave)).toEqual(["cena", "acabamento"]);
    expect(passos[1].rotulo).toBe("Acabamento");
    expect(passos[1].detalhe).toBe("Volume da cena");
    const semLegenda = passosNaTela(
      cena({ fala: "Oi.", legenda: false, narracao: "n.mp3", clipe: "c.mp4", estado: "gerando" }),
      "Wan 3",
      "Voz",
      null,
    );
    expect(semLegenda[2].rotulo).toBe("Acabamento");
    expect(semLegenda[2].estado).toBe("agora");
  });

  it("escreve o tempo passado, o preço e o relógio", () => {
    const t0 = Date.parse("2026-11-16T12:00:00.000Z");
    expect(tempoDesde("2026-11-16T12:00:00.000Z", t0 + 20_000)).toBe("menos de 1 min");
    expect(tempoDesde("2026-11-16T12:00:00.000Z", t0 + 3 * 60_000)).toBe("3 min");
    expect(tempoDesde("2026-11-16T12:00:00.000Z", t0 + 65 * 60_000)).toBe("1 h 5 min");
    expect(tempoDesde(null, t0)).toBeNull();
    expect(rotuloDoPreco(0.785)).toBe("até US$ 0,79");
    expect(rotuloDoPreco(null)).toBe("sem estimativa");
    expect(rotuloDoPreco(0)).toBe("sem estimativa");
    expect(relogio(5)).toBe("0:05");
    expect(relogio(72)).toBe("1:12");
  });

  it("acha o trecho da cena pronta no vídeo e resume o vídeo sem número zerado", () => {
    const a = cena({ id: "c1", estado: "pronta", seg: 5, custo_usd: 0.785 });
    const b = cena({ id: "c2", estado: "gerando", seg: 4 });
    const c = cena({ id: "c3", estado: "pronta", seg: 6, custo_usd: 0.35 });
    const l = linha(a, b, c);
    expect(trechoNoVideo(l, "c1")).toEqual({ de: 0, ate: 5 });
    expect(trechoNoVideo(l, "c3")).toEqual({ de: 5, ate: 11 });
    expect(trechoNoVideo(l, "c2")).toBeNull();
    // com a cena 2 gerando, o resumo diz quantas das pedidas já estão prontas
    expect(resumoDoVideo(l)).toBe("Cenas prontas: 2 de 3 · 0:11 · US$ 1,14 até aqui");
    // o vídeo parou: a que andava não conta mais
    expect(resumoDoVideo(l, null, "failed")).toBe("2 cenas · 0:11 · US$ 1,14 até aqui");
    expect(resumoDoVideo(linha(b))).toBeNull();
    expect(resumoDoVideo(linha(cena({ estado: "pronta", custo_usd: null })))).toBe("1 cena · 0:05");
  });

  it("o resumo conta o que já foi gasto, com o refeito e o que saiu do vídeo (custoGasto)", () => {
    const antiga = cena({ id: "c1", estado: "pronta", custo_usd: 0.3, clipe: "c1/t1.mp4" });
    const atual = cena({
      id: "c1",
      estado: "pronta",
      custo_usd: 0.5,
      clipe: "c1/t2/clipe.mp4",
      versoes: [antiga],
    } as Partial<CenaDaLinha>);
    const apagada = cena({ id: "c2", estado: "pronta", custo_usd: 0.2, clipe: "c2/clipe.mp4" });
    const l = { ...linha(atual, apagada), ordem: ["c1"] };
    expect(resumoDoVideo(l)).toBe("1 cena · 0:05 · US$ 1,00 até aqui");
  });
});

describe("formulário da cena", () => {
  it("acerta a duração ao modelo: a mesma, a mais próxima que cabe a fala ou a maior", () => {
    expect(duracaoQueCabe([4, 6, 8], 6, 0)).toBe(6);
    expect(duracaoQueCabe([4, 6, 8], 5, 0)).toBe(6);
    expect(duracaoQueCabe([4, 6, 8], 5, 7)).toBe(8);
    expect(duracaoQueCabe([5], 8, 0)).toBe(5);
    expect(duracaoQueCabe([5], 5, 8)).toBe(5);
    expect(duracaoQueCabe([3, 5, 10], 4, 0)).toBe(5);
    expect(duracaoQueCabe([], 5, 0)).toBe(5);
  });

  it("troca o modelo do pedido e leva a duração para uma que ele faz", () => {
    const veo = modelo({ id: "veo", duracoes: [4, 6, 8] });
    const novo = pedidoParaModelo(pedido({ seg: 5 }), veo);
    expect(novo.modelo_id).toBe("veo");
    expect(novo.seg).toBe(6);
  });

  it("marca de início o primário se ele serve, senão o primeiro que serve", () => {
    const kling = modelo({ id: "kling" });
    const seedance = modelo({ id: "seedance", aceita_pessoas: false });
    const desligado = modelo({ id: "cinema", provedor: "higgsfield", conectado: false });
    const base = pedido({ pedido: "", pessoas: true });
    const ctx = { formato: V, numero: 1 };
    expect(modeloInicial([kling, seedance], "kling", base, ctx)?.id).toBe("kling");
    expect(modeloInicial([kling, seedance], "seedance", base, ctx)?.id).toBe("kling");
    expect(modeloInicial([seedance, kling], "seedance", { ...base, pessoas: false }, ctx)?.id).toBe(
      "seedance",
    );
    expect(modeloInicial([desligado], "cinema", base, ctx)?.id).toBe("cinema");
    expect(modeloInicial([], null, base, ctx)).toBeNull();
  });

  it("a trava do modelo não depende do texto ainda vazio", () => {
    const ctx = { formato: V, numero: 1 };
    expect(impedimentoDoModelo(pedido({ pedido: "" }), modelo({ id: "kling" }), ctx)).toBeNull();
    expect(
      impedimentoDoModelo(pedido({ pedido: "" }), modelo({ id: "x", conectado: false }), ctx)
        ?.codigo,
    ).toBe("sem_conexao");
  });

  it("separa os modelos que servem dos que não servem, com o motivo", () => {
    const kling = modelo({ id: "kling" });
    const veo = modelo({ id: "veo", duracoes: [4, 6, 8] });
    const seedance = modelo({ id: "seedance", aceita_pessoas: false });
    const { servem, naoServem } = separarModelos(
      [veo, seedance, kling],
      pedido({ seg: 5, pessoas: true }),
      { formato: V, numero: 1 },
      "kling",
    );
    expect(servem.map((m) => m.id)).toEqual(["kling"]);
    expect(naoServem.map((x) => [x.modelo.id, x.motivo.codigo])).toEqual([
      ["veo", "duracao_nao_aceita"],
      ["seedance", "recusa_pessoas"],
    ]);
    expect(naoServem[0].motivo.conserto?.muda).toEqual({ seg: 6 });
  });

  it("oferece outro modelo quando a fala não cabe: o primário se servir, senão o mais barato", () => {
    const falaLonga =
      "Garanta o seu na nossa loja, com frete para todo o Brasil e troca em trinta dias.";
    const ctx = { formato: V, numero: 1 };
    const luma = modelo({ id: "luma", nome: "Luma Ray 3.2", duracoes: [5], usd_por_segundo: 0.06 });
    const wan = modelo({ id: "wan", nome: "Wan 3", usd_por_segundo: 0.07 });
    const kling = modelo({ id: "kling", nome: "Kling 4.0", usd_por_segundo: 0.157 });
    const veo = modelo({ id: "veo", nome: "Veo 3.1", duracoes: [4, 6, 8], usd_por_segundo: 0.2 });
    const p = pedido({ modelo_id: "luma", seg: 5, fala: falaLonga });

    // o Luma só faz 5 s e a fala tem 8 s: o mais barato que faz 8 s
    expect(trocaParaAFala(p, [luma, kling, wan, veo], luma, ctx, null)).toEqual({
      modelo: wan,
      seg: 8,
      rotulo: "Trocar para Wan 3 com 8 s",
    });
    // o primário ganha quando serve
    expect(trocaParaAFala(p, [luma, kling, wan, veo], luma, ctx, "kling")?.modelo.id).toBe("kling");
    // fala maior que a cena num modelo que faz a duração: também oferece outro
    const curta = pedido({ modelo_id: "kling", seg: 5, fala: falaLonga });
    expect(trocaParaAFala(curta, [kling, wan], kling, ctx, "kling")?.rotulo).toBe(
      "Trocar para Wan 3 com 8 s",
    );
    // quem não serve à cena (gente num modelo que recusa) fica de fora
    const seedance = modelo({ id: "seedance", aceita_pessoas: false, usd_por_segundo: 0.01 });
    expect(trocaParaAFala(p, [luma, seedance, wan], luma, ctx, null)?.modelo.id).toBe("wan");
    // nenhum serve, ou a trava não é da fala
    expect(trocaParaAFala(p, [luma], luma, ctx, null)).toBeNull();
    expect(
      trocaParaAFala(pedido({ modelo_id: "kling" }), [kling, wan], kling, ctx, null),
    ).toBeNull();
  });

  it("resume a cena e a fala como a pessoa lê", () => {
    expect(resumoDaCena(pedido({ seg: 5 }), V, 1)).toBe(
      "vertical 9:16 · começa só do texto · 5 s · com gente · sem narração",
    );
    expect(resumoDaCena(pedido({ inicio: "imagem", fala: "Oi", pessoas: false }), H, 1)).toBe(
      "horizontal 16:9 · começa de uma imagem · 5 s · sem gente · com narração",
    );
    expect(dicaDaFala("", 5)).toBe(
      "Escreva o que a voz diz: a tela mostra quanto tempo a fala tem e se cabe na cena.",
    );
    // sem a lista de durações do modelo (ainda carregando), não sugere o que não sabe se existe
    expect(dicaDaFala("Adeus, almofadas destruídas.", 5)).toBe(
      "A fala dura cerca de 2 s e a cena tem 5 s: sobram 3 s sem voz. Escreva mais para preencher a cena.",
    );
    // o modelo não tem duração menor em que a fala caiba: não sugere cena mais curta
    expect(dicaDaFala("Adeus, almofadas destruídas.", 5, [5, 10])).toBe(
      "A fala dura cerca de 2 s e a cena tem 5 s: sobram 3 s sem voz. Escreva mais para preencher a cena.",
    );
    expect(dicaDaFala("Adeus, almofadas destruídas.", 5, [3, 5, 10])).toBe(
      "A fala dura cerca de 2 s e a cena tem 5 s: sobram 3 s sem voz. Escreva mais ou escolha uma cena mais curta.",
    );
    expect(dicaDaFala("Adeus, almofadas destruídas.", 3)).toBe(
      "Cerca de 2 s de fala. Cabe nos 3 s da cena.",
    );
    expect(
      dicaDaFala(
        "Garanta o seu na nossa loja, com frete para todo o Brasil e troca em trinta dias.",
        5,
      ),
    ).toBe("Cerca de 8 s de fala: não cabe nos 5 s da cena.");
  });

  it("diz o que falta para o Gerar ligar", () => {
    const m = modelo({ id: "kling" });
    const sem = { enviandoImagem: false };
    expect(faltaParaGerar(pedido(), null, sem)).toBe("Escolha o modelo da cena.");
    expect(faltaParaGerar(pedido({ pedido: " " }), m, sem)).toBe("Escreva o que a cena conta.");
    expect(faltaParaGerar(pedido({ inicio: "imagem" }), m, sem)).toBe(
      "Escolha a imagem do começo da cena.",
    );
    expect(faltaParaGerar(pedido({ inicio: "imagem" }), m, { enviandoImagem: true })).toBe(
      "Espere a imagem terminar de subir.",
    );
    expect(faltaParaGerar(pedido(), m, sem)).toBeNull();
    // "Com narração" exige a fala; "Sem narração" (ou sem a escolha) deixa a fala livre
    expect(faltaParaGerar(pedido(), m, { ...sem, narracao: true })).toBe(
      "Escreva o que a narração diz, ou marque Sem narração.",
    );
    expect(faltaParaGerar(pedido({ fala: "Oi." }), m, { ...sem, narracao: true })).toBeNull();
    expect(faltaParaGerar(pedido({ fala: "  " }), m, { ...sem, narracao: true })).toBe(
      FALTA_A_NARRACAO,
    );
    expect(faltaParaGerar(pedido(), m, { ...sem, narracao: false })).toBeNull();
    // o texto da cena vem antes da fala
    expect(faltaParaGerar(pedido({ pedido: "" }), m, { ...sem, narracao: true })).toBe(
      "Escreva o que a cena conta.",
    );
  });

  it("abre com narração na cena nova e como a cena é ao refazer", () => {
    expect(narracaoInicial("nova", null)).toBe(true);
    expect(narracaoInicial("nova", pedido({ fala: "" }))).toBe(true);
    expect(narracaoInicial("refazer", pedido({ fala: "" }))).toBe(false);
    expect(narracaoInicial("melhorar", pedido({ fala: "   " }))).toBe(false);
    expect(narracaoInicial("refazer", pedido({ fala: "Oi." }))).toBe(true);
    expect(narracaoInicial("refazer", null)).toBe(true);
    // o próximo passo para quem quer som: a trilha vem na edição pelo Claude
    expect(SEM_NARRACAO).toBe(
      "A cena sai sem voz, sem o som do modelo e sem legenda. Quer trilha? Peça ao seu Claude na edição do vídeo pronto.",
    );
  });

  it("a cena nova depois da primeira herda a narração da anterior", () => {
    expect(narracaoInicial("nova", null, { anterior: { fala: "Oi, tudo bem?" } })).toBe(true);
    expect(narracaoInicial("nova", null, { anterior: { fala: "" } })).toBe(false);
    expect(narracaoInicial("nova", null, { anterior: { fala: "   " } })).toBe(false);
    // o vídeo original enviado não é escolha de narração: Com narração
    expect(narracaoInicial("nova", null, { anterior: { fala: "", tipo: "original" } })).toBe(true);
    // sem a conta conectada, Sem narração mesmo com a anterior narrada
    expect(narracaoInicial("nova", null, { anterior: { fala: "Oi." }, semConexao: true })).toBe(
      false,
    );
    // refazer segue a própria cena, não a anterior
    expect(narracaoInicial("refazer", pedido({ fala: "" }), { anterior: { fala: "Oi." } })).toBe(
      false,
    );
  });

  it("sem a conta da narração conectada, a cena nova abre em Sem narração", () => {
    expect(narracaoInicial("nova", null, { semConexao: true })).toBe(false);
    expect(narracaoInicial("nova", null, { semConexao: false })).toBe(true);
    // a cena que já existe abre como ela é, com ou sem a conta
    expect(narracaoInicial("refazer", pedido({ fala: "Oi." }), { semConexao: true })).toBe(true);
  });

  it("a narração sem conta conectada: a conta certa, só quando se sabe, e o que fazer", () => {
    // a voz da marca na HeyGen narra pela HeyGen; o resto, pela ElevenLabs
    expect(contaDaNarracao("HeyGen")).toEqual({
      id: "heygen",
      nome: "HeyGen",
      chave: "HEYGEN_API_KEY",
    });
    expect(contaDaNarracao("ElevenLabs").chave).toBe("ELEVEN_API_KEY");
    expect(narracaoSemConexao("ElevenLabs", [])?.id).toBe("elevenlabs");
    expect(narracaoSemConexao("ElevenLabs", ["ELEVEN_API_KEY"])).toBeNull();
    // HeyGen conectada e ElevenLabs não: a voz da HeyGen não depende da ElevenLabs
    expect(narracaoSemConexao("HeyGen", ["HEYGEN_API_KEY"])).toBeNull();
    expect(narracaoSemConexao("HeyGen", ["ELEVEN_API_KEY"])?.id).toBe("heygen");
    // a lista de chaves não chegou (carregando, falhou): não afirma nada
    expect(narracaoSemConexao("ElevenLabs", null)).toBeNull();
    expect(narracaoSemConexao("ElevenLabs", undefined)).toBeNull();
    const eleven = contaDaNarracao("ElevenLabs");
    expect(avisoDaNarracaoSemConexao(eleven)).toBe(
      "A narração usa a ElevenLabs, que ainda não está conectada.",
    );
    expect(faltaDaNarracaoSemConexao(eleven, true)).toBe(
      "Conecte a ElevenLabs ou marque Sem narração.",
    );
    expect(faltaDaNarracaoSemConexao(eleven, false)).toBe(
      "Peça a um administrador para conectar a ElevenLabs, ou marque Sem narração.",
    );
  });

  it("o Gerar espera a conta da narração com Com narração marcado; Sem narração não", () => {
    const m = modelo({ id: "kling" });
    const semConexao = "Conecte a ElevenLabs ou marque Sem narração.";
    const base = { enviandoImagem: false, semConexao };
    expect(faltaParaGerar(pedido({ fala: "Oi." }), m, { ...base, narracao: true })).toBe(
      semConexao,
    );
    // antes da fala vazia: escrever não resolve
    expect(faltaParaGerar(pedido(), m, { ...base, narracao: true })).toBe(semConexao);
    expect(faltaParaGerar(pedido(), m, { ...base, narracao: false })).toBeNull();
    // o texto da cena vem antes
    expect(faltaParaGerar(pedido({ pedido: "" }), m, { ...base, narracao: true })).toBe(
      "Escreva o que a cena conta.",
    );
  });

  it("a linha de custo só cita a narração quando há fala", () => {
    const m = { nome: "Kling 4.0" };
    expect(linhaDaEstimativa(pedido({ fala: "" }), m, "Replicate", "ElevenLabs")).not.toContain(
      "narração",
    );
    expect(linhaDaEstimativa(pedido({ fala: "Oi." }), m, "Replicate", "ElevenLabs")).toContain(
      "a narração, na sua ElevenLabs",
    );
  });

  it("guarda o pedido da cena para refazer", () => {
    const c = cena({ inicio: "imagem", inicio_path: "director/uploads/a.jpg", fala: "Oi." });
    expect(pedidoDaCena(c, V)).toEqual({
      modelo_id: "kling",
      pedido: c.pedido,
      seg: 5,
      resolucao: "720p",
      inicio: "imagem",
      inicio_path: "director/uploads/a.jpg",
      imagem_formato: V,
      fala: "Oi.",
      legenda: true,
      pessoas: true,
    });
    expect(pedidoDaCena(cena(), V).imagem_formato).toBeNull();
  });

  it("refazer herda o plano da referência que a cena usou; sem plano, o pedido não leva o campo", () => {
    expect(pedidoDaCena(cena({ plano_da_referencia: 2 }), V).plano_da_referencia).toBe(2);
    expect(pedidoDaCena(cena({ plano_da_referencia: 0 }), V).plano_da_referencia).toBe(0);
    expect("plano_da_referencia" in pedidoDaCena(cena(), V)).toBe(false);
  });

  it("lê a referência de estilo guardada no vídeo, com o estilo pela lista fechada", () => {
    const estilo = {
      versao: 1,
      duracao_s: 7,
      ritmo: "cortes_calmos",
      planos: [
        { inicio_s: 0, fim_s: 3, enquadramento: "plano_fechado", camera: "na_mao", luz: null },
        { inicio_s: 3, fim_s: 7, enquadramento: null, camera: "voa", luz: "estudio" },
      ],
    };
    const leitura = { por: null, usd: 0, modelo: "gemini", lido_em: "2026-11-17T10:00:00.000Z" };
    const r = referenciaDoVideo({
      config: {
        referencia: {
          url: "https://x.com/v.mp4",
          plataforma: "link",
          autor: null,
          estilo,
          leitura,
        },
      },
    });
    expect(r?.url).toBe("https://x.com/v.mp4");
    expect(r?.leitura).toEqual(leitura);
    expect(r?.estilo.planos).toHaveLength(2);
    // valor fora da lista não passa
    expect(r?.estilo.planos[1].camera).toBeNull();
    for (const config of [
      null,
      {},
      { referencia: null },
      { referencia: { estilo: { planos: [] } } },
    ]) {
      expect(referenciaDoVideo({ config })).toBeNull();
    }
    expect(referenciaDoVideo(null)).toBeNull();
  });

  it("classifica a imagem: vertical, horizontal ou fora dos dois", () => {
    expect(formatoDaImagem(1080, 1920)).toBe(V);
    expect(formatoDaImagem(720, 1280)).toBe(V);
    expect(formatoDaImagem(1920, 1080)).toBe(H);
    expect(formatoDaImagem(1000, 1000)).toBe("outro");
    expect(formatoDaImagem(3024, 4032)).toBe("outro");
    expect(formatoDaImagem(0, 100)).toBeNull();
  });
});

// ── lote 2 ──────────────────────────────────────────────────────────────────

describe("escolha do modelo (lote 2)", () => {
  const ctx1 = { formato: V, numero: 1 };
  const ctx2 = { formato: V, numero: 2 };
  const kling = modelo({ id: KLING_4, nome: "Kling 4.0", usd_por_segundo: 0.157 });
  const wan = modelo({ id: WAN_3, nome: "Wan 3", usd_por_segundo: 0.07 });
  const luma = modelo({
    id: "luma/ray-3.2",
    nome: "Luma Ray 3.2",
    duracoes: [5],
    usd_por_segundo: 0.06,
  });
  const veo = modelo({
    id: "google/veo-3.1",
    nome: "Veo 3.1",
    duracoes: [4, 6, 8],
    usd_por_segundo: 0.2,
  });
  const seedance = modelo({
    id: "bytedance/seedance-2.0",
    nome: "Seedance 2.0",
    aceita_pessoas: false,
    usd_por_segundo: 0.14,
  });
  const kling3 = modelo({
    id: "kwaivgi/kling-v3-video",
    nome: "Kling 3.0",
    usd_por_segundo: 0.224,
  });
  const cinema = modelo({
    id: "cinema_studio_4_0",
    nome: "Cinema Studio 4.0",
    provedor: "higgsfield",
    aceita_imagem: false,
    usd_por_segundo: null,
  });
  const todos = [kling, wan, luma, veo, seedance, kling3, cinema];

  it("tem texto de tela por modelo, e só Kling 4.0 e Wan 3 como testados por nós", () => {
    expect(textoDoModelo(KLING_4)?.prova).toBe("medimos");
    expect(textoDoModelo(WAN_3)?.tempo).toMatch(/medimos/);
    const medidos = Object.entries(TEXTOS_DOS_MODELOS).filter(([, t]) => t.prova === "medimos");
    expect(medidos.map(([id]) => id).sort()).toEqual([WAN_3, KLING_4].sort());
    expect(
      Object.entries(TEXTOS_DOS_MODELOS)
        .filter(([, t]) => t.tempo)
        .map(([id]) => id)
        .sort(),
    ).toEqual([WAN_3, KLING_4].sort());
    expect(textoDoModelo("dono/sem-texto")).toBeNull();
    expect(cortesNaTela(KLING_4)).toBe("até 4 cortes na cena");
    expect(cortesNaTela("luma/ray-3.2")).toBe("uma tomada, sem corte");
    expect(cortesNaTela("dono/sem-texto")).toBeNull();
  });

  it("a primeira cena não oferece continuar igual à anterior", () => {
    expect(intencoesDaCena(1).map((i) => i.valor)).toEqual(["barato", "cortes", "tomada"]);
    expect(intencoesDaCena(2).map((i) => i.valor)).toEqual(["igual", "barato", "cortes", "tomada"]);
  });

  it("recomenda o Kling 4.0 por padrão, com o motivo do começo", () => {
    expect(recomendar(todos, pedido({ seg: 5 }), ctx1, "igual")).toEqual({
      modelo: kling,
      motivo: "No nosso teste manteve a mesma pessoa e o mesmo lugar de um corte para o outro.",
    });
    expect(recomendar(todos, pedido({ seg: 5, inicio: "anterior" }), ctx2, "igual")?.motivo).toBe(
      "Parte do quadro e mantém a mesma pessoa e o mesmo lugar: foi o que vimos no nosso teste.",
    );
  });

  it("gastar menos: o mais barato que serve, dizendo quando não foi testado", () => {
    expect(recomendar(todos, pedido({ seg: 5 }), ctx1, "barato")).toEqual({
      modelo: luma,
      motivo:
        "Menor preço para 5 s. Ainda não testamos este modelo; o Wan 3, que testamos, sai por US$ 0,35.",
    });
    // com 6 s o Luma não serve: o Wan 3, testado, é o mais barato
    expect(recomendar(todos, pedido({ seg: 6 }), ctx1, "barato")).toEqual({
      modelo: wan,
      motivo: "Menor preço para 6 s. No nosso teste fez a ação pedida.",
    });
  });

  it("vários cortes ou uma tomada só, pelo que medimos", () => {
    expect(recomendar(todos, pedido(), ctx1, "cortes")?.modelo).toBe(kling);
    expect(recomendar(todos, pedido(), ctx1, "tomada")?.modelo).toBe(wan);
    // sem os medidos, a origem é o fabricante
    expect(recomendar([veo, kling3], pedido({ seg: 6 }), ctx1, "cortes")).toEqual({
      modelo: veo,
      motivo: "Aceita vários cortes numa cena, segundo o fabricante.",
    });
    expect(recomendar([veo, kling3], pedido({ seg: 6 }), ctx1, "tomada")).toEqual({
      modelo: kling3,
      motivo: "Faz uma tomada contínua por cena, segundo o fabricante.",
    });
  });

  it("fala maior que a cena: cada modelo é avaliado na menor duração dele que cabe a fala", () => {
    const falaLonga =
      "Garanta o seu na nossa loja, com frete para todo o Brasil e troca em trinta dias.";
    const p = pedido({ seg: 5, fala: falaLonga });
    // 8 s de fala numa cena de 5 s: o Kling serve com 8 s (a trava é do formulário)
    expect(segParaAvaliar(p, kling)).toBe(8);
    expect(segParaAvaliar(p, veo)).toBe(8);
    expect(segParaAvaliar(pedido({ seg: 6 }), veo)).toBe(6);
    expect(recomendar(todos, p, ctx1, "igual")?.modelo).toBe(kling);
    // o Luma (só 5 s) não cabe a fala: nunca é o recomendado, mesmo pedindo o mais barato
    expect(recomendar(todos, p, ctx1, "barato")).toEqual({
      modelo: wan,
      motivo: "Menor preço para 8 s. No nosso teste fez a ação pedida.",
    });
    const lista = ordenar(todos, p, ctx1, "igual", kling.id);
    expect(lista.servem.map((m) => m.nome)).toContain("Veo 3.1");
    expect(lista.naoServem.map((x) => [x.modelo.nome, x.motivo.codigo])).toEqual([
      ["Luma Ray 3.2", "fala_maior_que_o_modelo"],
      ["Seedance 2.0", "recusa_pessoas"],
    ]);
  });

  it("sem conexão, gente num modelo que recusa e começo que o modelo não faz ficam de fora", () => {
    const desligado = { ...kling, conectado: false };
    expect(recomendar([desligado, wan], pedido(), ctx1, "igual")?.modelo).toBe(wan);
    expect(recomendar([seedance], pedido({ pessoas: true }), ctx1, "igual")).toBeNull();
    expect(recomendar([seedance], pedido({ pessoas: false }), ctx1, "igual")).toEqual({
      modelo: seedance,
      motivo: "Serve a esta cena, segundo o fabricante.",
    });
    expect(recomendar([cinema], pedido({ inicio: "anterior" }), ctx2, "igual")).toBeNull();
  });

  it("ordena a janela pela intenção, com o recomendado primeiro", () => {
    const p = pedido({ seg: 5 });
    const barato = ordenar(todos, p, ctx1, "barato", luma.id);
    expect(barato.servem.map((m) => m.nome)).toEqual([
      "Luma Ray 3.2",
      "Wan 3",
      "Kling 4.0",
      "Kling 3.0",
      "Cinema Studio 4.0",
    ]);
    expect(barato.naoServem.map((x) => [x.modelo.nome, x.motivo.codigo])).toEqual([
      ["Veo 3.1", "duracao_nao_aceita"],
      ["Seedance 2.0", "recusa_pessoas"],
    ]);
    const igual = ordenar(todos, p, ctx1, "igual", kling.id);
    // o recomendado primeiro; depois os medidos; depois pelo preço
    expect(igual.servem.map((m) => m.nome)).toEqual([
      "Kling 4.0",
      "Wan 3",
      "Luma Ray 3.2",
      "Kling 3.0",
      "Cinema Studio 4.0",
    ]);
    const tomada = ordenar(todos, p, ctx1, "tomada", wan.id);
    expect(tomada.servem[0]).toBe(wan);
    expect(tomada.servem.slice(1, 3).map((m) => m.nome)).toEqual(["Luma Ray 3.2", "Kling 3.0"]);
  });
});

describe("fila, junção e limites (lote 2)", () => {
  const LIMITES = { cenas: 10, segundos: 90 };
  const c = (id: string, parcial: Partial<CenaDaLinha> = {}) => cena({ id, ...parcial });

  it("uma cena anda por vez: a da fila espera a que está gerando", () => {
    const l = linha(
      c("c1", { estado: "pronta" }),
      c("c2", { estado: "gerando" }),
      c("c3", { estado: "fila" }),
      c("c4", { estado: "fila" }),
    );
    expect(cenaQueAnda(l)?.id).toBe("c2");
    expect(esperaPor(l, "c3")).toBe(2);
    // a cena 4 espera a que vem logo antes dela na fila, não a que gera agora
    expect(esperaPor(l, "c4")).toBe(3);
    expect(esperaPor(l, "c2")).toBeNull();
    expect(numeroDaCena(l, "c4")).toBe(4);
    // a primeira da fila é a próxima a andar: não espera ninguém
    const so = linha(c("c1", { estado: "pronta" }), c("c2", { estado: "fila" }));
    expect(esperaPor(so, "c2")).toBeNull();
    expect(cenasNaOrdem(null)).toEqual([]);
  });

  it("lê a junção pelos campos do servidor, num lugar só", () => {
    const l = {
      ...linha(c("c1")),
      juncao: { pendente: { id: "p1", desde: "x" }, de: ["c1", "c2"], desde: "t", n: 2 },
    } as unknown as LinhaDoTempo;
    expect(juncaoDaLinha(l)).toEqual({ pendente: true, de: ["c1", "c2"], desde: "t", erro: null });
    expect(juncaoDaLinha(linha(c("c1")))).toBeNull();
  });

  it("decide o arquivo do vídeo inteiro: em dia, esperando a fila, juntando ou falhou", () => {
    const duas = [
      c("c1", { estado: "pronta", pronta: "p1.mp4" }),
      c("c2", { estado: "pronta", pronta: "p2.mp4" }),
    ];
    const emDia = {
      ...linha(...duas),
      final: { path: "final-2.mp4", de: ["c1", "c2"], em: "t" },
    } as LinhaDoTempo;
    expect(arquivoDoVideo(emDia, "done")).toEqual({
      estado: "em_dia",
      path: "final-2.mp4",
      erro: null,
      esperaCena: null,
    });
    // uma cena pronta: o arquivo é a própria cena
    expect(arquivoDoVideo(linha(duas[0]), "done").path).toBe("p1.mp4");
    // o arquivo é de antes da cena 2
    const velho = {
      ...linha(...duas),
      final: { path: "c1.mp4", de: ["c1"], em: "t" },
    } as LinhaDoTempo;
    expect(arquivoDoVideo(velho, "videos").estado).toBe("juntando");
    const comFila = {
      ...linha(...duas, c("c3", { estado: "gerando" })),
      final: { path: "c1.mp4", de: ["c1"], em: "t" },
    } as LinhaDoTempo;
    expect(arquivoDoVideo(comFila, "videos")).toEqual({
      estado: "esperando",
      path: null,
      erro: null,
      esperaCena: 3,
    });
    const juntando = {
      ...comFila,
      juncao: { pendente: { id: "p", desde: "t" }, de: ["c1", "c2"], desde: "t", n: 2 },
    } as unknown as LinhaDoTempo;
    expect(arquivoDoVideo(juntando, "videos").estado).toBe("juntando");
    const falhou = {
      ...velho,
      juncao: { pendente: null, de: ["c1", "c2"], desde: "t", n: 2, erro: "O utilitário recusou." },
    } as unknown as LinhaDoTempo;
    expect(arquivoDoVideo(falhou, "done")).toEqual({
      estado: "falhou",
      path: null,
      erro: "O utilitário recusou.",
      esperaCena: null,
    });
    // parou sem juntar e sem erro gravado: a tela oferece juntar de novo
    expect(arquivoDoVideo(velho, "done").estado).toBe("falhou");
    expect(arquivoDoVideo(linha(c("c1", { estado: "gerando" })), "videos").estado).toBe(
      "sem_cenas",
    );
  });

  it("trava o + com o motivo ao chegar em 10 cenas ou 1:30", () => {
    const dez = linha(
      ...Array.from({ length: 10 }, (_, i) => c(`c${i + 1}`, { estado: "pronta", seg: 3 })),
    );
    expect(travaDoMais(dez, LIMITES)).toBe("Este vídeo já tem 10 cenas.");
    const longo = linha(
      ...Array.from({ length: 6 }, (_, i) => c(`c${i + 1}`, { estado: "pronta", seg: 15 })),
    );
    expect(travaDoMais(longo, LIMITES)).toBe("Este vídeo já tem 1:30.");
    // a cena que falhou conta no número (ocupa o lugar até ser refeita), não no tempo
    const comFalha = linha(
      c("c1", { estado: "pronta", seg: 15 }),
      c("c2", { estado: "falhou", seg: 15 }),
    );
    expect(segundosUsados(comFalha)).toBe(15);
    expect(segundosLivres(comFalha, LIMITES)).toBe(75);
    expect(travaDoMais(comFalha, LIMITES)).toBeNull();
    expect(travaDoMais(null, LIMITES)).toBeNull();
  });

  it("a cena refeita devolve os segundos dela quando ainda contava", () => {
    const l = linha(
      c("c1", { estado: "pronta", seg: 15 }),
      c("c2", { estado: "falhou", seg: 10 }),
      c("c3", { estado: "gerando", seg: 12 }),
    );
    expect(segundosLivresParaRefazer(l, "c2", LIMITES)).toBe(63);
    // a que parou andando (vídeo parado) devolve os 12 s dela
    expect(segundosLivresParaRefazer(l, "c3", LIMITES)).toBe(75);
  });

  it("a cena nova não passa do tempo do vídeo: diz quanto cabe e oferece a duração", () => {
    expect(travaDoTempoTotal(5, 10, [3, 5, 8, 10], LIMITES)).toBeNull();
    expect(travaDoTempoTotal(10, 6, [3, 5, 8, 10], LIMITES)).toEqual({
      codigo: "passa_do_tempo_do_video",
      motivo: "Com esta cena o vídeo passaria de 1:30. Cabem mais 6 s.",
      conserto: { rotulo: "Usar com 5 s", muda: { seg: 5 } },
    });
    expect(travaDoTempoTotal(5, 2, [5], LIMITES)?.conserto).toBeUndefined();
  });

  it("começar do fim da anterior que não saiu é travado antes de gastar", () => {
    expect(
      travaDoComeco({ inicio: "anterior" }, c("c1", { estado: "falhou" }), 1)?.conserto,
    ).toEqual({
      rotulo: "Usar só do texto",
      muda: { inicio: "texto" },
    });
    expect(travaDoComeco({ inicio: "anterior" }, c("c1", { estado: "gerando" }), 1)).toBeNull();
    expect(travaDoComeco({ inicio: "texto" }, c("c1", { estado: "falhou" }), 1)).toBeNull();
  });

  it("a cena 2 em diante começa do fim da anterior", () => {
    expect(pedidoDaProxima(1, { legenda: true, resolucao: "720p" }).inicio).toBe("texto");
    expect(pedidoDaProxima(2, { legenda: false, resolucao: "720p" })).toMatchObject({
      inicio: "anterior",
      legenda: false,
    });
  });

  it("a ideia que veio de outra tela entra inteira como o texto da cena", () => {
    const base = { legenda: true, resolucao: "720p" };
    expect(pedidoDaProxima(1, base, "Uma mulher destrava a bike.").pedido).toBe(
      "Uma mulher destrava a bike.",
    );
    // nada é cortado: o limite do modelo aparece no contador e trava o Gerar
    const longa = "palavra ".repeat(900);
    expect(pedidoDaProxima(1, base, longa).pedido).toBe(longa);
    expect(pedidoDaProxima(1, base, "   ").pedido).toBe("");
    expect(pedidoDaProxima(1, base, null).pedido).toBe("");
  });
});

// ── lote 3 ──────────────────────────────────────────────────────────────────

describe("mexer nas cenas (fatia 3)", () => {
  // campos novos do servidor (em_uso, tipo, inicio_de…) entram como dados soltos
  const c = (id: string, parcial: Record<string, unknown> = {}) =>
    cena({ id, ...parcial } as unknown as Partial<CenaDaLinha>);
  const emUso = {
    pronta: "director/j/linha/c2/pronta.mp4",
    ultimo_quadro: "director/j/linha/c2/fim.png",
    seg: 5,
    modelo: { id: KLING_4, provedor: "replicate" },
    pedido: "A versão de antes.",
    fala: "",
  };

  it("lê a versão em uso e sabe quando a cena está sendo refeita", () => {
    const refazendo = c("c2", { estado: "gerando", seg: 8, em_uso: emUso });
    expect(emUsoDaCena(refazendo)).toEqual({
      pronta: emUso.pronta,
      ultimo_quadro: emUso.ultimo_quadro,
      seg: 5,
      modelo: KLING_4,
      pedido: "A versão de antes.",
      fala: "",
    });
    expect(estaRefazendo(refazendo)).toBe(true);
    // a nova não saiu: a cena volta pronta (a versão em uso), sem refazer
    expect(estaRefazendo(c("c2", { estado: "pronta", em_uso: emUso }))).toBe(false);
    expect(estaRefazendo(c("c2", { estado: "gerando" }))).toBe(false);
    expect(emUsoDaCena(c("c2"))).toBeNull();
    expect(situacaoNoTrilho(refazendo, "videos")).toEqual({
      estado: "gerando",
      rotulo: "Refazendo",
    });
  });

  it("a cena sendo refeita continua no vídeo com a versão em uso", () => {
    const l = {
      ...linha(
        c("c1", { estado: "pronta", seg: 5, pronta: "p1.mp4" }),
        c("c2", { estado: "gerando", seg: 8, em_uso: emUso }),
      ),
      final: { path: "final-2.mp4", de: ["c1", "c2"], em: "t" },
    } as LinhaDoTempo;
    expect(cenasNoVideo(l)).toEqual([
      { id: "c1", numero: 1, path: "p1.mp4", seg: 5 },
      { id: "c2", numero: 2, path: emUso.pronta, seg: 5 },
    ]);
    expect(trechoNoVideo(l, "c2")).toEqual({ de: 5, ate: 10 });
    // o arquivo de antes continua em dia enquanto a nova não chega
    expect(arquivoDoVideo(l, "videos")).toMatchObject({ estado: "em_dia", path: "final-2.mp4" });
    expect(resumoDoVideo(l)).toBe("2 cenas · 0:10 · US$ 0,79 até aqui");
  });

  it("lista só as versões prontas, com a posição em versoes", () => {
    const v1 = c("c2", { estado: "pronta", pronta: "t1.mp4" });
    const v2 = c("c2", { estado: "falhou" });
    const v3 = c("c2", { estado: "pronta", pronta: "t3.mp4" });
    expect(versoesProntas(c("c2", { versoes: [v1, v2, v3] })).map((x) => x.indice)).toEqual([0, 2]);
    expect(versoesProntas(c("c2"))).toEqual([]);
  });

  it("a cena original não aceita refazer; a que já refaz também não", () => {
    const original = c("c1", { tipo: "original", bloqueada: true, estado: "pronta" });
    expect(ehCenaOriginal(original)).toBe(true);
    expect(cenaBloqueada(original)).toBe(true);
    expect(podeRefazer(original)).toEqual({
      pode: false,
      motivo: "O vídeo original veio pronto e não tem cenas separadas: não dá para refazer.",
    });
    expect(podeRefazer(c("c2", { estado: "gerando", em_uso: emUso }))).toEqual({
      pode: false,
      motivo: "A cena já está sendo refeita.",
    });
    expect(podeRefazer(c("c3", { estado: "pronta" }))).toEqual({ pode: true });
  });

  it("sabe quando o vídeo original está sendo preparado", () => {
    const preparando = c("c1", {
      tipo: "original",
      estado: "finalizando",
      // passo novo do servidor (fatia 2b), ainda fora do tipo da cena
      pendente: { passo: "adotar", id: "p", desde: "t" } as unknown as CenaDaLinha["pendente"],
    });
    expect(preparandoOriginal(preparando)).toBe(true);
    expect(situacaoNoTrilho(preparando, "videos").rotulo).toBe("Preparando");
    expect(
      preparandoOriginal(c("c1", { tipo: "original", estado: "pronta", pronta: "o.mp4" })),
    ).toBe(false);
    expect(preparandoOriginal(c("c2", { estado: "gerando" }))).toBe(false);
  });

  it("move a cena um lugar e solta a arrastada no lugar da outra", () => {
    const ordem = ["c1", "c2", "c3", "c4"];
    expect(moverNaOrdem(ordem, "c2", -1)).toEqual(["c2", "c1", "c3", "c4"]);
    expect(moverNaOrdem(ordem, "c2", 1)).toEqual(["c1", "c3", "c2", "c4"]);
    expect(moverNaOrdem(ordem, "c1", -1)).toBeNull();
    expect(moverNaOrdem(ordem, "c4", 1)).toBeNull();
    expect(soltarNaOrdem(ordem, "c4", "c2")).toEqual(["c1", "c4", "c2", "c3"]);
    expect(soltarNaOrdem(ordem, "c1", "c3")).toEqual(["c2", "c3", "c1", "c4"]);
    expect(soltarNaOrdem(ordem, "c2", "c2")).toBeNull();
  });

  it("avisa quando a cena foi feita para começar no fim de outra que não vem mais antes", () => {
    const l = linha(
      c("c1", { estado: "pronta" }),
      c("c3", { estado: "pronta" }),
      c("c2", { estado: "pronta", inicio: "anterior", inicio_de: "c1" }),
    );
    expect(avisoDoComeco(l, "c2")).toBe(
      "Esta cena foi feita para começar no fim da cena 1. Agora ela vem depois da cena 2.",
    );
    const certa = linha(c("c1"), c("c2", { inicio: "anterior", inicio_de: "c1" }));
    expect(avisoDoComeco(certa, "c2")).toBeNull();
    const primeira = linha(c("c2", { inicio: "anterior", inicio_de: "c1" }), c("c3"));
    expect(avisoDoComeco(primeira, "c2")).toBe(
      "Esta cena foi feita para começar no fim de uma cena que saiu do vídeo. Agora ela é a primeira.",
    );
    expect(avisoDoComeco(linha(c("c1", { inicio: "texto" })), "c1")).toBeNull();
  });

  it("lê a origem do vídeo que começa com um vídeo do fluxo de hoje", () => {
    expect(
      origemDoVideo({ config: { origem: { job_id: "j0", path: "f.mp4", codigo: "V-3F9A" } } }),
    ).toEqual({ jobId: "j0", path: "f.mp4", codigo: "V-3F9A", trilha: false, barras: false });
    // o original de outra proporção entra com faixas (o servidor grava `barras: true`)
    expect(origemDoVideo({ config: { origem: { job_id: "j0", barras: true } } })?.barras).toBe(
      true,
    );
    expect(origemDoVideo({ config: {} })).toBeNull();
  });
});

describe("o app é o relógio", () => {
  it("diz a verdade na espera: aberto nesta aba, e o que acontece ao fechar", () => {
    expect(fraseDaEspera("cena", true)).toBe(
      "Deixe a Automação de Redes Sociais aberta nesta aba. Você pode usar as outras telas dela e escrever a próxima cena. Se fechar ou trocar de aba, a cena espera e continua quando você voltar.",
    );
    expect(fraseDaEspera("juncao")).toBe(
      "Deixe a Automação de Redes Sociais aberta nesta aba. Você pode usar as outras telas dela. Se fechar ou trocar de aba, a junção das cenas espera e continua quando você voltar.",
    );
    for (const o of ["cena", "fila", "juncao", "original"] as const) {
      expect(fraseDaEspera(o)).not.toMatch(/pode fechar|pode sair/i);
    }
  });

  it("acusa o vídeo parado há mais de 15 min com a página aberta", () => {
    const t0 = Date.parse("2026-11-16T12:00:00.000Z");
    const job = {
      status: "videos",
      created_at: "2026-11-16T11:00:00.000Z",
      updated_at: "2026-11-16T11:40:00.000Z",
      claimed_at: "2026-11-16T11:40:00.000Z",
    };
    // 20 min sem toque do motor, página aberta há 10 min
    expect(paradaDoVideo(job, true, t0, t0 - 10 * 60_000)).toBe("há 20 min");
    // a página acabou de abrir: o motor ainda vai passar
    expect(paradaDoVideo(job, true, t0, t0 - 60_000)).toBeNull();
    // nada andando, nada parado
    expect(paradaDoVideo(job, false, t0, t0 - 10 * 60_000)).toBeNull();
    // tocado há 5 min: anda
    expect(
      paradaDoVideo({ ...job, claimed_at: "2026-11-16T11:55:00.000Z" }, true, t0, t0 - 600_000),
    ).toBeNull();
  });
});

describe("o tamanho do pedido (limite por modelo)", () => {
  // o campo novo do servidor; o tipo ainda não tem ele
  const comLimite = (id: string, texto: number, imagem: number, extra = {}) =>
    ({ ...modelo({ id, ...extra }), limite_do_pedido: { texto, imagem } }) as ModeloDaCena;
  const ctx = { formato: V, numero: 2 };

  it("lê o limite do modelo pelo começo da cena, com a reserva de 2.000", () => {
    const kling = comLimite("kling", 2500, 2168);
    expect(limiteDoPedido(kling, "texto")).toBe(2500);
    expect(limiteDoPedido(kling, "imagem")).toBe(2168);
    expect(limiteDoPedido(kling, "anterior")).toBe(2168);
    // sem o campo do servidor (ou sem modelo), vale a reserva
    expect(limiteDoPedido(modelo({ id: "x" }), "texto")).toBe(PEDIDO_MAX);
    expect(limiteDoPedido(null, "imagem")).toBe(2000);
  });

  it("trava o pedido longo sem cortar, com a troca que cabe e a volta", () => {
    const kling = comLimite("kling", 2168, 2168, { nome: "Kling 4.0" });
    const veo = comLimite("veo", 4000, 4000, { nome: "Veo 3.1" });
    const wan = comLimite("wan", 3000, 3000, { nome: "Wan 3" });
    const semGente = comLimite("luma", 9000, 9000, { aceita_pessoas: false });
    const longo = pedido({ pedido: "a".repeat(2310), inicio: "texto", pessoas: true });
    const t = travaDoPedidoLongo(longo, kling, [kling, veo, wan, semGente], ctx);
    expect(t?.motivo).toBe(
      "O pedido tem 2.310 caracteres e o Kling 4.0 aceita até 2.168 nesta cena.",
    );
    // o de maior limite entre os que servem (o Luma não aceita gente)
    expect(t?.troca?.rotulo).toBe("Trocar para Veo 3.1 (cabe 4.000)");
    expect(t?.voltar).toBeNull();
    // acabou de trocar: volta para o de antes, se ele cabe o texto
    const comVolta = travaDoPedidoLongo(longo, kling, [kling, veo, wan], ctx, "wan");
    expect(comVolta?.voltar?.rotulo).toBe("Voltar para Wan 3");
    expect(comVolta?.troca?.modelo.id).toBe("veo");
    // a volta e a troca para o mesmo modelo: só a volta
    const mesma = travaDoPedidoLongo(longo, kling, [kling, veo], ctx, "veo");
    expect([mesma?.voltar?.modelo.id, mesma?.troca]).toEqual(["veo", null]);
    // nenhum cabe: só encurtar
    expect(travaDoPedidoLongo(longo, kling, [kling], ctx)?.troca).toBeNull();
    expect(t?.podeEncurtar).toBe(true);
    // acima do que o Melhorar aceita (6.000): sem "Encurtar", com as outras saídas
    const enorme = travaDoPedidoLongo(
      { ...longo, pedido: "a".repeat(6001) },
      kling,
      [kling, comLimite("grande", 8000, 8000, { nome: "Grande" })],
      ctx,
    );
    expect(enorme).toMatchObject({
      motivo:
        "O pedido tem 6.001 caracteres. Encurte o texto ou troque para um modelo que aceite mais.",
      podeEncurtar: false,
    });
    expect(enorme?.troca?.rotulo).toBe("Trocar para Grande (cabe 8.000)");
    // cabe: sem trava
    expect(
      travaDoPedidoLongo({ ...longo, pedido: "a".repeat(2168) }, kling, [kling], ctx),
    ).toBeNull();
  });

  it("na janela, o modelo de limite menor que o texto não serve, sem conserto", () => {
    const curto = comLimite("curto", 800, 800);
    const longo = pedido({ pedido: "a".repeat(1000), inicio: "texto" });
    expect(travaDoTamanho(longo, curto)).toEqual({
      codigo: "pedido_longo",
      motivo:
        "O seu pedido tem 1.000 caracteres; este modelo aceita até 800. Encurte o pedido para usar.",
    });
    const { servem, naoServem } = ordenar(
      [curto, comLimite("grande", 2000, 2000)],
      longo,
      ctx,
      "igual",
    );
    expect(servem.map((m) => m.id)).toEqual(["grande"]);
    expect(naoServem[0].motivo.conserto).toBeUndefined();
  });

  it("divide o limite em caracteres por bloco, em múltiplos de 10", () => {
    expect(orcamentoDoPedido(2168).linha).toBe(
      "Quem ou o quê ~320 · Ação e posição do corpo ~650 · Câmera e lente ~430 · Luz ~320 · Efeito e atmosfera ~210 · Fecho ~210",
    );
    expect(orcamentoDoPedido(2168).curto).toBeNull();
    const curto = orcamentoDoPedido(800);
    expect(curto.curto).toBe("Modelo de texto curto: um plano, um movimento.");
    expect(curto.blocos.map((b) => b.caracteres)).toEqual([120, 240, 160, 120, 80, 80]);
    // a soma cabe no limite
    for (const limite of [512, 1199, 2000, 2168, 4096]) {
      const soma = orcamentoDoPedido(limite).blocos.reduce((t, b) => t + b.caracteres, 0);
      expect(soma).toBeLessThanOrEqual(limite);
      expect(orcamentoDoPedido(limite).blocos.every((b) => b.caracteres % 10 === 0)).toBe(true);
    }
  });
});

describe("a faixa ideal do pedido (só informa)", () => {
  const comFaixa = (
    texto: VariantesDaFaixa | null,
    imagem: VariantesDaFaixa | null,
    limite = { texto: 3767, imagem: 3667 },
  ) =>
    ({
      ...modelo({ id: "kling", nome: "Kling 4.0" }),
      limite_do_pedido: limite,
      faixa_ideal: { texto, imagem },
    }) as ModeloDaCena;
  // faixas de exemplo para o formato da tela
  const media: FaixaDaTela = { min: 150, max: 550, certeza: "media" };
  const baixa: FaixaDaTela = { min: 0, max: 392, certeza: "baixa" };
  // quem está em cena, como o formulário passa
  const SEM_GENTE = { pessoas: false, temFala: false };
  const NARRADA = { pessoas: false, temFala: true };
  const PESSOA = { pessoas: true, temFala: false };
  const CALADA = { pessoas: true, temFala: true };
  // a resposta do servidor de 17/11/2026 (9:16): Veo 3.1 só do texto e Kling 4.0 com imagem
  const veoTexto: VariantesDaFaixa = {
    certeza: "media",
    sem_pessoa: { min: 125, max: 525 },
    pessoa: { min: 125, max: 525 },
    calado: { min: 63, max: 463 },
  };
  const klingImagem: VariantesDaFaixa = {
    certeza: "baixa",
    sem_pessoa: { min: 0, max: 432 },
    pessoa: { min: 0, max: 432 },
    calado: { min: 0, max: 370 },
  };

  it("lê a faixa do começo e de quem está em cena; sem faixa, torta ou sem modelo, null", () => {
    const kling = comFaixa(veoTexto, klingImagem);
    expect(faixaDoPedido(kling, "texto", SEM_GENTE)).toEqual({
      min: 125,
      max: 525,
      certeza: "media",
    });
    // sem gente, a fala é narração por cima: o caso sem gente
    expect(faixaDoPedido(kling, "texto", NARRADA)).toEqual({
      min: 125,
      max: 525,
      certeza: "media",
    });
    expect(faixaDoPedido(kling, "texto", PESSOA)).toEqual({ min: 125, max: 525, certeza: "media" });
    // gente calada sob a fala: o adaptador acrescenta a linha de boca fechada, a faixa encolhe
    expect(faixaDoPedido(kling, "texto", CALADA)).toEqual({ min: 63, max: 463, certeza: "media" });
    expect(faixaDoPedido(kling, "imagem", CALADA)).toEqual({ min: 0, max: 370, certeza: "baixa" });
    expect(faixaDoPedido(kling, "anterior", PESSOA)).toEqual({
      min: 0,
      max: 432,
      certeza: "baixa",
    });
    // o caso sem faixa (o desconto comeu) fica sem faixa; os outros seguem
    const semCalado = comFaixa({ ...veoTexto, calado: null }, null);
    expect(faixaDoPedido(semCalado, "texto", CALADA)).toBeNull();
    expect(faixaDoPedido(semCalado, "texto", SEM_GENTE)?.max).toBe(525);
    expect(faixaDoPedido(comFaixa(veoTexto, null), "imagem", SEM_GENTE)).toBeNull();
    expect(faixaDoPedido(modelo({ id: "x" }), "texto", SEM_GENTE)).toBeNull();
    expect(faixaDoPedido(null, "texto", SEM_GENTE)).toBeNull();
    const torta = (f: unknown) =>
      ({ ...modelo({ id: "t" }), faixa_ideal: { texto: f, imagem: null } }) as ModeloDaCena;
    for (const f of [
      { certeza: "alta", sem_pessoa: { min: "1", max: 300 } },
      { certeza: "alta", sem_pessoa: { min: 0, max: Number.NaN } },
      { certeza: "certa", sem_pessoa: { min: 0, max: 300 } },
      { sem_pessoa: { min: 0, max: 300 } },
      { certeza: "alta", sem_pessoa: { min: 300, max: 300 } },
      { certeza: "alta", sem_pessoa: "faixa" },
      "faixa",
    ]) {
      expect(faixaDoPedido(torta(f), "texto", SEM_GENTE)).toBeNull();
    }
    // nunca passa do limite do pedido; o aviso vai só com texto
    const acima = comFaixa(
      { ...veoTexto, certeza: "alta", aviso_acima: "  ", sem_pessoa: { min: 100, max: 5000 } },
      null,
    );
    expect(faixaDoPedido(acima, "texto", SEM_GENTE)).toEqual({
      min: 100,
      max: 3767,
      certeza: "alta",
    });
    const comAviso = comFaixa({ ...klingImagem, aviso_acima: "Passou do tamanho." }, null);
    expect(faixaDoPedido(comAviso, "texto", CALADA)?.aviso_acima).toBe("Passou do tamanho.");
  });

  it("a resposta antiga do servidor ({ min, max, certeza } direto no começo) fica sem faixa, sem quebrar", () => {
    const antiga = {
      ...modelo({ id: "kling", nome: "Kling 4.0" }),
      limite_do_pedido: { texto: 3767, imagem: 3667 },
      faixa_ideal: { texto: media, imagem: baixa },
    } as unknown as ModeloDaCena;
    for (const cena of [SEM_GENTE, NARRADA, PESSOA, CALADA]) {
      for (const inicio of ["texto", "imagem", "anterior"] as const) {
        expect(faixaDoPedido(antiga, inicio, cena)).toBeNull();
      }
    }
  });

  it("diz onde o tamanho está: vazio, abaixo, dentro, acima e longo", () => {
    expect(situacaoNaFaixa(0, media, 3767)).toBe("vazio");
    expect(situacaoNaFaixa(149, media, 3767)).toBe("abaixo");
    expect(situacaoNaFaixa(150, media, 3767)).toBe("dentro");
    expect(situacaoNaFaixa(550, media, 3767)).toBe("dentro");
    expect(situacaoNaFaixa(551, media, 3767)).toBe("acima");
    expect(situacaoNaFaixa(3767, media, 3767)).toBe("acima");
    expect(situacaoNaFaixa(3768, media, 3767)).toBe("longo");
    // mínimo 0: qualquer texto até o máximo está dentro
    expect(situacaoNaFaixa(1, baixa, 3667)).toBe("dentro");
  });

  it("a linha junto do contador: Ideal (alta e média) ou Sugerido (baixa), com milhar", () => {
    expect(linhaDaFaixa("Veo 3.1", media, 1393)).toBe(
      "Ideal para o Veo 3.1: 150 a 550 caracteres · máximo 1.393",
    );
    expect(linhaDaFaixa("LTX 2.3 Pro", { min: 250, max: 1200, certeza: "alta" }, 3917)).toBe(
      "Ideal para o LTX 2.3 Pro: 250 a 1.200 caracteres · máximo 3.917",
    );
    expect(linhaDaFaixa("Vidu Q3 Pro", { min: 115, max: 270, certeza: "baixa" }, 3925)).toBe(
      "Sugerido para o Vidu Q3 Pro: 115 a 270 caracteres · máximo 3.925",
    );
    // mínimo 0: "até", nunca "0 a"
    expect(linhaDaFaixa("Kling 4.0", baixa, 3667)).toBe(
      "Sugerido para o Kling 4.0: até 392 caracteres · máximo 3.667",
    );
  });

  it("a frase do estado: dentro e acima; vazio, abaixo e longo não dizem nada aqui", () => {
    expect(fraseDaFaixa("dentro", media)).toBe("Dentro do ideal para este modelo");
    expect(fraseDaFaixa("dentro", baixa)).toBe("Dentro do sugerido para este modelo");
    expect(fraseDaFaixa("acima", media)).toBe("Passou do ideal para este modelo");
    expect(fraseDaFaixa("acima", baixa)).toBe("Passou do sugerido para este modelo");
    expect(fraseDaFaixa("acima", { ...baixa, aviso_acima: "Passou dos exemplos." })).toBe(
      "Passou dos exemplos.",
    );
    for (const s of ["vazio", "abaixo", "longo"] as const) {
      expect(fraseDaFaixa(s, media)).toBeNull();
    }
    // nada afirma o que o modelo faz sem fonte
    for (const s of ["dentro", "acima"] as const) {
      for (const f of [media, baixa]) expect(fraseDaFaixa(s, f)).not.toMatch(/ignor/);
    }
  });

  it("o guia divide a faixa quando há faixa, e o limite quando não há", () => {
    expect(baseDoGuia(media, 1393)).toBe("Para ficar no ideal, até 550 caracteres");
    expect(baseDoGuia(baixa, 3667)).toBe("Para ficar no sugerido, até 392 caracteres");
    expect(baseDoGuia(null, 2168)).toBe("Para caber em 2.168 caracteres");
    // a divisão da faixa é a mesma conta, só com outra base; "texto curto" segue do limite
    expect(orcamentoDoPedido(3767, 450).blocos).toEqual(orcamentoDoPedido(450).blocos);
    expect(orcamentoDoPedido(3767, 450).curto).toBeNull();
    expect(orcamentoDoPedido(898, 368).curto).toBe(
      "Modelo de texto curto: um plano, um movimento.",
    );
    expect(
      orcamentoDoPedido(3767, 450).blocos.reduce((t, b) => t + b.caracteres, 0),
    ).toBeLessThanOrEqual(450);
    // sem base, como antes
    expect(orcamentoDoPedido(2168)).toEqual(orcamentoDoPedido(2168, 2168));
  });

  it("a régua: a faixa e o ponto em % do trilho, do 0 ao máximo", () => {
    expect(reguaDoPedido(0, { min: 0, max: 1000 }, 4000)).toEqual({ inicio: 0, fim: 25, ponto: 0 });
    expect(reguaDoPedido(2000, { min: 400, max: 1000 }, 4000)).toEqual({
      inicio: 10,
      fim: 25,
      ponto: 50,
    });
    // passou do máximo: o ponto para no fim do trilho
    expect(reguaDoPedido(5000, { min: 400, max: 1000 }, 4000).ponto).toBe(100);
    expect(reguaDoPedido(10, { min: 0, max: 392 }, 3667)).toEqual({
      inicio: 0,
      fim: 10.7,
      ponto: 0.3,
    });
  });
});

describe("teste real de 17/11: fila, andamento, tempo, custo e dicas", () => {
  const t = (min: number) =>
    new Date(Date.parse("2026-11-16T12:00:00.000Z") + min * 60_000).toISOString();
  const envio = { prompt: "x", negativo: null, parametros: {}, avisos: [] };
  // cinco cenas no Kling 4.0: a 1 pronta, a 2 gerando, a 3, a 4 e a 5 na fila
  const cinco = () =>
    linha(
      cena({
        id: "c1",
        estado: "pronta",
        pronta: "p1.mp4",
        clipe: "c1.mp4",
        envio,
        pedida_em: t(0),
        pronta_em: t(9),
      }),
      cena({
        id: "c2",
        estado: "finalizando",
        clipe: "c2.mp4",
        envio,
        pedida_em: t(1),
        pendente: { passo: "legenda", id: "p", desde: t(17) },
      }),
      cena({ id: "c3", pedida_em: t(2) }),
      cena({ id: "c4", pedida_em: t(3) }),
      cena({ id: "c5", pedida_em: t(4) }),
    );

  it("defeito 1: a cena da fila espera a que vem logo antes dela na fila", () => {
    const l = cinco();
    expect(filaDeGeracao(l).map((c) => c.id)).toEqual(["c2", "c3", "c4", "c5"]);
    expect(esperaPor(l, "c3")).toBe(2);
    expect(esperaPor(l, "c4")).toBe(3);
    expect(esperaPor(l, "c5")).toBe(4);
    expect(esperaPor(l, "c2")).toBeNull();
    // a cena nova (toast) entra depois da última da fila
    expect(fimDaFila(l)?.id).toBe("c5");
    expect(fimDaFila(linha(cena({ id: "c1", estado: "pronta" })))).toBeNull();
    // a junção roda quando nenhuma cena anda: o arquivo espera a última da fila
    const duasProntas = linha(
      cena({ id: "c1", estado: "pronta", pronta: "p1.mp4" }),
      cena({ id: "c2", estado: "pronta", pronta: "p2.mp4" }),
      cena({ id: "c3", estado: "gerando" }),
      cena({ id: "c4" }),
    );
    expect(arquivoDoVideo(duasProntas, "videos").esperaCena).toBe(4);
  });

  it("defeito 1: a fila segue o motor (a que saiu da fila anda primeiro)", () => {
    // a cena 1 refeita volta para a fila atrás da cena 3, que já gera
    const l = linha(
      cena({ id: "c1", estado: "fila" }),
      cena({ id: "c2", estado: "pronta" }),
      cena({ id: "c3", estado: "gerando" }),
      cena({ id: "c4" }),
    );
    expect(filaDeGeracao(l).map((c) => c.id)).toEqual(["c3", "c1", "c4"]);
    expect(esperaPor(l, "c1")).toBe(3);
    expect(esperaPor(l, "c4")).toBe(1);
    // na fila com o quadro da anterior no provedor: já saiu da fila
    const quadro = cena({ estado: "fila", pendente: { passo: "quadro", id: "q", desde: t(5) } });
    expect(saiuDaFila(quadro)).toBe(true);
    expect(saiuDaFila(cena({ estado: "fila" }))).toBe(false);
    expect(situacaoNoTrilho(quadro, "videos").rotulo).toBe("Gerando");
  });

  it("defeito 2: com cena andando, a frase fala do andamento e o próximo não diz 'como está'", () => {
    const l = cinco();
    const andamento = andamentoDoVideo(l, "videos");
    expect(andamento).toBe("A cena 2 está sendo gerada; as cenas 3 a 5 estão na fila.");
    expect(proximoDaPronta(andamento, 6, null)).toEqual({
      frase: "escreva a cena 6 enquanto isso.",
      botao: "Escrever a cena 6",
    });
    expect(proximoDaPronta(andamento, null, "Este vídeo já tem 10 cenas.")).toEqual({
      frase:
        "Este vídeo já tem 10 cenas. Quando as cenas ficarem prontas, baixe o vídeo no topo da página.",
      botao: null,
    });
    // sem cena andando, o de antes
    expect(proximoDaPronta(null, 6, null)).toEqual({
      frase: "adicione a cena 6 ou use o vídeo como está.",
      botao: "Adicionar cena 6",
    });
    expect(proximoDaPronta(null, null, null).frase).toBe(
      "Baixe o vídeo no topo da página para usar.",
    );
    // o resumo não diz só "1 cena" com quatro a caminho
    expect(resumoDoVideo(l, null, "videos")).toMatch(/^Cenas prontas: 1 de 5 · 0:05/);
  });

  it("defeito 2: a frase do andamento em cada caso", () => {
    const pronta = cena({ id: "c1", estado: "pronta" });
    const gerando = cena({ id: "c2", estado: "gerando" });
    expect(andamentoDoVideo(linha(pronta, gerando))).toBe("A cena 2 está sendo gerada.");
    expect(andamentoDoVideo(linha(pronta, gerando, cena({ id: "c3" })))).toBe(
      "A cena 2 está sendo gerada; a cena 3 está na fila.",
    );
    expect(
      andamentoDoVideo(
        linha(pronta, gerando, cena({ id: "c3" }), cena({ id: "c4", estado: "pronta" }), {
          ...cena({ id: "c5" }),
        }),
      ),
    ).toBe("A cena 2 está sendo gerada; as cenas 3 e 5 estão na fila.");
    // a primeira da fila que o motor ainda não pegou
    expect(andamentoDoVideo(linha(pronta, cena({ id: "c2" })))).toBe(
      "A cena 2 começa em instantes.",
    );
    const emUso = cena({ id: "c1", estado: "pronta", pronta: "v1.mp4" });
    expect(
      andamentoDoVideo(linha({ ...cena({ id: "c1", estado: "gerando" }), em_uso: emUso })),
    ).toBe("A cena 1 está sendo refeita.");
    // nada andando, ou o vídeo parado: sem frase
    expect(andamentoDoVideo(linha(pronta))).toBeNull();
    expect(andamentoDoVideo(linha(pronta, gerando), "failed")).toBeNull();
    expect(andamentoDoVideo(null)).toBeNull();
  });

  it("defeito 3: o tempo da cena conta de quando ela saiu da fila", () => {
    const l = cinco();
    const agora = Date.parse(t(19));
    // a cena 2 foi pedida às 12:01, mas só saiu da fila quando a 1 ficou pronta (12:09)
    expect(comecoDaCena(l, l.cenas.c2, agora)).toBe(t(9));
    expect(tempoDesde(comecoDaCena(l, l.cenas.c2, agora), agora)).toBe("10 min");
    // na fila não conta tempo
    expect(comecoDaCena(l, l.cenas.c3, agora)).toBeNull();
    // sem nada na frente, sai da fila no pedido
    const so = linha(cena({ id: "c1", estado: "narrando", pedida_em: t(2) }));
    expect(comecoDaCena(so, so.cenas.c1, agora)).toBe(t(2));
    // a anterior falhou (sem carimbo): o começo do clipe no provedor cobre
    const depoisDaFalha = linha(
      cena({ id: "c1", estado: "falhou", pedida_em: t(0) }),
      cena({
        id: "c2",
        estado: "gerando",
        pedida_em: t(1),
        pendente: { passo: "clipe", id: "p", desde: t(12) },
      }),
    );
    expect(comecoDaCena(depoisDaFalha, depoisDaFalha.cenas.c2, agora)).toBe(t(12));
    // o começo de um passo do acabamento não é o começo da cena
    const acabando = linha(
      cena({ id: "c1", estado: "pronta", pronta_em: t(9) }),
      cena({
        id: "c2",
        estado: "finalizando",
        pedida_em: t(1),
        pendente: { passo: "legenda", id: "p", desde: t(18) },
      }),
    );
    expect(comecoDaCena(acabando, acabando.cenas.c2, agora)).toBe(t(9));
    // carimbo no futuro (relógio torto) não vale
    const futuro = linha(
      cena({ id: "c1", estado: "pronta", pronta_em: t(30) }),
      cena({ id: "c2", estado: "gerando", pedida_em: t(1) }),
    );
    expect(comecoDaCena(futuro, futuro.cenas.c2, agora)).toBe(t(1));
  });

  it("defeito 4: a narração aparece na estimativa como sem estimativa", () => {
    const kling = { nome: "Kling 4.0" };
    expect(
      linhaDaEstimativa(
        { seg: 5, resolucao: "720p", fala: "Bom dia." },
        kling,
        "Replicate",
        "ElevenLabs",
      ),
    ).toBe(
      "Kling 4.0 · 5 s · 720p · cobrado na sua conta do Replicate; a narração, na sua ElevenLabs (sem estimativa)",
    );
    expect(
      linhaDaEstimativa(
        { seg: 5, resolucao: "720p", fala: "  " },
        kling,
        "Replicate",
        "ElevenLabs",
      ),
    ).toBe("Kling 4.0 · 5 s · 720p · cobrado na sua conta do Replicate");
  });

  it("defeito 5: o gasto do vídeo é o total do motor, com fala, legenda e junção", () => {
    const l = cinco();
    // as cenas somam US$ 0,785 + 0,785; o motor gravou as etapas de acabamento também
    expect(gastoDoVideo(l, { replicate_usd_est: 3.962 })).toBe(3.962);
    expect(resumoDoVideo(l, { replicate_usd_est: 3.962 }, "videos")).toBe(
      "Cenas prontas: 1 de 5 · 0:05 · US$ 3,96 até aqui",
    );
    expect(gastoDoVideo(l, { replicate_usd_est: 1, heygen_usd_est: 0.5 })).toBe(1.5);
    // sem o total do motor (ou torto), a soma das cenas
    expect(gastoDoVideo(l, {})).toBe(1.57);
    expect(gastoDoVideo(l, null)).toBe(1.57);
    expect(gastoDoVideo(l, { replicate_usd_est: "3" })).toBe(1.57);
    expect(gastoDoVideo(l, { replicate_usd_est: 0 })).toBe(1.57);
    expect(gastoDoVideo(null, undefined)).toBe(0);
  });

  it("dica do produto: só do texto da cena 2 em diante", () => {
    const frase =
      "Mesmo produto em todas as cenas? Comece da foto dele ou do fim da cena anterior. " +
      "Só do texto, cada cena cria um produto diferente.";
    expect(dicaDoProduto("texto", 2)).toBe(frase);
    expect(dicaDoProduto("texto", 5)).toBe(frase);
    expect(dicaDoProduto("texto", 1)).toBeNull();
    expect(dicaDoProduto("anterior", 2)).toBeNull();
    expect(dicaDoProduto("imagem", 3)).toBeNull();
  });

  it("fala curta: até 60% da cena diz quanto sobra sem voz, com a estimativa da trava", () => {
    // a estimativa é a mesma da trava: palavras ÷ 2,2, para cima, mínimo 2 s
    const cinco = "Um dois três quatro cinco.";
    const sete = "Um dois três quatro cinco seis sete.";
    const doze = "Um dois três quatro cinco seis sete oito nove dez onze doze.";
    expect(segundosDaFala(cinco)).toBe(3);
    expect(segundosDaFala(sete)).toBe(4);
    expect(segundosDaFala(doze)).toBe(6);
    // sem fala
    expect(falaCurta(0, 5)).toBe(false);
    expect(dicaDaFala("", 5)).toBe(
      "Escreva o que a voz diz: a tela mostra quanto tempo a fala tem e se cabe na cena.",
    );
    // 60% exato: 3 s em 5 s e 6 s em 10 s
    expect(falaCurta(3, 5)).toBe(true);
    expect(dicaDaFala(cinco, 5, [3, 5, 10])).toBe(
      "A fala dura cerca de 3 s e a cena tem 5 s: sobram 2 s sem voz. Escreva mais ou escolha uma cena mais curta.",
    );
    expect(dicaDaFala(doze, 10, [5, 6, 10])).toBe(
      "A fala dura cerca de 6 s e a cena tem 10 s: sobram 4 s sem voz. Escreva mais ou escolha uma cena mais curta.",
    );
    // abaixo: 2 s em 4 s (50%)
    expect(falaCurta(2, 4)).toBe(true);
    // acima de 60%: a frase de antes
    expect(falaCurta(4, 5)).toBe(false);
    expect(falaCurta(2, 3)).toBe(false);
    expect(dicaDaFala(sete, 5)).toBe("Cerca de 4 s de fala. Cabe nos 5 s da cena.");
    // fala maior que a cena: a frase de antes e a trava de hoje
    expect(falaCurta(6, 5)).toBe(false);
    expect(dicaDaFala(doze, 5)).toBe("Cerca de 6 s de fala: não cabe nos 5 s da cena.");
    const m = modelo({ id: "kling", duracoes: [5, 10] });
    expect(impedimento(pedido({ fala: doze, seg: 5 }), m, { formato: V, numero: 1 })?.codigo).toBe(
      "fala_maior_que_a_cena",
    );
    // a fala curta só informa: não trava o Gerar
    expect(impedimento(pedido({ fala: cinco, seg: 5 }), m, { formato: V, numero: 1 })).toBeNull();
  });
});

// ── "Mudar um detalhe" ──────────────────────────────────────────────────────

describe("mudar um detalhe da cena pronta", () => {
  const emUso = {
    ...cena({ id: "c2", estado: "pronta" }),
    pronta: "director/j/linha/c2/pronta.mp4",
    clipe: "director/j/linha/c2/clipe.mp4",
  };
  const correcao = {
    texto: "Deixe o gato mais realista",
    model_id: "runwayml/aleph-2",
    nome: "Runway Aleph 2",
    de: "director/j/linha/c2/clipe.mp4",
  };
  const mudando = cena({
    id: "c2",
    estado: "gerando",
    fala: "Adeus, almofadas.",
    narracao: "director/j/linha/c2/narracao.mp3",
    em_uso: emUso,
    correcao,
    pendente: { passo: "corrigir", id: "e1", desde: "2026-11-16T12:05:00.000Z" },
    custo_usd: 1.68,
  });
  const opcao = (parcial: Partial<OpcaoDeCorrecao> = {}): OpcaoDeCorrecao => ({
    model_id: "kwaivgi/kling-v4.0",
    nome: "Kling 4.0",
    usd: 0.47,
    disponivel: true,
    preserva: "Mantém a duração.",
    ...parcial,
  });

  it("lê o pedido gravado e sabe quando um detalhe está sendo mudado", () => {
    expect(correcaoDaCena(mudando)).toEqual({
      texto: correcao.texto,
      model_id: correcao.model_id,
      nome: "Runway Aleph 2",
    });
    expect(correcaoDaCena(cena())).toBeNull();
    expect(estaMudando(mudando)).toBe(true);
    // refazer comum (sem correcao) não é mudança; a versão pronta com correcao também não
    expect(estaMudando({ ...mudando, correcao: null })).toBe(false);
    expect(estaMudando({ ...mudando, estado: "pronta" })).toBe(false);
    // o cartão do trilho diz "Mudando" (e "Refazendo" no refazer comum)
    expect(situacaoNoTrilho(mudando, "videos")).toEqual({ estado: "gerando", rotulo: "Mudando" });
    expect(situacaoNoTrilho({ ...mudando, correcao: null }, "videos").rotulo).toBe("Refazendo");
  });

  it("os passos da mudança: o modelo de edição e o acabamento, sem narração de novo", () => {
    const passos = passosNaTela(mudando, "Kling 4.0", "Voz da marca", null);
    expect(passos.map((p) => [p.chave, p.estado])).toEqual([
      ["cena", "agora"],
      ["acabamento", "depois"],
    ]);
    expect(passos[0].rotulo).toBe("Mudança no Runway Aleph 2");
    expect(passos[0].detalhe).toBe("5 s · até US$ 1,68");
    expect(passos[0].desde).toBe("2026-11-16T12:05:00.000Z");
    // o clipe mudado chegou: o acabamento de sempre (fala no clipe e legenda)
    const acabando = passosNaTela(
      { ...mudando, clipe: "director/j/linha/c2/t2/clipe.mp4", pendente: null },
      "Kling 4.0",
      "Voz da marca",
      null,
    );
    expect(acabando.map((p) => p.estado)).toEqual(["feito", "agora"]);
  });

  it("o andamento e o começo contam a mudança como a cena sendo feita", () => {
    const l = linha(cena({ id: "c1", estado: "pronta" }), mudando);
    expect(andamentoDoVideo(l, "videos")).toBe("Um detalhe da cena 2 está sendo mudado.");
    expect(comecoDaCena(l, mudando, Date.parse("2026-11-16T13:00:00.000Z"))).toBe(
      "2026-11-16T12:05:00.000Z",
    );
  });

  it("a versão que veio da mudança diz com que modelo", () => {
    const nome = (id: string) => (id === "kling" ? "Kling 4.0" : id);
    expect(rotuloDaMudanca({ ...emUso, correcao } as CenaDaLinha, nome)).toBe(
      "Detalhe mudado com Runway Aleph 2",
    );
    expect(
      rotuloDaMudanca(
        { ...emUso, correcao: { ...correcao, nome: undefined } } as CenaDaLinha,
        nome,
      ),
    ).toBe("Detalhe mudado com runwayml/aleph-2");
    expect(rotuloDaMudanca(emUso, nome)).toBeNull();
  });

  it("o botão aparece só na cena pronta; no original, só quando algum modelo serve", () => {
    const pronta = cena({ estado: "pronta" });
    expect(podeMudarDetalhe(pronta, "pronta")).toBe(true);
    expect(podeMudarDetalhe(pronta, "falhou")).toBe(false);
    expect(podeMudarDetalhe(mudando, "gerando")).toBe(false);
    const original = cena({ estado: "pronta", tipo: "original", bloqueada: true });
    expect(podeMudarDetalhe(original, "pronta")).toBe(false);
    expect(podeMudarDetalhe(original, "pronta", [opcao({ disponivel: false })])).toBe(false);
    expect(podeMudarDetalhe(original, "pronta", [opcao({ disponivel: false }), opcao()])).toBe(
      true,
    );
  });

  it("custo, estimativa e o que falta para mudar, sempre com frase", () => {
    expect(custoDaOpcao(opcao({ usd: 0.5 }), 5)).toBe("US$ 0,50 nesta cena de 5 s");
    expect(custoDaOpcao(opcao({ usd: null }), 5)).toBe("Sem estimativa");
    expect(custoDaOpcao(opcao({ usd: 0 }), 5)).toBe("Sem estimativa");
    expect(estimativaDaMudanca(opcao(), 5)).toEqual({
      depende: "Kling 4.0 · 5 s · cobrado na sua conta do Replicate",
      usd: 0.47,
    });
    expect(estimativaDaMudanca(opcao({ usd: null }), 5)?.usd).toBeNull();
    expect(estimativaDaMudanca(null, 5)).toBeNull();
    // nenhum modelo vem escolhido: o botão espera a escolha
    expect(faltaParaMudar("", null)).toBe("Escreva o que mudar nesta cena.");
    expect(faltaParaMudar("Deixe o gato mais realista", null)).toBe("Escolha o modelo da mudança.");
    expect(faltaParaMudar("a".repeat(MUDANCA_MAX + 1), opcao())).toBe(
      "O pedido passou de 1.000 caracteres. Encurte o texto.",
    );
    expect(
      faltaParaMudar(
        "Deixe o gato mais realista",
        opcao({ disponivel: false, motivo: "Não serve." }),
      ),
    ).toBe("Não serve.");
    expect(faltaParaMudar("Deixe o gato mais realista", opcao())).toBeNull();
    expect(faltaContaDoReplicate([opcao({ motivo: "Precisa da sua conta do Replicate." })])).toBe(
      true,
    );
    expect(faltaContaDoReplicate([opcao()])).toBe(false);
    expect(faltaContaDoReplicate([])).toBe(false);
  });

  it("cancelar a mudança diz o que se perde", () => {
    expect(fraseDoCancelarMudanca(2, 1.68)).toBe(
      "A mudança para agora e a cena 2 continua com a versão de agora. A mudança pode custar até US$ 1,68; o que o provedor já cobrou pode não voltar.",
    );
    expect(fraseDoCancelarMudanca(2, null)).toBe(
      "A mudança para agora e a cena 2 continua com a versão de agora. O que o provedor já cobrou pode não voltar.",
    );
  });
});

describe("duração aberta no limite do modelo (18/11)", () => {
  const KLING_3_A_15 = Array.from({ length: 13 }, (_, i) => i + 3);
  const VEO = [4, 6, 8];

  it("reconhece a faixa contínua; fixas e valor único não são", () => {
    expect(ehFaixaContinua(KLING_3_A_15)).toBe(true);
    expect(ehFaixaContinua([5, 6])).toBe(true);
    expect(ehFaixaContinua(VEO)).toBe(false);
    expect(ehFaixaContinua([5])).toBe(false);
    expect(ehFaixaContinua([3, 4, 5, 6, 8, 10, 12, 15])).toBe(false);
    expect(ehFaixaContinua([])).toBe(false);
  });

  it("acha a duração aceita mais perto (empate: a maior)", () => {
    expect(duracaoMaisPerto(KLING_3_A_15, 40)).toBe(15);
    expect(duracaoMaisPerto(KLING_3_A_15, 1)).toBe(3);
    expect(duracaoMaisPerto(KLING_3_A_15, 7)).toBe(7);
    expect(duracaoMaisPerto(KLING_3_A_15, 7.4)).toBe(7);
    expect(duracaoMaisPerto(VEO, 5)).toBe(6);
    expect(duracaoMaisPerto(VEO, 7)).toBe(8);
    expect(duracaoMaisPerto([5], 12)).toBe(5);
    expect(duracaoMaisPerto([], 9)).toBe(9);
  });

  it("o − e o + andam pela lista do modelo e param nas pontas", () => {
    expect(passoDaDuracao(KLING_3_A_15, 5, 1)).toBe(6);
    expect(passoDaDuracao(KLING_3_A_15, 5, -1)).toBe(4);
    expect(passoDaDuracao(KLING_3_A_15, 15, 1)).toBe(15);
    expect(passoDaDuracao(KLING_3_A_15, 3, -1)).toBe(3);
    expect(passoDaDuracao(VEO, 4, 1)).toBe(6);
    expect(passoDaDuracao(VEO, 8, -1)).toBe(6);
    expect(passoDaDuracao(VEO, 7, 1)).toBe(8); // fora da lista: a próxima acima
    expect(passoDaDuracao(VEO, 7, -1)).toBe(6);
    expect(passoDaDuracao([5], 5, 1)).toBe(5);
  });

  it("diz a faixa do modelo na frase", () => {
    expect(faixaNaFrase(KLING_3_A_15)).toBe("de 3 a 15 s");
    expect(faixaNaFrase(VEO)).toBe("só de 4, 6 ou 8 s");
    expect(faixaNaFrase([5])).toBe("só de 5 s");
    expect(faixaNaFrase([])).toBe("");
    expect(fraseDaDuracao("Kling 4.0", KLING_3_A_15)).toBe(
      "O Kling 4.0 faz cenas de 3 a 15 s, segundo a segundo. O vídeo é a soma das cenas.",
    );
    expect(fraseDaDuracao("Veo 3.1", VEO)).toBe(
      "O Veo 3.1 faz cenas só de 4, 6 ou 8 s. Para outra duração, troque o modelo.",
    );
  });

  it("diz quando a API aceita mais do que o produto usa (Kling 4.0: 30 s na API)", () => {
    expect(fraseDaDuracao("Kling 4.0", KLING_3_A_15, 30)).toBe(
      "O Kling 4.0 faz cenas de 3 a 15 s, segundo a segundo. A API dele aceita até 30 s; hoje o produto usa até 15 s por cena. O vídeo é a soma das cenas.",
    );
    expect(fraseDaDuracao("Modelo", VEO, 10)).toBe(
      "O Modelo faz cenas só de 4, 6 ou 8 s. A API dele aceita até 10 s; hoje o produto usa até 8 s por cena. Para outra duração, troque o modelo.",
    );
    // o mesmo teto (ou o servidor sem o campo): a frase de sempre
    expect(fraseDaDuracao("Kling 4.0", KLING_3_A_15, 15)).toBe(
      fraseDaDuracao("Kling 4.0", KLING_3_A_15),
    );
    expect(fraseDaDuracao("Kling 4.0", KLING_3_A_15, undefined)).toBe(
      fraseDaDuracao("Kling 4.0", KLING_3_A_15),
    );
  });

  it("ajusta o valor fora do limite e diz o ajuste", () => {
    expect(ajusteDaDuracao("Kling 4.0", KLING_3_A_15, 40)).toEqual({
      seg: 15,
      aviso: "O Kling 4.0 faz cenas de 3 a 15 s: 40 s virou 15 s.",
    });
    expect(ajusteDaDuracao("Kling 4.0", KLING_3_A_15, 9)).toEqual({ seg: 9, aviso: null });
    expect(ajusteDaDuracao("Veo 3.1", VEO, 7)).toEqual({
      seg: 8,
      aviso: "O Veo 3.1 faz cenas só de 4, 6 ou 8 s: 7 s virou 8 s.",
    });
    expect(ajusteDaDuracao("Kling 4.0", KLING_3_A_15, 7.5).aviso).toBe(
      "O Kling 4.0 faz cenas de 3 a 15 s: 7,5 s virou 8 s.",
    );
  });

  it("as regras de antes seguem certas com a faixa inteira", () => {
    const kling = modelo({ id: "kling", duracoes: KLING_3_A_15 });
    // a fala de ~7 s numa cena de 5 s: a troca de modelo leva à menor que cabe, 7 s
    const fala = Array.from({ length: 15 }, () => "palavra").join(" ");
    expect(segundosDaFala(fala)).toBe(7);
    expect(pedidoParaModelo(pedido({ seg: 5, fala }), kling).seg).toBe(7);
    expect(duracaoQueCabe(KLING_3_A_15, 9, 0)).toBe(9);
    expect(
      travaDoTempoTotal(12, 7, KLING_3_A_15, { cenas: 10, segundos: 90 })?.conserto?.muda,
    ).toEqual({ seg: 7 });
    expect(dicaDaFala("uma fala curta", 15, KLING_3_A_15)).toContain("cena mais curta");
    expect(impedimento(pedido({ seg: 7, fala }), kling, { formato: V, numero: 1 })).toBeNull();
    expect(impedimento(pedido({ seg: 16 }), kling, { formato: V, numero: 1 })?.motivo).toBe(
      "Não faz 16 s: 3 a 15 s.",
    );
  });
});

describe("custos da linha do tempo em real (20/11)", () => {
  afterEach(() => definirCotacao(null));

  it("com a cotação do dia, preço, resumo, cancelar e mudança saem em real", () => {
    definirCotacao({ valor: 5.42, data: new Date().toISOString().slice(0, 10) });
    // 0,785 × 5,42 = 4,25; 0,5 × 5,42 = 2,71
    expect(rotuloDoPreco(0.785)).toBe("até R$ 4,25");
    expect(fraseDoCancelar(0.785)).toContain("Esta cena pode custar até R$ 4,25;");
    const pronta = cena({ id: "c1", estado: "pronta", seg: 5, custo_usd: 0.785 });
    expect(resumoDoVideo(linha(pronta))).toBe("1 cena · 0:05 · R$ 4,25 até aqui");
    const opcao = {
      model_id: "kwaivgi/kling-v4.0",
      nome: "Kling 4.0",
      usd: 0.5,
      disponivel: true,
      preserva: "Mantém a duração.",
    } as OpcaoDeCorrecao;
    expect(custoDaOpcao(opcao, 5)).toBe("R$ 2,71 nesta cena de 5 s");
  });

  it("sem a cotação, volta ao dólar", () => {
    definirCotacao(null);
    expect(rotuloDoPreco(0.785)).toBe("até US$ 0,79");
  });
});

describe("cena que veio de outro vídeo (Editar na linha do tempo)", () => {
  // a conversão: cada cena nasce em `finalizando` com o clipe e a faixa da fala de lá
  const convertida = (parcial: Partial<CenaDaLinha> = {}) =>
    cena({
      estado: "finalizando",
      fala: "Adeus, almofadas.",
      narracao: "n.mp3",
      clipe: "c.mp4",
      com_fala: "cf.mp4",
      custo_usd: 0,
      veio_de: { job_id: "j0", cena: 1 },
      ...parcial,
    });

  it("reconhece a cena que só está no acabamento, não a refeita, a mudada nem a parada", () => {
    expect(preparandoParaEdicao(convertida())).toBe(true);
    expect(preparandoParaEdicao(convertida({ tentativa: 2 }))).toBe(false);
    expect(
      preparandoParaEdicao(convertida({ correcao: { texto: "x", model_id: "m", de: "c.mp4" } })),
    ).toBe(false);
    expect(preparandoParaEdicao(convertida({ estado: "pronta", pronta: "p.mp4" }))).toBe(false);
    expect(preparandoParaEdicao(convertida({ estado: "falhou" }))).toBe(false);
    expect(preparandoParaEdicao(cena({ estado: "finalizando", clipe: "c.mp4" }))).toBe(false);
    expect(preparandoParaEdicao(null)).toBe(false);
  });

  it("os passos são só o acabamento: nada é narrado nem gerado de novo", () => {
    const passos = passosNaTela(
      convertida(),
      "Cinema Studio 4.0",
      "Voz",
      "2026-11-16T12:01:00.000Z",
    );
    expect(passos.map((p) => [p.chave, p.rotulo, p.estado])).toEqual([
      ["acabamento", "Legenda", "agora"],
    ]);
    expect(passos[0].detalhe).toBe("Legenda e tamanho do vídeo");
    // o único passo conta de quando a cena saiu da fila
    expect(passos[0].desde).toBe("2026-11-16T12:01:00.000Z");
    const semLegenda = passosNaTela(
      convertida({ legenda: false }),
      "Cinema Studio 4.0",
      "Voz",
      null,
    );
    expect(semLegenda.map((p) => [p.rotulo, p.detalhe])).toEqual([
      ["Acabamento", "Tamanho do vídeo"],
    ]);
  });

  it("o andamento e o trilho falam do preparo, não de gerar", () => {
    const l = linha(
      convertida({ id: "c1" }),
      convertida({ id: "c2", veio_de: { job_id: "j0", cena: 2 } }),
      convertida({ id: "c3", veio_de: { job_id: "j0", cena: 3 } }),
    );
    expect(andamentoDoVideo(l, "videos")).toBe(
      "A cena 1 está sendo preparada para edição; as cenas 2 e 3 estão na fila.",
    );
    expect(situacaoNoTrilho(l.cenas.c1, "videos")).toEqual({
      estado: "gerando",
      rotulo: "Preparando",
    });
  });

  it("uma cena é preparada por vez: as outras esperam a da frente", () => {
    const l = linha(
      cena({ id: "c0", estado: "pronta" }),
      convertida({ id: "c1" }),
      convertida({ id: "c2" }),
      convertida({ id: "c3" }),
    );
    expect(esperaNaConversao(l, "c1")).toBeNull();
    expect(esperaNaConversao(l, "c2")).toBe(2);
    expect(esperaNaConversao(l, "c3")).toBe(3);
    // cena que não veio de outro vídeo segue a regra da fila de sempre
    expect(esperaNaConversao(l, "c0")).toBeNull();
  });
});
