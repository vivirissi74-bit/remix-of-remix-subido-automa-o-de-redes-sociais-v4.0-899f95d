// _shared/aplicar-ajuste.ts: o ajuste à mão e o texto escrito no slide, aplicados na peça
// (Lote 68, 24/11/2026). Sem IA e sem custo.
//
// Pedido do Samuel: o Claude da pessoa edita pelo conector o mesmo que a tela edita, pelos
// MESMOS caminhos. A regra do ajuste à mão saiu de edit-slide (atenderAjusteManual) para cá:
//  - `aplicarAjusteNaPeca`: o laço que a tela usa ao salvar o ajuste (edit-slide, ação
//    `ajuste_manual`) e que o conector usa em peca_editar (`textos`, `ajustes`). Mesmas
//    guardas, mesmas mensagens; quem chama grava (com a trava do updated_at) e cria a versão.
//  - `desenhoDoSlide` e o resto: o que o conector precisa para contar ao Claude como cada
//    slide é desenhado na tela (editorial, planta, camadas, arte, imagem só), quais textos e
//    elementos ele tem e como montar um ajuste no formato da tela (`ajusteDoClaude`, com a
//    regra do cartão: o que está dentro de um elemento sai, anda e cresce com ele).
// `_shared/ajuste-manual.ts` continua sem imports: a tela importa o mesmo arquivo.

import {
  ajusteDoSlide, comAjusteNoSlide, comExcluidosJuntos, comGrupoDeslocado, comGrupoNoTamanho, comOcultos, comTextosNoSlide,
  conferirTextos, ID_DE_BLOCO, imagemDeFundoDasCamadas, limparAjusteManual, mesmoAjuste, quemVaiJunto, textoAtualDoSlide, TEXTO_MAX,
  type AjusteManual, type CaixaDoAlvo, type MembroDoGrupo,
} from './ajuste-manual.ts';
import { comUnidade, formatoDoCanal, plantaDa, textoDaPlanta, unidadesDaPeca, type UnidadeEditavel } from './editar-slide.ts';
import { RULES } from './editorial-carousel.ts';
import { TEXT_ROLES, type PlanSlide } from './reference-plan.ts';
import { arteDoRegistro, arteValeParaOSlide, camadasDaArte, type ArteDoSlide } from './slide-arte.ts';
import { VERSAO_CAMADAS, type CamadasDoSlide } from './slide-camadas.ts';
import { limiteDeEdicao } from './slide-design.ts';
import { inteiroValeParaOSlide } from './slide-inteiro.ts';
import type { ChannelType, TweetCardSlide } from './types.ts';

type Adapted = Record<string, unknown>;

const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** O registro do slide inteiro (adapted_content.inteiros[índice]), como o edit-slide lê. */
export const registroDoInteiro = (adapted: Adapted, index: number): unknown => objeto(adapted.inteiros)?.[String(index)];

export interface ErroDoAjuste {
  status: 400 | 404 | 409 | 422;
  code: 'invalid_input' | 'not_found' | 'invalid_state' | 'invalid_edit';
  message: string;
}

export type ResultadoDoAjuste =
  | { ok: true; adapted: Adapted; mudaram: number[]; posicoes: number[]; unidade: 'slide' | 'quadro' }
  | { ok: false; erro: ErroDoAjuste };

/**
 * O ajuste à mão e os textos de cada slide, aplicados no adapted_content (pura). É o que a
 * tela salva (edit-slide, ação `ajuste_manual`): `ajustes` = { "<índice>": AjusteManual | null }
 * (o ajuste inteiro do slide; null tira), `textos` = { "<índice>": { "<id do texto>": "texto" } }.
 *  - o ajuste passa por limparAjusteManual (números no intervalo, ids válidos) e só entra se mudou;
 *  - o texto passa por conferirTextos (limites do formato; id que o slide não tem: recusa);
 *  - slide que é imagem só (a imagem vale e não tem a arte sem os textos): texto não muda;
 *  - no slide de modelo, o texto corrido acompanha os blocos (busca, legenda, assinatura).
 * Não grava, não cria versão: quem chama faz isso (com a trava do updated_at).
 */
export function aplicarAjusteNaPeca(
  canal: ChannelType,
  adapted: Adapted,
  ajustesBrutos: Record<string, unknown>,
  textosBrutos: Record<string, unknown>,
): ResultadoDoAjuste {
  const formato = formatoDoCanal(canal);
  if (!formato) return { ok: false, erro: { status: 400, code: 'invalid_input', message: 'Este formato não tem slides para ajustar.' } };
  const chaves = [...new Set([...Object.keys(ajustesBrutos), ...Object.keys(textosBrutos)])];
  const unidades = unidadesDaPeca(adapted, canal);
  let novo: Adapted = { ...adapted };
  const mudaram: number[] = [];
  const regras = RULES[formato.formato];
  const unidade = formato.campo === 'frames' ? 'quadro' : 'slide';
  for (const chave of chaves) {
    const index = Number(chave);
    const atual = unidades.find((u) => u.index === index);
    if (!Number.isInteger(index) || !atual) {
      return { ok: false, erro: { status: 404, code: 'not_found', message: 'Um dos slides não existe mais. Feche o ajuste e abra de novo.' } };
    }
    let proxima = atual as Record<string, unknown>;
    if (chave in ajustesBrutos) {
      const ajuste = limparAjusteManual(ajustesBrutos[chave]);
      if (!mesmoAjuste(ajusteDoSlide(atual), ajuste)) proxima = comAjusteNoSlide(proxima, ajuste);
    }
    if (chave in textosBrutos) {
      // a imagem inteira tem o texto desenhado nela: mudar o texto aqui a tiraria do slide
      // (o slide em camadas sobre a arte, _shared/slide-arte.ts, tem o texto por cima: muda aqui)
      const registro = registroDoInteiro(adapted, index);
      if (inteiroValeParaOSlide(registro, atual as unknown as TweetCardSlide) && !arteValeParaOSlide(registro, atual as unknown as TweetCardSlide)) {
        return { ok: false, erro: { status: 422, code: 'invalid_edit', message: 'Este slide é uma imagem só: para mudar um texto, use “O que mudar neste slide”.' } };
      }
      const capa = canal !== 'instagram_post' && index === 0;
      const conferido = conferirTextos(proxima, textosBrutos[chave], capa, regras);
      const numero = unidades.findIndex((u) => u.index === index) + 1;
      if ('erro' in conferido) {
        // a pessoa pode ter escrito em vários slides: a frase diz em qual
        return {
          ok: false,
          erro: { status: 422, code: 'invalid_edit', message: `No ${unidade} ${numero}: ${conferido.erro.charAt(0).toLowerCase()}${conferido.erro.slice(1)}` },
        };
      }
      proxima = comTextosNoSlide(proxima, conferido.textos, capa);
      // o texto corrido do slide de modelo acompanha os blocos (busca, legenda, assinatura)
      const plano = (proxima.reference as { plan?: PlanSlide } | undefined)?.plan;
      if (plano && proxima.blocks) proxima = { ...proxima, text: textoDaPlanta(plano, proxima.blocks as Record<string, string>) };
    }
    if (proxima === (atual as Record<string, unknown>)) continue;
    novo = comUnidade(novo, canal, proxima as UnidadeEditavel);
    mudaram.push(index);
  }
  if (!mudaram.length) return { ok: false, erro: { status: 409, code: 'invalid_state', message: 'Nada mudou nos slides.' } };
  const posicoes = mudaram.map((index) => unidades.findIndex((u) => u.index === index) + 1);
  return { ok: true, adapted: novo, mudaram, posicoes, unidade };
}

// ── como o slide é desenhado na tela (o conector conta ao Claude) ────────────

/**
 * editorial: o layout da casa (título, corpo, foto). planta: slide de modelo desenhado pela
 * planta (sem desenho em camadas; não tem ajuste à mão). camadas: o desenho em camadas da IA
 * de texto. arte: o slide criado como imagem, com a arte sem os textos e os textos por cima
 * (em camadas). imagem_so: o slide é uma imagem só, com o texto desenhado nela.
 */
export type DesenhoDoSlide = 'editorial' | 'planta' | 'camadas' | 'arte' | 'imagem_so';

/** O carrossel é desenhado, publicado e exportado em 4:5 (edit-slide/camadas.ts). */
const PROPORCAO_DO_CARROSSEL = 1350 / 1080;

/**
 * As camadas servem para este slide? A mesma regra da tela (src/lib/camadas.ts,
 * camadasServem): versão conhecida, 4:5 e todo texto preenchido com o seu lugar.
 */
export function camadasServem(camadas: unknown, blocos: Record<string, string> | undefined, usarMarca = false): camadas is CamadasDoSlide {
  if (usarMarca) return false;
  const c = camadas as Partial<CamadasDoSlide> | null | undefined;
  if (!c || c.versao !== VERSAO_CAMADAS || typeof c.html !== 'string') return false;
  if (!c.largura || !c.altura) return false;
  if (Math.abs(c.altura / c.largura - PROPORCAO_DO_CARROSSEL) > 0.03) return false;
  for (const [id, texto] of Object.entries(blocos ?? {})) {
    if (typeof texto === 'string' && texto.trim() && !c.html.includes(`data-bloco="${id}"`)) return false;
  }
  return true;
}

export interface SlideLido {
  desenho: DesenhoDoSlide;
  slide: UnidadeEditavel;
  registro: unknown;
  /** o desenho em camadas que a tela mostra (camadas e arte) */
  camadas: CamadasDoSlide | null;
  arte: ArteDoSlide | null;
}

/** Como a tela desenha este slide (pura; src/components/carousel-slide-render.tsx). null: o slide não existe. */
export function desenhoDoSlide(canal: ChannelType, adapted: Adapted, index: number): SlideLido | null {
  const slide = unidadesDaPeca(adapted, canal).find((u) => u?.index === index);
  if (!slide) return null;
  const registro = registroDoInteiro(adapted, index);
  const base = { slide, registro, camadas: null, arte: null };
  // só o carrossel tem slide de modelo (planta)
  const reference = canal === 'instagram_carousel' && slide.blocks ? (slide.reference as { usar_marca?: boolean } | undefined) : undefined;
  if (!reference || !plantaDa(slide)) return { ...base, desenho: 'editorial' };
  const doSlide = slide as unknown as TweetCardSlide;
  if (arteValeParaOSlide(registro, doSlide)) {
    const arte = arteDoRegistro(registro);
    if (arte) return { ...base, desenho: 'arte', arte, camadas: camadasDaArte(doSlide, arte) };
  }
  if (inteiroValeParaOSlide(registro, doSlide)) return { ...base, desenho: 'imagem_so' };
  const camadas = objeto(adapted.camadas)?.[String(index)];
  if (camadasServem(camadas, slide.blocks as Record<string, string>, reference.usar_marca === true)) {
    return { ...base, desenho: 'camadas', camadas };
  }
  return { ...base, desenho: 'planta' };
}

/** O slide de modelo usa as cores e fontes da marca: a tela ignora cor, fundo e fonte da planta. */
export const usaCoresDaMarca = (lido: Pick<SlideLido, 'slide'>): boolean =>
  (lido.slide.reference as { usar_marca?: boolean } | undefined)?.usar_marca === true;

/**
 * O desenho em camadas da IA sem caixas medidas (pura): o servidor não sabe o que está dentro
 * de cada imagem, e esconder um cartão não leva os textos de dentro sozinho.
 */
export const semGruposMedidos = (lido: SlideLido): boolean =>
  lido.desenho === 'camadas' && Boolean(lido.camadas) &&
  !alvosDasCamadas(lido.camadas!).some((a) => !a.texto) && elementosDoSlide(lido).some((id) => id.startsWith('img:'));

export interface TextoParaOClaude {
  texto: string;
  papel: string;
  /** letras no máximo (o servidor recusa acima) */
  limite: number;
  /** quantas letras cabem bem na caixa do desenho (acima disso a letra diminui) */
  cabe_bem?: number;
  /** corpo editorial: um parágrafo por linha, até tantas linhas */
  linhas_max?: number;
}

const ehPapelDeTexto = (papel: string) => (TEXT_ROLES as readonly string[]).includes(papel);

/** Os textos que dá para escrever neste slide (id → texto de agora e limites), pela leitura da tela. */
export function textosParaOClaude(canal: ChannelType, lido: SlideLido): Record<string, TextoParaOClaude> {
  const { desenho, slide } = lido;
  if (desenho === 'imagem_so') return {};
  const capa = canal !== 'instagram_post' && slide.index === 0;
  const s = slide as Record<string, unknown>;
  if (desenho === 'editorial') {
    const regras = RULES[formatoDoCanal(canal)?.formato ?? 'carousel'];
    if (capa) return { titulo: { texto: textoAtualDoSlide(s, 'titulo', true), papel: 'manchete', limite: regras.headlineMax } };
    return {
      titulo: { texto: textoAtualDoSlide(s, 'titulo', false), papel: 'titulo', limite: regras.titleMax },
      corpo: { texto: textoAtualDoSlide(s, 'corpo', false), papel: 'corpo', limite: regras.paragraphMax, linhas_max: regras.paragraphsMax },
    };
  }
  const plano = plantaDa(slide);
  const marca = (slide.reference as { usar_marca?: boolean } | undefined)?.usar_marca === true;
  const out: Record<string, TextoParaOClaude> = {};
  for (const id of Object.keys((slide.blocks ?? {}) as Record<string, string>)) {
    if (!ID_DE_BLOCO.test(id)) continue;
    const bloco = plano?.blocos.find((b) => b.id === id);
    const texto = textoAtualDoSlide(s, id, capa);
    out[id] = {
      texto,
      papel: bloco?.papel ?? 'texto',
      limite: TEXTO_MAX,
      ...(bloco && plano && ehPapelDeTexto(bloco.papel) ? { cabe_bem: limiteDeEdicao(bloco, plano, marca, texto) } : {}),
    };
  }
  return out;
}

/** Os blocos do layout editorial que se movem (src/lib/ajuste-manual.ts, BLOCOS_EDITORIAIS). */
const ALVOS_EDITORIAIS = ['titulo', 'corpo', 'chamada', 'assinatura'];

/**
 * Os ids que o ajuste à mão aceita neste slide (pura): os mesmos da tela. editorial: fundo
 * (com foto), titulo, corpo, chamada, assinatura e cada grafismo pedido (g:<n>); camadas e
 * arte: cada data-bloco, cada imagem (img:<nome>) e o fundo (a imagem que cobre o slide);
 * imagem só: o fundo (corte e zoom). Planta: nenhum (a tela não ajusta à mão). Os grafismos
 * soltos do desenho em camadas (aspas, linha, selo) são achados pela tela no desenho e não
 * entram aqui.
 */
export function elementosDoSlide(lido: SlideLido): string[] {
  const { desenho, slide, camadas } = lido;
  if (desenho === 'imagem_so') return ['fundo'];
  if (desenho === 'planta') return [];
  if (desenho === 'editorial') {
    const grafismos = Array.isArray(slide.grafismos) ? (slide.grafismos as unknown[]).map((_g, n) => `g:${n}`) : [];
    return [...(slide.image_path ? ['fundo'] : []), ...ALVOS_EDITORIAIS, ...grafismos];
  }
  if (!camadas) return [];
  const fundo = imagemDeFundoDasCamadas(camadas.html, camadas.largura, camadas.altura);
  const blocos = (slide.blocks ?? {}) as Record<string, string>;
  const ids = new Set<string>();
  if (fundo) ids.add('fundo');
  for (const m of camadas.html.matchAll(/\sdata-bloco\s*=\s*"([A-Za-z0-9_-]{1,40})"/g)) {
    if (typeof blocos[m[1]] === 'string' && blocos[m[1]].trim()) ids.add(m[1]);
  }
  for (const m of camadas.html.matchAll(/\sdata-img\s*=\s*"([A-Za-z0-9_-]{1,40})"/g)) {
    if (m[1] !== fundo) ids.add(`img:${m[1]}`);
  }
  return [...ids];
}

/** Os lugares de imagem da marca na planta (src/lib/camadas.ts, lugaresDaPlanta). */
function lugaresDaPlanta(plano: PlanSlide | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of plano?.blocos ?? []) {
    const path = (b as { imagem?: { path?: unknown } }).imagem?.path;
    if (b.papel === 'imagem' && typeof path === 'string' && path) out[b.id] = path;
  }
  return out;
}

/** O arquivo da foto em que o corte do fundo vale (o `de` do fundo), como a tela calcula. */
export function arquivoDoFundo(lido: SlideLido): string | null {
  const { desenho, slide, registro, camadas, arte } = lido;
  const s = slide as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
  if (desenho === 'imagem_so') return texto((objeto(registro)?.atual as { path?: unknown } | undefined)?.path);
  if (desenho === 'editorial') return texto(s.image_path);
  if (!camadas) return null;
  const nome = imagemDeFundoDasCamadas(camadas.html, camadas.largura, camadas.altura);
  if (nome === 'fundo') return texto(arte?.fundo_limpo) ?? texto(arte?.path) ?? texto(s.background_path);
  if (nome === 'foto') return texto(s.image_path);
  if (nome?.startsWith('lugar-')) return lugaresDaPlanta(plantaDa(slide))[nome.slice(6)] ?? null;
  return null;
}

// ── a regra do cartão no servidor (o que está dentro de um elemento anda com ele) ──

const pxDe = (estilo: string, prop: string): number | null => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*(-?[\\d.]+)px`, 'i').exec(estilo);
  return m ? Number(m[1]) : null;
};

const VAZIAS = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr']);

/**
 * As caixas dos filhos diretos da raiz do desenho em camadas, em % do slide (pura): cada texto
 * (data-bloco) e cada imagem (img:<nome>, a caixa que a emoldura), com left/top/width/height
 * em px no estilo. É como a arte em camadas é montada (camadasDaArte); o desenho da IA que não
 * segue isso fica sem grupos (a tela mede no navegador). O fundo fica de fora.
 */
export function alvosDasCamadas(camadas: Pick<CamadasDoSlide, 'html' | 'largura' | 'altura'>): CaixaDoAlvo[] {
  const { html, largura, altura } = camadas;
  if (!largura || !altura) return [];
  const fundo = imagemDeFundoDasCamadas(html, largura, altura);
  const out: CaixaDoAlvo[] = [];
  let nivel = 0;
  let aberto: { tag: string; inicio: number } | null = null;
  const fechar = (fim: number) => {
    if (!aberto) return;
    const trecho = html.slice(aberto.inicio, fim);
    const estilo = /\sstyle\s*=\s*"([^"]*)"/i.exec(aberto.tag)?.[1] ?? '';
    const bloco = /\sdata-bloco\s*=\s*"([A-Za-z0-9_-]{1,40})"/.exec(aberto.tag)?.[1];
    const img = /\sdata-img\s*=\s*"([A-Za-z0-9_-]{1,40})"/.exec(trecho)?.[1];
    const id = bloco ?? (img && img !== fundo ? `img:${img}` : null);
    const [l, t, w, h] = ['left', 'top', 'width', 'height'].map((p) => pxDe(estilo, p));
    if (id && l !== null && t !== null && w && h) {
      out.push({ id, texto: Boolean(bloco), caixa: { l: (l / largura) * 100, t: (t / altura) * 100, w: (w / largura) * 100, h: (h / altura) * 100 } });
    }
    aberto = null;
  };
  for (const m of html.matchAll(/<(\/?)([A-Za-z][\w-]*)\b[^>]*?(\/?)>/g)) {
    const [tag, fecha, nome, autoFecha] = m;
    const n = nome.toLowerCase();
    if (fecha) {
      nivel = Math.max(0, nivel - 1);
      if (nivel === 1) fechar(m.index! + tag.length);
      continue;
    }
    const vazia = Boolean(autoFecha) || VAZIAS.has(n);
    if (nivel === 1) {
      aberto = { tag, inicio: m.index! };
      if (vazia) fechar(m.index! + tag.length);
    }
    if (!vazia) nivel += 1;
  }
  return out;
}

export interface ContextoDoAjuste {
  /** os ids que o slide aceita (elementosDoSlide) */
  ids: readonly string[];
  /** o arquivo do fundo de agora (arquivoDoFundo): vira o `de` do fundo que veio sem ele */
  fundoDe: string | null;
  /** as caixas dos elementos (alvosDasCamadas), para a regra do cartão */
  alvos: readonly CaixaDoAlvo[];
}

const MAPAS = ['blocos', 'tamanhos', 'ordem', 'enquadros'] as const;

/**
 * O ajuste que o Claude mandou somado ao de agora, no formato da tela (pura). `bruto` null
 * volta o slide ao desenho sem ajuste. blocos, tamanhos, ordem e enquadros se somam por id
 * (o que não veio fica); `fundo` troca o corte (null tira); `ocultos`, quando vem, é a lista
 * inteira. Regra do cartão (a da tela, src/components/biblioteca/ajuste-manual.tsx): o
 * elemento excluído leva os textos e elementos de dentro (e "mostrar de novo" traz só esses);
 * o que anda ou cresce leva os de dentro que o Claude não mexeu. Id que o slide não tem: erro.
 */
export function ajusteDoClaude(
  atual: AjusteManual | null,
  bruto: unknown,
  ctx: ContextoDoAjuste,
): { ajuste: AjusteManual | null } | { erro: string } {
  if (bruto === null) return { ajuste: null };
  const b = objeto(bruto);
  if (!b) return { erro: 'o ajuste precisa ser um objeto no formato de peca_abrir (ou null para voltar ao original).' };
  const aceitos = new Set(ctx.ids);
  const fora: string[] = [];
  const conferir = (id: string) => {
    if (!aceitos.has(id)) fora.push(id);
  };
  for (const campo of MAPAS) for (const id of Object.keys(objeto(b[campo]) ?? {})) conferir(id);
  const ocultosNovos = Array.isArray(b.ocultos) ? b.ocultos.filter((x): x is string => typeof x === 'string') : null;
  for (const id of ocultosNovos ?? []) conferir(id);
  if (b.fundo !== undefined && !aceitos.has('fundo')) fora.push('fundo');
  if (fora.length) return { erro: `${[...new Set(fora)].slice(0, 5).join(', ')} não existe neste slide: use os ids de elementos em peca_abrir.` };

  let out: AjusteManual = { ...(atual ?? {}) };
  for (const campo of MAPAS) {
    const novo = objeto(b[campo]);
    if (novo) (out as Record<string, unknown>)[campo] = { ...((atual?.[campo] as Record<string, unknown> | undefined) ?? {}), ...novo };
  }
  if (b.fundo === null) delete out.fundo;
  else if (objeto(b.fundo)) {
    const f = objeto(b.fundo)!;
    out.fundo = { ...(f as unknown as AjusteManual['fundo'])!, de: typeof f.de === 'string' && f.de ? f.de : (ctx.fundoDe ?? '') };
  }
  // enquadro sem `de` vale sempre (como na tela, quando a foto não é conhecida)
  if (ocultosNovos) out = comOcultos({ ...out, ocultos: [] }, ocultosNovos, true);
  // os de antes que seguem excluídos guardam com quem saíram
  if (atual?.juntos && out.ocultos) {
    const foraAgora = new Set(out.ocultos);
    const juntos: Record<string, string[]> = {};
    for (const [lider, membros] of Object.entries(atual.juntos)) {
      if (!foraAgora.has(lider)) continue;
      const ficam = membros.filter((m) => foraAgora.has(m));
      if (ficam.length) juntos[lider] = ficam;
    }
    if (Object.keys(juntos).length) out.juntos = juntos;
    else delete out.juntos;
  }

  // a regra do cartão
  const antesFora = new Set(atual?.ocultos ?? []);
  const deslocados = objeto(b.blocos) ?? {};
  const crescidos = objeto(b.tamanhos) ?? {};
  for (const alvo of ctx.alvos) {
    if (alvo.texto) continue;
    const lider = alvo.id;
    const membros = quemVaiJunto(lider, ctx.alvos);
    if (!membros.length) continue;
    if (ocultosNovos) {
      const agoraFora = ocultosNovos.includes(lider);
      if (agoraFora && !antesFora.has(lider)) {
        // os de dentro que ainda estavam à vista saem juntos
        out = comExcluidosJuntos(out, lider, membros.filter((m) => !antesFora.has(m)));
        continue;
      }
      if (!agoraFora && antesFora.has(lider)) {
        // "mostrar de novo": volta com os que saíram junto com ele, e só esses
        const voltam = atual?.juntos?.[lider] ?? [];
        out = comOcultos(out, voltam, false);
        continue;
      }
    }
    // os de dentro que o Claude não mexeu andam e crescem com o líder
    const soltos = membros.filter((m) => !(m in deslocados) && !(m in crescidos));
    if (lider in deslocados) {
      const d0 = atual?.blocos?.[lider] ?? { dx: 0, dy: 0 };
      const d1 = out.blocos?.[lider] ?? { dx: 0, dy: 0 };
      const dx = Number(d1.dx) - d0.dx;
      const dy = Number(d1.dy) - d0.dy;
      if (Number.isFinite(dx) && Number.isFinite(dy) && (dx || dy)) out = comGrupoDeslocado(out, soltos, dx, dy, atual);
    }
    if (lider in crescidos) {
      const t0 = atual?.tamanhos?.[lider] ?? { x: 1, y: 1 };
      const t1 = out.tamanhos?.[lider] ?? { x: 1, y: 1 };
      if (Number.isFinite(t1.x) && Number.isFinite(t1.y) && (t1.x !== t0.x || t1.y !== t0.y)) {
        const centro = (a: CaixaDoAlvo) => {
          const d = atual?.blocos?.[a.id] ?? { dx: 0, dy: 0 };
          return { cx: a.caixa.l + a.caixa.w / 2 + d.dx, cy: a.caixa.t + a.caixa.h / 2 + d.dy };
        };
        const grupo: MembroDoGrupo[] = ctx.alvos
          .filter((a) => soltos.includes(a.id))
          .map((a) => ({ id: a.id, texto: a.texto, ...centro(a) }));
        out = comGrupoNoTamanho(out, atual, { id: lider, ...centro(alvo), t0 }, { x: t1.x, y: t1.y }, grupo);
      }
    }
  }
  return { ajuste: limparAjusteManual(out) };
}
