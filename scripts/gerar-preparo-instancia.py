#!/usr/bin/env python3
"""Gera a migration da função public.preparar_instancia() a partir do seed.

O Remix do Lovable copia tabelas, funções e policies, mas não copia as linhas
semeadas (canais, modelos de vídeo, nichos, ajustes), os GRANT/REVOKE, a
filiação no Realtime nem o gatilho em auth.users. Em 11/11/2026 um remix novo
nasceu assim e toda geração falhava com "Nenhum canal habilitado na instância".

Função o Remix copia. Então o conteúdo de supabase/seed-instancia.sql passa a
morar dentro de preparar_instancia(), e o app a chama sozinho no primeiro acesso
(src/lib/auth.ts). Nenhuma chave de API entra aqui: o cofre é de cada instância.

    python3 scripts/gerar-preparo-instancia.py 122
    python3 scripts/gerar-preparo-instancia.py --conferir   # só as checagens do seed
    python3 scripts/gerar-preparo-instancia.py --so-orquestrador 161

`--so-orquestrador` (21/11/2026): quando só o orquestrador muda e o seed segue
gerando exatamente as partes da última geração, mantém as partes e grava uma
migration só (`NNNN_instancia_se_prepara_sozinha_vNNNN_orquestrador.sql`). Se
alguma parte diferir do que o seed gera, recusa: gere tudo.

O orquestrador chama cada parte pelo nome, escrito no próprio código (sem SQL
dinâmico), e nada lido de tabela escolhe o que roda (scan de segurança de
21/11/2026).

Rode de novo sempre que supabase/seed-instancia.sql mudar, com o primeiro número
LIVRE de drizzle/migrations/ (o script recusa número já usado por outra coisa).
O número também é a versão do preparo, gravada em app_settings.preparo_instancia.
Rodar de novo com o MESMO número regrava a geração (os arquivos dela são
apagados antes): só faça isso enquanto ela não foi aplicada em instância
nenhuma. Geração aplicada não se apaga: use um número novo. Depois, inclua os
nomes impressos em drizzle/migrations/meta/_journal.json, na ordem.

Regras que o gerador cobra do seed (13/11/2026):
  · FUNÇÃO: a última definição de cada função no seed tem de ser a da última
    migration que a define. O seed já desfez, em toda instância preparada, a
    guarda da peça (0043) e a do vigia de edições (0058) por carregar a
    definição antiga;
  · statement de arquivos (bucket e policies) não entra em parte nenhuma: vem com
    o schema clonado. O gerador só confere que nenhum deles mudou;
  · `add constraint` só no mesmo statement do `drop constraint if exists` dela
    (ou num bloco `do` que confere antes); senão a repetição para em "already
    exists";
  · um `drop … if exists` e o statement seguinte rodam no mesmo bloco (uma
    subtransação): se o create falhar, o drop é desfeito e o objeto não some;
  · cada função aparece UMA vez nas partes, na definição final, no lugar da
    primeira (as definições anteriores do seed não são emitidas): nenhuma
    rodada instala definição antiga;
  · constraint, gatilho, policy, coluna, índice, tabela, replica identity, RLS e
    default que já estão como o seed pede são pulados, sem tocar na tabela;
  · insert/update/delete do seed é DADO: só roda no modo completo.

Correção de CATÁLOGO (14/11/2026). A ferramenta de migration do Lovable recusa
migration que só tem insert/update/delete (aconteceu com a 0082 e a 0092), e o
preparo não roda dado do seed em instância com dados. Correção do catálogo de
vídeo que precisa chegar a instância que já existe vira uma entrada em
CORRECOES, abaixo: o gerador a põe em public.catalogo_corrigir(), que o preparo
chama nos dois modos e também quando responde 'pronta'. Cada correção tem id e
é aplicada UMA vez por instância (registro em app_settings.catalogo_correcoes):
escolha posterior do admin não é desfeita. A mesma mudança entra no seed, para
o remix novo. Regra: dado de catálogo novo = entrada em CORRECOES + seed.
"""
import importlib.util
import os
import pathlib
import re
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
SEED = RAIZ / "supabase" / "seed-instancia.sql"
MIGRATIONS = RAIZ / "drizzle" / "migrations"

spec = importlib.util.spec_from_file_location("seed", RAIZ / "scripts" / "gerar-seed-instancia.py")
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)

LIMITE = 18_000  # o agente do Lovable não aplica migration grande (187 KB falhou em 11/11)

AVISO_BASE = """\
-- ATENÇÃO, ordem com outras branches: esta geração carrega o seed como ele
-- estava quando foi gerada. Se uma branch que mexe no seed entrar na main
-- depois, RODE O GERADOR DE NOVO antes de aplicar: senão o remix nasce sem os
-- blocos de seed daquela branch.
"""

# Correções do catálogo de vídeo para instância que já existe. Dois tipos:
#   · "set": `update` por `model_id` + `provider`, só nas colunas do produto
#     abaixo; nunca `is_primary` (escolha de primário não se corrige por aqui);
#   · "incluir" (20/11/2026): linha NOVA, `insert … on conflict (capability,
#     model_id) do nothing`, só nas colunas de COLUNAS_DE_INCLUSAO (nunca
#     is_primary: a linha entra fora do primário). Linha que a instância já tem
#     (o admin mexeu, ou o seed do remix novo já a pôs) fica como está.
# Entrada nova vai NO FIM, com id novo; entrada publicada não se edita (já foi
# aplicada em instâncias). A mesma linha entra no seed, para o remix novo.
COLUNAS_DE_CORRECAO = ("active", "retired_reason", "cost", "cost_verified_at")
COLUNAS_DE_INCLUSAO = (
    "capability", "model_id", "kind", "provider", "cost", "limits", "input_template",
    "required_inputs", "fallback_model_id", "active", "tier", "experience", "label", "notes",
    "cost_verified_at",
)
# condição a mais, opcional ("se"): só as desta lista. Ligar modelo só vale para
# linha que a instância não aposentou (o motor desliga sozinho, com
# retired_reason, o modelo que o fornecedor recusa).
CONDICOES_DE_CORRECAO = ("retired_reason is null",)
CORRECOES = [
    {
        "id": "0082_seedance_1_5_pro_fora_do_replicate",
        "porque": "Seedance 1.5 Pro saiu do Replicate (12/11/2026): a predição volta "
                  "\"discontinued by its provider\". O catálogo deixa de oferecer.",
        "model_id": "bytedance/seedance-1.5-pro",
        "provider": "replicate",
        "set": {
            "active": "false",
            "retired_reason": "'O fornecedor tirou o modelo do Replicate (12/11/2026).'",
        },
    },
    {
        "id": "0092_wan3_preco_atual",
        "porque": "Wan 3: o preço do Replicate em 12/11/2026 é 0,035 / 0,07 / 0,14 por segundo "
                  "(480p / 720p / 1080p); o catálogo tinha 0,025 / 0,05 / 0,10.",
        "model_id": "alibaba/wan-3",
        "provider": "replicate",
        "set": {
            "cost": "'{\"unit\":\"per_second\",\"usd\":0.07,\"by_resolution\":"
                    "{\"480p\":0.035,\"720p\":0.07,\"1080p\":0.14}}'::jsonb",
            "cost_verified_at": "now()",
        },
    },
    # Ativar é mais delicado que desligar: só entra aqui modelo cujo renderer está
    # no código (o `$list` e o `{{duration_ms}}` de _shared/video-catalog.ts, com
    # teste em video-catalog_test.ts, desde 29/10/2026). A original os ligou por
    # um SQL avulso (supabase/sql/hub-catalogo-ativar.sql) que não tinha entrado
    # no seed: todo remix nascia com os dois inativos. O texto de `notes` não é
    # coluna de correção; remix antigo fica com a nota velha (ninguém a lê).
    {
        "id": "hub_ativar_happyhorse_1_1",
        "porque": "HappyHorse 1.1 ligado na original desde 29/10 (hub-catalogo-ativar.sql); "
                  "o seed criava inativo.",
        "model_id": "alibaba/happyhorse-1.1",
        "provider": "replicate",
        "set": {"active": "true"},
        "se": "retired_reason is null",
    },
    {
        "id": "hub_ativar_elevenlabs_music",
        "porque": "ElevenLabs Music ligado na original desde 29/10 (hub-catalogo-ativar.sql); "
                  "o seed criava inativo.",
        "model_id": "elevenlabs/music",
        "provider": "replicate",
        "set": {"active": "true"},
        "se": "retired_reason is null",
    },
    # Grok vídeo (xAI) pelo Replicate (20/11/2026, sim do Samuel ao desenho da cena que
    # se adapta ao modelo). Mesmas linhas no seed. O R2V fica fora das experiências do
    # hub (o Diretor sempre manda o quadro e não manda fotos com papel): só na linha do tempo.
    {
        "id": "grok_video_incluir",
        "porque": "Grok Imagine Video (xAI) no Replicate: cena de 1 a 15 s, imagem inicial opcional. Schema e preço do Replicate em 20/11/2026.",
        "model_id": "xai/grok-imagine-video",
        "provider": "replicate",
        "incluir": {
            "capability": "'scene_i2v'",
            "model_id": "'xai/grok-imagine-video'",
            "kind": "'official'",
            "provider": "'replicate'",
            "cost": "'{\"unit\":\"per_second\",\"usd\":0.07,\"by_resolution\":{\"480p\":0.05,\"720p\":0.07}}'::jsonb",
            "limits": "'{\"duration_min\":1,\"duration_max\":15,\"resolutions\":[\"480p\",\"720p\"],\"aspect_ratios\":[\"9:16\",\"16:9\",\"1:1\",\"4:3\",\"3:4\",\"3:2\",\"2:3\"]}'::jsonb",
            "input_template": "'{\"prompt\":\"{{prompt}}\",\"image\":\"{{keyframe_url}}\",\"duration\":\"{{duration_int}}\",\"resolution\":\"{{resolution}}\",\"aspect_ratio\":\"9:16\"}'::jsonb",
            "required_inputs": "array['prompt']",
            "active": "true",
            "tier": "'alt'",
            "experience": "array['scenes']",
            "label": "'Grok Imagine Video'",
            "notes": "'Cenas de 1 a 15 s, até 720p. Imagem inicial opcional.'",
            "cost_verified_at": "now()",
        },
    },
    {
        "id": "grok_video_15_incluir",
        "porque": "Grok Imagine Video 1.5 (prévia no Replicate): sempre de uma imagem, 1 a 15 s. Schema e preço do Replicate em 20/11/2026.",
        "model_id": "xai/grok-imagine-video-1.5",
        "provider": "replicate",
        "incluir": {
            "capability": "'scene_i2v'",
            "model_id": "'xai/grok-imagine-video-1.5'",
            "kind": "'official'",
            "provider": "'replicate'",
            "cost": "'{\"unit\":\"per_second\",\"usd\":0.08}'::jsonb",
            "limits": "'{\"duration_min\":1,\"duration_max\":15,\"resolutions\":[\"480p\",\"720p\"],\"aspect_ratios\":[\"9:16\",\"16:9\",\"1:1\",\"4:3\",\"3:4\",\"3:2\",\"2:3\"]}'::jsonb",
            "input_template": "'{\"prompt\":\"{{prompt}}\",\"image\":\"{{keyframe_url}}\",\"duration\":\"{{duration_int}}\",\"resolution\":\"{{resolution}}\",\"aspect_ratio\":\"9:16\"}'::jsonb",
            "required_inputs": "array['prompt','image']",
            "active": "true",
            "tier": "null",
            "experience": "array['scenes']",
            "label": "'Grok Imagine Video 1.5'",
            "notes": "'Prévia. Sempre começa de uma imagem; 1 a 15 s, até 720p.'",
            "cost_verified_at": "now()",
        },
    },
    {
        "id": "grok_r2v_incluir",
        "porque": "Grok Imagine R2V no Replicate: 1 a 7 fotos que guiam a cena (pessoa, objeto, roupa, lugar), 1 a 10 s. Só na linha do tempo. Schema e preço do Replicate em 20/11/2026.",
        "model_id": "xai/grok-imagine-r2v",
        "provider": "replicate",
        "incluir": {
            "capability": "'scene_i2v'",
            "model_id": "'xai/grok-imagine-r2v'",
            "kind": "'official'",
            "provider": "'replicate'",
            "cost": "'{\"unit\":\"per_second\",\"usd\":0.05}'::jsonb",
            "limits": "'{\"duration_min\":1,\"duration_max\":10,\"resolutions\":[\"480p\",\"720p\"],\"aspect_ratios\":[\"9:16\",\"16:9\",\"1:1\",\"4:3\",\"3:4\",\"3:2\",\"2:3\"],\"max_refs\":7,\"ref_roles\":[\"pessoa\",\"objeto\",\"roupa\",\"lugar\"]}'::jsonb",
            "input_template": "'{\"prompt\":\"{{prompt}}\",\"reference_images\":\"{{reference_urls}}\",\"duration\":\"{{duration_int}}\",\"resolution\":\"{{resolution}}\",\"aspect_ratio\":\"9:16\"}'::jsonb",
            "required_inputs": "array['prompt','reference_images']",
            "active": "true",
            "tier": "null",
            "experience": "array[]::text[]",
            "label": "'Grok Imagine R2V'",
            "notes": "'De 1 a 7 fotos que guiam a cena; não começa de imagem. 1 a 10 s, até 720p.'",
            "cost_verified_at": "now()",
        },
    },
]

CATALOGO_INICIO = """\
-- Correções do catálogo de vídeo (14/11/2026). GERADO a partir de CORRECOES em
-- scripts/gerar-preparo-instancia.py.
--
-- A ferramenta de migration recusa migration que só tem update (0082 e 0092
-- nunca foram aplicadas) e o preparo não roda dado do seed em instância com
-- dados. Esta função leva a correção a toda instância: o preparo a chama nos
-- dois modos e também quando responde 'pronta'. Regras:
--   · `update` por model_id + provider, só em active, retired_reason, cost e
--     cost_verified_at; nunca is_primary;
--   · linha nova (20/11/2026): `insert … on conflict (capability, model_id) do
--     nothing`; a linha que a instância já tem não muda, e a nova nunca é a
--     primária;
--   · cada correção tem id e roda UMA vez por instância: o id fica em
--     app_settings.catalogo_correcoes. Se o admin mudar o modelo depois (religar,
--     outro preço), o preparo não desfaz;
--   · correção cujo modelo ainda não existe na instância não é marcada: fica
--     para a próxima chamada (remix novo cujo seed ainda não terminou);
--   · correção que LIGA modelo só vale para linha sem retired_reason (modelo que
--     a instância aposentou sozinha não volta); pulada assim, fica registrada
--     com 0 linhas e não é tentada de novo;
--   · sem correção pendente, sai na primeira consulta, sem escrever nada;
--   · se a função falhar quando o preparo responde 'pronta', o login segue e o
--     motivo fica em catalogo_correcoes.erro (conferência 2.7).
-- Só o servidor a executa; chamada por dentro do preparo, vale quem pode preparar.
create or replace function public.catalogo_corrigir()
returns jsonb
language plpgsql
security definer
set search_path = public
as $catalogo$
declare
  _ids constant text[] := array[@@IDS@@];
  _feitas jsonb;
  _novas text[] := '{}';
  _n integer;
begin
  if not public.preparo_autorizado() then
    return jsonb_build_object('erro', 'sem_permissao');
  end if;
  select value into _feitas from public.app_settings where key = 'catalogo_correcoes';
  _feitas := coalesce(_feitas, '{}'::jsonb);
  if _feitas ?& _ids then
    return jsonb_build_object('aplicadas', '[]'::jsonb);
  end if;
"""

CATALOGO_FIM = """\

  if array_length(_novas, 1) > 0 then
    -- correção aplicada: o erro que o preparo tenha anotado antes não vale mais
    _feitas := _feitas - 'erro';
    insert into public.app_settings (key, value)
    values ('catalogo_correcoes', _feitas)
    on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('aplicadas', to_jsonb(_novas));
end;
$catalogo$;

revoke all on function public.catalogo_corrigir() from public, anon, authenticated;
grant execute on function public.catalogo_corrigir() to service_role;

"""


VERIFICAR = RAIZ / "scripts" / "verificar-instancia.sql"
MARCA_CORRECOES = re.compile(r"(-- @@CORRECOES-INICIO@@\n)(.*?)(\n\s*-- @@CORRECOES-FIM@@)", re.S)


def lista_da_conferencia():
    ids = ", ".join(f"'{c['id']}'" for c in CORRECOES)
    return f"          array[{ids}]::text[]"


def confere_conferencia(escreve):
    """A conferência 2.7 de scripts/verificar-instancia.sql espera os ids de CORRECOES."""
    texto = VERIFICAR.read_text()
    m = MARCA_CORRECOES.search(texto)
    if not m:
        sys.exit("scripts/verificar-instancia.sql sem os marcadores @@CORRECOES-INICIO@@/@@CORRECOES-FIM@@")
    if m.group(2) == lista_da_conferencia():
        return
    if not escreve:
        sys.exit("a conferência 2.7 (scripts/verificar-instancia.sql) não tem os ids de CORRECOES: "
                 "gere o preparo de novo")
    VERIFICAR.write_text(texto[:m.start(2)] + lista_da_conferencia() + texto[m.end(2):])
    print("scripts/verificar-instancia.sql: lista da conferência 2.7 atualizada", file=sys.stderr)


def inclusao_do_catalogo(c):
    """Linha nova do catálogo (tipo "incluir"): insert que não toca a linha existente."""
    linha = c["incluir"]
    if "set" in c:
        sys.exit(f"correção {c['id']}: use \"set\" ou \"incluir\", não os dois")
    fora = [k for k in linha if k not in COLUNAS_DE_INCLUSAO]
    if fora:
        sys.exit(f"correção {c['id']}: coluna fora da lista de inclusão ({', '.join(fora)}); "
                 "is_primary e colunas técnicas não entram por aqui")
    for k in ("capability", "model_id", "provider"):
        if k not in linha:
            sys.exit(f"correção {c['id']}: inclusão sem {k}")
    if (linha["model_id"], linha["provider"]) != (f"'{c['model_id']}'", f"'{c['provider']}'"):
        sys.exit(f"correção {c['id']}: model_id e provider da linha diferentes dos da correção")
    colunas = ", ".join(linha)
    valores = ",\n      ".join(linha.values())
    return (
        f"\n  -- {c['porque']}\n"
        f"  if not (_feitas ? '{c['id']}') then\n"
        f"    insert into public.video_models ({colunas})\n"
        f"    values (\n      {valores})\n"
        "    on conflict (capability, model_id) do nothing;\n"
        "    get diagnostics _n = row_count;\n"
        "    -- decidida sempre: entrou agora (1) ou a instância já tinha a linha (0)\n"
        f"    _feitas := _feitas || jsonb_build_object('{c['id']}', jsonb_build_object('em', now(), 'linhas', _n));\n"
        f"    _novas := _novas || '{c['id']}'::text;\n"
        "  end if;\n"
    )


def funcao_do_catalogo():
    ids = [c["id"] for c in CORRECOES]
    if len(set(ids)) != len(ids):
        sys.exit("CORRECOES com id repetido")
    texto = CATALOGO_INICIO.replace("@@IDS@@", ", ".join(f"'{i}'" for i in ids))
    for c in CORRECOES:
        if not re.fullmatch(r"[a-z0-9_]+", c["id"]):
            sys.exit(f"id de correção inválido: {c['id']}")
        if "incluir" in c:
            texto += inclusao_do_catalogo(c)
            continue
        fora = [k for k in c["set"] if k not in COLUNAS_DE_CORRECAO]
        if fora:
            sys.exit(f"correção {c['id']}: coluna fora da lista permitida ({', '.join(fora)}); "
                     "is_primary e colunas técnicas não se corrigem por aqui")
        for valor in (c["model_id"], c["provider"]):
            if "'" in valor:
                sys.exit(f"correção {c['id']}: aspas em model_id ou provider")
        se = c.get("se")
        if se is not None and se not in CONDICOES_DE_CORRECAO:
            sys.exit(f"correção {c['id']}: condição fora da lista permitida ({se})")
        atribuicoes = ",\n           ".join(f"{k} = {v}" for k, v in c["set"].items())
        alvo = f"model_id = '{c['model_id']}' and provider = '{c['provider']}'"
        texto += (
            f"\n  -- {c['porque']}\n"
            f"  if not (_feitas ? '{c['id']}') then\n"
            f"    update public.video_models\n"
            f"       set {atribuicoes}\n"
            f"     where {alvo}" + (f"\n       and {se}" if se else "") + ";\n"
            "    get diagnostics _n = row_count;\n"
            "    -- decidida (aplicada, ou pulada pela condição) quando o modelo existe\n"
            f"    if _n > 0 or exists (select 1 from public.video_models where {alvo}) then\n"
            f"      _feitas := _feitas || jsonb_build_object('{c['id']}', jsonb_build_object('em', now(), 'linhas', _n));\n"
            f"      _novas := _novas || '{c['id']}'::text;\n"
            "    end if;\n"
            "  end if;\n"
        )
    return texto + CATALOGO_FIM


PRINCIPAL = """\
-- Instância nova se prepara sozinha (versão @@VERSAO@@ do preparo).
-- GERADO por scripts/gerar-preparo-instancia.py a partir de
-- supabase/seed-instancia.sql — não edite à mão.
--
@@AVISO@@--
-- O Remix do Lovable copia tabelas, funções e policies, mas não as linhas
-- semeadas, os GRANT/REVOKE, a filiação no Realtime nem o gatilho em
-- auth.users. Um remix de 11/11 nasceu sem nenhum canal e toda geração falhava
-- com "Nenhum canal habilitado na instância".
--
-- `preparar_instancia()` roda o seed, que mora nas funções
-- `preparar_instancia_parte_NN()` (função o Remix copia; em partes porque o
-- agente do Lovable não aplica migration grande). O app a chama no primeiro
-- acesso. Regras:
--   · instância pronta (canais, modelos de vídeo, Realtime e gatilho no lugar,
--     e o último preparo sem falha) → devolve 'pronta' sem rodar o seed; só
--     aplica correção de catálogo pendente, se houver e se quem chama pode;
--   · sem admin na instância → qualquer chamada prepara (é o /login do remix
--     novo, antes de existir conta; os privilégios do cofre fecham aqui, antes
--     de qualquer chave ser gravada);
--   · com admin → só admin (ou o servidor) prepara; os outros recebem
--     'sem_permissao'.
-- Nenhuma função recebe parâmetro e nenhuma grava segredo de provedor. Cada
-- statement roda isolado: um que falhe não impede os seguintes.
--
-- Tempo (12/11): o /login chama como `anon`, que no Supabase tem
-- statement_timeout de 3 s (authenticated: 8 s). Estouro de tempo não é pego por
-- `exception when others` e desfazia o preparo inteiro. A função declara o
-- próprio limite (`set statement_timeout`): o PostgREST aplica as configurações
-- da função à transação da chamada RPC, antes de ela começar. `lock_timeout`
-- faz um statement que espera trava falhar sozinho (e ser anotado) em vez de
-- segurar os outros.
--
-- Resultado gravado (12/11): app_settings.preparo_instancia guarda a versão, o
-- estado ('ok' ou 'incompleta'), as falhas e quantas vezes rodou. O preparo
-- incompleto roda de novo no próximo acesso de quem pode, até 3 vezes por
-- versão; depois para de insistir e a falha fica legível na linha. Instância
-- sem a linha e com o básico no lugar (preparada antes da versão 59, caso do
-- original) segue 'pronta' e NÃO roda o seed: seed novo chega a instância
-- antiga por migration; correção de catálogo, por catalogo_corrigir().
--
-- Dois acessos ao mesmo tempo (12/11): a trava é `pg_try_advisory_xact_lock`.
-- Quem chega com o preparo em curso recebe 'preparando' na hora e o app espera
-- e pergunta de novo.
--
-- Repetição (21/11, scan de segurança): preparo incompleto roda de novo TODAS
-- as partes, na ordem fixa, até a última, que é sempre o bloco de fecho dos
-- privilégios. As partes são chamadas pelo nome, escrito no próprio código
-- desta função: nada do que está gravado em tabela (nem `partes_falhas`, nem
-- `modo`) escolhe o que roda; a linha gravada só conta rodadas e guarda o
-- histórico. Cada função do seed aparece uma vez só nas partes, já na
-- definição final: nenhuma rodada instala definição antiga.
--
-- Partes (13/11): o agente do Lovable recusa migration que escreve nas tabelas
-- de arquivos do Supabase, e o Remix NÃO copia as funções que as citam (as
-- partes 02, 07 e 08 da versão 47 não existem num remix novo). O bucket e as
-- policies de arquivos vêm com o schema clonado: o preparo não os refaz. A
-- ordem são só as partes desta versão (10 em diante), com o seed inteiro menos
-- os statements de arquivos. As partes de versões anteriores (01 a 09) ficam
-- instaladas e não são chamadas.
--
-- MODO, decidido pelo ESTADO da instância a cada rodada (13/11):
--   · 'completo' = o seed inteiro. Só em instância VAZIA: nenhum usuário,
--     nenhum papel, nenhuma peça. É o remix novo; o único dado que pode
--     existir é o do próprio seed, e o seed o reescreve igual (21/11: antes o
--     modo também lia a linha gravada; agora só o estado da instância decide).
--   · 'reparo' = em qualquer outro caso. NENHUM insert/update/delete do seed
--     roda: o catálogo, os canais e os ajustes da instância não são tocados (o
--     seed faz `on conflict do update` no catálogo de vídeo). O reparo refaz
--     estrutura (create … if not exists, colunas), funções do seed,
--     privilégios, Realtime, gatilhos, policies e constraints. O que já está
--     igual é pulado sem tocar na tabela: constraint, gatilho, policy, coluna,
--     índice, tabela, replica identity, RLS ligada e default. Ainda rodam, e
--     mexem no catálogo do banco por um instante: grant/revoke, create or
--     replace function, comment e os blocos `do` do seed. Duas coisas de infraestrutura também rodam no reparo, por
--     decisão: os segredos de rotina no cofre, criados SÓ SE FALTAREM (nunca
--     regravados), e rotinas_preparar() (segredos de rotina e endereço da
--     instância, que também só grava o que falta). E uma escrita de dado
--     deliberada, nos dois modos: catalogo_corrigir(), abaixo, que aplica cada
--     correção do catálogo de vídeo uma vez por instância.
--   Vale para todo caminho: sem a linha e com item do básico faltando (o
--   original, se um gatilho sumir, roda 'reparo'); linha 'ok' e básico quebrado
--   depois; linha 'incompleta' de outra versão; linha 'incompleta' desta versão
--   em instância já em uso (o que faltou de dado fica anotado em
--   `dados_pendentes`, para conserto à mão).
--
-- Versão nova reabre as rodadas (13/11): `tentativas` vale só para a versão que
-- a gravou. Esgotadas as 3 rodadas desta versão com o básico ainda faltando, a
-- função responde 'incompleta:…' sem rodar de novo (antes, linha 'ok' com o
-- básico quebrado rodava o seed a cada acesso, sem limite).
--
-- Primeira falha (13/11): `falhas_primeira` guarda o erro da primeira rodada
-- desta versão (as repetições regravavam `falhas`) e `anterior` guarda o
-- resultado da versão anterior.

-- Rotinas (12/11, migrations 0059 e 0060): depois das partes o preparo chama
-- rotinas_preparar(), que gera os segredos de rotina e grava o endereço da
-- instância. As rotinas que chamam edge function NÃO são agendadas pelo banco
-- (trava da plataforma): o próprio app as dispara. Falha entra em
-- `falhas` ('rotinas <item>: motivo') sem derrubar o resto.

create or replace function public.preparo_autorizado()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.user_roles where role = 'admin')
      or coalesce(auth.role(), '') = 'service_role'
      or exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin');
$$;

@@CATALOGO@@create or replace function public.preparar_instancia()
returns text
language plpgsql
security definer
set search_path = public
set statement_timeout = '120s'
set lock_timeout = '15s'
as $preparo$
declare
  _versao constant integer := @@VERSAO@@;
  _maximo constant integer := 3;
  _n integer;
  _saida text;
  _falhas text := '';
  _anterior jsonb;
  _tentativas integer;
  _basico boolean;
  _falhou text[] := '{}';
  _rotinas jsonb;
  _r record;
  _mesma boolean;
  _modo text;
  _em_uso boolean;
  _primeira text;
  _historico jsonb;
  _pendentes jsonb;
  _inicio constant timestamptz := clock_timestamp();
begin
  for _n in 1..2 loop
    select value into _anterior from public.app_settings where key = 'preparo_instancia';
    -- rodadas contam por versão: registro de outra versão não esgota esta
    _mesma := coalesce(_anterior ->> 'versao', '') = _versao::text;
    _tentativas := case when _mesma and coalesce(_anterior ->> 'tentativas', '') ~ '^[0-9]+$'
                        then (_anterior ->> 'tentativas')::integer else 0 end;
    _basico := exists (
         select 1 from public.channels
       ) and exists (
         select 1 from public.video_models
       ) and exists (
         select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public'
       ) and exists (
         select 1 from pg_trigger t
           join pg_class c on c.oid = t.tgrelid
           join pg_namespace n on n.oid = c.relnamespace
          where not t.tgisinternal and n.nspname = 'auth' and t.tgname = 'on_auth_user_created'
       );
    if _basico and (
         _anterior is null
         or _anterior ->> 'estado' = 'ok'
         or _tentativas >= _maximo
       ) then
      -- instância pronta: a única coisa que ainda pode chegar é correção de
      -- catálogo pendente (uma vez cada; sem pendência não escreve nada)
      if public.preparo_autorizado() then
        begin
          perform public.catalogo_corrigir();
        exception when others then
          -- nunca quebra o /login; o erro fica em catalogo_correcoes.erro, onde a
          -- conferência o lê. Só regrava quando o motivo muda (sem escrita a
          -- cada acesso); a próxima correção que der certo apaga o registro.
          _saida := left(sqlerrm, 300);
          begin
            insert into public.app_settings (key, value)
            values ('catalogo_correcoes',
                    jsonb_build_object('erro', jsonb_build_object('em', now(), 'motivo', _saida)))
            on conflict (key) do update
              set value = public.app_settings.value || excluded.value
              where public.app_settings.value -> 'erro' ->> 'motivo' is distinct from _saida;
          exception when others then
            null;
          end;
        end;
      end if;
      return 'pronta';
    end if;
    -- as rodadas desta versão acabaram e o básico segue faltando: não insiste a
    -- cada acesso; o conserto é à mão (scripts/verificar-instancia.sql diz o quê)
    if _mesma and _tentativas >= _maximo then
      return 'incompleta:' || E'\\n' || 'básico ausente depois de ' || _tentativas
             || ' rodadas da versão ' || _versao || ' (canais, modelos de vídeo, Realtime ou gatilho de cadastro)';
    end if;
    if _n = 2 then
      exit;
    end if;

    if not public.preparo_autorizado() then
      return 'sem_permissao';
    end if;

    -- dois acessos ao mesmo tempo não preparam em dobro: o segundo não espera
    -- (lock_timeout derrubaria a espera): recebe 'preparando' e o app tenta de novo
    if not pg_try_advisory_xact_lock(hashtext('preparar_instancia')) then
      return 'preparando';
    end if;
  end loop;

  -- O MODO sai só do estado da instância, nunca da linha gravada. 'completo'
  -- (o seed inteiro) só em instância vazia; qualquer sinal de uso → 'reparo',
  -- que não roda insert/update/delete do seed.
  _em_uso := exists (select 1 from public.user_roles)
          or exists (select 1 from auth.users)
          or exists (select 1 from public.content_pieces);
  _modo := case when _em_uso then 'reparo' else 'completo' end;

  if _mesma then
    _primeira := _anterior ->> 'falhas_primeira';
    _historico := _anterior -> 'anterior';
    _pendentes := _anterior -> 'dados_pendentes';
    -- o 'completo' parou e a instância entrou em uso: o reparo não repõe o
    -- dado que faltou nessas partes; fica anotado para conserto à mão (só
    -- anotação: não muda o que roda)
    if _anterior ->> 'estado' = 'incompleta' and _modo = 'reparo'
       and coalesce(_anterior ->> 'modo', 'completo') = 'completo' then
      _pendentes := coalesce(_anterior -> 'partes_falhas', '[]'::jsonb);
    end if;
  elsif _anterior is not null then
    _historico := jsonb_build_object(
      'versao', _anterior -> 'versao',
      'estado', _anterior -> 'estado',
      'tentativas', _anterior -> 'tentativas',
      'falhas', left(coalesce(_anterior ->> 'falhas_primeira', _anterior ->> 'falhas'), 1500));
  end if;
  -- as partes leem o modo daqui (vale só nesta transação)
  perform set_config('preparo.modo', _modo, true);

  -- só as partes desta versão, todas, na ordem fixa, chamadas pelo nome (sem
  -- SQL dinâmico): sobra de outra versão não roda
@@PARTES@@
  -- segredos de rotina e endereço da instância (0059 e 0060); nada é agendado
  -- aqui. Roda nos dois modos: só grava o que falta.
  if to_regprocedure('public.rotinas_preparar()') is not null then
    begin
      _rotinas := public.rotinas_preparar();
      for _r in select f ->> 'item' as item, f ->> 'erro' as erro
                  from jsonb_array_elements(coalesce(_rotinas -> 'falhas', '[]'::jsonb)) f loop
        _falhas := _falhas || E'\\n' || 'rotinas ' || coalesce(_r.item, '?') || ': ' || coalesce(_r.erro, '');
      end loop;
    exception when others then
      _falhas := _falhas || E'\\n' || 'rotinas: ' || sqlerrm;
    end;
  end if;

  -- correções do catálogo de vídeo: nos dois modos, uma vez cada
  begin
    _rotinas := public.catalogo_corrigir();
    if _rotinas ? 'erro' then
      _falhas := _falhas || E'\\n' || 'catálogo: ' || (_rotinas ->> 'erro');
    end if;
  exception when others then
    _falhas := _falhas || E'\\n' || 'catálogo: ' || sqlerrm;
  end;

  -- o preparo só termina 'ok' com o básico no lugar. No modo reparo o dado não é
  -- semeado: canal ou modelo de vídeo que falte fica dito aqui, para conserto à
  -- mão pelo bloco do seed (supabase/seed-instancia.sql)
  if not exists (select 1 from public.channels) then
    _falhas := _falhas || E'\\n' || 'básico: nenhum canal (modo ' || _modo || ')';
  end if;
  if not exists (select 1 from public.video_models) then
    _falhas := _falhas || E'\\n' || 'básico: nenhum modelo de vídeo (modo ' || _modo || ')';
  end if;
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public') then
    _falhas := _falhas || E'\\n' || 'básico: nenhuma tabela no Realtime';
  end if;
  if not exists (select 1 from pg_trigger t
                   join pg_class c on c.oid = t.tgrelid
                   join pg_namespace n on n.oid = c.relnamespace
                  where not t.tgisinternal and n.nspname = 'auth' and t.tgname = 'on_auth_user_created') then
    _falhas := _falhas || E'\\n' || 'básico: gatilho de cadastro ausente';
  end if;

  -- o erro da primeira rodada desta versão não é sobrescrito pelas repetições
  _primeira := coalesce(_primeira, nullif(left(_falhas, 4000), ''));

  insert into public.app_settings (key, value)
  values ('preparo_instancia', jsonb_strip_nulls(jsonb_build_object(
    'versao', _versao,
    'estado', case when _falhas = '' then 'ok' else 'incompleta' end,
    'modo', _modo,
    'falhas', nullif(left(_falhas, 4000), ''),
    'falhas_primeira', _primeira,
    'partes_falhas', to_jsonb(_falhou),
    'dados_pendentes', case when jsonb_typeof(_pendentes) = 'array' and jsonb_array_length(_pendentes) > 0
                            then _pendentes end,
    'tentativas', _tentativas + 1,
    'anterior', _historico,
    'duracao_ms', round(extract(epoch from clock_timestamp() - _inicio) * 1000),
    'em', now()
  )))
  on conflict (key) do update set value = excluded.value;

  if _falhas <> '' then
    return 'incompleta:' || left(_falhas, 1500);
  end if;
  return 'preparada';
end;
$preparo$;

-- Exceções deliberadas da conferência 0.92 (teto 2): has_any_admin() e esta. O
-- /login de uma instância nova chama preparar_instancia() antes de existir conta.
revoke all on function public.preparo_autorizado() from public, anon, authenticated;
revoke all on function public.preparar_instancia() from public, anon, authenticated;
grant execute on function public.preparar_instancia() to anon, authenticated, service_role;
"""

PARTE_INICIO = """\
-- Parte {n:02d} do preparo da instância (versão {versao}; {total} partes, da 10 em diante).
-- GERADO por scripts/gerar-preparo-instancia.py — não edite à mão.
--
{aviso}
create or replace function public.preparar_instancia_parte_{n:02d}()
returns text
language plpgsql
security definer
set search_path = public
as $parte$
declare
  _f text := '';
  -- insert/update/delete do seed só roda quando o orquestrador declarou o modo
  -- 'completo' nesta transação. Sem modo (parte chamada direto) ou em 'reparo',
  -- nenhum dado é escrito.
  _dados constant boolean := coalesce(current_setting('preparo.modo', true), '') = 'completo';
begin
  if not public.preparo_autorizado() then
    return 'sem_permissao';
  end if;
"""

PARTE_FIM = """\
  return _f;
end;
$parte$;

revoke all on function public.preparar_instancia_parte_{n:02d}() from public, anon, authenticated;
"""

# FIXAS: partes da versão 47 que têm os statements de arquivos do seed (bucket e
# policies). NÃO entram na ordem do preparo (13/11/2026): o Remix não copia
# função que cita as tabelas de arquivos, e o bucket e as policies vêm com o
# schema clonado. Servem só de referência: o gerador confere que cada statement
# de arquivos do seed atual está, byte a byte, numa delas (ou seja, não mudou
# desde a versão 47; se mudar, o schema do original precisa mudar por outro
# caminho e esta checagem para a geração).
FIXAS = [
    ("preparar_instancia_parte_02", "0049_instancia_se_prepara_sozinha_parte_02.sql"),
    ("preparar_instancia_parte_07", "0054_instancia_se_prepara_sozinha_parte_07.sql"),
    ("preparar_instancia_parte_08", "0055_instancia_se_prepara_sozinha_parte_08.sql"),
]
# Nenhuma parte antiga é reusada (13/11/2026): a parte 01 da versão 62 tinha
# insert sem o regime `_dados`, e o modo reparo não pode escrever dado. O começo
# do seed entra nas partes novas como o resto.
PRIMEIRA_NOVA = 10
ARQUIVOS = "storage" + "."  # o texto das partes não pode citar essas tabelas
PROIBIDO = [ARQUIVOS, "cron.job", "cron.schedule"]
GERADAS = "instancia_se_prepara_sozinha"  # migrations do preparo: cópia do seed, não fonte

DADO = re.compile(r"^(insert\s+into|update|delete\s+from)\s", re.I)
SOLTA = re.compile(r"^(drop\s+\w[\w\s]*?\s+if\s+exists\b"
                   r"|alter\s+table\s+[\w.\"]+\s+drop\s+constraint\s+if\s+exists\b)", re.I)
ADD_CONSTRAINT = re.compile(r"\badd\s+constraint\s+(\"?[\w]+\"?)", re.I)
FUNCAO = re.compile(r"create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)\s*\(", re.I)


def statements_da_parte(arquivo):
    texto = (MIGRATIONS / arquivo).read_text()
    return [m.group(2) for m in re.finditer(r"begin execute \$p(\d+)\$(.*?)\$p\1\$;", texto, re.S)]


POLICY_DE_ARQUIVOS = re.compile(r"^create\s+policy\s+(\"[^\"]+\"|\w+)\s+on\s+storage\.objects\b", re.I)


def arquivos_por_migration():
    """Statements de arquivos escritos por migration própria (fora das gerações do
    preparo), como a 0175 (o time lê director/, 23/11/2026), e a última definição
    de cada policy de arquivos nelas. É o outro caminho que muda o schema do
    original; o remix os copia com o schema clonado. O statement do seed tem de
    ser, byte a byte, o de uma migration, e a última definição de cada policy no
    seed tem de ser a da última migration que a cria: a checagem segue parando a
    geração se o seed divergir da fonte (ou carregar uma policy já redefinida)."""
    saida, ultima = set(), {}
    for arq in sorted(MIGRATIONS.glob("*.sql")):
        if GERADAS in arq.name:
            continue
        for bruto in seed.statements(arq.read_text()):
            s = seed.sem_comentario_inicial(bruto)
            if ARQUIVOS in s:
                saida.add(s)
                m = POLICY_DE_ARQUIVOS.match(s)
                if m:
                    ultima[m.group(1).strip('"')] = (arq.name, s)
    return saida, ultima


def confere_policies_de_arquivos(todos, ultima):
    """A última definição de cada policy de arquivos no seed é a da última migration."""
    no_seed = {}
    for b in todos:
        m = POLICY_DE_ARQUIVOS.match(b)
        if m:
            no_seed[m.group(1).strip('"')] = b
    for nome, b in no_seed.items():
        if nome in ultima and b != ultima[nome][1]:
            sys.exit(f"policy de arquivos {nome}: o seed não traz a definição da última migration "
                     f"que a cria ({ultima[nome][0]}). Copie a definição da migration para o seed.")


# ── função: seed × última migration ──────────────────────────────────────────

def definicoes(texto):
    """[(nome, (cabecalho, corpo), dinamica)] de toda definição de função de
    public no texto, no nível de cima ou dentro de um `execute $x$ … $x$` (as
    migrations "aplicar"). `cabecalho` é o que vem antes do corpo, já em forma
    canônica; `dinamica` = o texto é o molde de um `format(…)`."""
    saida = []
    for m in FUNCAO.finditer(texto):
        resto = texto[m.start():]
        abre = re.search(r"\bas\s+(\$[A-Za-z_]*\$)", resto)
        if not abre:
            continue
        fim = resto.find(abre.group(1), abre.end())
        if fim < 0:
            continue
        dinamica = bool(re.search(r"format\s*\(\s*\$\w*\$\s*$", texto[:m.start()]))
        corpo = " ".join(resto[abre.end():fim].split())
        saida.append((m.group(1), (cabecalho(resto[:abre.start()]), corpo), dinamica))
    return saida


def cabecalho(texto):
    """Forma canônica do cabeçalho de uma função: argumentos, retorno, linguagem,
    security definer ou não, volatilidade e cada `set`. O seed traz algumas no
    formato de pg_get_functiondef (`SET search_path TO 'public'`) e as
    migrations no formato escrito à mão (`set search_path = public`)."""
    t = " ".join(texto.lower().split())
    abre = t.index("(")
    nivel, fecha = 0, abre
    for i in range(abre, len(t)):
        nivel += t[i] == "("
        nivel -= t[i] == ")"
        if nivel == 0:
            fecha = i
            break
    resto = t[fecha + 1:]
    retorno = re.search(r"returns\s+(.*?)(?=\s+(?:language|security|stable|immutable|volatile|set|as|strict|parallel)\b|\s*$)", resto)
    linguagem = re.search(r"language\s+'?(\w+)'?", resto)
    sets = sorted(
        (nome, re.sub(r"['\"\s]", "", valor))
        for nome, valor in re.findall(r"\bset\s+(\w+)\s*(?:=|\bto\b)\s*(.+?)(?=\s+(?:set|as|language|security|stable|immutable|volatile|returns)\b|\s*$)", resto))
    return (
        "args=" + re.sub(r"\s+", " ", t[abre + 1:fecha]).strip(),
        "returns=" + (retorno.group(1).strip() if retorno else "?"),
        "language=" + (linguagem.group(1) if linguagem else "?"),
        "security=" + ("definer" if "security definer" in resto else "invoker"),
        "volatilidade=" + ("immutable" if re.search(r"\bimmutable\b", resto)
                           else "stable" if re.search(r"\bstable\b", resto) else "volatile"),
        "set=" + ";".join(f"{n}={v}" for n, v in sets),
    )


def confere_funcoes(sql, relatorio=None):
    """A última definição de cada função no seed é a da última migration que a define.

    Compara o statement inteiro: o cabeçalho em forma canônica (argumentos,
    retorno, linguagem, security definer, volatilidade, `set search_path`) e o
    corpo (entre os marcadores `$…$`), sem diferença de espaço. Função
    que a última migration monta por `format(…)` não é comparável e aparece
    assim no relatório. Devolve a lista de divergências.
    """
    do_seed = {}
    for nome, corpo, _ in definicoes(sql):
        do_seed[nome] = corpo
    da_migration = {}
    for caminho in sorted(MIGRATIONS.glob("*.sql")):
        if GERADAS in caminho.name:
            continue
        for nome, corpo, dinamica in definicoes(caminho.read_text()):
            da_migration[nome] = (caminho.name, corpo, dinamica)
    divergentes = []
    for nome in sorted(do_seed):
        if nome not in da_migration:
            estado = "sem migration que a defina (vem do schema base)"
        else:
            arquivo, corpo, dinamica = da_migration[nome]
            if dinamica:
                estado = f"montada por format() em {arquivo}: não comparável"
            elif corpo == do_seed[nome]:
                estado = f"igual a {arquivo} (cabeçalho e corpo)"
            else:
                onde = [a for a, b in zip(corpo[0], do_seed[nome][0]) if a != b]
                onde = (["cabeçalho: migration " + ", ".join(onde)] if onde else []) \
                    + (["corpo"] if corpo[1] != do_seed[nome][1] else [])
                estado = f"DIFERENTE de {arquivo} ({'; '.join(onde)})"
                divergentes.append(f"{nome} (última migration: {arquivo}; {'; '.join(onde)})")
        if relatorio is not None:
            relatorio.append(f"  {nome}: {estado}")
    return divergentes


# ── constraint, gatilho e policy: regras e guarda de "já está igual" ─────────

def confere_constraints(s):
    """`add constraint X` só com o `drop constraint if exists X` no mesmo statement.

    Dentro de bloco `do`, vale a guarda do próprio bloco (consulta a
    pg_constraint ou `exception when duplicate_object`).
    """
    nomes = ADD_CONSTRAINT.findall(s)
    if not nomes:
        return
    if re.match(r"do\s", s, re.I):
        if "pg_constraint" in s or "duplicate_object" in s:
            return
        sys.exit("bloco do com add constraint sem guarda (pg_constraint ou duplicate_object): " + s[:120])
    for nome in nomes:
        if not re.search(r"drop\s+constraint\s+if\s+exists\s+" + re.escape(nome) + r"\s*,", s, re.I):
            sys.exit(f"add constraint {nome} sem `drop constraint if exists {nome},` no MESMO statement: "
                     "junte os dois num alter table só (" + " ".join(s.split())[:120] + ")")


def grupos(statements_):
    """Junta cada `drop … if exists` ao statement seguinte: rodam no mesmo bloco."""
    saida, atual = [], []
    for s in statements_:
        atual.append(s)
        solta = SOLTA.match(s) and not ADD_CONSTRAINT.search(s)
        if not solta:
            saida.append(atual)
            atual = []
    if atual:
        saida.append(atual)
    return saida


# A comparação "já está igual" é feita sobre o texto normalizado dos dois lados
# (o do catálogo, em SQL; o do seed, aqui): minúsculas, sem espaço, parêntese,
# aspas duplas, `public.` e cast. Diferença de normalização só faz o statement
# rodar (como sempre rodou); nunca faz pular o que mudou de verdade, a não ser
# que a mudança seja só de parêntese ou de cast.
def norm(texto):
    t = texto.lower().replace("::integer", "::int")
    t = re.sub(r"::[a-z_][a-z_0-9.]*(\[\])?", "", t)
    return re.sub(r"[\s()\"]|public\.", "", t)


NORM_SQL = ("regexp_replace(regexp_replace(lower({x}), '::[a-z_][a-z_0-9.]*(\\[\\])?', '', 'g'), "
            "'[[:space:]()\"]|public\\.', '', 'g')")
EVENTOS = ["insert", "delete", "update", "truncate"]  # a ordem em que o catálogo os escreve


def literal(texto, marca):
    tag = f"${marca}$"
    if tag in texto:
        sys.exit(f"marcador {tag} aparece no texto normalizado")
    return f"{tag}{texto}{tag}"


def guarda_constraint(grupo, n):
    if len(grupo) != 1:
        return None
    m = re.match(r"alter\s+table\s+public\.(\w+)\s+drop\s+constraint\s+if\s+exists\s+(\w+)\s*,\s*"
                 r"add\s+constraint\s+(\w+)\s+(.*);\s*$", grupo[0], re.I | re.S)
    if not m or m.group(2) != m.group(3):
        return None
    tabela, nome, definicao = m.group(1), m.group(2), m.group(4)
    return ("exists (select 1 from pg_constraint k\n"
            f"                   where k.conrelid = to_regclass('public.{tabela}') and k.conname = '{nome}'\n"
            f"                     and {NORM_SQL.format(x='pg_get_constraintdef(k.oid)')}\n"
            f"                       = {literal(norm(definicao), f'g{n}')})")


def guarda_gatilho(grupo, n):
    if len(grupo) != 2:
        return None
    d = re.match(r"drop\s+trigger\s+if\s+exists\s+(\w+)\s+on\s+([\w.]+)\s*;\s*$", grupo[0], re.I)
    c = re.match(r"create\s+trigger\s+(\w+)\s+(before|after)\s+(.+?)\s+on\s+([\w.]+)\s+(.*);\s*$",
                 grupo[1], re.I | re.S)
    if not d or not c or d.group(1) != c.group(1) or d.group(2) != c.group(4):
        return None
    eventos = [e.strip().lower() for e in re.split(r"\s+or\s+", c.group(3), flags=re.I)]
    if any(e not in EVENTOS for e in eventos):
        return None  # `update of coluna` e afins: roda sempre
    eventos.sort(key=EVENTOS.index)
    esperado = (f"create trigger {c.group(1)} {c.group(2)} {' or '.join(eventos)} "
                f"on {c.group(4)} {c.group(5)}")
    return ("exists (select 1 from pg_trigger t\n"
            f"                   where t.tgrelid = to_regclass('{c.group(4)}') and t.tgname = '{c.group(1)}'\n"
            "                     and not t.tgisinternal and t.tgenabled <> 'D'\n"
            f"                     and {NORM_SQL.format(x='pg_get_triggerdef(t.oid)')}\n"
            f"                       = {literal(norm(esperado), f'g{n}')})")


def guarda_policy(grupo, n):
    if len(grupo) < 2:
        return None
    # drops a mais no grupo (policy antiga que sai de vez): só pula se elas já não existem
    ausentes = ""
    for extra in grupo[:-2]:
        e = re.match(r"drop\s+policy\s+if\s+exists\s+\"?(\w+)\"?\s+on\s+public\.(\w+)\s*;\s*$", extra, re.I)
        if not e:
            return None
        ausentes += ("\n                 and not exists (select 1 from pg_policies p where p.schemaname = 'public'"
                     f" and p.tablename = '{e.group(2)}' and p.policyname = '{e.group(1)}')")
    d = re.match(r"drop\s+policy\s+if\s+exists\s+\"?(\w+)\"?\s+on\s+public\.(\w+)\s*;\s*$", grupo[-2], re.I)
    c = re.match(r"create\s+policy\s+\"?(\w+)\"?\s+on\s+public\.(\w+)\s+for\s+(\w+)\s+to\s+(\w+)\s+"
                 r"(?:using\s*\((.*?)\)\s*)?(?:with\s+check\s*\((.*)\)\s*)?;\s*$", grupo[-1], re.I | re.S)
    if not d or not c or d.group(1) != c.group(1) or d.group(2) != c.group(2):
        return None
    usando, checagem = c.group(5) or "", c.group(6) or ""
    if re.search(r"\bwith\s+check\b", usando, re.I):
        return None
    qual = NORM_SQL.format(x="coalesce(p.qual, '')")
    check = NORM_SQL.format(x="coalesce(p.with_check, '')")
    return ("exists (select 1 from pg_policies p\n"
            f"                   where p.schemaname = 'public' and p.tablename = '{c.group(2)}'\n"
            f"                     and p.policyname = '{c.group(1)}' and p.permissive = 'PERMISSIVE'\n"
            f"                     and lower(p.cmd) = '{c.group(3).lower()}' and p.roles = '{{{c.group(4).lower()}}}'::name[]\n"
            f"                     and {qual}\n"
            f"                       = {literal(norm(usando), f'g{n}')}\n"
            f"                     and {check}\n"
            f"                       = {literal(norm(checagem), f'h{n}')})" + ausentes)


def guarda_estrutura(grupo, n):
    """Statement de estrutura que já está aplicado: pula sem tocar na tabela."""
    if len(grupo) != 1:
        return None
    s = " ".join(grupo[0].split())
    m = re.match(r"alter table public\.(\w+) replica identity full;$", s, re.I)
    if m:
        return (f"exists (select 1 from pg_class c where c.oid = to_regclass('public.{m.group(1)}')"
                " and c.relreplident = 'f')")
    m = re.match(r"alter table public\.(\w+) enable row level security;$", s, re.I)
    if m:
        return (f"exists (select 1 from pg_class c where c.oid = to_regclass('public.{m.group(1)}')"
                " and c.relrowsecurity)")
    m = re.match(r"alter table public\.(\w+) add column if not exists (\w+) [^,]*;$", s, re.I)
    if m:
        # pg_attribute e não information_schema.columns: esta só mostra coluna
        # em que o papel corrente tem privilégio
        return ("exists (select 1 from pg_attribute a\n"
                f"                   where a.attrelid = to_regclass('public.{m.group(1)}') and a.attname = '{m.group(2)}'\n"
                "                     and a.attnum > 0 and not a.attisdropped)")
    m = re.match(r"alter table public\.(\w+) alter column (\w+) set default (.+);$", s, re.I)
    if m:
        return ("exists (select 1 from pg_attrdef d\n"
                "                    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum\n"
                f"                   where d.adrelid = to_regclass('public.{m.group(1)}') and a.attname = '{m.group(2)}'\n"
                f"                     and {NORM_SQL.format(x='pg_get_expr(d.adbin, d.adrelid)')}\n"
                f"                       = {literal(norm(m.group(3)), f'g{n}')})")
    m = re.match(r"create (?:unique )?index if not exists (\w+) on public\.\w+ ", s, re.I)
    if m:
        return f"to_regclass('public.{m.group(1)}') is not null"
    m = re.match(r"comment on table public\.(\w+) is ('(?:[^']|'')*');$", s, re.I)
    if m:
        return (f"obj_description(to_regclass('public.{m.group(1)}'), 'pg_class')\n"
                f"                   is not distinct from {m.group(2)}")
    m = re.match(r"create table if not exists public\.(\w+) ?\(", s, re.I)
    if m:
        return f"to_regclass('public.{m.group(1)}') is not null"
    return None


def bloco_do_grupo(grupo, n):
    """SQL de um grupo: um bloco begin/exception só (uma subtransação).

    Devolve (texto, é_dado, tem_guarda). O drop e o create de um par rodam no
    mesmo bloco: se o create falhar, o drop é desfeito e o objeto continua lá.
    """
    execucoes = ""
    for i, s in enumerate(grupo):
        tag = f"$p{n + i}$"
        if tag in s or "$parte$" in s:
            sys.exit(f"marcador {tag} aparece no próprio statement")
        execucoes += f"    execute {tag}{s}{tag};\n"
    texto = ("  begin\n" + execucoes +
             "  exception when others then _f := _f || E'\\n' || sqlerrm; end;\n")
    dado = all(DADO.match(s) for s in grupo)
    guarda = (guarda_constraint(grupo, n) or guarda_gatilho(grupo, n) or guarda_policy(grupo, n)
              or guarda_estrutura(grupo, n))
    if dado:
        texto = "  if _dados then\n" + texto + "  end if;\n"
    elif guarda:
        texto = f"  -- já está como o seed pede: não roda (não toca na tabela)\n  if not {guarda} then\n" + texto + "  end if;\n"
    return texto, dado, bool(guarda)


def confere_catalogo_no_banco():
    """Catálogo que o seed produz × o que as migrations e os SQL avulsos produzem.

    Precisa de um Postgres de rascunho: PREPARO_PSQL="-h 127.0.0.1 -p 5432 -U postgres".
    Sem ele a geração segue e avisa (a checagem roda as duas histórias de verdade;
    não dá para fazer só lendo texto). Ver scripts/conferir-catalogo.py.
    """
    servidor = os.environ.get("PREPARO_PSQL", "")
    if not servidor:
        print("catálogo NÃO conferido contra as migrations (sem PREPARO_PSQL): rode "
              "scripts/conferir-catalogo.py num Postgres de rascunho antes de aplicar", file=sys.stderr)
        return
    caminho = RAIZ / "scripts" / "conferir-catalogo.py"
    modulo = importlib.util.spec_from_file_location("conferir_catalogo", caminho)
    conferir = importlib.util.module_from_spec(modulo)
    modulo.loader.exec_module(conferir)
    a, b, difs, _, falhas_seed = conferir.compara(servidor)
    print(f"catálogo de vídeo: migrations {len(a)} modelos / seed {len(b)} modelos; "
          f"{len(difs)} diferenças", file=sys.stderr)
    if difs or falhas_seed:
        sys.exit("o seed não deixa o catálogo de vídeo como as migrations deixam:\n  "
                 + "\n  ".join(difs + falhas_seed))


def chave_da_funcao(s):
    """`nome(args)` se o statement é a definição de uma função de public."""
    m = re.match(r"create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)\s*\(", s, re.I)
    if not m:
        return None
    return m.group(1) + "(" + cabecalho(s[:re.search(r"\bas\s+\$", s).start()])[0][5:] + ")"


def so_a_ultima_definicao(statements_):
    """Cada função uma vez só, na definição final, no lugar da primeira.

    O seed guarda a história (a guarda da peça tem três definições). Emitir todas
    fazia uma repetição parcial terminar na definição antiga, quando a parte da
    final não rodava de novo. A final vai no lugar da primeira para que gatilho
    e privilégio que vêm depois já a encontrem.
    """
    ultima = {}
    for s in statements_:
        chave = chave_da_funcao(s)
        if chave:
            ultima[chave] = s
    saida, feitas = [], set()
    for s in statements_:
        chave = chave_da_funcao(s)
        if chave is None:
            saida.append(s)
        elif chave not in feitas:
            feitas.add(chave)
            saida.append(ultima[chave])
    # conferência: nenhuma função definida duas vezes no que será emitido,
    # contando definição dentro de bloco `do`
    vezes = {}
    for s in saida:
        for nome, _, _ in definicoes(s):
            vezes[nome] = vezes.get(nome, 0) + 1
    repetidas = sorted(n for n, v in vezes.items() if v > 1)
    if repetidas:
        sys.exit("função definida mais de uma vez nas partes (sobrecarga ou definição dentro de "
                 "bloco do): " + ", ".join(repetidas))
    return saida


def chamadas_das_partes(funcoes):
    """Uma chamada estática por parte, na ordem: o orquestrador não monta nome de
    função em tempo de execução nem lê de tabela o que vai rodar (scan de
    segurança de 21/11/2026)."""
    for f in funcoes:
        if not re.fullmatch(r"preparar_instancia_parte_\d{2}", f):
            sys.exit(f"nome de parte inesperado: {f!r}")
    return "".join(
        f"  begin\n"
        f"    _saida := public.{f}();\n"
        f"  exception when others then\n"
        f"    _saida := sqlerrm;\n"
        f"  end;\n"
        f"  if coalesce(_saida, '') <> '' then\n"
        f"    _falhas := _falhas || E'\\n' || '{f}: ' || _saida;\n"
        f"    _falhou := _falhou || '{f}'::text;\n"
        f"  end if;\n"
        for f in funcoes)


def partes_instaladas():
    """Partes da última geração no repositório: (versão, [(numero, arquivo)])."""
    achadas = {}
    for arq in MIGRATIONS.glob(f"*_{GERADAS}_v*_parte_*.sql"):
        m = re.match(rf"\d{{4}}_{GERADAS}_v(\d+)_parte_(\d+)\.sql$", arq.name)
        if m:
            achadas.setdefault(int(m.group(1)), []).append((int(m.group(2)), arq))
    if not achadas:
        sys.exit("nenhuma parte gerada no repositório")
    versao = max(achadas)
    return versao, sorted(achadas[versao])


def main():
    so_conferir = "--conferir" in sys.argv[1:]
    so_orquestrador = "--so-orquestrador" in sys.argv[1:]
    numeros = [a for a in sys.argv[1:] if a.isdigit()]
    primeiro = int(numeros[0]) if numeros else 0
    if not primeiro and not so_conferir:
        sys.exit("uso: gerar-preparo-instancia.py <numero da primeira migration> | --conferir")
    sql = SEED.read_text()
    if "FIM DO SEED" not in sql:
        sys.exit("seed-instancia.sql sem o rodapé: arquivo truncado")
    todos = [b for b in (seed.sem_comentario_inicial(x) for x in seed.statements(sql)) if b]

    relatorio = []
    divergentes = confere_funcoes(sql, relatorio)
    print("função do seed × última migration que a define:", file=sys.stderr)
    print("\n".join(relatorio), file=sys.stderr)
    if divergentes:
        sys.exit("o seed define função com corpo diferente do da última migration (o preparo a "
                 "regrediria em toda instância): " + "; ".join(divergentes)
                 + ". Copie a definição da migration para o bloco dela no seed.")

    por_migration, ultima_policy = arquivos_por_migration()
    fixos = set(x for _, arq in FIXAS for x in statements_da_parte(arq)) | por_migration
    confere_policies_de_arquivos(todos, ultima_policy)
    for b in todos:
        if ARQUIVOS in b and b not in fixos:
            sys.exit("statement de arquivos do seed que não está nas partes fixas (mudou desde a "
                     "versão 47) nem, igual, numa migration própria: " + b[:120])
        confere_constraints(b)
    funcao_do_catalogo()  # valida CORRECOES
    confere_catalogo_no_banco()
    if so_conferir:
        confere_conferencia(escreve=False)
        so_a_ultima_definicao([b for b in todos if ARQUIVOS not in b])
        print("seed conferido: funções, statements de arquivos, constraints e a lista da "
              "conferência 2.7", file=sys.stderr)
        return

    confere_conferencia(escreve=True)
    sem_arquivos = [b for b in todos if ARQUIVOS not in b]
    restantes = so_a_ultima_definicao(sem_arquivos)
    blocos, n, dados, guardas = [], 1, 0, 0
    for grupo in grupos(restantes):
        texto, dado, guarda = bloco_do_grupo(grupo, n)
        n += len(grupo)
        dados += len(grupo) if dado else 0
        guardas += 1 if guarda else 0
        blocos.append(texto)
    # um grupo (drop … if exists + o statement seguinte) nunca é dividido
    partes, atual, tamanho = [], [], 0
    for bloco in blocos:
        if atual and tamanho + len(bloco) > LIMITE:
            partes.append(atual)
            atual, tamanho = [], 0
        atual.append(bloco)
        tamanho += len(bloco)
    if atual:
        partes.append(atual)
    # sobra pequena no fim (o bloco de fecho sozinho) entra na parte anterior, com
    # folga de 15% no limite: uma parte a mais só por causa dela mudaria o
    # cabeçalho de todas as partes e o número da migration do orquestrador
    if len(partes) > 1:
        ultima, penultima = len("".join(partes[-1])), len("".join(partes[-2]))
        if ultima < LIMITE * 0.25 and penultima + ultima <= LIMITE * 1.15:
            partes[-2:] = [partes[-2] + partes[-1]]

    if so_orquestrador:
        # As partes da última geração ficam; só o orquestrador é novo. Vale só
        # quando o seed atual geraria exatamente essas partes (fora a linha da
        # versão no cabeçalho): senão, gere tudo de novo.
        versao_partes, instaladas = partes_instaladas()
        if len(instaladas) != len(partes):
            sys.exit(f"o seed geraria {len(partes)} partes; a versão {versao_partes} tem "
                     f"{len(instaladas)}: gere tudo de novo, sem --so-orquestrador")
        aviso = AVISO_BASE.rstrip("\n")
        for i, (parte, (numero, arq)) in enumerate(zip(partes, instaladas)):
            esperado = (PARTE_INICIO.format(n=numero, total=len(partes), versao=versao_partes,
                                            aviso=aviso)
                        + "".join(parte) + PARTE_FIM.format(n=numero))
            if numero != PRIMEIRA_NOVA + i or arq.read_text() != esperado:
                sys.exit(f"{arq.name} não é o que o seed atual gera: gere tudo de novo, "
                         "sem --so-orquestrador")
        funcoes = [f"preparar_instancia_parte_{n:02d}" for n, _ in instaladas]
        nome = f"{primeiro:04d}_{GERADAS}_v{primeiro}_orquestrador"
        ocupados = [v.name for v in MIGRATIONS.glob(f"{primeiro:04d}_*.sql") if v.stem != nome]
        if ocupados:
            sys.exit("número já usado por outra migration: " + ", ".join(ocupados))
        principal = (PRINCIPAL.replace("@@VERSAO@@", str(primeiro))
                     .replace("@@AVISO@@", AVISO_BASE)
                     .replace("@@CATALOGO@@", funcao_do_catalogo())
                     .replace("@@PARTES@@", chamadas_das_partes(funcoes)))
        for proibido in PROIBIDO:
            if proibido in principal:
                sys.exit(f"o orquestrador cita {proibido!r}")
        (MIGRATIONS / f"{nome}.sql").write_text(principal)
        print(f"partes da versão {versao_partes} conferidas e mantidas; orquestrador novo, "
              f"versão {primeiro}", file=sys.stderr)
        print(nome)
        return

    sufixo = f"instancia_se_prepara_sozinha_v{primeiro}"
    ocupados = sorted(
        velho.name for i in range(primeiro, primeiro + len(partes) + 1)
        for velho in MIGRATIONS.glob(f"{i:04d}_*.sql")
        if not re.match(rf"\d{{4}}_{sufixo}(_parte_\d+)?\.sql$", velho.name)
    )
    if ocupados:
        sys.exit("números já usados por outra migration: " + ", ".join(ocupados))
    # regravar a MESMA versão: os arquivos da geração anterior saem antes (a
    # contagem de partes pode mudar e sobraria um orquestrador velho)
    for velho in MIGRATIONS.glob(f"*_{sufixo}*.sql"):
        if re.match(rf"\d{{4}}_{sufixo}(_parte_\d+)?\.sql$", velho.name):
            velho.unlink()

    aviso = AVISO_BASE.rstrip("\n")
    nomes, funcoes_novas = [], []
    for i, parte in enumerate(partes):
        numero = PRIMEIRA_NOVA + i
        funcao = f"preparar_instancia_parte_{numero:02d}"
        funcoes_novas.append(funcao)
        nome = f"{primeiro + i:04d}_{sufixo}_parte_{numero:02d}"
        texto = (PARTE_INICIO.format(n=numero, total=len(partes), versao=primeiro, aviso=aviso)
                 + "".join(parte) + PARTE_FIM.format(n=numero))
        for proibido in PROIBIDO:
            if proibido in texto:
                sys.exit(f"{nome}: a parte cita {proibido!r}")
        (MIGRATIONS / f"{nome}.sql").write_text(texto)
        nomes.append(nome)

    principal = (PRINCIPAL.replace("@@VERSAO@@", str(primeiro))
                 .replace("@@AVISO@@", AVISO_BASE)
                 .replace("@@CATALOGO@@", funcao_do_catalogo())
                 .replace("@@PARTES@@", chamadas_das_partes(funcoes_novas)))
    for proibido in PROIBIDO:
        if proibido in principal:
            sys.exit(f"o orquestrador cita {proibido!r}")
    # o orquestrador vem por último: quando ele passa a valer, as partes já existem
    nome = f"{primeiro + len(partes):04d}_{sufixo}"
    (MIGRATIONS / f"{nome}.sql").write_text(principal)
    nomes.append(nome)

    maior = max(len("".join(p)) for p in partes)
    print(f"{len(todos)} statements: {len(todos) - len(sem_arquivos)} de arquivos fora do preparo "
          f"(vêm com o schema), {len(sem_arquivos) - len(restantes)} definições antigas de função "
          f"fora (fica a final), {len(restantes)} em {len(partes)} partes (maior: {maior} bytes); "
          f"{dados} de dado (só no modo completo); {guardas} com guarda de 'já está como o seed pede'; "
          f"{len(CORRECOES)} correções de catálogo", file=sys.stderr)
    print("ordem: " + ", ".join(funcoes_novas), file=sys.stderr)
    print("\n".join(nomes))


if __name__ == "__main__":
    main()
