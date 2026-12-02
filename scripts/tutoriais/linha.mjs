// Linha do tempo dos vídeos de "como pegar a chave" (a mesma para todos os
// provedores). 24 s = 40 tempos a 100 BPM: todo corte e todo clique caem num
// tempo, e a trilha (trilha.py) toca na mesma grade.

export const FPS = 30;
export const BPM = 100;
export const TEMPO = 60 / BPM; // 0,6 s
export const DURACAO = 40 * TEMPO; // 24 s

export const CENAS = {
  gancho: [0, 2.4],
  passo1: [2.4, 7.2],
  passo2: [7.2, 11.4],
  passo3: [11.4, 15.0],
  passo4: [15.0, 21.0],
  fim: [21.0, DURACAO],
};

/** Momentos que a imagem e o som usam (em segundos). */
export function eventos(dados) {
  const doisValores = (dados.revelar?.linhas?.length ?? 1) > 1;
  return {
    cortes: [2.4, 7.2, 11.4, 15.0, 21.0],
    digitacao: [
      [3.0, 4.2], // endereço do site
      // nome da chave: só quando o diálogo tem campo digitado (a HeyGen não tem)
      ...(dados.console.campos.some((c) => c.digitar) ? [[8.4, 9.9]] : []),
    ],
    cliques: [
      5.4, // item do menu
      7.8, // botão de criar
      10.8, // confirmar
      12.6, // copiar
      ...(doisValores ? [13.8] : []), // copiar o segundo valor
      16.2, // campo do app
      18.0, // Conectar
    ],
    colar: 16.8,
    sucesso: 18.6,
  };
}

// Conector do Claude: os 2 passos (conector e endereço liberado) em 6 legendas,
// 32,4 s (54 tempos). Depois de adicionar o site, volta ao app e confirma (22/11/2026).
export const DURACAO_CONECTOR = 54 * TEMPO; // 32,4 s

export function eventosConector() {
  return {
    cortes: [2.4, 6.6, 13.8, 16.2, 18.0, 21.6, 27.0, 30.0],
    digitacao: [[8.9, 10.0]], // nome do conector
    // conectar · Adicionar · Adicionar conector personalizado · campo do endereço · Continuar ·
    // Continuar · Adicionar · Conectar · Autorizar · Copiar · Recursos · Gerenciar ·
    // campo do site · Adicionar · Já adicionei o endereço
    cliques: [
      4.8, 7.8, 8.4, 10.2, 11.4, 12.0, 12.6, 13.2, 15.6, 19.8, 22.2, 23.4, 24.0, 25.8, 28.2,
    ],
    colar: [10.8, 24.6], // endereço do conector e endereço a liberar
    sucesso: [16.2, 28.4, 30.2], // conectado; os 2 passos feitos; fim
  };
}

// Vídeos de primeiro uso: gancho, 9 passos e o fim em 51 s (85 tempos).
export const DURACAO_PRIMEIRO_USO = 85 * TEMPO; // 51 s
export const FIM_PRIMEIRO_USO = 48.0; // começo da tela final

export function eventosPrimeiroUso(id) {
  // Editar uma peça com o Claude (39,6 s = 66 tempos; a tela final entra em 36,6):
  // peça no app (2,4) → claude.ai (8,4) → versão nova no app (22,2) → fim (36,6)
  if (id === "editar-peca-claude")
    return {
      cortes: [2.4, 8.4, 22.2, 36.6],
      digitacao: [[9.3, 13.2]], // o pedido ao Claude
      // código da peça · campo do Claude · enviar · Versão 1 · Original
      cliques: [5.4, 9.0, 13.8, 30.0],
      colar: [16.8, 19.8], // as duas ferramentas do conector terminam
      sucesso: [22.8, 36.8], // versão nova pronta; fim
    };
  if (id === "modelo-de-referencia")
    return {
      cortes: [2.4, 7.2, 29.4, 36.6, 42.6, 48.0],
      digitacao: [[37.8, 39.6]], // o tema
      // menu do post · Copiar link · campo do tema · Criar um modelo · Ler e analisar ·
      // Ver em Biblioteca › Modelos · Criar com este modelo · campo do tema · Gerar
      cliques: [4.2, 5.4, 7.8, 17.4, 20.4, 28.8, 34.8, 37.2, 41.4],
      colar: [8.4],
      sucesso: [27.0, 48.2], // modelo pronto; fim
    };
  return {
    cortes: [2.4, 7.2, 12.0, 33.0, 43.8, 48.0],
    digitacao: [[18.6, 21.0]], // o que a cena conta
    // Gerar novo vídeo · Só a ideia · Vídeo de cenas · Continuar · Pôr uma referência · campo do link ·
    // Ler referência · Sem narração · mais tempo · Gerar cena 1 · confirmar · Adicionar cena ·
    // pega a cena · solta a cena
    cliques: [5.4, 8.4, 9.6, 11.1, 12.9, 13.8, 15.6, 24.6, 26.4, 28.8, 31.2, 38.7, 40.2, 42.0],
    colar: [14.4],
    sucesso: [36.6, 48.2], // cena pronta; fim
  };
}

// Vídeo geral "Conecte o essencial em 2 minutos": 7 cenas em 39,6 s (66 tempos).
export const DURACAO_GERAL = 66 * TEMPO; // 39,6 s

export function eventosGeral() {
  return {
    cortes: [2.4, 7.8, 12.6, 18.0, 23.4, 28.8, 34.2],
    digitacao: [],
    // linha do serviço · Criar chave · copiar · campo · Conectar · Conectar ao Claude
    cliques: [14.4, 19.8, 21.6, 25.2, 27.0, 30.6],
    colar: [25.8],
    sucesso: [27.6, 37.2], // conectado; tudo ligado
  };
}
