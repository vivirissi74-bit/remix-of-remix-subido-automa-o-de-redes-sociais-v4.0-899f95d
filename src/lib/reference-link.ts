// Link de referência no campo do Criar: acha o endereço que a pessoa colou no
// meio do texto e diz o que dá para fazer com ele. Puro (testado em
// reference-link.test.ts); a leitura de verdade é da edge `reference-model`.

import { formatCusto } from "@/lib/custo-em-real";
import { classifyLink, type ClassifiedLink } from "../../supabase/functions/_shared/link-rules";
import {
  estimateRead,
  type ReadEstimate,
  formatUsd,
} from "../../supabase/functions/_shared/reference-costs";

export interface ReferenceLink extends ClassifiedLink {
  /** o trecho exato que está no campo */
  raw: string;
  /** dá para virar modelo por aqui (as outras redes pedem os prints) */
  supported: boolean;
  /** null = leitura sem custo */
  estimate: ReadEstimate | null;
}

const PLATFORM_LABEL: Record<ClassifiedLink["platform"], string> = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
  x: "X",
  youtube: "YouTube",
  tiktok: "TikTok",
  site: "Site",
};

export const referencePlatformLabel = (platform: ClassifiedLink["platform"]) =>
  PLATFORM_LABEL[platform];

/**
 * O primeiro endereço do texto. Só conta o que tem cara de link: começa com
 * http(s):// ou www., ou é um post do Instagram ou do LinkedIn digitado sem o
 * começo ("instagram.com/p/…"). "3.5" e "etc." no meio de uma frase não são
 * endereço.
 */
const LINK_START = /^(https?:\/\/|www\.)\S+\.\S+/i;
const BARE_POST = /^([a-z]{2,3}\.)?(instagram\.com|linkedin\.com)\/\S+/i;

export function findReferenceLink(text: string): ReferenceLink | null {
  for (const token of text.split(/\s+/)) {
    const raw = token.replace(/^[("'“]+|[)"'”,.;!?]+$/g, "");
    if (!LINK_START.test(raw) && !BARE_POST.test(raw)) continue;
    const link = classifyLink(raw);
    if (!link) continue;
    const supported =
      link.platform === "instagram" || link.platform === "linkedin" || link.platform === "site";
    return { ...link, raw, supported, estimate: estimateRead(link.platform) };
  }
  return null;
}

/** O que a faixa mostra sobre o custo da leitura, antes de gastar. */
export function readCostLine(link: ReferenceLink): string {
  if (!link.estimate) return "direto do site, sem Treg";
  return `Treg · sua conta · cerca de ${formatCusto(link.estimate.usd, undefined, formatUsd)} por leitura (${link.estimate.provider})`;
}
