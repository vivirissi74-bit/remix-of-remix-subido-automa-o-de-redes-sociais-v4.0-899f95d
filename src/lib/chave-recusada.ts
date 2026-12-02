import type { IntegrationId } from "@/lib/integrations";
import {
  carimbaAChave,
  type Carimbo,
  type ChaveRecusada,
  type ProvedorDaChave,
} from "../../supabase/functions/_shared/chave-recusada";

// ---------------------------------------------------------------------------
// Chave de IA recusada na tela (o formato e as frases moram em
// supabase/functions/_shared/chave-recusada.ts). Aqui: qual integração troca a
// chave e o aviso "uma recusa acabou de aparecer", para Ajustes, o seletor de IA
// e a contagem de integrações relerem o carimbo sem recarregar a página.
// ---------------------------------------------------------------------------

/** A integração que guarda a chave de cada provedor (modal de Ajustes › IA e Integrações). */
export const INTEGRACAO_DO_PROVEDOR: Readonly<Record<ProvedorDaChave, IntegrationId>> = {
  openai: "openai",
  anthropic: "anthropic",
  xai: "xai",
};

/**
 * O estado da integração (StatusDot) é de chave salva que o provedor recusa:
 * "Chave expirada" ou "Chave recusada", e o próximo passo é trocá-la.
 */
export const chaveRecusadaNoStatus = (status: string): status is "expirada" | "recusada" =>
  status === "expirada" || status === "recusada";

/**
 * O estado de uma integração com as chaves obrigatórias salvas: alguma delas foi
 * recusada pelo provedor? Então não é "Conectado" (nem conta entre as prontas).
 */
export function estadoDaChaveSalva(
  segredos: readonly string[],
  carimboDe: (segredo: string) => Carimbo | null,
): "expirada" | "recusada" | null {
  const carimbo = segredos.map(carimboDe).find(Boolean);
  if (!carimbo) return null;
  return carimbo.motivo === "chave_expirada" ? "expirada" : "recusada";
}

/** A recusa pede chave nova (e não outro modelo): o botão "Trocar a chave" leva à integração. */
export function trocaAChave(recusa: ChaveRecusada | null): IntegrationId | null {
  if (!recusa || recusa.motivo === "sem_acesso_ao_modelo") return null;
  return INTEGRACAO_DO_PROVEDOR[recusa.provedor];
}

type Ouvinte = () => void;
const ouvintes = new Set<Ouvinte>();
/** Uma releitura por janela, para recusas diferentes aparecendo juntas. */
export const AVISO_INTERVALO_MS = 10_000;
/**
 * A mesma mensagem só avisa de novo depois deste prazo: um erro antigo que fica na
 * tela (histórico, Biblioteca) é traduzido a cada renderização e não pode reler
 * o carimbo a cada 10 s.
 */
export const AVISO_MESMA_MENSAGEM_MS = 5 * 60_000;
let ultimoAviso = 0;
const avisadas = new Map<string, number>();

/**
 * Uma recusa de chave vencida ou inválida chegou à tela: quem mostra o estado da
 * conexão relê o carimbo. Adiado (nunca durante a renderização de quem traduz o
 * erro), no máximo um a cada AVISO_INTERVALO_MS e uma vez por mensagem a cada
 * AVISO_MESMA_MENSAGEM_MS.
 */
export function avisarChaveRecusada(
  recusa: ChaveRecusada,
  mensagem = "",
  agora = Date.now(),
): boolean {
  if (!carimbaAChave(recusa.motivo) || ouvintes.size === 0) return false;
  if (agora - ultimoAviso < AVISO_INTERVALO_MS) return false;
  const anterior = avisadas.get(mensagem);
  if (anterior !== undefined && agora - anterior < AVISO_MESMA_MENSAGEM_MS) return false;
  ultimoAviso = agora;
  avisadas.set(mensagem, agora);
  setTimeout(() => {
    for (const ouvinte of [...ouvintes]) {
      try {
        ouvinte();
      } catch (error) {
        console.error("Ouvinte da chave recusada falhou", error);
      }
    }
  }, 0);
  return true;
}

export function ouvirChaveRecusada(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** Só para teste: volta o intervalo ao começo. */
export function reiniciarAvisoDaChave(): void {
  ultimoAviso = 0;
  avisadas.clear();
}
