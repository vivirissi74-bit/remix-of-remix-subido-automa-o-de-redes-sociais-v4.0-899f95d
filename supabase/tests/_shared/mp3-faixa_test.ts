import { assert, assertAlmostEquals, assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { audioFrames, crc16, cortarMp3, DEFAULT_HEADER, frameAt, ganhoMp3, loopTrack, mp3Seconds, narrationTrack, primeiroCabecalho, silenceFrame } from '../../functions/_shared/mp3-faixa.ts';

const FRAME_S = 1152 / 44100;

/** MP3 sintético: `n` quadros 128 kbps 44,1 kHz mono, com ID3 e quadro Info opcionais. */
function fakeMp3(n: number, opts: { id3?: boolean; info?: boolean; header?: Uint8Array } = {}): Uint8Array {
  const frame = silenceFrame(opts.header ?? DEFAULT_HEADER);
  const chunks: Uint8Array[] = [];
  if (opts.id3) chunks.push(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 5, 1, 2, 3, 4, 5]));
  if (opts.info) {
    const info = frame.slice();
    info.set(new TextEncoder().encode('Info'), 21);
    chunks.push(info);
  }
  for (let i = 0; i < n; i++) {
    const f = frame.slice();
    f[40] = (i % 250) + 1; // corpo diferente de zero (áudio "de verdade")
    chunks.push(f);
  }
  const out = new Uint8Array(chunks.reduce((a, c) => a + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

Deno.test('quadro de silêncio: 417 bytes em 128 kbps 44,1 kHz, sem padding nem CRC', () => {
  const s = silenceFrame(new Uint8Array([0xff, 0xfa, 0x92, 0x44])); // CRC e padding ligados, estéreo
  assertEquals(s.length, 417);
  assertEquals(s[1] & 1, 1);
  assertEquals(s[2] & 2, 0);
  assertEquals(s[3], 0x44); // canais preservados
  assert(s.subarray(4).every((b) => b === 0));
});

Deno.test('lê quadros pulando ID3 e o quadro Info do começo', () => {
  const bytes = fakeMp3(100, { id3: true, info: true });
  const frames = audioFrames(bytes);
  assertEquals(frames.length, 100);
  assertAlmostEquals(mp3Seconds(bytes), 100 * FRAME_S, 1e-6);
});

Deno.test('fala curta ganha silêncio até cobrir a cena', () => {
  const fala = fakeMp3(80, { info: true }); // ~2,09 s
  const track = narrationTrack([fala], 5);
  const secs = mp3Seconds(track);
  assert(secs >= 5 && secs < 5 + 3 * FRAME_S, `duração ${secs}`);
  // a fala vem primeiro, intacta (sem o quadro Info)
  assertEquals(track.subarray(0, 417 * 80), fala.subarray(417, 417 * 81));
});

Deno.test('cena com várias falas: em sequência; fala maior que a cena fica inteira', () => {
  const track = narrationTrack([fakeMp3(100, { id3: true }), fakeMp3(100, { info: true })], 3);
  const secs = mp3Seconds(track);
  assert(secs >= 200 * FRAME_S && secs <= 201 * FRAME_S + 1e-9, `duração ${secs}`);
});

Deno.test('cena sem fala: só silêncio no formato padrão', () => {
  const track = narrationTrack([], 4);
  const secs = mp3Seconds(track);
  assert(secs >= 4 && secs < 4 + 2 * FRAME_S);
  assert(frameAt(track, 0));
});

Deno.test('falas de formatos diferentes na mesma cena: erro', () => {
  const stereo48k = fakeMp3(10, { header: new Uint8Array([0xff, 0xfb, 0x94, 0x44]) });
  assertThrows(() => narrationTrack([fakeMp3(10), stereo48k], 2), Error, 'formatos diferentes');
});

Deno.test('trilha repetida até cobrir o vídeo', () => {
  const bed = fakeMp3(200, { id3: true, info: true }); // ~5,2 s
  const looped = loopTrack(bed, 12);
  const secs = mp3Seconds(looped);
  assert(secs >= 12 && secs < 12 + 200 * FRAME_S, `duração ${secs}`);
  assertEquals(audioFrames(looped).length % 200, 0);
});

Deno.test('arquivo sem MP3: erro claro', () => {
  assertThrows(() => loopTrack(new Uint8Array(500), 3), Error, 'sem quadros');
  assertThrows(() => narrationTrack([new Uint8Array(500)], 3), Error, 'sem quadros');
});

Deno.test('VBR: bitrate que muda entre quadros não é formato diferente', () => {
  const a = fakeMp3(10); // 128 kbps
  const b = fakeMp3(10, { header: new Uint8Array([0xff, 0xfb, 0xb0, 0xc4]) }); // 192 kbps, mesma taxa e canais
  const track = narrationTrack([a, b], 0.1);
  assert(mp3Seconds(track) >= 20 * FRAME_S);
});

Deno.test('cena sem fala: silêncio no formato das falas do vídeo', () => {
  const stereo48k = new Uint8Array([0xff, 0xfb, 0x94, 0x44]);
  const head = primeiroCabecalho(fakeMp3(5, { header: stereo48k, info: true }))!;
  const track = narrationTrack([], 2, head);
  const f = frameAt(track, 0)!;
  assertEquals(f.sampleRate, 48000);
  assertEquals(track[3] & 0xc0, 0x40);
  assertEquals(primeiroCabecalho(new Uint8Array(100)), null);
});

/** Quadro MPEG1 mono com part2_3_length e global_gain nos dois grânulos (sem áudio de verdade). */
function quadroComGanho(gg: number): Uint8Array {
  const f = silenceFrame(DEFAULT_HEADER);
  const set = (pos: number, n: number, v: number) => {
    for (let i = 0; i < n; i++) {
      const at = 4 * 8 + pos + i;
      const bit = (v >> (n - 1 - i)) & 1;
      f[at >> 3] = bit ? f[at >> 3] | (1 << (7 - (at & 7))) : f[at >> 3] & ~(1 << (7 - (at & 7)));
    }
  };
  // side info mono MPEG1: 9 + 5 + 4 bits; grânulo = 59 bits; global_gain a 21 bits do início dele
  for (const g of [18, 18 + 59]) { set(g, 12, 100); set(g + 21, 8, gg); }
  return f;
}

Deno.test('ganhoMp3: soma passos ao global_gain dos dois grânulos, com teto 255', () => {
  const ler = (b: Uint8Array, pos: number) => {
    let v = 0;
    for (let i = 0; i < 8; i++) { const at = 32 + pos + i; v = (v << 1) | ((b[at >> 3] >> (7 - (at & 7))) & 1); }
    return v;
  };
  const q = quadroComGanho(140);
  const g = ganhoMp3(q, 3);
  assertEquals([ler(g, 18 + 21), ler(g, 18 + 59 + 21)], [143, 143]);
  assertEquals(ler(ganhoMp3(quadroComGanho(254), 3), 39), 255);
  // silêncio (part2_3_length 0) fica igual; o original não muda
  assertEquals(ganhoMp3(silenceFrame(DEFAULT_HEADER), 3), silenceFrame(DEFAULT_HEADER));
  assertEquals(ler(q, 39), 140);
});

Deno.test('crc16 do MPEG (0x8005, início 0xFFFF): valor de referência CRC-16/CMS', () => {
  assertEquals(crc16(new TextEncoder().encode('123456789')), 0xaee7);
});

Deno.test('cortarMp3: fica só com os quadros até o tempo pedido', () => {
  const cortado = cortarMp3(fakeMp3(100, { id3: true, info: true }), 1);
  const n = audioFrames(cortado).length;
  assertEquals(n, Math.ceil(1 / FRAME_S));
  assertEquals(cortarMp3(fakeMp3(10), 5).length, 417 * 10);
});
