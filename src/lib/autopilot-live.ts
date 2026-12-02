import type { AutopilotStepId } from "@/hooks/use-brand-autopilot";

// O que o produto está fazendo em cada etapa, dito em voz alta enquanto a pessoa
// espera (pedido do Samuel, 11/11/2026: a leitura leva minutos e a tela ficava
// parada num spinner). Cada frase descreve trabalho que a etapa faz de verdade.
export const LIVE_LINES: Record<AutopilotStepId, string[]> = {
  ler_site: [
    "Abrindo o seu site",
    "Fazendo a varredura das páginas",
    "Coletando textos, cores e logo",
  ],
  ler_instagram: [
    "Abrindo o seu perfil no Instagram",
    "Coletando os posts mais recentes",
    "Lendo as legendas para entender como você fala",
  ],
  montar_perfil: [
    "Juntando tudo o que foi lido",
    "Identificando a voz da sua marca",
    "Definindo público e posicionamento",
    "Escrevendo as regras do que a marca não diz",
    "Montando a identidade visual",
  ],
  ligar_canais: ["Ligando os canais que combinam com a marca"],
  teste_de_tom: [
    "Escrevendo 3 peças de teste na sua voz",
    "Conferindo se o texto soa como você",
    "Dando nota para cada peça",
  ],
};
export const LIVE_LINE_MS = 3200;

/** Frase número `index` da etapa; na última, fica nela (repetir pareceria voltar atrás). */
export function liveLineAt(stepId: AutopilotStepId, index: number): string {
  const lines = LIVE_LINES[stepId];
  return lines[Math.min(Math.max(index, 0), lines.length - 1)];
}

// Mesma ideia na criação de uma peça: cada etapa da esteira diz o que faz.
// As chaves são os status de generation_jobs; status sem frase não mostra nada.
export const CREATION_LINES: Record<string, string[]> = {
  created: ["Recebendo o seu pedido", "Colocando a peça na fila"],
  classifying: ["Entendendo o tema", "Escolhendo o melhor caminho para a peça"],
  retrieving: ["Preparando a escrita"],
  researching: ["Pesquisando o assunto", "Conferindo fontes"],
  generating: ["Escrevendo na voz da marca", "Montando a abertura", "Fechando o texto"],
  rewriting: ["Reescrevendo o que não passou", "Ajustando o tom"],
  linting: ["Conferindo as regras da marca"],
  grounding: ["Conferindo os fatos do texto"],
  judging: ["Avaliando a qualidade", "Dando nota para a peça"],
  adapting: ["Adaptando ao formato escolhido", "Pedindo as imagens"],
};

/** Frase número `index` do status da criação; null quando o status não tem frase. */
export function creationLineAt(status: string, index: number): string | null {
  const lines = CREATION_LINES[status];
  if (!lines?.length) return null;
  return lines[Math.min(Math.max(index, 0), lines.length - 1)];
}
