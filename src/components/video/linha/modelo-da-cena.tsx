import { ArrowLeftRight, Check, ChevronRight, Lock } from "lucide-react";

import { BrandIcon } from "@/components/brand-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { BRAND_LABEL } from "@/lib/brands";
import { dicaDoModelo, type ContextoDaDica } from "@/lib/dica-do-modelo";
import { formatCusto } from "@/lib/custo-em-real";
import { openIntegration } from "@/lib/integration-modal";
import {
  cortesNaTela,
  intencoesDaCena,
  ordenar,
  PROVA_NA_TELA,
  resumoDaCena,
  segParaAvaliar,
  TELA_DO_FORMATO,
  textoDoModelo,
  type ContextoDaCena,
  type Intencao,
} from "@/lib/linha-da-tela";
import {
  custoDaCena,
  faixaDeDuracoes,
  type Impedimento,
  type ModeloDaCena,
  type PedidoDeCena,
} from "@/lib/linha-do-tempo";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// O modelo da cena (desenho aprovado, estados `modelos` e `modelos-barato`): o
// cartão do escolhido no formulário, com o recomendado e o motivo, e a janela
// com todos os modelos que `linha_modelos` devolve. No topo da janela, "Esta
// cena: …" e "O que importa mais nesta cena?"; embaixo, os que servem (o
// recomendado primeiro) e os que não servem agora, com o motivo e o conserto.
// Os textos por modelo (serve para, evite, origem, tempo medido) vêm da tabela
// de lib/linha-da-tela.ts; modelo fora dela mostra só a dica da ficha. Logo só
// do provedor (BrandIcon); quem faz o modelo aparece só pelo nome.
// ---------------------------------------------------------------------------

/**
 * "3 a 15 s · até 4 cortes na cena · leva de 2 a 6 min em 5 s (medimos)". No
 * cartão do formulário, só o tempo medido; na janela, também "ainda não medido".
 */
function linhaDeFatos(modelo: ModeloDaCena, ondeAparece: "cartao" | "janela"): string {
  const texto = textoDoModelo(modelo.id);
  const tempo =
    texto?.tempo ?? (ondeAparece === "janela" && texto ? "tempo ainda não medido por nós" : null);
  return [faixaDeDuracoes(modelo.duracoes), cortesNaTela(modelo.id), tempo]
    .filter(Boolean)
    .join(" · ");
}

/** O selo navy do recomendado (protótipo: `selo rec`), com a frase do desenho. */
function SeloRecomendado({ children }: { children: string }) {
  return (
    <Badge className="border-transparent bg-[var(--via-navy)] normal-case text-white">
      {children}
    </Badge>
  );
}

/** O cartão do modelo escolhido (abre a janela de modelos). */
export function CartaoDoModelo({
  modelo,
  selo,
  motivo,
  seg,
  total,
  onTrocar,
}: {
  modelo: ModeloDaCena;
  /** o recomendado para esta cena, o escolhido pela pessoa, ou nenhum dos dois */
  selo: "recomendado" | "escolhido" | null;
  /** o motivo do recomendado, em uma linha */
  motivo: string | null;
  seg: number;
  total: number;
  onTrocar: () => void;
}) {
  const preco = custoDaCena(modelo, seg);
  const texto = textoDoModelo(modelo.id);
  const recomendado = selo === "recomendado";
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">Modelo desta cena</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-mr-2 h-7 px-2 text-xs"
          onClick={onTrocar}
          data-testid="linha-trocar-modelo"
        >
          <ArrowLeftRight aria-hidden="true" />
          Trocar modelo · {total} {total === 1 ? "opção" : "opções"}
        </Button>
      </div>
      <button
        type="button"
        onClick={onTrocar}
        className="grid w-full cursor-pointer grid-cols-[36px_1fr_18px] items-center gap-3 rounded-[14px] border border-[var(--via-navy-30)] bg-[var(--via-navy-04)] px-3.5 py-3 text-left transition-colors hover:bg-[var(--via-navy-06)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
        data-testid="linha-modelo-escolhido"
      >
        <span className="flex size-9 items-center justify-center rounded-[10px] border border-[var(--via-border-soft)] bg-white">
          <BrandIcon name={modelo.provedor} className="size-4" />
        </span>
        <span className="min-w-0 space-y-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-medium text-[var(--via-text-primary)]">
              {modelo.nome}
            </span>
            {recomendado ? (
              <SeloRecomendado>Recomendado para esta cena</SeloRecomendado>
            ) : selo === "escolhido" ? (
              <Badge variant="secondary" className="normal-case">
                Escolhido por você
              </Badge>
            ) : null}
          </span>
          {recomendado && motivo ? (
            <span className="block text-sm text-[var(--via-text-body)]">{motivo}</span>
          ) : texto ? (
            <span className="block text-sm text-[var(--via-text-body)]">{texto.serve}</span>
          ) : null}
          <span className="block text-xs text-[var(--via-text-muted)]">
            {linhaDeFatos(modelo, "cartao")} ·{" "}
            {preco == null ? "sem estimativa" : `${formatCusto(preco)} nesta cena de ${seg} s`}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-4 text-[var(--via-text-muted)]" />
      </button>
    </div>
  );
}

/** A janela com todos os modelos desta cena. */
export function JanelaDeModelos({
  open,
  onOpenChange,
  modelos,
  pedido,
  ctx,
  intencao,
  onIntencao,
  recomendado,
  emUso,
  onEscolher,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelos: readonly ModeloDaCena[];
  pedido: PedidoDeCena;
  ctx: ContextoDaCena;
  intencao: Intencao;
  /** a resposta muda o recomendado e a ordem (e volta ao recomendado) */
  onIntencao: (intencao: Intencao) => void;
  recomendado: { modelo: ModeloDaCena; motivo: string } | null;
  emUso: string | null;
  /** troca o modelo (e o que o conserto muda); a janela fecha */
  onEscolher: (modelo: ModeloDaCena, muda?: Partial<PedidoDeCena>) => void;
}) {
  const { servem, naoServem } = ordenar(
    modelos,
    pedido,
    ctx,
    intencao,
    recomendado?.modelo.id ?? null,
  );
  const contexto: ContextoDaDica =
    pedido.inicio === "texto" ? "cena_sem_imagem" : "cena_com_imagem";
  const tela = TELA_DO_FORMATO[ctx.formato];
  const intencoes = intencoesDaCena(ctx.numero);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[920px] overflow-y-auto sm:p-7">
        <DialogHeader className="space-y-1 pr-8">
          <DialogTitle className="text-[22px]">Modelo da cena {ctx.numero}</DialogTitle>
          <DialogDescription>
            Esta cena: {resumoDaCena(pedido, ctx.formato, ctx.numero)}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[14px] bg-[var(--via-gray-50)] px-3.5 py-3">
          <p className="text-sm font-medium text-[var(--via-text-primary)]" id="linha-intencao">
            O que importa mais nesta cena?
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="linha-intencao">
            {intencoes.map((i) => (
              <ChoiceChip
                key={i.valor}
                selected={intencao === i.valor}
                onClick={() => onIntencao(i.valor)}
                data-testid={`linha-intencao-${i.valor}`}
              >
                {i.rotulo}
              </ChoiceChip>
            ))}
          </div>
        </div>
        <p className="text-sm text-[var(--via-text-muted)]">
          Todos fazem vídeo {tela.palavra} {ctx.formato}.{" "}
          {pedido.inicio === "texto"
            ? "A cena já sai no formato do vídeo."
            : "Quando a cena começa de um quadro ou de uma imagem, ela sai no formato dele: por isso a imagem precisa estar no formato do vídeo."}
        </p>
        <section aria-labelledby="linha-servem" className="space-y-1">
          <h3
            id="linha-servem"
            className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--via-text-muted)]"
          >
            Servem para esta cena{" "}
            <span className="ml-1 tracking-normal text-[var(--via-text-faint)]">
              {servem.length} de {modelos.length}
            </span>
          </h3>
          {servem.length ? (
            <ul>
              {servem.map((m) => {
                // a duração em que ele faz esta cena (a que cabe a fala); escolher leva junto
                const seg = segParaAvaliar(pedido, m);
                return (
                  <LinhaDoModelo
                    key={m.id}
                    modelo={m}
                    seg={seg}
                    contexto={contexto}
                    emUso={m.id === emUso}
                    recomendado={recomendado?.modelo.id === m.id ? recomendado.motivo : null}
                    onEscolher={() => onEscolher(m, seg !== pedido.seg ? { seg } : undefined)}
                  />
                );
              })}
            </ul>
          ) : (
            <p className="py-3 text-sm text-[var(--via-text-muted)]">
              Nenhum modelo serve a esta cena como ela está. Veja abaixo o que mudar.
            </p>
          )}
        </section>
        {naoServem.length ? (
          <section aria-labelledby="linha-nao-servem" className="space-y-1">
            <h3
              id="linha-nao-servem"
              className="text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--via-text-muted)]"
            >
              Não servem a esta cena agora{" "}
              <span className="ml-1 tracking-normal text-[var(--via-text-faint)]">
                {naoServem.length}
              </span>
            </h3>
            <p className="text-sm text-[var(--via-text-muted)]">
              Cada um diz o motivo e o que mudar para poder usar.
            </p>
            <ul>
              {naoServem.map(({ modelo: m, motivo }) => (
                <LinhaDoModelo
                  key={m.id}
                  modelo={m}
                  seg={pedido.seg}
                  contexto={contexto}
                  // o modelo em uso que deixou de servir (ex.: o texto passou do limite) segue marcado
                  emUso={m.id === emUso}
                  recomendado={null}
                  motivo={motivo}
                  onEscolher={() => onEscolher(m, motivo.conserto?.muda)}
                />
              ))}
            </ul>
          </section>
        ) : null}
        <p className="text-sm text-[var(--via-text-muted)]">
          <span className="font-medium text-[var(--via-text-primary)]">Testado por nós:</span>{" "}
          geramos e conferimos em 16/11/2026.{" "}
          <span className="font-medium text-[var(--via-text-primary)]">Segundo o fabricante:</span>{" "}
          vem da documentação oficial e ainda não foi testado por nós.{" "}
          <span className="font-medium text-[var(--via-text-primary)]">
            Sem guia do fabricante:
          </span>{" "}
          a orientação vem do que a API aceita.
        </p>
      </DialogContent>
    </Dialog>
  );
}

function LinhaDoModelo({
  modelo,
  seg,
  contexto,
  emUso,
  recomendado,
  motivo,
  onEscolher,
}: {
  modelo: ModeloDaCena;
  seg: number;
  contexto: ContextoDaDica;
  emUso: boolean;
  /** o motivo, quando este é o recomendado */
  recomendado: string | null;
  motivo?: Impedimento;
  onEscolher: () => void;
}) {
  const { isAdmin } = useIsAdmin();
  const texto = textoDoModelo(modelo.id);
  const dica = texto ? null : dicaDoModelo(modelo.id, { contexto, rotulo: modelo.nome });
  const preco = custoDaCena(modelo, seg);
  const fora = Boolean(motivo);
  const seloEmUso = (
    <span className="inline-flex h-8 items-center gap-1.5 text-sm font-medium text-[var(--via-text-primary)]">
      <Check aria-hidden="true" className="size-4" />
      Em uso
    </span>
  );
  return (
    <li
      className={cn(
        "-mx-3 grid grid-cols-1 gap-3 border-b border-[var(--via-border-soft)] px-3 py-3.5 sm:grid-cols-[1fr_168px]",
        emUso && "rounded-[14px] border-transparent bg-[var(--via-navy-04)]",
      )}
      data-testid={`linha-modelo-${modelo.id.replace(/\//g, "-")}`}
    >
      <div className="min-w-0 space-y-1">
        <p
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-medium text-[var(--via-text-primary)]",
            fora && "opacity-60",
          )}
        >
          <BrandIcon name={modelo.provedor} className="size-4 shrink-0" />
          {modelo.nome}
          {recomendado ? <SeloRecomendado>Recomendado</SeloRecomendado> : null}
          {texto ? <Badge variant="secondary">{PROVA_NA_TELA[texto.prova]}</Badge> : null}
          <span className="text-xs font-normal text-[var(--via-text-faint)]">
            {BRAND_LABEL[modelo.provedor]}
          </span>
        </p>
        {motivo ? (
          <p className="flex items-start gap-1.5 text-sm font-medium text-[var(--via-text-primary)]">
            <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {motivo.motivo}
          </p>
        ) : null}
        {recomendado ? (
          <p className="text-sm font-medium text-[var(--via-text-primary)]">{recomendado}</p>
        ) : null}
        <div
          className={cn("space-y-0.5 text-sm text-[var(--via-text-body)]", fora && "opacity-60")}
        >
          {texto ? (
            <>
              <p>
                <span className="font-medium text-[var(--via-text-primary)]">Serve para:</span>{" "}
                {texto.serve}
              </p>
              <p>
                <span className="font-medium text-[var(--via-text-primary)]">Evite:</span>{" "}
                {texto.evite}
              </p>
            </>
          ) : dica ? (
            <>
              <p>{dica.dica}</p>
              {dica.aviso ? <p className="text-[var(--via-text-muted)]">{dica.aviso}</p> : null}
            </>
          ) : null}
          <p className="text-xs text-[var(--via-text-muted)]">{linhaDeFatos(modelo, "janela")}</p>
        </div>
      </div>
      <div className="flex flex-col items-start gap-1 sm:items-end sm:text-right">
        {fora ? null : (
          <>
            <span className="text-[17px] font-medium text-[var(--via-text-primary)]">
              {preco == null ? "Sem estimativa" : formatCusto(preco)}
            </span>
            <span className="mb-2 text-xs text-[var(--via-text-muted)]">
              {preco == null
                ? `cobrado na sua conta do ${BRAND_LABEL[modelo.provedor]}`
                : `por esta cena de ${seg} s`}
            </span>
          </>
        )}
        {motivo && emUso ? seloEmUso : null}
        {motivo ? (
          motivo.conserto ? (
            <Button type="button" variant="outline" size="sm" onClick={onEscolher}>
              {motivo.conserto.rotulo}
            </Button>
          ) : motivo.codigo === "sem_conexao" ? (
            isAdmin ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openIntegration(modelo.provedor)}
              >
                <BrandIcon name={modelo.provedor} />
                Conectar o {BRAND_LABEL[modelo.provedor]}
              </Button>
            ) : (
              <span className="text-xs text-[var(--via-text-muted)]">
                Peça a um administrador para conectar.
              </span>
            )
          ) : null
        ) : emUso ? (
          seloEmUso
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={onEscolher}>
            Usar este
          </Button>
        )}
      </div>
    </li>
  );
}
