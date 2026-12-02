// ---------------------------------------------------------------------------
// "Só a ideia" (Video Agent): o tempo vem do próprio texto da pessoa ("um Reel
// de 45 s…", "um vídeo de 1 minuto…"). Sem tempo escrito, vale a sugestão.
// A HeyGen não tem campo de duração: o produto escreve os segundos no começo do
// pedido (promptComDuracao, no servidor). Critério do tempo: docs/24.
// ---------------------------------------------------------------------------

/** Sugestão quando a pessoa não escreve o tempo (Samuel, 08/11: 15 s). */
export const DURACAO_SUGERIDA_S = 15;

const NUM = String.raw`(\d{1,3}(?:[.,]\d)?)`;

/**
 * Segundos escritos no texto, ou null se não há tempo. Entende "30 s", "30s",
 * "30 seg", "30 segundos", "1 min", "1 minuto", "2 minutos", "1min30" e
 * "1 minuto e 30 segundos". O primeiro tempo encontrado vale.
 */
export function duracaoDoTexto(texto: string): number | null {
  const t = texto.toLowerCase();
  const minSeg = new RegExp(
    String.raw`\b${NUM}\s*(?:minutos|minuto|mins|min)(?![a-zà-ú])(?:\s*(?:e\s*)?(\d{1,2})\s*(?:segundos|segundo|segs|seg|s)?(?![a-zà-ú]))?`,
  ).exec(t);
  const seg = new RegExp(String.raw`\b${NUM}\s*(?:segundos|segundo|segs|seg|s)(?![a-zà-ú])`).exec(
    t,
  );
  const minutos = minSeg ? Number(minSeg[1].replace(",", ".")) : null;
  // o que aparece primeiro no texto manda
  if (minSeg && (!seg || minSeg.index <= seg.index)) {
    const extra = minSeg[2] ? Number(minSeg[2]) : 0;
    return Math.round((minutos ?? 0) * 60 + extra);
  }
  if (seg) return Math.round(Number(seg[1].replace(",", ".")));
  return null;
}

/**
 * Tempo do VÍDEO escrito na ideia do vídeo de cenas, ou null. Mais exigente que
 * `duracaoDoTexto`: ignora tempo de um trecho ("cenas de 10 s", "10 s cada",
 * "nos primeiros 10 segundos", "gancho de 3 s"), faixas de roteiro ("0–8s",
 * "de 0 a 3 s"), "m:ss", década ("anos 80s") e tempos abaixo de 8 s. Entre os que
 * sobram, vale o que vem junto de "vídeo", "comercial", "Reels"…; sem nenhum
 * assim, o maior (o do vídeo inteiro é o maior que aparece).
 */
export function tempoDoVideoNoTexto(texto: string): number | null {
  const t = texto.toLowerCase();
  const re =
    /(\d{1,3}(?:[.,]\d)?)(\s*)(minutos|minuto|mins|min|segundos|segundo|segs|seg|s)(?:\s*(?:e\s*)?(\d{1,2})\s*(?:segundos|segundo|segs|seg|s)?)?(?![a-zà-ú0-9])/g;
  const achados: { segundos: number; doVideo: boolean }[] = [];
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const antes = t.slice(Math.max(0, m.index - 24), m.index);
    const depois = t.slice(m.index + m[0].length, m.index + m[0].length + 14);
    const unidade = m[3];
    const minutos = /^min/.test(unidade);
    // "anos 80s", "década de 90s": não é tempo
    if (/\b(?:anos|d[ée]cada\s+de)\s*$/.test(antes)) continue;
    // faixa de roteiro ("0–8s", "1:30", "de 0 a 3 s", "até 15 s" depois de um número)
    if (/\d\s*(?:[–\-:]|a|at[ée])\s*$/.test(antes)) continue;
    if (/:\d*$/.test(antes)) continue;
    // tempo de um trecho, não do vídeo
    if (
      /\b(?:cenas?|takes?|blocos?|partes?|trechos?|gancho|abertura|final|cta|primeiros?|[úu]ltimos?|cada)\b[^.,;\n]{0,12}$/.test(
        antes,
      )
    )
      continue;
    if (/^\s*(?:cada|por cena|em cada|de (?:gancho|abertura))/.test(depois)) continue;
    const n = Number(m[1].replace(",", "."));
    const extra = m[4] ? Number(m[4]) : 0;
    const segundos = minutos ? Math.round(n * 60 + extra) : Math.round(n);
    if (segundos < 8) continue;
    const doVideo =
      /\b(?:v[íi]deo|comercial|reels?|an[úu]ncio|total|dura[çc][ãa]o|stories|tiktok|shorts)\b[^.,;\n]{0,16}$/.test(
        antes,
      );
    achados.push({ segundos, doVideo });
  }
  if (!achados.length) return null;
  const doVideo = achados.find((a) => a.doVideo);
  return doVideo ? doVideo.segundos : Math.max(...achados.map((a) => a.segundos));
}
