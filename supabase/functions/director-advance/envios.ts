// director-advance/envios.ts — o que a pessoa viu é o que vai ao modelo.
// `artifacts.envios` guarda, por unidade de geração, o texto exato que vai ao modelo
// de cena do Replicate (EnvioDeCena do adaptador). É gravado ao fechar os quadros,
// para a pessoa ler antes de pagar os clipes, e lido no envio: com a mesma âncora, os
// mesmos membros, o mesmo modelo e a mesma duração, vai o texto gravado (prompt e
// negativo), sem recalcular; os parâmetros vêm sempre da ficha, no servidor. Refazer e
// desfazer cena não mexem aqui: a lista é o texto da geração original de cada cena.
// Docs: docs/video-prompt-por-modelo-plano.md (decisão 7, lote 3).
//
// Puro: sem rede e sem banco. Tudo que vem do banco passa por `envioValido`.

import type { EnvioDeCena } from '../_shared/prompt-de-cena.ts';

/** Teto de um texto lido do banco (o maior `max_chars` das fichas fica muito abaixo). */
export const ENVIO_MAX_CHARS = 26000;

/** O que identifica a unidade: âncora, membros na ordem, modelo e, quando vem, a duração. */
export interface ChaveDoEnvio {
  shot: number;
  membros: number[];
  modelo: string;
  /** segundos que o modelo vai gerar; ausente = não confere */
  dur_s?: number;
}

const inteiro = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const textoCheio = (v: unknown, max = ENVIO_MAX_CHARS): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const objetoSimples = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Uma entrada lida do banco no formato do envio, ou null. A âncora é o primeiro membro
 * (o adaptador grava assim); `parametros` e `avisos` ausentes viram vazios; negativo,
 * quando vem, é texto não vazio (vazio trocaria o negativo fixo por nenhum).
 */
export function envioValido(x: unknown): EnvioDeCena | null {
  if (!objetoSimples(x)) return null;
  const { shot, membros, modelo, dur_s, prompt, negativo, parametros, avisos } = x;
  if (!inteiro(shot)) return null;
  if (!Array.isArray(membros) || !membros.length || !membros.every(inteiro) || membros[0] !== shot) return null;
  if (new Set(membros).size !== membros.length) return null;
  if (!textoCheio(modelo, 200)) return null;
  if (typeof dur_s !== 'number' || !Number.isFinite(dur_s) || dur_s <= 0) return null;
  if (!textoCheio(prompt)) return null;
  if (negativo !== undefined && !textoCheio(negativo)) return null;
  if (parametros !== undefined && !objetoSimples(parametros)) return null;
  if (avisos !== undefined && !(Array.isArray(avisos) && avisos.every((a) => typeof a === 'string'))) return null;
  return {
    shot,
    membros: [...membros],
    modelo,
    dur_s,
    prompt,
    ...(negativo !== undefined ? { negativo } : {}),
    parametros: { ...(parametros ?? {}) },
    avisos: [...((avisos as string[] | undefined) ?? [])],
  };
}

/** As entradas válidas, uma por âncora (a última vale), em ordem de cena. */
export function enviosValidos(envios: unknown): EnvioDeCena[] {
  if (!Array.isArray(envios)) return [];
  const porShot = new Map<number, EnvioDeCena>();
  for (const item of envios) {
    const envio = envioValido(item);
    if (envio) porShot.set(envio.shot, envio);
  }
  return [...porShot.values()].sort((a, b) => a.shot - b.shot);
}

const mesmosMembros = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

/**
 * O que do envio gravado vai ao modelo: só o texto. Os parâmetros (input além do
 * texto) vêm sempre do cálculo do servidor, pela ficha, nunca do banco.
 */
export interface TextoGravado {
  prompt: string;
  negativo?: string;
}

/**
 * O texto gravado desta unidade, só se âncora, membros (na ordem) e modelo batem e,
 * com `dur_s` na chave, a duração também. Qualquer outra coisa (sem `envios`, entrada
 * malformada, modelo trocado, unidade diferente) devolve null: quem chama recalcula.
 */
export function envioGravado(envios: unknown, chave: ChaveDoEnvio): TextoGravado | null {
  const envio = enviosValidos(envios).find((e) => e.shot === chave.shot);
  if (!envio) return null;
  if (!mesmosMembros(envio.membros, chave.membros)) return null;
  if (envio.modelo !== chave.modelo) return null;
  if (chave.dur_s !== undefined && envio.dur_s !== chave.dur_s) return null;
  return { prompt: envio.prompt, ...(envio.negativo !== undefined ? { negativo: envio.negativo } : {}) };
}

/**
 * O envio calculado agora com o texto gravado por cima: `prompt` e `negativo` do que a
 * pessoa leu; `parametros`, modelo, cenas e duração do cálculo. Sem texto, o calculado.
 */
export function comTextoGravado(calculado: EnvioDeCena, texto: TextoGravado | null): EnvioDeCena {
  if (!texto) return calculado;
  const { negativo: _calculado, ...resto } = calculado;
  return { ...resto, prompt: texto.prompt, ...(texto.negativo !== undefined ? { negativo: texto.negativo } : {}) };
}

/**
 * A lista ao fechar os quadros: o texto calculado agora para as unidades sem clipe e,
 * nas que já têm clipe (pronto ou no provedor, `comClipe` pelas âncoras), a entrada já
 * gravada, que é o texto daquele clipe. Unidade com clipe e sem entrada gravada fica sem
 * texto: recalcular (com outro modelo, outra ficha) mostraria o que não foi enviado.
 */
export function enviosAoFecharQuadros(
  gravados: unknown, calculados: EnvioDeCena[], comClipe: ReadonlySet<number>,
): EnvioDeCena[] {
  let lista: EnvioDeCena[] = [];
  for (const e of calculados) if (!comClipe.has(e.shot)) lista = guardarEnvio(lista, e);
  // por último: o texto de um clipe que existe vale mais que o de uma unidade nova sobreposta
  for (const e of enviosValidos(gravados)) if (comClipe.has(e.shot)) lista = guardarEnvio(lista, e);
  return lista;
}

/**
 * A lista com `envio` no lugar da entrada da mesma âncora. Sai também a entrada que
 * cobre alguma cena do envio novo (unidade antiga de outro tamanho): a tela nunca
 * mostra duas vezes a mesma cena. Entradas malformadas saem; a ordem é por cena.
 * Nunca lança (roda depois de um envio pago): envio fora do formato só tira a
 * entrada antiga daquela cena, que já não é o que foi.
 */
export function guardarEnvio(envios: unknown, envio: EnvioDeCena): EnvioDeCena[] {
  const novo = envioValido(envio);
  const shot = novo?.shot ?? (envio as { shot?: unknown } | null)?.shot;
  const membros = novo?.membros ?? (Array.isArray(envio?.membros) ? envio.membros : []);
  const cobre = new Set<unknown>(membros);
  const ficam = enviosValidos(envios).filter((e) => e.shot !== shot && !e.membros.some((m) => cobre.has(m)));
  return (novo ? [...ficam, novo] : ficam).sort((a, b) => a.shot - b.shot);
}
