"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

export interface ChartSpec {
  title: string;
  kind: "bar" | "line";
  x: string;
  series: string[];
  rows: Record<string, unknown>[];
}

export function ChartView({ spec }: { spec: ChartSpec }) {
  const config: ChartConfig = Object.fromEntries(
    spec.series.map((s, i) => [s, { label: s.replaceAll("_", " "), color: `var(--chart-${(i % 5) + 1})` }]),
  );
  const Chart = spec.kind === "line" ? LineChart : BarChart;

  return (
    <figure className="rounded-lg border bg-background p-4">
      <figcaption className="mb-3 text-sm font-medium">{spec.title}</figcaption>
      <ChartContainer config={config} className="h-64 w-full">
        <Chart data={spec.rows} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey={spec.x} tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={56} />
          <ChartTooltip content={<ChartTooltipContent />} />
          {spec.series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
          {spec.series.map((s) =>
            spec.kind === "line" ? (
              <Line key={s} dataKey={s} stroke={`var(--color-${s})`} strokeWidth={2} dot={false} type="monotone" />
            ) : (
              <Bar key={s} dataKey={s} fill={`var(--color-${s})`} radius={4} />
            ),
          )}
        </Chart>
      </ChartContainer>
    </figure>
  );
}
