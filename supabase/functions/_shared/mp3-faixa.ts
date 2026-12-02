// Faixa de áudio MP3 montada em memória, sem ffmpeg (montagem no servidor).
//
// A montagem pelo Replicate junta a narração a cada cena com o
// lucataco/video-audio-merge em `duration_mode=video` (-shortest): se a fala for
// mais curta que a cena, o vídeo seria cortado no fim da fala. Por isso cada
// cena recebe uma faixa com as falas dela em sequência e silêncio até cobrir a
// cena inteira. E a trilha (até 30 s) é repetida até cobrir o vídeo.
//
// MP3 é uma sequência de quadros independentes: juntar arquivos do mesmo
// formato é juntar os quadros. O silêncio é um quadro com o mesmo cabeçalho do
// arquivo (taxa, canais) e corpo zerado (side info zerada = nenhuma amostra).
// Tiramos ID3 e o quadro Xing/Info/VBRI do começo de cada arquivo: com a
// contagem de quadros dele, o decodificador pararia no fim do primeiro trecho.

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

export interface Mp3Frame {
  offset: number;
  length: number;
  sampleRate: number;
  samples: number;
  /** os 4 bytes do cabeçalho */
  header: Uint8Array;
}

/** Cabeçalho de quadro MPEG Layer III em `pos`; null quando não é um. */
export function frameAt(bytes: Uint8Array, pos: number): Mp3Frame | null {
  if (pos + 4 > bytes.length) return null;
  const [b0, b1, b2, b3] = [bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
  const layer = (b1 >> 1) & 3; // 1 = Layer III
  if (version === 1 || layer !== 1) return null;
  const brIdx = (b2 >> 4) & 0xf;
  const srIdx = (b2 >> 2) & 3;
  if (brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
  const v1 = version === 3;
  const bitrate = (v1 ? BITRATES_V1 : BITRATES_V2)[brIdx] * 1000;
  const sampleRate = RATES[version][srIdx];
  const padding = (b2 >> 1) & 1;
  const length = Math.floor(((v1 ? 144 : 72) * bitrate) / sampleRate) + padding;
  if (pos + length > bytes.length) return null;
  return { offset: pos, length, sampleRate, samples: v1 ? 1152 : 576, header: new Uint8Array([b0, b1, b2, b3]) };
}

/** Pula ID3v2 no começo (tamanho syncsafe). */
function id3v2End(bytes: Uint8Array): number {
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    return 10 + size + ((bytes[5] & 0x10) ? 10 : 0);
  }
  return 0;
}

function isInfoFrame(bytes: Uint8Array, f: Mp3Frame): boolean {
  const body = new TextDecoder('latin1').decode(bytes.subarray(f.offset, f.offset + Math.min(f.length, 64)));
  return /Xing|Info|VBRI/.test(body);
}

/** Quadros de áudio do arquivo (sem ID3, sem o quadro Xing/Info). Lixo entre quadros é pulado. */
export function audioFrames(bytes: Uint8Array): Mp3Frame[] {
  const frames: Mp3Frame[] = [];
  let pos = id3v2End(bytes);
  while (pos + 4 <= bytes.length) {
    const f = frameAt(bytes, pos);
    if (!f) { pos++; continue; }
    // quadro solto no meio de dados é falso positivo: exige o próximo em seguida (ou o fim)
    const next = pos + f.length;
    if (next < bytes.length - 4 && !frameAt(bytes, next) && !(bytes[next] === 0x54 && bytes[next + 1] === 0x41 && bytes[next + 2] === 0x47)) {
      pos++;
      continue;
    }
    if (!(frames.length === 0 && isInfoFrame(bytes, f))) frames.push(f);
    pos = next;
  }
  return frames;
}

export function framesSeconds(frames: Mp3Frame[]): number {
  return frames.reduce((acc, f) => acc + f.samples / f.sampleRate, 0);
}

/** Duração real do MP3 pelos quadros (qualquer taxa). */
export function mp3Seconds(bytes: Uint8Array): number {
  return framesSeconds(audioFrames(bytes));
}

/** Quadro de silêncio no formato de `like`: sem padding, sem CRC, corpo zerado. */
export function silenceFrame(like: Uint8Array): Uint8Array {
  const b1 = like[1] | 0x01; // sem CRC
  const b2 = like[2] & ~0x02; // sem padding
  const header = new Uint8Array([0xff, b1, b2, like[3]]);
  const f = frameAt(new Uint8Array([...header, ...new Uint8Array(2000)]), 0);
  if (!f) throw new Error('mp3: cabeçalho inválido para o silêncio');
  const out = new Uint8Array(f.length);
  out.set(header, 0);
  return out;
}

/** Cabeçalho MPEG1 L3 128 kbps 44,1 kHz mono: o formato da narração quando não há fala nenhuma. */
export const DEFAULT_HEADER = new Uint8Array([0xff, 0xfb, 0x90, 0xc4]);

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/**
 * Falas em sequência e silêncio até cobrir `seconds` (com um quadro de folga).
 * Sem fala (cena de fechamento), só silêncio no formato `fallbackHeader`.
 * Falas de formatos diferentes não se misturam num arquivo: erro.
 */
export function narrationTrack(parts: Uint8Array[], seconds: number, fallbackHeader: Uint8Array = DEFAULT_HEADER): Uint8Array {
  const chunks: Uint8Array[] = [];
  let header: Uint8Array | null = null;
  let dur = 0;
  for (const bytes of parts) {
    const frames = audioFrames(bytes);
    if (!frames.length) throw new Error('mp3: fala sem quadros de áudio');
    for (const f of frames) {
      // versão/camada, taxa de amostragem e canais; o bitrate pode mudar (VBR)
      if (header && ((header[1] & 0xfe) !== (f.header[1] & 0xfe) || (header[2] & 0x0c) !== (f.header[2] & 0x0c) || (header[3] & 0xc0) !== (f.header[3] & 0xc0))) {
        throw new Error('mp3: falas em formatos diferentes na mesma cena');
      }
      header ??= f.header;
      chunks.push(bytes.subarray(f.offset, f.offset + f.length));
      dur += f.samples / f.sampleRate;
    }
  }
  const silence = silenceFrame(header ?? fallbackHeader);
  const sf = frameAt(new Uint8Array([...silence, 0, 0, 0, 0]), 0)!;
  const perFrame = sf.samples / sf.sampleRate;
  const missing = Math.max(0, seconds - dur);
  const n = Math.ceil(missing / perFrame) + 1;
  for (let i = 0; i < n; i++) chunks.push(silence);
  return concat(chunks);
}

/** Cabeçalho do primeiro quadro de áudio (o formato da fala); null se não for MP3. */
export function primeiroCabecalho(bytes: Uint8Array): Uint8Array | null {
  return audioFrames(bytes)[0]?.header ?? null;
}

/** Só os quadros de áudio até `seconds` (corta o silêncio do fim da fala, sem recomprimir). */
export function cortarMp3(bytes: Uint8Array, seconds: number): Uint8Array {
  const frames = audioFrames(bytes);
  const kept: Uint8Array[] = [];
  let t = 0;
  for (const f of frames) {
    if (t >= seconds) break;
    kept.push(bytes.subarray(f.offset, f.offset + f.length));
    t += f.samples / f.sampleRate;
  }
  return concat(kept);
}

/** Repete a faixa (a trilha) até passar de `seconds`. */
export function loopTrack(bytes: Uint8Array, seconds: number): Uint8Array {
  const frames = audioFrames(bytes);
  const one = framesSeconds(frames);
  if (!frames.length || one <= 0) throw new Error('mp3: trilha sem quadros de áudio');
  const body = concat(frames.map((f) => bytes.subarray(f.offset, f.offset + f.length)));
  const times = Math.max(1, Math.ceil(seconds / one));
  return concat(Array.from({ length: times }, () => body));
}

/**
 * Sobe (ou desce) o volume do MP3 sem decodificar nem recomprimir, como o mp3gain:
 * soma `passos` ao global_gain de cada grânulo (cada passo = 1,5 dB). Quadro de
 * silêncio (sem dados) fica como está. O pico pode passar de 0 dBFS no
 * decodificador em ponto flutuante; quem chama escolhe o ganho com folga.
 */
export function ganhoMp3(bytes: Uint8Array, passos: number): Uint8Array {
  const out = bytes.slice();
  const delta = Math.round(passos);
  if (!delta) return out;
  for (const f of audioFrames(out)) {
    const h = f.header;
    const v1 = ((h[1] >> 3) & 3) === 3;
    const crc = (h[1] & 1) === 0;
    const mono = ((h[3] >> 6) & 3) === 3;
    const nch = mono ? 1 : 2;
    let bit = (f.offset + 4 + (crc ? 2 : 0)) * 8;
    bit += v1 ? 9 + (mono ? 5 : 3) + 4 * nch : 8 + (mono ? 1 : 2);
    for (let g = 0; g < (v1 ? 2 : 1); g++) {
      for (let c = 0; c < nch; c++) {
        const p23 = lerBits(out, bit, 12);
        const ggAt = bit + 12 + 9;
        if (p23 > 0) {
          const gg = lerBits(out, ggAt, 8);
          escreverBits(out, ggAt, 8, Math.max(0, Math.min(255, gg + delta)));
        }
        // part2_3_length 12, big_values 9, global_gain 8, scalefac_compress 4|9, window flag 1,
        // 22 bits de bloco/tabelas, preflag 1 (só MPEG1), scalefac_scale 1, count1table 1
        bit += 12 + 9 + 8 + (v1 ? 4 : 9) + 1 + 22 + (v1 ? 1 : 0) + 1 + 1;
      }
    }
    // quadro com CRC: o CRC cobre os bytes 2–3 do cabeçalho e o side info (como o mp3gain)
    if (crc) {
      const lado = v1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
      const v = crc16([out[f.offset + 2], out[f.offset + 3], ...out.subarray(f.offset + 6, f.offset + 6 + lado)]);
      out[f.offset + 4] = v >> 8;
      out[f.offset + 5] = v & 0xff;
    }
  }
  return out;
}

/** CRC-16 do MPEG áudio (polinômio 0x8005, início 0xFFFF). */
export function crc16(bytes: ArrayLike<number>): number {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function lerBits(b: Uint8Array, pos: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) v = (v << 1) | ((b[(pos + i) >> 3] >> (7 - ((pos + i) & 7))) & 1);
  return v;
}

function escreverBits(b: Uint8Array, pos: number, n: number, v: number): void {
  for (let i = 0; i < n; i++) {
    const bitv = (v >> (n - 1 - i)) & 1;
    const at = (pos + i) >> 3;
    const mask = 1 << (7 - ((pos + i) & 7));
    b[at] = bitv ? b[at] | mask : b[at] & ~mask;
  }
}
