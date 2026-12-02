// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";

import { claudeRequestState, proximaVirada, type VideoEdit } from "@/hooks/use-video-edit";
import {
  andamentoDoClaude,
  duracaoEmMinutos,
  fraseDaRecusa,
  ONDE_LIBERAR,
  recusaPedeLiberarEndereco,
  frasesDoClaude,
  horaLocal,
  lembrarPedido,
  pedidoLembrado,
  SEM_NOTICIA_MS,
  type LinhaDoPedido,
} from "@/lib/video-edit-claude";

// O caso do remix (edição 2f01e943, 17/11/2026): o Claude abriu às 18:02 UTC,
// pegou o arquivo às 18:54 e travou sem entregar. Relógio fixo; a hora na tela é
// a local de quem vê, então o esperado sai do mesmo formatador.
const ABRIU = Date.parse("2026-11-17T18:02:00Z");
const PEGOU = Date.parse("2026-11-17T18:54:00Z");
const MIN = 60_000;

const colado = (extra: Partial<LinhaDoPedido["analysis"]> = {}): LinhaDoPedido => ({
  created_at: new Date(ABRIU).toISOString(),
  analysis: {
    claim: { at: PEGOU, attempts: 0, render_until: PEGOU + 2 * 3_600_000 },
    ...extra,
  },
});

const linha = (l: LinhaDoPedido): Pick<VideoEdit, "status" | "analysis" | "created_at"> => ({
  status: "suggested",
  created_at: l.created_at,
  analysis: { external: true, origem: "conector", ...l.analysis },
});

describe("andamentoDoClaude + frasesDoClaude", () => {
  it("aberto e com o arquivo, nos primeiros 20 min: gira e diz quando abriu e quando pegou", () => {
    const now = PEGOU + 5 * MIN;
    const andamento = andamentoDoClaude(colado(), now);
    expect(andamento).toMatchObject({
      colado: true,
      abriuEm: ABRIU,
      pegouEm: PEGOU,
      pegouArquivo: true,
      ultimaChamada: PEGOU,
      semNoticiaMin: null,
      recusa: null,
    });
    expect(frasesDoClaude(andamento)).toEqual({
      trabalhando: true,
      titulo: `Seu Claude abriu este vídeo às ${horaLocal(ABRIU)} e ainda não entregou.`,
      detalhe: `Pegou o arquivo às ${horaLocal(PEGOU)}. Se ele travou, peça de novo ou cancele.`,
    });
  });

  it("só aberto (sem o arquivo): não inventa a hora do arquivo", () => {
    const so = { created_at: new Date(ABRIU).toISOString(), analysis: {} };
    const frases = frasesDoClaude(andamentoDoClaude(so, ABRIU + MIN));
    expect(frases.trabalhando).toBe(true);
    expect(frases.detalhe).toBe("Se ele travou, peça de novo ou cancele.");
  });

  it("sem notícia há 20 min ou mais: para de girar, diz há quanto tempo e o próximo passo", () => {
    expect(andamentoDoClaude(colado(), PEGOU + 19 * MIN).semNoticiaMin).toBeNull();
    const now = PEGOU + 52 * MIN;
    const andamento = andamentoDoClaude(colado(), now);
    expect(andamento.semNoticiaMin).toBe(52);
    const frases = frasesDoClaude(andamento);
    expect(frases.trabalhando).toBe(false);
    expect(frases.titulo).toBe("Sem notícia do seu Claude há 52 min.");
    expect(frases.detalhe).toBe(
      `Seu Claude abriu este vídeo às ${horaLocal(ABRIU)} e ainda não entregou. ` +
        `Pegou o arquivo às ${horaLocal(PEGOU)}. ` +
        "Próximo: copie o pedido de novo e cole numa conversa nova do seu Claude, ou cancele esta edição.",
    );
    expect(frasesDoClaude(andamentoDoClaude(colado(), PEGOU + 75 * MIN)).titulo).toBe(
      "Sem notícia do seu Claude há 1 h 15 min.",
    );
  });

  it("a última chamada é a mais recente que o banco guarda: recusa e mensagem dele contam", () => {
    const recusa = { em: new Date(PEGOU + 30 * MIN).toISOString(), motivo: "x" };
    expect(andamentoDoClaude(colado({ ultima_recusa: recusa }), PEGOU + 45 * MIN)).toMatchObject({
      ultimaChamada: PEGOU + 30 * MIN,
      semNoticiaMin: null,
    });
    const conversa = [
      { de: "claude" as const, texto: "Baixando", em: new Date(PEGOU + 40 * MIN).toISOString() },
      { de: "pessoa" as const, texto: "ok", em: new Date(PEGOU + 50 * MIN).toISOString() },
    ];
    expect(andamentoDoClaude(colado({ conversa }), PEGOU + 61 * MIN).semNoticiaMin).toBe(21);
  });

  it("a mensagem foi a última coisa que ele fez: para de girar e manda ler a fala", () => {
    const fala = "Não consegui baixar o vídeo: a rede bloqueou.";
    const conversa = [
      { de: "claude" as const, texto: fala, em: new Date(PEGOU + 5 * MIN).toISOString() },
    ];
    const andamento = andamentoDoClaude(colado({ conversa }), PEGOU + 6 * MIN);
    expect(andamento).toMatchObject({
      ultimaFala: { texto: fala, em: PEGOU + 5 * MIN },
      falouPorUltimo: true,
      semNoticiaMin: null,
    });
    const frases = frasesDoClaude(andamento);
    expect(frases.trabalhando).toBe(false);
    expect(frases.titulo).toBe("Seu Claude mandou uma mensagem e ainda não entregou.");
    expect(frases.detalhe).toContain("copie o pedido de novo ou cancele esta edição");
    // pegou o arquivo depois de falar: volta a trabalhar
    const depois = andamentoDoClaude(
      colado({
        conversa,
        claim: { at: PEGOU + 8 * MIN, attempts: 2, render_until: PEGOU + 99 * MIN },
      }),
      PEGOU + 9 * MIN,
    );
    expect(depois.falouPorUltimo).toBe(false);
    expect(frasesDoClaude(depois).trabalhando).toBe(true);
  });

  it("pedido feito pela tela: criar a linha não é chamada do Claude e não há copiar de novo", () => {
    const pedido = {
      created_at: new Date(ABRIU - 3_600_000).toISOString(),
      analysis: { request: "montar", claim: { at: PEGOU, attempts: 1, render_until: PEGOU + 1 } },
    };
    const andamento = andamentoDoClaude(pedido, PEGOU + MIN);
    expect(andamento).toMatchObject({ colado: false, abriuEm: null, ultimaChamada: PEGOU });
    expect(frasesDoClaude(andamento)).toEqual({
      trabalhando: true,
      titulo: "Seu Claude pegou este pedido e ainda não entregou.",
      detalhe: `Pegou o arquivo às ${horaLocal(PEGOU)}. Se ele travou, cancele o pedido.`,
    });
  });

  it("recusada: a frase leva o motivo e o próximo passo", () => {
    const recusa = {
      em: new Date(PEGOU + 10 * MIN).toISOString(),
      codigo: "bad_video",
      motivo: "O vídeo veio sem áudio. O vídeo precisa ser vertical.",
    };
    expect(andamentoDoClaude(colado({ ultima_recusa: recusa }), PEGOU + 11 * MIN).recusa).toEqual(
      recusa,
    );
    expect(fraseDaRecusa(recusa)).toBe(
      "A última entrega foi recusada: o vídeo veio sem áudio. O vídeo precisa ser vertical. Peça ao seu Claude para enviar de novo.",
    );
    expect(
      fraseDaRecusa({ em: recusa.em, codigo: "no_video", motivo: "Não encontrei um MP4 válido." }),
    ).toBe(
      "A última entrega foi recusada: o arquivo não chegou ou não é um vídeo MP4. Próximo: libere o endereço da instância no passo 2 do “Conectar ao Claude”, em Ajustes › Integrações, e peça de novo.",
    );
    expect(recusaPedeLiberarEndereco({ em: recusa.em, codigo: "no_video", motivo: "x" })).toBe(
      true,
    );
    expect(recusaPedeLiberarEndereco(recusa)).toBe(false);
    expect(ONDE_LIBERAR).toEqual({
      to: "/config",
      search: { aba: "integracoes" },
      hash: "conector-claude",
    });
    expect(fraseDaRecusa({ em: recusa.em, motivo: "MP4 sem faixa de vídeo." })).toContain(
      "recusada: MP4 sem faixa de vídeo. Peça",
    );
    expect(fraseDaRecusa({ em: recusa.em, motivo: "  " })).toBeNull();
    expect(fraseDaRecusa(undefined)).toBeNull();
  });
});

describe("estado na tela pelo relógio", () => {
  it("aberto → sem notícia → vencido (a tela volta ao normal sozinha)", () => {
    const l = linha(colado());
    expect(claudeRequestState(l, PEGOU + 5 * MIN)).toBe("montando");
    expect(claudeRequestState(l, PEGOU + 52 * MIN)).toBe("montando");
    expect(claudeRequestState(l, PEGOU + 2 * 3_600_000)).toBeNull();
  });

  it("o relógio acorda no fim da reserva do pedido, nos 20 min sem notícia e no fim da reserva do arquivo", () => {
    const l = linha(colado());
    expect(proximaVirada(l, PEGOU + 5 * MIN)).toBe(PEGOU + 10 * MIN);
    expect(proximaVirada(l, PEGOU + 15 * MIN)).toBe(PEGOU + SEM_NOTICIA_MS);
    expect(proximaVirada(l, PEGOU + 30 * MIN)).toBe(PEGOU + 2 * 3_600_000);
    expect(proximaVirada(l, PEGOU + 3 * 3_600_000)).toBeNull();
    expect(proximaVirada({ ...l, status: "reverted" }, PEGOU)).toBeNull();
    expect(proximaVirada(null, PEGOU)).toBeNull();
  });
});

describe("duracaoEmMinutos", () => {
  it("minutos e horas", () => {
    expect(duracaoEmMinutos(20)).toBe("20 min");
    expect(duracaoEmMinutos(60)).toBe("1 h");
    expect(duracaoEmMinutos(119)).toBe("1 h 59 min");
  });
});

describe("pedido lembrado", () => {
  afterEach(() => window.localStorage.clear());

  it("vale para a edição aberta logo depois da cópia, ou antes dela, e não para uma de outro dia", () => {
    lembrarPedido("job-1", "cortes de respiro", ABRIU - 2 * MIN);
    expect(pedidoLembrado("job-1", ABRIU)).toBe("cortes de respiro");
    expect(pedidoLembrado("job-1", ABRIU - 10 * MIN)).toBe("cortes de respiro");
    expect(pedidoLembrado("job-1", ABRIU + 24 * 3_600_000)).toBe("");
    expect(pedidoLembrado("job-2", ABRIU)).toBe("");
  });

  it("armazenamento ilegível não quebra a tela", () => {
    window.localStorage.setItem("content-engine:pedido-copiado:job-1", "{quebrado");
    expect(pedidoLembrado("job-1", ABRIU)).toBe("");
  });
});
