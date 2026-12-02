// Renderiza o vídeo de "como pegar a chave" de um provedor (ou de todos):
// composicao.html quadro a quadro no Chrome sem janela + trilha.py + ffmpeg.
//
//   node scripts/tutoriais/renderizar.mjs openai
//   node scripts/tutoriais/renderizar.mjs todos
//
// Sai em public/tutoriais/chaves/<id>.mp4 e <id>.jpg (capa, também gravada
// como quadro 0). Os quadros e a trilha ficam em brag-output/<id>/work/.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DURACAO,
  DURACAO_CONECTOR,
  DURACAO_GERAL,
  DURACAO_PRIMEIRO_USO,
  FPS,
  BPM,
  eventos,
  eventosConector,
  eventosGeral,
  eventosPrimeiroUso,
} from "./linha.mjs";
import { CONECTOR } from "./conector.mjs";
import { GERAL } from "./geral.mjs";
import { PRIMEIRO_USO } from "./primeiro-uso.mjs";
import { PROVEDORES } from "./provedores.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..", "..");
const pastaChaves = join(raiz, "public", "tutoriais", "chaves");

// três tipos de vídeo: chave de um provedor, conector do Claude e o geral
function tipo(id) {
  if (id === CONECTOR.id)
    return {
      dados: CONECTOR,
      ev: eventosConector(),
      duracao: DURACAO_CONECTOR,
      html: "composicao-conector.html",
      destino: pastaChaves,
    };
  if (id === GERAL.id) {
    // a capa do vídeo da chave do Zernio aparece dentro da janela do app
    const capa = readFileSync(join(pastaChaves, "zernio.jpg")).toString("base64");
    return {
      dados: { ...GERAL, capaVideo: `data:image/jpeg;base64,${capa}` },
      ev: eventosGeral(),
      duracao: DURACAO_GERAL,
      html: "composicao-geral.html",
      destino: join(raiz, "public", "tutoriais"),
    };
  }
  if (PRIMEIRO_USO[id])
    return {
      dados: PRIMEIRO_USO[id],
      ev: eventosPrimeiroUso(id),
      // o vídeo de editar a peça é mais curto (duracao nos dados)
      duracao: PRIMEIRO_USO[id].duracao ?? DURACAO_PRIMEIRO_USO,
      html: "composicao-primeiro-uso.html",
      destino: join(raiz, "public", "tutoriais", "primeiro-uso"),
    };
  const dados = PROVEDORES[id];
  if (!dados) throw new Error(`vídeo desconhecido: ${id}`);
  return {
    dados,
    ev: eventos(dados),
    duracao: DURACAO,
    html: "composicao.html",
    destino: pastaChaves,
  };
}
const CAPA_EM = 1.7; // segundos: o gancho já assentado

async function renderizar(id) {
  const { dados, ev, duracao, html, destino } = tipo(id);
  const saida = join(raiz, "brag-output", id);
  const work = join(saida, "work");
  const quadros = join(work, "quadros");
  rmSync(quadros, { recursive: true, force: true });
  mkdirSync(quadros, { recursive: true });
  mkdirSync(destino, { recursive: true });

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  await page.goto(pathToFileURL(join(aqui, html)).href);
  await page.evaluate(async () => {
    await document.fonts.load('500 40px "Geist"');
    await document.fonts.load('500 26px "Geist Mono"');
    await document.fonts.ready;
  });
  await page.evaluate(([d, e]) => window.__montar(d, e), [dados, ev]);
  // imagens (logos em data:) carregadas antes do primeiro quadro
  await page.evaluate(() =>
    Promise.all([...document.images].map((i) => i.decode().catch(() => {}))),
  );

  const total = Math.round(duracao * FPS);
  for (let f = 0; f < total; f++) {
    await page.evaluate((t) => window.__seek(t), f / FPS);
    await page.screenshot({
      path: join(quadros, `q${String(f).padStart(5, "0")}.jpg`),
      type: "jpeg",
      quality: 92,
    });
  }
  await browser.close();

  // capa: quadro assentado do gancho, gravado também como quadro 0
  const capa = join(quadros, `q${String(Math.round(CAPA_EM * FPS)).padStart(5, "0")}.jpg`);
  // capa no tamanho do vídeo (1280x720)
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    capa,
    "-vf",
    "scale=1280:720:flags=lanczos",
    "-q:v",
    "3",
    join(destino, `${id}.jpg`),
  ]);
  copyFileSync(capa, join(quadros, "q00000.jpg"));

  const evJson = join(work, "eventos.json");
  writeFileSync(evJson, JSON.stringify({ ...ev, duracao, bpm: BPM }));
  const wav = join(work, "trilha.wav");
  execFileSync("python3", [join(aqui, "trilha.py"), evJson, wav]);

  const mp4 = join(destino, `${id}.mp4`);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(FPS),
    "-i",
    join(quadros, "q%05d.jpg"),
    "-i",
    wav,
    "-vf",
    "scale=1280:720:flags=lanczos",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "26",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-t",
    String(duracao),
    "-movflags",
    "+faststart",
    mp4,
  ]);
  const info = execFileSync("ffprobe", [
    "-v",
    "error",
    "-count_frames",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=nb_read_frames,width,height:format=duration",
    "-of",
    "json",
    mp4,
  ]).toString();
  const j = JSON.parse(info);
  const resumo = {
    id,
    mp4,
    bytes: statSync(mp4).size,
    quadros: Number(j.streams[0].nb_read_frames),
    esperado: total,
    tamanho: `${j.streams[0].width}x${j.streams[0].height}`,
    segundos: Number(j.format.duration),
  };
  writeFileSync(
    join(saida, "share-copy.txt"),
    dados.passos.map((s, i) => `${i + 1}. ${s.replace(/\[([^\]]+)\]/g, "$1")}`).join("\n") + "\n",
  );
  console.log(JSON.stringify(resumo));
  return resumo;
}

/**
 * Só a trilha: gera o áudio de novo e troca a faixa do mp4 que já está em
 * public/, sem tocar na imagem (o vídeo é copiado quadro a quadro).
 */
function soAudio(id) {
  const { ev, duracao, destino } = tipo(id);
  const work = join(raiz, "brag-output", id, "work");
  mkdirSync(work, { recursive: true });
  const evJson = join(work, "eventos.json");
  writeFileSync(evJson, JSON.stringify({ ...ev, duracao, bpm: BPM }));
  const wav = join(work, "trilha.wav");
  execFileSync("python3", [join(aqui, "trilha.py"), evJson, wav]);
  const mp4 = join(destino, `${id}.mp4`);
  const tmp = join(work, "audio-novo.mp4");
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    mp4,
    "-i",
    wav,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ar",
    "44100",
    "-t",
    String(duracao),
    "-movflags",
    "+faststart",
    tmp,
  ]);
  copyFileSync(tmp, mp4);
  console.log(JSON.stringify({ id, mp4, bytes: statSync(mp4).size, so: "audio" }));
}

// node renderizar.mjs <id|todos>            → imagem e som
// node renderizar.mjs --so-audio <id|todos> → só a trilha, a imagem fica como está
const args = process.argv.slice(2);
const apenasAudio = args[0] === "--so-audio";
const alvo = apenasAudio ? args[1] : args[0];
if (!alvo) throw new Error("uso: node renderizar.mjs [--so-audio] <id|todos>");
const ids = alvo === "todos" ? [...Object.keys(PROVEDORES), CONECTOR.id] : alvo.split(",");
for (const id of ids) {
  if (apenasAudio) soAudio(id);
  else await renderizar(id);
}
