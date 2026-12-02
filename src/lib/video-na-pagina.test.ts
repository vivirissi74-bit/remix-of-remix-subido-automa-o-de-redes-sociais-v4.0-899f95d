import { describe, expect, it } from "vitest";

import {
  arquivoParaBaixar,
  cenaDaConversao,
  custoDeEditarNaLinha,
  edicaoNaLinha,
  extrasDaFileira,
  FRASE_EDITAR_NA_LINHA,
  FRASE_JA_NA_LINHA,
  minutosDeEditarNaLinha,
  MSG_MONTAGEM_ANTIGA,
  USD_ACABAMENTO_POR_CENA,
  FRASE_CENAS_AO_APROVAR,
  FRASE_CENAS_EM_PRODUCAO,
  FRASE_MUDAR_CENA,
  FRASE_MUDAR_VIDEO,
  FRASE_ORDEM_FIXA,
  fraseDaFileira,
  resumoDaFileira,
  segundosDosClipes,
  seloDaCenaNaFileira,
  videoExcluido,
} from "@/lib/video-na-pagina";

describe("arquivoParaBaixar", () => {
  it("baixa o que o palco toca: a editada do final de agora, senão o final", () => {
    const final = "director/j1/final.mp4";
    expect(arquivoParaBaixar({ final })).toBe(final);
    expect(
      arquivoParaBaixar({ final, edited: { path: "director/j1/edit.mp4", source_final: final } }),
    ).toBe("director/j1/edit.mp4");
    // a edição é de um final antigo (uma cena foi refeita depois): vale o final
    expect(
      arquivoParaBaixar({
        final,
        edited: { path: "director/j1/edit.mp4", source_final: "director/j1/velho.mp4" },
      }),
    ).toBe(final);
    // remontando: a edição não vale até o final novo chegar
    expect(
      arquivoParaBaixar({
        final,
        edited: { path: "director/j1/edit.mp4", source_final: final },
        final_rebuilding: true,
      }),
    ).toBe(final);
  });

  it("sem vídeo pronto, nada a baixar", () => {
    expect(arquivoParaBaixar({})).toBeNull();
    expect(arquivoParaBaixar(null)).toBeNull();
    expect(arquivoParaBaixar({ edited: { path: "x.mp4", source_final: "" } })).toBeNull();
  });
});

describe("fileira de cenas", () => {
  it("soma a duração dos clipes guardados", () => {
    expect(segundosDosClipes([{ dur_s: 5 }, { dur_s: 4.5 }, { dur_s: 6 }])).toBe(15.5);
    expect(segundosDosClipes([{ dur_s: 0 }, { dur_s: null }])).toBeNull();
    expect(segundosDosClipes(undefined)).toBeNull();
  });

  it("resume a fileira: cenas e duração, ou o vídeo pronto sem cenas", () => {
    expect(resumoDaFileira({ cenas: 3, segundos: 15, temFinal: true })).toBe("3 cenas · 0:15");
    expect(resumoDaFileira({ cenas: 1, segundos: null, temFinal: false })).toBe("1 cena");
    expect(resumoDaFileira({ cenas: 0, segundos: null, temFinal: true })).toBe("vídeo pronto");
    expect(resumoDaFileira({ cenas: 0, segundos: null, temFinal: false })).toBeNull();
  });

  it("vídeo de cenas pronto: card do vídeo inteiro e + no fim", () => {
    expect(extrasDaFileira({ cenas: 3, temFinal: true, status: "done" })).toEqual({
      cartaoDoVideo: "inteiro",
      maisDesabilitado: true,
      semCenas: false,
    });
  });

  it("vídeo sem cenas separadas: um card travado e a frase só com o bloco de edição", () => {
    expect(extrasDaFileira({ cenas: 0, temFinal: true, status: "done" })).toEqual({
      cartaoDoVideo: "original",
      maisDesabilitado: true,
      semCenas: true,
    });
    // montado esperando aprovar o som: o bloco de edição ainda não aparece
    expect(
      extrasDaFileira({ cenas: 0, temFinal: true, status: "awaiting_audio_approval" }),
    ).toEqual({
      cartaoDoVideo: "original",
      maisDesabilitado: false,
      semCenas: false,
    });
  });

  it("em produção: só as cenas, sem o + e sem o card do vídeo", () => {
    expect(extrasDaFileira({ cenas: 1, temFinal: false, status: "videos" })).toEqual({
      cartaoDoVideo: null,
      maisDesabilitado: false,
      semCenas: false,
    });
  });
});

describe("fraseDaFileira", () => {
  const base = { cenaEditavel: true };

  it("em produção (cenas, montagem, portões): mudanças quando terminar, sem prometer a cena", () => {
    for (const status of ["videos", "muxing", "awaiting_keyframe_approval", "keyframes"]) {
      expect(fraseDaFileira({ ...base, cenas: 6, status, temFinal: false })).toBe(
        FRASE_CENAS_EM_PRODUCAO,
      );
    }
    // o print do Samuel (V-242F, muxing): nunca mais a frase de que nada muda
    expect(fraseDaFileira({ ...base, cenas: 6, status: "muxing", temFinal: false })).not.toMatch(
      /Por enquanto/,
    );
    // montado esperando o som: o próximo passo é aprovar
    expect(
      fraseDaFileira({ ...base, cenas: 6, status: "awaiting_audio_approval", temFinal: true }),
    ).toBe(FRASE_CENAS_AO_APROVAR);
  });

  it("pronto: como mudar a cena e o que ainda não existe", () => {
    expect(fraseDaFileira({ ...base, cenas: 6, status: "done", temFinal: true })).toBe(
      `${FRASE_MUDAR_CENA} ${FRASE_ORDEM_FIXA}`,
    );
    // uma cena só: ordem não se aplica
    expect(fraseDaFileira({ ...base, cenas: 1, status: "done", temFinal: true })).toBe(
      FRASE_MUDAR_CENA,
    );
  });

  it("pronto sem cena que aceite troca (Higgsfield sem Replicate): só o vídeo inteiro", () => {
    expect(fraseDaFileira({ cenas: 3, status: "done", temFinal: true, cenaEditavel: false })).toBe(
      `${FRASE_MUDAR_VIDEO} ${FRASE_ORDEM_FIXA}`,
    );
  });

  it("parado, cancelado, publicando ou sem cenas: nada (o cartão já diz o próximo passo)", () => {
    for (const status of ["failed", "canceled", "publishing"]) {
      expect(fraseDaFileira({ ...base, cenas: 4, status, temFinal: true })).toBeNull();
    }
    expect(fraseDaFileira({ ...base, cenas: 0, status: "done", temFinal: true })).toBeNull();
    expect(fraseDaFileira({ ...base, cenas: 0, status: "videos", temFinal: false })).toBeNull();
    expect(fraseDaFileira({ ...base, cenas: 2, status: "done", temFinal: false })).toBeNull();
  });
});

describe("videoExcluido", () => {
  it("reconhece o vídeo excluído pela marca no config", () => {
    expect(videoExcluido({ config: { excluido_em: "2026-11-16T12:00:00Z" } })).toBe(true);
    expect(videoExcluido({ config: {} })).toBe(false);
    expect(videoExcluido(null)).toBe(false);
  });
});

describe("seloDaCenaNaFileira", () => {
  it("a cena com versão anterior guardada é Refeita; as outras, Original", () => {
    const artifacts = { video_versions: { "2": [{ path: "v1.mp4" }], "3": [] } };
    expect(seloDaCenaNaFileira(artifacts, 2)).toBe("Refeita");
    expect(seloDaCenaNaFileira(artifacts, 3)).toBe("Original");
    expect(seloDaCenaNaFileira(artifacts, 1)).toBe("Original");
    expect(seloDaCenaNaFileira({}, 2)).toBe("Original");
    expect(seloDaCenaNaFileira(null, 2)).toBe("Original");
  });
});

describe("Editar na linha do tempo", () => {
  const pasta = "director/j1";
  const diretor = (extra: Record<string, unknown> = {}, arts: Record<string, unknown> = {}) => ({
    status: "done",
    config: { engine: "higgsfield", model_id: "cinema_studio_4_0" },
    plan: {
      shots: [
        { idx: 1, speech: "Cansado do trânsito?" },
        { idx: 2, speech: "Conheça a bike." },
        { idx: 3, speech: "Chega antes." },
        { idx: 4, speech: "" },
      ],
    },
    artifacts: {
      final: `${pasta}/final.mp4`,
      bed: `${pasta}/bed.mp3`,
      videos: [
        { shot: 1, path: `${pasta}/v1.mp4`, dur_s: 4 },
        { shot: 2, path: `${pasta}/v2.mp4`, dur_s: 8, members: [2, 3] },
        { shot: 3, path: `${pasta}/v3.mp4`, dur_s: 4 },
        { shot: 4, path: `${pasta}/v4.mp4`, dur_s: 5 },
      ],
      srv: {
        clips: [
          { shot: 1, path: `${pasta}/montagem/cena-1.mp4`, src: `${pasta}/v1.mp4` },
          { shot: 2, path: `${pasta}/montagem/cena-2.mp4`, src: `${pasta}/v2.mp4` },
          { shot: 4, path: `${pasta}/montagem/cena-4.mp4`, src: `${pasta}/v4.mp4` },
        ],
      },
      ...arts,
    },
    ...extra,
  });

  it("vídeo do Diretor pronto: uma cena por clipe, com o que a confirmação mostra", () => {
    expect(edicaoNaLinha(diretor())).toEqual({
      pode: true,
      cenas: [4, 8, 5],
      segundosComLegenda: 12,
      higgsfield: true,
      trilha: true,
      editado: false,
    });
    expect(edicaoNaLinha(diretor({}, { edited: { path: `${pasta}/editado.mp4` } }))).toMatchObject({
      pode: true,
      editado: true,
    });
    const replicate = edicaoNaLinha(diretor({ config: { engine: "replicate", captions: false } }));
    expect(replicate).toMatchObject({ pode: true, higgsfield: false, segundosComLegenda: 0 });
  });

  it("em produção, outro tipo de vídeo ou excluído: sem botão e sem motivo", () => {
    for (const status of ["videos", "muxing", "awaiting_audio_approval", "failed"]) {
      expect(edicaoNaLinha(diretor({ status }))).toEqual({ pode: false, motivo: null });
    }
    expect(edicaoNaLinha(diretor({ config: { mode: "avatar_video" } }))).toEqual({
      pode: false,
      motivo: null,
    });
    expect(edicaoNaLinha(diretor({}, { final: undefined }))).toEqual({ pode: false, motivo: null });
  });

  it("montagem antiga (sem clipe por cena com a fala) e limites: o motivo", () => {
    expect(edicaoNaLinha(diretor({}, { srv: undefined }))).toEqual({
      pode: false,
      motivo: MSG_MONTAGEM_ANTIGA,
    });
    const muitos = Array.from({ length: 11 }, (_, i) => ({
      shot: i + 1,
      path: `${pasta}/v${i + 1}.mp4`,
      dur_s: 4,
    }));
    expect(edicaoNaLinha(diretor({}, { videos: muitos }))).toMatchObject({ pode: false });
    const longo = [{ shot: 1, path: `${pasta}/v1.mp4`, dur_s: 95 }];
    expect((edicaoNaLinha(diretor({}, { videos: longo })) as { motivo: string }).motivo).toContain(
      "1:30",
    );
  });

  it("custo e tempo: 6 cenas de 4 s com fala", () => {
    const e = { cenas: [4, 4, 4, 4, 4, 4], segundosComLegenda: 24 };
    // 6 × 0,005 (acabamento) + 24 s × 0,0000611 (transcrição) + 0,002 (junção)
    expect(custoDeEditarNaLinha(e)).toBeCloseTo(0.03347, 5);
    expect(minutosDeEditarNaLinha(6)).toBe(26);
    expect(custoDeEditarNaLinha({ cenas: [5], segundosComLegenda: 0 })).toBe(
      USD_ACABAMENTO_POR_CENA,
    );
    expect(minutosDeEditarNaLinha(1)).toBe(4);
  });

  it("a frase aponta o botão; a cópia que já existe abre", () => {
    const base = { cenas: 3, status: "done", temFinal: true, cenaEditavel: true };
    expect(fraseDaFileira({ ...base, linhaDoTempo: "criar" })).toBe(FRASE_EDITAR_NA_LINHA);
    expect(fraseDaFileira({ ...base, linhaDoTempo: "abrir" })).toBe(FRASE_JA_NA_LINHA);
    // sem botão por um motivo: o motivo no lugar do "ainda não é possível"
    expect(fraseDaFileira({ ...base, semLinha: MSG_MONTAGEM_ANTIGA })).toBe(
      `${FRASE_MUDAR_CENA} ${MSG_MONTAGEM_ANTIGA}`,
    );
    // em produção, o botão não muda a frase
    expect(fraseDaFileira({ ...base, status: "videos", linhaDoTempo: "criar" })).toBe(
      FRASE_CENAS_EM_PRODUCAO,
    );
  });

  it("cena da conversão: só a que ainda tem o clipe e a faixa de lá tenta só o acabamento", () => {
    const daConversao = {
      veio_de: { job_id: "j1", cena: 2 },
      clipe: "v2.mp4",
      com_fala: "cena-2.mp4",
    };
    expect(cenaDaConversao(daConversao)).toBe(true);
    expect(cenaDaConversao({ ...daConversao, tentativa: 2 })).toBe(false);
    expect(cenaDaConversao({ ...daConversao, correcao: { texto: "x" } })).toBe(false);
    expect(cenaDaConversao({ clipe: "v.mp4", com_fala: "c.mp4" })).toBe(false);
    expect(cenaDaConversao(null)).toBe(false);
  });
});
