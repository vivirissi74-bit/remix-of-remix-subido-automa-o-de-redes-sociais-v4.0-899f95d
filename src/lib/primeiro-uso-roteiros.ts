// Os dois vídeos de primeiro uso (docs/videos-primeiro-uso.md, seções 3 e 4):
// um arquivo só para a legenda queimada no vídeo, os passos escritos no modal
// e a faixa <track> de legenda. Mudou um texto aqui, o vídeo é renderizado de
// novo (L3) e o teste de rótulos confere a tela.
//
// Decisões do Samuel (20/11): só legenda e trilha, sem narração; modelos e links
// dentro dos dois vídeos; os outros links em texto curto (`links-do-app.ts`).
// Os vídeos não mostram número, preço nem nome de modelo de IA.

import type { BrandName } from "@/lib/brands";
import type { IntegrationId } from "@/lib/integrations";
import { partesDoPasso, passoSemMarca } from "@/lib/key-tutorials";
import type { ChaveDoTutorial } from "@/lib/tutoriais-primeiro-uso";

/** Um passo: a frase da legenda, com os rótulos da tela entre colchetes. */
export interface PassoDoRoteiro {
  texto: string;
  /** segundo do vídeo em que o passo começa */
  inicio: number;
}

export interface NecessidadeDoRoteiro {
  /** conexão com logo oficial; o Higgsfield fica de fora (a consulta dele é outra) */
  integracao: Exclude<Extract<IntegrationId, BrandName>, "higgsfield">;
  /** para que serve aqui, em poucas palavras ("gera as cenas") */
  para: string;
  /** a mesma coisa no infinitivo, para a trava: "Para gerar as cenas, conecte…" */
  acao: string;
  /** sem ela, o que a pessoa faz; ausente = obrigatória */
  semEla?: string;
}

export interface RoteiroDePrimeiroUso {
  chave: ChaveDoTutorial | "editar-peca-claude";
  titulo: string;
  /** o que o vídeo mostra, depois de "Vídeo de N s." */
  descricao: string;
  /** nome do arquivo em public/tutoriais/primeiro-uso/ (sem extensão) */
  arquivo: string;
  segundos: number;
  /** segundo em que entra a tela final do vídeo: aí a legenda e o passo da vez acabam */
  fimDosPassos: number;
  passos: PassoDoRoteiro[];
  precisa: NecessidadeDoRoteiro[];
  /** notas fixas, escritas, sem vídeo */
  notas: string[];
  /** o botão navy do rodapé */
  proximo: string;
  /** mostra o guia "Outros links" (só no V1) */
  outrosLinks: boolean;
}

export const videoDoPrimeiroUso = (arquivo: string) => `/tutoriais/primeiro-uso/${arquivo}.mp4`;
export const capaDoPrimeiroUso = (arquivo: string) => `/tutoriais/primeiro-uso/${arquivo}.jpg`;

/**
 * Os tempos são os do vídeo renderizado (L3, sessão Brag command, 760aa111):
 * o passo 1 entra em 2,4 s, depois da abertura. Os mesmos números estão em
 * scripts/tutoriais/primeiro-uso.mjs, e o teste confere os dois.
 */
export const ROTEIROS: Record<ChaveDoTutorial, RoteiroDePrimeiroUso> = {
  "modelo-de-referencia": {
    chave: "modelo-de-referencia",
    titulo: "Modelos e links de post",
    descricao:
      "Mostra como transformar um post que você gostou num modelo seu e criar peças nesse formato.",
    arquivo: "modelo-de-referencia",
    segundos: 51,
    fimDosPassos: 48,
    passos: [
      { inicio: 2.4, texto: "Viu um post que funciona? Copie o link dele" },
      { inicio: 7.2, texto: "No [Criar], cole o link no campo do tema" },
      { inicio: 12, texto: "Só quer o assunto? [Usar só como assunto]" },
      { inicio: 16.2, texto: "Quer o formato? [Criar um modelo a partir deste link]" },
      { inicio: 22.2, texto: "Leva de 1 a 3 minutos. Pode sair da tela" },
      { inicio: 27, texto: "O modelo fica em [Biblioteca › Modelos]" },
      { inicio: 31.8, texto: "Em Modelos, clique em [Criar com este modelo]" },
      { inicio: 36.6, texto: "Escreva o seu tema e clique em [Gerar]" },
      { inicio: 42.6, texto: "A peça sai no formato do modelo, com o seu conteúdo" },
    ],
    precisa: [
      {
        integracao: "treg",
        para: "lê posts do Instagram e do LinkedIn",
        acao: "ler posts do Instagram e do LinkedIn",
        semEla: "Sem ele, envie os prints dos slides.",
      },
    ],
    notas: ["Funciona com Instagram, LinkedIn e sites. TikTok e X: envie os prints dos slides."],
    proximo: "Começar: cole um link",
    outrosLinks: true,
  },
  "video-com-ia": {
    chave: "video-com-ia",
    titulo: "Criar um vídeo com IA",
    descricao: "Mostra como sair de uma ideia e montar um vídeo cena a cena.",
    arquivo: "video-com-ia",
    segundos: 51,
    fimDosPassos: 48,
    passos: [
      { inicio: 2.4, texto: "Em [Vídeos], clique em [Gerar novo vídeo]" },
      { inicio: 7.2, texto: "Escolha [Só a ideia] e [Vídeo de cenas] e clique em [Continuar]" },
      { inicio: 12, texto: "Tem um vídeo de exemplo? [Pôr uma referência] e cole o link" },
      { inicio: 18, texto: "Conte o que acontece na cena, ou clique em [Escrever a cena]" },
      { inicio: 23.4, texto: "Marque [Sem narração] e escolha a duração" },
      { inicio: 27.6, texto: "Clique em [Gerar cena 1] e confirme o custo" },
      { inicio: 33, texto: "Cada cena leva alguns minutos. Pode sair da tela" },
      {
        inicio: 37.8,
        texto: "Pronta? [Adicionar cena] para a próxima. Arraste para trocar a ordem",
      },
      { inicio: 43.8, texto: "No fim, baixe ou publique o vídeo" },
    ],
    precisa: [
      { integracao: "replicate", para: "gera as cenas", acao: "gerar as cenas" },
      {
        integracao: "elevenlabs",
        para: "só para narração",
        acao: "narrar as cenas",
        semEla: "Sem ela, marque Sem narração.",
      },
    ],
    notas: [
      "A referência aceita Reel do Instagram ou o link direto de um vídeo (.mp4). TikTok e YouTube ainda não. Espere a leitura terminar antes de sair da tela.",
    ],
    proximo: "Criar meu primeiro vídeo",
    outrosLinks: false,
  },
};

/**
 * Vídeo de como pedir ao seu Claude para editar uma peça (22/11/2026). Fica fora
 * de ROTEIROS: não abre como primeiro uso de uma tela, toca no mesmo player
 * depois da primeira conexão do Claude pela peça. Os tempos são os do vídeo
 * renderizado (mais curto: a tela final entra em 36,6 s); os mesmos números
 * estão em scripts/tutoriais/primeiro-uso.mjs, e o teste confere os dois.
 */
export const ROTEIRO_EDITAR_PECA: RoteiroDePrimeiroUso = {
  chave: "editar-peca-claude",
  titulo: "Como pedir ao seu Claude para editar uma peça",
  descricao:
    "Mostra como copiar o código da peça e pedir ao seu Claude para trocar imagens, mudar textos ou adicionar movimento.",
  arquivo: "editar-peca-claude",
  segundos: 39.6,
  fimDosPassos: 36.6,
  passos: [
    { inicio: 2.4, texto: "Na peça, copie o código: [P-3F9A]" },
    { inicio: 8.4, texto: "No Claude, peça: [edite a peça P-3F9A] e diga o que mudar" },
    { inicio: 15, texto: "Troque fotos, mude textos ou peça [movimento] nos slides" },
    { inicio: 22.2, texto: "A versão nova aparece em [Versões da peça]; a original não muda" },
  ],
  precisa: [],
  notas: [
    "A versão de antes fica guardada em Versões da peça. Aprovar e publicar continuam na tela.",
  ],
  proximo: "Voltar à peça",
  outrosLinks: false,
};

/** Os rótulos da tela citados no passo, para o teste de rótulos. */
export function rotulosDoPasso(texto: string): string[] {
  return partesDoPasso(texto)
    .filter((p) => p.destaque)
    .map((p) => p.texto);
}

/** O passo que está tocando no segundo `t`; -1 antes do primeiro. */
export function passoNoTempo(
  passos: readonly PassoDoRoteiro[],
  t: number,
  fim: number = Number.POSITIVE_INFINITY,
): number {
  // na tela final, nenhum passo fica marcado
  if (t >= fim) return -1;
  let atual = -1;
  passos.forEach((p, i) => {
    if (t >= p.inicio) atual = i;
  });
  return atual;
}

function tempoVtt(segundos: number): string {
  const total = Math.max(0, segundos);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${dois(h)}:${dois(m)}:${s.toFixed(3).padStart(6, "0")}`;
}

/** WebVTT da faixa de legenda (`<track kind="captions" srclang="pt-BR">`), do mesmo texto. */
export function vttDoRoteiro(roteiro: RoteiroDePrimeiroUso): string {
  const linhas = ["WEBVTT", ""];
  roteiro.passos.forEach((p, i) => {
    const fim = roteiro.passos[i + 1]?.inicio ?? roteiro.fimDosPassos;
    linhas.push(
      String(i + 1),
      `${tempoVtt(p.inicio)} --> ${tempoVtt(fim)}`,
      passoSemMarca(p.texto),
      "",
    );
  });
  return linhas.join("\n");
}
