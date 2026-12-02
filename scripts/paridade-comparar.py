#!/usr/bin/env python3
"""Compara o retrato de duas instâncias (saída de scripts/paridade.sql).

    python3 scripts/paridade-comparar.py original.json remix.json
    python3 scripts/paridade-comparar.py a.json b.json --esperada 'funcoes:minha_funcao' --esperadas lista.txt

Cada arquivo é o JSON da coluna `paridade` (aceita também a resposta inteira do
editor: uma lista de linhas, ou um objeto com a chave `paridade`). O script
imprime, por seção, o que só existe em A, o que só existe em B e o que existe
nos dois com conteúdo diferente.

Diferença ESPERADA não conta como defeito: é listada à parte e não muda o
código de saída. Uma diferença é esperada quando o nome dela, no formato
`secao:nome`, casa (regex, do começo) com um dos padrões. Os padrões que já vêm
ligados estão em ESPERADAS abaixo; `--esperada` e `--esperadas <arquivo>` (um
padrão por linha, `#` comenta) acrescentam outros; `--sem-padrao` desliga os de
fábrica.

Saída: 0 sem diferença inesperada, 1 com, 2 em erro de uso.
"""
import json
import re
import sys

# Diferenças que existem de propósito entre o original e um remix.
ESPERADAS = [
    # partes antigas do preparo: o Remix não copia as que citam as tabelas de
    # arquivos (02, 07, 08) e as outras são sobra de versão anterior que o
    # preparo atual não chama (a ordem dele são as partes 10 em diante)
    r"(funcoes|privilegios_funcoes):preparar_instancia_parte_0[2-8]\(",
    # carimbos que cada instância grava ao ser usada
    r"app_settings_chaves:(rotina|vigia):",
    r"app_settings_chaves:(preparo_instancia|instance_url|public_app|video_reconcile_heartbeat)$",
    r"app_settings_chaves:(catalogo_correcoes|rotinas_preparo)$",
    # criadas no uso, por upsert da edge function; a leitura trata a ausência
    # (conferido no código em 14/11/2026): leitura da marca, Mercado e métricas
    r"app_settings_chaves:(brand_autopilot|market|metrics_sync)$",
    # sobra na original: o Radar "Gringos" saiu do produto e nada lê a chave
    r"app_settings_chaves:gringo$",
]

# seção → (campos que formam o nome, campos comparados)
SECOES = {
    "funcoes": (("nome", "assinatura"), ("retorno", "corpo_md5", "security_definer", "config")),
    "privilegios_funcoes": (("nome", "assinatura"), ("anon", "authenticated")),
    "colunas": (("tabela", "nome"), ("tipo", "not_null")),
    "constraints": (("tabela", "nome"), ("definicao",)),
    "gatilhos": (("schema", "tabela", "nome"), ("definicao", "ligado")),
    "policies": (("schema", "tabela", "nome"), ("comando", "papeis", "permissiva", "usando_md5", "checagem_md5")),
}
LISTAS = ("realtime", "app_settings_chaves", "extensoes")
ESCALARES = ("video_models_ativos",)


def carrega(caminho):
    with open(caminho, encoding="utf-8") as f:
        dado = json.load(f)
    for _ in range(4):  # desembrulha [{"paridade": {...}}], {"rows": [...]}, texto com JSON dentro
        if isinstance(dado, str):
            dado = json.loads(dado)
        elif isinstance(dado, list) and len(dado) == 1:
            dado = dado[0]
        elif isinstance(dado, dict) and "funcoes" not in dado:
            chave = next((k for k in ("paridade", "rows", "data", "result") if k in dado), None)
            if chave is None:
                break
            dado = dado[chave]
        else:
            break
    if not isinstance(dado, dict) or "funcoes" not in dado:
        sys.exit(f"{caminho}: não parece a saída de scripts/paridade.sql (falta a seção 'funcoes')")
    return dado


def nome_do_item(secao, item, chaves):
    if secao in ("funcoes", "privilegios_funcoes"):
        return f"{item['nome']}({item['assinatura']})"
    return ".".join(str(item[c]) for c in chaves)


def compara(a, b):
    """Devolve [(secao, nome, descricao)] com toda diferença entre os dois retratos."""
    difs = []
    for secao, (chaves, campos) in SECOES.items():
        ia = {nome_do_item(secao, x, chaves): x for x in a.get(secao) or []}
        ib = {nome_do_item(secao, x, chaves): x for x in b.get(secao) or []}
        for nome in sorted(ia.keys() - ib.keys()):
            difs.append((secao, nome, "só em A"))
        for nome in sorted(ib.keys() - ia.keys()):
            difs.append((secao, nome, "só em B"))
        for nome in sorted(ia.keys() & ib.keys()):
            mudou = [c for c in campos if ia[nome].get(c) != ib[nome].get(c)]
            if mudou:
                detalhe = "; ".join(f"{c}: A={ia[nome].get(c)!r} B={ib[nome].get(c)!r}" for c in mudou)
                difs.append((secao, nome, "diferente — " + detalhe))
    for secao in LISTAS:
        la, lb = set(a.get(secao) or []), set(b.get(secao) or [])
        difs += [(secao, n, "só em A") for n in sorted(la - lb)]
        difs += [(secao, n, "só em B") for n in sorted(lb - la)]
    for secao in ESCALARES:
        if a.get(secao) != b.get(secao):
            difs.append((secao, "valor", f"diferente — A={a.get(secao)!r} B={b.get(secao)!r}"))
    return difs


def main(argv):
    arquivos, padroes, de_fabrica = [], [], True
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--esperada" and i + 1 < len(argv):
            padroes.append(argv[i + 1])
            i += 2
        elif arg == "--esperadas" and i + 1 < len(argv):
            with open(argv[i + 1], encoding="utf-8") as f:
                padroes += [l.strip() for l in f if l.strip() and not l.lstrip().startswith("#")]
            i += 2
        elif arg == "--sem-padrao":
            de_fabrica = False
            i += 1
        elif arg.startswith("--"):
            print(__doc__, file=sys.stderr)
            return 2
        else:
            arquivos.append(arg)
            i += 1
    if len(arquivos) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    regras = [re.compile(p) for p in (ESPERADAS if de_fabrica else []) + padroes]
    a, b = carrega(arquivos[0]), carrega(arquivos[1])
    print(f"A = {arquivos[0]}\nB = {arquivos[1]}")
    faltam = [s for s in list(SECOES) + list(LISTAS) + list(ESCALARES) if s not in a or s not in b]
    if faltam:
        print("seções ausentes num dos arquivos (retrato de versão antiga do script?): " + ", ".join(faltam))

    difs = compara(a, b)
    esperadas = [d for d in difs if any(r.match(f"{d[0]}:{d[1]}") for r in regras)]
    inesperadas = [d for d in difs if d not in esperadas]
    for titulo, grupo in (("DIFERENÇAS", inesperadas), ("ESPERADAS (não contam)", esperadas)):
        print(f"\n== {titulo}: {len(grupo)}")
        secao_atual = None
        for secao, nome, descricao in grupo:
            if secao != secao_atual:
                print(f"[{secao}]")
                secao_atual = secao
            print(f"  {nome} — {descricao}")
    print("\n" + ("Paridade: sem diferença inesperada." if not inesperadas
                  else f"Paridade: {len(inesperadas)} diferença(s) para olhar."))
    return 1 if inesperadas or faltam else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
