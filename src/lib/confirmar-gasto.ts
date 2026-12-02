// Textos das confirmações antes de gastar (regra "Carregamento e confirmação"
// do AGENTS.md; decisão do Samuel de 20/11, docs/videos-primeiro-uso.md, L0):
// gerar uma cena no modelo de vídeo, ler a marca pelo Treg e ler concorrentes.
// Puro: a tela só monta o ConfirmDialog com o que sai daqui.

import { formatCusto } from "@/lib/custo-em-real";
import { TEMPO_TIPICO } from "@/lib/linha-da-tela";

/**
 * Perfil + uma página de posts pelo Treg. É o mesmo número de
 * `TREG_INSTAGRAM_ESTIMATE_USD` (`_shared/treg-instagram.ts`), que o front não
 * importa (o arquivo traz o cliente do Treg); o teste confere que os dois andam juntos.
 */
export const TREG_PERFIL_USD = 0.003;

export interface TextoDaConfirmacao {
  title: string;
  description: string;
  confirmLabel: string;
  busyLabel: string;
}

export type ModoDaCena = "nova" | "refazer" | "melhorar";

/** O rótulo do botão da cena, que é também o da confirmação. */
export function rotuloDoGerarCena(modo: ModoDaCena, numero: number): string {
  if (modo === "melhorar") return `Gerar a cena ${numero} de novo`;
  if (modo === "refazer") return `Refazer cena ${numero}`;
  return `Gerar cena ${numero}`;
}

/**
 * "Gerar a cena 1?" com o teto do catálogo e de que ele depende (modelo, duração,
 * resolução, quem cobra e a narração sem estimativa). Sem preço no catálogo:
 * "Sem estimativa", nunca a linha some.
 */
export function confirmacaoDaCena(p: {
  modo: ModoDaCena;
  numero: number;
  /** teto da cena em dólar; null = sem preço no catálogo */
  usd: number | null;
  /** `linhaDaEstimativa(...)`: "Kling 4.0 · 5 s · 720p · cobrado na sua conta do Replicate" */
  base: string;
}): TextoDaConfirmacao {
  const { modo, numero, usd, base } = p;
  const title =
    modo === "melhorar"
      ? `Gerar a cena ${numero} de novo?`
      : modo === "refazer"
        ? `Refazer a cena ${numero}?`
        : `Gerar a cena ${numero}?`;
  const valor = usd != null ? `Custa até ${formatCusto(usd)}` : "Sem estimativa de custo";
  const depois =
    modo === "melhorar" ? " A cena de agora fica até a nova chegar, e dá para voltar a ela." : "";
  return {
    title,
    description: `${valor}: ${base}. ${TEMPO_TIPICO}${depois}`,
    confirmLabel: rotuloDoGerarCena(modo, numero),
    busyLabel: "Enviando…",
  };
}

/** "@minhamarca" a partir de "minhamarca", "@minhamarca" ou do link do perfil. */
function arroba(instagram: string): string {
  const limpo = instagram
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@/, "");
  return limpo ? `@${limpo}` : "o perfil";
}

/**
 * Ler a marca gasta o Treg só quando há @ e o Treg está conectado (o servidor
 * tenta o Treg primeiro; sem ele, Zernio e legendas coladas não custam leitura).
 * null = nada a confirmar.
 */
export function confirmacaoDaMarca(p: {
  instagram: string;
  tregConectado: boolean;
  /** "Ler de novo" quando a pessoa está corrigindo a marca */
  denovo: boolean;
}): TextoDaConfirmacao | null {
  if (!p.tregConectado || !p.instagram.trim()) return null;
  const rotulo = p.denovo ? "Ler de novo" : "Ler minha marca";
  return {
    title: p.denovo ? "Ler a sua marca de novo?" : "Ler a sua marca?",
    description:
      `O Treg AI lê ${arroba(p.instagram)} e os posts recentes: cerca de ${formatCusto(TREG_PERFIL_USD)}, ` +
      // a etapa que monta o perfil usa a IA de texto de Ajustes (pode ser a inclusa, o GPT ou o Claude)
      "descontados do saldo da sua conta Treg. Depois, a IA de texto escolhida em Ajustes monta o perfil. " +
      "Leva de 1 a 3 minutos.",
    confirmLabel: rotulo,
    busyLabel: "Lendo…",
  };
}

export type LeitorDeConcorrentes = "treg" | "apify" | null;

/** De onde sai o dinheiro da leitura de um perfil, para a frase da confirmação. */
function custoPorPerfil(leitor: Exclude<LeitorDeConcorrentes, null>, perfis: number): string {
  if (leitor === "apify") return "O Apify lê, cobrado na sua conta do Apify (sem estimativa)";
  const um = formatCusto(TREG_PERFIL_USD);
  return perfis > 1
    ? `Cada perfil custa cerca de ${um} do saldo do seu Treg AI: até ${formatCusto(TREG_PERFIL_USD * perfis)} no total`
    : `Custa cerca de ${um} do saldo do seu Treg AI`;
}

/** "Adicionar" já lê o perfil. Sem leitor conectado não há gasto: null. */
export function confirmacaoDeAdicionarConcorrente(p: {
  perfil: string;
  leitor: LeitorDeConcorrentes;
}): TextoDaConfirmacao | null {
  if (!p.leitor) return null;
  return {
    title: `Adicionar ${arroba(p.perfil)} e ler os posts?`,
    description: `Adicionar já lê o perfil e os posts recentes. ${custoPorPerfil(p.leitor, 1)}.`,
    confirmLabel: "Adicionar e ler",
    busyLabel: "Adicionando…",
  };
}

/** "20/11, 14:30": a data de uma leitura, no fuso de quem vê. */
export function dataDaLeitura(iso: string, agora: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dois = (n: number) => String(n).padStart(2, "0");
  // de outro ano, o ano entra: "20/11/2025, 14:30"
  const ano = d.getFullYear() !== agora.getFullYear() ? `/${d.getFullYear()}` : "";
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}${ano}, ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/**
 * "Atualizar" lê de novo todos os perfis ligados (decisão do Samuel, 20/11: um
 * botão pequeno, a confirmação com quantos perfis, o custo e a última leitura).
 */
export function confirmacaoDeAtualizarConcorrentes(p: {
  perfis: number;
  leitor: LeitorDeConcorrentes;
  /** a leitura mais antiga entre os perfis ligados; null = algum nunca foi lido */
  ultimaLeitura: string | null;
}): TextoDaConfirmacao | null {
  if (!p.leitor || p.perfis < 1) return null;
  const um = p.perfis === 1;
  const quando = p.ultimaLeitura ? dataDaLeitura(p.ultimaLeitura) : "";
  return {
    title: um ? "Atualizar o concorrente?" : `Atualizar os ${p.perfis} concorrentes?`,
    description:
      `${um ? "Lê de novo o perfil" : `Lê de novo os ${p.perfis} perfis`} e os posts recentes. ` +
      `${custoPorPerfil(p.leitor, p.perfis)}. ` +
      (quando ? `Última leitura: ${quando}. ` : "Ainda não foram lidos. ") +
      "Leva alguns minutos; o andamento aparece no botão.",
    confirmLabel: um ? "Atualizar 1 perfil" : `Atualizar ${p.perfis} perfis`,
    busyLabel: "Atualizando…",
  };
}
