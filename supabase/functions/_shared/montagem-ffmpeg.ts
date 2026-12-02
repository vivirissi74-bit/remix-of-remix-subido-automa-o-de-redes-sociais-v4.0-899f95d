// Último passo da montagem no servidor: legenda e volume pelo util_captions
// (magpai-app/cog-ffmpeg, Replicate, CPU). Sondado em 13/11: os arquivos entram em
// /tmp/file1..4, o comando roda em shell, há libass (ass/subtitles), ebur128 e
// alimiter, e nenhuma fonte instalada (as duas dos presets vão como arquivo).

/** Loudness do master em LUFS no fim do comando de Reels/TikTok. */
export const ALVO_LUFS = -14;

/** Trecho sh que mede a loudness integrada de `arquivo` e põe em G o ganho até o alvo. */
function medirGanho(arquivo: string, min: number, max: number): string {
  return `I=$(ffmpeg -hide_banner -nostats -i ${arquivo} -vn -af ebur128 -f null - 2>&1 ` +
    `| sed -n "s/^ *I: *\\(-\\{0,1\\}[0-9.]*\\) LUFS.*/\\1/p" | tail -n 1); ` +
    `G=$(awk "BEGIN{ if (\\"$I\\"==\\"\\") g=0; else g=${ALVO_LUFS}-(\\"$I\\"+0); ` +
    `if (g>${max}) g=${max}; if (g<${min}) g=${min}; printf \\"%.1f\\", g }"); echo "LUFS=$I GANHO=$G"; `;
}

// −1,5 dBFS no limitador: a codificação AAC depois dele sobe o pico ~0,4 dB (3d3f64a9
// saiu com −0,6 dBFS com o limite em −1); assim o arquivo final fica abaixo de −1.
const LIMITADOR = 'alimiter=limit=0.84:level=false:attack=2:release=40';
const AUDIO = '-c:a aac -b:a 192k -ar 48000 -movflags +faststart';

/**
 * Comando sh (sem aspas simples dentro: vai entre aspas simples no `sh -c`).
 * O loudnorm de uma passada parava em −18 LUFS em vídeo curto e o limitador come
 * parte do ganho (13/11), então são duas passadas de "mede → ganho → limitador":
 * a primeira queima o ASS da marca (file2) com as fontes (file3, file4) — ou só
 * copia o vídeo, sem legenda —, a segunda só acerta o resto do volume.
 * `dir` é a pasta dos arquivos (/tmp no modelo).
 */
export function comandoFfmpegFinal(ass: boolean, saida: string, dir = '/tmp'): string {
  const fontes = `mkdir -p ${dir}/fontes; cp ${dir}/file3 ${dir}/fontes/Montserrat-ExtraBold.ttf; ` +
    `cp ${dir}/file4 ${dir}/fontes/BebasNeue-Regular.ttf; cp ${dir}/file2 ${dir}/legenda.ass; `;
  const video = ass
    ? `-vf "ass=${dir}/legenda.ass:fontsdir=${dir}/fontes" -c:v libx264 -preset veryfast -crf 19`
    : '-c:v copy';
  const passo1 = `${dir}/passo1.mp4`;
  return `sh -c 'set -e; ${ass ? fontes : ''}` +
    medirGanho(`${dir}/file1`, -12, 18) +
    `ffmpeg -y -nostats -i ${dir}/file1 ${video} -af "volume=\${G}dB,${LIMITADOR}" ${AUDIO} ${passo1}; ` +
    medirGanho(passo1, -6, 8) +
    `ffmpeg -y -nostats -i ${passo1} -c:v copy -af "volume=\${G}dB,${LIMITADOR}" ${AUDIO} ${saida}; ` +
    `ls -la ${saida}'`;
}

/**
 * O predict.py do cog-ffmpeg passa o comando por str.format() do Python (troca
 * {file1}…{output1}): toda chave literal (sed \{0,1\}, awk BEGIN{…}, ${G}) vira
 * campo e a predição morre em KeyError antes de rodar o ffmpeg (sondado em 15/11,
 * 4c64f5ee). Dobrar as chaves faz o format devolver o comando como foi escrito.
 */
export function paraCogFfmpeg(comando: string): string {
  return comando.replace(/[{}]/g, (c) => c + c);
}
