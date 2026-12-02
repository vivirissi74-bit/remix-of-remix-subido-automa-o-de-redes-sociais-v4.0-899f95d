// A criação dos slides como imagem sozinha, com a peça aberta e em revisão (decisão
// de produto de 16/11/2026: um caminho só, sem botão "Continuar" nem "Criar os
// slides como imagem").
//
// - Retomada: a cadeia que parou (a função caiu, o limite de imagens acabou, a
//   IA de Imagem falhou, o modelo voltou a criar) continua sozinha quando dá
//   (retomadaSozinha, em src/lib/inteiro.ts), pela ação `slide_inteiro` com
//   `retomar` do edit-slide.
// - Começo: a criação que não começou no Criar (inteiro_nao_comecou, com motivo
//   que passa) começa sozinha, com a IA de imagem que cria e sem fotos nem
//   desenho em camadas andando.
//
// - Arte que ficou faltando (revisão dos Lotes 60/61, R3): a arte sem os textos (ou
//   o fundo limpo dos elementos) que ficou sem tempo ou caiu fora da cadeia é pedida
//   de novo pela ação `arte_do_slide`, um slide por vez (slidesComArteAFazer), dentro
//   do teto de imagens que a tela mostrou antes da mudança.
//
// Cada ponto é tentado UMA vez por montagem (abrir a peça de novo tenta de novo),
// sem laço. 409 `busy` (outro trabalho da peça em curso) não conta como
// tentativa: tenta de novo no próximo tique do relógio (15 s). Usado na página da
// peça e no Criar (InteirosStatus).

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useNow } from "@/hooks/use-context-stuck";
import { supabase } from "@/integrations/supabase/client";
import { camadasEmAndamento, type CamadasJob } from "@/lib/camadas";
import { getFunctionError } from "@/lib/edge-functions";
import {
  comecoSozinho,
  inteiroJobDaPeca,
  inteirosTerminaramAgora,
  naoComecouDaPeca,
  retomadaSozinha,
  slidesComArteAFazer,
} from "@/lib/inteiro";
import { loteParado } from "@/lib/slide-edit";

/** O relógio da tela enquanto há algo a acompanhar ou a tentar. */
const RELOGIO_MS = 15_000;

class ErroDoInteiro extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

async function chamar(body: Record<string, unknown>, fallback: string): Promise<void> {
  const { error } = await supabase.functions.invoke("edit-slide", { body });
  if (error) {
    const lido = await getFunctionError(error, fallback);
    throw new ErroDoInteiro(lido.message, lido.code);
  }
}

const ocupado = (erro: unknown) => erro instanceof ErroDoInteiro && erro.code === "busy";

export interface PecaDosInteiros {
  id: string;
  status: string;
  reference_model_id?: string | null;
  adapted_content?: unknown;
}

export function useInteirosSozinhos(
  piece: PecaDosInteiros | null | undefined,
  { capaz }: { capaz: boolean },
) {
  const pieceId = piece?.id;
  const rascunho = piece?.status === "draft";
  const job = piece ? inteiroJobDaPeca(piece) : null;
  const naoComecou = rascunho ? naoComecouDaPeca(piece) : null;
  const adapted = piece?.adapted_content as
    | {
        slide_images_job?: { status?: string; started_at?: string };
        camadas_job?: CamadasJob;
      }
    | null
    | undefined;
  const lote = adapted?.slide_images_job;
  // outro trabalho da peça que não corre junto com a criação: o começo espera ele terminar
  const outroTrabalho =
    (lote?.status === "running" && !loteParado(lote, Date.now())) ||
    camadasEmAndamento(adapted?.camadas_job);
  const podeComecar =
    rascunho &&
    Boolean(piece?.reference_model_id) &&
    !job &&
    comecoSozinho(naoComecou, { capaz }) &&
    !outroTrabalho;

  // o relógio anda enquanto a cadeia anda (para ver "parado"), logo depois do fim (o efeito
  // vira resumo) e enquanto há uma retomada ou um começo para fazer
  // o que falta da arte fora da cadeia: o relógio anda enquanto há o que pedir (ou o que esperar sair)
  const arteAFazer =
    rascunho && capaz ? slidesComArteAFazer(piece, Date.now(), { comEmCurso: true }) : [];
  const agora = useNow(
    job?.status === "running" ||
      inteirosTerminaramAgora(job) ||
      (rascunho &&
        (retomadaSozinha(job, Date.now(), { capaz }) !== null ||
          podeComecar ||
          arteAFazer.length > 0)),
    RELOGIO_MS,
  );

  const queryClient = useQueryClient();
  // a tela mostra o estado de agora antes de sair do "Continuando…" ou do "Começando…"
  const reler = useCallback(
    (id: string) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["piece", id] }),
        queryClient.invalidateQueries({ queryKey: ["pieces"] }),
      ]),
    [queryClient],
  );
  const retomar = useMutation({
    mutationFn: (id: string) =>
      chamar(
        { action: "slide_inteiro", piece_id: id, retomar: true },
        "Não deu para continuar a criação agora.",
      ),
    onSuccess: (_d, id) => reler(id),
  });
  const comecar = useMutation({
    mutationFn: (id: string) =>
      chamar(
        { action: "slide_inteiro", piece_id: id },
        "Não deu para começar a criação dos slides agora.",
      ),
    onSuccess: (_d, id) => reler(id),
  });

  // as tentativas desta montagem: a ref segura a corrida (um pedido por chave); o
  // estado muda a frase. `adiadas`: 409 busy neste tique, tenta de novo no próximo.
  const tentadas = useRef(new Set<string>());
  const adiadas = useRef(new Map<string, number>());
  const [queimadas, setQueimadas] = useState<ReadonlySet<string>>(() => new Set());
  const [comecoQueFalhou, setComecoQueFalhou] = useState<string | null>(null);
  const queimar = useCallback(
    (chave: string) =>
      setQueimadas((antes) => (antes.has(chave) ? antes : new Set(antes).add(chave))),
    [],
  );

  const retomada = rascunho ? retomadaSozinha(job, agora, { capaz }) : null;
  const chaveDaRetomada = retomada && pieceId ? `${pieceId}:${retomada.chave}` : "";
  const horaDaRetomada = retomada?.quando ?? 0;
  const { mutate: pedirRetomada, isPending: retomando } = retomar;
  useEffect(() => {
    if (!pieceId || !chaveDaRetomada || retomando || agora < horaDaRetomada) return;
    if (tentadas.current.has(chaveDaRetomada) || adiadas.current.get(chaveDaRetomada) === agora)
      return;
    tentadas.current.add(chaveDaRetomada);
    pedirRetomada(pieceId, {
      onSuccess: () => queimar(chaveDaRetomada),
      onError: (erro) => {
        if (ocupado(erro)) {
          // outro trabalho da peça em curso: não conta, tenta no próximo tique
          tentadas.current.delete(chaveDaRetomada);
          adiadas.current.set(chaveDaRetomada, agora);
        } else {
          queimar(chaveDaRetomada);
        }
      },
    });
  }, [pieceId, chaveDaRetomada, horaDaRetomada, agora, retomando, pedirRetomada, queimar]);

  const chaveDoRegistro = pieceId && naoComecou ? `${pieceId}:comeco:${naoComecou.em}` : "";
  const chaveDoComeco = podeComecar ? chaveDoRegistro : "";
  const { mutate: pedirComeco, isPending: comecando } = comecar;
  useEffect(() => {
    if (!pieceId || !chaveDoComeco || comecando) return;
    if (tentadas.current.has(chaveDoComeco) || adiadas.current.get(chaveDoComeco) === agora) return;
    tentadas.current.add(chaveDoComeco);
    pedirComeco(pieceId, {
      onError: (erro) => {
        if (ocupado(erro)) {
          tentadas.current.delete(chaveDoComeco);
          adiadas.current.set(chaveDoComeco, agora);
        } else {
          setComecoQueFalhou(chaveDoComeco);
        }
      },
    });
  }, [pieceId, chaveDoComeco, agora, comecando, pedirComeco]);

  // a arte que ficou faltando: um slide por vez, cada um uma vez por abertura
  const pedirArte = useMutation({
    mutationFn: ({ id, index }: { id: string; index: number }) =>
      chamar(
        { action: "arte_do_slide", piece_id: id, index },
        "Não deu para separar os textos do slide agora.",
      ),
    onSuccess: (_d, { id }) => reler(id),
  });
  const proximaArte = rascunho && capaz ? slidesComArteAFazer(piece, agora)[0] : undefined;
  const chaveDaArte = proximaArte && pieceId ? `${pieceId}:arte:${proximaArte.chave}` : "";
  const indiceDaArte = proximaArte?.index ?? -1;
  const { mutate: mandarArte, isPending: pedindoArte } = pedirArte;
  useEffect(() => {
    if (!pieceId || !chaveDaArte || pedindoArte) return;
    if (tentadas.current.has(chaveDaArte) || adiadas.current.get(chaveDaArte) === agora) return;
    tentadas.current.add(chaveDaArte);
    mandarArte(
      { id: pieceId, index: indiceDaArte },
      {
        onError: (erro) => {
          // a imagem do slide está saindo (ou outro trabalho): não conta, tenta no próximo tique
          if (ocupado(erro)) {
            tentadas.current.delete(chaveDaArte);
            adiadas.current.set(chaveDaArte, agora);
          }
        },
      },
    );
  }, [pieceId, chaveDaArte, indiceDaArte, agora, pedindoArte, mandarArte]);

  return {
    agora,
    job,
    /** por que os slides não começaram no Criar (só na peça em revisão) */
    naoComecou,
    /** a retomada sozinha está em curso */
    retomando,
    /** a retomada deste ponto já foi feita nesta abertura e a cadeia segue parada */
    jaTentou: Boolean(chaveDaRetomada) && queimadas.has(chaveDaRetomada) && !retomando,
    /** o começo sozinho está em curso */
    comecando,
    /** o começo sozinho desta abertura não deu certo */
    comecoFalhou: Boolean(chaveDoRegistro) && comecoQueFalhou === chaveDoRegistro,
  };
}
