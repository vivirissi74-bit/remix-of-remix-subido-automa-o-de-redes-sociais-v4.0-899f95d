// Trechos marcados com [VERIFICAR] no texto que sai publicado (IA2, revisão de
// 23/11/2026). A contagem por lugar, a frase da recusa e o "Confirmei os dados"
// são os mesmos do servidor (supabase/functions/_shared/verificar-na-peca.ts, sem
// imports); aqui ficam as frases do aviso da página da peça e do diálogo de aprovar.

import {
  emLista,
  lugaresComVerificar,
  type LugarComVerificar,
} from "../../supabase/functions/_shared/verificar-na-peca";

export * from "../../supabase/functions/_shared/verificar-na-peca";

export interface TrechosAVerificar {
  /** quantos marcadores há no que vai ao ar */
  total: number;
  /** quantos não têm o dado ("[VERIFICAR]" sozinho): só reescrevendo */
  semDado: number;
  /** onde, na ordem da peça: "slide 2", "legenda"… */
  onde: string[];
  lugares: LugarComVerificar[];
}

/** Os marcadores [VERIFICAR] no que a peça publica, por formato. null = nenhum. */
export function trechosAVerificar(canal: string, adapted: unknown): TrechosAVerificar | null {
  const lugares = lugaresComVerificar(canal, adapted);
  if (!lugares.length) return null;
  return {
    total: lugares.reduce((soma, l) => soma + l.quantos, 0),
    semDado: lugares.reduce((soma, l) => soma + l.semDado, 0),
    onde: lugares.map((l) => l.onde),
    lugares,
  };
}

/** "3 trechos com [VERIFICAR] para confirmar, em: slide 2, slide 3 e legenda" */
function quantosEOnde(t: TrechosAVerificar): string {
  const quantos = t.total === 1 ? "1 trecho" : `${t.total} trechos`;
  return `${quantos} com [VERIFICAR] para confirmar, em: ${emLista(t.onde)}`;
}

/** A frase do aviso: quantos trechos, onde e o próximo passo (antes de aprovar ou, já aprovada, de publicar). */
export function fraseDosTrechos(
  t: TrechosAVerificar,
  antesDe: "aprovar" | "publicar" = "aprovar",
): string {
  const troque = t.total === 1 ? "confirme ou troque o dado" : "confirme ou troque cada dado";
  return `${quantosEOnde(t)}. Próximo: ${troque} antes de ${antesDe}.`;
}

/** No diálogo de aprovar: quantos e onde, antes do botão. */
export function fraseDosTrechosNoAprovar(t: TrechosAVerificar): string {
  const troque = t.total === 1 ? "Confirme ou troque o dado" : "Confirme ou troque cada dado";
  return `Esta peça ainda tem ${quantosEOnde(t)}. ${troque} antes de aprovar: com o marcador, ela não publica nem agenda.`;
}

/**
 * Por onde se reescreve o trecho sem o dado: o campo da página, o Claude do admin
 * (conectado ou não) ou, para quem não é admin, o admin.
 */
export type CaminhoDaReescrita = "campo" | "claude" | "conectar" | "admin";

/** O marcador sem o dado ("[VERIFICAR]" sozinho) não se confirma: a frase do caminho que resta. */
export function fraseDoSemDado(t: TrechosAVerificar, caminho: CaminhoDaReescrita): string | null {
  if (!t.semDado) return null;
  const quantos = t.semDado === 1 ? "1 trecho está" : `${t.semDado} trechos estão`;
  const como: Record<CaminhoDaReescrita, string> = {
    campo: "reescreva no campo do slide ou da legenda.",
    claude: "peça ao seu Claude para reescrever, com o código da peça que está no topo.",
    conectar: "conecte o Claude no topo da peça e peça a ele para reescrever.",
    admin: "passe o código da peça, que está no topo, a um administrador para ele reescrever.",
  };
  return `${quantos} sem o dado: ${como[caminho]}`;
}
