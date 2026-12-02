// _shared/reference-images.ts — prepara a imagem de um slide do post de
// referência: confere que é imagem de verdade, reduz para o tamanho de análise e
// devolve os pixels para a medição de cores (reference-plan.ts).
//
// A biblioteca de imagem é carregada só quando usada (como a do resvg em
// claude-arte.ts): quem importa este arquivo sem analisar não paga o peso.
// Medido em 10/11/2026 com página real de 1451×1934: ~200 ms por imagem.

import { barShare, contentBox, hasBars, letterbox, type Bars } from './letterbox.ts';
import type { Pixels } from './reference-plan.ts';
import { packPixels, type FinePixels } from './reference-type.ts';
import { tipoDaImagem } from './mcp-photos.ts';

/** Lado maior da imagem guardada e enviada à IA. */
const ANALYSIS_WIDTH = 1080;
/** Largura usada na medição de cores: metade basta e poupa memória. */
const MEASURE_WIDTH = 540;
/**
 * Teto de pontos da imagem original. Decodificar gasta 4 bytes por ponto: uma
 * imagem de 4096×2731 (11 milhões) derrubou a função no terceiro slide
 * (10/11/2026). Acima do teto a imagem é recusada ANTES de decodificar.
 */
export const MAX_PIXELS = 6_000_000;
/** Teto do arquivo original (o maior visto foi 1,5 MB). */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

interface DecodedImage {
  width: number;
  height: number;
  bitmap: Uint8ClampedArray;
  resize(width: number, height: number): DecodedImage;
  crop(x: number, y: number, width: number, height: number): DecodedImage;
  encode(compression?: number): Promise<Uint8Array>;
  encodeJPEG(quality?: number): Promise<Uint8Array>;
}

let decoder: Promise<(bytes: Uint8Array) => Promise<DecodedImage>> | null = null;

function loadDecoder() {
  decoder ??= import('https://deno.land/x/imagescript@1.3.0/mod.ts').then(
    (mod) => (bytes: Uint8Array) => mod.decode(bytes) as unknown as Promise<DecodedImage>,
  );
  return decoder;
}

// WebP: o Instagram entrega a imagem inteira de alguns posts só nesse formato
// (13/11/2026) e a biblioteca acima não abre. O decodificador é o libwebp em
// wasm, carregado só quando chega um WebP (como o resvg em claude-arte.ts).
const WEBP_WASM = 'https://cdn.jsdelivr.net/npm/@jsquash/webp@1.5.0/codec/dec/webp_dec.wasm';
let webpDecoder: Promise<(bytes: Uint8Array) => Promise<DecodedImage>> | null = null;
/** WebP sem perda de 1×1 ponto. */
const WEBP_MINIMO = 'UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAcQEf0PRET/Aw==';

function loadWebpDecoder() {
  webpDecoder ??= (async () => {
    // literais: o empacotador das edges só leva o que enxerga
    const [webp, imagescript, wasm] = await Promise.all([
      import('npm:@jsquash/webp@1.5.0/decode.js'),
      import('https://deno.land/x/imagescript@1.3.0/mod.ts'),
      fetch(WEBP_WASM).then((r) => {
        if (!r.ok) throw new Error(`webp wasm: ${r.status}`);
        return r.arrayBuffer();
      }),
    ]);
    // init só guarda a promessa da instanciação: o decode de uma imagem mínima
    // espera ela terminar, e uma falha aqui não fica guardada (catch abaixo)
    await webp.init(await WebAssembly.compile(wasm));
    await webp.default(Uint8Array.from(atob(WEBP_MINIMO), (c) => c.charCodeAt(0)).buffer);
    return async (bytes: Uint8Array) => {
      const copy = new Uint8Array(bytes);
      const pixels = await webp.default(copy.buffer);
      const image = new imagescript.Image(pixels.width, pixels.height);
      image.bitmap.set(pixels.data);
      return image as unknown as DecodedImage;
    };
  })();
  // falha ao carregar (rede) não fica guardada: a próxima leitura tenta de novo
  webpDecoder.catch(() => {
    webpDecoder = null;
  });
  return webpDecoder;
}

/** Abaixo disto um ponto conta como transparente. */
const ALFA_TRANSPARENTE = 16;
/** Parte mínima de pontos transparentes para o arquivo valer como recorte pronto. */
const TRANSPARENCIA_MINIMA = 0.02;

/**
 * A imagem tem fundo transparente DE VERDADE? Conta os pontos com alfa perto de
 * zero na imagem inteira: PNG opaco (fundo branco, xadrez desenhado) e arquivo
 * com meia dúzia de pontos vazados não passam. `rgba` = 4 bytes por ponto.
 */
export function temTransparenciaDeVerdade(rgba: ArrayLike<number>, largura: number, altura: number): boolean {
  const total = largura * altura;
  if (!(total > 0) || rgba.length < total * 4) return false;
  let transparentes = 0;
  for (let i = 3; i < total * 4; i += 4) if (rgba[i] < ALFA_TRANSPARENTE) transparentes++;
  return transparentes / total >= TRANSPARENCIA_MINIMA;
}

/**
 * Recorte sem fundo. PNG que já veio com transparência de verdade (GPT Image com
 * `background: "transparent"`) não passa pela remoção de fundo: o canal alfa
 * devolvido fica como veio e a imagem só é cortada rente à figura
 * (`nativa: true`). Sem transparência, o branco liso que encosta na borda vira
 * transparente (a figura não é tocada, mesmo com branco dentro dela: o
 * preenchimento parte só da borda). Falha ao decodificar: devolve o que veio.
 */
export async function recortePronto(bytes: Uint8Array): Promise<{ bytes: Uint8Array; nativa: boolean }> {
  try {
    const image = await (await loadDecoder())(bytes);
    const { width: w, height: h, bitmap: px } = image;
    if (temTransparenciaDeVerdade(px, w, h)) return { bytes: await rente(image), nativa: true };
    const branco = (i: number) => px[i] > 232 && px[i + 1] > 232 && px[i + 2] > 232;
    const visto = new Uint8Array(w * h);
    const fila: number[] = [];
    const empurra = (x: number, y: number) => {
      const p = y * w + x;
      if (visto[p] || !branco(p * 4)) return;
      visto[p] = 1;
      fila.push(p);
    };
    for (let x = 0; x < w; x++) { empurra(x, 0); empurra(x, h - 1); }
    for (let y = 0; y < h; y++) { empurra(0, y); empurra(w - 1, y); }
    while (fila.length) {
      const p = fila.pop()!;
      px[p * 4 + 3] = 0;
      const x = p % w, y = (p - x) / w;
      if (x > 0) empurra(x - 1, y);
      if (x < w - 1) empurra(x + 1, y);
      if (y > 0) empurra(x, y - 1);
      if (y < h - 1) empurra(x, y + 1);
    }
    return { bytes: await rente(image), nativa: false };
  } catch {
    return { bytes, nativa: false };
  }
}

/** O recorte sem fundo (ver `recortePronto`), só os bytes. */
export async function recorteSemFundo(bytes: Uint8Array): Promise<Uint8Array> {
  return (await recortePronto(bytes)).bytes;
}

/**
 * Corta o recorte rente à figura (com 3% de folga): a margem transparente em
 * volta encolhia a figura dentro da caixa do slide (12/11/2026).
 */
async function rente(image: DecodedImage): Promise<Uint8Array> {
  const { width: w, height: h, bitmap: px } = image;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return await image.encode(1);
  const folga = Math.round(Math.max(w, h) * 0.03);
  const cx = Math.max(0, x0 - folga), cy = Math.max(0, y0 - folga);
  const cw = Math.min(w, x1 + folga + 1) - cx, ch = Math.min(h, y1 + folga + 1) - cy;
  if (cw >= w * 0.97 && ch >= h * 0.97) return await image.encode(1);
  return await image.crop(cx, cy, cw, ch).encode(1);
}

/**
 * A foto do slide em JPEG (qualidade 85): o PNG de 1,3 MB deixava o slide
 * cinza na tela até carregar (12/11/2026). Já JPEG ou falha ao converter:
 * devolve o que veio, para nunca perder a foto.
 */
export async function fotoLeve(bytes: Uint8Array): Promise<{ bytes: Uint8Array; jpeg: boolean }> {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { bytes, jpeg: true };
  try {
    const image = await (await loadDecoder())(bytes);
    const jpeg = await image.encodeJPEG(85);
    return jpeg.length && jpeg.length < bytes.length ? { bytes: jpeg, jpeg: true } : { bytes, jpeg: false };
  } catch {
    return { bytes, jpeg: false };
  }
}

/**
 * A orientação EXIF de um JPEG (tag 0x0112 do IFD0): 1 = como está gravado; 2 a
 * 8 = o visor gira ou espelha. null = não é JPEG, não tem EXIF ou não tem a tag.
 * Lida do cabeçalho, sem decodificar.
 */
export function orientacaoExif(b: Uint8Array): number | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    // começo dos dados da imagem: o EXIF vem antes
    if (marker === 0xda || marker === 0xd9) return null;
    const size = (b[i + 2] << 8) | b[i + 3];
    if (size < 2) return null;
    if (marker === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 10)) === 'Exif\0\0') {
      const tiff = i + 10;
      const fim = Math.min(b.length, i + 2 + size);
      const ordem = String.fromCharCode(b[tiff], b[tiff + 1]);
      if (ordem !== 'II' && ordem !== 'MM') return null;
      const le = ordem === 'II';
      const u16 = (o: number) => (o + 2 > fim ? -1 : le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o: number) =>
        o + 4 > fim ? -1 : le
          ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
          : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
      const ifd = u32(tiff + 4);
      if (ifd < 8) return null;
      const total = u16(tiff + ifd);
      for (let n = 0; n < total; n++) {
        const entrada = tiff + ifd + 2 + n * 12;
        if (u16(entrada) === 0x0112) {
          const valor = u16(entrada + 8);
          return valor >= 1 && valor <= 8 ? valor : null;
        }
      }
      return null;
    }
    i += 2 + size;
  }
  return null;
}

/**
 * Uma imagem cortada num retângulo, em JPEG (qualidade 92). Só corta, nunca
 * aumenta. PNG, JPEG ou WebP. null = não deu para abrir, a imagem passa do teto
 * de pontos ou o retângulo não cabe nela: quem chama segue com a imagem inteira.
 */
export async function recortarImagem(
  bytes: Uint8Array,
  corte: { x: number; y: number; w: number; h: number },
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  try {
    const kind = tipoDaImagem(bytes);
    if (!kind) return null;
    const size = kind.ext === 'webp' ? webpSize(bytes) : imageSize(bytes);
    if (!size || size.width * size.height > MAX_PIXELS) return null;
    if (corte.x < 0 || corte.y < 0 || corte.w < 1 || corte.h < 1) return null;
    if (corte.x + corte.w > size.width || corte.y + corte.h > size.height) return null;
    const image = await (await (kind.ext === 'webp' ? loadWebpDecoder() : loadDecoder()))(bytes);
    const cortada = image.crop(corte.x, corte.y, corte.w, corte.h);
    const jpeg = await cortada.encodeJPEG(92);
    return jpeg.length ? { bytes: jpeg, width: cortada.width, height: cortada.height } : null;
  } catch (error) {
    console.warn('[reference-images] recorte não saiu:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Largura e altura lidas do cabeçalho (PNG: IHDR; JPEG: marcador SOF), sem
 * decodificar. null = cabeçalho que não deu para ler.
 */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b.length >= 24) {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    // marcadores sem tamanho
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = (b[i + 2] << 8) | b[i + 3];
    // SOF0–SOF15, menos DHT (C4), JPG (C8) e DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

/**
 * Largura e altura do cabeçalho do WebP nas três variantes: com perda (VP8), sem
 * perda (VP8L) e estendido (VP8X). Separado de imageSize, que segue só JPEG e
 * PNG: quem usa imageSize (generate-image) trata "sem tamanho" como "não é foto
 * que eu leio".
 */
export function webpSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 30 || String.fromCharCode(b[8], b[9], b[10], b[11]) !== 'WEBP') return null;
  const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
  if (chunk === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    return {
      width: ((b[21] | (b[22] << 8)) & 0x3fff) + 1,
      height: (((b[22] >> 6) | (b[23] << 2) | (b[24] << 10)) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8X') {
    if (b[20] & 0x02) return null; // animado: não é slide
    return {
      width: (b[24] | (b[25] << 8) | (b[26] << 16)) + 1,
      height: (b[27] | (b[28] << 8) | (b[29] << 16)) + 1,
    };
  }
  return null;
}

function isAnimatedWebp(b: Uint8Array): boolean {
  return b.length >= 21 && String.fromCharCode(b[12], b[13], b[14], b[15]) === 'VP8X' && (b[20] & 0x02) !== 0;
}

export class ImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageError';
  }
}

export interface PreparedSlide {
  /** JPEG reduzido: é o que fica guardado e o que a IA vê */
  jpeg: Uint8Array;
  width: number;
  height: number;
  pixels: Pixels;
  /**
   * A imagem na largura de análise, em RGB565: é onde a tipografia é medida
   * (reference-type.ts). Na metade da largura o "x" de um texto de corpo tem 7
   * pontos e um ponto de erro vira 14% no tamanho da letra. Pesa ~3 MB por
   * slide: quem mede solta (`fine = undefined`) assim que termina.
   */
  fine?: FinePixels;
}

/** JPEG, PNG e WebP: é o que as redes entregam. Qualquer outro arquivo é recusado antes de decodificar. */
export async function prepareSlide(bytes: Uint8Array): Promise<PreparedSlide> {
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw new ImageError('Imagem grande demais.');
  const kind = tipoDaImagem(bytes);
  if (!kind) throw new ImageError('Isso não é uma imagem que dê para abrir.');
  if (kind.ext === 'webp' && isAnimatedWebp(bytes)) {
    throw new ImageError('Essa imagem é animada. Envie os prints dos slides.');
  }
  const size = kind.ext === 'webp' ? webpSize(bytes) : imageSize(bytes);
  if (!size) throw new ImageError('Não deu para abrir essa imagem.');
  if (size.width * size.height > MAX_PIXELS) throw new ImageError('Imagem grande demais para analisar.');
  let decode: (bytes: Uint8Array) => Promise<DecodedImage>;
  try {
    decode = await (kind.ext === 'webp' ? loadWebpDecoder() : loadDecoder());
  } catch (error) {
    // a biblioteca não carregou (rede): o defeito não é da imagem, e tentar de novo resolve
    console.warn('[reference-images] decodificador não carregou:', kind.ext, error instanceof Error ? error.message : error);
    throw new ImageError('Não deu para preparar a leitura agora. Tente de novo em instantes.');
  }
  let image: DecodedImage;
  try {
    image = await decode(bytes);
  } catch (error) {
    console.warn('[reference-images] imagem que não abriu:', kind.ext, error instanceof Error ? error.message : error);
    throw new ImageError('Não deu para abrir essa imagem.');
  }
  if (image.width < 200 || image.height < 200) throw new ImageError('Imagem pequena demais para analisar.');
  if (image.width > ANALYSIS_WIDTH) {
    image = image.resize(ANALYSIS_WIDTH, Math.round((image.height * ANALYSIS_WIDTH) / image.width));
  }
  const jpeg = await image.encodeJPEG(82);
  const width = image.width;
  const height = image.height;
  // antes de reduzir: a redução reaproveita a mesma imagem
  const fine = packPixels(image.bitmap, width, height);
  // o JPEG já foi gerado: a mesma imagem é reduzida de novo para a medição (sem cópia)
  const small = width > MEASURE_WIDTH ? image.resize(MEASURE_WIDTH, Math.round((height * MEASURE_WIDTH) / width)) : image;
  return { jpeg, width, height, fine, pixels: { data: small.bitmap, width: small.width, height: small.height } };
}

/**
 * Slide que já está guardado (gravado por prepareSlide: JPEG de até 1080 de
 * largura). Só decodifica para medir: o JPEG guardado é reaproveitado como está.
 * Recodificar os slides a cada nova análise gastava processamento à toa e
 * ajudou a estourar o limite da função (11/11/2026).
 */
export async function prepareStoredSlide(bytes: Uint8Array): Promise<PreparedSlide> {
  let image: DecodedImage;
  try {
    image = await (await loadDecoder())(bytes);
  } catch {
    throw new ImageError('Não deu para abrir essa imagem.');
  }
  const width = image.width;
  const height = image.height;
  const fine = packPixels(image.bitmap, width, height);
  const small = width > MEASURE_WIDTH ? image.resize(MEASURE_WIDTH, Math.round((height * MEASURE_WIDTH) / width)) : image;
  return { jpeg: bytes, width, height, fine, pixels: { data: small.bitmap, width: small.width, height: small.height } };
}

/**
 * Só a imagem de medição (RGB565) de um slide guardado: decodifica e empacota,
 * sem reduzir nem recodificar. É o que a medição de um modelo antigo usa.
 */
export async function storedFine(bytes: Uint8Array): Promise<FinePixels> {
  let image: DecodedImage;
  try {
    image = await (await loadDecoder())(bytes);
  } catch {
    throw new ImageError('Não deu para abrir essa imagem.');
  }
  return packPixels(image.bitmap, image.width, image.height);
}

const RATIOS: [string, number][] = [
  ['9:16', 9 / 16],
  ['4:5', 4 / 5],
  ['2:3', 2 / 3],
  ['3:4', 3 / 4],
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['16:9', 16 / 9],
  ['1.91:1', 1.91],
];

/** Nome da proporção mais próxima ("4:5") para largura × altura. */
export function ratioName(width: number, height: number): string {
  const ratio = width / height;
  return RATIOS.reduce((best, item) => (Math.abs(item[1] - ratio) < Math.abs(best[1] - ratio) ? item : best))[0];
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export interface BarsCheck {
  bars: Bars;
  /** quanto do quadro as tarjas ocupam (0–1); 0 = sem tarja */
  share: number;
  /** a foto sem as tarjas, em PNG; null quando não havia tarja */
  cropped: Uint8Array | null;
}

/**
 * Confere se uma foto GERADA veio com tarjas (letterbox.ts) e devolve a versão
 * cortada. Quem chama decide se gera de novo ou usa o corte. Falha ao abrir a
 * imagem devolve "sem tarja": a foto segue como veio.
 */
export async function checkBars(bytes: Uint8Array): Promise<BarsCheck> {
  const none: BarsCheck = { bars: { top: 0, bottom: 0, left: 0, right: 0 }, share: 0, cropped: null };
  const size = imageSize(bytes);
  if (!size || size.width * size.height > MAX_PIXELS) return none;
  let image: DecodedImage;
  try {
    image = await (await loadDecoder())(bytes);
  } catch {
    return none;
  }
  const bars = letterbox({ data: image.bitmap, width: image.width, height: image.height });
  if (!hasBars(bars)) return none;
  const share = Math.round(barShare(image, bars) * 1000) / 1000;
  const box = contentBox(image, bars);
  try {
    return { bars, share, cropped: await image.crop(box.x, box.y, box.w, box.h).encode(1) };
  } catch {
    return none;
  }
}
