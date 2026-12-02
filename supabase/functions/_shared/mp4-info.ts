// _shared/mp4-info.ts — duração e tamanho de um MP4 lidos do `moov` (mvhd e tkhd), sem
// decodificar nada. Para a continuação de um vídeo pronto (linha do tempo, fatia 2b): a
// duração que a origem não guardou e a orientação de um vídeo enviado (remake), lidas de um
// trecho do arquivo (o começo, onde o `+faststart` põe o `moov`, ou o fim), nunca do arquivo
// inteiro.
//
// Puro: sem rede.

export interface InfoDoMp4 {
  /** segundos; null sem mvhd */
  duracao: number | null;
  /** tamanho de exibição do vídeo (a rotação de 90/270° já trocada); null sem trilha de vídeo */
  largura: number | null;
  altura: number | null;
}

/** Quantos bytes ler do começo (e, sem `moov` nele, do fim) do arquivo. */
export const TRECHO_DO_MP4 = 512 * 1024;

type Caixa = { inicio: number; fim: number };

function leitor(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tipo = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  /** As caixas filhas de [de, ate) com o tipo pedido. */
  const caixas = (de: number, ate: number, procura: string): Caixa[] => {
    const achadas: Caixa[] = [];
    let at = de;
    while (at + 8 <= ate) {
      let tamanho = dv.getUint32(at);
      let cabecalho = 8;
      if (tamanho === 1 && at + 16 <= ate) {
        tamanho = Number(dv.getBigUint64(at + 8));
        cabecalho = 16;
      } else if (tamanho === 0) {
        tamanho = ate - at;
      }
      if (tamanho < cabecalho) break;
      if (tipo(at + 4) === procura) achadas.push({ inicio: at + cabecalho, fim: Math.min(ate, at + tamanho) });
      at += tamanho;
    }
    return achadas;
  };
  return { dv, tipo, caixas };
}

/** O `moov` do trecho: andando pelas caixas desde o começo; sem achar, procurando o nome (trecho do fim). */
function acharMoov(bytes: Uint8Array): Caixa | null {
  const { dv, tipo, caixas } = leitor(bytes);
  const doComeco = caixas(0, bytes.length, 'moov')[0];
  if (doComeco) return doComeco;
  for (let i = 4; i + 4 <= bytes.length; i++) {
    if (bytes[i] !== 0x6d || tipo(i) !== 'moov') continue; // 'm'
    const tamanho = dv.getUint32(i - 4);
    if (tamanho >= 8 && i - 4 + tamanho <= bytes.length) return { inicio: i + 4, fim: i - 4 + tamanho };
  }
  return null;
}

/** Duração (mvhd) e tamanho de exibição (tkhd da primeira trilha com tamanho) de um trecho de MP4. */
export function lerMp4(bytes: Uint8Array): InfoDoMp4 {
  const vazio: InfoDoMp4 = { duracao: null, largura: null, altura: null };
  const moov = acharMoov(bytes);
  if (!moov) return vazio;
  const { dv, caixas } = leitor(bytes);
  let duracao: number | null = null;
  const mvhd = caixas(moov.inicio, moov.fim, 'mvhd')[0];
  if (mvhd && mvhd.inicio + 32 <= mvhd.fim) {
    const v1 = bytes[mvhd.inicio] === 1;
    const escala = dv.getUint32(mvhd.inicio + (v1 ? 20 : 12));
    const total = v1 ? Number(dv.getBigUint64(mvhd.inicio + 24)) : dv.getUint32(mvhd.inicio + 16);
    duracao = escala > 0 && total > 0 ? total / escala : null;
  }
  for (const trak of caixas(moov.inicio, moov.fim, 'trak')) {
    const tkhd = caixas(trak.inicio, trak.fim, 'tkhd')[0];
    if (!tkhd) continue;
    const v1 = bytes[tkhd.inicio] === 1;
    const matriz = tkhd.inicio + (v1 ? 52 : 40);
    const tamanho = tkhd.inicio + (v1 ? 88 : 76);
    if (tamanho + 8 > tkhd.fim) continue;
    const w = dv.getUint32(tamanho) / 65536;
    const h = dv.getUint32(tamanho + 4) / 65536;
    if (!(w > 0 && h > 0)) continue; // trilha de áudio
    // matriz a, b (16.16): a = 0 e b ≠ 0 é rotação de 90 ou 270 graus (vídeo de celular em pé)
    const girado = dv.getInt32(matriz) === 0 && dv.getInt32(matriz + 4) !== 0;
    return { duracao, largura: girado ? h : w, altura: girado ? w : h };
  }
  return { ...vazio, duracao };
}

/** Só a duração (segundos), ou null. */
export function duracaoDoMp4(bytes: Uint8Array): number | null {
  return lerMp4(bytes).duracao;
}
