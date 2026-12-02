-- ============================================================================
-- pos-remix.sql — o que vive FORA das tabelas e o Remix não leva
-- ============================================================================
-- Roda depois de supabase/seed-instancia.sql, no SQL editor da instância NOVA.
-- Idempotente.
--
-- ANTES DE RODAR: troque SEU_PROJECT_REF, na linha marcada, pelo ref do
-- Supabase desta instância (Lovable → Cloud → supabase_project_id).
--
-- Agendar antes de completar o Vault é seguro: invoke_rotina confere o endereço
-- e o segredo antes de disparar; faltando um deles, grava o motivo no carimbo da
-- rotina (app_settings 'rotina:<chave>') e não dispara requisição nenhuma.
--
-- A ORDEM QUE IMPORTA É OUTRA: seed-instancia.sql vem ANTES de gravar qualquer
-- segredo no Vault. Enquanto ele não rodar, `get_vault_secret` está aberta para
-- `anon` e o segredo é legível por quem tiver a chave publishable.
-- ============================================================================

-- ── 1. O endereço da própria instância ───────────────────────────────────────
-- As rotinas chamam as edge functions e precisam saber para onde. Desde
-- 12/11 o banco grava sozinho a partir da sessão de quem acessa
-- (instancia_endereco()); esta linha só vale como conserto.

insert into public.app_settings (key, value)
values ('instance_url', jsonb_build_object('url', 'https://SEU_PROJECT_REF.supabase.co'))  -- ← TROQUE AQUI
on conflict (key) do update set value = excluded.value;

-- ── 2. As rotinas automáticas ────────────────────────────────────────────────
-- ATUALIZAÇÃO (2026-11-12): nada a agendar. O próprio app dispara os motores e
-- os 6 vigias enquanto alguém está logado (acionar_motores(), migration 0060),
-- cada um na sua cadência e com reserva de vez. Nenhuma migration agenda nada
-- no banco. O agendamento HTTP do Lovable é opcional e interno
-- (docs/15-runbook-remix.md, seção 4).
-- Conserto: segredos das rotinas e endereço da instância.

select public.rotinas_preparar();

-- ── 3. Confere ───────────────────────────────────────────────────────────────
-- A última execução de cada rotina (origem: app ou agenda) e de cada vigia.
select key, value ->> 'em' as ultima_execucao, value ->> 'origem' as origem, value ->> 'resultado' as resultado
from public.app_settings where key like 'rotina:%' or key like 'vigia:%' order by key;

select value ->> 'url' as instance_url,
       case when value ->> 'url' like '%SEU_PROJECT_REF%'
            then 'FALHA — o placeholder nao foi trocado'
            else 'ok' end as veredito
from public.app_settings where key = 'instance_url';
