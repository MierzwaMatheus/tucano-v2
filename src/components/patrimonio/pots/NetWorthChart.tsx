import type { JSX } from "react";
import type { NetWorthHistoryPoint } from "../../../../convex/patrimonio/types";
import { formatBRL, monthLabel } from "./format";

interface Props {
  points: NetWorthHistoryPoint[];
}

const WIDTH = 320;
const HEIGHT = 120;
const PAD_X = 12;
const PAD_Y = 14;

export function NetWorthChart({ points }: Props): JSX.Element {
  if (points.length < 2) {
    return (
      <p className="text-xs text-text-muted">
        O gráfico aparece quando houver pelo menos dois meses de foto. A foto sai todo dia 1º.
      </p>
    );
  }
  const values = points.map((p) => p.netCents);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => PAD_X + (i * (WIDTH - PAD_X * 2)) / (points.length - 1);
  const y = (cents: number) => HEIGHT - PAD_Y - ((cents - min) / span) * (HEIGHT - PAD_Y * 2);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p.netCents).toFixed(1)}`).join(" ");
  const last = points.length - 1;
  return (
    <figure>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Patrimônio líquido mês a mês, de ${formatBRL(values[0])} a ${formatBRL(values[last])}`}
        className="w-full h-auto"
      >
        <line x1={PAD_X} x2={WIDTH - PAD_X} y1={HEIGHT - PAD_Y} y2={HEIGHT - PAD_Y} className="stroke-border" strokeWidth={1} />
        <path d={path} fill="none" className="stroke-accent" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={`${p.year}-${p.month}`} cx={x(i)} cy={y(p.netCents)} r={i === last ? 3.5 : 2} className="fill-accent" />
        ))}
      </svg>
      <figcaption className="flex justify-between text-xs text-text-muted mt-1">
        <span>
          {monthLabel(points[0].month)}/{String(points[0].year).slice(2)}
        </span>
        <span>
          {monthLabel(points[last].month)}/{String(points[last].year).slice(2)}
        </span>
      </figcaption>
    </figure>
  );
}
