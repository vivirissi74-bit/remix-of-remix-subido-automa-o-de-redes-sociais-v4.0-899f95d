import { useEffect, useState } from "react";

// ---------------------------------------------------------------------------
// Item do Contexto preso em "Processando". O processamento costuma levar até
// dois minutos; se ele não começa ou morre no meio, o item ficava em
// "Processando" para sempre, com o "Processar de novo" desligado. Depois de
// STUCK_AFTER_MINUTES sem mudança, a tela diz que parou e libera o botão (o
// servidor aceita o reprocesso de item parado).
// ---------------------------------------------------------------------------

/** Minutos em "Processando", sem mudança, até a tela tratar como parado. */
export const STUCK_AFTER_MINUTES = 3;

export interface ProcessingState {
  /** está em "Processando" há mais tempo que o normal */
  stuck: boolean;
  /** minutos inteiros desde a última mudança do item (0 se a data não for lida) */
  minutes: number;
}

/**
 * Estado de espera de um item, pela última mudança dele (`updated_at`, ou
 * `created_at` quando não houver). Só item em "processing" pode estar parado.
 */
export function processingState(
  item: { status: string; updated_at?: string | null; created_at?: string | null },
  now: number,
): ProcessingState {
  if (item.status !== "processing") return { stuck: false, minutes: 0 };
  const since = Date.parse(item.updated_at ?? item.created_at ?? "");
  if (!Number.isFinite(since)) return { stuck: false, minutes: 0 };
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  return { stuck: minutes >= STUCK_AFTER_MINUTES, minutes };
}

/** "há 1 minuto" / "há 12 minutos" / "há 2 horas", para a frase do aviso. */
export function waitLabel(minutes: number): string {
  if (minutes < 60) return `há ${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `há ${hours} ${hours === 1 ? "hora" : "horas"}`;
  const days = Math.floor(hours / 24);
  return `há ${days} dias`;
}

/** Relógio que anda sozinho enquanto `active`, para a espera virar "parou" sem recarregar. */
export function useNow(active: boolean, everyMs = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [active, everyMs]);
  return now;
}
