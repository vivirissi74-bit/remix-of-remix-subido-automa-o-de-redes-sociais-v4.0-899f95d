import { describe, expect, it } from "vitest";

import {
  editedIsCurrent,
  publishVersion,
  versionSentence,
} from "@/components/video/publish-version";

const edited = { edit_id: "e1", path: "edits/e1/out.mp4", source_final: "director/j/final.mp4" };

describe("publishVersion", () => {
  it("segue o seletor: editada quando ela ainda vale", () => {
    expect(publishVersion({ final: "director/j/final.mp4", edited }, "edited")).toEqual({
      version: "edited",
      staleEdit: false,
    });
  });

  it("original no seletor vai o original, mesmo com edição", () => {
    expect(publishVersion({ final: "director/j/final.mp4", edited }, "original").version).toBe(
      "original",
    );
  });

  it("editada velha (vídeo mudou depois) vai o original e avisa", () => {
    expect(publishVersion({ final: "director/j/final-2.mp4", edited }, "edited")).toEqual({
      version: "original",
      staleEdit: true,
    });
    expect(editedIsCurrent({ final: "director/j/final.mp4", edited, final_rebuilding: true })).toBe(
      false,
    );
  });

  it("sem edição, o seletor nem conta", () => {
    expect(publishVersion({ final: "f.mp4" }, "edited")).toEqual({
      version: "original",
      staleEdit: false,
    });
  });
});

describe("versionSentence", () => {
  it("diz qual versão vai", () => {
    expect(versionSentence("original")).toBe("Vai o original");
    expect(versionSentence("edited", "2026-11-05T15:00:00")).toBe("Vai a versão editada de 05/11");
    expect(versionSentence("edited", null)).toBe("Vai a versão editada");
    expect(versionSentence("original", null, true)).toContain("antes de o vídeo mudar");
  });
});
