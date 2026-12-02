import { describe, expect, it } from "vitest";

import { bestPostInsight, formats, hasReach } from "@/lib/desempenho-insights";
import {
  interacoesDaPublicacao,
  juntarPublicacoes,
  lidoEm,
  enderecoCurto,
  pedeOEndereco,
  perfilConhecido,
  perfilSugerido,
  publicacoesPorInteracoes,
  temPublicacaoDoTreg,
} from "@/lib/posts-lidos-do-linkedin";
import type { ZernioPost } from "@/lib/zernio-analytics";
import type {
  LinkedinPost,
  PostsDoLinkedinGuardados,
} from "../../supabase/functions/_shared/treg-linkedin";

const now = new Date("2026-11-30T12:00:00Z");
const conta = { accountId: "acc_linkedin", platform: "linkedin", username: "maria-s" };

function zernio(over: Partial<ZernioPost> = {}): ZernioPost {
  return {
    id: "z1",
    latePostId: "z1",
    content: "Feito por aqui",
    scheduledFor: null,
    publishedAt: "2026-11-25T10:00:00Z",
    date: "2026-11-25T10:00:00Z",
    status: "published",
    analytics: {
      reach: 900,
      impressions: 1500,
      views: null,
      likes: 30,
      comments: 5,
      saves: null,
      shares: 2,
      clicks: 4,
      engagementRate: null,
      lastUpdated: null,
    },
    platforms: [
      {
        platform: "linkedin",
        status: "published",
        platformPostId: "urn:li:share:7500000000000000001",
        accountId: "acc_linkedin",
        accountUsername: "maria-s",
        analytics: {} as ZernioPost["analytics"],
        syncStatus: "synced",
        url: null,
        errorMessage: null,
      },
    ],
    platform: "linkedin",
    url: null,
    isExternal: false,
    thumbnailUrl: null,
    mediaType: "text",
    syncStatus: "synced",
    accountUsername: "maria-s",
    accountId: "acc_linkedin",
    ...over,
  };
}

const lido = (id: string, over: Partial<LinkedinPost> = {}): LinkedinPost => ({
  id,
  ids: [id],
  url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
  text: "Lido pelo Treg",
  posted_at: "2026-11-20T09:00:00Z",
  likes: 40,
  comments: 10,
  shares: 3,
  media_type: "image",
  thumbnail_url: null,
  ...over,
});

const guardado = (posts: LinkedinPost[]): PostsDoLinkedinGuardados => ({
  perfil: "maria-s",
  lido_em: "2026-11-30T11:00:00Z",
  posts,
  paginas: 1,
  incompleta: false,
  custo_usd: 0.0015,
});

describe("posts do LinkedIn lidos pelo Treg no Desempenho", () => {
  it("junta sem repetir: o post do Zernio (com impressões) fica, o mesmo lido sai", () => {
    const g = guardado([
      // o mesmo post do Zernio: o share está entre os ids
      lido("7500000000000000002", { ids: ["7500000000000000002", "7500000000000000001"] }),
      lido("7500000000000000003"),
    ]);
    const posts = juntarPublicacoes([zernio()], g, conta, 30, now);
    expect(posts.map((p) => p.id)).toEqual(["z1", "treg:7500000000000000003"]);
    expect(posts[0].analytics.impressions).toBe(1500);
    expect(posts[1]).toMatchObject({
      platform: "linkedin",
      accountId: "acc_linkedin",
      isExternal: true,
      mediaType: "image",
      analytics: expect.objectContaining({ reach: null, impressions: null, likes: 40 }),
    });
    expect(temPublicacaoDoTreg(posts)).toBe(true);
  });

  it("o mesmo endereço também é o mesmo post", () => {
    const url = "https://www.linkedin.com/posts/maria_x";
    const g = guardado([lido("7500000000000000009", { ids: [], url })]);
    expect(juntarPublicacoes([zernio({ url })], g, conta, 30, now)).toHaveLength(1);
  });

  it("só os lidos dentro do período, e nada sem leitura ou sem conta", () => {
    const g = guardado([lido("7500000000000000004", { posted_at: "2026-09-01T00:00:00Z" })]);
    expect(juntarPublicacoes([zernio()], g, conta, 30, now)).toHaveLength(1);
    expect(juntarPublicacoes([zernio()], g, conta, 365, now)).toHaveLength(2);
    expect(juntarPublicacoes([zernio()], null, conta, 30, now)).toHaveLength(1);
    expect(juntarPublicacoes([zernio()], g, null, 365, now)).toHaveLength(1);
  });

  it("interações: soma o que a rede informou; nada informado vira null", () => {
    expect(interacoesDaPublicacao(zernio())).toBe(37);
    const vazio = zernio({
      analytics: { ...zernio().analytics, likes: null, comments: null, shares: null },
    });
    expect(interacoesDaPublicacao(vazio)).toBeNull();
  });

  it("melhor post e formato medem por interações, sem alcance inventado", () => {
    const g = guardado([
      lido("7500000000000000005", { likes: 200, comments: 40, shares: 10, media_type: "video" }),
      lido("7500000000000000006", { likes: 10, comments: 0, shares: 0, media_type: "image" }),
    ]);
    const posts = juntarPublicacoes([zernio()], g, conta, 30, now);
    // sem a régua de interações, os lidos não têm alcance: o BI só via o do Zernio
    expect(posts.filter(hasReach)).toHaveLength(1);
    const bi = publicacoesPorInteracoes(posts);
    expect(bi.filter(hasReach)).toHaveLength(3);
    // o do Zernio também passa a ser medido por interações (37), não pelo alcance (900)
    expect(bi.find((p) => p.id === "z1")?.analytics.reach).toBe(37);
    const bp = bestPostInsight(bi, [], now);
    expect(bp?.post.id).toBe("treg:7500000000000000005");
    expect(bp?.reach).toBe(250);
    const fm = formats(bi);
    expect(fm?.rows[0]).toMatchObject({ type: "video", avgReach: 250 });
    expect(fm?.mostSaved).toBeNull();
  });

  it("textos de apoio: lido em e o endereço sugerido", () => {
    expect(lidoEm("2026-11-30T11:05:00")).toBe("Lido em 30/11 às 11:05");
    expect(perfilSugerido(null, "maria-s")).toBe("https://www.linkedin.com/in/maria-s/");
    expect(perfilSugerido(null, "Maria Silva")).toBe("");
    expect(perfilSugerido(guardado([]), "outra")).toBe("https://www.linkedin.com/in/maria-s/");
    // o perfil da conta no Zernio vem antes do @
    expect(perfilSugerido(null, "outra", "samuel-f")).toBe("https://www.linkedin.com/in/samuel-f/");
  });

  it("o perfil já sabido não é perguntado (leitura anterior, depois a conta no Zernio)", () => {
    expect(perfilConhecido(guardado([]), "outro")).toBe("maria-s");
    expect(perfilConhecido(null, "samuel-f")).toBe("samuel-f");
    expect(perfilConhecido(null, null)).toBeNull();
    expect(enderecoCurto("samuel-f")).toBe("linkedin.com/in/samuel-f");
    // sabido: sem campo
    expect(pedeOEndereco(guardado([]), null, null)).toBe(false);
    expect(pedeOEndereco(null, "samuel-f", null)).toBe(false);
    // a lista de contas não informou (proxy de antes): o servidor tenta, sem campo
    expect(pedeOEndereco(null, undefined, null)).toBe(false);
    // o Zernio não tem e não houve leitura: o campo, uma vez
    expect(pedeOEndereco(null, null, null)).toBe(true);
    // o servidor não achou, o endereço não serve ou o perfil veio sem posts: o campo
    for (const code of ["perfil_necessario", "perfil_invalido", "sem_posts"]) {
      expect(pedeOEndereco(guardado([]), "samuel-f", code)).toBe(true);
    }
    // outra recusa (saldo, Treg fora) não é do endereço
    expect(pedeOEndereco(null, "samuel-f", "treg_no_balance")).toBe(false);
  });
});
