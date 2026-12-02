// generate-video/acoes.ts — as ações do motor antigo de Reel que saíram.
//
// O motor de Reel saiu da tela em 13/11/2026 (src/hooks/use-replicate-admin.ts: a tela só
// chama `setup` e `validate_catalog`) e nem o conector chama estas ações. Elas só gastavam
// (roteiro, áudio, quadros e vídeo) e seguiam alcançáveis por quem chamasse a função direto:
// agora respondem 410. `setup` e `validate_catalog` seguem.

export const ACOES_ENCERRADAS: ReadonlySet<string> = new Set([
  'create_storyboard',
  'start_production',
  'approve_keyframes',
  'regenerate_scene',
]);

export const MSG_ACAO_ENCERRADA = 'Esta forma de criar vídeo saiu do app. Crie o vídeo pela tela de Vídeos.';

/** A ação é do motor antigo de Reel (410). */
export const acaoEncerrada = (action: string) => ACOES_ENCERRADAS.has(action);
