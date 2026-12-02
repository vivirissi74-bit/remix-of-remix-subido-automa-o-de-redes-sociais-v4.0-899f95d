// Vídeos que o assistente pode mostrar no chat (ação `show_video`).
//
// Lista fechada: o modelo só escolhe um id daqui, e o servidor descarta o que
// não estiver nela. Só vídeos que já existem em public/tutoriais/ (nada gravado para o chat);
// o catálogo da tela em src/components/assistant/catalogo-videos.ts; o teste
// src/lib/assistant-videos.test.ts confere que os dois lados falam dos mesmos ids.
//
// Só quem importa este arquivo é o assistant-chat (deploy só dele).

export interface VideoDoAssistente {
  /** Nome do arquivo (sem extensão) e id da ação. */
  id: string;
  /** Para o prompt: quando mostrar. */
  quando: string;
}

export const VIDEOS_DO_ASSISTENTE: readonly VideoDoAssistente[] = [
  { id: 'openai', quando: 'como pegar ou conectar a chave da OpenAI (GPT)' },
  { id: 'anthropic', quando: 'como pegar ou conectar a chave de API do Claude (Anthropic)' },
  { id: 'zernio', quando: 'como pegar ou conectar a chave do Zernio (publicar nas redes)' },
  { id: 'replicate', quando: 'como pegar ou conectar o token do Replicate (vídeo e imagem)' },
  { id: 'elevenlabs', quando: 'como pegar ou conectar a chave da ElevenLabs (voz)' },
  { id: 'heygen', quando: 'como pegar ou conectar a chave da HeyGen (avatar)' },
  { id: 'higgsfield', quando: 'como pegar ou conectar a chave da API do Higgsfield (vídeo)' },
  { id: 'treg', quando: 'como pegar ou conectar a chave do Treg (ler perfis e posts do Instagram)' },
  {
    id: 'conector-claude',
    quando: 'como conectar o seu Claude (assinatura) pelo conector personalizado',
  },
  { id: 'video-com-ia', quando: 'como criar ou gerar um vídeo com IA (Vídeos › Gerar novo vídeo, vídeo de cenas)' },
  {
    id: 'modelo-de-referencia',
    quando: 'como criar peças no formato de um post que gostou (colar o link no Criar, Modelos)',
  },
  {
    id: 'editar-peca-claude',
    quando: 'como editar uma peça pronta com o seu Claude (código P-…, trocar foto, mudar texto, adicionar movimento, versões da peça)',
  },
  {
    id: 'conectar-o-essencial',
    quando: 'o que conectar primeiro ou como conectar vários serviços de uma vez (Ajustes › Integrações)',
  },
];

export const IDS_DE_VIDEO = VIDEOS_DO_ASSISTENTE.map((v) => v.id);

/** Linhas do prompt: `id` — quando mostrar. */
export function videosParaOPrompt(): string {
  return VIDEOS_DO_ASSISTENTE.map((v) => `${v.id} — ${v.quando}`).join('\n');
}
