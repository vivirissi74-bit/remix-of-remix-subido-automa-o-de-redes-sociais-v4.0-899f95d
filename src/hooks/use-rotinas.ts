import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { isJobActive, kickDirector, type DirectorJob } from "@/hooks/use-director-jobs";
import { supabase } from "@/integrations/supabase/client";
import { videosKeys } from "@/queries/videos";
import { useTrabalhoAtivo } from "@/hooks/use-trabalho-ativo";
import { avisarTrabalho, definirFonte } from "@/lib/trabalho-ativo";
import { telaJaAbriu } from "@/hooks/use-depois-de-abrir";
import { CONFERE_BATIMENTO_MS, esperaDoBatimento, podeBater, videosParados } from "@/lib/rotinas";

// ---------------------------------------------------------------------------
// O app é o relógio da instância (decisão do Samuel, 12/11/2026). Enquanto
// qualquer pessoa logada está com ele aberto, o batimento chama
// acionar_motores(): motor de vídeo, edição e conferência quando há trabalho, e
// as leituras do Radar e das métricas quando venceram. A reserva de vez fica no
// banco (sem disparo em dobro, nem com várias abas, nem com agendamento opcional).
// Nada disso aparece na tela; só o defeito real (useVideosParados).
// As funções novas ainda não estão nos tipos gerados do banco: daí o `as never`.
// ---------------------------------------------------------------------------

interface RespostaDoMotor {
  ativos?: boolean;
  videos?: boolean;
  endereco?: boolean;
}

/** Evento que acorda o batimento na hora (um vídeo acabou de ser criado ou retomado). */
export const ACORDAR_MOTOR = "ce:acordar-motor";

/** As etapas em que o motor de vídeo trabalha (as mesmas de acionar_motores). */
const MOTOR_STATUSES = [
  "queued",
  "planning",
  "plan_ready",
  "tts",
  "keyframes",
  "videos",
  "muxing",
  "concatenating",
  "bed",
  "assembling",
  "mastering",
  "publishing",
] as const;

/** Há vídeo em produção? Leitura leve, usada só quando o banco não respondeu. */
async function haVideoAtivo(): Promise<boolean> {
  const { count } = await supabase
    .from("director_jobs")
    .select("id", { count: "exact", head: true })
    .in("status", [...MOTOR_STATUSES]);
  return (count ?? 0) > 0;
}

/**
 * Uma batida: pede ao banco para acionar o que estiver atrasado. O banco confere
 * se há trabalho e limita a frequência (reserva por rotina). Se o banco não tiver
 * a função ou ainda não souber o próprio endereço, o app chama o motor de vídeo
 * direto, com a sessão de quem está logado. Devolve se há trabalho em andamento.
 */
export async function baterMotor(): Promise<boolean> {
  const { data, error } = await supabase.rpc("acionar_motores" as never);
  if (error) {
    const ativo = await haVideoAtivo().catch(() => false);
    if (ativo) await kickDirector();
    return ativo;
  }
  const resposta = (data ?? {}) as RespostaDoMotor;
  if (resposta.videos && resposta.endereco === false) await kickDirector();
  return Boolean(resposta.ativos);
}

/** Batimento do motor: um lugar só (layout da área logada). */
export function useBatimentoDoMotor(enabled: boolean): void {
  const estado = useRef({ ultimaMs: 0, emCurso: false, esperaMs: 0 });

  useEffect(() => {
    if (!enabled) return;
    appAbertoDesde ??= Date.now();
    const atual = estado.current;
    let vivo = true;

    const conferir = () => {
      // a primeira batida espera a tela abrir (L5): o motor não é o que a pessoa
      // veio ver, e a abertura não disputa o backend com ele
      if (!telaJaAbriu()) return;
      const visivel = document.visibilityState === "visible";
      if (!podeBater({ ...atual, visivel, agoraMs: Date.now() })) return;
      atual.emCurso = true;
      atual.ultimaMs = Date.now();
      void baterMotor()
        .catch(() => false)
        .then((haTrabalho) => {
          if (!vivo) return;
          // o motor diz se há vídeo, edição ou conferência andando (liga o Realtime)
          definirFonte("motor", haTrabalho);
          atual.esperaMs = esperaDoBatimento(haTrabalho);
        })
        .finally(() => {
          atual.emCurso = false;
        });
    };
    // vídeo novo ou retomado: a próxima batida segue o ritmo de quem tem trabalho
    const acordar = () => {
      atual.esperaMs = esperaDoBatimento(true);
      avisarTrabalho();
    };

    conferir();
    const timer = window.setInterval(conferir, CONFERE_BATIMENTO_MS);
    document.addEventListener("visibilitychange", conferir);
    window.addEventListener(ACORDAR_MOTOR, acordar);
    return () => {
      vivo = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", conferir);
      window.removeEventListener(ACORDAR_MOTOR, acordar);
    };
  }, [enabled]);
}

/** Desde quando o app está aberto nesta aba (o aviso de vídeo parado só vale depois de 3 min). */
let appAbertoDesde: number | null = null;
export function appAbertoDesdeMs(): number {
  return appAbertoDesde ?? Date.now();
}

/** Vídeos em produção parados há mais de 15 min mesmo com o app aberto (só admin vê o aviso). */
export function useVideosParados(enabled: boolean) {
  // só reler com trabalho andando (L4): sem vídeo no motor, nada pode parar
  const trabalho = useTrabalhoAtivo();
  const query = useQuery({
    queryKey: videosKeys.parados(),
    // vídeo parado é vídeo no motor, e vídeo no motor liga o trabalho: sem
    // trabalho não há o que procurar, e a abertura não lê nada aqui (L5)
    enabled: enabled && trabalho,
    refetchInterval: trabalho ? 60_000 : false,
    queryFn: async (): Promise<DirectorJob[]> => {
      const { data, error } = await supabase
        .from("director_jobs")
        .select("*")
        .is("config->>excluido_em", null)
        .in("status", [...MOTOR_STATUSES]);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as DirectorJob[];
    },
  });
  const ativos = trabalho ? (query.data ?? []).filter((job) => isJobActive(job)) : [];
  return videosParados(ativos, Date.now(), appAbertoDesdeMs());
}
