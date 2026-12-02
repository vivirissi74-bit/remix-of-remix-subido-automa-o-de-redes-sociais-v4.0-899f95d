import { describe, expect, it } from "vitest";

import { TregError } from "../../supabase/functions/_shared/treg";
import {
  LINKEDIN_MAX_PAGES,
  lerPostsGuardados,
  linkedinIds,
  linkedinSlug,
  parseLinkedinPage,
  parseLinkedinPost,
  paraGuardar,
  readLinkedinPostsByTreg,
} from "../../supabase/functions/_shared/treg-linkedin";

// Formato do Fetchin (exemplo do catálogo do Treg, 30/11/2026), recortado.
const fetchin = {
  id: "urn:li:activity:7508596155145043968",
  shareUrn: "urn:li:share:7508596154448900096",
  content: "Um marco na nossa jornada.",
  date: "2026-09-23T18:40:26.357Z",
  reactionCount: 603,
  commentCount: 63,
  sharesCount: 26,
  imageUrl: null,
  videoUrl: null,
  carouselPdfUrl: null,
  postType: "text",
  shareUrl:
    "https://www.linkedin.com/posts/satyanadella_quantum-activity-7508596155145043968-smXw?utm_source=x",
  images: [],
  video: null,
};

// Formato da HarvestAPI (exemplo do catálogo do Treg), recortado.
const harvest = {
  id: "7400000000000000001",
  linkedinUrl: "https://www.linkedin.com/posts/maria_tema-activity-7400000000000000001-abcd",
  content: "Post com imagem",
  postedAt: { timestamp: 1788930965191, date: "2026-09-09T05:16:05.191Z" },
  postImages: [{ url: "https://media.licdn.com/img.jpg" }],
  engagement: { likes: 2795, comments: 986, shares: 189 },
};

describe("leitura dos posts do LinkedIn pelo Treg", () => {
  it("lê o formato do Fetchin", () => {
    const p = parseLinkedinPost(fetchin);
    expect(p).toMatchObject({
      id: "7508596155145043968",
      text: "Um marco na nossa jornada.",
      posted_at: "2026-09-23T18:40:26.357Z",
      likes: 603,
      comments: 63,
      shares: 26,
      media_type: "text",
      url: fetchin.shareUrl,
    });
    expect(p?.ids).toEqual(expect.arrayContaining(["7508596155145043968", "7508596154448900096"]));
  });

  it("lê o formato da HarvestAPI", () => {
    const p = parseLinkedinPost(harvest);
    expect(p).toMatchObject({
      id: "7400000000000000001",
      likes: 2795,
      comments: 986,
      shares: 189,
      media_type: "image",
      thumbnail_url: "https://media.licdn.com/img.jpg",
      posted_at: "2026-09-09T05:16:05.191Z",
    });
  });

  it("nomes comuns de outros provedores e contador ausente vira null, não 0", () => {
    const p = parseLinkedinPost({
      urn: "urn:li:ugcPost:7300000000000000009",
      text: "Vídeo",
      posted_at: 1788930965,
      numLikes: "12",
      postType: "video",
    });
    expect(p).toMatchObject({
      id: "7300000000000000009",
      likes: 12,
      comments: null,
      shares: null,
      media_type: "video",
    });
    expect(p?.posted_at?.startsWith("2026-")).toBe(true);
  });

  it("carrossel em PDF conta como carrossel; repost puro fica de fora", () => {
    expect(
      parseLinkedinPost({ ...fetchin, carouselPdfUrl: "https://media.licdn.com/doc.pdf" })
        ?.media_type,
    ).toBe("carousel");
    expect(parseLinkedinPost({ ...fetchin, postType: "repost" })).toBeNull();
  });

  it("página roteada: posts, cursor e has_more de output", () => {
    const page = parseLinkedinPage({
      output: { posts: [fetchin, harvest], next_cursor: "c2", has_more: true },
      raw: {},
    });
    expect(page.posts).toHaveLength(2);
    expect(page.next_cursor).toBe("c2");
    expect(
      parseLinkedinPage({ output: { posts: [fetchin], has_more: false, next_cursor: "x" } }),
    ).toMatchObject({
      has_more: false,
      next_cursor: null,
    });
    // resposta crua do provedor também serve
    expect(
      parseLinkedinPage({ posts: [fetchin], paginationToken: "t", hasMore: true }).next_cursor,
    ).toBe("t");
    expect(parseLinkedinPage(null).posts).toEqual([]);
  });

  it("endereço do perfil: só perfil pessoal do linkedin.com", () => {
    expect(linkedinSlug("https://www.linkedin.com/in/maria-s/?utm=1")).toBe("maria-s");
    expect(linkedinSlug("linkedin.com/in/maria-s")).toBe("maria-s");
    expect(linkedinSlug("br.linkedin.com/in/jo%C3%A3o-p")).toBe("joão-p");
    expect(linkedinSlug("maria-s")).toBe("maria-s");
    expect(linkedinSlug("https://www.linkedin.com/company/acme")).toBeNull();
    expect(linkedinSlug("https://linkedin.com.evil.com/in/maria")).toBeNull();
    expect(linkedinSlug("Maria Silva")).toBeNull();
  });

  it("ids: atividade, share e ugcPost do texto ou do endereço", () => {
    expect(
      linkedinIds("https://www.linkedin.com/feed/update/urn:li:share:7508596154448900096/"),
    ).toEqual(["7508596154448900096"]);
    expect(linkedinIds(null, undefined, "")).toEqual([]);
  });
});

describe("leitura paginada", () => {
  const pagina = (posts: unknown[], cursor: string | null, custo = 0.0015) => ({
    body: { output: { posts, next_cursor: cursor, has_more: Boolean(cursor) } },
    cost_usd: custo,
    call_id: null,
  });
  const now = new Date("2026-11-30T12:00:00Z");
  const post = (n: number, date: string) => ({
    ...fetchin,
    id: `urn:li:activity:75000000000000000${n}`,
    date,
  });

  it("segue o cursor, soma o custo e não repete post entre páginas", async () => {
    const corpos: Record<string, unknown>[] = [];
    const respostas = [
      pagina([post(10, "2026-11-20T00:00:00Z"), post(11, "2026-11-10T00:00:00Z")], "c2"),
      pagina([post(11, "2026-11-10T00:00:00Z"), post(12, "2026-10-01T00:00:00Z")], null, 0.0015),
    ];
    const r = await readLinkedinPostsByTreg("t", "maria-s", {
      now,
      call: (body) => {
        corpos.push(body);
        return Promise.resolve(respostas.shift()!);
      },
    });
    expect(corpos[0]).toEqual({ linkedin_handle: "maria-s", limit: 50 });
    expect(corpos[1]).toMatchObject({ cursor: "c2" });
    expect(r.posts.map((p) => p.id)).toEqual([
      "7500000000000000010",
      "7500000000000000011",
      "7500000000000000012",
    ]);
    expect(r).toMatchObject({ paginas: 2, incompleta: false, custo_usd: 0.003 });
  });

  it("para ao passar de um ano e no limite de páginas", async () => {
    let chamadas = 0;
    const r = await readLinkedinPostsByTreg("t", "m", {
      now,
      call: () => {
        chamadas++;
        return Promise.resolve(pagina([post(20, "2025-10-01T00:00:00Z")], "mais"));
      },
    });
    expect(chamadas).toBe(1);
    expect(r.posts).toHaveLength(0);
    chamadas = 0;
    await readLinkedinPostsByTreg("t", "m", {
      now,
      call: () => {
        chamadas++;
        return Promise.resolve(
          pagina([post(30 + chamadas, "2026-11-01T00:00:00Z")], `c${chamadas}`),
        );
      },
    });
    expect(chamadas).toBe(LINKEDIN_MAX_PAGES);
  });

  it("a 1ª página falhando, o erro sobe; uma depois dela, fica o que veio", async () => {
    await expect(
      readLinkedinPostsByTreg("t", "m", {
        now,
        call: () => Promise.reject(new TregError(402, "no_balance")),
      }),
    ).rejects.toBeInstanceOf(TregError);
    let n = 0;
    const r = await readLinkedinPostsByTreg("t", "m", {
      now,
      call: () =>
        n++ === 0
          ? Promise.resolve(pagina([post(40, "2026-11-01T00:00:00Z")], "c"))
          : Promise.reject(new TregError(502, "upstream")),
    });
    expect(r).toMatchObject({ paginas: 1, incompleta: true });
    expect(r.posts).toHaveLength(1);
  });
});

describe("o que fica guardado", () => {
  it("guarda e lê de volta; linha estranha vira null", () => {
    const p = parseLinkedinPost(fetchin)!;
    const g = paraGuardar(
      "maria-s",
      {
        posts: [{ ...p, text: "x".repeat(5000) }],
        paginas: 1,
        incompleta: false,
        custo_usd: 0.0015,
      },
      new Date("2026-11-30T12:00:00Z"),
    );
    expect(g.posts[0].text).toHaveLength(1000);
    const lido = lerPostsGuardados(JSON.parse(JSON.stringify(g)));
    expect(lido).toMatchObject({
      perfil: "maria-s",
      lido_em: "2026-11-30T12:00:00.000Z",
      paginas: 1,
    });
    expect(lido?.posts[0]).toMatchObject({ id: p.id, likes: 603 });
    expect(lerPostsGuardados(null)).toBeNull();
    expect(lerPostsGuardados({ perfil: "x" })).toBeNull();
  });
});
