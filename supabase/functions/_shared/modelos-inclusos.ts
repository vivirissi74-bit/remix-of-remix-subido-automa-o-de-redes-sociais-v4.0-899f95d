// _shared/modelos-inclusos.ts — os modelos da IA inclusa (gateway do Lovable) e
// o que fazer com os nomes que o gateway aposentou. Puro, sem imports: a tela
// (src/hooks/use-app-settings.ts) e o servidor (_shared/llm.ts) leem daqui.
//
// CONFERIDO em 14/11/2026, no gateway de verdade (lista `/v1/models` e três
// chamadas mínimas feitas pelo agente do Lovable no remix de teste) e na página
// docs.lovable.dev/features/ai-deprecated-models:
// - `google/gemini-2.5-pro` e `google/gemini-2.5-flash` foram aposentados em
//   20/10/2026. O gateway ainda aceita os nomes e atende com o
//   `google/gemini-3.8-flash` (o campo `model` da resposta diz quem atendeu).
//   Ou seja: desde 20/10 o "Gemini 2.5 Pro" do produto JÁ era o 3.8 Flash.
// - `google/gemini-3-pro-image-preview` não está mais na lista; o nome vigente é
//   `google/gemini-3-pro-image`.
// - `google/gemini-2.5-flash-image` segue no ar até 15/03/2027; depois o gateway
//   atende com o Gemini 3 Pro Image (quatro vezes o preço da imagem, e não segue
//   a proporção da imagem de base: ver `saidaSegueABase` em foto-base.ts).
// - `google/gemini-embedding-001` segue ativo, sem data. Não troque: o acervo
//   guardado foi medido com ele.
// - Chamada de ferramenta (tool calling) respondeu no 3.8 Flash e no 4 Argon.
// - Geração de imagem pelo nome `google/gemini-3-pro-image`: conferir na tela a
//   cada instância de teste (o seed de instância nova põe a imagem nesse modelo).
//
// Modelo novo só entra aqui depois de conferido na lista do gateway.

/** Texto incluso: o padrão de quem escreve, revisa e lê imagem. */
export const INCLUSO_TEXTO = 'google/gemini-3.8-flash';
/**
 * Texto incluso mais capaz (2,7 vezes o preço do padrão na tabela do gateway).
 * Fora da lista de escolha da tela até o texto de custo ser decidido.
 */
export const INCLUSO_TEXTO_CAPAZ = 'google/gemini-4-argon';
/** Imagem inclusa: o padrão. Sai do ar em 15/03/2027. */
export const INCLUSO_IMAGEM = 'google/gemini-2.5-flash-image';
/** Imagem inclusa com mais detalhe. */
export const INCLUSO_IMAGEM_DETALHE = 'google/gemini-3-pro-image';

/** Nome aposentado → nome vigente que o gateway já usa para atender. */
export const APOSENTADOS_DO_INCLUSO: Readonly<Record<string, string>> = {
  'google/gemini-2.5-pro': INCLUSO_TEXTO,
  'google/gemini-2.5-flash': INCLUSO_TEXTO,
  'google/gemini-3-pro-image-preview': INCLUSO_IMAGEM_DETALHE,
};

/**
 * O nome vigente de um modelo do gateway incluso. Instância antiga tem o nome
 * aposentado salvo em `app_settings.ai_providers` (o seed gravava): o servidor
 * chama pelo vigente e a tela mostra o vigente, sem a pessoa precisar trocar.
 * Nome que não é aposentado volta como veio.
 */
export function modeloVigente(model: string): string {
  return APOSENTADOS_DO_INCLUSO[model.trim().toLowerCase()] ?? model;
}

/** Dia (UTC) em que o gateway deixa de atender o modelo pelo próprio nome. */
export const SAI_DO_AR_EM: Readonly<Record<string, string>> = {
  [INCLUSO_IMAGEM]: '2027-03-15',
};

/** O modelo ainda é atendido por ele mesmo no dia dado? Sem data marcada, sim. */
export function atendidoPeloProprioNome(model: string, agora: Date = new Date()): boolean {
  const dia = SAI_DO_AR_EM[model.trim().toLowerCase()];
  return !dia || agora.getTime() < Date.parse(`${dia}T00:00:00Z`);
}
