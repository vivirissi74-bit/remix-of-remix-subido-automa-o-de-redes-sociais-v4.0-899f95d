import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Kpi, KpiRow } from "@/components/patterns/Metricas";
import { Button } from "@/components/ui/button";
import {
  bestPostInsight,
  cadence,
  pendingReasons,
  periodPhrase,
  blockLabel,
  consistency,
  DAY_NAMES,
  DAY_SHORT,
  dayMonth,
  fmt1,
  fmtPace,
  fmtPct1,
  fmtX,
  formats,
  funil,
  growth,
  growthAxisStart,
  growthPending,
  growthSemHistorico,
  growthUnlock,
  growthYRange,
  HEAT_BLOCKS,
  HEAT_DAYS,
  impressoesPorDia,
  kpiDosSeguidores,
  marketBlockReason,
  marketBlockShort,
  comparableRange,
  marketPosition,
  postDayLift,
  proximoSemPublico,
  quality,
  reachMultiple,
  semImpressoesNoPerfil,
  textoDoFunil,
  timing,
  type Funil,
  type Growth,
  type PublicoDoFunil,
  engajamentoDaConta,
  funilDaConta,
  rotuloDaUnidade,
  seriePorDia,
  textoDoFunilDaConta,
  UNIDADE_ALCANCE_INSTAGRAM,
  UNIDADE_IMPRESSOES,
  UNIDADE_VISUALIZACOES_TIKTOK,
  type MarketInput,
  type SeriePorDia,
  type TextoDoFunil,
  type UnidadeDaSerie,
} from "@/lib/desempenho-insights";
import type { LeituraDaConta } from "@/lib/insights-da-conta";
import type { EscopoDosNumeros } from "@/lib/desempenho-contas";
import { cn } from "@/lib/utils";
import {
  daysAgo,
  formatNumber,
  isoDate,
  PERFIL_MAX_DIAS,
  type BestTimeSlot,
  type DailyPoint,
  type FollowerPoint,
  type ZernioPost,
} from "@/lib/zernio-analytics";

// ---------------------------------------------------------------------------
// Desempenho como BI (versão 1 aprovada pelo Samuel em 04/11): cada card é
// uma conclusão — a frase que diz o que o número significa, o gráfico que a
// prova e o contexto (mercado, período anterior, projeção). Cada card decide
// pelo dado que ele usa (sem trava comum a todos): sem dado suficiente, fica a
// pergunta e o que falta. Cores validadas com a skill dataviz: série
// --via-data-1, contexto --via-data-context, perda coral, mapa num tom só.
// ---------------------------------------------------------------------------

const MONTH = (d: Date) =>
  d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "");

/**
 * Pé dos cards por publicação no perfil do LinkedIn com os posts lidos pelo Treg: a
 * medida é a soma das interações, porque o LinkedIn não informa o alcance de cada post.
 */
export const ESCOPO_POR_INTERACOES =
  "Por interações (curtidas, comentários e compartilhamentos): o LinkedIn não informa o alcance de cada post.";

/** "1.234 seguidores" · "1 seguidor" */
const followersLabel = (v: number) =>
  `${formatNumber(v, "full")} ${v === 1 ? "seguidor" : "seguidores"}`;

function Card({
  eyebrow,
  title,
  sub,
  foot,
  escopo,
  className,
  children,
  label,
}: {
  eyebrow: string;
  title: ReactNode;
  sub?: ReactNode;
  foot?: ReactNode;
  /** de onde vem o número do card, quando a tela mistura origens (EscopoDosNumeros) */
  escopo?: string;
  className?: string;
  children?: ReactNode;
  label: string;
}) {
  return (
    <section aria-label={label} className={cn("via-tile flex min-w-0 flex-col", className)}>
      <p className="via-eyebrow">{eyebrow}</p>
      <p className="mt-2 text-lg font-medium leading-snug tracking-[-0.015em] text-[var(--via-text-primary)]">
        {title}
      </p>
      {sub ? (
        <p className="mt-1.5 text-[0.8125rem] leading-snug text-[var(--via-text-muted)]">{sub}</p>
      ) : null}
      {children ? <div className="mt-4">{children}</div> : null}
      <CardFoot foot={foot} escopo={escopo} />
    </section>
  );
}

/** Pé do card: a conclusão de apoio, o próximo passo (se houver) e de onde vem o número. */
function CardFoot({
  foot,
  action,
  escopo,
}: {
  foot?: ReactNode;
  action?: ReactNode;
  escopo?: string;
}) {
  if (!foot && !action && !escopo) return null;
  return (
    <div className="mt-auto space-y-1 pt-4 text-[0.8125rem] text-[var(--via-text-soft)]">
      {foot ? <p>{foot}</p> : null}
      {action ? <div className="py-1.5">{action}</div> : null}
      {escopo ? <p data-escopo="">{escopo}</p> : null}
    </div>
  );
}

/** Barra horizontal com valor na ponta: uma linha de ranking. */
function BarRow({
  name,
  value,
  width,
  strong,
}: {
  name: string;
  value: string;
  width: number;
  strong?: boolean;
}) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)_64px] items-center gap-2.5 text-[0.8125rem]">
      <span
        className={
          strong ? "font-medium text-[var(--via-text-primary)]" : "text-[var(--via-text-body)]"
        }
      >
        {name}
      </span>
      <span className="h-3">
        <span
          className="block h-3 rounded-r-[4px]"
          style={{
            width: `${Math.max(1.5, Math.min(100, width))}%`,
            minWidth: 4,
            background: strong ? "var(--via-data-1)" : "var(--via-data-context)",
          }}
        />
      </span>
      <span className="text-right tabular-nums text-[var(--via-text-body)]">{value}</span>
    </div>
  );
}

function Legend({ items }: { items: Array<{ swatch: ReactNode; text: string }> }) {
  return (
    <div className="mt-2 flex flex-wrap gap-4 text-[0.8125rem] text-[var(--via-text-muted)]">
      {items.map((item) => (
        <span key={item.text} className="inline-flex items-center gap-1.5">
          {item.swatch}
          {item.text}
        </span>
      ))}
    </div>
  );
}

const line = (color: string, dashed = false) => (
  <span
    aria-hidden="true"
    className="inline-block h-0.5 w-3.5 rounded"
    style={{
      background: dashed
        ? `repeating-linear-gradient(90deg, ${color} 0 3px, transparent 3px 8px)`
        : color,
    }}
  />
);
const square = (color: string, ring = false) => (
  <span
    aria-hidden="true"
    className="inline-block size-2.5 rounded-[3px]"
    style={{
      background: ring ? "var(--via-surface)" : color,
      boxShadow: ring ? `inset 0 0 0 2px ${color}` : undefined,
    }}
  />
);
/** Anel: a leitura única do gráfico de crescimento (o círculo cheio é dia com publicação). */
const ring = (color: string) => (
  <span
    aria-hidden="true"
    className="inline-block size-2.5 rounded-full"
    style={{ background: "var(--via-surface)", border: `2px solid ${color}` }}
  />
);

// ── Gráfico de crescimento ──────────────────────────────────────────────────

function GrowthChart({
  g: fullGrowth,
  postDays: allPostDays,
  bestDay: fullBestDay,
  gainedByIndex: allGained,
  lostByIndex: allLost,
  now,
}: {
  g: Growth;
  postDays: Set<number>;
  bestDay: number | null;
  gainedByIndex: Array<number | null>;
  lostByIndex: Array<number | null>;
  now: Date;
}) {
  const [hover, setHover] = useState<number | null>(null);
  // começa na primeira leitura, cobrindo ao menos 7 dias (com ou sem base). O corte nunca
  // passa da 1ª leitura, então nenhum valor da série, post ou movimento fica de fora.
  const skip = growthAxisStart(fullGrowth.series);
  const g = {
    ...fullGrowth,
    series: fullGrowth.series.slice(skip),
    previousSeries: fullGrowth.previousSeries.slice(skip),
  };
  const postDays = new Set([...allPostDays].filter((i) => i >= skip).map((i) => i - skip));
  const bestDay = fullBestDay !== null && fullBestDay >= skip ? fullBestDay - skip : null;
  const gainedByIndex = allGained.slice(skip);
  const lostByIndex = allLost.slice(skip);
  const n = g.series.length;
  const ext = g.milestoneDate ? Math.round(n / 3) : 0;
  const perDay = g.net / Math.max(g.days, 1);
  const projEnd = g.total + perDay * ext;
  const values = [...g.series, ...g.previousSeries, projEnd].filter((v): v is number => v !== null);
  const { lo, hi, step } = growthYRange(values);
  const W = 720;
  const L = 48;
  const R = 712;
  const T = 24;
  const B = 216;
  const X = (i: number) => L + (i * (R - L)) / Math.max(n - 1 + ext, 1);
  const half = (R - L) / Math.max(n - 1 + ext, 1) / 2;
  const Y = (v: number) => B - ((v - lo) / (hi - lo || 1)) * (B - T);
  const path = (vals: Array<number | null>) => {
    let d = "";
    vals.forEach((v, i) => {
      if (v === null) return;
      d += `${d ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)} `;
    });
    return d.trim();
  };
  const cur = path(g.series);
  // dias com valor (sem base, só os dias com leitura): a área fecha na última leitura
  const filled = g.series.flatMap((v, i) => (v === null ? [] : [i]));
  const firstIdx = filled[0] ?? 0;
  const lastIdx = filled.at(-1) ?? n - 1;
  const area =
    filled.length >= 2
      ? `${cur} L${X(lastIdx).toFixed(1)} ${B} L${X(firstIdx).toFixed(1)} ${B} Z`
      : "";
  // uma leitura só: o path de um ponto não desenha nada, então o ponto vai à parte
  const single = filled.length === 1 ? filled[0] : null;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 0.5; v += step) ticks.push(v);
  const dateOf = (i: number) => daysAgo(n - 1 - i, now);
  const anchorAt = (x: number) => (x / W > 0.78 ? "end" : x / W < 0.22 ? "start" : "middle");
  const tip =
    hover !== null && g.series[hover] !== null
      ? {
          left: `${((X(hover) / W) * 100).toFixed(1)}%`,
          // perto das bordas a dica abre para dentro do card
          shift: X(hover) / W > 0.78 ? "-100%" : X(hover) / W < 0.22 ? "0%" : "-50%",
          date: `${MONTH(dateOf(hover))}${postDays.has(hover) ? " · dia com post" : ""}`,
          total: followersLabel(g.series[hover] as number),
          moves:
            gainedByIndex[hover] !== null
              ? `+${gainedByIndex[hover]} entraram · −${lostByIndex[hover] ?? 0} saíram`
              : null,
        }
      : null;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} 250`}
        role="img"
        aria-label={
          g.conclusive
            ? // o eixo pode cobrir mais dias que a leitura (mínimo de 7): fala da janela lida
              `Seguidores por dia ${g.quando}${g.previousSeries.length ? ", com o período anterior em cinza" : ""}${g.milestoneDate ? " e a projeção pontilhada" : ""}`
            : `Seguidores desde ${dayMonth(g.since)}: ${filled
                .map((i) => `${MONTH(dateOf(i))}, ${formatNumber(g.series[i], "full")}`)
                .join("; ")}`
        }
        className="block h-auto w-full"
      >
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={L}
              x2={R}
              y1={Y(v)}
              y2={Y(v)}
              stroke={v === lo ? "var(--via-data-axis)" : "var(--via-data-grid)"}
            />
            <text x={L - 8} y={Y(v) + 4} textAnchor="end" fontSize="12" fill="var(--via-text-soft)">
              {formatNumber(v, "full")}
            </text>
          </g>
        ))}
        {g.previousSeries.length ? (
          <path
            d={path(g.previousSeries)}
            fill="none"
            stroke="var(--via-data-context)"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ) : null}
        <path d={area} fill="var(--via-data-1)" fillOpacity={0.1} />
        <path
          d={cur}
          fill="none"
          stroke="var(--via-data-1)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {g.milestoneDate ? (
          <>
            <path
              d={`M${X(n - 1).toFixed(1)} ${Y(g.total).toFixed(1)} L${X(n - 1 + ext).toFixed(1)} ${Y(projEnd).toFixed(1)}`}
              stroke="var(--via-data-1)"
              strokeWidth={2}
              strokeDasharray="3 5"
              strokeLinecap="round"
            />
            <text x={R - 6} y={T + 8} textAnchor="end" fontSize="12" fill="var(--via-text-muted)">
              {formatNumber(g.milestone, "full")} em {MONTH(g.milestoneDate)} →
            </text>
          </>
        ) : null}
        {[...postDays].map((i) =>
          // o dia da leitura única é desenhado com ela, logo abaixo
          g.series[i] === null || i === single ? null : (
            <circle
              key={i}
              cx={X(i)}
              cy={Y(g.series[i] as number)}
              r={i === bestDay ? 6 : 4.5}
              fill="var(--via-data-1)"
              stroke="var(--via-surface)"
              strokeWidth={2}
            />
          ),
        )}
        {single !== null ? (
          // a leitura única é um anel (o círculo cheio é o dia com publicação, como na
          // legenda); se ela caiu num dia com post, o ponto do post fica dentro do anel
          <>
            <circle
              cx={X(single)}
              cy={Y(g.series[single] as number)}
              r={postDays.has(single) ? 8 : 6}
              fill="var(--via-surface)"
              stroke="var(--via-data-1)"
              strokeWidth={2.5}
            />
            {postDays.has(single) ? (
              <circle
                cx={X(single)}
                cy={Y(g.series[single] as number)}
                r={3.5}
                fill="var(--via-data-1)"
              />
            ) : null}
            <text
              x={X(single)}
              y={Y(g.series[single] as number) - (postDays.has(single) ? 16 : 14)}
              textAnchor={anchorAt(X(single))}
              fontSize="13"
              fontWeight={500}
              fill="var(--via-text-primary)"
            >
              {formatNumber(g.series[single], "full")}
            </text>
          </>
        ) : null}
        {bestDay !== null &&
        bestDay !== single &&
        g.series[bestDay] !== null &&
        gainedByIndex[bestDay] !== null ? (
          <text
            x={X(bestDay)}
            y={Y(g.series[bestDay] as number) - 14}
            textAnchor="middle"
            fontSize="12"
            fill="var(--via-text-body)"
          >
            +{gainedByIndex[bestDay]} em {MONTH(dateOf(bestDay))}
          </text>
        ) : null}
        {hover !== null ? (
          <line x1={X(hover)} x2={X(hover)} y1={T} y2={B} stroke="var(--via-navy-25)" />
        ) : null}
        <text x={L} y={238} fontSize="12" fill="var(--via-text-soft)">
          {MONTH(dateOf(0))}
        </text>
        <text x={X(n - 1)} y={238} textAnchor="end" fontSize="12" fill="var(--via-text-soft)">
          hoje
        </text>
      </svg>
      {/* camada de hover: uma faixa por dia, sobre a área do gráfico */}
      <div
        className="absolute flex"
        style={{
          left: `${((X(0) - half) / W) * 100}%`,
          width: `${((X(n - 1) - X(0) + 2 * half) / W) * 100}%`,
          top: 0,
          bottom: "14%",
        }}
        onMouseLeave={() => setHover(null)}
      >
        {g.series.map((_, i) => (
          <span key={i} className="h-full flex-1" onMouseEnter={() => setHover(i)} />
        ))}
      </div>
      {tip ? (
        <div
          className="pointer-events-none absolute top-1 whitespace-nowrap rounded-[12px] border border-[var(--via-border-soft)] bg-[var(--via-surface)] px-3 py-2 text-[0.8125rem] shadow-[var(--via-shadow-md)]"
          style={{ left: tip.left, transform: `translateX(${tip.shift})` }}
        >
          <div className="text-[var(--via-text-soft)]">{tip.date}</div>
          <div className="font-medium text-[var(--via-text-primary)]">{tip.total}</div>
          {tip.moves ? <div className="text-[var(--via-text-muted)]">{tip.moves}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

// ── Um número por dia: impressões do perfil do LinkedIn, contas alcançadas do ──
// ── Instagram, visualizações do TikTok ──────────────────────────────────────

const interacoesDe = (v: number) =>
  v === 0
    ? "nenhuma interação"
    : `${formatNumber(v, "full")} ${v === 1 ? "interação" : "interações"}`;

/**
 * Uma série só (impressões, contas alcançadas ou visualizações), eixo a partir do zero.
 * O dia que a rede não informou é lacuna: a linha quebra ali, nunca desce a um 0
 * inventado; dia isolado vira ponto. O maior dia leva o rótulo; as interações do dia
 * (quando vêm) ficam na dica, não num 2º eixo.
 */
function SeriePorDiaChart({
  imp,
  postDates,
  unidade,
  descricao,
}: {
  imp: SeriePorDia;
  postDates: Set<string>;
  unidade: UnidadeDaSerie;
  /** começo do texto para leitor de tela: "Impressões por dia do perfil inteiro" */
  descricao: string;
}) {
  const impressoesDe = (v: number) => rotuloDaUnidade(v, unidade);
  const [hover, setHover] = useState<number | null>(null);
  const n = imp.serie.length;
  const values = imp.serie.filter((v): v is number => v !== null);
  // contagem por dia: o eixo começa no zero
  const { hi, step } = growthYRange([0, ...values]);
  const W = 960;
  const H = 224;
  const L = 52;
  const R = 948;
  const T = 30;
  const B = 188;
  const X = (i: number) => L + (i * (R - L)) / Math.max(n - 1, 1);
  const half = (R - L) / Math.max(n - 1, 1) / 2;
  const Y = (v: number) => B - (v / (hi || 1)) * (B - T);
  // trechos de dias seguidos com número: a lacuna quebra a linha
  const trechos: number[][] = [];
  imp.serie.forEach((v, i) => {
    if (v === null) return;
    const atual = trechos.at(-1);
    if (atual && atual.at(-1) === i - 1) atual.push(i);
    else trechos.push([i]);
  });
  const linha = (idx: number[]) =>
    idx
      .map((i, k) => `${k ? "L" : "M"}${X(i).toFixed(1)} ${Y(imp.serie[i] as number).toFixed(1)}`)
      .join(" ");
  const ticks: number[] = [];
  for (let v = 0; v <= hi + 0.5; v += step) ticks.push(v);
  const dateOf = (i: number) => new Date(`${imp.datas[i]}T12:00:00`);
  const anchorAt = (x: number) => (x / W > 0.85 ? "end" : x / W < 0.15 ? "start" : "middle");
  // o maior dia leva ponto e rótulo só quando é um só (no empate, nenhum se destaca)
  const pico = imp.maior?.indice ?? null;
  const lacunas = n - imp.diasComNumero;
  const tip =
    hover !== null
      ? {
          left: `${((X(hover) / W) * 100).toFixed(1)}%`,
          // perto das bordas a dica abre para dentro do card
          shift: X(hover) / W > 0.78 ? "-100%" : X(hover) / W < 0.22 ? "0%" : "-50%",
          date: `${MONTH(dateOf(hover))}${
            postDates.has(imp.datas[hover])
              ? unidade === UNIDADE_IMPRESSOES
                ? " · dia com publicação feita por aqui"
                : " · dia com publicação"
              : ""
          }`,
          total:
            imp.serie[hover] !== null
              ? impressoesDe(imp.serie[hover] as number)
              : `O ${unidade.rede} não informou este dia`,
          inter:
            imp.interacoes[hover] !== null ? interacoesDe(imp.interacoes[hover] as number) : null,
        }
      : null;
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${descricao}, de ${MONTH(dateOf(0))} a hoje: ${impressoesDe(imp.total)} somando os dias${imp.maior ? `; o maior dia foi ${MONTH(dateOf(imp.maior.indice))}, com ${impressoesDe(imp.maior.valor)}` : ""}${lacunas > 0 ? `; ${lacunas} ${lacunas === 1 ? "dia" : "dias"} sem número` : ""}.`}
        className="block h-auto w-full"
      >
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={L}
              x2={R}
              y1={Y(v)}
              y2={Y(v)}
              stroke={v === 0 ? "var(--via-data-axis)" : "var(--via-data-grid)"}
            />
            <text x={L - 8} y={Y(v) + 4} textAnchor="end" fontSize="13" fill="var(--via-text-soft)">
              {formatNumber(v, "full")}
            </text>
          </g>
        ))}
        {trechos.map((idx) =>
          idx.length >= 2 ? (
            <g key={idx[0]}>
              <path
                d={`${linha(idx)} L${X(idx.at(-1) as number).toFixed(1)} ${B} L${X(idx[0]).toFixed(1)} ${B} Z`}
                fill="var(--via-data-1)"
                fillOpacity={0.1}
              />
              <path
                d={linha(idx)}
                fill="none"
                stroke="var(--via-data-1)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          ) : idx[0] === pico ? null : (
            // dia isolado entre lacunas: um ponto, senão ele some
            <circle
              key={idx[0]}
              cx={X(idx[0])}
              cy={Y(imp.serie[idx[0]] as number)}
              r={4}
              fill="var(--via-data-1)"
              stroke="var(--via-surface)"
              strokeWidth={2}
            />
          ),
        )}
        {hover !== null ? (
          <line x1={X(hover)} x2={X(hover)} y1={T} y2={B} stroke="var(--via-navy-25)" />
        ) : null}
        {hover !== null && imp.serie[hover] !== null && hover !== pico ? (
          <circle
            cx={X(hover)}
            cy={Y(imp.serie[hover] as number)}
            r={4.5}
            fill="var(--via-data-1)"
            stroke="var(--via-surface)"
            strokeWidth={2}
          />
        ) : null}
        {imp.maior ? (
          <>
            <circle
              cx={X(imp.maior.indice)}
              cy={Y(imp.maior.valor)}
              r={5.5}
              fill="var(--via-data-1)"
              stroke="var(--via-surface)"
              strokeWidth={2}
            />
            <text
              x={X(imp.maior.indice)}
              y={Y(imp.maior.valor) - 13}
              textAnchor={anchorAt(X(imp.maior.indice))}
              fontSize="13"
              fontWeight={500}
              fill="var(--via-text-primary)"
            >
              {formatNumber(imp.maior.valor, "full")} em {MONTH(dateOf(imp.maior.indice))}
            </text>
          </>
        ) : null}
        <text x={L} y={H - 8} fontSize="13" fill="var(--via-text-soft)">
          {MONTH(dateOf(0))}
        </text>
        <text x={R} y={H - 8} textAnchor="end" fontSize="13" fill="var(--via-text-soft)">
          hoje
        </text>
      </svg>
      {/* camada de hover: uma faixa por dia, sobre a área do gráfico */}
      <div
        className="absolute flex"
        style={{
          left: `${((X(0) - half) / W) * 100}%`,
          width: `${((X(n - 1) - X(0) + 2 * half) / W) * 100}%`,
          top: 0,
          bottom: `${(((H - B) / H) * 100).toFixed(1)}%`,
        }}
        onMouseLeave={() => setHover(null)}
      >
        {imp.serie.map((_, i) => (
          <span key={i} className="h-full flex-1" onMouseEnter={() => setHover(i)} />
        ))}
      </div>
      {tip ? (
        <div
          className="pointer-events-none absolute top-1 whitespace-nowrap rounded-[12px] border border-[var(--via-border-soft)] bg-[var(--via-surface)] px-3 py-2 text-[0.8125rem] shadow-[var(--via-shadow-md)]"
          style={{ left: tip.left, transform: `translateX(${tip.shift})` }}
        >
          <div className="text-[var(--via-text-soft)]">{tip.date}</div>
          <div className="font-medium text-[var(--via-text-primary)]">{tip.total}</div>
          {tip.inter ? <div className="text-[var(--via-text-muted)]">{tip.inter}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Funil de qualquer rede: público → interações já, do diário do período; a etapa dos
 * seguidores na mesma janela real da contagem dos dois lados. A 3ª barra só com a
 * conversão pronta e a janela do período inteiro; senão, uma linha com o fato e a janela
 * (com "ainda cedo para afirmar" quando falta base). Textos em textoDoFunil.
 */
function FunilCard({
  f,
  days,
  publico,
  escopo,
  texto,
}: {
  f: Funil;
  days: number;
  publico: PublicoDoFunil;
  escopo?: string;
  /** as frases do funil da conta (textoDoFunilDaConta); senão, as das publicações */
  texto?: TextoDoFunil;
}) {
  const t = texto ?? textoDoFunil(f, days, publico);
  const impressoes = publico === "impressoes";
  return (
    <Card
      label={impressoes ? "Das impressões ao seguidor" : "Do alcance ao seguidor"}
      eyebrow="Funil"
      title={t.titulo}
      sub={t.sub}
      foot={t.pe ?? undefined}
      escopo={escopo}
    >
      <div className="space-y-3.5">
        <BarRow
          name={impressoes ? "Impressões" : "Alcançados"}
          value={formatNumber(f.publico)}
          width={100}
        />
        <BarRow name="Interagiram" value={fmtPct1(f.taxa)} width={f.taxa * 100} strong />
        {t.seguiram !== null ? (
          <BarRow name="Seguiram" value={t.seguiram.texto} width={t.seguiram.fracao * 100} />
        ) : null}
        {t.nota ? (
          <p className="text-[0.8125rem] leading-snug text-[var(--via-text-muted)]">{t.nota}</p>
        ) : null}
      </div>
    </Card>
  );
}

/** O próximo passo de um card por publicação vazio, quando publicar é o que falta. */
function CriarPublicacao() {
  return (
    <Button asChild variant="outline" size="sm" className="-ml-1">
      <Link to="/criar">
        Criar uma publicação
        <ArrowRight aria-hidden="true" />
      </Link>
    </Button>
  );
}

/** Duas frases num sub só (a que faltar some). */
const juntar = (...partes: Array<string | null>) => partes.filter(Boolean).join(" ") || undefined;

/**
 * Quando a série da conta cobre menos que o período escolhido: a rede lê até 90 dias
 * (89 no TikTok) por vez, e o Instagram de algumas contas só os últimos 30.
 */
function recorteDaConta(
  days: number,
  dias: number,
  encurtado: boolean,
  rede: string,
): string | null {
  if (encurtado) return `O ${rede} informa só os últimos ${dias} dias desta conta.`;
  if (days <= dias) return null;
  return days >= 365
    ? `No último ano, o gráfico mostra os ${dias} dias mais recentes: o ${rede} informa até ${dias} dias por vez.`
    : `O ${rede} informa até ${dias} dias por vez: o gráfico mostra os mais recentes.`;
}

// ── O bento ─────────────────────────────────────────────────────────────────

export interface InsightsBentoProps {
  posts: ZernioPost[];
  /** seguidores somados por dia, cobrindo o período atual e o anterior */
  followers: FollowerPoint[];
  daily: DailyPoint[];
  bestTime: BestTimeSlot[];
  market: MarketInput | null;
  days: number;
  /** o que mostrar no card Mercado quando ainda não dá para comparar */
  marketEmpty?: ReactNode;
  /** ação de gerenciar concorrentes, no pé do card Mercado */
  marketAction?: ReactNode;
  /** seguidores só das contas do Instagram: a base da comparação com os concorrentes */
  marketFollowers?: FollowerPoint[];
  /** quem pode atualizar os concorrentes (admin): muda o "Próximo" do card Mercado */
  podeAtualizar?: boolean;
  /**
   * Diário do perfil do LinkedIn inteiro, em impressões: os cards do diário dizem isso.
   */
  escopo?: EscopoDosNumeros | null;
  /** a rede não informa alcance (Bluesky, Reddit): os cards por publicação dizem isso */
  redeSemAlcance?: boolean;
  /**
   * Perfil do LinkedIn com os posts lidos pelo Treg (sem alcance por post): o "alcance"
   * das publicações é a soma das interações (publicacoesPorInteracoes), e o melhor post e
   * o formato dizem isso.
   */
  porInteracoes?: boolean;
  /**
   * Os números da conta escolhida (lib/insights-da-conta.ts): contas alcançadas do
   * Instagram, visualizações do TikTok, pessoas alcançadas do perfil do LinkedIn. null
   * (não veio, falhou ou a rede não tem): os cards ficam com os números das publicações.
   */
  conta?: LeituraDaConta | null;
  onOpenPost: (post: ZernioPost) => void;
  now?: Date;
}

export function InsightsBento({
  posts,
  followers,
  daily,
  bestTime,
  market,
  days,
  marketEmpty,
  marketAction,
  marketFollowers,
  podeAtualizar = false,
  escopo = null,
  redeSemAlcance = false,
  porInteracoes = false,
  conta = null,
  onOpenPost,
  now: nowProp,
}: InsightsBentoProps) {
  const now = useMemo(() => nowProp ?? new Date(), [nowProp]);
  // O perfil do LinkedIn inteiro é lido nos 90 dias mais recentes: no "1 ano", as
  // impressões por dia, o total e o funil falam desses 90 dias.
  const diasDoDiario = escopo ? Math.min(days, PERFIL_MAX_DIAS) : days;
  // o que o diário mede como público: impressões no perfil do LinkedIn inteiro
  const publico: PublicoDoFunil = escopo ? "impressoes" : "alcance";
  // Sem trava comum (regra do Samuel, 23/11): cada card decide pela cobertura do dado
  // que ele usa, e o vazio diz o motivo real dele.
  const insight = useMemo(() => {
    const g = growth(followers, days, now);
    const lift = postDayLift(followers, posts, days, now);
    // seguidores de hoje mesmo sem 3 dias de contagem (o LinkedIn chega com 1)
    const reach = reachMultiple(daily, g?.total ?? followers.at(-1)?.followers ?? null, days, now);
    const mk = marketPosition(posts, marketFollowers ?? followers, market, days);
    // público e interações do período já; os seguidores, na janela da contagem deles
    const fn = funil(daily, followers, diasDoDiario, now, publico);
    // o KPI ao lado mostra o total: o card de impressões não o repete
    const imp = escopo
      ? impressoesPorDia(daily, diasDoDiario, now, Boolean(reach && reach.reach > 0))
      : null;
    const fm = formats(posts);
    const tm = timing(bestTime, posts);
    const ql = quality(daily, diasDoDiario, now);
    const bp = bestPostInsight(posts, followers, now);
    const cs = consistency(followers, posts, days, now);
    // os números da conta (Instagram, TikTok): a série por dia e o funil da conta
    const ig = conta?.rede === "instagram" && (conta.alcance ?? 0) > 0 ? conta : null;
    const tt = conta?.rede === "tiktok" && conta.estado === "ok" ? conta : null;
    const serieConta = ig
      ? seriePorDia(ig.alcancePorDia, ig.dias, UNIDADE_ALCANCE_INSTAGRAM, now, true)
      : tt
        ? seriePorDia(
            tt.visualizacoesPorDia,
            tt.dias,
            UNIDADE_VISUALIZACOES_TIKTOK,
            now,
            (tt.visualizacoes ?? 0) > 0,
          )
        : null;
    const fnConta = ig ? funilDaConta(ig, daily, followers, ig.dias, now) : null;
    // sem concorrentes lidos, o engajamento por seguidor da própria conta
    const proprio = market?.summary ? null : engajamentoDaConta(posts, followers);
    return {
      g,
      lift,
      reach,
      mk,
      fn,
      imp,
      fm,
      tm,
      ql,
      bp,
      cs,
      ig,
      tt,
      serieConta,
      fnConta,
      proprio,
    };
  }, [
    conta,
    followers,
    marketFollowers,
    posts,
    daily,
    bestTime,
    market,
    days,
    diasDoDiario,
    escopo,
    publico,
    now,
  ]);
  const ritmo = cadence(posts, market, days);
  const { g, lift, reach, mk, fn, imp, fm, tm, ql, bp, cs, ig, tt, serieConta, fnConta, proprio } =
    insight;
  // pessoas alcançadas do perfil do LinkedIn no período (só no total, não por dia)
  const alcanceLinkedin =
    conta?.rede === "linkedin" && (conta.alcance ?? 0) > 0 ? (conta.alcance as number) : null;
  // KPI de Seguidores: a janela do crescimento e do funil (quandoDaJanela), uma fonte só
  const kpiSeguidores = g ? kpiDosSeguidores(g, followers, days, now) : null;
  // sem leitura no período, o último total conhecido segue real, com a data dele
  const ultimaContagem = followers.at(-1) ?? null;
  const followersToday = ultimaContagem?.followers ?? null;
  const ultimaContagemEm = ultimaContagem
    ? dayMonth(ultimaContagem.date > isoDate(now) ? isoDate(now) : ultimaContagem.date)
    : null;
  // o motivo real de cada card vazio: o que o dado daquele card mostra
  const why = pendingReasons({
    days,
    daily,
    posts,
    followers,
    bestTime,
    market,
    marketFollowers,
    diasDoDiario,
    redeSemAlcance,
    now,
  });
  // Diário sem público no período: KPI, Impressões e Funil diriam a mesma frase. Um card
  // só leva a frase inteira e o próximo passo (o Impressões no perfil do LinkedIn, senão
  // o Funil); o botão, só se nenhum card por publicação já o leva (um por tela).
  const semPublico = fn.falta === "publico";
  const impressoesLevam = Boolean(escopo) && !imp;
  const proximo = proximoSemPublico(posts, now);
  const botaoNoDiario =
    !redeSemAlcance && proximo.publicar && why.publicar === null ? <CriarPublicacao /> : undefined;
  const funilNeed =
    fn.falta !== "publico"
      ? (fn.motivo ?? "")
      : redeSemAlcance
        ? "Esta rede não informa alcance."
        : impressoesLevam
          ? "Aparece quando houver impressões no período."
          : `${fn.motivo} ${proximo.texto}`;
  const funilAction = semPublico && !redeSemAlcance && !impressoesLevam ? botaoNoDiario : undefined;
  // de onde vem o número do diário (só no perfil do LinkedIn inteiro)
  const doPerfil = escopo?.diario;
  // dias com publicação (YYYY-MM-DD): a dica do gráfico de impressões
  const postDates = new Set(
    posts.filter((p) => p.date).map((p) => isoDate(new Date(p.date as string))),
  );

  // índice do dia no período (0 = mais antigo) para os posts e movimentos
  const dayIndex = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < days; i++) map.set(isoDate(daysAgo(days - 1 - i, now)), i);
    return map;
  }, [days, now]);
  const postDays = new Set(
    posts
      .filter((p) => p.date)
      .map((p) => dayIndex.get(isoDate(new Date(p.date as string))))
      .filter((i): i is number => i !== undefined),
  );
  // legenda do crescimento igual ao que o gráfico desenha: uma leitura só vira um anel,
  // e o marcador de post só entra quando um dia com post tem ponto
  const oneReading = g ? g.series.filter((v) => v !== null).length === 1 : false;
  const postOnChart = g ? [...postDays].some((i) => typeof g.series[i] === "number") : false;
  const moves = (key: "gained" | "lost") =>
    Array.from({ length: days }, (_, i) => {
      const point = followers.find((p) => p.date === isoDate(daysAgo(days - 1 - i, now)));
      return typeof point?.[key] === "number" ? (point[key] as number) : null;
    });
  const gainedByIndex = moves("gained");
  const lostByIndex = moves("lost");
  // a constância desenha as 8 semanas mais recentes (no ano, as barras não caberiam)
  const csSemanas = cs ? cs.weeks.slice(-8) : [];
  const bestDay = bp?.post.date ? (dayIndex.get(isoDate(new Date(bp.post.date))) ?? null) : null;
  // por seguidor, só os concorrentes do seu tamanho (os outros distorcem a taxa)
  const peers =
    mk?.ratio != null ? mk.competitors.filter((c) => c.comparable && c.rate !== null) : [];
  const topCompetitor = peers.length ? [...peers].sort((a, b) => b.perWeek - a.perWeek)[0] : null;
  // de onde vem a medida dos cards por publicação, quando são as interações
  const escopoPorPost = porInteracoes ? ESCOPO_POR_INTERACOES : undefined;
  const perPostLabel = (v: number) =>
    v > 0 && v < 0.05 ? "menos de 0,1" : v < 10 ? fmt1(v) : formatNumber(Math.round(v));

  const pendingRow3 = [
    <PendingCard
      key="funil"
      label={doPerfil ? "Das impressões ao seguidor" : "Do alcance ao seguidor"}
      eyebrow="Funil"
      question={
        doPerfil
          ? "Quanto das suas impressões vira seguidor?"
          : "Quanto do seu alcance vira seguidor?"
      }
      // o motivo é do diário: sem público ou sem interações no período
      need={funilNeed}
      action={funilAction}
      escopo={doPerfil}
      shape="hbars"
    />,
    <PendingCard
      key="post"
      label="Publicar traz seguidores"
      eyebrow="Publicação"
      question="Quantos seguidores a mais cada post traz?"
      need={why.post}
      shape="cols"
    />,
    <PendingCard
      key="formato"
      label="Formato que funciona"
      eyebrow="Formato"
      question="Qual formato leva mais longe?"
      need={why.formato}
      shape="hbars"
    />,
  ];
  const pendingRow5 = [
    <PendingCard
      key="melhor"
      label="Melhor post"
      eyebrow="Melhor post"
      question="Qual post rendeu mais, e por quê?"
      need={why.melhor}
      action={why.publicar === "melhor" ? <CriarPublicacao /> : undefined}
      shape="post"
    />,
    <PendingCard
      key="constancia"
      label="Constância"
      eyebrow="Constância"
      question="Publicar mais vezes faz você crescer mais?"
      need={why.constancia}
      shape="weeks"
    />,
    <PendingCard
      key="volume"
      label="Volume e engajamento"
      eyebrow="Volume × engajamento"
      question="Você engaja mais ou publica mais que os concorrentes?"
      need={why.volume}
      shape="scatter"
    />,
  ];

  const row3 = [
    fnConta && ig ? (
      // Instagram: contas alcançadas → contas que interagiram, segundo a rede
      <FunilCard
        key="funil"
        f={fnConta}
        days={ig.dias}
        publico="alcance"
        texto={textoDoFunilDaConta(fnConta, ig.dias)}
      />
    ) : fn.funil ? (
      <FunilCard key="funil" f={fn.funil} days={diasDoDiario} publico={publico} escopo={doPerfil} />
    ) : null,
    lift ? (
      <Card
        key="post"
        label="Publicar traz seguidores"
        eyebrow="Publicação"
        // sem base para afirmar (a régua do funil): os dois números, sem a conclusão
        title={
          lift.ratio !== null
            ? `Dia com post traz ${fmtX(lift.ratio)} mais seguidores.`
            : "Quantos seguidores a mais cada post traz?"
        }
        sub="Média de novos seguidores por dia."
        foot={
          lift.extra !== null
            ? `Cada post vale, em média, ${Math.round(lift.extra)} seguidores a mais.`
            : (lift.cedo ?? undefined)
        }
      >
        <svg
          viewBox="0 0 300 150"
          role="img"
          aria-label={`Dia com publicação: ${fmt1(lift.withPost)} novos seguidores; sem publicação: ${fmt1(lift.withoutPost)}`}
          className="block h-auto w-full"
        >
          <line x1="20" x2="280" y1="122" y2="122" stroke="var(--via-data-axis)" />
          {[
            { x: 82, v: lift.withPost, fill: "var(--via-data-1)", label: "com post", strong: true },
            {
              x: 208,
              v: lift.withoutPost,
              fill: "var(--via-data-context)",
              label: "sem post",
              strong: false,
            },
          ].map((c) => {
            // com "ainda cedo", o dia sem post pode ser o maior
            const h = (c.v / Math.max(lift.withPost, lift.withoutPost)) * 92;
            return (
              <g key={c.label}>
                <path
                  d={`M${c.x - 12} 122 V${122 - h + 4} a4 4 0 0 1 4 -4 h16 a4 4 0 0 1 4 4 V122 Z`}
                  fill={c.fill}
                />
                <text
                  x={c.x}
                  y={122 - h - 12}
                  textAnchor="middle"
                  fontSize="13"
                  fill={c.strong ? "var(--via-text-primary)" : "var(--via-text-body)"}
                  fontWeight={c.strong ? 500 : 400}
                >
                  {fmt1(c.v)}
                </text>
                <text x={c.x} y={142} textAnchor="middle" fontSize="12" fill="var(--via-text-soft)">
                  {c.label}
                </text>
              </g>
            );
          })}
        </svg>
      </Card>
    ) : null,
    fm ? (
      <Card
        key="formato"
        label="Formato que funciona"
        eyebrow="Formato"
        title={
          porInteracoes
            ? fm.reachRatio === null
              ? `${fm.rows[0].name}: ${formatNumber(Math.round(fm.rows[0].avgReach))} interações em média por publicação.`
              : fm.reachRatio >= 1.25
                ? `${fm.rows[0].name} rende ${fmtX(fm.reachRatio)} mais interações que ${fm.rows[1].name.toLowerCase()}.`
                : `${fm.rows[0].name} e ${fm.rows[1].name.toLowerCase()} rendem quase o mesmo.`
            : fm.reachRatio === null
              ? `${fm.rows[0].name}: ${formatNumber(Math.round(fm.rows[0].avgReach))} de alcance médio por publicação.`
              : fm.reachRatio >= 1.25
                ? `${fm.rows[0].name} alcança ${fmtX(fm.reachRatio)} mais que ${fm.rows[1].name.toLowerCase()}.`
                : `${fm.rows[0].name} e ${fm.rows[1].name.toLowerCase()} alcançam quase o mesmo.`
        }
        sub={porInteracoes ? "Interações médias por publicação." : "Alcance médio por publicação."}
        escopo={escopoPorPost}
        foot={
          fm.mostSaved
            ? `Mas ${fm.mostSaved.name.toLowerCase()} é ${fmtX(fm.mostSaved.ratio)} mais salvo: use-o para conteúdo de consulta.`
            : fm.reachRatio === null
              ? "Próximo: publique em outro formato para comparar."
              : undefined
        }
      >
        <div className="space-y-3.5">
          {fm.rows.slice(0, 4).map((r, i) => (
            <BarRow
              key={r.type}
              name={r.name}
              value={formatNumber(Math.round(r.avgReach))}
              width={(r.avgReach / fm.rows[0].avgReach) * 100}
              strong={i === 0}
            />
          ))}
        </div>
      </Card>
    ) : null,
  ].map((card, i) => card ?? pendingRow3[i]);

  const row5 = [
    bp ? (
      <Card
        key="melhor"
        label="Melhor post"
        eyebrow="Melhor post"
        title={
          bp.ratio !== null
            ? `Um ${bp.post.mediaType === "video" ? "vídeo" : "post"} de ${DAY_NAMES[new Date(bp.post.date as string).getDay()]} rendeu ${fmtX(bp.ratio)} a sua média${porInteracoes ? " por interações" : ""}.`
            : `Sua publicação medida: um ${bp.post.mediaType === "video" ? "vídeo" : "post"} de ${DAY_NAMES[new Date(bp.post.date as string).getDay()]}.`
        }
        foot={
          bp.ratio !== null
            ? "Mesmo tema, formato e horário: é a receita a repetir."
            : "Próximo: publique de novo para comparar com a sua média."
        }
        escopo={escopoPorPost}
      >
        <button
          type="button"
          onClick={() => onOpenPost(bp.post)}
          className="grid w-full grid-cols-[72px_minmax(0,1fr)] items-start gap-3.5 rounded-[var(--via-radius-md)] text-left transition-colors hover:bg-[var(--via-navy-03)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
        >
          {bp.post.thumbnailUrl ? (
            <img
              src={bp.post.thumbnailUrl}
              alt=""
              className="aspect-[9/16] w-full rounded-[12px] object-cover"
              loading="lazy"
            />
          ) : (
            <span
              aria-hidden="true"
              className="aspect-[9/16] w-full rounded-[12px] bg-[var(--via-navy-06)]"
            />
          )}
          <span className="flex min-w-0 flex-col gap-2 text-[0.8125rem]">
            <span className="line-clamp-2 font-medium text-[var(--via-text-primary)]">
              “{bp.post.content.split("\n")[0] || "sem texto"}”
            </span>
            <span className="text-[var(--via-text-muted)]">{bp.when}</span>
            <span className="flex flex-wrap gap-1.5">
              <span className="ds-pill inline-flex rounded-full bg-[var(--via-navy-06)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--via-navy)]">
                {porInteracoes ? "interações" : "alcance"} {formatNumber(bp.reach)}
              </span>
              {bp.followersThatDay !== null ? (
                <span className="ds-pill inline-flex rounded-full bg-[var(--via-navy-06)] px-2 py-0.5 text-[0.6875rem] font-medium text-[var(--via-navy)]">
                  +{bp.followersThatDay} seguidores
                </span>
              ) : null}
            </span>
          </span>
        </button>
      </Card>
    ) : null,
    csSemanas.length ? (
      <Card
        key="constancia"
        label="Constância"
        eyebrow="Constância"
        title={
          cs?.ratio && cs.ratio >= 1.2
            ? `Semanas com 2 posts ou mais cresceram ${fmtX(cs.ratio)} mais.`
            : "Seu crescimento semana a semana."
        }
        sub={`Novos seguidores líquidos por semana, desde ${dayMonth(csSemanas[0].start)}.`}
      >
        <svg
          viewBox="0 0 300 150"
          role="img"
          aria-label={csSemanas
            .map(
              (w) =>
                `semana ${w.parcial ? "desde" : "de"} ${dayMonth(w.start)}: ${w.net} com ${w.posts} ${w.posts === 1 ? "post" : "posts"}`,
            )
            .join("; ")}
          className="block h-auto w-full"
        >
          <line x1="10" x2="290" y1="118" y2="118" stroke="var(--via-data-axis)" />
          {csSemanas.map((w, i) => {
            const max = Math.max(...csSemanas.map((x) => Math.max(x.net, 1)));
            const h = Math.max(0, (w.net / max) * 84);
            const cx = 10 + ((i + 0.5) * 280) / csSemanas.length;
            // muitas semanas (1 ano): a barra afina para caber
            const half = Math.min(12, Math.max(4, (280 / csSemanas.length) * 0.35));
            return (
              <g key={w.start}>
                {h > 0 ? (
                  <path
                    d={`M${cx - half} 118 V${118 - h + 4} a4 4 0 0 1 4 -4 h${2 * half - 8} a4 4 0 0 1 4 4 V118 Z`}
                    fill={w.posts >= 2 ? "var(--via-data-1)" : "var(--via-data-context)"}
                  />
                ) : null}
                <text
                  x={cx}
                  y={118 - h - 8}
                  textAnchor="middle"
                  fontSize="12"
                  fill="var(--via-text-body)"
                >
                  {w.net}
                </text>
                <text
                  x={cx}
                  y={138}
                  textAnchor="middle"
                  fontSize="12"
                  fill="var(--via-text-soft)"
                >{`${Number(w.start.slice(8, 10))}/${w.start.slice(5, 7)}`}</text>
              </g>
            );
          })}
        </svg>
        <Legend
          items={[
            { swatch: square("var(--via-data-1)"), text: "2+ posts" },
            { swatch: square("var(--via-data-context)"), text: "0–1 post" },
          ]}
        />
      </Card>
    ) : null,
    mk && topCompetitor ? (
      <Card
        key="volume"
        label="Volume e engajamento"
        eyebrow="Volume × engajamento"
        title={
          (mk.ratio ?? 0) >= 1.1 && mk.minePerWeek < topCompetitor.perWeek
            ? "Você engaja mais com menos posts."
            : "Onde você está entre os concorrentes."
        }
      >
        {(() => {
          const pts = [
            { handle: "você", x: mk.minePerWeek, y: mk.mine, me: true },
            ...peers.map((c) => ({
              handle: `@${c.handle}`,
              x: c.perWeek,
              y: c.rate as number,
              me: false,
            })),
          ];
          const maxX = Math.max(1, Math.ceil(Math.max(...pts.map((p) => p.x))));
          const maxY = Math.max(...pts.map((p) => p.y)) * 1.15 || 0.01;
          const PX = (x: number) => 36 + (x / maxX) * 254;
          const PY = (y: number) => 140 - (y / maxY) * 120;
          return (
            <svg
              viewBox="0 0 300 186"
              role="img"
              aria-label={pts
                .map(
                  (p) =>
                    `${p.handle}: ${fmt1(p.x)} posts por semana, ${fmtPct1(p.y)} de engajamento`,
                )
                .join("; ")}
              className="block h-auto w-full"
            >
              <line x1="36" x2="290" y1="140" y2="140" stroke="var(--via-data-axis)" />
              <line x1="36" x2="36" y1="16" y2="140" stroke="var(--via-data-axis)" />
              {Array.from({ length: maxX + 1 }, (_, i) => (
                <text
                  key={i}
                  x={PX(i)}
                  y={156}
                  textAnchor="middle"
                  fontSize="12"
                  fill="var(--via-text-soft)"
                >
                  {i}
                </text>
              ))}
              <text x="163" y="178" textAnchor="middle" fontSize="12" fill="var(--via-text-soft)">
                posts por semana
              </text>
              {pts.map((p) => (
                <g key={p.handle}>
                  <circle
                    cx={PX(p.x)}
                    cy={PY(p.y)}
                    r={p.me ? 7 : 5}
                    fill={p.me ? "var(--via-data-1)" : "var(--via-data-context)"}
                    stroke="var(--via-surface)"
                    strokeWidth={2}
                  />
                  <text
                    x={PX(p.x)}
                    y={PY(p.y) - 11}
                    textAnchor="middle"
                    fontSize="12"
                    fill={p.me ? "var(--via-text-primary)" : "var(--via-text-body)"}
                    fontWeight={p.me ? 500 : 400}
                  >
                    {p.me ? `você · ${fmtPct1(p.y)}` : p.handle}
                  </text>
                </g>
              ))}
            </svg>
          );
        })()}
      </Card>
    ) : null,
  ].map((card, i) => card ?? pendingRow5[i]);

  return (
    <div className="space-y-4">
      {/* Sem faixa "em formação": o que falta, cada card diz, pelo dado que ele usa */}
      <KpiRow>
        {g && kpiSeguidores ? (
          // sem base (1 ou 2 dias de contagem), o total é real e a variação ainda não
          <Kpi
            label="Seguidores"
            value={formatNumber(g.total, "full")}
            variacao={kpiSeguidores.variacao}
            periodo={kpiSeguidores.periodo}
            detalhe={kpiSeguidores.detalhe}
            destaque
          />
        ) : followersToday !== null && followersToday > 0 && ultimaContagemEm ? (
          // leitura só antes do período: o último total conhecido e a data dele, sem variação
          <Kpi
            label="Seguidores"
            value={formatNumber(followersToday, "full")}
            detalhe={`em ${ultimaContagemEm}`}
            destaque
          />
        ) : null}
        {ig ? (
          // contas únicas que a rede conta no período, não a soma do alcance de cada post
          <Kpi
            label="Contas alcançadas"
            value={formatNumber(ig.alcance as number)}
            detalhe={`segundo o Instagram, ${periodPhrase(ig.dias)}`}
          />
        ) : tt && (tt.visualizacoes ?? 0) > 0 ? (
          <Kpi
            label="Visualizações"
            value={formatNumber(tt.visualizacoes as number)}
            detalhe={`segundo o TikTok, ${periodPhrase(tt.dias)}`}
          />
        ) : reach && doPerfil ? (
          // perfil do LinkedIn inteiro: o número é de impressões, de todas as publicações
          <Kpi
            label="Impressões do perfil inteiro"
            value={reach.reach > 0 ? formatNumber(reach.reach) : "—"}
            detalhe={
              // a frase inteira e o próximo passo ficam no card Impressões
              reach.reach <= 0
                ? "nenhuma medida no período"
                : alcanceLinkedin !== null
                  ? // as pessoas alcançadas o LinkedIn dá só no total do período
                    `${formatNumber(alcanceLinkedin, "full")} ${alcanceLinkedin === 1 ? "pessoa alcançada" : "pessoas alcançadas"} ${periodPhrase(diasDoDiario)}, publicações feitas por aqui ou não`
                  : `${periodPhrase(diasDoDiario)}, publicações feitas por aqui ou não`
            }
          />
        ) : reach ? (
          <Kpi
            label="Alcance das publicações"
            value={reach.reach > 0 ? formatNumber(reach.reach) : "—"}
            detalhe={
              // soma do alcance de cada post publicado no período (o Zernio
              // conta por post): a mesma pessoa entra uma vez por post, então
              // não é "quantos da sua base viram"
              // a frase inteira e o próximo passo ficam no card do funil
              reach.reach <= 0
                ? "nenhum medido no período"
                : `somando as publicações ${periodPhrase(days)}`
            }
          />
        ) : null}
        {mk ? (
          <Kpi
            label="Engajamento por seguidor"
            value={fmtPct1(mk.mine)}
            detalhe={
              mk.ratio === null || mk.market === null
                ? marketBlockShort(mk)
                : mk.ratio >= 1.1
                  ? `${fmtX(mk.ratio)} a média dos concorrentes do seu tamanho (${fmtPct1(mk.market)})`
                  : mk.ratio > 0.9
                    ? `como a média dos concorrentes do seu tamanho (${fmtPct1(mk.market)})`
                    : `abaixo da média dos concorrentes do seu tamanho (${fmtPct1(mk.market)})`
            }
          />
        ) : proprio ? (
          // sem concorrentes lidos: a média da conta, que a comparação usa depois
          <Kpi
            label="Engajamento por seguidor"
            value={fmtPct1(proprio.mine)}
            detalhe="a sua média; compare depois de ler os concorrentes"
          />
        ) : (
          <Kpi label="Engajamento por seguidor" value="—" detalhe={why.engajamento} />
        )}
        <Kpi
          label="Constância"
          value={
            ritmo.mine <= 0
              ? "—"
              : ritmo.mine < 0.05
                ? `${posts.length} em ${days} dias`
                : `${fmt1(ritmo.mine)} por semana`
          }
          detalhe={
            ritmo.leader && ritmo.leader.perWeek > ritmo.mine
              ? `@${ritmo.leader.handle} publica ${fmt1(ritmo.leader.perWeek)}. Volume é o que mais falta`
              : ritmo.leader
                ? "você publica tanto quanto os concorrentes"
                : ritmo.mine <= 0
                  ? `nenhuma publicação em ${days} dias`
                  : `nos últimos ${days} dias`
          }
        />
      </KpiRow>

      {doPerfil ? (
        imp ? (
          <Card
            label="Impressões por dia do perfil"
            eyebrow="Impressões"
            title={imp.titulo}
            sub={imp.sub ?? undefined}
            escopo={doPerfil}
          >
            <SeriePorDiaChart
              imp={imp}
              postDates={postDates}
              unidade={UNIDADE_IMPRESSOES}
              descricao="Impressões por dia do perfil inteiro"
            />
          </Card>
        ) : (
          <PendingCard
            label="Impressões por dia do perfil"
            eyebrow="Impressões"
            question="Quantas impressões o seu perfil tem por dia?"
            need={`${semImpressoesNoPerfil(diasDoDiario)} ${proximo.texto}`}
            action={botaoNoDiario}
            escopo={doPerfil}
            shape="line"
          />
        )
      ) : null}

      {ig ? (
        serieConta ? (
          <Card
            label="Alcance por dia"
            eyebrow="Alcance"
            title={serieConta.titulo}
            sub={juntar(serieConta.sub, recorteDaConta(days, ig.dias, ig.encurtado, "Instagram"))}
          >
            <SeriePorDiaChart
              imp={serieConta}
              postDates={postDates}
              unidade={UNIDADE_ALCANCE_INSTAGRAM}
              descricao="Contas alcançadas por dia"
            />
          </Card>
        ) : (
          <PendingCard
            label="Alcance por dia"
            eyebrow="Alcance"
            question="Quantas contas você alcança por dia?"
            need={`O Instagram ainda não informou o alcance por dia ${periodPhrase(ig.dias)}. Ele leva até 2 dias para contar: volte aqui depois.`}
            shape="line"
          />
        )
      ) : null}

      {tt ? (
        serieConta ? (
          <Card
            label="Visualizações por dia"
            eyebrow="Visualizações"
            title={serieConta.titulo}
            sub={juntar(serieConta.sub, recorteDaConta(days, tt.dias, false, "TikTok"))}
          >
            <SeriePorDiaChart
              imp={serieConta}
              postDates={postDates}
              unidade={UNIDADE_VISUALIZACOES_TIKTOK}
              descricao="Visualizações por dia"
            />
          </Card>
        ) : (
          <PendingCard
            label="Visualizações por dia"
            eyebrow="Visualizações"
            question="Quantas visualizações os seus vídeos têm por dia?"
            need={`Nenhuma visualização medida ${periodPhrase(tt.dias)}. ${proximo.texto}`}
            action={botaoNoDiario}
            shape="line"
          />
        )
      ) : conta?.rede === "tiktok" && conta.estado === "sem-permissao" ? (
        <PendingCard
          label="Visualizações por dia"
          eyebrow="Visualizações"
          question="Quantas visualizações os seus vídeos têm por dia?"
          need={
            podeAtualizar
              ? "Falta a permissão de estatísticas do TikTok. Reconecte a conta do TikTok para ver as visualizações por dia."
              : "Falta a permissão de estatísticas do TikTok. Peça a um administrador para reconectar a conta do TikTok."
          }
          shape="line"
        />
      ) : null}

      <div className={cn("grid grid-cols-1 gap-4", "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
        {g ? (
          <Card
            label="Crescimento de seguidores"
            eyebrow="Crescimento"
            title={
              // sem base (1 ou 2 dias de contagem), o título é o total: nada de saldo ou marco
              !g.conclusive
                ? g.asOf === isoDate(now)
                  ? `Você tem ${followersLabel(g.total)} hoje.`
                  : `Você tinha ${followersLabel(g.total)} em ${dayMonth(g.asOf)}.`
                : g.milestoneDate
                  ? `No ritmo atual, você passa de ${formatNumber(g.milestone, "full")} seguidores em ${MONTH(g.milestoneDate)}.`
                  : g.net === 0
                    ? g.total === 1
                      ? "Você continua com 1 seguidor."
                      : `Seus seguidores estão estáveis em ${formatNumber(g.total, "full")}.`
                    : g.net > 0
                      ? `+${followersLabel(g.net)} em ${g.days} dias.`
                      : `Você perdeu ${followersLabel(-g.net)} em ${g.days} dias.`
            }
            sub={
              !g.conclusive
                ? // perfil do LinkedIn: diz uma vez por que não há histórico
                  doPerfil
                  ? growthSemHistorico(followers, days, now)
                  : growthUnlock(followers, days, now)
                : g.gained !== null
                  ? `${g.net > 0 ? "+" : ""}${formatNumber(g.net, "full")} em ${g.days} dias: ${formatNumber(g.gained, "full")} entraram, ${formatNumber(g.lost, "full")} saíram.${lift?.ratio != null ? " Os picos são sempre dia de publicação." : ""}`
                  : undefined
            }
          >
            <GrowthChart
              g={g}
              postDays={postDays}
              bestDay={bestDay}
              gainedByIndex={gainedByIndex}
              lostByIndex={lostByIndex}
              now={now}
            />
            <Legend
              items={[
                oneReading
                  ? // uma leitura é um anel, sem linha: a legenda mostra o anel e o dia dela
                    { swatch: ring("var(--via-data-1)"), text: `Leitura de ${dayMonth(g.asOf)}` }
                  : {
                      swatch: line("var(--via-data-1)"),
                      // sem base, "últimos 2 dias" seria falso: diz desde quando se lê; com
                      // base, a janela do KPI e do funil ("Entre 26/08 e 14/10")
                      text: !g.conclusive
                        ? `Desde ${dayMonth(g.since)}`
                        : g.periodoInteiro
                          ? `Últimos ${g.days} dias`
                          : `${g.quando[0].toUpperCase()}${g.quando.slice(1)}`,
                    },
                ...(g.previousSeries.length
                  ? [{ swatch: line("var(--via-data-context)"), text: "Período anterior" }]
                  : []),
                // só quando algum dia com post tem ponto no gráfico
                ...(postOnChart
                  ? [
                      {
                        swatch: (
                          <span
                            aria-hidden="true"
                            className="inline-block size-2 rounded-full bg-[var(--via-data-1)]"
                          />
                        ),
                        text: "Dia com publicação",
                      },
                    ]
                  : []),
                ...(g.milestoneDate
                  ? [{ swatch: line("var(--via-data-1)", true), text: "Projeção no ritmo atual" }]
                  : []),
              ]}
            />
          </Card>
        ) : (
          <PendingCard
            label="Crescimento de seguidores"
            eyebrow="Crescimento"
            question="Quando você chega ao próximo marco de seguidores?"
            need={
              doPerfil
                ? growthSemHistorico(followers, days, now)
                : growthPending(followers, days, now)
            }
            shape="line"
          />
        )}

        <Card
          label="Posição no mercado"
          eyebrow="Mercado"
          title={
            mk
              ? mk.ratio !== null
                ? mk.ratio >= 1.1
                  ? `Seu público engaja ${fmtX(mk.ratio)} mais que o de concorrentes do seu tamanho.`
                  : mk.ratio > 0.9
                    ? "Você engaja como os concorrentes do seu tamanho."
                    : `Concorrentes do seu tamanho engajam ${fmtX(1 / mk.ratio)} mais por seguidor.`
                : mk.marketPerPost > mk.minePerPost
                  ? mk.competitors.length === 1
                    ? `Cada post de @${mk.competitors[0].handle} recebe ${perPostLabel(mk.marketPerPost)} curtidas e comentários; o seu, ${perPostLabel(mk.minePerPost)}.`
                    : `Os concorrentes recebem ${perPostLabel(mk.marketPerPost)} curtidas e comentários por post; você, ${perPostLabel(mk.minePerPost)}.`
                  : `Seus posts recebem ${perPostLabel(mk.minePerPost)} curtidas e comentários; os concorrentes, ${perPostLabel(mk.marketPerPost)}.`
              : ritmo.leader
                ? `@${ritmo.leader.handle} publica ${fmt1(ritmo.leader.perWeek)} vezes por semana; você, ${fmtPace(ritmo.mine)}.`
                : "Compare a sua conta com o mercado."
          }
          sub={
            mk
              ? mk.ratio !== null
                ? `Curtidas e comentários por seguidor no Instagram, ${periodPhrase(days)}.`
                : `Média por post no Instagram, ${periodPhrase(days)}. ${marketBlockReason(mk, false)}`
              : ritmo.leader
                ? `Publicações por semana nos últimos ${days} dias. O engajamento entra com uma publicação do Instagram com alcance medido.`
                : undefined
          }
          foot={
            mk
              ? mk.ratio !== null
                ? mk.ratio >= 1.1 && topCompetitor && topCompetitor.perWeek > mk.minePerWeek
                  ? "Você publica menos e engaja mais: o limite é volume, não qualidade."
                  : undefined
                : mk.blocked === "size"
                  ? `Próximo: adicione um concorrente de ${formatNumber(comparableRange(mk.followers).lo)} a ${formatNumber(comparableRange(mk.followers).hi)} seguidores.`
                  : podeAtualizar
                    ? "Próximo: clique em Atualizar, no pé deste card."
                    : "Próximo: peça a um administrador para atualizar os concorrentes."
              : undefined
          }
        >
          {mk
            ? (() => {
                // por seguidor (só os do seu tamanho) ou, sem comparação justa, por post
                const perFollower = mk.ratio !== null && mk.market !== null;
                const fmtV = perFollower ? fmtPct1 : perPostLabel;
                const ref = perFollower ? (mk.market as number) : mk.marketPerPost;
                const refLabel = perFollower ? "média do seu tamanho" : "média dos concorrentes";
                const pts = [
                  { name: "você", v: perFollower ? mk.mine : mk.minePerPost, me: true },
                  ...(perFollower ? peers : mk.competitors).map((c) => ({
                    name: `@${c.handle}`,
                    v: perFollower ? (c.rate as number) : c.perPost,
                    me: false,
                  })),
                ];
                const maxV = Math.max(...pts.map((p) => p.v), ref) * 1.15 || 1;
                const PX = (v: number) => 12 + (v / maxV) * 296;
                return (
                  <svg
                    viewBox="0 0 320 170"
                    role="img"
                    aria-label={`${perFollower ? "Curtidas e comentários por seguidor" : "Curtidas e comentários por post"}: ${pts.map((p) => `${p.name} ${fmtV(p.v)}`).join(", ")}; ${refLabel} ${fmtV(ref)}`}
                    className="block h-auto w-full"
                  >
                    <line x1="12" x2="308" y1="140" y2="140" stroke="var(--via-data-axis)" />
                    <line
                      x1={PX(ref)}
                      x2={PX(ref)}
                      y1="34"
                      y2="140"
                      stroke="var(--via-data-context)"
                    />
                    {/* rótulo da média nunca sai pela borda do card */}
                    <text
                      x={Math.min(Math.max(PX(ref), 12), 308)}
                      y="26"
                      textAnchor={PX(ref) < 60 ? "start" : PX(ref) > 260 ? "end" : "middle"}
                      fontSize="12"
                      fill="var(--via-text-muted)"
                    >
                      {refLabel} {fmtV(ref)}
                    </text>
                    {pts.map((p, i) => {
                      const y = p.me ? 74 : 104 + (i % 2) * 22;
                      return (
                        <g key={p.name}>
                          <circle
                            cx={PX(p.v)}
                            cy={y}
                            r={p.me ? 7 : 5}
                            fill={p.me ? "var(--via-data-1)" : "var(--via-data-context)"}
                            stroke="var(--via-surface)"
                            strokeWidth={2}
                          />
                          <text
                            x={PX(p.v) + (p.me ? -12 : 10)}
                            y={y + 4}
                            textAnchor={p.me ? "end" : "start"}
                            fontSize="12"
                            fill={p.me ? "var(--via-text-primary)" : "var(--via-text-body)"}
                            fontWeight={p.me ? 500 : 400}
                          >
                            {p.name} {fmtV(p.v)}
                          </text>
                        </g>
                      );
                    })}
                    <text x="12" y="160" fontSize="12" fill="var(--via-text-soft)">
                      0%
                    </text>
                    <text
                      x="308"
                      y="160"
                      textAnchor="end"
                      fontSize="12"
                      fill="var(--via-text-soft)"
                    >
                      {fmtV(maxV)}
                    </text>
                  </svg>
                );
              })()
            : ritmo.leader
              ? (() => {
                  const rowsC = [
                    { name: "Você", v: ritmo.mine, me: true },
                    ...ritmo.competitors.map((c) => ({
                      name: `@${c.handle}`,
                      v: c.perWeek,
                      me: false,
                    })),
                  ];
                  const maxC = Math.max(...rowsC.map((r) => r.v), 0.1);
                  return (
                    <div className="space-y-3.5">
                      {rowsC.map((r) => (
                        <BarRow
                          key={r.name}
                          name={r.name}
                          value={r.v > 0 && r.v < 0.05 ? "<0,1" : fmt1(r.v)}
                          width={(r.v / maxC) * 100}
                          strong={r.me}
                        />
                      ))}
                    </div>
                  );
                })()
              : (marketEmpty ?? (
                  <p className="text-sm text-[var(--via-text-muted)]">{why.volume}</p>
                ))}
          {marketAction ? <div className="mt-3">{marketAction}</div> : null}
        </Card>
      </div>

      {row3.length ? (
        <div
          className={cn(
            "grid grid-cols-1 gap-4",
            row3.length === 3 ? "md:grid-cols-3" : row3.length === 2 ? "md:grid-cols-2" : "",
          )}
        >
          {row3}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {tm ? (
          <Card
            label="Melhor horário"
            eyebrow="Horário"
            title={`${DAY_NAMES[tm.best.dayOfWeek][0].toUpperCase()}${DAY_NAMES[tm.best.dayOfWeek].slice(1)} entre ${blockLabel(tm.best.block)} ${tm.ratio !== null ? `engaja ${fmtX(tm.ratio)} a média` : "é o horário com engajamento medido"}.${tm.topPostsInBest === 2 ? " Seus 2 melhores posts saíram lá." : tm.postsInBest === 0 ? " Você ainda não publicou nesse horário." : ""}`}
            sub="Engajamento médio por dia e faixa de horário. O anel marca quando você publicou."
          >
            <div className="grid grid-cols-[36px_repeat(8,minmax(0,1fr))] gap-[3px] text-xs">
              {HEAT_DAYS.map((dow, r) => (
                <HeatRow
                  key={dow}
                  label={DAY_SHORT[dow]}
                  levels={tm.levels[r]}
                  posted={tm.posted}
                  row={r}
                />
              ))}
              <span />
              {Array.from({ length: HEAT_BLOCKS }, (_, c) => (
                <span key={c} className="text-[var(--via-text-soft)]">
                  {c * 3}h
                </span>
              ))}
            </div>
            <Legend
              items={[
                {
                  swatch: (
                    <span className="inline-flex gap-0.5">
                      {[
                        "var(--via-navy-04)",
                        "var(--via-heat-1)",
                        "var(--via-heat-2)",
                        "var(--via-heat-3)",
                        "var(--via-heat-4)",
                        "var(--via-heat-5)",
                      ].map((c) => (
                        <span
                          key={c}
                          aria-hidden="true"
                          className="inline-block size-2.5 rounded-[3px]"
                          style={{ background: c }}
                        />
                      ))}
                    </span>
                  ),
                  text: "menos → mais engajamento",
                },
                { swatch: square("var(--via-navy)", true), text: "você publicou" },
              ]}
            />
          </Card>
        ) : (
          <PendingCard
            label="Melhor horário"
            eyebrow="Horário"
            question="Quando o seu público está mais atento?"
            need={why.horario}
            shape="heat"
          />
        )}
        {ql ? (
          <Card
            label="Qualidade das interações"
            eyebrow="Qualidade"
            title={`${Math.round(ql.keepShare * 100)}% das interações são salvar ou compartilhar.`}
            sub="É o sinal de conteúdo útil, o que o algoritmo mais distribui."
            escopo={doPerfil}
          >
            <div className="space-y-3">
              {ql.rows.map((r) => (
                <BarRow
                  key={r.key}
                  name={r.name}
                  value={`${Math.round(r.share * 100)}%`}
                  width={(r.share / ql.rows[0].share) * 100}
                  strong={r.key === "saves" || r.key === "shares"}
                />
              ))}
            </div>
          </Card>
        ) : (
          <PendingCard
            label="Qualidade das interações"
            eyebrow="Qualidade"
            question="As pessoas salvam e compartilham o seu conteúdo?"
            need={why.qualidade}
            escopo={doPerfil}
            shape="hbars"
          />
        )}
      </div>

      {row5.length ? (
        <div
          className={cn(
            "grid grid-cols-1 gap-4",
            row5.length === 3 ? "md:grid-cols-3" : row5.length === 2 ? "md:grid-cols-2" : "",
          )}
        >
          {row5}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Card "em formação": fica no lugar do card de conclusão enquanto falta o dado que
 * ele usa. Mostra a pergunta que ele vai responder, a silhueta neutra do gráfico (sem
 * número nenhum) e o que falta. A estrutura do BI aparece inteira desde o dia 1.
 */
function PendingCard({
  label,
  eyebrow,
  question,
  need,
  action,
  escopo,
  shape,
}: {
  label: string;
  eyebrow: string;
  question: string;
  need: string;
  /** o próximo passo, quando ele é uma ação (um só por tela: "Criar uma publicação") */
  action?: ReactNode;
  /** de onde virá o número (EscopoDosNumeros): o diário do perfil do LinkedIn inteiro */
  escopo?: string;
  shape: "line" | "hbars" | "cols" | "heat" | "post" | "weeks" | "scatter";
}) {
  const ghost = "var(--via-navy-06)";
  return (
    <section aria-label={`${label} (sem número)`} className="via-tile flex min-w-0 flex-col">
      <p className="via-eyebrow">{eyebrow}</p>
      <p className="mt-2 text-lg font-medium leading-snug tracking-[-0.015em] text-[var(--via-text-primary)]">
        {question}
      </p>
      <div className="mt-4" aria-hidden="true">
        {shape === "hbars" ? (
          <div className="space-y-3.5">
            {[100, 46, 22].map((w) => (
              <div key={w} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2.5">
                <span className="h-2.5 w-16 rounded bg-[var(--via-navy-06)]" />
                <span
                  className="block h-3 rounded-r-[4px]"
                  style={{ width: `${w}%`, background: ghost }}
                />
              </div>
            ))}
          </div>
        ) : shape === "cols" || shape === "weeks" ? (
          <div className="flex h-28 items-end justify-around gap-4 border-b border-[var(--via-data-axis)] px-4">
            {(shape === "cols" ? [86, 22] : [40, 62, 50, 80]).map((h, k) => (
              <span
                key={k}
                className="w-6 rounded-t-[4px]"
                style={{ height: `${h}%`, background: ghost }}
              />
            ))}
          </div>
        ) : shape === "heat" ? (
          <div className="grid grid-cols-[repeat(8,minmax(0,1fr))] gap-[3px]">
            {Array.from({ length: 56 }, (_, k) => (
              <span key={k} className="h-[22px] rounded-[4px]" style={{ background: ghost }} />
            ))}
          </div>
        ) : shape === "post" ? (
          <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3.5">
            <span className="aspect-[9/16] w-full rounded-[12px]" style={{ background: ghost }} />
            <span className="space-y-2.5 pt-1">
              <span className="block h-3 w-4/5 rounded" style={{ background: ghost }} />
              <span className="block h-3 w-3/5 rounded" style={{ background: ghost }} />
              <span className="block h-3 w-2/5 rounded" style={{ background: ghost }} />
            </span>
          </div>
        ) : shape === "scatter" ? (
          <svg viewBox="0 0 300 140" className="block h-auto w-full">
            <line x1="36" x2="290" y1="120" y2="120" stroke="var(--via-data-axis)" />
            <line x1="36" x2="36" y1="10" y2="120" stroke="var(--via-data-axis)" />
            {[
              [110, 40],
              [190, 96],
              [250, 88],
            ].map(([x, y]) => (
              <circle key={x} cx={x} cy={y} r={7} fill={ghost} />
            ))}
          </svg>
        ) : (
          <svg viewBox="0 0 640 160" className="block h-auto w-full">
            <line x1="0" x2="640" y1="150" y2="150" stroke="var(--via-data-axis)" />
            <path
              d="M0 130 C120 126 220 112 320 96 S520 58 640 40"
              fill="none"
              stroke={ghost}
              strokeWidth={3}
            />
          </svg>
        )}
      </div>
      <CardFoot foot={need} action={action} escopo={escopo} />
    </section>
  );
}

const HEAT_COLORS = [
  "var(--via-navy-04)",
  "var(--via-heat-1)",
  "var(--via-heat-2)",
  "var(--via-heat-3)",
  "var(--via-heat-4)",
  "var(--via-heat-5)",
];

function HeatRow({
  label,
  levels,
  posted,
  row,
}: {
  label: string;
  levels: number[];
  posted: Set<string>;
  row: number;
}) {
  return (
    <>
      <span className="self-center text-[var(--via-text-soft)]">{label}</span>
      {levels.map((level, c) => {
        const mine = posted.has(`${row}-${c}`);
        return (
          <span
            key={c}
            title={`${label} ${c * 3}h–${c * 3 + 3}h${mine ? " · você publicou" : ""}`}
            className="h-[26px] rounded-[4px]"
            style={{
              background: HEAT_COLORS[level],
              boxShadow: mine
                ? "inset 0 0 0 2px var(--via-surface), 0 0 0 2px var(--via-navy)"
                : undefined,
            }}
          />
        );
      })}
    </>
  );
}

/** Ação de texto no pé de um card ("Concorrentes (2) →"). */
export function CardLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} className="-ml-1">
      {children}
      <ArrowRight aria-hidden="true" />
    </Button>
  );
}
