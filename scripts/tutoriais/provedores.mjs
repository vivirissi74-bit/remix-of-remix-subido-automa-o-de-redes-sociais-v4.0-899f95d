// Dados de cada vídeo de "como pegar a chave". O console do provedor é
// redesenhado de forma simplificada. Regra (19/11/2026):
// - rótulo confirmado na documentação oficial (ou em guia de terceiro, quando o
//   oficial não nomeia) entra como está;
// - rótulo NÃO confirmado vira genérico ("Create API key", "Create") e a
//   legenda diz só o que é certo; o botão de copiar sem rótulo confirmado é só
//   o ícone. Treg, Higgsfield e HeyGen estão nesse caso: conferir no console de
//   verdade quando alguém estiver logado.
// Os passos por escrito são os mesmos de src/lib/key-tutorials.ts.
//
// A chave nunca é real: aparece sempre mascarada.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Os mesmos logos do app (src/components/brand-icon.tsx e public/brand/integrations).
const icones = readFileSync(join(raiz, "src", "components", "brand-icon.tsx"), "utf8");
function logoSvg(nome) {
  const m = icones.match(
    new RegExp(`\\n  ${nome}: \\{\\s*viewBox: "([^"]+)",\\s*color: "([^"]+)",\\s*d: "([^"]+)"`),
  );
  if (!m) throw new Error(`logo não achado em brand-icon.tsx: ${nome}`);
  return { viewBox: m[1], color: m[2], d: m[3] };
}
function logoImagem(arquivo) {
  const tipo = arquivo.endsWith(".svg") ? "image/svg+xml" : "image/png";
  const b64 = readFileSync(join(raiz, "public", "brand", "integrations", arquivo)).toString(
    "base64",
  );
  return { img: `data:${tipo};base64,${b64}` };
}

// Texto do modal do app: o mesmo de src/lib/integrations.ts (nome, quando, campo).
const integracoes = readFileSync(join(raiz, "src", "lib", "integrations.ts"), "utf8");
function app(id) {
  const bloco = integracoes.match(
    new RegExp(`\\{\\s*\\n\\s*id: "${id}",([\\s\\S]*?)\\n  \\},`),
  )?.[1];
  if (!bloco) throw new Error(`integração não achada: ${id}`);
  const campo = (k) => bloco.match(new RegExp(`${k}:\\s*\\n?\\s*"([^"]*)"`))?.[1];
  const nome = campo("name");
  const quando = campo("when");
  return {
    nome,
    // o app mostra o preço em real com a cotação do dia (textoEmReal); o vídeo
    // não tem como saber a cotação, então fica só a primeira frase
    descricao: quando.includes("US$") ? quando.split(". ")[0] + "." : quando,
    rotulo: campo("label"),
    placeholder: campo("placeholder"),
    conectado: `${nome} conectado.`,
  };
}

function tema(base, extra = {}) {
  return { ...base, ...extra };
}
const CLARO = {
  fundo: "#ffffff",
  lateral: "#f7f7f8",
  texto: "#0d0d0d",
  suave: "#6e6e80",
  borda: "rgba(0,0,0,0.10)",
  "borda-forte": "rgba(0,0,0,0.18)",
  ativo: "rgba(0,0,0,0.06)",
  dialogo: "#ffffff",
  campo: "#ffffff",
  destaque: "#0d0d0d",
  "destaque-texto": "#ffffff",
  "destaque-borda": "#0d0d0d",
  "destaque-anel": "rgba(0,0,0,0.10)",
  raio: "10px",
};
const ESCURO = {
  fundo: "#0d0d0f",
  lateral: "#141417",
  texto: "#f4f4f5",
  suave: "#9b9ba3",
  borda: "rgba(255,255,255,0.10)",
  "borda-forte": "rgba(255,255,255,0.20)",
  ativo: "rgba(255,255,255,0.08)",
  dialogo: "#18181b",
  campo: "#0f0f11",
  destaque: "#f4f4f5",
  "destaque-texto": "#0d0d0f",
  "destaque-borda": "#f4f4f5",
  "destaque-anel": "rgba(255,255,255,0.18)",
  raio: "10px",
};

const NOME_DA_CHAVE = "Automação de Redes Sociais";
const FIM = "Próximo: conecte os outros serviços que for usar.";
const COLAR = "Cole no app e clique em [Conectar]";

export const PROVEDORES = {
  openai: {
    tituloGancho: "Sua chave da OpenAI em 4 passos",
    linhaGancho: "Do site da OpenAI até o app",
    linhaFim: FIM,
    url: "platform.openai.com",
    logo: logoSvg("openai"),
    console: {
      marca: "OpenAI Platform",
      tema: CLARO,
      menu: [
        { rotulo: "Dashboard" },
        { rotulo: "Usage" },
        { rotulo: "API keys" },
        { rotulo: "Settings" },
      ],
      menuInicial: 0,
      menuAlvo: 2,
      inicioTitulo: "Dashboard",
      inicioTexto: "",
      paginaTitulo: "API keys",
      paginaTexto: "",
      criar: "+ Create new secret key",
      lista: [
        ["Name", "Secret key"],
        ["Chave antiga", "sk-...••••"],
      ],
      dialogoTitulo: "Create new secret key",
      dialogoNota: "",
      campos: [
        { rotulo: "Name", digitar: NOME_DA_CHAVE },
        { rotulo: "Project", valor: "Default project", seletor: true },
        { rotulo: "Permissions", valor: "All", seletor: true },
      ],
      cancelar: "Cancel",
      confirmar: "Create secret key",
    },
    revelar: {
      titulo: "Save your key",
      nota: "",
      linhas: [{ valor: "sk-proj-••••••••••••••••••••••" }],
      copiar: null,
      fechar: "Done",
    },
    app: app("openai"),
    passos: [
      "Entre em [platform.openai.com] e abra [API keys]",
      "[Create new secret key], dê um nome e confirme",
      "Copie a chave. Ela só aparece uma vez",
      COLAR,
    ],
    fontes: [
      "https://developers.openai.com/api/docs/quickstart",
      "https://help.openai.com/en/articles/8867743-assign-api-key-permissions",
      "https://docs.stackone.com/connectors/openai/guides/link-account/user-api-key.md",
    ],
  },

  anthropic: {
    tituloGancho: "Sua chave do Claude em 4 passos",
    linhaGancho: "Do Claude Console até o app",
    linhaFim: FIM,
    url: "platform.claude.com",
    logo: logoSvg("claude"),
    console: {
      marca: "Claude Console",
      tema: tema(CLARO, {
        fundo: "#faf9f5",
        lateral: "#f0eee6",
        texto: "#141413",
        suave: "#6b6a65",
        destaque: "#141413",
        "destaque-borda": "#141413",
        dialogo: "#faf9f5",
        campo: "#ffffff",
      }),
      menu: [
        { rotulo: "Dashboard" },
        { rotulo: "Workbench" },
        { grupo: "Settings" },
        { rotulo: "API keys" },
        { rotulo: "Billing" },
      ],
      menuInicial: 0,
      menuAlvo: 3,
      inicioTitulo: "Dashboard",
      inicioTexto: "",
      paginaTitulo: "API keys",
      paginaTexto: "",
      criar: "Create key",
      vazio: "",
      lista: [["Name", "Key"]],
      dialogoTitulo: "Create key",
      dialogoNota: "",
      campos: [
        { rotulo: "Name", digitar: NOME_DA_CHAVE },
        { rotulo: "Expiration", valor: "Never", seletor: true },
      ],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "Save your API key",
      nota: "",
      linhas: [{ valor: "sk-ant-api03-••••••••••••••••••" }],
      copiar: null,
      fechar: "Close",
    },
    app: app("anthropic"),
    passos: [
      "Em [platform.claude.com], abra [Settings › API keys]",
      "[Create key], dê um nome e confirme",
      "Copie a chave. Ela só aparece uma vez",
      COLAR,
    ],
    fontes: [
      "https://platform.claude.com/docs/en/get-api-key",
      "https://platform.claude.com/docs/en/manage-claude/authentication",
    ],
  },

  zernio: {
    tituloGancho: "Sua chave do Zernio em 4 passos",
    linhaGancho: "Do painel do Zernio até o app",
    linhaFim: FIM,
    url: "zernio.com/dashboard",
    logo: logoSvg("zernio"),
    console: {
      marca: "Zernio",
      tema: tema(CLARO, {
        destaque: "#EB3514",
        "destaque-borda": "#EB3514",
        "destaque-anel": "rgba(235,53,20,0.18)",
      }),
      menu: [
        { rotulo: "Dashboard" },
        { rotulo: "Posts" },
        { rotulo: "Accounts" },
        { rotulo: "API keys" },
      ],
      menuInicial: 0,
      menuAlvo: 3,
      inicioTitulo: "Dashboard",
      inicioTexto: "",
      paginaTitulo: "API keys",
      paginaTexto: "",
      criar: "Create API key",
      lista: [["Name", "Key"]],
      dialogoTitulo: "Create API key",
      dialogoNota: "",
      campos: [{ rotulo: "Name", digitar: NOME_DA_CHAVE }],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "Copy the key now",
      nota: "",
      linhas: [{ valor: "sk_••••••••••••••••••••••••••" }],
      copiar: null,
      fechar: "Close",
    },
    app: app("zernio"),
    passos: [
      "No painel do Zernio, abra a aba [API keys]",
      "[Create API key], dê um nome e confirme",
      "Copie a chave agora. Ela não aparece de novo",
      COLAR,
    ],
    fontes: ["https://docs.zernio.com/quickstart", "https://docs.zernio.com/management/api-keys"],
  },

  treg: {
    tituloGancho: "Sua chave do Treg em 4 passos",
    linhaGancho: "Do painel do Treg até o app",
    linhaFim: FIM,
    url: "treg.to/app",
    logo: logoImagem("treg.svg"),
    console: {
      marca: "Treg",
      tema: CLARO,
      menu: [
        { rotulo: "Getting started" },
        { rotulo: "Usage" },
        { rotulo: "API keys" },
        { rotulo: "Billing" },
      ],
      menuInicial: 0,
      menuAlvo: 2,
      inicioTitulo: "Getting started",
      inicioTexto: "",
      paginaTitulo: "API keys",
      paginaTexto: "",
      criar: "Create API key",
      lista: [["Name", "Key"]],
      dialogoTitulo: "Create API key",
      dialogoNota: "",
      campos: [{ rotulo: "Name", digitar: NOME_DA_CHAVE }],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "API key",
      nota: "",
      linhas: [{ valor: "••••••••••••••••••••••••••••" }],
      copiar: null,
      fechar: "Close",
    },
    app: app("treg"),
    passos: [
      "Entre em [treg.to/app] com a sua conta",
      "Crie uma chave de API com um nome",
      "Copie a chave",
      COLAR,
    ],
    fontes: [
      "https://treg.to/docs",
      "https://treg.to/llms.txt",
      "https://github.com/superdesigndev/treg/blob/main/USAGE.md",
    ],
  },

  higgsfield: {
    tituloGancho: "Sua chave do Higgsfield em 4 passos",
    linhaGancho: "Do console da API do Higgsfield até o app",
    linhaFim: FIM,
    url: "open.higgsfield.ai",
    logo: logoImagem("higgsfield.png"),
    console: {
      marca: "Higgsfield API",
      tema: tema(ESCURO, {
        destaque: "#D1FE17",
        "destaque-texto": "#0b0b0b",
        "destaque-borda": "#D1FE17",
        "destaque-anel": "rgba(209,254,23,0.25)",
      }),
      menu: [
        { rotulo: "Home" },
        { rotulo: "Usage" },
        { rotulo: "API keys" },
        { rotulo: "Billing" },
      ],
      menuInicial: 0,
      menuAlvo: 2,
      inicioTitulo: "Home",
      inicioTexto: "",
      paginaTitulo: "API keys",
      paginaTexto: "",
      criar: "Create API key",
      lista: [["Name", "Key ID"]],
      dialogoTitulo: "Create API key",
      dialogoNota: "",
      campos: [{ rotulo: "Name", digitar: NOME_DA_CHAVE }],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "API key",
      nota: "",
      linhas: [
        { rotulo: "Key ID", valor: "••••••••-••••-••••-••••" },
        { rotulo: "Secret", valor: "••••••••••••••••••••••" },
      ],
      copiar: null,
      fechar: "Close",
    },
    app: app("higgsfield"),
    passos: [
      "Entre em [open.higgsfield.ai], na sua conta da API",
      "Crie uma chave de API com um nome",
      "Copie o [Key ID] e o [Secret]. Só aparecem uma vez",
      "Cole como [id:segredo] e clique em [Conectar]",
    ],
    fontes: [
      "https://higgsfield.ai/creator-hub/help-center/integrations/what-is-the-higgsfield-api",
      "https://docs.higgsfield.ai/docs/authentication.md",
    ],
  },

  elevenlabs: {
    tituloGancho: "Sua chave da ElevenLabs em 4 passos",
    linhaGancho: "Do painel da ElevenLabs até o app",
    linhaFim: FIM,
    url: "elevenlabs.io/app",
    logo: logoSvg("elevenlabs"),
    console: {
      marca: "ElevenLabs",
      tema: CLARO,
      menu: [{ rotulo: "Home" }, { rotulo: "Voices" }, { rotulo: "Developers" }],
      menuInicial: 0,
      menuAlvo: 2,
      inicioTitulo: "Home",
      inicioTexto: "",
      paginaTitulo: "API Keys",
      paginaTexto: "Developers",
      criar: "+ Create Key",
      lista: [["Name", "Key"]],
      dialogoTitulo: "Create API Key",
      dialogoNota: "",
      campos: [
        { rotulo: "Name", digitar: NOME_DA_CHAVE },
        { rotulo: "Restrict Key", alternar: false },
        { rotulo: "Expire After", valor: "Never", seletor: true },
      ],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "API Key",
      nota: "",
      linhas: [{ valor: "sk_••••••••••••••••••••••••••" }],
      copiar: null,
      fechar: "Close",
    },
    app: app("elevenlabs"),
    passos: [
      "No painel da ElevenLabs, abra [Developers › API Keys]",
      "[Create Key], dê um nome e confirme",
      "Copie a chave. Ela só aparece inteira agora",
      COLAR,
    ],
    fontes: [
      "https://elevenlabs.io/docs/help-center/technical/how-do-i-authorize-myself-using-an-api-key.md",
      "https://elevenlabs.io/docs/overview/administration/workspaces/api-keys.md",
      "https://developer.puter.com/tutorials/how-to-get-elevenlabs-api-key/",
    ],
  },

  heygen: {
    tituloGancho: "Sua chave da HeyGen em 4 passos",
    linhaGancho: "Do painel da HeyGen até o app",
    linhaFim: FIM,
    url: "platform.heygen.com",
    logo: logoImagem("heygen.png"),
    console: {
      marca: "HeyGen",
      tema: tema(CLARO, {
        destaque: "#7559FF",
        "destaque-borda": "#7559FF",
        "destaque-anel": "rgba(117,89,255,0.2)",
      }),
      menu: [
        { rotulo: "Home" },
        { rotulo: "Projects" },
        { rotulo: "Avatars" },
        { rotulo: "Developers" },
      ],
      menuInicial: 0,
      menuAlvo: 3,
      inicioTitulo: "Home",
      inicioTexto: "",
      paginaTitulo: "API keys",
      paginaTexto: "Developers",
      criar: "Create API key",
      lista: [["Name", "Key"]],
      dialogoTitulo: "Create API key",
      dialogoNota: "",
      campos: [{ rotulo: "Permissions", valor: "Full access", seletor: true }],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "API key",
      nota: "",
      linhas: [{ valor: "••••••••••••••••••••••••••••" }],
      copiar: null,
      fechar: "Close",
    },
    app: app("heygen"),
    passos: [
      "Na HeyGen, abra [Developers › API keys]",
      "Gere a chave de API",
      "Copie a chave. Para ver de novo, só gerando outra",
      COLAR,
    ],
    fontes: [
      "https://developers.heygen.com/docs/api-key.md",
      "https://help.heygen.com/en/articles/10060327-heygen-api-pricing-explained",
    ],
  },

  replicate: {
    tituloGancho: "Sua chave do Replicate em 4 passos",
    linhaGancho: "Do site do Replicate até o app",
    linhaFim: FIM,
    url: "replicate.com/account",
    logo: logoSvg("replicate"),
    console: {
      marca: "Replicate",
      tema: CLARO,
      menu: [
        { rotulo: "Explore" },
        { rotulo: "Predictions" },
        { grupo: "Account" },
        { rotulo: "API tokens" },
        { rotulo: "Billing" },
      ],
      menuInicial: 0,
      menuAlvo: 3,
      inicioTitulo: "Explore",
      inicioTexto: "",
      paginaTitulo: "API tokens",
      paginaTexto: "",
      criar: "Create token",
      lista: [
        ["Name", "Token"],
        ["Default", "r8_••••"],
      ],
      dialogoTitulo: "Create token",
      dialogoNota: "",
      campos: [{ rotulo: "Name", digitar: NOME_DA_CHAVE }],
      cancelar: "Cancel",
      confirmar: "Create",
    },
    revelar: {
      titulo: "API token",
      nota: "",
      linhas: [{ valor: "r8_••••••••••••••••••••••••••" }],
      copiar: null,
      fechar: "Close",
    },
    app: app("replicate"),
    passos: [
      "Entre em [replicate.com] e abra [API tokens]",
      "[Create token], dê um nome e confirme",
      "Copie o token. Ele começa com [r8_]",
      COLAR,
    ],
    fontes: [
      "https://replicate.com/docs/topics/security/api-tokens.md",
      "https://replicate.com/docs/topics/billing",
    ],
  },
};
