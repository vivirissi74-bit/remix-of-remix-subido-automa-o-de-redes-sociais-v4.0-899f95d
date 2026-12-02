import { describe, expect, it } from "vitest";

import { fichaDe } from "@/lib/fichas-de-video";
import {
  impedimentoDoModelo,
  modeloInicial,
  pedidoDaCena,
  pedidoParaModelo,
} from "@/lib/linha-da-tela";
import {
  camposDaLinha,
  cenaDoPedido,
  impedimento,
  modeloDaCena,
  type ModeloDoCatalogo,
  type PedidoDeCena,
  travaDasFotos,
} from "@/lib/linha-do-tempo";

// As três linhas do Grok como estão no seed (schema do Replicate lido em 20/11/2026).
const GROK: ModeloDoCatalogo = {
  model_id: "xai/grok-imagine-video",
  provider: "replicate",
  label: "Grok Imagine Video",
  cost: { unit: "per_second", usd: 0.07, by_resolution: { "480p": 0.05, "720p": 0.07 } },
  limits: {
    duration_min: 1,
    duration_max: 15,
    resolutions: ["480p", "720p"],
    aspect_ratios: ["9:16", "16:9", "1:1", "4:3", "3:4", "3:2", "2:3"],
  } as ModeloDoCatalogo["limits"],
  input_template: {
    prompt: "{{prompt}}",
    image: "{{keyframe_url}}",
    duration: "{{duration_int}}",
    resolution: "{{resolution}}",
    aspect_ratio: "9:16",
  },
  required_inputs: ["prompt"],
};
const GROK_15: ModeloDoCatalogo = {
  ...GROK,
  model_id: "xai/grok-imagine-video-1.5",
  label: "Grok Imagine Video 1.5",
  cost: { unit: "per_second", usd: 0.08 },
  required_inputs: ["prompt", "image"],
};
const GROK_R2V: ModeloDoCatalogo = {
  model_id: "xai/grok-imagine-r2v",
  provider: "replicate",
  label: "Grok Imagine R2V",
  cost: { unit: "per_second", usd: 0.05 },
  limits: {
    duration_min: 1,
    duration_max: 10,
    resolutions: ["480p", "720p"],
    aspect_ratios: ["9:16", "16:9", "1:1", "4:3", "3:4", "3:2", "2:3"],
    max_refs: 7,
    ref_roles: ["pessoa", "objeto", "roupa", "lugar"],
  } as ModeloDoCatalogo["limits"],
  input_template: {
    prompt: "{{prompt}}",
    reference_images: "{{reference_urls}}",
    duration: "{{duration_int}}",
    resolution: "{{resolution}}",
    aspect_ratio: "9:16",
  },
  required_inputs: ["prompt", "reference_images"],
};
// O Kling 4.0 de hoje: recebe fotos pelo motor do roteiro, mas sem ref_roles a tela não oferece.
const KLING: ModeloDoCatalogo = {
  model_id: "kwaivgi/kling-v4.0",
  provider: "replicate",
  cost: { unit: "per_second", usd: 0.157 },
  limits: { duration_min: 3, duration_max: 30, max_refs: 4 },
  input_template: {
    prompt: "{{prompt}}",
    start_image: "{{keyframe_url}}",
    reference_images: "{{reference_urls}}",
    duration: "{{duration_int}}",
  },
  required_inputs: ["prompt"],
};
// Veo de hoje: aspect_ratios com um valor só (o valor fixo do template antigo).
const VEO: ModeloDoCatalogo = {
  model_id: "google/veo-3.1",
  provider: "replicate",
  cost: { unit: "per_second", usd: 0.2 },
  limits: { durations: [4, 6, 8], aspect_ratios: ["9:16"] },
  input_template: { prompt: "{{prompt}}", image: "{{keyframe_url}}", aspect_ratio: "9:16" },
  required_inputs: ["prompt"],
};

const montar = (e: ModeloDoCatalogo) =>
  modeloDaCena(e, fichaDe(e.model_id, e.limits), { resolucao: "720p", conectado: true });

const PEDIDO: PedidoDeCena = {
  modelo_id: GROK_R2V.model_id,
  pedido: "A apresentadora mostra a garrafa sobre a mesa.",
  seg: 8,
  resolucao: "720p",
  inicio: "texto",
  inicio_path: null,
  imagem_formato: null,
  fala: "",
  legenda: false,
  pessoas: true,
};
const AVATAR = "3f0c2a52-7d8e-4b8b-9a51-1d2e3f4a5b6c";
const PESSOA = { papel: "pessoa" as const, avatar_id: AVATAR };
const GARRAFA = { papel: "objeto" as const, path: "director/uploads/garrafa.jpg" };
const ctx = { formato: "9:16" as const, numero: 1 };

describe("camposDaLinha: a cena aceita o que a linha do catálogo diz", () => {
  it("Grok video: quadro opcional, sem fotos, os dois formatos", () => {
    const m = montar(GROK);
    expect(m.aceita_imagem).toBe(true);
    expect(m.aceita_so_texto).toBe(true);
    expect(m.referencias).toBeUndefined();
    expect(m.formatos).toEqual(["9:16", "16:9"]);
    expect(m.duracoes[0]).toBe(1);
  });

  it("Grok 1.5: o quadro é obrigatório (só do texto travado)", () => {
    const m = montar(GROK_15);
    expect(m.aceita_imagem).toBe(true);
    expect(m.aceita_so_texto).toBe(false);
  });

  it("Grok R2V: sem quadro, até 7 fotos com os quatro papéis, exigidas", () => {
    const m = montar(GROK_R2V);
    expect(m.aceita_imagem).toBe(false);
    expect(m.aceita_so_texto).toBe(true);
    expect(m.referencias).toEqual({
      max: 7,
      papeis: ["pessoa", "objeto", "roupa", "lugar"],
      obrigatoria: true,
    });
    expect(Math.max(...m.duracoes)).toBe(10);
  });

  it("Kling 4.0 e Veo seguem como hoje (sem ref_roles, lista de um formato só)", () => {
    const k = montar(KLING);
    expect([k.aceita_imagem, k.aceita_so_texto, k.referencias, k.formatos]).toEqual([
      true,
      true,
      undefined,
      undefined,
    ]);
    const v = montar(VEO);
    expect([v.aceita_imagem, v.aceita_so_texto, v.formatos]).toEqual([true, true, undefined]);
  });

  it("template vazio é o mesmo que sem template (não tira o quadro de ninguém)", () => {
    expect(camposDaLinha({ limits: {}, input_template: {} }, "replicate").aceita_imagem).toBe(true);
  });

  it("sem template (Cinema Studio, montado no código), vale a exceção do provedor", () => {
    expect(camposDaLinha({ limits: {} }, "higgsfield").aceita_imagem).toBe(false);
    expect(camposDaLinha({ limits: {} }, "replicate").aceita_imagem).toBe(true);
  });
});

describe("impedimento com fotos e formatos", () => {
  const r2v = montar(GROK_R2V);

  it("R2V sem foto: precisa de pelo menos uma; com a pessoa e a garrafa, gera", () => {
    expect(impedimento(PEDIDO, r2v, ctx)?.codigo).toBe("sem_fotos");
    expect(impedimento({ ...PEDIDO, referencias: [PESSOA, GARRAFA] }, r2v, ctx)).toBeNull();
  });

  it("R2V não começa de quadro nem da anterior", () => {
    expect(
      impedimento(
        {
          ...PEDIDO,
          inicio: "imagem",
          inicio_path: "director/uploads/a.jpg",
          referencias: [GARRAFA],
        },
        r2v,
        ctx,
      )?.codigo,
    ).toBe("nao_comeca_de_quadro");
  });

  it("Grok 1.5 só do texto: precisa de quadro", () => {
    expect(
      impedimento({ ...PEDIDO, modelo_id: GROK_15.model_id }, montar(GROK_15), ctx)?.codigo,
    ).toBe("precisa_de_quadro");
  });

  it("fotos demais, papel fora e foto sem origem", () => {
    const oito = Array.from({ length: 8 }, () => GARRAFA);
    expect(travaDasFotos(oito, r2v.referencias)?.codigo).toBe("fotos_demais");
    expect(travaDasFotos([{ papel: "pessoa" }], r2v.referencias)?.codigo).toBe("foto_sem_origem");
    expect(
      travaDasFotos([GARRAFA], { max: 3, papeis: ["pessoa"], obrigatoria: false })?.codigo,
    ).toBe("papel_nao_aceito");
  });

  it("modelo sem fotos recusa fotos, com o conserto de tirar", () => {
    const t = impedimento({ ...PEDIDO, referencias: [GARRAFA] }, montar(GROK), ctx);
    expect(t?.codigo).toBe("nao_recebe_fotos");
    expect(t?.conserto?.muda).toEqual({ referencias: [] });
  });

  it("foto de pessoa conta como gente: o modelo que recusa rosto trava", () => {
    const recusa = { ...r2v, aceita_pessoas: false };
    expect(
      impedimento({ ...PEDIDO, pessoas: false, referencias: [PESSOA] }, recusa, ctx)?.codigo,
    ).toBe("recusa_pessoas");
  });

  it("formato que o modelo não faz trava; lista de um valor só não trava", () => {
    const soVertical = { ...montar(GROK), formatos: ["9:16" as const] };
    expect(
      impedimento({ ...PEDIDO, modelo_id: GROK.model_id }, soVertical, {
        formato: "16:9",
        numero: 1,
      })?.codigo,
    ).toBe("formato_nao_aceito");
    expect(
      impedimento({ ...PEDIDO, modelo_id: VEO.model_id, seg: 8 }, montar(VEO), {
        formato: "16:9",
        numero: 1,
      }),
    ).toBeNull();
  });
});

describe("a tela com as fotos", () => {
  it("a foto que falta não tira o R2V da lista (as fotos se escolhem depois dele)", () => {
    expect(impedimentoDoModelo(PEDIDO, montar(GROK_R2V), ctx)).toBeNull();
  });

  it("trocar para um modelo sem fotos tira as fotos; para o R2V, ficam as que ele recebe", () => {
    const comFotos = { ...PEDIDO, referencias: [PESSOA, GARRAFA] };
    expect(pedidoParaModelo(comFotos, montar(GROK)).referencias).toBeUndefined();
    const soPessoa = {
      ...montar(GROK_R2V),
      referencias: { max: 1, papeis: ["pessoa" as const], obrigatoria: true },
    };
    expect(pedidoParaModelo(comFotos, soPessoa).referencias).toEqual([PESSOA]);
  });

  it("a cena guarda as fotos e o refazer herda", () => {
    const cena = cenaDoPedido(
      { ...PEDIDO, referencias: [PESSOA, GARRAFA] },
      montar(GROK_R2V),
      "c1",
      "2026-11-20T00:00:00Z",
    );
    expect(cena.referencias).toEqual([PESSOA, GARRAFA]);
    expect(pedidoDaCena(cena, "9:16").referencias).toEqual([PESSOA, GARRAFA]);
  });
});

describe("correções da revisão", () => {
  it("o R2V sem fotos nunca vem marcado sozinho; com fotos, pode", () => {
    const modelos = [montar(GROK_R2V), montar(GROK)];
    expect(modeloInicial(modelos, null, PEDIDO, ctx)?.id).toBe(GROK.model_id);
    expect(modeloInicial(modelos, null, { ...PEDIDO, referencias: [GARRAFA] }, ctx)?.id).toBe(
      GROK_R2V.model_id,
    );
  });

  it("modelo que exige quadro, na cena 1: a saída é começar de uma imagem", () => {
    const t = impedimento({ ...PEDIDO, modelo_id: GROK_15.model_id }, montar(GROK_15), ctx);
    expect(t?.conserto?.muda).toEqual({ inicio: "imagem" });
  });

  it("fotos só na forma que o motor manda (reference_images com {{reference_urls}})", () => {
    const outraForma = {
      ...GROK_R2V,
      input_template: { prompt: "{{prompt}}", image_input: { $list: "reference_urls" } },
    };
    expect(montar(outraForma).referencias).toBeUndefined();
  });
});
