import { describe, expect, it } from "vitest";

import {
  PostNotReadError,
  parsePost,
  readPost,
  type CallRoute,
} from "../../supabase/functions/_shared/post-reader";
import {
  READ_ROUTES,
  estimateRead,
  formatUsd,
  routeCeiling,
} from "../../supabase/functions/_shared/reference-costs";

// Formato real das respostas (carrossel @nasa Dfdiuv0lI2K e documento da
// HubSpot, lidos pelo Treg em 10/11/2026), encurtado para três slides e com os
// endereços das imagens reduzidos.
const IG_URL = "https://www.instagram.com/p/Dfdiuv0lI2K/";

const scrapecreatorsInstagram = {
  success: true,
  credits_charged: 1,
  xdt_shortcode_media: {
    id: "4025526387964415370",
    shortcode: "Dfdiuv0lI2K",
    __typename: "XDTGraphSidecar",
    display_url: "https://scontent.cdninstagram.com/v/capa.jpg?stp=dst-jpg_e35_tt6",
    is_video: false,
    owner: { id: "528817151", username: "NASA", full_name: "NASA" },
    edge_media_to_caption: {
      edges: [
        { node: { text: "Rovers, landers, aircraft, and astronauts", created_at: "1794100162" } },
      ],
    },
    edge_media_to_parent_comment: { count: 268, edges: [] },
    edge_sidecar_to_children: {
      edges: [
        {
          node: {
            __typename: "XDTGraphImage",
            shortcode: "a",
            display_url: "https://scontent.cdninstagram.com/v/1.jpg?stp=dst-jpg_e35_tt6",
            is_video: false,
            video_url: null,
            dimensions: { height: 2731, width: 4096 },
          },
        },
        {
          node: {
            __typename: "XDTGraphImage",
            shortcode: "b",
            display_url: "https://scontent.cdninstagram.com/v/2.jpg?stp=dst-jpg_e35_tt6",
            is_video: false,
            video_url: null,
            dimensions: { height: 2731, width: 4096 },
          },
        },
        {
          node: {
            __typename: "XDTGraphVideo",
            shortcode: "c",
            display_url: "https://scontent.cdninstagram.com/v/3.jpg",
            is_video: true,
            video_url: "https://scontent.cdninstagram.com/v/3.mp4",
            dimensions: { height: 1350, width: 1080 },
          },
        },
      ],
    },
    taken_at_timestamp: 1794100162,
    edge_media_preview_like: { count: 69971, edges: [] },
  },
};

const cropped =
  "https://scontent.cdninstagram.com/v/1.jpg?stp=c682.0.2731.2731a_dst-jpg_e35_s1080x1080&x=1";
const tikhubInstagram = {
  code: 200,
  data: {
    status: true,
    __typename: "GraphSidecar",
    id: "4025526387964415370",
    shortcode: "Dfdiuv0lI2K",
    dimensions: { height: 1080, width: 1080 },
    display_url: cropped,
    owner: { id: "528817151", username: "nasa" },
    edge_sidecar_to_children: {
      edges: [
        {
          node: {
            __typename: "XDTGraphImage",
            dimensions: { height: 1080, width: 1080 },
            display_url: cropped,
            display_resources: [
              {
                src: "https://scontent.cdninstagram.com/v/1.jpg?stp=dst-jpg_e35_s480x480",
                config_width: 480,
                config_height: 320,
              },
              {
                src: "https://scontent.cdninstagram.com/v/1.jpg?stp=dst-jpg_e35_s1080x1080",
                config_width: 1080,
                config_height: 720,
              },
              { src: cropped, config_width: 1080, config_height: 1080 },
            ],
            is_video: false,
          },
        },
      ],
    },
    edge_media_to_caption: {
      edges: [{ node: { created_at: "1794100164", text: "Rovers, landers" } }],
    },
    edge_media_to_parent_comment: { count: 268 },
    taken_at_timestamp: 1794100162,
    edge_media_preview_like: { count: 69957, edges: [] },
  },
};

const LI_URL = "https://www.linkedin.com/posts/hubspot_hubspot-activity-7520919497038557184-v_9-";
const tikhubLinkedin = {
  code: 200,
  data: {
    url: LI_URL,
    id: "7520919497038557184",
    user_id: "hubspot",
    post_text: "Which of these is “frighteningly” on brand? 👻",
    date_posted: "2026-10-27T18:49:00.020Z",
    images: [
      "https://media.licdn.com/dms/image/v2/doc/ads-document-images_1920/1/x?e=1&t=a",
      "https://media.licdn.com/dms/image/v2/doc/ads-document-images_1920/2/x?e=1&t=b",
      "http://inseguro.exemplo.com/3.jpg",
    ],
    videos: null,
    num_likes: 163,
    num_comments: 12,
    document_page_count: 6,
    post_type: "post",
  },
};

describe("parsePost", () => {
  it("Instagram pelo ScrapeCreators: todos os slides, na ordem, com vídeo marcado", () => {
    const post = parsePost("scrapecreators_instagram", scrapecreatorsInstagram, IG_URL);
    expect(post?.slides.map((s) => [s.kind, s.width])).toEqual([
      ["image", 4096],
      ["image", 4096],
      ["video", null],
    ]);
    expect(post?.slides[2].url).toMatch(/3\.mp4$/);
    expect(post).toMatchObject({
      platform: "instagram",
      owner: "nasa",
      caption: "Rovers, landers, aircraft, and astronauts",
      posted_at: "2026-11-08T01:09:22.000Z",
      stats: { likes: 69971, comments: 268, reposts: null, views: null },
    });
  });

  it("Instagram pelo TikHub: pega a imagem inteira, não a cortada em quadrado", () => {
    const post = parsePost("tikhub_instagram", tikhubInstagram, IG_URL);
    expect(post?.slides).toEqual([
      {
        url: "https://scontent.cdninstagram.com/v/1.jpg?stp=dst-jpg_e35_s1080x1080",
        width: 1080,
        height: 720,
        kind: "image",
      },
    ]);
  });

  it("post de imagem única vira um slide só", () => {
    const { edge_sidecar_to_children: _sem, ...media } =
      scrapecreatorsInstagram.xdt_shortcode_media;
    const post = parsePost("scrapecreators_instagram", { xdt_shortcode_media: media }, IG_URL);
    expect(post?.slides).toHaveLength(1);
    expect(post?.slides[0].url).toContain("capa.jpg");
  });

  it("LinkedIn: páginas do documento na ordem, só endereço https", () => {
    const post = parsePost("tikhub_linkedin", tikhubLinkedin, LI_URL);
    expect(post?.slides.map((s) => s.url)).toEqual(tikhubLinkedin.data.images.slice(0, 2));
    expect(post).toMatchObject({
      platform: "linkedin",
      owner: "hubspot",
      posted_at: "2026-10-27T18:49:00.020Z",
      stats: { likes: 163, comments: 12 },
    });
  });

  it("resposta sem post ou sem imagem devolve null", () => {
    expect(parsePost("scrapecreators_instagram", { success: true }, IG_URL)).toBeNull();
    expect(parsePost("tikhub_instagram", "erro", IG_URL)).toBeNull();
    expect(
      parsePost("tikhub_linkedin", { data: { ...tikhubLinkedin.data, images: [] } }, LI_URL),
    ).toBeNull();
  });
});

describe("readPost", () => {
  it("responde na rota principal (TikHub, imagem em 1080 px) e soma o custo informado pelo Treg", async () => {
    const calls: string[] = [];
    const call: CallRoute = async (route, query, ceiling) => {
      calls.push(`${route.endpoint} ${JSON.stringify(query)} ${ceiling}`);
      return { body: tikhubInstagram, cost_usd: 0.001 };
    };
    const result = await readPost("instagram", IG_URL, call);
    expect(result).toMatchObject({ provider: "TikHub", cost_usd: 0.001 });
    expect(calls).toEqual([
      `tikhub.x.instagram-v1-fetch-post-by-url {"post_url":"${IG_URL}"} 0.005`,
    ]);
  });

  it("cai na reserva quando a principal não traz o post, e cobra as duas", async () => {
    const call: CallRoute = async (route) =>
      route.parser === "tikhub_instagram"
        ? { body: { code: 200, data: {} }, cost_usd: null }
        : { body: scrapecreatorsInstagram, cost_usd: 0.00188 };
    const result = await readPost("instagram", IG_URL, call);
    expect(result.provider).toBe("ScrapeCreators");
    expect(result.cost_usd).toBe(0.00288);
    expect(result.tried).toHaveLength(2);
  });

  it("erro fatal (sem saldo) sobe na hora, sem tentar a reserva", async () => {
    let tentativas = 0;
    const semSaldo = new Error("sem saldo");
    const call: CallRoute = async () => {
      tentativas += 1;
      throw semSaldo;
    };
    await expect(readPost("instagram", IG_URL, call, (e) => e === semSaldo)).rejects.toBe(semSaldo);
    expect(tentativas).toBe(1);
  });

  it("nenhuma rota respondeu: erro com o que foi tentado", async () => {
    const call: CallRoute = async () => {
      throw new Error("provedor fora");
    };
    const erro = await readPost("instagram", IG_URL, call).catch((e) => e);
    expect(erro).toBeInstanceOf(PostNotReadError);
    expect(erro.tried).toHaveLength(READ_ROUTES.instagram.length);
    expect(erro.cost_usd).toBe(0);
  });
});

describe("custo da leitura", () => {
  it("estima pela rota principal e dá o máximo com as reservas", () => {
    expect(estimateRead("instagram")).toEqual({
      usd: 0.001,
      max_usd: 0.00288,
      provider: "TikHub",
    });
    expect(estimateRead("linkedin")).toEqual({ usd: 0.001, max_usd: 0.001, provider: "TikHub" });
  });

  it("site e rede sem rota não têm custo de leitura", () => {
    expect(estimateRead("site")).toBeNull();
    expect(estimateRead("tiktok")).toBeNull();
  });

  it("o teto de cada chamada nunca é o padrão de US$ 1 do Treg", () => {
    for (const route of [...READ_ROUTES.instagram, ...READ_ROUTES.linkedin]) {
      expect(routeCeiling(route)).toBeGreaterThanOrEqual(route.usd);
      expect(routeCeiling(route)).toBeLessThanOrEqual(0.05);
    }
  });

  it("escreve o valor em dólar com vírgula", () => {
    expect(formatUsd(0.00188)).toBe("US$ 0,002");
    expect(formatUsd(0.0005)).toBe("US$ 0,0005");
    expect(formatUsd(0.05)).toBe("US$ 0,05");
  });
});
