import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { cenasForaDoPadrao, comandoNormalizar, dimensoesMp4, dimensoesMp4Remoto } from '../../functions/_shared/mp4-dimensoes.ts';

function caixa(tipo: string, corpo: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + corpo.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set(new TextEncoder().encode(tipo), 4);
  out.set(corpo, 8);
  return out;
}
const junta = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((a, c) => a + c.length, 0));
  let at = 0;
  for (const c of p) { out.set(c, at); at += c.length; }
  return out;
};
function tkhd(w: number, h: number): Uint8Array {
  const corpo = new Uint8Array(84); // versão 0
  const dv = new DataView(corpo.buffer);
  dv.setUint32(76, w * 65536);
  dv.setUint32(80, h * 65536);
  return caixa('tkhd', corpo);
}
function hdlr(tipo: string): Uint8Array {
  const corpo = new Uint8Array(24);
  corpo.set(new TextEncoder().encode(tipo), 8);
  return caixa('hdlr', corpo);
}
const trak = (tipo: string, w: number, h: number) => caixa('trak', junta(tkhd(w, h), caixa('mdia', hdlr(tipo))));
const mp4 = (...traks: Uint8Array[]) =>
  junta(caixa('ftyp', new Uint8Array(8)), caixa('mdat', new Uint8Array(32)), caixa('moov', junta(...traks)));

Deno.test('dimensoesMp4: lê a faixa de vídeo (moov no fim), pulando a de som', () => {
  assertEquals(dimensoesMp4(mp4(trak('soun', 0, 0), trak('vide', 720, 1280))), { largura: 720, altura: 1280 });
});

Deno.test('dimensoesMp4: sem moov ou sem vídeo: null', () => {
  assertEquals(dimensoesMp4(caixa('ftyp', new Uint8Array(8))), null);
  assertEquals(dimensoesMp4(mp4(trak('soun', 0, 0))), null);
  assertEquals(dimensoesMp4(new Uint8Array(3)), null);
});

Deno.test('cenasForaDoPadrao: a resolução mais comum é o padrão; a diferente sai', () => {
  const a = { largura: 720, altura: 1280 };
  const b = { largura: 1080, altura: 1920 };
  assertEquals(cenasForaDoPadrao([{ shot: 1, d: a }, { shot: 2, d: b }, { shot: 3, d: a }]), { padrao: a, fora: [2] });
  assertEquals(cenasForaDoPadrao([{ shot: 1, d: a }, { shot: 2, d: a }]).fora, []);
  // empate: a primeira; ilegível não conta
  assertEquals(cenasForaDoPadrao([{ shot: 1, d: b }, { shot: 2, d: a }, { shot: 3, d: null }]), { padrao: b, fora: [2] });
  assertEquals(cenasForaDoPadrao([{ shot: 1, d: null }]), { padrao: null, fora: [] });
});

Deno.test('comandoNormalizar: escala sem distorcer, barras e som copiado', () => {
  const c = comandoNormalizar({ largura: 720, altura: 1280 }, '/src/final.mp4');
  assertEquals(c.includes('scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2'), true);
  assertEquals(c.includes('pad=720:1280'), true);
  assertEquals(c.includes('-c:a copy /src/final.mp4'), true);
  assertEquals(/[{}]/.test(c), false); // nada que o str.format do cog-ffmpeg leia como campo
});

/** fetch falso que responde Range sobre `arquivo` (ou ignora o Range, como alguns servidores). */
function servidor(arquivo: Uint8Array, comRange = true): { ler: typeof fetch; pedidos: string[] } {
  const pedidos: string[] = [];
  const ler = ((_u: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('Range') ?? '';
    pedidos.push(range);
    if (!comRange) return Promise.resolve(new Response(arquivo.slice(), { status: 200 }));
    const [, a, b] = range.match(/bytes=(\d+)-(\d+)/)!;
    return Promise.resolve(new Response(arquivo.slice(Number(a), Number(b) + 1), { status: 206 }));
  }) as typeof fetch;
  return { ler, pedidos };
}

Deno.test('dimensoesMp4Remoto: lê só cabeçalhos e a moov (moov no fim)', async () => {
  const arq = mp4(trak('vide', 1080, 1920));
  const { ler, pedidos } = servidor(arq);
  assertEquals(await dimensoesMp4Remoto('x', ler), { largura: 1080, altura: 1920 });
  assertEquals(pedidos.length, 4); // ftyp, mdat, moov (cabeçalho) e moov inteira
});

Deno.test('dimensoesMp4Remoto: servidor sem Range devolve o arquivo e a leitura segue', async () => {
  const { ler } = servidor(mp4(trak('vide', 720, 1280)), false);
  assertEquals(await dimensoesMp4Remoto('x', ler), { largura: 720, altura: 1280 });
});
