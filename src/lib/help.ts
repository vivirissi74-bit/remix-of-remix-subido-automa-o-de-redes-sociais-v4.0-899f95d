// Ajuda do app: o mesmo arquivo que o assistente usa no servidor
// (supabase/functions/_shared/help-content.ts, sem imports). A página Ajuda lê
// daqui; mudou um texto lá, muda na página e no assistente ao mesmo tempo.
// Lembrete: o assistente só pega o texto novo depois do deploy da edge
// function assistant-chat.

export {
  comDominio,
  dominioDe,
  DUVIDAS,
  FRASE_DO_ACESSO_A_REDE,
  HELP,
  ONDE_FICA_O_ACESSO_A_REDE,
  type Duvida,
  type HelpEntry,
} from "../../supabase/functions/_shared/help-content";
