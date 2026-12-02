import { describe, expect, it } from "vitest";

import type { EstiloDaReferencia } from "@/lib/estilo-da-referencia";
import {
  apagarPlano,
  custoComReserva,
  ehPostDoInstagram,
  foraDoEnvio,
  frasesDoFora,
  lerLinkDaReferencia,
  linhaDaTroca,
  linhaDeUso,
  linkCurto,
  mensagemDoErro,
  MOTIVO_ARMAZENAMENTO_DO_APP,
  MOTIVO_NAO_E_VIDEO,
  MOTIVO_SEM_HTTPS,
  MOTIVO_SEM_LINK,
  MOTIVO_TIKTOK_YOUTUBE,
  mudarPlano,
  opcaoDoCampo,
  planoDepoisDeApagar,
  podeLimpar,
  precoDaLeitura,
  proximoDepoisDeLer,
  rotuloDoCampo,
  tempoDoPlano,
  textoDaConfirmacao,
} from "@/lib/referencia-de-video";

const ESTILO: EstiloDaReferencia = {
  versao: 1,
  duracao_s: 15,
  ritmo: "cortes_secos_rapidos",
  planos: [
    {
      inicio_s: 0,
      fim_s: 3,
      enquadramento: "plano_fechado",
      camera: "na_mao",
      luz: "natural_de_lado",
    },
    { inicio_s: 3, fim_s: 7, enquadramento: "plano_medio", camera: "acompanha_de_lado", luz: null },
    { inicio_s: 7, fim_s: 11, enquadramento: null, camera: "parada", luz: null },
  ],
};

describe("lerLinkDaReferencia", () => {
  it("Reel do Instagram: lê pelo Treg, com o custo antes de ler", () => {
    const link = lerLinkDaReferencia(
      "  https://www.instagram.com/estudiopedal/reel/DQx7kPzj2Lm/?igsh=abc  ",
    );
    expect(link).toEqual({
      ok: true,
      url: "https://www.instagram.com/reel/DQx7kPzj2Lm/",
      plataforma: "instagram",
      rotulo: "Reel do Instagram",
      autor: "estudiopedal",
      // até: o reserva (ScrapeCreators) somado, da mesma tabela do Criar
      custo: { leitura: { por: "Treg · TikHub", usd: 0.001, ate_usd: 0.00288 } },
    });
  });

  it("post e vídeo do Instagram também entram, com o rótulo de cada um", () => {
    const post = lerLinkDaReferencia("instagram.com/p/DAx7kQ2vR9/");
    expect(post).toMatchObject({ ok: true, plataforma: "instagram", rotulo: "Post do Instagram" });
    const tv = lerLinkDaReferencia("https://www.instagram.com/tv/CXy12ab/");
    expect(tv).toMatchObject({ ok: true, rotulo: "Vídeo do Instagram", autor: null });
  });

  it("link direto do arquivo de vídeo: sem custo de leitura, a query não atrapalha", () => {
    for (const ext of ["mp4", "MOV", "webm"]) {
      const link = lerLinkDaReferencia(`https://cdn.exemplo.com/videos/ref.${ext}?token=abc#t=2`);
      expect(link).toMatchObject({
        ok: true,
        plataforma: "link",
        rotulo: "Arquivo de vídeo",
        autor: null,
        custo: { leitura: null },
      });
    }
    // a query fica no endereço (link assinado precisa dela); só o # sai
    const assinado = lerLinkDaReferencia("https://cdn.exemplo.com/ref.mp4?token=abc");
    expect(assinado.ok && assinado.url).toBe("https://cdn.exemplo.com/ref.mp4?token=abc");
  });

  it("arquivo de vídeo sem https: pede o endereço seguro", () => {
    expect(lerLinkDaReferencia("http://cdn.exemplo.com/ref.mp4")).toEqual({
      ok: false,
      motivo: MOTIVO_SEM_HTTPS,
    });
  });

  it("TikTok e YouTube ainda não são lidos", () => {
    for (const texto of [
      "https://www.tiktok.com/@perfil/video/7350000000000000000",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/abc123",
      "https://www.youtube.com/@canal",
    ]) {
      expect(lerLinkDaReferencia(texto)).toEqual({ ok: false, motivo: MOTIVO_TIKTOK_YOUTUBE });
    }
    expect(MOTIVO_TIKTOK_YOUTUBE).toBe(
      "TikTok e YouTube ainda não são lidos. Cole o link de um Reel do Instagram ou o link direto do arquivo de vídeo.",
    );
  });

  it("vazio ou texto que não é link: pede o link", () => {
    for (const texto of ["", "   ", "um vídeo de bike", "3.5"]) {
      expect(lerLinkDaReferencia(texto)).toEqual({ ok: false, motivo: MOTIVO_SEM_LINK });
    }
    expect(MOTIVO_SEM_LINK).toBe("Cole o link de um vídeo.");
  });

  it("vídeo guardado no app (armazenamento do Supabase) ainda não serve de referência", () => {
    for (const texto of [
      "https://abcdefghijklmnop.supabase.co/storage/v1/object/public/renders/cena.mp4",
      "https://abcdefghijklmnop.supabase.co/storage/v1/object/sign/renders/cena.webm?token=x",
      "http://abcdefghijklmnop.supabase.co/storage/v1/object/public/renders/cena.mp4",
      "olha esta: https://abcdefghijklmnop.supabase.co/storage/v1/object/public/renders/cena.mp4.",
    ]) {
      expect(lerLinkDaReferencia(texto)).toEqual({
        ok: false,
        motivo: MOTIVO_ARMAZENAMENTO_DO_APP,
      });
    }
    expect(MOTIVO_ARMAZENAMENTO_DO_APP).toBe(
      "Vídeos guardados no app ainda não servem de referência. Cole o link de um Reel do Instagram ou de um arquivo de vídeo público.",
    );
    // outro domínio com supabase no nome não é o armazenamento do app
    expect(lerLinkDaReferencia("https://supabase.co.exemplo.com/ref.mp4")).toMatchObject({
      ok: true,
    });
  });

  it("post (/p/) do Instagram é reconhecido; reel, tv e arquivo não", () => {
    expect(ehPostDoInstagram("https://www.instagram.com/p/DAx7kQ2vR9/")).toBe(true);
    expect(ehPostDoInstagram("https://www.instagram.com/reel/DQx7kPzj2Lm/")).toBe(false);
    expect(ehPostDoInstagram("https://www.instagram.com/tv/CXy12ab/")).toBe(false);
    expect(ehPostDoInstagram("https://cdn.exemplo.com/p/ref.mp4")).toBe(false);
    expect(ehPostDoInstagram("não é link")).toBe(false);
  });

  it("link que não é de vídeo (site, perfil, LinkedIn, X) diz o que dá para ler", () => {
    for (const texto of [
      "https://www.exemplo.com/artigo",
      "https://www.instagram.com/estudiopedal/",
      "https://www.linkedin.com/posts/hubspot_hubspot-activity-7520919497038557184-v_9-",
      "https://x.com/perfil/status/123",
      "https://cdn.exemplo.com/foto.jpg",
    ]) {
      expect(lerLinkDaReferencia(texto)).toEqual({ ok: false, motivo: MOTIVO_NAO_E_VIDEO });
    }
  });
});

describe("textos de custo e do selo", () => {
  it("preço da leitura, com o custo potencial do reserva", () => {
    expect(precoDaLeitura({ por: "Treg · TikHub", usd: 0.001, ate_usd: 0.00288 })).toBe(
      "US$ 0,001 (até US$ 0,003 se o primeiro provedor falhar) · sua conta Treg",
    );
    // sem reserva mais caro: só o preço
    expect(precoDaLeitura({ por: "Treg · TikHub", usd: 0.001, ate_usd: 0.001 })).toBe(
      "US$ 0,001 · sua conta Treg",
    );
    expect(custoComReserva({ por: "Treg · TikHub", usd: 0.001, ate_usd: 0.00288 })).toBe(
      "US$ 0,001 (até US$ 0,003 se o primeiro provedor falhar)",
    );
    expect(precoDaLeitura(null)).toBe("Sem custo de leitura");
  });

  it("texto da confirmação: o que é lido, custo com reserva, créditos, tempo e não sair da tela", () => {
    const reel = lerLinkDaReferencia("https://www.instagram.com/estudiopedal/reel/DQx7kPzj2Lm/");
    expect(reel.ok && textoDaConfirmacao(reel, "Gemini 3.8 Flash")).toBe(
      "Lemos o reel do Instagram de @estudiopedal e a IA inclusa (Gemini 3.8 Flash) assiste o vídeo para copiar só o estilo. A leitura custa US$ 0,001 (até US$ 0,003 se o primeiro provedor falhar), descontados da sua conta Treg; a análise consome créditos de IA do Lovable, sem estimativa. Leva até 2 minutos. Fique nesta tela até terminar: se sair, a leitura se perde.",
    );
    const arquivo = lerLinkDaReferencia("https://cdn.exemplo.com/ref.mp4");
    expect(arquivo.ok && textoDaConfirmacao(arquivo, "Gemini 3.8 Flash")).toBe(
      "Lemos o arquivo de vídeo e a IA inclusa (Gemini 3.8 Flash) assiste o vídeo para copiar só o estilo. Sem custo de leitura; a análise consome créditos de IA do Lovable, sem estimativa. Leva até 2 minutos. Fique nesta tela até terminar: se sair, a leitura se perde.",
    );
  });

  it("post de foto (/p/): a confirmação avisa que a leitura é cobrada mesmo sem vídeo", () => {
    const post = lerLinkDaReferencia("https://www.instagram.com/p/DAx7kQ2vR9/");
    const texto = post.ok ? textoDaConfirmacao(post, "Gemini 3.8 Flash") : "";
    expect(texto).toContain(
      "sem estimativa. Se o post não tiver vídeo, a leitura é cobrada e não serve. Leva até 2 minutos.",
    );
    const reel = lerLinkDaReferencia("https://www.instagram.com/reel/DQx7kPzj2Lm/");
    expect(reel.ok && textoDaConfirmacao(reel, "Gemini 3.8 Flash")).not.toContain(
      "Se o post não tiver vídeo",
    );
  });

  it("erro para quem não é admin: sem crédito de IA ou token recusado, troca pelo pedido ao administrador", () => {
    const semCredito =
      "A IA inclusa está sem créditos. Coloque créditos de IA no workspace do Lovable e tente de novo.";
    const pedido = mensagemDoErro(semCredito, "credits_exhausted", false);
    expect(pedido).toContain("Peça a um administrador");
    expect(pedido).not.toContain("Coloque créditos");
    expect(mensagemDoErro(semCredito, "credits_exhausted", true)).toBe(semCredito);
    const token = mensagemDoErro(
      "O Treg recusou o token. Confira o token em Ajustes › Integrações.",
      "not_connected",
      false,
    );
    expect(token).toContain("Peça a um administrador");
    expect(token).not.toContain("Confira o token");
    expect(token).toContain("link direto do arquivo de vídeo");
    expect(mensagemDoErro("A leitura demorou demais.", "invalid_input", false)).toBe(
      "A leitura demorou demais.",
    );
    expect(mensagemDoErro("Sem conexão.", null, false)).toBe("Sem conexão.");
  });

  it("planos com tempos trocados ou repetidos têm frase própria, não a das listas", () => {
    expect(frasesDoFora(["plano 2: fim antes do começo", "1 plano(s) por cima de outro"])).toEqual([
      "Alguns planos tinham tempos trocados ou repetidos e ficaram de fora.",
    ]);
    expect(frasesDoFora(["plano 1, câmera: xx"])).toEqual([
      "Parte da leitura não coube nas listas e ficou de fora.",
    ]);
  });

  it("confirmação sem envio avisa que o estilo ainda não muda o prompt", () => {
    const link = lerLinkDaReferencia("https://cdn.exemplo.com/v.mp4");
    if (!link.ok) throw new Error(link.motivo);
    expect(textoDaConfirmacao(link, "Gemini 3.8 Flash", false)).toContain(
      "ainda não muda o prompt das cenas",
    );
    expect(textoDaConfirmacao(link, "Gemini 3.8 Flash", true)).not.toContain("ainda não muda");
  });

  it("motivos do envio: um por linha, com ponto final; o ritmo de plano único vira nota única", () => {
    expect(
      foraDoEnvio([
        "Luz: o quadro inicial já define.",
        "Ritmo: esta cena tem um plano só.",
        "Câmera: você já escreveu a câmera no texto",
        "Luz: o quadro inicial já define.",
        "  ",
      ]),
    ).toEqual({
      frases: ["Luz: o quadro inicial já define.", "Câmera: você já escreveu a câmera no texto."],
      ritmoSoComVariosPlanos: true,
    });
    expect(foraDoEnvio([])).toEqual({ frases: [], ritmoSoComVariosPlanos: false });
    expect(foraDoEnvio(["Ritmo: passaria do tamanho ideal para este modelo."]).frases).toEqual([
      "Ritmo: passaria do tamanho ideal para este modelo.",
    ]);
  });

  it("link curto, sem https, www, query e barra final", () => {
    expect(linkCurto("https://www.instagram.com/reel/DQx7kPzj2Lm/")).toBe(
      "instagram.com/reel/DQx7kPzj2Lm",
    );
    expect(
      linkCurto("https://cdn.exemplo.com/videos/uma-referencia-bem-comprida.mp4?token=1"),
    ).toBe("cdn.exemplo.com/videos/uma-refere…");
    expect(linkCurto(null)).toBe("Arquivo de vídeo");
  });

  it("linha de uso: com envio, o formato do modelo; sem envio, não promete o que não acontece", () => {
    expect(linhaDeUso("Kling 4.0", true)).toBe(
      "A IA assistiu a referência e escreve câmera, luz e ritmo no prompt, no formato do Kling 4.0.",
    );
    expect(linhaDeUso("  ", true)).toBe(
      "A IA assistiu a referência e escreve câmera, luz e ritmo no prompt, no formato do modelo escolhido.",
    );
    for (const modelo of ["Kling 4.0", ""]) {
      expect(linhaDeUso(modelo, false)).toBe(
        "Estilo guardado neste vídeo. Por enquanto ele ainda não muda o prompt das cenas.",
      );
    }
  });

  it("próximo passo depois de ler: gerar só com envio", () => {
    expect(proximoDepoisDeLer(true)).toBe("Próximo: escreva a cena e gere.");
    expect(proximoDepoisDeLer(false)).toBe("Próximo: confira os planos em Ver estilo.");
  });

  it("o que ficou de fora vira uma frase por tipo, sem repetir", () => {
    expect(frasesDoFora([])).toEqual([]);
    expect(frasesDoFora(["plano 9: depois de 60 s", "plano 10: depois de 60 s"])).toEqual([
      "A parte depois de 60 s não foi lida.",
    ]);
    expect(frasesDoFora(["3 plano(s) além dos 8 primeiros"])).toEqual([
      "Só os 8 primeiros planos foram usados.",
    ]);
    expect(
      frasesDoFora([
        "plano 2, luz: neon",
        "ritmo: frenetico",
        "3 plano(s) além dos 8 primeiros",
        "plano 11: depois de 60 s",
        "1 plano(s) por cima de outro",
      ]),
    ).toEqual([
      "A parte depois de 60 s não foi lida.",
      "Só os 8 primeiros planos foram usados.",
      "Alguns planos tinham tempos trocados ou repetidos e ficaram de fora.",
      "Parte da leitura não coube nas listas e ficou de fora.",
    ]);
  });

  it("linha da troca de modelo", () => {
    expect(linhaDaTroca("Runway Gen-4.5", "Wan 3")).toBe(
      "Você trocou o Runway Gen-4.5 pelo Wan 3. A referência não foi lida de novo e nada foi cobrado.",
    );
  });

  it("tempo do plano com vírgula", () => {
    expect(tempoDoPlano({ inicio_s: 0, fim_s: 3 })).toBe("0 a 3 s");
    expect(tempoDoPlano({ inicio_s: 2.5, fim_s: 7.25 })).toBe("2,5 a 7,3 s");
  });

  it("rótulo da lista fechada e das opções", () => {
    expect(rotuloDoCampo("enquadramento", "plano_fechado")).toBe("Plano fechado");
    expect(rotuloDoCampo("camera", "na_mao")).toBe("Câmera: na mão");
    expect(rotuloDoCampo("luz", "estudio")).toBe("Luz: de estúdio");
    expect(rotuloDoCampo("luz", null)).toBe("Luz: não definida");
    expect(rotuloDoCampo("camera", "constructor")).toBe("Câmera: não definida");
    expect(opcaoDoCampo("camera", "panoramica")).toBe("Gira no eixo");
    expect(opcaoDoCampo("enquadramento", "detalhe")).toBe("Detalhe");
  });
});

describe("mudarPlano", () => {
  it("troca um valor sem mexer no estilo de entrada", () => {
    const antes = structuredClone(ESTILO);
    const depois = mudarPlano(ESTILO, 1, "luz", "contraluz");
    expect(depois.planos[1].luz).toBe("contraluz");
    expect(depois.planos[0]).toEqual(ESTILO.planos[0]);
    expect(depois).not.toBe(ESTILO);
    expect(ESTILO).toEqual(antes);
  });

  it("Não definir tira o valor quando o plano ainda diz outra coisa", () => {
    const depois = mudarPlano(ESTILO, 0, "camera", null);
    expect(depois.planos[0].camera).toBeNull();
    expect(depois.planos).toHaveLength(3);
  });

  it("não deixa o plano vazio: tirar o único valor devolve o mesmo estilo", () => {
    expect(podeLimpar(ESTILO.planos[2], "camera")).toBe(false);
    expect(podeLimpar(ESTILO.planos[2], "luz")).toBe(true);
    expect(mudarPlano(ESTILO, 2, "camera", null)).toBe(ESTILO);
  });

  it("valor fora da lista, plano que não existe ou valor igual: o mesmo estilo", () => {
    expect(mudarPlano(ESTILO, 0, "camera", "drone_fpv")).toBe(ESTILO);
    expect(mudarPlano(ESTILO, 0, "camera", "constructor")).toBe(ESTILO);
    expect(mudarPlano(ESTILO, 7, "luz", "dura")).toBe(ESTILO);
    expect(mudarPlano(ESTILO, 0, "camera", "na_mao")).toBe(ESTILO);
  });

  it("mantém ritmo, duração e a ordem dos planos", () => {
    const depois = mudarPlano(ESTILO, 2, "enquadramento", "detalhe");
    expect(depois.ritmo).toBe("cortes_secos_rapidos");
    expect(depois.duracao_s).toBe(15);
    expect(depois.planos.map((p) => p.inicio_s)).toEqual([0, 3, 7]);
  });
});

describe("apagarPlano", () => {
  it("apaga o plano escolhido, imutável", () => {
    const antes = structuredClone(ESTILO);
    const depois = apagarPlano(ESTILO, 1);
    expect(depois.planos.map((p) => p.inicio_s)).toEqual([0, 7]);
    expect(depois.duracao_s).toBe(15);
    expect(ESTILO).toEqual(antes);
  });

  it("o último plano não sai, e índice que não existe não muda nada", () => {
    const um: EstiloDaReferencia = { ...ESTILO, planos: [ESTILO.planos[0]] };
    expect(apagarPlano(um, 0)).toBe(um);
    expect(apagarPlano(ESTILO, 5)).toBe(ESTILO);
    expect(apagarPlano(ESTILO, -1)).toBe(ESTILO);
  });

  it("o plano da cena acompanha o apagado", () => {
    // 3 planos, a cena usa o 2 (índice 2); apagar o 0 faz ele subir para 1
    expect(planoDepoisDeApagar(2, 0, 2)).toBe(1);
    // apagar o da cena: vale o que ficou no lugar dele
    expect(planoDepoisDeApagar(1, 1, 2)).toBe(1);
    // apagar o último, que era o da cena: vale o novo último
    expect(planoDepoisDeApagar(2, 2, 2)).toBe(1);
    // apagar um depois do da cena não muda nada
    expect(planoDepoisDeApagar(0, 2, 2)).toBe(0);
  });
});
