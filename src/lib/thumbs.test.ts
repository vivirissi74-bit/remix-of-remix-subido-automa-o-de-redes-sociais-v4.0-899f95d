import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { assinarMiniaturas, THUMBS_FALHOU } = await import("./thumbs");

describe("miniaturas assinadas", () => {
  it("falha do pedido chega à tela com a frase, em vez de sumir em silêncio", async () => {
    await expect(
      assinarMiniaturas(["thumbs/posts/a.jpg"], async () => ({
        data: null,
        error: { message: "new row violates row-level security policy" },
      })),
    ).rejects.toThrow(THUMBS_FALHOU);
  });

  it("miniatura que não existe fica de fora, sem erro", async () => {
    const out = await assinarMiniaturas(["thumbs/posts/a.jpg", "thumbs/posts/b.jpg"], async () => ({
      data: [
        { path: "thumbs/posts/a.jpg", signedUrl: "https://x/a?token=1", error: null },
        { path: "thumbs/posts/b.jpg", signedUrl: null, error: "Object not found" },
      ],
      error: null,
    }));
    expect(out).toEqual({ "thumbs/posts/a.jpg": "https://x/a?token=1" });
  });
});
