#!/usr/bin/env python3
"""Mede a leitura dos modelos de referência (saída de scripts/leitura-modelo.sql).

    python3 scripts/leitura-modelo-medir.py retrato.json
    python3 scripts/leitura-modelo-medir.py antes.json depois.json
    python3 scripts/leitura-modelo-medir.py --autoteste

Cada arquivo é o JSON da coluna `leitura_modelo` (aceita também a resposta
inteira do editor: uma lista de linhas, ou um objeto com a chave
`leitura_modelo`). Com dois arquivos, as medidas saem lado a lado (A | B).

O que mede:
  (a) revisão: slides corrigidos ÷ total, problemas por slide, revisões puladas
      e, quando gravada, a diferença entre a planta lida e a corrigida (delta);
  (b) blocos de texto com contraste menor que 3 entre a cor da letra e o que há
      atrás (fundo do bloco, senão o do slide) — o corte do desenho (`legible`);
  (c) parte dos blocos de texto sem medida tipográfica;
  (d) ornamentos cujo símbolo é pontuação de frase, e sinais de conta (+ = × ÷)
      com texto colado dos dois lados;
  (e) blocos de uma linha cujo limite guardado passa do teto pela largura;
  (f) nas peças: blocos com texto acima do limite (teto por largura no bloco de
      uma linha) e peças em que o modelo não foi aplicado, por caso;
  (g) tokens e duração da análise.

O teto pela largura repete a conta de supabase/functions/_shared/reference-fit.ts
(`limitePorLargura`): letras + floor(letras × abertura ÷ largura × fator), com
fator 0,97 (0,90 com as fontes da marca) só sobre o ganho da abertura, nunca
acima do limite guardado. Planta sem `letras`: o meio do intervalo que o limite
permite, floor(((limite − 5) + limite) ÷ 2 ÷ 1,15). Selo e etiqueta (bloco com
fundo que não é parágrafo) ficam fora da regra. Aqui (e) usa a conta SEM o
corte no limite guardado, para dizer quanto ele passa.
`--autoteste` confere a conta com os mesmos casos de src/lib/reference-fit.test.ts.

O retrato traz os textos das peças: guarde os arquivos FORA do repositório.

Só biblioteca padrão. Saída: 0, ou 2 em erro de uso (1 se o autoteste falhar).
"""
import json
import math
import sys

TEXTO = ("manchete", "texto", "numero", "rotulo", "botao")
IMAGEM = ("foto", "grafico", "imagem")
PONTUACAO = set(".,;:!?…")
SINAIS = {"+", "=", "×", "÷", "═"}
FATOR, FATOR_MARCA, FOLGA = 0.97, 0.90, 1.15


# ── a conta de reference-fit.ts ───────────────────────────────────────────────

def folga_lateral(bloco, blocos):
    fim = bloco["x"] + bloco["l"]
    margem = max(3, min(8, bloco["x"], 100 - fim))
    minimo, maximo = margem, 100 - margem
    for outro in blocos:
        if outro.get("id") == bloco.get("id"):
            continue
        vertical = min(bloco["y"] + bloco["a"], outro["y"] + outro["a"]) - max(bloco["y"], outro["y"])
        if vertical <= 0:
            continue
        envolve = outro["x"] <= bloco["x"] + 0.5 and outro["x"] + outro["l"] >= fim - 0.5
        if envolve:
            if outro.get("papel") == "forma" or outro.get("fundo"):
                minimo = max(minimo, outro["x"] + 1)
                maximo = min(maximo, outro["x"] + outro["l"] - 1)
            continue
        if outro["x"] >= fim - 0.5:
            maximo = min(maximo, outro["x"] - 1.5)
        elif outro["x"] + outro["l"] <= bloco["x"] + 0.5:
            minimo = max(minimo, outro["x"] + outro["l"] + 1.5)
    return max(0, bloco["x"] - minimo), max(0, maximo - fim)


def limites_dos_grafismos(grafismos):
    saida = []
    for i, g in enumerate(grafismos or []):
        if g.get("tipo") not in ("retangulo", "elipse", "icone"):
            continue
        if not all(isinstance(g.get(c), (int, float)) for c in ("x", "y", "l", "a")):
            continue
        saida.append({"id": f"grafismo-{i}", "papel": "ornamento" if g["tipo"] == "icone" else "forma",
                      "x": g["x"], "y": g["y"], "l": g["l"], "a": g["a"]})
    return saida


def lados_com_imagem(bloco, blocos):
    fim = bloco["x"] + bloco["l"]
    esquerda = direita = False
    for outro in blocos:
        if outro.get("id") == bloco.get("id") or outro.get("papel") not in IMAGEM:
            continue
        vertical = min(bloco["y"] + bloco["a"], outro["y"] + outro["a"]) - max(bloco["y"], outro["y"])
        if vertical <= 0:
            continue
        fim_do_outro = outro["x"] + outro["l"]
        if outro["x"] <= bloco["x"] + 0.5 and fim_do_outro >= fim - 0.5:
            continue
        if bloco["x"] + bloco["l"] / 2 < outro["x"] < fim:
            direita = True
        if bloco["x"] < fim_do_outro < bloco["x"] + bloco["l"] / 2:
            esquerda = True
    return esquerda, direita


def eh_texto(bloco):
    return bloco.get("papel") in TEXTO


def eh_linha_unica(bloco):
    if not eh_texto(bloco) or not bloco.get("medida") or bloco.get("linhas") != 1 or bloco.get("marcador"):
        return False
    # selo e etiqueta (fundo próprio, sem ser parágrafo) ficam com o limite guardado
    return not (bloco.get("fundo") and bloco.get("papel") != "texto")


def abertura_da_linha(bloco, slide):
    if bloco.get("fundo"):
        return 0
    blocos = slide.get("blocos") or []
    esquerda, direita = folga_lateral(bloco, blocos + limites_dos_grafismos(slide.get("grafismos")))
    com_esquerda, com_direita = lados_com_imagem(bloco, blocos)
    if com_esquerda:
        esquerda = 0
    if com_direita:
        direita = 0
    alinhamento = bloco.get("alinhamento") or "esquerda"
    if alinhamento == "centro":
        return min(esquerda, direita, 50) * 2
    return min(esquerda if alinhamento == "direita" else direita, 100)


def letras_do_original(bloco):
    if bloco.get("letras") and bloco["letras"] > 0:
        return bloco["letras"]
    maximo = bloco.get("max_caracteres") or 0
    if maximo <= 0:
        return 0
    # limite = ceil5(letras × 1,15): vale o meio do intervalo de letras possíveis, para baixo
    return max(1, math.floor((max(0, maximo - 5) + maximo) / 2 / FOLGA))


def teto_pela_largura(bloco, slide, marca=False, cortar=True):
    """`cortar=False`: o teto antes de parar no limite guardado (para medir quanto o limite passa)."""
    if not eh_linha_unica(bloco):
        return None
    maximo = bloco.get("max_caracteres") or 0
    letras = letras_do_original(bloco)
    if maximo <= 0 or letras <= 0 or not bloco.get("l", 0) > 0:
        return None
    fator = FATOR_MARCA if marca else FATOR
    ganho = math.floor(letras * abertura_da_linha(bloco, slide) / bloco["l"] * fator + 1e-9)
    teto = letras + max(0, ganho)
    return min(maximo, teto) if cortar else teto


# ── cor ──────────────────────────────────────────────────────────────────────

def _rgb(cor):
    if not isinstance(cor, str):
        return None
    h = cor.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c + c for c in h)
    try:
        return [int(h[i:i + 2], 16) for i in (0, 2, 4)] if len(h) == 6 else None
    except ValueError:
        return None


def _luminancia(cor):
    rgb = _rgb(cor)
    if rgb is None:
        return 1.0
    lin = [(c / 255) / 12.92 if c / 255 <= 0.03928 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contraste(a, b):
    la, lb = _luminancia(a), _luminancia(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


# ── medidas ──────────────────────────────────────────────────────────────────

def sem_marcas(texto):
    return (texto or "").replace("**", "").replace("[[", "").replace("]]", "")


def texto_colado(sinal, slide):
    """O sinal tem bloco de texto na mesma linha, logo antes E logo depois (até 12% dele)?"""
    meio = sinal["y"] + sinal["a"] / 2
    antes = depois = False
    for b in slide.get("blocos") or []:
        if not eh_texto(b) or meio < b["y"] - 1 or meio > b["y"] + b["a"] + 1:
            continue
        if -1 <= sinal["x"] - (b["x"] + b["l"]) <= 12:
            antes = True
        if -1 <= b["x"] - (sinal["x"] + sinal["l"]) <= 12:
            depois = True
    return antes and depois


def medir(retrato):
    m = {
        "modelos": 0, "slides": 0,
        "rev_total": 0, "rev_corrigidos": 0, "rev_puladas": 0, "rev_problemas": 0,
        "delta_slides": 0, "delta_iou": 0.0, "delta_desloc": 0.0,
        "textos": 0, "com_cor": 0, "baixo_contraste": 0, "sem_medida": 0,
        "ornamentos": 0, "orn_pontuacao": 0, "sinais": 0, "sinais_colados": 0,
        "uma_linha": 0, "limite_acima_do_teto": 0,
        "tokens_in": 0, "tokens_out": 0, "duracao_s": 0,
        "pecas": 0, "pecas_na_planta": 0, "blocos_de_peca": 0, "texto_acima": 0, "texto_acima_uma_linha": 0,
        "falhou": {},
    }
    detalhes = {"contraste": [], "pontuacao": [], "sinais": [], "limite": [], "texto": [], "revisao": []}
    for modelo in retrato.get("modelos") or []:
        m["modelos"] += 1
        nome = modelo.get("nome") or modelo.get("id")
        analysis = modelo.get("analysis") or {}
        tokens = analysis.get("tokens") or {}
        m["tokens_in"] += tokens.get("input_tokens") or 0
        m["tokens_out"] += tokens.get("output_tokens") or 0
        m["duracao_s"] += analysis.get("duracao_s") or 0
        for nota in analysis.get("revisao") or []:
            m["rev_total"] += 1
            m["rev_corrigidos"] += 1 if nota.get("corrigido") else 0
            m["rev_puladas"] += 1 if nota.get("pulada") else 0
            problemas = len(nota.get("problemas") or [])
            m["rev_problemas"] += problemas
            delta = nota.get("delta")
            if delta:
                m["delta_slides"] += 1
                m["delta_iou"] += delta.get("iou_medio") or 0
                m["delta_desloc"] = max(m["delta_desloc"], delta.get("maior_deslocamento") or 0)
            if problemas or delta:
                detalhes["revisao"].append(
                    f"{nome} · slide {nota.get('slide')}: {problemas} problema(s)"
                    + (", corrigido" if nota.get("corrigido") else "")
                    + (", pulada" if nota.get("pulada") else "")
                    + (f", delta {json.dumps(delta, ensure_ascii=False)}" if delta else ""))
        for i, slide in enumerate((modelo.get("visual_model") or {}).get("slides") or []):
            m["slides"] += 1
            onde = f"{nome} · slide {i + 1}"
            for b in slide.get("blocos") or []:
                if b.get("papel") == "ornamento":
                    m["ornamentos"] += 1
                    glifo = (b.get("glifo") or "").strip()
                    if glifo and all(c in PONTUACAO for c in glifo):
                        m["orn_pontuacao"] += 1
                        detalhes["pontuacao"].append(f"{onde} · {b.get('id')}: \"{glifo}\"")
                    if glifo in SINAIS:
                        m["sinais"] += 1
                        if texto_colado(b, slide):
                            m["sinais_colados"] += 1
                            detalhes["sinais"].append(f"{onde} · {b.get('id')}: \"{glifo}\"")
                if not eh_texto(b):
                    continue
                m["textos"] += 1
                if not b.get("medida"):
                    m["sem_medida"] += 1
                if b.get("cor"):
                    m["com_cor"] += 1
                    atras = b.get("fundo") or slide.get("fundo")
                    c = contraste(b["cor"], atras)
                    if c < 3:
                        m["baixo_contraste"] += 1
                        detalhes["contraste"].append(f"{onde} · {b.get('id')}: {b['cor']} sobre {atras} ({c:.2f})")
                if eh_linha_unica(b):
                    m["uma_linha"] += 1
                    teto = teto_pela_largura(b, slide, cortar=False)
                    if teto is not None and (b.get("max_caracteres") or 0) > teto:
                        m["limite_acima_do_teto"] += 1
                        detalhes["limite"].append(f"{onde} · {b.get('id')}: limite {b.get('max_caracteres')}, teto {teto}")
    for peca in retrato.get("pecas") or []:
        m["pecas"] += 1
        falhou = peca.get("reference_model_falhou")
        if falhou:
            caso = falhou.get("caso") or "sem caso"
            m["falhou"][caso] = m["falhou"].get(caso, 0) + 1
        slides = peca.get("slides") or []
        if slides:
            m["pecas_na_planta"] += 1
        for s in slides:
            plan = s.get("plan") or {}
            textos = s.get("blocks") or {}
            for b in plan.get("blocos") or []:
                if not eh_texto(b):
                    continue
                m["blocos_de_peca"] += 1
                letras = len(sem_marcas(textos.get(b.get("id"))))
                teto = teto_pela_largura(b, plan, marca=s.get("usar_marca") is True)
                limite = teto if teto is not None else (b.get("max_caracteres") or 0)
                if limite and letras > limite:
                    m["texto_acima"] += 1
                    m["texto_acima_uma_linha"] += 1 if teto is not None else 0
                    detalhes["texto"].append(
                        f"peça {peca.get('id')} · slide {s.get('slide')} · {b.get('id')}: {letras} de {limite}"
                        + (" (uma linha)" if teto is not None else ""))
    return m, detalhes


def parte(n, total):
    return f"{n} de {total}" + (f" ({100 * n / total:.0f}%)" if total else "")


def linhas_do_relato(m):
    media_iou = f"{m['delta_iou'] / m['delta_slides']:.3f}" if m["delta_slides"] else "—"
    falhou = ", ".join(f"{caso}: {n}" for caso, n in sorted(m["falhou"].items())) or "nenhuma"
    return [
        ("modelos prontos · slides", f"{m['modelos']} · {m['slides']}"),
        ("(a) revisão: slides corrigidos", parte(m["rev_corrigidos"], m["rev_total"])),
        ("(a) revisão: problemas por slide", f"{m['rev_problemas'] / m['rev_total']:.2f}" if m["rev_total"] else "—"),
        ("(a) revisão: puladas", parte(m["rev_puladas"], m["rev_total"])),
        ("(a) delta: slides · IoU médio · maior deslocamento", f"{m['delta_slides']} · {media_iou} · {m['delta_desloc']:.1f}%"),
        ("(b) texto com contraste < 3", parte(m["baixo_contraste"], m["com_cor"]) + " com cor"),
        ("(b) texto sem cor na planta", parte(m["textos"] - m["com_cor"], m["textos"])),
        ("(c) texto sem medida tipográfica", parte(m["sem_medida"], m["textos"])),
        ("(d) ornamento que é pontuação de frase", parte(m["orn_pontuacao"], m["ornamentos"])),
        ("(d) sinal de conta com texto dos dois lados", parte(m["sinais_colados"], m["sinais"])),
        ("(e) uma linha: limite acima do teto", parte(m["limite_acima_do_teto"], m["uma_linha"])),
        ("(f) peças · na planta do modelo", f"{m['pecas']} · {m['pecas_na_planta']}"),
        ("(f) blocos com texto acima do limite", parte(m["texto_acima"], m["blocos_de_peca"])),
        ("(f) … dos quais de uma linha", str(m["texto_acima_uma_linha"])),
        ("(f) modelo não aplicado, por caso", falhou),
        ("(g) tokens (entrada · saída)", f"{m['tokens_in']} · {m['tokens_out']}"),
        ("(g) duração da análise (s, soma)", str(m["duracao_s"])),
    ]


def carrega(caminho):
    with open(caminho, encoding="utf-8") as f:
        dado = json.load(f)
    for _ in range(4):  # desembrulha [{"leitura_modelo": {...}}], {"rows": [...]}, texto com JSON dentro
        if isinstance(dado, str):
            dado = json.loads(dado)
        elif isinstance(dado, list) and len(dado) == 1:
            dado = dado[0]
        elif isinstance(dado, dict) and "modelos" not in dado:
            chave = next((k for k in ("leitura_modelo", "rows", "data", "result") if k in dado), None)
            if chave is None:
                break
            dado = dado[chave]
        else:
            break
    if not isinstance(dado, dict) or "modelos" not in dado:
        sys.exit(f"{caminho}: não parece a saída de scripts/leitura-modelo.sql (falta a seção 'modelos')")
    return dado


def autoteste():
    """Os mesmos casos de src/lib/reference-fit.test.ts ("limite de letras pela largura")."""
    def capa(extra=None, vizinho=None):
        bloco = {"id": "b1", "papel": "manchete", "x": 10, "y": 20, "l": 40, "a": 5, "tamanho": 4,
                 "medida": "x", "linhas": 1, "letras": 29, "max_caracteres": 35}
        bloco.update(extra or {})
        blocos = [bloco] + ([vizinho] if vizinho else [])
        return bloco, {"papel": "capa", "fundo": "#ffffff", "blocos": blocos}

    colada = {"id": "b2", "papel": "foto", "x": 51.5, "y": 10, "l": 40, "a": 40}
    perto = {"id": "b2", "papel": "foto", "x": 60, "y": 10, "l": 30, "a": 40}
    longe = {"id": "b2", "papel": "foto", "x": 71.5, "y": 10, "l": 20, "a": 40}
    casos = [
        ("sem lado livre: as letras do original", capa(vizinho=colada), False, 29),
        ("foto 10% depois do fim", capa(vizinho=perto), False, 34),
        ("slide livre para no limite guardado", capa(), False, 35),
        ("abre 20%, fator 0,97", capa({"letras": 40, "max_caracteres": 60}, longe), False, 59),
        ("abre 20%, fontes da marca", capa({"letras": 40, "max_caracteres": 60}, longe), True, 58),
        ("planta antiga sem letras (meio do intervalo)", capa({"letras": None}, colada), False, 28),
        ("selo com fundo fica de fora", capa({"letras": 2, "max_caracteres": 5, "fundo": "#0195fb", "papel": "rotulo"}), False, None),
        ("parágrafo com fundo não abre", capa({"papel": "texto", "fundo": "#0195fb"}), False, 29),
        ("várias linhas", capa({"linhas": 3}, colada), False, None),
    ]
    # caso medido na tela: "Guia prático numerado", slide 1, bloco b9 (27 letras couberam, 29 quebraram)
    b9 = {"id": "b9", "papel": "texto", "x": 14.07, "y": 77.87, "l": 71.85, "a": 7.37, "alinhamento": "centro",
          "medida": "x", "linhas": 1, "max_caracteres": 30}
    b8 = {"id": "b8", "papel": "manchete", "x": 9.81, "y": 71.97, "l": 80.46, "a": 7.25, "alinhamento": "centro",
          "medida": "x", "linhas": 1, "max_caracteres": 30}
    fundo = {"id": "b1", "papel": "foto", "x": 0, "y": 0, "l": 100, "a": 100}
    casos.append(("b9 do modelo real", (b9, {"papel": "capa", "fundo": "#000000", "blocos": [fundo, b8, b9]}), False, 26))
    falhas = 0
    for nome, (bloco, slide), marca, esperado in casos:
        obtido = teto_pela_largura(bloco, slide, marca=marca)
        ok = obtido == esperado
        falhas += 0 if ok else 1
        print(f"  {'ok ' if ok else 'ERRO'} {nome}: {obtido} (esperado {esperado})")
    ok = abs(contraste("#ffffff", "#000000") - 21) < 1e-6
    falhas += 0 if ok else 1
    print(f"  {'ok ' if ok else 'ERRO'} contraste branco/preto = 21")
    print("Autoteste: " + ("a conta confere com reference-fit.ts." if not falhas else f"{falhas} caso(s) diferente(s)."))
    return 1 if falhas else 0


def main(argv):
    if argv == ["--autoteste"]:
        return autoteste()
    if len(argv) not in (1, 2) or any(a.startswith("--") for a in argv):
        print(__doc__, file=sys.stderr)
        return 2
    medidas = [medir(carrega(caminho)) for caminho in argv]
    for letra, caminho in zip("AB", argv):
        print(f"{letra} = {caminho}")
    relatos = [linhas_do_relato(m) for m, _ in medidas]
    largura = max(len(rotulo) for rotulo, _ in relatos[0])
    coluna = max(len(valor) for valor in (v for _, v in relatos[0]))
    print()
    for i, (rotulo, valor) in enumerate(relatos[0]):
        linha = f"{rotulo.ljust(largura)}  {valor.ljust(coluna) if len(relatos) == 2 else valor}"
        if len(relatos) == 2:
            linha += f"  |  {relatos[1][i][1]}"
        print(linha)
    titulos = {
        "revisao": "(a) revisão, por slide",
        "contraste": "(b) contraste < 3",
        "pontuacao": "(d) ornamento que é pontuação",
        "sinais": "(d) sinal com texto dos dois lados",
        "limite": "(e) limite acima do teto pela largura",
        "texto": "(f) texto acima do limite nas peças",
    }
    for letra, (_, detalhes) in zip("AB", medidas):
        for chave, titulo in titulos.items():
            itens = detalhes[chave]
            if not itens:
                continue
            print(f"\n== {letra} · {titulo}: {len(itens)}")
            for item in itens[:40]:
                print(f"  {item}")
            if len(itens) > 40:
                print(f"  … e mais {len(itens) - 40}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
