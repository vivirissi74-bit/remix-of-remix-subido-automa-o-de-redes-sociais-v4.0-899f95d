// Qual versão do vídeo vai ao ar (D7): a que está na tela (12/11/2026: sem seletor; Desfazer volta a de antes). Espelho
// de supabase/functions/_shared/publishable-video.ts (editedIsCurrent): a edição
// só vale para o `final` que ela editou; uma cena refeita depois gera outro final.

export type VideoVersion = "edited" | "original";
/** Vai ao ar a versão que está na tela: a editada, quando ela vale para o final de agora. */
export type PolishView = VideoVersion;

type Artifacts = {
  final?: string;
  edited?: { edit_id?: string; path?: string; source_final?: string } | null;
  final_rebuilding?: unknown;
};

/** A edição gravada ainda é do final atual? */
export function editedIsCurrent(artifacts: Artifacts): boolean {
  const final = artifacts.final || null;
  const edited = artifacts.edited;
  return !!final && !artifacts.final_rebuilding && !!edited?.path && edited.source_final === final;
}

/** A versão que vai, pelo seletor. Editada que não vale mais vira o original (e a frase diz). */
export function publishVersion(
  artifacts: Artifacts,
  view: PolishView,
): { version: VideoVersion; staleEdit: boolean } {
  const hasEdit = !!artifacts.edited?.path;
  if (view !== "edited" || !hasEdit) return { version: "original", staleEdit: false };
  return editedIsCurrent(artifacts)
    ? { version: "edited", staleEdit: false }
    : { version: "original", staleEdit: true };
}

/** "Vai a versão editada de 05/11" · "Vai o original". */
export function versionSentence(
  version: VideoVersion,
  editedAt?: string | null,
  staleEdit = false,
): string {
  if (version === "original") {
    return staleEdit
      ? "Vai o original: a versão editada é de antes de o vídeo mudar"
      : "Vai o original";
  }
  const date = editedAt ? new Date(editedAt) : null;
  if (!date || Number.isNaN(date.getTime())) return "Vai a versão editada";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `Vai a versão editada de ${dd}/${mm}`;
}
