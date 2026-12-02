// Vídeos de primeiro uso (docs/videos-primeiro-uso.md, seção 2): quando o vídeo
// de uma ferramenta abre sozinho. Puro, sem rede: o hook `use-primeiro-uso`
// junta os sinais (sessão, papel, contagem no banco, metadado do usuário) e
// pergunta aqui.
//
// Regras (decisões do Samuel, 20/11):
// - só admin vê; quem não é admin nunca vê;
// - por usuário e por ferramenta: o segundo admin também é novo;
// - abre sozinho uma vez só e não há botão para rever: fechar de qualquer jeito
//   grava `visto_em`;
// - sinal desconhecido (carregando ou erro) = não abre (fail-closed).

export type ChaveDoTutorial = "modelo-de-referencia" | "video-com-ia";

export const CHAVES_DOS_TUTORIAIS: readonly ChaveDoTutorial[] = [
  "modelo-de-referencia",
  "video-com-ia",
];

export interface MarcaDoTutorial {
  /** ISO 8601 */
  visto_em: string;
  como: "assistiu" | "pulou";
}

/**
 * Cada vídeo numa chave própria de primeiro nível do `user_metadata`
 * (`tutorial_modelo-de-referencia`): o `updateUser({ data })` do Supabase Auth
 * mescla as chaves de primeiro nível, então gravar um vídeo nunca apaga o outro,
 * nem com duas abas gravando ao mesmo tempo, e não precisa ler antes de gravar.
 */
export function chaveNoMetadado(chave: ChaveDoTutorial): string {
  return `tutorial_${chave}`;
}

/**
 * A marca de um vídeo, sem confiar no formato: a própria pessoa pode editar o
 * metadado, então o que não for uma marca válida conta como não visto.
 */
export function lerVisto(metadado: unknown, chave: ChaveDoTutorial): MarcaDoTutorial | null {
  if (!metadado || typeof metadado !== "object") return null;
  const marca = (metadado as Record<string, unknown>)[chaveNoMetadado(chave)];
  if (!marca || typeof marca !== "object") return null;
  const { visto_em, como } = marca as Record<string, unknown>;
  if (typeof visto_em !== "string" || !visto_em) return null;
  return { visto_em, como: como === "pulou" ? "pulou" : "assistiu" };
}

/** O `data` do `updateUser`: só a chave deste vídeo. */
export function dadoDoVisto(
  chave: ChaveDoTutorial,
  como: MarcaDoTutorial["como"],
  agora: Date = new Date(),
): Record<string, MarcaDoTutorial> {
  return { [chaveNoMetadado(chave)]: { visto_em: agora.toISOString(), como } };
}

/**
 * A tela onde o vídeo abre sozinho. V1: a página do Criar (não o
 * acompanhamento `/criar/<job>` nem o passo do onboarding). V2: Vídeos e o
 * hub de vídeo novo.
 */
export function ehRotaDeEntrada(chave: ChaveDoTutorial, caminho: string): boolean {
  const limpo = caminho.replace(/\/+$/, "") || "/";
  if (chave === "modelo-de-referencia") return limpo === "/criar";
  return limpo === "/videos" || limpo === "/videos/novo";
}

export interface SinaisDoPrimeiroUso {
  logado: boolean;
  /** `undefined` enquanto o papel carrega */
  admin: boolean | undefined;
  /** já usou a ferramenta (modelo ou vídeo criado por ela); `undefined` = não se sabe */
  usou: boolean | undefined;
  /** já viu ou pulou, lido do servidor; `undefined` = não se sabe */
  visto: boolean | undefined;
  caminho: string;
}

/** O vídeo abre sozinho agora? Qualquer sinal desconhecido responde não. */
export function mostrarSozinho(chave: ChaveDoTutorial, s: SinaisDoPrimeiroUso): boolean {
  return (
    s.logado &&
    s.admin === true &&
    s.usou === false &&
    s.visto === false &&
    ehRotaDeEntrada(chave, s.caminho)
  );
}
