import { useCallback, useRef } from "react";

/**
 * Roda `tarefa` uma vez por valor de `assinatura`: chamar de novo com a mesma
 * assinatura não faz nada. Chamada enquanto a anterior ainda corre não empilha:
 * se a assinatura já é outra, roda uma vez no fim, com a tarefa e a assinatura
 * de agora. Falhou? A próxima chamada tenta de novo. `aindaVale` false (o resultado
 * salvo sumiu, ex.: o servidor apagou as artes) faz rodar de novo mesmo com a
 * assinatura igual.
 *
 * Serve às artes que o Claude vê da peça (copiar o código P-XXXX salva as artes):
 * sem isso, cada cópia rasterizava todos os slides de novo, com a arte igual, e a
 * página da peça piscava (23/11/2026).
 */
export function useUmaVezPorMudanca(
  tarefa: () => Promise<unknown>,
  assinatura: string,
  aindaVale = true,
): () => void {
  const feita = useRef<string | null>(null);
  const emCurso = useRef(false);
  const pendente = useRef(false);
  const atual = useRef({ tarefa, assinatura, aindaVale });
  atual.current = { tarefa, assinatura, aindaVale };

  const rodar = useCallback(() => {
    const { tarefa: agora, assinatura: alvo, aindaVale: vale } = atual.current;
    if (feita.current === alvo && vale) return;
    if (emCurso.current) {
      pendente.current = true;
      return;
    }
    emCurso.current = true;
    void agora()
      .then(
        () => {
          feita.current = alvo;
        },
        () => undefined,
      )
      .finally(() => {
        emCurso.current = false;
        if (!pendente.current) return;
        pendente.current = false;
        // o deck mudou durante a rodada: a arte nova sai agora. A mesma não repete, nem
        // com `aindaVale` velho (o resultado salvo ainda não voltou na releitura).
        if (atual.current.assinatura !== feita.current) rodar();
      });
  }, []);
  return rodar;
}
