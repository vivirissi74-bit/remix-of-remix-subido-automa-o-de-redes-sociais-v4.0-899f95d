-- ============================================================================
-- LEITURA DE MODELO — retrato dos modelos de referência e das peças que os usam
--
-- Só leitura. Roda no SQL editor (ou pelo agente) e devolve UMA linha, coluna
-- `leitura_modelo`, com um JSON. Salve o JSON num arquivo e meça:
--
--   python3 scripts/leitura-modelo-medir.py antes.json
--   python3 scripts/leitura-modelo-medir.py antes.json depois.json   (lado a lado)
--
-- O que entra:
-- - modelos prontos (`status = 'ready'`): id, nome, quantos slides, a planta
--   inteira (`visual_model`) e o relato da análise (`analysis`: tokens, duração,
--   revisão por slide);
-- - peças que pediram modelo (`reference_model_id` preenchido, ou modelo pedido
--   e não aplicado em `adapted_content.reference_model_falhou`): id, o modelo,
--   o aviso de modelo não aplicado e, por slide, a planta que a peça leva
--   (`reference.plan`, `versao`, `usar_marca`) e os textos (`blocks`).
--
-- ATENÇÃO: salve o resultado FORA do repositório. O retrato traz os textos das
-- peças da marca (e a planta dos modelos); não é para commitar.
--
-- Não lê segredo, chave, e-mail nem endereço de arquivo assinado. O texto do
-- post original não está no banco (a planta só guarda a contagem de letras).
-- ============================================================================
select jsonb_build_object(
  'info', jsonb_build_object('gerado_em', now()),
  'modelos', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id,
             'nome', m.name,
             'slides', case when jsonb_typeof(m.visual_model -> 'slides') = 'array'
                            then jsonb_array_length(m.visual_model -> 'slides') else 0 end,
             'visual_model', m.visual_model,
             'analysis', m.analysis)
           order by m.created_at, m.id)
      from public.reference_models m
     where m.status = 'ready'), '[]'::jsonb),
  'pecas', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id,
             'modelo', coalesce(p.reference_model_id::text,
                                p.adapted_content -> 'reference_model_falhou' ->> 'id'),
             'reference_model_falhou', p.adapted_content -> 'reference_model_falhou',
             'slides', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'slide', s.ordem,
                        'plan', s.slide -> 'reference' -> 'plan',
                        'versao', s.slide -> 'reference' -> 'versao',
                        'usar_marca', s.slide -> 'reference' -> 'usar_marca',
                        'blocks', s.slide -> 'blocks')
                      order by s.ordem)
                 from jsonb_array_elements(
                        case when jsonb_typeof(p.adapted_content -> 'slides') = 'array'
                             then p.adapted_content -> 'slides' else '[]'::jsonb end
                      ) with ordinality as s(slide, ordem)
                where s.slide ? 'reference'), '[]'::jsonb))
           order by p.created_at, p.id)
      from public.content_pieces p
     where p.reference_model_id is not null
        or p.adapted_content ? 'reference_model_falhou'), '[]'::jsonb)
) as leitura_modelo;
