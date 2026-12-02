import { describe, expect, it } from "vitest";

import {
  photoNarration,
  photoVoicePayload,
  photoVoiceUnusable,
  type PhotoVoiceRow,
} from "./photo-voice";

const eleven: PhotoVoiceRow = {
  id: "e1",
  name: "Ana",
  provider: "elevenlabs",
  provider_voice_id: "EXAVITQu4vr4xnSDxMaL",
  source: "clone",
  status: "ready",
};
const heygenClone: PhotoVoiceRow = {
  id: "h1",
  name: "Minha voz",
  provider: "heygen",
  provider_voice_id: "hv",
  source: "clone",
  status: "ready",
};
const heygenLibrary: PhotoVoiceRow = { ...heygenClone, id: "h2", source: "library" };
const voices = [eleven, heygenClone, heygenLibrary];

describe("photoVoicePayload", () => {
  it("voz da marca: só o provedor", () => {
    expect(photoVoicePayload("elevenlabs", voices)).toEqual({ provider: "elevenlabs" });
  });

  it("voz ElevenLabs salva leva o id e o brand_voice_id", () => {
    expect(photoVoicePayload("brand:e1", voices)).toEqual({
      provider: "elevenlabs",
      brand_voice_id: "e1",
      voice_id: "EXAVITQu4vr4xnSDxMaL",
    });
  });

  it("clone HeyGen vai por brand_voice_id, sem voice_id (passa na validação da pista)", () => {
    expect(photoVoicePayload("brand:h1", voices)).toEqual({
      provider: "elevenlabs",
      brand_voice_id: "h1",
    });
  });

  it("voz da biblioteca HeyGen ou não pronta cai na voz da marca", () => {
    expect(photoVoicePayload("brand:h2", voices)).toEqual({ provider: "elevenlabs" });
    expect(photoVoicePayload("brand:e1", [{ ...eleven, status: "processing" }])).toEqual({
      provider: "elevenlabs",
    });
  });
});

describe("photoNarration", () => {
  it("mostra quem fala", () => {
    expect(photoNarration("elevenlabs", voices)).toEqual({
      provider: "elevenlabs",
      voice: "Voz da marca",
    });
    expect(photoNarration("brand:h1", voices)).toEqual({ provider: "heygen", voice: "Minha voz" });
  });
});

describe("photoVoiceUnusable", () => {
  it("só a biblioteca HeyGen fica de fora", () => {
    expect(photoVoiceUnusable(heygenLibrary)).toBe("não vale com o Replicate");
    expect(photoVoiceUnusable(heygenClone)).toBeNull();
    expect(photoVoiceUnusable(eleven)).toBeNull();
  });
});
