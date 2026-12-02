// Largura e altura da faixa de vídeo de um MP4, lidas do próprio arquivo (caixa
// tkhd da trak cujo hdlr é "vide"), sem ffprobe. A montagem no servidor confere as
// cenas antes de juntar: cena em outra resolução é normalizada antes (16/11).

export interface Dimensoes { largura: number; altura: number }

const CONTEINERES = new Set(['moov', 'trak', 'mdia']);

type Caixa = { tipo: string; ini: number; fim: number; corpo: number };

function caixas(b: Uint8Array, ini: number, fim: number): Caixa[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Caixa[] = [];
  let at = ini;
  while (at + 8 <= fim) {
    let tam = dv.getUint32(at);
    const tipo = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
    let corpo = at + 8;
    if (tam === 1) {
      if (at + 16 > fim) break;
      tam = Number(dv.getBigUint64(at + 8));
      corpo = at + 16;
    } else if (tam === 0) {
      tam = fim - at;
    }
    if (tam < 8 || at + tam > fim) break;
    out.push({ tipo, ini: at, fim: at + tam, corpo });
    at += tam;
  }
  return out;
}

/** Dimensões da faixa de vídeo; null se o arquivo não tiver uma legível. */
export function dimensoesMp4(b: Uint8Array): Dimensoes | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const moov = caixas(b, 0, b.length).find((c) => c.tipo === 'moov');
  if (!moov) return null;
  for (const trak of caixas(b, moov.corpo, moov.fim).filter((c) => c.tipo === 'trak')) {
    const filhos = caixas(b, trak.corpo, trak.fim);
    const mdia = filhos.find((c) => c.tipo === 'mdia');
    const hdlr = mdia ? caixas(b, mdia.corpo, mdia.fim).find((c) => c.tipo === 'hdlr') : undefined;
    // hdlr: versão/flags (4) + pre_defined (4) + handler_type (4)
    const handler = hdlr && hdlr.corpo + 12 <= hdlr.fim
      ? String.fromCharCode(b[hdlr.corpo + 8], b[hdlr.corpo + 9], b[hdlr.corpo + 10], b[hdlr.corpo + 11])
      : '';
    if (handler !== 'vide') continue;
    const tkhd = filhos.find((c) => c.tipo === 'tkhd');
    // largura e altura: os últimos 8 bytes do tkhd, em ponto fixo 16.16
    if (!tkhd || tkhd.fim - tkhd.corpo < 84) return null;
    const largura = Math.round(dv.getUint32(tkhd.fim - 8) / 65536);
    const altura = Math.round(dv.getUint32(tkhd.fim - 4) / 65536);
    return largura > 0 && altura > 0 ? { largura, altura } : null;
  }
  return null;
}

/**
 * Dimensões de um MP4 remoto lendo só os cabeçalhos das caixas do topo e a moov
 * (pedidos com Range), sem baixar o vídeo inteiro. Servidor que ignora o Range
 * devolve o arquivo todo e a leitura segue nele. null se não achar.
 */
export async function dimensoesMp4Remoto(url: string, ler: typeof fetch = fetch): Promise<Dimensoes | null> {
  let at = 0;
  for (let i = 0; i < 32; i++) {
    const r = await ler(url, { headers: { Range: `bytes=${at}-${at + 15}` }, signal: AbortSignal.timeout(15_000) });
    if (r.status === 200) return dimensoesMp4(new Uint8Array(await r.arrayBuffer())); // sem Range: o arquivo todo
    if (r.status !== 206) return null;
    const h = new Uint8Array(await r.arrayBuffer());
    if (h.length < 8) return null;
    const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let tam = dv.getUint32(0);
    const tipo = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (tam === 1) {
      if (h.length < 16) return null;
      tam = Number(dv.getBigUint64(8));
    }
    if (tipo === 'moov') {
      if (tam < 8 || tam > 64 * 1024 * 1024) return null;
      const m = await ler(url, { headers: { Range: `bytes=${at}-${at + tam - 1}` }, signal: AbortSignal.timeout(30_000) });
      if (m.status !== 206 && m.status !== 200) return null;
      const bytes = new Uint8Array(await m.arrayBuffer());
      return m.status === 200 ? dimensoesMp4(bytes) : dimensoesMp4(bytes.subarray(0, tam));
    }
    if (tam < 8) return null; // tamanho 0 (até o fim) sem moov antes: não há o que ler
    at += tam;
  }
  return null;
}

/**
 * Resolução de referência das cenas (a mais comum; empate fica com a primeira) e as
 * cenas fora dela. Cena sem dimensão legível não entra na conta nem é normalizada.
 */
export function cenasForaDoPadrao(
  dims: { shot: number; d: Dimensoes | null }[],
): { padrao: Dimensoes | null; fora: number[] } {
  const conta = new Map<string, { d: Dimensoes; n: number; ordem: number }>();
  dims.forEach(({ d }, i) => {
    if (!d) return;
    const k = `${d.largura}x${d.altura}`;
    const c = conta.get(k);
    if (c) c.n++;
    else conta.set(k, { d, n: 1, ordem: i });
  });
  const padrao = [...conta.values()].sort((a, b) => b.n - a.n || a.ordem - b.ordem)[0]?.d ?? null;
  if (!padrao) return { padrao: null, fora: [] };
  const fora = dims.filter(({ d }) => d && (d.largura !== padrao.largura || d.altura !== padrao.altura)).map((x) => x.shot);
  return { padrao, fora };
}

/** Comando do cog-ffmpeg que põe o clipe em `d` (escala sem distorcer + barras), mantendo o som. */
export function comandoNormalizar(d: Dimensoes, saida: string, entrada = '/tmp/file1'): string {
  const { largura: w, altura: h } = d;
  // force_divisible_by=2: o libx264 recusa lado ímpar (1920x1088 → 1080 de altura dava 1915)
  return `ffmpeg -y -nostats -i ${entrada} -vf "scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
    `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1" -c:v libx264 -preset veryfast -crf 19 -c:a copy ${saida}`;
}
