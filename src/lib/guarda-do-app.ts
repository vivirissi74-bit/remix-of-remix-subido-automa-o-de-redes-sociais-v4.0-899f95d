import type { QueryClient } from "@tanstack/react-query";

/**
 * Guarda da área logada sem ida ao banco a cada troca de tela (lentidão L3,
 * 21/11/2026, docs/diagnostico-lentidao.md).
 *
 * O `beforeLoad` do layout `_app` roda em TODA navegação. Ele lia o papel
 * (`user_roles`) e o progresso do onboarding (`app_settings`) antes de trocar a
 * tela: 0,3 a 0,7 s com o servidor bem, segundos com ele lento, e nesse tempo a
 * URL mudava e a tela ficava parada.
 *
 * O guarda só pode mandar ao onboarding um admin com a configuração mínima
 * incompleta. Com o onboarding já com o mínimo, a resposta não muda numa troca de
 * tela: ela fica guardada por conta, por alguns minutos (recarregar confere de
 * novo). Instância sem o mínimo segue conferida toda vez. "Recomeçar a
 * configuração" (Ajustes) leva ao onboarding pela própria navegação e chama
 * `esquecerLiberacao`; outra aba aberta percebe ao recarregar, ou na segunda
 * troca de tela depois do fim do prazo (a primeira dispara a releitura).
 */

/** Por quanto tempo a liberação vale sem reler (troca de tela, não recarga). */
export const LIBERACAO_VALE_MS = 5 * 60_000;

interface Liberacao {
  userId: string;
  ate: number;
}

let liberacao: Liberacao | null = null;

/** A conta já foi liberada há pouco? Então a troca de tela não lê o banco. */
export function contaLiberada(userId: string, agora: number = Date.now()): boolean {
  return liberacao !== null && liberacao.userId === userId && agora < liberacao.ate;
}

/**
 * A conta foi liberada nesta aba, mas o prazo venceu? Então a troca segue na hora
 * e a conferência roda em segundo plano (a tela não fica parada esperando o banco).
 */
export function liberacaoVencida(userId: string, agora: number = Date.now()): boolean {
  return liberacao !== null && liberacao.userId === userId && agora >= liberacao.ate;
}

/** Guarda que a conta está liberada (o onboarding tem o mínimo). */
export function liberarConta(userId: string, agora: number = Date.now()): void {
  liberacao = { userId, ate: agora + LIBERACAO_VALE_MS };
}

/**
 * Relê em segundo plano se a conta segue liberada. A resposta só vale se a
 * liberação ainda for a mesma de quando a releitura começou: um "Recomeçar a
 * configuração" no meio do caminho não é desfeito por uma resposta antiga.
 */
export async function revalidarLiberacao(
  userId: string,
  ler: () => Promise<{ unknown: boolean; liberada: boolean }>,
): Promise<void> {
  const vista = liberacao;
  const { unknown, liberada } = await ler();
  if (unknown || liberacao !== vista) return;
  if (liberada) liberarConta(userId);
  else esquecerLiberacao();
}

/** Esquece a liberação (recomeçar a configuração). */
export function esquecerLiberacao(): void {
  liberacao = null;
}

/** Por quanto tempo o papel lido vale sem reler (o mesmo staleTime do `useIsAdmin`). */
export const ADMIN_VALE_MS = 5 * 60_000;

/** Chave do papel de admin no React Query, a mesma do `useIsAdmin`. */
export function chaveDoAdmin(userId: string) {
  return ["roles", "is-admin", userId] as const;
}

/**
 * Guarda de rota de admin (Ajustes, Automação) sem ir ao banco a cada troca ou
 * passar de mouse: usa o papel que o menu já leu (`useIsAdmin`, 5 min). Só um
 * "é admin" guardado pula a leitura; sem cache, ou com "não é admin" (que pode
 * ter sido uma falha de rede), lê de novo e guarda só um "é admin".
 */
export async function adminConfirmado(
  queryClient: QueryClient,
  userId: string,
  ler: (userId: string) => Promise<boolean>,
  agora: number = Date.now(),
): Promise<boolean> {
  const chave = chaveDoAdmin(userId);
  // o "é admin" do cache só vale enquanto novo (o mesmo prazo do menu): um admin
  // rebaixado deixa de ver Ajustes na troca de tela seguinte ao prazo, sem recarregar
  const estado = queryClient.getQueryState(chave);
  if (estado?.data === true && agora - estado.dataUpdatedAt < ADMIN_VALE_MS) return true;
  // a leitura é da conta que a guarda confere: se a sessão já for outra, é "não"
  const admin = await ler(userId);
  // só o "é admin" vai para o cache do menu: um "não" pode ser falha de rede e
  // esconderia os itens de admin por 5 min
  if (admin) queryClient.setQueryData(chave, true);
  return admin;
}
