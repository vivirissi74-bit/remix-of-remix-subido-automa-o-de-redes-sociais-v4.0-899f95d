import type { RealtimeChannel } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { haTrabalho, ouvirTrabalho } from "@/lib/trabalho-ativo";

/**
 * Um canal do Realtime por aba (lentidão L4, 21/11/2026). Antes cada tela abria o
 * seu (até 9 assinaturas no banco com 2 abas), sempre ligados. Agora os hooks
 * pedem a tabela aqui; o canal único escuta só as tabelas pedidas, uma
 * assinatura por tabela, e só enquanto há trabalho em andamento
 * (`trabalho-ativo.ts`). Ouvinte `sempre` (a tela de UM item aberto) mantém a
 * tabela dele ligada mesmo sem trabalho, enquanto a tela estiver aberta.
 */

export type EventoRealtime = "*" | "INSERT" | "UPDATE" | "DELETE";

export interface PayloadRealtime {
  eventType: string;
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}

interface Ouvinte {
  tabela: string;
  evento: EventoRealtime;
  sempre: boolean;
  fn: (payload: PayloadRealtime) => void;
}

const ouvintes = new Set<Ouvinte>();
let canal: RealtimeChannel | null = null;
let tabelasDoCanal = "";
let conectado = false;
const ouvintesDoEstado = new Set<() => void>();
let agendado = false;
let geracao = 0;

function tabelasDesejadas(): string[] {
  const trabalho = haTrabalho();
  const set = new Set<string>();
  for (const o of ouvintes) if (trabalho || o.sempre) set.add(o.tabela);
  return [...set].sort();
}

function mudarConectado(v: boolean) {
  if (conectado === v) return;
  conectado = v;
  for (const o of ouvintesDoEstado) o();
}

function despachar(tabela: string, payload: PayloadRealtime) {
  for (const o of ouvintes) {
    if (o.tabela !== tabela) continue;
    if (o.evento !== "*" && o.evento !== payload.eventType) continue;
    o.fn(payload);
  }
}

/** Abre, troca ou fecha o canal conforme as tabelas pedidas agora. */
function reconciliar() {
  agendado = false;
  const desejadas = tabelasDesejadas();
  const chave = desejadas.join(",");
  if (chave === tabelasDoCanal) return;
  if (canal) {
    void supabase.removeChannel(canal);
    canal = null;
  }
  tabelasDoCanal = chave;
  mudarConectado(false);
  if (!desejadas.length) return;
  const minha = ++geracao;
  // nome novo a cada troca: canal de mesmo nome é o MESMO objeto no cliente
  let novo = supabase.channel(`central-${minha}-${Math.random().toString(36).slice(2, 8)}`);
  for (const tabela of desejadas) {
    novo = novo.on(
      "postgres_changes" as never,
      { event: "*", schema: "public", table: tabela },
      (payload: PayloadRealtime) => despachar(tabela, payload),
    );
  }
  canal = novo;
  novo.subscribe((status) => {
    if (minha !== geracao) return;
    mudarConectado(status === "SUBSCRIBED");
  });
}

function agendar() {
  if (agendado) return;
  agendado = true;
  // junta as montagens de uma mesma tela numa troca só de canal
  queueMicrotask(reconciliar);
}

ouvirTrabalho(agendar);

/**
 * Escuta uma tabela pelo canal único. Devolve a função que para de escutar.
 * `sempre`: só para a tela de um item aberto (escuta mesmo sem trabalho).
 */
export function ouvirTabela(
  tabela: string,
  evento: EventoRealtime,
  fn: (payload: PayloadRealtime) => void,
  opcoes: { sempre?: boolean } = {},
): () => void {
  const o: Ouvinte = { tabela, evento, fn, sempre: Boolean(opcoes.sempre) };
  ouvintes.add(o);
  agendar();
  return () => {
    ouvintes.delete(o);
    agendar();
  };
}

/** O canal está conectado (com as tabelas pedidas)? */
export function realtimeConectado(): boolean {
  return conectado;
}

export function ouvirEstadoDoRealtime(fn: () => void): () => void {
  ouvintesDoEstado.add(fn);
  return () => {
    ouvintesDoEstado.delete(fn);
  };
}

/** Só para testes: quais tabelas o canal escutaria agora. */
export function tabelasAgora(): string[] {
  return tabelasDesejadas();
}
