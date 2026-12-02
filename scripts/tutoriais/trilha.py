"""Trilha dos vídeos de "como pegar a chave": música e efeitos numa peça só.

100 BPM, Dó maior, discreta (é um tutorial dentro do produto). Os efeitos
(clique, teclas, colar, sino do "Tudo certo") ficam no mesmo tom e na mesma
grade de tempo da música e abaixo dela na mixagem. Sem efeito nos cortes.

    python3 trilha.py eventos.json saida.wav

eventos.json vem de linha.mjs (renderizar.mjs escreve). Determinístico: a
mesma entrada gera o mesmo arquivo.
"""

import json
import math
import sys
import wave

import numpy as np

SR = 44100
rng = np.random.default_rng(19112026)


def hz(nota):
    """'C4' -> frequência (lá 440)."""
    nomes = {"C": -9, "D": -7, "E": -5, "F": -4, "G": -2, "A": 0, "B": 2}
    n = nomes[nota[0]]
    resto = nota[1:]
    if resto.startswith("#"):
        n += 1
        resto = resto[1:]
    oitava = int(resto)
    return 440.0 * 2 ** ((n + (oitava - 4) * 12) / 12)


def env(n, ataque, queda, sustento=0.0):
    t = np.arange(n) / SR
    a = np.clip(t / max(ataque, 1e-4), 0, 1)
    d = np.exp(-np.maximum(t - ataque, 0) / max(queda, 1e-4))
    return a * (sustento + (1 - sustento) * d)


def soma(destino, sinal, inicio):
    i = int(round(inicio * SR))
    if i >= len(destino):
        return
    j = min(len(destino), i + len(sinal))
    destino[i:j] += sinal[: j - i]


def seno(f, dur, fase=0.0):
    t = np.arange(int(dur * SR)) / SR
    return np.sin(2 * np.pi * f * t + fase)


def passa_baixa(x, corte):
    """Um polo: o bastante para tirar o brilho do ruído."""
    a = np.exp(-2 * np.pi * corte / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i, v in enumerate(x):
        acc = (1 - a) * v + a * acc
        y[i] = acc
    return y


def main(caminho_eventos, saida):
    ev = json.load(open(caminho_eventos))
    dur = ev["duracao"]
    tempo = 60.0 / ev["bpm"]
    n = int(dur * SR)
    musica = np.zeros(n)
    efeitos = np.zeros(n)

    acordes = [
        ["C3", "E3", "G3", "B3"],  # Cmaj7
        ["A2", "C3", "E3", "G3"],  # Am7
        ["F2", "A2", "C3", "E3"],  # Fmaj7
        ["G2", "B2", "D3", "E3"],  # G6
    ]
    compasso = 4 * tempo
    # 30 s = 12,5 compassos: o último, cortado no fim, resolve em Dó
    total_compassos = int(math.ceil(dur / compasso - 1e-9))
    for c in range(total_compassos):
        inicio = c * compasso
        ultimo = c == total_compassos - 1
        notas = acordes[0] if ultimo else acordes[c % 4]
        # pad: senos levemente desafinados, ataque lento
        d = compasso + 0.6
        pad = np.zeros(int(d * SR))
        for nota in notas:
            f = hz(nota) * 2  # uma oitava acima: mais leve
            pad += seno(f, d) + 0.5 * seno(f * 1.003, d, 1.0) + 0.12 * seno(f * 2, d)
        pad *= env(len(pad), 0.5, 1.6, sustento=0.55) * 0.020
        soma(musica, pad, inicio)
        # baixo no tempo 1
        baixo = seno(hz(notas[0]), 1.2) * env(int(1.2 * SR), 0.01, 0.45) * 0.10
        soma(musica, baixo, inicio)
        # pluck arpejado nos tempos (oitava 5), menos no último compasso
        for b in range(4):
            if ultimo and b > 0:
                break
            nota = notas[[0, 2, 1, 3][b]]
            f = hz(nota) * 4
            dd = 0.6
            pl = (seno(f, dd) + 0.3 * seno(f * 2, dd)) * env(int(dd * SR), 0.004, 0.16) * 0.035
            soma(musica, pl, inicio + b * tempo)
            # chimbal macio no contratempo
            nn = int(0.05 * SR)
            chimbal = rng.standard_normal(nn) * env(nn, 0.001, 0.012)
            chimbal = chimbal - passa_baixa(chimbal, 5000)
            soma(musica, chimbal * 0.018, inicio + b * tempo + tempo / 2)
            # bumbo leve nos tempos 1 e 3
            if b in (0, 2):
                tt = np.arange(int(0.18 * SR)) / SR
                f_inst = 50 + 70 * np.exp(-tt / 0.03)
                bumbo = np.sin(2 * np.pi * np.cumsum(f_inst) / SR) * env(len(tt), 0.002, 0.07)
                soma(musica, bumbo * 0.10, inicio + b * tempo)

    # efeitos ---------------------------------------------------------------
    for c in ev["cliques"]:
        nn = int(0.06 * SR)
        clique = seno(hz("G5"), 0.06) * env(nn, 0.001, 0.012) * 0.6
        ruido = rng.standard_normal(nn) * env(nn, 0.0005, 0.004) * 0.25
        soma(efeitos, (clique + ruido) * 0.10, c)
    for a, z in ev["digitacao"]:
        t = a
        while t < z:
            nn = int(0.03 * SR)
            tecla = rng.standard_normal(nn) * env(nn, 0.0005, 0.006)
            tecla = tecla - passa_baixa(tecla, 2500)
            soma(efeitos, tecla * 0.05, t)
            t += 0.07 + rng.uniform(-0.012, 0.012)
    # colar: um "pop" curto em Mi (um momento ou uma lista)
    nn = int(0.12 * SR)
    for c in ev["colar"] if isinstance(ev["colar"], list) else [ev["colar"]]:
        soma(efeitos, seno(hz("E5"), 0.12) * env(nn, 0.002, 0.04) * 0.07, c)
    # sem "woosh" nos cortes (pedido do Samuel, 20/11/2026): a troca de cena
    # fica só com a música
    # "Tudo certo": sino em Dó maior, arpejo curto (um momento ou uma lista)
    for momento in ev["sucesso"] if isinstance(ev["sucesso"], list) else [ev["sucesso"]]:
        for i, nota in enumerate(["C6", "E6", "G6"]):
            dd = 1.6
            nn = int(dd * SR)
            f = hz(nota)
            sino = (seno(f, dd) + 0.35 * seno(f * 2.76, dd) + 0.15 * seno(f * 5.4, dd)) * env(nn, 0.003, 0.5)
            soma(efeitos, sino * 0.045, momento + i * 0.09)

    mix = musica + efeitos
    # entrada e saída suaves
    entra = int(0.25 * SR)
    mix[:entra] *= np.linspace(0, 1, entra)
    sai = int(1.4 * SR)
    mix[-sai:] *= np.linspace(1, 0, sai) ** 1.5
    pico = np.max(np.abs(mix))
    mix = mix / pico * 0.5  # −6 dBFS
    dados = (mix * 32767).astype(np.int16)
    with wave.open(saida, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(dados.tobytes())


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
