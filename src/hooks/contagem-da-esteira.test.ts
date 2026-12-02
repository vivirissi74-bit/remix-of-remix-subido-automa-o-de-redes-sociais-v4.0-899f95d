import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { contarPorEstagio } = await import("./use-content-pieces");

describe("contagem da esteira numa leitura só", () => {
  it("separa aprovadas com e sem data, e conta cada estado", () => {
    expect(
      contarPorEstagio([
        { status: "draft", scheduled_at: null },
        { status: "draft", scheduled_at: null },
        { status: "approved", scheduled_at: null },
        { status: "approved", scheduled_at: "2026-11-22T10:00:00Z" },
        { status: "published", scheduled_at: "2026-11-20T10:00:00Z" },
        { status: "rejected", scheduled_at: null },
        { status: "archived", scheduled_at: null },
        { status: "desconhecido", scheduled_at: null },
      ]),
    ).toEqual({ draft: 2, approved: 1, agendadas: 1, published: 1, rejected: 1, archived: 1 });
  });
});
