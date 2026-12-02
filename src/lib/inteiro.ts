// ---------------------------------------------------------------------------
// Slide inteiro numa imagem (16/11/2026, docs/slide-inteiro-plano.md), lado da
// tela.
//
// O servidor (ação `slide_inteiro` do edit-slide) guarda em
// adapted_content.inteiros[índice] a imagem do slide criada a partir do slide
// original do modelo. Aqui ela entra no próprio slide (como as camadas) e a tela
// decide se ela vale: só enquanto o texto, a foto e o logo pedidos forem os
// mesmos de quando ela foi criada (a assinatura, a mesma conta do servidor). Texto
// editado deixa a imagem velha sozinho: o slide volta para o desenho de antes.
//
// Um caminho só (decisão de produto de 16/11/2026): os slides saem como imagem
// sozinhos no Criar, a criação parada continua sozinha com a peça aberta e o
// slide muda pelo campo "O que mudar neste slide". Sem botão de imagem na tela:
// o que não deu certo vira um aviso fixo com o próximo passo.
// ---------------------------------------------------------------------------

import {
  inteiroValeParaOSlide,
  slideAtendido,
  VERSAO_INTEIRO,
  type ImagemInteira,
  type MotivoDaReserva,
  type SlideDaPlanta,
  type SlideInteiro,
} from "../../supabase/functions/_shared/slide-inteiro";
import {
  arteAFazer,
  arteDoRegistro,
  arteEmCurso,
  arteValeParaOSlide,
  camadasDaArte,
  ehRecorteDaArte,
  elementosAFazer,
  IMAGENS_DA_ARTE_MAX,
  IMAGENS_DO_FUNDO_MAX,
  lugaresDaArte,
  type ArteDoSlide,
} from "../../supabase/functions/_shared/slide-arte";
import {
  avulsoEmCurso,
  avulsosValidos,
  chaveDaParada,
  FRASE_DA_PARADA,
  inteiroParado,
  inteiroRodando,
  lerInteiroJob,
  restantesDoInteiro,
  slidesEmCurso,
  type AvulsoDoInteiro,
  type ChaveDaParada,
  type InteiroJob,
} from "../../supabase/functions/_shared/slide-inteiro-job";
import {
  fraseDoNaoComecou,
  lerNaoComecou,
  partidaRecomeca,
  type NaoComecou,
} from "../../supabase/functions/_shared/slide-inteiro-partida";

export type { AvulsoDoInteiro, ImagemInteira, InteiroJob, NaoComecou, SlideInteiro };
export { ehRecorteDaArte, inteiroRodando, lugaresDaArte, partidaRecomeca };

/** Altura ÷ largura da imagem do slide inteiro: o carrossel publicado em 4:5. */
export const PROPORCAO_DO_INTEIRO = 1.25;
/** Folga na comparação com a proporção do slide na tela (a mesma das camadas). */
const FOLGA_DA_PROPORCAO = 0.03;
/**
 * Imagens por slide no pior caso, somando todas as passadas: a primeira, a nova
 * geração (cópia de pessoa ou objeto), a limpeza do logotipo e a correção do
 * texto, até 3 (o mesmo MAX_IMAGENS de supabase/functions/edit-slide/slide-inteiro.ts),
 * mais a arte sem os textos, até 2 (IMAGENS_DA_ARTE_MAX, _shared/slide-arte.ts), e o
 * fundo limpo dos elementos em camadas, 1 (IMAGENS_DO_FUNDO_MAX).
 */
export const IMAGENS_POR_SLIDE_MAX = 3 + IMAGENS_DA_ARTE_MAX + IMAGENS_DO_FUNDO_MAX;

/** O slide com o registro do slide inteiro posto nele (comInteirosNosSlides). */
export type SlideComInteiro = SlideDaPlanta & { inteiro?: SlideInteiro | null };

/** O slide desenhado nesta proporção (altura ÷ largura) mostra a imagem inteira? Só em 4:5. */
export function proporcaoServeAoInteiro(proporcao: number): boolean {
  return Math.abs(proporcao - PROPORCAO_DO_INTEIRO) <= FOLGA_DA_PROPORCAO;
}

/**
 * A imagem inteira serve para este slide? Versão conhecida, método imagem, com
 * arquivo, slide de modelo e a assinatura igual à do slide de agora. Com
 * `proporcaoDaTela` (altura ÷ largura do slide desenhado), só em 4:5: no 1:1 a
 * imagem sairia cortada e o slide fica no desenho de antes.
 */
export function inteiroServe(
  slide: SlideComInteiro | null | undefined,
  proporcaoDaTela?: number,
): boolean {
  if (proporcaoDaTela !== undefined && !proporcaoServeAoInteiro(proporcaoDaTela)) return false;
  // com a arte sem os textos, o slide é desenhado em camadas por cima dela (arteServe)
  if (arteServe(slide)) return false;
  // a mesma regra do servidor antes de gravar uma reserva
  return inteiroValeParaOSlide(slide?.inteiro, slide);
}

/**
 * O slide criado como imagem saiu também sem os textos (_shared/slide-arte.ts): é
 * desenhado em camadas, com a arte de fundo e os textos por cima, e se ajusta à mão
 * como os outros. Vale com o texto mudado depois (ele vem por cima da arte).
 */
export function arteServe(slide: SlideComInteiro | null | undefined): boolean {
  return arteValeParaOSlide(slide?.inteiro, slide);
}

/** A arte de fundo do slide em camadas sobre a arte (null: o slide não é desenhado assim). */
export function arteDoSlide(slide: SlideComInteiro | null | undefined): ArteDoSlide | null {
  return arteServe(slide) ? arteDoRegistro(slide?.inteiro) : null;
}

/**
 * O slide nasceu da imagem do slide inteiro e ela vale: a imagem inteira ou a arte
 * com os textos por cima. A foto já está nela (o lote de fotos não gera) e a mudança
 * pelo campo sai numa imagem nova.
 */
export function slideComoImagem(slide: SlideComInteiro | null | undefined): boolean {
  return inteiroServe(slide) || arteServe(slide);
}

/** O slide tem registro do slide inteiro (passou pela criação como imagem, com ou sem imagem que vale)? */
export function temRegistroDoInteiro(slide: SlideComInteiro | null | undefined): boolean {
  return slide?.inteiro?.versao === VERSAO_INTEIRO;
}

/** O arquivo da imagem que o slide mostra agora (null: o slide segue com o desenho de antes). */
export function caminhoDaImagem(slide: SlideComInteiro | null | undefined): string | null {
  const inteiro = slide?.inteiro;
  if (!inteiro || inteiro.versao !== VERSAO_INTEIRO || inteiro.metodo !== "imagem") return null;
  return typeof inteiro.atual?.path === "string" && inteiro.atual.path ? inteiro.atual.path : null;
}

/**
 * O slide seguiu com o desenho de antes (reserva): a imagem nova não passou na
 * conferência (repetiu o original, texto diferente, fora de 4:5 ou recusada pela
 * IA de Imagem). null quando não há reserva ou o slide tem imagem que vale.
 */
export function reservaDoInteiro(
  slide: SlideComInteiro | null | undefined,
): { motivo: MotivoDaReserva; detalhe: string; em: string } | null {
  const inteiro = slide?.inteiro;
  if (!inteiro || inteiro.versao !== VERSAO_INTEIRO || inteiro.metodo !== "camadas") return null;
  const reserva = inteiro.reserva;
  if (!reserva || typeof reserva.detalhe !== "string" || !reserva.detalhe.trim()) return null;
  return {
    motivo: reserva.motivo,
    detalhe: reserva.detalhe.trim(),
    em: typeof reserva.em === "string" ? reserva.em : "",
  };
}

/**
 * O slide tinha imagem, mas o texto, a foto ou o logo pedidos mudaram depois (a
 * assinatura não bate): a imagem ficou velha e o slide voltou ao desenho de
 * antes, sem reserva gravada.
 */
export function imagemVelha(slide: SlideComInteiro | null | undefined): boolean {
  if (!caminhoDaImagem(slide) || arteServe(slide)) return false;
  return slideAtendido(slide) && !inteiroServe(slide);
}

/**
 * A última mudança pedida em "O que mudar neste slide" não entrou (o servidor
 * grava `edicao_falhou` e o slide fica com a imagem de antes). Só enquanto a
 * imagem vale: imagem nova, reserva e desfazer tiram o registro.
 */
export function edicaoQueNaoEntrou(
  slide: SlideComInteiro | null | undefined,
): { detalhe: string; em: string } | null {
  if (!slideComoImagem(slide)) return null;
  const registro = slide?.inteiro as { edicao_falhou?: unknown } | null | undefined;
  const falha = registro?.edicao_falhou as { detalhe?: unknown; em?: unknown } | null | undefined;
  if (!falha || typeof falha !== "object") return null;
  if (typeof falha.detalhe !== "string" || !falha.detalhe.trim()) return null;
  return { detalhe: falha.detalhe.trim(), em: typeof falha.em === "string" ? falha.em : "" };
}

// ── Os avisos fixos abaixo da prévia (sem botão) ─────────────────────────────

/** O detalhe do servidor dentro da frase: sem pontuação dobrada e com o ponto final. */
function comPonto(detalhe: string): string {
  const limpo = detalhe.trim().replace(/[.:;,]+$/, "");
  return /[!?…]$/.test(limpo) ? limpo : `${limpo}.`;
}

/**
 * Quem cria e muda o slide como imagem, na frase da tela (24/11/2026: toda IA de imagem
 * que cria a partir de outra imagem; nenhum modelo como condição).
 */
export const IA_QUE_CRIA_O_SLIDE =
  "uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI)";

/** O próximo passo quando a IA de imagem escolhida em Ajustes › IA não cria nem muda slide como imagem. */
export function proximoDoModeloDeImagem(admin: boolean): string {
  return admin
    ? `Próximo: escolha em Ajustes › IA ${IA_QUE_CRIA_O_SLIDE}.`
    : `Próximo: peça a um administrador para escolher em Ajustes › IA ${IA_QUE_CRIA_O_SLIDE}.`;
}

interface QuemVe {
  /** a IA de imagem de Ajustes › IA cria e muda slide como imagem */
  capaz?: boolean;
  admin?: boolean;
}

/**
 * O que de fato cria a imagem de novo num slide com registro sem imagem que vale
 * (edit-slide, rota 'recriar'): o pedido de refazer, ou um pedido que muda só o
 * texto. Pedido que mexe na foto ou no desenho grava no desenho, sem imagem nova.
 */
export const COMO_CRIAR_A_IMAGEM_DE_NOVO =
  "escreva “refazer este slide” em “O que mudar neste slide” para criar a imagem de novo. Mudança só no texto também cria; mudança na foto ou no desenho fica no desenho de antes.";

/** O aviso do slide que seguiu com o desenho de antes (reserva): o que aconteceu e o próximo passo. */
export function avisoDaReserva(
  reserva: { detalhe: string },
  { capaz = true, admin = true }: QuemVe = {},
): string {
  const proximo = capaz
    ? `Próximo: ${COMO_CRIAR_A_IMAGEM_DE_NOVO}`
    : proximoDoModeloDeImagem(admin);
  return `A imagem nova não foi usada e o slide segue com o desenho de antes: ${comPonto(reserva.detalhe)} ${proximo}`;
}

/** O aviso do slide cuja imagem ficou velha (o texto mudou depois dela). */
export function avisoDaImagemVelha({ capaz = true, admin = true }: QuemVe = {}): string {
  const proximo = capaz
    ? `Próximo: ${COMO_CRIAR_A_IMAGEM_DE_NOVO}`
    : proximoDoModeloDeImagem(admin);
  return `O texto deste slide mudou depois da imagem, e ele voltou ao desenho de antes. ${proximo}`;
}

/**
 * O aviso da mudança que não entrou: com o detalhe gravado pelo servidor, ou sem
 * ele (a função caiu no meio e nada foi gravado).
 */
export function avisoDaEdicaoQueNaoEntrou(detalhe?: string | null): string {
  const proximo =
    "O slide continua como estava. Próximo: peça de novo em “O que mudar neste slide”.";
  return detalhe?.trim()
    ? `A mudança não entrou: ${comPonto(detalhe)} ${proximo}`
    : `A mudança não entrou. ${proximo}`;
}

/** A linha do slide em imagem com a prévia fora de 4:5. */
export const AVISO_DA_PROPORCAO = "A imagem do slide é 4:5. Mude a prévia para 4:5 para ver.";

/**
 * A linha da prévia fora de 4:5 (R4): o slide que é imagem, inteira ou a arte com os
 * textos por cima (as duas são 4:5), sai no desenho de antes, sem a foto; a linha diz
 * por quê. null em 4:5 ou no slide que não é imagem.
 */
export function avisoDaProporcaoDoSlide(
  slide: SlideComInteiro | null | undefined,
  proporcao: number,
): string | null {
  return !proporcaoServeAoInteiro(proporcao) && slideComoImagem(slide) ? AVISO_DA_PROPORCAO : null;
}

export interface AvisoDoSlide {
  tipo: "reserva" | "velha" | "edicao" | "arte";
  texto: string;
  /** o caminho de Ajustes › IA (o link aparece só para administrador) */
  ajustes: boolean;
}

/**
 * O aviso fixo do slide abaixo da prévia, sem botão (o próximo passo é o campo
 * de edição): a imagem nova não passou (reserva), a imagem ficou velha ou a
 * última mudança não entrou. null quando não há o que avisar.
 */
export function avisoDoSlide(
  slide: SlideComInteiro | null | undefined,
  { capaz = true, admin = true, agora = Date.now() }: QuemVe & { agora?: number } = {},
): AvisoDoSlide | null {
  if (slideComoImagem(slide)) {
    const falha = edicaoQueNaoEntrou(slide);
    if (falha)
      return { tipo: "edicao", texto: avisoDaEdicaoQueNaoEntrou(falha.detalhe), ajustes: false };
    const arte = arteQueNaoSai(slide, agora);
    return arte ? { tipo: "arte", texto: arte, ajustes: false } : null;
  }
  const reserva = reservaDoInteiro(slide);
  if (reserva) {
    return { tipo: "reserva", texto: avisoDaReserva(reserva, { capaz, admin }), ajustes: !capaz };
  }
  if (imagemVelha(slide)) {
    return { tipo: "velha", texto: avisoDaImagemVelha({ capaz, admin }), ajustes: !capaz };
  }
  return null;
}

// ── A arte que ficou faltando (revisão dos Lotes 60/61, R3) ──────────────────
// A edição pelo campo grava a imagem e tenta a arte no mesmo processo; sem tempo, ou
// se ele caiu, a tela pede o que falta (ação `arte_do_slide` do edit-slide), com a
// peça aberta, uma vez por abertura (useInteirosSozinhos). Enquanto sai, o slide diz
// que está preparando; se não vai sair mais, diz por quê e o próximo passo.

/**
 * Os slides cuja arte (ou o fundo limpo dos elementos) ficou faltando e que a tela pede
 * de novo: o que falta ainda passa (`arteAFazer`/`elementosAFazer`, no teto de imagens),
 * não está saindo agora (`arteEmCurso`), sem a cadeia andando (ela faz no fim) e sem
 * mudança do slide em curso. `chave`: uma tentativa por imagem e arte do slide.
 */
export function slidesComArteAFazer(
  peca: { adapted_content?: unknown } | null | undefined,
  agora: number = Date.now(),
  /** conta também a que está saindo agora (o relógio da tela anda até ela sair ou cair) */
  { comEmCurso = false }: { comEmCurso?: boolean } = {},
): { index: number; chave: string }[] {
  const a = peca?.adapted_content as
    | { slides?: unknown; inteiros?: unknown; inteiro_job?: unknown; inteiro_avulsos?: unknown }
    | null
    | undefined;
  if (!a || !Array.isArray(a.slides) || !a.inteiros || typeof a.inteiros !== "object") return [];
  if (inteiroRodando(a.inteiro_job, agora)) return [];
  const mapa = a.inteiros as Record<string, SlideInteiro | undefined>;
  const out: { index: number; chave: string }[] = [];
  (a.slides as (SlideDaPlanta & { index?: number })[]).forEach((slide, k) => {
    const index = typeof slide?.index === "number" ? slide.index : k;
    const registro = mapa[String(index)];
    if (!registro || avulsoEmCurso(a.inteiro_avulsos, index, agora)) return;
    if (!comEmCurso && arteEmCurso(registro, agora)) return;
    if (!arteAFazer(registro, slide) && !elementosAFazer(registro, slide)) return;
    const atual = registro.atual as { path?: string; arte?: { path?: string } } | undefined;
    out.push({ index, chave: `${index}:${atual?.path ?? ""}:${atual?.arte?.path ?? ""}` });
  });
  return out;
}

/** A arte (ou o fundo limpo) deste slide está saindo agora: o slide diz que está preparando. */
export function arteSaindo(
  slide: SlideComInteiro | null | undefined,
  agora: number = Date.now(),
): boolean {
  return slideComoImagem(slide) && arteEmCurso(slide?.inteiro, agora);
}

/**
 * O aviso do slide cuja arte (ou cujo fundo limpo) não vai sair mais: o porquê, sem o
 * texto do servidor, e o próximo passo. null enquanto sai, enquanto a tela ainda pede
 * de novo, com ela pronta ou em imagem antiga (sem o estado).
 */
function arteQueNaoSai(slide: SlideComInteiro | null | undefined, agora: number): string | null {
  const registro = slide?.inteiro;
  const atual = registro?.atual as
    | {
        arte_estado?: string;
        arte?: { fundo_limpo?: string };
        elementos?: unknown[];
        elementos_estado?: string;
      }
    | undefined;
  if (!atual?.arte_estado || arteEmCurso(registro, agora)) return null;
  const proximo = "Próximo: para mudar um texto, use “O que mudar neste slide”.";
  if (!atual.arte) {
    if (atual.arte_estado === "feita" || arteAFazer(registro, slide)) return null;
    return `Os textos deste slide ficaram na imagem: a IA de Imagem não conseguiu separá-los, e eles não se ajustam à mão. ${proximo}`;
  }
  if (atual.arte.fundo_limpo || !Array.isArray(atual.elementos) || !atual.elementos.length)
    return null;
  if (
    atual.elementos_estado === "feitos" ||
    atual.elementos_estado === "nenhum" ||
    elementosAFazer(registro, slide)
  )
    return null;
  return "Os ícones, cartões e fotos deste slide ficaram na arte: a IA de Imagem não conseguiu separá-los, e só os textos se ajustam à mão. Próximo: para mudar um deles, use “O que mudar neste slide”.";
}

/** Os slides que já são a imagem inteira: a foto deles está na imagem, e o lote de fotos não conta nem gera para eles. */
export function indicesComoImagem(
  slides: readonly (SlideComInteiro & { index: number })[],
): number[] {
  return slides.filter((slide) => slideComoImagem(slide)).map((slide) => slide.index);
}

/**
 * Os avisos fixos do slide em imagem enquanto a conferência não está ok: a
 * conferência do texto ou a da cópia não rodou. Vazio quando a imagem não vale
 * para o slide de agora.
 */
export function avisosDoInteiro(slide: SlideComInteiro | null | undefined): string[] {
  // na arte, o texto vem por cima, escrito pelo produto: só a cópia conta
  const arte = arteServe(slide);
  if (!arte && !inteiroServe(slide)) return [];
  const conferencia = slide?.inteiro?.atual?.conferencia;
  const avisos: string[] = [];
  if (!arte && conferencia?.texto !== "ok")
    avisos.push("Texto não conferido: leia este slide antes de aprovar.");
  if (conferencia?.copia !== "ok")
    avisos.push(
      "Não deu para conferir a cópia: veja se o slide não repete pessoa ou logo do original.",
    );
  return avisos;
}

/**
 * A linha de custo da imagem nova do slide (antes do clique no campo de edição):
 * o modelo de imagem de verdade e o teto de imagens da cota. Incluso não custa;
 * pela chave, ainda não há preço de imagem cadastrado, e a linha diz "Sem
 * estimativa" em vez de sumir. Com `slides` ("Todos os slides"), a linha diz
 * quantos slides do alcance são imagem e o teto de todos juntos.
 */
export function custoDoInteiro(
  cfg: { driver?: string } | null | undefined,
  nome: string,
  slides?: number,
): string {
  const cota =
    slides === undefined
      ? `até ${IMAGENS_POR_SLIDE_MAX} imagens da cota`
      : `${slides} ${slides === 1 ? "slide é" : "slides são"} imagem · até ${imagensEmTodos(slides).teto} imagens da cota`;
  return (cfg?.driver ?? "lovable-gateway") === "lovable-gateway"
    ? `${nome} incluso · ${cota} · usa os créditos de IA do Lovable`
    : `${nome} · ${cota} · Sem estimativa: é cobrado na sua conta do provedor`;
}

/**
 * Quanto leva a imagem nova de um slide, em minutos (revisão dos Lotes 60/61, R5):
 * a imagem com as conferências (1 a 2) e, no mesmo processo, a arte sem os textos e
 * o fundo limpo dos elementos (mais 1 a 2). Era "1 a 2 minutos", sem a arte.
 */
export const MINUTOS_DA_IMAGEM_NOVA = { de: 2, a: 4 } as const;
/** A frase do tempo de um slide: "de 2 a 4 minutos" (e "em 2 a 4 minutos", no fim de uma frase). */
export const TEMPO_DA_IMAGEM_NOVA = `de ${MINUTOS_DA_IMAGEM_NOVA.de} a ${MINUTOS_DA_IMAGEM_NOVA.a} minutos`;
export const EM_TEMPO_DA_IMAGEM_NOVA = `em ${MINUTOS_DA_IMAGEM_NOVA.de} a ${MINUTOS_DA_IMAGEM_NOVA.a} minutos`;

/**
 * "Todos os slides" com slides que são imagem: cada um sai numa imagem nova
 * (TEMPO_DA_IMAGEM_NOVA), com até IMAGENS_POR_SLIDE_MAX imagens da cota. A rodada
 * espera cada imagem antes do próximo slide e roda nesta página: sair dela para o
 * restante.
 */
export function imagensEmTodos(slides: number): { teto: number; tempo: string } {
  const n = Math.max(0, Math.floor(slides));
  const { de, a } = MINUTOS_DA_IMAGEM_NOVA;
  return { teto: n * IMAGENS_POR_SLIDE_MAX, tempo: `de ${n * de} a ${n * a} minutos` };
}

/** "Todos os slides" com imagem: a rodada para se a pessoa sair da página. */
export const FIQUE_ATE_O_FIM = "Fique nesta tela até o fim: se sair, a rodada para.";

/** A linha de tempo de "Todos os slides" abaixo do custo da imagem. */
export function tempoDasImagensEmTodos(slides: number): string {
  const { tempo } = imagensEmTodos(slides);
  const quem =
    slides === 1 ? "O slide que é imagem leva" : `Os ${slides} slides que são imagem levam`;
  return `${quem} ${tempo} no total, um depois do outro. ${FIQUE_ATE_O_FIM}`;
}

/** Põe o registro de cada slide (adapted_content.inteiros) no próprio slide. */
export function comInteirosNosSlides<T extends { adapted_content?: unknown }>(peca: T): T {
  const adapted = peca.adapted_content as
    | { slides?: { index: number }[]; inteiros?: Record<string, SlideInteiro> }
    | null
    | undefined;
  const mapa = adapted?.inteiros;
  if (!mapa || typeof mapa !== "object" || Array.isArray(mapa) || !Array.isArray(adapted.slides))
    return peca;
  return {
    ...peca,
    adapted_content: {
      ...adapted,
      slides: adapted.slides.map((slide) => {
        const registro = mapa[String(slide.index)];
        if (!registro) return slide;
        const com = { ...slide, inteiro: registro } as SlideComInteiro & { index: number };
        // com a arte sem os textos, o slide é desenhado em camadas sobre ela (por cima do
        // desenho guardado em `camadas`): ajuste à mão, export e publicação das camadas
        const arte = arteDoSlide(com);
        return arte ? { ...com, camadas: camadasDaArte(com, arte) } : com;
      }),
    },
  };
}

// ---------------------------------------------------------------------------
// A mudança de um slide que é imagem, pelo campo "O que mudar neste slide": o
// servidor marca adapted_content.inteiro_avulsos[índice] (`edicao: true`),
// responde na hora e cria a imagem nova em segundo plano. A marca some no fim (ou
// vence sozinha, se a função cair).
// ---------------------------------------------------------------------------

type PecaLida = { adapted_content?: unknown } | null | undefined;

function avulsosDaPeca(piece: PecaLida): unknown {
  return (piece?.adapted_content as { inteiro_avulsos?: unknown } | null | undefined)
    ?.inteiro_avulsos;
}

/** A marca da mudança em curso neste slide (null: nenhuma, ou ela venceu). */
export function mudancaDoSlide(
  piece: PecaLida,
  index: number,
  agora: number = Date.now(),
): AvulsoDoInteiro | null {
  const valor = avulsosDaPeca(piece);
  if (!avulsoEmCurso(valor, index, agora)) return null;
  return avulsosValidos(valor, agora)[String(index)] ?? null;
}

/** Os slides que estão recebendo uma mudança agora, pela ordem. */
export function slidesMudando(piece: PecaLida, agora: number = Date.now()): number[] {
  return Object.keys(avulsosValidos(avulsosDaPeca(piece), agora))
    .map(Number)
    .sort((a, b) => a - b);
}

/** O que a tela guarda de uma mudança em curso: a imagem de antes, o começo e a pilha do "Desfazer". */
export interface VistaDaMudanca {
  path: string | null;
  desde: string;
  pilha: string;
}

/**
 * A vista de uma mudança quando a tela vê a marca (achado 6 do Lote 64, 24/11/2026):
 * null = a mesma mudança que a tela já acompanha (nada muda); senão, a vista de um pedido
 * novo. A marca é renovada antes de cada imagem (o `desde` muda), também depois de a
 * imagem nova estar gravada (a arte e o fundo limpo): a tela lia isso como pedido novo,
 * guardava a imagem NOVA como a de antes e no fim dizia "não entrou". A mudança é a mesma
 * enquanto o `inicio` da marca for o mesmo (marca sem ele: enquanto ela não some). A
 * imagem de antes vem da marca (`antes`, gravada no começo); sem ela, a do slide agora.
 */
export function vistaDaMarca(
  vista: VistaDaMudanca | undefined,
  marca: AvulsoDoInteiro,
  slide: SlideComInteiro | null | undefined,
  pilha: () => string,
): VistaDaMudanca | null {
  const inicio = marca.inicio ?? null;
  if (vista && (inicio === null || vista.desde === inicio)) return null;
  return {
    path: marca.antes !== undefined ? marca.antes : caminhoDaImagem(slide),
    desde: inicio ?? marca.desde,
    pilha: pilha(),
  };
}

/**
 * Como terminou a mudança de um slide, quando a marca some. `antes`: a imagem
 * do slide e o começo da marca (o `desde`), guardados quando a tela viu a marca.
 * - 'atualizado': a imagem nova entrou e vale para o slide de agora;
 * - 'aviso': o servidor gravou o porquê (a mudança não entrou ou o slide seguiu
 *   com o desenho de antes) e o aviso fixo do slide diz;
 * - 'nao_entrou': nada foi gravado (a função caiu): a tela diz que não entrou.
 */
export type DesfechoDaMudanca = "atualizado" | "aviso" | "nao_entrou";

export function desfechoDaMudanca(
  antes: { path: string | null; desde: string },
  slide: SlideComInteiro | null | undefined,
): DesfechoDaMudanca {
  const agora = caminhoDaImagem(slide);
  if (agora && agora !== antes.path) return slideComoImagem(slide) ? "atualizado" : "aviso";
  const desde = Date.parse(antes.desde);
  const depoisDoPedido = (iso: string | undefined) => {
    const quando = Date.parse(iso ?? "");
    return Number.isFinite(quando) && (!Number.isFinite(desde) || quando >= desde);
  };
  if (depoisDoPedido(edicaoQueNaoEntrou(slide)?.em)) return "aviso";
  if (depoisDoPedido(reservaDoInteiro(slide)?.em)) return "aviso";
  return "nao_entrou";
}

/**
 * O próximo passo depois que a imagem nova do slide entra. O "Desfazer" só é
 * citado quando a pilha do slide andou entre o começo e o fim da mudança: o slide
 * sem imagem que vale (reserva ou imagem velha), refeito a partir do original,
 * não empilha nada, e o "Desfazer" dele não voltaria a esta mudança.
 */
export function proximoDoSlideAtualizado(pilhaAndou: boolean): string {
  return pilhaAndou
    ? "Próximo: confira o slide antes de aprovar. “Desfazer” volta ao de antes."
    : "Próximo: confira o slide antes de aprovar.";
}

/**
 * O aviso curto da mudança que não entrou num slide que não está na tela (o
 * aviso fixo fica no próprio slide). `numero`: o número do slide, a partir de 1.
 */
export function naoEntrouForaDaTela(numero: number): { titulo: string; descricao: string } {
  return {
    titulo: `Slide ${numero}: a mudança não entrou`,
    descricao: `Abra o slide ${numero} e peça de novo em “O que mudar neste slide”.`,
  };
}

/**
 * O slide que é imagem na rodada "Todos os slides", depois que a marca some: null
 * quando ele mudou; senão, o motivo de ter ficado como estava, para a linha "ficou
 * de fora". Só o porquê gravado depois do pedido (`desde`, o começo da marca).
 * Mudou quando:
 * - a pilha do "Desfazer" andou (toda mudança na imagem que vale empilha o slide de antes);
 * - ou a imagem do slide é outra e vale (`caminhoAntes`: a imagem de antes do
 *   pedido, caminhoDaImagem): o slide sem imagem que vale é refeito a partir do
 *   original sem empilhar nada.
 */
export function mudancaNaRodada(entrada: {
  pilhaAntes: string;
  pilhaDepois: string;
  slide: SlideComInteiro | null | undefined;
  /** a imagem do slide antes do pedido (null: sem imagem); sem o campo, só a pilha conta */
  caminhoAntes?: string | null;
  desde?: string | null;
  demorou?: boolean;
}): string | null {
  if (entrada.pilhaAntes !== entrada.pilhaDepois) return null;
  if (entrada.caminhoAntes !== undefined) {
    const agora = caminhoDaImagem(entrada.slide);
    if (agora && agora !== entrada.caminhoAntes && slideComoImagem(entrada.slide)) return null;
  }
  if (entrada.demorou) return "a imagem nova está demorando; confira o slide daqui a pouco";
  const desde = Date.parse(entrada.desde ?? "");
  const recente = (registro: { detalhe: string; em: string } | null) => {
    if (!registro) return null;
    const em = Date.parse(registro.em);
    return !Number.isFinite(desde) || (Number.isFinite(em) && em >= desde)
      ? registro.detalhe
      : null;
  };
  const detalhe =
    recente(edicaoQueNaoEntrou(entrada.slide)) ?? recente(reservaDoInteiro(entrada.slide));
  return detalhe
    ? `a mudança não entrou (${detalhe.trim().replace(/[.:;,\s]+$/, "")})`
    : "a mudança não entrou";
}

/**
 * "Todos os slides" com um slide que é imagem: a rodada espera a marca daquele
 * slide sumir antes de pedir o próximo (a imagem nova leva de 2 a 4 minutos, com a arte).
 * Lê a peça do cache a cada `passoMs` e pede a peça de novo a cada
 * `releituraMs`. Sem ver a marca nenhuma vez, espera `semMarcaMs` antes de
 * concluir (a releitura pode não ter chegado). Puro: o relógio e a espera vêm de
 * fora.
 */
export async function esperarMudancaDoSlide(entrada: {
  /** a marca da mudança ainda vale, na peça lida agora */
  emCurso: () => boolean;
  /** pede a peça de novo ao servidor */
  invalidar: () => void;
  agora?: () => number;
  esperar?: (ms: number) => Promise<void>;
  prazoMs?: number;
  passoMs?: number;
  releituraMs?: number;
  semMarcaMs?: number;
}): Promise<"terminou" | "demorou"> {
  const agora = entrada.agora ?? Date.now;
  const esperar =
    entrada.esperar ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // o processo da imagem, da arte e do fundo limpo vive até 400 s: 7 min cobre (R5)
  const prazo = entrada.prazoMs ?? 7 * 60_000;
  const passo = entrada.passoMs ?? 2_000;
  const releitura = entrada.releituraMs ?? 15_000;
  const semMarca = entrada.semMarcaMs ?? 20_000;
  const inicio = agora();
  let relida = inicio;
  let vista = false;
  for (;;) {
    if (entrada.emCurso()) vista = true;
    else if (vista || agora() - inicio >= semMarca) return "terminou";
    if (agora() - inicio >= prazo) return "demorou";
    await esperar(passo);
    if (agora() - relida >= releitura) {
      entrada.invalidar();
      relida = agora();
    }
  }
}

// ---------------------------------------------------------------------------
// A peça inteira em cadeia (lote 3 de docs/slide-inteiro-plano.md): todos os
// slides de modelo criados como imagem, um por vez, no servidor. O andamento fica
// em adapted_content.inteiro_job (supabase/functions/_shared/slide-inteiro-job.ts)
// e chega pelo Realtime da peça. A tela lê, continua sozinha o que parou (com a
// peça aberta) e começa sozinha o que não começou no Criar.
// ---------------------------------------------------------------------------

/** O job da peça inteira guardado na peça, conferido (null quando não há ou é lixo). */
export function inteiroJobDaPeca(
  piece: { adapted_content?: unknown } | null | undefined,
): InteiroJob | null {
  const adapted = piece?.adapted_content as { inteiro_job?: unknown } | null | undefined;
  return lerInteiroJob(adapted?.inteiro_job);
}

/**
 * Por que os slides não começaram como imagem no Criar (a saga grava o código em
 * adapted_content.inteiro_nao_comecou; a frase é fixa por código). Só enquanto a
 * peça não tem criação nenhuma: depois que ela começa, vale o andamento.
 */
export function naoComecouDaPeca(
  piece: { adapted_content?: unknown } | null | undefined,
): NaoComecou | null {
  const adapted = piece?.adapted_content as
    | { inteiro_nao_comecou?: unknown; inteiro_job?: unknown }
    | null
    | undefined;
  if (lerInteiroJob(adapted?.inteiro_job)) return null;
  return lerNaoComecou(adapted?.inteiro_nao_comecou);
}

/** Quanto a tela espera a criação dos slides começar depois que a peça nasce. */
export const ESPERA_DO_COMECO_MS = 30_000;

/**
 * Em que pé está a criação dos slides como imagem de uma peça, para o Criar:
 * - 'criando': a cadeia anda;
 * - 'comecando': peça de modelo que acabou de nascer, com a IA de imagem que
 *   cria, ainda sem andamento, sem o motivo de não ter começado e sem fotos nem
 *   desenho em camadas (a saga está pedindo). No máximo ESPERA_DO_COMECO_MS
 *   desde que a peça nasceu: depois disso a tela não promete mais nada;
 * - null: nada a esperar.
 * Nos dois primeiros, o Aprovar espera.
 */
export function faseDosSlidesComoImagem(
  piece:
    | {
        created_at?: string;
        reference_model_id?: string | null;
        adapted_content?: unknown;
      }
    | null
    | undefined,
  { capaz, agora = Date.now() }: { capaz: boolean; agora?: number },
): "criando" | "comecando" | null {
  if (!piece) return null;
  const job = inteiroJobDaPeca(piece);
  if (job) return inteiroRodando(job, agora) ? "criando" : null;
  if (!capaz || !piece.reference_model_id || naoComecouDaPeca(piece)) return null;
  const adapted = piece.adapted_content as
    | { camadas_job?: unknown; slide_images_job?: unknown }
    | null
    | undefined;
  // a saga já seguiu pelo caminho de antes
  if (adapted?.camadas_job || adapted?.slide_images_job) return null;
  const nasceu = Date.parse(piece.created_at ?? "");
  if (!Number.isFinite(nasceu)) return null;
  // relógio do navegador um pouco atrás do servidor ainda conta como "acabou de nascer"
  return Math.abs(agora - nasceu) < ESPERA_DO_COMECO_MS ? "comecando" : null;
}

/**
 * A criação que não começou no Criar começa sozinha com a peça aberta? Só com o
 * motivo que passa (não 'sem_originais') e a IA de imagem que cria.
 */
export function comecoSozinho(
  registro: Pick<NaoComecou, "motivo"> | null | undefined,
  { capaz }: { capaz: boolean },
): boolean {
  return Boolean(registro && capaz && partidaRecomeca(registro.motivo));
}

/**
 * A frase do "não começou" na tela. Com a IA de imagem que não cria, o próximo
 * passo é Ajustes › IA (a frase do servidor promete o começo sozinho); depois de
 * uma tentativa desta tela que não deu certo, abrir a peça de novo mais tarde.
 */
export function fraseDoNaoComecouNaTela(
  registro: Pick<NaoComecou, "motivo">,
  {
    onde,
    capaz,
    admin = true,
    jaTentou = false,
  }: { onde: "criar" | "peca"; capaz: boolean; admin?: boolean; jaTentou?: boolean },
): string {
  if (!partidaRecomeca(registro.motivo)) return fraseDoNaoComecou(registro, onde);
  if (!capaz) {
    return `Os slides não começaram como imagem: a IA de imagem escolhida em Ajustes › IA não cria slides como imagem. ${
      admin
        ? `Próximo: escolha em Ajustes › IA ${IA_QUE_CRIA_O_SLIDE}; a criação começa sozinha com a peça aberta.`
        : proximoDoModeloDeImagem(false)
    }`;
  }
  if (jaTentou) {
    return "Os slides não começaram como imagem, e a criação não começou agora. Próximo: abra a peça de novo mais tarde; a criação começa sozinha.";
  }
  return fraseDoNaoComecou(registro, onde);
}

/** Quanto tempo o fim da cadeia mostra o efeito de conclusão. */
const FIM_RECENTE_MS = 90_000;
/** A parada porque a peça saiu da revisão aparece por este tempo; depois, nada a fazer. */
const PARADA_DA_PECA_MS = 10 * 60_000;
/** Sem `volta_em`, a parada por cota tenta de novo depois disto. */
const COTA_SEM_HORA_MS = 15 * 60_000;
/** A parada interna (a criação foi interrompida, o contador falhou) tenta de novo depois disto. */
const INTERNA_MS = 60_000;
/** A parada do provedor (ocupada, fora, sem crédito) tenta de novo depois disto. */
const PROVEDOR_MS = 5 * 60_000;

function terminouHa(job: InteiroJob, agora: number): number {
  const fim = Date.parse(job.ended_at ?? job.batida_em);
  return Number.isFinite(fim) ? agora - fim : Number.POSITIVE_INFINITY;
}

/** A cadeia terminou agora há pouco (para o relógio da tela continuar andando até o efeito sumir). */
export function inteirosTerminaramAgora(
  job: InteiroJob | null | undefined,
  agora: number = Date.now(),
): boolean {
  return Boolean(job && job.status === "done" && terminouHa(job, agora) < FIM_RECENTE_MS);
}

/**
 * Quando a tela continua sozinha a cadeia que parou (a peça aberta e em revisão),
 * e a chave dessa tentativa: cada chave é tentada uma vez por abertura da peça
 * (sem laço). null quando não há o que continuar sozinho.
 * - parada sem batida (a função caiu): agora;
 * - limite de imagens: quando ele volta (sem a hora, 15 minutos depois);
 * - parada interna (a criação foi interrompida, o contador): 1 minuto depois;
 * - IA de Imagem (ocupada, fora do ar, sem crédito): 5 minutos depois;
 * - modelo de imagem: só quando a IA de imagem de agora cria;
 * - peça fora da revisão, cadeia completa ou terminada: nada.
 */
export function retomadaSozinha(
  job: InteiroJob | null | undefined,
  agora: number,
  { capaz }: { capaz: boolean },
): { chave: string; quando: number } | null {
  if (!job) return null;
  const n = job.feitos.length + job.reserva.length;
  if (job.status === "running") {
    // a função caiu depois do último slide: o servidor só fecha a cadeia
    return inteiroParado(job, agora) ? { chave: `${n}:parado`, quando: agora } : null;
  }
  if (job.status !== "error" || !restantesDoInteiro(job).length) return null;
  const fim = Date.parse(job.ended_at ?? job.batida_em);
  const base = Number.isFinite(fim) ? fim : agora;
  switch (job.parada) {
    case "peca":
      return null;
    case "cota": {
      const volta = job.volta_em ? Date.parse(job.volta_em) : Number.NaN;
      return {
        chave: `${n}:cota:${job.volta_em ?? ""}`,
        quando: Number.isFinite(volta) ? volta : base + COTA_SEM_HORA_MS,
      };
    }
    case "modelo":
      return capaz ? { chave: `${n}:modelo`, quando: base } : null;
    case "provedor":
      return { chave: `${n}:provedor`, quando: base + PROVEDOR_MS };
    default:
      return { chave: `${n}:interna`, quando: base + INTERNA_MS };
  }
}

/** A hora em HH:MM no fuso do navegador. */
function horaLocal(quando: number): string {
  return new Date(quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** A chave da frase pela parada, quando o `erro` gravado não é uma frase conhecida. */
function chavePelaParada(parada: InteiroJob["parada"]): ChaveDaParada {
  switch (parada) {
    case "cota":
      return "cota";
    case "modelo":
      return "modelo";
    case "provedor":
      return "ocupada";
    case "peca":
      return "peca_mudou";
    default:
      return "interna";
  }
}

/** Depois de a tentativa sozinha desta abertura não dar certo. */
export const NAO_CONTINUOU =
  "Não continuou agora. Próximo: abra a peça de novo mais tarde; a criação continua de onde parou.";

interface OpcoesDaParada {
  agora?: number;
  admin?: boolean;
  /** a tentativa sozinha desta abertura da peça já foi feita e a cadeia continua parada */
  jaTentou?: boolean;
  /** a IA de imagem de agora cria slide como imagem */
  capaz?: boolean;
  /** a tentativa está em curso */
  retomando?: boolean;
}

/** A frase da parada e se a tela está continuando agora (Spinner e aria-busy). */
function lerParada(
  job: InteiroJob,
  {
    agora = Date.now(),
    admin = true,
    jaTentou = false,
    capaz = true,
    retomando = false,
  }: OpcoesDaParada,
): { frase: string; continuando: boolean } {
  const chave = chaveDaParada(job.erro) ?? chavePelaParada(job.parada);
  if (chave === "peca_encerrada" || chave === "peca_mudou") {
    return { frase: FRASE_DA_PARADA[chave], continuando: false };
  }
  const oQue = FRASE_DA_PARADA[chave];
  // depende da pessoa: dito sempre, mesmo depois da tentativa (a frase já manda abrir de novo)
  if (chave === "credito" && !retomando) {
    return {
      frase: `${oQue} Próximo: coloque créditos na conta do provedor e abra a peça de novo; a criação continua de onde parou.`,
      continuando: false,
    };
  }
  if (chave === "modelo" && !capaz) {
    const proximo = admin
      ? `Próximo: escolha em Ajustes › IA ${IA_QUE_CRIA_O_SLIDE}; a criação continua sozinha com a peça aberta.`
      : proximoDoModeloDeImagem(false);
    return { frase: `${oQue} ${proximo}`, continuando: false };
  }
  if (jaTentou && !retomando) return { frase: `${oQue} ${NAO_CONTINUOU}`, continuando: false };
  if (chave === "cota") {
    const retomada = retomadaSozinha(job, agora, { capaz });
    if (retomando || !retomada || agora >= retomada.quando) {
      return { frase: "O limite já voltou: continuando…", continuando: true };
    }
    return {
      frase: `${oQue} A criação continua sozinha a partir das ${horaLocal(retomada.quando)}, com a peça aberta.`,
      continuando: false,
    };
  }
  if (retomando) return { frase: `${oQue} Continuando…`, continuando: true };
  const quando = chave === "ocupada" || chave === "ia_fora" ? "em alguns minutos" : "em instantes";
  return {
    frase: `${oQue} A criação continua sozinha ${quando}, com a peça aberta.`,
    continuando: false,
  };
}

/**
 * A frase da parada na tela: o que aconteceu (FRASE_DA_PARADA, pela chave do
 * `erro` gravado, nunca o texto cru do provedor) e o próximo passo, que é da tela.
 */
export function fraseDaParada(job: InteiroJob, opcoes: OpcoesDaParada = {}): string {
  return lerParada(job, opcoes).frase;
}

/**
 * Os slides da cadeia que ainda seguem com o desenho de antes agora (os da
 * `reserva` que não viraram imagem depois, pelo campo de edição). Sem a lista de
 * slides, conta a `reserva` do job.
 */
export function desenhoDeAntesAgora(
  job: InteiroJob,
  slides?: readonly (SlideComInteiro & { index: number })[],
): number {
  if (!slides) return job.reserva.length;
  return job.reserva.filter((k) => {
    const slide = slides.find((s) => s.index === k);
    return Boolean(slide && slideAtendido(slide) && !slideComoImagem(slide));
  }).length;
}

export interface AndamentoDosInteiros {
  /**
   * andando; parado (a função caiu); parou (com motivo); pronto (acabou de
   * terminar, com o efeito); resumo (terminou com slides no desenho de antes)
   */
  estado: "andando" | "parado" | "parou" | "pronto" | "resumo";
  /** slides que já terminaram (imagem ou desenho de antes) e o total da cadeia */
  prontos: number;
  total: number;
  comoImagem: number;
  desenhoDeAntes: number;
  /** a frase do item, sempre com o próximo passo */
  texto: string;
  /** a tela está trabalhando (andando ou continuando sozinha): Spinner e aria-busy */
  trabalhando: boolean;
  /** o caminho de Ajustes › IA (link para admin; frase para os outros) */
  ajustes: boolean;
  /** o efeito de conclusão (só logo depois do fim) */
  efeito: boolean;
}

/**
 * O andamento da cadeia para a tela (null quando não há nada a mostrar):
 * - andando: "3 de 8", cada slide aparece quando fica pronto, pode sair da tela, e
 *   aprovar, exportar, publicar e as fotos esperam o fim;
 * - parado (sem batida há 4 min: a função caiu): continua sozinha;
 * - parou com motivo: o que aconteceu e o próximo passo (fraseDaParada); a parada
 *   pelo modelo, com a IA de imagem que não cria, leva a Ajustes › IA;
 * - pronto: logo depois do fim, com o efeito;
 * - resumo: depois, enquanto algum slide segue com o desenho de antes
 *   (`desenhoDeAntes`, a conta de agora: desenhoDeAntesAgora).
 */
export function andamentoDosInteiros(
  job: InteiroJob | null | undefined,
  agora: number = Date.now(),
  opcoes: Omit<OpcoesDaParada, "agora"> & {
    desenhoDeAntes?: number;
    /** onde o resumo aparece: na página da peça (o motivo está no slide) ou no Criar (está na peça) */
    onde?: "slide" | "peca";
  } = {},
): AndamentoDosInteiros | null {
  if (!job || !job.alvos.length) return null;
  const total = job.alvos.length;
  const prontos = Math.min(job.feitos.length + job.reserva.length, total);
  const base = {
    prontos,
    total,
    comoImagem: job.feitos.length,
    desenhoDeAntes: job.reserva.length,
    trabalhando: false,
    ajustes: false,
    efeito: false,
  };
  const { jaTentou = false, retomando = false, capaz = true } = opcoes;
  if (inteiroRodando(job, agora)) {
    const espera = "Aprovar, exportar, publicar e as fotos esperam o fim.";
    return {
      ...base,
      estado: "andando",
      trabalhando: true,
      texto:
        total === 1
          ? `Criando o slide como imagem. Ele aparece aqui quando ficar pronto; pode sair desta tela. ${espera}`
          : `Criando os slides como imagem · ${prontos} de ${total}. Cada slide aparece quando fica pronto; pode sair desta tela. ${espera}`,
    };
  }
  if (inteiroParado(job, agora)) {
    const continuando = retomando || !jaTentou;
    return {
      ...base,
      estado: "parado",
      trabalhando: continuando,
      texto: `A criação parou no meio · ${prontos} de ${total} prontos. ${continuando ? "Continuando…" : NAO_CONTINUOU}`,
    };
  }
  if (job.status === "error") {
    if (job.parada === "peca" && terminouHa(job, agora) > PARADA_DA_PECA_MS) return null;
    const { frase, continuando } = lerParada(job, { ...opcoes, agora });
    return {
      ...base,
      estado: "parou",
      trabalhando: continuando,
      texto: `A criação parou · ${prontos} de ${total} prontos. ${frase}`,
      ajustes: job.parada === "modelo" && !capaz,
    };
  }
  if (job.status !== "done") return null;
  const proximo = "Próximo: confira cada slide antes de aprovar.";
  const ondeEsta = opcoes.onde === "peca" ? "o motivo está na peça" : "o motivo está no slide";
  if (terminouHa(job, agora) < FIM_RECENTE_MS) {
    const { comoImagem, desenhoDeAntes } = base;
    return {
      ...base,
      estado: "pronto",
      efeito: true,
      texto: desenhoDeAntes
        ? `${comoImagem} de ${total} viraram imagem; ${desenhoDeAntes} ${desenhoDeAntes === 1 ? "segue" : "seguem"} com o desenho de antes (${ondeEsta}). ${proximo}`
        : `${comoImagem === 1 ? "O slide virou imagem" : `Os ${comoImagem} slides viraram imagem`}. ${proximo}`,
    };
  }
  // depois do efeito, o resumo fica enquanto algum slide seguir com o desenho de antes
  const aindaDeAntes = Math.min(opcoes.desenhoDeAntes ?? job.reserva.length, total);
  if (!aindaDeAntes) return null;
  return {
    ...base,
    estado: "resumo",
    comoImagem: total - aindaDeAntes,
    desenhoDeAntes: aindaDeAntes,
    texto: `${total - aindaDeAntes} de ${total} viraram imagem; ${aindaDeAntes} ${aindaDeAntes === 1 ? "segue" : "seguem"} com o desenho de antes (${ondeEsta}). ${proximo}`,
  };
}

/**
 * Onde está este slide na cadeia que anda agora: sendo criado, na fila ou fora
 * dela (null: a cadeia não anda, o slide já terminou ou não é alvo). A cadeia cria
 * até 3 slides ao mesmo tempo (`em_curso`, 24/11/2026); a de antes, um (`atual`).
 */
export function slideNaCadeia(
  job: InteiroJob | null | undefined,
  index: number,
  agora: number = Date.now(),
): "criando" | "na_fila" | null {
  if (!job || !inteiroRodando(job, agora)) return null;
  const emCurso = slidesEmCurso(job, agora);
  if (emCurso.includes(index) || (!job.em_curso && job.atual === index)) return "criando";
  return restantesDoInteiro(job).includes(index) ? "na_fila" : null;
}
