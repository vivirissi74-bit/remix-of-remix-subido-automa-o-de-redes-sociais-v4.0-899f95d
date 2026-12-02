import { describe, expect, it } from "vitest";

import { jobNotes } from "@/components/video/job-notes";

describe("jobNotes", () => {
  it("junta voz, legenda do apresentador, kit e legenda do agente", () => {
    expect(
      jobNotes({
        voice_note: "Usamos a voz padrão.",
        avatar: { captions_note: "Saiu sem legenda." },
        agent: { brand_kit_note: "Kit não aplicado.", captions_note: "Saiu como o agente fez." },
      }),
    ).toEqual([
      "Usamos a voz padrão.",
      "Saiu sem legenda.",
      "Kit não aplicado.",
      "Saiu como o agente fez.",
    ]);
  });

  it("ignora vazio, não texto e repetido", () => {
    expect(jobNotes({ voice_note: " ", avatar: { captions_note: 3 }, agent: null })).toEqual([]);
    expect(jobNotes(null)).toEqual([]);
    expect(
      jobNotes({ avatar: { captions_note: "Igual." }, agent: { captions_note: "Igual." } }),
    ).toEqual(["Igual."]);
  });

  it("mostra a legenda que a montagem no servidor não queimou", () => {
    expect(
      jobNotes({
        legenda_aviso: "O vídeo saiu sem a legenda queimada: o Replicate não está conectado.",
      }),
    ).toEqual(["O vídeo saiu sem a legenda queimada: o Replicate não está conectado."]);
  });
});
