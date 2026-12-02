// Testes puros de mp4-info.ts com MP4s montados caixa a caixa.
//   bunx deno test --allow-all supabase/tests/_shared/mp4-info_test.ts
import { assertEquals } from 'jsr:@std/assert@1';
import { duracaoDoMp4, lerMp4 } from '../../functions/_shared/mp4-info.ts';

function caixa(tipo: string, corpo: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + corpo.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set([...tipo].map((c) => c.charCodeAt(0)), 4);
  out.set(corpo, 8);
  return out;
}
const junta = (...partes: Uint8Array[]) => {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of partes) { out.set(p, at); at += p.length; }
  return out;
};

function mvhd(escala: number, duracao: number): Uint8Array {
  const corpo = new Uint8Array(100);
  const dv = new DataView(corpo.buffer);
  dv.setUint32(12, escala);
  dv.setUint32(16, duracao);
  return caixa('mvhd', corpo);
}

/** tkhd versão 0 com o tamanho (16.16) e a matriz (identidade, ou 90°). */
function tkhd(w: number, h: number, girado = false): Uint8Array {
  const corpo = new Uint8Array(84);
  const dv = new DataView(corpo.buffer);
  const m = 40;
  if (girado) { dv.setInt32(m, 0); dv.setInt32(m + 4, 65536); dv.setInt32(m + 12, -65536); dv.setInt32(m + 16, 0); }
  else { dv.setInt32(m, 65536); dv.setInt32(m + 16, 65536); }
  dv.setInt32(m + 32, 0x40000000);
  dv.setUint32(76, w * 65536);
  dv.setUint32(80, h * 65536);
  return caixa('tkhd', corpo);
}

const mp4 = (moov: Uint8Array, antes = new Uint8Array(0)) => junta(caixa('ftyp', new Uint8Array(8)), antes, moov);

Deno.test('lerMp4: duração do mvhd e tamanho do tkhd da trilha de vídeo (a de áudio, sem tamanho, é pulada)', () => {
  const moov = caixa('moov', junta(mvhd(1000, 12500), caixa('trak', tkhd(0, 0)), caixa('trak', tkhd(1080, 1920))));
  assertEquals(lerMp4(mp4(moov)), { duracao: 12.5, largura: 1080, altura: 1920 });
  assertEquals(duracaoDoMp4(mp4(moov)), 12.5);
});

Deno.test('lerMp4: vídeo de celular gravado deitado com rotação de 90° é lido em pé', () => {
  const moov = caixa('moov', junta(mvhd(600, 6000), caixa('trak', tkhd(1920, 1080, true))));
  assertEquals(lerMp4(mp4(moov)), { duracao: 10, largura: 1080, altura: 1920 });
});

Deno.test('lerMp4: trecho do fim do arquivo (sem +faststart) acha o moov pelo nome', () => {
  const moov = caixa('moov', junta(mvhd(1000, 7000), caixa('trak', tkhd(1280, 720))));
  const arquivo = junta(caixa('ftyp', new Uint8Array(8)), caixa('mdat', new Uint8Array(5000).fill(7)), moov);
  const fim = arquivo.slice(arquivo.length - moov.length - 300); // começa no meio do mdat
  assertEquals(lerMp4(fim), { duracao: 7, largura: 1280, altura: 720 });
});

Deno.test('lerMp4: sem moov (trecho só de mdat) nada se sabe', () => {
  assertEquals(lerMp4(new Uint8Array(2000).fill(1)), { duracao: null, largura: null, altura: null });
  assertEquals(duracaoDoMp4(new Uint8Array(20)), null);
});
