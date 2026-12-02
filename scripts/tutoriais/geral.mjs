// Dados do vídeo geral "Conecte o essencial em 2 minutos" (topo de Ajustes ›
// Integrações quando falta mais de uma conexão crítica). Roteiro da sessão de
// conexões (20/11/2026): rótulos genéricos, tudo em português, sem login.
// Os logos são os mesmos do app (via provedores.mjs e conector.mjs).
import { CONECTOR } from "./conector.mjs";
import { PROVEDORES } from "./provedores.mjs";

export const GERAL = {
  id: "conectar-o-essencial",
  destino: "", // public/tutoriais/ (fora da pasta das chaves)
  tituloGancho: "Conecte o essencial em 2 minutos",
  linhaGancho: "Tudo dentro do app, um serviço de cada vez",
  servicos: [
    { acao: "Publicar", nome: "Zernio", logo: PROVEDORES.zernio.logo },
    { acao: "Ler o Instagram", nome: "Treg", logo: PROVEDORES.treg.logo },
    { acao: "Gerar vídeo", nome: "Higgsfield", logo: PROVEDORES.higgsfield.logo },
    { acao: "Voz", nome: "ElevenLabs", logo: PROVEDORES.elevenlabs.logo },
  ],
  logoClaude: CONECTOR.logo,
  app: {
    eyebrow: "Ajustes",
    titulo: "Integrações",
    texto: "Conecte os serviços que o app usa.",
    falta: "Falta conectar",
    conectado: "Conectado",
    rotulo: "Chave de API",
    placeholder: "Cole aqui a chave",
    conectar: "Conectar",
    conferindo: "Conferindo a chave…",
    tudoCerto: "Tudo certo",
    video: "Como pegar a chave do Zernio",
    videoDuracao: "Vídeo de 24 s",
    claudeTitulo: "Claude · conector personalizado",
    claudeTexto: "Use a sua assinatura do Claude, sem chave de API.",
    claudeBotao: "Conectar ao Claude",
    claudePassos: [
      "Copiar o endereço",
      "Adicionar no Claude",
      "Autorizar",
      "Copiar o domínio",
      "Liberar o domínio",
    ],
  },
  painel: {
    marca: "Painel do serviço",
    titulo: "Chaves de API",
    criar: "Criar chave",
    chave: "••••••••••••••••••••••",
  },
  tituloFim: "Pronto: o essencial está conectado",
  linhaFim: "Próximo: crie a sua primeira peça.",
  passos: [
    "Algumas ações precisam de serviços seus conectados: publicar, ler o Instagram, gerar vídeo e voz.",
    "Em Ajustes › Integrações, a lista mostra o que falta.",
    "Clique no serviço. A janela abre com um vídeo de como pegar a chave.",
    "Abra o painel do serviço, crie a chave e copie.",
    "Cole a chave e clique em Conectar. O app confere na hora.",
    "Para o seu Claude, clique em Conectar ao Claude e siga os cinco passos.",
    "Quando tudo estiver ligado, esta lista some e você volta ao que estava fazendo.",
  ],
};
