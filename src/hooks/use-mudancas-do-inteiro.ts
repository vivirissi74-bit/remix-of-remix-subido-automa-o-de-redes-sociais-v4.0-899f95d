// A mudança de um slide que é imagem, pedida em "O que mudar neste slide"
// (16/11/2026): o servidor marca adapted_content.inteiro_avulsos[índice] e cria a
// imagem nova em segundo plano (de 1 a 2 minutos). Aqui a página da peça acompanha
// a marca pelo Realtime, sem recarregar:
// - enquanto ela vale, o slide está "mudando" (a prévia diz e o campo dele espera);
// - um relógio de 15 s deixa a marca vencer sozinha (4 min) se a função cair;
// - quando ela some: a imagem nova entrou ("Slide atualizado", uma vez por
//   imagem; o "Desfazer" só é citado se a pilha dele andou), o servidor gravou o
//   porquê (o aviso fixo do slide diz) ou nada foi gravado (a função caiu): a tela
//   diz que a mudança não entrou, até o próximo pedido nesse slide. Slide fora da
//   tela: o fim vai num aviso curto (entrou ou não entrou).

import { useEffect, useRef, useState } from "react";

import { useNow } from "@/hooks/use-context-stuck";
import { useFlash } from "@/hooks/use-feedback";
import {
  caminhoDaImagem,
  desfechoDaMudanca,
  mudancaDoSlide,
  naoEntrouForaDaTela,
  proximoDoSlideAtualizado,
  slidesMudando,
  vistaDaMarca,
  type SlideComInteiro,
  type VistaDaMudanca,
} from "@/lib/inteiro";
import { marcaDaPilha } from "@/lib/slide-edit";
import { toast } from "@/lib/toast";

type PecaLida = { adapted_content?: unknown } | null | undefined;

function slidesDaPeca(piece: PecaLida): (SlideComInteiro & { index: number })[] {
  const slides = (piece?.adapted_content as { slides?: unknown } | null | undefined)?.slides;
  return Array.isArray(slides) ? (slides as (SlideComInteiro & { index: number })[]) : [];
}

export function useMudancasDosSlides(piece: PecaLida, slideNaTela: number | undefined) {
  const algumaMarca = slidesMudando(piece).length > 0;
  // o relógio anda com alguma marca na peça: ela vence sozinha se a função cair
  const tique = useNow(algumaMarca, 15_000);
  // a imagem do slide, o começo da marca e a pilha do "Desfazer", de quando a tela viu a marca
  const vistas = useRef(new Map<number, VistaDaMudanca>());
  // os slides cuja mudança não entrou sem nada gravado: a pilha do "Desfazer" de então
  const [naoEntrou, setNaoEntrou] = useState<Record<number, string>>({});
  const [atualizado, mostrarAtualizado] = useFlash(8000);
  // o slide do efeito de conclusão e o próximo passo dele
  const [conclusao, setConclusao] = useState<{ index: number; proximo: string } | null>(null);
  const celebradas = useRef(new Set<string>());
  const naTela = useRef(slideNaTela);
  naTela.current = slideNaTela;

  // um slide saiu da peça: os números mudaram, e o que está guardado por número
  // (o "não entrou", a conclusão, o que a tela viu) apontaria para o vizinho
  const quantos = slidesDaPeca(piece).length;
  const quantosAntes = useRef(quantos);
  useEffect(() => {
    if (quantosAntes.current === quantos) return;
    quantosAntes.current = quantos;
    vistas.current.clear();
    setNaoEntrou({});
    setConclusao(null);
  }, [quantos]);

  useEffect(() => {
    const agora = Date.now();
    for (const slide of slidesDaPeca(piece)) {
      const { index } = slide;
      const marca = mudancaDoSlide(piece, index, agora);
      const vista = vistas.current.get(index);
      if (marca) {
        // a marca renovada (o `desde` muda antes de cada imagem, também depois da imagem
        // nova gravada) é a mesma mudança: a imagem de antes fica a do começo do pedido
        const nova = vistaDaMarca(vista, marca, slide, () =>
          marcaDaPilha(piece?.adapted_content, index),
        );
        if (nova) {
          // pedido novo neste slide: o "não entrou" de antes não vale mais
          vistas.current.set(index, nova);
          setNaoEntrou((antes) => {
            if (!(index in antes)) return antes;
            const proximos = { ...antes };
            delete proximos[index];
            return proximos;
          });
        }
        continue;
      }
      if (!vista) continue;
      vistas.current.delete(index);
      const desfecho = desfechoDaMudanca(vista, slide);
      const pilha = marcaDaPilha(piece?.adapted_content, index);
      const foraDaTela = naTela.current !== index;
      if (desfecho === "atualizado") {
        const path = caminhoDaImagem(slide) ?? "";
        if (celebradas.current.has(path)) continue;
        celebradas.current.add(path);
        // o "Desfazer" só volta a esta mudança se ela empilhou o slide de antes
        const proximo = proximoDoSlideAtualizado(pilha !== vista.pilha);
        // terminou, tem efeito: no slide em exibição, abaixo da prévia; nos outros, em aviso
        if (foraDaTela) {
          toast.success(`Slide ${index + 1} atualizado`, { description: proximo });
        } else {
          setConclusao({ index, proximo });
          mostrarAtualizado();
        }
        continue;
      }
      if (desfecho === "nao_entrou") {
        setNaoEntrou((antes) => ({ ...antes, [index]: pilha }));
      }
      // o aviso fixo fica no slide; quem está em outro slide fica sabendo por um aviso curto
      if (foraDaTela) {
        const aviso = naoEntrouForaDaTela(index + 1);
        toast.warning(aviso.titulo, { description: aviso.descricao });
      }
    }
  }, [piece, tique, mostrarAtualizado]);

  const mudando = slidesMudando(piece);
  const naoEntrouNaTela =
    slideNaTela !== undefined &&
    naoEntrou[slideNaTela] !== undefined &&
    // um desfazer ou outra mudança depois disso: a frase sai
    naoEntrou[slideNaTela] === marcaDaPilha(piece?.adapted_content, slideNaTela);
  return {
    /** os slides recebendo uma mudança agora */
    mudando,
    algumMudando: mudando.length > 0,
    mudandoNaTela: slideNaTela !== undefined && mudando.includes(slideNaTela),
    /** a mudança do slide em exibição não entrou e nada foi gravado (a função caiu) */
    naoEntrouNaTela,
    /**
     * a imagem nova do slide em exibição acabou de entrar: o próximo passo do
     * efeito de conclusão (null sem efeito)
     */
    atualizadoNaTela:
      atualizado && conclusao && conclusao.index === slideNaTela ? conclusao.proximo : null,
  };
}
