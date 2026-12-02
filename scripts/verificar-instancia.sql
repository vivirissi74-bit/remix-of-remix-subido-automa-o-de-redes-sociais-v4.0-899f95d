-- ============================================================================
-- VERIFICAÇÃO PÓS-REMIX — F5.5 / F5.6
--
-- Roda no SQL editor da instância NOVA e devolve uma linha por conferência,
-- com o esperado, o encontrado e o veredito. Nada aqui escreve: é diagnóstico.
--
-- Checklist que se lê, ninguém lê. Isto é o mesmo checklist, mas que se
-- executa — e que falha alto quando o Remix não replicou alguma coisa.
--
--   ok    → pode seguir
--   FALHA → conserto obrigatório antes de entregar a instância
--   aviso → funciona sem, mas com recurso a menos
-- ============================================================================

with conferencias as (

  -- ── O que o Remix NÃO leva, e mata a instância se ninguém olhar ──────────
  --
  -- RODE ESTE ARQUIVO DUAS VEZES, com alguns minutos entre uma e outra. Num
  -- Remix, `channels` e `niche_templates` estavam com 0 linhas numa leitura e
  -- com 8 e 4 minutos depois, sem nada ter sido rodado no meio; no Remix
  -- seguinte isso não se repetiu — ficaram em 0 por doze minutos e só encheram
  -- com o seed. Não se sabe qual dos dois é a regra. Ler duas vezes custa dois
  -- minutos e cobre os dois casos: semeie o que ainda faltar na SEGUNDA leitura.
  --
  -- O Remix clona o SCHEMA e para aí. Cinco perdas nunca se resolvem sozinhas:
  --
  --  1. o gatilho `on_auth_user_created` no schema AUTH. A função
  --     `handle_new_user` vem junto, mas sem o gatilho ninguém que se cadastra
  --     vira perfil nem ganha papel — o primeiro usuário não vira admin e a
  --     instância nasce sem dono. Nada na tela denuncia isso. (Ele é criado por
  --     migration e mesmo assim se perde — não espere que a próxima migration o
  --     traga: `supabase/migrations/` nem existe no repo da instância.)
  --  2. os PRIVILÉGIOS. A instância nasce com o grant padrão do Supabase, que dá
  --     EXECUTE a `anon` em todas as funções de `public` — o template abre 2.
  --     `get_vault_secret` é SECURITY DEFINER e não checa papel: exposta, ela é
  --     uma RPC pública que devolve o Vault em texto claro. Conferências 0.91
  --     a 0.93. RODE O SEED ANTES DE GRAVAR QUALQUER SEGREDO.
  --  3. a filiação na publicação do Realtime. O `replica identity full` migra; o
  --     `add table`, não. A publicação nasce existindo e VAZIA — parece
  --     configurada e nenhuma tela atualiza sozinha. Conferência 0.94.
  --  4. o dado semeado por migration.
  --  5. o que vive fora das tabelas: as rotinas agendadas e os segredos do Vault.
  --     Este arquivo não lê as tabelas internas do agendador (a plataforma barra o
  --     agente nelas): lê os registros que o preparo e cada rotina gravam em
  --     app_settings. Os agendamentos HTTP se conferem com list_http_schedules.
  --
  -- O conserto de tudo o que este arquivo acusa está em dois lugares:
  -- `supabase/seed-instancia.sql` (1 a 4, mais os vigias e os segredos das rotinas;
  -- desde 11/11/2026 a instância o roda sozinha no primeiro acesso, por
  -- `preparar_instancia()`). As rotinas que chamam edge function o próprio app
  -- dispara (conferências 5.1 a 5.3). As chaves de provedor no Vault são passo humano.
  select 0 as ordem, 'Gatilho de cadastro (auth)' as conferencia,
         'on_auth_user_created em auth.users' as esperado,
         case when count(*) > 0 then 'presente'
              else 'AUSENTE — ninguem vira admin ao se cadastrar' end as encontrado,
         case when count(*) > 0 then 'ok' else 'FALHA' end as veredito
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and n.nspname = 'auth' and t.tgname = 'on_auth_user_created'

  union all
  -- `information_schema.triggers` só mostra o que o papel corrente possui: numa
  -- instância nova ele devolve ZERO e parece que tudo se perdeu. `pg_trigger`
  -- é a fonte que enxerga.
  select 0.5, 'Gatilhos de updated_at', '23 no schema public',
         count(*)::text || ' presentes',
         case when count(*) >= 23 then 'ok' else 'FALHA' end
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal and n.nspname = 'public'

  union all
  -- idem: `information_schema.routines` esconde função por privilégio.
  select 0.7, 'Funções do banco', '25 em public',
         count(*)::text || ' presentes',
         case when count(*) >= 25 then 'ok' else 'FALHA' end
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'

  union all
  select 0.8, 'Políticas de RLS', '49 em public',
         count(*)::text || ' presentes',
         case when count(*) >= 49 then 'ok' else 'FALHA' end
  from pg_policies where schemaname = 'public'

  union all
  -- ── Estrutura: o que o Remix DEVE ter trazido ────────────────────────────
  select 1, 'Extensões do banco',
         'vector, pg_cron, pg_net, supabase_vault',
         coalesce(string_agg(extname, ', ' order by extname), '(nenhuma)'),
         case when count(*) = 4 then 'ok' else 'FALHA' end
  from pg_extension where extname in ('vector','pg_cron','pg_net','supabase_vault')

  union all
  select 2, 'Seed de canais', '8 canais',
         count(*)::text || ' canais',
         case when count(*) >= 8 then 'ok' else 'FALHA' end
  from channels

  union all
  select 3, 'Seed de nichos', '4 templates',
         count(*)::text || ' templates',
         case when count(*) >= 4 then 'ok' else 'FALHA' end
  from niche_templates

  union all
  select 4, 'Buckets privados', 'brand-assets, context-files, renders (todos privados)',
         coalesce(string_agg(id || case when public then ' (PÚBLICO!)' else '' end, ', ' order by id), '(nenhum)'),
         case when count(*) filter (where not public) = 3 then 'ok' else 'FALHA' end
  from storage.buckets where id in ('brand-assets','context-files','renders')

  -- ── Rotinas: o Remix NÃO traz agendamento ────────────────────────────────
  union all
  -- 6 vigias só SQL. Nenhuma migration agenda nada: o app os dispara
  -- (acionar_motores(), migration 0060), cada um na sua cadência, e grava o
  -- carimbo app_settings 'vigia:<função>'. Os de vídeo, edição e predição só
  -- agem com o motor rodando sem parar (rotina_dirigindo_ha): com o app fechado,
  -- o trabalho espera a próxima abertura. Informativo: instância sem uso ainda
  -- não tem carimbo. A limpeza diária (purge) entra na primeira batida do dia.
  select 5, 'Vigias (disparados pelo app)', '6 com carimbo, sem erro',
         count(*) filter (where c.value ->> 'em' is not null)::text || ' de 6 com carimbo'
           || coalesce(' · com erro: ' || string_agg(v.f, ', ') filter (where c.value ->> 'resultado' = 'erro'), ''),
         case when count(*) filter (where c.value ->> 'resultado' = 'erro') > 0 then 'FALHA'
              when count(*) filter (where c.value ->> 'em' is not null) = 6 then 'ok'
              else 'aviso' end
  from (values ('mark_stale_jobs_failed'), ('mark_stale_video_predictions_failed'),
               ('mark_stale_video_edits_failed'), ('mark_stale_director_jobs_failed'),
               ('expire_video_edit_requests'), ('purge_old_usage_events')) as v(f)
  left join app_settings c on c.key = 'vigia:' || v.f

  union all
  -- As rotinas que acionam edge function: o próprio app dispara enquanto alguém
  -- está logado (acionar_motores(), migration 0060); o agendamento HTTP do
  -- Lovable é opcional e interno. Cada disparo grava o carimbo app_settings
  -- 'rotina:<chave>'. Informativo: instância sem uso ainda não tem carimbo. Leia
  -- depois de alguém usar o app por alguns minutos (Radar e métricas vencem em
  -- 30 e 15 min; automação e mercado só rodam com agendamento ou pela tela).
  select 5.1, 'Rotinas disparadas (app ou agendamento)', 'motor, Radar e métricas com carimbo',
         coalesce(string_agg(r.chave || ': ' || coalesce(c.value ->> 'origem', '-') || ' '
                             || coalesce(to_char((c.value ->> 'em')::timestamptz, 'DD/MM HH24:MI'), 'nunca'),
                             ' · ' order by r.chave), '(nenhuma)'),
         case when count(*) filter (where r.chave in ('director-advance', 'rss-fetch', 'metrics-sync')
                                     and c.value ->> 'em' is not null) = 3
              then 'ok' else 'aviso' end
  from public.rotinas_catalogo() r
  left join app_settings c on c.key = 'rotina:' || r.chave

  union all
  -- Cada rotina tem o atalho invoke_<nome>() (reserva e carimbo) e o despacho
  -- original em invoke_<nome>_direto() (migration 0059).
  select 5.2, 'Despachos das rotinas', '7 atalhos e 7 despachos (_direto)',
         count(*) filter (where p.proname !~ '_direto$')::text || ' atalhos, '
           || count(*) filter (where p.proname ~ '_direto$')::text || ' despachos',
         case when count(*) filter (where p.proname !~ '_direto$') = 7
               and count(*) filter (where p.proname ~ '_direto$') = 7 then 'ok' else 'FALHA' end
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname ~ '^invoke_(director_advance|video_edit_tick|video_reconcile|fetch_rss|automation_tick|metrics_sync|market_sync)(_direto)?$'

  union all
  -- O último disparo do motor de vídeo chegou na edge? 'sem_endereco' ou
  -- 'sem_segredo' = o disparo não sai; resposta 401 = segredo divergente.
  select 5.3, 'Motor de vídeo: último disparo', 'enviado ou sem_trabalho',
         coalesce((select 'em ' || coalesce(value ->> 'em', '(nunca)')
                          || ' · ' || coalesce(value ->> 'origem', '-')
                          || ' · resultado: ' || coalesce(value ->> 'resultado', '(nenhum)')
                     from app_settings where key = 'rotina:director-advance'),
                  '(nunca disparou: ninguém usou o app ainda)'),
         case when (select value ->> 'resultado' from app_settings where key = 'rotina:director-advance')
                   in ('sem_endereco', 'sem_segredo', 'sem_despacho', 'erro')
              then 'FALHA' else 'ok' end

  -- ── Segredos: o Remix NÃO traz Vault ─────────────────────────────────────
  union all
  select 7, 'Segredos das rotinas no Vault', 'RSS, VIDEO, METRICS e MARKET _CRON_SECRET',
         coalesce(string_agg(name, ', ' order by name), '(nenhum)'),
         case when count(*) = 4 then 'ok' else 'FALHA' end
  from vault.secrets
  where name in ('RSS_CRON_SECRET','VIDEO_CRON_SECRET','METRICS_CRON_SECRET','MARKET_CRON_SECRET')

  union all
  select 8, 'Publicação (Zernio)', 'ZERNIO_API_KEY',
         case when count(*) > 0 then 'configurada' else 'ausente' end,
         case when count(*) > 0 then 'ok' else 'aviso' end
  from vault.secrets where name = 'ZERNIO_API_KEY'

  union all
  select 9, 'Vídeo (Replicate)', 'REPLICATE_API_TOKEN',
         case when count(*) > 0 then 'configurado' else 'ausente' end,
         case when count(*) > 0 then 'ok' else 'aviso' end
  from vault.secrets where name = 'REPLICATE_API_TOKEN'

  union all
  -- Tavily e Firecrawl saíram da tela em 24/11/2026: a instância nova nasce sem
  -- eles e está saudável. A linha só informa se ficou chave antiga no cofre.
  select 10, 'Pesquisa web (Tavily/Firecrawl)', 'opcional: saiu da tela',
         case when count(*) > 0 then 'chave antiga no cofre' else 'ausente' end,
         'ok'
  from vault.secrets where name in ('TAVILY_API_KEY','FIRECRAWL_API_KEY')

  -- ── Configuração do produto ──────────────────────────────────────────────
  union all
  select 11, 'Modelo de imagem', 'gemini-3-pro-image (tipografa a capa)',
         coalesce(max(value->'image'->>'model'), '(não configurado)'),
         case when max(value->'image'->>'model') like '%gemini-3-pro-image%' then 'ok'
              when max(value->'image'->>'model') is not null then 'aviso'
              else 'FALHA' end
  from app_settings where key = 'ai_providers'

  union all
  -- App neutro (F4, 22/11/2026): o app não lê mais a marca. 12, 13 e 14 viram
  -- aviso: uma instância nova sem marca nem acervo está saudável.
  select 12, 'Brand kit ativo (só vídeo antigo)', 'opcional: o app não usa marca',
         case when count(*) > 0 then 'v' || max(version)::text else 'NENHUMA' end,
         case when count(*) > 0 then 'ok' else 'aviso' end
  from brand_kit where status = 'active'

  -- Os documentos versionados são quatro: brand_persona (que carrega o contrato
  -- de voz), brand_strategy (bandeira), guardrails e brand_kit. Não existe
  -- tabela `brand_voice` — a voz mora dentro da persona.
  union all
  select 13, 'Documentos da marca', 'opcional: o app não usa marca',
         (select count(*) from brand_persona where status='active')::text || ' persona, ' ||
         (select count(*) from brand_strategy where status='active')::text || ' bandeira, ' ||
         (select count(*) from guardrails where status='active')::text || ' guardrails',
         case when (select count(*) from brand_persona where status='active') > 0
               and (select count(*) from brand_strategy where status='active') > 0
               and (select count(*) from guardrails where status='active') > 0
              then 'ok' else 'aviso' end

  union all
  select 14, 'Acervo indexado', 'opcional: ao menos 1 item pronto',
         count(*) filter (where status='ready')::text || ' pronto(s), ' ||
         count(*) filter (where status='processing')::text || ' processando',
         case when count(*) filter (where status='ready') > 0 then 'ok' else 'aviso' end
  from context_items

  -- ── Saúde ────────────────────────────────────────────────────────────────
  union all
  select 15, 'Gerações travadas', 'nenhuma',
         count(*)::text,
         case when count(*) = 0 then 'ok' else 'FALHA' end
  from generation_jobs
  where status in ('created','classifying','retrieving','researching','generating',
                   'linting','grounding','judging','rewriting','adapting')
    and updated_at < now() - interval '15 minutes'
  -- ── Dados que o Remix costuma deixar para trás ──────────────────────────
  -- MEDIDO: `channels` e `niche_templates` chegaram; `app_settings` e
  -- `video_models` chegaram VAZIAS. Se estas duas falharem, rode
  -- supabase/seed-instancia.sql inteiro (na ordem em que ele está).
  union all
  -- 12 = as 11 do seed + `instance_url`. Vira 13 sozinha na primeira passada da
  -- reconciliação de vídeo, que grava `video_reconcile_heartbeat` — é por isso
  -- que o template mostra 13, não porque tenha configuração a mais.
  select 2.3, 'Configuração do motor (app_settings)', '12 chaves (13 com o heartbeat)',
         count(*)::text || ' chaves',
         case when count(*) >= 12 then 'ok'
              when count(*) >= 11 then 'aviso' else 'FALHA' end
  from app_settings

  union all
  select 2.4, 'Tetos de uso (rate_limits)', '10 rotas com teto',
         coalesce((select count(*)::text from app_settings, jsonb_object_keys(value)
                   where key = 'rate_limits'), '0') || ' rotas',
         case when coalesce((select count(*) from app_settings, jsonb_object_keys(value)
                             where key = 'rate_limits'), 0) >= 10 then 'ok' else 'FALHA' end

  union all
  select 2.5, 'Catálogo de vídeo', '20 modelos',
         count(*)::text || ' modelos',
         case when count(*) >= 20 then 'ok' else 'FALHA' end
  from video_models

  union all
  -- O índice único video_models_one_primary garante NO MÁXIMO um primário por
  -- capability; o que ele não garante é que exista UM. Uma capability sem
  -- primário faz o motor não achar modelo e a produção morre sem explicação.
  -- Só conta capability com modelo ATIVO (13/11/2026): capability cujos modelos
  -- foram todos desligados (fornecedor tirou do ar) não tem primário de
  -- propósito e acusava FALHA num remix novo e saudável. O primário tem de estar
  -- ATIVO (14/11/2026): o motor busca `active` e `is_primary` juntos
  -- (_shared/video-catalog.ts); primário desligado deixa a capability sem modelo.
  select 2.6, 'Um modelo primário por capability', '10 capabilities com modelo ativo, todas com primário ativo',
         count(*) filter (where tem_primario)::text || ' de ' || count(*)::text
           || coalesce(' · sem primário ativo: ' || string_agg(capability, ', ' order by capability)
                                               filter (where not tem_primario), ''),
         case when count(*) filter (where tem_primario) = count(*) and count(*) >= 10
              then 'ok' else 'FALHA' end
  from (select capability, bool_or(is_primary and active) as tem_primario
        from video_models group by capability having bool_or(active)) as caps

  union all
  -- Correção de catálogo chega por catalogo_corrigir() (migration do preparo),
  -- uma vez por instância, com registro em app_settings.catalogo_correcoes. A
  -- lista esperada abaixo é GERADA por scripts/gerar-preparo-instancia.py a
  -- partir de CORRECOES: não edite a linha entre os marcadores.
  --   · aviso = falta alguma: ninguém que pode preparar acessou desde a
  --     migration, ou o modelo da correção não existe nesta instância;
  --   · FALHA = a função deu erro (registrado em catalogo_correcoes.erro).
  select 2.7, 'Correções de catálogo aplicadas', cardinality(e.ids)::text || ' de ' || cardinality(e.ids)::text,
         (select count(*) from unnest(e.ids) i where coalesce(r.value, '{}'::jsonb) ? i)::text
           || ' de ' || cardinality(e.ids)::text
           || coalesce(' · faltam: ' || (select string_agg(i, ', ' order by i) from unnest(e.ids) i
                                          where not coalesce(r.value, '{}'::jsonb) ? i), '')
           || coalesce(' · erro: ' || (r.value -> 'erro' ->> 'motivo'), ''),
         case when r.value ? 'erro' then 'FALHA'
              when coalesce(r.value, '{}'::jsonb) ?& e.ids then 'ok'
              else 'aviso' end
  from (select
          -- @@CORRECOES-INICIO@@
          array['0082_seedance_1_5_pro_fora_do_replicate', '0092_wan3_preco_atual', 'hub_ativar_happyhorse_1_1', 'hub_ativar_elevenlabs_music', 'grok_video_incluir', 'grok_video_15_incluir', 'grok_r2v_incluir']::text[]
          -- @@CORRECOES-FIM@@
          as ids) e
  left join app_settings r on r.key = 'catalogo_correcoes'

  -- ── Endereço da própria instância ────────────────────────────────────────
  -- Sem isto as rotinas rodam e não fazem nada (carimbo 'sem_endereco'). O banco
  -- grava sozinho a partir da sessão de quem acessa (instancia_endereco(), 0069);
  -- as edge functions também gravam na primeira geração.
  union all
  select 4.5, 'Endereço da instância', 'instance_url apontando para este projeto',
         coalesce((select value ->> 'url' from app_settings where key = 'instance_url'),
                  '(não configurado)'),
         case
           when (select value ->> 'url' from app_settings where key = 'instance_url') is null
             then 'FALHA'
           when (select value ->> 'url' from app_settings where key = 'instance_url')
                like '%SEU_PROJECT_REF%' then 'FALHA'
           else 'ok'
         end

  -- ── Contaminação: dados de OUTRO cliente vindos do template ──────────────
  -- No template, 3 canais carregam `config.zernio_account_id` — as contas do
  -- DONO do template. Numa instância recém-provisionada isso tem que estar
  -- vazio: o cliente conecta a conta dele no onboarding. Se vier preenchido
  -- antes disso, veio junto do template e esta instância publica na conta de
  -- outra pessoa. Depois do onboarding o aviso é esperado — mas aí confira que
  -- a conta é a DESTE cliente.
  union all
  select 8.5, 'Contas do Zernio nos canais',
         'vazio antes do onboarding; a conta DESTE cliente depois',
         count(*) filter (where config ? 'zernio_account_id')::text
           || ' de ' || count(*)::text || ' canais com conta',
         case when count(*) filter (where config ? 'zernio_account_id') = 0
              then 'ok' else 'aviso' end
  from channels

  -- ── O que o clone de schema NÃO carrega e nenhuma tela denuncia ──────────
  -- MEDIDO em 2026-08-31, num Remix limpo: o schema veio inteiro (310 colunas,
  -- 102 constraints, 86 índices, 49 policies, 25 funções com md5 do corpo
  -- idêntico) — mas os PRIVILÉGIOS e a filiação na publicação do Realtime não.
  -- A instância nasce com o grant padrão do Supabase, que dá EXECUTE a `anon`
  -- em TODAS as funções de public. Como o REVOKE mora em migration e o Remix
  -- não replica migration, ele se perde.
  union all
  select 0.91, 'Vault fechado para anon',
         'get_vault_secret NÃO executável por anon',
         case when has_function_privilege('anon','public.get_vault_secret(text)','EXECUTE')
              then 'ABERTA — qualquer um lê o Vault com a chave publishable'
              else 'fechada' end,
         case when has_function_privilege('anon','public.get_vault_secret(text)','EXECUTE')
              then 'FALHA' else 'ok' end

  union all
  -- `get_vault_secret` é SECURITY DEFINER e não tem checagem no corpo: a ACL é
  -- a única barreira. Exposta, um POST /rest/v1/rpc/get_vault_secret devolve
  -- REPLICATE_API_TOKEN, ZERNIO_API_KEY, os *_CRON_SECRET — tudo em texto claro.
  -- As invoke_* são o mesmo problema em outra forma: rodam como postgres e
  -- injetam o cron secret por conta própria.
  -- TETO 2 (12/11/2026, migration 0056). As exceções deliberadas, e só elas:
  --   · has_any_admin()      o /login decide entre "Crie a conta de administrador"
  --                          e "Entrar" antes de haver sessão;
  --   · preparar_instancia() o /login de uma instância nova a chama antes de
  --                          existir conta (com admin na instância, só admin prepara).
  -- O teto anterior era 10 e deixava passar claim_director_job, as buscas do
  -- acervo e funções de gatilho abertas. Função nova aberta a anon de propósito:
  -- suba o teto E acrescente o nome aqui e em `_abertas` do bloco de fecho do
  -- seed (0056), no mesmo commit. Função de extensão em public não conta.
  select 0.92, 'Funções abertas a anon', 'no máximo 2: has_any_admin e preparar_instancia',
         count(*)::text || ' abertas'
           || coalesce(': ' || string_agg(p.proname, ', ' order by p.proname), '')
           || ' (' || count(*) filter (where p.prosecdef)::text || ' SECURITY DEFINER)',
         case when count(*) <= 2
               and count(*) filter (where p.proname not in ('has_any_admin', 'preparar_instancia')) = 0
              then 'ok' else 'FALHA' end
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')
    and not exists (select 1 from pg_depend d
                     where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')

  union all
  -- Despachos de rotina e vigias são só do servidor: abertos a um usuário logado,
  -- disparam trabalho pago (Apify, métricas) em laço.
  select 0.925, 'Rotinas fechadas para usuário logado', 'nenhuma invoke_*, mark_stale_*, expire_*, purge_* ou interna das rotinas executável por authenticated',
         coalesce(string_agg(p.proname, ', ' order by p.proname), 'nenhuma'),
         case when count(*) = 0 then 'ok' else 'FALHA' end
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (p.proname ~ '^(invoke_|mark_stale_|expire_|purge_)'
         or p.proname in ('claim_director_job', 'match_context_chunks', 'search_context_items_fts',
                          'rotinas_catalogo', 'instancia_endereco', 'rotinas_preparar',
                          'rotina_dirigindo_ha', 'vigia_rodar', 'catalogo_corrigir'))
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')

  union all
  -- O preparo grava o próprio resultado (migration 0059). Sem a linha, a
  -- instância foi preparada por versão anterior ou pelo seed rodado à mão.
  -- Desde a versão 122: `modo` ('completo' = seed inteiro, só em instância
  -- vazia; 'reparo' = sem insert/update/delete do seed, em qualquer instância
  -- com dados ou em uso), `falhas_primeira` (o erro da primeira rodada, que as
  -- repetições não apagam), `anterior` (o resultado da versão anterior) e
  -- `dados_pendentes` (partes cujo dado de seed não foi reposto porque a
  -- instância entrou em uso antes de o preparo terminar: conserto à mão, pelo
  -- bloco correspondente do seed; vira aviso). 'incompleta' numa versão antiga
  -- se resolve aplicando a versão nova do preparo: ela roda de novo no próximo
  -- acesso de um admin.
  select 0.95, 'Preparo da instância', 'estado ok',
         coalesce((select 'versão ' || (value ->> 'versao') || ', ' || (value ->> 'estado')
                          || coalesce(', modo ' || (value ->> 'modo'), '')
                          || ', ' || (value ->> 'tentativas') || ' rodada(s)'
                          || coalesce(' — ' || left(value ->> 'falhas', 300), '')
                          || coalesce(' — primeira rodada: ' || left(value ->> 'falhas_primeira', 300), '')
                          || coalesce(' — dado do seed pendente em: ' || (value ->> 'dados_pendentes'), '')
                     from app_settings where key = 'preparo_instancia'),
                  '(sem registro: preparada antes da versão 59 ou pelo seed à mão)'),
         case when (select value ->> 'estado' from app_settings where key = 'preparo_instancia') = 'incompleta'
              then 'FALHA'
              when (select value ? 'dados_pendentes' from app_settings where key = 'preparo_instancia')
              then 'aviso' else 'ok' end

  union all
  -- O Remix não copia função que cita as tabelas de arquivos (medido em
  -- 13/11/2026: as partes 02, 07 e 08 do preparo antigo não chegaram) e, em
  -- tese, pode deixar outra para trás. Estas são as que o produto não vive sem:
  -- o relógio do app, o despacho das rotinas, o endereço, a guarda do conector e
  -- o próprio preparo. A versão gravada pelo preparo tem de ser a da função
  -- instalada: diferente = a versão instalada ainda não rodou (instância antiga
  -- com o último preparo 'ok' segue assim de propósito; é aviso, não falha).
  select 0.97, 'Funções-chave presentes', '8 funções e o preparo na versão instalada',
         -- por nome distinto: função com sobrecarga não vira "9 de 8"
         (select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any (f.nomes))::text || ' de 8'
           || coalesce(' · faltam: ' || (select string_agg(x, ', ' order by x) from unnest(f.nomes) x
                                          where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                                             where n.nspname = 'public' and p.proname = x)), '')
           || ' · preparo instalado: v' || coalesce(f.instalada, '?')
           || ', rodado: ' || coalesce('v' || f.rodada, '(sem registro)'),
         case when exists (select 1 from unnest(f.nomes) x
                            where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                               where n.nspname = 'public' and p.proname = x))
                then 'FALHA'
              when f.instalada is null then 'FALHA'
              when f.rodada is not null and f.rodada <> f.instalada then 'aviso'
              else 'ok' end
  from (select array['acionar_motores', 'vigia_rodar', 'invoke_rotina', 'rotinas_saude', 'rotinas_preparar',
                     'instancia_endereco', 'mcp_tokens_guarda', 'preparar_instancia'] as nomes,
               (select substring(p.prosrc from '_versao constant integer := ([0-9]+)')
                  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'preparar_instancia' limit 1) as instalada,
               (select value ->> 'versao' from app_settings where key = 'preparo_instancia') as rodada) f

  union all
  -- Medido num remix de teste em 12/11/2026: 9 policies em storage.objects. Com
  -- menos, a tela não envia logo, arquivo do acervo nem o PNG do slide (e sem PNG
  -- não há publicação). Elas e o bucket vêm com o schema clonado: o preparo não
  -- os refaz (o agente recusa migration que cita essas tabelas). Se faltar, copie
  -- do original pelo SQL editor.
  select 0.96, 'Policies de arquivos (storage)', '9 em storage.objects',
         count(*)::text || ' presentes',
         case when count(*) >= 9 then 'ok' else 'FALHA' end
  from pg_policies where schemaname = 'storage' and tablename = 'objects'

  union all
  -- 23/11/2026 (migration 0175): o time lê os vídeos. renders_select excluía
  -- director/ e quem não é admin ficava sem ver nem baixar vídeo nenhum. A escrita
  -- direta em director/ segue só de admin (renders_director_admin_rw).
  select 0.961, 'Vídeos legíveis pelo time', 'renders_select lê o bucket renders inteiro (director/ incluso)',
         coalesce((select qual from pg_policies
                    where schemaname = 'storage' and tablename = 'objects' and policyname = 'renders_select'),
                  'renders_select ausente'),
         case when exists (select 1 from pg_policies
                            where schemaname = 'storage' and tablename = 'objects'
                              and policyname = 'renders_select' and cmd = 'SELECT'
                              and 'authenticated' = any (roles)
                              and qual ilike '%renders%' and qual not ilike '%director%')
              then 'ok' else 'FALHA' end

  union all
  select 0.93, 'Convites fechados para anon', 'pending_invites sem grant para anon',
         case when has_table_privilege('anon','public.pending_invites','SELECT')
              then 'ABERTA — anon tem grant na tabela que decide quem vira admin'
              else 'fechada' end,
         case when has_table_privilege('anon','public.pending_invites','SELECT')
              then 'FALHA' else 'ok' end

  union all
  -- O `replica identity full` migra no clone; o `alter publication ... add
  -- table`, não. A publicação nasce existindo e VAZIA — o que engana: parece
  -- configurada. Sem ela nenhum INSERT/UPDATE entra no WAL lógico e as 6 telas
  -- que assinam postgres_changes nunca atualizam sozinhas. Desde a 0162 (21/11/2026)
  -- são 7: director_identities, video_projects e video_scenes saíram (ninguém assina).
  -- Conferido pelo nome: as 7 presentes e as 3 fora (com 10, o ganho da 0162 não chegou).
  select 0.94, 'Realtime (publicação)', 'as 7 tabelas que o app assina, e só elas',
         count(*) filter (where tablename = any (_vivas))::text || ' de 7; '
           || count(*) filter (where tablename = any (_paradas))::text || ' das 3 que saíram',
         case when count(*) filter (where tablename = any (_vivas)) = 7
               and count(*) filter (where tablename = any (_paradas)) = 0
              then 'ok' else 'FALHA' end
  from pg_publication_tables,
       (select array['generation_jobs', 'content_pieces', 'published_posts', 'director_jobs',
                     'video_edits', 'roteiro_pedidos', 'reference_models'] as _vivas,
               array['director_identities', 'video_projects', 'video_scenes'] as _paradas) n
  where pubname = 'supabase_realtime' and schemaname = 'public'

)
select
  case veredito when 'FALHA' then '✗' when 'aviso' then '!' else '✓' end as " ",
  conferencia, esperado, encontrado, veredito
from conferencias order by ordem;
