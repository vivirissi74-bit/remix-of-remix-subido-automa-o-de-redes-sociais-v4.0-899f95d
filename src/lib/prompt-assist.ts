// Regras dos campos de prompt, sem React.

import { numeroPtBr } from "@/lib/contador-de-caracteres";
import type { ContextoDaDica } from "@/lib/dica-do-modelo";
import type { IntegrationId } from "@/lib/integrations";

/** Tipo do campo: decide como o "Melhorar prompt" escreve (edge prompt-assist). */
export type PromptKind = "content" | "video" | "scene" | "script" | "slide";

/** Regra da casa quando o modelo não tem preço cadastrado. */
export const NO_ESTIMATE = "Sem estimativa para este modelo";

/** A fala entra depois do que já está escrito, sem passar do limite do campo. */
export function appendSpoken(current: string, spoken: string, max?: number): string {
  const text = spoken.trim();
  const next = current.trim() ? `${current.trimEnd()} ${text}` : text;
  return max ? next.slice(0, max) : next;
}

const CONNECTABLE: readonly IntegrationId[] = ["elevenlabs", "openai", "xai", "anthropic"];

/** Integração que o erro do motor pede; null quando não é falta de conexão. */
export function integrationToConnect(details: unknown): IntegrationId | null {
  const id = (details as { integration?: unknown } | null | undefined)?.integration;
  return CONNECTABLE.includes(id as IntegrationId) ? (id as IntegrationId) : null;
}

// ---------------------------------------------------------------------------
// "Melhorar prompt" pelo modelo de vídeo (lote 4, 16/11/2026): com o modelo e o
// contexto do campo, o corpo leva `contexto_modelo` e o servidor escreve pela ficha
// do modelo. A validação do servidor é fechada (campo fora da faixa = 400): aqui só
// sai o que ele aceita.
// ---------------------------------------------------------------------------

export const FORMATOS_DO_MODELO = ["9:16", "16:9", "1:1"] as const;
export type FormatoDoModelo = (typeof FORMATOS_DO_MODELO)[number];

/** O `contexto_modelo` do corpo do "Melhorar prompt". */
export interface ContextoDoMelhorar {
  /** sem modelo de vídeo (ex.: "Só os quadros"), o servidor usa a ficha genérica */
  modelo?: string;
  contexto: ContextoDaDica;
  segundos?: number;
  cenas?: number;
  formato?: FormatoDoModelo;
  /** só na cena: até quantos caracteres a pessoa quer o texto (o "Encurtar", 17/11/2026) */
  alvo?: number;
  /**
   * só na cena: pessoa em cena com fala narrada por cima. Com ele e `comPessoa`, o servidor
   * mira o teto desta cena; sem eles, o pior caso.
   */
  calado?: boolean;
  /** só na cena: há pessoa em cena, com ou sem fala */
  comPessoa?: boolean;
}

const FORMATO_DE_MODEL_ID = /^[a-z0-9][a-z0-9._/-]*$/i;

/** Menos que isto o servidor ignora o alvo (ALVO_MINIMO do prompt-assist). */
export const ALVO_MINIMO = 20;

/**
 * O contexto do modelo que vai no corpo, só com o que o servidor aceita. null = sem
 * contexto do campo: o "Melhorar prompt" de antes. Sem modelo (ou com um id fora do
 * formato do catálogo), o contexto vai sem `modelo`: o campo de vídeo nunca cai na
 * regra antiga, que expande o pedido. `alvo` só vai na cena, inteiro de ALVO_MINIMO até
 * o `max` do campo (quando há): fora disso, não vai. `calado` e `comPessoa` só vão na cena
 * e só quando são boolean.
 */
export function contextoDoMelhorar(input: {
  modelo?: string | null;
  contexto?: ContextoDaDica | null;
  segundos?: number | null;
  cenas?: number | null;
  formato?: string | null;
  alvo?: number | null;
  /** limite do campo: o alvo nunca passa dele */
  max?: number | null;
  calado?: boolean | null;
  comPessoa?: boolean | null;
}): ContextoDoMelhorar | null {
  if (!input.contexto) return null;
  const ctx: ContextoDoMelhorar = { contexto: input.contexto };
  const modelo = input.modelo?.trim();
  if (modelo && modelo.length <= 120 && FORMATO_DE_MODEL_ID.test(modelo)) ctx.modelo = modelo;
  const { segundos, cenas, formato, alvo, max } = input;
  if (
    typeof segundos === "number" &&
    Number.isFinite(segundos) &&
    segundos >= 1 &&
    segundos <= 600
  ) {
    ctx.segundos = Math.round(segundos);
  }
  if (typeof cenas === "number" && Number.isInteger(cenas) && cenas >= 1 && cenas <= 12)
    ctx.cenas = cenas;
  if (FORMATOS_DO_MODELO.includes(formato as FormatoDoModelo))
    ctx.formato = formato as FormatoDoModelo;
  const naCena = input.contexto === "cena_sem_imagem" || input.contexto === "cena_com_imagem";
  if (
    naCena &&
    typeof alvo === "number" &&
    Number.isInteger(alvo) &&
    alvo >= ALVO_MINIMO &&
    (typeof max !== "number" || alvo <= max)
  ) {
    ctx.alvo = alvo;
  }
  if (naCena && typeof input.calado === "boolean") ctx.calado = input.calado;
  if (naCena && typeof input.comPessoa === "boolean") ctx.comPessoa = input.comPessoa;
  return ctx;
}

/**
 * O contexto que vai no pedido (17/11/2026): o do campo SEM alvo; com `alvo` (só o clique do
 * "Encurtar", pelo `melhorarRef`), o alvo validado como em `contextoDoMelhorar` (só na cena,
 * inteiro de ALVO_MINIMO até o `max` do campo). O botão "Melhorar prompt" do campo nunca manda
 * alvo: com ele, o servidor pode tirar detalhe, e isso só acontece quando a pessoa pede.
 */
export function contextoDoPedido(
  contexto: ContextoDoMelhorar | null,
  alvo?: number | null,
  max?: number | null,
): ContextoDoMelhorar | null {
  if (!contexto) return null;
  const { alvo: _doCampo, ...semAlvo } = contexto;
  const naCena = contexto.contexto === "cena_sem_imagem" || contexto.contexto === "cena_com_imagem";
  const valido =
    naCena &&
    typeof alvo === "number" &&
    Number.isInteger(alvo) &&
    alvo >= ALVO_MINIMO &&
    (typeof max !== "number" || alvo <= max);
  return valido ? { ...semAlvo, alvo } : semAlvo;
}

/** O corpo do "Melhorar prompt": sem contexto do modelo, exatamente o de antes. */
export function corpoDoMelhorar(input: {
  text: string;
  kind: PromptKind;
  max?: number;
  /** Voz da marca: ausente = o servidor segue a marca. */
  seguirMarca?: boolean;
  contexto?: ContextoDoMelhorar | null;
}): Record<string, unknown> {
  return {
    text: input.text,
    kind: input.kind,
    ...(input.max === undefined ? {} : { max: input.max }),
    ...(input.seguirMarca === undefined ? {} : { seguir_marca: input.seguirMarca }),
    ...(input.contexto ? { contexto_modelo: input.contexto } : {}),
  };
}

/** A conferência por código que o servidor devolve com o contexto do modelo. */
export interface ConferenciaDaMelhoria {
  tem_que_aparecer: string[];
  sumiram: string[];
  numeros_faltando: string[];
  inventados: string[];
  /** só no Encurtar (17/11/2026): nomes do pedido (produto, marca) que sumiram */
  nomes_faltando?: string[];
}

const listaDeTextos = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim())
    : [];

/** Lê a conferência da resposta; ausente ou fora do formato = null. */
export function lerConferencia(bruto: unknown): ConferenciaDaMelhoria | null {
  if (!bruto || typeof bruto !== "object") return null;
  const c = bruto as Record<string, unknown>;
  return {
    tem_que_aparecer: listaDeTextos(c.tem_que_aparecer),
    sumiram: listaDeTextos(c.sumiram),
    numeros_faltando: listaDeTextos(c.numeros_faltando),
    inventados: listaDeTextos(c.inventados),
    // só quando vem (o Encurtar): sem ela, a conferência de antes
    ...(Array.isArray(c.nomes_faltando) ? { nomes_faltando: listaDeTextos(c.nomes_faltando) } : {}),
  };
}

/** "a, b e c"; com mais de `max`, "a, b, c e mais 2". */
export function listaCurta(itens: string[], max = 3): string {
  if (itens.length > max) return `${itens.slice(0, max).join(", ")} e mais ${itens.length - max}`;
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** Item da linha "Confira" em até ~60 caracteres, com reticências (dentro das aspas, se tiver). */
export function itemCurto(item: string, max = 60): string {
  if (item.length <= max) return item;
  if (item.startsWith("“") && item.endsWith("”")) {
    return `“${item.slice(1, max - 2).trimEnd()}…”`;
  }
  return `${item.slice(0, max - 1).trimEnd()}…`;
}

/**
 * As linhas que a tela mostra sob o campo depois de melhorar: uma por tipo, só quando
 * algo saiu do pedido ou apareceu sem a pessoa pedir. Conferência limpa = nenhuma.
 */
export function linhasDaConferencia(c: ConferenciaDaMelhoria | null | undefined): string[] {
  if (!c) return [];
  const saiu = [...c.sumiram, ...c.numeros_faltando, ...(c.nomes_faltando ?? [])].map((i) =>
    itemCurto(i),
  );
  const apareceu = c.inventados.map((i) => itemCurto(i));
  return [
    saiu.length ? `Confira: saiu do seu pedido ${listaCurta(saiu)}.` : "",
    apareceu.length ? `Confira: apareceu sem você pedir ${listaCurta(apareceu)}.` : "",
  ].filter(Boolean);
}

/** Linha de apoio quando o servidor encurtou o texto da cena para caber no modelo. */
export const LINHA_ENCURTADO = "O texto foi encurtado para caber no limite deste modelo.";

/** Linha de apoio quando o "Encurtar" (com alvo) voltou acima do alvo. */
export const LINHA_NAO_ENCURTOU = "Não deu para encurtar mais sem perder o que você pediu.";

/**
 * Linha de apoio quando o "Encurtar" voltou acima do alvo porque o servidor ficou sem tempo
 * de pedir para encurtar (`sem_tempo`, 17/11/2026): fica no lugar de LINHA_NAO_ENCURTOU.
 */
export const LINHA_SEM_TEMPO =
  "Não deu tempo de encurtar mais. Tente de novo ou encurte um trecho à mão.";

/**
 * Linha de apoio quando o "Encurtar" devolveu o texto da pessoa porque toda versão encurtada
 * perdeu fala entre aspas, número ou nome (`nao_encurtou_seguro`, 17/11/2026): fica no lugar
 * das outras linhas do alvo.
 */
export const LINHA_NAO_ENCURTOU_SEGURO =
  "Não deu para encurtar sem tirar algo que você escreveu. Corte um trecho à mão.";

/**
 * Linha de apoio no caso comum (sem encurtamento pedido: sem alvo e sem `encurtado_para_caber`
 * na resposta), quando o servidor devolveu o texto da pessoa porque a cena montada perdeu fala
 * entre aspas ou número (o "Escrever a cena", Lote 2, 18/11/2026), ou porque o corte da resposta
 * da IA tiraria fala entre aspas, número ou nome (`nao_encurtou_seguro`, 17/11/2026). Só a cena
 * manda `nao_encurtou_seguro`.
 */
export const LINHA_MELHORAR_SEM_PERDER =
  "Não deu para montar a cena sem perder algo que você escreveu. O seu texto ficou como estava.";

/** O começo da linha do mínimo sem tirar ação: o que a distingue das outras (linhaDoMinimo). */
const INICIO_DA_LINHA_DO_MINIMO = "Sem tirar nenhuma ação, o mais curto fica com ";

/**
 * A linha de quando nenhuma versão serve mas a mais enxuta veio válida e só não coube
 * (`minimo_sem_tirar_acao`, 17/11/2026): quanto fica o texto sem tirar nenhuma ação e o que fazer.
 * Com o alvo do Encurtar acima do mínimo: "… fica com 318 caracteres. Para chegar a 300, corte uma
 * ação à mão."; sem alvo (o texto acima do limite) ou com o mínimo dentro do alvo (não coube no
 * modelo): "… Corte uma ação à mão para caber no limite.". Números no formato do pt-BR ("1.318").
 */
export function linhaDoMinimo(minimo: number, alvo?: number | null): string {
  const inicio = `${INICIO_DA_LINHA_DO_MINIMO}${numeroPtBr(minimo)} caracteres.`;
  return typeof alvo === "number" && alvo < minimo
    ? `${inicio} Para chegar a ${numeroPtBr(alvo)}, corte uma ação à mão.`
    : `${inicio} Corte uma ação à mão para caber no limite.`;
}

/** A linha é a do mínimo sem tirar ação (com qualquer número). */
const ehLinhaDoMinimo = (linha: string) => linha.startsWith(INICIO_DA_LINHA_DO_MINIMO);

/** O mínimo vale: inteiro positivo. */
const umMinimo = (minimo: number | null | undefined): number | undefined =>
  typeof minimo === "number" && Number.isInteger(minimo) && minimo > 0 ? minimo : undefined;

/**
 * A linha do texto da pessoa de volta por segurança: a do Encurtar, ou a do caso comum. No Encurtar
 * (e no encurtamento para caber), com o mínimo sem tirar ação, a linha do mínimo (linhaDoMinimo) no
 * lugar de LINHA_NAO_ENCURTOU_SEGURO; `alvo` é o alvo com que o Encurtar foi pedido.
 */
export function linhaDoTextoDeVolta(
  pediuEncurtar: boolean,
  minimo?: number | null,
  alvo?: number | null,
): string {
  if (!pediuEncurtar) return LINHA_MELHORAR_SEM_PERDER;
  const valido = umMinimo(minimo);
  return valido === undefined ? LINHA_NAO_ENCURTOU_SEGURO : linhaDoMinimo(valido, alvo);
}

/**
 * As linhas de que o Encurtar não chegou ao alvo (uma por resposta), e as do texto da pessoa de
 * volta por segurança. Aparecem mesmo sem o "Voltar" (o texto voltou igual): o campo não fica mudo.
 * A linha do mínimo (linhaDoMinimo) também é delas (naoChegou).
 */
const NAO_CHEGOU: readonly string[] = [
  LINHA_NAO_ENCURTOU,
  LINHA_SEM_TEMPO,
  LINHA_NAO_ENCURTOU_SEGURO,
  LINHA_MELHORAR_SEM_PERDER,
];

/** A linha é uma das de que o Encurtar não chegou (NAO_CHEGOU, ou a do mínimo). */
const naoChegou = (linha: string) => NAO_CHEGOU.includes(linha) || ehLinhaDoMinimo(linha);

/** A linha de que o Encurtar não chegou ao alvo: a de falta de tempo só com `semTempo` true. */
export function linhaDoAlvoNaoAlcancado(semTempo: boolean | null | undefined): string {
  return semTempo === true ? LINHA_SEM_TEMPO : LINHA_NAO_ENCURTOU;
}

/**
 * Linha de apoio quando o Encurtar encurtou sem dizer o que saiu (`saiu` vazio): a conferência do
 * servidor só olha aspas, números e nomes, então a pessoa confere o resto.
 */
export const LINHA_ENCURTADO_PELO_ALVO =
  "O texto foi encurtado. Confira se ficou tudo o que você pediu.";

/** O que o Encurtar pode tirar, na ordem em que sai (CATEGORIAS_DO_ENCURTAR do servidor). */
export const CATEGORIAS_DO_ENCURTAR = ["adjetivos", "efeitos", "gesto", "luz", "camera"] as const;
export type CategoriaDoEncurtar = (typeof CATEGORIAS_DO_ENCURTAR)[number];

/**
 * O `saiu` da resposta: só categorias conhecidas, sem repetir, na ordem fixa; o resto é
 * descartado.
 */
export function lerSaiu(bruto: unknown): CategoriaDoEncurtar[] {
  const lista = Array.isArray(bruto) ? bruto : [];
  return CATEGORIAS_DO_ENCURTAR.filter((c) => lista.includes(c));
}

/**
 * As frases do que saiu, num lugar só (17/11/2026). O `saiu` vem do servidor pela categoria de
 * cada passo da cadeia das três versões, não pelo que saiu de fato do texto (num texto sem câmera,
 * a versão 3 diz que saiu câmera). Por isso a frase não afirma categoria por categoria:
 * - só a versão 1 (`saiu` exatamente ["adjetivos"]): LINHA_SAIRAM_ADJETIVOS;
 * - as versões 2 e 3 (qualquer outra combinação): LINHA_SAIRAM_DETALHES, fixa, com "como".
 * Sem nada para afirmar (`saiu` vazio), LINHA_ENCURTADO_PELO_ALVO.
 */
export const LINHA_SAIRAM_ADJETIVOS = "Para encurtar, saíram adjetivos e enfeites.";
export const LINHA_SAIRAM_DETALHES =
  "Para encurtar, saíram detalhes como adjetivos, efeitos, luz ou câmera. Confira se ficou o que importa.";

/**
 * A linha sob o campo quando o Encurtar encurtou (17/11/2026), pelo `saiu` lido (lerSaiu: só
 * categorias conhecidas, sem repetir): só "adjetivos", LINHA_SAIRAM_ADJETIVOS; qualquer outra
 * combinação, LINHA_SAIRAM_DETALHES; vazio (o servidor não tem como afirmar, ou só valores
 * desconhecidos), LINHA_ENCURTADO_PELO_ALVO.
 */
export function linhaDoQueSaiu(saiu: readonly unknown[] | null | undefined): string {
  const lido = lerSaiu(saiu);
  if (lido.length === 0) return LINHA_ENCURTADO_PELO_ALVO;
  return lido.length === 1 && lido[0] === "adjetivos"
    ? LINHA_SAIRAM_ADJETIVOS
    : LINHA_SAIRAM_DETALHES;
}

/** Todas as linhas de "encurtou" possíveis: a de conferir e as duas do que saiu. */
const LINHAS_DE_ENCURTADO: ReadonlySet<string> = new Set([
  LINHA_ENCURTADO_PELO_ALVO,
  LINHA_SAIRAM_ADJETIVOS,
  LINHA_SAIRAM_DETALHES,
]);

/** A linha diz que o Encurtar encurtou (com ou sem o que saiu). */
const ehLinhaDeEncurtado = (linha: string) => LINHAS_DE_ENCURTADO.has(linha);

/**
 * O limite da cena que o servidor devolve com o contexto de cena (16/11/2026). Fora da
 * cena os campos não vêm: `coube`, `finalChars`, `cabeNoModelo`, `faixa`, `naFaixa`,
 * `noAlvo`, `encurtadoPeloAlvo`, `encurtadoParaCaber`, `semTempo` e `naoEncurtouSeguro` ficam
 * null, `saiu` fica [] e `cortado` fica false. `tempos_ms`, `versao` e `raciocinio` da resposta
 * são diagnóstico do servidor: a tela não lê.
 */
export interface LimiteDaCena {
  /** a primeira resposta da IA já cabia no limite (e o texto da pessoa também) */
  coube: boolean | null;
  /** o texto perdeu conteúdo por causa do limite */
  cortado: boolean;
  /** tamanho do texto que iria ao modelo com este texto */
  finalChars: number | null;
  /** o texto final cabe no modelo sem corte */
  cabeNoModelo: boolean | null;
  /** avisos de tela do texto que iria ao modelo (negação no Luma, corte); [] fora da cena */
  avisos: string[];
  /** faixa em que o modelo rende melhor (17/11/2026); null sem fonte ou fora da cena */
  faixa: { min: number; max: number } | null;
  /** `finalChars` dentro da faixa; null sem faixa */
  naFaixa: boolean | null;
  /** com alvo (o "Encurtar"): o texto chegou até ele; null sem alvo */
  noAlvo: boolean | null;
  /**
   * com alvo: o texto que a IA devolveu é mais curto que o da pessoa (desde 17/11/2026 a
   * primeira resposta já encurta); null sem alvo
   */
  encurtadoPeloAlvo: boolean | null;
  /**
   * sem alvo, com o texto da pessoa acima do limite (17/11/2026): a IA encurtou para caber, sem
   * corte por código; null fora desse caso
   */
  encurtadoParaCaber: boolean | null;
  /**
   * com alvo: o servidor ficou sem tempo (a primeira chamada estourou o prazo, ou não deu tempo
   * de pedir para encurtar); null quando não vem (o servidor só manda `true`)
   */
  semTempo: boolean | null;
  /**
   * encurtado (pelo alvo ou para caber): o que o servidor afirma que saiu, pela cadeia das três
   * versões (CATEGORIAS_DO_ENCURTAR); [] quando nada saiu ou quando ele não tem como afirmar
   */
  saiu: CategoriaDoEncurtar[];
  /**
   * no encurtamento protegido (com alvo, ou sem alvo acima do limite): toda versão encurtada
   * perdeu fala, número ou nome, ou não cabia sem corte, e voltou o texto da pessoa inteiro;
   * null quando não vem (o servidor só manda `true`)
   */
  naoEncurtouSeguro: boolean | null;
  /**
   * junto de `naoEncurtouSeguro` (17/11/2026): a versão mais enxuta veio válida e só não coube;
   * o comprimento, em caracteres, da versão válida mais curta. null quando não vem
   */
  minimoSemTirarAcao: number | null;
}

const numeroFinito = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A faixa da resposta: objeto com min e max numéricos finitos e min < max; senão null. */
function lerFaixa(v: unknown): { min: number; max: number } | null {
  if (!v || typeof v !== "object") return null;
  const { min, max } = v as Record<string, unknown>;
  return numeroFinito(min) && numeroFinito(max) && min < max ? { min, max } : null;
}

/**
 * Lê `coube`, `cortado`, `final_chars`, `cabe_no_modelo`, `avisos`, `faixa`, `na_faixa`,
 * `no_alvo`, `encurtado_pelo_alvo`, `encurtado_para_caber`, `sem_tempo`, `saiu`,
 * `nao_encurtou_seguro` e `minimo_sem_tirar_acao` (só inteiro positivo) da resposta; o que não
 * vier, vazio.
 */
export function lerLimiteDaCena(bruto: unknown): LimiteDaCena {
  const r = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  return {
    coube: typeof r.coube === "boolean" ? r.coube : null,
    cortado: r.cortado === true,
    finalChars: numeroFinito(r.final_chars) ? r.final_chars : null,
    cabeNoModelo: typeof r.cabe_no_modelo === "boolean" ? r.cabe_no_modelo : null,
    avisos: listaDeTextos(r.avisos),
    faixa: lerFaixa(r.faixa),
    naFaixa: typeof r.na_faixa === "boolean" ? r.na_faixa : null,
    noAlvo: typeof r.no_alvo === "boolean" ? r.no_alvo : null,
    encurtadoPeloAlvo: typeof r.encurtado_pelo_alvo === "boolean" ? r.encurtado_pelo_alvo : null,
    encurtadoParaCaber: typeof r.encurtado_para_caber === "boolean" ? r.encurtado_para_caber : null,
    semTempo: typeof r.sem_tempo === "boolean" ? r.sem_tempo : null,
    saiu: lerSaiu(r.saiu),
    naoEncurtouSeguro: typeof r.nao_encurtou_seguro === "boolean" ? r.nao_encurtou_seguro : null,
    minimoSemTirarAcao:
      typeof r.minimo_sem_tirar_acao === "number"
        ? (umMinimo(r.minimo_sem_tirar_acao) ?? null)
        : null,
  };
}

/**
 * As linhas do encurtamento de uma resposta: voltou o texto da pessoa por segurança
 * (`naoEncurtouSeguro === true`), só a linha dele (linhaDoTextoDeVolta: a do Encurtar quando houve
 * encurtamento pedido, a do caso comum quando não); senão, se a IA encurtou (`encurtado === true`:
 * pelo alvo, ou para caber sem alvo), a linha do que saiu (linhaDoQueSaiu) e, se não chegou ao
 * alvo (`noAlvo === false`), a de que não deu para encurtar mais (ou, com `semTempo`, a de tempo).
 * Com o mínimo sem tirar ação, a linha do texto de volta é a do mínimo (linhaDoMinimo).
 */
function linhasDoEncurtamento(m: {
  noAlvo: boolean | null;
  encurtado: boolean | null;
  semTempo: boolean | null;
  saiu: readonly unknown[] | null;
  naoEncurtouSeguro: boolean | null;
  pediuEncurtar: boolean;
  minimo: number | null;
  alvo: number | null;
}): string[] {
  if (m.naoEncurtouSeguro === true) return [linhaDoTextoDeVolta(m.pediuEncurtar, m.minimo, m.alvo)];
  return [
    ...(m.encurtado === true ? [linhaDoQueSaiu(m.saiu)] : []),
    ...(m.noAlvo === false ? [linhaDoAlvoNaoAlcancado(m.semTempo)] : []),
  ];
}

/**
 * As linhas sob o campo depois de melhorar: a conferência; se o código encurtou para caber, a
 * linha de apoio; e as do encurtamento (linhasDoEncurtamento): o que saiu ao encurtar
 * (ou, sem o que saiu, a linha que pede para conferir), a de que não chegou ao alvo, ou, quando
 * voltou o texto da pessoa por segurança, só a linha dele.
 * `encurtado`: a IA encurtou pelo alvo (`encurtadoPeloAlvo`) ou para caber (`encurtadoParaCaber`).
 * `pediuEncurtar` (padrão true): houve encurtamento pedido (alvo, ou o servidor mandou
 * `encurtado_para_caber`); false é o caso comum, com a linha LINHA_MELHORAR_SEM_PERDER.
 * `minimoSemTirarAcao` e `alvo` (17/11/2026): o mínimo da resposta e o alvo do pedido, para a
 * linha do mínimo (linhaDoMinimo) no lugar de LINHA_NAO_ENCURTOU_SEGURO.
 */
export function linhasDaMelhoria(
  c: ConferenciaDaMelhoria | null | undefined,
  cortado: boolean,
  noAlvo: boolean | null = null,
  encurtado: boolean | null = null,
  semTempo: boolean | null = null,
  saiu: readonly unknown[] | null = null,
  naoEncurtouSeguro: boolean | null = null,
  pediuEncurtar = true,
  minimoSemTirarAcao: number | null = null,
  alvo: number | null = null,
): string[] {
  return [
    ...linhasDaConferencia(c),
    ...(cortado ? [LINHA_ENCURTADO] : []),
    ...linhasDoEncurtamento({
      noAlvo,
      encurtado,
      semTempo,
      saiu,
      naoEncurtouSeguro,
      pediuEncurtar,
      minimo: minimoSemTirarAcao,
      alvo,
    }),
  ];
}

/**
 * As linhas de apoio do campo e o texto devolvido a que elas se referem (no assunto `campoId`).
 * `alvo` e `noAlvo`: o alvo com que a melhoria foi pedida (o "Encurtar") e se o texto chegou
 * nele; ausentes = sem alvo. As linhas do alvo valem só para esse alvo.
 * `max` (17/11/2026): só na melhoria pedida SEM alvo, o limite do campo com que ela foi pedida;
 * as linhas da trava do pedido longo (travaDoLimite) valem só com esse limite.
 */
export interface LinhasDoCampo {
  linhas: string[];
  devolvido: string | null;
  campoId?: string;
  alvo?: number;
  noAlvo?: boolean;
  max?: number;
}

export const SEM_LINHAS: LinhasDoCampo = { linhas: [], devolvido: null };

/** As linhas que só valem para o alvo com que a melhoria foi pedida. */
const doAlvo = (linha: string) => naoChegou(linha) || ehLinhaDeEncurtado(linha);

/**
 * As linhas da trava do pedido longo (17/11/2026): "Não deu para encurtar sem tirar algo que você
 * escreveu…" e a do mínimo ("…Corte uma ação à mão…"). Sem alvo, elas falam do limite do campo:
 * valem só enquanto ele é o mesmo com que a melhoria foi pedida (a pessoa trocou de modelo e o
 * texto passou a caber, elas somem).
 */
const travaDoLimite = (linha: string) =>
  linha === LINHA_NAO_ENCURTOU_SEGURO || ehLinhaDoMinimo(linha);

/** O alvo como número ou ausente (null e não inteiros contam como sem alvo). */
const umAlvo = (alvo: number | null | undefined): number | undefined =>
  typeof alvo === "number" && Number.isInteger(alvo) ? alvo : undefined;

/** O limite do campo como número ou ausente (null, zero e não inteiros contam como sem limite). */
const umMax = (max: number | null | undefined): number | undefined =>
  typeof max === "number" && Number.isInteger(max) && max > 0 ? max : undefined;

/**
 * As linhas depois de mais um Melhorar. Mudou o texto: as da resposta (nenhuma se ficou o
 * texto da pessoa). Não mudou: ficam as de antes, se ainda valem para este texto e assunto
 * (a do texto encurtado pelo alvo, com ou sem o que saiu, só com o mesmo alvo), e a linha do
 * alvo é a desta resposta (o campo não fica mudo quando o Encurtar não encurta). Com
 * `naoEncurtouSeguro`, só a linha dele no lugar de todas as do alvo. Guarda o alvo com que foi
 * pedida; sem alvo, guarda o `max` do campo com que foi pedida (quando vem), para as linhas da
 * trava do pedido longo (linhasNaTela).
 */
export function linhasDepoisDeMelhorar(
  atual: LinhasDoCampo,
  m: {
    text: string;
    antes: string;
    mantido: boolean;
    conferencia: ConferenciaDaMelhoria | null;
    cortado: boolean;
    noAlvo: boolean | null;
    /** ausente = sem alvo */
    encurtadoPeloAlvo?: boolean | null;
    /** sem alvo, acima do limite: a IA encurtou para caber; ausente = não */
    encurtadoParaCaber?: boolean | null;
    /** com alvo: o servidor ficou sem tempo de pedir para encurtar; ausente = não */
    semTempo?: boolean | null;
    /** encurtado (pelo alvo ou para caber): o que saiu; ausente = nada */
    saiu?: readonly unknown[] | null;
    /** voltou o texto da pessoa porque nenhuma versão servia sem perder algo dela; ausente = não */
    naoEncurtouSeguro?: boolean | null;
    /** junto de `naoEncurtouSeguro`: o tamanho da versão válida mais curta; ausente = não veio */
    minimoSemTirarAcao?: number | null;
    /** o alvo com que a melhoria foi pedida; ausente ou null = sem alvo */
    alvo?: number | null;
    /** o limite do campo com que a melhoria foi pedida; ausente ou null = não se sabe */
    max?: number | null;
  },
  campoId?: string,
): LinhasDoCampo {
  const mudou = m.text !== m.antes;
  const alvo = umAlvo(m.alvo);
  // sem alvo: o limite com que foi pedida (as linhas da trava do pedido longo só valem com ele)
  const max = alvo === undefined ? umMax(m.max) : undefined;
  const seguro = m.naoEncurtouSeguro === true;
  // houve encurtamento pedido: com alvo, ou o servidor mandou `encurtado_para_caber` (sem alvo,
  // acima do limite); senão é o caso comum, e a linha do texto de volta é a do Melhorar
  const pediuEncurtar = alvo !== undefined || typeof m.encurtadoParaCaber === "boolean";
  let linhas: string[];
  if (mudou) {
    linhas = m.mantido
      ? []
      : linhasDaMelhoria(
          m.conferencia,
          m.cortado,
          m.noAlvo,
          m.encurtadoPeloAlvo === true || m.encurtadoParaCaber === true
            ? true
            : (m.encurtadoPeloAlvo ?? null),
          m.semTempo ?? null,
          m.saiu ?? null,
          m.naoEncurtouSeguro ?? null,
          pediuEncurtar,
          m.minimoSemTirarAcao ?? null,
          alvo ?? null,
        );
  } else {
    const valem = atual.devolvido === m.antes && atual.campoId === campoId;
    // Melhorar sem alvo depois de um Encurtar que chegou ao alvo: a linha de conferir continua
    const chegouAntes =
      alvo === undefined && atual.noAlvo === true && umAlvo(atual.alvo) !== undefined;
    const mesmoAlvo = umAlvo(atual.alvo) === alvo || chegouAntes;
    linhas = [
      ...(valem
        ? atual.linhas.filter(
            (l) =>
              !naoChegou(l) &&
              // voltou o texto da pessoa por segurança: a linha dele fica no lugar das do alvo
              (!ehLinhaDeEncurtado(l) || (mesmoAlvo && !seguro)),
          )
        : []),
      ...(m.mantido
        ? []
        : seguro
          ? [linhaDoTextoDeVolta(pediuEncurtar, m.minimoSemTirarAcao, alvo)]
          : m.noAlvo === false
            ? [linhaDoAlvoNaoAlcancado(m.semTempo)]
            : []),
    ];
  }
  // o estado do Encurtar que chegou ao alvo passa adiante num Melhorar sem alvo que não mudou o texto
  const herda =
    !mudou &&
    alvo === undefined &&
    atual.noAlvo === true &&
    umAlvo(atual.alvo) !== undefined &&
    atual.devolvido === m.antes &&
    atual.campoId === campoId;
  return {
    linhas,
    devolvido: m.text,
    campoId,
    ...(herda ? { alvo: atual.alvo, noAlvo: true } : {}),
    ...(alvo === undefined ? {} : { alvo }),
    ...(alvo !== undefined && typeof m.noAlvo === "boolean" ? { noAlvo: m.noAlvo } : {}),
    ...(max === undefined ? {} : { max }),
  };
}

/**
 * As linhas que a tela mostra agora: só enquanto o campo tem o texto devolvido, no mesmo
 * assunto. Com "Voltar ao meu texto" na tela, todas; sem ele (o texto voltou igual), só a
 * linha do alvo, para o campo dizer que não deu para encurtar.
 *
 * `alvo` é o alvo de agora no campo. As linhas do alvo só aparecem enquanto ele é o mesmo
 * com que a melhoria foi pedida: mudou ou sumiu (a pessoa mexeu na cena), elas somem. Uma
 * exceção: o Encurtar chegou ao alvo, o texto saiu de "acima" e a tela tirou o alvo; aí a
 * linha do texto encurtado (a do que saiu, ou a de conferir) fica (o texto ainda é o encurtado).
 * Melhoria pedida sem alvo (o encurtamento para caber, 17/11/2026): as linhas dela seguem as
 * regras das linhas comuns (somem ao editar e ao trocar o `campoId`), qualquer que seja o alvo
 * de agora.
 *
 * `max` é o limite de agora do campo. As linhas da trava do pedido longo (travaDoLimite: "Não deu
 * para encurtar sem tirar algo…" e a do mínimo) de uma melhoria pedida sem alvo só aparecem
 * enquanto ele é o mesmo com que ela foi pedida (`estado.max`): a pessoa trocou de modelo e o
 * limite mudou, elas somem; voltou ao mesmo limite, reaparecem. Sem `estado.max` (pedida com
 * alvo, ou sem limite conhecido), nada muda.
 */
export function linhasNaTela(
  estado: LinhasDoCampo,
  valor: string,
  campoId: string | undefined,
  comVolta: boolean,
  alvo?: number | null,
  max?: number | null,
): string[] {
  if (estado.devolvido !== valor || estado.campoId !== campoId) return [];
  const agora = umAlvo(alvo);
  const pedido = umAlvo(estado.alvo);
  const valeNoAlvo = (linha: string) =>
    pedido === undefined ||
    pedido === agora ||
    (ehLinhaDeEncurtado(linha) && agora === undefined && estado.noAlvo === true);
  const valeNoMax = (linha: string) =>
    !travaDoLimite(linha) || estado.max === undefined || estado.max === umMax(max);
  const linhas = estado.linhas.filter((l) => (!doAlvo(l) || valeNoAlvo(l)) && valeNoMax(l));
  return comVolta ? linhas : linhas.filter(naoChegou);
}

/**
 * O ponto de volta do campo depois do "Melhorar prompt": o PRIMEIRO texto da pessoa e o
 * texto que a IA devolveu, no assunto do campo (`campoId`: o vídeo, a cena).
 */
export interface VoltaDoTexto {
  original: string;
  devolvido: string;
  campoId?: string;
}

/**
 * O ponto de volta depois de mais um Melhorar. Mudou o texto: o ponto de volta é o
 * primeiro texto da pessoa (um segundo Melhorar sem edição dela não o troca). Não mudou:
 * fica o de antes, se ainda vale.
 */
export function voltaDepoisDeMelhorar(
  atual: VoltaDoTexto | null,
  antes: string,
  devolvido: string,
  campoId?: string,
): VoltaDoTexto | null {
  const continua = atual !== null && atual.devolvido === antes && atual.campoId === campoId;
  if (devolvido === antes) return continua ? atual : null;
  return { original: continua ? atual.original : antes, devolvido, campoId };
}

/**
 * O maior texto que o "Melhorar prompt" aceita (PROMPT_MAX_CHARS do prompt-assist no
 * servidor): acima disto ele recusa ("Texto longo demais para melhorar.").
 */
export const MELHORAR_MAX = 6000;

/** "Voltar ao meu texto" aparece enquanto o campo tem o texto devolvido, no mesmo assunto. */
export function voltaVisivel(
  volta: VoltaDoTexto | null,
  valor: string,
  campoId?: string,
): volta is VoltaDoTexto {
  return (
    volta !== null &&
    volta.campoId === campoId &&
    volta.devolvido === valor &&
    volta.original !== valor
  );
}

// ---------------------------------------------------------------------------
// "Escrever a cena" (Lote 2, 18/11/2026): na cena da linha do tempo, o botão do campo monta a
// cena a partir da ideia da pessoa, pelo guia do modelo, e o servidor diz o que a IA sugeriu
// além da ideia (`acrescentado`). O texto entra no próprio campo, para a pessoa conferir e mudar.
// ---------------------------------------------------------------------------

/** Até quantos itens do `acrescentado` a tela lê (ACRESCENTADO_MAX_ITENS do servidor). */
export const ACRESCENTADO_MAX = 6;

/**
 * O `acrescentado` da resposta: só textos não vazios, até ACRESCENTADO_MAX. null quando não vem
 * (fora da cena, ou servidor antigo).
 */
export function lerAcrescentado(bruto: unknown): string[] | null {
  if (!Array.isArray(bruto)) return null;
  return listaDeTextos(bruto).slice(0, ACRESCENTADO_MAX);
}

/** A linha da sugestão sem itens. */
export const LINHA_SUGESTAO_SEM_ITENS = "Sugestão da IA: confira e mude aqui mesmo.";

/**
 * A linha sob o campo depois do "Escrever a cena": o que a IA sugeriu além da ideia, para a pessoa
 * conferir e mudar no próprio campo ("…: câmera aproximando devagar e luz quente da manhã.");
 * sem itens, LINHA_SUGESTAO_SEM_ITENS.
 */
export function linhaDaSugestao(acrescentado: readonly string[] | null | undefined): string {
  const itens = (acrescentado ?? []).map((i) => i.trim()).filter(Boolean);
  if (!itens.length) return LINHA_SUGESTAO_SEM_ITENS;
  return `Sugestão da IA, para você conferir e mudar aqui mesmo: ${listaCurta(itens, ACRESCENTADO_MAX)}.`;
}

/**
 * A linha de quando a cena foi escrita para um modelo e a pessoa trocou de modelo depois (o guia
 * muda a forma da cena). Sem o nome do modelo de antes, a frase fala só do modelo.
 */
export function linhaDoModeloTrocado(nomeAnterior: string | null | undefined): string {
  const nome = nomeAnterior?.trim();
  return `A cena foi escrita para ${nome ? `o ${nome}` : "outro modelo"}. Clique em Escrever a cena para escrever de novo.`;
}

/** O status enquanto a cena é escrita (a espera passa de 2 s). */
export function statusDoEscreverACena(nomeDoModelo: string | null | undefined): string {
  const nome = nomeDoModelo?.trim();
  return `Montando a cena a partir da sua ideia, pelo guia do ${nome || "modelo de vídeo"}. Leva alguns segundos.`;
}

/**
 * O que o campo guarda depois do "Escrever a cena": o texto devolvido, no assunto do campo, o que
 * a IA acrescentou e para qual modelo a cena foi escrita.
 */
export interface CenaEscrita {
  devolvido: string;
  campoId?: string;
  acrescentado: string[];
  modelo: string | null;
  modeloNome: string | null;
}

/**
 * A cena escrita depois de uma resposta: só quando a IA de fato montou a cena (o servidor devolveu
 * `acrescentado`, mesmo vazio), o texto mudou e não voltou o texto da pessoa por segurança; senão,
 * null (as linhas da sugestão somem). O "Encurtar a cena" (com alvo, ou o texto acima do limite) e
 * a função antiga não devolvem `acrescentado`: encurtar não é escrever, e a tela não diz que foi.
 */
export function cenaEscritaDepois(
  m: {
    text: string;
    antes: string;
    acrescentado: string[] | null;
    naoEncurtouSeguro: boolean | null;
    alvo?: number | null;
    encurtadoParaCaber?: boolean | null;
  },
  modelo: { id: string | null; nome: string | null },
  campoId?: string,
): CenaEscrita | null {
  if (m.text === m.antes || m.naoEncurtouSeguro === true) return null;
  if (m.acrescentado === null || m.alvo != null || m.encurtadoParaCaber === true) return null;
  return {
    devolvido: m.text,
    campoId,
    acrescentado: m.acrescentado ?? [],
    modelo: modelo.id,
    modeloNome: modelo.nome,
  };
}

/**
 * As linhas da cena escrita que a tela mostra agora: só enquanto o campo tem o texto devolvido, no
 * mesmo assunto (a pessoa editou ou trocou de cena, somem). A da sugestão sempre; com o modelo de
 * agora diferente do da escrita, também a de escrever de novo.
 */
export function linhasDaCenaEscrita(
  escrita: CenaEscrita | null,
  valor: string,
  campoId: string | undefined,
  modeloAgora: string | null | undefined,
): { sugestao: string | null; modeloTrocado: string | null } {
  if (!escrita || escrita.devolvido !== valor || escrita.campoId !== campoId) {
    return { sugestao: null, modeloTrocado: null };
  }
  const trocou = Boolean(escrita.modelo) && (modeloAgora ?? null) !== escrita.modelo;
  return {
    sugestao: linhaDaSugestao(escrita.acrescentado),
    modeloTrocado: trocou ? linhaDoModeloTrocado(escrita.modeloNome) : null,
  };
}
