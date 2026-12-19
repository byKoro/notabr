"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ReviewItem } from "@/components/state-panel";
import { usePagedReviews } from "@/hooks/use-reviews";
import { aggStats, nationalStats, type MapMode, type Review, type StatsMap } from "@/lib/reviews";
import { STATES, UFS, type UF } from "@/lib/states";

const ALL = "todos";

const stateItems = [
  { value: ALL, label: "Todos os estados" },
  ...UFS.map((uf) => ({ value: uf, label: `${uf} · ${STATES[uf]}` })),
];

const MODE_LABEL: Record<MapMode, string> = {
  geral: "",
  moradores: " de moradores",
  visitantes: " de visitantes",
};

export function ReviewFeed({
  stats,
  fresh,
  mode,
  onOpenState,
}: {
  stats: StatsMap;
  /** Avaliações que chegaram com o site aberto. */
  fresh: Review[];
  mode: MapMode;
  onOpenState: (uf: UF) => void;
}) {
  const [uf, setUf] = useState<string>(ALL);
  const target = uf === ALL ? undefined : (uf as UF);
  const { reviews, hasMore, loading, error, loadMore, retry } = usePagedReviews(
    {
      target,
      resident: mode === "moradores" ? true : mode === "visitantes" ? false : undefined,
    },
    fresh,
  );
  const total = (target ? aggStats(stats[target], mode) : nationalStats(stats, mode)).count;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border py-3">
        <h2 className="text-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">{total}</span>{" "}
          {total === 1 ? "avaliação" : "avaliações"}
          {MODE_LABEL[mode]}
        </h2>
        <Select
          items={stateItems}
          value={uf}
          onValueChange={(v) => {
            setUf(v ?? ALL);
          }}
        >
          <SelectTrigger aria-label="Filtrar por estado" className="h-11 w-52 lg:h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {stateItems.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {reviews.length === 0 && loading ? (
        <FeedSkeleton />
      ) : reviews.length === 0 && !error ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {uf === ALL ? "Nenhuma avaliação ainda." : `Nenhuma avaliação para ${uf} ainda.`}
        </p>
      ) : (
        <>
          <ul aria-label="Últimas avaliações">
            {reviews.map((r) => (
              <ReviewItem key={r.id} review={r} onOpenState={onOpenState} />
            ))}
          </ul>
          {error ? (
            <div className="my-4 flex items-center justify-center gap-3 text-sm text-muted-foreground">
              Não foi possível carregar.
              <Button variant="outline" className="h-11 px-5 lg:h-9" onClick={retry}>
                Tentar de novo
              </Button>
            </div>
          ) : hasMore ? (
            <Button
              variant="outline"
              className="my-4 h-11 self-center px-5"
              disabled={loading}
              onClick={loadMore}
            >
              {loading ? "Carregando…" : "Mostrar mais"}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

function FeedSkeleton() {
  return (
    <div className="flex flex-col gap-2 pt-4" aria-busy="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded bg-secondary/60" />
      ))}
    </div>
  );
}
