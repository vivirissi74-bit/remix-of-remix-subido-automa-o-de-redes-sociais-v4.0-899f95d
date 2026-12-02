import { describe, expect, it } from "vitest";

import {
  CLONE_PLAN_MESSAGE,
  cloneGate,
  remakeRequirements,
  remakeVoiceChoiceReason,
  remakeVoiceProvider,
  remakeWithVoice,
  SPEECH_CHARS_PER_SECOND_CATALOG,
  SPEECH_DURATION_TOLERANCE_CATALOG,
  speechFit,
  speechSeconds,
  type RemakeVoiceRow,
} from "./remake-options";

const heygenClone: RemakeVoiceRow = {
  id: "11111111-1111-1111-1111-111111111111",
  provider: "heygen",
  status: "ready",
  gender: "female",
};
const elevenDefault: RemakeVoiceRow = {
  id: "22222222-2222-2222-2222-222222222222",
  provider: "elevenlabs",
  status: "ready",
  gender: "male",
  is_default: true,
};

describe("remakeVoiceProvider", () => {
  it("sem fala nova, ninguém fala", () => {
    expect(remakeVoiceProvider({ speech: "  " })).toBeNull();
  });

  it("a voz salva escolhida manda (voz HeyGen não pede ElevenLabs)", () => {
    expect(
      remakeVoiceProvider(
        { speech: "Oi", voice_gender: "custom", brand_voice_id: heygenClone.id },
        [heygenClone],
      ),
    ).toBe("heygen");
  });

  it("a minha voz e o Voice ID colado saem pela ElevenLabs", () => {
    expect(remakeVoiceProvider({ speech: "Oi", voice_gender: "own" })).toBe("elevenlabs");
    expect(remakeVoiceProvider({ speech: "Oi", voice_gender: "custom", voice_id: "abc" })).toBe(
      "elevenlabs",
    );
  });

  it("modelo do catálogo = Replicate", () => {
    expect(remakeVoiceProvider({ speech: "Oi", voice_gender: "female", tts_model_id: "m" })).toBe(
      "replicate",
    );
  });

  it("voz feminina/masculina usa a padrão de Vozes só se o gênero casar", () => {
    const heygenDefault = { ...heygenClone, is_default: true };
    expect(remakeVoiceProvider({ speech: "Oi", voice_gender: "female" }, [heygenDefault])).toBe(
      "heygen",
    );
    expect(remakeVoiceProvider({ speech: "Oi", voice_gender: "male" }, [heygenDefault])).toBe(
      "elevenlabs",
    );
    expect(
      remakeVoiceProvider({ speech: "Oi", voice_gender: "female" }, [
        { ...heygenDefault, status: "processing" },
      ]),
    ).toBe("elevenlabs");
    expect(remakeVoiceProvider({ speech: "Oi", voice_gender: "male" }, [elevenDefault])).toBe(
      "elevenlabs",
    );
  });
});

describe("remakeRequirements", () => {
  it("fala com voz HeyGen não exige ElevenLabs", () => {
    const need = remakeRequirements({ speech: "Oi" }, false, false, "heygen");
    expect(need).toContain("heygen");
    expect(need).not.toContain("elevenlabs");
  });

  it("sem provedor informado, segue o padrão de antes", () => {
    expect(remakeRequirements({ speech: "Oi" }, false)).toEqual(["elevenlabs", "heygen"]);
    expect(remakeRequirements({ speech: "Oi", tts_model_id: "m" }, false, true)).toEqual([
      "replicate",
    ]);
  });

  it("legendas continuam pedindo ElevenLabs e Higgsfield", () => {
    const need = remakeRequirements({ speech: "Oi" }, true, false, "heygen");
    expect(need).toEqual(expect.arrayContaining(["heygen", "elevenlabs", "higgsfield"]));
  });
});

describe("cloneGate", () => {
  it("só ok === true libera", () => {
    expect(cloneGate({ pending: false, data: { ok: true } })).toEqual({ state: "ok" });
  });

  it("conferindo segura o envio", () => {
    expect(cloneGate({ pending: true })).toEqual({ state: "checking" });
  });

  it("plano sem clone bloqueia com a frase do plano", () => {
    expect(cloneGate({ pending: false, data: { ok: false } })).toEqual({
      state: "blocked",
      reason: CLONE_PLAN_MESSAGE,
    });
  });

  it("ok null (chave sem user_read) ou sem resposta = não deu para conferir", () => {
    const gate = cloneGate({
      pending: false,
      data: { ok: null, reason: "Não deu para conferir o seu plano: a chave não tem a permissão." },
    });
    expect(gate).toEqual({
      state: "unknown",
      reason: "Não deu para conferir o seu plano: a chave não tem a permissão.",
    });
    const raw = cloneGate({ pending: false, data: { ok: null, reason: "Falha de rede." } });
    expect(raw.state).toBe("unknown");
    expect(raw.state !== "ok" && raw.state !== "checking" && raw.reason).toMatch(
      /^Não deu para conferir o seu plano da ElevenLabs: Falha de rede\.$/,
    );
    expect(cloneGate({ pending: false, data: null }).state).toBe("unknown");
  });
});

describe("A minha voz que não clonou (D10)", () => {
  const job = {
    status: "failed",
    config: { mode: "remake", remake: { voice_gender: "own" as const } },
    artifacts: { voice_choice: { reason: "Seu plano da ElevenLabs não clona voz." } },
  };

  it("oferece as saídas só com o marco do motor, no remake com a própria voz que falhou", () => {
    expect(remakeVoiceChoiceReason(job)).toBe("Seu plano da ElevenLabs não clona voz.");
    expect(remakeVoiceChoiceReason({ ...job, status: "videos" })).toBeNull();
    expect(remakeVoiceChoiceReason({ ...job, artifacts: {} })).toBeNull();
    expect(
      remakeVoiceChoiceReason({
        ...job,
        config: { mode: "remake", remake: { voice_gender: "female" as const } },
      }),
    ).toBeNull();
    expect(remakeVoiceChoiceReason({ ...job, artifacts: { voice_choice: {} } })).toBe(
      "Não deu para clonar a sua voz.",
    );
  });

  it("troca a voz no pedido e tira a amostra do clone", () => {
    const remake = {
      source_path: "director/uploads/x.mp4",
      duration_s: 10,
      speech: "Oi",
      voice_gender: "own" as const,
      voice_sample_path: "director/uploads/v.wav",
      person_gender: "male" as const,
    };
    expect(remakeWithVoice(remake, { kind: "gender", gender: "female" })).toMatchObject({
      speech: "Oi",
      voice_gender: "female",
      voice_sample_path: null,
      person_gender: null,
      brand_voice_id: null,
      voice_id: null,
    });
    expect(
      remakeWithVoice(remake, {
        kind: "brand",
        voice: { id: heygenClone.id, provider: "heygen", provider_voice_id: "hg1" },
      }),
    ).toMatchObject({ voice_gender: "custom", brand_voice_id: heygenClone.id, voice_id: null });
    expect(
      remakeWithVoice(remake, {
        kind: "brand",
        voice: { id: elevenDefault.id, provider: "elevenlabs", provider_voice_id: "EL123456789" },
      }),
    ).toMatchObject({ voice_gender: "custom", voice_id: "EL123456789" });
  });
});

describe("speechFit: ritmo da voz", () => {
  it("voz do catálogo: o servidor ajusta a velocidade, então a folga é maior", () => {
    // 41 letras num vídeo de 3,5 s: fora dos 15% da voz da marca, dentro da folga do catálogo
    expect(speechFit(41, 2.2)?.tooLong).toBe(true);
    const catalogo = speechFit(
      41,
      3.5,
      SPEECH_CHARS_PER_SECOND_CATALOG,
      SPEECH_DURATION_TOLERANCE_CATALOG,
    );
    expect(catalogo?.tooLong).toBe(false);
    expect(catalogo?.tooShort).toBe(false);
    // 120 letras em 3,5 s nem com 2× cabem: vai para a foto que fala
    expect(
      speechFit(120, 3.5, SPEECH_CHARS_PER_SECOND_CATALOG, SPEECH_DURATION_TOLERANCE_CATALOG)
        ?.tooLong,
    ).toBe(true);
  });

  it("fala curta segue a mesma regra do servidor: mais de 15% abaixo do vídeo não cabe", () => {
    // 24 letras (~1,6 s) num vídeo de 2,2 s: 27% mais curta, o lipsync recusa (caso real de 10/11)
    expect(speechFit(24, 2.2)?.tooShort).toBe(true);
    // 30 letras (~2,0 s): 9% mais curta, cabe
    expect(speechFit(30, 2.2)?.tooShort).toBe(false);
    expect(speechFit(30, 2.2)?.tooLong).toBe(false);
  });
});

describe("speechSeconds: segundos da fala na tela", () => {
  it("uma casa abaixo de 10 s, inteiro acima", () => {
    expect(speechSeconds(1.6)).toBe("1,6");
    expect(speechSeconds(2.2)).toBe("2,2");
    expect(speechSeconds(12.4)).toBe("12");
    expect(speechSeconds(null)).toBe("0");
  });
});
