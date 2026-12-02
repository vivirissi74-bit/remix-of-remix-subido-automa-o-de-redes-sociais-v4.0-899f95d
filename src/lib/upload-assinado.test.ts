import { describe, expect, it } from "vitest";

import { corpoDoEnvio, mensagemDoStorage, pedidoDeEnvio, porcentagem } from "@/lib/upload-assinado";

describe("pedidoDeEnvio (igual ao uploadToSignedUrl do storage-js)", () => {
  it("monta PUT /object/upload/sign/{bucket}/{path}?token com a sessão", () => {
    const pedido = pedidoDeEnvio({
      supabaseUrl: "https://abc.supabase.co/",
      apiKey: "anon-jwt",
      accessToken: "sessao",
      bucket: "renders",
      path: "/edits/uploads/0000.mp4",
      token: "tok en",
    });
    expect(pedido.url).toBe(
      "https://abc.supabase.co/storage/v1/object/upload/sign/renders/edits/uploads/0000.mp4?token=tok+en",
    );
    expect(pedido.headers).toEqual({
      apikey: "anon-jwt",
      "x-upsert": "false",
      Authorization: "Bearer sessao",
    });
  });

  it("sem sessão, chave nova não vai como Bearer; a antiga vai", () => {
    const base = { supabaseUrl: "https://x.co", bucket: "renders", path: "a.mp4", token: "t" };
    expect(pedidoDeEnvio({ ...base, apiKey: "sb_publishable_1" }).headers.Authorization).toBe(
      undefined,
    );
    expect(pedidoDeEnvio({ ...base, apiKey: "jwt" }).headers.Authorization).toBe("Bearer jwt");
  });
});

describe("porcentagem", () => {
  it("de 0 a 100, inteiro; sem total, null", () => {
    expect(porcentagem(0, 100)).toBe(0);
    expect(porcentagem(55.9, 100)).toBe(55);
    expect(porcentagem(120, 100)).toBe(100);
    expect(porcentagem(10, 0)).toBeNull();
  });
});

describe("corpoDoEnvio e erros", () => {
  it("FormData com cacheControl e o arquivo no campo vazio", () => {
    const body = corpoDoEnvio(new Blob(["x"], { type: "video/mp4" }));
    expect(body.get("cacheControl")).toBe("3600");
    expect(body.get("")).toBeInstanceOf(Blob);
  });

  it("lê a mensagem do Storage", () => {
    expect(mensagemDoStorage(413, '{"statusCode":"413","message":"Payload too large"}')).toBe(
      "Payload too large",
    );
    expect(mensagemDoStorage(500, "<html>")).toBe("HTTP 500");
  });
});
