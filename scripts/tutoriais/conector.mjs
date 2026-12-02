// Dados do vídeo "Como conectar o seu Claude" (conector personalizado).
// O cartão do conector e a tela "Autorizar Claude" usam os textos do app
// (src/components/mcp-connector.tsx e src/routes/_app/autorizar-claude.tsx).
// As telas do Claude são redesenhadas de forma simplificada, com os rótulos
// da documentação oficial (fontes abaixo). Endereços sempre mascarados.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const icones = readFileSync(join(raiz, "src", "components", "brand-icon.tsx"), "utf8");
const claude = icones.match(
  /\n  claude: \{\s*viewBox: "([^"]+)",\s*color: "([^"]+)",\s*d: "([^"]+)"/,
);
if (!claude) throw new Error("logo do Claude não achado em brand-icon.tsx");

const NOME = "Automação de Redes Sociais";

export const CONECTOR = {
  id: "conector-claude",
  tituloGancho: "Conecte o seu Claude em 2 passos",
  linhaGancho: "Conecte o conector e libere o endereço. Sem chave de API.",
  tituloFim: "Pronto: o seu Claude está conectado",
  linhaFim: "Próximo: peça a ele um carrossel ou a edição de um vídeo.",
  logo: { viewBox: claude[1], color: claude[2], d: claude[3] },
  app: {
    titulo: "Claude · conector personalizado",
    estadoAntes: "Não conectado",
    estadoMeio: "Falta 1 passo: liberar o endereço no Claude",
    estadoDepois: "Conectado agora",
    texto:
      "Crie e edite qualquer material e vídeo com a sua assinatura do Claude, sem chave de API. Aprovar e publicar continuam só por aqui.",
    passo1: "Conecte o conector no Claude",
    passo1Feito: "Feito: o conector está na sua conta do Claude.",
    botao: "Conectar ao Claude",
    endereco: "https://••••••••.supabase.co/functions/v1/mcp-server",
    copiarEndereco: "Copiar endereço",
    copiado: "Copiado",
    passo2: "Libere este endereço no Claude",
    passo2Feito: "Feito: o seu Claude baixa e devolve os arquivos por este endereço.",
    dominio: "••••••••.supabase.co",
    copiar: "Copiar",
    abrirRecursos: "Abrir os Recursos do Claude",
    confirmar: "Já adicionei o endereço",
  },
  autorizar: {
    eyebrow: "Ajustes",
    titulo: "Autorizar Claude",
    texto: "Ele vai usar a Automação de Redes Sociais pela sua conta do Claude.",
    itens: ["Criar peças como rascunho", "Editar vídeos em nova versão"],
    nota: "Aprovar e publicar continuam só por aqui. Volta para claude.ai.",
    botao: "Autorizar",
    carregando: "Autorizando…",
    cancelar: "Cancelar",
  },
  // claude.ai em português (22/11/2026): rótulos do catálogo oficial pt-BR
  // (claude.ai/i18n/s/pt-BR.json, casados pelo hash do texto em inglês) e da captura
  // da tela do Samuel (Configurações › Recursos e Sites permitidos), que tem os que o
  // catálogo não traz: "Criar e editar arquivos", "Usar a internet ao criar arquivos"
  // e "Adicionar um site". "Skills", "Plugins" e "Status" são iguais no catálogo pt-BR.
  // Plugins (24/11/2026: a barra lateral tem Plugins e /customize/connectors redireciona
  // para claude.ai/plugins; abas Todos · Conectores · Skills; conector adicionado em
  // "Seus plugins", com Reconectar) e Recursos › Sites permitidos › Gerenciar.
  // REGRAVAR: a composição ainda desenha a tela antiga de Conectores.
  claude: {
    url: "claude.ai/plugins",
    urlRede: "claude.ai/settings/capabilities",
    settings: "Configurações",
    busca: "Procurar",
    menu: [
      { chave: "conta", icone: "conta", rotulo: "Conta" },
      { chave: "cobranca", icone: "cartao", rotulo: "Cobrança" },
      { sep: true },
      { chave: "aparencia", icone: "aparencia", rotulo: "Aparência" },
      { chave: "capacidades", icone: "capacidades", rotulo: "Recursos" },
      { sep: true },
      { chave: "conectores", icone: "plugins", rotulo: "Plugins" },
    ],
    conectoresTitulo: "Plugins",
    abas: ["Todos", "Conectores", "Skills"],
    adicionar: "Adicionar",
    menuProcurar: "Explorar conectores",
    menuCustom: "Adicionar conector personalizado",
    colunaConector: "Seus plugins",
    reconectar: "Reconectar",
    loginExpirado: "Login expirado",
    colunaStatus: "Status",
    dialogoTitulo: "Adicionar conector personalizado",
    campoNome: "Nome",
    campoUrl: "URL do servidor MCP",
    continuar: "Continuar",
    campoLogin: "Autenticação",
    login: "Entrar agora",
    loginDepois: "Fazer login quando necessário",
    semLogin: "Sem login",
    campoOauth: "Cliente OAuth",
    cabecalhos: "Cabeçalhos de requisição",
    cancelar: "Cancelar",
    confirmar: "Adicionar",
    nomeConector: NOME,
    conectar: "Conectar",
    capacidades: "Recursos",
    artefatos: "Artefatos",
    artefatosTexto: "Necessário para “Criar e editar arquivos”",
    arquivos: "Criar e editar arquivos",
    arquivosTexto: "Permita que o Claude crie e edite arquivos que você pode baixar.",
    internet: "Usar a internet ao criar arquivos",
    internetTexto: "Alguns arquivos precisam de ferramentas que o Claude não tem integradas.",
    sites: "Sites permitidos",
    sitesTexto: "Sites de download padrão",
    gerenciar: "Gerenciar",
    quais: "Sites permitidos",
    quaisTexto:
      "O Claude pode baixar ferramentas de uma lista padrão de sites, além de qualquer site que você adicionar abaixo.",
    quaisValor: "Somente sites de download padrão",
    addSite: "Adicionar um site",
    addSitePh: "example.com ou *.example.com",
    addBotao: "Adicionar",
  },
  passos: [
    "No app, clique em [Conectar ao Claude] e em [Abrir no Claude]",
    "Em [Plugins], clique em [Adicionar › Adicionar conector personalizado] e cole",
    "Clique em [Conectar] e, no app, em [Autorizar]",
    "No app, no [passo 2], clique em [Copiar]",
    "Em [Configurações › Recursos › Gerenciar], cole e clique em [Adicionar]",
    "No app, clique em [Já adicionei o endereço]",
  ],
  fontes: [
    "https://claude.ai/i18n/s/pt-BR.json",
    "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp",
    "https://claude.com/docs/connectors/custom/remote-mcp",
    "https://support.claude.com/en/articles/12111783-create-and-edit-files-with-claude",
    "https://claude.com/docs/cowork/guide/network-access",
    // tela nova (a central de ajuda ainda mostra a antiga)
    "https://support.stripo.email/en/articles/15921958-how-to-connect-your-ai-assistant-to-stripo",
    "https://github.com/anthropics/claude-code/issues/107314",
  ],
};
