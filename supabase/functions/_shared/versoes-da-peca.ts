// _shared/versoes-da-peca.ts: versões de uma peça da Biblioteca (22/11/2026).
//
// Pedido do Samuel: a pessoa edita a peça pelo Claude dela ("edite a peça P-3F9A")
// e a tela mostra as versões como no vídeo. Desenho: docs/prototipos/editar-peca-claude.html.
//  - A peça viva (adapted_content) é sempre a versão EM USO: é ela que aparece,
//    exporta, aprova e publica. Nada muda no resto do app.
//  - `adapted_content.versoes` guarda a lista; cada versão que não está em uso
//    leva uma cópia do conteúdo (`conteudo`). A em uso leva `conteudo: null`,
//    porque o conteúdo dela é a própria peça (fotos que chegam depois, edição
//    pelo campo do slide, tudo continua valendo).
//  - A Original nunca muda: é a peça como estava antes da primeira edição do
//    Claude, e a cópia dela fica sempre guardada.
//  - Sair de uma versão (edição nova do Claude ou "Usar a versão N") guarda a
//    peça viva na versão que estava em uso. Se a em uso era a Original e a peça
//    mudou pela tela, nasce a versão "Com as suas mudanças": nada se perde.
// Sem imports: a tela usa o mesmo arquivo (src/lib/versoes-da-peca.ts).

export type TipoDaVersao = 'original' | 'claude' | 'pessoa';

export interface VersaoDaPeca {
  id: string;
  tipo: TipoDaVersao;
  /** o Claude animou slides nesta versão (motion design) */
  movimento?: boolean;
  /** o que mudou, numa frase */
  o_que: string;
  /** ISO */
  em: string;
  /** cópia do conteúdo; null = é a peça viva (a versão em uso) */
  conteudo: Record<string, unknown> | null;
}

export const ID_DA_ORIGINAL = 'original';
/** Original + as 9 mais novas. */
export const VERSOES_MAX = 10;

/**
 * Chaves de trabalho da peça: pedidos, lotes, desfazer e artes exportadas.
 * Não são conteúdo, não vão para a cópia e não voltam quando se usa uma versão.
 */
const CHAVES_DE_TRABALHO = new Set([
  'versoes', 'versao_em_uso', 'claude_editando',
  'slide_renders', 'pedido_claude', 'edicoes', 'edicoes_legenda',
  'camadas_pendentes', 'inteiro_avulsos', 'inteiro_nao_comecou', 'reference_model_falhou',
  // o Desfazer do "Confirmei os dados" (edit-slide, confirmar_dados): a base de antes
  'dados_confirmados',
]);

export const ehChaveDeTrabalho = (chave: string) => CHAVES_DE_TRABALHO.has(chave) || chave.endsWith('_job');

/** O conteúdo da peça, sem as chaves de trabalho. */
export function conteudoDaPeca(adapted: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(adapted ?? {})) {
    if (!ehChaveDeTrabalho(chave)) out[chave] = valor;
  }
  return out;
}

const objeto = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** A lista guardada na peça, só com o que tem o formato certo. */
export function versoesDaPeca(adapted: Record<string, unknown>): { lista: VersaoDaPeca[]; emUso: string | null } {
  const bruto = Array.isArray(adapted?.versoes) ? (adapted.versoes as unknown[]) : [];
  const lista: VersaoDaPeca[] = [];
  for (const item of bruto) {
    const v = objeto(item);
    if (!v || typeof v.id !== 'string' || !v.id) continue;
    if (v.tipo !== 'original' && v.tipo !== 'claude' && v.tipo !== 'pessoa') continue;
    lista.push({
      id: v.id,
      tipo: v.tipo,
      ...(v.movimento === true ? { movimento: true } : {}),
      o_que: typeof v.o_que === 'string' ? v.o_que : '',
      em: typeof v.em === 'string' ? v.em : '',
      conteudo: objeto(v.conteudo),
    });
  }
  const emUso = typeof adapted?.versao_em_uso === 'string' && lista.some((v) => v.id === adapted.versao_em_uso)
    ? (adapted.versao_em_uso as string)
    : null;
  return { lista, emUso };
}

/** JSON com as chaves em ordem: o jsonb do banco reordena as chaves. */
function estavel(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(estavel).join(',')}]`;
  const o = objeto(valor);
  if (o) return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${estavel(o[k])}`).join(',')}}`;
  return JSON.stringify(valor ?? null);
}

export const mesmoConteudo = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  estavel(conteudoDaPeca(a)) === estavel(conteudoDaPeca(b));

/**
 * Guarda a peça viva na versão em uso antes de sair dela. Lista vazia: nasce a
 * Original com a peça de agora. Original em uso e peça mudada pela tela: nasce
 * "Com as suas mudanças". `guardada` é o id da versão que ficou com a peça de
 * agora (o Desfazer volta a ela; não é a posição na lista: depois de "Usar a
 * versão N", a em uso pode estar no meio).
 */
function guardarAViva(
  adapted: Record<string, unknown>,
  agora: string,
  novoId: () => string,
): { lista: VersaoDaPeca[]; guardada: string } {
  const { lista, emUso } = versoesDaPeca(adapted);
  const viva = conteudoDaPeca(adapted);
  if (!lista.length) {
    return {
      lista: [{ id: ID_DA_ORIGINAL, tipo: 'original', o_que: 'Como estava antes da primeira edição do Claude', em: agora, conteudo: viva }],
      guardada: ID_DA_ORIGINAL,
    };
  }
  const atual = lista.find((v) => v.id === emUso) ?? null;
  if (!atual || (atual.tipo === 'original' && !(atual.conteudo && mesmoConteudo(atual.conteudo, viva)))) {
    // em uso perdida (lista mexida fora daqui), ou Original em uso com a peça mudada pela
    // tela: a peça viva vira uma versão para não se perder
    const nova: VersaoDaPeca = { id: novoId(), tipo: 'pessoa', o_que: 'Mudanças feitas na tela', em: agora, conteudo: viva };
    return { lista: [...lista, nova], guardada: nova.id };
  }
  if (atual.tipo === 'original') return { lista, guardada: atual.id };
  return { lista: lista.map((v) => (v.id === atual.id ? { ...v, conteudo: viva } : v)), guardada: atual.id };
}

/**
 * Original, a versão em uso e as de `manter` sempre (a que guarda a peça de
 * antes, para o Desfazer); das outras, as mais novas.
 */
function aparar(lista: VersaoDaPeca[], emUso: string, max = VERSOES_MAX, manter: string[] = []): VersaoDaPeca[] {
  const fica = (v: VersaoDaPeca) => v.tipo === 'original' || v.id === emUso || manter.includes(v.id);
  const fixas = lista.filter(fica).length;
  const outras = lista.filter((v) => !fica(v));
  const sobram = new Set(outras.slice(Math.max(0, outras.length - Math.max(0, max - fixas))).map((v) => v.id));
  return lista.filter((v) => fica(v) || sobram.has(v.id));
}

/**
 * Edição do Claude que acabou de entrar: guarda a peça de ANTES (o `adapted`
 * lido antes de mexer) e acrescenta a versão nova, que fica em uso.
 * Devolve o patch de topo para merge_piece_adapted_content.
 */
export function patchDaVersaoNova(
  antes: Record<string, unknown>,
  nova: { id: string; o_que: string; movimento?: boolean },
  agora = new Date().toISOString(),
  novoId: () => string = () => crypto.randomUUID(),
): { versoes: VersaoDaPeca[]; versao_em_uso: string } {
  const { lista, guardada } = guardarAViva(antes, agora, novoId);
  const versao: VersaoDaPeca = {
    id: nova.id, tipo: 'claude', ...(nova.movimento ? { movimento: true } : {}),
    o_que: nova.o_que.trim().slice(0, 200) || 'Editada pelo seu Claude', em: agora, conteudo: null,
  };
  return { versoes: aparar([...lista, versao], versao.id, VERSOES_MAX, [guardada]), versao_em_uso: versao.id };
}

/**
 * Ajuste à mão salvo na tela (_shared/ajuste-manual.ts): como a edição do
 * Claude, guarda a peça de ANTES e acrescenta a versão nova ("Com as suas
 * mudanças"), que fica em uso. `patch` é o patch de topo da peça;
 * `versaoAntes`, o id da versão que guarda a peça de antes do ajuste (o
 * Desfazer volta a ela; nunca sai da lista nesta gravação).
 */
export function patchDaVersaoDaPessoa(
  antes: Record<string, unknown>,
  o_que: string,
  agora = new Date().toISOString(),
  novoId: () => string = () => crypto.randomUUID(),
): { patch: { versoes: VersaoDaPeca[]; versao_em_uso: string }; versaoAntes: string } {
  const { lista, guardada } = guardarAViva(antes, agora, novoId);
  const versao: VersaoDaPeca = {
    id: novoId(), tipo: 'pessoa', o_que: o_que.trim().slice(0, 200) || 'Mudanças feitas na tela', em: agora, conteudo: null,
  };
  return {
    patch: { versoes: aparar([...lista, versao], versao.id, VERSOES_MAX, [guardada]), versao_em_uso: versao.id },
    versaoAntes: guardada,
  };
}

/**
 * "Usar a versão N": guarda a peça viva na versão em uso e põe o conteúdo da
 * escolhida na peça. Chave de conteúdo que a escolhida não tem sai (null), e o
 * desfazer por slide e as artes exportadas recomeçam. null = nada a fazer.
 */
export function patchParaUsar(
  adapted: Record<string, unknown>,
  alvoId: string,
  agora = new Date().toISOString(),
  novoId: () => string = () => crypto.randomUUID(),
): Record<string, unknown> | null {
  const { lista: antes, emUso } = versoesDaPeca(adapted);
  const alvoAntes = antes.find((v) => v.id === alvoId);
  if (!alvoAntes || alvoId === emUso || !alvoAntes.conteudo) return null;
  const { lista } = guardarAViva(adapted, agora, novoId);
  const conteudo = alvoAntes.conteudo;
  const patch: Record<string, unknown> = {};
  for (const chave of Object.keys(conteudoDaPeca(adapted))) {
    if (!(chave in conteudo)) patch[chave] = null;
  }
  Object.assign(patch, conteudo);
  patch.edicoes = null;
  patch.edicoes_legenda = null;
  patch.slide_renders = null;
  // a Original guarda a cópia para sempre; as outras, em uso, são a peça viva
  patch.versoes = aparar(lista.map((v) => (v.id === alvoId && v.tipo !== 'original' ? { ...v, conteudo: null } : v)), alvoId);
  patch.versao_em_uso = alvoId;
  return patch;
}

/** O conteúdo para mostrar uma versão na prévia (a em uso é a própria peça). */
export function conteudoParaVer(adapted: Record<string, unknown>, id: string | null): Record<string, unknown> {
  const { lista, emUso } = versoesDaPeca(adapted);
  if (!id || id === emUso) return adapted;
  const v = lista.find((x) => x.id === id);
  return v?.conteudo ? { ...v.conteudo, versoes: adapted.versoes, versao_em_uso: adapted.versao_em_uso } : adapted;
}

/** Marca na lista que a versão animou slides (o movimento chega no fim da edição). */
export function comMovimentoNaVersao(lista: VersaoDaPeca[], id: string): VersaoDaPeca[] {
  return lista.map((v) => (v.id === id ? { ...v, movimento: true } : v));
}

/** Nome da versão na lista. */
export function tituloDaVersao(v: Pick<VersaoDaPeca, 'tipo' | 'movimento'>): string {
  if (v.tipo === 'original') return 'Original';
  if (v.tipo === 'pessoa') return 'Com as suas mudanças';
  return v.movimento ? 'Com movimento' : 'Editada pelo seu Claude';
}

// ── Movimento (motion design) ───────────────────────────────────────────────
// O Claude anima slides no computador da pessoa e devolve cada um como MP4
// curto. Fica em `adapted_content.movimento.slides` (conteúdo da versão).

export interface SlideComMovimento { index: number; path: string }

export function slidesComMovimento(adapted: Record<string, unknown>): SlideComMovimento[] {
  const mov = objeto(adapted?.movimento);
  const bruto = Array.isArray(mov?.slides) ? (mov!.slides as unknown[]) : [];
  const out: SlideComMovimento[] = [];
  for (const item of bruto) {
    const s = objeto(item);
    if (s && Number.isInteger(s.index) && (s.index as number) >= 0 && typeof s.path === 'string' && s.path) {
      out.push({ index: s.index as number, path: s.path });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

// ── Claude editando ────────────────────────────────────────────────────────

/** Sem edição em 60 min depois de abrir, a tela deixa de dizer "editando". */
export const EDITANDO_MAX_MIN = 60;

export function claudeEditando(adapted: Record<string, unknown>, agora = Date.now()): { desde: string } | null {
  const marca = objeto(adapted?.claude_editando);
  const desde = typeof marca?.desde === 'string' ? marca.desde : null;
  const t = desde ? Date.parse(desde) : NaN;
  if (!desde || !Number.isFinite(t)) return null;
  return agora - t < EDITANDO_MAX_MIN * 60_000 ? { desde } : null;
}
