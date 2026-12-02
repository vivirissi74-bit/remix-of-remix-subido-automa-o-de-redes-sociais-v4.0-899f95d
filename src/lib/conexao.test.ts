import { describe, expect, it } from "vitest";

import {
  CRITICAS,
  REQUISITOS,
  decidirTrava,
  decidirUmaDas,
  estadoDaConexao,
  estadoDaConsulta,
  estadoDaIa,
  estadoDaMontagem,
  faltas,
  faltamParaUrl,
  integracaoDoDriver,
  lerFaltam,
  listaDeAlternativas,
  listaDeNomes,
  nomeComArtigo,
  textoDoPedidoAoAdmin,
  textoDoPedidoDeVarias,
  textoDoPedidoUmaDas,
  validarFaltam,
  type EstadoDaConexao,
} from "./conexao";
import { INTEGRATION_BY_ID, type Integration, type IntegrationId } from "./integrations";

const zernio = INTEGRATION_BY_ID.zernio;
const render = INTEGRATION_BY_ID.render_worker;

/** Consulta respondida, sem carregar nem falhar. */
const pronta = { isLoading: false, isError: false, isFetching: false };

describe("estadoDaConsulta", () => {
  it("carregando é conferindo", () => {
    expect(
      estadoDaConsulta({ ...pronta, isLoading: true, isFetching: true, data: undefined }),
    ).toBe("conferindo");
  });

  it("erro + nova busca (Conferir de novo) é conferindo, não a falha antiga", () => {
    expect(estadoDaConsulta({ ...pronta, isError: true, isFetching: true, data: undefined })).toBe(
      "conferindo",
    );
    expect(estadoDaConsulta({ ...pronta, isError: true, isFetching: true, data: true })).toBe(
      "conferindo",
    );
  });

  it("pendente parada (esperando a sessão, sem dado) é conferindo", () => {
    expect(estadoDaConsulta({ ...pronta, data: undefined })).toBe("conferindo");
  });

  it("leitura falhando é sem verificação, nunca desligado nem ligado", () => {
    expect(estadoDaConsulta({ ...pronta, isError: true, data: undefined })).toBe("sem_verificacao");
    expect(estadoDaConsulta({ ...pronta, isError: true, data: true })).toBe("sem_verificacao");
    expect(estadoDaConsulta({ ...pronta, isError: true, data: false })).toBe("sem_verificacao");
  });

  it("com resposta, ligado ou desligado", () => {
    expect(estadoDaConsulta({ ...pronta, data: true })).toBe("on");
    expect(estadoDaConsulta({ ...pronta, data: false })).toBe("off");
  });
});

describe("estadoDaConexao", () => {
  it("inclusa está sempre ligada, mesmo com a leitura das chaves falhando", () => {
    const gemini = INTEGRATION_BY_ID.lovable;
    expect(estadoDaConexao({ item: gemini, secrets: undefined, ...pronta, isLoading: true })).toBe(
      "on",
    );
    expect(estadoDaConexao({ item: gemini, secrets: undefined, ...pronta, isError: true })).toBe(
      "on",
    );
  });

  it("com a chave salva, ligada; sem ela, desligada", () => {
    expect(estadoDaConexao({ item: zernio, secrets: ["ZERNIO_API_KEY"], ...pronta })).toBe("on");
    expect(estadoDaConexao({ item: zernio, secrets: ["OPENAI_API_KEY"], ...pronta })).toBe("off");
    expect(estadoDaConexao({ item: zernio, secrets: [], ...pronta })).toBe("off");
  });

  it("precisa de todos os campos obrigatórios", () => {
    expect(estadoDaConexao({ item: render, secrets: ["RENDER_WORKER_URL"], ...pronta })).toBe(
      "off",
    );
    expect(
      estadoDaConexao({
        item: render,
        secrets: ["RENDER_WORKER_URL", "RENDER_WORKER_TOKEN"],
        ...pronta,
      }),
    ).toBe("on");
  });

  it("campo opcional não conta", () => {
    const comOpcional: Integration = {
      ...zernio,
      fields: [
        ...(zernio.fields ?? []),
        {
          name: "ELEVEN_VOICE_ID",
          label: "Voz",
          placeholder: "",
          secret: false,
          optional: true,
        },
      ],
    };
    expect(estadoDaConexao({ item: comOpcional, secrets: ["ZERNIO_API_KEY"], ...pronta })).toBe(
      "on",
    );
  });

  it("leitura carregando ou falhando segue a regra única", () => {
    expect(
      estadoDaConexao({
        item: zernio,
        secrets: undefined,
        ...pronta,
        isLoading: true,
        isFetching: true,
      }),
    ).toBe("conferindo");
    expect(estadoDaConexao({ item: zernio, secrets: undefined, ...pronta, isError: true })).toBe(
      "sem_verificacao",
    );
    // falha numa releitura com a lista antiga em mãos: não confia na lista
    expect(
      estadoDaConexao({ item: zernio, secrets: ["ZERNIO_API_KEY"], ...pronta, isError: true }),
    ).toBe("sem_verificacao");
    // "Conferir de novo" depois da falha: carregando
    expect(
      estadoDaConexao({
        item: zernio,
        secrets: undefined,
        ...pronta,
        isError: true,
        isFetching: true,
      }),
    ).toBe("conferindo");
    expect(estadoDaConexao({ item: zernio, secrets: undefined, ...pronta })).toBe("conferindo");
  });

  it("integração sem campo para conferir nunca vira ligada por engano", () => {
    const semCampo: Integration = { ...zernio, kind: "oauth", fields: undefined };
    expect(estadoDaConexao({ item: semCampo, secrets: [], ...pronta })).toBe("sem_verificacao");
  });
});

describe("nomeComArtigo", () => {
  it("usa o artigo e o nome curto de cada serviço", () => {
    expect(nomeComArtigo(INTEGRATION_BY_ID.zernio)).toBe("o Zernio");
    expect(nomeComArtigo(INTEGRATION_BY_ID.treg)).toBe("o Treg");
    expect(nomeComArtigo(INTEGRATION_BY_ID.elevenlabs)).toBe("a ElevenLabs");
    expect(nomeComArtigo(INTEGRATION_BY_ID.heygen)).toBe("a HeyGen");
    expect(nomeComArtigo(INTEGRATION_BY_ID.replicate)).toBe("o Replicate");
    expect(nomeComArtigo(INTEGRATION_BY_ID.higgsfield)).toBe("o Higgsfield");
    expect(nomeComArtigo(INTEGRATION_BY_ID.openai)).toBe("a OpenAI");
  });
});

describe("textoDoPedidoAoAdmin", () => {
  it("monta o pedido com a ação, o objeto e o caminho para o administrador", () => {
    expect(
      textoDoPedidoAoAdmin({
        integracao: zernio,
        acao: "publicar",
        objeto: 'o carrossel "Dia das Mães"',
      }),
    ).toBe(
      'Para eu publicar o carrossel "Dia das Mães", conecte o Zernio na Automação de Redes Sociais, em Ajustes › Integrações › Zernio.',
    );
  });

  it("com objeto, vale só o verbo da ação", () => {
    expect(
      textoDoPedidoAoAdmin({
        integracao: zernio,
        acao: "publicar esta peça",
        objeto: 'a peça "Dia das Mães"',
      }),
    ).toBe(
      'Para eu publicar a peça "Dia das Mães", conecte o Zernio na Automação de Redes Sociais, em Ajustes › Integrações › Zernio.',
    );
  });

  it("com o objeto “esta peça”, a frase não repete nada", () => {
    expect(
      textoDoPedidoAoAdmin({
        integracao: zernio,
        acao: "publicar esta peça",
        objeto: "esta peça",
      }),
    ).toBe(
      "Para eu publicar esta peça, conecte o Zernio na Automação de Redes Sociais, em Ajustes › Integrações › Zernio.",
    );
  });

  it("sem objeto, usa a ação inteira; o caminho leva o nome da tela", () => {
    expect(
      textoDoPedidoAoAdmin({ integracao: INTEGRATION_BY_ID.treg, acao: "ler este post" }),
    ).toBe(
      "Para eu ler este post, conecte o Treg na Automação de Redes Sociais, em Ajustes › Integrações › Treg AI.",
    );
    expect(
      textoDoPedidoAoAdmin({ integracao: INTEGRATION_BY_ID.elevenlabs, acao: "narrar a cena" }),
    ).toContain("conecte a ElevenLabs");
  });

  it("não leva nome nem e-mail de ninguém, nem promessa de tempo", () => {
    const texto = textoDoPedidoAoAdmin({ integracao: zernio, acao: "publicar esta peça" });
    expect(texto).not.toMatch(/@/);
    expect(texto).not.toMatch(/minuto/);
  });
});

describe("REQUISITOS", () => {
  it("publicar precisa do Zernio", () => {
    expect(REQUISITOS.publicar).toEqual(["zernio"]);
  });

  it("toda integração pedida existe no catálogo", () => {
    for (const ids of Object.values(REQUISITOS)) {
      for (const id of ids) expect(INTEGRATION_BY_ID[id], id).toBeDefined();
    }
  });
});

describe("integracaoDoDriver", () => {
  it("driver por chave aponta a integração que guarda a chave", () => {
    expect(integracaoDoDriver("openai")).toBe("openai");
    expect(integracaoDoDriver("anthropic")).toBe("anthropic");
    expect(integracaoDoDriver("xai")).toBe("xai");
  });

  it("IA inclusa, papel no padrão ou driver desconhecido não pedem chave", () => {
    expect(integracaoDoDriver("lovable-gateway")).toBeNull();
    expect(integracaoDoDriver(undefined)).toBeNull();
    expect(integracaoDoDriver("outro")).toBeNull();
    // chave herdada de Object não é driver
    expect(integracaoDoDriver("toString")).toBeNull();
  });

  it("toda integração devolvida existe no catálogo", () => {
    for (const driver of ["openai", "anthropic", "xai"]) {
      const id = integracaoDoDriver(driver);
      expect(id && INTEGRATION_BY_ID[id], driver).toBeDefined();
    }
  });
});

describe("estadoDaIa", () => {
  const base = { lendoEscolha: false, escolhaFalhou: false } as const;

  it("lendo a escolha de Ajustes › IA é conferindo, seja qual for a chave", () => {
    expect(estadoDaIa({ ...base, lendoEscolha: true, integracao: null, estadoDaChave: "on" })).toBe(
      "conferindo",
    );
    expect(
      estadoDaIa({ ...base, lendoEscolha: true, integracao: "openai", estadoDaChave: "off" }),
    ).toBe("conferindo");
  });

  it("a escolha não veio: sem verificação, nunca ligada por engano", () => {
    expect(
      estadoDaIa({ ...base, escolhaFalhou: true, integracao: null, estadoDaChave: "on" }),
    ).toBe("sem_verificacao");
  });

  it("IA inclusa está sempre ligada, mesmo com a leitura das chaves falhando", () => {
    expect(estadoDaIa({ ...base, integracao: null, estadoDaChave: "sem_verificacao" })).toBe("on");
    expect(estadoDaIa({ ...base, integracao: null, estadoDaChave: "off" })).toBe("on");
  });

  it("IA por chave segue o estado da chave", () => {
    expect(estadoDaIa({ ...base, integracao: "openai", estadoDaChave: "off" })).toBe("off");
    expect(estadoDaIa({ ...base, integracao: "openai", estadoDaChave: "on" })).toBe("on");
    expect(estadoDaIa({ ...base, integracao: "openai", estadoDaChave: "conferindo" })).toBe(
      "conferindo",
    );
    expect(estadoDaIa({ ...base, integracao: "openai", estadoDaChave: "sem_verificacao" })).toBe(
      "sem_verificacao",
    );
  });
});

describe("faltas", () => {
  /** estadoDe a partir de um mapa; o que não está no mapa está ligado */
  const estados =
    (mapa: Partial<Record<IntegrationId, EstadoDaConexao>>) =>
    (id: IntegrationId): EstadoDaConexao =>
      mapa[id] ?? "on";

  it("todas ligadas: nada falta, nada conferindo", () => {
    expect(faltas(["replicate", "elevenlabs"], estados({}))).toEqual({
      faltam: [],
      conferindo: false,
      semVerificacao: false,
    });
  });

  it("uma desligada entra em faltam", () => {
    expect(faltas(["replicate", "elevenlabs"], estados({ elevenlabs: "off" }))).toEqual({
      faltam: ["elevenlabs"],
      conferindo: false,
      semVerificacao: false,
    });
  });

  it("uma conferindo não vira falta nem libera", () => {
    const r = faltas(["higgsfield", "elevenlabs"], estados({ higgsfield: "conferindo" }));
    expect(r.faltam).toEqual([]);
    expect(r.conferindo).toBe(true);
    expect(r.semVerificacao).toBe(false);
  });

  it("uma sem verificação não vira falta nem libera", () => {
    const r = faltas(["replicate"], estados({ replicate: "sem_verificacao" }));
    expect(r.faltam).toEqual([]);
    expect(r.conferindo).toBe(false);
    expect(r.semVerificacao).toBe(true);
  });

  it("combinações: guarda a ordem pedida e não repete", () => {
    expect(
      faltas(
        ["replicate", "elevenlabs", "replicate", "higgsfield", "heygen"],
        estados({
          replicate: "off",
          elevenlabs: "conferindo",
          higgsfield: "off",
          heygen: "sem_verificacao",
        }),
      ),
    ).toEqual({ faltam: ["replicate", "higgsfield"], conferindo: true, semVerificacao: true });
  });

  it("lista vazia: nada falta", () => {
    expect(faltas([], estados({ replicate: "off" }))).toEqual({
      faltam: [],
      conferindo: false,
      semVerificacao: false,
    });
  });
});

describe("estadoDaMontagem", () => {
  it("o login antigo do Higgsfield monta, seja qual for o conector", () => {
    for (const claude of ["on", "off", "conferindo", "sem_verificacao"] as const) {
      expect(estadoDaMontagem({ higgsfieldVia: "login", higgsfield: "on", claude })).toBe("on");
    }
  });

  it("só a chave do Higgsfield não basta: precisa do conector do Claude", () => {
    expect(estadoDaMontagem({ higgsfieldVia: "key", higgsfield: "on", claude: "off" })).toBe("off");
    expect(estadoDaMontagem({ higgsfieldVia: "key", higgsfield: "on", claude: "on" })).toBe("on");
  });

  it("sem Higgsfield, o conector decide", () => {
    expect(estadoDaMontagem({ higgsfieldVia: null, higgsfield: "off", claude: "on" })).toBe("on");
    expect(estadoDaMontagem({ higgsfieldVia: null, higgsfield: "off", claude: "off" })).toBe("off");
  });

  it("lendo o conector ou o Higgsfield é conferindo, nunca liberado", () => {
    expect(estadoDaMontagem({ higgsfieldVia: null, higgsfield: "conferindo", claude: "off" })).toBe(
      "conferindo",
    );
    expect(estadoDaMontagem({ higgsfieldVia: "key", higgsfield: "on", claude: "conferindo" })).toBe(
      "conferindo",
    );
  });

  it("leitura falhando nunca vira faltando: sem verificação", () => {
    // o Higgsfield não respondeu: não dá para saber se há login
    expect(
      estadoDaMontagem({ higgsfieldVia: null, higgsfield: "sem_verificacao", claude: "off" }),
    ).toBe("sem_verificacao");
    // o conector não respondeu
    expect(
      estadoDaMontagem({ higgsfieldVia: "key", higgsfield: "on", claude: "sem_verificacao" }),
    ).toBe("sem_verificacao");
    expect(
      estadoDaMontagem({ higgsfieldVia: null, higgsfield: "off", claude: "sem_verificacao" }),
    ).toBe("sem_verificacao");
  });

  it("conector ligado basta, mesmo com o Higgsfield sem verificação", () => {
    expect(
      estadoDaMontagem({ higgsfieldVia: null, higgsfield: "sem_verificacao", claude: "on" }),
    ).toBe("on");
  });
});

describe("CRITICAS", () => {
  it("são as do passo Conexões do onboarding (mude junto com ele)", () => {
    expect(CRITICAS).toEqual([
      "openai",
      "anthropic",
      "zernio",
      "treg",
      "higgsfield",
      "elevenlabs",
      "replicate",
      "heygen",
    ]);
  });

  it("toda crítica existe no catálogo e precisa de chave", () => {
    for (const id of CRITICAS) {
      expect(INTEGRATION_BY_ID[id], id).toBeDefined();
      expect(INTEGRATION_BY_ID[id].kind, id).not.toBe("builtin");
    }
  });
});

describe("decidirTrava", () => {
  it("nada faltando: nenhum", () => {
    expect(decidirTrava({ faltam: [], claudeFalta: false })).toEqual({
      modo: "nenhum",
      criticas: [],
      outras: [],
    });
  });

  it("uma crítica: modal ali mesmo", () => {
    expect(decidirTrava({ faltam: ["replicate"], claudeFalta: false })).toEqual({
      modo: "modal",
      criticas: ["replicate"],
      outras: [],
    });
  });

  it("uma crítica e uma não crítica: modal, e a outra com trava própria", () => {
    expect(decidirTrava({ faltam: ["apify", "elevenlabs"], claudeFalta: false })).toEqual({
      modo: "modal",
      criticas: ["elevenlabs"],
      outras: ["apify"],
    });
  });

  it("só o Claude: o bloco do conector", () => {
    expect(decidirTrava({ faltam: [], claudeFalta: true })).toEqual({
      modo: "conector",
      criticas: [],
      outras: [],
    });
  });

  it("o Claude e mais uma: Ajustes, com a crítica na lista", () => {
    expect(decidirTrava({ faltam: ["replicate"], claudeFalta: true })).toEqual({
      modo: "ajustes",
      criticas: ["replicate"],
      outras: [],
    });
  });

  it("duas críticas e não críticas: Ajustes, e as outras com trava própria", () => {
    expect(
      decidirTrava({
        faltam: ["xai", "replicate", "apify", "elevenlabs"],
        claudeFalta: false,
      }),
    ).toEqual({
      modo: "ajustes",
      criticas: ["replicate", "elevenlabs"],
      outras: ["xai", "apify"],
    });
  });

  it("duas críticas: Ajustes, na ordem do fluxo", () => {
    expect(decidirTrava({ faltam: ["replicate", "elevenlabs"], claudeFalta: false })).toEqual({
      modo: "ajustes",
      criticas: ["replicate", "elevenlabs"],
      outras: [],
    });
  });

  it("não críticas não contam para Ajustes", () => {
    expect(decidirTrava({ faltam: ["xai", "render_worker", "apify"], claudeFalta: false })).toEqual(
      { modo: "nenhum", criticas: [], outras: ["xai", "render_worker", "apify"] },
    );
  });
});

describe("listaDeNomes", () => {
  it("um nome só, sem vírgula", () => {
    expect(listaDeNomes(["replicate"], false)).toBe("o Replicate");
    expect(listaDeNomes([], true)).toBe("o seu Claude");
  });

  it("dois ou mais: vírgulas e “e” antes do último", () => {
    expect(listaDeNomes(["replicate", "elevenlabs"], false)).toBe("o Replicate e a ElevenLabs");
    expect(listaDeNomes(["replicate", "elevenlabs"], true)).toBe(
      "o Replicate, a ElevenLabs e o seu Claude",
    );
  });

  it("vazio sem Claude é texto vazio", () => {
    expect(listaDeNomes([], false)).toBe("");
  });

  it("para quem não é admin, o Claude é o do administrador", () => {
    expect(listaDeNomes(["replicate"], true, "o Claude do administrador")).toBe(
      "o Replicate e o Claude do administrador",
    );
  });
});

describe("textoDoPedidoDeVarias", () => {
  it("lista o que falta e leva o caminho de Ajustes, sem nome de ninguém", () => {
    const texto = textoDoPedidoDeVarias({
      acao: "gerar este vídeo",
      criticas: ["replicate", "elevenlabs"],
      comClaude: true,
    });
    expect(texto).toBe(
      "Para eu gerar este vídeo, conecte o Replicate, a ElevenLabs e o seu Claude na Automação de Redes Sociais, em Ajustes › Integrações.",
    );
    expect(texto).not.toMatch(/@/);
  });
});

describe("?faltam= de Ajustes", () => {
  it("a faixa manda as críticas que faltam e o Claude", () => {
    expect(faltamParaUrl(["replicate", "elevenlabs"], true)).toBe("replicate,elevenlabs,claude");
    expect(faltamParaUrl(["zernio"], false)).toBe("zernio");
  });

  it("valida: só críticas e claude, sem repetir, na ordem recebida", () => {
    expect(validarFaltam("replicate,claude,elevenlabs")).toBe("replicate,claude,elevenlabs");
    expect(validarFaltam("replicate, replicate ,heygen")).toBe("replicate,heygen");
  });

  it("descarta ids desconhecidos e não críticos", () => {
    expect(validarFaltam("replicate,xai,tavily,qualquer,<script>")).toBe("replicate");
    expect(validarFaltam("xai,apify")).toBeUndefined();
    expect(validarFaltam("")).toBeUndefined();
    expect(validarFaltam(42)).toBeUndefined();
    expect(validarFaltam(undefined)).toBeUndefined();
  });

  it("lê a lista separando o conector do Claude", () => {
    expect(lerFaltam("replicate,claude")).toEqual({ criticas: ["replicate"], claude: true });
    expect(lerFaltam("zernio,treg")).toEqual({ criticas: ["zernio", "treg"], claude: false });
    expect(lerFaltam("xai")).toBeNull();
    expect(lerFaltam(undefined)).toBeNull();
  });
});

describe("decidirUmaDas", () => {
  it("libera com qualquer uma ligada, mesmo com a outra lendo ou falhando", () => {
    expect(decidirUmaDas(["off", "on"])).toBe("liberado");
    expect(decidirUmaDas(["conferindo", "on"])).toBe("liberado");
    expect(decidirUmaDas(["on", "sem_verificacao"])).toBe("liberado");
  });
  it("sem nenhuma ligada, espera enquanto alguma está sendo lida", () => {
    expect(decidirUmaDas(["off", "conferindo"])).toBe("conferindo");
    expect(decidirUmaDas(["sem_verificacao", "conferindo"])).toBe("conferindo");
  });
  it("leitura falhando sem nenhuma ligada nunca vira falta", () => {
    expect(decidirUmaDas(["off", "sem_verificacao"])).toBe("sem_verificacao");
  });
  it("todas desligadas é falta", () => {
    expect(decidirUmaDas(["off", "off"])).toBe("falta");
  });
  it("lista vazia é falta (nada liga)", () => {
    expect(decidirUmaDas([])).toBe("falta");
  });
});

describe("listaDeAlternativas e textoDoPedidoUmaDas", () => {
  it("junta com 'ou' e artigo", () => {
    expect(listaDeAlternativas(["elevenlabs", "heygen"])).toBe("a ElevenLabs ou a HeyGen");
    expect(listaDeAlternativas(["replicate"])).toBe("o Replicate");
  });
  it("pedido ao administrador sem nome nem e-mail", () => {
    expect(textoDoPedidoUmaDas({ acao: " criar uma voz ", ids: ["elevenlabs", "heygen"] })).toBe(
      "Para eu criar uma voz, conecte a ElevenLabs ou a HeyGen na Automação de Redes Sociais, em Ajustes › Integrações.",
    );
  });
});
