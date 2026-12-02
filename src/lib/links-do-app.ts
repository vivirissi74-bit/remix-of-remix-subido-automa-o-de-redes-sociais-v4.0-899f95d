// Guia "Outros links" (docs/videos-primeiro-uso.md, seção 3; decisão do Samuel
// de 20/11): onde mais o app aceita um link, em texto curto, sem vídeo. Os
// links de criar (post › modelo, referência do vídeo) estão nos dois vídeos.
// Fica no modal do V1, que é só do admin; todos estes lugares são do admin.
// O Firecrawl saiu da tela em 24/11/2026: o site é lido pelo próprio app. Só uma
// instância antiga, com a chave dele ainda salva, lê o site por ele no servidor.

export interface LinkDoApp {
  /** onde fica, com os nomes do menu */
  onde: string;
  /** o que aceita */
  aceita: string;
  /** quem lê e o que gasta */
  custo: string;
}

export const OUTROS_LINKS: readonly LinkDoApp[] = [
  {
    onde: "Primeiros passos › Sua marca",
    aceita: "O site e o @ do Instagram da marca.",
    custo:
      "O Instagram é lido pelo Treg AI, com o custo mostrado antes; o site, pelo próprio app. A IA de texto monta o perfil.",
  },
  {
    onde: "Radar › Adicionar fonte",
    aceita: "O endereço do site ou do feed (RSS).",
    custo:
      "Leitura direta, a cada cerca de 30 minutos com o app aberto. A nota de cada notícia usa créditos de IA.",
  },
  {
    onde: "Desempenho › Concorrentes",
    aceita: "O @ ou o link de perfis públicos do Instagram, até 12.",
    custo: "Lidos pelo Treg AI, com o custo mostrado antes de adicionar e de Atualizar.",
  },
];
