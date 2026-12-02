import { ICON_GRID, type PlanGraphic } from "../../../supabase/functions/_shared/reference-plan";

// ---------------------------------------------------------------------------
// Grafismos de um slide de modelo de referência: linhas de chamada,
// pontilhados, setas, molduras e marcadores, desenhados em vetor por cima dos
// blocos. Vêm da planta já validada (reference-plan.ts): só números em % do
// slide, cores hex e valores de lista fechada.
//
// O desenho usa uma área de 100 de largura por 100 × (altura ÷ largura) de
// altura. Assim 1 unidade = 1% da largura nos dois eixos: traço, círculo e
// ponta não deformam, e a mesma arte serve o preview e o PNG.
//
// O "icone" é desenhado pela IA na edição do slide (decisão de 12/11/2026): um
// caminho SVG numa grade 24×24, já conferido por `sanitizeIconPath` (só
// comandos de caminho e números). Ele é escalado por igual e centrado na caixa,
// em contorno (traço na espessura do slide) ou chapado.
// ---------------------------------------------------------------------------

function dash(graphic: PlanGraphic): { strokeDasharray?: string; strokeLinecap: "round" | "butt" } {
  const w = graphic.espessura;
  if (graphic.tracejado === "pontilhado") {
    return { strokeDasharray: `0 ${(w * 2.6).toFixed(2)}`, strokeLinecap: "round" };
  }
  if (graphic.tracejado === "tracejado") {
    return {
      strokeDasharray: `${(w * 4).toFixed(2)} ${(w * 3).toFixed(2)}`,
      strokeLinecap: "butt",
    };
  }
  return { strokeLinecap: "butt" };
}

/** O que há na ponta de uma linha: quadradinho, círculo ou seta apontando para fora. */
function Tip({
  kind,
  at,
  from,
  color,
  width,
}: {
  kind: PlanGraphic["ponta_final"];
  at: { x: number; y: number };
  from: { x: number; y: number };
  color: string;
  width: number;
}) {
  if (!kind || kind === "nenhuma") return null;
  const size = Math.max(1.1, width * 4.5);
  if (kind === "quadrado") {
    return <rect x={at.x - size / 2} y={at.y - size / 2} width={size} height={size} fill={color} />;
  }
  if (kind === "circulo") {
    return <circle cx={at.x} cy={at.y} r={size / 2} fill={color} />;
  }
  const angle = Math.atan2(at.y - from.y, at.x - from.x);
  const back = (offset: number) => ({
    x: at.x - Math.cos(angle + offset) * size * 1.4,
    y: at.y - Math.sin(angle + offset) * size * 1.4,
  });
  const a = back(0.45);
  const b = back(-0.45);
  return <polygon points={`${at.x},${at.y} ${a.x},${a.y} ${b.x},${b.y}`} fill={color} />;
}

export function PlanGraphics({
  graphics,
  ratio,
  color,
  className,
}: {
  graphics: PlanGraphic[] | undefined;
  /** altura ÷ largura do slide (4:5 → 1,25) */
  ratio: number;
  /** troca a cor de todos os traços (cores da marca); sem ela, a cor da planta */
  color?: string;
  className?: string;
}) {
  if (!graphics?.length) return null;
  const y = (value: number) => value * ratio;
  return (
    <svg
      className={`pointer-events-none absolute inset-0 size-full${className ? ` ${className}` : ""}`}
      viewBox={`0 0 100 ${100 * ratio}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      data-slot="plan-graphics"
    >
      {graphics.map((graphic, index) => {
        const stroke = color ?? graphic.cor;
        const line = { stroke, strokeWidth: graphic.espessura, fill: "none", ...dash(graphic) };
        if (graphic.tipo === "linha" && graphic.pontos) {
          const points = graphic.pontos.map((p) => ({ x: p.x, y: y(p.y) }));
          const last = points.length - 1;
          return (
            <g key={index}>
              <polyline
                points={points.map((p) => `${p.x},${p.y}`).join(" ")}
                strokeLinejoin="miter"
                {...line}
              />
              <Tip
                kind={graphic.ponta_inicial}
                at={points[0]}
                from={points[1]}
                color={stroke}
                width={graphic.espessura}
              />
              <Tip
                kind={graphic.ponta_final}
                at={points[last]}
                from={points[last - 1]}
                color={stroke}
                width={graphic.espessura}
              />
            </g>
          );
        }
        if (graphic.tipo === "icone") {
          if (!graphic.d) return null;
          const width = graphic.l ?? 0;
          const height = y(graphic.a ?? 0);
          const scale = Math.min(width, height) / ICON_GRID;
          if (!(scale > 0)) return null;
          const left = (graphic.x ?? 0) + (width - ICON_GRID * scale) / 2;
          const top = y(graphic.y ?? 0) + (height - ICON_GRID * scale) / 2;
          return (
            <g
              key={index}
              transform={`translate(${left.toFixed(3)} ${top.toFixed(3)}) scale(${scale.toFixed(4)})`}
            >
              <path
                d={graphic.d}
                fill={graphic.cheio ? stroke : "none"}
                // evenodd: o check dentro do selo fica vazado, não some no círculo
                fillRule="evenodd"
                stroke={graphic.cheio ? "none" : stroke}
                strokeWidth={graphic.cheio ? undefined : graphic.espessura / scale}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        }
        const box = {
          x: graphic.x ?? 0,
          y: y(graphic.y ?? 0),
          width: graphic.l ?? 0,
          height: y(graphic.a ?? 0),
        };
        const fill = graphic.preenchimento ? (color ?? graphic.preenchimento) : "none";
        if (graphic.tipo === "elipse") {
          return (
            <ellipse
              key={index}
              cx={box.x + box.width / 2}
              cy={box.y + box.height / 2}
              rx={box.width / 2}
              ry={box.height / 2}
              {...line}
              fill={fill}
            />
          );
        }
        return <rect key={index} {...box} rx={graphic.raio ?? 0} {...line} fill={fill} />;
      })}
    </svg>
  );
}
