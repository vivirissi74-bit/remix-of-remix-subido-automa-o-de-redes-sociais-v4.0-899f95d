// _shared/verificar-na-peca.ts — os trechos marcados com [VERIFICAR] no que a peça
// publica (IA2, revisão de 23/11/2026). A IA põe "[VERIFICAR: 32%]" onde falta um
// dado com fonte. O publicar e o agendar recusam a peça com o marcador (409
// verificar_pendente, _shared/verificar-no-ar.ts, na frente do conteúdo); aqui
// ficam a contagem e o lugar para o aviso da página da peça, a mesma frase da
// recusa para a tela parar antes de preparar as artes, e o "Confirmei os dados"
// (edit-slide, ação confirmar_dados), que troca "[VERIFICAR: X]" por "X".
//
// Os lugares lidos são os que vão ao ar, por formato (o mesmo recorte do
// verificar-no-ar): a legenda, o texto (e o fio do X/Threads) e o texto que a arte
// de cada slide desenha. Sem imports: a tela usa o mesmo arquivo
// (src/lib/verificar-na-peca.ts).

type Json = Record<string, unknown>;

/**
 * Qualquer marcador: "[VERIFICAR]", "[VERIFICAR: …]" e também o aberto, sem o "]"
 * (a IA esqueceu ou um corte pegou o meio; o verificar-no-ar olha só a abertura),
 * em qualquer caixa. O aberto termina no próximo "[" e conta como sem dado.
 */
const MARCADOR = /\[\s*verificar\b[^\][]*\]?/gi;
/** O marcador fechado com o dado dentro: "[VERIFICAR: 32%]" → "32%". */
const COM_DADO = /\[\s*verificar\s*:\s*([^\][]*?)\s*\]/gi;
/** Uma pendência de verify_flags que é só o marcador com o dado. */
const SO_O_MARCADOR = /^\[\s*verificar\s*:\s*[^\]]*\S[^\]]*\]$/i;

const objeto = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** O dado de um marcador ("" = sem dado). */
const dadoDe = (marcador: string) => /:\s*([^\]]*?)\s*\]$/.exec(marcador)?.[1]?.trim() ?? '';

type Contador = (texto: string) => number;
const todos: Contador = (t) => t.match(MARCADOR)?.length ?? 0;
const semDado: Contador = (t) => (t.match(MARCADOR) ?? []).filter((m) => !dadoDe(m)).length;

const somar = (vs: unknown[], conta: Contador) =>
  vs.reduce<number>((soma, v) => soma + (typeof v === 'string' ? conta(v) : 0), 0);

/** Os grupos de texto que a arte de um slide desenha (o mesmo texto pode estar em mais de um). */
function gruposDaArte(unidade: unknown): unknown[][] {
  const u = objeto(unidade);
  const grafico = u.visual === 'chart' ? objeto(u.chart) : {};
  return [
    // editorial: título, parágrafos, botão do fecho e o gráfico
    [u.title, ...lista(u.paragraphs), objeto(u.cta).label, grafico.label, ...lista(grafico.bars).map((b) => objeto(b).label)],
    // peça de modelo de referência: o texto de cada bloco da planta
    Object.values(objeto(u.blocks)),
    // o texto corrido (repete os blocos, ou o título e os parágrafos)
    [u.text],
  ];
}

/** Os marcadores de um slide, sem contar em dobro o texto repetido em outro campo. */
const naArte = (unidade: unknown, conta: Contador) => Math.max(...gruposDaArte(unidade).map((g) => somar(g, conta)));

/** Um lugar da peça com marcador: o nome na tela e quantos marcadores há nele. */
export interface LugarComVerificar {
  /** "slide 2", "legenda", "texto", "quadro 3" */
  onde: string;
  quantos: number;
  /** quantos deles não têm o dado ("[VERIFICAR]" sozinho): só reescrevendo */
  semDado: number;
  /** slide ou quadro: a posição dele (1, 2…), para a tela abrir esse slide */
  numero?: number;
}

/**
 * Onde há [VERIFICAR] no que vai ao ar, por formato (o mesmo recorte do
 * verificar-no-ar). Formato desconhecido: tudo que pode ir ao ar.
 */
export function lugaresComVerificar(canal: string, adapted: unknown): LugarComVerificar[] {
  const a = objeto(adapted);
  const lugares: LugarComVerificar[] = [];
  const anotar = (onde: string, medir: (conta: Contador) => number, numero?: number) => {
    const quantos = medir(todos);
    if (quantos) lugares.push({ onde, quantos, semDado: medir(semDado), ...(numero ? { numero } : {}) });
  };
  const unidades = (valor: unknown, nome: 'slide' | 'quadro') =>
    lista(valor)
      .map((u, posicao) => ({ u, indice: Number(objeto(u).index ?? posicao) }))
      .sort((x, y) => x.indice - y.indice)
      .forEach(({ u }, posicao) => anotar(`${nome} ${posicao + 1}`, (c) => naArte(u, c), posicao + 1));
  const texto = () => anotar('texto', (c) => somar([a.text, ...lista(a.thread)], c));
  const legenda = () => anotar('legenda', (c) => somar([a.caption], c));
  switch (canal) {
    case 'linkedin_post':
    case 'facebook_post':
    case 'x_post':
    case 'threads_post':
      texto();
      break;
    case 'instagram_reel':
      legenda();
      break;
    case 'instagram_post':
      // a tela chama o card do post de slide ("O que mudar neste slide")
      anotar('slide', (c) => naArte(a.card, c), 1);
      legenda();
      break;
    case 'instagram_carousel':
      unidades(a.slides, 'slide');
      legenda();
      break;
    case 'instagram_stories':
      unidades(a.frames, 'quadro');
      break;
    default:
      unidades(a.slides, 'slide');
      unidades(a.frames, 'quadro');
      if (a.card) anotar('slide', (c) => naArte(a.card, c), 1);
      texto();
      legenda();
  }
  return lugares;
}

/** "slide 2, slide 5 e legenda" */
export function emLista(itens: string[]): string {
  return itens.length <= 1 ? (itens[0] ?? '') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

/** "no slide 2", "na legenda", "no texto" (a forma da frase da recusa do servidor). */
export const comPreposicao = (onde: string) => (onde === 'legenda' ? `na ${onde}` : `no ${onde}`);

/**
 * A frase da recusa (a mesma do verificar-no-ar): a tela para com ela antes de
 * preparar artes e PDF. null = nada a confirmar.
 */
export function recusaDoVerificar(canal: string, adapted: unknown, mode: 'now' | 'schedule'): string | null {
  const primeiro = lugaresComVerificar(canal, adapted)[0];
  if (!primeiro) return null;
  const acao = mode === 'schedule' ? 'agendar' : 'publicar';
  return `Esta peça ainda tem um dado a confirmar ${comPreposicao(primeiro.onde)}. Confirme ou tire o trecho marcado com [VERIFICAR] antes de ${acao}.`;
}

/** A recusa do servidor (409 verificar_pendente) pela frase, quando o código não chega à tela. */
export const ehRecusaDoVerificar = (mensagem: string) =>
  /marcado com \[VERIFICAR\] antes de (publicar|agendar)/i.test(mensagem);

// ── Confirmar os dados ──────────────────────────────────────────────────────

/**
 * Passa `trocar` por cada texto que vai ao ar e pelo gancho e a ideia da base,
 * devolvendo cópias. Os campos repetidos (texto corrido, blocos) passam todos: o
 * marcador sai de todos.
 */
function percorrer(adapted: unknown, core: unknown, trocar: (texto: string) => string): { adapted: Json; core: Json } {
  const t = (v: unknown) => (typeof v === 'string' ? trocar(v) : v);
  const mapa = (v: unknown) => Object.fromEntries(Object.entries(objeto(v)).map(([k, x]) => [k, t(x)]));
  const daArte = (unidade: unknown): unknown => {
    if (!unidade || typeof unidade !== 'object' || Array.isArray(unidade)) return unidade;
    const u: Json = { ...(unidade as Json) };
    if ('text' in u) u.text = t(u.text);
    if ('title' in u) u.title = t(u.title);
    if (Array.isArray(u.paragraphs)) u.paragraphs = u.paragraphs.map(t);
    if (u.cta && typeof u.cta === 'object') u.cta = { ...objeto(u.cta), label: t(objeto(u.cta).label) };
    if (u.chart && typeof u.chart === 'object') {
      const g: Json = { ...objeto(u.chart) };
      if ('label' in g) g.label = t(g.label);
      if (Array.isArray(g.bars)) g.bars = g.bars.map((b) => (b && typeof b === 'object' ? { ...objeto(b), label: t(objeto(b).label) } : b));
      u.chart = g;
    }
    if (u.blocks && typeof u.blocks === 'object') u.blocks = mapa(u.blocks);
    return u;
  };
  const a: Json = { ...objeto(adapted) };
  if ('text' in a) a.text = t(a.text);
  if (Array.isArray(a.thread)) a.thread = a.thread.map(t);
  if ('caption' in a) a.caption = t(a.caption);
  // LinkedIn: os blocos de onde o texto saiu acompanham o texto
  if (a.blocks && typeof a.blocks === 'object') a.blocks = mapa(a.blocks);
  if (Array.isArray(a.slides)) a.slides = a.slides.map(daArte);
  if (Array.isArray(a.frames)) a.frames = a.frames.map(daArte);
  if (a.card) a.card = daArte(a.card);
  const c: Json = { ...objeto(core) };
  if (c.hook && typeof c.hook === 'object') c.hook = { ...objeto(c.hook), written: t(objeto(c.hook).written) };
  if ('idea' in c) c.idea = t(c.idea);
  return { adapted: a, core: c };
}

/** Os dados que vão ficar no lugar dos marcadores (para a confirmação mostrar), sem repetir. */
export function dadosMarcados(adapted: unknown, core?: unknown): string[] {
  const dados = new Set<string>();
  percorrer(adapted, core, (texto) => {
    for (const m of texto.matchAll(MARCADOR)) {
      const dado = dadoDe(m[0]);
      if (dado) dados.add(dado);
    }
    return texto;
  });
  return [...dados];
}

/**
 * "Confirmei os dados": cada "[VERIFICAR: X]" vira "X" no texto, no fio, na
 * legenda, nos slides e quadros e no gancho e na ideia da base; o marcador sem
 * dado fica (só reescrevendo). As pendências de `verify_flags` que eram esses
 * marcadores saem ("Slide N: confira…" fica). `trocados` = quantos marcadores
 * saíram (contando os campos repetidos).
 */
export function confirmarDados(adapted: unknown, core: unknown): { adapted: Json; core: Json; trocados: number } {
  let trocados = 0;
  const r = percorrer(adapted, core, (texto) =>
    texto.replace(COM_DADO, (inteiro, dado: string) => {
      if (!dado.trim()) return inteiro;
      trocados++;
      return dado.trim();
    }));
  if (Array.isArray(r.core.verify_flags)) {
    r.core.verify_flags = r.core.verify_flags.filter((f) => !(typeof f === 'string' && SO_O_MARCADOR.test(f.trim())));
  }
  return { ...r, trocados };
}
