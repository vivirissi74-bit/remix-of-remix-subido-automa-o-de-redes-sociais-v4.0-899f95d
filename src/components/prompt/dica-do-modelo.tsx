import { BrandIcon } from "@/components/brand-icon";
import { dicaDoModelo, type ContextoDaDica } from "@/lib/dica-do-modelo";
import type { LimitesDeDuracao } from "@/lib/fichas-de-video";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Linha de apoio sob o campo de prompt de vídeo: logo do provedor, nome do
// modelo e como escrever para ele no contexto do campo (as dicas da ficha, em
// lib/dica-do-modelo.ts). Recebe só dados, sem hook nem estado: deriva do
// model_id no render, para trocar no mesmo clique da troca de modelo, e serve a
// qualquer tela (campo do Diretor, Melhorar um vídeo, cena do vídeo pronto,
// linha do tempo). Texto de apoio, sem região viva: muda com a digitação.
// ---------------------------------------------------------------------------

export function DicaDoModelo({
  modelo,
  contexto,
  rotulo,
  limites,
  semNome = false,
  className,
}: {
  /** model_id do modelo de vídeo escolhido; sem modelo, nada aparece. */
  modelo: string | null | undefined;
  /** O que o texto do campo é; quem usa escolhe (não há padrão). */
  contexto: ContextoDaDica;
  /** Nome que a tela já mostra; usado só quando o modelo não tem ficha. */
  rotulo?: string | null;
  /**
   * `video_models.limits` do modelo, quando a tela já tem: blocos fixos viram uma frase
   * no fim da dica ("Cenas de 5 ou 10 s."); faixa contínua, nada. Nunca na edição.
   */
  limites?: LimitesDeDuracao | null;
  /** Sem logo e sem nome: a tela já mostra o modelo na linha ao lado. */
  semNome?: boolean;
  /**
   * Segundos e formato da cena: para a linha do tempo (um modelo por cena). Hoje
   * não mudam o texto da dica.
   */
  segundos?: number;
  formato?: string;
  className?: string;
}) {
  const dica = dicaDoModelo(modelo, { contexto, rotulo, limites });
  if (!dica) return null;
  const nome = semNome ? null : dica.nome;
  const provedor = semNome ? null : dica.provedor;
  return (
    <div
      className={cn("flex items-start gap-2 text-sm text-[var(--via-text-muted)]", className)}
      data-testid="dica-do-modelo"
    >
      {provedor ? <BrandIcon name={provedor} className="mt-0.5 size-4 shrink-0" /> : null}
      <div className="min-w-0 space-y-0.5">
        <p>
          {nome ? (
            <>
              <span className="font-medium">{nome}</span> ·{" "}
            </>
          ) : null}
          {dica.dica}
          {dica.duracao ? ` ${dica.duracao}` : null}
        </p>
        {dica.aviso ? <p>{dica.aviso}</p> : null}
      </div>
    </div>
  );
}
