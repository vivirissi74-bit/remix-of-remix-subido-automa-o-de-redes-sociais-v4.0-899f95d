-- ============================================================================
-- PARIDADE — retrato de uma instância para comparar com outra
--
-- Só leitura. Roda no SQL editor (ou pelo agente) e devolve UMA linha, coluna
-- `paridade`, com um JSON do que o Remix deveria ter copiado e do que o preparo
-- deveria ter reposto. Salve o JSON de cada instância num arquivo e compare:
--
--   python3 scripts/paridade-comparar.py original.json remix.json
--
-- O que entra: funções de public (assinatura, retorno e md5 do corpo), colunas
-- por tabela, constraints, gatilhos (public e auth), policies (public e
-- storage, pelo catálogo), tabelas na publicação do Realtime, EXECUTE de anon e
-- authenticated em cada função, extensões (só o nome), quantos modelos de vídeo
-- ativos e os NOMES das chaves de app_settings (nunca o valor). Nenhum segredo é
-- lido. A hora do retrato e a versão de cada extensão vão em `info`, que o
-- comparador não olha.
-- Função, gatilho ou tipo que pertence a extensão fica de fora.
-- ============================================================================
with funcoes as (
  select p.oid, p.proname as nome,
         pg_get_function_identity_arguments(p.oid) as assinatura,
         pg_get_function_result(p.oid) as retorno,
         md5(p.prosrc) as corpo_md5,
         p.prosecdef as security_definer,
         coalesce(array_to_string(p.proconfig, ', '), '') as config
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
)
select jsonb_build_object(
  -- `info` não é comparado: o que muda de uma instância para outra por natureza
  'info', jsonb_build_object(
    'gerado_em', now(),
    'extensoes_versao', (select jsonb_object_agg(extname, extversion) from pg_extension)),
  'funcoes', coalesce((
    select jsonb_agg(jsonb_build_object(
             'nome', nome, 'assinatura', assinatura, 'retorno', retorno,
             'corpo_md5', corpo_md5, 'security_definer', security_definer, 'config', config)
           order by nome, assinatura)
      from funcoes), '[]'::jsonb),
  'privilegios_funcoes', coalesce((
    select jsonb_agg(jsonb_build_object(
             'nome', nome, 'assinatura', assinatura,
             'anon', has_function_privilege('anon', oid, 'EXECUTE'),
             'authenticated', has_function_privilege('authenticated', oid, 'EXECUTE'))
           order by nome, assinatura)
      from funcoes), '[]'::jsonb),
  'colunas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'tabela', c.relname, 'nome', a.attname,
             'tipo', format_type(a.atttypid, a.atttypmod), 'not_null', a.attnotnull)
           order by c.relname, a.attname)
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and a.attnum > 0 and not a.attisdropped), '[]'::jsonb),
  'constraints', coalesce((
    select jsonb_agg(jsonb_build_object(
             'tabela', c.relname, 'nome', k.conname, 'definicao', pg_get_constraintdef(k.oid))
           order by c.relname, k.conname)
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'), '[]'::jsonb),
  'gatilhos', coalesce((
    select jsonb_agg(jsonb_build_object(
             'schema', n.nspname, 'tabela', c.relname, 'nome', t.tgname,
             'definicao', pg_get_triggerdef(t.oid), 'ligado', t.tgenabled <> 'D')
           order by n.nspname, c.relname, t.tgname)
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
     where not t.tgisinternal and n.nspname in ('public', 'auth')
       and not exists (select 1 from pg_depend d
                        where d.classid = 'pg_trigger'::regclass and d.objid = t.oid and d.deptype = 'e')),
    '[]'::jsonb),
  'policies', coalesce((
    select jsonb_agg(jsonb_build_object(
             'schema', schemaname, 'tabela', tablename, 'nome', policyname,
             'comando', cmd, 'papeis', array_to_string(roles, ', '), 'permissiva', permissive,
             'usando_md5', md5(coalesce(qual, '')), 'checagem_md5', md5(coalesce(with_check, '')))
           order by schemaname, tablename, policyname)
      from pg_policies where schemaname in ('public', 'storage')), '[]'::jsonb),
  'realtime', coalesce((
    select jsonb_agg(schemaname || '.' || tablename order by schemaname, tablename)
      from pg_publication_tables where pubname = 'supabase_realtime'), '[]'::jsonb),
  'extensoes', coalesce((
    select jsonb_agg(extname order by extname) from pg_extension), '[]'::jsonb),
  'video_models_ativos', (select count(*) from public.video_models where active),
  'app_settings_chaves', coalesce((
    select jsonb_agg(key order by key) from public.app_settings), '[]'::jsonb)
) as paridade;
