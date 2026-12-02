/** Cabeçalho de cada tela da área logada, para o carregamento dela (components/tela-carregando.tsx). */

export type Formato = "lista" | "grade" | "videos";

export interface Cabecalho {
  titulo: string;
  descricao?: string;
  formato: Formato;
  /** Largura da tela (para o cabeçalho não andar quando ela entra); padrão 6xl. */
  largura?: "3xl" | "5xl" | "6xl";
  /**
   * Como a tela desenha o cabeçalho: com o `PageHeader`, no padrão da Ajuda
   * (compacto), ou eyebrow/título/descrição espaçados (Radar, Biblioteca, Criar).
   */
  estilo?: "page-header" | "ajuda";
}

/** Cabeçalho de cada tela, igual ao que ela desenha. Mudou o texto lá? Mude aqui. */
export const CABECALHOS: Readonly<Record<string, Cabecalho>> = {
  "/criar": {
    titulo: "Criar conteúdo",
    descricao: "Diga o tema, escolha o formato e gere.",
    largura: "5xl",
    formato: "lista",
  },
  "/biblioteca": {
    titulo: "Biblioteca",
    descricao: "Revise, agende e acompanhe as peças geradas.",
    formato: "lista",
  },
  "/modelos": {
    titulo: "Modelos",
    descricao: "Formatos que você salvou para repetir nas próximas peças.",
    formato: "grade",
    estilo: "page-header",
    largura: "5xl",
  },
  "/videos": {
    titulo: "Vídeos",
    descricao:
      "Acompanhe, aprove e publique seus vídeos curtos. Para começar um, clique em “Gerar novo vídeo”.",
    formato: "videos",
    estilo: "page-header",
  },
  "/radar": {
    titulo: "Radar",
    descricao: "Notícias das suas fontes, com a nota do que está em alta.",
    formato: "lista",
    largura: "5xl",
  },
  "/desempenho": {
    titulo: "Desempenho",
    descricao: "O que os números dizem sobre cada uma das suas contas e o que fazer com isso.",
    formato: "grade",
    estilo: "page-header",
  },
  "/marca": {
    titulo: "Marca",
    descricao: "Quem aparece e quem narra nos seus vídeos.",
    formato: "grade",
    estilo: "page-header",
    largura: "5xl",
  },
  "/marca/avatares": {
    titulo: "Apresentadores",
    descricao: "Quem aparece e fala nos seus vídeos. Cadastre uma vez e escolha na hora de gerar.",
    formato: "grade",
    largura: "5xl",
    estilo: "page-header",
  },
  "/marca/vozes": {
    titulo: "Vozes",
    descricao: "Quem narra os vídeos.",
    formato: "lista",
    largura: "3xl",
    estilo: "page-header",
  },
  "/contas": {
    titulo: "Contas",
    descricao:
      "Onde as peças saem e de onde vêm os números do Desempenho. Marque o que cada conta publica: vira o padrão do Criar.",
    formato: "lista",
    estilo: "page-header",
    largura: "5xl",
  },
  "/ajuda": {
    titulo: "Ajuda",
    descricao: "Como usar cada tela e o que fazer quando algo trava.",
    formato: "lista",
    estilo: "ajuda",
    largura: "5xl",
  },
  // Automação é uma seção de Ajustes (AjustesLayout): o mesmo cabeçalho
  "/automacao": {
    titulo: "Ajustes",
    descricao: "Convide pessoas, escolha os modelos de IA e conecte as integrações.",
    formato: "lista",
    estilo: "page-header",
    largura: "5xl",
  },
  "/config": {
    titulo: "Ajustes",
    descricao: "Convide pessoas, escolha os modelos de IA e conecte as integrações.",
    formato: "lista",
    estilo: "page-header",
    largura: "5xl",
  },
};

/** Rotas fora da área logada: o pendente delas não é esta tela. */
const FORA_DA_AREA = ["/login", "/nova-senha", "/conectado", "/onboarding", "/api"];

/** Cabeçalho da tela de destino; só o caminho exato (detalhe de peça ou vídeo fica de fora). */
export function cabecalhoDaRota(pathname: string): Cabecalho | null {
  const caminho = pathname.replace(/\/+$/, "") || "/";
  return CABECALHOS[caminho] ?? null;
}

export function estaNaAreaLogada(pathname: string): boolean {
  return !FORA_DA_AREA.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
