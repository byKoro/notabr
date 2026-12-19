"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { ComposableMap, Geographies, Geography } from "react-simple-maps";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, Geometry } from "geojson";
import { STATES, isUF, type UF } from "@/lib/states";
import { formatAvg, heatColor, type StateStats } from "@/lib/reviews";
import { cn } from "@/lib/utils";

type Props = {
  stats: Record<UF, StateStats> | null;
  selected: UF | null;
  onSelect: (uf: UF) => void;
  className?: string;
};

type StateFeature = Feature<Geometry, { sigla: string; name: string }>;

const LEGEND = [
  { color: "#ef4444", label: "1–4,9" },
  { color: "#f59e0b", label: "5–6,9" },
  { color: "#10b981", label: "7–8,4" },
  { color: "#22c55e", label: "8,5–10" },
  { color: "#27272a", label: "Sem votos" },
];

function useBrazilFeatures() {
  const [features, setFeatures] = useState<StateFeature[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/br-states.json`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<Topology>;
      })
      .then((topo) => {
        const key = Object.keys(topo.objects)[0];
        const fc = feature(topo, topo.objects[key] as GeometryCollection) as unknown as {
          features: StateFeature[];
        };
        if (alive) setFeatures(fc.features);
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);
  return { features, error };
}

function BrazilMapImpl({ stats, selected, onSelect, className }: Props) {
  const { features, error } = useBrazilFeatures();
  const [hovered, setHovered] = useState<UF | null>(null);
  const loading = !features || !stats;

  const readout = hovered ?? selected;
  const readoutStats = readout && stats ? stats[readout] : null;

  // estado selecionado é desenhado por último para a borda não ficar por baixo
  const ordered = useMemo(() => {
    if (!features) return [];
    if (!selected) return features;
    return [...features].sort(
      (a, b) =>
        Number(a.properties.sigla === selected) - Number(b.properties.sigla === selected),
    );
  }, [features, selected]);

  return (
    <div className={cn("relative flex h-full min-h-0 flex-col", className)}>
      <div className="flex h-11 shrink-0 items-baseline justify-between gap-2 px-1">
        {readout ? (
          <>
            <span className="truncate text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{readout}</span> · {STATES[readout]}
            </span>
            <span className="text-sm tabular-nums text-muted-foreground">
              <span className="font-semibold text-foreground">{formatAvg(readoutStats?.avg ?? null)}</span>
              {" · "}
              {readoutStats?.count ?? 0} {readoutStats?.count === 1 ? "voto" : "votos"}
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">27 UFs</span>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        {error ? (
          <div className="grid h-full place-items-center text-sm text-muted-foreground">
            Mapa indisponível
          </div>
        ) : loading ? (
          <div className="grid h-full place-items-center" aria-busy="true" aria-label="Carregando mapa">
            <div className="h-3/4 w-3/4 max-w-md animate-pulse rounded-[40%] bg-secondary/60" />
          </div>
        ) : (
          <ComposableMap
            projection="geoMercator"
            projectionConfig={{ center: [-53.5, -15], scale: 860 }}
            width={600}
            height={600}
            className="mx-auto h-full max-h-full w-full"
            role="group"
            aria-label="Mapa do Brasil por estado"
          >
            <Geographies geography={ordered}>
              {({ geographies }) =>
                geographies.map((geo) => {
                  const sigla = (geo.properties as { sigla?: string })?.sigla;
                  if (!isUF(sigla)) return null;
                  const s = stats[sigla];
                  const isSelected = selected === sigla;
                  const dim = selected !== null && !isSelected;
                  return (
                    <Geography
                      key={geo.rsmKey}
                      geography={geo}
                      tabIndex={0}
                      role="button"
                      aria-label={`${STATES[sigla]}, nota ${formatAvg(s.avg)}, ${s.count} votos`}
                      aria-pressed={isSelected}
                      className="state-path"
                      fill={heatColor(s.avg)}
                      stroke={isSelected ? "#fafafa" : "#09090b"}
                      strokeWidth={isSelected ? 2 : 0.8}
                      style={{ opacity: dim && hovered !== sigla ? 0.7 : 1 }}
                      onMouseEnter={() => setHovered(sigla)}
                      onMouseLeave={() => setHovered(null)}
                      onFocus={() => setHovered(sigla)}
                      onBlur={() => setHovered(null)}
                      onClick={() => onSelect(sigla)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelect(sigla);
                        }
                      }}
                    />
                  );
                })
              }
            </Geographies>
          </ComposableMap>
        )}
      </div>

      <ul className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-1 py-2 text-[11px] text-muted-foreground">
        {LEGEND.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5 tabular-nums">
            <span className="size-2.5 rounded-sm" style={{ background: l.color }} />
            {l.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const BrazilMap = memo(BrazilMapImpl);
