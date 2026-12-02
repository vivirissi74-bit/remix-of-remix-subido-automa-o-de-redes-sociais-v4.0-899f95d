#!/usr/bin/env python3
"""Confere se o seed deixa o catálogo de vídeo igual ao que as migrations deixam.

    python3 scripts/conferir-catalogo.py --servidor "-h 127.0.0.1 -p 5432 -U postgres"
    PREPARO_PSQL="-h 127.0.0.1 -p 5432 -U postgres" python3 scripts/gerar-preparo-instancia.py 122

Por que existe (14/11/2026): a comparação de paridade em instâncias reais achou
dois modelos ATIVOS na original (`alibaba/happyhorse-1.1` e `elevenlabs/music`)
que todo remix criava INATIVOS. A ativação foi feita por um SQL avulso
(`supabase/sql/hub-catalogo-ativar.sql`) que nunca entrou no seed. Checagem de
texto não pega isso: o estado final do catálogo depende da ordem de inserts,
updates e `on conflict`. Então este script RODA as duas coisas num Postgres de
rascunho e compara linha por linha:

  A. o que a história aplicou: as fontes de FONTES, na ordem;
  B. o que o seed produz num banco vazio (supabase/seed-instancia.sql).

Só os statements que mexem em `public.video_models` rodam, numa tabela criada
aqui com a estrutura documentada (docs/11-video-replicate.md §2.6, mais as
colunas que o seed usa). Ele cria e apaga dois bancos (`conferir_catalogo_a` e
`conferir_catalogo_b`) no servidor indicado: use um Postgres local de rascunho,
NUNCA o de uma instância. Precisa do `psql` no PATH.

FONTES é a parte frágil. O repositório não tem o schema base nem registro de
quando cada SQL avulso de `supabase/sql/` foi aplicado na original; a ordem
abaixo vem do cabeçalho de cada arquivo ("aplicar depois de…") e da data do
commit. Fonte nova que mexa no catálogo (migration ou SQL avulso) entra aqui, no
fim; o script avisa quando acha arquivo que cita `video_models` e não está na
lista.

Saída: 0 sem diferença, 1 com diferença, 2 em erro de uso ou de banco.
"""
import importlib.util
import json
import pathlib
import re
import subprocess
import sys
import os
import shlex

RAIZ = pathlib.Path(__file__).resolve().parent.parent
SEED = RAIZ / "supabase" / "seed-instancia.sql"

spec = importlib.util.spec_from_file_location("seed", RAIZ / "scripts" / "gerar-seed-instancia.py")
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)

# A história do catálogo, na ordem em que foi aplicada (ver a docstring).
FONTES = [
    "drizzle/migrations/0000_seed_instancia_pos_remix.sql",   # o seed de 26/10, ponto de partida
    "drizzle/migrations/0002_video_engine_6917ab1.sql",
    "drizzle/migrations/0008_video_engine_55e3e6a.sql",
    "supabase/sql/video-catalog-precos.sql",                   # avulso, 29/10
    "drizzle/migrations/0010_hub_catalogo.sql",                # colunas que o hub-catalogo.sql usa
    "supabase/sql/hub-catalogo.sql",                           # avulso: "depois de video-catalog-precos.sql"
    "supabase/sql/hub-catalogo-ativar.sql",                    # avulso: liga happyhorse-1.1 e elevenlabs/music
    "supabase/sql/avatar-create.sql",                          # avulso: "depois de hub-catalogo.sql"
    "supabase/sql/voice-create.sql",                           # avulso: "depois de hub-catalogo.sql"
    "drizzle/migrations/0028_seedance_15_minimo_4s.sql",
    "drizzle/migrations/0038_omnihuman_ate_34s.sql",
    "drizzle/migrations/0082_seedance_15_saiu_do_replicate.sql",
    "drizzle/migrations/0092_wan3_preco_atual.sql",
]
# Citam video_models e ficam fora de propósito.
FORA = {
    "supabase/sql/video-engine.sql": "mesmo conteúdo da migration 0002",
}
GERADAS = "instancia_se_prepara_sozinha"  # cópias do seed

TABELA = """
create table public.video_models (
  id uuid primary key default gen_random_uuid(),
  capability text not null,
  model_id text not null,
  kind text not null,
  version_hash text,
  cost jsonb not null,
  cost_verified_at timestamptz,
  limits jsonb not null default '{}'::jsonb,
  input_template jsonb not null default '{}'::jsonb,
  required_inputs text[] not null default '{}',
  fallback_model_id text,
  active boolean not null default true,
  is_primary boolean not null default false,
  last_validated_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (capability, model_id)
);
create unique index video_models_one_primary on public.video_models (capability) where is_primary and active;
"""
# colunas que identificam e descrevem o modelo; carimbos de hora ficam fora
COMPARADAS = ["active", "is_primary", "kind", "provider", "version_hash", "cost", "limits", "input_template",
              "required_inputs", "fallback_model_id", "tier", "experience", "label", "notes", "retired_reason"]
MEXE = re.compile(r"^(insert\s+into\s+public\.video_models\b|update\s+public\.video_models\b"
                  r"|delete\s+from\s+public\.video_models\b|alter\s+table\s+public\.video_models\b"
                  r"|create\s+(unique\s+)?index\b[^;]*\bon\s+public\.video_models\b|do\s)", re.I)


def do_catalogo(sql):
    """Os statements do texto que mexem na tabela do catálogo, na ordem."""
    saida = []
    for bruto in seed.statements(sql):
        s = seed.sem_comentario_inicial(bruto)
        if not s or not MEXE.match(s) or "video_models" not in s:
            continue
        if re.match(r"do\s", s, re.I) and re.search(r"create\s+(or\s+replace\s+)?function|create\s+policy|"
                                                     r"create\s+trigger|grant\s|revoke\s", s, re.I):
            continue  # bloco "aplicar" de função, policy ou privilégio: não é dado do catálogo
        if re.match(r"alter\s+table\s+public\.video_models\s+(enable\s+row|replica)", s, re.I):
            continue
        saida.append(s)
    return saida


def psql(servidor, banco, sql, parar=False):
    cmd = ["psql", *shlex.split(servidor), "-d", banco, "-X", "-q", "-At", "-v",
           f"ON_ERROR_STOP={'1' if parar else '0'}", "-f", "-"]
    r = subprocess.run(cmd, input=sql, capture_output=True, text=True,
                       env={**os.environ, "LC_ALL": os.environ.get("LC_ALL", "en_US.UTF-8")})
    erros = [l for l in r.stderr.splitlines() if "ERROR" in l or "FATAL" in l or "error:" in l]
    return r.stdout, erros


def monta(servidor, banco, blocos):
    """Cria o banco, a tabela e roda os blocos [(rótulo, [statements])]. Devolve (linhas, erros)."""
    _, erros = psql(servidor, "postgres", f"drop database if exists {banco};\ncreate database {banco};")
    if erros:
        sys.exit("não consegui criar o banco de rascunho: " + "; ".join(erros))
    _, erros = psql(servidor, banco, "create role anon nologin;", parar=False)  # pode já existir
    _, erros = psql(servidor, banco, TABELA, parar=True)
    if erros:
        sys.exit("não consegui criar a tabela do catálogo: " + "; ".join(erros))
    falhas = []
    for rotulo, statements_ in blocos:
        for s in statements_:
            _, erros = psql(servidor, banco, s if s.rstrip().endswith(";") else s + ";")
            for e in erros:
                falhas.append(f"{rotulo}: {e.split('ERROR:')[-1].strip()} ({' '.join(s.split())[:80]})")
    colunas = ", ".join(f"'{c}', to_jsonb(v.{c})" for c in COMPARADAS)
    saida, erros = psql(servidor, banco,
                        "select coalesce(jsonb_object_agg(v.capability || ' · ' || v.model_id, "
                        f"jsonb_build_object({colunas})), '{{}}'::jsonb) from public.video_models v;", parar=True)
    if erros:
        sys.exit(f"{banco}: não li o catálogo: " + "; ".join(erros))
    return json.loads(saida), falhas


def inclusoes_das_correcoes():
    """Os inserts das correções de catálogo do tipo "incluir" (scripts/gerar-preparo-instancia.py)."""
    spec_p = importlib.util.spec_from_file_location("preparo", RAIZ / "scripts" / "gerar-preparo-instancia.py")
    preparo = importlib.util.module_from_spec(spec_p)
    spec_p.loader.exec_module(preparo)
    saida = []
    for c in preparo.CORRECOES:
        if "incluir" not in c:
            continue
        linha = c["incluir"]
        saida.append(f"insert into public.video_models ({', '.join(linha)}) values ({', '.join(linha.values())}) "
                     "on conflict (capability, model_id) do nothing;")
    return saida


def compara(servidor, guarda_bancos=False):
    faltam = [f for f in FONTES if not (RAIZ / f).is_file()]
    if faltam:
        sys.exit("fonte do catálogo que não existe mais: " + ", ".join(faltam))
    # arquivo que cita o catálogo e não está na lista: a checagem ficaria cega para ele
    conhecidos = set(FONTES) | set(FORA)
    novos = []
    for pasta in ("drizzle/migrations", "supabase/sql"):
        for caminho in sorted((RAIZ / pasta).glob("*.sql")):
            rel = f"{pasta}/{caminho.name}"
            if GERADAS in caminho.name or rel in conhecidos:
                continue
            if do_catalogo(caminho.read_text()):
                novos.append(rel)
    if novos:
        sys.exit("arquivo que mexe em video_models e não está em FONTES (scripts/conferir-catalogo.py): "
                 + ", ".join(novos) + ". Acrescente no fim da lista, na ordem em que foi aplicado.")

    # depois das fontes, as linhas novas de CORRECOES (tipo "incluir"): é por catalogo_corrigir()
    # que a instância que já existe as recebe, porque a migration só de dado é recusada
    a, falhas_a = monta(servidor, "conferir_catalogo_a",
                        [(f, do_catalogo((RAIZ / f).read_text())) for f in FONTES]
                        + [("CORRECOES (incluir)", inclusoes_das_correcoes())])
    b, falhas_b = monta(servidor, "conferir_catalogo_b",
                        [("seed-instancia.sql", do_catalogo(SEED.read_text()))])
    if not guarda_bancos:
        psql(servidor, "postgres", "drop database if exists conferir_catalogo_a;\n"
                                   "drop database if exists conferir_catalogo_b;")
    difs = []
    for chave in sorted(a.keys() - b.keys()):
        difs.append(f"{chave}: só nas migrations (o seed não cria); active={a[chave]['active']}")
    for chave in sorted(b.keys() - a.keys()):
        difs.append(f"{chave}: só no seed (nenhuma fonte cria); active={b[chave]['active']}")
    for chave in sorted(a.keys() & b.keys()):
        for c in COMPARADAS:
            if a[chave].get(c) != b[chave].get(c):
                difs.append(f"{chave}: {c} — migrations={json.dumps(a[chave].get(c), ensure_ascii=False)} "
                            f"seed={json.dumps(b[chave].get(c), ensure_ascii=False)}")
    return a, b, difs, falhas_a, falhas_b


def main(argv):
    servidor = os.environ.get("PREPARO_PSQL", "")
    guarda = "--guardar-bancos" in argv
    if "--servidor" in argv:
        i = argv.index("--servidor")
        if i + 1 >= len(argv):
            print(__doc__, file=sys.stderr)
            return 2
        servidor = argv[i + 1]
    if not servidor:
        print(__doc__, file=sys.stderr)
        return 2
    a, b, difs, falhas_a, falhas_b = compara(servidor, guarda)
    print(f"migrations e SQL avulso ({len(FONTES)} fontes): {len(a)} modelos, "
          f"{sum(1 for v in a.values() if v['active'])} ativos")
    print(f"seed num banco vazio: {len(b)} modelos, {sum(1 for v in b.values() if v['active'])} ativos")
    for titulo, falhas in (("statements que falharam ao reproduzir as migrations", falhas_a),
                           ("statements do seed que falharam", falhas_b)):
        if falhas:
            print(f"\n{titulo} ({len(falhas)}):")
            print("\n".join("  " + f for f in falhas))
    print(f"\ndiferenças de catálogo: {len(difs)}")
    print("\n".join("  " + d for d in difs))
    return 1 if difs or falhas_b else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
