import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { linhasDasCapacidades, linhasDaExperiencia, linhasDoReplicate } = await import("./sessao");
type Linha = import("./sessao").LinhaDoCatalogo & { active: boolean };

// Catálogo de exemplo: ativos e inativos, vários provedores, primários e não
// primários, experiências. A fatia em memória tem que dar o MESMO que o filtro
// que o banco fazia antes (L6, docs/camada-de-dados.md, passo 1).
const L = (model_id: string, capability: string, extra: Partial<Linha> = {}): Linha => ({
  id: model_id,
  model_id,
  capability,
  cost: { usd: 0.1, unit: "per_second" },
  limits: {},
  is_primary: false,
  provider: "replicate",
  tier: null,
  experience: [],
  active: true,
  ...extra,
});

const AMOSTRA: Linha[] = [
  L("b/scene-2", "scene_i2v", { experience: ["scenes"], tier: "top" }),
  L("a/scene-1", "scene_i2v", { is_primary: true, experience: ["scenes"], tier: "default" }),
  L("c/scene-off", "scene_i2v", { active: false, is_primary: true, experience: ["scenes"] }),
  L("higgs/cinema", "scene_i2v", { provider: "higgsfield", experience: ["scenes"] }),
  L("v2v/1", "scene_v2v", { experience: ["restyle"] }),
  L("swap/1", "person_swap", { experience: ["person_swap"] }),
  L("kf/1", "keyframe", { is_primary: true }),
  L("kf/0", "keyframe"),
  L("tts/eleven", "tts", { provider: "elevenlabs", experience: ["avatar_script"] }),
  L("tts/1", "tts"),
  L("talk/1", "talking_avatar", { experience: ["photo_presenter"] }),
  L("lip/1", "lipsync_post", { experience: ["change_speech"] }),
  L("ident/1", "avatar_identity"),
  L("util/concat", "util_concat", { is_primary: true }),
  L("util/merge", "util_audio_merge"),
  L("magpai-app/cog-ffmpeg", "util_captions"),
  L("util/off", "util_concat", { active: false }),
  L("eleven/clone", "voice_create", { provider: "elevenlabs", tier: "default" }),
  L("heygen/voice", "voice_create", { provider: "heygen" }),
  L("heygen/avatar-photo", "avatar_create", { provider: "heygen" }),
  L("higgs/avatar", "avatar_create", { provider: "higgsfield" }),
  L("heygen/avatar-off", "avatar_create", { provider: "heygen", active: false }),
];

/** O que a consulta do catálogo da sessão traz: só os ativos. */
const catalogo = (hub = true) => ({
  linhas: AMOSTRA.filter((l) => l.active).map((l) =>
    hub ? l : { ...l, provider: undefined, tier: undefined, experience: undefined },
  ),
  hub,
});

/** order by is_primary desc, model_id (o banco). */
const ordemDoBanco = (a: Linha, b: Linha) =>
  a.is_primary !== b.is_primary
    ? a.is_primary
      ? -1
      : 1
    : a.model_id < b.model_id
      ? -1
      : a.model_id > b.model_id
        ? 1
        : 0;
const ids = (linhas: { model_id: string }[]) => linhas.map((l) => l.model_id);

const CAPACIDADES_EM_USO = [
  "scene_i2v",
  "scene_v2v",
  "person_swap",
  "keyframe",
  "tts",
  "talking_avatar",
  "lipsync_post",
  "avatar_identity",
];
const EXPERIENCIAS = [
  "scenes",
  "presenter_in_scenes",
  "avatar_script",
  "photo_presenter",
  "digital_twin",
  "idea_to_video",
  "change_speech",
  "translate",
  "restyle",
  "person_swap",
  "captions",
  "reframe_upscale",
  "music",
];

describe("fatia do catálogo = filtro antigo do banco", () => {
  for (const cap of CAPACIDADES_EM_USO) {
    it(`Replicate · ${cap}`, () => {
      const antigo = AMOSTRA.filter(
        (l) => l.active && l.capability === cap && l.provider === "replicate",
      ).sort(ordemDoBanco);
      expect(ids(linhasDoReplicate(catalogo(), cap))).toEqual(ids(antigo));
    });
    it(`Replicate · ${cap} (banco sem as colunas do hub: sem filtro de provedor)`, () => {
      const antigo = AMOSTRA.filter((l) => l.active && l.capability === cap).sort(ordemDoBanco);
      expect(ids(linhasDoReplicate(catalogo(false), cap))).toEqual(ids(antigo));
    });
  }

  for (const exp of EXPERIENCIAS) {
    it(`experiência · ${exp}`, () => {
      const antigo = AMOSTRA.filter((l) => l.active && (l.experience ?? []).includes(exp));
      expect(ids(linhasDaExperiencia(catalogo(), exp) ?? []).sort()).toEqual(ids(antigo).sort());
    });
  }

  it("experiência sem as colunas do hub: null, como antes", () => {
    expect(linhasDaExperiencia(catalogo(false), "scenes")).toBeNull();
  });

  it("montagem: as 3 capacidades, primário primeiro", () => {
    const caps = ["util_audio_merge", "util_concat", "util_captions"];
    const antigo = AMOSTRA.filter((l) => l.active && caps.includes(l.capability ?? ""));
    const fatia = linhasDasCapacidades(catalogo(), caps);
    expect(ids(fatia).sort()).toEqual(ids(antigo).sort());
    expect(fatia[0].is_primary).toBe(true);
  });

  it("voice_create e avatar_create da HeyGen", () => {
    expect(ids(linhasDasCapacidades(catalogo(), ["voice_create"])).sort()).toEqual(
      ["eleven/clone", "heygen/voice"].sort(),
    );
    expect(ids(linhasDasCapacidades(catalogo(), ["avatar_create"], "heygen"))).toEqual([
      "heygen/avatar-photo",
    ]);
  });
});
