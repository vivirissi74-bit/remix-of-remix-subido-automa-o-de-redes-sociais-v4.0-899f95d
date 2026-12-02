// _shared/tirar-slide.ts: excluir um slide do carrossel (ou um quadro dos stories).
// Movido de src/lib/tirar-slide.ts no Lote 68 (24/11/2026): a tela (o X e "Excluir
// este slide") e o conector do Claude (peca_editar, excluir_slides) usam a mesma regra.
import { avulsoEmCurso, lerInteiroJob } from './slide-inteiro-job.ts';

/** Lote "running" além disto está parado (o mesmo prazo de src/lib/slide-edit.ts, LOTE_PARADO_MS). */
const LOTE_PARADO_MS = 10 * 60_000;

function loteParado(job: { status?: string; started_at?: string } | null | undefined, agora: number): boolean {
  if (job?.status !== 'running' || !job.started_at) return false;
  const inicio = Date.parse(job.started_at);
  return Number.isFinite(inicio) && agora - inicio > LOTE_PARADO_MS;
}

// ---------------------------------------------------------------------------
// Excluir um slide do carrossel (ou um quadro dos stories) sem apagar a peça.
// Decisão do Samuel (21/11/2026): o X sobre o slide tira só aquele slide; a peça
// inteira sai por um botão próprio. Sem rede: a tela grava o adapted_content que
// sai daqui e guarda o anterior para o 'Desfazer'.
//
// O slide sai da lista e os seguintes sobem um número. Tudo que a peça guarda por
// número de slide anda junto (desenho em camadas, slide inteiro como imagem,
// histórico de edição, marca de edição em curso, lote de fotos). As artes finais
// (slide_renders) saem todas: o PNG traz a paginação ('3/5') desenhada, e a
// publicação gera as artes de novo antes de enviar. O arquivo do slide fica na
// pasta da peça e sai quando a peça for excluída.
// ---------------------------------------------------------------------------

/** O carrossel e os stories não ficam com menos que isto. */
export const MINIMO_DE_SLIDES = 2;

type Adapted = Record<string, unknown>;
type Unidade = { index: number } & Record<string, unknown>;

/** Onde ficam os slides de cada formato com mais de uma tela. */
export function chaveDasUnidades(canal: string): 'slides' | 'frames' | null {
  if (canal === 'instagram_carousel') return 'slides';
  if (canal === 'instagram_stories') return 'frames';
  return null;
}

function unidades(adapted: Adapted, chave: 'slides' | 'frames'): Unidade[] {
  const lista = adapted[chave];
  if (!Array.isArray(lista)) return [];
  return (lista as unknown[])
    .filter(
      (u): u is Unidade =>
        !!u && typeof u === 'object' && Number.isInteger((u as { index?: unknown }).index),
    )
    .sort((a, b) => a.index - b.index);
}

/** Quantos slides a peça tem (0 para quem não é carrossel nem stories). */
export function quantosSlides(canal: string, adapted: unknown): number {
  const chave = chaveDasUnidades(canal);
  if (!chave || !adapted || typeof adapted !== 'object') return 0;
  return unidades(adapted as Adapted, chave).length;
}

/** O X sobre o slide tira só o slide? (senão, é a peça inteira que sai) */
export function podeTirarSlide(canal: string, adapted: unknown): boolean {
  return quantosSlides(canal, adapted) > MINIMO_DE_SLIDES;
}

/** Lote em andamento de verdade: 'running' parado além do prazo não trava o X. */
function rodando(valor: unknown, agora: number): boolean {
  if (!valor || typeof valor !== 'object') return false;
  const job = valor as { status?: string; started_at?: string };
  return job.status === 'running' && !loteParado(job, agora);
}

/** Pedido ao Claude ainda à espera (mesma regra de estadoDoPedido, editar-slide.ts). */
const PEDIDO_MAX_MS = 24 * 3_600_000;
const RESERVA_MS = 15 * 60_000;
function pedidoAberto(valor: unknown, agora: number): boolean {
  if (!valor || typeof valor !== 'object') return false;
  const p = valor as {
    erro?: unknown;
    pedido_em?: unknown;
    claim?: { at?: number; attempts?: number };
  };
  if (p.erro) return false;
  const em = typeof p.pedido_em === 'string' ? Date.parse(p.pedido_em) : NaN;
  if (!Number.isFinite(em) || agora - em > PEDIDO_MAX_MS) return false;
  const claim = p.claim;
  if (
    claim &&
    typeof claim.at === 'number' &&
    agora - claim.at >= RESERVA_MS &&
    (claim.attempts ?? 0) >= 3
  ) {
    return false;
  }
  return true;
}

/** Algo está mexendo nos slides agora? Então tirar um deles esperaria. */
export function slidesOcupados(adapted: unknown, agora: number = Date.now()): string | null {
  if (!adapted || typeof adapted !== 'object') return null;
  const a = adapted as Adapted;
  if (rodando(a.slide_images_job, agora))
    return 'As fotos ainda estão sendo geradas. Espere terminar.';
  if (lerInteiroJob(a.inteiro_job)?.status === 'running' || rodando(a.camadas_job, agora)) {
    return 'Os slides ainda estão sendo criados. Espere terminar.';
  }
  if (avulsoEmCurso(a.inteiro_avulsos, undefined, agora)) {
    return 'Um slide está mudando agora. Espere a mudança terminar.';
  }
  // pedido aberto ao seu Claude: ele entrega pelo número do slide
  if (pedidoAberto(a.pedido_claude, agora)) {
    return 'Há um pedido deste carrossel com o seu Claude. Espere a resposta ou cancele o pedido na peça.';
  }
  return null;
}

/** Mapa número antigo → número novo (o slide tirado fica de fora). */
function novaNumeracao(lista: Unidade[], tirado: number): Map<number, number> {
  const base = lista[0]?.index ?? 0;
  const mapa = new Map<number, number>();
  lista
    .filter((u) => u.index !== tirado)
    .forEach((u, posicao) => mapa.set(u.index, base + posicao));
  return mapa;
}

/** Objeto com chave = número do slide: tira a do slide e renumera as outras. */
function renumerarMapa(valor: unknown, mapa: Map<number, number>): unknown {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return valor;
  const novo: Record<string, unknown> = {};
  for (const [chave, v] of Object.entries(valor as Record<string, unknown>)) {
    if (!/^\d+$/.test(chave)) {
      novo[chave] = v;
      continue;
    }
    const destino = mapa.get(Number(chave));
    if (destino !== undefined) novo[String(destino)] = v;
  }
  return novo;
}

function renumerarLista(valor: unknown, mapa: Map<number, number>): unknown {
  if (!Array.isArray(valor)) return valor;
  return valor
    .filter((n): n is number => typeof n === 'number' && mapa.has(n))
    .map((n) => mapa.get(n) as number);
}

/**
 * Pendências 'Slide N: confira …' do core_content (prefixoDaPendencia, editar-slide.ts):
 * a do slide tirado sai e as seguintes mudam de número. null quando nada muda.
 */
function pendenciasRenumeradas(core: unknown, mapa: Map<number, number>): Adapted | null {
  if (!core || typeof core !== 'object') return null;
  const c = core as Adapted;
  if (!Array.isArray(c.verify_flags)) return null;
  let mudou = false;
  const flags: unknown[] = [];
  for (const flag of c.verify_flags as unknown[]) {
    const m = typeof flag === 'string' ? /^Slide (\d+): confira/.exec(flag) : null;
    if (!m) {
      flags.push(flag);
      continue;
    }
    const antigo = Number(m[1]) - 1;
    const novo = mapa.get(antigo);
    mudou = true;
    if (novo === undefined) continue;
    flags.push((flag as string).replace(/^Slide \d+:/, `Slide ${novo + 1}:`));
  }
  return mudou ? { ...c, verify_flags: flags } : null;
}

export type ResultadoTirar =
  | { ok: true; adapted: Adapted; restantes: number; core: Adapted | null }
  | { ok: false; motivo: string };

/**
 * O adapted_content sem o slide `index`, com os números refeitos. Recusa quando a
 * peça não tem slides, o slide não existe, sobraria menos que o mínimo ou algo
 * está mexendo nos slides agora.
 */
export function tirarSlide(
  canal: string,
  adapted: unknown,
  index: number,
  agora: number = Date.now(),
  core: unknown = null,
): ResultadoTirar {
  const chave = chaveDasUnidades(canal);
  if (!chave || !adapted || typeof adapted !== 'object') {
    return { ok: false, motivo: 'Esta peça não tem slides.' };
  }
  const a = adapted as Adapted;
  const lista = unidades(a, chave);
  if (!lista.some((u) => u.index === index)) {
    return { ok: false, motivo: 'Este slide já não está na peça.' };
  }
  if (lista.length <= MINIMO_DE_SLIDES) {
    return {
      ok: false,
      motivo: `O ${chave === 'slides' ? 'carrossel' : 'stories'} precisa de pelo menos ${MINIMO_DE_SLIDES} telas.`,
    };
  }
  const ocupado = slidesOcupados(a, agora);
  if (ocupado) return { ok: false, motivo: ocupado };

  const mapa = novaNumeracao(lista, index);
  const novo: Adapted = { ...a };
  novo[chave] = lista
    .filter((u) => u.index !== index)
    .map((u) => ({ ...u, index: mapa.get(u.index) as number }));

  // a paginação está desenhada no PNG: as artes saem e a publicação gera de novo
  delete novo.slide_renders;

  for (const campo of ['camadas', 'inteiros', 'inteiro_avulsos', 'camadas_pendentes']) {
    if (campo in novo) novo[campo] = renumerarMapa(novo[campo], mapa);
  }
  // o slide animado (motion design) anda junto: o MP4 do slide tirado sai e os seguintes
  // mudam de número (a publicação manda o vídeo pelo número do slide)
  const mov = novo.movimento as { slides?: unknown } | null | undefined;
  if (mov && typeof mov === 'object' && Array.isArray(mov.slides)) {
    novo.movimento = {
      ...mov,
      slides: (mov.slides as unknown[])
        .filter((m): m is { index: number } => !!m && typeof m === 'object' && mapa.has((m as { index?: unknown }).index as number))
        .map((m) => ({ ...m, index: mapa.get(m.index) as number })),
    };
  }
  // o histórico de edição guarda o slide inteiro, com o número dentro: o Desfazer
  // da página troca pelo número de dentro, então ele anda junto com a chave
  if ('edicoes' in novo) {
    const edicoes = renumerarMapa(novo.edicoes, mapa);
    if (edicoes && typeof edicoes === 'object' && !Array.isArray(edicoes)) {
      for (const [chave, pilha] of Object.entries(edicoes as Record<string, unknown>)) {
        if (!Array.isArray(pilha) || !/^\d+$/.test(chave)) continue;
        (edicoes as Record<string, unknown>)[chave] = pilha.map((u) =>
          u && typeof u === 'object' && 'index' in u ? { ...u, index: Number(chave) } : u,
        );
      }
    }
    novo.edicoes = edicoes;
  }
  // pedido ao Claude que já venceu ou desistiu (os abertos esperam, acima)
  const pedido = novo.pedido_claude as { index?: unknown } | null | undefined;
  if (pedido && typeof pedido === 'object' && typeof pedido.index === 'number') {
    if (mapa.has(pedido.index)) novo.pedido_claude = { ...pedido, index: mapa.get(pedido.index) };
    else delete novo.pedido_claude;
  }

  for (const campo of ['slide_images_job', 'camadas_job', 'inteiro_job']) {
    const job = novo[campo];
    if (!job || typeof job !== 'object' || Array.isArray(job)) continue;
    const copia: Record<string, unknown> = { ...(job as Record<string, unknown>) };
    for (const numeros of ['failed_indexes', 'alvos', 'feitos', 'falhas', 'reserva']) {
      if (numeros in copia) copia[numeros] = renumerarLista(copia[numeros], mapa);
    }
    if (typeof copia.atual === 'number') {
      if (mapa.has(copia.atual)) copia.atual = mapa.get(copia.atual);
      else delete copia.atual;
    }
    novo[campo] = copia;
  }

  return {
    ok: true,
    adapted: novo,
    restantes: lista.length - 1,
    core: pendenciasRenumeradas(core, mapa),
  };
}

/**
 * Por que esta pessoa não pode tirar um slide desta peça agora (null: pode).
 * A mesma regra no X do card e no 'Excluir este slide' da página da peça: em
 * revisão vale para todos; aprovada sem envio marcado, só admin (o banco também
 * barra); com o envio agendado ou publicada não, porque a mídia já foi ao Zernio
 * ou ao ar. A data só do Calendário não envia nada e não trava (23/11/2026): quem
 * sabe do envio (`envio_agendado`, a página da peça) decide por ele. O card da
 * Biblioteca não lê o envio: com data, ele manda abrir a peça, dizendo a verdade.
 */
export function motivoParaNaoTirar(
  peca: {
    channel_type: string;
    adapted_content: unknown;
    status: string;
    scheduled_at?: string | null;
    /** há envio agendado (ou indo) ao Zernio; undefined = quem chama não sabe */
    envio_agendado?: boolean;
  },
  admin: boolean,
  agora: number = Date.now(),
): string | null {
  const chave = chaveDasUnidades(peca.channel_type);
  if (!chave) return 'Esta peça não tem slides.';
  const nome = chave === 'slides' ? 'carrossel' : 'stories';
  if (peca.status === 'published') return `O ${nome} já foi publicado: os slides não mudam mais.`;
  if (peca.envio_agendado) {
    return `O ${nome} está agendado para sair. Cancele o agendamento para tirar um slide.`;
  }
  if (peca.envio_agendado === undefined && peca.scheduled_at) {
    return `O ${nome} tem data no Calendário. Abra a peça para tirar um slide.`;
  }
  if (peca.status === 'approved' && !admin) {
    return 'Só um administrador tira slide de peça aprovada.';
  }
  if (peca.status !== 'draft' && peca.status !== 'approved') {
    return 'Peça rejeitada ou arquivada não muda.';
  }
  if (!podeTirarSlide(peca.channel_type, peca.adapted_content)) {
    return nome === 'carrossel'
      ? `O carrossel fica com no mínimo ${MINIMO_DE_SLIDES} slides.`
      : `Os stories ficam com no mínimo ${MINIMO_DE_SLIDES} telas.`;
  }
  return slidesOcupados(peca.adapted_content, agora);
}

/** Mesmo valor JSON, sem olhar a ordem das chaves (o cache da tela e o banco podem diferir nela). */
export function mesmoConteudo(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const lista = b as unknown[];
    return a.length === lista.length && a.every((item, i) => mesmoConteudo(item, lista[i]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  // chave com undefined não existe no JSON gravado
  const chaves = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined);
  const kx = chaves(x);
  const ky = chaves(y);
  return kx.length === ky.length && kx.every((k) => k in y && mesmoConteudo(x[k], y[k]));
}

export const PECA_MUDOU =
  'A peça mudou agora há pouco (uma foto ou edição terminou). Espere um instante e tente de novo.';

export const VENDO_OUTRA_VERSAO =
  'Você está vendo outra versão desta peça. Volte para a versão em uso para excluir um slide.';

/**
 * Antes de gravar 'a peça menos um slide', o conteúdo que a tela mandou tem de ser o
 * da peça viva (a versão em uso). Vendo outra versão, a tela tem o conteúdo dela com o
 * carimbo da peça viva: a trava do `updated_at` passava e a versão vista era gravada
 * por cima da que está em uso. `viva` vem no formato que a tela lê (com o desenho
 * posto nos slides, `comDesenhoNosSlides`). null = pode gravar.
 */
export function motivoParaNaoGravar(
  recebida: { adapted_content: unknown; updated_at: string },
  viva: { adapted_content: unknown; updated_at: string },
): string | null {
  if (recebida.updated_at !== viva.updated_at) return PECA_MUDOU;
  if (!mesmoConteudo(recebida.adapted_content, viva.adapted_content)) return VENDO_OUTRA_VERSAO;
  return null;
}
