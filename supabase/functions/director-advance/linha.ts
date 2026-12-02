// director-advance/linha.ts — o motor do vídeo em linha do tempo (config.mode = 'linha').
// Desenho: docs/video-linha-do-tempo-plano.md (seções 2 e 3); orientação do lote 1:
// docs/video-linha-do-tempo-lote1.md (Parte B, B2).
//
// Um passo por chamada, sempre na cena ativa (a primeira da ordem que ainda anda):
// narrar → gerar → juntar_fala → legendar → concluir (passoSeguinte, em
// _shared/linha-do-tempo.ts, decide pelo que a cena já tem; no "Mudar um detalhe", corrigir
// entra no lugar de gerar). Cada passo grava na
// própria cena: o que está rodando no provedor fica em `cena.pendente`, nunca em
// chaves soltas de `artifacts` (colidiriam entre cenas).
//
// Este arquivo não importa do index.ts: recebe uma caixa de ferramentas montada lá
// com as funções que já existem (o desenho de EditIo em _shared/video-edit-engine.ts),
// e os testes passam ferramentas de mentira. O que é job inteiro no index.ts
// (legendarNoServidor lê artifacts.master e chama finishJob; montarNoServidor junta
// todas as cenas) não é chamado: aqui ficam os mesmos primitivos, aplicados à cena.
//
// Gravação: relê a linha, confere que a cena é a mesma tentativa (pedida_em) e ainda
// anda (cancelada no meio de um passo não é sobrescrita), mexe só em `artifacts.linha`
// (e em `artifacts.final` ao concluir) e grava com conferência de `updated_at`.
//
// O formato do vídeo vem de `config.formato`: nada aqui fixa vertical ou tamanho. A
// legenda usa o buildAss de hoje como está (desenhado para o vertical; o lote 1 só
// cria vídeo vertical).

import type { EstiloDaReferencia } from '../_shared/estilo-da-referencia.ts';
import { fichaDe, type FichaDeVideo } from '../_shared/fichas-de-video.ts';
import { cortouParaCaber, limiteDoPedido } from '../_shared/limites-de-texto.ts';
import {
  caminhoDoFinal, caminhos, cenaAnterior, type CenaDaLinha, comCena, comMilhar, comMontagem, conteudoMudou, type EnvioGravado,
  type EstadoDaCena, estiloDoVideo, type EstiloNoEnvio, type Formato, idsParaJuntar, type JuncaoDaLinha, type LinhaDoTempo,
  montagemDasProntas,
  numeroDaCena, type PassoDaCena, passoSeguinte, planoDaReferencia, prontas, proximoFinal, TAMANHO_DO_VIDEO, tamanhoDoVideo,
  voltarParaEmUso,
} from '../_shared/linha-do-tempo.ts';
import { ALVO_LUFS, paraCogFfmpeg } from '../_shared/montagem-ffmpeg.ts';
import { cortarMp3, ganhoMp3, mp3Seconds, narrationTrack, primeiroCabecalho } from '../_shared/mp3-faixa.ts';
import { type MedidaDetalhe, passosPara } from '../_shared/mp3-volume.ts';
import { estiloNaCena, promptDaCena, type PlanoDeCena, textoComEstilo } from '../_shared/prompt-de-cena.ts';
import { firstOutputUrl, modeloSaiu, MSG_MODELO_SAIU, ReplicateError } from '../_shared/replicate.ts';
import { parseSttOutput } from '../_shared/stt.ts';
import {
  type CostBasis, missingRequiredInputs, renderInputTemplate, resolveDuration, sceneResolution, type VideoModelEntry,
} from '../_shared/video-catalog.ts';
import type { SpeechResult, VoiceRef } from '../_shared/voices.ts';
import { inputDaCena } from './input-da-cena.ts';

// ── contrato com o index.ts ──────────────────────────────────────────────────

/** O que o motor lê do job (o `Job` do index.ts tem tudo isso). */
export interface VideoNoMotor {
  id: string;
  config: Record<string, unknown>;
  artifacts: Record<string, unknown>;
  costs: Record<string, unknown>;
}

/** Palavra com tempo (a `Word` do index.ts, a `SttWord` de _shared/stt.ts). */
export type Palavra = { text: string; start: number; end: number };

/** Estilo da legenda (o `CaptionCfg` do index.ts). */
export interface EstiloDaLegenda {
  style: string;
  position: string;
  accent: string;
}

/** Constantes da montagem de hoje, passadas pelo index.ts (uma fonte só). */
export interface RegrasDaLinha {
  /** RP_PENDING_DEADLINE_MS: clipe e merge no Replicate */
  prazoDoClipeMs: number;
  /** PENDING_DEADLINE_MS: a transcrição do catálogo; passou, vai a ElevenLabs direto */
  prazoDaTranscricaoMs: number;
  /** LEGENDA_PRAZO_MS: legenda e volume no cog-ffmpeg */
  prazoDaLegendaMs: number;
  /** MONTAGEM_FOLGA_S: silêncio além da cena na faixa da fala */
  folgaDaFalaS: number;
  /** MONTAGEM_GANHO_VOZ: volume da fala no merge */
  ganhoDaVoz: number;
  /** os passos de volume da voz de montarNoServidor (passosPara) */
  passosDaVoz: { alvoDb: number; picoMaxDb: number; min: number; max: number; semMedida: number };
  /** FFMPEG_SAIDA_NOME e FFMPEG_SAIDA_CAMINHO: o arquivo que o cog-ffmpeg sobe como output1 */
  saidaDoFfmpeg: { nome: string; caminho: string };
}

/**
 * A caixa de ferramentas: cada uma é uma função que já existe no index.ts (o nome
 * dela no comentário). Montada lá, de mentira nos testes.
 */
export interface FerramentasDaLinha<J extends VideoNoMotor = VideoNoMotor> {
  /** replicateToken (sem token: NotConnectedError com a frase de Ajustes) */
  tokenDoReplicate(): Promise<string>;
  /** replicateSceneEntry */
  modeloDeCena(modelId: string): Promise<VideoModelEntry>;
  /**
   * A primeira metade de createCatalogPrediction: cria (webhook desta função), aposenta o
   * modelo que saiu e traduz o erro. O custo vai à parte (somarCusto): lá a gravação do
   * custo vem junto e, se falha, o id da predição paga se perde.
   */
  criarPredicao(token: string, entry: VideoModelEntry, input: Record<string, unknown>): Promise<{ id: string }>;
  /** A segunda metade de createCatalogPrediction: soma a estimativa em costs.replicate_usd_est. */
  somarCusto(job: J, entry: VideoModelEntry, basis: CostBasis): Promise<void>;
  /**
   * enviarCorrecao (correcao.ts): o clipe cru ao modelo de edição (scene_v2v), com o modelo
   * que saiu do Replicate aposentado e a frase do provedor traduzida, como no editVideo.
   * Não grava nada: devolve a predição, o modelo, o custo estimado e o texto em inglês.
   */
  enviarCorrecao(
    token: string,
    pedido: { clipPath: string; dur_s: number; texto: string; resolucao: string; model_id: string; texto_en?: string },
  ): Promise<{ rp_id: string; model_id: string; usd: number | null; texto_en: string }>;
  /** Soma em costs.replicate_usd_est um custo já estimado (o da correção). */
  somarUsd(job: J, usd: number): Promise<void>;
  /** replicateCheck: url pronta; null rodando; erro com frase (moderação, rosto real, modelo) */
  consultarClipe(token: string, id: string): Promise<string | null>;
  /** getPrediction: a predição inteira (o cog-ffmpeg devolve dois arquivos) */
  lerPredicao(token: string, id: string): Promise<{ status: string; output: unknown; error: string | null }>;
  /** cancelPrediction */
  cancelarPredicao(token: string, id: string): Promise<void>;
  /** aposentarModelo */
  aposentarModelo(modelId: string): Promise<void>;
  /** enviarMerge (util_audio_merge com as regras da montagem) */
  enviarMerge(job: J, token: string, args: { video: string; audio: string; replace: boolean; volume: number }): Promise<string>;
  /** assertMonthlyCap */
  tetoDoMes(): Promise<void>;
  /** sign */
  assinar(path: string, segundos: number): Promise<string>;
  /**
   * A foto do apresentador (retrato, senão a primeira do pacote) assinada no bucket da marca,
   * só com a autorização registrada (`brand_avatars.consent_at`); sem ela, ou sem foto,
   * ErroDaCena com a frase da tela.
   */
  fotoDoApresentador(avatarId: string, segundos: number): Promise<string>;
  /** putObject */
  gravarArquivo(path: string, bytes: Uint8Array, tipo: string): Promise<void>;
  /** fetchBytes */
  baixar(url: string): Promise<Uint8Array>;
  /** saveReplicateClip */
  guardarDoProvedor(url: string, path: string): Promise<void>;
  /** a voz do vídeo de cenas sem apresentador: jobBrandVoice → narrationVoiceRef */
  vozDoVideo(job: J): Promise<VoiceRef>;
  /** speak (falaPorExtenso + ElevenLabs/HeyGen) */
  falar(texto: string, voz: VoiceRef, idioma: string | null): Promise<SpeechResult>;
  /** medirMp3Detalhe */
  medirMp3(arquivos: Uint8Array[]): Promise<MedidaDetalhe>;
  /** captionsLanguage */
  idiomaDaLegenda(job: J): string | null;
  /** captionsFor */
  estiloDaLegenda(job: J): Promise<EstiloDaLegenda>;
  /** brandAccent */
  corDaMarca(): Promise<string | null>;
  /** buildAss */
  montarAss(palavras: Palavra[], estilo: EstiloDaLegenda, tela?: { w: number; h: number }): string;
  /** resolveModel de um utilitário do catálogo (a junção usa o util_concat, como montarNoServidor) */
  modeloUtil(capability: 'util_concat'): Promise<VideoModelEntry>;
  /** o util_captions do catálogo quando é o cog-ffmpeg, senão COG_FFMPEG */
  modeloDaLegenda(): Promise<VideoModelEntry>;
  /** catalogSttEntry */
  modeloDeTranscricao(): Promise<VideoModelEntry | null>;
  /** sttWords (Scribe v2 direto da ElevenLabs) */
  transcreverDireto(url: string, idioma: string | null): Promise<Palavra[]>;
  /** signFont */
  assinarFonte(nome: string): Promise<string>;
  regras: RegrasDaLinha;
  /** relógio (testes) */
  agora?: () => number;
}

// ── estado ───────────────────────────────────────────────────────────────────

/** Status do job em que o motor anda a linha (o resto é parado ou de outra fila). */
const ANDANDO = ['queued', 'videos'];
/** Estados de cena que ainda andam (pronta, falhou, cancelada e sugestão param). */
const ATIVOS: readonly EstadoDaCena[] = ['fila', 'narrando', 'gerando', 'finalizando'];
const TENTATIVAS_DE_GRAVAR = 3;

/**
 * O que o motor guarda em `cena.pendente` além do tipo da tela: `rp_id` (o mesmo id,
 * na chave que prediccoesDoJob procura: cancelar o vídeo inteiro cancela no Replicate),
 * `fase` (a legenda tem a transcrição, o ASS pronto e o ffmpeg), `ass` (o arquivo da
 * legenda, guardado uma vez) e `aviso` (a legenda que não vai sair). Pendente sem `id`
 * marca só o começo do passo (o prazo do erro passageiro antes de enviar algo pago).
 */
type Pendente = NonNullable<CenaDaLinha['pendente']> & {
  rp_id?: string;
  fase?: 'transcricao' | 'ass' | 'ffmpeg';
  ass?: string;
  aviso?: string;
  /** o passo final já foi reenviado uma vez porque o arquivo expirou no provedor */
  reenviado?: boolean;
};

/** Frase de erro já pronta para a tela (escrita aqui). */
export class ErroDaCena extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErroDaCena';
  }
}

const FRASE_MODERACAO =
  'O filtro de conteúdo do próprio modelo barrou esta cena. Mude o pedido ou escolha outro modelo e refaça a cena.';
const FRASE_RECUSA = 'O modelo recusou o pedido desta cena. Mude o pedido ou escolha outro modelo e refaça a cena.';
const FRASE_MODELO_SAIU = 'Este modelo saiu do Replicate: o fornecedor parou de oferecer. Escolha outro modelo e refaça a cena.';
const FRASE_FALA_NAO_MP3 =
  'A voz escolhida devolveu um áudio que o servidor não junta ao clipe. Escolha uma voz da ElevenLabs e refaça a cena.';
const FRASE_SEM_IMAGEM = 'A imagem de começo desta cena não foi encontrada. Envie outra ou use só do texto e refaça a cena.';
const FRASE_SEM_FORMATO = 'Este vídeo não tem o formato gravado. Comece outro vídeo.';
const FRASE_SEM_CENAS = 'Este vídeo não tem cenas. Comece outro vídeo.';
const FRASE_REPLICATE_OCUPADO =
  'O Replicate não aceitou a cena agora (limite de pedidos ou instabilidade). Tente refazer a cena em alguns minutos.';
const FRASE_SEM_ANTERIOR = "A primeira cena não tem cena anterior para continuar. Mude o começo para 'Só do texto'.";
const FRASE_JUNCAO = 'Não deu para juntar as cenas no arquivo do vídeo. As cenas estão guardadas: clique em "Juntar de novo".';
const FRASE_SEM_HIGGSFIELD = 'Cenas do Higgsfield ainda não estão disponíveis na linha do tempo. Escolha outro modelo e refaça a cena.';

/** Frase de reserva por passo, quando o erro não é uma frase pronta. */
const FRASE_ORIGINAL = 'Não deu para preparar o vídeo original. Clique em "Tentar de novo".';

// O Replicate guarda o arquivo pronto por cerca de 1 h. Com o app fechado o motor para (o
// app é o relógio) e, ao voltar, o arquivo pode ter sumido: a frase diz a causa e o próximo
// passo, e a cena (ou a junção) não fica tentando baixar o que não existe mais.
export const FRASE_CLIPE_EXPIROU = 'O vídeo desta cena ficou pronto enquanto o app estava fechado e o arquivo expirou no provedor. ' +
  'Gere a cena de novo e deixe o app aberto até ela terminar.';
const FRASE_ACABAMENTO_EXPIROU = 'O acabamento desta cena ficou pronto enquanto o app estava fechado e o arquivo expirou no provedor. ' +
  'Tente de novo (o clipe já pago é reaproveitado) e deixe o app aberto até ela terminar.';
const FRASE_ORIGINAL_EXPIROU = 'O vídeo original ficou pronto enquanto o app estava fechado e o arquivo expirou no provedor. ' +
  'Clique em "Tentar de novo" e deixe o app aberto até terminar.';
const FRASE_JUNCAO_EXPIROU = 'A junção das cenas ficou pronta enquanto o app estava fechado e o arquivo expirou no provedor. ' +
  'Clique em "Juntar de novo" e deixe o app aberto até terminar.';
const quadroExpirou = (n: number) => `O último quadro da cena ${n} ficou pronto enquanto o app estava fechado e expirou no provedor. ` +
  'Refaça esta cena e deixe o app aberto até ela terminar.';

const RESERVA: Record<PassoDaCena, string> = {
  adotar: FRASE_ORIGINAL,
  narrar: 'Não deu para gerar a narração desta cena. Tente refazer a cena.',
  gerar: 'Não deu para gerar esta cena no modelo. Tente refazer a cena; se repetir, escolha outro modelo.',
  corrigir: 'O modelo de edição não devolveu a cena. Tente de novo; se repetir, escolha outro modelo.',
  juntar_fala: 'Não deu para juntar a fala ao clipe. Tente refazer a cena.',
  legendar: 'Não deu para finalizar esta cena. Tente refazer a cena.',
  concluir: 'Não deu para concluir esta cena. Tente refazer a cena.',
};

/** As duas fontes que comandoFfmpegFinal copia de file3 e file4 (as mesmas de legendarNoServidor). */
const FONTES = ['Montserrat-ExtraBold.ttf', 'BebasNeue-Regular.ttf'] as const;

const errText = (err: unknown) => String(err instanceof Error ? err.message : err);
const temFala = (fala: string | null | undefined) => (fala ?? '').trim().length > 0;
const emSegundos = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(1).replace('.', ','));

/** O ReplicateError por trás do erro (direto ou em `cause`, como replicateCause do index.ts). */
function causaReplicate(err: unknown): ReplicateError | null {
  if (err instanceof ReplicateError) return err;
  const cause = err instanceof Error ? (err as { cause?: unknown }).cause : undefined;
  return cause instanceof ReplicateError ? cause : null;
}
const transiente = (err: unknown) => causaReplicate(err)?.retryable === true;
/**
 * A predição terminou bem e sem arquivo (replicateCheck: "terminou sem arquivo de vídeo"):
 * depois de ~1 h o provedor devolve "succeeded" sem a saída. É o mesmo que expirado.
 */
const terminouSemArquivo = (err: unknown) => /terminou sem arquivo/i.test(errText(err));
/** O download do arquivo pronto deu 404/410: o provedor já apagou o arquivo. */
const arquivoExpirou = (err: unknown) => {
  const rp = causaReplicate(err);
  return !!rp && (rp.status === 404 || rp.status === 410) && !rp.retryable;
};

/** A linha gravada no job, se tem o formato da v1. */
export function linhaDe(artifacts: unknown): LinhaDoTempo | null {
  const l = (artifacts as { linha?: unknown } | null)?.linha as LinhaDoTempo | undefined;
  if (!l || l.v !== 1 || !Array.isArray(l.ordem) || !l.cenas || typeof l.cenas !== 'object') return null;
  return l;
}

/** A cena que anda agora: a que já saiu da fila; sem nenhuma, a primeira `fila` da ordem. */
export function cenaAtiva(linha: LinhaDoTempo): CenaDaLinha | null {
  const cenas = linha.ordem.map((id) => linha.cenas[id]).filter((c): c is CenaDaLinha => !!c && ATIVOS.includes(c.estado));
  // a que já saiu da fila (narrando, gerando, finalizando, ou com algo no provedor) vem
  // antes de qualquer `fila`: uma cena refeita no começo da ordem espera a vez, nunca
  // duas cenas pagas ao mesmo tempo
  return cenas.find((c) => c.estado !== 'fila' || !!c.pendente) ?? cenas[0] ?? null;
}

/** Status do job quando nenhuma cena anda: pronto com cena pronta; senão falhou ou cancelado. */
export function fechoDaLinha(linha: LinhaDoTempo): { status: string; error: string | null } {
  if (prontas(linha).length) return { status: 'done', error: null };
  const falhas = linha.ordem.map((id) => linha.cenas[id]).filter((c) => c?.estado === 'falhou');
  if (falhas.length) return { status: 'failed', error: falhas[falhas.length - 1].erro ?? RESERVA.gerar };
  return { status: 'canceled', error: null };
}

/** `config.formato` como o tela gravou ("W:H"); null sem formato. */
function formatoDo(config: Record<string, unknown>): Formato | null {
  const f = config.formato;
  return typeof f === 'string' && /^\d+:\d+$/.test(f) ? (f as Formato) : null;
}

/** Texto de erro do motor de hoje no vocabulário da linha do tempo (lá é "Retomar produção"). */
function naLinha(frase: string): string {
  return frase
    .replace(/"Retomar produção"/g, '"Refazer a cena"')
    .replace(/crie o vídeo de novo/g, 'refaça a cena');
}

/** Começos de frase que o index.ts já escreve para a tela (sem texto cru do provedor). */
const FRASE_PRONTA = /^(?:(?:Replicate|ElevenLabs|HeyGen|Higgsfield): |O teto de gasto |A voz |O filtro |O modelo |Este modelo )/;

/**
 * A frase da cena que falhou: a do motor quando é uma frase pronta, a nossa quando é
 * erro conhecido do Replicate (o 422 traz o texto cru do modelo), senão a reserva
 * do passo. O texto cru vai só ao log.
 */
export function fraseDaCena(err: unknown, passo: PassoDaCena): string {
  if (err instanceof ErroDaCena) return err.message;
  const rp = causaReplicate(err);
  if (rp) {
    if (modeloSaiu(err) || rp.message === MSG_MODELO_SAIU) return FRASE_MODELO_SAIU;
    if (rp.code === 'moderation') return FRASE_MODERACAO;
    if (rp.code === 'auth') return naLinha(rp.message);
    if (rp.code === 'input') return FRASE_RECUSA;
    return RESERVA[passo];
  }
  const msg = errText(err);
  if (err instanceof Error && err.name === 'NotConnectedError') return naLinha(msg);
  if (FRASE_PRONTA.test(msg) && !/\(HTTP \d{3}\)|predição|prediction/i.test(msg)) return naLinha(msg);
  return RESERVA[passo];
}

/** URLs da saída de uma predição (texto, lista ou objeto, como o cog-ffmpeg devolve). */
export function urlsDaSaida(output: unknown): string[] {
  const urls: string[] = [];
  const ver = (v: unknown, fundo: number) => {
    if (typeof v === 'string') { if (/^https?:\/\//.test(v)) urls.push(v); return; }
    if (fundo > 2 || !v || typeof v !== 'object') return;
    for (const x of Array.isArray(v) ? v : Object.values(v)) ver(x, fundo + 1);
  };
  ver(output, 0);
  return [...new Set(urls)];
}

/** O vídeo e o último quadro devolvidos pelo cog-ffmpeg (a ordem das saídas não é documentada). */
export function saidasDoFfmpeg(output: unknown): { video: string | null; quadro: string | null } {
  const urls = urlsDaSaida(output);
  const png = (u: string) => /\.png(?:[?#]|$)/i.test(u);
  return { video: urls.find((u) => !png(u)) ?? null, quadro: urls.find(png) ?? null };
}

/** Trecho sh que mede a loudness integrada de `arquivo` e põe em G o ganho até o alvo (o de montagem-ffmpeg.ts). */
function medirGanho(arquivo: string, min: number, max: number): string {
  return `I=$(ffmpeg -hide_banner -nostats -i ${arquivo} -vn -af ebur128 -f null - 2>&1 ` +
    `| sed -n "s/^ *I: *\\(-\\{0,1\\}[0-9.]*\\) LUFS.*/\\1/p" | tail -n 1); ` +
    `G=$(awk "BEGIN{ if (\\"$I\\"==\\"\\") g=0; else g=${ALVO_LUFS}-(\\"$I\\"+0); ` +
    `if (g>${max}) g=${max}; if (g<${min}) g=${min}; printf \\"%.1f\\", g }"); echo "LUFS=$I GANHO=$G"; `;
}

const LIMITADOR = 'alimiter=limit=0.89:level=false:attack=2:release=40'; // pico de amostra em −1 dBFS
/** Áudio de toda cena: AAC 48 kHz estéreo (a junção copia sem misturar formatos). */
const AUDIO_DA_CENA = '-c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart';
/** Quadros por segundo de toda cena. */
const QUADROS_POR_SEGUNDO = 30;

/**
 * O comando do passo final da cena de linha do tempo (próprio daqui: o comandoFfmpegFinal
 * de _shared/montagem-ffmpeg.ts copia o vídeo quando não há legenda, e o fluxo de hoje
 * depende disso). Primeiro o último quadro, lido do clipe de entrada (sem legenda; falhar
 * nele não para o resto). Depois o vídeo SEMPRE reencodado no tamanho do vídeo (`scale`
 * + `pad`, proporção preservada, 30 quadros por segundo, yuv420p), com a legenda por cima
 * (o ASS é desenhado para 1080×1920 e o libass escala) e o volume em duas passadas de
 * "mede → ganho → limitador", como a montagem de hoje. Sem aspas simples dentro (vai
 * entre aspas simples no `sh -c`). `dir` é a pasta dos arquivos (/tmp no modelo).
 */
export function comandoDaCena(
  comLegenda: boolean, saidaVideo: string, saidaQuadro: string, tamanho: { w: number; h: number }, dir = '/tmp',
): string {
  const { w, h } = tamanho;
  const fontes = `mkdir -p ${dir}/fontes; cp ${dir}/file3 ${dir}/fontes/Montserrat-ExtraBold.ttf; ` +
    `cp ${dir}/file4 ${dir}/fontes/BebasNeue-Regular.ttf; cp ${dir}/file2 ${dir}/legenda.ass; `;
  const quadro = `ffmpeg -y -nostats -loglevel error -i ${dir}/file1 -map 0:v:0 -update 1 ${saidaQuadro} || true; `;
  const filtros = [
    `scale=${w}:${h}:force_original_aspect_ratio=decrease`,
    `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black`,
    'setsar=1',
    `fps=${QUADROS_POR_SEGUNDO}`,
    'format=yuv420p',
    ...(comLegenda ? [`ass=${dir}/legenda.ass:fontsdir=${dir}/fontes`] : []),
  ].join(',');
  const passo1 = `${dir}/passo1.mp4`;
  return `sh -c 'set -e; ${quadro}${comLegenda ? fontes : ''}` +
    medirGanho(`${dir}/file1`, -12, 18) +
    `ffmpeg -y -nostats -i ${dir}/file1 -map 0:v:0 -map 0:a:0? -vf "${filtros}" -c:v libx264 -preset veryfast -crf 19 ` +
    `-af "volume=\${G}dB,${LIMITADOR}" ${AUDIO_DA_CENA} ${passo1}; ` +
    medirGanho(passo1, -6, 8) +
    `ffmpeg -y -nostats -i ${passo1} -c:v copy -af "volume=\${G}dB,${LIMITADOR}" ${AUDIO_DA_CENA} ${saidaVideo}; ` +
    `ls -la ${saidaVideo}'`;
}

/**
 * O último quadro de um clipe numa execução própria do cog-ffmpeg (o comando do lote 0,
 * sem gasto): para a cena que começa do fim da anterior quando o passo final da anterior
 * não devolveu o quadro.
 */
export function comandoDoQuadro(saidaQuadro: string, dir = '/tmp'): string {
  return `sh -c 'set -e; ffmpeg -y -nostats -loglevel error -i ${dir}/file1 -map 0:v:0 -update 1 ${saidaQuadro}; ` +
    `ls -la ${saidaQuadro}'`;
}

/**
 * O estilo da referência do vídeo nesta cena (fase 1: só pelo texto que vai ao modelo),
 * calculado UMA vez com a ficha de verdade, antes da conferência do corte (que monta o envio
 * também com a ficha sem teto: o trecho tem que ser o mesmo nas duas montagens). O plano é o da
 * cena, se ainda é um plano do estilo; senão o padrão pela posição dela (`ordem`, 1 = primeira).
 * `estiloNaCena` decide o trecho e o que fica de fora, com quem está em cena (`calado` e
 * `comPessoa` exatos, como o envio monta).
 *
 * null = o vídeo não tem referência, ou a cena vai com mais de um plano numa geração: o teto e
 * a conferência do máximo de `estiloNaCena` medem uma cena de um plano, e esse envio com estilo
 * ainda não foi medido (hoje a linha do tempo manda sempre um plano).
 */
export function estiloDaCena(
  cena: Pick<CenaDaLinha, 'pedido' | 'fala' | 'pessoas' | 'plano_da_referencia'>,
  estilo: EstiloDaReferencia | null,
  ctx: { ficha: FichaDeVideo; comImagem: boolean; formato?: Formato; ordem: number; planosDaCena?: number },
): EstiloNoEnvio | null {
  if (!estilo || (ctx.planosDaCena ?? 1) !== 1) return null;
  const plano = planoDaReferencia(estilo, ctx.ordem, cena.plano_da_referencia);
  if (plano === undefined) return null;
  const { texto, fora } = estiloNaCena(ctx.ficha, cena.pedido, estilo, {
    plano,
    comImagem: ctx.comImagem,
    ...(ctx.formato ? { formato: ctx.formato } : {}),
    calado: cena.pessoas && temFala(cena.fala),
    comPessoa: cena.pessoas,
  });
  return { plano, trecho: texto, fora };
}

/**
 * O que vai ao modelo: o texto da pessoa como a ação do plano, escrito como a ficha pede. Com o
 * estilo da referência (`estiloDaCena`), o trecho dele vai depois do texto da pessoa
 * (`textoComEstilo`) e fica gravado em `envio.estilo`; sem ele, o envio de sempre, igual.
 */
export function envioDaCena(
  cena: Pick<CenaDaLinha, 'pedido' | 'fala' | 'pessoas'> & Partial<Pick<CenaDaLinha, 'referencias'>>,
  entry: Pick<VideoModelEntry, 'model_id' | 'limits'>,
  segundos: number,
  comImagem: boolean,
  formato?: Formato,
  /** a ficha do modelo (sem ela, a do catálogo); a conferência do corte passa a mesma sem teto */
  ficha: FichaDeVideo = fichaDe(entry.model_id, entry.limits),
  /** o estilo da referência nesta cena, já decidido com a ficha de verdade; null = sem referência */
  estilo: EstiloNoEnvio | null = null,
): EnvioGravado {
  const plano: PlanoDeCena = {
    idx: 1,
    dur_s: segundos,
    acao: estilo?.trecho ? textoComEstilo(cena.pedido, estilo.trecho) : cena.pedido,
    descricao_completa: '',
    com_personagem: cena.pessoas,
    // a fala vai só para a trava "narração nunca no prompt"
    fala: cena.fala,
  };
  const envio = promptDaCena(ficha, [plano], {
    dur_s: segundos,
    comImagemInicial: comImagem,
    // as fotos que guiam a cena (só em modelo de referência), citadas pelo papel de cada uma
    referencias: cena.referencias?.length ?? 0,
    ...(cena.referencias?.length ? { papeis_das_referencias: cena.referencias.map((r) => r.papel) } : {}),
    elenco: '',
    look: '',
    // gente em cena com narração por cima: boca fechada (a fala entra pela narração)
    calado: cena.pessoas && temFala(cena.fala),
    modelo: entry.model_id,
    // o pedido é o texto da própria pessoa: o adaptador não troca nem tira palavra dele
    textoDaPessoa: true,
    // no horizontal, o "vertical" que a ficha escreve vira "horizontal"
    ...(formato ? { formato } : {}),
  });
  return {
    prompt: envio.prompt, negativo: envio.negativo ?? null, parametros: envio.parametros, avisos: envio.avisos,
    ...(estilo ? { estilo: { plano: estilo.plano, trecho: estilo.trecho, fora: [...estilo.fora] } } : {}),
  };
}

// ── banco ────────────────────────────────────────────────────────────────────

type Lido = { status: string; config: Record<string, unknown> | null; artifacts: Record<string, unknown> | null; updated_at: string };
type Resposta<T> = PromiseLike<{ data: T; error: { message: string } | null }>;
/** O pedaço do cliente do Supabase que o motor usa (os testes passam um de mentira). */
interface Banco {
  from(tabela: 'director_jobs'): {
    select(colunas: string): { eq(coluna: string, valor: string): { maybeSingle(): Resposta<unknown> } };
    update(valores: Record<string, unknown>): {
      eq(coluna: string, valor: string): { eq(coluna: string, valor: string): { select(colunas: string): Resposta<unknown[] | null> } };
    };
  };
}
const banco = (service: unknown) => service as Banco;

async function ler(service: unknown, id: string): Promise<Lido | null> {
  const { data, error } = await banco(service).from('director_jobs')
    .select('status, config, artifacts, updated_at').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Lido | null) ?? null;
}

/**
 * Relê, monta a mudança e grava se ninguém escreveu no meio. `updated_at` vai escrito
 * aqui: o gatilho set_updated_at de director_jobs só existe em supabase/sql/director-cron.sql
 * (avulso), não no seed nem nas migrations, então num remix nada garante que ele ande
 * sozinho. `montar` devolve null para desistir. false = não gravou (vídeo parou, cena
 * mudou, ou perdeu a corrida três vezes).
 */
async function gravar(service: unknown, id: string, montar: (lido: Lido) => Record<string, unknown> | null): Promise<boolean> {
  for (let i = 0; i < TENTATIVAS_DE_GRAVAR; i++) {
    const lido = await ler(service, id);
    if (!lido || !ANDANDO.includes(lido.status)) return false;
    const mudanca = montar(lido);
    if (!mudanca) return false;
    const { data, error } = await banco(service).from('director_jobs')
      .update({ ...mudanca, updated_at: new Date().toISOString() }).eq('id', id).eq('updated_at', lido.updated_at).select('id');
    if (error) throw new Error(error.message);
    if (data?.length) return true;
  }
  return false;
}

/**
 * O carimbo de "voltou a produzir" (artifacts.retomado_em) do advanceOne, para a linha:
 * relê e grava com guarda, em vez de regravar o artifacts lido no começo do tick (um
 * linha_cancelar no meio seria desfeito).
 */
export async function carimbarRetomada(service: unknown, id: string, quando: string): Promise<boolean> {
  return await gravar(service, id, (lido) => ({ artifacts: { ...(lido.artifacts ?? {}), retomado_em: quando } }));
}

// ── os passos ────────────────────────────────────────────────────────────────

/** O que um passo da linha (a junção) precisa; o passo de uma cena tem também a cena. */
interface ContextoDaLinha<J extends VideoNoMotor> {
  service: unknown;
  job: J;
  f: FerramentasDaLinha<J>;
  config: Record<string, unknown>;
  /** a linha lida no começo do passo (quem grava relê) */
  linha: LinhaDoTempo;
  agora: number;
  /** artifacts.retomado_em: quando o motor voltou depois de uma pausa (app fechado) */
  retomadoEm?: string;
}

interface Contexto<J extends VideoNoMotor> extends ContextoDaLinha<J> {
  cena: CenaDaLinha;
}

type Final = { path: string; de: string[]; em: string };
/** `final: null` = o vídeo fica sem arquivo (nenhuma cena pronta nele). */
type Fecho = { status?: string; error?: string | null; final?: Final | null };

/**
 * Grava a linha (relida) com o fecho do vídeo: `final` vai também em artifacts.final (o
 * arquivo do vídeo para tudo que já lê esse campo; null tira os dois); `status` muda só
 * quando o fecho diz. `mudar` devolve null para desistir.
 */
function gravarLinha<J extends VideoNoMotor>(
  ctx: ContextoDaLinha<J>, mudar: (linha: LinhaDoTempo) => { linha: LinhaDoTempo; fecho?: Fecho } | null,
): Promise<boolean> {
  return gravar(ctx.service, ctx.job.id, (lido) => {
    const linha = linhaDe(lido.artifacts);
    const m = linha ? mudar(linha) : null;
    if (!m) return null;
    let nova = m.linha;
    const f = m.fecho ?? {};
    const artifacts: Record<string, unknown> = { ...(lido.artifacts ?? {}) };
    if (f.final) {
      // cada arquivo do vídeo inteiro fica nas versões do vídeo (montagens)
      nova = comMontagem({ ...nova, final: f.final }, f.final);
      artifacts.final = f.final.path;
    } else if (f.final === null) {
      nova = { ...nova, final: null };
      delete artifacts.final;
    }
    artifacts.linha = nova;
    const mudanca: Record<string, unknown> = { artifacts };
    if (f.status) {
      mudanca.status = f.status;
      mudanca.error = f.error ?? null;
    } else if (lido.status === 'queued') {
      mudanca.status = 'videos';
    }
    return mudanca;
  });
}

/** Grava a cena (e o fecho do vídeo) se ela ainda é a mesma tentativa e ainda anda. */
function gravarCena<J extends VideoNoMotor>(
  ctx: Contexto<J>, mudar: (atual: CenaDaLinha) => CenaDaLinha, fecho?: (linha: LinhaDoTempo) => Fecho,
): Promise<boolean> {
  return gravarLinha(ctx, (linha) => {
    const atual = linha.cenas[ctx.cena.id];
    if (!atual || atual.pedida_em !== ctx.cena.pedida_em || !ATIVOS.includes(atual.estado)) return null;
    const nova = comCena(linha, mudar(atual));
    return { linha: nova, fecho: fecho?.(nova) };
  });
}

/**
 * O fecho quando nenhuma cena anda: com junção a fazer (ou rodando), o vídeo segue em
 * `videos` para o motor juntar; com uma cena pronta só, o arquivo do vídeo é ela; sem
 * nenhuma (as que havia foram apagadas), o arquivo velho sai; e o vídeo fica pronto,
 * falhou ou cancelado. Com cena andando, nada muda.
 */
export function fechoSeParou(linha: LinhaDoTempo, em: string): Fecho {
  if (cenaAtiva(linha) || linha.juncao?.pendente || idsParaJuntar(linha)) return {};
  const ps = prontas(linha);
  const final = linha.final;
  if (!ps.length) return { ...(final ? { final: null } : {}), ...fechoDaLinha(linha) };
  const umaSo = ps.length === 1 && ps[0].pronta &&
    !(final?.de.length === 1 && final.de[0] === ps[0].id && final.path === ps[0].pronta);
  return { ...(umaSo ? { final: { path: ps[0].pronta as string, de: [ps[0].id], em } } : {}), ...fechoDaLinha(linha) };
}

/**
 * O começo do prazo em tempo de motor acordado: com o app fechado o motor para (o app é o
 * relógio), e a pausa não pode estourar o prazo do que roda no provedor. O prazo conta do
 * mais recente entre o começo do passo e a volta da pausa (artifacts.retomado_em, que o
 * advanceOne grava ao voltar). Quem confere sempre consulta o provedor antes do prazo: o
 * que terminou durante a pausa é guardado.
 */
function acordado(ctx: { retomadoEm?: string }, desde: string | undefined): string | undefined {
  const volta = Date.parse(ctx.retomadoEm ?? '');
  const inicio = Date.parse(desde ?? '');
  return Number.isFinite(volta) && (!Number.isFinite(inicio) || volta > inicio) ? ctx.retomadoEm : desde;
}

const passou = (desde: string | undefined, agora: number, prazoMs: number) => {
  const t = Date.parse(desde ?? '');
  return Number.isFinite(t) && agora - t > prazoMs;
};

/**
 * Erro passageiro do Replicate (rede, 429, 5xx): true = espera a próxima chamada; passado o
 * prazo, vira a frase da cena (sem isso o erro passageiro seria esperado para sempre).
 */
function esperar(err: unknown, desde: string | undefined, agora: number, prazoMs: number, frase: string): boolean {
  if (!transiente(err)) return false;
  if (!passou(desde, agora, prazoMs)) return true;
  throw new ErroDaCena(frase);
}

const prazoDoClipe = (prazoMs: number) =>
  `A cena passou de ${Math.round(prazoMs / 60_000)} min sem ficar pronta no modelo. ` +
  'Refaça a cena; se repetir, escolha outro modelo.';

const pendenteDe = (cena: CenaDaLinha) => (cena.pendente ?? null) as Pendente | null;

function novoPendente(passo: Pendente['passo'], id: string, agora: number, extra: Partial<Pendente> = {}): Pendente {
  return { passo, id, desde: new Date(agora).toISOString(), rp_id: id, ...extra };
}

async function cancelarSemErro<J extends VideoNoMotor>(f: FerramentasDaLinha<J>, token: string | null, id: string) {
  if (!token || !id) return;
  await f.cancelarPredicao(token, id).catch((e) => console.error('[linha] cancelar', id, errText(e).slice(0, 200)));
}

/**
 * Cria a predição paga e a grava na cena (com o custo). Se algo depois da criação falhar
 * (o custo ou a gravação), a predição recém-criada é cancelada antes do erro seguir; se a
 * cena foi cancelada ou refeita no meio, também: nunca fica uma predição cobrando fora da
 * cena. Erro da própria criação sobe como veio (quem chama decide se é passageiro).
 */
async function criarEGravar<J extends VideoNoMotor>(
  ctx: Contexto<J>, token: string, entry: VideoModelEntry, input: Record<string, unknown>, basis: CostBasis,
  pendente: (id: string) => Pendente, junto: Partial<CenaDaLinha> = {},
): Promise<boolean> {
  const p = await ctx.f.criarPredicao(token, entry, input);
  try {
    await ctx.f.somarCusto(ctx.job, entry, basis);
    const gravou = await gravarCena(ctx, (c) => ({ ...c, ...junto, pendente: pendente(p.id) }));
    if (!gravou) await cancelarSemErro(ctx.f, token, p.id);
    return gravou;
  } catch (err) {
    await cancelarSemErro(ctx.f, token, p.id);
    throw err;
  }
}

/** Marca o começo de um passo (pendente sem predição): o prazo do erro passageiro conta daqui. */
const marcaDoPasso = (passo: Pendente['passo'], agora: number, extra: Partial<Pendente> = {}): Pendente =>
  ({ passo, id: '', desde: new Date(agora).toISOString(), ...extra });

/** Mede um MP3 com teto de tempo (a medida é ajuda, nunca segura o passo). */
async function medir<J extends VideoNoMotor>(f: FerramentasDaLinha<J>, arquivos: Uint8Array[]): Promise<MedidaDetalhe | null> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<null>((r) => { relogio = setTimeout(() => r(null), 10_000); });
  try {
    return await Promise.race([f.medirMp3(arquivos), limite]);
  } catch {
    return null;
  } finally {
    clearTimeout(relogio);
  }
}

/** A cena falhou: cancela o que roda no provedor e grava a frase; sem outra cena, fecha o vídeo. */
async function falharCena<J extends VideoNoMotor>(ctx: Contexto<J>, frase: string, junto: Partial<CenaDaLinha> = {}) {
  const pend = pendenteDe(ctx.cena);
  const id = pend?.rp_id || pend?.id;
  if (id) await cancelarSemErro(ctx.f, await ctx.f.tokenDoReplicate().catch(() => null), id);
  const em = new Date(ctx.agora).toISOString();
  // cena pronta sendo refeita (ou com um detalhe sendo mudado): a nova não saiu, a cena volta a
  // ser a versão em uso (aviso, não falha)
  await gravarCena(
    ctx,
    (c) =>
      c.em_uso
        ? voltarParaEmUso(c, c.correcao ? mudancaNaoSaiu(frase) : refeitaNaoSaiu(frase))
        : { ...c, ...junto, estado: 'falhou', erro: frase, pendente: null },
    (l) => fechoSeParou(l, em),
  );
}

/** O motivo no meio da frase: a primeira letra minúscula quando é palavra comum (nome fica como está). */
const motivoNoMeio = (frase: string) =>
  /^(?:Replicate|ElevenLabs|HeyGen|Higgsfield|Kling|Veo|Wan|Luma|Seedance|Runway)\b/.test(frase)
    ? frase
    : frase.charAt(0).toLowerCase() + frase.slice(1);

/**
 * O motivo dito numa cena que volta à versão de antes (pronta): a tentativa nova é
 * descartada, então nada de "o clipe já pago é reaproveitado", e o botão dela é
 * "Gerar de novo" (ou "Mudar um detalhe"), não "Refazer".
 */
export function motivoNaCenaPronta(frase: string): string {
  return frase
    .replace(/ Tente de novo: o clipe já pago é reaproveitado\./g, ' Tente de novo.')
    .replace(/Tente de novo \(o clipe já pago é reaproveitado\)/g, 'Tente de novo')
    .replace(/,? e refaça a cena\./g, ' ou use “Gerar de novo”.')
    .replace(/Refaça a cena;/g, 'Use “Gerar de novo”;')
    .replace(/refaça a cena/g, 'use “Gerar de novo”');
}

/** "A cena refeita não saiu: o modelo…" */
export function refeitaNaoSaiu(frase: string): string {
  return `A cena refeita não saiu: ${motivoNoMeio(motivoNaCenaPronta(frase))}`;
}

/** "A mudança não saiu: o modelo…" (o "Mudar um detalhe" que falhou; a cena de antes fica). */
export function mudancaNaoSaiu(frase: string): string {
  return `A mudança não saiu: ${motivoNoMeio(motivoNaCenaPronta(frase))}`;
}

/** A fala medida não cabe na cena: a cena não gera (o clipe sairia com a fala cortada). */
export const falaMaiorQueACena = (falaS: number, seg: number) =>
  `A fala tem ${emSegundos(falaS)} s e a cena tem ${emSegundos(seg)} s. Aumente a duração ou encurte a fala.`;

// narrar: TTS com a voz do vídeo, mede o fim da voz e para antes de gastar com vídeo
// quando a fala não cabe na cena.
async function narrar<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, job, cena } = ctx;
  // as conferências grátis (anterior pronta, teto do mês) antes da narração paga
  await conferirAntesDeGastar(ctx);
  if (!(await gravarCena(ctx, (c) => ({ ...c, estado: 'narrando', erro: null })))) return;
  const voz = await f.vozDoVideo(job);
  const fala = await f.falar(cena.fala.trim(), voz, f.idiomaDaLegenda(job));
  const path = caminhos(job.id, cena.id, cena.tentativa).narracao;
  await f.gravarArquivo(path, fala.bytes, fala.content_type);
  if (!primeiroCabecalho(fala.bytes)) throw new ErroDaCena(FRASE_FALA_NAO_MP3);
  const duracao = fala.duration_s ?? mp3Seconds(fala.bytes);
  // o eleven_v3 deixa até ~3 s de silêncio no fim da fala curta: vale o fim da voz (stepTts)
  const fim = /mpeg|mp3/i.test(fala.content_type) ? (await medir(f, [fala.bytes]))?.fimDaVozS ?? null : null;
  const falaS = Number((fim != null && fim > 0.3 && fim < duracao ? fim : duracao).toFixed(2));
  if (falaS > cena.seg) {
    await falharCena(ctx, falaMaiorQueACena(falaS, cena.seg), { narracao: path, fala_s: falaS });
    return;
  }
  await gravarCena(ctx, (c) => ({ ...c, narracao: path, fala_s: falaS, estado: 'gerando' }));
}

/**
 * A cena de antes desta, na versão que está no vídeo: a anterior sendo refeita continua
 * valendo pela versão em uso (pronta, com o último quadro dela) até a nova chegar.
 */
function anteriorEmUso(linha: LinhaDoTempo, cenaId: string): { cena: CenaDaLinha; numero: number } | null {
  const anterior = cenaAnterior(linha, cenaId);
  if (!anterior?.cena.em_uso) return anterior;
  return { cena: { ...anterior.cena.em_uso, id: anterior.cena.id }, numero: anterior.numero };
}

const anteriorNaoPronta = (n: number) =>
  `A cena anterior não ficou pronta. Refaça a cena ${n} ou mude o começo desta para 'Só do texto'.`;
const semUltimoQuadro = (n: number) =>
  `Não deu para tirar o último quadro da cena ${n}. Refaça esta cena ou mude o começo dela para 'Só do texto'.`;

// gerar: envia a cena ao modelo (teto do mês antes) e, nas chamadas seguintes, confere
// e guarda o clipe. A cena que começa do fim da anterior usa o último quadro dela (sem
// ele, o passo `quadro` tira o quadro antes); a anterior que não ficou pronta faz esta
// falhar sem gastar.
/**
 * O pedido que a ficha de agora cortaria (ela mudou depois do pedido): a cena não vai
 * cortada. Sem limite (o modelo não deixa espaço a pedido nenhum), a frase sem o número.
 */
export function pedidoMaiorQueOModelo(entry: Pick<VideoModelEntry, 'model_id' | 'label'>, limite: number | null): string {
  const ficha = fichaDe(entry.model_id);
  // o nome como a tela mostra (modeloDaCena): o do catálogo, senão o da ficha, senão o id
  const nome = entry.label?.trim() || (ficha.ids.includes(entry.model_id) ? ficha.nome : entry.model_id);
  const quanto = limite != null ? ` (${comMilhar(limite)} caracteres)` : '';
  return `O pedido ficou maior do que o ${nome} aceita${quanto}. Encurte o pedido ou troque o modelo.`;
}

/**
 * O que se confere de graça antes de qualquer gasto (narração, quadro, clipe): o modelo, o
 * formato, a fala já narrada que não cabe na cena (a narração reaproveitada de um refazer
 * não passa de novo pelo `narrar`), a cena anterior pronta (quando começa do fim dela), o
 * teto do mês e o pedido inteiro no prompt do modelo. Devolve o envio já montado, que o
 * `gerar` manda.
 */
async function conferirAntesDeGastar<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, cena } = ctx;
  if (cena.modelo.provedor !== 'replicate') throw new ErroDaCena(FRASE_SEM_HIGGSFIELD);
  const formato = formatoDo(ctx.config);
  if (!formato) throw new ErroDaCena(FRASE_SEM_FORMATO);
  if (temFala(cena.fala) && cena.narracao && cena.fala_s != null && cena.fala_s > cena.seg) {
    throw new ErroDaCena(falaMaiorQueACena(cena.fala_s, cena.seg));
  }
  let anterior: { cena: CenaDaLinha; numero: number } | null = null;
  if (cena.inicio === 'anterior') {
    anterior = anteriorEmUso(ctx.linha, cena.id);
    if (!anterior) throw new ErroDaCena(FRASE_SEM_ANTERIOR);
    if (anterior.cena.estado !== 'pronta') throw new ErroDaCena(anteriorNaoPronta(anterior.numero));
  }
  await f.tetoDoMes();
  // o servidor recusou o pedido que não cabia; se a ficha mudou depois, falha em vez de cortar
  const entry = await f.modeloDeCena(cena.modelo.id);
  const duracao = resolveDuration(entry.limits, cena.seg);
  const segundos = duracao ?? Math.max(1, Math.ceil(cena.seg));
  const comImagem = cena.inicio !== 'texto';
  const ficha = fichaDe(entry.model_id, entry.limits);
  // o estilo da referência entra até o máximo do modelo (estiloNaCena confere): nunca é ele que
  // faz o pedido passar do limite, e o limite do campo (sem estilo) não muda
  const estilo = estiloDaCena(cena, estiloDoVideo(ctx.config), {
    ficha, comImagem, formato, ordem: numeroDaCena(ctx.linha, cena.id),
  });
  const montar = (f: FichaDeVideo) => envioDaCena(cena, entry, segundos, comImagem, formato, f, estilo);
  if (cortouParaCaber(ficha, montar)) {
    throw new ErroDaCena(pedidoMaiorQueOModelo(entry, limiteDoPedido(ficha, { comImagem, formato })));
  }
  const envio = montar(ficha);
  return { formato, anterior, entry, duracao, segundos, comImagem, envio };
}

/**
 * Erro passageiro (rede, 429, 5xx) antes de enviar algo pago: espera, com o prazo contado
 * do começo do passo (a marca em `pendente`), não do pedido (a cena pode ter esperado na
 * fila). Sem marca, grava a marca e espera; passado o prazo, a cena falha com a frase.
 */
async function esperarNoPasso<J extends VideoNoMotor>(
  ctx: Contexto<J>, passo: Pendente['passo'], prazoMs: number, frase: string,
): Promise<void> {
  const pend = pendenteDe(ctx.cena);
  if (pend?.passo !== passo) {
    await gravarCena(ctx, (c) => ({ ...c, pendente: marcaDoPasso(passo, ctx.agora) }));
    return;
  }
  if (passou(acordado(ctx, pend.desde), ctx.agora, prazoMs)) throw new ErroDaCena(frase);
}

async function gerar<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, job, cena } = ctx;
  const pend = pendenteDe(cena);
  if (pend?.passo === 'clipe' && pend.id) return await conferirClipe(ctx, pend);
  if (pend?.passo === 'quadro' && pend.id) return await conferirQuadro(ctx, pend);
  const { formato, anterior, entry, duracao, segundos, comImagem, envio } = await conferirAntesDeGastar(ctx);
  const comeco = anterior ? anterior.cena.ultimo_quadro ?? null : cena.inicio === 'texto' ? null : cena.inicio_path ?? null;
  if (anterior && !comeco) return await pedirQuadro(ctx, anterior, pend?.passo === 'quadro' ? pend : null);
  const token = await f.tokenDoReplicate();
  const resolucao = sceneResolution(entry.limits, cena.resolucao);
  let quadro: string | undefined;
  if (comImagem) {
    if (!comeco) throw new ErroDaCena(FRASE_SEM_IMAGEM);
    quadro = await f.assinar(comeco, 21600).catch(() => {
      throw new ErroDaCena(anterior ? semUltimoQuadro(anterior.numero) : FRASE_SEM_IMAGEM);
    });
  }
  if (envio.avisos.length) console.warn('[linha] envio da cena', job.id, cena.id, entry.model_id, envio.avisos);
  const referencias = await fotosDaCena(f, cena);
  const input = inputDaCena(entry, {
    prompt: envio.prompt, negativo: envio.negativo, quadro, duracao, resolucao, parametros: envio.parametros, formato,
    ...(referencias.length ? { referencias } : {}),
  });
  if (missingRequiredInputs(entry, input).length) {
    throw new ErroDaCena(`O ${entry.label ?? entry.model_id} não aceita esta cena como está. Escolha outro modelo e refaça a cena.`);
  }
  try {
    await criarEGravar(
      ctx, token, entry, input, { duration_s: segundos, resolution: resolucao },
      (id) => novoPendente('clipe', id, ctx.agora),
      { estado: 'gerando', erro: null, envio, inicio_path: comeco, inicio_de: anterior?.cena.id ?? null },
    );
  } catch (err) {
    // limite de pedidos ou instabilidade: nada foi criado, tenta na próxima chamada (até o
    // prazo, contado de quando a cena saiu da fila)
    if (!transiente(err)) throw err;
    await esperarNoPasso(ctx, 'clipe', f.regras.prazoDoClipeMs, FRASE_REPLICATE_OCUPADO);
  }
}

export const FRASE_FOTO_SUMIU = 'Uma das fotos da cena não foi encontrada. Envie de novo e refaça a cena.';

/**
 * As fotos que guiam a cena, assinadas na ordem da tela: pessoa pelo apresentador (com a
 * autorização conferida de novo aqui, antes de gastar), o resto pelo envio no bucket do motor.
 */
async function fotosDaCena<J extends VideoNoMotor>(f: FerramentasDaLinha<J>, cena: CenaDaLinha): Promise<string[]> {
  const fotos = cena.referencias ?? [];
  return await Promise.all(fotos.map(async (r) => {
    if (r.papel === 'pessoa') {
      if (!r.avatar_id) throw new ErroDaCena(FRASE_FOTO_SUMIU);
      return await f.fotoDoApresentador(r.avatar_id, 21600);
    }
    if (!r.path) throw new ErroDaCena(FRASE_FOTO_SUMIU);
    return await f.assinar(r.path, 21600).catch(() => {
      throw new ErroDaCena(FRASE_FOTO_SUMIU);
    });
  }));
}

/** O arquivo de onde sai o último quadro da anterior: o clipe antes da legenda (a cena seguinte começa limpa). */
const origemDoQuadro = (c: CenaDaLinha) => c.com_fala ?? c.clipe ?? c.pronta ?? null;

/**
 * Passo `quadro`: o último quadro da cena anterior numa execução própria do cog-ffmpeg,
 * quando o passo final dela não o devolveu. Erro passageiro espera (marca em pendente, com
 * o prazo da legenda); falha de vez faz esta cena falhar com frase, sem gastar com vídeo.
 */
async function pedirQuadro<J extends VideoNoMotor>(
  ctx: Contexto<J>, anterior: { cena: CenaDaLinha; numero: number }, marca: Pendente | null,
) {
  const { f, job } = ctx;
  const origem = origemDoQuadro(anterior.cena);
  if (!origem) throw new ErroDaCena(semUltimoQuadro(anterior.numero));
  const destino = caminhos(job.id, anterior.cena.id, anterior.cena.tentativa).ultimoQuadro;
  const nome = destino.slice(destino.lastIndexOf('/') + 1);
  const saida = f.regras.saidaDoFfmpeg.caminho;
  const caminho = saida.slice(0, saida.lastIndexOf('/') + 1) + nome;
  try {
    const token = await f.tokenDoReplicate();
    const entry = await f.modeloDaLegenda();
    const input: Record<string, unknown> = {
      ...renderInputTemplate(entry.input_template, {}),
      file1: await f.assinar(origem, 7200),
      output1: nome,
      command: paraCogFfmpeg(comandoDoQuadro(caminho)),
    };
    await criarEGravar(ctx, token, entry, input, {}, (id) => novoPendente('quadro', id, ctx.agora));
  } catch (err) {
    if (err instanceof ErroDaCena) throw err;
    if (!transiente(err)) {
      console.error('[linha] último quadro', job.id, anterior.cena.id, errText(err).slice(0, 300));
      throw new ErroDaCena(semUltimoQuadro(anterior.numero));
    }
    if (!marca) {
      await gravarCena(ctx, (c) => ({ ...c, pendente: marcaDoPasso('quadro', ctx.agora) }));
      return;
    }
    if (passou(acordado(ctx, marca.desde), ctx.agora, f.regras.prazoDaLegendaMs)) throw new ErroDaCena(semUltimoQuadro(anterior.numero));
  }
}

async function conferirQuadro<J extends VideoNoMotor>(ctx: Contexto<J>, pend: Pendente) {
  const { f, job, cena } = ctx;
  const anterior = anteriorEmUso(ctx.linha, cena.id);
  if (!anterior || anterior.cena.estado !== 'pronta') throw new ErroDaCena(anteriorNaoPronta(anterior?.numero ?? 1));
  const frase = semUltimoQuadro(anterior.numero);
  const destino = caminhos(job.id, anterior.cena.id, anterior.cena.tentativa).ultimoQuadro;
  const token = await f.tokenDoReplicate();
  let p: { status: string; output: unknown; error: string | null };
  try {
    p = await f.lerPredicao(token, pend.id);
  } catch (err) {
    if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs, frase)) return;
    throw new ErroDaCena(frase);
  }
  if (['failed', 'canceled', 'aborted'].includes(p.status)) {
    console.error('[linha] último quadro falhou', job.id, anterior.cena.id, String(p.error ?? p.status).slice(0, 300));
    throw new ErroDaCena(frase);
  }
  if (p.status !== 'succeeded') {
    if (passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) {
      await cancelarSemErro(f, token, pend.id);
      throw new ErroDaCena(frase);
    }
    return;
  }
  const url = saidasDoFfmpeg(p.output).quadro ?? urlsDaSaida(p.output)[0];
  // terminou bem e sem saída: o provedor já apagou o arquivo (passou de ~1 h, app fechado)
  if (!url) throw new ErroDaCena(quadroExpirou(anterior.numero));
  try {
    await f.guardarDoProvedor(url, destino);
  } catch (err) {
    if (arquivoExpirou(err)) throw new ErroDaCena(quadroExpirou(anterior.numero));
    if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs, frase)) return;
    throw new ErroDaCena(frase);
  }
  // o quadro fica na anterior (a próxima que começar dela já o tem) e esta segue para gerar
  await gravarLinha(ctx, (linha) => {
    const atual = linha.cenas[cena.id];
    const ant = linha.cenas[anterior.cena.id];
    if (!atual || atual.pedida_em !== cena.pedida_em || !ATIVOS.includes(atual.estado) || !ant) return null;
    // a anterior sendo refeita: o quadro é da versão em uso
    const comQuadro = ant.em_uso ? { ...ant, em_uso: { ...ant.em_uso, ultimo_quadro: destino } } : { ...ant, ultimo_quadro: destino };
    return { linha: comCena(comCena(linha, comQuadro), { ...atual, pendente: null }) };
  });
}

async function conferirClipe<J extends VideoNoMotor>(ctx: Contexto<J>, pend: Pendente) {
  const { f, job, cena } = ctx;
  const token = await f.tokenDoReplicate();
  let url: string | null;
  try {
    url = await f.consultarClipe(token, pend.id);
  } catch (err) {
    if (terminouSemArquivo(err)) throw new ErroDaCena(FRASE_CLIPE_EXPIROU);
    // rede/429/5xx: a predição segue rodando e já foi paga, confere de novo depois
    if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs, prazoDoClipe(f.regras.prazoDoClipeMs))) return;
    // o modelo que saiu é o que está rodando: o de edição, na correção
    const rodando = pend.passo === 'corrigir' && cena.correcao ? cena.correcao.model_id : cena.modelo.id;
    if (modeloSaiu(err)) await f.aposentarModelo(rodando).catch(() => {});
    throw err;
  }
  if (!url) {
    if (passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs)) {
      await cancelarSemErro(f, token, pend.id);
      throw new ErroDaCena(prazoDoClipe(f.regras.prazoDoClipeMs));
    }
    return;
  }
  const path = caminhos(job.id, cena.id, cena.tentativa).clipe;
  try {
    await f.guardarDoProvedor(url, path);
  } catch (err) {
    if (arquivoExpirou(err)) throw new ErroDaCena(FRASE_CLIPE_EXPIROU);
    if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs, prazoDoClipe(f.regras.prazoDoClipeMs))) return;
    throw err;
  }
  await gravarCena(ctx, (c) => ({ ...c, clipe: path, pendente: null, estado: 'finalizando' }));
}

// ── corrigir ("Mudar um detalhe") ────────────────────────────────────────────

const FRASE_SEM_CLIPE_CRU = 'O clipe desta cena não foi encontrado. Use "Gerar de novo".';
const FRASE_EDICAO_OCUPADA =
  'O Replicate não aceitou a mudança agora (limite de pedidos ou instabilidade). Tente de novo em alguns minutos.';

/**
 * A frase de um erro que o envio da correção (correcao.ts) escreve sem passar pelo
 * Replicate: o clipe grande demais, a duração que o modelo não aceita, o modelo fora
 * do catálogo, o clipe que sumiu. null = não é um desses (vale fraseDaCena). O texto
 * cru (o motivo do armazenamento) nunca vai à tela.
 */
export function fraseDaCorrecao(err: unknown): string | null {
  if (causaReplicate(err)) return null;
  const msg = errText(err);
  if (/^O clipe da cena não foi encontrado/.test(msg)) return FRASE_SEM_CLIPE_CRU;
  const grande = /^(Esta cena tem \d+ MB e o .+ aceita até \d+ MB\.)/.exec(msg);
  if (grande) return `${grande[1]} Escolha outro modelo ou use "Gerar de novo".`;
  if (/^A cena tem \d+ s; o .+ aceita até .+ s\.$/.test(msg)) return `${msg} Escolha outro modelo.`;
  if (/não está ativo no catálogo de edição|Nenhum modelo de edição/.test(msg)) {
    return 'O modelo de edição escolhido não está mais disponível. Escolha outro.';
  }
  return null;
}

/**
 * Passo `corrigir`: o clipe cru da versão de antes (`correcao.de`, sem fala e sem legenda)
 * vai ao modelo de edição escolhido, com o pedido da pessoa (enviarCorrecao). O rp_id fica
 * em `cena.pendente` (passo `corrigir`, como o clipe: cancelar acha) e o custo estimado
 * na tentativa e em job.costs. Nas chamadas seguintes, confere e guarda o clipe corrigido
 * no lugar do clipe desta tentativa; daí seguem a fala (a narração da versão de antes,
 * sem TTS novo), o acabamento e o concluir de sempre.
 */
async function corrigir<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, job, cena } = ctx;
  const pend = pendenteDe(cena);
  if (pend?.passo === 'corrigir' && pend.id) return await conferirClipe(ctx, pend);
  const c = cena.correcao;
  if (!c?.de || !c.model_id || !c.texto?.trim()) throw new ErroDaCena(FRASE_SEM_CLIPE_CRU);
  await f.tetoDoMes();
  let token: string;
  let r: { rp_id: string; model_id: string; usd: number | null; texto_en: string };
  try {
    token = await f.tokenDoReplicate();
    r = await f.enviarCorrecao(token, {
      clipPath: c.de, dur_s: cena.seg, texto: c.texto, resolucao: cena.resolucao, model_id: c.model_id,
    });
  } catch (err) {
    const frase = fraseDaCorrecao(err);
    if (frase) throw new ErroDaCena(frase);
    if (!transiente(err)) throw err;
    // limite de pedidos ou instabilidade: nada foi criado, tenta na próxima chamada (até o prazo)
    await esperarNoPasso(ctx, 'corrigir', f.regras.prazoDoClipeMs, FRASE_EDICAO_OCUPADA);
    return;
  }
  try {
    if (r.usd != null && r.usd > 0) await f.somarUsd(job, r.usd);
    const gravou = await gravarCena(ctx, (x) => ({
      ...x,
      estado: 'gerando',
      erro: null,
      custo_usd: r.usd ?? x.custo_usd ?? null,
      // o que foi ao modelo (a instrução de edição): a tentativa conta no "até aqui"
      envio: { prompt: r.texto_en, negativo: null, parametros: { modelo: r.model_id }, avisos: [] },
      pendente: novoPendente('corrigir', r.rp_id, ctx.agora),
    }));
    if (!gravou) await cancelarSemErro(f, token, r.rp_id);
  } catch (err) {
    await cancelarSemErro(f, token, r.rp_id);
    throw err;
  }
}

/** A faixa de áudio da cena (a fala com silêncio, ou só silêncio), na pasta da cena. */
const faixaDaCena = (jobId: string, cena: CenaDaLinha) =>
  caminhos(jobId, cena.id, cena.tentativa).narracao.replace(/[^/]+$/, 'faixa-da-cena.mp3');

/**
 * A faixa que vai por cima do clipe, cobrindo a cena inteira: com fala, a fala (sem o
 * silêncio do fim do TTS) e silêncio até o fim, com o ganho de montarNoServidor; sem
 * fala, só silêncio (como a montagem de hoje faz com a cena sem fala).
 */
async function faixaDeAudio<J extends VideoNoMotor>(ctx: Contexto<J>): Promise<Uint8Array> {
  const { f, cena } = ctx;
  const segundos = cena.seg + f.regras.folgaDaFalaS;
  if (!temFala(cena.fala)) return narrationTrack([], segundos);
  if (!cena.narracao) throw new ErroDaCena(RESERVA.juntar_fala);
  let fala = await f.baixar(await f.assinar(cena.narracao, 600));
  if (typeof cena.fala_s === 'number' && cena.fala_s > 0) fala = cortarMp3(fala, cena.fala_s);
  const v = f.regras.passosDaVoz;
  const medida = (await medir(f, [fala]))?.medida ?? null;
  const passos = passosPara(medida, v.alvoDb, { picoMaxDb: v.picoMaxDb, min: v.min, max: v.max, semMedida: v.semMedida });
  try {
    return ganhoMp3(narrationTrack([fala], segundos, primeiroCabecalho(fala) ?? undefined), passos);
  } catch {
    throw new ErroDaCena(FRASE_FALA_NAO_MP3);
  }
}

// juntar_fala: a faixa da cena por cima do clipe (replace_audio: o som do modelo sai,
// com ou sem fala), como montarNoServidor faz em cada cena. O arquivo sempre tem áudio.
async function juntarFala<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, job, cena } = ctx;
  const c = caminhos(job.id, cena.id, cena.tentativa);
  const atual = pendenteDe(cena);
  const pend = atual?.passo === 'fala' ? atual : null;
  if (pend?.id) {
    const token = await f.tokenDoReplicate();
    let url: string | null;
    try {
      url = await f.consultarClipe(token, pend.id);
    } catch (err) {
      if (terminouSemArquivo(err)) throw new ErroDaCena(FRASE_ACABAMENTO_EXPIROU);
      if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs, RESERVA.juntar_fala)) return;
      throw err;
    }
    if (!url) {
      if (passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs)) {
        await cancelarSemErro(f, token, pend.id);
        throw new ErroDaCena(RESERVA.juntar_fala);
      }
      return;
    }
    try {
      await f.guardarDoProvedor(url, c.comFala);
    } catch (err) {
      if (arquivoExpirou(err)) throw new ErroDaCena(FRASE_ACABAMENTO_EXPIROU);
      if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs, RESERVA.juntar_fala)) return;
      throw err;
    }
    await gravarCena(ctx, (x) => ({ ...x, com_fala: c.comFala, pendente: null }));
    return;
  }
  if (!cena.clipe) throw new ErroDaCena(RESERVA.juntar_fala);
  let token: string | null = null;
  let id: string;
  try {
    token = await f.tokenDoReplicate();
    const audio = faixaDaCena(job.id, cena);
    await f.gravarArquivo(audio, await faixaDeAudio(ctx), 'audio/mpeg');
    id = await f.enviarMerge(job, token, { video: cena.clipe, audio, replace: true, volume: f.regras.ganhoDaVoz });
  } catch (err) {
    if (!transiente(err)) throw err;
    // passageiro antes de enviar: espera, com prazo contado do começo do passo
    if (!pend) {
      await gravarCena(ctx, (x) => ({ ...x, pendente: marcaDoPasso('fala', ctx.agora) }));
      return;
    }
    if (passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs)) throw new ErroDaCena(RESERVA.juntar_fala);
    return;
  }
  try {
    if (!(await gravarCena(ctx, (x) => ({ ...x, estado: 'finalizando', pendente: novoPendente('fala', id, ctx.agora) })))) {
      await cancelarSemErro(f, token, id);
    }
  } catch (err) {
    await cancelarSemErro(f, token, id);
    throw err;
  }
}

/** Aviso da cena pronta sem a legenda que a pessoa pediu. */
const avisoSemLegenda = (motivo: string) => `A cena saiu sem a legenda: ${motivo}. Ela está pronta para usar assim.`;

type Transcricao = { tipo: 'ok'; palavras: Palavra[] } | { tipo: 'esperando' } | { tipo: 'sem'; motivo: string };

/**
 * Palavras com tempo da fala da cena: o STT do catálogo (assíncrono) ou o Scribe direto,
 * como captionWords. Quem chama grava o resultado (ok ou sem) na cena antes de seguir:
 * a transcrição paga roda uma vez só.
 */
async function palavrasDaCena<J extends VideoNoMotor>(
  ctx: Contexto<J>, token: string, origem: string, pend: Pendente | null,
): Promise<Transcricao> {
  const { f, job } = ctx;
  const idioma = f.idiomaDaLegenda(job);
  const direto = async (): Promise<Transcricao> => {
    try {
      const palavras = await f.transcreverDireto(await f.assinar(origem, 3600), idioma);
      return palavras.length ? { tipo: 'ok', palavras } : { tipo: 'sem', motivo: 'não deu para transcrever a fala' };
    } catch (err) {
      console.warn('[linha] transcrição direta', job.id, errText(err).slice(0, 300));
      return { tipo: 'sem', motivo: 'não deu para transcrever a fala' };
    }
  };
  if (pend?.fase === 'transcricao' && pend.id) {
    try {
      const p = await f.lerPredicao(token, pend.id);
      if (p.status === 'succeeded') {
        let palavras = parseSttOutput(p.output);
        const url = palavras.length ? null : firstOutputUrl(p.output);
        if (url) palavras = parseSttOutput(new TextDecoder().decode(await f.baixar(url)));
        if (palavras.length) return { tipo: 'ok', palavras };
      } else if (!['failed', 'canceled', 'aborted'].includes(p.status)) {
        if (!passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaTranscricaoMs)) return { tipo: 'esperando' };
        await cancelarSemErro(f, token, pend.id);
      }
    } catch (err) {
      if (transiente(err) && !passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) return { tipo: 'esperando' };
    }
    return await direto(); // falhou, estourou ou sem tempo por palavra: Scribe direto
  }
  const entry = await f.modeloDeTranscricao().catch(() => null);
  if (entry) {
    const input = renderInputTemplate(entry.input_template, {
      audio_url: await f.assinar(origem, 3600), language_code: idioma ?? undefined,
    });
    if (!missingRequiredInputs(entry, input).length) {
      try {
        await criarEGravar(ctx, token, entry, input, {}, (id) => novoPendente('legenda', id, ctx.agora, { fase: 'transcricao' }));
        return { tipo: 'esperando' };
      } catch (err) {
        console.warn('[linha] transcrição do catálogo não começou, ElevenLabs direto:', errText(err).slice(0, 200));
      }
    }
  }
  return await direto();
}

/** O ASS da legenda da marca, gravado na pasta da cena; devolve o caminho. */
async function montarLegenda<J extends VideoNoMotor>(ctx: Contexto<J>, palavras: Palavra[]): Promise<string> {
  const { f, job, cena } = ctx;
  let estilo = await f.estiloDaLegenda(job);
  // sem cor no pedido, a da marca (a legenda e a cor dela são ativo por cima, nunca a imagem)
  if (!/^#[0-9a-fA-F]{6}$/.test(String(ctx.config.captions_accent ?? ''))) {
    const cor = await f.corDaMarca().catch(() => null);
    if (cor) estilo = { ...estilo, accent: cor };
  }
  // o cog-ffmpeg não tem fonte instalada: a DejaVu Sans vira a Montserrat (legendarNoServidor)
  // a tela do ASS no formato do vídeo (o vertical é a tela de hoje; o libass escala para o tamanho real)
  const formato = formatoDo(ctx.config);
  const tela = formato ? TAMANHO_DO_VIDEO[formato]['1080p'] : undefined;
  const texto = f.montarAss(palavras, estilo, tela).replace(/DejaVu Sans/g, 'Montserrat ExtraBold');
  const path = caminhos(job.id, cena.id, cena.tentativa).legenda;
  await f.gravarArquivo(path, new TextEncoder().encode(texto), 'text/plain');
  return path;
}

/**
 * O acabamento (o reencode no tamanho do vídeo) falhou de vez: a cena só fica pronta no
 * tamanho do vídeo, então ela falha. O clipe, a fala e a faixa já pagos ficam na cena: o
 * "Refazer" com o mesmo pedido os reaproveita e volta direto ao acabamento.
 */
const FRASE_ACABAMENTO = 'A cena foi gerada, mas o acabamento falhou. Tente de novo: o clipe já pago é reaproveitado.';

// legendar: transcreve (com fala e legenda ligada), monta o ASS e roda o cog-ffmpeg:
// legenda queimada e volume nivelado, e o último quadro na mesma execução. Falha da
// legenda nunca derruba a cena: ela fica pronta sem legenda, com o aviso. A transcrição
// roda uma vez: o resultado (ASS ou aviso) fica na cena (`fase: 'ass'`) antes do ffmpeg.
async function legendar<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, job, cena } = ctx;
  const origem = cena.com_fala ?? cena.clipe;
  if (!origem) throw new ErroDaCena(RESERVA.legendar);
  if (!formatoDo(ctx.config)) throw new ErroDaCena(FRASE_SEM_FORMATO);
  const querLegenda = cena.legenda && temFala(cena.fala);
  const atual = pendenteDe(cena);
  const pend = atual?.passo === 'legenda' ? atual : null;
  const acabamentoFalhou = async () => {
    await falharCena(ctx, FRASE_ACABAMENTO);
    return true;
  };
  try {
    const token = await f.tokenDoReplicate().catch(() => null);
    if (!token) return await acabamentoFalhou();
    // falhou com legenda: uma segunda vez sem ela, ainda no tamanho do vídeo; falhou sem
    // legenda: a cena falha (só fica pronta no tamanho do vídeo)
    const semLegenda: SemLegenda = async (motivo, aviso, comLegenda) => {
      if (!comLegenda) return await acabamentoFalhou();
      const avisoFinal = aviso ?? (querLegenda ? avisoSemLegenda(motivo) : undefined);
      const semAss = marcaDoPasso('legenda', ctx.agora, { fase: 'ass', ...(avisoFinal ? { aviso: avisoFinal } : {}) });
      if (await gravarCena(ctx, (x) => ({ ...x, pendente: semAss }))) await enviarFfmpeg(ctx, token, origem, semAss, semLegenda);
      return true;
    };
    if (pend?.fase === 'ffmpeg' && pend.id) return await conferirFfmpeg(ctx, token, pend, origem, semLegenda);
    let preparo = pend?.fase === 'ass' ? pend : null;
    if (!preparo) {
      let ass: string | undefined;
      let aviso: string | undefined;
      if (querLegenda) {
        const t = await palavrasDaCena(ctx, token, origem, pend);
        if (t.tipo === 'esperando') return;
        if (t.tipo === 'sem') {
          aviso = avisoSemLegenda(t.motivo); // segue sem legenda: o volume e o último quadro ainda saem
        } else {
          try {
            ass = await montarLegenda(ctx, t.palavras);
          } catch (err) {
            console.error('[linha] preparar a legenda', job.id, cena.id, errText(err).slice(0, 300));
            aviso = avisoSemLegenda('não deu para preparar a legenda');
          }
        }
      }
      const marca = marcaDoPasso('legenda', ctx.agora, { fase: 'ass', ...(ass ? { ass } : {}), ...(aviso ? { aviso } : {}) });
      // a cena refeita que reaproveita o clipe chega aqui ainda em `fila`: passa a finalizando
      if (!(await gravarCena(ctx, (c) => ({ ...c, estado: 'finalizando', pendente: marca })))) return;
      preparo = marca;
    }
    await enviarFfmpeg(ctx, token, origem, preparo, semLegenda);
  } catch (err) {
    if (err instanceof ErroDaCena) throw err;
    if (transiente(err) && pend?.desde && !passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) return;
    console.error('[linha] legenda', job.id, cena.id, errText(err).slice(0, 300));
    await acabamentoFalhou();
  }
}

type SemLegenda = (motivo: string, aviso: string | undefined, comLegenda: boolean) => Promise<boolean>;

/**
 * Envia o passo final ao cog-ffmpeg (sempre no tamanho do vídeo, com ou sem legenda);
 * erro passageiro espera até o prazo da legenda (contado do ASS pronto).
 */
async function enviarFfmpeg<J extends VideoNoMotor>(
  ctx: Contexto<J>, token: string, origem: string, preparo: Pendente, semLegenda: SemLegenda,
) {
  const { f, job, cena } = ctx;
  const c = caminhos(job.id, cena.id, cena.tentativa);
  const aviso = preparo.aviso;
  const esperaOuDesiste = (err: unknown, motivo: string) => {
    if (transiente(err) && !passou(acordado(ctx, preparo.desde), ctx.agora, f.regras.prazoDaLegendaMs)) return Promise.resolve(false);
    console.error('[linha] legenda', job.id, cena.id, errText(err).slice(0, 300));
    return semLegenda(transiente(err) ? 'o serviço de legenda não respondeu' : motivo, aviso, Boolean(preparo.ass));
  };
  let entry: VideoModelEntry;
  let input: Record<string, unknown>;
  try {
    entry = await f.modeloDaLegenda();
    const saida = f.regras.saidaDoFfmpeg;
    const nomeDoQuadro = c.ultimoQuadro.slice(c.ultimoQuadro.lastIndexOf('/') + 1);
    const caminhoDoQuadro = saida.caminho.slice(0, saida.caminho.lastIndexOf('/') + 1) + nomeDoQuadro;
    input = {
      ...renderInputTemplate(entry.input_template, {}),
      file1: await f.assinar(origem, 7200),
      output1: saida.nome,
      output2: nomeDoQuadro,
      command: paraCogFfmpeg(comandoDaCena(
        Boolean(preparo.ass), saida.caminho, caminhoDoQuadro,
        tamanhoDoVideo(formatoDo(ctx.config) as Formato, String(ctx.config.resolucao ?? '')),
      )),
    };
    if (preparo.ass) {
      input.file2 = await f.assinar(preparo.ass, 7200);
      input.file3 = await f.assinarFonte(FONTES[0]);
      input.file4 = await f.assinarFonte(FONTES[1]);
    }
  } catch (err) {
    return await esperaOuDesiste(err, 'não deu para preparar a legenda');
  }
  try {
    await criarEGravar(
      ctx, token, entry, input, {},
      (id) => novoPendente('legenda', id, ctx.agora, {
        fase: 'ffmpeg', ...(preparo.ass ? { ass: preparo.ass } : {}), ...(aviso ? { aviso } : {}),
        ...(preparo.reenviado ? { reenviado: true } : {}),
      }),
    );
  } catch (err) {
    return await esperaOuDesiste(err, 'o serviço de legenda recusou a cena');
  }
}

async function conferirFfmpeg<J extends VideoNoMotor>(
  ctx: Contexto<J>, token: string, pend: Pendente, origem: string, semLegenda: SemLegenda,
) {
  const { f, job, cena } = ctx;
  const c = caminhos(job.id, cena.id, cena.tentativa);
  const falhou = (motivo: string) => semLegenda(motivo, pend.aviso, Boolean(pend.ass));
  let p: { status: string; output: unknown; error: string | null };
  try {
    p = await f.lerPredicao(token, pend.id);
  } catch (err) {
    if (transiente(err) && !passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) return;
    console.error('[linha] legenda', job.id, cena.id, errText(err).slice(0, 300));
    return await falhou('o serviço de legenda falhou');
  }
  if (p.status === 'succeeded') {
    const { video, quadro } = saidasDoFfmpeg(p.output);
    let expirou = !video; // terminou bem e sem saída: o provedor já apagou o arquivo
    if (video) {
      try {
        await f.guardarDoProvedor(video, c.pronta);
      } catch (err) {
        if (!arquivoExpirou(err)) {
          if (transiente(err) && !passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) return;
          console.error('[linha] guardar a cena pronta', job.id, cena.id, errText(err).slice(0, 300));
          return await falhou('não deu para guardar a cena legendada');
        }
        expirou = true;
      }
    }
    if (expirou) {
      // o clipe com a fala e o ASS seguem no nosso armazenamento: reenvia o mesmo passo
      // final, com a legenda, uma vez só; expirou de novo, a cena falha (o clipe pago fica)
      if (pend.reenviado) throw new ErroDaCena(FRASE_ACABAMENTO_EXPIROU);
      const deNovo = marcaDoPasso('legenda', ctx.agora, {
        fase: 'ass', ...(pend.ass ? { ass: pend.ass } : {}), ...(pend.aviso ? { aviso: pend.aviso } : {}), reenviado: true,
      });
      if (await gravarCena(ctx, (x) => ({ ...x, pendente: deNovo }))) await enviarFfmpeg(ctx, token, origem, deNovo, semLegenda);
      return;
    }
    let ultimo: string | undefined;
    if (quadro) {
      // sem o último quadro a cena conclui igual: a seguinte que começar dela tira o quadro (passo `quadro`)
      await f.guardarDoProvedor(quadro, c.ultimoQuadro).then(
        () => { ultimo = c.ultimoQuadro; },
        (err) => console.warn('[linha] último quadro', job.id, cena.id, errText(err).slice(0, 200)),
      );
    }
    await gravarCena(ctx, (x) => ({
      ...x, pronta: c.pronta, ...(ultimo ? { ultimo_quadro: ultimo } : {}), pendente: null, erro: pend.aviso ?? null,
    }));
    return;
  }
  if (['failed', 'canceled', 'aborted'].includes(p.status)) {
    console.error('[linha] legenda falhou', job.id, cena.id, String(p.error ?? p.status).slice(0, 300));
    return await falhou('o serviço de legenda falhou');
  }
  if (passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) {
    await cancelarSemErro(f, token, pend.id);
    return await falhou(`a legenda passou de ${Math.round(f.regras.prazoDaLegendaMs / 60_000)} min sem ficar pronta`);
  }
}

// concluir: a cena pronta; com uma cena só, o arquivo do vídeo é ela; com mais, o vídeo
// segue em `videos` e o motor junta quando nenhuma cena anda.
async function concluir<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const em = new Date(ctx.agora).toISOString();
  await gravarLinha(ctx, (linha) => {
    const atual = linha.cenas[ctx.cena.id];
    if (!atual || atual.pedida_em !== ctx.cena.pedida_em || !ATIVOS.includes(atual.estado)) return null;
    // cena pronta refeita: a versão de antes vai para `versoes` e o arquivo do vídeo fica velho
    const refeita = !!atual.em_uso;
    const pronta: CenaDaLinha = {
      ...atual, estado: 'pronta', pronta_em: em, pendente: null,
      ...(atual.em_uso ? { versoes: [...(atual.versoes ?? []), atual.em_uso], em_uso: null } : {}),
    };
    const nova = refeita ? conteudoMudou(comCena(linha, pronta)) : comCena(linha, pronta);
    const ps = prontas(nova);
    const final = ps.length === 1 && ps[0].pronta ? { path: ps[0].pronta, de: [ps[0].id], em } : undefined;
    return { linha: nova, fecho: { ...(final ? { final } : {}), ...fechoSeParou(nova, em) } };
  });
}

// adotar: a cena original (o vídeo pronto de onde este continua) passa pelo mesmo passo
// final das cenas (cog-ffmpeg no tamanho do vídeo, 30 qps, áudio da cena, o último quadro),
// sem legenda nova (a do original já está queimada). Terminou: a cena tem `pronta` e o
// passo seguinte conclui (o arquivo do vídeo é ela). Falhou: a cena falha e o vídeo fica
// `failed` com "Tentar de novo".
async function adotar<J extends VideoNoMotor>(ctx: Contexto<J>) {
  const { f, job, cena } = ctx;
  const origem = (ctx.config.origem as { path?: unknown } | null | undefined)?.path;
  if (typeof origem !== 'string' || !origem) throw new ErroDaCena(FRASE_ORIGINAL);
  const formato = formatoDo(ctx.config);
  if (!formato) throw new ErroDaCena(FRASE_SEM_FORMATO);
  const c = caminhos(job.id, cena.id, cena.tentativa);
  const pend = pendenteDe(cena);
  if (pend?.passo === 'adotar' && pend.id) return await conferirAdotar(ctx, pend, c);
  try {
    const token = await f.tokenDoReplicate();
    const entry = await f.modeloDaLegenda();
    const saida = f.regras.saidaDoFfmpeg;
    const nomeDoQuadro = c.ultimoQuadro.slice(c.ultimoQuadro.lastIndexOf('/') + 1);
    const caminhoDoQuadro = saida.caminho.slice(0, saida.caminho.lastIndexOf('/') + 1) + nomeDoQuadro;
    const input: Record<string, unknown> = {
      ...renderInputTemplate(entry.input_template, {}),
      file1: await f.assinar(origem, 7200),
      output1: saida.nome,
      output2: nomeDoQuadro,
      command: paraCogFfmpeg(comandoDaCena(
        false, saida.caminho, caminhoDoQuadro, tamanhoDoVideo(formato, String(ctx.config.resolucao ?? '')),
      )),
    };
    await criarEGravar(ctx, token, entry, input, {}, (id) => novoPendente('adotar', id, ctx.agora));
  } catch (err) {
    if (err instanceof ErroDaCena) throw err;
    if (!transiente(err)) {
      console.error('[linha] preparar o original', job.id, errText(err).slice(0, 300));
      throw new ErroDaCena(FRASE_ORIGINAL);
    }
    await esperarNoPasso(ctx, 'adotar', f.regras.prazoDaLegendaMs, FRASE_ORIGINAL);
  }
}

async function conferirAdotar<J extends VideoNoMotor>(ctx: Contexto<J>, pend: Pendente, c: ReturnType<typeof caminhos>) {
  const { f, job, cena } = ctx;
  const token = await f.tokenDoReplicate();
  let p: { status: string; output: unknown; error: string | null };
  try {
    p = await f.lerPredicao(token, pend.id);
  } catch (err) {
    if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs, FRASE_ORIGINAL)) return;
    throw new ErroDaCena(FRASE_ORIGINAL);
  }
  if (['failed', 'canceled', 'aborted'].includes(p.status)) {
    console.error('[linha] preparar o original falhou', job.id, String(p.error ?? p.status).slice(0, 300));
    throw new ErroDaCena(FRASE_ORIGINAL);
  }
  if (p.status !== 'succeeded') {
    if (passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs)) {
      await cancelarSemErro(f, token, pend.id);
      throw new ErroDaCena(FRASE_ORIGINAL);
    }
    return;
  }
  const { video, quadro } = saidasDoFfmpeg(p.output);
  if (!video) throw new ErroDaCena(FRASE_ORIGINAL_EXPIROU); // terminou bem e sem saída: o provedor já apagou
  try {
    await f.guardarDoProvedor(video, c.pronta);
  } catch (err) {
    if (arquivoExpirou(err)) throw new ErroDaCena(FRASE_ORIGINAL_EXPIROU);
    if (esperar(err, acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDaLegendaMs, FRASE_ORIGINAL)) return;
    throw new ErroDaCena(FRASE_ORIGINAL);
  }
  let ultimo: string | undefined;
  if (quadro) {
    await f.guardarDoProvedor(quadro, c.ultimoQuadro).then(
      () => { ultimo = c.ultimoQuadro; },
      (err) => console.warn('[linha] último quadro do original', job.id, errText(err).slice(0, 200)),
    );
  }
  // a duração vem do linha_continuar (guardada na origem ou lida do começo do arquivo)
  await gravarCena(ctx, (x) => ({
    ...x, pronta: c.pronta, ...(ultimo ? { ultimo_quadro: ultimo } : {}), pendente: null, erro: null,
  }));
}

const PASSOS: Record<PassoDaCena, <J extends VideoNoMotor>(ctx: Contexto<J>) => Promise<unknown>> = {
  adotar,
  narrar,
  gerar,
  corrigir,
  juntar_fala: juntarFala,
  legendar,
  concluir,
};

// ── junção das cenas prontas no arquivo do vídeo ─────────────────────────────

const mesmas = (a: readonly string[] | null | undefined, b: readonly string[]) =>
  !!a && a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * A junção falhou: o vídeo fica pronto com o arquivo anterior e `linha.juncao.erro` (a
 * tela oferece "Juntar de novo"). `deId`: só se a junção rodando ainda é esta.
 */
function falharJuncao<J extends VideoNoMotor>(
  ctx: ContextoDaLinha<J>, ids: string[], n: number, deId?: string, frase = FRASE_JUNCAO,
) {
  const em = new Date(ctx.agora).toISOString();
  return gravarLinha(ctx, (l) => {
    if (deId && l.juncao?.pendente?.id !== deId) return null;
    const juncao: JuncaoDaLinha = { pendente: null, de: ids, desde: l.juncao?.desde ?? em, n, erro: frase };
    const nova: LinhaDoTempo = { ...l, juncao };
    return { linha: nova, fecho: cenaAtiva(nova) ? {} : { status: 'done', error: null } };
  });
}

/**
 * Passo `juntar` (sem cena andando, com 2+ prontas fora de dia com o arquivo): o
 * util_concat do catálogo, do mesmo jeito que montarNoServidor (as URLs assinadas das
 * cenas prontas, na ordem), com saída em final-<n>.mp4. Erro passageiro antes de enviar
 * espera com prazo (marca em linha.juncao, sem pendente).
 */
async function juntar<J extends VideoNoMotor>(ctx: ContextoDaLinha<J>, ids: string[]) {
  const { f, job, linha } = ctx;
  const j = linha.juncao;
  const marca = j && !j.pendente && !j.erro && mesmas(j.de, ids) ? j : null;
  const n = marca?.n ?? proximoFinal(linha);
  const desde = new Date(ctx.agora).toISOString();
  try {
    const token = await f.tokenDoReplicate();
    const entry = await f.modeloUtil('util_concat');
    const urls: string[] = [];
    for (const id of ids) {
      const arquivo = linha.cenas[id]?.pronta;
      if (!arquivo) throw new ErroDaCena(FRASE_JUNCAO);
      urls.push(await f.assinar(arquivo, 7200));
    }
    const input = renderInputTemplate(entry.input_template, { reference_urls: urls });
    if (missingRequiredInputs(entry, input).length) throw new ErroDaCena(FRASE_JUNCAO);
    const p = await f.criarPredicao(token, entry, input);
    try {
      await f.somarCusto(job, entry, {});
      const pendente = { id: p.id, rp_id: p.id, desde };
      const gravou = await gravarLinha(ctx, (l) => {
        const agora = idsParaJuntar(l);
        if (l.juncao?.pendente || !agora || !mesmas(agora, ids)) return null;
        const juncao: JuncaoDaLinha = { pendente, de: ids, desde: marca?.desde ?? desde, n, erro: null };
        return { linha: { ...l, juncao } };
      });
      if (!gravou) await cancelarSemErro(f, token, p.id);
    } catch (err) {
      await cancelarSemErro(f, token, p.id);
      throw err;
    }
  } catch (err) {
    if (transiente(err)) {
      if (!marca) {
        await gravarLinha(ctx, (l) => {
          if (l.juncao?.pendente) return null;
          const juncao: JuncaoDaLinha = { pendente: null, de: ids, desde, n, erro: null };
          return { linha: { ...l, juncao } };
        });
        return;
      }
      if (!passou(acordado(ctx, marca.desde), ctx.agora, f.regras.prazoDoClipeMs)) return;
    }
    console.error('[linha] junção', job.id, errText(err).slice(0, 300));
    await falharJuncao(ctx, ids, n);
  }
}

/**
 * Confere a junção rodando; pronta, vira o arquivo do vídeo (cena que chegou no meio junta
 * depois). true = terminou ou falhou (gravou); false = ainda rodando.
 */
async function conferirJuncao<J extends VideoNoMotor>(ctx: ContextoDaLinha<J>, j: JuncaoDaLinha): Promise<boolean> {
  const { f, job } = ctx;
  const pend = j.pendente as { id: string; desde: string };
  const destino = caminhoDoFinal(job.id, j.n);
  const token = await f.tokenDoReplicate();
  let url: string | null;
  try {
    url = await f.consultarClipe(token, pend.id);
  } catch (err) {
    if (transiente(err) && !passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs)) return false;
    console.error('[linha] junção', job.id, errText(err).slice(0, 300));
    await falharJuncao(ctx, j.de, j.n, pend.id, terminouSemArquivo(err) ? FRASE_JUNCAO_EXPIROU : FRASE_JUNCAO);
    return true;
  }
  if (!url) {
    if (!passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs)) return false;
    await cancelarSemErro(f, token, pend.id);
    await falharJuncao(ctx, j.de, j.n, pend.id);
    return true;
  }
  try {
    await f.guardarDoProvedor(url, destino);
  } catch (err) {
    if (transiente(err) && !passou(acordado(ctx, pend.desde), ctx.agora, f.regras.prazoDoClipeMs)) return false;
    console.error('[linha] guardar a junção', job.id, errText(err).slice(0, 300));
    await falharJuncao(ctx, j.de, j.n, pend.id, arquivoExpirou(err) ? FRASE_JUNCAO_EXPIROU : FRASE_JUNCAO);
    return true;
  }
  await gravarLinha(ctx, (l) => {
    if (l.juncao?.pendente?.id !== pend.id) return null;
    const em = new Date(ctx.agora).toISOString();
    // uma cena da junção foi apagada no meio (ou a lista se perdeu, de = [], e não sobram
    // duas prontas): o arquivo tem cena que saiu do vídeo e não vira o vídeo. O motor
    // junta as de agora; com uma pronta só, o vídeo é ela; sem nenhuma, fica sem arquivo.
    // O número fica usado (a próxima junção não grava por cima).
    const apagada = l.juncao.de.some((id) => !l.ordem.includes(id));
    if (apagada || (!l.juncao.de.length && prontas(l).length < 2)) {
      const nova: LinhaDoTempo = { ...l, juncao: null, ultimo_final: Math.max(l.ultimo_final ?? 0, j.n) };
      return { linha: nova, fecho: fechoSeParou(nova, em) };
    }
    // as cenas que a junção tem, relidas agora: trocar versão no meio marca a junção como
    // velha (de = []) e o arquivo não fica em dia; reordenar muda a lista esperada
    const final: Final = { path: destino, de: l.juncao.de, em };
    const nova: LinhaDoTempo = { ...l, juncao: null, final };
    const parou = !cenaAtiva(nova) && !idsParaJuntar(nova);
    return { linha: nova, fecho: { final, ...(parou ? { status: 'done', error: null } : {}) } };
  });
  return true;
}

/**
 * Um passo da linha do tempo do vídeo, gravado. Nunca lança: erro de um passo vira a
 * cena "falhou" com frase humana (o vídeo volta a pronto, ou falhou sem cena pronta);
 * erro do próprio banco fica no log e a próxima chamada tenta de novo.
 *
 * Ordem: a junção rodando é conferida primeiro (ela termina mesmo com cena nova
 * gerando; ainda rodando, a cena da vez anda no mesmo tick); depois a cena ativa (uma
 * por vez: a que já saiu da fila, senão a primeira da fila); sem cena andando, a junção
 * das prontas, ou o fecho do vídeo.
 */
export async function passoDaLinha<J extends VideoNoMotor>(service: unknown, job: J, f: FerramentasDaLinha<J>): Promise<void> {
  try {
    const lido = await ler(service, job.id);
    if (!lido || !ANDANDO.includes(lido.status)) return;
    job.artifacts = lido.artifacts ?? {};
    const linha = linhaDe(lido.artifacts);
    if (!linha) {
      await gravar(service, job.id, () => ({ status: 'failed', error: FRASE_SEM_CENAS }));
      return;
    }
    const agora = (f.agora ?? Date.now)();
    const retomado = (lido.artifacts as { retomado_em?: unknown } | null)?.retomado_em;
    const base: ContextoDaLinha<J> = {
      service, job, f, config: lido.config ?? {}, linha, agora,
      ...(typeof retomado === 'string' ? { retomadoEm: retomado } : {}),
    };
    const cena = cenaAtiva(linha);
    if (linha.juncao?.pendente?.id) {
      // a junção rodando é conferida primeiro; terminou (ou falhou), o tick acaba aqui; ainda
      // rodando, a cena da vez anda no mesmo tick (a junção não segura a fila)
      const terminou = await conferirJuncao(base, linha.juncao).catch(async (err) => {
        console.error('[linha] junção', job.id, errText(err).slice(0, 300));
        if (!transiente(err)) await falharJuncao(base, linha.juncao!.de, linha.juncao!.n, linha.juncao!.pendente!.id);
        return true;
      });
      if (terminou || !cena) return;
    }
    if (!cena) {
      const ids = idsParaJuntar(linha);
      // as cenas voltaram a ser as de uma versão guardada (Desfazer com a junção já enviada):
      // o arquivo dela volta a ser o do vídeo, sem juntar de novo
      if (ids && montagemDasProntas(linha)) {
        const em = new Date(agora).toISOString();
        await gravarLinha(base, (l) => {
          const m = cenaAtiva(l) || l.juncao?.pendente || !idsParaJuntar(l) ? null : montagemDasProntas(l);
          if (!m) return null;
          const final: Final = { path: m.path, de: [...m.de], em };
          return { linha: { ...l, juncao: null }, fecho: { final, status: 'done', error: null } };
        });
        return;
      }
      if (ids) {
        await juntar(base, ids);
        return;
      }
      // nada anda nem a juntar (cancelada por fora, retomada sem cena): o vídeo para no estado certo
      const em = new Date(agora).toISOString();
      await gravarLinha(base, (l) =>
        cenaAtiva(l) || l.juncao?.pendente || idsParaJuntar(l) ? null : { linha: l, fecho: fechoSeParou(l, em) }
      );
      return;
    }
    const passo = passoSeguinte(cena);
    if (!passo) return;
    const ctx: Contexto<J> = { ...base, cena };
    try {
      await PASSOS[passo](ctx);
    } catch (err) {
      // passageiro (rede, 429, 5xx) que escapou do passo: espera até o prazo, contado do
      // começo do passo (marca em pendente); depois a cena falha com a frase do passo
      if (transiente(err)) {
        console.warn('[linha] passo', passo, job.id, cena.id, 'passageiro:', errText(err).slice(0, 200));
        const marca = passo === 'juntar_fala'
          ? 'fala'
          : passo === 'legendar' || passo === 'concluir'
          ? 'legenda'
          : passo === 'corrigir'
          ? 'corrigir'
          : 'clipe';
        try {
          await esperarNoPasso(ctx, pendenteDe(cena)?.passo ?? marca, f.regras.prazoDoClipeMs, RESERVA[passo]);
          return;
        } catch (prazo) {
          err = prazo;
        }
      }
      console.error('[linha] passo', passo, job.id, cena.id, errText(err).slice(0, 400));
      await falharCena(ctx, fraseDaCena(err, passo));
    }
  } catch (err) {
    console.error('[linha] não gravou', job.id, errText(err).slice(0, 400));
  }
}
