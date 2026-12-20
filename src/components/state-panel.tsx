"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { STATES, type UF } from "@/lib/states";
import { Button } from "@/components/ui/button";
import { usePagedReviews } from "@/hooks/use-reviews";
import {
  aggStats,
  formatAvg,
  heatColor,
  isResident,
  relativeTime,
  type Review,
  type StateAgg,
  type StateStats,
} from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { ReviewActions } from "@/components/review-actions";

type Filter = "todas" | "moradores" | "visitantes" | "recentes";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "moradores", label: "Moradores" },
  { id: "visitantes", label: "Visitantes" },
  { id: "recentes", label: "Recentes" },
];

export function StateSummary({
  uf,
  stats: s,
  as: Heading = "h2",
}: {
  uf: UF;
  stats: StateStats;
  /** Na página do estado o nome é o título principal (h1). */
  as?: "h1" | "h2";
}) {
  return (
    <div className="flex items-end justify-between gap-4 text-left">
      <div className="min-w-0">
        <p className="text-xs font-medium tracking-wide text-muted-foreground">{uf}</p>
        <Heading className="truncate text-xl font-semibold leading-tight">{STATES[uf]}</Heading>
      </div>
      <div className="text-right">
        <p
          className="text-4xl font-bold leading-none tabular-nums"
          style={{ color: s.avg === null ? undefined : heatColor(s.avg) }}
        >
          {formatAvg(s.avg)}
        </p>
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {s.count} {s.count === 1 ? "voto" : "votos"}
        </p>
      </div>
    </div>
  );
}

function Comparison({ agg }: { agg: StateAgg }) {
  const res = aggStats(agg, "moradores");
  const vis = aggStats(agg, "visitantes");
  const data = [
    { name: "Moradores", avg: res.avg ?? 0, real: res.avg, count: res.count },
    { name: "Visitantes", avg: vis.avg ?? 0, real: vis.avg, count: vis.count },
  ];
  return (
    <section aria-label="Moradores vs. Visitantes">
      <div className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-x-3 gap-y-2 text-sm">
        {data.map((d) => (
          <div key={d.name} className="contents">
            <span className="text-muted-foreground">{d.name}</span>
            <div className="h-2 overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{ width: `${(d.avg / 10) * 100}%`, background: heatColor(d.real) }}
              />
            </div>
            <span className="text-right tabular-nums">
              <span className="font-semibold">{formatAvg(d.real)}</span>
              <span className="text-xs text-muted-foreground"> ({d.count})</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Distribution({ dist }: { dist: number[] }) {
  const data = useMemo(() => dist.map((votos, i) => ({ nota: i + 1, votos })), [dist]);
  return (
    <section aria-label="Distribuição das notas de 1 a 10" className="h-20">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barCategoryGap={3}>
          <XAxis
            dataKey="nota"
            tickLine={false}
            axisLine={false}
            interval={0}
            tick={{ fill: "#71717a", fontSize: 11 }}
            height={16}
          />
          <YAxis hide allowDecimals={false} domain={[0, "dataMax"]} />
          <Bar dataKey="votos" radius={[3, 3, 0, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.nota} fill={d.votos ? heatColor(d.nota) : "#27272a"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
}

export function ReviewItem({
  review,
  onOpenState,
  openReplies,
}: {
  review: Review;
  /** Abre já com as respostas à mostra. */
  openReplies?: boolean;
  /** No feed geral: mostra o estado avaliado e permite abri-lo no mapa. */
  onOpenState?: (uf: UF) => void;
}) {
  const resident = isResident(review);
  return (
    <li className="flex gap-3 border-b border-border py-3 last:border-b-0">
      <span
        className="grid size-9 shrink-0 place-items-center rounded-md bg-secondary text-sm font-bold tabular-nums"
        style={{ color: heatColor(review.rating) }}
        aria-label={`Nota ${review.rating}`}
      >
        {review.rating}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {onOpenState ? (
            <button
              type="button"
              onClick={() => onOpenState(review.target_state)}
              className="-my-2 inline-flex h-8 items-center text-sm font-semibold text-foreground hover:underline"
              aria-label={`Ver ${STATES[review.target_state]} no mapa`}
            >
              {STATES[review.target_state]}
            </button>
          ) : null}
          <span
            className={cn(
              "rounded px-1.5 py-0.5 font-medium",
              resident ? "bg-secondary text-foreground" : "border border-border",
            )}
          >
            {resident ? "Morador" : `De ${review.origin_state}`}
          </span>
          <time dateTime={review.created_at} className="tabular-nums">
            {relativeTime(review.created_at)}
          </time>
        </div>
        <p className="mt-1 text-sm leading-snug break-words text-foreground/90">{review.comment}</p>
        <ReviewActions review={review} defaultOpen={openReplies} />
      </div>
    </li>
  );
}

export function StateDetails({
  uf,
  agg,
  fresh,
}: {
  uf: UF;
  agg: StateAgg;
  /** Avaliações que chegaram com o site aberto. */
  fresh: Review[];
}) {
  const [filter, setFilter] = useState<Filter>("todas");
  const { reviews: feed, hasMore, loading, error, loadMore, retry } = usePagedReviews(
    {
      target: uf,
      resident: filter === "moradores" ? true : filter === "visitantes" ? false : undefined,
      recent: filter === "recentes",
    },
    fresh,
  );

  if (agg.res_count + agg.vis_count === 0) {
    return (
      <div className="flex flex-col items-center gap-1 py-10 text-center">
        <p className="font-medium">Sem avaliações</p>
        <p className="text-sm text-muted-foreground">Seja o primeiro a dar nota para {uf}.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Comparison agg={agg} />
      <Distribution dist={agg.dist} />

      <section aria-label="Resenhas">
        <div role="tablist" aria-label="Filtrar resenhas" className="flex gap-1.5 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3 text-xs font-medium transition-colors",
                filter === f.id
                  ? "border-[#8b5cf6] bg-[#8b5cf6]/15 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        {feed.length === 0 && loading ? (
          <div className="flex flex-col gap-2 pt-3" aria-busy="true">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="h-14 animate-pulse rounded bg-secondary/60" />
            ))}
          </div>
        ) : feed.length === 0 && !error ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nada neste filtro.</p>
        ) : (
          <ul>
            {feed.map((r) => (
              <ReviewItem key={r.id} review={r} />
            ))}
          </ul>
        )}
        {error ? (
          <div className="mt-3 flex items-center justify-center gap-3 text-sm text-muted-foreground">
            Não foi possível carregar.
            <Button variant="outline" className="h-9" onClick={retry}>
              Tentar de novo
            </Button>
          </div>
        ) : hasMore ? (
          <Button
            variant="outline"
            className="mt-3 h-11 w-full lg:h-9"
            disabled={loading}
            onClick={loadMore}
          >
            {loading ? "Carregando…" : "Mostrar mais"}
          </Button>
        ) : null}
      </section>
    </div>
  );
}
