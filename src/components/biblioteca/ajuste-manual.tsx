// ---------------------------------------------------------------------------
// Ajustar o slide à mão (23/11/2026, fases E1 e E2). Desenho aprovado pelo
// Samuel: docs/prototipos/editar-slide-manual.html.
//
// Na página da peça, sem botão de modo (Samuel, 23/11: "o usuário clica no
// elemento e move"): clicou num elemento da prévia, ele se move.
//  - o fundo (foto, foto sangrada das camadas ou a imagem inteira) arrasta e tem zoom;
//  - os textos, as imagens e os grafismos arrastam, com guias de centro e margem;
//  - dois cliques num texto abrem a escrita no lugar;
//  - com mudança não salva, a barra traz Desfazer/Refazer, "Voltar ao original
//    deste slide", Descartar e "Salvar como versão nova".
// O que dá para mover vem do desenho de agora (data-ajuste-tipo no slide):
// editorial = fundo e textos; camadas = fundo, textos e imagens; imagem
// inteira = só corte e zoom. Sem IA e sem custo.
// ---------------------------------------------------------------------------
import {
  Check,
  Crop,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ArrowDown,
  ArrowUp,
  BringToFront,
  Eye,
  Image as ImageIcon,
  Shapes,
  Minus,
  Move,
  Plus,
  Redo2,
  RotateCcw,
  SendToBack,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { useBlocker } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst } from "@/components/ui/feedback";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import { useUsarVersao } from "@/hooks/use-editar-peca-claude";
import { useSalvarAjusteManual } from "@/hooks/use-ajuste-manual";
import {
  BLOCOS_EDITORIAIS,
  MARGEM_SEGURA,
  ZOOM_MAX,
  ZOOM_MIN,
  ajusteDoSlide,
  alcaCede,
  alvoNasCaixas,
  corpoGanhaDaAlca,
  caixaSemZoom,
  sobrepoem,
  comEnquadro,
  comFundo,
  comGrupoDeslocado,
  comGrupoNoTamanho,
  comExcluidosJuntos,
  comMostradoDeNovo,
  comOcultos,
  nomeDoExcluido,
  comOrdem,
  comTamanho,
  ocultosDeTopo,
  quemVaiJunto,
  ehGrafismoDoSvg,
  encaixarNasGuias,
  enquadroAtual,
  foraDoSlide,
  passoDentroDoSlide,
  trazerParaDentro,
  caixaDaEscrita,
  fundoAtual,
  LETRA_MIN,
  limparTexto,
  textoAtualDoSlide,
  TEXTO_MAX,
  mesmoAjuste,
  novaOrdem,
  tamanhoPreso,
  tamanhoProporcional,
  passoDoFundo,
  seletorDoAlvo,
  sobraDaFoto,
  type AcaoDeCamada,
  type AjusteManual,
  type Caixa,
  type CaixaDoAlvo,
  type MembroDoGrupo,
  type Retangulo,
  type TipoDoAjuste,
} from "@/lib/ajuste-manual";
import { humanizeError } from "@/lib/humanize-error";
import { ehRecorteDaArte } from "@/lib/inteiro";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ID_DA_ORIGINAL, VERSOES_MAX, mesmoConteudo, versoesDaPeca } from "@/lib/versoes-da-peca";

type Mapa = Record<string, AjusteManual | null>;
/** textos escritos à mão: índice do slide → id do texto → texto */
type Textos = Record<string, Record<string, string>>;
interface Estado {
  aj: Mapa;
  tx: Textos;
}

export interface Alteracoes {
  ajustes: Mapa;
  textos: Textos;
  vazio: boolean;
}

// ── estado do modo de ajuste ────────────────────────────────────────────────

export interface EditorDoAjuste {
  /** há ajuste ou texto à mão ainda não salvo */
  pendente: boolean;
  /** joga fora o que não foi salvo (o slide volta ao salvo) */
  descartar: () => void;
  /** o rascunho do slide (null = sem ajuste) */
  de: (index: number) => AjusteManual | null;
  /** os textos escritos à mão no slide (undefined = nenhum) */
  textosDe: (index: number) => Record<string, string> | undefined;
  /** o texto de agora (o escrito à mão, ou o salvo no slide, sem marcas); "" = sem dado */
  textoDe: (index: number, id: string) => string;
  /** muda o rascunho sem passo de Desfazer (no meio do gesto) */
  mudar: (index: number, ajuste: AjusteManual | null) => void;
  /** escreve textos no slide (soma aos que já tinha) */
  escrever: (index: number, textos: Record<string, string>) => void;
  /** tira os ajustes e os textos à mão do slide */
  limpar: (index: number) => void;
  /** guarda o estado de antes como um passo de Desfazer */
  passo: (antes?: Estado) => void;
  foto: () => Estado;
  /** algo mudou desde `antes`? (gesto ou zoom que não mudou nada não vira passo de Desfazer) */
  mudouDesde: (antes: Estado) => boolean;
  desfazer: () => void;
  refazer: () => void;
  podeDesfazer: boolean;
  podeRefazer: boolean;
  /** o que a pessoa mexeu e ficou diferente do salvo */
  alteracoes: () => Alteracoes;
  /** updated_at da peça quando o ajuste abriu */
  visto: string;
  ajustado: (index: number) => boolean;
  sel: string | null;
  setSel: (sel: string | null) => void;
  /** a escrita no slide está aberta: "linha" (Enter termina) ou "varias" (Ctrl+Enter) */
  escrevendo: "linha" | "varias" | null;
  setEscrevendo: (v: "linha" | "varias" | null) => void;
  /** a foto do cartão em ajuste de enquadramento (zoom e arraste dentro da moldura) */
  enquadrando: string | null;
  setEnquadrando: (id: string | null) => void;
}

export function useEditorDoAjuste(
  unidades: { index: number }[],
  atualizadaEm: string,
  /** o slide é a capa (o editorial guarda só a manchete nela) */
  capaDe: (index: number) => boolean,
): EditorDoAjuste {
  // updated_at da peça quando a primeira mudança começou (o servidor recusa se ela mudou no meio)
  const vistoRef = useRef(atualizadaEm);
  const atualizadaEmRef = useRef(atualizadaEm);
  atualizadaEmRef.current = atualizadaEm;
  // só os slides que a pessoa mexeu vão no salvar: o resto fica como está no servidor
  const tocados = useRef(new Set<string>());
  const [estado, setEstado] = useState<Estado>({ aj: {}, tx: {} });
  const [sel, setSel] = useState<string | null>(null);
  const [escrevendo, setEscrevendo] = useState<"linha" | "varias" | null>(null);
  const [enquadrando, setEnquadrando] = useState<string | null>(null);
  // escolheu outro elemento (ou nenhum): o enquadramento da foto termina
  useEffect(() => {
    if (enquadrando && sel !== enquadrando) setEnquadrando(null);
  }, [sel, enquadrando]);
  const hist = useRef<Estado[]>([]);
  const fut = useRef<Estado[]>([]);
  const [, atualizar] = useReducer((n: number) => n + 1, 0);
  const atual = useRef<Estado>(estado);
  atual.current = estado;
  const chave = JSON.stringify(unidades.map((u) => [u.index, ajusteDoSlide(u)]));
  // o ajuste salvo de cada slide (o que o rascunho compara para saber se mudou)
  const salvos = useMemo<Mapa>(
    () =>
      Object.fromEntries(
        (JSON.parse(chave) as [number, AjusteManual | null][]).map(([i, a]) => [String(i), a]),
      ),
    [chave],
  );

  const salvosRef = useRef(salvos);
  salvosRef.current = salvos;
  // o rascunho começa vazio: slide sem mudança mostra o salvo
  const descartar = useCallback(() => {
    hist.current = [];
    fut.current = [];
    tocados.current = new Set();
    atual.current = { aj: {}, tx: {} };
    setEstado(atual.current);
    setSel(null);
  }, []);
  // a primeira mudança guarda a versão da peça que a pessoa estava vendo
  const comecar = () => {
    if (!tocados.current.size && !Object.keys(atual.current.tx).length) {
      vistoRef.current = atualizadaEmRef.current;
    }
  };
  // o estado de agora já muda na hora (não só no próximo render): duas mudanças no
  // mesmo clique, ou a conferência "mudou algo?" logo depois, leem o valor novo
  const trocar = (novo: Estado) => {
    atual.current = novo;
    setEstado(novo);
  };
  const mudar = useCallback((index: number, ajuste: AjusteManual | null) => {
    comecar();
    tocados.current.add(String(index));
    const e = atual.current;
    trocar({ ...e, aj: { ...e.aj, [String(index)]: ajuste } });
  }, []);
  const escrever = useCallback((index: number, textos: Record<string, string>) => {
    comecar();
    const k = String(index);
    const e = atual.current;
    trocar({ ...e, tx: { ...e.tx, [k]: { ...(e.tx[k] ?? {}), ...textos } } });
  }, []);
  const limpar = useCallback((index: number) => {
    comecar();
    const k = String(index);
    tocados.current.add(k);
    const e = atual.current;
    const tx = { ...e.tx };
    delete tx[k];
    trocar({ aj: { ...e.aj, [k]: null }, tx });
  }, []);
  const passo = useCallback((antes?: Estado) => {
    hist.current = [...hist.current.slice(-79), antes ?? atual.current];
    fut.current = [];
    atualizar();
  }, []);
  const desfazer = useCallback(() => {
    const anterior = hist.current.at(-1);
    if (!anterior) return;
    hist.current = hist.current.slice(0, -1);
    fut.current = [...fut.current, atual.current];
    atual.current = anterior;
    setEstado(anterior);
  }, []);
  const refazer = useCallback(() => {
    const proximo = fut.current.at(-1);
    if (!proximo) return;
    fut.current = fut.current.slice(0, -1);
    hist.current = [...hist.current, atual.current];
    atual.current = proximo;
    setEstado(proximo);
  }, []);
  // o texto salvo no slide, para abrir a escrita com ele e não mandar o que não mudou
  const unidadesRef = useRef(unidades);
  unidadesRef.current = unidades;
  const capaRef = useRef(capaDe);
  capaRef.current = capaDe;
  const textoSalvo = useCallback((index: number, id: string) => {
    const u = unidadesRef.current.find((x) => x.index === index);
    return u ? textoAtualDoSlide(u as Record<string, unknown>, id, capaRef.current(index)) : "";
  }, []);
  const alteracoes = useCallback((): Alteracoes => {
    const ajustes: Mapa = {};
    for (const k of tocados.current) {
      // a mesma regra de de(): sem rascunho no slide, vale o salvo (Desfazer até o começo)
      const a = k in atual.current.aj ? (atual.current.aj[k] ?? null) : (salvos[k] ?? null);
      if (!mesmoAjuste(a, salvos[k] ?? null)) ajustes[k] = a;
    }
    const textos: Textos = {};
    for (const [k, t] of Object.entries(atual.current.tx)) {
      // texto que voltou a ser o salvo não vai
      const mudou = Object.fromEntries(
        Object.entries(t).filter(([id, v]) => limparTexto(v) !== textoSalvo(Number(k), id)),
      );
      if (Object.keys(mudou).length) textos[k] = mudou;
    }
    return { ajustes, textos, vazio: !Object.keys(ajustes).length && !Object.keys(textos).length };
  }, [salvos, textoSalvo]);

  const pendente = !alteracoes().vazio;
  const pendenteRef = useRef(pendente);
  pendenteRef.current = pendente;

  // um slide saiu ou entrou com ajuste não salvo: os números mudaram, o rascunho sai
  const indices = unidades.map((u) => u.index).join(",");
  const indicesAntes = useRef(indices);
  useEffect(() => {
    if (indices === indicesAntes.current) return;
    indicesAntes.current = indices;
    const tinha = pendenteRef.current;
    descartar();
    if (tinha) {
      toast("Os ajustes à mão saíram", {
        description: "Os slides desta peça mudaram antes de você salvar. Ajuste de novo.",
      });
    }
  }, [indices, descartar]);

  // Ctrl/Cmd+Z desfaz e Shift+Ctrl/Cmd+Z refaz enquanto ajusta (fora de campos de texto)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      if (!hist.current.length && !fut.current.length) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo?.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      if (e.shiftKey) refazer();
      else desfazer();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [desfazer, refazer]);

  return {
    pendente,
    descartar,
    // lido do estado de agora (o Desfazer de um aviso roda depois de outros renders)
    de: (index) => {
      const k = String(index);
      const aj = atual.current.aj;
      return k in aj ? (aj[k] ?? null) : (salvosRef.current[k] ?? null);
    },
    textosDe: (index) => atual.current.tx[String(index)],
    textoDe: (index, id) => atual.current.tx[String(index)]?.[id] ?? textoSalvo(index, id),
    mudar,
    escrever,
    limpar,
    passo,
    foto: () => atual.current,
    mudouDesde: (antes) => {
      const agora = atual.current;
      const de = (e: Estado, k: string) => (k in e.aj ? (e.aj[k] ?? null) : (salvos[k] ?? null));
      const chaves = new Set([...Object.keys(antes.aj), ...Object.keys(agora.aj)]);
      for (const k of chaves) if (!mesmoAjuste(de(antes, k), de(agora, k))) return true;
      return JSON.stringify(antes.tx) !== JSON.stringify(agora.tx);
    },
    desfazer,
    refazer,
    podeDesfazer: hist.current.length > 0,
    podeRefazer: fut.current.length > 0,
    alteracoes,
    visto: vistoRef.current,
    ajustado: (index) =>
      Boolean(String(index) in estado.aj ? estado.aj[String(index)] : salvos[String(index)]) ||
      Object.keys(estado.tx[String(index)] ?? {}).length > 0,
    sel,
    setSel,
    escrevendo,
    setEscrevendo,
    enquadrando,
    setEnquadrando,
  };
}

// ── o que há para mexer no slide de agora ───────────────────────────────────

interface Alvo {
  id: string;
  nome: string;
  tipo: "fundo" | "texto" | "imagem" | "grafismo";
  /** dá para escrever nele (dois cliques) */
  escreve: boolean;
}

export interface Leitura {
  tipo: TipoDoAjuste | null;
  fundoDe: string | null;
  /** data-img da imagem de fundo das camadas */
  fundoCamadas: string | null;
  /** camadas ainda montando: os alvos chegam quando o encaixe termina */
  montando: boolean;
  alvos: Alvo[];
}

const LEITURA_VAZIA: Leitura = {
  tipo: null,
  fundoDe: null,
  fundoCamadas: null,
  montando: false,
  alvos: [],
};

const elementoDo = (
  node: HTMLElement,
  leitura: Pick<Leitura, "tipo" | "fundoCamadas">,
  id: string,
) => {
  if (!leitura.tipo) return null;
  const sel = seletorDoAlvo(leitura.tipo, id, leitura.fundoCamadas);
  return sel ? node.querySelector<HTMLElement>(sel) : null;
};

const curto = (texto: string) => {
  const t = texto.replace(/\s+/g, " ").trim();
  return t.length > 22 ? `${t.slice(0, 21).trimEnd()}…` : t;
};

function lerSlide(node: HTMLElement | null): Leitura {
  if (!node) return LEITURA_VAZIA;
  const tipo = (node.dataset.ajusteTipo as TipoDoAjuste | undefined) ?? null;
  const fundoDe = node.dataset.fundoDe ?? null;
  const fundoCamadas = node.dataset.fundoImg ?? null;
  if (!tipo) return { ...LEITURA_VAZIA };
  const base = { tipo, fundoDe, fundoCamadas };
  const alvos: Alvo[] = [];
  const temFundo = Boolean(fundoDe && elementoDo(node, base, "fundo"));
  if (tipo === "inteiro") {
    if (temFundo)
      alvos.push({ id: "fundo", nome: "Imagem do slide", tipo: "fundo", escreve: false });
    return { ...base, montando: false, alvos };
  }
  if (tipo === "editorial") {
    if (temFundo) alvos.push({ id: "fundo", nome: "Foto", tipo: "fundo", escreve: false });
    for (const [id, b] of Object.entries(BLOCOS_EDITORIAIS)) {
      const el = elementoDo(node, base, id);
      // o fecho desenha a tese e o botão do seu jeito: lá o texto só se move
      if (el && (el.textContent?.trim() || b.tipo === "grafismo"))
        alvos.push({
          id,
          nome: b.nome,
          tipo: b.tipo,
          escreve: b.texto && node.dataset.closing !== "on",
        });
    }
    // ícones, setas e linhas pedidos na edição do slide
    const contagem: Record<string, number> = {};
    node.querySelectorAll(":scope > svg.via-ed-overlay > *").forEach((el, n) => {
      const tipoDoDesenho = el.querySelector("polyline")
        ? "Linha"
        : el.tagName.toLowerCase() === "g"
          ? "Ícone"
          : "Forma";
      contagem[tipoDoDesenho] = (contagem[tipoDoDesenho] ?? 0) + 1;
      alvos.push({
        id: `g:${n}`,
        nome: `${tipoDoDesenho} ${contagem[tipoDoDesenho]}`,
        tipo: "grafismo",
        escreve: false,
      });
    });
    return { ...base, montando: false, alvos };
  }
  const host = node.querySelector<HTMLElement>("[data-camadas]");
  if (!host?.hasAttribute("data-camadas-pronto")) return { ...base, montando: true, alvos };
  if (temFundo) alvos.push({ id: "fundo", nome: "Foto de fundo", tipo: "fundo", escreve: false });
  host.querySelectorAll<HTMLElement>("[data-bloco]").forEach((el) => {
    const id = el.getAttribute("data-bloco") ?? "";
    const texto = el.textContent?.trim() ?? "";
    if (texto && seletorDoAlvo(tipo, id, fundoCamadas) && !alvos.some((a) => a.id === id)) {
      alvos.push({ id, nome: `“${curto(texto)}”`, tipo: "texto", escreve: true });
    }
  });
  let n = 0;
  host.querySelectorAll<HTMLElement>("[data-img-caixa]").forEach((el) => {
    const id = `img:${el.getAttribute("data-img-caixa")}`;
    if (seletorDoAlvo(tipo, id, fundoCamadas) && !alvos.some((a) => a.id === id)) {
      alvos.push({ id, nome: `Imagem ${++n}`, tipo: "imagem", escreve: false });
    }
  });
  const contagem: Record<string, number> = {};
  host.querySelectorAll<HTMLElement>("[data-grafismo]").forEach((el) => {
    const id = `g:${el.getAttribute("data-grafismo")}`;
    const texto = el.textContent?.trim() ?? "";
    if (seletorDoAlvo(tipo, id, fundoCamadas) && !alvos.some((a) => a.id === id)) {
      // desenho solto: o SVG é ícone ou aspas; caixa sem texto é forma (selo, linha, faixa)
      const tipoDoDesenho = el.tagName.toLowerCase() === "svg" ? "Ícone" : "Forma";
      contagem[tipoDoDesenho] = (contagem[tipoDoDesenho] ?? 0) + 1;
      alvos.push({
        id,
        nome: texto ? `“${curto(texto)}”` : `${tipoDoDesenho} ${contagem[tipoDoDesenho]}`,
        tipo: "grafismo",
        escreve: false,
      });
    }
  });
  return { ...base, montando: false, alvos };
}

/** O tipo de ajuste do slide de agora (para o botão saber se abre e o que dizer). */
export function useLeituraDoSlide(
  slideRef: RefObject<HTMLDivElement | null>,
  deps: unknown[],
): Leitura {
  const [leitura, setLeitura] = useState<Leitura>(LEITURA_VAZIA);
  useLayoutEffect(() => {
    const node = slideRef.current;
    const ler = () => {
      const nova = lerSlide(slideRef.current);
      setLeitura((velha) => (JSON.stringify(velha) === JSON.stringify(nova) ? velha : nova));
    };
    ler();
    if (!node) return;
    // o desenho em camadas fica pronto depois, e a imagem inteira troca de arquivo
    const obs = new MutationObserver(ler);
    obs.observe(node, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "data-camadas-pronto",
        "data-ajuste-tipo",
        "data-fundo-de",
        "data-fundo-img",
        "data-grafismo",
      ],
    });
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return leitura;
}

/** A cor do texto é clara (texto branco sobre foto)? Para escolher o véu da escrita. */
function corClara(cor: string): boolean {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(cor);
  if (!m) return false;
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

/**
 * A caixa do alvo na tela. A foto que é a própria caixa e tem enquadramento cresce
 * com `scale` (o clip-path corta a sobra): a caixa que vale é a da moldura, senão
 * ela rouba o clique dos vizinhos e a seleção desenha uma caixa maior que a foto.
 */
function rectDoAlvo(
  node: HTMLElement,
  leitura: Pick<Leitura, "tipo" | "fundoCamadas">,
  id: string,
): Retangulo | null {
  const el = elementoDo(node, leitura, id);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (el.tagName !== "IMG" || !el.hasAttribute("data-img-quadro")) return r;
  // só o zoom do enquadramento (o CSS dele marca --aj-enquadro); o tamanho e o
  // clip-path do próprio desenho não contam
  const cs = getComputedStyle(el);
  const z = parseFloat(cs.getPropertyValue("--aj-enquadro"));
  if (!(z > 1)) return r;
  const [ox, oy] = cs.transformOrigin.split(" ").map((v) => parseFloat(v));
  const w = el.offsetWidth || 1;
  const h = el.offsetHeight || 1;
  return caixaSemZoom(r, z, (ox || 0) / w, (oy || 0) / h);
}

/** As caixas dos alvos à vista (o excluído não se pega: volta por "Mostrar de novo"). */
function caixasDosAlvos(
  node: HTMLElement,
  leitura: Leitura,
  ocultos: readonly string[] = [],
): { id: string; r: Retangulo }[] {
  const fora = new Set(ocultos);
  return leitura.alvos
    .filter((a) => a.id !== "fundo" && !fora.has(a.id))
    .map((a) => ({ id: a.id, r: rectDoAlvo(node, leitura, a.id) }))
    .filter((c): c is { id: string; r: Retangulo } => Boolean(c.r));
}

/**
 * O que está no ponto (x, y) da tela (alvoNasCaixas: o menor que contém o ponto,
 * com área de toque para o pequeno); senão, o fundo. Pela caixa, e não pelo
 * elemento de cima: o degradê das camadas e o SVG dos grafismos (sem eventos)
 * ficam por cima de tudo e roubariam o toque.
 */
function alvoNoPonto(
  node: HTMLElement,
  leitura: Leitura,
  x: number,
  y: number,
  ocultos: readonly string[] = [],
  sel: string | null = null,
): string | null {
  if (!leitura.tipo) return null;
  const achado = alvoNasCaixas(caixasDosAlvos(node, leitura, ocultos), x, y, sel);
  if (achado) return achado;
  return leitura.alvos.some((a) => a.id === "fundo") && !ocultos.includes("fundo") ? "fundo" : null;
}

// ── a camada por cima do slide: escolher, arrastar, zoom, guias ────────────

type Gesto =
  | {
      tipo: "bloco";
      id: string;
      x0: number;
      y0: number;
      slide: DOMRect;
      caixa: Caixa;
      /** o que está dentro dele e anda junto (o texto do cartão) */
      grupo: string[];
      /** o ajuste do começo do gesto: cada um anda a partir de onde estava */
      ajuste0: AjusteManual | null;
      antes: Estado;
      mexeu: boolean;
    }
  | {
      tipo: "fundo";
      x0: number;
      y0: number;
      base: { x: number; y: number; z: number };
      caixa: { w: number; h: number };
      k: { kx: number; ky: number };
      antes: Estado;
      mexeu: boolean;
    }
  | { tipo: "pinca"; d0: number; z0: number; antes: Estado; mexeu: boolean }
  | {
      /** enquadramento da foto do cartão: arraste (pinça = zoom) dentro da moldura */
      tipo: "enquadro";
      id: string;
      x0: number;
      y0: number;
      base: { x: number; y: number; z: number };
      caixa: { w: number; h: number };
      k: { kx: number; ky: number };
      d0: number;
      pinca: boolean;
      antes: Estado;
      mexeu: boolean;
    }
  | {
      /** alça do canto ou pinça no elemento escolhido */
      tipo: "tamanho";
      id: string;
      cx: number;
      cy: number;
      d0: number;
      hx0: number;
      hy0: number;
      t0: { x: number; y: number };
      base: { w: number; h: number };
      /** o centro dele em % do slide e o que está dentro e cresce junto */
      centro: { x: number; y: number };
      membros: MembroDoGrupo[];
      ajuste0: AjusteManual | null;
      /** proporção livre (Shift) vale para imagem e grafismo, não para texto */
      livreOk: boolean;
      pinca: boolean;
      antes: Estado;
      mexeu: boolean;
    };

interface Escrita {
  id: string;
  texto0: string;
  multilinha: boolean;
  /** onde a pessoa clicou (o cursor abre ali) */
  x: number;
  y: number;
  /** a caixa: largura do bloco, presa dentro do slide, crescendo só para baixo */
  caixa: ReturnType<typeof caixaDaEscrita>;
  /** a letra do bloco na tela, em px (o encaixe da caixa desce a partir dela) */
  letra: number;
  /** altura da linha ÷ letra (null = "normal") */
  linha: number | null;
  /** espaço entre letras ÷ letra (encolhe junto no encaixe) */
  espaco: number;
  estilo: CSSProperties;
}

interface Geometria {
  slide: { l: number; t: number; w: number; h: number } | null;
  sel: { l: number; t: number; w: number; h: number } | null;
}

export function CamadaDoAjuste({
  editor,
  slideRef,
  index,
  leitura,
  parado,
  unidade = "slide",
}: {
  editor: EditorDoAjuste;
  slideRef: RefObject<HTMLDivElement | null>;
  index: number;
  leitura: Leitura;
  parado: boolean;
  unidade?: string;
}) {
  const camadaRef = useRef<HTMLDivElement>(null);
  const gesto = useRef<Gesto | null>(null);
  const toques = useRef(new Map<number, { x: number; y: number }>());
  const [geo, setGeo] = useState<Geometria>({ slide: null, sel: null });
  const [guias, setGuias] = useState<{ v: number | null; h: number | null }>({ v: null, h: null });
  const ajuste = editor.de(index);
  const { sel } = editor;
  const [cursor, setCursor] = useState<"grab" | "grabbing" | "default">("default");
  const toqueSolto = useRef<{ alvo: string | null; x: number; y: number } | null>(null);

  // onde o slide e o selecionado estão, em px dentro da camada
  const medir = useCallback(() => {
    const camada = camadaRef.current;
    const node = slideRef.current;
    if (!camada || !node || !leitura.tipo) return;
    const c = camada.getBoundingClientRect();
    const s = node.getBoundingClientRect();
    const rel = (r: Retangulo) => ({
      l: r.left - c.left,
      t: r.top - c.top,
      w: r.width,
      h: r.height,
    });
    let alvo: Retangulo | null = null;
    if (sel === "fundo") {
      // a foto do miolo tem moldura própria; o resto cobre o slide
      const fig =
        leitura.tipo === "editorial" ? node.querySelector(":scope > .mid > figure.media") : null;
      alvo = (fig ?? node).getBoundingClientRect();
    } else if (sel) {
      alvo = rectDoAlvo(node, leitura, sel);
    }
    const nova = { slide: rel(s), sel: alvo ? rel(alvo) : null };
    setGeo((velha) => (JSON.stringify(velha) === JSON.stringify(nova) ? velha : nova));
  }, [slideRef, leitura, sel]);

  useLayoutEffect(() => {
    medir();
  });
  useEffect(() => {
    const node = slideRef.current;
    if (!node) return;
    const obs = new ResizeObserver(medir);
    obs.observe(node);
    window.addEventListener("scroll", medir, true);
    return () => {
      obs.disconnect();
      window.removeEventListener("scroll", medir, true);
    };
  }, [slideRef, medir]);

  // entrou no enquadramento pelo botão (que some): o foco vem para o slide, senão
  // Esc, setas, + e − não chegam
  useEffect(() => {
    const camada = camadaRef.current;
    if (!editor.enquadrando || !camada) return;
    const ativo = document.activeElement;
    if (ativo && (camada.contains(ativo) || ativo.closest("[data-testid='enquadrando']"))) return;
    camada.focus({ preventScroll: true });
  }, [editor.enquadrando]);

  const fundoDe = leitura.fundoDe;
  const zoom = useCallback(
    (z: number) => {
      if (!fundoDe) return;
      const f = fundoAtual(editor.de(index), fundoDe);
      editor.mudar(index, comFundo(editor.de(index), { ...f, z }, fundoDe));
    },
    [editor, fundoDe, index],
  );

  // tocar fora do slide e da barra solta a escolha (no celular, a página volta a rolar)
  useEffect(() => {
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Element | null;
      if (!alvo || camadaRef.current?.contains(alvo) || alvo.closest("[data-barra-do-ajuste]"))
        return;
      if (editor.sel) editor.setSel(null);
    };
    document.addEventListener("pointerdown", fora, true);
    return () => document.removeEventListener("pointerdown", fora, true);
  }, [editor]);

  // rodinha do mouse: zoom do fundo (precisa de ouvinte não passivo)
  const rodaAntes = useRef<Estado | null>(null);
  const rodaFim = useRef<number>(0);
  useEffect(() => {
    const camada = camadaRef.current;
    if (!camada) return;
    const roda = (e: WheelEvent) => {
      // a rodinha rola a página; com Ctrl (ou a pinça do trackpad, que chega com Ctrl), zoom
      if (parado || !(e.ctrlKey || e.metaKey)) return;
      const enq = editor.enquadrando;
      if (!enq && (sel !== "fundo" || !fundoDe)) return;
      e.preventDefault();
      if (!rodaAntes.current) rodaAntes.current = editor.foto();
      const fator = e.deltaY < 0 ? 1.05 : 1 / 1.05;
      if (enq) {
        const q = enquadroNaTela(slideRef.current, editor.de(index), enq);
        editor.mudar(
          index,
          comEnquadroNaTela(slideRef.current, editor.de(index), enq, { ...q, z: q.z * fator }),
        );
      } else if (fundoDe) {
        zoom(fundoAtual(editor.de(index), fundoDe).z * fator);
      }
      window.clearTimeout(rodaFim.current);
      rodaFim.current = window.setTimeout(() => {
        if (rodaAntes.current && editor.mudouDesde(rodaAntes.current))
          editor.passo(rodaAntes.current);
        rodaAntes.current = null;
      }, 350);
    };
    camada.addEventListener("wheel", roda, { passive: false });
    return () => camada.removeEventListener("wheel", roda);
  }, [editor, fundoDe, index, parado, sel, zoom]);

  const comecarFundo = (x: number, y: number, antes: Estado) => {
    const node = slideRef.current;
    if (!node || !leitura.tipo || !fundoDe) return;
    const img = elementoDo(node, leitura, "fundo") as HTMLImageElement | null;
    if (!img) return;
    const base = fundoAtual(editor.de(index), fundoDe);
    const r = img.getBoundingClientRect();
    const caixa = { w: r.width / base.z, h: r.height / base.z };
    const k = sobraDaFoto({ w: img.naturalWidth, h: img.naturalHeight }, caixa);
    gesto.current = { tipo: "fundo", x0: x, y0: y, base, caixa, k, antes, mexeu: false };
  };

  const comecarEnquadro = (
    id: string,
    x: number,
    y: number,
    pinca: boolean,
    a?: { x: number; y: number },
    b?: { x: number; y: number },
  ) => {
    const img = imgDoCartao(slideRef.current, id);
    if (!img) return;
    const base = enquadroNaTela(slideRef.current, editor.de(index), id);
    const r = img.getBoundingClientRect();
    const caixa = { w: r.width / base.z, h: r.height / base.z };
    gesto.current = {
      tipo: "enquadro",
      id,
      x0: x,
      y0: y,
      base,
      caixa,
      k: sobraDaFoto({ w: img.naturalWidth, h: img.naturalHeight }, caixa),
      d0: pinca && a && b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 1,
      pinca,
      antes: gesto.current?.antes ?? editor.foto(),
      mexeu: false,
    };
  };

  // ── escrever no texto: dois cliques (ou dois toques) abrem a edição ali mesmo ──
  const ultimoToque = useRef<{ id: string | null; t: number; x: number; y: number } | null>(null);
  const [escrita, setEscrita] = useState<Escrita | null>(null);
  const escritaRef = useRef<HTMLDivElement>(null);
  // a edição termina uma vez só (Esc tira a caixa, e o blur da saída não pode guardar)
  const escritaFechada = useRef(true);
  // o texto original escondido atrás da caixa (volta a aparecer ao terminar ou ao sair)
  const escondido = useRef<HTMLElement | null>(null);
  // a camada sai da tela no meio da escrita (a IA ou a foto começou a trabalhar): fecha sem guardar
  useEffect(
    () => () => {
      if (escondido.current) escondido.current.style.visibility = "";
      escondido.current = null;
      editor.setEscrevendo(null);
    },
    // só ao desmontar
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const abertaEm = useRef(0);

  const iniciarEscrita = (id: string, x: number, y: number) => {
    const node = slideRef.current;
    const camada = camadaRef.current;
    const el = node ? elementoDo(node, leitura, id) : null;
    if (!node || !camada || !el) return;
    const r = el.getBoundingClientRect();
    const c = camada.getBoundingClientRect();
    const sl = node.getBoundingClientRect();
    const cs = getComputedStyle(el);
    // a escala do slide na tela (a prévia reduz; as camadas reduzem de novo o desenho de 1080)
    const k = r.width / (el.offsetWidth || r.width || 1);
    const px = (v: string) => (v.endsWith("px") ? `${parseFloat(v) * k}px` : v);
    // Enter termina; só o corpo (um parágrafo por linha) e o texto que já tem quebra quebram linha
    const multilinha =
      id === "corpo" || (editor.textoDe(index, id) || el.innerText.trim()).includes("\n");
    el.style.visibility = "hidden";
    escondido.current = el;
    escritaFechada.current = false;
    abertaEm.current = Date.now();
    gesto.current = null;
    editor.setSel(id);
    editor.setEscrevendo(multilinha ? "varias" : "linha");
    setEscrita({
      id,
      // o texto guardado (sem a caixa alta do desenho); sem ele, o que está na tela
      texto0: editor.textoDe(index, id) || limparTexto(el.innerText),
      multilinha,
      x,
      y,
      caixa: caixaDaEscrita(
        { l: r.left - c.left, t: r.top - c.top, w: r.width, h: r.height },
        { l: sl.left - c.left, t: sl.top - c.top, w: sl.width, h: sl.height },
      ),
      letra: parseFloat(cs.fontSize) * k,
      linha: cs.lineHeight.endsWith("px")
        ? parseFloat(cs.lineHeight) / Math.max(1, parseFloat(cs.fontSize))
        : null,
      espaco: cs.letterSpacing.endsWith("px")
        ? parseFloat(cs.letterSpacing) / Math.max(1, parseFloat(cs.fontSize))
        : 0,
      estilo: {
        fontFamily: cs.fontFamily,
        fontWeight: cs.fontWeight,
        fontStyle: cs.fontStyle,
        // véu atrás da escrita: o que cresce para baixo não se mistura com o texto de baixo
        backgroundColor: corClara(cs.color)
          ? "rgba(10, 31, 59, 0.88)"
          : "rgba(255, 255, 255, 0.94)",
        color: cs.color,
        textAlign: cs.textAlign as CSSProperties["textAlign"],
        textTransform: cs.textTransform as CSSProperties["textTransform"],
        textShadow: cs.textShadow,
        // quebra linha como o bloco, sempre: a caixa nunca cresce para o lado
        whiteSpace: "pre-wrap",
      },
    });
  };

  // texto que passa da altura até a borda do slide: a letra diminui (até LETRA_MIN);
  // se ainda não couber, a caixa rola por dentro. Nunca vaza.
  const encaixarEscrita = useCallback(() => {
    const div = escritaRef.current;
    if (!escrita || !div) return;
    let f = escrita.letra;
    const aplicar = () => {
      div.style.fontSize = `${f}px`;
      div.style.lineHeight = escrita.linha ? `${f * escrita.linha}px` : "normal";
      div.style.letterSpacing = `${f * escrita.espaco}px`;
    };
    aplicar();
    while (div.scrollHeight > div.clientHeight + 1 && f > escrita.letra * LETRA_MIN) {
      f = Math.max(escrita.letra * LETRA_MIN, f * 0.94);
      aplicar();
    }
  }, [escrita]);

  // a caixa de escrita abre com o texto e o cursor onde a pessoa clicou
  useLayoutEffect(() => {
    const div = escritaRef.current;
    if (!escrita || !div) return;
    div.innerText = escrita.texto0;
    encaixarEscrita();
    div.focus({ preventScroll: true });
    const doc = document as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const range = document.createRange();
    const pos = doc.caretPositionFromPoint?.(escrita.x, escrita.y);
    const r2 = pos ? null : doc.caretRangeFromPoint?.(escrita.x, escrita.y);
    const no = pos?.offsetNode ?? r2?.startContainer;
    if (no && div.contains(no)) range.setStart(no, pos?.offset ?? r2?.startOffset ?? 0);
    else {
      range.selectNodeContents(div);
      range.collapse(false);
    }
    range.collapse(true);
    const selecao = window.getSelection();
    selecao?.removeAllRanges();
    selecao?.addRange(range);
    // abre só uma vez por edição
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escrita?.id, escrita?.texto0]);

  const terminarEscrita = (guardar: boolean) => {
    const atual = escrita;
    const div = escritaRef.current;
    const node = slideRef.current;
    if (!atual || escritaFechada.current) return;
    escritaFechada.current = true;
    editor.setEscrevendo(null);
    setEscrita(null);
    const el = node ? elementoDo(node, leitura, atual.id) : null;
    if (el) el.style.visibility = "";
    if (escondido.current) escondido.current.style.visibility = "";
    escondido.current = null;
    camadaRef.current?.focus({ preventScroll: true });
    if (!guardar || !div || !node) return;
    const texto = limparTexto(div.innerText);
    if (!texto) {
      toast.error("O texto não pode ficar vazio", {
        description:
          "Ele voltou como estava. Para tirar o texto, peça em “O que mudar neste slide”.",
      });
      return;
    }
    if (texto === atual.texto0) return;
    if (texto.length > TEXTO_MAX) {
      toast.error(`O texto passou de ${TEXTO_MAX} letras`, {
        description: "Ele voltou como estava. Escreva de novo, mais curto.",
      });
      return;
    }
    const novos: Record<string, string> = { [atual.id]: texto };
    editor.passo();
    editor.escrever(index, novos);
  };

  /** Começa a mudar o tamanho (alça em (px, py), ou pinça com os dois dedos a e b). */
  const comecarTamanho = (
    id: string,
    px: number,
    py: number,
    pinca: boolean,
    a?: { x: number; y: number },
    b?: { x: number; y: number },
  ) => {
    const node = slideRef.current;
    const el = node ? elementoDo(node, leitura, id) : null;
    const m = tamanhoNoSlide(editor, index, leitura, node, id);
    if (!el || !m) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const d0 = pinca && a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Math.hypot(px - cx, py - cy);
    const c = node ? caixaNoSlide(node, leitura, id) : null;
    gesto.current = {
      tipo: "tamanho",
      id,
      cx,
      cy,
      d0: d0 || 1,
      hx0: Math.max(1, Math.abs(px - cx)),
      hy0: Math.max(1, Math.abs(py - cy)),
      t0: m.t0,
      base: m.base,
      centro: c ? { x: c.l + c.w / 2, y: c.t + c.h / 2 } : { x: 50, y: 50 },
      membros: grupoDoAlvo(node, leitura, id),
      ajuste0: editor.de(index),
      livreOk: leitura.alvos.find((x) => x.id === id)?.tipo !== "texto",
      pinca,
      antes: gesto.current?.antes ?? editor.foto(),
      mexeu: false,
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const node = slideRef.current;
    if (parado || !node || e.button > 0) return;
    if (escrita) return;
    camadaRef.current?.setPointerCapture(e.pointerId);
    toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // enquadrando a foto do cartão: dentro da moldura, arrasta e pinça a imagem; fora, sai
    const enq = editor.enquadrando;
    if (enq) {
      // a moldura sem o zoom (a foto que é a própria caixa cresce com o enquadramento)
      const m = rectDoAlvo(node, leitura, enq);
      const moldura = m && { ...m, right: m.left + m.width, bottom: m.top + m.height };
      if (toques.current.size === 2) {
        const [a, b] = [...toques.current.values()];
        comecarEnquadro(enq, (a.x + b.x) / 2, (a.y + b.y) / 2, true, a, b);
        return;
      }
      const dentro =
        moldura &&
        e.clientX >= moldura.left &&
        e.clientX <= moldura.right &&
        e.clientY >= moldura.top &&
        e.clientY <= moldura.bottom;
      if (dentro) {
        if (e.pointerType === "mouse") setCursor("grabbing");
        comecarEnquadro(enq, e.clientX, e.clientY, false);
        return;
      }
      editor.setEnquadrando(null);
    }
    // dois dedos num elemento escolhido: pinça muda o tamanho dele
    if (
      toques.current.size === 2 &&
      sel &&
      editor.enquadrando !== sel &&
      podeTamanho(leitura, sel, slideRef.current, ajuste)
    ) {
      const [a, b] = [...toques.current.values()];
      comecarTamanho(sel, (a.x + b.x) / 2, (a.y + b.y) / 2, true, a, b);
      return;
    }
    // dois dedos na foto do cartão que não muda de tamanho (enquadrada, sem moldura):
    // a pinça não pula para o zoom do fundo nem troca a escolha
    if (toques.current.size === 2 && sel && temEnquadro(leitura, sel)) {
      // o arrasto do primeiro dedo termina aqui (senão a foto pula para o segundo dedo)
      const g = gesto.current;
      if (g?.mexeu && editor.mudouDesde(g.antes)) editor.passo(g.antes);
      gesto.current = null;
      toqueSolto.current = null;
      setGuias({ v: null, h: null });
      const motivo = motivoSemEnquadro(node, sel, ajuste);
      if (motivo) toast("Esta foto não muda de zoom aqui", { description: motivo });
      else
        toast("Para o zoom desta foto, toque duas vezes nela", {
          description: "Assim a pinça muda o zoom da foto dentro da moldura.",
        });
      return;
    }
    // dois dedos: pinça, zoom do fundo
    if (
      toques.current.size === 2 &&
      fundoDe &&
      leitura.alvos.some((a) => a.id === "fundo") &&
      !ajuste?.ocultos?.includes("fundo")
    ) {
      const [a, b] = [...toques.current.values()];
      gesto.current = {
        tipo: "pinca",
        d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        z0: fundoAtual(editor.de(index), fundoDe).z,
        antes: gesto.current?.antes ?? editor.foto(),
        mexeu: gesto.current?.mexeu ?? false,
      };
      editor.setSel("fundo");
      return;
    }
    if (toques.current.size > 1) return;
    const alvo = alvoNoPonto(node, leitura, e.clientX, e.clientY, ajuste?.ocultos, sel);
    // segundo toque no mesmo lugar, logo depois: escrever (texto) ou explicar (imagem inteira)
    const antes0 = ultimoToque.current;
    const agora = Date.now();
    ultimoToque.current = { id: alvo, t: agora, x: e.clientX, y: e.clientY };
    if (
      antes0 &&
      antes0.id === alvo &&
      agora - antes0.t < 400 &&
      Math.hypot(e.clientX - antes0.x, e.clientY - antes0.y) < 14
    ) {
      ultimoToque.current = null;
      const a = leitura.alvos.find((x) => x.id === alvo);
      if (a && temEnquadro(leitura, a.id)) {
        const motivo = motivoSemEnquadro(node, a.id, ajuste);
        if (motivo) {
          // dois cliques que não fazem nada deixam a pessoa sem saber por quê
          toast("O enquadramento desta foto está desligado", { description: motivo });
        } else {
          e.preventDefault();
          toques.current.delete(e.pointerId);
          editor.setSel(a.id);
          editor.setEnquadrando(a.id);
          return;
        }
      }
      if (a?.escreve) {
        // sem isto, o mousedown que vem depois devolve o foco à camada e a escrita fecha
        e.preventDefault();
        toques.current.delete(e.pointerId);
        iniciarEscrita(a.id, e.clientX, e.clientY);
        return;
      }
      if (leitura.tipo === "inteiro") {
        toast("Este slide é uma imagem só", {
          description:
            "O texto está desenhado nela. Para mudar um texto, use “O que mudar neste slide”.",
        });
      }
    }
    // toque sem nada escolhido: pode ser a página rolando; escolhe só ao soltar sem mexer
    if (e.pointerType === "touch" && !sel) {
      toqueSolto.current = { alvo, x: e.clientX, y: e.clientY };
      gesto.current = null;
      return;
    }
    // toque de novo no que já está escolhido, sem arrastar, solta a escolha (a página volta a rolar)
    toqueSolto.current =
      e.pointerType === "touch" && alvo === sel ? { alvo: null, x: e.clientX, y: e.clientY } : null;
    editor.setSel(alvo);
    if (!alvo) {
      gesto.current = null;
      return;
    }
    if (e.pointerType === "mouse") setCursor("grabbing");
    const antes = editor.foto();
    if (alvo === "fundo") {
      comecarFundo(e.clientX, e.clientY, antes);
      return;
    }
    const r = rectDoAlvo(node, leitura, alvo);
    if (!r) return;
    const s = node.getBoundingClientRect();
    gesto.current = {
      tipo: "bloco",
      id: alvo,
      x0: e.clientX,
      y0: e.clientY,
      slide: s,
      caixa: {
        l: ((r.left - s.left) / s.width) * 100,
        t: ((r.top - s.top) / s.height) * 100,
        w: (r.width / s.width) * 100,
        h: (r.height / s.height) * 100,
      },
      grupo: grupoDoAlvo(node, leitura, alvo).map((m) => m.id),
      ajuste0: editor.de(index),
      antes,
      mexeu: false,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    // sem gesto: o cursor diz o que dá para pegar
    if (!gesto.current && e.pointerType === "mouse" && slideRef.current) {
      const alvo = alvoNoPonto(slideRef.current, leitura, e.clientX, e.clientY, ajuste?.ocultos);
      const novo = alvo ? "grab" : "default";
      if (novo !== cursor && cursor !== "grabbing") setCursor(novo);
    }
    if (toques.current.has(e.pointerId))
      toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesto.current;
    if (!g || parado) return;
    if (g.tipo === "tamanho") {
      let novo: { x: number; y: number };
      if (g.pinca) {
        if (toques.current.size < 2) return;
        const [a, b] = [...toques.current.values()];
        novo = tamanhoProporcional(Math.hypot(a.x - b.x, a.y - b.y) / g.d0, g.t0, g.base);
      } else if (e.shiftKey && g.livreOk) {
        novo = tamanhoPreso(
          {
            x: (g.t0.x * Math.abs(e.clientX - g.cx)) / g.hx0,
            y: (g.t0.y * Math.abs(e.clientY - g.cy)) / g.hy0,
          },
          g.base,
        );
      } else {
        novo = tamanhoProporcional(
          Math.hypot(e.clientX - g.cx, e.clientY - g.cy) / g.d0,
          g.t0,
          g.base,
        );
      }
      g.mexeu = true;
      editor.mudar(index, comTamanhoDoGrupo(editor.de(index), g, novo));
      return;
    }
    if (g.tipo === "enquadro") {
      g.mexeu = true;
      if (g.pinca) {
        if (toques.current.size < 2) return;
        const [a, b] = [...toques.current.values()];
        const z = (g.base.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0;
        editor.mudar(
          index,
          comEnquadroNaTela(slideRef.current, editor.de(index), g.id, {
            ...enquadroNaTela(slideRef.current, editor.de(index), g.id),
            z,
          }),
        );
        return;
      }
      const x = g.base.x + passoDoFundo(e.clientX - g.x0, g.caixa.w, g.base.z, g.k.kx);
      const y = g.base.y + passoDoFundo(e.clientY - g.y0, g.caixa.h, g.base.z, g.k.ky);
      editor.mudar(
        index,
        comEnquadroNaTela(slideRef.current, editor.de(index), g.id, { x, y, z: g.base.z }),
      );
      return;
    }
    if (g.tipo === "pinca") {
      if (toques.current.size < 2) return;
      const [a, b] = [...toques.current.values()];
      g.mexeu = true;
      zoom((g.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0);
      return;
    }
    const dxPx = e.clientX - g.x0;
    const dyPx = e.clientY - g.y0;
    if (!g.mexeu && Math.abs(dxPx) + Math.abs(dyPx) < 2) return;
    g.mexeu = true;
    if (g.tipo === "fundo") {
      if (!fundoDe) return;
      const x = g.base.x + passoDoFundo(dxPx, g.caixa.w, g.base.z, g.k.kx);
      const y = g.base.y + passoDoFundo(dyPx, g.caixa.h, g.base.z, g.k.ky);
      editor.mudar(index, comFundo(editor.de(index), { x, y, z: g.base.z }, fundoDe));
      return;
    }
    const res = encaixarNasGuias(
      g.caixa,
      (dxPx / g.slide.width) * 100,
      (dyPx / g.slide.height) * 100,
    );
    // o texto e os elementos de dentro andam o mesmo tanto (o cartão não desmonta)
    editor.mudar(
      index,
      comGrupoDeslocado(
        editor.de(index),
        [g.id, ...g.grupo],
        res.l - g.caixa.l,
        res.t - g.caixa.t,
        g.ajuste0,
      ),
    );
    setGuias({ v: res.guiaV, h: res.guiaH });
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    toques.current.delete(e.pointerId);
    if (e.pointerType === "mouse") setCursor("grab");
    const solto = toqueSolto.current;
    toqueSolto.current = null;
    if (
      solto &&
      e.type === "pointerup" &&
      Math.hypot(e.clientX - solto.x, e.clientY - solto.y) < 10 &&
      !gesto.current?.mexeu
    ) {
      editor.setSel(solto.alvo);
      gesto.current = null;
      return;
    }
    const g = gesto.current;
    if (!g) return;
    // pinça no elemento: soltou um dedo, o tamanho fica (guarda o passo quando soltar o outro)
    if ((g.tipo === "tamanho" || g.tipo === "enquadro") && g.pinca && toques.current.size === 1) {
      return;
    }
    // saiu um dos dois dedos: o outro continua arrastando o fundo
    if (g.tipo === "pinca" && toques.current.size === 1) {
      const [p] = [...toques.current.values()];
      const { antes } = g;
      comecarFundo(p.x, p.y, antes);
      if (gesto.current) gesto.current.mexeu = true;
      return;
    }
    if (toques.current.size) return;
    if (g.mexeu && editor.mudouDesde(g.antes)) editor.passo(g.antes);
    // arrastou a foto do cartão sem zoom: ela já preenche a moldura e não anda
    else if (
      g.tipo === "enquadro" &&
      !g.pinca &&
      Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 8
    ) {
      avisarSemSobra("moldura", g.base.z > 1 ? "borda" : "sobra");
    }
    gesto.current = null;
    setGuias({ v: null, h: null });
  };

  // teclado: setas movem o selecionado (Shift anda mais); Esc solta
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // as teclas da caixa de escrita são dela
    if (parado || e.target !== camadaRef.current) return;
    if (e.key === "Enter" && sel && leitura.alvos.find((a) => a.id === sel)?.escreve) {
      e.preventDefault();
      const node = slideRef.current;
      const r = node ? elementoDo(node, leitura, sel)?.getBoundingClientRect() : null;
      if (r) iniciarEscrita(sel, r.right - 1, r.bottom - 1);
      return;
    }
    if (editor.enquadrando) {
      const enq = editor.enquadrando;
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        editor.setEnquadrando(null);
        return;
      }
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const sx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        const sy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
        const r = moverEnquadro(editor, index, slideRef.current, enq, { sx, sy }, e.shiftKey);
        if (r !== "ok") avisarSemSobra("moldura", r);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && ["+", "=", "-", "_"].includes(e.key)) {
        e.preventDefault();
        const z =
          enquadroNaTela(slideRef.current, editor.de(index), enq).z +
          (e.key === "+" || e.key === "=" ? 0.1 : -0.1);
        moverEnquadro(editor, index, slideRef.current, enq, { z });
        return;
      }
    }
    if (e.key === "Escape") {
      editor.setSel(null);
      return;
    }
    // sem mouse: Tab passa pelos elementos do slide (no último, segue para fora)
    const visiveis = leitura.alvos.filter((a) => !ajuste?.ocultos?.includes(a.id));
    if (e.key === "Tab" && visiveis.length) {
      const i = visiveis.findIndex((a) => a.id === sel);
      const prox = e.shiftKey ? (i < 0 ? visiveis.length - 1 : i - 1) : i + 1;
      if (prox >= 0 && prox < visiveis.length) {
        e.preventDefault();
        editor.setSel(visiveis[prox].id);
      } else editor.setSel(null);
      return;
    }
    // Ctrl+] / Ctrl+[ : uma camada para frente / para trás; com Shift, topo / fundo
    if ((e.ctrlKey || e.metaKey) && sel && ["]", "[", "}", "{"].includes(e.key)) {
      // pela tecla escrita (e não pela posição): vale no teclado brasileiro também
      e.preventDefault();
      const acao: AcaoDeCamada =
        e.key === "]" || e.key === "}"
          ? e.shiftKey || e.key === "}"
            ? "topo"
            : "frente"
          : e.shiftKey || e.key === "{"
            ? "fundo"
            : "tras";
      const nome = leitura.alvos.find((a) => a.id === sel)?.nome ?? "Elemento";
      const r = moverCamada(editor, index, leitura, slideRef.current, sel, acao);
      if (r === "mudou") avisarCamada(editor, nome, acao);
      else if (r === "nada") avisarNadaEncosta(nome, acao);
      else if (posicaoNaPilha(slideRef.current, leitura, ajuste?.ocultos, sel).n > 1) {
        avisarLimiteDeCamada(nome, acao);
      }
      return;
    }
    // + e − aumentam e diminuem o escolhido (a foto de fundo: o zoom)
    if (
      sel &&
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_")
    ) {
      e.preventDefault();
      const maior = e.key === "+" || e.key === "=";
      if (sel === "fundo") {
        if (fundoDe) {
          const antes = editor.foto();
          zoom(fundoAtual(editor.de(index), fundoDe).z + (maior ? 0.1 : -0.1));
          // no limite (100% ou 300%) nada muda: sem passo vazio no Desfazer
          if (editor.mudouDesde(antes)) editor.passo(antes);
        }
      } else mudarTamanho(editor, index, leitura, slideRef.current, sel, maior ? 1.1 : 1 / 1.1);
      return;
    }
    // Delete (ou Backspace) exclui o escolhido
    if ((e.key === "Delete" || e.key === "Backspace") && sel) {
      e.preventDefault();
      excluirDoSlide(editor, index, leitura, sel, unidade, slideRef.current);
      return;
    }
    if (!sel || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    const sx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const sy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    const r = moverUmPasso(editor, index, leitura, slideRef.current, sel, sx, sy, e.shiftKey);
    if (r !== "ok") avisarSemSobra("slide", r);
  };

  const nomeSel = leitura.alvos.find((a) => a.id === sel)?.nome
    ? `${leitura.alvos.find((a) => a.id === sel)!.nome}${
        sel && editor.enquadrando === sel
          ? ` · enquadrando ${Math.round(enquadroNaTela(slideRef.current, ajuste, sel).z * 100)}%`
          : ""
      }`
    : undefined;
  const s = geo.slide;

  return (
    <div
      ref={camadaRef}
      className="absolute inset-0 z-10 cursor-default outline-none select-none focus-visible:shadow-[var(--via-shadow-focus)]"
      // no celular, sem nada escolhido a página rola por cima do slide; com algo escolhido, o dedo move
      style={{ touchAction: sel ? "none" : "pan-y", cursor: cursor }}
      role="application"
      aria-roledescription="slide que se mexe à mão"
      aria-label="Slide. Clique num elemento e arraste para mover; dois cliques num texto para escrever. Pelo teclado: Tab escolhe o elemento, as setas movem e Enter escreve no texto."
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      data-testid="camada-do-ajuste"
    >
      <span className="sr-only" aria-live="polite">
        {nomeSel ? `${nomeSel} escolhido` : ""}
      </span>
      {s && leitura.tipo && leitura.tipo !== "inteiro" ? (
        // margem segura: as guias da borda
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[4px] border border-dashed border-white/70 mix-blend-difference"
          style={{
            left: s.l + (s.w * MARGEM_SEGURA) / 100,
            top: s.t + (s.h * MARGEM_SEGURA) / 100,
            width: (s.w * (100 - 2 * MARGEM_SEGURA)) / 100,
            height: (s.h * (100 - 2 * MARGEM_SEGURA)) / 100,
          }}
        />
      ) : null}
      {s && guias.v !== null ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute w-px bg-white shadow-[0_0_0_1px_var(--via-navy-60)]"
          style={{ left: s.l + (s.w * guias.v) / 100, top: s.t, height: s.h }}
        />
      ) : null}
      {s && guias.h !== null ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-px bg-white shadow-[0_0_0_1px_var(--via-navy-60)]"
          style={{ top: s.t + (s.h * guias.h) / 100, left: s.l, width: s.w }}
        />
      ) : null}
      {escrita ? (
        <div
          ref={escritaRef}
          role="textbox"
          aria-multiline={escrita.multilinha}
          aria-label={
            escrita.multilinha
              ? "Texto do slide. Ctrl+Enter para terminar, Esc para cancelar."
              : "Texto do slide. Enter para terminar, Esc para cancelar."
          }
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          spellCheck
          className="absolute z-20 cursor-text outline-none select-text"
          style={{
            ...escrita.estilo,
            left: escrita.caixa.l,
            top: escrita.caixa.t,
            width: escrita.caixa.w,
            minHeight: escrita.caixa.minAltura,
            maxHeight: escrita.caixa.alturaMax,
            overflowY: "auto",
            boxSizing: "border-box",
            boxShadow: "0 0 0 1px var(--via-navy), 0 0 0 3px rgba(255,255,255,0.85)",
            borderRadius: 3,
            overflowWrap: "anywhere",
          }}
          onInput={encaixarEscrita}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={(e) => {
            // o foco voltou à camada logo ao abrir (clique duplo): fica na escrita
            if (e.relatedTarget === camadaRef.current && Date.now() - abertaEm.current < 500) {
              escritaRef.current?.focus({ preventScroll: true });
              return;
            }
            terminarEscrita(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              terminarEscrita(false);
            } else if (e.key === "Enter" && (!escrita.multilinha || e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              terminarEscrita(true);
            }
          }}
          data-testid="escrita-no-slide"
        />
      ) : null}
      {geo.sel &&
      !escrita &&
      sel &&
      editor.enquadrando !== sel &&
      podeTamanho(leitura, sel, slideRef.current, ajuste) &&
      !parado
        ? // alças dos cantos: arrastar aumenta ou diminui (Shift: proporção livre em imagem e grafismo)
          (
            [
              [0, 0, "nwse-resize"],
              [1, 0, "nesw-resize"],
              [0, 1, "nesw-resize"],
              [1, 1, "nwse-resize"],
            ] as const
          ).map(([ix, iy, cur]) => (
            <span
              key={`${ix}${iy}`}
              aria-hidden="true"
              data-alca=""
              className="absolute z-20 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
              style={{
                left: geo.sel!.l - 3 + ix * (geo.sel!.w + 6),
                top: geo.sel!.t - 3 + iy * (geo.sel!.h + 6),
                cursor: cur,
                touchAction: "none",
              }}
              onPointerDown={(e) => {
                if (e.button > 0) return;
                // a alça encosta nas aspas e nos ícones pequenos do canto: o clique neles
                // escolhe o elemento (segue para a camada), não muda o tamanho do escolhido
                const node = slideRef.current;
                // e no elemento pequeno (aspas de 20 px), o corpo dele é para arrastar
                const corpo = node ? rectDoAlvo(node, leitura, sel) : null;
                if (
                  node &&
                  ((corpo && corpoGanhaDaAlca(corpo, e.clientX, e.clientY)) ||
                    alcaCede(
                      caixasDosAlvos(node, leitura, ajuste?.ocultos),
                      sel,
                      e.clientX,
                      e.clientY,
                    ))
                ) {
                  return;
                }
                e.stopPropagation();
                e.preventDefault();
                camadaRef.current?.setPointerCapture(e.pointerId);
                toques.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                gesto.current = null;
                comecarTamanho(sel, e.clientX, e.clientY, false);
              }}
            >
              <span className="size-3 rounded-[3px] border border-[var(--via-navy)] bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.85)]" />
            </span>
          ))
        : null}
      {geo.sel && !escrita ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[3px] border border-[var(--via-navy)] shadow-[0_0_0_1px_rgba(255,255,255,0.85)]"
          style={{
            left: geo.sel.l - (sel === "fundo" ? 0 : 3),
            top: geo.sel.t - (sel === "fundo" ? 0 : 3),
            width: geo.sel.w + (sel === "fundo" ? 0 : 6),
            height: geo.sel.h + (sel === "fundo" ? 0 : 6),
          }}
        >
          {nomeSel ? (
            <span
              className={cn(
                "absolute left-1 rounded-md bg-[var(--via-navy)] px-1.5 text-[0.8125rem] font-medium leading-5 whitespace-nowrap text-white",
                sel === "fundo" ? "top-1" : "-top-6",
              )}
            >
              {nomeSel}
              {sel === "fundo" && fundoDe
                ? ` · ${Math.round(fundoAtual(ajuste, fundoDe).z * 100)}%`
                : ""}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ── um passo: as setas da tela e as do teclado ──────────────────────────────

/**
 * Move o escolhido um passo (Shift ou `grande`: um passo maior). O fundo anda no
 * sentido da seta, e não anda no eixo em que a foto não sobra (do tamanho certo e
 * sem zoom). Devolve false quando nada andou.
 */
function moverUmPasso(
  editor: EditorDoAjuste,
  index: number,
  leitura: Leitura,
  node: HTMLElement | null,
  sel: string,
  sx: number,
  sy: number,
  grande: boolean,
): "ok" | "sobra" | "borda" {
  const ajuste = editor.de(index);
  if (sel === "fundo") {
    const fundoDe = leitura.fundoDe;
    if (!fundoDe) return "ok";
    const f = fundoAtual(ajuste, fundoDe);
    const img = node ? (elementoDo(node, leitura, "fundo") as HTMLImageElement | null) : null;
    let k = { kx: 2, ky: 2 };
    if (img?.naturalWidth) {
      const r = img.getBoundingClientRect();
      k = sobraDaFoto(
        { w: img.naturalWidth, h: img.naturalHeight },
        { w: r.width / f.z, h: r.height / f.z },
      );
    }
    const dx = f.z * k.kx - 1 > 0.001 ? sx : 0;
    const dy = f.z * k.ky - 1 > 0.001 ? sy : 0;
    if (!dx && !dy) return "sobra";
    const p = grande ? 8 : 2;
    const novo = comFundo(ajuste, { x: f.x - dx * p, y: f.y - dy * p, z: f.z }, fundoDe);
    if (mesmoAjuste(novo, ajuste)) return "borda";
    editor.passo();
    editor.mudar(index, novo);
    return "ok";
  }
  const p = grande ? 2 : 0.5;
  // a mesma trava do arrasto: o bloco não sai do slide
  const caixa = node ? caixaNoSlide(node, leitura, sel) : null;
  const passo = caixa ? passoDentroDoSlide(caixa, sx * p, sy * p) : { dx: sx * p, dy: sy * p };
  if (Math.abs(passo.dx) < 0.001 && Math.abs(passo.dy) < 0.001) return "ok";
  editor.passo();
  // o que está dentro do elemento anda junto
  const grupo = grupoDoAlvo(node, leitura, sel).map((m) => m.id);
  editor.mudar(index, comGrupoDeslocado(ajuste, [sel, ...grupo], passo.dx, passo.dy));
  return "ok";
}

/** A caixa do elemento em % do slide (null se não está na tela). */
function caixaNoSlide(node: HTMLElement, leitura: Leitura, id: string): Caixa | null {
  const r = rectDoAlvo(node, leitura, id);
  if (!r) return null;
  const s = node.getBoundingClientRect();
  if (!s.width || !s.height) return null;
  return {
    l: ((r.left - s.left) / s.width) * 100,
    t: ((r.top - s.top) / s.height) * 100,
    w: (r.width / s.width) * 100,
    h: (r.height / s.height) * 100,
  };
}

/**
 * O que está dentro do elemento e anda, cresce e sai junto com ele (quemVaiJunto): só
 * no desenho em camadas (o cartão recortado da arte, o cartão do desenho) e pelas caixas
 * de agora, com os excluídos também (voltam no lugar certo). Cada um com o centro em %.
 */
function grupoDoAlvo(node: HTMLElement | null, leitura: Leitura, id: string): MembroDoGrupo[] {
  if (!node || leitura.tipo !== "camadas" || id === "fundo") return [];
  const caixas: CaixaDoAlvo[] = [];
  for (const a of leitura.alvos) {
    if (a.id === "fundo") continue;
    const caixa = caixaNoSlide(node, leitura, a.id);
    if (caixa && caixa.w > 0 && caixa.h > 0)
      caixas.push({ id: a.id, caixa, texto: a.tipo === "texto" });
  }
  const grupo = new Set(quemVaiJunto(id, caixas));
  return caixas
    .filter((c) => grupo.has(c.id))
    .map((c) => ({
      id: c.id,
      cx: c.caixa.l + c.caixa.w / 2,
      cy: c.caixa.t + c.caixa.h / 2,
      texto: c.texto,
    }));
}

/** O tamanho novo do elemento, com o que está dentro dele crescendo junto. */
function comTamanhoDoGrupo(
  ajuste: AjusteManual | null,
  g: {
    id: string;
    t0: { x: number; y: number };
    centro: { x: number; y: number };
    membros: MembroDoGrupo[];
    ajuste0: AjusteManual | null;
  },
  novo: { x: number; y: number },
): AjusteManual {
  if (!g.membros.length) return comTamanho(ajuste, g.id, novo);
  return comGrupoNoTamanho(
    ajuste,
    g.ajuste0,
    { id: g.id, cx: g.centro.x, cy: g.centro.y, t0: g.t0 },
    novo,
    g.membros,
  );
}

// ── camadas: trazer para frente, mandar para trás ───────────────────────────

/** Dá para mudar a camada? O fundo fica sempre atrás; o SVG dos ícones editoriais não tem camada. */
const temCamada = (leitura: Leitura, id: string) =>
  id !== "fundo" && leitura.tipo !== "inteiro" && !ehGrafismoDoSvg(leitura.tipo ?? "editorial", id);

const zDe = (el: Element | null) => {
  const z = el ? parseInt(getComputedStyle(el).zIndex, 10) : NaN;
  return Number.isFinite(z) ? z : 0;
};

/** O z-index vale no elemento: posicionado, ou item de flex/grid. */
const zValeEm = (el: HTMLElement) => {
  if (getComputedStyle(el).position !== "static") return true;
  const pai = el.parentElement;
  return Boolean(pai && /flex|grid/.test(getComputedStyle(pai).display));
};

/**
 * Os elementos que se reordenam com `id`, de trás para a frente, e o piso. Só os
 * irmãos dele (o mesmo contexto de camadas), só os que ficam acima do que o
 * desenho põe entre o fundo e o resto (o degradê), e só onde o z-index vale.
 * null = este elemento não muda de camada aqui (fica atrás do degradê, ou o
 * desenho não deixa).
 */
function pilhaDoSlide(
  node: HTMLElement,
  leitura: Leitura,
  ocultos: readonly string[] = [],
  id?: string,
): { pilha: string[]; piso: number } | null {
  const alvoEl = id ? elementoDo(node, leitura, id) : null;
  if (id && (!alvoEl || !zValeEm(alvoEl))) return null;
  const pai = alvoEl?.parentElement ?? null;
  const ids = new Map<Element, string>();
  // todo alvo (o excluído também) não conta no piso: só o que o desenho põe ali
  const deAlvo = new Set(
    leitura.alvos
      .map((a) => elementoDo(node, leitura, a.id))
      .filter((el): el is HTMLElement => Boolean(el)),
  );
  for (const a of leitura.alvos) {
    if (!temCamada(leitura, a.id) || ocultos.includes(a.id)) continue;
    const el = elementoDo(node, leitura, a.id);
    if (el && (!pai || el.parentElement === pai) && zValeEm(el)) ids.set(el, a.id);
  }
  // piso: o maior z do que não se move ali (degradê, moldura) e do fundo
  let piso = 0;
  // sem fundo nem nada fixo ali, ninguém fica preso: as fotos na camada 0 também mudam
  let temPiso = false;
  const fundo = leitura.alvos.some((a) => a.id === "fundo")
    ? elementoDo(node, leitura, "fundo")
    : null;
  if (fundo) {
    piso = Math.max(piso, zDe(fundo));
    temPiso = true;
  }
  if (pai) {
    for (const irmao of [...pai.children]) {
      // o irmão estático não fica na frente de ninguém posicionado: não prende
      if (
        !deAlvo.has(irmao as HTMLElement) &&
        !irmao.contains(fundo ?? null) &&
        zValeEm(irmao as HTMLElement)
      ) {
        piso = Math.max(piso, zDe(irmao));
        temPiso = true;
      }
    }
  }
  // o que está no piso ou abaixo (atrás do degradê) fica onde está
  const itens = [...ids.entries()]
    .map(([el, x]) => ({ el, id: x }))
    .filter((x) => !temPiso || zDe(x.el) > piso || (pai === null && zDe(x.el) >= piso));
  if (id && !itens.some((x) => x.id === id)) return null;
  itens.sort((a, b) => {
    const dz = zDe(a.el) - zDe(b.el);
    if (dz) return dz;
    // camada igual: o que vem depois no desenho fica na frente
    return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  return { pilha: itens.map((x) => x.id), piso };
}

/** O aviso depois de mudar a camada (com Desfazer: é barato e volta atrás). */
function avisarCamada(editor: EditorDoAjuste, nome: string, acao: AcaoDeCamada) {
  const texto =
    acao === "frente"
      ? `${nome}: uma camada para frente`
      : acao === "tras"
        ? `${nome}: uma camada para trás`
        : acao === "topo"
          ? `${nome} foi para a frente de tudo`
          : `${nome} foi para trás de tudo (a foto de fundo continua atrás)`;
  toast(texto, { action: { label: "Desfazer", onClick: editor.desfazer } });
}

/** Nada encosta no elemento daquele lado: trocar com quem não encosta não mudaria a tela. */
const avisarNadaEncosta = (nome: string, acao: AcaoDeCamada) =>
  toast(
    acao === "frente"
      ? `Nada na frente de ${nome} encosta nele`
      : `Nada atrás de ${nome} encosta nele`,
    { description: "Ele já aparece assim. Mova-o para cima de outro elemento e tente de novo." },
  );

const avisarLimiteDeCamada = (nome: string, acao: AcaoDeCamada) =>
  toast(
    acao === "frente" || acao === "topo"
      ? `${nome} já está na frente de tudo`
      : `${nome} já está atrás de tudo`,
  );

// ── tamanho: alças, pinça, + e − ────────────────────────────────────────────

/** O tamanho na tela: "120%", ou "150% × 80%" quando a proporção ficou livre. */
const tamanhoNaTela = (t: { x: number; y: number } | undefined) => {
  const x = Math.round((t?.x ?? 1) * 100);
  const y = Math.round((t?.y ?? 1) * 100);
  return x === y ? `${x}%` : `${x}% × ${y}%`;
};

/**
 * Dá para mudar o tamanho? Tudo menos o fundo (que tem zoom), a imagem inteira e
 * o que o desenho já gira ou desloca com transform (ícone editorial, bloco
 * centrado com translate): crescer em volta do centro o faria pular de lugar.
 */
const temTamanho = (leitura: Leitura, id: string, node?: HTMLElement | null) => {
  if (
    id === "fundo" ||
    leitura.tipo === "inteiro" ||
    ehGrafismoDoSvg(leitura.tipo ?? "editorial", id)
  ) {
    return false;
  }
  const el = node ? elementoDo(node, leitura, id) : null;
  return !el || getComputedStyle(el).transform === "none";
};

/** Tamanho liberado agora (a foto sem moldura com enquadramento não muda de tamanho). */
const podeTamanho = (
  leitura: Leitura,
  id: string,
  node: HTMLElement | null,
  ajuste: AjusteManual | null | undefined,
) => temTamanho(leitura, id, node) && !tamanhoTravadoPeloEnquadro(node, id, ajuste);

// ── enquadramento da foto do cartão ─────────────────────────────────────────

/**
 * A foto do cartão (imagem das camadas que não é o fundo) tem enquadramento. O
 * elemento recortado da arte (slide criado como imagem) não: ele já é a arte vista
 * pela moldura, e se move, muda de tamanho, troca de camada e sai como as outras.
 */
const temEnquadro = (leitura: Leitura, id: string) =>
  leitura.tipo === "camadas" && id.startsWith("img:") && !ehRecorteDaArte(id.slice(4));

const imgDoCartao = (node: HTMLElement | null, id: string) =>
  node?.querySelector<HTMLImageElement>(
    `[data-camadas-pronto] img[data-img-quadro="${id.slice(4)}"]`,
  ) ?? null;

/** O arquivo da foto do cartão de agora (o enquadramento vale só na foto em que foi feito). */
function arquivoDoCartao(node: HTMLElement | null, id: string): string | null {
  const base = imgDoCartao(node, id)?.getAttribute("data-img");
  if (!node || !base) return null;
  try {
    const m = JSON.parse(node.dataset.arquivosImg ?? "{}") as Record<string, unknown>;
    return typeof m[base] === "string" ? m[base] : null;
  } catch {
    return null;
  }
}

/** O enquadramento que vale na foto de agora (feito em outra foto: centro, sem zoom). */
const enquadroNaTela = (node: HTMLElement | null, ajuste: AjusteManual | null, id: string) =>
  enquadroAtual(ajuste, id, arquivoDoCartao(node, id));

/** O ajuste com o enquadramento novo, marcado com a foto em que foi feito. */
const comEnquadroNaTela = (
  node: HTMLElement | null,
  ajuste: AjusteManual | null,
  id: string,
  e: { x: number; y: number; z: number },
) => comEnquadro(ajuste, id, e, arquivoDoCartao(node, id));

/**
 * A foto é a própria caixa (sem moldura em volta): o enquadramento e o tamanho
 * usam a mesma imagem, então um desliga o outro.
 */
const fotoSemMoldura = (node: HTMLElement | null, id: string) =>
  Boolean(imgDoCartao(node, id)?.hasAttribute("data-img-caixa"));

const tamanhoTravadoPeloEnquadro = (
  node: HTMLElement | null,
  id: string,
  ajuste: AjusteManual | null | undefined,
) => {
  const e = enquadroNaTela(node, ajuste ?? null, id);
  return (e.z > 1 || e.x !== 50 || e.y !== 50) && fotoSemMoldura(node, id);
};

const enquadroTravadoPeloTamanho = (
  node: HTMLElement | null,
  id: string,
  ajuste: AjusteManual | null | undefined,
) => Boolean(ajuste?.tamanhos?.[id]) && fotoSemMoldura(node, id);

/**
 * Por que o enquadramento desta foto está desligado agora (null = não está). Dito
 * na tela, ao lado dos controles, e no aviso dos dois cliques.
 */
function motivoSemEnquadro(
  node: HTMLElement | null,
  id: string,
  ajuste: AjusteManual | null | undefined,
): string | null {
  if (imgDoCartao(node, id)?.hasAttribute("data-img-contorno"))
    return "Esta foto tem borda ou sombra no contorno, que o zoom cortaria: ela não tem enquadramento.";
  if (enquadroTravadoPeloTamanho(node, id, ajuste))
    return "Esta foto não tem moldura e já mudou de tamanho: volte o tamanho a 100% para ajustar o enquadramento.";
  return null;
}

/** Por que o tamanho desta foto está desligado agora (null = não está). */
const motivoSemTamanho = (
  node: HTMLElement | null,
  id: string,
  ajuste: AjusteManual | null | undefined,
) =>
  tamanhoTravadoPeloEnquadro(node, id, ajuste)
    ? "Esta foto não tem moldura e está enquadrada: para mudar o tamanho, volte o enquadramento ao centro com 100% de zoom."
    : null;

/** Arrasta o enquadramento um passo (setas) ou muda o zoom dele. */
function moverEnquadro(
  editor: EditorDoAjuste,
  index: number,
  node: HTMLElement | null,
  id: string,
  mudanca: { sx?: number; sy?: number; z?: number },
  grande = false,
): "ok" | "sobra" | "borda" {
  const ajuste = editor.de(index);
  const e = enquadroNaTela(node, ajuste, id);
  const img = imgDoCartao(node, id);
  let k = { kx: 2, ky: 2 };
  if (img?.naturalWidth) {
    const r = img.getBoundingClientRect();
    k = sobraDaFoto(
      { w: img.naturalWidth, h: img.naturalHeight },
      { w: r.width / e.z, h: r.height / e.z },
    );
  }
  const z = mudanca.z ?? e.z;
  const p = grande ? 8 : 2;
  const sx = mudanca.sx && z * k.kx - 1 > 0.001 ? mudanca.sx : 0;
  const sy = mudanca.sy && z * k.ky - 1 > 0.001 ? mudanca.sy : 0;
  if (mudanca.z === undefined && !sx && !sy) return "sobra";
  const novo = comEnquadroNaTela(node, ajuste, id, { x: e.x - sx * p, y: e.y - sy * p, z });
  // no limite (borda, 100% ou 300%) a foto não muda na tela: sem passo vazio no Desfazer
  // (compara o que se vê, não o arquivo guardado junto)
  const depois = enquadroNaTela(node, novo, id);
  if (
    Math.abs(depois.x - e.x) < 0.01 &&
    Math.abs(depois.y - e.y) < 0.01 &&
    Math.abs(depois.z - e.z) < 0.001
  )
    return "borda";
  editor.passo();
  editor.mudar(index, novo);
  return "ok";
}

/** O tamanho de agora e o tamanho sem escala (em % do slide) do elemento. */
function tamanhoNoSlide(
  editor: EditorDoAjuste,
  index: number,
  leitura: Leitura,
  node: HTMLElement | null,
  id: string,
): { t0: { x: number; y: number }; base: { w: number; h: number } } | null {
  const caixa = node ? caixaNoSlide(node, leitura, id) : null;
  if (!caixa || !node) return null;
  const t0 = editor.de(index)?.tamanhos?.[id] ?? { x: 1, y: 1 };
  // texto: a largura das linhas, não a da coluna (o título do editorial ocupa a coluna toda)
  let w = caixa.w;
  const el = elementoDo(node, leitura, id);
  if (el && leitura.alvos.find((a) => a.id === id)?.tipo === "texto") {
    const r = document.createRange();
    r.selectNodeContents(el);
    const linhas = r.getBoundingClientRect().width;
    const s = node.getBoundingClientRect().width;
    if (linhas > 0 && s > 0) w = Math.min(w, (linhas / s) * 100);
  }
  return { t0, base: { w: w / t0.x, h: caixa.h / t0.y } };
}

/** Aumenta ou diminui mantendo a proporção (fator 1,1 = 10% maior). */
function mudarTamanho(
  editor: EditorDoAjuste,
  index: number,
  leitura: Leitura,
  node: HTMLElement | null,
  id: string,
  fator: number,
): boolean {
  if (!podeTamanho(leitura, id, node, editor.de(index))) return false;
  const m = tamanhoNoSlide(editor, index, leitura, node, id);
  if (!m) return false;
  const novo = tamanhoProporcional(fator, m.t0, m.base);
  if (Math.abs(novo.x - m.t0.x) < 0.001 && Math.abs(novo.y - m.t0.y) < 0.001) return false;
  const c = node ? caixaNoSlide(node, leitura, id) : null;
  const ajuste0 = editor.de(index);
  editor.passo();
  editor.mudar(
    index,
    comTamanhoDoGrupo(
      ajuste0,
      {
        id,
        t0: m.t0,
        centro: c ? { x: c.l + c.w / 2, y: c.t + c.h / 2 } : { x: 50, y: 50 },
        membros: grupoDoAlvo(node, leitura, id),
        ajuste0,
      },
      novo,
    ),
  );
  return true;
}

/**
 * Muda a camada do elemento. "mudou"; "nada": nada encosta nele daquele lado (a
 * tela já mostra o que a pessoa pediu); "parado": não muda (no limite, ou o
 * desenho não deixa).
 */
function moverCamada(
  editor: EditorDoAjuste,
  index: number,
  leitura: Leitura,
  node: HTMLElement | null,
  id: string,
  acao: AcaoDeCamada,
): "mudou" | "nada" | "parado" {
  if (!node || !temCamada(leitura, id)) return "parado";
  const ajuste = editor.de(index);
  const pilha = pilhaDoSlide(node, leitura, ajuste?.ocultos, id);
  if (!pilha) return "parado";
  // um degrau passa pelo próximo que se sobrepõe a ele na tela: trocar com quem não
  // encosta não muda nada à vista (o defeito de "trazer para frente não funciona")
  const caixas = new Map(caixasDosAlvos(node, leitura, ajuste?.ocultos).map((c) => [c.id, c.r]));
  const sobrepoe = (a: string, b: string) => {
    const ra = caixas.get(a);
    const rb = caixas.get(b);
    return Boolean(ra && rb && sobrepoem(ra, rb));
  };
  const ordem = novaOrdem(pilha.pilha, id, acao, pilha.piso, sobrepoe);
  if (!ordem) {
    const i = pilha.pilha.indexOf(id);
    const noLimite = acao === "frente" || acao === "topo" ? i === pilha.pilha.length - 1 : i === 0;
    return noLimite ? "parado" : "nada";
  }
  editor.passo();
  editor.mudar(index, comOrdem(ajuste, ordem));
  return "mudou";
}

function posicaoNaPilha(
  node: HTMLElement | null,
  leitura: Leitura,
  ocultos: readonly string[] | undefined,
  id: string,
) {
  if (!node) return { i: -1, n: 0 };
  const p = pilhaDoSlide(node, leitura, ocultos, id);
  return p ? { i: p.pilha.indexOf(id), n: p.pilha.length } : { i: -1, n: 0 };
}

/** Pode ser excluído? Tudo, menos a imagem que é o slide inteiro. */
const podeExcluir = (leitura: Leitura, id: string) =>
  !(leitura.tipo === "inteiro" && id === "fundo");

/** Exclui o elemento do slide (some da tela e da arte; Desfazer no aviso). */
function excluirDoSlide(
  editor: EditorDoAjuste,
  index: number,
  leitura: Leitura,
  id: string,
  unidade = "slide",
  node: HTMLElement | null = null,
) {
  if (!podeExcluir(leitura, id)) return;
  const nome = leitura.alvos.find((a) => a.id === id)?.nome ?? "Elemento";
  // o texto e os elementos de dentro saem junto (não ficam soltos no fundo); ficam marcados
  // como saídos com ele, e "Mostrar de novo" traz só esses
  const antes = new Set(editor.de(index)?.ocultos ?? []);
  const membros = grupoDoAlvo(node, leitura, id).filter((m) => !antes.has(m.id));
  const saem = [id, ...membros.map((m) => m.id)];
  editor.passo();
  editor.mudar(
    index,
    comExcluidosJuntos(
      editor.de(index),
      id,
      membros.map((m) => m.id),
    ),
  );
  editor.setSel(null);
  const textos = membros.filter((m) => m.texto).length;
  toast(`Excluído do ${unidade}: ${nomeDoExcluido(nome, textos, membros.length - textos)}`, {
    description: `Já saiu do ${unidade}; vale na arte quando você salvar. Volta em “Mostrar de novo”.`,
    action: {
      label: "Desfazer",
      // traz de volta só os que saíram agora (outra mudança feita depois fica)
      onClick: () => {
        const agora = editor.de(index);
        const voltam = saem.filter((x) => agora?.ocultos?.includes(x));
        if (voltam.length) {
          editor.passo();
          editor.mudar(index, comOcultos(agora, voltam, false));
        }
      },
    },
  });
}

/**
 * A foto não anda: "sem sobra" (sem zoom ela já cobre a moldura ou o slide desse
 * lado) ou "borda" (já chegou ao fim desse lado).
 */
const avisarSemSobra = (
  onde: "slide" | "moldura" = "slide",
  porque: "sobra" | "borda" = "sobra",
) =>
  porque === "borda"
    ? toast("A foto já chegou ao fim desse lado", {
        description:
          onde === "moldura"
            ? "Para mostrar mais desse lado, dê mais zoom na foto dentro da moldura."
            : "Para mostrar mais desse lado, dê mais zoom na foto.",
      })
    : toast("Dê zoom para mover a foto nessa direção", {
        description:
          onde === "moldura"
            ? "Sem zoom, a foto já preenche a moldura desse lado."
            : "Sem zoom, a foto já cobre o slide inteiro desse lado.",
      });

const SETAS = [
  { sx: -1, sy: 0, nome: "Mover para a esquerda", Icone: ChevronLeft },
  { sx: 0, sy: -1, nome: "Mover para cima", Icone: ChevronUp },
  { sx: 0, sy: 1, nome: "Mover para baixo", Icone: ChevronDown },
  { sx: 1, sy: 0, nome: "Mover para a direita", Icone: ChevronRight },
] as const;

function SetasDoAjuste({
  onMover,
  disabled,
}: {
  onMover: (sx: number, sy: number, grande: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div role="group" aria-label="Mover um passo" className="flex items-center gap-1">
      {SETAS.map(({ sx, sy, nome, Icone }) => (
        <Button
          key={nome}
          variant="outline"
          size="icon"
          className="size-9"
          aria-label={nome}
          title={`${nome} (com Shift, um passo maior)`}
          disabled={disabled}
          onClick={(e) => onMover(sx, sy, e.shiftKey)}
        >
          <Icone aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

// ── os controles abaixo do slide ────────────────────────────────────────────

/**
 * Abaixo do slide: o que fazer com o escolhido (setas, zoom) e, quando há
 * mudança não salva, Desfazer/Refazer, Voltar ao original, Descartar e Salvar.
 * Sem modo de ajuste: clicou no elemento, ele se move.
 */
export function BarraDoAjuste({
  editor,
  index,
  leitura,
  proximaVersao,
  salvando,
  onSalvar,
  onDescartar,
  unidade,
  slideRef,
  bloqueado,
}: {
  editor: EditorDoAjuste;
  index: number;
  leitura: Leitura;
  /** o slide na tela (as setas medem quanto a foto sobra) */
  slideRef: RefObject<HTMLDivElement | null>;
  proximaVersao: number;
  salvando: boolean;
  onSalvar: () => void;
  onDescartar: () => void;
  unidade: string;
  /** o slide não se mexe agora (peça fora do rascunho, IA ou fotos trabalhando…) */
  bloqueado: boolean;
}) {
  const { sel } = editor;
  const ajuste = editor.de(index);
  const fundoDe = leitura.fundoDe;
  const f = fundoAtual(ajuste, fundoDe);
  const zoomAntes = useRef<Estado | null>(null);
  const alvoSel = bloqueado ? undefined : leitura.alvos.find((a) => a.id === sel);
  const toque =
    typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)").matches);
  const mover = (sx: number, sy: number, grande: boolean) => {
    if (!sel) return;
    const r = moverUmPasso(editor, index, leitura, slideRef.current, sel, sx, sy, grande);
    if (r !== "ok") avisarSemSobra("slide", r);
  };
  const mudarZoom = (z: number) => {
    if (!fundoDe) return;
    editor.mudar(
      index,
      comFundo(editor.de(index), { ...fundoAtual(editor.de(index), fundoDe), z }, fundoDe),
    );
  };
  // tira os ajustes e os textos à mão do slide (o salvo também: vira mudança para salvar)
  const voltarAoOriginal = (
    <Button
      variant="ghost"
      size="sm"
      disabled={salvando || !editor.ajustado(index)}
      onClick={() => {
        editor.passo();
        editor.limpar(index);
        toast(`${unidade === "quadro" ? "Quadro" : "Slide"} de volta ao original`, {
          description: "Os ajustes e os textos à mão dele saíram. Salve para valer.",
          action: { label: "Desfazer", onClick: editor.desfazer },
        });
      }}
      title={`Tira os ajustes e os textos à mão só deste ${unidade}`}
      data-testid="ajuste-voltar-original"
    >
      <RotateCcw aria-hidden="true" />
      Voltar ao original deste {unidade}
    </Button>
  );
  // + e − apagados no limite (20%, 400% ou o tamanho do slide)
  const [limiteTam, setLimiteTam] = useState({ mais: true, menos: true });
  useLayoutEffect(() => {
    const id = alvoSel?.id;
    const m = id ? tamanhoNoSlide(editor, index, leitura, slideRef.current, id) : null;
    const pode = (f: number) => {
      if (!m) return false;
      const n = tamanhoProporcional(f, m.t0, m.base);
      return Math.abs(n.x - m.t0.x) > 0.001 || Math.abs(n.y - m.t0.y) > 0.001;
    };
    const novo = { mais: pode(1.1), menos: pode(1 / 1.1) };
    setLimiteTam((v) => (v.mais === novo.mais && v.menos === novo.menos ? v : novo));
  }, [editor, index, leitura, slideRef, alvoSel?.id, ajuste]);
  // onde o escolhido está na pilha (para desligar "para frente" no topo e "para trás" no fundo);
  // lido depois do desenho, quando a camada nova já valeu
  const [posicao, setPosicao] = useState({ i: -1, n: 0 });
  const idSel = alvoSel?.id ?? null;
  useLayoutEffect(() => {
    const nova = idSel
      ? posicaoNaPilha(slideRef.current, leitura, ajuste?.ocultos, idSel)
      : { i: -1, n: 0 };
    setPosicao((velha) => (velha.i === nova.i && velha.n === nova.n ? velha : nova));
  }, [slideRef, leitura, ajuste, idSel]);
  // elemento salvo fora do slide (não aparece): a barra avisa e traz de volta
  const [foraDeVista, setForaDeVista] = useState<{ id: string; nome: string }[]>([]);
  useLayoutEffect(() => {
    const node = slideRef.current;
    const lista =
      node && !bloqueado
        ? leitura.alvos
            .filter((a) => a.id !== "fundo" && !ajuste?.ocultos?.includes(a.id))
            .filter((a) => {
              const c = caixaNoSlide(node, leitura, a.id);
              return Boolean(c && c.w > 0 && foraDoSlide(c));
            })
            .map((a) => ({ id: a.id, nome: a.nome }))
        : [];
    setForaDeVista((velha) => (JSON.stringify(velha) === JSON.stringify(lista) ? velha : lista));
  }, [slideRef, bloqueado, leitura, ajuste]);

  const caixa =
    "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-bg-2)] px-3 py-2";

  // um desliga o outro (foto sem moldura): o motivo escrito ao lado, não só num title
  const travas =
    alvoSel && temEnquadro(leitura, alvoSel.id)
      ? [
          motivoSemEnquadro(slideRef.current, alvoSel.id, ajuste),
          motivoSemTamanho(slideRef.current, alvoSel.id, ajuste),
        ].filter((m): m is string => Boolean(m))
      : [];

  return (
    <div className="mt-3 space-y-3" aria-busy={salvando} data-barra-do-ajuste="">
      {editor.enquadrando && !bloqueado ? (
        <div
          className={caixa}
          data-testid="enquadrando"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              editor.setEnquadrando(null);
            }
          }}
        >
          <span className="text-sm font-medium text-[var(--via-text-primary)]">
            Enquadrando: {leitura.alvos.find((a) => a.id === editor.enquadrando)?.nome ?? "foto"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Diminuir o zoom da foto"
              disabled={
                salvando ||
                enquadroNaTela(slideRef.current, ajuste, editor.enquadrando).z <= ZOOM_MIN
              }
              onClick={() => {
                const id = editor.enquadrando!;
                moverEnquadro(editor, index, slideRef.current, id, {
                  z: enquadroNaTela(slideRef.current, editor.de(index), id).z - 0.1,
                });
              }}
            >
              <Minus aria-hidden="true" />
            </Button>
            <Slider
              className="w-32"
              min={ZOOM_MIN * 100}
              max={ZOOM_MAX * 100}
              step={5}
              value={[
                Math.round(enquadroNaTela(slideRef.current, ajuste, editor.enquadrando).z * 100),
              ]}
              aria-label="Zoom da foto dentro da moldura"
              disabled={salvando}
              onPointerDown={() => (zoomAntes.current = editor.foto())}
              onValueChange={([v]) => {
                const id = editor.enquadrando!;
                if (!zoomAntes.current) zoomAntes.current = editor.foto();
                editor.mudar(
                  index,
                  comEnquadroNaTela(slideRef.current, editor.de(index), id, {
                    ...enquadroNaTela(slideRef.current, editor.de(index), id),
                    z: v / 100,
                  }),
                );
              }}
              onValueCommit={() => {
                if (zoomAntes.current && editor.mudouDesde(zoomAntes.current))
                  editor.passo(zoomAntes.current);
                zoomAntes.current = null;
              }}
            />
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Aumentar o zoom da foto"
              disabled={
                salvando ||
                enquadroNaTela(slideRef.current, ajuste, editor.enquadrando).z >= ZOOM_MAX
              }
              onClick={() => {
                const id = editor.enquadrando!;
                moverEnquadro(editor, index, slideRef.current, id, {
                  z: enquadroNaTela(slideRef.current, editor.de(index), id).z + 0.1,
                });
              }}
            >
              <Plus aria-hidden="true" />
            </Button>
            <output className="min-w-11 text-sm tabular-nums text-[var(--via-text-muted)]">
              {Math.round(enquadroNaTela(slideRef.current, ajuste, editor.enquadrando).z * 100)}%
            </output>
          </div>
          <SetasDoAjuste
            disabled={salvando}
            onMover={(sx, sy, grande) => {
              const r = moverEnquadro(
                editor,
                index,
                slideRef.current,
                editor.enquadrando!,
                { sx, sy },
                grande,
              );
              if (r !== "ok") avisarSemSobra("moldura", r);
            }}
          />
          <Button variant="outline" size="sm" onClick={() => editor.setEnquadrando(null)}>
            <Check aria-hidden="true" />
            Concluir
          </Button>
          <span className="text-sm text-[var(--via-text-muted)]">
            {toque
              ? "Arraste a foto dentro da moldura e use a pinça para o zoom; a moldura não sai do lugar. Toque fora dela para concluir."
              : "Arraste a foto dentro da moldura; Ctrl + rodinha, + e − ou a barra mudam o zoom. A moldura não sai do lugar. Esc ou um clique fora concluem."}
          </span>
        </div>
      ) : editor.escrevendo ? (
        <p
          role="status"
          className="rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-bg-2)] px-3 py-2 text-sm text-[var(--via-text-body)]"
        >
          {toque
            ? "Escrevendo no slide. Toque fora do texto para terminar."
            : editor.escrevendo === "varias"
              ? "Escrevendo no slide. Enter quebra a linha (um parágrafo por linha); Ctrl+Enter termina e Esc cancela."
              : "Escrevendo no slide. Enter termina e Esc cancela."}{" "}
          O texto quebra linha como no slide e, se não couber, a letra diminui.
        </p>
      ) : bloqueado ? null : leitura.montando ? (
        <p
          role="status"
          className="inline-flex items-center gap-2 text-sm text-[var(--via-text-muted)]"
        >
          <Spinner />
          Preparando o desenho deste {unidade} para mexer à mão…
        </p>
      ) : alvoSel?.id === "fundo" && fundoDe ? (
        <div className={caixa}>
          <span className="text-sm font-medium text-[var(--via-text-primary)]">{alvoSel.nome}</span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Diminuir o zoom"
              disabled={salvando || f.z <= ZOOM_MIN}
              onClick={() => {
                editor.passo();
                mudarZoom(f.z - 0.1);
              }}
            >
              <Minus aria-hidden="true" />
            </Button>
            <Slider
              className="w-36"
              min={ZOOM_MIN * 100}
              max={ZOOM_MAX * 100}
              step={5}
              value={[Math.round(f.z * 100)]}
              aria-label="Zoom do fundo"
              disabled={salvando}
              onPointerDown={() => (zoomAntes.current = editor.foto())}
              onValueChange={([v]) => {
                if (!zoomAntes.current) zoomAntes.current = editor.foto();
                mudarZoom(v / 100);
              }}
              onValueCommit={() => {
                if (zoomAntes.current && editor.mudouDesde(zoomAntes.current))
                  editor.passo(zoomAntes.current);
                zoomAntes.current = null;
              }}
            />
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Aumentar o zoom"
              disabled={salvando || f.z >= ZOOM_MAX}
              onClick={() => {
                editor.passo();
                mudarZoom(f.z + 0.1);
              }}
            >
              <Plus aria-hidden="true" />
            </Button>
            <output className="min-w-11 text-sm tabular-nums text-[var(--via-text-muted)]">
              {Math.round(f.z * 100)}%
            </output>
          </div>
          <SetasDoAjuste onMover={mover} disabled={salvando} />
          {podeExcluir(leitura, alvoSel.id) ? (
            <Button
              variant="outline"
              size="sm"
              disabled={salvando}
              onClick={() =>
                excluirDoSlide(editor, index, leitura, alvoSel.id, unidade, slideRef.current)
              }
              title={`Excluir do ${unidade} (tecla Delete)`}
              data-testid="excluir-elemento"
            >
              <Trash2 aria-hidden="true" />
              Excluir
            </Button>
          ) : null}
          <span className="text-sm text-[var(--via-text-muted)]">
            {toque
              ? "Arraste com o dedo ou use as setas para escolher o corte. Pinça com dois dedos muda o zoom; toque de novo na foto para soltar."
              : "Arraste a foto ou use as setas (aqui ou no teclado; com Shift, um passo maior) para escolher o corte. Ctrl + rodinha do mouse (ou a pinça do trackpad) também muda o zoom."}
            {f.z <= ZOOM_MIN + 0.001
              ? " Se a foto já cobre o slide inteiro, dê zoom antes de mover."
              : ""}
            {leitura.tipo === "inteiro"
              ? ` Este ${unidade} é uma imagem só: para mover ou trocar um texto, use “O que mudar neste ${unidade}”.`
              : ""}
          </span>
        </div>
      ) : alvoSel ? (
        <div className={caixa}>
          <span className="text-sm font-medium text-[var(--via-text-primary)]">{alvoSel.nome}</span>
          <SetasDoAjuste onMover={mover} disabled={salvando} />
          {podeExcluir(leitura, alvoSel.id) ? (
            <Button
              variant="outline"
              size="sm"
              disabled={salvando}
              onClick={() =>
                excluirDoSlide(editor, index, leitura, alvoSel.id, unidade, slideRef.current)
              }
              title={`Excluir do ${unidade} (tecla Delete)`}
              data-testid="excluir-elemento"
            >
              <Trash2 aria-hidden="true" />
              Excluir
            </Button>
          ) : null}
          {temEnquadro(leitura, alvoSel.id) ? (
            <Button
              variant="outline"
              size="sm"
              disabled={
                salvando || Boolean(motivoSemEnquadro(slideRef.current, alvoSel.id, ajuste))
              }
              title="Zoom e posição da foto dentro da moldura (ou dois cliques na foto)"
              onClick={() => editor.setEnquadrando(alvoSel.id)}
              data-testid="ajustar-enquadramento"
            >
              <Crop aria-hidden="true" />
              Ajustar enquadramento
            </Button>
          ) : null}
          {podeTamanho(leitura, alvoSel.id, slideRef.current, ajuste) ? (
            <div role="group" aria-label="Tamanho" className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="size-9"
                aria-label="Diminuir"
                title="Diminuir (tecla −)"
                disabled={salvando || !limiteTam.menos}
                onClick={() =>
                  mudarTamanho(editor, index, leitura, slideRef.current, alvoSel.id, 1 / 1.1)
                }
              >
                <Minus aria-hidden="true" />
              </Button>
              <output className="min-w-12 text-center text-sm tabular-nums text-[var(--via-text-muted)]">
                {tamanhoNaTela(ajuste?.tamanhos?.[alvoSel.id])}
              </output>
              <Button
                variant="outline"
                size="icon"
                className="size-9"
                aria-label="Aumentar"
                title="Aumentar (tecla +)"
                disabled={salvando || !limiteTam.mais}
                onClick={() =>
                  mudarTamanho(editor, index, leitura, slideRef.current, alvoSel.id, 1.1)
                }
              >
                <Plus aria-hidden="true" />
              </Button>
            </div>
          ) : null}
          {temCamada(leitura, alvoSel.id) && posicao.n > 1 ? (
            <div role="group" aria-label="Camada" className="flex flex-wrap items-center gap-1">
              {(
                [
                  ["frente", "Trazer para frente", ArrowUp, "Ctrl+]"],
                  ["tras", "Mandar para trás", ArrowDown, "Ctrl+["],
                  ["topo", "Para a frente de tudo", BringToFront, "Ctrl+Shift+]"],
                  ["fundo", "Para trás de tudo", SendToBack, "Ctrl+Shift+["],
                ] as const
              ).map(([acao, nome, Icone, atalho]) => {
                const naFrente = posicao.i === posicao.n - 1;
                const atras = posicao.i <= 0;
                const parado =
                  posicao.i < 0 ||
                  ((acao === "frente" || acao === "topo") && naFrente) ||
                  ((acao === "tras" || acao === "fundo") && atras);
                const curto = acao === "topo" || acao === "fundo";
                return (
                  <Button
                    key={acao}
                    variant="outline"
                    size={curto ? "icon" : "sm"}
                    className={curto ? "size-9" : undefined}
                    aria-label={nome}
                    title={`${nome} (${atalho})`}
                    disabled={salvando || parado}
                    onClick={() => {
                      const r = moverCamada(
                        editor,
                        index,
                        leitura,
                        slideRef.current,
                        alvoSel.id,
                        acao,
                      );
                      if (r === "mudou") avisarCamada(editor, alvoSel.nome, acao);
                      else if (r === "nada") avisarNadaEncosta(alvoSel.nome, acao);
                    }}
                  >
                    <Icone aria-hidden="true" />
                    {curto ? null : nome}
                  </Button>
                );
              })}
            </div>
          ) : null}
          {travas.length ? (
            <p className="w-full text-sm text-[var(--via-text-body)]" data-testid="motivo-da-trava">
              {travas.join(" ")}
            </p>
          ) : null}
          <span className="text-sm text-[var(--via-text-muted)]">
            {!podeTamanho(leitura, alvoSel.id, slideRef.current, ajuste)
              ? toque
                ? "Arraste com o dedo (gruda no centro e na margem segura) ou use as setas; toque de novo para soltar."
                : "Arraste (gruda no centro e na margem segura) ou use as setas."
              : toque
                ? "Arraste com o dedo (gruda no centro e na margem segura) ou use as setas; pinça muda o tamanho; toque de novo para soltar."
                : "Arraste (gruda no centro e na margem segura) ou use as setas; os cantos (ou + e −) mudam o tamanho, com Shift a proporção fica livre na imagem e no grafismo."}
            {alvoSel.escreve
              ? toque
                ? " Dois toques para escrever nele; toque fora para terminar."
                : " Dois cliques (ou Enter) para escrever nele."
              : ""}
          </span>
        </div>
      ) : leitura.alvos.length ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          {leitura.tipo === "inteiro"
            ? `${toque ? "Toque" : "Clique"} no ${unidade} e arraste para ajustar o corte. Este ${unidade} é uma imagem só: para mudar um texto, use “O que mudar neste ${unidade}”.`
            : toque
              ? `Toque num elemento do ${unidade} para escolher e depois arraste para mover. Dois toques num texto para escrever nele.`
              : `Clique num elemento do ${unidade} e arraste para mover. Dois cliques num texto para escrever nele.`}{" "}
          Sem IA e sem custo.
        </p>
      ) : null}
      {foraDeVista.length ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] px-3 py-2"
        >
          <span className="text-sm text-[var(--via-text-body)]">
            {foraDeVista.length === 1
              ? `${foraDeVista[0].nome} está fora do ${unidade} e não aparece.`
              : `${foraDeVista.length} elementos estão fora do ${unidade} e não aparecem.`}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={salvando}
            onClick={() => {
              const node = slideRef.current;
              if (!node) return;
              editor.passo();
              let a = editor.de(index);
              // o cartão primeiro: o texto de dentro volta com ele, sem andar duas vezes
              const movidos = new Set<string>();
              const tipo = (id: string) => leitura.alvos.find((x) => x.id === id)?.tipo;
              const ordem = [...foraDeVista].sort(
                (p, q) => Number(tipo(p.id) === "texto") - Number(tipo(q.id) === "texto"),
              );
              for (const { id } of ordem) {
                if (movidos.has(id)) continue;
                const c = caixaNoSlide(node, leitura, id);
                if (!c) continue;
                const volta = trazerParaDentro(c);
                const grupo = [id, ...grupoDoAlvo(node, leitura, id).map((m) => m.id)].filter(
                  (x) => !movidos.has(x),
                );
                a = comGrupoDeslocado(a, grupo, volta.dx, volta.dy);
                grupo.forEach((x) => movidos.add(x));
              }
              editor.mudar(index, a);
            }}
            data-testid="trazer-de-volta"
          >
            Trazer de volta para o {unidade}
          </Button>
        </div>
      ) : null}
      {!bloqueado && !editor.escrevendo && ajuste?.ocultos?.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-[var(--via-text-muted)]">Excluídos deste {unidade}:</span>
          {/* só os que não saíram junto com outro (voltam com ele, e só eles) */}
          {ocultosDeTopo(ajuste.ocultos, ajuste.juntos ?? {}).map((id) => {
            const nome = leitura.alvos.find((a) => a.id === id)?.nome ?? "Elemento";
            return (
              <Button
                key={id}
                variant="outline"
                size="sm"
                disabled={salvando}
                onClick={() => {
                  editor.passo();
                  editor.mudar(index, comMostradoDeNovo(editor.de(index), id));
                }}
                title={`Mostrar ${nome} de novo`}
              >
                <Eye aria-hidden="true" />
                Mostrar de novo: {nome}
              </Button>
            );
          })}
        </div>
      ) : null}
      {!bloqueado && !editor.pendente && editor.ajustado(index) ? (
        <div className="flex flex-wrap items-center gap-2">{voltarAoOriginal}</div>
      ) : null}

      {editor.pendente ? (
        <div
          className="flex flex-wrap items-center justify-end gap-x-2 gap-y-2 border-t border-[var(--via-border-hairline)] pt-3"
          data-testid="barra-do-ajuste"
        >
          <div className="mr-auto flex flex-wrap items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              onClick={editor.desfazer}
              disabled={salvando || !editor.podeDesfazer}
              aria-label="Desfazer"
              title="Desfazer (Ctrl/Cmd+Z)"
            >
              <Undo2 aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              onClick={editor.refazer}
              disabled={salvando || !editor.podeRefazer}
              aria-label="Refazer"
              title="Refazer (Shift+Ctrl/Cmd+Z)"
            >
              <Redo2 aria-hidden="true" />
            </Button>
            {voltarAoOriginal}
          </div>
          <p className="w-full text-sm text-[var(--via-text-muted)] sm:w-auto">
            Cria a versão {proximaVersao}. A de agora fica na lista.
          </p>
          <Button variant="outline" onClick={onDescartar} disabled={salvando}>
            Descartar
          </Button>
          <Button
            onClick={onSalvar}
            disabled={salvando}
            aria-busy={salvando || undefined}
            data-testid="salvar-ajuste"
          >
            {salvando ? <Spinner /> : <Check aria-hidden="true" />}
            {salvando ? "Salvando…" : "Salvar como versão nova"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ── salvar e cancelar ───────────────────────────────────────────────────────

/**
 * Salvar (versão nova, toast com Desfazer, efeito de conclusão) e cancelar (com
 * confirmação quando há o que perder).
 */
export function useSalvarDoEditor({
  editor,
  pieceId,
  adaptedVivo,
}: {
  editor: EditorDoAjuste;
  pieceId: string;
  adaptedVivo: Record<string, unknown>;
}) {
  const salvar = useSalvarAjusteManual(pieceId);
  const usar = useUsarVersao(pieceId);
  const [salvoNa, setSalvoNa] = useState<number | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  // sair da peça (menu, voltar, outra peça) com ajuste sem salvar: pergunta antes;
  // fechar ou recarregar a aba usa o aviso do próprio navegador (beforeunload)
  const pendente = editor.pendente;
  const pendenteAgora = useRef(pendente);
  pendenteAgora.current = pendente;
  const deveBarrar = useCallback(
    // sem sessão a ida ao login não é barrada (barrar deixaria a pessoa sem sessão na área logada)
    ({ next }: { next: { pathname: string } }) =>
      pendenteAgora.current && next.pathname !== "/login",
    [],
  );
  const antesDeFechar = useCallback(() => pendenteAgora.current, []);
  const saida = useBlocker({
    shouldBlockFn: deveBarrar,
    enableBeforeUnload: antesDeFechar,
    disabled: !pendente,
    withResolver: true,
  });
  const { lista, emUso } = versoesDaPeca(adaptedVivo);
  // o número que a versão nova vai ter (a mesma conta do servidor: sem lista, nasce a
  // Original antes; Original em uso com mudanças pela tela vira uma versão antes dela)
  const original = lista.find((v) => v.id === emUso && v.tipo === "original");
  const extra = original?.conteudo && !mesmoConteudo(original.conteudo, adaptedVivo) ? 1 : 0;
  const proximaVersao = Math.min(VERSOES_MAX, lista.length ? lista.length + 1 + extra : 2);

  useEffect(() => {
    if (salvoNa === null) return;
    const t = window.setTimeout(() => setSalvoNa(null), 8000);
    return () => window.clearTimeout(t);
  }, [salvoNa]);

  const onSalvar = () => {
    const mudou = editor.alteracoes();
    if (mudou.vazio) return;
    salvar.mutate(
      { ajustes: mudou.ajustes, textos: mudou.textos, visto: editor.visto },
      {
        onSuccess: (r) => {
          // a versão que guarda a peça de antes do ajuste (o servidor diz qual)
          const antes = r.versao_antes ?? emUso ?? ID_DA_ORIGINAL;
          editor.descartar();
          setSalvoNa(r.numero);
          toast.success(`Ajuste salvo como versão ${r.numero}`, {
            description: "A versão de antes continua na lista.",
            action: {
              label: "Desfazer",
              onClick: () => {
                // um ajuste novo começou depois: trocar a versão agora o deixaria sem como salvar
                if (pendenteAgora.current) {
                  toast.error("Não deu para desfazer agora", {
                    description: "Salve ou descarte os ajustes à mão antes de desfazer.",
                  });
                  return;
                }
                usar.mutate(antes, {
                  onSuccess: () => {
                    setSalvoNa(null);
                    toast.success("Ajuste desfeito", {
                      description:
                        "A versão de antes voltou a ficar em uso. O ajuste fica na lista.",
                    });
                  },
                  onError: (err) =>
                    toast.error("Não deu para desfazer", {
                      description: humanizeError(err.message),
                    }),
                });
              },
            },
          });
        },
        onError: (err) =>
          toast.error("Não deu para salvar o ajuste", { description: humanizeError(err.message) }),
      },
    );
  };

  const onDescartar = () => {
    if (!editor.alteracoes().vazio) setConfirmar(true);
    else editor.descartar();
  };

  const dialogo = (
    <ConfirmDialog
      open={confirmar}
      onOpenChange={setConfirmar}
      title="Descartar os ajustes à mão?"
      description="O que você moveu ou escreveu e ainda não salvou se perde. A versão em uso não muda."
      confirmLabel="Descartar ajustes"
      busyLabel="Descartando…"
      cancelLabel="Continuar ajustando"
      onConfirm={async () => {
        editor.descartar();
      }}
    />
  );

  const dialogoDeSaida = (
    <ConfirmDialog
      open={saida.status === "blocked"}
      onOpenChange={(aberto) => {
        if (!aberto) saida.reset?.();
      }}
      title="Sair sem salvar os ajustes à mão?"
      description="O que você moveu ou escreveu e ainda não salvou se perde. Para guardar, continue ajustando e clique em “Salvar como versão nova”."
      confirmLabel="Sair e perder os ajustes"
      busyLabel="Saindo…"
      cancelLabel="Continuar ajustando"
      onConfirm={async () => {
        saida.proceed?.();
      }}
    />
  );

  const burst =
    salvoNa !== null ? (
      <div className="mt-3" data-testid="ajuste-salvo">
        <SuccessBurst
          compacto
          title={`Ajuste salvo na versão ${salvoNa}`}
          detail="Ela já está em uso. Próximo: confira os slides e aprove."
        />
      </div>
    ) : null;

  return {
    onSalvar,
    onDescartar,
    salvando: salvar.isPending,
    proximaVersao,
    dialogo: (
      <>
        {dialogo}
        {dialogoDeSaida}
      </>
    ),
    burst,
  };
}
