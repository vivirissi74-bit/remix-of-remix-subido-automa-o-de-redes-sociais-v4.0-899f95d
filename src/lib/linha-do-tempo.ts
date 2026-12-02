// _shared/linha-do-tempo.ts — a lógica pura do vídeo em linha do tempo: o vídeo
// montado cena a cena, cada cena com o próprio modelo, duração, começo e fala.
// Desenho em docs/video-linha-do-tempo-plano.md (seções 3 e 10); orientação do
// lote 1 em docs/video-linha-do-tempo-lote1.md (Parte A). Os textos das travas são
// os do protótipo (docs/prototipos/video-linha-do-tempo.html, `impedimento`).
//
// Dois leitores, um arquivo: o servidor (video-remake confere antes de gastar e
// director-advance anda a cena um passo por vez) e a tela (trava o Gerar com o
// mesmo motivo). Sem rede, sem banco, sem Deno: só importa a ficha do modelo e o
// estilo da referência, que existem dos dois lados.
//
// O mesmo arquivo é copiado em src/lib/linha-do-tempo.ts e um teste confere que as
// duas cópias são iguais. Por isso o estilo é o do Prettier do app (a cópia do
// front passa pelo lint), e não o das vizinhas em _shared.
//
// O formato do vídeo só aparece no tipo `Formato`: nada aqui fixa o vertical.

import { type EstiloDaReferencia, normalizarEstilo, planoDaCena } from "./estilo-da-referencia.ts";
import type { FichaDeVideo, LimitesDeDuracao } from "./fichas-de-video.ts";

export type Formato = "9:16" | "16:9";
export type InicioDaCena = "texto" | "anterior" | "imagem";

/**
 * O papel de uma foto que guia a cena (modelos de referência → vídeo, ex.: Grok R2V). Vai
 * escrito no prompt pela ficha do modelo: o schema não tem campo para o papel.
 */
export type PapelDaReferencia = "pessoa" | "objeto" | "roupa" | "lugar";
export const PAPEIS_DA_REFERENCIA: readonly PapelDaReferencia[] = [
  "pessoa",
  "objeto",
  "roupa",
  "lugar",
];
export const NOME_DO_PAPEL: Readonly<Record<PapelDaReferencia, string>> = {
  pessoa: "Pessoa",
  objeto: "Objeto",
  roupa: "Roupa",
  lugar: "Lugar",
};

/**
 * Uma foto que guia a cena. Pessoa vem sempre de um apresentador cadastrado com a
 * autorização registrada (`avatar_id`, nunca arquivo solto: foto de outra pessoa só com
 * autorização dela); objeto, roupa e lugar vêm de um envio (`path`, no armazenamento das cenas).
 */
export interface ReferenciaDaCena {
  papel: PapelDaReferencia;
  path?: string | null;
  avatar_id?: string | null;
}

/** Frase de quando o apresentador da foto não tem a autorização registrada (tela, servidor e motor). */
export const MSG_SEM_AUTORIZACAO =
  "Foto de pessoa só com a autorização registrada. Registre a autorização na cena ou remova a foto.";

/** O que a linha do catálogo diz da cena além da duração (`video_models.limits`). */
export interface LimitesDaCena {
  /** formatos que o modelo aceita; uma lista de um valor só é o valor fixo do template antigo */
  aspect_ratios?: string[];
  /** fotos que guiam a cena (`reference_urls` no template) */
  max_refs?: number;
  /**
   * os papéis que a tela oferece para cada foto. Ausente = a tela não oferece fotos (o Kling 4.0
   * recebe as do apresentador pelo motor do roteiro, não pela linha do tempo)
   */
  ref_roles?: string[];
}
export type EstadoDaCena =
  | "fila"
  | "narrando"
  | "gerando"
  | "finalizando"
  | "pronta"
  | "falhou"
  | "cancelada"
  | "sugestao";

/**
 * O estilo da referência do vídeo no envio de uma cena (fase 1: só pelo texto): o plano usado,
 * o trecho em inglês que foi depois do texto da pessoa e o que ficou de fora, cada um com o
 * motivo de tela já pronto (`estiloNaCena`, em _shared/prompt-de-cena.ts).
 */
export interface EstiloNoEnvio {
  /** índice (base 0) do plano do estilo da referência que valeu para esta cena */
  plano: number;
  /** o trecho em inglês, exatamente como foi ao modelo; '' = nenhum campo coube */
  trecho: string;
  /** um motivo de tela por campo que ficou de fora */
  fora: string[];
}

export interface EnvioGravado {
  prompt: string;
  negativo: string | null;
  parametros: Record<string, unknown>;
  avisos: string[];
  /** o estilo da referência nesta cena; ausente = o vídeo não tinha referência ao gerar */
  estilo?: EstiloNoEnvio;
}

export interface CenaDaLinha {
  /** 'c1', 'c2'… estável; nomeia os arquivos */
  id: string;
  modelo: { id: string; provedor: "replicate" | "higgsfield" };
  /** o texto da pessoa, inteiro */
  pedido: string;
  /** o que foi ao modelo */
  envio?: EnvioGravado;
  /** duração escolhida */
  seg: number;
  /** '720p'… */
  resolucao: string;
  inicio: InicioDaCena;
  /** imagem enviada ou último quadro da anterior */
  inicio_path?: string | null;
  /** '' = sem narração e sem legenda */
  fala: string;
  /** medido depois do TTS */
  fala_s?: number;
  legenda: boolean;
  pessoas: boolean;
  /** fotos que guiam a cena (só em modelo de referência); refazer herda */
  referencias?: ReferenciaDaCena[];
  /**
   * o plano (índice base 0) do estilo da referência do vídeo (`config.referencia`) que vale
   * para esta cena: o escolhido, senão o padrão pela posição (`planoDaReferencia`); refazer
   * herda. Ausente = o vídeo não tinha referência quando a cena foi pedida (o motor usa o
   * padrão pela posição, como no plano que não é mais do estilo).
   */
  plano_da_referencia?: number;
  estado: EstadoDaCena;
  /** frase para a tela, já humana */
  erro?: string | null;
  /**
   * o que roda no provedor agora: o clipe, a fala no clipe, a legenda, o último quadro
   * da cena anterior ("quadro", antes de gerar uma cena que começa do fim dela), o
   * preparo do vídeo original ("adotar", na cena `tipo: 'original'`) ou a mudança de um
   * detalhe no clipe pronto ("corrigir", na tentativa com `correcao`)
   */
  pendente?: {
    passo: "adotar" | "quadro" | "clipe" | "fala" | "legenda" | "corrigir";
    id: string;
    desde: string;
  } | null;
  /** caminho do mp3 */
  narracao?: string;
  /** caminho do clipe do modelo */
  clipe?: string;
  /** caminho do clipe com a faixa da cena: a fala, ou silêncio quando não há fala */
  com_fala?: string;
  /** clipe com fala, legenda e volume */
  pronta?: string;
  ultimo_quadro?: string;
  /** teto estimado; null = sem estimativa */
  custo_usd?: number | null;
  pedida_em: string;
  pronta_em?: string;
  /** versões anteriores desta posição (para "Voltar para esta"), a mais antiga primeiro */
  versoes?: CenaDaLinha[];
  /**
   * número da tentativa destes arquivos (`caminhos(job, cena, tentativa)`): ausente ou 1 =
   * a pasta da cena; 2 em diante = `…/<cena>/t<n>/`. Refazer nunca sobrescreve a versão
   * anterior.
   */
  tentativa?: number;
  /** a maior tentativa já usada nesta posição (a próxima é esta + 1) */
  tentativas?: number;
  /**
   * cena pronta sendo refeita: a versão que continua no vídeo enquanto a nova não chega
   * (a tela toca esta). Nova pronta: esta vai para `versoes`; nova falhou ou cancelada: a
   * cena volta a ser esta, pronta, com o aviso em `erro`.
   */
  em_uso?: VersaoDaCena | null;
  /** começo "do fim da anterior": o id da cena de onde saiu o quadro (o motor grava ao gerar) */
  inicio_de?: string | null;
  /**
   * 'original' = a cena é o vídeo pronto do fluxo de hoje de onde este vídeo continua
   * (`config.origem`): o motor a prepara (passo `adotar`) e ela nunca é gerada
   */
  tipo?: "original";
  /** não aceita refazer nem trocar de versão (a cena original); mover e apagar pode */
  bloqueada?: boolean;
  /**
   * A cena veio de um vídeo pronto do fluxo de hoje (o Diretor), aberto na linha do tempo
   * ("Editar na linha do tempo"): o vídeo de origem e o número da cena lá. O clipe, a faixa da
   * fala e a narração são os de lá; o motor só faz o acabamento (legenda e tamanho). Falhou
   * no acabamento: "Tentar de novo" volta só ao acabamento, sem gerar o clipe de novo.
   */
  veio_de?: { job_id: string; cena: number } | null;
  /**
   * "Mudar um detalhe": esta versão é a de antes com um detalhe mudado por um modelo de
   * edição de vídeo (scene_v2v), não gerada de novo. Fica na versão (a tela escreve
   * "Detalhe mudado com <nome>").
   */
  correcao?: CorrecaoDaCena | null;
}

/**
 * O pedido de "Mudar um detalhe": o texto da pessoa, o modelo de edição escolhido e o
 * clipe cru que ele edita (`de`: o clipe da versão de antes, sem fala e sem legenda).
 */
export interface CorrecaoDaCena {
  texto: string;
  model_id: string;
  /** o nome do modelo como a tela mostra */
  nome?: string;
  /** o clipe que o modelo edita */
  de: string;
}

/** Uma versão guardada da cena (sem as versões e sem outra em uso dentro dela). */
export type VersaoDaCena = Omit<CenaDaLinha, "versoes" | "em_uso">;

export interface LinhaDoTempo {
  v: 1;
  ordem: string[];
  cenas: Record<string, CenaDaLinha>;
  apagadas?: string[];
  /** onde cada cena apagada estava (índice em `ordem`) e quando saiu: o "Desfazer" volta para lá */
  apagadas_em?: Record<string, { posicao: number; em: string }>;
  /**
   * o arquivo do vídeo e as cenas prontas que ele tem, na ordem; `de: []` = o arquivo
   * ficou velho (uma cena mudou de conteúdo) e o motor junta de novo
   */
  final?: { path: string; de: string[]; em: string } | null;
  /**
   * cada arquivo do vídeo inteiro que já existiu (versões do vídeo, 20/11/2026): as cenas
   * e o arquivo pronto de cada uma, na ordem. Guarda as últimas `MAX_MONTAGENS`; o
   * "Desfazer" e o "Usar esta versão" voltam a uma delas sem juntar de novo.
   */
  montagens?: MontagemDaLinha[];
  /** o maior número de `final-<n>.mp4` já usado: a junção nova nunca grava por cima de uma versão */
  ultimo_final?: number;
  /** a junção das cenas prontas no arquivo do vídeo (o motor escreve; null = nada juntando) */
  juncao?: JuncaoDaLinha | null;
}

/** Um arquivo do vídeo inteiro: `de` = as cenas, `prontas` = o arquivo de cada uma (mesma ordem). */
export interface MontagemDaLinha {
  path: string;
  de: string[];
  prontas: string[];
  em: string;
}

/**
 * Junção em andamento ou que falhou. `pendente` = a junção rodando no provedor (null =
 * ainda não enviada, ou falhou); `de` = as cenas que ela junta; `n` = o número do arquivo
 * (`final-<n>.mp4`, cresce, não sobrescreve); `erro` = frase para a tela ("Juntar de novo").
 */
export interface JuncaoDaLinha {
  pendente: { id: string; desde: string } | null;
  de: string[];
  desde: string;
  n: number;
  erro?: string | null;
}

/** O que a tela e o servidor precisam saber do modelo (vem do catálogo + ficha). */
export interface ModeloDaCena {
  id: string;
  nome: string;
  provedor: "replicate" | "higgsfield";
  /** já no teto do produto (ficha.cortes.geracao_max_s) */
  duracoes: number[];
  /**
   * O máximo de segundos que o catálogo diz que a API do modelo aceita, só quando passa do
   * teto que o produto usa (o maior de `duracoes`): Kling 4.0 e Wan 3 aceitam até 30 s e o
   * produto usa até 15 s. Ausente = o mesmo teto (ou o servidor ainda não manda).
   */
  duracao_max_na_api?: number;
  /** na resolução da cena */
  usd_por_segundo: number | null;
  /** o template tem o campo do quadro (`{{keyframe_url}}`); o Higgsfield, por exceção, não */
  aceita_imagem: boolean;
  /** o campo do quadro não é obrigatório (`required_inputs`) */
  aceita_so_texto: boolean;
  aceita_pessoas: boolean;
  /**
   * fotos que guiam a cena, pela linha do catálogo (`{{reference_urls}}` no template, `max_refs`,
   * `ref_roles`); ausente = o modelo não recebe fotos da tela. `obrigatoria`: o campo é exigido.
   */
  referencias?: { max: number; papeis: PapelDaReferencia[]; obrigatoria: boolean };
  /** formatos do vídeo que o modelo aceita; ausente = não diz (todos) */
  formatos?: Formato[];
  conectado: boolean;
  /** motivo de tela quando o modelo não serve à linha do tempo agora (vale antes de tudo) */
  indisponivel?: string;
  /**
   * Caracteres do pedido que cabem no prompt do modelo sem corte, no formato do vídeo:
   * `texto` = cena só do texto; `imagem` = de um quadro ou do fim da anterior. O servidor
   * mede no adaptador (`limiteDoPedido`) e sempre manda; ausente = sem conferência.
   */
  limite_do_pedido?: { texto: number; imagem: number };
  /**
   * A faixa em que o modelo rende melhor, em caracteres do pedido, por começo (como
   * `limite_do_pedido`) e por quem está na cena (`CasoDaCena`: o adaptador acrescenta
   * outras linhas com gente e com fala narrada); null = sem fonte para esse começo. Só
   * informa: não trava nada. O servidor converte a faixa da ficha (`faixasDoPedido`);
   * ausente = nenhum dos dois tem.
   */
  faixa_ideal?: { texto: VariantesDaFaixa | null; imagem: VariantesDaFaixa | null };
}

/** A faixa ideal do pedido como a tela mostra (sem a fonte, que é registro interno). */
export interface FaixaDaTela {
  min: number;
  max: number;
  certeza: "alta" | "media" | "baixa";
  /** frase de tela para quando passa do max (só quando o fabricante diz o que acontece) */
  aviso_acima?: string;
}

/**
 * Quem está na cena, para a faixa: ninguém (`sem_pessoa`), gente sem fala narrada
 * (`pessoa`) ou gente de boca fechada sob a fala (`calado`).
 */
export type CasoDaCena = "sem_pessoa" | "pessoa" | "calado";

/** O caso da cena pelo que a tela sabe: há gente em cena e há fala. */
export function casoDaCena(cena: { pessoas: boolean; temFala: boolean }): CasoDaCena {
  if (!cena.pessoas) return "sem_pessoa";
  return cena.temFala ? "calado" : "pessoa";
}

/** O contexto do adaptador em cada caso (`calado` e `comPessoa` de `acrescimoDoEnvio`). */
export const CONTEXTO_DO_CASO: Readonly<
  Record<CasoDaCena, { readonly calado: boolean; readonly comPessoa: boolean }>
> = {
  sem_pessoa: { calado: false, comPessoa: false },
  pessoa: { calado: false, comPessoa: true },
  calado: { calado: true, comPessoa: true },
};

/**
 * A faixa de um começo nos três casos da cena (a conta segue a cena); cada caso pode ser
 * null (o desconto comeu a faixa). A certeza e o aviso são da ficha, iguais nos três.
 */
export interface VariantesDaFaixa {
  certeza: FaixaDaTela["certeza"];
  aviso_acima?: string;
  sem_pessoa: { min: number; max: number } | null;
  pessoa: { min: number; max: number } | null;
  calado: { min: number; max: number } | null;
}

export interface PedidoDeCena {
  modelo_id: string;
  pedido: string;
  seg: number;
  resolucao: string;
  inicio: InicioDaCena;
  inicio_path?: string | null;
  imagem_formato?: Formato | null;
  fala: string;
  legenda: boolean;
  pessoas: boolean;
  /** fotos que guiam a cena; ausente ou vazia = nenhuma */
  referencias?: ReferenciaDaCena[];
  /**
   * o plano escolhido do estilo da referência do vídeo (índice base 0); fora dos planos do
   * estilo, ou ausente, vale o padrão (`planoDaReferencia`). O servidor confere e grava na cena.
   */
  plano_da_referencia?: number;
}

export interface Impedimento {
  codigo: string;
  motivo: string;
  conserto?: { rotulo: string; muda: Partial<PedidoDeCena> };
}

/**
 * O que o construtor lê da linha do catálogo (`video_models`). É um recorte de
 * `VideoModelEntry` (_shared/video-catalog.ts), que não pode ser importado daqui:
 * aquele arquivo puxa o cliente do Supabase. O teste Deno passa um
 * `VideoModelEntry` de verdade para provar que os dois tipos casam.
 */
export interface ModeloDoCatalogo {
  model_id: string;
  label?: string | null;
  provider: string;
  cost: { unit: string; usd: number; by_resolution?: Record<string, number> };
  limits: LimitesDeDuracao & LimitesDaCena;
  /** o template de entrada: diz se o modelo recebe o quadro e as fotos; ausente = não diz */
  input_template?: Record<string, unknown> | null;
  /** o `required` do schema real */
  required_inputs?: string[] | null;
}

/** O passo que falta numa cena (quem anda é o director-advance, um por chamada). */
export type PassoDaCena =
  | "adotar"
  | "narrar"
  | "gerar"
  | "corrigir"
  | "juntar_fala"
  | "legendar"
  | "concluir";

/** Arquivos de uma cena no armazenamento, no mesmo prefixo do resto do motor. */
export interface CaminhosDaCena {
  narracao: string;
  clipe: string;
  comFala: string;
  legenda: string;
  pronta: string;
  ultimoQuadro: string;
}

/**
 * Durações oferecidas quando o catálogo dá só um mínimo, sem máximo conhecido
 * (sem duration_max nem max_duration_s): sem saber até onde o modelo vai, a tela
 * oferece só estas, cortadas no teto da ficha. Com faixa, todo segundo inteiro dela.
 */
export const DURACOES_PADRAO: readonly number[] = [3, 4, 5, 6, 8, 10, 12, 15];

/**
 * Limites do vídeo em linha do tempo (lote 2). Cenas: as da linha (menos sugestão);
 * segundos: as prontas e as que andam (a que falhou ou foi cancelada não entra no vídeo).
 */
export const LIMITES_DA_LINHA = { cenas: 10, segundos: 90 } as const;

/**
 * O tamanho do arquivo de cada cena e do vídeo inteiro, por formato e resolução do vídeo:
 * toda cena é reencodada nele no passo final, para a junção não quebrar nem sair torta
 * (cada modelo devolve tamanho e taxa de quadros próprios).
 */
export const TAMANHO_DO_VIDEO: Record<
  Formato,
  Record<"720p" | "1080p", { w: number; h: number }>
> = {
  "9:16": { "720p": { w: 720, h: 1280 }, "1080p": { w: 1080, h: 1920 } },
  "16:9": { "720p": { w: 1280, h: 720 }, "1080p": { w: 1920, h: 1080 } },
};

/**
 * As duas exceções do lote 1 na escolha do modelo, cada uma com o motivo. O resto
 * vem do catálogo e da ficha: no lote 0 todos os modelos de cena aceitaram cena só
 * do texto (só o prompt é obrigatório nos schemas).
 */
export const EXCECOES_DOS_MODELOS: {
  /** model_id → motivo: recusa cena com gente */
  readonly recusam_pessoas: Readonly<Record<string, string>>;
  /** provedor → motivo: não começa de um quadro */
  readonly sem_primeiro_quadro: Readonly<Record<string, string>>;
} = {
  recusam_pessoas: {
    "bytedance/seedance-2.0": "Recusa rosto de pessoa real (aviso da ficha do Seedance 2.0).",
  },
  sem_primeiro_quadro: {
    higgsfield: "Sem campo de primeiro quadro: a imagem enviada vira só referência.",
  },
};

const NOME_DO_FORMATO: Record<Formato, string> = { "9:16": "vertical", "16:9": "horizontal" };
const NOME_DO_PROVEDOR: Record<ModeloDaCena["provedor"], string> = {
  replicate: "Replicate",
  higgsfield: "Higgsfield",
};

const temFala = (fala: string | null | undefined) => (fala ?? "").trim().length > 0;
const letras = (texto: string | null | undefined) => ((texto ?? "").match(/\p{L}/gu) ?? []).length;
const quatroCasas = (v: number) => Math.round(v * 10000) / 10000;

/** Contagem para a tela, com ponto no milhar: 1234 → "1.234". */
export function comMilhar(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Segundos para a tela: inteiro como está; medido (6,04) com uma casa e vírgula. */
function emSegundos(s: number): string {
  return Number.isInteger(s) ? String(s) : s.toFixed(1).replace(".", ",");
}

/** As durações que o modelo faz, como a pessoa lê: "só 5 s" · "4, 6 ou 8 s". */
export function faixaDeDuracoes(duracoes: readonly number[]): string {
  const lista = [...duracoes].sort((a, b) => a - b);
  if (lista.length === 0) return "";
  if (lista.length === 1) return `só ${lista[0]} s`;
  // muitas opções seguidas: a faixa diz mais que a lista ("3 a 15 s")
  if (lista.length > 4) return `${lista[0]} a ${lista[lista.length - 1]} s`;
  return `${lista.slice(0, -1).join(", ")} ou ${lista[lista.length - 1]} s`;
}

/** Estimativa para a tela: palavras ÷ 2,2, para cima, mínimo 2; 0 sem texto. */
export function segundosDaFala(texto: string): number {
  const limpo = (texto ?? "").trim();
  if (!limpo) return 0;
  return Math.max(2, Math.ceil(limpo.split(/\s+/).length / 2.2));
}

/**
 * O mínimo de segundos quando o catálogo não diz (`duration_min` ausente): o mesmo que o
 * motor usa ao enviar (`resolveDuration` em video-catalog.ts), para a tela não oferecer 1 s
 * que o motor geraria com 4 s.
 */
export const DURACAO_MIN_SEM_CATALOGO = 4;

/**
 * Durações que a tela oferece e que o servidor aceita:
 * - `limits.durations` (durações fixas): a lista, cortada no teto da ficha;
 * - faixa contínua (duration_min..duration_max; sem duration_max, `max_duration_s`, como
 *   em `fichaDe`): todo segundo inteiro de `ceil(duration_min ?? 4)` até
 *   `floor(min(máximo, teto da ficha))` (Samuel, 18/11: duração aberta no limite do modelo);
 * - sem máximo conhecido: as padrões a partir do mínimo, cortadas no teto.
 * Sem `duration_min`, o mínimo é `DURACAO_MIN_SEM_CATALOGO` (o do motor).
 * Nunca vazia: sem nenhuma que caiba, a mais próxima do teto que o modelo aceita.
 *
 * `comImagem` não muda o resultado no lote 1: o catálogo já traz a lista que vale
 * com imagem (Luma: com foto só 5 s; sem foto faria 10, mas o template fixa 5).
 * Quando o catálogo tiver lista própria para a cena só do texto, ela entra aqui.
 */
export function duracoesPossiveis(
  limits: LimitesDeDuracao | null | undefined,
  tetoDaFicha: number,
  comImagem: boolean,
): number[] {
  const l = limits ?? {};
  const teto = Number.isFinite(tetoDaFicha) && tetoDaFicha > 0 ? tetoDaFicha : Infinity;
  const positivo = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v) && v > 0;
  const fechada = (Array.isArray(l.durations) ? l.durations : []).filter(positivo);
  if (fechada.length) {
    const lista = [...new Set(fechada)].filter((s) => s <= teto).sort((a, b) => a - b);
    if (lista.length) return lista;
    return [Math.max(Math.min(...fechada), Math.min(Math.max(...fechada), teto))];
  }
  const min = positivo(l.duration_min) ? l.duration_min : DURACAO_MIN_SEM_CATALOGO;
  const maxDoModelo = positivo(l.duration_max)
    ? l.duration_max
    : positivo(l.max_duration_s)
      ? l.max_duration_s
      : null;
  if (maxDoModelo != null) {
    // faixa contínua: todo segundo inteiro entre o mínimo e o menor dos dois tetos
    const de = Math.max(1, Math.ceil(min));
    const ate = Math.floor(Math.min(maxDoModelo, teto));
    if (ate >= de) return Array.from({ length: ate - de + 1 }, (_, i) => de + i);
    return [Math.max(min, Math.min(maxDoModelo, teto))];
  }
  // sem máximo conhecido: só as padrões, que todo modelo de faixa faz
  const lista = DURACOES_PADRAO.filter((s) => s >= min && s <= teto);
  if (lista.length) return lista;
  return [Math.max(min, Number.isFinite(teto) ? teto : min)];
}

/**
 * O máximo de segundos que o catálogo diz que o modelo aceita (o maior de `durations`; sem
 * lista, `duration_max`, senão `max_duration_s`); null = o catálogo não diz.
 */
export function duracaoMaxDoCatalogo(limits: LimitesDeDuracao | null | undefined): number | null {
  const l = limits ?? {};
  const positivo = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v) && v > 0;
  const fechada = (Array.isArray(l.durations) ? l.durations : []).filter(positivo);
  if (fechada.length) return Math.max(...fechada);
  if (positivo(l.duration_max)) return l.duration_max;
  if (positivo(l.max_duration_s)) return l.max_duration_s;
  return null;
}

/** Preço por segundo na resolução da cena; outro jeito de cobrar = sem estimativa. */
function precoPorSegundo(
  cost: ModeloDoCatalogo["cost"] | null | undefined,
  resolucao: string,
): number | null {
  if (!cost || cost.unit !== "per_second") return null;
  const v = cost.by_resolution?.[resolucao] ?? cost.usd;
  // preço zero ou ausente não é preço: a tela mostra "sem estimativa", nunca US$ 0
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Só os campos de tela da faixa, copiados um a um: um objeto maior (a faixa da ficha, com
 * a fonte) nunca leva a fonte junto para a resposta.
 */
function faixaNaTela(faixa: VariantesDaFaixa | null | undefined): VariantesDaFaixa | null {
  if (!faixa) return null;
  const par = (f: { min: number; max: number } | null | undefined) =>
    f ? { min: f.min, max: f.max } : null;
  return {
    certeza: faixa.certeza,
    ...(faixa.aviso_acima ? { aviso_acima: faixa.aviso_acima } : {}),
    sem_pessoa: par(faixa.sem_pessoa),
    pessoa: par(faixa.pessoa),
    calado: par(faixa.calado),
  };
}

/** Os campos do template que levam a variável (`"{{v}}"`, `{"$list":"v"}`, `{"$when":"v",…}`). */
export function camposQueCitam(
  template: Record<string, unknown> | null | undefined,
  variavel: string,
): string[] {
  if (!template) return [];
  return Object.entries(template)
    .filter(([, v]) => {
      const texto = JSON.stringify(v) ?? "";
      return texto.includes(`{{${variavel}}}`) || texto.includes(`"${variavel}"`);
    })
    .map(([campo]) => campo);
}

/**
 * O que a cena aceita, lido da linha do catálogo: o quadro (o template tem `{{keyframe_url}}`),
 * a cena só do texto (o campo do quadro não está em `required_inputs`), as fotos que guiam a
 * cena (`"reference_images":"{{reference_urls}}"` com `max_refs` e `ref_roles`) e os formatos
 * (`aspect_ratios`). A
 * linha sem template, ou com template vazio (o Cinema Studio, montado no código), segue as
 * exceções de sempre.
 */
export function camposDaLinha(
  entry: Pick<ModeloDoCatalogo, "input_template" | "required_inputs" | "limits">,
  provedor: ModeloDaCena["provedor"],
): Pick<ModeloDaCena, "aceita_imagem" | "aceita_so_texto" | "referencias" | "formatos"> {
  // template vazio é o mesmo que sem template: o catálogo não diz, valem as exceções de sempre
  const template =
    entry.input_template && Object.keys(entry.input_template).length ? entry.input_template : null;
  const exigidos = new Set(entry.required_inputs ?? []);
  const doQuadro = camposQueCitam(template, "keyframe_url");
  // só a forma que o motor manda (inputDaCena: `"reference_images":"{{reference_urls}}"`):
  // outra forma mostraria fotos que nunca chegariam ao modelo
  const dasFotos = template?.reference_images === "{{reference_urls}}" ? ["reference_images"] : [];
  const limits = entry.limits ?? {};
  const maxRefs =
    typeof limits.max_refs === "number" && limits.max_refs > 0 ? Math.floor(limits.max_refs) : 0;
  const papeis = PAPEIS_DA_REFERENCIA.filter((p) => (limits.ref_roles ?? []).includes(p));
  // uma lista de um valor só é o valor que o template antigo fixava ("9:16"), não o limite:
  // o motor troca o aspect_ratio pelo formato do vídeo (inputDaCena) e o modelo aceita
  const lista = Array.isArray(limits.aspect_ratios) ? limits.aspect_ratios : [];
  const formatos = (["9:16", "16:9"] as const).filter((f) => lista.includes(f));
  return {
    aceita_imagem:
      !Object.hasOwn(EXCECOES_DOS_MODELOS.sem_primeiro_quadro, provedor) &&
      (template == null || doQuadro.length > 0),
    aceita_so_texto: !doQuadro.some((c) => exigidos.has(c)),
    ...(dasFotos.length && maxRefs > 0 && papeis.length
      ? {
          referencias: {
            max: maxRefs,
            papeis: [...papeis],
            obrigatoria: dasFotos.some((c) => exigidos.has(c)),
          },
        }
      : {}),
    ...(lista.length > 1 ? { formatos: [...formatos] } : {}),
  };
}

/**
 * O modelo como a cena precisa dele, montado da linha do catálogo e da ficha
 * (`fichaDe(model_id, limits)`, que já corta o teto pelo catálogo). As durações
 * são as que valem para os dois começos (com imagem é a lista mais curta).
 */
export function modeloDaCena(
  entry: ModeloDoCatalogo,
  ficha: FichaDeVideo,
  extras: {
    resolucao: string;
    conectado: boolean;
    indisponivel?: string;
    limite_do_pedido?: { texto: number; imagem: number };
    faixa_ideal?: { texto: VariantesDaFaixa | null; imagem: VariantesDaFaixa | null };
  },
): ModeloDaCena {
  const provedor: ModeloDaCena["provedor"] =
    entry.provider === "higgsfield" ? "higgsfield" : "replicate";
  const nome =
    entry.label?.trim() || (ficha.ids.includes(entry.model_id) ? ficha.nome : entry.model_id);
  const duracoes = duracoesPossiveis(entry.limits, ficha.cortes.geracao_max_s, true);
  // a API aceita mais do que o produto usa: a tela diz os dois números
  const naApi = duracaoMaxDoCatalogo(entry.limits);
  return {
    id: entry.model_id,
    nome,
    provedor,
    duracoes,
    ...(naApi != null && naApi > Math.max(...duracoes) ? { duracao_max_na_api: naApi } : {}),
    usd_por_segundo: precoPorSegundo(entry.cost, extras.resolucao),
    ...camposDaLinha(entry, provedor),
    aceita_pessoas: !Object.hasOwn(EXCECOES_DOS_MODELOS.recusam_pessoas, entry.model_id),
    conectado: extras.conectado,
    ...(extras.indisponivel ? { indisponivel: extras.indisponivel } : {}),
    ...(extras.limite_do_pedido ? { limite_do_pedido: { ...extras.limite_do_pedido } } : {}),
    ...(extras.faixa_ideal && (extras.faixa_ideal.texto || extras.faixa_ideal.imagem)
      ? {
          faixa_ideal: {
            texto: faixaNaTela(extras.faixa_ideal.texto),
            imagem: faixaNaTela(extras.faixa_ideal.imagem),
          },
        }
      : {}),
  };
}

/**
 * Por que a cena não pode ser gerada com este modelo, e o que mudar para poder;
 * null = pode gerar. Devolve só a primeira razão, nesta ordem (a tela e o
 * servidor conferem igual). Códigos: indisponivel, sem_conexao, pedido_vazio,
 * pedido_longo, formato_nao_aceito, nao_comeca_de_quadro, precisa_de_quadro,
 * sem_cena_anterior, imagem_no_formato_errado, recusa_pessoas, as de `travaDasFotos`
 * (nao_recebe_fotos, fotos_demais, papel_nao_aceito, foto_sem_origem, sem_fotos),
 * fala_maior_que_o_modelo, duracao_nao_aceita, fala_maior_que_a_cena.
 *
 * O motivo vem sem o nome do modelo (a tela escreve "Veo 3.1: …"), menos o de
 * `pedido_longo`, que diz quanto o modelo aceita e não tem conserto: a tela oferece os
 * dela (encurtar, trocar o modelo ou o começo). Sem conexão não
 * tem conserto: conectar não muda o pedido, e a tela leva a Ajustes pelo código.
 * `ctx.fala_s` é a fala medida depois do TTS; sem ela, a estimativa.
 */
export function impedimento(
  pedido: PedidoDeCena,
  modelo: ModeloDaCena,
  ctx: { formato: Formato; numero: number; fala_s?: number },
): Impedimento | null {
  // o modelo não serve à linha do tempo agora (ex.: fora do lote): nada no pedido conserta
  if (modelo.indisponivel) return { codigo: "indisponivel", motivo: modelo.indisponivel };
  if (!modelo.conectado) {
    return {
      codigo: "sem_conexao",
      motivo: `Precisa da sua conta do ${NOME_DO_PROVEDOR[modelo.provedor] ?? modelo.provedor}.`,
    };
  }
  if (letras(pedido.pedido) < 3) {
    return { codigo: "pedido_vazio", motivo: "Descreva o que acontece nesta cena." };
  }
  // o que cabe no prompt do modelo para este começo (o resto ele cortaria no fim); conta
  // como o contador da tela, sem espaço nas pontas (o adaptador também tira)
  const limite = modelo.limite_do_pedido?.[pedido.inicio === "texto" ? "texto" : "imagem"];
  const tamanho = pedido.pedido.trim().length;
  if (limite != null && tamanho > limite) {
    return {
      codigo: "pedido_longo",
      motivo:
        `O pedido tem ${comMilhar(tamanho)} caracteres e o ${modelo.nome} ` +
        `aceita até ${comMilhar(limite)} nesta cena.`,
    };
  }
  if (modelo.formatos && !modelo.formatos.includes(ctx.formato)) {
    return {
      codigo: "formato_nao_aceito",
      motivo: `Não faz vídeo ${NOME_DO_FORMATO[ctx.formato]}. Escolha outro modelo para esta cena.`,
    };
  }
  if (pedido.inicio !== "texto" && !modelo.aceita_imagem) {
    return {
      codigo: "nao_comeca_de_quadro",
      motivo: modelo.referencias
        ? "Não começa de um quadro: faz a cena do texto, guiada pelas fotos."
        : "Não começa de um quadro: faz a cena só do texto.",
      conserto: { rotulo: "Usar só do texto", muda: { inicio: "texto" } },
    };
  }
  if (pedido.inicio === "texto" && !modelo.aceita_so_texto) {
    return {
      codigo: "precisa_de_quadro",
      motivo: "Precisa de um quadro para começar.",
      // na primeira cena não há anterior: a saída é começar de uma imagem
      conserto:
        ctx.numero > 1
          ? {
              rotulo: `Começar do fim da cena ${ctx.numero - 1}`,
              muda: { inicio: "anterior" as const },
            }
          : { rotulo: "Começar de uma imagem", muda: { inicio: "imagem" as const } },
    };
  }
  if (pedido.inicio === "anterior" && ctx.numero <= 1) {
    return {
      codigo: "sem_cena_anterior",
      motivo: "A primeira cena não tem cena anterior para continuar.",
      conserto: { rotulo: "Usar só do texto", muda: { inicio: "texto" } },
    };
  }
  if (
    pedido.inicio === "imagem" &&
    pedido.imagem_formato &&
    pedido.imagem_formato !== ctx.formato
  ) {
    return {
      codigo: "imagem_no_formato_errado",
      motivo:
        `A imagem enviada é ${NOME_DO_FORMATO[pedido.imagem_formato]} e este vídeo é ` +
        `${NOME_DO_FORMATO[ctx.formato]}. A cena sairia no formato errado.`,
      conserto: { rotulo: "Usar só do texto", muda: { inicio: "texto" } },
    };
  }
  const fotos = pedido.referencias ?? [];
  if ((pedido.pessoas || fotos.some((r) => r.papel === "pessoa")) && !modelo.aceita_pessoas) {
    return {
      codigo: "recusa_pessoas",
      motivo: "Recusa cena com rosto de pessoa. Serve para cena só de produto ou cenário.",
    };
  }
  const trava = travaDasFotos(fotos, modelo.referencias);
  if (trava) return trava;
  const duracoes = [...modelo.duracoes].sort((a, b) => a - b);
  const maior = duracoes.length ? duracoes[duracoes.length - 1] : null;
  const fs = temFala(pedido.fala) ? (ctx.fala_s ?? segundosDaFala(pedido.fala)) : 0;
  if (maior != null && fs > maior) {
    return {
      codigo: "fala_maior_que_o_modelo",
      motivo: `A fala tem cerca de ${emSegundos(fs)} s e ele faz no máximo ${emSegundos(maior)} s por cena.`,
    };
  }
  if (!duracoes.includes(pedido.seg)) {
    const perto = duracoes.find((s) => s >= Math.max(pedido.seg, fs)) ?? maior;
    return {
      codigo: "duracao_nao_aceita",
      motivo: `Não faz ${emSegundos(pedido.seg)} s: ${faixaDeDuracoes(duracoes)}.`,
      ...(perto != null
        ? { conserto: { rotulo: `Usar com ${perto} s`, muda: { seg: perto } } }
        : {}),
    };
  }
  // a fala cabe na maior duração (conferido acima): sempre há uma que serve
  const cabe = duracoes.find((s) => s >= fs);
  if (fs > pedido.seg && cabe != null) {
    return {
      codigo: "fala_maior_que_a_cena",
      motivo: `A fala tem cerca de ${emSegundos(fs)} s e a cena tem ${emSegundos(pedido.seg)} s.`,
      conserto: { rotulo: `Aumentar a cena para ${cabe} s`, muda: { seg: cabe } },
    };
  }
  return null;
}

/**
 * As fotos que guiam a cena contra o que o modelo recebe (a tela e o servidor conferem igual):
 * modelo sem fotos, fotos demais, papel que ele não recebe, foto sem origem e fotos exigidas.
 */
export function travaDasFotos(
  fotos: readonly ReferenciaDaCena[],
  aceita: ModeloDaCena["referencias"],
): Impedimento | null {
  if (!aceita) {
    if (!fotos.length) return null;
    return {
      codigo: "nao_recebe_fotos",
      motivo: "Não recebe fotos que guiam a cena.",
      conserto: { rotulo: "Tirar as fotos", muda: { referencias: [] } },
    };
  }
  if (fotos.length > aceita.max) {
    return {
      codigo: "fotos_demais",
      motivo: `Recebe até ${aceita.max} fotos e a cena tem ${fotos.length}.`,
      conserto: {
        rotulo: `Ficar com as ${aceita.max} primeiras`,
        muda: { referencias: fotos.slice(0, aceita.max) },
      },
    };
  }
  const fora = fotos.find((r) => !aceita.papeis.includes(r.papel));
  if (fora) {
    return {
      codigo: "papel_nao_aceito",
      motivo: `Não recebe foto de ${(NOME_DO_PAPEL[fora.papel] ?? String(fora.papel)).toLowerCase()}.`,
      conserto: {
        rotulo: "Remover esta foto",
        muda: { referencias: fotos.filter((r) => aceita.papeis.includes(r.papel)) },
      },
    };
  }
  if (fotos.some((r) => (r.papel === "pessoa" ? !r.avatar_id : !r.path))) {
    return {
      codigo: "foto_sem_origem",
      motivo: "Uma das fotos ficou sem arquivo. Escolha de novo ou remova a foto.",
    };
  }
  if (aceita.obrigatoria && !fotos.length) {
    return { codigo: "sem_fotos", motivo: "Precisa de pelo menos uma foto que guie a cena." };
  }
  return null;
}

/** Custo da cena: preço por segundo × segundos, 4 casas; null sem preço. */
export function custoDaCena(
  modelo: Pick<ModeloDaCena, "usd_por_segundo">,
  seg: number,
): number | null {
  const usd = modelo.usd_por_segundo;
  if (usd == null || !Number.isFinite(usd) || !Number.isFinite(seg)) return null;
  return quatroCasas(usd * seg);
}

/** Linha do tempo sem cenas. */
export function novaLinha(): LinhaDoTempo {
  return { v: 1, ordem: [], cenas: {} };
}

/** Id da próxima cena: 'c' + (maior número já usado + 1), contando as apagadas. */
export function proximoId(linha: LinhaDoTempo): string {
  const ids = [
    ...Object.keys(linha.cenas ?? {}),
    ...(linha.ordem ?? []),
    ...(linha.apagadas ?? []),
  ];
  let maior = 0;
  for (const id of ids) {
    const m = /^c(\d+)$/.exec(id);
    if (m) maior = Math.max(maior, Number(m[1]));
  }
  return `c${maior + 1}`;
}

/** Cena nova a partir do pedido: na fila, com o custo estimado, sem arquivos. */
export function cenaDoPedido(
  pedido: PedidoDeCena,
  modelo: ModeloDaCena,
  id: string,
  agora: string,
): CenaDaLinha {
  return {
    id,
    modelo: { id: modelo.id, provedor: modelo.provedor },
    pedido: pedido.pedido,
    seg: pedido.seg,
    resolucao: pedido.resolucao,
    inicio: pedido.inicio,
    inicio_path: pedido.inicio_path ?? null,
    // só espaço é o mesmo que sem fala: sem narração e sem legenda
    fala: (pedido.fala ?? "").trim(),
    legenda: pedido.legenda,
    pessoas: pedido.pessoas,
    ...(pedido.referencias?.length
      ? { referencias: pedido.referencias.map((r) => ({ ...r })) }
      : {}),
    estado: "fila",
    erro: null,
    pendente: null,
    custo_usd: custoDaCena(modelo, pedido.seg),
    pedida_em: agora,
  };
}

/** A linha com a cena gravada (nova entra no fim da ordem). Não muda a linha recebida. */
export function comCena(linha: LinhaDoTempo, cena: CenaDaLinha): LinhaDoTempo {
  const ordem = linha.ordem.includes(cena.id) ? [...linha.ordem] : [...linha.ordem, cena.id];
  return { ...linha, ordem, cenas: { ...linha.cenas, [cena.id]: cena } };
}

/** Cenas prontas, na ordem do vídeo. */
export function prontas(linha: LinhaDoTempo): CenaDaLinha[] {
  return linha.ordem
    .map((id) => linha.cenas[id])
    .filter((c): c is CenaDaLinha => !!c && c.estado === "pronta");
}

/** Segundos do vídeo: a soma das cenas prontas. */
export function duracaoTotal(linha: LinhaDoTempo): number {
  return prontas(linha).reduce((t, c) => t + c.seg, 0);
}

/** Gasto estimado das cenas prontas, 4 casas; cena sem estimativa não soma. */
export function custoTotal(linha: LinhaDoTempo): number {
  return quatroCasas(prontas(linha).reduce((t, c) => t + (c.custo_usd ?? 0), 0));
}

/**
 * O que já foi gasto com as cenas deste vídeo ("US$ X até aqui"), além das prontas de agora:
 * as versões guardadas, a versão em uso de uma cena sendo refeita, as tentativas que
 * falharam ou foram canceladas depois de enviadas ao modelo, a que está gerando e as
 * cenas apagadas. Conta cada versão que chegou ao modelo (`envio`) ou ficou pronta, pelo
 * custo estimado dela; o clipe reaproveitado num refazer conta uma vez só.
 */
export function custoGasto(linha: LinhaDoTempo): number {
  const contados = new Set<string>();
  let total = 0;
  const conta = (v: VersaoDaCena) => {
    if (v.tipo === "original" || (!v.envio && v.estado !== "pronta")) return;
    const chave = v.clipe ?? `${v.id}:${v.tentativa ?? 1}:${v.pedida_em}`;
    if (contados.has(chave)) return;
    contados.add(chave);
    total += v.custo_usd ?? 0;
  };
  for (const cena of Object.values(linha.cenas ?? {})) {
    conta(cena);
    if (cena.em_uso) conta(cena.em_uso);
    for (const v of cena.versoes ?? []) conta(v);
  }
  return quatroCasas(total);
}

/** Arquivos da cena em director/<jobId>/linha/<cenaId>/ (prefixo de todo o motor). */
export function caminhos(jobId: string, cenaId: string, tentativa?: number | null): CaminhosDaCena {
  // a tentativa 1 (e a cena de antes das tentativas) fica na pasta da cena, como sempre foi
  const base = `director/${jobId}/linha/${cenaId}${tentativa && tentativa > 1 ? `/t${tentativa}` : ""}`;
  return {
    narracao: `${base}/narracao.mp3`,
    clipe: `${base}/clipe.mp4`,
    comFala: `${base}/com-fala.mp4`,
    legenda: `${base}/legenda.ass`,
    pronta: `${base}/pronta.mp4`,
    ultimoQuadro: `${base}/fim.png`,
  };
}

/**
 * O passo que falta, só pelo que a cena já tem (fala, narracao, clipe, com_fala,
 * pronta, estado); null = nada a fazer (pronta, falhou, cancelada ou sugestão). Sem
 * fala, pula só narrar. juntar_fala roda sempre: o som do modelo sai e entra a faixa
 * da cena (a fala com silêncio, ou só silêncio), e o arquivo sempre tem áudio para a
 * junção das cenas. legendar roda sempre (nivela o volume e tira o último quadro; a
 * legenda só entra com fala e `legenda: true`).
 *
 * Quem separa juntar_fala de legendar é `com_fala` (o clipe com a faixa já gravado),
 * não o estado: o estado é o que a tela mostra, e o arquivo é o que o motor tem.
 *
 * "Mudar um detalhe" (`correcao`): no lugar de gerar, corrigir (o modelo de edição muda o
 * clipe cru da versão de antes); a narração dela vem junto, e o resto segue igual.
 */
export function passoSeguinte(cena: CenaDaLinha): PassoDaCena | null {
  if (
    cena.estado === "pronta" ||
    cena.estado === "falhou" ||
    cena.estado === "cancelada" ||
    cena.estado === "sugestao"
  ) {
    return null;
  }
  // o vídeo original não é gerado: o motor o prepara no tamanho do vídeo e conclui
  if (cena.tipo === "original") return cena.pronta ? "concluir" : "adotar";
  const fala = temFala(cena.fala);
  if (fala && !cena.narracao) return "narrar";
  if (!cena.clipe) return cena.correcao ? "corrigir" : "gerar";
  if (cena.pronta) return "concluir";
  if (!cena.com_fala) return "juntar_fala";
  return "legendar";
}

/** O tamanho do vídeo: 1080p para 1080p ou acima (2k, 4k), senão 720p. */
export function tamanhoDoVideo(
  formato: Formato,
  resolucao: string | null | undefined,
): { w: number; h: number } {
  const r = (resolucao ?? "").toLowerCase();
  const grande = r === "2k" || r === "4k" || (parseInt(r, 10) || 0) >= 1080;
  return TAMANHO_DO_VIDEO[formato][grande ? "1080p" : "720p"];
}

/** Posição da cena no vídeo (1, 2…); 0 fora da ordem. */
export function numeroDaCena(linha: LinhaDoTempo, cenaId: string): number {
  return linha.ordem.indexOf(cenaId) + 1;
}

/** A cena que vem antes desta na ordem, com o número dela; null na primeira. */
export function cenaAnterior(
  linha: LinhaDoTempo,
  cenaId: string,
): { cena: CenaDaLinha; numero: number } | null {
  const i = linha.ordem.indexOf(cenaId);
  const id = i > 0 ? linha.ordem[i - 1] : undefined;
  const cena = id ? linha.cenas[id] : undefined;
  return cena ? { cena, numero: i } : null;
}

const ANDAM: readonly EstadoDaCena[] = ["fila", "narrando", "gerando", "finalizando"];

/** "1:30" */
function emMinutos(s: number): string {
  return `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
}

/**
 * O limite que trava acrescentar uma cena de `seg` segundos (sem `seg`: só se ainda cabe
 * alguma); null = cabe. Os textos são os da tela.
 */
export function limiteDaLinha(linha: LinhaDoTempo, seg?: number): string | null {
  const cenas = linha.ordem
    .map((id) => linha.cenas[id])
    .filter((c) => !!c && c.estado !== "sugestao");
  if (cenas.length >= LIMITES_DA_LINHA.cenas)
    return `Este vídeo já tem ${LIMITES_DA_LINHA.cenas} cenas.`;
  const segundos = cenas
    .filter((c) => c.estado === "pronta" || ANDAM.includes(c.estado))
    .reduce((t, c) => t + c.seg, 0);
  if (segundos >= LIMITES_DA_LINHA.segundos) return `Este vídeo já tem ${emMinutos(segundos)}.`;
  if (seg != null && segundos + seg > LIMITES_DA_LINHA.segundos) {
    const sobra = LIMITES_DA_LINHA.segundos - segundos;
    return `Com esta cena o vídeo passaria de ${emMinutos(LIMITES_DA_LINHA.segundos)}. Cabem mais ${sobra} s.`;
  }
  return null;
}

const mesmas = (a: readonly string[] | null | undefined, b: readonly string[]) =>
  !!a && a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * As cenas a juntar no arquivo do vídeo: as prontas, na ordem, quando são 2 ou mais e o
 * arquivo não está em dia com elas. null = nada a juntar (uma cena só é o próprio arquivo;
 * junção que falhou com estas mesmas cenas espera o "Juntar de novo").
 */
export function idsParaJuntar(linha: LinhaDoTempo): string[] | null {
  const ids = prontas(linha).map((c) => c.id);
  if (ids.length < 2 || mesmas(linha.final?.de, ids)) return null;
  if (linha.juncao?.erro && mesmas(linha.juncao.de, ids)) return null;
  return ids;
}

// ── versões do vídeo (20/11/2026) ────────────────────────────────────────────

/** Quantas montagens a linha guarda (as mais novas). */
export const MAX_MONTAGENS = 30;

/** A linha com este arquivo do vídeo no histórico (`montagens`), com o arquivo de cada cena de agora. */
export function comMontagem(
  linha: LinhaDoTempo,
  final: { path: string; de: string[]; em: string },
): LinhaDoTempo {
  if (!final.path) return linha;
  // o número conta mesmo do arquivo velho (de = []): a próxima junção não grava por cima dele
  const n = numeroDoFinal(final.path);
  if (n > (linha.ultimo_final ?? 0)) linha = { ...linha, ultimo_final: n };
  if (!final.de.length) return linha;
  const prontasDe = final.de.map((id) => linha.cenas[id]?.pronta ?? "");
  if (prontasDe.some((p) => !p)) return linha;
  const antes = linha.montagens ?? [];
  if (antes.some((m) => m.path === final.path)) return linha;
  const nova: MontagemDaLinha = {
    path: final.path,
    de: [...final.de],
    prontas: prontasDe,
    em: final.em,
  };
  return { ...linha, montagens: [...antes, nova].slice(-MAX_MONTAGENS) };
}

/**
 * A montagem guardada com exatamente as cenas prontas de agora (as mesmas, na mesma ordem,
 * com os mesmos arquivos): voltar a ela não precisa juntar de novo. null = nenhuma.
 */
export function montagemDasProntas(linha: LinhaDoTempo): MontagemDaLinha | null {
  const ps = prontas(linha);
  if (!ps.length) return null;
  const ids = ps.map((c) => c.id);
  const arquivos = ps.map((c) => c.pronta ?? "");
  const achadas = (linha.montagens ?? []).filter(
    (m) => mesmas(m.de, ids) && mesmas(m.prontas, arquivos),
  );
  return achadas.length ? achadas[achadas.length - 1] : null;
}

/** O arquivo da junção número `n`, na pasta da linha (não sobrescreve o anterior). */
export function caminhoDoFinal(jobId: string, n: number): string {
  return `director/${jobId}/linha/final-${n}.mp4`;
}

/** O número de `final-<n>.mp4` (0 = o arquivo não é de junção, ex.: a própria cena). */
export function numeroDoFinal(path: string | null | undefined): number {
  return Number(/final-(\d+)\.mp4$/.exec(path ?? "")?.[1] ?? 0);
}

/**
 * O número do próximo arquivo de junção: um a mais que o maior já usado (o `final` de agora,
 * a junção, cada versão guardada e `ultimo_final`). Voltar a uma versão antiga não faz a
 * próxima junção gravar por cima de um arquivo que já existe.
 */
export function proximoFinal(linha: LinhaDoTempo): number {
  return (
    Math.max(
      numeroDoFinal(linha.final?.path),
      linha.juncao?.n ?? 0,
      linha.ultimo_final ?? 0,
      ...(linha.montagens ?? []).map((m) => numeroDoFinal(m.path)),
    ) + 1
  );
}

/** A tentativa seguinte desta posição (refazer grava numa pasta nova). */
export function proximaTentativa(cena: Pick<CenaDaLinha, "tentativa" | "tentativas">): number {
  return Math.max(cena.tentativas ?? 0, cena.tentativa ?? 1) + 1;
}

/** A cena sem as versões e sem a versão em uso (o que se guarda em `versoes` ou `em_uso`). */
export function comoVersao(cena: CenaDaLinha): VersaoDaCena {
  const { versoes: _versoes, em_uso: _emUso, ...versao } = cena;
  return versao;
}

/**
 * A cena refeita que não saiu (falhou ou foi cancelada) volta a ser a versão em uso,
 * pronta, com o aviso; o contador de tentativas fica (a próxima não reusa a pasta).
 */
export function voltarParaEmUso(cena: CenaDaLinha, aviso: string): CenaDaLinha {
  if (!cena.em_uso) return cena;
  return {
    ...cena.em_uso,
    versoes: cena.versoes,
    em_uso: null,
    tentativas: Math.max(cena.tentativas ?? 0, cena.tentativa ?? 1, cena.em_uso.tentativas ?? 0),
    erro: aviso,
    pendente: null,
  };
}

/**
 * Uma cena pronta mudou de conteúdo (refeita ou trocada de versão): o arquivo do vídeo
 * fica velho (`final.de = []`) e a junção que estiver rodando também (o resultado dela
 * entra, mas sem estar em dia): o motor junta de novo.
 */
export function conteudoMudou(linha: LinhaDoTempo): LinhaDoTempo {
  return {
    ...linha,
    ...(linha.final ? { final: { ...linha.final, de: [] } } : {}),
    ...(linha.juncao?.pendente ? { juncao: { ...linha.juncao, de: [] } } : {}),
  };
}

// ── o estilo da referência (17/11/2026) ──────────────────────────────────────
//
// A referência de estilo vale para o vídeo inteiro (`config.referencia`, um
// `ReferenciaDoVideo`); cada cena usa um plano dela (`plano_da_referencia`).

/**
 * O estilo da referência do vídeo (`config.referencia.estilo`), passado de novo pela lista
 * fechada (o banco também não é de confiança: normalizar o normalizado dá o mesmo); null =
 * o vídeo não tem referência, ou ela não tem plano aproveitável.
 */
export function estiloDoVideo(
  config: Record<string, unknown> | null | undefined,
): EstiloDaReferencia | null {
  const referencia = config?.referencia;
  if (!referencia || typeof referencia !== "object" || Array.isArray(referencia)) return null;
  return normalizarEstilo((referencia as { estilo?: unknown }).estilo).estilo;
}

/** `plano` é um plano deste estilo: inteiro, do 0 ao último. */
export function planoValido(estilo: EstiloDaReferencia, plano: unknown): plano is number {
  return (
    typeof plano === "number" &&
    Number.isInteger(plano) &&
    plano >= 0 &&
    plano < estilo.planos.length
  );
}

/**
 * O plano do estilo da referência que vale para a cena na posição `ordem` (1 = primeira): a
 * primeira das `escolhas` que é um plano do estilo (o pedido pela tela, depois o da cena que
 * está sendo refeita), senão o padrão pela posição (`planoDaCena`). Sem estilo, undefined: a
 * cena não guarda plano.
 */
export function planoDaReferencia(
  estilo: EstiloDaReferencia | null | undefined,
  ordem: number,
  ...escolhas: unknown[]
): number | undefined {
  if (!estilo || !Array.isArray(estilo.planos) || !estilo.planos.length) return undefined;
  for (const escolha of escolhas) if (planoValido(estilo, escolha)) return escolha;
  return planoDaCena(estilo, ordem);
}
