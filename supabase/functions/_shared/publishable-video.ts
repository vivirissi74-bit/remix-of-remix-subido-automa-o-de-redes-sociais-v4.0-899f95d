// Qual vídeo vai ao ar. A versão do "Aprimorar com IA" só vale para o `final` que
// ela editou: uma cena refeita depois gera outro `final`, e publicar a edição
// antiga levaria a cena velha. Na dúvida, sai o original (docs/hub-motor-contratos.md §11.6).

export type EditedVideo = { edit_id: string; path: string; source_final: string };

/** A versão que a pessoa escolheu no seletor "Editada · Original" (D7). */
export type VideoVersion = 'edited' | 'original';

/** A edição gravada ainda é do `final` atual (e o final não está remontando)? */
export function editedIsCurrent(artifacts: Record<string, unknown>): boolean {
  const final = typeof artifacts.final === 'string' && artifacts.final ? artifacts.final : null;
  const edited = artifacts.edited as Partial<EditedVideo> | null | undefined;
  return !!final && !artifacts.final_rebuilding && !!edited?.path && edited.source_final === final;
}

export function publishablePath(artifacts: Record<string, unknown>): string | null {
  const final = typeof artifacts.final === 'string' && artifacts.final ? artifacts.final : null;
  return editedIsCurrent(artifacts) ? (artifacts.edited as EditedVideo).path : final;
}

/**
 * O vídeo da versão pedida (D7: publica o que está no seletor). Sem pedido, vale
 * a regra antiga (editada quando ainda é do final atual). Pedir a editada que
 * não vale mais é recusado, nunca trocado em silêncio pelo original.
 */
export function publishableVideo(
  artifacts: Record<string, unknown>,
  requested?: unknown,
): { path: string; version: VideoVersion } | { error: string } {
  const final = typeof artifacts.final === 'string' && artifacts.final ? artifacts.final : null;
  if (!final) return { error: 'O vídeo ainda não tem o MP4 final.' };
  const current = editedIsCurrent(artifacts);
  if (requested === 'original') return { path: final, version: 'original' };
  if (requested === 'edited') {
    return current
      ? { path: (artifacts.edited as EditedVideo).path, version: 'edited' }
      : { error: 'A versão editada não vale mais para este vídeo (ele mudou depois da edição). Escolha o original ou edite de novo.' };
  }
  return current
    ? { path: (artifacts.edited as EditedVideo).path, version: 'edited' }
    : { path: final, version: 'original' };
}
