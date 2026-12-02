// _shared/verificar-no-ar.ts — peça com [VERIFICAR: …] não vai ao ar com o
// marcador literal (IA2, revisão de 23/11/2026).
//
// Lê só o que o publicar manda ao Zernio (espelho de buildPostBody e
// resolveMediaPaths em zernio-proxy/index.ts): a legenda, o texto (e o fio do
// X/Threads) e o texto dos slides que viram as artes. O que não vai ao ar (brief
// da imagem, caminho de arquivo) não trava. Puro: testado em verificar-no-ar_test.ts.

type Json = Record<string, unknown>;

/** O marcador do grounding e do gerador ("[VERIFICAR: 32%]"), em qualquer caixa. */
const MARCADOR = /\[\s*verificar\b/i;

const temMarcador = (valor: unknown): boolean => typeof valor === 'string' && MARCADOR.test(valor);

const lista = (valor: unknown): unknown[] => (Array.isArray(valor) ? valor : []);

const objeto = (valor: unknown): Json => (valor && typeof valor === 'object' && !Array.isArray(valor) ? valor as Json : {});

/** Os textos que a arte de um slide (ou do post) desenha. */
function textosDaArte(unidade: unknown): unknown[] {
  const u = objeto(unidade);
  const cta = objeto(u.cta);
  // o gráfico só é desenhado no slide de gráfico (carousel-slide-render)
  const grafico = u.visual === 'chart' ? objeto(u.chart) : {};
  return [
    u.text,
    u.title,
    ...lista(u.paragraphs),
    cta.label,
    grafico.label,
    ...lista(grafico.bars).map((barra) => objeto(barra).label),
    // peça de modelo de referência: o texto de cada bloco da planta
    ...Object.values(objeto(u.blocks)),
  ];
}

/** A primeira unidade (pela ordem do índice) cuja arte tem o marcador: "no slide N" ("no quadro N" nos stories). */
function slideComMarcador(unidades: unknown, nome: 'slide' | 'quadro' = 'slide'): string | null {
  const ordenadas = lista(unidades)
    .map((u, posicao) => ({ u, indice: Number(objeto(u).index ?? posicao) }))
    .sort((a, b) => a.indice - b.indice);
  const achado = ordenadas.findIndex(({ u }) => textosDaArte(u).some(temMarcador));
  return achado < 0 ? null : `no ${nome} ${achado + 1}`;
}

/**
 * Onde há [VERIFICAR] no que vai ao ar ("no texto", "na legenda", "no slide 3",
 * "no quadro 2", "na arte"); null quando não há (ou o formato não publica pelo Zernio).
 */
export function ondeTemVerificar(channelType: string, adapted: Json | null | undefined): string | null {
  const a = objeto(adapted);
  switch (channelType) {
    case 'linkedin_post':
    case 'facebook_post':
      return temMarcador(a.text) ? 'no texto' : null;
    case 'x_post':
    case 'threads_post':
      return temMarcador(a.text) || lista(a.thread).some(temMarcador) ? 'no texto' : null;
    case 'instagram_reel':
      return temMarcador(a.caption) ? 'na legenda' : null;
    case 'instagram_post':
      if (temMarcador(a.caption)) return 'na legenda';
      return textosDaArte(a.card).some(temMarcador) ? 'na arte' : null;
    case 'instagram_carousel':
      // no LinkedIn, o carrossel vai como documento: a mesma legenda e as mesmas artes
      if (temMarcador(a.caption)) return 'na legenda';
      return slideComMarcador(a.slides);
    case 'instagram_stories':
      // a tela chama a unidade dos stories de quadro
      return slideComMarcador(a.frames, 'quadro');
    default:
      return null;
  }
}

/** A recusa do publicar/agendar: onde está, o que fazer e o verbo da ação. */
export function mensagemVerificarPendente(onde: string, mode: 'now' | 'schedule'): string {
  const acao = mode === 'schedule' ? 'agendar' : 'publicar';
  return `Esta peça ainda tem um dado a confirmar ${onde}. Confirme ou tire o trecho marcado com [VERIFICAR] antes de ${acao}.`;
}
