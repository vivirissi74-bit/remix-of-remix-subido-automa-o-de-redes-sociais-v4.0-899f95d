// ---------------------------------------------------------------------------
// Modelo de referência pedido no Criar que NÃO foi aplicado. A peça sai no
// Editorial da casa e o servidor grava o porquê em
// `adapted_content.reference_model_falhou` (saga, runAdapting). Antes de
// 14/11/2026 a peça trocava de layout sem dizer nada.
//
// A tela diz o que aconteceu, o porquê e o próximo passo. A frase inteira é
// montada AQUI, pelo `caso` (mapa fixo): o `motivo` que o servidor grava serve
// ao diagnóstico e nunca é exibido. Do banco só entra o nome do modelo.
// ---------------------------------------------------------------------------

export type ReferenceFailedCase =
  | "tamanho"
  | "marca"
  | "escrita"
  | "excluido"
  | "em_analise"
  | "leitura_falhou"
  | "sem_slides"
  | "indisponivel";

export interface ReferenceFailed {
  /** nome do modelo; vazio quando ele não existe mais */
  name: string;
  /** null = o servidor não disse (ou disse um caso que a tela não conhece) */
  caso: ReferenceFailedCase | null;
}

/** Onde o aviso aparece: o próximo passo cita só o que existe naquela tela. */
export type ReferenceFailedPlace = "criar" | "peca";

export interface ReferenceFailedNotice {
  /** "O modelo “X” não foi aplicado" */
  titulo: string;
  /** o motivo, onde a peça saiu e o próximo passo */
  detalhe: string;
  /** a frase inteira: título + detalhe */
  texto: string;
}

const NAME_MAX = 80;

const MOTIVO: Record<ReferenceFailedCase, string> = {
  tamanho: "o texto não coube nos espaços do modelo",
  marca: "o texto escrito para o modelo ficou fora das regras da marca",
  escrita: "a IA de Texto não conseguiu escrever no formato do modelo",
  excluido: "o modelo não existe mais",
  em_analise: "o modelo ainda está em análise",
  leitura_falhou: "a leitura do modelo não terminou",
  sem_slides: "o modelo não tem slides lidos",
  indisponivel: "não deu para abrir o modelo agora",
};
/** Caso ausente ou desconhecido. */
const MOTIVO_PADRAO = "a peça não pôde ser escrita no formato do modelo";

const isCase = (value: unknown): value is ReferenceFailedCase =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(MOTIVO, value);

const clean = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

/** O campo como veio do banco (jsonb). */
export function referenceFailedOf(adapted: unknown): ReferenceFailed | null {
  const raw =
    adapted && typeof adapted === "object"
      ? (adapted as { reference_model_falhou?: unknown }).reference_model_falhou
      : null;
  return referenceFailedFrom(raw);
}

/** O mesmo, a partir do valor do campo (a lista de peças do job lê só ele). */
export function referenceFailedFrom(raw: unknown): ReferenceFailed | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const name = clean(value.name);
  return {
    name: name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name,
    caso: isCase(value.caso) ? value.caso : null,
  };
}

/**
 * O próximo passo, só com o que existe na tela: no resultado do Criar há o
 * botão “Criar outra”; na página da peça não, e o aviso leva ao Criar.
 */
function proximoPasso(caso: ReferenceFailedCase | null, onde: ReferenceFailedPlace): string {
  const noCriar = onde === "criar";
  const deNovo = noCriar
    ? "clique em “Criar outra”, escolha o modelo de novo e gere"
    : "vá ao Criar, escolha o modelo de novo e gere";
  switch (caso) {
    case "indisponivel":
      return `${deNovo}.`;
    case "excluido":
    case "sem_slides":
      return noCriar
        ? "clique em “Criar outra” e escolha outro modelo."
        : "vá ao Criar e escolha outro modelo.";
    case "em_analise":
      return "espere o modelo ficar pronto em Biblioteca › Modelos e crie de novo com ele.";
    case "leitura_falhou":
      return "abra o modelo em Biblioteca › Modelos e clique em “Tentar de novo”.";
    default:
      return `${deNovo}. Se repetir, um administrador troca a IA de Texto em Ajustes › IA.`;
  }
}

/** O aviso da tela; `null` quando a peça não tem o campo. */
export function referenceFailedNotice(
  failed: ReferenceFailed | null | undefined,
  onde: ReferenceFailedPlace,
): ReferenceFailedNotice | null {
  if (!failed) return null;
  const titulo = failed.name
    ? `O modelo “${failed.name}” não foi aplicado`
    : "O modelo escolhido não foi aplicado";
  const motivo = failed.caso ? MOTIVO[failed.caso] : MOTIVO_PADRAO;
  const resto = `A peça saiu no Editorial da casa. Próximo: ${proximoPasso(failed.caso, onde)}`;
  return {
    titulo,
    detalhe: `${motivo.charAt(0).toUpperCase()}${motivo.slice(1)}. ${resto}`,
    texto: `${titulo}: ${motivo}. ${resto}`,
  };
}

/** Peça que já saiu da revisão não mostra o aviso (a seção é "Antes de aprovar"). */
export function showsReferenceFailed(status: string): boolean {
  return status !== "approved" && status !== "published" && status !== "archived";
}
