// ---------------------------------------------------------------------------
// Produção no Início (19/11/2026, pedido do Samuel): quanto saiu hoje, quanto
// saiu no mês e o custo de cada peça ou vídeo. Lê o que o app já grava:
//   - peça: os tokens que a saga grava em cada etapa de generation_jobs.timings
//     (classificar, escrever, revisar), com o provedor e o modelo que
//     responderam, pelo preço de _shared/precos-ia.ts; IA inclusa = créditos;
//   - vídeo: director_jobs.costs (replicate_usd_est, heygen_usd_est; créditos
//     do Higgsfield à parte, que não viram dinheiro);
//   - edições do vídeo pelo Claude do servidor: video_edits.cost_usd.
// Valores em dólar; a tela converte (lib/custo-em-real). IA inclusa fica fora
// da soma e aparece como "créditos de IA do Lovable", nunca como R$ 0.
// Puro (testado em custos-da-producao.test.ts).
// ---------------------------------------------------------------------------

import { custoDosTokens } from "../../supabase/functions/_shared/precos-ia";

/** Uma etapa da saga como fica em timings (só as que chamam a IA de texto gravam tokens). */
export interface EtapaDeCusto {
  provider?: string | null;
  model?: string | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
}

export interface PecaDeCusto {
  id: string;
  prompt: string;
  status: string;
  created_at: string;
  etapas: Record<string, EtapaDeCusto | null | undefined>;
  /** amostra do teste de tom (brand-autopilot): gasta, mas não é conteúdo */
  amostra?: boolean;
}

export interface VideoDeCusto {
  id: string;
  status: string;
  created_at: string;
  titulo: string;
  costs: {
    replicate_usd_est?: number | null;
    heygen_usd_est?: number | null;
    hf_credits_spent?: number | null;
  } | null;
}

export interface EdicaoDeCusto {
  created_at: string;
  cost_usd: number | string | null;
}

export type CustoDoItem =
  /** valor em dólar (a tela converte); `parcial` = parte sem preço conferido ficou de fora */
  | { tipo: "valor"; usd: number; parcial: boolean }
  /** só IA inclusa */
  | { tipo: "creditos" }
  /** créditos do Higgsfield (não viram dinheiro), com ou sem valor em dólar junto */
  | { tipo: "higgsfield"; creditos: number; usd: number }
  /** pela chave sem preço conferido */
  | { tipo: "sem_estimativa" }
  /** ainda não gastou nada registrado */
  | { tipo: "nada" };

export interface ItemDeCusto {
  id: string;
  tipo: "peca" | "video";
  titulo: string;
  created_at: string;
  andando: boolean;
  custo: CustoDoItem;
}

/** O que houve num período, para o total dizer o que é fato (nunca "nenhum gasto" com gasto fora da soma). */
export interface Periodo {
  usd: number;
  conteudos: number;
  /** algum conteúdo usou a IA inclusa */
  incluso: boolean;
  /** algum conteúdo pela chave ficou sem preço conferido */
  semEstimativa: boolean;
  /** créditos do Higgsfield gastos (não viram dinheiro) */
  creditosHiggsfield: number;
  /** soma só dos conteúdos com valor e quantos são (a média não mistura edições nem IA inclusa) */
  usdConteudos: number;
  conteudosComValor: number;
}

export interface CustosDaProducao {
  hoje: Periodo;
  mes: Periodo;
  /** algum item do mês tem parte paga sem preço conferido: o total fica abaixo do real */
  parcial: boolean;
  /** algum item do mês usou a IA inclusa (fora da soma) */
  incluso: boolean;
  itens: ItemDeCusto[];
}

// "em andamento" = a máquina está trabalhando; esperar a pessoa (ângulo,
// revisão, aprovar quadro/voz/plano) não é andamento (a tela não relê à toa)
const PARADA_DA_PECA = new Set([
  "done",
  "failed",
  "cancelled",
  "awaiting_review",
  "awaiting_angle",
]);
const PARADA_DO_VIDEO = new Set(["done", "failed", "canceled", "cancelled", "plan_ready"]);
const videoParado = (status: string) =>
  PARADA_DO_VIDEO.has(status) || status.startsWith("awaiting");
/** Peça que não chegou a sair (falhou ou cancelada) só conta se gastou algo. */
const SEM_SAIDA = new Set(["failed", "cancelled"]);

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** O que a peça custou: soma das etapas pela chave; inclusa vira créditos; sem preço, avisa. */
export function custoDaPeca(p: PecaDeCusto): CustoDoItem & { incluso: boolean } {
  let usd = 0;
  let incluso = false;
  let semPreco = false;
  for (const e of Object.values(p.etapas ?? {})) {
    if (!e?.provider || e.input_tokens == null) continue;
    if (e.provider === "lovable-gateway") {
      incluso = true;
      continue;
    }
    const v = custoDosTokens(
      { driver: e.provider, model: e.model ?? "" },
      num(e.input_tokens),
      num(e.output_tokens),
    );
    if (v === null) semPreco = true;
    else usd += v;
  }
  if (usd > 0) return { tipo: "valor", usd, parcial: semPreco, incluso };
  if (semPreco) return { tipo: "sem_estimativa", incluso };
  if (incluso) return { tipo: "creditos", incluso };
  return { tipo: "nada", incluso };
}

export function custoDoVideo(v: VideoDeCusto): CustoDoItem {
  const c = v.costs ?? {};
  const usd = num(c.replicate_usd_est) + num(c.heygen_usd_est);
  const creditos = num(c.hf_credits_spent);
  if (creditos > 0) return { tipo: "higgsfield", creditos: Math.round(creditos), usd };
  if (usd > 0) return { tipo: "valor", usd, parcial: false };
  return { tipo: "nada" };
}

/** Primeiro dia do mês e início de hoje, no fuso de quem olha. */
export function inicioDoMes(agora: Date = new Date()): Date {
  return new Date(agora.getFullYear(), agora.getMonth(), 1);
}

function inicioDeHoje(agora: Date): Date {
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
}

export function custosDaProducao({
  pecas,
  videos,
  edicoes,
  agora = new Date(),
}: {
  pecas: readonly PecaDeCusto[];
  videos: readonly VideoDeCusto[];
  edicoes: readonly EdicaoDeCusto[];
  agora?: Date;
}): CustosDaProducao {
  const mes = inicioDoMes(agora).getTime();
  const hoje = inicioDeHoje(agora).getTime();
  const vazio = (): Periodo => ({
    usd: 0,
    conteudos: 0,
    incluso: false,
    semEstimativa: false,
    creditosHiggsfield: 0,
    usdConteudos: 0,
    conteudosComValor: 0,
  });
  const out: CustosDaProducao = {
    hoje: vazio(),
    mes: vazio(),
    parcial: false,
    incluso: false,
    itens: [],
  };
  const somar = (
    at: string,
    usd: number,
    conta: boolean,
    custo?: CustoDoItem & { incluso?: boolean },
  ) => {
    const t = Date.parse(at);
    if (!Number.isFinite(t) || t < mes) return false;
    const periodos = t >= hoje ? [out.mes, out.hoje] : [out.mes];
    for (const p of periodos) {
      p.usd += usd;
      if (conta) p.conteudos += 1;
      if (conta && usd > 0) {
        p.usdConteudos += usd;
        p.conteudosComValor += 1;
      }
      if (custo?.incluso) p.incluso = true;
      if (custo?.tipo === "sem_estimativa" || (custo?.tipo === "valor" && custo.parcial))
        p.semEstimativa = true;
      if (custo?.tipo === "higgsfield") p.creditosHiggsfield += custo.creditos;
    }
    return true;
  };
  for (const p of pecas) {
    const custo = custoDaPeca(p);
    const usd = custo.tipo === "valor" ? custo.usd : 0;
    const semSaida = SEM_SAIDA.has(p.status) && custo.tipo === "nada";
    if (semSaida) continue;
    if (!somar(p.created_at, usd, !p.amostra, custo)) continue;
    if (p.amostra) continue;
    if (custo.incluso) out.incluso = true;
    if (custo.tipo === "sem_estimativa" || (custo.tipo === "valor" && custo.parcial))
      out.parcial = true;
    out.itens.push({
      id: p.id,
      tipo: "peca",
      titulo: p.prompt.split("\n")[0].trim() || "Peça sem tema",
      created_at: p.created_at,
      andando: !PARADA_DA_PECA.has(p.status),
      custo,
    });
  }
  for (const v of videos) {
    const custo = custoDoVideo(v);
    const usd = custo.tipo === "valor" || custo.tipo === "higgsfield" ? custo.usd : 0;
    if (!somar(v.created_at, usd, true, custo)) continue;
    out.itens.push({
      id: v.id,
      tipo: "video",
      titulo: v.titulo || "Vídeo sem título",
      created_at: v.created_at,
      andando: !videoParado(v.status),
      custo,
    });
  }
  for (const e of edicoes) somar(e.created_at, num(e.cost_usd), false);
  out.itens.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return out;
}
