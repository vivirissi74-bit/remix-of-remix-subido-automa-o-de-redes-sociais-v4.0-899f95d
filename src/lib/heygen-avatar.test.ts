import { describe, expect, it } from "vitest";

import {
  avatarBuildState,
  apresentadorAutorizado,
  avatarCreateCostLabel,
  CONSENT_TTL_MS,
  previaDoClone,
  PRICE_TBD,
  situacaoDoClone,
  vozForaDaHeygen,
} from "@/lib/heygen-avatar";

describe("avatarCreateCostLabel", () => {
  it("nunca mostra número sem preço conferido", () => {
    expect(avatarCreateCostLabel(undefined)).toBe(PRICE_TBD);
    expect(avatarCreateCostLabel({ cost: { usd: 1, verified: false } })).toBe(PRICE_TBD);
    expect(avatarCreateCostLabel({ cost: { usd: 1 } })).toBe(PRICE_TBD);
  });
  it("nunca diz grátis", () => {
    expect(avatarCreateCostLabel({ cost: { usd: 0, verified: true } })).toBe(PRICE_TBD);
  });
  it("mostra o preço conferido", () => {
    expect(avatarCreateCostLabel({ cost: { usd: 2, verified: true } })).toMatch(/por avatar$/);
  });
});

describe("avatarBuildState", () => {
  const base = { ready: false, status: "processing", error: null, consent_status: null } as const;
  it("foto e descrição: criando, pronto, falhou com motivo", () => {
    expect(avatarBuildState({ ...base, type: "prompt" }).kind).toBe("creating");
    expect(avatarBuildState({ ...base, type: "photo", ready: true }).text).toBe("Pronto");
    expect(
      avatarBuildState({ ...base, type: "photo", status: "failed", error: "Sem créditos." }).text,
    ).toBe("Falhou: Sem créditos.");
  });
  it("twin: o pronto vem de ready, não do consentimento cru", () => {
    expect(
      avatarBuildState({
        ...base,
        type: "digital_twin",
        status: "completed",
        consent_status: "accepted",
      }).kind,
    ).toBe("consent");
    expect(avatarBuildState({ ...base, type: "digital_twin", ready: true }).kind).toBe("ready");
    expect(
      avatarBuildState({ ...base, type: "digital_twin", consent_status: "rejected" }).kind,
    ).toBe("failed");
  });
  it("twin autorizado e ainda treinando: não pede a autorização de novo", () => {
    const state = avatarBuildState({ ...base, type: "digital_twin", consent_status: "accepted" });
    expect(state.kind).toBe("creating");
    expect(state.text).toMatch(/Treinando o clone/);
    expect(
      avatarBuildState({ ...base, type: "digital_twin", consent_status: "pending" }).kind,
    ).toBe("consent");
    expect(
      avatarBuildState({ ...base, type: "digital_twin", status: "pending_consent" }).kind,
    ).toBe("consent");
  });
  it("falha do treino: motivo em português, com o que fazer", () => {
    const failed = { ...base, type: "digital_twin", status: "failed" } as const;
    expect(
      avatarBuildState({ ...failed, error: "Footage duration must be between 15s and 600s" }).text,
    ).toBe("Falhou: o vídeo precisa ter de 15 s a 10 min. Envie outro vídeo.");
    expect(avatarBuildState({ ...failed, error: "No face detected" }).text).toBe(
      "Falhou: a HeyGen não aceitou este vídeo. Resposta da HeyGen: No face detected",
    );
    expect(avatarBuildState({ ...failed, error: null }).text).toMatch(/Envie outro vídeo/);
  });
});

describe("vozForaDaHeygen", () => {
  it("avisa da voz do Replicate salva no apresentador, que a HeyGen não fala", () => {
    expect(vozForaDaHeygen({ provider: "replicate", voice_id: "Portuguese_CalmLeader" })).toBe(
      true,
    );
  });

  it("não avisa quando o apresentador tem voz para a HeyGen ou não tem voz", () => {
    expect(
      vozForaDaHeygen({
        provider: "replicate",
        voice_id: "Portuguese_CalmLeader",
        heygen_voice: { provider: "twin" },
      }),
    ).toBe(false);
    expect(vozForaDaHeygen({ provider: "replicate" })).toBe(false);
    expect(vozForaDaHeygen(null)).toBe(false);
  });
});

describe("situacaoDoClone (linha sob o crachá em Apresentadores)", () => {
  const agora = 1_800_000_000_000;
  const twin = {
    ready: false,
    status: "processing" as const,
    error: null,
    type: "digital_twin" as const,
    consent_status: "pending" as const,
    consent_url_at: agora - 60_000,
  };

  it("nada sem clone ou com ele pronto", () => {
    expect(situacaoDoClone(null, agora, true)).toBeNull();
    expect(situacaoDoClone({ ...twin, ready: true }, agora, true)).toBeNull();
  });

  it("falta a autorização: link válido pede para pegar o link; vencido, gerar outro ou arquivar", () => {
    expect(situacaoDoClone(twin, agora, true)).toMatch(/Falta gravar a autorização/);
    const vencido = { ...twin, consent_url_at: agora - CONSENT_TTL_MS - 1 };
    expect(situacaoDoClone(vencido, agora, true)).toMatch(/link venceu.*Clique.*arquivar/);
    expect(situacaoDoClone(vencido, agora, false)).toMatch(/Peça a um administrador/);
  });

  it("autorização gravada e a HeyGen treinando; falha", () => {
    expect(situacaoDoClone({ ...twin, consent_status: "accepted" }, agora, true)).toMatch(
      /preparando/,
    );
    expect(situacaoDoClone({ ...twin, status: "failed" }, agora, true)).toMatch(/falhou/);
  });
});

describe("previaDoClone", () => {
  it("só https", () => {
    expect(previaDoClone({ preview_image_url: "https://resource2.heygen.ai/a.jpg" })).toBe(
      "https://resource2.heygen.ai/a.jpg",
    );
    expect(previaDoClone({ preview_image_url: "http://x/a.jpg" })).toBeNull();
    expect(previaDoClone({ preview_image_url: "javascript:alert(1)" })).toBeNull();
    expect(previaDoClone(null)).toBeNull();
  });
});

describe("apresentadorAutorizado (listas mostram só o que foi autorizado)", () => {
  // os cinco "sam" do TESTE 2 (brand_avatars, 23/11), só os campos que decidem
  const twin = (extra: Record<string, unknown>) => ({
    provider_refs: {
      heygen: {
        type: "digital_twin" as const,
        ready: false,
        consent_status: "pending" as const,
        ...extra,
      },
    },
  });
  const reais = {
    "5cbbb216 (pendente, sem foto)": twin({ status: "processing" }),
    "97f149d6 (pendente, sem foto)": twin({ status: "processing" }),
    "94fb4f19 (pendente, sem foto)": twin({ status: "processing" }),
    "923a1868 (pendente, completed, ganhou foto da prévia)": {
      reference_image_path: "avatars/923a1868-f7fd-4b90-b121-c25655affbdd/heygen-preview.jpg",
      ...twin({ status: "completed" }),
    },
    "90d3efd8 (autorizado e pronto)": {
      reference_image_path: "avatars/90d3efd8-2c37-4cb2-8692-f5cca258809c/heygen-preview.jpg",
      ...twin({ status: "completed", ready: true, consent_status: "accepted" }),
    },
  };

  it("dos cinco reais, só o autorizado aparece", () => {
    const visiveis = Object.entries(reais)
      .filter(([, a]) => apresentadorAutorizado(a))
      .map(([nome]) => nome);
    expect(visiveis).toEqual(["90d3efd8 (autorizado e pronto)"]);
  });

  it("foto não autoriza clone; autorização aceita (ainda treinando) autoriza", () => {
    const comPrevia = {
      reference_image_path: "avatars/a/heygen-preview.jpg",
      ...twin({ status: "completed" }),
    };
    expect(apresentadorAutorizado(comPrevia)).toBe(false);
    // apresentador de foto que já existia e ganhou um clone pendente continua
    const deFoto = {
      reference_image_path: "avatars/b/portrait.jpg",
      identity_pack_paths: ["avatars/b/1.jpg"],
      ...twin({}),
    };
    expect(apresentadorAutorizado(deFoto)).toBe(true);
    expect(apresentadorAutorizado(twin({ consent_status: "accepted", status: "processing" }))).toBe(
      true,
    );
    expect(apresentadorAutorizado(twin({ consent_status: "rejected" }))).toBe(false);
  });

  it("sem clone da HeyGen (foto, descrição, cadastro simples) não pede autorização", () => {
    expect(apresentadorAutorizado({})).toBe(true);
    expect(apresentadorAutorizado({ provider_refs: null })).toBe(true);
    expect(
      apresentadorAutorizado({
        provider_refs: { heygen: { type: "photo", ready: false, consent_status: null } },
      }),
    ).toBe(true);
  });
});
