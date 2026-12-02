// Catálogo dos vídeos que o assistente mostra no chat (ação `show_video`).
//
// Só reaproveita vídeos que já existem no app; nada é gravado para o chat:
// - os 8 de "como pegar a chave" e o do conector do Claude (key-tutorials.ts);
// - os 2 de primeiro uso, Criar um vídeo com IA e Modelos e links de post
//   (primeiro-uso-roteiros.ts);
// - o geral "Conecte o essencial" (tutorial-geral.ts).
// A lista fechada do servidor (supabase/functions/_shared/assistant-videos.ts) tem
// os mesmos ids; o teste src/lib/assistant-videos.test.ts confere os dois lados e os
// arquivos. Fica em components/assistant para ir no pedaço do painel (lazy).

import {
  CONECTOR_TUTORIAL,
  KEY_TUTORIALS,
  tutorialPoster,
  tutorialVideo,
} from "@/lib/key-tutorials";
import type { AssistantAction } from "@/components/assistant/use-assistant-chat";
import type { BrandName } from "@/lib/brands";
import { INTEGRATION_BY_ID, type IntegrationId } from "@/lib/integrations";
import {
  capaDoPrimeiroUso,
  ROTEIRO_EDITAR_PECA,
  ROTEIROS,
  videoDoPrimeiroUso,
} from "@/lib/primeiro-uso-roteiros";
import { PASSOS_GERAIS, VIDEO_GERAL } from "@/lib/tutorial-geral";

/** O que o botão do card faz. */
export type BotaoDoVideo =
  | { tipo: "integracao"; id: IntegrationId; rotulo: string }
  | {
      tipo: "rota";
      to: string;
      search?: Record<string, string>;
      hash?: string;
      rotulo: string;
      /** a tela de destino é só de administrador (Ajustes) */
      soAdmin: boolean;
    };

export interface VideoDoAssistente {
  id: string;
  titulo: string;
  mp4: string;
  jpg: string;
  segundos: number;
  /** passos, com os rótulos da tela entre colchetes (partesDoPasso) */
  passos: readonly string[];
  /** logo da ferramenta do vídeo; vídeo de tela do app fica sem logo */
  marca?: BrandName;
  botao: BotaoDoVideo;
}

function videoDeChave(id: IntegrationId): VideoDoAssistente | null {
  const chave = KEY_TUTORIALS[id];
  const integracao = INTEGRATION_BY_ID[id];
  if (!chave || !integracao) return null;
  return {
    id,
    titulo: `Como pegar a chave ${chave.titulo}`,
    mp4: tutorialVideo(id),
    jpg: tutorialPoster(id),
    segundos: chave.segundos,
    passos: chave.passos,
    marca: integracao.brand,
    botao: { tipo: "integracao", id, rotulo: `Conectar ${integracao.name}` },
  };
}

const AJUSTES_INTEGRACOES = { to: "/config", search: { aba: "integracoes" } };

function videosDoApp(): Record<string, VideoDoAssistente> {
  const lista: VideoDoAssistente[] = [];
  for (const id of Object.keys(KEY_TUTORIALS) as IntegrationId[]) {
    const v = videoDeChave(id);
    if (v) lista.push(v);
  }
  lista.push({
    id: CONECTOR_TUTORIAL.arquivo,
    titulo: "Como conectar o seu Claude",
    mp4: tutorialVideo(CONECTOR_TUTORIAL.arquivo),
    jpg: tutorialPoster(CONECTOR_TUTORIAL.arquivo),
    segundos: CONECTOR_TUTORIAL.segundos,
    passos: CONECTOR_TUTORIAL.passos,
    marca: "claude",
    botao: {
      tipo: "rota",
      ...AJUSTES_INTEGRACOES,
      hash: "conector-claude",
      rotulo: "Ir para o conector do Claude",
      soAdmin: true,
    },
  });
  for (const roteiro of Object.values(ROTEIROS)) {
    lista.push({
      id: roteiro.arquivo,
      titulo: roteiro.titulo,
      mp4: videoDoPrimeiroUso(roteiro.arquivo),
      jpg: capaDoPrimeiroUso(roteiro.arquivo),
      segundos: roteiro.segundos,
      passos: roteiro.passos.map((p) => p.texto),
      botao: {
        tipo: "rota",
        to: roteiro.chave === "video-com-ia" ? "/videos/novo" : "/criar",
        // no chat o botão diz o destino (o "próximo" do modal fala de dentro do tutorial)
        rotulo: roteiro.chave === "video-com-ia" ? roteiro.proximo : "Abrir o Criar",
        soAdmin: false,
      },
    });
  }
  // editar a peça com o Claude: na tela aparece uma vez (primeira conexão pela peça); depois, só aqui
  lista.push({
    id: ROTEIRO_EDITAR_PECA.arquivo,
    titulo: ROTEIRO_EDITAR_PECA.titulo,
    mp4: videoDoPrimeiroUso(ROTEIRO_EDITAR_PECA.arquivo),
    jpg: capaDoPrimeiroUso(ROTEIRO_EDITAR_PECA.arquivo),
    segundos: ROTEIRO_EDITAR_PECA.segundos,
    passos: ROTEIRO_EDITAR_PECA.passos.map((p) => p.texto),
    marca: "claude",
    botao: { tipo: "rota", to: "/biblioteca", rotulo: "Abrir a Biblioteca", soAdmin: false },
  });
  if (VIDEO_GERAL) {
    lista.push({
      id: "conectar-o-essencial",
      titulo: "Conecte o essencial",
      mp4: VIDEO_GERAL.mp4,
      jpg: VIDEO_GERAL.jpg,
      segundos: VIDEO_GERAL.segundos,
      passos: PASSOS_GERAIS,
      botao: {
        tipo: "rota",
        ...AJUSTES_INTEGRACOES,
        rotulo: "Abrir Ajustes › Integrações",
        soAdmin: true,
      },
    });
  }
  return Object.fromEntries(lista.map((v) => [v.id, v]));
}

const CATALOGO = videosDoApp();

/** Todos os ids do catálogo da tela (para o teste). */
export const IDS_NA_TELA = Object.keys(CATALOGO);

/** Vídeo pelo id que o assistente mandou; id desconhecido: null, e o card não aparece. */
export function videoDoAssistente(id: string): VideoDoAssistente | null {
  return Object.prototype.hasOwnProperty.call(CATALOGO, id) ? CATALOGO[id] : null;
}

export type AcaoDeVideo = Extract<AssistantAction, { type: "show_video" }>;

/** O botão do card para esta pessoa, ou null (vídeo desconhecido ou tela só de admin). */
export function botaoDoVideo(action: AcaoDeVideo): AssistantAction | null {
  const v = videoDoAssistente(action.video);
  if (!v) return null;
  const b = v.botao;
  if (b.tipo === "integracao") {
    return action.admin ? { type: "open_integration", id: b.id, label: b.rotulo } : null;
  }
  if (b.soAdmin && !action.admin) return null;
  return {
    type: "navigate",
    to: b.to,
    label: b.rotulo,
    ...(b.search ? { search: b.search } : {}),
    ...(b.hash ? { hash: b.hash } : {}),
  };
}
