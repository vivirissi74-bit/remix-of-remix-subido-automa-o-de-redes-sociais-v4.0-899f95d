// _shared/limites-de-texto.ts — os tetos de texto que o servidor confere antes de gastar.
//
// O pedido de uma cena da linha do tempo: quanto texto da pessoa cabe de verdade no
// prompt do modelo. Não há número por modelo aqui: a reserva (âncora da imagem, linha de
// plano único, silêncio, linhas fixas) sai do próprio adaptador (prompt-de-cena.ts),
// montado com um texto-sentinela no pior contexto que a linha do tempo monta
// (`envioDaCena` no director-advance). A ficha mudou o max_chars ou as linhas? O limite
// acompanha sozinho.
//
// A faixa ideal do pedido (17/11/2026): a faixa da ficha, que mede o prompt final, convertida
// para o texto da pessoa pelo que o adaptador acrescenta NESTA cena (tetoDoTextoNoEnvio e
// pisoDoTextoNoEnvio, com o começo, o formato e quem está em cena). Só informa; não trava
// nada. O limite, que trava, fica no pior contexto (abaixo).
//
// O estilo da referência (17/11/2026, fase 1: só pelo texto) não muda o limite nem a faixa.
// `estiloNaCena` acrescenta o trecho dele só no que sobra até o teto da faixa ideal (sem faixa,
// até o máximo do modelo); a frase de câmera, o mínimo combinado, pode passar da faixa, mas só
// entra se o prompt final couber no máximo do modelo, e a conferência final tira campo até
// caber. O texto da pessoa dentro do limite nunca é cortado por causa do estilo.
//
// E a ideia do vídeo de cenas do fluxo de hoje (brief.smp), que vai inteira ao roteirista.
//
// Puro: importa só o adaptador, a ficha e a linha do tempo. Só do servidor (o adaptador
// não tem cópia em src/): a tela recebe o limite e a faixa prontos em `linha_modelos`.

import { faixaIdealDe, type FichaDeVideo } from './fichas-de-video.ts';
import {
  type CasoDaCena, comMilhar, CONTEXTO_DO_CASO, type FaixaDaTela, type Formato, LIMITES_DA_LINHA, type VariantesDaFaixa,
} from './linha-do-tempo.ts';
import {
  type ContextoDoEnvio, fotosNoPiorCaso, pisoDoTextoNoEnvio, promptDaCena, tetoDoTextoNoEnvio,
} from './prompt-de-cena.ts';

/** Folga sobre a reserva medida (maiúscula que vira duas letras, aspas no fim): nunca no fio. */
const FOLGA = 20;
/**
 * Menos que isto não é pedido de cena: o modelo cujas linhas fixas quase não deixam espaço
 * fica sem limite (null), e o `linha_modelos` o marca indisponível em vez de inventar um.
 */
export const PISO_DO_PEDIDO = 200;
/** Sem ponto no fim: o adaptador acrescenta o ponto, e ele entra na reserva (o pior caso). */
const SENTINELA = 'Q';

/** A mesma ficha sem teto de caracteres: o adaptador monta tudo e não corta nada. */
export const semTeto = (ficha: FichaDeVideo): FichaDeVideo => ({ ...ficha, max_chars: Number.MAX_SAFE_INTEGER });

/**
 * O adaptador cortou algo para caber no teto da ficha? A mesma montagem sem teto dá
 * outro prompt. Sinal estável: não lê o texto do aviso nem depende da limpeza (palavra
 * evitada, fala ou negação tiradas encurtam o texto, mas igual com e sem teto).
 */
export function cortouParaCaber(ficha: FichaDeVideo, montar: (ficha: FichaDeVideo) => { prompt: string }): boolean {
  return montar(ficha).prompt !== montar(semTeto(ficha)).prompt;
}

type ContextoDoPedido = { comImagem: boolean; formato?: Formato };

/**
 * A reserva do pedido: quantos caracteres do prompt final são do produto, não da pessoa
 * (âncora da imagem, linha de plano único, silêncio, linhas fixas), medidos no adaptador
 * para este começo (`comImagem`: de um quadro ou do fim da cena anterior) e formato. Pior
 * contexto da linha do tempo: com e sem a linha de silêncio (gente em cena com fala narrada
 * por cima, que também leva as linhas de pessoa). As duas durações das pontas ficam de
 * guarda: a linha de plano único não escreve a duração hoje (ela vai como parâmetro), mas
 * uma ficha que voltar a escrever entra na reserva sozinha. null = as linhas fixas sozinhas
 * já passam do teto da ficha (nada da pessoa cabe).
 */
/** As fotos no pior caso (mora no adaptador: a reserva e o acréscimo contam igual). */
export { fotosNoPiorCaso };

export function reservaDoPedido(ficha: FichaDeVideo, opts: ContextoDoPedido): number | null {
  let reserva = 0;
  const fotos = fotosNoPiorCaso(ficha);
  for (const calado of [false, true]) {
    for (const dur_s of [1, LIMITES_DA_LINHA.segundos]) {
      const montar = (f: FichaDeVideo) =>
        promptDaCena(
          f,
          [{ idx: 1, dur_s, acao: SENTINELA, descricao_completa: '', com_personagem: calado, fala: '' }],
          {
            dur_s, comImagemInicial: opts.comImagem, ...fotos, elenco: '', look: '', calado,
            // como o motor da linha do tempo envia (envioDaCena)
            textoDaPessoa: true,
            ...(opts.formato ? { formato: opts.formato } : {}),
          },
        );
      // as linhas fixas sozinhas já passam do teto: nada da pessoa cabe
      if (cortouParaCaber(ficha, montar)) return null;
      reserva = Math.max(reserva, montar(ficha).prompt.length - SENTINELA.length);
    }
  }
  return reserva;
}

/** `max_chars − reserva − folga`; null abaixo do piso. */
function limiteDaReserva(ficha: FichaDeVideo, reserva: number | null): number | null {
  if (reserva == null) return null;
  const limite = ficha.max_chars - reserva - FOLGA;
  return limite >= PISO_DO_PEDIDO ? limite : null;
}

/**
 * Quantos caracteres do pedido cabem no prompt do modelo, sem corte, para este começo
 * e formato: `max_chars − reserva − folga` (a reserva de `reservaDoPedido`, no pior
 * contexto); null quando isso fica abaixo do piso (não cabe um pedido de cena de verdade).
 *
 * Fica de propósito o pior contexto para todas as cenas: a cena sem gente ou sem fala
 * perde o espaço da linha de silêncio e das linhas de pessoa (decisão da revisão de
 * 16/11/2026). Só a faixa ideal (`faixaDoPedido`), que não trava, segue a cena.
 */
export function limiteDoPedido(ficha: FichaDeVideo, opts: ContextoDoPedido): number | null {
  return limiteDaReserva(ficha, reservaDoPedido(ficha, opts));
}

/** Os dois limites que a tela mostra para o modelo, no formato do vídeo; null = um dos dois não cabe pedido. */
export function limitesDoPedido(ficha: FichaDeVideo, formato?: Formato): { texto: number; imagem: number } | null {
  const texto = limiteDoPedido(ficha, { comImagem: false, formato });
  const imagem = limiteDoPedido(ficha, { comImagem: true, formato });
  return texto != null && imagem != null ? { texto, imagem } : null;
}

/** Abaixo disto o desconto comeu a faixa: a tela não mostra faixa (null), nunca um número torto. */
export const PISO_DA_FAIXA = 100;
/** A faixa mais estreita que ainda guia: menos que isto entre o mínimo e o máximo, null. */
export const LARGURA_DA_FAIXA = 50;
/** Mínimo convertido menor que isto não é informação: vira 0 (a tela diz "até Y"). */
export const MINIMO_QUE_INFORMA = 50;

/**
 * A faixa ideal da ficha (em caracteres do PROMPT FINAL) convertida para caracteres do
 * pedido da pessoa pelo que o adaptador acrescenta nesta cena (`acrescimoDoEnvio`: âncora,
 * linha de plano único, ponto final, silêncio e linhas fixas), para o texto do tamanho da
 * tela dar um prompt final dentro da faixa. `calado` e `comPessoa` dizem quem está em
 * cena (os de `CONTEXTO_DO_CASO`); ausentes, o pior caso (como no "Melhorar prompt").
 * O limite, que trava, segue no pior contexto (`limiteDoPedido`); a faixa segue a cena.
 *
 * - `max = min(tetoDoTextoNoEnvio, limite)`;
 * - `min = pisoDoTextoNoEnvio`; abaixo de MINIMO_QUE_INFORMA, 0 (a tela diz "até Y").
 *
 * null quando a ficha não tem faixa neste começo, quando não há limite ou quando o desconto
 * comeu a faixa (`max < PISO_DA_FAIXA`, inclusive o teto 0, ou `max − min <
 * LARGURA_DA_FAIXA`). Não converte por idioma e não inventa número: a faixa é da ficha.
 * Só informa: quem trava é o limite (`pedido_longo`). `fonte_texto` nunca sai daqui.
 */
export function faixaDoPedido(ficha: FichaDeVideo, opts: ContextoDoEnvio): FaixaDaTela | null {
  const faixa = faixaIdealDe(ficha, opts.comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');
  if (!faixa) return null;
  const limite = limiteDoPedido(ficha, opts);
  if (limite == null) return null;
  const max = Math.min(tetoDoTextoNoEnvio(ficha, faixa, opts), limite);
  const piso = pisoDoTextoNoEnvio(ficha, faixa, opts);
  const min = piso >= MINIMO_QUE_INFORMA ? piso : 0;
  if (max < PISO_DA_FAIXA || max - min < LARGURA_DA_FAIXA) return null;
  return { min, max, certeza: faixa.certeza, ...(faixa.aviso_acima ? { aviso_acima: faixa.aviso_acima } : {}) };
}

/** Os três casos da cena, na ordem em que a resposta os lista. */
export const CASOS_DA_CENA: readonly CasoDaCena[] = ['sem_pessoa', 'pessoa', 'calado'];

/**
 * A faixa de um começo nos três casos da cena (`faixaDoPedido` em cada um); null quando os
 * três são null (sem faixa na ficha, sem limite ou o desconto comeu a faixa em todos).
 */
export function variantesDaFaixa(ficha: FichaDeVideo, opts: ContextoDoPedido): VariantesDaFaixa | null {
  const faixa = faixaIdealDe(ficha, opts.comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');
  if (!faixa) return null;
  const casos = Object.fromEntries(CASOS_DA_CENA.map((caso) => {
    const fx = faixaDoPedido(ficha, { ...opts, ...CONTEXTO_DO_CASO[caso] });
    return [caso, fx ? { min: fx.min, max: fx.max } : null];
  })) as Pick<VariantesDaFaixa, CasoDaCena>;
  if (CASOS_DA_CENA.every((caso) => casos[caso] == null)) return null;
  return { certeza: faixa.certeza, ...(faixa.aviso_acima ? { aviso_acima: faixa.aviso_acima } : {}), ...casos };
}

/** As faixas que a tela mostra para o modelo, por começo, no formato do vídeo; cada começo pode ser null. */
export function faixasDoPedido(
  ficha: FichaDeVideo,
  formato?: Formato,
): { texto: VariantesDaFaixa | null; imagem: VariantesDaFaixa | null } {
  return {
    texto: variantesDaFaixa(ficha, { comImagem: false, formato }),
    imagem: variantesDaFaixa(ficha, { comImagem: true, formato }),
  };
}

/** A ideia do vídeo de cenas (brief.smp): o mesmo teto da tela, conferido antes do roteiro. */
export const MAX_IDEIA = 6000;

export const fraseDaIdeiaLonga = (n: number): string =>
  `A ideia tem ${comMilhar(n)} caracteres e o máximo é ${comMilhar(MAX_IDEIA)}. Encurte a ideia e gere de novo.`;

/** A frase quando a ideia passa do teto; null = cabe (ou não é texto: o roteirista decide). */
export function ideiaLongaDemais(smp: unknown): string | null {
  return typeof smp === 'string' && smp.length > MAX_IDEIA ? fraseDaIdeiaLonga(smp.length) : null;
}
