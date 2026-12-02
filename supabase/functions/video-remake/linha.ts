// video-remake/linha.ts — as ações da pessoa no vídeo em linha do tempo (lote 1:
// uma cena). Desenho: docs/video-linha-do-tempo-plano.md (seções 2 e 3); orientação:
// docs/video-linha-do-tempo-lote1.md (Parte B, B1). Sem edge function nova: entram no
// video-remake, ao lado de scene_edit, e o director-advance anda a cena (linha.ts lá).
//
// Todo usuário logado cria (decisão D3, 07/11/2026). Refazer e cancelar uma cena: quem
// criou o vídeo ou um admin. Tudo é gravado com a chave de serviço, porque o gatilho
// director_jobs_guarda_nao_admin não deixa a sessão comum gravar `artifacts`.
//
//   linha_modelos  { formato, resolucao? }                → { modelos: ModeloDaCena[], primario }
//   linha_criar    { formato, voz?, legenda, cena, referencia? } → { job_id }
//   linha_cena     { job_id, cena }  (sem cena_id, ou nova: true) → { ok, job_id, cena_id }   (acrescentar)
//   linha_cena     { job_id, cena_id, cena }               → { ok, job_id, cena_id }   (refazer)
//                  (`cena.plano_da_referencia?`: o plano do estilo da referência; fora dele, o padrão)
//   linha_referencia { job_id, referencia | null }         → { ok, referencia, fora }   (o estilo do vídeo)
//   linha_previa_estilo { job_id?, referencia?, cena }     → { texto, fora }   (sem custo; o que vai ao modelo)
//                  (cena: { pedido, modelo_id, inicio, formato, pessoas, fala, plano?, ordem? }; com job_id,
//                  a referência e o formato são os do vídeo; sem job_id, a `referencia` do corpo)
//   linha_cancelar { job_id, cena_id }                     → { ok, status }
//   linha_juntar   { job_id }                              → { ok, status }   ("Juntar de novo")
//   linha_ordenar  { job_id, ordem }                       → { ok, status }
//   linha_apagar   { job_id, cena_id }                     → { ok, status }
//   linha_restaurar { job_id, cena_id, posicao? }          → { ok, status }   (desfaz o apagar)
//   linha_versao   { job_id, cena_id, versao }             → { ok, status }   (volta a uma versão)
//   linha_continuar { origem_id }                          → { job_id }   (vídeo novo que começa com um pronto)
//   linha_do_classico { origem_id }                        → { job_id, existente }   (as cenas de um vídeo do Diretor
//                  pronto num vídeo novo de linha do tempo; o original não muda; já existe: devolve o que existe)
//   linha_cena     { job_id, cena_id }  (sem cena)        → { ok, status }   (cena da conversão: só o acabamento de novo)
//   linha_correcao_opcoes { job_id, cena_id }              → { opcoes: OpcaoDeCorrecao[], motivo }   (sem custo)
//   linha_corrigir { job_id, cena_id, texto, model_id }    → { ok, job_id, cena_id }   ("Mudar um detalhe")
//
// Erro: o envelope de sempre ({ error: { code, message, details? } }), com a frase
// pronta para a tela. Trava da cena: 400 `impedimento`, com `motivo` (no topo e no
// envelope, sem o nome do modelo) e { codigo, conserto } em details (os mesmos de
// `impedimento`, que a tela também confere).
//
// As decisões (o que o corpo pode ter, quando refazer, o que cancelar) são funções puras
// com teste em linha_test.ts; o resto é banco e provedor.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
// o modelo e o custo da correção: a mesma regra que o motor usa ao enviar (um caminho só)
import { custoDaCorrecao, modeloDaCorrecao } from '../_shared/correcao-opcoes.ts';
import { assinarArquivo } from '../_shared/arquivos.ts';
import { errorResponse, jsonResponse } from '../_shared/cors.ts';
import { type EstiloDaReferencia, normalizarEstilo, type ReferenciaDoVideo } from '../_shared/estilo-da-referencia.ts';
import { fichaDe, type FichaDeVideo } from '../_shared/fichas-de-video.ts';
import { hfScenesOn } from '../_shared/hf-mcp.ts';
import {
  type CenaDaLinha, cenaDoPedido, comCena, comMilhar, comMontagem, comoVersao, conteudoMudou, type CorrecaoDaCena, type EstadoDaCena,
  estiloDoVideo, type Formato, idsParaJuntar,
  impedimento, type InicioDaCena, LIMITES_DA_LINHA, MSG_SEM_AUTORIZACAO, limiteDaLinha, type LinhaDoTempo, modeloDaCena, type ModeloDaCena,
  type MontagemDaLinha, montagemDasProntas,
  type ModeloDoCatalogo, novaLinha, PAPEIS_DA_REFERENCIA, type PapelDaReferencia, type PedidoDeCena, planoDaReferencia, prontas,
  proximaTentativa, proximoId, type ReferenciaDaCena, TAMANHO_DO_VIDEO, voltarParaEmUso,
} from '../_shared/linha-do-tempo.ts';
import { publishablePath } from '../_shared/publishable-video.ts';
import { type ClipeMontado, clipesReaproveitaveis } from '../_shared/remontagem.ts';
import { cancelPrediction, ReplicateError } from '../_shared/replicate.ts';
import { videoCode } from '../_shared/video-code.ts';
import { faixasDoPedido, limitesDoPedido } from '../_shared/limites-de-texto.ts';
import { estiloNaCena, textoComEstilo } from '../_shared/prompt-de-cena.ts';
import { type InfoDoMp4, lerMp4, TRECHO_DO_MP4 } from '../_shared/mp4-info.ts';
import { DEFAULT_SCENE_RESOLUTION, listActiveModels, sceneResolution, type VideoModelEntry } from '../_shared/video-catalog.ts';
import { loadBrandVoice, voiceRefOf } from '../_shared/voices.ts';

type Service = SupabaseClient;
type Usuario = { id: string };

const BUCKET = 'renders';
const UUID = /^[0-9a-f-]{36}$/i;

/** Os dois formatos do vídeo (o horizontal entrou na fatia 3b). */
const FORMATO_DISPONIVEL: Record<Formato, boolean> = { '9:16': true, '16:9': true };

/** Estados de cena que ainda andam (os mesmos do motor). */
const ATIVOS: readonly EstadoDaCena[] = ['fila', 'narrando', 'gerando', 'finalizando'];
/** Status de vídeo parado: o motor não anda mais a linha. */
const PARADO = ['done', 'failed', 'canceled', 'cancelled'];
const INICIOS: readonly InicioDaCena[] = ['texto', 'anterior', 'imagem'];
/** Imagem de começo: o envio da tela (director/uploads) ou um arquivo de outro vídeo do motor. */
const CAMINHO_DE_IMAGEM = /^director\/(?:uploads|[0-9a-f-]{36})\/[\w./-]+\.(?:jpe?g|png|webp)$/i;
/**
 * Teto de segurança do corpo: o limite de verdade é o do modelo escolhido
 * (`limite_do_pedido`, conferido em `impedimento` como `pedido_longo`).
 */
const MAX_PEDIDO = 6000;
/** O mesmo teto da tela. */
const MAX_FALA = 600;
const MAX_TITULO = 60;

/**
 * Cinema Studio 4.0 (Higgsfield): aparece na lista com a conexão real, mas indisponível
 * no lote 1 (`indisponivel`, que `impedimento` confere antes de tudo). Faixa de duração
 * do servidor (HF_MODEL_DEFAULTS video_min_s/video_max_s no director-advance,
 * HIGGSFIELD_VIDEO_MODELS na tela); preço em dólar não conhecido antes do Gerar.
 */
const CINEMA_STUDIO: ModeloDoCatalogo = {
  model_id: 'cinema_studio_4_0',
  label: 'Cinema Studio 4.0',
  provider: 'higgsfield',
  cost: { unit: 'per_second', usd: 0 },
  limits: { duration_min: 4, duration_max: 15 },
};
export const CINEMA_STUDIO_INDISPONIVEL = 'Ainda não disponível na linha do tempo.';
/** O modelo cujas linhas fixas quase não deixam espaço ao pedido (limite abaixo do piso): a mesma frase. */
export const SEM_ESPACO_PARA_O_PEDIDO = CINEMA_STUDIO_INDISPONIVEL;

const MSG_MUDOU = 'O vídeo mudou. Atualize e tente de novo.';
const MSG_SEM_PERMISSAO = 'Só quem criou o vídeo ou um administrador mexe nas cenas dele.';
export const MSG_SEM_ELEVENLABS = 'Conecte a ElevenLabs em Ajustes › Integrações ou marque Sem narração.';
const MSG_NAO_PAROU = 'Não deu para parar a geração anterior desta cena. Tente de novo em instantes.';
export const MSG_CANCELAR_NAO_PAROU =
  'Não deu para parar a geração desta cena no Replicate: ela continua andando. Tente cancelar de novo em instantes.';
export const MSG_CANCELAR_SEM_REPLICATE =
  'Não deu para parar a geração desta cena: a conta do Replicate não está conectada. ' +
  'Conecte o Replicate (ou peça a um administrador) e cancele de novo.';

type Recusa = { status: number; code: string; message: string };
const recusa = (status: number, code: string, message: string): Recusa => ({ status, code, message });
const responder = (r: Recusa) => errorResponse(r.status, r.code, r.message);
const ehRecusa = (v: unknown): v is Recusa =>
  !!v && typeof v === 'object' && typeof (v as Recusa).message === 'string' && typeof (v as Recusa).status === 'number';

// ── corpo do pedido (puro) ───────────────────────────────────────────────────

const ehFormato = (v: unknown): v is Formato => typeof v === 'string' && Object.hasOwn(FORMATO_DISPONIVEL, v);

/** O formato pedido, ou a frase do porquê não. */
export function lerFormato(v: unknown): Formato | { erro: string } {
  if (!ehFormato(v)) return { erro: 'Escolha o formato do vídeo.' };
  if (!FORMATO_DISPONIVEL[v]) return { erro: 'O vídeo horizontal ainda não está disponível.' };
  return v;
}

/** Caminho de imagem de começo aceito: no bucket do motor, sem subir de pasta. */
export function caminhoDeImagemValido(v: unknown): v is string {
  return typeof v === 'string' && CAMINHO_DE_IMAGEM.test(v) && !v.includes('..');
}

/** O pedido de cena da tela, conferido campo a campo; texto = a frase do que falta. */
export function lerPedidoDeCena(v: unknown): PedidoDeCena | string {
  if (!v || typeof v !== 'object') return 'Descreva a cena.';
  const c = v as Record<string, unknown>;
  if (typeof c.modelo_id !== 'string' || !/^[\w.-]+(?:\/[\w.-]+)?$/.test(c.modelo_id)) return 'Escolha o modelo da cena.';
  if (typeof c.pedido !== 'string') return 'Descreva o que acontece nesta cena.';
  if (c.pedido.length > MAX_PEDIDO) return `O pedido da cena passou de ${comMilhar(MAX_PEDIDO)} caracteres. Encurte o texto.`;
  if (typeof c.seg !== 'number' || !Number.isFinite(c.seg) || c.seg <= 0) return 'Escolha a duração da cena.';
  if (typeof c.resolucao !== 'string' || !/^\w{2,8}$/.test(c.resolucao)) return 'Escolha a resolução da cena.';
  if (!INICIOS.includes(c.inicio as InicioDaCena)) return 'Escolha como a cena começa.';
  const inicio = c.inicio as InicioDaCena;
  const caminho = c.inicio_path == null || c.inicio_path === '' ? null : c.inicio_path;
  if (caminho !== null && !caminhoDeImagemValido(caminho)) return 'A imagem de começo não é válida. Envie de novo.';
  if (inicio === 'imagem' && !caminho) return 'Envie a imagem de começo da cena ou use só do texto.';
  const imagemFormato = c.imagem_formato == null ? null : c.imagem_formato;
  if (imagemFormato !== null && !ehFormato(imagemFormato)) return 'O formato da imagem enviada não é válido. Envie de novo.';
  const fala = c.fala == null ? '' : c.fala;
  if (typeof fala !== 'string') return 'A fala da cena não é válida.';
  if (fala.length > MAX_FALA) return `A fala passou de ${MAX_FALA} caracteres. Encurte o texto.`;
  if (typeof c.legenda !== 'boolean') return 'Diga se a cena tem legenda.';
  if (typeof c.pessoas !== 'boolean') return 'Diga se aparece gente nesta cena.';
  const referencias = lerReferencias(c.referencias);
  if (typeof referencias === 'string') return referencias;
  // o plano do estilo da referência não recusa nada: o que não for um plano do estilo vale o
  // padrão (planoDaReferencia, com o estilo do vídeo na mão)
  const plano = c.plano_da_referencia;
  const comPlano = typeof plano === 'number' && Number.isInteger(plano) && plano >= 0;
  return {
    modelo_id: c.modelo_id, pedido: c.pedido, seg: c.seg, resolucao: c.resolucao, inicio,
    inicio_path: inicio === 'texto' ? null : caminho, imagem_formato: imagemFormato,
    fala, legenda: c.legenda, pessoas: c.pessoas,
    ...(referencias.length ? { referencias } : {}),
    ...(comPlano ? { plano_da_referencia: plano } : {}),
  };
}

/** Teto de fotos que a tela pode mandar numa cena (o do modelo é conferido no impedimento). */
export const MAX_FOTOS_DA_CENA = 14;

/**
 * As fotos que guiam a cena, conferidas campo a campo: pessoa só por apresentador cadastrado
 * (`avatar_id`, nunca arquivo), objeto, roupa e lugar por um envio no bucket do motor.
 * Ausente = nenhuma; texto = a frase do que falta.
 */
export function lerReferencias(v: unknown): ReferenciaDaCena[] | string {
  if (v == null) return [];
  if (!Array.isArray(v)) return 'As fotos da cena não são válidas. Escolha de novo.';
  if (v.length > MAX_FOTOS_DA_CENA) return `Use até ${MAX_FOTOS_DA_CENA} fotos na cena.`;
  const lidas: ReferenciaDaCena[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') return 'As fotos da cena não são válidas. Escolha de novo.';
    const r = item as Record<string, unknown>;
    if (!PAPEIS_DA_REFERENCIA.includes(r.papel as PapelDaReferencia)) return 'Marque o papel de cada foto: pessoa, objeto, roupa ou lugar.';
    const papel = r.papel as PapelDaReferencia;
    if (papel === 'pessoa') {
      // foto de pessoa só de um apresentador cadastrado (com a autorização conferida em conferirPedido)
      if (typeof r.avatar_id !== 'string' || !UUID.test(r.avatar_id)) return 'Escolha o apresentador da foto de pessoa.';
      lidas.push({ papel, avatar_id: r.avatar_id });
    } else {
      if (!caminhoDeImagemValido(r.path)) return 'Uma das fotos da cena não é válida. Envie de novo.';
      lidas.push({ papel, path: r.path });
    }
  }
  return lidas;
}

// ── a referência de estilo do vídeo (puro) ───────────────────────────────────

export const MSG_REFERENCIA_INVALIDA = 'A referência de estilo não é válida. Leia o vídeo de referência de novo.';
export const MSG_REFERENCIA_SEM_PLANO =
  'A referência não trouxe nenhum plano que dê para usar. Leia outro vídeo de referência.';
export const MSG_LINK_INVALIDO = 'O link da referência não é válido. Cole o link do vídeo de novo.';
/** Teto do link colado (um link de rede social cabe com folga). */
export const MAX_LINK = 2048;
/** Teto do @perfil ou nome do canal que a leitura traz. */
export const MAX_AUTOR = 100;
/** Teto dos textos da leitura (quem leu e o modelo de IA que assistiu). */
const MAX_TEXTO_DA_LEITURA = 100;
/** Teto de sanidade do custo da leitura (ela custa centavos). */
const MAX_USD_DA_LEITURA = 100;
const PLATAFORMAS: readonly ReferenciaDoVideo['plataforma'][] = ['instagram', 'tiktok', 'youtube', 'arquivo', 'link'];

/** Texto curto com teto: null/'' = null; outro tipo ou maior que o teto = undefined (recusa). */
function textoCurto(v: unknown, max: number): string | null | undefined {
  if (v == null) return null;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (!t) return null;
  return t.length <= max ? t : undefined;
}

/** Link http(s) com teto; null = sem link; undefined = inválido. */
function linkDaReferencia(v: unknown): string | null | undefined {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > MAX_LINK) return undefined;
  try {
    const url = new URL(v.trim());
    const link = url.toString();
    return (url.protocol === 'https:' || url.protocol === 'http:') && link.length <= MAX_LINK ? link : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A referência de estilo que a tela manda, conferida campo a campo (nada vindo da tela é de
 * confiança): o estilo passa por `normalizarEstilo` (valor fora da lista vira null e vai para
 * `fora`; campo desconhecido some), e o resto do objeto é montado de novo, só com os campos
 * do contrato. null/ausente = sem referência. `{ erro }` = a frase do que não fecha.
 */
export function lerReferencia(v: unknown): { referencia: ReferenciaDoVideo | null; fora: string[] } | { erro: string } {
  if (v == null) return { referencia: null, fora: [] };
  if (typeof v !== 'object' || Array.isArray(v)) return { erro: MSG_REFERENCIA_INVALIDA };
  const r = v as Record<string, unknown>;
  const plataforma = r.plataforma as ReferenciaDoVideo['plataforma'];
  if (!PLATAFORMAS.includes(plataforma)) return { erro: MSG_REFERENCIA_INVALIDA };
  const url = linkDaReferencia(r.url);
  // só o arquivo enviado vem sem link
  if (url === undefined || (url === null && plataforma !== 'arquivo')) return { erro: MSG_LINK_INVALIDO };
  const autor = textoCurto(r.autor, MAX_AUTOR);
  if (autor === undefined) return { erro: MSG_REFERENCIA_INVALIDA };
  const l = r.leitura && typeof r.leitura === 'object' && !Array.isArray(r.leitura) ? r.leitura as Record<string, unknown> : null;
  if (!l) return { erro: MSG_REFERENCIA_INVALIDA };
  const por = textoCurto(l.por, MAX_TEXTO_DA_LEITURA);
  const modelo = textoCurto(l.modelo, MAX_TEXTO_DA_LEITURA);
  const usd = typeof l.usd === 'number' && Number.isFinite(l.usd) && l.usd >= 0 && l.usd <= MAX_USD_DA_LEITURA ? l.usd : null;
  const lidoEm = typeof l.lido_em === 'string' && l.lido_em.length <= 40 ? Date.parse(l.lido_em) : NaN;
  if (por === undefined || !modelo || usd === null || !Number.isFinite(lidoEm)) return { erro: MSG_REFERENCIA_INVALIDA };
  const { estilo, fora } = normalizarEstilo(r.estilo);
  if (!estilo) return { erro: MSG_REFERENCIA_SEM_PLANO };
  return {
    referencia: { url, plataforma, autor, estilo, leitura: { por, usd, modelo, lido_em: new Date(lidoEm).toISOString() } },
    fora,
  };
}

/** A cena com o plano da referência (undefined = sem referência: a cena não guarda plano). */
export function comPlanoDaReferencia(cena: CenaDaLinha, plano: number | undefined): CenaDaLinha {
  const { plano_da_referencia: _antes, ...sem } = cena;
  return plano === undefined ? sem : { ...sem, plano_da_referencia: plano };
}

// ── a prévia do estilo na cena (puro) ────────────────────────────────────────

/** A cena como está no formulário, para a prévia do que vai ao modelo (`linha_previa_estilo`). */
export interface CenaDaPrevia {
  pedido: string;
  modelo_id: string;
  inicio: InicioDaCena;
  formato: Formato;
  pessoas: boolean;
  fala: string;
  /** o plano escolhido do estilo (índice base 0); fora dos planos, ou ausente, vale o padrão */
  plano?: number;
  /** posição da cena no vídeo (1 = primeira), para o plano padrão */
  ordem: number;
}

/** O corpo da prévia, conferido campo a campo como o pedido de cena; texto = a frase do que falta. */
export function lerCenaDaPrevia(v: unknown): CenaDaPrevia | string {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'Descreva a cena.';
  const c = v as Record<string, unknown>;
  if (typeof c.modelo_id !== 'string' || !/^[\w.-]+(?:\/[\w.-]+)?$/.test(c.modelo_id)) return 'Escolha o modelo da cena.';
  if (typeof c.pedido !== 'string') return 'Descreva o que acontece nesta cena.';
  if (c.pedido.length > MAX_PEDIDO) return `O pedido da cena passou de ${comMilhar(MAX_PEDIDO)} caracteres. Encurte o texto.`;
  if (!INICIOS.includes(c.inicio as InicioDaCena)) return 'Escolha como a cena começa.';
  if (!ehFormato(c.formato)) return 'Escolha o formato do vídeo.';
  const fala = c.fala == null ? '' : c.fala;
  if (typeof fala !== 'string') return 'A fala da cena não é válida.';
  if (fala.length > MAX_FALA) return `A fala passou de ${MAX_FALA} caracteres. Encurte o texto.`;
  if (typeof c.pessoas !== 'boolean') return 'Diga se aparece gente nesta cena.';
  // como no pedido de cena: o plano que não é inteiro não recusa (vale o padrão pela posição)
  const plano = typeof c.plano === 'number' && Number.isInteger(c.plano) && c.plano >= 0 ? c.plano : undefined;
  const ordem = typeof c.ordem === 'number' && Number.isInteger(c.ordem) && c.ordem >= 1 ? c.ordem : 1;
  return {
    pedido: c.pedido, modelo_id: c.modelo_id, inicio: c.inicio as InicioDaCena, formato: c.formato, pessoas: c.pessoas,
    fala, ordem, ...(plano !== undefined ? { plano } : {}),
  };
}

/**
 * O que vai ao modelo nesta cena com o estilo da referência, antes de gerar: a mesma regra do
 * motor (`estiloDaCena` e `envioDaCena` no director-advance), um plano só por geração. `texto` =
 * o texto da cena como vai ao modelo (o da pessoa, inteiro, e o trecho do estilo em inglês
 * depois, `textoComEstilo`); `fora` = um motivo de tela por campo que ficou de fora. Sem estilo,
 * `{ texto: '', fora: [] }`.
 *
 * A ficha sai só do id: os limites de duração do catálogo mudam só os cortes de duração
 * (`fichaDe`), que não entram no texto de uma cena de um plano (o teste confere com a ficha
 * com limites, como o motor monta).
 */
export function previaDoEstilo(
  cena: CenaDaPrevia,
  estilo: EstiloDaReferencia | null,
  formato: Formato = cena.formato,
  ficha: FichaDeVideo = fichaDe(cena.modelo_id),
): { texto: string; fora: string[] } {
  const plano = planoDaReferencia(estilo, cena.ordem, cena.plano);
  if (!estilo || plano === undefined) return { texto: '', fora: [] };
  const { texto: trecho, fora } = estiloNaCena(ficha, cena.pedido, estilo, {
    plano,
    comImagem: cena.inicio !== 'texto',
    formato,
    // gente em cena com fala narrada por cima: boca fechada, como o envio monta
    calado: cena.pessoas && cena.fala.trim().length > 0,
    comPessoa: cena.pessoas,
  });
  return { texto: textoComEstilo(cena.pedido, trecho), fora };
}

/** Título do vídeo na galeria: o começo do pedido, cortado em palavra. */
export function tituloDoPedido(pedido: string): string {
  const t = pedido.replace(/\s+/g, ' ').trim();
  if (t.length <= MAX_TITULO) return t;
  const corte = t.lastIndexOf(' ', MAX_TITULO);
  return `${t.slice(0, corte > MAX_TITULO / 2 ? corte : MAX_TITULO).replace(/[\s,.;:!?-]+$/, '')}…`;
}

/** Voz escolhida: { brand_voice_id } (ou o id direto); null = a voz padrão da marca; false = inválida. */
export function lerVoz(v: unknown): string | null | false {
  if (v == null || v === '') return null;
  const id = typeof v === 'string' ? v : typeof v === 'object' ? (v as { brand_voice_id?: unknown }).brand_voice_id : undefined;
  if (id == null || id === '') return null;
  return typeof id === 'string' && UUID.test(id) ? id : false;
}

/** As chaves de legenda que captionsFor lê (só os valores bem formados; sem cor, o motor usa a da marca). */
export function lerLegenda(v: unknown): Record<string, unknown> | { erro: string } {
  const l = (v ?? null) as Record<string, unknown> | null;
  if (typeof l?.ligada !== 'boolean') return { erro: 'Diga se o vídeo tem legenda.' };
  const palavra = (x: unknown) => (typeof x === 'string' && /^\w{1,20}$/.test(x) ? x : undefined);
  const cor = typeof l.cor === 'string' && /^#[0-9a-fA-F]{6}$/.test(l.cor) ? l.cor.toUpperCase() : undefined;
  return {
    captions: l.ligada,
    ...(palavra(l.estilo) ? { captions_style: palavra(l.estilo) } : {}),
    ...(palavra(l.posicao) ? { captions_position: palavra(l.posicao) } : {}),
    ...(cor ? { captions_accent: cor } : {}),
  };
}

/** A cena com fala precisa da ElevenLabs (a narração e a legenda), menos quando a voz escolhida é da HeyGen. */
export function precisaDaElevenLabs(fala: string, provedorDaVoz: string | null): boolean {
  return fala.trim().length > 0 && provedorDaVoz !== 'heygen';
}

// ── decisões da linha (puras) ────────────────────────────────────────────────

/** A linha gravada no job, se tem o formato da v1 (a mesma conferência do motor). */
export function linhaDe(artifacts: unknown): LinhaDoTempo | null {
  const l = (artifacts as { linha?: unknown } | null)?.linha as LinhaDoTempo | undefined;
  if (!l || l.v !== 1 || !Array.isArray(l.ordem) || !l.cenas || typeof l.cenas !== 'object') return null;
  return l;
}

const ativa = (cena: CenaDaLinha | undefined) => !!cena && ATIVOS.includes(cena.estado);
const algumaAtiva = (linha: LinhaDoTempo) => linha.ordem.some((id) => ativa(linha.cenas[id]));

/** A predição que a cena tem no Replicate (o motor grava `rp_id`; `id` vazio = só a marca do passo). */
export function idDaPredicao(cena: CenaDaLinha): string | null {
  const p = cena.pendente as { id?: string; rp_id?: string } | null | undefined;
  return p?.rp_id || p?.id || null;
}

/**
 * Pode refazer esta cena agora? Falhou ou foi cancelada, sempre; ainda "andando" com o
 * vídeo parado (falhou ou foi cancelado por fora, ou o vigia parou), também: a predição
 * que ficou no Replicate é cancelada antes. Com o vídeo andando, a cena ativa não.
 */
export function decidirRefazer(statusDoVideo: string, cena: CenaDaLinha): { cancelar: string | null } | Recusa {
  if (statusDoVideo === 'publishing') return recusa(409, 'conflict', 'O vídeo está sendo publicado. Espere terminar.');
  if (cena.tipo === 'original' || cena.bloqueada) return recusa(409, 'conflict', MSG_ORIGINAL_BLOQUEADA);
  // a pronta também: a nova é uma tentativa nova da posição, e a de agora fica até ela chegar
  const parada = cena.estado === 'falhou' || cena.estado === 'cancelada' || cena.estado === 'pronta';
  if (!parada && !ativa(cena)) {
    return recusa(409, 'conflict', 'Só dá para refazer uma cena que está no vídeo.');
  }
  if (!parada && !PARADO.includes(statusDoVideo)) {
    return recusa(409, 'conflict', 'Esta cena ainda está sendo gerada. Cancele antes de refazer.');
  }
  return { cancelar: idDaPredicao(cena) };
}

/** A cena nova no lugar da antiga, que vai para `versoes` (sem as versões dela; a que andava fica cancelada). */
export function cenaRefeita(atual: CenaDaLinha, nova: CenaDaLinha, trechoNovo?: string): CenaDaLinha {
  const { versoes: anteriores, ...semVersoes } = atual;
  const velha: CenaDaLinha = ativa(atual) ? { ...semVersoes, estado: 'cancelada', pendente: null } : { ...semVersoes, pendente: null };
  return { ...reaproveitado(atual, nova, trechoNovo), versoes: [...(anteriores ?? []), velha] };
}

/**
 * O que muda a imagem da cena: modelo, pedido, duração, resolução, gente, as fotos, o começo, a boca
 * fechada (gente em cena com fala: o motor põe a linha no prompt) e o estilo da referência. Com `trechoNovo` (o trecho de estilo que iria ao modelo agora), compara o
 * trecho que foi com o clipe antigo: trocar a referência ou o plano muda o texto mesmo com o
 * mesmo número de plano, e o mesmo texto não paga de novo. Sem ele, o número do plano.
 */
function mesmaImagem(a: CenaDaLinha, b: CenaDaLinha, trechoNovo?: string): boolean {
  const comeco = (c: CenaDaLinha) => (c.inicio === 'imagem' ? c.inicio_path ?? null : null);
  // a mesma regra do motor (director-advance/linha.ts: `cena.pessoas && temFala(cena.fala)`)
  const calado = (c: CenaDaLinha) => c.pessoas && (c.fala ?? '').trim().length > 0;
  const mesmoEstilo = trechoNovo !== undefined
    ? (a.envio?.estilo?.trecho ?? '') === trechoNovo
    : a.plano_da_referencia === b.plano_da_referencia;
  return a.modelo.id === b.modelo.id && a.pedido === b.pedido && a.seg === b.seg && a.resolucao === b.resolucao &&
    a.pessoas === b.pessoas && calado(a) === calado(b) && a.inicio === b.inicio && comeco(a) === comeco(b) &&
    JSON.stringify(a.referencias ?? []) === JSON.stringify(b.referencias ?? []) && mesmoEstilo;
}

/**
 * Refazer com o mesmo pedido não paga de novo o que já foi pago: o clipe (mesma imagem),
 * a narração (mesma fala) e a faixa no clipe (as duas). O motor retoma do passo que falta
 * (`passoSeguinte` decide pelo que a cena tem): a cena cujo acabamento falhou volta direto
 * ao acabamento. Mudou algo da imagem, gera de novo; mudou a fala, narra de novo.
 *
 * A faixa no clipe (`com_fala`) só volta com a mesma fala, ou quando a cena já era sem fala
 * e continua sem: a cena que tinha fala e passou a "Sem narração" junta de novo a faixa só
 * de silêncio (`juntar_fala` sem fala), senão sairia com a voz antiga.
 *
 * A narração só volta medida e cabendo na duração nova (`fala_s <= seg`): o motor não
 * narra de novo a reaproveitada, e a cena encurtada sairia com a fala cortada.
 */
export function reaproveitado(atual: CenaDaLinha, nova: CenaDaLinha, trechoNovo?: string): CenaDaLinha {
  const imagem = !!atual.clipe && mesmaImagem(atual, nova, trechoNovo);
  const fala = !!atual.narracao && atual.fala === nova.fala && atual.fala_s != null && atual.fala_s <= nova.seg;
  const semFalaAntesEDepois = !nova.fala.trim() && !(atual.fala ?? '').trim();
  return {
    ...nova,
    ...(imagem
      ? { clipe: atual.clipe, ...(atual.envio ? { envio: atual.envio } : {}), inicio_path: atual.inicio_path ?? nova.inicio_path }
      : {}),
    ...(fala ? { narracao: atual.narracao, fala_s: atual.fala_s } : {}),
    ...(imagem && (fala || semFalaAntesEDepois) && atual.com_fala ? { com_fala: atual.com_fala } : {}),
  };
}

/**
 * A fala já medida da cena refeita com a mesma fala (a narração que ela tem): a conferência
 * da duração usa a medida, não a estimativa. undefined = sem medida (fala nova, sem fala ou
 * cena sem narração).
 */
export function falaMedida(atual: CenaDaLinha | undefined, pedido: Pick<PedidoDeCena, 'fala'>): number | undefined {
  const fala = (pedido.fala ?? '').trim();
  return atual?.narracao && fala && atual.fala === fala && atual.fala_s != null ? atual.fala_s : undefined;
}

/**
 * Ao reviver um vídeo parado (cancelado inteiro, ou marcado falhou pelo vigia) com uma cena
 * nova, refeita ou "Juntar de novo": toda cena que ainda estava andando (menos `exceto`)
 * fica cancelada e a junção que estava rodando sai, com as predições delas para cancelar
 * no Replicate. Sem isso, a fila parada voltaria a gerar e cobrar sem novo pedido.
 */
export function aoReviver(linha: LinhaDoTempo, exceto?: string): { linha: LinhaDoTempo; cancelar: string[] } {
  const cancelar: string[] = [];
  let nova = linha;
  for (const id of linha.ordem) {
    const c = linha.cenas[id];
    if (!c || id === exceto || !ativa(c)) continue;
    const pred = idDaPredicao(c);
    if (pred) cancelar.push(pred);
    // a cena pronta sendo refeita ou mudada volta à versão de antes (não sai do vídeo)
    nova = comCena(
      nova,
      c.em_uso
        ? voltarParaEmUso(c, c.correcao ? MUDANCA_PAROU : REFEITA_PAROU)
        : { ...c, estado: 'cancelada', erro: null, pendente: null },
    );
  }
  const juncao = linha.juncao?.pendente as { id?: string; rp_id?: string } | null | undefined;
  if (juncao) {
    const pred = juncao.rp_id || juncao.id;
    if (pred) cancelar.push(pred);
    nova = { ...nova, juncao: null };
  }
  return { linha: nova, cancelar };
}

type Plano = { linha: LinhaDoTempo; cancelar: string[]; status: string; cenaId: string };

/**
 * Acrescentar: a cena seguinte em `fila` no fim da ordem; vídeo parado volta a andar só com ela.
 * Com o estilo da referência do vídeo (`estilo`), a cena guarda o plano dela: o pedido, se é um
 * plano do estilo, senão o padrão pela posição (a última).
 */
export function planoDoAcrescentar(
  linha: LinhaDoTempo, statusDoVideo: string, pedido: PedidoDeCena, modelo: ModeloDaCena, agora: string,
  estilo: EstiloDaReferencia | null = null,
): Plano | Recusa {
  const revivida = PARADO.includes(statusDoVideo) ? aoReviver(linha) : { linha, cancelar: [] };
  const recusada = decidirAcrescentar(revivida.linha, statusDoVideo, pedido.seg);
  if (recusada) return recusada;
  const cenaId = proximoId(revivida.linha);
  const plano = planoDaReferencia(estilo, revivida.linha.ordem.length + 1, pedido.plano_da_referencia);
  return {
    linha: comCena(revivida.linha, comPlanoDaReferencia(cenaDoPedido(pedido, modelo, cenaId, agora), plano)),
    cancelar: revivida.cancelar,
    status: statusAoReceberCena(statusDoVideo),
    cenaId,
  };
}

/**
 * Refazer: a cena nova no lugar (reaproveitando o que já foi pago); vídeo parado volta a andar só
 * com ela. O plano da referência: o pedido, senão o da cena de agora (refazer herda), se ainda é
 * um plano do estilo; senão o padrão pela posição dela.
 */
export function planoDoRefazer(
  linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, pedido: PedidoDeCena, modelo: ModeloDaCena, agora: string,
  estilo: EstiloDaReferencia | null = null, formato?: Formato,
): Plano | Recusa {
  // a apagada fica em `cenas` (para o Desfazer), mas não está no vídeo: não se refaz
  const atual = linha.ordem.includes(cenaId) ? linha.cenas[cenaId] : undefined;
  if (!atual) return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  const decisao = decidirRefazer(statusDoVideo, atual);
  if (ehRecusa(decisao)) return decisao;
  const revivida = PARADO.includes(statusDoVideo) ? aoReviver(linha, cenaId) : { linha, cancelar: [] };
  const limite = limiteAoRefazer(revivida.linha, cenaId, pedido.seg);
  if (limite) return limite;
  const posicao = revivida.linha.ordem.indexOf(cenaId) + 1 || revivida.linha.ordem.length + 1;
  const plano = planoDaReferencia(estilo, posicao, pedido.plano_da_referencia, atual.plano_da_referencia);
  // o trecho de estilo que iria ao modelo agora (vazio sem referência): decide se o clipe pago
  // da tentativa que falhou ainda serve
  const trechoNovo = estilo && plano !== undefined
    ? estiloNaCena(fichaDe(modelo.id), pedido.pedido, estilo, {
      plano,
      comImagem: pedido.inicio !== 'texto',
      ...(formato ? { formato } : {}),
      calado: pedido.pessoas && pedido.fala.trim().length > 0,
      comPessoa: pedido.pessoas,
    }).texto
    : '';
  const nova = cenaNaTentativaNova(
    atual, comPlanoDaReferencia(cenaDoPedido(pedido, modelo, cenaId, agora), plano), trechoNovo,
  );
  return {
    linha: comCena(revivida.linha, nova),
    cancelar: [...revivida.cancelar, ...(decisao.cancelar ? [decisao.cancelar] : [])],
    status: 'videos',
    cenaId,
  };
}

/**
 * A cena refeita numa tentativa nova (pasta própria: nada da versão de antes é
 * sobrescrito). Pronta: a de agora vira `em_uso` e continua no vídeo até a nova chegar.
 * Sendo refeita (num vídeo parado): a versão em uso continua a mesma, e a tentativa
 * abandonada não vira versão. Falhou ou cancelada: vai para `versoes`, reaproveitando o
 * que já foi pago quando o pedido não mudou.
 */
export function cenaNaTentativaNova(atual: CenaDaLinha, base: CenaDaLinha, trechoNovo?: string): CenaDaLinha {
  const tentativa = proximaTentativa(atual);
  const contador = { tentativa, tentativas: tentativa };
  if (atual.estado === 'pronta') return { ...base, ...contador, em_uso: comoVersao(atual), versoes: atual.versoes };
  if (atual.em_uso) return { ...base, ...contador, em_uso: atual.em_uso, versoes: atual.versoes };
  return { ...cenaRefeita(atual, base, trechoNovo), ...contador };
}

/**
 * O artifacts do vídeo refeito: a linha nova e sem `provedor_cancelado` (o carimbo do vigia
 * de vídeo cancelado; se ficasse, o próximo cancelamento deste vídeo não seria recolhido).
 */
export function artifactsDoRefazer(artifacts: Record<string, unknown> | null, linha: LinhaDoTempo): Record<string, unknown> {
  const { provedor_cancelado: _carimbo, ...resto } = artifacts ?? {};
  return { ...resto, linha };
}

/** A cena a cancelar (precisa estar andando) e a predição dela no Replicate. */
export function cenaACancelar(linha: LinhaDoTempo | null, cenaId: string): { cena: CenaDaLinha; cancelar: string | null } | Recusa {
  const cena = linha?.cenas[cenaId];
  if (!linha || !cena) return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  if (!ativa(cena)) return recusa(409, 'conflict', 'Esta cena não está mais em andamento.');
  return { cena, cancelar: idDaPredicao(cena) };
}

/**
 * A linha depois do cancelamento e o status do vídeo: sem outra cena andando, pronto (com
 * cena pronta) ou cancelado; com prontas a juntar (ou junção rodando), segue em `videos`
 * para o motor juntar. A cena na fila sai sem tocar no provedor (não tem predição). A
 * predição cancelada no Replicate sai da cena. O linha_cancelar só chega aqui com a
 * predição parada: a que não deu para parar responde 503 (seguiria cobrando).
 */
export function depoisDeCancelar(
  linha: LinhaDoTempo, cena: CenaDaLinha, statusDoVideo: string, cancelou: boolean,
): { linha: LinhaDoTempo; status: string; parou: boolean } {
  // cena pronta sendo refeita (ou mudando um detalhe): cancelar a nova devolve a de agora, pronta, com o aviso
  const nova: CenaDaLinha = cena.em_uso
    ? voltarParaEmUso(cena, cena.correcao ? MUDANCA_CANCELADA : REFEITA_CANCELADA)
    : { ...cena, estado: 'cancelada', erro: null, pendente: cancelou ? null : cena.pendente ?? null };
  const linhaNova = comCena(linha, nova);
  const parou = !algumaAtiva(linhaNova);
  if (!parou) return { linha: linhaNova, status: statusDoVideo, parou };
  const juntar = Boolean(linhaNova.juncao?.pendente || idsParaJuntar(linhaNova));
  return { linha: linhaNova, status: juntar ? 'videos' : prontas(linhaNova).length ? 'done' : 'canceled', parou: !juntar };
}

export const MSG_SEM_DURACAO = 'Não deu para ler a duração do vídeo de origem. Tente de novo em instantes.';

export const MSG_ORIGINAL_BLOQUEADA = 'A cena do vídeo original não se refaz nem troca de versão. Ela pode mudar de lugar ou sair.';

// ── continuar um vídeo pronto do fluxo de hoje (fatia 2b, puro) ──────────────

/** O job de origem, como o motor o deixa (só o que a continuação lê). */
export type JobDeOrigem = {
  id: string; status: string; brief: Record<string, unknown> | null; config: Record<string, unknown> | null;
  artifacts: Record<string, unknown> | null; plan: { concept?: string } | null; created_by: string | null;
};

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** O título que a pessoa reconhece (o jobTitle da tela: conceito, título do agente, briefing). */
export function tituloDaOrigem(job: JobDeOrigem): string {
  const brief = objeto(job.brief);
  return texto(job.plan?.concept) ?? texto(objeto(objeto(job.artifacts).agent).titulo) ?? texto(brief.smp) ??
    texto(brief.numero_heroi) ?? texto(brief.objetivo) ?? texto(brief.title) ?? 'Vídeo sem título';
}

/**
 * A duração do vídeo de origem, onde o motor já guarda: avatar e agente (`duration_s`),
 * remake (a do vídeo enviado), vídeo de cenas (a soma das cenas). null = não guardou (o
 * passo `adotar` mede no arquivo pronto).
 */
export function duracaoDaOrigem(job: JobDeOrigem): number | null {
  const arts = objeto(job.artifacts);
  const config = objeto(job.config);
  switch (config.mode) {
    case 'avatar_video':
      return numero(objeto(arts.avatar).duration_s);
    case 'video_agent':
      return numero(objeto(arts.agent).duration_s);
    case 'remake':
      return numero(objeto(config.remake).duration_s);
    default: {
      const videos = Array.isArray(arts.videos) ? arts.videos : [];
      const soma = videos.reduce((t: number, v) => t + (numero(objeto(v).dur_s) ?? 0), 0);
      return soma > 0 ? Math.round(soma * 10) / 10 : null;
    }
  }
}

/** O formato da origem: avatar com 16:9, agente "landscape"; senão o vertical do fluxo de hoje. */
export function formatoDaOrigem(job: JobDeOrigem, medido?: InfoDoMp4 | null): Formato {
  const config = objeto(job.config);
  // remake: a orientação do vídeo enviado, lida do arquivo (já com a rotação do celular)
  if (config.mode === 'remake' && medido?.largura && medido.altura) return medido.largura > medido.altura ? '16:9' : '9:16';
  const horizontal = objeto(config.avatar_video).aspect_ratio === '16:9' || objeto(config.video_agent).orientation === 'landscape' ||
    config.aspect_ratio === '16:9';
  return horizontal ? '16:9' : ('9:16' as Formato);
}

/**
 * A proporção (largura ÷ altura) do vídeo de origem quando ela pode não ser a do formato do
 * vídeo novo: o avatar em 1:1 ou 4:5, o vídeo enviado (remake) lido do arquivo. null = o
 * original já sai no formato (vídeo de cenas, agente, avatar 9:16 ou 16:9).
 */
export function proporcaoDaOrigem(job: JobDeOrigem, medido?: InfoDoMp4 | null): number | null {
  const config = objeto(job.config);
  if (config.mode === 'remake') return medido?.largura && medido.altura ? medido.largura / medido.altura : null;
  const m = /^(\d+):(\d+)$/.exec(String(objeto(config.avatar_video).aspect_ratio ?? ''));
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null;
}

/** O original ganha barras para caber no formato do vídeo novo (a tela avisa)? Diferença acima de 2%. */
export function ganhaBarras(proporcao: number | null, formato: Formato): boolean {
  if (proporcao == null) return false;
  const { w, h } = TAMANHO_DO_VIDEO[formato]['720p'];
  return Math.abs(proporcao - w / h) / (w / h) > 0.02;
}

/**
 * O vídeo novo que começa com o original (que nunca muda): config com a origem, o formato,
 * a voz e a legenda dela, e a cena 1 `tipo: 'original'`, bloqueada, em `finalizando` com o
 * passo `adotar` (o motor a prepara no tamanho do vídeo). Recusa o que não dá para continuar.
 */
export function planoDoContinuar(
  origem: JobDeOrigem, agora: string, medido?: InfoDoMp4 | null,
): { brief: Record<string, unknown>; config: Record<string, unknown>; linha: LinhaDoTempo } | Recusa {
  const config = objeto(origem.config);
  if (config.excluido_em) return recusa(404, 'not_found', 'Vídeo não encontrado.');
  if (config.mode === 'linha') return recusa(409, 'conflict', 'Este vídeo já é de cenas: acrescente pelo "+" dele.');
  const path = origem.status === 'done' ? publishablePath(objeto(origem.artifacts)) : null;
  if (!path) return recusa(409, 'conflict', 'O vídeo de origem ainda não está pronto.');
  const formato = formatoDaOrigem(origem, medido);
  if (!FORMATO_DISPONIVEL[formato]) return recusa(409, 'conflict', 'O vídeo horizontal ainda não está disponível.');
  // a duração guardada pela origem, ou a lida do começo (ou do fim) do arquivo; sem ela, não começa
  const lida = medido?.duracao != null ? Math.round(medido.duracao * 10) / 10 : null;
  const seg = duracaoDaOrigem(origem) ?? lida;
  if (seg == null) return recusa(422, 'sem_duracao', MSG_SEM_DURACAO);
  if (seg >= LIMITES_DA_LINHA.segundos) {
    return recusa(400, 'limite_da_linha', 'Este vídeo já tem 1:30 ou mais: não cabe outra cena nele.');
  }
  const barras = ganhaBarras(proporcaoDaOrigem(origem, medido), formato);
  const titulo = tituloDaOrigem(origem);
  const avatar = objeto(config.avatar_video);
  const vozId = texto(config.brand_voice_id) ?? texto(objeto(avatar.voice).brand_voice_id) ??
    texto(objeto(config.video_agent).brand_voice_id) ?? texto(objeto(config.remake).brand_voice_id);
  const resolucao = texto(config.resolution) ?? texto(avatar.resolution) ?? '720p';
  const legenda = Object.fromEntries(
    ['captions', 'captions_style', 'captions_position', 'captions_accent'].filter((k) => config[k] != null).map((k) => [k, config[k]]),
  );
  const cena: CenaDaLinha = {
    id: 'c1',
    tipo: 'original',
    bloqueada: true,
    modelo: { id: 'original', provedor: 'replicate' },
    pedido: titulo,
    seg: seg ?? 0,
    resolucao,
    inicio: 'texto',
    inicio_path: null,
    fala: '',
    legenda: false,
    pessoas: false,
    estado: 'finalizando',
    erro: null,
    pendente: { passo: 'adotar', id: '', desde: agora },
    custo_usd: 0,
    pedida_em: agora,
  };
  return {
    brief: { title: titulo, ...(seg != null ? { duracao_alvo_s: seg } : {}) },
    config: {
      mode: 'linha',
      formato,
      resolucao,
      voz: vozId ? { brand_voice_id: vozId } : null,
      brand_voice_id: vozId,
      ...legenda,
      origem: { job_id: origem.id, path, codigo: videoCode(origem.id), ...(barras ? { barras: true } : {}) },
    },
    linha: comCena(novaLinha(), cena),
  };
}

/** "Tentar de novo" o preparo do original que falhou: a cena volta ao passo `adotar` e o vídeo a `videos`. */
export function planoDeTentarOriginal(
  linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, agora: string,
): MudancaNaLinha | Recusa {
  const cena = linha.ordem.includes(cenaId) ? linha.cenas[cenaId] : undefined;
  if (!cena || cena.tipo !== 'original') return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  if (cena.estado !== 'falhou' && cena.estado !== 'cancelada') return recusa(409, 'conflict', MSG_ORIGINAL_BLOQUEADA);
  const nova = comCena(linha, {
    ...cena, estado: 'finalizando', erro: null, pendente: { passo: 'adotar', id: '', desde: agora }, pedida_em: agora,
  });
  const revivida = PARADO.includes(statusDoVideo) ? aoReviver(nova, cenaId) : { linha: nova, cancelar: [] };
  return { linha: revivida.linha, status: 'videos', cancelar: revivida.cancelar };
}

// ── editar na linha do tempo um vídeo pronto do fluxo de hoje (puro) ─────────
// "Editar na linha do tempo" (decisão do Samuel, 24/11/2026): o vídeo do Diretor ("Vídeo comigo
// nas cenas", com as cenas no Replicate ou no Higgsfield) vira um vídeo NOVO de linha do tempo,
// uma cena por clipe, com o clipe, a faixa da fala e a narração de lá. O original nunca muda
// (nada é gravado nele). O motor só faz o acabamento de cada cena (legenda e tamanho, no
// Replicate) e junta; nada é gerado de novo. A trilha não vai junto.

/** Shot do roteiro do Diretor (só o que a conversão lê). */
type ShotDoClassico = { idx: number; speech?: string; motion_prompt?: string; keyframe_prompt?: string; with_character?: boolean };
/** Clipe do Diretor: `members` = as cenas que o mesmo clipe cobre (grupo); `cta` = a voz está no próprio clipe. */
type ClipeDoClassico = { shot: number; path: string; dur_s: number; cta?: boolean; members?: number[] };
type FalaDoClassico = { shot: number; path: string; dur_s: number; fala_s?: number; fala_obs?: string };

/** O vídeo do Diretor, como o motor o deixa (o que a conversão lê). */
export type JobDoClassico = JobDeOrigem & { plan: { concept?: string; shots?: ShotDoClassico[] } | null };

export const MSG_CLASSICO_NAO_PRONTO = 'Este vídeo ainda não terminou. As cenas ficam editáveis quando ele terminar.';
export const MSG_CLASSICO_SEM_CENAS =
  'Este vídeo não tem cenas separadas. Para acrescentar cenas, use “Adicionar cena”; para mudar, “O que mudar neste vídeo”.';
export const MSG_MONTAGEM_ANTIGA =
  'Este vídeo foi montado de um jeito antigo, sem guardar cada cena com a fala: as cenas não se separam. ' +
  'Para mudar, use “O que mudar neste vídeo”; para acrescentar cenas, “Adicionar cena”.';
export const MSG_CONVERTER_SEM_REPLICATE =
  'Para editar na linha do tempo, conecte o Replicate em Ajustes › Integrações: é ele que põe a legenda em cada cena.';

/** A cena da conversão que ainda tem o clipe e a faixa de lá: falhou no acabamento, tenta só ele de novo. */
export function veioDoClassico(cena: CenaDaLinha | undefined): boolean {
  return Boolean(cena?.veio_de && cena.clipe && cena.com_fala && !cena.correcao && (cena.tentativa ?? 1) <= 1);
}

const listaDe = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : []);
const dois = (n: number) => Math.round(n * 100) / 100;

/**
 * Os clipes que entram no vídeo, na ordem do roteiro: só os de âncora (o clipe de um grupo
 * cobre as cenas `members`; entrada solta de uma cena que já está num grupo sai, como
 * `montageVideos` faz na montagem).
 */
export function clipesDoClassico(artifacts: Record<string, unknown> | null): ClipeDoClassico[] {
  const validos = listaDe<ClipeDoClassico>(objeto(artifacts).videos).filter((v) =>
    v && Number.isInteger(v.shot) && typeof v.path === 'string' && v.path.length > 0 && numero(v.dur_s) != null
  );
  const deOutro = new Set(validos.flatMap((v) => (v.members ?? []).filter((m) => m !== v.shot)));
  const porCena = new Map<number, ClipeDoClassico>();
  for (const v of validos) if (!deOutro.has(v.shot)) porCena.set(v.shot, v);
  return [...porCena.values()].sort((a, b) => a.shot - b.shot);
}

/** A faixa da fala do grupo que a montagem no servidor gravou junto do clipe montado. */
export function faixaDoGrupo(comFala: string): string | null {
  const m = /^(.*\/)cena-(\d+)(?:-norm)?\.mp4$/.exec(comFala);
  return m ? `${m[1]}fala-${m[2]}.mp3` : null;
}

/** O clipe montado (com a faixa da fala) de cada clipe do vídeo, a mesma regra da remontagem. */
function montadosDoClassico(artifacts: Record<string, unknown> | null, clipes: ClipeDoClassico[]): Map<number, string> {
  const a = objeto(artifacts);
  const montados = [...listaDe<ClipeMontado>(a.clipes_montados), ...listaDe<ClipeMontado>(objeto(a.srv).clips)]
    .filter((m) => m && Number.isInteger(m.shot) && typeof m.path === 'string');
  const versoes = objeto(a.video_versions) as Record<string, unknown[]>;
  return new Map(clipesReaproveitaveis(montados, clipes, versoes, clipes).map((m) => [m.shot, m.path]));
}

/**
 * As faixas de grupo que a conversão vai usar como narração (cada clipe com mais de uma fala):
 * quem chama confere que existem no armazenamento antes de converter.
 */
export function faixasDeGrupoDoClassico(job: JobDoClassico): string[] {
  const clipes = clipesDoClassico(job.artifacts);
  const montados = montadosDoClassico(job.artifacts, clipes);
  const falas = listaDe<FalaDoClassico>(objeto(job.artifacts).tts);
  const shots = job.plan?.shots ?? [];
  const out: string[] = [];
  for (const v of clipes) {
    const comFala = montados.get(v.shot);
    if (!comFala || v.cta) continue;
    if (quemFala(v, shots, falas).length > 1) {
      const faixa = faixaDoGrupo(comFala);
      if (faixa) out.push(faixa);
    }
  }
  return out;
}

/** As cenas do clipe que têm fala de verdade (texto e narração que não é o silêncio do stepTts). */
function quemFala(v: ClipeDoClassico, shots: ShotDoClassico[], falas: FalaDoClassico[]) {
  const membros = v.members?.length ? [...v.members].sort((a, b) => a - b) : [v.shot];
  return membros.flatMap((idx) => {
    const shot = shots.find((s) => s.idx === idx);
    const tts = falas.find((t) => t.shot === idx);
    const texto = shot?.speech?.trim() ?? '';
    return texto && tts?.path && tts.fala_obs !== 'cena sem fala' ? [{ texto, tts }] : [];
  });
}

/**
 * O vídeo novo de linha do tempo a partir de um vídeo do Diretor PRONTO (puro): uma cena por
 * clipe, na ordem, com o clipe, a faixa da fala (o clipe montado no servidor), a narração (a fala
 * da cena; num grupo, a faixa do grupo), a fala, a duração e o quadro de começo de lá. Cada cena
 * nasce em `finalizando` sem nada rodando: o motor faz o acabamento (legenda e tamanho) e junta.
 * Nada é gerado de novo e nada do original é gravado. `faixas` = as faixas de grupo que existem
 * no armazenamento (null = não confere). O custo do vídeo novo começa vazio: o que o original
 * gastou fica nele.
 */
export function planoDaLinhaDoClassico(
  origem: JobDoClassico, agora: string, faixas: ReadonlySet<string> | null,
): { brief: Record<string, unknown>; config: Record<string, unknown>; linha: LinhaDoTempo } | Recusa {
  const config = objeto(origem.config);
  const arts = objeto(origem.artifacts);
  if (config.excluido_em) return recusa(404, 'not_found', 'Vídeo não encontrado.');
  if (config.mode === 'linha') return recusa(409, 'conflict', 'Este vídeo já está na linha do tempo.');
  if (config.mode) return recusa(409, 'conflict', MSG_CLASSICO_SEM_CENAS);
  if (origem.status !== 'done' || typeof arts.final !== 'string' || !arts.final) {
    return recusa(409, 'conflict', MSG_CLASSICO_NAO_PRONTO);
  }
  const clipes = clipesDoClassico(arts);
  if (!clipes.length) return recusa(409, 'conflict', MSG_CLASSICO_SEM_CENAS);
  if (clipes.length > LIMITES_DA_LINHA.cenas) {
    return recusa(400, 'limite_da_linha', `Este vídeo tem ${clipes.length} cenas; a linha do tempo aceita até ${LIMITES_DA_LINHA.cenas}.`);
  }
  const total = clipes.reduce((t, v) => t + v.dur_s, 0);
  if (total > LIMITES_DA_LINHA.segundos) {
    return recusa(400, 'limite_da_linha', 'Este vídeo passa de 1:30, o tamanho máximo da linha do tempo.');
  }
  const montados = montadosDoClassico(arts, clipes);
  const shots = origem.plan?.shots ?? [];
  const falas = listaDe<FalaDoClassico>(arts.tts);
  const quadros = listaDe<{ shot: number; path: string }>(arts.keyframes);
  // o motor do vídeo (o congelado, o do config, o do brief; sem nenhum, o Higgsfield, como readEngineChoice)
  const escolha = [objeto(arts.engine), config, objeto(origem.brief)]
    .find((o) => o.engine === 'higgsfield' || o.engine === 'replicate');
  const provedor: 'replicate' | 'higgsfield' = escolha?.engine === 'replicate' ? 'replicate' : 'higgsfield';
  const modeloId = texto(escolha?.model_id) ?? (provedor === 'higgsfield' ? 'cinema_studio_4_0' : 'replicate');
  const resolucao = texto(config.resolution) ?? '720p';
  const legendaLigada = config.captions !== false;
  const titulo = tituloDaOrigem(origem);

  let linha = novaLinha();
  for (const v of clipes) {
    const comFala = montados.get(v.shot);
    if (!comFala) return recusa(409, 'montagem_antiga', MSG_MONTAGEM_ANTIGA);
    const membros = v.members?.length ? [...v.members].sort((a, b) => a - b) : [v.shot];
    const doClipe = membros.map((idx) => shots.find((s) => s.idx === idx)).filter((s): s is ShotDoClassico => Boolean(s));
    const falando = quemFala(v, shots, falas);
    let narracao: string | undefined;
    let falaS: number | undefined;
    if (falando.length === 1) {
      narracao = falando[0].tts.path;
      falaS = dois(numero(falando[0].tts.fala_s) ?? falando[0].tts.dur_s);
    } else if (falando.length > 1) {
      // o grupo: a faixa que a montagem gravou, com as falas em sequência (a voz do CTA está no clipe)
      const faixa = v.cta ? null : faixaDoGrupo(comFala);
      if (!faixa || (faixas && !faixas.has(faixa))) return recusa(409, 'montagem_antiga', MSG_MONTAGEM_ANTIGA);
      narracao = faixa;
      falaS = dois(falando.reduce((t, f) => t + (numero(f.tts.fala_s) ?? f.tts.dur_s), 0));
    }
    const pedido = (doClipe.map((s) => s.motion_prompt?.trim()).filter(Boolean).join(' ') ||
      doClipe.map((s) => s.keyframe_prompt?.trim()).filter(Boolean).join(' ') ||
      falando.map((f) => f.texto).join(' ') || titulo).slice(0, MAX_PEDIDO);
    const quadro = quadros.find((q) => q?.shot === v.shot && typeof q.path === 'string')?.path ?? null;
    const cena: CenaDaLinha = {
      id: proximoId(linha),
      modelo: { id: modeloId, provedor },
      pedido,
      seg: Math.round(v.dur_s * 10) / 10,
      resolucao,
      inicio: quadro ? 'imagem' : 'texto',
      inicio_path: quadro,
      fala: falando.map((f) => f.texto).join(' '),
      ...(falaS != null ? { fala_s: falaS } : {}),
      ...(narracao ? { narracao } : {}),
      legenda: legendaLigada,
      pessoas: doClipe.some((s) => s.with_character === true),
      estado: 'finalizando',
      erro: null,
      pendente: null,
      clipe: v.path,
      com_fala: comFala,
      custo_usd: 0,
      pedida_em: agora,
      veio_de: { job_id: origem.id, cena: v.shot },
    };
    linha = comCena(linha, cena);
  }
  const vozId = texto(config.brand_voice_id);
  const legenda = Object.fromEntries(
    ['captions_style', 'captions_position', 'captions_accent'].filter((k) => config[k] != null).map((k) => [k, config[k]]),
  );
  return {
    brief: { title: titulo, duracao_alvo_s: Math.round(total * 10) / 10 },
    config: {
      mode: 'linha',
      formato: formatoDaOrigem(origem),
      resolucao,
      voz: vozId ? { brand_voice_id: vozId } : null,
      brand_voice_id: vozId,
      captions: legendaLigada,
      ...legenda,
      // `cenas`: veio das cenas separadas (não é o vídeo inteiro num bloco, como no "+");
      // `trilha`: a tela avisa que a trilha do original não veio junto
      origem: {
        job_id: origem.id, path: arts.final, codigo: videoCode(origem.id), cenas: true,
        ...(arts.bed ? { trilha: true } : {}),
      },
    },
    linha,
  };
}

/**
 * "Tentar de novo" a cena da conversão que falhou (ou foi cancelada) no acabamento: ela volta a
 * `finalizando` com o clipe e a faixa de lá, e o motor refaz só a legenda e o tamanho. Nada é
 * gerado de novo. A cena que já foi refeita ou mudada segue o caminho de sempre (o formulário).
 */
export function planoDeTentarAcabamento(
  linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, agora: string,
): MudancaNaLinha | Recusa {
  const cena = linha.ordem.includes(cenaId) ? linha.cenas[cenaId] : undefined;
  if (!cena || !veioDoClassico(cena)) return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  // parada, ou ainda "andando" num vídeo parado (o vigia marcou falha): a tela mostra a falha
  const parada = cena.estado === 'falhou' || cena.estado === 'cancelada';
  if (!parada && !(ativa(cena) && PARADO.includes(statusDoVideo))) {
    return recusa(409, 'conflict', 'Esta cena não parou: não há o que tentar de novo.');
  }
  const pendente = parada ? null : idDaPredicao(cena);
  const { pronta: _p, pronta_em: _pe, ...semPronta } = cena;
  const nova = comCena(linha, { ...semPronta, estado: 'finalizando', erro: null, pendente: null, pedida_em: agora });
  const revivida = PARADO.includes(statusDoVideo) ? aoReviver(nova, cenaId) : { linha: nova, cancelar: [] };
  // a predição que ficou no Replicate na cena parada é cancelada antes
  return { linha: revivida.linha, status: 'videos', cancelar: [...revivida.cancelar, ...(pendente ? [pendente] : [])] };
}

export const REFEITA_CANCELADA = 'A cena refeita não saiu: você cancelou a nova. A cena de antes continua no vídeo.';
export const MUDANCA_CANCELADA = 'A mudança não saiu: você cancelou. A cena de antes continua no vídeo.';
/** O vídeo tinha parado e voltou a andar: a tentativa em curso sai, a cena de antes fica. */
export const MUDANCA_PAROU = 'A mudança não saiu: o vídeo tinha parado. A cena de antes continua no vídeo.';
export const REFEITA_PAROU = 'A cena refeita não saiu: o vídeo tinha parado. A cena de antes continua no vídeo.';

// ── mudar um detalhe da cena pronta (puro) ───────────────────────────────────
// "Mudar um detalhe" é mais um jeito de criar uma versão nova da mesma cena, com o mesmo
// ciclo do refazer da pronta (em_uso, versoes; a de agora fica até a nova chegar; falha
// volta a ela com aviso): o modelo de edição (scene_v2v) muda só o que a pessoa pediu no
// clipe cru, e o motor segue os passos de sempre (fala, acabamento, junção).

/** Teto do pedido de "Mudar um detalhe" (vai ao modelo de edição como uma instrução curta). */
export const MAX_CORRECAO = 1000;
/**
 * O vídeo original não muda um detalhe: ele já vem com a voz e a legenda dele queimadas, e o
 * modelo de edição as deformaria (e a voz sairia no acabamento, que põe a faixa da cena).
 */
export const MSG_ORIGINAL_SEM_CORRECAO =
  'O vídeo original já vem com a voz e a legenda dele: mudar um detalhe vale para as cenas geradas aqui.';
const MSG_SO_PRONTA = 'Só dá para mudar um detalhe de uma cena pronta.';
const MSG_SEM_CLIPE_CRU = 'O clipe desta cena não foi guardado. Use "Gerar de novo".';
export const MSG_SEM_REPLICATE = 'Precisa da sua conta do Replicate.';

/** O pedido do corpo (o texto da pessoa e o modelo de edição); texto = a frase do que falta. */
export function lerPedidoDeCorrecao(body: Record<string, unknown>): { texto: string; model_id: string } | string {
  const texto = typeof body.texto === 'string' ? body.texto.trim() : '';
  if ((texto.match(/\p{L}/gu) ?? []).length < 3) return 'Escreva o que mudar nesta cena.';
  if (texto.length > MAX_CORRECAO) return `O pedido passou de ${comMilhar(MAX_CORRECAO)} caracteres. Encurte o texto.`;
  if (typeof body.model_id !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(body.model_id)) return 'Escolha o modelo da mudança.';
  return { texto, model_id: body.model_id };
}

/**
 * O clipe que o modelo de edição recebe: o `clipe` da cena, o que saiu do modelo de cena,
 * antes da fala (`com_fala`) e da legenda e do tamanho do vídeo (`pronta`). Legenda queimada
 * nunca entra na edição; a fala entra de novo depois, pela narração da versão de antes.
 */
export function clipeParaCorrigir(cena: Pick<CenaDaLinha, 'clipe'>): string | null {
  return typeof cena.clipe === 'string' && cena.clipe ? cena.clipe : null;
}

/** Pode mudar um detalhe desta cena agora? null = pode. */
export function decidirCorrecao(statusDoVideo: string, cena: CenaDaLinha | undefined): Recusa | null {
  if (!cena) return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  if (statusDoVideo === 'publishing') return recusa(409, 'conflict', 'O vídeo está sendo publicado. Espere terminar.');
  if (cena.tipo === 'original' || cena.bloqueada) return recusa(409, 'conflict', MSG_ORIGINAL_SEM_CORRECAO);
  if (cena.estado !== 'pronta' || cena.em_uso) return recusa(409, 'conflict', MSG_SO_PRONTA);
  if (!clipeParaCorrigir(cena)) return recusa(409, 'conflict', MSG_SEM_CLIPE_CRU);
  return null;
}

/**
 * A tentativa nova de "Mudar um detalhe" (pasta própria, como o refazer): a cena de agora vira
 * `em_uso` e continua no vídeo até a mudada chegar; a nova leva o pedido em `correcao`, a
 * narração da de agora (sem TTS novo) e o resto dela, sem clipe, fala no clipe nem arquivo
 * pronto. Entra na fila sem marca de passo: a cena que já anda segue primeiro (nunca duas
 * execuções pagas ao mesmo tempo); o motor grava `pendente.passo = 'corrigir'` ao enviar.
 */
export function cenaParaCorrigir(
  atual: CenaDaLinha, correcao: CorrecaoDaCena, custoUsd: number | null, agora: string,
): CenaDaLinha {
  const {
    clipe: _c, com_fala: _f, pronta: _p, pronta_em: _pe, ultimo_quadro: _q, envio: _e, versoes: _v, em_uso: _u, ...base
  } = atual;
  const tentativa = proximaTentativa(atual);
  return {
    ...base,
    estado: 'fila',
    erro: null,
    pendente: null,
    pedida_em: agora,
    custo_usd: custoUsd,
    tentativa,
    tentativas: tentativa,
    correcao,
    em_uso: comoVersao(atual),
    versoes: atual.versoes,
  };
}

/** "Mudar um detalhe": a tentativa nova no lugar; vídeo parado volta a andar só com ela. */
export function planoDaCorrecao(
  linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, pedido: { texto: string; model_id: string; nome: string },
  custoUsd: number | null, agora: string,
): Plano | Recusa {
  const atual = linha.ordem.includes(cenaId) ? linha.cenas[cenaId] : undefined;
  const recusada = decidirCorrecao(statusDoVideo, atual);
  if (recusada || !atual) return recusada ?? recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  const revivida = PARADO.includes(statusDoVideo) ? aoReviver(linha, cenaId) : { linha, cancelar: [] };
  const correcao: CorrecaoDaCena = { ...pedido, de: clipeParaCorrigir(atual) as string };
  return {
    linha: comCena(revivida.linha, cenaParaCorrigir(atual, correcao, custoUsd, agora)),
    cancelar: revivida.cancelar,
    status: 'videos',
    cenaId,
  };
}

/** Um modelo de edição para esta cena, como a tela mostra (sem custo para ver). */
export interface OpcaoDeCorrecao {
  model_id: string;
  nome: string;
  /** custo estimado nesta cena; null = sem estimativa */
  usd: number | null;
  disponivel: boolean;
  /** por que não serve agora (sem o nome do modelo quando é da conta; com, quando é dele) */
  motivo?: string;
  /** o que o modelo preserva, das notas do catálogo; null sem nota */
  preserva: string | null;
}

/**
 * A frase curta do que o modelo preserva, das notas do catálogo: a frase com "mantém" ou
 * "preserv…", sem o rótulo de fluxo antes dos dois-pontos ("Melhorar um vídeo meu: …").
 */
export function fraseDoQuePreserva(notas: string | null | undefined): string | null {
  const frases = (notas ?? '').split(/(?<=\.)\s+/).map((f) => f.trim()).filter(Boolean);
  const achada = frases.find((f) => /mant[ée]m|preserv/i.test(f));
  if (!achada) return null;
  const semRotulo = achada.replace(/^[^:]{1,40}:\s*/, '');
  return semRotulo.charAt(0).toUpperCase() + semRotulo.slice(1);
}

const mb = (n: number) => Math.round(n / (1024 * 1024));

/**
 * As opções de modelo para mudar um detalhe desta cena (puro): os scene_v2v ativos, o
 * primário primeiro, cada um com o custo nesta cena (duração e resolução dela) e o motivo
 * quando não serve: a cena (`recusa`), a conta do Replicate, a duração (modeloDaCorrecao) ou
 * o tamanho do clipe (`bytes`, contra o teto do modelo). Nenhuma vem escolhida: é a pessoa.
 */
export function opcoesDaCorrecao(
  ativos: readonly VideoModelEntry[],
  cena: Pick<CenaDaLinha, 'seg' | 'resolucao'>,
  ctx: { conectado: boolean; bytes: number | null; recusa: string | null; notas?: Readonly<Record<string, string>> },
): OpcaoDeCorrecao[] {
  const lista = [...ativos];
  return lista
    .filter((e) => e.capability === 'scene_v2v' && e.active)
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    .map((e) => {
      const p = { dur_s: cena.seg, resolucao: cena.resolucao, model_id: e.model_id };
      const nome = e.label?.trim() || e.model_id;
      const teto = e.limits?.max_bytes;
      const grande = typeof teto === 'number' && ctx.bytes != null && ctx.bytes > teto
        ? `Esta cena tem ${mb(ctx.bytes)} MB e o ${nome} aceita até ${mb(teto)} MB.`
        : null;
      const motivo = ctx.recusa ?? (!ctx.conectado ? MSG_SEM_REPLICATE : modeloDaCorrecao(lista, p).motivo ?? grande);
      return {
        model_id: e.model_id,
        nome,
        usd: custoDaCorrecao(lista, p).usd,
        disponivel: !motivo,
        ...(motivo ? { motivo } : {}),
        preserva: fraseDoQuePreserva(ctx.notas?.[e.model_id]),
      };
    });
}

// ── mexer nas cenas (fatia 3, puro) ──────────────────────────────────────────

type Final = { path: string; de: string[]; em: string };
/** O que muda no vídeo: a linha, o status, o arquivo (undefined = igual; null = sai) e o que cancelar antes. */
export type MudancaNaLinha = { linha: LinhaDoTempo; status: string; final?: Final | null; cancelar: string[] };

/**
 * Depois de mexer na lista de cenas (ordem, apagar, restaurar, versão): com cena andando ou
 * junção rodando, o motor cuida (junta quando elas pararem); com prontas fora de dia, o vídeo
 * vai a `videos` para o motor juntar (parado: as cenas que tinham ficado andando saem antes);
 * com uma pronta só, o arquivo do vídeo é ela; sem nenhuma, o vídeo fica sem arquivo e
 * `done` (a tela mostra o formulário da próxima cena).
 */
export function aposMudarCenas(linha: LinhaDoTempo, statusDoVideo: string, agora: string): MudancaNaLinha {
  const parado = PARADO.includes(statusDoVideo);
  if (!parado && (algumaAtiva(linha) || linha.juncao?.pendente)) return { linha, status: statusDoVideo, cancelar: [] };
  // as cenas voltaram a ser as de um arquivo que já existe (o Desfazer de mover ou apagar,
  // voltar uma cena à versão de antes): ele volta a ser o arquivo do vídeo, sem juntar de novo
  const jaMontada = idsParaJuntar(linha) && !algumaAtiva(linha) ? montagemDasProntas(linha) : null;
  if (jaMontada) {
    return {
      linha: { ...linha, juncao: null },
      status: 'done',
      final: { path: jaMontada.path, de: [...jaMontada.de], em: agora },
      cancelar: [],
    };
  }
  if (idsParaJuntar(linha)) {
    const r = parado ? aoReviver(linha) : { linha, cancelar: [] };
    return { linha: r.linha, status: 'videos', cancelar: r.cancelar };
  }
  const ps = prontas(linha);
  const atual = linha.final;
  let final: Final | null | undefined;
  if (ps.length === 0) final = atual ? null : undefined;
  else if (ps.length === 1 && !(atual?.de.length === 1 && atual.de[0] === ps[0].id && atual.path === ps[0].pronta)) {
    final = { path: ps[0].pronta as string, de: [ps[0].id], em: agora };
  }
  // parado com cenas presas e nada a juntar: o vídeo continua parado
  const status = parado && algumaAtiva(linha) ? statusDoVideo : 'done';
  return { linha, status, ...(final !== undefined ? { final } : {}), cancelar: [] };
}

/** `ordem` nova: a mesma lista de cenas, sem repetir. */
export function decidirOrdem(linha: LinhaDoTempo, ordem: unknown): string[] | Recusa {
  const ids = Array.isArray(ordem) ? ordem : null;
  const ok = !!ids && ids.length === linha.ordem.length && new Set(ids).size === ids.length &&
    ids.every((id) => typeof id === 'string' && linha.ordem.includes(id));
  return ok ? (ids as string[]) : recusa(400, 'invalid_input', 'A ordem nova precisa ter as mesmas cenas do vídeo, sem repetir.');
}

export function planoDaOrdem(linha: LinhaDoTempo, statusDoVideo: string, ordem: unknown, agora: string): MudancaNaLinha | Recusa {
  const nova = decidirOrdem(linha, ordem);
  if (ehRecusa(nova)) return nova;
  return aposMudarCenas({ ...linha, ordem: nova }, statusDoVideo, agora);
}

/**
 * Apagar: a cena sai da `ordem` e o id vai para `apagadas` (os arquivos ficam; a posição
 * fica em `apagadas_em` para o Desfazer). Cena andando é cancelada antes (a sendo refeita
 * volta à versão em uso antes de sair).
 */
export function planoDoApagar(linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, agora: string): MudancaNaLinha | Recusa {
  const cena = linha.cenas[cenaId];
  const posicao = linha.ordem.indexOf(cenaId);
  if (!cena || posicao < 0) return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  const cancelar: string[] = [];
  let saiu = cena;
  if (ativa(cena)) {
    const id = idDaPredicao(cena);
    if (id) cancelar.push(id);
    saiu = cena.em_uso ? { ...voltarParaEmUso(cena, ''), erro: null } : { ...cena, estado: 'cancelada', erro: null, pendente: null };
  }
  const nova: LinhaDoTempo = {
    ...comCena(linha, saiu),
    ordem: linha.ordem.filter((id) => id !== cenaId),
    apagadas: [...(linha.apagadas ?? []).filter((id) => id !== cenaId), cenaId],
    apagadas_em: { ...(linha.apagadas_em ?? {}), [cenaId]: { posicao, em: agora } },
  };
  const depois = aposMudarCenas(nova, statusDoVideo, agora);
  return { ...depois, cancelar: [...cancelar, ...depois.cancelar] };
}

/** Desfaz o apagar: a cena volta à `ordem` (na posição dada, ou onde estava), dentro dos limites. */
export function planoDoRestaurar(
  linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, posicao: unknown, agora: string,
): MudancaNaLinha | Recusa {
  const cena = linha.cenas[cenaId];
  if (!cena || !(linha.apagadas ?? []).includes(cenaId) || linha.ordem.includes(cenaId)) {
    return recusa(404, 'not_found', 'Esta cena não está entre as apagadas.');
  }
  const limite = limiteDaLinha(linha, cena.estado === 'pronta' ? cena.seg : undefined);
  if (limite) return recusa(400, 'limite_da_linha', limite);
  const alvo = typeof posicao === 'number' && Number.isInteger(posicao)
    ? posicao
    : linha.apagadas_em?.[cenaId]?.posicao ?? linha.ordem.length;
  const i = Math.max(0, Math.min(linha.ordem.length, alvo));
  const { [cenaId]: _saiu, ...apagadasEm } = linha.apagadas_em ?? {};
  const nova: LinhaDoTempo = {
    ...linha,
    ordem: [...linha.ordem.slice(0, i), cenaId, ...linha.ordem.slice(i)],
    apagadas: (linha.apagadas ?? []).filter((id) => id !== cenaId),
    apagadas_em: apagadasEm,
  };
  return aposMudarCenas(nova, statusDoVideo, agora);
}

/** Volta a cena a uma versão guardada (pronta); a de agora vai para `versoes`. Sem custo de vídeo. */
export function planoDaVersao(
  linha: LinhaDoTempo, statusDoVideo: string, cenaId: string, versao: unknown, agora: string,
): MudancaNaLinha | Recusa {
  const atual = linha.cenas[cenaId];
  if (!atual || !linha.ordem.includes(cenaId)) return recusa(404, 'not_found', 'Cena não encontrada neste vídeo.');
  if (atual.tipo === 'original' || atual.bloqueada) return recusa(409, 'conflict', MSG_ORIGINAL_BLOQUEADA);
  if (atual.estado !== 'pronta' || atual.em_uso) {
    return recusa(409, 'conflict', 'Só dá para voltar a outra versão de uma cena pronta que não está sendo refeita.');
  }
  const versoes = atual.versoes ?? [];
  if (typeof versao !== 'number' || !Number.isInteger(versao) || versao < 0 || versao >= versoes.length) {
    return recusa(404, 'not_found', 'Versão não encontrada nesta cena.');
  }
  const escolhida = versoes[versao];
  if (escolhida.estado !== 'pronta' || !escolhida.pronta) return recusa(409, 'conflict', 'Esta versão não ficou pronta.');
  const nova: CenaDaLinha = {
    ...comoVersao(escolhida),
    id: cenaId,
    versoes: [...versoes.filter((_, i) => i !== versao), comoVersao(atual)],
    em_uso: null,
    tentativas: Math.max(atual.tentativas ?? 0, atual.tentativa ?? 1, escolhida.tentativas ?? 0),
    erro: null,
    pendente: null,
  };
  return aposMudarCenas(conteudoMudou(comCena(linha, nova)), statusDoVideo, agora);
}

// ── versões do vídeo (20/11/2026, puro) ─────────────────────────────────────
//
// Cada arquivo do vídeo inteiro que já existiu é uma versão: as montagens das cenas
// (`linha.montagens`) e cada edição do Claude da pessoa (`video_edits` prontas). A versão
// em uso é a que toca, baixa e publica: `artifacts.final` (+ `artifacts.edited` quando é
// uma edição do Claude feita sobre esse `final`, a regra de `editedIsCurrent`). Usar uma
// versão não junta de novo nem gera nada: o arquivo já existe.

const mesmasIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

export const MSG_VERSAO_ESPERE = 'Espere as cenas terminarem para trocar a versão do vídeo.';
export const MSG_VERSAO_NAO_ACHADA = 'Esta versão não existe mais neste vídeo.';

/**
 * Usar a versão que é a montagem `alvo` (ou a montagem de onde partiu uma edição do Claude).
 * Com as cenas dela guardadas (`montagem`) e ainda no vídeo, as cenas voltam a ela: a ordem,
 * cada cena na versão que ela tinha (as outras versões ficam em `versoes`) e as que não estavam
 * nela vão para as apagadas (o Desfazer do apagar as traz de volta). Sem as cenas guardadas
 * (montagem de antes das versões do vídeo, ou cena que não dá para voltar), a linha fica
 * como está e só a versão em uso muda (`restaurou: false`).
 */
export function planoDeUsarVersao(
  linha: LinhaDoTempo, statusDoVideo: string, montagem: MontagemDaLinha | null, agora: string,
): { linha: LinhaDoTempo; restaurou: boolean } | Recusa {
  if (statusDoVideo === 'publishing') return recusa(409, 'conflict', 'O vídeo está sendo publicado. Espere terminar.');
  if (algumaAtiva(linha) || linha.juncao?.pendente) return recusa(409, 'conflict', MSG_VERSAO_ESPERE);
  if (!montagem || !montagem.de.length || montagem.de.length !== montagem.prontas.length) return { linha, restaurou: false };
  const final = linha.final;
  const prontasAgora = prontas(linha);
  if (
    final?.path === montagem.path && !linha.juncao?.erro &&
    mesmasIds(final.de, montagem.de) &&
    mesmasIds(prontasAgora.map((c) => c.id), montagem.de) &&
    prontasAgora.every((c, i) => c.pronta === montagem.prontas[i])
  ) {
    return { linha, restaurou: true };
  }
  const cenas: Record<string, CenaDaLinha> = { ...linha.cenas };
  for (let i = 0; i < montagem.de.length; i++) {
    const id = montagem.de[i];
    const atual = cenas[id];
    if (!atual || atual.estado !== 'pronta' && !(atual.versoes ?? []).length) return { linha, restaurou: false };
    if (atual.estado === 'pronta' && atual.pronta === montagem.prontas[i]) continue;
    if (atual.estado !== 'pronta' || atual.em_uso || atual.tipo === 'original' || atual.bloqueada) {
      return { linha, restaurou: false };
    }
    const versoes = atual.versoes ?? [];
    const k = versoes.findIndex((v) => v.estado === 'pronta' && v.pronta === montagem.prontas[i]);
    if (k < 0) return { linha, restaurou: false };
    cenas[id] = {
      ...comoVersao(versoes[k]),
      id,
      versoes: [...versoes.filter((_, j) => j !== k), comoVersao(atual)],
      em_uso: null,
      tentativas: Math.max(atual.tentativas ?? 0, atual.tentativa ?? 1, versoes[k].tentativas ?? 0),
      erro: null,
      pendente: null,
    };
  }
  const naVersao = new Set(montagem.de);
  // prontas de agora que não estavam na versão saem (ficam nas apagadas); a falhada ou
  // cancelada fica no fim da ordem (não entra no vídeo)
  const saem = linha.ordem.filter((id) => !naVersao.has(id) && cenas[id]?.estado === 'pronta');
  const ficam = linha.ordem.filter((id) => !naVersao.has(id) && cenas[id]?.estado !== 'pronta');
  const apagadasEm = { ...(linha.apagadas_em ?? {}) };
  for (const id of montagem.de) delete apagadasEm[id];
  for (const id of saem) apagadasEm[id] = { posicao: linha.ordem.indexOf(id), em: agora };
  const nova: LinhaDoTempo = {
    ...linha,
    cenas,
    ordem: [...montagem.de, ...ficam],
    apagadas: [...(linha.apagadas ?? []).filter((id) => !naVersao.has(id) && !saem.includes(id)), ...saem],
    apagadas_em: apagadasEm,
    final: { path: montagem.path, de: [...montagem.de], em: agora },
    juncao: null,
  };
  return { linha: nova, restaurou: true };
}

/**
 * A linha `nova` com as versões guardadas de `antes`, mais o arquivo de `antes` (com as cenas
 * de antes: a mudança pode ter trocado o arquivo de uma cena). Vídeo de antes da lista de
 * versões passa a ter o arquivo dele na lista.
 */
export function comAsVersoesDe(antes: LinhaDoTempo, nova: LinhaDoTempo): LinhaDoTempo {
  const guardada = antes.final ? comMontagem(antes, antes.final) : antes;
  return { ...nova, montagens: guardada.montagens, ultimo_final: guardada.ultimo_final };
}

/** A montagem guardada deste arquivo; o `final` de agora conta, com as cenas de agora. */
export function montagemDoArquivo(linha: LinhaDoTempo, path: string): MontagemDaLinha | null {
  const guardada = (linha.montagens ?? []).find((m) => m.path === path);
  if (guardada) return guardada;
  const final = linha.final;
  if (final?.path !== path || !final.de.length) return null;
  const arquivos = final.de.map((id) => linha.cenas[id]?.pronta ?? '');
  return arquivos.every(Boolean) ? { path, de: [...final.de], prontas: arquivos, em: final.em } : null;
}

/** Vídeo excluído (fica só para o centro de custos): nada mais muda nele. */
export const excluido = (config: Record<string, unknown> | null) => Boolean(config?.excluido_em);

/**
 * Pode acrescentar uma cena de `seg` segundos? Não durante a publicação, nem passando dos
 * limites (LIMITES_DA_LINHA, com os textos da tela). Com outra cena andando pode: a nova
 * entra na fila.
 */
export function decidirAcrescentar(linha: LinhaDoTempo, statusDoVideo: string, seg: number): Recusa | null {
  if (statusDoVideo === 'publishing') return recusa(409, 'conflict', 'O vídeo está sendo publicado. Espere terminar.');
  const limite = limiteDaLinha(linha, seg);
  return limite ? recusa(400, 'limite_da_linha', limite) : null;
}

/** Refazer cabe nos limites? Conta o vídeo sem esta cena e com a duração nova. */
export function limiteAoRefazer(linha: LinhaDoTempo, cenaId: string, seg: number): Recusa | null {
  const semEla: LinhaDoTempo = { ...linha, ordem: linha.ordem.filter((id) => id !== cenaId) };
  const limite = limiteDaLinha(semEla, seg);
  return limite ? recusa(400, 'limite_da_linha', limite) : null;
}

/** Status do vídeo ao receber cena (nova ou refeita): parado volta a andar; andando, igual. */
export const statusAoReceberCena = (statusDoVideo: string) => (PARADO.includes(statusDoVideo) ? 'videos' : statusDoVideo);

/**
 * "Juntar de novo": só com 2+ prontas fora de dia com o arquivo, nada andando e nenhuma
 * junção rodando (a junção é automática; isto é para depois de uma que falhou).
 */
export function decidirJuntar(linha: LinhaDoTempo, statusDoVideo: string): Recusa | null {
  if (statusDoVideo === 'publishing') return recusa(409, 'conflict', 'O vídeo está sendo publicado. Espere terminar.');
  if (linha.juncao?.pendente) return recusa(409, 'conflict', 'As cenas já estão sendo juntadas.');
  if (algumaAtiva(linha)) return recusa(409, 'conflict', 'Espere as cenas terminarem: o vídeo junta sozinho.');
  const ids = prontas(linha).map((c) => c.id);
  if (ids.length < 2) return recusa(409, 'conflict', 'Este vídeo tem uma cena pronta só: o arquivo do vídeo é ela.');
  const final = linha.final?.de ?? [];
  if (final.length === ids.length && final.every((id, i) => id === ids[i])) {
    return recusa(409, 'conflict', 'O arquivo do vídeo já está em dia com as cenas.');
  }
  return null;
}

// ── banco e provedores ───────────────────────────────────────────────────────

const formatoDo = (config: Record<string, unknown> | null): Formato | null => {
  const formato = config?.formato;
  return ehFormato(formato) ? formato : null;
};

async function segredo(service: Service, nome: string): Promise<string | null> {
  const { data } = await service.rpc('get_vault_secret', { _name: nome });
  return typeof data === 'string' && data.length > 0 ? data : null;
}

/**
 * Os modelos de cena para a escolha (puro): os ativos do Replicate (primário primeiro) e o
 * Cinema Studio indisponível, cada um com o preço na resolução que ele vai fazer (a pedida,
 * ajustada ao que aceita) e o pedido que cabe no prompt dele no formato do vídeo (medido no
 * adaptador: `limite_do_pedido`, que `impedimento` confere como `pedido_longo`). Sem limite
 * (não cabe um pedido de cena), o modelo vem `indisponivel`, nunca com um limite inventado.
 * Com limite, vai também a faixa ideal convertida para o pedido (`faixa_ideal`, de
 * `faixasDoPedido`: por começo, os três casos da cena, sem_pessoa, pessoa e calado;
 * omitida quando os dois começos não têm), que só informa.
 * `fichaDoModelo`: a ficha de cada linha (o teste passa uma de mentira).
 */
export function modelosDoCatalogo(
  ativos: readonly VideoModelEntry[],
  conexoes: { replicate: boolean; higgsfield: boolean },
  resolucao: string,
  formato: Formato,
  fichaDoModelo: typeof fichaDe = fichaDe,
): { modelos: ModeloDaCena[]; primario: string | null } {
  const cenas = ativos
    .filter((e) => e.capability === 'scene_i2v')
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const comLimite = (e: ModeloDoCatalogo, extras: { resolucao: string; conectado: boolean; indisponivel?: string }) => {
    const ficha = fichaDoModelo(e.model_id, e.limits);
    const limite = limitesDoPedido(ficha, formato);
    // a faixa ideal só informa (não trava); sem limite ela também não existe
    const faixa = limite ? faixasDoPedido(ficha, formato) : null;
    return modeloDaCena(e, ficha, {
      ...extras,
      ...(limite ? { limite_do_pedido: limite } : { indisponivel: extras.indisponivel ?? SEM_ESPACO_PARA_O_PEDIDO }),
      ...(faixa && (faixa.texto || faixa.imagem) ? { faixa_ideal: faixa } : {}),
    });
  };
  const modelos: ModeloDaCena[] = [
    ...cenas.map((e) =>
      comLimite(e, { resolucao: sceneResolution(e.limits, resolucao) ?? resolucao, conectado: conexoes.replicate })
    ),
    comLimite(CINEMA_STUDIO, { resolucao, conectado: conexoes.higgsfield, indisponivel: CINEMA_STUDIO_INDISPONIVEL }),
  ];
  return { modelos, primario: cenas.find((e) => e.is_primary)?.model_id ?? null };
}

async function modelosDaCena(service: Service, resolucao: string, formato: Formato) {
  const [ativos, replicate, higgsfield] = await Promise.all([
    listActiveModels(service),
    segredo(service, 'REPLICATE_API_TOKEN').then(Boolean),
    hfScenesOn(service).catch(() => false),
  ]);
  return modelosDoCatalogo(ativos, { replicate, higgsfield }, resolucao, formato);
}

/**
 * As fotos da cena existem e podem ir ao modelo: o envio está no bucket, o apresentador está
 * cadastrado, tem foto e tem a autorização registrada (`consent_at`). null = tudo certo.
 */
async function conferirFotos(service: Service, fotos: readonly ReferenciaDaCena[]): Promise<string | null> {
  for (const foto of fotos) {
    if (foto.papel === 'pessoa') {
      const { data, error } = await service.from('brand_avatars')
        .select('reference_image_path, identity_pack_paths, consent_at, status').eq('id', foto.avatar_id ?? '').maybeSingle();
      // a leitura que falha (ex.: a coluna da autorização ainda não chegou) não vira "não encontrado"
      if (error) return 'Não deu para conferir a autorização do apresentador agora. Tente de novo em instantes.';
      const av = data as {
        reference_image_path?: string | null; identity_pack_paths?: string[] | null; consent_at?: string | null; status?: string;
      } | null;
      if (!av || av.status !== 'active') return 'O apresentador da foto de pessoa não está mais na lista. Escolha outro ou remova a foto.';
      if (!av.consent_at) return MSG_SEM_AUTORIZACAO;
      if (!av.reference_image_path && !(av.identity_pack_paths ?? []).length) return 'O apresentador escolhido não tem foto. Escolha outro.';
    } else if (foto.path) {
      const existe = await assinarArquivo(service, BUCKET, foto.path, 60).then(() => true, () => false);
      if (!existe) return 'Uma das fotos da cena não foi encontrada. Envie de novo.';
    }
  }
  return null;
}

/**
 * O modelo do pedido, conferido pela mesma regra da tela (e a chave da voz); Response = a recusa.
 * `falaS`: a fala já medida (refazer com a mesma fala), no lugar da estimativa.
 */
async function conferirPedido(
  service: Service, pedido: PedidoDeCena, formato: Formato, numero: number, vozId: string | null, falaS?: number,
): Promise<{ modelo: ModeloDaCena } | Response> {
  const { modelos } = await modelosDaCena(service, pedido.resolucao, formato);
  const modelo = modelos.find((m) => m.id === pedido.modelo_id);
  if (!modelo) return errorResponse(400, 'invalid_input', 'Este modelo não está disponível agora. Escolha outro.');
  const trava = impedimento(pedido, modelo, { formato, numero, ...(falaS != null ? { fala_s: falaS } : {}) });
  if (trava) {
    // o motivo vem sem o nome do modelo (a tela escreve "Kling 4.0: …"; `pedido_longo` já diz quanto
    // ele aceita), no envelope e no topo. O pedido que não cabe é recusado aqui, nunca cortado.
    const details = { codigo: trava.codigo, ...(trava.conserto ? { conserto: trava.conserto } : {}) };
    return jsonResponse({ motivo: trava.motivo, error: { code: 'impedimento', message: trava.motivo, motivo: trava.motivo, details } }, 400);
  }
  const provedorDaVoz = vozId ? (await loadBrandVoice(service, vozId))?.provider ?? null : null;
  if (precisaDaElevenLabs(pedido.fala, provedorDaVoz) && !(await segredo(service, 'ELEVEN_API_KEY'))) {
    return errorResponse(412, 'not_connected', MSG_SEM_ELEVENLABS, { integration: 'elevenlabs' });
  }
  if (pedido.inicio === 'imagem' && pedido.inicio_path) {
    const existe = await assinarArquivo(service, BUCKET, pedido.inicio_path, 60).then(() => true, () => false);
    if (!existe) return errorResponse(400, 'invalid_input', 'A imagem enviada não foi encontrada. Envie de novo.');
  }
  const fotos = await conferirFotos(service, pedido.referencias ?? []);
  if (fotos) return errorResponse(400, 'invalid_input', fotos);
  return { modelo };
}

/**
 * Para a predição no Replicate: 'parou' (cancelada ou já terminada), 'sem_conta' (sem a
 * chave, ou a chave foi recusada: tentar de novo não resolve) ou 'falhou' (passageiro).
 */
async function pararNoReplicate(service: Service, id: string): Promise<'parou' | 'sem_conta' | 'falhou'> {
  const token = await segredo(service, 'REPLICATE_API_TOKEN');
  if (!token) return 'sem_conta';
  try {
    await cancelPrediction(token, id);
    return 'parou';
  } catch (err) {
    console.error('[video-remake] cancelar no Replicate', id, err instanceof Error ? err.message : err);
    return err instanceof ReplicateError && (err.status === 401 || err.status === 403) ? 'sem_conta' : 'falhou';
  }
}

/** Cancela no Replicate; true = cancelada (ou já terminada). */
async function cancelarNoReplicate(service: Service, id: string): Promise<boolean> {
  return (await pararNoReplicate(service, id)) === 'parou';
}

/** Erro do banco para a tela: o teto de vídeos em produção (gatilho director_jobs_guard) tem frase própria. */
function erroDoBanco(error: { message: string }): Response {
  const ativas = /já existem (\d+) produções ativas/i.exec(error.message);
  if (ativas) {
    return errorResponse(
      409, 'limite',
      `Já há ${ativas[1]} vídeos em produção, o máximo ao mesmo tempo. Espere um terminar ou cancele um para gerar outro.`,
    );
  }
  console.error('[video-remake] linha: banco', error.message);
  return errorResponse(500, 'internal', 'Não deu para gravar o vídeo agora. Tente de novo em instantes.');
}

type VideoDaLinha = {
  id: string; status: string; config: Record<string, unknown> | null; artifacts: Record<string, unknown> | null;
  created_by: string | null; updated_at: string;
};

async function carregar(service: Service, id: unknown): Promise<VideoDaLinha | null> {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const { data, error } = await service.from('director_jobs')
    .select('id, status, config, artifacts, created_by, updated_at').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  const job = data as VideoDaLinha | null;
  return job && (job.config as { mode?: unknown } | null)?.mode === 'linha' ? job : null;
}

/**
 * Grava se ninguém escreveu no meio. `updated_at` vai escrito aqui: o gatilho
 * set_updated_at de director_jobs só existe em supabase/sql/director-cron.sql (avulso),
 * não no seed nem nas migrations; o motor da linha também escreve o dele.
 */
async function gravarComGuarda(
  service: Service, job: VideoDaLinha, mudanca: Record<string, unknown>,
): Promise<{ gravou: boolean; erro?: Response }> {
  const { data, error } = await service.from('director_jobs')
    .update({ ...mudanca, updated_at: new Date().toISOString() })
    .eq('id', job.id).eq('updated_at', job.updated_at).select('id');
  if (error) return { gravou: false, erro: erroDoBanco(error) };
  return { gravou: Boolean(data?.length) };
}

async function podeMexer(service: Service, usuario: Usuario, job: VideoDaLinha): Promise<boolean> {
  if (job.created_by && job.created_by === usuario.id) return true;
  const { data } = await service.rpc('has_role', { _user_id: usuario.id, _role: 'admin' });
  return data === true;
}

// ── ações ────────────────────────────────────────────────────────────────────

async function linhaModelos(service: Service, body: Record<string, unknown>): Promise<Response> {
  if (!ehFormato(body.formato)) return errorResponse(400, 'invalid_input', 'Escolha o formato do vídeo.');
  const resolucao = body.resolucao == null ? DEFAULT_SCENE_RESOLUTION : body.resolucao;
  if (typeof resolucao !== 'string' || !/^\w{2,8}$/.test(resolucao)) {
    return errorResponse(400, 'invalid_input', 'Escolha a resolução da cena.');
  }
  return jsonResponse(await modelosDaCena(service, resolucao, body.formato));
}

/**
 * O vídeo novo de `linha_criar` (puro): o config (formato, voz, legenda e, quando veio, a
 * referência de estilo) e a linha com a cena 1, que guarda o plano da referência (o pedido, se
 * é um plano do estilo, senão o primeiro).
 */
export function planoDoVideoNovo(
  pedido: PedidoDeCena, modelo: ModeloDaCena,
  ctx: { formato: Formato; voz: string | null; legenda: Record<string, unknown>; referencia: ReferenciaDoVideo | null },
  agora: string,
): { config: Record<string, unknown>; linha: LinhaDoTempo } {
  const linha = novaLinha();
  const plano = planoDaReferencia(ctx.referencia?.estilo, 1, pedido.plano_da_referencia);
  const cena = comPlanoDaReferencia(cenaDoPedido(pedido, modelo, proximoId(linha), agora), plano);
  const config: Record<string, unknown> = {
    mode: 'linha',
    formato: ctx.formato,
    resolucao: pedido.resolucao,
    voz: ctx.voz ? { brand_voice_id: ctx.voz } : null,
    // a chave que o motor já lê para a voz do vídeo (jobBrandVoice)
    brand_voice_id: ctx.voz,
    ...ctx.legenda,
    ...(ctx.referencia ? { referencia: ctx.referencia } : {}),
  };
  return { config, linha: comCena(linha, cena) };
}

async function linhaCriar(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const formato = lerFormato(body.formato);
  if (typeof formato !== 'string') return errorResponse(400, 'invalid_input', formato.erro);
  const pedido = lerPedidoDeCena(body.cena);
  if (typeof pedido === 'string') return errorResponse(400, 'invalid_input', pedido);
  const legenda = lerLegenda(body.legenda);
  if ('erro' in legenda) return errorResponse(400, 'invalid_input', String(legenda.erro));
  const referencia = lerReferencia(body.referencia);
  if ('erro' in referencia) return errorResponse(400, 'invalid_input', referencia.erro);
  const voz = lerVoz(body.voz);
  if (voz === false) return errorResponse(400, 'invalid_input', 'A voz escolhida não é válida. Escolha outra.');
  if (voz) {
    const linhaDaVoz = await loadBrandVoice(service, voz);
    if (!linhaDaVoz || !voiceRefOf(linhaDaVoz)) {
      return errorResponse(400, 'invalid_input', 'A voz escolhida não está pronta. Escolha outra em Marca › Vozes.');
    }
  }
  const conferido = await conferirPedido(service, pedido, formato, 1, voz);
  if (conferido instanceof Response) return conferido;

  const { config, linha } = planoDoVideoNovo(
    pedido, conferido.modelo, { formato, voz, legenda, referencia: referencia.referencia }, new Date().toISOString(),
  );
  const { data, error } = await service.from('director_jobs').insert({
    brief: { title: tituloDoPedido(pedido.pedido), duracao_alvo_s: pedido.seg },
    config,
    status: 'videos',
    created_by: usuario.id,
    artifacts: { linha },
  }).select('id').single();
  if (error) return erroDoBanco(error);
  return jsonResponse({ job_id: (data as { id: string }).id });
}

/** Até `TRECHO_DO_MP4` bytes do arquivo, pelo pedido com `Range` (servidor que ignora o Range: para no teto). */
async function lerTrecho(url: string, faixa: string, exigeTrecho: boolean): Promise<Uint8Array | null> {
  const r = await fetch(url, { headers: { Range: faixa }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r?.ok || !r.body || (exigeTrecho && r.status !== 206)) {
    await r?.body?.cancel().catch(() => {});
    return null;
  }
  const leitor = r.body.getReader();
  const partes: Uint8Array[] = [];
  let lidos = 0;
  while (lidos < TRECHO_DO_MP4) {
    const { done, value } = await leitor.read();
    if (done || !value) break;
    partes.push(value);
    lidos += value.length;
  }
  await leitor.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(lidos, TRECHO_DO_MP4));
  let at = 0;
  for (const p of partes) {
    if (at >= out.length) break;
    out.set(p.subarray(0, out.length - at), at);
    at += p.length;
  }
  return out;
}

/** Duração e tamanho do vídeo de origem: o começo do arquivo (+faststart); sem o moov nele, o fim. */
async function lerOrigem(service: Service, path: string): Promise<InfoDoMp4 | null> {
  const url = await assinarArquivo(service, BUCKET, path, 120).catch(() => null);
  if (!url) return null;
  const comeco = await lerTrecho(url, `bytes=0-${TRECHO_DO_MP4 - 1}`, false);
  const info = comeco ? lerMp4(comeco) : null;
  if (info?.duracao != null) return info;
  const fim = await lerTrecho(url, `bytes=-${TRECHO_DO_MP4}`, true);
  return fim ? lerMp4(fim) : info;
}

/**
 * Continuar um vídeo pronto do fluxo de hoje: cria um vídeo novo de linha do tempo que
 * começa com ele (o original nunca muda). Quem criou a origem ou admin.
 */
async function linhaContinuar(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const id = body.origem_id;
  if (typeof id !== 'string' || !UUID.test(id)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  const { data, error } = await service.from('director_jobs')
    .select('id, status, brief, config, artifacts, plan, created_by').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  const origem = data as JobDeOrigem | null;
  if (!origem) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  if (origem.created_by !== usuario.id) {
    const { data: admin } = await service.rpc('has_role', { _user_id: usuario.id, _role: 'admin' });
    if (admin !== true) return errorResponse(403, 'forbidden', 'Só quem criou o vídeo ou um administrador continua ele.');
  }
  // a duração que a origem não guardou e a orientação do vídeo enviado: um trecho do arquivo, nunca ele inteiro
  const config = (origem.config ?? {}) as Record<string, unknown>;
  const path = origem.status === 'done' ? publishablePath((origem.artifacts ?? {}) as Record<string, unknown>) : null;
  const medido = path && (duracaoDaOrigem(origem) == null || config.mode === 'remake') ? await lerOrigem(service, path) : null;
  const plano = planoDoContinuar(origem, new Date().toISOString(), medido);
  if (ehRecusa(plano)) return responder(plano);
  const { data: novo, error: erroAoCriar } = await service.from('director_jobs').insert({
    brief: plano.brief, config: plano.config, status: 'videos', created_by: usuario.id, artifacts: { linha: plano.linha },
  }).select('id').single();
  if (erroAoCriar) return erroDoBanco(erroAoCriar);
  return jsonResponse({ job_id: (novo as { id: string }).id });
}

/** A conversão que já existe deste vídeo (o segundo clique abre ela, sem converter de novo). */
async function conversaoQueExiste(service: Service, origemId: string): Promise<string | null> {
  const { data, error } = await service.from('director_jobs').select('id')
    .eq('config->origem->>job_id', origemId).eq('config->origem->>cenas', 'true')
    .is('config->>excluido_em', null).order('created_at', { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return (data?.[0] as { id: string } | undefined)?.id ?? null;
}

/**
 * Teto mensal de vídeo (app_settings.video_budget.monthly_cap_usd, padrão US$ 100): a mesma
 * regra do overMonthlyCap (index.ts) e do assertMonthlyCap do motor. Já usado: 402, sem gastar.
 */
async function tetoDoMesUsado(service: Service): Promise<Response | null> {
  const [{ data: gasto }, { data: ajuste }] = await Promise.all([
    service.rpc('video_month_spend_usd'),
    service.from('app_settings').select('value').eq('key', 'video_budget').maybeSingle(),
  ]);
  const teto = Number((ajuste as { value?: { monthly_cap_usd?: number } } | null)?.value?.monthly_cap_usd ?? 100);
  const usado = Number(gasto ?? 0);
  if (Number.isFinite(teto) && usado >= teto) {
    return errorResponse(402, 'video_budget_exhausted',
      `O teto de gasto com vídeo deste mês (US$ ${teto.toFixed(2)}) já foi usado (US$ ${usado.toFixed(2)}). ` +
      'Um administrador pode aumentar o teto em Ajustes.');
  }
  return null;
}

/** As faixas de grupo que existem no armazenamento (uma listagem por pasta). */
async function faixasQueExistem(service: Service, paths: string[]): Promise<Set<string>> {
  const porPasta = new Map<string, string[]>();
  for (const p of paths) {
    const i = p.lastIndexOf('/');
    porPasta.set(p.slice(0, i), [...(porPasta.get(p.slice(0, i)) ?? []), p.slice(i + 1)]);
  }
  const existem = new Set<string>();
  for (const [pasta, nomes] of porPasta) {
    const { data, error } = await service.storage.from(BUCKET).list(pasta, { limit: 1000 });
    if (error) throw new Error(error.message);
    const ha = new Set((data ?? []).map((o) => o.name));
    for (const n of nomes) if (ha.has(n)) existem.add(`${pasta}/${n}`);
  }
  return existem;
}

/**
 * "Editar na linha do tempo": cria um vídeo novo de linha do tempo com as cenas de um vídeo
 * pronto do Diretor (planoDaLinhaDoClassico). O original não muda. Já convertido: devolve o
 * que existe (`existente: true`), sem gastar. Quem criou o vídeo ou admin; Replicate
 * conectado (é ele que faz o acabamento); teto do mês; o teto de vídeos em produção é o do
 * gatilho do banco (erroDoBanco).
 */
async function linhaDoClassico(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const id = body.origem_id;
  if (typeof id !== 'string' || !UUID.test(id)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  const { data, error } = await service.from('director_jobs')
    .select('id, status, brief, config, artifacts, plan, created_by').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  const origem = data as JobDoClassico | null;
  if (!origem || objeto(origem.config).excluido_em) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  if (origem.created_by !== usuario.id) {
    const { data: admin } = await service.rpc('has_role', { _user_id: usuario.id, _role: 'admin' });
    if (admin !== true) {
      return errorResponse(403, 'forbidden', 'Só quem criou o vídeo ou um administrador abre ele na linha do tempo.');
    }
  }
  const existente = await conversaoQueExiste(service, id);
  if (existente) return jsonResponse({ job_id: existente, existente: true });
  // recusa barata antes das conferências de rede
  const previa = planoDaLinhaDoClassico(origem, new Date().toISOString(), null);
  if (ehRecusa(previa)) return responder(previa);
  if (!(await segredo(service, 'REPLICATE_API_TOKEN'))) return errorResponse(409, 'sem_replicate', MSG_CONVERTER_SEM_REPLICATE);
  const teto = await tetoDoMesUsado(service);
  if (teto) return teto;
  const faixas = await faixasQueExistem(service, faixasDeGrupoDoClassico(origem));
  const plano = planoDaLinhaDoClassico(origem, new Date().toISOString(), faixas);
  if (ehRecusa(plano)) return responder(plano);
  // a cópia é de quem criou o original (o admin que converte o vídeo de outra pessoa mexe nela
  // como admin; a dona continua mexendo no que é dela)
  const { data: novo, error: erroAoCriar } = await service.from('director_jobs').insert({
    brief: plano.brief, config: plano.config, status: 'videos', created_by: origem.created_by ?? usuario.id,
    artifacts: { linha: plano.linha },
  }).select('id').single();
  if (erroAoCriar) return erroDoBanco(erroAoCriar);
  return jsonResponse({ job_id: (novo as { id: string }).id, existente: false });
}

/**
 * Acrescentar (sem `cena_id`, ou `nova: true`) ou refazer uma cena. O modelo, a trava e as
 * chaves são conferidos uma vez; a gravação relê o vídeo e tenta de novo algumas vezes (o
 * motor escreve na linha a cada passo), cancelando antes no Replicate o que o plano manda.
 */
async function linhaCena(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const primeiro = await carregar(service, body.job_id);
  if (!primeiro || excluido(primeiro.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  if (!(await podeMexer(service, usuario, primeiro))) return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
  const linha = linhaDe(primeiro.artifacts);
  if (!linha) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
  const formato = formatoDo(primeiro.config);
  if (!formato) return errorResponse(409, 'conflict', 'Este vídeo não tem o formato gravado. Comece outro vídeo.');
  const cenaPedida = typeof body.cena_id === 'string' ? body.cena_id : '';
  // a cena do vídeo original: só "Tentar de novo" o preparo que falhou (sem pedido de cena)
  if (cenaPedida && linha.cenas[cenaPedida]?.tipo === 'original') {
    return await mudarCenas(service, usuario, body, (l, st, agora) => planoDeTentarOriginal(l, st, cenaPedida, agora));
  }
  // a cena do vídeo aberto na linha do tempo que falhou no acabamento: "Tentar de novo" sem
  // pedido refaz só o acabamento (com pedido, é o refazer de sempre)
  if (cenaPedida && body.cena == null && veioDoClassico(linha.cenas[cenaPedida])) {
    return await mudarCenas(service, usuario, body, (l, st, agora) => planoDeTentarAcabamento(l, st, cenaPedida, agora));
  }
  const pedido = lerPedidoDeCena(body.cena);
  if (typeof pedido === 'string') return errorResponse(400, 'invalid_input', pedido);
  const nova = body.nova === true || !cenaPedida;
  // o estilo da referência é o do vídeo relido a cada tentativa (pode ter mudado no meio)
  const planejar = (l: LinhaDoTempo, status: string, modelo: ModeloDaCena, estilo: EstiloDaReferencia | null) =>
    nova
      ? planoDoAcrescentar(l, status, pedido, modelo, new Date().toISOString(), estilo)
      : planoDoRefazer(l, status, cenaPedida, pedido, modelo, new Date().toISOString(), estilo, formato);
  // recusa barata antes das conferências de rede (o modelo de verdade vem do catálogo)
  const previa = planejar(linha, primeiro.status, { id: pedido.modelo_id } as ModeloDaCena, estiloDoVideo(primeiro.config));
  if (ehRecusa(previa)) return responder(previa);
  const posicao = nova ? linha.ordem.length + 1 : linha.ordem.indexOf(cenaPedida) + 1 || linha.ordem.length + 1;
  const vozId = lerVoz(primeiro.config?.brand_voice_id) || null;
  const falaS = nova ? undefined : falaMedida(linha.cenas[cenaPedida], pedido);
  const conferido = await conferirPedido(service, pedido, formato, posicao, vozId, falaS);
  if (conferido instanceof Response) return conferido;

  const canceladas = new Set<string>();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = tentativa === 0 ? primeiro : await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    const atual = linhaDe(job.artifacts);
    if (!atual) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
    const plano = planejar(atual, job.status, conferido.modelo, estiloDoVideo(job.config));
    if (ehRecusa(plano)) return responder(plano);
    // nunca duas gerações pagas ao mesmo tempo: o que o plano tira do ar é cancelado antes
    for (const id of plano.cancelar) {
      if (canceladas.has(id)) continue;
      if (!(await cancelarNoReplicate(service, id))) return errorResponse(503, 'unavailable', MSG_NAO_PAROU);
      canceladas.add(id);
    }
    const { gravou, erro } = await gravarComGuarda(service, job, {
      artifacts: artifactsDoRefazer(job.artifacts, plano.linha),
      status: plano.status,
      ...(plano.status !== job.status ? { error: null } : {}),
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, job_id: job.id, cena_id: plano.cenaId });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

/**
 * "Juntar de novo" depois de uma junção que falhou: tira a junção e volta a `videos`; o
 * motor junta. Vídeo parado: a junção que ficou rodando e as cenas que ficaram andando
 * saem antes (canceladas no Replicate).
 */
async function linhaJuntar(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const canceladas = new Set<string>();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    if (tentativa === 0 && !(await podeMexer(service, usuario, job))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
    }
    const linha = linhaDe(job.artifacts);
    if (!linha) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
    const revivida = PARADO.includes(job.status) ? aoReviver(linha) : { linha, cancelar: [] };
    const recusada = decidirJuntar(revivida.linha, job.status);
    if (recusada) return responder(recusada);
    for (const id of revivida.cancelar) {
      if (canceladas.has(id)) continue;
      if (!(await cancelarNoReplicate(service, id))) return errorResponse(503, 'unavailable', MSG_NAO_PAROU);
      canceladas.add(id);
    }
    const { gravou, erro } = await gravarComGuarda(service, job, {
      artifacts: artifactsDoRefazer(job.artifacts, { ...revivida.linha, juncao: null }), status: 'videos', error: null,
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, status: 'videos' });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

/**
 * Cancela a cena: a predição que roda no Replicate é cancelada lá (para de cobrar) e a
 * cena fica `cancelada`; o motor não grava por cima. O motor escreve na linha a cada
 * passo: a gravação relê e tenta de novo, cancelando também a predição que tiver começado.
 */
async function linhaCancelar(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const cenaId = typeof body.cena_id === 'string' ? body.cena_id : '';
  const canceladas = new Set<string>();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = await carregar(service, body.job_id);
    if (!job) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    if (tentativa === 0 && !(await podeMexer(service, usuario, job))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
    }
    const linha = linhaDe(job.artifacts);
    const alvo = cenaACancelar(linha, cenaId);
    if (ehRecusa(alvo)) return responder(alvo);
    // sem a geração parada lá, ela seguiria cobrando: a cena não é dada como cancelada (nem a
    // refeita volta à versão em uso). Queda passageira: tentar de novo; sem a conta do
    // Replicate (chave ausente ou recusada), tentar de novo não resolve: conectar
    if (alvo.cancelar && !canceladas.has(alvo.cancelar)) {
      const parada = await pararNoReplicate(service, alvo.cancelar);
      if (parada === 'sem_conta') {
        return errorResponse(412, 'not_connected', MSG_CANCELAR_SEM_REPLICATE, { integration: 'replicate' });
      }
      if (parada === 'falhou') return errorResponse(503, 'unavailable', MSG_CANCELAR_NAO_PAROU);
      canceladas.add(alvo.cancelar);
    }
    const depois = depoisDeCancelar(linha!, alvo.cena, job.status, !alvo.cancelar || canceladas.has(alvo.cancelar));
    const { gravou, erro } = await gravarComGuarda(service, job, {
      artifacts: { ...(job.artifacts ?? {}), linha: depois.linha },
      status: depois.status,
      ...(depois.parou ? { error: null } : {}),
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, status: depois.status });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

/** O tamanho do arquivo no armazenamento (HEAD no link assinado); null = não deu para saber. */
async function bytesDoArquivo(service: Service, path: string): Promise<number | null> {
  try {
    const url = await assinarArquivo(service, BUCKET, path, 60);
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
    const n = Number(r.headers.get('content-length') ?? '');
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** As notas do catálogo dos modelos de edição (a frase do que cada um preserva); vazio na falha. */
async function notasDaEdicao(service: Service): Promise<Record<string, string>> {
  const { data } = await service.from('video_models').select('model_id, notes').eq('capability', 'scene_v2v');
  const notas: Record<string, string> = {};
  for (const r of (data ?? []) as { model_id: string; notes: string | null }[]) if (r.notes) notas[r.model_id] = r.notes;
  return notas;
}

/** O vídeo e a cena de "Mudar um detalhe", com a sessão conferida; Response = a recusa. */
async function videoDaCorrecao(
  service: Service, usuario: Usuario, body: Record<string, unknown>,
): Promise<{ job: VideoDaLinha; cena: CenaDaLinha } | Response> {
  const job = await carregar(service, body.job_id);
  if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  if (!(await podeMexer(service, usuario, job))) return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
  const linha = linhaDe(job.artifacts);
  if (!linha) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
  const cenaId = cenaDoCorpo(body);
  const cena = linha.ordem.includes(cenaId) ? linha.cenas[cenaId] : undefined;
  if (!cena) return errorResponse(404, 'not_found', 'Cena não encontrada neste vídeo.');
  return { job, cena };
}

/**
 * Os modelos de edição para mudar um detalhe desta cena, com o custo nela, o que cada um
 * preserva e o motivo de quem não serve. Só leitura: nada vai ao provedor (o tamanho do
 * clipe é um HEAD no nosso armazenamento).
 */
async function linhaCorrecaoOpcoes(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const lido = await videoDaCorrecao(service, usuario, body);
  if (lido instanceof Response) return lido;
  const recusada = decidirCorrecao(lido.job.status, lido.cena);
  const clipe = recusada ? null : clipeParaCorrigir(lido.cena);
  const [ativos, conectado, bytes, notas] = await Promise.all([
    listActiveModels(service),
    segredo(service, 'REPLICATE_API_TOKEN').then(Boolean),
    clipe ? bytesDoArquivo(service, clipe) : Promise.resolve(null),
    notasDaEdicao(service).catch(() => ({})),
  ]);
  const opcoes = opcoesDaCorrecao(ativos, lido.cena, { conectado, bytes, recusa: recusada?.message ?? null, notas });
  return jsonResponse({ opcoes, motivo: recusada?.message ?? null });
}

/**
 * "Mudar um detalhe" de uma cena pronta: confere o pedido, a cena, a conta do Replicate e o
 * modelo escolhido (duração e tamanho do clipe) uma vez; a gravação relê o vídeo e tenta de
 * novo algumas vezes (o motor escreve na linha a cada passo). O motor envia a correção.
 */
async function linhaCorrigir(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const pedido = lerPedidoDeCorrecao(body);
  if (typeof pedido === 'string') return errorResponse(400, 'invalid_input', pedido);
  const lido = await videoDaCorrecao(service, usuario, body);
  if (lido instanceof Response) return lido;
  const previa = decidirCorrecao(lido.job.status, lido.cena);
  if (previa) return responder(previa);
  const [ativos, conectado, bytes] = await Promise.all([
    listActiveModels(service),
    segredo(service, 'REPLICATE_API_TOKEN').then(Boolean),
    bytesDoArquivo(service, clipeParaCorrigir(lido.cena) as string),
  ]);
  if (!conectado) {
    return errorResponse(412, 'not_connected', 'Conecte o Replicate em Ajustes › Integrações para mudar um detalhe.', {
      integration: 'replicate',
    });
  }
  const opcao = opcoesDaCorrecao(ativos, lido.cena, { conectado, bytes, recusa: null }).find((o) => o.model_id === pedido.model_id);
  if (!opcao) return errorResponse(400, 'invalid_input', 'Este modelo de edição não está disponível agora. Escolha outro.');
  if (!opcao.disponivel) return errorResponse(400, 'invalid_input', `${opcao.motivo ?? 'Este modelo não serve a esta cena.'} Escolha outro.`);

  const cenaId = lido.cena.id;
  const canceladas = new Set<string>();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = tentativa === 0 ? lido.job : await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    const atual = linhaDe(job.artifacts);
    if (!atual) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
    const plano = planoDaCorrecao(
      atual, job.status, cenaId, { texto: pedido.texto, model_id: opcao.model_id, nome: opcao.nome }, opcao.usd,
      new Date().toISOString(),
    );
    if (ehRecusa(plano)) return responder(plano);
    // vídeo parado com cenas presas: o que fica no Replicate é cancelado antes
    for (const id of plano.cancelar) {
      if (canceladas.has(id)) continue;
      if (!(await cancelarNoReplicate(service, id))) return errorResponse(503, 'unavailable', MSG_NAO_PAROU);
      canceladas.add(id);
    }
    const { gravou, erro } = await gravarComGuarda(service, job, {
      artifacts: artifactsDoRefazer(job.artifacts, plano.linha),
      status: plano.status,
      ...(plano.status !== job.status ? { error: null } : {}),
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, job_id: job.id, cena_id: cenaId });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

/**
 * Mexe nas cenas com guarda: relê o vídeo (até três vezes, o motor escreve na linha a cada
 * passo), monta a mudança, cancela no Replicate o que ela tira do ar e grava. O arquivo do
 * vídeo acompanha a linha (`final`: novo, ou sai).
 */
async function mudarCenas(
  service: Service, usuario: Usuario, body: Record<string, unknown>,
  montar: (linha: LinhaDoTempo, status: string, agora: string) => MudancaNaLinha | Recusa,
): Promise<Response> {
  const canceladas = new Set<string>();
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    if (tentativa === 0 && !(await podeMexer(service, usuario, job))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
    }
    if (job.status === 'publishing') return errorResponse(409, 'conflict', 'O vídeo está sendo publicado. Espere terminar.');
    const linha = linhaDe(job.artifacts);
    if (!linha) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
    const m = montar(linha, job.status, new Date().toISOString());
    if (ehRecusa(m)) return responder(m);
    for (const id of m.cancelar) {
      if (canceladas.has(id)) continue;
      if (!(await cancelarNoReplicate(service, id))) return errorResponse(503, 'unavailable', MSG_NAO_PAROU);
      canceladas.add(id);
    }
    // o arquivo de agora entra nas versões antes de sair (vídeo de antes da lista de versões)
    const comAtual = comAsVersoesDe(linha, m.linha);
    const artifacts = artifactsDoRefazer(
      job.artifacts,
      m.final === undefined ? comAtual : m.final === null ? { ...comAtual, final: null } : comMontagem({ ...comAtual, final: m.final }, m.final),
    );
    if (m.final === null) delete artifacts.final;
    else if (m.final) artifacts.final = m.final.path;
    const { gravou, erro } = await gravarComGuarda(service, job, {
      artifacts, status: m.status, ...(m.status !== job.status ? { error: null } : {}),
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, status: m.status });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

const caminhoDe = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 && v.length < 400 && !v.includes('..') ? v : null;

/**
 * "Usar esta versão" (versões do vídeo): `path` = uma montagem deste vídeo, ou `edit_id` = uma
 * edição pronta do Claude dele. A versão escolhida vira a em uso (`artifacts.final` e, na
 * edição, `artifacts.edited`); as cenas voltam a ela quando dá (`planoDeUsarVersao`). Usar uma
 * montagem tira a edição de uso (ela continua em `video_edits` e na lista). Quem criou o vídeo
 * ou um admin. Sem custo: nada é gerado nem juntado.
 */
async function linhaUsarVersao(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const editId = typeof body.edit_id === 'string' && UUID.test(body.edit_id) ? body.edit_id : null;
  const pedido = editId ? null : caminhoDe(body.path);
  if (!editId && !pedido) return errorResponse(400, 'invalid_input', 'Escolha a versão do vídeo.');
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    if (tentativa === 0 && !(await podeMexer(service, usuario, job))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
    }
    const linha = linhaDe(job.artifacts);
    if (!linha) return errorResponse(409, 'conflict', 'Este vídeo não tem cenas. Comece outro vídeo.');
    // as edições prontas deste vídeo: a pedida e os arquivos de onde elas partiram
    const { data: edicoes, error } = await service.from('video_edits')
      .select('id, output_path, source_path').eq('source_id', job.id).eq('status', 'ready');
    if (error) return erroDoBanco(error);
    const prontasDoClaude = ((edicoes ?? []) as { id: string; output_path: string | null; source_path: string | null }[])
      .filter((e) => e.output_path && e.source_path);
    let path: string;
    let editado: { edit_id: string; path: string; source_final: string } | null = null;
    if (editId) {
      const e = prontasDoClaude.find((x) => x.id === editId);
      if (!e) return errorResponse(404, 'not_found', MSG_VERSAO_NAO_ACHADA);
      path = e.source_path as string;
      editado = { edit_id: e.id, path: e.output_path as string, source_final: path };
    } else {
      path = pedido as string;
      const conhecidas = new Set<string>([
        ...(linha.montagens ?? []).map((m) => m.path),
        ...(linha.final?.path ? [linha.final.path] : []),
        ...(typeof job.artifacts?.final === 'string' ? [job.artifacts.final] : []),
        ...prontasDoClaude.map((e) => e.source_path as string),
      ]);
      if (!conhecidas.has(path)) return errorResponse(404, 'not_found', MSG_VERSAO_NAO_ACHADA);
    }
    if (job.artifacts?.final_rebuilding) return errorResponse(409, 'conflict', MSG_VERSAO_ESPERE);
    const plano = planoDeUsarVersao(linha, job.status, montagemDoArquivo(linha, path), new Date().toISOString());
    if (ehRecusa(plano)) return responder(plano);
    // o arquivo de agora entra nas versões antes de sair de uso (vídeo de antes da lista)
    const linhaNova = comAsVersoesDe(linha, plano.linha);
    const artifacts: Record<string, unknown> = {
      ...artifactsDoRefazer(job.artifacts, linhaNova),
      final: path,
    };
    if (editado) artifacts.edited = editado;
    else delete artifacts.edited;
    const { gravou, erro } = await gravarComGuarda(service, job, {
      artifacts,
      ...(plano.restaurou && job.status !== 'done' ? { status: 'done', error: null } : {}),
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, restaurou: plano.restaurou });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

/**
 * A referência de estilo do vídeo (`config.referencia`): grava a conferida por `lerReferencia`,
 * ou tira (`referencia: null`). Não trava depois da primeira cena: vale para as cenas que ainda
 * vão ser geradas (o motor lê ao enviar), e não mexe em cena nenhuma (a que já foi ao modelo
 * fica como foi; o plano guardado em cada cena fica, e o motor confere se ainda é do estilo).
 * Quem criou o vídeo ou um admin. Responde a referência gravada e o que a lista fechada tirou.
 */
async function linhaReferencia(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  // tirar é `null` explícito: sem o campo, nada a gravar
  if (body.referencia === undefined) return errorResponse(400, 'invalid_input', MSG_REFERENCIA_INVALIDA);
  const lida = lerReferencia(body.referencia);
  if ('erro' in lida) return errorResponse(400, 'invalid_input', lida.erro);
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const job = await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    if (tentativa === 0 && !(await podeMexer(service, usuario, job))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
    }
    const { gravou, erro } = await gravarComGuarda(service, job, {
      config: { ...(job.config ?? {}), referencia: lida.referencia },
    });
    if (erro) return erro;
    if (gravou) return jsonResponse({ ok: true, referencia: lida.referencia, fora: lida.fora });
  }
  return errorResponse(409, 'conflict', MSG_MUDOU);
}

/**
 * A prévia do que vai ao modelo nesta cena com o estilo da referência (`previaDoEstilo`). Só
 * leitura, sem custo: nada vai a provedor nem é gravado. Com `job_id` (o vídeo já existe), a
 * referência e o formato são os do vídeo, como o motor lê ao enviar; só quem criou o vídeo ou um
 * admin. Sem `job_id` (a primeira cena, o vídeo ainda não foi criado), a `referencia` do corpo,
 * conferida como no `linha_referencia`.
 */
async function linhaPreviaEstilo(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  const cena = lerCenaDaPrevia(body.cena);
  if (typeof cena === 'string') return errorResponse(400, 'invalid_input', cena);
  if (body.job_id != null) {
    const job = await carregar(service, body.job_id);
    if (!job || excluido(job.config)) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
    if (!(await podeMexer(service, usuario, job))) return errorResponse(403, 'forbidden', MSG_SEM_PERMISSAO);
    return jsonResponse(previaDoEstilo(cena, estiloDoVideo(job.config), formatoDo(job.config) ?? cena.formato));
  }
  const lida = lerReferencia(body.referencia);
  if ('erro' in lida) return errorResponse(400, 'invalid_input', lida.erro);
  return jsonResponse(previaDoEstilo(cena, lida.referencia?.estilo ?? null));
}

const cenaDoCorpo = (body: Record<string, unknown>) => (typeof body.cena_id === 'string' ? body.cena_id : '');

/** Despacho das ações `linha_*` (o index.ts confere a sessão antes). */
export async function handleLinha(service: Service, usuario: Usuario, body: Record<string, unknown>): Promise<Response> {
  try {
    switch (body.action) {
      case 'linha_modelos':
        return await linhaModelos(service, body);
      case 'linha_criar':
        return await linhaCriar(service, usuario, body);
      case 'linha_cena':
        return await linhaCena(service, usuario, body);
      case 'linha_cancelar':
        return await linhaCancelar(service, usuario, body);
      case 'linha_juntar':
        return await linhaJuntar(service, usuario, body);
      case 'linha_continuar':
        return await linhaContinuar(service, usuario, body);
      case 'linha_do_classico':
        return await linhaDoClassico(service, usuario, body);
      case 'linha_ordenar':
        return await mudarCenas(service, usuario, body, (l, st, agora) => planoDaOrdem(l, st, body.ordem, agora));
      case 'linha_apagar':
        return await mudarCenas(service, usuario, body, (l, st, agora) => planoDoApagar(l, st, cenaDoCorpo(body), agora));
      case 'linha_restaurar':
        return await mudarCenas(
          service, usuario, body, (l, st, agora) => planoDoRestaurar(l, st, cenaDoCorpo(body), body.posicao, agora),
        );
      case 'linha_usar_versao':
        return await linhaUsarVersao(service, usuario, body);
      case 'linha_versao':
        return await mudarCenas(service, usuario, body, (l, st, agora) => planoDaVersao(l, st, cenaDoCorpo(body), body.versao, agora));
      case 'linha_correcao_opcoes':
        return await linhaCorrecaoOpcoes(service, usuario, body);
      case 'linha_corrigir':
        return await linhaCorrigir(service, usuario, body);
      case 'linha_referencia':
        return await linhaReferencia(service, usuario, body);
      case 'linha_previa_estilo':
        return await linhaPreviaEstilo(service, usuario, body);
      default:
        return errorResponse(400, 'invalid_input', 'Ação da linha do tempo desconhecida.');
    }
  } catch (err) {
    console.error('[video-remake] linha', body.action, err instanceof Error ? err.message : String(err));
    return errorResponse(500, 'internal', 'Não deu para fazer isso agora. Tente de novo em instantes.');
  }
}
