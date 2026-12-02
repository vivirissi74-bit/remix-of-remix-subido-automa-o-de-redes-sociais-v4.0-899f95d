import { Link } from "@tanstack/react-router";
import { differenceInCalendarDays, format } from "date-fns";

import { Panel, PANEL_ITEM, PanelLink } from "@/components/dashboard/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useCustosDaProducao } from "@/hooks/use-custos-da-producao";
import { formatCusto, linhaDaCotacao, useCotacao } from "@/lib/custo-em-real";
import type { CustoDoItem, ItemDeCusto, Periodo } from "@/lib/custos-da-producao";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Produção (19/11/2026, pedido do Samuel): o gasto de hoje, o gasto do mês e o
// custo de cada peça ou vídeo, em real pela cotação do dia. IA inclusa fica
// fora da soma e aparece como "Créditos do Lovable", nunca como R$ 0. Sem
// gasto, a frase do que é fato e o próximo passo, não um zero em destaque.
// A fila (falhou, espera você, rodando) mora no card de baixo, com as ideias.
// ---------------------------------------------------------------------------

const VISIVEIS = 5;

function quando(at: string, agora = new Date()): string {
  const d = new Date(at);
  const dias = differenceInCalendarDays(agora, d);
  return dias === 0 ? "hoje" : dias === 1 ? "ontem" : format(d, "dd/MM");
}

function valorDoItem(custo: CustoDoItem, andando: boolean): { texto: string; dinheiro: boolean } {
  switch (custo.tipo) {
    case "valor":
      return {
        texto: `${andando ? "até agora " : ""}${formatCusto(custo.usd)}${custo.parcial ? " + sem estimativa" : ""}`,
        dinheiro: true,
      };
    case "higgsfield":
      return {
        texto: `${custo.creditos} créditos do Higgsfield${custo.usd > 0 ? ` + ${formatCusto(custo.usd)}` : ""}`,
        dinheiro: custo.usd > 0,
      };
    case "creditos":
      return { texto: "Créditos do Lovable", dinheiro: false };
    case "sem_estimativa":
      return { texto: "Sem estimativa", dinheiro: false };
    case "nada":
      return { texto: andando ? "Começando" : "Sem gasto registrado", dinheiro: false };
  }
}

export function CustosDaProducaoModule() {
  const cotacao = useCotacao();
  const query = useCustosDaProducao();
  const data = query.data;

  return (
    <Panel
      label="Produção"
      testId="producao"
      footer={
        <>
          <PanelLink to="/videos">Vídeos</PanelLink>
          <PanelLink to="/biblioteca">Peças</PanelLink>
        </>
      }
    >
      {query.isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <span className="sr-only" role="status">
            Carregando o gasto da produção
          </span>
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-24 rounded-[var(--via-radius-md)]" />
            <Skeleton className="h-24 rounded-[var(--via-radius-md)]" />
          </div>
          <Skeleton className="h-32 w-full rounded-[var(--via-radius-md)]" />
        </div>
      ) : query.isError || !data ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          Não deu para ler o gasto agora.{" "}
          <button
            type="button"
            className="font-medium text-[var(--via-text-primary)] underline underline-offset-4"
            onClick={() => void query.refetch()}
          >
            Tentar de novo
          </button>
        </p>
      ) : !data.itens.length && data.mes.usd <= 0 ? (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="producao-vazia">
          Nada produzido neste mês ainda. O custo de cada peça e vídeo aparece aqui.{" "}
          <Link
            to="/criar"
            className="font-medium text-[var(--via-text-primary)] underline underline-offset-4"
          >
            Criar conteúdo
          </Link>
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2" data-testid="producao-totais">
            <Total rotulo="Gasto hoje" periodo={data.hoje} hoje />
            <Total rotulo="Gasto no mês" periodo={data.mes} />
          </div>
          <div>
            <p className="via-eyebrow border-b border-[var(--via-border-soft)] pb-2">
              Custo por conteúdo
            </p>
            {data.itens.length ? (
              <ul data-testid="producao-itens">
                {data.itens.slice(0, VISIVEIS).map((item) => (
                  <Linha key={`${item.tipo}-${item.id}`} item={item} />
                ))}
              </ul>
            ) : (
              <p className="pt-2 text-sm text-[var(--via-text-muted)]">
                Nenhuma peça ou vídeo novo neste mês; o gasto vem de edições de vídeo.
              </p>
            )}
          </div>
          <p className="text-xs text-[var(--via-text-muted)]" data-testid="producao-cotacao">
            {linhaDaCotacao(cotacao)}
            {data.incluso ? " · IA inclusa usa os créditos de IA do Lovable, fora da soma" : ""}
            {data.parcial ? " · parte do gasto ficou sem estimativa" : ""}
            {" · conta o texto pela chave e os vídeos; imagem paga e voz ainda não entram"}
          </p>
        </div>
      )}
    </Panel>
  );
}

function Total({
  rotulo,
  periodo,
  hoje = false,
}: {
  rotulo: string;
  periodo: Periodo;
  hoje?: boolean;
}) {
  const conteudos = `${periodo.conteudos} ${periodo.conteudos === 1 ? "conteúdo" : "conteúdos"}`;
  const media =
    !hoje && periodo.usd > 0 && periodo.conteudos > 0 ? periodo.usd / periodo.conteudos : 0;
  // o que houve além do valor (fora da soma), dito no detalhe
  const extras = [
    periodo.usd > 0 && periodo.creditosHiggsfield > 0
      ? `+ ${periodo.creditosHiggsfield} créditos do Higgsfield`
      : null,
    periodo.usd > 0 && periodo.semEstimativa ? "+ parte sem estimativa" : null,
  ].filter(Boolean);
  // sem valor em dinheiro: o que é fato, não um zero em destaque
  const semValor =
    periodo.creditosHiggsfield > 0
      ? `${periodo.creditosHiggsfield} créditos do Higgsfield`
      : periodo.semEstimativa
        ? "Sem estimativa"
        : periodo.incluso
          ? "Só créditos do Lovable"
          : periodo.conteudos === 0
            ? hoje
              ? "Nada criado hoje"
              : "Nada criado neste mês"
            : "Sem gasto registrado";
  return (
    <div className={cn(PANEL_ITEM, "min-w-0")}>
      <p className="text-sm text-[var(--via-text-muted)]">{rotulo}</p>
      {periodo.usd > 0 ? (
        <p className="mt-0.5 text-2xl font-medium tracking-[-0.02em] text-[var(--via-text-primary)] tabular-nums">
          {formatCusto(periodo.usd)}
        </p>
      ) : (
        <p className="mt-1.5 text-sm font-medium text-[var(--via-text-primary)]">{semValor}</p>
      )}
      {periodo.conteudos === 0 ? (
        <Link
          to="/criar"
          className="mt-0.5 inline-flex text-xs font-medium text-[var(--via-text-primary)] underline underline-offset-4"
        >
          Criar conteúdo
        </Link>
      ) : (
        <p className="mt-0.5 text-xs text-[var(--via-text-muted)]">
          {conteudos}
          {media > 0 ? ` · média ${formatCusto(media)}` : ""}
          {extras.length ? ` ${extras.join(" ")}` : ""}
        </p>
      )}
    </div>
  );
}

function Linha({ item }: { item: ItemDeCusto }) {
  const valor = valorDoItem(item.custo, item.andando);
  const titulo = (
    <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
      {item.titulo}
    </span>
  );
  return (
    <li className="flex items-center gap-3 border-b border-[var(--via-border-soft)] py-2">
      <span className="min-w-0 flex-1">
        {item.tipo === "peca" ? (
          <Link
            to="/criar/$jobId"
            params={{ jobId: item.id }}
            className="block rounded-[6px] hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
          >
            {titulo}
          </Link>
        ) : (
          <Link
            to="/videos/$jobId"
            params={{ jobId: item.id }}
            className="block rounded-[6px] hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
          >
            {titulo}
          </Link>
        )}
        <span className="block truncate text-xs text-[var(--via-text-muted)]">
          {item.tipo === "peca" ? "Peça" : "Vídeo"} · {quando(item.created_at)}
          {item.andando ? " · em andamento" : ""}
        </span>
      </span>
      <span
        className={cn(
          "max-w-[45%] shrink-0 text-right tabular-nums",
          valor.dinheiro
            ? "text-sm font-semibold text-[var(--via-text-primary)]"
            : "text-xs text-[var(--via-text-muted)]",
        )}
      >
        {valor.texto}
      </span>
    </li>
  );
}
