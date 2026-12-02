// Volta da autorização do Zernio. A autorização abre numa aba nova; quando o
// Zernio devolve essa aba para /conectado, ela avisa a aba do app pelo
// BroadcastChannel e se fecha. A aba do app atualiza a lista de contas sozinha
// e a pessoa segue no mesmo passo — sem "volte e clique em Atualizar".

const CHANNEL = "ce-zernio-connected";

export interface ZernioConnected {
  platform: string | null;
  username: string | null;
}

/** Rota que recebe a volta do Zernio (src/routes/conectado.tsx). */
export function zernioReturnUrl(): string {
  return `${window.location.origin}/conectado`;
}

export function announceZernioConnected(payload: ZernioConnected): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(payload);
  channel.close();
}

/** Escuta contas conectadas em outra aba; devolve a função que para de escutar. */
export function onZernioConnected(listener: (payload: ZernioConnected) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<ZernioConnected>) => listener(event.data);
  return () => channel.close();
}

/**
 * A conta autorizada chegou na lista do Zernio? A volta (/conectado) só traz a
 * rede e, às vezes, o @ — o "conectado" só vale quando a conta aparece na
 * lista que o sistema lê. Com @, confere o @; sem @, basta uma conta nova
 * dessa rede (comparada com a lista de antes da autorização).
 */
export function accountArrived(
  accounts: { accountId: string; platform: string; username: string | null }[],
  connected: ZernioConnected,
  before: string[],
): boolean {
  const platform = connected.platform?.toLowerCase() ?? null;
  const handle = connected.username?.replace(/^@/, "").toLowerCase() ?? null;
  return accounts.some((a) => {
    if (platform && a.platform.toLowerCase() !== platform) return false;
    if (handle) return (a.username ?? "").replace(/^@/, "").toLowerCase() === handle;
    return !before.includes(a.accountId);
  });
}

// ── F6b de docs/plano-multicontas.md: o desfecho da volta, dito de verdade ───

export interface ContaDaLista {
  accountId: string;
  platform: string;
  username: string | null;
  status?: string;
}

/**
 * O que aconteceu na volta da autorização, comparando com a lista DE ANTES (id e @):
 * - `nova`: id novo e @ novo naquela rede (conta conectada);
 * - `fora_do_plano`: conta nova, mas acima do limite do plano do Zernio;
 * - `mesmo`: o @ que voltou (ou o @ da conta de id novo) já estava conectado: a
 *   pessoa autorizou a mesma conta de novo;
 * - `esperando`: ainda não dá para dizer (sem @ e nenhuma conta nova na lista; o
 *   Zernio leva alguns segundos). Depois das tentativas, vira "nada chegou".
 */
export type DesfechoDaVolta =
  | { tipo: "nova" | "fora_do_plano" | "mesmo"; conta: ContaDaLista }
  | { tipo: "esperando" };

const arroba = (u: string | null | undefined) => (u ?? "").replace(/^@+/, "").toLowerCase();

export function desfechoDaVolta(
  depois: readonly ContaDaLista[],
  volta: ZernioConnected,
  antes: readonly ContaDaLista[],
): DesfechoDaVolta {
  const rede = volta.platform?.toLowerCase() ?? null;
  const daRede = (c: ContaDaLista) => !rede || c.platform.toLowerCase() === rede;
  const idsAntes = new Set(antes.map((c) => c.accountId));
  const arrobasAntes = new Set(
    antes
      .filter(daRede)
      .map((c) => arroba(c.username))
      .filter(Boolean),
  );
  const handle = arroba(volta.username);

  // a volta trouxe o @ e ele já estava conectado: a mesma conta de novo, com id igual ou novo
  if (handle && arrobasAntes.has(handle)) {
    const conta =
      depois.find(
        (c) => daRede(c) && arroba(c.username) === handle && !idsAntes.has(c.accountId),
      ) ??
      depois.find((c) => daRede(c) && arroba(c.username) === handle) ??
      antes.find((c) => daRede(c) && arroba(c.username) === handle)!;
    return { tipo: "mesmo", conta };
  }

  const novas = depois.filter((c) => daRede(c) && !idsAntes.has(c.accountId));
  const candidata = handle ? novas.find((c) => arroba(c.username) === handle) : novas[0];
  if (!candidata) return { tipo: "esperando" };
  // id novo com um @ que já estava: reautorizou a mesma conta e o Zernio trocou o id
  if (candidata.username && arrobasAntes.has(arroba(candidata.username))) {
    return { tipo: "mesmo", conta: candidata };
  }
  return { tipo: candidata.status === "over_limit" ? "fora_do_plano" : "nova", conta: candidata };
}

// ── Reconectar: a volta fala de uma conta que já estava ─────────────────────

/**
 * O desfecho da volta de "Reconectar" (`alvo` = a conta que pediu a reconexão). Nela, a
 * mesma conta voltar É o sucesso:
 * - `reconectada`: a mesma conta voltou, com o mesmo id ou com um id novo (o Zernio pode
 *   recriar a conta), ou a lista continua com ela (o Zernio renovou a autorização no
 *   lugar). `porPermanencia`: só a permanência do alvo na lista diz isso (a volta não
 *   trouxe @ e nenhum id novo apareceu); o hook relê mais uma vez antes de aceitar, caso
 *   o Zernio ainda esteja listando a conta recriada;
 * - `outra`: a pessoa autorizou outra conta que já estava conectada (o @ difere do alvo);
 * - `nova` / `fora_do_plano`: chegou uma conta nova, com @ diferente do alvo;
 * - `esperando`: nada ainda. `pedeReconexao`: o alvo continua na lista, mas a lista
 *   relida ainda o marca como sem acesso (status "reconnect"); depois das releituras,
 *   vira "a conta voltou, mas ainda pede reconexão", nunca um falso sucesso.
 * A volta de outra rede (ou a conta achada noutra rede) não é desta reconexão: esperando.
 * A conta de todo desfecho está na lista de agora (`depois`).
 */
export type DesfechoDaReconexao =
  | { tipo: "reconectada"; conta: ContaDaLista; porPermanencia: boolean }
  | { tipo: "outra" | "nova" | "fora_do_plano"; conta: ContaDaLista }
  | { tipo: "esperando"; pedeReconexao?: boolean };

const redeDe = (platform: string | null | undefined) => (platform ?? "").toLowerCase();

/**
 * A volta (/conectado) é de outra rede que não a da conta que pediu a reconexão: um
 * aviso de outra autorização (outra aba, outra conta), que esta reconexão ignora.
 * Sem a rede na volta, não dá para dizer: não é de outra rede.
 */
export function voltaDeOutraRede(volta: ZernioConnected, alvo: ContaDaLista): boolean {
  return !!volta.platform && redeDe(volta.platform) !== redeDe(alvo.platform);
}

/**
 * Esta aba trata o aviso de /conectado? Só a aba armada (a que abriu a autorização e
 * ainda não tratou uma volta) e, ao reconectar, só a volta da rede da conta (`alvo`).
 * Quem trata desarma; conectar de novo (ou "Tentar de novo") arma outra vez.
 */
export function trataAVolta(
  armado: boolean,
  alvo: ContaDaLista | null,
  volta: ZernioConnected,
): boolean {
  return armado && !(alvo && voltaDeOutraRede(volta, alvo));
}

export function desfechoDaReconexao(
  depois: readonly ContaDaLista[],
  volta: ZernioConnected,
  antes: readonly ContaDaLista[],
  alvo: ContaDaLista,
): DesfechoDaReconexao {
  if (voltaDeOutraRede(volta, alvo)) return { tipo: "esperando" };
  // sem a rede na volta, a da conta que pediu: uma conta nova de outra rede não é esta
  const desfecho = desfechoDaVolta(
    depois,
    { ...volta, platform: volta.platform ?? alvo.platform },
    antes,
  );
  if (desfecho.tipo !== "esperando" && redeDe(desfecho.conta.platform) !== redeDe(alvo.platform)) {
    return { tipo: "esperando" };
  }
  const doAlvo = arroba(alvo.username);
  // dá para dizer que é outra conta só quando os dois @ existem e diferem
  const outra = (c: ContaDaLista) =>
    !!doAlvo && !!arroba(c.username) && arroba(c.username) !== doAlvo;
  if (desfecho.tipo === "mesmo") {
    // a conta tem de estar na lista de agora (é dela que a tela lê): senão, ainda esperando
    if (!depois.some((c) => c.accountId === desfecho.conta.accountId)) return { tipo: "esperando" };
    return outra(desfecho.conta)
      ? { tipo: "outra", conta: desfecho.conta }
      : { tipo: "reconectada", conta: desfecho.conta, porPermanencia: false };
  }
  if (desfecho.tipo === "nova" || desfecho.tipo === "fora_do_plano") {
    // id novo da mesma rede: a mesma conta recriada pelo Zernio, salvo com outro @
    return outra(desfecho.conta)
      ? { tipo: desfecho.tipo, conta: desfecho.conta }
      : { tipo: "reconectada", conta: desfecho.conta, porPermanencia: false };
  }
  // a volta trouxe outro @ que ainda não está na lista: não é a permanência do alvo
  const daVolta = arroba(volta.username);
  if (daVolta && doAlvo && daVolta !== doAlvo) return { tipo: "esperando" };
  const mesma = depois.find((c) => c.accountId === alvo.accountId);
  if (!mesma) return { tipo: "esperando" };
  // só a permanência não prova nada se a lista ainda diz que a conta perdeu o acesso
  if (mesma.status === "reconnect") return { tipo: "esperando", pedeReconexao: true };
  return { tipo: "reconectada", conta: mesma, porPermanencia: true };
}

/** Releituras espaçadas (o Zernio leva alguns segundos para gravar): para no primeiro `pronto`. */
export const RELEITURAS = 4;
export const ESPERA_ENTRE_RELEITURAS_MS = 2500;

export async function releituras<T>(
  ler: (tentativa: number) => Promise<T>,
  pronto: (resultado: T) => boolean,
  tentativas = RELEITURAS,
  esperaMs = ESPERA_ENTRE_RELEITURAS_MS,
): Promise<T> {
  let resultado = await ler(0);
  for (let tentativa = 1; tentativa < tentativas && !pronto(resultado); tentativa++) {
    await new Promise((resolve) => setTimeout(resolve, esperaMs));
    resultado = await ler(tentativa);
  }
  return resultado;
}
