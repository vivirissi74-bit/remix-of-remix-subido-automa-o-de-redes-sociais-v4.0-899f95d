import { describe, expect, it } from "vitest";

import { TregError } from "../../supabase/functions/_shared/treg";
import {
  TREG_POSTS_ENDPOINT,
  TREG_PROFILE_ENDPOINT,
  parseTregPosts,
  parseTregProfile,
  readInstagramByTreg,
} from "../../supabase/functions/_shared/treg-instagram";

// Recortes da resposta real do @petz pelo Treg (11/11/2026).
const perfil = {
  code: 200,
  data: {
    status: "ok",
    data: {
      user: {
        username: "petz",
        id: "1956044199",
        full_name: "Petz",
        biography: "Tudo que seu pet precisa.\nVeterinário @seres",
        edge_followed_by: { count: 977460 },
        is_private: false,
        profile_pic_url: "https://cdn/p150.jpg",
        profile_pic_url_hd: "https://cdn/phd.jpg",
      },
    },
  },
};

const posts = {
  success: true,
  user: { username: "petz" },
  items: [
    {
      code: "DfnMpa7kR-8",
      media_type: 8,
      product_type: "carousel_container",
      taken_at: 1794424128,
      like_count: 20,
      comment_count: 0,
      play_count: null,
      caption: { text: "Você costuma observar os sinais que seu pet dá?" },
      image_versions2: { candidates: [{ url: "https://cdn/capa.jpg" }] },
      like_and_view_counts_disabled: false,
    },
    {
      code: "DfAAAreel",
      media_type: 2,
      product_type: "clips",
      taken_at: 1794000000,
      like_count: 310,
      comment_count: 12,
      play_count: 45210,
      caption: null,
      like_and_view_counts_disabled: false,
    },
    {
      code: "DfBBBfoto",
      media_type: 1,
      product_type: "feed",
      taken_at: 1793900000,
      like_count: 99,
      comment_count: 3,
      like_and_view_counts_disabled: true,
    },
    { media_type: 1 },
  ],
};

describe("perfil do Instagram pelo Treg", () => {
  it("lê nome, bio, seguidores e a foto grande", () => {
    expect(parseTregProfile(perfil)).toEqual({
      name: "Petz",
      avatar_url: "https://cdn/phd.jpg",
      followers: 977460,
      bio: "Tudo que seu pet precisa.\nVeterinário @seres",
      is_private: false,
    });
  });

  it("resposta sem usuário não vira perfil", () => {
    expect(parseTregProfile({ data: { data: {} } })).toBeNull();
    expect(parseTregProfile(null)).toBeNull();
  });
});

describe("posts do Instagram pelo Treg", () => {
  const lidos = parseTregPosts(posts);

  it("carrossel, reel e foto saem com o formato e o link certos; item sem id fica de fora", () => {
    expect(lidos.map((p) => [p.media_type, p.url])).toEqual([
      ["carousel", "https://www.instagram.com/p/DfnMpa7kR-8/"],
      ["reel", "https://www.instagram.com/reel/DfAAAreel/"],
      ["image", "https://www.instagram.com/p/DfBBBfoto/"],
    ]);
    expect(lidos[0]).toMatchObject({
      caption: "Você costuma observar os sinais que seu pet dá?",
      thumbnail_url: "https://cdn/capa.jpg",
      posted_at: "2026-11-11T19:08:48.000Z",
      likes: 20,
      comments: 0,
      views: null,
      owner: "petz",
    });
  });

  it("visualizações só no reel; curtida escondida pelo autor vira nulo, nunca zero", () => {
    expect(lidos[1].views).toBe(45210);
    expect(lidos[2].likes).toBeNull();
    expect(lidos[2].comments).toBe(3);
  });
});

describe("leitura de uma conta pelo Treg", () => {
  const ok = (body: unknown, cost: number) => ({ body, cost_usd: cost, call_id: "c1" });

  it("junta perfil e posts e soma o custo das duas chamadas", async () => {
    const conta = await readInstagramByTreg("t", "petz", async (endpoint) =>
      endpoint === TREG_PROFILE_ENDPOINT ? ok(perfil, 0.001) : ok(posts, 0.00188),
    );
    expect(conta).toMatchObject({
      handle: "petz",
      name: "Petz",
      followers: 977460,
      error: null,
      cost_usd: 0.00288,
    });
    expect(conta.posts).toHaveLength(3);
  });

  it("perfil fora do ar não derruba os posts", async () => {
    const conta = await readInstagramByTreg("t", "petz", async (endpoint) => {
      if (endpoint === TREG_POSTS_ENDPOINT) return ok(posts, 0.00188);
      throw new TregError(502, "upstream");
    });
    expect(conta.posts).toHaveLength(3);
    expect(conta.followers).toBeNull();
    expect(conta.error).toBeNull();
  });

  it("sem saldo nas duas chamadas: o erro do Treg sobe com o motivo", async () => {
    await expect(
      readInstagramByTreg("t", "petz", async () => {
        throw new TregError(402, "no_balance");
      }),
    ).rejects.toMatchObject({ code: "no_balance" });
  });

  it("conta privada volta com o motivo, sem posts inventados", async () => {
    const privado = structuredClone(perfil);
    privado.data.data.user.is_private = true;
    const conta = await readInstagramByTreg("t", "x", async (endpoint) =>
      endpoint === TREG_PROFILE_ENDPOINT ? ok(privado, 0.001) : ok({ items: [] }, 0.00188),
    );
    expect(conta.error).toMatch(/privada/);
    expect(conta.posts).toEqual([]);
  });
});
