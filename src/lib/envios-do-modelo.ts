import { FICHA_GENERICA, fichaDe } from "@/lib/fichas-de-video";
import { optionUsd, type GateOption } from "@/lib/generation-gate";

// ---------------------------------------------------------------------------
// "O que vai para o modelo": o texto exato que cada cena de um vídeo de cenas
// manda ao modelo de vídeo, gravado pelo motor em `artifacts.envios` ao fechar
// os quadros (director-advance/envios.ts). Leitura tolerante: job antigo,
// vídeo do Higgsfield ou entrada malformada viram lista vazia, e a tela não
// mostra o bloco. Lógica pura.
// ---------------------------------------------------------------------------

/** Uma entrada de `artifacts.envios` como o motor grava (EnvioDeCena). */
export interface EnvioGravado {
  shot: number;
  membros: number[];
  modelo: string;
  dur_s: number;
  prompt: string;
  negativo?: string;
  parametros?: Record<string, unknown>;
  avisos?: string[];
}

/** O que a tela mostra de uma unidade de geração. */
export interface EnvioDoModelo {
  /** a âncora: a primeira cena da unidade */
  shot: number;
  /** as cenas que a mesma geração cobre, em ordem */
  membros: number[];
  modelo: string;
  /** segundos que o modelo gera */
  segundos: number;
  prompt: string;
  avisos: string[];
  /**
   * o clipe da cena foi corrigido ou refeito depois (e não desfeito até o original):
   * o texto é o da primeira geração, não o do clipe que está no vídeo
   */
  alterada?: boolean;
}

const inteiro = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

function lerEntrada(x: unknown): EnvioDoModelo | null {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return null;
  const e = x as Record<string, unknown>;
  if (!inteiro(e.shot)) return null;
  if (typeof e.modelo !== "string" || !e.modelo.trim()) return null;
  if (typeof e.prompt !== "string" || !e.prompt.trim()) return null;
  if (typeof e.dur_s !== "number" || !Number.isFinite(e.dur_s) || e.dur_s <= 0) return null;
  const membros =
    Array.isArray(e.membros) && e.membros.length > 0 && e.membros.every(inteiro)
      ? [...new Set(e.membros as number[])]
      : [e.shot];
  return {
    shot: e.shot,
    membros: membros[0] === e.shot ? membros : [e.shot, ...membros.filter((m) => m !== e.shot)],
    modelo: e.modelo.trim(),
    segundos: Math.round(e.dur_s),
    prompt: e.prompt,
    avisos: Array.isArray(e.avisos)
      ? e.avisos.filter((a): a is string => typeof a === "string" && a.trim().length > 0)
      : [],
  };
}

/**
 * `artifacts.envios` do job, em ordem de cena e uma entrada por âncora (a última
 * vale). Ausente, não-lista ou malformado: lista vazia.
 */
export function lerEnvios(artifacts: unknown): EnvioDoModelo[] {
  if (typeof artifacts !== "object" || artifacts === null) return [];
  const envios = (artifacts as { envios?: unknown }).envios;
  if (!Array.isArray(envios)) return [];
  const porShot = new Map<number, EnvioDoModelo>();
  for (const item of envios) {
    const envio = lerEntrada(item);
    if (envio) porShot.set(envio.shot, envio);
  }
  return [...porShot.values()].sort((a, b) => a.shot - b.shot);
}

/**
 * Âncoras cujo clipe no vídeo não é o da primeira geração: a pilha de versões
 * (`artifacts.video_versions[âncora]`, que o motor empilha ao corrigir ou refazer e
 * desempilha ao desfazer) tem clipe guardado. Leitura tolerante.
 */
export function cenasAlteradas(artifacts: unknown): Set<number> {
  const alteradas = new Set<number>();
  if (typeof artifacts !== "object" || artifacts === null) return alteradas;
  const versoes = (artifacts as { video_versions?: unknown }).video_versions;
  if (typeof versoes !== "object" || versoes === null || Array.isArray(versoes)) return alteradas;
  for (const [chave, pilha] of Object.entries(versoes as Record<string, unknown>)) {
    const shot = Number(chave);
    if (Number.isInteger(shot) && Array.isArray(pilha) && pilha.length > 0) alteradas.add(shot);
  }
  return alteradas;
}

/** Os envios com a marca de cena alterada depois da primeira geração. */
export function comCenasAlteradas(envios: EnvioDoModelo[], artifacts: unknown): EnvioDoModelo[] {
  const alteradas = cenasAlteradas(artifacts);
  return envios.map((e) => (alteradas.has(e.shot) ? { ...e, alterada: true } : e));
}

/**
 * Custo das cenas que o Aprovar vai gerar: cada unidade pelo `optionUsd` do portão de
 * geração (o mesmo cálculo da estimativa de Vídeos › Novo), com os segundos que o
 * modelo vai gerar. `opcao` já no preço da resolução do vídeo. null = sem envios, sem
 * modelo ou sem preço por segundo: a tela diz "Sem estimativa".
 */
export function custoDasCenas(
  envios: EnvioDoModelo[],
  opcao: GateOption | null | undefined,
): number | null {
  if (!opcao || !envios.length || opcao.usdPerSecond == null) return null;
  let total = 0;
  for (const envio of envios) {
    const usd = optionUsd(opcao, {
      hasPresenter: false,
      durationSeconds: envio.segundos,
      scenes: 1,
      isDraft: false,
      connected: {},
    });
    if (usd == null) return null;
    total += usd;
  }
  return total;
}

/** "Cena 1", "Cenas 2 e 3", "Cenas 2, 3 e 4". */
export function rotuloDasCenas(membros: number[]): string {
  if (membros.length <= 1) return `Cena ${membros[0] ?? ""}`.trim();
  return `Cenas ${membros.slice(0, -1).join(", ")} e ${membros[membros.length - 1]}`;
}

/**
 * Nome e logo do modelo pela ficha. Modelo sem ficha: nome null (quem mostra usa o
 * rótulo do catálogo ou o id legível) e o logo pelo formato do id.
 */
export function modeloDoEnvio(modelo: string): {
  nome: string | null;
  provedor: "replicate" | "higgsfield";
} {
  const ficha = fichaDe(modelo);
  if (ficha === FICHA_GENERICA) {
    return { nome: null, provedor: modelo.includes("/") ? "replicate" : "higgsfield" };
  }
  return { nome: ficha.nome, provedor: ficha.provedor };
}
