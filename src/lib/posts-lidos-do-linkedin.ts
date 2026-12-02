// Todos os posts do perfil pessoal do LinkedIn no Desempenho (decisão do Samuel,
// 30/11/2026). O LinkedIn só informa ao Zernio os posts de perfil pessoal feitos por
// aqui; os outros são lidos pelo Treg (competitor-sync, action 'linkedin-posts') e
// guardados em app_settings. Aqui, puro: o que foi lido vira publicação da tela, junta
// com as do Zernio sem repetir e, nos cards por publicação, a medida passa a ser as
// interações (o LinkedIn não dá alcance de post de outra pessoa).

import {
  linkedinIds,
  type LinkedinPost,
  type PostsDoLinkedinGuardados,
} from "../../supabase/functions/_shared/treg-linkedin";
import type { AccountRef, MediaType, ZernioPost } from "@/lib/zernio-analytics";

const TIPO: Record<LinkedinPost["media_type"], MediaType> = {
  image: "image",
  video: "video",
  carousel: "carousel",
  document: "document",
  text: "text",
};

/** Um post lido pelo Treg, como publicação da tela: sem alcance nem impressões (não há). */
export function publicacaoDoTreg(
  post: LinkedinPost,
  conta: AccountRef,
  lidoEm: string,
): ZernioPost {
  return {
    id: `treg:${post.id}`,
    latePostId: null,
    content: post.text ?? "",
    scheduledFor: null,
    publishedAt: post.posted_at,
    date: post.posted_at,
    status: "published",
    analytics: {
      reach: null,
      impressions: null,
      views: null,
      likes: post.likes,
      comments: post.comments,
      saves: null,
      shares: post.shares,
      clicks: null,
      engagementRate: null,
      lastUpdated: lidoEm,
    },
    platforms: [],
    platform: "linkedin",
    url: post.url,
    isExternal: true,
    thumbnailUrl: post.thumbnail_url,
    mediaType: TIPO[post.media_type] ?? "text",
    syncStatus: null,
    accountUsername: conta.username,
    accountId: conta.accountId,
  };
}

/** Os números de id de uma publicação do Zernio (endereço e id da rede). */
function idsDoZernio(p: ZernioPost): string[] {
  return linkedinIds(p.url, ...p.platforms.flatMap((pl) => [pl.platformPostId, pl.url]));
}

/**
 * As publicações da conta no período: as do Zernio (com impressões, ficam) e as lidas
 * pelo Treg que o Zernio não tem (mesmo post = um número de id em comum, ou o mesmo
 * endereço). Só os posts lidos com data dentro dos últimos `days` dias.
 */
export function juntarPublicacoes(
  zernio: ZernioPost[],
  guardado: PostsDoLinkedinGuardados | null,
  conta: AccountRef | null,
  days: number,
  now = new Date(),
): ZernioPost[] {
  if (!guardado || !conta) return zernio;
  const desde = now.getTime() - days * 86_400_000;
  const conhecidos = new Set(zernio.flatMap(idsDoZernio));
  const urls = new Set(zernio.map((p) => p.url).filter((u): u is string => Boolean(u)));
  const lidos = guardado.posts
    .filter((p) => {
      if (!p.posted_at) return false;
      const t = new Date(p.posted_at).getTime();
      if (!Number.isFinite(t) || t < desde || t > now.getTime() + 86_400_000) return false;
      if (p.url && urls.has(p.url)) return false;
      return !p.ids.some((id) => conhecidos.has(id));
    })
    .map((p) => publicacaoDoTreg(p, conta, guardado.lido_em));
  if (!lidos.length) return zernio;
  return [...zernio, ...lidos].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** As publicações lidas pelo Treg entraram na lista? (os cards passam a medir por interações) */
export const temPublicacaoDoTreg = (posts: ZernioPost[]) =>
  posts.some((p) => p.id.startsWith("treg:"));

/** Curtidas + comentários + compartilhamentos; null quando a rede não informou nenhum. */
export function interacoesDaPublicacao(p: ZernioPost): number | null {
  const partes = [p.analytics.likes, p.analytics.comments, p.analytics.shares];
  if (partes.every((v) => v === null)) return null;
  return partes.reduce<number>((a, v) => a + (v ?? 0), 0);
}

/**
 * Para os cards por publicação (melhor post, formato, horário): a medida de todas as
 * publicações passa a ser as interações, uma régua só para as do Zernio e as lidas
 * (estas não têm alcance). Salvamentos saem: as lidas não têm.
 */
export function publicacoesPorInteracoes(posts: ZernioPost[]): ZernioPost[] {
  return posts.map((p) => ({
    ...p,
    analytics: { ...p.analytics, reach: interacoesDaPublicacao(p), saves: null },
  }));
}

/** "Lido em 30/11 às 15:04" (hora local). */
export function lidoEm(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `Lido em ${dd}/${mm} às ${hh}:${mi}`;
}

/**
 * O perfil que a leitura usa sem perguntar (relato do Samuel, 30/11/2026: "você já sabe
 * o perfil, ele está selecionado"): o da leitura anterior; senão o da conta no Zernio
 * (`perfil` da lista de contas). null quando nenhum dos dois diz.
 */
export function perfilConhecido(
  guardado: PostsDoLinkedinGuardados | null,
  perfilDaConta: string | null | undefined,
): string | null {
  return guardado?.perfil ?? perfilDaConta ?? null;
}

/** "linkedin.com/in/maria-s", como a confirmação mostra o perfil que vai ser lido. */
export const enderecoCurto = (perfil: string) => `linkedin.com/in/${perfil}`;

/** Código da recusa da leitura (competitor-sync, action 'linkedin-posts'). */
export class ErroDaLeituraDoLinkedin extends Error {
  readonly code: string | null;

  constructor(mensagem: string, code: string | null) {
    super(mensagem);
    this.name = "ErroDaLeituraDoLinkedin";
    this.code = code;
  }
}

/** Recusas que a pessoa resolve corrigindo o endereço do perfil, ali na confirmação. */
const PEDEM_O_ENDERECO = new Set(["perfil_necessario", "perfil_invalido", "sem_posts"]);

/**
 * A confirmação mostra o campo do endereço? Só quando não dá para saber o perfil:
 * - sem leitura anterior e a conta do Zernio sem o perfil (`perfilDaConta === null`);
 *   ausente (`undefined`: lista de contas de antes desta versão), o servidor tenta;
 * - ou a última tentativa voltou pedindo o endereço (não achou, endereço inválido ou
 *   perfil sem posts: o endereço pode estar errado).
 */
export function pedeOEndereco(
  guardado: PostsDoLinkedinGuardados | null,
  perfilDaConta: string | null | undefined,
  ultimaRecusa: string | null,
): boolean {
  if (ultimaRecusa && PEDEM_O_ENDERECO.has(ultimaRecusa)) return true;
  return !guardado && perfilDaConta === null;
}

/**
 * O endereço que o campo traz pronto: o perfil conhecido, ou o do @ da conta quando ele
 * parece um nome de perfil (o Zernio pode trazer o nome de exibição, com espaço).
 */
export function perfilSugerido(
  guardado: PostsDoLinkedinGuardados | null,
  username: string | null,
  perfilDaConta?: string | null,
): string {
  const conhecido = perfilConhecido(guardado, perfilDaConta);
  if (conhecido) return `https://www.linkedin.com/in/${conhecido}/`;
  const u = (username ?? "").replace(/^@/, "").trim();
  return /^[\p{L}\p{N}][\p{L}\p{N}._-]{1,99}$/u.test(u) ? `https://www.linkedin.com/in/${u}/` : "";
}
