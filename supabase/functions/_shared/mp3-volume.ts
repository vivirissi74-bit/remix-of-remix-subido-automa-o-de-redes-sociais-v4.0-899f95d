// Volume real de um MP3 (fala e trilha da montagem no servidor).
//
// A trilha da ElevenLabs sai com volume muito diferente de um vídeo para outro
// (13/11: −28 dBFS num, −42 no outro, mesma receita). Ganho fixo deixa uma trilha
// boa e a outra muda. Aqui o MP3 é decodificado (mpg123-decoder, WebAssembly, MIT;
// aprovado pelo Samuel em 13/11) só para MEDIR; o ajuste é feito sem recomprimir,
// em passos de 1,5 dB no global_gain (ganhoMp3 em mp3-faixa.ts).

export interface Medida {
  /** RMS em dBFS dos trechos com som (janelas de 400 ms acima de −60 dBFS) */
  rmsDb: number;
  /** pico em dBFS */
  picoDb: number;
}

const JANELA_S = 0.4;
const PORTA_DB = -60;

/** RMS com porta (ignora silêncio) e pico, das amostras de todos os canais. */
export function medirAmostras(canais: Float32Array[], sampleRate: number): Medida | null {
  if (!canais.length || !canais[0].length || !sampleRate) return null;
  const n = canais[0].length;
  const janela = Math.max(1, Math.round(JANELA_S * sampleRate));
  let soma = 0;
  let amostras = 0;
  let pico = 0;
  for (let ini = 0; ini < n; ini += janela) {
    const fim = Math.min(n, ini + janela);
    let s = 0;
    let k = 0;
    for (const ch of canais) {
      for (let i = ini; i < fim; i++) {
        const x = ch[i];
        s += x * x;
        k++;
        const a = Math.abs(x);
        if (a > pico) pico = a;
      }
    }
    if (k && 10 * Math.log10(s / k || 1e-12) > PORTA_DB) {
      soma += s;
      amostras += k;
    }
  }
  if (!amostras || pico <= 0) return null;
  return { rmsDb: 10 * Math.log10(soma / amostras), picoDb: 20 * Math.log10(pico) };
}

/**
 * Passos de 1,5 dB para levar `medida` ao alvo, sem passar o pico de `picoMaxDb`
 * e dentro de [min, max]. Sem medida: `semMedida`.
 */
export function passosPara(
  medida: Medida | null,
  alvoDb: number,
  opts: { picoMaxDb: number; min: number; max: number; semMedida: number },
): number {
  if (!medida) return opts.semMedida;
  let passos = Math.round((alvoDb - medida.rmsDb) / 1.5);
  const folga = Math.floor((opts.picoMaxDb - medida.picoDb) / 1.5);
  if (passos > folga) passos = folga;
  return Math.max(opts.min, Math.min(opts.max, passos));
}

/**
 * Fim da voz: fim da última janela de 50 ms acima de `limiarDb`, mais `folgaS`,
 * limitado à duração. O eleven_v3 deixa até ~3 s de silêncio no fim da fala curta
 * (13/11: "Marca logo, humano." media 3,3–4,5 s), e a cena crescia por isso.
 */
export function fimDaVozS(canal: Float32Array, sampleRate: number, limiarDb = -40, folgaS = 0.15): number | null {
  if (!canal.length || !sampleRate) return null;
  const janela = Math.max(1, Math.round(0.05 * sampleRate));
  const limiar = Math.pow(10, limiarDb / 20);
  for (let fim = canal.length; fim > 0; fim -= janela) {
    const ini = Math.max(0, fim - janela);
    let s = 0;
    for (let i = ini; i < fim; i++) s += canal[i] * canal[i];
    if (Math.sqrt(s / (fim - ini)) > limiar) {
      return Math.min(canal.length / sampleRate, fim / sampleRate + folgaS);
    }
  }
  return null; // só silêncio
}

/** Resultado da medição com o porquê, para o registro do job e o diagnóstico. */
export interface MedidaDetalhe {
  medida: Medida | null;
  /** fim da voz do último arquivo, em segundos (fimDaVozS); só com um arquivo faz sentido */
  fimDaVozS?: number | null;
  erro?: string;
  amostras: number;
  sampleRate: number;
  errosDeQuadro: number;
}

/** Mede um ou mais MP3 juntos (as falas de um vídeo), dizendo o que deu errado. */
export async function medirMp3Detalhe(arquivos: Uint8Array[]): Promise<MedidaDetalhe> {
  let amostras = 0;
  let sampleRate = 0;
  let errosDeQuadro = 0;
  try {
    // ?target=es2022: o build "Deno" do esm.sh puxa a versão Node do @eshaz/web-worker
    // (node:vm, node:worker_threads), que o deploy das funções recusa (lote 70,
    // 13/11). O build de navegador não importa nada de node:.
    // O build de navegador do @eshaz/web-worker faz `module.exports = Worker` ao carregar,
    // e o runtime das funções não tem Worker ("ReferenceError: Worker is not defined",
    // lote 74). O MPEGDecoder roda na mesma thread e nunca cria Worker: um substituto
    // que recusa ser usado basta para o módulo carregar.
    const g = globalThis as { Worker?: unknown };
    const criado = typeof g.Worker === 'undefined';
    if (criado) {
      g.Worker = class {
        constructor() { throw new Error('Worker indisponível nas funções'); }
      };
    }
    let mod: typeof import('https://esm.sh/mpg123-decoder@1.0.3?target=es2022');
    try {
      mod = await import('https://esm.sh/mpg123-decoder@1.0.3?target=es2022');
    } finally {
      // as classes já guardaram a referência ao carregar: o isolate não fica com um Worker falso
      if (criado) delete g.Worker;
    }
    const { MPEGDecoder } = mod;
    // um decodificador por arquivo: o reset() da lib é assíncrono e libera a
    // instância; decodificar sobre ele (ou liberar de novo) quebrava a medida
    const partes: Float32Array[] = [];
    for (const bytes of arquivos) {
      const decoder = new MPEGDecoder();
      await decoder.ready;
      try {
        const r = decoder.decode(bytes);
        sampleRate ||= r.sampleRate;
        errosDeQuadro += r.errors?.length ?? 0;
        // mono e estéreo: o primeiro canal de cada arquivo
        if (r.channelData[0]?.length) {
          partes.push(r.channelData[0]);
          amostras += r.channelData[0].length; // conta já aqui: o diagnóstico vale mesmo se o próximo falhar
        }
      } finally {
        decoder.free();
      }
    }
    const juntos = new Float32Array(amostras);
    let at = 0;
    for (const c of partes) { juntos.set(c, at); at += c.length; }
    const medida = medirAmostras([juntos], sampleRate);
    const fimDaVoz = partes.length ? fimDaVozS(partes[partes.length - 1], sampleRate) : null;
    return medida
      ? { medida, fimDaVozS: fimDaVoz, amostras, sampleRate, errosDeQuadro }
      : { medida: null, erro: 'nenhuma amostra com som decodificada', amostras, sampleRate, errosDeQuadro };
  } catch (err) {
    const erro = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 300);
    console.warn('[mp3-volume] não mediu:', erro);
    return { medida: null, erro, amostras, sampleRate, errosDeQuadro };
  }
}

/** Mede um ou mais MP3 juntos (as falas de um vídeo). null se não decodificar. */
export async function medirMp3(arquivos: Uint8Array[]): Promise<Medida | null> {
  return (await medirMp3Detalhe(arquivos)).medida;
}
