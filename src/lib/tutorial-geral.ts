// Vídeo geral "Conecte o essencial", que abre o topo de Ajustes › Integrações quando
// uma tela pede várias conexões críticas (src/components/settings/conectar-o-essencial.tsx).
// Gravado pela sessão Brag em 20/11 (commit b438197e; mp4 sha256 2a5c5013…, jpg
// 9e293bb4…). Os arquivos ficam em public/tutoriais/ e vão junto em todo remix.
// Com VIDEO_GERAL null, a tela mostraria só os passos.

export const VIDEO_GERAL: { mp4: string; jpg: string; segundos: number } | null = {
  mp4: "/tutoriais/conectar-o-essencial.mp4",
  jpg: "/tutoriais/conectar-o-essencial.jpg",
  segundos: 39.6,
};

/**
 * Os passos do roteiro combinado com a fila (20/11), na ordem do vídeo. O 1º do
 * roteiro ("Algumas ações precisam de serviços seus conectados: publicar, ler o
 * Instagram, gerar vídeo e voz.") fica só no vídeo: na tela, o parágrafo do quadro
 * já diz isso.
 */
export const PASSOS_GERAIS: readonly string[] = [
  "Aqui em Ajustes › Integrações, a lista abaixo mostra o que falta.",
  "Clique em Conectar ao lado do serviço: a janela abre com o vídeo de como pegar a chave.",
  "Abra o painel do serviço, crie a chave e copie.",
  "Cole a chave e clique em Conectar.",
  "Para o seu Claude, clique em “Conectar o seu Claude”: a página desce até “Conectar ao Claude”, e “Ver como conectar” mostra os passos.",
  "Quando tudo estiver ligado, este quadro some. Volte à aba em que estava: a tela confere sozinha.",
];
