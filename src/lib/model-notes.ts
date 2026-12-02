import type { VideoModelOption } from "@/hooks/use-video-models";

// ---------------------------------------------------------------------------
// Sublinha de cada opção do portão de geração: para que o modelo serve + o
// limite que importa (duração por cena, blocos de cobrança). Copy humana por
// model_id; sem frase própria, cai no genérico da capacidade. Uma frase curta
// por linha — a lista inteira tem que caber no olho.
// ---------------------------------------------------------------------------

export const MODEL_NOTES: Record<string, string> = {
  // cenas (imagem → vídeo)
  "bytedance/seedance-2.0": "Sem segundos mudos no fim.",
  "bytedance/seedance-1-lite": "Movimento mais simples.",
  "kwaivgi/kling-v2.5-turbo-pro": "Cobra em blocos de 5 ou 10 s: uma fala de 6 s paga 10.",
  "minimax/hailuo-2.3": "Cobra em blocos de 6 ou 10 s: uma fala de 7 s paga 10.",
  "pixverse/pixverse-v6": "Cobra em blocos de 5, 8, 10 ou 15 s.",
  // Higgsfield
  cinema_studio_4_0: "Cobra do saldo da API do Higgsfield.",
  cinematic_studio_3_0: "Cobra em créditos Higgsfield.",
  cinematic_studio_video_v2: "Versão anterior do estúdio; mais rápida, menos detalhe.",
  // vídeo → vídeo
  "runwayml/aleph-2": "Muda estilo, cena ou pessoa.",
  // voz
  "minimax/speech-02-hd": "Cobra por letra.",
  "minimax/speech-2.8-hd": "Mesma voz, versão mais nova; cobra por letra.",
  elevenlabs: "Cobrado na sua conta ElevenLabs.",
  // informativas
  heygen: "Cobrado à parte pela HeyGen.",
  // quadros
  "google/nano-banana-2": "Quadro de referência da cena.",
  "google/nano-banana-pro": "Mais caro por imagem.",
};

// ---------------------------------------------------------------------------
// "Melhor para": o resultado que justifica escolher o modelo, antes do nome,
// do custo e do limite. Uma frase por modelo, na língua de quem cria (sem
// jargão de provedor). Fatos de docs/catalogo-*.md. Mesmo id com outra tarefa
// (Kling 4.0 em cena × em edição) usa a chave `id@capacidade`.
// ---------------------------------------------------------------------------

export const MODEL_BEST_FOR: Record<string, string> = {
  // cenas
  "bytedance/seedance-2.0": "Melhor para produto, bicho e paisagem, sem rosto de pessoa real.",
  "kwaivgi/kling-v4.0": "Melhor para cenas longas, até 30 s, pagando menos por segundo.",
  "kwaivgi/kling-v4.0@scene_v2v": "Melhor para trocar estilo ou cenário pagando menos.",
  // o catálogo manda generate_audio: false (a narração vem à parte): sem promessa de som
  "google/veo-3.1": "Melhor para visual de cinema em cenas curtas, de 4, 6 ou 8 s.",
  "bytedance/seedance-1-lite": "Melhor para rascunho barato.",
  "kwaivgi/kling-v2.5-turbo-pro": "Melhor para cenas curtas de 5 ou 10 s.",
  "minimax/hailuo-2.3": "Melhor para clipe barato de 6 ou 10 s.",
  "pixverse/pixverse-v6": "Melhor para gerar a cena só do texto, sem quadro.",
  "bytedance/seedance-1.5-pro": "Melhor para cenas de 4 a 12 s pelo menor preço.",
  "alibaba/wan-3": "Melhor para cenas longas, até 30 s, baratas.",
  "luma/ray-3.2": "Melhor para cena de 5 s que parte de um quadro.",
  "lightricks/ltx-2.3-pro": "Melhor para cena em 1080p, 2K ou 4K.",
  "wan-video/wan-2.7-videoedit": "Melhor para mudar um detalhe do vídeo pagando pouco, até 10 s.",
  // Higgsfield
  seedance_2_5: "Melhor para cenas mais longas, com menos cortes.",
  cinema_studio_4_0: "Melhor para câmera, lente e luz de cinema.",
  cinematic_studio_video_4_0: "Melhor para câmera, lente e luz de cinema.",
  cinematic_studio_3_0: "Melhor para o mesmo rosto entre cenas, até 4K.",
  cinematic_studio_video_v2: "Melhor para sair mais rápido, com menos detalhe.",
  // vídeo → vídeo
  "runwayml/aleph-2": "Melhor para manter fala, gesto e câmera idênticos.",
  "prunaai/p-video-replace": "Melhor para trocar a pessoa mantendo o movimento.",
  // apresentador
  "heygen/avatar-iv": "Melhor para qualquer foto ou avatar: a escolha segura.",
  "heygen/avatar-v": "Melhor para boca e expressão mais fiéis.",
  "heygen/video-agent": "Melhor para sair com o vídeo pronto só com a ideia.",
  "prunaai/p-video-2-pro-avatar": "Melhor para foto falando pelo menor preço.",
  "bytedance/omni-human-1.5": "Melhor para falas longas, até 34 s.",
  heygen: "Melhor para boca sincronizada e tradução.",
  // voz, tradução e legenda
  "minimax/speech-02-hd": "Melhor para narração natural em português.",
  "minimax/speech-2.8-hd": "Melhor para narração neutra e barata.",
  elevenlabs: "Melhor para a voz da marca, igual aos outros vídeos.",
  "heygen/video-translation": "Melhor para o mesmo vídeo em outro idioma, com a boca junto.",
  scribe_v2: "Melhor para legenda fiel à fala, em minutos.",
  reframe: "Melhor para levar um vídeo deitado ao 9:16, com mais nitidez.",
  // quadros
  "google/nano-banana-2": "Melhor para o mesmo rosto em todos os quadros.",
  "google/nano-banana-pro": "Melhor para quadro com mais detalhe.",
};

/** "Melhor para…" do modelo nesta tarefa; null quando ainda não há frase. */
export function bestFor(id: string, capability?: string | null): string | null {
  return (
    (capability ? MODEL_BEST_FOR[`${id}@${capability}`] : undefined) ?? MODEL_BEST_FOR[id] ?? null
  );
}

const CAPABILITY_NOTE: Record<string, string> = {
  scene_i2v: "Gera a cena em vídeo a partir do quadro.",
  scene_t2v: "Gera a cena em vídeo só do texto.",
  scene_v2v: "Refaz o vídeo mantendo o movimento.",
  talking_avatar: "Apresentador falando a partir do quadro e da narração.",
  tts: "Narração a partir do texto.",
  keyframe: "Quadro de referência da cena.",
};

/** Frase da linha: nota do modelo (ou da capacidade) + limite de duração, quando houver. */
export function modelNote(
  option: Pick<VideoModelOption, "id" | "maxSeconds" | "durationMode">,
  capability?: string,
): string {
  const base =
    MODEL_NOTES[option.id] ?? (capability ? CAPABILITY_NOTE[capability] : undefined) ?? "";
  // modelo de blocos já diz os blocos na própria nota; o contínuo ganha o teto por cena
  const limit =
    option.maxSeconds != null && option.durationMode !== "discrete" && !/blocos/.test(base)
      ? `Até ${option.maxSeconds} s por cena.`
      : "";
  return [base, limit].filter(Boolean).join(" ");
}
