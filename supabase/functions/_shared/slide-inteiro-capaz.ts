// _shared/slide-inteiro-capaz.ts — quais modelos de imagem fazem o "slide
// inteiro" (16/11/2026, docs/slide-inteiro-plano.md, seção C): o slide de uma
// peça de modelo de referência criado numa imagem só, copiando o desenho do
// original. Puro, só com modelos-inclusos.ts: a tela (o campo "O que mudar neste
// slide" e o Criar) e o servidor (edit-slide) leem daqui.
// Fica fora de llm.ts de propósito: mexer lá pede deploy de quase todas as funções.
//
// Portão por CAPACIDADE, não por nome (24/11/2026, exigência do Samuel: com modelo de
// referência, toda IA de imagem cria o slide como imagem no estilo do post). Faz o
// slide inteiro todo modelo de imagem que cria a partir de uma imagem de referência,
// a mesma regra de `imagemAceitaReferencia` em _shared/llm.ts (o teste confere que as
// duas batem): as do Gemini pelo gateway incluso e o GPT Image pela chave da OpenAI.
// Os passos seguintes são os mesmos para todos (conferência, tentativas, arte,
// camadas, reserva sem IA, teto de 6 imagens por slide): o slide que não passa na
// conferência fica no desenho em camadas comum, slide a slide.
//
// Antes, a lista era fechada e medida: só o Gemini 3 Pro Image. O Gemini 2.5 Flash
// Image ficou de fora pela medição de 16/11/2026 (1 slide bom em 9, docs/
// slide-inteiro-plano.md, seção C), e o GPT Image por não ter sido medido. Agora
// a conferência e a reserva decidem slide a slide; a medição por IA é na homologação.

export interface ModeloDeImagem {
  driver: string;
  model: string;
}

const ehGptImage = (model: string) => model.startsWith('gpt-image') || model.includes('/gpt-image');

/**
 * O modelo de imagem escolhido em Ajustes › IA faz o slide inteiro? Todo modelo que cria
 * a partir de uma imagem de referência (a regra de `imagemAceitaReferencia`): Gemini
 * pelo gateway incluso e GPT Image pela chave da OpenAI. Sem configuração (ou modelo em
 * branco no gateway) vale o padrão do servidor, um Gemini de imagem. `agora` fica pela
 * assinatura de quem já chama.
 */
export function slideInteiroCapaz(cfg: ModeloDeImagem | null | undefined, _agora: Date = new Date()): boolean {
  const driver = cfg?.driver ?? 'lovable-gateway';
  const model = (cfg?.model ?? '').trim();
  if (driver === 'openai') return ehGptImage(model);
  if (driver === 'lovable-gateway') return !model || (!ehGptImage(model) && model.toLowerCase().includes('gemini'));
  return false;
}

/** Quem cria o slide como imagem, para a frase da tela (sem pôr um modelo só como condição). */
export const IAS_QUE_CRIAM_O_SLIDE = 'uma IA de imagem que crie a partir de outra imagem, como as do Gemini (inclusas) ou o GPT Image (pela chave da OpenAI)';

/** A frase da tela quando o modelo escolhido não faz o slide inteiro; null quando faz. */
export function motivoSemSlideInteiro(cfg: ModeloDeImagem | null | undefined, agora: Date = new Date()): string | null {
  if (slideInteiroCapaz(cfg, agora)) return null;
  return `Para criar o slide como imagem, copiando o desenho do modelo, escolha em Ajustes › IA ${IAS_QUE_CRIAM_O_SLIDE}.`;
}
