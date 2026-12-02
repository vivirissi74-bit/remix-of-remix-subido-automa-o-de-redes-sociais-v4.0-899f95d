// A conexão do Claude da pessoa tem 2 passos (22/11/2026, relato do Samuel no Lote 22):
// 1. conectar o conector (o acesso aparece em mcp_tokens);
// 2. liberar o endereço da instância nos Sites permitidos do Claude, senão ele abre
//    o pedido mas não baixa nem devolve arquivo.
// O app não enxerga a lista de sites da conta do Claude: o passo 2 conta quando um
// admin confirma "Já adicionei o endereço". A confirmação vale para o endereço que
// estava na tela (app_settings.claude_rede_liberada); endereço novo pede de novo.

/** A key em app_settings (admin grava, todo usuário logado lê). */
export const REDE_LIBERADA_KEY = "claude_rede_liberada";

export interface RedeLiberada {
  dominio: string;
  em: string;
}

/** Onde a pessoa abre os Recursos do Claude (Configurações › Recursos). */
export const RECURSOS_DO_CLAUDE = "https://claude.ai/settings/capabilities";

/**
 * O caminho dentro do Claude, um clique por linha, com os rótulos da tela em português
 * (catálogo pt-BR do claude.ai e captura da tela do Samuel, 22/11/2026).
 */
export const CAMINHO_DOS_SITES_PERMITIDOS = [
  "No Claude, abra Configurações › Recursos.",
  "Em “Criar e editar arquivos”, ligue “Usar a internet ao criar arquivos”.",
  "Em “Sites permitidos”, clique em Gerenciar.",
  "Em “Adicionar um site”, cole o endereço e clique em Adicionar.",
] as const;

/**
 * Onde a pessoa adiciona e reconecta o conector: a página Plugins do claude.ai
 * (24/11/2026, tela em pt-BR: a barra lateral tem Plugins; /customize/connectors
 * redireciona para cá). Abas Todos · Conectores · Skills, botão Adicionar.
 */
export const PLUGINS_DO_CLAUDE = "https://claude.ai/plugins";

/**
 * Passo 1, com os rótulos da tela do claude.ai em português (24/11/2026): adicionar
 * pela primeira vez, autorizar aqui e, se o conector já estava lá, Reconectar.
 */
export const CAMINHO_DO_CONECTOR = [
  "Clique em Conectar ao Claude e, no aviso, em Abrir no Claude: o endereço já vai copiado.",
  "No Claude, em Plugins, clique em Adicionar › Adicionar conector personalizado, cole o endereço e clique em Adicionar.",
  "Clique em Conectar e, aqui no app, em Autorizar.",
  "Já tinha o conector? Em Plugins, ache-o em Seus plugins e clique em Reconectar.",
] as const;

/** O passo de liberar o endereço, numa linha (página pública e Ajuda). */
export const PASSO_DOS_SITES_PERMITIDOS =
  "Para o Claude abrir os arquivos do app: em Configurações › Recursos › Sites permitidos, clique em Gerenciar, adicione este endereço e volte aqui.";

/** O Claude abre na conta que está no navegador: o aviso antes de abrir. */
export const AVISO_DA_CONTA_CERTA = {
  titulo: "Use a conta certa do Claude",
  texto:
    "O Claude abre na conta que já está aberta neste navegador. Para usar outra conta, abra numa janela anônima.",
  anonima: "Na janela anônima, entre no app com a conta de administrador e siga os passos.",
  rodape: "No Claude, confira o nome da conta no canto de baixo antes de Conectar.",
} as const;

/** O cartão, quando o Claude não terminou a conexão (POST /status). */
export const AVISO_NAO_TERMINOU =
  "O Claude não terminou a conexão. Quase sempre é outra conta do Claude aberta. Tente pela janela anônima.";

/** A página pública que a pessoa abre na janela anônima. */
export const CAMINHO_DA_PAGINA_PUBLICA = "/conectar-claude";

/**
 * O endereço do app para a janela anônima: o publicado (public_app) quando ele é um
 * https de verdade; senão, o da aba aberta. A prévia do Lovable pede login no
 * Lovable numa janela anônima: sem publicado e na prévia, null (a tela diz para
 * abrir o site publicado).
 */
export function linkDaJanelaAnonima(
  publicado: string | null | undefined,
  atual: string,
): string | null {
  let origem: string | null = ehPrevia(atual) ? null : atual;
  if (publicado) {
    try {
      const url = new URL(publicado);
      if (url.protocol === "https:" && !ehPrevia(url.host)) origem = url.origin;
    } catch {
      // fica a da aba
    }
  }
  return origem ? `${origem.replace(/\/$/, "")}${CAMINHO_DA_PAGINA_PUBLICA}` : null;
}

const ehPrevia = (endereco: string) => /lovableproject\.com|id-preview--/.test(endereco);

/** No lugar do botão de copiar, quando não há link que sirva na janela anônima. */
export const SEM_LINK_DA_JANELA_ANONIMA = "Abra o site publicado do app para copiar o link.";

/** O atalho da janela anônima no navegador e no sistema de quem está vendo. */
export function atalhoDaJanelaAnonima(userAgent: string): string {
  const mac = /Macintosh|Mac OS X|iPhone|iPad/.test(userAgent);
  const firefox = /Firefox\//.test(userAgent);
  if (firefox) return mac ? "⌘⇧P" : "Ctrl+Shift+P";
  return mac ? "⌘⇧N" : "Ctrl+Shift+N";
}

/** No cartão conectado: o claude.ai não avisa o app quando a pessoa remove o conector. */
export const AVISO_REMOVER_NO_CLAUDE =
  "Remover o conector só no Claude não desliga o app. Para desligar, use “Desconectar o Claude” aqui.";

/** O mesmo aviso para quem não é admin (só admin desconecta). */
export const AVISO_REMOVER_NO_CLAUDE_SEM_ADMIN =
  "Remover o conector só no Claude não desliga o app. Para desligar, peça a um administrador.";

export const NOTA_CONTA_DE_EQUIPE =
  "Conta de equipe: quem é dono da conta faz isso em Configurações da organização.";

/** A confirmação salva vale para este endereço? null = ainda não dá para saber. */
export function redeLiberadaPara(valor: unknown, dominio: string | null): boolean | null {
  if (!dominio) return null;
  if (!valor || typeof valor !== "object") return false;
  return (valor as { dominio?: unknown }).dominio === dominio;
}

export type EtapaDoClaude = "conferindo" | "conectar" | "liberar" | "pronto";

/**
 * Em que passo a pessoa está. `conectado` e `liberada` null = ainda lendo.
 * Sem o conector, o passo é conectar (mesmo que o endereço já esteja confirmado).
 */
export function etapaDoClaude(conectado: boolean | null, liberada: boolean | null): EtapaDoClaude {
  if (conectado === null) return "conferindo";
  if (!conectado) return "conectar";
  if (liberada === null) return "conferindo";
  return liberada ? "pronto" : "liberar";
}

// Erros do /authorize (código fixo em ?erro=) e estado da volta: o mesmo texto do servidor
export {
  ehErroDaAutorizacao,
  TEXTO_DO_ERRO_DA_AUTORIZACAO,
  type ErroDaAutorizacao,
  type EstadoDaVolta,
} from "../../supabase/functions/_shared/mcp-oauth";
