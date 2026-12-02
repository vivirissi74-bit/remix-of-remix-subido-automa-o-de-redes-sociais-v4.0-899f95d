import { FICHA_GENERICA, fichaDe, type LimitesDeDuracao } from "@/lib/fichas-de-video";

// ---------------------------------------------------------------------------
// A linha sob o campo de prompt de vídeo: como escrever para o modelo que vai
// gerar ou editar a imagem, no contexto do campo. Fonte única: as dicas da ficha
// do modelo (lib/fichas-de-video.ts, cópia do servidor). Lógica pura, derivada do
// model_id no render: trocou o modelo, a dica troca no mesmo clique.
//
// O id do Cinema Studio 4.0 na tela (HIGGSFIELD_VIDEO_MODELS) é o mesmo da ficha
// (`cinema_studio_4_0`), e o conector grava o mesmo id sem o prefixo
// `higgsfield/`: não há mapeamento aqui.
// ---------------------------------------------------------------------------

/**
 * O que o texto do campo é:
 * - video_inteiro: a pessoa conta o vídeo todo (vai ao roteirista);
 * - cena_sem_imagem: uma cena escrita do zero;
 * - cena_com_imagem: uma cena que parte de um quadro (ou do fim da anterior);
 * - edicao: o que muda num vídeo pronto;
 * - refazer: a cena de um vídeo pronto gerada de novo, dentro do roteiro dele.
 */
export type ContextoDaDica =
  | "video_inteiro"
  | "cena_sem_imagem"
  | "cena_com_imagem"
  | "edicao"
  | "refazer";

/** Refazer segue o roteiro do vídeo: a pessoa só diz o que muda na cena. */
export const DICA_REFAZER = "Diga só o que muda nesta cena; o resto segue o roteiro.";

export interface DicaDoModelo {
  /** Nome que vai em peso médio; null = modelo sem ficha e sem rótulo da tela. */
  nome: string | null;
  /** Logo do provedor; null quando não há nome ao lado (só a dica). */
  provedor: "replicate" | "higgsfield" | null;
  dica: string;
  /** Limite que a pessoa precisa saber, numa segunda linha. */
  aviso: string | null;
  /** O modelo não tem ficha: vale a dica genérica do contexto. */
  generica: boolean;
  /**
   * Blocos fixos de duração do modelo no catálogo, no fim da dica ("Cenas de 5 ou
   * 10 s."). Ausente sem limites, com faixa contínua ou no campo de edição.
   */
  duracao?: string;
}

export interface OpcoesDaDica {
  contexto: ContextoDaDica;
  /** Nome que a tela já mostra para o modelo; só aparece quando ele não tem ficha. */
  rotulo?: string | null;
  /** `video_models.limits` do modelo, quando a tela já tem: dá a frase de duração. */
  limites?: LimitesDeDuracao | null;
}

/** Contextos de gerar uma cena: os únicos em que a duração do modelo importa. */
const COM_DURACAO: ReadonlySet<ContextoDaDica> = new Set([
  "video_inteiro",
  "cena_sem_imagem",
  "cena_com_imagem",
  "refazer",
]);

const segundosNaTela = (s: number) => String(s).replace(".", ",");

/**
 * A duração das cenas pelos limites do catálogo. Blocos fixos (`durations`) viram uma
 * frase: "Cenas de 5 s.", "Cenas de 5 ou 10 s.", "Cenas de 4, 6 ou 8 s.". Faixa
 * contínua ou sem blocos: null (a tela já mostra o limite no campo de duração).
 */
export function fraseDeDuracao(limites: LimitesDeDuracao | null | undefined): string | null {
  const blocos = [
    ...new Set(
      (Array.isArray(limites?.durations) ? limites.durations : []).filter(
        (s): s is number => typeof s === "number" && Number.isFinite(s) && s > 0,
      ),
    ),
  ].sort((a, b) => a - b);
  if (!blocos.length) return null;
  const nums = blocos.map(segundosNaTela);
  const lista =
    nums.length === 1 ? nums[0] : `${nums.slice(0, -1).join(", ")} ou ${nums[nums.length - 1]}`;
  return `Cenas de ${lista} s.`;
}

/**
 * A dica do modelo no contexto do campo. null = nada a mostrar: sem modelo, ou
 * campo de edição com um modelo que não edita vídeo (a ficha não tem `edicao`).
 * Na edição o aviso fica de fora: os avisos falam de gerar.
 */
export function dicaDoModelo(
  modelo: string | null | undefined,
  { contexto, rotulo, limites }: OpcoesDaDica,
): DicaDoModelo | null {
  const id = modelo?.trim();
  if (!id) return null;
  const ficha = fichaDe(id);
  const dica = contexto === "refazer" ? DICA_REFAZER : ficha.dicas[contexto];
  if (!dica) return null;
  const aviso = contexto === "edicao" ? null : (ficha.aviso ?? null);
  const frase = COM_DURACAO.has(contexto) ? fraseDeDuracao(limites) : null;
  const duracao = frase ? { duracao: frase } : {};
  if (ficha === FICHA_GENERICA) {
    const nome = rotulo?.trim() || null;
    return {
      nome,
      provedor: nome ? provedorPeloId(id) : null,
      dica,
      aviso,
      generica: true,
      ...duracao,
    };
  }
  return { nome: ficha.nome, provedor: ficha.provedor, dica, aviso, generica: false, ...duracao };
}

/** Modelo sem ficha: id do Replicate é "dono/modelo"; o do Higgsfield não tem barra. */
function provedorPeloId(id: string): "replicate" | "higgsfield" {
  return id.includes("/") ? "replicate" : "higgsfield";
}
