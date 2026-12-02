// Remontar um vídeo de cenas pronto a partir dos clipes por cena (montagem no
// servidor, sem o login do Higgsfield). Usado pela edição de cena (Corrigir,
// Refazer, Desfazer) e pensado para a linha do tempo: apagar e reordenar cenas
// são a mesma remontagem com outra LISTA de cenas, sem gerar nada de novo.

/** Clipe da cena já com a faixa de som nossa (saída do util_audio_merge). */
export interface ClipeMontado {
  /** cena (âncora do grupo) */
  shot: number;
  /** MP4 com a faixa nossa, no armazenamento */
  path: string;
  /** clipe de origem (VideoArt.path) que foi montado; ausente nos clipes de antes de 16/11 */
  src?: string;
}

type Cena = { shot: number; path: string };

/**
 * As cenas da remontagem na ordem pedida. `lista` = ordem e presença (números das
 * cenas âncora); null = todas, na ordem do roteiro. Cena desconhecida, repetida ou
 * lista vazia é erro: remontar sem perceber cortaria a fala.
 */
export function listaDeCenas<T extends Cena>(cenas: T[], lista: number[] | null): T[] {
  const porCena = new Map(cenas.map((c) => [c.shot, c]));
  if (lista === null) return [...cenas].sort((a, b) => a.shot - b.shot);
  if (!lista.length) throw new Error('A lista de cenas está vazia.');
  const vistas = new Set<number>();
  return lista.map((shot) => {
    const c = porCena.get(shot);
    if (!c) throw new Error(`A cena ${shot} não existe neste vídeo.`);
    if (vistas.has(shot)) throw new Error(`A cena ${shot} aparece duas vezes na lista.`);
    vistas.add(shot);
    return c;
  });
}

/**
 * Clipes já montados que valem para as cenas pedidas: o mesmo clipe de origem
 * (`src`) da mesma cena. Clipe de antes de 16/11 (sem `src`) só vale para a cena
 * cujo clipe pedido é o ATUAL do vídeo (`atuais`, antes da troca) e que nunca foi
 * trocada (sem versões): foi montado sobre ele. A cena que a edição troca nunca
 * cai aqui, porque o clipe pedido é o novo. O resto a remontagem faz de novo.
 */
export function clipesReaproveitaveis(
  montados: ClipeMontado[],
  cenas: Cena[],
  versoes: Record<string, unknown[]> | undefined,
  atuais: Cena[],
): ClipeMontado[] {
  const out: ClipeMontado[] = [];
  for (const c of cenas) {
    const comSrc = montados.find((m) => m.shot === c.shot && m.src === c.path);
    const original = !(versoes?.[String(c.shot)] ?? []).length &&
      atuais.some((v) => v.shot === c.shot && v.path === c.path);
    const semSrc = original ? montados.find((m) => m.shot === c.shot && !m.src) : undefined;
    const achado = comSrc ?? semSrc;
    if (achado) out.push({ shot: c.shot, path: achado.path, src: c.path });
  }
  return out;
}

/** Junta um clipe montado ao registro, sem repetir cena + origem. */
export function registrarClipe(montados: ClipeMontado[], clipe: ClipeMontado): ClipeMontado[] {
  if (!clipe.src) return montados;
  return [...montados.filter((m) => !(m.shot === clipe.shot && m.src === clipe.src)), clipe];
}
