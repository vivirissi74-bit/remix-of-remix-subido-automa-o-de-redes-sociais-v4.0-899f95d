// automation-tick — motor automático de conteúdo (ponto 7 do plano docs/14).
//
// Deploy config: verify_jwt = false (público; autentica x-cron-secret OU JWT
// admin — mesmo desenho do director-advance).
//
// Chamado de hora em hora por pg_cron. Para cada gatilho habilitado, verifica
// quantas peças já foram geradas HOJE por ele e, se estiver abaixo da cota,
// dispara UMA geração.
//
// DECISÃO DE PRODUTO: gera e ENFILEIRA. Nada é aprovado nem publicado sozinho —
// a peça cai na Biblioteca em "Em revisão" como qualquer outra.
//
// Uma geração por tick por gatilho, de propósito: a saga é cara e demorada, e
// espalhar ao longo do dia é melhor do que despejar a cota inteira às 7h.

import { handlePreflight, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { createServiceClient, getUser } from "../_shared/supabase.ts";
import { runSaga } from "../_shared/saga.ts";
import type { ChannelType } from "../_shared/types.ts";
import { segredoIgual } from "../_shared/segredo-igual.ts";
import { inicioDoDiaSaoPaulo } from "./dia.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

import { canaisDoGatilho } from "./canais.ts";
import { lerFormatosDasContas } from "../_shared/formatos-das-contas.ts";

type Service = ReturnType<typeof createServiceClient>;

/** F5: os formatos das contas que publicam (o padrão), lidos uma vez por execução. */
let padraoDoTick: Promise<ChannelType[]> | null = null;
function canaisLigados(service: Service): Promise<ChannelType[]> {
  padraoDoTick ??= lerFormatosDasContas(service);
  return padraoDoTick;
}

interface Trigger {
  id: string;
  name: string;
  enabled: boolean;
  account_id: string | null;
  family: string;
  per_day: number;
  source: "radar" | "acervo" | "tema";
  theme: string | null;
  created_by: string | null;
}

/**
 * Quantas tentativas este gatilho já fez hoje (a verdade vive no log de runs).
 * A cota é de tentativas, não de entregas.
 */
async function geradasHoje(service: Service, triggerId: string): Promise<number> {
  const inicioDoDia = inicioDoDiaSaoPaulo();
  const { count } = await service
    .from("automation_runs")
    .select("id", { count: "exact", head: true })
    .eq("trigger_id", triggerId)
    // 'started' conta: uma saga em voo já consumiu a vaga do dia. 'error' conta:
    // sem ela, um gatilho cuja geração sempre falha dispararia uma saga paga a
    // cada hora (até 24 por dia).
    .in("status", ["started", "ok", "error"])
    .gte("created_at", inicioDoDia.toISOString());
  return count ?? 0;
}

/**
 * Pauta do disparo. 'radar' pega a notícia nova mais recente; 'acervo' pega um
 * case do contexto; 'tema' usa o texto fixo do gatilho.
 */
async function montarBriefing(
  service: Service,
  trigger: Trigger,
): Promise<{ prompt: string; rssItemId?: string } | null> {
  if (trigger.source === "tema") {
    const tema = trigger.theme?.trim();
    return tema ? { prompt: tema } : null;
  }

  if (trigger.source === "radar") {
    const { data } = await service
      .from("rss_items")
      .select("id, title, description, link")
      .is("used_in_job_id", null)
      .is("dismissed_at", null)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(1);
    const item = data?.[0] as
      { id: string; title: string; description?: string | null; link: string } | undefined;
    if (!item) return null;
    return {
      rssItemId: item.id,
      prompt:
        `Notícia: ${item.title}\n\n` +
        (item.description ? `Resumo: ${item.description}\n\n` : "") +
        `Fonte: ${item.link}\n\n` +
        "Escreva uma peça que explique o que esta notícia muda na prática para quem acompanha o tema.",
    };
  }

  // 'acervo' (legado: o Contexto saiu em 23/11/2026): um tema genérico, sem acervo.
  return {
    prompt:
      "Escreva uma peça sobre um problema real de quem acompanha esta conta, com um exemplo " +
      "concreto (sem inventar número), e termine com um convite para conversar.",
  };
}

async function dispararGatilho(service: Service, trigger: Trigger): Promise<void> {
  const feitas = await geradasHoje(service, trigger.id);
  if (feitas >= trigger.per_day) return;

  if (trigger.family === "video_curto_vertical") {
    // o motor antigo de Reel saiu (13/11/2026): vídeo se cria em Vídeos. Desliga o
    // gatilho uma vez (sem repetir o aviso a cada hora) e deixa o motivo no histórico.
    await service.from("automation_triggers").update({ enabled: false }).eq("id", trigger.id);
    await service.from("automation_runs").insert({
      trigger_id: trigger.id,
      status: "skipped",
      detail: "Gatilho desligado: vídeo agora se cria em Vídeos. Crie um gatilho com outro formato.",
    });
    return;
  }
  const canais = canaisDoGatilho(trigger.family, await canaisLigados(service));
  const briefing = await montarBriefing(service, trigger);
  if (!briefing) {
    await service.from("automation_runs").insert({
      trigger_id: trigger.id,
      status: "skipped",
      detail:
        trigger.source === "radar"
          ? "Nenhuma notícia nova no radar."
          : "Gatilho sem tema definido.",
    });
    return;
  }

  const { data: job, error } = await service
    .from("generation_jobs")
    .insert({
      prompt: briefing.prompt,
      status: "created",
      created_by: trigger.created_by,
      // os canais da família ficam no job: a retomada (vigia, tentar de novo) lê daqui
      ...(canais.length > 0 ? { timings: { requested_channel_types: canais } } : {}),
    })
    .select("id")
    .maybeSingle();

  if (error || !job) {
    await service.from("automation_runs").insert({
      trigger_id: trigger.id,
      status: "error",
      detail: `Não foi possível criar o job: ${error?.message ?? "sem id"}`,
    });
    return;
  }

  // A run nasce 'started' e só vira 'ok' quando a saga CHEGA à fila de revisão.
  // Marcar 'ok' no insert do job contava como entregue algo que ainda podia
  // falhar — e, pior, queimava a cota do dia por uma peça que nunca existiu.
  const { data: run } = await service
    .from("automation_runs")
    .insert({
      trigger_id: trigger.id,
      job_id: job.id,
      status: "started",
      detail: `Gatilho "${trigger.name}" — ${trigger.family}`,
    })
    .select("id")
    .maybeSingle();
  const runId = (run as { id: string } | null)?.id ?? null;

  await service
    .from("automation_triggers")
    .update({ last_run_at: new Date().toISOString() })
    .eq("id", trigger.id);

  // Vincula a notícia ao job, como faz a criação manual vinda do Radar.
  if (briefing.rssItemId) {
    await service.from("rss_items").update({ used_in_job_id: job.id }).eq("id", briefing.rssItemId);
  }

  // Os canais da família vão por parâmetro e também ficam em timings do job
  // (acima), como na criação manual.
  const saga = runSaga(job.id, {
    from: "classifying",
    revezar: true,
    ...(canais.length > 0 ? { requested_channel_types: canais } : {}),
  })
    .then(async (status) => {
      // O motor é AUTÔNOMO: um job parado em awaiting_angle nunca chega à fila,
      // e ninguém está olhando para escolher. Escolhe o primeiro ângulo, que é
      // o mesmo default da criação manual quando o roteador não pede escolha.
      if (status === "awaiting_angle") {
        const { data: atual } = await service
          .from("generation_jobs")
          .select("classification")
          .eq("id", job.id)
          .maybeSingle();
        const angulos = (atual?.classification as { angles?: unknown[] } | null)?.angles;
        const primeiro = Array.isArray(angulos) ? angulos[0] : null;
        if (primeiro) {
          // Mesmo caminho do resume-job: grava o ângulo no job e retoma em
          // retrieving (o ângulo mora na linha, não nas opções da saga).
          await service
            .from("generation_jobs")
            .update({ selected_angle: primeiro })
            .eq("id", job.id);
          return await runSaga(job.id, { from: "retrieving", revezar: true });
        }
      }
      return status;
    })
    .then(async (status) => {
      // seguiu em outro processo (revezamento): quem terminar fecha a execução
      // pelo job (saga), e até lá ela conta na cota do dia como "started"
      if (status === "revezado") return;
      const ok = status === "awaiting_review" || status === "done";
      if (runId) {
        await service
          .from("automation_runs")
          .update({
            status: ok ? "ok" : "error",
            detail: ok
              ? `Gatilho "${trigger.name}" — peça na fila de revisão`
              : `Gatilho "${trigger.name}" — a geração terminou em "${status}"`,
          })
          .eq("id", runId);
      }
    })
    .catch(async (err) => {
      console.error(`[automation] saga do job ${job.id} falhou:`, err);
      if (runId) {
        await service
          .from("automation_runs")
          .update({
            status: "error",
            detail: (err instanceof Error ? err.message : String(err)).slice(0, 300),
          })
          .eq("id", runId);
      }
    });

  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(saga);
  else await saga;
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const service = createServiceClient();

  // Autenticação igual à do Diretor: segredo do cron OU admin logado (para
  // "rodar agora" pela interface).
  let autorizado = false;
  const segredo = req.headers.get("x-cron-secret");
  if (segredo) {
    const { data } = await service.rpc("get_vault_secret", { _name: "VIDEO_CRON_SECRET" });
    autorizado = segredoIgual(segredo, data);
  }
  if (!autorizado) {
    const user = await getUser(req);
    if (user) {
      const { data: isAdmin } = await service.rpc("has_role", {
        _user_id: user.id,
        _role: "admin",
      });
      autorizado = Boolean(isAdmin);
    }
  }
  if (!autorizado) return errorResponse(401, "unauthorized", "x-cron-secret ou JWT de admin.");

  try {
    const { data, error } = await service
      .from("automation_triggers")
      .select("*")
      .eq("enabled", true);
    if (error) throw new Error(error.message);

    const gatilhos = (data ?? []) as Trigger[];
    padraoDoTick = null; // relê as contas a cada execução, uma vez só
    for (const gatilho of gatilhos) {
      await dispararGatilho(service, gatilho).catch(async (err) => {
        console.error(`[automation] gatilho ${gatilho.id} falhou:`, err);
        await service.from("automation_runs").insert({
          trigger_id: gatilho.id,
          status: "error",
          detail: (err instanceof Error ? err.message : String(err)).slice(0, 300),
        });
      });
    }
    return jsonResponse({ triggers: gatilhos.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResponse(500, "internal", message);
  }
});
