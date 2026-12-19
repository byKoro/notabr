"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ReviewItem } from "@/components/state-panel";
import type { MapMode, Review } from "@/lib/reviews";
import { STATES, UFS, type UF } from "@/lib/states";

const PAGE = 30;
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
  reviews,
  mode,
  onOpenState,
}: {
  /** Já filtradas pelo modo (Geral / Moradores / Visitantes). */
  reviews: Review[];
  mode: MapMode;
  onOpenState: (uf: UF) => void;
}) {
  const [uf, setUf] = useState<string>(ALL);
  const [limit, setLimit] = useState(PAGE);

  const list = useMemo(() => {
    const filtered = uf === ALL ? reviews : reviews.filter((r) => r.target_state === uf);
    return [...filtered].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [reviews, uf]);

  const visible = list.slice(0, limit);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border py-3">
        <h2 className="text-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">{list.length}</span>{" "}
          {list.length === 1 ? "avaliação" : "avaliações"}
          {MODE_LABEL[mode]}
        </h2>
        <Select
          items={stateItems}
          value={uf}
          onValueChange={(v) => {
            setUf(v ?? ALL);
            setLimit(PAGE);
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

      {list.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {uf === ALL ? "Nenhuma avaliação ainda." : `Nenhuma avaliação para ${uf} ainda.`}
        </p>
      ) : (
        <>
          <ul aria-label="Últimas avaliações">
            {visible.map((r) => (
              <ReviewItem key={r.id} review={r} onOpenState={onOpenState} />
            ))}
          </ul>
          {list.length > limit ? (
            <Button
              variant="outline"
              className="my-4 h-11 self-center px-5"
              onClick={() => setLimit((l) => l + PAGE)}
            >
              Mostrar mais ({list.length - limit})
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
